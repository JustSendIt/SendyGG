// The Kingdom Realm on the Universe's engine (land mode, world.js `setLand`): every realm area a land, by its own word
// (routes.js REALM_AREAS: /kingdomfields, /monsterlair, /colosseum …). The overworld's five words (Fields, City, Woods,
// Docks, Avenues) are one stitched land: the word says where you come in. Each land's layout, walls and edge come
// from the area's own tile grid (realm/areas/grid.js, the old engine's collision grid exactly), one tile a metre; its
// install (realm-install.js) draws it in the Universe's style and starts its foes, its doors and its players.
//
//   const spec = await landSpec("monsterlair")   → { id, name, area, word, layout, colliders, edge, sky, install, … }
//   realmLand(area)                              → { id, room, words } (pure: which land and socket room an area is)
import { realmAreas } from "/realm/areas/data.js";
import { areaGrid } from "/realm/areas/grid.js";
import { REALM_AREAS, REALM_AREA_NAMES } from "../../routes.js";
import { standY } from "/realm/world3d/arena.js";
import { blockedRects, landEdge, landLayout } from "./layout.js";

const AREA_OF = Object.fromEntries(Object.entries(REALM_AREAS).map(([a, w]) => [w, a]));
export const OVERWORLD = ["fields", "city", "woods", "docks", "avenues"];
const UNDER = ["cave", "cave_b1", "cave_b2"];

/** Which land an area is (its saved spot: P.lands[id]) and its room on the realm socket (game/meta/realm.mjs ROOM). */
export function realmLand(area, plot = null) {
  if (OVERWORLD.includes(area)) return { id: "realm-world", room: "world", words: OVERWORLD.map((a) => REALM_AREAS[a]) };
  if (area === "clubhouse") return { id: "realm-clubhouse", room: `clubhouse-${Math.max(1, Math.min(99, Number(plot) | 0 || 1))}`, words: [REALM_AREAS.clubhouse] };
  if (area === "arena" || area === "stands") return { id: `realm-${area}`, room: "arena", words: [REALM_AREAS[area]] };
  return { id: `realm-${area}`, room: area, words: [REALM_AREAS[area]] };
}

// each region's colour on the banner and the minimap, and its music (Music maps any name onto its moods)
// (the zen score's realm moods: engine/audio/zen-score.js ALIAS)
const LOOK = {
  "Kingdom Fields": ["#7ae86a", "fields"], "Kingdom City": ["#ffd23a", "city"], "Kingdom Avenues": ["#c8ff2e", "city"],
  "Kingdom Woods": ["#2fd39a", "woods"], "Kingdom Docks": ["#4fd8ff", "docks"], "Kingdom Wilds": ["#3aa86a", "woods"], "Kingdom Shore": ["#ffe0a0", "docks"],
  "Monster Lair": ["#b06aff", "monsterlair"], "Crystal Tunnels": ["#7ac8ff", "monsterlair"], "The Hollow": ["#ff5a7a", "monsterlair"],
  "The Blacksmith": ["#ff9a3a", "workshop"], "The Colosseum": ["#ff6a3a", "arena"], "Colosseum Stands": ["#ff6a3a", "stands"], Clubhouse: ["#ffb0e0", "clubhouse"],
};
const slug = (title) => title.replace(/^Kingdom /, "").replace(/^The /, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");

// how tall each blocked tile's wall stands (m): what stands there, or what it is (rock, water, a room's wall)
const TALL = {
  hall: 8, armoury: 6, tavern: 5, house_a: 5, house_b: 5, agent_house: 5, shop: 4.5, barn: 5.5, lighthouse: 9, cave_entrance: 2.6,
  pirate_ship: 5, sloop: 4, tree_pine: 4.5, tree_oak: 4.5, tree_round: 4.5, fountain: 1.4, crystal_pad: 0.6, craft_table: 1.2,
  shelf: 2, fireplace: 2, bed: 0.8, table: 1, streetlamp: 3.2, lamp: 3.2, banner: 3, stalagmite_big: 2.6,
};
const LOW = 1.3; // a bush, a stump, a rock, a barrel: jumped against, never stood on

/** The area's tile grid (with the old cave map for the Mine's 1F). */
export async function loadGrid(area, plot = null) {
  const AREAS = realmAreas({ plot });
  const A = AREAS[area] ?? AREAS.fields;
  const caveRows = A.map ? (await fetch(A.map).then((r) => r.json())).rows : null;
  return Object.assign(areaGrid(AREAS, area, { caveRows }), { from: { area, plot, caveRows } }); // (from: a helper thread builds the same one, areas/ground-paint.js)
}

/** Where you come in: the door you came by (`from`), else the area's own start (the overworld: that word's district). */
export function arrival(g, area, from) {
  const A = g.A;
  // facing into the area (its district's middle): yaw π looks north (-z)
  const facing = (p, [x0, z0, x1, z1] = [0, 0, g.W, g.H]) => ({ ...p, ry: Math.hypot((x0 + x1) / 2 - p.x, (z0 + z1) / 2 - p.z) < 1 ? Math.PI : Math.atan2((x0 + x1) / 2 - p.x, (z0 + z1) / 2 - p.z) });
  const at = (p) => ({ x: p.x + 0.5, z: p.y + 0.75 });
  const boxAt = (p) => (A.parts ? A.partAt(p.x, p.z)?.box : undefined);
  if (from && A.arrive?.[from]) {
    const p = at(A.arrive[from]);
    return { ...facing(p, boxAt(p)), door: true };
  }
  if (A.parts) {
    const part = A.parts.find((p) => p.a.title === REALM_AREA_NAMES[area]) ?? A.parts[0];
    return { ...facing(at({ x: part.a.start.x + part.ox, y: part.a.start.y + part.oy }), part.box), box: part.box };
  }
  return facing(at(A.start));
}

export async function landSpec(word) {
  const area = AREA_OF[word] ?? "fields";
  const st = history.state && typeof history.state === "object" ? history.state : {};
  const q = new URLSearchParams(location.search);
  const from = st.from ?? q.get("from") ?? null;
  const plot = st.plot ?? q.get("plot") ?? null;
  const land = realmLand(area, plot);
  const g = await loadGrid(area, plot);
  const { A, W, H, flags } = g;
  const under = UNDER.includes(area), indoor = flags.INDOOR, pit = flags.PIT;
  // regions: the overworld's districts (stitch's parts: the first listed owns a tile), else the area itself
  const regions = {};
  const regionOf = (title) => {
    const id = slug(title);
    const [color, music] = LOOK[title] ?? ["#c8ff2e", "citadel"];
    regions[id] ??= { name: title, color, music, top: null };
    return id;
  };
  let regionAt;
  if (A.parts) {
    const ids = A.parts.map((p) => regionOf(p.a.title));
    regionAt = (x, z) => {
      const p = A.partAt(x, z);
      return p ? ids[A.parts.indexOf(p)] : null;
    };
  } else {
    const id = regionOf(A.title);
    regionAt = () => id;
  }
  const spawn = arrival(g, area, from);
  // the portal home to the Universe (the Avenues' middle crossing), as the Sendlands' is
  const portals = A.portal ? [{ id: "universe", x: A.portal.x, z: A.portal.y, ry: 0, href: "/world", label: "Sendy Universe" }] : [];
  // every blocked tile's height: what stands on it (placed objects), the Mine's rock, a room's walls; water and the
  // rest at head height
  const tall = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) tall[i] = g.walk[i] ? 0 : 3.2;
  for (const o of g.placed) {
    const h = TALL[o.key] ?? (o.name ? 6 : o.key === "fence" ? 1.1 : LOW);
    for (let y = o.ty; y < o.ty + o.h; y++) for (let x = o.tx; x < o.tx + o.w; x++) if (x >= 0 && y >= 0 && x < W && y < H && !g.walk[y * W + x]) tall[y * W + x] = h;
  }
  if (g.CAVE) g.CAVE.forEach((row, y) => [...row].forEach((ch, x) => ch === "#" && (tall[y * W + x] = 4.6)));
  if (indoor || pit) for (let i = 0; i < W * H; i++) if (!g.walk[i] && tall[i] === 3.2) tall[i] = 4.2;
  for (const l of [...g.LADDERS, ...g.HATCHES]) tall[l.y * W + l.x] = LOW; // (E at the ladder: you never walk onto it)
  const heights = [...new Set(tall)].filter((h) => h > 0);
  const spec = {
    id: land.id,
    name: REALM_AREA_NAMES[area] ?? A.title,
    area,
    word,
    from,
    plot,
    room: land.room,
    grid: g,
    sky: !(under || indoor), // (under the ground and indoors: no sky; the install lights it)
    layout: Object.assign(
      landLayout({
        size: [W, H],
        regionAt,
        ground: (x, z) => !(A.sea && A.sea(Math.floor(x), Math.floor(z)) && !g.walk[Math.floor(z) * W + Math.floor(x)]),
        regions,
        spawn: { x: spawn.x, z: spawn.z, ry: spawn.ry },
        portals,
      }),
      // no flight under the ground, indoors or in the Colosseum (the old realm's rule); a cave's roof
      // (the Colosseum's stands: tiers 1.2 m apart, walked up as the old realm did, a big step)
      { noFly: under || indoor || pit, ceiling: under || indoor ? 2.6 : undefined, step: flags.STANDS ? 2.2 : undefined, arrival: spawn },
    ),
    /** Walls where the grid can't be walked: each as tall as what stands there; round ones (the fountain, the pit's columns). */
    colliders(c) {
      for (const h of heights)
        for (const [x0, z0, x1, z1] of blockedRects(g.walk, W, H, (i) => tall[i] === h))
          c.box({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, ry: 0, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, y0: 0, y1: h, walk: false, roof: false, tag: `realm:${h >= 4.6 ? "rock" : "block"}` });
      for (const o of g.placed) if (o.key === "fountain") c.circle({ x: o.tx + o.w / 2, z: o.ty + o.h / 2, r: 1.5, y1: 1.4, tag: "realm:fountain" });
      if (flags.ARENA) for (const [x, z] of g.arena.cols) c.circle({ x, z, r: 0.75, y1: 3.2, tag: "realm:column" });
      // the stands' tiers and the gate's ramp (arena.js standY), in half-metre cells
      if (flags.STANDS) {
        const k = 2, GW = W * k, GH = H * k, top = new Float32Array(GW * GH);
        for (let j = 0; j < GH; j++)
          for (let i = 0; i < GW; i++) {
            if (!g.walk[Math.floor(j / k) * W + Math.floor(i / k)]) continue;
            const y = standY((i + 0.5) / k, (j + 0.5) / k);
            if (y > 0.05) top[j * GW + i] = Math.round(y * 4) / 4;
          }
        for (const h of new Set(top))
          if (h > 0)
            for (const [x0, z0, x1, z1] of blockedRects(null, GW, GH, (i) => top[i] === h))
              c.box({ x: (x0 + x1) / 2 / k, z: (z0 + z1) / 2 / k, ry: 0, hw: (x1 - x0) / 2 / k, hd: (z1 - z0) / 2 / k, y0: 0, y1: h, walk: true, tag: "realm:tier" });
      }
    },
    edge: landEdge([W, H], 0.5),
    install: async (o) => (await import("./realm-install.js")).install({ ...o, spec }),
  };
  return spec;
}
