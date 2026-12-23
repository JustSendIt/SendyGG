// Every building's neon in one colour of its own, and no two neighbours alike (the owner, 2026-12-05: "not one neon
// color is next to the same color on the buildings ... just not pink"). A building's neighbours are every building
// within NEAR metres plus the few nearest on its own island; the colours come from a graph colouring of the layout's
// places (DSatur: the most-constrained building first), so the same layout always gets the same colours. The
// building's 3D neon only: its family colour stays on the cards, labels, emblems and the minimap.

/** The neon colours, clearly apart from one another, none pink (the blue and violet light enough that the shared glow
 * below doesn't wash them white). */
export const BUILDING_NEON = ["#f4f6f0", "#c6f000", "#3ddc84", "#00e5ff", "#7fb0ff", "#a47bff", "#ffb340", "#ff9a4d"];

/**
 * How bright every building's neon burns, whatever its colour (the owner, 2026-12-05: "the same glow levels so there
 * is consistency in design"): one luminance for all, a white tube and a blue one alike. By day it's over the bloom's
 * threshold (engine.js, 1.5), so the glow shows in daylight; at night neon.js lifts it BUILDING_NIGHT (1.45) times,
 * well short of washing out.
 */
export const BUILDING_GLOW = 1.6;
/** A linear colour's luminance (what the bloom's threshold reads). */
export const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** A hex colour as linear [r, g, b]. */
export const linearOf = (hex) => [1, 3, 5].map((i) => ((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))(parseInt(hex.slice(i, i + 2), 16) / 255));
/** A building colour at the shared glow: linear [r, g, b] with luminance `level`. */
export function glowRGB(hex, level = BUILDING_GLOW) {
  const c = linearOf(hex), k = level / luminance(...c);
  return c.map((v) => v * k);
}

const NEAR = 50; // metres: anything this close is next door
const NEAREST = 3; // and the nearest few on the same island, however far

/** Each place's neighbours (a Map from id to a Set of ids, both ways). places: [{ id, x, z, region }]. */
export function buildingNeighbours(places, { near = NEAR, nearest = NEAREST } = {}) {
  const list = [...places];
  const out = new Map(list.map((p) => [p.id, new Set()]));
  const link = (a, b) => (out.get(a.id).add(b.id), out.get(b.id).add(a.id));
  for (const a of list) {
    const others = list.filter((b) => b !== a).map((b) => [Math.hypot(a.x - b.x, a.z - b.z), b]);
    for (const [d, b] of others) if (d < near) link(a, b);
    others
      .filter(([, b]) => b.region === a.region)
      .sort((p, q) => p[0] - q[0] || (p[1].id < q[1].id ? -1 : 1))
      .slice(0, nearest)
      .forEach(([, b]) => link(a, b));
  }
  return out;
}

/** Each place's neon colour (a Map from id to a hex colour): no two neighbours share one. */
export function buildingNeon(places, { palette = BUILDING_NEON, ...opts } = {}) {
  const list = [...places];
  const nb = buildingNeighbours(list, opts);
  const colour = new Map(), used = new Map(palette.map((c) => [c, 0]));
  const taken = (id) => new Set([...nb.get(id)].map((n) => colour.get(n)).filter(Boolean));
  while (colour.size < list.length) {
    // the building with the most differently coloured neighbours, then the most neighbours, then by id
    let pick = null, best = null;
    for (const p of list) {
      if (colour.has(p.id)) continue;
      const key = [taken(p.id).size, nb.get(p.id).size];
      if (!pick || key[0] > best[0] || (key[0] === best[0] && (key[1] > best[1] || (key[1] === best[1] && p.id < pick.id)))) (pick = p), (best = key);
    }
    const no = taken(pick.id);
    // the free colour used least so far (the colours spread evenly over the world); if none is free, the least used
    // among the neighbours (never with a long enough palette: tested)
    const free = palette.filter((c) => !no.has(c));
    const c = (free.length ? free : palette).reduce((a, b) => (used.get(b) < used.get(a) ? b : a));
    colour.set(pick.id, c);
    used.set(c, used.get(c) + 1);
  }
  return colour;
}
