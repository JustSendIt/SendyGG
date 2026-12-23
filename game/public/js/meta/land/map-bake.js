// The Sendlands' map picture, baked from the land itself (land mode): realm/citadel/terrain.js's heightAt, geo.js's
// water and regions and ground.js's colours, sampled at the picture's own resolution (1024² on a phone, 2048² on a
// computer: one real sample a pixel, 8.6 or 4.3 m), its hills shaded from those heights, the water by its depth with a
// light rim at every shore, the rifts edged, each region's border a faint line. The roads, walls and gates are drawn
// crisp over it (realm/citadel/art.js drawLines), so the bake leaves them out.
//
// The baking is a generator (bakeJob: a slice at a time, the same code everywhere) run in a module worker
// (map-bake-worker.js) so the frame never waits on it; with no worker it runs a few ms a frame on the page. The
// finished picture is kept in the browser's cache under a fingerprint of the layout (mapKey: the layout version, the
// water, the regions, the roads and paths, every site but the gathering nodes, the ground's colours and a grid of
// heights), so the next visit draws it back at once and any change to the land bakes it anew. A zoomed-in view can
// ask for its own window baked finer (requestViewMap: the worker only).
//
//   bakeJob(x0, z0, spanX, spanZ, w, h, sliceMs = Infinity, clock)   → generator; its value { rgba, w, h }
//   mapKey(size)                       the layout's fingerprint for a picture `size` wide
//   requestLandMap(size)               → Promise<{ img, w, h, key, from, ms }> (img: an ImageBitmap or a canvas)
//   requestViewMap({ x0, z0, span, size })   → Promise<{ img, w, h, x0, z0, span } | null> (null: superseded, or no worker)
//   stopBaking()                       the land's dispose: the worker ends, every request waiting on it settles (a
//                                      land picture as null, never baked: the next visit asks afresh), page bakes stop
import * as G from "../../../realm/citadel/geo.js";
import { heightAt, waterLevelAt, SEA_Y, VOID_Y } from "../../../realm/citadel/terrain.js";
import { groundColor, pieceContext, REGION_GROUND, FIELDS } from "../../../realm/citadel/ground.js";
import { smooth } from "../../helpers.js";

/** Bump when the bake's look changes (the fingerprint can't see this file). */
export const BAKE_V = 1;
const [W, H] = G.LAND.size;
export const LAND_SIZE = [W, H];

/* ---------- colours ---------- */
// linear 0..1 → an sRGB byte (a table: the bake asks it millions of times)
const LUT = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) { const v = i / 4096; LUT[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }
const toS = (v) => LUT[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0];
// the water by its depth (sRGB): shallow (lo) to deep (hi) over `deep` metres
const WATER = {
  sea: { lo: [72, 172, 222], hi: [18, 58, 142], deep: 24 },
  lake: { lo: [92, 192, 238], hi: [26, 92, 186], deep: 8 },
  pond: { lo: [92, 192, 238], hi: [34, 108, 196], deep: 3 },
  river: { lo: [104, 200, 238], hi: [38, 116, 200], deep: 2.6 },
  oasis: { lo: [86, 226, 214], hi: [24, 142, 164], deep: 3 },
  bog: { lo: [104, 118, 64], hi: [62, 76, 42], deep: 0.8 },
  lava: { lo: [255, 168, 60], hi: [255, 96, 32], deep: 2 },
};
const WATER_KIND = [null, "sea", "lake", "pond", "river", "oasis", "bog", "lava"];
const WI = Object.fromEntries(WATER_KIND.map((k, i) => [k, i]));
const FOAM = [228, 246, 255], ASH = [52, 26, 30], MUD = [74, 62, 40], RIFT_RIM = [180, 90, 255], CRUST = [58, 20, 24];
const REGION_IX = new Map(G.REGIONS.map((r, i) => [r.id, i + 1]));

/**
 * The picture of [x0, x0 + spanX] × [z0, z0 + spanZ] at w × h pixels (each pixel's middle sampled): a generator that
 * yields whenever `sliceMs` has gone by, its value { rgba: Uint8ClampedArray (w × h × 4), w, h }.
 */
export function* bakeJob(x0, z0, spanX, spanZ, w, h, sliceMs = Infinity, clock = () => performance.now()) {
  const sx = spanX / w, sz = spanZ / h, m = w + 2;
  const px = (i) => x0 + (i + 0.5) * sx, pz = (j) => z0 + (j + 0.5) * sz;
  // 1. heights, a pixel's border all round (for the shading at the edges)
  const hts = new Float32Array(m * (h + 2));
  let t0 = clock();
  for (let j = -1; j <= h; j++) {
    const z = pz(j), row = (j + 1) * m + 1;
    for (let i = -1; i <= w; i++) {
      hts[row + i] = heightAt(px(i), z);
      if ((i & 127) === 127 && clock() - t0 > sliceMs) { yield; t0 = clock(); } // (a slice can end mid-row)
    }
  }
  // 2. the water and the region under each pixel
  const wet = new Uint8Array(w * h), reg = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const z = pz(j);
    for (let i = 0; i < w; i++) {
      const x = px(i), k = j * w + i, wk = G.waterAt(x, z);
      wet[k] = wk ? WI[wk] ?? WI.lake : 0;
      reg[k] = REGION_IX.get(G.regionAt(x, z)) ?? 0;
      if ((i & 255) === 255 && clock() - t0 > sliceMs) { yield; t0 = clock(); }
    }
  }
  // 3. the colours: the ground (ground.js, the roads left to the lines drawn over it), its hills shaded from the
  // north-west, the water by its depth, the shores, the rifts' rims, the regions' borders
  const rgba = new Uint8ClampedArray(w * h * 4), c = [0, 0, 0], B = 32; // (B: pixels a side per ground.js context)
  const ctxs = new Map();
  const ctxAt = (i, j) => {
    const bi = (i / B) | 0, bj = (j / B) | 0, key = bj * 4096 + bi;
    let o = ctxs.get(key);
    if (!o) ctxs.set(key, (o = { ...pieceContext(x0 + bi * B * sx, z0 + bj * B * sz, Math.max(B * sx, B * sz)), roads: false }));
    return o;
  };
  const dryAt = (i, j) => i < 0 || j < 0 || i >= w || j >= h || !wet[j * w + i];
  for (let j = 0; j < h; j++) {
    const z = pz(j);
    if (j % B === 0) ctxs.clear(); // (a row of contexts at a time)
    for (let i = 0; i < w; i++) {
      if ((i & 127) === 127 && clock() - t0 > sliceMs) { yield; t0 = clock(); }
      const x = px(i), k = j * w + i, o = k * 4, hk = (j + 1) * m + i + 1, hh = hts[hk];
      const gx = (hts[hk + 1] - hts[hk - 1]) / (2 * sx), gz = (hts[hk + m] - hts[hk - m]) / (2 * sz);
      const wk = wet[k];
      if (wk) {
        const kind = WATER_KIND[wk], st = WATER[kind];
        const level = kind === "sea" ? SEA_Y : waterLevelAt(x, z) ?? SEA_Y;
        const t = smooth(0, st.deep, level - hh);
        let r = st.lo[0] + (st.hi[0] - st.lo[0]) * t, g = st.lo[1] + (st.hi[1] - st.lo[1]) * t, b = st.lo[2] + (st.hi[2] - st.lo[2]) * t;
        if (kind === "lava" && G.noise(x, z, 18, 41) > 0.56) (r = r * 0.4 + CRUST[0] * 0.6), (g = g * 0.4 + CRUST[1] * 0.6), (b = b * 0.4 + CRUST[2] * 0.6);
        const shore = !dryAt(i - 1, j) && !dryAt(i + 1, j) && !dryAt(i, j - 1) && !dryAt(i, j + 1) ? 0 : 1;
        if (shore) {
          const f = kind === "lava" ? ASH : kind === "bog" ? MUD : FOAM, a = kind === "lava" || kind === "bog" ? 0.5 : 0.55;
          r += (f[0] - r) * a; g += (f[1] - g) * a; b += (f[2] - b) * a;
        }
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
        continue;
      }
      // the ground: its colour, the bank's sand where water is a pixel or two off, the hills' light
      let bank = 0;
      if (sx < 12) for (let dj = -1; dj <= 1 && bank < 1; dj++) for (let di = -1; di <= 1; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < w && jj < h && wet[jj * w + ii] && wet[jj * w + ii] !== WI.lava) { bank = 1; break; } }
      const ny = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      groundColor(x, z, hh, 1 - ny, bank, null, ctxAt(i, j), c);
      let shade = 1 + 0.42 * Math.tanh((gz - gx) * 0.62);
      if (hh < VOID_Y + 50) { // a rift: no ground, a glowing rim
        const rim = hts[hk - 1] >= VOID_Y + 50 || hts[hk + 1] >= VOID_Y + 50 || hts[hk - m] >= VOID_Y + 50 || hts[hk + m] >= VOID_Y + 50;
        if (rim) { rgba[o] = RIFT_RIM[0]; rgba[o + 1] = RIFT_RIM[1]; rgba[o + 2] = RIFT_RIM[2]; rgba[o + 3] = 255; continue; }
        shade = 1;
      }
      // a region's border: a faint line along it (only where both sides are land)
      const rk = reg[k];
      if ((i + 1 < w && reg[k + 1] !== rk && !wet[k + 1]) || (j + 1 < h && reg[k + w] !== rk && !wet[k + w])) shade *= 0.8;
      rgba[o] = toS(c[0] * shade); rgba[o + 1] = toS(c[1] * shade); rgba[o + 2] = toS(c[2] * shade); rgba[o + 3] = 255;
    }
    if (clock() - t0 > sliceMs) { yield; t0 = clock(); }
  }
  return { rgba, w, h };
}

/** FNV-1a of a string, base 36. */
function fnv(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
/** The layout's fingerprint for a picture `size` wide: anything that changes the picture changes it. */
export function mapKey(size) {
  const parts = [BAKE_V, G.LAYOUT, size, G.LAND, G.LAKES, G.RIVERS, G.RIFTS, G.ISLES, G.REGIONS, G.ROADS, REGION_GROUND, FIELDS]; // (the roads and paths flatten the ground they run on)
  for (const [kind, list] of Object.entries(G.SITES)) if (kind !== "nodes" && Array.isArray(list)) parts.push(kind, list.map((s) => [s.id, s.x, s.y, s.r ?? 0, s.w ?? 0]));
  const hs = [];
  for (let j = 0; j <= 32; j++) for (let i = 0; i <= 32; i++) hs.push(Math.round(heightAt((i / 32) * W, (j / 32) * H) * 10));
  parts.push(hs);
  return `${G.LAYOUT}-${size}-${fnv(JSON.stringify(parts))}`;
}

/* ---------- on the page: the worker, the cache, the fallback ---------- */
let worker = null, broken = false, seq = 0, idleT = 0, gen = 0; // gen: bumped by stopBaking (a page bake under way stops)
const waiting = new Map(); // request id → resolve
const lands = new Map(); // size → Promise (one bake per page session; one still under way goes with stopBaking)
const settled = new WeakSet(); // the lands' promises that have answered
let viewSeq = 0;
/** Every request waiting on the worker answers `why` now. */
function settleAll(why) {
  for (const done of waiting.values()) done({ ok: false, error: why });
  waiting.clear();
}
function getWorker() {
  if (worker || broken || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./map-bake-worker.js", import.meta.url), { type: "module", name: "sendlands-map" });
  } catch {
    broken = true;
    return null;
  }
  worker.onmessage = ({ data }) => {
    const done = waiting.get(data?.id);
    waiting.delete(data?.id);
    done?.(data);
    idle();
  };
  worker.onerror = (e) => {
    e?.preventDefault?.();
    broken = true; // (an old browser without module workers: the page bakes it instead)
    settleAll("worker");
    endWorker();
  };
  return worker;
}
/** The worker goes once it has had nothing to do for a while (a module's memory back on a phone). */
function idle() {
  clearTimeout(idleT);
  if (!waiting.size) idleT = setTimeout(() => !waiting.size && endWorker(), 25000);
}
function ask(msg) {
  const w = getWorker();
  if (!w) return Promise.resolve({ ok: false, error: "no worker" });
  const id = ++seq;
  clearTimeout(idleT);
  return new Promise((res) => {
    waiting.set(id, res);
    try { w.postMessage({ ...msg, id }); } catch (e) { waiting.delete(id); res({ ok: false, error: String(e) }); }
  });
}
function endWorker() {
  clearTimeout(idleT);
  worker?.terminate();
  worker = null;
}
/** The land's gone: the worker ends, everything waiting on it settles, a bake on the page stops, and a land picture
 *  that never came isn't kept (the next visit asks again; one that came stays: it's the same land). */
export function stopBaking() {
  gen++;
  viewSeq++; // (a finer window on its way is superseded)
  settleAll("stopped");
  for (const [size, p] of lands) if (!settled.has(p)) lands.delete(size);
  endWorker();
}
/** Pixels → something drawImage takes (an ImageBitmap where the browser makes one, else a canvas). */
async function toImage(rgba, w, h) {
  const data = new ImageData(rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba), w, h);
  try { if (typeof createImageBitmap === "function") return await createImageBitmap(data); } catch {}
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  cv.getContext("2d").putImageData(data, 0, 0);
  return cv;
}
/** A job run on the page a few ms a frame (no worker); null if stopBaking comes first. */
function onPage(job, ms = 3) {
  const mine = gen;
  return new Promise((res, rej) => {
    const tick = () => {
      if (mine !== gen) return res(null);
      const until = performance.now() + ms;
      try {
        while (performance.now() < until) {
          const r = job.next();
          if (r.done) return res(r.value);
        }
      } catch (e) { return rej(e); }
      (document.hidden ? setTimeout : requestAnimationFrame)(tick);
    };
    tick();
  });
}
/** The whole land's picture `size` wide: from the cache, the worker, or (no worker) baked on the page at 1024. */
/** The whole land's picture `size` wide: from the cache, the worker, or (no worker) baked on the page at 1024. Null when
 *  the land went (stopBaking) before it came. */
export function requestLandMap(size = 1024) {
  if (lands.has(size)) return lands.get(size);
  const t0 = performance.now();
  const p = (async () => {
    const r = await ask({ kind: "land", size });
    if (r.ok) return { img: r.bmp ?? (await toImage(r.rgba, r.w, r.h)), w: r.w, h: r.h, key: r.key, from: r.from, ms: Math.round(performance.now() - t0), workerMs: r.ms };
    if (r.error === "stopped") return null;
    const n = Math.min(size, 1024), out = await onPage(bakeJob(0, 0, W, H, n, n, 2.5), 3);
    return out ? { img: await toImage(out.rgba, n, n), w: n, h: n, key: null, from: "page", ms: Math.round(performance.now() - t0) } : null;
  })();
  lands.set(size, p);
  p.then((r) => (r ? settled.add(p) : lands.get(size) === p && lands.delete(size)), () => lands.get(size) === p && lands.delete(size));
  return p;
}
/** A window of the land baked finer (a zoomed-in map): the latest asked wins; null when superseded or there's no worker. */
export async function requestViewMap({ x0, z0, span, size = 512 }) {
  const mine = ++viewSeq;
  if (broken) return null;
  const r = await ask({ kind: "view", x0, z0, span, size });
  if (!r.ok) return null;
  if (mine !== viewSeq) return void r.bmp?.close?.(), null; // (superseded: its picture goes now, not at the next GC)
  const img = r.bmp ?? (await toImage(r.rgba, r.w, r.h));
  if (mine !== viewSeq) return void img.close?.(), null;
  return { img, w: r.w, h: r.h, x0, z0, span };
}
