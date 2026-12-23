// Send Skiing's ski jump (UNIVERSE.md §4 "Send Skiing"), as pure maths (no three.js, no DOM): the in-run, the
// take-off, the flight and the landing on a jump hill (courses.js JUMPS, K.hill), and a jump's points. The server
// (game/meta/skiing.mjs), the page (skiing/main.js), the NPCs (skiing/npc.js) and node tests all use these.
//
// The skis are Sendy Universe's own (meta/ski/ride.js, untouched): gravity and the snow take you down the in-run and
// off the table's end, and its landing decides whether you stand. What a jump hill adds:
// - the in-run: you ride its track in a tuck; nothing to steer;
// - the take-off: Space on the table. The nearer its end the better (an early one starts your arc early; after the end
//   there's no table to push off);
// - the flight: W holds the V, which carries you (lift, and less drag); the air does nothing else (no spins or flips);
// - the landing: S just before you touch down is a telemark. Landed still in the V, or with none, costs style.
// A jump's points: 60 at the K point, `perM` a metre over or under it, and three judges' style (20 each at most).
import { clamp } from "../helpers.js";

const wrapPi = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/**
 * `pop`: m/s the take-off adds, off the table along the snow's normal (half of it, straight up, if it comes within
 * `late` s after the table's end). `leanUp`, `leanDown`: how fast you fold into
 * the V and out of it (/s). `lift`: m/s² up per (m/s across)² at a full V; `drag`: 1/m across, at a full V (`open`
 * times it standing up). `tele`: a telemark is S first pressed between these many seconds before touchdown. `over`: the most past the hill size the server counts, and `vh` the
 * fastest across the ground it believes a flight (m/s).
 */
export const HILL = { pop: 2.2, late: 0.12, leanUp: 3, leanDown: 5, lift: 0.0098, drag: 0.0014, open: 2.2, tele: [0.05, 0.75], over: 1.03, vh: 24.5 };
export const createJump = () => ({ phase: "inrun", lean: 0, popZ: null, air: 0, teleAt: null, d: null, tele: false, crash: false, leanAt: 0, n: [0, 1, 0], pass: { steer: 0, fwd: 0, jump: false, grab: false } });

/**
 * One step of a jumper's skis on hill K. `inp`: { fwd (1 the V, −1 the telemark), jump (the take-off) }. Back: the
 * step's events (ride.step's own), and when the jump lands one more: { type: "jumped", d, tele, crash, lean }.
 */
export function jumpStep(ride, J, K, dt, inp) {
  const s = ride.s, H = K.hill, p = J.pass;
  p.jump = p.grab = false;
  // down the middle of the track (and of the out-run)
  const look = 8, err = wrapPi(Math.atan2(K.cx(s.z + look) - s.x, look) - s.heading);
  p.steer = clamp(-err * 2.4, -1, 1);
  if (J.phase === "inrun") {
    p.fwd = 1;
    if (inp.jump && s.onSnow && J.popZ == null && s.z >= H.lip - H.table && s.z <= H.lip + 0.3) {
      const n = K.normalAt(s.x, s.z, J.n);
      (s.vx += n[0] * HILL.pop), (s.vy += n[1] * HILL.pop), (s.vz += n[2] * HILL.pop);
      J.popZ = s.z;
    }
  } else if (J.phase === "flight") {
    p.steer = p.fwd = 0;
    if (inp.jump && J.popZ == null && J.air < HILL.late) (s.vy += HILL.pop * 0.5), (J.popZ = s.z); // (late: half a push)
    const tele = inp.fwd < -0.3;
    if (tele && J.teleAt == null) J.teleAt = J.air;
    const want = inp.fwd > 0.3 && J.teleAt == null ? 1 : 0;
    J.lean = clamp(J.lean + (want > J.lean ? HILL.leanUp : -HILL.leanDown) * dt, 0, 1);
  } else p.fwd = s.z > K.L ? Math.min(0, inp.fwd) : Math.hypot(s.vx, s.vz) < 6 ? 1 : 0; // (the out-run: a push if you've stopped short; you may brake once you're over the line)
  const evs = ride.step(dt, p);
  if (J.phase === "inrun" && !s.onSnow && s.z > H.lip - H.table - 1) (J.phase = "flight"), (J.air = 0);
  else if (J.phase === "flight") {
    if (!s.onSnow) {
      // the V: lift, and the air's drag (ride.js's own air has neither)
      J.air += dt;
      const vh = Math.hypot(s.vx, s.vz), k = Math.max(0, 1 - HILL.drag * (HILL.open + (1 - HILL.open) * J.lean) * vh * dt);
      s.vy += HILL.lift * J.lean * vh * vh * dt;
      (s.vx *= k), (s.vz *= k);
    } else if (s.z < H.lip) J.phase = "inrun"; // (an early take-off came down on the table: off its end with no push)
    else {
      J.phase = "out";
      J.d = Math.round(H.distAt(s.z) * 2) / 2;
      J.crash = evs.some((e) => e.type === "crash");
      J.tele = J.teleAt != null && J.air - J.teleAt >= HILL.tele[0] && J.air - J.teleAt <= HILL.tele[1];
      J.leanAt = J.lean;
      evs.push({ type: "jumped", d: J.d, tele: J.tele, crash: J.crash, lean: J.lean });
    }
  }
  return evs;
}
/**
 * Three judges' style for a landing ({ tele, lean (over 0.5: still in the V), crash }): 20 each at most; a telemark
 * is worth 3 a judge, standing up out of the V 1.5, a fall costs most of it. `seed`: who and which race (the
 * judges differ by half a point).
 */
export function styleOf({ tele = false, lean = 0, crash = false } = {}, seed = 0) {
  let sum = 0;
  for (let j = 0; j < 3; j++) {
    const own = ((((seed >>> (j * 5)) & 3) % 3) - 1) * 0.5;
    sum += clamp(crash ? 8 + own : 16 + (tele ? 3 : 0) - (lean > 0.5 ? 1.5 : 0) + own, 0, 20);
  }
  return Math.round(sum);
}
/** A jump's points on hill H (K.hill): 60 at the K point, `perM` a metre from it, and the style. Never under 0. */
export const jumpPoints = (H, d, style) => Math.max(0, Math.round(60 + (d - H.k) * H.perM + style));
/** The judges' seed for racer `id` in race `n`. */
export const judgeSeed = (n, id) => (Math.imul(n | 0, 2654435761) ^ Math.imul((id | 0) + 77, 40503)) >>> 0;
/**
 * The server's record of a jump, from the moves it keeps (a move every 0.1 s: { z, t (ms), f (flags: 1 in the air,
 * 2 down, 4 in the V, 8 the telemark) }): the flight, where it came down, how.
 */
export const createFlight = () => ({ n: 0, first: null, last: null, land: null, teleT: null, lean: false, crash: false, claim: null });
/** The flags a jumper's move carries (1 in the air, 2 down, 4 in the V (on the snow: tucked), 8 the telemark (on the snow: braking)). */
export const jumpFlags = (s, J) => (s.onSnow ? 0 : 1) | (s.crash > 0 ? 2 : 0) | ((J.phase === "flight" ? J.lean > 0.5 : s.tuck > 0.5) ? 4 : 0) | ((J.phase === "flight" ? J.teleAt != null : s.brake > 0.5) ? 8 : 0);
export function flightMove(F, H, m) {
  if (F.land) {
    if (m.f & 2 && m.t - F.land.t < 1500) F.crash = true;
  } else if (m.f & 1 && m.z > H.lip - H.table - 2) {
    F.n++;
    F.first ??= m;
    F.last = m;
    F.lean = Boolean(m.f & 4);
    if (m.f & 8) F.teleT ??= m.t;
  } else if (F.n && m.z > H.lip) (F.land = m), (F.crash = Boolean(m.f & 2));
}
/**
 * What the record makes of the jump: { d, tele, lean, crash } (d null: no jump). The distance is the page's own
 * (`claim`) if it lies between the last move in the air and the first on the snow, half a metre either way, and never
 * more than `over` times the hill's size, nor than `vh` m/s across the ground would carry a flight that long.
 */
export function flightJudge(F, H) {
  if (!F.land || !F.last) return { d: null, tele: false, lean: false, crash: false };
  const lo = H.distAt(F.last.z) - 0.5, hi = H.distAt(F.land.z) + 0.5, before = F.teleT == null ? -1 : (F.land.t - F.teleT) / 1000;
  // (and never further than a flight that long could have gone across the ground)
  const reach = H.distAt(F.first.z + HILL.vh * ((F.land.t - F.first.t) / 1000 + 0.25));
  const d = Math.round(Math.max(0, Math.min(H.hs * HILL.over, reach, clamp(F.claim ?? lo + 0.5, lo, hi))) * 2) / 2;
  return { d, tele: before >= HILL.tele[0] - 0.05 && before <= HILL.tele[1] + 0.25, lean: F.lean, crash: F.crash };
}
