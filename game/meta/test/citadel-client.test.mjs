// The Sendlands' client systems, their pure parts (realm/citadel/SPEC.md "E. Tests"): the XP and level maths, talent
// points, quest step matching and words, the mini-games' judging, the Warding scrolls, the world-state merge, the
// barter and wear rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { levelOf, levelUps, levelUpLine, nextUnlock, progress, tierLevel, totalLevel } from "../../public/realm/citadel/skills.js";
import { canPick, effects, picked, pointsOf, spentOf } from "../../public/realm/citadel/talents.js";
import * as Q from "../../public/realm/citadel/quests.js";
import { ALL, CONTRACT, PITCH, makeScroll, scrollScore } from "../../public/realm/citadel/scrolls.js";
import { breathScore, fishBand, hashWindowMs, priceSeries, tendScore, tradeBest, tradeScore, validScore } from "../../public/realm/citadel/gather.js";
import { affords, costOf, mergeWorld } from "../../public/realm/citadel/world.js";
import { barterOk, lookOf, slotsUsed, sparksOf, wearBlock } from "../../public/realm/citadel/vault.js";
import { boardRows } from "../../public/realm/citadel/legends.js";
import { citadelIdOf, ledgerId } from "../../public/realm/citadel/net.js";
import { auraRadius } from "../../public/realm/citadel/spirit.js";
import { SITE_BY_ID } from "../../public/realm/citadel/geo.js";

const cat = JSON.parse(readFileSync(new URL("../../public/meta/citadel-catalogue.json", import.meta.url), "utf8"));
const BY = Object.fromEntries(cat.items.map((i) => [i.key, i]));
const seeded = (s = 7) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const quest = (k) => cat.quests.find((q) => q.key === k);

test("levels: the XP table's edges, progress and the tier levels", () => {
  assert.equal(levelOf(0, cat.xp), 1);
  assert.equal(levelOf(82, cat.xp), 1);
  assert.equal(levelOf(83, cat.xp), 2);
  assert.equal(levelOf(cat.xp[50], cat.xp), 50);
  assert.equal(levelOf(cat.xp[50] - 1, cat.xp), 49);
  assert.equal(levelOf(13034431, cat.xp), 99);
  assert.equal(levelOf(1e12, cat.xp), 99);
  const p = progress(cat.xp[10] + (cat.xp[11] - cat.xp[10]) / 2, cat.xp);
  assert.equal(p.level, 10);
  assert.ok(Math.abs(p.pct - 0.5) < 0.01);
  assert.deepEqual([1, 2, 3, 10].map(tierLevel), [1, 10, 20, 90]);
  assert.equal(totalLevel({ a: 3, b: 4 }), 7);
});

test("levels: a level-up names the tier it opened, and the next unlock", () => {
  const ups = levelUps({ hashing: 29, fishing: 3 }, { hashing: 30, fishing: 4 }, cat);
  assert.equal(ups.length, 2);
  assert.equal(levelUpLine(ups.find((u) => u.skill === "hashing"), cat), "Hashing 30! Plasma tier unlocked");
  assert.equal(levelUpLine(ups.find((u) => u.skill === "fishing"), cat), "Fishing 4!");
  const s = cat.skills.find((k) => k.id === "hashing");
  assert.match(nextUnlock(s, 25, cat).text, /^Lv 30: Plasma hash crystals and a talent point$/);
  assert.equal(nextUnlock(s, 95, cat), null);
});

test("talents: points per ten levels, rank order, costs and the effects sum", () => {
  const tree = cat.skills.find((s) => s.id === "hashing").talents;
  assert.equal(pointsOf(9), 0);
  assert.equal(pointsOf(30), 3);
  let have = new Set();
  assert.match(canPick(tree, have, "steady", 9), /Needs 1 point/);
  assert.equal(canPick(tree, have, "steady", 10), null);
  assert.match(canPick(tree, have, "lucky", 30), /Needs Steady Hands first/);
  have = new Set(["steady"]);
  assert.equal(canPick(tree, have, "lucky", 30), null);
  assert.match(canPick(tree, have, "lucky", 20), /Needs 2 points \(1 left\)/);
  assert.equal(spentOf(tree, new Set(["steady", "lucky"])), 3);
  assert.equal(canPick(tree, have, "steady", 30), "Already learned");
  // the GET's shapes all read the same
  assert.deepEqual([...picked({ hashing: ["steady"] }, "hashing")], ["steady"]);
  assert.deepEqual([...picked({ hashing: { steady: 1, lucky: 0 } }, "hashing")], ["steady"]);
  assert.deepEqual([...picked({ "hashing.steady": true }, "hashing")], ["steady"]);
  const fx = effects(cat, { hashing: ["steady"], fishing: ["line"], defence: ["step", "window"] });
  assert.equal(fx.qualityWindowPct, 15);
  assert.equal(fx.tensionPct, 15);
  assert.equal(fx.parryMs, 40);
});

test("quests: givers, availability, marks", () => {
  for (const q of cat.quests) assert.ok(Q.giverSpot(q.giver), `${q.key}: giver ${q.giver} stands somewhere`);
  for (const q of cat.quests) for (const s of q.steps) if (s.type === "reach") assert.ok(Q.reachSpot(s.site), `${q.key}: ${s.site}`);
  for (const q of cat.quests) for (const s of q.steps) assert.doesNotMatch(Q.stepText(s, cat), /undefined/);
  assert.equal(Q.giverSpot("The Sage").id, "garden");
  assert.equal(Q.giverSpot("Farming Guild").id, "tutor_farming");
  const now = Date.UTC(2026, 10, 29, 12);
  const L = { spirit: 1, farming: 1 };
  assert.equal(Q.cantStart(quest("flame"), {}, L, now), null);
  assert.equal(Q.cantStart(quest("patience"), {}, L, now), "Not yet");
  assert.equal(Q.cantStart(quest("patience"), { flame: { done: true } }, L, now), null);
  assert.equal(Q.cantStart(quest("flow"), { patience: { done: true } }, L, now), "Needs level 3");
  assert.equal(Q.markOf(cat, "The Sage", {}, L, now), "!");
  assert.equal(Q.markOf(cat, "The Sage", { flame: { step: 0, counts: 0 } }, L, now), "?");
  // a daily: done today can't start again; done yesterday can
  assert.equal(Q.cantStart(quest("daily_breath"), { daily_breath: { done: true, at: now - 3600e3 } }, L, now), "Done today");
  assert.equal(Q.cantStart(quest("daily_breath"), { daily_breath: { done: true, at: now - 86400e3 } }, L, now), null);
});

test("quests: step matching walks The Flame Within and Seeds of Patience", () => {
  const now = 1;
  let st = { step: 0, counts: 0 };
  const flame = quest("flame");
  st = Q.advance(st, flame, { type: "talk", npc: "Vault Keeper" }, now);
  assert.equal(st.step, 0, "the wrong NPC does nothing");
  st = Q.advance(st, flame, { type: "talk", npc: "The Sage" }, now);
  st = Q.advance(st, flame, { type: "learn", lesson: "spirit.2" }, now);
  assert.equal(st.step, 1, "the wrong lesson does nothing");
  st = Q.advance(st, flame, { type: "learn", lesson: "spirit.1" }, now);
  st = Q.advance(st, flame, { type: "meditate", site: "lakes-shrine" }, now);
  assert.equal(st.step, 2);
  st = Q.advance(st, flame, { type: "meditate", site: "citadel-shrine" }, now);
  assert.equal(st.done, true);
  const pat = quest("patience");
  let p = { step: 0, counts: 0 };
  for (const ev of [{ type: "talk", npc: "Farming Guild" }, { type: "learn", lesson: "farming.1" }]) p = Q.advance(p, pat, ev);
  for (let i = 0; i < 4; i++) p = Q.advance(p, pat, { type: "gather", skill: "farming", tier: 1 });
  assert.equal(p.step, 2);
  assert.equal(Q.countOf(p), 4);
  p = Q.advance(p, pat, { type: "gather", skill: "hashing", tier: 1 });
  assert.equal(Q.countOf(p), 4, "another skill's gather doesn't count");
  p = Q.advance(p, pat, { type: "gather", skill: "farming", tier: 2 });
  assert.equal(p.step, 3, "a higher tier counts");
  for (let i = 0; i < 3; i++) p = Q.advance(p, pat, { type: "kill", monster: "doubt_slug" });
  p = Q.advance(p, pat, { type: "reach", site: "meadows-shrine" });
  assert.equal(p.done, true);
  // advanceAll moves only running quests
  const moved = Q.advanceAll(cat, { flame: { step: 0, counts: 0 }, work: { step: 0, counts: 0, done: true } }, { type: "talk", npc: "The Sage" });
  assert.deepEqual(Object.keys(moved), ["flame"]);
  // Noise Hunt's step counts any kill only where the Noise is past half
  const hunt = quest("daily_hunt").steps[0];
  assert.equal(Q.stepMatches(hunt, { type: "kill", monster: "phisher", noise: 30 }), false);
  assert.equal(Q.stepMatches(hunt, { type: "kill", monster: "phisher", noise: 55 }), true);
});

test("quests: lessons, quizzes and the log", () => {
  const l = Q.lessonOf(cat, "spirit.1");
  assert.equal(l.title, "The breath");
  assert.equal(Q.quizRight(l, [0, 0]), true);
  assert.equal(Q.quizRight(l, [1, 0]), false);
  const S = { cat, quests: { flame: { step: 1, counts: 0 } }, levels: { spirit: 1 }, tracked: "flame" };
  const html = Q.logHTML(S, (s) => String(s));
  assert.match(html, /The Flame Within/);
  assert.match(html, /data-study="flame"/);
  assert.deepEqual(Q.trackedLine(S), { key: "flame", name: "The Flame Within", step: "Learn: The breath", count: "", target: quest("flame").steps[1] });
  assert.equal(Q.chapterOf(cat, "patience"), 2);
});

test("warding: 40+ true lines, each with its why, and fair scroll scoring", () => {
  assert.ok(ALL.length >= 40, `${ALL.length} lines`);
  for (const l of ALL) { assert.ok(l.t && l.why && l.topic, l.t); assert.doesNotMatch(l.t + l.why, /\b(moon|pump|100x|price|profit)\b/i, `no price talk: ${l.t}`); }
  for (const topic of ["approvals", "mint", "blacklist", "support", "urgency", "seed", "links"]) assert.ok(ALL.some((l) => l.topic === topic && l.red), topic);
  assert.ok(CONTRACT.some((l) => !l.red) && PITCH.some((l) => !l.red));
  const r = seeded(3);
  for (let t = 1; t <= 10; t++) {
    const s = makeScroll(t, r), reds = s.lines.filter((l) => l.red).length;
    assert.ok(s.lines.length >= 4 && s.lines.length <= 6);
    assert.ok(reds >= 1 && reds <= 3);
    const all = new Set(s.lines.map((l, i) => (l.red ? i : -1)).filter((i) => i >= 0));
    assert.equal(scrollScore(s, all), 1);
    assert.equal(scrollScore(s, new Set()), 0);
    const every = new Set(s.lines.map((_, i) => i));
    assert.ok(scrollScore(s, every) < 1, "flagging everything isn't a perfect read");
  }
});

test("mini-games: windows, bands and scores", () => {
  assert.ok(hashWindowMs(1) > hashWindowMs(10));
  assert.ok(hashWindowMs(10, 1.3) > hashWindowMs(10));
  assert.ok(hashWindowMs(10) >= 150);
  const [lo, hi] = fishBand(0), [lo2, hi2] = fishBand(15);
  assert.ok(lo2 < lo && hi2 > hi);
  assert.equal(tendScore(0.35), 1);
  assert.equal(tendScore(0.6), 0);
  assert.equal(validScore(5, 0, 0, 5), 1);
  assert.equal(validScore(5, 1, 0, 5), 0.8);
  assert.equal(validScore(0, 2, 3, 5), 0);
  assert.equal(breathScore(0.7, 4.7, 0.7, 4.7, 0.45, false), 1);
  assert.equal(breathScore(0.7, 4.7, 0.7, 4.7, 0.45, true), 0.5);
  assert.equal(breathScore(null, 4.7, 0.7, 4.7, 0.45, false), 0);
  assert.equal(breathScore(0.7, 2.0, 0.7, 4.7, 0.45, false), 0);
  const series = priceSeries(80, seeded(9)), best = tradeBest(series);
  assert.ok(best > 0);
  assert.equal(tradeScore(100, 100 + best, best), 1);
  assert.equal(tradeScore(100, 99, best), 0);
});

test("world: diffs merge, nulls delete, lists replace; costs and the bridge template", () => {
  const a = mergeWorld({}, { beacons: { b1: { account: 2, until: 5 } }, noise: { meadows: 10 }, structures: [{ id: "s1", kind: "campfire" }] });
  assert.deepEqual(a.changed.beacons, ["b1"]);
  const b = mergeWorld(a.world, { beacons: { b1: null }, noise: { lakes: 4 } });
  assert.deepEqual(b.world.beacons, {});
  assert.deepEqual(b.world.noise, { meadows: 10, lakes: 4 });
  assert.equal(b.world.structures.length, 1, "a list part absent from the diff stays");
  assert.deepEqual(costOf(cat.rules, "bridge", 3), [["bridging_3", 6], ["hashing_3", 2]]);
  assert.deepEqual(costOf(cat.rules, "campfire"), [["farming_1", 2]]);
  assert.equal(affords({ farming_1: 2 }, costOf(cat.rules, "campfire")), true);
  assert.equal(affords({ farming_1: 1 }, costOf(cat.rules, "campfire")), false);
});

test("vault: wear only what is held and levelled for; barter by value and the Trading gate", () => {
  assert.match(wearBlock(BY.blade_3, {}, { attack: 30 }), /Bank it first/);
  assert.match(wearBlock(BY.blade_3, { blade_3: 1 }, { attack: 5 }), /Needs Attack 20/);
  assert.equal(wearBlock(BY.blade_3, { blade_3: 1 }, { attack: 20 }), null);
  assert.equal(barterOk(BY.pickaxe_3, { hashing: 1, trading: 20 }), true, "Trading unlocks other skills' goods");
  assert.equal(barterOk(BY.pickaxe_3, { hashing: 19, trading: 19 }), false);
  assert.equal(sparksOf(BY, { hashing_1: 3, core_1: 1 }), BY.hashing_1.value * 3 + BY.core_1.value);
  assert.equal(slotsUsed({ a: 1, b: 0, c: 3 }), 2);
  assert.equal(lookOf(BY.blade_1), "iron_sword");
  assert.equal(lookOf(BY.relic_1), null);
  assert.deepEqual(boardRows({ level: [{ name: "A", account: 1, total: 40 }] }, ["level"]), [{ name: "A", account: 1, value: 40 }]);
  assert.equal(citadelIdOf(ledgerId(171)), 171);
  assert.equal(citadelIdOf(5n), 0);
  assert.ok(auraRadius(99) > auraRadius(1));
  assert.ok(SITE_BY_ID.get("citadel-shrine"));
});
