// The Send Spire's rock, all the way round: what stops you, and what you climb. Pure (no three.js, no DOM), over site.js's
// own table, so what you see is what you bump into and what you hold.
//
// - `solidSpire`: the ground, the walls and the camera's ray round the rock, over the world's own colliders: on foot,
//   flying, on a motorbike or an ATV. `overSnow(x, z)`: the rock stands out of the snow there, for what rides the snow
//   by its height alone (skis, a snowmobile, a mountain bike: ski/index.js, sled/, bike/).
// - `rockWall`: the wall climbflow.js climbs: `a` is metres round the spire at R0 from its axis (to your right as you
//   face the rock), so every side of it climbs, not only the face. Small holds all over it (a jittered grid, the same
//   on every screen), the routes' own big ones where they run.
import { SPIRE } from "./site.js";

const R0 = 60, TAU = Math.PI * 2, CELL = 0.46;
/** A number 0..1 for a cell of the rock, the same on every machine (whole numbers only). */
function hash(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Skis into it: faster than `crash` m/s is a crash (ride.js), slower and they come off; a shelf under `step` m up you step onto. */
export const ROCK = { crash: 11, step: 1.2, foot: 45, slow: 5 };
// foot, slow: this near the rock (m), going no faster than this (m/s), you walk: the snow falls away from it, and skis slid you off (no trail comes nearer than 55 m)

export function solidSpire({ S, groundAt = () => -Infinity, colliders }) {
  const [C0, C1] = S.center;
  const ground0 = colliders.ground, push0 = colliders.push, ray0 = colliders.ray;
  /** Moves p (x, z) out of the rock at the height `at`, r m clear of it: true if it was in it. */
  function out(p, r, at) {
    const dx = p.x - C0, dz = p.z - C1, d = Math.hypot(dx, dz);
    const rho = S.rhoAt(p.x, p.z, at);
    if (!(rho > 0) || d >= rho + r) return false;
    if (d < 1e-6) return (p.x = C0 + rho + r), true;
    const k = (rho + r) / d;
    p.x = C0 + dx * k;
    p.z = C1 + dz * k;
    return true;
  }
  const api = {
    out,
    /** The rock stands `m` over the snow at (x, z). */
    overSnow: (x, z, m = 0.02) => S.near(x, z) && S.heightAt(x, z) > groundAt(x, z) + m,
    /**
     * A skier's step (s: ride.js's state) from [x, z] into the rock: null when they're not in it (or are in the air over
     * it, or lie where they fell, now at the foot of it); else where they stand with their skis off.
     */
    skis(s, from) {
      if (!api.overSnow(s.x, s.z)) return null;
      const h = S.heightAt(s.x, s.z);
      if (s.y > h + 0.25) return null;
      const wall = h - s.y > ROCK.step;
      if (wall || s.crash > 0) {
        if (api.overSnow(from[0], from[1])) out(s, 0.45, Math.max(s.y, groundAt(s.x, s.z)) + 0.6);
        else (s.x = from[0]), (s.z = from[1]);
        s.vx = s.vz = 0;
        if (s.crash > 0) return null;
      }
      return { x: s.x, y: wall ? Math.max(s.y, groundAt(s.x, s.z)) : h, z: s.z };
    },
    /** (x, z) is by the rock's foot, within `m` of where it stands out of the snow: on foot there, never on skis. */
    byFoot(x, z, m = ROCK.foot) {
      if (!S.near(x, z, m)) return false;
      const dx = S.center[0] - x, dz = S.center[1] - z, d = Math.hypot(dx, dz) || 1;
      for (let k = 0; k <= 8; k++) if (api.overSnow(x + (dx / d) * m * (k / 8), z + (dz / d) * m * (k / 8))) return true;
      return false;
    },
    install({ pos = null, vel = null } = {}) {
      colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
        const g = ground0(x, z, footY, step, roofs);
        if (!S.near(x, z)) return g;
        const h = S.heightAt(x, z);
        return h > g && h <= footY + step ? h : g; // (over your feet it's a wall: push's)
      };
      colliders.push = (p, r, footY, headY, step = 0.55) => {
        let hit = push0(p, r, footY, headY, step);
        if (!S.near(p.x, p.z, r + 1)) return hit;
        if (out(p, r, footY + step)) {
          if (p === pos && vel) {
            const dx = p.x - C0, dz = p.z - C1, d = Math.hypot(dx, dz) || 1, vn = (vel.x * dx + vel.z * dz) / d;
            if (vn < 0) (vel.x -= (dx / d) * vn), (vel.z -= (dz / d) * vn);
          }
          hit = true;
        }
        return hit;
      };
      colliders.ray = (o, d, maxT) => {
        const best = ray0(o, d, maxT), end = Math.min(best, maxT);
        if (!S.near(o.x, o.z, end + 2)) return best;
        for (let t = 0.5; t < end; t += 0.5) {
          const x = o.x + d.x * t, z = o.z + d.z * t;
          if (S.near(x, z) && o.y + d.y * t < S.heightAt(x, z) + 0.3) return Math.max(0.3, t - 0.5);
        }
        return best;
      };
      return () => {
        colliders.ground = ground0;
        colliders.push = push0;
        colliders.ray = ray0;
      };
    },
  };
  return api;
}

/** The whole spire as a wall to climb (climbflow.js). groundAt: the snow (it lies high up the back). */
export function rockWall(S, { groundAt = () => -Infinity } = {}) {
  const [C0, C1] = S.center;
  // (a grows to your right as you face the rock: the way the face's own u does)
  const sgn = (() => {
    const p = S.facePoint(1, S.base + 60), q = S.facePoint(0, S.base + 60);
    return Math.sin(Math.atan2(p.z - C1, p.x - C0) - Math.atan2(q.z - C1, q.x - C0)) > 0 ? 1 : -1;
  })();
  const thOf = (a) => S.thC + (sgn * a) / R0;
  const rho = (a, y) => {
    const th = thOf(a);
    return S.rhoAt(C0 + Math.cos(th), C1 + Math.sin(th), y);
  };
  /** Its point at (a, y) (world), `off` m out from the rock along its own way out. */
  function point(a, y, out = { x: 0, y: 0, z: 0 }) {
    const th = thOf(a), r = rho(a, y);
    out.x = C0 + Math.cos(th) * r;
    out.y = y;
    out.z = C1 + Math.sin(th) * r;
    return out;
  }
  /** The rock's way out at (a, y) (unit), over a body's width (no single edge turns you). */
  function normal(a, y, out = { x: 0, y: 0, z: 0 }) {
    const e = 0.7, th = thOf(a), r = rho(a, y), k = R0;
    const dr = ((rho(a + e, y) - rho(a - e, y)) / (2 * e)) * k * sgn; // dρ/dθ
    const lo = Math.max(y - e, floorOf(a, y) + 0.1), hi = Math.max(lo + 0.2, y + e);
    const dy = lipBetween(a, lo, hi) ? 0 : (rho(a, hi) - rho(a, lo)) / (hi - lo);
    const ct = Math.cos(th), st = Math.sin(th), t = dr / Math.max(1, r);
    // f = |p| − ρ(θ, y): its gradient is r̂ − (ρ'/ρ) θ̂ − ρ_y ŷ
    let nx = ct + t * st, ny = -dy, nz = st - t * ct;
    const L = Math.hypot(nx, ny, nz);
    out.x = nx / L;
    out.y = ny / L;
    out.z = nz / L;
    return out;
  }
  const lips = [...S.ledges.map((L) => L.y), S.top];
  function lipBetween(a, y0, y1) {
    for (const L of lips) if (L > y0 && L <= y1 && (L === S.top || rho(a, L - 0.1) - rho(a, L + 0.1) > 1)) return L;
    return null;
  }
  /** What's under you there: the highest shelf at or under y, the base ledge, or the snow. */
  function floorOf(a, y) {
    let f = S.base;
    for (const L of S.ledges) if (L.y <= y - 0.4 && L.y > f && rho(a, L.y - 0.1) - rho(a, L.y + 0.1) > 1) f = L.y;
    const th = thOf(a), r = rho(a, Math.max(y, S.base + 0.1)) + 0.7;
    return Math.max(f, groundAt(C0 + Math.cos(th) * r, C1 + Math.sin(th) * r));
  }
  // the routes' own holds, by cell (their feet's nubs too)
  const byCell = new Map(), key = (i, j) => i * 100003 + j;
  const toA = (u, y) => {
    const p = S.facePoint(u, y), w = Math.atan2(p.z - C1, p.x - C0) - S.thC;
    return (Math.atan2(Math.sin(w), Math.cos(w)) * R0) / sgn;
  };
  for (const R of S.routes)
    for (const h of R.holds) {
      const a = toA(h.u, h.y), k = key(Math.round(a / CELL), Math.round(h.y / CELL));
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push({ a, y: h.y, foot: Boolean(h.footOnly), route: R.id });
    }
  const N = Math.round((TAU * R0) / CELL);
  /** The hold in cell (i, j) of the rock's own grid: { a, y, s (size, m), foot, r } (the same on every screen). */
  function cell(i, j) {
    const w = ((i % N) + N) % N, h1 = hash(w, j * 7 + 1), h2 = hash(w * 3 + 1, j), h3 = hash(w + 11, j * 5 + 3);
    return { a: (i + (h1 - 0.5) * 0.7) * CELL, y: (j + (h2 - 0.5) * 0.7) * CELL, s: 0.05 + 0.07 * h3, foot: h3 < 0.34, r: h2 };
  }
  // the prow over the exit: its underside is a roof (you go round it)
  const roofY = S.exit.box.y0 - 1.3, roofA = toA(SPIRE.exit.half + 1, S.top - 4);
  const wall = {
    R0, sgn, point, normal, toA, cell, CELL, rho, top: S.top,
    pace: 1.5, // (546 m of it: about three minutes to the summit)
    round: 5, // (the prow's width)
    k(a, y) {
      const r = rho(a, y), e = 0.8, d = ((rho(a + e, y) - rho(a - e, y)) / (2 * e)) * R0;
      return Math.min(3, Math.hypot(r, d) / R0);
    },
    grab: (a, y) => (y > S.top + 1 || (Math.abs(a) < roofA && y > roofY && y < S.top + 1) ? 0 : byCell.has(key(Math.round(a / CELL), Math.round(y / CELL))) ? 1 : 0.72),
    steep(a, y) {
      const n = normal(a, y);
      return 90 - (Math.asin(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
    },
    lip(a, y0, y1) {
      const L = lipBetween(a, y0, y1);
      return L == null ? null : { y: L, top: L === S.top };
    },
    floor: floorOf,
    hold(a, y, foot) {
      const i = Math.round(a / CELL), j = Math.round(y / CELL);
      let best = null, bd = 0.52;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          for (const h of byCell.get(key(i + di, j + dj)) ?? []) {
            if (h.foot && !foot) continue;
            const d = Math.hypot(h.a - a, h.y - y) - 0.12; // (a route's own hold first)
            if (d < bd) (bd = d), (best = h);
          }
          const h = cell(i + di, j + dj);
          if (h.foot && !foot) continue;
          const d = Math.hypot(h.a - a, h.y - y);
          if (d < bd) (bd = d), (best = h);
        }
      return best && { a: best.a, y: best.y };
    },
    /** A world point in the rock's frame: { a, w } (w: m out from the rock at that height). */
    at(x, z, y) {
      let w = (Math.atan2(z - C1, x - C0) - S.thC) * sgn;
      w = Math.atan2(Math.sin(w), Math.cos(w));
      return { a: w * R0, w: Math.hypot(x - C0, z - C1) - rho(w * R0, y) };
    },
  };
  return wall;
}
