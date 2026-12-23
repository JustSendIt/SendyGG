// A spot saved in the first Sendlands (layout 1: 320 m square) moves once into layout 2 (8.8 km: geo.js fromLayout1),
// marked so it never moves again. Pure (node tests import it); sendlands.js applies it to the Universe's save and the
// device's own copies. A layout-1 spot is in [0, 320]², which in layout 2 is past the land's edge: nothing saved since
// can be mistaken for one.
import { fromLayout1 } from "../../../realm/citadel/geo.js";

/** A saved spot ({ p: [x, y, z], … }) in layout 2: the same object when there's nothing to do. */
export function moveOldSpot(rec) {
  if (!rec?.p || rec.layout >= 2) return rec;
  const [x, y, z] = rec.p;
  if (!(x <= 330 && z <= 330)) return { ...rec, layout: 2 };
  const [nx, nz] = fromLayout1(x, z);
  return { ...rec, p: [nx, Math.max(0, y), nz], layout: 2 };
}
