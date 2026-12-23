// A Sendling's hands and feet on what they touch: a bar's grips, a pedal, a deck, a bat's handle, a ball. A Sendling's
// limbs have no elbows or knees, so a limb turns to its spot and stretches (or tucks) to reach it, the way a cartoon's
// do: the mitten closes on the grip and the sole sits on the pedal, wherever the body leans. One solver for every ride
// and sport, so contact looks the same in all of them.
//
//   motion.touch = { Shoulder_L: { on: bars, at: v3 }, Leg_R: { on: cranks, at: v3, w: 0.5 } }     (avatar.js calls reach)
//
// A key is a limb (avatar.js rig), `on` the object it holds, `at` the spot on it (its own space), `w` how much (1). A
// limb left out goes back to its own pose, eased. A foot's spot is under its sole, a hand's is the middle of the mitten.
// A foot sits flat on what it's on (its own up, turned out by `turn`, rad), its leg drawn from there up to the hip.
import * as THREE from "three";

const LIMBS = { Leg_L: -1, Leg_R: 1, Shoulder_L: -1, Shoulder_R: 1 };
/** How far a limb stretches past its own length, and how far it tucks in, m (a leg's sole is 0.41 m from the hip). */
export const STRETCH = { Leg: [-0.16, 0.42], Shoulder: [-0.2, 0.4] };
const EASE = 14; // a hand or foot lets go, or takes hold, in about a tenth of a second

/**
 * How a limb reaches from its joint to a spot `d` away: how far the joint's part slides out along the way there (the
 * limb's tube fills in behind it), m. Pure.
 */
export function slide(d, len, [tuck, far]) {
  return Math.max(tuck, Math.min(far, d - len));
}

/** For one avatar. rig, base: avatar.js's nodes and how they rest. → { reach(touch, dt), on } */
export function createContact(rig, base) {
  const st = {};
  const p = new THREE.Vector3(), dir = new THREE.Vector3(), rest = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Matrix4(), box = new THREE.Box3();

  // each limb's own measures: its length to the sole or the mitten's middle, and its tube (the part that stretches)
  function measure(key) {
    const n = rig[key], leg = key.startsWith("Leg"), side = LIMBS[key], axis = leg ? "y" : "x", sign = leg ? -1 : side;
    let len = 0, tube = null;
    for (const c of n.children) {
      if (!c.isMesh || c.userData.worn) continue;
      if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
      // (as it sits on the limb: an arm's mesh is modelled upright and turned on its side)
      c.updateMatrix();
      box.copy(c.geometry.boundingBox).applyMatrix4(c.matrix);
      const a = Math.min(box.min[axis] * sign, box.max[axis] * sign), b = Math.max(box.min[axis] * sign, box.max[axis] * sign);
      if (leg) len = Math.max(len, b);
      else if (/Hand/.test(c.name)) len = c.position[axis] * sign;
      if (tube && a >= tube.a) continue;
      // the tube: the part that starts nearest the joint; its own axis that runs along the limb is the one that stretches
      p.set(leg ? 0 : 1, leg ? 1 : 0, 0).applyQuaternion(q.copy(c.quaternion).invert());
      const own = Math.abs(p.x) > 0.7 ? "x" : Math.abs(p.y) > 0.7 ? "y" : "z";
      tube = { mesh: c, a, b, axis, own, sign, pos: c.position[axis], scale: c.scale[own], x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, home: c.position.clone(), quat: c.quaternion.clone() };
    }
    return { n, leg, side, len: len || (leg ? 0.41 : 0.42), tube, w: 0, limit: STRETCH[leg ? "Leg" : "Shoulder"], quat: new THREE.Quaternion(), flat: new THREE.Quaternion(), was: new THREE.Quaternion(), spot: new THREE.Vector3(), out: 0 };
  }

  function lay(L, b, ext, k) {
    // out along its own way, the tube grown back to the joint behind it
    L.n.position.copy(b.pos).addScaledVector(dir, ext * k);
    const T = L.tube;
    if (!T) return;
    const span = T.b - T.a, s = Math.max(0.35, (span + ext * k) / span);
    T.mesh.scale[T.own] = T.scale * s;
    // (its outer end stays where it is on the limb: at sign·b)
    const off = T.pos * T.sign; // where the mesh's own middle sits along the limb
    T.mesh.position[T.axis] = (T.b - (T.b - off) * s) * T.sign;
  }

  // a foot flat on its spot, k of the way there from where the leg's own pose has it; the leg between it and the hip
  const from = new THREE.Vector3(), ankle = new THREE.Vector3(), hip = new THREE.Vector3(), qt = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  function foot(L, b, k) {
    const n = L.n, T = L.tube;
    from.copy(b.pos);
    n.quaternion.copy(L.was).slerp(L.flat, k);
    // the sole on its spot: the limb's own frame stood over it by the leg's length
    rest.set(0, L.len, 0).applyQuaternion(L.flat).add(L.spot);
    n.position.copy(from).lerp(rest, k);
    // the tube: its lower end in the shoe as made, its upper end at the hip
    ankle.set(T.x, -T.b, T.z);
    hip.copy(b.pos).sub(n.position).applyQuaternion(q.copy(n.quaternion).invert());
    dir.copy(hip).sub(ankle);
    const d = dir.length() || 1e-4, s = Math.max(0.3, (d + 0.05) / (T.b - T.a - 0.03));
    qt.setFromUnitVectors(UP, dir.divideScalar(d));
    T.mesh.quaternion.copy(qt);
    T.mesh.scale.y = T.scale * s;
    T.mesh.position.set(-T.x, T.b * s, -T.z).applyQuaternion(qt).add(ankle);
  }

  return {
    on: false,
    reach(touch, dt) {
      let any = false;
      for (const key in LIMBS) {
        const n = rig[key], b = base[key];
        if (!n || !b) continue;
        const t = touch?.[key], L = (st[key] ??= t ? measure(key) : null);
        if (!L) continue;
        const want = t ? t.w ?? 1 : 0;
        L.w += (want - L.w) * Math.min(1, dt * EASE);
        if (Math.abs(want - L.w) < 0.004) L.w = want;
        if (t) {
          // the spot in the limb's own joint's space, now (both sides may have moved this frame)
          t.on.updateWorldMatrix(true, false);
          n.parent.updateWorldMatrix(true, false);
          inv.copy(n.parent.matrixWorld).invert();
          p.copy(t.at).applyMatrix4(t.on.matrixWorld).applyMatrix4(inv);
          L.spot.copy(p);
          if (L.leg) {
            // flat on it: the thing's own way up and forward, in the body's space
            t.on.matrixWorld.decompose(ankle, qt, hip);
            n.parent.matrixWorld.decompose(ankle, q, hip);
            L.flat.copy(q.invert()).multiply(qt);
            if (t.turn) L.flat.multiply(qt.setFromAxisAngle(UP, t.turn));
            // (no further than a leg goes)
            p.sub(b.pos);
            const far = L.len + L.limit[1];
            if (p.length() > far) p.setLength(far), L.spot.copy(p).add(b.pos);
          } else p.sub(b.pos);
          const d = p.length() || 1e-4;
          (L.dir ??= new THREE.Vector3()).copy(p).divideScalar(d);
          rest.set(L.leg ? 0 : L.side, L.leg ? -1 : 0, 0).applyQuaternion(b.quat);
          L.quat.setFromUnitVectors(rest, L.dir).multiply(b.quat);
          L.out = slide(d, L.len, L.limit);
        }
        if (L.w <= 0) {
          if (L.held) {
            L.held = false;
            dir.set(0, 0, 0);
            n.position.copy(b.pos);
            n.quaternion.copy(b.quat);
            const T = L.tube;
            if (T) T.mesh.position.copy(T.home), T.mesh.quaternion.copy(T.quat), (T.mesh.scale[T.own] = T.scale);
          }
          continue;
        }
        L.held = any = true;
        if (L.leg && L.tube) {
          L.was.copy(n.quaternion);
          foot(L, b, L.w);
          continue;
        }
        dir.copy(L.dir);
        n.quaternion.slerp(L.quat, L.w);
        lay(L, b, L.out, L.w);
      }
      this.on = any;
    },
  };
}
