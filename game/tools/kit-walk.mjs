// Walks a kit world as the game's player moves (meta/player.js TUNE, collide.js): a body 0.42 m round and 1.75 m tall
// that steps up 0.55 m at most (no jumping, no flying) over the solids its pieces make (castle.js, water.js, a portal's
// posts; never through its ring), on its islands' ground and on every walkable top (a room's floor, a terrace, a flight
// of steps). Used by
// meta/test/kit-rooms.test.mjs (the showcases' quests walked room to room) and to plan a headless walk-through.
//
//   const w = await walker(doc);  w.route({ x, y, z }, { x, y, z }, near = 1.2, within = null) → { ok, length, path: [[x, y, z], …] }
//   (within(x, z): a walk that never leaves where it says, e.g. two rooms)
//   w.spotOf(stepTarget) → where its step is done: a room's or piece's spot to press E, a character's place
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
// (the pieces' own imports, as the browser resolves them)
registerHooks({ resolve: (spec, ctx, next) => (spec.startsWith("/realm/") ? { url: pathToFileURL(path.join(PUB, spec)).href, shortCircuit: true } : next(spec, ctx)) });
const at = (rel) => import(pathToFileURL(path.join(PUB, rel)).href);

export const BODY = { r: 0.42, h: 1.75, step: 0.55 };
const CELL = 0.5, D2R = Math.PI / 180;

export async function walker(doc) {
  const { buildCastle } = await at("js/kit/castle.js");
  const { buildFountain } = await at("js/kit/water.js");
  const { CASTLE, FOUNTAIN, sizeOf } = await at("js/kit/catalogue.js");
  const { kitLayout } = await at("js/kit/layout.js");
  const L = kitLayout(doc);
  // --- the solids, in the world (install.js makePiece) ---
  const solids = [];
  const spots = new Map();
  const toWorld = (o, lx, lz) => {
    const ry = o.ry * D2R;
    return { x: o.x + (lx * Math.cos(ry) + lz * Math.sin(ry)) * o.s, z: o.z + (-lx * Math.sin(ry) + lz * Math.cos(ry)) * o.s };
  };
  for (const o of doc.objects) {
    if (o.kind === "kit" && (CASTLE.has(o.ref) || FOUNTAIN.has(o.ref))) {
      const k = FOUNTAIN.has(o.ref) ? buildFountain(o.ref, {}) : buildCastle(o.ref, { style: doc.theme.style });
      for (const s of k.solids) {
        const c = toWorld(o, s.x, s.z);
        if (s.t === "box") solids.push({ t: "box", ...c, ry: o.ry * D2R + (s.ry ?? 0), hw: s.hw * o.s, hd: s.hd * o.s, y0: o.y + s.y0 * o.s, y1: o.y + s.y1 * o.s, walk: s.walk ?? false });
        else if (s.t === "circle") solids.push({ t: "circle", ...c, r: s.r * o.s, y0: o.y + s.y0 * o.s, y1: o.y + s.y1 * o.s });
        else if (s.t === "disc") solids.push({ t: "disc", ...c, r: s.r * o.s, y: o.y + s.y * o.s });
      }
      spots.set(o.id, { ...toWorld(o, k.door[0], k.door[1]), y: o.y });
    } else if (o.kind === "portal") {
      // its posts, and its ring: walking through it takes you to another page, so a quest's walk never does
      for (const s of [-1, 1]) solids.push({ t: "circle", ...toWorld(o, s * 2.55, 0), r: 0.45, y0: o.y, y1: o.y + 2.3 });
      solids.push({ t: "circle", x: o.x, z: o.z, r: 1.6, y0: o.y, y1: o.y + 5, portal: true });
    } else {
      const [w, d, h] = sizeOf(o.kind, o.ref);
      solids.push({ t: "box", x: o.x, z: o.z, ry: o.ry * D2R, hw: (w / 2) * o.s, hd: (d / 2) * o.s, y0: o.y, y1: o.y + h * o.s, walk: false });
    }
  }
  for (const n of doc.npcs) spots.set(n.id, { x: n.x, z: n.z, y: 0 });
  // --- a grid over the land: each cell's places to stand ---
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const i of doc.islands) (x0 = Math.min(x0, i.x - i.r - 20)), (x1 = Math.max(x1, i.x + i.r + 20)), (z0 = Math.min(z0, i.z - i.r - 20)), (z1 = Math.max(z1, i.z + i.r + 20));
  const nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL);
  const B = 4, buckets = new Map(), bk = (i, j) => i * 100003 + j;
  for (const s of solids) {
    const e = s.t === "box" ? Math.abs(Math.cos(s.ry)) * s.hw + Math.abs(Math.sin(s.ry)) * s.hd + BODY.r : s.r + BODY.r;
    const f = s.t === "box" ? Math.abs(Math.sin(s.ry)) * s.hw + Math.abs(Math.cos(s.ry)) * s.hd + BODY.r : e;
    for (let i = Math.floor((s.x - e) / B); i <= Math.floor((s.x + e) / B); i++)
      for (let j = Math.floor((s.z - f) / B); j <= Math.floor((s.z + f) / B); j++) {
        const k = bk(i, j);
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(s);
      }
  }
  const local = (s, x, z) => {
    const dx = x - s.x, dz = z - s.z, c = Math.cos(s.ry), sn = Math.sin(s.ry);
    return [dx * c - dz * sn, dx * sn + dz * c];
  };
  /** Distance from (x, z) to a solid's footprint (0 inside it). */
  const dist = (s, x, z) => {
    if (s.t !== "box") return Math.max(0, Math.hypot(x - s.x, z - s.z) - s.r);
    const [lx, lz] = local(s, x, z);
    return Math.hypot(Math.max(0, Math.abs(lx) - s.hw), Math.max(0, Math.abs(lz) - s.hd));
  };
  const stands = new Array(nx * nz);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
      const near = buckets.get(bk(Math.floor(x / B), Math.floor(z / B))) ?? [];
      const cand = [];
      if (L.islandAt(x, z)) cand.push(0);
      for (const s of near) {
        if (s.t === "box" && s.walk && dist(s, x, z) === 0) cand.push(s.y1);
        else if (s.t === "disc" && Math.hypot(x - s.x, z - s.z) <= s.r) cand.push(s.y);
      }
      // a place to stand: nothing in the body's way there (what's under the feet, or a step up, isn't)
      const ok = [...new Set(cand.map((y) => Math.round(y * 100) / 100))].filter((y) => !near.some((s) => s.t !== "disc" && s.y1 > y + BODY.step && s.y0 < y + BODY.h && dist(s, x, z) < BODY.r));
      if (ok.length) stands[i * nz + j] = ok;
    }
  const cellOf = (x, z) => [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)];
  const centre = (i, j) => [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL];
  /** The walk from a to b (each { x, y, z }), arriving within `near` m of b at its height. */
  function route(a, b, near = 1.2, within = null) {
    const [ai, aj] = cellOf(a.x, a.z);
    const st0 = stands[ai * nz + aj];
    if (!st0) return { ok: false, length: 0, path: [], why: "nowhere to stand at the start" };
    const h0 = st0.reduce((p, y) => (Math.abs(y - (a.y ?? 0)) < Math.abs(p - (a.y ?? 0)) ? y : p));
    const key = (i, j, h) => `${i},${j},${h}`;
    const from = new Map([[key(ai, aj, h0), null]]);
    let q = [[ai, aj, h0]], end = null;
    while (q.length && !end) {
      const next = [];
      for (const [i, j, h] of q) {
        const [cx, cz] = centre(i, j);
        if (Math.hypot(cx - b.x, cz - b.z) <= near && Math.abs(h - (b.y ?? 0)) < 1) {
          end = [i, j, h];
          break;
        }
        for (let di = -1; di <= 1; di++)
          for (let dj = -1; dj <= 1; dj++) {
            if (!di && !dj) continue;
            const ni = i + di, nj = j + dj;
            if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
            if (within && !within(...centre(ni, nj))) continue;
            // a diagonal only where both of its sides are open too (no squeezing past a corner)
            if (di && dj && !(stands[(i + di) * nz + j] && stands[i * nz + j + dj])) continue;
            for (const y of stands[ni * nz + nj] ?? []) {
              if (y > h + BODY.step) continue; // (up only by a step: no jumping)
              const k = key(ni, nj, y);
              if (from.has(k)) continue;
              from.set(k, [i, j, h]);
              next.push([ni, nj, y]);
            }
          }
      }
      q = next;
    }
    if (!end) return { ok: false, length: 0, path: [], why: "no way there" };
    const pts = [];
    for (let c = end; c; c = from.get(key(...c))) pts.push([...centre(c[0], c[1]), c[2]]);
    pts.reverse();
    let length = 0;
    for (let k = 1; k < pts.length; k++) length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    return { ok: true, length, path: pts.map(([x, z, y]) => [Math.round(x * 10) / 10, y, Math.round(z * 10) / 10]) };
  }
  return { route, spotOf: (id) => spots.get(id) ?? null, solids, layout: L };
}
