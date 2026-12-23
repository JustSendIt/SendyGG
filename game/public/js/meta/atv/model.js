// The Send ATV's model (UNIVERSE.md §4 "Sendy's Quadlands"): a 450 sport quad like the real ones, along +z, its tyres
// on the ground at y 0. Four fat knobbly tyres on alloy rims (21-inch fronts, wider 20-inch rears), 1.27 m between the
// axles and 1.16 m across; double A-arms and coil-over shocks at the front, the front wheels each on its own knuckle;
// a swingarm, a monoshock and one solid axle at the back (its sprocket and chain on the left, its disc on the right);
// a tube frame, the engine and its header round to a silencer on the right; a nose with two lights, fenders over all
// four wheels, a tank cover and a long seat; raked bars with a pad, grips and levers; nerf bars with heel guards and
// pegs, a front bumper, a skid plate, a rear grab bar, and a rocket on it (rocket.js: nitro lights it, burn(root, k, t)).
// Branded Send (brand.js): the mark on the nose, SEND on the rear fenders' sides, the rocket's and the bar pad, a race
// plate (the mark and its number) on the bars. Neon under it at night (neon.js).
//
//   const root = atvModel(tint, number);   tint 0 lime, 1 magenta, 2 cyan, 3 gold; number on its plate
//   root.userData.front                     the bars and their stem: turn it (rotation.y, steering)
//   root.userData.knuckles                  [left, right]: the front wheels' steering (rotation.y)
//   root.userData.wheels / .radii           [front left, front right, rear left, rear right]: spin them (rotation.x)
//   root.userData.holders                   the same four's mounts: move them up (position.y) as the suspension compresses
//   ATV_SEAT                                where the rider sits
import * as THREE from "three";
import { PAL, toy } from "../mats.js";
import { brandMats, plateMat, sticker } from "../brand.js";
import { rocketOne } from "../rocket.js";
import { underglow } from "../neon.js";
import { mergeStatic } from "../bake.js";
import { PARTS } from "../moto/model.js";
import { paintable } from "../wrap.js";

export const ATV_SEAT = { y: 0.86, z: -0.16 };
export const ATV_WHEELS = { front: 0.265, rear: 0.255, base: 1.27, track: 1.16, fz: 0.66, rz: -0.61 };
export const ATV_TINTS = [PAL.acid, PAL.white, PAL.cyan, PAL.gold];
// (it faces +z, so +x is its left: the chain and sprocket; the exhaust and the rear disc on its right, -x)
const { tube, curve, box, slab } = PARTS;
const W = ATV_WHEELS, HX = W.track / 2;

/** A quad's wheel at the origin (its axle along x): a wide low tyre with knobs in three rows, a dished alloy rim. */
function wheel(r, wide, M) {
  const g = new THREE.Group(), rimR = r * 0.52, sh = 0.045;
  const prof = [[rimR, -wide / 2], [r - sh, -wide / 2], [r, -wide / 2 + sh], [r, wide / 2 - sh], [r - sh, wide / 2], [rimR, wide / 2]].map(([a, b]) => new THREE.Vector2(a, b));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(prof, 28).rotateZ(Math.PI / 2), M.rubber);
  tyre.castShadow = true;
  g.add(tyre);
  const n = 22, knob = new THREE.BoxGeometry(wide * 0.26, 0.022, 0.04), knobs = new THREE.InstancedMesh(knob, M.rubber, n * 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n * 3; i++) {
    const row = i % 3, a = (Math.floor(i / 3) / n) * Math.PI * 2 + (row === 1 ? Math.PI / n : 0);
    q.setFromEuler(e.set(a, 0, (row - 1) * 0.3));
    m4.compose(new THREE.Vector3((row - 1) * wide * 0.31, Math.cos(a) * (r + 0.006), Math.sin(a) * (r + 0.006)), q, new THREE.Vector3(1, 1, 1));
    knobs.setMatrixAt(i, m4);
  }
  g.add(knobs);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR * 0.82, wide * 0.72, 20, 1, true).rotateZ(Math.PI / 2), M.alu);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.84, rimR * 0.84, 0.02, 20).rotateZ(Math.PI / 2), M.rim);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, wide * 0.5, 10).rotateZ(Math.PI / 2), M.steel);
  g.add(dish, face, cap);
  return g;
}

const made = new Map();
/** A Send ATV in one of four colours, its plate numbered `number` (a clone: they share geometry). */
export function atvModel(tint = 0, number = 1) {
  const k = ((tint % 4) + 4) % 4;
  if (!made.has(k)) made.set(k, mergeStatic(build(ATV_TINTS[k])));
  const root = made.get(k).clone(true);
  const ud = root.userData;
  ud.front = root.getObjectByName("front");
  ud.knuckles = [root.getObjectByName("knuckleL"), root.getObjectByName("knuckleR")];
  ud.wheels = ["wheelFL", "wheelFR", "wheelRL", "wheelRR"].map((nm) => root.getObjectByName(nm));
  ud.holders = ["holdFL", "holdFR", "holdRL", "holdRR"].map((nm) => root.getObjectByName(nm));
  ud.radii = [W.front, W.front, W.rear, W.rear];
  const pm = plateMat(number, ATV_TINTS[k]);
  if (pm) root.traverse((o) => o.name === "plate" && (o.material = pm));
  return root;
}

function build(colour) {
  const M = {
    paint: paintable(toy(colour, { rough: 0.32, rimStrength: 0.14 })), // (a Vehicle wrap covers it: wrap.js)
    white: toy("#eef0f4", { rough: 0.38, rimStrength: 0.1 }),
    dark: toy("#1b1c22", { rough: 0.5, rimStrength: 0.08 }),
    rubber: toy("#121216", { rough: 0.95, rimStrength: 0 }),
    rim: toy("#2a2b31", { rough: 0.3, metal: 0.7, rimStrength: 0.04 }),
    alu: toy("#b8bfca", { rough: 0.28, metal: 0.9, rimStrength: 0.05 }),
    steel: toy("#c9ced8", { rough: 0.2, metal: 0.95, rimStrength: 0.04 }),
    pipe: toy("#b08a5a", { rough: 0.3, metal: 0.85, rimStrength: 0.05 }),
    seat: toy("#141519", { rough: 0.75, rimStrength: 0.06 }),
    lamp: toy("#fff6d8", { rough: 0.2, emissive: "#fff2c0", emissiveIntensity: 1.2 }),
  };
  const root = new THREE.Group();
  root.name = "atv";
  const B = brandMats();
  const add = (m) => (m && root.add(m), m);

  // --- the wheels: each on a mount (the suspension moves it), the fronts on steering knuckles -------------------------
  for (const [nm, sx, front] of [["FL", 1, true], ["FR", -1, true], ["RL", 1, false], ["RR", -1, false]]) {
    const hold = new THREE.Group(), r = front ? W.front : W.rear;
    hold.name = `hold${nm}`;
    hold.position.set(sx * HX, r, front ? W.fz : W.rz);
    const w = wheel(r, front ? 0.18 : 0.25, M);
    w.name = `wheel${nm}`;
    if (front) {
      const kn = new THREE.Group();
      kn.name = `knuckle${nm[1]}`;
      kn.add(w);
      hold.add(kn);
    } else hold.add(w);
    root.add(hold);
  }

  // --- the frame: lower rails, the head's down tubes, the upper rails and the subframe ---------------------------------
  for (const sx of [-1, 1]) {
    add(tube([sx * 0.15, 0.26, 0.6], [sx * 0.15, 0.26, -0.3], 0.02, M.paint));
    add(tube([sx * 0.15, 0.26, 0.6], [sx * 0.08, 0.76, 0.46], 0.02, M.paint));
    add(tube([sx * 0.08, 0.76, 0.46], [sx * 0.15, 0.62, -0.18], 0.02, M.paint));
    add(tube([sx * 0.15, 0.26, -0.3], [sx * 0.15, 0.62, -0.18], 0.02, M.paint));
    add(tube([sx * 0.15, 0.62, -0.18], [sx * 0.17, 0.74, -0.86], 0.016, M.paint)); // the subframe
    add(tube([sx * 0.15, 0.4, -0.26], [sx * 0.17, 0.72, -0.8], 0.014, M.paint));
    // the front suspension: double A-arms from the frame to the knuckle, a coil-over shock (its spring in colour)
    for (const [y0, y1] of [[0.3, 0.19], [0.44, 0.34]]) for (const dz of [-0.13, 0.13]) add(tube([sx * 0.15, y0, W.fz + dz], [sx * 0.47, y1, W.fz], 0.013, M.dark));
    add(tube([sx * 0.13, 0.76, W.fz - 0.06], [sx * 0.4, 0.24, W.fz], 0.018, M.steel));
    add(tube([sx * 0.19, 0.64, W.fz - 0.045], [sx * 0.36, 0.32, W.fz - 0.01], 0.034, M.paint));
    add(tube([sx * 0.04, 0.45, W.fz - 0.1], [sx * 0.46, 0.27, W.fz - 0.1], 0.008, M.steel)); // the tie rod
    // the nerf bar, its heel guard and the peg
    add(curve([[sx * 0.17, 0.3, 0.32], [sx * 0.4, 0.29, 0.22], [sx * 0.44, 0.29, -0.2], [sx * 0.3, 0.3, -0.36], [sx * 0.17, 0.3, -0.3]], 0.016, M.alu));
    add(box([0.2, 0.012, 0.2], [sx * 0.3, 0.3, -0.24], M.dark));
    add(box([0.16, 0.02, 0.07], [sx * 0.3, 0.33, -0.02], M.steel));
    // the swingarm's beam to the axle
    add(tube([sx * 0.1, 0.36, -0.14], [sx * 0.17, W.rear, W.rz], 0.026, M.alu, 0.022));
  }
  // the solid rear axle: one shaft through both hubs, the sprocket and chain on the left, the disc on the right
  add(tube([-HX + 0.1, W.rear, W.rz], [HX - 0.1, W.rear, W.rz], 0.024, M.steel));
  add(tube([0.09, W.rear, W.rz], [0.1, W.rear, W.rz], 0.1, M.steel, 0.1, 22));
  add(tube([-0.1, W.rear, W.rz], [-0.105, W.rear, W.rz], 0.085, M.steel, 0.085, 18));
  add(box([0.012, 0.014, 0.52], [0.095, 0.4, -0.35], M.dark, [0.22, 0, 0]));
  add(box([0.012, 0.014, 0.52], [0.095, 0.27, -0.35], M.dark, [-0.06, 0, 0]));
  // the rear shock: its body, the spring in colour
  add(tube([0, 0.66, -0.2], [0, 0.32, -0.44], 0.02, M.steel));
  add(tube([0, 0.6, -0.24], [0, 0.4, -0.385], 0.042, M.paint));
  // the engine: crankcase, cylinder and head, the clutch cover (right); the header round to the silencer (right)
  add(box([0.26, 0.2, 0.34], [0, 0.36, 0.06], M.dark));
  add(tube([0, 0.44, 0.12], [0, 0.66, 0.18], 0.085, M.alu, 0.08, 14));
  add(box([0.19, 0.07, 0.19], [0, 0.69, 0.19], M.dark, [0.27, 0, 0]));
  add(tube([-0.13, 0.36, 0.02], [-0.16, 0.36, 0.02], 0.09, M.alu, 0.09, 16));
  add(curve([[0, 0.66, 0.29], [-0.06, 0.6, 0.4], [-0.2, 0.44, 0.34], [-0.24, 0.4, 0.05], [-0.25, 0.52, -0.3], [-0.26, 0.66, -0.52]], 0.022, M.pipe));
  add(tube([-0.26, 0.66, -0.52], [-0.27, 0.74, -0.98], 0.055, M.alu, 0.05, 16));
  add(tube([-0.27, 0.74, -0.98], [-0.272, 0.747, -1.02], 0.036, M.dark, 0.032, 12));
  add(box([0.3, 0.012, 0.6], [0, 0.235, 0.2], M.alu)); // the skid plate
  // the front bumper and the rear grab bar
  add(curve([[-0.15, 0.3, 0.72], [-0.17, 0.36, 0.99], [-0.14, 0.62, 1.0], [0.14, 0.62, 1.0], [0.17, 0.36, 0.99], [0.15, 0.3, 0.72]], 0.016, M.alu));
  add(curve([[-0.17, 0.72, -0.8], [-0.2, 0.76, -0.99], [0.2, 0.76, -0.99], [0.17, 0.72, -0.8]], 0.016, M.alu));

  // --- the plastics: the nose and its lights, the front fenders, the tank cover, the seat, the rear fenders -----------
  add(slab([[0.98, 0.6], [0.9, 0.74, 0.62, 0.88], [0.4, 0.92], [0.34, 0.7], [0.6, 0.6]], 0.34, 0.02, M.paint));
  for (const sx of [-1, 1]) {
    add(box([0.09, 0.05, 0.03], [sx * 0.1, 0.7, 0.975], M.lamp, [-0.25, 0, 0]));
    // a front fender: out from the nose over the wheel, down behind it
    add(slab([[1.0, 0.56], [0.86, 0.66, 0.66, 0.68], [0.42, 0.66], [0.3, 0.5], [0.34, 0.48], [0.46, 0.62], [0.66, 0.64], [0.96, 0.54]], 0.27, 0.012, M.paint, sx * 0.44));
    // a rear fender: over the wheel from the seat's side to past its back
    add(slab([[-0.2, 0.7], [-0.6, 0.66, -0.92, 0.6], [-0.98, 0.5], [-0.94, 0.5], [-0.6, 0.62], [-0.2, 0.64]], 0.3, 0.012, M.paint, sx * 0.42));
    const wd = sticker(B?.word, 0.3, 0.075);
    if (wd) wd.position.set(sx * 0.585, 0.62, -0.56), (wd.rotation.y = sx * (Math.PI / 2)), (wd.rotation.x = -sx * 0.1), add(wd);
  }
  const mk = sticker(B?.badge, 0.2, 0.2);
  if (mk) mk.position.set(0, 0.905, 0.63), (mk.rotation.x = -Math.PI / 2 + 0.2), add(mk); // (on the nose's top)
  add(slab([[0.42, 0.9], [0.3, 0.97, 0.1, 0.93], [0.04, 0.84], [0.1, 0.7], [0.4, 0.7]], 0.3, 0.02, M.paint)); // the tank cover
  add(slab([[0.1, 0.9], [-0.2, 0.86, -0.6, 0.85], [-0.84, 0.88], [-0.86, 0.8], [-0.2, 0.76], [0.08, 0.8]], 0.26, 0.03, M.seat));
  add(box([0.5, 0.02, 0.2], [0, 0.68, -0.86], M.paint, [0.12, 0, 0])); // the tail between the rear fenders

  // a rocket on the grab bar, its nozzle past the tail: nitro lights it (rocket.js); SEND along both its sides
  const RK = { y: 0.93, z: -1.1, len: 0.62, r: 0.085 };
  add(rocketOne({ ...RK, tint: colour }));
  for (const sx of [-1, 1]) {
    const wd = sticker(B?.word, 0.22, 0.055);
    if (wd) wd.position.set(sx * (RK.r + 0.004), RK.y, RK.z + RK.len * 0.47), (wd.rotation.y = sx * (Math.PI / 2)), add(wd);
  }

  // --- the bars: on their raked stem, turning with the steering (a race plate in front, SEND on the pad) --------------
  const s0 = new THREE.Vector3(0, 0.5, 0.5), s1 = new THREE.Vector3(0, 1.04, 0.3), axis = s1.clone().sub(s0).normalize();
  const mount = new THREE.Group(), front = new THREE.Group();
  mount.name = "frontMount";
  mount.position.copy(s0);
  mount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  front.name = "front";
  mount.add(front);
  root.add(mount);
  const inv = new THREE.Matrix4().compose(s0, mount.quaternion, new THREE.Vector3(1, 1, 1)).invert();
  const F = (m) => (m && (m.applyMatrix4(inv), front.add(m)), m);
  F(tube(s0.toArray(), s1.toArray(), 0.02, M.steel));
  F(box([0.12, 0.05, 0.08], [0, 1.05, 0.3], M.dark));
  F(curve([[-0.4, 1.13, 0.22], [-0.24, 1.14, 0.26], [-0.09, 1.07, 0.3], [0.09, 1.07, 0.3], [0.24, 1.14, 0.26], [0.4, 1.13, 0.22]], 0.014, M.alu));
  F(tube([-0.16, 1.125, 0.275], [0.16, 1.125, 0.275], 0.026, M.dark));
  const pad = sticker(B?.word, 0.2, 0.05);
  if (pad) pad.position.set(0, 1.125, 0.247), (pad.rotation.y = Math.PI), F(pad);
  for (const sx of [-1, 1]) {
    F(tube([sx * 0.3, 1.135, 0.24], [sx * 0.41, 1.13, 0.218], 0.019, M.rubber));
    F(tube([sx * 0.2, 1.13, 0.27], [sx * 0.33, 1.12, 0.33], 0.006, M.steel));
  }
  F(box([0.26, 0.22, 0.02], [0, 0.98, 0.42], M.white, [-0.32, 0, 0]));
  const pl = sticker(B ? M.white : null, 0.2, 0.2);
  if (pl) (pl.name = "plate"), pl.position.set(0, 0.984, 0.433), (pl.rotation.x = -0.32), F(pl);

  // neon at night (neon.js): tubes along its sills and ends, a pool of its colour on the ground
  underglow(root, { w: 0.62, l: 1.2, y: 0.22, z: 0.02, color: colour, r: 0.014, poolY: 0.03, poolW: 1.7, poolL: 2.5 });
  root.traverse((o) => o.isMesh && (o.receiveShadow = true));
  root.userData.seat = ATV_SEAT;
  return root;
}
