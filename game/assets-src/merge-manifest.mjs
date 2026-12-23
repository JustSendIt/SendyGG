// Joins the two halves of the 3D asset manifest into public/models/meta/manifest.json, the only file the
// client reads to find assets (UNIVERSE.md §3):
//   manifest.chars.json  (the characters builder: avatar, npcs, creatures, items)
//   manifest.world.json  (the world builder: landmarks, props)
//
//   node game/assets-src/merge-manifest.mjs [--drop-missing]
//
// Every file an entry names must exist: models (`file`) next to the manifest, sprites (`card`, `icon`,
// `portraits`) under public/. A missing file fails the merge and nothing is written, unless --drop-missing,
// which leaves that entry out and says so. A half that is not built yet is skipped with a note. Each landmark's model
// gets its version (`versions`: model-versions.mjs), which the client puts on its address.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stamped } from "./model-versions.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUB = path.join(GAME, "public");
const DIR = path.join(PUB, "models", "meta");
const OUT = path.join(DIR, "manifest.json");
const drop = process.argv.includes("--drop-missing");

const SECTIONS = { chars: ["avatar", "npcs", "creatures", "items"], world: ["landmarks", "props"] };
const out = { version: 1 };
const problems = [];
const notes = [];

/** Every file an entry points at: [label, absolute path]. */
function filesOf(entry) {
  const list = [];
  if (entry.file) list.push(["file", path.join(DIR, entry.file)]);
  for (const k of ["card", "icon"]) if (entry[k]) list.push([k, path.join(PUB, entry[k])]);
  for (const [k, v] of Object.entries(entry.portraits ?? {})) list.push(["portrait " + k, path.join(PUB, v)]);
  return list;
}

function check(where, entry) {
  const missing = filesOf(entry).filter(([, f]) => !fs.existsSync(f)).map(([k, f]) => `${k} ${path.relative(PUB, f)}`);
  if (missing.length) problems.push(`${where}: missing ${missing.join(", ")}`);
  return missing.length === 0;
}

for (const [half, keys] of Object.entries(SECTIONS)) {
  const src = path.join(DIR, `manifest.${half}.json`);
  if (!fs.existsSync(src)) {
    notes.push(`manifest.${half}.json is not built yet: ${keys.join(", ")} left out`);
    continue;
  }
  const part = JSON.parse(fs.readFileSync(src, "utf8"));
  if (part.version !== undefined && part.version !== 1) problems.push(`manifest.${half}.json: version ${part.version}, expected 1`);
  for (const key of keys) {
    if (part[key] === undefined) continue;
    if (key === "avatar") {
      if (check("avatar", part.avatar) || !drop) out.avatar = part.avatar;
      continue;
    }
    out[key] = {};
    for (const [id, entry] of Object.entries(part[key])) {
      const ok = check(`${key}.${id}`, entry);
      if (ok || !drop) out[key][id] = entry;
    }
  }
  for (const key of Object.keys(part)) {
    if (key !== "version" && !keys.includes(key)) notes.push(`manifest.${half}.json: "${key}" is not this half's to give, ignored`);
  }
}

const count = (k) => (out[k] ? (k === "avatar" ? 1 : Object.keys(out[k]).length) : 0);
const summary = Object.values(SECTIONS).flat().map((k) => `${k} ${count(k)}`).join(", ");
for (const n of notes) console.log("note:", n);
if (problems.length) {
  for (const p of problems) console.log((drop ? "dropped " : "missing ") + p);
  if (!drop) {
    console.log(`not written: ${problems.length} entr${problems.length === 1 ? "y has" : "ies have"} missing files (--drop-missing leaves them out)`);
    process.exit(1);
  }
}
// (with each landmark model's version, so a model that changes is a new address to the browser: model-versions.mjs)
fs.writeFileSync(OUT, JSON.stringify(stamped(out), null, 1) + "\n");
console.log(`wrote ${path.relative(GAME, OUT)}: ${summary}`);
