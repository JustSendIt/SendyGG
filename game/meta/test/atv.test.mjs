// The Send ATVs and Sendy's Quadlands (UNIVERSE.md §4 "Sendy's Quadlands"): a 450 sport quad's physics against a real
// one's (0–100 km/h, top speed, its brakes; four wheels and a solid axle in a turn, a power slide that holds, two
// wheels and a roll; a wheelie; the bike's air, tricks and landings on it; nitro), the park's ground (the level bench in
// the field, the dirt and every shape on it, the quarterpipe's vert) ridden line by line, where the ATVs are parked,
// and the codes others see a rider by.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ATV, atvSpeeds, createAtv, stepAtv } from "../../public/js/meta/atv/physics.js";
import { AIR_SHOWN } from "../../public/js/meta/air.js";
import { QUAD, QUAD_FEATURES, QUAD_PIPE, featAt, shapeLen } from "../../public/js/meta/atv/site.js";
import { ATV_ANIM, ATVS, atvAnimOf, atvSpots } from "../../public/js/meta/atv/index.js";
import { bikeScore } from "../../public/js/meta/bike/physics.js";
import { bikeSpots } from "../../public/js/meta/bike/index.js";
import { motoSpots } from "../../public/js/meta/moto/index.js";
import { MOTO } from "../../public/js/meta/moto/physics.js";
import { BUMP, contact } from "../../public/js/meta/bump.js";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { SPIRE } from "../../public/js/meta/peak/site.js";
import { loadSky } from "../rings.mjs";
import { ANIMS } from "../world.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc), Q = M.quad;
const env = (heightAt = () => 0, surf = "trail", extra = {}) => ({ heightAt, surfaceAt: () => surf, blocked: () => false, ...extra });
const run = (h, secs, inp, e = env()) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepAtv(h, 1 / 60, typeof inp === "function" ? inp(h) : inp, e));
  return ev;
};
const kmh = (h) => atvSpeeds(h).u * 3.6;
const slip = (h) => Math.abs(Math.atan2(atvSpeeds(h).w, Math.max(0.5, Math.abs(atvSpeeds(h).u)))); // rad between where it points and where it goes
const outcome = (ev) => ev.filter((e) => e.type === "land" || e.type === "crash").map((e) => e.type + (e.why ? `:${e.why}` : ""));

test("a Send ATV: 0–100 km/h in about 5½ s, ~107 km/h flat out, its discs stop it; with nobody on it, it stops itself", () => {
  const h = createAtv();
  let t = 0;
  while (kmh(h) < 100 && t < 20) run(h, 1 / 60, { thr: 1, sprint: true }), (t += 1 / 60);
  assert.ok(t > 4.2 && t < 7, `0–100 km/h in ${t.toFixed(2)} s`);
  run(h, 30, { thr: 1, sprint: true });
  assert.ok(kmh(h) > 98 && kmh(h) < 116 && Math.hypot(h.vx, h.vz) <= ATV.vMax, `top speed ${kmh(h).toFixed(0)} km/h`);
  const z0 = h.z;
  let tb = 0;
  while (kmh(h) > 1 && tb < 10) run(h, 1 / 60, { thr: -1 }), (tb += 1 / 60);
  assert.ok(tb < 4.2 && h.z - z0 < 62, `stopped from flat out in ${tb.toFixed(1)} s, ${(h.z - z0).toFixed(0)} m`);
  // backing up: slowly
  run(h, 3, { thr: -1 });
  assert.ok(atvSpeeds(h).u < -1 && atvSpeeds(h).u > -ATV.back[1] - 0.2, `reverse at ${atvSpeeds(h).u.toFixed(1)} m/s`);
  // rolling with nobody on it: its parking brake
  const loose = createAtv();
  Object.assign(loose, { vz: 9, rider: false });
  run(loose, 3, {});
  assert.ok(Math.hypot(loose.vx, loose.vz) < 0.05, "it stops by itself");
  assert.ok(ATV.mass > MOTO.mass && ATV.vMax <= 38, "heavier than a motorbike; under what the server allows");
});

test("four wheels and a solid rear axle: it turns as hard as the ground lets it; pinned the back steps out and holds (a power slide, never a spin); a slalom and the brakes mid-turn keep it together", () => {
  // off the throttle at 12 m/s, full lock: close to all the dirt's grip, more on tarmac, a lot less on snow
  const g = {};
  for (const surf of ["trail", "road", "snow"]) {
    const h = createAtv();
    h.vz = 12;
    let most = 0;
    for (let t = 0; t < 1.5; t += 1 / 60) stepAtv(h, 1 / 60, { thr: 0.3, steer: 1 }, env(() => 0, surf)), (most = Math.max(most, Math.abs(h.ay) / ATV.g));
    g[surf] = most;
  }
  assert.ok(g.trail > 0.6 && g.trail <= ATV.mu.trail + 0.02 && g.road > g.trail + 0.1 && g.snow < 0.4, `${JSON.stringify(g)} g across`);
  // the throttle open in a turn, it holds its line (a little slip); pinned, the back comes round and stays there
  const turn = (sprint, v0) => {
    const h = createAtv();
    h.vz = v0;
    let most = 0, turned = 0, slid = 0;
    const ev = [];
    for (let t = 0; t < 4; t += 1 / 60) ev.push(...stepAtv(h, 1 / 60, { thr: 1, steer: 1, sprint }, env())), (most = Math.max(most, slip(h))), (turned += Math.abs(h.r) / 60), (slid = Math.max(slid, h.slide));
    return { most, turned, slid, crash: ev.some((e) => e.type === "crash"), yawRight: h.yaw < 0 };
  };
  for (const v0 of [6, 12, 18]) {
    const open = turn(false, v0), pinned = turn(true, v0);
    assert.ok(!open.crash && open.most < 0.42 && open.turned > 0.6 && open.yawRight, `open at ${v0} m/s: slip ${open.most.toFixed(2)} rad, turned ${open.turned.toFixed(2)}`);
    assert.ok(!pinned.crash && pinned.most > open.most + 0.25 && pinned.most < 1.05 && pinned.slid > 0.9, `pinned at ${v0} m/s: slip ${pinned.most.toFixed(2)} rad`);
    assert.ok(pinned.turned > open.turned, "sliding, it comes round more");
  }
  // left, right, left at 12 m/s with the throttle open; then the brakes on in a turn from 18: no spin, no roll
  const sl = createAtv();
  sl.vz = 12;
  let most = 0;
  const evs = [];
  for (let t = 0; t < 8; t += 1 / 60) evs.push(...stepAtv(sl, 1 / 60, { thr: 1, steer: Math.floor(t / 0.8) % 2 ? 1 : -1 }, env())), (most = Math.max(most, slip(sl)));
  assert.ok(most < 0.6 && !evs.some((e) => e.type === "crash"), `a slalom: slip ${most.toFixed(2)} rad`);
  const br = createAtv();
  br.vz = 18;
  most = 0;
  for (let t = 0; t < 3; t += 1 / 60) stepAtv(br, 1 / 60, { thr: t < 1 ? 1 : -1, steer: 1 }, env()), (most = Math.max(most, slip(br)));
  assert.ok(most < 0.7 && Math.hypot(br.vx, br.vz) < 1, `the brakes in a turn: slip ${most.toFixed(2)} rad, stopped`);
});

test("its weight: pinned from low down the front wheels come up; on dirt it slides before it tips, on tarmac the inside wheels lift a little, and across a steep sidehill it rolls", () => {
  const w = createAtv();
  run(w, 0.8, { thr: 1, sprint: true });
  assert.ok(w.pitch > 0.25 && w.wheelie > 0.25, `a wheelie: ${w.pitch.toFixed(2)} rad`);
  run(w, 4, { thr: 1, sprint: true });
  assert.ok(w.wheelie < 0.05 && Math.abs(w.pitch) < 0.12, "down again as the speed comes up");
  const lifted = (surf) => {
    const h = createAtv();
    h.vz = 14;
    let most = 0;
    const ev = [];
    for (let t = 0; t < 4; t += 1 / 60) ev.push(...stepAtv(h, 1 / 60, { thr: 0.2, steer: 1 }, env(() => 0, surf))), (most = Math.max(most, Math.abs(h.tip)));
    return [most, ev.some((e) => e.type === "crash")];
  };
  assert.deepEqual(lifted("trail"), [0, false]);
  const [onRoad, rolled] = lifted("road");
  assert.ok(onRoad > 0.01 && onRoad < 0.4 && !rolled, `tarmac: its inside wheels ${onRoad.toFixed(2)} rad up`);
  // the rider's weight hangs off the inside of a turn
  const lean = createAtv();
  lean.vz = 12;
  run(lean, 1, { thr: 0.3, steer: 1 });
  assert.ok(lean.lean < -0.5, `turning right, the rider's off the right side (${lean.lean.toFixed(2)})`);
  // across a slope: 30° it holds, 50° it goes over
  const across = (deg) => {
    const k = Math.tan((deg * Math.PI) / 180), h = createAtv();
    h.vz = 6;
    return run(h, 4, { thr: 0.3 }, env((x) => x * k)).find((e) => e.type === "crash")?.why ?? null;
  };
  assert.equal(across(30), null);
  assert.equal(across(50), "roll");
});

test("Sendy's Quadlands: a level bench in the gap between Comet Ridge and Sunset Slopes (not the Send Spire's gap, in no ski area), the field's own slopes round it; the dirt and every shape on it", () => {
  assert.ok(QUAD.bearing > 187 && QUAD.bearing < 239, "between Comet Ridge (187°) and Sunset Slopes (239°)");
  assert.ok(Math.abs(QUAD.bearing - SPIRE.bearing) > 90, "not the Send Spire's gap");
  const [cx, cz] = M.center, W = [0, 0], P = [0, 0];
  assert.ok(Math.abs(Math.hypot(Q.center[0] - cx, Q.center[1] - cz) - QUAD.r) < 1e-6);
  // level under the dirt and its apron (a cell of the field's coarsest mesh); in no area, and on the mountains
  const reach = QUAD.apron + QUAD.blend;
  let steepest = 0;
  for (let u = -QUAD.len / 2 - reach; u <= QUAD.len / 2 + reach; u += 6)
    for (let v = -QUAD.wid / 2 - reach; v <= QUAD.wid / 2 + reach; v += 6) {
      Q.toWorld(u, v, W);
      for (const A of M.areas) (A.toLocal(W[0], W[1], P), assert.equal(A.mask(P[0], P[1]), 0, `${A.id}'s ground at (${u}, ${v})`));
      const h = M.heightAt(W[0], W[1]);
      if (Math.abs(u) <= QUAD.len / 2 + QUAD.apron && Math.abs(v) <= QUAD.wid / 2 + QUAD.apron) assert.ok(Math.abs(h - Q.h0) < 1e-6, `level at (${u}, ${v}): ${h}`);
      Q.toWorld(u + 6, v, P);
      steepest = Math.max(steepest, Math.abs(M.heightAt(P[0], P[1]) - h) / 6);
    }
  assert.ok(steepest < 1.3, `the cut and fill round it: ${(steepest * 100).toFixed(0)}% at most (the field's own gets as steep)`);
  assert.ok(M.onMountains(Q.center[0], Q.center[1]) && Q.h0 > 60);
  // past the blend it's the field's own ground, untouched
  for (const [u, v] of [[QUAD.len / 2 + reach + 5, 0], [0, -QUAD.wid / 2 - reach - 5], [-QUAD.len / 2 - reach - 40, 30]]) (Q.toWorld(u, v, W), assert.equal(M.heightAt(W[0], W[1]), M.rangesRaw(W[0], W[1])));
  // the dirt: `lift` over the bench on the flat, thinning to nothing at its rim; inside() is its rectangle
  Q.toWorld(-78, 0, W);
  assert.ok(Math.abs(Q.heightAt(W[0], W[1]) - Q.h0 - QUAD.lift) < 1e-9 && Q.inside(W[0], W[1]));
  Q.toWorld(-QUAD.len / 2, 10, W);
  assert.ok(Math.abs(Q.heightAt(W[0], W[1]) - Q.h0) < 1e-9);
  Q.toWorld(QUAD.len / 2 + 2, 0, W);
  assert.ok(!Q.inside(W[0], W[1]) && Q.inside(W[0], W[1], 3));
  // every shape is on its line, inside the park, and as high as it says: kickers, tables, a step-up, a step-down, whoops
  const kinds = new Set(QUAD_FEATURES.map((F) => F.kind));
  assert.deepEqual([...kinds].sort(), ["stepdown", "stepup", "table", "whoops"]);
  for (const F of QUAD_FEATURES) {
    const L = Q.lines.find((l) => l.id === F.line);
    assert.ok(F.u >= -QUAD.len / 2 + 24 && F.u + shapeLen(F) <= 62, `${F.name}: between the staging plaza and the berms`);
    let top = 0;
    for (let x = 0; x <= shapeLen(F); x += 0.1) top = Math.max(top, featAt(F.u + x, L.v));
    const want = F.kind === "whoops" ? F.amp : Math.max(F.h, F.h2 ?? 0);
    assert.ok(Math.abs(top - want) < 0.02, `${F.name}: ${top.toFixed(2)} m high`);
    assert.equal(featAt(F.u + shapeLen(F) / 2, L.v + QUAD.half + 0.5), 0, `${F.name}: its line's width`);
  }
  const whoops = QUAD_FEATURES.find((F) => F.name === "The Whoops");
  assert.equal(Math.round(whoops.len / whoops.wave), 11, "eleven whoops");
  // the far end: two banked berms, and between them the quarterpipe (its vert where its wall is steepest)
  for (const B of Q.berms) assert.ok(featAt(B.u + B.r1 - 0.2, B.v) > B.h * 0.9 && featAt(B.u + B.r0 - 1, B.v) === 0 && featAt(B.u - 8, B.v) === 0, `${B.name}: banked up to its outside, past the lines' ends`);
  assert.ok(Math.abs(featAt(QUAD_PIPE.u + 6, 0) - QUAD_PIPE.h) < 1e-9 && featAt(QUAD_PIPE.u - 1, 0) === 0);
  Q.toWorld(QUAD_PIPE.u + 3.5, 0, W);
  const out = Q.vertAt(W[0], W[1]);
  assert.ok(out && Math.abs(out[0] + Q.axes.u[0]) < 1e-9 && Math.abs(out[1] + Q.axes.u[1]) < 1e-9, "the vert's way out is back down the aisle");
  Q.toWorld(0, 0, W);
  assert.equal(Q.vertAt(W[0], W[1]), null);
});

// the park's own ground and vert, for the rides below (the bench at 0)
const park = env((x, z) => (Q.inside(x, z) ? Q.heightAt(x, z) - Q.h0 : 0), "trail", { vertAt: (x, z) => Q.vertAt(x, z) });
const startOn = (line, u = -66, v0 = 0) => {
  const L = Q.lines.find((l) => l.id === line), W = Q.toWorld(u, L?.v ?? 0);
  const h = createAtv({ x: W[0], z: W[1], y: QUAD.lift, yaw: Q.yaw });
  (h.vx = Math.sin(Q.yaw) * v0), (h.vz = Math.cos(Q.yaw) * v0);
  return h;
};

test("riding the park: every line's jumps land (the tabletops, the FMX ramp, the step-up, the step-down), the whoops ride through, and nothing throws you", () => {
  // (the freestyle line's FMX ramp wants a run at it: from the staging plaza)
  for (const [line, minAirs, big, from] of [["tables", 3, 0.9, -66], ["steps", 3, 0.8, -66], ["freestyle", 2, 1.2, -88], ["whoops", 1, 0.7, -66]]) {
    const h = startOn(line, from);
    const ev = [];
    let longest = 0;
    for (let t = 0; t < 14 && Q.toLocal(h.x, h.z)[0] < 60; t += 1 / 60) ev.push(...stepAtv(h, 1 / 60, { thr: h.air ? 0 : 1 }, park));
    for (const e of ev) if (e.type === "land") longest = Math.max(longest, e.air);
    assert.ok(!ev.some((e) => e.type === "crash"), `${line}: ${outcome(ev)}`);
    assert.ok(ev.filter((e) => e.type === "land").length >= minAirs && longest >= big, `${line}: ${ev.filter((e) => e.type === "land").length} landings, ${longest.toFixed(2)} s the longest`);
    assert.ok(Q.toLocal(h.x, h.z)[0] >= 55 && Math.abs(Q.toLocal(h.x, h.z)[1] - Q.lines.find((l) => l.id === line).v) < QUAD.half + 4, `${line}: to its end, on its line`);
  }
});

test("the quarterpipe: up its wall and straight up off the vert (nothing made on the way: as high as the speed it came in with), round in the air, and back down the way it came", () => {
  for (const v0 of [9, 11, 14]) {
    const h = startOn(null, 62, v0);
    let top = 0, vin = 0;
    const ev = [];
    for (let t = 0; t < 7; t += 1 / 60) {
      const before = !ev.length && Q.toLocal(h.x, h.z)[0] < QUAD_PIPE.u;
      if (before) vin = Math.hypot(h.vx, h.vz); // (what it comes into the wall with)
      ev.push(...stepAtv(h, 1 / 60, { thr: before ? 0.35 : 0 }, park));
      top = Math.max(top, h.y);
    }
    const air = ev.find((e) => e.type === "air"), land = ev.find((e) => e.type === "land");
    assert.equal(air?.why, "vert");
    assert.ok(land && !ev.some((e) => e.type === "crash"), `at ${v0} m/s: ${outcome(ev)}`);
    // (energy: at most what it carried in, less the wall's height; the cap on a vert's launch over that)
    const most = QUAD.lift + Math.min((vin * vin) / (2 * ATV.g), QUAD_PIPE.h + (ATV.vertMax * ATV.vertMax) / (2 * ATV.g));
    assert.ok(top > QUAD_PIPE.h + 0.5 && top <= most + 0.3, `at ${v0} m/s: ${top.toFixed(1)} m up (${most.toFixed(1)} at most)`);
    assert.ok(Math.abs(Math.atan2(Math.sin(h.yaw - Q.yaw - Math.PI), Math.cos(h.yaw - Q.yaw - Math.PI))) < 0.3 && Q.toLocal(h.x, h.z)[0] < QUAD_PIPE.u, "facing back down the aisle, out of the pipe");
  }
  // flat out into it: no higher than a vert's launch allows
  const fast = startOn(null, 40, 30);
  let top = 0;
  for (let t = 0; t < 6; t += 1 / 60) stepAtv(fast, 1 / 60, { thr: 0 }, park), (top = Math.max(top, fast.y));
  assert.ok(top < QUAD.lift + QUAD_PIPE.h + (ATV.vertMax * ATV.vertMax) / (2 * ATV.g) + 0.3, `${top.toFixed(1)} m`);
});

test("in the air it's the bike's, and yours (air.test.mjs has the turning on every vehicle): W pressed in the air a backflip, the gas held from the ground no flip, sideways swung straight; nitro's rocket pushes", () => {
  const launch = (vy = 9) => Object.assign(createAtv({ y: 0.5 }), { vz: 12, vy, air: true });
  const fly = (h, inp) => {
    const ev = [];
    for (let t = 0; t < 6 && h.air; t += 1 / 120) ev.push(...stepAtv(h, 1 / 120, typeof inp === "function" ? inp(h) : inp, env()));
    return ev.find((e) => e.type === "land" || e.type === "crash");
  };
  const lead = (k) => ATV.free[k] / ATV.free.take;
  // a backflip: W pressed fresh in big air; the throttle held on from the ground only lifts the nose
  let h = launch(13);
  let end = fly(h, (b) => ({ thr: b.airT > 0.1 && b.flip < Math.PI * 2 - lead("flip") ? 1 : 0 }));
  assert.ok(end.type === "land" && end.label === "Backflip", `a backflip: ${JSON.stringify(end)}`);
  assert.equal(end.pts, bikeScore({ flips: 1, air: end.air, height: end.height, clean: end.clean }).pts);
  h = Object.assign(launch(), { gasHeld: true });
  end = fly(h, { thr: 1 });
  assert.ok(end.type === "land" && !end.flips, `the gas held through the air: ${JSON.stringify(end)}`);
  // down sideways it swings straight (sketchy); half a flip and you're off
  h = launch();
  end = fly(h, (b) => ({ steer: Math.abs(b.spin) < Math.PI * 0.9 - lead("spin") ? -1 : 0 }));
  assert.ok(end.type === "land" && end.sketchy, `half a spin: ${JSON.stringify(end)}`);
  h = launch(6);
  end = fly(h, (b) => ({ thr: b.airT > 0.05 && b.flip < Math.PI - lead("flip") ? 1 : 0 }));
  assert.equal(end.type, "crash");
  // nitro: a second of it at 15 m/s is ~0.9 g more; never past vMax; nobody on it, no push
  const on = createAtv(), off = createAtv();
  on.vz = off.vz = 15;
  run(on, 1, { thr: 1, rocket: true });
  run(off, 1, { thr: 1 });
  assert.ok(on.vz - off.vz > 5, `a second of nitro: ${off.vz.toFixed(1)} → ${on.vz.toFixed(1)} m/s`);
  run(on, 6, { thr: 1, sprint: true, rocket: true });
  assert.ok(Math.hypot(on.vx, on.vz) > ATV.spinOut && Math.hypot(on.vx, on.vz) <= ATV.vMax + 1e-9);
  assert.equal(atvAnimOf(createAtv(), true), ATV_ANIM.nitro);
});

test("where the ATVs are parked: a row on the park's staging plaza, a row of four at the foot of the mountain-bike mountain (on its plaza, clear of the bikes and the motorbikes), none on the main islands; the same every time", () => {
  const spots = atvSpots({ Q, M, groundAt: M.heightAt });
  const by = (r) => spots.filter((s) => s.where === r);
  assert.equal(by(QUAD.id).length, QUAD.row);
  for (const s of by(QUAD.id)) assert.ok(Q.inside(s.x, s.z, -4) && Q.toLocal(s.x, s.z)[0] < -70 && Math.abs(s.y - Q.heightAt(s.x, s.z)) < 1e-9, "on the staging plaza's dirt");
  for (const r of ["town", "forge", "kingdom", "valley", "frontier", "sendlings"]) assert.equal(by(r).length, 0, `no ATV on ${r}`);
  for (const s of spots) assert.ok(Math.hypot(s.x, s.z) > 400, "every one out on the mountains (the islands lie within 330 m of the middle)");
  const summer = M.areas.filter((A) => A.spec?.summer);
  const bikes = bikeSpots(M, { groundAt: M.heightAt }), motos = motoSpots({ M, groundAt: M.heightAt });
  for (const A of summer) {
    const row = by(A.id);
    assert.equal(row.length, 4);
    for (const s of row) {
      assert.ok(M.inPlaza(s.x, s.z) && Math.abs(s.y - A.spots.hut.y) < 0.01 && Math.hypot(s.x - A.spots.hut.x, s.z - A.spots.hut.z) < 20, "on the plaza at the mountain's foot, by the hut");
      for (const o of [...bikes, ...motos, ...row.filter((r) => r !== s)]) assert.ok(Math.hypot(o.x - s.x, o.z - s.z) > 1.7, "clear of the bikes, the motorbikes and each other");
    }
  }
  assert.equal(spots.length, QUAD.row + summer.length * ATVS.plaza);
  assert.deepEqual(atvSpots({ Q, M, groundAt: M.heightAt }), spots);
});

test("ATV riders: the codes others see (93 riding, 94 air, 95 crash, 96 + n trick n, 102 flipping, 103 nitro), the last in the server's list, after surfing's; an ATV is the widest of the bikes to bump", () => {
  assert.deepEqual([ANIMS[ATV_ANIM.ride], ANIMS[ATV_ANIM.air], ANIMS[ATV_ANIM.crash], ANIMS[ATV_ANIM.flip], ANIMS[ATV_ANIM.nitro]], ["atv", "atvAir", "atvCrash", "atvFlip", "atvNitro"]);
  assert.ok(AIR_SHOWN.length <= 6 && ANIMS.slice(ATV_ANIM.trick, ATV_ANIM.trick + 6).every((n) => n.startsWith("atv")), "the air's shows (air.js airShow) fit its six codes");
  assert.equal(ANIMS[ATV_ANIM.nitro + 1], "surfNitro", "surfing's nitro (104, surf.test.mjs) comes next");
  assert.equal(ANIMS[ATV_ANIM.ride - 1], "surfWipeout");
  const h = createAtv();
  assert.equal(atvAnimOf(h), ATV_ANIM.ride);
  assert.equal(atvAnimOf(Object.assign(createAtv(), { air: true })), ATV_ANIM.air);
  assert.equal(atvAnimOf(Object.assign(createAtv(), { air: true, flipV: 4 }), true), ATV_ANIM.trick + 1);
  assert.ok(BUMP.shapes.atv.r > BUMP.shapes.moto.r && BUMP.shapes.atv.mass === ATV.mass && contact({ kind: "atv", x: 0, y: 0, z: 0, yaw: 0 }, { kind: "bike", x: 0.8, y: 0, z: 0, yaw: 0 }));
});
