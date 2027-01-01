// The Send Jet Ski's model (UNIVERSE.md §4 "The sea"): a sit-down three-seater like the real ones, 3.4 m long and
// 1.22 m wide along +z. Its waterline is at y 0. The hull is lofted from cross-sections: a deep-V bottom with chines,
// sides flaring out to a rub rail, and a bow that rises to a rounded nose. The deck is in the Send colours: footwells
// either side of a padded seat, a domed hood with the steering console, handlebars and mirrors, and a swim platform
// over the jet nozzle and its reverse bucket. The Send mark is on both sides of the hood and SEND is across it.
//
//   const root = jetskiModel(tint);   tint 0 Send green, 1 white, 2 lime, 3 deep green (green and white: the owner, 2026-12-08)
//   root.userData.bars                the handlebars (turn them with the steering: rotation.y)
//   burn(root, k, t)                  lights the rocket boosters either side of the stern (rocket.js)
//   JET_SEAT                          where the rider sits, over the waterline (physics.js keeps the same numbers)
import * as THREE from "three";
import { PAL, neon, toy } from "../mats.js";
import { rocketPair } from "../rocket.js";
import { underglow } from "../neon.js";
import { mergeStatic } from "../bake.js";
import { paintable } from "../wrap.js";
import { smooth, lerp as mix } from "../../helpers.js";

export const JET_SEAT = { y: 0.62, z: -0.32 }; // the rider's hips on the seat
export const JET_SIZE = { len: 3.4, width: 1.22 };
const L = JET_SIZE.len, Z0 = -L / 2;

// --- the hull's lines, s from 0 (the transom) to 1 (the bow) ------------------------------------------------------------
const halfW = (s) => (s < 0.45 ? 0.575 + 0.035 * (s / 0.45) : 0.61 * Math.sqrt(Math.max(0, 1 - ((s - 0.45) / 0.55) ** 2)));
const keelY = (s) => -0.26 + (s > 0.58 ? 0.46 * ((s - 0.58) / 0.42) ** 1.8 : 0);
const sheerY = (s) => 0.3 + 0.14 * s * s;
const zAt = (s) => Z0 + L * s;

/** The hull below the rub rail: [x, y] half-sections from the keel up to the rail (x ≥ 0). */
function hullSection(s) {
  const hw = Math.max(0.004, halfW(s)), ky = keelY(s), gy = sheerY(s);
  const cw = hw * 0.8, dead = Math.tan((22 + 18 * smooth(0.6, 1, s)) * (Math.PI / 180)); // the V sharpens towards the bow
  const cy = Math.min(gy - 0.05, ky + cw * dead);
  return [
    [0, ky],
    [cw * 0.35, ky + cw * 0.35 * dead * 0.92],
    [cw * 0.7, ky + cw * 0.7 * dead * 0.97],
    [cw, cy],
    [cw + 0.025 * (hw / 0.6), cy + 0.008], // the chine's flat
    [mix(cw, hw, 0.55), mix(cy, gy, 0.35)],
    [mix(cw, hw, 0.88), mix(cy, gy, 0.72)],
    [hw, gy],
  ];
}
/** The deck over it, from the rub rail in: a swim platform at the stern, footwells and the seat's base, the hood. */
function deckSection(s) {
  const hw = Math.max(0.004, halfW(s)), gy = sheerY(s);
  const plat = [[hw, gy], [hw - 0.03, gy + 0.02], [hw - 0.06, 0.15], [hw * 0.6, 0.14], [hw * 0.3, 0.14], [0, 0.14]];
  const well = [[hw, gy], [hw - 0.03, gy + 0.03], [hw - 0.07, 0.23], [0.3, 0.22], [0.25, 0.34], [0, 0.36]];
  const t = Math.max(0, s - 0.6) / 0.4, dome = 0.24 * (1 - t * t) + 0.03;
  const hood = [[hw, gy], [hw * 0.93, gy + dome * 0.35], [hw * 0.78, gy + dome * 0.7], [hw * 0.55, gy + dome * 0.92], [hw * 0.28, gy + dome * 0.99], [0, gy + dome]];
  const a = smooth(0.1, 0.17, s), b = smooth(0.57, 0.66, s);
  return plat.map((p, i) => {
    const x = mix(mix(p[0], well[i][0], a), hood[i][0], b), y = mix(mix(p[1], well[i][1], a), hood[i][1], b);
    return [x, y];
  });
}

/** The deck's height at (x, s) (x ≥ 0): its section read across. */
function deckY(x, s) {
  const p = deckSection(s);
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1], [x1, y1] = p[i];
    if (x <= x0 && x >= x1) return mix(y0, y1, x0 === x1 ? 0 : (x0 - x) / (x0 - x1));
  }
  return p[p.length - 1][1];
}
// --- the front hood: the storage lid over the bow, s from HOOD.s0 (its back, just ahead of the bars) to HOOD.s1 (it
// melts into the deck by the bow); its top HOOD.h over the deck at the back, its edges HOOD.in of the deck's half width
const HOOD = { s0: 0.66, s1: 0.97, h: 0.22, in: 0.8 };
const hoodH = (s) => HOOD.h * Math.max(0, 1 - ((s - HOOD.s0) / (HOOD.s1 - HOOD.s0)) ** 2);
/** The hood's half-section at s: from its crown (x 0) out to its edge on the deck. */
function hoodSection(s) {
  const w = Math.max(0.004, halfW(s) * HOOD.in), h = hoodH(s), out = [];
  for (let k = 0; k <= 8; k++) {
    const a = (Math.PI / 2) * (1 - k / 8), x = w * Math.cos(a);
    out.push([x, deckY(x, s) - 0.006 + h * Math.sin(a) ** 0.75]);
  }
  return out;
}
/** The hood's top (its crown) at s. */
const hoodTop = (s) => hoodSection(s)[0][1];

/** A lofted, mirrored surface from half-sections (outer edge last), closed at the bow and (optionally) the transom. */
function loft(sectionAt, n, { cap = false, flip = false, from = 0, to = 1 } = {}) {
  const rows = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    rows.push({ z: zAt(s), pts: sectionAt(s) });
  }
  const m = rows[0].pts.length;
  const pos = [], idx = [];
  // each row: the mirrored side (outer → keel) then this side (keel → outer): 2m - 1 points, the keel shared
  for (const r of rows) {
    for (let j = m - 1; j >= 1; j--) pos.push(-r.pts[j][0], r.pts[j][1], r.z);
    for (let j = 0; j < m; j++) pos.push(r.pts[j][0], r.pts[j][1], r.z);
  }
  const w = 2 * m - 1;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < w - 1; j++) {
      const a = i * w + j, b = a + 1, c = a + w, d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  if (cap) {
    // the transom: a fan from its middle
    const mid = pos.length / 3;
    const r0 = rows[0];
    const cy = r0.pts.reduce((sum, p) => sum + p[1], 0) / m;
    pos.push(0, cy, r0.z);
    for (let j = 0; j < w - 1; j++) flip ? idx.push(mid, j, j + 1) : idx.push(mid, j + 1, j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// the decals: the Send mark and SEND (a browser only: the tests draw no pictures)
let decalMats = null;
function decals() {
  if (typeof document === "undefined") return null;
  if (decalMats) return decalMats;
  const tex = new THREE.TextureLoader().load("img/logo-mark-sm.png");
  tex.colorSpace = THREE.SRGBColorSpace;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d");
  g.font = "italic 900 92px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = 12;
  g.strokeStyle = PAL.ink;
  g.strokeText("SEND", 256, 68);
  g.fillStyle = "#ffffff";
  g.fillText("SEND", 256, 68);
  const word = new THREE.CanvasTexture(c);
  word.colorSpace = THREE.SRGBColorSpace;
  const opts = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, forceSinglePass: true }; // (flat, as in brand.js)
  decalMats = { logo: new THREE.MeshBasicMaterial({ map: tex, ...opts }), word: new THREE.MeshBasicMaterial({ map: word, ...opts }) };
  return decalMats;
}

function tube(points, r, mat, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 6), r, 8, closed), mat);
}

const TINTS = [PAL.acid, PAL.white, PAL.lime, "#2fd36b"];
const made = new Map();
/** A Send Jet Ski in one of four colours (a clone of the one built for that colour: they share geometry). */
export function jetskiModel(tint = 0) {
  const k = ((tint % 4) + 4) % 4;
  if (!made.has(k)) made.set(k, mergeStatic(build(TINTS[k]))); // (its static parts merged per material: bake.js)
  const root = made.get(k).clone(true);
  root.userData.bars = root.getObjectByName("bars");
  return root;
}

function build(colour) {
  const root = new THREE.Group();
  root.name = "jetski";
  const gel = toy(PAL.white, { rough: 0.22, rimStrength: 0.12 }); // the hull's white gelcoat
  const paint = paintable(toy(colour, { rough: 0.5, rimStrength: 0.16 })); // the deck (a Vehicle wrap covers it: wrap.js) (a satin gloss: a mirror shine read as clear plastic)
  const dark = toy("#22232b", { rough: 0.55, rimStrength: 0.08 }); // trim, the rub rail
  const mat = toy("#2c2e36", { rough: 0.95, rimStrength: 0 }); // the footwells' and platform's grip mats
  const seatM = toy("#17181d", { rough: 0.6, rimStrength: 0.1 });
  const steel = toy("#b9bfcc", { rough: 0.3, metal: 0.85, rimStrength: 0.05 });
  const rubber = toy("#0d0d10", { rough: 0.85, rimStrength: 0 });

  // the hull and the deck
  const hull = new THREE.Mesh(loft(hullSection, 34, { cap: true }), gel);
  hull.castShadow = true;
  root.add(hull);
  const deck = new THREE.Mesh(loft(deckSection, 34, { flip: true }), paint);
  deck.castShadow = true;
  root.add(deck);
  // the transom over the platform, closing the deck's back edge
  const tr = new THREE.Mesh(new THREE.BoxGeometry(2 * halfW(0) - 0.02, sheerY(0) - 0.1, 0.03), paint);
  tr.position.set(0, (sheerY(0) + 0.1) / 2, Z0 + 0.01);
  root.add(tr);
  // the rub rail round the gunwale, and a colour stripe along each side under it
  const rail = [];
  for (let i = 0; i <= 24; i++) {
    const s = i / 24;
    rail.push([halfW(s) + 0.012, sheerY(s), zAt(s)]);
  }
  for (const sx of [-1, 1]) {
    root.add(tube(rail.map(([x, y, z]) => [sx * x, y, z]), 0.032, dark));
    const stripe = [];
    for (let i = 1; i <= 16; i++) {
      const s = 0.06 + (i / 16) * 0.74, sec = hullSection(s), p = sec[6];
      stripe.push([sx * (p[0] + 0.006), p[1] - 0.01, zAt(s)]);
    }
    root.add(tube(stripe, 0.022, paint));
  }
  // the seat: a padded saddle, a step up for the passengers behind, colour piping, a grab strap
  const prof = new THREE.Shape();
  prof.moveTo(-1.2, 0.34);
  prof.lineTo(-1.2, 0.58);
  prof.quadraticCurveTo(-1.19, 0.64, -1.1, 0.645);
  prof.lineTo(-0.62, 0.64);
  prof.quadraticCurveTo(-0.5, 0.635, -0.44, 0.6);
  prof.quadraticCurveTo(-0.3, 0.57, -0.1, 0.585);
  prof.quadraticCurveTo(0.22, 0.6, 0.3, 0.52);
  prof.quadraticCurveTo(0.34, 0.45, 0.33, 0.34);
  prof.lineTo(-1.2, 0.34);
  const SW = 0.36;
  const seatG = new THREE.ExtrudeGeometry(prof, { depth: SW, bevelEnabled: true, bevelThickness: 0.055, bevelSize: 0.05, bevelSegments: 4, curveSegments: 12 });
  seatG.rotateY(-Math.PI / 2);
  seatG.translate(SW / 2, 0, 0);
  const seat = new THREE.Mesh(seatG, seatM);
  seat.castShadow = true;
  root.add(seat);
  for (const sx of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 1.36), paint);
    pipe.position.set(sx * (SW / 2 + 0.058), 0.44, -0.44);
    root.add(pipe);
  }
  root.add(tube([[-0.2, 0.6, -0.74], [0, 0.66, -0.76], [0.2, 0.6, -0.74]], 0.018, rubber));
  // the footwells' grip mats and the swim platform's
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.012, 1.3), mat);
    m.position.set(sx * 0.43, 0.228, -0.45);
    root.add(m);
  }
  const pm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.012, 0.34), mat);
  pm.position.set(0, 0.147, Z0 + 0.2);
  root.add(pm);
  // the stern: the jet nozzle and its reverse bucket under the platform, the ride plate, a reboarding step, sponsons
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.26, 16, 1, true), steel);
  noz.rotation.x = Math.PI / 2;
  noz.position.set(0, -0.1, Z0 - 0.06);
  root.add(noz);
  const bucket = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), dark);
  bucket.rotation.x = -Math.PI / 2;
  bucket.scale.set(1, 0.7, 1);
  bucket.position.set(0, -0.06, Z0 - 0.12);
  root.add(bucket);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.5), steel);
  plate.position.set(0, keelY(0) + 0.012, Z0 + 0.22);
  root.add(plate);
  const step = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.12), dark);
  step.position.set(0, -0.02, Z0 - 0.05);
  root.add(step);
  for (const sx of [-1, 1]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.55), dark);
    const s = 0.12, sec = hullSection(s);
    sp.position.set(sx * (sec[4][0] + 0.02), sec[4][1] + 0.02, zAt(s) + 0.1);
    sp.rotation.z = sx * -0.35;
    root.add(sp);
  }
  // the console behind the hood: the steering column's cover, a glowing display, mirrors
  const cons = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), paint);
  cons.scale.set(1.15, 0.85, 1);
  cons.position.set(0, sheerY(0.62) + 0.2, 0.45);
  cons.castShadow = true;
  root.add(cons);
  // (the display on the console's back, facing the rider: on its skin, not inside it, so its glow stays on the screen)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.09), neon(PAL.acid, 0.9));
  screen.position.set(0, cons.position.y + 0.178, cons.position.z - 0.22);
  screen.rotation.x = 0.8; // (tipped back to face up at the rider)
  screen.rotation.y = Math.PI;
  root.add(screen);
  // the front hood: a solid moulded lid over the bow (the storage under it), its back a dark dash facing the rider, and
  // a solid smoked windscreen standing on its back edge (all of it opaque: a jet ski's front is moulded plastic)
  const lid = new THREE.Mesh(loft(hoodSection, 18, { from: HOOD.s0, to: HOOD.s1, flip: true }), paint);
  lid.castShadow = true;
  root.add(lid);
  const back = hoodSection(HOOD.s0), dash = new THREE.Shape();
  dash.moveTo(-back[8][0], back[8][1] - 0.02);
  for (let k = 7; k >= 0; k--) dash.lineTo(-back[k][0], back[k][1]);
  for (let k = 1; k <= 8; k++) dash.lineTo(back[k][0], back[k][1]);
  dash.lineTo(back[8][0], back[8][1] - 0.02);
  const dashM = new THREE.Mesh(new THREE.ShapeGeometry(dash, 6), toy("#22232b", { rough: 0.55, rimStrength: 0.08, side: THREE.DoubleSide }));
  dashM.position.z = zAt(HOOD.s0);
  root.add(dashM);
  // the windscreen: a wedge across the hood's back (its foot sunk into the hood), leaning back over the bars
  const z0 = zAt(HOOD.s0), y0 = hoodTop(HOOD.s0), zf = zAt(HOOD.s0 + 0.07), yf = hoodTop(HOOD.s0 + 0.07);
  const ws = new THREE.Shape();
  ws.moveTo(z0 - 0.01, y0 - 0.1);
  ws.lineTo(zf, yf - 0.1);
  ws.lineTo(zf, yf - 0.005);
  ws.quadraticCurveTo(z0 + 0.04, y0 + 0.07, z0 - 0.08, y0 + 0.11);
  ws.lineTo(z0 - 0.09, y0 + 0.085);
  ws.lineTo(z0 - 0.01, y0 - 0.1);
  const WW = 0.52;
  const wsG = new THREE.ExtrudeGeometry(ws, { depth: WW, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2, curveSegments: 8 });
  wsG.rotateY(-Math.PI / 2); // (the shape's x is along the ski, its depth across it)
  wsG.translate(WW / 2, 0, 0);
  const screenM = new THREE.Mesh(wsG, toy("#1b1d24", { rough: 0.3, rimStrength: 0.12 }));
  screenM.castShadow = true;
  root.add(screenM);
  root.add(tube([[-WW / 2 - 0.01, y0 + 0.1, z0 - 0.085], [0, y0 + 0.115, z0 - 0.08], [WW / 2 + 0.01, y0 + 0.1, z0 - 0.085]], 0.013, paint)); // its painted top edge
  for (const sx of [-1, 1]) {
    root.add(tube([[sx * 0.3, 0.72, 0.6], [sx * 0.4, 0.8, 0.62], [sx * 0.46, 0.86, 0.6]], 0.012, dark));
    const mir = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), dark);
    mir.scale.set(1.3, 0.75, 0.35);
    mir.position.set(sx * 0.49, 0.88, 0.6);
    root.add(mir);
  }
  // the handlebars: a column up from the console, the bar swept back to the grips, a throttle under the right one
  const bars = new THREE.Group();
  bars.name = "bars";
  bars.position.set(0, 0.8, 0.5);
  bars.rotation.x = -0.32; // the column leans back towards the rider
  root.add(bars);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.24, 10), dark);
  post.position.y = 0.1;
  bars.add(post);
  bars.add(tube([[-0.38, 0.2, -0.08], [-0.2, 0.22, 0], [0, 0.22, 0.01], [0.2, 0.22, 0], [0.38, 0.2, -0.08]], 0.019, steel));
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.06), paint);
  pad.position.set(0, 0.23, 0.01);
  bars.add(pad);
  for (const sx of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 10), rubber);
    grip.rotation.z = Math.PI / 2;
    grip.rotation.y = sx * 0.35;
    grip.position.set(sx * 0.33, 0.205, -0.06);
    bars.add(grip);
  }
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.015, 0.1), dark);
  lever.position.set(-0.3, 0.17, -0.02);
  bars.add(lever);
  // two rocket boosters along the stern's sides, nozzles just past the transom: nitro lights them (rocket.js)
  root.add(rocketPair({ x: 0.47, y: sheerY(0) + 0.13, z: Z0 - 0.06, len: 0.95, r: 0.11, tint: colour }));
  // the hood's Send mark on each side, SEND across its nose
  const d = decals();
  if (d) {
    for (const sx of [-1, 1]) {
      // (on the hood's flank, facing out from it: its section's normal there, a little forward)
      const s = 0.75, hs = hoodSection(s), [x, y] = hs[5], dx = hs[6][0] - hs[4][0], dy = hs[6][1] - hs[4][1];
      const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), d.logo);
      logo.position.set(sx * (x - dy * 0.06), y + dx * 0.06, zAt(s));
      logo.lookAt(logo.position.x + sx * -dy, logo.position.y + dx, logo.position.z + 0.35 * Math.hypot(dx, dy));
      root.add(logo);
      const side = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.155), d.word);
      const sec = hullSection(0.4);
      side.position.set(sx * (sec[6][0] + 0.012), sec[6][1] - 0.045, zAt(0.4));
      side.rotation.y = sx * (Math.PI / 2);
      root.add(side);
    }
    const word = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), d.word);
    word.rotation.order = "YXZ"; // flat on the hood, read from the seat
    word.rotation.set(0, Math.PI, 0);
    word.rotation.x = -Math.PI / 2 - Math.atan2(hoodTop(0.88) - hoodTop(0.84), zAt(0.88) - zAt(0.84));
    word.position.set(0, hoodTop(0.86) + 0.006, zAt(0.86));
    root.add(word);
  }
  // neon at night (neon.js): tubes along the chines, a pool of its colour on the water under it
  underglow(root, { w: 1.12, l: L * 0.72, y: 0.2, z: 0, color: colour, poolY: 0.06, poolW: 2.4, poolL: L * 1.4 });
  root.traverse((o) => o.isMesh && (o.receiveShadow = true));
  return root;
}
