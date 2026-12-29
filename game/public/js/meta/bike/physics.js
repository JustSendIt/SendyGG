// A mountain bike's physics (UNIVERSE.md §4 "Sendy's Shredlands"): pure maths, no three.js, so the tests ride it in
// Node.
//
// A rider and a full-suspension bike on the dirt: the pedals push it along (a rider's power, more standing up and
// sprinting, nothing past the speed the cranks spin out at), the slope carries it, the tyres roll on packed dirt, drag
// in grass and rattle through rock, and the air pushes back at speed. It steers as a bike does: slowly, the bars turn
// it; quicker, you lean it into the turn, as far as the tyres grip, and a berm's banking holds you round a turn far
// faster than the flat would. The suspension soaks up the ground under it (its pitch and roll follow the slope) and
// keeps its wheels on it: down a slope that steepens, over a roll in the trail, it stays planted (B.stick). Off a real
// lip or a crest at speed it flies; Space hops it (a bunny hop). In the air the turning is all yours (air.js): A/D
// spin it, W flips it back and S forward (held on from the ground, only a little of the nose), Z/X roll it, C grabs;
// nothing turns by itself. Come down square and you ride on (sketchy a little off, slower; sideways it swings straight
// and slides on, slower still); on its nose, its back or its side, or too hard, and you're off it. Trees and walls
// stop it (a glancing blow slides it on round).
//
//   const h = createBike({ x, y, z, yaw, spec });   (spec: another machine's numbers, BIKE's shape: moto/physics.js MOTO)
//   const events = stepBike(h, dt, { thr, steer, sprint, hop, roll, grab, rocket }, env);   rocket: nitro's lit
//   env: { heightAt(x, z), surfaceAt(x, z) ("trail" | "grass" | "rough", a spec's others), blocked(x, z) (what's there, or false) }

import { FREE, airLanding, airReset, airScore, airTurn } from "../air.js";
import { clamp, wrapAngle as wrap } from "../../helpers.js";

export const BIKE = {
  mass: 95, // kg: a rider and a full-suspension bike
  power: [520, 1100], // W into the pedals: riding, and a sprint (Shift)
  spinOut: 13.5, // m/s: past this the cranks spin out and you coast
  push: 440, // N the rear tyre takes from the pedals at most (a crawl up a slope)
  crr: { trail: 0.012, grass: 0.035, rough: 0.055 }, // rolling: packed dirt, grass, a rock garden
  aero: 0.36, // N per (m/s)² of air
  brake: 0.85, // × its weight at most, both brakes
  back: [60, 1.2], // N and m/s: walking it backwards (S at a standstill)
  wheelbase: 1.22,
  bars: 0.6, // rad: the bars at full lock, at a crawl
  barsFade: 5, // m/s by which the lean does the steering instead (the bars' turn halves)
  lean: [0.95, 5], // rad at most into a turn, and how fast you lean in and out (1/s)
  grip: [1.05, 0.75], // the tyres' grip sideways (× the weight on them): dirt, grass
  latK: 900, // N per m/s sideways while they grip
  hop: 3.4, // m/s up off the ground (a bunny hop)
  g: 9.81,
  vMax: 30, // m/s across at most
  rocket: 700, // N from the small rocket behind the saddle while nitro burns (~¾ g more; MOTO has its own)
  airDrag: 0.36,
  free: { ...FREE, spin: 6.2, flip: 5.4, roll: 6 }, // how fast it turns in the air (air.js: A/D spin, W/S flip, Z/X roll)
  stick: 1.3, // × g: how hard, on top of gravity, the suspension draws it back onto ground that falls away from under it
  pitchK: [11, 0.85], // the suspension: pitch and roll follow the ground at this rate (rad/s) and damping ratio
  lift: 0.25, // m over the ground the bike must be before it's in the air (the suspension soaks up less)
  front: 0.61,
  rear: -0.61,
  half: 0.3, // where it feels the ground: the wheels, either side
  land: { hard: 15 }, // m/s into the ground a landing takes (how it's lined up decides the rest: air.js FREE.land)
};
const TAU = Math.PI * 2;

/** A bike at rest on the ground at (x, y, z), facing yaw (spec: its numbers, if it isn't a mountain bike). */
export function createBike({ x = 0, y = 0, z = 0, yaw = 0, spec = null } = {}) {
  const h = { x, y, z, vx: 0, vy: 0, vz: 0, yaw, r: 0, lean: 0, pitch: 0, roll: 0, pv: 0, rv: 0, bank: 0, bv: 0, air: false, airT: 0, spin: 0, flip: 0, twist: 0, spinV: 0, flipV: 0, twistV: 0, grab: 0, grabbing: false, clear: 0, rider: true, crashed: false, hopCool: 0, gy: y, crank: 0, pedal: 0, brake: 0, bars: 0, wheelie: 0 };
  if (spec) h.B = spec;
  return h;
}
const specOf = (h) => h.B ?? BIKE;
/** The tyres' grip sideways (× the weight on them) on a surface. */
const gripOn = (B, surf) => B.gripOn?.[surf] ?? (surf === "grass" ? B.grip[1] : B.grip[0]);
/** Its speed ahead and sideways (m/s). */
export function bikeSpeeds(h) {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
  return { u: h.vx * fx + h.vz * fz, w: h.vx * -fz + h.vz * fx };
}
/** The ground's slope under a bike facing yaw: its pitch (nose up +) and roll (left side up +). */
function groundTilt(env, x, z, yaw, B = BIKE) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), lx = fz, lz = -fx;
  const hF = env.heightAt(x + fx * B.front, z + fz * B.front), hR = env.heightAt(x + fx * B.rear, z + fz * B.rear);
  const hL = env.heightAt(x + lx * B.half, z + lz * B.half), hRt = env.heightAt(x - lx * B.half, z - lz * B.half);
  return { pitch: Math.atan2(hF - hR, B.front - B.rear), roll: Math.atan2(hL - hRt, 2 * B.half) };
}
/** Seconds until a bike in the air comes down on the ground under it. */
export function bikeAirLeft(h, env) {
  const d = h.y - env.heightAt(h.x, h.z);
  const g = specOf(h).g;
  return d <= 0 ? 0 : (h.vy + Math.sqrt(h.vy * h.vy + 2 * g * d)) / g;
}
/** A landing's points and name (air.js airScore: what it really turned, the grab, the air and the height). */
export const bikeScore = airScore;
/** One frame (any dt: it steps itself at 120 Hz). Returns what happened. */
export function stepBike(h, dt, input, env) {
  const out = [];
  const n = Math.max(1, Math.ceil(dt * 120)), sub = dt / n;
  const inp = { ...input };
  for (let i = 0; i < n; i++) {
    step(h, sub, inp, env, out);
    inp.hop = false;
  }
  return out;
}

function step(h, dt, inp, env, out) {
  const B = specOf(h);
  const on = h.rider && !h.crashed;
  const thr = on ? clamp(inp.thr ?? 0, -1, 1) : 0, steer = on ? clamp(inp.steer ?? 0, -1, 1) : 0;
  const rocket = on && Boolean(inp.rocket) && B.rocket > 0; // (nitro: a motorbike's rocket lit)
  h.hopCool = Math.max(0, h.hopCool - dt);
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;

  // --- in the air ----------------------------------------------------------------------------------------------------
  if (h.air) {
    h.airT += dt;
    const sp = Math.hypot(h.vx, h.vy, h.vz) || 1, ad = (B.airDrag * sp) / B.mass;
    h.vx -= h.vx * ad * dt;
    h.vz -= h.vz * ad * dt;
    h.vy -= (B.g + h.vy * ad) * dt;
    if (rocket) {
      // the rocket pushes the way the bike points (a flip turns it round with it)
      const a = (B.rocket / B.mass) * dt, e = h.pitch + h.flip, ce = Math.cos(e);
      h.vx += fx * ce * a;
      h.vz += fz * ce * a;
      h.vy += Math.sin(e) * a;
    }
    cap(h, B);
    // turning in the air is all yours (air.js): A/D spin it, W/S flip it (W back, S forward; the throttle still held on
    // from the ground only eases the nose), Z/X roll it, C grabs. Let go and it stops where it is: nothing turns by itself
    const R = B.free ?? FREE;
    h.yaw = wrap(h.yaw + airTurn(h, dt, on ? { spin: -steer, flip: thr, roll: inp.roll, grab: inp.grab } : {}, R));
    // (its own line under that: the nose follows the flight down, and it's upright side to side)
    const path = Math.atan2(h.vy, Math.hypot(h.vx, h.vz));
    h.pv += ((0.75 * path - h.pitch) * 6 - h.pv * 4) * dt;
    h.pitch += h.pv * dt;
    h.rv += (-h.roll * 4 - h.rv * 3) * dt;
    h.roll += h.rv * dt;
    h.bv += (-h.bank * 4 - h.bv * 3) * dt;
    h.bank += h.bv * dt;
    h.y += h.vy * dt;
    across(h, dt, env, out);
    const g = env.heightAt(h.x, h.z);
    h.clear = Math.max(h.clear, h.y - g);
    if (h.y <= g && h.vy <= 0) land(h, g, env, out, B);
    return;
  }

  // --- on the ground -------------------------------------------------------------------------------------------------
  let u = h.vx * fx + h.vz * fz, w = h.vx * rx + h.vz * rz;
  const surf = env.surfaceAt?.(h.x, h.z) ?? "trail", grip = gripOn(B, surf);
  const tilt = groundTilt(env, h.x, h.z, h.yaw, B), cosT = Math.cos(tilt.pitch);
  const weight = B.mass * B.g * cosT;
  const gu = -B.g * Math.sin(tilt.pitch), gw = B.g * Math.sin(tilt.roll);
  // the pedals (power over speed, the tyre's push at most, nothing past spin-out; an engine's the same past its redline),
  // the brakes, walking it back (an engine, shut, brakes it a little)
  let F = 0;
  h.pedal = 0;
  h.brake = 0;
  if (thr > 0 && u < B.spinOut) {
    const P = B.power[inp.sprint ? 1 : 0] * thr;
    F = Math.min(P / Math.max(Math.abs(u), 1.5), B.push) * clamp((B.spinOut - u) / 2, 0, 1);
    h.pedal = thr;
  } else if (thr < 0) {
    if (u > 0.3) (F = -B.brake * weight * -thr), (h.brake = -thr);
    else F = -B.back[0] * -thr * Math.max(0, 1 + u / B.back[1]);
  }
  if (rocket) F += B.rocket; // (a push on the frame, not through the tyre: past the redline too, up to vMax)
  const crr = B.crr[surf] ?? B.crr.trail;
  const drag = crr * weight * Math.sign(u) * Math.min(1, Math.abs(u) / 0.4) + B.aero * u * Math.abs(u) + (thr === 0 && B.engineBrake ? B.engineBrake * Math.sign(u) * Math.min(1, Math.abs(u) / 2) : 0);
  let du = ((F - drag) / B.mass + gu) * dt;
  if (thr === 0 && !rocket && Math.abs(u) < 0.25 && Math.abs(gu) < 0.015 * B.g) du = -u; // (stood still on the flat, it stays; on any slope it rolls)
  // sideways: the tyres grip up to a point, then it slides; the slope (a berm's banking) pulls across it too
  const gripMax = grip * weight;
  const side = clamp(-B.latK * w, -gripMax, gripMax);
  const dw = (side / B.mass + gw) * dt;
  h.vx += fx * du + rx * dw;
  h.vz += fz * du + rz * dw;
  cap(h, B);
  u = h.vx * fx + h.vz * fz;
  // steering: the bars turn it at a crawl; at speed you lean it (the turn the lean holds), only as hard as the tyres
  // grip, and a berm banked into the turn adds what its slope pulls you round with
  const au = Math.abs(u);
  const bars = (steer * B.bars) / (1 + au / B.barsFade);
  h.bars += (bars - h.bars) * Math.min(1, dt * 10);
  const leanWant = steer * B.lean[0] * Math.min(1, au / 5);
  h.lean += (leanWant - h.lean) * Math.min(1, dt * B.lean[1]);
  const turnBars = (u * Math.tan(h.bars)) / B.wheelbase, turnLean = (B.g * Math.tan(h.lean)) / Math.max(au, 1.5);
  const k = Math.min(1, au / 6);
  const bank = Math.sign(steer) * Math.sin(tilt.roll); // (> 0: the ground banks into the way you're turning: its outside up)
  const rMax = (grip * B.g * cosT + B.g * Math.max(0, bank) * 1.6) / Math.max(au, 1);
  const want = clamp(-(turnBars * (1 - k) + turnLean * k * Math.sign(u || 1)), -rMax, rMax);
  h.r += (want - h.r) * Math.min(1, dt * 12);
  h.yaw = wrap(h.yaw + h.r * dt);
  h.crank = (h.crank + (h.pedal > 0 ? Math.max(au, 3) : 0) * dt * 2.2) % TAU;

  // a bunny hop: up off the ground
  if (inp.hop && on && h.hopCool <= 0) {
    h.vy = B.hop + Math.min(1.2, au * 0.05);
    h.hopCool = 0.5;
    h.y += 0.02;
    return takeOff(h, out, "hop", Math.abs(thr) > 0.15);
  }
  across(h, dt, env, out);
  if (h.crashed) return;
  // up and down: it keeps its own climb and gravity takes it; the ground pushes it up from under; over a lip or a crest
  // at speed the ground falls away faster than it can follow, and it flies
  // (where the ground has steps, a curb or a deck's edge, B.curbs: it climbs no faster than its pitch over them lets it,
  // so a step bumps it up, not off into the sky; on a smooth ramp that's the same as the ground's own rise)
  const g = env.heightAt(h.x, h.z);
  let rate = clamp((g - (h.gy ?? g)) / dt, -30, 30);
  if (B.curbs) rate = Math.min(rate, Math.max(0, u * Math.tan(tilt.pitch)) + 1);
  h.gy = g;
  h.vy -= B.g * dt;
  h.y += h.vy * dt;
  // planted: its wheels stay on the ground down a slope that steepens, over a roll in the trail, over the ground's own
  // unevenness (the suspension reaches down after it). Off a real lip, or a crest at speed, the ground is gone faster
  // than that and it flies
  if (h.y <= g) (h.y = g), (h.vy = rate), (h.pull = 0);
  else {
    // off it by less than the suspension reaches (B.lift): still on its wheels, and drawn back down onto the ground as
    // hard as its springs and its weight allow (B.stick g on top of gravity); further off than that, it's flying
    // (with what it was rising at: the pull is the ground's, not the jump's)
    const gap = h.y - g;
    if (gap > B.lift) return (h.vy += h.pull ?? 0), (h.pull = 0), takeOff(h, out, "lip", Math.abs(thr) > 0.15);
    const vy = Math.max(rate - gap / 0.05, h.vy - B.stick * B.g * dt);
    h.pull = (h.pull ?? 0) + h.vy - vy;
    h.vy = vy;
  }
  // the suspension: pitch and roll follow the ground (and you lean the bike into a turn); an engine pinned (Shift) from
  // low down lifts its front wheel (a wheelie: it settles back as the speed comes up)
  const [pk, pz] = B.pitchK;
  const wheelieWant = B.wheelie && on && inp.sprint && thr > 0.5 && u > 0.5 && u < B.wheelie[1] ? B.wheelie[0] : 0;
  h.wheelie += (wheelieWant - h.wheelie) * Math.min(1, dt * (wheelieWant ? 2.2 : 4));
  h.pv += (pk * pk * (tilt.pitch + h.wheelie - h.pitch) - 2 * pz * pk * h.pv) * dt;
  h.pitch += h.pv * dt;
  h.rv += (pk * pk * (tilt.roll - h.lean - h.roll) - 2 * pz * pk * h.rv) * dt;
  h.roll += h.rv * dt;
  // (roll is what a landing is judged by, as the trails were built with. What you see is its bank: over to the inside of a
  // turn, a right one with its left side up, and as far from upright on a berm as on the flat)
  h.bv += (pk * pk * (tilt.roll * (1 - Math.min(1, Math.abs(h.lean) / 0.6)) + h.lean - h.bank) - 2 * pz * pk * h.bv) * dt;
  h.bank += h.bv * dt;
}

export function cap(h, B = BIKE) {
  const s = Math.hypot(h.vx, h.vz);
  if (s > B.vMax) (h.vx *= B.vMax / s), (h.vz *= B.vMax / s);
}
export function takeOff(h, out, why, gasHeld = false) {
  h.air = true;
  h.airT = 0;
  h.clear = 0;
  airReset(h, gasHeld);
  out.push({ type: "air", why, vy: h.vy });
}
const GLANCE = [0.3, -0.3, 0.6, -0.6, 0.95, -0.95]; // rad off its line it may slide round something it hit
// across: a glancing blow slides it on round; head on it stops (fast, you're thrown off)
export function across(h, dt, env, out) {
  const nx = h.x + h.vx * dt, nz = h.z + h.vz * dt;
  const hit = env.blocked?.(nx, nz);
  if (!hit) return void ((h.x = nx), (h.z = nz));
  const sp = Math.hypot(h.vx, h.vz);
  if (sp > 0.5)
    for (const a of GLANCE) {
      const c = Math.cos(a), sn = Math.sin(a), vx = h.vx * c + h.vz * sn, vz = h.vz * c - h.vx * sn;
      if (env.blocked(h.x + vx * dt * 3, h.z + vz * dt * 3)) continue;
      h.vx = vx * 0.9 * c;
      h.vz = vz * 0.9 * c;
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      h.yaw = wrap(h.yaw - a * 0.5);
      out.push({ type: "bump", what: hit, hit: sp * Math.abs(sn), glance: true });
      return;
    }
  h.vx *= -0.15;
  h.vz *= -0.15;
  h.r = 0;
  out.push({ type: "bump", what: hit, hit: sp });
  if (sp > 8 && h.rider) (h.crashed = true), out.push({ type: "crash", why: typeof hit === "string" ? hit : "tree", hit: sp, x: h.x, z: h.z });
}
// down on the ground (air.js airLanding): square keeps the speed, a little off slows it; sideways (a spin short of
// whole) it swings back into line with where it's going and scrubs speed (the further off, the more): sketchy, not
// clean, but you ride on. Only on its nose or its back (a flip short of whole), on its side (a roll short of whole) or
// flat past the hard limit throws you off
function land(h, g, env, out, B = BIKE) {
  const R = B.free ?? FREE;
  h.y = g;
  h.gy = g;
  const tilt = groundTilt(env, h.x, h.z, h.yaw, B);
  // how it's lined up: its nose (with what it has flipped) and its side (with what it has rolled) against the ground's
  const nose = Math.abs(wrap(h.pitch + h.flip - tilt.pitch)), side = Math.abs(wrap(h.roll + h.twist - tilt.roll));
  // how hard it comes down into the ground (the slope takes what's along it)
  const nx = -Math.sin(tilt.pitch) * Math.sin(h.yaw), nz = -Math.sin(tilt.pitch) * Math.cos(h.yaw), ny = Math.cos(tilt.pitch);
  const into = -(h.vx * nx + h.vy * ny + h.vz * nz);
  const res = airLanding(h, nose, side, R);
  h.air = false;
  const air = h.airT, height = h.clear;
  const why = !h.rider ? "flat" : res.why ?? (into > B.land.hard ? "flat" : null);
  // keep the speed along the ground, lose what's into it
  const vn = h.vx * nx + h.vy * ny + h.vz * nz;
  if (vn < 0) (h.vx -= vn * nx), (h.vz -= vn * nz);
  h.vy = 0;
  h.yaw = wrap(h.yaw);
  airReset(h);
  if (why) {
    h.crashed = h.rider;
    h.vx *= 0.3;
    h.vz *= 0.3;
    Object.assign(h, { pitch: tilt.pitch, roll: tilt.roll, pv: 0, rv: 0, bank: tilt.roll, bv: 0 });
    out.push({ type: h.rider ? "crash" : "land", why, hit: into, x: h.x, z: h.z });
    return;
  }
  if (res.sideways && Math.hypot(h.vx, h.vz) > 0.5) (h.yaw = wrap(Math.atan2(h.vx, h.vz))), (h.r = 0); // (swung into line with where it's going)
  if (side > R.land.clean[1]) Object.assign(h, { roll: tilt.roll, rv: 0, lean: 0, bank: tilt.roll, bv: 0 }); // (and upright on the ground)
  const off = Math.min(1, Math.max(res.spinOff, side * 0.6) / (Math.PI / 2));
  const keep = res.clean ? 1 : res.sideways ? Math.max(0.35, 0.8 - 0.45 * off) : 0.75; // (a slide scrubs speed off)
  h.vx *= keep;
  h.vz *= keep;
  h.vy = (env.heightAt(h.x + h.vx * 0.02, h.z + h.vz * 0.02) - g) / 0.02; // (on down the slope it's on: no bounce off it)
  h.pitch = tilt.pitch + (h.pitch - tilt.pitch) * 0.3;
  h.pv = 0;
  const { spins, flips, flipDir, rolls, grab } = res;
  const sc = airScore({ spins, flips, flipDir, rolls, grab, air, height, clean: res.clean });
  out.push({ type: "land", clean: res.clean, sketchy: !res.clean, air, height, spins, flips, flipDir, rolls, grab, ...sc, x: h.x, z: h.z });
}
