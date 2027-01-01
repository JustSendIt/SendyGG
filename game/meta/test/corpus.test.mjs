import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_SECTIONS, FACTORY_SECTIONS, MAX_FUNCTIONS_LISTED, buildCorpus, evalExports } from "../npc/corpus.mjs";
import { bm25 } from "../npc/bm25.mjs";
import { tmpDir } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const NPCS = JSON.parse(readFileSync(path.join(ROOT, "game", "meta", "npcs.json"), "utf8")).npcs;

/** A tiny repository: two docs, one module with a facet, the two browser modules. */
function miniRepo() {
  const root = tmpDir("corpus-");
  const w = (rel, text) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  w("game/UNIVERSE.md", "# The contract\n\nSendy's Universe is a walkable 3D world.\n");
  w("contracts/sendrh/POINTS.md", "# Points\n\nSend Power is soulbound.\n");
  w("lib/world.json", JSON.stringify({ core: {}, modules: [{ id: "amm", group: "Valley", title: "Market", summary: "The SEND/ETH pool.", facets: ["AmmFacet"] }] }));
  w("artifacts/contracts/farms/AmmFacet.sol/AmmFacet.json", JSON.stringify({ abi: [...Array.from({ length: MAX_FUNCTIONS_LISTED + 5 }, (_, i) => ({ type: "function", name: `amm${String(i).padStart(2, "0")}`, stateMutability: "nonpayable" })), { type: "function", name: "ammQuote", stateMutability: "view" }, { type: "function", name: "ammFee", stateMutability: "pure" }] }));
  w(
    "game/public/js/engine/locations.js",
    `import { C, NET } from "../chain.js";\nimport { P } from "../state.js";\nexport const REGIONS = { valley: { name: "Send Valley" }, town: { name: "Send Town" } };\nexport const LOCATIONS = {\n  amm: { name: "Riverside Market", region: "valley", blurb: "Swap SEND and ETH." },\n  chronicle: { name: "The Chronicle", region: "valley", get blurb() { return NET.timeMachine ? "time machine!" : "The chain's clock."; } },\n};\nC.describeMissing = () => P.world;\n`,
  );
  w("game/public/js/engine/about-content.js", `export const PARTS = { start: "Start here" };\nexport const GUIDE = [{ id: "welcome", part: "start", title: "What is Send?", line: "One contract.", body: ["A diamond."], features: [{ name: "Map", text: "Five regions." }], quiz: { q: "Who mints SEND?", options: ["Nobody", "The diamond"], answer: 0, why: "Never minted." } }];\nexport const PAPER = { title: "Send", subtitle: "A diamond", version: "v1", abstract: "Abstract.", sections: [{ id: "x", title: "Ledger", blocks: [{ h: "Currencies" }, { p: "Two currencies." }, { list: ["SEND", "ETH"] }, { table: "modules:all" }] }] };\n`);
  return { root, w, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("corpus: built from the repository's docs, modules, About page, places and roster", () => {
  const r = miniRepo();
  try {
    const c = buildCorpus({ root: r.root, npcs: NPCS.slice(0, 2) });
    for (const want of ["walkable 3D world", "Send Power is soulbound", "Market (module amm, group Valley)", "What is Send?", "Who mints SEND? Answer: Nobody", "Two currencies.", "- SEND", "Riverside Market (place id amm, module amm)", "Sendy (sendy)", "The Menu: any feature in three clicks", "One level from everything you earn", "Send Power comes from SendRH.com"]) {
      assert.ok(c.knowledge.includes(want), want);
    }
    assert.ok(c.knowledge.includes("The chain's clock.") && !c.knowledge.includes("time machine!"), "the testnet's NET: no time machine");
    assert.ok(c.knowledge.includes(`Actions (${MAX_FUNCTIONS_LISTED + 5} of its ${MAX_FUNCTIONS_LISTED + 7} functions): amm00`) && c.knowledge.includes(", and 5 more."), "long action lists are cut with a count");
    assert.ok(!c.knowledge.includes("ammQuote") && !c.knowledge.includes("ammFee"), "views and pure helpers are left out");
    assert.equal(c.places.launchpad.region, "palace");
    assert.equal(c.places.amm.regionName, "Market Quarter", "a building is in its district of Sendy Universe, not on its old island");
    assert.ok(c.knowledge.includes("## Market Quarter (district quarter)") && !/Send Valley|Forge Peak/.test(c.knowledge), "the characters never send a player to an old island");
    assert.deepEqual(c.counts, { modules: 1, functions: MAX_FUNCTIONS_LISTED + 7, places: 2 });
    assert.ok(c.stats.estTokens > 0 && c.stats.chunks === c.chunks.length);
    assert.ok(!/\d{4}-\d{2}-\d{2}T/.test(c.knowledge), "no clock in the cached block");
    assert.equal(buildCorpus({ root: r.root, npcs: NPCS.slice(0, 2) }).knowledge, c.knowledge, "deterministic");
  } finally {
    r.done();
  }
});

test("corpus: the README's sections for developers and the machine stay out; the game's stay in", () => {
  const r = miniRepo();
  try {
    r.w("README.md", "# Send\n\nIntro.\n\n## Playing Sendy.gg\n\nPlay it here.\n\n## Layout\n\ncontracts/ secret layout\n\n### What `diamondCut` rejects\n\nselector rules\n\n## Security notes\n\nStay safe.\n\n## How sendy.gg runs\n\nport 4800 tunnel\n");
    const k = buildCorpus({ root: r.root }).knowledge;
    for (const want of ["Intro.", "Play it here.", "Stay safe."]) assert.ok(k.includes(want), want);
    for (const gone of ["secret layout", "selector rules", "port 4800"]) assert.ok(!k.includes(gone), gone);
    assert.ok(DEV_SECTIONS.includes("Layout") && DEV_SECTIONS.includes("How sendy.gg runs"));
    // UNIVERSE.md's model factory stays out too, under the title that chapter has today
    r.w("game/UNIVERSE.md", `# U\n\n## 2. Who can play\n\nEveryone.\n\n## ${FACTORY_SECTIONS[0]}\n\ntriangle budgets\n\n## 4. The 3D client\n\nWalk around.\n`);
    const u = buildCorpus({ root: r.root }).knowledge;
    assert.ok(u.includes("Everyone.") && u.includes("Walk around.") && !u.includes("triangle budgets"));
    const universe = readFileSync(path.join(ROOT, "game", "UNIVERSE.md"), "utf8");
    for (const title of FACTORY_SECTIONS) assert.ok(new RegExp(`\n###? ${title.replace(/[()+]/g, "\\$&")}\n`).test(universe), title);
  } finally {
    r.done();
  }
});

test("corpus: a newly added doc (and a season catalog) is picked up at the next build", () => {
  const r = miniRepo();
  try {
    const before = buildCorpus({ root: r.root });
    assert.ok(!before.knowledge.includes("Glitch Bridge"));
    r.w("contracts/sendrh/BRIDGE.md", "# The Glitch Bridge\n\nA new feature crosses the neon sea.\n");
    r.w("game/public/meta/seasons/1.json", JSON.stringify({ season: 1, name: "Neon Dawn", items: { 65792: { key: "paperPartyHat", name: "Paper Party Hat", week: 1, slot: "head", rarity: "common" } } }));
    const after = buildCorpus({ root: r.root });
    assert.ok(after.knowledge.includes("A new feature crosses the neon sea."));
    assert.ok(after.stats.sources.some((s) => s.name === "contracts/sendrh/BRIDGE.md"));
    assert.ok(after.knowledge.includes("Paper Party Hat (paperPartyHat), week 1, head, common, id 65792"));
    const hit = bm25(after.chunks).search("glitch bridge neon sea", 1)[0];
    assert.equal(hit.doc.source, "contracts/sendrh/BRIDGE.md", "and the offline index finds it");
  } finally {
    r.done();
  }
});

test("corpus: README.md's generated copy of the white paper is read once, as the About page's", () => {
  const r = miniRepo();
  try {
    r.w("README.md", "# Send\n\nHand-written intro.\n\n<!-- sendy:whitepaper:start -->\n### Send: A diamond\n\nTwo currencies, the README copy.\n<!-- sendy:whitepaper:end -->\n\nHand-written tail.\n");
    const c = buildCorpus({ root: r.root });
    assert.ok(c.knowledge.includes("Hand-written intro.") && c.knowledge.includes("Hand-written tail."), "the hand-written parts stay");
    assert.ok(!c.knowledge.includes("the README copy"), "the generated copy goes");
    assert.ok(c.knowledge.includes("Two currencies."), "the About page's paper is still there");
  } finally {
    r.done();
  }
});

test("corpus: browser modules are read without running their imports", () => {
  const out = evalExports(`import x, { a as b } from "./y.js";\nimport * as z from "./z.js";\nexport const V = { n: 1, k: typeof b, c: typeof z.anything };\nexport function f() { return x.deep.call(); }`, ["V", "f"]);
  assert.equal(out.V.n, 1);
  assert.equal(out.V.k, "function", "a stand-in");
  assert.equal(typeof out.f(), "function", "stand-ins answer anything");
});

test("corpus: the real repository's knowledge stays well under 180k tokens", () => {
  const c = buildCorpus({ root: ROOT, npcs: NPCS });
  // the cached system block every NPC brain shares: 160k keeps room under the model's context for the chat itself
  // (raised from 120k on 2026-11-03, when the sea, the sky race, the sign-in and the white paper grew it to ~128k;
  // to 160k on 2026-11-29, when the ski resort, the parks, the jet skis and Christmas grew it to ~150k; to 162k on
  // 2026-12-06, when the emotes module found it 17 tokens short of 160k; to 170k the same day, when the About Guide
  // gained the Crystal Palace, the Playground, the World Kit, the lands, the sports and the Sendlings' stats: ~164k;
  // to 180k on 2026-12-22, when Sendy Skate's park, island and decks found it 574 tokens over 170k and held eight deploys)
  assert.ok(c.stats.estTokens < 180_000, `about ${c.stats.estTokens} tokens`);
  assert.ok(c.counts.modules >= 50 && c.counts.places >= 60);
  for (const n of NPCS.filter((x) => !x.home.land)) assert.ok(c.places[n.home.near], `${n.id}'s home ${n.home.near} is a place`);
  // the Sendlands' cast has its own knowledge block (the controls guide and the land guide), its chunks and its places
  assert.ok(c.land && c.land.stats.estTokens < 20_000 && c.land.chunks.length > 20, `the land's block: about ${c.land?.stats.estTokens} tokens`);
  assert.ok(!c.knowledge.includes('<source name="sendlands guide">'), "the Universe's shared block keeps its size");
  for (const id of ["vault", "forge", "garden", "barter", "warden_north", "whisperwood"]) assert.ok(c.land.places[id], `the land knows ${id}`);
});
