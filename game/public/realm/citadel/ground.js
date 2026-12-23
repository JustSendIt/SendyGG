// The Sendlands' ground colours (SPEC.md "C. The land and art"): the colour of the ground at any point, for the streamed
// ground's vertices (js/meta/land/stream-land.js) and the maps' picture. Each region's ground is two tones mixed by
// noise with its own rock on the steep faces; then the roads (cobbles near the Citadel, packed earth further out), the
// town's flagstones and streets, sand on the beaches and the banks, mud on the bogs' edges, a murky bed under the
// water, snow on the high peaks, the rifts' dark, tilled soil on the farm plots and trodden earth in the villages and
// camps. Pure JS (no DOM, no three.js): colours come out linear (as three.js wants vertex colours), 0..1.
import * as G from './geo.js';
import { streetAt, PLAZA_R } from './land.js';
import { SEA_Y, VOID_Y } from './terrain.js';
import { smoothT as fade, smooth } from '../../js/helpers.js';

const [CX, CY] = G.LAND.center;
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)].map((v) => lin(v / 255));
// each region's ground: two tones (a, b), its rock on the steep faces, and its road
const STYLE = {
  citadel: { a: '#d8cfbd', b: '#c3b8a3', rock: '#9a9080', road: '#e6dfd0' },
  whisperwood: { a: '#4c6f3a', b: '#35552f', rock: '#5d5a4c', road: '#a3967a' },
  lakes: { a: '#6f9444', b: '#567a3b', rock: '#757a70', road: '#bcb094' },
  meadows: { a: '#8ba84a', b: '#73953f', rock: '#857f66', road: '#bdb090' },
  hashrock: { a: '#8d8a97', b: '#6f6c7d', rock: '#5c5a6c', road: '#b3afbd' },
  gorge: { a: '#b5693f', b: '#8f4f33', rock: '#86482f', road: '#c2a88c' },
  ruins: { a: '#7d776f', b: '#625d58', rock: '#57534f', road: '#9c958a' },
  dunes: { a: '#e2c084', b: '#cda566', rock: '#b08452', road: '#d8c9a6' },
  spires: { a: '#3f6672', b: '#2f4d59', rock: '#2f3f4c', road: '#7fa9b0' },
  peaks: { a: '#4a4644', b: '#353231', rock: '#2c2a2b', road: '#7d7772' },
  mire: { a: '#5a6238', b: '#424b2a', rock: '#474533', road: '#857a5f' },
  reef: { a: '#eeddb0', b: '#dcc592', rock: '#b29f78', road: '#e6dcc4' },
  void: { a: '#1d1730', b: '#120e20', rock: '#292039', road: '#5f5478' },
};
for (const s of Object.values(STYLE)) for (const k of ['a', 'b', 'rock', 'road']) s[k.toUpperCase()] = rgb(s[k]);
/** Each region's main ground tone (the map's legend; the far forest's cones lean on it). */
export const REGION_GROUND = Object.fromEntries(Object.entries(STYLE).map(([k, s]) => [k, s.a]));
const SAND = rgb('#eed39a'), WETSAND = rgb('#c8a86a'), MUD = rgb('#5a4a2e'), BED = rgb('#4a5a48'), SNOW = rgb('#f6f8fb'), SNOW2 = rgb('#dbe3ee');
const COBBLE = rgb('#b3aa9b'), SOIL = rgb('#6a4a2e'), EARTH = rgb('#9a7a52'), RIFT = rgb('#07040f'), STREET = rgb('#e6dfd0'), PLAZA = rgb('#efeae0');
const LAVA_EDGE = rgb('#2a1a20');
// each country's own banks, [dry, wet]: silt off its own rock (the open country's: sand)
const BANK = Object.fromEntries(Object.entries({ whisperwood: ['#8a7650', '#5f5138'], hashrock: ['#a39cab', '#787283'], gorge: ['#c98058', '#94533a'], ruins: ['#8d857a', '#645d55'], spires: ['#8fa3a3', '#647878'], peaks: ['#5a5254', '#3d3739'], void: ['#5c5266', '#3f3748'], mire: ['#5a4a2e', '#5a4a2e'] }).map(([k, [a, b]]) => [k, [rgb(a), rgb(b)]]));
// Genesis Meadows' fields (and a few by the lakes): a patchwork of crops between hedges, each field its own
export const FIELDS = [['wheat', '#e0c45a'], ['barley', '#cdb862'], ['young', '#7c9348'], ['poppies', '#8f8a45'], ['plough', '#8a6a42'], ['clover', '#7f9c56']];
const FIELD_RGB = FIELDS.map(([, h]) => rgb(h)), HEDGE = rgb('#2f7a34');
/** The field at (x, z) in the meadows' patchwork: its index in FIELDS, or -1 (open country). */
export function fieldAt(x, z, rid = G.regionAt(x, z)) {
  if (rid !== 'meadows' && rid !== 'lakes') return -1;
  const u = x * 0.866 + z * 0.5, w = -x * 0.5 + z * 0.866, ci = Math.floor(u / 70), cj = Math.floor(w / 52);
  if (G.hash(ci, cj, 77) >= (rid === 'meadows' ? 0.6 : 0.18)) return -1;
  return Math.floor(G.hash(ci, cj, 78) * FIELDS.length);
}
const fieldEdge = (x, z) => {
  const u = x * 0.866 + z * 0.5, w = -x * 0.5 + z * 0.866, fu = ((u % 70) + 70) % 70, fw = ((w % 52) + 52) % 52;
  return Math.min(fu, 70 - fu, fw, 52 - fw);
};
/** Where the snow lies from (m, give or take its noise). */
export const SNOWLINE = 230;

/* noise: smooth value noise in [0, 1] (geo's hash) */
function vn(x, y, s, seed) {
  const fx = x / s, fy = y / s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fade(fx - x0), ty = fade(fy - y0);
  const a = G.hash(x0, y0, seed), b = G.hash(x0 + 1, y0, seed), c = G.hash(x0, y0 + 1, seed), d = G.hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
const mix = (o, a, b, t) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const over = (o, b, t) => mix(o, o, b, t);
const tmp = [0, 0, 0];

/** What a piece of ground [x0, x0+s)² needs looked at per point (most of the land has no road, plot or village). */
export function pieceContext(x0, z0, s) {
  const x1 = x0 + s, z1 = z0 + s, cx = x0 + s / 2, cz = z0 + s / 2, half = s * 0.75;
  const near = (x, y, r) => Math.abs(x - cx) < half + r && Math.abs(y - cz) < half + r;
  let roads = false;
  for (const R of G.ROADS) {
    if (R.pts) { for (let i = 0; i < R.pts.length - 1 && !roads; i++) { const [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1]; if (Math.min(ax, bx) < x1 + 12 && Math.max(ax, bx) > x0 - 12 && Math.min(ay, by) < z1 + 12 && Math.max(ay, by) > z0 - 12) roads = true; } }
    else if (Math.abs(Math.hypot(cx - CX, cz - CY) - R.ring) < half + R.w) roads = true;
  }
  const spots = [];
  for (const v of G.SITES.villages) if (near(v.x, v.y, 30)) spots.push([v.x, v.y, 20, 0]);
  for (const c of G.SITES.camps) if (near(c.x, c.y, 14)) spots.push([c.x, c.y, 11, 0]);
  for (const p of G.SITES.plots) if (near(p.x, p.y, 4)) spots.push([p.x, p.y, p.w, 1]);
  const town = Math.hypot(cx - CX, cz - CY) < G.LAND.wallR + half + 8;
  return { roads, spots, town };
}

/**
 * The colour of the ground at (x, z): h its height, slope 0 (flat) to 1 (a cliff), bank 0..1 (water beside it), wet:
 * the water it's under (null when dry). Writes linear rgb into `out` and returns it. `ctx` from pieceContext.
 */
export function groundColor(x, z, h, slope, bank, wet, ctx, out) {
  if (h < VOID_Y + 50) { out[0] = RIFT[0]; out[1] = RIFT[1]; out[2] = RIFT[2]; return out; } // the rifts: no ground at all
  // the region, its border dithered a little so it isn't a ruled line
  const jx = (G.hash(Math.floor(x * 0.5), Math.floor(z * 0.5), 61) - 0.5) * 18, jz = (G.hash(Math.floor(x * 0.5), Math.floor(z * 0.5), 62) - 0.5) * 18;
  const rid = G.regionAt(x + jx, z + jz), S = STYLE[rid] || STYLE.meadows, n1 = vn(x, z, 38, 5);
  mix(out, S.A, S.B, n1);
  if (rid === 'dunes' || rid === 'reef') over(out, SAND, 0.15 * vn(x, z, 11, 9));
  const fi = fieldAt(x, z, rid);
  if (fi >= 0) { // a field, a hedge round it
    const e = fieldEdge(x, z);
    over(out, FIELD_RGB[fi], 0.85 * smooth(1.2, 3.2, e));
    if (FIELDS[fi][0] === 'plough' && Math.sin((x * 0.866 + z * 0.5) * 2.2) > 0.55) over(out, SOIL, 0.35);
    if (e < 1.4) over(out, HEDGE, 0.7);
  }
  // the steep faces: the region's rock (strata in the gorge)
  const rock = smooth(0.45, 0.85, slope);
  if (rock > 0) {
    over(out, S.ROCK, rock);
    if (rid === 'gorge') over(out, Math.sin(h * 0.6 + vn(x, z, 20, 29) * 4) > 0.3 ? STYLE.dunes.A : S.B, rock * 0.25);
  }
  // snow high on the peaks and on the mountains where the land ends (not on the sheerest faces)
  const snow = smooth(SNOWLINE - 30, SNOWLINE + 30, h + (vn(x, z, 60, 4) - 0.5) * 70) * (1 - smooth(0.7, 0.95, slope));
  if (snow > 0) over(out, mix(tmp, SNOW, SNOW2, vn(x, z, 9, 7)), snow);
  // under the water: a murky bed (ash under lava, mud under a bog)
  if (wet) {
    over(out, wet === 'lava' ? LAVA_EDGE : wet === 'bog' ? MUD : BED, 0.8);
    return out;
  }
  // along it: sand (mud by a bog)
  if (bank > 0) over(out, (BANK[rid] ?? [SAND, WETSAND])[bank > 0.5 && slope < 0.5 ? 0 : 1], Math.min(1, bank) * (rid === 'mire' ? 0.6 : 0.85) * (1 - 0.8 * smooth(0.45, 0.75, slope)));
  // the beaches down to the sea
  if (h < SEA_Y + 3.2 && h > SEA_Y - 6) over(out, h < SEA_Y + 0.6 ? WETSAND : SAND, smooth(SEA_Y + 3.2, SEA_Y + 1.2, h));
  // the town: flagstones, its streets and plaza paler
  if (ctx.town && G.insideWall(x, z) > -2) {
    const st = streetAt(x, z);
    mix(out, STYLE.citadel.A, STYLE.citadel.B, G.hash(Math.floor(x / 1.6), Math.floor(z / 1.6), 21));
    if (st === 2) over(out, PLAZA, 0.8 - 0.25 * smooth(PLAZA_R - 6, PLAZA_R, Math.hypot(x - CX, z - CY)));
    else if (st === 1) over(out, STREET, 0.75);
    return out;
  }
  // the roads: cobbles near the Citadel, packed earth (the region's own road tone) further out
  if (ctx.roads) {
    const gap = G.roadGap(x, z);
    if (gap < 1.5) {
      const d = Math.hypot(x - CX, z - CY), cob = 1 - smooth(G.LAND.wallR + 300, G.LAND.wallR + 900, d);
      mix(tmp, S.ROAD, COBBLE, cob);
      over(tmp, EARTH, 0.18 * vn(x, z, 3, 19));
      over(out, tmp, smooth(1.5, -0.5, gap) * (rid === 'ruins' ? 0.6 + 0.4 * vn(x, z, 7, 23) : 1));
    }
  }
  // villages and camps: trodden earth round the well and the fire; the farm's tilled plots
  for (const [sx, sz, r, kind] of ctx.spots) {
    if (kind === 1) {
      if (x >= sx - 0.3 && x <= sx + r + 0.3 && z >= sz - 0.3 && z <= sz + r + 0.3) over(out, SOIL, 0.9);
      continue;
    }
    const d = Math.hypot(x - sx, z - sz);
    if (d < r) over(out, EARTH, 0.55 * smooth(r, r * 0.4, d));
  }
  return out;
}
