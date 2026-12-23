// The Send Snowmobiles (public/js/meta/sled/): their physics against a real sled's numbers (speed, power and grip,
// powder, the slope's pull, steering that pushes wide, crests that throw it into the air, trees, the brake and reverse,
// the rockets), where they park, the rocket gauge (player.js's own nitro), and the riders' animation codes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SLED, createSled, sledSpeeds, stepSled } from "../../public/js/meta/sled/physics.js";
import { SLED_ANIM, SLEDS, sledSpots } from "../../public/js/meta/sled/index.js";
import { AIR_SHOWN } from "../../public/js/meta/air.js";
import { NITRO, nitroStep } from "../../public/js/meta/rocket.js";
import { TUNE } from "../../public/js/meta/player.js";
import { ANIMS, LIMITS } from "../world.mjs";

const env = (heightAt = () => 0, extra = {}) => ({ heightAt, blocked: () => false, powderAt: () => 0, rng: () => 0.5, ...extra });
const run = (h, secs, inp, e = env()) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepSled(h, 1 / 60, inp, e));
  return ev;
};
const slope = (deg) => (x, z) => z * Math.tan((deg * Math.PI) / 180); // uphill facing +z

test("snowmobile: a real sled's pull and speeds (about 105 km/h, 115 with Shift), slower in powder and uphill, the brake and reverse", () => {
  let h = createSled(), t = 0;
  while (sledSpeeds(h).u < 90 / 3.6 && t < 10) (stepSled(h, 1 / 60, { thr: 1 }, env()), (t += 1 / 60));
  assert.ok(t > 1.5 && t < 4, `0 to 90 km/h in ${t.toFixed(2)} s`);
  run(h, 15, { thr: 1 });
  const top = sledSpeeds(h).u;
  assert.ok(top > 27 && top < 31, `flat out ${top.toFixed(1)} m/s`);
  run(h, 15, { thr: 1, sport: true });
  const sport = sledSpeeds(h).u;
  assert.ok(sport > top + 2 && sport < 34, `Shift ${sport.toFixed(1)} m/s`);
  run(h, 3, { thr: 1, sport: true, rocket: true });
  assert.ok(sledSpeeds(h).u > sport + 2 && sledSpeeds(h).u <= SLED.vMax + 1e-9 && SLED.vMax < LIMITS.maxSpeed, "nitro, under the server's limit");
  // deep powder drags at the track and loosens its grip
  h = createSled();
  run(h, 15, { thr: 1 }, env(() => 0, { powderAt: () => 1 }));
  assert.ok(sledSpeeds(h).u < top - 3, `powder ${sledSpeeds(h).u.toFixed(1)} m/s`);
  // uphill a mountain sled hardly slows (a little: the climb takes its share); downhill coasting it runs away (to the cap)
  h = createSled();
  run(h, 12, { thr: 1 }, env(slope(20)));
  assert.ok(sledSpeeds(h).u > 20 && sledSpeeds(h).u < top - 1 && h.y > 20, `up a 20° slope at ${sledSpeeds(h).u.toFixed(1)} m/s`);
  h = createSled();
  run(h, 15, { thr: 0 }, env(slope(-25)));
  assert.ok(sledSpeeds(h).u > 25, "down a 25° slope it runs");
  // parked on 10° it stays put
  h = createSled();
  run(h, 4, { thr: 0 }, env(slope(10)));
  assert.ok(Math.abs(h.z) < 0.05, "parked");
  // the brake, then reverse
  h = createSled();
  run(h, 12, { thr: 1 });
  t = 0;
  while (sledSpeeds(h).u > 0.5 && t < 10) (stepSled(h, 1 / 60, { thr: -1 }, env()), (t += 1 / 60));
  assert.ok(t > 1.5 && t < 5, `braked to a stop in ${t.toFixed(2)} s`);
  run(h, 4, { thr: -1 });
  assert.ok(sledSpeeds(h).u < -2 && sledSpeeds(h).u > -SLED.reverse[1] - 0.1, "reversing slowly");
});

test("snowmobile: a mountain sled climbs any snowy face from a standstill (52° packed or deep powder), planing on top of the powder; never rock", () => {
  for (const [deg, pw, min] of [[52, 0, 10], [52, 1, 8], [45, 1, 14], [40, 0, 18], [28, 1, 18], [15, 1, 22]]) {
    const h = createSled();
    run(h, 8, { thr: 1 }, env(slope(deg), { powderAt: () => pw }));
    const { u } = sledSpeeds(h);
    assert.ok(u > min && h.y > 15, `up ${deg}° ${pw ? "powder" : "packed"} at ${u.toFixed(1)} m/s, ${h.y.toFixed(0)} m up`);
  }
  // rock (a face steeper than the snow holds: the grey cliffs) gives the track nothing to bite: it stalls and slides back
  for (const deg of [60, 70]) {
    const h = createSled();
    run(h, 6, { thr: 1, sport: true }, env(slope(deg)));
    assert.ok(h.y < 4, `no climbing a ${deg}° rock face`);
  }
});

test("snowmobile: the bars swing in smoothly and back to centre, slower at speed; it tracks straight with no input", () => {
  let h = createSled();
  h.vz = 20;
  stepSled(h, 0.05, { thr: 0.6, steer: 1 }, env());
  assert.ok(h.bars > 0.05 && h.bars < 0.4, `bars ${h.bars.toFixed(2)} after 50 ms`);
  run(h, 1, { thr: 0.6, steer: 1 });
  assert.ok(h.bars > 0.99, "full lock held");
  run(h, 0.3, { thr: 0.6 });
  assert.ok(h.bars < 0.3, "back toward centre");
  run(h, 2, { thr: 0.6 });
  assert.ok(Math.abs(h.r) < 0.01, "straight again");
});

test("snowmobile: the skis steer only when it moves, tightly when slow; at speed the turn is what the grip holds, it bleeds speed and pushes wide", () => {
  let h = createSled();
  run(h, 2, { steer: 1 });
  assert.equal(h.yaw, 0, "no turn standing still");
  h = createSled();
  h.vz = 4;
  run(h, 1.5, { thr: 0.2, steer: 1 });
  assert.ok(h.r < 0 && Math.abs(sledSpeeds(h).u / h.r) < 7, "a tight turn slow");
  h = createSled();
  run(h, 10, { thr: 1 });
  const u0 = sledSpeeds(h).u;
  run(h, 2, { thr: 1, steer: 1 });
  const { u, w } = sledSpeeds(h), lat = Math.abs(u * h.r) / SLED.g;
  assert.ok(lat > 1.5 && lat < 2.2, `${lat.toFixed(2)} g in a hard turn at ${u.toFixed(1)} m/s`);
  assert.ok(Math.abs(u / h.r) < 50, `a ${Math.abs(u / h.r).toFixed(0)} m turn flat out`);
  assert.ok(u < u0 - 0.5, `the turn scrubs speed (${u0.toFixed(1)} → ${u.toFixed(1)} m/s)`);
  assert.ok(Math.abs(w) < 6 && u > 10, "it slides a little but doesn't spin out");
  // half throttle: round in under 20 m
  h = createSled();
  run(h, 8, { thr: 0.5 });
  run(h, 2, { thr: 0.5, steer: 1 });
  assert.ok(Math.abs(sledSpeeds(h).u / h.r) < 20, `a ${Math.abs(sledSpeeds(h).u / h.r).toFixed(0)} m turn at half throttle`);
});

test("snowmobile: over a crest at speed it flies and lands square (it turns nothing by itself: air.test.mjs has the turning); a tree at speed throws you off", () => {
  const hill = (x, z) => 6 * Math.exp(-(((z - 60) / 14) ** 2));
  let h = createSled(), air = null, land = null;
  for (let i = 0; i < 60 * 20 && !land; i++) {
    const ev = stepSled(h, 1 / 60, { thr: 1, sport: true }, env(hill));
    for (const e of ev) {
      if (e.type === "air" && !air) air = { z: h.z };
      if (e.type === "land" || e.type === "crash") land = e;
    }
  }
  assert.ok(air && land, "off the crest and down again");
  assert.equal(land.type, "land");
  assert.ok(land.air > 0.8, `${land.air.toFixed(2)} s in the air`);
  assert.ok(land.pts > 0 && !land.flips && !land.spins && !land.rolls && /air/i.test(land.label), `flown straight with the throttle on: ${land.label} +${land.pts}`);
  // low and slow over gentle rolls it stays on the snow
  h = createSled();
  const rolls = (x, z) => 0.4 * Math.sin(z / 12);
  const ev = run(h, 10, { thr: 0.3 }, env(rolls));
  assert.ok(!ev.some((e) => e.type === "air"), "stays down over gentle rolls");
  // a trunk
  h = createSled();
  const hit = run(h, 8, { thr: 1, sport: true }, env(() => 0, { blocked: (x, z) => (z > 90 ? "tree" : false) }));
  assert.ok(hit.some((e) => e.type === "crash" && e.why === "tree") && h.z <= 90, "into a tree at speed: thrown off");
  // a trunk caught off-centre: it glances off and slides on round it, slower, rider and all
  const g = createSled();
  const graze = run(g, 6, { thr: 1 }, env(() => 0, { blocked: (x, z) => ((x - 0.8) ** 2 + (z - 60) ** 2 < 1 ? "tree" : false) }));
  assert.ok(graze.some((e) => e.type === "bump" && e.glance) && !graze.some((e) => e.type === "crash") && g.z > 70, `a glancing blow: on past it (${g.z.toFixed(0)} m)`);
  // the sea's edge stops it, gently: no one is thrown into the sea
  const k = createSled();
  const sea = run(k, 8, { thr: 1, sport: true }, env(() => 0, { blocked: (x, z) => (z > 90 ? "sea" : false) }));
  assert.ok(!sea.some((e) => e.type === "crash") && k.z <= 90 && k.rider, "the shore stops it");
});

test("snowmobile: parked beside each area's arrival spot, off the plaza, on the snow, the same every time", () => {
  const M = {
    areas: [
      { id: "a", upRy: 0, spots: { arrive: { x: 100, z: 0 } } },
      { id: "b", upRy: 1, spots: { arrive: { x: -100, z: 50 } } },
    ],
    inPlaza: (x, z) => Math.hypot(x - 100, z) < 12 || Math.hypot(x + 100, z - 50) < 12,
    onMountains: () => true,
  };
  const groundAt = (x, z) => 20 + 0.05 * x;
  const a = sledSpots(M, { groundAt }), b = sledSpots(M, { groundAt });
  assert.equal(a.length, SLEDS.perArea * 2);
  assert.deepEqual(a, b);
  for (const p of a) assert.ok(!M.inPlaza(p.x, p.z), "off the plaza");
  for (const p of a) for (const q of a) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 6, "a sled's length apart");
});

test("nitro on a vehicle runs the player's own gauge: 3 s of burn, then 5 s to recharge (player.js TUNE)", () => {
  assert.deepEqual([NITRO.burn, NITRO.cool], [TUNE.nitro, TUNE.nitroCool]);
  const s = { nitroT: 0, coolT: 0 }, said = [];
  const bus = { emit: (n) => said.push(n) };
  const input = { nitro: true };
  assert.equal(nitroStep(s, input, 0.1, bus, {}), true);
  assert.equal(input.nitro, false, "the press is used up");
  let t = 0.1;
  while (nitroStep(s, {}, 0.1, bus, {})) t += 0.1;
  assert.ok(Math.abs(t - NITRO.burn) < 0.21, `burned ${t.toFixed(1)} s`);
  assert.equal(nitroStep(s, { nitro: true }, 0.1, bus, {}), false, "not ready while it recharges");
  for (let i = 0; i < 60; i++) nitroStep(s, {}, 0.1, bus, {});
  assert.deepEqual(said, ["nitroStart", "nitroEnd", "nitroNotReady", "nitroReady"]);
});

test("snowmobile riders' animation codes: 31 riding, 32 in the air, 33 on nitro, 34 + n what it's turning in the air (air.js airShow), in the server's list (the mountain bikes' after them)", () => {
  assert.deepEqual([ANIMS[SLED_ANIM.ride], ANIMS[SLED_ANIM.air], ANIMS[SLED_ANIM.nitro]], ["sled", "sledAir", "sledNitro"]);
  assert.ok(AIR_SHOWN.length <= 6 && ANIMS.slice(SLED_ANIM.trick, SLED_ANIM.trick + 6).every((n) => n.startsWith("sled")), "the air's shows fit the sled's six codes");
  assert.equal(ANIMS[SLED_ANIM.trick + 6], "bike");
});
