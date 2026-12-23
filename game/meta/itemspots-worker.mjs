/**
 * The two worlds' landmarks, worked out in a thread of their own (itemspots.mjs): building both layouts takes most of
 * a second of one thread, which must not be the game server's. Posts { playground, universe }, each
 * { launchpad: { x, z }, places: { id: { x, z, ry, fit } } }, and ends.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { MAP } from "../public/js/engine/art/layout.js";
import { worldLayout } from "../public/js/meta/world-layout.js";
import { WORLDS } from "../public/js/meta/worlds.js";
import { locationsOf } from "../tools/universe-twins.mjs";

const read = (rel) => JSON.parse(readFileSync(path.join(workerData.root, "game", rel), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const slim = (L) => ({ launchpad: { x: L.launchpad.x, z: L.launchpad.z }, places: Object.fromEntries([...L.places.values()].map((p) => [p.id, { x: p.x, z: p.z, ry: p.ry, fit: p.fit }])) });
parentPort.postMessage({
  // (world-layout.js: the very function the page builds each world with, from the same file)
  playground: slim(worldLayout(WORLDS.playground.layout, read(`public${WORLDS.playground.json}`), LOCATIONS, MAP, REGIONS)),
  universe: slim(worldLayout(WORLDS.universe.layout, read(`public${WORLDS.universe.json}`), LOCATIONS, MAP, REGIONS)),
});
