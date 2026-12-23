// Writes game/meta/test/fixtures/realm-walk.json: every Kingdom Realm area's walk grid (the tiles nobody may stand
// on) and its placed objects exactly as the old realm engine computed them (realm/world3d/main.js `blocked` and
// `placed`, before its areas moved to realm/areas/), so realm-areas.test.mjs can hold the new pure modules to them.
// It reads main.js as it was at a git revision (default: the last one with AREAS inside it) and runs just that part
// of it in node, with the cave's map from disk.
//
//   node game/tools/realm-walk-fixture.mjs [rev]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as mine from "../public/realm/world3d/mine.js";
import * as arena from "../public/realm/world3d/arena.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rev = process.argv[2] ?? "0b4a84c";
const src = execFileSync("git", ["show", `${rev}:game/public/realm/world3d/main.js`], { cwd: GAME, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n");
const from = src.findIndex((l) => l.startsWith("const T = 16;"));
const to = src.findIndex((l) => l.startsWith("const tallType = "));
if (from < 0 || to < 0) throw new Error("main.js has moved on: pick the revision with AREAS inside it");
const body = src.slice(from, to).join("\n");
const caveMap = JSON.parse(readFileSync(path.join(GAME, "public/realm/world/assets/cave/cave_map.json"), "utf8"));
const run = new Function("AREA", "PLOT_Q", "LOAD", "fetch", "FLOORS", "floorMap", "BELOW", "ABOVE", "SHIFT_1F", "ARENA_CENTER", "ARENA_RADIUS", "standBlocked",
  `return (async () => {\n${body}\nreturn { W: MAP_W, H: MAP_H, blocked, placed };\n})();`);
const out = {};
for (const area of ["fields", "cave", "cave_b1", "cave_b2", "workshop", "arena", "stands", "clubhouse"]) {
  const r = await run(area, "1", { step: async () => {}, tick: async () => {} }, async () => ({ json: async () => caveMap }),
    mine.FLOORS, mine.floorMap, mine.BELOW, mine.ABOVE, mine.SHIFT_1F, arena.ARENA_CENTER, arena.ARENA_RADIUS, arena.standBlocked);
  out[area === "fields" ? "world" : area] = {
    size: [r.W, r.H],
    rows: r.blocked.map((row) => row.map((b) => (b ? "#" : ".")).join("")),
    placed: r.placed.map((o) => [o.key, o.tx, o.ty, o.w, o.h, o.name ?? null]),
  };
}
writeFileSync(path.join(GAME, "meta/test/fixtures/realm-walk.json"), JSON.stringify({ rev, areas: out }) + "\n");
console.log(Object.entries(out).map(([k, v]) => `${k} ${v.size.join("x")} placed ${v.placed.length}`).join("\n"));
