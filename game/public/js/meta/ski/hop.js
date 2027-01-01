// Hopping on a lift out on its line (ski/index.js): flying by a Sky Gondola's cable, or by a chairlift's line (in the
// air, or on the snow under it), E takes a cabin or a chair right there. Pure: where on the line you'd hop on, or null
// when you aren't by it. Not in a station's last stretch: the station's own E is there (the Sky Port, a dock's kiosk, a
// lift's loading spot, its top).
import { LIFT, SKY_PORT } from "./resort.js";

/** How near counts (m): across the line from its centre, how far under and over its rope, and how far from its stations. */
export const HOP = { gondola: { across: 10, under: 12, over: 6, ends: 24 }, lift: { across: 8, over: 4, ends: LIFT.zone + 6 } };

/** By a Sky Gondola's line g ({ bay, ux, uz, wx, wz, L, ropeAt(h) }: scene.js) at (x, y, z): where you'd hop on,
 *  { h (m out from the Sky Port's bay), x, z, y (the rope) }, or null. A cabin hangs SKY_PORT.seat under its rope. */
export function gondolaHop(g, x, y, z) {
  const H = HOP.gondola, dx = x - g.bay.x, dz = z - g.bay.z, h = dx * g.ux + dz * g.uz, w = dx * g.wx + dz * g.wz;
  if (h < H.ends || h > g.L - H.ends || Math.abs(w) > H.across) return null;
  const rope = g.ropeAt(h);
  if (y < rope - SKY_PORT.seat - H.under || y > rope + H.over) return null;
  return { h, x: g.bay.x + g.ux * h, z: g.bay.z + g.uz * h, y: rope };
}
/** By a chairlift L ({ path, len, down, centre(dist) }: resort.js) at (x, y, z), from the snow under it to just over its
 *  rope: where you'd hop on, { dist (m up the line, as its chairs count it), x, z, y (the rope) }, or null. */
export function liftHop(L, x, y, z) {
  const H = HOP.lift, b = L.path[0], ux = -L.down[0], uz = -L.down[1], dx = x - b.x, dz = z - b.z;
  const dist = dx * ux + dz * uz, w = dz * ux - dx * uz;
  if (dist < H.ends || dist > L.len - H.ends || Math.abs(w) > H.across) return null;
  const c = L.centre(dist, {});
  if (y > c.y + H.over) return null;
  return { dist, x: c.x, z: c.z, y: c.y };
}
/** Seconds left riding a loop (a lift's or a gondola's: speedAt(s)) from s to end. */
export function rideLeft(speedAt, s, end) {
  let t = 0;
  for (let k = s; k < end; k += 1) t += Math.min(1, end - k) / speedAt(k + 0.5);
  return t;
}
/** "45 s", "92 s", "2 min 10 s": a ride's time, for a stop on the "Where to?" card (stop-card.js). */
export const rideTime = (s) => (s == null || !Number.isFinite(s) ? "" : s < 99.5 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ""}`);
