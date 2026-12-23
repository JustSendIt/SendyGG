/**
 * helpers.js: each shared helper answers exactly as the copies it replaced did (2026-12-14: 337 copies in 224 files became
 * these). OLD holds every way those copies were written; each is run beside its helper over ordinary numbers and the
 * awkward ones: NaN, −0, infinities, huge and tiny values, bounds the wrong way round, strings, nothing at all. The
 * same answer means the same bits (Object.is), or both throwing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as H from "../../public/js/helpers.js";
import { fmtN } from "../../public/js/engine/fmt.js";

const clampA = (v, a, b) => Math.max(a, Math.min(b, v)), clampB = (v, a, b) => (v < a ? a : v > b ? b : v), n = (v) => Number(v ?? 0);
const OLD = {
  clamp: [(v, a, b) => Math.max(a, Math.min(b, v))],
  pin: [(x, a, b) => (x < a ? a : x > b ? b : x)],
  clamp01: [(v) => Math.max(0, Math.min(1, v))],
  pin01: [(v) => (v < 0 ? 0 : v > 1 ? 1 : v)],
  clampAbs: [(v, m) => Math.max(-m, Math.min(m, v))],
  // (smooth's copies held t three ways: in place, and by either clamp. Between 0 and 1 the two clamps can only differ
  // on −0, and t * t has no sign)
  smooth: [
    (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); },
    (a, b, x) => { const k = clampA((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); },
    (a, b, x) => { const k = clampB((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); },
  ],
  smoothT: [(k) => k * k * (3 - 2 * k)],
  smooth01: [(k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k)), (f) => (f < 0 ? 0 : f > 1 ? 1 : f * f * (3 - 2 * f))],
  easeOut: [(f) => 1 - (1 - f) * (1 - f)],
  lerp: [(a, b, k) => a + (b - a) * k],
  damp: [(a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt))],
  wrapAngle: [(r) => Math.atan2(Math.sin(r), Math.cos(r))],
  round1: [(n) => Math.round(n * 10) / 10],
  round2: [(v) => Math.round(v * 100) / 100],
  hzOf: [(n) => 440 * 2 ** ((n - 69) / 12), (m) => 440 * Math.pow(2, (m - 69) / 12)],
  num: [(v) => Number(v ?? 0)],
  whole: [(n) => Math.round(n).toLocaleString("en-US")],
  timesOf: [(bps) => `${(Number(bps) / 10000).toLocaleString("en-US", { maximumFractionDigits: 2 })}x`],
  plusBps: [(a, bps) => (BigInt(a) * (10000n + BigInt(bps))) / 10000n],
  sameText: [(a, b) => String(a).toLowerCase() === String(b).toLowerCase()],
  shortAddr: [(a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—")],
  mmss: [(ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }],
  escHtml: [(s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])],
  escCode: [(s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)],
  seedOf: [(str) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)],
  hash2: [(x, z) => { let h = (x * 374761393 + z * 668265263) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }],
};
const NUMBERS = [0, -0, 1, -1, 0.5, -0.25, 1 / 3, 2, 7, 59.999, 360, -1234.5678, 1e-9, -1e-300, Number.MIN_VALUE, 2 ** 31, 2 ** 32 + 1, 2 ** 53, 1e300, -1e300, Infinity, -Infinity, NaN];
const ODD = ["3", "", "0xAb12cD34ef56", "0xab12CD34EF56", `<a href="x">'&'</a>`, "🚀 to the moon", null, undefined, true, 12n, 10n ** 30n, -5n, [4], {}];
// smooth's and smooth01's copies were written more than one way, and those ways part on a BigInt (one throws where another
// answers). Every copy sat in a file that draws or moves things, in meters, with no BigInt in it, so they're held alike
// for everything else.
const NO_BIGINTS = ["smooth", "smooth01"];
const run = (f, args) => {
  try {
    return { got: f(...args) };
  } catch (e) {
    return { threw: e.constructor.name };
  }
};
const say = (x) => (typeof x === "bigint" ? `${x}n` : Object.is(x, -0) ? "-0" : JSON.stringify(x) ?? String(x));
function agree(name, f, old, args) {
  const a = run(f, args), b = run(old, args);
  assert.ok(Object.is(a.got, b.got) && a.threw === b.threw, `${name}(${args.map(say).join(", ")}): ${say(a.got ?? a.threw)}, where the copy gave ${say(b.got ?? b.threw)}`);
}
/** Every way to fill `arity` places from `values`. */
function* fill(values, arity) {
  if (!arity) return void (yield []);
  for (const rest of fill(values, arity - 1)) for (const v of values) yield [v, ...rest];
}
// a fixed run of random numbers, so a failure comes again
let seed = 20261214;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * 10 ** ((seed % 9) - 3);

test("helpers: each answers as the copies it replaced, the awkward values included", () => {
  for (const [name, olds] of Object.entries(OLD)) {
    const arity = Math.max(...olds.map((f) => f.length)), values = (arity <= 3 ? [...NUMBERS, ...ODD] : NUMBERS).filter((v) => typeof v !== "bigint" || !NO_BIGINTS.includes(name));
    for (const old of olds) {
      for (const args of fill(values, arity)) agree(name, H[name], old, args);
      for (let i = 0; i < 4000; i++) agree(name, H[name], old, Array.from({ length: arity }, rnd));
    }
  }
  for (const v of [...NUMBERS, ...ODD]) agree("fmtN", fmtN, (x) => n(x).toLocaleString("en-US"), [v]);
});

test("helpers: segDist and segGap, every corner of a segment, one with no length too", () => {
  const olds = {
    segDist: (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(px - (ax + dx * t), pz - (az + dz * t)); },
    segGap: (px, py, ax, ay, bx, by) => { const vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1))); return Math.hypot(px - ax - vx * t, py - ay - vy * t); },
  };
  for (const [name, old] of Object.entries(olds)) {
    for (const args of fill([0, -0, 1, -2.5, 1e300, Infinity, NaN], 6)) agree(name, H[name], old, args);
    for (let i = 0; i < 40000; i++) agree(name, H[name], old, Array.from({ length: 6 }, rnd));
  }
  assert.equal(H.segDist(0, 5, -10, 0, 10, 0), 5);
  assert.equal(H.segDist(13, 4, -10, 0, 10, 0), 5, "past the end: from the end");
  assert.equal(H.segDist(3, 4, 0, 0, 0, 0), 5, "a segment with no length is a point");
});

test("helpers: mix3 and the seeded sources run the same, draw after draw", () => {
  const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  for (const k of NUMBERS) for (const a of NUMBERS) for (const b of NUMBERS) assert.deepStrictEqual(H.mix3([a, b, 1], [b, 3, a], k), mix3([a, b, 1], [b, 3, a], k));
  const mulberries = [
    (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; },
    (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; },
  ];
  const lehmer = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
  for (const s of [0, -0, 1, 7, -1, 0.5, 4663, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 1, 2 ** 32 + 5, 1e20, NaN, Infinity, "77", null, undefined])
    for (const [name, old] of [["mulberry", mulberries[0]], ["mulberry", mulberries[1]], ["lehmer", lehmer]]) {
      const a = H[name](s), b = old(s);
      for (let i = 0; i < 3000; i++) assert.ok(Object.is(a(), b()), `${name}(${say(s)}), draw ${i + 1}`);
    }
});

/** Runs `f` with these globals in place of the real ones. */
function within(globals, f) {
  const kept = Object.entries(globals).map(([k]) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    return f();
  } finally {
    for (const [k, d] of kept) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
  }
}

test("helpers: chance, time, the motion setting and shapes, each asking the browser as its copies did", () => {
  const real = Math.random;
  try {
    for (const r of [0, 0.25, 0.999999999]) {
      Math.random = () => r;
      for (const args of fill([0, -0, 1, -3, 1e300, NaN], 2)) agree("between", H.between, (a, b) => a + Math.random() * (b - a), args);
      for (const list of [[], ["a"], ["a", "b", "c"], "word"]) agree("pick", H.pick, (xs) => xs[Math.floor(Math.random() * xs.length)], [list]);
    }
  } finally {
    Math.random = real;
  }
  const bytes = { getRandomValues: (a) => a.map((_, i) => (i * 37) % 256) };
  within({ crypto: bytes }, () => assert.equal(H.randomHex32(), "0x" + [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")));
  assert.match(H.randomHex32(), /^0x[0-9a-f]{64}$/);
  within({ performance: { now: () => 1234.5 } }, () => assert.equal(H.seconds(), 1.2345));
  const waits = [];
  within({ setTimeout: (f, ms) => waits.push([f, ms]) }, () => H.sleep(250));
  assert.equal(waits[0][1], 250);
  // either way of asking (the setting first, the system first) says the same
  for (const off of [false, true])
    for (const sys of [false, true]) {
      const asked = [], page = { document: { documentElement: { classList: { contains: (c) => c === "motion-off" && off } } }, matchMedia: (q) => (asked.push(q), { matches: sys }) };
      within(page, () => {
        assert.equal(H.reducedMotion(), off || sys);
        assert.equal(H.reducedMotion(), matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("motion-off"));
      });
      assert.ok(asked.every((q) => q === "(prefers-reduced-motion: reduce)"));
    }
  const shape = (index, names) => ({ index, attributes: Object.fromEntries(names.map((k) => [k, k])), deleteAttribute(k) { delete this.attributes[k]; }, toNonIndexed() { return shape(null, Object.keys(this.attributes)); } });
  const whole = shape({}, ["position", "normal", "uv", "color", "uv1"]), loose = shape(null, ["position", "uv"]);
  const flat = H.plainGeo(whole);
  assert.deepEqual([flat === whole, flat.index, Object.keys(flat.attributes)], [false, null, ["position", "normal", "color"]], "an indexed shape comes back as a new one");
  assert.ok(H.plainGeo(loose) === loose && !("uv" in loose.attributes), "a loose one is trimmed in place");
});

test("helpers: the two that look alike differ where they say they do", () => {
  assert.deepEqual([H.clamp(5, 9, 1), H.pin(5, 9, 1), H.clamp(10, 9, 1), H.pin(10, 9, 1)], [9, 9, 9, 1], "bounds the wrong way round");
  assert.ok(Object.is(H.clamp(-0, 0, 1), 0) && Object.is(H.pin(-0, 0, 1), -0), "−0");
  assert.ok(Object.is(H.clamp01(-0), 0) && Object.is(H.pin01(-0), -0), "−0 in 0…1");
  let apart = 0;
  for (let i = 0; i < 20000; i++) {
    const p = Array.from({ length: 6 }, rnd);
    if (H.segDist(...p) !== H.segGap(...p)) apart++;
  }
  assert.ok(apart > 0, "segDist and segGap still round differently: if they ever agree, one can go");
  assert.equal(H.escHtml("it's"), "it's");
  assert.equal(H.escCode("it's"), "it&#39;s");
});

test("helpers: the file imports nothing and does nothing when it loads, so the server and any page can have it", () => {
  const src = readFileSync(new URL("../../public/js/helpers.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /^\s*import\b/m);
  assert.doesNotMatch(src, /\bfrom\s*["']/);
  assert.doesNotMatch(src, /\bimport\s*\(/);
  for (const line of src.split("\n")) if (/^\S/.test(line)) assert.match(line, /^(\/\/|\/\*\*|export (const|function) |\}|\];|\);)/, `only exports at the top level: ${line}`);
  for (const [k, v] of Object.entries(H)) assert.equal(typeof v, "function", k);
});
