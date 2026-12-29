// The Send Jet Skis (public/js/meta/jetski.js) on a made-up island: a disc of rock 40 m across the origin, the sea all
// round it at its rest level. Moored off its shore, the same every time; E climbs on and steps off; the throttle takes
// it out across the water, and the rock turns it back. Their physics (jetski/physics.js) against a real jet ski's
// numbers, the course's kickers and tricks, and a lap of the Send Jet Ski Course (jetski/course.js) ridden by an
// autopilot through every gate in order.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { JET_ANIM, JET_SEAT, SKI, createJetskis, shoreMoorings } from "../../public/js/meta/jetski.js";
import { readFileSync } from "node:fs";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { JET, createHull, makeRamp, speeds, stepHull } from "../../public/js/meta/jetski/physics.js";
import { AIR_SHOWN } from "../../public/js/meta/air.js";
import { COURSE, courseSpec, createLap, throughGate } from "../../public/js/meta/jetski/course.js";
import { WATER_Y } from "../../public/js/meta/waves.js";
import { stadiumsOf } from "../../public/js/meta/sports/stadiums.js";
import { ANIMS, LIMITS } from "../world.mjs";

function world() {
  const entries = new Map();
  const field = (x, z) => Math.hypot(x, z) - 40;
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), state: { frozen: false, flying: false, swim: 0, yaw: 0, speed: 0, grounded: true }, hooks: {} };
  const asked = { sea: 0 };
  const ocean = { fieldMin: field, surfaceAt: () => (asked.sea++, WATER_Y), splash() {}, ripple() {}, swim: { stop() {} } };
  const layout = { regionIds: ["town"], places: new Map([["hall", { id: "hall", region: "town", x: 0, z: 0 }]]), regionAt: () => "town" };
  const interact = {
    add(o) {
      entries.set(o.id, o);
      return () => entries.get(o.id) === o && entries.delete(o.id);
    },
  };
  const avatar = { motion: {} };
  const skis = createJetskis({ scene: new THREE.Group(), layout, player, avatar, bus: { emit() {} }, interact, ocean });
  return { skis, player, avatar, entries, field, asked, ride: (secs, move, o = {}) => { for (let t = 0; t < secs; t += 1 / 60) player.hooks.ride(1 / 60, { move, run: Boolean(o.run), jump: false }); } };
}
const flat = (extra = {}) => ({ surfaceAt: () => 0, blocked: () => false, ramps: [], buoys: [], rng: () => 0.5, ...extra });
const run = (h, secs, inp, env = flat()) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepHull(h, 1 / 60, inp, env));
  return ev;
};

test("jet skis: moored off the shore and at the course's dock, the same spots every time", () => {
  const a = world(), b = world();
  const list = a.skis.list();
  const isl = list.filter((k) => k.region === "town"), dock = list.filter((k) => k.region === "course");
  assert.equal(isl.length, SKI.perIsland);
  assert.equal(dock.length, 3, "the course's own three");
  for (const k of isl) {
    const f = a.field(k.x, k.z);
    assert.ok(f >= SKI.shore[0] && f <= SKI.shore[1], `moored ${f.toFixed(1)} m out`);
  }
  const D = COURSE.dock;
  for (const k of dock) assert.ok(Math.abs(k.z - (D.z + D.width / 2 + 2.2)) < 1e-9 && Math.abs(k.x - D.x) < D.len / 2, "along the dock");
  assert.deepEqual(b.skis.list(), list);
  assert.equal(a.entries.get("jetski:0").verb, "Ride");
});

test("jet skis: with all of them far away the sea under them is worked out in every few pictures only, and no time is lost", () => {
  const w = world(), [k] = w.skis.list(), n = SKI.turns * 20;
  const asks = (secs = 1 / 60) => {
    w.asked.sea = 0;
    for (let i = 0; i < n; i++) w.skis.update(secs, i * secs, false);
    return w.asked.sea;
  };
  w.player.pos.set(k.x + 5, 0, k.z);
  const near = asks();
  w.player.pos.set(k.x, 0, k.z + 3000);
  const far = asks();
  assert.ok(far > 0 && far * (SKI.turns - 1) < near, `${far} asked from far away, ${near} beside them`);
  // one left out at sea is back at its mooring as soon as ever: the time in between counts
  const h = w.skis.hullAt(k.i ?? 0), at = [h.x, h.z];
  h.x += 30;
  for (let t = 0; t < SKI.home - 2; t += 1 / 60) w.skis.update(1 / 60, t, false);
  assert.ok(Math.abs(h.x - at[0]) > 20, "not yet");
  for (let t = 0; t < 3; t += 1 / 60) w.skis.update(1 / 60, t, false);
  assert.deepEqual([h.x, h.z], at);
  // and come back to them, they're gone through in every picture again
  w.player.pos.set(k.x + 5, 0, k.z);
  assert.ok(asks() > near * 0.9);
});

test("jet skis (Sendy Universe, one land): two along every district's stretch of the shore where the land meets the sea, afloat past the beach, a wade from the waterline, nose out to sea", () => {
  const L = buildSpiral(JSON.parse(readFileSync(new URL("../../public/meta/universe3d.json", import.meta.url), "utf8")), locationsOf().LOCATIONS);
  const dock = courseSpec(COURSE).moorings, list = shoreMoorings(L, dock);
  assert.deepEqual(list, shoreMoorings(L, dock), "the same on every screen");
  for (const d of L.districts) assert.equal(list.filter((m) => m.region === d.id).length, SKI.perIsland, `${d.id}: its skis`);
  assert.ok(!list.some((m) => m.region === "palace"), "none inland");
  for (const m of list) {
    const f = L.landAt(m.x, m.z), hx = Math.sin(m.yaw), hz = Math.cos(m.yaw);
    assert.ok(f >= L.beach.wide + SKI.moor[0] && f <= L.beach.wide + SKI.moor[1] + 0.5, `${m.region}: ${f.toFixed(1)} m off the land`);
    assert.equal(L.regionAt(m.x, m.z), m.region);
    // afloat: no sand under its hull or near it, and the beach's own rule (the ski's) doesn't turn it back there
    assert.ok(L.groundAt(m.x, m.z) <= WATER_Y - 1.5, `${m.region}: over the sand`);
    for (const [dx, dz] of [[hx * 1.6, hz * 1.6], [-hx * 1.6, -hz * 1.6]]) assert.ok(L.groundAt(m.x + dx, m.z + dz) <= WATER_Y - SKI.sand - 0.3, `${m.region}: its bow and stern afloat`);
    // a wade from the waterline: standing in the shallows behind it, in reach to climb on
    let wade = null;
    for (let d = 0; d < 12 && wade === null; d += 0.25) if (L.groundAt(m.x - hx * d, m.z - hz * d) > WATER_Y - 0.6) wade = d;
    assert.ok(wade !== null && wade < SKI.reach, `${m.region}: the shallows ${wade} m behind it`);
    // nose out to sea: deeper water ahead of it
    assert.ok(L.landAt(m.x + hx * 6, m.z + hz * 6) > f + 3, `${m.region}: facing the sea`);
    for (const q of [...list, ...dock]) if (q !== m) assert.ok(Math.hypot(q.x - m.x, q.z - m.z) > 20, "apart");
    for (const st of stadiumsOf(L)) assert.ok(Math.hypot(m.x - st.at[0], m.z - st.at[1]) > st.R + 6, `${m.region}: clear of ${st.name}`);
    // and off the course's racing line (universe3d.json keepOut.lines: its gates, one to the next, 10 m either side)
    for (const [ax, az, bx, bz, r] of L.keepOut.lines) {
      const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((m.x - ax) * vx + (m.z - az) * vz) / (vx * vx + vz * vz)));
      assert.ok(Math.hypot(m.x - ax - vx * t, m.z - az - vz * t) > r + 6, `${m.region}: by the Jet Ski Course`);
    }
  }
  // (keepOut.lines is the course's racing line: gate to gate, as jetski/course.js has them)
  assert.deepEqual(L.keepOut.lines.map(([ax, az, bx, bz]) => [ax, az, bx, bz]), COURSE.gates.map((g, i) => { const n = COURSE.gates[(i + 1) % COURSE.gates.length]; return [g.x, g.z, n.x, n.z]; }));
});

test("jet skis: E climbs on and sits on the seat (animation 17 to everyone), the throttle rides out to sea and the rock turns it back, E steps off into the sea", () => {
  const w = world();
  const k0 = w.skis.list()[0];
  w.player.pos.set(k0.x, 0, k0.z);
  w.entries.get("jetski:0").onInteract();
  assert.equal(w.player.state.ride, JET_ANIM.ride);
  assert.equal(w.skis.riding, true);
  assert.equal(ANIMS[17], "ride");
  assert.equal(w.entries.get("jetski:0").verb, "Step off");
  assert.ok(w.entries.get("jetski:0").priority > 1, "stepping off outranks everything near");
  assert.ok(Math.abs(w.player.pos.y - (WATER_Y + JET_SEAT.y)) < 0.05, "sat on its seat");
  assert.equal(w.avatar.motion.jet, 1, "the avatar sits");
  // full throttle, steered straight out to sea (away from the island), Shift held
  const ski = () => w.skis.list()[0];
  const steerTo = (want) => {
    const dy = Math.atan2(Math.sin(want - w.player.state.yaw), Math.cos(want - w.player.state.yaw));
    return Math.max(-1, Math.min(1, -dy * 2));
  };
  const d0 = Math.hypot(ski().x, ski().z);
  for (let i = 0; i < 300; i++) w.ride(1 / 60, { x: steerTo(Math.atan2(ski().x, ski().z)), y: 1 }, { run: true });
  const d1 = Math.hypot(ski().x, ski().z);
  assert.ok(d1 - d0 > 40, `out to sea (${(d1 - d0).toFixed(1)} m in 5 s)`);
  // back at the island: it never gets nearer than keepOff to the rock
  for (let i = 0; i < 900; i++) {
    const k = ski();
    w.ride(1 / 60, { x: steerTo(Math.atan2(-k.x, -k.z)), y: 1 });
    assert.ok(w.field(ski().x, ski().z) >= SKI.keepOff - 1e-9, "kept to the water");
  }
  // off: into the sea beside it, under the surface (swim.js takes over)
  w.entries.get("jetski:0").onInteract();
  assert.equal(w.player.state.ride, 0);
  assert.equal(w.skis.riding, false);
  assert.equal(w.avatar.motion.jet, 0);
  assert.ok(w.player.pos.y < WATER_Y, "in the water");
  assert.equal(w.entries.get("jetski:0").verb, "Ride");
  assert.equal(w.player.hooks.ride(1 / 60, { move: { x: 0, y: 1 } }), false, "the ride no longer moves you");
});

test("jet skis: warped away while riding (another hook had you that frame), the ride lets go: no seat, no code 17 left behind", () => {
  const w = world();
  const k0 = w.skis.list()[0];
  w.player.pos.set(k0.x, 0, k0.z);
  w.entries.get("jetski:0").onInteract();
  w.ride(0.5, { x: 0, y: 1 });
  assert.equal(w.skis.riding, true);
  w.player.pos.set(500, 30, 500); // a warp to the snow: the skis' hook takes you before the ride's runs
  w.skis.update(1 / 60, 0, false);
  assert.equal(w.skis.riding, false);
  assert.equal(w.player.state.ride, 0);
  assert.equal(w.avatar.motion.jet, 0);
  assert.equal(w.entries.get("jetski:0").verb, "Ride");
});

test("jet ski physics: a real one's speeds (about 90 km/h, 105 with Shift), its pull, how fast it coasts down, the brake and reverse", () => {
  let h = createHull();
  let t = 0;
  while (speeds(h).u < 50 / 3.6 && t < 10) (stepHull(h, 1 / 60, { thr: 1 }, flat()), (t += 1 / 60));
  assert.ok(t > 1 && t < 3.2, `0 to 50 km/h in ${t.toFixed(2)} s`);
  run(h, 20, { thr: 1 });
  const top = speeds(h).u;
  assert.ok(top > 23 && top < 27, `flat out ${top.toFixed(1)} m/s`);
  run(h, 20, { thr: 1, sport: true });
  const sport = speeds(h).u;
  assert.ok(sport > 27.5 && sport < 31 && sport < LIMITS.maxSpeed - 5, `Shift ${sport.toFixed(1)} m/s (the server allows ${LIMITS.maxSpeed})`);
  // let go: the hull drags it down fast, off the plane faster still
  run(h, 3, { thr: 0 });
  assert.ok(speeds(h).u < 22 && speeds(h).u > 12, `3 s coasting: ${speeds(h).u.toFixed(1)} m/s`);
  // the brake (the reverse bucket) stops it from flat out in a few seconds, then backs it up slowly
  h = createHull();
  run(h, 15, { thr: 1 });
  t = 0;
  while (speeds(h).u > 1 && t < 10) (stepHull(h, 1 / 60, { thr: -1 }, flat()), (t += 1 / 60));
  assert.ok(t > 1.5 && t < 4.5, `braked to a stop in ${t.toFixed(2)} s`);
  run(h, 6, { thr: -1 });
  assert.ok(speeds(h).u < -1 && speeds(h).u > -JET.vRev, `reversing at ${speeds(h).u.toFixed(1)} m/s`);
});

test("jet ski physics: the nozzle steers with thrust (off-throttle steering keeps some at speed), it banks into a turn and slides out of a hard one, the bow rises before it planes, it floats on the waves", () => {
  // no throttle, no steering at rest
  let h = createHull();
  run(h, 2, { thr: 0, steer: 1 });
  assert.ok(Math.abs(h.yaw) < 1e-6, "no thrust, no turn");
  // at speed with the throttle shut: a little (off-throttle steering), far less than under power
  h = createHull();
  run(h, 10, { thr: 1 });
  const g = { ...h, combo: [] };
  run(h, 0.5, { thr: 0, steer: 1 });
  run(g, 0.5, { thr: 1, steer: 1 });
  assert.ok(h.r < 0 && Math.abs(h.r) < Math.abs(g.r) * 0.75, `off-throttle ${h.r.toFixed(2)} vs powered ${g.r.toFixed(2)} rad/s`);
  // full lock under power at speed: a right turn (yaw falls), banked right (roll up), the velocity sliding out wide
  h = createHull();
  run(h, 12, { thr: 1 });
  run(h, 3, { thr: 1, steer: 1 });
  const { u, w } = speeds(h);
  const radius = Math.abs(u / h.r), lat = Math.abs(u * h.r) / JET.g;
  assert.ok(h.r < 0, "turning right");
  assert.ok(radius > 8 && radius < 22, `turn radius ${radius.toFixed(1)} m at ${u.toFixed(1)} m/s`);
  assert.ok(lat > 0.6 && lat < 3.2, `${lat.toFixed(2)} g`);
  assert.ok(h.roll > 0.25 && h.roll <= JET.maxBank + 0.05, `banked ${h.roll.toFixed(2)} rad into it`);
  assert.ok(w < -1, `sliding out ${w.toFixed(2)} m/s`);
  // slow and tight: it spins round in a few metres
  h = createHull();
  run(h, 1, { thr: 0.3 });
  run(h, 2, { thr: 0.3, steer: 1 });
  assert.ok(Math.abs(speeds(h).u / h.r) < 6, "a tight turn at low speed");
  // the bow: up through the bow wave, down again on the plane
  h = createHull();
  let hump = 0;
  for (let i = 0; i < 600; i++) {
    stepHull(h, 1 / 60, { thr: 1 }, flat());
    if (speeds(h).u < 9) hump = Math.max(hump, h.pitch);
  }
  assert.ok(hump > 0.07 && h.pitch < hump * 0.5, `bow ${hump.toFixed(3)} rad up before planing, ${h.pitch.toFixed(3)} on the plane`);
  // floats: a swell lifts it and tips it with the slope
  const swell = (x, z) => 0.4 * Math.sin(z * 0.2);
  h = createHull({ yaw: 0 });
  let lo = Infinity, hi = -Infinity, tilt = 0;
  for (let i = 0; i < 600; i++) {
    stepHull(h, 1 / 60, { thr: 0.15 }, flat({ surfaceAt: swell }));
    if (i > 120) (lo = Math.min(lo, h.y)), (hi = Math.max(hi, h.y)), (tilt = Math.max(tilt, Math.abs(h.pitch)));
  }
  assert.ok(hi - lo > 0.4 && hi < 0.6 && lo > -0.6, `rides the swell ${lo.toFixed(2)}..${hi.toFixed(2)}`);
  assert.ok(tilt > 0.05, "pitches with it");
});

test("jet ski physics: the course's kickers throw real air; a backflip thrown by hand lands, half of one or nose-down throws you off", () => {
  const spec = courseSpec();
  for (const R0 of spec.ramps) {
    const R = makeRamp({ ...R0, x: 0, z: 120, dir: 0, base: 0 });
    const h = createHull();
    let air = null, land = null, t = 0;
    for (let i = 0; i < 60 * 20 && !land; i++) {
      const ev = stepHull(h, 1 / 60, { thr: 1 }, flat({ ramps: [R] }));
      t += 1 / 60;
      for (const e of ev) {
        if (e.type === "air" && !air) air = { t, z: h.z };
        if (e.type === "land" || e.type === "crash") land = { t, z: h.z, e };
      }
    }
    assert.ok(air && land, `${R0.id}: off the lip and down again`);
    const secs = land.t - air.t;
    assert.ok(secs > 1.8 && secs < 3.2, `${R0.id}: ${secs.toFixed(2)} s of air`);
    if (R0.id === "mega") assert.ok(secs > 2.5, `the Mega Kicker is the biggest: ${secs.toFixed(2)} s`);
    assert.equal(land.e.type, "land");
    assert.equal(land.e.clean, true, `${R0.id}: a clean landing straight off it`);
  }
  // in the air the turning is yours (air.test.mjs): off the Mega Kicker a backflip thrown by hand lands and scores;
  // left half done, or nose first, it's a wipeout (the lanyard cuts the engine)
  const R = makeRamp({ ...spec.ramps.find((r) => r.id === "mega"), x: 0, z: 120, dir: 0, base: 0 });
  const go = (inp) => {
    const h = createHull();
    const out = [];
    for (let i = 0; i < 60 * 20; i++) {
      const ev = stepHull(h, 1 / 60, inp(h), flat({ ramps: [R] }));
      out.push(...ev);
      if (ev.some((e) => e.type === "land" || e.type === "crash")) break;
    }
    return out;
  };
  // (the throttle let go over the lip, then W again: a fresh press is the flip)
  const lead = JET.free.flip / JET.free.take;
  const done = go((h) => ({ thr: !h.air ? 1 : h.airT > 0.15 && h.flip < Math.PI * 2 - lead ? 1 : 0 })).find((e) => e.type === "land");
  assert.ok(done && done.flips === 1 && done.label === "Backflip" && done.pts > 600, `landed the ${done?.label} for ${done?.pts}`);
  // off the Mega Kicker there's air for a double
  const dbl = go((h) => ({ thr: !h.air ? 1 : h.airT > 0.15 && h.flip < Math.PI * 4 - lead ? 1 : 0 })).find((e) => e.type === "land");
  assert.ok(dbl && dbl.flips === 2, `a double backflip off the Mega Kicker lands: ${dbl?.label} (${dbl?.flips} flips)`);
  const held = go(() => ({ thr: 1 })).find((e) => e.type === "land");
  assert.ok(held && !held.flips && held.clean, "the throttle held on over the lip is no flip");
  const half = go((h) => ({ thr: !h.air ? 1 : h.airT > 0.15 && h.flip < Math.PI - lead ? 1 : 0 }));
  assert.ok(half.some((e) => e.type === "crash" && e.why === "nose"), "a half-done flip is a wipeout");
  const n = createHull({ y: 0.8 });
  Object.assign(n, { air: true, vz: 20, vy: -6, pitch: -1.1 });
  assert.ok(run(n, 3, {}).some((e) => e.type === "crash"), "nose first is a wipeout"); // (hands off: W in the air would flip it back up)
});

test("jet ski physics: buoys and the rock push it off; a kicker's side is a wall", () => {
  const h = createHull();
  const b = { x: 0, z: 30, r: 0.6 };
  const ev = run(h, 4, { thr: 1 }, flat({ buoys: [b] }));
  assert.ok(ev.some((e) => e.type === "bump"), "it hit the buoy");
  assert.ok(Math.hypot(h.x - b.x, h.z - b.z) >= b.r + JET.hull.r - 1e-6 || h.z > b.z + 1, "and never sits inside it");
  const rock = createHull();
  run(rock, 6, { thr: 1 }, flat({ blocked: (x, z) => z > 40 }));
  assert.ok(rock.z <= 40, "turned back at the rock");
  // into a kicker from the side: it bounces off
  const R = makeRamp({ id: "k", x: 0, z: 30, dir: Math.PI / 2, len: 9, width: 7, height: 2.2 });
  const s = createHull({ x: 4.5, z: 0 });
  run(s, 5, { thr: 1 }, flat({ ramps: [R] }));
  assert.ok(!s.air && s.y < 0.5, "never rode up its side");
});

test("Send Jet Ski Course: 14 gates and 5 kickers in a lap of open water; the gates count only in order and the right way through", () => {
  const spec = courseSpec();
  assert.equal(spec.gates.length, 14);
  assert.equal(spec.ramps.length, 5);
  assert.equal(spec.buoys.length, 28);
  // each kicker sits on the line out of a gate, past it (before the next) and facing its way
  for (const R of spec.ramps) {
    const g = spec.gates.find((G, i) => {
      const N = spec.gates[(i + 1) % spec.gates.length], toNext = (N.x - G.x) * G.fx + (N.z - G.z) * G.fz;
      const dx = R.x - G.x, dz = R.z - G.z, along = dx * G.fx + dz * G.fz, side = Math.abs(dx * G.fz - dz * G.fx);
      return along > 5 && along < Math.max(60, toNext) && side < 3;
    });
    assert.ok(g, `${R.id} is on the line out of a gate`);
    assert.ok(Math.cos(R.dir - g.dir) > Math.cos(0.3), `${R.id} faces the way round`);
  }
  // the gate test: through between its buoys and the right way only
  const g = spec.gates[1];
  assert.ok(throughGate(g, g.x - g.fx * 3, g.z - g.fz * 3, g.x + g.fx * 3, g.z + g.fz * 3));
  assert.ok(!throughGate(g, g.x + g.fx * 3, g.z + g.fz * 3, g.x - g.fx * 3, g.z - g.fz * 3), "not backwards");
  const ox = g.a[0] + (g.a[0] - g.x), oz = g.a[1] + (g.a[1] - g.z);
  assert.ok(!throughGate(g, ox - g.fx * 3, oz - g.fz * 3, ox + g.fx * 3, oz + g.fz * 3), "not round the outside");
  // the lap: start, every gate, start again; a gate out of order is a miss
  let now = 0;
  const lap = createLap(spec, { now: () => now });
  const cross = (k) => {
    const G = spec.gates[k];
    return lap.step(G.x - G.fx, G.z - G.fz, G.x + G.fx, G.z + G.fz);
  };
  assert.ok(cross(0)[0].start);
  assert.deepEqual(cross(2), [{ missed: 1 }]);
  for (let k = 1; k < spec.gates.length; k++) assert.equal(cross(k)[0].gate, k);
  now = 61.5;
  const done = cross(0);
  assert.ok(done[0].lap && Math.abs(done[0].time - 61.5) < 1e-9 && done[0].best);
});

test("Send Jet Ski Course (Sendy Universe): round the south shore in open water all round it, so a ski rides from the dock to the start and round the whole lap without touching sand, and no building moved for it", () => {
  // (the owner, 2026-12-09: "make sure its full surrounded by water"; then, the Flower of Life's great circle filled with
  // land, "Curve it round the shore": the lap wrapped round the land's round edge, between it and the surf)
  const json = JSON.parse(readFileSync(new URL("../../public/meta/universe3d.json", import.meta.url), "utf8"));
  const L = buildSpiral(json, locationsOf().LOCATIONS);
  const spec = courseSpec(COURSE);
  // the ski's own rule (jetski.js blocked): off the rock, over water deeper than the beach's sand (with some to spare)
  const fieldMin = (x, z) => Math.min(...L.regionIds.map((r) => L.field(r, x, z)));
  const rideable = (x, z) => fieldMin(x, z) >= SKI.keepOff + 1 && L.groundAt(x, z) <= WATER_Y - SKI.sand - 0.25;
  /** A lane `half` m either side of the line from a to b, every metre along it. */
  const lane = (ax, az, bx, bz, half, what) => {
    const len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
    for (let d = 0; d <= len; d += 1)
      for (let o = -half; o <= half; o += half / 2) {
        const x = ax + ((bx - ax) * d) / len + nx * o, z = az + ((bz - az) * d) / len + nz * o;
        assert.ok(rideable(x, z), `${what}: sand or rock at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
  };
  // round the lap: a lane 20 m wide from every gate to the next, and each gate's line 4 m out past both its buoys
  spec.gates.forEach((g, i) => {
    const n = spec.gates[(i + 1) % spec.gates.length];
    lane(g.x, g.z, n.x, n.z, 10, `gate ${i} to gate ${n.i}`);
    const ux = (g.b[0] - g.a[0]) / g.w, uz = (g.b[1] - g.a[1]) / g.w;
    lane(g.a[0] - ux * 4, g.a[1] - uz * 4, g.b[0] + ux * 4, g.b[1] + uz * 4, 2, `gate ${i}'s buoys`);
  });
  // every kicker: its run-up, its deck and where it lands (70 m past the lip: the Mega Kicker's air carries about that far)
  for (const r of COURSE.ramps) {
    const k = Math.hypot(r.to[0], r.to[1]), fx = r.to[0] / k, fz = r.to[1] / k;
    lane(r.x - fx * 20, r.z - fz * 20, r.x + fx * (r.len + 70), r.z + fz * (r.len + 70), r.width / 2 + 2, r.name);
  }
  // the dock: from each of its skis to the start arch (a ski's lane), and straight out to sea from it; the dock's own
  // cove keeps the beach at its back, where you walk on
  const start = spec.gates.find((g) => g.start);
  for (const m of spec.moorings) {
    lane(m.x, m.z, start.x, start.z, 1.5, `the dock's ski at x ${m.x} to the start`);
    lane(m.x, m.z, m.x, m.z + 40, 3, `the dock's ski at x ${m.x} out to sea`);
  }
  // and it moves nothing: with the course's keep-outs or without them, every building, stadium, portal, arrival and
  // street stands where it does
  const L0 = buildSpiral({ ...json, keepOut: undefined, landOut: undefined }, locationsOf().LOCATIONS);
  for (const [id, p] of L0.places) {
    const q = L.places.get(id);
    assert.deepEqual([q.x, q.z, q.ry, q.fit], [p.x, p.z, p.ry, p.fit], `${id} stays where it was`);
  }
  assert.deepEqual(L.arenas, L0.arenas, "the sports' stadiums too");
  assert.deepEqual(L.portals, L0.portals, "and the portals");
  assert.deepEqual(L.arrivals, L0.arrivals, "and the arrivals");
  // nowhere inside the great circle is water any more
  const [cx, cz] = json.center, R3 = 3 * json.flower.R;
  for (let x = cx - R3; x <= cx + R3; x += 3)
    for (let z = cz - R3; z <= cz + R3; z += 3) if (Math.hypot(x - cx, z - cz) < R3 - 3) assert.ok(L.landAt(x, z) < 0, `water inside the flower at (${x}, ${z})`);
});

test("Send Jet Ski Course: an autopilot on the real physics rides a whole lap through every gate in order, over the kickers", () => {
  const spec = courseSpec();
  const env = { surfaceAt: () => WATER_Y, blocked: () => false, ramps: spec.ramps, buoys: spec.buoys, rng: () => 0.3 };
  const s0 = spec.gates[0];
  const h = createHull({ x: s0.x - s0.fx * 40, y: WATER_Y, z: s0.z - s0.fz * 40, yaw: s0.dir });
  let now = 0;
  const lap = createLap(spec, { now: () => now });
  const ramps = new Set();
  let result = null, wipe = 0, tricks = 0;
  for (let i = 0; i < 60 * 240 && !result; i++) {
    const L = lap.L, g = spec.gates[L.on ? L.next % spec.gates.length : 0];
    // aim through the gate: at a point short of it, then (close) one past it
    const near = Math.hypot(g.x - h.x, g.z - h.z) < 10;
    let nx = near ? g.x + g.fx * 20 : g.x - g.fx * 6, nz = near ? g.z + g.fz * 20 : g.z - g.fz * 6;
    // the kicker on the line out of the gate just taken (until past its lip): ride it, up its middle and off the lip
    const pg = L.on && L.next > 0 ? spec.gates[(L.next - 1) % spec.gates.length] : null;
    const ng = spec.gates[L.next % spec.gates.length], toNext = pg ? (ng.x - pg.x) * pg.fx + (ng.z - pg.z) * pg.fz : 0;
    const K = pg && spec.ramps
      .filter((r) => {
        const a = (r.x - pg.x) * pg.fx + (r.z - pg.z) * pg.fz, b = Math.abs((r.x - pg.x) * pg.fz - (r.z - pg.z) * pg.fx);
        return a > 0 && a < Math.max(70, toNext) && b < 8 && (h.x - r.lipX) * r.fx + (h.z - r.lipZ) * r.fz < 0;
      })
      .sort((p, q) => Math.hypot(p.x - h.x, p.z - h.z) - Math.hypot(q.x - h.x, q.z - h.z))[0];
    if (K) (nx = K.lipX + K.fx * 10), (nz = K.lipZ + K.fz * 10);
    const want = Math.atan2(nx - h.x, nz - h.z), err = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
    const u = speeds(h).u, slow = g.slalom ? 14 : Math.abs(err) > 0.5 ? 12 : 40;
    const x0 = h.x, z0 = h.z;
    const ev = stepHull(h, 1 / 60, { thr: Math.abs(err) > 0.7 && u > 11 ? -1 : Math.abs(err) > 0.3 ? 1 : u > slow + 3 ? -0.5 : u > slow ? 0.2 : 1, steer: h.air ? 0 : Math.max(-1, Math.min(1, -err * 2.5)), grab: h.air && h.airT > 0.2 }, env);
    now += 1 / 60;
    for (const e of ev) {
      if (e.type === "ramp") ramps.add(e.id);
      if (e.type === "crash") wipe++;
      if (e.type === "land" && e.grab) tricks++, lap.trick(e.pts); // (a seat grab held over each kicker)
    }
    if (h.crashed) Object.assign(h, { crashed: false, rider: true });
    for (const r of lap.step(x0, z0, h.x, h.z)) if (r.lap) result = r;
  }
  assert.ok(result, `a whole lap (stuck at gate ${lap.L.next})`);
  assert.ok(result.time > 30 && result.time < 120, `in ${result.time.toFixed(1)} s`);
  assert.equal(ramps.size, spec.ramps.length, `over every kicker: ${[...ramps].join(", ")}`);
  assert.ok(tricks > 0 && result.pts > 0, `tricks landed: ${tricks} (${result.pts} points)`);
  assert.equal(wipe, 0, "no wipeouts on a clean line");
});

test("jet ski riders' animation codes: 17 on the water, 23 in the air, 24 + n what it's turning in the air, 30 on nitro, all inside the server's list", () => {
  assert.equal(ANIMS[JET_ANIM.ride], "ride");
  assert.equal(ANIMS[JET_ANIM.air], "jetAir");
  assert.ok(AIR_SHOWN.length <= 6 && ANIMS.slice(JET_ANIM.trick, JET_ANIM.trick + 6).every((n) => n.startsWith("jet")), "the air's shows (air.js airShow) fit its six codes");
  assert.equal(ANIMS[JET_ANIM.nitro], "jetNitro");
});

test("jet ski nitro: the rockets push it past its own top speed for the burn (never past the server's), and carry a jump further", () => {
  const h = createHull();
  run(h, 20, { thr: 1, sport: true });
  const top = speeds(h).u;
  run(h, 3, { thr: 1, sport: true, rocket: true });
  const lit = speeds(h).u;
  assert.ok(lit > top + 3 && lit <= JET.vMax + 1e-9 && JET.vMax < LIMITS.maxSpeed, `${top.toFixed(1)} → ${lit.toFixed(1)} m/s on nitro`);
  // off a kicker: the burn in the air lands it further on
  const spec = courseSpec(), R = makeRamp({ ...spec.ramps[1], x: 0, z: 120, dir: 0, base: 0 });
  const jump = (rocket) => {
    const j = createHull();
    for (let i = 0; i < 60 * 20; i++) {
      const ev = stepHull(j, 1 / 60, { thr: 1, rocket: rocket && j.air }, flat({ ramps: [R] }));
      if (ev.some((e) => e.type === "land" || e.type === "crash")) return j.z;
    }
    return null;
  };
  assert.ok(jump(true) > jump(false) + 3, "a longer jump with the rockets lit");
});
