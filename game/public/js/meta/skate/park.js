// Send Skate's parks as the board sees them: pure maths (no three.js, no DOM), so node tests ride them and the server
// can check a line was possible. A park is a list of pieces (quarter pipes, half pipes, bowls, banks, kickers, boxes,
// ledges, stairs and the mega ramp's long profile), each with its own analytic height and slope, so a wheel stands on
// exactly what's drawn (scene.js draws the same pieces) and the steepest wall still has an exact normal. Grind lines
// (copings, rails, ledge and box edges, the bowl's lip) come with the pieces.
//
//   const park = buildPark(PARKS.land)          or buildPark(PARKS.island, { at: [x, z], ry })
//   park.surface(x, z) → { h, nx, ny, nz, piece } the ground's height and its unit normal there (piece: what it is)
//   park.lines          [{ id, kind, a: [x, y, z], b: [x, y, z], wall?: [nx, nz] }] the grind lines
//   park.linesNear(x, z, r) the lines within r m (a coarse grid)
//   park.spots          [{ id, name, x, y, z, ry }] the drop-in spots
//   park.zones          [{ id, name, ... }] named gaps and areas the trick scorer knows
//
// Axes as the Universe's: x east, z south, y up; a piece's own axes: u forward (ry: yaw 0 looks down +z), w to its right.
import { pin as clamp } from "../../helpers.js";

const G = 9.81;
const EPS = 1e-9;

/** Yaw ry's forward and right on the ground. */
export const fwd = (ry) => [Math.sin(ry), Math.cos(ry)];
export const right = (ry) => [Math.cos(ry), -Math.sin(ry)];

// --- the profiles: one dimension, u along the piece, → [h, dh/du] or null -------------------------------------------

/** A circular transition rising from flat (u = 0) to height H on radius R (H ≤ R): a quarter pipe's face. */
export function arcUp(R, H) {
  const top = Math.min(H, R * 0.985); // (never quite vertical: the coping's lip is still a slope the wheels follow)
  const ue = Math.sqrt(R * R - (R - top) * (R - top));
  return {
    H: top,
    ue,
    at(u) {
      if (u < 0 || u > ue) return null;
      const q = Math.sqrt(Math.max(EPS, R * R - u * u));
      return [R - q, u / q];
    },
  };
}

/** The slope's angle at height h of a transition of radius R (for the docs and the tests). */
export const arcSlopeDeg = (R, H) => (Math.atan2(Math.sqrt(R * R - (R - H) ** 2), R - H) * 180) / Math.PI;

/** A piecewise profile: pieces [{ u0, u1, at(u) → [h, s] }] in order; between them, null (a gap). */
function joined(parts) {
  return (u) => {
    for (const p of parts) if (u >= p.u0 && u <= p.u1) return p.at(u);
    return null;
  };
}

/**
 * The mega ramp's profile along u (m from the tower's back edge): the tower's deck, the roll-in (a convex lip, a
 * straight drop, a concave fillet to the flat), the run-up, the kicker, the gap, the landing (shaped to the flight of a
 * rider at the design speed, a metre under it, so anyone from about 12 to 20 m/s comes down on its slope), a fillet to the
 * flat, and the flat out to the giant quarter pipe (its own piece). All numbers are the build's: buildMega() returns them.
 */
export function megaProfile(o = {}) {
  const top = o.top ?? 27, deck = o.deck ?? 8, theta = ((o.rollDeg ?? 50) * Math.PI) / 180, Rc = o.Rc ?? 10, Rb = o.Rb ?? 16;
  const run = o.run ?? 10, Rk = o.Rk ?? 12, kDeg = o.kickDeg ?? 34, gap = o.gap ?? 15, vd = o.designSpeed ?? 20, below = o.below ?? 1.0;
  const Rl = o.Rl ?? 12, flat = o.flat ?? 14;
  const parts = [];
  const tanT = Math.tan(theta);
  // the deck
  parts.push({ u0: 0, u1: deck, at: () => [top, 0] });
  // the convex lip: from slope 0 to -tanθ
  const u1 = deck + Rc * Math.sin(theta), h1 = top - Rc * (1 - Math.cos(theta));
  parts.push({ u0: deck, u1, at: (u) => { const x = u - deck, q = Math.sqrt(Math.max(EPS, Rc * Rc - x * x)); return [top - (Rc - q), -x / q]; } });
  // the straight drop, down to where the concave fillet takes over
  const hf = Rb * (1 - Math.cos(theta)); // (the fillet's own drop, to the flat at 0)
  const u2 = u1 + (h1 - hf) / tanT;
  parts.push({ u0: u1, u1: u2, at: (u) => [h1 - (u - u1) * tanT, -tanT] });
  // the concave fillet into the flat at 0
  const u3 = u2 + Rb * Math.sin(theta);
  parts.push({ u0: u2, u1: u3, at: (u) => { const x = u3 - u, q = Math.sqrt(Math.max(EPS, Rb * Rb - x * x)); return [Rb - q, -x / q]; } });
  // the run-up
  const u4 = u3 + run;
  parts.push({ u0: u3, u1: u4, at: () => [0, 0] });
  // the kicker: a concave arc to its lip
  const kick = arcUp(Rk, Rk * (1 - Math.cos((kDeg * Math.PI) / 180)));
  const u5 = u4 + kick.ue;
  parts.push({ u0: u4, u1: u5, at: (u) => kick.at(u - u4) });
  // the landing: the design flight from the lip, `below` m under it, from the gap's far side down to where a fillet of
  // radius Rl brings it to the flat
  const k = (kDeg * Math.PI) / 180, vx = vd * Math.cos(k), vy = vd * Math.sin(k), a = G / (2 * vx * vx);
  const fl = (x) => kick.H + (vy / vx) * x - a * x * x - below, fs = (x) => vy / vx - 2 * a * x;
  // the fillet starts where the drop left equals a fillet's own at that slope
  let xf = gap;
  for (let x = gap; x < gap + 80; x += 0.05) {
    const s = -fs(x), ang = Math.atan(Math.max(0, s));
    if (fl(x) <= Rl * (1 - Math.cos(ang)) + 1e-3) { xf = x; break; }
  }
  const angF = Math.atan(Math.max(0, -fs(xf))), u6 = u5 + gap, u7 = u5 + xf, u8 = u7 + Rl * Math.sin(angF);
  // the landing's knuckle: a short flat deck at the gap's far edge (as high as the flight there), so its front is a wall
  parts.push({ u0: u6, u1: u7, at: (u) => [fl(u - u5), fs(u - u5)] });
  parts.push({ u0: u7, u1: u8, at: (u) => { const x = u8 - u, q = Math.sqrt(Math.max(EPS, Rl * Rl - x * x)); return [Math.max(0, Rl - q), -x / q]; } });
  const u9 = u8 + flat;
  parts.push({ u0: u8, u1: u9, at: () => [0, 0] });
  return { at: joined(parts), len: u9, top, deck, lip: { u: u5, h: kick.H, deg: kDeg }, gap: [u5, u6], land: [u6, u8], qpAt: u9, designSpeed: vd, rollIn: [deck, u3] };
}

// --- the pieces -----------------------------------------------------------------------------------------------------
// Each piece: { kind, x, z, ry, ... } in the park's own metres. compile() gives it local(u, w) → [h, du, dw] | null,
// its bounding box, its grind lines, and (box-like pieces) its wall normal for a wheel that hits its side.

function compile(p, idx) {
  const [fx, fz] = fwd(p.ry ?? 0), [rx, rz] = right(p.ry ?? 0);
  const toL = (x, z) => { const dx = x - p.x, dz = z - p.z; return [dx * fx + dz * fz, dx * rx + dz * rz]; };
  const toW = (u, w) => [p.x + u * fx + w * rx, p.z + u * fz + w * rz];
  let local, extent, lines = [], cut = false, rough = false;
  const W2 = (p.w ?? 8) / 2;
  const lineU = (u, h, kind, w0 = -W2, w1 = W2, wall = null) => {
    const a = toW(u, w0), b = toW(u, w1);
    lines.push({ kind, a: [a[0], h, a[1]], b: [b[0], h, b[1]], wall });
  };
  switch (p.kind) {
    case "quarter": {
      // face from u = 0 up to the coping, then the deck (p.deck m), then a drop behind
      const A = arcUp(p.R, p.H), D = p.deck ?? 2;
      local = (u, w) => {
        if (Math.abs(w) > W2) return null;
        if (u >= 0 && u <= A.ue) { const r = A.at(u); return [r[0], r[1], 0]; }
        if (u > A.ue && u <= A.ue + D) return [A.H, 0, 0];
        return null;
      };
      extent = [0, A.ue + D, -W2, W2];
      // the coping faces back down the ramp (-u): a grind on it drops back in that way
      lineU(A.ue, A.H, "coping", -W2, W2, [-fx, -fz]);
      p._top = A.H;
      p._ue = A.ue;
      break;
    }
    case "kicker": {
      // a launch ramp: a concave arc up to its lip at angle p.deg, a flat table of p.table m, then (p.back) a bank down
      const H = p.R * (1 - Math.cos(((p.deg ?? 30) * Math.PI) / 180)), A = arcUp(p.R, H), T = p.table ?? 0, B = p.back ?? 0;
      local = (u, w) => {
        if (Math.abs(w) > W2) return null;
        if (u >= 0 && u <= A.ue) { const r = A.at(u); return [r[0], r[1], 0]; }
        if (u > A.ue && u <= A.ue + T) return [A.H, 0, 0];
        if (B > 0 && u > A.ue + T && u <= A.ue + T + B) return [A.H * (1 - (u - A.ue - T) / B), -A.H / B, 0];
        return null;
      };
      extent = [0, A.ue + T + B, -W2, W2];
      if (T > 0.5) { lineU(A.ue, A.H, "edge", -W2, W2); }
      p._top = A.H;
      break;
    }
    case "bank": {
      // a straight bank from 0 up to H over L, then a deck p.deck long (a drop behind)
      const L = p.L, H = p.H, D = p.deck ?? 0;
      local = (u, w) => {
        if (Math.abs(w) > W2) return null;
        if (u >= 0 && u <= L) return [(H * u) / L, H / L, 0];
        if (u > L && u <= L + D) return [H, 0, 0];
        return null;
      };
      extent = [0, L + D, -W2, W2];
      if (D > 0.4) lineU(L, H, "edge", -W2, W2);
      p._top = H;
      break;
    }
    case "box": {
      // a block: top at h (or sloped from h0 at u = -d/2 to h1 at +d/2: a hubba), d deep (along u), w wide; ledges on
      // its long sides, an edge on its short sides (p.edges: which to grind)
      const d2 = (p.d ?? 2) / 2, h0 = p.h0 ?? p.h, h1 = p.h1 ?? p.h, s = (h1 - h0) / (2 * d2);
      local = (u, w) => (Math.abs(w) > W2 || Math.abs(u) > d2 ? null : [h0 + (u + d2) * s, s, 0]);
      extent = [-d2, d2, -W2, W2];
      const kind = p.ledge ?? "ledge";
      if (p.grind !== false) {
        for (const side of [-1, 1]) {
          const a = toW(-d2, side * W2), b = toW(d2, side * W2);
          if (p.sides !== "ends") lines.push({ kind, a: [a[0], h0, a[1]], b: [b[0], h1, b[1]], wall: [rx * side, rz * side] });
        }
        if (p.sides === "all" || p.sides === "ends") for (const side of [-1, 1]) { const hh = side < 0 ? h0 : h1; lineU(side * d2, hh, kind, -W2, W2, [fx * side, fz * side]); }
      }
      p._box = { d2, W2 };
      p._top = Math.max(h0, h1);
      break;
    }
    case "stairs": {
      // a flight down from height H (at u = 0) in n steps of tread t, w wide: the steps themselves (a bail to land on)
      const n = p.n, t = p.t ?? 0.32, H = p.H, r = H / n;
      local = (u, w) => (Math.abs(w) > W2 || u < 0 || u > n * t ? null : [Math.max(0, H - r * Math.ceil(u / t - 1e-6)), 0, 0]);
      extent = [0, n * t, -W2, W2];
      rough = true;
      p._top = H;
      break;
    }
    case "rail": {
      // a rail: no ground of its own, only a line from (u = 0, y0) to (u = L, y1), w = 0, on posts (scene.js)
      local = () => null;
      extent = [0, p.L, -0.2, 0.2];
      const a = toW(0, 0), b = toW(p.L, 0);
      lines.push({ kind: "rail", a: [a[0], p.y0, a[1]], b: [b[0], p.y1 ?? p.y0, b[1]] });
      break;
    }
    case "profile": {
      // a long profile (the mega ramp): p.prof.at(u) → [h, s] from u = 0 to p.prof.len, w wide
      const pr = p.prof;
      local = (u, w) => {
        if (Math.abs(w) > W2) return null;
        const r = pr.at(u);
        return r ? [r[0], r[1], 0] : null;
      };
      extent = [0, pr.len, -W2, W2];
      p._top = pr.top;
      break;
    }
    case "bowl": {
      // a pool sunk into the ground: a rounded-rectangle floor (a × b half sizes, corner radius rc) at -H, transitions of
      // radius R rising to the coping at 0 (ground level) all round; a deep end (p.deep m deeper toward +u) if asked
      const A = arcUp(p.R, p.H), a = p.a, b = p.b, rc = Math.min(p.rc ?? 2, a, b);
      local = (u, w) => {
        const qx = Math.abs(u) - (a - rc), qz = Math.abs(w) - (b - rc);
        const ox = Math.max(qx, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oz);
        const d = out + Math.min(Math.max(qx, qz), 0) - rc; // signed distance from the floor's rounded rectangle
        if (d > A.ue) return null;
        if (d <= 0) return [-A.H, 0, 0];
        // the gradient of d: out of the floor's rectangle
        let gu, gw;
        if (out > EPS) { gu = (ox / out) * Math.sign(u || 1); gw = (oz / out) * Math.sign(w || 1); }
        else if (qx > qz) { gu = Math.sign(u || 1); gw = 0; } else { gu = 0; gw = Math.sign(w || 1); }
        const r = A.at(d);
        return [-A.H + r[0], r[1] * gu, r[1] * gw];
      };
      const R0 = A.ue;
      extent = [-a - R0, a + R0, -b - R0, b + R0];
      cut = true;
      // the coping all round: the rounded rectangle grown by ue, as a loop of short straight lines
      const off = rc + R0, pts = [];
      for (let q = 0; q < 4; q++) {
        const cx = (q === 0 || q === 3 ? 1 : -1) * (a - rc), cw = (q < 2 ? 1 : -1) * (b - rc);
        const a0 = (q * Math.PI) / 2;
        for (let k = 0; k <= 4; k++) { const t = a0 + (k / 4) * (Math.PI / 2); pts.push([cx + Math.cos(t) * off, cw + Math.sin(t) * off]); }
      }
      for (let i = 0; i < pts.length; i++) {
        const [u0, w0] = pts[i], [u1, w1] = pts[(i + 1) % pts.length];
        if (Math.hypot(u1 - u0, w1 - w0) < 0.05) continue;
        const A0 = toW(u0, w0), B0 = toW(u1, w1);
        const mu = (u0 + u1) / 2, mw = (w0 + w1) / 2, ml = Math.hypot(mu, mw) || 1; // (inward: toward the floor)
        lines.push({ kind: "coping", a: [A0[0], 0, A0[1]], b: [B0[0], 0, B0[1]], wall: [-(mu / ml) * fx - (mw / ml) * rx, -(mu / ml) * fz - (mw / ml) * rz] });
      }
      p._top = 0;
      p._ue = R0;
      break;
    }
    default:
      throw new Error(`skate park: no piece kind ${p.kind}`);
  }
  // the world box round it
  const cs = [toW(extent[0], extent[2]), toW(extent[0], extent[3]), toW(extent[1], extent[2]), toW(extent[1], extent[3])];
  const box = [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))];
  return {
    i: idx,
    p,
    kind: p.kind,
    cut,
    rough,
    box,
    lines,
    toL,
    toW,
    fx, fz, rx, rz,
    /** The height and the world gradient at (x, z), or null off it. */
    at(x, z) {
      const [u, w] = toL(x, z), r = local(u, w);
      if (!r) return null;
      return [r[0], r[1] * fx + r[2] * rx, r[1] * fz + r[2] * rz];
    },
    /** A box-like piece's outward side at (x, z): which of its walls a wheel that came from (ox, oz) hit. */
    wallNormal(ox, oz) {
      const [u, w] = toL(ox, oz), b = p._box;
      if (b) {
        const du = Math.abs(u) - b.d2, dw = Math.abs(w) - b.W2;
        return du > dw ? [fx * Math.sign(u), fz * Math.sign(u)] : [rx * Math.sign(w), rz * Math.sign(w)];
      }
      // a ramp's sides and back: whichever of its local axes the wheel is further out along
      const W2b = (p.w ?? 8) / 2;
      if (Math.abs(w) > W2b - 0.01) return [rx * Math.sign(w), rz * Math.sign(w)];
      return [fx * Math.sign(u - (extent[0] + extent[1]) / 2), fz * Math.sign(u - (extent[0] + extent[1]) / 2)];
    },
  };
}

// --- a park ---------------------------------------------------------------------------------------------------------

const CELL = 16;

/**
 * A park from its plan: pieces placed in the plan's metres, moved to `at` and turned by `ry` (the island puts its
 * plan out in the sea). → the surface, the lines, the spots, the zones.
 */
export function buildPark(plan, { at = [0, 0], ry = 0 } = {}) {
  const [fx, fz] = fwd(ry), [rx, rz] = right(ry);
  // plan metres → world: u along the plan's own z (yaw 0 looks down +z), so a plan's (px, pz) goes to at + px·right… no:
  // simpler: the plan's x axis turns to the world by ry about y, its origin at `at`
  const c = Math.cos(ry), s = Math.sin(ry);
  const T = (px, pz) => [at[0] + px * c + pz * s, at[1] - px * s + pz * c];
  const pieces = plan.pieces.map((p0, i) => {
    const [x, z] = T(p0.x, p0.z);
    return compile({ ...p0, x, z, ry: (p0.ry ?? 0) + ry }, i);
  });
  // the coarse grid of which pieces and lines touch which cell
  const grid = new Map(), lgrid = new Map();
  const key = (i, j) => i * 73856093 + j * 19349663;
  const addTo = (m, x0, z0, x1, z1, v) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = key(i, j);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(v);
    }
  };
  for (const q of pieces) addTo(grid, q.box[0], q.box[1], q.box[2], q.box[3], q);
  const lines = [];
  for (const q of pieces) for (const L of q.lines) {
    const id = lines.length;
    const dx = L.b[0] - L.a[0], dy = L.b[1] - L.a[1], dz = L.b[2] - L.a[2], len = Math.hypot(dx, dy, dz);
    if (len < 0.3) continue;
    const line = { id, piece: q.i, ...L, len, d: [dx / len, dy / len, dz / len] };
    lines.push(line);
    addTo(lgrid, Math.min(L.a[0], L.b[0]) - 1, Math.min(L.a[2], L.b[2]) - 1, Math.max(L.a[0], L.b[0]) + 1, Math.max(L.a[2], L.b[2]) + 1, line);
  }
  const floor = plan.floor ?? 0;
  const bounds = plan.bounds ? (() => { const a = T(plan.bounds[0], plan.bounds[1]), b = T(plan.bounds[2], plan.bounds[3]); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; })() : null;
  const out = { h: 0, nx: 0, ny: 1, nz: 0, piece: null, rough: false };
  /** The ground at (x, z): a bowl cuts below the floor; elsewhere the highest piece, else the floor. */
  function surface(x, z, o = out) {
    let h = floor, gx = 0, gz = 0, piece = null, cutH = Infinity, cutG = null, cutP = null;
    const cell = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (cell) for (const q of cell) {
      if (x < q.box[0] || x > q.box[2] || z < q.box[1] || z > q.box[3]) continue;
      const r = q.at(x, z);
      if (!r) continue;
      if (q.cut) { if (r[0] < cutH) (cutH = r[0]), (cutG = r), (cutP = q); }
      else if (r[0] > h + 1e-6 || (piece && r[0] > h - 1e-6 && Math.abs(r[1]) + Math.abs(r[2]) > Math.abs(gx) + Math.abs(gz))) (h = r[0]), (gx = r[1]), (gz = r[2]), (piece = q);
    }
    if (cutP && cutH < h) (h = cutH), (gx = cutG[1]), (gz = cutG[2]), (piece = cutP);
    const l = Math.hypot(gx, gz, 1);
    o.h = h;
    o.nx = -gx / l;
    o.ny = 1 / l;
    o.nz = -gz / l;
    o.piece = piece;
    o.rough = Boolean(piece?.rough);
    return o;
  }
  const heightAt = (x, z) => surface(x, z, {}).h;
  function linesNear(x, z, r = 1.5) {
    const seen = new Set(), res = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
      for (const L of lgrid.get(key(i, j)) ?? []) if (!seen.has(L.id)) seen.add(L.id), res.push(L);
    }
    return res;
  }
  const spots = (plan.spots ?? []).map((sp) => {
    const [x, z] = T(sp.x, sp.z);
    return { ...sp, x, z, y: heightAt(x, z), ry: (sp.ry ?? 0) + ry };
  });
  const zones = (plan.zones ?? []).map((zn) => {
    const a = T(zn.x0, zn.z0), b = T(zn.x1, zn.z1);
    return { ...zn, x0: Math.min(a[0], b[0]), z0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), z1: Math.max(a[1], b[1]) };
  });
  // (back to the plan's own meters)
  const toPlan = (x, z) => [c * (x - at[0]) - s * (z - at[1]), s * (x - at[0]) + c * (z - at[1])];
  return {
    name: plan.name,
    fence: plan.fence ?? null,
    garden: plan.garden ?? null,
    /** How far (x, z) is inside the poured concrete, m; below 0 on the lawn round it (a park with no lawn: always inside). */
    slabAt: plan.slab ? (x, z) => slabDepth(plan.slab, ...toPlan(x, z)) : () => 99,
    pieces,
    lines,
    spots,
    zones,
    bounds,
    floor,
    surface,
    heightAt,
    linesNear,
    /** The named zone (x, z) is in, or null. */
    zoneAt: (x, z) => zones.find((zn) => x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) ?? null,
    /** Is (x, z) inside the park's skateable bounds (null bounds: everywhere)? */
    inside: (x, z) => !bounds || (x >= bounds[0] && x <= bounds[2] && z >= bounds[1] && z <= bounds[3]),
    toWorld: T,
  };
}

/** The nearest point on line L to p ([x, y, z]): { s (m along), q: [x, y, z], d (m away) }. */
export function nearestOn(L, px, py, pz) {
  const s = clamp((px - L.a[0]) * L.d[0] + (py - L.a[1]) * L.d[1] + (pz - L.a[2]) * L.d[2], 0, L.len);
  const q = [L.a[0] + L.d[0] * s, L.a[1] + L.d[1] * s, L.a[2] + L.d[2] * s];
  return { s, q, d: Math.hypot(px - q[0], py - q[1], pz - q[2]) };
}

// --- the plans ------------------------------------------------------------------------------------------------------
// Every layout here is Sendy's own: a big open park (the land /skate) and a compact one (the Universe's skate island).

export const MEGA = megaProfile();
/** Skate Island's Big Air (Send X Games): a 4.2 m tower, a 0.76 m kicker at 32°, a 4 m gap, landing shaped for 10 m/s. */
export const BIG_AIR = megaProfile({ top: 4.2, deck: 2, rollDeg: 42, Rc: 2, Rb: 4, run: 3, Rk: 5, kickDeg: 32, gap: 4, designSpeed: 10, below: 0.6, Rl: 5, flat: 1.5 });
/** A guard rail along the back of every deck a fall from would hurt: thin, 1.05 m over the deck, and the board meets it. */
function guard(P) {
  const G = (x, z, ry, w, y) => P.push({ kind: "box", x, z, ry, w, d: 0.08, h: y + 1.05, grind: false, sides: "none", guard: y });
  for (const p of [...P]) {
    if (p.kind === "quarter" && p.H >= 1.6) { const A = arcUp(p.R, p.H), u = A.ue + (p.deck ?? 2) - 0.05, [fx, fz] = fwd(p.ry); G(p.x + fx * u, p.z + fz * u, p.ry, p.w, A.H); }
    if (p.kind === "profile") { const [fx, fz] = fwd(p.ry); G(p.x + fx * 0.05, p.z + fz * 0.05, p.ry, p.w, p.prof.top); }
  }
  return P;
}
const QP = (x, z, ry, R, H, w, deck = 2.4) => ({ kind: "quarter", x, z, ry, R, H, w, deck });

/** Where the land's concrete lies: rounded courts round every feature, the paths between them, the walk round the fence. */
const SLAB = {
  courts: [[142, 156, 292, 184, 7], [304, 212, 356, 248, 9], [388, 276, 432, 362, 13], [322, 344, 358, 376, 9], [202, 286, 280, 376, 12], [146, 252, 174, 326, 8], [180, 372, 224, 402, 9]],
  paths: [[13, [240, 292], [240, 244], [226, 180]], [11, [276, 334], [326, 356]], [12, [276, 306], [334, 312], [392, 316]], [11, [240, 262], [308, 230]], [11, [352, 232], [388, 256], [406, 282]], [10, [354, 362], [394, 348]], [11, [170, 300], [206, 318]], [10, [166, 256], [186, 218], [196, 180]], [11, [220, 386], [240, 372]], [16, [240, 370], [240, 420]], [12, [288, 170], [326, 186], [330, 216]]],
  walk: [122, 134, 458, 426, 26, 9], // (round the outside of the fence: its box, its corners, half its width)
};
const boxFar = (x, z, [x0, z0, x1, z1, r]) => { const qx = Math.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2 + r, qz = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + r; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r; };
/** How deep in the slab a point is, m (its shapes run into each other round, as poured corners do). */
export function slabDepth(S, x, z) {
  let d = 99;
  const join = (e) => { const k = 5, h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - (h * h * k) / 4; };
  for (const b of S.courts) join(boxFar(x, z, b));
  for (const [w, ...pts] of S.paths) for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], bx = pts[i + 1][0] - ax, bz = pts[i + 1][1] - az, t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0, 1);
    join(Math.hypot(x - ax - bx * t, z - az - bz * t) - w / 2);
  }
  if (S.walk) join(Math.abs(boxFar(x, z, S.walk)) - S.walk[5]);
  return -d;
}
/**
 * How deep in a land's slab every dot of a picture of it is, n across and m down: put(i, j, d). Only by its edge, `edge` m to
 * either side, is that worked out dot by dot: from one spot to another it changes by no more than how far they are apart, so
 * a square of dots further off is all in or all out, and gets what its middle has. (A step a row of squares: engine/breath.js.)
 */
export function* slabOver(park, n, m, edge, put, [w, h] = LAND_SIZE) {
  const square = (i0, j0, s) => {
    const i1 = Math.min(n, i0 + s), j1 = Math.min(m, j0 + s), far = Math.hypot(((i1 - i0 - 1) / 2 / n) * w, ((j1 - j0 - 1) / 2 / m) * h);
    const d = park.slabAt(((i0 + i1) / 2 / n) * w, ((j0 + j1) / 2 / m) * h);
    if (Math.abs(d) > edge + far + 1e-6) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) put(i, j, d);
    else if (s <= 4) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) put(i, j, park.slabAt(((i + 0.5) / n) * w, ((j + 0.5) / m) * h));
    else for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) i0 + (a * s) / 2 < n && j0 + (b * s) / 2 < m && square(i0 + (a * s) / 2, j0 + (b * s) / 2, s / 2);
  };
  for (let j = 0; j < m; j += 32, yield) for (let i = 0; i < n; i += 32) square(i, j, 32);
}
/** What stands on the lawns inside the fence, where the board and the drawing both find it: trees, lamps by the paths, benches. */
function gardenOf(S, F) {
  let a = 77;
  const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647), trees = [], lamps = [], benches = [];
  const clear = (x, z, l, m) => l.every((o) => Math.hypot(o.x - x, o.z - z) > m), at = () => [Math.floor(F[0] + 5 + rnd() * (F[2] - F[0] - 10)) + 0.5, Math.floor(F[1] + 5 + rnd() * (F[3] - F[1] - 10)) + 0.5];
  for (let k = 0; k < 9000 && lamps.length < 34; k++) { const [x, z] = at(), d = slabDepth(S, x, z); if (d < -0.55 && d > -1.3 && clear(x, z, lamps, 25)) lamps.push({ x, z }); }
  for (let k = 0; k < 9000 && benches.length < 16; k++) {
    const [x, z] = at(), d = slabDepth(S, x, z);
    if (d > -1.2 || d < -2 || !clear(x, z, lamps, 4) || !clear(x, z, benches, 30)) continue;
    const gx = slabDepth(S, x + 0.5, z) - d, gz = slabDepth(S, x, z + 0.5) - d;
    benches.push({ x, z, ry: Math.atan2(gx, gz) }); // (it looks out over the concrete)
  }
  for (let k = 0; k < 6000 && trees.length < 130; k++) { const [x, z] = at(); if (slabDepth(S, x, z) < -4.5 && clear(x, z, trees, 7.5) && clear(x, z, benches, 4)) trees.push({ x, z, k: rnd(), s: rnd() }); }
  return { trees, lamps, benches };
}

/** The land's park, 600 × 600 m with the park in the middle third, inside its fence. */
function landPlan() {
  const P = [];
  const C = [300, 300];
  // 1. the Mega Ramp, running east along the north side: the tower's back at x = 150, z = 170
  const mx = 150, mz = 170, mw = 16;
  P.push({ kind: "profile", x: mx, z: mz, ry: Math.PI / 2, w: mw, prof: MEGA, name: "Mega Ramp" });
  P.push(QP(mx + MEGA.qpAt, mz, Math.PI / 2, 9, 8.6, mw, 3.5)); // the giant quarter pipe at its end
  // 2. the vert ramp (a half pipe, 4.2 m), east-west, south of the mega ramp
  const vx = 330, vz = 230, vF = 8;
  P.push(QP(vx + vF / 2, vz, Math.PI / 2, 4.3, 4.2, 18, 3));
  P.push(QP(vx - vF / 2, vz, -Math.PI / 2, 4.3, 4.2, 18, 3));
  // 3. the big bowl (deep end to the east) and the mini bowl
  P.push({ kind: "bowl", x: 410, z: 300, ry: 0, a: 9, b: 6, rc: 4, R: 3.2, H: 3.1, name: "Big Bowl" });
  P.push({ kind: "bowl", x: 410, z: 345, ry: Math.PI / 2, a: 4.5, b: 3.2, rc: 2.5, R: 2.2, H: 1.9, name: "Mini Bowl" });
  // 4. the mini ramp
  P.push(QP(340 + 3, 360, Math.PI / 2, 2.2, 1.6, 10, 2));
  P.push(QP(340 - 3, 360, -Math.PI / 2, 2.2, 1.6, 10, 2));
  // 5. the street plaza: a raised plaza (1.4 m) with two stair sets, a handrail and a hubba on each, ledges, a manual pad,
  // flat bars, banks to the upper level, a funbox in the middle
  const sx = 240, sz = 320;
  P.push({ kind: "box", x: sx, z: sz - 14, ry: 0, w: 30, d: 8, h: 1.4, sides: "none", grind: false, name: "Upper plaza" });
  P.push({ kind: "stairs", x: sx - 8, z: sz - 10, ry: 0, w: 5, n: 7, H: 1.4, t: 0.34, name: "Seven stair" }); // down to the south
  P.push({ kind: "rail", x: sx - 11, z: sz - 10, ry: 0, L: 7 * 0.34, y0: 1.4 + 0.85, y1: 0.85, name: "Seven stair rail" });
  P.push({ kind: "box", x: sx - 4.8, z: sz - 10 + (7 * 0.34) / 2, ry: 0, w: 0.6, d: 7 * 0.34, h0: 1.4 + 0.5, h1: 0.5, ledge: "ledge", name: "Hubba" });
  P.push({ kind: "stairs", x: sx + 8, z: sz - 10, ry: 0, w: 6, n: 4, H: 1.4, t: 0.5, name: "Four stair" });
  P.push({ kind: "rail", x: sx + 11.6, z: sz - 10, ry: 0, L: 4 * 0.5, y0: 1.4 + 0.8, y1: 0.8, name: "Four stair rail" });
  P.push({ kind: "bank", x: sx + 15 + 4, z: sz - 14, ry: -Math.PI / 2, L: 4, H: 1.4, w: 8, name: "East bank" }); // up from the east
  P.push({ kind: "bank", x: sx - 15 - 4, z: sz - 14, ry: Math.PI / 2, L: 4, H: 1.4, w: 8, name: "West bank" });
  P.push({ kind: "bank", x: sx, z: sz - 18 - 4, ry: 0, L: 4, H: 1.4, w: 12, name: "North bank" });
  // ledges and the manual pad on the lower plaza
  P.push({ kind: "box", x: sx - 10, z: sz + 4, ry: Math.PI / 2, w: 0.7, d: 9, h: 0.45, name: "Long ledge" });
  P.push({ kind: "box", x: sx - 6, z: sz + 9, ry: Math.PI / 2, w: 0.9, d: 6, h: 0.35, name: "Low ledge" });
  P.push({ kind: "box", x: sx + 2, z: sz + 6, ry: Math.PI / 2, w: 2.6, d: 7, h: 0.25, sides: "all", name: "Manual pad" });
  P.push({ kind: "rail", x: sx + 9, z: sz + 2, ry: Math.PI / 2, L: 8, y0: 0.35, name: "Flat bar" });
  P.push({ kind: "rail", x: sx + 9, z: sz + 9, ry: Math.PI / 2, L: 6, y0: 0.6, name: "High bar" });
  // the funbox: a box with banks on its four sides and a ledge along its top
  const fbx = sx + 2, fbz = sz + 20;
  P.push({ kind: "box", x: fbx, z: fbz, ry: 0, w: 6, d: 4, h: 0.9, sides: "all", ledge: "edge", name: "Funbox" });
  P.push({ kind: "bank", x: fbx, z: fbz - 2 - 2.4, ry: 0, L: 2.4, H: 0.9, w: 6 });
  P.push({ kind: "bank", x: fbx, z: fbz + 2 + 2.4, ry: Math.PI, L: 2.4, H: 0.9, w: 6 });
  P.push({ kind: "bank", x: fbx - 3 - 2.4, z: fbz, ry: Math.PI / 2, L: 2.4, H: 0.9, w: 4 });
  P.push({ kind: "bank", x: fbx + 3 + 2.4, z: fbz, ry: -Math.PI / 2, L: 2.4, H: 0.9, w: 4 });
  P.push({ kind: "rail", x: fbx - 2.6, z: fbz + 0.9, ry: Math.PI / 2, L: 5.2, y0: 1.25, name: "Funbox rail" });
  // kickers round the plaza
  P.push({ kind: "kicker", x: sx - 14, z: sz + 22, ry: Math.PI / 2, R: 3, deg: 28, w: 3, name: "Kicker" });
  P.push({ kind: "kicker", x: sx + 18, z: sz + 30, ry: -Math.PI / 2, R: 4, deg: 32, w: 3, table: 3, back: 3, name: "Kicker to table" });
  // quarter pipes closing the plaza's south side
  P.push(QP(sx - 6, sz + 40, 0, 2.6, 2.0, 14, 2));
  P.push(QP(sx + 12, sz + 40, 0, 3.2, 2.8, 12, 2));
  // 6. the big air: a step-up hip and a gap with a long table, west of the plaza
  P.push({ kind: "kicker", x: 160, z: 290, ry: 0, R: 7, deg: 33, w: 6, name: "Big Air kicker" });
  P.push({ kind: "bank", x: 160, z: 290 + 7 * Math.sin((33 * Math.PI) / 180) + 9 + 8, ry: Math.PI, L: 8, H: 7 * (1 - Math.cos((33 * Math.PI) / 180)), w: 10, deck: 3, name: "Big Air landing" });
  // 7. a long rail and a hand rail in the open
  P.push({ kind: "rail", x: 200, z: 380, ry: Math.PI / 2, L: 20, y0: 0.4, name: "Twenty-meter rail" });
  P.push({ kind: "rail", x: 200, z: 392, ry: Math.PI / 2, L: 12, y0: 0.5, y1: 1.6, name: "Up rail" });
  void C;
  const spots = [
    { id: "plaza", name: "Street plaza", x: sx, z: sz + 30, ry: Math.PI },
    { id: "mega", name: "Mega Ramp tower", x: mx + 4, z: mz, ry: Math.PI / 2 },
    { id: "vert", name: "Vert ramp deck", x: vx + vF / 2 + 6.2, z: vz, ry: -Math.PI / 2 },
    { id: "bowl", name: "Big Bowl", x: 410, z: 300 + 9 + 3.2 + 1.2, ry: Math.PI },
    { id: "mini", name: "Mini ramp", x: 340, z: 360, ry: Math.PI / 2 },
    { id: "bigair", name: "Big Air", x: 160, z: 262, ry: 0 },
    { id: "rails", name: "Rail garden", x: 190, z: 386, ry: Math.PI / 2 },
  ];
  const zones = [
    { id: "megagap", name: "Mega Gap", x0: mx + MEGA.gap[0], z0: mz - mw / 2, x1: mx + MEGA.gap[1], z1: mz + mw / 2, gap: true, bonus: 2500 },
    { id: "seven", name: "Seven Stair", x0: sx - 10.5, z0: sz - 10, x1: sx - 5.5, z1: sz - 10 + 7 * 0.34, gap: true, bonus: 400 },
    { id: "four", name: "Four Stair", x0: sx + 5, z0: sz - 10, x1: sx + 11, z1: sz - 8, gap: true, bonus: 250 },
    { id: "biggap", name: "Big Air Gap", x0: 156, z0: 294.5, x1: 164, z1: 299.5, gap: true, bonus: 800 },
  ];
  // the fence round it all, and what grows and stands on the lawns (the drawing's own: setting.js; the board meets each one)
  const fence = [134, 146, 446, 414], garden = gardenOf(SLAB, fence), unseen = { ry: 0, grind: false, sides: "none", hide: true };
  guard(P);
  for (const t of garden.trees) P.push({ kind: "box", x: t.x, z: t.z, w: 0.6, d: 0.6, h: 2.6, ...unseen });
  for (const l of garden.lamps) P.push({ kind: "box", x: l.x, z: l.z, w: 0.3, d: 0.3, h: 4, ...unseen });
  for (const b of garden.benches) P.push({ kind: "box", x: b.x, z: b.z, w: 1.9, d: 0.5, h: 0.46, ...unseen, ry: b.ry });
  for (const x of [231, 249]) P.push({ kind: "box", x, z: 404, w: 1.2, d: 1.2, h: 4, ...unseen }); // (the gate's arch)
  return { name: "Send Skate Park", pieces: P, spots, zones, bounds: [20, 20, 580, 580], floor: 0, slab: SLAB, fence, garden };
}

/** The Universe's skate island: a compact park (about 90 × 70 m) round its own origin. */
function islandPlan() {
  const P = [];
  // a half pipe on the north side
  P.push(QP(4, -24, Math.PI / 2, 3.4, 3.2, 12, 2.4));
  P.push(QP(-4, -24, -Math.PI / 2, 3.4, 3.2, 12, 2.4));
  // a bowl to the east
  P.push({ kind: "bowl", x: 26, z: 4, ry: 0, a: 6, b: 4.5, rc: 3, R: 2.2, H: 1.8, name: "Island Bowl" }); // (shallow: its floor stays above the sea)
  // street bits in the middle and west: a ledge, a manual pad, a flat bar, a hand rail on a three stair, a funbox
  P.push({ kind: "box", x: -22, z: -6, ry: 0, w: 12, d: 5, h: 1.0, sides: "none", grind: false });
  P.push({ kind: "stairs", x: -22, z: -3.5, ry: 0, w: 5, n: 3, H: 1.0, t: 0.4 });
  P.push({ kind: "rail", x: -25, z: -3.5, ry: 0, L: 1.2, y0: 1.8, y1: 0.8 });
  P.push({ kind: "bank", x: -22, z: -8.5 - 3, ry: 0, L: 3, H: 1.0, w: 8 });
  P.push({ kind: "box", x: -6, z: 4, ry: Math.PI / 2, w: 0.7, d: 7, h: 0.45 });
  P.push({ kind: "box", x: 2, z: 10, ry: Math.PI / 2, w: 2.4, d: 6, h: 0.25, sides: "all" });
  P.push({ kind: "rail", x: -2, z: 16, ry: Math.PI / 2, L: 7, y0: 0.35 });
  P.push({ kind: "box", x: -14, z: 14, ry: 0, w: 5, d: 3, h: 0.8, sides: "all", ledge: "edge" });
  P.push({ kind: "bank", x: -14, z: 14 - 1.5 - 2, ry: 0, L: 2, H: 0.8, w: 5 });
  P.push({ kind: "bank", x: -14, z: 14 + 1.5 + 2, ry: Math.PI, L: 2, H: 0.8, w: 5 });
  P.push({ kind: "kicker", x: 12, z: 22, ry: Math.PI, R: 3, deg: 30, w: 3 });
  P.push(QP(-30, 22, 0, 2.4, 1.9, 10, 1.6));
  // Send X Games Big Air: a 4.2 m tower in the north-east, its roll-in, a kicker, a 4 m gap and a landing, running west
  // into the plaza (the big park's Mega Ramp, small: megaProfile)
  const bx = 39.5, bz = -12, bw = 6;
  P.push({ kind: "profile", x: bx, z: bz, ry: -Math.PI / 2, w: bw, prof: BIG_AIR, name: "Big Air" });
  const spots = [
    { id: "middle", name: "The island's plaza", x: 0, z: 0, ry: 0 },
    { id: "pipe", name: "Half pipe deck", x: 4 + 3.4 + 1.2, z: -24, ry: -Math.PI / 2 },
    { id: "bowl", name: "Island Bowl", x: 26, z: 4 + 6 + 2.2 + 1.2, ry: Math.PI },
    { id: "bigair", name: "Big Air tower", x: bx - 1, z: bz, ry: -Math.PI / 2 },
  ];
  const zones = [{ id: "bigairgap", name: "Big Air Gap", x0: bx - BIG_AIR.gap[1], z0: bz - bw / 2, x1: bx - BIG_AIR.gap[0], z1: bz + bw / 2, gap: true, bonus: 1500 }];
  return { name: "Skate Island", pieces: guard(P), spots, zones, bounds: [-42, -36, 42, 34], floor: 0 };
}

export const PARKS = { land: landPlan(), island: islandPlan() };
/** Where Skate Island's middle is in Sendy Universe (skate/island.js): open sea south of the islands, clear of the jet ski
 *  course, the surf breaks, the lily pads and the sunken chests. */
export const ISLAND_AT = [12, -394];
/** The land's size (m): the park is in its middle. */
export const LAND_SIZE = [600, 600];
