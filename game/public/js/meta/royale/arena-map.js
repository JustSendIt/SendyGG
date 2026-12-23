// Send Royale Arenas: a map's data (royale/arenas/<id>.js, written with kit.js) made into what the page and the match
// server both use (pure). Its frame is the land's: (0, 0) at a corner, x east to size[0], z south to size[1], the ground
// at y 0. It speaks the island's language where the shared code reads it (trace.js worldOf: size, solids, posts,
// heightAt; the server's checks: solidAt, postAt), and adds what an island never needed: floors over floors (floorAt)
// and the bots' way about (nav: a walk graph over every floor, A* on it).
//
//   const A = buildArena(def)
//   A.floorAt(x, z, footY)          the highest top under (x, z) not above footY + a step (the ground: 0)
//   A.solidAt(x, y, z, pad)         the box (x, y, z) is in, or null
//   A.nav().path(from, to)          [{ x, y, z }…] a walk from one floor spot to another, or null
import { MATS } from "./arenas/kit.js";

const HASH = 4; // m: the boxes' cells
export const ARENA_STEP = 0.6; // m a body steps up without a jump (player.js TUNE.step 0.55, and slack)
const NAV = { cell: 1, clear: 0.36, head: 1.75, drop: 3.6 };

export function buildArena(def) {
  const [W, D] = def.size, ox = W / 2, oz = D / 2;
  // the boxes as the island's solids (axis-aligned: c 1, s 0; local x0…x1 round the centre x)
  const solids = def.boxes.map(([x0, z0, x1, z1, y0, y1, mat], i) => {
    const cx = (x0 + x1) / 2 + ox, cz = (z0 + z1) / 2 + oz, hw = (x1 - x0) / 2, hd = (z1 - z0) / 2;
    return { i, x: cx, z: cz, x0: -hw, x1: hw, z0: -hd, z1: hd, y0, y1, c: 1, s: 0, mat, minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd };
  });
  const posts = def.posts.map(([x, z, r, y0, y1, mat]) => ({ x: x + ox, z: z + oz, r, y0, y1, mat }));
  const cells = new Map(), key = (i, j) => i * 4096 + j;
  for (const o of [...solids, ...posts.map((p) => ({ ...p, post: true, minX: p.x - p.r, maxX: p.x + p.r, minZ: p.z - p.r, maxZ: p.z + p.r }))])
    for (let i = Math.floor(o.minX / HASH); i <= Math.floor(o.maxX / HASH); i++)
      for (let j = Math.floor(o.minZ / HASH); j <= Math.floor(o.maxZ / HASH); j++) (cells.get(key(i, j)) ?? cells.set(key(i, j), []).get(key(i, j))).push(o);
  const near = (x, z) => cells.get(key(Math.floor(x / HASH), Math.floor(z / HASH))) ?? [];
  const inside = (o, x, z, pad) => (o.post ? Math.hypot(x - o.x, z - o.z) < o.r + pad : x > o.minX - pad && x < o.maxX + pad && z > o.minZ - pad && z < o.maxZ + pad);
  /** The box (or post) (x, y, z) is in, padded; null in the open. (A pad reaches no further than its cell's neighbours.) */
  function solidAt(x, y, z, pad = 0) {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if ((di || dj) && pad <= 0) continue;
      for (const o of cells.get(key(Math.floor(x / HASH) + di, Math.floor(z / HASH) + dj)) ?? []) if (!o.post && y > o.y0 - pad && y < o.y1 + pad && inside(o, x, z, pad)) return o;
    }
    return null;
  }
  function postAt(x, y, z, pad = 0) {
    for (const o of near(x, z)) if (o.post && y > o.y0 - pad && y < o.y1 + pad && inside(o, x, z, pad)) return o;
    return null;
  }
  /** The floor a body at footY stands on at (x, z): the highest top no more than a step over its feet; else the ground. */
  function floorAt(x, z, footY = 0, step = ARENA_STEP) {
    let best = 0;
    // (edges count as floor, as the page's colliders have it: collide.js ground)
    for (const o of near(x, z)) if (!o.post && o.y1 <= footY + step && o.y1 > best && x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ) best = o.y1;
    return best;
  }
  /** Where a body stands at (x, z), from y up: out of any box it would be inside (a platform, a kerb), onto its top. */
  function standAt(x, z, y = 0) {
    let f = floorAt(x, z, y);
    for (let k = 0; k < 8; k++) { const o = solidAt(x, f + 0.1, z, 0); if (!o) break; f = o.y1; }
    return f;
  }
  const P = (a) => [a[0] + ox, a[1] + oz, a[2]];
  const XZ = (x, z, o = {}) => ({ x: x + ox, z: z + oz, y: standAt(x + ox, z + oz), ...o });
  const marks = def.marks;
  const A = {
    id: def.id, name: def.name, blurb: def.blurb, look: def.look, size: [W, D], center: [ox, oz], arena: true, def,
    solids, posts, mats: MATS,
    heightAt: () => 0, waterLevelAt: () => -Infinity, SEA_Y: -100,
    solidAt, postAt, floorAt, standAt,
    /** The boxes in (x, z)'s cell. */
    boxesNear: (x, z) => near(x, z).filter((o) => !o.post),
    spawns: { 0: marks.spawns[0].map(P), 1: marks.spawns[1].map(P), ffa: marks.spawns.ffa.map(P) },
    sites: Object.fromEntries(Object.entries(marks.sites).map(([k, s]) => [k, XZ(s[0], s[1], { r: s[2] })])),
    flags: Object.fromEntries(Object.entries(marks.flags).map(([k, s]) => [k, XZ(s[0], s[1])])),
    hills: marks.hills.map(([x, z, r]) => XZ(x, z, { r })),
    bases: Object.fromEntries(Object.entries(marks.bases).map(([k, s]) => [k, XZ(s[0], s[1])])),
    lanes: (marks.lanes ?? []).map(([x, z]) => ({ x: x + ox, z: z + oz })),
    lights: marks.lights.map((l) => ({ ...l, x: l.x + ox, z: l.z + oz })),
    props: marks.props.map((p) => ({ ...p, x: p.x + ox, z: p.z + oz })),
    palace: marks.palace.map((p) => ({ ...p, x: p.x + ox, z: p.z + oz })),
    // (what the island's code reads, empty here: no loot laid out, no chests, places, buildings or rides)
    loot: [], chests: [], places: [], buildings: [], rides: [],
    nav: () => (A._nav ??= buildNav(A)),
  };
  return A;
}

/* ---------- the bots' way about ---------- */
/**
 * A walk graph: a node wherever a body fits standing (every metre, on the ground and on every top), linked to its eight
 * neighbours when the step between them is a walk (up or down no more than a step, nothing in the way at the waist) or a
 * drop (down off a ledge, one way). A* finds a way; `path` smooths it to the corners it needs.
 */
function buildNav(A) {
  const [W, D] = A.size, C = NAV.cell, NI = Math.floor(W / C), NJ = Math.floor(D / C);
  const nodes = []; // { i, j, x, y, z, e: [[n, cost]…] }
  const at = new Map(); // i * 4096 + j → [node index…]
  const fits = (x, y, z) => !A.solidAt(x, y + 0.1, z, 0) && !A.solidAt(x, y + 0.75, z, NAV.clear) && !A.solidAt(x, y + 1.25, z, NAV.clear) && !A.solidAt(x, y + 1.7, z, NAV.clear) && !A.postAt(x, y + 1, z, NAV.clear);
  for (let i = 1; i < NI; i++)
    for (let j = 1; j < NJ; j++) {
      const x = i * C, z = j * C, tops = new Set([0]);
      // every top under the point (the boxes in its cell)
      for (const o of A.boxesNear(x, z)) if (x >= o.minX - 0.02 && x <= o.maxX + 0.02 && z >= o.minZ - 0.02 && z <= o.maxZ + 0.02) tops.add(o.y1);
      const list = [];
      for (const y of tops) if (y < Math.min(12, A.look?.indoor ?? 12) && fits(x, y, z) && A.floorAt(x, z, y) <= y + 0.01) list.push( // (a top a step higher at this very spot is where you'd stand)
        nodes.push({ i, j, x, y, z, e: [] }) - 1);
      if (list.length) at.set(i * 4096 + j, list);
    }
  /** Does a walk from node a end on node b's floor (every 25 cm: the floor a step up or any way down, room for the body)? */
  function walks(a, b) {
    let y = a.y;
    const k = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
    for (let i = 1; i <= k; i++) {
      const f = i / k, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
      y = A.floorAt(x, z, y);
      if (A.solidAt(x, y + 0.9, z, 0.3) || A.solidAt(x, y + 1.6, z, 0.3) || A.postAt(x, y + 1, z, 0.3)) return false;
    }
    return Math.abs(y - b.y) < 0.05;
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const n of nodes)
    for (const [di, dj] of DIRS) {
      for (const k of at.get((n.i + di) * 4096 + n.j + dj) ?? []) {
        const m = nodes[k], dy = m.y - n.y;
        if (dy > 2 || dy < -NAV.drop) continue;
        // walked there as a body walks (up a step at a time, off a ledge down), clear at the waist and the head all the way
        if (!walks(n, m)) continue;
        if (di && dj && (A.solidAt(n.x + di * C, n.y + 0.9, n.z, 0.15) || A.solidAt(n.x, n.y + 0.9, n.z + dj * C, 0.15))) continue;
        n.e.push([k, Math.hypot(di, dj) * C + (dy < -ARENA_STEP ? 1.5 : 0) + Math.max(0, dy) * 2]);
      }
    }
  // the main floor: every node you can walk to from the first spawn and walk back from (a wall's top, a roof you can't
  // climb to, is never where a bot is sent or thought to be)
  const ok = new Uint8Array(nodes.length);
  {
    const rev = nodes.map(() => []);
    nodes.forEach((n, i) => { for (const [k] of n.e) rev[k].push(i); });
    const sp = A.spawns[0][0] ?? A.spawns.ffa[0] ?? [W / 2, D / 2];
    let s0 = -1, bd = Infinity;
    for (const [i, n] of nodes.entries()) { const d = Math.hypot(n.x - sp[0], n.z - sp[1]) + n.y * 3; if (d < bd) (bd = d), (s0 = i); }
    const reach = (adj) => { const seen = new Uint8Array(nodes.length), st = [s0]; seen[s0] = 1; while (st.length) for (const k of adj(st.pop())) if (!seen[k]) (seen[k] = 1), st.push(k); return seen; };
    if (s0 >= 0) { const f = reach((i) => nodes[i].e.map(([k]) => k)), r = reach((i) => rev[i]); for (let i = 0; i < nodes.length; i++) ok[i] = f[i] & r[i]; }
  }
  /** The main-floor node nearest (x, y, z), its height weighed (the ground under a bot, not the wall top over it). */
  function nearest(x, y, z, any = false) {
    let best = -1, bd = Infinity;
    const i0 = Math.round(x / C), j0 = Math.round(z / C);
    for (let r = 0; r <= 4 && r - 1 < bd; r++)
      for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        for (const k of at.get((i0 + di) * 4096 + j0 + dj) ?? []) {
          if (!ok[k] && !any) continue;
          const n = nodes[k], d = Math.hypot(n.x - x, n.z - z) + Math.abs(n.y - y) * 3;
          if (d < bd) (bd = d), (best = k);
        }
      }
    return best < 0 && !any ? nearest(x, y, z, true) : best;
  }
  const part = ok; // (the tools and tests read it as the walkable part: 1 on the main floor)
  const g = new Float64Array(nodes.length), from = new Int32Array(nodes.length), seen = new Uint32Array(nodes.length);
  let stamp = 0;
  function search(a, b) {
    stamp++;
    const heap = [[0, a]], B = nodes[b];
    g[a] = 0; from[a] = -1; seen[a] = stamp;
    const h = (n) => Math.hypot(n.x - B.x, n.z - B.z);
    let pops = 0;
    while (heap.length) {
      const [, k] = pop(heap);
      if (k === b) break;
      if (++pops > 40000) return null;
      const n = nodes[k];
      for (const [m, c] of n.e) {
        const ng = g[k] + c;
        if (seen[m] === stamp && ng >= g[m]) continue;
        seen[m] = stamp; g[m] = ng; from[m] = k;
        push(heap, [ng + h(nodes[m]), m]);
      }
    }
    if (seen[b] !== stamp) return null;
    const out = [];
    for (let k = b; k >= 0; k = from[k]) out.push(nodes[k]);
    return out.reverse();
  }
  /** Can a body walk straight from a to b (the same floor, nothing in the way, the floor under it all along)? */
  function straight(a, b) {
    if (Math.abs(a.y - b.y) > 0.05) return false;
    const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 0.5);
    for (let k = 1; k < n; k++) {
      const f = k / n, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
      if (A.solidAt(x, a.y + 0.9, z, 0.38) || A.solidAt(x, a.y + 1.6, z, 0.38) || A.postAt(x, a.y + 1, z, 0.38)) return false;
      if (Math.abs(A.floorAt(x, z, a.y) - a.y) > 0.05) return false;
    }
    return true;
  }
  return {
    nodes, parts: part,
    nearest,
    /** A walk from a to b ({ x, y, z } each): its corners, or null (no way). */
    path(a, b) {
      const s = nearest(a.x, a.y, a.z), t = nearest(b.x, b.y, b.z);
      if (s < 0 || t < 0) return null;
      const raw = search(s, t);
      if (!raw) return null;
      // smooth: from each corner, straight on to the furthest node still walkable in a line (from where it stands first:
      // pushed off the graph against a wall, it goes back to its nearest node before anything further)
      const out = [];
      const here = { x: a.x, y: A.floorAt(a.x, a.z, a.y), z: a.z };
      let i = 0;
      if (raw.length > 1 && !straight(here, raw[Math.min(raw.length - 1, 1)])) out.push({ x: raw[0].x, y: raw[0].y, z: raw[0].z });
      while (i < raw.length - 1) {
        let j = Math.min(raw.length - 1, i + 24);
        while (j > i + 1 && !straight(raw[i], raw[j])) j--;
        out.push({ x: raw[j].x, y: raw[j].y, z: raw[j].z });
        i = j;
      }
      return out;
    },
    /** A random main-floor node near (x, z) within r (a spot to go and stand): the ground's, unless only a floor is there. */
    spotNear(x, z, r, rand) {
      for (let k = 0; k < 30; k++) {
        const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r, n = nearest(x + Math.cos(a) * d, 0, z + Math.sin(a) * d);
        if (n >= 0 && Math.hypot(nodes[n].x - x, nodes[n].z - z) <= r + 1.5) return nodes[n];
      }
      const n = nearest(x, 0, z);
      return n >= 0 ? nodes[n] : null;
    },
  };
}
function push(h, v) {
  h.push(v);
  for (let i = h.length - 1; i > 0; ) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
}
function pop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last;
    for (let i = 0; ; ) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}
