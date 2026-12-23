// Send Royale Arenas: every map, by id, in the lobby's order (each is pure data: kit.js).
import market from "./market.js";
import quarter from "./quarter.js";
import port from "./port.js";
import station from "./station.js";
import tower from "./tower.js";
import subway from "./subway.js";
import hangar from "./hangar.js";
import temple from "./temple.js";
import railyard from "./railyard.js";
import suburb from "./suburb.js";

export const ARENAS = Object.fromEntries([market, quarter, port, station, tower, subway, hangar, temple, railyard, suburb].map((a) => [a.id, a]));
export const ARENA_IDS = Object.keys(ARENAS);
