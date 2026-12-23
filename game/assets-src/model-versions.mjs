// A version for every building model, so a model that changes is fetched again at once. A visitor's browser keeps a
// .glb a day without asking (gate/http.mjs visitorCache: heavy files a day), so a rebuilt building showed the old one
// for up to a day after it went live (the owner, 2026-12-08: a raised floor seen after the floors fix had gone live).
// Each manifest the client reads (manifest.json: the Crystal Palace world's; manifest.classic.json: the Playground's)
// carries `versions`: { "<file>": "<the first 10 hex of its sha256>" } for every landmark's model and prop, and assets.js
// fileUrl() asks for "<file>?v=<version>": a new model is a new address. merge-manifest.mjs writes manifest.json's;
// this writes both (after a model changes without a merge: tools/classic-flush.mjs, a hand edit).
//
//   node game/assets-src/model-versions.mjs [--check]     --check: exit 1 if a manifest's versions aren't its files'
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "models", "meta");
export const MANIFESTS = ["manifest.json", "manifest.classic.json"];

/** A model file's version: the first 10 hex of its sha256. */
export const versionOf = (file) => createHash("sha256").update(readFileSync(path.join(DIR, file))).digest("hex").slice(0, 10);

/** The versions of every model a manifest names among its `landmarks` and `props`, by file, sorted. */
export function versionsOf({ landmarks = {}, props = {} } = {}) {
  const files = [...new Set([...Object.values(landmarks), ...Object.values(props)].map((e) => e?.file).filter(Boolean))].sort();
  return Object.fromEntries(files.map((f) => [f, versionOf(f)]));
}

/** A manifest with its versions current (the rest as it was, `versions` after `version`). */
export function stamped(m) {
  const { version, versions: _old, ...rest } = m;
  return { ...(version !== undefined ? { version } : {}), versions: versionsOf(m), ...rest };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  const stale = [];
  for (const name of MANIFESTS) {
    const file = path.join(DIR, name), text = readFileSync(file, "utf8"), m = JSON.parse(text);
    const now = stamped(m);
    if (JSON.stringify(now.versions) === JSON.stringify(m.versions)) continue;
    stale.push(name);
    if (!check) writeFileSync(file, JSON.stringify(now, null, 1) + (text.endsWith("\n") ? "\n" : "")); // (each as it was laid out)
  }
  if (check && stale.length) (console.log(`versions out of date in ${stale.join(", ")}: run node game/assets-src/model-versions.mjs`), process.exit(1));
  console.log(check ? "model versions current" : stale.length ? `stamped ${stale.join(", ")}` : "model versions already current");
}
