// A big mesh in lots: its triangles sorted so that neighbors stand together, and cut in about two hundred, so that only those
// in view need drawing (thin.js). Nothing but numbers in here, so a helper beside the page can do it (cut-worker.js).
//   a mesh, as plain numbers: { count: its points, index: its index's array or null, start, end: what of it is drawn,
//                               P: its points, list: all it has of each point, for one with no index }
//   a row of numbers { a, s, o, n, by }: number k of point i is a[i * s + o + k] * by, k < n

const LOTS = 200; // lots a mesh is cut in, about
const EVERY = 4096; // points or triangles from one breath to the next

/** An index, as short as its points let it be. */
export const packed = (list, n) => (n > 65535 ? list : new Uint16Array(list));

/** For a mesh with no index, three points to a triangle: which of them are the same in everything (each as its first). */
export function* sameIn({ count: n, list }) {
  for (const d of list) if (d.a.BYTES_PER_ELEMENT === 4) d.a = new Uint32Array(d.a.buffer, d.a.byteOffset, d.a.length); // (to the bit)
  const mask = (1 << (33 - Math.clz32(n))) - 1, at = new Int32Array(mask + 1).fill(-1), to = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let h = 0x2f;
    for (const { a, s, o, n: k } of list) for (let j = i * s + o, e = j + k; j < e; j++) (h = Math.imul(h ^ a[j], 0x9e3779b1)), (h ^= h >>> 15);
    for (h &= mask; ; h = (h + 1) & mask) {
      const f = at[h];
      if (f < 0) {
        at[h] = to[i] = i;
        break;
      }
      let is = true;
      for (const { a, s, o, n: k } of list) for (let j = 0; is && j < k; j++) is = a[i * s + o + j] === a[f * s + o + j];
      if (is) {
        to[i] = f;
        break;
      }
    }
    if (i % EVERY === EVERY - 1) yield;
  }
  return to;
}

/**
 * A mesh's triangles sorted so that neighbors stand together, and cut in lots. The points are the game's own, not touched.
 * asIs: one you see through is cut in the order it has, or what's laid over what would change. flat: its faces share no points
 * (a chip takes faces that do together at their edges, and a flat one would have dots there that are lit like neither).
 * → { index, n: how many lots, first, many: where each begins in it and how long it is, ball: the one each fits in, x y z r }
 */
export function* cutIn(g, asIs = false, flat = false) {
  const { count, index: X, start: a, P: p } = g, to = X || flat ? null : yield* sameIn(g), T = Math.max(0, Math.floor((Math.min(X ? X.length : count, g.end) - a) / 3));
  const at = X ? (i) => X[a + i] : to ? (i) => to[a + i] : (i) => a + i;
  // where each triangle is: its middle (three times it), on a grid with 1024 cells along the longest side, numbered so that
  // near ones have near numbers
  const mid = new Float32Array(T * 3), low = [Infinity, Infinity, Infinity], top = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < T; i++) {
    const u = at(i * 3) * p.s + p.o, v = at(i * 3 + 1) * p.s + p.o, w = at(i * 3 + 2) * p.s + p.o;
    for (let k = 0; k < 3; k++) {
      const m = (mid[i * 3 + k] = p.a[u + k] + p.a[v + k] + p.a[w + k]);
      if (m < low[k]) low[k] = m;
      if (m > top[k]) top[k] = m;
    }
    if (i % EVERY === EVERY - 1) yield;
  }
  const f = 1023 / Math.max(1e-9, top[0] - low[0], top[1] - low[1], top[2] - low[2]);
  const spread = (v) => ((v = (v | (v << 16)) & 0x30000ff), (v = (v | (v << 8)) & 0x300f00f), (v = (v | (v << 4)) & 0x30c30c3), (v | (v << 2)) & 0x9249249);
  const key = new Uint32Array(T);
  let order = new Uint32Array(T), other = new Uint32Array(T);
  for (let i = 0; i < T; i++) {
    (order[i] = i), (key[i] = spread((mid[i * 3] - low[0]) * f) | (spread((mid[i * 3 + 1] - low[1]) * f) << 1) | (spread((mid[i * 3 + 2] - low[2]) * f) << 2));
    if (i % EVERY === EVERY - 1) yield;
  }
  for (let s = 0; s < 30 && !asIs; s += 10) {
    const sum = new Uint32Array(1025);
    for (let i = 0; i < T; i++) sum[((key[i] >>> s) & 1023) + 1]++;
    for (let i = 0; i < 1024; i++) sum[i + 1] += sum[i];
    yield;
    for (let i = 0; i < T; i++) {
      other[sum[(key[order[i]] >>> s) & 1023]++] = order[i];
      if (i % EVERY === EVERY - 1) yield;
    }
    [order, other] = [other, order];
  }
  const size = Math.max(128, Math.ceil((T * 1.5) / LOTS)), starts = [];
  const halve = (i, j) => {
    if (j - i <= size) return void starts.push(i);
    const x = asIs ? 0 : key[order[i]] ^ key[order[j - 1]];
    let m = (i + j) >> 1;
    if (x) {
      // (where the grid's biggest line between them runs)
      const bit = 1 << (31 - Math.clz32(x));
      let lo = i, hi = j - 1;
      while (lo + 1 < hi) (m = (lo + hi) >> 1), key[order[m]] & bit ? (hi = m) : (lo = m);
      m = hi;
    }
    halve(i, m), halve(m, j);
  };
  if (T) halve(0, T);
  const list = new Uint32Array(T * 3), n = starts.length, first = new Int32Array(n), many = new Int32Array(n), ball = new Float32Array(n * 4);
  for (let l = 0; l < n; l++) {
    const i = starts[l], j = starts[l + 1] ?? T;
    // (inside a lot in the game's own order: what lies on something else stays there, and a chip, which remembers the last
    // points it worked out, finds more of them again)
    order.subarray(i, j).sort();
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, r = 0;
    for (let t = i; t < j; t++)
      for (let k = 0; k < 3; k++) {
        const v = (list[t * 3 + k] = at(order[t] * 3 + k)) * p.s + p.o, x = p.a[v], y = p.a[v + 1], z = p.a[v + 2];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    for (let t = i * 3; t < j * 3; t++) {
      const v = list[t] * p.s + p.o;
      r = Math.max(r, (p.a[v] - cx) ** 2 + (p.a[v + 1] - cy) ** 2 + (p.a[v + 2] - cz) ** 2);
    }
    (first[l] = i * 3), (many[l] = (j - i) * 3);
    (ball[l * 4] = cx * p.by), (ball[l * 4 + 1] = cy * p.by), (ball[l * 4 + 2] = cz * p.by), (ball[l * 4 + 3] = Math.sqrt(r) * p.by * 1.0001);
    if (l % 8 === 7) yield;
  }
  return { index: packed(list, count), n, first, many, ball };
}
