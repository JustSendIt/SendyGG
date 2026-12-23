// Rewrites meta/README.md's "Mode by mode" table from public/js/meta/bindings.js (game/meta/test/bindings.test.mjs
// fails while it's stale).   node game/tools/bindings-table.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tables } from "../public/js/meta/bindings.js";

const README = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/js/meta/README.md");
const md = fs.readFileSync(README, "utf8");
const next = md.replace(/<!-- bindings:start -->[\s\S]*?<!-- bindings:end -->/, `<!-- bindings:start -->\n${tables()}\n<!-- bindings:end -->`);
if (next === md) console.log("README.md: the table is up to date");
else fs.writeFileSync(README, next), console.log("README.md: table rewritten");
