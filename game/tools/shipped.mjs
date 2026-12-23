#!/usr/bin/env node
// Every change a build ships, for the About page's What's new (the owner, 2026-12-06: "make sure all changes are being
// logged in the What's new section"): the commits in the build's own history from the past DAYS days, by Eastern date,
// newest first, each as its subject line (written for players, as the house style has it). A commit that only touches
// tests, tools, ops, docs or the About page's own generated files is left out, and so are merges.
//
//   node game/tools/shipped.mjs [checkout]     writes <checkout>/game/public/meta/shipped.json (git-ignored)
//
// sendy.gg's deploy runs it in the next live folder before that folder's server starts (game/ops/live-switch.sh): the
// public server can't write game/public/meta, and a file made for each build never conflicts in git. The About page
// puts these lines above whats-new.json's (about-sync.mjs: new modules, places, characters, seasons and features).
import { execFileSync } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DAYS = 30;
const SHIPS = /^(game|contracts|lib)\//; // what reaches sendy.gg: the game, the diamond's contracts, its module list
const BEHIND = [/\/(test|tests|tools|ops)\//, /\.t\.sol$/, /\.md$/i, /^game\/\.about\//, /^lib\/replace\.json$/, /^game\/public\/meta\/(whats-new|about-facts)\.json$/];
/** A file a player meets: the game, contracts or module list, but not its tests, tools, ops, docs or generated log. */
export const shipsToPlayers = (file) => SHIPS.test(file) && !BEHIND.some((r) => r.test(file));

const eastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** A commit's subject as a What's new line: the owner's quoted ask, kept for the history, left out. */
export const lineOf = (subject) => subject.replace(/\s*\(owner[^)]*\)/g, "").replace(/[\s;:,]+$/, "").trim();

/** `git log --format=%x1e%cI%x1f%s --name-only` output -> [{ at, subject, files }]. */
export function parseLog(text) {
  return text
    .split("\x1e")
    .filter((r) => r.trim())
    .map((r) => {
      const [head, ...files] = r.split("\n");
      const [at, subject] = head.split("\x1f");
      return { at, subject: subject ?? "", files: files.map((f) => f.trim()).filter(Boolean) };
    });
}

/** A line about the Playground, @send's alone (the owner, 2026-12-07: "don't show it to any other users"): never told. */
export const tellsOfPlayground = (line) => /playground/i.test(line);
/** A line about the Kingdom Realm, @send's alone too (the owner, 2026-12-15: "Hide it from all other users"): never told. */
export const tellsOfOwnerLand = (line) => /kingdom ?realm/i.test(line);
/** Commits (newest first) -> [{ date, items }], newest date first, a day's lines newest first, each once. */
export function shippedEntries(commits) {
  const days = new Map();
  for (const c of commits) {
    if (!c.files.some(shipsToPlayers)) continue;
    const line = lineOf(c.subject);
    if (!line || tellsOfPlayground(line) || tellsOfOwnerLand(line)) continue;
    const date = eastern.format(new Date(c.at));
    if (!days.has(date)) days.set(date, []);
    if (!days.get(date).includes(line)) days.get(date).push(line);
  }
  return [...days].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, items]) => ({ date, items }));
}

export function shipped(checkout) {
  const git = (...args) => execFileSync("git", ["-C", checkout, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  const build = git("rev-parse", "HEAD").trim();
  const commits = parseLog(git("log", "--no-merges", `--since=${DAYS} days ago`, "--format=%x1e%cI%x1f%s", "--name-only", "HEAD"));
  return { build, entries: shippedEntries(commits) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const checkout = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const out = path.join(checkout, "game/public/meta/shipped.json");
  const s = shipped(checkout);
  writeFileSync(`${out}.tmp`, JSON.stringify(s) + "\n");
  renameSync(`${out}.tmp`, out);
  console.log(`What's new: ${s.entries.reduce((n, e) => n + e.items.length, 0)} shipped changes over ${s.entries.length} days (${s.build.slice(0, 7)})`);
}
