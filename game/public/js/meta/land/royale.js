// Send Royale's land (/royale): a new island every match (royale/map.js from the match's seed), streamed as the
// Sendlands are (stream-land.js, with the island as its terrain: royale/ground.js), the Universe's own buildings on it
// (royale/island3d.js), no flying (a jetpack's hops only), the same walk, run and jump as everywhere.
//
// Which island: the match's (royale/game.js goes to /royale?seed=…&match=… when a match forms); before that, ?seed=N, else the
// day's own.
import { catalogueOf, createIsland, SIZE } from "../royale/map.js";
import { royaleTerrain } from "../royale/ground.js";
import { loadManifest } from "../assets.js";
import { createLandGround, hookColliders } from "./ground-core.js";
import { landEdge, landLayout } from "./layout.js";

export const WORD = "royale";
const COLOR = { city: "#c8ff2e", town: "#7ae86a", landmark: "#ffd23a", poi: "#ff9f43", hamlet: "#e8f0d8", wild: "#9fe0ff" };

/** The island to raise: the match's (globalThis.__royaleSeed, set by the lobby), ?seed=N, or the day's. */
export function seedNow() {
  const want = Number(globalThis.__royaleSeed ?? new URLSearchParams(location.search).get("seed"));
  if (Number.isInteger(want) && want > 0) return want >>> 0;
  const d = new Date();
  return (d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate()) >>> 0;
}

/** The building catalogue the island is built from (the page's copy: the match server reads the same files). */
export async function loadCatalogue() {
  const get = (f) => fetch(`/models/meta/${f}`).then((r) => r.json());
  const [M, rooms, shells] = await Promise.all([loadManifest(), get("rooms.json"), get("royale-shells.json")]);
  return catalogueOf(M.landmarks ?? {}, rooms, shells);
}

export async function landSpec() {
  const seed = seedNow(), catalogue = await loadCatalogue();
  const map = createIsland(seed, catalogue), T = royaleTerrain(map);
  const ground = createLandGround({ heightAt: map.heightAt, walkAt: map.landAt, waterLevelAt: T.waterLevelAt, size: [SIZE, SIZE] });
  const regions = { wild: { name: "Send Royale", color: COLOR.wild, music: "royale", top: null } };
  for (const p of map.places) regions[p.id] = { name: p.name, color: COLOR[p.kind], music: "royale", top: null };
  // until the drop: the biggest city's plaza, beside its pavilion
  const home = map.places.find((p) => p.kind === "city") ?? map.places[0];
  const spawn = { x: home.x + 11, z: home.z, ry: -Math.PI / 2 };
  const layout = landLayout({
    size: [SIZE, SIZE],
    regionAt: (x, z) => map.placeAt(x, z)?.id ?? "wild",
    ground: (x, z) => ground.walkable(x, z),
    regions,
    spawn,
    portals: [],
  });
  layout.terrain = true; // (no island slab: the ground is the heightfield)
  layout.noFly = true; // (until you wear a jetpack with something in its tank: royale/jetpack.js)
  layout.thinAir = false; // (and it climbs the same at any height)
  layout.ownFly = true; // (its own words on how: world.js keeps its toast)
  layout.lift = 0.6; // (a correction upstairs puts you back on that floor, not the one over it)
  layout.views = ["shoulder", "first"]; // (third person over the shoulder, V for first person: world.js)
  layout.version = `royale-${seed}`; // (a spot saved on another island isn't one here)
  layout.safeAt = (x, z) => ground.walkable(x, z) && ground.walkable(x + 1.5, z) && ground.walkable(x - 1.5, z) && ground.walkable(x, z + 1.5) && ground.walkable(x, z - 1.5);
  layout.nearestSafe = (x, z, reach = 64) => ground.nearestWalkable(x, z, reach);
  const spec = {
    id: WORD,
    name: "Send Royale",
    word: WORD,
    seed,
    map,
    T,
    catalogue,
    layout,
    ground,
    colliders(c) {
      hookColliders(c, ground);
      // every building's body (hollow where its room and the way in are), every place's boxes (their tops floors: w; a building's roof holds whoever comes down on it), and
      // the Crystal Palace features' and the places' posts
      for (const o of map.solids) {
        const lx = (o.x0 + o.x1) / 2, lz = (o.z0 + o.z1) / 2;
        c.box({ x: o.x + lx * o.c + lz * o.s, z: o.z - lx * o.s + lz * o.c, ry: Math.atan2(o.s, o.c), hw: (o.x1 - o.x0) / 2, hd: (o.z1 - o.z0) / 2, y0: o.y0, y1: o.y1, walk: Boolean(o.w), roof: Boolean(o.w || o.roof), tag: `royale:${o.b}` });
      }
      for (const p of map.posts) c.circle({ x: p.x, z: p.z, r: p.r, y0: p.y0, y1: p.y1, tag: "royale:crystal" });
    },
    sky: false, // (its install lights it: royale/setting.js)
    edge: landEdge([SIZE, SIZE], 1, { center: map.center, r: map.minCoast + 600, open: (x, z) => map.seaAt(x, z) }),
    install: async (o) => (await import("../royale/install.js")).install({ ...o, spec }),
  };
  return spec;
}
