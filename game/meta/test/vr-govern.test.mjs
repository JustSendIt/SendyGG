// The steering of a headset's picture (public/js/vr/govern.js), played to headsets of all kinds: one with a slow page, one
// with a slow chip, one with room to spare, one whose places differ. What it holds, how soon, and that it then stands still.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { FULL, SHARP, createGovernor, held, ways } from "../../public/js/vr/govern.js";

/** A dice of its own: the same every time. */
const dice = (seed) => () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296);

/**
 * A headset: page(less): the page's ms in a picture; chip(sharp, less): the graphics chip's. It shows `hz` a second, and a
 * picture that isn't done when the next is due comes one later (or two …). s: how long it's played. → what became of it.
 */
function play(g, { page, chip, hz = 72, s = 60, seed = 7, calm = () => true, t0 = 0, between = () => 0, still = () => null }) {
  let beat = 1000 / (g.rate || hz);
  const roll = dice(seed), log = [];
  let t = t0 * 1000, moves = 0, late = 0, n = 0, tail = 0, lateTail = 0;
  const end = t + s * 1000;
  while (t < end) {
    const own = page(g.less, t / 1000) * (0.94 + 0.12 * roll()), all = Math.max(own + between(g.less), chip(g.sharp, g.less, t / 1000) * (0.95 + 0.1 * roll()));
    const ms = Math.ceil(all / beat - 0.02) * beat;
    t += ms, n++;
    if (ms > beat * 1.5) late++;
    if (t > end - 15000) tail++, ms > beat * 1.5 && lateTail++;
    if (g.frame(ms, own, beat, calm(t / 1000), n % 4 ? null : still(g.sharp, beat))) moves++, log.push({ t: +(t / 1000).toFixed(1), sharp: g.sharp, less: g.less, rate: g.rate }), (beat = 1000 / (g.rate || hz));
  }
  return { sharp: g.sharp, less: g.less, moves, log, fps: (1000 * tail) / 15000, late: lateTail / tail, all: late / n };
}
const COST = [1, 0.94, 0.86, 0.76, 0.68, 0.6]; // (what each step leaves of the page's work)

test("the tables: every step has less in it than the one before, sharpness goes up, and the headset's own is among them", () => {
  assert.ok(SHARP.includes(1) && SHARP.every((v, i) => !i || v > SHARP[i - 1]));
  for (const [i, f] of FULL.entries()) {
    if (!i) assert.deepEqual(f, { every: 1, shadow: 1, dist: 1, grass: 1 });
    else for (const k of ["shadow", "dist", "grass"]) assert.ok(f[k] <= FULL[i - 1][k], `${k} at ${i}`);
    assert.ok(i === 0 || f.every >= FULL[i - 1].every);
    assert.ok(f.shadow > 0, "a shadow that goes means every lit shader anew: never in a headset");
  }
});

test("a slow page: there's less in the picture, and it stays as sharp as it was", () => {
  const r = play(createGovernor(), { page: (l) => 17.5 * COST[l], chip: (s) => 8 * s * s });
  assert.equal(r.sharp, 1, JSON.stringify(r.log));
  assert.ok(r.less >= 3 && r.fps > 70, JSON.stringify(r));
  assert.ok(r.log.at(-1).t < 40, "it has found its place soon");
});

test("late, though the page is quick and the chip is through each time: it's what's sent that takes long, and nobody's picture is blurred for it", () => {
  // (a Quest's arena, 2026-12-29: 9 ms of the page's own, 52 a second of 72; it had been made three steps smaller first)
  const slow = { page: (l) => 9 * COST[l], chip: () => 6, between: (l) => 8.6 * COST[l] };
  const r = play(createGovernor(), { ...slow, still: () => false });
  assert.ok(r.log.every((q) => q.sharp === 1) && r.sharp === 1, JSON.stringify(r.log));
  assert.ok(r.less >= 2 && r.fps > 70, JSON.stringify(r)), assert.ok(r.all < 0.12, "and it's found at once");
  // (a chip nobody can ask: it's found out by trying, as ever; and one that says it's at it all the time gets a smaller one first)
  for (const still of [() => null, () => true]) assert.ok(play(createGovernor(), { ...slow, still }).log.some((q) => q.sharp < 1));
  // a slow chip says so, and gets less to fill, not less to show
  const c = play(createGovernor(), { page: () => 6, chip: (s) => 20 * s * s, still: () => true });
  assert.deepEqual([c.less, c.sharp < 0.9], [0, true], JSON.stringify(c.log));
});

test("a slow chip: the picture gets smaller, and nothing's left out of it", () => {
  const r = play(createGovernor(), { page: () => 6, chip: (s) => 20 * s * s });
  assert.equal(r.less, 0, JSON.stringify(r.log));
  assert.ok(r.sharp >= 0.7 && r.sharp <= 0.8, JSON.stringify(r));
  assert.ok(r.late < 0.12, JSON.stringify(r));
});

test("both are slow: both give", () => {
  const r = play(createGovernor(), { page: (l) => 18 * COST[l], chip: (s, l) => 22 * s * s * (0.8 + 0.2 * COST[l]), s: 90 });
  assert.ok(r.less >= 3 && r.sharp <= 0.8, JSON.stringify(r));
  assert.ok(r.fps > 66, JSON.stringify(r));
});

test("time to spare: it goes on to the headset's own dots, and no further", () => {
  const r = play(createGovernor({ most: () => 1.25 }), { page: () => 5, chip: (s) => 5 * s * s, s: 60 });
  assert.equal(r.sharp, 1.2, JSON.stringify(r.log));
  assert.equal(r.less, 0);
  assert.ok(r.all < 0.001);
  assert.equal(createGovernor({ most: () => 1 }).best, true);
});

test("where there's plenty of time it asks for more pictures a second, and goes back if that was too much", () => {
  const light = play(createGovernor({ rates: [72, 90], most: () => 1.2 }), { page: () => 4, chip: (s) => 4 * s * s });
  assert.deepEqual([light.sharp, light.less, light.log.map((q) => q.rate).includes(90), light.fps > 89], [1.2, 0, true, true], JSON.stringify(light));
  // (the page has the time, the chip hasn't: 72 it stays)
  const heavy = play(createGovernor({ rates: [72, 90] }), { page: () => 4, chip: () => 12.5, s: 600 });
  assert.ok(heavy.fps > 71 && heavy.fps < 73 && heavy.all < 0.02, JSON.stringify(heavy));
  assert.ok(heavy.log.filter((q) => q.rate === 90).length <= 5, JSON.stringify(heavy.log));
  // (a page that's busy as it is isn't asked for more)
  const busy = play(createGovernor({ rates: [72, 90] }), { page: () => 9, chip: () => 5, s: 200 });
  assert.ok(!busy.log.some((q) => q.rate === 90), JSON.stringify(busy.log));
  // (90 held, then a crowd comes: fewer a second first, and nothing's left out)
  const g = createGovernor({ rates: [72, 90] });
  play(g, { page: () => 5, chip: () => 6, s: 30 });
  assert.equal(g.rate, 90);
  const crowd = play(g, { page: () => 8, chip: () => 12.4, s: 30, t0: 30 });
  assert.deepEqual([g.rate, crowd.less, crowd.sharp], [72, 0, 1], JSON.stringify(crowd));
});

test("a step up that doesn't hold is taken back, and is tried less and less often", () => {
  // (sharper than usual is just too much for this one)
  const r = play(createGovernor({ most: () => 1.4 }), { page: () => 6, chip: (s) => 12.4 * s * s, s: 900 });
  assert.equal(r.sharp, 1, JSON.stringify(r));
  const tries = r.log.filter((q) => q.sharp > 1).map((q) => q.t);
  assert.ok(tries.length >= 2 && tries.length <= 6, `${tries}`);
  for (let i = 2; i < tries.length; i++) assert.ok(tries[i] - tries[i - 1] > 1.8 * (tries[i - 1] - tries[i - 2]), `${tries}`);
  assert.ok(r.all < 0.01, `${r.all}`);
});

test("it's neither the size nor the page: smaller is no use, so it's sharp again with less in it", () => {
  // (the browser's own sending is slow: as many things as there are, however big the picture)
  const r = play(createGovernor(), { page: () => 6, chip: (s, l) => 19 * COST[l], s: 120 });
  assert.equal(r.sharp, 1, JSON.stringify(r.log));
  assert.ok(r.less >= 3 && r.fps > 66, JSON.stringify(r));
  assert.ok(r.log.filter((q) => q.sharp < 0.8).length <= 1, `it's known after three steps down: ${JSON.stringify(r.log)}`);
});

test("a page that's too slow whatever is left out: the picture is no smaller for it", () => {
  const g = createGovernor(), r = play(g, { page: (l) => 40 * COST[l], chip: () => 6, s: 40 });
  assert.deepEqual([r.sharp, r.less], [1, FULL.length - 1], JSON.stringify(r.log));
  // (it's looked into again, less and less often: for most of the time it's sharp)
  let sharp = 0;
  for (let k = 1; k <= 60; k++) sharp += play(g, { page: (l) => 40 * COST[l], chip: () => 6, s: 10, t0: k * 40 }).sharp === 1;
  assert.ok(sharp >= 54, `${sharp} of 60`);
  // (where a smaller one is faster, though the page is slow too, it's the smaller one)
  assert.ok(play(createGovernor(), { page: (l) => 24 * COST[l], chip: (s) => 60 * s * s, s: 60 }).sharp < 0.8);
});

test("one that comes late is late, though the next comes early for it", () => {
  const g = createGovernor(), beat = 1000 / 72;
  let moved = 0;
  for (let i = 0; i < 400 && !moved; i++) moved += g.frame(i % 6 === 0 ? beat * 1.7 : i % 6 === 1 ? beat * 0.3 : beat, 4, beat);
  assert.ok(moved && g.sharp < 1, `${moved}, ${g.sharp}`);
});

test("what a step brings with it isn't held against it: new sheets take the headset a few late pictures", () => {
  const g = createGovernor(), beat = 1000 / 72, log = [];
  let hitch = 0;
  for (let i = 0; i < 1800; i++) {
    const late = hitch-- > 0 || 15 * g.sharp ** 2 > beat;
    if (g.frame(late ? 2 * beat : beat, 4, beat)) log.push(g.sharp), (hitch = 25);
  }
  assert.deepEqual(log.slice(0, 2), [0.8, 0.9], "down, and up again to what it holds"), assert.ok(log.length <= 4, `${log}`);
});

test("a headset that turns out to show less than it did is asked for no more than that, and goes on from there", () => {
  // (both eyes at once didn't do, say: its plain surface is no sharper than usual)
  let most = 1.4;
  const g = createGovernor({ most: () => most, from: { sharp: 8, less: 0 } });
  assert.equal(g.sharp, 1.4), (most = 1), assert.equal(g.sharp, 1);
  const r = play(g, { page: () => 4, chip: (s) => 17 * s * s, s: 7 });
  assert.ok(r.sharp <= 0.9 && r.log.at(-1).t < 4, JSON.stringify(r)), assert.ok(g.state.sharp <= 3);
});

test("from a crowded place into an empty one and back: all comes back, and goes again", () => {
  const g = createGovernor();
  const load = (t) => (t < 60 || t > 200 ? 1 : 0.5);
  const how = { page: (l, t) => 18 * COST[l] * load(t), chip: (s, l, t) => 9 * s * s * load(t) };
  const a = play(g, { ...how, s: 60 });
  assert.ok(a.less >= 3 && a.fps > 66, JSON.stringify(a));
  const b = play(g, { ...how, s: 140, t0: 60 });
  assert.equal(b.less, 0, JSON.stringify(b.log));
  const c = play(g, { ...how, s: 60, t0: 200.1 });
  assert.ok(c.less >= 3 && c.fps > 66, JSON.stringify(c));
});

test("more comes into the picture only while you look about calmly; less, at once", () => {
  const g = createGovernor({ from: { sharp: SHARP.indexOf(1), less: 2 } });
  let r = play(g, { page: (l) => 6 * COST[l], chip: () => 6, s: 40, calm: () => false });
  assert.equal(r.less, 2);
  r = play(g, { page: (l) => 6 * COST[l], chip: () => 6, s: 40, t0: 40 });
  assert.equal(r.less, 0);
  r = play(g, { page: (l) => 20 * COST[l], chip: () => 6, s: 20, t0: 80, calm: () => false });
  assert.ok(r.less >= 4, JSON.stringify(r));
});

test("a hiccup is no reason: a door, a friend who comes in, the headset put down for a minute", () => {
  const g = createGovernor();
  play(g, { page: () => 6, chip: () => 8, s: 10 });
  for (let k = 0; k < 5; k++) {
    g.frame(130, 40, 13.9), g.frame(60000, 5, 13.9);
    const r = play(g, { page: () => 6, chip: () => 8, s: 8, t0: 20 + k * 10 });
    assert.equal(r.moves, 0, JSON.stringify(r.log));
  }
  // (nor is one slow second, now and then)
  for (let k = 0; k < 5; k++) {
    let moved = 0;
    for (let i = 0; i < 40; i++) moved += g.frame(i % 4 ? 1000 / 72 : 2000 / 72, 6, 1000 / 72);
    assert.equal(moved + play(g, { page: () => 6, chip: () => 8, s: 5, t0: 80 + k * 6 }).moves, 0);
  }
  assert.ok(g.best);
});

test("a hundred headsets, dealt at random: none goes to and fro, and each holds its pace or has given all it can", () => {
  const roll = dice(99);
  for (let k = 0; k < 100; k++) {
    const p = 4 + roll() * 20, c = 4 + roll() * 22, d = 0.3 + roll() * 0.7, hz = [72, 72, 80, 90][Math.floor(roll() * 4)], top = 1 + roll() * 0.4, g = createGovernor({ most: () => top });
    const how = { page: (l) => p * COST[l], chip: (s, l) => c * (d * s * s + (1 - d) * COST[l]), hz, seed: 1000 + k };
    play(g, { ...how, s: 90 });
    const r = play(g, { ...how, s: 120, t0: 90 }), what = JSON.stringify({ p, c, d, hz, r });
    const could = Math.max(p * COST.at(-1), c * (d * 0.36 + (1 - d) * COST.at(-1))) < (1000 / hz) * 0.9;
    if (could) assert.ok(r.late < 0.2, what);
    assert.ok(r.moves <= 10, what);
  }
});

test("what held in a place is kept for that place and that headset, and nonsense isn't taken", () => {
  const box = new Map();
  globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  try {
    assert.equal(held.get("A", "world"), null);
    held.set("A", "world", { sharp: 3, less: 4 }), held.set("A", "golf", { sharp: 6, less: 0, level: 3, top: { level: 2, t: 5 } });
    assert.deepEqual(held.get("A", "world"), { sharp: 3, less: 4, level: null, top: null });
    assert.deepEqual(held.get("A", "golf"), { sharp: 6, less: 0, level: 3, top: { level: 2, t: 5 } });
    assert.equal(held.get("B", "world"), null);
    for (let i = 0; i < 90; i++) held.set("A", `p${i}`, { sharp: 1, less: 1 });
    assert.ok(Object.keys(JSON.parse(box.get("send.vr.best2"))).length <= 40);
    assert.deepEqual(held.get("A", "p89"), { sharp: 1, less: 1, level: null, top: null });
    // (a level that isn't one is none, and the rest of it is good)
    box.set("send.vr.best2", '{"A|world":{"sharp":4,"less":1,"level":7,"top":{"level":0,"t":1}}}'), assert.deepEqual(held.get("A", "world"), { sharp: 4, less: 1, level: null, top: null });
    for (const bad of ["7", "[]", "null", "{", '{"A|world":{"sharp":99,"less":1}}', '{"A|world":{"sharp":"2","less":-1}}']) box.set("send.vr.best2", bad), assert.equal(held.get("A", "world"), null, bad);
  } finally {
    delete globalThis.localStorage;
  }
  assert.equal(held.get("A", "world"), null);
});

test("two ways to draw: the other one is tried where the first doesn't hold all there is, and the better one stays for two weeks", () => {
  const box = new Map(), day = 864e5, T = 1e12, all = { full: 1, sharp: 1, less: 1 };
  assert.equal(ways.pick("A", "world"), "two", "where nothing's kept");
  globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  try {
    assert.equal(ways.pick("A", "world", T), "two");
    ways.note("A", "world", "two", all, T), assert.equal(ways.pick("A", "world", T), "two", "all there is: nothing to look for");
    // short of it: too few pictures, or less sharp, or a good deal left out
    for (const [i, few] of [{ full: 0.72, sharp: 1, less: 5 }, { full: 1, sharp: 0.8, less: 1 }, { full: 1, sharp: 1, less: 4 }].entries()) {
      ways.note("A", `p${i}`, "two", few, T), assert.equal(ways.pick("A", `p${i}`, T), "one");
      ways.note("A", `p${i}`, "one", all, T), assert.equal(ways.pick("A", `p${i}`, T + 13 * day), "one");
      ways.note("A", `p${i}`, "one", { full: 0.6, sharp: 0.7, less: 5 }, T), assert.equal(ways.pick("A", `p${i}`, T + 13 * day), "two");
      assert.equal(ways.pick("A", `p${i}`, T + 15 * day), "two", "it's looked at anew");
      assert.equal(ways.pick("B", `p${i}`, T), "two", "another chip is another matter");
    }
    // the same either way: no going to and fro
    ways.note("A", "q", "two", { full: 0.8, sharp: 1, less: 5 }, T), ways.note("A", "q", "one", { full: 0.81, sharp: 1, less: 5 }, T), assert.equal(ways.pick("A", "q", T), "two");
    for (let i = 0; i < 90; i++) ways.note("A", `n${i}`, "two", all, T);
    assert.ok(Object.keys(JSON.parse(box.get("send.vr.ways2"))).length <= 41);
    for (const bad of ["7", "[]", "null", "{", '{"A|world":7}', '{"A|world":{"two":{"full":"x"}}}', '{"A|world":{"two":null}}']) box.set("send.vr.ways2", bad), assert.equal(ways.pick("A", "world", T), "two", bad);
  } finally {
    delete globalThis.localStorage;
  }
});

// --- in VR itself (session.js steer(), govern()): whose picture it is, what's worn there and what's remembered -----------
/** A visit in VR, played by session.js's own lines. store: what this headset remembers; day: how many days later it is. */
function visit({ alone = true, store = new Map(), day = 0, rates = [72, 90], most = 1.25, two = false } = {}) {
  const src = readFileSync(new URL("../../public/js/vr/session.js", import.meta.url), "utf8"), roll = dice(3);
  const asked = [], oops = [], head = { angleTo: () => 0, copy() {}, clone: () => head }, S = {
    best: null, steered: new WeakMap(), age: 0, head: { q: head }, drawer: { engine: null, most, two }, report: { oops: (w) => oops.push(w), step() {} },
    session: { supportedFrameRates: rates && new Float32Array(rates), updateTargetFrameRate: rates && ((r) => (asked.push(r), (box.headset.hz = r), Promise.resolve())) },
  };
  const box = { S, FULL, createGovernor, held, ways, placeOf: (E) => `${box.at}${box.SEE.world && box.SEE.world.api.engine !== E ? "+" : ""}`, WeakMap, Promise, headset: { hz: 72 }, standalone: () => alone, SEE: { world: null }, chipOf: () => "Chip", page: () => box.at, at: "world", Date: { now: () => (day + 1) * 864e5 }, Math };
  const V = runInNewContext(`${src.slice(src.indexOf("const LEVELS = "), src.indexOf("\n}\n", src.indexOf("function govern(")) + 2)}\n({ steer, sharp, govern, bare })`, box);
  const as = (fn) => {
    const was = globalThis.localStorage;
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    try {
      return fn();
    } finally {
      globalThis.localStorage = was;
    }
  };
  return {
    S, V, asked, oops, box,
    /** In a place for s seconds: page(less, tier), chip(sharp, tier). */
    play(E, s, page, chip) {
      return as(() => {
        V.steer(E), (S.drawer.engine = E);
        for (let t = 0; t < s; ) {
          const beat = 1000 / box.headset.hz, own = page(E.worn?.every ? FULL.findIndex((f) => f.dist === E.worn.dist && f.every === E.worn.every) : 0, E.worn?.tier) * (0.95 + 0.1 * roll());
          const ms = Math.ceil(Math.max(own, chip(V.sharp(), E.worn?.tier)) / beat - 0.02) * beat;
          (t += ms / 1000), (S.age += ms / 1000), V.steer(E), V.govern(E, ms, own);
        }
        return this;
      });
    },
  };
}
const engine = (more = {}) => ({ worn: undefined, wears: [], renderer: { getContext: () => ({}) }, wear(L) { (this.worn = L), this.wears.push(L); }, ...more });

test("vr: a headset begins with its shadows on and a little under all there is, at 72 a second", () => {
  const v = visit(), E = engine();
  v.play(E, 1, () => 9, () => 9);
  assert.deepEqual({ ...E.wears[0] }, { ...FULL[1], tier: 2 }), assert.deepEqual([v.asked[0], v.V.sharp()], [72, 1]);
  const pc = visit({ alone: false, rates: null }), F = engine();
  pc.play(F, 1, () => 5, () => 5), assert.deepEqual({ ...F.wears[0] }, { ...FULL[0], tier: 3 }, "a computer: all of it"), assert.deepEqual(pc.asked, []);
});

test("vr: a place that's too much for a headset with all left out is built smaller there from the next visit on, for a week", () => {
  const store = new Map(), slow = (less, tier) => (tier === 1 ? 9 : 40), ok = () => 9;
  const E = engine();
  visit({ store }).play(E, 90, slow, ok);
  assert.ok(E.wears.every((L) => L.tier === 2), "never in the middle of one"), assert.equal(E.wears.at(-1).dist, FULL.at(-1).dist);
  const F = engine();
  visit({ store }).play(F, 200, (less, tier) => (tier === 1 ? 3 : 40), ok);
  assert.ok(F.wears.every((L) => L.tier === 1)), assert.equal(F.wears.at(-1).dist, 1, "and there it has all of that");
  const G = engine(), H = engine(), other = engine();
  visit({ store, day: 3 }).play(G, 60, (less, tier) => (tier === 1 ? 3 : 40), ok), assert.equal(G.wears[0].tier, 1, "within the week it isn't tried again");
  visit({ store, day: 9 }).play(engine(), 120, () => 3, ok), visit({ store, day: 9 }).play(H, 1, ok, ok), assert.equal(H.wears[0].tier, 2, "after it, it is");
  const o = visit({ store });
  (o.box.at = "golf"), o.play(other, 1, ok, ok), assert.equal(other.wears[0].tier, 2, "another place has its own");
});

test("vr: a visit that doesn't get all its pictures one way is drawn the other way next time, and goes on with the better", () => {
  const store = new Map(), day = 864e5, pick = (at) => { globalThis.localStorage = { getItem: (k) => store.get(k) ?? null }; try { return ways.pick("Chip", at, day); } finally { delete globalThis.localStorage; } };
  // (a door opened, a look inside: too short to say anything)
  visit({ store, two: true }).play(engine(), 15, () => 30, () => 9), assert.equal(store.get("send.vr.ways2"), undefined);
  // both eyes at once: the page is quick, and the chip has too much to do, however small and empty the picture gets
  visit({ store, two: true }).play(engine(), 90, () => 5, () => 21);
  const o = () => JSON.parse(store.get("send.vr.ways2"))["Chip|world"];
  assert.ok(o().two.full > 0.45 && o().two.full < 0.55, store.get("send.vr.ways2")), assert.equal(pick("world"), "one"), assert.equal(pick("golf"), "two");
  visit({ store }).play(engine(), 90, () => 9, () => 9);
  assert.ok(o().one.full > 0.98 && o().two), assert.equal(pick("world"), "one");
  // somewhere that all goes well: that's how it stays
  const g = visit({ store, two: true });
  (g.box.at = "golf"), g.play(engine(), 60, () => 6, () => 9), assert.equal(pick("golf"), "two");
});

test("vr: a place with room to spare is built finer from the next visit on", () => {
  const store = new Map(), E = engine(), F = engine();
  const v = visit({ store }).play(E, 200, () => 4, (k) => 4 * k * k);
  assert.ok(E.wears.every((L) => L.tier === 2)), assert.equal(v.V.sharp(), 1.2, "as sharp as it shows, meanwhile"), assert.equal(v.asked.at(-1), 90);
  visit({ store }).play(F, 1, () => 4, () => 4), assert.equal(F.wears[0].tier, 3);
});

test("vr: from one place to another and back: each has its own, and goes on as it was", () => {
  const v = visit(), A = engine(), B = engine(), fine = () => 9;
  v.box.SEE.world = { api: { engine: A } }; // (the world, and a race started from it)
  v.play(A, 60, () => 20, fine);
  const was = { ...A.worn };
  assert.ok(was.dist < 1), v.play(B, 5, fine, fine), assert.equal(A.worn, null, "what you've left is its own again"), assert.equal(B.worn.dist, 1);
  v.play(A, 1, () => 13, fine), assert.deepEqual({ ...A.worn }, was), assert.equal(B.worn, null);
  // (one that's over and can't be changed any more doesn't keep the next from its picture)
  A.wear = () => { throw new Error("it's gone"); };
  v.play(B, 1, fine, fine), assert.deepEqual([v.oops, v.S.best.E === B], [["bare"], true]);
  v.V.bare(v.S), assert.deepEqual([B.worn, v.S.best], [null, null]);
});

test("vr: a quality you've picked is left alone, and the waiting room is as it is", () => {
  const v = visit(), E = engine({ pinned: true });
  v.play(E, 60, () => 40, () => 40);
  assert.equal(E.wears.length, 1), assert.equal(v.V.sharp(), 1);
  const w = visit(), F = engine();
  w.play(F, 60, () => 9, (k) => 30 * k), assert.ok(w.V.sharp() < 1), (w.S.drawer.engine = {}), assert.equal(w.V.sharp(), 1);
});
