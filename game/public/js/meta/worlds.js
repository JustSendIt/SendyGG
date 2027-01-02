// The worlds of Sendy Universe: one engine, two layouts of the islands. Pure (no DOM, no three.js), so the server
// and the tests import it too.
//
// - Sendy Universe (/world, every place's word): the main world, where everyone arrives. Its middle is the Crystal
//   Palace of High Ascension, the Ascension Deck on top where you arrive, its Grand Stair round it, every building on
//   a golden-angle spiral in eight districts round it, every one you can walk into (layout-spiral.js,
//   public/meta/universe3d.json, palace.js).
// - The Playground (/playground): the islands as they always were (layout.js, public/meta/layout3d.json, the
//   buildings of models/meta/manifest.classic.json), from the launch pad. The chapters (the Story) are its own quest
//   loop; every other world puts its own first.
//
// Past the islands the two are one world: the beach, the sea, the mountains, the stadiums, the Sky Circuit and space,
// where players of both meet. On the islands their regions never overlap, so a region says which world a player is in
// (worldOfRegion). Who sees and hears whom is another matter (shardOf): everyone in Sendy Universe is on one list.

/**
 * The Universe's districts, the palace first, then round it clockwise from north. Each is one kind of thing a player
 * does (the owner, 2026-12-13: "make the districts make sense based on the re-organization of the newest map and based
 * on similar functioning building"); `does` says it in a few words, under its name in the Menu and the tour.
 */
export const DISTRICTS = [
  { id: "palace", name: "Crystal Palace", short: "Palace", does: "Start here: check in, claim, your ID", color: "#f4f0ff", music: "title", island: "town" },
  { id: "heights", name: "Forge Heights", short: "Heights", does: "See how it all works", color: "#9fe0ff", music: "forge", island: "forge" },
  { id: "gardens", name: "Sendling Gardens", short: "Gardens", does: "Raise and dress your Sendling", color: "#ffb38a", music: "title", island: "sendlings" },
  { id: "fair", name: "Fun Fair", short: "Fun Fair", does: "Play games, win prizes", color: "#ff7bd5", music: "title", island: "town" },
  { id: "commons", name: "Frens Commons", short: "Commons", does: "Meet people and vote", color: "#ffd6ec", music: "title", island: "town" },
  { id: "quarter", name: "Market Quarter", short: "Market", does: "Buy, sell and swap", color: "#d8ff3c", music: "valley", island: "valley" },
  { id: "farms", name: "Send Farms", short: "Farms", does: "Put your SEND to work", color: "#46d17f", music: "valley", island: "valley" },
  { id: "treasury", name: "Bank Street", short: "Bank", does: "Save, borrow and send money", color: "#ffe08a", music: "valley", island: "frontier" },
  { id: "keep", name: "Kingdom Keep", short: "Keep", does: "Heroes, quests and battles", color: "#ffb340", music: "kingdom", island: "kingdom" },
];

/**
 * The island a region's wild side comes from: a district's is the island most of its buildings came from (the
 * Glitchlings that live there, the grass they hide in, their encounters' level), an island's is itself.
 */
export const islandOf = (region) => DISTRICTS.find((d) => d.id === region)?.island ?? region;

/** The Playground's islands (engine/locations.js REGIONS; their ids are older than the worlds, so saves keep them). */
export const ISLANDS = ["forge", "kingdom", "valley", "frontier", "town", "sendlings"];
/** The parts both worlds share (game/meta/world.mjs): space, the mountains, the stadiums, the Sky Circuit. */
export const SHARED_REGIONS = ["space", "ski", "sports", "circuit"];

/** Sendy Universe's one list of players (shardOf). */
export const UNIVERSE_SHARD = "universe";
/**
 * The list of players a region's people are on (the owner, 2027-01-02: players see each other across district borders):
 * one for the whole of Sendy Universe, its nine districts and every part past them, so nobody vanishes at a border, a
 * beach or a bridge's end; and one for each of the Playground's islands, @send's own.
 */
export const shardOf = (region) => (ISLANDS.includes(region) ? region : UNIVERSE_SHARD);
/** A border between two districts of Sendy Universe: walked or flown over, it changes only where you are. */
export const isBorder = (a, b) => a !== b && Boolean(worldOfRegion(a) && worldOfRegion(b)) && shardOf(a) === shardOf(b);

// Which is which (the owner, 2026-12-06: "make the crystal palace world the main world at /world and rename is Sendy
// Universe not Crystal Palace and accessible to all users and make the main world and put it at /playground and rename
// it Playground"): Sendy Universe at /world, and every place's page over it, is the Crystal Palace's spiral world,
// where everyone arrives; the Playground is the islands, /playground, from the Launch Pad. Each keeps its own saved
// spot where it always kept it (pos: the spiral's in P.meta3d.u, the islands' in P.meta3d), so a spot in one is never
// where you wake in the other, and nobody's moves with the swap.
export const WORLDS = {
  universe: {
    id: "universe",
    name: "Sendy Universe",
    word: "world",
    layout: "spiral",
    json: "/meta/universe3d.json",
    regions: DISTRICTS.map((d) => d.id),
    pos: "u", // where its saved spot lives: P.meta3d.u
  },
  playground: {
    id: "playground",
    name: "Playground",
    word: "playground",
    layout: "islands",
    json: "/meta/layout3d.json",
    regions: ISLANDS,
    pos: null, // P.meta3d itself, the islands' own
  },
};
export const BASE_WORLD = "universe";

/** The world a page's word opens: /playground the Playground, anything else that is the 3D world the base world. */
export const worldOfWord = (word) => (word === WORLDS.playground.word ? "playground" : BASE_WORLD);
/** The world a region is in, or null for a shared one (and an unknown one): a district Sendy Universe's, an island the Playground's. */
export function worldOfRegion(region) {
  if (!region || SHARED_REGIONS.includes(region)) return null;
  return Object.values(WORLDS).find((w) => w.regions.includes(region))?.id ?? null;
}
/** A Sendy Universe district's name (the islands' are engine/locations.js REGIONS'), or null. */
export const districtName = (r) => DISTRICTS.find((d) => d.id === r)?.name ?? null;
/** Every island-world region either world has (the server's regions and quirk regions add these). */
export const ALL_WORLD_REGIONS = [...ISLANDS, ...DISTRICTS.map((d) => d.id)];
/**
 * A spot the server sends (a present's, a map find's) as this world has it: in Sendy Universe (the spiral) its twin `u`
 * (tools/universe-twins.mjs) when it has one, else as it is.
 */
export const spotIn = (layout, s) => (layout?.kind === "spiral" && Array.isArray(s?.u) ? { ...s, x: s.u[0], y: s.u[1] ?? s.y, z: s.u[2] } : s);
/**
 * How public/meta/universe3d.json groups the places (before its layout is built: the launch pad over a loading
 * world): { order, regions, regionOf } as menu.js placeRegions gives them.
 */
export function spiralRegions(json) {
  const of = new Map(Object.keys(json?.palace?.places ?? {}).map((id) => [id, "palace"]));
  for (const d of json?.districts ?? []) for (const id of d.places) of.set(id, d.id);
  return { order: DISTRICTS.map((d) => d.id), regions: Object.fromEntries(DISTRICTS.map((d) => [d.id, d])), regionOf: (id) => of.get(id) ?? null };
}
