// Baseball's field, to the rule book's measures (pure): every base, line, box and circle in one table, which the rules
// (slugger.js), the painter (diamond-draw.js), the furniture (courtware.js) and the tests all read. Meters, in the field's
// frame: x across, z from home plate out to center field, y up. A batter facing the pitcher has -x on their right, so
// first base, its dugout and right field are on -x, third base and left field on +x, and runners go counter-clockwise.
export const FT = 0.3048, IN = FT / 12;
/** The plate's rear point, where the two foul lines meet; the bowl's middle is the field's origin. */
export const HOME = [0, -50];
const D = 90 * FT * Math.SQRT1_2; // (90 feet along a line that goes out at 45 degrees)
/** The points of the square: home, first, second, third (90 feet apart). */
export const BASES = [HOME, [-D, HOME[1] + D], [0, HOME[1] + 2 * D], [D, HOME[1] + D]];
const BAG = 18 * IN;
/** The bags' middles: first and third lie wholly inside the square, one corner on its own; second is centered on its point. */
export const BAGS = BASES.map((p, i) => (i % 2 ? [p[0] + (i === 1 ? 1 : -1) * BAG * Math.SQRT1_2, p[1]] : p));
export const BAG_SIZE = BAG;
/** The plate: 17 inches across its front, 8.5 inch sides, two edges to the rear point (each about 12 inches). */
export const PLATE = { w: 17 * IN, side: 8.5 * IN, depth: 17 * IN, mid: HOME[1] + 8.5 * IN, front: HOME[1] + 17 * IN };
/** The rubber: 24 by 6 inches, its front edge 60 feet 6 inches from the plate's rear point. */
export const RUBBER = { front: HOME[1] + 60.5 * FT, w: 24 * IN, d: 6 * IN };
/** The mound: 18 feet across, its middle 59 feet from the rear point, 10 inches high, a flat top 5 feet wide. */
export const HILL = { at: [0, HOME[1] + 59 * FT], r: 9 * FT, h: 10 * IN, top: 2.5 * FT };
/** Where the pitcher stands: on the rubber. */
export const MOUND = [0, RUBBER.front + RUBBER.d / 2];
/** The batter's boxes: 4 by 6 feet, 6 inches off the plate, level with its middle. */
export const BOX = { w: 4 * FT, l: 6 * FT, off: 6 * IN, x: PLATE.w / 2 + 6 * IN + 2 * FT, z: PLATE.mid };
/** The catcher's box: 43 inches wide, 8 feet back from the rear point. */
export const CATCH = { w: 43 * IN, back: 8 * FT };
/** The running lane: the last half of the way to first, 3 feet wide, outside the line. */
export const LANE = { from: 45 * FT, to: 90 * FT, w: 3 * FT };
/** The coaches' boxes: 20 by 10 feet, 15 feet off the lines, level with first and third. */
export const COACH = { off: 15 * FT, l: 20 * FT, w: 10 * FT, to: 90 * FT };
/** The on-deck circles: 5 feet across, 37 feet to each side of the plate. */
export const DECK = { r: 2.5 * FT, x: 37 * FT, z: HOME[1] - 10 * FT };
/** What's grass and what's earth: the infield's edge 95 feet from the rubber, cutouts of 13 feet at the bases and home, base paths 6 feet wide. */
export const SOIL = { arc: 95 * FT, arcAt: [0, RUBBER.front], cut: 13 * FT, path: 3 * FT, track: 15 * FT };
/** A chalk line's width. */
export const CHALK = 4 * IN;
/** The fence: a ring about the field's origin, 322 feet down the lines and 400 to center; its height. */
export const FENCE = 72, FENCE_H = 8 * FT;
/** The foul poles' feet: where the lines meet the fence. */
export const POLES = [-1, 1].map((s) => {
  const d = wallFrom(HOME, [s * Math.SQRT1_2, Math.SQRT1_2]);
  return [HOME[0] + s * Math.SQRT1_2 * d, HOME[1] + Math.SQRT1_2 * d];
});
/** How far it is (m) from `p` the way `u` (a unit vector) to the fence. */
export function wallFrom(p, u) {
  const b = p[0] * u[0] + p[1] * u[1], c = p[0] * p[0] + p[1] * p[1] - FENCE * FENCE;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}
/** The mound's height under (x, z): flat on top, then an even slope to the grass. */
export function hillAt(x, z) {
  const d = Math.hypot(x - HILL.at[0], z - HILL.at[1]);
  return d >= HILL.r ? 0 : d <= HILL.top ? HILL.h : (HILL.h * (HILL.r - d)) / (HILL.r - HILL.top);
}
/** Who bats in this half (a match or its snapshot): the visitors, side 1, in the top of an inning; the home side, 0, has the last word. */
export const upNow = (s) => (s.top ? 1 : 0);
/** Fair ground: between the lines (the lines and the poles are fair). */
export const fair = (x, z) => z - HOME[1] >= Math.abs(x) - 0.01;
/** The dugouts' benches: one on each side, along its line to first or third, 60 feet back from it. { x, z: the bench's middle; ry: the way its people face }. */
export const DUGOUT = [-1, 1].map((s) => {
  const along = 66 * FT, out = 61 * FT, k = Math.SQRT1_2;
  return { side: s, x: s * (along * k + out * k), z: HOME[1] + along * k - out * k, ry: Math.atan2(-s * k, k), seat: 0.95 };
});
/** Where the k-th of a dugout's bench sits (or leans on its rail, past the seats). */
export function benchSpot(side, k) {
  const d = DUGOUT[side], u = (k - 3) * d.seat, c = Math.cos(d.ry), s = Math.sin(d.ry);
  return [d.x + u * c, d.z - u * s];
}
/** Every chalk line of the field, each a straight one from (x, z) to (x, z), its middle: what's painted and what the tests measure. */
export function chalk() {
  const out = [], c = CHALK / 2, k = Math.SQRT1_2, line = (id, a, b) => out.push({ id, a, b });
  for (const s of [-1, 1]) {
    // the foul lines are in fair ground: their outer edge is the line from the plate's rear point to the base and the pole
    const pole = POLES[s < 0 ? 0 : 1], from = (BOX.x + BOX.w / 2) / k, at = (d) => [s * k * d - s * k * c, HOME[1] + k * d + k * c];
    line(s < 0 ? "line1" : "line3", at(from), [pole[0] - s * k * c, pole[1] + k * c]);
    // the batter's box on this side
    const x0 = s * (BOX.x - BOX.w / 2 + c), x1 = s * (BOX.x + BOX.w / 2 - c), z0 = BOX.z - BOX.l / 2 + c, z1 = BOX.z + BOX.l / 2 - c;
    line("box", [x0, z0 - c], [x0, z1 + c]), line("box", [x1, z0 - c], [x1, z1 + c]), line("box", [x0, z0], [x1, z0]), line("box", [x0, z1], [x1, z1]);
    // the catcher's box: from the batter's boxes' back line to 8 feet behind the point
    line("catch", [s * (CATCH.w / 2 - c), z0], [s * (CATCH.w / 2 - c), HOME[1] - CATCH.back]);
    // the coach's box: open to the dugout
    const o = (d, off) => [s * (k * d + k * off), HOME[1] + k * d - k * off], e0 = COACH.to - COACH.l, e1 = COACH.to;
    line("coach", o(e0, COACH.off), o(e1, COACH.off)), line("coach", o(e0, COACH.off), o(e0, COACH.off + COACH.w)), line("coach", o(e1, COACH.off), o(e1, COACH.off + COACH.w));
    if (s < 0) line("lane", o(LANE.from, LANE.w - c), o(LANE.to, LANE.w - c)), line("lane", o(LANE.from + c, 0), o(LANE.from + c, LANE.w));
  }
  line("catch", [-CATCH.w / 2, HOME[1] - CATCH.back + c], [CATCH.w / 2, HOME[1] - CATCH.back + c]);
  return out;
}
