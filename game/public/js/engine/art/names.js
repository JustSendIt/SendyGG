// The map's names: where each one sits, and from which zoom on it shows. Worked out once, so no name jumps while the
// map moves, and no two ever overlap: the more important one keeps its place, the other waits until there's room.
//
// A name keeps its size on screen while the map under it grows, so every edge of its box is a straight line in the
// zoom z (a·z + b), and two names overlap over one stretch of zooms at most: `clash` works that stretch out exactly.
//
//   placeNames(names, { max }) → the same names, each with `place` (0 under its building, 1 above, 2 right, 3 left) and `from`
//     a name: { box: { x, y, w, h }, base: [x, y] (map units), lw, lh (screen px), first (the zoom its kind starts at), to }
//   (pure: game/meta/test/universe-map.test.mjs)

export const GAP = 6;
export const PAD = 4;
/** What a badge takes at a name's top right corner: every name keeps room for one. */
export const BADGE_ROOM = 14;

/** Placement p of name s: its top left corner on screen is (px·z + cx, py·z + cy), from the map's own corner. */
export function lineOf(s, p) {
  const { box: b, base, lw, lh } = s, mid = b.x + b.w / 2;
  switch (p) {
    case 0: // under the building
      return { px: base[0], cx: -lw / 2, py: b.y + b.h, cy: 1 };
    case 1: // above its roof
      return { px: mid, cx: -lw / 2, py: b.y, cy: -lh - GAP };
    case 2: // to its right
      return { px: b.x + b.w, cx: GAP, py: b.y + b.h / 2, cy: -lh / 2 };
    case 3: // to its left
      return { px: b.x, cx: -lw - GAP, py: b.y + b.h / 2, cy: -lh / 2 };
    // the diagonals: only for a name squeezed against the edge of the view (world.js render)
    case 4: // under it, reaching right
      return { px: base[0], cx: -12, py: b.y + b.h, cy: 1 };
    case 5: // under it, reaching left
      return { px: base[0], cx: 12 - (lw - BADGE_ROOM), py: b.y + b.h, cy: 1 };
    case 6: // above, reaching right
      return { px: mid, cx: -12, py: b.y, cy: -lh - GAP };
    case 7: // above, reaching left
      return { px: mid, cx: 12 - (lw - BADGE_ROOM), py: b.y, cy: -lh - GAP };
    default: // on the spot itself (a district's name)
      return { px: base[0], cx: -lw / 2, py: base[1], cy: -lh / 2 };
  }
}
export const rectAt = (s, p, z) => {
  const l = lineOf(s, p);
  return { x: l.px * z + l.cx, y: l.py * z + l.cy, w: s.lw, h: s.lh };
};
export const hit = (a, b) => a.x < b.x + b.w + PAD && b.x < a.x + a.w + PAD && a.y < b.y + b.h + PAD && b.y < a.y + a.h + PAD;

/** The stretch of zooms where a at placement p and b at placement q overlap: [from, to], or null. */
export function clash(a, p, b, q) {
  const A = lineOf(a, p), B = lineOf(b, q);
  let lo = 0, hi = Infinity;
  for (const [k, c] of [
    [A.px - B.px, B.cx - A.cx + b.lw + PAD],
    [B.px - A.px, A.cx - B.cx + a.lw + PAD],
    [A.py - B.py, B.cy - A.cy + b.lh + PAD],
    [B.py - A.py, A.cy - B.cy + a.lh + PAD],
  ]) { // k·z < c
    if (k > 0) hi = Math.min(hi, c / k);
    else if (k < 0) lo = Math.max(lo, c / k);
    else if (c <= 0) return null;
  }
  return lo < hi ? [lo, hi] : null;
}

/** How much of name s at placement p lies over other buildings (0 none … 1 all of it), at zoom z. */
function over(s, p, z, names) {
  const r = rectAt(s, p, z);
  let sum = 0;
  for (const o of names) {
    if (o === s || !o.box.w) continue;
    const x0 = (o.box.x + o.box.w * 0.14) * z, x1 = (o.box.x + o.box.w * 0.86) * z, y0 = (o.box.y + o.box.h * 0.12) * z, y1 = (o.box.y + o.box.h * 0.94) * z;
    sum += Math.max(0, Math.min(x1, r.x + r.w) - Math.max(x0, r.x)) * Math.max(0, Math.min(y1, r.y + r.h) - Math.max(y0, r.y));
  }
  return Math.min(1, sum / (r.w * r.h || 1));
}

/**
 * Gives every name its placement and the zoom it shows from, the first in the list first (the most important): under its
 * building where that works, else where it shows sooner and covers less of the buildings beside it.
 */
export function placeNames(names, { max = 2.4 } = {}) {
  const done = [];
  for (const s of names) {
    let best = null;
    for (const p of s.spots ?? [0, 1, 2, 3]) {
      let from = s.first ?? 0;
      for (const o of done) {
        const c = clash(s, p, o, o.place);
        if (!c) continue;
        const end = Math.min(c[1], o.to ?? Infinity, s.to ?? Infinity);
        if (end > Math.max(c[0], o.from) && end > from) from = end; // (it's in the way up to there)
      }
      const z = Math.max(from, 0.04), cost = z * (1 + 0.8 * over(s, p, z * 1.2, names)) * (p ? 1.25 : 1);
      if (!best || cost < best.cost) best = { p, from, cost };
    }
    Object.assign(s, { place: best.p, from: best.from });
    if (best.from < Math.min(max, s.to ?? Infinity)) done.push(s);
    else s.from = Infinity;
  }
  return names;
}
