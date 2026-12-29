// Shooting from a car in Send Royale: out of the driver's window, the same on the page and the match server. Pure maths,
// no three.js. Where your head is once you're out depends on where you aim: beside the door for anything ahead, behind or
// on your own side; up over the roof for the far side. A shot leaves from there, never through your own car, and what's out
// of the window can be hit.
//
// The car's own frame, as its model has it (circuit/model.js): +x the driver's side (the left), +y up from the road, +z ahead.
//
//   carDir(d, yaw), carAt(p, yaw, v)     a direction into that frame; a point of it in the world (p: the driver's place)
//   leanSpot(d)                          your eyes, out and aiming along d (the car's frame)
//   overCar(o, d)                        does a line from o along d meet the car itself?
//   clearDir(o, d)                       d, tipped up just enough to clear it
//   leanShot(p, yaw, o, d, clear, ahead) may a shot leave from o? (the server's question; clear: trace.js W.clear)
//   outHit(o, d, far, p, yaw, aim)       a ray against whoever's out of the window: { t, head } | null
import { BODY } from "./trace.js";
import { CAR_SEAT } from "../circuit/cars.js";

export const LEAN = {
  out: 0.28, back: 0.36, // s out over the sill to the first shot, and back into the seat
  glass: 0.16, up: 2.4, // s the window takes to drop; s inside before it goes up again
  hold: 0.9, // s out after the last shot
  least: 0.6, // s you can be hit out there after a shot, whatever your page says
  slack: 1.5, // m a shot may leave from off the spot (a turn, a bump, the page a moment ahead)
};
/** The driver's eyes in the seat, and the middle of the window's sill. */
export const SEAT = { x: 0.38, y: 1.06, z: -0.3 }, SILL = { x: 0.84, y: 0.96, z: -0.08 };
// the car's solid parts: [x half, y0, y1, z0, z1], as the Send Driftline's body stands (royale-window.test.mjs holds them to its model)
const PARTS = [[0.98, 0.12, 0.99, -2.55, -0.9], [0.95, 0.12, 0.95, -0.9, 0.75], [0.97, 0.12, 0.88, 0.75, 1.5], [0.94, 0.12, 0.76, 1.5, 2.2], [0.71, 0.9, 1.31, -1.35, 0.5]];
const HEAD = BODY.headR, CHEST = 0.36; // m: the two balls of you that are out there

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, k) => a + (b - a) * k;

export function carDir(d, yaw, out = {}) {
  const c = Math.cos(yaw), s = Math.sin(yaw), x = d.x, z = d.z;
  (out.x = x * c - z * s), (out.y = d.y), (out.z = x * s + z * c);
  return out;
}
/** p is the driver's place (the match's own), which sits CAR_SEAT.y over the road under the car. */
export function carAt(p, yaw, v, out = {}) {
  const c = Math.cos(yaw), s = Math.sin(yaw), { x, y, z } = v;
  (out.x = p.x + x * c + z * s), (out.y = p.y - CAR_SEAT.y + y), (out.z = p.z - x * s + z * c);
  return out;
}
export const dirOf = ([yaw, pitch], out = {}) => ((out.x = Math.sin(yaw) * Math.cos(pitch)), (out.y = Math.sin(pitch)), (out.z = Math.cos(yaw) * Math.cos(pitch)), out);

/** How far over the roof an aim takes you: 0 out beside the door, 1 up over it. */
export const overRoof = (d) => 1 - smooth(-0.3, 0.02, d.x / (Math.hypot(d.x, d.z) || 1));
export function leanSpot(d, out = {}) {
  const k = overRoof(d), flat = Math.hypot(d.x, d.z) || 1e-6, down = Math.max(0, Math.min(0.5, -d.y / flat)), back = smooth(0.2, -0.9, d.z / flat);
  out.x = mix(1.18, 1.0, k);
  out.y = mix(1.34, 1.68 + down * 0.6, k);
  out.z = 0.02 - back * 0.12;
  return out;
}

/** m along a line (o, d: the car's frame) to the car's own body, or Infinity. */
export function carHit(o, d, far = 8) {
  let best = Infinity;
  for (const [w, y0, y1, z0, z1] of PARTS) {
    let a = 0, b = far;
    for (const [q, v, lo, hi] of [[o.x, d.x, -w, w], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]]) {
      if (Math.abs(v) < 1e-9) { if (q < lo || q > hi) b = -1; continue; }
      const m = (lo - q) / v, n = (hi - q) / v;
      (a = Math.max(a, Math.min(m, n))), (b = Math.min(b, Math.max(m, n)));
    }
    if (a <= b && a < best) best = a;
  }
  return best;
}
export const overCar = (o, d) => carHit(o, d) < Infinity;
/** d (a unit vector, the car's frame), tipped up till it clears the car: the same d when nothing's in its way; null: it can't be. */
export function clearDir(o, d) {
  if (!overCar(o, d)) return d;
  const flat = Math.hypot(d.x, d.z);
  if (flat < 1e-3) return null;
  let lo = Math.atan2(d.y, flat), hi = lo;
  const at = (a) => ({ x: (d.x / flat) * Math.cos(a), y: Math.sin(a), z: (d.z / flat) * Math.cos(a) });
  while (overCar(o, at(hi))) if ((hi += 0.12) > 1.4) return null;
  for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; overCar(o, at(m)) ? (lo = m) : (hi = m); }
  return at(hi);
}

/**
 * May a shot leave from o, along d (both the world's), for a driver at p in a car turned yaw? From about the spot that aim
 * leans out to (ahead: { x, z }, how far the car goes while the shot's on its way), in sight of the seat (no wall between
 * the car and the head out of it), and not through the car itself.
 */
export function leanShot(p, yaw, o, d, clear, ahead = null) {
  const D = carDir(d, yaw), at = carAt(p, yaw, leanSpot(D)), ax = ahead?.x ?? 0, az = ahead?.z ?? 0, L2 = ax * ax + az * az;
  const f = L2 ? Math.max(0, Math.min(1, ((o.x - at.x) * ax + (o.z - at.z) * az) / L2)) : 0;
  const by = { x: p.x + ax * f, y: p.y, z: p.z + az * f };
  if (Math.hypot(o.x - at.x - ax * f, o.y - at.y, o.z - at.z - az * f) > LEAN.slack) return false;
  // (in the car's frame, where the car had got to: a little give, it leans on a slope and turns meanwhile)
  const O = carDir({ x: o.x - by.x, y: o.y - by.y, z: o.z - by.z }, yaw);
  O.y += CAR_SEAT.y;
  const hit = carHit(O, D);
  if (hit < Infinity && carHit({ x: Math.max(O.x, SILL.x + 0.2), y: O.y + 0.25, z: O.z }, D) < Infinity) return false;
  return clear(carAt(p, yaw, SEAT), o);
}

const ball = (o, d, far, c, r) => {
  const x = o.x - c.x, y = o.y - c.y, z = o.z - c.z, b = x * d.x + y * d.y + z * d.z, q = b * b - (x * x + y * y + z * z - r * r);
  if (q < 0) return Infinity;
  const t = -b - Math.sqrt(q);
  return t >= 0 && t <= far ? t : Infinity;
};
/** aim: where they aim, the world's (a unit vector). Their head's ball, and their chest's between it and the sill. */
export function outHit(o, d, far, p, yaw, aim) {
  const s = leanSpot(carDir(aim, yaw)), head = ball(o, d, far, carAt(p, yaw, s), HEAD);
  const chest = ball(o, d, far, carAt(p, yaw, { x: mix(SILL.x, s.x, 0.4), y: mix(SILL.y, s.y, 0.4), z: mix(SILL.z, s.z, 0.4) }), CHEST);
  return head <= chest && head < Infinity ? { t: head, head: true } : chest < Infinity ? { t: chest, head: false } : null;
}
