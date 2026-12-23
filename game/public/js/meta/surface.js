// What the ground under you is, for your footsteps (owner, 2026-12-06: "footsteps on the right surface"): an island's
// ground pattern (islands.js PATTERN: 0 meadow, 1 slate, 2 the town's street grid, 3 rippled sand, 4 paving) and its
// colour (a white top is snow, a sandy one sand); off the islands, the mountains' snow once you're up on them, else grass.
// Pure: the tests read it.

/** "#rrggbb" → { h (0..360), s, l (0..1) }, or null. */
function hsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : mx === r ? 60 * (((g - b) / d + 6) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return { h, s, l };
}

/** The surfaces a step can sound like. */
export const SURFACES = ["grass", "sand", "snow", "stone", "wood"];

/**
 * The ground's surface: { pattern, top } of the island you stand on (null off the islands), y your height (m) and the
 * height the mountains' snow starts at. → "grass" | "sand" | "snow" | "stone" | "wood".
 */
export function surfaceOf({ island = null, y = 0, snowAbove = 40 } = {}) {
  if (!island) return y > snowAbove ? "snow" : "grass";
  const c = hsl(island.top);
  if (c && c.l > 0.85 && c.s < 0.35) return "snow";
  if (island.pattern === 3) return "sand";
  if (island.pattern === 1 || island.pattern === 2 || island.pattern === 4) return "stone";
  if (c && c.h >= 25 && c.h <= 50 && c.l > 0.6 && c.s > 0.3) return "sand";
  return "grass";
}
