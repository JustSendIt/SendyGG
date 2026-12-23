// The first Sendling's present, reworked (the owner, 2026-12-05): one tap opens it, the opening itself is a show
// (shake, a glow building, the lid bursting, sparks, a sound hit, a camera punch), and a proper loading screen follows
// the real steps of picking the Sendling (the chain wrapping, opening and rolling the box, the looks coming down, each
// built in 3D) with mystery shapes shuffling and settling, then the reveal; slow and failed steps are said and retried,
// never a hang. The steps and the bar are plain data (pickplan.js); the rest is read from the sources.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PICK_STEPS, START_LEVELS, STEP_IDS, pickProgress, presentPick, rollRun, rollShare, rollWord, settleRun, shineOfLevel, stepOfBox, within } from "../../public/js/meta/sendlings/pickplan.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

test("the steps are the real ones, in order: wrap, open, the roll, the looks, the 3D builds", () => {
  assert.deepEqual(STEP_IDS, ["wrap", "open", "roll", "looks", "build"]);
  for (const s of PICK_STEPS) {
    assert.ok(s.weight > 0 && s.label && s.icon && s.hint, s.id);
    assert.ok(s.slowMs < s.giveUpMs, `${s.id}: slow before it gives up`);
    assert.ok(s.giveUpMs <= 120000, `${s.id}: gives up within two minutes (never a hang)`);
  }
});

test("the bar only moves with what really happened: 0 at the start, 100 at the end, never backwards", () => {
  assert.equal(pickProgress(0, 0), 0);
  assert.equal(pickProgress(STEP_IDS.length), 100);
  assert.equal(pickProgress("roll"), pickProgress(2));
  let last = -1;
  for (let k = 0; k <= STEP_IDS.length; k++)
    for (const f of [0, 0.25, 0.5, 1]) {
      const p = pickProgress(k, f);
      assert.ok(p >= last, `step ${k} at ${f}: ${p} after ${last}`);
      last = p;
    }
  assert.equal(pickProgress(1, 1), pickProgress(2, 0), "a step done is the next one at 0");
  assert.equal(pickProgress(2, 7), pickProgress(3, 0), "a share over 1 is the whole step");
  assert.equal(pickProgress(2, NaN), pickProgress(2, 0));
});

test("the present picks up from where the chain has the box", () => {
  assert.equal(stepOfBox(null, false), "wrap", "no box yet: claim the free one");
  assert.equal(stepOfBox(null, true), null, "the free one is gone: nothing to open");
  assert.equal(stepOfBox(1, true), "open");
  assert.equal(stepOfBox(2, true), "roll");
  assert.equal(stepOfBox(3, true), "looks");
  assert.equal(stepOfBox(4, true), null, "adopted already");
});

test("the roll goes by the block clock: the blocks get it to 85%, the settle landing does the rest", () => {
  assert.deepEqual(rollShare({ commit: 100, from: 102, now: 100 }), { frac: 0, left: 2 });
  assert.deepEqual(rollShare({ commit: 100, from: 102, now: 101 }), { frac: 0.425, left: 1 });
  assert.deepEqual(rollShare({ commit: 100, from: 102, now: 102 }), { frac: 0.85, left: 0 });
  assert.deepEqual(rollShare({ commit: 100, from: 102, now: 140 }), { frac: 0.85, left: 0 });
  assert.deepEqual(rollShare({ commit: 100n, from: 102n, now: 101 }), { frac: 0.425, left: 1 }, "bigints off the chain");
  assert.deepEqual(rollShare({ commit: 0, from: 0, now: 5 }), { frac: 0, left: null }, "no settle block (not opening): no guess");
});

test("the present picks the shiniest on offer, the first of equals", () => {
  const box = [300, 455, 520, 410, 520].map((shine, i) => ({ c: { shine: BigInt(shine), choice: i }, i }));
  assert.equal(presentPick(box), 2);
  assert.equal(presentPick([box[3]]), 0, "a box that gives one: that one");
  assert.equal(presentPick([]), -1);
});

test("the settling shuffle lights the cards ever slower and lands on the pick", () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const run = settleRun(3, 10, 12, rand);
  assert.equal(run.length, 12);
  assert.equal(run.at(-1).k, 3);
  for (let i = 1; i < run.length; i++) {
    assert.notEqual(run[i].k, run[i - 1].k, "never the same card twice running");
    assert.ok(run[i].ms >= run[i - 1].ms, "each hop held longer than the last");
  }
  assert.ok(run.every((r) => r.k >= 0 && r.k < 10));
  assert.deepEqual(settleRun(0, 1, 1), [{ k: 0, ms: 360 }]);
  assert.deepEqual(settleRun(-1, 10), []);
});

test("a step that doesn't answer gives up (the move keeps going: a retry waits for it)", async () => {
  assert.equal(await within(Promise.resolve(5), 50), 5);
  await assert.rejects(within(new Promise(() => {}), 20), (e) => e.slow === true);
  await assert.rejects(within(Promise.reject(new Error("no")), 50), /no/);
});

test("one tap opens it: no taps to count, the charge then the burst with its flash, punch, sparks and sound", () => {
  const p = src("public/js/meta/sendlings/present.js");
  assert.doesNotMatch(p, /\bTAPS\b|taps\+\+/, "no three-tap ritual");
  assert.match(p, /present\.onclick = \(\) => openUp\(\);/);
  const open = p.slice(p.indexOf("async function openUp"), p.indexOf("// --- 2."));
  for (const bit of ['SFX.play("gift-charge")', 'classList.add("charge")', 'classList.add("burst")', 'SFX.play("gift-burst")', 'flash.classList.add("on")', "punch()", "sparks.burst("]) assert.ok(open.includes(bit), `the opening has ${bit}`);
  assert.ok(open.indexOf('classList.add("charge")') < open.indexOf('classList.add("burst")'), "the glow builds before the lid goes");
  const css = src("public/css/launch.css");
  for (const sel of [".fs-box.charge {", ".fs-box.charge .fs-glow", ".fs-box.burst .fs-lid", ".fs-cam.punch", ".fs-flash.on", ".fs-sparks"]) assert.ok(css.includes(sel), `launch.css styles ${sel}`);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.fs-present \*/);
});

test("the one tap is the present's: a card already up (a new Send ID's) closes first; the box opens on the chain at the tap", () => {
  const p = src("public/js/meta/sendlings/present.js");
  assert.match(p, /while \(alive && stage === "wrap" && document\.querySelector\("\.fx-reveal"\)\) await sleep/, "the box drops in once the Send ID card is closed");
  assert.ok(p.indexOf("await tap;") > 0 && p.indexOf("await tap;") < p.indexOf('step("open"'), "the opening is sent at the tap, not before (the loader follows it)");
  assert.match(p, /toStage\("burst"\);\s*tapped\(\);/);
  assert.ok(p.indexOf('step("wrap"') < p.indexOf("await tap;"), "the wrapping (the claim) goes while the box drops in");
  for (const call of ["C.claimStarter(QUIET)", "C.openBox(id, QUIET)", "C.settleBox(id, QUIET)"]) assert.ok(p.includes(call), `${call}: the loader shows it, no toast of its own`);
  const act = src("public/js/game.js");
  assert.match(act, /if \(!o\.quiet\) \{\s*SFX\.play\(o\.sound \?\? "success"\);\s*toast\(/, "act()'s quiet skips only the success toast and chime");
  assert.match(src("public/js/meta/sendlings/chain.js"), /export const claimStarter = \(o\) => go\([^\n]*, o\);/);
});

test("the world holds its last frame under the present (opaque: nothing to draw)", () => {
  assert.match(src("public/js/meta/world.js"), /if \(Menu\.isOpen\(\) \|\| panelIsOpen\(\) \|\| document\.documentElement\.classList\.contains\("on-present"\)\) \{/);
  assert.match(src("public/js/meta/sendlings/present.js"), /document\.documentElement\.classList\.add\("on-present"\)/);
  assert.match(src("public/css/launch.css"), /\.fs-sky \{ position: fixed; inset: 0; z-index: -1; background: radial-gradient\([^;]*#070806 100%\); \}/, "the sky is opaque");
});

test("the loader is the real steps: its bar is pickProgress of the step running, the roll counts blocks, the builds count pictures", () => {
  const p = src("public/js/meta/sendlings/present.js");
  assert.match(p, /pickProgress\(S\.at, S\.frac\)/, "the bar from the step running and its share, nothing else");
  assert.doesNotMatch(p, /setInterval\([^)]*(?:pct|frac|progress)/i, "no timer moves the bar");
  assert.match(p, /rollShare\(\{ commit: info\.commitBlock, from: info\.settleFrom, now \}\)/);
  assert.match(p, /built \/ total/);
  for (const id of STEP_IDS) assert.match(p, new RegExp(`step\\("${id}", live`), `step ${id} is run`);
  assert.match(p, /role: "progressbar"/);
  assert.match(p, /↻ Try again/, "a stuck step offers a retry");
  assert.match(p, /const once = \(k, f\) => \(inflight\[k\] \?\?=/, "a retry never sends a move twice");
  assert.match(p, /const again = k < S\.at;/, "a retry's re-reads of steps already done never take the bar back");
  assert.match(p, /if \(live\(\) && !again\) \{\s*Object\.assign\(S, \{ at: k, frac: k === S\.at \? S\.frac : 0,/);
  assert.match(p, /settleRun\(pickK/, "the shuffle settles on the present's pick");
  assert.match(p, /presentPick\(offered\)/);
});

test("every sound the present plays is one sfx.js knows", () => {
  const p = src("public/js/meta/sendlings/present.js");
  const known = new Set([...src("public/js/sfx.js").matchAll(/^  ([a-z]+): \(/gm), ...src("public/js/engine/audio/palette.js").matchAll(/^    "?([a-z-]+)"?: \(/gm)].map((m) => m[1]));
  const used = [...p.matchAll(/SFX\.play\("([a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 8);
  for (const name of used) assert.ok(known.has(name), `SFX "${name}" exists`);
});

test("the present's colours: green, black and white, pink only as the odd spark", () => {
  const css = src("public/css/launch.css");
  const part = css.slice(0, css.indexOf("/* --- the launch pad"));
  assert.doesNotMatch(part, /#ff2bd6|magenta|rgba\(255, 43, 214/i, "no pink in the present's own styles");
  const p = src("public/js/meta/sendlings/present.js");
  assert.equal((p.match(/#ff2bd6/g) ?? []).length, 1, "pink: one accent colour among the sparks");
  assert.match(p, /Math\.random\(\) < 0\.07 \? "#ff2bd6"/, "about one spark in fourteen");
});

// The owner, 2026-12-05: "when a new user opens a present make sure to show all the stats of the sendling" (the start
// level with its 1–10 roll made exciting, base rarity (Shine), every skill with its value, Frenship from 0; the element
// and the elemental gear tier to slot in when they come). "Pat" is "play" now and its score "Frenship".
test("the start level roll: 1–10, landing on the level, its word and sound by the stake bands, base Shine 300 + 30 × level", () => {
  assert.equal(START_LEVELS, 10);
  assert.equal(shineOfLevel(1), 330);
  assert.equal(shineOfLevel(10), 600);
  for (let l = 1; l <= 10; l++) {
    const run = rollRun(l);
    assert.equal(run.at(-1).level, l, `the roll lands on ${l}`);
    assert.ok(run.every((r) => r.level >= 1 && r.level <= 10));
    assert.ok(run.length >= 10, "a roll long enough to feel");
  }
  assert.deepEqual([1, 4, 5, 7, 8, 9, 10].map((l) => rollWord(l).sound), ["success", "success", "powerup", "powerup", "rare", "rare", "achievement"]);
  assert.equal(rollWord(10).word, "A perfect 10!");
  assert.ok(rollWord(9).big && !rollWord(7).big);
});

test("the reveal shows all of the new Sendling's stats: the level roll, base Shine, Frenship, every skill; element and gear slot in", () => {
  const card = src("public/js/meta/sendlings/statcard.js");
  assert.match(card, /import \{ SKILLS, skillsEl \} from "\.\/stats\.js";/, "the thirteen skills as stats.js draws them everywhere");
  assert.match(card, /Skills · all \$\{SKILLS\.length\}/);
  assert.match(card, /h\("small", "Frenship"\)/);
  assert.match(card, /s\.frenship \?\? s\.pats/, "Frenship from the chain (0 for a new one)");
  assert.match(card, /"Base Shine"/);
  assert.match(card, /rollRun\(level\)/, "the roll runs along the ten pips to the level");
  assert.match(card, /import \{ ELEMENTS, gearTitle \} from "\.\/elements\.js";/, "its element by name and icon, never its number");
  assert.match(card, /if \(s\.element == null \|\| !E\) return null;/, "no element row on a world without the elements module");
  assert.match(card, /h\("i", \{ "aria-hidden": "true" \}, E\.icon\),\s*h\("small", `\$\{s\.elementName \|\| E\.name\} Sendling`\),\s*h\("b", gearTitle\(s\.element, tier\)\),/, "the element's icon and name, and the gear it shows");
  assert.match(card, /skillsEl\(\{ \.\.\.s,/, "skills with what its gear adds (gearBoosts)");
  for (const f of [card, src("public/js/meta/sendlings/present.js")]) assert.doesNotMatch(f.replace(/\bpats\b/g, ""), /friendship|pat point|\bpat\b/i, "Frenship and play: never friendship or pats in what the present says");
  const p = src("public/js/meta/sendlings/present.js");
  assert.match(p, /Promise\.all\(\[looksData\(\), C\.choicesOf\(id\), choiceLevels\(id\), /, "the ten start levels come down with their looks (the loader's real step)");
  assert.match(p, /within\(statsOf\(id\), 8000\)/, "the adopted Sendling's own stats, never a wait without end");
  assert.match(p, /skills: Array\(13\)\.fill\(10\), boosts: Array\(13\)\.fill\(0\), pats: 0/, "what the box said, if that read doesn't answer");
  assert.match(p, /h\("b\.fs-lv"/, "each of the ten shows its start level");
  assert.match(p, /C\.hasElements\(\) \? C\.elementChoicesOf\(id\)/, "and its element, read with the looks on a world with the elements module");
  assert.match(p, /element: S\.elements\[n\(c\.choice\)\], gear: 0, style: 0/, "each choice drawn with its element's plain base gear");
  const css = src("public/css/launch.css");
  for (const sel of [".fs-stats {", ".fs-pip.on {", ".fs-roll.landed .fs-roll-num", ".fs-cand .fs-lv {", '.fs-cam[data-stage="reveal"] .fs-turn']) assert.ok(css.includes(sel), `launch.css styles ${sel}`);
});
