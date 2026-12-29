// The mountains' ground asks for a trail's nearest point a million times (public/js/meta/ski/resort.js): only the runs of its
// line that can hold it are looked at. Here every answer is held against looking at all of them, to the last digit.
//   node --test game/meta/test/ski-nearest.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { pin as clamp, smooth } from "../../public/js/helpers.js";

const sky = JSON.parse(fs.readFileSync(new URL("../../public/meta/sky.json", import.meta.url), "utf8"));
/** As it was: every stretch in turn, the first of the nearest. */
function plain(T, a, d) {
  if (a < T.box[0] || a > T.box[2] || d < T.box[1] || d > T.box[3]) return { w: 0 };
  let best = Infinity;
  const P = T.line, o = {};
  for (let i = 1; i < P.length; i++) {
    const [a0, d0] = P[i - 1], [a1, d1] = P[i], ea = a1 - a0, ed = d1 - d0, L2 = ea * ea + ed * ed;
    const k = clamp(((a - a0) * ea + (d - d0) * ed) / L2, 0, 1), pa = a0 + ea * k, pd = d0 + ed * k, dd = (a - pa) ** 2 + (d - pd) ** 2;
    if (dd >= best) continue;
    best = dd;
    const L = Math.sqrt(L2);
    Object.assign(o, { s: T.s[i - 1] + L * k, ca: pa, cd: pd, ta: ea / L, td: ed / L });
    o.along = k <= 0 && i === 1 ? ((a - a0) * ea + (d - d0) * ed) / L : k >= 1 && i === P.length - 1 ? ((a - a1) * ea + (d - d1) * ed) / L : 0;
  }
  o.l = o.ta * (d - o.cd) - o.td * (a - o.ca), o.dist = Math.abs(o.l);
  o.w = o.along < -12 || o.along > 12 ? 0 : (1 - smooth(T.w / 2, T.reach, o.dist)) * (1 - smooth(0, 12, Math.abs(o.along)));
  return o;
}

test("a trail's nearest point is the very same as when every stretch of it is looked at", () => {
  const M = mountainsOf(sky);
  let seed = 7, on = 0, off = 0, trails = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
  const look = (A, T, a, d) => {
    const is = plain(T, a, d), w = A.corridor(T, a, d), at = `${T.id} at ${a}, ${d}`;
    assert.ok(Object.is(w, is.w) || (w === 0 && is.w === 0), `${at}: ${w} instead of ${is.w}`);
    if (!(is.w > 0)) return void off++;
    for (const k of ["s", "l", "ca", "cd", "ta", "td", "along", "dist"]) assert.ok(Object.is(A.nearestOf[k], is[k]), `${at}, ${k}: ${A.nearestOf[k]} instead of ${is[k]}`);
    on++;
  };
  for (const A of M.areas)
    for (const T of A.trails) {
      trails++;
      const [a0, d0, a1, d1] = T.box;
      for (let i = 0; i < 400; i++) look(A, T, a0 + (a1 - a0) * rnd(), d0 + (d1 - d0) * rnd());
      // along it, out to a little past its reach on either side; on its corners to the digit; and round its two ends
      for (let i = 0; i < T.line.length; i++) {
        const [a, d] = T.line[i], r = T.reach * 1.3 * rnd(), th = rnd() * 7;
        look(A, T, a, d), look(A, T, a + Math.cos(th) * r, d + Math.sin(th) * r);
      }
      for (const [a, d] of [T.line[0], T.line.at(-1)]) for (let i = 0; i < 200; i++) look(A, T, a + (rnd() - 0.5) * 2.6 * T.reach, d + (rnd() - 0.5) * 2.6 * T.reach);
    }
  assert.ok(trails > 20 && on > 5000 && off > 5000, `${trails} trails, ${on} on them, ${off} off`);
});

test("and few of them are looked at", () => {
  const M = mountainsOf(sky);
  let runs = 0, all = 0;
  for (const A of M.areas) for (const T of A.trails) (runs += T.runs.length / 4), (all += T.line.length - 1), assert.ok(T.far < Infinity && T.far >= T.reach ** 2, T.id);
  assert.ok(runs < all / 6, `${runs} runs for ${all} stretches`);
});
