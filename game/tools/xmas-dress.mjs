// Where Christmas goes on each landmark (xmasdeco.js; the owner, 2026-12-07: "add christmas decoration around the crystal
// palace and all the trees and buildings"), read off each building's own model, not guessed: string lights along its
// outer roof edge (its eaves), a wreath over its front door, a garland round the doorway, and garlands wound up the
// entrance kit's two lamp posts.
//
// Each GLB is voxelised (room-fit.mjs, its door leaves and moving parts left out) into a height map: every column's top.
// The building is the columns over DRESS.minH, opened (thin things, lamp posts and planters, dropped); the eaves are that
// shape's outer edge traced round (each point its column's top, a jump in height breaking the string), simplified to
// within DRESS.tol. The wreath hangs on the wall over the doorway (marched in from the Door's threshold to the wall's
// face), where nothing stands in front of it (the emblem, a sign): higher, or one each side of the door. The doorway's
// garland follows the opening's top (read off the hole in the wall) round onto its jambs; the lamp posts are the thin
// tall columns a few metres out in front.
//
//   node game/tools/xmas-dress.mjs [--check] [--only file,file]
//     writes public/meta/xmas-dress.json: { "<glb file>": { eaves: [[[x, y, z], …], …], wreaths: [[x, y, z, r]],
//     swag: [[x, y, z], …] | null, posts: [[x, z, top, r]] } } in the model's own metres (every landmark of both
//     manifests: the Crystal Palace world's and the Playground's classic ones); --check fails if the file isn't what it
//     would write (xmasdeco.test.mjs runs it).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { solidOf, voxels } from "./room-fit.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODELS = path.join(GAME, "public/models/meta");
const OUT = path.join(GAME, "public/meta/xmas-dress.json");
export const DRESS = {
  cell: 0.25, // m: the voxels
  minH: 2.4, // m: a column taller than this is building (the ground tile, doormat and planters are under it)
  open: 2, // cells: the opening that drops thin things (lamp posts, signs) from the building's shape
  jump: 1.2, // m: a step up or down the edge this big breaks the string (a tower's foot, a porch)
  tol: 0.12, // m: the edge simplified to within this
  minRun: 2.5, // m: shorter strings are left out
  wreath: 0.6, // m: a wreath's radius (the model's metres)
  doorway: [2.2, 3.2], // m: a painted (classic) door's size, where the model has no real doorway
};
const r2 = (v) => Math.round(v * 100) / 100 + 0;

/** The building's columns: each one's top (model metres; -Infinity where there's nothing). */
function heights(V) {
  const { N, lo, cell, solidAt } = V, top = new Float32Array(N[0] * N[2]).fill(-Infinity);
  for (let l = 0; l < N[2]; l++)
    for (let i = 0; i < N[0]; i++)
      for (let k = N[1] - 1; k >= 0; k--)
        if (solidAt(i, k, l)) {
          top[l * N[0] + i] = lo[1] + (k + 1) * cell;
          break;
        }
  return top;
}
/** A mask grown (or shrunk, with `keep` false) by one cell (8 neighbours). */
function morph(M, W, H, grow) {
  const out = new Uint8Array(W * H);
  for (let l = 0; l < H; l++)
    for (let i = 0; i < W; i++) {
      let any = 0, all = 1;
      for (let dl = -1; dl <= 1; dl++)
        for (let di = -1; di <= 1; di++) {
          const a = i + di, b = l + dl, v = a >= 0 && b >= 0 && a < W && b < H ? M[b * W + a] : 0;
          any |= v;
          all &= v;
        }
      out[l * W + i] = grow ? any : all;
    }
  return out;
}
/** The largest 4-connected part of a mask. */
function largest(M, W, H) {
  const lab = new Int32Array(W * H).fill(-1), sizes = [], stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!M[s] || lab[s] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    stack.push(s);
    lab[s] = id;
    while (stack.length) {
      const q = stack.pop(), i = q % W, l = (q - i) / W;
      n++;
      for (const [a, b] of [[i + 1, l], [i - 1, l], [i, l + 1], [i, l - 1]]) {
        const r = b * W + a;
        if (a >= 0 && b >= 0 && a < W && b < H && M[r] && lab[r] < 0) (lab[r] = id), stack.push(r);
      }
    }
    sizes.push(n);
  }
  const best = sizes.indexOf(Math.max(...sizes));
  return best < 0 ? M.fill(0) : Uint8Array.from(lab, (v) => (v === best ? 1 : 0));
}
/** A mask's outer edge, its cells in order round it (Moore neighbour tracing, anticlockwise with l as up). */
function trace(M, W, H) {
  const at = (i, l) => i >= 0 && l >= 0 && i < W && l < H && M[l * W + i] === 1;
  const DI = [1, 1, 0, -1, -1, -1, 0, 1], DL = [0, 1, 1, 1, 0, -1, -1, -1];
  let s = -1;
  for (let q = 0; q < W * H && s < 0; q++) if (M[q]) s = q; // (the lowest row's first: nothing under it or before it)
  if (s < 0) return [];
  const si = s % W, sl = (s - si) / W, out = [[si, sl]];
  let i = si, l = sl, d = 7;
  for (let guard = 0; guard < W * H * 2; guard++) {
    const from = d % 2 ? (d + 6) % 8 : (d + 7) % 8;
    let moved = false;
    for (let k = 0; k < 8; k++) {
      const dd = (from + k) % 8;
      if (at(i + DI[dd], l + DL[dd])) {
        (i += DI[dd]), (l += DL[dd]), (d = dd), (moved = true);
        break;
      }
    }
    if (!moved) break;
    if (i === si && l === sl && out.length > 2) break;
    out.push([i, l]);
  }
  return out;
}
/** Douglas–Peucker on an open polyline of [x, y, z]: the points it can't drop to stay within tol. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], L2 = dx * dx + dy * dy + dz * dz || 1;
    let worst = 0, at = -1;
    for (let k = a + 1; k < b; k++) {
      const P = pts[k], t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy + (P[2] - A[2]) * dz) / L2));
      const e = Math.hypot(P[0] - A[0] - dx * t, P[1] - A[1] - dy * t, P[2] - A[2] - dz * t);
      if (e > worst) (worst = e), (at = k);
    }
    if (worst > tol) (keep[at] = 1), stack.push([a, at], [at, b]);
  }
  return pts.filter((_, k) => keep[k]);
}
const runLen = (pts) => pts.reduce((s, p, k) => s + (k ? Math.hypot(p[0] - pts[k - 1][0], p[2] - pts[k - 1][2]) : 0), 0);

/** One landmark's dressing (its GLB `file`, its manifest `entry`), in the model's metres. */
export function dressOf(file, entry = {}) {
  const { tris, door } = solidOf(file);
  const V = voxels(tris, DRESS.cell), { N, lo, cell } = V, W = N[0], H = N[2];
  const solid = (x, y, z) => V.solidAt(Math.floor((x - lo[0]) / cell), Math.floor((y - lo[1]) / cell), Math.floor((z - lo[2]) / cell));
  const top = heights(V);
  // the building: its tall columns, thin things opened away, its biggest part
  let M = Uint8Array.from(top, (t) => (t > DRESS.minH ? 1 : 0));
  for (let k = 0; k < DRESS.open; k++) M = morph(M, W, H, false);
  for (let k = 0; k < DRESS.open; k++) M = morph(M, W, H, true);
  for (let q = 0; q < M.length; q++) M[q] &= top[q] > DRESS.minH ? 1 : 0; // (grown back no further than it was)
  M = largest(M, W, H);
  // the eaves: round its outer edge, each point on its own column's top, broken where it jumps
  const ring = trace(M, W, H).map(([i, l]) => [lo[0] + (i + 0.5) * cell, top[l * W + i], lo[2] + (l + 0.5) * cell]);
  const ys = ring.map((p) => p[1]);
  const eaves = [];
  if (ring.length > 8) {
    // start the loop at a jump if there is one (so no string runs over the seam)
    let s0 = ys.findIndex((y, k) => Math.abs(y - ys[(k - 1 + ys.length) % ys.length]) > DRESS.jump);
    const closed = s0 < 0;
    if (closed) s0 = 0;
    let cur = [];
    for (let n = 0; n <= ring.length; n++) {
      const k = (s0 + n) % ring.length, p = [ring[k][0], ys[k] + 0.05, ring[k][2]];
      if (n && n < ring.length && Math.abs(ys[k] - ys[(k - 1 + ring.length) % ring.length]) > DRESS.jump) (eaves.push(cur), (cur = []));
      if (n === ring.length && !closed) break;
      cur.push(p);
    }
    eaves.push(cur);
  }
  const runs = eaves.map((r) => simplify(r, DRESS.tol)).filter((r) => runLen(r) >= DRESS.minRun).map((r) => r.map((p) => p.map(r2)));

  // the front door: its threshold (the Door empty), the opening's size, the wall's face behind it
  const [dw, dh] = entry.doorway ?? DRESS.doorway, d = door ?? [entry.door?.[0] ?? 0, 0.46, entry.door?.[1] ?? 4];
  const faceAt = (x, y) => {
    for (let z = d[2] + 0.5; z > d[2] - 6; z -= cell / 2) if (solid(x, y, z)) return Math.floor((z - lo[2]) / cell) * cell + lo[2] + cell;
    return null;
  };
  const clearDisc = (x, y, z, r) => {
    for (const dz of [0.08, 0.22, 0.36])
      for (let a = 0; a < 12; a++)
        for (const f of [0.35, 1]) if (solid(x + Math.cos((a / 6) * Math.PI) * r * f, y + Math.sin((a / 6) * Math.PI) * r * f, z + dz)) return false;
    return solid(x, y, z - 0.18) || solid(x, y + r * 0.5, z - 0.18) || solid(x, y - r * 0.5, z - 0.18); // (and the wall right behind it)
  };
  const wreaths = [], R = DRESS.wreath, up = d[1] - 0.46; // (heights from the door's floor: a flush tile's is the ground)
  for (let y = up + dh + R + 0.25; y <= up + dh + R + 2.2 && !wreaths.length; y += 0.3) {
    const f = faceAt(d[0], y);
    if (f != null && f < d[2] + 0.2 && clearDisc(d[0], y, f, R)) wreaths.push([d[0], y, f + 0.14, R]);
  }
  if (!wreaths.length)
    for (const s of [-1, 1])
      for (let y = up + 2.3; y <= up + 3.4 && wreaths.length < (s < 0 ? 1 : 2); y += 0.3) {
        const x = d[0] + s * (dw / 2 + R + 0.35), f = faceAt(x, y);
        if (f != null && f < d[2] + 0.2 && clearDisc(x, y, f, R * 0.85)) wreaths.push([x, y, f + 0.14, R * 0.85]);
      }
  // where the wall over the door isn't bare (its dressing: a panel, a pilaster, a course; or an open-air gate's arch), the
  // wreath hangs on what's there: 0.14 m before the frontmost thing it covers, smaller if it must, and only where that's
  // close behind it and nothing is where it hangs (xmasdeco.test's own two checks)
  const hangOn = (x, y, r) => {
    let zf = -Infinity;
    for (let a = 0; a < 12; a++)
      for (const f of [0, 0.5, 1]) {
        const q = faceAt(x + Math.cos((a / 6) * Math.PI) * r * f, y + Math.sin((a / 6) * Math.PI) * r * f);
        if (q != null) zf = Math.max(zf, q);
      }
    const back = faceAt(x, y), z = zf + 0.14;
    if (back == null || !Number.isFinite(zf) || zf >= d[2] + 0.2 || z - back > 0.3) return null;
    if (!(solid(x, y, z - 0.3) || solid(x, y + r * 0.5, z - 0.3)) || solid(x, y, z) || solid(x, y + r * 0.6, z + 0.1)) return null;
    return [x, y, z, r];
  };
  for (const r of [R, R * 0.8, R * 0.65])
    for (const y0 of [up + dh + r + 0.1, up + dh - 0.6])
      for (let y = y0; y <= y0 + (y0 > up + dh ? 2.2 : r + 0.6) && !wreaths.length; y += 0.15)
        for (const dx of [0, -0.45, 0.45]) {
          const w = !wreaths.length && hangOn(d[0] + dx, y, r);
          if (w) wreaths.push(w);
        }
  // the doorway's garland: over the opening's top (the hole in the wall), down its jambs; or, a painted door, an arc
  let swag = null;
  const zf = faceAt(d[0], Math.min(dh + 0.6, 2.5)) ?? faceAt(d[0], dh + 0.6);
  if (zf != null) {
    const zIn = zf - 0.35, line = [];
    for (let x = d[0] - dw / 2 + 0.1; x <= d[0] + dw / 2 - 0.1 + 1e-6; x += cell) {
      let y = 1.2;
      while (y < dh + 1.5 && !solid(x, y, zIn)) y += cell / 2;
      line.push([x, y]);
    }
    const hole = line.length && line.every(([, y]) => y > 1.6 && y < dh + 1.5);
    const tops = hole ? line : line.map(([x]) => [x, dh + 0.05 + 0.35 * Math.cos(((x - d[0]) / (dw / 2)) * (Math.PI / 2))]);
    // (on the face, or as little out from it as clears a frame's mouldings)
    // (each point with the wall close behind it: a jamb's end that would hang in front of a recess steps out to the wall)
    const backed = ([x, y, z]) => [0.2, 0.35, 0.5, 0.65, 0.8].some((dz) => solid(x, y, z - dz) || solid(x, y + 0.3, z - dz) || solid(x, y - 0.3, z - dz));
    const clear = ([x, y, z]) => !solid(x, y, z) && !solid(x, y, z + 0.1);
    for (let z = zf + 0.12; z <= zf + 0.72 && !swag; z += cell / 2) {
      const end = (s, y) => {
        for (let o = 0.12; o <= 0.6; o += cell / 2) {
          const p = [d[0] + s * (dw / 2 + o), y, z];
          if (clear(p) && backed(p)) return p;
        }
        return null;
      };
      const a = end(-1, tops[0][1] - 1.1), b = end(1, tops.at(-1)[1] - 1.1);
      if (!a || !b) continue;
      const pts = [a];
      for (const [x, y] of tops) pts.push([x + Math.sign(x - d[0]) * 0.12, y + 0.14, z]);
      pts.push(b);
      if (pts.every((p) => clear(p) && backed(p))) swag = simplify(pts, 0.04).map((p) => p.map(r2));
    }
  }
  // the entrance kit's lamp posts: thin, tall, nothing round their feet, a few metres out in front of the door, a pair
  // either side of it alike (a sign's post beside one is neither)
  const posts = [];
  if (zf != null) {
    const cand = [];
    for (let x = d[0] - 3.6; x <= d[0] + 3.6; x += cell)
      for (let z = zf + 1.0; z <= zf + 4.6; z += cell) {
        let n = 0, t = 0;
        for (let y = 0.6; y <= 2.4; y += cell) n += solid(x, y, z) ? 1 : 0;
        if (n < 6) continue;
        for (let y = 0.6; y < 6; y += cell) if (solid(x, y, z)) t = y + cell;
        if (t < 2.4 || t > 4.8) continue;
        let ring = 0;
        for (let a = 0; a < 8; a++) ring += solid(x + Math.cos((a / 4) * Math.PI) * 0.5, 1.0, z + Math.sin((a / 4) * Math.PI) * 0.5) ? 1 : 0;
        if (ring === 0) cand.push([x, z, t]);
      }
    // its cells into posts (each the middle of a cluster), then the pair most alike either side of the door
    const groups = [];
    for (const c of cand) (groups.find((g) => Math.hypot(g[0][0] - c[0], g[0][1] - c[1]) < 0.6) ?? groups[groups.push([]) - 1]).push(c);
    const one = groups.map((g) => [g.reduce((a, p) => a + p[0], 0) / g.length, g.reduce((a, p) => a + p[1], 0) / g.length, Math.max(...g.map((p) => p[2])), Math.max(0.1, Math.sqrt(g.length) * cell * 0.5)]);
    let best = null;
    for (const a of one)
      for (const b of one) {
        if (a[0] - d[0] > -1.1 || b[0] - d[0] < 1.1) continue;
        const miss = Math.abs(a[0] + b[0] - 2 * d[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
        if (miss < 0.6 && (!best || miss < best.miss)) best = { miss, a, b };
      }
    if (best) posts.push(best.a.map(r2), best.b.map(r2));
  }
  // (its voxels too, for the tests' checks: not written out)
  return Object.defineProperty({ eaves: runs, wreaths: wreaths.map((w) => w.map(r2)), swag, posts }, "V", { value: V });
}

/** Every landmark's, keyed by its GLB file (both manifests). */
export function dressAll({ only = null, log = null } = {}) {
  const out = {};
  for (const name of ["manifest.json", "manifest.classic.json"]) {
    const man = JSON.parse(readFileSync(path.join(MODELS, name), "utf8"));
    for (const e of Object.values(man.landmarks)) {
      if (!e.file || out[e.file] || (only && !only.includes(e.file))) continue;
      out[e.file] = dressOf(e.file, e);
      log?.(e.file, out[e.file], out[e.file].V);
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
  const out = dressAll({
    only,
    log: (f, d) => console.log(f.padEnd(34), `eaves ${d.eaves.length} (${d.eaves.reduce((s, r) => s + runLen(r), 0).toFixed(0)} m)`, `wreaths ${d.wreaths.length}`, d.swag ? "swag" : "no swag", `posts ${d.posts.length}`),
  });
  const json = JSON.stringify(out) + "\n";
  if (process.argv.includes("--check")) {
    let now = "";
    try {
      now = readFileSync(OUT, "utf8");
    } catch {}
    if (now !== json) (console.error("xmas-dress.json is out of date: run node game/tools/xmas-dress.mjs"), process.exit(1));
    console.log("xmas-dress.json is current");
  } else if (!only) (writeFileSync(OUT, json), console.log(`wrote ${path.relative(process.cwd(), OUT)} (${(json.length / 1024).toFixed(0)} KB)`));
}
