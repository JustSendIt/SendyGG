// The Send Colosseum's built shape, shared by its drawing (stadium.js) and its walls and tiers (land/colosseum.js):
// pure, no three.js. Every distance `off` is metres out from the sand's edge (rules.js SAND) along the ellipse's
// normal, at angle `th` (0 east, π/2 south: the long axis runs east–west, the great gates at its ends).
import { CENTER, OUTER, PODIUM, SAND, TIERS } from "./rules.js";

export const GATE = 2.6; // a great gate's half-width (its tunnel's), m
export const TUNNEL_H = 3.4; // the tunnels' roof (under the podium's terrace)
export const UPPER = { n: 12, depth: 0.9, rise: 0.66 }; // the upper stands (seen, not walked)
export const STOREYS = [
  { y0: 0, h: 7.2 },
  { y0: 7.2, h: 6.6 },
  { y0: 13.8, h: 6.6 },
];
export const ATTIC = { y0: 20.4, h: OUTER.h - 20.4 };
export const FACADE_D = 1.6; // the facade's thickness
export const PARAPET = 0.9; // the podium's parapet over the terrace
export const LOWER_TOP = TIERS.first + TIERS.n * TIERS.depth; // the lower stands' back (the balteus)
export const LOWER_Y = PODIUM.h + TIERS.n * TIERS.rise;
export const BALTEUS_Y = LOWER_Y + 1.6;
export const UPPER_TOP = LOWER_TOP + 0.4 + UPPER.n * UPPER.depth;
export const UPPER_Y = BALTEUS_Y + UPPER.n * UPPER.rise;

/** (x, z) at angle `th`, `off` metres out from the sand's edge, and the outward normal there (nx, nz). */
export function E(th, off) {
  const a = SAND.a + off, b = SAND.b + off, c = Math.cos(th), s = Math.sin(th);
  const nx = c / a, nz = s / b, nl = Math.hypot(nx, nz);
  return { x: CENTER.x + c * a, z: CENTER.z + s * b, nx: nx / nl, nz: nz / nl };
}
/** Is angle `th` at `off` inside a great gate's passage (the long axis' two ends)? */
export const inGate = (th, off, pad = 0) => Math.abs(Math.sin(th) * (SAND.b + off)) < GATE + pad && Math.abs(Math.cos(th)) > 0.5;

/** The cavea's section, from the sand's edge out: [off, y] pairs (the profile swept round the ellipse). */
export function section() {
  const p = [[0, 0], [0, TUNNEL_H], [0, PODIUM.h + PARAPET], [0.35, PODIUM.h + PARAPET], [0.35, PODIUM.h], [TIERS.first, PODIUM.h]];
  for (let k = 0; k < TIERS.n; k++) {
    const o = TIERS.first + k * TIERS.depth, y = PODIUM.h + (k + 1) * TIERS.rise;
    p.push([o, y], [o + TIERS.depth, y]);
  }
  p.push([LOWER_TOP, BALTEUS_Y], [LOWER_TOP + 0.4, BALTEUS_Y]);
  for (let k = 0; k < UPPER.n; k++) {
    const o = LOWER_TOP + 0.4 + k * UPPER.depth, y = BALTEUS_Y + (k + 1) * UPPER.rise;
    p.push([o, y], [o + UPPER.depth, y]);
  }
  p.push([UPPER_TOP + 2.2, UPPER_Y], [UPPER_TOP + 2.2, UPPER_Y + 4.2], [OUTER.off - FACADE_D, UPPER_Y + 4.2]);
  return p;
}
/** The walkable lower stands (for colliders): [{ o0, o1, y }], the terrace first, then the ten tiers. */
export function walkTiers() {
  const out = [{ o0: 0.35, o1: TIERS.first, y: PODIUM.h }];
  for (let k = 0; k < TIERS.n; k++) out.push({ o0: TIERS.first + k * TIERS.depth, o1: TIERS.first + (k + 1) * TIERS.depth, y: PODIUM.h + (k + 1) * TIERS.rise });
  return out;
}

export const AISLES = 11; // the stairways up through the stands
/** Stairway k's middle. */
export const aisleAt = (k) => ((k * 16 + 1) / 176) * Math.PI * 2;
/** Doorway k into the upper stands, halfway between two stairways. */
export const doorAt = (k) => ((k * 16 + 9) / 176) * Math.PI * 2;
export const DOOR = { w: 2.3, h: 2.7, o0: LOWER_TOP + 0.4 + 2 * UPPER.depth, o1: LOWER_TOP + 0.4 + 6 * UPPER.depth, y: BALTEUS_Y + 2 * UPPER.rise };
/** The half steps that make a stairway of the lower stands' tiers: [{ th, off, y0, y1, hw, hd }]. */
export function halfSteps() {
  const out = [];
  for (let k = 0; k < AISLES; k++)
    for (let i = 0; i < TIERS.n; i++) out.push({ th: aisleAt(k), off: TIERS.first + i * TIERS.depth - 0.22, y0: PODIUM.h + i * TIERS.rise, y1: PODIUM.h + (i + 0.5) * TIERS.rise, hw: 0.62, hd: 0.22 });
  return out;
}
/** What stands on the plaza, solid (land/colosseum.js) and drawn (grounds.js), from the middle of the sand: [dx, dz, …]. */
export const PLAZA = (() => {
  const pines = [], lamps = [], posts = [], benches = [], pots = [];
  // two rows of trees, the outer one between the inner one's; open where the gates' roads run
  for (const [off, n, turn] of [[44, 30, 0], [58, 34, 0.09]]) for (let i = 0; i < n; i++) {
    const th = turn + ((i + 0.5) / n) * Math.PI * 2, x = Math.cos(th) * (SAND.a + off), z = Math.sin(th) * (SAND.b + off);
    if (Math.abs(z) < 24 || Math.abs(x) > 104 || Math.abs(z) > 104) continue;
    pines.push([x, z, 0.82 + 0.3 * Math.abs(Math.sin(i * 7.7 + off)), i % 3 === 2 ? "cypress" : "umbrella"]);
  }
  for (let i = 0; i < 28; i++) { const th = ((i + 0.5) / 28) * Math.PI * 2, x = Math.cos(th) * (SAND.a + OUTER.off + 7), z = Math.sin(th) * (SAND.b + OUTER.off + 7); if (Math.abs(z) > 7) (i % 2 ? lamps : posts).push([x, z]); }
  for (const s of [-1, 1]) for (const x of [66, 78, 90]) for (const z of [-7.5, 7.5]) lamps.push([s * x, z]);
  for (const s of [-1, 1]) for (const z of [-22, 22]) if (s > 0 || z < 0) benches.push([s * 72, z, 0]);
  for (const s of [-1, 1]) for (const x of [-26, -13, 0, 13, 26]) benches.push([x, s * (SAND.b + OUTER.off + 11.5), 1]);
  for (const s of [-1, 1]) for (const z of [-6.4, 6.4]) pots.push([s * (SAND.a + OUTER.off + 3.2), z]);
  return { pines, lamps, posts, benches, pots };
})();
/** The great gates' piers, out from the facade: [along, half-width]. */
export const PIERS = [[-3.95, 1.05], [3.95, 1.05]];
