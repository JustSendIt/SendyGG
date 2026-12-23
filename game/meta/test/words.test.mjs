// The chat word filter (meta/wordfilter.mjs, meta/words.mjs): each listed word is shown as "•••" whole, in the common
// disguises, and an ordinary word that only contains one is never touched. The forms are made from the list here, so
// this file spells none of the list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { maskWords } from "../wordfilter.mjs";
import { MASK, PROFANITY, SLURS, STEMS, WORDS } from "../words.mjs";
import { cleanChat } from "../text.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SWAPS = { a: "4", e: "3", i: "1", o: "0", s: "5", t: "7" };
const SIGNS = { a: "@", s: "$", i: "!" };

test("word filter: every listed word is masked whole: plain, any case, letters swapped for digits and signs, a letter held down, a star for a letter, punctuation round it", () => {
  assert.equal(MASK, "•••");
  assert.ok(WORDS.size >= 150 && SLURS.length >= 30 && PROFANITY.length >= 20 && STEMS.length >= 3);
  for (const w of WORDS) {
    assert.match(w, /^[a-z]{3,}$/, "the list is lower-case letters");
    const forms = {
      plain: w,
      upper: w.toUpperCase(),
      mixed: [...w].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join(""),
      digits: [...w].map((c) => SWAPS[c] ?? c).join(""),
      signs: [...w].map((c, i) => (i ? SIGNS[c] ?? c : c)).join(""), // (a sign inside the word is a letter; at its start it is punctuation)
      stretched: [...w].map((c, i) => (i === 1 ? c.repeat(4) : c)).join(""),
      stretchedEnd: w + w.at(-1).repeat(3),
      star: w[0] + "*" + w.slice(2),
      twoStars: w.length > 3 ? w[0] + "**" + w.slice(3) : w[0] + "*" + w.slice(2),
      bang: `${w}!!`,
      quoted: `"${w}"`,
      bracketed: `(${w}),`,
      starred: `*${w}*`,
    };
    for (const [how, f] of Object.entries(forms)) {
      const out = maskWords(`well ${f} then`);
      assert.ok(out.startsWith("well ") && out.endsWith(" then"), `${how}: the rest of the line is as it was`);
      assert.ok(out.includes(MASK), `a listed word, ${how} (${w.length} letters, starting ${w[0]})`);
      assert.doesNotMatch(out.slice(5, -5), /\p{L}{2,}/u, `${how}: nothing of the word is left`);
    }
  }
  // the line still sends, the rest of it untouched; two of them in one line are both masked
  const [a, b] = [STEMS[0], PROFANITY[0]];
  assert.equal(maskWords(`Nice shot, ${a}! That was ${b.toUpperCase()} good.`), `Nice shot, ${MASK}! That was ${MASK} good.`);
});

test("word filter: whole words only: an ordinary word that contains one, looks like one, or is only mild is never touched", () => {
  const ordinary = [
    // words with a listed word inside them (the Scunthorpe problem)
    "Scunthorpe", "shiitake", "Shitake mushrooms", "class", "classic", "cocktail", "raccoon", "raccoons", "tycoon", "cocoon", "assassin", "Essex", "Sussex", "Middlesex", "analyst", "analysis", "therapist",
    "grape", "title", "pass", "bass", "button", "cockpit", "Dickens", "Hancock", "peacock", "shuttlecock", "basement", "document", "cumulative", "circumstances", "scrap", "skyscraper", "arsenal", "mishit",
    "matchstick", "pitchfork", "Hitchcock", "saturday", "snigger", "niggle", "niggardly", "chinking", "kinky", "spice", "spick and span", "retardant", "fire retardant", "pitching", "dikes", "bundle",
    // near misses: one letter fewer than a stretched form would need, or another word altogether
    "con", "cons", "coin", "soon", "shut", "shirt", "sheet", "shot", "shoot", "fork", "duck", "luck", "puck", "buck", "funk", "fact", "beach", "batch", "birch", "bench", "peace", "piece", "count", "can't", "cant",
    // mild words are not on the list
    "hell", "damn", "crap", "ass", "butt", "sucks", "stupid", "idiot", "dumb", "wtf", "omg", "lol",
    // the game's own words, numbers, and ordinary swaps
    "Sendy", "Sendling", "Send It", "$SEND", "@send", "#42", "hoe the field", "a spooky cave", "the tit flew off", "prick your finger", "Pip the raccoon", "Moby Dick", "cock-a-doodle-doo", "pussycat", "1st", "2nd", "3 for 5",
    "h3llo", "l33t", "c0d3", "a55ets", "5h1p", "b00k", "w0w", "gr8", "100%", "$5", "sooo", "nooo", "yesss", "hiii", "coool", "gg!", "go!!", "nice!!!", "***", "!!!", "a*b", "f*n", "2*3", "cats",
  ];
  for (const s of ordinary) assert.equal(maskWords(s), s, `"${s}"`);
  assert.equal(maskWords(""), "");
  assert.equal(maskWords(null), "");
  // other languages and scripts pass as they are (the list is English only for now)
  for (const s of ["こんにちは", "привет всем", "¿qué tal?", "ça va très bien", "مرحبا", "😀🎉"]) assert.equal(maskWords(s), s);
});

test("word filter: a system dictionary's ordinary words pass (only the ones spelled on the list are masked)", { skip: !exists("/usr/share/dict/words") }, () => {
  const dict = readFileSync("/usr/share/dict/words", "utf8").split("\n").filter(Boolean);
  const wrong = dict.filter((w) => maskWords(w) !== w && !WORDS.has(w.toLowerCase()));
  assert.equal(wrong.length, 0, `${wrong.length} ordinary words were masked (the first has ${wrong[0]?.length} letters)`);
  assert.ok(dict.length > 50_000);
});

test("word filter: chat lines are masked where they are cleaned (cleanChat), after links and keys are; a long line is no slower than a short one's share", () => {
  const w = STEMS[0];
  assert.equal(cleanChat(`  ${w.toUpperCase()}  this,   see https://example.com/x  `), `${MASK} this, see [link]`);
  assert.equal(cleanChat("good game everyone"), "good game everyone");
  const long = Array.from({ length: 2000 }, (_, i) => (i % 7 ? "word" : w)).join(" ");
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 50; i++) maskWords(long);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 50;
  assert.ok(ms < 50, `a 2,000-word line took ${ms.toFixed(1)} ms`);
  // a line made to be slow (long runs of one letter, stars, signs) is not
  const nasty = `${"a".repeat(300)} ${"*".repeat(300)} ${"s!".repeat(150)} ${"f*".repeat(150)} ${"1".repeat(300)}`;
  const t1 = process.hrtime.bigint();
  maskWords(nasty);
  assert.ok(Number(process.hrtime.bigint() - t1) / 1e6 < 50);
});

test("word filter: the list never reaches a browser: nothing under game/public imports it", () => {
  // (server.mjs serves game/public only; meta/ is never served)
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) f === "vendor" || f === "node_modules" ? null : walk(p);
      else if (/\.(js|mjs|html)$/.test(f)) files.push(p);
    }
  };
  walk(path.join(GAME, "public", "js"));
  assert.ok(files.length > 100);
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /meta\/words\.mjs|meta\/wordfilter\.mjs|["'/]words\.mjs["']|wordfilter\.mjs/, `${path.relative(GAME, f)} imports the list`);
  }
});

function exists(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
