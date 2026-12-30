// A world's layout from its json, the one way it's built (worlds.js WORLDS[id].layout: "spiral" for Sendy Universe,
// the Crystal Palace in the Flower of Life, layout-spiral.js; anything else the Playground's islands, layout.js). The
// page (world.js) and the server's item spots (meta/itemspots-worker.mjs) both call it, so the landmarks the server
// measures a shard or a Send Block from are where players see them.
import { buildLayout } from "./layout.js";
import { spiralSteps } from "./layout-spiral.js";
import { atOnce } from "../engine/breath.js";

export const worldLayout = (...a) => atOnce(layoutSteps(...a));
/** The same a step at a time (engine/breath.js inSteps()): the page's loading screen goes on moving. */
export function* layoutSteps(kind, json, LOCATIONS, MAP = null, REGIONS = null) {
  return kind === "spiral" ? yield* spiralSteps(json, LOCATIONS) : buildLayout(json, LOCATIONS, MAP, REGIONS);
}
