// A skater's weight (Sendy Skate). Where the board is is the board's own (physics.js) or the server's word (others.js); this
// is how a body rides it. Both feet stay on the bolts while the board pops, tips and carves under them; the knees soak up a
// landing and the pull of a transition; the shoulders open into a turn before the board comes round; the back foot steps
// down beside the board to push and climbs back on; the knees come up over a flipping board and the feet catch it; a grab's
// hand really takes hold of the edge it's named for; and the arms ride out to balance it all.
//
//   const w = createSkateWeight(parent);
//   w.step(s, dt, t, reduced);   w.wear(motion);   w.off(motion);
//   w.stand: where the feet are (parent's space): the board's own place and turn, tricks left out. The board is drawn there,
//   w.float up, turned by its flip.
//
// s: { at, q (the board's wheels and turn, in the parent's space), P, Q (the same in the world), speed, crouch 0…1, phase
// "ride" | "air" | "grind" | "manual", t (s in this air), pop (an ollie), flip: null | { k 0…1, roll }, grab, grind, nose (a
// nose manual), bal −1…1, kick 0…1 (how far through a push, 0: none), hard (falling at, m/s) }
import * as THREE from "three";
import { spring } from "../../skiing/weight.js";
import { pin as clamp } from "../../helpers.js";

const G = 9.81, HALF = Math.PI / 2, ease = (x) => x * x * (3 - 2 * x);
export const SKATE_STANCE = {
  feet: 0.31, // m: each foot from the board's middle (over its bolts)
  deck: 0.124, // m: a sole over the ground
  legs: [-0.22, 0.1], // m: how far the hips sink and rise
  soak: 13, soakD: 0.5, // the legs' spring (1/s) and how fast it settles
  sway: 10, swayD: 0.72, // the lean's
};
// which hand takes the board, and where on it: [front or back hand, across (− the toes' side), along (+ the nose)], then how
// the board is tipped to it [pitch, yaw, roll] and the way the body folds [forward, up on the board]
export const GRAB_AT = {
  indy: ["back", -0.15, -0.02, [0, 0, 0.22], [0.42, 0.24]],
  melon: ["front", 0.15, 0.04, [0, 0, -0.24], [0.1, 0.26]],
  method: ["front", 0.15, 0.08, [-0.55, 0.35, -0.5], [-0.3, 0.3]],
  stalefish: ["back", 0.15, -0.08, [0.1, 0, -0.3], [0.12, 0.28]],
  nosegrab: ["front", 0, 0.5, [-0.5, 0, 0], [0.34, 0.22]],
  tailgrab: ["back", 0, -0.5, [0.5, 0, 0], [0.3, 0.22]],
  crail: ["back", -0.1, 0.42, [-0.3, 0.2, 0.16], [0.5, 0.26]],
  madonna: ["front", 0.14, 0.34, [-0.45, -0.3, -0.2], [0.24, 0.26], "front"],
  benihana: ["back", 0, -0.46, [0.42, -0.2, 0], [0.3, 0.24], "back"],
};
// how the board sits on what it grinds: [pitch (+ nose down), yaw]
export const GRIND_AT = {
  fiftyfifty: [0, 0], nosegrind: [0.3, 0], fivezero: [-0.3, 0], boardslide: [0, HALF], lipslide: [0, -HALF],
  crooked: [0.24, 0.42], overcrook: [0.24, -0.42], smith: [0.2, 0.34], feeble: [-0.12, -0.34],
};
const TRUCK = 0.31; // m: a truck from the middle: what a tipped board pivots on

/** The kick-push: how far through it (0…1) → { down 0…1 on the ground, x, y, z of the foot off its bolt, turn 0…1 to the nose } */
export function pushFoot(k, out = {}) {
  // up off the tail and forward, down beside the front truck, swept back past the tail, up and home
  const reach = ease(clamp(k / 0.24, 0, 1)), sweep = clamp((k - 0.24) / 0.46, 0, 1), home = ease(clamp((k - 0.7) / 0.3, 0, 1));
  out.on = reach * (1 - home);
  out.down = k > 0.24 && k < 0.7 ? 1 : 0;
  out.z = (reach * 0.52 - sweep * 0.95) * (1 - home);
  out.lift = 0.14 * Math.sin(Math.PI * clamp(k / 0.24, 0, 1)) + 0.2 * Math.sin(Math.PI * clamp((k - 0.7) / 0.3, 0, 1));
  return out;
}

export function createSkateWeight(parent, stance = 1) {
  const stand = new THREE.Object3D();
  stand.name = "skate-stance";
  parent.add(stand);
  const front = stance > 0 ? "R" : "L", back = stance > 0 ? "L" : "R", toes = -stance; // (the toes' side of the board: the way they face)
  const lean = [0, 0], lift = [0, 0], nod = [0, 0], twist = [0, 0], tip = [[0, 0], [0, 0], [0, 0]], rise = [0, 0], held = [0, 0];
  const arm = { L: [[1.2, 0], [-0.5, 0]], R: [[1.2, 0], [-0.5, 0]] }, arms = { L: [0, 0], R: [0, 0] };
  const v3 = () => new THREE.Vector3();
  const leg = { L: { on: stand, at: v3(), w: 1, turn: 0 }, R: { on: stand, at: v3(), w: 1, turn: 0 } }, hand = { on: stand, at: v3(), w: 1, turn: 0 };
  const touch = { Leg_L: leg.L, Leg_R: leg.R, Shoulder_L: null, Shoulder_R: null }, hips = v3();
  const N = v3(), F = v3(), R = v3(), F0 = v3(), P0 = v3(), V = v3(), V0 = v3(), e = new THREE.Euler(0, 0, 0, "YXZ"), q = new THREE.Quaternion(), foot = {};
  let fresh = true, was = "ride", rate = 0, pull = 0, sorted = 0, still = 0;
  const out = {
    stand, touch, hips, float: 0, lean: 0, nod: 0, twist: 0, arms,
    get wobble() { return sorted; },
    /** A knock from one side (−1 or 1: the x of it, in the board's own space): another skater, or the fence. */
    knock(side, k = 0.6) { (lean[1] += side * 5 * k), (lift[1] -= 0.8 * k), (sorted = Math.max(sorted, 0.6 * k)); },
    step(s, dt, t, reduced = false) {
      const air = s.phase === "air", grind = s.phase === "grind", man = s.phase === "manual", live = reduced ? 0 : 1;
      N.set(0, 1, 0).applyQuaternion(s.Q), F.set(0, 0, 1).applyQuaternion(s.Q);
      if (fresh || P0.distanceToSquared(s.P) > 30) (fresh = false), P0.copy(s.P), F0.copy(F), V0.set(0, 0, 0), (rate = pull = 0);
      if (dt > 1e-4) {
        // what they feel through the deck: how fast it turns under them, and how hard a transition pushes back
        V.copy(s.P).sub(P0).divideScalar(dt);
        R.crossVectors(N, F);
        const turned = air ? 0 : clamp(R.dot(F0) * -1 / dt, -6, 6), push = air || was === "air" ? 0 : clamp(V.sub(V0).dot(N) / dt / G, -1.2, 3);
        rate += (turned - rate) * (1 - Math.exp(-dt * 10));
        pull += (push - pull) * (1 - Math.exp(-dt * 9));
        V0.copy(s.P).sub(P0).divideScalar(dt);
        if (was === "air" && !air) (lift[1] -= clamp(0.9 + (s.hard ?? 3) * 0.32, 0.9, 3.4)), (sorted = Math.max(sorted, 0.35));
        if (was !== "air" && air && s.pop) lift[1] += 1.9; // (stood up hard: the pop)
      }
      P0.copy(s.P), F0.copy(F);
      was = s.phase;
      sorted = Math.max(0, sorted - dt);
      still += ((s.speed < 0.6 ? 1 : 0) - still) * Math.min(1, dt * 4);

      // --- the board under them: popped, tipped to a hand, up on a truck -------------------------------------------------
      const g = air && s.grab ? GRAB_AT[s.grab] ?? GRAB_AT.indy : null, gr = grind ? GRIND_AT[s.grind] ?? GRIND_AT.fiftyfifty : null;
      const pop = air && s.pop && !s.flip ? Math.sin(Math.PI * clamp((s.t ?? 1) / 0.34, 0, 1)) * 0.5 : 0;
      const want = g ? g[3] : gr ? [gr[0], gr[1], (s.bal ?? 0) * 0.08] : man ? [(s.nose ? 0.3 : -0.32) + (s.bal ?? 0) * 0.1, 0, 0] : [0, 0, 0];
      spring(tip[0], want[0], 15, 0.8, dt), spring(tip[1], want[1], 15, 0.85, dt), spring(tip[2], g ? want[2] * stance : want[2], 15, 0.8, dt);
      spring(held, g ? 1 : 0, 14, 0.9, dt);
      const k = clamp(held[0], 0, 1), fl = s.flip ? Math.sin(Math.PI * clamp(s.flip.k, 0, 1)) * live : 0;
      const pitch = tip[0][0] - pop, up = air ? 0 : TRUCK * Math.abs(Math.sin(pitch)); // (tipped, it stands on one truck)
      spring(rise, g ? g[4][1] : 0, 13, 0.85, dt);
      stand.quaternion.copy(s.q).multiply(q.setFromEuler(e.set(pitch, tip[1][0], tip[2][0])));
      stand.position.set(0, up + rise[0] + 0.5 * pop * 0.3, 0).applyQuaternion(s.q).add(s.at);
      out.float = 0.24 * fl;

      // --- the feet ------------------------------------------------------------------------------------------------------
      const kick = !air && s.kick > 0 && live ? pushFoot(s.kick, foot) : null, kOn = kick ? kick.on : 0;
      const Fr = leg[front], Bk = leg[back], over = 0.24 * fl + 0.17 * fl;
      Fr.at.set(0, SKATE_STANCE.deck + over, SKATE_STANCE.feet), Bk.at.set(0, SKATE_STANCE.deck + over, -SKATE_STANCE.feet);
      Fr.turn = -stance * (HALF - 0.34 - 0.75 * kOn), Bk.turn = -stance * (HALF - 0.08) * (1 - kOn);
      if (pop > 0) (Fr.at.z += 0.12 * pop * 2), (Bk.at.z -= 0.1 * pop * 2); // (the front foot drags up the nose, the back one's on the tail)
      if (s.flip && fl > 0) {
        // the front foot flicks off the edge that turns it; both come down on it together
        const flick = Math.sin(Math.PI * clamp(s.flip.k / 0.45, 0, 1));
        (Fr.at.x += (s.flip.roll < 0 ? 1 : -1) * 0.2 * flick), (Fr.at.z += 0.1 * flick), (Fr.at.y += 0.05 * flick);
      }
      if (g?.[5] && k > 0.1) { const O = g[5] === "front" ? Fr : Bk; (O.at.x += 0.34 * k * stance), (O.at.y -= 0.12 * k); } // (a foot kicked off it)
      if (kick) {
        Bk.at.x = toes * 0.27 * kOn;
        Bk.at.y = SKATE_STANCE.deck * (1 - kOn) + 0.01 * kOn + kick.lift;
        Bk.at.z = -SKATE_STANCE.feet + kick.z;
      }

      // --- the body ------------------------------------------------------------------------------------------------------
      const carve = air ? 0 : clamp(-Math.atan((s.speed * rate) / G) * 0.75, -0.55, 0.55) + (grind || man ? -(s.bal ?? 0) * 0.16 : 0);
      spring(lean, carve + (kick ? -toes * 0.07 * kOn : 0), SKATE_STANCE.sway, SKATE_STANCE.swayD, dt);
      const low = air ? (g ? -0.14 : s.flip ? 0.06 : -0.07) : -0.035 - 0.17 * (s.crouch ?? 0) - 0.05 * Math.max(0, pull) + 0.04 * Math.max(0, -pull) - 0.06 * kOn - (grind || man ? 0.09 : 0) - 0.05 * Math.min(1, Math.abs(lean[0]) * 2) + 0.02 * still;
      spring(lift, clamp(low, ...SKATE_STANCE.legs), SKATE_STANCE.soak, SKATE_STANCE.soakD, dt);
      const H = clamp(lift[0], ...SKATE_STANCE.legs);
      if (H !== lift[0]) (lift[0] = H), (lift[1] *= -0.1);
      // chest open to where they're going, round into a turn before the board; forward to push; with a slide, along the rail
      spring(twist, stance * (0.36 + 0.85 * kOn) + clamp(rate * 0.16, -0.5, 0.5) + tip[1][0] * (grind ? 0.8 : 0.3), 9, 0.75, dt);
      spring(nod, (g ? g[4][0] : 0.08 + 0.3 * (s.crouch ?? 0) + 0.12 * Math.min(1, Math.max(0, pull))) - 0.45 * Math.min(0, H + 0.03) + 0.1 * kOn, 11, 0.75, dt);
      out.lean = lean[0], out.nod = nod[0], out.twist = twist[0];
      // the hips over the feet: out over the edge they lean on, up over a flipping board, down to a held one
      hips.set(-lean[0] * 0.14, H + 0.2 * fl + (air ? 0 : up) + (g ? 0.02 : 0), 0);

      // --- the arms ------------------------------------------------------------------------------------------------------
      const fast = clamp(s.speed / 11, 0, 1), bal = grind || man ? s.bal ?? 0 : 0;
      const wob = live * (0.05 * Math.sin(t * 3.7) * (0.4 + fast) + sorted * 0.8 * Math.sin(t * 14));
      const crouched = s.crouch ?? 0, tilt = clamp(rate * 0.12, -0.35, 0.35) * -toes;
      const A = air ? [1.25, pop ? 0.75 : 0.35] : grind || man ? [1.42, 0.22] : [1.2 - 0.25 * fast, -0.62 + 0.42 * fast - 0.25 * crouched];
      const set = (side, th, y) => { const a = arm[side]; (arms[side][0] = spring(a[0], th, 13, 0.75, dt)), (arms[side][1] = spring(a[1], y, 13, 0.7, dt)); };
      set(front, A[0] + (kick ? 0.35 * kOn : 0), clamp(A[1] + wob + bal * 0.6 + tilt, -1, 1));
      set(back, A[0] + 0.18 + (kick ? 0.5 * kOn - 0.8 * (kick.down ? 1 : 0) : 0), clamp(A[1] - wob - bal * 0.6 - tilt + 0.08, -1, 1));
      touch.Shoulder_L = touch.Shoulder_R = null;
      if (g) {
        hand.at.set(g[1] * stance * (g[1] ? 1 : 0), SKATE_STANCE.deck - 0.03, g[2]);
        hand.w = clamp(k * 1.3, 0, 1);
        touch[`Shoulder_${g[0] === "front" ? front : back}`] = hand;
      }
      return out;
    },
    /** Onto their body (avatar.js's motion): call before its update. */
    wear(m, s) {
      m.touch = touch, m.hips = hips, m.skiLift = 0, m.stance = stance;
      m.boardLean = lean[0], m.skiNod = nod[0], m.boardTwist = twist[0], m.skiArms = arms;
      m.skiTuck = clamp((s?.crouch ?? 0) * 0.5 + held[0] * 0.5, 0, 1), m.boardKick = 0;
    },
    /** Off the board (a fall, or a step off): their own body back. */
    off(m) {
      if (m.hips !== hips) return;
      m.touch = m.hips = m.skiArms = null, m.skiLift = m.skiNod = m.boardLean = m.boardTwist = undefined;
      fresh = true;
    },
    dispose() { stand.removeFromParent(); },
  };
  return out;
}
