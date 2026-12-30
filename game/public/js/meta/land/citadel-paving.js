// What lies underfoot inside the Citadel's walls: the plaza, the avenues, the ring street, an apron round every house and
// stall with a path to its street, a walk along the walls, the Sage's Garden's paths. Everything else is lawn.
// The ground reads it (sendlands-ground.js), the lawn and the town's trees keep off it.
//   const P = yield* pavingSteps(plan, center);  P.at(x, z) → meters inside the paving (< 0: that far out on the lawn)
//   P.map, P.box   the same as a picture: 0 … 1 for −8 … 8 m, box { x0, z0, 1 / side }
import * as THREE from "three";
import { AVENUE_HALF, PLAZA_R, RING_STREET } from "/realm/citadel/land.js";
import { insideWall } from "/realm/citadel/geo.js";

export function* pavingSteps(plan, [CX, CZ]) {
  const rects = [], strips = [], G = plan.garden, S = plan.shrine, L = plan.legends;
  const rect = (x, z, ry, hw, hd) => rects.push([x, z, Math.cos(ry), Math.sin(ry), hw, hd]);
  const strip = (x, z, ry, from, to, half) => strips.push([x + Math.sin(ry) * from, z + Math.cos(ry) * from, x + Math.sin(ry) * to, z + Math.cos(ry) * to, half]);
  for (const o of plan.buildings) rect(o.x, o.y, o.ry, o.w / 2 + 2.2, o.d / 2 + 2.6), strip(o.x, o.y, o.ry, o.d / 2, o.d / 2 + 26, 3.2);
  for (const o of [...plan.booths, ...plan.stalls]) rect(o.x, o.y, o.ry, o.w / 2 + 1.4, o.d / 2 + 1.6), strip(o.x, o.y, o.ry, 0, o.d / 2 + 14, 2.4);
  for (const s of [-1, 1]) rect(L.x + s * L.wing, L.y - 3, 0, L.w / 2 + 2, L.d / 2 + 4);
  const seg = (x, z, [ax, az, bx, bz, r]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return r - Math.hypot(x - ax - dx * t, z - az - dz * t); };
  function at(x, z) {
    const gx = x - G.x, gz = z - G.y, gr = Math.hypot(gx, gz);
    if (gr < G.r + 2) return Math.max(8.8 - gr, Math.min(2.1 - Math.min(Math.abs(gx), Math.abs(gz)), gr), 1.3 - Math.abs(gr - 17.4), 1.6 - Math.abs(gr - G.r - 2)); // (the garden's own paths)
    const dx = x - CX, dz = z - CZ, r = Math.hypot(dx, dz);
    let d = Math.max(PLAZA_R - r, AVENUE_HALF - Math.abs(dx), AVENUE_HALF - Math.abs(dz), RING_STREET[1] - Math.abs(r - RING_STREET[0]), S.r + 3.4 - Math.hypot(x - S.x, z - S.y), 4.2 - insideWall(x, z), 1.6 - Math.abs(gr - G.r - 2));
    if (d > 0) return d;
    for (const [rx, rz, c, s, hw, hd] of rects) { const u = Math.abs((x - rx) * c - (z - rz) * s) - hw, v = Math.abs((x - rx) * s + (z - rz) * c) - hd; d = Math.max(d, u > 0 && v > 0 ? -Math.hypot(u, v) : -Math.max(u, v)); }
    for (const o of strips) d = Math.max(d, seg(x, z, o));
    return d;
  }
  const N = 304, side = 268, x0 = CX - side / 2, z0 = CZ - side / 2, a = new Uint8Array(N * N);
  for (let j = 0; j < N; j++, yield) for (let i = 0; i < N; i++) a[j * N + i] = Math.round(Math.max(0, Math.min(1, 0.5 + at(x0 + ((i + 0.5) / N) * side, z0 + ((j + 0.5) / N) * side) / 16)) * 255);
  const map = new THREE.DataTexture(a, N, N, THREE.RedFormat);
  (map.minFilter = map.magFilter = THREE.LinearFilter), (map.needsUpdate = true);
  return { at, map, box: new THREE.Vector3(x0, z0, 1 / side) };
}
