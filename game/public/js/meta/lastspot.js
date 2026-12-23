// Where a reload puts you back in Sendy Universe (world.js begin): the spot you were last at, on ground you can stand on.
//
//   newestSpot(...recs)                 the newest saved record ({ p: [x, y, z], ry, at }) of this browser's, the practice
//                                       save's (P.meta3d) and, for a Send ID, the world server's (GET /api/rh/meta/last)
//   settleSpot(x, y, z, groundAt, o)    { x, y, z } to stand on for a saved spot, or null (the pad):
//     - mid-air (flying, a jump, a chair lift, a gondola, a jump off the Spire): the ground under it
//     - in the sea (swimming, diving, a jet ski, flying over it) or over nothing: the nearest dry ground, out to o.reach m
//     - inside something solid (o.free(x, y, z) false: a building that has grown or moved since, the Crystal Palace's
//       2026-12-06): the nearest dry ground that's free, the same way
//     groundAt(x, z, footY): the highest walkable top at or below footY there (-Infinity over the sea or the void)
//   relaidSpot(rec, layout, x, z)       a spot saved on Sendy Universe's island before its layout last changed (no or an older
//                                       layout.version; the Flower of Life, 2026-12-08) that a building stands on now: the
//                                       arrival of the district it's in (where its gateway sets you down), else null (as it was:
//                                       clear ground stays, and off the island it all stayed put; the server keeps no version)
//
// A vehicle, a lift or a gondola isn't there after a reload: you're on foot under where it was. A land (the Sendlands,
// the Kingdom Realm) keeps its own rules (layout.safeAt, layout.nearestSafe); the sports, golf and Colosseum pages
// keep theirs.
import { WATER_Y } from "./waves.js";

/** Ground under this is the sea's (the mountains' shore as meta.landAt reads it; the islands' ground is 0). */
export const DRY = WATER_Y + 1.6;

const okRec = (r) => Array.isArray(r?.p) && r.p.length === 3 && r.p.every(Number.isFinite);

/** The newest record with a spot (by `at`), or null. */
export const newestSpot = (...recs) => recs.filter(okRec).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0] ?? null;

export function settleSpot(x, y, z, groundAt, { reach = 900, free = () => true } = {}) {
  const dry = (px, pz, footY) => {
    const g = groundAt(px, pz, footY);
    return Number.isFinite(g) && g > DRY && free(px, g, pz) ? g : null;
  };
  const g = dry(x, z, y + 1);
  if (g !== null) return { x, y: g, z };
  // the nearest dry ground: rings outward, 6 m apart near the spot, 16 m out past 120 m
  for (let r = 6; r <= reach; r += r < 120 ? 6 : 16) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * r) / (r < 120 ? 6 : 16)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      const h = dry(px, pz, 8);
      if (h !== null) return { x: px, y: h, z: pz };
    }
  }
  return null;
}

export function relaidSpot(rec, layout, x, z) {
  if (layout?.kind !== "spiral" || !layout.version || rec?.lv === layout.version) return null;
  if (layout.landAt(x, z) > (layout.beach?.wide ?? 0)) return null; // (out past the beach: the sea, the stadiums, the mountains)
  // on or by a building's footprint (its fit's box, its doorstep with it), else where it was
  const on = (p) => {
    const dx = x - p.x, dz = z - p.z, h = p.fit + 3;
    return Math.abs(dx * Math.cos(p.ry) - dz * Math.sin(p.ry)) < h && Math.abs(dx * Math.sin(p.ry) + dz * Math.cos(p.ry)) < h;
  };
  if (![...layout.places.values()].some(on)) return null;
  const a = layout.arrivals[layout.regionAt(x, z)];
  return a ? { x: a.x, y: 0.6, z: a.z, ry: a.ry ?? 0 } : null;
}
