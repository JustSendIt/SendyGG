// The wind over the islands (public/js/meta/wind.js): a calm breeze, and gusts drawn from the UTC clock that
// start every 8–40 s, sweep across the world as a travelling front and fade. The grass and flower shaders sum
// the same terms (WIND_GLSL); these check the schedule and the CPU side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WIND, WIND_GLSL, createWind, gustOf, gustPush, gustsAt, prevailing } from "../../public/js/meta/wind.js";

// the islands' bounds (layout3d.json today: x −227..251, z −216..208)
const B = { x0: -227, z0: -216, x1: 251, z1: 208 };
const K0 = Math.floor(Date.UTC(2026, 10, 3, 12) / 1000 / WIND.slot);

test("a gust starts every 8 to 40 seconds", () => {
  let lo = Infinity, hi = 0;
  for (let k = K0; k < K0 + 3000; k++) {
    const gap = gustOf(k + 1, B).start - gustOf(k, B).start;
    lo = Math.min(lo, gap);
    hi = Math.max(hi, gap);
  }
  assert.ok(lo >= 8 && hi <= 40, `gaps ${lo.toFixed(1)}–${hi.toFixed(1)} s`);
  assert.ok(lo < 10 && hi > 38, "and the gaps use the whole range");
});

test("everyone sees the same gusts: the schedule is a function of the UTC clock alone", () => {
  const s = K0 * WIND.slot + 13.37;
  const a = gustsAt(s, B), b = gustsAt(s, B);
  assert.ok(a.length > 0);
  assert.deepEqual(
    a.map((g) => [g.k, g.heading, g.front, g.amp]),
    b.map((g) => [g.k, g.heading, g.front, g.amp]),
  );
  // a client whose clock is half a second off sees the front half a second's travel away
  const c = gustsAt(s + 0.5, B);
  const g0 = a[0], g1 = c.find((g) => g.k === g0.k);
  assert.ok(Math.abs(g1.front - g0.front - g0.speed * 0.5) < 1e-6);
});

test("no gust is ever dropped: at most WIND.live are in flight, and each lives under WIND.live slots less the jitter", () => {
  let most = 0;
  for (let k = K0; k < K0 + 2000; k++) {
    const g = gustOf(k, B);
    assert.ok(g.life < WIND.live * WIND.slot - WIND.jitter, `gust ${k} lives ${g.life.toFixed(1)} s`);
  }
  for (let s = K0 * WIND.slot; s < (K0 + 600) * WIND.slot; s += 0.7) {
    let alive = 0;
    for (let k = Math.floor(s / WIND.slot) - 6; k <= Math.floor(s / WIND.slot); k++) {
      const g = gustOf(k, B);
      if (s >= g.start && s <= g.start + g.life) alive++;
    }
    assert.equal(gustsAt(s, B).length, alive);
    most = Math.max(most, alive);
  }
  assert.ok(most <= WIND.live && most >= 2, `most in flight: ${most}`);
});

test("a gust heads within its spread of the prevailing wind, which wanders from the west", () => {
  for (let k = K0; k < K0 + 500; k++) {
    const g = gustOf(k, B);
    let d = g.heading - prevailing(g.start);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    assert.ok(Math.abs(d) <= WIND.spread + 1e-9);
    assert.ok(Math.abs(prevailing(g.start) - 0.25) <= 1.05 + 1e-9, "the prevailing wind blows roughly toward +x (from the west)");
  }
});

test("a gust sweeps across as a front: a point feels nothing, then a push that builds and dies away behind the front", () => {
  const g = gustOf(K0 + 7, B);
  const x = 30, z = -20, s = x * g.dx + z * g.dz;
  const arrive = g.start + (s - g.s0) / g.speed;
  const at = (t) => {
    const live = gustsAt(t, B).find((q) => q.k === g.k);
    return live ? gustPush(live, x, z, 0) : 0;
  };
  assert.equal(at(arrive - 3), 0, "3 s before the front: still");
  const peak = Math.max(...[0, 0.2, 0.4, 0.6, 0.8, 1].map((d) => at(arrive + d)));
  assert.ok(peak > 0.3 * g.strength, `peak ${peak.toFixed(2)}`);
  assert.ok(at(arrive + (3 * g.tail) / g.speed) < peak * 0.25, "three tails behind: mostly gone");
  // it got here at the front's speed: a point 20 m further on feels it 20 / speed s later
  const later = (t) => {
    const live = gustsAt(t, B).find((q) => q.k === g.k);
    return live ? gustPush(live, x + g.dx * 20, z + g.dz * 20, 0) : 0;
  };
  assert.equal(later(arrive + 0.5), 0);
  assert.ok(later(arrive + 20 / g.speed + 0.3) > 0.2 * g.strength);
  // and it weakens on its way across
  const first = gustsAt(g.start + 4, B).find((q) => q.k === g.k).amp;
  const last = gustsAt(g.start + g.life - 7, B).find((q) => q.k === g.k).amp;
  assert.ok(last < first);
});

test("createWind fills the shaders' uniforms; calm 0 (reduced motion) stills everything", () => {
  const w = createWind(B);
  const ms = (K0 * WIND.slot + 30) * 1000;
  w.update(ms, 12.5, 1);
  const U = w.uniforms;
  assert.equal(U.uWT.value, 12.5);
  assert.equal(U.uGustA.value.length, 4 * WIND.live);
  assert.ok(Math.abs(Math.hypot(U.uBreeze.value[0], U.uBreeze.value[1]) - 1) < 1e-6);
  assert.ok(Math.abs(U.uBreeze.value[2] - WIND.calm) < 1e-6);
  assert.ok(w.gusts.length > 0);
  for (let i = 0; i < w.gusts.length; i++) assert.ok(Math.abs(U.uGustA.value[i * 4 + 3] - w.gusts[i].amp) < 1e-6);
  const b = w.at(10, 10);
  assert.ok(Number.isFinite(b.x) && Number.isFinite(b.z) && b.gust >= 0);
  w.update(ms, 12.5, 0);
  assert.equal(U.uBreeze.value[2], 0);
  for (let i = 0; i < WIND.live; i++) assert.equal(U.uGustA.value[i * 4 + 3], 0);
  const still = w.at(10, 10);
  assert.equal(Math.hypot(still.x, still.z), 0);
});

test("the shader's chunk declares what createWind fills", () => {
  for (const u of Object.keys(createWind(B).uniforms)) assert.match(WIND_GLSL, new RegExp(`uniform [a-z0-9]+ ${u}\\b`));
  assert.match(WIND_GLSL, new RegExp(`uGustA\\[${WIND.live}\\]`));
  assert.match(WIND_GLSL, /vec2 windAt\(vec2 p\)/);
});
