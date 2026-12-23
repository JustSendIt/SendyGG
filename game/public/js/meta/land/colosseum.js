// The Send Colosseum as a land of the Universe (land mode, world.js `setLand`): /colosseum (you come in at the west
// gate, by the sand) and /colosseumstands (in the stands, to watch). Its layout is one region on a paved plaza; its
// walls are the stadium's (colosseum/shape.js): the podium round the sand (nobody climbs out of the pit), the lower
// stands' terrace and ten tiers (walked on, bridging the gates' tunnels), the balteus behind them, the facade with its
// two great gates, the tunnels' sides, the Colossus' plinth. Its install (colosseum/install.js) draws it and runs it.
import { CENTER, LAND_SIZE, OUTER, PODIUM, SAND, seat } from "../colosseum/rules.js";
import { BALTEUS_Y, E, FACADE_D, GATE, LOWER_TOP, PARAPET, PIERS, PLAZA, TUNNEL_H, halfSteps, inGate, walkTiers } from "../colosseum/shape.js";
import { landEdge, landLayout } from "./layout.js";

const N = 72; // segments round each ring of walls
export const WORDS = { fight: "colosseum", stands: "colosseumstands" };
/** Where you come in: on the plaza at the west gate's mouth, facing in down its tunnel; in the stands, a seat. */
export function arrivalOf(word) {
  if (word === WORDS.stands) {
    const [x, y, z, ry] = seat(0);
    return { x, z, y, ry };
  }
  return { x: CENTER.x - SAND.a - OUTER.off - 5, z: CENTER.z, y: 0, ry: Math.PI / 2 };
}

/** Each wall ring's segments: [{ x, z, ry, hw, mid }] round the ellipse `off` m out, `hd` deep. */
function segments(off) {
  const out = [];
  for (let s = 0; s < N; s++) {
    const t0 = (s / N) * Math.PI * 2, t1 = ((s + 1) / N) * Math.PI * 2, tm = (t0 + t1) / 2;
    const a = E(t0, off), b = E(t1, off);
    out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, ry: Math.atan2(-(b.z - a.z), b.x - a.x), hw: Math.hypot(b.x - a.x, b.z - a.z) / 2 + 0.06, tm });
  }
  return out;
}

export async function landSpec(word = WORDS.fight) {
  const [W, H] = LAND_SIZE;
  const spawn = arrivalOf(word);
  const regions = { colosseum: { name: "The Send Colosseum", color: "#c8ff2e", music: "arena", top: null } };
  const e = CENTER.x + SAND.a + OUTER.off + 14;
  const spec = {
    id: "colosseum",
    name: "The Send Colosseum",
    word,
    stands: word === WORDS.stands,
    sky: false, // (its install lights it: colosseum/light.js)
    layout: Object.assign(
      landLayout({
        size: [W, H],
        regionAt: () => "colosseum",
        ground: () => true,
        regions,
        spawn: { x: spawn.x, z: spawn.z, ry: spawn.ry },
        // out on the plaza by the east gate: the way home, and the way to the Kingdom Realm
        portals: [
          { id: "universe", x: e, z: CENTER.z - 12, ry: -Math.PI / 2, href: "/world", label: "Sendy Universe" },
          { id: "realm", x: e, z: CENTER.z + 12, ry: -Math.PI / 2, href: "/kingdomcity", label: "Kingdom City" },
        ],
      }),
      // no flight in the Colosseum (the old pit's rule); you come in where arrivalOf says, even after a reload
      { noFly: true, arrival: { ...spawn, door: true } },
    ),
    colliders(c) {
      const deep = (o0, o1) => (o1 - o0) / 2;
      // the podium and its parapet round the sand (over a gate: above the tunnel's mouth)
      for (const s of segments(0.175)) c.box({ x: s.x, z: s.z, ry: s.ry, hw: s.hw, hd: 0.2, y0: inGate(s.tm, 0, 0.3) ? TUNNEL_H : 0, y1: PODIUM.h + PARAPET, walk: false, roof: false, tag: "colosseum:podium" });
      // its cornice and the gates' lintels stand out over the sand (above every head): the camera keeps clear of them
      for (const s of segments(-0.3)) c.box({ x: s.x, z: s.z, ry: s.ry, hw: s.hw, hd: 0.35, y0: 2.7, y1: PODIUM.h + PARAPET, walk: false, roof: false, tag: "colosseum:cornice" });
      // the terrace and the lower stands' tiers, walked on
      for (const t of walkTiers())
        for (const s of segments((t.o0 + t.o1) / 2)) c.box({ x: s.x, z: s.z, ry: s.ry, hw: s.hw, hd: deep(t.o0, t.o1) + 0.02, y0: inGate(s.tm, t.o1, 0.3) ? TUNNEL_H : 0, y1: t.y, walk: true, tag: "colosseum:tier" });
      // the balteus behind them: nobody climbs into the upper stands
      for (const s of segments(LOWER_TOP + 0.3)) c.box({ x: s.x, z: s.z, ry: s.ry, hw: s.hw, hd: 0.35, y0: inGate(s.tm, LOWER_TOP, 0.3) ? TUNNEL_H : 0, y1: BALTEUS_Y + 3, walk: false, roof: false, tag: "colosseum:balteus" });
      // the facade (the great gates open)
      for (const s of segments(OUTER.off - FACADE_D / 2)) c.box({ x: s.x, z: s.z, ry: s.ry, hw: s.hw, hd: FACADE_D / 2, y0: inGate(s.tm, OUTER.off, 0.4) ? TUNNEL_H : 0, y1: OUTER.h, walk: false, roof: false, tag: "colosseum:facade" });
      // the tunnels' sides, from the sand out through the facade
      const len = OUTER.off + 1;
      for (const side of [1, -1]) for (const w of [-1, 1]) c.box({ x: CENTER.x + side * (SAND.a + len / 2), z: CENTER.z + w * (GATE + 0.25), ry: 0, hw: len / 2, hd: 0.25, y0: 0, y1: TUNNEL_H, walk: false, roof: false, tag: "colosseum:tunnel" });
      // the boxes' columns on the terrace, and the Colossus' plinth on the plaza
      for (const th of [-Math.PI / 2, Math.PI / 2]) for (const u of [-1, -0.33, 0.33, 1]) for (const off of [0.9, 5.4]) {
        const p = E(th + u * 0.09, off);
        c.circle({ x: p.x, z: p.z, r: 0.25, y0: PODIUM.h, y1: PODIUM.h + 4.4, tag: "colosseum:column" });
      }
      // the chairs in the two boxes, the stairways' half steps
      for (const th of [-Math.PI / 2, Math.PI / 2]) { const p = E(th, 3.3); c.circle({ x: p.x, z: p.z, r: 0.55, y0: PODIUM.h, y1: PODIUM.h + 1.8, tag: "colosseum:chair" }); }
      for (const s of halfSteps()) { const p = E(s.th, s.off); c.box({ x: p.x, z: p.z, ry: Math.atan2(p.nx, p.nz), hw: s.hw, hd: s.hd, y0: s.y0, y1: s.y1, walk: true, tag: "colosseum:step" }); }
      // the gates' piers and columns, inside and out, and the braziers by them
      for (const side of [1, -1]) {
        const x = CENTER.x + side * (SAND.a + OUTER.off + 0.7);
        for (const [z, hw] of PIERS) c.box({ x, z: CENTER.z + z, ry: 0, hw: 0.55, hd: hw + 0.13, y0: 0, y1: OUTER.h, walk: false, roof: false, tag: "colosseum:pier" }), c.circle({ x: CENTER.x + side * (SAND.a + OUTER.off + 3.2), z: CENTER.z + Math.sign(z) * 4, r: 0.4, y0: 0, y1: 2, tag: "colosseum:brazier" });
        for (const w of [-1, 1]) c.circle({ x: CENTER.x + side * (SAND.a - 0.2), z: CENTER.z + w * (GATE + 0.55), r: 0.45, y0: 0, y1: PODIUM.h + PARAPET, tag: "colosseum:pier" });
      }
      // what stands on the plaza (colosseum/grounds.js draws it)
      const at = (x, z) => ({ x: CENTER.x + x, z: CENTER.z + z });
      for (const [x, z, s] of PLAZA.pines) c.circle({ ...at(x, z), r: 0.42 * s, y0: 0, y1: 6, tag: "colosseum:tree" });
      for (const [x, z] of PLAZA.lamps) c.circle({ ...at(x, z), r: 0.24, y0: 0, y1: 4.4, tag: "colosseum:lamp" });
      for (const [x, z] of PLAZA.posts) c.circle({ ...at(x, z), r: 0.44, y0: 0, y1: 1.4, tag: "colosseum:post" });
      for (const [x, z] of PLAZA.pots) c.circle({ ...at(x, z), r: 0.6, y0: 0, y1: 3, tag: "colosseum:urn" });
      for (const [x, z, across] of PLAZA.benches) c.box({ ...at(x, z), ry: across ? 0 : Math.PI / 2, hw: 1.25, hd: 0.31, y0: 0, y1: 0.52, walk: true, tag: "colosseum:bench" });
      c.box({ x: CENTER.x - SAND.a - OUTER.off - 22, z: CENTER.z + 18, ry: 0.5, hw: 4.2, hd: 4.2, y0: 0, y1: 4, walk: false, roof: false, tag: "colosseum:colossus" });
    },
    edge: landEdge([W, H], 1),
    install: async (o) => (await import("../colosseum/install.js")).install({ ...o, spec }),
  };
  return spec;
}
