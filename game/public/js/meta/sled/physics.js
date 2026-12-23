// A snowmobile's physics (UNIVERSE.md §4 "The mountains and the ski resort"): pure maths, no three.js, so the tests run
// it in Node.
//
// A real one is a track pushing a long, heavy sled on two steering skis. The engine's power drives the track; the
// track's grip on the snow caps the push (less in loose powder), and the climb takes its share (the same power goes
// slower uphill, and the slope carries it faster downhill). Snow drags at the track (more in powder) and the air at
// speed. The front skis steer like a car's wheels (the turn tightens with speed only so far, then the sled slides
// out, and a hard turn scrubs off speed). It climbs any snow a mountain shows (up to about 53°, powder and all); on
// rock (where the snow gives out, the steep faces drawn grey) the track has nothing to bite. It rides the ground on its
// suspension, pitching and rolling with the slope, and stays planted on it: down a face that steepens, over the snow's
// own unevenness, its track and skis keep to the ground (SLED.stick). Only off a real lip or a crest at speed (the
// ground gone faster than that), or a pop, does it fly. In the air the turning is all yours (air.js): A/D spin it, W
// flips it back and S forward, Z/X roll it, C grabs; nothing turns by itself. The brake stops it, then reverse backs
// it up slowly. Nitro lights the rockets on its back. Landing decides the ride: square keeps it, a little off slows it,
// sideways it swings straight (sketchy), on its nose, its back or its side you're thrown off (the tether cuts the
// engine). A glancing blow off a trunk or a wall slides it on round; head on, it stops (fast, you're thrown);
// the sea's edge stops it.
//
//   const h = createSled({ x, y, z, yaw });
//   const events = stepSled(h, dt, { thr, steer, sport, hop, roll, grab, rocket }, env);
//   env: { heightAt(x, z), blocked(x, z) (a trunk, a lodge, the sea), powderAt(x, z) 0..1 }
import { FREE, airLanding, airReset, airScore, airTurn } from "../air.js";
import { clamp, smooth, wrapAngle as wrap, lerp as mix } from "../../helpers.js";

export const SLED = {
  mass: 330, // kg: a mountain sled with its rider
  power: 75000, // W at the track (a mountain sled: built to climb)
  top: [30, 33.5], // m/s the clutching tops out at: the throttle on its own, and opened all the way (Shift)
  push: 5400, // N the track's lugs can give before they spin
  grip: [1.95, 1.85], // the studded, deep-lugged track's grip (× its weight), packed snow to deep powder: any snowy face
  rock: [0.52, 0.6], // the ground's up (its normal's y) where the grip is all gone, and where it's all there: rock below
  roll: [0.05, 0.2], // the snow's drag on the track (× its weight), packed to deep powder at a crawl
  plane: 9, // m/s: as it speeds up in deep powder it rides up on top and the drag eases (about half by here)
  slip: 0.22, // how much of its top speed the track's slip in deep powder costs
  aero: 0.66, // N per (m/s)² of air
  brake: 3600, // N
  reverse: [1100, 4], // N backwards, m/s at most
  base: 2.4, // m from the skis to the track's middle
  steer: 0.62, // rad at full lock
  steerFade: 34, // m/s at which the lock's turn is halved
  bars: [7, 10], // 1/s: the bars swing toward the rider's input this fast (into a turn, back to centre); slower at speed
  yawK: 12, // 1/s: how fast the sled takes up the turn its skis ask for
  lat: [1.9, 1.75], // sideways grip (× its weight), packed to powder: past it, it slides (it holds a steep traverse)
  latK: 2600, // N per m/s sideways while it grips
  scrub: 0.18, // a turn's drag: this much of its sideways pull slows it (lay it over hard and it bleeds speed, and tightens)
  g: 9.81,
  airDrag: 0.66,
  rocket: 1900, // N from the two boosters while nitro burns
  vMax: 37, // m/s across at most (the server allows 40)
  hop: 3.4, // m/s up: the rider throws it up off a bump
  free: { ...FREE, spin: 4.2, flip: 4.0, roll: 4.4 }, // how fast it turns in the air (air.js): a long 330 kg sled
  stick: 1.8, // × g: how hard, on top of gravity, its suspension and its weight draw it back onto snow that falls away
  pitchK: [9, 0.8], // pitch and roll follow the ground at this rate (rad/s) and damping ratio
  lift: 0.3, // m over the ground's line its suspension reaches: past that it's in the air
  front: 1.2,
  back: -1.25,
  half: 0.5, // where it feels the ground: the ski tips, the track's end, either side
};

/** A sled at rest on the snow at (x, y, z), facing yaw. */
export function createSled({ x = 0, y = 0, z = 0, yaw = 0 } = {}) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw, r: 0, bars: 0, pitch: 0, roll: 0, pv: 0, rv: 0, air: false, airT: 0, rpm: 0, rider: true, crashed: false, hopCool: 0, gy: y, clear: 0, spin: 0, flip: 0, twist: 0, spinV: 0, flipV: 0, twistV: 0, grab: 0, grabbing: false, gasHeld: false };
}
export function sledSpeeds(h) {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
  return { u: h.vx * fx + h.vz * fz, w: h.vx * -fz + h.vz * fx };
}
/** The ground's slope under a sled facing yaw: its pitch (nose up +) and roll (left side up +). */
function groundTilt(env, x, z, yaw) {
  const S = SLED, fx = Math.sin(yaw), fz = Math.cos(yaw), lx = fz, lz = -fx;
  const hF = env.heightAt(x + fx * S.front, z + fz * S.front), hB = env.heightAt(x + fx * S.back, z + fz * S.back);
  const hL = env.heightAt(x + lx * S.half, z + lz * S.half), hR = env.heightAt(x - lx * S.half, z - lz * S.half);
  return { pitch: Math.atan2(hF - hB, S.front - S.back), roll: Math.atan2(hL - hR, 2 * S.half) };
}

/** One frame (any dt: it steps itself at 120 Hz). Returns what happened. */
export function stepSled(h, dt, input, env) {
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
  const S = SLED;
  const on = h.rider && !h.crashed;
  const thr = on ? clamp(inp.thr ?? 0, -1, 1) : 0, steer = on ? clamp(inp.steer ?? 0, -1, 1) : 0, rocket = on && inp.rocket;
  h.rpm += ((thr > 0 ? thr * (inp.sport ? 1 : 0.78) : 0) - h.rpm) * Math.min(1, dt / 0.3);
  h.hopCool = Math.max(0, h.hopCool - dt);
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;

  // --- in the air: gravity and a little drag; the turning is the rider's (air.js); the rockets push ---------------------
  if (h.air) {
    h.airT += dt;
    const sp = Math.hypot(h.vx, h.vy, h.vz) || 1, ad = (S.airDrag * sp) / S.mass;
    h.vx -= h.vx * ad * dt;
    h.vz -= h.vz * ad * dt;
    h.vy -= (S.g + h.vy * ad) * dt;
    if (rocket) {
      const a = (S.rocket / S.mass) * dt, cp = Math.cos(h.pitch);
      h.vx += fx * cp * a;
      h.vz += fz * cp * a;
      h.vy += Math.sin(h.pitch) * a;
    }
    cap(h);
    // A/D spin it, W/S flip it (W back, S forward; the throttle still held on from the ground only eases the nose),
    // Z/X roll it, C grabs: only as you turn it. Under that its own line: the nose follows its flight down
    h.r = 0;
    h.yaw = wrap(h.yaw + airTurn(h, dt, on ? { spin: -steer, flip: thr, roll: inp.roll, grab: inp.grab } : {}, S.free));
    const path = Math.atan2(h.vy, Math.hypot(h.vx, h.vz));
    h.pv += ((0.8 * path - h.pitch) * 3 - h.pv * 2.6) * dt;
    h.pitch += h.pv * dt;
    h.rv += (-h.roll * 2 - h.rv * 2) * dt;
    h.roll += h.rv * dt;
    h.y += h.vy * dt;
    across(h, dt, env, out);
    const g = env.heightAt(h.x, h.z);
    h.clear = Math.max(h.clear, h.y - g);
    if (h.y <= g && h.vy <= 0) land(h, g, env, out);
    return;
  }

  // --- on the snow ------------------------------------------------------------------------------------------------------
  let u = h.vx * fx + h.vz * fz, w = h.vx * rx + h.vz * rz;
  const pw = clamp(env.powderAt?.(h.x, h.z) ?? 0, 0, 1);
  const tilt = groundTilt(env, h.x, h.z, h.yaw), cosT = Math.cos(tilt.pitch);
  const weight = S.mass * S.g * cosT;
  // on rock (steeper than the snow holds) the track and the skis have nothing to bite
  const up = 1 / Math.sqrt(1 + Math.tan(tilt.pitch) ** 2 + Math.tan(tilt.roll) ** 2), bite = smooth(S.rock[0], S.rock[1], up);
  // the slope's pull, along the sled and across it
  const gu = -S.g * Math.sin(tilt.pitch), gw = S.g * Math.sin(tilt.roll);
  // the track: power over speed, capped by the lugs and by the snow's grip; the brake; reverse
  let F = 0;
  if (thr > 0) {
    // the power over the speed, capped by the lugs and the snow's grip, and run out as the clutching tops out
    const top = S.top[inp.sport ? 1 : 0] * (0.35 + 0.65 * thr) * (1 - S.slip * pw);
    F = Math.min((S.power * thr) / Math.max(Math.abs(u), 3), S.push, mix(S.grip[0], S.grip[1], pw) * weight * bite) * clamp((top - u) / 3, 0, 1);
  }
  else if (thr < 0) F = u > 0.6 ? -Math.min(S.brake, 0.9 * weight) * -thr : -S.reverse[0] * -thr * Math.max(0, 1 + u / S.reverse[1]);
  if (rocket) F += S.rocket;
  const drag = mix(S.roll[0], S.roll[1] * (0.3 + 0.7 / (1 + (u / S.plane) ** 2)), pw) * weight * Math.sign(u) * Math.min(1, Math.abs(u) / 0.5) + S.aero * u * Math.abs(u) + S.scrub * S.mass * Math.abs(u * h.r) * Math.sign(u);
  let du = ((F - drag) / S.mass + gu) * dt;
  // parked on anything but a steep slope it stays put (the track's lugs dig in); on a steep one it slides
  if (thr === 0 && !rocket && Math.abs(u) < 0.3 && Math.abs(gu) < 0.4 * S.g) du = -u;
  // sideways: the skis and the track grip, up to a point, then it slides
  const gripMax = mix(S.lat[0], S.lat[1], pw) * weight * Math.max(0.15, bite);
  const side = clamp(-S.latK * w, -gripMax, gripMax);
  const dw = (side / S.mass + gw) * dt;
  h.vx += fx * du + rx * dw;
  h.vz += fz * du + rz * dw;
  cap(h);
  // the skis steer like a car's wheels: the turn a speed and a lock ask for, taken up quickly (a right steer lowers
  // yaw), but never more than the skis' grip can hold at this speed (past that it pushes on wide, as a real one does)
  // (the bars swing smoothly toward the rider's input, back to centre quicker, and slower at speed: no twitch)
  const swing = S.bars[Math.abs(steer) > Math.abs(h.bars) || steer * h.bars < 0 ? 0 : 1] / (1 + Math.abs(u) / 50);
  h.bars += clamp(steer - h.bars, -swing * dt, swing * dt);
  const delta = (h.bars * S.steer) / (1 + Math.abs(u) / S.steerFade);
  const rMax = (1.05 * gripMax) / S.mass / Math.max(1, Math.abs(u));
  const want = clamp(-(u * Math.tan(delta)) / S.base, -rMax, rMax);
  h.r += (want - h.r) * Math.min(1, S.yawK * dt);
  h.yaw = wrap(h.yaw + h.r * dt);

  // a hop: the rider pops it up off the snow
  if (inp.hop && on && h.hopCool <= 0 && u > 3) {
    h.vy = S.hop + Math.min(2, u * 0.05);
    h.hopCool = 0.6;
    h.y += 0.02;
    takeOff(h, out, "hop", Math.abs(thr) > 0.15);
    return;
  }

  across(h, dt, env, out);
  if (h.crashed) return;
  // up and down: the snow pushes it up from under (at the rate the ground under it rises); where it falls away, the sled
  // is drawn back onto it: planted down a face that steepens and over the snow's unevenness. Off a real lip or a crest
  // at speed the snow is gone faster than that, and it flies.
  const g = env.heightAt(h.x, h.z), rate = clamp((g - (h.gy ?? g)) / dt, -40, 40);
  h.gy = g;
  h.vy -= S.g * dt;
  h.y += h.vy * dt;
  if (h.y <= g) (h.y = g), (h.vy = rate), (h.pull = 0);
  else {
    // off it by less than the suspension reaches (S.lift): still on its wheels, and drawn back down onto the ground as
    // hard as its springs and its weight allow (S.stick g on top of gravity); further off than that, it's flying
    // (with what it was rising at: the pull is the ground's, not the jump's)
    const gap = h.y - g;
    if (gap > S.lift) return (h.vy += h.pull ?? 0), (h.pull = 0), takeOff(h, out, "crest", Math.abs(thr) > 0.15);
    const vy = Math.max(rate - gap / 0.05, h.vy - S.stick * S.g * dt);
    h.pull = (h.pull ?? 0) + h.vy - vy;
    h.vy = vy;
  }
  // pitch and roll follow the ground (a squat under power, a dive under the brake)
  const [pk, pz] = S.pitchK;
  const pitchT = tilt.pitch + 0.035 * clamp(F / S.push, -1, 1);
  const rollT = tilt.roll + clamp(u * h.r * 0.025, -0.15, 0.15); // (it leans out a little in a turn; the rider leans in)
  h.pv += (pk * pk * (pitchT - h.pitch) - 2 * pz * pk * h.pv) * dt;
  h.pitch += h.pv * dt;
  h.rv += (pk * pk * (rollT - h.roll) - 2 * pz * pk * h.rv) * dt;
  h.roll += h.rv * dt;
}

const GLANCE = [0.3, -0.3, 0.6, -0.6, 0.95, -0.95]; // rad off its line it may slide round something it hit (nearest first)
function cap(h) {
  const s = Math.hypot(h.vx, h.vz);
  if (s > SLED.vMax) (h.vx *= SLED.vMax / s), (h.vz *= SLED.vMax / s);
}
function takeOff(h, out, why, gasHeld = false) {
  h.air = true;
  h.airT = 0;
  h.clear = 0;
  airReset(h, gasHeld);
  out.push({ type: "air", why, vy: h.vy });
}
// across: a glancing blow off a trunk or a lodge slides it on round, slower; head on it stops (fast, you're thrown off);
// the sea's edge stops it
function across(h, dt, env, out) {
  const nx = h.x + h.vx * dt, nz = h.z + h.vz * dt;
  const hit = env.blocked?.(nx, nz);
  if (!hit) return void ((h.x = nx), (h.z = nz));
  const sp = Math.hypot(h.vx, h.vz);
  if (hit !== "sea" && sp > 0.5)
    for (const a of GLANCE) {
      const c = Math.cos(a), sn = Math.sin(a), vx = h.vx * c + h.vz * sn, vz = h.vz * c - h.vx * sn;
      if (env.blocked(h.x + vx * dt * 3, h.z + vz * dt * 3)) continue;
      const keep = 0.95 * c;
      h.vx = vx * keep;
      h.vz = vz * keep;
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      h.yaw = wrap(h.yaw - a * 0.5);
      out.push({ type: "bump", what: hit, hit: sp * Math.abs(sn), glance: true });
      return;
    }
  h.vx *= hit === "sea" ? 0 : -0.2;
  h.vz *= hit === "sea" ? 0 : -0.2;
  h.r = 0;
  out.push({ type: "bump", what: hit, hit: sp });
  if (sp > 12 && h.rider && hit !== "sea") {
    h.crashed = true;
    out.push({ type: "crash", why: typeof hit === "string" ? hit : "tree", hit: sp, x: h.x, z: h.z });
  }
}
// down on the snow (air.js airLanding): square keeps the speed, a little off slows it, sideways it swings into line with
// where it's going (sketchy); on its nose, its back or its side throws you off. It goes on down the slope it lands on
function land(h, g, env, out) {
  const S = SLED, hit = -h.vy;
  h.y = g;
  h.gy = g;
  const tilt = groundTilt(env, h.x, h.z, h.yaw);
  const nose = Math.abs(wrap(h.pitch + h.flip - tilt.pitch)), side = Math.abs(wrap(h.roll + h.twist - tilt.roll));
  const res = airLanding(h, nose, side, S.free);
  h.air = false;
  const air = h.airT, height = h.clear;
  // the part of the fall the slope takes as speed along it (landing on a downslope is smooth), the rest is the hit
  const along = Math.max(0, -Math.sin(tilt.pitch)) * hit;
  h.vy = 0;
  h.yaw = wrap(h.yaw);
  airReset(h);
  if (!h.rider || res.why) {
    h.crashed = h.rider;
    h.vx *= 0.3;
    h.vz *= 0.3;
    Object.assign(h, { pitch: tilt.pitch, roll: tilt.roll, pv: 0, rv: 0 });
    out.push({ type: h.rider ? "crash" : "land", why: res.why ?? "flat", hit, x: h.x, z: h.z });
    return;
  }
  if (res.sideways && Math.hypot(h.vx, h.vz) > 0.5) (h.yaw = wrap(Math.atan2(h.vx, h.vz))), (h.r = 0);
  if (side > S.free.land.clean[1]) (h.roll = tilt.roll), (h.rv = 0);
  const off = Math.min(1, Math.max(res.spinOff, side * 0.6) / (Math.PI / 2));
  const keep = res.clean ? 1 - 0.06 * clamp((hit - along) / 10, 0, 1) : res.sideways ? Math.max(0.4, 0.8 - 0.4 * off) : 0.8 - 0.2 * nose;
  h.vx *= keep;
  h.vz *= keep;
  if (along > 0) (h.vx += Math.sin(h.yaw) * along * 0.5), (h.vz += Math.cos(h.yaw) * along * 0.5);
  cap(h);
  h.vy = (env.heightAt(h.x + h.vx * 0.02, h.z + h.vz * 0.02) - g) / 0.02; // (on down the slope it's on: no bounce off it)
  h.pitch = tilt.pitch + (h.pitch - tilt.pitch) * 0.3;
  h.pv = 0;
  const { spins, flips, flipDir, rolls, grab } = res;
  const sc = airScore({ spins, flips, flipDir, rolls, grab, air, height, clean: res.clean });
  out.push({ type: "land", clean: res.clean, sketchy: !res.clean, hit, air, height, spins, flips, flipDir, rolls, grab, ...sc, x: h.x, z: h.z });
}
