// Send Royale Arenas' land (/arenas): one hand-laid map (royale/arenas/, built by royale/arena-map.js: the same boxes the
// match server traces shots against and its computer players walk), on flat ground, its walls and floors as the
// Universe's colliders (every box stood on where its top is a step up, a wall above that; stairs are boxes a step
// apart), no flying, the same walk, run and jump as everywhere.
//
// Which map: the match's (the lobby goes to /arenas?map=…&match=… when a match forms); else ?map=, else the first.
import { ARENAS, ARENA_IDS } from "../royale/arenas/index.js";
import { buildArena } from "../royale/arena-map.js";
import { landEdge, landLayout } from "./layout.js";

export const WORD = "arenas";

/** The map to raise: the match's (globalThis.__arenaMap, set by the lobby), ?map=, else the first. */
export function mapNow() {
  const want = String(globalThis.__arenaMap ?? new URLSearchParams(location.search).get("map") ?? "");
  return ARENAS[want] ? want : ARENA_IDS[0];
}

export async function landSpec() {
  const id = mapNow(), map = buildArena(ARENAS[id]), [W, D] = map.size;
  const [sx, sz, sry] = map.spawns[0][0];
  const regions = { arena: { name: map.name, color: "#e2b65a", music: "royale", top: null } };
  const layout = landLayout({ size: [W, D], regionAt: () => "arena", ground: () => true, regions, spawn: { x: sx, z: sz, y: map.standAt(sx, sz), ry: sry } });
  layout.noFly = true;
  layout.lift = 0.6; // (rooms: you're set down on the floor the match says, not the ceiling over it)
  layout.views = ["shoulder", "first"];
  layout.version = `arenas-${id}`; // (a spot saved on another map isn't one here)
  layout.arrival = { x: sx, z: sz, y: map.standAt(sx, sz), ry: sry, door: true }; // (a reload starts you on the spawn: the match puts you where it wants)
  const spec = {
    id: WORD,
    name: `Send Royale Arenas · ${map.name}`,
    word: WORD,
    mapId: id,
    map,
    layout,
    sky: false, // (its install lights it: royale/arena-light.js)
    colliders(c) {
      for (const o of map.solids) c.box({ x: o.x, z: o.z, ry: 0, hw: (o.maxX - o.minX) / 2, hd: (o.maxZ - o.minZ) / 2, y0: o.y0, y1: o.y1, walk: true, wall: true, tag: "arena" });
      for (const p of map.posts) c.circle({ x: p.x, z: p.z, r: p.r, y0: p.y0, y1: p.y1, tag: "arena:post" });
    },
    edge: landEdge([W, D], 1),
    install: async (o) => (await import("../royale/arena-install.js")).install({ ...o, spec }),
  };
  return spec;
}
