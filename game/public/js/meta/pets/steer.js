// How a pet keeps up with its Sendling (companion.js): pure maths on plain { x, y, z } objects, no three.js, so Node
// tests run it (meta/test/pets.test.mjs) and every page works out the same motion from the same owner and seed. Other
// players' pets are never sent: each page follows their Sendling's synced position with these, and their idle acts
// come from the Sendling's seed and the wall clock (idleAct), so everyone sees the pet do the same thing.

export const FOLLOW = {
  side: -1.15, // m to its Sendling's right (a Sendling faces +z, so its right is -x: where the pet slot always put it)
  ahead: 0.2, // m in front of its middle while it stands
  trail: 0.35, // m behind once it moves, and 0.11 s of its speed more…
  trailK: 0.11,
  trailMax: 1.7, // …up to this
  flyY: 1.25, // m a flyer hovers over its Sendling's feet (by its shoulder); flying with it, at its side
  w: 4.5, // the spring (rad/s): how quickly it closes on its spot, with no overshoot
  wFar: 8, // …once it has fallen behind
  far: 4, // m: fallen behind (it hurries)
  pop: 18, // m: lost (a warp, a gondola's top, a portal): it pops back in at its spot
  warp: 12, // m its Sendling moved in one frame: a warp
  stuck: 1.2, // s held back by a wall (a railing, a ledge it can't climb) while behind: it pops back in
  vmax: { fly: 28, hop: 11, walk: 11, glide: 12 }, // m/s at most on its own
};

/** A number in [0, 1) from integers (a pet's seed and a moment): the same on every page. */
export function hash01(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Where the pet wants to be (out, world space): beside its Sendling at (ox, oy, oz) facing `yaw` (three.js: about +y,
 * 0 facing +z), moving at `speed`; in front while it stands, falling back the faster it goes; a flyer up by its
 * shoulder (by its side while it flies too). `wander` (m, its own frame) moves the spot round while it idles.
 */
export function restSpot(out, ox, oy, oz, yaw, speed, fly, airborne = false, wander = null) {
  let lx = FOLLOW.side * (fly ? 0.92 : 1);
  let lz = speed > 0.5 ? -Math.min(FOLLOW.trailMax, FOLLOW.trail + speed * FOLLOW.trailK) : FOLLOW.ahead;
  if (wander) (lx += wander.x), (lz += wander.z);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  out.x = ox + lx * c + lz * s;
  out.z = oz - lx * s + lz * c;
  out.y = oy + (fly ? (airborne ? 0.35 : FOLLOW.flyY) : 0);
  return out;
}

/**
 * One step of a critically damped spring (the exact solution: steady at any frame time, never overshooting) from p
 * (moving at v) toward (tx, ty, tz) at stiffness w, its speed held to vmax. Writes p and v.
 */
export function springStep(p, v, tx, ty, tz, dt, w, vmax) {
  const e = Math.exp(-w * dt);
  const x0 = p.x - tx, y0 = p.y - ty, z0 = p.z - tz;
  const jx = v.x + w * x0, jy = v.y + w * y0, jz = v.z + w * z0;
  let nx = tx + (x0 + jx * dt) * e, ny = ty + (y0 + jy * dt) * e, nz = tz + (z0 + jz * dt) * e;
  let vx = (v.x - w * jx * dt) * e, vy = (v.y - w * jy * dt) * e, vz = (v.z - w * jz * dt) * e;
  // never further in a step than its top speed takes it (it runs, it doesn't teleport: that's catchUp's)
  const dx = nx - p.x, dy = ny - p.y, dz = nz - p.z, d = Math.hypot(dx, dy, dz), most = vmax * dt;
  if (d > most && d > 0) {
    const k = most / d;
    (nx = p.x + dx * k), (ny = p.y + dy * k), (nz = p.z + dz * k);
  }
  const sp = Math.hypot(vx, vy, vz);
  if (sp > vmax) (vx *= vmax / sp), (vy *= vmax / sp), (vz *= vmax / sp);
  (p.x = nx), (p.y = ny), (p.z = nz);
  (v.x = vx), (v.y = vy), (v.z = vz);
  return p;
}

/**
 * How it keeps up: "pop" when it's lost (`gap` m from its spot past FOLLOW.pop, its Sendling warped `jump` m in a
 * frame, or a wall has held it back `stuck` s: stuckFor): it reappears at its spot; "hurry" past FOLLOW.far (a stiffer
 * spring); else "follow".
 */
export function catchUp(gap, jump = 0, stuck = 0) {
  if (gap > FOLLOW.pop || jump > FOLLOW.warp || stuck > FOLLOW.stuck) return "pop";
  return gap > FOLLOW.far ? "hurry" : "follow";
}

/**
 * How long (s) a wall has held the pet back: up by dt while the walls pushed it `pushed` m this frame and it is behind
 * (`gap` m from its spot, past most of FOLLOW.far), down by dt otherwise. A ground pet behind a railing its Sendling
 * jumped over is back by its side in FOLLOW.stuck s, not left to fall FOLLOW.pop m behind.
 */
export const stuckFor = (t, dt, pushed, gap) => (pushed > 0.02 && gap > FOLLOW.far * 0.75 ? t + dt : Math.max(0, t - dt));

/**
 * Keeps the pet out of the camera's view of its Sendling: if p sits in the line from the camera (c) to the head (h),
 * short of the head, it's moved out sideways to r from that line. Writes p; returns whether it moved.
 */
export function clearOfView(p, c, h, r = 0.85) {
  const sx = h.x - c.x, sy = h.y - c.y, sz = h.z - c.z, L2 = sx * sx + sy * sy + sz * sz;
  if (L2 < 1e-6) return false;
  const k = ((p.x - c.x) * sx + (p.y - c.y) * sy + (p.z - c.z) * sz) / L2;
  if (k <= 0.02 || k >= 0.9) return false; // behind the camera, or by the head itself
  const qx = c.x + sx * k, qy = c.y + sy * k, qz = c.z + sz * k;
  let dx = p.x - qx, dy = p.y - qy, dz = p.z - qz, d = Math.hypot(dx, dy, dz);
  if (d >= r) return false;
  if (d < 1e-4) {
    // right on the line: out to the side (level, square to the view)
    const l = Math.hypot(sx, sz) || 1;
    (dx = -sz / l), (dy = 0), (dz = sx / l), (d = 1);
  }
  (p.x = qx + (dx / d) * r), (p.y = qy + (dy / d) * r), (p.z = qz + (dz / d) * r);
  return true;
}

/** How long each idle act lasts (s): the wall clock in these steps picks the act. */
export const ACT_S = 6.5;
const ACTS = ["sit", "sit", "look", "look", "perch", "perch", "trick", "wander", "wander", "groom"];
/**
 * What a pet does while its Sendling stands still, from its seed and the wall clock (seconds since 1970: the same
 * moment on every page): { act, angle (where it looks, radians from its Sendling's facing), k (0..1 through the act),
 * wander ({ x, z } m, a little stroll round its spot) }.
 */
export function idleAct(seed, tSec, out = { act: "sit", angle: 0, k: 0, wander: { x: 0, z: 0 } }) {
  const n = Math.floor(tSec / ACT_S);
  out.act = ACTS[Math.floor(hash01(seed, n) * ACTS.length)];
  out.angle = (hash01(seed, n, 2) * 2 - 1) * 1.4;
  out.k = tSec / ACT_S - n;
  const a = hash01(seed, n, 3) * Math.PI * 2, r = out.act === "wander" ? 0.35 + hash01(seed, n, 4) * 0.5 : 0;
  out.wander.x = Math.cos(a) * r;
  out.wander.z = Math.sin(a) * r;
  return out;
}

/** The shortest turn from angle a to b (radians, -π..π). */
export const turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
