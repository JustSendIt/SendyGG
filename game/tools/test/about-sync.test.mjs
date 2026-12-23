// The About page's generated facts: the change log's sentences and the test-total parser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, collapse, fingerprint, parseTestOutput } from "../about-sync.mjs";

const base = {
  modules: [{ id: "amm", title: "Riverside Market", group: "Send Farms", facets: 2, functions: 20 }],
  core: { facets: 3, functions: 10 },
  regions: [{ id: "valley", name: "Send Valley" }],
  places: [{ id: "amm", name: "Riverside Market", region: "valley" }],
  npcs: [],
  seasons: [],
  features: [{ id: "diamond", name: "The diamond" }],
};

test("no previous fingerprint: nothing is 'new'", () => {
  assert.deepEqual(changes(null, base), []);
});

test("an unchanged platform logs nothing", () => {
  assert.deepEqual(changes(base, structuredClone(base)), []);
});

test("a new module, place, season and feature each get a line, plus the new function total", () => {
  const next = structuredClone(base);
  next.modules.push({ id: "season", title: "Season Hall", group: "Seasons", facets: 3, functions: 24 });
  next.places.push({ id: "season", name: "Season Hall", region: "valley" });
  next.seasons.push({ season: 1, name: "Neon Dawn", items: 56 });
  next.features.push({ id: "universe", name: "Sendy's Universe" });
  const out = changes(base, next);
  assert.ok(out.includes("New module: Season Hall (`season`), 3 facets, 24 functions"), out.join("\n"));
  assert.ok(out.includes("New place: Season Hall in Send Valley"));
  assert.ok(out.includes('Season 1, "Neon Dawn": 56 items to win'));
  assert.ok(out.includes("New: Sendy's Universe"));
  assert.ok(out.includes("Contract functions in all: 30 → 54"));
});

test("a module that gains functions says so; a removed place says so", () => {
  const next = structuredClone(base);
  next.modules[0].functions = 22;
  next.places = [];
  const out = changes(base, next);
  assert.ok(out.includes("Riverside Market: 20 → 22 functions"));
  assert.ok(out.includes("Place removed: Riverside Market"));
});

test("a cast arriving together is one line", () => {
  const next = structuredClone(base);
  next.npcs = ["a", "b", "c", "d", "e"].map((id) => ({ id, name: id.toUpperCase() }));
  assert.deepEqual(changes(base, next), ["5 new characters to talk to: A, B, C, D, E"]);
});

test("test totals come from real runner output, and a failing run is visible", () => {
  assert.deepEqual(parseTestOutput("…\n  1825 passing (1748 solidity, 77 mocha)\n"), { solidity: 1748, mocha: 77, production: false });
  assert.equal(parseTestOutput("  1800 passing (1700 solidity, 100 mocha)\n  3 failing\n").failing, 3);
  const node = parseTestOutput("ℹ tests 60\nℹ pass 60\nℹ fail 0\n");
  assert.equal(node.node, 60);
  assert.equal(node.failing, undefined);
  assert.equal(parseTestOutput("ℹ pass 58\nℹ fail 2\n").failing, 2);
});

test("the real platform's fingerprint reads every module, place and region", async () => {
  const fp = await fingerprint();
  assert.ok(fp.modules.length >= 54);
  assert.ok(fp.modules.every((m) => m.functions === null || m.functions > 0));
  assert.ok(fp.places.length >= 70);
  assert.ok(fp.regions.length >= 5);
  assert.ok(fp.places.every((p) => fp.regions.some((r) => r.id === p.region)), "every place is in a known region");
});

test("a day's repeated count changes collapse to first → last, and round trips vanish", () => {
  assert.deepEqual(
    collapse(["a", "Contract functions in all: 1,161 → 1,188", "X: 27 → 32 functions", "b", "X: 32 → 33 functions", "Contract functions in all: 1,188 → 1,218", "Y: 5 → 6 functions", "Y: 6 → 5 functions", "a"]),
    ["a", "X: 27 → 33 functions", "b", "Contract functions in all: 1,161 → 1,218"],
  );
});
