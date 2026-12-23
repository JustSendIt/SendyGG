// What the open pit's hazards look like (UNIVERSE.md §4 "The Send Colosseum"; hazards.js runs them): a meteor on its own
// fire, a funnel of moving sand, a boulder that leaves its groove, shards of rock, a chest under a silk parachute. Every
// warning is drawn on the sand in embers, where the harm will be and as wide.
//   const P = createPerils({ scene, low, night, light, puffs, scuff })
//   const v = P.make(e, floor)   v.tell(k, t, dt)   v.commit(late)   v.live(since, t, dt)   v.g
//   chest: v.knock()   v.open(color)   v.taken()      P.update(dt, t)   P.dispose()
import * as THREE from "three";
import { NOISE } from "../../engine/land.js";
import { surfaces } from "../royale/placed.js";
import { mesher } from "./mason.js";
import { CLOCK, fires, sailcloth } from "./surfaces.js";
import { CENTER } from "./rules.js";

const TAU = Math.PI * 2, EMBER = "vec3(1.25, 0.17, 0.008)";
const rnd = (() => { let s = 771; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const hash = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
const noise = (x, y, z) => { const i = [Math.floor(x), Math.floor(y), Math.floor(z)], f = [x - i[0], y - i[1], z - i[2]].map((v) => v * v * (3 - 2 * v)); let r = 0; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) r += hash(i[0] + a, i[1] + b, i[2] + c) * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (c ? f[2] : 1 - f[2]); return r; };

/** Marks on the sand: what each draws from its own middle (q: −1 … 1 across), k how far along it is. */
const MARKS = {
  // where the meteor lands: a ring of embers closing in, broken runes round it
  ember: `float a = atan(q.y, q.x), r = length(q), n = fbm(q * 7.0 + uT * 0.4); float ring = (1.0 - smoothstep(0.0, 0.045, abs(r - 0.93))) * (0.65 + 0.35 * step(0.18, fract(a * 5.0929 + uT * 0.12)));
    float runes = (1.0 - smoothstep(0.0, 0.02, abs(r - 0.82))) * step(0.5, fract(a * 7.6394 - uT * 0.2)), fill = smoothstep(uK * 0.93 + 0.02, uK * 0.93 - 0.16, r) * (0.18 + 0.5 * n * n);
    float beat = 0.72 + 0.28 * sin(uT * (6.0 + 12.0 * uK)); c = ${EMBER} * (0.6 + 0.9 * uK) * beat * mix(0.35, 1.0, clamp(ring + runes + n * 0.7, 0.0, 1.0)); al = clamp(ring * 1.4 + runes + fill * 1.5, 0.0, 0.96) * (1.0 - smoothstep(0.96, 1.0, r));`,
  // what it leaves: soot, glass in its middle, cracks that cool
  scorch: `float r = length(q), n = fbm(q * 4.0 + 9.0), e = (1.0 - smoothstep(0.25, 1.0, r + (n - 0.5) * 0.7)), hot = (1.0 - smoothstep(0.0, 0.55, r + (n - 0.5) * 0.4)) * uK * uK, w = abs(fbm(q * 9.0) - 0.5) * 2.0;
    c = mix(vec3(0.035, 0.026, 0.02), vec3(0.10, 0.07, 0.045), n) + ${EMBER} * hot * (1.0 - smoothstep(0.02, 0.16, w)) * 1.4; al = e * 0.86 * smoothstep(0.0, 0.25, uK);`,
  // moving sand: ridges winding down to a dark throat
  funnel: `float r = length(q), a = atan(q.y, q.x), n = fbm(q * 6.0), s = a * 3.0 + log(max(r, 0.02)) * 7.5 + uT * (0.6 + 2.6 * uK) + n * 1.6, ridge = sin(s), deep = (1.0 - smoothstep(0.0, 1.0, r));
    vec3 dry = vec3(0.50, 0.345, 0.185), wet = vec3(0.155, 0.098, 0.05); c = mix(dry, wet, clamp(deep * 1.25 + 0.12 * ridge, 0.0, 1.0)) * (1.0 + 0.24 * cos(s + 0.6) * (1.0 - deep * 0.6)); c *= mix(1.0, 0.22, (1.0 - smoothstep(0.0, 0.2, r)) * uK);
    c += vec3(0.05) * smoothstep(0.85, 1.0, ridge) * (1.0 - deep); al = (1.0 - smoothstep(0.86, 1.0, r + (n - 0.5) * 0.12)) * mix(0.35, 1.0, uK);`,
  // the ground before it breaks: cracks from the middle, light under them
  cracks: `float r = length(q), a = atan(q.y, q.x), n = fbm(q * 5.0), k = 1e3; for (int i = 0; i < 9; i++) { float t = float(i) * 0.698 + 0.4 * sin(float(i) * 7.3), d = abs(sin(a - t + 0.35 * (fbm(q * 3.0 + float(i)) - 0.5) * r * 3.0)) * r; if (cos(a - t) > 0.0) k = min(k, d); }
    float w = mix(0.05, 0.008, r), open = 1.0 - smoothstep(uK * 0.8, uK * 1.05 + 0.001, r), line = (1.0 - smoothstep(w * 0.3, w + 0.0001, k)) * open, web = (1.0 - smoothstep(0.0, 0.03, abs(n - 0.5))) * open * 0.6;
    c = mix(vec3(0.06, 0.035, 0.02), ${EMBER} * 0.75, uHot * (0.6 + 0.4 * sin(uT * 11.0))); al = clamp(line + web, 0.0, 1.0) * (1.0 - smoothstep(0.8, 1.0, r));`,
  // the boulder's lane: arrows running the way it will come
  lane: `float y = q.y * uLong, e = abs(q.x), v = fract((y - e * 0.9) * 0.55 - uT * 1.5), ar = smoothstep(0.0, 0.06, v) * (1.0 - smoothstep(0.34, 0.42, v)) * (1.0 - smoothstep(0.7, 0.78, e)), rim = (1.0 - smoothstep(0.0, 0.05, abs(e - 0.92))), n = fbm(vec2(q.x * 3.0, y * 2.0));
    c = ${EMBER} * (0.7 + 0.4 * sin(uT * 9.0)); al = (ar * 0.75 + rim * 0.9) * uHot * (0.65 + 0.7 * n) * (1.0 - smoothstep(0.97, 1.0, abs(q.y)));`,
  shade: `float r = length(q); c = vec3(0.03, 0.02, 0.015); al = 0.6 * (1.0 - smoothstep(0.25, 1.0, r)) * uK;`,
  // round the prize: a ring of its own light
  prize: `float r = length(q), a = atan(q.y, q.x); c = uTint * 1.7; al = (1.0 - smoothstep(0.0, 0.05, abs(r - 0.8 - 0.03 * sin(uT * 3.0)))) * 0.9 + 0.32 * (1.0 - smoothstep(0.0, 0.8, r)) + 0.5 * (1.0 - smoothstep(0.0, 0.03, abs(r - fract(uT * 0.55) * 0.8))) * (1.0 - fract(uT * 0.55));`,
};
const flatG = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
function mark(kind, w, d = w, order = 1) {
  const m = new THREE.ShaderMaterial({
    name: `co-mark-${kind}`, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - order, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uK: { value: 0 }, uHot: { value: 1 }, uFade: { value: 1 }, uLong: { value: d }, uTint: { value: new THREE.Color("#fff") } },
    vertexShader: `varying vec2 q;\n#include <fog_pars_vertex>\nvoid main() { q = vec2(position.x, -position.z); vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `varying vec2 q; uniform float uK, uT, uHot, uFade, uLong; uniform vec3 uTint;\n#include <common>\n#include <fog_pars_fragment>\n${NOISE}\nfloat fbm(vec2 p) { return n21(p) * 0.55 + n21(p * 2.1 + 3.7) * 0.3 + n21(p * 4.3 + 8.1) * 0.15; }
      void main() { vec3 c = vec3(0.0); float al = 0.0; ${MARKS[kind]} al *= uFade; if (al < 0.004) discard; gl_FragColor = vec4(c, al);\n#include <fog_fragment>\n}`,
  });
  m.uniforms.uT = CLOCK;
  const o = new THREE.Mesh(flatG, m);
  o.scale.set(w, 1, d), (o.position.y = 0.022 + order * 0.004), (o.renderOrder = order), (o.name = `co-mark-${kind}`);
  return Object.assign(o, { u: m.uniforms });
}

/** A lump of rock, r across its middle: knocked about, its faces broken flat in places. */
function boulder(r, seed, fine) {
  const g = new THREE.IcosahedronGeometry(1, fine), p = g.attributes.position, uv = new Float32Array(p.count * 2), face = new Float32Array(p.count * 3).fill(9), v = new THREE.Vector3(), n = new THREE.Vector3(), cuts = Array.from({ length: 11 }, (_, i) => new THREE.Vector3(hash(i, seed, 1) - 0.5, hash(i, seed, 2) - 0.5, hash(i, seed, 3) - 0.5).normalize());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize(), n.copy(v);
    let k = 1 + (noise(v.x * 1.8 + seed, v.y * 1.8, v.z * 1.8) - 0.5) * 0.36 + (noise(v.x * 5 + seed, v.y * 5, v.z * 5) - 0.5) * 0.12;
    for (const c of cuts) { const d = v.dot(c); if (d > 0.5) k = Math.min(k, 0.9 / d); }
    k += (noise(v.x * 13, v.y * 13 + seed, v.z * 13) - 0.5) * 0.045;
    v.multiplyScalar(k * r), p.setXYZ(i, v.x, v.y, v.z), (face[i * 3] = 0);
  }
  g.computeVertexNormals();
  for (let i = 0; i < p.count; i += 3) { // (each triangle laid out on the side it faces)
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const [X, Y] = Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z)) ? ["x", "z"] : Math.abs(n.x) > Math.abs(n.z) ? ["z", "y"] : ["x", "y"];
    [a, b, c].forEach((q, j) => ((uv[(i + j) * 2] = q[X] / 2), (uv[(i + j) * 2 + 1] = q[Y] / 2)));
  }
  // (smooth over the seams: normals from where each corner is)
  const by = new Map(), N = g.attributes.normal, key = (i) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), s = by.get(k) ?? by.set(k, new THREE.Vector3()).get(k); s.add(v.fromBufferAttribute(N, i)); }
  for (let i = 0; i < p.count; i++) { const s = v.copy(by.get(key(i))).normalize(); N.setXYZ(i, s.x, s.y, s.z); }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)), g.setAttribute("aFace", new THREE.BufferAttribute(face, 3)), g.setAttribute("color", new THREE.BufferAttribute(Float32Array.from({ length: p.count * 3 }, (_, i) => [0.36, 0.265, 0.17][i % 3]), 3));
  return g;
}

/** A shard of rock that comes up out of the ground: six rough sides to a broken tip, h tall. */
function shard(M, x, z, h, r, lean, turn, seed) {
  const sides = 6, rows = 5, at = (i, j) => { const f = j / rows, a = ((i % sides) / sides) * TAU + seed, w = r * (1 - f) ** 0.8 * (0.82 + 0.36 * hash(i % sides, j, seed)) + (j === rows ? 0.015 : 0), y = f * h * (1 + 0.05 * hash(i % sides, j, seed + 5)) - 0.12; return [x + Math.cos(a) * w + Math.sin(turn) * lean * y, y, z + Math.sin(a) * w + Math.cos(turn) * lean * y]; };
  for (let j = 0; j < rows; j++) for (let i = 0; i < sides; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1, o = n[0] * (a[0] - x) + n[2] * (a[2] - z) < 0 ? -1 : 1;
    n = n.map((v) => (v / l) * o);
    const low = 0.55 + 0.45 * Math.min(1, a[1] / 0.5);
    M.quad(a, b, c, d, n, j < 1 ? "#b08d5c" : hash(i, j, seed) > 0.5 ? "#c4ad8a" : "#a8906c", { u0: i * 0.3, v0: a[1], y: [a[1], b[1], c[1], d[1]].map((v) => Math.max(0, v)), k: [low, low, 1, 1] });
  }
}

/** Gold leaf for a plain shape: the shared gold finish takes its color from the shape itself. */
function gilt(g) {
  const c = new THREE.Color("#e4ba5c"), n = g.attributes.position.count;
  g.setAttribute("color", new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

/** The prize: a brilliant cut, table up, its facets flat (each corner of a facet carries that facet's own normal). */
function cutGem() {
  const N = 8, rows = [[0.0, -0.36, 0], [0.15, -0.19, 0.5], [0.262, 0.05, 0], [0.266, 0.078, 0], [0.205, 0.17, 0.5], [0.135, 0.215, 0], [0, 0.215, 0]], pos = [];
  const at = (j, i) => { const [r, y, o] = rows[j], a = ((i + o) / N) * TAU; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < N; i++) {
    const half = rows[j][2] !== rows[j + 1][2], a = at(j, i), b = at(j, i + 1), up = rows[j][2] < rows[j + 1][2], c = at(j + 1, half && !up ? i + 1 : i), d = at(j + 1, half && !up ? i + 2 : i + 1);
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.computeVertexNormals();
  return g;
}
/** What it's cut from: the sky and the sand thrown back and forth inside it, brighter at each facet's edge of the light. */
const gemstone = (color, night) => new THREE.ShaderMaterial({
  name: "co-gem", side: THREE.DoubleSide, uniforms: { uT: CLOCK, uTint: { value: new THREE.Color(color) }, uK: { value: 1 - 0.35 * night } },
  vertexShader: `varying vec3 vN, vW, vO; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vO = position; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 uTint; uniform float uT, uK; varying vec3 vN, vW, vO;
    float room(vec3 d) { float up = smoothstep(-0.15, 0.7, d.y), sun = pow(max(0.0, dot(d, normalize(vec3(0.5, 0.62, 0.35)))), 26.0); return 0.12 + 0.8 * up + 2.6 * sun + 0.32 * step(0.55, fract(atan(d.z, d.x) * 1.9 + d.y * 1.4)); }
    vec3 facet(vec3 d) { float a = floor(atan(d.z, d.x) * 2.5465 + 0.5) / 2.5465, y = d.y > 0.0 ? 0.62 : -0.55; return normalize(vec3(cos(a) * 0.8, y, sin(a) * 0.8)); }
    void main() {
      vec3 e = normalize(vW - cameraPosition), n = normalize(vN); if (dot(n, e) > 0.0) n = -n;
      float f = pow(1.0 - max(0.0, -dot(n, e)), 4.0) * 0.8 + 0.06, k = 0.0; vec3 d = refract(e, n, 0.47), c = vec3(0.0);
      for (int i = 0; i < 3; i++) { k = room(d); c += vec3(room(d + vec3(0.02)), k, room(d - vec3(0.02))) * (i == 0 ? 0.5 : i == 1 ? 0.34 : 0.22); d = reflect(d, -facet(d + n * 0.35)); }
      vec3 deep = uTint * uTint * uTint * 0.3 + uTint * 0.05, body = mix(deep, uTint * 1.15, smoothstep(vec3(0.2), vec3(1.5), c)) + max(c - 1.05, 0.0) * mix(uTint, vec3(1.0), 0.6) * 0.8;
      float glint = pow(max(0.0, dot(reflect(e, n), normalize(vec3(0.45, 0.7, 0.4)))), 90.0) * 5.0;
      gl_FragColor = vec4(min(body * uK + vec3(room(reflect(e, n)) * f) + glint + uTint * (0.12 + 0.05 * sin(uT * 3.0)), vec3(12.0)), 1.0);
    }`,
});

export function createPerils({ scene, low = false, night = 0, light = null, puffs, scuff = () => {} }) {
  const S = surfaces({ low, wear: 0.8 }), keep = [], K = (o) => (keep.push(o), o), scars = [], bits = [], made = new Map();
  const once = (k, fn) => made.get(k) ?? made.set(k, K(fn())).get(k);
  const at = (x, z) => [x - CENTER.x, z - CENTER.z];
  const kick = (x, z, n, k, { y = 0.1, color = "#cfa871", up = 1.6, a = 0.42, life = 1.3, to = 1.5 } = {}) => { for (let i = 0; i < (low ? n * 0.4 : n); i++) { const t = Math.random() * TAU, v = (0.5 + Math.random()) * k; puffs?.puff(x + Math.cos(t) * 0.3, y, z + Math.sin(t) * 0.3, Math.cos(t) * v, up * (0.4 + Math.random()), Math.sin(t) * v, { life: life * (0.6 + Math.random() * 0.7), from: 0.2, to, color, a, drag: 2, g: 1.4 }); } };
  const sparks = (x, y, z, n, k, color = "#ffb45a") => { for (let i = 0; i < (low ? n * 0.4 : n); i++) { const t = Math.random() * TAU, v = k * (0.4 + Math.random()); puffs?.spark(x, y, z, Math.cos(t) * v, k * (0.3 + Math.random()), Math.sin(t) * v, { life: 0.5 + Math.random() * 0.7, color }); } };
  // a crust with fire under it
  const lava = () => once("lava", () => new THREE.ShaderMaterial({ name: "co-lava", uniforms: { uT: CLOCK }, vertexShader: `varying vec3 vP, vN; void main() { vP = position; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uT; varying vec3 vP, vN;\n${NOISE}\nvoid main() { vec3 p = vP * 3.1; float n = n21(p.xy + p.z) * 0.55 + n21(p.yz * 2.2 + 4.0) * 0.45, w = abs(n - 0.5) * 2.0, hot = (1.0 - smoothstep(0.02, 0.34, w)), rim = pow(1.0 - abs(vN.z), 2.0);
      vec3 c = mix(vec3(0.07, 0.035, 0.022) * (0.6 + 0.8 * n), vec3(3.4, 1.15, 0.16), hot) + vec3(2.2, 0.62, 0.08) * rim * (0.7 + 0.3 * sin(uT * 13.0 + n * 9.0)); gl_FragColor = vec4(c, 1.0); }` }));
  const fire = (list) => { const f = fires(list); f.userData.own = true; return f; };

  const KINDS = {
    fireball(v) {
      const warn = v.add(mark("ember", 3)), shade = v.add(mark("shade", 2.6, 2.6, 2)), ball = v.add(new THREE.Group()), rock = new THREE.Mesh(once("meteor", () => boulder(0.85, 5, low ? 3 : 6)), lava());
      ball.add(rock, fire([[0, -0.75, 0, 3.6], [0.25, -0.4, 0.1, 2.4], [-0.25, -0.3, -0.15, 2.7]])), (ball.visible = false);
      v.tell = (k, t, dt) => {
        (warn.u.uK.value = k), (shade.u.uK.value = k * k);
        const f = Math.max(0, (k - 0.45) / 0.55); // (it comes into sight over the wall, faster and faster)
        ball.visible = k > 0.45, ball.position.set((1 - f) * -9, 0.5 + 34 * (1 - f * f), (1 - f) * -6), (rock.rotation.x += dt * 4), (rock.rotation.z += dt * 2.4);
        if (ball.visible && puffs) { const x = v.e.x + ball.position.x, y = ball.position.y + 1.4, z = v.e.z + ball.position.z; puffs.puff(x, y, z, 0, 1.5, 0, { life: 1.1, from: 0.5, to: 2.1, color: "#4a3f38", a: 0.4, drag: 1, g: -0.4 }), Math.random() < 0.6 && puffs.spark(x, y, z, (Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4, { life: 0.8, color: "#ff9a3a" }); }
      };
      v.commit = (late) => {
        warn.visible = shade.visible = ball.visible = false;
        if (late) return;
        const { x, z } = v.e, scar = mark("scorch", 2.7), f = fire([[0, -0.1, 0, 2.6], [1.1, -0.1, 0.4, 1.7], [-0.9, -0.1, 0.8, 1.9], [0.3, -0.1, -1.2, 1.6]]), g = new THREE.Group();
        g.position.set(x, 0, z), (scar.rotation.y = rnd() * TAU), g.add(scar, f), scene.add(g), scars.push({ g, scar, f, age: 0 });
        kick(x, z, 46, 5.5, { up: 4.2, to: 2.4, a: 0.5 }), kick(x, z, 16, 2, { up: 5, color: "#57493c", to: 3, life: 2.2 }), sparks(x, 0.6, z, 46, 7), scuff(...at(x, z), 2.2);
      };
    },
    quicksand(v) {
      const m = v.add(mark("funnel", 3.15));
      v.tell = (k) => (m.u.uK.value = 0.35 * k), (m.u.uFade.value = 0);
      const tell = v.tell;
      v.tell = (k) => (tell(k), (m.u.uFade.value = Math.min(1, k * 2)));
      v.live = (since, t, dt, left) => { m.u.uK.value = Math.min(1, 0.35 + since / 900), (m.u.uFade.value = Math.min(1, left / 700)); if (Math.random() < dt * 7) { const a = Math.random() * TAU, r = 1 + Math.random() * 1.9; puffs?.puff(v.e.x + Math.cos(a) * r, 0.06, v.e.z + Math.sin(a) * r, -Math.sin(a) * 1.2 - Math.cos(a) * 0.7, 0.25, Math.cos(a) * 1.2 - Math.sin(a) * 0.7, { life: 0.9, from: 0.15, to: 0.6, color: "#c79f66", a: 0.35, drag: 0.8, g: 0.3 }); } };
    },
    boulder(v) {
      const e = v.e, [s0, s1] = e.lane, mid = (s0 + s1) / 2, lane = v.add(mark("lane", 1.25, (s1 - s0) / 2)), rock = v.add(new THREE.Mesh(once("boulder", () => boulder(1.12, 2, low ? 3 : 7)), S.finFor("rock")));
      (lane.rotation.y = e.angle + Math.PI), lane.position.set(Math.sin(e.angle) * mid, lane.position.y, Math.cos(e.angle) * mid), (rock.visible = false), (rock.castShadow = !low), (rock.receiveShadow = true), (rock.rotation.order = "YXZ"), (rock.rotation.y = e.angle);
      let last = null;
      v.tell = (k, t) => (lane.u.uHot.value = Math.min(1, k * 3) * (0.75 + 0.25 * Math.sin(t / 110)));
      v.commit = () => ((lane.u.uHot.value = 0), (lane.visible = false), (rock.visible = true));
      v.rock = rock;
      v.live = (since, t, dt) => {
        const p = rock.position, x = v.e.x + p.x, z = v.e.z + p.z;
        p.y = 1.02 + Math.abs(Math.sin(since / 170)) * 0.06, (rock.rotation.x += dt * (Math.abs(s1 - s0) / 3 / 1.05));
        if (!last || Math.hypot(x - last[0], z - last[1]) > 0.55) (last = [x, z]), scuff(...at(x, z), 0.85), kick(x, z, 5, 1.4, { up: 1.3, to: 1.1 });
      };
      v.gone = () => rock.visible && (kick(v.e.x + rock.position.x, v.e.z + rock.position.z, 26, 2.6, { up: 2.4, color: "#b8a88c" }));
    },
    spikes(v) {
      const m = v.add(mark("cracks", 2.7)), M = [], g = once("shards", () => { const s = mesher(); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU, r = i ? 1.5 : 0, x = Math.cos(a) * r, z = Math.sin(a) * r; shard(s, x, z, 1.55 + 0.4 * hash(i, 3, 1), 0.36, i ? 0.16 : 0.05, Math.atan2(x, z), i + 1); for (let j = 0; j < 3; j++) { const b = a + j * 2.1 + 0.6; shard(s, x + Math.cos(b) * 0.36, z + Math.sin(b) * 0.36, 0.5 + 0.4 * hash(i, j, 7), 0.17, 0.4, b, i * 3 + j + 11); } } return s.geo(); });
      const rocks = v.add(new THREE.Mesh(g, S.finFor("rock")));
      void M, (rocks.visible = false), (rocks.castShadow = !low), (rocks.receiveShadow = true);
      v.spots = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * TAU, r = i ? 1.5 : 0; return [Math.cos(a) * r, Math.sin(a) * r]; });
      v.tell = (k, t, dt) => { (m.u.uK.value = Math.min(1, k * 1.3)), (m.u.uHot.value = k); if (Math.random() < dt * 14 * k) kick(v.e.x + (Math.random() - 0.5) * 3, v.e.z + (Math.random() - 0.5) * 3, 1, 0.3, { up: 1.2, to: 0.5 }); };
      v.commit = (late) => { (rocks.visible = true), (m.u.uK.value = 1), (m.u.uHot.value = 0); if (!late) for (const [x, z] of v.spots) kick(v.e.x + x, v.e.z + z, 7, 2, { up: 3.4, to: 1.3 }); };
      v.live = (since, t, dt, left) => { const k = Math.min(1, since / 240), up = k < 1 ? k * (1.9 - 0.9 * k) : 1 + 0.05 * Math.exp(-(since - 240) / 90) * Math.cos(since / 28); (rocks.position.y = -2.15 * (1 - Math.min(1.03, up))), left < 900 && (rocks.position.y = -2.15 * (1 - left / 900)); };
    },
    crate(v) {
      const shade = v.add(mark("shade", 1.5, 1.5, 2)), box = v.add(new THREE.Group()), sail = box.userData;
      for (const [name, g] of once("chest", chest).parts) { const m = new THREE.Mesh(g, S.finFor(name)); (m.castShadow = !low && name !== "crystal" && name !== "glow"), (m.receiveShadow = true), name === "crystal" && (m.renderOrder = 2), box.add(m); }
      const silk = once("silk", () => sailcloth({ sun: light ? { dir: light.dir, color: light.key.color, k: light.mood.sun[3] } : { dir: new THREE.Vector3(0.4, 0.8, 0.3), color: new THREE.Color("#fff"), k: 2 }, low, name: "silk" })), chute = new THREE.Mesh(once("chute", canopy), silk), cords = new THREE.LineSegments(once("cords", ropes), once("cordM", () => new THREE.LineBasicMaterial({ color: "#d9cbab" })));
      (sail.top = new THREE.Group()).add(chute, cords), box.add(sail.top), (chute.castShadow = !low);
      let shake = 0, spin = 0, land = null;
      box.visible = false;
      v.tell = (k, t) => { (shade.u.uK.value = 0.25 + 0.75 * k), (box.visible = true), box.position.set(Math.sin(t / 900) * (1 - k) * 1.4, 0.02 + 26 * (1 - k), 0), (box.rotation.z = Math.sin(t / 520) * 0.12 * (1 - k * 0.5)), (box.rotation.y = t / 2600); };
      v.commit = (late) => { (shade.visible = false), (box.visible = true), box.position.set(0, 0.02, 0), (box.rotation.z = 0), (land = late ? -9 : 0); if (late) sail.top.visible = false; else kick(v.e.x, v.e.z, 18, 2.2, { up: 1.6 }); };
      v.live = (since, t, dt) => {
        if (land > -1 && land < 1) (land += dt), sail.top.scale.set(1 + land * 0.5, Math.max(0.02, 1 - land * 1.6), 1 + land * 0.5), sail.top.position.set(land * 1.8, 0, land * 1.1), land > 0.62 && (sail.top.visible = false);
        (shake = Math.max(0, shake - dt * 4)), (box.rotation.z = Math.sin(t / 24) * 0.09 * shake), (box.scale.y = 1 - 0.12 * shake);
        if (v.gem) (spin += dt), (v.gem.position.y = 0.95 + Math.sin(spin * 2.6) * 0.1), (v.gem.rotation.y = spin * 1.7);
      };
      v.knock = () => { (shake = 1), kick(v.e.x, v.e.z, 5, 1.6, { y: 0.7, color: "#8a6440", to: 0.7 }), sparks(v.e.x, 0.8, v.e.z, 6, 2.6, "#ffd98a"); };
      v.open = (color) => {
        box.visible = false;
        for (let i = 0; i < (low ? 8 : 18); i++) { const b = new THREE.Mesh(once("plank", () => plank()), S.finFor("wood")), a = rnd() * TAU, s = 0.6 + rnd() * 0.7; b.position.set(v.e.x + Math.cos(a) * 0.4, 0.4 + rnd() * 0.6, v.e.z + Math.sin(a) * 0.4), b.scale.set(s, s, s), (b.castShadow = !low), scene.add(b), bits.push({ b, age: 0, v: [Math.cos(a) * (2 + rnd() * 3), 3 + rnd() * 3.4, Math.sin(a) * (2 + rnd() * 3)], w: [rnd() * 14 - 7, rnd() * 14 - 7, rnd() * 14 - 7] }); }
        kick(v.e.x, v.e.z, 20, 2.6, { y: 0.5, color: "#a98457" }), sparks(v.e.x, 0.9, v.e.z, 26, 4, color);
        const gem = (v.gem = new THREE.Group()), ring = (v.ring = v.add(mark("prize", 1.15)));
        const jewel = v.own(gemstone(color, night));
        gem.add(new THREE.Mesh(once("gem", cutGem), jewel));
        for (const [r, tube, tilt] of [[0.47, 0.016, 0], [0.41, 0.012, 1.15]]) { const m = new THREE.Mesh(once(`hoop${r}`, () => gilt(new THREE.TorusGeometry(r, tube, 10, low ? 40 : 72))), S.finFor("gold")); m.rotation.set(tilt, tilt * 0.8, 0), gem.add(m); }
        ring.u.uTint.value.set(color), gem.position.set(0, 0.95, 0), v.add(gem);
      };
      v.taken = () => { if (v.gem) (v.gem.visible = v.ring.visible = false), sparks(v.e.x, 1, v.e.z, 30, 4.4, "#fff2c8"); };
    },
  };

  /** The chest: oak in gilt bands, a crystal window in each side with light behind it. */
  function chest() {
    const w = mesher(), g = mesher(), c = mesher(), l = mesher(), W = 0.58, H = 1.02;
    for (const s of [0, 1, 2, 3]) {
      const R = new THREE.Matrix4().makeRotationY((s * Math.PI) / 2), side = mesher(), gold = mesher();
      for (let i = 0; i < 5; i++) if (i !== 2) side.block(-W + 0.116 + i * 0.232, 0.08, W - 0.05, 0.222, H - 0.16, 0.1, i % 2 ? "#8a5d34" : "#7a4f2b", { r: 0.012 });
      side.block(0, 0.08, W - 0.05, 0.222, 0.2, 0.1, "#7a4f2b", { r: 0.012 }), side.block(0, H - 0.28, W - 0.05, 0.222, 0.2, 0.1, "#7a4f2b", { r: 0.012 });
      for (const y of [0.02, H - 0.14]) gold.block(0, y, W, W * 2 + 0.1, 0.12, 0.09, "#d8a94a", { r: 0.02, bottom: true });
      for (const y of [0.29, 0.69]) gold.block(0, y, W + 0.012, 0.42, 0.05, 0.05, "#e4ba5c", { r: 0.012, bottom: true });
      for (const x of [-0.19, 0.19]) gold.block(x, 0.29, W + 0.012, 0.05, 0.45, 0.05, "#e4ba5c", { r: 0.012 });
      gold.block(W, 0, W, 0.17, H + 0.02, 0.17, "#d8a94a", { r: 0.03 });
      for (const x of [-0.46, -0.3, 0.3, 0.46]) for (const y of [0.08, H - 0.08]) gold.take(new THREE.SphereGeometry(0.026, 8, 6), "#f2cf7c", new THREE.Matrix4().makeTranslation(x, y, W + 0.045));
      c.take(new THREE.OctahedronGeometry(0.2).scale(0.8, 1, 0.45), "#eaf6ff", R.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.515, W + 0.0))), l.take(new THREE.PlaneGeometry(0.34, 0.38), "#fff", R.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.515, W - 0.06)));
      for (const [m, o] of [[side, w], [gold, g]]) { const q = m.geo().applyMatrix4(R); o.take(q, null), q.dispose(); }
    }
    w.block(0, H - 0.04, 0, W * 2, 0.08, W * 2, "#8a5d34", { r: 0.02 }), g.lathe(0, H + 0.03, 0, [[0, 0.2], [0.05, 0.14, 1], [0.06, 0.07, 1], [0.1, 0.02], [0.3, 0.015], [0.32, 0]], { seg: 24, color: "#e4ba5c" });
    const parts = [["wood", w.geo()], ["gold", g.geo()], ["crystal", c.geo()], ["glow", l.geo()]];
    return { parts, dispose: () => parts.forEach(([, q]) => q.dispose()) };
  }
  /** Its parachute: twelve gores of silk, lime and cream, scalloped at the hem. */
  function canopy() {
    const G = 12, U = 6, V = 9, pos = [], col = [], fl = [], idx = [], A = new THREE.Color("#8fd32c"), B = new THREE.Color("#f5ecd6");
    for (let k = 0; k < G; k++) for (let v = 0; v <= V; v++) for (let u = 0; u <= U; u++) {
      const a = ((k + u / U) / G) * TAU, f = v / V, s = Math.sin((u / U) * Math.PI), th = 0.06 + f * 1.42, r = 2.05 * Math.sin(th) * (1 + 0.07 * s * f), y = 5.4 + 1.5 * Math.cos(th) + 0.1 * s * f * (f > 0.98 ? 1.6 : 1), c = k % 2 ? A : B;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r), col.push(c.r, c.g, c.b), fl.push(0.03 * f * s, 0, 0.05 * f * s);
      if (v < V && u < U) { const i = k * (V + 1) * (U + 1) + v * (U + 1) + u; idx.push(i, i + 1, i + U + 1, i + 1, i + U + 2, i + U + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)), g.setAttribute("aFlap", new THREE.Float32BufferAttribute(fl, 3)), g.setIndex(idx), g.computeVertexNormals();
    return g;
  }
  function ropes() { const p = []; for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, c = Math.round((a / TAU) * 4) * (Math.PI / 2) + Math.PI / 4; p.push(Math.cos(a) * 2.04, 5.52, Math.sin(a) * 2.04, Math.cos(c) * 0.8, 1.02, Math.sin(c) * 0.8); } return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); }
  function plank() { const m = mesher(); m.block(0, -0.3, 0, 0.17, 0.6, 0.05, "#8a5d34", { r: 0.01, bottom: true }); return m.geo(); }

  return {
    make(e) {
      const g = new THREE.Group(), own = [], v = { e, g, own: (m) => (own.push(m), m), add: (o) => (g.add(o), o), tell() {}, commit() {}, live() {}, gone() {} };
      g.position.set(e.x, 0, e.z), scene.add(g), KINDS[e.kind](v);
      v.dispose = () => { v.gone(), scene.remove(g); for (const m of own) m.dispose(); g.traverse((o) => { if (o.name.startsWith("co-mark")) o.material.dispose(); if (o.userData.own) o.geometry.dispose(), o.material.dispose(); }); };
      return v;
    },
    update(dt) {
      for (let i = scars.length - 1; i >= 0; i--) { const s = scars[i]; (s.age += dt), (s.scar.u.uK.value = Math.max(0.0, 1 - s.age / 4)), (s.scar.u.uK.value = Math.max(s.scar.u.uK.value, 0.3)), (s.scar.u.uFade.value = Math.min(1, (16 - s.age) / 5)); const k = Math.max(0, 1 - s.age / 1.5); s.f.scale.setScalar(1), (s.f.visible = k > 0), (s.f.position.y = -(1 - k) * 2.6); if (s.age > 16) scene.remove(s.g), s.scar.material.dispose(), s.f.geometry.dispose(), s.f.material.dispose(), scars.splice(i, 1); }
      for (let i = bits.length - 1; i >= 0; i--) { const p = bits[i], b = p.b; (p.age += dt), (p.v[1] -= 13 * dt), (b.position.x += p.v[0] * dt), (b.position.y += p.v[1] * dt), (b.position.z += p.v[2] * dt), (b.rotation.x += p.w[0] * dt), (b.rotation.y += p.w[1] * dt), (b.rotation.z += p.w[2] * dt); if (b.position.y < 0.05) (b.position.y = 0.05), (p.v[1] = Math.abs(p.v[1]) * 0.3), (p.v[0] *= 0.6), (p.v[2] *= 0.6), p.w.forEach((w, j) => (p.w[j] = w * 0.5)); if (p.age > 2.4) b.scale.multiplyScalar(Math.max(0, 1 - dt * 6)); if (p.age > 3) scene.remove(b), bits.splice(i, 1); }
    },
    dispose() {
      for (const s of scars) scene.remove(s.g), s.scar.material.dispose(), s.f.geometry.dispose(), s.f.material.dispose();
      for (const p of bits) scene.remove(p.b);
      for (const k of keep) k.dispose?.();
      S.dispose();
    },
  };
}
