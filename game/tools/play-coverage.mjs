// Which contract functions each location's play layer turns into a game verb.
// Every function of every facet should be reachable from a Play tab: as a
// verb tagged fn: "Facet.fn", or a sendAs/view/tryView("Facet", "fn") call.
//   node game/tools/play-coverage.mjs            all locations
//   node game/tools/play-coverage.mjs hero amm   only these
// Exits 1 when a listed location misses functions (or has no play layer).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PLAY = path.join(ROOT, "game/public/js/game/play");
const world = JSON.parse(fs.readFileSync(path.join(ROOT, "lib/world.json"), "utf8"));

const artifacts = new Map();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir) === e.name.replace(/\.json$/, ".sol")) artifacts.set(e.name.replace(/\.json$/, ""), p);
  }
})(path.join(ROOT, "artifacts/contracts"));
const fnsOf = (facet) => {
  const p = artifacts.get(facet);
  if (!p) throw new Error(`no artifact for ${facet} (run npx hardhat build)`);
  return [...new Set(JSON.parse(fs.readFileSync(p, "utf8")).abi.filter((x) => x.type === "function").map((x) => x.name))];
};

// location -> { facets, files }: a module's play layer is <id>.js; the core
// facets are played across the Forge Peak buildings, the ledger's admin
// switches at the Watchtower.
// SendRH's modules are played across several Send Town places each (scratchpad
// GAME-BRIEF.md): the Lodge holds every module's moderator functions.
const PLACES = {
  ledger: ["ledger", "watchtower"],
  rhAccounts: ["idoffice", "lodge"],
  rhPoints: ["power", "ghosts"],
  rhSocial: ["wall", "plaza", "lodge"],
  rhCommunity: ["halls", "squads", "forum"],
  rhCalls: ["calls"],
  rhArcade: ["arcade"], // (Rocket Run is retired: RETIRED below)
  // Sendling Isle: the wardrobe is played at the Fitting Room and its owner's desk, the Loom; the Pocket's and the Day
  // Care's modules have their own ids
  wardrobe: ["wardrobe", "loom"],
  sendlingPocket: ["pocket"],
  dayCare: ["daycare"],
  sendlingStats: ["sendling"],
  sendlingPlay: ["sendling"],
  sendlingElements: ["sendling"],
  sendlingElementSets: ["sendling"],
  // Send Farms' optional tools module is played where its moves land
  farmTools: ["ladder", "staking", "amm"],
};
/** Functions still on the diamond that no player is offered (engine/meta.js isRetired): Rocket Run, 2026-12-13. */
const RETIRED = /^RhArcade(View)?Facet\.(?!rhSpin)/;
const groups = [{ id: "core (forge, lab, crown, watchtower)", facets: world.core.facets, files: ["forge", "lab", "crown", "watchtower"] }];
for (const m of world.modules) groups.push({ id: m.id, facets: m.facets, files: PLACES[m.id] ?? [m.id] });

// Drops line and block comments, leaving strings and template literals alone.
function stripComments(src) {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      out += c;
      for (i++; i < src.length && src[i] !== q; i++) {
        if (src[i] === "\\") out += src[i++];
        out += src[i];
      }
      out += q;
    } else if (c === "/" && src[i + 1] === "/" && !/[\w)\]]\s*$/.test(out.slice(-3))) {
      while (i < src.length && src[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2);
      if (i < 0) break;
      i++;
    } else out += c;
  }
  return out;
}

const want = process.argv.slice(2);
let bad = 0;
let all = 0;
let done = 0;
for (const g of groups) {
  if (want.length && !want.some((w) => g.id === w || g.files.includes(w))) continue;
  // comments don't count: a function named only in a comment is not a verb
  const text = g.files.map((f) => path.join(PLAY, `${f}.js`)).filter((f) => fs.existsSync(f)).map((f) => stripComments(fs.readFileSync(f, "utf8"))).join("\n");
  const missing = [];
  let n = 0;
  for (const facet of g.facets) {
    for (const fn of fnsOf(facet)) {
      if (RETIRED.test(`${facet}.${fn}`)) continue;
      n++;
      const hit = text.includes(`${facet}.${fn}`) || new RegExp(`["'\`]${facet}["'\`]\\s*,\\s*["'\`]${fn}["'\`]`).test(text);
      if (!hit) missing.push(`${facet}.${fn}`);
    }
  }
  all += n;
  done += n - missing.length;
  const ok = text && !missing.length;
  if (!ok) bad++;
  console.log(`${ok ? "✅" : text ? "⚠️ " : "⬜"} ${g.id}: ${n - missing.length}/${n}${text ? "" : " (no play layer yet)"}`);
  if (text && missing.length) console.log(`     missing: ${missing.join(", ")}`);
}
console.log(`\n${done}/${all} functions are game verbs`);
process.exit(bad ? 1 : 0);
