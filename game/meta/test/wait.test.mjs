// The world page's half of a race, a lap or a jump that outlives a dropped link and the server's restart (meta/wait.js, the
// server's is keep-world.test.mjs): it stands still till the server has spoken of it again, gives up after a while, and
// nothing reloads the page meanwhile (engine/rejoin.js busyWhile; engine/update.js asks it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// (a page, as far as these modules need one)
const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, append() {}, replaceChildren(...k) { this.kids = k; }, remove() {}, hidden: false, textContent: "" });
const cards = [];
const bar = new Map();
globalThis.document = { hidden: false, head: el(), body: { append: (x) => cards.push(x) }, documentElement: el(), getElementById: () => null, querySelector: () => null, createElement: () => el(), addEventListener() {} };
globalThis.localStorage = { getItem: (k) => bar.get(k) ?? null, setItem: (k, v) => bar.set(k, v) };
globalThis.sessionStorage = { getItem: () => null, setItem() {} };
globalThis.location = { pathname: "/world" };
globalThis.addEventListener = () => {};
const sent = [], link = { open: true, you: { id: 5, guest: false }, send: (m) => sent.push(m) };
globalThis.window = { metaSocial: { link } };
const every = globalThis.setInterval;
globalThis.setInterval = (fn, ms) => (every(() => {}, 1 << 30).unref?.(), 0); // (no timers of theirs run here)
const { busyWhile, isPlaying, playing } = await import("../../public/js/engine/rejoin.js");
const { WAIT, createWait } = await import("../../public/js/meta/wait.js");
globalThis.setInterval = every;

function page() {
  const on = new Map(), p = { t: 1000, kind: null, lost: [] };
  const bus = { on: (k, f) => (on.set(k, [...(on.get(k) ?? []), f]), () => on.set(k, on.get(k).filter((x) => x !== f))), emit: (k, v) => (on.get(k) ?? []).forEach((f) => f(v)) };
  p.W = createWait({ bus, kind: () => p.kind, lost: (k) => p.lost.push(k), ask: { t: "x", k: "mine" }, now: () => p.t });
  p.shut = (o = {}) => bus.emit("worldShut", o);
  p.open = (guest = false) => bus.emit("worldOpen", { guest });
  return p;
}

test("wait: a race stands still from the drop till the server has spoken of it; the page asks for its place each time the link opens", () => {
  sent.length = 0;
  const p = page();
  assert.deepEqual(sent, [{ t: "x", k: "mine" }], "asked at once: the link was open already");
  assert.equal(p.W.still(), false);
  p.shut();
  assert.equal(p.W.still(), false, "nothing on: nothing waits");
  p.open();
  p.kind = "race";
  p.shut();
  assert.equal(p.W.still(), true);
  assert.equal(isPlaying(), true, "and nothing reloads the page meanwhile");
  p.t += 100_000;
  p.shut(); // (each try that fails says so again)
  assert.equal(p.W.still(), true);
  p.open();
  assert.equal(sent.length, 3);
  assert.equal(p.W.still(), true, "not till the server says");
  p.W.heard({ for: ["@sam"], ms: 9000 });
  assert.equal(p.W.still(), true, "everyone waits for @sam");
  p.W.heard({ ms: 3000 });
  assert.equal(p.W.still(), true);
  p.W.still(), (p.t += 250);
  assert.equal(p.W.still(), true);
  assert.equal(p.W.stood, 250, "what a clock here moves on by, however slow the frames");
  p.W.heard(undefined);
  assert.equal(p.W.still(), false, "on again");
  assert.equal(isPlaying(), false);
  assert.deepEqual(p.lost, []);
  p.W.dispose();
});

test("wait: what the server says nothing of is over a moment after the link's back; a link that stays down, after a while; a guest's waits for nobody", () => {
  const p = page();
  p.kind = "solo";
  p.shut();
  p.t += 5000;
  p.open();
  p.t += WAIT.hear + 1;
  assert.equal(p.W.still(), false);
  assert.deepEqual(p.lost, ["solo"]);
  p.shut();
  p.t += WAIT.solo + 1;
  assert.equal(p.W.still(), false);
  assert.deepEqual(p.lost, ["solo", "solo"]);
  p.open();
  p.kind = "race";
  p.shut();
  p.t += WAIT.solo + 1;
  assert.equal(p.W.still(), true, "a race is worth a longer wait");
  p.t += WAIT.race;
  assert.equal(p.W.still(), false);
  assert.deepEqual(p.lost, ["solo", "solo", "race"]);
  p.open();
  p.shut({ moved: true });
  assert.equal(p.W.still(), false, "the world's in another window of theirs now, and the race with it");
  assert.equal(p.lost.pop(), null);
  p.open(true);
  p.shut();
  assert.equal(p.W.still(), false);
  p.W.dispose();
});

test("a page in the middle of something is never reloaded: a game's own page, or anything out in the world that says so", () => {
  let lap = false;
  const free = busyWhile(() => lap), bad = busyWhile(() => { throw new Error("gone"); });
  assert.equal(isPlaying(), false);
  lap = true;
  assert.equal(isPlaying(), true);
  free();
  assert.equal(isPlaying(), false);
  bad();
  playing(true);
  assert.equal(isPlaying(), true);
  playing(false);
  // everything in the world with a beginning and an end says so
  for (const f of ["circuit/index.js", "ski/index.js", "peak/index.js", "jetski/course.js", "surf/index.js", "land/rooms-3d.js", "land/rooms/legends.js", "combat/index.js"]) assert.match(readFileSync(new URL(`../../public/js/meta/${f}`, import.meta.url), "utf8"), /busyWhile\(/, f);
  for (const f of ["golf", "sports", "racing", "skiing", "surfing", "climbing"]) assert.match(readFileSync(new URL(`../../public/js/${f}/main.js`, import.meta.url), "utf8"), /playing\(/, f);
});
