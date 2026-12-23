// Where a player can walk in a world's layout (layout.js / layout-spiral.js), on a 1 m grid: the islands' ground (and
// the Playground's bridges) that no building's body (world.js swapIn: tools/universe-twins.mjs bodyGap) nor the
// palace's foot stands on, flooded from every arrival (where a warp, a portal or the Launch Pad sets you down).
// For the tests that ask "can you walk up to it?" (presents-walk.test.mjs, tour.test.mjs).
//   ground(layout, x, z)        on an island's ground (or a bridge's deck)
//   walkGrid(layout) → { reach(x, z, r) }   a walked cell within r m of (x, z)
import { bodyGap } from "./universe-twins.mjs";

const onBridge = (L, x, z, inset = 0.3) =>
  (L.bridges ?? []).some((b) => {
    const dx = b.bx - b.ax, dz = b.bz - b.az, len = Math.hypot(dx, dz), t = ((x - b.ax) * dx + (z - b.az) * dz) / (len * len);
    return t >= -0.02 && t <= 1.02 && Math.abs(((x - b.ax) * dz - (z - b.az) * dx) / len) < b.width / 2 - inset;
  });
export function ground(L, x, z) {
  const i = L.islandAt(x, z);
  return (i !== null && i !== undefined && L.field(i, x, z) < -0.6) || onBridge(L, x, z);
}

export function walkGrid(L, R = 340) {
  const n = 2 * R, free = new Uint8Array(n * n), seen = new Uint8Array(n * n), places = [...L.places.values()], P = L.palace;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = -R + i + 0.5, z = -R + j + 0.5;
      if (!ground(L, x, z)) continue;
      if (P && Math.hypot(x - P.x, z - P.z) < P.tiers[0][0]) continue;
      if (places.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.fit + 5) ** 2 && bodyGap(p, x, z) < 0.35)) continue;
      free[j * n + i] = 1;
    }
  const cell = (x, z) => {
    const i = Math.floor(x + R), j = Math.floor(z + R);
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  };
  const q = [];
  for (const a of Object.values(L.arrivals)) {
    const k = cell(a.x, a.z);
    if (k >= 0 && free[k] && !seen[k]) (seen[k] = 1), q.push(k);
  }
  while (q.length) {
    const k = q.pop(), i = k % n, j = (k / n) | 0;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const m = b * n + a;
      if (a >= 0 && b >= 0 && a < n && b < n && free[m] && !seen[m]) (seen[m] = 1), q.push(m);
    }
  }
  return {
    starts: Object.values(L.arrivals).filter((a) => seen[cell(a.x, a.z)]).length,
    reach(x, z, r) {
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          const k = dx * dx + dz * dz <= r * r ? cell(x + dx, z + dz) : -1;
          if (k >= 0 && seen[k]) return true;
        }
      return false;
    },
  };
}
