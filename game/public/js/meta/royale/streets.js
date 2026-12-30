// Where the island's people laid something: its roads, each city's streets, ring road and plaza, each town's setted
// streets, the lanes from a road's end to them, and the yards round everything else. planOf() draws it all as one picture
// of distances, which the ground's shader reads (royale/setting.js): sharp edges at your feet from a texel every 2 m.
// Pure (node tests import it): it reads the map (royale/map.js) and changes nothing in it.
import { LOT, PLAZA, SQUARE, STREET } from "./map.js";
import { atOnce } from "../../engine/breath.js";
import { pin } from "../../helpers.js";

export const PITCH = 2 * LOT + STREET; // m from one of a city's streets to the next
export const LANE = 4.2, RING = 1, RING_HALF = 4.5, WALK = 3.4; // m: a street's asphalt (half), the ring road past the last lots, its half, a sidewalk
const LANE_IN = 3; // half of a town's or a yard's lane

const segDist = (x, z, [ax, az, bx, bz]) => { const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = pin(((x - ax) * ex + (z - az) * ez) / l2, 0, 1); return Math.hypot(x - ax - ex * t, z - az - ez * t); };
/** How far (x, z) is from a building's body, m (0 inside). */
const bodyDist = (b, x, z) => { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.ry), s = Math.sin(b.ry), u = dx * c - dz * s, v = dx * s + dz * c, [x0, x1, z0, z1] = b.body; return Math.hypot(Math.max(x0 - u, 0, u - x1), Math.max(z0 - v, 0, v - z1)); };

/** A town's streets, [ax, az, bx, bz]: the main one through its middle, and the short one across. */
export function townStreets(p) {
  const c = Math.cos(p.ang), s = Math.sin(p.ang), at = (u, v) => [p.x + u * c - v * s, p.z + u * s + v * c], L = p.r - 5;
  return [[...at(-L, 0), ...at(L, 0)], [...at(0, 0), ...at(0, Math.min(L, 2 * (LOT + 4) + STREET / 2 + LOT / 2))]];
}

/** The lanes that carry each road from where it stops to a street (a town) or the yard (anything else), clear of every building where there's a way. */
export function lanesOf(map) {
  const by = new Map(map.places.map((p) => [p.id, p])), lanes = [];
  for (const R of map.roads) for (const [id, end] of [[R.a, R.pts[0]], [R.b, R.pts[R.pts.length - 1]]]) {
    const p = by.get(id);
    if (!p || p.kind === "city") continue; // (it meets the ring road)
    if (p.kind !== "town") { lanes.push({ place: id, seg: [end[0], end[1], p.x, p.z] }); continue; }
    const near = map.buildings.filter((b) => b.place === id), ways = [];
    for (const [ax, az, bx, bz] of townStreets(p)) for (let i = 0; i <= 24; i++) {
      const x = ax + ((bx - ax) * i) / 24, z = az + ((bz - az) * i) / 24, L = Math.hypot(x - end[0], z - end[1]);
      let room = 9;
      for (let d = 0; d <= L; d += 2) for (const b of near) room = Math.min(room, bodyDist(b, end[0] + ((x - end[0]) * d) / (L || 1), end[1] + ((z - end[1]) * d) / (L || 1)));
      ways.push({ seg: [end[0], end[1], x, z], cost: L + Math.max(0, LANE_IN + 0.6 - room) * 60 });
    }
    lanes.push({ place: id, seg: ways.sort((a, b) => a.cost - b.cost)[0].seg });
  }
  return lanes;
}

/** A city's streets at (x, z): m from the edge of the nearest asphalt (− on it): its rows' streets, its ring, never its plaza. */
export function cityStreet(p, x, z) {
  const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), v = -dx * Math.sin(p.ang) + dz * Math.cos(p.ang), ring = Math.abs(d - p.r - RING) - RING_HALF;
  const k = Math.abs(((((v + p.r) % PITCH) + PITCH) % PITCH) - STREET / 2), row = Math.min(k, PITCH - k) - LANE;
  return Math.min(ring, Math.max(row, d - p.r - RING, PLAZA + 1.5 - d));
}

/** Where the street lamps stand, [x, z, which way its arm reaches]: along each city's streets and each town's, by the curb, clear of every door. */
export function lampsOf(map) {
  const out = [], clear = (id, x, z) => map.buildings.every((b) => b.place !== id || bodyDist(b, x, z) > 1.3);
  for (const p of map.places) {
    const c = Math.cos(p.ang), s = Math.sin(p.ang), at = (u, v) => [p.x + u * c - v * s, p.z + u * s + v * c];
    if (p.kind === "city") {
      for (let v = STREET / 2 - p.r, row = 0; v < p.r; v += PITCH, row++) for (let u = -Math.floor(p.r / 13) * 13, k = row; u < p.r; u += 13, k++) {
        const side = k % 2 ? 1 : -1, w = v + side * (LANE + 0.75), [x, z] = at(u, w);
        if (Math.hypot(u, w) < p.r - 3 && Math.hypot(u, w) > PLAZA + 4 && clear(p.id, x, z)) out.push([x, z, Math.atan2(side * s, -side * c)]);
      }
    } else if (p.kind === "town") for (const [ax, az, bx, bz] of townStreets(p)) {
      const L = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / L, ez = (bz - az) / L;
      for (let d = 7, k = 0; d < L - 3; d += 15, k++) { const side = k % 2 ? 1 : -1, o = side * (STREET / 2 - 1.1), x = ax + ex * d - ez * o, z = az + ez * d + ex * o; if (Math.hypot(x - p.x, z - p.z) > SQUARE + 1 && clear(p.id, x, z)) out.push([x, z, Math.atan2(ez * side, -ex * side)]); }
    }
  }
  return out;
}

const ROAD = 16, YARD = 32; // m: how far each distance reaches in the picture (from −half to +half)
export const REACH = { ROAD, YARD, BODY: 16 };
/**
 * The picture, n × n texels of four bytes: r the nearest asphalt's edge (− on it, ±8 m), g the edge of what's laid
 * (+ inside it, ±16 m), b the nearest building (0 … 16 m), a the place (80 a city, 160 a town, 240 a yard).
 * Worked out in short steps (engine/breath.js); planOf: all at once.
 */
export function* planSteps(map, n = 2048) {
  const S = map.size[0], m = S / n, D = new Uint8Array(n * n * 4), at = (i) => (i + 0.5) * m, cell = (v) => pin(Math.floor(v / m), 0, n - 1);
  for (let i = 0; i < n * n; i++) (D[i * 4] = 255), (D[i * 4 + 2] = 255);
  const each = (x0, z0, x1, z1, fn) => { for (let j = cell(z0); j <= cell(z1); j++) for (let i = cell(x0); i <= cell(x1); i++) fn((j * n + i) * 4, at(i), at(j)); };
  const code = (d, w) => pin(Math.round((d / w + 0.5) * 255), 0, 255), low = (k, v) => { if (v < D[k]) D[k] = v; }, high = (k, v) => { if (v > D[k]) D[k] = v; };
  const alongSeg = (seg, pad, fn) => each(Math.min(seg[0], seg[2]) - pad, Math.min(seg[1], seg[3]) - pad, Math.max(seg[0], seg[2]) + pad, Math.max(seg[1], seg[3]) + pad, (k, x, z) => fn(k, segDist(x, z, seg), x, z));
  const cities = map.places.filter((p) => p.kind === "city"), inCity = (x, z) => cities.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + RING);
  for (const p of map.places) {
    yield;
    const kind = p.kind === "city" ? 80 : p.kind === "town" ? 160 : 240, pad = p.r + YARD / 2;
    each(p.x - pad, p.z - pad, p.x + pad, p.z + pad, (k, x, z) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > pad) return;
      D[k + 3] = kind === 240 && p.kind !== "poi" && d < 8 ? 160 : kind; // (a hamlet's or a landmark's stone stands on setts)
      if (p.kind !== "city") return void high(k + 1, code((p.kind === "town" ? SQUARE + 3 : p.kind === "poi" ? 6 : p.r * 0.34) - d, YARD));
      const e = cityStreet(p, x, z);
      low(k, code(e, ROAD)), high(k + 1, code(Math.max(WALK - e, PLAZA + 1.5 - d), YARD));
    });
  }
  yield;
  for (const R of map.roads) for (let s = 0; s < R.pts.length - 1; s++) alongSeg([...R.pts[s], ...R.pts[s + 1]], R.w / 2 + ROAD / 2, (k, d, x, z) => inCity(x, z) || low(k, code(d - R.w / 2, ROAD)));
  yield;
  for (const p of map.places) if (p.kind === "town") for (const seg of townStreets(p)) alongSeg(seg, STREET / 2 + YARD / 2, (k, d) => high(k + 1, code(STREET / 2 - 0.5 - d, YARD)));
  for (const { seg } of lanesOf(map)) alongSeg(seg, LANE_IN + YARD / 2, (k, d) => high(k + 1, code(LANE_IN - d, YARD)));
  const kindOf = new Map(map.places.map((p) => [p.id, p.kind])), apron = { city: 4.6, town: 3.4 };
  for (const [i, b] of map.buildings.entries()) {
    if (i % 12 === 0) yield;
    const [x0, x1, z0, z1] = b.body, R = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 16, a = apron[kindOf.get(b.place)] ?? 5.5;
    each(b.x - R, b.z - R, b.x + R, b.z + R, (k, x, z) => { const d = bodyDist(b, x, z); low(k + 2, pin(Math.round((d / 16) * 255), 0, 255)), high(k + 1, code(a - d, YARD)); });
  }
  yield;
  for (const o of map.solids) { // (a place to fight over: worn ground round all that stands low in it)
    if (!o.poi || o.y0 > (map.places.find((p) => p.id === o.poi)?.y ?? 0) + 1.5) continue;
    const R = Math.hypot(Math.max(-o.x0, o.x1), Math.max(-o.z0, o.z1)) + 14;
    each(o.x - R, o.z - R, o.x + R, o.z + R, (k, x, z) => { const dx = x - o.x, dz = z - o.z, u = dx * o.c - dz * o.s, v = dx * o.s + dz * o.c, d = Math.hypot(Math.max(o.x0 - u, 0, u - o.x1), Math.max(o.z0 - v, 0, v - o.z1)); high(k + 1, code(3 - d, YARD)); });
  }
  return { data: D, n };
}
export const planOf = (map, n) => atOnce(planSteps(map, n));
