// Send Sports' eight stadium islands and the Send Colosseum's (UNIVERSE.md §4 "Send Sports"): where each stands in the
// sea between the islands and the mountains (bridges.js joins them), its bowl (a rounded rectangle of stands round the field, stepped in tiers you can climb, cut by
// its gates, a wall round the back), its fields (a frame each: the field's centre and heading), and the ground they
// make. Pure maths: the client walks on it (sports/index.js wraps the colliders), the server checks a field's crowd and
// promotes its matches by it (game/meta/sports.mjs), the tests hold every island clear of the islands, the Sky Gondolas,
// the Jet Ski Course and the mountains (game/meta/test/sports.test.mjs).
//
// A stadium's frame: x across, z along its field, y up; its main gate on local -z faces Send Town.
import { FENCE_H, POLES } from "./rules/diamond.js";

export const SPORTS_REGION = "sports";
export const CENTER = [12, -4]; // the islands' center (sky.json bounds' middle), as the ski resort's

// at: the island's centre (world x, z); R: its radius; bowl: the stands' inner half sizes (ax, az), corner radius rc,
// depth, tier step (m) and rise (m), the wall's height, the gates (bearings in the stadium's frame, rad, and half
// widths in m), roof (a dome over it); fields: each field's centre in the stadium's frame and its heading
const S = (o) => o;
export const STADIUMS = [
  S({ id: "soccer", sport: "soccer", name: "The Sendium", emoji: "⚽", at: [-12, -343], R: 100, bowl: { ax: 41, az: 60, rc: 14, depth: 24, step: 0.9, rise: 0.55, wall: 4, gates: [[Math.PI, 5], [Math.PI / 2, 4], [-Math.PI / 2, 4]] }, fields: [[0, 0, 0]], look: { grass: "#2f9e44", trim: "#9ee81f", seat: "#f4f6f0" } }),
  S({ id: "slugger", sport: "slugger", name: "Slugger Park", emoji: "⚾", at: [-346, 45], R: 98, bowl: { ax: 72, az: 72, rc: 72, depth: 14.4, step: 0.9, rise: 0.5, wall: 3.5, gates: [[Math.PI, 5], [Math.PI * 0.62, 4], [-Math.PI * 0.62, 4]], porch: { rows: 4, h: FENCE_H, a: Math.atan2(POLES[1][0], POLES[1][1]) } }, fields: [[0, 0, 0]], look: { grass: "#3a9d3a", trim: "#9ee81f", seat: "#f4f6f0" } }),
  S({ id: "hockey", sport: "hockey", name: "The Ice Dome", emoji: "🏒", at: [332, -84], R: 55, bowl: { ax: 17, az: 34, rc: 9, depth: 15, step: 0.85, rise: 0.55, wall: 4, gates: [[Math.PI, 3.5], [0, 3.5]], roof: 26 }, fields: [[0, 0, 0]], look: { grass: "#dff4ff", trim: "#9ee81f", seat: "#f4f6f0" } }),
  S({ id: "hoops", sport: "hoops", name: "The Hoop Dome", emoji: "🏀", at: [326, 98], R: 46, bowl: { ax: 11, az: 18, rc: 5, depth: 13, step: 0.8, rise: 0.5, wall: 4, gates: [[Math.PI, 3.5], [0, 3]], roof: 22 }, fields: [[0, 0, 0]], look: { grass: "#c98a4b", trim: "#9ee81f", seat: "#1f9447" } }),
  S({ id: "tennis", sport: "tennis", name: "Ace Court", emoji: "🎾", at: [-298, -155], R: 46, bowl: { ax: 10, az: 19, rc: 5, depth: 13, step: 0.8, rise: 0.55, wall: 3.5, gates: [[Math.PI, 3.5], [0, 3]] }, fields: [[0, 0, 0]], look: { grass: "#2b9444", trim: "#c6f000", seat: "#f4f6f0" } }),
  S({ id: "volley", sport: "volley", name: "Spike Arena", emoji: "🏐", at: [210, -287], R: 42, bowl: { ax: 9, az: 13.5, rc: 4, depth: 12, step: 0.8, rise: 0.5, wall: 3.5, gates: [[Math.PI, 3.5], [0, 3]] }, fields: [[0, 0, 0]], look: { grass: "#2f9e4a", trim: "#9ee81f", seat: "#f4f6f0" } }),
  S({ id: "putt", sport: "putt", name: "Send Golf Clubhouse", emoji: "⛳", at: [-218, -288], R: 44, bowl: { ax: 31, az: 31, rc: 31, depth: 5, step: 0.9, rise: 0.45, wall: 1.2, gates: [[Math.PI, 5], [0, 4], [Math.PI / 2, 4], [-Math.PI / 2, 4]] }, fields: [[0, 0, 0]], look: { grass: "#5cc75c", trim: "#9ee81f", seat: "#f4f6f0" } }),
  S({ id: "bowling", sport: "bowling", name: "Strike Lanes", emoji: "🎳", at: [319, -219], R: 40, bowl: { ax: 13, az: 17, rc: 3, depth: 9, step: 0.9, rise: 0.45, wall: 4.5, gates: [[Math.PI, 3]], roof: 12, seats: "back" }, fields: [[-2.55, 2, 0], [-0.85, 2, 0], [0.85, 2, 0], [2.55, 2, 0]], look: { grass: "#d9a066", trim: "#9ee81f", seat: "#1f9447" } }),
  // the Send Colosseum's (no sport of Send Sports': its door is the Colosseum's own page, /colosseum, where its fights
  // are): an oval bowl in the old Roman manner, its great gates on the long axis and two on the short, the wall round
  // its back an arcaded facade (scene.js style "colosseum"), on the one spot of open sea left that every check passes
  S({ id: "colosseum", sport: null, page: "colosseum", style: "colosseum", name: "The Send Colosseum", emoji: "⚔️", at: [319, 219], R: 40, bowl: { ax: 11, az: 16, rc: 11, depth: 12, step: 0.85, rise: 0.55, wall: 6, gates: [[Math.PI, 3.2], [0, 3.2], [Math.PI / 2, 2.4], [-Math.PI / 2, 2.4]] }, fields: [], look: { grass: "#e2c58f", trim: "#c6f000", seat: "#d8c6a2", paving: "#cdbf9f" } }),
];
for (const st of STADIUMS) {
  // the main gate (local -z) faces the islands' centre
  const dx = CENTER[0] - st.at[0], dz = CENTER[1] - st.at[1], d = Math.hypot(dx, dz);
  st.ry = Math.atan2(-dx / d, -dz / d);
  st.cos = Math.cos(st.ry);
  st.sin = Math.sin(st.ry);
  st.fieldIds = st.fields.map((_, i) => (st.fields.length > 1 ? `${st.id}${i + 1}` : st.id));
}
export const byId = new Map(STADIUMS.map((s) => [s.id, s]));
/** The stadium islands standing in a world's sea: those its layout lists (`stadiums`: Sendy Universe keeps only the Send
 *  Colosseum's, its sports' stadiums standing round the Flower of Life since 2026-12-09, layout-spiral.js arenas), else
 *  all of them (the Playground). A sport's page draws its own whichever world it's from. */
export const stadiumsOf = (layout) => (layout?.stadiums ? STADIUMS.filter((st) => layout.stadiums.includes(st.id)) : STADIUMS);
/** A sport without an island of its own plays in another's stadium, as real ones are shared: Send Football in The Sendium. */
export const HOSTS = { football: "soccer" };
/** The stadium a sport is played in. */
export const stadiumOfSport = (sport) => STADIUMS.find((s) => s.sport === (HOSTS[sport] ?? sport));
/** A field's id → { stadium, n (its index), frame [x, z, ry] in the stadium's frame }. */
export function fieldOf(id) {
  for (const st of STADIUMS) {
    const n = st.fieldIds.indexOf(id);
    if (n >= 0) return { id, stadium: st, n, frame: st.fields[n] };
  }
  return null;
}
export const FIELD_IDS = STADIUMS.flatMap((s) => s.fieldIds);

// --- frames ----------------------------------------------------------------------------------------------------------
/** World (x, z) → the stadium's frame [lx, lz]. */
export function toLocal(st, x, z) {
  const dx = x - st.at[0], dz = z - st.at[1];
  return [dx * st.cos - dz * st.sin, dx * st.sin + dz * st.cos];
}
/** The stadium's frame → world [x, z]. */
export function toWorld(st, lx, lz) {
  return [st.at[0] + lx * st.cos + lz * st.sin, st.at[1] - lx * st.sin + lz * st.cos];
}
/** A field's frame → world { x, z, ry } (a field's own heading on top of its stadium's). */
export function fieldToWorld(f, fx, fz) {
  const [ox, oz, fr] = f.frame, c = Math.cos(fr), s = Math.sin(fr);
  const [x, z] = toWorld(f.stadium, ox + fx * c + fz * s, oz - fx * s + fz * c);
  return { x, z, ry: f.stadium.ry + fr };
}
/** World (x, z) → a field's frame [fx, fz]. */
export function worldToField(f, x, z) {
  const [lx, lz] = toLocal(f.stadium, x, z), [ox, oz, fr] = f.frame, c = Math.cos(fr), s = Math.sin(fr), dx = lx - ox, dz = lz - oz;
  return [dx * c - dz * s, dx * s + dz * c];
}

// --- the ground ------------------------------------------------------------------------------------------------------
const wobble = (st, a) => 1.6 * Math.sin(3 * a + st.at[0] * 0.01) + 1.1 * Math.sin(7 * a + st.at[1] * 0.013);
/** How far (m) world (x, z) is inside the island's edge (< 0 out over the sea). */
export function islandIn(st, x, z) {
  const dx = x - st.at[0], dz = z - st.at[1];
  return st.R + wobble(st, Math.atan2(dz, dx)) - Math.hypot(dx, dz);
}
/** The stadium whose island (with `pad` m of sea round it) is under world (x, z), or null. */
export function stadiumAt(x, z, pad = 0, list = STADIUMS) {
  for (const st of list) if (Math.hypot(x - st.at[0], z - st.at[1]) < st.R + 3 + pad && islandIn(st, x, z) > -pad) return st;
  return null;
}
/** The rounded rectangle's signed distance (m) in the stadium's frame: < 0 inside the bowl's inner edge (the field side). */
export function bowlDist(b, lx, lz) {
  const qx = Math.abs(lx) - (b.ax - b.rc), qz = Math.abs(lz) - (b.az - b.rc);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - b.rc;
}
/** Inside a gate's cut (its bearing in the stadium's frame, half width in m). */
export function inGate(b, lx, lz) {
  for (const [a, w] of b.gates) {
    const ux = Math.sin(a), uz = Math.cos(a), along = lx * ux + lz * uz, across = Math.abs(lx * uz - lz * ux);
    if (along > 0 && across < w) return true;
  }
  return false;
}
/** On a ball park's `porch`: from foul pole to foul pole the first rows make way for the outfield wall, and a walk behind it
 *  level with its top: { rows (how many), h, a (half its angle round the field, from its +z) }. `d`: how far into the stands. */
export const inPorch = (b, lx, lz, d = bowlDist(b, lx, lz)) => Boolean(b.porch) && d < b.porch.rows * b.step - 1e-6 && Math.abs(Math.atan2(lx, lz)) < b.porch.a;
/** The stands' height at a point in the stadium's frame (0 on the field, the concourse and in a gate). */
export function standsAt(st, lx, lz) {
  const b = st.bowl, d = bowlDist(b, lx, lz);
  if (d < 0 || d >= b.depth || inGate(b, lx, lz)) return 0;
  if (b.seats === "back" && lz > 0) return 0; // the bowling hall seats only behind the bowlers (the pins are at +z)
  return inPorch(b, lx, lz, d) ? b.porch.h : (Math.floor(d / b.step) + 1) * b.rise;
}
/** The stands' top tier (m). */
export const standsTop = (st) => Math.ceil(st.bowl.depth / st.bowl.step) * st.bowl.rise;
/**
 * The ground under world (x, z) on a stadium island: 0 on the island, the tiers on the stands; null off every island.
 * `footY` (where your feet are) lets a tier lift you only one step at a time (a wall otherwise: sports/index.js).
 */
export function groundAt(x, z) {
  const st = stadiumAt(x, z);
  if (!st || islandIn(st, x, z) < 0) return null;
  const [lx, lz] = toLocal(st, x, z);
  return standsAt(st, lx, lz);
}
/** The outer wall round the stands' back (m in the stadium's frame): true inside it, where nobody stands (gates aside). */
export function inWall(st, lx, lz) {
  const b = st.bowl, d = bowlDist(b, lx, lz);
  return d >= b.depth && d < b.depth + 1.2 && !inGate(b, lx, lz);
}
/** Where a visitor arrives: just outside the main gate, facing in. */
export function arrival(st) {
  const [x, z] = toWorld(st, 0, -(st.bowl.az + st.bowl.depth + 6));
  return { x, z, ry: st.ry };
}
