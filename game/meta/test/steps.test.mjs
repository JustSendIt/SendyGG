// Part (d) of the overall level: the steps only the page sees, paid by the server's own table (meta/steps.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { ACCOUNT_STEPS, CAMPAIGN_XP, CHAPTER_XP, CODEX_FN_XP, CODEX_NAMED, CODEX_OTHER, FOTD_XP, QUESTS_XP, QUEST_XP, STEP_XP, TOUR_STOP_XP, TOUR_XP, codexFns, saveSteps, stepValue } from "../steps.mjs";
import { createUniverseXp, savedSteps } from "../xp.mjs";
import { metaRoute } from "../routes.mjs";
import { openStore } from "../store.mjs";
import { keyDirOf, openKeyring } from "../../sendrh/keyring.mjs";
import { sealText } from "../../sendrh/atrest.mjs";
import { FINALE, STOPS, STOP_XP } from "../../public/js/meta/tour-stops.js";
import { clockAt, fakeFacts, fakeSessions, reqAs, tmpDir } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.join(HERE, "..", "..");
const ROOT = path.join(GAME, "..");
const DAY = 86_400_000;

// --- the page's own data, read without a page: only its literals run --------------------------------------------------
const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : stub), apply: () => stub });
const sandbox = () => vm.createContext(new Proxy({ Object, Array, String, Number, Boolean, Math, JSON, Map, Set }, { has: () => true, get: (t, k) => (k in t ? t[k] : k === "undefined" ? undefined : stub) }));
function bracketAt(src, start) {
  assert.ok(start >= 0, "found in the page's source");
  let i = src.indexOf("[", start), depth = 0, q = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (q) {
      if (c === "\\") j++;
      else if (c === q) q = null;
      continue;
    }
    if (c === "/" && src[j + 1] === "/") j = src.indexOf("\n", j);
    else if (c === "/" && src[j + 1] === "*") j = src.indexOf("*/", j) + 1;
    else if (c === '"' || c === "'" || c === "`") q = c;
    else if (c === "[" || c === "{" || c === "(") depth++;
    else if ((c === "]" || c === "}" || c === ")") && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error("unbalanced");
}
const page = (f) => readFileSync(path.join(GAME, "public", "js", f), "utf8");
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));
function pageChapters() {
  const src = page("engine/story.js");
  return [...vm.runInContext("(" + bracketAt(src, src.indexOf("export const CHAPTERS")) + ")", sandbox())].map((c, i) => [c.id, 150 + 50 * (i + 1)]);
}
function pageCampaign() {
  const src = page("campaign.js"), ctx = sandbox();
  vm.runInContext(`var OWNER_STEPS = new Set(${bracketAt(src, src.indexOf("export const OWNER_STEPS"))});`, ctx);
  for (const name of ["KINGDOM", "FARMS", "FRONTIER", "TOWN"]) vm.runInContext(`var ${name} = ${bracketAt(src, src.indexOf(`const ${name} = [`))};`, ctx);
  const steps = vm.runInContext("(" + bracketAt(src, src.indexOf("const steps = [", src.indexOf("export function campaign()"))) + ")", ctx);
  return [...steps].filter((s) => s.ownerOnly !== true).map((s) => [s.id, s.xp ?? 50]);
}
function pageQuests() {
  const src = page("state.js");
  return [...vm.runInContext("(" + bracketAt(src, src.indexOf("export const QUEST_POOL")) + ")", sandbox())].map((q) => [q.id, q.xp]);
}

test("steps: the server's table is the page's: every chapter, campaign step (but the owner's), quest, tour stop and Codex amount", () => {
  assert.deepEqual(Object.entries(CHAPTER_XP), pageChapters(), "chapters: 150 + 50 × its number");
  const camp = pageCampaign();
  assert.equal(new Set(camp.map(([id]) => id)).size, camp.length, "no campaign id twice");
  assert.deepEqual(Object.entries(CAMPAIGN_XP), camp, "campaign steps and their xp");
  assert.deepEqual(Object.entries(QUEST_XP), pageQuests(), "the quest pool");
  assert.equal(TOUR_STOP_XP, STOP_XP);
  assert.equal(TOUR_XP, FINALE.xp);
  // the fixed amounts, as the page pays them
  assert.match(page("game/play/codex.js"), new RegExp(`const FOTD_XP = ${FOTD_XP};`));
  assert.match(page("state.js"), new RegExp(`gainXP\\(${QUESTS_XP}, near\\);\\n\\s+stepDone\\("quests"\\);`));
  // every named mastery the page pays for (master("name", near, xp), 30 when no xp is given), and no other
  const paid = {};
  for (const f of walk(path.join(GAME, "public", "js"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/\bmaster\(\s*["']([\w:.-]+)["']\s*(?:,\s*([^,()]+(?:\([^()]*\))?)\s*(?:,\s*(\d+)\s*)?)?\)/g)) {
      const xp = m[3] === undefined ? 30 : Number(m[3]);
      if (xp > 0) paid[m[1]] = Math.max(paid[m[1]] ?? 0, xp);
    }
  }
  assert.deepEqual(Object.fromEntries(Object.entries(paid).sort()), Object.fromEntries(Object.entries(CODEX_NAMED).sort()), "the Codex's paid named masteries");
  assert.equal((page("game.js").match(new RegExp(`master\\(fnId\\([^)]*\\), null, ${CODEX_FN_XP}\\)`, "g")) ?? []).length, 3, "the three places a contract function is mastered");
  // every page grant tells the server (and the tour's quiet pass doesn't)
  assert.match(page("engine/story.js"), /P\.shards \+= c\.reward\.shards;\n\s+save\(\);\n\s+stepDone\("chapter", c\.id\);[^]*?gainXP\(150 \+ 50 \* c\.n\);/, "told before the reveal waits on the player");
  assert.match(page("campaign.js"), /stepDone\("campaign", s\.id\);/);
  assert.match(page("meta/tour.js"), /if \(!quiet\) gainXP\(STOP_XP\), stepDone\("tourStop", s\.place\);/);
  assert.match(page("meta/tour.js"), /if \(!quiet\) stepDone\("tour"\);/);
  assert.match(page("game/play/codex.js"), /gainXP\(FOTD_XP, b\);\n\s+stepDone\("fotd"\);/);
  assert.match(page("state.js"), /gainXP\(tpl\.xp, near\);\n\s+stepDone\("quest", tpl\.id\);/);
  assert.match(page("state.js"), /if \(xp > 0\) stepDone\("codex", featureId\);/);
  // the campaign's Send ID steps are the ones the switch gives every Send ID
  for (const id of ACCOUNT_STEPS) assert.ok(Object.hasOwn(CAMPAIGN_XP, id), id);
  // every page file that tells a step imports stepDone (a module that calls a name it never imported throws)
  for (const f of walk(path.join(GAME, "public", "js"))) {
    const src = readFileSync(f, "utf8");
    if (!/\bstepDone\(/.test(src) || f.endsWith(`${path.sep}state.js`)) continue;
    assert.match(src, /import \{[^}]*\bstepDone\b[^}]*\} from "[./]+state\.js";/, `${path.relative(GAME, f)} imports stepDone`);
  }
});

test("steps: the Codex pays for the world's own functions a player can use: never the owner's, a moderator's, the operator's or a view", () => {
  const fns = codexFns(ROOT);
  assert.ok(fns.size > 100, `${fns.size} functions`);
  assert.equal(stepValue("codex", "fn:SendFaucet.drip", fns), 5);
  // every Codex mastery the page pays by a literal name is the table's, at the page's price
  for (const f of walk(path.join(GAME, "public", "js"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/master\(fnId\("(\w+)", "(\w+)"\), [^,()]+, (\d+)\)/g)) {
      if (Number(m[3]) > 0) assert.equal(stepValue("codex", `fn:${m[1]}.${m[2]}`, fns), Number(m[3]), `${path.relative(GAME, f)}: ${m[1]}.${m[2]}`);
    }
  }
  for (const [id, xp] of Object.entries(CODEX_OTHER)) assert.equal(stepValue("codex", id, fns), xp, id);
  const roles = JSON.parse(readFileSync(path.join(GAME, "public", "js", "owner-fns.json"), "utf8"));
  const pocket = /^(DiamondCutFacet|DiamondLoupeFacet|OwnershipFacet|ExampleFacetA|ExampleFacetB)\./;
  for (const f of [...roles.functions, ...roles.moderator, ...roles.operator].filter((f) => !pocket.test(f))) assert.ok(!fns.has(`fn:${f}`), f);
  // a pocket diamond is its player's own: the Lab's cut, its ownership moves and its example facets pay
  for (const f of ["DiamondCutFacet.diamondCut", "OwnershipFacet.transferOwnership", "OwnershipFacet.acceptOwnership", "OwnershipFacet.renounceOwnership", "ExampleFacetA.setValue", "ExampleFacetA.pay"]) assert.ok(fns.has(`fn:${f}`), f);
  // a read masters nothing on the page: never priced, on a pocket diamond either
  for (const f of ["DiamondLoupeFacet.facets", "OwnershipFacet.owner", "ExampleFacetA.getValue", "ExampleFacetA.version", "ExampleFacetA.revertWith"]) assert.ok(!fns.has(`fn:${f}`), f);
  // every function the page sends by name and could master (a player's: not the owner's, a moderator's, the operator's or
  // a self-call, which revert for a player, and a reverted send masters nothing) is one the server pays
  const closed = new Set([...roles.functions, ...roles.moderator, ...roles.operator, ...roles.selfOnly]);
  for (const f of walk(path.join(GAME, "public", "js"))) {
    const code = readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n"); // (not a comment's example)
    for (const m of code.matchAll(/\b(?:sendAs|psend|pocketSend\([^,]+,)\s*\(?\s*"(\w+)",\s*"(\w+)"/g)) {
      const id = `${m[1]}.${m[2]}`;
      if (id === "ExampleFacetA.revertWith") continue; // (the Lab's on-purpose revert: a reverted send masters nothing)
      if (pocket.test(id) || !closed.has(id)) assert.ok(stepValue("codex", `fn:${id}`, fns) > 0, `${path.relative(GAME, f)}: ${id}`);
    }
  }
  assert.equal(stepValue("codex", "fn:SendFaucet.drip", fns), CODEX_FN_XP);
  assert.equal(stepValue("codex", "fn:Nowhere.nothing", fns), 0);
  assert.equal(stepValue("codex", "crown-accept", fns), 30);
  assert.equal(stepValue("codex", "some-feature", fns), 0, "a feature the page pays nothing for");
});

function setup({ saved = new Map(), sendIds = 0 } = {}) {
  const clock = clockAt();
  const db = openStore(tmpDir("uxp-steps-"));
  const chain = { ready: async () => null, blockNumber: async () => 10, has: (fn) => sendIds > 0 && fn === "rhAccountCount", view: async () => BigInt(sendIds), logs: async () => [] };
  const xp = createUniverseXp({ db, chain, clock, intervalMs: 60_000, savedStep: async () => saved, codex: () => new Set(["fn:SendFaucet.drip", "fn:SendShop.buy"]) });
  return { clock, db, xp };
}
const place = STOPS[0].place;

test("steps: each pays once by the table, never to a guest, never before the switch, never for a kind or id the table doesn't know, never as season XP", async () => {
  const t = setup();
  assert.deepEqual(t.xp.step(7, "chapter", "spark"), { xp: 0, why: "not yet" }, "before the step switch");
  assert.equal(await t.xp.stepsAll(), true);
  assert.deepEqual(t.xp.step(0, "chapter", "spark"), { xp: 0, why: "guest" });
  assert.deepEqual(t.xp.step(7, "level", "1"), { xp: 0, why: "kind" });
  assert.deepEqual(t.xp.step(7, "constructor", "x"), { xp: 0, why: "kind" });
  assert.deepEqual(t.xp.step(7, "chapter", "nope"), { xp: 0, why: "id" });
  assert.deepEqual(t.xp.step(7, "campaign", "k-pot"), { xp: 0, why: "id" }, "the owner's own step");
  assert.deepEqual(t.xp.step(7, "campaign", "__proto__"), { xp: 0, why: "id" });
  assert.deepEqual(t.xp.step(7, "chapter", null), { xp: 0, why: "id" });
  const before = t.xp.of(7)?.xp ?? 0;
  assert.deepEqual(t.xp.step(7, "chapter", "spark"), { xp: 200 });
  assert.deepEqual(t.xp.step(7, "chapter", "spark"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(7, "campaign", "faucet"), { xp: CAMPAIGN_XP.faucet });
  assert.deepEqual(t.xp.step(7, "tourStop", place), { xp: TOUR_STOP_XP });
  assert.deepEqual(t.xp.step(7, "tourStop", "nowhere"), { xp: 0, why: "id" });
  assert.deepEqual(t.xp.step(7, "tour"), { xp: TOUR_XP });
  assert.deepEqual(t.xp.step(7, "tour"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(7, "codex", "fn:SendFaucet.drip"), { xp: CODEX_FN_XP });
  assert.deepEqual(t.xp.step(7, "codex", "fn:SendFaucet.drip"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(7, "codex", "crown-back"), { xp: 30 });
  const paid = 200 + CAMPAIGN_XP.faucet + TOUR_STOP_XP + TOUR_XP + CODEX_FN_XP + 30;
  assert.equal(t.xp.of(7).xp, before + paid, "the overall level counts it");
  assert.equal(t.xp.seasonOf(7).earned, 0, "no season XP: nobody checked it");
  assert.deepEqual(t.xp.today(7)["page.chapter"], { n: 1, xp: 200, cap: STEP_XP.chapter.cap });
  assert.deepEqual(t.xp.stepsOf(7).chapter, { paid: 1, owed: 0, had: 0 });
  assert.equal(t.xp.of(8)?.xp ?? 0, 0, "another Send ID: nothing");
});

test("steps: a day's cap holds; a once-only step over it is owed and paid as room opens, oldest first; a daily one isn't kept", async () => {
  const t = setup();
  await t.xp.stepsAll();
  const ids = Object.keys(CHAPTER_XP);
  for (const id of ids.slice(0, STEP_XP.chapter.cap)) assert.equal(t.xp.step(7, "chapter", id).xp, CHAPTER_XP[id]);
  assert.deepEqual(t.xp.step(7, "chapter", ids[3]), { xp: 0, owed: true });
  assert.deepEqual(t.xp.step(7, "chapter", ids[4]), { xp: 0, owed: true });
  assert.deepEqual(t.xp.step(7, "chapter", ids[3]), { xp: 0, why: "once" }, "owed is still once");
  const mid = t.xp.of(7).xp;
  assert.equal(t.xp.settleSteps(7), 0, "no room today");
  t.clock.advance(DAY);
  // the next day: the owed ones first, then the new one, all under the cap
  assert.deepEqual(t.xp.step(7, "chapter", ids[5]), { xp: CHAPTER_XP[ids[5]], later: CHAPTER_XP[ids[3]] + CHAPTER_XP[ids[4]] });
  assert.equal(t.xp.of(7).xp, mid + CHAPTER_XP[ids[3]] + CHAPTER_XP[ids[4]] + CHAPTER_XP[ids[5]]);
  assert.deepEqual(t.xp.stepsOf(7).chapter, { paid: 6, owed: 0, had: 0 });
  // daily: the function of the day once a day; quests: three a day; the all-three bonus once three were paid
  assert.deepEqual(t.xp.step(7, "fotd"), { xp: FOTD_XP });
  assert.deepEqual(t.xp.step(7, "fotd"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(7, "quests"), { xp: 0, why: "three first" });
  const qs = Object.keys(QUEST_XP);
  for (const id of qs.slice(0, 3)) assert.deepEqual(t.xp.step(7, "quest", id), { xp: QUEST_XP[id] });
  assert.deepEqual(t.xp.step(7, "quest", qs[0]), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(7, "quest", qs[3]), { xp: 0, why: "cap" }, "a fourth quest: the day's cap, not owed");
  assert.deepEqual(t.xp.step(7, "quests"), { xp: QUESTS_XP });
  assert.deepEqual(t.xp.step(7, "quests"), { xp: 0, why: "once" });
  t.clock.advance(DAY);
  assert.deepEqual(t.xp.step(7, "fotd"), { xp: FOTD_XP }, "a new UTC day");
  assert.deepEqual(t.xp.step(7, "quest", qs[0]), { xp: QUEST_XP[qs[0]] });
  assert.equal(t.xp.stepsOf(7).quest.owed, 0);
});

test("steps: no back-pay: the switch keeps every step a save had done (and today's daily ones) as had, never paid", async () => {
  const dir = tmpDir("uxp-steps-saves-");
  const keys = openKeyring(keyDirOf(dir));
  const put = (sub, name, save) => {
    mkdirSync(path.join(dir, sub), { recursive: true });
    writeFileSync(path.join(dir, sub, name), sealText(keys, JSON.stringify(save)));
  };
  const clock = clockAt(), day = new Date(clock()).toISOString().slice(0, 10);
  const w = "0x" + "b".repeat(40);
  put(path.join("visitors", "saves"), `${w}.json`, {
    story: { chapters: { spark: 1, nope: 1 } },
    done: { "camp:faucet": 1, "camp:k-pot": 1, "fn:SendFaucet.drip": 1, "crown-accept": 1, "some-feature": 1, "rh-signin": 1 },
    loops: { tour: { done: { [place]: 1, nowhere: 1 }, finale: 1 } },
    days: { [day]: { fotd: { claimed: true }, quests: [{ id: "visit", done: true }, { id: "talk", done: false }], bonus: true }, "2026-01-01": { fotd: { claimed: true } } },
  });
  put("players", "acct-9.json", { story: { chapters: { kingdom: 1 } } });
  put("players", "acct-10.json", { xp: 5 }); // nothing done
  // what a page could PUT: shapes that make no sense are read as nothing, never a stop
  put("players", "acct-11.json", { days: { [day]: { quests: 1, fotd: "x" } }, story: [], done: "x", loops: { tour: { done: [1] } } });
  put("players", "acct-12.json", { days: { [day]: { quests: {} } }, story: { chapters: { arms: 1 } } });
  const saved = await savedSteps({ saveDir: dir, keys, accountOf: async (x) => (x === w ? 9n : 0n), day });
  assert.deepEqual([...saved.keys()].sort(), [12, 9]);
  assert.deepEqual(saved.get(12), [["chapter", "arms"]]);
  assert.deepEqual(saved.get(9).sort(), [
    ["campaign", "faucet"], ["campaign", "rh-signin"], ["chapter", "kingdom"], ["chapter", "spark"], ["codex", "crown-accept"], ["codex", "fn:SendFaucet.drip"],
    ["fotd", day], ["quest", `${day}:visit`], ["quests", day], ["tour", "tour"], ["tourStop", place],
  ].sort());
  assert.deepEqual(saveSteps(null, day), []);
  for (const odd of [1, "x", [], { days: { [day]: { quests: 1 } } }, { days: { [day]: { quests: [null, 3, { done: true, id: 5 }] } } }, { done: { "fn:Nowhere.x": 1, "made-up": 1 } }]) assert.deepEqual(saveSteps(odd, day, new Set()), [], JSON.stringify(odd));
  // a wallet whose Send ID the chain can't say: the switch waits and reads again
  await assert.rejects(savedSteps({ saveDir: dir, keys, accountOf: async () => { throw new Error("no answer"); }, day }), /no answer/);
  // the switch: had, never paid
  const t = setup({ saved, sendIds: 12 });
  await t.xp.stepsAll();
  assert.deepEqual(t.xp.step(9, "chapter", "spark"), { xp: 0, why: "once" });
  // every Send ID there was at the switch had joined (a save or not); one made after it earns it
  assert.deepEqual(ACCOUNT_STEPS, ["rh-join"]);
  assert.deepEqual(t.xp.step(3, "campaign", "rh-join"), { xp: 0, why: "once" }, "a Send ID with no save");
  assert.deepEqual(t.xp.step(13, "campaign", "rh-join"), { xp: CAMPAIGN_XP["rh-join"] }, "a Send ID made after the switch");
  // signing in is had only where a save shows one: a player who first signs in after the switch earns it
  assert.deepEqual(t.xp.step(9, "campaign", "rh-signin"), { xp: 0, why: "once" }, "signed in before (its save says so)");
  assert.deepEqual(t.xp.step(3, "campaign", "rh-signin"), { xp: CAMPAIGN_XP["rh-signin"] }, "first signs in after the switch");
  assert.deepEqual(t.xp.step(9, "tour"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(9, "codex", "fn:SendFaucet.drip"), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(9, "fotd"), { xp: 0, why: "once" }, "today's, done before the switch");
  assert.deepEqual(t.xp.step(9, "chapter", "arms"), { xp: CHAPTER_XP.arms }, "a step done after the switch pays");
  assert.deepEqual(t.xp.stepsOf(9).chapter, { paid: 1, owed: 0, had: 2 });
  assert.equal(t.xp.of(9).xp, CHAPTER_XP.arms);
  assert.deepEqual(t.xp.step(9, "codex", "fn:SendShop.buy"), { xp: CODEX_FN_XP }, "a function the save hadn't used");
  // the switch runs once per store
  assert.equal(await t.xp.stepsAll(), true);
  assert.deepEqual(t.xp.stepsOf(9).chapter, { paid: 1, owed: 0, had: 2 });
});

test("steps: a daily step done just before 00:00 UTC is that day's when it reaches the server within 10 minutes; never later, never a once-only one", async () => {
  const t = setup();
  await t.xp.stepsAll();
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  t.clock.advance(DAY - (t.clock() % DAY) + 5 * 60_000); // 00:05 UTC
  const yesterday = day(t.clock() - DAY), today = day(t.clock());
  assert.deepEqual(t.xp.step(7, "fotd", null, t.clock(), yesterday), { xp: FOTD_XP }, "yesterday's, five minutes late");
  assert.deepEqual(t.xp.step(7, "fotd", null, t.clock(), today), { xp: FOTD_XP }, "today's too");
  assert.deepEqual(t.xp.step(7, "fotd", null, t.clock(), yesterday), { xp: 0, why: "once" });
  t.clock.advance(10 * 60_000); // 00:15
  assert.deepEqual(t.xp.step(8, "fotd", null, t.clock(), yesterday), { xp: FOTD_XP }, "too late for yesterday: today's");
  assert.deepEqual(t.xp.step(8, "fotd", null, t.clock(), today), { xp: 0, why: "once" });
  assert.deepEqual(t.xp.step(8, "fotd", null, t.clock(), "2020-01-01"), { xp: 0, why: "once" }, "any other day is today");
  assert.deepEqual(t.xp.today(7)["page.fotd"].n, 1, "today's count holds only today's");
  // a device clock a few minutes fast: just before 00:00 UTC it already says tomorrow, and that day's is what it claims
  t.clock.advance(DAY - (t.clock() % DAY) - 3 * 60_000); // 23:57 UTC
  const d0 = day(t.clock()), d1 = day(t.clock() + DAY);
  assert.deepEqual(t.xp.step(9, "fotd", null, t.clock(), d0), { xp: FOTD_XP });
  assert.deepEqual(t.xp.step(9, "fotd", null, t.clock(), d1), { xp: FOTD_XP }, "tomorrow's, from a fast clock");
  t.clock.advance(6 * 60_000); // 00:03: that day's is had
  assert.deepEqual(t.xp.step(9, "fotd", null, t.clock(), d1), { xp: 0, why: "once" });
});

test("steps: another world (a redeployed diamond) reads its steps again: none of the old world's are had, owed or paid there", async () => {
  const clock = clockAt();
  const db = openStore(tmpDir("uxp-steps-world-"));
  let world = { diamond: "0x" + "1".repeat(40), startBlock: 1 }, sendIds = 4;
  const chain = { ready: async () => world, blockNumber: async () => 10, has: (fn) => fn === "rhAccountCount", view: async (fn) => (fn === "rhAccountCount" ? BigInt(sendIds) : 1n), logs: async () => [] };
  const xp = createUniverseXp({ db, chain, clock, intervalMs: 3_600_000, savedStep: async () => new Map([[2, [["chapter", "spark"]]]]) });
  await xp.tick();
  assert.equal(await xp.stepsAll(), true);
  assert.deepEqual(xp.step(2, "chapter", "spark"), { xp: 0, why: "once" });
  assert.deepEqual(xp.step(5, "campaign", "rh-join"), { xp: CAMPAIGN_XP["rh-join"] });
  for (const id of Object.keys(CHAPTER_XP).slice(0, 4)) xp.step(6, "chapter", id); // (the fourth is owed)
  assert.equal(xp.stepsOf(6).chapter.owed, 1);
  // the testnet diamond is redeployed: its Send IDs are new people
  world = { diamond: "0x" + "2".repeat(40), startBlock: 20 };
  sendIds = 0;
  await xp.tick();
  assert.deepEqual(xp.step(5, "campaign", "rh-join"), { xp: 0, why: "not yet" }, "the new world's switch hasn't run");
  assert.deepEqual(xp.stepsOf(6), {}, "the old world's records, owed ones too, are gone");
  assert.equal(await xp.stepsAll(), true);
  assert.deepEqual(xp.step(5, "campaign", "rh-join"), { xp: CAMPAIGN_XP["rh-join"] }, "the new #5 earns it");
  assert.deepEqual(xp.step(2, "chapter", "spark"), { xp: 0, why: "once" }, "the saves are read again (this test's saves still say #2 had it)");
});

test("steps: the switch waits when the saves can't be read (nothing is paid till it has run)", async () => {
  const clock = clockAt();
  const db = openStore(tmpDir("uxp-steps-wait-"));
  const chain = { ready: async () => null, blockNumber: async () => 10, has: () => false, view: async () => 0n, logs: async () => [] };
  let fail = true;
  const xp = createUniverseXp({ db, chain, clock, intervalMs: 60_000, savedStep: async () => { if (fail) throw new Error("locked"); return new Map(); } });
  assert.equal(await xp.stepsAll(), false);
  assert.deepEqual(xp.step(7, "chapter", "spark"), { xp: 0, why: "not yet" });
  fail = false;
  assert.equal(await xp.stepsAll(), true);
  assert.deepEqual(xp.step(7, "chapter", "spark"), { xp: 200 });
});

test("steps: POST /api/rh/meta/step: a Send ID's step is paid and its level comes back; a guest needs a Send ID", async () => {
  const t = setup();
  await t.xp.stepsAll();
  const m = { xp: t.xp, clock: t.clock, limit: () => true, sessions: fakeSessions(), facts: fakeFacts() };
  const call = async (who, body) => {
    let out = "", code = 200;
    const res = { writeHead: (c) => ((code = c), res), setHeader: () => {}, end: (b) => ((out = String(b ?? "")), res) };
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), reqAs(who), { method: "POST", headers: { ...reqAs(who).headers, "content-type": "application/json" } });
    try {
      await metaRoute(m, req, res, new URL("http://x/api/rh/meta/step"));
    } catch (e) {
      return { code: e.status ?? 500, body: { error: e.message } };
    }
    return { code, body: JSON.parse(out || "{}") };
  };
  assert.equal((await call(0, { kind: "chapter", id: "spark" })).code, 401);
  const r = await call(7, { kind: "chapter", id: "spark" });
  assert.equal(r.code, 200);
  assert.equal(r.body.xp, 200);
  assert.equal(r.body.me.xp, 200);
  assert.equal((await call(7, { kind: "chapter", id: "spark" })).body.why, "once");
  assert.equal((await call(7, { kind: "chapter", id: { x: 1 } })).body.why, "id");
  const odd = await call(7, { kind: { toString: 1 }, id: "spark" });
  assert.deepEqual([odd.code, odd.body.why], [200, "kind"], "a kind that isn't a string");
  assert.equal((await call(7, { kind: "fotd", day: "not a day" })).body.xp, FOTD_XP);
  const slow = await metaRoute({ ...m, limit: () => false }, Object.assign(Readable.from([Buffer.from("{}")]), reqAs(7), { method: "POST", headers: { ...reqAs(7).headers, "content-type": "application/json" } }), { writeHead() { return this; }, setHeader() {}, end() {} }, new URL("http://x/api/rh/meta/step")).catch((e) => e.status);
  assert.equal(slow, 429);
});
