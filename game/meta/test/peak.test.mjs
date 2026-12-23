// The Send Spire (public/js/meta/peak/: site.js, climb.js, freefall.js, canopy.js; game/meta/peak.mjs): the peak in
// the gap between the caps (inside the world's edge, clear of every ski area, trail, lift, gondola rope, the circuit and
// the stadiums; its solid never overhangs and its face is where the routes say), rock climbing (reach, load, pump, chalk,
// rests, a dyno, a lead fall the rope catches at a real impact force, a free solo fall), BASE jumping (terminal speeds,
// a track's glide, an opening's altitude, the canopy's flight, a flare that lands you standing and a late one that
// doesn't), the heat of a fall from space, and the server's board of the lowest safe pulls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CENTER, HOLDS, PEAK_ANIM, ROUTES, SPIRE, spireOf } from "../../public/js/meta/peak/site.js";
import { CLIMB, createClimber, dynoIdeal, feetShare, gripOf, impactForce, stepClimb } from "../../public/js/meta/peak/climb.js";
import { JUMPER, PULL, REENTRY, SUITS, createJumper, heatOf, minOpenAlt, reentrySpeed, stepFreefall, terminal } from "../../public/js/meta/peak/freefall.js";
import { CANOPY, createCanopy, steady, stepCanopy, touchdown } from "../../public/js/meta/peak/canopy.js";
import { AREAS, mountainsOf } from "../../public/js/meta/ski/resort.js";
import { EDGE, edgeOf } from "../../public/js/meta/edge.js";
import { RING } from "../../public/js/meta/terrain.js";
import { STADIUMS } from "../../public/js/meta/sports/stadiums.js";
import { TRACK } from "../../public/js/meta/circuit/track.js";
import { loadSky } from "../rings.mjs";
import { JUMP, createPeak } from "../peak.mjs";
import { ANIMS } from "../world.mjs";
import { store } from "./helpers.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const S = spireOf(...M.center);
const seg = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

// --- the peak ---------------------------------------------------------------------------------------------------------
test("spire: a new peak in the gap between Send Summit's and Neon Bowl's caps, inside the edge, clear of everything", () => {
  assert.deepEqual(CENTER, M.center);
  const E = edgeOf(...M.center), [cx, cz] = S.center;
  // where it stands over the field (its buried apron aside): every point of its rim inside the edge, on no ski area
  for (let a = 0; a < 360; a += 2) {
    for (const r of [S.rMax, 110, 60]) {
      const x = cx + Math.cos((a * Math.PI) / 180) * r, z = cz + Math.sin((a * Math.PI) / 180) * r;
      assert.ok(E.inside(x, z), `${a}° ${r} m out: past the edge`);
      assert.ok(E.nearest(x, z).d > 60, `${a}°: within 60 m of the edge`);
      if (S.heightAt(x, z) > M.heightAt(x, z)) assert.equal(M.areaAt(x, z), null, `${a}° ${r} m: on ${M.areaAt(x, z)?.id}`);
    }
  }
  // between the two areas' bearings, clear of their footprints (masks) by a long way
  const b = SPIRE.bearing;
  const byB = [...AREAS].sort((p, q) => p.bearing - q.bearing).map((A) => A.bearing);
  assert.ok(byB.includes(10) && byB.includes(83) && b > 10 && b < 83);
  for (const L of M.lifts) for (const p of L.path) assert.ok(Math.hypot(p.x - cx, p.z - cz) > S.rMax + 100, `${L.id}: ${Math.hypot(p.x - cx, p.z - cz).toFixed(0)} m`);
  // the Sky Gondolas' ropes (from the Sky Port to each area's dock), the circuit and the stadiums: nowhere near it, or its landing zone
  for (const A of M.areas) {
    const d = A.spots.gondola;
    assert.ok(seg(cx, cz, 0, -36.5, d.x, d.z) > S.rMax + 150, `${A.id}'s gondola`);
    assert.ok(seg(S.lz.x, S.lz.z, 0, -36.5, d.x, d.z) > S.lz.r + 100, `${A.id}'s gondola over the landing zone`);
  }
  for (let i = 0; i < TRACK.N; i += 4) assert.ok(Math.hypot(TRACK.X[i] - S.lz.x, TRACK.Z[i] - S.lz.z) > S.lz.r + 120, "the circuit by the landing zone");
  for (const st of STADIUMS) assert.ok(Math.hypot(st.at[0] - S.lz.x, st.at[1] - S.lz.z) > st.R + S.lz.r + 150, st.id);
  // its summit under the ranges' cap and the edge's top (the world's flyers' rules stand), a real peak over the field
  assert.ok(S.top + SPIRE.dome < RING.cap && S.top < EDGE.top - 200);
  assert.ok(S.top - M.heightAt(cx, cz) > 400, "it stands 400 m over the field");
  // the landing zone: on the field below, open and gentle (on Send Summit's outer fringe at most, no trail within 200 m,
  // no lift within 250 m, under 8° across its target)
  const LA = [0, 0], A = M.areaAt(S.lz.x, S.lz.z, LA);
  assert.ok(!A || A.mask(LA[0], LA[1]) < 0.35, `the landing zone on ${A?.id}`);
  for (let a = 0; a < 360; a += 10) for (let r = 0; r <= 200; r += 10) assert.equal(M.trailAt(S.lz.x + Math.cos(a) * r, S.lz.z + Math.sin(a) * r).trail ?? null, null);
  for (const L of M.lifts) for (const p of L.path) assert.ok(Math.hypot(p.x - S.lz.x, p.z - S.lz.z) > 250, L.id);
  assert.equal(S.heightAt(S.lz.x, S.lz.z), -Infinity);
  let lo = Infinity, hi = -Infinity;
  for (let a = 0; a < 360; a += 30) for (const r of [0, S.lz.r / 2, S.lz.r]) {
    const h = M.heightAt(S.lz.x + Math.cos(a) * r, S.lz.z + Math.sin(a) * r);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  assert.ok(hi - lo < Math.tan((8 * Math.PI) / 180) * S.lz.r * 2 && lo > 0, `the landing zone: ${lo.toFixed(1)}–${hi.toFixed(1)} m`);
});

test("spire: its solid never overhangs, its face is the routes' plane, the ledges and the summit are ground", () => {
  // ρ never grows going up (a heightfield: walk on it, fall onto it, the camera stays out of it)
  for (let i = 0; i < S.nt; i += 3) for (let j = 1; j < S.rows.length; j++) assert.ok(S.rhoIJ(i, j) <= S.rhoIJ(i, j - 1) + 1e-6);
  // the face: just in front of it is lower than just behind, at every height up every route
  for (const R of S.routes)
    for (let y = R.y0 + 1; y < R.y1 - 1; y += 7) {
      if (S.ledges.some((L) => Math.abs(L.y - y) < 1.2)) continue;
      const u = R.line(y), p = S.facePoint(u, y), n = S.faceNormal(u, y);
      const inH = S.heightAt(p.x - n.x * 0.4, p.z - n.z * 0.4), outH = S.heightAt(p.x + n.x * 0.4, p.z + n.z * 0.4);
      assert.ok(inH > y + 0.3 && outH < y - 0.3, `${R.id} at ${y.toFixed(0)}: ${inH.toFixed(1)} / ${outH.toFixed(1)}`);
      assert.ok(Math.abs(u) < S.faceHalf(y), `${R.id} off the face at ${y.toFixed(0)}`);
    }
  // vertical rock (~89°) but for the slab's ~70°
  assert.ok(Math.abs(S.steepAt(0, 120) - 89) < 1.5 && Math.abs(S.steepAt(46, S.base + 12) - 70) < 4, `${S.steepAt(0, 120)} ${S.steepAt(46, S.base + 12)}`);
  // the base ledge stands over the field's snow at every route's foot (on rock, not snow: no skis come on)
  for (const R of S.routes) {
    const p = S.facePoint(R.line(R.y0), R.y0);
    assert.ok(M.heightAt(p.x + S.n[0] * 3, p.z + S.n[1] * 3) < S.base - 5, `${R.id}'s foot under the snow`);
  }
  // each ledge is a shelf you can stand on, the base ledge is in front of the face, the summit is its top
  for (const L of S.ledges) {
    const p = S.facePoint(20, L.y + 0.3);
    const q = { x: p.x + S.n[0] * (L.w / 2), z: p.z + S.n[1] * (L.w / 2) };
    assert.ok(Math.abs(S.heightAt(q.x, q.z) - L.y) < 0.15, `${L.name}: ${S.heightAt(q.x, q.z)}`);
  }
  assert.ok(Math.abs(S.heightAt(S.baseSpot.x, S.baseSpot.z) - S.base) < 0.1);
  assert.ok(S.heightAt(S.summitSpot.x, S.summitSpot.z) >= S.top - 0.01 && S.heightAt(...S.center) <= S.top + SPIRE.dome + 0.01);
  // the base ledge's scree meets the field below it (walk up from the field)
  const f = S.facePoint(0, S.base), far = { x: f.x + S.n[0] * 40, z: f.z + S.n[1] * 40 };
  assert.ok(M.heightAt(far.x, far.z) > S.heightAt(far.x, far.z), "the scree runs into the field");
  // under the prow no ledge sticks out: a straight drop off its tip stays clear of the rock all the way down
  for (let y = S.top - 5; y > S.base + 2; y -= 5) assert.ok(S.heightAt(S.exit.tip.x, S.exit.tip.z) < S.base + 1 && S.toFace(S.exit.tip.x, S.exit.tip.z, y).w > 1.5, `${y}`);
  // the BASE prow reaches out past the face at the summit
  const tip = S.toFace(S.exit.tip.x, S.exit.tip.z, S.top - 3);
  assert.ok(tip.w > 10 && tip.w < 14 && Math.abs(tip.u) < 0.01);
});

test("spire: four routes from 5.6 to 5.11c, holds within reach all the way (but the dynos' blanks), bolts every 3 m, anchors on every ledge", () => {
  assert.deepEqual(S.routes.map((r) => r.grade), ["5.6", "5.9", "5.11c", "5.10b"]);
  assert.equal(ROUTES.length, 4);
  for (const R of S.routes) {
    const hands = R.holds.filter((h) => !h.footOnly), feet = R.holds;
    let maxGap = 0, dynos = 0;
    for (let i = 1; i < hands.length; i++) maxGap = Math.max(maxGap, hands[i].y - hands[i - 1].y), (dynos += hands[i].dyno ? 1 : 0);
    assert.ok(maxGap < (R.style === "crimp" || R.style === "big" ? 2.4 : 1.0), `${R.id}: a ${maxGap.toFixed(2)} m gap`);
    assert.equal(dynos > 0, R.style === "crimp" || R.style === "big", R.id);
    assert.ok(feet.filter((h) => h.footOnly).length > R.height, `${R.id}: feet`);
    for (let i = 1; i < R.bolts.length; i++) assert.ok(R.bolts[i].y - R.bolts[i - 1].y <= (S.ledges.some((L) => L.y > R.bolts[i - 1].y && L.y < R.bolts[i].y) ? 6.01 : 3.01), `${R.id}'s bolts`);
    assert.ok(R.bolts[0].y - R.y0 < 3);
    assert.equal(R.anchors.length, R.pitches);
    for (const h of R.holds) assert.ok(HOLDS[h.kind], h.kind);
  }
  assert.equal(S.routeById("big-send").pitches, 6);
  assert.equal(S.routeById("big-send").y1, S.top);
});

// --- climbing ---------------------------------------------------------------------------------------------------------
function wallOf(R, extra = {}) {
  return { holds: R.holds, bolts: R.bolts, belay: { u: R.line(R.y0), y: R.y0 }, steepAt: (u, y) => S.steepAt(u, y), floorAt: (u, y) => S.floorAt(u, y - 0.85), ...extra };
}
/** Climbs up the route by aiming up and reaching: how high in `secs`, and the climber. */
function climbUp(R, { secs = 60, rope = true, chalkAt = 0.35, rand = seeded(7), restAt = 0.5 } = {}) {
  const wall = wallOf(R), c = createClimber(wall, { u: R.line(R.y0), y: R.y0, rope, rand });
  const dt = 1 / 60;
  let resting = false;
  for (let t = 0; t < secs && c.phase !== "top" && c.phase !== "off"; t += dt) {
    if (c.pump > restAt) resting = true;
    if (c.pump < 0.1) resting = false;
    const inp = { aim: { x: 0, y: 1 }, press: !resting && c.phase === "on", held: false, chalk: c.chalk < chalkAt && c.phase === "on", rest: resting };
    if (c.target?.dyno && c.phase !== "dyno") (inp.held = c.phase !== "charge" || c.charge < CLIMB.dyno.charge), (inp.press = false);
    stepClimb(c, dt, inp, wall);
    if (c.phase === "hang") stepClimb(c, dt, { press: true }, wall);
  }
  return c;
}
test("climb: the load splits by the rock's angle and your feet, grip by the hold and your chalk", () => {
  assert.ok(feetShare(65, 1) > 0.85 && Math.abs(feetShare(90, 1) - 0.56) < 1e-9 && feetShare(105, 1) <= 0.3 && feetShare(90, 0) === 0);
  assert.ok(gripOf({ q: 1, fric: 0.2 }, 0) > 0.85, "a jug holds without chalk");
  assert.ok(gripOf({ q: 0.55, fric: 1 }, 0) < 0.55 * 0.5, "a sloper is slick without it");
  assert.ok(gripOf({ q: 0.55, fric: 1 }, 1) === 0.55);
});
test("climb: up Send Slab (5.6) to Slab Ledge, a move at a time, three limbs on, mantling onto it", () => {
  const R = S.routeById("send-slab"), c = climbUp(R, { secs: 120 });
  assert.equal(c.phase, "top", `stuck at ${c.hips.y.toFixed(1)} (${R.y1}), ${c.phase}, pump ${c.pump.toFixed(2)}`);
  assert.equal(c.falls, 0);
  assert.ok(c.rope.clips >= R.bolts.length - 1, `clipped ${c.rope.clips}/${R.bolts.length}`);
});
test("climb: pump builds on crimps and drains on a jug with good feet; shaking out drains it faster; pumped out, you slip off", () => {
  const R = S.routeById("rug-pull"), wall = wallOf(R);
  const c = createClimber(wall, { u: R.line(R.y0 + 4), y: R.y0 + 4, rope: true, rand: seeded(3) });
  const crimp = R.holds.find((h) => h.kind === "crimp"), jug = { u: 0, y: 0, kind: "jug", ...HOLDS.jug };
  const hang = (h, feet, secs, rest = false) => {
    c.limbs.lh = { h, u: h.u, y: h.y };
    c.limbs.rh = { h, u: h.u, y: h.y };
    if (!feet) c.limbs.lf = c.limbs.rf = null;
    for (let t = 0; t < secs && c.phase === "on"; t += 1 / 60) stepClimb(c, 1 / 60, { rest }, wall);
  };
  c.pump = 0;
  hang(crimp, true, 10);
  const afterCrimp = c.pump;
  assert.ok(afterCrimp > 0.15, `crimps pump: ${afterCrimp}`);
  c.limbs.lf = { h: jug, u: jug.u, y: jug.y };
  c.limbs.rf = { h: jug, u: jug.u, y: jug.y };
  hang(jug, true, 8);
  const rested = c.pump;
  assert.ok(rested < afterCrimp - 0.05, `a jug and feet rest you: ${afterCrimp.toFixed(2)} → ${rested.toFixed(2)}`);
  c.pump = 0.6;
  hang(jug, true, 4);
  const plain = c.pump;
  c.pump = 0.6;
  hang(jug, true, 4, true);
  assert.ok(c.pump < plain - 0.1, `shaking out: ${c.pump.toFixed(2)} vs ${plain.toFixed(2)}`);
  // no feet, one crimp each hand: you can't hang it for long
  c.pump = 0.3;
  c.limbs.lf = c.limbs.rf = null;
  let t = 0;
  for (; t < 60 && c.phase !== "fall" && c.phase !== "hang" && c.phase !== "off"; t += 1 / 60) {
    c.limbs.lf = c.limbs.rf = null;
    stepClimb(c, 1 / 60, {}, wall);
  }
  assert.ok(t < 40 && c.falls === 1, `campusing crimps held ${t.toFixed(1)} s`);
});
test("climb: chalk wears off as you climb and a dip in the bag (one hand off for a second) puts it back", () => {
  const R = S.routeById("diamond-crack"), wall = wallOf(R), c = createClimber(wall, { u: R.line(R.y0), y: R.y0, rand: seeded(5) });
  for (let t = 0; t < 30; t += 1 / 60) stepClimb(c, 1 / 60, {}, wall);
  assert.ok(c.chalk < 0.8 && c.chalk > 0.4, `${c.chalk}`);
  stepClimb(c, 1 / 60, { chalk: true }, wall);
  assert.equal(c.phase, "chalk");
  for (let t = 0; t < CLIMB.chalk.time + 0.1; t += 1 / 60) stepClimb(c, 1 / 60, {}, wall);
  assert.equal(c.phase, "on");
  assert.ok(c.chalk > 0.99);
});
test("climb: a hold out of reach is a dyno: crouch, spring at it, catch it near the top of the jump", () => {
  const R = S.routeById("rug-pull"), wall = wallOf(R);
  const top = R.holds.find((h) => h.dyno), under = R.holds.find((h) => h.launch);
  // set up under the first blank: both hands on the last hold below it
  let caught = 0, tries = 0;
  for (let k = 0; k < 12; k++) {
    const c = createClimber(wall, { u: under.u, y: under.y - CLIMB.rest.hand[1] - 0.9, rope: true, autoFeet: false, rand: seeded(11 + k) });
    c.limbs.lh = { h: under, u: under.u, y: under.y };
    c.limbs.rh = { h: under, u: under.u, y: under.y };
    c.pump = 0;
    const aim = { x: (top.u - c.hips.u) * 0.3, y: 1 };
    stepClimb(c, 1 / 60, { aim }, wall);
    if (!c.target?.dyno || c.target.h !== top) continue;
    tries++;
    const want = dynoIdeal(c.target.jump) * CLIMB.dyno.charge;
    for (let t = 0; t < want; t += 1 / 60) stepClimb(c, 1 / 60, { aim, held: true }, wall);
    let ev = [];
    for (let t = 0; t < 2 && c.phase !== "on" && c.phase !== "fall"; t += 1 / 60) ev = ev.concat(stepClimb(c, 1 / 60, { aim, held: false }, wall));
    if (c.phase === "on" && (c.limbs.lh?.h === top || c.limbs.rh?.h === top)) caught++;
    assert.ok(ev.includes("dyno"));
  }
  assert.ok(tries >= 6, `dyno targets ${tries}`);
  assert.ok(caught >= tries * 0.5 && caught <= tries, `caught ${caught}/${tries}`);
});
test("climb: on lead, the rope catches a fall 2× over the last bolt (+ slack) at a real impact force; free solo, the floor does", () => {
  const R = S.routeById("diamond-crack"), wall = wallOf(R);
  const c = createClimber(wall, { u: R.line(R.y0 + 20), y: R.y0 + 20, rope: true, rand: seeded(9) });
  c.rope.clip = { u: c.hips.u, y: c.hips.y - 1.5 };
  const over = c.hips.y - c.rope.clip.y;
  const from = c.hips.y;
  stepClimb(c, 1 / 60, { letGo: true }, wall);
  assert.equal(c.phase, "fall");
  let low = Infinity;
  for (let t = 0; t < 8 && c.phase !== "hang"; t += 1 / 240) stepClimb(c, 1 / 240, {}, wall), (low = Math.min(low, c.hips.y));
  assert.equal(c.phase, "hang");
  const fell = from - low;
  // (2 × over the bolt and the slack, and the rope's stretch: ~T/EA of the rope out)
  const stretch = (c.rope.peak / CLIMB.rope.EA) * c.rope.len0;
  assert.ok(fell > 2 * over + CLIMB.rope.slack - 0.3 && Math.abs(fell - (2 * over + CLIMB.rope.slack + stretch)) < 1, `fell ${fell.toFixed(2)} m for ${over} m over the bolt (stretch ${stretch.toFixed(2)})`);
  // the force: as the fall-factor formula says, and what real ropes hold a short lead fall with (2–6 kN)
  const f = impactForce(2 * over + CLIMB.rope.slack, c.rope.len0);
  assert.ok(c.rope.peak > f * 0.7 && c.rope.peak < f * 1.35, `${c.rope.peak.toFixed(0)} N vs ${f.toFixed(0)} N`);
  assert.ok(c.rope.peak > 1500 && c.rope.peak < 6500, `${c.rope.peak.toFixed(0)} N`);
  assert.ok(Math.abs(impactForce(4.8, 2.7) - 9200) < 900, "a UIAA test fall: ~9 kN");
  // climb back on from the hang
  stepClimb(c, 1 / 60, { press: true }, wall);
  assert.equal(c.phase, "on");
  // free solo: nothing catches you; you hit the base ledge at ~√(2gh)
  const s = createClimber(wall, { u: R.line(R.y0 + 9), y: R.y0 + 9, rope: false, rand: seeded(1) }), h = s.hips.y - 0.9 - R.y0;
  stepClimb(s, 1 / 60, { letGo: true }, wall);
  for (let t = 0; t < 6 && s.phase !== "off"; t += 1 / 240) stepClimb(s, 1 / 240, {}, wall);
  assert.equal(s.phase, "off");
  assert.ok(Math.abs(s.landV - Math.sqrt(2 * 9.81 * h)) < 0.6, `${s.landV.toFixed(1)} m/s from ${h.toFixed(1)} m`);
});
test("climb: lowering off from a hang puts you back on the ledge you started from", () => {
  const R = S.routeById("send-slab"), wall = wallOf(R);
  const c = createClimber(wall, { u: R.line(R.y0 + 10), y: R.y0 + 10, rope: true, rand: seeded(2) });
  c.rope.clip = { u: c.hips.u, y: c.hips.y - 0.5 };
  stepClimb(c, 1 / 60, { letGo: true }, wall);
  for (let t = 0; t < 6 && c.phase !== "hang"; t += 1 / 120) stepClimb(c, 1 / 120, {}, wall);
  stepClimb(c, 1 / 60, { letGo: true }, wall);
  for (let t = 0; t < 20 && c.phase !== "off"; t += 1 / 60) stepClimb(c, 1 / 60, {}, wall);
  assert.equal(c.phase, "off");
  assert.ok(Math.abs(c.hips.y - 0.9 - R.y0) < 0.05);
});

// --- BASE: freefall, the opening, the canopy ----------------------------------------------------------------------------
const fly = (J, secs, inp = {}) => {
  for (let t = 0; t < secs; t += 1 / 120) stepFreefall(J, 1 / 120, typeof inp === "function" ? inp(J, t) : inp);
  return J;
};
test("freefall: belly to earth ~55 m/s, a track trades fall for ~30 m/s across, a wingsuit glides 2:1 under 40 m/s", () => {
  assert.ok(Math.abs(terminal(SUITS.track.belly.CdA) - 55) < 1.5);
  const J = fly(createJumper({ x: 0, y: 1400, z: 0, heading: 0 }), 20);
  assert.ok(Math.abs(-J.v.y - terminal(SUITS.track.belly.CdA, J.p.y)) < 1, `${-J.v.y}`);
  assert.ok(Math.hypot(J.v.x, J.v.z) < 1, "belly: no drift");
  const T = fly(createJumper({ x: 0, y: 1400, z: 0, heading: 0 }), 20, { track: 1 });
  const th = Math.hypot(T.v.x, T.v.z), tv = -T.v.y;
  assert.ok(th > 25 && th < 38 && tv > 30 && tv < 45 && T.v.z > 0, `track: ${th.toFixed(1)} across, ${tv.toFixed(1)} down`);
  const W = fly(createJumper({ x: 0, y: 1400, z: 0, heading: 1, suit: "wingsuit" }), 25, { track: 1 });
  const wh = Math.hypot(W.v.x, W.v.z), wv = -W.v.y;
  assert.ok(wh / wv > 1.8 && wh <= JUMPER.vMaxH + 1e-9 && wv < 24, `wingsuit: ${wh.toFixed(1)} / ${wv.toFixed(1)}`);
  assert.ok(Math.abs(Math.atan2(W.v.x, W.v.z) - 1) < 0.05, "along its heading");
  // the first seconds off the exit: no airspeed, no track (it flies once the air builds)
  const E = fly(createJumper({ x: 0, y: 590, z: 0, heading: 0 }), 1, { track: 1 });
  assert.ok(Math.hypot(E.v.x, E.v.z) < 6, `${Math.hypot(E.v.x, E.v.z)}`);
  assert.ok(Math.abs(E.p.y - (590 + JUMPER.hop - 0.5 * 9.81)) < 0.5, "a second of nearly free fall");
});
test("freefall: the pull: pilot chute, bridle, inflation; an opening at terminal takes ~2.3 s and 70–100 m, a short delay far less", () => {
  const J = fly(createJumper({ x: 0, y: 2000, z: 0, heading: 0, rand: () => 0.5 }), 14);
  const y0 = J.p.y;
  let t = 0, ev = [];
  for (; J.phase !== "open" && t < 8; t += 1 / 120) ev = ev.concat(stepFreefall(J, 1 / 120, { pull: t === 0 }));
  assert.deepEqual(ev, ["pull", "lineStretch", "open"]);
  const lost = y0 - J.p.y;
  assert.ok(t > 1.6 && t < 3, `${t.toFixed(2)} s`);
  assert.ok(lost > 60 && lost < 110, `${lost.toFixed(0)} m`);
  assert.ok(-J.v.y < 20, `under ${(-J.v.y).toFixed(1)} m/s as it opens`);
  assert.ok(Math.abs(minOpenAlt(55) - lost) < 25, `minOpenAlt ${minOpenAlt(55).toFixed(0)} vs ${lost.toFixed(0)}`);
  assert.ok(minOpenAlt(15) < 45 && minOpenAlt(15) > 15);
  // stable and flat: on heading (±10°); tracking and turning hard: up to 55° off
  const on = createJumper({ x: 0, y: 900, z: 0, heading: 0, rand: () => 1 });
  fly(on, 6);
  stepFreefall(on, 1 / 60, { pull: true });
  assert.ok(Math.abs(on.offHeading) <= (PULL.off[0] * Math.PI) / 180 + 1e-9);
  const off = createJumper({ x: 0, y: 900, z: 0, heading: 0, rand: () => 1 });
  fly(off, 6, { track: 1 });
  stepFreefall(off, 1 / 60, { pull: true, turn: 1 });
  assert.ok(off.offHeading > (40 * Math.PI) / 180);
});
test("canopy: 11 m/s and 4.6 down in full flight, slower and flatter in brakes, a stall held too deep, a turn that dives", () => {
  const K = createCanopy({ x: 0, y: 300, z: 0, heading: 0, vx: 0, vy: -10, vz: 0 });
  for (let t = 0; t < 10; t += 1 / 60) stepCanopy(K, 1 / 60, {});
  assert.ok(Math.abs(K.V - 11) < 0.2 && Math.abs(K.W - 4.6) < 0.2);
  assert.ok(Math.abs(K.V / K.W - 2.4) < 0.1, "a 2.4 glide");
  for (let t = 0; t < 8; t += 1 / 60) stepCanopy(K, 1 / 60, { left: 0.5, right: 0.5 });
  assert.ok(Math.abs(K.V - steady(0.5).V) < 0.2 && K.W < 3.6);
  const h0 = K.heading;
  for (let t = 0; t < 2; t += 1 / 60) stepCanopy(K, 1 / 60, { left: 0, right: 1 });
  assert.ok(K.heading - h0 > 1.2, "a right toggle turns right");
  assert.ok(K.W > CANOPY.W[0] + 1, `a hard turn dives: ${K.W.toFixed(1)}`);
  let ev = [];
  for (let t = 0; t < 6; t += 1 / 60) ev = ev.concat(stepCanopy(K, 1 / 60, { left: 1, right: 1 }));
  assert.ok(ev.includes("stall") && K.stalled && K.W > 6.5);
  for (let t = 0; t < 4; t += 1 / 60) ev = ev.concat(stepCanopy(K, 1 / 60, {}));
  assert.ok(ev.includes("recover") && !K.stalled);
});
test("canopy: a flare at 2 m lands you standing; none lands you hard, and one from 25 m is spent before the ground", () => {
  const land = (flareAt) => {
    const K = createCanopy({ x: 0, y: 120, z: 0, heading: 0, vy: -5 });
    for (let t = 0; t < 30 && K.p.y > 0; t += 1 / 120) stepCanopy(K, 1 / 120, K.p.y < flareAt ? { left: 1, right: 1 } : {});
    return touchdown(K);
  };
  const good = land(2);
  assert.ok(good.verdict === "stand" && good.sink < 2.2, JSON.stringify(good));
  const none = land(-1);
  assert.ok(none.verdict === "hard" && none.sink > 4.4, JSON.stringify(none));
  const high = land(25);
  assert.ok(high.sink > good.sink + 1.5 && high.verdict !== "stand", JSON.stringify(high));
});
/** A canopy pilot: steer for the landing zone (high over it, a leg away and back), straight in, flare at `flare` m. */
function pilot(K, agl, flare = 2) {
  const dist = Math.hypot(S.lz.x - K.p.x, S.lz.z - K.p.z), high = dist < agl * 2.1 - 25;
  const want = Math.atan2(S.lz.x - K.p.x, S.lz.z - K.p.z) + (high && agl > 40 ? Math.PI * 0.6 : 0);
  let d = want - K.heading;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const brake = agl < flare ? 1 : 0, turn = agl < 15 ? 0 : Math.max(-1, Math.min(1, d * 2));
  return { left: Math.max(brake, -turn * 0.6), right: Math.max(brake, turn * 0.6) };
}
test("BASE: off the Send Spire's prow, track away, pull at 200 m and land in the landing zone on the field", () => {
  const ex = S.exit;
  const J = createJumper({ x: ex.tip.x, y: S.top + 1.6, z: ex.tip.z, heading: ex.yaw, run: true, rand: () => 0.5 });
  let minWall = Infinity;
  const ground = (x, z) => Math.max(M.heightAt(x, z), S.heightAt(x, z));
  for (let t = 0; t < 40 && J.phase !== "open"; t += 1 / 120) {
    const agl = J.p.y - ground(J.p.x, J.p.z);
    stepFreefall(J, 1 / 120, { track: t > 1.5 ? 1 : 0, pull: J.phase === "freefall" && agl < 200 });
    const f = S.toFace(J.p.x, J.p.z, J.p.y);
    if (J.p.y < S.top - 2) minWall = Math.min(minWall, f.w);
    assert.ok(J.p.y > ground(J.p.x, J.p.z), "never into the ground in freefall");
  }
  assert.ok(minWall > 3, `cleared the wall by ${minWall.toFixed(1)} m`);
  assert.equal(J.phase, "open");
  const K = createCanopy({ x: J.p.x, y: J.p.y, z: J.p.z, heading: J.heading, vx: J.v.x, vy: J.v.y, vz: J.v.z });
  for (let t = 0; t < 240; t += 1 / 60) {
    const agl = K.p.y - ground(K.p.x, K.p.z);
    if (agl <= 0) break;
    stepCanopy(K, 1 / 60, pilot(K, agl));
  }
  const td = touchdown(K);
  assert.ok(td.safe, JSON.stringify(td));
  assert.ok(Math.hypot(K.p.x - S.lz.x, K.p.z - S.lz.z) < S.lz.r * 1.6, `landed ${Math.hypot(K.p.x - S.lz.x, K.p.z - S.lz.z).toFixed(0)} m from the target`);
});

// --- a fall from space ------------------------------------------------------------------------------------------------
test("re-entry: out of space you fall at 72 m/s (under the server's 80), braked to the float near the ground; the fire grows with speed and height", () => {
  assert.equal(reentrySpeed(800, 5.5), REENTRY.speed);
  assert.equal(reentrySpeed(40, 5.5), 5.5);
  assert.ok(REENTRY.speed < 80);
  // falling at the cap, the flame's 42 m/s² brake keeps under the cap all the way down
  let y = 1200, v = 0;
  for (let t = 0; t < 60 && y > 0; t += 1 / 60) {
    const cap = reentrySpeed(y, 5.5);
    v = v > cap ? Math.max(cap, v - 42 / 60) : Math.min(cap, v + 26 * 1.55 / 60);
    assert.ok(v <= cap + 42 / 60 + 1e-9);
    y -= v / 60;
  }
  assert.ok(v <= 5.5 + 1e-9, `touched down at ${v}`);
  assert.equal(heatOf(20, 900), 0);
  assert.ok(heatOf(72, 900) > 0.95 && heatOf(72, 100) < 0.5 && heatOf(50, 600) > 0.3 && heatOf(50, 600) < 0.8);
});

// --- the server: the board of the lowest safe pulls, read from kept moves ------------------------------------------------
test("server: the world knows the spire's codes (80–85, after the fight's)", () => {
  assert.deepEqual(Object.values(PEAK_ANIM).map((a) => ANIMS[a]), ["climb", "climbAir", "freefall", "track", "canopy", "baseCrash"]);
  assert.equal(ANIMS[PEAK_ANIM.climb - 1], "down");
  assert.equal(ANIMS[PEAK_ANIM.crash + 1], "surf", "surfing's codes (86–92, surf.test.mjs) come next");
});
/** A jump off the exit at 15 moves a second (the world's rate): pull at `pullAt` m over the ground, flare at 2 m. */
function jumpMoves({ pullAt = 180, flare = 2, crashAt = null, from = null } = {}) {
  const ground = (x, z) => Math.max(M.heightAt(x, z), S.heightAt(x, z));
  const ex = S.exit, out = [];
  const J = createJumper({ x: ex.tip.x, y: S.top + 0.05, z: ex.tip.z, heading: ex.yaw, run: true, rand: () => 0.5 });
  let t = 0, K = null, code = PEAK_ANIM.freefall;
  out.push({ p: from ?? [ex.stand.x, S.top, ex.stand.z], a: 0, t: 0 });
  for (let step = 0; step < 15 * 200; step++) {
    for (let i = 0; i < 8; i++) {
      t += 1 / 120;
      if (!K) {
        const agl = J.p.y - ground(J.p.x, J.p.z), over = J.p.y - Math.max(0, M.heightAt(J.p.x, J.p.z));
        const ev = stepFreefall(J, 1 / 120, { track: t > 1.5 ? 1 : 0, pull: J.phase === "freefall" && over < pullAt });
        if (ev.includes("pull")) code = PEAK_ANIM.canopy;
        if (J.phase === "open") K = createCanopy({ x: J.p.x, y: J.p.y, z: J.p.z, heading: J.heading, vx: J.v.x, vy: J.v.y, vz: J.v.z });
        if (agl <= 0) return out.concat({ p: [J.p.x, ground(J.p.x, J.p.z), J.p.z], a: PEAK_ANIM.crash, t: t * 1000 });
      } else {
        const agl = K.p.y - ground(K.p.x, K.p.z);
        if (agl <= 0) {
          const td = touchdown(K);
          return out.concat({ p: [K.p.x, ground(K.p.x, K.p.z), K.p.z], a: td.safe ? 0 : PEAK_ANIM.crash, t: t * 1000, td });
        }
        stepCanopy(K, 1 / 120, pilot(K, agl, flare));
      }
    }
    const P = K ? K.p : J.p;
    out.push({ p: [P.x, P.y, P.z], a: crashAt != null && out.length === crashAt ? PEAK_ANIM.crash : code === PEAK_ANIM.freefall && J.track > 0.3 ? PEAK_ANIM.track : code, t: t * 1000 });
  }
  return out;
}
function replay(peak, pl, moves, t0 = 1_000_000) {
  let was = null;
  peak.moved(pl, null, moves[0].p, t0 + moves[0].t, t0 - 66, moves[0].a, 0, false); // (stood there)
  for (let i = 1; i < moves.length; i++) {
    peak.moved(pl, moves[i - 1].p, moves[i].p, t0 + moves[i].t, t0 + moves[i - 1].t, moves[i].a, 0, false);
    if (process.env.PK_DEBUG && JSON.stringify(pl.baseJump) !== was) console.log(i, moves[i].a, moves[i].p.map((v) => v.toFixed(1)).join(","), (was = JSON.stringify(pl.baseJump)));
  }
}
test("server: a jump off the exit, pulled at 180 m and landed standing, goes on the board; a guest's, a crash, a pull from elsewhere or too low don't", () => {
  const st = store(() => 1_000_000);
  try {
    const peak = createPeak({ db: st.db, sky: SKY, clock: () => 1_000_000 });
    const good = jumpMoves({ pullAt: 180 });
    assert.equal(good[good.length - 1].a, 0, "landed on foot");
    replay(peak, { account: 7 }, good);
    let b = peak.board();
    assert.equal(b.all.length, 1);
    assert.ok(Math.abs(b.all[0].pull - 180) < 12, `pull ${b.all[0].pull}`);
    assert.ok(b.all[0].delay_ms > 4000 && b.all[0].delay_ms < 16000, `${b.all[0].delay_ms} ms`);
    assert.deepEqual(peak.mine(7), { pull: b.all[0].pull, jumps: 1, rank: 1 });
    // a lower one for someone else ranks first
    replay(peak, { account: 8 }, jumpMoves({ pullAt: 120 }));
    b = peak.board();
    assert.deepEqual(b.all.map((r) => r.account), [8, 7]);
    // not counted: a guest, a crash on the way down, freefall from somewhere other than the exit, a pull too low to open
    replay(peak, { guest: true }, jumpMoves({ pullAt: 100 }));
    replay(peak, { account: 9 }, jumpMoves({ pullAt: 150, crashAt: 40 }));
    replay(peak, { account: 10 }, jumpMoves({ pullAt: 150, from: [S.lz.x, 300, S.lz.z] }));
    const low = jumpMoves({ pullAt: 25 });
    replay(peak, { account: 11 }, low);
    assert.deepEqual(peak.board().all.map((r) => r.account), [8, 7]);
    assert.equal(peak.mine(11).jumps, 0);
    assert.ok(minOpenAlt(55) > 25 / JUMP.slack);
  } finally {
    st.close();
  }
});

test("re-entry's shaders can't make a NaN: no pow of a negative, no normalize() of a zero, smoothstep's edges in order, alpha kept to 0..1", () => {
  // 2026-12-01 (the owner: "no black screens falling from space in a fire ball"): the sheath took
  // pow(1.0 - abs(dot(vN, vV)), 1.6) on interpolated vectors; under MSAA an edge sample reads |dot| a hair over 1, pow of
  // a negative is NaN, and bloom spread it over the whole screen (every frame of a fall black at high and ultra:
  // game/tools/reentry-steps.js found 82). The Holo Moon had the same (holomoon.test.mjs).
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js", "meta", "peak", "reentry.js"), "utf8");
  const pows = [...src.matchAll(/pow\(([^,]+),/g)].map((m) => m[1].trim());
  assert.equal(pows.length, [...src.matchAll(/\bpow\s*\(/g)].length, "every pow in the shaders was looked at (there may be none)");
  for (const b of pows) assert.ok(/^(clamp|max|fract|abs)\(/.test(b), `pow(${b}, …) can go negative: clamp it`);
  assert.doesNotMatch(src, /normalize\(-?w\.xyz\)/, "a vertex at the eye normalizes to NaN");
  for (const m of src.matchAll(/smoothstep\(([-\d.]+),\s*([-\d.]+),/g)) assert.ok(Number(m[1]) < Number(m[2]), `smoothstep(${m[1]}, ${m[2]}, …): edge0 must be under edge1`);
  assert.match(src, /gl_FragColor = vec4\(clamp\(.*clamp\(a, 0\.0, 1\.0\)\)/);
  // one light, made once and always in the scene (a light added or hidden mid-fall recompiles every lit material)
  assert.equal([...src.matchAll(/new THREE\.PointLight/g)].length, 1);
  assert.doesNotMatch(src, /light\.visible\s*=/);
});
