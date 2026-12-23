// The sea's shape, as pure maths (no three.js, no DOM: the server's tests and swim.js's run it in Node): the
// water's rest level, the Gerstner waves the water's vertex shader and every swimmer share (ocean.js uploads
// WAVES as uniforms; waveHeight is the same sum on the CPU), the seabed's dunes, and where the islands' rock is
// under the water. UNIVERSE.md §4 "The sea"; the server's own copy of the level is game/meta/sea.mjs.
export const WATER_Y = -2.2; // the sea's rest level: 2.2 m under the islands' ground, over their neon lip
export const SEABED_Y = -21; // the sand, give or take its dunes (the islands' rock ends at -16.8: room to swim under)
const GRAV = 9.81;

// [wavelength m, amplitude m, heading °, steepness (Q·k·A), phase]: a calm night swell from the south-west
const WAVE_SPEC = [
  [41, 0.3, 20, 0.14, 0.0],
  [26, 0.17, -35, 0.13, 1.7],
  [15, 0.1, 75, 0.12, 4.1],
  [9.5, 0.06, 5, 0.1, 2.3],
  [6.2, 0.04, -70, 0.09, 5.2],
  [3.9, 0.025, 130, 0.08, 0.9],
];
export const WAVES = WAVE_SPEC.map(([len, amp, deg, steep, ph]) => {
  const k = (2 * Math.PI) / len, a = (deg * Math.PI) / 180;
  return { k, amp, dx: Math.cos(a), dz: Math.sin(a), qa: steep / k, w: Math.sqrt(GRAV * k), ph };
});

/** The sea's height at (x, z) at time t: the Gerstner surface (n waves, scaled by ampK) whose crest lands there. */
export function waveHeight(x, z, t, n = WAVES.length, ampK = 1) {
  if (ampK <= 0) return WATER_Y;
  // the surface point that lands on (x, z) started somewhere else: three fixed-point steps find it
  let x0 = x, z0 = z;
  for (let it = 0; it < 3; it++) {
    let dx = 0, dz = 0;
    for (let i = 0; i < n; i++) {
      const W = WAVES[i];
      const c = Math.cos(W.k * (W.dx * x0 + W.dz * z0) - W.w * t + W.ph);
      dx += W.qa * W.dx * c;
      dz += W.qa * W.dz * c;
    }
    x0 = x - dx * ampK;
    z0 = z - dz * ampK;
  }
  let h = 0;
  for (let i = 0; i < n; i++) {
    const W = WAVES[i];
    h += W.amp * Math.sin(W.k * (W.dx * x0 + W.dz * z0) - W.w * t + W.ph);
  }
  return WATER_Y + h * ampK;
}

/** The seabed's height at (x, z): long, low dunes round SEABED_Y (the mesh is baked from this). */
export function seabedAt(x, z) {
  return SEABED_Y + 0.9 * Math.sin(x * 0.031 + 1.7 * Math.sin(z * 0.019)) * Math.cos(z * 0.027 - 0.4) + 0.45 * Math.sin(x * 0.083 + z * 0.061) + 0.25 * Math.sin(z * 0.13 - x * 0.05);
}

/**
 * The islands' rock at height y as a level of their field (layout.js: metres, < 0 inside): the top slab (to
 * y -3.7, its bevel bulging 0.6 out) and the three tiers under it, each smaller (islands.js TIERS). Under
 * -16.8 there is none: open water under the islands. Returns the field value inside which y is rock, or null.
 */
export function rockLevel(y) {
  if (y > 0.3) return null;
  let lv = null;
  if (y > -3.75) lv = 0.6;
  if (y <= -3.35 && y > -7.85) lv = Math.max(lv ?? -99, -5.4);
  if (y <= -7.15 && y > -12.05) lv = Math.max(lv ?? -99, -12.4);
  if (y <= -11.35 && y > -16.85) lv = Math.max(lv ?? -99, -20.4);
  return lv;
}
