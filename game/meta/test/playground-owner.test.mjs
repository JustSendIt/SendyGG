// The Playground is @send's alone (the owner, 2026-12-07: "make the playground world only playable for the Send account,
// and don't show it to any other users other than the Send account"): on the public game the world socket refuses its
// islands to anyone but the diamond's owner, /playground sends everyone else to Sendy Universe, and nothing shows it to
// them: the pad, the Menu, its search, the Deck's portal, a friend's whereabouts, the World Kit's portals, the Journal,
// About, What's new. This machine's own game keeps it open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorld } from "../world.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { ISLANDS, DISTRICTS } from "../../public/js/meta/worlds.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { shippedEntries, tellsOfPlayground } from "../../tools/shipped.mjs";
import { GUIDE, PAPER } from "../../public/js/engine/about-content.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const OWNER = 1;

function setup({ locked = true } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const facts = { ...fakeFacts(), isOwnerSession: async (sess) => sess?.account === OWNER };
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts, progress: s.progress, clock, log: () => {}, limits: { helloMs: 60_000 }, random: () => 0.5, playgroundLocked: locked });
  async function join(account, region) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region, p: [0, 0, 0], ry: 0 });
    return { ws, pl };
  }
  return { world, join, clock, done: () => (world.stop(), s.close()) };
}
const island = ISLANDS.find((r) => r === "town") ?? ISLANDS[0];
const district = DISTRICTS[0].id;

test("the world socket: the Playground's islands for @send alone on the public game; a guest or another Send ID is refused as if it weren't there", async () => {
  const w = setup();
  try {
    for (const account of [0, 7]) {
      const { ws, pl } = await w.join(account, island);
      assert.equal(ws.of("welcome").length, 0, `#${account}: no welcome into ${island}`);
      assert.equal(pl.region, null, `#${account}: never in the Playground`);
      assert.ok(!JSON.stringify(ws.sent).toLowerCase().includes("playground"), "no word of it");
    }
    const other = await w.join(8, district);
    assert.equal(other.ws.last("welcome").region, district, "Sendy Universe as ever");
    w.clock.advance(5000);
    other.ws.msg({ t: "region", region: island });
    assert.equal(other.pl.region, district, "and a warp into the Playground's islands goes nowhere");
    const owner = await w.join(OWNER, island);
    assert.equal(owner.ws.last("welcome").region, island, "@send plays it");
  } finally {
    w.done();
  }
});

test("this machine's own game keeps the Playground open to everyone (only the public game locks it)", async () => {
  const w = setup({ locked: false });
  try {
    const { ws } = await w.join(7, island);
    assert.equal(ws.last("welcome").region, island);
  } finally {
    w.done();
  }
});

test("the route, the page and the config: /playground goes to /world for anyone but @send, who alone is told it's there", () => {
  const server = src("server.mjs");
  assert.match(server, /=== "\/playground" && !\(await meta\.playgroundOpenFor\(req, net\)\)\) \{\s*res\.writeHead\(302, \{ Location: "\/world"/, "the server's redirect");
  assert.match(server, /playgroundLocked: Boolean\(CFG\.public\)/, "locked on the public game only");
  assert.match(server, /playgroundOpen: \(req, net\) => meta\.playgroundOpenFor\(req, net\)/);
  assert.match(src("gate/index.mjs"), /playground: o\.playgroundOpen \? await o\.playgroundOpen\(req, net\)/, "/api/config tells the page");
  assert.match(src("meta/index.mjs"), /async playgroundOpenFor\(req, net = "local"\) \{\s*return ownerOnlyOpenFor\(req, net\);/);
  assert.match(src("meta/index.mjs"), /async function ownerOnlyOpenFor\(req, net = "local"\) \{\s*if \(!playgroundLocked\) return true;[\s\S]*?isOwnerSession\(s, account\)/);
  assert.match(src("public/js/net.js"), /NET\.playground = cfg\?\.playground !== false/);
  assert.match(src("public/js/main.js"), /if \(raw\.split\("\/"\)\[0\] === "playground" && !NET\.playground\) return void go\("world", \{ exact: true, replace: true \}\)/, "and the page itself, for an in-app way there");
  const sweep = src("tools/route-sweep.mjs");
  assert.match(sweep, /const ownerOnly = \(w\) => w === "playground" \|\|[^\n]*\n[^\n]*ownerOnly\(a\.w\) \? !\(a\.status === 200 \|\| \(a\.status === 302 && a\.to === "\/world"\)\)/, "the route sweep's public list");
});

test("nothing shows it to anyone else: the pad, the Menu and its search, friends, the World Kit, the Journal, the Loom", () => {
  assert.match(src("public/js/meta/sendlings/launch.js"), /\.filter\(\(w\) => \(w\.word !== "playground" \|\| NET\.playground\)/, "the pad's Sendy Worlds");
  assert.match(src("public/js/meta/menu.js"), /\.\.\.\(NET\.playground && W\.id !== UNIVERSE\.id \? \[\{ id: "playground"/, "the Menu's search (and never from Sendy Universe, @send's included)");
  assert.match(src("public/js/meta/social/friends.js"), /!NET\.playground && worldOfRegion\(seen\.region\) === "playground" \? null/, "a friend there: just not in the world");
  assert.match(src("public/js/meta/social/index.js"), /worldOfRegion\(region\) === "playground" && !NET\.playground\) return Promise\.resolve\(false\)/);
  assert.match(src("public/js/kit/editor.js"), /\.filter\(\(\[w\]\) => \(w !== "playground" \|\| NET\.playground\)/, "the World Kit's portal targets");
  assert.match(src("public/js/engine/hud.js"), /: NET\.playground \? h\("p\.dim\.sheet-note", "The chapters/, "the Journal promises no chapters");
  assert.match(src("public/js/game/play/loom.js"), /root\.append\(\s*NET\.playground\s*\?/, "the Loom points nowhere");
  assert.ok(!/go\("playground"\)/.test(src("public/js/game/play/loom.js")), "and @send's Loom names the launch pad, no button there");
  // the 🌌 tab's way into Sendy Universe (from the Playground too): its card's answer mustn't hide nav's go
  const toU = src("public/js/meta/menu.js").match(/async function toUniverse[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(toU && !/\bconst go\b|\blet go\b/.test(toU) && /go\("world", \{ exact: true \}\)/.test(toU), "toUniverse ends in nav's go");
});

test("About and What's new tell nobody of it", () => {
  const about = JSON.stringify({ GUIDE, PAPER });
  assert.ok(!/playground/i.test(about), "About never names it");
  assert.ok(!GUIDE.some((s) => s.id === "playground"), "no section of its own");
  assert.ok(!/chapters live|story in chapters/i.test(about), "nor promises its chapters");
  assert.ok(tellsOfPlayground("Playground: the islands' new bridges"));
  const days = shippedEntries([
    { at: "2026-12-07T15:00:00Z", subject: "Playground: a new pier", files: ["game/public/js/meta/islands.js"] },
    { at: "2026-12-07T14:00:00Z", subject: "Sendy Universe: a new pier", files: ["game/public/js/meta/palace.js"] },
  ]);
  assert.deepEqual(days.flatMap((d) => d.items), ["Sendy Universe: a new pier"], "What's new leaves its lines out");
});

test("no portal in Sendy Universe goes to the Playground, for anyone (@send goes there from the launch pad), and the city didn't move for it", () => {
  // the owner, 2026-12-07: "also take out any portals to the playground world from the main Sendy universe"
  const json = JSON.parse(src("public/meta/universe3d.json"));
  const L = buildSpiral(json, locationsOf().LOCATIONS);
  assert.ok(L.portals.length > 10, `read ${L.portals.length} portals`);
  const there = L.portals.filter((p) => /^\/?playground\b/.test(p.href ?? "") || p.id === "playground");
  assert.deepEqual(there, [], "not on the Ascension Deck, not in the Fun Fair, nowhere");
  for (const d of json.districts) for (const [id, href] of d.portals ?? []) assert.ok(id !== "playground" && href !== "/playground", `${d.id}: no portal to it`);
  assert.ok(!/href: "\/playground"/.test(src("public/js/meta/layout-spiral.js")), "the Deck's worlds");
  // the Deck's ring: still evenly spaced, every gate the same step from the next
  const deck = L.portals.filter((p) => p.deck);
  const b = deck.map((p) => (Math.atan2(p.x - L.palace.x, -(p.z - L.palace.z)) * 180) / Math.PI).map((a) => (a + 360) % 360).sort((x, y) => x - y);
  const steps = b.map((a, i) => ((b[(i + 1) % b.length] - a + 360) % 360));
  for (const s of steps) assert.ok(Math.abs(s - 360 / deck.length) < 0.01, `evenly spaced: ${steps.map((x) => x.toFixed(1))}`);
  // the Fun Fair keeps what it held: its places and its portals out to Send Golf and the Colosseum (on the Flower of
  // Life, a district is its points, whatever it holds); the Rocket Run Launchpad left with Rocket Run (2026-12-13), and
  // the Ghost Gallery stands on its crossing; the Rally Stadium and the Prize Booth joined it (2026-12-13: a district is
  // one kind of thing to do, and theirs is playing for prizes)
  const fair = json.districts.find((d) => d.id === "fair");
  assert.equal(fair.places.length + fair.portals.length, 6, "the Fun Fair holds what it held");
  assert.deepEqual(fair.places, ["arcade", "rally", "ghosts", "prizeDraw"]);
  assert.deepEqual(fair.points, ["c90", "x109", "rc90", "rs109"]);
});
