// The shore break all round Sendy Beach (public/js/meta/sea/shorebreak.js): the open sea's waves come in over the sand's
// shelf as a beach's do: each crest slows and grows as the water shallows, breaks where it's 0.78 × the depth, runs in
// as a foaming bore and up the sand as swash, then slides back; in sets and lulls, every 8–12 s, different along the
// shore; nothing out at sea or high up the beach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAKER, SHORE_GLSL, breaker } from "../../public/js/meta/sea/shorebreak.js";
import { BEACH } from "../../public/js/meta/terrain.js";

const K = Math.sqrt(BREAKER.g * BREAKER.slope) / 2;
const Ts = (th) => BREAKER.period[0] + (BREAKER.period[1] - BREAKER.period[0]) * (0.5 + 0.5 * Math.sin(th * 3 + 1.1) * Math.cos(th * 5 - 0.4));
/** When crest k is at s m out at bearing th (s since the sea's clock started). */
const crestTime = (th, k, s) => k * Ts(th) + th * BEACH.r * BREAKER.oblique + (s > 0 ? (Math.sqrt(BREAKER.start) - Math.sqrt(s)) / K : Math.sqrt(BREAKER.start) / K);

test("shore break: a crest grows as it comes in, breaks at 0.78 × the depth, then runs in as a foaming bore", () => {
  let checked = 0;
  for (const th of [0.4, 1.7, 3.1, 4.4, 5.6])
    for (let k = 40; k < 60; k++) {
      let last = 0, broke = null, grew = true;
      for (let s = BREAKER.start - BREAKER.fade; s > 0.5; s -= 0.5) {
        const w = breaker(th, s, crestTime(th, k, s));
        if (broke == null && w.foam > 0.5 && w.h < last * 0.9) broke = s + 0.5;
        if (broke == null && w.h + 1e-6 < last) grew = false;
        if (broke == null) last = w.h;
      }
      assert.ok(grew, `crest ${k} at ${th}: grows as it shoals`);
      assert.ok(broke != null, `crest ${k} at ${th}: breaks before the sand`);
      // (where it broke it was as high as 0.78 × the water there, within a step)
      assert.ok(Math.abs(last / (broke * BREAKER.slope) - BREAKER.ratio) < 0.12, `breaks at ${(last / (broke * BREAKER.slope)).toFixed(2)} × the depth`);
      checked++;
    }
  assert.equal(checked, 100);
  assert.equal(breaker(1, BREAKER.start + 1, 123).h, 0, "nothing out at sea");
  assert.equal(breaker(1, -BREAKER.sand - 1, 123).h, 0, "nothing high up the beach");
});

test("shore break: swash runs up the sand after each bore, foams at its edge and slides back; never past a few metres up", () => {
  for (const th of [0.9, 2.6, 4.9]) {
    let reached = 0, dry = false;
    for (let t = 300; t < 360; t += 0.05) {
      for (let s = 0; s > -BREAKER.sand; s -= 0.25) {
        const w = breaker(th, s, t);
        if (w.h + s / 16 > 0) reached = Math.min(reached, s);
      }
      if (breaker(th, -0.5, t).h + -0.5 / 16 <= 0) dry = true;
    }
    assert.ok(reached < -2 && reached > -BREAKER.sand, `the swash reaches ${(-reached).toFixed(1)} m up the sand`);
    assert.ok(dry, "and slides back off it");
  }
});

test("shore break: sets and lulls, slower crests along some stretches than others, the same sea a step to the side", () => {
  for (const th of [0.3, 2.2, 4.0]) {
    const peaks = [];
    for (let k = 100; k < 160; k++) peaks.push(breaker(th, 40, crestTime(th, k, 40)).h);
    assert.ok(Math.max(...peaks) / Math.min(...peaks) > 2, `sets and lulls at ${th} (${Math.min(...peaks).toFixed(2)}–${Math.max(...peaks).toFixed(2)} m)`);
  }
  const periods = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6].map(Ts);
  assert.ok(Math.max(...periods) - Math.min(...periods) > 2.5, "some stretches' waves come further apart");
  for (let t = 50; t < 80; t += 0.7) {
    const a = breaker(1.2, 30, t).h, b = breaker(1.2 + 1 / BEACH.r, 30, t).h;
    assert.ok(Math.abs(a - b) < 0.25, "a crest line, not noise");
  }
  assert.match(SHORE_GLSL, /float breakerAt\(float th, float s, float t, out float foam\)/);
});
