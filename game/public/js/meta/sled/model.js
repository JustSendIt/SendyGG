// The Send Snowmobile's model (UNIVERSE.md §4 "The mountains and the ski resort"): a mountain sled like the real ones,
// 3.4 m from the ski tips to the snow flap, along +z, sitting on the snow at y 0. Two steering skis on their spindles,
// A-arms and coil-over shocks; a hood in the Send colours over black side panels, twin headlights, a smoked
// windshield and wide mountain bars with hand guards; the seat on an aluminium tunnel over a long lugged track, running
// boards either side, a snow flap and grab bar at the back, a tail light, and two rocket boosters on the tunnel's
// sides (rocket.js: nitro lights them).
//
//   const root = sledModel(tint);   tint 0 lime, 1 magenta, 2 cyan, 3 gold
//   root.userData.bars               the handlebars (turn them with the steering: rotation.y)
//   root.userData.skis               the two skis' steering groups (rotation.y with the bars)
//   SLED_SEAT                        where the rider sits, over the snow
import * as THREE from "three";
import { PAL, neon, toy } from "../mats.js";
import { rocketPair } from "../rocket.js";
import { underglow } from "../neon.js";
import { brandMats, sticker } from "../brand.js";
import { mergeStatic } from "../bake.js";
import { paintable } from "../wrap.js";

export const SLED_SEAT = { y: 0.74, z: -0.38 };

// the decals: SEND along the hood's sides and on the snow flap, the Send mark on the hood's sides and its nose (brand.js;
// a browser only)
let word = null;
function wordMat() {
  if (typeof document === "undefined") return null;
  if (word) return word;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const g = c.getContext("2d");
  g.scale(2, 2); // (drawn as 512 × 128, two dots to each)
  g.font = "italic 900 92px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 12;
  g.strokeStyle = PAL.ink;
  g.strokeText("SEND", 256, 68);
  g.fillStyle = "#ffffff";
  g.fillText("SEND", 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  word = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return word;
}
const tube = (pts, r, m) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), Math.max(8, pts.length * 6), r, 8), m);
/** A side profile [z, y] extruded `w` across x (centred), its edges rounded by `bevel`. */
function slab(profile, w, bevel, m, segs = 10) {
  const s = new THREE.Shape();
  s.moveTo(...profile[0]);
  for (const p of profile.slice(1)) p.length === 4 ? s.quadraticCurveTo(...p) : s.lineTo(...p);
  const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: segs });
  geo.rotateY(-Math.PI / 2); // the shape's x (forward) along +z
  geo.translate(w / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  return mesh;
}

const TINTS = [PAL.acid, PAL.white, PAL.cyan, PAL.gold];
const made = new Map();
/** A Send Snowmobile in one of four colours (a clone of the one built for that colour). */
export function sledModel(tint = 0) {
  const k = ((tint % 4) + 4) % 4;
  if (!made.has(k)) made.set(k, mergeStatic(build(TINTS[k]))); // (its static parts merged per material: bake.js)
  const root = made.get(k).clone(true);
  root.userData.bars = root.getObjectByName("bars");
  root.userData.skis = [root.getObjectByName("ski-L"), root.getObjectByName("ski-R")];
  return root;
}

function build(colour) {
  const root = new THREE.Group();
  root.name = "sled";
  const paint = paintable(toy(colour, { rough: 0.25, rimStrength: 0.16 })); // (a Vehicle wrap covers it: wrap.js)
  const black = toy("#1b1c22", { rough: 0.5, rimStrength: 0.08 });
  const plastic = toy("#2a2c34", { rough: 0.7, rimStrength: 0.05 });
  const alu = toy("#b9c0cc", { rough: 0.3, metal: 0.85, rimStrength: 0.05 });
  const rubber = toy("#111114", { rough: 0.9, rimStrength: 0 });
  const seatM = toy("#17181d", { rough: 0.6, rimStrength: 0.1 });
  const spring = toy(PAL.gold, { rough: 0.35, metal: 0.6, rimStrength: 0.1 });

  // --- the track and the tunnel over it -------------------------------------------------------------------------------
  const TZ0 = -1.62, TZ1 = 0.22, TH = 0.36, TR = TH / 2, TW = 0.4;
  const track = slab([[TZ0 + TR, 0], [TZ1 - TR, 0], [TZ1, 0, TZ1, TR], [TZ1, TH, TZ1 - TR, TH], [TZ0 + TR, TH], [TZ0, TH, TZ0, TR], [TZ0, 0, TZ0 + TR, 0]], TW, 0, rubber, 8);
  root.add(track);
  // the lugs: ridges across the track's run under the sled and over its top (one instanced draw)
  const lugGeo = new THREE.BoxGeometry(TW * 0.96, 0.035, 0.035);
  const lugs = [];
  for (let z = TZ0 + TR; z <= TZ1 - TR; z += 0.085) lugs.push([z, -0.012], [z, TH + 0.012]);
  const lugMesh = new THREE.InstancedMesh(lugGeo, rubber, lugs.length);
  const mm = new THREE.Matrix4();
  lugs.forEach(([z, y], i) => lugMesh.setMatrixAt(i, mm.makeTranslation(0, y, z)));
  root.add(lugMesh);
  // the tunnel: a top plate and its sides, the running boards with their toe holds
  const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 1.95), alu);
  tunnel.position.set(0, 0.46, -0.72);
  root.add(tunnel);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.28, 1.95), alu);
    side.position.set(sx * 0.25, 0.32, -0.72);
    root.add(side);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.018, 1.0), alu);
    board.position.set(sx * 0.35, 0.22, -0.3);
    root.add(board);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.05, 1.0), black);
    lip.position.set(sx * 0.45, 0.24, -0.3);
    root.add(lip);
    const toe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.05), black);
    toe.position.set(sx * 0.34, 0.25, 0.16);
    root.add(toe);
  }
  // --- the seat, the snow flap, the grab bar, the tail light ------------------------------------------------------------
  const seat = slab([[-1.0, 0.47], [-1.0, 0.66], [-0.98, 0.72, -0.9, 0.73], [0.02, 0.74], [0.16, 0.73, 0.2, 0.62], [0.2, 0.47], [-1.0, 0.47]], 0.32, 0.05, seatM, 8);
  root.add(seat);
  for (const sx of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.02, 1.12), paint);
    pipe.position.set(sx * 0.215, 0.62, -0.42);
    root.add(pipe);
  }
  const flap = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.36), toy("#101014", { rough: 0.9, side: THREE.DoubleSide, rimStrength: 0 }));
  flap.position.set(0, 0.26, -1.72);
  flap.rotation.x = 0.12;
  root.add(flap);
  root.add(tube([[-0.24, 0.47, -1.6], [-0.24, 0.52, -1.75], [0, 0.55, -1.8], [0.24, 0.52, -1.75], [0.24, 0.47, -1.6]], 0.02, black));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.02), neon("#ff2a3a", 2.4));
  tail.position.set(0, 0.49, -1.68);
  root.add(tail);
  // --- the front: belly pan and side panels, the hood, headlights, windshield, bars ----------------------------------
  const belly = slab([[0.12, 0.16], [1.18, 0.2], [1.42, 0.3, 1.36, 0.42], [1.2, 0.46], [0.12, 0.48], [0.12, 0.16]], 0.84, 0.05, black, 8);
  root.add(belly);
  const hood = slab([[0.14, 0.44], [0.14, 0.86], [0.2, 0.9, 0.34, 0.87], [0.9, 0.7, 1.26, 0.55], [1.44, 0.47, 1.4, 0.4], [0.14, 0.44]], 0.7, 0.07, paint, 14);
  root.add(hood);
  for (const sx of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), neon("#eaf6ff", 3.2));
    lamp.scale.set(1.5, 0.7, 0.5);
    lamp.position.set(sx * 0.15, 0.5, 1.43);
    lamp.rotation.y = sx * 0.25;
    root.add(lamp);
  }
  const shield = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.24, 20, 1, true, -0.75, 1.5),
    toy("#20303c", { rough: 0.05, metal: 0.3, transparent: true, opacity: 0.5, side: THREE.DoubleSide, rimStrength: 0 }),
  );
  shield.position.set(0, 0.86, 0.02); // (its arc stands on the hood's top, just ahead of the bars)
  shield.rotation.x = -0.4;
  root.add(shield);
  const bars = new THREE.Group();
  bars.name = "bars";
  bars.position.set(0, 0.86, 0.24);
  bars.rotation.x = -0.5;
  root.add(bars);
  const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.3, 10), black);
  riser.position.y = 0.13;
  bars.add(riser);
  bars.add(tube([[-0.46, 0.27, -0.05], [-0.25, 0.29, 0], [0, 0.29, 0.01], [0.25, 0.29, 0], [0.46, 0.27, -0.05]], 0.016, alu));
  for (const sx of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.12, 10), rubber);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(sx * 0.4, 0.28, -0.04);
    bars.add(grip);
    const guard = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI, 0, Math.PI / 2), paint);
    guard.scale.set(1, 0.7, 0.55);
    guard.rotation.set(-Math.PI / 2, 0, sx * 0.25);
    guard.position.set(sx * 0.4, 0.3, 0.05);
    bars.add(guard);
  }
  // --- the skis on their spindles, A-arms and coil-over shocks (each turns with the bars) ------------------------------
  for (const sx of [-1, 1]) {
    const steerG = new THREE.Group();
    steerG.name = sx < 0 ? "ski-R" : "ski-L";
    steerG.position.set(sx * 0.53, 0, 1.0);
    root.add(steerG);
    const ski = slab([[-0.42, 0], [0.45, 0], [0.7, 0.02, 0.74, 0.2], [0.68, 0.2, 0.62, 0.06], [0.4, 0.035], [-0.42, 0.035], [-0.42, 0]], 0.14, 0.012, plastic, 10);
    steerG.add(ski);
    const keel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 0.8), alu);
    keel.position.set(0, -0.01, 0);
    steerG.add(keel);
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.28, 8), black);
    spindle.position.set(0, 0.18, 0);
    steerG.add(spindle);
    // the arms to the chassis and the shock, on the sled itself
    const top = [sx * 0.53, 0.3, 1.0], low = [sx * 0.53, 0.15, 1.0];
    root.add(tube([low, [sx * 0.3, 0.2, 1.08], [sx * 0.18, 0.24, 1.12]], 0.016, black));
    root.add(tube([low, [sx * 0.3, 0.2, 0.9], [sx * 0.18, 0.24, 0.84]], 0.016, black));
    root.add(tube([top, [sx * 0.32, 0.34, 1.0], [sx * 0.2, 0.38, 0.98]], 0.016, black));
    const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 10), spring);
    shock.position.set(sx * 0.42, 0.33, 0.96);
    shock.rotation.z = sx * 0.9;
    root.add(shock);
  }
  // --- rockets on the tunnel's sides, decals ----------------------------------------------------------------------------
  root.add(rocketPair({ x: 0.34, y: 0.6, z: -1.78, len: 0.85, r: 0.1, tint: colour }));
  const wm = wordMat();
  if (wm) {
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.14), wm);
      side.position.set(sx * 0.43, 0.62, 0.72);
      side.rotation.y = sx * (Math.PI / 2);
      side.rotation.z = sx * 0.2;
      root.add(side);
    }
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), wm);
    back.position.set(0, 0.3, -1.735);
    back.rotation.set(-0.12, Math.PI, 0);
    root.add(back);
  }
  const B = brandMats();
  for (const sx of [-1, 1]) {
    const mk = sticker(B?.badge, 0.26, 0.26);
    if (mk) mk.position.set(sx * 0.425, 0.67, 0.3), (mk.rotation.y = sx * (Math.PI / 2)), root.add(mk);
  }
  const nose = sticker(B?.badge, 0.24, 0.24);
  if (nose) nose.position.set(0, 0.705, 1.04), (nose.rotation.x = -(Math.PI / 2 - 0.39)), root.add(nose);
  // neon at night (neon.js): tubes along the running boards, a pool of its colour on the snow
  underglow(root, { w: 0.86, l: 1.6, y: 0.24, z: -0.25, color: colour, poolY: 0.04, poolW: 2.1, poolL: 3.0 });
  root.traverse((o) => o.isMesh && (o.receiveShadow = true));
  return root;
}
