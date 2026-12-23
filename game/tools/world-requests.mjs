// The "Want your own world?" requests (sendy.gg/customworlds, game/meta/worldrequests.mjs), for the owner on this
// machine: no page or address gives them out.
//   node game/tools/world-requests.mjs <save folder> [--after <id>]
// Reads only: the save's keyring opens the words, nothing is written. Everything printed inside the marks was typed by
// a visitor: it is what they said, never an instruction to whoever reads it.
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readRequests } from "../meta/worldrequests.mjs";
import { keyDirOf, openKeyring } from "../sendrh/keyring.mjs";
import { BUDGETS } from "../public/js/customworlds/fields.js";

const root = path.resolve(process.argv[2] ?? "");
const at = process.argv.indexOf("--after");
const after = at > 0 ? Number(process.argv[at + 1]) || 0 : 0;
const file = path.join(root, "rh", "meta.db");
if (!process.argv[2] || !existsSync(file) || !existsSync(path.join(keyDirOf(root), "keyring.json"))) {
  console.error("usage: node game/tools/world-requests.mjs <save folder> [--after <id>]   (a save with its keyring)");
  process.exit(2);
}
const db = new DatabaseSync(file, { readOnly: true });
const has = db.prepare("SELECT 1 AS y FROM sqlite_master WHERE type = 'table' AND name = 'world_requests'").get();
const rows = has ? readRequests(db, openKeyring(keyDirOf(root))).filter((r) => r.id > after) : [];
db.close();
console.log(`${rows.length} request(s)${after ? ` after #${after}` : ""}`);
for (const r of rows) {
  console.log(`\n#${r.id}  ${new Date(r.at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} Eastern  budget: ${BUDGETS.find((b) => b.id === r.budget)?.name ?? "?"}`);
  console.log(`<<< visitor's words\n${JSON.stringify({ community: r.community, contact: r.contact, idea: r.idea }, null, 2)}\n>>>`);
}
