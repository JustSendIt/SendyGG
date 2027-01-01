// A bat let go of as its batter runs: it turns flat as it falls, knocks once on the dirt, slides a little and lies there.
//   const B = letGo(gear, [x, z], ground)   gear: athlete/motion.js M.gear as it was (pos: its knob, dir: toward its barrel);
//                                           how fast it's tossed along the ground (m/s); the ground's height
//   B.at(t)                                 { pos, dir } at t seconds
import { Vector3 } from "three";

const G = 9.81, MID = 0.55, LOW = 0.033, TILT = 0.008; // (where a bat balances, m from its knob; how high that is as it lies there, and how it slopes: a barrel's thicker than a handle)
const UP = new Vector3(0, 1, 0);
export function letGo({ pos, dir }, [vx, vz], ground) {
  const from = dir.clone().normalize(), mid = pos.clone().addScaledVector(from, MID), flat = new Vector3(from.x, 0, from.z);
  if (flat.lengthSq() < 0.01) flat.set(vz || 1, 0, -vx);
  flat.normalize().applyAxisAngle(UP, 0.8).setY(TILT);
  const h = Math.max(0.02, mid.y - ground - LOW), T = Math.sqrt((2 * h) / G), hop = 0.22 * G * T, T2 = (2 * hop) / G;
  const at = { pos: new Vector3(), dir: new Vector3() };
  return {
    at(t) {
      const k = Math.min(1, t / T), u = Math.min(T2, Math.max(0, t - T)), far = Math.min(t, T) + (1 - Math.exp(-9 * Math.max(0, t - T))) / 9;
      at.dir.copy(from).lerp(flat, k * k * (3 - 2 * k));
      at.dir.y += 0.14 * Math.sin((Math.PI * u) / T2); // (the barrel's end comes up off the knock)
      at.dir.normalize();
      at.pos.set(mid.x + vx * far, ground + LOW + (t < T ? h - (G * t * t) / 2 : hop * u - (G * u * u) / 2), mid.z + vz * far).addScaledVector(at.dir, -MID);
      return at;
    },
  };
}
