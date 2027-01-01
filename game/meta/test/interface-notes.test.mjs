// The December 8 interface notes, kept fixed (the owner, 2026-12-13: "fix every issue to the fullest extent"): nothing lies
// over a panel's words, no label is cut, the keyboard's ring shows, the shell is off the old purple ink, dates read one way.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { moreName } from "../../public/js/morebelow.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const read = (f) => readFileSync(path.join(PUB, f), "utf8");
const walk = (dir, end, out = []) => {
  for (const n of readdirSync(dir)) {
    if (n === "vendor" || n === "node_modules") continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p, end, out);
    else if (n.endsWith(end)) out.push(p);
  }
  return out;
};

test("More below names the next part whole, its last part, or nothing: never a cut word", () => {
  assert.equal(moreName("🎯 Today's quests"), "Today's quests");
  assert.equal(moreName("Sendy Universe: The Ascension"), "The Ascension");
  assert.equal(moreName("  A very long heading that fits nowhere at all  "), "");
  assert.equal(moreName(null), "");
  for (const t of ["Wardrobe & colors", "Sendy Universe: The Ascension", "x".repeat(80)]) assert.ok(moreName(t).length <= 24);
  assert.doesNotMatch(read("js/morebelow.js"), /text-overflow: ellipsis/);
  assert.match(read("js/morebelow.js"), /body:has\(> #toast-zone > \*\) > \.more-below \{ visibility: hidden; \}/, "a message at the same edge comes first");
});

test("Sendy and Support step aside for a sheet, a panel, the Menu and an invite, on every screen size", () => {
  const css = read("css/support.css");
  const at = css.indexOf("body:has(.meta-sheet.open, .meta-menu.open, .sheet.open, .inv-pick, .lp-guide) .sg-root:not(.open) { display: none; }");
  assert.ok(at > 0, "the rule");
  const before = css.slice(0, at);
  assert.equal(before.split("{").length, before.split("}").length, "it sits outside any @media");
});

test("a guest's name on My Send ID and the pad's sports are never cut off", () => {
  assert.doesNotMatch(read("css/meta-social.css").match(/^\.meta-me-name \{[^}]*\}/m)[0], /ellipsis|nowrap/);
  for (const m of read("css/launch.css").match(/^.*\.lp-sport b? ?\{[^}]*\}/gm)) assert.doesNotMatch(m, /overflow: hidden|ellipsis/, m);
});

test("no focus ring is taken away without one in its place", () => {
  for (const f of ["css/launch.css", "css/rh-directory.css"]) for (const l of read(f).split("\n")) if (/focus-visible/.test(l)) assert.doesNotMatch(l, /outline: none/, `${f}: ${l.slice(0, 90)}`);
});

test("the shell's panels are off the old purple ink", () => {
  const OLD = /#(efe3ff|160c22|f4ecff|a99cc8|2d1a52|120a26|4b2a86|1d1040|4a2a86|0c0620|3a2a6a|e8dcff|7a62c8|cfc4ea|2a1550|0b0620|120c22|140b2a|cfc4e8|b9b0cf|8d84a8|3a3360|261b3a|2a1830)\b/i;
  for (const f of ["css/meta-social.css", "css/meta.css", "css/engine.css", "css/meta-sendlings.css", "css/meta-party.css", "css/capture.css", "css/launch.css"]) assert.doesNotMatch(read(f), OLD, f);
});

test("numbers and dates read one way for everyone (American English, as the words are)", () => {
  const loose = [];
  for (const p of [...walk(path.join(PUB, "js"), ".js"), ...walk(path.join(PUB, "realm"), ".js")]) {
    const s = readFileSync(p, "utf8");
    for (const m of s.matchAll(/\.toLocale(?:String|DateString|TimeString)\((?:undefined\b|\))/g)) loose.push(`${path.relative(PUB, p)}:${s.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(loose, []);
});

test("what's kept of chat is said as it is", () => {
  for (const s of [read("js/engine/about-content.js"), read("../meta/npcs.json")]) assert.doesNotMatch(s, /never written to disk/);
});

test("every page keeps still for a player who asked for less motion", () => {
  const still = /@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/;
  for (const f of ["css/game.css", "css/golf.css", "realm/realm.css"]) assert.match(read(f), still, f);
  assert.match(read("css/support.css"), /reduce\) \{ \.sg-root \*, \.sb-page \* \{ animation: none !important; transition: none !important; \} \}/); // (its own pages: body.sb-page)
  for (const p of walk(PUB, "index.html")) {
    const rel = path.relative(PUB, p);
    if (/^(dev|vendor)\//.test(rel)) continue;
    assert.match(readFileSync(p, "utf8"), /css\/(game|golf|support)\.css|\/realm\/realm\.css/, `${rel} loads one of them`);
  }
});

test("the Menu's search: every result says its whole line, in a row as tall as its words", () => {
  const css = readFileSync(new URL("../../public/css/meta.css", import.meta.url), "utf8");
  const rule = (sel) => css.split("\n").find((l) => l.startsWith(`${sel} {`)) ?? "";
  assert.match(rule(".meta-results"), /grid-template-columns: minmax\(0, 1fr\); grid-auto-rows: max-content;/, "rows grow with their text, never wider than the Menu");
  assert.doesNotMatch(rule(".meta-result-txt small"), /ellipsis|nowrap/, "never cut off with …");
});
