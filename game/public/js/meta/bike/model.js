// The Send Mountain Bike's model (UNIVERSE.md §4 "Sendy's Shredlands"): a full-suspension trail bike like the real
// ones, along +z, its tyres on the ground at y 0. 29-inch wheels (knobbly tyres, rims, spokes, disc rotors) 1.22 m
// apart; a frame of shaped tubes in the Send colours (a slack head tube, a top tube, a down tube, a seat tube, chain and
// seat stays round a rear shock), a suspension fork with gold stanchions, a dropper seat post and saddle, wide bars with
// grips and brake levers on a short stem, cranks and flat pedals, a chainring and the chain. Branded Send (brand.js):
// the Send mark as its head badge, SEND down both sides of the down tube and of the small rocket behind the saddle
// (rocket.js rocketOne: nitro lights it, burn(root, k, t)).
//
//   const root = bikeModel(tint);    tint 0 lime, 1 magenta, 2 cyan, 3 gold
//   root.userData.front              the fork, front wheel and bars: turn it about the head tube (rotation.y, steering)
//   root.userData.bars               the bars alone (a barspin: rotation.y about the stem)
//   root.userData.whip               the frame and rear wheel (a tailwhip: rotation.y about the head tube)
//   root.userData.wheels             [front, rear]: spin them (rotation.x) with the speed
//   root.userData.cranks             the cranks and pedals (rotation.x as you pedal)
//   BIKE_SEAT                        where the rider stands (the pedals), over the ground
import * as THREE from "three";
import { PAL, toy } from "../mats.js";
import { paintable } from "../wrap.js";
import { brandMats, sticker } from "../brand.js";
import { rocketOne } from "../rocket.js";
import { underglow } from "../neon.js";
import { mergeStatic } from "../bake.js";

export const BIKE_SEAT = { y: 0.92, z: -0.06 }; // (standing on the pedals, hips over the bottom bracket)
export const WHEEL = { r: 0.37, tyre: 0.055, base: 1.22 };
const HEAD = { top: [0, 1.0, 0.43], bottom: [0, 0.8, 0.5] }; // the head tube (64° slack)
const BB = [0, 0.33, -0.04]; // the bottom bracket

const tube = (a, b, r, m, r2 = r) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), 10);
  const mesh = new THREE.Mesh(g, m);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  mesh.castShadow = true;
  return mesh;
};
const curve = (pts, r, m) => {
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), Math.max(8, pts.length * 6), r, 8), m);
  mesh.castShadow = true;
  return mesh;
};

/** A wheel at the origin (its axle along x): a knobbly tyre, the rim, 28 spokes, the hub and a disc rotor. */
function wheel(M) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL.r - WHEEL.tyre / 2, WHEEL.tyre, 10, 48), M.rubber);
  tyre.rotation.y = Math.PI / 2;
  tyre.castShadow = true;
  g.add(tyre);
  // the knobs: little blocks round the tread
  const knob = new THREE.BoxGeometry(0.075, 0.02, 0.028), knobs = new THREE.InstancedMesh(knob, M.rubber, 40);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    q.setFromEuler(e.set(a, 0, 0));
    m4.compose(new THREE.Vector3(0, Math.cos(a) * WHEEL.r, Math.sin(a) * WHEEL.r), q, new THREE.Vector3(1, 1, 1));
    knobs.setMatrixAt(i, m4);
  }
  g.add(knobs);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL.r - WHEEL.tyre - 0.012, 0.016, 6, 40), M.rim);
  rim.rotation.y = Math.PI / 2;
  g.add(rim);
  // the spokes: laced from each flange of the hub to the rim
  const sp = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, side = i % 2 ? 0.03 : -0.03, b = a + (i % 2 ? 0.3 : -0.3);
    const R = WHEEL.r - WHEEL.tyre - 0.02;
    sp.push(side, Math.cos(b) * 0.03, Math.sin(b) * 0.03, 0, Math.cos(a) * R, Math.sin(a) * R);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  g.add(new THREE.LineSegments(sg, M.spoke));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 12), M.metal);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 24), M.metal);
  rotor.rotation.z = Math.PI / 2;
  rotor.position.x = 0.05; // (on the left, +x: it faces +z)
  g.add(rotor);
  return g;
}

const TINTS = [PAL.acid, PAL.white, PAL.cyan, PAL.gold];
const made = new Map();
/** A Send Mountain Bike in one of four colours (a clone of the one built for it: they share geometry). */
export function bikeModel(tint = 0) {
  const k = ((tint % 4) + 4) % 4;
  if (!made.has(k)) made.set(k, mergeStatic(build(TINTS[k]))); // (its static parts merged per material: bake.js)
  const root = made.get(k).clone(true);
  const ud = root.userData;
  ud.front = root.getObjectByName("front");
  ud.bars = root.getObjectByName("bars");
  ud.whip = root.getObjectByName("whip");
  ud.wheels = [root.getObjectByName("wheelF"), root.getObjectByName("wheelR")];
  ud.cranks = root.getObjectByName("cranks");
  return root;
}

function build(colour) {
  const M = {
    paint: paintable(toy(colour, { rough: 0.35, rimStrength: 0.14 })), // (a Vehicle wrap covers it: wrap.js)
    dark: toy("#1c1d24", { rough: 0.5, rimStrength: 0.08 }),
    rubber: toy("#121216", { rough: 0.95, rimStrength: 0 }),
    rim: toy("#24252c", { rough: 0.35, metal: 0.6, rimStrength: 0.04 }),
    metal: toy("#c4c9d4", { rough: 0.25, metal: 0.9, rimStrength: 0.04 }),
    gold: toy("#d9a93a", { rough: 0.2, metal: 0.85, rimStrength: 0.05 }),
    saddle: toy("#17181d", { rough: 0.7, rimStrength: 0.05 }),
    spoke: new THREE.LineBasicMaterial({ color: "#9aa0ad" }),
  };
  const root = new THREE.Group();
  root.name = "bike";
  // the head tube's axis: the steering turns the front about it, a tailwhip the frame
  const hb = new THREE.Vector3(...HEAD.bottom), ht = new THREE.Vector3(...HEAD.top), axis = ht.clone().sub(hb).normalize();
  const pivot = hb.clone();
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  // (each turning part sits in a group whose origin is on the head tube's axis and whose y is along it)
  const turning = (name) => {
    const outer = new THREE.Group();
    outer.name = `${name}Mount`;
    outer.position.copy(pivot);
    outer.quaternion.copy(tilt);
    const g = new THREE.Group();
    g.name = name;
    outer.add(g);
    root.add(outer);
    return g;
  };
  const local = (g, mesh) => {
    // place a mesh given in the bike's frame into a turning group
    const inv = new THREE.Matrix4().compose(pivot, tilt, new THREE.Vector3(1, 1, 1)).invert();
    mesh.applyMatrix4(inv);
    g.add(mesh);
    return mesh;
  };

  // --- the frame and the rear: in the whip group (a tailwhip turns all of it round the head tube) --------------------
  const whip = turning("whip");
  const rearAxle = [0, WHEEL.r, -WHEEL.base / 2];
  const seatTop = [0, 0.86, -0.2], stMid = [0, 0.6, -0.12];
  local(whip, tube(HEAD.bottom, HEAD.top, 0.032, M.paint));
  local(whip, curve([HEAD.top.map((v, i) => v + [0, -0.03, -0.02][i]), [0, 0.92, 0.12], [0, 0.84, -0.16]], 0.024, M.paint)); // top tube
  local(whip, curve([HEAD.bottom, [0, 0.62, 0.25], BB.map((v, i) => v + [0, 0.03, 0.03][i])], 0.034, M.paint)); // down tube
  local(whip, tube(BB, seatTop, 0.027, M.paint)); // seat tube
  for (const sx of [-0.06, 0.06]) {
    local(whip, tube([sx * 0.6, BB[1], BB[2]], [sx, rearAxle[1], rearAxle[2]], 0.016, M.paint)); // chain stays
    local(whip, tube([sx * 0.5, stMid[1] + 0.05, stMid[2] - 0.02], [sx, rearAxle[1], rearAxle[2]], 0.014, M.paint)); // seat stays
  }
  // the rear shock: from the top tube to the seat stays' bridge (its body and its spring)
  local(whip, tube([0, 0.83, -0.02], [0, 0.6, -0.19], 0.022, M.dark));
  local(whip, tube([0, 0.78, -0.06], [0, 0.66, -0.15], 0.03, M.gold));
  // the Send mark on the head tube's front (a head badge), SEND down both sides of the down tube
  const B = brandMats();
  const badge = sticker(B?.mark, 0.075, 0.075);
  if (badge) {
    const a = Math.atan2(HEAD.top[2] - HEAD.bottom[2], HEAD.top[1] - HEAD.bottom[1]); // (the head tube's lean back)
    badge.position.set(0, (HEAD.top[1] + HEAD.bottom[1]) / 2 + Math.sin(-a) * 0.035, (HEAD.top[2] + HEAD.bottom[2]) / 2 + Math.cos(a) * 0.035);
    badge.rotation.x = a;
    local(whip, badge);
  }
  const t = new THREE.Vector3(0, HEAD.bottom[1] - BB[1], HEAD.bottom[2] - BB[2]).normalize(); // (up the down tube)
  for (const sx of [-1, 1]) {
    const w = sticker(B?.word, 0.26, 0.055);
    if (!w) continue;
    const Z = new THREE.Vector3(sx, 0, 0), X = sx > 0 ? t.clone().negate() : t.clone(), Y = Z.clone().cross(X);
    w.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    w.position.set(sx * 0.037, 0.6, 0.235);
    local(whip, w);
  }
  // the dropper post and saddle
  local(whip, tube(seatTop, [0, 0.98, -0.24], 0.016, M.dark));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.27), M.saddle);
  saddle.position.set(0, 1.0, -0.25);
  saddle.castShadow = true;
  local(whip, saddle);
  // a small rocket behind the saddle, off the seat post, its nozzle over the back tyre: nitro lights it (rocket.js);
  // SEND along both its sides
  const RK = { y: 0.94, z: -0.66, len: 0.36, r: 0.055 };
  local(whip, rocketOne({ ...RK, tint: colour }));
  for (const sx of [-1, 1]) {
    const wd = sticker(B?.word, 0.17, 0.042);
    if (wd) wd.position.set(sx * (RK.r + 0.004), RK.y, RK.z + RK.len * 0.45), (wd.rotation.y = sx * (Math.PI / 2)), local(whip, wd);
  }
  // the drivetrain: the chainring, the chain, the cassette and derailleur
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 6, 28), M.metal);
  ring.rotation.y = Math.PI / 2;
  ring.position.set(-0.06, BB[1], BB[2]); // (the drive side: its right, -x)
  local(whip, ring);
  local(whip, curve([[-0.06, BB[1] + 0.085, BB[2]], [-0.065, rearAxle[1] + 0.06, rearAxle[2] + 0.02]], 0.005, M.dark));
  local(whip, curve([[-0.06, BB[1] - 0.085, BB[2]], [-0.065, rearAxle[1] - 0.09, rearAxle[2] + 0.04]], 0.005, M.dark));
  const cassette = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 18), M.metal);
  cassette.rotation.z = Math.PI / 2;
  cassette.position.set(-0.05, rearAxle[1], rearAxle[2]);
  local(whip, cassette);
  // the cranks and flat pedals (they turn as you pedal)
  const crankHold = new THREE.Group(), cranks = new THREE.Group();
  cranks.name = "cranks";
  crankHold.position.set(...BB);
  crankHold.add(cranks);
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.035), M.dark);
    arm.position.set(sx * 0.09, sx * 0.085, 0);
    cranks.add(arm);
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.1), M.dark);
    pedal.position.set(sx * 0.15, sx * 0.17, 0);
    cranks.add(pedal);
  }
  local(whip, crankHold);
  // (each wheel and the cranks turn inside a holder: the holder takes the head tube's tilt, they keep their own spin)
  const holdR = new THREE.Group(), wheelR = wheel(M);
  wheelR.name = "wheelR";
  holdR.position.set(...rearAxle);
  holdR.add(wheelR);
  local(whip, holdR);

  // --- the front: the fork, the front wheel and the bars turn with the steering ---------------------------------------
  const front = turning("front");
  const frontAxle = [0, WHEEL.r, WHEEL.base / 2];
  for (const sx of [-0.055, 0.055]) {
    local(front, tube([sx, HEAD.bottom[1] - 0.02, HEAD.bottom[2] + 0.01], [sx, 0.56, 0.56], 0.018, M.gold)); // stanchions
    local(front, tube([sx, 0.58, 0.555], [sx, frontAxle[1], frontAxle[2]], 0.024, M.dark)); // lowers
  }
  local(front, tube([-0.06, HEAD.bottom[1] - 0.02, HEAD.bottom[2]], [0.06, HEAD.bottom[1] - 0.02, HEAD.bottom[2]], 0.025, M.dark)); // crown
  const holdF = new THREE.Group(), wheelF = wheel(M);
  wheelF.name = "wheelF";
  holdF.position.set(...frontAxle);
  holdF.add(wheelF);
  local(front, holdF);
  // the bars: a short stem, wide riser bars, grips and levers (they turn on their own in a barspin)
  const bars = new THREE.Group();
  bars.name = "bars";
  bars.position.set(0, HEAD.top[1] + 0.03, HEAD.top[2] + 0.02);
  bars.add(tube([0, 0, 0], [0, 0.02, 0.05], 0.018, M.dark));
  bars.add(curve([[-0.39, 0.05, 0.04], [-0.2, 0.04, 0.05], [0, 0.025, 0.055], [0.2, 0.04, 0.05], [0.39, 0.05, 0.04]], 0.013, M.dark));
  for (const sx of [-1, 1]) {
    const grip = tube([sx * 0.3, 0.048, 0.043], [sx * 0.39, 0.05, 0.04], 0.017, M.rubber);
    bars.add(grip);
    bars.add(tube([sx * 0.22, 0.045, 0.05], [sx * 0.29, 0.03, 0.11], 0.006, M.metal)); // levers
  }
  local(front, bars);
  // neon at night (neon.js): a tube either side of the frame's bottom, a pool of its colour on the ground
  underglow(root, { w: 0.12, l: 0.62, y: 0.34, z: -0.02, color: colour, ends: false, r: 0.012, poolY: 0.03, poolW: 0.9, poolL: 2.0 });
  root.userData.seat = BIKE_SEAT;
  return root;
}
