// A building from afar (or a car, a street lamp, a chest: car.js, near-far.js): its own shape with everything left out that's
// smaller than a dot of your picture. A model has its every bevel and window bar at any distance, and a headset's chip goes
// through all of their corners for both eyes, though a house 200 m off covers a few hundred dots. So each model gets a few copies with fewer triangles, made of itself: its corners
// are moved together where they're closer than a cell, and what falls in on itself goes (not what's long: a flagpole is still
// a flagpole). A cell is never wider than a dot where the copy is drawn (CELLS, at()), so a silhouette stays where it is; and
// corners that face another way or have another color are kept apart, so a flat wall stays flat and a sign keeps its edge.
// They're made on a thread of their own (far-worker.js): the picture never waits for them, and until they're there the model
// itself is drawn, as on every other device.
//
//   at(d, cells)            which copy is fine at d meters (-1: none, the model itself)
//   fewer(geometry, cell)   → { position, normal, color, finish, index } of it, by a grid `cell` meters wide
//   copies(geometry, cells) → Promise<[one for each of the cells] | null>   (null: no thread to make them on, or done with)
//   done()                  the island's gone: the thread ends, and whoever still waits gets null
/** How wide the cells of a building's copies are, in meters. */
export const CELLS = [0.12, 0.3, 0.8];
/** A dot of a headset's picture, at a meter's distance. */
export const DOT = 0.0014;

/** Room for every building there is, and for their copies: [points, triangles × 3] a kind (it grows if they do: the test says when). */
export const ROOM = { satin: [402_000, 2_116_000], gloss: [24_000, 99_000], glass: [4_000, 20_000], neon: [75_000, 405_000] };
export const FAR_ROOM = { satin: [760_000, 2_600_000], gloss: [30_000, 60_000], glass: [0, 0], neon: [140_000, 420_000] };

export function at(d, cells = CELLS) {
  let k = -1;
  while (k + 1 < cells.length && cells[k + 1] <= d * DOT) k++;
  return k;
}

/** Numbers for up to `n` different keys of `w` whole numbers, in the order they come. */
function keys(n, w) {
  let size = 64;
  while (size < n * 2) size *= 2;
  const slots = new Int32Array(size), kept = new Int32Array(n * w), mask = size - 1, K = new Int32Array(w);
  let count = 0;
  return {
    K,
    get count() {
      return count;
    },
    /** The number of what's in K: a new one (count) if it hasn't come before. */
    of() {
      let h = 0x9e3779b9;
      for (let i = 0; i < w; i++) (h = Math.imul(h ^ K[i], 0x85ebca6b)), (h ^= h >>> 13);
      for (let s = (h ^ (h >>> 16)) & mask; ; s = (s + 1) & mask) {
        const k = slots[s] - 1;
        if (k < 0) {
          kept.set(K, count * w);
          slots[s] = ++count;
          return count - 1;
        }
        let same = true;
        for (let i = 0; i < w && same; i++) same = kept[k * w + i] === K[i];
        if (same) return k;
      }
    },
  };
}

/** Corners moved together by a grid `cell` wide: whose cell each is in, which new corner it has become, and those themselves. */
function together({ position: P, normal: N, color: C, finish: F }, cell) {
  const n = P.length / 3, cells = keys(n, 3), corners = keys(n, 3), home = new Uint32Array(n), to = new Uint32Array(n);
  const mid = new Float64Array(n * 3), many = new Uint32Array(n); // (a cell's corners: where they are on average)
  const nor = new Float64Array(n * 3), col = new Float64Array(n * 3), took = new Uint32Array(n), own = new Uint32Array(n); // (those of them that face one way, in one color)
  const fin = F ? new Float64Array(n * 2) : null; // (how rough and how metal: a car's parts, circuit/model.js aFinish)
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    const K = cells.K, k = ((K[0] = Math.round(P[j] / cell)), (K[1] = Math.round(P[j + 1] / cell)), (K[2] = Math.round(P[j + 2] / cell)), cells.of());
    home[i] = k;
    (mid[k * 3] += P[j]), (mid[k * 3 + 1] += P[j + 1]), (mid[k * 3 + 2] += P[j + 2]), many[k]++;
    const Q = corners.K;
    Q[0] = k;
    Q[1] = (Math.round(N[j]) + 1) * 9 + (Math.round(N[j + 1]) + 1) * 3 + Math.round(N[j + 2]) + 1; // (which of 26 ways it faces)
    Q[2] = C ? (Math.round(C[j] * 24) << 16) | (Math.round(C[j + 1] * 24) << 8) | Math.round(C[j + 2] * 24) : 0;
    const v = corners.of(), o = v * 3;
    to[i] = v;
    own[v] = k;
    (nor[o] += N[j]), (nor[o + 1] += N[j + 1]), (nor[o + 2] += N[j + 2]), took[v]++;
    if (C) (col[o] += C[j]), (col[o + 1] += C[j + 1]), (col[o + 2] += C[j + 2]);
    if (F) (fin[v * 2] += F[i * 2]), (fin[v * 2 + 1] += F[i * 2 + 1]);
  }
  return {
    home,
    to,
    cells: cells.count,
    count: corners.count,
    /** Its corner c, written into `out` as the v-th. */
    write(c, out, v) {
      const k = own[c] * 3, o = c * 3, w = v * 3, s = 1 / (Math.hypot(nor[o], nor[o + 1], nor[o + 2]) || 1);
      for (let i = 0; i < 3; i++) (out.position[w + i] = mid[k + i] / many[own[c]]), (out.normal[w + i] = nor[o + i] * s), C && (out.color[w + i] = col[o + i] / took[c]);
      if (F) (out.finish[v * 2] = fin[c * 2] / took[c]), (out.finish[v * 2 + 1] = fin[c * 2 + 1] / took[c]);
    },
  };
}

/** What's thinner than a cell stays if it's this many cells long (a flagpole, a rail, a beam), by a grid four times as fine. */
export const LONG = 6;

/** `g`: { position, normal, color? (arrays of three a corner), finish? (of two), index? }. */
export function fewer(g, cell) {
  const { position: P, color: C, finish: F, index } = g, n = P.length / 3, m = index ? index.length : n;
  const near = together(g, cell), seen = keys(Math.ceil(m / 3), 3), keep = new Uint32Array(m), long = (LONG * cell) ** 2;
  let fine = null, left = 0;
  /** The triangle of three corners, if it's one still and hasn't been there. */
  const put = (by, more, from, i0, i1, i2) => {
    const a = by.home[i0] + more, b = by.home[i1] + more, c = by.home[i2] + more;
    if (a === b || b === c || c === a) return false;
    const K = seen.K, was = seen.count; // (turned so its lowest comes first: the same one the other way round is its back)
    if (a < b && a < c) (K[0] = a), (K[1] = b), (K[2] = c);
    else if (b < c) (K[0] = b), (K[1] = c), (K[2] = a);
    else (K[0] = c), (K[1] = a), (K[2] = b);
    seen.of();
    if (seen.count > was) (keep[left++] = by.to[i0] + from), (keep[left++] = by.to[i1] + from), (keep[left++] = by.to[i2] + from);
    return true;
  };
  const far = (i, j) => (P[i * 3] - P[j * 3]) ** 2 + (P[i * 3 + 1] - P[j * 3 + 1]) ** 2 + (P[i * 3 + 2] - P[j * 3 + 2]) ** 2;
  for (let t = 0; t + 2 < m; t += 3) {
    const i0 = index ? index[t] : t, i1 = index ? index[t + 1] : t + 1, i2 = index ? index[t + 2] : t + 2;
    if (put(near, 0, 0, i0, i1, i2) || Math.max(far(i0, i1), far(i1, i2), far(i2, i0)) < long) continue;
    put((fine ??= together(g, cell / 4)), near.cells, near.count, i0, i1, i2);
  }
  // only the corners they use
  const now = new Int32Array(near.count + (fine?.count ?? 0)).fill(-1);
  let v = 0;
  for (let t = 0; t < left; t++) if (now[keep[t]] < 0) now[keep[t]] = v++;
  const out = { position: new Float32Array(v * 3), normal: new Float32Array(v * 3), color: C ? new Float32Array(v * 3) : null, finish: F ? new Float32Array(v * 2) : null, index: v > 65535 ? new Uint32Array(left) : new Uint16Array(left) };
  for (let t = 0; t < left; t++) out.index[t] = now[keep[t]];
  now.forEach((w, c) => w >= 0 && (c < near.count ? near.write(c, out, w) : fine.write(c - near.count, out, w)));
  return out;
}

/* ---------- on the page: the thread ---------- */
let worker = null, broken = false, seq = 0;
const waiting = new Map(); // a request's number → what it's waiting with
export function done() {
  worker?.terminate();
  worker = null;
  for (const say of waiting.values()) say(null);
  waiting.clear();
}
function thread() {
  if (worker || broken || typeof Worker === "undefined") return worker;
  try {
    worker = new Worker(new URL("./far-worker.js", import.meta.url), { type: "module", name: "royale-far" });
  } catch {
    broken = true;
    return null;
  }
  worker.onmessage = ({ data }) => {
    const say = waiting.get(data.id);
    waiting.delete(data.id);
    say?.(data.out);
  };
  worker.onerror = (e) => (e?.preventDefault?.(), (broken = true), done()); // (then it's the models themselves, near and far)
  return worker;
}
export function copies(geo, cells = CELLS) {
  const w = thread();
  if (!w) return Promise.resolve(null);
  return new Promise((say) => {
    const id = ++seq, of = (k) => geo.attributes[k]?.array ?? null;
    waiting.set(id, say);
    w.postMessage({ id, cells, geo: { position: of("position"), normal: of("normal"), color: of("color"), finish: of("aFinish"), index: geo.index?.array ?? null } });
  });
}
