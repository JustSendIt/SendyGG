// The night-ski floodlights (public/js/meta/ski/lamps.js): where the poles stand on the real mountains (every trail,
// just past its edge, never on another trail, a plaza, under a chairlift or in a tree), the switch (each trail's circuit
// trips as night falls and goes off at dawn without flapping), a lamp's warm-up, and the pools the snow draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSky } from "../rings.mjs";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { circuitOn, LAMPS, lampGlow, lampSpots, pickPools } from "../../public/js/meta/ski/lamps.js";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const cells = new Map();
for (const t of M.trees()) {
  const k = `${Math.floor(t.x / 8)},${Math.floor(t.z / 8)}`;
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(t);
}
const treeAt = (x, z) => (cells.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`) ?? []).some((t) => (x - t.x) ** 2 + (z - t.z) ** 2 < (0.45 * t.s) ** 2);
const S = lampSpots(M, { treeAt });

test("night-ski lamps: every trail is lit, poles just past its edge taking turns side to side, aimed back across it", () => {
  assert.deepEqual(S, lampSpots(M, { treeAt }), "the same every time");
  for (const T of M.trails) {
    const mine = S.filter((p) => p.trail === T.id);
    const room = Math.floor((T.len - 24) / LAMPS.every) + 1;
    assert.ok(mine.length >= Math.max(3, Math.floor(room * 0.8)), `${T.id}: ${mine.length} of ${room}`);
    for (const p of mine) {
      const on = M.trailAt(p.x, p.z).trail;
      assert.ok(!on || on.id === T.id, `${T.id} #${p.i} stands on ${on?.id}`);
      const aim = M.trailAt(p.ax, p.az).trail;
      assert.equal(aim?.id, T.id, `${T.id} #${p.i} aims at its own trail`);
      assert.ok(!M.inPlaza(p.x, p.z) && M.onMountains(p.x, p.z) && !treeAt(p.x, p.z));
      const d = Math.hypot(p.ax - p.x, p.az - p.z);
      assert.ok(Math.abs(d - (T.w / 3 + LAMPS.out)) < 1.5, `${T.id} #${p.i}: ${d.toFixed(1)} m to its pool`);
    }
  }
  for (const L of M.lifts)
    for (let k = 1; k < L.path.length; k++)
      for (const p of S) {
        const a = L.path[k - 1], b = L.path[k];
        const vx = b.x - a.x, vz = b.z - a.z, u = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / (vx * vx + vz * vz)));
        assert.ok(Math.hypot(p.x - a.x - vx * u, p.z - a.z - vz * u) >= LAMPS.liftGap, `${p.trail} #${p.i} under ${L.id}`);
      }
});

test("night-ski lamps: a trail's circuit trips as night falls and goes off at dawn, without flapping at the edge", () => {
  for (const p of S) assert.ok(p.th >= LAMPS.on[0] && p.th <= LAMPS.on[1]);
  assert.ok(new Set(S.map((p) => p.th)).size > 10, "the trails don't all switch at once");
  const th = 0.4;
  assert.equal(circuitOn(0, th, false), false, "off by day");
  assert.equal(circuitOn(1, th, false), true, "on at night");
  assert.equal(circuitOn(th - 0.02, th, true), true, "a little lighter: still on");
  assert.equal(circuitOn(th + 0.02, th, false) && circuitOn(th - 0.02, th, true), true);
  assert.equal(circuitOn(th - LAMPS.off - 0.01, th, true), false, "off once it's lighter again");
});

test("night-ski lamps: each strikes with a flicker and warms up to full; reduced motion just fades up", () => {
  assert.equal(lampGlow(-1), 0);
  assert.equal(lampGlow(LAMPS.warm), 1);
  const early = [0.03, 0.1, 0.18, 0.25, 0.33].map((a) => lampGlow(a));
  assert.ok(Math.max(...early) - Math.min(...early) > 0.4, "it flickers as it strikes");
  let last = 0;
  for (let a = 0.46; a < LAMPS.warm; a += 0.05) {
    const g = lampGlow(a);
    assert.ok(g >= last && g < 1, `warming at ${a.toFixed(2)} s`), (last = g);
  }
  for (let a = 0.01; a < LAMPS.warm; a += 0.05) assert.ok(Math.abs(lampGlow(a, true) - a / LAMPS.warm) < 1e-9);
});

test("night-ski lamps: the snow draws the nearest lit pools, fading out before the cut so none pops as you ski", () => {
  const glow = new Float32Array(S.length).fill(1);
  const x = S[20].ax, z = S[20].az;
  const p = pickPools(S, glow, x, z, LAMPS.lit);
  assert.ok(p.length > 4 && p.length <= LAMPS.lit);
  assert.equal(p[0].i, 20, "the one you're in first");
  assert.ok(p[0].k > 0.99);
  const d = (q) => Math.hypot(S[q.i].ax - x, S[q.i].az - z);
  for (let k = 1; k < p.length; k++) assert.ok(d(p[k]) >= d(p[k - 1]), "nearest first");
  if (p.length === LAMPS.lit) assert.ok(p.at(-1).k < 0.25, "the last one in has nearly faded");
  for (const q of p) assert.ok(d(q) < LAMPS.near);
  assert.deepEqual(pickPools(S, new Float32Array(S.length), x, z, 24), [], "nothing lit: no pools");
  const half = Float32Array.from(glow, (_, i) => (i === 20 ? 0.5 : 0));
  assert.deepEqual(pickPools(S, half, x, z, 8).map((q) => [q.i, q.k]), [[20, 0.5]], "a pool is as bright as its lamp");
});
