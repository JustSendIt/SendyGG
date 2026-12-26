// A climber of Send Climbing as you see them: the player's own Sendling (or the base Sendy: meta/avatar.js) in the Send
// Spire's climbing gear (meta/peak/gear.js), its hands and feet on the very holds engine/climbflow.js put them on. The body
// follows them: close in on the rock, laid along its lean, hung from the hand that holds, out from it in a leap, head first
// over the edge at the top. One for you, one for each climber beside you (`follow`: from where the server says they are).
//
//   const m = createClimberModel({ look, colors, kit });  m.pose(flow, { wall, face }, dt, t, reduced);  m.hips (the rope's end)
import * as THREE from "three";
import { createAvatar } from "../meta/avatar.js";
import { dressAvatar } from "../meta/sendlings/dress.js";
import { createPeakGear } from "../meta/peak/gear.js";
import { FLOW, createGait, limbAt, standOff, stepGait } from "../engine/climbflow.js";
import { KIT_COLORS, cleanKit } from "./walls.js";
import { pin, smooth01 } from "../helpers.js";

const HIP = 0.9, IN = 1.25; // m, the feet to the hips; how far in over the edge you come at the top
const N = new THREE.Vector3(), OFF = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ");
/** The kit's gear: its color on the harness and the chalk bag (and the rope: main.js), white shoes. */
const gearOf = (kit) => { const c = KIT_COLORS[cleanKit(kit).color]; return { helmet: c, harness: c, shoes: "#f4f7f0", chalk: c, container: "#0e3b1c" }; };

export function createClimberModel({ look = null, colors = null, kit = null, shadows = true } = {}) {
  const root = new THREE.Group(), av = createAvatar({ colors, shadows });
  root.name = "climber";
  root.add(av.root);
  root.visible = false;
  av.setBlob?.(false); // (its shade is the sun's own, on the rock)
  const o = { root, av, gone: false, shown: false, gear: null, hips: new THREE.Vector3(), lean: 0, twist: 0, roll: 0, look: 0, up: 0, stood: null, T: 0 };
  const at = { lh: new THREE.Vector3(), rh: new THREE.Vector3(), lf: new THREE.Vector3(), rf: new THREE.Vector3() };
  // (the rig's own left is at its −x: with its face to the wall, that's the hand to your right)
  const SWAP = { lh: at.rh, rh: at.lh, lf: at.rf, rf: at.lf };
  o.ready = av.ready
    .then(async () => {
      if (look) await dressAvatar(av, { sendling: look }).catch(() => {});
      if (o.gone) return;
      av.update(0.016, 0, true);
      o.gear = createPeakGear(av, { colors: gearOf(kit), bare: true, stretch: 2 });
      o.gear.show({ climb: true });
      o.shown = true;
    })
    .catch(() => {});

  /**
   * On the wall as climber `f` is (climbflow.js's state, or follow()'s): hands and feet on its holds.
   * x: { wall, face } (scene.js). hidden: not drawn this frame.
   */
  o.pose = (f, { wall, face }, dt, t, reduced = false, hidden = false) => {
    root.visible = o.shown && !hidden;
    const over = f.phase === "mantle" || f.phase === "top" ? f.mantle : null, y = over ? Math.min(f.y, over.lip - 0.12) : f.y;
    face.normalAt(f.a, Math.min(y, wall.H - 1.2), N);
    const k = over ? smooth01(pin((f.y - over.lip + 0.35) / 1.1, 0, 1)) : 0, out = standOff(f) - k * IN;
    const air = f.phase === "leap" || f.phase === "fall", hang = f.phase === "hang";
    // the body: laid along the rock, swung toward the hand that holds, led by the way it's going
    const e = Math.min(1, dt * 9), sway = f.gait.sway;
    o.lean += (Math.asin(pin(N.y, -0.5, 0.6)) * (1 - k) * 0.85 + (hang ? -0.35 : air ? pin(-f.vy * 0.03, -0.18, 0.2) : 0.05) - o.lean) * e;
    o.roll += (sway * 0.17 + pin(f.va, -3, 3) * (air ? 0.1 : 0.045) + (hang ? Math.sin(t * 3.1) * 0.12 : 0) - o.roll) * e;
    o.twist += (-sway * 0.3 + pin(f.va, -2, 2) * 0.09 - o.twist) * e;
    E.set(o.lean, Math.PI + o.twist, o.roll);
    av.root.quaternion.setFromEuler(E);
    const zr = wall.out(f.a, y) + out;
    o.hips.set(f.a, f.y, zr);
    // (it breathes: more as the arms go)
    const br = reduced ? 0 : Math.sin(t * (2.2 + 3.4 * (1 - (f.grip ?? 1)))) * 0.012 * (1.4 - (f.grip ?? 1));
    av.root.position.copy(OFF.set(0, -HIP, 0).applyQuaternion(av.root.quaternion)).add(o.hips);
    av.root.position.y += br;
    if (!root.visible) return;
    const mo = av.motion;
    (mo.grounded = true), (mo.speed = 0), (mo.vy = 0), (mo.turn = 0);
    av.root.updateMatrixWorld(true);
    av.update(dt, t, reduced);
    if (!o.gear) return;
    av.root.updateMatrixWorld(true);
    if (k > 0.55) {
      // up and over: the hands push down on the edge, then they're yours again
      o.gear.poseClimb(null);
      return;
    }
    for (const n of ["lh", "rh", "lf", "rf"]) {
      const q = limbAt(f.gait, n), qy = over ? Math.min(q.y, over.lip) : q.y;
      face.normalAt(q.a, Math.min(qy, wall.H - 0.4), N);
      const lift = 0.07 + q.out + (air ? (n[1] === "h" ? 0.1 : 0.24) : 0) + (hang ? 0.3 : 0);
      // (a hand goes a little past its place, out to the side and up: a Sendling is round, and his hands show beyond him)
      const s = n[0] === "l" ? -1 : 1, wide = n[1] === "h" && !over ? 0.17 : 0, ha = pin(q.a + s * wide, -wall.half, wall.half), hy = Math.min(wall.H, qy + wide * 1.1);
      at[n].set(ha, hy, wall.out(ha, hy)).addScaledVector(N, lift);
      if (over && n[1] === "h") at[n].set(q.a, over.lip + 0.04, wall.out(q.a, wall.H) - 0.35);
    }
    o.gear.poseClimb(SWAP);
    // hands shaking out while it rests on spent arms
    if (f.tired && !reduced) av.root.rotation.z += Math.sin(t * 17) * 0.012;
  };
  /**
   * Up: from where you came over the edge to your place by the bell, then round to face the view (or the cheers).
   * s: s since the top; to: { x, z } your place; turn: the way you face at the end.
   */
  o.stand = (from, to, H, s, dt, t, reduced = false, turn = 0) => {
    root.visible = o.shown;
    const d = Math.hypot(to.x - from.x, to.z - from.z), T = Math.max(0.35, d / 3.4), u = smooth01(pin((s - 0.15) / T, 0, 1)), going = u > 0.01 && u < 0.99;
    const way = Math.atan2(to.x - from.x, to.z - from.z);
    let yaw = u < 0.99 ? way : turn;
    if (o.stood == null) o.stood = Math.PI;
    o.stood += Math.atan2(Math.sin(yaw - o.stood), Math.cos(yaw - o.stood)) * Math.min(1, dt * 7);
    av.root.position.set(from.x + (to.x - from.x) * u, H, from.z + (to.z - from.z) * u);
    av.root.rotation.set(0, o.stood, 0, "YXZ");
    o.hips.copy(av.root.position).setY(H + HIP);
    if (o.gear) for (const n of ["Shoulder_L", "Shoulder_R"]) av.root.getObjectByName(n)?.scale.setScalar(1);
    const mo = av.motion, jump = !reduced && u >= 0.99 && s < 5 ? Math.max(0, Math.sin((s - T) * 6.2)) : 0;
    av.root.position.y += jump * 0.34;
    (mo.grounded = jump < 0.02), (mo.speed = going ? 3.2 : 0), (mo.vy = jump > 0 ? Math.cos((s - T) * 6.2) * 2 : 0);
    if (root.visible) av.update(dt, t, reduced);
    if (u >= 0.99 && !reduced && o.gear) {
      // arms up: you did it
      const w = Math.sin(t * 9) * 0.25, up = s < 5 ? 1 : 0;
      if (up) {
        av.root.updateMatrixWorld(true);
        for (const [n, sgn] of [["lh", -1], ["rh", 1]]) at[n].set(sgn * (0.75 + w * sgn * 0.3), 2.3, 0.1).applyQuaternion(av.root.getWorldQuaternion(Q)).add(av.root.position);
        o.gear.poseClimb({ lh: at.lh, rh: at.rh });
      }
    }
  };
  o.dispose = () => {
    o.gone = true;
    o.gear?.dispose();
    root.removeFromParent();
    root.traverse((n) => {
      if (n.isSprite) n.material.map?.dispose(), n.material.dispose();
    });
    av.dropPet?.();
    av.dispose?.();
  };
  return o;
}

/**
 * Another climber's state here: eased between the rows the server sends, its limbs worked out from where its body is (the
 * same climber as yours, seen from beside it). pose() takes what `step` returns.
 */
export function createFollower(wall, { a, y }) {
  const f = { a, y, va: 0, vy: 0, phase: "on", t: 0, grip: 1, flow: 0, tired: false, leap: null, mantle: null, gait: createGait(wall, { a, y }) };
  /** p: { phase, a, y, va, vy, flow, grip } now. */
  f.step = (dt, p) => {
    if (p.phase !== f.phase) (f.phase = p.phase), (f.t = 0), (f.leap = p.phase === "leap" ? { T: FLOW.leap.tMax } : null), (f.mantle = p.phase === "mantle" || p.phase === "top" ? { lip: wall.H, top: true } : null);
    f.t += dt;
    Object.assign(f, { a: p.a, y: p.y, va: p.va, vy: p.vy, grip: p.grip, flow: p.flow, tired: p.grip < 0.05 });
    return stepGait(f.gait, dt, f.a, f.y, f.va, f.vy, wall, { free: f.phase !== "on" }), f;
  };
  return f;
}
