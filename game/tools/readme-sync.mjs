// The README's living parts, made from the same sources the game's About page reads, so the README can't drift:
// the white paper (game/public/js/engine/about-content.js PAPER, with the module tables from lib/world.json and the
// compiled ABIs), the features (game/public/meta/features.json), the latest updates (whats-new.json, written by
// about-sync.mjs) and the facts (about-facts.json). Owner, 2026-11-03: "Build out a full Read.me with all the
// whitepaper details of Sendy.GG and constantly keep this read.me updated with new updates that are made".
//
//   node game/tools/readme-sync.mjs           rewrites the marked blocks of README.md
//   node game/tools/readme-sync.mjs --check   exits 1 (naming the stale blocks) when README.md is behind
//
// A block sits between `<!-- sendy:NAME:start -->` and `<!-- sendy:NAME:end -->`; everything outside the markers
// is hand-written and never touched. Run `node game/tools/about-sync.mjs` first so the facts and updates are current.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const README = path.join(ROOT, "README.md");
const META = path.join(ROOT, "game/public/meta");
const readJson = (p, d = null) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return d;
  }
};

// --- the function count of each facet, from the compiled ABIs (as the About page counts them) ------------------
const abiFns = new Map();
(function walk(dir) {
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir) === e.name.replace(/\.json$/, ".sol")) {
      const a = readJson(p);
      if (a?.abi) abiFns.set(e.name.replace(/\.json$/, ""), a.abi.filter((x) => x.type === "function").map((x) => x.name));
    }
  }
})(path.join(ROOT, "artifacts/contracts"));
const fnsOf = (facets) => {
  const names = new Set();
  for (const f of facets) for (const n of abiFns.get(f) ?? []) names.add(n);
  return names.size;
};

const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (head, rows) => [`| ${head.map(cell).join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const num = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : String(n));

function moduleTable(world, group) {
  const all = world?.modules ?? [];
  if (group === "all") {
    const groups = [...new Set(all.map((m) => m.group))];
    const rows = groups.map((g) => {
      const ms = all.filter((m) => m.group === g);
      return [g, ms.length, ms.reduce((n, m) => n + m.facets.length, 0), ms.reduce((n, m) => n + fnsOf(m.facets), 0)];
    });
    rows.unshift(["Core (cut, loupe, ownership)", "–", world?.core?.facets.length ?? 3, fnsOf(world?.core?.facets ?? [])]);
    const tot = rows.reduce((t, r) => [t[0] + (Number(r[1]) || 0), t[1] + r[2], t[2] + r[3]], [0, 0, 0]);
    return "*Table 1. The system at a glance*\n\n" + table(["Group", "Modules", "Facets", "Functions"], [...rows.map((r) => r.map(num)), ["**Total**", ...tot.map(num)]]);
  }
  const ms = all.filter((m) => m.group === group);
  if (!ms.length) return "_No modules registered in this group yet._";
  return table(["Module", "What it does", "Facets", "Functions"], ms.map((m) => [`**${m.title}** (\`${m.id}\`)`, m.summary, m.facets.length, fnsOf(m.facets)]));
}

function statsTable(facts) {
  const s = facts?.tests;
  if (!s) return "_No test run has been recorded yet._";
  return table(["Suite", "Tests"], [
    ["Solidity (Hardhat, forge-std)", num(s.solidity)],
    ["TypeScript (mocha)", num(s.mocha)],
    ["Game server (node --test)", num(s.server)],
    [`**Contracts, each build profile (${s.profiles})**`, `**${num(s.total)}**`],
  ]) + `\n\n_Recorded from a real run on ${s.date}._`;
}

/** The white paper, as Markdown. */
async function whitepaper(world, facts) {
  const { PAPER } = await import(pathToFileURL(path.join(ROOT, "game/public/js/engine/about-content.js")).href);
  const out = [`### ${PAPER.title}: ${PAPER.subtitle}`, "", `_${PAPER.version}_`, "", `**Abstract.** ${PAPER.abstract}`, ""];
  PAPER.sections.forEach((s, i) => {
    out.push(`#### ${i + 1}. ${s.title}`, "");
    for (const b of s.blocks) {
      if (b.p) out.push(b.p, "");
      else if (b.h) out.push(`##### ${b.h}`, "");
      else if (b.list) out.push(...b.list.map((x) => `- ${x}`), "");
      else if (b.note) out.push(`> ${b.note}`, "");
      else if (b.stats) out.push(statsTable(facts), "");
      else if (typeof b.table === "string" && b.table.startsWith("modules:")) out.push(moduleTable(world, b.table.slice(8)), "");
      else if (b.table?.head) out.push(table(b.table.head, b.table.rows), "");
    }
  });
  return out.join("\n").trim();
}

function features() {
  const f = readJson(path.join(META, "features.json"), { features: [] });
  return f.features.map((x) => `- ${x.name}`).join("\n");
}

function updates() {
  const w = readJson(path.join(META, "whats-new.json"), { entries: [] });
  const out = [];
  for (const e of (w.entries ?? []).slice(0, 12)) {
    out.push(`**${e.date}**`, "", ...e.items.map((x) => `- ${x}`), "");
  }
  return out.join("\n").trim() || "_Nothing recorded yet._";
}

function factsBlock(facts) {
  const c = facts?.counts ?? {};
  const t = facts?.tests;
  return table(["", ""], [
    ["Modules in the diamond", `${num(c.modules)} in ${num(c.groups)} groups`],
    ["Facets / functions", `${num(c.facets)} / ${num(c.functions)}`],
    ["Places in the world", `${num(c.places)} across ${num(c.regions)} regions`],
    ["Talking characters (NPCs)", num(c.npcs)],
    ["Season items", num(c.seasonItems)],
    ["Tests (last recorded run)", t ? `${num(t.total)} contract tests on each of ${t.profiles} build profiles, ${num(t.server)} server tests (${t.date})` : "not recorded"],
  ]) + `\n\n_Facts as of ${facts?.updated ?? "unknown"}, from \`game/public/meta/about-facts.json\` (\`node game/tools/about-sync.mjs\`)._`;
}

async function blocks() {
  const world = readJson(path.join(ROOT, "lib/world.json"));
  const facts = readJson(path.join(META, "about-facts.json"));
  return { facts: factsBlock(facts), features: features(), updates: updates(), whitepaper: await whitepaper(world, facts) };
}

export async function syncReadme({ check = false } = {}) {
  const src = fs.readFileSync(README, "utf8");
  const made = await blocks();
  let out = src;
  const stale = [];
  for (const [name, body] of Object.entries(made)) {
    const re = new RegExp(`(<!-- sendy:${name}:start -->)[\\s\\S]*?(<!-- sendy:${name}:end -->)`);
    if (!re.test(out)) throw new Error(`README.md has no sendy:${name} block`);
    const next = out.replace(re, (_, a, b) => `${a}\n${body}\n${b}`);
    if (next !== out) stale.push(name);
    out = next;
  }
  if (!check && out !== src) fs.writeFileSync(README, out);
  return { stale, changed: out !== src };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const check = process.argv.includes("--check");
  const r = await syncReadme({ check });
  if (check) {
    if (r.stale.length) {
      console.log(`✗ README.md is behind: ${r.stale.join(", ")} (run node game/tools/readme-sync.mjs)`);
      process.exit(1);
    }
    console.log("✓ README.md is current");
  } else console.log(r.changed ? `README.md updated: ${r.stale.join(", ")}` : "README.md already current");
}
