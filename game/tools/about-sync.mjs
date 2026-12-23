#!/usr/bin/env node
// The About page's facts, generated from the platform itself, so the page follows every change:
//
//   node game/tools/about-sync.mjs                 recompute the facts (the game server also runs this at start)
//   node game/tools/about-sync.mjs --tests a.log…  record test totals from runner output (hardhat test, node --test)
//   node game/tools/about-sync.mjs --check         fail if the published facts or test totals have drifted
//
// Reads lib/world.json (modules, facets) and the compiled ABIs (functions), locations.js (places,
// regions), about-content.js (which modules and places the hand-written Guide covers), the NPC roster,
// the season catalogs and game/public/meta/features.json. Writes:
//   game/public/meta/about-facts.json  counts, test totals, coverage, the date of the last change
//   game/public/meta/whats-new.json    a dated log of what changed, compiled by comparing the platform's
//                                      fingerprint with the last one recorded (game/.about/fingerprint.json)
// Test totals live in game/.about/tests.json (recorded with --tests from a real run, never typed in).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOG_MAX = 60; // dated entries kept in whats-new.json

const readJson = (f, fallback = null) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => {
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
};
const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Every compiled contract's ABI path by name (artifacts/contracts/**\/<Name>.json). */
function artifactIndex(root) {
  const out = new Map();
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && !out.has(e.name.slice(0, -5))) out.set(e.name.slice(0, -5), p);
    }
  };
  walk(path.join(root, "artifacts", "contracts"));
  return out;
}

/** Places and regions, read from locations.js's tables (it imports browser modules, so it's parsed, not run). */
function placesOf(root) {
  const src = readFileSync(path.join(root, "game/public/js/engine/locations.js"), "utf8");
  const regionsBlock = src.slice(src.indexOf("export const REGIONS"), src.indexOf("export const LOCATIONS"));
  const regions = [...regionsBlock.matchAll(/^\s{2}(\w+): \{ name: "([^"]+)"/gm)].map((m) => ({ id: m[1], name: m[2] }));
  const placesBlock = src.slice(src.indexOf("export const LOCATIONS"));
  const places = [...placesBlock.matchAll(/^\s{2}(\w+): \{ name: "([^"]+)", region: "(\w+)"(.*)$/gm)].map((m) => ({ id: m[1], name: m[2], region: m[3], mod: /mod: "(\w+)"/.exec(m[4])?.[1] ?? null }));
  return { regions, places };
}

/** The platform as it stands: what the About page counts and what "What's new" compares. */
export async function fingerprint(root = ROOT) {
  const world = readJson(path.join(root, "lib/world.json"));
  const abis = artifactIndex(root);
  const fnsOf = (facet) => {
    const f = abis.get(facet);
    return f ? (readJson(f)?.abi ?? []).filter((x) => x.type === "function").length : null;
  };
  const modules = world.modules.map((m) => {
    const counts = m.facets.map(fnsOf);
    return { id: m.id, title: m.title, group: m.group, facets: m.facets.length, functions: counts.every((n) => n !== null) ? counts.reduce((a, b) => a + b, 0) : null };
  });
  const coreFns = world.core.facets.map(fnsOf);
  const { regions, places } = placesOf(root);
  const npcs = readJson(path.join(root, "game/meta/npcs.json"));
  const npcList = Array.isArray(npcs) ? npcs : Array.isArray(npcs?.npcs) ? npcs.npcs : npcs && typeof npcs === "object" ? Object.entries(npcs).map(([id, n]) => ({ id, ...n })) : [];
  const seasonsDir = path.join(root, "game/public/meta/seasons");
  const seasons = existsSync(seasonsDir)
    ? readdirSync(seasonsDir)
        .filter((f) => /^\d+\.json$/.test(f))
        .map((f) => {
          const c = readJson(path.join(seasonsDir, f), {});
          const items = Array.isArray(c.items) ? c.items : Object.values(c.items ?? {});
          return { season: Number(f.slice(0, -5)), name: c.name ?? null, items: items.length };
        })
        .sort((a, b) => a.season - b.season)
    : [];
  const features = readJson(path.join(root, "game/public/meta/features.json"), { features: [] }).features ?? [];
  const content = await import(pathToFileURL(path.join(root, "game/public/js/engine/about-content.js")).href + `?t=${Date.now()}`);
  const guideModules = new Set(content.GUIDE.flatMap((s) => s.module ?? []));
  const guideGroups = new Set(content.GUIDE.map((s) => s.group).filter(Boolean));
  const guidePlaces = new Set(content.GUIDE.flatMap((s) => s.places ?? []));
  const guideIds = new Set(content.GUIDE.map((s) => s.id));
  for (const p of places) if (guidePlaces.has(p.id)) guideModules.add(p.mod ?? p.id); // a place card covers the module it plays
  const uncoveredModules = modules.filter((m) => !guideModules.has(m.id) && !guideGroups.has(m.group) && !guideIds.has(m.id)).map((m) => m.id);
  const coveredMods = new Set(modules.filter((m) => !uncoveredModules.includes(m.id)).map((m) => m.id));
  const uncoveredPlaces = places.filter((p) => !guidePlaces.has(p.id) && !coveredMods.has(p.mod ?? p.id) && !(p.region === "forge")).map((p) => p.id);
  return {
    modules,
    core: { facets: world.core.facets.length, functions: coreFns.every((n) => n !== null) ? coreFns.reduce((a, b) => a + b, 0) : null },
    regions,
    places,
    npcs: npcList.map((n) => ({ id: n.id, name: n.name })),
    seasons,
    features: features.map((f) => ({ id: f.id, name: f.name })),
    guide: { sections: content.GUIDE.length, uncoveredModules, uncoveredPlaces },
  };
}

/** What changed between two fingerprints, as plain sentences. */
export function changes(prev, next) {
  if (!prev) return [];
  const out = [];
  const byId = (xs) => new Map((xs ?? []).map((x) => [x.id, x]));
  const diff = (a, b, added, removed) => {
    const A = byId(a);
    const B = byId(b);
    for (const [id, x] of B) if (!A.has(id)) out.push(added(x));
    for (const [id, x] of A) if (!B.has(id)) out.push(removed(x));
    return { A, B };
  };
  const { A: mA, B: mB } = diff(
    prev.modules,
    next.modules,
    (m) => `New module: ${m.title} (\`${m.id}\`), ${plural(m.facets, "facet")}${m.functions === null ? "" : `, ${plural(m.functions, "function")}`}`,
    (m) => `Module removed: ${m.title} (\`${m.id}\`)`,
  );
  for (const [id, m] of mB) {
    const o = mA.get(id);
    if (o && o.functions !== null && m.functions !== null && o.functions !== m.functions) out.push(`${m.title}: ${o.functions} → ${plural(m.functions, "function")}`);
  }
  diff(prev.places, next.places, (p) => `New place: ${p.name}${next.regions.find((r) => r.id === p.region) ? ` in ${next.regions.find((r) => r.id === p.region).name}` : ""}`, (p) => `Place removed: ${p.name}`);
  diff(prev.regions, next.regions, (r) => `New region: ${r.name}`, (r) => `Region removed: ${r.name}`);
  // a cast arriving together is one line, not eighteen
  const newNpcs = (next.npcs ?? []).filter((n) => !byId(prev.npcs).has(n.id));
  if (newNpcs.length > 3) {
    out.push(`${newNpcs.length} new characters to talk to: ${newNpcs.map((n) => n.name).join(", ")}`);
    diff(prev.npcs, (next.npcs ?? []).filter((n) => !newNpcs.includes(n)), () => null, (n) => `Character left: ${n.name}`);
  } else diff(prev.npcs, next.npcs, (n) => `New character: ${n.name}`, (n) => `Character left: ${n.name}`);
  diff(
    (prev.seasons ?? []).map((s) => ({ id: s.season, ...s })),
    (next.seasons ?? []).map((s) => ({ id: s.season, ...s })),
    (s) => `Season ${s.season}${s.name ? `, "${s.name}"` : ""}: ${plural(s.items, "item")} to win`,
    (s) => `Season ${s.season} catalog removed`,
  );
  diff(prev.features, next.features, (f) => `New: ${f.name}`, (f) => `Retired: ${f.name}`);
  for (let i = out.length - 1; i >= 0; i--) if (out[i] === null) out.splice(i, 1);
  const total = (fp) => (fp.modules ?? []).reduce((n, m) => n + (m.functions ?? 0), fp.core?.functions ?? 0);
  if (out.length && total(prev) !== total(next)) out.push(`Contract functions in all: ${total(prev).toLocaleString("en-US")} → ${total(next).toLocaleString("en-US")}`);
  return out;
}

/**
 * One day's log, tidied: a count that changed several times that day ("X: 27 → 32 functions", then "X: 32 → 33")
 * becomes one line from the first value to the last, a change that came back to where it started disappears,
 * and repeats go.
 */
export function collapse(items) {
  const counts = new Map(); // subject -> { from, to, unit, at }
  const out = [];
  for (const it of items) {
    const m = /^(.+): ([\d,]+) → ([\d,]+)( .+)?$/.exec(it);
    if (!m) {
      if (!out.includes(it)) out.push(it);
      continue;
    }
    const [, subject, from, to, unit = ""] = m;
    const c = counts.get(subject);
    if (c) c.to = to;
    else {
      counts.set(subject, { from, to, unit, at: out.length });
      out.push(null); // its place in the list
    }
  }
  for (const [subject, c] of counts) out[c.at] = c.from === c.to ? null : `${subject}: ${c.from} → ${c.to}${c.unit}`;
  // the grand total reads best last
  const all = out.filter(Boolean);
  const total = all.findIndex((x) => x.startsWith("Contract functions in all:"));
  if (total >= 0) all.push(...all.splice(total, 1));
  return all;
}

/** Newest source change under the paths that the test totals vouch for (contracts, tests, game server). */
function newestSource(root) {
  let newest = 0;
  const walk = (d) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(sol|ts|mjs)$/.test(e.name)) newest = Math.max(newest, statSync(p).mtimeMs);
    }
  };
  for (const d of ["contracts", "test", "lib", "game/sendrh", "game/meta"]) walk(path.join(root, d));
  return newest;
}

/** Recomputes the facts and the change log; returns the facts. */
export async function syncAbout({ root = ROOT, write = true, now = Date.now() } = {}) {
  const fp = await fingerprint(root);
  const fpFile = path.join(root, "game/.about/fingerprint.json");
  const logFile = path.join(root, "game/public/meta/whats-new.json");
  const prev = readJson(fpFile);
  const log = readJson(logFile, { entries: [] });
  const items = changes(prev, fp);
  if (!prev) {
    const fns = fp.modules.reduce((n, m) => n + (m.functions ?? 0), fp.core.functions ?? 0);
    log.entries.unshift({ date: today(now), baseline: true, items: [`The platform as first recorded: ${plural(fp.modules.length, "module")}, ${plural(fns, "contract function")}, ${plural(fp.places.length, "place")} in ${plural(fp.regions.length, "region")}`] });
  } else if (items.length) {
    const top = log.entries[0];
    if (top && top.date === today(now) && !top.baseline) top.items = collapse([...top.items, ...items]);
    else log.entries.unshift({ date: today(now), items });
  }
  if (log.entries[0] && !log.entries[0].baseline) log.entries[0].items = collapse(log.entries[0].items);
  log.entries = log.entries.slice(0, LOG_MAX);
  const tests = readJson(path.join(root, "game/.about/tests.json"));
  const fns = fp.modules.reduce((n, m) => n + (m.functions ?? 0), fp.core.functions ?? 0);
  const facts = {
    updated: log.entries[0]?.date ?? today(now),
    counts: {
      modules: fp.modules.length,
      groups: new Set(fp.modules.map((m) => m.group)).size,
      facets: fp.modules.reduce((n, m) => n + m.facets, fp.core.facets),
      functions: fns,
      places: fp.places.length,
      regions: fp.regions.length,
      npcs: fp.npcs.length,
      seasonItems: fp.seasons.reduce((n, s) => n + s.items, 0),
    },
    tests: tests ? { ...tests, stale: newestSource(root) > Date.parse(tests.recordedAt) } : null,
    guide: fp.guide,
  };
  if (write) {
    writeJson(fpFile, fp);
    writeJson(logFile, log);
    writeJson(path.join(root, "game/public/meta/about-facts.json"), facts);
  }
  return { facts, log, fingerprint: fp, changed: items };
}

/** Test totals from runner output: hardhat's "N passing (S solidity, M mocha)" and node --test's "ℹ pass N". */
export function parseTestOutput(text) {
  const r = {};
  const hh = [...text.matchAll(/^\s*(\d+) passing \((\d+) solidity, (\d+) mocha\)/gm)].at(-1);
  if (hh) Object.assign(r, { solidity: Number(hh[2]), mocha: Number(hh[3]) });
  const hhFail = [...text.matchAll(/^\s*(\d+) failing/gm)].at(-1);
  if (hhFail) r.failing = Number(hhFail[1]);
  const pass = [...text.matchAll(/^ℹ pass (\d+)/gm)].at(-1);
  const fail = [...text.matchAll(/^ℹ fail (\d+)/gm)].at(-1);
  if (pass) r.node = Number(pass[1]);
  if (fail && Number(fail[1])) r.failing = (r.failing ?? 0) + Number(fail[1]);
  r.production = /--build-profile production|build profile: production/i.test(text);
  return r;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--tests") {
    const files = args.slice(1);
    if (!files.length) throw new Error("usage: about-sync.mjs --tests <runner output>…");
    const rec = { solidity: 0, mocha: 0, server: 0, profiles: 1 };
    let sawHardhat = 0;
    for (const f of files) {
      const r = parseTestOutput(readFileSync(f, "utf8"));
      if (r.failing) throw new Error(`${f}: ${r.failing} failing: only a green run is recorded`);
      if (r.solidity !== undefined) {
        sawHardhat++;
        rec.solidity = Math.max(rec.solidity, r.solidity);
        rec.mocha = Math.max(rec.mocha, r.mocha);
      }
      if (r.node !== undefined) rec.server += r.node;
    }
    rec.profiles = Math.max(1, sawHardhat);
    rec.total = rec.solidity + rec.mocha;
    rec.recordedAt = new Date().toISOString();
    rec.date = today();
    writeJson(path.join(ROOT, "game/.about/tests.json"), rec);
    const { facts } = await syncAbout();
    console.log(`recorded ${rec.total} contract tests (${rec.solidity} solidity, ${rec.mocha} mocha) on ${rec.profiles} build profile(s), ${rec.server} server tests; facts updated ${facts.updated}`);
    return;
  }
  if (args[0] === "--check") {
    const published = readJson(path.join(ROOT, "game/public/meta/about-facts.json"));
    const { facts } = await syncAbout({ write: false });
    const problems = [];
    if (!published) problems.push("game/public/meta/about-facts.json is missing: start the game server or run about-sync.mjs");
    else if (JSON.stringify(published.counts) !== JSON.stringify(facts.counts)) problems.push(`published counts are stale: ${JSON.stringify(published.counts)} vs ${JSON.stringify(facts.counts)}`);
    if (!facts.tests) problems.push("no test totals recorded: run the suites and `about-sync.mjs --tests <outputs>`");
    else if (facts.tests.stale) problems.push(`test totals were recorded ${facts.tests.date}, before the latest source change: re-run the suites and record them`);
    const warn = [];
    if (facts.guide.uncoveredModules.length) warn.push(`modules with no hand-written Guide section (shown from their summaries): ${facts.guide.uncoveredModules.join(", ")}`);
    if (facts.guide.uncoveredPlaces.length) warn.push(`places with no hand-written Guide card: ${facts.guide.uncoveredPlaces.join(", ")}`);
    for (const w of warn) console.log(`note: ${w}`);
    if (problems.length) {
      for (const p of problems) console.error(`✗ ${p}`);
      process.exit(1);
    }
    console.log(`✓ About facts current: ${JSON.stringify(facts.counts)}`);
    return;
  }
  const { facts, changed } = await syncAbout();
  console.log(`About facts updated (${facts.updated}): ${JSON.stringify(facts.counts)}${changed.length ? `\nnew in the log:\n  ${changed.join("\n  ")}` : ""}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => (console.error(e.message ?? e), process.exit(1)));
