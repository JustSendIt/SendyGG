// Send Racing's furniture (UNIVERSE.md §4 "Send Racing"): the barriers each course is run between (concrete and a catch
// fence, corrugated steel, dunes, logs, ploughed snow, a stone quay, neon-lit concrete, boulders, whitewash), the start
// (a truss gantry, its screens and five lights), grandstands full of Sendlings, Send's boards, street lamps, the jumps,
// and what stands on the deck to be hit.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { JUMP } from "./courses.js";
import { matOf, TEX } from "../meta/royale/arena-tex.js";
import { bakedNature, plantNature } from "../meta/nature.js";
import { createFans } from "../meta/sports/fans.js";
import { acc, canvasTex, extrude, instanced, paintGeo, scattered, std, byForm } from "./build.js";
import { fbm } from "./themes.js";
import { smooth, lehmer as rngOf } from "../helpers.js";

const mats = new Map();
/** A photo surface's material, one a page, its color as given. */
export function surface(name, o = {}) {
  const k = name + JSON.stringify(o);
  if (!mats.has(k)) {
    const m = matOf(name);
    if (o.tint) {
      // (the photo sets the color as it arrives: the tint is laid over it whenever it's drawn)
      const t = new THREE.Color(o.tint);
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTint = { value: t };
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uTint;").replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= uTint;");
      };
      m.customProgramCacheKey = () => "raceTint1";
    }
    if (o.side) m.side = o.side;
    if (o.colors) m.vertexColors = true;
    mats.set(k, m);
  }
  return mats.get(k);
}
export const meters = (name) => TEX[name]?.m ?? 1;
let STEEL = null;
export const steel = () => (STEEL ??= std({ color: "#aeb4bb", roughness: 0.38, metalness: 0.85, side: THREE.DoubleSide, name: "Galvanized" }));
let DARK = null;
export const darkSteel = () => (DARK ??= std({ color: "#1d2126", roughness: 0.42, metalness: 0.7, name: "DarkSteel" }));

/** Send's boards: four in one picture (each 4 : 1), green, white, lime and black. */
let BOARDS = null;
function boards() {
  if (BOARDS) return BOARDS;
  const W = [["SEND RACING", "#0e3b1c", "#c6f000"], ["SEND IT!", "#f4f7f0", "#137a35"], ["SENDY", "#c6f000", "#0c1a10"], ["$SEND", "#10141a", "#ffffff"]];
  const t = canvasTex(1024, 1024, (g, w) => {
    W.forEach(([s, bg, fg], i) => {
      const y = i * 256;
      (g.fillStyle = bg), g.fillRect(0, y, w, 256);
      (g.fillStyle = fg), g.fillRect(0, y + 236, w, 8), g.fillRect(0, y + 12, w, 8);
      // speed bars either side of the word
      for (let k = 0; k < 4; k++) for (const sx of [0, 1]) {
        const x = sx ? w - 40 - k * 34 : 40 + k * 34;
        g.beginPath(), g.moveTo(x - 12, y + 200), g.lineTo(x + 6, y + 200), g.lineTo(x + 30, y + 56), g.lineTo(x + 12, y + 56), g.fill();
      }
      (g.font = "italic 900 150px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle");
      g.fillText(s, w / 2, y + 134, 640);
    });
  }, { repeat: false });
  return (BOARDS = std({ map: t, roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide, name: "Boards" }));
}
const boardUV = (k) => { const v = 1 - (k + 1) / 4; return [0, v + 0.002, 1, v + 0.002, 1, v + 0.248, 0, v + 0.248]; };

/** A wire mesh you see through: its links near, a grey haze of them far off. */
let MESH = null;
function wire() {
  if (MESH) return MESH;
  const m = new THREE.MeshStandardMaterial({ color: "#aeb6bd", metalness: 0.7, roughness: 0.45, transparent: true, depthWrite: false, side: THREE.DoubleSide, name: "CatchFence" });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = uv;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vW;").replace("#include <color_fragment>", `
      vec2 d = vec2(vW.x + vW.y, vW.x - vW.y) / 0.085, w = fwidth(d); vec2 l = abs(fract(d) - 0.5) * 2.0;
      vec2 on = smoothstep(vec2(0.86) - w, vec2(0.86) + w, l); float a = max(on.x, on.y), haze = smoothstep(0.35, 1.1, max(w.x, w.y));
      float cable = smoothstep(0.03 + fwidth(vW.y), 0.012, abs(fract(vW.y / 0.62 + 0.5) - 0.5) * 0.62);
      diffuseColor.a = max(mix(a, 0.24, haze) * 0.8, cable * 0.95);
      if (diffuseColor.a < 0.02) discard;`);
  };
  m.customProgramCacheKey = () => "raceWire1";
  return (MESH = m);
}

/** Bark round a log, end grain at its ends (one geometry a metre long along x, scaled by its length). */
const logGeo = (r = 1) => {
  const g = new THREE.CylinderGeometry(r, r * 1.04, 1, 14, 1, false).rotateZ(Math.PI / 2);
  const uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) if (Math.abs(n.getX(i)) < 0.5) uv.setXY(i, uv.getY(i) * 2.4, uv.getX(i) * 1.1);
  return g;
};

/** (a generator: engine/breath.js) */
export function* buildTrackside({ K, TH, G, tier, root, renderer, night }) {
  const T = K.T, def = K.def, half = T.half, L = T.length, N = T.N, rnd = rngOf(4177 + def.id.length * 31), { edge, inTunnel, heightAt } = G, culls = [], animated = [], f = {};
  const add = (geo, mat, o = {}) => {
    const m = new THREE.Mesh(geo, mat);
    (m.castShadow = o.shadow ?? tier >= 2), (m.receiveShadow = true), (m.matrixAutoUpdate = false);
    root.add(m);
    return m;
  };
  const scatter = (geo, mat, list, o) => { const s = scattered(root, geo, mat, list, o); culls.push(s); return s; };
  // the barriers are drawn in stretches of about 120 m (what's behind you isn't drawn), none in the tunnel
  const STRETCH = 60, stretches = [];
  for (let i = 0; i < N; i += STRETCH) stretches.push([i, Math.min(N, i + STRETCH)]);
  const p0 = {};
  /** A profile run along both barriers: out from their face, up from the deck; wob(i, out, up, sd) moves a point. */
  function along(profile, mat, { m = 1, crease = 38, color = null, wob = null, rd = false, shadow } = {}) {
    for (const sd of [-1, 1])
      for (const [a, b] of stretches) {
        if (inTunnel(a * T.step) && inTunnel(b * T.step)) continue;
        const at = (i, o, u) => {
          const k = a + i;
          edge(k * T.step, sd * (half + o), p0);
          const q = [p0.x, p0.y + u - (inTunnel(k * T.step) ? 40 : 0), p0.z];
          return wob ? wob(q, k % N, o, u, sd) : q;
        };
        const g = extrude(profile, b - a, at, { m, crease, step: T.step, color, flip: sd < 0 });
        if (rd) g.setAttribute("aRd", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(999), 1));
        add(g, mat, { shadow });
      }
  }
  /** Things every `gap` m along both barriers (o m out). */
  const every = (gap, o, fn, from = 0) => {
    const out = [];
    for (const sd of [-1, 1])
      for (let s = from; s < L - gap * 0.4; s += gap) {
        if (inTunnel(s)) continue;
        const p = edge(s, sd * (half + o), {});
        T.at(s, f);
        const q = fn({ x: p.x, y: p.y, z: p.z, ry: f.yaw }, sd, s); // (never its s: an instance's s is its size)
        if (q) out.push(q);
      }
    return out;
  };
  const straight = (s, by = 1 / 160) => Math.abs(G.kn[Math.floor((((s % L) + L) % L) / T.step) % N]) < by;

  yield;
  // --- the barriers -------------------------------------------------------------------------------------------------------
  const wall = def.wall, box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  if (wall === "jersey" || wall === "neon") {
    const P = wall === "jersey" ? [[0, 0], [0.02, 0.08], [0.17, 0.3], [0.22, 0.8], [0.25, 0.84], [0.37, 0.84], [0.4, 0.8], [0.45, 0.3], [0.6, 0.08], [0.62, 0]] : [[0, 0], [0, 0.66], [0.05, 0.71], [0.4, 0.71], [0.45, 0.66], [0.45, 0]];
    along(P, surface("concrete", wall === "neon" ? { tint: "#6d7180" } : { tint: "#e6e3dc" }), { m: meters("concrete") });
    // cast in lengths: a joint every four meters, a lifting eye on top
    scatter(box, darkSteel(), every(4, wall === "jersey" ? 0.3 : 0.225, (q) => ({ ...q, y: q.y + 0.01, sx: wall === "jersey" ? 0.4 : 0.47, sy: wall === "jersey" ? 0.815 : 0.705, sz: 0.022 })), { cell: 110, far: 130 });
  }
  if (wall === "jersey") {
    // green and white along the foot of it, on the outside of the corners
    const A = acc();
    for (const sd of [-1, 1])
      for (let s = 0, k = 0; s < L - 1.2; s += 1.2, k++) {
        if (straight(s, 1 / 200)) continue;
        const a = edge(s, sd * (half + 0.012), {}), b = edge(s + 1.2, sd * (half + 0.012), {}), c = edge(s + 1.2, sd * (half + 0.155), {}), d = edge(s, sd * (half + 0.155), {});
        const V = [[a.x, a.y + 0.09, a.z], [b.x, b.y + 0.09, b.z], [c.x, c.y + 0.295, c.z], [d.x, d.y + 0.295, d.z]];
        A.quad(...(sd > 0 ? [V[0], V[3], V[2], V[1]] : V), undefined, k % 2 ? "#f1f3ee" : "#1f8f3f");
      }
    if (!A.empty) add(A.geometry(), std({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }), { shadow: false });
  }
  yield;
  if (wall === "jersey" || (wall === "rail" && def.theme === "alpine")) {
    // the catch fence: posts bent over at the top, cables, the mesh between them (city: all round; the pass: its hairpins)
    const all = wall === "jersey", o = all ? 0.72 : 0.5, y0 = all ? 0.1 : 0.7, A = new Map();
    const on = (s, sd) => all || (!straight(s, 1 / 60) && Math.sign(G.kn[Math.floor(s / T.step) % N]) === sd);
    for (const sd of [-1, 1])
      for (let i = 0; i < N; i += 2) {
        const s = i * T.step;
        if (!on(s, sd)) continue;
        const a = edge(s, sd * (half + o), {}), b = edge(s + 2 * T.step, sd * (half + o), {}), a2 = edge(s, sd * (half + o - 0.42), {}), b2 = edge(s + 2 * T.step, sd * (half + o - 0.42), {}), key = Math.floor(i / STRETCH) * sd;
        const q = A.get(key) ?? A.set(key, acc()).get(key), w = 2 * T.step;
        q.quad([a.x, a.y + y0, a.z], [b.x, b.y + y0, b.z], [b.x, b.y + 3.3, b.z], [a.x, a.y + 3.3, a.z], [s, 0, s + w, 0, s + w, 3.3 - y0, s, 3.3 - y0]);
        q.quad([a.x, a.y + 3.3, a.z], [b.x, b.y + 3.3, b.z], [b2.x, b2.y + 3.75, b2.z], [a2.x, a2.y + 3.75, a2.z], [s, 3.3 - y0, s + w, 3.3 - y0, s + w, 3.9 - y0, s, 3.9 - y0]);
      }
    for (const q of A.values()) (add(q.geometry(), wire(), { shadow: false }).renderOrder = 3);
    const post = mergeGeometries([new THREE.CylinderGeometry(0.045, 0.05, 3.3, 8).translate(0, 1.65, 0), new THREE.CylinderGeometry(0.04, 0.045, 0.62, 8).translate(0, 0.31, 0).rotateZ(0.75).translate(0, 3.28, 0)]);
    scatter(post, darkSteel(), every(4, o + 0.05, (q, sd, s) => on(s, sd) && { ...q, ry: Math.atan2(sd * Math.cos(f.yaw) * -1, sd * Math.sin(f.yaw)) + (sd > 0 ? Math.PI : Math.PI) }), { cell: 120, far: 320, shadow: tier >= 3 });
    // Send's boards along the straights
    if (all) {
      const B = acc();
      let k = 0;
      for (const sd of [-1, 1])
        for (let s = 14; s < L - 8; s += 7.5, k++) {
          if (!straight(s) || !straight(s + 6)) continue;
          const a = edge(s, sd * (half + 0.66), {}), b = edge(s + 6, sd * (half + 0.66), {});
          const V = [[a.x, a.y + 0.98, a.z], [b.x, b.y + 0.98, b.z], [b.x, b.y + 2.48, b.z], [a.x, a.y + 2.48, a.z]], u = boardUV(k % 4);
          B.quad(...V, sd < 0 ? u : [u[2], u[1], u[0], u[1], u[0], u[5], u[2], u[5]]);
        }
      if (!B.empty) add(B.geometry(), boards());
    }
  }
  yield;
  if (wall === "rail") {
    // corrugated steel on H posts, a block between them, reflectors
    const beam = [[0.14, 0.42], [0.13, 0.44], [0.03, 0.475], [0.02, 0.49], [0.02, 0.53], [0.03, 0.545], [0.1, 0.578], [0.105, 0.6], [0.1, 0.622], [0.03, 0.655], [0.02, 0.67], [0.02, 0.71], [0.03, 0.725], [0.13, 0.76], [0.14, 0.78]];
    along(beam, steel(), { crease: 80 });
    const post = mergeGeometries([new THREE.BoxGeometry(0.11, 0.95, 0.012).translate(0, 0.4, -0.05), new THREE.BoxGeometry(0.11, 0.95, 0.012).translate(0, 0.4, 0.05), new THREE.BoxGeometry(0.012, 0.95, 0.1).translate(0, 0.4, 0), new THREE.BoxGeometry(0.13, 0.3, 0.13).translate(-0.02, 0.6, 0)]);
    scatter(post, steel(), every(2, 0.24, (q) => q), { cell: 120, far: 260 });
    const eye = mergeGeometries([paintGeo(new THREE.BoxGeometry(0.03, 0.1, 0.1), "#ffb43a"), paintGeo(new THREE.BoxGeometry(0.045, 0.13, 0.13), "#22262b")]);
    scatter(eye, std({ vertexColors: true, roughness: 0.25, emissive: "#ff9a1f", emissiveIntensity: 0.12 }), every(8, 0.05, (q) => ({ ...q, y: q.y + 0.6 })), { cell: 120, far: 170 });
  }
  yield;
  if (wall === "berm") {
    // the dune's own foot: sand heaped up along the track, wind-cut
    along([[0, 0], [0.35, 0.5], [0.9, 0.86], [1.7, 1.05], [2.7, 0.9], [4, 0.35], [5.4, -0.55]], G.land, {
      crease: 200, rd: true, shadow: true,
      wob: ([x, y, z], i, o, u) => { const n = fbm(x / 9, z / 9, 3), e = Math.min(1, o / 0.8); return [x + n * 0.35 * e, y + (u > 0.05 ? n * 0.42 * e + 0.12 * fbm(x / 2.4, z / 2.4, 2) * e : 0), z + n * 0.3 * e]; },
    });
  }
  yield;
  if (wall === "snow") {
    // what the plough threw up: broken along its crest
    along([[0, 0], [0.12, 0.34], [0.4, 0.68], [0.95, 0.98], [1.6, 0.86], [2.4, 0.42], [3.4, -0.4]], G.land, {
      crease: 200, rd: true, shadow: true,
      wob: ([x, y, z], i, o, u) => { const n = fbm(x / 3.1, z / 3.1, 3), k = Math.min(1, o / 0.5); return [x + n * 0.2 * k, y + (u > 0.05 ? n * 0.36 * k + 0.16 * fbm(x / 0.9, z / 0.9, 2) * k : 0), z + n * 0.2 * k]; },
    });
    const pole = mergeGeometries([paintGeo(new THREE.CylinderGeometry(0.035, 0.04, 2.6, 10).translate(0, 1.3, 0), (x, y) => (Math.floor(y / 0.45) % 2 ? "#1f8f3f" : "#f3f5f0")), paintGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.18, 10).translate(0, 2.45, 0), "#c6f000")]);
    scatter(pole, std({ vertexColors: true, roughness: 0.5, emissive: "#c6f000", emissiveIntensity: 0.03 }), every(16, 0.85, (q) => ({ ...q, rx: (rnd() - 0.5) * 0.16, rz: (rnd() - 0.5) * 0.16 })), { cell: 150, far: 420, shadow: true });
  }
  yield;
  if (wall === "logs") {
    // two rails of peeled trunks lashed to posts
    const bark = surface("darkwood", { tint: "#cdb79c" }), rails = [];
    for (const [u, r, o] of [[0.36, 0.13, 0.14], [0.72, 0.115, 0.12]])
      for (const sd of [-1, 1])
        for (let s = 0; s < L - 2; s += 5) {
          const a = edge(s, sd * (half + o), {}), b = edge(Math.min(L, s + 5), sd * (half + o), {}), len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), k = r * (0.86 + rnd() * 0.3);
          rails.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + u, z: (a.z + b.z) / 2, ry: Math.atan2(-(b.z - a.z), b.x - a.x), rz: Math.asin((b.y - a.y) / len), sx: len + 0.34, sy: k, sz: k });
        }
    scatter(logGeo(), bark, rails, { cell: 110, far: 420, shadow: true });
    scatter(new THREE.CylinderGeometry(0.13, 0.15, 1.35, 12).translate(0, 0.35, 0), bark, every(5, 0.36, (q) => ({ ...q, ry: rnd() * 6, s: 0.9 + rnd() * 0.25, rz: (rnd() - 0.5) * 0.1 })), { cell: 110, far: 300, shadow: true });
    const rope = new THREE.TorusGeometry(0.17, 0.022, 6, 14).rotateX(Math.PI / 2);
    scatter(rope, std({ color: "#b79a63", roughness: 1 }), [...every(5, 0.27, (q) => ({ ...q, y: q.y + 0.36, sx: 1.35, sz: 1.1 })), ...every(5, 0.27, (q) => ({ ...q, y: q.y + 0.72, sx: 1.35, sz: 1.1 }))], { cell: 110, far: 90 });
  }
  yield;
  if (wall === "quay") {
    along([[0, 0], [0.02, 0.46], [-0.03, 0.47], [-0.03, 0.58], [0, 0.61], [0.56, 0.61], [0.59, 0.58], [0.59, 0.47], [0.54, 0.46], [0.54, 0]], surface("stone", { tint: "#cfc6b8" }), { m: meters("stone") });
    // iron bollards, a chain slung between them
    const boll = paintGeo(new THREE.LatheGeometry([[0.15, 0], [0.15, 0.05], [0.09, 0.09], [0.085, 0.42], [0.13, 0.47], [0.14, 0.52], [0.1, 0.57], [0, 0.59]].map(([x, y]) => new THREE.Vector2(x, y)), 18), "#ffffff");
    scatter(boll, darkSteel(), every(8, 0.28, (q) => ({ ...q, y: q.y + 0.6 })), { cell: 120, far: 200, shadow: true });
  }
  if (wall === "whitewall") along([[0, 0], [0.015, 0.7], [0.05, 0.82], [0.14, 0.9], [0.25, 0.93], [0.36, 0.9], [0.45, 0.82], [0.485, 0.7], [0.5, 0]], surface("white"), { m: meters("white"), crease: 60 });
  yield;
  if (wall === "rocks") {
    // boulders pushed to the side, shoulder to shoulder
    const pts = [];
    for (const sd of [-1, 1])
      for (let s = 0; s < L; s += 1.25 + rnd() * 0.5) {
        const k = 0.62 + rnd() * 0.42, p = edge(s, sd * (half + 0.62 + rnd() * 0.3), {});
        pts.push({ x: p.x, y: p.y - 0.12, z: p.z, s: k, sy: k * (0.9 + rnd() * 0.35), ry: rnd() * 6.28 });
        if (rnd() < 0.55) { const q = edge(s, sd * (half + 1.7 + rnd() * 1.3), {}); pts.push({ x: q.x, y: q.y - 0.2, z: q.z, s: k * (0.9 + rnd() * 0.8), ry: rnd() * 6.28 }); }
      }
    stones(pts, "frontier", 130);
  }
  /** Real rocks (meta/nature.js) in cells, near ones in full and far ones lighter. */
  function stones(pts, region, cell = 160, near = 70, far = 900) {
    if (pts.length) culls.push(byForm(root, plantNature("rock", region, pts, { detail: tier >= 3 ? 6 : 4 }), { cell, near: tier > 1 ? near : 0, far }));
  }
  yield;
  if (wall === "neon") {
    // a tube of light along the top, its color running round the course
    const hue = (s) => { const c = ["#eafff4", "#00d9ff", "#9ee81f", "#ffb340"], u = ((s / L) * 8) % 4, k = Math.floor(u); return new THREE.Color(c[k]).lerp(new THREE.Color(c[(k + 1) % 4]), smooth(0.35, 1, u - k)); };
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, name: "RaceTube" });
    m.color.setScalar(3.2);
    along([[0.16, 0.74], [0.16, 0.79], [0.2, 0.82], [0.25, 0.82], [0.29, 0.79], [0.29, 0.74]], m, { crease: 200, shadow: false, color: () => "#ffffff" });
    // each stretch its own colors (laid on after: the profile knows only its own edges)
    const glow = acc();
    for (const sd of [-1, 1])
      for (let i = 0; i < N; i += 2) {
        const s = i * T.step, a = edge(s, sd * (half + 0.02), {}), b = edge(s + 2 * T.step, sd * (half + 0.02), {}), c = edge(s + 2 * T.step, sd * (half - 3.4), {}), d = edge(s, sd * (half - 3.4), {});
        glow.quad([a.x, a.y + 0.06, a.z], [b.x, b.y + 0.06, b.z], [c.x, c.y + 0.06, c.z], [d.x, d.y + 0.06, d.z], [0, 0, 0, 1, 1, 1, 1, 0], hue(s));
      }
    const gm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, side: THREE.DoubleSide, vertexColors: true, name: "RaceTubeGlow",
      vertexShader: "varying vec2 vUv; varying vec3 vC; void main() { vUv = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vUv; varying vec3 vC; void main() { float k = 1.0 - vUv.x; gl_FragColor = vec4(vC * (k * k * 0.3 + exp(-vUv.x * 14.0) * 0.5), 1.0); }",
    });
    add(glow.geometry(), gm, { shadow: false });
    root.traverse((o) => {
      if (o.material !== m) return;
      const p = o.geometry.attributes.position, c = o.geometry.attributes.color, cc = {};
      for (let i = 0; i < p.count; i += 6) { T.nearest(p.getX(i), p.getZ(i), -1, cc); const h = hue(cc.s ?? 0); for (let j = 0; j < 6 && i + j < p.count; j++) c.setXYZ(i + j, h.r, h.g, h.b); }
    });
  }

  yield;
  // --- the start: a truss over the line, Send's screens, five lights ------------------------------------------------------
  const lights = [];
  {
    const g = new THREE.Group(), st = T.at(0, {}), W = half + 1.7, parts = [], tube = (a, b, r = 0.055) => {
      const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()), len = v.length();
      parts.push(new THREE.CylinderGeometry(r, r, len, 10).applyQuaternion(q).translate(a[0] + v.x / 2, a[1] + v.y / 2, a[2] + v.z / 2));
    };
    g.position.set(st.x, st.y, st.z), (g.rotation.y = st.yaw);
    // a box truss: four chords, a lattice between them
    const truss = (P, Q, w, n) => {
      const d = new THREE.Vector3(...Q).sub(new THREE.Vector3(...P)), up = Math.abs(d.y) > Math.abs(d.x), at = (k, i) => { const u = k / n, e = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i % 4]; return [P[0] + d.x * u + (up ? (e[0] * w) / 2 : 0), P[1] + d.y * u + (up ? 0 : (e[0] * w) / 2), P[2] + (e[1] * w) / 2]; };
      for (let i = 0; i < 4; i++) {
        tube(at(0, i), at(n, i), 0.07);
        for (let k = 0; k < n; k++) tube(at(k, i), at(k + 1, i + 1), 0.032), tube(at(k + 1, i), at(k + 1, i + 1), 0.032);
      }
    };
    for (const sd of [-1, 1]) truss([sd * W, 0, 0], [sd * W, 9.3, 0], 0.8, 10);
    truss([-W, 8.9, 0], [W, 8.9, 0], 0.8, 18);
    const frame = new THREE.Mesh(mergeGeometries(parts), steel());
    frame.castShadow = true;
    const feet = acc();
    for (const sd of [-1, 1]) feet.box(sd * W, 0, 0, 1.7, 0.45, 1.9, 0, "#ffffff", meters("concrete"));
    g.add(frame, new THREE.Mesh(feet.geometry(), surface("concrete")));
    // the screen: a dot matrix, its words moving over it
    const pic = canvasTex(2048, 192, (c, w, h) => {
      (c.fillStyle = "#04070a"), c.fillRect(0, 0, w, h);
      (c.textBaseline = "middle"), (c.fillStyle = "#c6f000"), (c.font = "italic 900 118px system-ui, sans-serif");
      c.textAlign = "left", c.fillText("SEND RACING", 60, h / 2 + 6);
      (c.fillStyle = "#ffffff"), (c.textAlign = "right"), (c.font = "900 104px system-ui, sans-serif"), c.fillText(def.name.toUpperCase(), w - 60, h / 2 + 6, 980);
      for (let k = 0; k < 6; k++) (c.fillStyle = "#1fae4b"), c.beginPath(), c.moveTo(900 + k * 26, 150), c.lineTo(914 + k * 26, 150), c.lineTo(940 + k * 26, 42), c.lineTo(926 + k * 26, 42), c.fill();
    }, { repeat: false });
    const led = std({ color: "#050607", roughness: 0.3, metalness: 0.2, emissive: "#ffffff", emissiveMap: pic, emissiveIntensity: night > 0.3 ? 1.7 : 2.6, name: "RaceScreen" });
    led.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nvec2 d = vEmissiveMapUv * vec2(420.0, 40.0), a = fwidth(d); vec2 l = smoothstep(vec2(0.5) + a, vec2(0.28), abs(fract(d) - 0.5)); totalEmissiveRadiance *= mix(0.35, l.x * l.y * 1.6, smoothstep(0.9, 0.25, max(a.x, a.y)));");
    };
    led.customProgramCacheKey = () => "raceLed1";
    const sw = Math.min(half * 1.72, 15), sh = sw * (192 / 2048);
    const rimG = [];
    for (const z of [-0.5, 0.5]) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), led);
      s.position.set(0, 8.95, z * 1.13), (s.rotation.y = z < 0 ? Math.PI : 0);
      g.add(s);
      rimG.push(new THREE.BoxGeometry(sw + 0.2, sh + 0.2, 0.1).translate(0, 8.95, z * 1.0));
    }
    // the lights: five pods, each a deep hood over its lamp
    const pods = [new THREE.BoxGeometry(6.4, 0.24, 0.24).translate(0, 7.95, -0.4)];
    for (let k = 0; k < 5; k++) {
      const x = (k - 2) * 1.2;
      pods.push(new THREE.BoxGeometry(0.98, 1.06, 0.26).translate(x, 7.3, -0.4), new THREE.CylinderGeometry(0.44, 0.44, 0.34, 28, 1, true, -Math.PI * 0.02, Math.PI * 1.04).rotateX(Math.PI / 2).rotateZ(-Math.PI / 2).translate(x, 7.3, -0.68));
      const m = new THREE.MeshBasicMaterial({ color: "#2a0a0a" }), l = new THREE.Mesh(new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 0.4), m);
      l.position.set(x, 7.3, -0.53);
      g.add(l), lights.push(m);
    }
    const hood = new THREE.Mesh(mergeGeometries([...rimG, ...pods].map((q) => q.toNonIndexed())), Object.assign(darkSteel().clone(), { side: THREE.DoubleSide }));
    hood.castShadow = true;
    g.add(hood);
    root.add(g);
  }

  yield;
  // --- the stands: concrete steps, seats, a roof on trusses, Sendlings in every other seat ----------------------------------
  const seats = [], ready = [], stands = [];
  {
    const A = acc(), S = acc(), P = acc(), COL = ["#1f8f3f", "#c6f000", "#f1f3ee"], tube = [];
    const stand = (s, sd, len, rows, back) => {
      const c = T.at(s, {}), out = half + back;
      // (only where there's room and dry, level ground)
      const spot = (a, o) => [c.x + c.fx * a + c.rx * sd * (out + o), c.z + c.fz * a + c.rz * sd * (out + o)];
      let lo = Infinity, hi = -Infinity;
      for (const a of [-len / 2, 0, len / 2]) for (const o of [0, rows * 0.45, rows * 0.9]) {
        const [x, z] = spot(a, o);
        if (!G.dry(x, z) || T.nearest(x, z, -1, {}).d < half + back - 1.5) return false;
        const h = heightAt(x, z);
        (lo = Math.min(lo, h)), (hi = Math.max(hi, h));
      }
      if (hi - lo > 5) return false;
      stands.push({ x: c.x, z: c.z, fx: c.fx, fz: c.fz, rx: c.rx * sd, rz: c.rz * sd, a: len / 2, o: out + rows * 0.9 });
      const y0 = Math.max(hi, c.y) - 0.1, V = (a, o, y) => { const [x, z] = spot(a, o); return [x, y, z]; }, F = Math.atan2(-c.rx * sd, -c.rz * sd);
      for (let r = 0; r < rows; r++) {
        const o = r * 0.9, y = y0 + 0.8 + r * 0.46, q = (p1, p2, p3, p4, u, B = A) => (sd > 0 ? B.quad(p1, p2, p3, p4, u) : B.quad(p2, p1, p4, p3, u)), m = meters("concrete"), l = len / m;
        q(V(-len / 2, o, y - 0.46 - (r ? 0 : 3)), V(-len / 2, o, y), V(len / 2, o, y), V(len / 2, o, y - 0.46 - (r ? 0 : 3)), [0, 0, 0, 0.3, l, 0.3, l, 0]);
        q(V(-len / 2, o, y), V(-len / 2, o + 0.9, y), V(len / 2, o + 0.9, y), V(len / 2, o, y), [0, 0, 0, 0.3, l, 0.3, l, 0]);
        for (let a = -len / 2 + 0.6; a < len / 2 - 0.4; a += 0.56) {
          if (Math.abs(((a + len / 2) % 12) - 6) < 0.7) continue; // (the aisles)
          const [x, z] = spot(a, o + 0.42), cc = COL[(Math.floor((a + len / 2) / 12) + (r > rows * 0.6 ? 1 : 0)) % 3];
          S.box(x, y + 0.3, z, 0.46, 0.05, 0.4, F, cc), S.box(...(() => { const [x2, z2] = spot(a, o + 0.63); return [x2, y + 0.33, z2]; })(), 0.46, 0.4, 0.05, F, cc);
          if (rnd() < 0.62) seats.push([x, y + 0.34, z, F]);
        }
      }
      const D = rows * 0.9, top = y0 + 0.8 + rows * 0.46;
      // its sides and back, the roof on its frames
      for (const e of [-1, 1]) for (let r = 0; r < rows; r++) {
        const a = (e * len) / 2, y = y0 + 0.8 + r * 0.46, q = [V(a, r * 0.9, y0 - 3), V(a, r * 0.9 + 0.9, y0 - 3), V(a, r * 0.9 + 0.9, y), V(a, r * 0.9, y)];
        e * sd > 0 ? A.quad(q[0], q[3], q[2], q[1], [0, 0, 0, 1, 0.3, 1, 0.3, 0]) : A.quad(...q, [0, 0, 0.3, 0, 0.3, 1, 0, 1]);
      }
      const b = [V(-len / 2, D, y0 - 3), V(len / 2, D, y0 - 3), V(len / 2, D, top + 0.9), V(-len / 2, D, top + 0.9)], l = len / meters("concrete");
      sd > 0 ? A.quad(b[0], b[1], b[2], b[3], [0, 0, l, 0, l, 2, 0, 2]) : A.quad(b[1], b[0], b[3], b[2], [0, 0, l, 0, l, 2, 0, 2]);
      const line = (p, q, r = 0.09) => { const v = new THREE.Vector3(...q).sub(new THREE.Vector3(...p)); tube.push(new THREE.CylinderGeometry(r, r, v.length(), 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())).translate(p[0] + v.x / 2, p[1] + v.y / 2, p[2] + v.z / 2)); };
      const y1 = top + 3.4;
      for (let a = -len / 2; a <= len / 2 + 0.1; a += len / 5) {
        line(V(a, D + 0.3, y0 - 1), V(a, D + 0.3, y1 - 0.4), 0.14), line(V(a, D + 0.3, y1 - 0.5), V(a, -1.6, y1 + 0.7), 0.1), line(V(a, D + 0.3, y1 - 1.7), V(a, D * 0.35, y1 + 0.3), 0.08);
      }
      const R = [V(-len / 2 - 0.6, D + 1, y1 - 0.45), V(len / 2 + 0.6, D + 1, y1 - 0.45), V(len / 2 + 0.6, -2, y1 + 0.85), V(-len / 2 - 0.6, -2, y1 + 0.85)], up = (v, k) => [v[0], v[1] + k, v[2]];
      const face = (q) => (sd > 0 ? P.quad(q[3], q[2], q[1], q[0], [0, 0, len / 2, 0, len / 2, 5, 0, 5], "#e9ece6") : P.quad(q[0], q[1], q[2], q[3], [0, 0, len / 2, 0, len / 2, 5, 0, 5], "#e9ece6"));
      face(R), face([...R].reverse().map((v) => up(v, 0.16)));
      // Send's board along the roof's front
      P.quad(...(sd > 0 ? [R[2], R[3], up(R[3], 0.9), up(R[2], 0.9)] : [R[3], R[2], up(R[2], 0.9), up(R[3], 0.9)]), [0, 0, 1, 0, 1, 1, 0, 1], "#1f8f3f");
      return true;
    };
    const flatCity = TH.flatY != null, back = flatCity ? 1.6 : 5;
    stand(-26, 1, 58, 11, back) || stand(-26, -1, 58, 11, back) || stand(-40, 1, 34, 8, back);
    if (!flatCity) {
      stand(28, 1, 34, 9, back);
      // and one looking down on the tightest corners
      const tight = [];
      for (let i = 0; i < N; i += 10) if (Math.abs(G.kn[i]) > 1 / 60 && Math.abs(i * T.step - L / 2) < L / 2 - 120) tight.push(i);
      let last = -1e9, made = 0;
      for (const i of tight) if (i * T.step - last > 420 && made < 2 && stand(i * T.step - 46, Math.sign(G.kn[i]) || 1, 30, 8, back)) (last = i * T.step), made++;
    }
    if (!A.empty) {
      add(A.geometry(), surface("concrete")), add(S.geometry(), std({ vertexColors: true, roughness: 0.45 })), add(P.geometry(), std({ vertexColors: true, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }));
      add(mergeGeometries(tube), steel());
    }
  }
  yield;
  if (seats.length && tier >= 2) {
    const kits = [["#c6f000", "#1f8f3f", "#ffffff"], ["#7ee05a", "#ffffff", "#1f8f3f"], ["#ffd23f", "#1f8f3f", "#0c1a10"], ["#5fd0ff", "#ffffff", "#c6f000"], ["#ff9d4d", "#ffffff", "#1f8f3f"], ["#b9f27c", "#0c1a10", "#c6f000"]], own = rngOf(5003 + def.id.length * 31); // (theirs alone: they come when their pictures are in, and what's built meanwhile stands where it does for everybody)
    ready.push(createFans(renderer, tier >= 3 ? seats : seats.filter((_, i) => i % 2), () => { const k = kits[Math.floor(own() * kits.length)]; return { primary: k[0], secondary: k[1], accent: k[2] }; }, { scale: 0.66 }).then((F) => {
      if (!F) return;
      root.add(F.mesh);
      animated.push((t, dt) => F.tick(dt, 0.5));
    }).catch((e) => console.warn("racing: fans", e)));
  }

  yield;
  // --- the jumps: a steel kicker with its lip lit, logs to hop, humpback bridges --------------------------------------------
  {
    const A = acc(), Lp = acc();
    for (const j of K.jumps) {
      if (j.bridge || j.log) continue;
      const n = 8, H = 0.55, o = half - 0.2, V = (s, a, y) => { const p = edge(s, a, {}); return [p.x, p.y + y, p.z]; };
      for (let k = 0; k < n; k++) {
        const sa = j.s - JUMP.len + (JUMP.len * k) / n, sb = j.s - JUMP.len + (JUMP.len * (k + 1)) / n, ya = 0.035 + (k / n) ** 1.15 * (H - 0.035), yb = 0.035 + ((k + 1) / n) ** 1.15 * (H - 0.035);
        A.quad(V(sa, -o, ya), V(sa, o, ya), V(sb, o, yb), V(sb, -o, yb), [-o / 2, (k * JUMP.len) / n / 2, o / 2, (k * JUMP.len) / n / 2, o / 2, ((k + 1) * JUMP.len) / n / 2, -o / 2, ((k + 1) * JUMP.len) / n / 2]);
        for (const sd of [-1, 1]) { const q = [V(sa, sd * o, 0), V(sb, sd * o, 0), V(sb, sd * o, yb), V(sa, sd * o, ya)]; sd > 0 ? A.quad(q[0], q[1], q[2], q[3]) : A.quad(q[1], q[0], q[3], q[2]); }
        // chevrons painted up it
        if (k % 2) for (const sd of [-1, 1]) Lp.quad(V(sa, sd > 0 ? 0 : -o, ya + 0.008), V(sa, sd > 0 ? o : 0, ya + 0.008), V(sb, sd > 0 ? o : 0, yb + 0.008), V(sb, sd > 0 ? 0 : -o, yb + 0.008), undefined, "#c6f000");
      }
      A.quad(V(j.s, o, 0), V(j.s, -o, 0), V(j.s, -o, H), V(j.s, o, H));
    }
    if (!A.empty) {
      add(A.geometry(), surface("steel", { side: THREE.DoubleSide })), add(Lp.geometry(), std({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide, emissive: "#c6f000", emissiveIntensity: night > 0.3 ? 0.5 : 0.06 }), { shadow: false });
    }
    const logs = K.jumps.filter((j) => j.log).map((j) => { const p = edge(j.s - 0.6, 0, {}); return { x: p.x, y: p.y + 0.24, z: p.z, ry: T.at(j.s, {}).yaw, sx: half * 2 + 2.4, sy: 0.36, sz: 0.36 }; });
    if (logs.length) root.add(instanced(logGeo(), surface("moss", { tint: "#b9a184" }), logs, { shadow: true }));
    // stone arches under a bridge, its parapets
    const B = acc(), m = meters("stone");
    for (const j of K.jumps.filter((x) => x.bridge)) {
      const n = 18, r = 7.4, fr = T.at(j.s, {});
      for (const sd of [-1, 1])
        for (let k = 0; k < n; k++) {
          const P = (a) => { const u = Math.cos(a) * r; return [fr.x + fr.fx * u + fr.rx * sd * (half + 0.62), fr.y - 3.1 + Math.sin(a) * 2.5, fr.z + fr.fz * u + fr.rz * sd * (half + 0.62)]; };
          const a0 = Math.PI * (k / n), a1 = Math.PI * ((k + 1) / n), p = P(a0), q = P(a1), y = fr.y + 0.5, U = [Math.cos(a0) * r / m, p[1] / m, Math.cos(a1) * r / m, q[1] / m, Math.cos(a1) * r / m, y / m, Math.cos(a0) * r / m, y / m];
          sd > 0 ? B.quad(q, p, [p[0], y, p[2]], [q[0], y, q[2]], [U[2], U[3], U[0], U[1], U[6], U[7], U[4], U[5]]) : B.quad(p, q, [q[0], y, q[2]], [p[0], y, p[2]], U);
          if (sd > 0) { const o = P(a0), i = P(a1), w = half * 2 + 1.24, d = [-fr.rx * w, 0, -fr.rz * w]; B.quad(o, i, [i[0] + d[0], i[1], i[2] + d[2]], [o[0] + d[0], o[1], o[2] + d[2]], [0, 0, 0.6, 0, 0.6, w / m, 0, w / m]); }
        }
    }
    if (!B.empty) add(B.geometry(), surface("stone", { side: THREE.DoubleSide, tint: "#c9bda9" }));
  }

  yield;
  // --- on the deck: what you can hit -----------------------------------------------------------------------------------------
  const obstacles = new Map();
  {
    const by = new Map(), lathe = (pts, n = 22) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n), join = (...l) => mergeGeometries(l.map((q) => q.toNonIndexed()));
    for (const o of K.obstacles) (by.get(o.k) ?? by.set(o.k, []).get(o.k)).push(o);
    const nat = (kind, look, seed, s) => { const n = bakedNature(kind, look, seed), q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.BufferAttribute(n.pos.slice(), 3)), q.setAttribute("normal", new THREE.BufferAttribute(n.nrm.slice(), 3)), q.setAttribute("color", new THREE.BufferAttribute(n.col.slice(), 3)), q.setAttribute("uv", new THREE.BufferAttribute(new Float32Array((n.pos.length / 3) * 2), 2)); return q.scale(s, s, s); };
    const red = def.theme === "canyon" || def.theme === "desert";
    const GEO = {
      cone: () => join(paintGeo(new THREE.BoxGeometry(0.56, 0.05, 0.56).translate(0, 0.025, 0), "#1c1d20"), paintGeo(lathe([[0.22, 0.05], [0.2, 0.09], [0.05, 0.72], [0.035, 0.75], [0, 0.75]]), (x, y) => ((y > 0.28 && y < 0.42) || (y > 0.52 && y < 0.6) ? "#f4f6f1" : "#ff5a14"))),
      barrel: () => paintGeo(lathe([[0, 0], [0.4, 0], [0.42, 0.03], [0.42, 0.28], [0.445, 0.31], [0.42, 0.34], [0.42, 0.61], [0.445, 0.64], [0.42, 0.67], [0.42, 0.92], [0.4, 0.95], [0.38, 0.92], [0, 0.92]], 28), (x, y) => (y > 0.36 && y < 0.6 ? "#f1f3ee" : "#1f8f3f")),
      bale: () => { const g = new THREE.CylinderGeometry(0.75, 0.75, 1.1, 30, 6).translate(0, 0.55, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.03 * Math.sin(p.getY(i) * 40 + Math.atan2(p.getZ(i), p.getX(i)) * 9); p.setX(i, p.getX(i) * k), p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals(); return paintGeo(g, (x, y, z) => new THREE.Color("#d7b45a").multiplyScalar(0.82 + 0.3 * Math.abs(Math.sin(y * 53 + Math.atan2(z, x) * 21)))); },
      snowman: () => join(paintGeo(new THREE.SphereGeometry(0.62, 24, 18).translate(0, 0.52, 0), "#f4f8ff"), paintGeo(new THREE.SphereGeometry(0.44, 24, 18).translate(0, 1.27, 0), "#f4f8ff"), paintGeo(new THREE.SphereGeometry(0.31, 24, 18).translate(0, 1.84, 0), "#f7faff"), paintGeo(new THREE.ConeGeometry(0.05, 0.3, 10).rotateX(Math.PI / 2).translate(0, 1.83, 0.42), "#ff8a1f"), ...[-0.1, 0.1].map((x) => paintGeo(new THREE.SphereGeometry(0.035, 10, 8).translate(x, 1.93, 0.28), "#15171a")), ...[1.12, 1.3, 1.46].map((y) => paintGeo(new THREE.SphereGeometry(0.036, 10, 8).translate(0, y, 0.43), "#15171a")), paintGeo(new THREE.TorusGeometry(0.3, 0.075, 10, 24).rotateX(Math.PI / 2).translate(0, 1.6, 0), "#1f8f3f"), paintGeo(new THREE.BoxGeometry(0.13, 0.42, 0.05).rotateX(-0.12).translate(0.16, 1.4, 0.4), "#c6f000"), paintGeo(lathe([[0, 0], [0.42, 0], [0.42, 0.03], [0.24, 0.05], [0.23, 0.34], [0, 0.34]]).translate(0, 2.07, 0), "#14181c")),
      crate: () => { const l = [], w = 1.1, h = 0.85; l.push(paintGeo(new THREE.BoxGeometry(w * 0.94, h * 0.94, w * 0.94).translate(0, h / 2, 0), "#8a6236")); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) l.push(paintGeo(new THREE.BoxGeometry(0.1, h, 0.1).translate((a * (w - 0.1)) / 2, h / 2, (b * (w - 0.1)) / 2), "#c19256")); for (const y of [0.05, h - 0.05]) for (const e of [-1, 1]) l.push(paintGeo(new THREE.BoxGeometry(w - 0.18, 0.1, 0.05).translate(0, y, (e * (w - 0.04)) / 2), "#b98a4f"), paintGeo(new THREE.BoxGeometry(0.05, 0.1, w - 0.18).translate((e * (w - 0.04)) / 2, y, 0), "#b98a4f")); return join(...l); },
      tumble: () => { const l = [], r = rngOf(9); for (let k = 0; k < 16; k++) l.push(paintGeo(new THREE.TorusGeometry(0.34 + r() * 0.24, 0.012, 4, 18, Math.PI * (1 + r())).rotateX(r() * 6).rotateY(r() * 6).translate((r() - 0.5) * 0.18, 0.6 + (r() - 0.5) * 0.18, (r() - 0.5) * 0.18), r() < 0.5 ? "#9c8152" : "#7b633c")); return join(...l); },
      bollard: () => paintGeo(lathe([[0.17, 0], [0.17, 0.06], [0.11, 0.11], [0.1, 0.66], [0.14, 0.7], [0.14, 0.76], [0.09, 0.84], [0, 0.88]]), (x, y) => (y > 0.5 && y < 0.62 ? "#c6f000" : "#23282d")),
      barrier: () => { const s = new THREE.Shape(); s.moveTo(-0.3, 0), s.lineTo(0.3, 0), s.lineTo(0.27, 0.16), s.lineTo(0.13, 0.34), s.lineTo(0.1, 0.8), s.quadraticCurveTo(0, 0.88, -0.1, 0.8), s.lineTo(-0.13, 0.34), s.lineTo(-0.27, 0.16); return paintGeo(new THREE.ExtrudeGeometry(s, { depth: 1.14, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, steps: 6 }).translate(0, 0, -0.57).rotateY(Math.PI / 2), (x) => (Math.abs(x) < 0.3 ? "#1f8f3f" : "#f1f3ee")); },
      rock: () => nat("boulder", red ? { rock: "#c07a52", rock2: "#8a4632", moss: "#56783a", mossAmt: 0, lichen: 0.08, lichenCol: "#d8a040", varnish: 0.5, strata: 0.85 } : { rock: "#8f8b84", rock2: "#5d5a56", moss: "#56783a", mossAmt: 0.35, lichen: 0.35, lichenCol: "#c9cdb0", varnish: 0, strata: 0.15 }, 3, 1.05),
    };
    for (const [k, list] of by) {
      const geo = GEO[k]();
      const m = instanced(geo, std({ vertexColors: true, roughness: { cone: 0.5, barrel: 0.38, bollard: 0.4, barrier: 0.42, snowman: 0.7 }[k] ?? 0.88, metalness: { barrel: 0.25, bollard: 0.5 }[k] ?? 0 }), list.map((o) => ({ x: o.x, y: o.y, z: o.z, ry: o.yaw })), { shadow: true });
      root.add(m);
      list.forEach((o, i) => obstacles.set(o.i, { m, i, o, fly: null }));
    }
  }
  /** Where a stand stands, `pad` m round it, and the ground between it and the road: nothing grows there. */
  const taken = (x, z, pad = 3) => stands.some((q) => { const dx = x - q.x, dz = z - q.z, o = dx * q.rx + dz * q.rz; return Math.abs(dx * q.fx + dz * q.fz) < q.a + pad && o > 0 && o < q.o + pad; });
  return { taken, lights, obstacles, culls, animated, ready, scatter, stones, add };
}
