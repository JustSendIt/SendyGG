// Bare walls: the biggest blank flat face on a landmark's outside (the owner, 2026-12-06: "Make sure these white walls
// don't show up"). A wall face is bare where nothing else of the building (a window, its frame, a trim, a quoin, a
// sign, a door leaf) lies on it or within REACH in front of it; the test (meta/test/blank-walls.test.mjs) fails a
// building with a bare patch bigger than BARE.max square metres at the size it's drawn.
//
//   node game/tools/bare-walls.mjs        every landmark's biggest bare patch, worst first
import * as THREE from "three";
import { solidOf, scaleAt, scales } from "./room-fit.mjs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// (drawn metres: a sample every STEP over each wall face, dressed by anything within REACH in front; walls only, not
// roofs or floors: |normal.y| at most WALL)
export const BARE = { step: 0.5, reach: 0.6, cell: 0.2, wall: 0.5, max: 24, minSide: 3, skip: /^(Glass|Neon)_/ }; // (skip: glass and lit faces, never a blank wall)

/**
 * A landmark's bare wall patches at scale k: [{ area, w, h, at: [x, y, z] (model metres), mat }], biggest first. A face
 * is a wall's when it's steep and faces out (a ray along its normal leaves the building); its samples are bare when no
 * face of another kind or plane is in front within REACH.
 */
export function bareWalls(file, k = 1) {
  const { tris, materials } = solidOf(file, { all: true });
  const cell = BARE.cell / k, reach = BARE.reach / k, step = BARE.step / k;
  // the faces' planes: a group is one material on one plane
  const key = (n, d, m) => `${m}|${Math.round(n.x * 40)}|${Math.round(n.y * 40)}|${Math.round(n.z * 40)}|${Math.round(d / (0.04 / k))}`;
  const groups = new Map(), gid = new Int32Array(tris.length);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  tris.forEach((t, i) => {
    A.fromArray(t[0]), B.fromArray(t[1]), C.fromArray(t[2]);
    N.subVectors(B, A).cross(C.clone().sub(A));
    const area = N.length() / 2;
    if (area < 1e-6) return void (gid[i] = -1);
    N.normalize();
    const kk = key(N, N.dot(A), t.m);
    if (!groups.has(kk)) groups.set(kk, { id: groups.size, n: N.clone(), m: t.m, tris: [], area: 0 });
    const g = groups.get(kk);
    g.tris.push(i), (g.area += area);
    gid[i] = g.id;
  });
  // a grid of cells, each the group that passes through it (or -2: more than one)
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const p of t) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], p[c])), (hi[c] = Math.max(hi[c], p[c]));
  for (let c = 0; c < 3; c++) (lo[c] -= cell * 2), (hi[c] += cell * 2);
  const NN = [0, 1, 2].map((c) => Math.ceil((hi[c] - lo[c]) / cell));
  const grid = new Int32Array(NN[0] * NN[1] * NN[2]).fill(-1);
  const at = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / cell), j = Math.floor((y - lo[1]) / cell), l = Math.floor((z - lo[2]) / cell);
    return i >= 0 && j >= 0 && l >= 0 && i < NN[0] && j < NN[1] && l < NN[2] ? (l * NN[1] + j) * NN[0] + i : -1;
  };
  tris.forEach((t, i) => {
    if (gid[i] < 0) return;
    const [a, b, c] = t, ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = Math.max(1, Math.ceil(Math.max(ab, ac) / (cell * 0.5)));
    for (let u = 0; u <= n; u++)
      for (let v = 0; u + v <= n; v++) {
        const s = u / n, w = v / n, q = at(a[0] + (b[0] - a[0]) * s + (c[0] - a[0]) * w, a[1] + (b[1] - a[1]) * s + (c[1] - a[1]) * w, a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * w);
        if (q < 0) continue;
        grid[q] = grid[q] === -1 || grid[q] === gid[i] ? gid[i] : -2;
      }
  });
  const other = (x, y, z, g) => {
    const q = at(x, y, z);
    return q >= 0 && grid[q] !== -1 && grid[q] !== g;
  };
  const out = (p, n, g) => {
    // along the normal: past REACH, out of the bounds without meeting the building again (a face on the outside)
    for (let s = reach; ; s += cell * 0.5) {
      const x = p[0] + n.x * s, y = p[1] + n.y * s, z = p[2] + n.z * s;
      if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) return true;
      const q = at(x, y, z);
      if (q >= 0 && grid[q] !== -1) return false;
    }
  };
  const patches = [];
  for (const g of groups.values()) {
    if (Math.abs(g.n.y) > BARE.wall || g.area * k * k < BARE.max || BARE.skip.test(materials[g.m]?.name ?? "")) continue;
    const u = new THREE.Vector3(0, 1, 0).cross(g.n).normalize(), v = new THREE.Vector3().crossVectors(g.n, u);
    const bare = new Map();
    for (const i of g.tris) {
      const t = tris[i].map((p) => new THREE.Vector3(...p));
      const uv = t.map((p) => [p.dot(u), p.dot(v)]);
      const [u0, u1] = [Math.min(...uv.map((q) => q[0])), Math.max(...uv.map((q) => q[0]))], [v0, v1] = [Math.min(...uv.map((q) => q[1])), Math.max(...uv.map((q) => q[1]))];
      const den = (uv[1][1] - uv[2][1]) * (uv[0][0] - uv[2][0]) + (uv[2][0] - uv[1][0]) * (uv[0][1] - uv[2][1]);
      if (Math.abs(den) < 1e-9) continue;
      for (let iu = Math.ceil(u0 / step); iu * step <= u1; iu++)
        for (let iv = Math.ceil(v0 / step); iv * step <= v1; iv++) {
          const pu = iu * step, pv = iv * step;
          const l1 = ((uv[1][1] - uv[2][1]) * (pu - uv[2][0]) + (uv[2][0] - uv[1][0]) * (pv - uv[2][1])) / den;
          const l2 = ((uv[2][1] - uv[0][1]) * (pu - uv[2][0]) + (uv[0][0] - uv[2][0]) * (pv - uv[2][1])) / den;
          if (l1 < -1e-6 || l2 < -1e-6 || l1 + l2 > 1 + 1e-6) continue;
          const kk = `${iu},${iv}`;
          if (bare.has(kk)) continue;
          const p = [0, 1, 2].map((c) => t[0].getComponent(c) * l1 + t[1].getComponent(c) * l2 + t[2].getComponent(c) * (1 - l1 - l2));
          let dressed = false;
          for (let s = 0; s <= reach && !dressed; s += cell * 0.5) dressed = other(p[0] + g.n.x * s, p[1] + g.n.y * s, p[2] + g.n.z * s, g.id);
          bare.set(kk, dressed || !out(p, g.n, g.id) ? null : p);
        }
    }
    // the bare samples' patches (4-connected), each as big as its samples' squares
    const seen = new Set();
    for (const [kk, p] of bare) {
      if (!p || seen.has(kk)) continue;
      const q = [kk], pts = [];
      seen.add(kk);
      let iu0 = Infinity, iu1 = -Infinity, iv0 = Infinity, iv1 = -Infinity;
      while (q.length) {
        const c = q.pop(), [iu, iv] = c.split(",").map(Number);
        pts.push(bare.get(c));
        (iu0 = Math.min(iu0, iu)), (iu1 = Math.max(iu1, iu)), (iv0 = Math.min(iv0, iv)), (iv1 = Math.max(iv1, iv));
        for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nk = `${iu + du},${iv + dv}`;
          if (bare.get(nk) && !seen.has(nk)) seen.add(nk), q.push(nk);
        }
      }
      const mid = pts[Math.floor(pts.length / 2)];
      patches.push({ area: pts.length * BARE.step ** 2, w: (iu1 - iu0 + 1) * BARE.step, h: (iv1 - iv0 + 1) * BARE.step, at: mid.map((x) => +x.toFixed(2)), mat: materials[g.m]?.name ?? String(g.m) });
    }
  }
  return patches.sort((a, b) => b.area - a.area);
}

/** A patch that reads as a blank wall: big, and wide and tall enough to be one. */
export const blank = (p) => p.area > BARE.max && Math.min(p.w, p.h) >= BARE.minSide;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const MAN = JSON.parse(readFileSync(path.join(GAME, "public/models/meta/manifest.json"), "utf8")).landmarks;
  const places = await scales();
  const rows = [];
  for (const [id, p] of places) {
    const e = MAN[id];
    if (!e?.file) continue;
    const k = scaleAt(p, e), top = bareWalls(e.file, k)[0];
    rows.push([id, k.toFixed(2), top ? `${top.area.toFixed(1)} m² (${top.w}×${top.h} m) ${top.mat} at ${top.at}` : "none", top ? blank(top) : false]);
  }
  rows.sort((a, b) => parseFloat(b[2]) - parseFloat(a[2]) || 0);
  for (const r of rows) console.log(`${r[3] ? "✖" : " "} ${r[0].padEnd(16)} k ${r[1]}  ${r[2]}`);
}
