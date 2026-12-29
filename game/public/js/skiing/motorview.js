// Send Skiing's snow machines as you see them (UNIVERSE.md §4 "Send Skiing"; motor.js is how they move). Both are the
// main world's own models, unchanged: a Send Snowmobile (meta/sled/model.js), and for the snow bike the Send Motocross
// bike (meta/moto/model.js) with the kit a snow bike is made by: a ski where its front wheel was and a track where its
// back wheel was (its wheels hidden, not taken off: the model is the world's).
//
//   const m = machineModel(kind, tint, number);   kind: "sled" | "bike"; tint 0..3 (the world's four colours)
//   m.userData.steer(k)        the bars (and the skis) turned: k −1..1, right +
//   m.userData.grips           where hands hold the bars: { on (the part that turns), at [x (left; right is −x), y, z] on it }
//   m.userData.dispose()       its own parts (the kit); the world's model is shared and stays
//   RIDE_SEAT[kind]            where its rider sits (the avatar's jetSeat: avatar.js)

import * as THREE from "three";
import { SLED_SEAT, sledModel } from "../meta/sled/model.js";
import { MOTO_SEAT, MOTO_WHEELS, motoModel } from "../meta/moto/model.js";
import { MOTO } from "../meta/moto/physics.js";
import { softBox, tube } from "./dressing.js";

export const RIDE_SEAT = { sled: SLED_SEAT, bike: MOTO_SEAT };
/** How many colours the machines come in (the world's four). */
export const MACHINE_TINTS = 4;

/** A side view ([z, y] points) given a width, its edges eased. */
function rib(pts, w) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: w - 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }).translate(0, 0, -(w - 0.012) / 2).rotateY(Math.PI / 2);
}
/** A leg through [z, y] points, r0 thick at its foot and r1 at its top. */
function sweep(pts, r0, r1) {
  const g = tube(pts.map(([z, y]) => [0, y, z]), 1, 14, 12), P = g.attributes.position, c = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(0, y, z)), false, "centripetal"), q = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { const u = Math.floor(i / 13) / 14; c.getPointAt(Math.min(1, u), q); const r = r0 + (r1 - r0) * u; P.setXYZ(i, q.x + (P.getX(i) - q.x) * r, q.y + (P.getY(i) - q.y) * r, q.z + (P.getZ(i) - q.z) * r); }
  return g;
}

export function machineModel(kind, tint = 0, number = 1) {
  const root = kind === "sled" ? sledModel(tint) : motoModel(tint, number), ud = root.userData, own = [];
  root.rotation.order = "YXZ"; // (the heading, then the nose up or down, then the lean: as the world turns them)
  ud.grips = kind === "sled" ? { on: ud.bars, at: [0.4, 0.28, -0.04] } : { on: ud.front, at: [0.365, 0.368, 0.004] };
  if (kind === "sled") {
    ud.steer = (k) => {
      if (ud.bars) ud.bars.rotation.y = -k * 0.45;
      for (const ski of ud.skis ?? []) if (ski) ski.rotation.y = -k * 0.35;
    };
  } else {
    const keep = (o) => (own.push(o), o);
    const dark = keep(new THREE.MeshStandardMaterial({ color: "#15161b", roughness: 0.88 })), alu = keep(new THREE.MeshStandardMaterial({ color: "#b8bfca", metalness: 0.8, roughness: 0.32 })), white = keep(new THREE.MeshStandardMaterial({ color: "#eef0f4", roughness: 0.42 }));
    const part = (geo, mat, x, y, z, rx = 0) => {
      const m = new THREE.Mesh(keep(geo), mat);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    const [wf, wr] = ud.wheels ?? [], fr = MOTO_WHEELS.front, rr = MOTO_WHEELS.rear;
    if (wf?.parent) {
      // the front: a spindle down from the axle, a ski under it (its tip turned up, a keel under its middle)
      wf.visible = false;
      wf.parent.add(
        part(sweep([[-0.02, 0.02], [-0.03, 0.12], [-0.02, fr - 0.08], [0, fr]], 0.036, 0.05), alu, 0, -fr, 0),
        part(rib([[-0.46, 0.05], [-0.4, 0], [0.42, 0], [0.62, 0.05], [0.78, 0.17], [0.84, 0.26], [0.81, 0.27], [0.74, 0.19], [0.58, 0.085], [0.4, 0.035], [-0.4, 0.035], [-0.45, 0.07]], 0.19), white, 0, -fr, 0),
        part(rib([[-0.3, 0], [-0.24, -0.03], [0.3, -0.03], [0.36, 0], [0.3, 0.02], [-0.26, 0.02]], 0.022), dark, 0, -fr, 0),
        part(softBox(0.12, 0.09, 0.2, 0.03), dark, 0, -fr + 0.07, -0.01),
        part(tube([[0, 0.05, 0.3], [0, 0.16, 0.44], [0, 0.25, 0.62], [0, 0.26, 0.8]], 0.011, 20, 8), alu, 0, -fr, 0), // (the loop a hand lifts it by)
      );
    }
    if (wr?.parent) {
      // the back: a track on its own frame, hung from the swing arm where the wheel was: a loop of rubber, a rail each
      // side, a wheel at each end
      wr.visible = false;
      const y = -rr + 0.105, len = 1.0, z0 = -0.36;
      const loop = part(softBox(0.27, 0.2, len + 0.19, 0.095, 3), dark, 0, y, z0);
      const ends = [z0 - len / 2, z0 + len / 2].map((z) => {
        const m = part(new THREE.CylinderGeometry(0.105, 0.105, 0.29, 14), dark, 0, y, z);
        m.rotation.z = Math.PI / 2;
        return m;
      });
      const rails = [-0.155, 0.155].map((x) => part(softBox(0.024, 0.06, len * 0.98, 0.01), alu, x * 0.92, y, z0));
      const lugs = Array.from({ length: 9 }, (_, i) => part(softBox(0.29, 0.034, 0.026, 0.008), dark, 0, -rr + 0.004, z0 - len / 2 + 0.06 + i * ((len - 0.12) / 8)));
      wr.parent.add(loop, ...ends, ...rails, ...lugs, part(softBox(0.08, 0.16, 0.42, 0.035), alu, 0, -0.1, -0.16, 0.5));
    }
    if (ud.stand) ud.stand.visible = false;
    ud.steer = (k) => {
      if (ud.front) ud.front.rotation.y = k * MOTO.bars * 1.3; // (as the world turns its forks: moto/index.js)
    };
  }
  ud.kind = kind;
  ud.dispose = () => own.forEach((o) => o.dispose());
  return root;
}
