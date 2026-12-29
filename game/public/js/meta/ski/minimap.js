// The mountains on the minimap (hud3d.js `layers`): the ring's ground as a shaded relief, sampled from the terrain itself
// (M.heightAt) a few milliseconds a frame so arriving never stalls; every area's trails in their grade's colour and its
// lifts; the world's edge (edge.js); and every peak inside the edge with a ▲. The six mountains' summits carry their
// names, the other peaks their heights, set at the text floor wherever they fit (the ones nearest you first).
//
//   const map = mountainMap(M); hud.layers.add(map); map.fill(ms) each frame until it returns true; map.peaks
import { edgeOf } from "../edge.js";
import { BEACH } from "../terrain.js";

/** The relief's grid: `step` m a sample, from `in` m out (the islands' sea inside) to `past` m beyond the edge's farthest corner. */
export const RELIEF = { step: 12, in: 560, past: 80, top: 560 };
/** A peak: the highest ground `window` m round it (inside the edge), standing `drop` m over the lowest there, and over `min` m. */
export const PEAK = { window: 96, drop: 25, min: 100 };

/** The ring's ground on a square grid round the centre, filled a few rows at a time. */
export function reliefGrid(M, E = edgeOf(...M.center), step = RELIEF.step) {
  const [cx, cz] = M.center;
  const R = Math.max(...E.pts.map(([x, z]) => Math.hypot(x - cx, z - cz))) + RELIEF.past;
  const N = Math.ceil((2 * R) / step) + 1;
  const H = new Float32Array(N * N).fill(NaN); // NaN: the islands' sea, and past R
  const IN = new Uint8Array(N * N); // 1: inside the edge; 2: inside it on a summer mountain (Sendy's Shredlands); 3: on Sendy Beach's sand
  let row = 0, col = 0;
  const grid = {
    cx, cz, R, N, step, H, IN, x0: cx - R, z0: cz - R, done: false,
    /** Samples on until `ms` have gone (all of it with none): true once the grid is whole. */
    fill(ms = Infinity) {
      const until = performance.now() + ms;
      for (; row < N; row++, col = 0) {
        const z = cz - R + row * step;
        while (col < N) {
          const i = col++, x = cx - R + i * step, r = Math.hypot(x - cx, z - cz);
          if (r < RELIEF.in || r > R) continue;
          const k = row * N + i;
          H[k] = M.heightAt(x, z);
          if (E.inside(x, z)) IN[k] = M.sandAt(x, z) > 0.5 ? 3 : M.summerAt(x, z) ? 2 : 1;
          if ((i & 15) === 15 && performance.now() > until) return false;
        }
      }
      return (grid.done = true);
    },
  };
  return grid;
}

/**
 * Every peak inside the edge, highest first: { x, z, h, name?, area? }. An area's highest is its summit and takes its
 * name (Send Summit, Neon Bowl, …); the rest are the ski field's own, between and round the areas.
 */
export function findPeaks(grid, M) {
  const { N, H, IN, step, x0, z0 } = grid, W = Math.round(PEAK.window / step);
  const out = [];
  for (let j = W; j < N - W; j++)
    for (let i = W; i < N - W; i++) {
      const k = j * N + i, h = H[k];
      if (!IN[k] || !(h > PEAK.min)) continue;
      let top = true, lo = h;
      for (let b = -W; b <= W && top; b++)
        for (let a = -W; a <= W; a++) {
          const q = k + b * N + a;
          if (!IN[q]) continue;
          const v = H[q];
          // (on a level top the first sample keeps it, so a plateau is one peak)
          if (v > h || (v === h && q < k)) {
            top = false;
            break;
          }
          if (v < lo) lo = v;
        }
      if (top && h - lo >= PEAK.drop) out.push({ x: x0 + i * step, z: z0 + j * step, h: Math.round(h) });
    }
  out.sort((p, q) => q.h - p.h);
  const named = new Set();
  for (const p of out) {
    const A = M.areaAt(p.x, p.z);
    if (A && !named.has(A.id)) named.add(A.id), Object.assign(p, { name: A.name, area: A.id });
  }
  return out;
}

// the relief's colours by height (0 at the sea, 1 at RELIEF.top): snow on the ski field, dirt and grass on a summer mountain
const SNOW = [[0, [74, 61, 120]], [0.22, [134, 120, 192]], [0.55, [207, 198, 242]], [1, [255, 255, 255]]];
const SUMMER = [[0, [44, 74, 44]], [0.3, [79, 122, 58]], [0.7, [143, 122, 79]], [1, [200, 180, 138]]];
const SAND = [236, 214, 164]; // (Sendy Beach: the ring of sand round the mountains' foot, from the water's edge)
function ramp(stops, t, out) {
  let i = 1;
  while (i < stops.length - 1 && t > stops[i][0]) i++;
  const [t0, a] = stops[i - 1], [t1, b] = stops[i], k = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  for (let c = 0; c < 3; c++) out[c] = a[c] + (b[c] - a[c]) * k;
  return out;
}

/** The grid drawn as a picture, a pixel a sample: lit from the north-west, dimmed past the edge, clear over the sea. */
export function reliefImage(grid) {
  const { N, H, IN, step } = grid;
  const cvs = document.createElement("canvas");
  cvs.width = cvs.height = N;
  const g = cvs.getContext("2d");
  const img = g.createImageData(N, N), d = img.data, rgb = [0, 0, 0];
  const L = [-0.55, 0.64, -0.55]; // (toward the light: up the map and left, and up)
  const hAt = (k, f) => (Number.isNaN(H[k]) ? f : H[k]);
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++) {
      const k = j * N + i, h = H[k], sand = IN[k] === 3 && h > BEACH.water;
      if (!(h > 0.3) && !sand) continue;
      const hx = hAt(k + 1, h) - hAt(k - 1, h), hz = hAt(k + N, h) - hAt(k - N, h);
      const nx = -hx, ny = 2 * step, nz = -hz, nl = Math.hypot(nx, ny, nz);
      const lit = Math.max(0.42, Math.min(1.18, 0.35 + 0.85 * ((nx * L[0] + ny * L[1] + nz * L[2]) / nl)));
      if (sand) (rgb[0] = SAND[0]), (rgb[1] = SAND[1]), (rgb[2] = SAND[2]);
      else ramp(IN[k] === 2 ? SUMMER : SNOW, Math.min(1, h / RELIEF.top), rgb);
      const dim = IN[k] ? 1 : 0.42; // past the edge: the far sides nobody reaches
      d[k * 4] = Math.min(255, rgb[0] * lit * dim);
      d[k * 4 + 1] = Math.min(255, rgb[1] * lit * dim);
      d[k * 4 + 2] = Math.min(255, rgb[2] * lit * dim);
      d[k * 4 + 3] = sand ? 255 : 255 * Math.min(1, h / 3); // (the shore fades in; the beach is all there)
    }
  g.putImageData(img, 0, 0);
  return cvs;
}

/** The minimap's layer for the mountains (hud3d.js `layers.add`). */
export function mountainMap(M) {
  const E = edgeOf(...M.center);
  const grid = reliefGrid(M, E);
  let image = null, peaks = [];
  const byArea = new Map(M.areas.map((A) => [A.id, A]));
  // the trails and lifts in world (x, z), once
  const trails = M.areas.flatMap((A) => A.trails.map((T) => ({ pts: T.line.map(([a, d]) => A.toWorld(a, d)), w: T.w, color: T.kindInfo?.color ?? "#ffffff" })));
  const lifts = M.lifts.map((L) => {
    const A = byArea.get(L.area);
    return { a: A.toWorld(...L.base), b: A.toWorld(...L.top), color: L.color ?? "#ffffff" };
  });
  const placed = [];
  return {
    get peaks() {
      return peaks;
    },
    get ready() {
      return Boolean(image);
    },
    /** Samples the ground for `ms` (call it each frame): true once the relief and the peaks are in. */
    fill(ms = 4) {
      if (image) return true;
      if (!grid.fill(ms)) return false;
      peaks = findPeaks(grid, M);
      image = reliefImage(grid);
      return true;
    },
    // under the Send Moon: the relief, the trails, the lifts, the edge
    ground(g, v) {
      const { ppm, dpr } = v;
      if (image) {
        const s = grid.step * ppm;
        g.save();
        g.imageSmoothingEnabled = true;
        g.setTransform(s, 0, 0, s, v.x(grid.x0 - grid.step / 2), v.y(grid.z0 - grid.step / 2));
        g.drawImage(image, 0, 0);
        g.restore();
      }
      g.lineCap = g.lineJoin = "round";
      for (const T of trails) {
        g.strokeStyle = T.color;
        g.lineWidth = Math.max(1.4 * dpr, T.w * ppm * 0.6);
        g.beginPath();
        T.pts.forEach(([x, z], i) => (i ? g.lineTo(v.x(x), v.y(z)) : g.moveTo(v.x(x), v.y(z))));
        g.stroke();
      }
      g.setLineDash([3 * dpr, 2.5 * dpr]);
      g.lineWidth = 1.6 * dpr;
      for (const L of lifts) {
        g.strokeStyle = L.color;
        g.beginPath();
        g.moveTo(v.x(L.a[0]), v.y(L.a[1]));
        g.lineTo(v.x(L.b[0]), v.y(L.b[1]));
        g.stroke();
      }
      // the world's edge
      g.setLineDash([5 * dpr, 4 * dpr]);
      g.strokeStyle = "rgba(244, 246, 240, 0.85)";
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      E.pts.forEach(([x, z], i) => (i ? g.lineTo(v.x(x), v.y(z)) : g.moveTo(v.x(x), v.y(z))));
      g.closePath();
      g.stroke();
      g.setLineDash([]);
    },
    // over everything but you: the peaks, and the labels that fit (a summit's name, a peak's height)
    labels(g, v) {
      if (!peaks.length) return;
      const { S, dpr, keepOut } = v, c = S / 2, rim = c * 0.86;
      const pts = [];
      for (const p of peaks) {
        const x = v.x(p.x), y = v.y(p.z);
        if (Math.hypot(x - c, y - c) > c - 4 * dpr) continue;
        pts.push({ p, x, y, d: Math.hypot(p.x - v.you.x, p.z - v.you.z) });
        const r = (p.name ? 5.5 : 4) * dpr;
        g.beginPath();
        g.moveTo(x, y - r);
        g.lineTo(x + r * 0.95, y + r * 0.7);
        g.lineTo(x - r * 0.95, y + r * 0.7);
        g.closePath();
        g.fillStyle = p.name ? "#fff4dc" : "#e9e4ff";
        g.strokeStyle = p.name ? "#141a12" : "rgba(31, 18, 56, 0.9)";
        g.lineWidth = 1.6 * dpr;
        g.stroke();
        g.fill();
      }
      // the labels: the summits first, then the nearest peaks, each where it fits (inside the circle, clear of the rest)
      placed.length = 0;
      placed.push(...keepOut, [c - 12 * dpr, c - 12 * dpr, c + 12 * dpr, c + 12 * dpr]); // (and clear of you)
      g.font = v.font;
      g.textBaseline = "middle";
      const fh = v.fontPx, pad = 0.35 * fh;
      pts.sort((a, b) => Boolean(b.p.name) - Boolean(a.p.name) || a.d - b.d);
      for (const q of pts) {
        const text = q.p.name ?? `${q.p.h} m`, w = g.measureText(text).width + pad * 2, h = fh * 1.2;
        for (const [ox, oy] of [[-w / 2, -h - 5 * dpr], [7 * dpr, -h / 2], [-w - 7 * dpr, -h / 2], [-w / 2, 5 * dpr]]) {
          const box = [q.x + ox, q.y + oy, q.x + ox + w, q.y + oy + h];
          const corners = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]];
          if (corners.some(([x, y]) => Math.hypot(x - c, y - c) > rim)) continue;
          if (placed.some((o) => box[0] < o[2] && o[0] < box[2] && box[1] < o[3] && o[1] < box[3])) continue;
          placed.push(box);
          g.fillStyle = "rgba(5, 3, 14, 0.82)";
          g.beginPath();
          g.roundRect(box[0], box[1], w, h, h / 2);
          g.fill();
          g.fillStyle = q.p.name ? "#ffffff" : "#d8d0f4";
          g.fillText(text, box[0] + pad, box[1] + h / 2 + dpr * 0.5);
          break;
        }
      }
    },
  };
}
