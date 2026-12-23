// Sendy's Quadlands (UNIVERSE.md §4 "Sendy's Quadlands"): the ATV trick park's ground, as pure maths (no three.js, no
// DOM: the mountains, the server and the tests all read it). It stands in the gap between Comet Ridge's cap (187°) and
// Sunset Slopes' (239°), 1.3 km out on the ski field, on the shelf where a level bench costs the least digging (every
// free gap was searched: none is flat). (The gap between Send Summit's and Neon Bowl's is the Send Spire's.)
//
// Two layers:
// - The pad (`pad(x, z, h)`, inside ski/resort.js's rangesAt): the field levelled to one height under the park and a
//   little way round it (the apron), melting back into its own slopes over `blend` m. So the snow as drawn, the ground
//   you stand on and the server's all have the flat.
// - The dirt (`heightAt`, `featAt`): `lift` m of packed dirt over the pad and the park's shapes on it, in the park's own
//   frame (u along the mountainside, across the bearing; v up it, outward): four lines of jumps side by side, two
//   banked berms and a quarterpipe at the far end, a staging plaza at the near one.
//
//   const Q = quadSite(cx, cz, rawAt);   rawAt(x, z): the field's own ground (before the pad)
//   Q.pad(x, z, h)  Q.inside(x, z, m)  Q.heightAt(x, z)  Q.featAt(u, v)  Q.vertAt(x, z)  Q.toLocal(x, z, out)  Q.toWorld(u, v, out)
//   Q.h0 (the pad's height)  Q.lines  Q.features  Q.spots { row: [{ x, z, yaw }], warp, arch }  Q.corners
import { smooth } from "../terrain.js";
import { clamp } from "../../helpers.js";

const DEG = Math.PI / 180, TAU = Math.PI * 2;

export const QUAD = {
  id: "quadlands",
  name: "Sendy's Quadlands",
  short: "Quadlands",
  bearing: 216, // from the islands' center (x = cos, z = sin, as the ski areas'): between Comet Ridge and Sunset Slopes
  r: 1320, // its middle, m out
  len: 180, // the dirt along the mountainside (u: -90 the staging end to +90)
  wid: 104, // and up it (v)
  apron: 30, // level snow round the dirt (a cell of the field's coarsest mesh: the flat is flat on every tier)
  blend: 60, // m over which the level melts back into the field's own slopes
  lift: 0.3, // m of dirt over the levelled snow
  rim: 3, // the dirt thins to nothing over its last metres
  half: 5.5, // a line's half width
  row: 4, // ATVs parked on the staging plaza
};
/** The four lines, side by side along u. */
export const QUAD_LINES = [
  { id: "freestyle", name: "Send It Freestyle", v: -38 },
  { id: "tables", name: "Tabletop Alley", v: -13 },
  { id: "whoops", name: "Whoop-De-Doo", v: 13 },
  { id: "steps", name: "Step Street", v: 38 },
];
// Every shape, by line: u where it starts and its sizes (m).
//   table     a kicker up to h over `up`, a flat deck (at h, or a step lower: hd), a landing down over `down`
//   stepup    a kicker (h over `up`), a gap (down a step, then the deck's face), a deck higher than the lip (h2) to land
//             on, a way down
//   stepdown  a ramp up to a deck (h), its edge, a drop to `h2` and a landing slope down from there
//   whoops    bumps `amp` high every `wave` m
export const QUAD_FEATURES = [
  { line: "freestyle", kind: "table", name: "The FMX Ramp", u: -58, up: 6, h: 2.8, pow: 1.6, hd: 2.2, deck: 14, down: 14 },
  { line: "freestyle", kind: "table", name: "Big Send Table", u: 0, up: 8, h: 2.6, deck: 12, down: 14 },
  { line: "freestyle", kind: "table", name: "Hip Hop", u: 46, up: 5, h: 1.2, deck: 2, down: 5 },
  { line: "tables", kind: "table", name: "Small Send", u: -60, up: 5, h: 1.2, deck: 4, down: 6 },
  { line: "tables", kind: "table", name: "Medium Send", u: -40, up: 6.5, h: 1.8, deck: 6, down: 8 },
  { line: "tables", kind: "table", name: "Large Send", u: -14, up: 8, h: 2.5, deck: 8, down: 10 },
  { line: "tables", kind: "stepup", name: "The Step-Up", u: 18, up: 7, h: 2.0, gap: 3.5, h2: 3.2, deck: 15.5, down: 14 },
  { line: "whoops", kind: "whoops", name: "The Whoops", u: -60, len: 37.4, amp: 0.55, wave: 3.4 },
  { line: "whoops", kind: "whoops", name: "The Rollers", u: -16, len: 36, amp: 1.0, wave: 9 },
  { line: "whoops", kind: "table", name: "Whoop Table", u: 28, up: 6.5, h: 1.8, deck: 6, down: 8 },
  { line: "steps", kind: "table", name: "Street Table", u: -60, up: 8, h: 2.5, deck: 8, down: 10 },
  { line: "steps", kind: "stepdown", name: "The Step-Down", u: -28, up: 12, h: 2.6, deck: 12, h2: 1.3, down: 18 },
  { line: "steps", kind: "table", name: "Little Step", u: 20, up: 5, h: 1.2, deck: 4, down: 6 },
  { line: "steps", kind: "table", name: "Last Call", u: 40, up: 6.5, h: 1.8, deck: 6, down: 8 },
];
/** The far end: two banked half-turns (each joins two lines) and, up the middle aisle between them, the quarterpipe. */
export const QUAD_BERMS = [
  { name: "Low Berm", u: 66, v: -25.5, r0: 7, r1: 18, h: 3.2, back: 2.5 },
  { name: "High Berm", u: 66, v: 25.5, r0: 7, r1: 18, h: 3.2, back: 2.5 },
];
export const QUAD_PIPE = { name: "The Quarterpipe", u: 78, half: 6, h: 3.4, top: 75 * DEG }; // (its wall faces -u; its lip at 75°)

const kick = (x, up, h, pow = 1.8) => h * Math.pow(clamp(x / up, 0, 1), pow);
const fall = (x, len, h) => h * (0.5 + 0.5 * Math.cos(Math.PI * clamp(x / len, 0, 1)));
/** One shape's height at x m along its line from where it starts. */
export function shapeAt(F, x) {
  if (x < 0) return 0;
  switch (F.kind) {
    case "table": {
      const hd = F.hd ?? F.h; // (the FMX ramp's lip stands over its dirt deck)
      if (x <= F.up) return kick(x, F.up, F.h, F.pow);
      if (x <= F.up + F.deck) return hd;
      return x <= F.up + F.deck + F.down ? fall(x - F.up - F.deck, F.down, hd) : 0;
    }
    case "stepup": {
      if (x <= F.up) return kick(x, F.up, F.h, F.pow);
      const d = x - F.up - F.gap;
      // (the gap: a step down off the lip, then the deck's face, steep but not a wall: short of it you ride up it)
      if (d < 0) return F.h - 0.5 + (F.h2 - F.h + 0.5) * smooth(-1.6, 0, d);
      if (d <= F.deck) return F.h2;
      return d <= F.deck + F.down ? fall(d - F.deck, F.down, F.h2) : 0;
    }
    case "stepdown": {
      if (x <= F.up) return F.h * smooth(0, F.up, x);
      if (x <= F.up + F.deck) return F.h;
      return x <= F.up + F.deck + F.down ? fall(x - F.up - F.deck, F.down, F.h2) : 0;
    }
    case "whoops":
      return x <= F.len ? F.amp * (0.5 - 0.5 * Math.cos((TAU * x) / F.wave)) : 0;
    default:
      return 0;
  }
}
/** How long a shape is along its line. */
export function shapeLen(F) {
  return F.kind === "whoops" ? F.len : F.kind === "stepup" ? F.up + F.gap + F.deck + F.down : F.up + F.deck + F.down;
}
const byLine = new Map(QUAD_LINES.map((L) => [L.id, { ...L, shapes: QUAD_FEATURES.filter((F) => F.line === L.id) }]));

/** The park's shapes at (u, v): m over the dirt's flat. */
export function featAt(u, v) {
  let h = 0;
  for (const L of byLine.values()) {
    const dv = Math.abs(v - L.v);
    if (dv >= QUAD.half) continue;
    const side = 1 - smooth(QUAD.half - 1.6, QUAD.half, dv);
    for (const F of L.shapes) {
      const x = u - F.u;
      if (x < 0 || x > shapeLen(F)) continue;
      h = Math.max(h, shapeAt(F, x) * side);
    }
  }
  if (u > 56) {
    for (const B of QUAD_BERMS) {
      const du = u - B.u, rho = Math.hypot(du, v - B.v);
      if (rho < B.r0 || rho > B.r1 + B.back) continue;
      const bank = rho <= B.r1 ? B.h * Math.pow((rho - B.r0) / (B.r1 - B.r0), 1.7) : B.h * (1 - (rho - B.r1) / B.back);
      h = Math.max(h, bank * smooth(-5, 2, du)); // (the half past the lines' ends)
    }
    const P = QUAD_PIPE, x = u - P.u;
    if (x > 0 && Math.abs(v) < P.half + 1.5) {
      const rad = P.h / (1 - Math.cos(P.top)), run = rad * Math.sin(P.top); // (a circle's arc from the flat up to its lip)
      const wall = x >= run ? P.h : rad - Math.sqrt(rad * rad - x * x);
      h = Math.max(h, wall * (1 - smooth(P.half, P.half + 1.5, Math.abs(v))));
    }
  }
  return h;
}

/**
 * The park on a world whose islands' centre is (cx, cz) and whose field's own ground is rawAt(x, z).
 * The pad's height is the field's mean under the dirt (so it cuts as much as it fills).
 */
export function quadSite(cx, cz, rawAt) {
  // (v out along the bearing, up the mountainside; u across it)
  const b = QUAD.bearing * DEG, vx = Math.cos(b), vz = Math.sin(b), ux = vz, uz = -vx;
  const ox = cx + vx * QUAD.r, oz = cz + vz * QUAD.r;
  const HL = QUAD.len / 2, HW = QUAD.wid / 2;
  const toLocal = (x, z, out = [0, 0]) => ((out[0] = (x - ox) * ux + (z - oz) * uz), (out[1] = (x - ox) * vx + (z - oz) * vz), out);
  const toWorld = (u, v, out = [0, 0]) => ((out[0] = ox + ux * u + vx * v), (out[1] = oz + uz * u + vz * v), out);
  const P = [0, 0];
  let sum = 0, n = 0;
  for (let u = -HL; u <= HL; u += 15) for (let v = -HW; v <= HW; v += 15) (sum += rawAt(ox + ux * u + vx * v, oz + uz * u + vz * v)), n++;
  const h0 = Math.round((sum / n) * 10) / 10;
  const reach = Math.hypot(HL, HW) + QUAD.apron + QUAD.blend;
  /** How far (x, z) is outside the dirt's rectangle grown by m (0 inside it). */
  const outside = (x, z, m = 0) => (toLocal(x, z, P), Math.hypot(Math.max(0, Math.abs(P[0]) - HL - m), Math.max(0, Math.abs(P[1]) - HW - m)));
  /** The field's ground h at (x, z) with the pad under the park: level under the dirt and its apron, the field's own past the blend. */
  function pad(x, z, h) {
    if (Math.abs(x - ox) > reach || Math.abs(z - oz) > reach) return h;
    const d = outside(x, z, QUAD.apron);
    return d >= QUAD.blend ? h : h + (h0 - h) * (1 - smooth(0, QUAD.blend, d));
  }
  const inside = (x, z, m = 0) => (toLocal(x, z, P), Math.abs(P[0]) <= HL + m && Math.abs(P[1]) <= HW + m);
  /** The dirt at local (u, v): m over the pad (its skin thinning to nothing at the rim, the shapes with it). */
  const dirtAt = (u, v) => (QUAD.lift + featAt(u, v)) * smooth(0, QUAD.rim, Math.min(HL - Math.abs(u), HW - Math.abs(v)));
  /** The park's ground at (x, z): the pad and the dirt on it (the pad's own height outside the dirt). */
  const heightAt = (x, z) => (toLocal(x, z, P), Math.abs(P[0]) <= HL && Math.abs(P[1]) <= HW ? h0 + dirtAt(P[0], P[1]) : h0);
  const yaw = Math.atan2(ux, uz); // (a rider's heading along +u)
  // the quarterpipe's vert: over its wall's upper half and its lip, the way back out of it (atv/physics.js env.vertAt)
  const pipeRad = QUAD_PIPE.h / (1 - Math.cos(QUAD_PIPE.top)), pipeRun = pipeRad * Math.sin(QUAD_PIPE.top), OUT = [-ux, -uz];
  const vertAt = (x, z) => (toLocal(x, z, P), Math.abs(P[1]) < QUAD_PIPE.half && P[0] > QUAD_PIPE.u + pipeRun * 0.4 && P[0] < QUAD_PIPE.u + pipeRun + 1.6 ? OUT : null);
  const spot = (u, v, face = yaw) => ({ x: ox + ux * u + vx * v, z: oz + uz * u + vz * v, y: h0 + dirtAt(u, v), yaw: face });
  const row = [];
  for (let i = 0; i < QUAD.row; i++) row.push(spot(-83, (i - (QUAD.row - 1) / 2) * 2.7 + 26));
  return {
    ...QUAD,
    center: [ox, oz],
    axes: { u: [ux, uz], v: [vx, vz] },
    yaw,
    h0,
    reach,
    toLocal,
    toWorld,
    pad,
    inside,
    outside,
    dirtAt,
    featAt,
    heightAt,
    vertAt,
    lines: [...byLine.values()],
    features: QUAD_FEATURES,
    berms: QUAD_BERMS,
    pipe: QUAD_PIPE,
    spots: { row, warp: spot(-78, 0), arch: spot(-87, 0), start: (line) => spot(-66, byLine.get(line)?.v ?? 0) },
    corners: [[-HL, -HW], [HL, -HW], [HL, HW], [-HL, HW]].map(([u, v]) => toWorld(u, v)),
  };
}
