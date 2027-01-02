// Where a player is, in words (friends.js, panels.js, index.js): a district of Sendy Universe, an island of the
// Playground, or a part both worlds share. And what the list of players you're on is called: everyone in Sendy Universe
// is on one (worlds.js shardOf), each of the Playground's islands has its own.
import { REGIONS } from "../../engine/locations.js";
import { WORLDS, UNIVERSE_SHARD, districtName, shardOf } from "../worlds.js";

const PARTS = {
  space: { name: "space", at: "up in space" },
  ski: { name: "the mountains", at: "out at the mountains" }, // (Sendy Beach at their feet too)
  sports: { name: "the stadiums", at: "at the stadiums" },
  circuit: { name: "the Send Sky Circuit", at: "on the Send Sky Circuit" },
};

/** A region's name: "Market Quarter", "the mountains". */
export const regionName = (r) => PARTS[r]?.name ?? REGIONS[r]?.name ?? districtName(r) ?? r ?? "";
/** Where that is, after someone's name: "in Market Quarter", "up in space". */
export const whereIs = (r) => PARTS[r]?.at ?? `in ${regionName(r)}`;
/** The same at the start of a line: "In Market Quarter". */
export const atWhere = (r) => whereIs(r).replace(/^./, (c) => c.toUpperCase());
/** What you and everyone on your list are in: "Sendy Universe". */
export const listName = (r) => (r && shardOf(r) === UNIVERSE_SHARD ? WORLDS.universe.name : regionName(r));
