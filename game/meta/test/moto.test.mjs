// The Send Motocross bikes (UNIVERSE.md §4 "Motorbikes"): a 450's numbers on the bike's physics against a real one's
// (0–100 km/h, top speed, the engine braking, the brakes, a wheelie pinned from low down, leaning into a turn as far
// as the tyres grip, on tarmac and on snow), its landings (a big one a mountain bike couldn't take), a curb that bumps
// it rather than launching it, its freestyle tricks and their points, nitro's rocket, where they're parked, and the
// codes others see a rider by.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BIKE, bikeScore, bikeSpeeds, createBike, stepBike } from "../../public/js/meta/bike/physics.js";
import { AIR_SHOWN } from "../../public/js/meta/air.js";
import { MOTO } from "../../public/js/meta/moto/physics.js";
import { MOTO_ANIM, MOTOS, motoAnimOf, motoSpots } from "../../public/js/meta/moto/index.js";
import { BUMP, contact } from "../../public/js/meta/bump.js";
import { ANIMS } from "../world.mjs";

const env = (heightAt = () => 0, extra = {}) => ({ heightAt, surfaceAt: () => "road", blocked: () => false, ...extra });
const run = (h, secs, inp, e = env()) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepBike(h, 1 / 60, typeof inp === "function" ? inp(h) : inp, e));
  return ev;
};
const moto = (o = {}) => createBike({ spec: MOTO, ...o });
const kmh = (h) => bikeSpeeds(h).u * 3.6;

test("a motocrosser: 0–100 km/h in about 3½ s pinned, ~125 km/h flat out, the engine braking it shut, the discs stopping it", () => {
  const h = moto();
  let t = 0;
  while (kmh(h) < 100 && t < 10) run(h, 1 / 60, { thr: 1, sprint: true }), (t += 1 / 60);
  assert.ok(t > 2.8 && t < 4.5, `0–100 km/h in ${t.toFixed(2)} s`);
  run(h, 30, { thr: 1, sprint: true });
  assert.ok(kmh(h) > 115 && kmh(h) < 140, `top speed ${kmh(h).toFixed(0)} km/h`);
  // throttle open but not pinned: slower off the line
  const easy = moto();
  let te = 0;
  while (kmh(easy) < 100 && te < 10) run(easy, 1 / 60, { thr: 1 }), (te += 1 / 60);
  assert.ok(te > t, `a sprint (Shift) gets there sooner (${t.toFixed(2)} s vs ${te.toFixed(2)} s)`);
  // shut: the engine and the air slow it more than a coasting mountain bike
  const coast = moto(), bike = createBike();
  coast.vz = bike.vz = 12;
  run(coast, 3, { thr: 0 });
  run(bike, 3, { thr: 0 });
  assert.ok(coast.vz < 12 - 1 && coast.vz > 3, `engine braking: 12 → ${coast.vz.toFixed(1)} m/s in 3 s`);
  const stop = moto();
  stop.vz = 27.8;
  let d = 0;
  while (bikeSpeeds(stop).u > 0.3 && d < 10) run(stop, 1 / 60, { thr: -1 }), (d += 1 / 60);
  assert.ok(stop.z > 30 && stop.z < 60, `braked from 100 km/h in ${stop.z.toFixed(0)} m`);
});

test("a motocrosser pinned from low down lifts its front (a wheelie) and sets it back down by speed; leant into a turn only as hard as the tyres grip, far less on snow", () => {
  const h = moto();
  run(h, 0.6, { thr: 1, sprint: true });
  assert.ok(h.wheelie > 0.25 && h.pitch > 0.2, `a wheelie: ${h.pitch.toFixed(2)} rad up`);
  run(h, 6, { thr: 1, sprint: true });
  assert.ok(h.wheelie < 0.05, "down again at speed");
  const open = moto();
  run(open, 0.6, { thr: 1 });
  assert.ok(open.wheelie === 0, "no wheelie without Shift");
  // a turn at 20 m/s: the lean holds it, the tyres' grip limits it
  const turn = (surface) => {
    const t = moto();
    t.vz = 20;
    run(t, 2, { thr: 0.4, steer: -1 }, env(() => 0, { surfaceAt: () => surface }));
    return Math.abs(bikeSpeeds(t).u * t.r) / MOTO.g;
  };
  const road = turn("road"), snow = turn("snow");
  assert.ok(road > 0.7 && road <= MOTO.gripOn.road + 0.05, `on tarmac it corners at ${road.toFixed(2)} g`);
  assert.ok(snow < road * 0.5, `on snow far less (${snow.toFixed(2)} g)`);
});

test("a motocrosser lands a drop a mountain bike can't (long-travel suspension), and a curb bumps it up instead of launching it", () => {
  const drop = (spec) => {
    const h = createBike({ spec, y: 14 });
    h.vz = 12;
    h.air = true;
    return run(h, 3, { thr: 0 }).filter((e) => e.type === "crash" || e.type === "land")[0];
  };
  assert.equal(drop(MOTO).type, "land");
  assert.equal(drop(null).type, "crash", "the same drop throws a mountain bike's rider");
  // a 30 cm step up at 12 m/s: up onto it, not into the sky
  const h = moto();
  h.vz = 12;
  let top = 0;
  const step = (x, z) => (z > 3 ? 0.3 : 0);
  for (let t = 0; t < 2; t += 1 / 60) stepBike(h, 1 / 60, { thr: 0.3 }, env(step)), (top = Math.max(top, h.y));
  assert.ok(h.z > 10 && top < 1.2, `over the curb (highest ${top.toFixed(2)} m)`);
  assert.ok(Math.abs(h.y - 0.3) < 0.05, "on top of it");
});

test("a motocrosser in the air turns only as you turn it (air.test.mjs), slower than a mountain bike: a superman-length air is a seat grab if you hold it, and nothing if you don't", () => {
  assert.ok(MOTO.free.spin < BIKE.free.spin && MOTO.free.flip < BIKE.free.flip && MOTO.free.roll < BIKE.free.roll, "a big machine comes round slower");
  // off a kicker at 18 m/s: hands on, it flies straight; the grab held through the air scores
  const jump = (inp) => {
    const h = moto();
    Object.assign(h, { vz: 18, vy: 7, y: 0.5, air: true, pitch: 0.3 });
    return [run(h, 3, inp).find((e) => e.type === "land" || e.type === "crash"), h];
  };
  const [plain] = jump({});
  assert.ok(plain?.type === "land" && plain.clean && !plain.flips && !plain.spins && !plain.rolls && !plain.grab, `hands on: ${plain?.label}`);
  const [grab] = jump((b) => ({ grab: b.air && b.airT > 0.2 && b.airT < 1.1 }));
  assert.ok(grab?.type === "land" && grab.label === "Seat Grab" && grab.pts > plain.pts + 200, `landed: ${grab?.label} +${grab?.pts}`);
  assert.equal(bikeScore({ flips: 1, grab: 1, air: 2 }).label, "Backflip Seat Grab");
});

test("in the air a motocrosser's gas lifts its nose and its brake drops it (as a real one's): a hop with the throttle held on lands on, pressed fresh in big air it's a backflip", () => {
  // a pop off the flat at 12 m/s, pinned (Shift: the front up) the whole way: down again on the back wheel, still on
  const hop = moto();
  hop.vz = 12;
  const ev = run(hop, 0.2, { thr: 1, sprint: true }).concat(run(hop, 2, (b) => ({ thr: 1, sprint: true, hop: !b.air && b.airT === 0 })));
  assert.ok(ev.some((e) => e.type === "air") && !ev.some((e) => e.type === "crash"), `a pinned hop: ${ev.filter((e) => e.type === "land" || e.type === "crash").map((e) => e.type + (e.why ? `:${e.why}` : ""))}`);
  // off a big kicker (~2.7 s in the air), the gas pressed in the air and held till it's nearly round: a clean backflip
  const big = moto({ y: 0.5 });
  Object.assign(big, { vz: 15, vy: 13, air: true });
  const ev2 = run(big, 4, (b) => ({ thr: b.air && b.flip < Math.PI * 2 - MOTO.free.flip / MOTO.free.take ? 1 : 0 }));
  const land = ev2.find((e) => e.type === "land" || e.type === "crash");
  assert.ok(land?.type === "land" && land.flips === 1 && /Backflip/.test(land.label), `landed: ${land?.type} ${land?.label ?? land?.why}`);
  // off a kicker crossed up three-quarters of a 360: down sideways, swung straight, on and riding (the same rule as a bike)
  const cross = moto({ y: 0.5 });
  Object.assign(cross, { vz: 15, vy: 8, air: true });
  const ev3 = run(cross, 3, (b) => ({ steer: b.air && Math.abs(b.spin) < Math.PI * 1.3 - MOTO.free.spin / MOTO.free.take ? -1 : 0 }));
  const l3 = ev3.find((e) => e.type === "land" || e.type === "crash");
  assert.ok(l3?.type === "land" && l3.sketchy && !l3.clean && !cross.crashed, `a crossed-up landing rides on: ${l3?.type} ${l3?.why ?? ""}`);
  // the rear brake (S) the other way: the nose goes down
  const dip = moto({ y: 0.5 });
  Object.assign(dip, { vz: 15, vy: 6, air: true });
  run(dip, 0.6, { thr: -1 });
  assert.ok(dip.flip < -0.2, `the brake drops the nose (${dip.flip.toFixed(2)})`);
});

test("nitro on a motorbike: the rocket on its tail pushes it on, on the ground and in the air, past the redline but never past what the server allows; the landings as ever; a mountain bike's is smaller", () => {
  // on the ground at 15 m/s, the throttle open: a second of nitro is ~1 g more
  const on = moto(), off = moto();
  on.vz = off.vz = 15;
  run(on, 1, { thr: 1, rocket: true });
  run(off, 1, { thr: 1 });
  assert.ok(on.vz - off.vz > 6, `a second of nitro: ${off.vz.toFixed(1)} → ${on.vz.toFixed(1)} m/s`);
  // flat out at the redline the engine has no more; the rocket takes it on, up to vMax (the server allows 40 m/s)
  const top = moto(), flat = moto();
  top.vz = flat.vz = 35.5;
  run(top, 4, { thr: 1, sprint: true, rocket: true });
  run(flat, 4, { thr: 1, sprint: true });
  assert.ok(Math.hypot(top.vx, top.vz) > flat.vz + 1 && Math.hypot(top.vx, top.vz) <= MOTO.vMax + 1e-9, `past the redline: ${flat.vz.toFixed(1)} vs ${top.vz.toFixed(1)} m/s`);
  assert.ok(MOTO.vMax <= 38, "under the server's 40 m/s, with room for lag");
  // in the air it pushes the way the bike points
  const fly = moto({ y: 1 }), drop = moto({ y: 1 });
  for (const b of [fly, drop]) Object.assign(b, { vz: 15, vy: 4, air: true });
  run(fly, 0.8, { rocket: true });
  run(drop, 0.8, {});
  assert.ok(fly.vz - drop.vz > 5, `in the air: ${drop.vz.toFixed(1)} → ${fly.vz.toFixed(1)} m/s`);
  // a pop off the flat with the rocket lit the whole way: off and down again, still on
  const hop = moto();
  hop.vz = 14;
  const ev = run(hop, 0.2, { thr: 1, rocket: true }).concat(run(hop, 2.5, (b) => ({ thr: 1, rocket: true, hop: !b.air && b.airT === 0 })));
  assert.ok(ev.some((e) => e.type === "air") && ev.some((e) => e.type === "land") && !ev.some((e) => e.type === "crash"), `a nitro hop: ${ev.filter((e) => e.type === "land" || e.type === "crash").map((e) => e.type + (e.why ? `:${e.why}` : ""))}`);
  // no rider, no fire; and a mountain bike's own rocket is a small one
  const empty = moto();
  Object.assign(empty, { vz: 10, rider: false });
  run(empty, 1, { rocket: true });
  assert.ok(empty.vz < 10, "a motorbike nobody's on isn't pushed");
  assert.ok(BIKE.rocket > 0 && BIKE.rocket / BIKE.mass < MOTO.rocket / MOTO.mass);
  // what others see: 60 on nitro (what it's turning in the air still shows first)
  assert.equal(motoAnimOf(moto(), true), MOTO_ANIM.nitro);
  assert.equal(motoAnimOf(Object.assign(moto(), { air: true, flipV: 4 }), true), MOTO_ANIM.trick + 1);
});

test("where the motorbikes are parked: only at the bike mountain, a row of four beside a summer area's bike rack (none in town or on the islands), the same every time", () => {
  const up = 0.4, hut = { x: 120, z: -60 };
  const M = { areas: [{ id: "thunder-wall", spec: { summer: true }, spots: { hut }, upRy: up }, { id: "frost", spec: {}, spots: { hut: { x: 0, z: 0 } } }] };
  const spots = motoSpots({ M, groundAt: (x, z) => 40 + x * 0.01 });
  assert.equal(spots.length, MOTOS.park);
  for (const s of spots) {
    assert.equal(s.where, "thunder-wall");
    assert.equal(s.yaw, up);
    assert.ok(Math.abs(s.y - (40 + s.x * 0.01)) < 1e-9, "on the ground");
    assert.ok(Math.hypot(s.x - hut.x, s.z - hut.z) < 16, "beside the bike rack");
  }
  for (let i = 1; i < spots.length; i++) assert.ok(Math.abs(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z) - MOTOS.gap) < 1e-6, "side by side");
  assert.deepEqual(motoSpots({ M, groundAt: (x, z) => 40 + x * 0.01 }), spots);
  assert.deepEqual(motoSpots({}), [], "no summer area: none anywhere");
});

test("motorbike riders: the codes others see (50 riding, 51 air, 52 crash, 53 + n trick n, 59 flipping, 60 nitro), in the server's list before the skiers' nitro; a motorbike is heavier to bump than a mountain bike", () => {
  assert.deepEqual([ANIMS[MOTO_ANIM.ride], ANIMS[MOTO_ANIM.air], ANIMS[MOTO_ANIM.crash], ANIMS[MOTO_ANIM.flip]], ["moto", "motoAir", "motoCrash", "motoFlip"]);
  assert.ok(AIR_SHOWN.length <= 6 && ANIMS.slice(MOTO_ANIM.trick, MOTO_ANIM.trick + 6).every((n) => n.startsWith("moto")), "the air's shows (air.js airShow) fit its six codes");
  assert.equal(ANIMS[MOTO_ANIM.nitro], "motoNitro");
  assert.equal(ANIMS[MOTO_ANIM.nitro + 1], "skiNitro"); // (the skiers' nitro codes after it)
  assert.ok(BUMP.shapes.moto.mass > BUMP.shapes.bike.mass && contact({ kind: "moto", x: 0, y: 0, z: 0, yaw: 0 }, { kind: "bike", x: 0.6, y: 0, z: 0, yaw: 0 }));
  assert.ok(MOTO.land.hard > BIKE.land.hard);
});
