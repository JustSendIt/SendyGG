// A Sendling leaning out of a car's window to shoot (lean.js says where to), seen from outside: yours in third person, and
// everybody else's (entities.js). Its middle goes out over the sill in one arc, turned the way it aims, one mitten back on
// the wheel, the gun in the other held along the shot; for the far side it's up on the sill, over the roof.
//
//   const P = createLeanPose(avatar);
//   P.set(car, k, d)      car: the car's root (its model's frame); k: 0 in the seat … 1 out; d: the aim, in that frame.
//                         The avatar's root goes where that has it (its parent's space); false: it's all inside, not seen
//   P.gun(out)            which way its gun points now (the world's quaternion): guns3d.js aim()
//   P.off()               back on its feet
//   windowOpen(car, g)    the driver's window seen from outside, g of the way down
import * as THREE from "three";
import { SILL, leanSpot, overRoof } from "./lean.js";

const EYE = 1.3; // m from its feet to the middle of its face
const WHEEL = new THREE.Vector3(0.4, 0.86, 0.12); // where a mitten is on the wheel, in the car's frame
const IN = { x: 0.3, y: 0.5, z: -0.34 }; // where its face starts from, down inside
const TILT = [0.6, 0.18]; // rad it leans out of the car: beside the door, over the roof
const SQUEEZE = [0.5, 0.88]; // a round Sendling squeezed into a low car, and through its window: its size down inside, and out
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
const ease = (k) => k * k * (3 - 2 * k);

export function createLeanPose(avatar) {
  const root = avatar.root, spot = {}, at = new THREE.Vector3(), q = new THREE.Quaternion(), yaw = new THREE.Quaternion(), inv = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  const aim = new THREE.Quaternion(), D = new THREE.Vector3(0, 0, 1), E = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  const touch = { Shoulder_L: { on: root, at: new THREE.Vector3() }, Shoulder_R: { on: root, at: new THREE.Vector3() } };
  let on = false;
  return {
    get on() { return on; },
    set(car, k, d) {
      if (!(k > 0.02)) return false;
      on = true;
      D.set(d.x, d.y, d.z), leanSpot(d, spot);
      const e = ease(Math.min(1, k)), over = overRoof(d), a = 1 - e;
      // the face: up out of the seat and over the sill, never through the roof's edge
      E.set(a * a * IN.x + 2 * a * e * 0.86 + e * e * spot.x, a * a * IN.y + 2 * a * e * (0.96 + 0.3 * over) + e * e * spot.y, a * a * IN.z + 2 * a * e * SILL.z + e * e * spot.z);
      const lean = (TILT[0] + (TILT[1] - TILT[0]) * over) * Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.5);
      q.setFromAxisAngle(Z, -lean).multiply(yaw.setFromAxisAngle(Y, Math.atan2(d.x, d.z) * e));
      const size = SQUEEZE[0] + (SQUEEZE[1] - SQUEEZE[0]) * Math.min(1, e * 1.6);
      at.set(0, -EYE * size, 0).applyQuaternion(q).add(E);
      // the wheel's mitten and the gun's, as its own body has them
      inv.copy(q).invert();
      touch.Shoulder_L.at.copy(WHEEL).sub(at).applyQuaternion(inv).divideScalar(size);
      v.copy(D).applyQuaternion(inv);
      const up = 0.55 + 0.45 * e;
      touch.Shoulder_R.at.set(0.36, 1.02 - (1 - up) * 0.5, 0.1).addScaledVector(v, 0.52 * up);
      avatar.motion.touch = touch;
      avatar.motion.window = true; // (its legs and its jet stay in the car: avatar.js)
      // from the car's frame into whatever the avatar hangs in
      car.updateMatrixWorld();
      m.compose(at, q, S).premultiply(car.matrixWorld);
      if (root.parent) root.parent.updateWorldMatrix(true, false), m.premultiply(M.copy(root.parent.matrixWorld).invert());
      m.decompose(root.position, root.quaternion, v);
      root.scale.setScalar(size);
      aim.setFromRotationMatrix(M.extractRotation(car.matrixWorld)).multiply(q.setFromUnitVectors(Z, D));
      return true;
    },
    gun: (out) => out.copy(aim),
    off() {
      if (!on) return;
      on = false;
      if (avatar.motion.touch === touch) avatar.motion.touch = null;
      avatar.motion.window = false;
      root.rotation.x = root.rotation.z = 0;
      root.scale.setScalar(1);
    },
  };
}
const M = new THREE.Matrix4();

// the driver's window from outside: its opening, dark, let into the glass as the pane goes down (one mesh, made the first time)
let GEO = null, DARK = null;
function opening() {
  if (GEO) return GEO;
  // (along the glass, back to front: how far its top is below the roof's rail; the side falls outward 0.13 m to the sill)
  const top = [[-0.62, 1.2], [-0.45, 1.225], [-0.25, 1.215], [-0.05, 1.18], [0.1, 1.11], [0.22, 1.03], [0.3, 0.965]], pos = [], idx = [], foot = 0.905;
  for (const [z, y] of top) for (const f of [0, 0.5, 1]) { const h = y - (y - foot) * f; pos.push(0.575 + (1.21 - h) * 0.42 + 0.014, h - 1.21, z); }
  for (let i = 0; i < top.length - 1; i++) for (let j = 0; j < 2; j++) { const a = i * 3 + j, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  GEO = new THREE.BufferGeometry();
  GEO.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), GEO.setIndex(idx), GEO.computeVertexNormals();
  DARK = new THREE.MeshBasicMaterial({ color: "#050608", side: THREE.DoubleSide });
  DARK.name = "CarGlassOpen"; // (glass, as cockpit.js asks: no part of the outside you see from the seat)
  return GEO;
}
export function windowOpen(car, g) {
  const u = car.userData;
  if (!u.opening) {
    if (!(g > 0)) return;
    (u.opening = new THREE.Mesh(opening(), DARK)).position.y = 1.21;
    (u.body ?? car).add(u.opening);
  }
  u.opening.visible = g > 0.02;
  u.opening.scale.y = Math.max(0.02, g);
}
