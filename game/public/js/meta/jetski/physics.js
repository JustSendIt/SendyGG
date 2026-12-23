// A sit-down jet ski's physics (UNIVERSE.md §4 "The sea"): pure maths, no three.js, so the tests run it in Node.
//
// A real one is a planing hull pushed by a water jet. The pump's thrust falls off as the hull's speed nears the jet's,
// and the hull drags through its own bow wave until it climbs onto the plane and the drag drops away. The nozzle
// steers, so with no thrust there's almost no steering; a little off-throttle steering comes on at speed. The keel grips
// sideways, but less at speed, so a hard turn slides out. The hull banks into the turn. It floats on a spring
// (buoyancy) that follows the waves under its bow, stern and sides, and stays on the water over them: only a real crest
// at speed (JET.stick), a ramp or a hop gets it into the air. The reverse bucket brakes it, then backs it up. In the air
// the turning is all yours (air.js): A/D spin it, W flips it back and S forward, Z/X roll it, C grabs; nothing turns by
// itself. The landing decides the ride: flat keeps the speed, a little off slows it, sideways it swings straight
// (sketchy), on its nose, its back or its side you're thrown off (the lanyard stops the engine).
//
//   const h = createHull({ x, z, yaw });
//   const events = stepHull(h, dt, { thr, steer, sport, hop, roll, grab, rocket }, env);   rocket: nitro's boosters lit
//   env: { surfaceAt(x, z), blocked(x, z), ramps: [makeRamp(...)], buoys: [{ x, z, r }] }
//   events: { type: "air" | "land" | "crash" | "splash" | "bump" | "shore" | "ramp", ... }

import { FREE, airLanding, airReset, airScore, airTurn } from "../air.js";
import { clamp, wrapAngle as wrap } from "../../helpers.js";

export const JET = {
  mass: 420, // kg: a three-seater with its rider
  thrust: 7000, // N from the pump flat out, at rest
  vJet: 40, // m/s the jet leaves the nozzle: the thrust falls to nothing as the hull nears it
  normal: 0.55, // how far the throttle opens without Shift (about 25 m/s flat out); Shift opens it all (about 29)
  spool: 0.35, // s for the engine to wind up or down
  drag: [10, 1.9], // the hull through the water: N per m/s, and N per (m/s)²
  hump: [900, 4.5, 2.2], // the bow wave before it planes: N at its worst, at what speed, over how wide a band (m/s)
  lat: [1050, 820], // the keel's grip sideways: N per m/s, and N per (m/s)²
  slide: 0.24, // how much of that grip is gone flat out: a hard turn at speed slides out
  nozzle: 0.66, // rad the nozzle turns at full lock
  bars: [6, 9], // 1/s: the bars swing toward the rider's input this fast (into a turn, back to centre); slower at speed
  settle: 2.2, // 1/s: bars centred at speed, a turn settles out (it tracks straight)
  lever: 1.3, // m from the pump to the hull's middle
  iz: 340, // kg m² about the vertical
  yawDamp: 180, // the hull resisting a turn (more at speed)
  align: 140, // a sliding hull swings its nose round into the slide
  maxYaw: 3, // rad/s at most
  ots: 0.32, // off-throttle steering: this much of the pump when you steer at speed with the throttle shut
  brake: 2600, // N: the reverse bucket while still going forwards (S)
  reverse: 900, // N backwards once it's slow
  vRev: 4, // m/s flat out in reverse
  g: 9.81,
  airDrag: 0.55, // N per (m/s)² through the air
  float: [1.2, 0.6], // the hull on the water: its bob (Hz) and damping ratio
  plane: 0.07, // m it rides higher once on the plane
  keel: 0.26, // m from the waterline to the keel: what sits on a ramp
  hop: 2.6, // m/s up for a weight-shift hop (and a little more with speed)
  bank: 0.55, // how far it leans into a turn (of the full lean the turn asks for)
  maxBank: 0.6, // rad
  pitchK: [7, 0.7], // pitch and roll follow the water at this rate (rad/s) and damping ratio
  free: { ...FREE, spin: 5.4, flip: 5.2, roll: 5.6 }, // how fast it turns in the air (air.js): a double off the big kickers
  stick: [0.35, 3.2], // m over its floating line and m/s up it must be to leave the water off a wave (it rides over less)
  hull: { bow: 1.25, stern: -1.25, side: 0.48, r: 1.05 }, // where it feels the water, and how near a buoy may come
  rocket: 2600, // N from the two rocket boosters while nitro burns (on the water and in the air alike)
  vMax: 37, // m/s across at most, rockets and all (the server allows 40)
};

const TAU = Math.PI * 2;

/**
 * A floating kicker: from water level at (x, z) up `len` m along `dir` (the way you ride it, as a yaw) to a lip
 * `height` m up, `width` m across; `curve` > 1 bends it up towards the lip. `base` is the water level it floats at.
 */
export function makeRamp({ id, x, z, dir, len, width, height, curve = 1.35, base = 0, boost = 0 }) {
  const fx = Math.sin(dir), fz = Math.cos(dir);
  const lip = Math.atan((height * curve) / len);
  return { id, x, z, dir, len, width, height, curve, base, boost, fx, fz, rx: -fz, rz: fx, lip, lipX: x + fx * len, lipZ: z + fz * len };
}
/** Where (x, z) is on a ramp: { a (m along), b (m across), y (its surface), slope (dy per m along) }, or null off it. */
export function onRamp(R, x, z) {
  const dx = x - R.x, dz = z - R.z, a = dx * R.fx + dz * R.fz, b = dx * R.rx + dz * R.rz;
  if (a < 0 || a > R.len || Math.abs(b) > R.width / 2) return null;
  const u = a / R.len;
  return { a, b, y: R.base + R.height * u ** R.curve, slope: (R.height * R.curve * u ** (R.curve - 1)) / R.len };
}

/** A hull at rest on the water at (x, z), facing yaw. */
export function createHull({ x = 0, y = 0, z = 0, yaw = 0 } = {}) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw, r: 0, pitch: 0, roll: 0, pv: 0, rv: 0, air: false, airT: 0, rpm: 0, bars: 0, rider: true, ramp: null, crashed: false, clear: 0, spin: 0, flip: 0, twist: 0, spinV: 0, flipV: 0, twistV: 0, grab: 0, grabbing: false, gasHeld: false, hopCool: 0, surf: y };
}
/** Its speed ahead (m/s, negative backing up), and how fast it slides sideways. */
export function speeds(h) {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
  return { u: h.vx * fx + h.vz * fz, w: h.vx * -fz + h.vz * fx };
}
function rampUnder(h, env) {
  for (const R of env.ramps ?? []) {
    const o = onRamp(R, h.x, h.z);
    if (o) return Object.assign(o, { R });
  }
  return null;
}

/** One frame (any dt: it steps itself at 120 Hz). Returns what happened. */
export function stepHull(h, dt, input, env) {
  const out = [];
  const n = Math.max(1, Math.ceil(dt * 120)), sub = dt / n;
  const inp = { ...input };
  for (let i = 0; i < n; i++) {
    step(h, sub, inp, env, out);
    inp.hop = false; // a press counts once
  }
  return out;
}

function step(h, dt, inp, env, out) {
  const J = JET;
  const thr = h.rider && !h.crashed ? clamp(inp.thr ?? 0, -1, 1) : 0;
  const steer = h.rider && !h.crashed ? clamp(inp.steer ?? 0, -1, 1) : 0;
  // the bars swing smoothly toward the rider's input (back to centre quicker; slower at speed): no twitch
  const swing = J.bars[Math.abs(steer) > Math.abs(h.bars) || steer * h.bars < 0 ? 0 : 1] / (1 + Math.abs(h.vx * Math.sin(h.yaw) + h.vz * Math.cos(h.yaw)) / 40);
  h.bars += clamp(steer - h.bars, -swing * dt, swing * dt);
  // the engine winds towards the throttle (forwards only: the bucket uses the same pump)
  const want = Math.abs(thr) * (thr > 0 && inp.sport ? 1 : thr > 0 ? J.normal : 0.5);
  h.rpm += (want - h.rpm) * Math.min(1, dt / J.spool);
  h.hopCool = Math.max(0, h.hopCool - dt);
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
  let u = h.vx * fx + h.vz * fz, w = h.vx * rx + h.vz * rz;

  // --- in the air: gravity, a little air drag; the turning is the rider's (air.js) ------------------------------------
  if (h.air) {
    h.airT += dt;
    const sp = Math.hypot(h.vx, h.vy, h.vz) || 1, ad = (J.airDrag * sp) / J.mass;
    h.vx -= h.vx * ad * dt;
    h.vz -= h.vz * ad * dt;
    if (inp.rocket && h.rider && !h.crashed) {
      const a = (J.rocket / J.mass) * dt, cp = Math.cos(h.pitch);
      h.vx += Math.sin(h.yaw) * cp * a;
      h.vz += Math.cos(h.yaw) * cp * a;
      h.vy += Math.sin(h.pitch) * a;
    }
    capSpeed(h);
    h.vy -= (J.g + h.vy * ad) * dt;
    h.y += h.vy * dt;
    // A/D spin it, W/S flip it (W back, S forward; the throttle still held on from the water only eases the nose), Z/X
    // roll it, C grabs: only as you turn it. Under that its own line: the nose drops after the lip, following (half) the
    // way it's flying
    const on = h.rider && !h.crashed, thrIn = clamp(inp.thr ?? 0, -1, 1), steerIn = clamp(inp.steer ?? 0, -1, 1);
    h.r = 0;
    h.yaw = wrap(h.yaw + airTurn(h, dt, on ? { spin: -steerIn, flip: thrIn, roll: inp.roll, grab: inp.grab } : {}, J.free));
    const path = Math.atan2(h.vy, Math.hypot(h.vx, h.vz));
    h.pv += ((0.5 * path - h.pitch) * 3 - h.pv * 2.6) * dt;
    h.pitch += h.pv * dt;
    h.rv += (-h.roll * 1.5 - h.rv * 1.5) * dt;
    h.roll += h.rv * dt;
    move(h, dt, env, out);
    // coming down: on a ramp's slope or the water
    const R = rampUnder(h, env);
    const floor = R ? R.y + J.keel : env.surfaceAt(h.x, h.z);
    h.clear = Math.max(h.clear, h.y - floor);
    if (h.y <= floor && h.vy <= 0) touchDown(h, floor, R, env, out);
    return;
  }

  // --- on a ramp: riding up its slope (the pump is out of the water past its foot), off the lip into the air ---------
  const R = rampUnder(h, env);
  if (R && (h.ramp === R.R.id || (R.a < 1.6 && h.y - J.keel <= R.y + 0.35 && h.vx * R.R.fx + h.vz * R.R.fz > 1))) {
    if (h.ramp !== R.R.id) out.push({ type: "ramp", id: R.R.id });
    h.ramp = R.R.id;
    const f = R.R, along = h.vx * f.fx + h.vz * f.fz, across = h.vx * f.rx + h.vz * f.rz;
    const th = Math.atan(R.slope), push = J.thrust * h.rpm * Math.max(0, 1 - along / J.vJet) * Math.max(0, 1 - R.a / 1.2) + (inp.rocket && h.rider ? J.rocket : 0);
    const a = push / J.mass - J.g * Math.sin(th) - 0.12 * J.g * Math.cos(th) * Math.sign(along);
    const s = along + a * dt; // (stalled on it, it slides back down)
    const c = across * Math.max(0, 1 - dt * 2);
    h.vx = f.fx * s + f.rx * c;
    h.vz = f.fz * s + f.rz * c;
    h.yaw = wrap(h.yaw + wrap(f.dir - h.yaw) * Math.min(1, dt * 6)); // the ramp lines it up
    h.r = 0;
    h.x += h.vx * dt;
    h.z += h.vz * dt;
    const o = onRamp(f, h.x, h.z);
    if (o) {
      h.y = o.y + J.keel;
      h.vy = s * o.slope;
      h.pitch = Math.atan(o.slope);
      h.pv = 0;
      h.roll += (0 - h.roll) * Math.min(1, dt * 8);
      return;
    }
    // off the end: the lip throws it; off a side: it drops; back off its foot: in the water again
    h.ramp = null;
    const at = (h.x - f.x) * f.fx + (h.z - f.z) * f.fz;
    if (at < 0) return void (h.vy = 0);
    const lipped = at >= f.len;
    if (lipped) {
      // (a kicker with a boost strip on its lip, the big ones: `boost` m/s more off the end, never past vMax)
      const sp = Math.min(JET.vMax, s + (f.boost ?? 0));
      h.vy = sp * Math.sin(f.lip);
      const hs = sp * Math.cos(f.lip);
      h.vx = f.fx * hs + f.rx * c;
      h.vz = f.fz * hs + f.rz * c;
      h.pitch = f.lip;
      h.pv = 0;
    }
    takeOff(h, out, lipped ? "lip" : "side", Math.abs(inp.thr ?? 0) > 0.15);
    return;
  }
  if (h.ramp) h.ramp = null;

  // --- on the water ---------------------------------------------------------------------------------------------------
  // the forces in the hull's own frame (u ahead, w to the right), applied to its velocity in the world's: the hull
  // turns, the velocity lags behind it, and the keel's grip pulls it round (a slide when it can't)
  const lat = Math.max(0.2, 1 - J.slide * clamp((Math.abs(u) - 8) / 20, 0, 1));
  const pump = J.thrust * h.rpm * Math.max(0, 1 - u / J.vJet);
  let F = 0, turnR = 0; // turnR: the torque turning it to the right
  if (thr > 0) {
    F = pump;
    turnR = pump * Math.sin(h.bars * J.nozzle) * J.lever;
  } else if (thr < 0) {
    // the reverse bucket: a brake while going forwards, then backwards (steering the other way round, like a car's)
    const back = (u > 1 ? J.brake : J.reverse * Math.max(0, 1 + u / J.vRev)) * -thr * clamp(h.rpm / 0.5, 0.3, 1);
    F = -back;
    turnR = -back * 0.4 * Math.sin(h.bars * J.nozzle) * J.lever;
  } else if (Math.abs(h.bars) > 0.3 && u > 5) {
    // throttle shut at speed: off-throttle steering gives the nozzle a little water to steer with
    const assist = J.thrust * J.ots * Math.max(0, 1 - u / J.vJet);
    F = assist * 0.3;
    turnR = assist * Math.sin(h.bars * J.nozzle) * J.lever;
  }
  if (inp.rocket && h.rider && !h.crashed) F += J.rocket;
  const side = -(J.lat[0] * w + J.lat[1] * w * Math.abs(w)) * lat;
  const hump = J.hump[0] * Math.exp(-(((Math.abs(u) - J.hump[1]) / J.hump[2]) ** 2));
  const drag = J.drag[0] * u + J.drag[1] * u * Math.abs(u) + hump * Math.sign(u);
  let du = ((F - drag) / J.mass) * dt;
  if (thr === 0 && Math.abs(u + du) < 0.05 && Math.abs(u) < 0.05) du = -u;
  const dw = (side / J.mass) * dt;
  h.vx += fx * du + rx * dw;
  h.vz += fz * du + rz * dw;
  capSpeed(h);
  // the yaw (a right turn lowers it): the nozzle, the hull resisting, a sliding hull's nose swinging into the slide
  const torque = -turnR - J.align * w * Math.min(1, Math.abs(u) / 4);
  h.r += ((torque - J.yawDamp * h.r * (1 + 0.15 * Math.abs(u))) / J.iz) * dt;
  h.r = clamp(h.r, -J.maxYaw, J.maxYaw);
  if (Math.abs(u) < 0.3 && thr === 0) h.r *= Math.max(0, 1 - dt * 3);
  if (Math.abs(h.bars) < 0.05 && Math.abs(u) > 2) h.r *= Math.max(0, 1 - dt * J.settle);
  h.yaw = wrap(h.yaw + h.r * dt);
  const nfx = Math.sin(h.yaw), nfz = Math.cos(h.yaw);
  u = h.vx * nfx + h.vz * nfz;

  // a hop: the rider's weight thrown up and back
  if (inp.hop && h.rider && !h.crashed && h.hopCool <= 0 && u > 3) {
    h.vy = J.hop + Math.min(3, u * 0.08);
    h.hopCool = 0.6;
    h.y += 0.02;
    takeOff(h, out, "hop", Math.abs(inp.thr ?? 0) > 0.15);
    move(h, dt, env, out);
    return;
  }

  const px = h.x, pz = h.z;
  move(h, dt, env, out);
  // a ramp's side or back is solid: off it
  const into = rampUnder(h, env);
  if (into && h.y - J.keel < into.y - 0.1 && !(into.a < 1.6 && h.vx * into.R.fx + h.vz * into.R.fz > 1)) {
    h.x = px;
    h.z = pz;
    h.vx *= -0.3;
    h.vz *= -0.3;
    h.r = 0;
    out.push({ type: "bump", ramp: into.R.id, hit: Math.hypot(h.vx, h.vz) / 0.3 });
  }
  // floating: a spring to the waves (riding higher on the plane), the hull's pitch and roll following them
  const s0 = env.surfaceAt(h.x, h.z);
  h.surf = s0;
  const bx = h.x + nfx * J.hull.bow, bz = h.z + nfz * J.hull.bow, sx = h.x + nfx * J.hull.stern, sz = h.z + nfz * J.hull.stern;
  const lx = h.x + nfz * J.hull.side, lz = h.z - nfx * J.hull.side, qx = h.x - nfz * J.hull.side, qz = h.z + nfx * J.hull.side;
  const sB = env.surfaceAt(bx, bz), sS = env.surfaceAt(sx, sz), sL = env.surfaceAt(lx, lz), sR = env.surfaceAt(qx, qz);
  const om = TAU * J.float[0], planing = clamp((Math.abs(u) - 6) / 12, 0, 1);
  const rest = (s0 + sB + sS + sL + sR) / 5 + J.plane * planing;
  h.vy += (om * om * (rest - h.y) - 2 * J.float[1] * om * h.vy) * dt;
  h.y += h.vy * dt;
  // off a real crest at speed: airborne (over less than that it stays on the water, riding the waves on its float)
  if (h.y - rest > J.stick[0] && h.vy > J.stick[1]) return takeOff(h, out, "wave", Math.abs(inp.thr ?? 0) > 0.15);
  const bowRise = 0.13 * Math.exp(-(((Math.abs(u) - 5.5) / 3) ** 2)) * clamp(h.rpm * 2, 0, 1) + (inp.rocket && h.rider ? 0.05 : 0); // (the rockets lift the bow)
  const pitchT = Math.atan2(sB - sS, J.hull.bow - J.hull.stern) + bowRise + 0.03 * planing;
  // banked into the turn (a right turn, the yaw falling, leans it right: roll up)
  const bankT = clamp((-u * h.r * J.bank) / J.g, -J.maxBank, J.maxBank) * clamp(Math.abs(u) / 6, 0, 1);
  const rollT = Math.atan2(sL - sR, 2 * J.hull.side) * 0.6 + bankT;
  const [pk, pz2] = J.pitchK;
  h.pv += (pk * pk * (pitchT - h.pitch) - 2 * pz2 * pk * h.pv) * dt;
  h.pitch += h.pv * dt;
  h.rv += (pk * pk * (rollT - h.roll) - 2 * pz2 * pk * h.rv) * dt;
  h.roll += h.rv * dt;
}

function capSpeed(h) {
  const s = Math.hypot(h.vx, h.vz);
  if (s > JET.vMax) (h.vx *= JET.vMax / s), (h.vz *= JET.vMax / s);
}

function takeOff(h, out, why, gasHeld = false) {
  h.air = true;
  h.airT = 0;
  h.clear = 0;
  airReset(h, gasHeld);
  out.push({ type: "air", why, vy: h.vy });
}

// across: kept off the rock and the buoys
function move(h, dt, env, out) {
  const nx = h.x + h.vx * dt, nz = h.z + h.vz * dt;
  if (env.blocked?.(nx, nz)) {
    h.vx *= -0.3;
    h.vz *= -0.3;
    h.r = 0;
    out.push({ type: "shore", x: nx, z: nz });
  } else (h.x = nx), (h.z = nz);
  if (h.y > (h.surf ?? 0) + 3) return; // flying over them
  for (const b of env.buoys ?? []) {
    const dx = h.x - b.x, dz = h.z - b.z, d = Math.hypot(dx, dz), min = b.r + JET.hull.r;
    if (d >= min || d < 1e-6) continue;
    const nx2 = dx / d, nz2 = dz / d, into = h.vx * nx2 + h.vz * nz2;
    h.x = b.x + nx2 * min;
    h.z = b.z + nz2 * min;
    if (into < 0) (h.vx -= 1.3 * into * nx2), (h.vz -= 1.3 * into * nz2), (h.vx *= 0.8), (h.vz *= 0.8);
    out.push({ type: "bump", buoy: b, hit: -Math.min(0, into) });
  }
}

// down on the water or a ramp (air.js airLanding): square keeps the speed, a little off slows it, sideways it swings
// into line with where it's going (sketchy); on its nose, its back or its side throws you off
function touchDown(h, floor, R, env, out) {
  const J = JET, hit = -h.vy;
  h.y = floor;
  const slope = R ? Math.atan(R.slope) : 0;
  const nose = Math.abs(wrap(h.pitch + h.flip - slope)), side = Math.abs(wrap(h.roll + h.twist));
  const res = airLanding(h, nose, side, J.free);
  const at = { x: h.x, z: h.z }, air = h.airT, height = h.clear;
  h.air = false;
  h.vy = R ? 0 : Math.max(-2, h.vy * 0.1);
  h.yaw = wrap(h.yaw);
  airReset(h);
  if (!h.rider || res.why) {
    h.crashed = h.rider;
    h.vx *= 0.35;
    h.vz *= 0.35;
    h.pitch = slope;
    h.roll = 0;
    h.pv = h.rv = 0;
    out.push({ type: h.rider ? "crash" : "land", why: res.why ?? "flat", hit, ...at });
    out.push({ type: "splash", size: clamp(hit / 10, 0.4, 1), ...at });
    return;
  }
  if (res.sideways && Math.hypot(h.vx, h.vz) > 0.5) (h.yaw = wrap(Math.atan2(h.vx, h.vz))), (h.r = 0);
  if (side > J.free.land.clean[1]) (h.roll = 0), (h.rv = 0);
  const off = Math.min(1, Math.max(res.spinOff, side * 0.6) / (Math.PI / 2));
  const keep = res.clean ? 1 - 0.08 * clamp(hit / 8, 0, 1) : res.sideways ? Math.max(0.4, 0.8 - 0.4 * off) : 0.8 - 0.25 * nose;
  h.vx *= keep;
  h.vz *= keep;
  h.pitch = slope + (h.pitch - slope) * 0.3;
  h.pv = 0;
  h.rv *= 0.3;
  const { spins, flips, flipDir, rolls, grab } = res;
  const sc = airScore({ spins, flips, flipDir, rolls, grab, air, height, clean: res.clean });
  out.push({ type: "land", clean: res.clean, sketchy: !res.clean, hit, air, height, spins, flips, flipDir, rolls, grab, ...sc, ...at });
  if (hit > 3) out.push({ type: "splash", size: clamp(hit / 12, 0.2, 1), ...at });
}
