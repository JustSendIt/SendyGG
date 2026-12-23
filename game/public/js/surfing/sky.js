// The noise Send Surfing's water, foam and spray are made of (Sendy Universe's surf too): made here, once, nothing loaded.
// (The sky itself is the shared look's: engine/cinema.js; the sea mirrors a picture of it and of its own shore: water.js.)
import * as THREE from "three";
import { mulberry } from "../helpers.js";

let noise = null;
/** A 256² tile that repeats: rg the slope of small ripples, b soft cloudy noise, a a lace of cells (foam). */
export function noiseTexture() {
  if (noise) return noise;
  const N = 256, r = mulberry(20261222), data = new Uint8Array(N * N * 4);
  const lattice = (n) => Float32Array.from({ length: n * n }, () => r());
  const oct = (L, n, x, y) => {
    const fx = (x / N) * n, fy = (y / N) * n, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), at = (p, q) => L[((q + n) % n) * n + ((p + n) % n)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const O = [8, 16, 32, 64, 128].map((n) => [lattice(n), n]);
  const soft = new Float32Array(N * N), wave = new Float32Array(N * N), cell = new Float32Array(N * N);
  // the cells: a jittered grid's points; the lace is where two are about as near
  const C = 20, pts = Array.from({ length: C * C }, (_, k) => [((k % C) + 0.15 + 0.7 * r()) / C, (Math.floor(k / C) + 0.15 + 0.7 * r()) / C]);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      let s = 0, w = 0, amp = 0.5;
      O.forEach(([L, n], i) => {
        const o = oct(L, n, x, y);
        s += o * amp;
        w += (1 - Math.abs(o * 2 - 1)) * amp * (i > 0 ? 1.3 : 0.4);
        amp *= 0.55;
      });
      soft[k] = s / 1.07;
      wave[k] = w;
      const px = x / N, py = y / N, ci = Math.floor(px * C), cj = Math.floor(py * C);
      let d1 = 9, d2 = 9;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const p = pts[((cj + b + C) % C) * C + ((ci + a + C) % C)];
          let dx = Math.abs(p[0] - px), dy = Math.abs(p[1] - py);
          if (dx > 0.5) dx = 1 - dx;
          if (dy > 0.5) dy = 1 - dy;
          const d = Math.hypot(dx, dy) * C;
          if (d < d1) (d2 = d1), (d1 = d);
          else if (d < d2) d2 = d;
        }
      cell[k] = Math.max(0, 1 - (d2 - d1) * 2.6);
    }
  const at = (x, y) => wave[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = y * N + x, gx = (at(x + 1, y) - at(x - 1, y)) * 2.4, gy = (at(x, y + 1) - at(x, y - 1)) * 2.4;
      data[k * 4] = Math.max(0, Math.min(255, 127.5 + gx * 127.5));
      data[k * 4 + 1] = Math.max(0, Math.min(255, 127.5 + gy * 127.5));
      data[k * 4 + 2] = Math.max(0, Math.min(255, soft[k] * 255));
      data[k * 4 + 3] = Math.max(0, Math.min(255, (cell[k] * 0.75 + soft[k] * 0.35) * 255));
    }
  noise = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;
  return noise;
}
