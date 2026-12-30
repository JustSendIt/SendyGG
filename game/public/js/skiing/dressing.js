// What stands on Send Skiing's hill (scene.js), in the shared look (UNIVERSE.md §4): the gates (sprung poles and printed
// panels: brush one and it whips down and swings back), the marks beside the piste, the floodlights, the start's house and
// arch, the finish with its pads, its boards and its crowd, a chairlift working up the valley's side, rocks under their
// snow. All placed from the course itself, so every player sees the same hill.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { byForm, canvasTex, col, instanced, paintGeo, std } from "../racing/build.js";
import { darkSteel, steel, surface } from "../racing/trackside.js";
import { createFans } from "../meta/sports/fans.js";
import { plantNature } from "../meta/nature.js";
import { DICE } from "../engine/land.js";
import { lehmer as rngOf, pin as clamp, seedOf } from "../helpers.js";

export const INK = "#0c1a10", LIME = "#c6f000", GREEN = "#137a35", WHITE = "#f6f8f4";
const merge = (parts) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
const bare = (g) => (g.deleteAttribute("uv"), g);
/** A tube through points, each [x, y, z]. */
export const tube = (pts, r, n = 24, sides = 10, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, "centripetal"), n, r, sides, closed);
/** A rounded box. */
export function softBox(w, h, d, r = 0.05, seg = 3) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg), P = g.attributes.position, N = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), H = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  // (its grid drawn out to the edges, then every point set r from the box within)
  const snap = (x, half) => { const u = x / half, k = Math.abs(u); return Math.sign(u) * (k > 0.99 ? half : k * 3 > 0.5 ? half - r : 0); };
  for (let i = 0; i < P.count; i++) {
    v.set(snap(P.getX(i), w / 2), snap(P.getY(i), h / 2), snap(P.getZ(i), d / 2));
    c.copy(v).clamp(H.clone().negate(), H);
    const n = v.clone().sub(c);
    n.lengthSq() < 1e-9 ? n.fromBufferAttribute(N, i) : n.normalize();
    v.copy(c).addScaledVector(n, r), P.setXYZ(i, v.x, v.y, v.z), N.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}
/** Snow lying along the top of something w × d: a soft heap, thin at its edges. */
export function snowCap(w, d, h = 0.3, nx = 14, nz = 10, seed = 1, drift = false) {
  const g = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2), P = g.attributes.position, r = rngOf(seed * 77 + 5), bump = Array.from({ length: 9 }, () => [r() * w - w / 2, r() * d - d / 2, 0.5 + r()]);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), e = Math.min(1 - Math.abs(x) / (w / 2), 1 - Math.abs(z) / (d / 2)), k = drift ? clamp(e * 1.5, 0, 1) ** 2 * (3 - 2 * clamp(e * 1.5, 0, 1)) : Math.sqrt(clamp(e * 3.2, 0, 1)); // (a drift lies out to nothing)
    let b = 0;
    for (const [bx, bz, s] of bump) b += 0.1 * s * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) * 1.4);
    P.setY(i, k * (h + b * h * 2) - 0.03);
  }
  g.computeVertexNormals();
  return g;
}
/** Dye sprayed on the snow: speckled, thin at its edges. */
export function dyeMaterial(color, k = 0.85) {
  const m = std({ color, transparent: true, opacity: k, depthWrite: false, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  m.name = "Dye";
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vDy;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDy = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vDy;\n${DICE}`).replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= 0.35 + 0.65 * smoothstep(0.2, 0.62, n21(vDy.xz * 7.0) * 0.6 + n21(TURN * vDy.xz * 19.0) * 0.4);");
  };
  m.customProgramCacheKey = () => "skiDye1";
  return m;
}
/** A banner's face, printed: a word (and a line under it) on a color, speed bars either side. */
export const banner = (text, bg = "#0e3b1c", fg = LIME, sub = "") =>
  canvasTex(1024, 192, (g, w, h) => {
    (g.fillStyle = bg), g.fillRect(0, 0, w, h), (g.fillStyle = fg);
    for (const y of [10, h - 16]) g.fillRect(0, y, w, 6);
    for (let k = 0; k < 4; k++) for (const s of [0, 1]) { const x = s ? w - 44 - k * 30 : 30 + k * 30; g.beginPath(), g.moveTo(x - 8, h - 34), g.lineTo(x + 6, h - 34), g.lineTo(x + 28, 34), g.lineTo(x + 14, 34), g.fill(); }
    (g.textAlign = "center"), (g.textBaseline = "middle"), (g.font = `italic 900 ${sub ? 98 : 128}px system-ui, sans-serif`), g.fillText(text, w / 2, sub ? 78 : 102, w - 340);
    if (sub) (g.font = "800 38px system-ui, sans-serif"), g.fillText(sub, w / 2, 150, w - 340);
  }, { repeat: false });

/**
 * An inflated arch over a line: a fat tube up, over and down, pinched at its seams, its words on the beam both ways.
 * at: { x, z, yaw?, wide (m between its feet), y: [left, right] the ground under them, h, r }
 */
export function archGeometry(wide, h, r, y0 = 0, y1 = 0) {
  const c = Math.min(2.2, h * 0.34), P = [], hw = wide / 2, arc = (cx, cy, a0, a1) => { for (let k = 0; k <= 8; k++) { const a = a0 + ((a1 - a0) * k) / 8; P.push(new THREE.Vector3(cx + Math.cos(a) * c, cy + Math.sin(a) * c, 0)); } };
  for (let k = 0; k < 6; k++) P.push(new THREE.Vector3(-hw, y0 + ((h - c - y0) * k) / 6, 0));
  arc(-hw + c, h - c, Math.PI, Math.PI / 2);
  const n = Math.max(4, Math.round(wide / 1.5));
  for (let k = 1; k < n; k++) P.push(new THREE.Vector3(-hw + c + ((wide - 2 * c) * k) / n, h, 0));
  arc(hw - c, h - c, Math.PI / 2, 0);
  for (let k = 1; k <= 6; k++) P.push(new THREE.Vector3(hw, h - c + ((y1 - h + c) * k) / 6, 0));
  const curve = new THREE.CatmullRomCurve3(P, false, "centripetal"), len = curve.getLength(), along = Math.round(len / 0.16), g = new THREE.TubeGeometry(curve, along, r, 26, false), V = g.attributes.position, p = new THREE.Vector3(), q = new THREE.Vector3(), C = new Float32Array(V.count * 3), a = col(GREEN), b = col(WHITE), seam = 1.35;
  for (let i = 0; i <= along; i++) {
    curve.getPointAt(i / along, p);
    const d = (i / along) * len, s = Math.abs(((d / seam) % 1) - 0.5) * 2, k = 1 - 0.09 * Math.pow(s, 9), band = Math.floor(d / seam) % 6 === 2, t = band ? b : a;
    for (let j = 0; j <= 26; j++) {
      const v = i * 27 + j;
      q.fromBufferAttribute(V, v).sub(p).multiplyScalar(k).add(p), V.setXYZ(v, q.x, q.y, q.z);
      const w = 0.72 + 0.28 * (1 - Math.pow(s, 24));
      C.set([t.r * w, t.g * w, t.b * w], v * 3);
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(C, 3)), g.computeVertexNormals();
  // the words: a skin round the beam's face, both ways
  const faces = [1, -1].map((s) => {
    const w = Math.min(wide - 2 * c + 0.6, 15), f = new THREE.PlaneGeometry(w, 1, 24, 10), F = f.attributes.position, U = f.attributes.uv;
    for (let i = 0; i < F.count; i++) { const t = (U.getY(i) - 0.5) * 1.9, R = r + 0.012; F.setXYZ(i, F.getX(i) * s, h + Math.sin(t) * R, Math.cos(t) * R * s); }
    f.computeVertexNormals();
    return f;
  });
  return { tube: g, faces };
}
const vinyl = () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4, sheen: 0.4, sheenColor: new THREE.Color("#ffffff"), name: "Vinyl" });
export function arch(root, keep, { x, z, wide, y = [0, 0], h = 6.2, r = 0.62, yaw = 0, front, back = front, night = 0, shadow = true, guys = true }) {
  const g = new THREE.Group(), A = archGeometry(wide, h, r, y[0], y[1]), m = new THREE.Mesh(keep(A.tube), keep(vinyl()));
  g.position.set(x, 0, z), (g.rotation.y = yaw), (m.castShadow = shadow), (m.receiveShadow = true), g.add(m);
  [front, back].forEach((t, i) => { const mat = keep(std({ map: keep(t), roughness: 0.5, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: night > 0.3 ? 0.5 : 0.04 })); g.add(new THREE.Mesh(keep(A.faces[i]), mat)); });
  // its guy lines, down to stakes
  if (guys) {
    const L = [];
    for (const s of [-1, 1]) for (const f of [-1, 1]) L.push(tube([[s * (wide / 2), h * 0.72, f * r * 0.8], [s * (wide / 2 + 1.6), y[s < 0 ? 0 : 1] + 0.05, f * 3.4]], 0.014, 2, 5));
    g.add(new THREE.Mesh(keep(merge(L)), keep(std({ color: "#e9ede6", roughness: 0.8 }))));
  }
  root.add(g);
  return g;
}

/** Flags that stand by a feature: a curved sail on a sprung pole, leaning on the wind. */
export function sails(root, keep, list, animated, night) {
  if (!list.length) return;
  const tex = keep(canvasTex(128, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#d6ff1f"), gr.addColorStop(1, "#9ee81f"), (g.fillStyle = gr), g.fillRect(0, 0, w, h), (g.fillStyle = INK), g.fillRect(0, h - 40, w, 10);
    (g.font = "italic 900 92px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle");
    [..."SEND"].forEach((ch, i) => g.fillText(ch, 66, 96 + i * 100));
  }, { repeat: false }));
  const g = new THREE.PlaneGeometry(1, 1, 8, 16), P = g.attributes.position, U = g.attributes.uv;
  // (a feather's outline: straight at its pole, its top drawn round to it)
  for (let i = 0; i < P.count; i++) { const u = U.getX(i), v = U.getY(i), top = 4.05 - 0.95 * u * u, x = 0.03 + u * 0.82 * (1 - Math.max(0, v - 0.72) ** 2 * 6); P.setXYZ(i, x, 0.75 + (top - 0.75) * v, 0); }
  g.computeVertexNormals();
  const T = { value: 0 }, mat = keep(std({ map: tex, side: THREE.DoubleSide, roughness: 0.75, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: night > 0.3 ? 0.16 : 0.02 }));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = T;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat ph = instanceMatrix[3].x + instanceMatrix[3].z; transformed.z += uv.x * (0.13 * sin(uT * 4.2 - uv.x * 4.0 + uv.y * 2.5 + ph) + 0.06 * sin(uT * 7.7 - uv.x * 9.0 + ph * 2.0));");
    // (its word reads the right way from either side)
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "vec2 sq = vec2(gl_FrontFacing ? vMapUv.x : 1.0 - vMapUv.x, vMapUv.y);\ndiffuseColor *= texture2D(map, sq);").replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= texture2D(emissiveMap, sq).rgb;");
  };
  mat.customProgramCacheKey = () => "skiSail2";
  const pole = tube([[0, 0, 0], [0, 2, 0], [0, 3.6, 0], [0.12, 4.1, 0], [0.5, 4.12, 0]], 0.022, 20, 8);
  const S = instanced(keep(g), mat, list), Q = instanced(keep(pole), darkSteel(), list);
  (S.frustumCulled = Q.frustumCulled = false), (S.castShadow = true);
  root.add(S, Q), animated.push((t) => (T.value = t));
}

/** Everything that stands on the hill whatever is raced down it (a generator: engine/breath.js). ground: { groundY, surfaceAt, crest }. */
export function* dressHill({ K, TH, tier, root, keep, renderer, ground, animated, night, stand }) {
  const L = K.L, rnd = rngOf(seedOf(K.def.id) + 41), { surfaceAt } = ground, ready = [], culls = [];
  const lampPosts = TH.lamps ? lampsOf(K) : [];
  /* ---- the gates ---- */
  const COLOR = ["#ff2436", "#1f62ff"], MADE = "#2fe06a", MISSED = "#767d88", G = gates();
  function gates() {
    const slalom = /slalom/i.test(K.def.style) && !/giant/i.test(K.def.style), wide = /super-g|downhill/i.test(K.def.style) ? 1.35 : 0.75, H = slalom ? 1.86 : 1.8, list = [];
    const colorOf = (g, lane) => (K.lanes ? COLOR[lane] : COLOR[g.i % 2]);
    for (const lane of K.lanes ? [0, 1] : [0]) for (const g of K.gates) for (const [x, dir] of lane ? [[g.alt[0], -1], [g.alt[1], 1]] : [[g.a[0], -1], [g.b[0], 1]]) list.push({ x, y: K.heightAt(x, g.z) - 0.04, z: g.z, sx: dir, color: colorOf(g, lane), i: g.i, lane, a: 0, w: 0, side: 0, sw: 0 });
    if (!list.length) return { list, paint() {}, reset() {}, brush: () => 0, tick() {} };
    // a sprung pole: its foot screwed into the snow, a hinge, a tapered shaft with a white band and a round cap
    const pole = (x) => merge([
      paintGeo(bare(new THREE.CylinderGeometry(0.026, 0.03, 0.1, 14).translate(x, 0.05, 0)), "#30343a"),
      paintGeo(bare(new THREE.SphereGeometry(0.034, 14, 10).translate(x, 0.115, 0)), "#22262b"),
      paintGeo(bare(new THREE.CylinderGeometry(0.021, 0.025, H - 0.12, 16, 10).translate(x, 0.12 + (H - 0.12) / 2, 0)), "#ffffff"),
      paintGeo(bare(new THREE.CylinderGeometry(0.0262, 0.0262, 0.11, 16).translate(x, H - 0.24, 0)), "#f4f4f4"),
      paintGeo(bare(new THREE.SphereGeometry(0.022, 14, 10).translate(x, H, 0)), "#ffffff"),
    ]);
    // (a pole for a slalom's gate; two and a panel between them for the faster races; the panel on the far side from you)
    const poleG = keep(slalom ? pole(0) : merge([pole(0), pole(wide)]));
    const B = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2).setUsage(THREE.DynamicDrawUsage), T = { value: 0 };
    const bend = `float hk = clamp((position.y - 0.11) / ${(H - 0.11).toFixed(2)}, 0.0, 1.0), ba = aBend.x * (0.72 + 0.28 * hk), bs = aBend.y * (0.72 + 0.28 * hk), hy = max(position.y - 0.11, 0.0);
      transformed.y += hy * (cos(ba) * cos(bs) - 1.0); transformed.z += hy * sin(ba); transformed.x += hy * sin(bs) * sign(instanceMatrix[0].x);`;
    const bends = (m, extra = "", key = "p") => {
      const was = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        was?.call(m, sh, r), (sh.uniforms.uT = T);
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aBend; uniform float uT;").replace("#include <begin_vertex>", `#include <begin_vertex>\n${extra}${bend}`);
        // (a gate glows a little in its own color, so it's never lost in the dark)
        if (key !== "d") sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "totalEmissiveRadiance *= diffuseColor.rgb;");
        // (the words read the right way from wherever you see them, on either side of the gap)
        if (key === "f") sh.vertexShader = sh.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\nif ((cameraPosition.z < instanceMatrix[3].z) == (instanceMatrix[0].x > 0.0)) vMapUv.x = 1.0 - vMapUv.x;");
        if (key === "f") sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "vec4 pr = texture2D(map, vMapUv);").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb * (0.94 + 0.06 * pr.g), vec3(0.93), pr.r);");
      };
      m.customProgramCacheKey = () => `skiGate4${key}${H}${m.type}`;
      return m;
    };
    poleG.setAttribute("aBend", B);
    const pm = instanced(poleG, keep(bends(std({ vertexColors: true, roughness: 0.36, side: THREE.DoubleSide, emissive: "#ffffff", emissiveIntensity: night > 0.4 ? 0.75 : 0.08 }))), list, { shadow: tier >= 2 });
    pm.customDepthMaterial = keep(bends(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), "", "d")), (pm.frustumCulled = false), root.add(pm);
    let fm = null;
    if (!slalom) {
      const ink = keep(canvasTex(512, 340, (g, w, h) => {
        (g.fillStyle = "#00ff00"), g.fillRect(0, 0, w, h); // (red: where it's white; green: the cloth's weave)
        g.fillStyle = "#ffff00", (g.font = "italic 900 190px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle"), g.fillText("SEND", w / 2, h * 0.52, w * 0.84), g.fillRect(0, 26, w, 14), g.fillRect(0, h - 40, w, 14);
      }, { repeat: false, srgb: false }));
      const f = new THREE.PlaneGeometry(wide - 0.045, 0.52, 14, 6).translate(wide / 2, 1.33, 0);
      f.setAttribute("aBend", B);
      fm = instanced(keep(f), keep(bends(std({ map: ink, roughness: 0.72, side: THREE.DoubleSide, emissive: "#ffffff", emissiveIntensity: night > 0.4 ? 0.4 : 0.05 }), "{ float ph = instanceMatrix[3].z * 1.7; transformed.z += sin(uv.x * 3.1416) * (0.022 * sin(uT * 5.0 + ph + uv.y * 3.0) + 0.03 * sin(uT * 2.1 + ph) + 0.02); }\n", "f")), list, { shadow: tier >= 2 });
      (fm.frustumCulled = false), root.add(fm);
    }
    const c = new THREE.Color(), live = new Set(), byZ = list.map((o, k) => ({ o, k })).sort((a, b) => a.o.z - b.o.z);
    return {
      list,
      paint(i, how, lane = 0) {
        list.forEach((o, k) => o.i === i && o.lane === (K.lanes ? lane : 0) && (pm.setColorAt(k, c.set(how === "made" ? MADE : how ? MISSED : colorOf(K.gates[i], o.lane))), fm?.setColorAt(k, c)));
        (pm.instanceColor.needsUpdate = true), fm && (fm.instanceColor.needsUpdate = true);
      },
      reset() {
        for (const g of K.gates) for (const lane of K.lanes ? [0, 1] : [0]) this.paint(g.i, null, lane);
      },
      /** Someone at (x, z) going (vx, vz): the poles they brush go down and spring back. → how hard they hit one (0 none). */
      brush(x, z, vx, vz) {
        const v = Math.hypot(vx, vz);
        if (v < 2) return 0;
        let lo = 0, hi = byZ.length, hit = 0;
        while (lo < hi) { const m = (lo + hi) >> 1; byZ[m].o.z < z - 1 ? (lo = m + 1) : (hi = m); }
        for (let j = lo; j < byZ.length && byZ[j].o.z < z + 1; j++) {
          const { o, k } = byZ[j], dx = x - o.x, over = dx * o.sx; // (over: + past the pole, among the panel)
          if (over < -0.4 || over > (slalom ? 0.4 : wide + 0.4) || Math.abs(z - o.z) > 0.55 + v * 0.02) continue;
          if (o.a < 0.5) hit = Math.max(hit, v);
          (o.w = Math.max(o.w, Math.min(16, 5 + v * 0.7) * (vz < 0 ? -1 : 1))), (o.sw += clamp(-dx * 4, -2, 2)), live.add(k);
        }
        return hit;
      },
      tick(dt, t) {
        T.value = t;
        if (!live.size) return;
        for (const k of live) {
          const o = list[k];
          for (let left = Math.min(dt, 0.1); left > 1e-4; left -= 1 / 120) {
            const h = Math.min(left, 1 / 120);
            (o.w += (-210 * o.a - 5.5 * o.w) * h), (o.a += o.w * h), (o.sw += (-180 * o.side - 6 * o.sw) * h), (o.side += o.sw * h);
            if (Math.abs(o.a) > 1.42) (o.a = 1.42 * Math.sign(o.a)), (o.w *= -0.25); // (flat on the snow)
          }
          if (Math.abs(o.a) + Math.abs(o.side) < 0.002 && Math.abs(o.w) + Math.abs(o.sw) < 0.05) (o.a = o.w = o.side = o.sw = 0), live.delete(k);
          B.setXY(k, o.a, o.side);
        }
        B.needsUpdate = true;
      },
    };
  }
  yield;
  if (K.gates.length) {
    // the dye: a blue line across each gate, on the snow
    const p = [], ix = [];
    for (const [g, x0] of K.gates.flatMap((g) => (g.alt ? [[g, g.a[0]], [g, g.alt[0]]] : [[g, g.a[0]]]))) {
      const n = Math.max(2, Math.ceil(g.w / 0.6)), at = p.length / 3;
      for (let k = 0; k <= n; k++) {
        const x = x0 + (g.w * k) / n;
        for (const dz of [-0.13, 0.13]) p.push(x, Math.max(surfaceAt(x, g.z + dz), K.heightAt(x, g.z + dz)) + 0.04, g.z + dz);
        if (k < n) ix.push(at + k * 2, at + k * 2 + 1, at + k * 2 + 2, at + k * 2 + 2, at + k * 2 + 1, at + k * 2 + 3);
      }
    }
    const geo = keep(new THREE.BufferGeometry());
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)), geo.setIndex(ix), geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, keep(dyeMaterial("#1f62ff", 0.8)));
    (m.frustumCulled = false), (m.renderOrder = 1), root.add(m);
  }

  yield;
  /* ---- beside the piste ---- */
  if (!K.rink && !K.curl) {
    const tone = { green: "#1fae4e", blue: "#1f62ff", black: "#14171c", double: "#14171c" }[K.def.level] ?? "#ff8a1f", posts = [];
    if (!TH.lamps) for (let z = 60; z < L - 30; z += 46) for (const s of [-1, 1]) { const x = K.cx(z) + s * (K.halfAt(z) + 1.4); posts.push({ x, y: K.heightAt(x, z) - 0.1, z, rz: (rnd() - 0.5) * 0.06, color: tone }); }
    if (posts.length) {
      const post = merge([
        paintGeo(bare(new THREE.CylinderGeometry(0.03, 0.036, 2.05, 14, 6).translate(0, 1.02, 0)), "#e98a2a"),
        ...[1.42, 1.62].map((y) => paintGeo(bare(new THREE.CylinderGeometry(0.0365, 0.0365, 0.09, 14).translate(0, y, 0)), "#f2f4f0")), paintGeo(bare(new THREE.SphereGeometry(0.032, 12, 8).translate(0, 2.05, 0)), "#e98a2a"),
      ]);
      const pm = instanced(keep(post), keep(std({ vertexColors: true, roughness: 0.55 })), posts.map(({ color, ...o }) => o), { shadow: tier >= 2 });
      // the trail's own mark: a disc, a square or a diamond with a white edge
      const kind = K.def.level === "black" || K.def.level === "double" ? 4 : K.def.level === "blue" ? 4 : 40, turn = K.def.level === "blue" ? Math.PI / 4 : 0;
      const disc = (r, d, z, c) => paintGeo(bare(new THREE.CylinderGeometry(r, r, d, kind).rotateY(turn).rotateX(Math.PI / 2).translate(0, 2.32, z)), c);
      const dm = instanced(keep(merge([disc(0.3, 0.035, 0, "#f4f6f2"), disc(0.245, 0.05, 0, tone)])), keep(std({ vertexColors: true, roughness: 0.4 })), posts.map(({ color, ...o }) => o), { shadow: tier >= 2 });
      (pm.frustumCulled = dm.frustumCulled = false), root.add(pm, dm);
    }
  }
  yield;
  if (lampPosts.length) {
    // a floodlight: a tapered mast, its arm out over the snow, three heads, and the light standing in the cold air
    const mast = [bare(new THREE.CylinderGeometry(0.07, 0.14, 9.2, 16).translate(0, 4.6, 0)), bare(tube([[0, 8.7, 0], [0.3, 9.25, 0], [1.5, 9.4, 0]], 0.05, 14, 10)), bare(new THREE.CylinderGeometry(0.24, 0.26, 0.5, 18).translate(0, 0.2, 0))], heads = [], lit = [];
    for (const z of [-0.62, 0, 0.62]) mast.push(bare(softBox(0.55, 0.12, 0.42, 0.03).rotateZ(0.42).translate(1.55, 9.3, z))), lit.push(bare(new THREE.PlaneGeometry(0.46, 0.34).rotateX(Math.PI / 2).rotateZ(0.42).translate(1.58, 9.225, z)));
    mast.push(bare(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 8).rotateX(Math.PI / 2).translate(1.42, 9.36, 0)));
    const list = lampPosts.map((l) => ({ x: l.px, y: surfaceAt(l.px, l.z) - 0.2, z: l.z, ry: l.s > 0 ? Math.PI : 0 })), glow = keep(new THREE.MeshBasicMaterial({ color: "#fff1d6", name: "Lamp" }));
    glow.color.multiplyScalar(5);
    const mm = instanced(keep(merge(mast)), steel(), list, { shadow: tier >= 2 }), lm = instanced(keep(merge(lit)), glow, list);
    const cone = new THREE.CylinderGeometry(0.35, 5.2, 9, 28, 6, true).translate(0, -4.5, 0).rotateZ(-0.22).translate(1.6, 9.2, 0);
    const air = instanced(keep(cone), keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, name: "LampAir",
      vertexShader: "varying vec2 vU; varying vec3 vN, vV; void main() { vU = uv; vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(mat3(viewMatrix) * mat3(instanceMatrix) * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }",
      fragmentShader: "varying vec2 vU; varying vec3 vN, vV; void main() { float e = pow(min(abs(dot(normalize(vN), normalize(vV))) + 0.0001, 1.0), 2.2); gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * e * pow(max(vU.y, 0.0), 1.7) * 0.1, 1.0); }",
    })), list);
    for (const m of [mm, lm, air]) (m.frustumCulled = false), root.add(m);
    air.renderOrder = 4;
  }

  yield;
  /* ---- rocks under their snow, and more of them where the walls begin ---- */
  {
    const pts = [], n = TH.ice ? 230 : 260;
    for (let k = 0; k < n; k++) {
      const z = K.z0 - 60 + rnd() * (K.z1 - K.z0 + 160), s = rnd() < 0.5 ? -1 : 1, u = 98 + rnd() ** 1.4 * 190, x = K.cx(clamp(z, K.z0, K.z1)) + s * u, sc = 0.7 + rnd() ** 2.4 * 4.6;
      if (stand?.some((t) => Math.abs(t.x - x) < 3 && Math.abs(t.z - z) < 3)) continue;
      pts.push({ x, y: surfaceAt(x, z) - sc * 0.22, z, s: sc, ry: rnd() * 6.28 });
    }
    const im = plantNature("rock", "heights", pts, { detail: tier >= 3 ? 6 : 4 });
    for (const src of [im, im.userData.far]) snowOn(src.material, TH);
    culls.push(byForm(root, im, { cell: 170, near: tier > 1 ? 70 : 0, far: 1300 }));
  }
  yield;
  if (tier >= 2 && !K.rink && !K.curl) lift();
  yield;

  /** A chairlift up the valley's side, working: towers, two ropes, chairs going up one side and down the other. */
  function lift() {
    const s = rnd() < 0.5 ? -1 : 1, z0 = -40, z1 = L + 70, X = (z) => K.cx(clamp(z, K.z0, K.z1)) * 0 + s * 0, towers = [], gap = 84;
    // (a straight line beside the bends: as near the course as its widest bend lets it be)
    let edge = 0;
    for (let z = z0; z <= z1; z += 20) edge = Math.max(edge, s * K.cx(clamp(z, K.z0, K.z1)));
    const lx = s * (edge + 104), n = Math.round((z1 - z0) / gap);
    if (Math.abs(lx) > 260) return; // (a course that swings right across its valley: no room for one)
    for (let k = 0; k <= n; k++) { const z = z0 + ((z1 - z0) * k) / n; towers.push([lx + X(z), surfaceAt(lx, z), z]); }
    if (stand) for (let i = stand.length - 1; i >= 0; i--) if (Math.abs(stand[i].x - lx) < 7.5 && !stand[i].own) stand.splice(i, 1);
    const hAt = 9.4, half = 2.3, mast = merge([new THREE.CylinderGeometry(0.2, 0.36, hAt + 1.5, 20).translate(0, (hAt - 1.1) / 2, 0), softBox(half * 2 + 0.7, 0.22, 0.26, 0.05).translate(0, hAt - 0.25, 0), new THREE.CylinderGeometry(0.6, 0.7, 0.7, 20).translate(0, 0, 0), ...[-1, 1].flatMap((e) => [-0.75, -0.25, 0.25, 0.75].map((d) => new THREE.CylinderGeometry(0.17, 0.17, 0.09, 18).rotateZ(Math.PI / 2).translate(e * half, hAt - 0.02 - Math.abs(d) * 0.05, d))), ...[-1, 1].map((e) => softBox(0.07, 0.1, 1.9, 0.02).translate(e * half * 1.03, hAt - 0.08, 0))].map(bare));
    const tm = instanced(keep(mast), steel(), towers.map(([x, y, z]) => ({ x, y, z })), { shadow: true });
    root.add(tm);
    const at = (e, z) => { const f = clamp((z - z0) / (z1 - z0), 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i, a = towers[i], b = towers[i + 1]; return a[1] + (b[1] - a[1]) * u + hAt + 0.15 - 4 * 1.5 * u * (1 - u); };
    const ropes = [-1, 1].map((e) => { const p = []; for (let k = 0; k <= n * 8; k++) { const z = z0 + ((z1 - z0) * k) / (n * 8); p.push(new THREE.Vector3(lx + e * half, at(e, z), z)); } return bare(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), n * 10, 0.028, 5)); });
    root.add(new THREE.Mesh(keep(merge(ropes)), darkSteel()));
    // a chair for four: its hanger, its frame, a padded seat and back, the bar and the footrest; snow on its seat
    const pipe = (pts, r = 0.026) => paintGeo(bare(tube(pts, r, 18, 8)), "#c3c9cf"), pad = (g, c) => paintGeo(bare(g), c);
    const chair = merge([pipe([[0, 0, 0], [0, -0.5, 0.1], [0, -1.5, -0.32], [0, -2.1, -0.42]], 0.036), pipe([[-1.05, -2.1, -0.42], [1.05, -2.1, -0.42]]), ...[-1.05, 1.05].flatMap((x) => [pipe([[x, -2.1, -0.42], [x, -2.75, -0.3], [x, -2.86, 0.18], [x, -2.8, 0.28]]), pipe([[x, -2.35, -0.38], [x, -2.4, 0.42], [x, -3.2, 0.52]], 0.018)]), pipe([[-1.05, -2.4, 0.42], [1.05, -2.4, 0.42]], 0.018), pipe([[-0.95, -3.2, 0.52], [0.95, -3.2, 0.52]], 0.018), pad(softBox(2.05, 0.1, 0.5, 0.04).translate(0, -2.78, -0.04), GREEN), pad(softBox(2.05, 0.52, 0.09, 0.04).rotateX(-0.18).translate(0, -2.42, -0.36), GREEN), pad(softBox(1.98, 0.09, 0.42, 0.04).translate(0, -2.7, -0.05), "#eef3f8")]);
    const span = z1 - z0, C = Math.floor((span * 2) / 27), cm = new THREE.InstancedMesh(keep(chair), keep(std({ vertexColors: true, roughness: 0.5, metalness: 0.15 })), C), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    (cm.castShadow = true), (cm.frustumCulled = false), root.add(cm);
    animated.push((t) => {
      for (let i = 0; i < C; i++) {
        const d = (((i * 27 + t * 3.1) % (span * 2)) + span * 2) % (span * 2), up = d < span, z = up ? z1 - d : z0 + d - span, e = up ? 1 : -1;
        q.setFromEuler(e3.set(Math.sin(t * 0.9 + i * 2.1) * 0.03, up ? Math.PI : 0, Math.sin(t * 0.7 + i) * 0.02));
        cm.setMatrixAt(i, M.compose(v.set(lx + e * half, at(e, z), z), q, one));
      }
      cm.instanceMatrix.needsUpdate = true;
    });
  }

  /** A crowd: each { x, z, f: which way they face }. */
  function crowd(spots, excite = 0.45) {
    if (!spots.length || tier < 2) return;
    const kits = [["#c6f000", GREEN, "#ffffff"], ["#ffffff", GREEN, LIME], ["#1f8f3f", LIME, "#ffffff"], ["#ffd23f", GREEN, INK], ["#5fd0ff", "#ffffff", LIME], ["#ff8a3d", "#ffffff", GREEN], ["#e9f3ec", "#2b6cff", LIME]], r = rngOf(seedOf(K.def.id) + 9), use = tier >= 3 ? spots : spots.filter((_, i) => i % 2);
    ready.push(createFans(renderer, use.map((p) => [p.x, surfaceAt(p.x, p.z) - 0.04, p.z, p.f]), () => { const k = kits[Math.floor(r() * kits.length)]; return { primary: k[0], secondary: k[1], accent: k[2] }; }, { scale: 0.74 }).then((F) => {
      if (!F) return;
      (F.mesh.frustumCulled = false), root.add(F.mesh), animated.push((t, dt) => F.tick(dt, excite));
    }).catch((e) => console.warn("skiing: crowd", e)));
  }

  /**
   * Pads end to end along a path of [x, z], their words facing `turn` (rad, from the way it runs): the walls of the
   * finish. Each a soft block with a skirt of snow.
   */
  function pads(path, { h = 1.05, words = ["SEND IT!", "SENDY", "SEND SKIING"] } = {}) {
    const list = [];
    let run = 0, last = path[0];
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (; run < d; run += 2.04) { const f = run / d, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f; list.push({ x, y: surfaceAt(x, z) - 0.06, z, ry: Math.atan2(-(b[1] - a[1]), b[0] - a[0]) }), (last = b); }
      run -= d;
    }
    const tex = keep(canvasTex(1024, 512, (g, w) => {
      [["#137a35", "#ffffff"], ["#f4f7f2", "#137a35"], ["#c6f000", INK], ["#0e3b1c", LIME]].forEach(([bg, fg], i) => {
        const y = i * 128;
        (g.fillStyle = bg), g.fillRect(0, y, w, 128), (g.fillStyle = fg), (g.font = "italic 900 84px system-ui, sans-serif"), (g.textAlign = "center"), (g.textBaseline = "middle");
        g.fillText(words[i % words.length], w / 2, y + 68, w * 0.8), g.fillRect(0, y + 8, w, 4), g.fillRect(0, y + 116, w, 4);
      });
    }, { repeat: false }));
    for (let r = 0; r < 4; r++) {
      const g = softBox(2.0, h, 0.42, 0.13, 4), U = g.attributes.uv, P = g.attributes.position;
      for (let i = 0; i < U.count; i++) U.setXY(i, clamp((P.getZ(i) >= 0 ? P.getX(i) : -P.getX(i)) / 2 + 0.5, 0.01, 0.99), 1 - (r + 1 - clamp(P.getY(i) / h + 0.5, 0.02, 0.98)) / 4);
      const m = instanced(keep(g.translate(0, h / 2, 0)), keep(new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.46, clearcoat: 0.3, clearcoatRoughness: 0.45, name: "Pads" })), list.filter((_, i) => Math.floor(i / 2) % 4 === r), { shadow: tier >= 2 });
      (m.frustumCulled = false), root.add(m);
    }
    const cap = instanced(keep(snowCap(2.1, 0.5, 0.1, 8, 4)), keep(std({ color: TH.snow, roughness: 0.9 })), list.map((o) => ({ ...o, y: o.y + h - 0.02 })));
    (cap.frustumCulled = false), root.add(cap);
    return list;
  }

  return {
    gates: G, crowd, pads, culls, ready,
    sails: (list) => sails(root, keep, list.map((o) => ({ ry: Math.PI / 2, ...o, y: surfaceAt(o.x, o.z) - 0.1 })), animated, night),
  };
}

/** The floodlights: one side then the other down the piste: { px, z the mast; x the pool's middle; s its side }. */
export const lampsOf = (K) => {
  const out = [];
  for (let z = -4, n = 0; z < K.L + 40; z += 30, n++) { const s = n % 2 ? 1 : -1; out.push({ s, z, px: K.cx(z) + s * (K.halfAt(z) + 3.4), x: K.cx(z) + s * Math.max(0, K.halfAt(z) - 4.5) }); }
  return out;
};

/** Snow lying on what faces up of a rock's own material (meta/nature.js, patched once), blue ice for rock on a glacier. */
const capped = new WeakSet(), CAP = { uSnowC: { value: col("#ffffff") }, uIceC: { value: col("#ffffff") }, uIceK: { value: 0 } };
function snowOn(m, TH) {
  CAP.uSnowC.value.set(TH.snow), CAP.uIceC.value.set(TH.ice ?? "#ffffff"), (CAP.uIceK.value = TH.ice ? 0.8 : 0);
  if (capped.has(m)) return;
  capped.add(m);
  const was = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => {
    was?.call(m, sh, r), Object.assign(sh.uniforms, CAP);
    sh.vertexShader = sh.vertexShader.replace("void main() {", "varying vec3 vUpN, vAtW;\nvoid main() {").replace("#include <begin_vertex>", "#include <begin_vertex>\nvUpN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal); vAtW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("void main() {", `varying vec3 vUpN, vAtW; uniform vec3 uSnowC, uIceC; uniform float uIceK;
      float sN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float s = 0.0; for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1), w = mix(1.0 - f, f, o); s += w.x * w.y * w.z * fract(sin(dot(i + o, vec3(12.99, 78.23, 37.72))) * 43758.55); } return s; }
      void main() {`)
      .replace("#include <normal_fragment_begin>", `diffuseColor.rgb = mix(diffuseColor.rgb, uIceC * (0.5 + 0.7 * sN(vAtW * 0.8)), uIceK);
      diffuseColor.rgb = mix(diffuseColor.rgb, uSnowC, smoothstep(0.42, 0.62, normalize(vUpN).y + (sN(vAtW * 1.9) - 0.5) * 0.34 + (sN(vAtW * 6.0) - 0.5) * 0.12));
      #include <normal_fragment_begin>`);
  };
  m.customProgramCacheKey = () => `${key ? key() : ""}|skiCap2`;
  m.needsUpdate = true;
}
export { merge, paintGeo, surface, steel, darkSteel, bare };

/** A safety net on sprung poles along a path of [x, z], a tape along its top. closed: it meets itself. */
export function fence(root, keep, path, surfaceAt, { h = 1.2, color = "#ff5a1f", tape = LIME, shadow = true, every = 2 } = {}) {
  const tex = keep(canvasTex(128, 128, (g, w) => {
    g.clearRect(0, 0, w, w), (g.strokeStyle = "#ffffff"), (g.lineWidth = 7), (g.lineCap = "round");
    for (let k = -128; k <= 128; k += 32) g.beginPath(), g.moveTo(k, 0), g.lineTo(k + 128, 128), g.moveTo(k + 128, 0), g.lineTo(k, 128), g.stroke();
  }));
  const P = [], U = [], I = [], tp = [], ti = [], posts = [];
  let run = 0;
  path.forEach(([x, z], k) => {
    if (k) run += Math.hypot(x - path[k - 1][0], z - path[k - 1][1]);
    const y = surfaceAt(x, z) - 0.05, sag = k % every ? 0.05 : 0;
    P.push(x, y, z, x, y + h - sag, z), U.push(run / 0.42, 0, run / 0.42, h / 0.42), tp.push(x, y + h - 0.05 - sag, z, x, y + h + 0.04 - sag, z);
    if (k < path.length - 1) for (const L of [I, ti]) L.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    if (k % every === 0) posts.push({ x, y: y - 0.1, z });
  });
  const mesh = (p, ix, uv, mat) => {
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)), uv && g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), g.setIndex(ix), g.computeVertexNormals();
    const m = new THREE.Mesh(g, keep(mat));
    (m.frustumCulled = false), root.add(m);
  };
  mesh(P, I, U, std({ map: tex, color, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide, roughness: 0.8, name: "Net" }));
  mesh(tp, ti, null, std({ color: tape, side: THREE.DoubleSide, roughness: 0.6 }));
  const pole = merge([paintGeo(bare(new THREE.CylinderGeometry(0.022, 0.026, h + 0.2, 12).translate(0, (h + 0.2) / 2, 0)), "#e9ede8"), paintGeo(bare(new THREE.SphereGeometry(0.03, 12, 8).translate(0, h + 0.21, 0)), color)]);
  const pm = instanced(keep(pole), keep(std({ vertexColors: true, roughness: 0.5 })), posts, { shadow });
  (pm.frustumCulled = false), root.add(pm);
}
