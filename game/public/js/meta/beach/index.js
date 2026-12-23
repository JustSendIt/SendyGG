// Sendy Beach (UNIVERSE.md §4 "Sendy Beach"): one sandy beach round the foot of the whole ring of mountains, its waterline
// a perfect circle. The sand is the mountains' own ground (terrain.js BEACH, laid in by ski/resort.js; mountains.js and
// ski/scene.js paint it), so you walk on it, swim up to it and wade out onto it like any of their ground; no skis on it
// (ski/index.js). Here: the fun on it (beach/layout.js says where, beach/scene.js draws it, streamed by distance). Its Mega
// Beach Balls are the islands' own quirk (fun/quirks.js puts them on the layout's `balls`).
//
//   world.js: installBeach({ meta, M }) once the mountains are up; window.metaBeach for tests and the console
import { BEACH } from "../terrain.js";
import { beachLayout } from "./layout.js";
import { buildBeach } from "./scene.js";
import { expose } from "../../testhooks.js";

export function installBeach({ meta, M }) {
  const L = beachLayout(M);
  const scene = buildBeach(L, meta);
  const api = {
    layout: L,
    scene,
    stats: () => scene.stats(),
    /** Warps to the sand at bearing deg (degrees round the islands' centre, from +x toward +z), `d` m up from the water. */
    goTo(deg, d = 14) {
      const th = (deg * Math.PI) / 180, [cx, cz] = L.center, r = BEACH.r + d;
      const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r;
      meta.snapTo([x, meta.colliders.ground(x, z, 50, 50), z], Math.atan2(-Math.cos(th), -Math.sin(th)));
      meta.cam?.snap?.(meta.player);
    },
    dispose: () => scene.dispose(),
  };
  expose("metaBeach", api);
  return api;
}
