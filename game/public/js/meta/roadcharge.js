// Roads charge your nitro (the owner, 2026-12-08: "allow users be in permanent nitro boost on the roads and make them
// look futuristics and holographics like etheric energy is boosting and powering up your sendling"): on a road a nitro
// started the usual way (W W, ⚡, RB, the stick flicked twice) doesn't run down, and a spent one refills four times as
// fast; step off and it drains and recharges as ever. Nothing goes faster than nitro already does: it only lasts. On
// foot (player.js) and on every vehicle sharing the gauge (rocket.js nitroStep), wherever the world has its traced roads
// (islands.js: Sendy Universe and the Playground). roadglow.js draws the roads as energy lanes, and the charge round
// every Sendling on one.
//
//   setRoads(segs, w)                    the world's roads ([ax, az, bx, bz, tagA, tagB, width?]; w: a road's width
//                                        when it gives none); none (a land, a sport's page): no road anywhere
//   onRoad(x, z)                         on a road's surface: within half its width of its line
//   gaugeStep(s, dt, road, burn, cool)   one step of the gauge (s.nitroT, s.coolT; burn and cool: their lengths, s):
//                                        "end" as a burn runs out, "ready" as a recharge ends, else ""
//   ROAD_REFILL                          how much faster a spent nitro refills on a road
//   energyLook(reduced)                  { on, flow }: the lanes' and the charges' look (loop.js reducedMotion()): on
//                                        at every quality (they're two draw calls), a steady glow with nothing
//                                        flowing with reduced motion
import { segDist } from "./layout.js";

export const ROAD_REFILL = 4;
const CELL = 16;
let ROADS = null;

export function setRoads(segs = [], w = 4.6) {
  ROADS = null;
  if (!segs.length) return;
  const list = [], cells = new Map();
  for (const s of segs) {
    const h = (typeof s[6] === "number" ? s[6] : w) / 2, i = list.length;
    list.push([s[0], s[1], s[2], s[3], h]);
    const x0 = Math.floor((Math.min(s[0], s[2]) - h) / CELL), x1 = Math.floor((Math.max(s[0], s[2]) + h) / CELL);
    const z0 = Math.floor((Math.min(s[1], s[3]) - h) / CELL), z1 = Math.floor((Math.max(s[1], s[3]) + h) / CELL);
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const k = x * 65536 + z;
        const c = cells.get(k);
        if (c) c.push(i);
        else cells.set(k, [i]);
      }
  }
  ROADS = { list, cells };
}

export function onRoad(x, z) {
  const c = ROADS?.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL));
  if (!c) return false;
  for (const i of c) {
    const [ax, az, bx, bz, h] = ROADS.list[i];
    if (segDist(x, z, ax, az, bx, bz) <= h) return true;
  }
  return false;
}

export function gaugeStep(s, dt, road, burn, cool) {
  if (s.nitroT > 0) {
    s.nitroT = road ? burn : Math.max(0, s.nitroT - dt);
    if (!s.nitroT) return (s.coolT = cool), "end";
  } else if (s.coolT > 0) {
    s.coolT = Math.max(0, s.coolT - dt * (road ? ROAD_REFILL : 1));
    if (!s.coolT) return "ready";
  }
  return "";
}

export function energyLook(reduced = false) {
  return { on: true, flow: !reduced };
}
