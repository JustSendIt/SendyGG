// The quirks' toys, built from primitives in Sendy's toy finish (mats.js): flat
// colours merged per vertex, so a toy's still parts are one draw call, its
// moving parts a few more; neon edges lifted past white for the bloom; big
// glossy eyes with pupils and a shine. Every builder returns { root, ... } with
// its moving parts named, origin at the feet, facing +Z. Sizes in metres.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, paint, toy, whitenNeon } from "../mats.js";

// --- parts ---------------------------------------------------------------------------------------------
const clean = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
  return n;
};
/** A painted part: geo scaled, turned (radians, XYZ) and moved, coloured (mul > 1 lifts a neon one into HDR). */
export function part(geo, color, { at = [0, 0, 0], rot = null, s = null, mul = 1 } = {}) {
  if (s) geo.scale(...(Array.isArray(s) ? s : [s, s, s]));
  if (rot) {
    if (rot[0]) geo.rotateX(rot[0]);
    if (rot[1]) geo.rotateY(rot[1]);
    if (rot[2]) geo.rotateZ(rot[2]);
  }
  geo.translate(...at);
  return paint(clean(geo), color, mul);
}
export const merge = (parts) => mergeGeometries(parts.filter(Boolean), false);

const MAT = {
  solid: () => toy(undefined, { vertexColors: true, rough: 0.46, rim: PAL.magenta, rimStrength: 0.28, name: "Toy_quirk" }),
  gloss: () => toy(undefined, { vertexColors: true, rough: 0.14, rim: PAL.acid, rimStrength: 0.42, name: "Toy_quirkGloss" }),
  metal: () => toy(undefined, { vertexColors: true, rough: 0.22, metal: 0.55, rim: PAL.gold, rimStrength: 0.5, name: "Toy_quirkMetal" }),
  flat: () => toy(undefined, { vertexColors: true, rough: 0.7, flat: true, rim: PAL.diamond, rimStrength: 0.25, name: "Toy_quirkRock" }),
  neon: () => neon("#ffffff", 1, { vertexColors: true, name: "quirk" }),
};
/** One mesh from painted parts, in one of the toy finishes. */
export function mesh(parts, kind = "solid", { shadow = true, name = "" } = {}) {
  const m = new THREE.Mesh(Array.isArray(parts) ? merge(parts) : parts, MAT[kind]());
  m.castShadow = shadow && kind !== "neon";
  m.name = kind === "neon" ? `Neon_quirk-${name}` : `quirk-${name}`;
  if (kind === "neon") whitenNeon(m); // (the worlds' lights are white, not pink: mats.js)
  return m;
}
const geoS = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const geoC = (rt, rb, h, n = 14) => new THREE.CylinderGeometry(rt, rb, h, n);
const geoB = (x, y, z) => new THREE.BoxGeometry(x, y, z);

/** A pair of big glossy eyes (white, pupil, shine) facing +z at height y, `gap` apart; returns { white, pupils }. */
function eyeParts(y, z, { gap = 0.36, r = 0.15, pupil = 0.075, look = [0, 0] } = {}) {
  const white = [], dark = [], shine = [];
  for (const sx of [-1, 1]) {
    white.push(part(geoS(r, 14, 10), "#ffffff", { at: [sx * gap * 0.5, y, z], s: [1, 1.12, 0.7] }));
    dark.push(part(geoS(pupil, 10, 8), "#140a24", { at: [sx * gap * 0.5 + look[0], y + look[1], z + r * 0.62] }));
    shine.push(part(geoS(pupil * 0.38, 6, 5), "#ffffff", { at: [sx * gap * 0.5 + look[0] + pupil * 0.35, y + look[1] + pupil * 0.4, z + r * 0.72] }));
  }
  return { white, dark: [...dark, ...shine] };
}
const smile = (y, z, w = 0.14, color = "#3a0b2e") => part(new THREE.TorusGeometry(w, w * 0.22, 6, 14, Math.PI), color, { at: [0, y, z], rot: [0, 0, Math.PI] });

// --- signs: words painted on a board (canvas textures, one per text) -----------------------------------------
const signCache = new Map();
let fontReady = null;
/** A canvas texture with `text` in the display face (redrawn once the font has loaded). */
export function signTexture(text, { fg = PAL.acid, bg = PAL.ink, edge = PAL.magenta, w = 512, h = 160, size = 0.62 } = {}) {
  const key = `${text}|${fg}|${bg}|${edge}|${w}|${h}`;
  if (signCache.has(key)) return signCache.get(key);
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = () => {
    const g = cv.getContext("2d");
    g.clearRect(0, 0, w, h);
    g.fillStyle = bg;
    g.beginPath();
    if (g.roundRect) g.roundRect(6, 6, w - 12, h - 12, h * 0.18);
    else g.rect(6, 6, w - 12, h - 12);
    g.fill();
    g.lineWidth = Math.max(6, h * 0.05);
    g.strokeStyle = edge;
    g.stroke();
    const lines = String(text).split("\n");
    let px = h * size / lines.length;
    g.font = `${px}px 'Luckiest Guy', 'Rubik', sans-serif`;
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if (widest > w * 0.86) px *= (w * 0.86) / widest;
    g.font = `${px}px 'Luckiest Guy', 'Rubik', sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    lines.forEach((l, i) => {
      const y = h / 2 + (i - (lines.length - 1) / 2) * px * 1.05 + px * 0.06;
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.fillText(l, w / 2 + 3, y + 4);
      g.fillStyle = fg;
      g.fillText(l, w / 2, y);
    });
    tex.needsUpdate = true;
  };
  draw();
  fontReady ??= document.fonts?.load?.("64px 'Luckiest Guy'").catch(() => null) ?? Promise.resolve();
  fontReady.then(draw);
  const out = { tex, draw, canvas: cv };
  signCache.set(key, out);
  return out;
}
/** A board with words on its front (a Basic material, so it reads at night), w × h metres, its centre at `at`. */
export function signBoard(text, w, h, opts = {}) {
  const { tex } = signTexture(text, { ...opts, w: 512, h: Math.max(96, Math.round((512 * h) / w)) });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.material.color.setScalar(opts.glow ?? 1.15);
  m.name = "quirk-sign";
  return m;
}
/** A sign whose text changes (the DO NOT PRESS sign): its own canvas. set(text) redraws. */
export function liveSign(text, w, h, opts = {}) {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = Math.max(96, Math.round((512 * h) / w));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }));
  m.material.color.setScalar(opts.glow ?? 1.15);
  let now = null;
  const set = (t, o = {}) => {
    now = { t, o };
    const src = signTexture(t, { ...opts, ...o, w: cv.width, h: cv.height });
    const g = cv.getContext("2d");
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(src.canvas, 0, 0);
    tex.needsUpdate = true;
  };
  set(text);
  fontReady?.then(() => now && set(now.t, now.o));
  return { mesh: m, set };
}

// --- the toys ----------------------------------------------------------------------------------------------
/** Boing Shroom: a squat cream stem with a face, a magenta cap with lime spots (the cap squashes; top at 1.5 m). */
export function shroom() {
  const root = new THREE.Group();
  const e = eyeParts(0.52, 0.5, { gap: 0.4, r: 0.14 });
  const stem = mesh([part(geoC(0.5, 0.68, 0.8, 16), "#fff4dc", { at: [0, 0.4, 0] }), ...e.white, smile(0.3, 0.6, 0.12), part(geoS(0.07, 8, 6), "#ff7bd5", { at: [-0.32, 0.36, 0.52], s: [1.4, 0.8, 0.5] }), part(geoS(0.07, 8, 6), "#ff7bd5", { at: [0.32, 0.36, 0.52], s: [1.4, 0.8, 0.5] })], "solid", { name: "shroomStem" });
  const dots = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.3, el = i === 8 ? Math.PI / 2 : 0.55 + (i % 3) * 0.22;
    const r = 1.6, x = Math.cos(a) * Math.cos(el) * r, y = Math.sin(el) * r * 0.45, z = Math.sin(a) * Math.cos(el) * r;
    dots.push(part(geoS(i === 8 ? 0.3 : 0.2 + (i % 3) * 0.04, 10, 7), PAL.acid, { at: [x, y + 0.02, z], s: [1, 0.55, 1] }));
  }
  const cap = new THREE.Group();
  cap.position.y = 0.78;
  cap.add(mesh([part(new THREE.SphereGeometry(1.6, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), "#ff2bd6", { s: [1, 0.45, 1] }), part(new THREE.CircleGeometry(1.58, 22), "#ffd6ef", { rot: [Math.PI / 2, 0, 0], at: [0, 0.01, 0] }), ...dots], "gloss", { name: "shroomCap" }));
  const pupils = mesh(e.dark, "gloss", { shadow: false, name: "shroomEyes" });
  root.add(stem, pupils, cap);
  return { root, cap };
}

/** The HODL Button: an ink pedestal with a gold neon ring, a big red dome (it presses down), a sign behind. */
export function hodl() {
  const root = new THREE.Group();
  root.add(mesh([part(geoC(1.05, 1.3, 0.9, 22), "#1d2719", { at: [0, 0.45, 0] }), part(geoC(1.15, 1.15, 0.08, 22), "#ffb340", { at: [0, 0.9, 0] }), part(geoC(1.32, 1.4, 0.12, 22), "#141a12", { at: [0, 0.06, 0] })], "solid", { name: "hodlBase" }));
  root.add(mesh([part(new THREE.TorusGeometry(1.08, 0.05, 6, 32), PAL.gold, { rot: [Math.PI / 2, 0, 0], at: [0, 0.94, 0], mul: 2.6 })], "neon", { name: "hodlRing" }));
  const button = new THREE.Group();
  button.position.y = 0.92;
  button.add(mesh([part(new THREE.SphereGeometry(0.82, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), "#ff2448", { s: [1, 0.55, 1] }), part(geoS(0.16, 10, 8), "#ffd0d8", { at: [-0.3, 0.36, 0.25], s: [1.4, 0.5, 1] })], "gloss", { name: "hodlDome" }));
  root.add(button);
  // the sign behind it, on two posts
  root.add(mesh([part(geoB(0.12, 2.4, 0.12), "#141a12", { at: [-1.25, 1.2, -1.15] }), part(geoB(0.12, 2.4, 0.12), "#141a12", { at: [1.25, 1.2, -1.15] }), part(geoB(2.8, 0.95, 0.1), "#141a12", { at: [0, 2.25, -1.22] })], "solid", { name: "hodlPosts" }));
  const sign = signBoard("HODL", 2.6, 0.8, { fg: "#ffb340", edge: PAL.magenta });
  sign.position.set(0, 2.25, -1.16);
  root.add(sign);
  return { root, button };
}

/** The Hat-o-Matic: a magenta vending machine with a window of tiny hats, a coin slot and a flap (it shakes). */
export function hats() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const shelf = [];
  const hatCols = ["#ff8a3d", "#141a12", "#9fe0ff", "#ffd23a", "#c6f000", "#ff7bd5", "#ffffff", "#ff2448", "#00e5ff"];
  for (let i = 0; i < 9; i++) {
    const x = -0.3 + (i % 3) * 0.3, y = 1.05 + Math.floor(i / 3) * 0.36, c = hatCols[i];
    shelf.push(i % 3 === 0 ? part(new THREE.ConeGeometry(0.09, 0.2, 10), c, { at: [x, y + 0.1, 0.46] }) : i % 3 === 1 ? part(geoC(0.07, 0.07, 0.16, 10), c, { at: [x, y + 0.08, 0.46] }) : part(geoS(0.09, 10, 6), c, { at: [x, y + 0.05, 0.46], s: [1, 0.7, 1] }));
    shelf.push(part(geoB(0.26, 0.02, 0.12), "#4a3a7a", { at: [x, y - 0.01, 0.44] }));
  }
  body.add(
    mesh(
      [
        part(geoB(1.5, 2.3, 1.0), "#c21fa4", { at: [0, 1.15, 0] }),
        part(geoB(1.0, 1.25, 0.04), "#140a24", { at: [-0.12, 1.48, 0.5] }),
        part(geoB(0.32, 0.62, 0.06), "#1d2719", { at: [0.55, 1.6, 0.5] }),
        part(geoB(0.12, 0.04, 0.08), "#140a24", { at: [0.55, 1.8, 0.54] }),
        part(geoS(0.05, 8, 6), PAL.gold, { at: [0.5, 1.6, 0.54] }),
        part(geoS(0.05, 8, 6), "#c6f000", { at: [0.6, 1.6, 0.54] }),
        part(geoS(0.05, 8, 6), "#00e5ff", { at: [0.5, 1.48, 0.54] }),
        part(geoS(0.05, 8, 6), "#ff2448", { at: [0.6, 1.48, 0.54] }),
        part(geoB(0.9, 0.34, 0.06), "#140a24", { at: [0, 0.42, 0.5] }),
        part(geoB(1.6, 0.12, 1.1), "#141a12", { at: [0, 0.06, 0] }),
        part(geoB(1.6, 0.1, 1.1), "#141a12", { at: [0, 2.32, 0] }),
        ...shelf,
      ],
      "gloss",
      { name: "hatsBody" },
    ),
  );
  body.add(mesh([part(geoB(1.04, 0.04, 0.04), PAL.cyan, { at: [-0.12, 2.12, 0.52], mul: 2.4 }), part(geoB(1.04, 0.04, 0.04), PAL.cyan, { at: [-0.12, 0.85, 0.52], mul: 2.4 }), part(geoB(0.04, 1.3, 0.04), PAL.cyan, { at: [-0.64, 1.48, 0.52], mul: 2.4 }), part(geoB(0.04, 1.3, 0.04), PAL.cyan, { at: [0.4, 1.48, 0.52], mul: 2.4 })], "neon", { name: "hatsGlow" }));
  const sign = signBoard("HATS!", 1.5, 0.48, { fg: "#c6f000", edge: PAL.cyan });
  sign.position.set(0, 2.66, 0.1);
  body.add(sign);
  const flap = mesh([part(geoB(0.86, 0.3, 0.04), "#3a2a6a", { at: [0, -0.15, 0] })], "gloss", { shadow: false, name: "hatsFlap" });
  flap.position.set(0, 0.57, 0.54);
  body.add(flap);
  root.add(body);
  return { root, body, flap };
}

/** Pebble the Talking Rock: a faceted lilac rock with moss, googly eyes and a mouth that flaps. */
export function rock() {
  const root = new THREE.Group();
  root.add(mesh([part(new THREE.DodecahedronGeometry(0.9, 1), "#7a6fa0", { at: [0, 0.66, 0], s: [1.25, 0.85, 1.05] }), part(new THREE.DodecahedronGeometry(0.4, 0), "#6a5f90", { at: [0.95, 0.25, 0.2] })], "flat", { name: "rockBody" }));
  root.add(mesh([part(geoS(0.3, 10, 7), "#4fb83a", { at: [-0.25, 1.36, -0.1], s: [1.4, 0.45, 1] }), part(geoS(0.2, 9, 6), "#6fd24c", { at: [0.15, 1.38, 0.05], s: [1.3, 0.45, 1] }), part(geoB(0.24, 0.05, 0.05), "#1d2719", { at: [-0.27, 1.27, 0.82], rot: [0, 0, 0.2] }), part(geoB(0.24, 0.05, 0.05), "#1d2719", { at: [0.27, 1.27, 0.82], rot: [0, 0, -0.2] })], "solid", { name: "rockMoss" }));
  const whites = mesh([part(geoS(0.2, 14, 10), "#ffffff", { at: [-0.27, 1.0, 0.82], s: [1, 1, 0.6] }), part(geoS(0.2, 14, 10), "#ffffff", { at: [0.27, 1.0, 0.82], s: [1, 1, 0.6] })], "gloss", { name: "rockEyes" });
  const pupils = [];
  for (const sx of [-1, 1]) {
    const p = mesh([part(geoS(0.085, 10, 8), "#140a24"), part(geoS(0.03, 6, 5), "#ffffff", { at: [0.03, 0.035, 0.06] })], "gloss", { shadow: false, name: "rockPupil" });
    p.position.set(sx * 0.27, 1.0, 0.92);
    pupils.push(p);
  }
  const mouth = mesh([part(geoS(0.16, 12, 8), "#3a0b2e", { s: [1.3, 1, 0.5] })], "solid", { shadow: false, name: "rockMouth" });
  mouth.position.set(0, 0.62, 0.88);
  mouth.scale.y = 0.25;
  root.add(whites, mouth, ...pupils);
  return { root, pupils, mouth };
}

/** The Disco Floor: 3 × 3 glowing tiles (instanced, coloured per tile) in an ink frame, a mirror ball on an arm. */
export const DISCO_TILE = 1.6;
export function disco() {
  const root = new THREE.Group();
  const T = DISCO_TILE, H = (T * 3) / 2;
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(T - 0.12, 0.1, T - 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff }), 9);
  tiles.material.name = "Neon_discoTiles";
  tiles.name = "Neon_quirk-discoTiles";
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 9; i++) {
    tiles.setMatrixAt(i, m4.makeTranslation(-T + (i % 3) * T, 0.33, -T + Math.floor(i / 3) * T));
    tiles.setColorAt(i, new THREE.Color(0.2, 0.1, 0.35));
  }
  tiles.instanceMatrix.needsUpdate = true;
  tiles.computeBoundingSphere();
  // a low stage (0.38 m: one step up), so the floor sits over the grass
  const frame = [part(geoB(H * 2 + 0.3, 0.3, H * 2 + 0.3), "#140a24", { at: [0, 0.15, 0] })];
  for (const s of [-1, 1]) {
    frame.push(part(geoB(H * 2 + 0.4, 0.42, 0.18), "#141a12", { at: [0, 0.21, s * (H + 0.1)] }));
    frame.push(part(geoB(0.18, 0.42, H * 2 + 0.4), "#141a12", { at: [s * (H + 0.1), 0.21, 0] }));
  }
  const c = H + 0.1, arm = Math.hypot(c, c);
  frame.push(part(geoC(0.12, 0.18, 5.2, 10), "#141a12", { at: [-c, 2.6, -c] }), part(geoB(0.12, 0.12, arm), "#141a12", { at: [-c / 2, 5.15, -c / 2], rot: [0, Math.PI / 4, 0] }), part(geoC(0.015, 0.015, 0.8, 4), "#ffffff", { at: [0, 4.75, 0] }));
  root.add(mesh(frame, "solid", { name: "discoFrame" }), tiles);
  const ball = mesh([part(new THREE.IcosahedronGeometry(0.5, 1), "#e8e6ff")], "metal", { name: "discoBall" });
  ball.material = toy(undefined, { vertexColors: true, rough: 0.08, metal: 0.85, flat: true, rim: PAL.cyan, rimStrength: 0.9, name: "Toy_discoBall" });
  ball.position.set(0, 4.2, 0);
  root.add(ball);
  return { root, tiles, ball };
}

/** Glitch-a-Mole: a low board with five holes, a sign on a post, and five tiny Glitchling heads that pop up. */
export function mole() {
  const root = new THREE.Group();
  const holes = [[-0.85, -0.85], [0.85, -0.85], [0, 0], [-0.85, 0.85], [0.85, 0.85]];
  const board = [part(geoB(3.0, 0.42, 3.0), "#3a2a6a", { at: [0, 0.21, 0] }), part(geoB(3.12, 0.08, 3.12), "#c6f000", { at: [0, 0.42, 0] })];
  for (const [x, z] of holes) board.push(part(geoC(0.4, 0.4, 0.05, 18), "#040604", { at: [x, 0.45, z] }));
  board.push(part(geoB(0.1, 1.4, 0.1), "#141a12", { at: [-1.25, 0.7, -1.65] }), part(geoB(0.1, 1.4, 0.1), "#141a12", { at: [1.25, 0.7, -1.65] }));
  root.add(mesh(board, "solid", { name: "moleBoard" }));
  const sign = signBoard("GLITCH-A-MOLE", 2.7, 0.6, { fg: "#c6f000", edge: PAL.cyan });
  sign.position.set(0, 1.4, -1.6);
  root.add(sign);
  const heads = holes.map(([x, z], i) => {
    const col = ["#c6f000", "#ff4fd8", "#9fe0ff"][i % 3];
    const e = eyeParts(0.2, 0.22, { gap: 0.22, r: 0.09, pupil: 0.045 });
    const g = new THREE.Group();
    const headParts = (c) => [part(geoS(0.32, 14, 10), c, { at: [0, 0.12, 0], s: [1, 1.1, 1] }), part(geoC(0.33, 0.33, 0.5, 14), c, { at: [0, -0.18, 0] }), ...eyeParts(0.2, 0.22, { gap: 0.22, r: 0.09, pupil: 0.045 }).white, smile(0.03, 0.29, 0.07)];
    const plain = mesh(headParts(col), "gloss", { name: "moleHead" });
    const gold = mesh([...headParts("#ffb340"), part(new THREE.ConeGeometry(0.08, 0.16, 5), "#fff1a8", { at: [-0.12, 0.5, 0] }), part(new THREE.ConeGeometry(0.08, 0.2, 5), "#fff1a8", { at: [0, 0.53, 0] }), part(new THREE.ConeGeometry(0.08, 0.16, 5), "#fff1a8", { at: [0.12, 0.5, 0] })], "metal", { name: "moleGold" });
    gold.visible = false;
    g.add(plain, mesh(e.dark, "gloss", { shadow: false, name: "moleEyes" }), gold);
    g.position.set(x, -0.2, z);
    g.visible = false;
    root.add(g);
    return { g, x, z, col, plainMesh: plain, goldMesh: gold };
  });
  return { root, heads };
}

/** The Confetti Cannon: a striped barrel on a turret (it turns to aim and recoils) over two gold wheels. */
export function cannon() {
  const root = new THREE.Group();
  const base = [];
  for (const sx of [-1, 1]) {
    base.push(part(new THREE.TorusGeometry(0.42, 0.1, 8, 20), "#ffb340", { rot: [0, Math.PI / 2, 0], at: [sx * 0.62, 0.48, 0] }));
    base.push(part(geoC(0.08, 0.08, 0.2, 8), "#141a12", { rot: [0, 0, Math.PI / 2], at: [sx * 0.62, 0.48, 0] }));
  }
  base.push(part(geoB(1.1, 0.3, 1.1), "#1d2719", { at: [0, 0.55, 0] }), part(geoC(0.5, 0.58, 0.22, 16), "#141a12", { at: [0, 0.78, 0] }));
  root.add(mesh(base, "solid", { name: "cannonBase" }));
  const turret = new THREE.Group();
  turret.position.y = 0.95;
  const barrel = new THREE.Group();
  const bparts = [part(geoC(0.36, 0.48, 1.9, 18), "#141a12", { rot: [Math.PI / 2, 0, 0], at: [0, 0, 0.55] }), part(geoS(0.5, 14, 10), "#141a12", { at: [0, 0, -0.35] })];
  for (const [z, c] of [[0.1, PAL.magenta], [0.6, PAL.acid], [1.1, PAL.cyan]]) bparts.push(part(geoC(0.44 - z * 0.06, 0.45 - z * 0.06, 0.16, 18), c, { rot: [Math.PI / 2, 0, 0], at: [0, 0, z] }));
  barrel.add(mesh(bparts, "gloss", { name: "cannonBarrel" }));
  barrel.add(mesh([part(new THREE.TorusGeometry(0.38, 0.06, 8, 22), PAL.gold, { at: [0, 0, 1.5], mul: 2.4 })], "neon", { name: "cannonMuzzle" }));
  barrel.rotation.x = -0.55;
  turret.add(barrel);
  root.add(turret);
  return { root, turret, barrel };
}

/** The Wishing Well: a stone ring with glowing water, a little gabled roof on two posts, a bucket on a rope. */
export function well() {
  const root = new THREE.Group();
  const p = [part(geoC(1.32, 1.42, 0.9, 20), "#8a7fb0", { at: [0, 0.45, 0] }), part(new THREE.TorusGeometry(1.32, 0.14, 8, 26), "#a89ccc", { rot: [Math.PI / 2, 0, 0], at: [0, 0.92, 0] })];
  for (const sx of [-1, 1]) p.push(part(geoB(0.16, 2.3, 0.16), "#6a3a2a", { at: [sx * 1.25, 1.6, 0] }));
  p.push(part(geoB(1.3, 0.08, 1.4), "#ff2bd6", { at: [-0.6, 2.95, 0], rot: [0, 0, 0.5] }), part(geoB(1.3, 0.08, 1.4), "#ff2bd6", { at: [0.6, 2.95, 0], rot: [0, 0, -0.5] }));
  p.push(part(geoC(0.06, 0.06, 2.6, 8), "#6a3a2a", { rot: [0, 0, Math.PI / 2], at: [0, 2.45, 0] }), part(geoC(0.015, 0.015, 1.0, 4), "#e8d3a2", { at: [0.3, 1.95, 0] }), part(geoC(0.17, 0.13, 0.28, 12), "#9fe0ff", { at: [0.3, 1.35, 0] }));
  root.add(mesh(p, "flat", { name: "wellStone" }));
  root.add(mesh([part(new THREE.CircleGeometry(1.16, 24), PAL.cyan, { rot: [-Math.PI / 2, 0, 0], at: [0, 0.915, 0], mul: 1.5 })], "neon", { shadow: false, name: "wellWater" }));
  return { root };
}

/** A zipline tower: an ink pole with a lime neon cap and a glowing ring where you grab on. */
export function zipTower() {
  const root = new THREE.Group();
  root.add(mesh([part(geoC(0.14, 0.22, 7.0, 10), "#141a12", { at: [0, 3.5, 0] }), part(geoB(0.9, 0.12, 0.12), "#141a12", { at: [0, 6.6, 0] }), part(geoC(0.5, 0.6, 0.18, 16), "#1d2719", { at: [0, 0.09, 0] })], "solid", { name: "zipPole" }));
  root.add(mesh([part(geoS(0.22, 12, 8), PAL.acid, { at: [0, 7.1, 0], mul: 2.6 }), part(new THREE.TorusGeometry(0.9, 0.05, 6, 28), PAL.acid, { rot: [Math.PI / 2, 0, 0], at: [0, 0.05, 0], mul: 2.2 })], "neon", { name: "zipCap" }));
  return { root };
}
/** The cable between two tower tops (world points a, b), sagging in the middle. */
export function zipCable(a, b, top, sag) {
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    pts.push(new THREE.Vector3(a.x + (b.x - a.x) * u, top - Math.sin(Math.PI * u) * sag, a.z + (b.z - a.z) * u));
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.045, 5, false);
  const m = mesh([paint(clean(g), PAL.cyan, 2.2)], "neon", { name: "zipCable" });
  return m;
}
/** The trolley you hang from. */
export function zipTrolley() {
  const g = new THREE.Group();
  g.add(mesh([part(geoB(0.36, 0.22, 0.2), "#ff2bd6", { at: [0, -0.12, 0] }), part(geoC(0.12, 0.12, 0.08, 12), "#ffb340", { rot: [Math.PI / 2, 0, 0], at: [0, 0.02, 0] }), part(geoC(0.02, 0.02, 0.5, 6), "#141a12", { at: [0, -0.48, 0] }), part(geoC(0.035, 0.035, 0.7, 8), "#c6f000", { rot: [0, 0, Math.PI / 2], at: [0, -0.74, 0] })], "gloss", { name: "zipTrolley" }));
  return g;
}

/** The Mega Beach Ball: a 1 m sphere in six stripes. */
export function ball(r = 1) {
  const g = new THREE.SphereGeometry(r, 26, 16);
  const n = g.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color();
  const stripes = [PAL.acid, "#ffffff", PAL.magenta, "#ffd23a", PAL.cyan, "#ff8a3d"];
  for (let i = 0; i < n; i++) {
    const x = g.attributes.position.getX(i), y = g.attributes.position.getY(i), z = g.attributes.position.getZ(i);
    if (Math.abs(y) > r * 0.9) c.set("#ffffff");
    else c.set(stripes[Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 6) % 6]);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, MAT.gloss());
  m.castShadow = true;
  m.name = "quirk-ball";
  return { root: m };
}

/** The Big Gong: a lacquered frame, a gold disc hung from the beam (it swings and shivers), a mallet. */
export function gong() {
  const root = new THREE.Group();
  const f = [];
  for (const sx of [-1, 1]) f.push(part(geoB(0.26, 3.7, 0.26), "#6a1a3a", { at: [sx * 1.55, 1.85, 0] }), part(geoB(0.7, 0.18, 0.7), "#141a12", { at: [sx * 1.55, 0.09, 0] }), part(geoS(0.17, 10, 8), PAL.gold, { at: [sx * 1.95, 3.66, 0] }));
  f.push(part(geoB(4.0, 0.3, 0.32), "#6a1a3a", { at: [0, 3.66, 0] }), part(geoC(0.05, 0.05, 1.3, 8), "#e8d3a2", { at: [1.85, 0.7, 0.35], rot: [0.4, 0, 0.15] }), part(geoS(0.2, 10, 8), "#ff2bd6", { at: [1.95, 1.35, 0.6], s: [1, 1, 1.3] }));
  root.add(mesh(f, "gloss", { name: "gongFrame" }));
  const hang = new THREE.Group();
  hang.position.set(0, 3.5, 0);
  const disc = mesh([part(geoC(1.15, 1.15, 0.1, 30), "#ffb340", { rot: [Math.PI / 2, 0, 0], at: [0, -1.55, 0] }), part(geoS(0.3, 14, 10), "#ffd27a", { at: [0, -1.55, 0.05], s: [1, 1, 0.35] }), part(geoC(0.025, 0.025, 0.42, 6), "#e8d3a2", { at: [-0.5, -0.2, 0] }), part(geoC(0.025, 0.025, 0.42, 6), "#e8d3a2", { at: [0.5, -0.2, 0] })], "gloss", { name: "gongDisc" });
  hang.add(disc);
  hang.add(mesh([part(new THREE.TorusGeometry(0.95, 0.03, 6, 36), PAL.gold, { at: [0, -1.55, 0.07], mul: 2.2 })], "neon", { name: "gongRing" }));
  root.add(hang);
  return { root, hang, disc };
}

/** The Selfie Spot: an upright neon frame (the camera looks at you through it), footprints 3.6 m in front, a sign. */
export function selfie() {
  const root = new THREE.Group();
  const W = 3.4, H = 2.6, Y = 1.65;
  const n = [];
  for (const sy of [-1, 1]) n.push(part(geoB(W, 0.12, 0.12), sy > 0 ? PAL.magenta : PAL.cyan, { at: [0, Y + (sy * H) / 2, 0], mul: 2.5 }));
  for (const sx of [-1, 1]) n.push(part(geoB(0.12, H, 0.12), sx > 0 ? PAL.acid : PAL.magenta, { at: [(sx * W) / 2, Y, 0], mul: 2.5 }));
  root.add(mesh(n, "neon", { name: "selfieFrame" }));
  root.add(
    mesh(
      [
        part(geoB(0.16, Y - H / 2 + 0.05, 0.16), "#141a12", { at: [-W / 2, (Y - H / 2) / 2, 0] }),
        part(geoB(0.16, Y - H / 2 + 0.05, 0.16), "#141a12", { at: [W / 2, (Y - H / 2) / 2, 0] }),
        part(geoS(0.18, 8, 6), "#141a12", { at: [-0.22, 0.02, 3.5], s: [0.75, 0.12, 1.35] }),
        part(geoS(0.18, 8, 6), "#141a12", { at: [0.22, 0.02, 3.72], s: [0.75, 0.12, 1.35] }),
        part(geoB(0.1, 1.5, 0.1), "#141a12", { at: [W / 2 + 0.75, 0.75, 0.3] }),
      ],
      "solid",
      { name: "selfieLegs" },
    ),
  );
  root.add(mesh([part(new THREE.RingGeometry(0.85, 0.98, 32), PAL.acid, { rot: [-Math.PI / 2, 0, 0], at: [0, 0.03, 3.6], mul: 2.2 })], "neon", { shadow: false, name: "selfieMark" }));
  const sign = signBoard("SELFIE", 1.2, 0.42, { fg: "#ffffff", edge: PAL.magenta });
  sign.position.set(W / 2 + 0.75, 1.55, 0.36);
  sign.rotation.y = -0.35;
  root.add(sign);
  return { root, frameY: Y };
}

/** Biscuit the Napping Cat: an orange loaf on a cushion (it moves; the cushion stays), eyes shut or wide open. */
export function cat() {
  const root = new THREE.Group();
  root.add(mesh([part(geoC(0.78, 0.82, 0.2, 18), "#ff2bd6", { at: [0, 0.1, 0] }), part(geoS(0.07, 8, 6), PAL.gold, { at: [0.78, 0.12, 0] }), part(geoS(0.07, 8, 6), PAL.gold, { at: [-0.78, 0.12, 0] })], "solid", { name: "catCushion" }));
  const body = new THREE.Group();
  const p = [part(new THREE.CapsuleGeometry(0.3, 0.5, 6, 14), "#ff9a3d", { rot: [Math.PI / 2, 0, 0], at: [0, 0.32, -0.05], s: [1.15, 0.8, 1] }), part(geoS(0.27, 14, 10), "#ff9a3d", { at: [0, 0.48, 0.42] }), part(new THREE.ConeGeometry(0.1, 0.18, 6), "#ff9a3d", { at: [-0.15, 0.73, 0.4], rot: [0, 0, 0.25] }), part(new THREE.ConeGeometry(0.1, 0.18, 6), "#ff9a3d", { at: [0.15, 0.73, 0.4], rot: [0, 0, -0.25] }), part(geoS(0.1, 8, 6), "#fff4dc", { at: [0, 0.4, 0.64], s: [1.3, 0.8, 0.6] }), part(geoS(0.035, 6, 5), "#ff7bd5", { at: [0, 0.46, 0.69] })];
  for (const z of [-0.35, -0.1, 0.15]) p.push(part(geoB(0.5, 0.06, 0.07), "#e07a22", { at: [0, 0.52, z] }));
  p.push(part(new THREE.TorusGeometry(0.32, 0.06, 6, 14, Math.PI * 1.1), "#ff9a3d", { rot: [Math.PI / 2, 0, 0.4], at: [0.05, 0.16, -0.3] }));
  body.add(mesh(p, "solid", { name: "catBody" }));
  const sleepy = mesh([part(geoB(0.1, 0.02, 0.02), "#2a0f1a", { at: [-0.1, 0.52, 0.66] }), part(geoB(0.1, 0.02, 0.02), "#2a0f1a", { at: [0.1, 0.52, 0.66] })], "solid", { shadow: false, name: "catShut" });
  const e = eyeParts(0.53, 0.6, { gap: 0.22, r: 0.08, pupil: 0.045 });
  const awake = mesh([...e.white, ...e.dark], "gloss", { shadow: false, name: "catOpen" });
  awake.visible = false;
  body.add(sleepy, awake);
  body.position.y = 0.2;
  root.add(body);
  return { root, body, sleepy, awake };
}

/** DO NOT PRESS: a hazard-striped pedestal, a small red button (it grows), a sign that changes its mind. */
export function dnp() {
  const root = new THREE.Group();
  const p = [];
  for (let i = 0; i < 5; i++) p.push(part(geoB(0.82, 0.2, 0.82), i % 2 ? "#141a12" : "#ffd23a", { at: [0, 0.1 + i * 0.2, 0] }));
  p.push(part(geoB(0.9, 0.06, 0.9), "#141a12", { at: [0, 1.02, 0] }), part(geoB(0.08, 1.9, 0.08), "#141a12", { at: [0.75, 0.95, -0.35] }));
  root.add(mesh(p, "solid", { name: "dnpBase" }));
  const button = mesh([part(geoC(0.2, 0.22, 0.14, 18), "#ff2448", { at: [0, 0.07, 0] }), part(geoS(0.06, 8, 6), "#ffd0d8", { at: [-0.07, 0.15, 0.05], s: [1, 0.4, 1] })], "gloss", { name: "dnpButton" });
  button.position.y = 1.05;
  root.add(button);
  const sign = liveSign("DO NOT\nPRESS", 1.0, 0.6, { fg: "#ffd23a", edge: "#ff2448" });
  sign.mesh.position.set(0.75, 1.75, -0.3);
  sign.mesh.rotation.y = -0.4;
  root.add(sign.mesh);
  return { root, button, sign };
}

/** Quackers: a big rubber duck with a little lime rocket pack. */
export function duck() {
  const root = new THREE.Group();
  const e = eyeParts(1.12, 0.6, { gap: 0.3, r: 0.1, pupil: 0.055 });
  root.add(
    mesh(
      [
        part(geoS(0.6, 16, 12), "#ffd23a", { at: [0, 0.5, 0], s: [1, 0.8, 1.2] }),
        part(geoS(0.36, 14, 10), "#ffd23a", { at: [0, 1.05, 0.36] }),
        part(new THREE.ConeGeometry(0.2, 0.35, 10), "#ffd23a", { at: [0, 0.75, -0.66], rot: [-1.0, 0, 0] }),
        part(geoS(0.17, 10, 8), "#ff8a3d", { at: [0, 0.98, 0.72], s: [1.3, 0.45, 1.2] }),
        part(geoS(0.26, 10, 8), "#f5bf1f", { at: [-0.5, 0.55, 0.05], s: [0.4, 0.75, 1.1] }),
        part(geoS(0.26, 10, 8), "#f5bf1f", { at: [0.5, 0.55, 0.05], s: [0.4, 0.75, 1.1] }),
        part(geoC(0.11, 0.11, 0.5, 10), "#c6f000", { at: [-0.16, 0.75, -0.55] }),
        part(geoC(0.11, 0.11, 0.5, 10), "#c6f000", { at: [0.16, 0.75, -0.55] }),
        ...e.white,
      ],
      "gloss",
      { name: "duck" },
    ),
  );
  root.add(mesh(e.dark, "gloss", { shadow: false, name: "duckEyes" }));
  root.add(mesh([part(new THREE.ConeGeometry(0.09, 0.3, 8), PAL.gold, { at: [-0.16, 0.38, -0.55], rot: [Math.PI, 0, 0], mul: 2.4 }), part(new THREE.ConeGeometry(0.09, 0.3, 8), PAL.gold, { at: [0.16, 0.38, -0.55], rot: [Math.PI, 0, 0], mul: 2.4 })], "neon", { name: "duckFlame" }));
  return { root };
}
/** A tiny rubber duck (thrown by the cannon, rained by the button). */
export function duckling(s = 0.35) {
  const { root } = duck();
  root.scale.setScalar(s);
  root.traverse((o) => o.isMesh && (o.castShadow = false));
  return root;
}

/** The Wobble Portal: an upright neon oval with a swirling disc (a shader), on two little feet. */
export function portal() {
  const root = new THREE.Group();
  root.add(mesh([part(new THREE.TorusGeometry(1.2, 0.15, 10, 40), PAL.magenta, { s: [1, 1.3, 1], at: [0, 1.85, 0], mul: 2.6 })], "neon", { name: "portalRing" }));
  root.add(mesh([part(geoB(0.5, 0.4, 0.6), "#141a12", { at: [-1.1, 0.2, 0] }), part(geoB(0.5, 0.4, 0.6), "#141a12", { at: [1.1, 0.2, 0] }), part(geoB(0.16, 0.5, 0.16), "#141a12", { at: [-1.1, 0.55, 0] }), part(geoB(0.16, 0.5, 0.16), "#141a12", { at: [1.1, 0.55, 0] })], "solid", { name: "portalFeet" }));
  const uniforms = { uTime: { value: 0 }, uA: { value: new THREE.Color(PAL.magenta).multiplyScalar(1.8) }, uB: { value: new THREE.Color(PAL.cyan).multiplyScalar(1.8) } };
  const swirl = new THREE.Mesh(
    new THREE.CircleGeometry(1.12, 40).scale(1, 1.3, 1).translate(0, 1.85, 0),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy - vec2(0.0, 1.85); vP.y /= 1.3; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uA; uniform vec3 uB; varying vec2 vP;
        void main() {
          float r = length(vP) / 1.12;
          float a = atan(vP.y, vP.x);
          float s = sin(a * 3.0 + r * 9.0 - uTime * 3.2) * 0.5 + 0.5;
          vec3 c = mix(uA, uB, s) * (1.1 - r * 0.5) + vec3(1.0) * pow(1.0 - r, 6.0) * 1.5;
          gl_FragColor = vec4(c, (0.55 + 0.4 * s) * smoothstep(1.0, 0.85, r));
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  swirl.material.name = "Neon_portalSwirl";
  swirl.name = "Neon_quirk-portalSwirl";
  root.add(swirl);
  return { root, uniforms };
}

/** The Grumpy Cloud: a puff of six spheres with a face (its brows say how it feels); its rain is particles. */
export function cloud() {
  const root = new THREE.Group();
  const puff = new THREE.Group();
  const p = [];
  for (const [x, y, z, r] of [[0, 0, 0, 0.95], [-0.9, -0.18, 0.05, 0.7], [0.9, -0.15, 0, 0.72], [-0.42, 0.48, -0.1, 0.65], [0.42, 0.45, 0.05, 0.7], [0, -0.36, 0.34, 0.62], [-1.5, -0.3, -0.1, 0.45], [1.5, -0.28, 0, 0.45]]) p.push(part(geoS(r, 14, 10), "#c9c2ec", { at: [x, y, z] }));
  puff.add(mesh(p, "solid", { name: "cloudPuff" }));
  const e = eyeParts(0.08, 0.86, { gap: 0.44, r: 0.13, pupil: 0.065 });
  puff.add(mesh([...e.white, ...e.dark, smile(-0.3, 0.9, 0.11)], "gloss", { shadow: false, name: "cloudFace" }));
  const brows = [];
  for (const sx of [-1, 1]) {
    const b = mesh([part(geoB(0.24, 0.05, 0.05), "#141a12")], "solid", { shadow: false, name: "cloudBrow" });
    b.position.set(sx * 0.22, 0.3, 0.98);
    b.userData.side = sx;
    brows.push(b);
    puff.add(b);
  }
  root.add(puff);
  return { root, puff, brows };
}

// --- silly hats (the Hat-o-Matic's stock), modelled at the Sendling's head (+y up from Attach_Head) ----------------
const HAT_MAKERS = [
  // traffic cone
  () => mesh([part(new THREE.ConeGeometry(0.28, 0.75, 16), "#ff8a3d", { at: [0, 0.42, 0] }), part(geoC(0.2, 0.235, 0.1, 16), "#ffffff", { at: [0, 0.3, 0] }), part(geoB(0.62, 0.06, 0.62), "#ff8a3d", { at: [0, 0.04, 0] })], "gloss", { shadow: false, name: "hat" }),
  // tiny top hat
  () => mesh([part(geoC(0.17, 0.17, 0.32, 16), "#141a12", { at: [0, 0.2, 0] }), part(geoC(0.32, 0.32, 0.03, 18), "#141a12", { at: [0, 0.04, 0] }), part(geoC(0.175, 0.175, 0.06, 16), "#ff2bd6", { at: [0, 0.1, 0] })], "gloss", { shadow: false, name: "hat" }),
  // propeller beanie (its propeller spins: child 1)
  () => {
    const g = new THREE.Group();
    g.add(mesh([part(new THREE.SphereGeometry(0.34, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#00e5ff"), part(new THREE.SphereGeometry(0.345, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#ffd23a", { s: [1, 0.4, 1] }), part(geoC(0.025, 0.025, 0.16, 6), "#141a12", { at: [0, 0.4, 0] })], "gloss", { shadow: false, name: "hat" }));
    const prop = mesh([part(geoB(0.6, 0.02, 0.09), "#ff2448", { at: [0, 0.48, 0] }), part(geoS(0.04, 8, 6), "#ffd23a", { at: [0, 0.49, 0] })], "gloss", { shadow: false, name: "hatSpin" });
    prop.userData.spin = 14;
    g.add(prop);
    return g;
  },
  // a banana, lying across
  () => mesh([part(new THREE.TorusGeometry(0.32, 0.09, 8, 16, Math.PI * 0.9), "#ffd23a", { rot: [0, 0, Math.PI * 1.05], at: [0, 0.38, 0] }), part(geoC(0.03, 0.04, 0.08, 6), "#5a3a1a", { at: [-0.31, 0.42, 0] })], "gloss", { shadow: false, name: "hat" }),
  // a fish (it flops)
  () => {
    const f = mesh([part(geoS(0.22, 14, 10), "#9fe0ff", { s: [1.7, 0.75, 0.5], at: [0, 0.2, 0] }), part(new THREE.ConeGeometry(0.15, 0.22, 4), "#9fe0ff", { rot: [0, 0, Math.PI / 2], at: [-0.45, 0.2, 0] }), part(geoS(0.04, 8, 6), "#140a24", { at: [0.25, 0.25, 0.09] })], "gloss", { shadow: false, name: "hatFlop" });
    f.userData.flop = 1;
    return f;
  },
  // chef's toque
  () => mesh([part(geoC(0.24, 0.22, 0.32, 16), "#ffffff", { at: [0, 0.16, 0] }), part(geoS(0.3, 14, 10), "#ffffff", { at: [0, 0.42, 0], s: [1, 0.7, 1] }), part(geoS(0.17, 10, 8), "#ffffff", { at: [0.17, 0.48, 0] }), part(geoS(0.17, 10, 8), "#ffffff", { at: [-0.17, 0.48, 0] })], "solid", { shadow: false, name: "hat" }),
  // a duckling (it bobs)
  () => {
    const d = duckling(0.32);
    d.userData.bob = 1;
    return d;
  },
  // a birthday cake with a candle
  () => {
    const g = new THREE.Group();
    g.add(mesh([part(geoC(0.26, 0.26, 0.2, 18), "#ff7bd5", { at: [0, 0.1, 0] }), part(geoC(0.27, 0.27, 0.04, 18), "#ffffff", { at: [0, 0.2, 0] }), part(geoC(0.02, 0.02, 0.16, 6), "#9fe0ff", { at: [0, 0.3, 0] })], "gloss", { shadow: false, name: "hat" }));
    g.add(mesh([part(geoS(0.04, 8, 6), PAL.gold, { at: [0, 0.41, 0], s: [1, 1.6, 1], mul: 3 })], "neon", { shadow: false, name: "hatFlame" }));
    return g;
  },
  // a mini Boing Shroom
  () => mesh([part(geoC(0.1, 0.13, 0.16, 12), "#fff4dc", { at: [0, 0.08, 0] }), part(new THREE.SphereGeometry(0.3, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#ff2bd6", { s: [1, 0.6, 1], at: [0, 0.15, 0] }), part(geoS(0.06, 8, 6), PAL.acid, { at: [0.12, 0.3, 0.05] }), part(geoS(0.05, 8, 6), PAL.acid, { at: [-0.1, 0.28, -0.08] })], "gloss", { shadow: false, name: "hat" }),
  // a tiny flying saucer with a beam
  () => {
    const g = new THREE.Group();
    g.add(mesh([part(geoS(0.36, 16, 8), "#c8c4e8", { s: [1, 0.25, 1], at: [0, 0.32, 0] }), part(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), "#9fe0ff", { at: [0, 0.38, 0] })], "metal", { shadow: false, name: "hat" }));
    g.add(mesh([part(new THREE.TorusGeometry(0.35, 0.025, 6, 22), PAL.acid, { rot: [Math.PI / 2, 0, 0], at: [0, 0.32, 0], mul: 2.5 })], "neon", { shadow: false, name: "hatGlow" }));
    g.userData.hover = 1;
    return g;
  },
];
export const HAT_COUNT = HAT_MAKERS.length;
/** A silly hat by index (0 … HAT_COUNT-1). */
export function makeHat(i) {
  const g = new THREE.Group();
  g.add(HAT_MAKERS[((i % HAT_COUNT) + HAT_COUNT) % HAT_COUNT]());
  g.name = "quirk-hat";
  return g;
}
