// Send Royale's loot, as things (UNIVERSE.md §4 "Send Royale"): the chest (white panels in gilt corners, a barrel lid of
// crystal under gold ribs, a lit Send lock), and what lies about: ammo cans with their rounds, bandages, a medic's case,
// shield cells and jars, Crystal Brew, a jetpack. Each is built once and shared by every copy.
//
//   chestParts() → { body, trim, lid, ribs }   geometries (the lid's round its hinge)      gearModel(kind, id, { low }) → Group
import * as THREE from "three";
import { gather } from "./craft3d.js";
import { dresser } from "./poi-dress.js";
import { fuse } from "./placed.js";

const PI = Math.PI, GOLD = "#e2b65a", LIME = "#c6f000", STEEL = "#aab1b8", DARK = "#2a2f34", WHITE = "#f3f1ea";
const bare = () => dresser({ boxes: [], posts: [], marks: { shapes: [], pads: [] } }, { phone: false });
const merged = (D, fin) => fuse(D.parts.filter(([f]) => f === fin).map(([, g]) => g));

/** A chest, 1.1 m wide: its lid hinges at [0, 0.55, −0.36] (its own origin). */
export function chestParts() {
  const D = bare(), L = bare(), W = 1.1, H = 0.55, B = 0.72;
  for (const s of [-1, 1]) D.box("a", WHITE, [0, 0.31, s * (B / 2 - 0.04)], [W - 0.04, H - 0.12, 0.07], { r: 0.015 }), D.box("a", WHITE, [s * (W / 2 - 0.04), 0.31, 0], [0.07, H - 0.12, B - 0.12], { r: 0.015 });
  D.box("a", "#2d3340", [0, 0.12, 0], [W - 0.1, 0.05, B - 0.1], { r: 0.01, seg: 1 }), D.box("a", "#4a3f63", [0, 0.27, 0], [W - 0.16, 0.26, B - 0.16], { r: 0.05, seg: 3 }); // (its velvet)
  D.box("b", GOLD, [0, 0.06, 0], [W + 0.04, 0.1, B + 0.04], { r: 0.03, seg: 3 }), D.box("b", GOLD, [0, 0.52, B / 2 - 0.02], [W + 0.03, 0.06, 0.07], { r: 0.02 }), D.box("b", GOLD, [0, 0.52, -B / 2 + 0.02], [W + 0.03, 0.06, 0.07], { r: 0.02 });
  for (const s of [-1, 1]) {
    D.box("b", GOLD, [s * (W / 2 - 0.02), 0.52, 0], [0.07, 0.06, B], { r: 0.02 });
    for (const t of [-1, 1]) D.box("b", GOLD, [s * (W / 2 - 0.03), 0.3, t * (B / 2 - 0.03)], [0.1, 0.5, 0.1], { r: 0.03, seg: 3 }), D.ball("b", GOLD, [s * (W / 2 - 0.08), 0.0, t * (B / 2 - 0.08)], 0.06, { seg: 10 });
    D.box("b", GOLD, [s * 0.3, 0.31, B / 2], [0.07, 0.42, 0.03], { r: 0.012 });
    D.tube("b", GOLD, [[s * (W / 2 + 0.01), 0.34, -0.13], [s * (W / 2 + 0.09), 0.3, -0.11], [s * (W / 2 + 0.09), 0.3, 0.11], [s * (W / 2 + 0.01), 0.34, 0.13]], 0.016, { sides: 7 });
  }
  D.box("b", GOLD, [0, 0.44, B / 2 + 0.012], [0.24, 0.25, 0.05], { r: 0.02, seg: 3 }), D.put("b", LIME, new THREE.OctahedronGeometry(0.062).scale(1, 1.35, 0.5), [0, 0.44, B / 2 + 0.045]);
  const arc = (r, h, x0, x1, n = 14) => { const s = new THREE.Shape(); for (let i = 0; i <= n; i++) { const t = (i / n) * PI; s[i ? "lineTo" : "moveTo"](Math.cos(t) * r, Math.sin(t) * h); } return new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false, curveSegments: 1 }).rotateY(PI / 2).translate(x0, 0, B / 2); };
  L.put("a", "#f1ecff", arc(B / 2 - 0.02, 0.27, -W / 2 + 0.03, W / 2 - 0.03), [0, 0.02, 0]);
  for (const x of [-W / 2 + 0.03, -0.3, 0.3, W / 2 - 0.03]) { const line = []; for (let i = 0; i <= 12; i++) { const t = (i / 12) * PI; line.push([x, 0.03 + Math.sin(t) * 0.275, B / 2 + Math.cos(t) * (B / 2 - 0.01)]); } L.tube("b", GOLD, line, 0.026, { sides: 6, n: 14 }); }
  for (const z of [0.01, B - 0.01]) L.box("b", GOLD, [0, 0.025, z], [W + 0.02, 0.05, 0.05], { r: 0.018 });
  for (const s of [-1, 1]) L.box("b", GOLD, [s * (W / 2 - 0.02), 0.025, B / 2], [0.05, 0.05, B], { r: 0.018 });
  return { body: merged(D, "a"), trim: merged(D, "b"), lid: merged(L, "a"), ribs: merged(L, "b") };
}

/** A round: its case and its nose, standing at [x, y, z]. */
const round = (D, [x, y, z], r, h, nose = "#c98a4b") => D.turn("gold", GOLD, [x, y, z], [[r, 0], [r, h * 0.62], [r * 0.78, h * 0.7], [r * 0.78, h * 0.74]], { seg: 10 }) && D.turn("metal", nose, [x, y, z], [[r * 0.76, h * 0.72], [r * 0.7, h * 0.84], [r * 0.36, h * 0.96], [0, h]], { seg: 10 });
/** A steel ammo can, its lid clipped, a band in the caliber's color. */
function can(D, color, band) {
  D.box("painted", color, [0, 0.13, 0], [0.2, 0.24, 0.36], { r: 0.018, seg: 3 }), D.box("painted", color, [0, 0.262, 0], [0.225, 0.045, 0.385], { r: 0.014 });
  D.box("painted", band, [0, 0.12, 0], [0.207, 0.07, 0.367], { r: 0.01 }), D.tube("metal", STEEL, [[0, 0.285, -0.1], [0, 0.34, -0.085], [0, 0.345, 0.085], [0, 0.285, 0.1]], 0.011, { sides: 7 });
  D.box("metal", STEEL, [0, 0.235, 0.19], [0.06, 0.09, 0.02], { r: 0.006 });
  for (const s of [-1, 1]) D.box("painted", color, [s * 0.104, 0.13, 0], [0.008, 0.16, 0.02], { r: 0.003, seg: 1 }), D.box("painted", color, [s * 0.104, 0.13, 0.11], [0.008, 0.16, 0.02], { r: 0.003, seg: 1 }), D.box("painted", color, [s * 0.104, 0.13, -0.11], [0.008, 0.16, 0.02], { r: 0.003, seg: 1 });
}
const MAKE = {
  "ammo:light"(D) { can(D, "#6e6a4d", "#e9d38a"); for (let i = 0; i < 6; i++) round(D, [0.17 + (i % 2) * 0.045, 0, -0.1 + Math.floor(i / 2) * 0.05], 0.018, 0.09); },
  "ammo:medium"(D) { can(D, "#4b5a3a", "#9fd27a"); for (let i = 0; i < 5; i++) round(D, [0.17 + (i % 2) * 0.05, 0, -0.12 + i * 0.052], 0.019, 0.15); },
  "ammo:heavy"(D) { can(D, "#38485c", "#5aa0e8"); for (let i = 0; i < 3; i++) round(D, [0.18, 0, -0.1 + i * 0.09], 0.031, 0.27); },
  "ammo:shells"(D) { D.box("matte", "#8f3f2c", [0, 0.09, 0], [0.26, 0.17, 0.18], { r: 0.012 }), D.box("matte", WHITE, [0, 0.1, 0.092], [0.2, 0.07, 0.004], { r: 0.001, seg: 1 }); for (let i = 0; i < 6; i++) { const at = [-0.085 + (i % 3) * 0.085, 0.13, -0.04 + Math.floor(i / 3) * 0.08]; D.turn("gold", GOLD, at, [[0.034, 0.09], [0.034, 0.12], [0, 0.122]], { seg: 12 }), D.turn("gloss", "#c93b2a", at, [[0.031, 0], [0.031, 0.09]], { seg: 12 }); } },
  "ammo:rockets"(D) { D.turn("painted", "#5b6b48", [0, 0, 0], [[0.05, 0], [0.05, 0.34], [0.085, 0.42], [0.09, 0.5], [0.06, 0.62], [0.02, 0.69], [0, 0.7]], { seg: 20 }), D.turn("painted", LIME, [0, 0, 0], [[0.052, 0.3], [0.053, 0.31], [0.053, 0.335], [0.052, 0.34]], { seg: 20 }); for (let k = 0; k < 4; k++) { const a = (k * PI) / 2; D.box("metal", STEEL, [Math.cos(a) * 0.085, 0.06, Math.sin(a) * 0.085], [0.08, 0.12, 0.008], { r: 0.003, seg: 1, rot: [0, -a, 0] }); } },
  "ammo:bolts"(D) { for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2, x = Math.cos(a) * 0.035, z = Math.sin(a) * 0.035; D.tube("rubber", DARK, [[x, 0.06, z], [x, 0.44, z]], 0.008, { sides: 6 }), D.turn("metal", STEEL, [x, 0.44, z], [[0.013, 0], [0.013, 0.02], [0, 0.07]], { seg: 6 }), D.box("gloss", i % 2 ? LIME : WHITE, [x, 0.09, z], [0.034, 0.07, 0.004], { r: 0.001, seg: 1, rot: [0, a, 0] }); } for (const y of [0.17, 0.35]) D.turn("cloth", "#7a5a38", [0, y, 0], [[0.05, 0], [0.054, 0.01], [0.054, 0.03], [0.05, 0.04]], { seg: 16 }); },
  "item:bandage"(D) { for (const [x, z, r, a] of [[-0.09, 0, 0.085, 0.2], [0.1, 0.05, 0.075, 1.2]]) { D.turn("cloth", "#efe6d2", [x, 0, z], [[0.02, 0.004], [r, 0], [r, 0.13], [0.02, 0.134], [0.02, 0.12]], { seg: 24 }); for (let k = 1; k < 4; k++) D.turn("cloth", "#cfc4aa", [x, 0, z], [[r * (0.3 + k * 0.17), 0.1305], [r * (0.3 + k * 0.17) + 0.004, 0.136], [r * (0.3 + k * 0.17) + 0.008, 0.1305]], { seg: 20 }); D.box("cloth", "#f7f0df", [x + Math.cos(a) * (r + 0.05), 0.065, z + Math.sin(a) * (r + 0.02)], [0.12, 0.125, 0.006], { r: 0.002, seg: 1, rot: [0, -a - 0.5, 0] }); } },
  "item:medkit"(D) { D.box("gloss", "#f4f6f2", [0, 0.15, 0], [0.42, 0.29, 0.16], { r: 0.045, seg: 5 }), D.box("rubber", DARK, [0, 0.15, 0], [0.426, 0.022, 0.166], { r: 0.008 }); for (const s of [-1, 1]) D.box("gloss", "#1f9a46", [0, 0.15, s * 0.082], [0.15, 0.05, 0.008], { r: 0.003, seg: 1 }), D.box("gloss", "#1f9a46", [0, 0.15, s * 0.082], [0.05, 0.15, 0.0082], { r: 0.003, seg: 1 }), D.box("metal", STEEL, [s * 0.13, 0.16, 0.083], [0.04, 0.05, 0.012], { r: 0.004 }); D.tube("rubber", DARK, [[-0.08, 0.29, 0], [-0.07, 0.345, 0], [0.07, 0.345, 0], [0.08, 0.29, 0]], 0.016, { sides: 8 }); },
  "item:shieldcell"(D) { D.turn("glass", "#dff3ff", [0, 0, 0], [[0.062, 0.05], [0.062, 0.27]], { seg: 20 }), D.turn("glow", "#4fc3ff", [0, 0, 0], [[0, 0.052], [0.05, 0.054], [0.052, 0.24], [0, 0.245]], { seg: 18 }); for (const [y, q] of [[0, 1], [0.27, -1]]) D.turn("metal", STEEL, [0, y, 0], [[0, 0], [0.07, 0], [0.075, 0.012], [0.075, 0.045], [0.068, 0.056], [0, 0.057]], { seg: 20 }); for (let k = 0; k < 3; k++) { const a = (k / 3) * PI * 2; D.tube("metal", STEEL, [[Math.cos(a) * 0.069, 0.04, Math.sin(a) * 0.069], [Math.cos(a) * 0.069, 0.29, Math.sin(a) * 0.069]], 0.006, { sides: 6 }); } D.turn("gold", GOLD, [0, 0.326, 0], [[0.03, 0], [0.03, 0.02], [0.014, 0.03], [0, 0.031]], { seg: 14 }); },
  "item:shieldjar"(D) { D.turn("glass", "#dff3ff", [0, 0, 0], [[0, 0.004], [0.12, 0], [0.145, 0.03], [0.15, 0.2], [0.12, 0.27], [0.085, 0.3], [0.085, 0.33]], { seg: 28 }), D.turn("glow", "#2f9dff", [0, 0, 0], [[0, 0.02], [0.11, 0.02], [0.132, 0.04], [0.137, 0.19], [0.128, 0.215], [0, 0.22]], { seg: 24 }), D.turn("gold", GOLD, [0, 0.32, 0], [[0, 0], [0.095, 0], [0.1, 0.01], [0.1, 0.05], [0.09, 0.062], [0.02, 0.07], [0.02, 0.1], [0, 0.105]], { seg: 24 }); D.turn("gold", GOLD, [0, 0.1, 0], [[0.15, 0], [0.156, 0.006], [0.156, 0.024], [0.151, 0.03]], { seg: 28 }); },
  "item:crystalbrew"(D) { D.turn("glass", "#efe6ff", [0, 0, 0], [[0, 0.004], [0.085, 0], [0.1, 0.02], [0.1, 0.2], [0.07, 0.27], [0.034, 0.31], [0.032, 0.4], [0.04, 0.41], [0.04, 0.43]], { seg: 8 }), D.turn("glow", "#c9a6ff", [0, 0, 0], [[0, 0.016], [0.078, 0.016], [0.09, 0.03], [0.09, 0.19], [0.066, 0.24], [0, 0.245]], { seg: 8 }), D.put("crystal", "#f1ecff", new THREE.OctahedronGeometry(0.06).scale(1, 1.5, 1), [0, 0.5, 0]), D.turn("gold", GOLD, [0, 0.41, 0], [[0.045, 0], [0.047, 0.03], [0.03, 0.045], [0, 0.046]], { seg: 16 }), D.turn("gold", GOLD, [0, 0.2, 0], [[0.1, 0], [0.105, 0.006], [0.105, 0.02], [0.098, 0.026]], { seg: 8 }); },
  "item:jetpack"(D) {
    for (const s of [-1, 1]) {
      D.turn("gloss", WHITE, [s * 0.13, 0.12, 0], [[0, -0.02], [0.07, -0.015], [0.1, 0.03], [0.105, 0.36], [0.08, 0.44], [0.035, 0.48], [0, 0.485]], { seg: 24 }), D.turn("painted", LIME, [s * 0.13, 0.2, 0], [[0.105, 0], [0.108, 0.005], [0.108, 0.05], [0.105, 0.055]], { seg: 24 });
      D.turn("metal", "#7d838b", [s * 0.13, 0.0, 0], [[0.085, 0], [0.09, 0.005], [0.05, 0.1], [0.045, 0.13]], { seg: 20 }), D.turn("glow", "#ff9b3d", [s * 0.13, 0.05, 0], [[0, 0], [0.05, 0.004]], { seg: 16 });
      D.tube("cloth", "#3b4148", [[s * 0.07, 0.5, 0.08], [s * 0.09, 0.44, 0.2], [s * 0.1, 0.24, 0.2], [s * 0.08, 0.16, 0.09]], 0.018, { sides: 6 });
      D.box("painted", "#1c6b37", [s * 0.27, 0.36, -0.02], [0.13, 0.05, 0.16], { r: 0.02, seg: 3, rot: [0, 0, s * -0.35] });
    }
    D.box("painted", DARK, [0, 0.32, 0.03], [0.14, 0.34, 0.12], { r: 0.03, seg: 3 }), D.put("crystal", "#f1ecff", new THREE.OctahedronGeometry(0.075).scale(0.8, 1.6, 0.8), [0, 0.36, -0.07]), D.tube("gold", GOLD, [[-0.13, 0.56, 0], [0, 0.63, 0], [0.13, 0.56, 0]], 0.02);
  },
};
const made = new Map();
/** Something off the floor, built once: { ammo: light … bolts, item: bandage … jetpack }. */
export function gearModel(kind, id, { low = false } = {}) {
  const key = `${kind}:${id}`, make = MAKE[key] ?? MAKE["ammo:light"];
  if (!made.has(key)) { const D = bare(); make(D); made.set(key, gather(D, { low, cast: true })); }
  return made.get(key).clone();
}
export const GEAR = Object.keys(MAKE);
