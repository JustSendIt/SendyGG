// The training dummy (UNIVERSE.md §4 "The look"): a burlap sack stuffed with straw on an oak post, roped at the neck and the
// waist, straw at its cuffs, a face sewn on, a painted target on its chest. Drawn in code: never needs a model to load.
//   makeDummy({ tint, h }) → a foe's view (foes.js): { g, body, mats, base, arms, … }
import * as THREE from "three";

const TAU = Math.PI * 2;
const hash = (a, b, c = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
const soft = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b; };

/** Sackcloth, rope or oak, by what's in each corner's kind (aKind 0 … 2): weave, twist and grain from its own uv, in meters. */
function hide(opts) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aKind; varying float vKind; varying vec2 vM;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind = aKind; vM = uv;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying float vKind; varying vec2 vM;
      float hD(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float nD(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(hD(i), hD(i + vec2(1, 0)), f.x), mix(hD(i + vec2(0, 1)), hD(i + vec2(1, 1)), f.x), f.y); }
      float gone(float cell) { return 1.0 - smoothstep(0.25, 0.7, max(length(dFdx(vM)), length(dFdy(vM))) / cell); }
      float reliefD() {
        if (vKind < 0.5) { vec2 w = vM / 0.011; float o = mod(floor(w.x) + floor(w.y), 2.0); vec2 f = fract(w) - 0.5; return (mix(cos(f.y * 3.14159), cos(f.x * 3.14159), o) * 0.6 + nD(w * 0.7) * 0.35) * gone(0.011); }
        if (vKind < 1.5) return abs(sin((vM.x * 1.0 + vM.y * 0.9) * 190.0)) * gone(0.02);
        return (nD(vec2(vM.x * 90.0, vM.y * 5.0)) * 0.6 + nD(vec2(vM.x * 220.0, vM.y * 11.0)) * 0.4) * gone(0.012);
      }`)
      .replace("#include <color_fragment>", `#include <color_fragment>\nfloat hgt = reliefD(); diffuseColor.rgb *= (0.74 + 0.42 * hgt) * (0.86 + 0.28 * nD(vM * 9.0)); if (vKind < 0.5) diffuseColor.rgb *= mix(vec3(1.0), vec3(0.80, 0.70, 0.56), smoothstep(0.55, 0.85, nD(vM * 4.0 + 7.0)) * 0.6);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); float hx = dFdx(hgt), hy = dFdy(hgt); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 gr = sign(det) * (hx * r1 + hy * r2); normal = normalize(abs(det) * normal - (vKind < 1.5 ? 0.0032 : 0.0016) * gr); }`);
  };
  m.customProgramCacheKey = () => "dummyHide1";
  return m;
}

export function makeDummy({ tint = "#e8c890", h = 1.7 } = {}) {
  const g = new THREE.Group(), body = new THREE.Group(), k = h / 1.7, col = new THREE.Color();
  g.add(body);
  const build = () => {
    const P = [], N = [], U = [], C = [], K = [], I = [], put = (p, n, u, c, kind, s = 1) => { P.push(p[0] * k, p[1] * k, p[2] * k), N.push(...n), U.push(...u), col.set(c), C.push(col.r * s, col.g * s, col.b * s), K.push(kind); return P.length / 3 - 1; };
    const B = {
      /** A shape turned round an axis, its rows [radius, height], squashed z by sz, bent out of true by lump. */
      turn(rows, { c = "#fff", kind = 0, seg = 28, at = [0, 0, 0], sz = 1, lump = 0, seed = 0, shade = () => 1, axis = "y" } = {}) {
        const b = P.length / 3, map = ([x, y, z]) => (axis === "x" ? [at[0] + y, at[1] + x, at[2] + z] : [at[0] + x, at[1] + y, at[2] + z]);
        let v = 0;
        rows.forEach(([r, y], j) => {
          if (j) v += Math.hypot(r - rows[j - 1][0], y - rows[j - 1][1]);
          for (let i = 0; i <= seg; i++) { const a = ((i % seg) / seg) * TAU, q = r * (1 + lump * (soft((a / TAU) * 9 + (i === seg ? 0 : 0) + seed, y * 9 + seed) - 0.5) * Math.sin(a * 0.5) ** 0.2); put(map([Math.cos(a) * q, y, Math.sin(a) * q * sz]), [0, 1, 0], [(i / seg) * TAU * Math.max(r, 0.05), v], c, kind, shade(y, a)); if (j && i < seg) { const o = b + (j - 1) * (seg + 1) + i; axis === "x" ? I.push(o, o + 1, o + seg + 1, o + 1, o + seg + 2, o + seg + 1) : I.push(o, o + seg + 1, o + 1, o + 1, o + seg + 1, o + seg + 2); } }
        });
        return B;
      },
      box(x, y, z, w, hh, d, c, turn = 0) {
        const s = Math.sin(turn), o = Math.cos(turn), R = (a, b) => [x + a * o + b * s, z - a * s + b * o], e = 0.012;
        for (const [n, u, v] of [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]]]) {
          const H = [w / 2, hh / 2, d / 2], len = (q) => Math.abs(q[0]) * H[0] + Math.abs(q[1]) * H[1] + Math.abs(q[2]) * H[2], lu = len(u) - e, lv = len(v) - e, ln = len(n), id = [];
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 1, 2].map((i) => n[i] * ln + u[i] * lu * a + v[i] * lv * b), [X, Z] = R(p[0], p[2]), [nx, nz] = R(n[0], n[2]); id.push(put([X, y + hh / 2 + p[1], Z], [nx - x, n[1], nz - z], w >= d ? [lv * b, lu * a] : [lv * b, lu * a], c, 2)); }
          I.push(id[0], id[1], id[2], id[0], id[2], id[3]);
        }
        return B;
      },
      /** Straw: n blades from a point outward along dir, each its own length and lean. */
      straw(at, dir, n, len, spread, seed) {
        for (let i = 0; i < n; i++) {
          const a = hash(i, seed) * TAU, s = spread * Math.sqrt(hash(i, seed, 2)), L = len * (0.55 + 0.65 * hash(i, seed, 3)), side = Math.abs(dir[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0], up = [dir[1] * side[2] - dir[2] * side[1], dir[2] * side[0] - dir[0] * side[2], dir[0] * side[1] - dir[1] * side[0]];
          const o = [0, 1, 2].map((q) => at[q] + (side[q] * Math.cos(a) + up[q] * Math.sin(a)) * s * 0.55), t = [0, 1, 2].map((q) => o[q] + dir[q] * L + (side[q] * Math.cos(a) + up[q] * Math.sin(a)) * s * 1.7 + (q === 1 ? -L * L * 1.1 * hash(i, seed, 4) : 0)), w = 0.006, p = [-Math.sin(a) * w, Math.cos(a) * w];
          const c = hash(i, seed, 5) > 0.5 ? "#e9c765" : "#cda24a", x = [0, 1, 2].map((q) => side[q] * p[0] + up[q] * p[1]), n0 = [Math.cos(a) * 0.4, 0.8, Math.sin(a) * 0.4], A = put(o.map((v, q) => v - x[q]), n0, [0, 0], c, 2, 0.7), D = put(o.map((v, q) => v + x[q]), n0, [0.01, 0], c, 2, 0.7), E = put(t, n0, [0.005, L], c, 2, 1.1);
          I.push(A, D, E, A, E, D);
        }
        return B;
      },
      done(smooth) {
        const q = new THREE.BufferGeometry();
        for (const [n, a, s] of [["position", P, 3], ["normal", N, 3], ["uv", U, 2], ["color", C, 3], ["aKind", K, 1]]) q.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
        q.setIndex(I);
        if (smooth) { // (the sack's own curves; the seam closed)
          const own = q.attributes.normal.clone();
          q.computeVertexNormals();
          const M = q.attributes.normal, by = new Map(), key = (i) => `${P[i * 3].toFixed(4)},${P[i * 3 + 1].toFixed(4)},${P[i * 3 + 2].toFixed(4)},${K[i]}`, v = new THREE.Vector3();
          for (let i = 0; i < M.count; i++) if (K[i] < 1.5 || smooth === 2) { const s = by.get(key(i)) ?? by.set(key(i), new THREE.Vector3()).get(key(i)); s.add(v.fromBufferAttribute(M, i)); }
          for (let i = 0; i < M.count; i++) if (K[i] < 1.5 || smooth === 2) { const s = v.copy(by.get(key(i))).normalize(); M.setXYZ(i, s.x, s.y, s.z); } else M.setXYZ(i, own.getX(i), own.getY(i), own.getZ(i));
        }
        return q;
      },
    };
    return B;
  };
  const cloth = hide(), rope = "#c9a873", oak = "#8b5f38", sew = "#3a2a1e", mesh = (q, m, to = body) => { const o = new THREE.Mesh(q, m); (o.castShadow = true), (o.receiveShadow = true), to.add(o); return o; };
  // the stand: two oak beams crossed, a brace up each, the post
  const S = build();
  S.box(0, 0, 0, 1.0, 0.09, 0.13, oak, 0.4).box(0, 0.002, 0, 0.13, 0.092, 1.0, "#7d5431", 0.4).box(0, 0.09, 0, 0.24, 0.1, 0.24, "#7a5230", 0.4);
  mesh(S.done(0), cloth);
  const T = build();
  T.turn([[0.07, 0.1], [0.066, 0.4], [0.064, 0.8]], { c: oak, kind: 2, seg: 14 }).turn([[0.092, 0.2], [0.098, 0.215], [0.098, 0.265], [0.092, 0.28]], { c: "#4a4a50", kind: 2, seg: 18 });
  mesh(T.done(2), cloth);
  // the sack: chest, waist drawn in by a rope, hem tied to the post
  const D = build(), dirt = (y) => 0.72 + 0.28 * Math.min(1, (y - 0.55) / 0.35);
  D.turn([[0.075, 0.56], [0.12, 0.585], [0.19, 0.63], [0.245, 0.69], [0.262, 0.76], [0.25, 0.82], [0.222, 0.862], [0.214, 0.885], [0.226, 0.91], [0.275, 0.96], [0.312, 1.04], [0.325, 1.13], [0.315, 1.22], [0.278, 1.3], [0.21, 1.36], [0.13, 1.395], [0.105, 1.41]], { c: tint, sz: 0.86, lump: 0.13, seed: 3, seg: 36, shade: dirt });
  D.turn([[0.1, 1.4], [0.115, 1.425], [0.17, 1.455], [0.212, 1.52], [0.222, 1.6], [0.2, 1.68], [0.145, 1.74], [0.075, 1.765], [0.05, 1.785], [0.075, 1.82], [0.1, 1.85], [0.06, 1.835], [0.0, 1.81]], { c: tint, sz: 0.94, lump: 0.1, seed: 11, seg: 32 });
  for (const [y, r, sz] of [[0.873, 0.226, 0.87], [0.889, 0.224, 0.87], [0.57, 0.1, 1], [0.585, 0.112, 1], [1.402, 0.116, 0.9], [1.418, 0.116, 0.9], [1.783, 0.06, 1]]) D.turn([[r - 0.012, y - 0.012], [r + 0.004, y - 0.009], [r + 0.009, y], [r + 0.004, y + 0.009], [r - 0.012, y + 0.012]], { c: rope, kind: 1, sz, seg: 30 });
  D.straw([0, 0.56, 0], [0, -1, 0], 46, 0.17, 0.13, 1).straw([0, 1.85, 0], [0, 1, 0], 22, 0.11, 0.06, 2).straw([0, 1.4, 0], [0, 1, 0], 16, 0.08, 0.2, 5);
  mesh(D.done(1), cloth);
  // its face: two button eyes, a sewn smile; the seam down its side
  const F = build(), on = (a, y, r) => { const s = Math.sin(a), c = Math.cos(a); return { p: [s * r, y, c * r * 0.94], n: [s, 0, c] }; };
  const stitch = (x0, y0, x1, y1, rr, w = 0.011) => { const A = on(x0, y0, rr(y0)), Z = on(x1, y1, rr(y1)), d = [Z.p[0] - A.p[0], Z.p[1] - A.p[1], Z.p[2] - A.p[2]], l = Math.hypot(...d), s = [(d[1] * A.n[2] - d[2] * A.n[1]) / l * w, (d[2] * A.n[0] - d[0] * A.n[2]) / l * w, (d[0] * A.n[1] - d[1] * A.n[0]) / l * w], id = [[A, -1], [Z, -1], [Z, 1], [A, 1]].map(([q, e]) => F_put(q, s, e)); F_I(id); };
  const pos = [], nor = [], idx = [], F_put = (q, s, e) => (pos.push(...q.p.map((v, i) => (v + s[i] * e) * k)), nor.push(...q.n), pos.length / 3 - 1), F_I = (d) => idx.push(d[0], d[1], d[2], d[0], d[2], d[3], d[0], d[2], d[1], d[0], d[3], d[2]);
  void F;
  const head = (y) => 0.232 - Math.max(0, 1.53 - y) * 0.35 - Math.max(0, y - 1.64) * 0.4;
  for (let i = 0; i < 7; i++) { const t = (i - 3) / 3, a = t * 0.52, y = 1.505 + 0.045 * t * t; stitch(a - 0.055, y, a + 0.055, y + 0.006 * t, head, 0.006), stitch(a, y - 0.017, a, y + 0.017, head, 0.005); }
  for (const e of [-1, 1]) stitch(e * 0.3 - 0.13, 1.655 + e * 0.012, e * 0.3 + 0.13, 1.655 - e * 0.012, head, 0.007);
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), fg.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)), fg.setIndex(idx);
  const thread = new THREE.MeshStandardMaterial({ color: sew, roughness: 0.8 }), fm = mesh(fg, thread);
  fm.castShadow = false;
  for (const e of [-1, 1]) { const b = mesh(new THREE.SphereGeometry(0.036 * k, 16, 10).scale(1, 1, 0.45), new THREE.MeshStandardMaterial({ color: "#17191c", roughness: 0.22 })); b.position.set(Math.sin(e * 0.36) * 0.226 * k, 1.605 * k, Math.cos(0.36) * 0.226 * 0.94 * k), (b.rotation.y = e * 0.36); }
  // the target: a round of planks, its rings painted and knocked about
  const paint = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.62 });
  paint.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vR;").replace("#include <begin_vertex>", `#include <begin_vertex>\nvR = position.xy / ${(0.2 * k).toFixed(4)};`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vR; float hT(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float nT(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(hT(i), hT(i + vec2(1, 0)), f.x), mix(hT(i + vec2(0, 1)), hT(i + vec2(1, 1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        { float r = length(vR), w = max(fwidth(r), 0.004); vec3 lime = vec3(0.27, 0.62, 0.05), cream = vec3(0.90, 0.85, 0.70), gold = vec3(0.86, 0.52, 0.10), c = gold;
          c = mix(c, cream, smoothstep(0.24 - w, 0.24 + w, r)); c = mix(c, lime, smoothstep(0.5 - w, 0.5 + w, r)); c = mix(c, cream, smoothstep(0.76 - w, 0.76 + w, r));
          float pl = abs(fract(vR.x * 1.75 + 0.5) - 0.5), n = nT(vR * vec2(26.0, 5.0)), chip = smoothstep(0.62, 0.74, nT(vR * 6.0 + 3.0) * 0.7 + n * 0.34); c = mix(c, vec3(0.36, 0.22, 0.12) * (0.7 + 0.6 * n), chip); c *= mix(0.35, 1.0, smoothstep(0.0, 0.03, pl)) * (0.86 + 0.2 * n); diffuseColor.rgb = c; }`);
  };
  paint.customProgramCacheKey = () => `dummyTarget1:${k.toFixed(3)}`;
  const target = mesh(new THREE.CylinderGeometry(0.2 * k, 0.2 * k, 0.035 * k, 40, 1).rotateX(Math.PI / 2), paint), hoop = mesh(new THREE.TorusGeometry(0.2 * k, 0.013 * k, 8, 44), new THREE.MeshStandardMaterial({ color: "#6d6f76", roughness: 0.42, metalness: 0.75 }));
  target.position.set(0, 1.14 * k, 0.285 * k), hoop.position.set(0, 1.14 * k, 0.3 * k), (target.rotation.x = hoop.rotation.x = -0.04);
  // its arms: a pole through each sleeve, straw out of the cuff
  const arms = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group(), A = build(), x = (v) => s * v;
    shoulder.position.set(x(0.26) * k, 1.27 * k, 0);
    const rows = [[0.05, -0.04], [0.092, 0.0], [0.1, 0.08], [0.09, 0.2], [0.082, 0.3], [0.088, 0.37], [0.062, 0.4], [0.074, 0.44], [0.05, 0.45]];
    A.turn((s > 0 ? rows : rows.map(([r, y]) => [r, -y]).reverse()), { c: tint, lump: 0.16, seed: 20 + s, seg: 20, axis: "x" });
    A.turn((s > 0 ? [[0.03, 0.3], [0.03, 0.56], [0.0, 0.565]] : [[0.0, -0.565], [0.03, -0.56], [0.03, -0.3]]), { c: oak, kind: 2, seg: 10, axis: "x" });
    A.turn([[0.06, x(0.4) - 0.014], [0.073, x(0.4) - 0.008], [0.076, x(0.4)], [0.073, x(0.4) + 0.008], [0.06, x(0.4) + 0.014]], { c: rope, kind: 1, seg: 18, axis: "x" });
    A.straw([x(0.43), 0, 0], [s, 0, 0], 34, 0.15, 0.06, 30 + s);
    mesh(A.done(1), cloth, shoulder), body.add(shoulder), arms.push(shoulder);
  }
  const mats = [cloth, paint];
  return { g, body, mats, base: mats.map((m) => m.emissive.clone()), arms, legs: [], wings: [], club: new THREE.Object3D(), sy: 1, anim: null, dummy: true };
}
