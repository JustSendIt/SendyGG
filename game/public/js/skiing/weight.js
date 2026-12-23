// A skier's weight (Send Skiing). Where they are is the ride's (meta/ski/ride.js) or the server's word; this is how a body
// carries itself there: it leans as hard as the turn pulls, its hips ride level while its legs soak up the bumps, it sinks
// into a landing and stands up between two turns, its shoulders stay down the hill while the skis swing under them, and its
// arms pole, tuck, block a gate and catch its balance. Each ski (or the board) lies on the snow that's really drawn under it.
//
//   const w = createWeight(root);   w.step(motion, st, dt, t, { surface(x, z), board, stance, reduced });   w.knock(side)
//
// st: main.js poseSkier's { x, y, z, yaw, code (1 snow, 2 air, 3 down), tuck, edge, brake, push, grab, rail }. It writes the
// motion fields avatar.js and ski/gear.js read: skiLean, skiLift, skiTwist, skiNod, skiFrame, skiArms, skiPoles, touch.
import * as THREE from "three";
import { SKI_STACK } from "../meta/ski/gear.js";

const G = 9.81, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), mix = (a, b, k) => a + (b - a) * k;
export const WEIGHT = {
  lean: 0.68, // rad: as far over as a body goes
  legs: [-0.17, 0.13], // m: how far the hips sink and rise over the skis
  soak: 13, soakD: 0.52, // the legs' spring (1/s) and how fast it settles
  sway: 11, swayD: 0.78, // the lean's
  hip: 0.19, // m: each ski from the middle
};
/** A spring's step toward `to`: s = [value, speed]; w 1/s, d 0…1. Pure; steady at any frame rate. */
export function spring(s, to, w, d, dt) {
  for (let left = Math.min(dt, 0.25); left > 1e-6; ) {
    const h = Math.min(left, 1 / 120);
    left -= h;
    s[1] += (w * w * (to - s[0]) - 2 * d * w * s[1]) * h;
    s[0] += s[1] * h;
  }
  return s[0];
}
/** How far over a body leans (rad, + to its right) at `speed` m/s turning `turn` rad/s (+ to its left). Pure. */
export function leanOf(speed, turn) {
  return clamp(-Math.atan((speed * turn) / G) * 0.72, -WEIGHT.lean, WEIGHT.lean);
}
// where a hand goes: [round from straight ahead to its own side (rad), up]; and its pole's way from the hand [out, up, ahead]
const ARMS = {
  ready: [0.66, -0.4, 0.14, -1, -0.62],
  tuck: [0.02, -0.12, 0.16, -0.24, -1],
  brake: [0.95, -0.26, 0.3, -1, -0.3],
  air: [1.12, 0.12, 0.42, -0.7, -0.6],
  plant: [0.36, -0.52, 0.05, -1, 0.22],
  back: [2.3, -0.62, 0.12, -0.45, -1],
  reach: [0.3, 0.02, 0.05, -1, 0.05],
  grab: [0.55, -1.5, 0.3, -0.4, -1],
  block: [0.5, 0.2, 0.2, -0.75, -0.55],
  board: [1.45, -0.14, 0, -1, 0],
};

export function createWeight(root) {
  const lean = [0, 0], lift = [0, 0], twist = [0, 0], nod = [0, 0];
  const hands = [-1, 1].map((side) => ({ side, a: ARMS.ready.map((v) => [v, 0]), plant: 0, block: 0 }));
  const pads = [-1, 1].map(() => { const o = new THREE.Object3D(); root.add(o); return o; });
  const frame = new THREE.Quaternion(), touch = { Leg_L: { on: pads[0], at: new THREE.Vector3(0, SKI_STACK, 0), w: 1, turn: 0 }, Leg_R: { on: pads[1], at: new THREE.Vector3(0, SKI_STACK, 0), w: 1, turn: 0 } };
  const arms = { L: [0, 0], R: [0, 0] }, poles = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  const F = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  // each ski onto its own pad: a foot isn't quite under its hip, by as much as this body was made with; found as they ski
  let skis = null, found = 0;
  const E = new THREE.Vector3();
  function seat() {
    if (found > 90) return;
    if (!skis || !skis.length) {
      skis = [];
      root.traverse((a) => a.name === "skiAnkle" && a.children.forEach((c) => c.userData?.sole !== undefined && skis.push(c)));
      if (!skis.length) return;
    }
    found++;
    for (const ski of skis) {
      // (which leg it's on: the nearer pad)
      E.setFromMatrixPosition(ski.matrixWorld);
      const i = E.distanceToSquared(F.setFromMatrixPosition(pads[0].matrixWorld)) < E.distanceToSquared(F.setFromMatrixPosition(pads[1].matrixWorld)) ? 0 : 1, T = i ? touch.Leg_R : touch.Leg_L;
      pads[i].worldToLocal(E);
      if (Math.abs(E.x) < 0.3 && Math.abs(E.y) < 0.2) (T.at.x -= E.x * 0.2), (T.at.y -= E.y * 0.2);
    }
  }
  let px = NaN, py = 0, pz = 0, pyaw = 0, vx = 0, vy = 0, vz = 0, turn = 0, was = 1, side = 0, pole = 0, sorted = 0;

  function clear(m) {
    m.skiLean = m.skiLift = m.skiTwist = m.skiNod = undefined;
    m.skiFrame = m.skiArms = m.skiPoles = m.touch = null;
  }
  return {
    get speed() { return Math.hypot(vx, vz); },
    /** Knocked from one side (−1 or 1: the x of it in their own space), k 0…1: a gate pole on the forearm, or another skier's shoulder. */
    knock(from, k = 0.6, body = false) {
      hands[from < 0 ? 0 : 1].block = Math.max(hands[from < 0 ? 0 : 1].block, k);
      if (body) (lean[1] += from * 5 * k), (lift[1] -= 0.7 * k), (sorted = 0.5);
    },
    step(m, st, dt, t, { surface, board = false, stance = 1, reduced = false }) {
      if (Number.isNaN(px) || Math.hypot(st.x - px, st.z - pz) > 12) (px = st.x), (py = st.y), (pz = st.z), (pyaw = st.yaw), (vx = vy = vz = turn = 0);
      if (dt > 1e-4) {
        const k = 1 - Math.exp(-dt * 16), nvy = (st.y - py) / dt;
        vx += ((st.x - px) / dt - vx) * k;
        vz += ((st.z - pz) / dt - vz) * k;
        turn += (wrap(st.yaw - pyaw) / dt - turn) * (1 - Math.exp(-dt * 10));
        // (the hips keep the way they were going: what the snow does to the skis, they feel through the legs)
        if (st.code !== 2) lift[1] = clamp(lift[1] + clamp(vy - nvy, -7, 7) * (was === 2 ? 0.42 : 0.75), -3.4, 2.6);
        vy = nvy;
      }
      (px = st.x), (py = st.y), (pz = st.z), (pyaw = st.yaw);
      const speed = Math.hypot(vx, vz), snow = st.code === 1, air = st.code === 2, sn = Math.sin(st.yaw), cs = Math.cos(st.yaw), landed = snow && was === 2;
      was = st.code;
      if (st.code === 3) return void (clear(m), (lean[0] = lean[1] = lift[0] = lift[1] = twist[0] = 0));

      // --- the body: over into the turn, down in it, up out of it
      const pull = snow && !st.rail ? leanOf(speed, turn) : 0, over = clamp(pull * 0.82 + (snow ? (st.edge ?? 0) * 0.17 : 0), -WEIGHT.lean, WEIGHT.lean);
      spring(lean, air ? 0 : over, WEIGHT.sway, WEIGHT.swayD, dt);
      const L = lean[0], hard = Math.abs(L) / WEIGHT.lean, tuck = st.tuck ?? 0, brake = snow ? st.brake ?? 0 : 0;
      spring(lift, air ? 0.03 : -0.035 - 0.085 * tuck - 0.07 * hard - 0.04 * brake, WEIGHT.soak, WEIGHT.soakD, dt);
      const H = clamp(lift[0], ...WEIGHT.legs);
      if (H !== lift[0]) (lift[0] = H), (lift[1] *= -0.1);
      const way = speed > 2 ? wrap(Math.atan2(vx, vz) - st.yaw) : 0; // (how far the skis are turned off the way they go)
      spring(twist, air || board || Math.abs(way) > 1.7 ? 0 : clamp(way * 0.75 - turn * 0.16, -0.5, 0.5), 9, 0.9, dt);
      spring(nod, snow ? -0.16 * brake + 0.05 * hard - 0.35 * H : 0, 10, 0.8, dt);
      m.skiLean = L;
      m.skiLift = H;
      m.skiTwist = twist[0];
      m.skiNod = nod[0];

      // --- the skis: on the snow as it's drawn, along it and across it, on edge as far as the body's over
      const push = snow && st.push && !reduced ? 1 : 0;
      if (snow) {
        const at = (x, z) => (st.rail ? st.y : surface(x, z));
        const f1 = at(st.x + sn * 0.55, st.z + cs * 0.55), f0 = at(st.x - sn * 0.55, st.z - cs * 0.55), r1 = at(st.x + cs * 0.3, st.z - sn * 0.3), r0 = at(st.x - cs * 0.3, st.z + sn * 0.3);
        // (the body's own frame: x, up, +z ahead)
        F.set(0, st.rail ? 0 : clamp((f1 - f0) / 1.1, -1.4, 1.4), 1).normalize();
        R.set(1, st.rail ? 0 : clamp((r1 - r0) / 0.6, -1, 1), 0);
        U.crossVectors(F, R).normalize();
        R.crossVectors(U, F).normalize();
        frame.setFromRotationMatrix(M.makeBasis(R, U, F));
        const edge = L * (board ? 0.7 : 0.9);
        frame.multiply(q.setFromAxisAngle(Z, edge));
        if (st.rail && st.press) frame.multiply(q.setFromAxisAngle(R.set(1, 0, 0), -(m.skiPitch ?? 0)));
        m.skiFrame = frame;
        const wide = WEIGHT.hip + 0.035 * hard + 0.13 * brake + 0.02 * tuck, base = Math.max(st.rail ? st.y : surface(st.x, st.z), st.y - 0.25);
        for (let i = 0; i < 2; i++) {
          const s = i ? 1 : -1, P = pads[i], T = i ? touch.Leg_R : touch.Leg_L;
          // (the rig's L is at −x, its R at +x: contact.js; the foot inside the turn a little ahead)
          const lx = board ? 0 : s * wide, lz = board ? s * stance * 0.25 : (Math.sign(L) === -s ? 0.1 : -0.05) * Math.min(1, hard * 1.6);
          const wx = st.x + cs * lx + sn * lz, wz = st.z - sn * lx + cs * lz;
          P.position.set(lx, (board ? base + F.y * lz : at(wx, wz)) - st.y + 0.05 * Math.abs(Math.sin(edge)) + 0.004, lz);
          P.quaternion.copy(frame);
          T.turn = board ? (-stance * Math.PI) / 2 + s * 0.18 : 0;
          T.w = 1 - push;
        }
        if (!board && !push && touch.Leg_L.w === 1 && hard < 0.5) seat();
        m.touch = touch;
      } else (m.touch = null), (m.skiFrame = null);

      // --- the arms: a pole planted as one turn becomes the next, both thrown back in a push, out wide in the air
      const now = L > 0.13 ? 1 : L < -0.13 ? -1 : side;
      if (now !== side) {
        side = now;
        if (snow && speed > 4 && tuck < 0.4 && !board) hands[now > 0 ? 0 : 1].plant = 1; // (inside the new turn)
      }
      if (push) pole += dt * 1.35;
      else pole = 0;
      if (landed) sorted = 0.35;
      sorted = Math.max(0, sorted - dt);
      const cyc = pole % 1, drive = cyc < 0.42 ? 0 : Math.sin(((cyc - 0.42) / 0.58) * Math.PI);
      for (const A of hands) {
        const s = A.side, T = [0, 0, 0, 0, 0], add = (p, k) => { for (let j = 0; j < 5; j++) T[j] = mix(T[j], p[j], k); };
        add(ARMS.ready, 1);
        if (board) add(ARMS.board, 1);
        else {
          add(ARMS.brake, brake * 0.8);
          add(ARMS.tuck, clamp(tuck * 1.15 - hard * 0.5, 0, 1));
          if (push) add(ARMS.reach, 1), add(ARMS.back, drive);
          if (A.plant > 0) add(ARMS.plant, Math.sin(Math.min(1, A.plant) * Math.PI) ** 0.7), (A.plant = Math.max(0, A.plant - dt * 3));
        }
        if (air) add(ARMS.air, 0.85);
        if (st.grab && (board ? s * stance > 0 : s > 0)) add(ARMS.grab, 1);
        if (A.block > 0) add(ARMS.block, Math.min(1, A.block * 1.6)), (A.block = Math.max(0, A.block - dt * 2.4));
        // (out and up on the high side of a lean, thrown up by a drop, a flutter while they catch themselves)
        T[1] += clamp(-L * s * 0.3 - lift[1] * 0.09, -0.35, 0.4) + (reduced ? 0 : Math.sin(t * 1.9 + s) * 0.02 + sorted * 0.7 * Math.sin(t * 17 + s * 1.3));
        T[0] += 0.12 * hard + sorted * 0.7;
        for (let j = 0; j < 5; j++) spring(A.a[j], T[j], push ? 19 : 13, 0.75, dt);
        const k = s < 0 ? "L" : "R";
        arms[k][0] = A.a[0][0];
        arms[k][1] = A.a[1][0];
        poles[k].set(s * A.a[2][0], A.a[3][0], A.a[4][0]).normalize();
      }
      m.skiArms = arms;
      m.skiPoles = poles;
    },
    /** Off the snow (a sled, on foot, gone): the body's its own again. */
    clear,
  };
}
