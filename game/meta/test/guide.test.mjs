// Sendy, the helper on every page (meta/guide.mjs): what he knows he answers from the game's own words, with the way
// there; what he doesn't know he says so and points at the Support button beside him.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GUIDE, answerFrom, buildGuide, createGuide } from "../guide.mjs";
import { CARDS } from "../guide-cards.mjs";
import { buildKitKnowledge } from "../kitbrain.mjs";
import { buildCorpus } from "../npc/corpus.mjs";
import { WORDS } from "../../public/js/routes.js";
import { clockAt } from "./helpers.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const npcs = JSON.parse(readFileSync(path.join(ROOT, "game/meta/npcs.json"), "utf8")).npcs;
const K = buildGuide({ root: ROOT, npcs, corpus: buildCorpus({ root: ROOT, npcs }), kit: buildKitKnowledge(ROOT) });
const KEY = `0x${"ab12".repeat(16)}`;

/** A question, and a word or two his answer must hold. */
const KNOWN = [
  ["how do i play?", /sendling|pick|world|wasd/i],
  ["how do I fly", /space|jump|double/i],
  ["how do i sign up", /sign|send id/i],
  ["how do I get a sendling", /sendling/i],
  ["how do I sell my sendling", /market/i],
  ["where is the marketplace", /market/i],
  ["how do I play golf", /golf|swing|pull/i],
  ["how do i use nitro", /nitro/i],
  ["how do I ride a jet ski", /jet ski/i],
  ["how do I join a party", /code|party/i],
  ["what is the trading desk", /trading desk|practice/i],
  ["how do i change my graphics", /graphics|settings/i],
  ["how do I turn the music off", /sound|music|mute/i],
  ["how do I hide the buttons", /🙈|\bU\b|hide/i],
  ["how do I ski", /ski/i],
  ["how do I surf", /surf|wave/i],
  ["how do I build my own world", /world kit|worlds/i],
  ["what is an airdrop party", /into the sky|catch/i],
  ["how do I add a friend", /fren/i],
  ["how do I chat", /chat/i],
  ["how do I get to the moon", /moon|fly|space/i],
  ["where do the presents hide", /present/i],
  ["how do i earn xp", /xp/i],
  ["what is send power", /send power|level/i],
  ["how do I bowl", /bowl|meter|lane|aim/i],
  ["how do I race a snow bike", /snow cross/i],
  ["what is snow cross", /snowmobiles/i],
  ["how do I curl", /broom|stone/i],
  ["how do I speed skate", /sprint|oval/i],
  ["how do I fight in the colosseum", /colosseum|swing|fight/i],
  ["how do i change my clothes", /wardrobe|wear|dress/i],
  ["how do I take a picture", /picture|photo|📸/i],
  ["how do i report someone", /report/i],
  ["is this real money", /practice|real|test/i],
];
const UNKNOWN = ["what is the capital of france", "what's the weather in denver tomorrow", "recipe for pancakes", "asdfasdf qwerty", "who is the president of france", "what's your discord link", "can I tame a dragon"];

test("guide: what players ask, he answers; he shows the way to pages that exist", () => {
  const wrong = [];
  for (const [q, re] of KNOWN) {
    const r = answerFrom(K, q);
    if (r.known === "no" || !re.test(r.answer)) wrong.push(`${q} → [${r.known}] ${r.answer.slice(0, 120)}`);
    for (const l of r.links) assert.ok(l.path === "/" || WORDS.includes(l.path.replace(/^\//, "").split(/[?#]/)[0]), `${q}: ${l.path}`);
  }
  assert.deepEqual(wrong, []);
});

test("guide: what he doesn't know he says, and points at the Support button", () => {
  for (const q of UNKNOWN) {
    const r = answerFrom(K, q);
    assert.equal(r.known, "no", `${q} → ${r.answer.slice(0, 120)}`);
    assert.match(r.answer, /Support/, q);
  }
  // a bug or an idea is the Support button's too
  for (const q of ["I found a bug", "I have an idea for the game", "the ski lift is broken"]) assert.match(answerFrom(K, q).answer, /Support/, q);
});

test("guide: a key is never answered, nor what to buy; a hard moment gets help", () => {
  for (const q of [`my private key is ${KEY}`, "here is my seed phrase"]) {
    const r = answerFrom(K, q);
    assert.match(r.answer, /never|nobody here will ever ask/i);
    assert.ok(!r.answer.includes(KEY));
  }
  assert.match(answerFrom(K, "should I buy SEND now?").answer, /yours to decide/);
  assert.match(answerFrom(K, "i want to kill myself").answer, /988/);
});

test("guide: his words are for players: no address, no chain of the server's own, never the Playground's name", () => {
  for (const e of K.entries) {
    assert.doesNotMatch(`${e.title} ${e.text}`, /\bplayground\b/i, e.title);
    assert.doesNotMatch(e.text, /\b(?:\d{1,3}\.){3}\d{1,3}\b(?!\w)/, e.title);
  }
  assert.ok(CARDS.length > 100 && K.entries.length > CARDS.length);
  for (const c of CARDS) if (c.path) assert.ok(c.path === "/" || WORDS.includes(c.path.slice(1).split(/[?#]/)[0]), `${c.title}: ${c.path}`);
});

test("guide: without a brain he still answers; a guest never spends one", async () => {
  let asked = 0;
  const G = createGuide({ shared: { client: () => ((asked += 1), null), down: () => false }, memory: { reserve: () => true, refund() {} }, knowledge: K, clock: clockAt() });
  const r = await G.ask({ q: "how do I play golf", player: null });
  assert.equal(r.known, "yes");
  assert.equal(asked, 0);
  const s = await G.ask({ q: "how do I play golf", player: { account: 7 } });
  assert.equal(s.known, "yes", "no key: the game's own words");
  assert.ok((await G.ask({ q: "x".repeat(9000), player: null })).answer.length < 900);
  assert.equal(GUIDE.question, 400);
});
