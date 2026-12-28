// The sports played by hand (VR: sports/hands.js), pure: what a ball does off something you swing. The page works it out
// as your racket meets the ball it draws, and shows it at once; the server (meta/sports-rewind.mjs) checks it against the
// ball it had at that moment and plays on from there with the very same rules. All in a field's frame, meters and seconds.
import { clamp, wrapPi } from "../core.js";

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const size = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => ((s) => [a[0] / s, a[1] / s, a[2] / s])(size(a) || 1);

/**
 * A ball at `v` met by a flat face moving at `r`, its normal `n`: it comes back off the face, `e` of the speed they meet
 * at given back. Nobody holds a controller quite as they'd hold a racket, so a fast swing's own way counts as much as the
 * face's. Answers the ball's new velocity; null while they part.
 */
export function offFace(v, r, n, e) {
  const fast = size(r), rel = [v[0] - r[0], v[1] - r[1], v[2] - r[2]];
  let face = dot(rel, n) > 0 ? [-n[0], -n[1], -n[2]] : n;
  if (fast > 1.5) {
    const way = unit(r), k = 0.55 * clamp((fast - 1.5) / 3, 0, 1);
    if (dot(way, face) < 0) return null; // (the racket's going away from it)
    face = unit(face.map((c, i) => c * (1 - k) + way[i] * k));
  }
  const into = dot(rel, face);
  if (into >= 0) return null;
  return v.map((c, i) => c - (1 + e) * into * face[i]);
}

/** How near a ball going from `a` to `b` comes to a rod from `p` to `q` (both as the rod sees it): { d, at (along the rod, 0 … 1), k (along the ball's way) }. */
export function nearRod(a, b, p, q) {
  const u = b.map((c, i) => c - a[i]), w = q.map((c, i) => c - p[i]), o = a.map((c, i) => c - p[i]);
  const uu = dot(u, u), ww = dot(w, w) || 1e-9, uw = dot(u, w), uo = dot(u, o), wo = dot(w, o), den = uu * ww - uw * uw;
  let k = den > 1e-9 ? clamp((uw * wo - ww * uo) / den, 0, 1) : 0;
  const at = clamp((uw * k + wo) / ww, 0, 1);
  if (uu > 1e-9) k = clamp((uw * at - uo) / uu, 0, 1);
  return { d: Math.hypot(...o.map((c, i) => c + u[i] * k - w[i] * at)), at, k };
}

/** Of `list` ({ x, z }), the one a throw out of `b` at `v` points nearest to, within `most` rad: { to, d (m), off (rad, the throw's way less theirs) }, or null. */
export function toward(b, v, list, most) {
  const way = Math.atan2(v[0], v[2]);
  let best = null;
  for (const to of list) {
    const dx = to.x - b[0], dz = to.z - b[2], d = Math.hypot(dx, dz), off = wrapPi(way - Math.atan2(dx, dz));
    if (d > 0.8 && Math.abs(off) < most && (!best || Math.abs(off) + d * 0.004 < Math.abs(best.off) + best.d * 0.004)) best = { to, d, off };
  }
  return best;
}

/** The ball a move says it hit is about where this server's was, and near enough to whoever hit it. */
export const near = (a, ball, b, most = 1.9, arm = 3.4) => Math.hypot(ball.x - b[0], ball.y - b[1], ball.z - b[2]) < most && Math.hypot(a.x - b[0], a.z - b[2]) < arm && b[1] < 3.6;
/** Puts the ball where the move had it, going as it went (never faster than `most`). */
export function sent(ball, m, most) {
  const s = size(m.v), k = s > most ? most / s : 1;
  Object.assign(ball, { x: m.b[0], y: Math.max(0.03, m.b[1]), z: m.b[2], vx: m.v[0] * k, vy: m.v[1] * k, vz: m.v[2] * k });
}
