// The wild country of Send Royale's island (UNIVERSE.md §4 "One look for every core game"): what grows and lies between
// the places. Every tree and rock is where royale/map.js scattered it (the match server's own cover); this draws them,
// and what's only to look at round them.
//   the lawn     thousands of tufts that go where you go (engine/sward.js), where the plan of the ground says grass
//   the trees    the Universe's species: whole within two hundred meters, light ones out to the horizon, so the forests
//                stand from the rocket down; groves of maple and blossom among the oaks
//   the rocks    meta/nature.js's own: boulders, slabs, outcrops, with stones and pebbles strewn round them
//   underfoot    low bushes at the trees' feet, wildflowers through the meadows
//
//   const W = yield* wildSteps({ group, map, stream, plan, tier, phone, light })     (createWild: all at once)     plan: royale/streets.js planOf's { data, n }
//   W.update(dt, t, x, z, camera)     W.stats()     W.dispose()
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { atOnce } from "../../engine/breath.js";
import { createSward } from "../../engine/sward.js";
import { formOf, paintGeo } from "../../racing/build.js";
import { createPool } from "../land/pool.js";
import { formAt, natureMaterial, rockLook, rockSet, ROCK_FORMS } from "../nature.js";
import { createTrees, leafSteps, speciesGeometry, SPECIES } from "../trees.js";
import { createWind } from "../wind.js";

export const GREENS = { a: "#547a38", b: "#87994d", dry: 0.8 };
const CELL = 128, CLOSE = 200, m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), c4 = new THREE.Color();
export const h01 = (x, z, k) => { let h = (Math.imul(Math.round(x * 10) | 0, 73856093) ^ Math.imul(Math.round(z * 10) | 0, 19349663) ^ Math.imul(k, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** A slow swell over the land, 0 … 1: where a grove's kind changes. */
const swell = (x, z, s) => 0.5 + 0.25 * Math.sin(x / 210 + s) * Math.cos(z / 170 - s * 1.7) + 0.25 * Math.sin((x + z) / 330 + s * 2.3);

/** The species a scattered tree is drawn as (its trunk stands where the map says, whatever it wears). */
export function speciesOf(t) {
  if (t.kind === "pine") return "pine";
  const g = swell(t.x, t.z, 1), r = h01(t.x, t.z, 21);
  if (g > 0.78) return r < 0.7 ? "cherry" : "birch";
  if (g < 0.24) return r < 0.65 ? "maple" : "oak";
  return t.kind === "birch" ? "birch" : r < 0.8 ? "oak" : "maple";
}

/** A clump of wildflowers: stems leaning out from one root, each with its bloom (colored by the instance). */
function flowers(n = 9) {
  const parts = [];
  for (let k = 0; k < n; k++) {
    const a = k * 2.4, d = 0.05 + 0.13 * Math.sqrt(k), h = 0.26 + 0.2 * h01(k, 3, 5), x = Math.cos(a) * d, z = Math.sin(a) * d, tx = x * 1.9, tz = z * 1.9;
    const stem = new THREE.BufferGeometry(), w = 0.006;
    stem.setAttribute("position", new THREE.Float32BufferAttribute([x - w, 0, z, x + w, 0, z, tx, h, tz], 3)), stem.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0.4, 0, 1, 0.4, 0, 1, 0.4], 3));
    parts.push(paintGeo(stem, "#3d6a28"));
    const bloom = new THREE.ConeGeometry(0.045 + 0.02 * h01(k, 9, 2), 0.022, 7, 1, true).rotateX(Math.PI).toNonIndexed(); // (an open cup)
    bloom.rotateX(tz * 1.4).rotateZ(-tx * 1.4).translate(tx, h, tz), bloom.deleteAttribute("uv");
    parts.push(paintGeo(bloom, "#ffffff"));
    parts.push((() => { const e = new THREE.OctahedronGeometry(0.014).translate(tx, h + 0.006, tz); e.deleteAttribute("uv"); return paintGeo(e.index ? e.toNonIndexed() : e, "#f2c230"); })());
  }
  return mergeGeometries(parts);
}
const BLOOMS = ["#f6f3ea", "#f3c14a", "#8c6fd6", "#e8573f", "#5f8fe0", "#f6f3ea"];

export const createWild = (o) => atOnce(wildSteps(o));
/** …in short steps (engine/breath.js). */
export function* wildSteps({ group, map, stream, plan, tier = 3, phone = false, light = null }) {
  yield* leafSteps();
  const wind = createWind({ x0: 0, z0: 0, x1: map.size[0], z1: map.size[1] });
  const still = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  still.needsUpdate = true;
  const shared = { ...wind.uniforms, uPush: { value: still }, uPushWin: { value: new THREE.Vector4(0, 0, 1 / 64, 0) }, uTipGlow: { value: 0.02 }, uGlow: { value: 0.3 }, uPetal: { value: 0.15 } };
  const trees = createTrees({ root: group, flora: { shared }, colliders: { circle() {} } });
  if (light) trees.sun(light.dir, c4.set(light.mood.sun[2]).multiplyScalar(light.mood.sun[3] * (light.mood.stars ? 0.05 : 0.16)), light.mood.stars ? 0.3 : 0);
  const TM = { 0: trees.materials(0), 1: trees.materials(0.6) }, geos = {}, geoOf = (sp) => (geos[sp] ??= speciesGeometry(sp));
  /** Grass, by the ground's plan (streets.js): 0 on what's laid, 1 well clear of it. */
  const clear = (x, z) => { const P = plan, i = Math.round((x / map.size[0]) * P.n), j = Math.round((z / map.size[1]) * P.n); if (i < 0 || j < 0 || i >= P.n || j >= P.n) return -9; const k = (j * P.n + i) * 4; return Math.min((P.data[k + 1] / 255 - 0.5) * -32, (P.data[k] / 255 - 0.5) * 16); };

  yield;

  /* ---------- the trees ---------- */
  const pools = new Map(), DEPTH = { 0: TM[0].depth, 1: TM[1].depth };
  const treePool = (sp, snow) => {
    const key = `${sp}:${snow}`;
    if (!pools.has(key)) pools.set(key, createPool(group, `royale-tree-${key}`, geoOf(sp)[phone ? 0 : 1], TM[snow].mat, { extra: { aTint: 3, aShake: 4, aVar: 4 }, cast: !phone, depth: DEPTH[snow] }));
    return pools.get(key);
  };
  function dress(sp, t, i, m, tint, shake, vary, low = 1) {
    const S = SPECIES[sp];
    m4.compose(p4.set(t.x, t.y - 0.15, t.z), q4.setFromAxisAngle(UP, t.ry), s4.set(t.s, t.s * (0.92 + h01(t.x, t.z, 4) * 0.2) * low, t.s)).toArray(m, i * 16);
    c4.set(S.tints[Math.floor(h01(t.x, t.z, 1) * S.tints.length)]).multiplyScalar(0.86 + h01(t.x, t.z, 2) * 0.2).toArray(tint, i * 3);
    const la = h01(t.x, t.z, 3) * Math.PI * 2, lm = S.bush ? 0 : h01(t.x, t.z, 5) * 0.14;
    vary.set([Math.cos(la) * lm, Math.sin(la) * lm, 0, h01(t.x, t.z, 6)], i * 4), (shake[i * 4 + 3] = -99);
  }
  const blocks = (n) => ({ m: new Float32Array(n * 16), tint: new Float32Array(n * 3), shake: new Float32Array(n * 4), vary: new Float32Array(n * 4) });
  function stand(piece, sp, snow, list, low) {
    const B = blocks(list.length), pool = treePool(sp, snow);
    list.forEach((t, i) => dress(sp, t, i, B.m, B.tint, B.shake, B.vary, low));
    pool.add(piece.key, { m: B.m, x: { aTint: B.tint, aShake: B.shake, aVar: B.vary } });
    return pool;
  }

  // the light ones, everywhere: gathered a few chunks a frame, drawn in squares (behind you: not drawn)
  const BLOCK = 512, far = new Map(); // "bi,bj" → { by: sp:snow → [tree…] }
  const farAt = new Map(); // a chunk's "i,j" → [mesh, slot, matrix][]
  let next = 0, farReady = phone || tier < 2; // (a phone, or Low: only what's near)
  const across = Math.ceil(map.size[0] / CELL), HIDE = new Float32Array(16);
  function gather(ms) {
    const t0 = performance.now(), end = across * across;
    while (next < end && performance.now() - t0 < ms) {
      const i = next % across, j = Math.floor(next / across);
      next++;
      for (const t of map.scatter(i * CELL, j * CELL, CELL)) {
        if (t.kind === "rock") continue;
        const k = `${Math.floor(t.x / BLOCK)},${Math.floor(t.z / BLOCK)}:${speciesOf(t)}:${t.y > 120 ? 1 : 0}`;
        (far.get(k) ?? far.set(k, []).get(k)).push([t, `${i},${j}`]);
      }
    }
    if (next < end) return;
    farReady = true;
    for (const [k, list] of far) {
      const [, sp, snow] = k.split(":"), B = blocks(list.length), g = new THREE.BufferGeometry(), src = geoOf(sp)[0];
      (g.index = src.index), Object.entries(src.attributes).forEach(([n, a]) => g.setAttribute(n, a));
      list.forEach(([t], i) => dress(sp, t, i, B.m, B.tint, B.shake, B.vary));
      for (const [n, a, s] of [["aTint", B.tint, 3], ["aShake", B.shake, 4], ["aVar", B.vary, 4]]) g.setAttribute(n, new THREE.InstancedBufferAttribute(a, s));
      const mesh = new THREE.InstancedMesh(g, TM[snow].mat, list.length);
      (mesh.instanceMatrix = new THREE.InstancedBufferAttribute(B.m, 16)), (mesh.name = `royale-forest-${sp}`), (mesh.matrixAutoUpdate = false), (mesh.receiveShadow = true);
      mesh.computeBoundingSphere();
      list.forEach(([, at], i) => (farAt.get(at) ?? farAt.set(at, []).get(at)).push([mesh, i, B.m.slice(i * 16, i * 16 + 16)]));
      group.add(mesh);
    }
    far.clear();
    for (const [key, H] of held) if (H.close) veil(key, true);
  }
  /** The light trees of a chunk put away (its whole ones stand there), or back. */
  function veil(at, on) {
    for (const [mesh, i, m] of farAt.get(at) ?? []) mesh.instanceMatrix.array.set(on ? HIDE : m, i * 16), (mesh.instanceMatrix.needsUpdate = true);
  }

  /* ---------- the rocks ---------- */
  const LOOK = { low: rockLook("valley"), high: rockLook("heights"), shore: rockLook("commons") }, rockPools = new Map();
  const rockPool = (look, f, fine) => {
    const key = `${look}:${f}:${fine}`;
    if (!rockPools.has(key)) {
      const M = natureMaterial("rock", LOOK[look]);
      rockPools.set(key, createPool(group, `royale-rock-${key}`, formOf(rockSet(fine ? (phone ? 3 : 5) : 2).geometry, f), M.mat, { color: true, cast: fine && !phone, depth: M.depth }));
    }
    return rockPools.get(key);
  };
  function strew(piece, list, out) {
    const by = new Map();
    for (const o of list) {
      const look = o.y > 100 ? "high" : o.y < 8 ? "shore" : "low", f = o.f ?? formAt(o.x, o.z, LOOK[look].forms.map((w, i) => (ROCK_FORMS[i] === "pebbles" ? 0 : w))), k = `${look}:${f}:${o.small ? "" : 1}`;
      (by.get(k) ?? by.set(k, []).get(k)).push(o);
    }
    for (const [k, l] of by) {
      const [look, f, fine] = k.split(":"), m = new Float32Array(l.length * 16), c = new Float32Array(l.length * 3), pool = rockPool(look, Number(f), Boolean(fine));
      l.forEach((o, i) => {
        m4.compose(p4.set(o.x, o.y - 0.12 * o.s, o.z), q4.setFromAxisAngle(UP, o.ry), s4.set(o.s, o.s * (0.85 + 0.35 * h01(o.x, o.z, 12)), o.s)).toArray(m, i * 16);
        c.set([(Number(f) + 0.5) / 8, 0.125, h01(o.x, o.z, 61)], i * 3);
      });
      pool.add(piece.key, { m, c }), out.push(pool);
    }
  }

  yield;
  /* ---------- a piece of ground: what stands and lies on it ---------- */
  const flowerPool = createPool(group, "royale-flowers", flowers(phone ? 5 : 9), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, name: "royale-flowers" }), { color: true });
  const held = new Map(); // a chunk's "i,j" → { piece, close, pools }
  let treeCount = 0;
  function put(H) {
    const { piece } = H, bySp = new Map(), stones = [], low = [], bloom = [];
    for (const t of piece.facts?.props ?? []) {
      if (t.kind === "rock") {
        stones.push(t);
        for (let k = 0; k < 4; k++) { const a = h01(t.x, t.z, 30 + k) * 6.283, d = t.s * (1.1 + 1.5 * h01(t.x, t.z, 40 + k)), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; stones.push({ x, z, y: map.heightAt(x, z), s: 0.12 + 0.3 * h01(x, z, 50) ** 2, ry: a, small: true, f: k ? 0 : 3 }); }
        continue;
      }
      const k = `${speciesOf(t)}:${t.y > 120 ? 1 : 0}`;
      (bySp.get(k) ?? bySp.set(k, []).get(k)).push(t);
      if (phone || t.y > 95) continue;
      for (let i = 0; i < 2; i++) { // (the undergrowth: never tall enough to hide in)
        const r = h01(t.x, t.z, 70 + i);
        if (r > 0.42) continue;
        const a = r * 40, d = 1.2 + 3.4 * h01(t.x, t.z, 80 + i), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
        if (clear(x, z) > 1.5) low.push({ x, z, y: map.heightAt(x, z) + 0.12, s: 0.34 + 0.3 * h01(x, z, 7), ry: a });
      }
    }
    const pools = [];
    for (const [k, list] of bySp) { const [sp, snow] = k.split(":"); pools.push(stand(piece, sp, Number(snow), list, 1)), (treeCount += list.length); }
    if (low.length) pools.push(stand(piece, "shrub", 0, low, 0.8));
    // wildflowers in drifts through the open meadow, a stone here and there
    const n = phone ? 10 : tier >= 3 ? 90 : 40;
    for (let i = 0; i < n; i++) {
      const x = piece.x0 + h01(piece.x0, piece.z0 + i, 91) * CELL, z = piece.z0 + h01(piece.x0 + i, piece.z0, 92) * CELL, y = map.heightAt(x, z);
      if (y < 4 || y > 90 || clear(x, z) < 1.2) continue;
      if (i % 9 === 0) stones.push({ x, z, y, s: 0.1 + 0.3 * h01(x, z, 50) ** 3, ry: i, small: true, f: 0 });
      else if (swell(x * 5, z * 5, 3) > 0.56) for (let k = 0; k < 3; k++) { const px = x + (h01(x, z, 100 + k) - 0.5) * 3.4, pz = z + (h01(x, z, 110 + k) - 0.5) * 3.4; bloom.push([px, map.heightAt(px, pz), pz, BLOOMS[Math.floor(swell(x * 2, z * 2, 5) * 11 + (k === 2 ? 1 : 0)) % BLOOMS.length], 0.8 + 0.7 * h01(px, pz, 3)]); }
    }
    for (const f of map.features) { // the planted bed round a square's stone (island3d.js): in rings, a color a ring
      if (f.kind === "pavilion" || f.x < piece.x0 || f.x >= piece.x0 + CELL || f.z < piece.z0 || f.z >= piece.z0 + CELL) continue;
      const big = f.kind !== "lantern", y = map.heightAt(f.x, f.z) + 0.15, first = Math.floor(h01(f.x, f.z, 9) * 5);
      (big ? [2.05, 2.42, 2.8] : [1.2, 1.58]).forEach((r, ring) => { const n = Math.round((r * 6.283) / 0.36); for (let i = 0; i < n; i++) { const a = ((i + ring * 0.5) / n) * 6.283 + h01(i, ring, 4) * 0.05, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r; bloom.push([x, y, z, BLOOMS[(first + ring) % 5], 0.9 + 0.35 * h01(x, z, 3)]); } });
    }
    if (stones.length) strew(piece, stones, pools);
    if (bloom.length) {
      const m = new Float32Array(bloom.length * 16), c = new Float32Array(bloom.length * 3);
      bloom.forEach(([x, y, z, color, s], i) => { m4.compose(p4.set(x, y - 0.02, z), q4.setFromAxisAngle(UP, x * 7), s4.setScalar(s)).toArray(m, i * 16), c4.set(color).toArray(c, i * 3); });
      flowerPool.add(piece.key, { m, c }), pools.push(flowerPool);
    }
    H.pools = pools;
  }
  function take(H) { for (const p of H.pools) p.remove(H.piece.key); treeCount -= (H.piece.facts?.props ?? []).filter((t) => t.kind !== "rock").length; H.pools = []; }
  const keyOf = (p) => `${Math.round(p.x0 / CELL)},${Math.round(p.z0 / CELL)}`;
  const off = stream.on(({ type, state, piece }) => {
    if (type !== "near") return;
    const at = keyOf(piece), H = held.get(at);
    if (state === "ready") { if (!H) held.set(at, { piece, close: false, pools: [] }); }
    else if (H) { if (H.close) take(H), veil(at, false); held.delete(at); }
  });
  for (const p of stream.built()) if (p.facts) held.set(keyOf(p), { piece: p, close: false, pools: [] });
  let look = 0;
  function sort(x, z) {
    let work = 1; // (one chunk a frame gets its whole trees: no hitch)
    for (const [at, H] of held) {
      const dx = Math.max(H.piece.x0 - x, 0, x - H.piece.x0 - CELL), dz = Math.max(H.piece.z0 - z, 0, z - H.piece.z0 - CELL), d = Math.hypot(dx, dz), want = !farReady || phone || tier < 2 || d < (H.close ? CLOSE - 40 : CLOSE - 70);
      if (want === H.close) continue;
      if (want && work-- <= 0) return false;
      H.close = want;
      if (want) put(H), veil(at, true); else take(H), veil(at, false);
    }
    return true;
  }

  yield;
  /* ---------- the lawn: a window on the field round you, worked out a strip at a time ---------- */
  const N = 128, M = 2, fields = [0, 1].map(() => { const t = new THREE.DataTexture(new Float32Array(N * N * 2), N, N, THREE.RGFormat, THREE.FloatType); return (t.needsUpdate = true), { map: t, box: new THREE.Vector4(-1e5, -1e5, 1 / M, N) }; });
  const lawn = tier >= 2 && !phone ? createSward(group, { field: fields[0], look: GREENS, shared, tier, height: 1.05, fair: true }) : null;
  let front = 0, row = -1, wx = 1e9, wz = 1e9, nx = 0, nz = 0;
  function mow(x, z) {
    if (row < 0) {
      if (Math.hypot(x - wx, z - wz) < 26) return;
      (nx = Math.round(x / M) * M), (nz = Math.round(z / M) * M), (row = 0);
    }
    const F = fields[1 - front], a = F.map.image.data, x0 = nx - (N * M) / 2, z0 = nz - (N * M) / 2, end = Math.min(N, row + (wx > 1e8 ? N : 14)); // (all at once the first time)
    // (most of it lay in the window before, on the same two-meter grid: known already, and copied)
    const was = fields[front].map.image.data, di = (nx - wx) / M, dj = (nz - wz) / M;
    for (; row < end; row++) for (let i = 0; i < N; i++) {
      const px = x0 + i * M, pz = z0 + row * M, k = (row * N + i) * 2, rim = !i || !row || i === N - 1 || row === N - 1, oi = i + di, oj = row + dj;
      if (oi > 0 && oj > 0 && oi < N - 1 && oj < N - 1) { const o = (oj * N + oi) * 2; (a[k] = was[o]), (a[k + 1] = rim ? 0 : was[o + 1]); continue; }
      const h = map.heightAt(px, pz), c = clear(px, pz);
      a[k] = h;
      if (c < 0.3 || rim || h < map.SEA_Y + 3.2 || h > 118) { a[k + 1] = 0; continue; }
      const steep = Math.max(Math.abs(map.heightAt(px + 1.5, pz) - h), Math.abs(map.heightAt(px, pz + 1.5) - h)) / 1.5;
      a[k + 1] = smooth(0.3, 3.2, c) * (1 - smooth(0.42, 0.75, steep)) * smooth(map.SEA_Y + 3.2, map.SEA_Y + 6, h) * (1 - smooth(96, 118, h));
    }
    if (row < N) return;
    row = -1, (wx = nx), (wz = nz), (front = 1 - front);
    F.box.set(x0, z0, 1 / M, N), (F.map.needsUpdate = true);
    for (const m of lawn.meshes) (m.userData.uField.value = F.map), (m.userData.uBox.value = F.box);
  }
  return {
    shared,
    update(dt, t, x, z, camera) {
      wind.update(Date.now(), t), trees.update(t);
      if (!farReady) gather(1.6);
      if ((look -= dt) <= 0 && sort(x, z)) look = 0.4;
      if (lawn) mow(camera.position.x, camera.position.z), lawn.update(camera);
    },
    /** All of it at once (a picture, a test). */
    settle(x, z) { while (!farReady) gather(50); while (!sort(x, z)); if (lawn) for (let k = 0; k < 2; k++) { mow(x, z); while (row >= 0) mow(x, z); } }, // (twice: one may be under way for somewhere else)
    stats: () => ({ trees: treeCount, rocks: [...rockPools.values()].reduce((s, p) => s + p.count, 0), flowers: flowerPool.count, forest: farReady }),
    dispose() { off?.(); for (const m of lawn?.meshes ?? []) m.geometry.dispose(), m.material.dispose(); for (const f of fields) f.map.dispose(); },
  };
}
