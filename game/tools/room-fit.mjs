// The walk-in rooms' fit (rooms-in.js): each landmark with a doorway gets the biggest room that sits wholly inside its
// shell, so no wall of the room shows through the building's outside (the owner, 2026-12-06: "the insides of the
// buildings fit perfectly inside without the walls extruding outside covering the designs outside").
//
// The building's solid (every part but its door leaves and moving parts) is voxelised; a room box's walls and ceiling
// are sampled, and from each sample rays go outward (straight out and to either side, and up): one that gets clear of
// the building without meeting it means that bit of the room shows from outside. The box starts as rooms-in.js always
// made it (the body's bounds in its walking band, back to the door's plane) and each side that shows steps in until
// none does, with `MARGIN` to spare.
//
//   node game/tools/room-fit.mjs [--check] [--only id,id]
//     writes public/models/meta/rooms.json (fitAll), each place at its scale in the Crystal Palace world, printing how
//     much of each room stood outside its building as rooms-in.js built it before and as fitted; --check fails if the
//     file isn't what it would write (universe.test.mjs runs it), --only looks at a few and writes nothing.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS = path.join(GAME, "public/models/meta");
export const ROOM_FIT = { cell: 0.2, margin: 0.3, wall: 0.45, band: [0.85, 6], hMax: 6.5, minH: 3.2, minW: 4, minD: 4, wallCells: 3, body: [0.6, 1.6] }; // (wallCells: a wall's own cells, this many in from the outside, are never the room's; body: m over the floor where any solid stops a room)

/** A GLB's triangles (model space), but its door leaves and moving parts (DoorL/DoorR, Fx*; all: with them, as
 *  world.js's bandBox reads the model). */
export function solidOf(file, { all = false } = {}) {
  const glb = readFileSync(path.join(MODELS, file));
  const jl = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + jl).toString());
  const bin = glb.subarray(20 + jl + 8);
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const n = { VEC3: 3, SCALAR: 1 }[a.type], stride = v.byteStride ?? 0;
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
    if (!stride || stride === n * T.BYTES_PER_ELEMENT) return new T(bin.buffer, bin.byteOffset + off, a.count * n);
    const out = new T(a.count * n), dv = new DataView(bin.buffer, bin.byteOffset + off);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv.getFloat32(k * stride + c * 4, true);
    return out;
  };
  const tris = [];
  const walk = (ni, parent, skip) => {
    const nd = j.nodes[ni], m = new THREE.Matrix4();
    if (nd.matrix) m.fromArray(nd.matrix);
    else m.compose(new THREE.Vector3(...(nd.translation ?? [0, 0, 0])), new THREE.Quaternion(...(nd.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(nd.scale ?? [1, 1, 1])));
    m.premultiply(parent);
    const off = !all && (skip || /Door[LR]|_Fx/i.test(nd.name ?? ""));
    if (nd.mesh != null && !off)
      for (const p of j.meshes[nd.mesh].primitives) {
        const pos = acc(p.attributes.POSITION), idx = p.indices != null ? acc(p.indices) : null, v = new THREE.Vector3();
        const pts = [];
        for (let k = 0; k < pos.length / 3; k++) pts.push(v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).applyMatrix4(m).toArray());
        const n = idx ? idx.length : pts.length;
        for (let k = 0; k < n; k += 3) tris.push(Object.assign([pts[idx ? idx[k] : k], pts[idx ? idx[k + 1] : k + 1], pts[idx ? idx[k + 2] : k + 2]], { m: p.material ?? -1 }));
      }
    for (const c of nd.children ?? []) walk(c, m, off);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, new THREE.Matrix4(), false);
  const node = (name) => j.nodes.find((n) => n.name === name)?.translation ?? null;
  return { tris, door: node("Door"), materials: (j.materials ?? []).map((m) => ({ name: m.name ?? "", map: Boolean(m.pbrMetallicRoughness?.baseColorTexture) })) };
}

/** The solid as a voxel grid (every cell a triangle passes through), and a ray march through it. */
export function voxels(tris, cell = ROOM_FIT.cell) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const p of t) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], p[c])), (hi[c] = Math.max(hi[c], p[c]));
  for (let c = 0; c < 3; c++) (lo[c] -= cell * 2), (hi[c] += cell * 2);
  const N = [0, 1, 2].map((c) => Math.ceil((hi[c] - lo[c]) / cell));
  const grid = new Uint8Array(N[0] * N[1] * N[2]);
  const idx = (i, k, l) => (l * N[1] + k) * N[0] + i;
  const mark = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / cell), k = Math.floor((y - lo[1]) / cell), l = Math.floor((z - lo[2]) / cell);
    if (i >= 0 && k >= 0 && l >= 0 && i < N[0] && k < N[1] && l < N[2]) grid[idx(i, k, l)] = 1;
  };
  for (const [a, b, c] of tris) {
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = Math.max(1, Math.ceil(Math.max(ab, ac) / (cell * 0.5)));
    for (let u = 0; u <= n; u++)
      for (let v = 0; u + v <= n; v++) {
        const s = u / n, t = v / n;
        mark(a[0] + (b[0] - a[0]) * s + (c[0] - a[0]) * t, a[1] + (b[1] - a[1]) * s + (c[1] - a[1]) * t, a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * t);
      }
  }
  const solid = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / cell), k = Math.floor((y - lo[1]) / cell), l = Math.floor((z - lo[2]) / cell);
    return i >= 0 && k >= 0 && l >= 0 && i < N[0] && k < N[1] && l < N[2] && grid[idx(i, k, l)] === 1;
  };
  /** Whether a ray from p along d meets the solid before it's out of the building's bounds. */
  const blocked = (p, d) => {
    for (let s = cell * 0.5; s < 80; s += cell * 0.5) {
      const x = p[0] + d[0] * s, y = p[1] + d[1] * s, z = p[2] + d[2] * s;
      if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) return false;
      if (solid(x, y, z)) return true;
    }
    return false;
  };
  const solidAt = (i, k, l) => i >= 0 && k >= 0 && l >= 0 && i < N[0] && k < N[1] && l < N[2] && grid[idx(i, k, l)] === 1;
  return { blocked, lo, hi, N, cell, solidAt };
}

/**
 * What's inside the building at height y (model metres): a slice of the solid, its cracks closed (one cell grown),
 * the doorway's plane shut, flood-filled from outside; the cells the flood can't reach are in. Null when the slice
 * leaks (a band of windows or an open hall: the flood gets in).
 */
export function inside(V, y, doorZ) {
  const { lo, N, cell, solidAt } = V, k = Math.floor((y - lo[1]) / cell);
  const W = N[0], D = N[2], s = new Uint8Array(W * D);
  for (let l = 0; l < D; l++) for (let i = 0; i < W; i++) if (solidAt(i, k, l) || solidAt(i, k + 1, l) || solidAt(i, k - 1, l)) s[l * W + i] = 1;
  const grown = s.slice();
  for (let l = 1; l < D - 1; l++) for (let i = 1; i < W - 1; i++) if (!s[l * W + i] && (s[l * W + i - 1] || s[l * W + i + 1] || s[(l - 1) * W + i] || s[(l + 1) * W + i])) grown[l * W + i] = 1;
  const lf = Math.floor((doorZ - lo[2]) / cell);
  for (let i = 0; i < W; i++) for (const l of [lf - 1, lf]) if (l >= 0 && l < D) grown[l * W + i] = 1; // (the doorway's plane, shut)
  const out = new Uint8Array(W * D), q = [];
  for (let i = 0; i < W; i++) for (const l of [0, D - 1]) if (!grown[l * W + i]) (out[l * W + i] = 1), q.push(l * W + i);
  for (let l = 0; l < D; l++) for (const i of [0, W - 1]) if (!grown[l * W + i] && !out[l * W + i]) (out[l * W + i] = 1), q.push(l * W + i);
  while (q.length) {
    const c = q.pop(), i = c % W, l = (c / W) | 0;
    for (const [di, dl] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nl = l + dl;
      if (ni < 0 || nl < 0 || ni >= W || nl >= D) continue;
      const n = nl * W + ni;
      if (!grown[n] && !out[n]) (out[n] = 1), q.push(n);
    }
  }
  // in: what the flood never reached, solid or not (the stalls and counters standing in a hall are in it), but the
  // walls' own cells: solid within WALL_CELLS of the outside (sealed corners and all: a room never stands in its wall);
  // a slice whose hollow the flood got into (no empty cell left unreached) leaks
  const near = new Uint8Array(W * D);
  let ring = [];
  for (let c = 0; c < W * D; c++) if (out[c]) ring.push(c);
  for (let dpt = 1; dpt <= ROOM_FIT.wallCells; dpt++) {
    const next = [];
    for (const c of ring) {
      const i = c % W, l = (c / W) | 0;
      for (const [di, dl] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nl = l + dl;
        if (ni < 0 || nl < 0 || ni >= W || nl >= D) continue;
        const n = nl * W + ni;
        if (!out[n] && !near[n]) (near[n] = dpt), next.push(n);
      }
    }
    ring = next;
  }
  const inn = new Uint8Array(W * D);
  let hollow = 0;
  for (let c = 0; c < W * D; c++) {
    if (out[c]) continue;
    hollow += s[c] ? 0 : 1;
    if (!(grown[c] && near[c])) inn[c] = 1;
  }
  return hollow * cell * cell > 6 ? inn : null;
}

/**
 * The room that fits: the biggest box inside the building, across the door's line, at every closed height from the
 * floor up to MIN_H (each a slice: a leaky one, a band of windows, doesn't count), MARGIN in from every wall; its
 * ceiling as high as the building stays round it (and under the roof), at most hMax; and, where it stops short of the
 * doorway, a vestibule through to it as wide as the doorway. Model metres: { x0, x1, z0, z1, y0, y1, vest }, or null.
 */
export function fitRoom(V, door, entry, k, { walls = true } = {}) {
  const { lo, N, cell, solidAt } = V, W = N[0];
  const floor = door[1], top = floor + Math.min((entry.height ?? 12) * k - 0.6, ROOM_FIT.hMax) / k; // (its floor level with the doorway's sill)
  const zd = door[2] - 0.25, m = Math.ceil(ROOM_FIT.margin / k / cell), minH = floor + ROOM_FIT.minH / k;
  const slices = [];
  for (let y = floor + 0.4; y <= top; y += 0.4) slices.push([y, inside(V, y, zd)]);
  let inn = null;
  for (const [y, s] of slices) {
    if (y > minH || !s) continue;
    if (!inn) inn = s.slice();
    else for (let c = 0; c < inn.length; c++) inn[c] &= s[c];
  }
  if (!inn) return null;
  // never through a wall: a cell with the building's solid at body height (knee to chest, BODY) is no room's, so a room
  // stops at a wall standing inside the building (between a hall and its tower, two halls, a dam and its reservoir)
  // instead of running through it, unless that wall has an opening there
  const b0 = Math.floor((floor + ROOM_FIT.body[0] / k - lo[1]) / cell), b1 = Math.floor((floor + ROOM_FIT.body[1] / k - lo[1]) / cell);
  if (walls) for (let l = 0; l < N[2]; l++)
    for (let i = 0; i < W; i++)
      for (let kk = b0; kk <= b1; kk++) if (solidAt(i, kk, l)) { inn[l * W + i] = 0; break; }
  const er = new Uint8Array(inn.length);
  for (let l = m; l < N[2] - m; l++)
    for (let i = m; i < W - m; i++) {
      let ok = 1;
      for (let dl = -m; dl <= m && ok; dl++) for (let di = -m; di <= m; di++) if (!inn[(l + dl) * W + i + di]) { ok = 0; break; }
      er[l * W + i] = ok;
    }
  // the biggest rectangle across the door's column (rows l0..l1 all with it in)
  const di = Math.floor((door[0] - lo[0]) / cell), run = [];
  for (let l = 0; l < N[2]; l++) {
    if (!er[l * W + di]) { run.push(null); continue; }
    let a = di, b = di;
    while (a > 0 && er[l * W + a - 1]) a--;
    while (b < W - 1 && er[l * W + b + 1]) b++;
    run.push([a, b]);
  }
  let best = null;
  for (let l1 = N[2] - 1; l1 >= 0; l1--) {
    if (!run[l1]) continue;
    let a = run[l1][0], b = run[l1][1];
    for (let l0 = l1; l0 >= 0 && run[l0]; l0--) {
      (a = Math.max(a, run[l0][0])), (b = Math.min(b, run[l0][1]));
      const w = (b - a + 1) * cell, d = (l1 - l0 + 1) * cell;
      if (w * k < ROOM_FIT.minW || d * k < ROOM_FIT.minD) continue;
      const area = w * d - (zd - (lo[2] + (l1 + 1) * cell)) * 0.6; // (a little against a long way in from the door)
      if (!best || area > best.area) best = { area, i0: a, i1: b, l0, l1 };
    }
  }
  if (!best) return null;
  const x0 = lo[0] + best.i0 * cell, x1 = lo[0] + (best.i1 + 1) * cell, z0 = lo[2] + best.l0 * cell, z1 = Math.min(zd - ROOM_FIT.wall / k, lo[2] + (best.l1 + 1) * cell);
  // its ceiling: up as long as every closed slice still holds it, under the roof over it
  let y1 = minH;
  for (const [y, s] of slices) {
    if (y <= minH) continue;
    if (s) {
      let bad = 0, n = 0;
      for (let l = best.l0; l <= best.l1; l++) for (let i = best.i0; i <= best.i1; i++) (n++, (bad += s[l * W + i] ? 0 : 1));
      if (bad / n > 0.02) break;
    }
    y1 = y;
  }
  // (read well inside it: its edges stand by the walls, whose own cells aren't the roof)
  const hs = [], lA = Math.min(best.l0 + m + 1, (best.l0 + best.l1) >> 1), lB = Math.max(best.l1 - m - 1, (best.l0 + best.l1) >> 1);
  const iA = Math.min(best.i0 + m + 1, (best.i0 + best.i1) >> 1), iB = Math.max(best.i1 - m - 1, (best.i0 + best.i1) >> 1);
  for (let l = lA; l <= lB; l += 2)
    for (let i = iA; i <= iB; i += 2) {
      let kk = Math.floor((floor + 1.2 - lo[1]) / cell);
      while (kk < N[1] && !solidAt(i, kk, l)) kk++;
      hs.push(lo[1] + kk * cell);
    }
  hs.sort((p, q) => p - q);
  y1 = Math.min(y1, top, hs[Math.floor(hs.length * 0.1)] - ROOM_FIT.margin / k);
  const dw = (entry.doorway?.[0] ?? 3) / 2 + 0.3, vest = zd - z1 > ROOM_FIT.wall / k + 0.05 ? { x0: door[0] - dw, x1: door[0] + dw, z0: z1, z1: zd } : null;
  return { x0, x1, z0, z1, y0: floor, y1: Math.max(floor + ROOM_FIT.minH / k, y1), vest };
}

/** How much of a box (model metres) is out of the building: the share of its floor's cells not inside at its floor's
 *  height and halfway up (0: none). */
export function outside(V, b, door) {
  let n = 0, bad = 0;
  for (const y of [b.y0 + 0.5, (b.y0 + b.y1) / 2]) {
    const s = inside(V, y, door[2] - 0.25);
    if (!s) continue;
    const { lo, N, cell } = V;
    for (let z = b.z0 + 0.1; z < b.z1 - 0.3; z += cell)
      for (let x = b.x0 + 0.1; x < b.x1 - 0.1; x += cell) {
        n++;
        if (!s[Math.floor((z - lo[2]) / cell) * N[0] + Math.floor((x - lo[0]) / cell)]) bad++;
      }
  }
  return n ? bad / n : 0;
}

/** The room box rooms-in.js builds for a landmark at scale k (model metres), from its bounds as world.js reads them. */
export function roomAsBuilt(tris, door, entry, k) {
  const [y0, y1] = ROOM_FIT.band, b = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const t of tris) for (const p of t) if (p[1] >= y0 && p[1] <= y1) (b.x0 = Math.min(b.x0, p[0])), (b.x1 = Math.max(b.x1, p[0])), (b.z0 = Math.min(b.z0, p[2])), (b.z1 = Math.max(b.z1, p[2]));
  const W = ROOM_FIT.wall / k, floor = Math.min(0.6, door[1] * k) / k, H = (entry.height ?? 12) * k;
  return { x0: b.x0 + W, x1: b.x1 - W, z0: b.z0 + W, z1: door[2] - 0.25 - W, y0: floor, y1: floor + Math.min(H - 0.6, ROOM_FIT.hMax) / k };
}

/** Each place's scale in the Crystal Palace world, as world.js sizes its landmark (fit, grow; layout-spiral.js). */
export async function scales() {
  const { buildSpiral } = await import("../public/js/meta/layout-spiral.js");
  const { locationsOf } = await import("./universe-twins.mjs");
  const L = buildSpiral(JSON.parse(readFileSync(path.join(GAME, "public/meta/universe3d.json"), "utf8")), locationsOf().LOCATIONS);
  return L.places;
}
/** A landmark's scale at a place (world.js swapIn): its grow, or what fits it in its fit, the smaller. */
export const scaleAt = (p, entry) => Math.min(p.grow ?? 1, (p.fit * 2 + 2.4) / Math.max(...(entry.footprint ?? [18, 18]), 1));

/** Every place's room in the Crystal Palace world: { id: { box: [x0, x1, z0, z1], h, vest: [x0, x1, z0, z1] | null } }
 *  (the model's own metres; h from the sill), or { id: null } where none fits (an open-air place: a plaza, a stadium). */
export async function fitAll({ only = null, log = null } = {}) {
  const man = JSON.parse(readFileSync(path.join(MODELS, "manifest.json"), "utf8"));
  const places = await scales(), out = {};
  for (const [id, p] of places) {
    const e = man.landmarks[id];
    if (!e?.doorway || (only && !only.includes(id))) continue;
    const k = scaleAt(p, e), { tris, door } = solidOf(e.file), V = voxels(tris), d = door ?? [0, 0.46, e.door?.[1] ?? 4];
    const f = fitRoom(V, d, e, k) ?? fitRoom(V, d, e, k, { walls: false }); // (a small tower's room, if the walls leave none)
    const r2 = (v) => Math.round(v * 100) / 100 + 0; // (+ 0: never a -0, which JSON writes as 0)
    out[id] = f ? { box: [f.x0, f.x1, f.z0, f.z1].map(r2), h: r2(f.y1 - f.y0), vest: f.vest ? [f.vest.x0, f.vest.x1, f.vest.z0, f.vest.z1].map(r2) : null } : null;
    log?.(id, k, roomAsBuilt(tris, d, e, k), f, V, d);
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
  const dim = (b, k) => (b ? `${((b.x1 - b.x0) * k).toFixed(1)}×${((b.z1 - b.z0) * k).toFixed(1)}×${((b.y1 - b.y0) * k).toFixed(1)}` : "none");
  const out = await fitAll({
    only,
    log: (id, k, built, f, V, d) => console.log(id.padEnd(14), `×${k.toFixed(2)}`, `out ${String(Math.round(outside(V, built, d) * 100)).padStart(3)}% → ${f ? Math.round(outside(V, f, d) * 100) : "-"}%`, `room ${dim(built, k)} → ${dim(f, k)} m`, f?.vest ? `vestibule ${((f.vest.z1 - f.vest.z0) * k).toFixed(1)} m` : ""),
  });
  const json = JSON.stringify(out) + "\n", file = path.join(MODELS, "rooms.json");
  if (process.argv.includes("--check")) {
    let now = "";
    try { now = readFileSync(file, "utf8"); } catch {}
    if (now !== json) (console.error("rooms.json is out of date: run node game/tools/room-fit.mjs"), process.exit(1));
    console.log("rooms.json is current");
  } else if (!only) (writeFileSync(file, json), console.log(`wrote ${path.relative(process.cwd(), file)}`));
}
