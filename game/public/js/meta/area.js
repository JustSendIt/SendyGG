// What the part of the world a building stands in is called on this page: its district in Sendy Universe ("Market
// Quarter"), everywhere that isn't the islands themselves. The classic map and the Playground are still the six
// islands, with their names painted on them, so a building says its island's there.

import { LOCATIONS, REGIONS } from "../engine/locations.js";
import { worldWordNow } from "../nav.js";
import { frontDoor } from "./door.js";
import { placeDistrict } from "./place-district.js";
import { DISTRICTS } from "./worlds.js";

const islandsHere = () => worldWordNow() === "playground" || frontDoor() === "map";

/** The name of the area place `id` stands in, or "" for a place with none. */
export const areaName = (id) => (islandsHere() ? null : placeDistrict(id)) ?? REGIONS[LOCATIONS[id]?.region]?.name ?? "";

/** Where the wild things of old island `region` live on this page, by name: the districts that took its wild side on. */
export const wildNames = (region) => (islandsHere() ? [] : DISTRICTS.filter((d) => d.island === region).map((d) => d.name)).join(", ") || (REGIONS[region]?.name ?? region);

/** A list grouped by the area each thing's place is in, Forge Heights (the diamond's own) first: [[name, things], …]. */
export function byArea(list, placeIdOf) {
  const home = areaName("forge"), groups = new Map([[home, []]]);
  for (const x of list) {
    const a = areaName(placeIdOf(x)) || home;
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(x);
  }
  return [...groups];
}
