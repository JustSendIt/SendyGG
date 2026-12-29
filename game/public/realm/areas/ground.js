// A Kingdom Realm area's painted ground: its paths and cobbles, the Avenues' roads, the ponds, the sea and its sand, the
// Mine's rock, the pit's raked sand. Painted once, piece by piece, from the area's own queries (grid.js `q`), 32 dots a
// tile. Pure: no three.js and no page, so helper threads paint it (ground-worker.js) while the page builds everything
// else (ground-paint.js hands the pieces out and puts them on their canvases).
//
//   const G = groundOf(areaGrid(…))   → { key, w, h, pieces: [{ x, y, w, h }], under, paint(i) → { rgba, glow | null } }
import { T, hash, distSeg } from './data.js';
import { vnoise, wander } from './grid.js';
import { mix3 as mix } from '../../js/helpers.js';

/** Dots of the picture for one pixel of the old map (16 a tile), and how big a piece is at most. */
export const S = 2;
const PIECE = 1024, PAD = 10; // (a piece looks this far past its edges for the shores' foam and sand)

const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const GRASS = { grass: [rgb('#69c24a'), rgb('#58ac3e')], town: [rgb('#72c64c'), rgb('#5cb040')], forest: [rgb('#4fa23e'), rgb('#3f8c34')] }; // the Kingdom island's
const PATH = [rgb('#f1e4c1'), rgb('#e8d3a2')], PATH_LIP = rgb('#c9a86a');
const BEACH = [rgb('#f4dca4'), rgb('#e6c98c')], SAND = rgb('#eed39a');
const ASPHALT = [rgb('#2a2450'), rgb('#211c42')], PAINT = rgb('#c6f000'), CURB = rgb('#4f4390'), BRICK = [rgb('#efe0f8'), rgb('#dcc8ee')], BRICK_J = rgb('#a88ac8'); // Send Town's streets
const DIRT = [rgb('#8a6440'), rgb('#7a5636')], FURROW = rgb('#5a3e28');
const PLANK = [rgb('#b07a48'), rgb('#946238')], PLANK_J = rgb('#5a3a22');
const COBBLE = [rgb('#f1e4c1'), rgb('#e2cc9c')], COBBLE_J = rgb('#b8955e'), COBBLE_K = rgb('#fff4dc');
const ROCK_D = [rgb('#241c34'), rgb('#1a1428')], ROCK_F = [rgb('#4a405e'), rgb('#3c344e')], POOL = [rgb('#1a6a8a'), rgb('#124a6a')];
const SAND_A = [rgb('#e8cc92'), rgb('#d8b67a')], SAND_RIM = rgb('#c8a66c'), SAND_RED = rgb('#b8452e');
const DEEP = rgb('#2f6cc0'), RIPPLE = rgb('#6aa8e8'), SHALLOW = rgb('#4c96d6'), FOAM = rgb('#dcf4ff');
const NONE = [0, 0, 0], G_FOAM = rgb('#2ac8ff'), G_WATER = rgb('#0a1c50'); // glow only underground
const WHITE = [255, 255, 255];

/** The painted ground's edges, a dot softer (a path, a shore and a paving stone end in a row of hard steps else): where
 *  two colors meet, each dot takes some of its neighbors' (a plain patch, or a slow change of shade, is left as it is). */
export function soften(d, w, h) {
  const o = d.slice(), W = w * 4;
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * W + 4; x < w - 1; x++, i += 4) {
    const r = o[i], g = o[i + 1];
    if (Math.abs(o[i - 4] - r) + Math.abs(o[i - 3] - g) < 9 && Math.abs(o[i + 4] - r) + Math.abs(o[i + 5] - g) < 9
      && Math.abs(o[i - W] - r) + Math.abs(o[i - W + 1] - g) < 9 && Math.abs(o[i + W] - r) + Math.abs(o[i + W + 1] - g) < 9) continue;
    for (let k = i; k < i + 3; k++) d[k] = (o[k] * 4 + (o[k - 4] + o[k + 4] + o[k - W] + o[k + W]) * 2 + o[k - W - 4] + o[k - W + 4] + o[k + W - 4] + o[k + W + 4]) >> 4;
  }
}

/** One row of vnoise(x0 + i / S, y, s): each cell of its lattice looked up once. */
function noiseRow(out, x0, y, s, n) {
  const gy = y / s, j = Math.floor(gy), v = (gy - j) ** 2 * (3 - 2 * (gy - j));
  let cell = NaN, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const gx = (x0 + i / S) / s, c = Math.floor(gx), f = gx - c;
    if (c !== cell) {
      cell = c;
      a = hash(c, j, 7), a += (hash(c, j + 1, 7) - a) * v;
      b = hash(c + 1, j, 7), b += (hash(c + 1, j + 1, 7) - b) * v;
    }
    out[i] = a + (b - a) * f * f * (3 - 2 * f);
  }
}

/** For every dot of a w × h patch, how far the nearest one that `is` stands, straight left, right, up or down (99: none near). */
function reach(is, w, h) {
  const d = new Uint8Array(w * h).fill(99), up = new Uint8Array(w).fill(99), down = new Uint8Array(w).fill(99);
  const row = (y, way, col) => {
    let run = 99;
    for (let k = 0, x = way > 0 ? 0 : w - 1, i = y * w + x; k < w; k++, x += way, i += way) {
      const m = Math.min(run, col[x]);
      if (m < d[i]) d[i] = m;
      if (is(i)) run = col[x] = 1;
      else { if (run < 99) run++; if (col[x] < 99) col[x]++; }
    }
  };
  for (let y = 0; y < h; y++) row(y, 1, up);
  for (let y = h - 1; y >= 0; y--) row(y, -1, down);
  return d;
}

const fingerprint = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

export function groundOf(g) {
  const { A, W, H, MINE, CAVE, PATHS, PONDS, PLANKS, q } = g, { TOWN, INDOOR, UNDER, PIT } = g.flags;
  const w = W * T * S, h = H * T * S, pieces = [];
  for (let y = 0; y < h; y += PIECE) for (let x = 0; x < w; x += PIECE) pieces.push({ x, y, w: Math.min(PIECE, w - x), h: Math.min(PIECE, h - y) });
  const styleAt = A.groundAt || (() => (TOWN ? 'town' : A.ground || 'grass'));

  // What each tile needs, once: tiles with no water or planks within a tile of them, and tiles well clear of every
  // path, skip those queries dot by dot (most of a big map is plain grass or forest).
  let tiles = null;
  function survey() {
    const n = W * H, style = [], paths = [], beach = new Uint8Array(n); // beach: 0 none, 1 whole tile, 2 check per dot
    const dry = new Uint8Array(n), far = new Uint8Array(n);
    for (let ty = 0, i = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++, i++) {
      dry[i] = !PLANKS.some(([x1, y1, x2, y2]) => tx + 2 > x1 && tx - 1 < x2 + 1 && ty + 2 > y1 && ty - 1 < y2 + 1)
        && !PONDS.some((p) => Math.abs(tx + 0.5 - p.cx) < p.rx + 1.6 && Math.abs(ty + 0.5 - p.cy) < p.ry + 1.6)
        && !(A.sea && [[-1, -1], [2, -1], [-1, 2], [2, 2], [0.5, 0.5], [0.5, -1], [0.5, 2], [-1, 0.5], [2, 0.5]].some(([ox, oy]) => A.sea(tx + ox, ty + oy))) ? 1 : 0;
      // the paths whose edge, wander and all, can reach this tile (its corners are 0.71 from its middle)
      const near = PATHS.filter((s) => distSeg(tx + 0.5, ty + 0.5, s) - s[4] < 1.05);
      paths[i] = near.length ? near : null;
      style[i] = styleAt(tx + 0.5, ty + 0.5);
      const b = A.beach ? [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([ox, oy]) => A.beach(tx + ox, ty + oy)).length : 0;
      beach[i] = b === 4 ? 1 : b ? 2 : 0;
    }
    for (let ty = 0, i = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++, i++) {
      far[i] = 1;
      for (let y = Math.max(0, ty - 1); y <= Math.min(H - 1, ty + 1); y++) for (let x = Math.max(0, tx - 1); x <= Math.min(W - 1, tx + 1); x++) if (!dry[y * W + x]) far[i] = 0;
    }
    return { style, paths, beach, dry, far };
  }
  /** How far outside a path's edge a dot is, tiles (less than 0: on it), for the paths near its tile. Its edge wanders by
   *  0.23 at most: further off than that, or further in, how much doesn't show. */
  function edge(px, py, near) {
    let e = 1e9;
    for (const s of near) e = Math.min(e, distSeg(px / T, py / T, s) - s[4]);
    return e > 0.31 || e < -0.33 ? e : e + wander(px, py, 3, true) * 0.35;
  }

  function paint(at) {
    tiles ??= survey();
    const { x: cx0, y: cy0, w, h } = pieces[at], PW = w + PAD * 2, PH = h + PAD * 2, side = T * S;
    const row = new Float64Array(w), rgba = new Uint8ClampedArray(w * h * 4), glow = UNDER ? new Uint8ClampedArray(w * h * 4) : null;
    // water and planks with a margin, so the shore's foam and sand look across the pieces' edges (off the map: neither)
    let wet = null, plank = null, toDry = null, toWet = null;
    const tx0 = cx0 / side, ty0 = cy0 / side, tx1 = Math.min(W, tx0 + Math.ceil(w / side)), ty1 = Math.min(H, ty0 + Math.ceil(h / side));
    let shore = false;
    for (let ty = ty0; ty < ty1; ty++) for (let tx = tx0; tx < tx1; tx++) if (!tiles.far[ty * W + tx]) shore = true;
    if (shore) {
      wet = new Uint8Array(PW * PH), plank = new Int8Array(PW * PH).fill(-1);
      for (let y = 0, i = 0; y < PH; y++) for (let x = 0; x < PW; x++, i++) {
        const gx = cx0 + x - PAD, gy = cy0 + y - PAD;
        if (gx < 0 || gy < 0 || gx >= W * side || gy >= H * side) plank[i] = 1;
        else if (!tiles.dry[Math.floor(gy / side) * W + Math.floor(gx / side)]) {
          if (PLANKS.length) plank[i] = q.plankAt(gx / S, gy / S);
          wet[i] = q.waterAt(gx / S, gy / S, true) + 1;
        }
      }
      toDry = reach((i) => !wet[i] && plank[i] < 0, PW, PH), toWet = reach((i) => wet[i] > 0, PW, PH);
    }
    const box = A.grid && (A.grid.box ?? [0, 0, W, H]), plain = !INDOOR && !CAVE && !PIT;
    for (let y = 0; y < h; y++) {
      const gy = cy0 + y, py = gy / S, ty = Math.floor(gy / side);
      noiseRow(row, cx0 / S, py, 22, w);
      for (let tx = tx0; tx < tx1; tx++) {
        const tile = ty * W + tx, style = tiles.style[tile], G = GRASS[style] || GRASS.grass, sandy = tiles.beach[tile], near = tiles.paths[tile], far = tiles.far[tile];
        const from = tx * side - cx0, to = Math.min(w, from + side);
        const city = box && tx < box[2] && tx + 1 > box[0] && ty < box[3] && ty + 1 > box[1];
        if (plain && !near && far && sandy !== 2 && !city) { // plain grass, forest or beach
          const [a, b] = sandy ? BEACH : G, r = b[0] - a[0], gr = b[1] - a[1], bl = b[2] - a[2];
          for (let x = from, k = (y * w + from) * 4; x < to; x++, k += 4) {
            const n = row[x];
            rgba[k] = a[0] + r * n; rgba[k + 1] = a[1] + gr * n; rgba[k + 2] = a[2] + bl * n; rgba[k + 3] = 255;
          }
          continue;
        }
        for (let x = from; x < to; x++) {
          const gx = cx0 + x, px = gx / S, n = row[x], mi = (y + PAD) * PW + x + PAD;
          const ground = sandy === 1 || (sandy === 2 && A.beach(px / T, py / T)) ? BEACH : G;
          let c = mix(ground[0], ground[1], n), g = NONE;
          const e = near ? edge(px, py, near) : 9;
          if (e < 0 && style === 'town') {
            // cobblestones: staggered rows of rounded grey stones with dark mortar, a lighter kerb at the edge
            const r = Math.floor(py / 5), sx = px + (r % 2) * 3.5, col = Math.floor(sx / 7), fx = sx % 7, fy = py % 5;
            c = e > -0.1 ? COBBLE_K : fx < 0.8 || fy < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(col, r, 43));
            if (fx > 1.5 && fx < 3 && fy > 1.2 && fy < 2.2 && e <= -0.1) c = mix(c, WHITE, 0.12); // highlight
          } else if (e < 0) {
            c = e > -0.07 ? PATH_LIP : mix(PATH[0], PATH[1], vnoise(px, py, 9));
            if (hash(gx >> 2, gy >> 2, 44) > 0.94 && ((gx & 3) - 1.5) ** 2 + ((gy & 3) - 1.5) ** 2 < 4) c = mix(c, [255, 240, 210], 0.25); // pebbles
          } else if (e < 0.08) c = mix(c, [40, 60, 20], 0.3); // soft grass shadow along the edge
          if (shore && wet[mi]) {
            const d = toDry[mi], ripple = d > 6 ? Math.min(1, Math.max(0, (Math.sin(px * 0.32 + Math.sin(py * 0.21) * 2.5 + n * 5) - 0.9) / 0.06)) : 0;
            c = d <= 2 ? FOAM : d <= 6 ? SHALLOW : ripple ? mix(DEEP, RIPPLE, ripple) : DEEP;
            if (PONDS[wet[mi] - 1]?.murky) c = [c[0] * 0.5, c[1] * 0.9, c[2] * 0.75];
          } else if (!far && plank[mi] < 0 && toWet[mi] <= 9) c = SAND;
          if (city && px / T >= box[0] && py / T >= box[1] && px / T < box[2] && py / T < box[3]) {
            const kind = q.gridKind(px / T, py / T), plot = kind ? null : q.plotAt(px / T, py / T);
            if (kind === 'road' || kind === 'cross') c = mix(ASPHALT[0], ASPHALT[1], vnoise(px, py, 6));
            else if (kind === 'line' || kind === 'zebra') c = PAINT;
            else if (kind === 'curb') c = CURB;
            else if (kind === 'walk') {
              const r = Math.floor(py / 8), bx = (px + (r % 2) * 8) % 16;
              c = py % 8 < 0.75 || bx < 0.75 ? BRICK_J : mix(BRICK[0], BRICK[1], hash(Math.floor((px + (r % 2) * 8) / 16), r, 41));
            } else if (plot) c = plot[4] !== 'dirt' && (py / T) % 1 < 0.22 ? FURROW : mix(DIRT[0], DIRT[1], vnoise(px, py, 5));
          }
          if (INDOOR) {
            const r = Math.floor(py / 6), off = (r * 37) % 32, pl = Math.floor((px + off) / 32);
            c = py % 6 < 0.6 || (px + off) % 32 < 0.6 ? PLANK_J : mix(PLANK[0], PLANK[1], hash(pl, r, 51));
          }
          if (CAVE) {
            const cell = (a, b) => (CAVE[Math.floor(b / side)] || '')[Math.floor(a / side)] || '#', ch = cell(gx, gy), n2 = vnoise(px, py, 7);
            if (ch === '#') c = mix(ROCK_D[0], ROCK_D[1], n2);
            else if (ch === '~') {
              let d = 1; // (to the pool's edge)
              while (d <= 6 && cell(gx, gy - d) === '~' && cell(gx - d, gy) === '~' && cell(gx + d, gy) === '~' && cell(gx, gy + d) === '~') d++;
              c = d <= 2 ? FOAM : mix(POOL[0], POOL[1], n2); g = d <= 2 ? G_FOAM : G_WATER;
            } else { c = mix(ROCK_F[0], ROCK_F[1], n2); if (hash(px >> 3, py >> 3, 77) > 0.93) c = mix(c, WHITE, 0.08); }
          }
          if (PIT) { // raked sand in the pit with a painted emblem in the middle; flagstones outside
            const r = Math.hypot(px / T - g0.x, py / T - g0.z);
            if (r < g0.r) {
              c = mix(SAND_A[0], SAND_A[1], vnoise(px, py, 8));
              if (Math.sin(r * 9) > 0.85) c = mix(c, [150, 110, 60], 0.12); // rake rings
              if (r > 2.9 && r < 3.2) c = SAND_RIM; else if (r > 0.95 && r < 1.2) c = SAND_RED;
              else if (r > g0.r - 0.35) c = mix(c, [60, 40, 20], 0.25);
            } else {
              const l = Math.floor(py / 8), bx = (px + (l % 2) * 6) % 12;
              c = py % 8 < 0.8 || bx < 0.8 ? COBBLE_J : mix(COBBLE[0], COBBLE[1], hash(Math.floor((px + (l % 2) * 6) / 12), l, 46));
            }
          }
          const k = (y * w + x) * 4;
          rgba[k] = c[0]; rgba[k + 1] = c[1]; rgba[k + 2] = c[2]; rgba[k + 3] = 255;
          if (glow) { glow[k] = g[0]; glow[k + 1] = g[1]; glow[k + 2] = g[2]; glow[k + 3] = 255; }
        }
      }
    }
    soften(rgba, w, h);
    if (glow) soften(glow, w, h);
    return { rgba, glow };
  }
  const g0 = g.arena; // (the pit's middle and size)
  return {
    /** The area's own layout and how it's painted: a change of either paints anew. */
    key: fingerprint(JSON.stringify([A.title, PATHS, PONDS, PLANKS, A.grid ?? null, A.plots ?? null, MINE?.rows ?? null]) + `${W}x${H}|${S}|land-2`),
    w, h, pieces, under: Boolean(UNDER), paint,
  };
}
