// Where you stand after leaving a building. The door mat is the interact point
// (world.js, radius 3.4 m). A short step keeps you on that mat, so the Act
// button is still "Enter" and the tap that closed the page opens it again.
// A phone's camera also sits further behind you, so the same short step leaves
// the lens in the wall. The spot is far enough for that camera, on ground, and
// outside the mat; if the street ahead is water, a step to either side is tried.

/** Just past the door's interact radius, so "Enter" is not still on. */
export const EXIT_NEAR = 4.1;

/**
 * Metres in front of the door mat. `dist` is the follow camera's distance,
 * `aspect` its width/height (under 0.9 the camera sits further back).
 */
export function exitReach(dist, aspect, { doorGap = 2.3, margin = 1.6, min = EXIT_NEAR, max = 14 } = {}) {
  const pull = (Number(dist) > 0 ? Number(dist) : 8.6) * (Number(aspect) < 0.9 ? 1.22 : 1);
  return Math.min(max, Math.max(min, pull - doorGap + margin));
}

/** Candidate stands, farthest and straight ahead first, then a fan to either side. */
export function exitCandidates(front, { near = EXIT_NEAR, far = 9 } = {}) {
  const end = Math.max(near, far);
  const angles = [0, 0.45, -0.45, 0.9, -0.9, 1.2, -1.2];
  const dists = [];
  for (let d = end; d > near + 0.05; d -= 1.2) dists.push(d);
  dists.push(near);
  const out = [];
  for (const d of dists) {
    for (const a of angles) {
      const yaw = front.ry + a;
      out.push({ x: front.x + Math.sin(yaw) * d, z: front.z + Math.cos(yaw) * d, yaw, d, a });
    }
  }
  return out;
}

/** The first candidate `ground(x, z)` accepts, or null when every one is void. */
export function pickExit(front, ground, opts) {
  for (const s of exitCandidates(front, opts)) if (ground(s.x, s.z)) return s;
  return null;
}
