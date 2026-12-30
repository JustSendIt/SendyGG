// The deep sea (UNIVERSE.md §4 "The sea"): how far the floor sinks past the islands' shelf, and when a swimmer's scuba
// gear goes on. Pure maths (no three.js, no DOM): the tests run it in Node, and ocean.js builds its seabed from it.
//
// Near every island the sand stays on the shelf (about -21, where the reefs, kelp and sea folk are). Past `shelf` m out
// it drops away over `slope` m to the deep floor (about -120, its own long hills), and well before the ring of
// mountains' shore (`ringIn`..`ringOut` m from the world's middle) it climbs back up to the shelf, so the mountains'
// drowned feet meet the sand as they always have. Channels between islands closer than about 60 m stay shallow.
import { SEABED_Y, WATER_Y, seabedAt } from "../waves.js";
import { clamp, smooth } from "../../helpers.js";
import { atOnce } from "../../engine/breath.js";

export const DEEP = {
  shelf: 30, // m out from an island's edge: the shelf ends
  slope: 140, // m over which it drops to the deep floor
  floor: -120, // the deep floor's level (give or take its hills): about 118 m under the surface
  ringIn: 420, // m from the world's middle: the floor starts back up to the shelf ...
  ringOut: 550, // ... and is there by the mountains' shore (ski/index.js: 560)
  res: 4, // m per cell of the distance map
  blur: 2, // passes of a 3×3 blur over the deepness, so the slope has no creases
};

/** 0 on the islands' shelf, 1 out in the deep: `off` m from the nearest island, `r` m from the world's middle. */
export function deepK(off, r) {
  return smooth(DEEP.shelf, DEEP.shelf + DEEP.slope, off) * (1 - smooth(DEEP.ringIn, DEEP.ringOut, r));
}

/** The floor at (x, z) for a deepness k (0..1): the shelf's dunes, sinking to the deep floor's long, rolling hills. */
export function floorAt(x, z, k) {
  const b = seabedAt(x, z);
  if (k <= 0) return b;
  const hills = 6 * Math.sin(x * 0.012 + 1.3 * Math.sin(z * 0.009)) * Math.cos(z * 0.014 - 0.7) + 2.5 * Math.sin(x * 0.031 - z * 0.027);
  return b + (DEEP.floor - SEABED_Y + hills) * k;
}

/**
 * The deep sea's map over box [x0, z0, x1, z1]: how far each spot is from the nearest island (a chamfer distance on a
 * `res` m grid; island(x, z) says land) and how deep the floor is there. centre: the world's middle (the mountains' ring).
 * Returns { offAt(x, z), kAt(x, z), bedAt(x, z), depthAt(x, z) } (depth: m from the sea's rest level down to the floor).
 */
export const deepMap = (...a) => atOnce(deepSteps(...a));
/** The same a step at a time (engine/breath.js inSteps()). */
export function* deepSteps([x0, z0, x1, z1], island, centre = [(x0 + x1) / 2, (z0 + z1) / 2], res = DEEP.res) {
  const w = Math.ceil((x1 - x0) / res) + 1, h = Math.ceil((z1 - z0) / res) + 1, n = w * h;
  const d = new Float32Array(n);
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) d[k] = island(x0 + i * res, z0 + j * res) ? 0 : 1e9;
  yield;
  const a = res, b = res * Math.SQRT2;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - w] + a);
        if (i > 0) v = Math.min(v, d[k - w - 1] + b);
        if (i < w - 1) v = Math.min(v, d[k - w + 1] + b);
      }
      d[k] = v;
    }
  for (let j = h - 1; j >= 0; j--)
    for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      let v = d[k];
      if (i < w - 1) v = Math.min(v, d[k + 1] + a);
      if (j < h - 1) {
        v = Math.min(v, d[k + w] + a);
        if (i < w - 1) v = Math.min(v, d[k + w + 1] + b);
        if (i > 0) v = Math.min(v, d[k + w - 1] + b);
      }
      d[k] = v;
    }
  yield;
  // the deepness, blurred a little (where two islands' slopes meet, the crease between them softens)
  let kk = new Float32Array(n);
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) kk[k] = deepK(Math.min(d[k], 1e4), Math.hypot(x0 + i * res - centre[0], z0 + j * res - centre[1]));
  for (let p = 0; p < DEEP.blur; p++) {
    yield;
    const o = new Float32Array(n);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        let s = 0, c = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
            s += kk[jj * w + ii];
            c++;
          }
        o[j * w + i] = s / c;
      }
    kk = o;
  }
  // (on the land itself, and in the first cells off it, the shelf: no blur reaches up into the islands' rock)
  for (let k = 0; k < n; k++) if (d[k] < DEEP.shelf * 0.5) kk[k] = 0;
  const lerp = (g, x, z) => {
    const fx = clamp((x - x0) / res, 0, w - 1.001), fz = clamp((z - z0) / res, 0, h - 1.001);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * w + i;
    const top = g[k] + (g[k + 1] - g[k]) * tx, bot = g[k + w] + (g[k + w + 1] - g[k + w]) * tx;
    return top + (bot - top) * tz;
  };
  const inBox = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const kAt = (x, z) => (inBox(x, z) ? lerp(kk, x, z) : 0);
  const bedAt = (x, z) => floorAt(x, z, kAt(x, z));
  return {
    offAt: (x, z) => lerp(d, x, z),
    kAt,
    bedAt,
    depthAt: (x, z) => WATER_Y - bedAt(x, z),
  };
}

// --- scuba: on below `on` m (the body's centre under the surface), off again above `off` m or out of the water ---------
export const SCUBA = { on: 3.2, off: 1.4 };
/** Whether the gear is on after this frame: wearing now, swimming, the body's centre `depth` m down. */
export const scubaNext = (wearing, swimming, depth) => Boolean(swimming) && (wearing ? depth > SCUBA.off : depth > SCUBA.on);
