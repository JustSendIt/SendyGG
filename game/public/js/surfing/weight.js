// A surfer's weight (Send Surfing). Where they are on the wave is the rider's (rider.js) or the server's word; this is how
// a body carries itself there. Both feet stay planted on the deck, front foot over the stringer's middle and back foot on
// the tail, while the board rolls under them: the rail bites first and the hips come over after it, the legs give as the
// wave throws the board about and stand up as it lets them, the shoulders open into a turn before the board comes round,
// the arms ride high and low to balance it, and a landing goes down into the knees and back up.
//
//   const w = createSurfWeight(root, deck, stance);   w.step(st, bank, dt, t, reduced) → { lean, lift, twist, nod, wob, touch, up }
//   w.knock(side, k): another surfer's shoulder, or a lump of whitewater
import * as THREE from "three";
import { spring } from "../skiing/weight.js";
import { pin as clamp } from "../helpers.js";

export const STAND = {
  feet: 0.3, // m: each foot from the middle of the stance
  back: -0.06, // m: the stance's middle behind the board's
  deck: 0.062, // m: a sole over the board's own middle
  legs: [-0.2, 0.12], // m: how far the hips sink and rise
  soak: 12, soakD: 0.5, // the legs' spring (1/s) and how fast it settles
  sway: 9.5, swayD: 0.66, // the body's lean behind the rail
};

export function createSurfWeight(root, deck, stance = 1) {
  const lean = [0, 0], lift = [0, 0], twist = [0, 0], nod = [0, 0], up = [0, 0];
  const pads = [-1, 1].map((s) => { const o = new THREE.Object3D(); o.position.set(0, STAND.deck, STAND.back + s * stance * STAND.feet); deck.add(o); return o; });
  // (the rig's L is at −x and its R at +x: stood sideways, the R foot is ahead for a regular stance)
  const at = () => new THREE.Vector3(), touch = { Leg_L: { on: pads[0], at: at(), w: 1, turn: 0 }, Leg_R: { on: pads[1], at: at(), w: 1, turn: 0 } };
  const P = new THREE.Vector3(), N = new THREE.Vector3(), out = { lean: 0, lift: 0, twist: 0, nod: 0, wob: 0, chop: 0, up: 0, touch };
  let px = NaN, py = 0, pz = 0, vn = 0, was = "wait", psi = 0, rate = 0, sorted = 0;
  return {
    pads,
    get off() { return sorted; },
    knock(side, k = 0.6) {
      lean[1] += side * 5.5 * k;
      lift[1] -= 0.9 * k;
      twist[1] += side * 3 * k;
      sorted = Math.max(sorted, 0.6 * k);
    },
    step(st, bank, dt, t, reduced = false) {
      const stood = st.phase === "ride" || st.phase === "air", air = st.phase === "air";
      P.copy(root.position);
      N.set(0, 1, 0).applyQuaternion(root.quaternion);
      if (Number.isNaN(px) || Math.hypot(P.x - px, P.y - py, P.z - pz) > 6) (px = P.x), (py = P.y), (pz = P.z), (vn = 0), (psi = st.psi);
      if (dt > 1e-4) {
        // what the deck does under their feet, square to it: the legs take it
        const v = ((P.x - px) * N.x + (P.y - py) * N.y + (P.z - pz) * N.z) / dt;
        if (stood && !air) lift[1] = clamp(lift[1] + clamp(vn - v, -6, 6) * (was === "air" ? 0.5 : 0.36), -3.6, 2.4);
        vn += (v - vn) * (1 - Math.exp(-dt * 22));
        const turned = Math.atan2(Math.sin(st.psi - psi), Math.cos(st.psi - psi)) / dt;
        rate += (clamp(turned, -7, 7) - rate) * (1 - Math.exp(-dt * 9));
      }
      (px = P.x), (py = P.y), (pz = P.z), (psi = st.psi);
      if (was === "air" && st.phase === "ride") sorted = Math.max(sorted, 0.45);
      was = st.phase;
      sorted = Math.max(0, sorted - dt);
      // up onto their feet out of the paddle
      spring(up, stood ? 1 : 0, 15, 0.8, dt);
      if (!stood) (lean[0] *= 0.8), (lean[1] = 0), (twist[0] *= 0.8), (twist[1] = 0);
      const hard = Math.min(1, Math.abs(st.lean)), crouch = clamp(st.crouch ?? 0, 0, 1), tube = st.tube > 0.15 ? 1 : 0;
      spring(lean, air ? bank * 0.4 : bank, STAND.sway, STAND.swayD, dt);
      spring(lift, air ? (st.grab ? -0.15 : -0.05) : -0.02 - 0.12 * crouch - 0.05 * hard - 0.04 * tube, STAND.soak, STAND.soakD, dt);
      const H = clamp(lift[0], ...STAND.legs);
      if (H !== lift[0]) (lift[0] = H), (lift[1] *= -0.1);
      // chest open down the line, and round into the turn ahead of the board
      spring(twist, clamp(stance * 0.34 + clamp(rate * 0.13, -0.5, 0.5) * (st.dir ?? 1), -0.95, 0.95), 8, 0.7, dt);
      spring(nod, 0.1 * crouch + 0.2 * tube - 0.4 * H, 10, 0.75, dt);
      const live = reduced ? 0 : 1, fast = clamp((st.V ?? 0) / 14, 0, 1) * (air ? 0 : 1) * live;
      out.lean = lean[0];
      out.lift = H;
      out.twist = twist[0];
      out.nod = nod[0];
      out.up = clamp(up[0], 0, 1.08);
      // (the water under a board at speed is never quite flat; and arms that go round as they catch themselves)
      out.chop = fast * (0.6 * Math.sin(t * 23.1 + (st.x ?? 0) * 0.7) + 0.4 * Math.sin(t * 37.7));
      out.wob = live * (0.06 * Math.sin(t * 4.3) + 0.05 * out.chop + sorted * 0.9 * Math.sin(t * 15));
      for (const s of [-1, 1]) {
        const T = s < 0 ? touch.Leg_L : touch.Leg_R, front = s * stance > 0;
        T.turn = -stance * (Math.PI / 2 - (front ? 0.32 : 0.06)); // (the front foot turned a little to the nose)
        T.w = stood ? clamp((out.up - 0.35) * 2.2, 0, 1) : 0;
      }
      return out;
    },
  };
}
