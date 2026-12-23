// How a Sendling comes down to Send Royale's island: falling, laid out flat on the wind with its arms and legs spread
// and fluttering (head first in a dive); under the wing, hung upright with both hands on its bar (craft3d.js). Yours and
// everyone else's.
//
//   const air = createAirPose();
//   air.pose(avatar, "fall" | "glide" | null, dt, t, { dive, still })   every frame it's in the air, then null once
//   air.keep(list)   lets go of every avatar not in the list;   air.dispose()
import * as THREE from "three";
import { holdOn } from "./craft3d.js";

const MID = 0.85, FLAT = 1.28, DIVE = 2.05; // m up a body turns about; rad: belly to the ground, head first

/** Where a body's own middle must shift to for it to turn about its middle, not its feet. Pure. → [y, z] */
export const about = (a) => [MID * (Math.cos(a) - 1), -MID * Math.sin(a)];

export function createAirPose() {
  const all = new Map(); // avatar → { a: how far over it is, hips, fall: its limbs in the wind, bar: its hands on the bar, order }
  const make = (avatar) => {
    const at = (x, y, z) => ({ on: avatar.root, at: new THREE.Vector3(x, y, z) });
    return { a: 0, hips: new THREE.Vector3(), bar: holdOn(avatar.root), fall: { Shoulder_L: at(0, 0, 0), Shoulder_R: at(0, 0, 0), Leg_L: at(0, 0, 0), Leg_R: at(0, 0, 0) }, order: avatar.root.rotation.order, seed: Math.random() * 9 };
  };
  const letGo = (avatar, P) => {
    const m = avatar.motion;
    if (m.hips === P.hips) m.hips = null;
    if (m.touch === P.fall || m.touch === P.bar) m.touch = null;
    (avatar.root.rotation.x = 0), (avatar.root.rotation.order = P.order), all.delete(avatar);
  };
  return {
    pose(avatar, st, dt, t, { dive = false, still = false } = {}) {
      let P = all.get(avatar);
      if (!P) { if (!st) return; all.set(avatar, (P = make(avatar))), (avatar.root.rotation.order = "YXZ"); }
      const want = st === "fall" ? (dive ? DIVE : FLAT) : 0, m = avatar.motion;
      P.a += (want - P.a) * Math.min(1, dt * (st ? 4 : 12));
      if (!st && P.a < 0.02) return letGo(avatar, P);
      const [y, z] = about(P.a);
      (avatar.root.rotation.x = P.a), P.hips.set(0, y, z), (m.hips = P.hips);
      if (st === "fall") { // (spread to the wind, each limb fluttering on its own; swept back in a dive)
        const f = (k, w) => (still ? 0 : Math.sin(t * w + k + P.seed) * 0.05), in_ = dive ? 0.62 : 1;
        P.fall.Shoulder_L.at.set(-1.02 * in_, dive ? 0.62 : 1.34 + f(0, 21), -0.16 + f(1, 27)), P.fall.Shoulder_R.at.set(1.02 * in_, dive ? 0.62 : 1.34 + f(2, 23), -0.16 + f(3, 25));
        P.fall.Leg_L.at.set(-0.42 * in_, 0.06 + f(4, 19), -0.2 + f(5, 29)), P.fall.Leg_R.at.set(0.42 * in_, 0.06 + f(6, 22), -0.2 + f(7, 24));
        m.touch = P.fall;
      } else if (st === "glide") m.touch = P.bar;
      else if (m.touch === P.fall || m.touch === P.bar) m.touch = null;
    },
    keep(list) { for (const [avatar, P] of all) if (!list.has(avatar)) letGo(avatar, P); },
    size: () => all.size,
    dispose() { for (const [avatar, P] of all) letGo(avatar, P); },
  };
}
