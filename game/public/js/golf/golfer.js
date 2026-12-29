// Whoever's at the ball on Send Golf (UNIVERSE.md §4 "Send Golf"): their club, really held (both hands on the grip,
// meta/contact.js), feet planted on the grass, and the body wound up and let go behind it (swing.js). What they wear is
// theirs and stays as it is.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ADDRESS, CLUB_LENGTH, newPose, swingPose } from "./swing.js";

/** A bar with its edges eased (w × h × d, r the edge's own radius). */
function bar(w, h, d, r) {
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -y), s.lineTo(x, -y), s.lineTo(x, y), s.lineTo(-x, y), s.lineTo(-x, -y);
  return new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 4, curveSegments: 1 }).translate(0, 0, r - d / 2);
}
const steel = new THREE.MeshPhysicalMaterial({ color: "#b9c1c5", metalness: 1, roughness: 0.34, clearcoat: 0.3 }), black = new THREE.MeshPhysicalMaterial({ color: "#10150f", metalness: 0.3, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
const lime = new THREE.MeshStandardMaterial({ color: "#c6f000", roughness: 0.4 }), rubber = new THREE.MeshStandardMaterial({ color: "#141a12", roughness: 0.92 }), satin = new THREE.MeshStandardMaterial({ color: "#aeb6ba", metalness: 1, roughness: 0.42 });
const FLAT = ADDRESS.clone().invert(); // (a head's own frame: its sole on the grass, its face to the target, its toe away from you)

/** A wood's head: a smooth pear, flat at the face, its crown black, its sole steel. */
function wood(k) {
  const g = new THREE.SphereGeometry(1, 48, 32), P = g.attributes.position, L = 0.118 * k, W = 0.062 * k, H = 0.034 * k;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const back = Math.max(0, -x);
    y *= y < 0 ? 0.8 : 1 - 0.35 * back; // (flat under, the crown falling away behind)
    z *= 1 - 0.32 * back * back;
    x = x > 0 ? Math.min(x * 0.5, 0.3) : x; // the face
    P.setXYZ(i, x * L * 0.72, y * H, z * W + W * 0.55);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, black), sole = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.72, W * 0.6, 0.004, 40).scale(1.15, 1, 0.9).translate(-L * 0.18, -H * 0.79, W * 0.55), satin);
  const face = new THREE.Mesh(bar(0.004, H * 1.35, W * 1.35, 0.0018).translate(L * 0.215, 0, W * 0.55), satin), dot = new THREE.Mesh(new THREE.SphereGeometry(0.0045 * k, 16, 10).scale(1.6, 0.4, 0.5).translate(L * 0.1, H * 0.96, W * 0.55), lime);
  return [m, sole, face, dot];
}
/** An iron's or a wedge's: a blade that grows toward the toe, its grooves, a thick sole. */
function iron(loft) {
  const s = new THREE.Shape(), a = (loft * Math.PI) / 180;
  s.moveTo(0, 0), s.lineTo(0.064, -0.002), s.bezierCurveTo(0.082, 0, 0.086, 0.028, 0.078, 0.05), s.bezierCurveTo(0.07, 0.056, 0.03, 0.034, 0.004, 0.026), s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelSize: 0.0022, bevelThickness: 0.0022, bevelSegments: 5, curveSegments: 20 });
  // (drawn heel to toe along x: turned so the toe's along z and the face looks down +x, laid back by its loft)
  const lay = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)), low = new THREE.Matrix4().makeTranslation(0, -0.04, -0.006);
  g.applyMatrix4(lay).applyMatrix4(low);
  const lines = [];
  for (let k = 0; k < 8; k++) lines.push(bar(0.05 - k * 0.0015, 0.0008, 0.0008, 0.0003).translate(0.041 + k * 0.001, 0.006 + k * 0.0038, -0.0024));
  const grooves = mergeGeometries(lines).applyMatrix4(lay).applyMatrix4(low), sole = new THREE.CapsuleGeometry(0.0085, 0.056, 8, 16).rotateX(Math.PI / 2).translate(0.001, -0.039, 0.03);
  return [new THREE.Mesh(g, steel), new THREE.Mesh(grooves, black), new THREE.Mesh(sole, steel)];
}
/** A putter's: a mallet with one line down it to aim by. */
function putter() {
  const s = new THREE.Shape();
  s.moveTo(0.012, -0.05), s.lineTo(0.012, 0.05), s.quadraticCurveTo(0.012, 0.054, 0.008, 0.054), s.bezierCurveTo(-0.06, 0.056, -0.07, 0.03, -0.07, 0), s.bezierCurveTo(-0.07, -0.03, -0.06, -0.056, 0.008, -0.054), s.quadraticCurveTo(0.012, -0.054, 0.012, -0.05);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.017, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 6, curveSegments: 28 }).rotateX(-Math.PI / 2).translate(0, -0.048, 0.035);
  const mark = bar(0.066, 0.0015, 0.004, 0.0006).translate(-0.028, -0.0275, 0.035), face = bar(0.003, 0.017, 0.09, 0.001).translate(0.0155, -0.039, 0.035);
  return [new THREE.Mesh(g, black), new THREE.Mesh(mark, lime), new THREE.Mesh(face, steel)];
}
const LOFT = { "4i": 22, "5i": 26, "6i": 30, "7i": 34, "8i": 38, "9i": 42, PW: 46, GW: 50, SW: 55, LW: 59 }, SIZE = { D: 1.12, "3W": 0.92, "5W": 0.86, "3H": 0.74, "4H": 0.7 };

/** A club, its grip's butt at the origin, its head -y: .kind(id) puts on the club you picked. */
export function createClub() {
  const g = new THREE.Group(), L = CLUB_LENGTH, prof = (rows) => rows.map(([y, r]) => new THREE.Vector2(r, y));
  const grip = new THREE.Mesh(new THREE.LatheGeometry(prof([[-0.29, 0.0088], [-0.288, 0.0098], [-0.1, 0.0125], [-0.01, 0.0145], [0, 0.0138], [0.003, 0.009], [0.004, 0]]), 28), rubber);
  const rows = [[-L + 0.0, 0.0052], [-L + 0.05, 0.0058]];
  for (let k = 0; k < 9; k++) { const y = -L + 0.09 + k * ((L - 0.4) / 9), r = 0.006 + k * 0.0003; rows.push([y, r], [y + 0.0015, r + 0.0003]); } // (a steel shaft's steps)
  rows.push([-0.28, 0.0088]);
  const shaft = new THREE.Mesh(new THREE.LatheGeometry(prof(rows), 20), steel), ferrule = new THREE.Mesh(new THREE.LatheGeometry(prof([[-L + 0.005, 0.0085], [-L + 0.03, 0.0078], [-L + 0.045, 0.0058]]), 20), black), ring = new THREE.Mesh(new THREE.TorusGeometry(0.0093, 0.0011, 8, 24).rotateX(Math.PI / 2).translate(0, -0.288, 0), lime);
  const head = new THREE.Group(), made = new Map();
  head.position.y = -L;
  head.quaternion.copy(FLAT);
  g.add(grip, shaft, ferrule, ring, head);
  const ready = (o) => o.isMesh && (o.castShadow = true);
  g.traverse(ready);
  return Object.assign(g, {
    /**
     * In VR (hands.js): as long as you need it, m from its butt to its head (the grip stays as it is), the head sat on it
     * as it lies on the grass at your feet (q, the club's own frame). left: a left-hander's.
     */
    fit(m, q, left) {
      const k = (m - 0.28) / (L - 0.28);
      (shaft.scale.y = k), (shaft.position.y = 0.28 * (k - 1)), (head.position.y = -m), (ferrule.position.y = L - m);
      head.quaternion.copy(q), (head.scale.z = left ? -1 : 1);
    },
    kind(id) {
      if (g.userData.kind === id) return;
      g.userData.kind = id;
      if (!made.has(id)) {
        const h = new THREE.Group();
        h.add(...(id === "P" ? putter() : SIZE[id] ? wood(SIZE[id]) : iron(LOFT[id] ?? 34)));
        h.traverse(ready), head.add(h), made.set(id, h);
      }
      for (const [k, h] of made) h.visible = k === id;
    },
  });
}

/** Puts a club in the hands of the avatar `av` stood in `holder` (its +z to the ball, +x to the target). */
export function createGolfer(holder, av) {
  const club = createClub(), P = newPose(), feet = [new THREE.Object3D(), new THREE.Object3D()], v = (x, y, z) => new THREE.Vector3(x, y, z);
  holder.add(club, ...feet);
  // (a right-hander: the hand on the target's side at the top of the grip, the other under it)
  const touch = { Shoulder_R: { on: club, at: v(0, -0.045, 0), w: 1 }, Shoulder_L: { on: club, at: v(0, -0.155, 0), w: 1 }, Leg_L: { on: feet[0], at: v(0, 0, 0), w: 1, turn: -0.12 }, Leg_R: { on: feet[1], at: v(0, 0, 0), w: 1, turn: 0.28 } };
  // (stood easy, for a cheer: the club upright beside you, one hand on it)
  const easy = { Shoulder_L: { on: club, at: v(0, -0.02, 0), w: 1 }, Leg_L: touch.Leg_L, Leg_R: touch.Leg_R }, side = v(-0.66, CLUB_LENGTH + 0.02, 0.2);
  let wide = 0.2, on = true, flame = null;
  av.root.traverse((o) => (flame ??= !o.isMesh && /flame$/i.test(o.name) ? o : null));
  av.onPosed?.(() => flame && (flame.visible = false)); // (feet on the grass: the jet's out)
  const Q = newPose(), tip = v(0, 0, 0);
  const G = {
    club,
    /** Where the head is at a point of the swing, in the world (the streak is drawn through these, smooth at any frame rate). */
    headAt(theta, putt) {
      swingPose(theta, putt, Q);
      return holder.localToWorld(tip.set(0, -CLUB_LENGTH, 0).applyQuaternion(Q.club).add(Q.grip)).toArray();
    },
    theta: 0,
    /** Off: they stand easy (a cheer, a walk), the club at their side. */
    set holding(k) {
      on = k;
    },
    pose(theta, id = "D") {
      G.theta = theta;
      club.kind(id);
      const putt = id === "P";
      swingPose(theta, putt, P);
      club.position.copy(P.grip), club.quaternion.copy(P.club);
      wide += ((putt ? 0.17 : 0.23) - wide) * 0.2;
      feet[0].position.set(-wide, 0.05 * P.heel, 0.05 * P.heel), feet[0].rotation.set(0.75 * P.heel, 0.9 * P.heel, 0, "YXZ");
      feet[1].position.set(wide, 0, 0);
      const r = av.root;
      r.rotation.set(P.lean, P.turn, -P.tilt, "YXZ"), r.position.set(P.sway, -P.drop, -0.04);
      if (!on) {
        r.rotation.set(0, 0, 0), r.position.set(0, 0, 0);
        club.position.copy(side), club.quaternion.identity(), feet[0].rotation.set(0, 0, 0), feet[0].position.setY(0);
      }
      av.setMotion?.({ speed: 0, grounded: true, touch: on ? touch : easy });
    },
  };
  return G;
}
