// The door-side toys' models (front-words.js), built like the quirks' (quirk-models.js): painted primitives merged per
// finish, origin at the feet, facing +Z, metres. Each returns { root, still, ... }: `still` is the list of meshes that
// never move (the core merges a whole island's into a few draw calls), the rest are the named moving parts.
import * as THREE from "three";
import { PAL } from "../mats.js";
import { mesh, part } from "./quirk-models.js";

const geoS = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const geoC = (rt, rb, h, n = 14) => new THREE.CylinderGeometry(rt, rb, h, n);
const geoB = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const INK = "#141a12", WOOD = "#8a5a36", WOOD2 = "#6a4226", IRON = "#2c3340", CREAM = "#f2ead2";

/** Two glossy eyes and pupils facing +z at (0, y, z), `gap` apart. */
function eyes(y, z, gap = 0.16, r = 0.07) {
  const w = [], d = [];
  for (const sx of [-1, 1]) {
    w.push(part(geoS(r, 10, 8), "#ffffff", { at: [sx * gap * 0.5, y, z], s: [1, 1.1, 0.7] }));
    d.push(part(geoS(r * 0.5, 8, 6), "#140a24", { at: [sx * gap * 0.5, y, z + r * 0.55] }));
  }
  return [...w, ...d];
}
/** An instanced copy of a merged part list (the geometry and material made once per key, shared by every toy). */
const SHARED = new Map();
function inst(key, make, kind, n, name) {
  if (!SHARED.has(key)) {
    const m = mesh(make(), kind, { shadow: false, name });
    SHARED.set(key, { geometry: m.geometry, material: m.material });
  }
  const { geometry, material } = SHARED.get(key);
  const im = new THREE.InstancedMesh(geometry, material, n);
  im.name = name;
  im.count = 0;
  im.frustumCulled = false;
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
  return im;
}
const group = (...meshes) => {
  const root = new THREE.Group();
  for (const m of meshes) root.add(m);
  return root;
};

/** A door bell on a post: the bell swings (`bell`, pivot at the bracket). */
export function bell(color = PAL.gold) {
  const post = mesh([part(geoC(0.08, 0.1, 2.5, 10), IRON, { at: [0, 1.25, 0] }), part(geoC(0.32, 0.38, 0.12, 14), INK, { at: [0, 0.06, 0] }), part(geoB(0.7, 0.08, 0.08), IRON, { at: [0.3, 2.42, 0] }), part(geoS(0.1, 8, 6), color, { at: [0, 2.56, 0] })], "gloss", { name: "bellPost" });
  const bellG = new THREE.Group();
  bellG.name = "bell";
  bellG.position.set(0.6, 2.36, 0);
  bellG.add(mesh([part(geoC(0.12, 0.3, 0.42, 16), color, { at: [0, -0.24, 0] }), part(new THREE.TorusGeometry(0.3, 0.03, 6, 16), color, { rot: [Math.PI / 2, 0, 0], at: [0, -0.45, 0] }), part(geoS(0.07, 8, 6), INK, { at: [0, -0.5, 0] }), part(geoC(0.02, 0.02, 0.5, 6), CREAM, { at: [0, -0.7, 0] })], "gloss", { name: "bellBody" }));
  return { root: group(post, bellG), still: [post], bell: bellG };
}

/** A park bench, 1.8 m wide: slats on iron legs, seat at 0.48 m. */
export function bench() {
  const p = [];
  for (let i = 0; i < 3; i++) p.push(part(geoB(1.8, 0.06, 0.14), WOOD, { at: [0, 0.48, -0.16 + i * 0.16] }));
  for (let i = 0; i < 2; i++) p.push(part(geoB(1.8, 0.14, 0.05), WOOD, { at: [0, 0.72 + i * 0.2, -0.3], rot: [-0.18, 0, 0] }));
  const legs = [];
  for (const sx of [-0.78, 0.78]) legs.push(part(geoB(0.07, 0.48, 0.5), IRON, { at: [sx, 0.24, 0] }), part(geoB(0.07, 0.5, 0.07), IRON, { at: [sx, 0.78, -0.32], rot: [-0.18, 0, 0] }), part(geoB(0.07, 0.06, 0.42), IRON, { at: [sx, 0.62, 0.02] }));
  const a = mesh(p, "solid", { name: "benchWood" }), b = mesh(legs, "gloss", { name: "benchIron" });
  // the sparrows that come to it (instanced: three), facing +z, origin at their feet; and the crumbs you throw them
  const birds = inst("bird", () => [part(geoS(0.07, 10, 8), "#8a6a4a", { at: [0, 0.075, -0.01], s: [0.85, 0.8, 1.25] }), part(geoS(0.045, 8, 6), "#6a4a32", { at: [0, 0.135, 0.06] }), part(geoS(0.03, 8, 6), "#f2e2c8", { at: [0, 0.06, 0.05], s: [1, 0.8, 0.8] }), part(new THREE.ConeGeometry(0.014, 0.04, 6), "#ffb340", { at: [0, 0.132, 0.115], rot: [Math.PI / 2, 0, 0] }), part(geoS(0.011, 6, 5), INK, { at: [-0.03, 0.148, 0.085] }), part(geoS(0.011, 6, 5), INK, { at: [0.03, 0.148, 0.085] }), part(geoB(0.06, 0.012, 0.09), "#5a3c26", { at: [0, 0.07, -0.12], rot: [0.3, 0, 0] })], "solid", 3, "benchBirds");
  const crumbs = inst("crumb", () => [part(geoB(0.03, 0.02, 0.025), "#e8c890", {})], "solid", 10, "benchCrumbs");
  return { root: group(a, b, birds, crumbs), still: [a, b], birds, crumbs };
}

/** A vending kiosk: a box with a glowing window and a chute; `item` pops out of the chute when it dispenses. */
export function kiosk(color = PAL.lime) {
  const body = mesh([part(geoB(1.1, 1.95, 0.8), color, { at: [0, 0.975, 0] }), part(geoB(1.2, 0.14, 0.9), INK, { at: [0, 2.02, 0] }), part(geoB(0.86, 0.12, 0.1), INK, { at: [0, 0.42, 0.41] }), part(geoB(0.16, 0.28, 0.06), "#d7d7e0", { at: [0.36, 1.08, 0.42] }), part(geoB(0.9, 0.08, 0.06), "#ffffff", { at: [0, 1.82, 0.42] })], "solid", { name: "kioskBody" });
  const glow = mesh([part(geoB(0.62, 0.72, 0.04), "#ffe9a8", { at: [-0.12, 1.3, 0.41], mul: 1.4 }), part(geoB(1.12, 0.05, 0.05), color, { at: [0, 1.98, 0.43], mul: 2.2 })], "neon", { shadow: false, name: "kioskGlow" });
  // the capsule: two halves that come apart when it opens (`low`, `cap`: the cap's tint is the capsule's colour)
  const item = new THREE.Group();
  item.name = "item";
  const low = mesh([part(new THREE.SphereGeometry(0.14, 12, 9, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), "#ffffff", { s: [1, 1.25, 1] })], "gloss", { name: "kioskLow", shadow: false });
  const cap = mesh([part(new THREE.SphereGeometry(0.142, 12, 9, 0, Math.PI * 2, 0, Math.PI / 2), "#ffffff", { s: [1, 1.25, 1] })], "gloss", { name: "kioskCap", shadow: false });
  cap.material = cap.material.clone(); // (its own colour: pink, or gold for the day's first)
  cap.material.color.set(PAL.magenta);
  item.add(low, cap);
  item.visible = false;
  return { root: group(body, glow, item), still: [body, glow], item, low, cap };
}

/** A noticeboard's notes: [x, y (the note's middle), tilt, colour]. */
export const BOARD_NOTES = [[-0.55, 1.6, 0.06, CREAM], [-0.1, 1.35, -0.05, "#ffd27a"], [0.4, 1.62, 0.04, "#9fe0ff"], [0.55, 1.22, -0.08, "#ffb3e6"], [-0.5, 1.15, 0.05, CREAM]];
/** A noticeboard: a cork board on two posts with pinned notes and a neon header. */
export function board() {
  const wood = mesh([part(geoB(0.1, 2.1, 0.1), WOOD2, { at: [-0.85, 1.05, 0] }), part(geoB(0.1, 2.1, 0.1), WOOD2, { at: [0.85, 1.05, 0] }), part(geoB(1.7, 1.0, 0.08), "#b98a5a", { at: [0, 1.45, 0.02] }), part(geoB(1.86, 0.12, 0.3), INK, { at: [0, 2.06, 0.05] })], "solid", { name: "boardWood" });
  // the notes hang from their pins and stir in the breeze (`notes`, instanced, origin at the pin); the pins stay put
  const pins = [];
  for (const [x, y] of BOARD_NOTES) pins.push(part(geoS(0.025, 6, 5), PAL.magenta, { at: [x, y + 0.13, 0.08] }));
  const n = mesh(pins, "solid", { name: "boardPins" });
  const notes = inst("note", () => [part(geoB(0.42, 0.34, 0.01), "#ffffff", { at: [0, -0.15, 0] })], "solid", BOARD_NOTES.length, "boardNotes");
  BOARD_NOTES.forEach(([, , , col], i) => notes.setColorAt(i, new THREE.Color(col)));
  // the one you take: it lifts off the board and flies to you (`flyer`)
  const flyer = mesh([part(geoB(0.42, 0.34, 0.01), CREAM, {})], "solid", { name: "boardFlyer", shadow: false });
  flyer.visible = false;
  const neon = mesh([part(geoB(1.5, 0.05, 0.04), PAL.acid, { at: [0, 2.06, 0.21], mul: 2.2 })], "neon", { shadow: false, name: "boardNeon" });
  return { root: group(wood, n, notes, flyer, neon), still: [wood, n, neon], notes, flyer };
}

export const BUSKER_MAX = 7, BUSKER_COINS = 14;
// the props each act juggles (white parts take each prop's colour)
const heart = () => {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.08);
  sh.bezierCurveTo(-0.1, 0, -0.1, 0.08, -0.05, 0.08);
  sh.bezierCurveTo(-0.02, 0.08, 0, 0.06, 0, 0.04);
  sh.bezierCurveTo(0, 0.06, 0.02, 0.08, 0.05, 0.08);
  sh.bezierCurveTo(0.1, 0.08, 0.1, 0, 0, -0.08);
  return new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -0.02);
};
const PROPS = {
  balls: [part(geoS(0.09, 10, 8), "#ffffff", {})],
  hearts: [part(heart(), "#ffffff", { s: 1.2 })],
  trophies: [part(new THREE.LatheGeometry([[0, 0], [0.05, 0], [0.05, 0.015], [0.015, 0.03], [0.015, 0.07], [0.07, 0.1], [0.075, 0.17], [0, 0.17]].map(([x, y]) => new THREE.Vector2(x, y)), 10), "#ffffff", { at: [0, -0.085, 0] }), part(new THREE.TorusGeometry(0.03, 0.008, 5, 8, Math.PI), "#ffffff", { at: [0.075, 0.03, 0], rot: [0, 0, -Math.PI / 2] }), part(new THREE.TorusGeometry(0.03, 0.008, 5, 8, Math.PI), "#ffffff", { at: [-0.075, 0.03, 0], rot: [0, 0, Math.PI / 2] })],
  clocks: [part(geoC(0.09, 0.09, 0.03, 16), "#ffffff", { rot: [Math.PI / 2, 0, 0] }), part(geoB(0.012, 0.06, 0.01), INK, { at: [0, 0.025, 0.02] }), part(geoB(0.045, 0.012, 0.01), INK, { at: [0.02, 0, 0.02] })],
  speech: [part(geoB(0.18, 0.12, 0.04), "#ffffff", {}), part(new THREE.ConeGeometry(0.03, 0.05, 4), "#ffffff", { at: [-0.04, -0.075, 0], rot: [0, 0, Math.PI] })],
  lute: [part(geoS(0.035, 8, 6), "#ffffff", { at: [0, -0.06, 0], s: [1.2, 1, 0.8] }), part(geoB(0.012, 0.15, 0.012), "#ffffff", { at: [0.03, 0.015, 0] }), part(geoB(0.05, 0.02, 0.012), "#ffffff", { at: [0.05, 0.085, 0], rot: [0, 0, -0.4] })],
};
/** A busker's crate with a hat out for tips: the busker (a Sendling: front-kinds.js) stands in `body`, three balls fly (`balls`, instanced). */
export function busker(color = PAL.magenta, act = "balls") {
  const crate = mesh([part(geoB(0.9, 0.42, 0.7), WOOD, { at: [0, 0.21, 0] }), part(geoC(0.2, 0.22, 0.12, 14), INK, { at: [0.75, 0.06, 0.55] }), part(geoC(0.32, 0.32, 0.02, 16), INK, { at: [0.75, 0.01, 0.55] }), part(geoC(0.05, 0.05, 0.02, 8), PAL.gold, { at: [0.72, 0.13, 0.52] })], "solid", { name: "buskerCrate" });
  const body = new THREE.Group();
  body.name = "body";
  body.position.y = 0.42;
  // (the busker themself: a real Sendling in a top hat, front-kinds.js, standing in `body`)
  // what they juggle (`balls`: up to BUSKER_MAX, the act's own props) and the coins in their hat (`coins`)
  const balls = inst(`prop:${act}`, () => PROPS[act] ?? PROPS.balls, "gloss", BUSKER_MAX, "balls");
  const coins = inst("coin", () => [part(geoC(0.05, 0.05, 0.012, 12), PAL.gold, {})], "gloss", BUSKER_COINS, "buskerCoins");
  return { root: group(crate, body, balls, coins), still: [crate], body, balls, coins };
}

/** A pup that sits by the door: the whole pup hops (`pup`) and its tail wags (`tail`). */
export function pup(color = "#e8b46a") {
  const pupG = new THREE.Group();
  pupG.name = "pup";
  const dark = new THREE.Color(color).multiplyScalar(0.6).getStyle();
  pupG.add(mesh([part(geoS(0.3, 14, 10), color, { at: [0, 0.34, -0.05], s: [0.9, 0.9, 1.25] }), part(geoS(0.24, 14, 10), color, { at: [0, 0.68, 0.22] }), part(geoS(0.11, 10, 8), CREAM, { at: [0, 0.62, 0.42], s: [1, 0.8, 1] }), part(geoS(0.04, 8, 6), INK, { at: [0, 0.66, 0.52] }), part(geoS(0.09, 8, 6), dark, { at: [-0.18, 0.86, 0.18], s: [0.7, 1.4, 0.5], rot: [0, 0, 0.5] }), part(geoS(0.09, 8, 6), dark, { at: [0.18, 0.86, 0.18], s: [0.7, 1.4, 0.5], rot: [0, 0, -0.5] }), ...[-0.13, 0.13].flatMap((x) => [part(geoC(0.06, 0.07, 0.26, 8), color, { at: [x, 0.13, 0.18] }), part(geoC(0.06, 0.07, 0.2, 8), color, { at: [x, 0.1, -0.25] })]), ...eyes(0.76, 0.4, 0.15, 0.055)], "solid", { name: "pupBody" }));
  const tail = new THREE.Group();
  tail.name = "tail";
  tail.position.set(0, 0.42, -0.42);
  tail.add(mesh([part(geoC(0.035, 0.05, 0.32, 8), color, { at: [0, 0.14, -0.04], rot: [-0.5, 0, 0] })], "solid", { name: "pupTail" }));
  pupG.add(tail);
  const bowl = mesh([part(geoC(0.2, 0.16, 0.1, 14), PAL.magenta, { at: [0.55, 0.05, 0.25] })], "gloss", { name: "pupBowl" });
  // its ball (`ball`, for fetch: in the root's frame, or in the pup's mouth)
  const ball = mesh([part(geoS(0.07, 10, 8), "#c6f000", {}), part(new THREE.TorusGeometry(0.07, 0.008, 4, 14), "#ffffff", { rot: [0, 0.6, 0] })], "gloss", { name: "pupBall", shadow: false });
  ball.visible = false;
  return { root: group(pupG, bowl, ball), still: [bowl], pup: pupG, tail, ball };
}

/** An arcade cabinet: a tall box with a glowing screen, marquee and a stick. */
export function arcade(color = "#7a3cff") {
  const body = mesh([part(geoB(0.9, 1.9, 0.75), color, { at: [0, 0.95, 0] }), part(geoB(0.94, 0.3, 0.5), INK, { at: [0, 1.0, 0.36], rot: [-0.35, 0, 0] }), part(geoC(0.03, 0.03, 0.18, 8), INK, { at: [-0.18, 1.18, 0.5] }), part(geoS(0.06, 8, 6), PAL.magenta, { at: [-0.18, 1.28, 0.5] }), part(geoC(0.05, 0.05, 0.03, 10), PAL.gold, { at: [0.12, 1.14, 0.5], rot: [-0.35 + Math.PI / 2, 0, 0] }), part(geoC(0.05, 0.05, 0.03, 10), PAL.cyan, { at: [0.26, 1.14, 0.5], rot: [-0.35 + Math.PI / 2, 0, 0] })], "solid", { name: "arcadeBody" });
  const glow = mesh([part(geoB(0.7, 0.52, 0.03), "#3ad7ff", { at: [0, 1.5, 0.38], rot: [-0.12, 0, 0], mul: 1.3 }), part(geoB(0.9, 0.22, 0.03), PAL.acid, { at: [0, 1.98, 0.36], mul: 2 })], "neon", { shadow: false, name: "arcadeGlow" });
  // the screen's picture (`screen`: front-kinds.js draws the game on it while you're near; hidden till then)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.46), new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }));
  screen.name = "arcadeScreen";
  screen.position.set(0, 1.5, 0.398);
  screen.rotation.x = -0.12;
  screen.visible = false;
  return { root: group(body, glow, screen), still: [body, glow], screen };
}

/** A strength striker: a pad, a mallet, a tall scale with a bell on top; the puck (`puck`) slides up it. */
export const STRIKE_TOP = 3.9;
export function striker() {
  const frame = mesh([part(geoB(0.9, 0.16, 0.9), INK, { at: [0, 0.08, 0.5] }), part(geoB(0.5, 0.06, 0.5), PAL.magenta, { at: [0, 0.18, 0.5] }), part(geoB(0.24, 4.2, 0.18), CREAM, { at: [0, 2.1, -0.05] }), part(geoC(0.04, 0.04, 1.0, 8), WOOD, { at: [0.62, 0.5, 0.75], rot: [0, 0, 0.25] }), part(geoB(0.36, 0.2, 0.2), IRON, { at: [0.74, 1.0, 0.75], rot: [0, 0, 0.25] })], "solid", { name: "strikerFrame" });
  const marks = [];
  const C = ["#5a8cff", "#3ad7ff", "#58e6a0", "#c6f000", "#ffb340", "#ff2bd6"];
  for (let i = 0; i < 6; i++) marks.push(part(geoB(0.26, 0.5, 0.02), C[i], { at: [0, 0.6 + i * 0.58, 0.05], mul: 1.6 }));
  const scale = mesh(marks, "neon", { shadow: false, name: "strikerScale" });
  const bellM = mesh([part(geoC(0.12, 0.28, 0.32, 16), PAL.gold, { at: [0, STRIKE_TOP + 0.34, 0] }), part(geoS(0.06, 8, 6), PAL.gold, { at: [0, STRIKE_TOP + 0.54, 0] })], "gloss", { name: "strikerBell" });
  const puck = mesh([part(geoB(0.3, 0.14, 0.12), PAL.magenta, {})], "gloss", { name: "strikerPuck" });
  puck.name = "puck";
  puck.position.set(0, 0.35, 0.1);
  // the scale's lights (`lights`: the first n lit, in the marks' colours) and your best (`best`: a gold tab at its height)
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.52, 0.02), new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }), 6);
  lights.name = "strikerLights";
  for (let i = 0; i < 6; i++) {
    lights.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0.6 + i * 0.58, 0.072));
    lights.setColorAt(i, new THREE.Color(C[i]).multiplyScalar(1.8));
  }
  lights.count = 0;
  lights.frustumCulled = false;
  const best = mesh([part(new THREE.ConeGeometry(0.07, 0.14, 3), PAL.gold, { rot: [0, 0, -Math.PI / 2] })], "gloss", { name: "strikerBest", shadow: false });
  best.position.set(-0.24, 0.35, 0.06);
  best.visible = false;
  return { root: group(frame, scale, bellM, puck, lights, best), still: [frame, scale, bellM], puck, lights, best };
}

export const FRONT_MODELS = { bell, bench, kiosk, board, busker, pup, arcade, striker };
// (the moving parts cast no shadow: each would be drawn again in the shadow pass, and they are small)
for (const [name, make] of Object.entries(FRONT_MODELS))
  FRONT_MODELS[name] = (...a) => {
    const m = make(...a);
    const still = new Set(m.still);
    m.root.traverse((o) => o.isMesh && !still.has(o) && (o.castShadow = false));
    return m;
  };
