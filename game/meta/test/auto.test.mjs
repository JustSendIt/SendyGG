// Auto on a page (public/js/meta/auto.js, steered by vr/govern.js), played to screens of all kinds: a computer whose page is
// what's slow, one whose graphics chip is, one that's slow whatever is drawn, a phone, a screen of 60, 120 and 240 a second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SHARPS, createAuto, crisp, fullOf, kept } from "../../public/js/meta/auto.js";
import { PERF, createPacer } from "../../public/js/meta/perf.js";

const dice = (seed) => () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296);
/** What each step of less leaves of the page's work, and of the chip's. */
const PAGE = [1, 0.9, 0.82, 0.74, 0.68, 0.58, 0.5, 0.42], CHIP = [1, 0.96, 0.92, 0.82, 0.62, 0.5, 0.42, 0.36];

/**
 * A screen of hz a second and a device that takes page(less, t) ms of its page's time and chip(scale, less, t) ms of its graphics
 * chip's for a picture; one that isn't done when the next is due comes one later. s: how long. → how it was at the end.
 */
function play(auto, { page, chip, hz = 60, s = 60, seed = 3, hitch = () => 0, strict = false }) {
  const roll = dice(seed), beat = 1000 / hz, log = [], tail = [];
  auto.screen = beat;
  let t = 0, owed = 0;
  while (t < s * 1000) {
    const k = auto.slower, L = auto.look, less = auto.lessNow ?? fullIndex(L), own = page(less, t / 1000) * (0.95 + 0.1 * roll());
    const all = Math.max(own, chip(L.scale, less, t / 1000) * (0.95 + 0.1 * roll())) + hitch(t / 1000);
    // (strict: a browser that begins the next picture only at a beat of the screen; most have one in hand, and are late by turns)
    owed = strict ? 0 : Math.max(0, owed);
    const n = Math.max(k, Math.ceil((all - owed) / beat - 0.02)), ms = n * beat;
    owed = Math.min(beat, owed + ms - all);
    (t += ms), (auto.budget = beat * k);
    if (t > s * 1000 - 10000) tail.push(ms);
    if (auto.frame(ms, own) >= 0) log.push({ t: +(t / 1000).toFixed(1), scale: auto.look.scale, less: fullIndex(auto.look), slower: auto.slower });
  }
  const mean = tail.reduce((a, b) => a + b, 0) / tail.length, off = tail.filter((x) => Math.abs(x - mean) > beat * 0.6).length / tail.length;
  return { scale: auto.look.scale, less: fullIndex(auto.look), slower: auto.slower, fps: Math.round(1000 / mean), uneven: +off.toFixed(3), log };
}
const FULL3 = fullOf(3), fullIndex = (L) => FULL3.findIndex((f) => Object.keys(f).every((k) => f[k] === L[k]));
const say = (r) => JSON.stringify(r);

test("auto: the tables: every step has less in it, and the first ones nothing you'd miss", () => {
  for (const base of [1, 2, 3]) {
    const f = fullOf(base);
    assert.deepEqual(f[0], { shadow: 1, bloom: true, grass: 1, dist: 1, every: 1, tier: base });
    for (let i = 1; i < f.length; i++) for (const k of ["shadow", "grass", "dist", "tier"]) assert.ok(f[i][k] <= f[i - 1][k], `${k} at ${i}`);
    assert.deepEqual([f.at(-1).tier, f.at(-1).shadow], [1, 0]);
    assert.ok(f[1].dist === 1 && f[1].shadow === 1 && f[1].bloom, "the first: shadows made half as often");
    assert.ok(fullOf(base, true).every((x) => x.shadow > 0 && x.tier === base), "a headset's page keeps its shadows and its level");
  }
  assert.ok(SHARPS.at(-1) === 1 && SHARPS.every((v, i) => !i || v > SHARPS[i - 1]));
  assert.deepEqual([crisp(1), crisp(2), crisp(3), crisp(0.8)], [1, 1.45, 1.9, 0.8]);
});

test("auto: a computer with room to spare draws all there is, at every dot and every beat of its screen", () => {
  for (const hz of [60, 75, 120, 144, 240]) {
    const r = play(createAuto({ dpr: () => 2 }), { page: () => 3, chip: (s) => 3.4 * s * s, hz });
    assert.deepEqual([r.scale, r.less, r.slower, r.fps], [1, 0, 1, hz], say(r));
  }
});

test("auto: a slow page never makes the picture less sharp", () => {
  // (a screen of 120: what's hardly seen goes, and that's enough)
  const a = play(createAuto({ dpr: () => 2 }), { page: (l) => 9.4 * PAGE[l], chip: () => 3, hz: 120 });
  assert.ok(a.scale === 1 && a.less >= 1 && a.less <= 3 && a.fps > 114, say(a));
  // (too slow for 120 whatever is hardly seen: all of it, at an even 60)
  const b = play(createAuto({ dpr: () => 2 }), { page: (l) => 12.5 * PAGE[l], chip: () => 3, hz: 120 });
  assert.deepEqual([b.scale, b.less, b.slower, b.fps, b.uneven], [1, 0, 2, 60, 0], say(b));
  // (a screen of 60)
  for (const strict of [false, true]) {
    const c = play(createAuto({ dpr: () => 1 }), { page: (l) => 24 * PAGE[l], chip: () => 6, hz: 60, strict });
    assert.ok(c.scale === 1 && c.less >= 3 && c.fps > 55, say(c));
  }
});

test("auto: a slow graphics chip gets a smaller picture, never one you'd see the dots of", () => {
  const a = play(createAuto({ dpr: () => 2 }), { page: () => 4, chip: (s, l) => 24 * s * s * CHIP[l], hz: 60 });
  assert.ok(a.scale >= 0.75 && a.scale < 1 && a.less === 0 && a.fps > 56, say(a));
  // (not enough: some of what's in it goes, before it's any less sharp)
  const b = play(createAuto({ dpr: () => 2 }), { page: () => 4, chip: (s, l) => 32 * s * s * CHIP[l], hz: 60, s: 75 });
  assert.ok(b.scale === 0.75 && b.less >= 1 && b.fps > 56, say(b));
  // (a plain screen's own dots are all it has: they stay while there's anything else to give)
  for (const strict of [false, true]) {
    const c = play(createAuto({ dpr: () => 1 }), { page: () => 4, chip: (s, l) => 22 * s * s * CHIP[l], hz: 60, s: 75, strict });
    assert.ok(c.scale === 1 && c.less >= 3 && c.fps > 56, say(c));
  }
  // (and a hopeless one is no worse than three quarters of them)
  const d = play(createAuto({ dpr: () => 1 }), { page: () => 4, chip: (s, l) => 90 * s * s * CHIP[l], hz: 60, s: 120 });
  assert.ok(d.scale >= 0.75 && d.less === FULL3.length - 1, say(d));
  // (a fast screen: 120 a second only as long as the picture stays clean)
  const e = play(createAuto({ dpr: () => 2 }), { page: () => 3, chip: (s, l) => 14 * s * s * CHIP[l], hz: 120, s: 75 }), f = play(createAuto({ dpr: () => 2 }), { page: () => 3, chip: (s, l) => 20 * s * s * CHIP[l], hz: 120, s: 90 });
  assert.ok(e.slower === 1 && e.scale === 0.75 && e.fps > 114, say(e));
  assert.ok(f.slower === 2 && f.scale === 0.85 && f.less === 0 && f.fps >= 59 && f.uneven < 0.03, say(f));
});

test("auto: where nothing it can do helps, you keep all of the picture", () => {
  // 48 a second whatever is drawn (another program has the computer)
  const a = play(createAuto({ dpr: () => 2 }), { page: () => 5, chip: () => 20.8, hz: 60, s: 120 });
  assert.deepEqual([a.scale, a.less], [1, 0], say(a));
  assert.ok(a.log.length <= 12, say(a));
  // (on a fast screen that's an even 60)
  const b = play(createAuto({ dpr: () => 2 }), { page: () => 4, chip: () => 10.5, hz: 120, s: 120 });
  assert.deepEqual([b.scale, b.less, b.slower, b.fps, b.uneven], [1, 0, 2, 60, 0], say(b));
});

test("auto: a place that fills in, or one long wait, is no reason to take anything away", () => {
  const roll = dice(11);
  const a = play(createAuto({ dpr: () => 2 }), { page: () => 5, chip: () => 5, hz: 60, s: 60, hitch: () => (roll() < 0.012 ? 90 : 0) });
  assert.deepEqual([a.scale, a.less, a.log.length], [1, 0, 0], say(a));
});

test("auto: from a crowded place into an empty one: all of it comes back, step by step, and it stands still", () => {
  const r = play(createAuto({ dpr: () => 2 }), { page: (l, t) => (t < 40 ? 21 : 9) * PAGE[l], chip: () => 5, hz: 60, s: 110 });
  assert.deepEqual([r.scale, r.less, r.fps], [1, 0, 60], say(r));
  assert.ok(r.log.length < 20 && r.log.at(-1).t < 90, say(r));
});

test("auto: a phone begins a little under everything, at an even 60, and works its way up", () => {
  const p = createAuto({ base: 2, touch: true, dpr: () => 3 });
  assert.deepEqual([p.look.scale, p.look.every, p.look.tier], [0.75, 2, 2]);
  const r = play(p, { page: () => 7, chip: (s) => 9 * s * s, hz: 120 });
  assert.deepEqual([r.scale, r.slower, r.fps], [1, 2, 60], say(r));
});

test("auto: a hundred devices, dealt at random: none goes to and fro, each is even, and none is blurred for a slow page", () => {
  const roll = dice(99);
  for (let i = 0; i < 100; i++) {
    const hz = [60, 60, 90, 120, 120, 144][Math.floor(roll() * 6)], dpr = [1, 1, 1.25, 1.5, 2, 2, 3][Math.floor(roll() * 7)], page = 3 + 22 * roll() ** 2, chip = 2 + 30 * roll() ** 2;
    const auto = createAuto({ dpr: () => dpr }), r = play(auto, { page: (l) => page * PAGE[l], chip: (s, l) => chip * s * s * CHIP[l], hz, s: 150, seed: i + 5 });
    const told = `${i}: ${hz} Hz, @${dpr}, page ${page.toFixed(1)}, chip ${chip.toFixed(1)}: ${say(r)}`;
    assert.ok(r.log.filter((x) => x.t > 60).length <= 6, told);
    if (chip < 0.9 * page && chip < 900 / hz) assert.equal(r.scale, 1, told);
    assert.ok(Math.min(3, dpr) * r.scale >= Math.min(1, dpr) * 0.75 - 0.01, told);
    if (r.less < FULL3.length - 1) assert.ok(r.fps >= 52, told);
  }
});

test("auto: what held in a place on this screen is where it begins the next time, and nonsense isn't taken", () => {
  const was = globalThis.localStorage, box = new Map();
  globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)) };
  try {
    const at = () => "world 1512x982@2", slow = { page: (l) => 23 * PAGE[l], chip: () => 5, hz: 60, s: 60 };
    const a = play(createAuto({ dpr: () => 2, at }), slow);
    assert.ok(a.less > 1), assert.equal(kept.get(at())?.less, a.less);
    const b = createAuto({ dpr: () => 2, at });
    assert.equal(fullIndex(b.look), a.less, "at once");
    assert.equal(fullIndex(createAuto({ dpr: () => 2, at: () => "golf 1512x982@2" }).look), 0, "elsewhere all of it");
    for (const bad of ['{"x":{"sharp":-1,"less":0}}', '{"x":{"sharp":99,"less":0}}', "[]", "null", "{", '{"x":7}']) box.set("sendy.look", bad), assert.equal(kept.get("x"), null, bad);
  } finally {
    globalThis.localStorage = was;
  }
});

test("auto: with every other picture left out, the ones that are drawn come evenly", () => {
  const auto = { slower: 2, screen: 0, budget: 0, frame: (ms) => (gaps.push(ms), -1) }, gaps = [], pacer = createPacer({ auto });
  assert.equal(PERF.cap, 0);
  const roll = dice(4);
  let drawn = 0;
  for (let i = 0; i < 600; i++) if (pacer.begin(5000 + i * (1000 / 120) + (roll() - 0.5) * 0.3)) drawn++, pacer.end();
  assert.ok(Math.abs(drawn - 300) <= 6, `${drawn} of 600`);
  const later = gaps.slice(12);
  assert.ok(later.every((g) => Math.abs(g - 1000 / 60) < 2), "a sixtieth apart, each of them");
  assert.ok(Math.abs(auto.budget - 1000 / 60) < 1 && Math.abs(auto.screen - 1000 / 120) < 0.5);
});

test("a picture that's late because the world is being built says nothing about the graphics", () => {
  const seen = [], auto = { slower: 1, screen: 0, budget: 0, frame: (ms) => (seen.push(Math.round(ms)), -1) }, pacer = createPacer({ auto });
  let t = 1000;
  const picture = (ms, busy) => ((t += ms), pacer.begin(t), pacer.end(busy));
  for (let i = 0; i < 30; i++) picture(1000 / 60, 0);
  seen.length = 0;
  picture(25, 8), picture(25, 0), picture(20, 8), picture(1000 / 60, 8), picture(70, 60), picture(70, 8);
  assert.deepEqual(seen, [17, 25, 17, 17, 17, 62], "only what's left of its lateness counts, and an early one stays what it was");
});
