// A surfer of Send Surfing as you see them: the player's own Sendling (or the base Sendy: meta/avatar.js), stood sideways on one of Sendy Universe's surfboards (meta/surf/scene.js). The
// board lies on the water the way rider.js says, on its rail in a turn; the knees, the hips and the arms follow.
import * as THREE from "three";
import { createAvatar } from "../meta/avatar.js";
import { dressAvatar } from "../meta/sendlings/dress.js";
import { BOARDS, BOARD_COLOURS, surfboard } from "../meta/surf/scene.js";
import { cleanBoard } from "./spots.js";
import { createSurfWeight } from "./weight.js";
import { pin as clamp } from "../helpers.js";

export const BOARD_NAMES = Object.fromEntries(Object.entries(BOARDS).map(([k, b]) => [k, b.name]));
export { BOARD_COLOURS };

const V = {
  h: new THREE.Vector3(), n: new THREE.Vector3(), s: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(),
  m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), UP: new THREE.Vector3(0, 1, 0),
};
const boneOf = (root, name) => {
  let hit = null;
  root.traverse((o) => {
    if (!hit && (o.name === name || o.name.endsWith(`_${name}`))) hit = o;
  });
  return hit;
};

export function createSurferModel({ look = null, colors = null, board = null, shadows = false } = {}) {
  const root = new THREE.Group(), av = createAvatar({ colors, shadows }), B = cleanBoard(board);
  root.name = "surfer";
  root.scale.setScalar(0.84);
  const deck = surfboard(B.kind, BOARD_COLOURS[B.colour]);
  root.add(deck, av.root);
  const weight = createSurfWeight(root, deck, B.stance), o = { root, av, board: B, deck, weight, gone: false, shown: false, arms: null, tumble: 0 };
  // (no flat blob of a shadow on a wall of water)
  for (const c of av.root.children) if (c.isMesh && c.geometry?.type === "CircleGeometry") c.visible = false;
  root.visible = false;
  o.ready = av.ready
    .then(async () => {
      if (look) await dressAvatar(av, { sendling: look }).catch(() => {});
      if (o.gone) return;
      av.update(0.016, 0, true);
      const arm = (k) => {
        const n = av.model && boneOf(av.model, `Shoulder_${k}`);
        return n ? { n, q: n.quaternion.clone(), k: k === "L" ? -1 : 1, dir: new THREE.Vector3(0, -1, 0) } : null;
      };
      o.arms = { L: arm("L"), R: arm("R") };
      o.shown = true;
    })
    .catch(() => {});

  /** An arm to point along d (in the surfer's own frame: x left, y up, z the nose), eased. */
  function armTo(A, x, y, z, dt) {
    if (!A) return;
    A.dir.lerp(V.a.set(x, y, z).normalize(), Math.min(1, dt * 9)).normalize();
    A.n.parent.updateWorldMatrix(true, false);
    V.b.copy(A.dir).applyQuaternion(av.root.getWorldQuaternion(V.q));
    A.n.parent.getWorldQuaternion(V.q2).invert();
    V.b.applyQuaternion(V.q2);
    V.c.set(A.k, 0, 0).applyQuaternion(A.q).normalize();
    A.n.quaternion.setFromUnitVectors(V.c, V.b).multiply(A.q);
  }

  /**
   * Where and how they are this frame. st: { x, y, z (the world), phase, dir, psi, ty, tz (the way up the face: the unit
   * vector's y and z), lean, crouch, V, spin, flip, grab, tube, T, wall (which side the wave is: +1 the surfer's left) }.
   */
  o.pose = (st, dt, t, reduced = false) => {
    root.visible = o.shown && st.phase !== "wait" && !st.hidden;
    if (!root.visible) return;
    const mo = av.motion, air = st.phase === "air", prone = st.phase === "paddle", down = st.phase === "wipe";
    // the board's frame: its nose along the way it points on the water, its deck off the surface
    const c = Math.cos(st.psi), s = Math.sin(st.psi);
    V.h.set(st.dir * c, st.ty * s, st.tz * s);
    V.n.set(0, -st.tz, st.ty);
    if (air) {
      // off the wave: it levels out, nose where it's flying
      o.airK = Math.min(1, (o.airK ?? 0) + dt * 2.6);
      V.n.lerp(V.UP, 0.75 * o.airK).normalize();
    } else o.airK = 0;
    V.h.addScaledVector(V.n, -V.h.dot(V.n)).normalize();
    V.s.crossVectors(V.n, V.h).normalize(); // (their left)
    V.m.makeBasis(V.s, V.n, V.h);
    V.q.setFromRotationMatrix(V.m);
    // on its rail: leaning up the face is leaning toward the wave's side
    const side = st.dir, bank = clamp(st.lean, -1.2, 1.2) * -side;
    root.position.set(st.x, st.y, st.z);
    if (!o.q) o.q = V.q.clone();
    o.q.slerp(V.q, down ? 1 : Math.min(1, dt * 16));
    root.quaternion.copy(o.q);
    if (air) {
      if (st.spin) root.quaternion.multiply(V.q2.setFromAxisAngle(V.UP, st.spin * side));
      if (st.flip) root.quaternion.multiply(V.q2.setFromAxisAngle(V.a.set(1, 0, 0), -st.flip));
      root.position.addScaledVector(V.n, st.flip ? 0.7 - 0.7 * Math.cos(st.flip) : 0);
    }
    deck.position.set(0, 0.05, prone ? 0.12 : 0.05);
    const w = weight.step(st, bank, dt, t, reduced), U = down ? 0 : w.up;
    deck.rotation.set((air ? -0.12 : prone ? 0 : -0.04 - 0.06 * st.crouch) + w.chop * 0.012, 0, bank * 0.68 + w.chop * 0.01, "YXZ");
    deck.position.y += w.chop * 0.006;
    deck.visible = true;
    if (down) {
      // under and over: the board on its leash beside them
      o.tumble += dt * 7;
      deck.position.set(0.9 * side, 0.5 + 0.4 * Math.sin(o.tumble), -0.8);
      deck.rotation.set(o.tumble * 0.8, o.tumble * 0.5, 0.9);
    } else o.tumble = 0;
    // the body
    const stance = B.stance;
    mo.grounded = true;
    mo.speed = 0;
    mo.board = !prone && !down;
    mo.stance = stance;
    mo.ski = prone ? 0 : air ? 2 : down ? 3 : 1;
    mo.skiEdge = bank * 0.75;
    mo.skiLean = w.lean * 0.36; // (into the turn: the head goes to its inside)
    mo.skiNod = w.nod;
    mo.skiLift = 0;
    mo.touch = prone || down ? null : w.touch;
    mo.skiTuck = clamp(st.crouch, 0, 1);
    mo.skiFlip = 0;
    mo.skiTumble = down ? o.tumble : 0;
    mo.skiPitch = 0;
    mo.swim = prone ? 2 : 0;
    // stood a little straighter than the board: the hips over the feet, the shoulders into the turn
    const lay = -0.42, stand = 0.1 + w.lift;
    av.root.position.set(-w.lean * 0.1, down ? stand : lay + (stand - lay) * U, -0.1 + 0.07 * U);
    V.f.copy(V.UP).applyQuaternion(V.q3.copy(root.quaternion).invert()); // (the world's up in the board's frame)
    const upright = prone || down ? 0 : air ? 0.15 : 0.34 * (1 - 0.6 * Math.abs(st.lean));
    av.root.rotation.set(clamp(Math.atan2(V.f.z, Math.max(0.2, V.f.y)), -0.8, 0.8) * upright, prone || down ? 0 : w.twist * U, clamp(Math.atan2(-V.f.x, Math.max(0.2, V.f.y)), -0.9, 0.9) * upright + w.lean * 0.36, "YXZ");
    av.update(dt, t, reduced);
    // the arms: out for balance, the front one leading into the turn; a hand on the rail in a grab, one in the wall in the tube
    if (o.arms && !prone && !down) {
      const F = stance > 0 ? o.arms.R : o.arms.L, K = stance > 0 ? o.arms.L : o.arms.R, face = stance > 0 ? -1 : 1; // (the way they face, across the board)
      const wob = w.wob, wall = st.dir > 0 ? 1 : -1;
      if (st.grab) armTo(F, face * 0.35, 0.75, 0.6, dt), armTo(K, face * 0.8, -1, 0.15, dt);
      else if (air) armTo(F, face * 0.3, 0.5 + wob, 0.9, dt), armTo(K, face * 0.2, 0.7 - wob, -0.9, dt);
      else if (st.tube > 0.15) armTo(F, face * 0.35, -0.12 + wob, 1, dt), armTo(K, wall * 0.95, 0.05, -0.35, dt);
      else armTo(F, face * (0.35 + 0.3 * Math.abs(bank)) + bank * 0.7, 0.12 - 0.45 * Math.abs(bank) + wob, 0.95, dt), armTo(K, face * 0.25 - bank * 0.5, 0.25 + 0.4 * Math.abs(bank) - wob, -0.85, dt);
    } else if (o.arms) for (const A of [o.arms.L, o.arms.R]) if (A) A.n.quaternion.copy(A.q);
  };
  /** Where the hand that trails in the wall is now (the world), for the line it cuts there. */
  const HAND = new THREE.Vector3();
  o.hand = () => {
    const A = o.arms && (B.stance > 0 ? o.arms.L : o.arms.R);
    return A ? A.n.localToWorld(HAND.set(A.k * 0.42, 0, 0)) : null;
  };
  const B0 = { at: new THREE.Vector3(), up: new THREE.Vector3(), nose: new THREE.Vector3(), tall: 1.35, half: 0.8 * (BOARDS[B.kind]?.L ?? 1.85) * 0.5, color: new THREE.Color(colors?.primary ?? "#9ee81f"), k: 1, d: 0 };
  /** What the water sees of them (water.js bodies): their feet, their up, the way the board points. */
  o.body = () => {
    B0.at.copy(root.position), B0.up.set(0, 1, 0).applyQuaternion(root.quaternion).lerp(V.UP, 0.35).normalize(), B0.nose.set(0, 0, 1).applyQuaternion(root.quaternion);
    return B0;
  };
  o.dispose = () => {
    o.gone = true;
    root.removeFromParent();
    av.dispose?.();
  };
  return o;
}
