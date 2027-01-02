// The clouds over the islands, as maths (UNIVERSE.md §4 "The sky and space", "Clouds"): where every cloud is at
// any moment, how tall it stands at any spot, and what a bounce off its top gives. Shared by the 3D client
// (clouds.js draws them and bounces you) and the server (game/meta/clouds.mjs lets a bounce's fast climb through,
// only right above a cloud), so both agree without a word over the network: a cloud's shape comes from sky.json's
// `clouds.seed` and its place from the UTC clock (a layer drifts as one, at its own speed and heading, round a
// box over the world, and fades out near the box's edge before it wraps round to the other side).
//
// Pure maths (no three.js): node tests import it.
//
//   const C = cloudsOf(skyJson);        // null when sky.json has no clouds
//   C.place(utcSeconds)                 // every cloud's centre now: c.x, c.z (its base is c.y), c.k (0..1 presence)
//   C.topAt(c, x, z)                    // the top of cloud c over (x, z) (world y), or -Infinity (none there)
//   C.hit(x, z, y0, y1)                 // feet going down from y0 to y1 over (x, z) crossed a cloud's top: { c, top } or null
//   C.below(x, z, y)                    // the highest cloud top under y at (x, z), or -Infinity
//   C.zone(p, pad)                      // the cloud whose bounce zone holds the feet at p (the server's rule), or null
//   bounceSpeed(B, fallH, held, pound)  // the speed a bounce sends you up at
import { smooth, lerp, mulberry as rng } from "../helpers.js";
export { rng };

const TAU = Math.PI * 2;
const span = (r, [a, b]) => lerp(a, b, r());
const wrap = (v, lo, w) => lo + (((v - lo) % w) + w) % w;

/**
 * The speed (m/s up) a bounce gives after a fall of fallH metres onto a cloud: keep × the speed that climbs that
 * high again (so a bounce left alone comes back a little lower each time), + pump with jump held at the touchdown,
 * + pound after a ground-pound; never under min (a cloud always throws you) or over max, nor higher than `room` m (the
 * client keeps a bounce under the edge of space, where every bounce would take you to space and back).
 */
export function bounceSpeed(B, fallH, held = false, pound = false, gravity = 26, room = Infinity) {
  const v = B.keep * Math.sqrt(2 * gravity * Math.max(0, fallH)) + (held ? B.pump : 0) + (pound ? B.pound : 0);
  return Math.max(B.min, Math.min(B.max, Math.sqrt(2 * gravity * Math.max(1, room)), v));
}
/** How high a bounce at v m/s climbs under gravity g (m). */
export const apexOf = (v, gravity = 26) => (v * v) / (2 * gravity);

/**
 * One cloud's shape from its stream: an elliptic dome (radii rx, rz, height h over its flat base) with a few towers
 * (sub-domes) on top, the cumulus look. Its top over a spot is the highest of them.
 */
function shapeOf(r, L, id) {
  const w = span(r, L.w);
  const rx = w / 2, rz = (w / 2) * lerp(0.62, 0.9, r());
  const h = w * span(r, L.h);
  const bumps = [];
  const nb = 2 + Math.floor(r() * 3);
  for (let i = 0; i < nb; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * 0.5;
    const br = Math.min(rx, rz) * lerp(0.36, 0.58, r());
    bumps.push({ x: Math.cos(a) * d * rx, z: Math.sin(a) * d * rz, r: br, h: h * lerp(0.82, 1.22, r()) });
  }
  const hMax = Math.max(h, ...bumps.map((b) => b.h));
  return { id, layer: L.id, rx, rz, h, hMax, bumps, seed: Math.floor(r() * 4294967296) };
}

/** The height of cloud c's top over its base at (lx, lz) from its centre (m), or -1 outside it. */
export function domeAt(c, lx, lz) {
  const q = (lx / c.rx) ** 2 + (lz / c.rz) ** 2;
  let h = q < 1 ? c.h * Math.pow(1 - q, 0.55) : -1;
  for (const b of c.bumps) {
    const qb = ((lx - b.x) / b.r) ** 2 + ((lz - b.z) / b.r) ** 2;
    if (qb < 1 && q < 1) h = Math.max(h, b.h * Math.pow(1 - qb, 0.5));
  }
  return h;
}

/**
 * The clouds of sky.json (`clouds`), or null. Layers place their clouds once (seeded, never closer than their widths
 * on the box's torus, so a layer, drifting as one, never merges two), then place(t) moves them all.
 */
export function cloudsOf(doc) {
  const D = doc?.clouds;
  if (!D?.layers?.length) return null;
  const [x0, z0, x1, z1] = D.box;
  const W = x1 - x0, H = z1 - z0;
  const pads = (doc.pads?.list ?? []).map((p) => [p.p[0], p.p[2]]);
  const r = rng(D.seed);
  const list = [];
  for (const L of D.layers) {
    const placed = [];
    for (let i = 0; i < L.n; i++) {
      const c = shapeOf(r, L, `${L.id}${i}`);
      c.y = Math.round(span(r, L.y) * 10) / 10;
      c.speed = L.speed;
      c.dx = Math.cos(L.heading);
      c.dz = Math.sin(L.heading);
      // a spot in the box clear of the layer's other clouds (on the torus: the box wraps)
      let best = null, bestGap = -Infinity;
      for (let k = 0; k < 40; k++) {
        const px = x0 + r() * W, pz = z0 + r() * H;
        let gap = Infinity;
        for (const o of placed) {
          const ddx = Math.abs(px - o.bx), ddz = Math.abs(pz - o.bz);
          gap = Math.min(gap, Math.hypot(Math.min(ddx, W - ddx), Math.min(ddz, H - ddz)) - Math.max(c.rx, c.rz) - Math.max(o.rx, o.rz));
        }
        if (gap > bestGap) (bestGap = gap), (best = [px, pz]);
        if (gap > 30) break;
      }
      c.bx = best[0];
      c.bz = best[1];
      c.x = c.bx;
      c.z = c.bz;
      c.k = 1;
      c.t = 0;
      placed.push(c);
      list.push(c);
    }
  }
  const B = D.bounce;
  const edge = B.edge ?? 0.25;

  /** The cloud's presence at (x, z): 1 inside the box, fading to 0 over `fade` m to its edge. */
  const presence = (x, z) => smooth(0, D.fade, Math.min(x - x0, x1 - x, z - z0, z1 - z));
  /** 0 on a launch pad's column (its flight path to space stays clear), 1 from `clear` + 8 m out. */
  const padClear = (x, z) => {
    let d = Infinity;
    for (const p of pads) d = Math.min(d, Math.hypot(x - p[0], z - p[1]));
    return smooth(D.clear, D.clear + 8, d);
  };
  /** Nothing within r m of (x, z) is anywhere near a pad's column: padClear is 1 all over it. */
  const padFree = (x, z, r) => {
    for (const p of pads) if (Math.hypot(x - p[0], z - p[1]) < D.clear + 8 + r) return false;
    return true;
  };
  const C = {
    doc: D,
    list,
    bounce: B,
    box: D.box,
    pads,
    presence,
    padClear,
    padFree,
    t: 0,
    /** Moves every cloud to UTC second t (allocates nothing). */
    place(t) {
      C.t = t;
      for (const c of list) {
        c.t = t;
        c.x = wrap(c.bx + c.dx * c.speed * t, x0, W);
        c.z = wrap(c.bz + c.dz * c.speed * t, z0, H);
        c.k = presence(c.x, c.z);
      }
      return list;
    },
    /** Cloud c's top over world (x, z) as it stands now (world y), or -Infinity: none there, a wispy edge, a pad's column. */
    topAt(c, x, z) {
      if (c.k < 0.5) return -Infinity;
      const h = domeAt(c, x - c.x, z - c.z);
      if (h < c.h * edge) return -Infinity;
      if (padClear(x, z) < 0.5) return -Infinity;
      return c.y + h;
    },
    /** Feet going down from y0 to y1 at (x, z) crossed a cloud's top: { c, top } (the highest such), or null. */
    hit(x, z, y0, y1, out = { c: null, top: 0 }) {
      let best = null, bt = -Infinity;
      for (const c of list) {
        if (y1 > c.y + c.hMax + 0.05 || y0 < c.y - 0.05) continue;
        if (Math.abs(x - c.x) > c.rx + 1 || Math.abs(z - c.z) > c.rz + 1) continue;
        const top = C.topAt(c, x, z);
        if (top > bt && y0 >= top - 0.05 && y1 <= top) (bt = top), (best = c);
      }
      if (!best) return null;
      out.c = best;
      out.top = bt;
      return out;
    },
    /** The highest cloud top under y at (x, z), or -Infinity. */
    below(x, z, y) {
      let bt = -Infinity;
      for (const c of list) {
        if (c.y > y || Math.abs(x - c.x) > c.rx || Math.abs(z - c.z) > c.rz) continue;
        const top = C.topAt(c, x, z);
        if (top <= y + 0.05 && top > bt) bt = top;
      }
      return bt;
    },
    /**
     * The server's rule: the cloud whose bounce zone holds the feet at p, or null. The zone is the cloud's footprint
     * grown by `pad` m (a client's clock may be a few seconds off, so its clouds a little way off), from its base up to
     * `above` m over its highest top; never on a launch pad's column, never a cloud that has faded out.
     */
    zone(p, pad = 0, above = 6) {
      for (const c of list) {
        if (c.k < 0.25 || p[1] < c.y - 2 || p[1] > c.y + c.hMax + above) continue;
        const qx = (p[0] - c.x) / (c.rx + pad), qz = (p[2] - c.z) / (c.rz + pad);
        if (qx * qx + qz * qz > 1) continue;
        if (padClear(p[0], p[2]) < 0.5) continue;
        return c;
      }
      return null;
    },
  };
  return C;
}

// --- the puffs of one cloud (seeded: every player builds the same heap; only the client draws them) -------------------
/** [{ x, y, z (local, y over the base), r, ao, nx, ny, nz, sprite, turn, rank }] for cloud c. */
export function puffsOf(c) {
  const r = rng(c.seed);
  const out = [];
  const H = c.hMax, R0 = Math.min(c.rx, c.rz);
  const fits = (x, y, z, rad, k) => out.every((p) => Math.hypot(p.x - x, p.y - y, p.z - z) > (p.r + rad) * k);
  const add = (x, y, z, rad, deep = 0) => {
    // the cloud's own roundness there (a flattened dome: the sun lights its top, its base is in its own shade)
    const ny = (y - H * 0.28) / (H * 0.75), nx = x / c.rx, nz = z / c.rz;
    const l = Math.hypot(nx, ny, nz) || 1;
    const ao = Math.max(0.3, Math.min(1, 0.34 + 0.66 * ((y + rad * 0.45) / H))) * (1 - deep * 0.25);
    out.push({ x, y, z, r: rad, ao, nx: nx / l, ny: ny / l, nz: nz / l, sprite: Math.floor(r() * 4), turn: r() * Math.PI * 2, rank: 0, big: deep > 0 });
  };
  // the body: big, much-overlapping puffs filling the dome (a cloud is one soft mass, not a heap of balls)
  const big = Math.max(4.5, Math.min(13, 0.34 * H + 0.1 * R0));
  const step = big * 1.05;
  for (let gx = -c.rx + step * 0.5; gx < c.rx; gx += step)
    for (let gz = -c.rz + step * 0.5; gz < c.rz; gz += step) {
      const x = gx + (r() - 0.5) * step * 0.5, z = gz + (r() - 0.5) * step * 0.5;
      const h = domeAt(c, x, z);
      if (h < big * 0.8) continue;
      for (let y = big * 0.5; y < h - big * 0.45; y += step) add(x, Math.min(y, h - big * 0.7), z, big * (0.85 + r() * 0.3), 1);
    }
  // the cauliflower top: smaller puffs whose tops follow the dome (what you bounce on is what you see)
  const want = Math.round(Math.max(10, Math.min(30, (c.rx * c.rz) / 40)));
  for (let k = 0, n = 0; k < want * 10 && n < want; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.9;
    const x = Math.cos(a) * d * c.rx, z = Math.sin(a) * d * c.rz;
    const h = domeAt(c, x, z);
    if (h < c.h * 0.25) continue;
    const rad = (0.15 + r() * 0.1) * (H * 0.8 + R0 * 0.3) * (0.65 + 0.35 * (h / H));
    const y = Math.max(rad * 0.5, h - rad * 0.68);
    if (!fits(x, y, z, rad, 0.42)) continue;
    add(x, y, z, rad);
    n++;
  }
  // the base: wide flat puffs round the underside
  const nb = Math.round(Math.max(4, Math.min(10, (c.rx + c.rz) / 6)));
  for (let k = 0, n = 0; k < nb * 8 && n < nb; k++) {
    const a = r() * Math.PI * 2, d = 0.35 + r() * 0.5;
    const x = Math.cos(a) * d * c.rx, z = Math.sin(a) * d * c.rz;
    const rad = (0.24 + r() * 0.1) * R0;
    if (domeAt(c, x, z) < rad * 0.7) continue;
    const y = rad * 0.42;
    if (!fits(x, y, z, rad, 0.4)) continue;
    add(x, y, z, rad);
    n++;
  }
  // rank: the body and the big ones stay on low quality, the small ones go first
  const rmax = Math.max(...out.map((p) => p.r));
  for (const p of out) p.rank = p.big ? r() * 0.4 : r() * 0.55 + 0.45 * (1 - p.r / rmax);
  return out;
}
