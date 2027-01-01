// The Sendlands' ground, streamed (land mode): the real land under you at the Universe's scale, 8.8 km of it, from
// realm/citadel/terrain.js's heightAt. Three levels (ground-core.js LEVELS): the whole land at 32 m a step, always
// there (the horizon is the land itself, kilometres off through the haze); 512 m tiles at 8 m round you; 128 m chunks
// at 2 m nearest you. Each finer piece hides the coarser one under it (a mask texture, one texel per chunk: the
// coarser one's fragments there are left out) and lays its edges on the coarser line where a coarser piece meets it
// (stitched: no cracks), with a skirt under every edge for the moment a neighbour is still on its way. Pieces are
// built a slice at a time (generators: a few ms a frame, nearest first, never a long hitch), the far ones dropped.
//
// Colours are per vertex (realm/citadel/ground.js: each region's country, rock on the steep faces, snow on the
// peaks, sand on the beaches and banks, the roads, the town's paving), with a fine noise in the shader so the ground
// isn't flat colour up close. The water (land-water.js: the Universe's sea's own shading, ocean.js): lakes at their
// levels and rivers falling down their valleys (water-shapes.js: each vertex its shore, depth and current), the sea all
// round, foam at every shore, the sky and the hills in it; lava glowing, bogs murky.
//
//   const S = yield* streamLandSteps({ scene, meta, A, ground, phone, terrain })   (ground: ground-core.js createLandGround;
//                          terrain: the land's own, SENDLANDS_TERRAIN's shape; Send Royale passes its island's, royale/map.js)
//   S.prime(x, z)          builds the pieces under (x, z), in short steps (engine/breath.js; install: the first frame isn't bare)
//   S.update(dt, t, x, z)  every frame: what to build and drop round (x, z), a slice of building, the water's ripples
//   S.on(fn)               fn({ type: 'near' | 'mid', state: 'ready' | 'drop', piece }) (scenery.js, art.js)
//   S.stats()              pieces, builds, the slowest slice, bytes held, draw calls
import * as THREE from "three";
import * as G from "/realm/citadel/geo.js";
import { heightAt, waterLevelAt, SEA_Y, VOID_Y, LAKE_LEVEL, RIVER_LEVEL } from "/realm/citadel/terrain.js";
import { groundColor, pieceContext } from "/realm/citadel/ground.js";
import { LEVELS, vertsOf, gridJob, coreAt, gridIndex, edgeVertex, edgeHeights, ringOf, pieceBytes } from "./ground-core.js";
import { timed } from "./scenery.js";
import { createWaterLook } from "./land-water.js";
import { waterShapes } from "./water-shapes.js";

const NEAR = LEVELS.near, MID = LEVELS.mid;
const PER = MID.size / NEAR.size; // chunks a tile

/**
 * A land's terrain as the streaming reads it. The Sendlands' is this; another land passes its own of the same shape:
 *   id, size [W, H] (a multiple of 512), center [x, z], rimR (m from the center past which low ground is sea),
 *   town { center, r } | null (the flagstones), heightAt, waterLevelAt, waterAt (→ a WATER_IDX kind | null), seaAt,
 *   dist (from the center), SEA_Y, VOID_Y, groundColor(x, z, h, steep, bank, water, ctx, out), pieceContext(x0, z0, size),
 *   material(level, mask) (its own ground, optional), waterShapes() (water-shapes.js' shape), nearWater(x, z) (the level of the water nearest, else null)
 */
export const SENDLANDS_TERRAIN = {
  id: "sendlands",
  size: G.LAND.size,
  center: G.LAND.center,
  rimR: G.LAND.rimR,
  town: { center: G.LAND.center, r: G.LAND.wallR - 1 },
  heightAt,
  waterLevelAt,
  waterAt: G.waterAt,
  seaAt: G.seaAt,
  dist: G.dist,
  SEA_Y,
  VOID_Y,
  groundColor,
  pieceContext,
  waterShapes,
  nearWater(x, z) {
    let best = SEA_Y, bd = 900;
    for (const L of G.LAKES) { if (L.kind === "lava") continue; const d = Math.hypot(x - L.cx, z - L.cy) - Math.max(L.rx, L.ry); if (d < bd) (bd = d), (best = LAKE_LEVEL.get(L.id)); }
    for (const R of G.RIVERS) { const lv = RIVER_LEVEL.get(R.id); for (let i = 0; i < R.pts.length; i++) { const d = Math.hypot(x - R.pts[i][0], z - R.pts[i][1]) - R.w; if (d < bd) (bd = d), (best = lv[i]); } }
    return best;
  },
};
const SKIRT = { 2: 3, 1: 12 }; // m a skirt hangs under each level's edges
const WATER_IDX = [null, "lake", "river", "sea", "bog", "lava", "oasis", "pond"];
const WI = Object.fromEntries(WATER_IDX.map((k, i) => [k, i]));
const clock = () => performance.now();
// the land's own budget by quality tier: how many pieces round you, and ms a frame for building them
const TIER = {
  3: { near: 2, mid: 2, ms: 3.2 },
  2: { near: 1, mid: 2, ms: 2.6 },
  1: { near: 1, mid: 1, ms: 2.2 },
};

/* ---------- the shader bits ---------- */
const NOISE_GLSL = `
float lhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lhash(i), lhash(i + vec2(1.0, 0.0)), f.x), mix(lhash(i + vec2(0.0, 1.0)), lhash(i + vec2(1.0, 1.0)), f.x), f.y); }`;
/**
 * A level's cut: nothing of it drawn where a finer piece lies over it (v: its world place in the shader). lap: how far
 * (m, in the shader's words) it still reaches in under that piece, for a land seen from high up, where the step between
 * the two would open as a crack.
 */
const maskCut = (level, CW, v = "vTW", lap = null) => level < 2
  ? lap ? `float lap = ${lap}, lv = 255.0;
        for (int k = 0; k < 4; k++) {
          vec2 mc = floor((${v}.xz + lap * vec2(k < 2 ? -1.0 : 1.0, k == 0 || k == 2 ? -1.0 : 1.0)) / ${NEAR.size.toFixed(1)});
          lv = min(lv, (mc.x < 0.0 || mc.y < 0.0 || mc.x >= ${CW.toFixed(1)} || mc.y >= ${CW.toFixed(1)}) ? 0.0 : texture2D(uMask, (mc + 0.5) / ${CW.toFixed(1)}).r * 255.0);
          if (lap < 0.001) break; // (all four are one place)
        }
        if (lv > ${level}.5) discard;` : `vec2 mc = floor(${v}.xz / ${NEAR.size.toFixed(1)});
        float lv = (mc.x < 0.0 || mc.y < 0.0 || mc.x >= ${CW.toFixed(1)} || mc.y >= ${CW.toFixed(1)}) ? 0.0 : texture2D(uMask, (mc + 0.5) / ${CW.toFixed(1)}).r * 255.0;
        if (lv > ${level}.5) discard;`
  : "";
/** The ground's material for a level: vertex colours, a fine noise near you, and the mask that lets a finer piece show through. */
function groundMaterial(level, mask, T, CW) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  m.name = `LandGround${level}`;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMask = mask.uniform;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vTW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    const cut = maskCut(level, CW);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vTW;\nuniform sampler2D uMask;\n${NOISE_GLSL}`)
      .replace("void main() {", `void main() {\n${cut}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float dk = 1.0 - smoothstep(70.0, 300.0, length(vViewPosition));${T.town ? `
        vec2 tp = abs(vTW.xz - vec2(${T.town.center[0].toFixed(1)}, ${T.town.center[1].toFixed(1)}));
        if (max(max(tp.x, tp.y), (tp.x + tp.y) * 0.70710678) < ${T.town.r.toFixed(1)}) { // the town: flagstones, each its own shade
          vec2 q = vTW.xz / 1.8; q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
          vec2 f = fract(q); float gr = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
          diffuseColor.rgb *= (0.9 + 0.16 * lhash(floor(q))) * mix(1.0, mix(0.7, 1.0, smoothstep(0.02, 0.07, gr)), dk);
        } else` : ""} diffuseColor.rgb *= 1.0 + dk * ((lnoise(vTW.xz * 0.6) - 0.5) * 0.16 + (lnoise(vTW.xz * 2.3) - 0.5) * 0.07) + (lnoise(vTW.xz * 0.045) - 0.5) * 0.12;`,
      );
  };
  m.customProgramCacheKey = () => `landGround${level}:${T.id}`;
  return m;
}
export function* streamLandSteps({ scene, meta, A, ground, phone = false, terrain = SENDLANDS_TERRAIN }) {
  const T = terrain;
  const [W, H] = T.size;
  const FAR = { ...LEVELS.far, size: W }; // (the whole land at 32 m)
  const CW = Math.ceil(W / NEAR.size), MW = Math.ceil(W / MID.size); // chunks and tiles a side
  const group = new THREE.Group();
  group.name = "land-ground";
  scene.add(group);
  const subs = new Set();
  const emit = (e) => { for (const fn of subs) try { fn(e); } catch (err) { console.error("stream-land: a listener failed", err); } };
  const stat = { builds: 0, buildMs: 0, slowest: 0, slowestId: null, dropped: 0, restitched: 0, frameMs: 0 };
  let tierNow = meta.engine?.tier ?? 3;
  const budget = () => TIER[Math.min(phone ? 1 : 3, Math.max(1, tierNow))] ?? TIER[1]; // (a phone: the lowest rings whatever its tier)

  /* ---------- the mask: which level is drawn over each chunk (0 the far land, 1 a tile, 2 a chunk) ---------- */
  const maskData = new Uint8Array(CW * CW);
  const maskTex = new THREE.DataTexture(maskData, CW, CW, THREE.RedFormat, THREE.UnsignedByteType);
  maskTex.minFilter = maskTex.magFilter = THREE.NearestFilter;
  maskTex.generateMipmaps = false;
  maskTex.unpackAlignment = 1;
  maskTex.needsUpdate = true;
  const mask = { uniform: { value: maskTex } };
  // (a land may bring its own ground: T.material(level, { uMask, cut(v, lap) }), its cut at the top of the shader's main)
  const groundOf = (l) => T.material?.(l, { uMask: mask.uniform, cut: (v, lap) => maskCut(l, CW, v, lap) }) ?? groundMaterial(l, mask, T, CW);
  const MATS = { 0: groundOf(0), 1: groundOf(1), 2: groundOf(2) };

  /* ---------- pieces ---------- */
  const pieces = new Map(); // "n:i:j" | "m:i:j" → piece
  const index = { [NEAR.size]: gridIndex(vertsOf(NEAR)), [MID.size]: gridIndex(vertsOf(MID)) };
  const sharedIndex = new Map(); // (one index buffer for every piece of a level: the same triangles)
  const indexOf = (L) => sharedIndex.get(L) ?? sharedIndex.set(L, new THREE.BufferAttribute(index[L.size], 1)).get(L);
  const keyOf = (L, i, j) => `${L === NEAR ? "n" : "m"}:${i}:${j}`;
  const tmpC = [0, 0, 0];

  /** Heights, water and colours of a piece's grid: a generator (a few ms a slice). */
  function* surfaceJob(x0, z0, L, sliceMs) {
    const n = vertsOf(L), step = L.step, m = n + 2;
    const grid = yield* gridJob(x0, z0, step, n, T.heightAt, sliceMs, clock);
    const wet = new Uint8Array(m * m);
    let t0 = clock();
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) { const w = T.waterAt(x0 + (i - 1) * step, z0 + (j - 1) * step); wet[j * m + i] = w ? WI[w] : 0; }
      if (clock() - t0 > sliceMs) { yield; t0 = clock(); }
    }
    // normals and colours of the core vertices
    // (the far land at 32 m: no road, plot or camp is wide enough to show, so none is looked for)
    const nor = new Float32Array(n * n * 3), col = new Uint8Array(n * n * 3), ctx = L === FAR ? { roads: false, spots: [], town: true } : T.pieceContext(x0, z0, L.size);
    const reach = L === NEAR ? 2 : 1; // (a near chunk's banks reach two steps: 4 m of sand)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = (j + 1) * m + i + 1, hL = grid[k - 1], hR = grid[k + 1], hU = grid[k - m], hD = grid[k + m];
        let nx = hL - hR, ny = 2 * step, nz = hU - hD;
        const l = Math.hypot(nx, ny, nz);
        nx /= l; ny /= l; nz /= l;
        const o = (j * n + i) * 3;
        nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        const w = WATER_IDX[wet[k]];
        let bank = 0;
        if (!w) for (let dj = -reach; dj <= reach && bank < 1; dj++) for (let di = -reach; di <= reach; di++) {
          const jj = j + 1 + dj, ii = i + 1 + di;
          if (jj < 0 || ii < 0 || jj >= m || ii >= m) continue;
          const wk = wet[jj * m + ii];
          if (wk && wk !== 5) bank = Math.max(bank, reach === 1 ? (di && dj ? 0.6 : 1) : 1.28 - 0.4 * Math.hypot(di, dj)); // (thinning away from it) // (no sand round lava)
        }
        T.groundColor(x0 + i * step, z0 + j * step, grid[k], 1 - ny, bank, w, ctx, tmpC);
        col[o] = Math.min(255, tmpC[0] * 255); col[o + 1] = Math.min(255, tmpC[1] * 255); col[o + 2] = Math.min(255, tmpC[2] * 255);
      }
      if (clock() - t0 > sliceMs) { yield; t0 = clock(); }
    }
    return { grid, nor, col };
  }
  /** The mesh of a piece's surface (skirted, local to (x0, z0)). */
  function meshOf(p, s) {
    const L = p.L, n = vertsOf(L), step = L.step, S = n * n, verts = S + 4 * n;
    const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), col = new Uint8Array(verts * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = j * n + i, o = v * 3;
      pos[o] = i * step; pos[o + 1] = coreAt(s.grid, n, i, j); pos[o + 2] = j * step;
    }
    nor.set(s.nor);
    col.set(s.col);
    for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) {
      const v = edgeVertex(n, side, k), o = (S + side * n + k) * 3;
      pos[o] = pos[v * 3]; pos[o + 1] = pos[v * 3 + 1] - SKIRT[L.level]; pos[o + 2] = pos[v * 3 + 2];
      nor[o] = s.nor[v * 3]; nor[o + 1] = s.nor[v * 3 + 1]; nor[o + 2] = s.nor[v * 3 + 2];
      col[o] = s.col[v * 3]; col[o + 1] = s.col[v * 3 + 1]; col[o + 2] = s.col[v * 3 + 2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3, true));
    geo.setIndex(indexOf(L));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, MATS[L.level]);
    mesh.name = `land-${L === NEAR ? "chunk" : "tile"}-${p.i}-${p.j}`;
    mesh.position.set(p.x0, 0, p.z0);
    mesh.receiveShadow = L === NEAR;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
  function* pieceJob(p) {
    const s = yield* surfaceJob(p.x0, p.z0, p.L, 2);
    p.grid = s.grid;
    if (p.L === NEAR) p.facts = yield* A.chunkJob(p.i, p.j);
    p.mesh = meshOf(p, s);
    p.ratios = [1, 1, 1, 1];
  }
  function want(L, i, j) {
    const k = keyOf(L, i, j);
    let p = pieces.get(k);
    if (p) dropping.delete(p);
    if (!p) {
      p = { key: k, L, i, j, x0: i * L.size, z0: j * L.size, built: false, job: null, mesh: null, grid: null, facts: null, ratios: null, d: Infinity, t0: 0 };
      p.job = pieceJob(p);
      pieces.set(k, p);
    }
    return p;
  }
  /** Runs a piece's job for up to `ms`; true when it's built. */
  function step(p, ms) {
    const t0 = clock();
    let done = false;
    while (clock() - t0 < ms) {
      const r = p.job.next();
      if (r.done) { done = true; break; }
    }
    const used = clock() - t0;
    stat.buildMs += used;
    if (used > stat.slowest) (stat.slowest = used), (stat.slowestId = p.key);
    if (done) timed(p.L === NEAR ? "chunkMesh" : "tileMesh", () => ready(p));
    return done;
  }
  function ready(p) {
    p.built = true;
    p.job = null;
    stat.builds++;
    group.add(p.mesh);
    if (p.L === NEAR) ground.put(p.i, p.j, p.grid, p.facts.walk);
    remask(p);
    emit({ type: p.L === NEAR ? "near" : "mid", state: "ready", piece: p });
  }
  function drop(p) {
    pieces.delete(p.key);
    if (!p.built) return;
    group.remove(p.mesh);
    p.mesh.geometry.dispose(); // (the index is shared: three keeps it while another geometry uses it)
    if (p.L === NEAR) ground.drop(p.i, p.j);
    p.built = false;
    stat.dropped++;
    remask(p);
    emit({ type: p.L === NEAR ? "near" : "mid", state: "drop", piece: p });
    p.grid = p.facts = p.mesh = null;
  }
  /** The mask's cells under a piece, from what's built now; any change re-stitches the pieces round them. */
  let dirty = false;
  const changed = []; // the mask's cells that changed since the last re-stitch
  function remask(p) {
    const cells = p.L === NEAR ? [[p.i, p.j]] : Array.from({ length: PER * PER }, (_, k) => [p.i * PER + (k % PER), p.j * PER + Math.floor(k / PER)]);
    for (const [ci, cj] of cells) {
      if (ci < 0 || cj < 0 || ci >= CW || cj >= CW) continue;
      const lv = pieces.get(keyOf(NEAR, ci, cj))?.built ? 2 : pieces.get(keyOf(MID, Math.floor(ci / PER), Math.floor(cj / PER)))?.built ? 1 : 0;
      if (maskData[cj * CW + ci] !== lv) (maskData[cj * CW + ci] = lv), (dirty = true), changed.push(ci, cj);
    }
  }
  const cellLevel = (ci, cj) => (ci < 0 || cj < 0 || ci >= CW || cj >= CW ? 0 : maskData[cj * CW + ci]);
  const edgeTmp = new Float32Array(vertsOf(FAR));
  /** Lays each edge of a piece on its neighbour's line (its own heights where the neighbour is as fine). */
  function restitch(p) {
    const n = vertsOf(p.L), pos = p.mesh.geometry.attributes.position, S = n * n;
    let moved = false;
    for (let side = 0; side < 4; side++) {
      let ratio;
      if (p.L === NEAR) {
        const [di, dj] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side], lv = cellLevel(p.i + di, p.j + dj);
        ratio = lv >= 2 ? 1 : lv === 1 ? MID.step / NEAR.step : FAR.step / NEAR.step;
      } else {
        const [di, dj] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
        ratio = pieces.get(keyOf(MID, p.i + di, p.j + dj))?.built ? 1 : FAR.step / MID.step;
      }
      if (p.ratios[side] === ratio) continue;
      p.ratios[side] = ratio;
      moved = true;
      edgeHeights(p.grid, n, side, ratio, edgeTmp);
      for (let k = 0; k < n; k++) {
        const v = edgeVertex(n, side, k);
        pos.array[v * 3 + 1] = edgeTmp[k];
        pos.array[(S + side * n + k) * 3 + 1] = edgeTmp[k] - SKIRT[p.L.level];
      }
    }
    if (moved) (pos.needsUpdate = true), stat.restitched++;
  }

  /* ---------- the far land: the whole of it at 32 m, built once (with an apron down into the sea past its edge) ---------- */
  function* buildFar() {
    const t0 = clock(), n = vertsOf(FAR), s = yield* surfaceJob(0, 0, FAR, 4), S = n * n, verts = S + 4 * n;
    const pos = new Float32Array(verts * 3), nor = new Float32Array(verts * 3), col = new Uint8Array(verts * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = (j * n + i) * 3;
      pos[o] = i * FAR.step; pos[o + 1] = Math.max(coreAt(s.grid, n, i, j), T.VOID_Y + 60); pos[o + 2] = j * FAR.step; // (the rifts: deep enough from afar)
    }
    nor.set(s.nor);
    col.set(s.col);
    const [cx, cz] = T.center;
    for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) {
      const v = edgeVertex(n, side, k), o = (S + side * n + k) * 3, x = pos[v * 3], z = pos[v * 3 + 2], dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1;
      pos[o] = x + (dx / l) * 1800; pos[o + 1] = T.SEA_Y - 80; pos[o + 2] = z + (dz / l) * 1800;
      nor[o] = nor[v * 3]; nor[o + 1] = nor[v * 3 + 1]; nor[o + 2] = nor[v * 3 + 2];
      col[o] = col[v * 3] * 0.7; col[o + 1] = col[v * 3 + 1] * 0.7; col[o + 2] = col[v * 3 + 2] * 0.7;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3, true));
    geo.setIndex(new THREE.BufferAttribute(gridIndex(n), 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, MATS[0]);
    mesh.name = "land-far";
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    stat.farMs = Math.round(clock() - t0);
    return { mesh, grid: s.grid, col: s.col, n };
  }
  const far = yield* buildFar();
  yield;

  /* ---------- the water: the Universe's sea's look (land-water.js) on the lakes, rivers, bogs and the sea ---------- */
  const WU = { uWT: { value: 0 } }; // (the lava's own clock)
  const own = []; // what the water holds besides the look's own (the lava's material, the sea's texture): freed on dispose
  const water = new THREE.Group();
  water.name = "land-water";
  group.add(water);
  /** The level of the water nearest (x, z): where the reflection is caught from. */
  const levelNear = (x, z) => {
    const w = T.waterLevelAt(x, z);
    if (w != null) return w;
    return T.nearWater?.(x, z) ?? T.SEA_Y;
  };
  const look = createWaterLook({ renderer: meta.engine?.renderer, scene, camera: meta.camera, meta, farMesh: far.mesh, levelNear, phone });
  {
    const shapes = T.waterShapes();
    const meshOfShape = (sh, material, name) => {
      if (!sh.index.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(sh.pos, 3));
      g.setAttribute("shallow", new THREE.BufferAttribute(sh.shallow, 3));
      g.setAttribute("deep", new THREE.BufferAttribute(sh.deep, 3));
      g.setAttribute("shore", new THREE.BufferAttribute(sh.shore, 2));
      g.setAttribute("flow", new THREE.BufferAttribute(sh.flow, 2));
      g.setAttribute("color", g.getAttribute("shallow")); // (the lava's vertex colours)
      g.setIndex(new THREE.BufferAttribute(sh.index, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.name = name;
      mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      water.add(mesh);
    };
    // lava: unlit, its crust flowing slowly over the glow
    const lava = new THREE.MeshBasicMaterial({ vertexColors: true });
    lava.name = "Neon_lava";
    lava.onBeforeCompile = (sh) => {
      sh.uniforms.uWT = WU.uWT;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRw;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvRw = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform float uWT; varying vec3 vRw;\n${NOISE_GLSL}`)
        .replace("#include <color_fragment>", "#include <color_fragment>\n{\n          // plates of cooling crust riding the flow, split where it still burns: broad rifts, cracks across the plates, hairlines\n          vec2 q = vRw.xz; float t = uWT, px = max(length(dFdx(q)), length(dFdy(q)));\n          q += vec2(t * 0.22, t * 0.09) + 7.0 * (vec2(lnoise(q * 0.045 + t * 0.012), lnoise(q * 0.045 + 31.0 - t * 0.01)) - 0.5);\n          float a = 1.0 - abs(2.0 * lnoise(q * 0.052) - 1.0), b = 1.0 - abs(2.0 * lnoise(q * 0.17 + 9.0) - 1.0), c = 1.0 - abs(2.0 * lnoise(q * 0.61 + 4.0) - 1.0);\n          float near = 1.0 - smoothstep(0.12, 0.7, px), mid = 1.0 - smoothstep(0.5, 2.6, px), pool = smoothstep(0.66, 0.84, lnoise(q * 0.031 + 17.0));\n          float heat = max(smoothstep(0.78, 0.985, a), max(0.72 * smoothstep(0.86, 0.99, b) * mid, 0.42 * smoothstep(0.88, 0.99, c) * near * smoothstep(0.45, 0.8, a)));\n          heat = max(heat, pool * (0.62 + 0.3 * lnoise(q * 0.4 - t * 0.12))) * (0.86 + 0.14 * sin(t * 0.7 + q.x * 0.11));\n          float rough = 0.6 * lnoise(q * 0.9) + 0.4 * mix(0.5, lnoise(q * 4.3), near);\n          vec3 crust = vec3(0.05, 0.036, 0.034) * (0.45 + 1.1 * rough) + vec3(0.3, 0.03, 0.004) * smoothstep(0.52, 0.9, a) * 0.6;\n          diffuseColor.rgb = mix(crust, vec3(2.4, 0.95 * heat, 0.3 * heat * heat * heat) * heat, smoothstep(0.02, 0.45, heat));\n        }");
    };
    lava.customProgramCacheKey = () => "landLava2";
    own.push(lava);
    meshOfShape(shapes.water, look.material({ key: "inland" }), "land-water");
    meshOfShape(shapes.bog, look.material({ key: "bog", chop: 0.25, foam: 0.35, refl: 0.4, opacity: 1.02 }), "land-bog");
    meshOfShape(shapes.lava, lava, "land-lava");
  }
  yield;
  { // the sea: one sheet out to the horizon, cut away wherever the land is and shaded by its depth (both from the far
    // land's own grid: R where it's sea (never in a rift: a drop with no water in it), G its depth from −4 to 28 m)
    const n = far.n, sea = new Uint8Array(n * n), m = n + 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (T.seaAt(i * FAR.step, j * FAR.step) || coreAt(far.grid, n, i, j) < T.SEA_Y - 0.5 && !(coreAt(far.grid, n, i, j) < T.VOID_Y + 50) && T.dist(i * FAR.step, j * FAR.step) > T.rimR - 600) sea[j * n + i] = 255;
    const rg = new Uint8Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, grown = sea[k] || (i > 0 && i < n - 1 && j > 0 && j < n - 1 && (sea[k - 1] || sea[k + 1] || sea[k - n] || sea[k + n])); // (one step out past the shoreline: the beach rises over it there anyway)
      rg[k * 2] = grown ? 255 : 0;
      rg[k * 2 + 1] = Math.round(Math.max(0, Math.min(1, (T.SEA_Y - far.grid[(j + 1) * m + i + 1] + 4) / 32)) * 255);
    }
    const tex = new THREE.DataTexture(rg, n, n, THREE.RGFormat, THREE.UnsignedByteType);
    own.push(tex);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    const g = new THREE.PlaneGeometry(2, 2, 96, 96).rotateX(-Math.PI / 2), P = g.attributes.position, out = (t) => Math.sign(t) * (0.12 * Math.abs(t) + 0.88 * Math.abs(t) ** 5) * 30000;
    for (let k = 0; k < P.count; k++) P.setXYZ(k, out(P.getX(k)), 0, out(P.getZ(k))); // (small pieces round the land, big ones out to the horizon: over two huge triangles the depth is off by tens of meters, and from high up the bed shows through)
    const box = new THREE.Vector4(-FAR.step / 2, -FAR.step / 2, 1 / (n * FAR.step), 1 / (n * FAR.step)); // (a texel's middle on its far-grid vertex)
    const mesh = new THREE.Mesh(g, look.material({ key: "sea", sea: true, seaTex: tex, seaBox: box }));
    mesh.name = "land-sea";
    mesh.position.set(W / 2, T.SEA_Y, H / 2);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    water.add(mesh);
  }

  /* ---------- streaming round you ---------- */
  let focus = { ci: -1, cj: -1, ti: -1, tj: -1 }, wanted = [];
  const dropping = new Set(); // built pieces on their way out (a couple a frame: no long frame when a whole row goes)
  function plan(x, z) {
    const b = budget(), ci = Math.floor(x / NEAR.size), cj = Math.floor(z / NEAR.size), ti = Math.floor(x / MID.size), tj = Math.floor(z / MID.size);
    if (ci === focus.ci && cj === focus.cj && ti === focus.ti && tj === focus.tj && wanted.r === b) return;
    focus = { ci, cj, ti, tj };
    const list = [];
    for (const [i, j, d] of ringOf(x, z, NEAR.size, b.near, [CW, CW])) list.push(want(NEAR, i, j)), (list[list.length - 1].d = d);
    for (const [i, j, d] of ringOf(x, z, MID.size, b.mid, [MW, MW])) list.push(want(MID, i, j)), (list[list.length - 1].d = d * 0.5 + 40); // (a tile matters a little less than a chunk the same distance off)
    wanted = list.sort((a, c) => a.d - c.d);
    wanted.r = b;
    // drop what's two rings out (one ring of slack: no thrashing at a border)
    for (const p of [...pieces.values()]) {
      const L = p.L, r = (L === NEAR ? b.near : b.mid) + 1, fi = L === NEAR ? ci : ti, fj = L === NEAR ? cj : tj;
      if (Math.max(Math.abs(p.i - fi), Math.abs(p.j - fj)) > r) (p.built ? dropping.add(p) : drop(p));
    }
  }
  /** Builds everything under (x, z) before anything's shown: the chunk you stand in, its neighbours, their tile. */
  function* prime(x, z) {
    plan(x, z);
    for (const p of wanted) {
      if (p.built) continue;
      const near = p.L === NEAR ? Math.max(Math.abs(p.i - focus.ci), Math.abs(p.j - focus.cj)) <= 1 : Math.max(Math.abs(p.i - focus.ti), Math.abs(p.j - focus.tj)) <= 1;
      if (!near) continue;
      while (!step(p, 8)) yield;
      yield;
    }
    for (const p of dropping) drop(p);
    dropping.clear();
    afterChanges(Infinity);
    stat.primeMs = Math.round(stat.buildMs);
    stat.slowest = 0; // (from here on: the slices a frame spends)
  }
  /** After the mask changed: the texture goes up, and the pieces next to what changed lay their edges again (at most
   *  `max` a frame: the rest the next, their skirts covering the moment). */
  const stitching = new Set();
  function afterChanges(max = 6) {
    if (dirty) {
      dirty = false;
      maskTex.needsUpdate = true;
      for (const p of pieces.values()) {
        if (!p.built) continue;
        const i0 = p.L === NEAR ? p.i - 1 : p.i * PER - 1, i1 = p.L === NEAR ? p.i + 1 : p.i * PER + PER, j0 = p.L === NEAR ? p.j - 1 : p.j * PER - 1, j1 = p.L === NEAR ? p.j + 1 : p.j * PER + PER;
        for (let k = 0; k < changed.length; k += 2) if (changed[k] >= i0 && changed[k] <= i1 && changed[k + 1] >= j0 && changed[k + 1] <= j1) { stitching.add(p); break; }
      }
      changed.length = 0;
    }
    let n = 0;
    for (const p of stitching) {
      if (n++ >= max) break;
      stitching.delete(p);
      if (p.built) restitch(p);
    }
  }
  let rippleT = 0, tierAt = 0, waterDt = 0;
  const waterTick = () => look.update(waterDt, tierNow); // (made once: no closure a frame)
  function update(dt, t, x, z) {
    const f0 = clock();
    if (t - tierAt > 1) { tierAt = t; tierNow = meta.engine?.tier ?? 3; }
    plan(x, z);
    let gone = 0;
    for (const p of dropping) { dropping.delete(p); timed("drop", () => drop(p)); if (++gone >= 2) break; }
    // build: nearest first, a few ms a frame (more while the ground under you is still on its way)
    const own = pieces.get(keyOf(NEAR, focus.ci, focus.cj));
    let ms = own && !own.built ? 6 : budget().ms;
    const until = clock() + ms;
    for (const p of wanted) {
      if (p.built || !pieces.has(p.key)) continue;
      const left = until - clock();
      if (left <= 0.2) break;
      if (!step(p, left)) break;
    }
    timed("restitch", afterChanges);
    // the water: its clock, the sun and the light on it, the sky (and the hills) in it now and then
    rippleT += dt;
    WU.uWT.value = rippleT;
    waterDt = dt;
    timed("water", waterTick);
    stat.frameMs = clock() - f0;
  }
  function stats() {
    let near = 0, mid = 0, queued = 0, bytes = far.mesh.geometry.attributes.position.array.byteLength * 2.4;
    for (const p of pieces.values()) {
      if (!p.built) { queued++; continue; }
      if (p.L === NEAR) near++; else mid++;
      bytes += pieceBytes(p.L, { walk: Boolean(p.facts?.walk) });
    }
    return { near, mid, queued, builds: stat.builds, dropped: stat.dropped, restitched: stat.restitched, buildMs: Math.round(stat.buildMs), slowestSlice: +stat.slowest.toFixed(1), slowestId: stat.slowestId, farMs: stat.farMs, primeMs: stat.primeMs, mb: +(bytes / 1048576).toFixed(1), frameMs: +stat.frameMs.toFixed(2), water: look.stats() };
  }
  return {
    group,
    prime,
    update,
    stats,
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    /** Every piece built now (scenery.js catches up on the ones it missed). */
    built: () => [...pieces.values()].filter((p) => p.built),
    /** The far land's grid (32 m, bordered) and colours: the maps are drawn from it. */
    far: { grid: far.grid, col: far.col, n: far.n, step: FAR.step },
    mask: maskData,
    /** The mask as a uniform ({ value: texture }): anything drawn from afar that a near chunk draws itself (the far forest) hides by it. */
    maskUniform: mask.uniform,
    dispose() {
      for (const p of [...pieces.values()]) drop(p);
      scene.remove(group);
      far.mesh.geometry.dispose();
      look.dispose(); // (its materials, its chop texture, the reflection's cube target)
      for (const o of water.children) o.geometry.dispose();
      for (const o of own) o.dispose();
      for (const m of Object.values(MATS)) m.dispose();
      maskTex.dispose();
    },
  };
}
