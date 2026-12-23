// A world's layout from its json, the one way it's built (worlds.js WORLDS[id].layout: "spiral" for Sendy Universe,
// the Crystal Palace in the Flower of Life, layout-spiral.js; anything else the Playground's islands, layout.js). The
// page (world.js) and the server's item spots (meta/itemspots-worker.mjs) both call it, so the landmarks the server
// measures a shard or a Send Block from are where players see them.
import { buildLayout } from "./layout.js";
import { buildSpiral } from "./layout-spiral.js";

export const worldLayout = (kind, json, LOCATIONS, MAP = null, REGIONS = null) => (kind === "spiral" ? buildSpiral(json, LOCATIONS) : buildLayout(json, LOCATIONS, MAP, REGIONS));
