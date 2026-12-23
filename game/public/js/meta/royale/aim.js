// Where a shot goes, the same on the page and the match server (Send Royale and its Arenas): pure maths, no three.js.
//
// The page draws your tracer the moment you fire and the server traces the shot that counts. They agree because the
// spread is not a dice roll on the server alone: it is worked out from the shot's own number (each shot you fire
// counts up), so both ends turn the same aim into the same bullet, round for round. What opens the spread:
//
//   - the gun's own cone, hip or aimed down the sights (arsenal.js spread, ads; degrees);
//   - moving: up to twice as wide at a full run, eased in from a walk, no step at a threshold;
//   - heat: each shot adds some (heavier recoil, more), and it cools in about a quarter of a second a shot;
//   - the first shot, aimed and standing still, cooled: dead on the dot (a single bullet, not a shotgun's pellets).
//
//   coneOf(G, { ads, spd, heat })   the cone's half-angle (radians)
//   heatAfter(heat, dt, G)          the heat a shot leaves, dt s after the last (cooled, then this shot's added)
//   cool(heat, dt)                  the heat dt s on, no shot
//   spreadDir(d, cone, seed, k)     d (unit) turned within the cone, the same for the same seed and pellet k
//   seedOf(pid, n)                  a shot's seed: who fired it and its number
//   aimFrom(origin, dir, eye)       where the camera's ray starts counting (third person: level with you, never behind)

export const RUN = 8.8; // m/s: a run (player.js), the speed the spread is widest at
export const HEAT = { cool: 4, max: 3 }; // heat lost a second; the most it builds to
const MOVE_FROM = 1, MOVE_MAX = 1; // m/s the spread starts opening at; how much wider at a full run (× 1 + this)
const HEAT_OPEN = 0.22; // × the cone per unit of heat
const STILL = 1.5, COLD = 0.05; // m/s still enough, and heat cool enough, for the first aimed shot to go on the dot

export const heatAdd = (G) => 0.35 + (G?.recoil ?? 1) * 0.08;
export const cool = (heat, dt) => Math.max(0, (heat || 0) - Math.max(0, dt) * HEAT.cool);
export const heatAfter = (heat, dt, G) => Math.min(HEAT.max, cool(heat, dt) + heatAdd(G));

export function coneOf(G, { ads = false, spd = 0, heat = 0 } = {}) {
  if (!G) return 0;
  if (ads && (G.pellets ?? 1) <= 1 && spd < STILL && heat < COLD) return 0;
  const move = 1 + Math.min(MOVE_MAX, Math.max(0, spd - MOVE_FROM) / (RUN - MOVE_FROM));
  const base = (ads ? G.ads : G.spread) * ((G.pellets ?? 1) > 1 ? 1 : 0.5); // (a single bullet's spread is half its cone)
  return (base * move * (1 + Math.min(HEAT.max, heat) * HEAT_OPEN) * Math.PI) / 180;
}

/** A 32-bit hash of a string: a player's id as a number. */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export const seedOf = (pid, n) => (Math.imul(hashStr(String(pid)), 2654435761) ^ Math.imul((n | 0) + 1, 40503)) >>> 0;

/** Two values in [0, 1) from a seed and a pellet's index (a small mixing hash). */
function pair(seed, k) {
  let h = (seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  const a = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = Math.imul(h ^ 0x27d4eb2f, 0x165667b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  return [a, ((h ^ (h >>> 16)) >>> 0) / 4294967296];
}

/** d turned to a point within the cone, spread evenly over its disc: from seed and k, or from rand() if no seed. */
export function spreadDir(d, cone, seed = null, k = 0, rand = Math.random) {
  if (!(cone > 0)) return d;
  const [u, v] = seed == null ? [rand(), rand()] : pair(seed, k);
  const a = u * Math.PI * 2, r = Math.sqrt(v) * Math.tan(cone);
  let ux = -d.z, uz = d.x, ul = Math.hypot(ux, uz);
  if (ul < 1e-6) (ux = 1), (uz = 0), (ul = 1);
  ux /= ul; uz /= ul;
  const vx = d.y * uz, vy = d.z * ux - d.x * uz, vz = -d.y * ux; // (d × u)
  const x = d.x + (ux * Math.cos(a) + vx * Math.sin(a)) * r, y = d.y + vy * Math.sin(a) * r, z = d.z + (uz * Math.cos(a) + vz * Math.sin(a)) * r, l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
}

/** How far along the camera's ray to start looking for what the crosshair is on: level with your eyes (so a wall or a
 *  bush between the camera and you, over the shoulder, is never what you aim at), never behind the camera. */
export function aimFrom(origin, dir, eye) {
  return Math.max(0, (eye.x - origin.x) * dir.x + (eye.y - origin.y) * dir.y + (eye.z - origin.z) * dir.z);
}
