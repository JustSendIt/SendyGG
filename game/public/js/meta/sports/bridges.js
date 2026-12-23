// The stadium bridges (UNIVERSE.md §4 "Send Sports"; the owner, 2026-12-06: "make all the stadiums connected by big
// bridges"): big bridges joining every stadium island (stadiums.js, the Send Colosseum's with them) to its neighbours
// round the ring, and the ring to the land in three places, so you can walk or ride from where you arrive to every
// stadium. Pure maths (no three.js): the client draws them in each world's style (bridges-draw.js: the Crystal Palace's
// glass and ironwork in Sendy Universe, the islands' own bridges in the Playground), the tests walk them.
// - A bridge is a straight span from 3 m inside one shore to 3 m inside the other (or onto level land), its deck
//   ramping up from each end at 1 in 7 to 5 m over the islands' ground (7 m over the sea), level across the open water,
//   so a jet ski goes under it anywhere it can go; where a ramp comes down too low for one, it stands on an abutment
//   (solid to the sea floor: a jet ski turns at it as at a shore), and a pier pair holds it up every 44 m or less
//   between them.
// - Its deck is walked as straight pieces (collide.js deck, no arch): a ramp up, the level middle, a ramp down, the
//   level one lapping each ramp by BRIDGE.lap so its rails never open at a joint.
// - The stadiums are shared by both worlds (worlds.js); the land isn't: a land end is found on the world's own ground
//   (bridgesOf(groundAt)), walking in from the stadium toward the islands' centre to the first land.
import { CENTER, byId, islandIn } from "./stadiums.js";

export const BRIDGE = {
  width: 8, // m, rail to rail (the islands' own bridges are 5.2)
  top: 5, // m: the deck's walk over open water (the islands' ground is 0, the sea's rest 2.2 m under it: waves.js WATER_Y)
  slope: 1 / 7, // the ramps' rise
  thick: 0.9, // m: the deck's underside, this far under its walk
  inset: 3, // m inside a stadium island's shore, where an end stands
  landIn: 4, // m onto the land past where it starts (a beach's sand, or an island's ground)
  level: -0.8, // land this high (m) or higher (a beach well up out of the sea) is land to come down on
  flatMin: 3, // m: the least level stretch at the top (a short bridge's crown)
  lap: 1.5, // m the level middle runs on over each ramp's top
  pierEvery: 44, // m between piers at most, out over the water
  pierR: 1.1, // a pier's radius
  clear: 2.6, // m from the sea's rest level up to the underside wherever a jet ski may go under (a rider sat up, a wave)
};
/** The sea's rest level (waves.js WATER_Y: 2.2 m under the islands' ground). */
export const WATER_Y = -2.2;
/** Round the ring, each stadium to its neighbour (the Jet Ski Course and Sendy's beach break keep the south open). */
export const CHAIN = [
  ["colosseum", "hoops"],
  ["hoops", "hockey"],
  ["hockey", "bowling"],
  ["bowling", "volley"],
  ["volley", "soccer"],
  ["soccer", "putt"],
  ["putt", "tennis"],
  ["tennis", "slugger"],
];
/** The stadiums a bridge joins to the land: north, east and west. */
export const LANDWARD = ["soccer", "hockey", "slugger"];

/** A world's ground for bridgesOf: its heightfield's (layout-spiral.js, beaches) or its islands' 0 (layout.js). */
export const groundOf = (layout) => (x, z) => (layout.groundAt ? layout.groundAt(x, z) : layout.islandAt(x, z) ? 0 : -Infinity);

/** How far along (x, z) → (ux, uz) from a stadium's middle its shore is, less `inset` (its island's wobbly edge). */
function shoreAlong(st, ux, uz, inset = BRIDGE.inset) {
  let lo = 0, hi = st.R + 8;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (islandIn(st, st.at[0] + ux * m, st.at[1] + uz * m) > inset) lo = m;
    else hi = m;
  }
  return lo;
}

/**
 * A span's walk: where its deck's top is at t m from its a end (a ramp up from ya, level at BRIDGE.top, a ramp down
 * to yb). → { len, ya, yb, top, r0 (where it's level from), r1 (to), y(t) }
 */
export function profileOf(len, ya, yb) {
  const s = BRIDGE.slope;
  let top = BRIDGE.top, r0 = (top - ya) / s, r1 = len - (top - yb) / s;
  if (r1 - r0 < BRIDGE.flatMin) {
    // too short to reach the top: the crown where the two ramps meet, with a short level stretch on it
    const L = len - BRIDGE.flatMin;
    top = Math.max(ya, yb, (ya + yb + s * L) / 2);
    r0 = (top - ya) / s;
    r1 = r0 + BRIDGE.flatMin;
  }
  const y = (t) => (t <= r0 ? ya + (top - ya) * (r0 > 0 ? t / r0 : 1) : t >= r1 ? top + (yb - top) * (len > r1 ? (t - r1) / (len - r1) : 1) : top);
  return { len, ya, yb, top, r0, r1, y };
}

/**
 * Every bridge in a world whose land is `groundAt(x, z)` (its ground's height, -Infinity over the sea; layout-spiral.js
 * groundAt, or an islands layout's islandAt as 0). → [{ id, from, to, ax, az, bx, bz, ux, uz, len, width, p (profile),
 * piers: [{ t, x, z }], land (the land end's [x, z], or null) }]
 */
export function bridgesOf(groundAt, ids = null) {
  const out = [], here = (id) => !ids || ids.includes(id);
  const span = (id, from, to, a, b, ya, yb, land = null) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, p = profileOf(len, ya, yb);
    const br = { id, from, to, ax: a[0], az: a[1], bx: b[0], bz: b[1], ux, uz, len, width: BRIDGE.width, p, piers: [], land };
    // the piers: between the abutments (which carry its ends), a pair wherever the open span would be over pierEvery m
    const [t0, t1] = openOf(br), n = Math.ceil((t1 - t0) / BRIDGE.pierEvery);
    for (let k = 1; k < n; k++) {
      const t = t0 + ((t1 - t0) * k) / n;
      br.piers.push({ t, x: a[0] + ux * t, z: a[1] + uz * t });
    }
    out.push(br);
  };
  for (const [fa, fb] of CHAIN) {
    if (!here(fa) || !here(fb)) continue;
    const A = byId.get(fa), B = byId.get(fb);
    const dx = B.at[0] - A.at[0], dz = B.at[1] - A.at[1], d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    const sa = shoreAlong(A, ux, uz), sb = shoreAlong(B, -ux, -uz);
    span(`${fa}-${fb}`, fa, fb, [A.at[0] + ux * sa, A.at[1] + uz * sa], [B.at[0] - ux * sb, B.at[1] - uz * sb], 0, 0);
  }
  // the land from LANDWARD's, and from any stadium with no neighbour standing in this world's sea (`ids`: Sendy
  // Universe's only the Colosseum's)
  const alone = (ids ?? []).filter((id) => !CHAIN.some(([a, b]) => (a === id && here(b)) || (b === id && here(a))));
  for (const id of [...LANDWARD.filter(here), ...alone.filter((id) => !LANDWARD.includes(id))]) {
    const st = byId.get(id), dx = CENTER[0] - st.at[0], dz = CENTER[1] - st.at[1], d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d;
    const s0 = shoreAlong(st, ux, uz), a = [st.at[0] + ux * s0, st.at[1] + uz * s0];
    // in toward the middle to the first land (a beach well out of the sea, or an island's ground), BRIDGE.landIn m onto it
    let t = BRIDGE.inset, run = 0;
    for (; t < d; t += 0.5) {
      const g = groundAt(a[0] + ux * t, a[1] + uz * t);
      run = g >= BRIDGE.level ? run + 0.5 : 0;
      if (run >= BRIDGE.landIn) break;
    }
    if (t >= d) continue; // (no land on that line: a world without one)
    const b = [a[0] + ux * t, a[1] + uz * t];
    span(`${id}-land`, id, "land", a, b, 0, Math.max(BRIDGE.level, groundAt(b[0], b[1])), b);
  }
  return out;
}

/** A bridge's walk as straight deck pieces for collide.js deck(): [{ ax, az, bx, bz, y, dy }] (the level middle lapping
 *  each ramp's top by BRIDGE.lap). */
export function deckPieces(b) {
  const { p } = b, at = (t) => [b.ax + b.ux * t, b.az + b.uz * t], out = [];
  const piece = (t0, t1, y0, y1) => {
    const [ax, az] = at(t0), [bx, bz] = at(t1);
    out.push({ ax, az, bx, bz, y: y0, dy: y1 - y0 });
  };
  if (p.r0 > 0.01) piece(0, p.r0, p.ya, p.top);
  piece(Math.max(0, p.r0 - BRIDGE.lap), Math.min(p.len, p.r1 + BRIDGE.lap), p.top, p.top);
  if (p.len - p.r1 > 0.01) piece(p.r1, p.len, p.top, p.yb);
  return out;
}

/**
 * Where a bridge's ramps come down too low for a jet ski to pass under (the underside under WATER_Y + BRIDGE.clear):
 * its abutments, solid from the sea floor, from each end to there. → [[t0, t1]] (0, 1 or 2 of them)
 */
export function abutments(b) {
  const low = WATER_Y + BRIDGE.clear + BRIDGE.thick, out = [];
  let t0 = 0, t1 = b.len;
  while (t0 < b.len / 2 && b.p.y(t0) < low) t0 += 0.25;
  while (t1 > b.len / 2 && b.p.y(t1) < low) t1 -= 0.25;
  if (t0 > 0.25) out.push([0, t0]);
  if (t1 < b.len - 0.25) out.push([t1, b.len]);
  return out;
}
/** The stretch of bridge b between its abutments: [t0, t1] (where its open water under it begins and ends). */
export function openOf(b) {
  const ab = abutments(b);
  return [ab.find(([s]) => s === 0)?.[1] ?? 0, ab.find(([, e]) => e === b.len)?.[0] ?? b.len];
}
/** Both piers of a pier pair: [[x, z], [x, z]]. */
export const pierPair = (b, q) => [-1, 1].map((s) => [q.x - b.uz * s * (b.width / 2 - 1), q.z + b.ux * s * (b.width / 2 - 1)]);
