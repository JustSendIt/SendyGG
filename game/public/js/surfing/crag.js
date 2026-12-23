// Stone and ice standing in the sea at Send Surfing's spots: stacks, islets, bergs, floes and an arch, each cut by its own
// planes and worn by noise, drawn in the land's own rock (engine/land.js: it needs only where a point is and how it faces).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fbm } from "../meta/nature.js";
import { pin as clamp } from "../helpers.js";

const dressed = (g) => { g.computeVertexNormals(), g.setAttribute("aRd", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(99), 1)); return g; };
/**
 * A stack r m across its middle and h m out of the water at (x, z). cuts: how many planes face it; rough 0 … 1; top 0 a
 * point … 1 flat; notch: how deep the sea has cut it at the waterline; lean [x, z] m its head stands off its foot.
 */
export function stack(x, z, r, h, { rnd, cuts = 9, rough = 1, top = 0.6, notch = 0.12, lean = [0, 0], low = -7, y = 0, around = 52, up = 40, squash = 0.55 + 0.45 * rnd() } = {}) {
  const N = around, M = up, sx = rnd() * 90, turn = rnd() * 6.28, ct = Math.cos(turn), st = Math.sin(turn), P = [], I = [];
  const planes = Array.from({ length: cuts }, () => { const a = rnd() * 6.283, e = (rnd() - 0.32) * 0.9; return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), 0.6 + 0.36 * rnd()]; });
  for (let j = 0; j <= M; j++) {
    const t = j / M, side = clamp(t / 0.76, 0, 1), cap = clamp((t - 0.76) / 0.24, 0, 1), rho = Math.cos((cap * Math.PI) / 2), u = side * (1 - 0.06 * rho * 0) , body = 1.12 - (0.62 - 0.46 * top) * side ** 1.35;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 6.2832;
      let px = Math.cos(a) * rho * body, py = u * 2 - 1 + (1 - top) * 0.55 * (1 - rho) + 0.1 * (1 - rho), pz = Math.sin(a) * rho * body;
      for (const [nx, ny, nz, d] of planes) { const o = px * nx + py * ny * 0.55 + pz * nz - d; if (o > 0) (px -= nx * o), (py -= ny * o * 0.4), (pz -= nz * o); }
      const yy = low + ((py + 1) / 2) * (h - low), k = 1 + rough * (0.36 * fbm(px * 1.3 + sx, yy * 0.045, pz * 1.3, 3, 3) + 0.13 * fbm(px * 4.2, yy * 0.17 + sx, pz * 4.2, 7, 3)) - notch * Math.exp(-(((yy - 0.9) / 1.7) ** 2)) * rho;
      const wx = px * r * k, wz = pz * r * k * squash, l = clamp((yy - 1) / h, 0, 1), dy = rough * h * 0.05 * fbm(px * 2.6 + sx, 3, pz * 2.6, 5, 3) * side;
      P.push(x + wx * ct - wz * st + lean[0] * l, y + yy + dy, z + wx * st + wz * ct + lean[1] * l);
    }
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * N + i, b = j * N + ((i + 1) % N); I.push(a, a + N, b, b, a + N, b + N); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), g.setIndex(I);
  return dressed(g);
}
/** A great arch of the land's stone: from a to b (each [x, z]), its crown h m up, thick m through at the crown. */
export function archway(a, b, h, thick, seed = 3) {
  const [ax, az] = a, [bx, bz] = b, at = (u) => new THREE.Vector3(ax + ((bx - ax) * (u + 1)) / 2, -9 + (1 - Math.abs(u) ** 3.1) * (h + 9), az + ((bz - az) * (u + 1)) / 2);
  const C = new THREE.CatmullRomCurve3([-1, -0.98, -0.9, -0.62, 0, 0.62, 0.9, 0.98, 1].map(at)), n = 130, m = 44, g = new THREE.TubeGeometry(C, n, 1, m, false), p = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    C.getPointAt(i / n, c);
    const e = Math.abs((i / n) * 2 - 1);
    for (let j = 0; j <= m; j++) {
      const k = i * (m + 1) + j, jj = j % m;
      v.fromBufferAttribute(p, i * (m + 1) + jj).sub(c);
      const y = c.y + v.y * thick, t = thick * (1 + 1.5 * e ** 2.2) * (1 + 0.5 * fbm(c.x * 0.03 + v.x * 1.2, y * 0.05, c.z * 0.03 + v.z * 1.2, seed, 4) + 0.14 * fbm(c.x * 0.1 + v.x * 4, y * 0.3, v.z * 4, seed + 4, 3));
      p.setXYZ(k, c.x + v.x * t, c.y + v.y * t * (v.y > 0 ? 1.25 : 0.72), c.z + v.z * t * 0.86);
    }
  }
  g.deleteAttribute("uv");
  return dressed(g);
}
export const heap = (list) => mergeGeometries(list);
