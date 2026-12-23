// What carries you down to Send Royale's island (UNIVERSE.md §4 "Send Royale"), drawn: the rocket ship everyone rides
// (a riveted white hull, green fins, a teak deck inside the Palace's balustrade, a crystal bridge ribbed in gold, a burn
// that flows) and the glider (panels of sailcloth that belly in the wind, on gold spars and wires).
//
//   buildRocket({ low }) → Group, its nose along +z; userData.burn(t)      buildGlider({ low }) → Group over a Sendling's head
//   buildFlock(n) → an InstancedMesh of gliders, everyone else's
//   gather(D, { low }) → a dresser's parts (poi-dress.js) as few meshes as its finishes
import * as THREE from "three";
import { canvasTex } from "../../racing/build.js";
import { crystalMaterial } from "../palace.js";
import { dresser, words } from "./poi-dress.js";
import { fuse } from "./placed.js";
import { DROP } from "./rules.js";
import { faced, finish, turned } from "./solids.js";

const PI = Math.PI, WHITE = "#eeebe3", GOLD = "#e2b65a", LIME = "#c6f000", GREEN = "#137a35", DARK = "#2a2f34";
const fins = new Map();
const finFor = (k, low) => { const id = `${k}:${low}`; return fins.get(id) ?? fins.set(id, k === "crystal" ? Object.assign(crystalMaterial(), { transparent: true, opacity: 0.82, side: THREE.DoubleSide }) : finish(k, { low })).get(id); };
const bare = () => dresser({ boxes: [], posts: [], marks: { shapes: [], pads: [] } }, { phone: false });

/** A dresser's parts as meshes, one a finish, and its signs. */
export function gather(D, { low = false, into = new THREE.Group(), cast = false } = {}) {
  const by = new Map();
  for (const [fin, g] of D.parts) (by.get(fin) ?? by.set(fin, []).get(fin)).push(g);
  for (const [fin, list] of by) {
    const m = new THREE.Mesh(fuse(list), finFor(fin, low));
    (m.name = `royale-${fin}`), (m.castShadow = cast && !m.material.transparent && !m.material.isMeshBasicMaterial), (m.receiveShadow = cast), into.add(m);
    if (m.material.transparent) m.renderOrder = 2;
  }
  for (const S of D.signs) {
    const [w, h] = S.size, k = S.px / Math.max(w, h), map = canvasTex(Math.round(w * k), Math.round(h * k), S.draw, { repeat: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.02, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.position.set(...S.at), m.rotation.set(...S.rot), into.add(m);
  }
  return into;
}

/** The burn: gas pouring out of the bells, white at the throat, its edges lost in the air (never a cone with a rim). */
function plume() {
  const g = turned([[2.2, 0], [2.9, 1.6], [3.3, 5], [3.1, 10], [2.3, 17], [1.1, 25], [0.05, 32]], 40), U = { uT: { value: 0 } };
  const m = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: "varying vec3 vN, vV, vL; void main() { vL = position; vec4 w = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -w.xyz; gl_Position = projectionMatrix * w; }",
    fragmentShader: /* glsl */ `uniform float uT; varying vec3 vN, vV, vL;
      float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-8)), v = vV * inversesqrt(max(dot(vV, vV), 1e-8));
        float k = clamp(vL.y / 32.0, 0.0, 1.0), face = clamp(abs(dot(n, v)), 0.0, 1.0), soft = smoothstep(0.02, 0.75, face), q = n3(vec3(vL.x * 1.3, vL.y * 0.35 - uT * 16.0, vL.z * 1.3)) * 0.6 + n3(vec3(vL.x * 3.1, vL.y * 0.9 - uT * 31.0, vL.z * 3.1)) * 0.4;
        float knots = 1.0 + 0.5 * pow(clamp(0.5 + 0.5 * cos(vL.y * 1.35), 0.0, 1.0), 6.0) * (1.0 - smoothstep(0.1, 0.5, k)), a = soft * (1.0 - smoothstep(0.3, 1.0, k + 0.4 * (q - 0.5))) * (0.55 + 0.7 * q) * knots;
        vec3 c = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.66, 0.2), smoothstep(0.02, 0.28, k)); c = mix(c, vec3(1.0, 0.3, 0.05), smoothstep(0.22, 0.7, k));
        gl_FragColor = vec4(min(c * (2.6 - 1.8 * k), vec3(4.0)), clamp(a * 0.62, 0.0, 1.0));
      }`,
  });
  const p = new THREE.Mesh(g, m), core = new THREE.Mesh(g, m);
  p.rotation.x = core.rotation.x = -PI / 2, core.scale.set(0.45, 0.62, 0.45);
  const o = new THREE.Group();
  (o.name = "burn"), o.add(p, core);
  return { o, U };
}

/** The rocket ship: 48 m nose to tail along +z, its deck on top (DROP.deckY over its middle, where the server has you). */
export function buildRocket({ low = false } = {}) {
  const D = bare(), Y = DROP.deckY, turn = { rot: [PI / 2, 0, 0] }, S = low ? 36 : 72; // (turned along y, laid along z)
  const hull = [[4.4, -17], [5.2, -16.4], [5.62, -14.5], [5.78, -10], [5.78, 5], [5.6, 11], [5.1, 16.4], [4.2, 20.8], [3.0, 24.2], [2.2, 25.8]], at = (z) => { const i = Math.max(1, hull.findIndex((p) => p[1] >= z)), [r0, z0] = hull[i - 1], [r1, z1] = hull[i]; return r0 + ((r1 - r0) * (z - z0)) / (z1 - z0); };
  D.turn("painted", WHITE, [0, 0, 0], hull, { ...turn, seg: S });
  D.turn("gold", GOLD, [0, 0, 0], [[2.24, 25.7], [2.26, 26], [1.5, 27.2], [0.72, 28], [0.3, 28.3], [0.16, 29.6], [0.05, 30.6], [0, 30.7]], { ...turn, seg: S });
  for (const [z0, z1, c] of [[-13.4, -12, GREEN], [-11.8, -11.4, LIME], [14.2, 15.4, GREEN], [15.6, 16, LIME]]) D.turn("painted", c, [0, 0, 0], [[at(z0) + 0.004, z0], [at(z0) + 0.035, z0 + 0.02], [at(z1) + 0.035, z1 - 0.02], [at(z1) + 0.004, z1]], { ...turn, seg: S });
  for (const z of [-15.6, -8, -2, 4, 10, 18.6]) D.turn(z === -15.6 || z === 18.6 ? "gold" : "painted", z === -15.6 || z === 18.6 ? GOLD : "#c4c1b8", [0, 0, 0], [[at(z) - 0.02, z - 0.09], [at(z) + 0.055, z - 0.05], [at(z) + 0.055, z + 0.05], [at(z) - 0.02, z + 0.09]], { ...turn, seg: S });
  for (let k = 0; k < 14; k++) { const a = (k / 14) * PI * 2 + 0.22, line = []; for (let z = -16; z <= 25; z += 2.05) line.push([Math.cos(a) * (at(z) + 0.004), Math.sin(a) * (at(z) + 0.004), z]); D.tube("painted", "#b7b4ab", line, 0.022, { sides: 5 }); }
  // the fins: swept, thick at the root, a lime edge
  for (let k = 0; k < 4; k++) {
    const g = new THREE.ExtrudeGeometry(D.shape([[4.9, -5.5], [7.2, -10.2, 5.7, -8.4], [10.9, -17.4], [11.2, -20.6, 11.4, -19.4], [9.7, -20.9, 10.6, -21.1], [4.9, -16.2, 6.4, -18]]), { depth: 0.36, bevelThickness: 0.14, bevelSize: 0.16, bevelSegments: low ? 1 : 3, curveSegments: 10 }).translate(0, 0, -0.18);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    const a = (k / 4) * PI * 2 + PI / 4;
    D.put("painted", GREEN, g, null, [0, 0, a]);
    const c = Math.cos(a), s = Math.sin(a), edge = (r, z) => [-s * r, c * r, z];
    D.tube("painted", LIME, [edge(5.2, -5.3), edge(6.9, -9.6), edge(11.05, -17.3), edge(11.35, -20.2)], 0.17);
  }
  D.turn("metal", "#4a5058", [0, 0, -16.7], [[4.5, 0], [3.9, 0.12], [2.7, 0.16], [2.6, 0.4], [1, 0.42], [0, 0.42]], { rot: [-PI / 2, 0, 0], seg: S });
  // the engines: one great bell and four about it, dark inside, lit at the throat
  const bell = (x, y, r) => { D.turn("metal", "#787d84", [x, y, 0], [[r * 0.42, 0], [r * 0.5, 0.35], [r * 0.7, 1.5], [r, 3.4], [r * 1.02, 3.5], [r * 0.97, 3.5], [r * 0.66, 1.5], [r * 0.4, 0.4]], { rot: [-PI / 2, 0, 0], seg: low ? 20 : 40 }), D.turn("glow", "#ffd08a", [x, y, -0.6], [[r * 0.42, 0], [r * 0.3, 0.06], [0, 0.08]], { rot: [-PI / 2, 0, 0], seg: 20 }); };
  const n0 = D.parts.length;
  bell(0, 0, 2.5); for (let k = 0; k < 4; k++) bell(Math.cos((k * PI) / 2) * 3.5, Math.sin((k * PI) / 2) * 3.5, 0.95);
  for (const [, g] of D.parts.slice(n0)) g.translate(0, 0, -16.8);
  // the deckhouse under the deck: lit portholes, SEND IT along it
  D.box("painted", WHITE, [0, 5.15, -3], [7.3, 2.6, 23.2], { r: 0.55, seg: 5 });
  for (const s of [-1, 1]) {
    for (const z of [-12.6, -10.6, -8.6, 2.6, 4.6, 6.6]) D.turn("gold", GOLD, [s * 3.62, 5.35, z], [[0.44, 0], [0.44, 0.07], [0.38, 0.11], [0.33, 0.08], [0.33, 0]], { rot: [0, 0, -s * PI / 2], seg: 24 }), D.turn("glow", "#ffdf9c", [s * 3.67, 5.35, z], [[0.33, 0], [0.3, 0.012], [0, 0.014]], { rot: [0, 0, -s * PI / 2], seg: 20 });
    D.sign([s * 3.675, 5.25, -3], [8.4, 1.5], words("SEND IT!", { fg: GREEN }), { rot: [0, (s * PI) / 2, 0], px: 1024 });
    D.box("glow", LIME, [s * 3.7, 6.2, -3], [0.05, 0.06, 22], { r: 0.02, seg: 1 }), D.box("gold", GOLD, [s * 3.62, 6.42, -3], [0.24, 0.3, 23.3], { r: 0.08, seg: 3 });
  }
  for (const z of [-14.55, 8.55]) D.box("gold", GOLD, [0, 6.42, z], [7.4, 0.3, 0.24], { r: 0.08, seg: 3 });
  // the deck: teak, laid in three lengths, its joints staggered; the name inlaid
  const tone = new THREE.Color(), planks = low ? 14 : 28;
  for (let i = 0; i < planks; i++) { const w = 7 / planks, x = -3.5 + (i + 0.5) * w, cut = [-14.5, -8 + ((i * 5) % 7) * 0.7, 0.4 + ((i * 3) % 7) * 0.7, 8.5]; for (let k = 0; k < 3; k++) D.box("wood", tone.set("#c39a68").multiplyScalar(0.84 + 0.26 * (((i * 37 + k * 53) % 17) / 17)), [x, Y - 0.07, (cut[k] + cut[k + 1]) / 2], [w - 0.018, 0.14, cut[k + 1] - cut[k] - 0.02], { r: 0.012 }); }
  D.sign([0, Y + 0.012, -4], [9.5, 2.6], words("SEND ROYALE", { fg: "#f7f2e2", edge: null }), { rot: [-PI / 2, 0, PI / 2], px: 1024 });
  // the Palace's balustrade: turned stone, a gold rail, a crystal finial at each corner
  const post = (x, z) => D.turn("stone", "#f1eee6", [x, Y, z], [[0.1, 0], [0.1, 0.07], [0.055, 0.13], [0.085, 0.36], [0.088, 0.44], [0.045, 0.7], [0.07, 0.82], [0.07, 0.94]], { seg: low ? 6 : 12 });
  for (const s of [-1, 1]) { for (let z = -14.1; z <= 8.2; z += low ? 1.2 : 0.62) post(s * 3.4, z); D.box("gold", GOLD, [s * 3.4, Y + 1, -3], [0.24, 0.12, 22.8], { r: 0.055, seg: 4 }); }
  for (let x = -2.9; x <= 2.95; x += low ? 1.16 : 0.58) post(x, -14.35);
  D.box("gold", GOLD, [0, Y + 1, -14.35], [6.9, 0.12, 0.24], { r: 0.055, seg: 4 });
  for (const x of [-3.4, 3.4]) for (const z of [-14.35, 8.3]) {
    D.box("stone", "#f1eee6", [x, Y + 0.6, z], [0.34, 1.2, 0.34], { r: 0.04 }), D.box("gold", GOLD, [x, Y + 1.24, z], [0.42, 0.08, 0.42], { r: 0.03 });
    D.put("crystal", "#f1ecff", new THREE.OctahedronGeometry(0.2).scale(1, 1.6, 1), [x, Y + 1.6, z]);
    if (z > 0) continue;
    D.tube("gold", GOLD, [[x, Y + 1.2, z], [x, Y + 4.2, z]], 0.045);
    const flag = new THREE.PlaneGeometry(1.9, 0.95, 14, 4), P = flag.attributes.position;
    for (let i = 0; i < P.count; i++) { const u = (P.getX(i) + 0.95) / 1.9; P.setXYZ(i, 0.16 * Math.sin(u * 7) * u, P.getY(i) * (1 - 0.55 * u), -u * 1.9); }
    flag.computeVertexNormals(), D.put("cloth", x < 0 ? LIME : GREEN, flag, [x, Y + 3.65, z]);
  }
  // the bridge: a crystal canopy ribbed in gold, on a collar
  const C = [0, 4.7, 12.2], R = [4.1, 3.5, 6.6];
  D.put("crystal", "#f1ecff", new THREE.SphereGeometry(1, 16, 8, 0, PI * 2, 0, PI / 2).scale(...R), C);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * PI, line = []; for (let i = 0; i <= 16; i++) { const t = (i / 16) * PI; line.push([C[0] + Math.cos(t) * Math.cos(a) * R[0] * 1.004, C[1] + Math.sin(t) * R[1] * 1.004, C[2] + Math.cos(t) * Math.sin(a) * R[2] * 1.004]); } D.tube("gold", GOLD, line, 0.075, { sides: 7 }); }
  for (const h of [0.02, 0.5]) { const line = [], f = Math.sqrt(1 - h * h) * 1.006; for (let i = 0; i < 32; i++) { const t = (i / 32) * PI * 2; line.push([C[0] + Math.cos(t) * R[0] * f, C[1] + h * R[1], C[2] + Math.sin(t) * R[2] * f]); } D.tube("gold", GOLD, line, h < 0.1 ? 0.16 : 0.07, { closed: true, sides: 8, n: 64 }); }
  const g = gather(D, { low });
  g.name = "royale-rocket";
  const { o, U } = plume();
  o.position.z = -19.6, g.add(o);
  g.userData.burn = (t) => { (U.uT.value = t % 600), o.scale.setScalar(1 + 0.05 * Math.sin(t * 31) + 0.03 * Math.sin(t * 17)); };
  return g;
}

/** The glider: a delta of sailcloth bellied by the wind, on gold spars, over a Sendling's head. */
const UP = 2.5, BAR = [0.42, -1.42, 0.86]; // m: the wing over your feet; its control bar: a hand each side, down, ahead of you
/** Where your hands go on it, for motion.touch (contact.js), in a Sendling's own frame (on: its avatar's root). */
export const holdOn = (root) => ({ Shoulder_L: { on: root, at: new THREE.Vector3(-BAR[0], UP + BAR[1], BAR[2]) }, Shoulder_R: { on: root, at: new THREE.Vector3(BAR[0], UP + BAR[1], BAR[2]) } });
let wing = null, flock = null;
function gliderParts(low) {
  const D = bare(), N = low ? 8 : 16, tip = 2.85, back = -1.35;
  for (const s of [-1, 1]) {
    for (const [u0, u1, color] of [[0, 0.34, "#f6f3ea"], [0.34, 0.62, LIME], [0.62, 0.8, "#f6f3ea"], [0.8, 1, GREEN]]) { // a panel of the sail, seamed to the next
      const P = [], I = [], M = Math.max(2, Math.round(N * (u1 - u0)));
      for (let i = 0; i <= M; i++) for (let j = 0; j <= N; j++) { // i: from the keel out to the leading edge's tip; j: from the leading edge back
        const u = u0 + ((u1 - u0) * i) / M, v = j / N, z0 = 1.75 + (back - 0.1 - 1.75) * u, z1 = -0.95 + (back - 0.35 + 0.95) * u + 0.22 * Math.sin(u * PI * 3) ** 2;
        P.push(s * u * tip, 0.34 * (1 - u) + 0.3 * Math.sin(v * PI * 0.85) * Math.sin(Math.min(1, u * 1.15) * PI) ** 0.6 + 0.02 * Math.sin(u * 40) * v, z0 + (z1 - z0) * v);
      }
      for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + 1, d = a + N + 1, e = d + 1; s > 0 ? I.push(a, d, b, b, d, e) : I.push(a, b, d, b, e, d); }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setIndex(I), g.computeVertexNormals(), D.put("cloth", color, faced(g, { y0: -9 }));
    }
    D.tube("gold", GOLD, [[0, 0.33, 1.8], [s * 1.4, 0.2, 0.32], [s * tip, 0.02, back - 0.06]], 0.045), D.ball("crystal", "#f1ecff", [s * tip, 0.02, back - 0.1], 0.11, { seg: 6 });
    D.tube("gold", GOLD, [[0, 0.2, -0.05], [s * 1.95, 0.08, -0.42]], 0.032), D.tube("metal", "#c9ced6", [[0, 1.0, -0.05], [s * 1.95, 0.1, -0.42]], 0.009, { sides: 4 });
    D.tube("gold", GOLD, [[0, 0.32, 0.3], [s * 0.66, BAR[1], BAR[2]]], 0.034), D.tube("metal", "#c9ced6", [[s * 0.66, BAR[1], BAR[2]], [s * 1.95, 0.06, -0.42]], 0.009, { sides: 4 });
    D.tube("rubber", DARK, [[s * (BAR[0] - 0.14), BAR[1], BAR[2]], [s * (BAR[0] + 0.14), BAR[1], BAR[2]]], 0.05);
    D.tube("cloth", "#3b4148", [[s * 0.05, 0.22, -0.1], [s * 0.26, -0.7, -0.06], [s * 0.3, -1.35, -0.05]], 0.022, { sides: 6 });
  }
  D.tube("gold", GOLD, [[0, 0.36, 1.85], [0, 0.32, 0], [0, 0.3, -1.1]], 0.045), D.tube("gold", GOLD, [[-0.66, BAR[1], BAR[2]], [0.66, BAR[1], BAR[2]]], 0.034), D.tube("gold", GOLD, [[0, 0.3, -0.05], [0, 1.0, -0.05]], 0.03);
  for (const z of [1.75, -1.05]) D.tube("metal", "#c9ced6", [[0, 1.0, -0.05], [0, 0.36, z]], 0.009, { sides: 4 });
  return D;
}

export function buildGlider({ low = false } = {}) {
  const g = (wing ??= gather(gliderParts(low), { low })).clone();
  g.name = "royale-glider";
  g.position.y = UP;
  return g;
}
/** Everyone else's gliders: one shape, one draw. */
export function buildFlock(n) {
  flock ??= fuse(gliderParts(true).parts.map(([, g]) => g)).translate(0, UP, 0);
  const m = new THREE.InstancedMesh(flock, finFor("cloth", true), n);
  (m.name = "royale-flock"), (m.count = 0), (m.frustumCulled = false);
  return m;
}
