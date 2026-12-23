// The minimap's frame (hud3d.js). The islands' bounds alone leave the Send Moon
// (sky.json, a kilometre north of the western pass) outside the map. The square
// grows to take in the moon's disc, and the view — still centred on you — widens
// until that disc sits inside the circle, then tightens again as you fly up to it.
// A player's zoom (the wheel, a pinch, or +/−) divides that radius: 1 keeps this
// framing, higher looks closer, lower looks farther.

/** How far inside the circle's rim the moon's disc must stay (1 is the rim). */
export const MAP_INSET = 0.86;
/** Metres of margin around the islands-and-moon box, so the disc is not flush with the square. */
export const MAP_PAD = 48;

/** The Send Moon's disc on the ground plane, or null when sky.json has none. */
export function moonDisc(moon) {
  const p = moon?.p;
  const r = Number(moon?.r);
  if (!Array.isArray(p) || p.length < 3 || !(r > 0) || !Number.isFinite(p[0]) || !Number.isFinite(p[2])) return null;
  return { x: p[0], z: p[2], r };
}

/**
 * The disc the minimap's square must hold: the moon's own, or, when it goes round the world (sky.json
 * `moon.orbit`, moonorbit.js), the whole round it sweeps (the moon is drawn where it is now, the square holds
 * everywhere it goes).
 */
export function orbitDisc(moon) {
  const disc = moonDisc(moon);
  const c = moon?.orbit?.c;
  if (!disc || !Array.isArray(c)) return disc;
  return { x: c[0], z: c[1], r: Math.hypot(moon.p[0] - c[0], moon.p[2] - c[1]) + disc.r };
}

/**
 * The minimap's square, in world metres: `{ cx, cz, span }`.
 * Without a moon it is the islands' bounds plus 20 m, as the map always was.
 * With one, the square holds the islands and the whole disc, plus MAP_PAD.
 */
export function mapSpan(bounds, disc, pad = MAP_PAD) {
  const [x0, z0, x1, z1] = bounds;
  if (!disc) {
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, span: Math.max(x1 - x0, z1 - z0) + 20 };
  }
  const ax = Math.min(x0, disc.x - disc.r) - pad;
  const az = Math.min(z0, disc.z - disc.r) - pad;
  const bx = Math.max(x1, disc.x + disc.r) + pad;
  const bz = Math.max(z1, disc.z + disc.r) + pad;
  return { cx: (ax + bx) / 2, cz: (az + bz) / 2, span: Math.max(bx - ax, bz - az) };
}

/** True when the disc lies inside the square (the base picture), not clipped at its edge. */
export function discInSquare(disc, frame) {
  const h = frame.span / 2;
  return disc.x - disc.r >= frame.cx - h && disc.x + disc.r <= frame.cx + h && disc.z - disc.r >= frame.cz - h && disc.z + disc.r <= frame.cz + h;
}

/**
 * Metres from you to the rim of the minimap's circle.
 * Wide enough that the moon's far edge stays at MAP_INSET of the way to the rim,
 * and never tighter than the islands' close view (the old 2.2× on the island span).
 */
export function viewRadius(px, pz, disc, islandSpan, inset = MAP_INSET) {
  const close = islandSpan / (2 * 2.2);
  if (!disc) return close;
  const need = Math.hypot(px - disc.x, pz - disc.z) + disc.r;
  return Math.max(close, need / inset);
}

/** The player's zoom. 1 keeps viewRadius. Higher looks closer. */
export const MAP_ZOOM_MIN = 0.5;
export const MAP_ZOOM_MAX = 12;
/** One +/− press, and about one wheel notch (MAP_ZOOM_WHEEL pixels). */
export const MAP_ZOOM_STEP = 1.4;
export const MAP_ZOOM_WHEEL = 100;

/** A finite zoom inside the stops. A missing value, or anything that is not a number, is 1: the map's own framing. */
export function clampMapZoom(z) {
  if (z == null || z === "") return 1;
  const n = Number(z);
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, n));
}

/** One press of + (dir > 0) or −. Stops at the ends. */
export function stepMapZoom(z, dir) {
  const factor = dir > 0 ? MAP_ZOOM_STEP : 1 / MAP_ZOOM_STEP;
  return clampMapZoom(clampMapZoom(z) * factor);
}

/**
 * Zoom after a wheel event. `deltaMode` is 0 (pixels), 1 (lines) or 2 (pages).
 * Scrolling up (a negative delta) looks closer.
 */
export function wheelMapZoom(z, deltaY, deltaMode = 0) {
  const dy = Number(deltaY);
  if (!Number.isFinite(dy) || dy === 0) return clampMapZoom(z);
  const px = deltaMode === 1 ? dy * 16 : deltaMode === 2 ? dy * 800 : dy;
  return clampMapZoom(clampMapZoom(z) * MAP_ZOOM_STEP ** (-px / MAP_ZOOM_WHEEL));
}

/** Zoom after a pinch. `scale` is the new finger distance divided by the distance at the start. */
export function pinchMapZoom(startZoom, scale) {
  const s = Number(scale);
  if (!(s > 0)) return clampMapZoom(startZoom);
  return clampMapZoom(clampMapZoom(startZoom) * s);
}

/** Metres from you to the rim, after the player's zoom. */
export function zoomedRadius(radius, userZoom) {
  const r = Number(radius);
  if (!(r > 0)) return r;
  return r / clampMapZoom(userZoom);
}
