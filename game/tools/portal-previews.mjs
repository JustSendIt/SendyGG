#!/usr/bin/env node
// Every portal's arrival picture (public/img/portals/<key>.webp: portal-dest.js), drawn from where you'll arrive, the way
// you'll face, at half past noon, the HUD hidden, 1280 × 720: Sendy Universe's Deck and its eight districts, the
// Playground's Launchpad and its islands, and each page a portal opens. Run it against a local server of this checkout
// (a public-mode one: PUBLIC_ORIGIN, PUBLIC_ONLY=1) after the world, a land or a showcase world changes:
//   node game/tools/portal-previews.mjs --origin http://localhost:4951 [--only world,citadel]
// Each page is its own headless run (tools/portal-preview-steps.js), signed in as one fresh Send ID (signup-steps.js).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "..", "public", "img", "portals");
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const origin = arg("origin");
if (!origin) throw new Error("usage: node game/tools/portal-previews.mjs --origin http://localhost:PORT [--only world,golf]");
const PAGES = ["world", "playground", "citadel", "kingdomcity", "colosseum", "robinhoodworld", "arbitrumworld", "golf", "worlds", "soccer", "football", "baseball", "basketball", "hockey", "tennis", "volleyball", "bowling"];
const only = arg("only")?.split(",") ?? PAGES;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "portal-previews-"));
const run = (args) => spawnSync(process.execPath, [path.join(HERE, "playtest.mjs"), "--profile", profile, "--width", "1280", "--height", "720", "--timeout", "900000", ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
// a Send ID first, so every page opens as a player's
const up = run(["--title", "--url", `${origin}/`, "--script", path.join(HERE, "signup-steps.js")]);
console.log(up.stdout.trim().split("\n").slice(-6).join("\n"));
fs.mkdirSync(OUT, { recursive: true });
for (const page of only) {
  const r = run(["--url", `${origin}/${page}`, "--init", path.join(HERE, "portal-preview-init.js"), "--script", path.join(HERE, "portal-preview-steps.js"), "--shots", OUT, "--wait", "4000"]);
  let res = null;
  try {
    res = JSON.parse(r.stdout);
  } catch {}
  console.log(page, res ? JSON.stringify(res.result) : r.stdout.slice(-400), res?.errors?.length ? res.errors.slice(0, 3) : "");
}
fs.rmSync(profile, { recursive: true, force: true });
