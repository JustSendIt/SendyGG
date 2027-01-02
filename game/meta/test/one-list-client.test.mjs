// One list of players for all of Sendy Universe (one-list.test.mjs), as the page keeps it: whoever crosses a border stays
// on screen (social/players.js), a border holds none of your moves back (social/link.js), a warp lands at once instead of
// sliding over the city (entities.js), and where somebody is, in words (social/where.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as THREE from "three";
import { DISTRICTS } from "../../public/js/meta/worlds.js";
import { El, clientUrl, real, stub } from "./client-harness.mjs";

const THREE_URL = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "node_modules", "three", "build", "three.module.js")).href;
registerHooks({ resolve: (spec, ctx, next) => (spec === "three" ? { url: THREE_URL, shortCircuit: true } : next(spec, ctx)) });
globalThis.document = { createElement: (t) => new El(t) };
globalThis.location = { protocol: "https:", host: "sendy.test" };

const NET = { testnet: false, playground: true }; // (`playground`: this player may go there, @send's page in Sendy Universe too)
real("meta/worlds.js", "engine/locations.js", "meta/region.js", "meta/social/where.js", "meta/social/link.js", "meta/social/players.js", "meta/entities.js");
stub("net.js", { NET });
stub("chain.js", { NET, C: {} });
stub("state.js", { P: { settings: {} } });
stub("meta/social/looks.js", { plateText: (p) => ({ name: p.name, sub: `#${p.account}`, pet: "" }), defaultColors: () => null });
stub("meta/social/emote-list.js", { EMOTE: {}, EMOTES: [] });
stub("meta/sendlings/dress.js", { colorsOf: async () => null, dressAvatar: async () => null });
stub("meta/avatar.js", { createAvatar: () => ({ root: new THREE.Group(), motion: {}, ready: Promise.resolve(), update() {}, setTints() {} }) });
stub("meta/wrap.js", { wrapOfLook: async () => null, wrapVehicle() {}, setMyWrap() {} });

const { createPlayers } = await import(clientUrl("meta/social/players.js"));
const { createLink } = await import(clientUrl("meta/social/link.js"));
const { createEntities } = await import(clientUrl("meta/entities.js"));
const W = await import(clientUrl("meta/social/where.js"));

test("where somebody is, in words: a district, the parts both worlds share, and what the list is called", () => {
  assert.deepEqual(["quarter", "space", "ski", "sports", "circuit"].map(W.whereIs), ["in Market Quarter", "up in space", "out at the mountains", "at the stadiums", "on the Send Sky Circuit"]);
  for (const d of DISTRICTS) assert.equal(W.whereIs(d.id), `in ${d.name}`);
  assert.equal(W.atWhere("space"), "Up in space");
  assert.deepEqual(["palace", "ski", "space", "circuit"].map(W.listName), Array(4).fill("Sendy Universe"));
  assert.equal(W.listName("town"), W.regionName("town"));
  assert.equal(W.listName(null), "");
});

// --- the players on your screen -----------------------------------------------------------------------------------------
function screen(world = "universe") {
  const ents = new Map(), log = [];
  const entities = {
    add(id, o) {
      const root = new THREE.Group();
      root.position.set(...o.p);
      root.rotation.y = o.ry;
      const e = { id, root, avatar: null, pushed: [], push: (...a) => (e.pushed.push(a), root.position.set(...a[0])), setName: (...a) => (e.name = a), setFace() {}, setFarColors() {}, say: (t) => (e.said = t) };
      return ents.set(id, e), log.push(`+${id}`), e;
    },
    remove: (id) => (ents.delete(id), log.push(`-${id}`)),
  };
  const blinks = [];
  const meta = { world, entities, scene: null, avatar: { root: new THREE.Group(), motion: {}, setTints() {} }, player: { yaw: 0 }, labels: { add: (o) => ({ el: o.el, remove() {} }) }, camera: { position: new THREE.Vector3() }, fx: { blink: (...a) => blinks.push(a) }, bus: { emit() {} } };
  const players = createPlayers({ meta, trails: { follow() {}, set() {}, drop() {} } });
  return { players, ents, log, blinks, meta };
}
const card = (id, region, p = [id, 0, 0], more = {}) => ({ id, account: 100 + id, name: `p${id}`, region, p, ry: 0, a: 0, ...more });

test("whoever crosses a border stays on screen, and the page knows where they are", () => {
  const { players, ents, log } = screen();
  players.welcome({ you: { id: 1 }, players: [card(2, "farms"), card(3, "ski")] });
  assert.deepEqual([...ents.keys()], ["p:2", "p:3"]);
  const was = players.get(2).e;
  log.length = 0;
  assert.equal(players.where({ id: 2, region: "treasury" }), false, "the same people are drawn");
  assert.equal(players.get(2).region, "treasury");
  assert.equal(players.get(2).e, was);
  assert.deepEqual(log, []);
  assert.equal(players.where({ id: 99, region: "fair" }), false, "nobody this page knows");
  // the chat of somebody over there shows over them
  players.chat({ id: 3, text: "fresh snow!" });
  assert.equal(players.get(3).e.said, "fresh snow!");
});

test("a new welcome keeps whoever was here before it: only who came or went changes on screen", () => {
  const { players, ents, log } = screen();
  players.welcome({ you: { id: 1 }, players: [card(2, "farms"), card(3, "fair"), card(4, "fair")] });
  const two = players.get(2).e, three = players.get(3).e;
  log.length = 0;
  players.welcome({ you: { id: 1 }, players: [card(2, "palace", [3, 0, 0], { name: "renamed", lv: 9 }), card(3, "fair", [500, 0, 0]), card(5, "ski"), card(1, "farms")] });
  assert.deepEqual(log, ["-p:4", "+p:5"]);
  assert.deepEqual([players.get(2).e, players.get(3).e], [two, three]);
  assert.deepEqual([players.get(2).region, players.get(2).name, players.get(2).lv, two.name[0]], ["palace", "renamed", 9, "renamed"]);
  assert.deepEqual([two.pushed.length, three.pushed.length], [1, 2], "a step on is drawn by the next moves; far off, they're put there");
  assert.deepEqual([three.pushed[1][0], three.pushed[1][5]], [[500, 0, 0], true]);
  // an id handed to somebody else is somebody else
  players.welcome({ you: { id: 1 }, players: [{ ...card(2, "palace"), account: 777 }] });
  assert.notEqual(players.get(2).e, two);
  assert.deepEqual([...ents.keys()], ["p:2"]);
});

test("a warp lands at once, with a blink where they left and where they land, when that's near you", () => {
  const { players, blinks, ents } = screen();
  players.welcome({ you: { id: 1 }, players: [card(2, "farms", [10, 0, 0])] });
  const e = ents.get("p:2");
  players.states([[2, 10.4, 0, 0, 0, 1, 0], [1, 0, 0, 0, 0, 0, 0]], 1000, null);
  assert.deepEqual([e.pushed.at(-1)[5], blinks.length], [false, 0]);
  players.states([[2, 40, 0, 0, 0, 1, 0, 1]], 1100, null);
  assert.equal(e.pushed.at(-1)[5], true);
  assert.deepEqual(blinks, [[10.4, 0, 0], [40, 0, 0]]);
  blinks.length = 0;
  players.states([[2, 900, 0, 0, 0, 1, 0, 1]], 1200, null);
  assert.deepEqual(blinks, [[40, 0, 0]], "they left from near you, and landed far off");
  blinks.length = 0;
  players.states([[2, 1900, 0, 0, 0, 1, 0, 1]], 1300, null);
  assert.deepEqual(blinks, []);
});

test("on the Playground's page, whoever stands in the Universe's city isn't drawn in the sea; out at the mountains they are", () => {
  const { players, ents } = screen("playground");
  players.welcome({ you: { id: 1 }, players: [card(2, "farms"), card(3, "ski")] });
  assert.deepEqual([[...ents.keys()], players.size], [["p:3"], 1]);
  players.look({ id: 2, lv: 12 });
  players.states([[2, 800, 5, 9, 1, 2, 0]], 1000, null);
  assert.equal(players.where({ id: 2, region: "ski" }), true);
  assert.deepEqual([players.get(2).lv, players.get(2).e.root.position.toArray(), players.size], [12, [800, 5, 9], 2]);
  assert.equal(players.where({ id: 2, region: "fair" }), true);
  assert.deepEqual([[...ents.keys()], players.size], [["p:3"], 1]);
  players.leave(2);
  assert.equal(players.where({ id: 2, region: "ski" }), false, "gone is gone");
});

// --- where they're drawn -------------------------------------------------------------------------------------------------
test("a warped player is drawn where they land from the first frame, not on the way over", (t) => {
  let now = 1000;
  t.mock.method(performance, "now", () => now);
  const ents = createEntities({ scene: new THREE.Scene(), labels: { add: (o) => ({ el: o.el, remove() {} }) }, bus: { emit() {} } });
  const e = ents.add("p:2", { kind: "player", p: [0, 0, 0], ry: 0 });
  const frame = (ms) => ((now += ms), ents.update(ms / 1000, now / 1000));
  for (let i = 0; i <= 10; i++) e.push([i * 0.5, 0, 0], 0, 1), frame(100);
  const x = e.root.position.x;
  assert.ok(x > 3 && x <= 5, `walking: ${x}`);
  // a step somewhere else without the mark slides there over the next frames…
  const slid = ents.add("p:3", { kind: "player", p: [0, 0, 0], ry: 0 });
  for (let i = 0; i <= 3; i++) slid.push([0, 0, 0], 0, 0), frame(100);
  slid.push([800, 0, 300], 2, 1), frame(50);
  assert.ok(slid.root.position.x < 800);
  // …a warp's landing doesn't
  e.push([800, 0, 300], 2, 1, now, null, true);
  frame(16);
  assert.deepEqual([e.root.position.toArray(), e.root.rotation.y], [[800, 0, 300], 2]);
  assert.ok(e.avatar.motion.speed <= 7, `no burst of speed: ${e.avatar.motion.speed}`);
  assert.deepEqual([e.vy, e.turn], [0, 0]);
  // and they walk on from there
  e.push([800.5, 0, 300], 2, 1), frame(100), e.push([801, 0, 300], 2, 1), frame(200);
  assert.ok(e.root.position.x > 800 && e.root.position.x <= 801);
});

// --- what you tell the server --------------------------------------------------------------------------------------------
/** A link over a stand-in socket, open; `sent` is what went out since. */
function linked(t) {
  const at = { now: 1000, timers: [] };
  t.mock.method(performance, "now", () => at.now);
  t.mock.method(globalThis, "setTimeout", (fn, ms) => (at.timers.push({ fn, at: at.now + ms }), at.timers.length));
  t.mock.method(globalThis, "clearTimeout", (n) => at.timers[n - 1] && (at.timers[n - 1].fn = null));
  let ws;
  const sent = [];
  globalThis.WebSocket = class {
    constructor() {
      ws = this;
      this.readyState = 1;
    }
    send(s) {
      sent.push(JSON.parse(s));
    }
    close() {}
  };
  const player = { pos: new THREE.Vector3(), yaw: 0, state: { speed: 3 }, vel: { y: 0 }, grounded: true };
  const place = { under: "farms" }; // (the district you stand in, null over the sea)
  const meta = { player, netRegion: () => null, region: "farms", layout: { islandAt: () => place.under, regionAt: () => "farms" } };
  const link = createLink({ meta, onState() {}, onMessage() {} });
  link.start();
  ws.onopen();
  ws.onmessage({ data: JSON.stringify({ t: "welcome", you: { id: 1, guest: false }, region: "farms", instance: 1 }) });
  sent.length = 0;
  /** Walk on a step and let the page's frame send it. */
  const step = (ms = 70) => {
    at.now += ms;
    for (const x of at.timers) if (x.fn && x.at <= at.now) { const f = x.fn; x.fn = null; f(); }
    player.pos.x += 0.3;
    link.tick(at.now);
  };
  /** Somewhere else, and the page says so, as world.js does. */
  const go = (r, opts) => ((place.under = r), link.region(r, opts));
  const welcome = (region) => ws.onmessage({ data: JSON.stringify({ t: "welcome", you: { id: 1, guest: false }, region, instance: 2 }) });
  return { link, sent, step, at, place, go, welcome };
}
const regions = (sent) => sent.filter((m) => m.t === "region").map((m) => m.region);

test("a border walked over holds no step back, however often you cross it; a warp's moves wait for the server to know", (t) => {
  const { sent, step, go } = linked(t);
  let r = "farms";
  for (let i = 0; i < 12; i++) (r = r === "farms" ? "treasury" : "farms"), go(r, { soft: true }), step();
  assert.equal(sent.filter((m) => m.t === "mv").length, 12, "every step goes out, over borders crossed faster than the server takes them");
  assert.ok(sent.filter((m) => m.t === "region").length <= 4, "within the server's budget");
  for (let i = 0; i < 70; i++) step();
  assert.equal(sent.filter((m) => m.t === "region").at(-1).region, "farms", "and it ends up knowing where you are");
  // a warp: no move before its region, even when the budget is used up
  for (let i = 0; i < 3; i++) go(i % 2 ? "farms" : "fair", { soft: true });
  sent.length = 0;
  go("palace");
  step();
  assert.equal(sent.filter((m) => m.t === "mv").length, 0);
  for (let i = 0; i < 70; i++) step();
  const kinds = sent.map((m) => m.t);
  assert.equal(kinds[0], "region");
  assert.equal(sent[0].region, "palace");
  assert.equal(kinds[1], "mv");
});

test("a border crossed right after a warp doesn't let the warp's landing out early", (t) => {
  const { sent, step, go } = linked(t);
  for (let i = 0; i < 3; i++) go(i % 2 ? "farms" : "fair"); // (the budget is gone)
  sent.length = 0;
  go("palace");
  go("heights", { soft: true });
  step();
  assert.equal(sent.length, 0);
  for (let i = 0; i < 70; i++) step();
  assert.deepEqual([sent[0].t, sent[0].region, sent[1].t], ["region", "heights", "mv"]);
});

test("where you are is put right within a second when nothing said so: out of the sea, down off the Moon", (t) => {
  const { sent, step, go, place } = linked(t);
  go("ski"), step();
  place.under = null; // off the mountains' shore
  for (let i = 0; i < 40; i++) step();
  assert.deepEqual(regions(sent), ["ski"], "over the sea there is nothing to say");
  place.under = "farms"; // ashore, in the district the page named last before the mountains
  for (let i = 0; i < 16; i++) step();
  assert.deepEqual(regions(sent), ["ski", "farms"]);
  for (let i = 0; i < 60; i++) step();
  assert.deepEqual(regions(sent), ["ski", "farms"], "once is enough");
  assert.equal(sent.filter((m) => m.t === "mv").length, 117, "no step held back");
});

test("while a friend's copy answers, the place asked for stands; with no answer, yours is put right", (t) => {
  const { link, sent, step, welcome } = linked(t);
  link.region("treasury", { with: 7 });
  for (let i = 0; i < 100; i++) step();
  assert.deepEqual(regions(sent), ["treasury"], "7 s: still asking");
  for (let i = 0; i < 40; i++) step();
  assert.deepEqual(regions(sent), ["treasury", "farms"]);
  link.region("treasury", { with: 7 });
  step(), welcome("treasury");
  for (let i = 0; i < 16; i++) step();
  assert.deepEqual(regions(sent), ["treasury", "farms", "treasury", "farms"], "answered, and you never went");
});
