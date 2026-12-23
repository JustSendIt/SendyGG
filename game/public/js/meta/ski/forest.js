// The ski mountains' forest (UNIVERSE.md §4 "The mountains and the ski resort"): the islands' own pines (trees.js: the
// same species, bark, needles, sway and light) with snow lying on their boughs, planted by ski/resort.js `trees()` (never
// on a trail, a lift line, a plaza or a cliff). In 120 m cells: the detailed pine close by, its lighter build further
// out, and past that one cheap snowy cone per tree (one draw per area; the trees a cell shows itself are hidden from it),
// so the whole ring's forest stays a few dozen draws on a phone.
//
//   const F = createForest({ group, list, trees: meta.trees }); F.update(camera, tier); F.reground(areaId, groundAt)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SPECIES, speciesGeometry } from "../trees.js";
import { VIEW } from "../view.js";

const CELL = 120;
const TAU = Math.PI * 2;
// how far the detailed and the light pines reach by quality tier (beyond: the cones)
const REACH = { 3: [64, 420], 2: [44, 300], 1: [26, 190] };
const h01 = (x, z, salt) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** A cone standing in for a far pine (about its height and spread): dark under white, or green all the way (summer). */
function coneGeometry(green = false) {
  const parts = [];
  const paint = (g, c) => {
    const n = g.attributes.position.count, col = new Float32Array(n * 3), cc = new THREE.Color(c);
    for (let i = 0; i < n; i++) (col[i * 3] = cc.r), (col[i * 3 + 1] = cc.g), (col[i * 3 + 2] = cc.b);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g.toNonIndexed();
  };
  parts.push(paint(new THREE.CylinderGeometry(0.16, 0.24, 1.4, 5).translate(0, 0.7, 0), "#4a3226"));
  parts.push(paint(new THREE.ConeGeometry(2.5, 4.2, 7).translate(0, 1.2 + 2.1, 0), green ? "#2f5a2c" : "#24473c"));
  parts.push(paint(new THREE.ConeGeometry(1.7, 3.4, 7).translate(0, 3.1 + 1.7, 0), green ? "#44753a" : "#dfe8f6"));
  return mergeGeometries(parts);
}
/** The same stand-in, drawn as a fir: six ragged skirts of boughs, dark within, their tips under snow (or, green, the sun).
 *  @param white  how snowed under it is (0 … 1), so it matches the pines near by */
export function firGeometry(green = false, white = 0) {
  const P = [], N = [], C = [], c = new THREE.Color(), dark = new THREE.Color(green ? "#1f4220" : "#183429"), mid = new THREE.Color(green ? "#3a6a31" : "#3f6355"), tip = new THREE.Color(green ? "#6a9a48" : "#eef4fc");
  if (!green) dark.lerp(tip, white * 0.62), mid.lerp(tip, white * 0.9);
  const put = (x, y, z, k, up) => { const l = Math.hypot(x, z) || 1, n = new THREE.Vector3(x / l, up, z / l).normalize(); P.push(x, y, z), N.push(n.x, n.y, n.z), c.copy(k < 0.5 ? dark : mid).lerp(k < 0.5 ? mid : tip, k < 0.5 ? k * 2 : k * 2 - 1), C.push(c.r, c.g, c.b); };
  const SIDES = 10;
  [[0.75, 3.1, 2.45], [1.65, 3.9, 2.2], [2.6, 4.7, 1.85], [3.55, 5.4, 1.45], [4.45, 6.0, 1.02], [5.3, 6.95, 0.6]].forEach(([y, top, r], t) => {
    // (every other bough reaches out and hangs, and no two skirts line up)
    const rim = Array.from({ length: SIDES }, (_, k) => { const a = ((k + t * 0.37) / SIDES) * TAU, h = h01(k * 7.1, t * 3.3, 9), out = k % 2 ? 1 - 0.12 * h : 0.66 + 0.1 * h; return [Math.cos(a) * r * out, y + (k % 2 ? -0.2 * h : 0.34), Math.sin(a) * r * out, k % 2 ? 0.98 - 0.2 * h : 0.3]; });
    for (let k = 0; k < SIDES; k++) { const a = rim[k], b = rim[(k + 1) % SIDES]; put(0, top, 0, 0.35, 0.9), put(b[0], b[1], b[2], b[3], 0.55), put(a[0], a[1], a[2], a[3], 0.55); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
  return g;
}

/**
 * @param o.fir    far trees drawn as firs, not plain cones (about twice a cone's faces)
 * @param o.group  where the meshes go
 * @param o.list   the trees: [{ x, y, z, s, k, area }] (y: the drawn ground under it)
 * @param o.trees  the islands' trees (trees.js createTrees: its materials and the uniforms it keeps moving)
 * @param o.snow   how much of what faces up is white (0 … 1); clumps: in heaps on the boughs, green between
 * @param o.colliders  a trunk to walk into per tree (skis hit them through ski/scene.js treeAt)
 */
export function createForest({ group, list, trees, colliders = null, summer = new Set(), snow = 0.72, clumps = false, fir = false }) {
  const geos = speciesGeometry("pine"); // [far, near]
  const S = SPECIES.pine;
  const { mat, depth } = trees.materials(snow, clumps);
  // (a summer area's pines: no snow on them, and green cones far off)
  const bare = summer.size ? trees.materials(0) : null;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const matrixOf = (t) => (q.setFromAxisAngle(p.set(0, 1, 0), t.k * TAU), m4.compose(p.set(t.x, t.y, t.z), q, sc.set(t.s, t.s * (0.92 + h01(t.x, t.z, 4) * 0.2), t.s)));

  // the cones: one mesh per area, a tree hidden (aHide) while its cell draws it as a pine
  const cone = fir ? firGeometry(false, clumps ? 0.2 : Math.min(1, snow * 1.3)) : coneGeometry(), green = summer.size ? (fir ? firGeometry(true) : coneGeometry(true)) : null;
  const coneMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  coneMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aHide;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed *= 1.0 - aHide;");
  };
  coneMat.customProgramCacheKey = () => "skiCone1";
  const greenCone = summer.size ? coneMat.clone() : null;
  if (greenCone) (greenCone.color.set("#dfe8c8"), (greenCone.onBeforeCompile = coneMat.onBeforeCompile), (greenCone.customProgramCacheKey = coneMat.customProgramCacheKey));
  const areas = new Map(); // id → { cones, hide, trees }
  for (const t of list) {
    if (!areas.has(t.area)) areas.set(t.area, { trees: [] });
    const A = areas.get(t.area);
    t.slot = A.trees.length;
    A.trees.push(t);
  }
  for (const A of areas.values()) {
    const g = (summer.has(A.trees[0]?.area) ? green : cone).clone();
    A.hide = new THREE.InstancedBufferAttribute(new Float32Array(A.trees.length), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aHide", A.hide);
    A.cones = new THREE.InstancedMesh(g, summer.has(A.trees[0]?.area) ? greenCone : coneMat, A.trees.length);
    A.cones.name = "ski-cones";
    A.trees.forEach((t, i) => A.cones.setMatrixAt(i, matrixOf(t)));
    A.cones.computeBoundingSphere();
    A.cones.matrixAutoUpdate = false;
    group.add(A.cones);
  }

  // the pines: per cell a near and a far mesh sharing its instances (as trees.js does)
  const cells = new Map();
  for (const t of list) {
    const k = `${t.area}|${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
    if (!cells.has(k)) cells.set(k, { area: t.area, trees: [], state: "cone" });
    cells.get(k).trees.push(t);
  }
  for (const c of cells.values()) {
    const n = c.trees.length;
    const im = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const shake = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    const vary = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    c.trees.forEach((t, i) => {
      matrixOf(t).toArray(im.array, i * 16);
      col.set(S.tints[Math.floor(h01(t.x, t.z, 1) * S.tints.length)]).multiplyScalar(0.84 + h01(t.x, t.z, 2) * 0.2);
      tint.setXYZ(i, col.r, col.g, col.b);
      const la = h01(t.x, t.z, 3) * TAU, lm = h01(t.x, t.z, 5) * 0.12;
      vary.setXYZW(i, Math.cos(la) * lm, Math.sin(la) * lm, 0, h01(t.x, t.z, 6));
      shake.setXYZW(i, 0, 0, 0, -99);
      t.cell = c;
      t.ci = i;
      colliders?.circle({ x: t.x, z: t.z, r: 0.3 * t.s, y0: t.y - 1, y1: t.y + S.H * t.s * 0.95, wall: true, walk: false, tag: "pine" });
    });
    c.im = im;
    c.meshes = geos.map((g, d) => {
      const geo = new THREE.BufferGeometry();
      geo.index = g.index;
      for (const a of ["position", "normal", "uv", "color", "aWind", "aLeaf"]) geo.setAttribute(a, g.attributes[a]);
      geo.setAttribute("aTint", tint);
      geo.setAttribute("aShake", shake);
      geo.setAttribute("aVar", vary);
      const mesh = new THREE.InstancedMesh(geo, summer.has(c.area) ? bare.mat : mat, n);
      mesh.instanceMatrix = im;
      mesh.name = d ? "ski-pines" : "ski-pines-far";
      mesh.castShadow = d === 1;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = summer.has(c.area) ? bare.depth : depth;
      mesh.matrixAutoUpdate = false;
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += 3;
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    });
    const bs = c.meshes[1].boundingSphere;
    (c.x = bs.center.x), (c.z = bs.center.z), (c.r = bs.radius);
  }

  // the camera's own neighbourhood (8 m cells): a pine whose crown or trunk holds the camera steps aside until it's out
  // (no wall of needles filling the screen), as trees.js does for the islands' trees
  const near8 = new Map();
  for (const t of list) {
    const k = `${Math.floor(t.x / 8)},${Math.floor(t.z / 8)}`;
    if (!near8.has(k)) near8.set(k, []);
    near8.get(k).push(t);
  }
  const hidden = new Set();
  const ZERO = new Float32Array(16);
  const holds = (t, c) => {
    const dy = c.y - t.y, H = S.H * t.s;
    if (dy < -0.5 || dy > H + 0.5) return false;
    const r = (2.6 * (1 - Math.max(0, dy - 1) / H) + 0.5) * t.s; // the crown narrows to its tip
    return (c.x - t.x) ** 2 + (c.z - t.z) ** 2 < r * r;
  };
  function setShown(t, on) {
    if (on) matrixOf(t).toArray(t.cell.im.array, t.ci * 16);
    else t.cell.im.array.set(ZERO, t.ci * 16);
    t.cell.im.needsUpdate = true;
  }

  let lastAt = -1;
  const stat = { cells: cells.size, near: 0, far: 0, cones: list.length };
  return {
    /** Every frame: any pine the camera is inside is hidden, and shown again once it's out. */
    camera(camera) {
      const c = camera.position;
      for (const t of hidden) if (!holds(t, c)) (hidden.delete(t), setShown(t, true));
      const ci = Math.floor(c.x / 8), cj = Math.floor(c.z / 8);
      for (let i = ci - 1; i <= ci + 1; i++)
        for (let j = cj - 1; j <= cj + 1; j++)
          for (const t of near8.get(`${i},${j}`) ?? []) if (!hidden.has(t) && holds(t, c)) (hidden.add(t), setShown(t, false));
    },
    /** Four times a second: each cell's pines near, light or gone to cones, by its distance from the camera. */
    update(camera, tier = 3) {
      const now = performance.now();
      if (now - lastAt < 250) return;
      lastAt = now;
      const [n0, f0] = REACH[tier] ?? REACH[3];
      const nearR = n0 * Math.min(VIEW.k, 1.25), farR = f0 * VIEW.k; // (the render distance: view.js)
      stat.near = stat.far = 0;
      const dirty = new Set();
      for (const c of cells.values()) {
        const d = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) - c.r;
        const state = d < nearR ? "near" : d < farR ? "far" : "cone";
        c.meshes[1].visible = state === "near";
        c.meshes[0].visible = state === "far";
        c.meshes[0].castShadow = tier >= 3;
        if (state === "near") stat.near++;
        else if (state === "far") stat.far++;
        if ((state === "cone") !== (c.state === "cone")) {
          const A = areas.get(c.area);
          for (const t of c.trees) A.hide.array[t.slot] = state === "cone" ? 0 : 1;
          dirty.add(A);
        }
        c.state = state;
      }
      for (const A of dirty) A.hide.needsUpdate = true;
    },
    /** Stands an area's trees on the ground as it's drawn now (its snow's level of detail changed), a little sunk. */
    reground(area, groundAt) {
      const A = areas.get(area);
      if (!A) return;
      const touched = new Set();
      for (const t of A.trees) {
        const g = groundAt(t.x, t.z);
        if (!Number.isFinite(g)) continue;
        t.y = g - 0.3;
        matrixOf(t);
        A.cones.setMatrixAt(t.slot, m4);
        if (!hidden.has(t)) m4.toArray(t.cell.im.array, t.ci * 16);
        touched.add(t.cell);
      }
      A.cones.instanceMatrix.needsUpdate = true;
      for (const c of touched) c.im.needsUpdate = true;
    },
    stats: () => ({ ...stat }),
    dispose() {
      for (const c of cells.values()) for (const m of c.meshes) m.geometry.dispose();
      for (const A of areas.values()) A.cones.geometry.dispose();
      geos.forEach((g) => g.dispose());
      cone.dispose();
    },
  };
}
