// How a Sendling moves in a game (the shared standard for every sport, UNIVERSE.md §4 "Send Sports"): no clips, no bones.
// Each frame it works out where the body, both feet and both hands are from what the athlete is doing, and everything
// meets what it touches:
//   feet     planted where they land and left there while the body goes over them, the next step placed ahead by the pace
//            (cadence and stride length both grow with it), heel first, off the toes; a skater's glide and push instead
//   body     leans into its own acceleration on springs (a sprint, a stop, a cut, a shoulder charge all show), sinks and
//            rises with the stride, squashes a little when it lands
//   hands    swing against the legs, or go to the ball, the grip of a bat, a racket, a stick or a putter, and stay on it
//   limbs    bend at the knee and the elbow between the joint and the hand or foot (a rubber hose: draw.js)
//   eyes     on the ball
// A strike (a kick, a swing, a throw) is timed so that the foot, the bat or the hand meets the ball at the moment the
// rules let it go; `pre` (how soon a strike the page already knows of begins) winds it up just before.
//
//   const M = createMotion(seed);   stepMotion(M, now, dt)   → M.body { m }, M.limb[4] { a, b, c }, M.shoe[2], M.mitt[2], M.gear
//   `now`: { x, y, z, ry, air, sport, anim, act, pre, wind, ball, bv, own, over, held, guard, gear, gk, joy, dive, plate, crouch }
// Its own three.js maths only (no DOM, no scene): tested in meta/test/athlete.test.mjs. +x is the Sendling's left as it
// faces +z; index 0 is that side, 1 the other.
import * as THREE from "three";
import { clamp } from "../../helpers.js";

const V3 = THREE.Vector3;
/** The body's joints (m, a 1.8 m Sendling; the model's own), how high an athlete stands on their legs, and their limbs' lengths. */
export const RIG = { hip: [0.2, 0.43, 0], shoulder: [0.43, 0.88, 0.02], raise: 0.09, ankle: 0.13, leg: 0.4, arm: 0.54, reach: 0.98, stride: 0.8 };
const SIDE = [1, -1], TAU = Math.PI * 2;
const sat = (u) => clamp(u, 0, 1), mix = (a, b, k) => a + (b - a) * k, ease = (u) => ((u = sat(u)), u * u * (3 - 2 * u));
const bump = (u) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// --- pace → stride --------------------------------------------------------------------------------------------------
/** Strides (two steps) a second at `v` m/s. */
export const cadence = (v) => 1 + 1.95 * (1 - Math.exp(-v / 3.2));
/** The share of a stride each foot is on the ground: over half walking, under a third at a sprint. */
export const duty = (v) => mix(0.62, 0.3, ease(v / 6.5));

// --- springs --------------------------------------------------------------------------------------------------------
const spring = () => ({ x: 0, v: 0 });
/** A damped spring toward `to` (w rad/s, z its damping), safe at any frame time. */
export function stepSpring(s, to, w, z, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
  for (let i = 0; i < n; i++) (s.v += (w * w * (to - s.x) - 2 * z * w * s.v) * h), (s.x += s.v * h);
  return s.x;
}

export function createMotion(seed = 0) {
  const limb = () => ({ a: new V3(), b: new V3(), c: new V3() });
  const foot = () => ({ p: new V3(), yaw: 0, pitch: 0, swing: false, u: 0, dur: 0.24, from: new V3(), own: true });
  const part = () => ({ pos: new V3(), quat: new THREE.Quaternion() });
  return {
    seed, live: false, t: seed * 1.71, x: 0, y: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0, speed: 0, phase: (seed * 0.37) % 1, amp: 0,
    lean: spring(), roll: spring(), twist: spring(), drop: spring(), squash: spring(), air: 0, foot: [foot(), foot()], kick: 1, flat: 0,
    hand: [{ p: new V3(), w: 0, at: new V3() }, { p: new V3(), w: 0, at: new V3() }],
    body: { pos: new V3(), quat: new THREE.Quaternion(), scale: new V3(1, 1, 1), m: new THREE.Matrix4() },
    limb: [limb(), limb(), limb(), limb()], shoe: [part(), part()], mitt: [part(), part()], gaze: [0, 0], blink: 0, winkAt: 1 + ((seed * 1.7) % 3), stepped: 0,
    gear: { on: false, pos: new V3(), dir: new V3(0, 1, 0), face: new V3(0, 0, 1), p: new V3(), d: new V3(0, 1, 0), f: new V3(0, 0, 1), hold: 0 },
  };
}

// what the action asks for this frame (reused)
const T = {
  lean: 0, roll: 0, twist: 0, drop: 0, squash: 0, wide: 0, lift: 0, run: 1, quick: 0,
  h: [new V3(), new V3()], hk: [16, 16], hw: [0, 0], hat: [new V3(), new V3()],
  fw: [0, 0], fat: [new V3(), new V3()], fp: [0, 0], g: null, gp: new V3(), gd: new V3(), gf: new V3(), gk: 26, two: 0,
};
const E = new THREE.Euler(), inv = new THREE.Matrix4();
const A = new V3(), B = new V3(), C = new V3(), D = new V3(), P = new V3(), PIVOT = new V3(0, 0.55, 0);

export function stepMotion(M, m, dtRaw) {
  const dt = clamp(dtRaw, 1e-4, 0.1), ry = m.ry, cy = Math.cos(ry), sy = Math.sin(ry);
  M.t += dt;
  // --- how it goes: velocity and acceleration, smoothed (snapshots come 15 to 30 times a second) ---
  let rx = (m.x - M.x) / dt, rz = (m.z - M.z) / dt;
  if (!M.live || Math.hypot(m.x - M.x, m.z - M.z) > 2.5) {
    // (new, or put somewhere else: stood there, feet under it)
    (rx = rz = 0), (M.vx = M.vz = M.ax = M.az = 0), (M.live = true);
    for (const [i, f] of M.foot.entries()) f.p.set(m.x + SIDE[i] * 0.2 * cy, m.y, m.z - SIDE[i] * 0.2 * sy), (f.yaw = ry), (f.swing = false), (f.pitch = 0);
    for (const [i, h] of M.hand.entries()) h.p.set(SIDE[i] * 0.7, 0.58, 0.08), (h.w = 0);
  }
  const kv = 1 - Math.exp(-dt * 15), ka = 1 - Math.exp(-dt * 9), ovx = M.vx, ovz = M.vz;
  M.vx += (rx - M.vx) * kv;
  M.vz += (rz - M.vz) * kv;
  M.ax += ((M.vx - ovx) / dt - M.ax) * ka;
  M.az += ((M.vz - ovz) / dt - M.az) * ka;
  (M.x = m.x), (M.y = m.y), (M.z = m.z);
  const v = (M.speed = Math.hypot(M.vx, M.vz)), vf = M.vx * sy + M.vz * cy, vs = M.vx * cy - M.vz * sy, af = M.ax * sy + M.az * cy, as = M.ax * cy - M.az * sy;
  const air = Math.max(0, m.air ?? 0), flying = air > 0.06, skating = m.sport === "hockey" && !m.gk, moving = v > 0.4;
  const run = sat(v / 7);
  M.amp += ((moving && !flying ? 0.35 + 0.65 * run : 0) - M.amp) * (1 - Math.exp(-dt * 9));
  const cad = skating ? 0.62 + 0.09 * v : cadence(v), dc = skating ? 0.62 : duty(v);
  if (moving && !flying) M.phase = (M.phase + cad * dt) % 1;
  const arm = (i) => Math.sin(TAU * (M.phase + (i ? 0.5 : 0) + 0.5 - dc / 2)); // (against the leg on its side)

  // --- the plain way of going, then the sport's own ---
  Object.assign(T, { lean: clamp(0.017 * vf + 0.024 * af, -0.42, 0.5), roll: clamp(-0.026 * as - 0.006 * vs, -0.42, 0.42), twist: 0.13 * M.amp * Math.sin(TAU * M.phase), drop: 0, squash: 0, wide: 0, lift: 0, run: 1, quick: 0, g: null, gk: 26, two: 0 });
  const breath = Math.sin(M.t * 1.9 + M.seed) * 0.012;
  for (const i of [0, 1]) {
    const s = SIDE[i], a = arm(i) * M.amp;
    T.h[i].set(s * (0.7 - 0.14 * Math.max(0, a)), 0.57 + breath + 0.1 * M.amp + 0.24 * Math.max(0, a) + 0.05 * Math.max(0, -a), 0.09 + 0.46 * a);
    (T.hk[i] = 20), (T.hw[i] = 0), (T.fw[i] = 0), (T.fp[i] = 0);
  }
  if (flying) {
    for (const i of [0, 1]) T.h[i].set(SIDE[i] * 0.72, 0.95, 0.1);
    T.lift = 1;
  }
  const loc = (out, x, y, z) => out.set(m.x + x * cy + z * sy, m.y + y, m.z - x * sy + z * cy);
  const toLocal = (w, out) => out.set((w.x - m.x) * cy - (w.z - m.z) * sy, w.y - m.y, (w.x - m.x) * sy + (w.z - m.z) * cy);
  const now = { M, m, v, vf, vs, run, air, flying, moving, loc, toLocal, dt, ball: m.ball ? toLocal(m.ball, B).clone() : null };
  (PLAY[m.sport] ?? PLAY.none)(now);
  if (m.joy) cheer(now);

  // --- the body: springs, the stride's rise and fall, about the hips ---
  const stiff = T.quick ? 26 : 13;
  const lean = stepSpring(M.lean, T.lean, stiff, 0.78, dt), roll = stepSpring(M.roll, T.roll, stiff, 0.78, dt), twist = stepSpring(M.twist, T.twist, T.quick ? 34 : 18, 0.85, dt);
  // (come down from a jump: the knees take it)
  if (M.air > 0.12 && air <= 0.06) (M.drop.v -= 1.5), (M.squash.v -= 1.6);
  M.air = air;
  const drop = stepSpring(M.drop, T.drop - 0.035 * run * T.run, 16, 0.7, dt), sq = stepSpring(M.squash, T.squash, 20, 0.45, dt);
  const beat = Math.cos(2 * TAU * (M.phase - dc / 2)), bob = skating ? 0.012 * beat : -(0.012 + 0.05 * run) * M.amp * beat;
  const S = M.body;
  S.quat.setFromEuler(E.set(lean, ry + twist, roll, "YXZ"));
  const stretch = clamp(1 + sq - 0.02 * M.amp * beat * run, 0.82, 1.16);
  S.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
  // turned about the hips, which stay over the feet
  S.pos.copy(PIVOT).multiply(S.scale).applyQuaternion(S.quat).negate();
  S.pos.add(P.set(m.x, m.y + PIVOT.y + RIG.raise + bob + drop + air, m.z));
  S.m.compose(S.pos, S.quat, S.scale);

  // --- the feet ---
  M.stepped = 0;
  const hipW = RIG.hip[0] * (0.92 - 0.35 * run) + 0.02 + T.wide;
  for (const [i, f] of M.foot.entries()) {
    const s = SIDE[i], ph = (M.phase + i * 0.5) % 1;
    if (flying || T.lift) {
      // in the air: they hang under the hips, one a little ahead
      loc(A, s * 0.19, air * 0.92, (i ? 0.1 : -0.12) - 0.02 * vf);
      f.p.lerp(A, 1 - Math.exp(-dt * 16));
      (f.swing = true), (f.own = false), f.from.copy(f.p), (f.u = 0.5), (f.pitch = mix(f.pitch, 0.5, 1 - Math.exp(-dt * 12))), (f.yaw = ry);
    } else if (skating && moving) {
      // a skater's foot runs with them: it glides under the hip, then pushes out and back, and comes in low over the ice
      const push = ease((ph - 0.3) / 0.32), back = ph > 0.62 ? ease((ph - 0.62) / 0.38) : 0, out = push * (1 - back);
      loc(A, s * (hipW * 0.8 + 0.42 * out * T.run), 0.09 * bump((ph - 0.62) / 0.38), 0.14 - 0.5 * out + (vf < 0 ? 0.1 : 0));
      f.p.lerp(A, 1 - Math.exp(-dt * 26));
      (f.yaw = ry + s * 0.5 * out), (f.pitch = 0.35 * bump((ph - 0.55) / 0.3)), (f.swing = false), (f.own = true);
      if (M.wasPh?.[i] > ph) M.stepped |= 1 << i;
    } else if (moving) {
      const on = ph < dc;
      if (on) {
        if (f.swing) (f.swing = false), (f.p.y = m.y), (M.stepped |= 1 << i);
        // over the planted foot: down from the heel, then up off the toes
        const u = ph / dc;
        f.pitch = u < 0.18 ? -0.32 * (1 - u / 0.18) * run : u > 0.55 ? 0.95 * ease((u - 0.55) / 0.45) * (0.35 + 0.65 * run) : 0;
        // (a foot the body has left too far behind lets go of the ground rather than stretch)
        A.set(m.x - f.p.x, 0, m.z - f.p.z);
        const far = A.length() - RIG.stride;
        if (far > 0) f.p.addScaledVector(A.normalize(), far);
      } else {
        if (!f.swing) (f.swing = true), f.from.copy(f.p), (f.own = true);
        const u = (ph - dc) / (1 - dc), left = (1 - ph) / cad, ahead = left + dc / cad / 2;
        // where it will land: under the hip at the middle of its time on the ground
        loc(C, s * hipW, 0, 0.03);
        (C.x += M.vx * ahead), (C.z += M.vz * ahead);
        const k = ease(u), h = (0.07 + 0.3 * run) * Math.sin(Math.PI * Math.pow(u, 0.72));
        f.p.set(mix(f.from.x, C.x, k), m.y + h + mix(f.from.y - m.y, 0, k), mix(f.from.z, C.z, k));
        f.pitch = mix(mix(0.95, 0.25, ease(u * 1.6)), -0.32, ease((u - 0.45) / 0.55)) * (0.3 + 0.7 * run);
      }
      f.yaw += wrap(ry + s * 0.1 * (1 - run) - f.yaw) * (1 - Math.exp(-dt * (on ? 5 : 18)));
    } else {
      // stood: a foot too far from its place steps back to it, one at a time
      loc(C, s * (hipW + 0.03), 0, i ? -0.03 : 0.05);
      const other = M.foot[1 - i], off = Math.hypot(C.x - f.p.x, C.z - f.p.z), yaw = ry + s * 0.16;
      if (f.swing) {
        f.u = Math.min(1, f.u + dt / 0.2);
        const k = ease(f.u);
        f.p.set(mix(f.from.x, C.x, k), m.y + 0.09 * Math.sin(Math.PI * f.u) + mix(f.from.y - m.y, 0, k), mix(f.from.z, C.z, k));
        (f.pitch = 0.4 * bump(f.u)), (f.yaw += wrap(yaw - f.yaw) * k);
        if (f.u >= 1) (f.swing = false), (f.p.y = m.y), (f.pitch = 0), (M.stepped |= 1 << i);
      } else if (!other.swing && (off > 0.13 || Math.abs(wrap(yaw - f.yaw)) > 0.45)) (f.swing = true), (f.u = 0), f.from.copy(f.p);
      else (f.pitch *= Math.exp(-dt * 14)), (f.p.y += (m.y - f.p.y) * (1 - Math.exp(-dt * 20)));
    }
    (M.wasPh ??= [0, 0])[i] = ph;
  }
  // the legs and shoes: a foot the action has a place for (a kick, a slide) goes there
  for (const i of [0, 1]) {
    const f = M.foot[i], s = SIDE[i], L = M.limb[2 + i], shoe = M.shoe[i], w = T.fw[i];
    L.a.set(s * RIG.hip[0], RIG.hip[1], RIG.hip[2]).applyMatrix4(S.m);
    A.copy(f.p).lerp(T.fat[i], w);
    if (A.y < m.y) A.y = m.y;
    // (no further than a leg goes)
    D.copy(A).sub(L.a);
    const most = 1.02;
    if (D.length() > most) A.copy(L.a).add(D.setLength(most));
    const pitch = mix(f.pitch, T.fp[i], w), yaw = f.yaw + wrap(ry + twist - f.yaw) * w;
    shoe.quat.setFromEuler(E.set(pitch, yaw, 0, "YXZ"));
    // (it tips about its toes or its heel, not its middle)
    B.set(0, 0, pitch > 0 ? 0.15 : -0.1);
    C.copy(B).applyQuaternion(shoe.quat);
    shoe.pos.set(Math.sin(yaw) * B.z - C.x, -C.y, Math.cos(yaw) * B.z - C.z).add(A);
    L.b.set(0, RIG.ankle, -0.015).applyQuaternion(shoe.quat).add(shoe.pos);
    bend(L, RIG.leg, C.set(s * 0.22, 0.12, 1).applyQuaternion(S.quat), 1.7);
  }

  // --- the hands (and what they hold) ---
  gearStep(M, dt, loc);
  for (const i of [0, 1]) {
    const h = M.hand[i], s = SIDE[i], L = M.limb[i], mitt = M.mitt[i];
    h.p.lerp(T.h[i], 1 - Math.exp(-dt * T.hk[i]));
    outOf(h.p);
    L.a.set(s * RIG.shoulder[0], RIG.shoulder[1], RIG.shoulder[2]).applyMatrix4(S.m);
    A.copy(h.p).applyMatrix4(S.m);
    if (T.hw[i] > 0) h.at.copy(T.hat[i]);
    h.w += (T.hw[i] - h.w) * (1 - Math.exp(-dt * (T.hw[i] > h.w ? 34 : 14)));
    if (h.w > 0.002) A.lerp(h.at, h.w);
    D.copy(A).sub(L.a);
    if (D.length() > RIG.reach) A.copy(L.a).add(D.setLength(RIG.reach));
    // (never through the body)
    A.applyMatrix4(inv.copy(S.m).invert());
    if (h.w < 0.5 && !T.g) outOf(A);
    if (A.y < 0.1) A.y = 0.1;
    A.applyMatrix4(S.m);
    if (A.y < m.y + 0.1) A.y = m.y + 0.1;
    mitt.pos.copy(A);
    // the mitten points on from the forearm; the limb ends inside it
    bend(L.b.copy(A) && L, RIG.arm, C.set(s * 0.55, -0.5, -0.62).applyQuaternion(S.quat), 1.55);
    D.copy(A).sub(L.c);
    if (D.lengthSq() < 1e-6) D.set(s, 0, 0);
    D.normalize();
    mitt.quat.setFromUnitVectors(B.set(s, 0, 0), D);
    L.b.addScaledVector(D, -0.05);
  }
  // --- the eyes: on the ball ---
  let gx = 0, gy = 0;
  if (m.look ?? m.ball) {
    A.copy(m.look ?? m.ball).applyMatrix4(inv.copy(S.m).invert());
    const d = Math.hypot(A.x, A.z, A.y - 1.05) || 1;
    if (A.z > -0.3 * d) (gx = clamp((A.x / d) * 1.4, -1, 1)), (gy = clamp(((A.y - 1.05) / d) * 1.4, -1, 1));
  }
  const kg = 1 - Math.exp(-dt * 14);
  M.gaze[0] += (gx - M.gaze[0]) * kg;
  M.gaze[1] += (gy - M.gaze[1]) * kg;
  // (a blink every few seconds, each to their own)
  if (M.t > M.winkAt + 0.16) M.winkAt = M.t + 1.6 + 3.4 * Math.abs(Math.sin(M.t * 12.9 + M.seed));
  M.blink = bump((M.t - M.winkAt) / 0.16);
  return M;
}

/** A limb's bend: where its middle goes, so a limb `len` long reaches from a to b, bowed toward `way`. */
function bend(L, len, way, round) {
  D.copy(L.b).sub(L.a);
  const d = D.length() || 1e-4;
  way.addScaledVector(D, -way.dot(D) / (d * d)); // (square to the limb)
  const k = way.length();
  L.c.copy(L.a).add(L.b).multiplyScalar(0.5);
  if (k > 1e-4) L.c.addScaledVector(way, ((Math.sqrt(Math.max(0, len * len - d * d)) * 0.5 + 0.012) * round) / k);
}
/** A point (the body's frame) out of the round body: an egg a mitten's width bigger. */
function outOf(p) {
  const y = (p.y - 0.94) / 0.8, x = p.x / 0.635, z = p.z / 0.635, r = Math.hypot(x, y, z);
  if (r >= 1 || r < 1e-4) return;
  const flat = Math.hypot(x, z), want = Math.sqrt(Math.max(0, 1 - y * y));
  if (flat > 1e-3) (p.x *= want / flat), (p.z *= want / flat);
  else p.z = 0.635 * want;
}
/** What's in the hands: its grip and its way (the athlete's own frame), eased, and the hands put on it. */
function gearStep(M, dt, loc) {
  const g = M.gear;
  g.on = Boolean(T.g);
  if (!T.g) return void (g.hold = 0);
  const k = g.hold ? 1 - Math.exp(-dt * T.gk) : 1;
  g.hold = 1;
  g.p.lerp(T.gp, k);
  g.d.lerp(A.copy(T.gd).normalize(), k).normalize();
  g.f.lerp(A.copy(T.gf), k);
  loc(g.pos, g.p.x, g.p.y, g.p.z);
  const turn = (v, out) => (loc(out, v.x, v.y, v.z), loc(B, 0, 0, 0), out.sub(B));
  turn(g.d, g.dir);
  turn(g.f, g.face);
  g.face.addScaledVector(g.dir, -g.face.dot(g.dir));
  if (g.face.lengthSq() < 1e-4) g.face.set(0, 1, 0).addScaledVector(g.dir, -g.dir.y);
  g.face.normalize();
  const [one, two, a, b] = T.g; // [the hand at the grip, the other, how far up each holds]
  T.hat[one].copy(g.pos).addScaledVector(g.dir, a);
  T.hw[one] = 1;
  if (two != null) T.hat[two].copy(g.pos).addScaledVector(g.dir, b), (T.hw[two] = T.two);
}

// --- what each sport asks of the body ---------------------------------------------------------------------------------
const hand = (i, x, y, z, k = 20) => (T.h[i].set(x, y, z), (T.hk[i] = k));
const put = (i, at, w = 1) => (T.hat[i].copy(at), (T.hw[i] = w));
/** Both hands on a ball at `b` (the athlete's frame), radius r. */
function holdBall(o, b, r, w = 1) {
  for (const i of [0, 1]) put(i, o.loc(A, b.x + SIDE[i] * (r + 0.085), b.y - 0.02, b.z - 0.03), w);
}
const footAt = (o, i, x, y, z, w = 1, pitch = 0) => (o.loc(T.fat[i], x, y, z), (T.fw[i] = Math.max(T.fw[i], w)), (T.fp[i] = pitch));
/** The two hands of a runner who has the ball at their feet, or is on guard: out for balance. */
const balance = (o, k = 1) => [0, 1].forEach((i) => (T.h[i].x += SIDE[i] * 0.1 * k, (T.h[i].y += 0.12 * k)));

/**
 * A kick (t: s since the rules let the ball go, negative just before): the foot drawn back, through the ball where it
 * lies, and up after it, off the other foot, the arms against it. p: how hard (0 … 1).
 */
function kick(o, t, p, wind = 0) {
  const { M, m } = o, i = M.kick, s = SIDE[i], b = o.ball;
  const at = b && t < 0.05 && Math.hypot(b.x, b.z) < 1.3 && b.y < 0.8 ? M.at?.copy(b) ?? (M.at = b.clone()) : M.at ?? (M.at = new V3(s * 0.08, 0.11, 0.6));
  T.quick = 1;
  if (t < 0) {
    // drawn back: the heel up behind, hips open, the far arm forward
    const k = Math.max(wind, ease(1 + t / 0.12));
    footAt(o, i, s * 0.26, 0.2 + 0.26 * k, -0.2 - 0.42 * k, k, 0.9 * k);
    (T.twist = s * -0.5 * k), (T.lean = 0.16 + 0.1 * k), (T.roll = s * 0.12 * k), (T.drop = -0.05 * k);
    hand(1 - i, -s * 0.72, 0.98, 0.42 * k, 26), hand(i, s * 0.86, 0.9, -0.36 * k, 26);
    return;
  }
  if (t > 0.52) return void (M.at = null);
  const hit = 0.045, thr = 0.2;
  if (t < hit) {
    const k = ease(t / hit);
    footAt(o, i, mix(s * 0.22, at.x, k), mix(0.3, Math.max(0.03, at.y - 0.1), k), mix(-0.3, at.z - 0.13, k), 1, mix(0.8, 0.35, k));
  } else if (t < thr) {
    const k = ease((t - hit) / (thr - hit));
    footAt(o, i, mix(at.x, -s * 0.1, k), Math.max(0.03, at.y - 0.1) + (0.24 + 0.52 * p) * k * k, mix(at.z - 0.13, 0.82 + 0.1 * p, k), 1, mix(0.35, -0.5, k));
  } else footAt(o, i, -s * 0.06, 0.16 + 0.5 * p, 0.74, 1 - ease((t - thr) / 0.26), -0.45);
  const k = 1 - ease((t - 0.16) / 0.34);
  (T.twist = s * 0.55 * k * (0.5 + 0.5 * p)), (T.lean = -0.24 * k * (0.4 + 0.6 * p)), (T.roll = s * 0.1 * k), (T.squash = 0.04 * k);
  hand(1 - i, -s * 0.86, 1.0, -0.3 * k, 28), hand(i, s * 0.7, 0.92, 0.42 * k, 28);
}

/** A goalkeeper's dive to `way` (+1 their left): off the near foot, both hands to the ball, down along the side, and up again. */
function dive(o, t, way) {
  const { m } = o, u = sat(t / 0.34), up = ease((t - 0.62) / 0.4), k = ease(u) * (1 - up);
  T.quick = 1;
  (T.roll = -way * 1.42 * k), (T.lean = 0.12 * k), (T.twist = -way * 0.15 * k);
  T.drop = 0.42 * bump(t / 0.42) - 0.2 * ease((t - 0.2) / 0.22) * (1 - up);
  const near = way > 0 ? 0 : 1;
  for (const i of [0, 1]) {
    if (o.ball && Math.hypot(o.ball.x, o.ball.z) < 1.9 && t < 0.5) put(i, o.loc(A, o.ball.x, o.ball.y + (i === near ? -0.1 : 0.12), o.ball.z), k);
    else hand(i, SIDE[i] * 0.2, 1.75, 0.3, 26);
  }
  footAt(o, near, -way * 0.5, 0.06 + 0.12 * k, -0.05, k, 0.7);
  footAt(o, 1 - near, -way * 0.72, 0.3 * bump(t / 0.6) + 0.1, 0.12, k, 0.9);
}
/** A slide along the ground, the leading leg out, or a quick jab with the foot. */
function tackle(o, t, long) {
  const { M } = o, i = M.kick, s = SIDE[i];
  T.quick = 1;
  if (!long) {
    const k = bump(t / 0.34);
    footAt(o, i, s * 0.05, 0.05, 0.3 + 0.5 * k, k, -0.25);
    (T.lean = -0.08), (T.drop = -0.1 * k), balance(o);
    return;
  }
  const k = ease(t / 0.14) * (1 - ease((t - 0.62) / 0.28));
  (T.lean = -0.95 * k), (T.roll = s * 0.24 * k), (T.drop = -0.36 * k), (T.twist = s * 0.2 * k);
  footAt(o, i, s * 0.06, 0.04, 0.98, k, -0.55);
  footAt(o, 1 - i, -s * 0.2, 0.03, 0.42, k, 0.2);
  hand(1 - i, -s * 0.62, 0.72, -0.62, 26), hand(i, s * 0.82, 1.25, 0.2, 26);
}
/** Won it, scored it: up and down with both hands in the air (each their own way). */
function cheer(o) {
  const { M } = o, w = M.t * 2.7 + M.seed * 2.1, hop = Math.max(0, Math.sin(w)), kind = Math.floor(M.seed * 7) % 3;
  if (o.v > 3.2) return void [0, 1].forEach((i) => hand(i, SIDE[i] * 0.62, 1.52 + 0.1 * hop, 0.06, 14)); // (running with it)
  (T.drop = 0.3 * hop - 0.05), (T.squash = 0.06 * hop), (T.lift = hop > 0.12 ? 1 : 0), (T.lean = -0.1);
  if (kind === 0) [0, 1].forEach((i) => hand(i, SIDE[i] * 0.5, 1.6 + 0.12 * hop, 0.1, 14));
  else if (kind === 1) hand(0, 0.42, 1.62 + 0.15 * hop, 0.16, 14), hand(1, -0.72, 0.62, 0.2), (T.twist = 0.5 * Math.sin(w * 0.5));
  else [0, 1].forEach((i) => hand(i, SIDE[i] * (0.36 + 0.2 * hop), 1.1 + 0.5 * hop, 0.5, 14));
}
/** Marks a strike's foot or hand: the one on the ball's side, kept for the whole strike. */
function pick(o, fallback) {
  if (o.ball && Math.abs(o.ball.x) > 0.12 && Math.hypot(o.ball.x, o.ball.z) < 1.4) o.M.kick = o.ball.x > 0 ? 0 : 1;
  else o.M.kick = fallback;
}
/** Where a strike is on its clock: s since it began, or (just before, `pre`) the seconds until it does as a negative; null outside it. */
const clockOf = (m, codes, len) => (codes.includes(m.anim) && m.act < len ? m.act : m.pre && codes.includes(m.pre[0]) ? -m.pre[1] : null);

const PLAY = {
  none() {},
  soccer(o) {
    const { M, m, ball } = o;
    if (m.held) return holdBall(o, { x: 0, y: 1.08, z: 0.66 }, 0.11), void (T.lean = 0.05);
    if (m.over) return void ((T.lean = -0.14 + 0.1 * Math.sin(M.t * 2)), holdBall(o, { x: 0, y: 1.92, z: -0.06 }, 0.11));
    if (m.anim === 4 && m.act < 1.1) return dive(o, m.act, m.dive || 1);
    if (m.anim === 3) {
      if (m.act < 0.02) pick(o, 1), (M.long = o.v > 7.4);
      if (o.v > 7.8) M.long = true;
      return tackle(o, m.act, M.long);
    }
    const t = clockOf(m, [2], 0.52);
    if (t != null || m.wind > 0) {
      if ((t ?? -1) < -0.05 || (m.anim === 2 && m.act < 0.02 && !M.at)) pick(o, 1);
      // a ball up at the chest or the head is met with the head
      if (ball && ball.y > 1.05 && t != null && t < 0.1) M.head = true;
      else if (t == null || t < 0) M.head = false;
      if (M.head && t != null) {
        const k = bump((t + 0.1) / 0.36);
        return void ((T.quick = 1), (T.lean = t < 0 ? -0.3 : 0.55 * k), (T.drop = 0.1 * k), balance(o, 2));
      }
      return kick(o, t ?? -1, sat(m.power ?? 0.6), m.wind);
    }
    M.at = null;
    if (m.gk) {
      // a keeper: low, on the toes, gloves ready
      (T.drop = -0.09), (T.lean += 0.14), (T.wide = 0.12);
      for (const i of [0, 1]) hand(i, SIDE[i] * 0.62, 0.72 + 0.03 * Math.sin(M.t * 4 + i), 0.5);
      return;
    }
    if (m.own && ball) {
      // the ball at their feet: arms out, head over it, and the foot coming through goes to it
      balance(o), (T.lean += 0.06);
      for (const i of [0, 1]) {
        const f = M.foot[i];
        if (!f.swing || Math.hypot(ball.x, ball.z) > 1.05) continue;
        const ph = (M.phase + i * 0.5) % 1, d = duty(o.v), u = (ph - d) / (1 - d), k = bump((u - 0.42) / 0.5) * (Math.sign(ball.x || SIDE[i]) === SIDE[i] || Math.abs(ball.x) < 0.14 ? 0.9 : 0);
        if (k > 0) footAt(o, i, ball.x, Math.max(0.03, ball.y - 0.08), Math.min(ball.z - 0.12, 0.85), k, 0.3);
      }
    } else if (m.guard) (T.drop = -0.06), (T.wide = 0.06), balance(o);
  },
  hockey(o) {
    const { M, m, ball } = o;
    T.lean += 0.2;
    T.drop = -0.07;
    T.run = 1;
    if (m.gk) {
      // the pads down, blocker and glove out
      if (m.anim === 4 && m.act < 1.1) return dive(o, m.act, m.dive || 1);
      (T.drop = -0.14), (T.wide = 0.2), hand(0, 0.72, 0.62, 0.42), stick(o, -0.62, 0.62, 0.36, 0.32, 0.02, 0.9);
      return;
    }
    const t = clockOf(m, [2], 0.45);
    if (m.anim === 6) return void ((T.roll = 0.5), balance(o, 2), stick(o, 0.2, 0.9, 0.35, 0.6, 0.2, 0.9)); // (checked off balance)
    if (t != null || m.wind > 0) {
      // a slap shot: the blade up behind, down through the puck, on toward the net
      const w = t == null ? m.wind : t < 0 ? 1 : 0, k = t > 0 ? ease(t / 0.16) : 0, out = t > 0 ? ease((t - 0.2) / 0.25) : 0;
      T.quick = 1;
      T.gk = 40;
      T.twist = w ? -0.55 * w : mix(0.5, 0, out);
      const bx = ball ? clamp(ball.x, -0.7, 0.4) : -0.3;
      if (w) stick(o, 0.05, 0.95, 0.35, -0.95, mix(0.1, 1.1, w), mix(0.2, -0.75, w));
      else stick(o, 0.12, 0.86, 0.45, mix(bx, 0.45, k), mix(0.02, 0.55, k * k), mix(0.75, 1.45, k));
      return;
    }
    if (m.anim === 3) return void ((T.lean += 0.1), stick(o, 0.05, 0.8, 0.45, -0.25 + 0.3 * Math.sin(M.t * 20), 0.02, 1.35)); // a poke check
    // the blade on the ice by the puck, side to side as they carry it
    const bx = m.own && ball ? clamp(ball.x, -0.8, 0.8) : -0.28 + 0.05 * Math.sin(M.t * 1.3), bz = m.own && ball ? clamp(ball.z - 0.06, 0.6, 1.3) : 1.0;
    stick(o, 0.14, 0.84, 0.38, bx, 0.02, bz);
  },
  hoops(o) {
    const { M, m, ball, air } = o;
    const t = clockOf(m, [10, 7], 0.9);
    if (m.held) return holdBall(o, { x: 0, y: 0.8, z: 0.68 }, 0.12), void (T.drop = -0.04);
    if (m.wind > 0 && m.own) {
      // gathered, up past the brow as it's held
      (T.drop = -0.12 * (1 - m.wind)), (T.lean = 0.02), (T.squash = -0.03 * (1 - m.wind));
      return holdBall(o, M.ballAt = { x: -0.1, y: 1.15 + 0.6 * ease(m.wind), z: 0.58 - 0.16 * m.wind }, 0.12);
    }
    if (m.anim === 10 && t != null) {
      // the release: the shooting hand follows the ball and stays up, the other falls away
      const k = ease(t / 0.12), end = ease((t - 0.55) / 0.35);
      (T.lean = -0.06), (T.squash = 0.05 * (1 - end));
      if (t >= 0) hand(1, -0.18, mix(1.78, 1.95, k) - 0.8 * end, mix(0.38, 0.62, k), 34), hand(0, 0.42, 1.7 - 0.7 * ease(t / 0.5), 0.36, 20);
      return;
    }
    if (m.anim === 7 && t != null) {
      // up to the rim: a knee driven, the ball hand high, then slammed down
      const k = sat(t / 0.35), slam = ease((t - 0.4) / 0.14);
      (T.lean = 0.12), (T.quick = 1);
      hand(1, -0.2, 1.95 - 0.5 * slam, 0.45 + 0.25 * slam, 30), hand(0, 0.7, 1.2, 0.15);
      footAt(o, 0, 0.17, air + 0.34 * k, 0.3, air > 0.08 ? 0.9 : 0, 0.7);
      return;
    }
    if (m.anim === 5) return void [0, 1].forEach((i) => hand(i, SIDE[i] * 0.24, 1.92, 0.32, 30)); // a block: both hands up
    if (m.anim === 2 && m.act < 0.4) {
      // a chest pass: both hands out after the ball
      const k = bump((m.act + 0.08) / 0.45);
      return void ((T.lean = 0.15), (T.quick = 1), [0, 1].forEach((i) => hand(i, SIDE[i] * 0.2, 1.0, 0.62 + 0.36 * k, 40)));
    }
    if (m.anim === 3) return void ((T.drop = -0.14), (T.quick = 1), (T.lean += 0.14), hand(1, mix(-0.55, 0.3, ease(m.act / 0.22)), 0.7, 0.92, 34)); // a swipe at the ball
    if (m.anim === 6) T.twist = TAU * ease(m.act / 0.5) * (m.act < 0.5 ? 1 : 0);
    if (m.own && ball) {
      // the dribble: the hand on the ball's side rides its top down and up; the other arm keeps the defender off
      const i = ball.x >= 0 ? 0 : 1, s = SIDE[i];
      (T.drop = -0.09), (T.lean += 0.1);
      if (ball.y > 0.42) put(i, o.loc(A, ball.x, ball.y + 0.17, ball.z), ease((ball.y - 0.42) / 0.16));
      else hand(i, ball.x, 0.62, ball.z, 26);
      hand(1 - i, -s * 0.78, 0.92, 0.4);
      return;
    }
    if (m.guard) {
      // on guard: low and wide, a hand up in the shooter's face, a hand in the lane
      (T.drop = -0.13), (T.wide = 0.14), (T.lean += 0.08);
      const up = 0.06 * Math.sin(M.t * 5 + M.seed);
      hand(0, 0.72, 1.42 + up, 0.36), hand(1, -0.92, 0.88 - up, 0.34);
    }
  },
  tennis(o) {
    const { M, m, ball } = o, racket = (x, y, z, dx, dy, dz, k = 30) => (T.gp.set(x, y, z), T.gd.set(dx, dy, dz), T.gf.set(0.2, 0, 1), (T.g = [1, 0, 0.09, 0.24]), (T.gk = k));
    const serve = clockOf(m, [8], 0.55), t = clockOf(m, [2, 3], 0.5);
    if (serve != null) {
      // up on the toes, the racket through the top of its reach, down across the body
      const k = ease(serve / 0.08), d = ease((serve - 0.1) / 0.26);
      (T.quick = 1), (T.lean = serve < 0 ? -0.24 : mix(-0.05, 0.36, d)), (T.twist = serve < 0 ? -0.6 : mix(-0.1, 0.55, d)), (T.drop = 0.1 * bump((serve + 0.1) / 0.4));
      if (serve < 0) racket(-0.5, 1.35, -0.3, 0.1, -0.35, -1, 40);
      else racket(mix(-0.28, 0.42, d), mix(1.72, 0.62, d), mix(0.3, 0.55, d), mix(-0.05, 0.7, d), mix(1, -0.55, d), mix(mix(-0.6, 0.18, k), -0.3, d), 60);
      hand(0, 0.45, serve < 0 ? 1.7 : 0.9, 0.35);
      return;
    }
    // which side it comes (or came) by, and how soon: the racket goes back early
    let side = M.side ?? -1, soon = 0;
    if (ball && m.bv) {
      A.set(m.bv.x, 0, m.bv.z);
      const cy = Math.cos(m.ry), sy = Math.sin(m.ry), bz = A.x * sy + A.z * cy, bx = A.x * cy - A.z * sy;
      if (bz < -2 && ball.z > 0) {
        const eta = ball.z / -bz, at = ball.x + bx * eta;
        soon = 1 - sat((eta - 0.12) / 0.55);
        if (t == null && soon > 0) M.side = side = at > 0.12 ? 1 : -1;
      } else if (t != null && t < 0.03) M.side = side = ball.x > 0.05 ? 1 : -1;
    }
    if (t != null) {
      const k = ease(t / 0.05), f = ease((t - 0.05) / 0.2), end = ease((t - 0.3) / 0.2);
      if (t >= 0 && t < 0.05 && ball) M.at = (M.at ?? new V3()).copy(ball);
      const at = M.at ?? A.set(side * 0.9, 0.85, 0.6), hy = clamp(at.y, 0.45, 1.5);
      (T.quick = 1), (T.gk = 60), (T.twist = side < 0 ? mix(-0.55, 0.6, Math.max(k * 0.55, f)) * (1 - end) : mix(0.7, -0.4, Math.max(k * 0.55, f)) * (1 - end)), (T.lean = 0.14 * (1 - end));
      const cx = clamp(at.x, -1.35, 1.35) - side * 0.56;
      if (t < 0) racket(side * 0.8, 0.9, -0.3, side * 0.6, 0.35, -0.85, 40);
      else racket(mix(mix(side * 0.7, cx, k), -side * 0.32, f), mix(mix(0.85, hy, k), 1.4, f), mix(mix(-0.1, 0.58, k), 0.55, f), mix(mix(side * 0.7, side, k), -side * 0.5, f), mix(0.08, 0.75, f), mix(mix(-0.7, 0.25, k), -0.35, f), 60);
      T.two = side > 0 && t < 0.2 ? 1 : 0; // (a backhand: both hands)
      hand(0, side > 0 ? 0.4 : 0.8, 1.02, side > 0 ? 0.4 : 0.2);
      return;
    }
    M.at = null;
    // ready: low, on the toes, the racket up in front, the other hand at its throat; back to the side it comes by
    const k = ease(soon);
    (T.drop = -0.07 - 0.03 * Math.abs(Math.sin(M.t * 5)) * (1 - k)), (T.wide = 0.08), (T.lean += 0.1), (T.twist += (side < 0 ? -0.5 : 0.6) * k);
    racket(mix(-0.2, side * 0.78, k), mix(0.78, 0.95, k), mix(0.62, -0.22, k), mix(0.35, side * 0.5, k), mix(0.8, 0.5, k), mix(0.5, -0.8, k), 16);
    T.two = 1 - k * (side < 0 ? 1 : 0);
  },
  volley(o) {
    const { M, m, ball, air } = o;
    if (m.anim === 2 && m.act < 0.45) {
      // a bump: the forearms together under the ball, up from the knees
      const k = bump((m.act + 0.1) / 0.5);
      (T.drop = -0.16 + 0.16 * k), (T.lean = 0.2);
      return void [0, 1].forEach((i) => hand(i, SIDE[i] * 0.09, 0.66 + 0.28 * k, 0.86, 34));
    }
    if (m.anim === 9 && m.act < 0.45) {
      const k = bump((m.act + 0.1) / 0.5);
      return void ((T.lean = -0.1), (T.drop = 0.05 * k), [0, 1].forEach((i) => hand(i, SIDE[i] * 0.17, 1.62 + 0.3 * k, 0.34, 34)));
    }
    if (m.anim === 8) return void ((T.lean = 0.04), [0, 1].forEach((i) => hand(i, SIDE[i] * 0.2, 1.95, 0.34, 30)));
    if (m.anim === 7) {
      // a spike: the arm drawn back like a bow, over the top and through
      const near = ball && Math.hypot(ball.x, ball.z) < 1.3 && ball.y > 1.6, k = M.spike = near || m.act > 0.42 ? Math.min(1, (M.spike ?? 0) + o.dt / 0.1) : 0;
      (T.lean = mix(-0.28, 0.35, k)), (T.twist = mix(-0.5, 0.4, k)), (T.quick = 1);
      hand(1, mix(-0.5, -0.1, k), mix(1.62, 1.72, k), mix(-0.42, 0.72, k), 38), hand(0, 0.35, mix(1.75, 0.8, k), 0.5);
      if (near && k < 0.8) put(1, o.loc(A, ball.x, ball.y - 0.05, ball.z - 0.12), k);
      if (air > 0.1) footAt(o, 0, 0.18, air + 0.12, -0.34, 0.7, 1.1), footAt(o, 1, -0.18, air + 0.06, -0.24, 0.7, 1);
      return;
    }
    M.spike = 0;
    (T.drop = -0.1), (T.wide = 0.1), (T.lean += 0.12);
    for (const i of [0, 1]) hand(i, SIDE[i] * 0.42, 0.8, 0.6);
  },
  slugger(o) {
    const { M, m, ball } = o;
    if (m.gear) {
      // the batter, side on to the pitcher, the bat over the back shoulder; hips first, then the hands, then the barrel
      const p = m.plate || 1, back = p > 0 ? 1 : 0, bat = (x, y, z, dx, dy, dz, k) => (T.gp.set(x, y, z), T.gd.set(dx, dy, dz), T.gf.set(0, 1, 0), (T.g = [1 - back, back, 0.06, 0.2]), (T.gk = k), (T.two = 1));
      const t = clockOf(m, [7], 0.6), bunt = m.anim === 9;
      if (bunt) return (T.twist = p * 0.35), (T.drop = -0.12), bat(p * 0.12, 0.88, 0.62, p, 0.06, 0.12, 30);
      if (t != null && t >= 0) {
        if (t < 0.05 && ball) M.at = (M.at ?? new V3()).copy(ball);
        const y = clamp(M.at?.y ?? 0.8, 0.5, 1.2), k = ease(t / 0.07), f = ease((t - 0.07) / 0.2), end = ease((t - 0.42) / 0.18);
        (T.quick = 1), (T.twist = p * mix(mix(1.1, 0.15, k), -0.62, f) * (1 - end)), (T.lean = mix(0.1, -0.12, f)), (T.wide = 0.16);
        bat(p * mix(mix(0.2, 0.36, k), -0.34, f), mix(mix(1.05, y + 0.04, k), 1.3, f), mix(mix(-0.4, 0.42, k), 0.4, f), p * mix(mix(0.25, 0.98, k), -0.72, f), mix(mix(0.6, -0.06, k), 0.5, f), mix(mix(-0.7, 0.24, k), -0.5, f), 70);
        footAt(o, 1 - back, p * 0.02, 0, 0.34, 0.8 * (1 - end), 0), (T.fp[back] = 0.6);
        return;
      }
      // waiting on it: a slow waggle, the weight back as the pitch comes
      const load = t != null ? 1 : ball && ball.z > 1 && ball.z < 13 ? 1 - ball.z / 13 : 0, w = Math.sin(M.t * 3.1) * 0.09 * (1 - load);
      (T.twist = p * (1.12 + 0.2 * load)), (T.drop = -0.08 - 0.04 * load), (T.wide = 0.12), (T.lean = 0.08);
      return bat(p * 0.18, 1.06 + 0.04 * load, -0.42 - 0.08 * load, p * (0.12 + w), 0.86, -0.42 + w, 18);
    }
    const t = clockOf(m, [8], 0.62);
    if (t != null) {
      // a throw: the arm over the top off a stride, the glove side pulled in
      const k = ease(t / 0.09), f = ease((t - 0.09) / 0.26), end = ease((t - 0.42) / 0.2);
      (T.quick = 1), (T.twist = t < 0 ? -0.85 : mix(mix(-0.7, 0.25, k), 0.6, f) * (1 - end)), (T.lean = t < 0 ? -0.2 : mix(-0.05, 0.6, f) * (1 - end));
      if (t < 0) hand(1, -0.62, 1.35, -0.5, 40), footAt(o, 0, 0.16, 0.45, 0.3, 0.9, 0.5);
      else hand(1, mix(mix(-0.55, -0.32, k), 0.32, f), mix(mix(1.5, 1.72, k), 0.55, f), mix(mix(-0.4, 0.55, k), 0.72, f), 60), footAt(o, 0, 0.12, 0, 0.62, 0.9 * (1 - end), 0);
      hand(0, 0.55, 0.92, mix(0.62, 0.2, f), 30);
      return;
    }
    if (m.crouch) return void ((T.drop = -0.24), (T.wide = 0.16), (T.lean = 0.12), hand(0, 0.12, 0.72, 0.82), hand(1, -0.6, 0.6, -0.1)); // the catcher, the mitt up
    if (!o.moving) (T.drop = -0.09), (T.wide = 0.1), (T.lean += 0.16), hand(0, 0.32, 0.62, 0.6), hand(1, -0.46, 0.62, 0.5);
    // the glove goes up to a ball on its way in
    if (ball && ball.y > 0.9 && Math.hypot(ball.x, ball.z) < 1.6) put(0, o.loc(A, ball.x, ball.y, ball.z), 0.9);
  },
  football(o) {
    const { M, m, ball } = o;
    if (m.anim === 4) {
      // laid out: full stretch at the runner
      const k = ease(m.act / 0.12) * (1 - ease((m.act - 0.9) / 0.4));
      (T.quick = 1), (T.lean = 1.25 * k), (T.drop = 0.1 * bump(m.act / 0.35) - 0.26 * ease((m.act - 0.18) / 0.2) * k);
      [0, 1].forEach((i) => (hand(i, SIDE[i] * 0.34, 1.62, 0.3, 28), footAt(o, i, SIDE[i] * 0.18, 0.12, -0.72, k, 1.2)));
      return;
    }
    if (m.anim === 3) return void ((T.quick = 1), (T.lean = -1.1), (T.drop = -0.34), (T.roll = (M.seed % 1) - 0.5), [0, 1].forEach((i) => (hand(i, SIDE[i] * 0.72, 0.9, 0.3), footAt(o, i, SIDE[i] * 0.2, 0.05, 0.62, 0.9, -0.5)))); // brought down
    const t = clockOf(m, [2], 0.55);
    if (t != null && !m.own) {
      const k = ease(t / 0.07), f = ease((t - 0.07) / 0.22), end = ease((t - 0.35) / 0.2);
      (T.quick = 1), (T.twist = t < 0 ? -0.7 : mix(mix(-0.5, 0.1, k), 0.5, f) * (1 - end)), (T.lean = t < 0 ? -0.12 : 0.22 * (1 - end));
      if (t < 0) hand(1, -0.55, 1.45, -0.34, 40);
      else hand(1, mix(mix(-0.5, -0.3, k), 0.2, f), mix(mix(1.55, 1.74, k), 0.72, f), mix(mix(-0.2, 0.55, k), 0.7, f), 60);
      hand(0, 0.72, 1.0, 0.3), footAt(o, 0, 0.14, 0, 0.5, 0.85 * (1 - end), 0);
      return;
    }
    if (m.anim === 6) (T.roll = 0.34 * Math.sign(o.vs || 1) * -1), (T.drop = -0.12);
    if (m.own) {
      if (m.pocket) return holdBall(o, { x: -0.12, y: 1.1, z: 0.6 }, 0.1), void (T.drop = -0.04); // in the pocket: both hands, up by the chest
      put(1, o.loc(A, -0.6, 0.86, 0.34), 1); // tucked away on the run
      return;
    }
    if (!o.moving) (T.drop = -0.14), (T.wide = 0.12), (T.lean += 0.34), hand(0, 0.42, 0.52, 0.56), hand(1, -0.42, 0.52, 0.56); // set, before the snap
    if (ball && ball.y > 0.8 && Math.hypot(ball.x, ball.z) < 1.5) holdBall(o, ball, 0.1, 0.9); // hands up to a catch
  },
  bowling(o) {
    const { m, ball } = o, t = m.anim === 7 && m.act < 1.2 ? m.act : null;
    // the ball swings straight back as it's wound, and is let go low, the far leg crossed behind
    if (m.wind > 0) {
      const w = m.wind;
      (T.lean = 0.12 + 0.24 * w), (T.drop = -0.05 - 0.06 * w);
      return void (hand(1, -0.66, mix(0.62, 1.02, w), mix(0.42, -0.66, w), 24), hand(0, 0.78, 0.92, 0.25));
    }
    if (t != null) {
      const k = ease(t / 0.24), end = ease((t - 0.8) / 0.35);
      (T.lean = 0.42 * (1 - end)), (T.drop = -0.14 * (1 - end));
      hand(1, -0.48, mix(0.42, 1.55, k) - 0.8 * end, mix(0.72, 0.66, k), 30), hand(0, 0.86, 1.0, -0.2);
      footAt(o, 0, 0.12, 0, 0.36, 1 - end, 0), footAt(o, 1, 0.42, 0.03, -0.62, 1 - end, 0.9);
      return;
    }
    if (ball && Math.hypot(ball.x, ball.z) < 1.1 && ball.y > 0.3) return holdBall(o, ball, 0.11);
    hand(1, -0.3, 0.86, 0.58), hand(0, 0.26, 0.8, 0.58);
  },
  putt(o) {
    const { M, m } = o;
    if (!m.gear) return;
    // over the ball, side on to the line, both hands on the grip, a pendulum from the shoulders
    const p = m.plate || 1, t = clockOf(m, [8], 0.9), w = m.wind || 0, sw = t == null ? -0.42 * w : t < 0 ? -0.4 : mix(-0.4, 0.55, ease(t / 0.18)) * (1 - ease((t - 0.45) / 0.4));
    (T.twist = p * 1.5), (T.lean = 0.3), (T.drop = -0.05), (T.wide = 0.05);
    T.gp.set(p * 0.5, 0.92, sw * 0.22), T.gd.set(p * 0.12, -0.96, sw * 0.8), T.gf.set(0, 0, 1);
    (T.g = [0, 1, 0.05, 0.17]), (T.two = 1), (T.gk = 40);
    void M;
  },
};
/** A hockey stick: held at its butt end by one hand and down the shaft by the other, its blade at (bx, by, bz). */
function stick(o, x, y, z, bx, by, bz) {
  T.gp.set(x, y, z);
  T.gd.set(bx - x, by - y, bz - z);
  T.gf.set(0, 0, 1);
  (T.g = [0, 1, 0.04, 0.46]), (T.two = 1);
}
