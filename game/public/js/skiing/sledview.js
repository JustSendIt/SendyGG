// Send Skiing's sleds as you see them (UNIVERSE.md §4 "Send Skiing"): a bobsled, a skeleton and a luge (sled.js is how
// they move). Each is skinned over its own ribs (a hull, a belly pan, a pod), its paint the rider's own color, on polished steel
// runners, built in the sled's own frame: +z the way it goes, y up, the ice at y 0 under its middle.
// `SEAT` says where its rider goes on it and how they lie (main.js poses the Sendling to it).

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTex, col } from "../racing/build.js";
import { softBox, tube } from "./dressing.js";

const merged = (list) => {
  const g = mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q)));
  for (const q of list) q.dispose();
  return g;
};
const clamp01 = (v) => Math.max(0, Math.min(1, v)), ease = (a, b, v) => { const k = clamp01((v - a) / (b - a)); return k * k * (3 - 2 * k); };
/** A skin drawn over ribs: at(u, v) → [x, y, z], u along it and v round it (0 … 1); out: which way it faces. */
function skin(nu, nv, at, flip = false) {
  const P = [], U = [], I = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) P.push(...at(i / nu, j / nv)), U.push(i / nu, j / nv);
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1; I.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d])); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)), g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** A steel runner: a thin blade, its ends curled up off the ice, from z0 to z1 at x. */
function blade(x, z0, z1, { h = 0.07, curl = 0.09, w = 0.022 } = {}) {
  const s = new THREE.Shape(), c = 0.16;
  s.moveTo(z0, curl), s.quadraticCurveTo(z0 + 0.02, 0, z0 + c, 0), s.lineTo(z1 - c, 0), s.quadraticCurveTo(z1 - 0.02, 0, z1, curl);
  s.lineTo(z1 - 0.03, curl + 0.02), s.quadraticCurveTo(z1 - 0.06, h * 0.75, z1 - c, h), s.lineTo(z0 + c, h), s.quadraticCurveTo(z0 + 0.06, h * 0.75, z0 + 0.03, curl + 0.02), s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2).translate(x, 0, 0);
}

/**
 * Where the rider is on each sled (m, the sled's frame) and how they lie: `lie` the turn about the sled's side axis that
 * lays a standing Sendling down (+ onto its front, head first; − onto its back, feet first; 0 sat up), `at` where its
 * feet's point goes ([x, the sled's top, z for a Sendling of height 1]), `half` how far a lying Sendling's middle is
 * over what it lies on (a Sendling is a barrel a metre through), `back` where a bobsled's pusher stands, `eye` where
 * its rider's eyes are ([up, along]) for the view from them.
 */
export const SEAT = {
  bob: { lie: 0, seated: true, at: [0, 0.34, -0.32], lean: 0.16, half: 0, back: -2.55, eye: [1.5, -0.1] },
  skeleton: { lie: Math.PI / 2, seated: false, at: [0, 0.22, -0.52], lean: 0, half: 0.5, eye: [0.8, 0.95] },
  luge: { lie: -Math.PI / 2, seated: false, at: [0, 0.27, 0.5], lean: 0, half: 0.55, eye: [1.05, -0.7] },
};
/** How far out from its middle each sled's runners are, m. */
export const RUNNERS = { bob: 0.51, skeleton: 0.32, luge: 0.38 };
/** A sled is built at a person's size, then made a Sendling's: [across, up, along]. */
const SIZE = { bob: [1.7, 1.35, 1.1], skeleton: [1.9, 1.4, 1.35], luge: [1.8, 1.4, 1.35] };

// a bobsled's lines, by z (a person's meters): how wide and how high its rim stands, how deep its belly hangs
const BOB = { z0: -1.66, z1: 1.62, half: (z) => 0.37 * (z > 0.3 ? Math.sqrt(Math.max(0, 1 - ((z - 0.3) / 1.33) ** 2.3)) : 1 - 0.1 * ease(-0.9, -1.66, z)), rim: (z) => 0.6 - 0.26 * ease(0.1, 1.62, z) + 0.05 * ease(-1.0, -1.6, z), keel: (z) => 0.12 + 0.2 * ease(0.75, 1.62, z) ** 1.6 + 0.05 * ease(-1.3, -1.66, z) };
// round the belly from one rim to the other: flat-floored, its sides nearly upright (a squared-off oval)
const belly = (z, v, inset = 0) => { const a = (v - 0.5) * Math.PI, w = Math.max(0.004, BOB.half(z) - inset), r = BOB.rim(z), k = BOB.keel(z) + inset, c = Math.cos(a), s = Math.sin(a); return [Math.sign(s) * w * Math.abs(s) ** 0.42, r - (r - k) * Math.max(0, c) ** 0.42, z]; };

/** The paint on a bobsled's side: its rider's color, a sweep of trim, the word and a number. */
function livery(color, trim) {
  const c0 = col(color), night = c0.r * 0.3 + c0.g * 0.6 + c0.b * 0.1 < 0.12, dark = `#${c0.clone().multiplyScalar(night ? 0.55 : 0.28).getHexString()}`; // (a black suit's sled: its word in the trim)
  return canvasTex(1024, 512, (g, w, h) => {
    (g.fillStyle = color), g.fillRect(0, 0, w, h);
    for (const side of [0, 1]) {
      // (v 0 … 0.5 is one side, rim to keel, and 0.5 … 1 the other; u runs tail to nose)
      g.save();
      if (side) g.translate(0, h), g.scale(1, -1);
      (g.fillStyle = dark), g.beginPath(), g.moveTo(0, h * 0.5), g.lineTo(0, h * 0.27), g.quadraticCurveTo(w * 0.6, h * 0.29, w, h * 0.12), g.lineTo(w, h * 0.5), g.fill();
      (g.fillStyle = trim), g.beginPath(), g.moveTo(0, h * 0.27), g.quadraticCurveTo(w * 0.6, h * 0.29, w, h * 0.12), g.lineTo(w, h * 0.155), g.quadraticCurveTo(w * 0.6, h * 0.325, 0, h * 0.3), g.fill();
      g.restore();
      g.save();
      g.translate(w * 0.34, h * (side ? 0.86 : 0.14));
      side ? g.scale(-1, -1) : g.scale(1, 1);
      if (!side) g.scale(1, 1);
      (g.font = "italic 900 92px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.fillStyle = night ? trim : dark), g.fillText("SEND IT", 0, 0);
      g.restore();
    }
  }, { repeat: false });
}

/** The sled of a kind in a rider's colors ({ color, trim }): a group to stand on the ice. `dispose()` frees it. */
export function sledMesh(kind, { color = "#c6f000", trim = "#ffffff" } = {}) {
  const paint = [], shell = [], dark = [], light = [], steel = [];
  if (kind === "bob") {
    const { z0, z1 } = BOB, at = (u) => z0 + (z1 - z0) * (1 - (1 - u) ** 1.35); // (closer ribs at the nose)
    paint.push(skin(56, 36, (u, v) => belly(at(u), v)));
    // the tail, rounded in; the cowl, up over the nose and swept back to the pilot's lip
    shell.push(skin(6, 36, (u, v) => { const [x, y] = belly(z0, v), m = BOB.keel(z0) + (BOB.rim(z0) - BOB.keel(z0)) * 0.55, k = 1 - u; return [x * k, m + (y - m) * k, z0 - 0.07 * Math.sqrt(1 - k * k)]; }, true));
    const crown = (z) => 0.2 * ease(1.66, 0.62, z) + 0.05 * ease(0.62, 0.16, z), lip = 0.12;
    const cowl = (z, v, d = 0) => { const a = v * Math.PI, w = BOB.half(z); return [-Math.cos(a) * w, BOB.rim(z) + crown(z) * Math.sin(a) ** 0.75 - d, z]; };
    shell.push(skin(40, 24, (u, v) => { const z = lip + (z1 - lip) * u; return cowl(z - 0.16 * Math.sin(v * Math.PI) * (1 - u) ** 3, v); }));
    // two stripes over the nose, from the lip to its tip
    for (const [a, b] of [[0.41, 0.475], [0.525, 0.59]]) light.push(skin(40, 4, (u, v) => { const z = lip + (z1 - 0.12 - lip) * u, w = a + (b - a) * v; return cowl(z - 0.16 * Math.sin(w * Math.PI) * (1 - u) ** 3, w, -0.005); }));
    dark.push(skin(24, 24, (u, v) => cowl(lip + 0.02 + 1.1 * u - 0.16 * Math.sin(v * Math.PI) * (1 - u) ** 3, v, 0.02), true));
    // inside: a dark tub, a rolled edge all the way round it, the seats' pads
    dark.push(skin(40, 28, (u, v) => belly(z0 + 0.03 + (1.0 - z0) * u, v, 0.03), true));
    const edge = [];
    for (let k = 0; k <= 16; k++) { const z = lip + (z0 - lip) * (k / 16); edge.push([BOB.half(z), BOB.rim(z), z]); }
    for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; edge.push([Math.cos(a) * BOB.half(z0), BOB.rim(z0), z0 - 0.05 * Math.sin(a)]); }
    for (let k = 16; k >= 0; k--) { const z = lip + (z0 - lip) * (k / 16); edge.push([-BOB.half(z), BOB.rim(z), z]); }
    light.push(tube(edge, 0.021, 110, 8));
    const brow = [];
    for (let k = 0; k <= 20; k++) brow.push(cowl(lip - 0.16 * Math.sin((k / 20) * Math.PI), k / 20));
    light.push(tube(brow, 0.019, 40, 8));
    for (const z of [-0.55, -1.2]) dark.push(softBox(0.5, 0.1, 0.42, 0.04).translate(0, 0.22, z));
    for (const [a, b] of [[0.42, 1.16], [-1.36, -0.5]]) {
      for (const s of [-1, 1]) {
        steel.push(blade(s * 0.3, a, b));
        // the axle's housing between hull and runner, and the bumper out beside it
        dark.push(softBox(0.09, 0.13, 0.42, 0.035).translate(s * 0.29, 0.125, (a + b) / 2));
        dark.push(tube([[s * 0.32, 0.2, (a + b) / 2 - 0.26], [s * 0.45, 0.215, (a + b) / 2 - 0.2], [s * 0.45, 0.215, (a + b) / 2 + 0.2], [s * 0.32, 0.2, (a + b) / 2 + 0.26]], 0.024, 26, 10));
      }
      steel.push(tube([[-0.3, 0.12, (a + b) / 2], [0, 0.135, (a + b) / 2], [0.3, 0.12, (a + b) / 2]], 0.026, 12, 10));
    }
    // the push bars: one out each side, two handles at the tail
    for (const s of [-1, 1]) {
      steel.push(tube([[s * 0.33, 0.52, -1.3], [s * 0.36, 0.7, -1.32], [s * 0.4, 0.79, -1.33], [s * 0.6, 0.8, -1.34]], 0.017, 26, 10));
      dark.push(tube([[s * 0.46, 0.8, -1.336], [s * 0.61, 0.8, -1.34]], 0.024, 4, 10));
      steel.push(tube([[s * 0.2, 0.5, -1.68], [s * 0.2, 0.74, -1.74], [s * 0.2, 0.8, -1.84]], 0.017, 16, 10));
      dark.push(tube([[s * 0.2, 0.775, -1.78], [s * 0.2, 0.81, -1.87]], 0.024, 4, 10));
    }
  } else if (kind === "skeleton") {
    // a belly pan curved up at both ends, a pad to lie on, a saddle's handles each side, bumpers at its corners
    const pan = (u, v, up) => { const z = -0.52 + 1.04 * u, w = 0.2 * (1 - 0.22 * Math.abs(2 * u - 1) ** 3), x = (v * 2 - 1) * w; return [x, 0.12 + up + 0.035 * Math.abs(2 * u - 1) ** 3 + 0.03 * (x / 0.2) ** 4, z]; };
    shell.push(skin(28, 14, (u, v) => pan(u, v, 0.034)), skin(28, 14, (u, v) => pan(u, v, 0), true));
    for (const s of [0, 1]) shell.push(skin(28, 2, (u, v) => { const p = pan(u, s, 0.034 * v); return p; }, !s));
    for (const s of [0, 1]) shell.push(skin(2, 14, (u, v) => pan(s, v, 0.034 * u), Boolean(s)));
    light.push(skin(24, 12, (u, v) => { const [x, y, z] = pan(0.1 + 0.8 * u, 0.12 + 0.76 * v, 0.036); return [x, y + 0.016 * Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v)), z]; }));
    for (const s of [-1, 1]) {
      steel.push(tube([[s * 0.165, 0.13, -0.58], [s * 0.17, 0.04, -0.5], [s * 0.17, 0.018, -0.36], [s * 0.17, 0.018, 0.36], [s * 0.17, 0.04, 0.5], [s * 0.165, 0.13, 0.58]], 0.017, 60, 10));
      for (const z of [-0.33, 0.33]) steel.push(tube([[s * 0.17, 0.03, z], [s * 0.16, 0.13, z * 0.96]], 0.015, 6, 8));
      steel.push(tube([[s * 0.19, 0.14, -0.24], [s * 0.225, 0.2, -0.2], [s * 0.23, 0.225, -0.05], [s * 0.225, 0.2, 0.12], [s * 0.19, 0.14, 0.17]], 0.012, 30, 8));
      dark.push(tube([[s * 0.229, 0.217, -0.13], [s * 0.23, 0.225, -0.05], [s * 0.227, 0.212, 0.05]], 0.017, 12, 10));
      for (const e of [-1, 1]) dark.push(new THREE.CapsuleGeometry(0.03, 0.1, 6, 12).rotateX(Math.PI / 2).translate(s * 0.215, 0.165, e * 0.44));
    }
  } else {
    // a pod shaped to a back, low and swept up behind the shoulders, on two bridges over the runners (kufens), whose
    // noses curl up ahead for the feet to steer
    const pod = (u, v, d) => { const z = -0.82 + 1.14 * u, w = 0.215 * (0.86 + 0.14 * Math.sin(u * Math.PI)) * (1 - 0.35 * ease(0.86, 1, u)), x = (v * 2 - 1) * w; return [x, 0.155 + 0.15 * ease(0.32, 0, u) + 0.05 * (x / 0.215) ** 2 + 0.03 * ease(0.8, 1, u) - d, z]; };
    shell.push(skin(32, 16, (u, v) => pod(u, v, 0)), skin(32, 16, (u, v) => pod(u, v, 0.028), true));
    for (const s of [0, 1]) shell.push(skin(32, 2, (u, v) => pod(u, s, 0.028 * (1 - v)), !s)), shell.push(skin(2, 16, (u, v) => pod(s, v, 0.028 * (1 - u)), Boolean(s)));
    light.push(skin(24, 12, (u, v) => { const [x, y, z] = pod(0.08 + 0.78 * u, 0.14 + 0.72 * v, 0); return [x, y + 0.012 * Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v)), z]; }));
    for (const s of [-1, 1]) {
      const run = [[s * 0.2, 0.05, -0.62], [s * 0.21, 0.04, -0.4], [s * 0.212, 0.04, 0.2], [s * 0.21, 0.07, 0.42], [s * 0.2, 0.17, 0.6], [s * 0.19, 0.29, 0.7]];
      dark.push(tube(run, 0.026, 60, 10));
      steel.push(blade(s * 0.212, -0.62, 0.42, { h: 0.035, curl: 0.03, w: 0.014 }));
    }
    for (const z of [0.16, -0.42]) steel.push(tube([[-0.21, 0.05, z], [-0.17, 0.125, z], [0, 0.14, z], [0.17, 0.125, z], [0.21, 0.05, z]], 0.016, 30, 10));
    for (const s of [-1, 1]) dark.push(tube([[s * 0.17, 0.15, -0.3], [s * 0.245, 0.19, -0.26], [s * 0.245, 0.19, -0.12], [s * 0.17, 0.15, -0.08]], 0.013, 24, 8));
  }
  const g = new THREE.Group(), trash = [];
  const add = (list, o) => {
    if (!list.length) return;
    const geo = merged(list).scale(...(SIZE[kind] ?? SIZE.bob)), mat = new THREE.MeshPhysicalMaterial(o), m = new THREE.Mesh(geo, mat);
    // (scaled: its faces' ways put right)
    m.castShadow = m.receiveShadow = true;
    trash.push(geo, mat), g.add(m);
  };
  const lacquer = { roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.15 };
  if (paint.length) { const map = livery(color, trim); trash.push(map), add(paint, { ...lacquer, map }); }
  add(shell, { color, ...lacquer });
  add(light, { color: trim, roughness: 0.55 });
  add(dark, { color: "#14181f", roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide });
  add(steel, { color: "#c9d2db", roughness: 0.24, metalness: 0.95 });
  g.name = `sled:${kind}`;
  g.userData.dispose = () => trash.forEach((q) => q.dispose());
  return g;
}
