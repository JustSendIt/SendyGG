// A Send ATV's physics (UNIVERSE.md §4 "Sendy's Quadlands"): a 450 sport quad and its rider, as pure maths over the
// ground's height (no three.js, no DOM: node tests ride it). atv/index.js runs it in the player's place while you ride.
//
// Four wheels on the ground: the suspension follows the ground under all four (pitch from the axles, roll from the
// sides), squats under power and rolls outward in a turn. The engine drives a solid rear axle: both rear tyres turn
// together, so with grip the axle fights the turn (it pushes wide) and under power, the rear tyres' grip spent on
// driving, the back steps out (a power slide; pinned from low down the front comes up instead: a wheelie). Each axle's
// tyres grip as hard as the load on them (it shifts back under power and forward on the brakes) and the ground lets
// them; past that they slide. The rider's weight leans into the turn, which is what keeps the inside wheels down: turn
// harder than that holds (tarmac's grip, a steep sidehill) and it goes up on two wheels, and over if you keep at it.
// Up a slope the speed you carry along the ground is what's kept (a wall turns it upward: nothing is made on the way).
//
// Its suspension keeps all four on the ground over what it rides (B.stick): it leaves it off a real lip, a crest at
// speed, or a pop. In the air and on landing it's the bike's own physics (bike/physics.js: stepBike on the same hull;
// air.js): the turning is yours (A/D spin, W back and S forward flips, Z/X rolls, C grabs), square landings ride on,
// sideways ones swing straight, on its nose, back or side you're off. Off a quarterpipe's vert (env.vertAt) what
// carried you into the wall is gone: you go straight up, and the quad is brought round to face back down the wall by
// the time it's down (spin it yourself on the way, as you like).
//
//   const h = createAtv({ x, y, z, yaw });
//   const events = stepAtv(h, dt, { thr, steer, sprint, hop, roll, grab, rocket }, env);
//   env: { heightAt(x, z), surfaceAt(x, z) ("trail" | "road" | "grass" | "rough" | "snow"), blocked(x, z), vertAt?(x, z) → [nx, nz] | null }
//   events: air, land (the bike's: clean, sketchy, what it turned, pts…), crash (why: nose | side | flat | roll | tree…),
//   bump
import { BIKE, across, bikeAirLeft, bikeSpeeds, cap, createBike, stepBike, takeOff } from "../bike/physics.js";
import { FREE } from "../air.js";
import { smooth } from "../terrain.js";
import { clamp, wrapAngle as wrap } from "../../helpers.js";

export const ATV = {
  ...BIKE,
  mass: 265, // kg: a 450 sport quad (~185 kg fuelled) and its rider
  power: [21000, 30000], // W at the rear axle: the throttle open, and pinned (Shift)
  spinOut: 31, // m/s: top gear's redline (~112 km/h)
  push: 2300, // N the drive can put to the axle at most (first gear)
  crr: { trail: 0.03, road: 0.02, grass: 0.05, rough: 0.07, snow: 0.1 }, // rolling: dirt, tarmac, grass, rock, snow
  aero: 0.62, // N per (m/s)²: a wide machine and a rider sat up
  engineBrake: 230, // N: the engine, shut, holding it back
  brake: 0.9, // × its weight at most, all three discs
  back: [520, 3.2], // N and m/s: reverse gear
  front: 0.66, // the axles from its middle (wheelbase 1.27 m)
  rear: -0.61,
  half: 0.58, // half its track (1.16 m between the tyres' middles)
  cgH: 0.62, // m: its centre of mass over the ground, rider on
  shift: 0.36, // m: what of that moves the load between the axles (the rider's weight goes forward under power, back on the brakes)
  lean: 0.11, // m the rider's weight moves it across, hung off the inside
  inertia: 105, // kg m² about its upright axis
  mu: { trail: 0.92, road: 1.15, grass: 0.75, rough: 0.8, snow: 0.38 }, // what the tyres hold, × the load on them
  stiff: [9, 10.5], // cornering stiffness, front and rear axle: per radian of slip, × the load
  steer: [0.62, 8], // rad of lock at a crawl, and the speed (m/s) by which it's halved
  circle: [0.8, 0.95], // how much of the rear's grip driving takes from its cornering: the throttle open, and pinned (Shift)
  slideMax: [0.26, 0.6], // rad: how far out the rider lets the back step (throttle open, pinned) before catching it; and how
  catch: [4200, 160], // hard: the countersteer's pull back into line (N m per rad past that), and its damping (N m s)
  axle: 0.3, // the solid axle: how hard it fights a turn while both rear tyres grip (× their grip × half the track)
  bodyRoll: 0.07, // rad the body rolls outward per g across; it squats (and dives) by `squat` rad per g along
  squat: 0.06,
  tip: [6, 9, 1.0], // on two wheels: how fast it goes over per g past what holds it, how fast it comes back, and over (rad)
  sus: [95, 9, 0.16], // the suspension's travel: spring and damping (1/s², 1/s) and how far it compresses at most (m)
  hop: 2.0, // m/s: a pop off the suspension
  vMax: 34, // m/s across at most, the rocket and all (the server allows 40)
  rocket: 2400, // N from the rocket on its rack while nitro burns
  airDrag: 0.6,
  free: { ...FREE, spin: 4.0, flip: 3.8, roll: 4.0 }, // how fast it turns in the air (air.js): a wide 265 kg, slower than a bike
  stick: 1.7, // × g: its suspension draws it back onto ground that falls away from under it
  pitchK: [10, 0.8],
  lift: 0.3,
  land: { hard: 20 },
  wheelie: [0.5, 11], // rad the front comes up pinned from low down, and the speed (m/s) by which it's back down
  curbs: true,
  vert: 0.75, // rad: a wall steeper than this under its wheels as it leaves it is a quarterpipe's vert (where env.vertAt says so)
  vertMax: 12.5, // m/s up off a vert at most (8 m over the lip: the wall scrubs the rest)
};

/** An ATV at (x, y, z) facing yaw (0 = +z), at rest: a bike's hull (the air and the landings are the bike's) and its own. */
export function createAtv(o = {}) {
  const h = createBike({ ...o, spec: o.spec ?? ATV });
  return Object.assign(h, { tip: 0, tipV: 0, sus: 0, susV: 0, slide: 0, ax: 0, ay: 0, rate: 0, cp: 1, wall: 0, vert: null });
}
/** Its speed along itself (u) and to its right (w), m/s. */
export const atvSpeeds = bikeSpeeds;

/** The ground under its four wheels: its pitch (nose up +) and roll (left side up +), and the heights. */
function wheelsOn(env, h, B) {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), lx = fz, lz = -fx;
  const at = (a, s) => env.heightAt(h.x + fx * a + lx * s, h.z + fz * a + lz * s);
  const fl = at(B.front, B.half), fr = at(B.front, -B.half), rl = at(B.rear, B.half), rr = at(B.rear, -B.half);
  return { pitch: Math.atan2((fl + fr - rl - rr) / 2, B.front - B.rear), roll: Math.atan2((fl + rl - fr - rr) / 2, 2 * B.half), fl, fr, rl, rr };
}

export function stepAtv(h, dt, input, env) {
  const out = [];
  const n = Math.max(1, Math.ceil(dt * 120)), sub = dt / n;
  const inp = { ...input };
  for (let i = 0; i < n; i++) {
    if (h.air) fly(h, sub, inp, env, out);
    else ground(h, sub, inp, env, out);
    inp.hop = false;
  }
  return out;
}

/** In the air: the bike's own flight (air.js: the turning is the rider's; the landing); off a vert it's brought round; down, it keeps what it carries along the ground. */
function fly(h, dt, inp, env, out) {
  const B = h.B, v0 = [h.vx, h.vy, h.vz];
  const ev = stepBike(h, dt, inp, env);
  if (h.air) {
    if (h.vert) {
      // off the vert: brought round to face back down the wall by the time it's down (while you're not spinning it
      // yourself, and whatever you did, in its last moment)
      const err = wrap(Math.atan2(h.vert.n[0], h.vert.n[1]) - h.yaw), last = bikeAirLeft(h, env) < 0.3;
      if (last || Math.abs(inp.steer ?? 0) < 0.2) h.yaw = wrap(h.yaw + clamp(err, -1, 1) * Math.min(Math.abs(err), (last ? 12 : Math.PI / h.vert.T) * dt));
    }
  } else {
    // down: the suspension takes it; what it was doing along the ground it still is (a landing slope keeps your speed)
    h.susV += Math.min(8, Math.max(0, -v0[1])) * 0.12;
    if (!h.crashed) {
      const e = 0.4, gx = (env.heightAt(h.x + e, h.z) - env.heightAt(h.x - e, h.z)) / (2 * e), gz = (env.heightAt(h.x, h.z + e) - env.heightAt(h.x, h.z - e)) / (2 * e);
      const nl = Math.hypot(gx, 1, gz), nx = -gx / nl, ny = 1 / nl, nz = -gz / nl;
      const vn = v0[0] * nx + v0[1] * ny + v0[2] * nz, tx = v0[0] - vn * nx, tz = v0[2] - vn * nz;
      const m0 = Math.hypot(v0[0], v0[2]), m1 = Math.hypot(h.vx, h.vz), keep = m0 > 0.5 ? Math.min(1, m1 / m0) : 1, mt = Math.hypot(tx, tz) * keep;
      if (h.vert) {
        // back down the wall the way it came, facing out
        h.yaw = Math.atan2(h.vert.n[0], h.vert.n[1]);
        (h.vx = h.vert.n[0] * mt), (h.vz = h.vert.n[1] * mt);
      } else if (m1 > 0.05) (h.vx *= mt / m1), (h.vz *= mt / m1);
      else if (mt > 0.5) (h.vx = tx * keep), (h.vz = tz * keep);
      cap(h, B);
      h.vy = (env.heightAt(h.x + h.vx * 0.02, h.z + h.vz * 0.02) - env.heightAt(h.x, h.z)) / 0.02; // (on down the slope it's on)
    }
    h.vert = null;
    h.cp = 0; // (the next step on the ground takes the slope it's on as it finds it)
    h.tip = h.tipV = 0;
  }
  for (const e of ev) out.push(e);
}

function ground(h, dt, inp, env, out) {
  const B = h.B, on = h.rider && !h.crashed;
  const thr = on ? clamp(inp.thr ?? 0, -1, 1) : 0, steer = on ? clamp(inp.steer ?? 0, -1, 1) : 0;
  const rocket = on && Boolean(inp.rocket) && B.rocket > 0;
  h.hopCool = Math.max(0, h.hopCool - dt);
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
  const tilt = wheelsOn(env, h, B);
  let u = h.vx * fx + h.vz * fz, vl = -(h.vx * rx + h.vz * rz); // (vl: its speed to its left)
  // what it carries is along the ground: as the ground steepens under its wheels less of that is across (the rest is up:
  // the climb below), and as it levels again it's all back; off the ground (over a lip) it is what it is
  const pitch = clamp(tilt.pitch, -1.45, 1.45), cp = Math.cos(pitch);
  const touching = h.y <= (h.gy ?? h.y) + 0.03;
  if (touching) {
    if (h.cp) u *= clamp(cp / h.cp, 0.25, 4);
    h.cp = cp;
    h.wall = Math.max(pitch, (h.wall ?? 0) - dt * 2); // (how steep what it just stood on was: a quarterpipe's vert, as it leaves it)
  } else h.cp = 0;
  const weight = B.mass * B.g * cp * Math.cos(tilt.roll);
  const gu = -B.g * Math.sin(pitch) * cp, gw = B.g * Math.sin(tilt.roll); // (gravity along it, and to its right)
  const L = B.front - B.rear, a = B.front, b = -B.rear;
  const surf = env.surfaceAt?.(h.x, h.z) ?? "trail";
  const two = Math.min(1, Math.abs(h.tip) / 0.6); // (up on two wheels: half the tyres)
  const mu = (B.mu[surf] ?? B.mu.trail) * (1 - 0.45 * two);
  // the load on each axle: what's over it at rest, moved back under power and forward on the brakes; in a wheelie the
  // front has next to none
  const Nf = clamp(weight * (b / L) - B.mass * h.ax * (B.shift / L), 0, weight) * (1 - 0.85 * clamp(h.wheelie / B.wheelie[0], 0, 1));
  const Nr = weight - Nf;
  // the drive to the rear axle (power over speed, first gear's push at most, nothing past the redline), the brakes,
  // reverse; more than the rear tyres hold spins them
  const hold = mu * Nr;
  let F = 0, spin = 0;
  h.pedal = 0;
  h.brake = 0;
  if (thr > 0 && u < B.spinOut) {
    const want = Math.min((B.power[inp.sprint ? 1 : 0] * thr) / Math.max(Math.abs(u), 2.2), B.push) * clamp((B.spinOut - u) / 2, 0, 1);
    F = Math.min(want, hold);
    spin = want > hold ? Math.min(1, (want - hold) / Math.max(hold, 1)) : 0;
    h.pedal = thr;
  } else if (thr < 0) {
    if (u > 0.4) (F = -Math.min(B.brake * -thr, mu) * weight), (h.brake = -thr);
    else F = -B.back[0] * -thr * Math.max(0, 1 + u / B.back[1]);
  }
  if (!h.rider) F = -clamp((u * B.mass) / dt, -0.5 * weight, 0.5 * weight); // (nobody on it: its parking brake)
  // each axle's tyres hold so much across: what its load gives it, less what driving (the rear) or braking (both, the
  // front most) takes of that (the friction circle), less again while the rear tyres spin
  const used = thr > 0 ? (B.circle[inp.sprint ? 1 : 0] * F) / Math.max(hold, 1) : h.brake * 0.6;
  const rearHold = hold * Math.sqrt(Math.max(0.04, 1 - used * used)) * (1 - 0.6 * spin);
  const frontHold = mu * Nf * Math.sqrt(1 - (0.9 * h.brake) ** 2);
  // the bars: full lock at a crawl, less the faster it goes
  const lock = B.steer[0] / (1 + Math.abs(u) / B.steer[1]);
  h.bars += (steer * lock - h.bars) * Math.min(1, dt * 9);
  const delta = -h.bars; // (the front wheels' angle, to the left +)
  // the tyres' slip: the angle between where each axle points and where it's going; the force across grows with it up to
  // what the axle holds
  const U = Math.max(Math.abs(u), 3);
  const aF = delta - Math.atan2(vl + a * h.r, U), aR = -Math.atan2(vl - b * h.r, U);
  const Fyf = clamp(B.stiff[0] * Nf * aF, -frontHold, frontHold), Fyr = clamp(B.stiff[1] * Nr * aR, -rearHold, rearHold);
  // the solid axle: both rear tyres turn together, so in a turn the inside one has to scrub: while they grip it fights the turn
  const Mx = -B.axle * rearHold * B.half * Math.tanh((h.r * B.half) / (0.06 * U)) * (1 - two);
  // the rider catches a slide: past so much angle between where it points and where it's going, countersteer and
  // weight pull it back toward its line (so a power slide holds, and doesn't spin)
  const beta = Math.atan2(vl, U), most = B.slideMax[on && inp.sprint && thr > 0 ? 1 : 0], past = Math.max(0, Math.abs(beta) - most);
  const Mc = on ? B.catch[0] * past * Math.sign(beta) - (Math.abs(beta) > most * 0.5 ? B.catch[1] * h.r : 0) : 0;
  const rdot = (a * Fyf * Math.cos(delta) - b * Fyr + Mx + Mc) / B.inertia;
  const ay = (Fyf * Math.cos(delta) + Fyr) / B.mass; // (across, to the left)
  h.slide = clamp((Math.abs(aR) - rearHold / Math.max(B.stiff[1] * Nr, 1)) / 0.2, 0, 1) * (u > 4.5 ? 1 : 0); // (the rear past its grip)
  // slow (and backing up) it steers by its geometry, a little wider than the bars point (the axle scrubbing)
  const k = u > 0 ? smooth(1.5, 4.5, u) : 0;
  const rKin = ((u * Math.tan(delta)) / L) * (1 - 0.3 * B.axle);
  h.r += rdot * dt * k + (rKin - h.r) * Math.min(1, dt * 10) * (1 - k);
  vl += (ay - u * h.r - gw) * dt * k - vl * Math.min(1, dt * 8) * (1 - k);
  // along it: the drive, the rocket (a push on the frame), rolling, the air, the engine shut, the turned front tyres' scrub
  const crr = B.crr[surf] ?? B.crr.trail;
  const drag = crr * weight * Math.sign(u) * Math.min(1, Math.abs(u) / 0.4) + B.aero * u * Math.abs(u) + (thr === 0 && !rocket && B.engineBrake ? B.engineBrake * Math.sign(u) * Math.min(1, Math.abs(u) / 2) : 0) + Math.abs(Fyf * Math.sin(delta)) * Math.sign(u) * k;
  const ax = (F + (rocket ? B.rocket : 0) - drag) / B.mass;
  let du = (ax + gu + h.r * vl * k) * dt;
  if (thr === 0 && !rocket && Math.abs(u) < 0.25 && Math.abs(gu) < 0.04 * B.g) du = -u; // (stood still, it stays)
  u += du;
  h.ax += (ax - h.ax) * Math.min(1, dt * 12);
  h.ay = ay;
  h.vx = fx * u - rx * vl;
  h.vz = fz * u - rz * vl;
  cap(h, B);
  h.yaw = wrap(h.yaw + h.r * dt);
  h.crank = 0;

  // across it: the turn throws its weight outward (and a sidehill pulls it downhill); the rider hangs off the other side;
  // more than its track and that hold and the inside wheels come up, and it goes over if it stays that way
  const s = ay / (B.g * Math.max(0.3, Math.cos(tilt.roll))) + clamp(Math.tan(tilt.roll), -3, 3); // (thrown to its right +, × its weight on the ground)
  if (on) h.lean += (clamp(s * 1.3, -1, 1) - h.lean) * Math.min(1, dt * 5);
  else h.lean *= Math.max(0, 1 - dt * 5);
  const holds = B.half / B.cgH + (B.lean / B.cgH) * h.lean * Math.sign(s || 1);
  const over = Math.abs(s) - holds;
  if (over > 0) h.tipV += Math.sign(s) * over * B.tip[0] * dt;
  else h.tipV += (-h.tip * B.tip[1] * 3 - h.tipV * B.tip[1]) * dt;
  h.tip += h.tipV * dt;
  if (over <= 0 && Math.abs(h.tip) < 0.004 && Math.abs(h.tipV) < 0.05) h.tip = h.tipV = 0;
  if (Math.abs(h.tip) > B.tip[2] && on) {
    h.crashed = true;
    out.push({ type: "crash", why: "roll", hit: Math.hypot(h.vx, h.vz), x: h.x, z: h.z });
    return;
  }

  // a pop off the suspension
  if (inp.hop && on && h.hopCool <= 0) {
    h.vy = B.hop + Math.min(1.2, Math.abs(u) * 0.05);
    h.hopCool = 0.5;
    h.y += 0.02;
    h.cp = 0;
    return takeOff(h, out, "hop", Math.abs(thr) > 0.15);
  }
  across(h, dt, env, out);
  if (h.crashed) return;
  // up and down: the ground pushes it up from under; over a lip or a crest at speed the ground falls away faster than it
  // can follow, and it flies (a curb or a deck's edge bumps it up, not off into the sky: B.curbs)
  const g = env.heightAt(h.x, h.z);
  let rate = clamp((g - (h.gy ?? g)) / dt, -30, 30);
  if (B.curbs) rate = Math.min(rate, Math.max(0, u * Math.tan(pitch)) + 1);
  h.gy = g;
  h.vy -= B.g * dt;
  h.y += h.vy * dt;
  // (planted: all four stay on the ground while it's within the suspension's reach, drawn back down onto it as hard as
  // B.stick g on top of gravity allows; further off than that, it's flying, with what it was rising at)
  const gap = h.y - g;
  if (h.y <= g) (h.y = g), (h.vy = rate), (h.pull = 0);
  else if (gap <= B.lift) {
    const vy = Math.max(rate - gap / 0.05, h.vy - B.stick * B.g * dt);
    h.pull = (h.pull ?? 0) + h.vy - vy;
    h.vy = vy;
  } else {
    h.vy += h.pull ?? 0;
    h.pull = 0;
    h.cp = 0;
    // off a quarterpipe's vert: what carried it into the wall is gone (it goes straight up, drifting back out a little),
    // and it comes round in the air to ride back down
    const n = (h.wall ?? 0) > B.vert && h.vy > 3 ? env.vertAt?.(h.x, h.z) : null;
    if (n) {
      const into = -(h.vx * n[0] + h.vz * n[1]);
      (h.vx += n[0] * (into + 0.9)), (h.vz += n[1] * (into + 0.9));
      h.vy = Math.min(h.vy, B.vertMax);
    }
    takeOff(h, out, n ? "vert" : "lip", Math.abs(thr) > 0.15);
    if (n) h.vert = { n: [n[0], n[1]], T: Math.max(0.5, (1.7 * h.vy) / B.g) };
    return;
  }
  // the suspension: the body bobs on its springs over what the wheels ride (and sits down on a landing); its pitch and
  // roll follow the ground, squatting under power, rolling outward in a turn; pinned (Shift) from low down the front
  // wheels come up (a wheelie: back down as the speed comes up)
  h.susV += (-B.sus[0] * h.sus - B.sus[1] * h.susV) * dt + (rate - h.rate) * 0.3;
  h.rate = rate;
  h.sus = clamp(h.sus + h.susV * dt, -0.07, B.sus[2]);
  const [pk, pz] = B.pitchK;
  const wheelieWant = on && inp.sprint && thr > 0.5 && u > 0.5 && u < B.wheelie[1] ? B.wheelie[0] : 0;
  h.wheelie += (wheelieWant - h.wheelie) * Math.min(1, dt * (wheelieWant ? 2.2 : 4));
  h.pv += (pk * pk * (tilt.pitch + h.wheelie + clamp(h.ax / B.g, -1, 1) * B.squat - h.pitch) - 2 * pz * pk * h.pv) * dt;
  h.pitch += h.pv * dt;
  h.rv += (pk * pk * (tilt.roll + clamp(s, -1.5, 1.5) * B.bodyRoll + h.tip - h.roll) - 2 * pz * pk * h.rv) * dt;
  h.roll += h.rv * dt;
}
