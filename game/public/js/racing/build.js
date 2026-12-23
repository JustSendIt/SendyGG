// Small tools Send Racing's scenes are built with: quads gathered into one mesh, a profile drawn out along the track,
// instances, painted canvases.
import * as THREE from "three";

export const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
export const col = (c) => new THREE.Color(c);

/** A picture drawn on a canvas. */
export function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const cv = document.createElement("canvas");
  (cv.width = w), (cv.height = h);
  draw(cv.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Collects quads and triangles (flat-faced, with UVs and colors) into one geometry. */
export function acc() {
  const pos = [], uv = [], colr = [], idx = [], c0 = new THREE.Color();
  return {
    quad(a, b, c, d, uvs = [0, 0, 1, 0, 1, 1, 0, 1], color = "#ffffff") {
      const n = pos.length / 3;
      pos.push(...a, ...b, ...c, ...d), uv.push(...uvs), c0.set(color);
      for (let k = 0; k < 4; k++) colr.push(c0.r, c0.g, c0.b);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    },
    tri(a, b, c, color = "#ffffff", uvs = [0, 0, 1, 0, 0.5, 1]) {
      const n = pos.length / 3;
      pos.push(...a, ...b, ...c), uv.push(...uvs), c0.set(color);
      for (let k = 0; k < 3; k++) colr.push(c0.r, c0.g, c0.b);
      idx.push(n, n + 1, n + 2);
    },
    /** A box round (x, y0 … y0 + h, z), w along its own x, d along its z, turned by yaw; UVs in meters / m. */
    box(x, y0, z, w, h, d, yaw = 0, color = "#ffffff", m = 1) {
      const c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2, hd = d / 2, P = (a, b, e) => [x + a * c + e * s, y0 + b, z - a * s + e * c];
      const F = [[[-hw, hd], [hw, hd], w], [[hw, hd], [hw, -hd], d], [[hw, -hd], [-hw, -hd], w], [[-hw, -hd], [-hw, hd], d]];
      for (const [[ax, az], [bx, bz], l] of F) this.quad(P(ax, 0, az), P(bx, 0, bz), P(bx, h, bz), P(ax, h, az), [0, 0, l / m, 0, l / m, h / m, 0, h / m], color);
      this.quad(P(-hw, h, hd), P(hw, h, hd), P(hw, h, -hd), P(-hw, h, -hd), [0, 0, w / m, 0, w / m, d / m, 0, d / m], color);
      this.quad(P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), [0, 0, w / m, 0, w / m, d / m, 0, d / m], color);
    },
    get empty() {
      return !idx.length;
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    },
  };
}

/**
 * A profile ([[out, up], …], m) drawn along a line of frames: at(i, out, up) → [x, y, z] for i 0 … n. Faces turn at a
 * corner sharper than `crease` (°), and run smooth over a gentler one. UVs in meters / m; col(k): a color a profile's edge.
 */
export function extrude(profile, n, at, { crease = 38, m = 1, step = 2, color = null, flip = false } = {}) {
  const P = profile.length, dir = [], pos = [], uv = [], colr = [], idx = [], c = new THREE.Color();
  for (let k = 0; k < P - 1; k++) dir.push(Math.atan2(profile[k + 1][1] - profile[k][1], profile[k + 1][0] - profile[k][0]));
  // the profile's points, twice where it turns a corner
  const cols = [];
  let run = 0;
  for (let k = 0; k < P; k++) {
    if (k) run += Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]);
    const turn = k && k < P - 1 ? Math.abs(Math.atan2(Math.sin(dir[k] - dir[k - 1]), Math.cos(dir[k] - dir[k - 1]))) * 57.3 : 0;
    cols.push({ k, run, e: k - 1 });
    if (turn > crease) cols.push({ k, run, e: k, cut: true });
  }
  const W = cols.length;
  for (let i = 0; i <= n; i++)
    for (const q of cols) {
      pos.push(...at(i, profile[q.k][0], profile[q.k][1])), uv.push(q.run / m, (i * step) / m);
      if (color) c.set(color(Math.max(0, Math.min(P - 2, q.cut ? q.k : q.k)), i)), colr.push(c.r, c.g, c.b);
    }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < W - 1; j++) {
      if (cols[j + 1].cut) continue;
      const a = i * W + j, b = a + 1, d = a + W, e = d + 1;
      flip ? idx.push(a, d, b, b, d, e) : idx.push(a, b, d, b, e, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const instanced = (geo, mat, list, { shadow = false } = {}) => {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  list.forEach((o, i) => {
    q.setFromEuler(e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0));
    M.compose(p.set(o.x, o.y, o.z), q, s.set(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1));
    m.setMatrixAt(i, M);
    if (o.color) m.setColorAt(i, c.set(o.color));
  });
  m.count = list.length;
  m.computeBoundingSphere();
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
};
/** Instances in cells of `cell` m, each its own mesh: what's behind you, or past `far` m, isn't drawn (cull(camera)). */
export function scattered(root, geo, mat, list, { cell = 90, far = Infinity, shadow = false } = {}) {
  const by = new Map(), out = [];
  for (const o of list) {
    const k = `${Math.floor(o.x / cell)},${Math.floor(o.z / cell)}`;
    (by.get(k) ?? by.set(k, []).get(k)).push(o);
  }
  for (const l of by.values()) {
    const m = instanced(geo, mat, l, { shadow });
    m.matrixAutoUpdate = false;
    out.push(m), root.add(m);
  }
  return {
    meshes: out,
    cull(eye) {
      if (far < Infinity) for (const m of out) m.visible = m.boundingSphere.center.distanceTo(eye) - m.boundingSphere.radius < far;
    },
  };
}

/** A geometry in one color (or color(x, y, z) a corner), for merging. */
export function paintGeo(g, color) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(), p = g.attributes.position;
  if (typeof color !== "function") c.set(color);
  for (let i = 0; i < n; i++) {
    if (typeof color === "function") c.set(color(p.getX(i), p.getY(i), p.getZ(i)));
    (a[i * 3] = c.r), (a[i * 3 + 1] = c.g), (a[i * 3 + 2] = c.b);
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

const formGeos = new Map();
/** One form out of a set's shared geometry (meta/nature.js: every form in one, each instance showing its own). */
export function formOf(geo, f) {
  const key = `${geo.uuid}:${f}`;
  if (formGeos.has(key)) return formGeos.get(key);
  const F = geo.attributes.aForm, at = new Map(), idx = [], n = geo.index ? geo.index.count : F.count, g = new THREE.BufferGeometry();
  for (let i = 0; i < n; i++) {
    const v = geo.index ? geo.index.getX(i) : i;
    if (Math.round(F.getX(v)) !== f) continue;
    if (!at.has(v)) at.set(v, at.size);
    idx.push(at.get(v));
  }
  for (const [name, a] of Object.entries(geo.attributes)) {
    const out = new Float32Array(at.size * a.itemSize);
    for (const [v, k] of at) for (let j = 0; j < a.itemSize; j++) out[k * a.itemSize + j] = a.getComponent(v, j);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  g.setIndex(idx);
  formGeos.set(key, g);
  return g;
}
/**
 * plantNature's instances drawn a form at a time and a cell at a time (a set's own mesh runs every form's corners for each
 * instance: fine for a few, ten million triangles for a canyon), near ones whole and far ones light. → { meshes, cull(eye) }
 */
export function byForm(root, im, { cell = 160, near = 70, far = 900 } = {}) {
  const by = new Map(), m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color(), out = [], light = im.userData.far;
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m), im.getColorAt(i, c), p.setFromMatrixPosition(m);
    const f = Math.floor(c.r * 8), k = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)},${f}`;
    (by.get(k) ?? by.set(k, { f, l: [] }).get(k)).l.push(i);
  }
  for (const { f, l } of by.values()) {
    const make = (src) => {
      const g = formOf(src.geometry, f);
      if (!g.index.count) return null;
      const q = new THREE.InstancedMesh(g, src.material, l.length);
      l.forEach((i, k) => { im.getMatrixAt(i, m), q.setMatrixAt(k, m), im.getColorAt(i, c), q.setColorAt(k, c); });
      (q.customDepthMaterial = src.customDepthMaterial), (q.castShadow = q.receiveShadow = true), (q.matrixAutoUpdate = false), (q.name = src.name);
      q.computeBoundingSphere();
      return root.add(q), q;
    };
    const F = make(light), N = near > 0 ? make(im) : null;
    if (F) out.push([N ?? F, F]);
  }
  im.dispose(), light.dispose();
  return {
    meshes: out.flat(),
    cull(eye) {
      for (const [N, F] of out) {
        const d = F.boundingSphere.center.distanceTo(eye) - F.boundingSphere.radius, on = N !== F && d < near;
        F.visible = !on && d < far;
        if (N !== F) N.visible = on;
      }
    },
  };
}
