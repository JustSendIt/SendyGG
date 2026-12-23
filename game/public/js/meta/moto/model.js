// The Send Motocross bike's model (UNIVERSE.md §4 "Motorbikes"): a 450 four-stroke motocrosser like the real ones,
// along +z, its tyres on the ground at y 0. A 21-inch front wheel and an 18-inch rear (knobbly tyres, spoked rims,
// wave rotors), 1.48 m apart; upside-down forks in triple clamps at a 27° head angle; an aluminium twin-spar frame and
// subframe; the engine (crankcase, cylinder and head, clutch and ignition covers), its header pipe round the front and
// the silencer up under the seat; radiators behind the shrouds; the long flat seat over the tank; a high front fender, a
// rear fender, a front number plate and side plates; the swingarm on its rear shock (a coloured spring and its
// reservoir); the chain from the countershaft sprocket to the rear one; footpegs, a brake pedal and a gear lever; fat
// bars with a crossbar pad, grips, levers and hand guards; a side stand that's down while it's parked; a rocket on the
// tail (rocket.js rocketOne: nitro lights it, burn(root, k, t)).
// Branded Send (brand.js): the mark on both shrouds, SEND on the rear fender's sides, the rocket's and the crossbar
// pad, race plates (the mark and its number) front and both sides.
//
//   const root = motoModel(tint, number);   tint 0 lime, 1 magenta, 2 cyan, 3 gold; number on its plates
//   root.userData.front                     the forks, front wheel, fender, plate and bars: turn it (rotation.y, steering)
//   root.userData.whip                      the rest (a tailwhip: rotation.y about the head tube)
//   root.userData.wheels / .radii           [front, rear] and their radii: spin them (rotation.x) with the speed
//   root.userData.stand                     the side stand (visible while it's parked)
//   MOTO_SEAT                               where the rider is (stood on the pegs, hips over the seat's front)
import * as THREE from "three";
import { PAL, toy } from "../mats.js";
import { brandMats, plateMat, sticker } from "../brand.js";
import { rocketOne } from "../rocket.js";
import { underglow } from "../neon.js";
import { mergeStatic } from "../bake.js";
import { paintable } from "../wrap.js";

export const MOTO_SEAT = { y: 1.08, z: -0.1 };
export const MOTO_WHEELS = { front: 0.35, rear: 0.335, base: 1.48 };
// (it faces +z, so +x is its left: the chain, the side stand; the exhaust and clutch on its right, -x)
const AX = Math.sin((27 * Math.PI) / 180), AY = Math.cos((27 * Math.PI) / 180); // the steering axis: up and back
const FA = [0, MOTO_WHEELS.front, MOTO_WHEELS.base / 2], RA = [0, MOTO_WHEELS.rear, -MOTO_WHEELS.base / 2]; // the axles
const along = (t, x = 0) => [x, FA[1] + AY * t, FA[2] - AX * t]; // up the forks from the front axle
const HEAD = { bottom: along(0.73), top: along(0.92) };
const PIVOT = [0, 0.48, -0.14]; // the swingarm's pivot
export const MOTO_TINTS = [PAL.acid, PAL.white, PAL.cyan, PAL.gold];

const V = (a) => new THREE.Vector3(...a);
const tube = (a, b, r, m, r2 = r, seg = 10) => {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, d.length(), seg), m);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  mesh.castShadow = true;
  return mesh;
};
const curve = (pts, r, m, rs = 8) => {
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), Math.max(10, pts.length * 8), r, rs), m);
  mesh.castShadow = true;
  return mesh;
};
const box = (size, at, m, rot = [0, 0, 0]) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
  mesh.position.set(...at);
  mesh.rotation.set(...rot);
  mesh.castShadow = true;
  return mesh;
};
/** A side profile [z, y] (points, or [cz, cy, z, y] quadratic curves) extruded `w` across x, centred on x, edges rounded. */
function slab(profile, w, bevel, m, x = 0) {
  const s = new THREE.Shape();
  s.moveTo(...profile[0]);
  for (const p of profile.slice(1)) p.length === 4 ? s.quadraticCurveTo(...p) : s.lineTo(...p);
  const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(w / 2 + x, 0, 0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  return mesh;
}
/** The part makers, for the other machines built the same way (atv/model.js). */
export const PARTS = { V, tube, curve, box, slab };
/** A fender: an arc of plate round a wheel (centre cz, cy), radii r0..r1, from angle a0 to a1 (0 ahead, π/2 up). */
function arcPlate(cz, cy, r0, r1, a0, a1, w, m) {
  const pts = [], n = 16;
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cz + Math.cos(a) * r1, cy + Math.sin(a) * r1]);
  }
  for (let i = n; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cz + Math.cos(a) * r0, cy + Math.sin(a) * r0]);
  }
  return slab(pts, w, 0.006, m);
}

/** A wheel at the origin (its axle along x): a knobbly tyre, the rim, 36 spokes, the hub and a wave rotor on `rotorX`. */
function wheel(r, tyreR, M, rotorX, rotorR) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(r - tyreR, tyreR, 12, 48), M.rubber);
  tyre.rotation.y = Math.PI / 2;
  tyre.scale.set(1, 1, 1.15); // (a tyre's section is taller than it is wide... its tread flatter)
  tyre.castShadow = true;
  g.add(tyre);
  // the knobs: blocks staggered across the tread
  const n = 56, knob = new THREE.BoxGeometry(tyreR * 0.75, 0.024, 0.034), knobs = new THREE.InstancedMesh(knob, M.rubber, n * 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n * 2; i++) {
    const a = ((i >> 1) / n) * Math.PI * 2 + (i & 1 ? Math.PI / n : 0), x = (i & 1 ? 1 : -1) * tyreR * 0.45;
    q.setFromEuler(e.set(a, 0, 0));
    m4.compose(new THREE.Vector3(x, Math.cos(a) * (r - 0.004), Math.sin(a) * (r - 0.004)), q, new THREE.Vector3(1, 1, 1));
    knobs.setMatrixAt(i, m4);
  }
  g.add(knobs);
  const rimR = r - tyreR * 2 + 0.006;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.014, 6, 44), M.rim);
  rim.rotation.y = Math.PI / 2;
  g.add(rim);
  const sp = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, side = i % 2 ? 0.045 : -0.045, b = a + (i % 2 ? 0.25 : -0.25);
    sp.push(side, Math.cos(b) * 0.045, Math.sin(b) * 0.045, 0, Math.cos(a) * (rimR - 0.01), Math.sin(a) * (rimR - 0.01));
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  g.add(new THREE.LineSegments(sg, M.spoke));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 14), M.alu);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  // the rotor: a wave disc (its rim drawn as a scalloped ring)
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(rotorR, rotorR, 0.005, 18), M.steel);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = rotorX;
  g.add(rotor);
  const carrier = new THREE.Mesh(new THREE.CylinderGeometry(rotorR * 0.45, rotorR * 0.45, 0.012, 10), M.dark);
  carrier.rotation.z = Math.PI / 2;
  carrier.position.x = rotorX + Math.sign(rotorX) * 0.004;
  g.add(carrier);
  return g;
}

const made = new Map();
/** A Send Motocross bike in one of four colours, its plates numbered `number` (a clone: they share geometry). */
export function motoModel(tint = 0, number = 1) {
  const k = ((tint % 4) + 4) % 4;
  if (!made.has(k)) made.set(k, mergeStatic(build(MOTO_TINTS[k]))); // (its static parts merged per material: bake.js)
  const root = made.get(k).clone(true);
  const ud = root.userData;
  ud.front = root.getObjectByName("front");
  ud.whip = root.getObjectByName("whip");
  ud.wheels = [root.getObjectByName("wheelF"), root.getObjectByName("wheelR")];
  ud.radii = [MOTO_WHEELS.front, MOTO_WHEELS.rear];
  ud.stand = root.getObjectByName("stand");
  const pm = plateMat(number, MOTO_TINTS[k]);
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
    mag: toy("#4a4d55", { rough: 0.45, metal: 0.6, rimStrength: 0.05 }),
    gold: toy("#d9a93a", { rough: 0.22, metal: 0.85, rimStrength: 0.05 }),
    pipe: toy("#b08a5a", { rough: 0.3, metal: 0.85, rimStrength: 0.05 }),
    seat: toy("#141519", { rough: 0.75, rimStrength: 0.06 }),
    spring: toy(colour, { rough: 0.3, metal: 0.5, rimStrength: 0.1 }),
    spoke: new THREE.LineBasicMaterial({ color: "#9aa0ad" }),
  };
  const root = new THREE.Group();
  root.name = "moto";
  const B = brandMats();
  const hb = V(HEAD.bottom), axis = V(HEAD.top).sub(hb).normalize();
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const toLocal = new THREE.Matrix4().compose(hb, tilt, new THREE.Vector3(1, 1, 1)).invert();
  // (each turning part sits in a group whose origin is on the steering axis and whose y is along it)
  const turning = (name) => {
    const outer = new THREE.Group();
    outer.name = `${name}Mount`;
    outer.position.copy(hb);
    outer.quaternion.copy(tilt);
    const g = new THREE.Group();
    g.name = name;
    outer.add(g);
    root.add(outer);
    return (mesh) => (mesh && (mesh.applyMatrix4(toLocal), g.add(mesh)), mesh);
  };

  // --- the bike behind the head tube: the whip group (a tailwhip turns it all round the steering axis) ---------------
  const W = turning("whip");
  W(tube(HEAD.bottom.map((v, i) => v + [0, -0.03, 0.015][i]), HEAD.top.map((v, i) => v + [0, 0.02, -0.01][i]), 0.035, M.alu)); // the head tube
  for (const sx of [-1, 1]) {
    // the twin spars round the tank to the pivot plates, the cradle under the engine, the subframe
    W(curve([[sx * 0.04, HEAD.top[1] - 0.04, HEAD.top[2] - 0.02], [sx * 0.12, 1.0, 0.16], [sx * 0.13, 0.86, -0.08], [sx * 0.12, 0.62, -0.15], [sx * 0.11, PIVOT[1] - 0.04, PIVOT[2] - 0.01]], 0.026, M.alu));
    W(curve([[sx * 0.03, HEAD.bottom[1] - 0.05, HEAD.bottom[2]], [sx * 0.05, 0.62, 0.36], [sx * 0.07, 0.3, 0.24], [sx * 0.08, 0.22, 0.02], [sx * 0.1, 0.32, -0.15]], 0.018, M.alu));
    W(curve([[sx * 0.12, 0.84, -0.12], [sx * 0.11, 0.93, -0.45], [sx * 0.08, 0.96, -0.72]], 0.014, M.alu));
    W(tube([sx * 0.11, 0.6, -0.17], [sx * 0.1, 0.92, -0.55], 0.012, M.alu));
    W(box([0.03, 0.16, 0.1], [sx * 0.115, PIVOT[1], PIVOT[2]], M.alu)); // the pivot plates
  }
  // the engine: crankcase, cylinder (leant forward) and head, its covers
  W(box([0.2, 0.24, 0.36], [0, 0.4, 0.06], M.mag));
  W(box([0.16, 0.24, 0.17], [0, 0.63, 0.14], M.mag, [0.26, 0, 0]));
  for (let i = 0; i < 4; i++) W(box([0.18, 0.012, 0.19], [0, 0.56 + i * 0.05, 0.12 + i * 0.013], M.mag, [0.26, 0, 0])); // fins
  W(box([0.17, 0.1, 0.18], [0, 0.8, 0.19], M.dark, [0.26, 0, 0])); // the head and its cover
  const clutch = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.035, 20), M.alu);
  clutch.rotation.z = Math.PI / 2;
  clutch.position.set(-0.115, 0.38, 0.04);
  W(clutch);
  const ign = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 18), M.dark);
  ign.rotation.z = Math.PI / 2;
  ign.position.set(0.112, 0.41, 0.12);
  W(ign);
  // the radiators either side of the cylinder, behind the shrouds
  for (const sx of [-1, 1]) W(box([0.05, 0.26, 0.2], [sx * 0.12, 0.83, 0.28], M.dark, [0, sx * 0.25, 0]));
  // the exhaust: the header round the front of the cylinder and down the right, up to the silencer under the seat
  W(curve([[-0.02, 0.82, 0.27], [-0.08, 0.74, 0.37], [-0.15, 0.56, 0.3], [-0.17, 0.5, 0.08], [-0.18, 0.6, -0.22], [-0.18, 0.72, -0.42]], 0.024, M.pipe));
  W(tube([-0.18, 0.72, -0.42], [-0.185, 0.84, -0.9], 0.055, M.alu, 0.05, 16));
  W(tube([-0.185, 0.84, -0.9], [-0.187, 0.855, -0.95], 0.04, M.dark, 0.035, 12));
  // the tank, the long flat seat over it, the rear fender, the side plates (white, a race plate on each)
  W(slab([[0.34, 1.08], [0.12, 1.12], [-0.02, 1.02], [0.02, 0.92], [0.3, 0.92]], 0.24, 0.02, M.paint));
  W(slab([[0.3, 1.12], [0.18, 1.13, 0.05, 1.08], [-0.82, 1.02], [-0.84, 0.96], [-0.3, 0.97], [0.05, 0.99], [0.26, 1.04]], 0.2, 0.02, M.seat));
  W(slab([[-0.5, 0.97], [-0.86, 0.99], [-1.12, 1.04], [-1.12, 1.01], [-0.86, 0.95], [-0.5, 0.92]], 0.2, 0.006, M.paint));
  for (const sx of [-1, 1]) {
    W(slab([[-0.2, 0.98], [-0.64, 0.96], [-0.68, 0.74], [-0.32, 0.64], [-0.17, 0.8]], 0.018, 0.006, M.white, sx * 0.135));
    const pl = sticker(B ? M.white : null, 0.27, 0.22);
    if (pl) (pl.name = "plate"), pl.position.set(sx * 0.158, 0.84, -0.42), (pl.rotation.y = sx * (Math.PI / 2)), W(pl);
    const wd = sticker(B?.word, 0.26, 0.065);
    if (wd) wd.position.set(sx * 0.105, 0.99, -0.98), (wd.rotation.y = sx * (Math.PI / 2)), (wd.rotation.x = 0), W(wd);
  }
  // a rocket on the tail, over the rear fender, its nozzle just past the fender's end: nitro lights it (rocket.js); SEND
  // along both its sides
  const RK = { y: 1.17, z: -1.18, len: 0.72, r: 0.09 };
  W(rocketOne({ ...RK, tint: colour }));
  for (const sx of [-1, 1]) {
    const wd = sticker(B?.word, 0.24, 0.06);
    if (wd) wd.position.set(sx * (RK.r + 0.004), RK.y, RK.z + RK.len * 0.47), (wd.rotation.y = sx * (Math.PI / 2)), W(wd);
  }
  // the shrouds over the radiators, flared out at the front, the Send mark on each
  for (const sx of [-1, 1]) {
    const sh = slab([[0.46, 1.04], [0.3, 1.13], [0.06, 1.06], [-0.02, 0.9], [0.1, 0.68], [0.36, 0.64], [0.48, 0.84]], 0.02, 0.008, M.paint, sx * 0.165);
    sh.rotation.y = sx * 0.1;
    W(sh);
    const mk = sticker(B?.badge, 0.24, 0.24);
    if (mk) mk.position.set(sx * 0.214, 0.87, 0.22), (mk.rotation.y = sx * (Math.PI / 2 + 0.1)), W(mk); // (on its flared face)
  }
  // the swingarm, the chain and sprockets, the rear wheel
  for (const sx of [-1, 1]) {
    W(box([0.035, 0.07, 0.62], [sx * 0.1, (PIVOT[1] + RA[1]) / 2, (PIVOT[2] + RA[2]) / 2], M.alu, [-Math.atan2(PIVOT[1] - RA[1], PIVOT[2] - RA[2]), 0, 0]));
  }
  W(box([0.2, 0.05, 0.06], [0, PIVOT[1] - 0.02, PIVOT[2] - 0.12], M.alu));
  const cs = [0.112, 0.41, -0.05], rs = [0.075, RA[1], RA[2]];
  const sprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.008, 24), M.gold);
  sprocket.rotation.z = Math.PI / 2;
  sprocket.position.set(...rs);
  W(sprocket);
  W(curve([[cs[0], cs[1] + 0.035, cs[2]], [rs[0], rs[1] + 0.105, rs[2]]], 0.007, M.dark, 5));
  W(curve([[cs[0], cs[1] - 0.035, cs[2]], [0.09, 0.3, -0.35], [rs[0], rs[1] - 0.105, rs[2]]], 0.007, M.dark, 5));
  const holdR = new THREE.Group(), wheelR = wheel(MOTO_WHEELS.rear, 0.058, M, -0.07, 0.11);
  wheelR.name = "wheelR";
  holdR.position.set(...RA);
  holdR.add(wheelR);
  W(holdR);
  // the rear shock: its body, the spring in colour, the reservoir
  W(tube([0, 0.88, -0.17], [0, 0.42, -0.3], 0.02, M.dark));
  W(tube([0, 0.83, -0.18], [0, 0.55, -0.26], 0.046, M.spring, 0.046, 14));
  W(tube([-0.06, 0.88, -0.2], [-0.06, 0.8, -0.24], 0.028, M.gold));
  // the pegs, the brake pedal (right) and gear lever (left)
  for (const sx of [-1, 1]) W(box([0.1, 0.022, 0.055], [sx * 0.2, 0.4, -0.06], M.steel));
  W(tube([-0.13, 0.36, -0.02], [-0.15, 0.4, 0.16], 0.01, M.steel));
  W(tube([0.13, 0.44, 0.02], [0.15, 0.46, 0.14], 0.01, M.steel));
  // the side stand (on the left, down while it's parked)
  const stand = tube([0.11, 0.33, -0.1], [0.3, 0.0, -0.16], 0.012, M.steel);
  stand.name = "stand";
  stand.visible = false;
  W(stand);

  // --- the front: forks, wheel, fender, plate and bars turn with the steering ----------------------------------------
  const F = turning("front");
  for (const sx of [-0.095, 0.095]) {
    F(tube(along(0.42, sx), along(0.97, sx), 0.033, M.dark, 0.033, 14)); // the outer tubes, up in the clamps
    F(tube(along(0.05, sx), along(0.45, sx), 0.024, M.gold, 0.024, 12)); // the stanchions (gold)
    F(box([0.05, 0.07, 0.06], along(0.02, sx), M.dark)); // the axle lugs
    const guard = F(tube(along(0.12, sx + Math.sign(sx) * 0.005), along(0.4, sx + Math.sign(sx) * 0.005), 0.03, M.paint, 0.034, 10)); // the fork guards
    guard.position.z += 0.018;
  }
  F(box([0.26, 0.04, 0.1], along(0.74), M.alu, [-Math.asin(AX), 0, 0])); // the lower clamp
  F(box([0.26, 0.035, 0.09], along(0.93), M.alu, [-Math.asin(AX), 0, 0])); // the top clamp
  F(arcPlate(FA[2], FA[1], 0.44, 0.465, 0.15, 1.95, 0.15, M.paint)); // the front fender
  // the front number plate, angled with the forks, its race plate on it
  const fpAt = along(0.75, 0).map((v, i) => v + [0, -0.02, 0.1][i]);
  F(box([0.27, 0.25, 0.015], fpAt, M.white, [-Math.asin(AX), 0, 0]));
  const fpl = sticker(B ? M.white : null, 0.23, 0.2);
  if (fpl) (fpl.name = "plate"), fpl.position.set(fpAt[0], fpAt[1] + AX * 0.012, fpAt[2] + AY * 0.012), (fpl.rotation.x = -Math.asin(AX)), F(fpl);
  const holdF = new THREE.Group(), wheelF = wheel(MOTO_WHEELS.front, 0.046, M, 0.065, 0.135);
  wheelF.name = "wheelF";
  holdF.position.set(...FA);
  holdF.add(wheelF);
  F(holdF);
  // the bars: risers, a fat bar, the crossbar pad (SEND on it), grips, levers and hand guards
  const top = along(0.95), barY = top[1] + 0.08, barZ = top[2] - 0.02;
  for (const sx of [-0.04, 0.04]) F(tube([sx, top[1], top[2]], [sx, barY, barZ], 0.014, M.alu));
  F(curve([[-0.41, barY + 0.06, barZ - 0.05], [-0.22, barY + 0.02, barZ - 0.01], [0, barY, barZ], [0.22, barY + 0.02, barZ - 0.01], [0.41, barY + 0.06, barZ - 0.05]], 0.0145, M.alu));
  F(box([0.2, 0.05, 0.05], [0, barY + 0.035, barZ], M.paint));
  const pad = sticker(B?.word, 0.17, 0.042);
  if (pad) (pad.position.set(0, barY + 0.035, barZ + 0.026)), F(pad);
  for (const sx of [-1, 1]) {
    F(tube([sx * 0.31, barY + 0.045, barZ - 0.035], [sx * 0.42, barY + 0.062, barZ - 0.052], 0.019, M.rubber));
    F(tube([sx * 0.2, barY + 0.03, barZ + 0.0], [sx * 0.33, barY + 0.02, barZ + 0.08], 0.006, M.steel));
    F(curve([[sx * 0.24, barY + 0.03, barZ + 0.02], [sx * 0.38, barY + 0.09, barZ + 0.1], [sx * 0.45, barY + 0.06, barZ - 0.03]], 0.014, M.paint));
  }
  // neon at night (neon.js): a tube either side under the engine, a pool of its colour on the ground
  underglow(root, { w: 0.22, l: 0.7, y: 0.3, z: 0, color: colour, ends: false, r: 0.014, poolY: 0.03, poolW: 1.0, poolL: 2.4 });
  root.traverse((o) => o.isMesh && (o.receiveShadow = true));
  root.userData.seat = MOTO_SEAT;
  return root;
}
