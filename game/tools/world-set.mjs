// Adds or replaces one module's entry in lib/world.json, atomically, so several
// builders can register modules at the same time without losing each other's.
//   node game/tools/world-set.mjs '<module entry as JSON>'          upsert by id
//   node game/tools/world-set.mjs --remove <id>
// New modules are appended in cut order (after their dependencies).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../lib/world.json");
const LOCK = FILE + ".lock";
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
for (let i = 0; ; i++) {
  try {
    fs.mkdirSync(LOCK);
    break;
  } catch {
    if (i > 200) throw new Error(`${LOCK} is held; remove it if no builder is running`);
    sleep(50);
  }
}
try {
  const world = JSON.parse(fs.readFileSync(FILE, "utf8"));
  if (process.argv[2] === "--remove") {
    world.modules = world.modules.filter((m) => m.id !== process.argv[3]);
  } else {
    const entry = JSON.parse(process.argv[2]);
    for (const k of ["id", "group", "title", "summary", "facets"]) if (!entry[k]) throw new Error(`entry needs ${k}`);
    const at = world.modules.findIndex((m) => m.id === entry.id);
    if (at >= 0) world.modules[at] = entry;
    else world.modules.push(entry);
  }
  const tmp = FILE + ".tmp" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(world, null, 2) + "\n");
  fs.renameSync(tmp, FILE);
  console.log(`world.json: ${world.modules.length} modules`);
} finally {
  fs.rmdirSync(LOCK);
}
