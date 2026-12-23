// The Send Sky Circuit's car physics (UNIVERSE.md §4 "The Send Sky Circuit"): pure maths, no three.js (the tests drive
// every car round the track with it). A two-axle model in plan, stepped at 240 Hz:
// - tyres: grip from the slip angle on a "magic formula" curve that peaks at `slipPeak` and falls off past it, each
//   axle's friction circle shared between grip and drive or braking (spin the rears and they let go: power oversteer);
// - loads: each axle's weight with the downforce on it (`ClA`, the car's balance) and the weight thrown forward under
//   braking and back under power (centre-of-mass height over the wheelbase);
// - an engine (its torque curve: atmospheric, turbo with lag, electric, hybrid), a quick automatic gearbox (cut, shift,
//   blip), a launch on the clutch, drag set so the power holds the car at its top speed, rolling resistance;
// - brakes shared front and rear (ABS at the limit), a handbrake that locks the rears (a drift), steering that loses
//   lock with speed and a touch of countersteer (a keyboard can catch a slide), the deck's grade and bank;
// - nitro: a rocket's push from behind, past what the tyres could put down;
// - a drift (A A or D D: `drift` -1 or 1 for a frame): at speed the rears let go that way, the nose swings into the turn
//   and the fronts countersteer, the throttle holding the angle (more throttle, more angle) as a driver's foot does,
//   till the key is let go, the other way is pressed (the catch), the brakes go on or it slows; then the grip comes back;
// - the deck as ground (it rides it, gentle crests and all), the barriers (it bounces off and scrapes along).
//
//   const c = createCar(spec, { x, y, z, yaw });   stepCar(c, dt, { thr, brake, steer, handbrake, boost, hold, drift }, TRACK) → events
//   (hold: the brakes held on a grid, never into reverse as a brake held at a stop otherwise is)
//   speeds(c) → { u, v, kmh };  wearOff(c, dt) (an item's stun, a slick);  autopilot(c, TRACK) → an input that drives the line (tests);  lockOf(spec, u);
//   steerKeys(now, want, dt, u) → the keys' steering eased in
import { CAR_VMAX } from "./cars.js";
import { pin as clamp, wrapAngle as wrapPi } from "../../helpers.js";

export const PHYS = {
  g: 9.81,
  rho: 1.225,
  sub: 1 / 240, // s: the step
  C: 1.5, // the tyre curve's shape (fronts)
  CR: 1.35, // (rears: they hold on further past the peak)
  rearStiff: 1.35, // the rears' cornering stiffness over the fronts'
  slipPeak: 0.11, // rad: the slip angle the grip peaks at
  slide: 0.82, // a sliding (spinning or locked) tyre's grip, of its peak
  rollRes: 0.013,
  eta: 0.88, // the drivetrain's efficiency
  steerMax: 0.6, // rad of lock at a standstill
  limitSlip: 1.08, // at speed full lock is the corner the grip allows and this much of the tyres' peak slip on top
  steerRate: 3.4, // rad/s the wheels turn (back to straight twice as fast)
  assist: 0.5, // how much of a slide the steering catches by itself (none with the handbrake held)
  nitro: 5.5, // m/s² the rocket adds
  wallE: 0.22, // a barrier's bounce
  wallMu: 0.35, // its scrape
  reverse: 9, // m/s backing up
};

/** A drift (A A or D D): what it takes, the rears' grip in it, and the angle the driver holds it at. */
export const DRIFT = {
  minU: 12, // m/s along the car to start one (it ends under 7)
  grip: 0.42, // of the rears' grip let go
  angle: 0.3, // rad the nose is held into the turn off the throttle (17°) …
  more: 0.24, // … and this much more at full throttle (31°)
  bite: 0.9, // of the peak slip the fronts keep pointing into the turn (countersteered against the slide)
  swing: 1.3, // rad/s the angle the driver holds swings out at (a kick of about a third of a second)
  kb: 2.5, // /s: how quickly the angle is gathered
  kr: 14, // /s: how quickly the yaw follows
  scrub: 0.5, // of both axles' grip, times the angle's sine: what the sliding tyres take off the speed
  grace: 0.35, // s the drift's key may be off before it ends (a tap between)
};

const kmh = (u) => u * 3.6;

/** The drag area that holds a car at its top speed on its power (W), less what rolling takes. */
export function dragOf(S) {
  const v = S.top / 3.6;
  return Math.max(0.3, (2 * (S.P * PHYS.eta - PHYS.rollRes * S.m * PHYS.g * v)) / (PHYS.rho * v ** 3));
}
const DRAG = new WeakMap();
const dragArea = (S) => (DRAG.has(S) ? DRAG.get(S) : (DRAG.set(S, S.cda ?? dragOf(S)), DRAG.get(S)));

/** The torque's shape at x = rpm / rpmP (its peak power's revs), and the boost a turbo has built (0..1). */
function shape(S, x, boost) {
  switch (S.curve) {
    case "turbo": {
      const f = x < 0.22 ? 0.5 + (0.5 * x) / 0.22 : x < 0.78 ? 1 : 1 - 1.15 * (x - 0.78);
      return f * (0.55 + 0.45 * boost);
    }
    case "ev":
      return 1;
    case "hybrid":
      return (x < 0.78 ? 0.6 + 0.4 * Math.sin(((x / 0.78) * Math.PI) / 2) : 1 - 0.9 * (x - 0.78) ** 2) + 0.35 * Math.max(0, 1 - x / 0.55);
    default:
      return x < 0.78 ? 0.6 + 0.4 * Math.sin(((x / 0.78) * Math.PI) / 2) : 1 - 0.9 * (x - 0.78) ** 2;
  }
}
const W_OF = (rpm) => (rpm * 2 * Math.PI) / 60;
/** The engine's torque (N·m) at rpm, wide open. */
export function torqueAt(S, rpm, boost = 1) {
  if (S.curve === "ev") {
    const base = S.rpmP * 0.4;
    return S.P / W_OF(Math.max(rpm, base));
  }
  const ref = S.curve === "turbo" ? shape(S, 1, 1) : shape({ curve: "na" }, 1, 1);
  const T0 = S.P / (W_OF(S.rpmP) * ref);
  return T0 * shape(S, rpm / S.rpmP, boost);
}

export function createCar(spec, { x = 0, y = 0, z = 0, yaw = 0 } = {}) {
  const S = spec;
  return {
    spec: S, x, y, z, yaw, vx: 0, vz: 0, vy: 0, r: 0, steer: 0, gear: 1, rpm: S.idle, shiftT: 0, boostP: 0, revT: 0,
    ax: 0, ay: 0, air: false, hint: -1, s: 0, off: 0, on: "deck", slipF: 0, slipR: 0, spinR: 0, spin: 0, lock: false,
    pitch: 0, roll: 0, pv: 0, rv: 0, offT: 0, good: { x, y, z, yaw }, boost: false, thr: 0, brk: 0,
    drift: 0, dDir: 0, dk: 0, dA: 0, dOff: 0, wPath: 0, psi: null, // (a drift: its side now, its side last, how far into it, its angle, the key off for, the path's turn)
  };
}

/** Speed along the car (u, + forward), across it (v, + right) and km/h. */
export function speeds(c) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const u = c.vx * fx + c.vz * fz, v = c.vx * -fz + c.vz * fx;
  return { u, v, kmh: kmh(Math.hypot(c.vx, c.vz)) };
}

/** What an item's hit (`stun`: no drive) or a slick under the tyres (`slipT`: little grip) leaves on a car wears off. */
export function wearOff(c, dt) {
  c.stun = Math.max(0, (c.stun ?? 0) - dt);
  c.slipT = Math.max(0, (c.slipT ?? 0) - dt);
}

/** Puts a car down at a spot (a respawn, the grid), stopped. */
export function placeCar(c, { x, y, z, yaw }) {
  Object.assign(c, { x, y, z, yaw, vx: 0, vz: 0, vy: 0, r: 0, steer: 0, gear: 1, rpm: c.spec.idle, shiftT: 0, ax: 0, ay: 0, air: false, hint: -1, pitch: 0, roll: 0, pv: 0, rv: 0, offT: 0, boost: false, drift: 0, dk: 0, dA: 0, wPath: 0, psi: null });
  c.good = { x, y, z, yaw };
}

/**
 * How far the front wheels turn at full lock (rad) at speed u: all of it at a crawl; at speed, as a driver steers on
 * the limit, the turn the tyres' grip (and the downforce) can hold plus their peak slip, so full input is the tightest
 * corner the car can take, not a slide past it, at any speed. A drift car keeps more (to countersteer).
 */
export function lockOf(S, u) {
  const mu = Math.min(S.mu, S.muR ?? S.mu), aMax = mu * (PHYS.g + (0.5 * PHYS.rho * S.ClA * u * u) / S.m);
  const lim = ((S.a + S.b) * aMax) / Math.max(u * u, 1) + PHYS.slipPeak * PHYS.limitSlip;
  return Math.min(PHYS.steerMax * (S.lock ?? 1), lim * (S.lock ?? 1)) + 0.01;
}

/**
 * Keys are all or nothing: the steering they ask for eases in (faster at a crawl, gentler at speed, a tap a small
 * correction) and back out quicker, as a driver's hands turn a wheel. Analog input (a stick) passes straight through.
 */
export function steerKeys(now, want, dt, u) {
  if (want !== 0 && Math.abs(want) !== 1) return want;
  const back = want === 0 || (now !== 0 && Math.sign(want) !== Math.sign(now)); // (letting go, or the other way)
  const rate = back ? 7 : 7 / (1 + u / 25);
  return now + clamp(want - now, -rate * dt, rate * dt);
}

const D = {}, D2 = {}; // (reused: one car steps at a time)

/** One frame of driving; events: { type: "shift" | "wall" | "land" | "respawn", … }. */
export function stepCar(c, dt, inp, T) {
  const ev = [];
  dt = Math.min(Math.max(dt, 0), 0.1);
  const n = Math.max(1, Math.ceil(dt / PHYS.sub - 1e-9)), h = dt / n;
  // a drift: A A or D D at speed starts one that way (off a crest, it waits for the landing); it holds while that way
  // is steered (a moment off is fine) and ends at the catch (the other way), the brakes, a crawl, a wall or an item's hit
  const u0 = speeds(c).u, want = (inp.steer ?? 0) * c.drift;
  if (inp.drift && c.gear > 0 && u0 > DRIFT.minU && !(c.stun > 0)) (c.drift = c.dDir = Math.sign(inp.drift)), (c.dOff = 0);
  else if (c.drift) {
    c.dOff = want > 0.15 ? 0 : c.dOff + dt;
    if (want < -0.5 || c.dOff > DRIFT.grace || (inp.brake ?? 0) > 0.5 || u0 < 7 || c.stun > 0) c.drift = 0;
  }
  for (let k = 0; k < n; k++) sub(c, h, inp, T, ev);
  if (c.drift && ev.some((e) => e.type === "wall" && e.impact > 4)) c.drift = 0; // (a wall ends it)
  // the body on its springs: squat and dive, lean in a corner
  const tp = clamp(-c.ax * 0.0032, -0.06, 0.06), tr = clamp(c.ay * 0.0042, -0.07, 0.07);
  c.pv += ((tp - c.pitch) * 140 - c.pv * 16) * dt;
  c.rv += ((tr - c.roll) * 120 - c.rv * 14) * dt;
  c.pitch += c.pv * dt;
  c.roll += c.rv * dt;
  return ev;
}

function sub(c, h, inp, T, ev) {
  const S = c.spec, g = PHYS.g, L = S.a + S.b, m = S.m;
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  let u = c.vx * fx + c.vz * fz, v = c.vx * rx + c.vz * rz;
  const ua = Math.abs(u);
  const d = T.deckAt(c.x, c.z, c.hint, D);
  if (d.i >= 0) c.hint = d.i;
  const want = d.on ? d.y : -Infinity;

  // --- the pedals and the gearbox ---------------------------------------------------------------------------------------
  let thr = clamp(inp.thr ?? 0, 0, 1), brk = clamp(inp.brake ?? 0, 0, 1);
  if (c.stun > 0) (thr = 0), (brk = Math.max(brk, 0.15)); // (spun by an item: kit.js)
  const hb = Boolean(inp.handbrake);
  if (c.gear > 0 && brk > 0.1 && thr < 0.05 && ua < 0.7 && !inp.hold) c.revT += h;
  else if (c.gear > 0) c.revT = 0;
  if (c.gear > 0 && c.revT > 0.3) c.gear = -1;
  if (c.gear < 0) {
    if (thr > 0.1 && u > -0.7) (c.gear = 1), (c.revT = 0);
    else [thr, brk] = [brk, thr]; // (backing up: S is the throttle, W the brake)
  }
  c.thr = thr;
  c.brk = brk;
  const ratio = c.gear < 0 ? 3.2 : S.gears[c.gear - 1];
  const wheelRpm = (ua / S.rw) * (60 / (2 * Math.PI)) * ratio * S.final;
  c.boostP += ((thr > 0.3 ? 1 : 0) - c.boostP) * Math.min(1, h * (thr > 0.3 ? 3.2 : 6));
  // the clutch lets the engine rev over the wheels at a launch
  const launch = S.curve === "ev" ? 0 : S.idle + thr * (S.rpmP * 0.5 - S.idle);
  const rpmT = Math.max(S.idle, wheelRpm, c.gear > 0 && wheelRpm < launch ? launch : 0);
  c.rpm += (rpmT - c.rpm) * Math.min(1, h * 18);
  if (c.shiftT > 0) c.shiftT -= h;
  else if (c.gear > 0 && S.gears.length > 1 && !c.air) {
    const up = S.redline * (S.curve === "turbo" ? 0.93 : 0.95);
    if (wheelRpm > up && c.gear < S.gears.length) (c.gear++, (c.shiftT = S.shift), ev.push({ type: "shift", gear: c.gear, up: true }));
    else if (c.gear > 1) {
      const lower = wheelRpm * (S.gears[c.gear - 2] / ratio);
      if (lower < S.redline * 0.86 && wheelRpm < S.redline * (brk > 0.2 ? 0.62 : 0.5)) (c.gear--, (c.shiftT = S.shift * 0.7), ev.push({ type: "shift", gear: c.gear, up: false }));
    }
  }
  let Fdrive = 0;
  const cut = c.shiftT > 0 || c.rpm >= S.redline || (c.gear < 0 && -u > PHYS.reverse);
  if (!cut && thr > 0) {
    const T0 = torqueAt(S, Math.max(c.rpm, S.idle), c.boostP);
    Fdrive = (T0 * thr * ratio * S.final * PHYS.eta) / S.rw;
    const vcap = Math.max(ua, 4);
    Fdrive = Math.min(Fdrive, (S.P * 1.08 * thr) / vcap); // (never past its power)
    if (S.gov) Fdrive *= clamp((S.top / 3.6 - ua) / 4, 0, 1); // (governed: an electric car's top speed is set, not fought for)
    if (c.gear < 0) Fdrive = -Fdrive;
  }

  // a drift comes on quickly and goes gently (the grip back over a third of a second); the path's own turn (rad/s, +
  // right), from how the velocity's heading moves, for holding its angle
  c.dk += ((c.drift ? 1 : 0) - c.dk) * Math.min(1, h * (c.drift ? 12 : 3.5));
  if (c.dk < 0.01 && !c.drift) c.dk = c.dA = 0;
  const psi = Math.atan2(c.vx, c.vz);
  c.wPath += (ua > 4 && c.psi !== null ? -wrapPi(psi - c.psi) / h - c.wPath : -c.wPath) * Math.min(1, h * 25);
  c.psi = psi;

  // --- the loads on each axle ---------------------------------------------------------------------------------------
  const down = 0.5 * PHYS.rho * S.ClA * u * u;
  const tilt = d.on ? Math.cos(d.bank) : 1;
  const xfer = (m * c.ax * S.h) / L;
  const Fzf = Math.max(60, (m * g * tilt * S.b) / L + down * S.bal - xfer);
  const Fzr = Math.max(60, (m * g * tilt * S.a) / L + down * (1 - S.bal) + xfer);
  const sens = (Fz, Fz0) => 1 - 0.05 * clamp(Fz / Fz0 - 1, -1, 3);
  const slick = c.slipT > 0 ? 0.35 : 1; // (a Neon Slick under the tyres: kit.js)
  const muF = S.mu * sens(Fzf, (m * g * S.b) / L) * slick, muR = (S.muR ?? S.mu * 1.05) * sens(Fzr, (m * g * S.a) / L) * slick * (1 - DRIFT.grip * c.dk); // (a little more grip behind: stable, as cars are set up; less in a drift)

  // --- the steering --------------------------------------------------------------------------------------------------
  const lock = lockOf(S, ua);
  const steerIn = clamp(inp.steer ?? 0, -1, 1);
  let target = steerIn * lock;
  const beta = ua > 4 ? Math.atan2(v, ua) : 0; // the body's slip angle (+: sliding right)
  const slide = Math.sign(beta) * Math.max(0, Math.abs(beta) - 0.06); // (past a corner's own slip: a slide)
  if (!hb && ua > 6 && c.dk < 0.2) target += clamp(slide * PHYS.assist, -0.25, 0.25) * (u > 0 ? 1 : -1); // (into the slide)
  if (c.dk > 0 && u > 4) {
    // in a drift the fronts point along the way the car is going, a little into the turn (and more with the turn's
    // key held): a driver's countersteer, at up to a fifth more than the lock
    const geo = Math.atan2(v + S.a * c.r, ua), lockD = PHYS.steerMax * (S.lock ?? 1) * 1.2;
    const cs = clamp(geo + c.dDir * PHYS.slipPeak * DRIFT.bite * (1 + 0.6 * Math.max(0, steerIn * c.dDir)), -lockD, lockD);
    target += (cs - target) * c.dk;
  }
  const rate = PHYS.steerRate * (Math.abs(target) < Math.abs(c.steer) ? 2 : 1) * (c.dk > 0 ? 2 : 1); // (a countersteer is quick hands)
  c.steer += clamp(target - c.steer, -rate * h, rate * h);
  const dl = c.steer;

  // --- the tyres -----------------------------------------------------------------------------------------------------
  let Fx = 0, Fy = 0, Mz = 0;
  if (!c.air && d.on) {
    const den = Math.max(ua, 2.5), sg = u >= 0 ? 1 : -1;
    const aF = Math.atan2(v + S.a * c.r, den) - dl * sg, aR = Math.atan2(v - S.b * c.r, den);
    // (the rears stiffer and a touch grippier, wider tyres as on any of these cars: the fronts let go first, a push, not a spin)
    const B = Math.tan(Math.PI / (2 * PHYS.C)) / PHYS.slipPeak, BR = B * PHYS.rearStiff;
    const curve = (al) => Math.sin(PHYS.C * Math.atan(B * al)), curveR = (al) => Math.sin(PHYS.CR * Math.atan(BR * al));
    // drive and brakes per axle (traction control holds the drive at the grip, ABS the brakes, each axle's own), then
    // each axle's friction circle
    const maxF = muF * Fzf, maxR = muR * Fzr, tc = S.tc ?? 0.96, sg2 = Math.sign(u) || 1;
    let yF = -maxF * curve(aF), yR = -maxR * curveR(aR); // what the corner asks of each axle
    // traction control: the drive is what's left of each tyre's grip once the corner has its share (a drift car's lets
    // them spin past it)
    const tcCap = (max, y) => (tc > 1 || c.dk > 0.5 ? max * Math.max(tc, 1) : Math.max(max * 0.15, Math.sqrt(Math.max(0, max * max - y * y)) * tc));
    let xF = Fdrive * (1 - S.drive), xR = Fdrive * S.drive;
    if (Math.sign(xF) === sg2) xF = sg2 * Math.min(Math.abs(xF), tcCap(maxF, yF));
    if (Math.sign(xR) === sg2) xR = sg2 * Math.min(Math.abs(xR), tcCap(maxR, yR));
    xF -= sg2 * brk * maxF * 0.92;
    xR -= sg2 * brk * maxR * (0.8 - 0.35 * clamp(Math.abs(aR) / PHYS.slipPeak, 0, 1)); // (less behind in a corner: the rears keep their grip)
    if (ua < 0.3 && brk > 0 && !Fdrive) (xF = -u * m * 2.4), (xR = -u * m * 1.6); // (held still)
    let lockR = false, spinR = 0;
    if (hb) {
      xR = -Math.sign(u) * maxR * PHYS.slide;
      lockR = ua > 1;
    }
    const sat = (x, max) => {
      const q = Math.abs(x) / max;
      return q > 1 ? [Math.sign(x) * max * PHYS.slide, q] : [x, q];
    };
    let qF, qR;
    [xF, qF] = sat(xF, maxF);
    [xR, qR] = sat(xR, maxR);
    if (qR > 1 && !hb) spinR = qR - 1;
    const room = (x, max, q) => (q > 1 ? (max * 0.45) / q : Math.sqrt(Math.max(0, max * max - x * x)));
    const roomF = room(xF, maxF, qF), roomR = lockR ? maxR * 0.18 : room(xR, maxR, qR);
    yF = clamp(yF, -roomF, roomF);
    yR = clamp(yR, -roomR, roomR);
    // at a crawl the tyres just roll where they point (no slip maths at a standstill)
    if (ua < 2) {
      const k = 1 - ua / 2;
      yF *= 1 - k;
      yR *= 1 - k;
      v *= 1 - Math.min(1, h * 8 * k);
      c.r += (((u * Math.tan(dl)) / L) - c.r) * Math.min(1, h * 10 * k);
    }
    const cs = Math.cos(dl), sn = Math.sin(dl);
    Fx = xR + xF * cs - yF * sn;
    Fy = yR + yF * cs + xF * sn;
    Mz = S.a * (yF * cs + xF * sn) - S.b * yR + (S.vector ?? 0) * steerIn * m * 3.5 * Math.min(1, ua / 15);
    // stability control: a car turning harder than its wheels ask (a spin starting) is braked a wheel at a time back
    // into line (not with the handbrake held: that's a drift)
    const rMax = ((Math.min(muF, muR) * g) / Math.max(ua, 1)) * 1.15, rRef = clamp((u * Math.tan(dl)) / L, -rMax, rMax), err = c.r - rRef;
    const over = Math.sign(c.r) * err; // (turning further than asked: only that; it never adds a turn)
    if (!hb && ua > 5 && over > 0.08 && c.dk < 0.2) {
      const k = (S.esc ?? 1) * clamp((over - 0.08) * 3, 0, 1);
      Mz -= Math.sign(err) * k * m * g * 0.5 * 0.85;
      Fx -= Math.sign(u) * k * m * g * 0.12;
    }
    // a drift's angle: the throttle sets it (off it, less), the yaw led to it as a driver's feet and hands lead it
    if (c.dk > 0 && u > 4) {
      const aim = (DRIFT.angle + DRIFT.more * thr) * (c.drift ? 1 : 0);
      c.dA += clamp(aim - c.dA, -DRIFT.swing * 2 * h, DRIFT.swing * h);
      const bT = -c.dDir * c.dA; // (the nose into the turn: the slide's v the other way)
      const rWant = c.wPath + DRIFT.kb * (beta - bT), Iz = m * S.a * S.b * 1.05, cap = m * g * L * 0.5;
      Mz += clamp(Iz * DRIFT.kr * (rWant - c.r), -cap, cap) * c.dk;
      // the tyres scrubbing sideways: a drift is slower than the grip (more throttle holds the speed)
      const V = Math.hypot(u, v), sc = c.dk * Math.abs(Math.sin(beta)) * (maxF + maxR) * DRIFT.scrub;
      Fx -= (sc * u) / V;
      Fy -= (sc * v) / V;
    }
    c.slipF = Math.max(0, Math.abs(aF) - PHYS.slipPeak * 1.3) * ua;
    c.slipR = Math.max(0, Math.abs(aR) - PHYS.slipPeak * 1.3) * ua + (lockR ? ua * 0.6 : 0) + spinR * 8;
    c.lock = lockR;
    c.spinR = spinR;
    // rolling resistance
    Fx -= Math.sign(u) * PHYS.rollRes * m * g * Math.min(1, ua);
  } else {
    c.slipF = c.slipR = 0;
    c.r *= 1 - Math.min(1, h * 0.6);
  }
  // drag (and a little across), the rocket
  const CdA = dragArea(S);
  Fx -= 0.5 * PHYS.rho * CdA * u * Math.abs(u);
  Fy -= 0.5 * PHYS.rho * CdA * 2.5 * v * Math.abs(v);
  if (inp.boost) Fx += m * PHYS.nitro;
  c.boost = Boolean(inp.boost);

  // --- integrate ----------------------------------------------------------------------------------------------------
  let ax = (Fx * fx + Fy * rx) / m, az = (Fx * fz + Fy * rz) / m;
  if (!c.air && d.on) {
    // the deck's grade along it and its bank across it
    const gl = (-g * d.grade) / Math.sqrt(1 + d.grade * d.grade), gs = -g * Math.sin(d.bank);
    ax += gl * d.fx + gs * d.rx;
    az += gl * d.fz + gs * d.rz;
  }
  c.vx += ax * h;
  c.vz += az * h;
  if (ua < 2 && !c.air) {
    // (the crawl's damping of the slide, back into the world frame)
    const uu = c.vx * fx + c.vz * fz;
    c.vx = uu * fx + v * rx;
    c.vz = uu * fz + v * rz;
  }
  const Iz = m * S.a * S.b * 1.05;
  if (!c.air) c.r += (Mz / Iz) * h;
  c.yaw = wrapPi(c.yaw - c.r * h);
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > CAR_VMAX) (c.vx *= CAR_VMAX / sp), (c.vz *= CAR_VMAX / sp);
  c.x += c.vx * h;
  c.z += c.vz * h;
  // what the body feels (for the springs, the loads next step)
  c.ax += ((Fx / m) - c.ax) * Math.min(1, h * 12);
  c.ay += ((Fy / m) - c.ay) * Math.min(1, h * 12);

  // --- the deck: on it, off a crest, landing ----------------------------------------------------------------------------
  const e = T.deckAt(c.x, c.z, c.hint, D2);
  const under = e.on ? e.y : -Infinity;
  if (!c.air) {
    // on the deck the car rides it (its gentle crests never throw a car on its suspension); off its edge, it falls
    if (!e.on) c.air = true;
    else (c.vy = clamp((under - c.y) / h, -20, 20)), (c.y = under);
  }
  if (c.air) {
    c.vy -= g * h;
    c.y += c.vy * h;
    if (e.on && c.y <= under) {
      ev.push({ type: "land", impact: -c.vy });
      c.y = under;
      c.vy = 0;
      c.air = false;
    }
  }
  c.on = e.on;
  if (e.i >= 0) (c.s = e.s), (c.off = e.off);
  walls(c, e, T, ev);
  // the last good spot (a car that falls off the world comes back to it)
  if (e.on === "deck" && !c.air && Math.abs(e.off) < T.half - 2) c.good = { x: c.x, y: c.y, z: c.z, yaw: c.yaw };
  if (!e.on && c.y < (e.i >= 0 ? e.y : 0) - 10) {
    placeCar(c, c.good);
    ev.push({ type: "respawn" });
  }
}

/** The barriers: back inside, the bounce off it and the scrape along it, the nose pulled round to the way it runs. */
function walls(c, e, T, ev) {
  if (e.i < 0) return;
  const S = c.spec, hw = S.look.W / 2, hl = S.look.L / 2;
  const rel = c.yaw - e.yaw, ext = hw * Math.abs(Math.cos(rel)) + hl * Math.abs(Math.sin(rel)) * 0.9;
  const ap = T.apron, side = ap.side, A = side * e.off; // (A: how far out on the apron's side)
  const push = (dir, pen) => {
    // dir: +1 pushes to the right of the way round, -1 to the left
    c.x += e.rx * dir * pen;
    c.z += e.rz * dir * pen;
    const vn = -(c.vx * e.rx + c.vz * e.rz) * dir; // the speed into the wall
    if (vn > 0) {
      const k = (1 + PHYS.wallE) * vn;
      c.vx += e.rx * dir * k;
      c.vz += e.rz * dir * k;
      const vt = c.vx * e.fx + c.vz * e.fz, drop = Math.min(Math.abs(vt), PHYS.wallMu * k);
      c.vx -= e.fx * Math.sign(vt) * drop;
      c.vz -= e.fz * Math.sign(vt) * drop;
      c.r *= 0.55;
      const fwd = Math.cos(c.yaw - e.yaw) >= 0 ? e.yaw : e.yaw + Math.PI;
      c.yaw = wrapPi(c.yaw + wrapPi(fwd - c.yaw) * Math.min(0.5, 0.04 + vn * 0.012));
      if (vn > 0.8) ev.push({ type: "wall", impact: vn, side: dir });
    }
  };
  const inGap = e.s >= ap.gap[0] && e.s <= ap.gap[1], inAp = e.s >= ap.s0 && e.s <= ap.s1;
  if (A > T.half - 0.01 && inAp && (inGap || A > T.half + ext * 0.5)) {
    // on the apron: its outer edge (the garage's front), its ends, and the barrier either side of the gap
    const lim = T.half + ap.depth - 30;
    if (A + ext > lim) push(-side, A + ext - lim);
    if (!inGap && A - ext < T.half) push(side, T.half - (A - ext));
    const dsA = e.s - hl - ap.s0, dsB = ap.s1 - (e.s + hl);
    if (dsA < 0 || dsB < 0) {
      const dir = dsA < 0 ? 1 : -1, pen = -(dsA < 0 ? dsA : dsB);
      c.x += e.fx * dir * pen;
      c.z += e.fz * dir * pen;
      const vn = -(c.vx * e.fx + c.vz * e.fz) * dir;
      if (vn > 0) (c.vx += e.fx * dir * vn * (1 + PHYS.wallE)), (c.vz += e.fz * dir * vn * (1 + PHYS.wallE));
      if (vn > 0.8) ev.push({ type: "wall", impact: vn, side: 0 });
    }
    return;
  }
  // on the deck: its barriers, either side
  if (e.off + ext > T.half && !(side > 0 && inGap)) push(-1, e.off + ext - T.half);
  else if (-e.off + ext > T.half && !(side < 0 && inGap)) push(1, -e.off + ext - T.half);
}

// --- the autopilot: the line round, as fast as the grip allows (tests; a lap to show the way) --------------------------
const PLAN = new WeakMap();
/** Each sample's speed for a car: what its grip holds in the corner, braked back from the next. */
export function speedPlan(S, T) {
  let byCar = PLAN.get(T);
  if (!byCar) PLAN.set(T, (byCar = new Map()));
  if (byCar.has(S.id)) return byCar.get(S.id);
  const N = T.N, V = new Float64Array(N), g = PHYS.g, mu = Math.min(S.mu, S.muR ?? S.mu) * 0.9, aero = (0.5 * PHYS.rho * S.ClA) / S.m;
  for (let i = 0; i < N; i++) {
    const k = Math.abs(T.K[i]);
    const den = k - mu * aero;
    V[i] = den <= 1e-6 ? CAR_VMAX : Math.min(CAR_VMAX, Math.sqrt((mu * g) / den));
  }
  const brake = mu * g * 0.85;
  for (let pass = 0; pass < 2; pass++)
    for (let i = N - 1; i >= 0; i--) {
      const j = (i + 1) % N;
      V[i] = Math.min(V[i], Math.sqrt(V[j] * V[j] + 2 * brake * T.step));
    }
  byCar.set(S.id, V);
  return V;
}

export function autopilot(c, T, out = {}) {
  const S = c.spec, { u } = speeds(c);
  const V = speedPlan(S, T);
  const here = T.nearest(c.x, c.z, c.hint, {});
  const i = here.i < 0 ? 0 : here.i;
  // look a little ahead for the speed, further for the steering
  const vT = Math.min(V[(i + 3) % T.N], V[(i + 8) % T.N] + 3);
  const ld = 9 + Math.abs(u) * 0.42;
  const p = T.at(here.s + ld, {});
  const dx = p.x - c.x, dz = p.z - c.z;
  const ang = wrapPi(Math.atan2(dx, dz) - c.yaw); // (+: the point is to the left)
  const L = S.a + S.b, dl = Math.atan((2 * L * Math.sin(-ang)) / ld);
  const lock = lockOf(S, Math.abs(u));
  out.steer = clamp(dl / lock, -1, 1);
  out.thr = u < vT - 0.5 ? 1 : u < vT ? 0.4 : 0;
  out.brake = u > vT + 1.5 ? clamp((u - vT) / 6, 0.2, 1) : 0;
  out.handbrake = false;
  out.boost = false;
  return out;
}
