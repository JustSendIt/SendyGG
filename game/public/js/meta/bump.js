// Vehicles bumping into each other (UNIVERSE.md §4): every Send Jet Ski, Send Snowmobile, bike, motorbike and Send Sky
// Circuit car in the world, parked or ridden, yours or another rider's, is solid to every other. Pure maths, no
// three.js (the tests run it in Node).
//
// In plan a vehicle is a capsule: a segment down its middle (from `back` to `front` m along its heading) swollen by `r`
// m, its length and beam as drawn. Two that overlap are pushed apart along the line between their segments' nearest
// points and trade momentum along it as two bodies of their masses do, bouncing a little (`restitution`) and rubbing
// (`friction`); a blow off its middle turns one (`spin`). One far enough over another (in the air) passes over it.
// A head-on at speed (closing faster than `crash` m/s) throws the rider off, as a tree does.
//
// Each screen moves only its own: the vehicle you ride and the parked ones (`moves`: both take the blow). Another
// rider's is moved by their own screen, where yours meets it too: here it's a body of its mass moving as it's seen to
// move, and it's yours that gets out of the way.
//
//   const bumps = createBumps();                        (world.js: meta.bumps)
//   bumps.add(() => [{ kind: "jet", h, moves: true }]);  each source lists its vehicles (h: x, y, z, yaw, vx, vz, r)
//   const hits = bumps.hit({ kind, h });                 after a vehicle's physics step: [{ hit, x, z, other }]
import { pin01 as clamp01 } from "../helpers.js";

export const BUMP = {
  shapes: {
    jet: { back: -1.26, front: 1.05, r: 0.68, mass: 420 }, // the hull from stern to bow, its beam (no rockets' fire)
    sled: { back: -0.95, front: 1.14, r: 0.61, mass: 330 }, // the track's end to the ski tips, the skis' stance
    bike: { back: -0.62, front: 0.62, r: 0.32, mass: 95 }, // a mountain bike and its rider: axle to axle, the bars' width
    moto: { back: -0.78, front: 0.78, r: 0.38, mass: 190 }, // a motocrosser and its rider: axle to axle, the bars' width
    atv: { back: -0.6, front: 0.62, r: 0.62, mass: 265 }, // a Send ATV and its rider (atv/physics.js): axle to axle, its tyres' width
    car: { back: -1.45, front: 1.45, r: 0.98, mass: 1550 }, // a Send Sky Circuit car (circuit/cars.js): nose to tail, its width
  },
  restitution: 0.3, // how much of the closing speed comes back as a bounce
  friction: 0.25, // how hard two rub sideways as they meet
  spin: 0.6, // how much of a blow off the middle turns one (the rest just shoves it)
  high: 1.6, // m: one this far over another passes over it
  crash: 15, // m/s closing: a head-on this hard throws the rider off
};

/** A vehicle's capsule in plan: its segment's ends (a: back, b: front) and its radius. */
export function capsuleOf(kind, x, z, yaw, out = {}) {
  const S = BUMP.shapes[kind] ?? BUMP.shapes.jet, fx = Math.sin(yaw), fz = Math.cos(yaw);
  out.ax = x + fx * S.back;
  out.az = z + fz * S.back;
  out.bx = x + fx * S.front;
  out.bz = z + fz * S.front;
  out.r = S.r;
  return out;
}

/** The nearest points of segments p1–q1 and p2–q2 (in plan): [x1, z1, x2, z2]. */
function nearest(p1x, p1z, q1x, q1z, p2x, p2z, q2x, q2z, out) {
  const d1x = q1x - p1x, d1z = q1z - p1z, d2x = q2x - p2x, d2z = q2z - p2z, rx = p1x - p2x, rz = p1z - p2z;
  const a = d1x * d1x + d1z * d1z, e = d2x * d2x + d2z * d2z, f = d2x * rx + d2z * rz;
  let s, t;
  if (a < 1e-9 && e < 1e-9) (s = 0), (t = 0);
  else if (a < 1e-9) (s = 0), (t = clamp01(f / e));
  else {
    const c = d1x * rx + d1z * rz;
    if (e < 1e-9) (t = 0), (s = clamp01(-c / a));
    else {
      const b = d1x * d2x + d1z * d2z, den = a * e - b * b;
      s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) (t = 0), (s = clamp01(-c / a));
      else if (t > 1) (t = 1), (s = clamp01((b - c) / a));
    }
  }
  out[0] = p1x + d1x * s;
  out[1] = p1z + d1z * s;
  out[2] = p2x + d2x * t;
  out[3] = p2z + d2z * t;
  return out;
}

const CA = {}, CB = {}, NP = [0, 0, 0, 0];
/**
 * Where two vehicles touch (each { kind, x, y, z, yaw }): null apart (or one well over the other), else
 * { nx, nz } (unit, from b toward a), how deep they overlap, and the point between them.
 */
export function contact(a, b) {
  if (Math.abs(a.y - b.y) > BUMP.high) return null;
  capsuleOf(a.kind, a.x, a.z, a.yaw, CA);
  capsuleOf(b.kind, b.x, b.z, b.yaw, CB);
  const reach = CA.r + CB.r;
  if (Math.abs(a.x - b.x) > 6 + reach || Math.abs(a.z - b.z) > 6 + reach) return null;
  nearest(CA.ax, CA.az, CA.bx, CA.bz, CB.ax, CB.az, CB.bx, CB.bz, NP);
  let nx = NP[0] - NP[2], nz = NP[1] - NP[3];
  const d = Math.hypot(nx, nz);
  if (d >= reach) return null;
  if (d > 1e-6) (nx /= d), (nz /= d);
  else {
    // (their middles cross: apart from each other's middles, or sideways)
    const cx = a.x - b.x, cz = a.z - b.z, c = Math.hypot(cx, cz);
    if (c > 1e-6) (nx = cx / c), (nz = cz / c);
    else (nx = Math.cos(a.yaw)), (nz = -Math.sin(a.yaw));
  }
  return { nx, nz, depth: reach - d, x: (NP[0] + NP[2]) / 2, z: (NP[1] + NP[3]) / 2 };
}

/**
 * Bumps vehicle a (one this screen moves: { kind, h }) off b ({ kind, h, moves }: a parked one here moves too; another
 * rider's doesn't, it's seen moving at h.vx, h.vz). Moves them apart and trades their momentum. → null, or how hard
 * they closed (m/s) and where.
 */
export function bump(a, b) {
  const A = a.h, B = b.h;
  const c = contact({ kind: a.kind, x: A.x, y: A.y, z: A.z, yaw: A.yaw }, { kind: b.kind, x: B.x, y: B.y, z: B.z, yaw: B.yaw });
  if (!c) return null;
  const SA = BUMP.shapes[a.kind] ?? BUMP.shapes.jet, SB = BUMP.shapes[b.kind] ?? BUMP.shapes.jet;
  const ia = 1 / SA.mass, ib = 1 / SB.mass;
  // apart: a parked one here takes its share; another rider's screen moves theirs, so a goes all the way
  const share = b.moves ? ia / (ia + ib) : 1;
  A.x += c.nx * c.depth * share;
  A.z += c.nz * c.depth * share;
  if (b.moves) (B.x -= c.nx * c.depth * (1 - share)), (B.z -= c.nz * c.depth * (1 - share));
  // the blow along the line between them (only while they close), and the rub across it
  const rvx = A.vx - (B.vx ?? 0), rvz = A.vz - (B.vz ?? 0), vn = rvx * c.nx + rvz * c.nz;
  if (vn >= 0) return { hit: 0, x: c.x, z: c.z };
  const j = (-(1 + BUMP.restitution) * vn) / (ia + ib);
  const tx = -c.nz, tz = c.nx, vt = rvx * tx + rvz * tz;
  const jt = Math.max(-BUMP.friction * j, Math.min(BUMP.friction * j, -vt / (ia + ib)));
  const Jx = c.nx * j + tx * jt, Jz = c.nz * j + tz * jt;
  A.vx += Jx * ia;
  A.vz += Jz * ia;
  turn(A, SA, Jx, Jz, c);
  if (b.moves) {
    B.vx -= Jx * ib;
    B.vz -= Jz * ib;
    turn(B, SB, -Jx, -Jz, c);
  }
  return { hit: -vn, x: c.x, z: c.z };
}
// a blow off a vehicle's middle turns it (its yaw rate h.r: a right turn lowers its yaw)
function turn(h, S, Jx, Jz, c) {
  const px = c.x - h.x, pz = c.z - h.z, len = S.front - S.back + 2 * S.r, I = (S.mass * (len * len + 4 * S.r * S.r)) / 12;
  h.r = (h.r ?? 0) + (BUMP.spin * (Jx * pz - Jz * px)) / I;
}

/** Every vehicle in the world, from the sources that keep them (the jet skis, the snowmobiles, other riders). */
export function createBumps() {
  const sources = new Set();
  return {
    /** A source: () => [{ kind, h, moves }]. Returns its remover. */
    add(fn) {
      sources.add(fn);
      return () => sources.delete(fn);
    },
    /** Every vehicle there is now. */
    all() {
      const out = [];
      for (const fn of sources) for (const v of fn()) out.push(v);
      return out;
    },
    /** Bumps `me` ({ kind, h }) off every other vehicle it touches: [{ hit, x, z, other }]. */
    hit(me) {
      const out = [];
      for (const fn of sources)
        for (const v of fn()) {
          if (v.h === me.h) continue;
          const r = bump(me, v);
          if (r) out.push({ ...r, other: v });
        }
      return out;
    },
  };
}
