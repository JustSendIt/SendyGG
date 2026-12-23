// The Send Moon's orbit and its hollow (UNIVERSE.md §4 "The sky and space", "The Holo Moon"): pure maths, no
// three.js, no DOM. Shared by the 3D client (space.js moves the moon and its colliders, holomoon.js builds the club
// inside) and the server (game/meta/rings.mjs keeps rings out of it and lets its constellation ride along), so all
// agree where the moon is from the clock alone, without a word over the network.
//
// The orbit: the moon circles the islands once a day, level at its height in sky.json, at sky.json's distance from
// `orbit.c`. It keeps opposite the mean sun as seen from longitude `orbit.lon` (a full moon in the south at that
// place's midnight, setting in the west at its dawn), so it turns round the world with the sun, and every screen
// sees it in the same place (the sun itself is each player's own: daynight.js). Like the real one it keeps one face
// to the world: its far side, the dark side, faces out to space, and that is where its one small door is.
//
//   const O = orbitOf(sky.moon);    // null when sky.json's moon has no orbit
//   O.at(ms)                        // { x, y, z, yaw }: its centre, and its turn (its local +z, the door, points out)
//   O.carry([x, y, z], ms)          // a point given in sky.json's frame (the moon at sky.json's p), where it is at ms
//   O.near(p, pad)                  // p is within moon.r + pad of anywhere the moon ever goes (the orbit's torus)
//
// The hollow, in the moon's own frame (its centre at 0, +y up, +z out through the door):
//
//   const H = hollowOf(sky.moon);   // { R, Ri, floorY, floorR, door, porch, stage, booth, dance, walls, … }
//   H.ground(x, z, footY, step)     // the highest floor, stage or porch top under footY + step, or -Infinity
//   H.push(p, r, footY, headY)      // keeps a body out of the shell and the walls (p = { x, y, z }, moved); true if it did
//   H.ray(o, d, maxT)               // how far the camera's ray from o along d gets before the shell, a wall or the floor
//   H.inside(x, y, z)               // inside the club (the inner dome, over the floor), or in the door's tunnel

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
// the world's compass (sun.js): bearing b (from north, clockwise) is N cos b + E sin b on the ground
const A0 = 0.42;
const N = [Math.cos(A0), -Math.sin(A0)];
const E = [Math.sin(A0), Math.cos(A0)];
export const DAY_MS = 86_400_000;

/** The orbit of sky.json's moon `{ p, r, orbit: { c, dayMs, lon } }`, or null. */
export function orbitOf(moon) {
  const o = moon?.orbit;
  if (!o || !Array.isArray(moon.p) || !Array.isArray(o.c)) return null;
  const [cx, cz] = o.c;
  const y = moon.p[1];
  const dist = Math.hypot(moon.p[0] - cx, moon.p[2] - cz);
  const day = o.dayMs ?? DAY_MS;
  const lon = (o.lon ?? 0) * RAD;
  const ref = Math.atan2(moon.p[0] - cx, moon.p[2] - cz); // sky.json's p, as a turn
  /** The moon's bearing from the orbit's centre at ms: opposite the mean sun at `lon`. */
  const bearing = (ms) => (((ms % day) + day) % day) / day * TAU - Math.PI + lon;
  /** Its turn at ms: the direction (sin a, cos a) on the ground from the centre out to it. */
  function turn(ms) {
    const b = bearing(ms);
    const hx = N[0] * Math.cos(b) + E[0] * Math.sin(b), hz = N[1] * Math.cos(b) + E[1] * Math.sin(b);
    return Math.atan2(hx, hz);
  }
  return {
    c: [cx, cz],
    dist,
    y,
    r: moon.r,
    day,
    bearing,
    turn,
    at(ms) {
      const a = turn(ms);
      return { x: cx + Math.sin(a) * dist, y, z: cz + Math.cos(a) * dist, yaw: a };
    },
    /** A point in sky.json's frame (the moon at p), turned round the orbit's centre to where it is at ms. */
    carry(p, ms) {
      const d = turn(ms) - ref, s = Math.sin(d), c = Math.cos(d);
      const x = p[0] - cx, z = p[2] - cz;
      return [cx + x * c + z * s, p[1], cz - x * s + z * c];
    },
    /** p is within r + pad of the moon wherever it is in its day: inside the orbit's torus. */
    near(p, pad = 0) {
      const h = Math.hypot(p[0] - cx, p[2] - cz) - dist;
      return Math.hypot(h, p[1] - y) < moon.r + pad;
    },
  };
}

/** World → the moon's frame (centre m = { x, y, z, yaw }); out may be p. */
export function toMoon(m, p, out = {}) {
  const x = p.x - m.x, y = p.y - m.y, z = p.z - m.z, s = Math.sin(m.yaw), c = Math.cos(m.yaw);
  out.x = x * c - z * s;
  out.y = y;
  out.z = x * s + z * c;
  return out;
}
/** The moon's frame → world; out may be p. */
export function fromMoon(m, p, out = {}) {
  const s = Math.sin(m.yaw), c = Math.cos(m.yaw), x = p.x, z = p.z;
  out.x = m.x + x * c + z * s;
  out.y = m.y + p.y;
  out.z = m.z - x * s + z * c;
  return out;
}

/** The club inside sky.json's moon `{ r, hollow: { inner, floor, door: { w, h }, porch } }`, or null. */
export function hollowOf(moon) {
  const h = moon?.hollow;
  if (!h) return null;
  const R = moon.r, Ri = h.inner, floorY = h.floor;
  const floorR = Math.sqrt(Ri * Ri - floorY * floorY);
  const W = h.door.w, Hd = h.door.h;
  // the door's tunnel runs out through the shell along +z, its floor the club's (out past the shell at the tunnel's
  // roof, where the shell is furthest out); the porch is a ledge outside it
  const outerZ = Math.sqrt(R * R - (floorY + Hd + 1.2) ** 2) + 1;
  const door = { w: W, h: Hd, z0: Math.sqrt(Ri * Ri - (floorY + Hd) ** 2 - (W / 2) ** 2) - 1.5, z1: outerZ };
  const porch = { w: h.porch?.w ?? W + 6, z0: door.z0, z1: outerZ + (h.porch?.d ?? 16) };
  const T = 1.2; // the tunnel's walls and roof
  const SILL = 2.5; // m under the porch or the door's sill that still steps you up onto it
  const walls = [
    { x0: -W / 2 - T, x1: -W / 2, y0: floorY, y1: floorY + Hd + T, z0: door.z0, z1: door.z1 },
    { x0: W / 2, x1: W / 2 + T, y0: floorY, y1: floorY + Hd + T, z0: door.z0, z1: door.z1 },
  ];
  // the stage at the back (opposite the door), the booth on it, and the dance floor between
  const stage = { x0: -30, x1: 30, y0: floorY, y1: floorY + 3, z0: -floorR + 6, z1: -floorR + 34 };
  const booth = { x0: -7, x1: 7, y0: stage.y1, y1: stage.y1 + 1.5, z0: stage.z1 - 9, z1: stage.z1 - 5 };
  const dance = { x: 0, z: -12, r: Math.min(46, floorR * 0.42) };
  const boxes = [...walls, stage, booth];

  const capR2 = (R * (moon.walk ?? 0.8)) ** 2;
  /** The moon's walkable top over (x, z), or -Infinity off its cap. */
  const capTop = (x, z) => (x * x + z * z < capR2 ? Math.sqrt(R * R - x * x - z * z) : -Infinity);
  const inBoxXZ = (b, x, z, pad = 0) => x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad;
  const onFloor = (x, z) => x * x + z * z < (floorR - 0.4) ** 2 || (Math.abs(x) < porch.w / 2 && z > 0 && z < porch.z1);
  /** In the door's tunnel (the gap through the shell), by x and the height of the body. */
  const inDoor = (x, z, footY, headY) => Math.abs(x) < W / 2 && z > 0 && footY > floorY - 0.7 && headY < floorY + Hd + 0.7;

  function ground(x, z, footY, step = 0.55) {
    let g = -Infinity;
    const top = footY + step;
    if (onFloor(x, z) && floorY <= top) g = floorY;
    for (const b of [stage, booth]) if (b.y1 <= top && b.y1 > g && inBoxXZ(b, x, z)) g = b.y1;
    return g;
  }

  function pushBox(b, p, r, footY, headY) {
    if (footY >= b.y1 - 0.05 || headY <= b.y0 || !inBoxXZ(b, p.x, p.z, r)) return false;
    const dx0 = p.x - (b.x0 - r), dx1 = b.x1 + r - p.x, dz0 = p.z - (b.z0 - r), dz1 = b.z1 + r - p.z;
    const m = Math.min(dx0, dx1, dz0, dz1);
    if (m === dx0) p.x = b.x0 - r;
    else if (m === dx1) p.x = b.x1 + r;
    else if (m === dz0) p.z = b.z0 - r;
    else p.z = b.z1 + r;
    return true;
  }

  function push(p, r, footY, headY) {
    let hit = false;
    // the porch and the door's sill catch a body coming in a little under them (flying in low, or sinking on the
    // way): up onto them, a step, not a slide down the shell under the door with no way in
    if (Math.abs(p.x) < W / 2 + 1 && p.z > door.z0 && p.z < porch.z1 && footY < floorY - 0.05 && footY > floorY - SILL) {
      const up = floorY - footY;
      p.y += up;
      footY += up;
      headY += up;
      hit = true;
    }
    const cy = (footY + headY) / 2;
    const d = Math.hypot(p.x, cy, p.z);
    const pad = 0.45;
    if (d > Ri - r - pad && d < R + r + pad) {
      if (inDoor(p.x, p.z, footY, headY)) {
        // in the tunnel: its walls and roof
        const xm = W / 2 - r;
        if (p.x > xm) (p.x = xm), (hit = true);
        else if (p.x < -xm) (p.x = -xm), (hit = true);
        if (headY > floorY + Hd) (p.y -= headY - (floorY + Hd)), (hit = true);
      } else if (!(d > (Ri + R) / 2 && footY >= capTop(p.x, p.z) - 0.6 && capTop(p.x, p.z) > -Infinity)) {
        // the shell: out to whichever side is nearer (standing on the moon's top is the ground's business)
        const to = d > (Ri + R) / 2 ? R + r + pad : Ri - r - pad;
        const k = to / Math.max(1e-6, d);
        p.x *= k;
        p.z *= k;
        p.y += cy * k - cy;
        hit = true;
      }
    }
    // inside: never under the floor
    if (footY < floorY - 0.7 && p.x * p.x + footY * footY + p.z * p.z < Ri * Ri) {
      p.y += floorY - footY;
      hit = true;
    }
    for (const b of boxes) if (pushBox(b, p, r, footY, headY)) hit = true;
    return hit;
  }

  /** The nearer root t > 0 of |o + t d| = rad, entering (sign −1) or leaving (sign +1); Infinity when none. */
  function sphere(o, d, rad, sign) {
    const b = o.x * d.x + o.y * d.y + o.z * d.z;
    const c = o.x * o.x + o.y * o.y + o.z * o.z - rad * rad;
    const disc = b * b - c;
    if (disc <= 0) return Infinity;
    const t = -b + sign * Math.sqrt(disc);
    return t > 0 ? t : Infinity;
  }
  const doorAt = (o, d, t, pad) => {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    return Math.abs(x) < W / 2 + pad && z > 0 && y > floorY - pad && y < floorY + Hd + pad;
  };
  function ray(o, d, maxT) {
    let best = maxT;
    const r0 = Math.hypot(o.x, o.y, o.z);
    const plane = (k, v, at) => {
      if (Math.abs(v) < 1e-6) return;
      const t = (at - k) / v;
      if (t > 0 && t < best) best = t;
    };
    if (r0 < Ri) {
      const t = sphere(o, d, Ri - 0.6, 1);
      if (!doorAt(o, d, t, -0.5)) best = Math.min(best, t);
      if (d.y < 0 && o.y > floorY) plane(o.y, d.y, floorY + 0.35);
    } else if (r0 > R) {
      const t = sphere(o, d, R + 0.6, -1);
      if (!doorAt(o, d, t, 0)) best = Math.min(best, t);
    } else if (inDoor(o.x, o.z, o.y - 0.5, o.y + 0.5)) {
      plane(o.x, d.x, d.x > 0 ? W / 2 - 0.3 : -W / 2 + 0.3);
      if (d.y > 0) plane(o.y, d.y, floorY + Hd - 0.3);
      if (d.y < 0) plane(o.y, d.y, floorY + 0.35);
    }
    return best;
  }

  return {
    R,
    Ri,
    floorY,
    floorR,
    door,
    porch,
    stage,
    booth,
    dance,
    walls,
    ground,
    push,
    ray,
    inDoor,
    onFloor,
    /** Inside the club (the dome over the floor) or in the door's tunnel. */
    inside(x, y, z) {
      if (y >= floorY - 1 && x * x + y * y + z * z < Ri * Ri) return true;
      return Math.abs(x) < porch.w / 2 && z > 0 && z < door.z1 && y > floorY - 1 && y < floorY + Hd + 1;
    },
    /** On the dance floor (local x, z). */
    dancing: (x, z) => (x - dance.x) ** 2 + (z - dance.z) ** 2 < dance.r * dance.r,
  };
}
