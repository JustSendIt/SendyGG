// Send Skiing's motor events: snowmobiles and snow bikes on a snow-cross track. A closed track of groomed snow, a
// straight each side and a banked turn at each end, with a table-top to clear, a run of rollers and a second jump;
// everyone off one line, laps, the fences solid. The machines are the main world's own, unchanged: a Send Snowmobile
// (meta/sled/physics.js) and, for the snow bike, the motocross bike's physics (meta/bike/physics.js on moto/physics.js's
// numbers) with a ski in place of the front wheel and a track for the back one (SNOWBIKE: it grips snow). This file is
// the track's ground, the ride's shape for the page and the server, the server's bound on a rider's speed, and an NPC's
// hands. Pure maths, no three.js: the server rides its NPCs on it (game/meta/skiing.mjs).
//
//   const T = trackOf(def.track);                 T.rink (skate.js: at, locate, laps), T.heightAt, T.blockedAt, T.lumps
//   const ride = createMotor({ K, kind });        kind: "sled" | "bike"
//   ride.step(dt, { thr, steer, sport, hop, roll, grab }) → events ("air", "land", "crash", "bump", "up")
import { rinkOf } from "./skate.js";
import { SLED, createSled, sledSpeeds, stepSled } from "../meta/sled/physics.js";
import { bikeSpeeds, createBike, stepBike } from "../meta/bike/physics.js";
import { MOTO } from "../meta/moto/physics.js";
import { clamp, smooth, wrapAngle as wrap } from "../helpers.js";

/** A snow bike: a 450's engine and frame, a ski in front and a track behind: it grips the snow a tyre can't. */
export const SNOWBIKE = {
  ...MOTO,
  mass: 205, // kg: the kit is heavier than the wheels it replaces
  power: [25000, 37000], // W at the track
  spinOut: 30, // m/s: the track's gearing tops out lower than a wheel's (~108 km/h)
  push: 2250, // N the track's lugs give on groomed snow
  crr: { ...MOTO.crr, snow: 0.06 }, // a track and a ski drag more than tyres
  gripOn: { ...MOTO.gripOn, snow: 1.12 }, // the ski's keel and the track's lugs
  vMax: 33,
  curbs: false,
};
export const MOTORS = {
  sled: { name: "snowmobile", top: SLED.top[1], vMax: SLED.vMax, len: 3.1, half: 0.6, mass: SLED.mass, down: 1.7, lat: 1 },
  bike: { name: "snow bike", top: SNOWBIKE.spinOut, vMax: SNOWBIKE.vMax, len: 2.2, half: 0.4, mass: SNOWBIKE.mass, down: 1.5, lat: 0.62 }, // (lat: how much of a sled's turn it holds: it leans, it doesn't rail)
};

/**
 * A snow-cross track: { S, R, w, laps, line, berm, lumps: [[d, "table", up, top, down, h] | [d, "rollers", n, gap, h]] }
 * (skate.js rinkOf's oval: the home straight is skated +z, the turns go left). Back: its rink, the ground's height
 * anywhere, what's solid (the fences either side), and the lumps laid out.
 */
export function trackOf(T) {
  const rink = rinkOf({ S: T.S, R: T.R, w: T.w, laps: T.laps, line: T.line ?? 0, x0: T.x0 ?? 0, z0: T.z0 ?? 0 });
  const len = rink.len, arc = Math.PI * T.R, ease = Math.min(14, arc / 3);
  const lumps = T.lumps.map(([d, kind, a, b, c, e]) => (kind === "table" ? { d, kind, up: a, top: b, down: c, h: e, end: d + a + b + c, v: clearSpeed(a, b, c, e) } : { d, kind, n: a, gap: b, h: c, end: d + a * b }));
  /** The lumps' height at d along the track. */
  const prof = (d) => {
    let h = 0;
    for (const L of lumps) {
      const u = d - L.d;
      if (u <= 0 || d >= L.end) continue;
      // a table-top: a kicker (easy at its foot, straight at its lip), the flat, a landing that runs out smooth
      if (L.kind === "table") h += u < L.up ? L.h * (u / L.up) ** 1.6 : u < L.up + L.top ? L.h : L.h * (1 - (u - L.up - L.top) / L.down) ** 1.6;
      else h += L.h * Math.sin((Math.PI * u) / L.gap) ** 2;
    }
    return h;
  };
  /** How far into a banked turn d is (0 on the straights, 1 round the turn, eased in and out). */
  const turnAt = (d) => {
    const u = d < T.S + arc ? d - T.S : d - (2 * T.S + arc);
    return u <= 0 || u >= arc ? 0 : smooth(0, ease, u) * smooth(arc, arc - ease, u);
  };
  const P = {};
  const heightAt = (x, z) => {
    const p = rink.locate(x, z, P), a = Math.abs(p.off);
    const lump = a >= T.w + 6 ? 0 : prof(p.d) * (a <= T.w + 1.5 ? 1 : smooth(T.w + 6, T.w + 1.5, a));
    const k = turnAt(p.d);
    // the berm: the outside of a turn banked up, falling away behind its top
    const berm = k ? T.berm * k * (p.off <= T.w ? smooth(-T.w * 0.45, T.w, p.off) ** 1.25 : smooth(T.w + 7, T.w, p.off)) : 0;
    return lump + berm;
  };
  const blockedAt = (x, z) => (Math.abs(rink.locate(x, z, P).off) > T.w + 0.35 ? "fence" : false);
  /** How far under the ridden snow the mountain's own drawn snow lies (the page lays the groomed track over it). */
  const digAt = (x, z) => 0.3 * (1 - smooth(T.w + 0.6, T.w + 3.4, Math.abs(rink.locate(x, z, P).off)));
  return { ...T, rink, len, lumps, prof, turnAt, heightAt, blockedAt, digAt };
}
/** The speed (m/s) at a table-top's lip that lands a rider a third of the way down its landing. */
function clearSpeed(up, top, down, h, g = 9.81) {
  const th = Math.atan((1.6 * h) / up), far = top + down * 0.33, drop = h - h * (1 - 0.33) ** 1.6;
  // (x = v cos th t, y = v sin th t − g t² / 2 = −drop at x = far)
  let lo = 4, hi = 45;
  for (let i = 0; i < 40; i++) {
    const v = (lo + hi) / 2, t = far / (v * Math.cos(th)), y = v * Math.sin(th) * t - (g * t * t) / 2;
    y < -drop ? (lo = v) : (hi = v);
  }
  return (lo + hi) / 2;
}
/** The start: one row across the track behind the line, the inside first: [{ n, x, z, heading }]. */
export function motorSlots(rink, n = 8) {
  const P = {};
  return Array.from({ length: n }, (_, k) => {
    rink.at(rink.line - 2.6, -rink.w + 0.95 + (k * (2 * rink.w - 1.9)) / (n - 1), P);
    return { n: k, x: P.x, z: P.z, heading: 0 };
  });
}

/**
 * A rider on their machine on track K (K.heightAt, K.blockedAt, K.rink): the world's own physics under it, and the
 * shape the page and the server know a ride by. `s`: x, y, z, vx, vy, vz, heading, v (m/s ahead), onSnow, air (s in the
 * air), crash (s till they're back on), brake, thr, bars (−1..1), pitch, roll, flip, twist, spin.
 */
export function createMotor({ K, kind = K.motor }) {
  const sled = kind === "sled", M = MOTORS[kind], env = { heightAt: K.heightAt, blocked: K.blockedAt, powderAt: () => 0, surfaceAt: () => "snow" };
  const h = sled ? createSled() : createBike({ spec: SNOWBIKE });
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, v: 0, onSnow: true, rail: null, grabbing: false, air: 0, crash: 0, crashSpin: 0, tuck: 0, brake: 0, thr: 0, edge: 0, push: 0, bars: 0, pitch: 0, roll: 0, flip: 0, twist: 0, spin: 0, sink: 0 };
  const P = {};
  let held = 0;
  const sync = () => {
    const u = (sled ? sledSpeeds(h) : bikeSpeeds(h)).u;
    Object.assign(s, { x: h.x, y: h.y, z: h.z, vx: h.vx, vy: h.vy, vz: h.vz, heading: h.yaw, v: u, onSnow: !h.air, air: h.air ? h.airT : 0, pitch: h.pitch, roll: sled ? h.roll : h.bank, flip: h.air ? h.flip : 0, twist: h.air ? h.twist : 0, spin: h.air ? h.spin : 0, bars: sled ? h.bars : clamp((h.bars ?? 0) / SNOWBIKE.bars, -1, 1), grabbing: Boolean(h.grabbing) });
  };
  const ride = {
    s, h, kind,
    get yaw() {
      return h.yaw;
    },
    place(x, y, z, heading = 0) {
      Object.assign(h, { x, y: K.heightAt(x, z), z, yaw: heading, vx: 0, vy: 0, vz: 0, r: 0, bars: 0, lean: 0, pitch: 0, roll: 0, pv: 0, rv: 0, bank: 0, bv: 0, air: false, airT: 0, crashed: false, rider: true, gy: K.heightAt(x, z), flip: 0, twist: 0, spin: 0, flipV: 0, twistV: 0, spinV: 0, grabbing: false });
      held = 0;
      s.crash = 0;
      sync();
    },
    /** Moved aside (another machine's side against it): x, z m, and that way's speed shared out. */
    nudge(x, z, vx = 0, vz = 0) {
      (h.x += x), (h.z += z), (h.vx += vx), (h.vz += vz);
      if (!h.air) h.y = Math.max(h.y, K.heightAt(h.x, h.z));
      sync();
    },
    /** One step: inp { thr −1..1, steer −1..1 (right +), sport, hop, roll, grab }. Back: what happened. */
    step(dt, inp) {
      const out = [];
      if (s.crash > 0) {
        // thrown off: the machine slides to a stop; then they're back on it, where it lies, pointed down the track
        s.crash -= dt;
        s.crashSpin += dt * 7;
        (sled ? stepSled : stepBike)(h, dt, {}, env);
        if (s.crash <= 0) {
          const p = K.rink.locate(h.x, h.z, P), off = clamp(p.off, -K.rink.w + 1, K.rink.w - 1), at = K.rink.at(p.d, off, P);
          ride.place(at.x, 0, at.z, at.h);
          out.push({ type: "up" });
        }
        sync();
        s.thr = s.tuck = s.brake = 0;
        s.grabbing = false;
        return out;
      }
      // (in the air the gas stays as it left the snow: in the main world a throttle pressed in the air is a flip (air.js),
      // and no jump on a race track is big enough to bring one round; a spin is still the bars')
      const thr = h.air ? held : (held = clamp(inp.thr ?? 0, -1, 1));
      const evs = sled ? stepSled(h, dt, { thr, steer: inp.steer, sport: inp.sport, hop: inp.hop, roll: inp.roll, grab: inp.grab }, env) : stepBike(h, dt, { thr, steer: inp.steer, sprint: inp.sport, hop: inp.hop, roll: inp.roll, grab: inp.grab }, env);
      for (const e of evs) {
        out.push(e);
        if (e.type === "crash") (s.crash = M.down), (s.crashSpin = 0);
        // a fence is netting on poles: it gives, and turns the machine along itself (at the cost of the speed the hit took)
        else if (e.type === "bump" && e.what === "fence") {
          // (and a little back toward the track: the inside of the track is to the left of the way it goes)
          const p = K.rink.locate(h.x, h.z, P), side = Math.sign(p.off), q = K.rink.at(p.d, side * (K.rink.w + 0.12), P), sp = Math.hypot(h.vx, h.vz);
          (h.x = q.x), (h.z = q.z);
          h.yaw = wrap(h.yaw + wrap(q.h + side * 0.2 - h.yaw) * 0.7);
          (h.vx = Math.sin(h.yaw) * sp), (h.vz = Math.cos(h.yaw) * sp);
        }
      }
      sync();
      const down = s.crash > 0; // (thrown off this step: no hand on the gas)
      (s.thr = s.tuck = down ? 0 : Math.max(0, thr)), (s.brake = !down && thr < 0 && s.v > 0.6 && !h.air ? -thr : 0);
      s.grabbing = Boolean(!down && h.air && inp.grab);
      return out;
    },
  };
  return ride;
}
/**
 * The server's bound on a rider's speed: after dt more seconds no faster than this, whatever their page says (the
 * track's push or the engine's power, a landing's slope, a little over).
 */
export function motorBound(v, dt, kind) {
  const M = MOTORS[kind], B = kind === "sled" ? { push: SLED.push, power: SLED.power, mass: SLED.mass } : { push: SNOWBIKE.push, power: SNOWBIKE.power[1], mass: SNOWBIKE.mass };
  return Math.min(M.vMax, v + (Math.min(B.push, B.power / Math.max(v, 3)) / B.mass + 4.5) * dt * 1.1 + 0.05);
}

// --- an NPC's hands ------------------------------------------------------------------------------------------------------
/** How an NPC rides, by level: the side grip it trusts in a turn (g), how much of a jump's speed it carries, how late it brakes, its line's wobble. */
export const MOTOR_LEVELS = {
  easy: { lat: 0.5, pace: 1, brake: 5, wob: 0.9 },
  normal: { lat: 0.72, pace: 1.3, brake: 7, wob: 0.5 },
  hard: { lat: 0.95, pace: 1.7, brake: 9, wob: 0.2 },
};
const NP = {}, NQ = {};
/**
 * An NPC's controls on track K: d { level, lane (m out from the middle it likes), t } (kept by the caller), s its
 * ride's state. It looks ahead down its lane, steers at that, and holds the speed the next turn (or the next jump)
 * will take; out { thr, steer, sport, hop }.
 */
export function motorInput(d, s, K, dt, out = {}) {
  const L = MOTOR_LEVELS[d.level] ?? MOTOR_LEVELS.normal, rink = K.rink, T = K.track, M = MOTORS[K.motor];
  d.t = (d.t ?? 0) + dt;
  d.lane ??= clamp(rink.locate(s.x, s.z, NP).off * 0.8, -rink.w + 3, rink.w - 3); // (the lane it started in, a little toward the middle)
  // in the air it holds what it left the snow with: a throttle pressed in the air is a flip (air.js), and no steer is no spin
  if (!s.onSnow) return (out.steer = 0), (out.thr = d.held ?? 0), (out.sport = true), (out.hop = false), out;
  const p = rink.locate(s.x, s.z, NP), v = Math.max(0, s.v);
  // its line: its lane on the straights, wide in and tight through the middle of a turn
  const look = 7 + v * 0.55, ahead = p.d + look, k = T.turnAt(ahead % rink.len);
  const lane = clamp((d.lane ?? 0) * (1 - 0.6 * k) - k * rink.w * 0.25 + Math.sin(d.t * 0.7 + (d.lane ?? 0)) * L.wob + (d.aside ?? 0), -rink.w + 1.4, rink.w - 1.4);
  const q = rink.at(ahead, lane, NQ), want = Math.atan2(q.x - s.x, q.z - s.z), err = wrap(want - s.heading);
  out.steer = clamp(-err * 2.4, -1, 1); // (a right steer lowers the heading)
  // its speed: what the turn ahead holds (the berm helps), what the next kicker wants, else flat out
  let top = M.top;
  for (const far of [6, 16, 28, 42]) {
    const kk = T.turnAt((p.d + far) % rink.len);
    if (kk > 0.05) top = Math.min(top, Math.sqrt(L.lat * M.lat * 9.81 * (rink.R + lane) * (1 + 0.5 * kk)) + far * 0.22 * (L.brake / 7));
  }
  for (const J of T.lumps) {
    if (J.kind !== "table") continue;
    const to = (((J.d + J.up - p.d) % rink.len) + rink.len) % rink.len; // (m to its lip)
    if (to < 40) top = Math.min(top, J.v * L.pace + to * 0.1);
  }
  if (d.home) top = 0; // (home: it rolls to a stop on the track)
  const over = v - top;
  d.held = out.thr = d.home ? (v > 0.8 ? -1 : 0) : over > 2.5 ? -1 : over > 0.4 ? 0 : 1;
  out.sport = true;
  out.hop = false;
  return out;
}
