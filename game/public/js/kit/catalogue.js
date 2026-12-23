// The Sendy World Kit's catalogue: everything a world can place, by id (game/KIT.md). Pure data, so the server's
// sanitiser (format.js), the editor and the tests read the same lists; kit-format.test.mjs keeps the asset lists the
// same as models/meta/manifest.json.
//
//   building  a Sendy Universe landmark (models/meta/place-<id>.glb): its name in the game, its footprint (m)
//   prop      the asset factory's props (models/meta/prop-<id>.glb)
//   kit       the kit's own buildings (kit/build.js), drawn from primitives in a world's own colours
//   npc       a character to talk to (models/meta/npc-<id>.glb)
//   creature  a Glitchling (models/meta/glitch-<id>.glb), standing about
//   portal    a ring to another page of the game (format.js PORTAL_WORDS) or another world
//   quirk     one of the game's quirks (meta/fun/quirk-models.js), standing still
//   vehicle   a ride or a Send Sky Circuit car, parked
//   nature    a tree, bush, palm, crystal tree, rock or lily pad: drawn instanced (kit/extras.js)

import { CARS } from "../meta/circuit/cars.js";

/** The landmarks: [id, name, footprint w, footprint d, height]. */
export const BUILDINGS = [
  ["forge", "Forge Peak", 18, 18, 16], ["lab", "The Cutting Lab", 16, 16, 15], ["crown", "Crown Hall", 17, 17, 16], ["ledger", "The Ledger Bank", 16, 16, 16],
  ["watchtower", "The Watchtower", 15, 15, 20], ["chronicle", "The Chronicle", 15, 15, 23], ["codex", "The Codex Library", 17, 16, 15], ["hero", "Hero Hall", 17, 16, 16],
  ["heroDrop", "Summoning Circle", 17, 17, 14], ["train", "Training Grounds", 18, 17, 9], ["quest", "Adventurers' Gate", 18, 16, 18], ["monster", "Monster Lair", 18, 17, 11],
  ["arena", "The Colosseum", 20, 20, 9], ["treasure", "Treasure Vault", 17, 16, 13], ["equip", "The Armory", 16, 16, 14], ["shop", "General Store", 16, 16, 15],
  ["craft", "The Blacksmith", 17, 16, 15], ["treasureDrop", "Sky Dock", 16, 16, 15], ["amm", "Riverside Market", 18, 16, 14], ["twap", "Oracle Tower", 15, 15, 17],
  ["referral", "Crossroads Inn", 17, 16, 17], ["revenue", "Revenue Well", 16, 16, 14], ["pol", "POL Reservoir", 19, 16, 10], ["feeRouter", "The Fee Mill", 17, 16, 14],
  ["staking", "Staking Temple", 17, 17, 16], ["farm", "The Fields", 19, 17, 15], ["gauge", "Town Hall", 18, 16, 20], ["bribe", "Bribe Tavern", 17, 16, 14],
  ["grant", "Grants Council", 17, 17, 18], ["bounty", "Bounty Billboard", 17, 16, 16], ["drop", "NFT Gallery", 17, 16, 16], ["premium", "Premium Club", 16, 16, 16],
  ["curve", "Rocket Pad", 17, 17, 15], ["ladder", "The Lighthouse", 16, 16, 20], ["nftLoan", "Valley Bank", 17, 16, 13], ["uri", "Card Museum", 17, 16, 13],
  ["vesting", "Vesting Orchard", 18, 17, 16], ["airdrop", "Airdrop Tower", 16, 16, 21], ["lockVault", "Lock Vault", 16, 16, 15], ["rugEscrow", "Launch Escrow", 17, 16, 12],
  ["sequencer", "Sequencer Beacon", 16, 16, 17], ["lending", "Credit Union", 17, 16, 11], ["lendVault", "Pooled Vault", 16, 16, 15], ["restaking", "Compounding Shrine", 16, 16, 13],
  ["harvest", "Harvest Silo", 18, 17, 18], ["stream", "Revenue Stream", 17, 16, 14], ["market", "Send Marketplace", 18, 17, 13], ["aggregator", "Route Finder", 16, 16, 14],
  ["feeLocker", "Fee Locker", 17, 16, 10], ["crier", "Town Crier", 17, 17, 17], ["stats", "Stats Hall", 17, 16, 14], ["idoffice", "Send ID Office", 17, 16, 13],
  ["power", "Send Power Tower", 16, 16, 23], ["wall", "The Send Wall", 17, 16, 16], ["plaza", "Frens Plaza", 18, 18, 8], ["halls", "Community Halls", 18, 16, 12],
  ["squads", "Squad HQ", 17, 16, 15], ["forum", "The Forum", 18, 18, 11], ["calls", "Calls Exchange", 17, 16, 12], ["memes", "Meme Market", 18, 16, 13], ["trading", "The Trading Desk", 17, 16, 13],
  ["rocket", "Rocket Launch Tower", 17, 17, 19], ["arcade", "Send Arcade", 16, 16, 15], ["ghosts", "Ghost Gallery", 17, 16, 15], ["lodge", "Moderators' Lodge", 17, 16, 18],
  ["kiosk", "Kiosk", 16, 16, 10], ["season", "Season Hall", 20, 20, 24], ["sendling", "The Hatchery", 16, 16, 12], ["wardrobe", "The Fitting Room", 16, 16, 16],
  ["workshop", "Toy Workshop", 17, 16, 16], ["prizeDraw", "Prize Booth", 16, 16, 12], ["rally", "Rally Stadium", 20, 18, 9], ["rental", "Buddy Board", 16, 16, 12],
];
/** The props: [id, name, radius of what stops you (0: walk through)]. */
export const PROPS = [
  ["sendBlock", "Send Block", 0.7], ["shard", "Shard", 0], ["star", "Star", 0], ["saveCrystal", "Save Crystal", 0.8], ["warpRing", "Warp ring (decor)", 0],
  ["neonPalm", "Neon palm", 0.5], ["crystalTree", "Crystal tree", 0.6], ["dataPillar", "Data pillar", 0.9], ["signpost", "Signpost", 0.25], ["lamp", "Lamp", 0.2],
  ["bench", "Bench", 0], ["bush", "Bush", 0], ["rock", "Rock", 0.6], ["fence", "Fence", 0], ["bridge", "Little bridge", 0], ["tallGrass", "Tall grass", 0], ["captureCube", "Capture cube", 0],
];
/**
 * The kit's own buildings (kit/build.js): [id, name, footprint w, d, height]. Drawn in the world's colours (or the
 * piece's own tint and tint2), in the world's style: "rounded" (pills and domes) or "ribbon" (bands and angles).
 */
export const KITS = [
  ["castle", "Castle", 30, 26, 22], ["tower", "Tower", 8, 8, 16], ["hall", "Hall", 16, 12, 9], ["pavilion", "Pavilion", 12, 12, 7],
  ["arch", "Gateway arch", 10, 3, 8], ["kiosk", "Kiosk", 6, 6, 4.5], ["sign", "Sign board", 4, 1, 4], ["welcomeboard", "Welcome board", 5, 1, 4.6], ["picture", "Picture on a stand", 2.6, 1, 3], ["poster", "Poster (for a wall)", 3.1, 0.3, 2.3], ["picbanner", "Picture banner", 3.4, 0.6, 5.4], ["stage", "Stage", 14, 10, 5],
  ["dome", "Dome", 14, 14, 10], ["column", "Column", 2, 2, 7], ["fountain", "Fountain", 8, 8, 3], ["wall", "Wall", 10, 1.2, 3.5],
  // a medieval castle (kit/castle.js), in its world's stone and slate, and fountains with real water (kit/water.js)
  ["curtain", "Curtain wall (20 m)", 20, 4, 13], ["curtainshort", "Curtain wall (12 m)", 12, 4, 13], ["drumtower", "Round tower", 10, 10, 20],
  ["squaretower", "Square tower", 9, 9, 20], ["gatehouse", "Gatehouse", 22, 13, 21], ["keep", "Keep", 22, 26, 34], ["greathall", "Great hall", 23, 12, 16],
  ["chapel", "Chapel", 10, 17, 17], ["well", "Well", 4, 4, 4], ["stairs", "Stairs to the walls", 3, 18, 12], ["drawbridge", "Drawbridge", 7, 12, 5],
  ["banner", "Banner", 2, 1, 9], ["board", "Notice board", 3.4, 1, 4], ["fountaintiered", "Tiered fountain", 11, 11, 7], ["fountainrill", "Rill fountain", 7, 34, 3],
  // rooms built against the curtain (walk in; rooms side by side open into each other), and terraces to raise a ward on
  ["room", "Room: hall", 14, 12, 14], ["roomgate", "Room: gate hall", 14, 12, 14], ["roomexchange", "Room: counting house", 14, 12, 14],
  ["roomtreasury", "Room: treasury", 14, 12, 14], ["roomvault", "Room: strongroom", 14, 12, 14], ["roomguard", "Room: guardroom", 14, 12, 14],
  ["roommap", "Room: map room", 14, 12, 14], ["roomlibrary", "Room: library", 14, 12, 14], ["roomforge", "Room: forge", 14, 12, 14],
  ["roomworkshop", "Room: workshop", 14, 12, 14], ["roomcouncil", "Room: council chamber", 14, 12, 14], ["roomchapel", "Room: chapel", 14, 12, 14],
  ["roomfountain", "Room: fountain room", 14, 12, 14], ["flight", "Flight of steps (4.8 m)", 5.8, 8.2, 6], ["terrace", "Terrace (4.8 m)", 22, 20, 5],
  ["parapet", "Parapet", 8.2, 0.8, 1.2],
];
/** The castle's pieces (kit/castle.js) and its fountains (kit/water.js): drawn in the world's stone, not its kit colours. */
export const ROOM_REFS = ["room", "roomgate", "roomexchange", "roomtreasury", "roomvault", "roomguard", "roommap", "roomlibrary", "roomforge", "roomworkshop", "roomcouncil", "roomchapel", "roomfountain"];
export const CASTLE = new Set(["curtain", "curtainshort", "drumtower", "squaretower", "gatehouse", "keep", "greathall", "chapel", "well", "stairs", "drawbridge", "banner", "board", ...ROOM_REFS, "flight", "terrace", "parapet"]);
export const FOUNTAIN = new Set(["fountaintiered", "fountainrill"]);
/** The characters (models/meta/npc-<id>.glb). */
export const NPC_LOOKS = ["sendy", "ribbit", "shibe", "ape", "bull", "bear", "rooster", "wizard", "upbot", "raccoon", "whale", "hammy", "gigabrain", "feels", "chad", "moonkid", "glitchcat", "ser", "fren", "wen", "anon", "rekt"];
/** The Glitchlings (models/meta/glitch-<id>.glb). */
/**
 * The game's own quirks (meta/fun/quirk-models.js), vehicles (bike/, moto/, atv/, jetski/, sled/, the Send Sky Circuit's
 * cars: circuit/) and nature (meta/trees.js's species, the islands' palms, crystal trees and rocks, meta/sea/lilies.js's
 * pad), as pieces: [id, name, footprint w, d, height]. The real models (kit/extras.js); quirks and vehicles stand still
 * (their tricks and rides are Sendy Universe's), nature is drawn instanced.
 */
export const QUIRKS = [
  ["shroom", "Boing Shroom", 3.2, 3.2, 2.2], ["hodl", "HODL Button", 2, 2, 1.4], ["hats", "Hat-o-Matic", 1.8, 1.4, 2.6], ["rock", "Pebble the Talking Rock", 1.8, 1.8, 1.4],
  ["disco", "Disco Floor", 6, 6, 3], ["mole", "Glitch-a-Mole", 3, 3, 1.2], ["cannon", "Confetti Cannon", 2, 2.4, 1.8], ["well", "Wishing Well", 2.4, 2.4, 2.6],
  ["zip", "Neon Zipline tower", 2.4, 2.4, 7], ["ball", "Mega Beach Ball", 2.2, 2.2, 2.2], ["gong", "The Big Gong", 2.6, 1.2, 3.2], ["selfie", "Selfie Spot", 3, 2, 3],
  ["cat", "Biscuit the Napping Cat", 1, 0.6, 0.6], ["dnp", "DO NOT PRESS", 1.4, 1.4, 1.6], ["duck", "Quackers", 0.8, 0.8, 1], ["portal", "Wobble Portal", 3, 1, 3.4], ["cloud", "Grumpy Cloud", 3, 2, 5],
];
export const VEHICLES = [
  ["bike", "Mountain bike", 0.8, 2, 1.2], ["moto", "Motocross bike", 0.9, 2.3, 1.3], ["atv", "ATV", 1.3, 2.1, 1.3], ["jetski", "Jet ski", 1.3, 3.4, 1.1], ["sled", "Snowmobile", 1.2, 3.2, 1.3],
  ...CARS.map((c) => [`car:${c.id}`, c.name, c.look.W, c.look.L, c.look.H]),
];
export const NATURE = [
  ["oak", "Oak", 5, 5, 6.4], ["birch", "Birch", 3.6, 3.6, 7.4], ["pine", "Pine", 4, 4, 6.9], ["apple", "Apple tree", 4.6, 4.6, 5], ["maple", "Maple", 5, 5, 6.8],
  ["cherry", "Cherry blossom", 4.6, 4.6, 5.2], ["shrub", "Shrub", 1.8, 1.8, 1.3], ["azalea", "Azalea", 1.8, 1.8, 1.25], ["hideout", "Hiding bush", 2.8, 2.8, 2.4],
  ["boxwood", "Boxwood", 1.8, 1.8, 1.3], ["palm", "Neon palm", 3, 3, 6], ["crystal", "Crystal tree", 2.6, 2.6, 4], ["rock", "Rock", 1.6, 1.6, 1.2], ["lilypad", "Lily pad", 1.4, 1.4, 0.1],
  ["flowers:daisy", "Daisies", 4, 4, 0.5], ["flowers:tulip", "Tulips", 4, 4, 0.6], ["flowers:lily", "Lilies", 4, 4, 0.7], ["flowers:poppy", "Poppies", 4, 4, 0.6], ["flowers:pom", "Pom-poms", 4, 4, 0.6],
  ["grass", "Grass patch", 5, 5, 0.8], ["hill", "Hill", 24, 24, 4], ["bighill", "Big hill", 44, 44, 9],
  ["sea:dolphin", "Dolphins", 14, 14, 2], ["sea:orca", "Orcas", 20, 20, 3], ["sea:turtle", "Sea turtles", 8, 8, 1], ["sea:jelly", "Jellyfish", 6, 6, 1.5], ["sea:manta", "Manta rays", 12, 12, 1],
  ["sea:puffer", "Pufferfish", 5, 5, 1], ["sea:clownfish", "Clownfish", 4, 4, 1], ["sea:stingray", "Stingrays", 8, 8, 1], ["sea:octopus", "Octopus", 3, 3, 1],
];
/** The nature drawn with the ground (rebuilt with it: kit/hills.js, flora.js `placed`): hills, flower and grass patches. */
export const GROUNDED = (ref) => ref === "hill" || ref === "bighill" || ref === "grass" || String(ref).startsWith("flowers:");
/** What may stand off the land (on the water): a lily pad, a jet ski. Sea life (SEA_LIFE) only lives there. */
export const AFLOAT = new Set(["nature:lilypad", "vehicle:jetski"]);
export const SEA_LIFE = (kind, ref) => kind === "nature" && String(ref).startsWith("sea:");
export const CREATURES = ["sparkfly", "rocketoad", "moonhop", "blazepup", "drizzlet", "dipduck", "slumpslug", "bluboo", "vaultle", "gripcrab", "pebblet", "mossmole"];
/** The plants an island grows (biomes.js BIOMES), and "plain": nothing but its own colours. */
export const BIOMES = ["palace", "heights", "gardens", "fair", "commons", "quarter", "farms", "treasury", "keep", "plain"];
export const BIOME_NAMES = {
  palace: "Crystal garden", heights: "Alpine heights", gardens: "Blossom gardens", fair: "Palm boardwalk", commons: "Parkland",
  quarter: "Orchard", farms: "Wildflower meadow", treasury: "Red-rock desert", keep: "Old forest", plain: "Plain (no plants)",
};
/** The music a world plays (engine/music.js themes). */
export const MUSIC = ["title", "forge", "valley", "kingdom", "arena"];

const ids = (list) => new Set(list.map((x) => (Array.isArray(x) ? x[0] : x)));
/** Every id of every kind, for the sanitiser. */
export const REFS = {
  building: ids(BUILDINGS),
  prop: ids(PROPS),
  kit: ids(KITS),
  npc: ids(NPC_LOOKS),
  creature: ids(CREATURES),
  portal: new Set(["ring"]),
  quirk: ids(QUIRKS),
  vehicle: ids(VEHICLES),
  nature: ids(NATURE),
};
/** A piece's size on the ground (m) for spacing and the editor's footprint: [w, d, h]. */
export function sizeOf(kind, ref) {
  const row = (list) => list.find((x) => x[0] === ref);
  if (kind === "building") {
    const b = row(BUILDINGS);
    return b ? [b[2], b[3], b[4]] : [16, 16, 14];
  }
  if (kind === "kit") {
    const k = row(KITS);
    return k ? [k[2], k[3], k[4]] : [8, 8, 8];
  }
  const extra = { quirk: QUIRKS, vehicle: VEHICLES, nature: NATURE }[kind];
  if (extra) {
    const r = row(extra);
    return r ? [r[2], r[3], r[4]] : [2, 2, 2];
  }
  if (kind === "prop") return [1.6, 1.6, 2];
  if (kind === "portal") return [6, 2, 5];
  return [1.4, 1.4, 2];
}
/** A piece's name in the catalogue. */
export function nameOf(kind, ref) {
  const row = (list) => list.find((x) => x[0] === ref)?.[1];
  if (kind === "building") return row(BUILDINGS) ?? ref;
  if (kind === "kit") return row(KITS) ?? ref;
  if (kind === "prop") return row(PROPS) ?? ref;
  if (kind === "portal") return "Portal";
  if (kind === "quirk") return row(QUIRKS) ?? ref;
  if (kind === "vehicle") return row(VEHICLES) ?? ref;
  if (kind === "nature") return row(NATURE) ?? ref;
  return ref.replace(/^./, (c) => c.toUpperCase());
}
