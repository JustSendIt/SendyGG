// The shell's interface fixes (the interface audit, 2026-12-08): the pure pieces behind them.
//   keepfocus.js   a redraw gives focus and scroll back (the HUD is rebuilt on a timer and after every action)
//   pagetitle.js   every route has its own page title
//   dayclock.js    one day for everything daily (the server's, UTC) and one way to say when it turns over
//   nextgoal.js    the one next goal, in a fixed order
//   guest-words.js one way in for a guest: the same words on every sign-up button
// and three rules read from the source: the daily quests are things to do in Sendy Universe with a Go each, at least
// three of them need no account, and a guest is never sent to "the ID Office: one transaction".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FOCUSABLE, focusMark, keepScroll, refocus } from "../../public/js/engine/keepfocus.js";
import { SITE, titleFor } from "../../public/js/engine/pagetitle.js";
import { DAY_MS, dayBefore, dayOf, leftWords, nextReset, resetWords } from "../../public/js/engine/dayclock.js";
import { goalLine, pickGoal } from "../../public/js/engine/nextgoal.js";
import { SIGN_UP, SIGN_UP_LABEL, guestLine } from "../../public/js/engine/guest-words.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const read = (f) => readFileSync(path.join(PUBLIC, f), "utf8");

// --- a stand-in DOM, as small as keepfocus.js needs --------------------------------------------------------------
function fakeDoc() {
  const doc = { activeElement: null, body: { id: "body" } };
  const el = (tag, { id = "", cls = [], disabled = false, value } = {}) => {
    const e = {
      tagName: tag.toUpperCase(), id, classList: cls, disabled, value, kids: [], scrollTop: 0, scrollLeft: 0,
      focus() { doc.activeElement = e; },
      contains: (x) => x === e || e.kids.some((k) => k.contains(x)),
      querySelectorAll: () => e.kids.flatMap((k) => [k, ...k.querySelectorAll()]),
      querySelector: (sel) => e.querySelectorAll().find((k) => (sel.startsWith(".") ? k.classList.includes(sel.slice(1)) : k.tagName === sel.toUpperCase())) ?? null,
      setSelectionRange(a, b) { (e.selectionStart = a), (e.selectionEnd = b); },
    };
    return e;
  };
  return { doc, el };
}

test("keepfocus: the control that had focus has it again after its nodes are replaced", () => {
  const { doc, el } = fakeDoc();
  const hud = el("div");
  const build = () => [el("button", { cls: ["hud-me"] }), el("button", { cls: ["hud-pill"] }), el("button", { cls: ["hud-pill", "hud-streak"] }), el("button", { cls: ["hud-pill"] }), el("button", { id: "hud-go" })];
  hud.kids = build();
  hud.kids[3].focus(); // the second plain pill
  const mark = focusMark(hud, doc);
  assert.deepEqual(mark, { kind: "BUTTON.hud-pill.", nth: 1 });
  hud.kids = build(); // the redraw: all new nodes
  doc.activeElement = doc.body;
  assert.equal(refocus(hud, mark), hud.kids[3], "the same pill, in the new nodes");
  assert.equal(doc.activeElement, hud.kids[3]);
  // by id when it has one
  hud.kids[4].focus();
  const byId = focusMark(hud, doc);
  hud.kids = build();
  assert.equal(refocus(hud, byId), hud.kids[4]);
});

test("keepfocus: nothing is focused when the control is gone or disabled, and nothing outside the root is touched", () => {
  const { doc, el } = fakeDoc();
  const hud = el("div"), other = el("button", { cls: ["elsewhere"] });
  hud.kids = [el("button", { cls: ["a"] }), el("button", { cls: ["b"] })];
  other.focus();
  assert.equal(focusMark(hud, doc), null, "focus outside the root: no mark");
  hud.kids[1].focus();
  const mark = focusMark(hud, doc);
  hud.kids = [el("button", { cls: ["a"] })]; // "b" is gone
  doc.activeElement = doc.body;
  assert.equal(refocus(hud, mark), null, "never a neighbour");
  assert.equal(doc.activeElement, doc.body);
  hud.kids = [el("button", { cls: ["a"] }), el("button", { cls: ["b"], disabled: true })];
  assert.equal(refocus(hud, mark), null, "a disabled control is not focused");
  assert.equal(refocus(hud, null), null);
  assert.match(FOCUSABLE, /button/);
});

test("keepfocus: a text field keeps its caret, and scrollers keep their place", () => {
  const { doc, el } = fakeDoc();
  const root = el("div");
  const field = () => Object.assign(el("input", { cls: ["name"], value: "Sendy" }), { selectionStart: 2, selectionEnd: 4 });
  root.kids = [field(), el("div", { cls: ["hud-menu"] })];
  root.kids[0].focus();
  root.kids[1].scrollLeft = 120;
  root.scrollTop = 40;
  const mark = focusMark(root, doc), scroll = keepScroll(root, [".hud-menu"]);
  root.kids = [Object.assign(el("input", { cls: ["name"], value: "Sendy" }), { selectionStart: 0, selectionEnd: 0 }), el("div", { cls: ["hud-menu"] })];
  root.scrollTop = 0;
  scroll();
  const to = refocus(root, mark);
  assert.deepEqual([to.selectionStart, to.selectionEnd], [2, 4]);
  assert.equal(root.kids[1].scrollLeft, 120);
  assert.equal(root.scrollTop, 40);
});

test("page titles: every route names where you are, then the game", () => {
  const names = { place: (id) => ({ ledger: "The Ledger Bank" })[id], land: (id) => ({ citadel: "The Sendlands" })[id] };
  assert.equal(SITE, "Sendy Universe");
  assert.equal(titleFor({ head: "loc", rest: ["ledger"], names }), "The Ledger Bank · Sendy Universe");
  assert.equal(titleFor({ head: "about", rest: [], names }), "About · Sendy Universe");
  assert.equal(titleFor({ head: "about", rest: ["paper"], names }), "White paper · Sendy Universe");
  assert.equal(titleFor({ head: "launch", names }), "Launch pad · Sendy Universe");
  assert.equal(titleFor({ head: "map", names }), "Map · Sendy Universe");
  assert.equal(titleFor({ head: "world", land: "citadel", names }), "The Sendlands · Sendy Universe");
  assert.equal(titleFor({ head: "world", names }), "Sendy Universe", "the world itself is the game's own name");
  assert.equal(titleFor({ head: "loc", rest: ["nowhere"], names }), "Sendy Universe", "an unknown place never shows its key");
  // every page shell outside the app carries a title of the same shape
  for (const f of ["sendgolf/index.html", "sendracing/index.html", "sendskiing/index.html", "sendsurfing/index.html", "sendclimbing/index.html", "sendtournaments/index.html", "sendsports/index.html", "realm/index.html", "realm/world3d/index.html", "realm/sea3d/index.html"]) {
    assert.match(read(f), /<title>[^<]+ · Sendy Universe<\/title>/, f);
  }
});

test("the day: the server's (UTC), with one way to say when it turns over", () => {
  const t = Date.parse("2026-12-09T02:10:00Z"); // 9:10 PM Eastern on Dec 8
  assert.equal(dayOf(t), "2026-12-09");
  assert.equal(dayBefore("2026-03-01"), "2026-02-28");
  assert.equal(dayBefore("2027-01-01"), "2026-12-31");
  assert.equal(nextReset(t), Date.parse("2026-12-10T00:00:00Z"));
  assert.equal(nextReset(Date.parse("2026-12-09T00:00:00Z")) - Date.parse("2026-12-09T00:00:00Z"), DAY_MS);
  assert.equal(leftWords(5 * 3_600_000 + 12 * 60_000), "5 h 12 min");
  assert.equal(leftWords(3 * 3_600_000), "3 h");
  assert.equal(leftWords(61_000), "2 min");
  assert.equal(leftWords(20_000), "1 min");
  assert.equal(leftWords(0), "under a minute");
  assert.equal(resetWords(t, { locale: "en-US", timeZone: "America/New_York" }), "New day in 21 h 50 min (7:00 PM your time)");
});

test("the dailies keep the server's day: state.js, and every screen says the reset the same way", () => {
  const state = read("js/state.js");
  assert.match(state, /export const today = \(\) => dayOf\(\);/, "the page's day is engine/dayclock.js dayOf");
  assert.doesNotMatch(state, /getFullYear\(\)|getDate\(\)/, "no device-calendar day left in state.js");
  assert.match(state, /P\.streak\.clock = "utc"/, "a check-in marks the save as on the new clock");
  assert.match(read("js/engine/hud.js"), /resetWords\(\)/);
  assert.match(read("js/meta/fun/panels.js"), /resetWords\(\)/);
  assert.doesNotMatch(read("js/meta/fun/panels.js"), /per UTC day/);
  assert.doesNotMatch(read("js/engine/hud.js"), /real calendar day/);
});

test("the next goal: one thing at a time, in a fixed order, changing no number", () => {
  const quests = [{ text: "Talk to 2 of the characters", progress: 1, target: 2, xp: 60, done: false }];
  assert.equal(pickGoal({ guest: true, quests }).kind, "quest", "a guest plays first");
  assert.equal(pickGoal({ guest: true, quests: [{ ...quests[0], done: true }] }).kind, "signup", "then is asked to sign up");
  assert.equal(pickGoal({ checkedIn: false, streakNext: 4, checkInXp: 60, quests, unclaimed: 2 }).kind, "checkin");
  assert.equal(pickGoal({ quests, unclaimed: 2 }).kind, "pass");
  assert.equal(pickGoal({ quests }).kind, "quest");
  assert.equal(pickGoal({ level: 7, xpLeft: 340.2 }).kind, "level");
  assert.equal(pickGoal({ level: 7, xpLeft: null }), null);
  assert.equal(goalLine(pickGoal({ quests })), "🎯 Talk to 2 of the characters (1/2) · +60 XP");
  assert.equal(goalLine(pickGoal({ checkedIn: false, streakNext: 4, checkInXp: 60 })), "🔥 Check in: day 4 of your streak · +60 XP");
  assert.equal(goalLine(pickGoal({ unclaimed: 1 })), "⚒️ Claim 1 pass reward");
  assert.equal(goalLine(pickGoal({ level: 7, xpLeft: 340.2 })), "⭐ Level 8 in 341 XP");
  assert.equal(goalLine(null), "");
});

// QUEST_POOL, read from the source (state.js imports the page's pieces, so it is not imported here)
const pool = [...read("js/state.js").matchAll(/^  \{ id: "(\w+)", text: "([^"]+)", key: "([\w-]+)", target: (\d+), xp: (\d+)(, guest: true)?(?:, go: (\{[^}]+\}))?(?:, needs: \[([^\]]*)\])? \},$/gm)].map((m) => ({
  id: m[1], text: m[2], key: m[3], target: Number(m[4]), xp: Number(m[5]), guest: Boolean(m[6]), go: m[7] ?? null, needs: m[8] ?? null,
}));

test("daily quests: things to do in Sendy Universe, each with somewhere to Go, three or more a guest can finish", () => {
  assert.ok(pool.length >= 15, `the pool was read (${pool.length})`);
  for (const q of pool) {
    assert.ok(q.go || q.needs, `${q.id}: a Go (its own, or the place its module lives at)`);
    assert.ok(q.xp >= 25 && q.xp <= 70, `${q.id}: the reward is the size it always was (${q.xp})`);
    assert.doesNotMatch(q.text, /diamond cut|loupe|Rug Raid|contract error|time machine|liquidity|veSEND|gauge/i, `${q.id}: plain words`);
    if (q.guest) assert.equal(q.needs, null, `${q.id}: a guest's quest needs no module`);
  }
  for (const old of ["loupe", "cut", "raid", "error", "time"]) assert.ok(!pool.some((q) => q.id === old), `the old diamond task "${old}" is gone`);
  const guest = pool.filter((q) => q.guest);
  assert.ok(guest.length >= 3, `a guest can finish at least three (${guest.length})`);
  // each guest quest's key is told to the page by the piece that does it (engine/did.js), or by the route (main.js)
  const src = ["js/meta/social/talk.js", "js/meta/social/emotes.js", "js/capture.js", "js/meta/menu.js", "js/main.js", "js/engine/about.js"].map(read).join("\n");
  for (const q of guest) assert.ok(src.includes(`did("${q.key}"`), `${q.id}: something calls did("${q.key}")`);
  // and the Journal draws a Go on each row
  assert.match(read("js/engine/hud.js"), /quest-go/);
  // two of a day's three come from the world's own (no building needed): a new Send ID never draws three building tasks
  const draw = read("js/state.js").match(/export function dailyQuests\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(draw, /const world = pool\.filter\(\(q\) => q\.guest\);/);
  assert.match(draw, /filter\(\(q\) => QUEST\[q\.id\]\.guest\)\.length < 2 \? world : pool/);
  // (the same draw, run here over the pool as read: every day of a year has two or more of them)
  const hash = (str) => { let x = 2166136261; for (const c of str) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
  for (let d = 0; d < 365; d++) {
    const left = [...pool], got = [];
    let seed = hash("day" + d);
    while (got.length < 3 && left.length) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
      const world = left.filter((q) => q.guest);
      const from = world.length && got.filter((q) => q.guest).length < 2 ? world : left;
      const q = from[seed % from.length];
      left.splice(left.indexOf(q), 1);
      got.push(q);
    }
    assert.ok(got.filter((q) => q.guest).length >= 2 && new Set(got.map((q) => q.id)).size === 3, `day ${d}: ${got.map((q) => q.id)}`);
  }
});

test("one way in for a guest: the same words everywhere, never the ID Office's one transaction", () => {
  assert.equal(SIGN_UP, "Sign in with SendRH.com");
  assert.equal(SIGN_UP_LABEL, "🔗 Sign in with SendRH.com");
  assert.match(guestLine(), /^You're exploring as a guest\. Sign in with SendRH\.com \(free\)/);
  const SKIP = new Set(["vendor", "models", "media", "fonts", "img", "dev"]);
  // files other sessions own, each with an old label still in it on 2026-12-08 (interface-fixes.md lists them): take a
  // file off this list once its label is the one label
  const THEIRS = new Set(["js/engine/title.js", "js/meta/sendlings/launch.js"]);
  const bad = [];
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) SKIP.has(e.name) || walk(p);
      else if (/\.js$/.test(e.name) && !THEIRS.has(path.relative(PUBLIC, p))) {
        const text = readFileSync(p, "utf8");
        for (const m of text.matchAll(/"[^"\n]*\b(Sign up for my Sendling|Create your Send ID|one transaction at the ID Office)\b[^"\n]*"/g)) bad.push(`${path.relative(PUBLIC, p)}: ${m[1]}`);
        // a sign-up button's label is the one label
        for (const m of text.matchAll(/"🆔 Sign up(?! free)[^"\n]*"/g)) bad.push(`${path.relative(PUBLIC, p)}: ${m[0]}`);
      }
    }
  })(path.join(PUBLIC, "js"));
  assert.deepEqual(bad, []);
});

test("the owner's names (2026-12-08): the Starter Pass, Sendy Universe for the whole game, a player with no name is Sender", () => {
  // (engine/title.js, engine/home.js and meta/sendlings/launch.js are the launch pad's: interface-fixes.md has their strings)
  const shell = ["js/engine/hud.js", "js/engine/about.js", "js/engine/about-content.js", "js/engine/about-tour.js", "js/engine/meta.js", "js/meta/menu.js", "js/meta/icons.js", "js/game.js", "js/state.js"];
  for (const f of shell) {
    const text = read(f);
    assert.doesNotMatch(text, /["`][^"`\n]*Forge Pass/, `${f}: the pass is the Starter Pass`);
    assert.doesNotMatch(text, /\b(the|whole) realm\b/, `${f}: the whole game is Sendy Universe (the Kingdom Realm is the land)`);
    if (f !== "js/state.js") assert.doesNotMatch(text, /Forgemaster/, `${f}: a player with no name is Sender`);
  }
  assert.match(read("js/state.js"), /export const DEFAULT_NAME = "Sender";/);
  assert.match(read("js/state.js"), /if \(P\.name === OLD_DEFAULT_NAME\) P\.name = DEFAULT_NAME;/, "a save holding the old default reads as the new one");
  assert.match(read("js/meta/menu.js"), /label: "Starter Pass", keys: "starter pass forge pass /, "the old name still finds it in the Menu's search");
  assert.match(read("js/engine/hud.js"), /title: "Starter Pass"/);
});

test("the minimap tells a verified player from a guest by shape as well as colour, with a key", () => {
  const hud3d = read("js/meta/hud3d.js");
  assert.match(hud3d, /a verified player wears a ring as well as the green/);
  assert.match(hud3d, /meta-minimap-key/);
  assert.match(hud3d, /On it: /, "the map's own label counts who is on it");
  assert.match(read("js/meta/menu.js"), /function mapKey\(\)/, "the Menu's Places tab carries the whole key (a phone reads it there)");
  const css = read("css/meta.css");
  for (const mark of ["verified", "npc", "place", "home"]) assert.match(css, new RegExp(`\\.meta-minimap-mark-${mark}\\b`), mark);
  // a phone: the key comes up on a tap of the ? at the map's corner, and goes by itself
  assert.match(hud3d, /el\("button", "meta-minimap-keybtn", "\?"\)/);
  assert.match(hud3d, /keyTimer = setTimeout\(\(\) => showKey\(false\), 6000\)/);
  assert.match(css, /\.meta-minimap-wrap\.key-on > \.meta-minimap-key:not\(\[hidden\]\) \{ display: flex;/);
  assert.match(css, /\.meta-minimap-keybtn::before \{ content: ""; position: absolute; inset: -9px; \}/, "44 px to press");
});

test("what the first look in a page caught (2026-12-08): the hub's picked list shows, a narrow chat card opens on the chat, a folded goal keeps its icon", () => {
  const kit = read("css/kit.css");
  // (the rule that shows the picked list must outweigh the one that hides them all: under 1280 px the hub was empty)
  assert.match(kit, /\.kit-hub:not\(\.is-admin\)\[data-sec="mine"\] > \.kit-hub-sec\[data-sec="mine"\]/);
  assert.doesNotMatch(kit, /\n\s*\.kit-hub\[data-sec="mine"\] > \[data-sec="mine"\]/);
  assert.match(read("js/meta/social/panels.js"), /socPane \?\?= w\.guest \|\| w\.readOnly \? "people" : "chat";/);
  assert.match(read("js/engine/hud.js"), /"data-icon": icon, onclick: onObjectiveTap/);
  assert.match(read("css/engine.css"), /\.hud-obj-min > \.hud-obj-txt\[data-icon\]::before \{ content: attr\(data-icon\); \}/);
});

test("the chat's day budget comes back at the day's turn, said in the player's own time", () => {
  const chat = read("js/meta/social/chat.js");
  assert.match(chat, /if \(m\.code === "budget"\) text = `That's today's chat used up: it comes back at \$\{clockWords\(nextReset\(\)\)\} your time\.`;/);
});

test("both guest pills in the HUD read \"Sign up\" on a narrow phone (the whole words ran under the shard pill at 390 px)", () => {
  // the world's is the power meter's, the 2D pages' is the SendRH chip's: one rule hides " free" for both
  for (const f of ["js/meta/power.js", "js/sendrh/shell.js"]) assert.match(read(f), /"aria-label": "Sign up free", onclick: signUp \}, "🆔 ", h\("b", "Sign up", h\("span\.rh-chip-free", " free"\)\)\)/, f);
  assert.match(read("css/sendrh.css"), /@media \(max-width: 480px\) \{ \.rh-chip-free \{ display: none; \} \}/);
});

test("the chat card's one-view rules leave the moderators' lessons and reports screens alone", () => {
  const css = read("css/meta-social.css");
  // those screens are ".meta-soc.meta-lessons" lists: a rule on every .meta-soc body would stop them scrolling
  assert.doesNotMatch(css, /\.meta-sheet-body:has\(> \.meta-soc\)|\.meta-sheet-body > \.meta-soc \{/);
  assert.match(css, /\.meta-sheet-body:has\(> \.meta-soc-tabbed\) \{ overflow: hidden;/);
  assert.match(read("js/meta/social/panels.js"), /h\("div\.meta-soc\.meta-soc-tabbed", tabBar,/);
  for (const f of ["js/meta/social/lessons.js", "js/meta/social/reports.js"]) assert.doesNotMatch(read(f), /meta-soc-tabbed/, f);
});

test("a phone's top row never overlaps: the purse counts at its real width when the row decides what fits", () => {
  const css = read("css/engine.css");
  // (as flex: 1 it counted as nothing, the folded strip stayed on the row, and the shards slid under the guest pill)
  const at = css.indexOf("@media (max-width: 760px) { .hud-purse { flex: 1 0 auto; } }");
  assert.ok(at > 0, "the purse keeps its width");
  assert.ok(at > css.indexOf(".hud-purse { flex: 1; flex-wrap: nowrap;"), "after the rule it corrects, so it wins");
  assert.match(css, /@media \(max-width: 400px\) \{\n  \.hud \{ column-gap: 0\.3rem; \}/);
});

test("the worlds hub is one view under the HUD, whichever page was opened before it", () => {
  const kit = read("css/kit.css"), about = read("css/about.css");
  // (about.css loads only once About has been opened: its "own screen" rules must not reach the hub, which shares the
  // view's name and has no way back of its own; the hub was HUD-less after About and HUD-on, scrolling, from the world.
  // The hub's own stylesheet takes both back.)
  assert.match(about, /\nbody\[data-view="about"\] > \.hud \{ display: none; \}/, "About itself: its own screen, as before");
  assert.match(kit, /\nbody\[data-view="about"\]:has\(main > \.kit-hub\) > \.hud \{ display: flex; \}/, "outweighs about.css whichever loaded first");
  assert.match(kit, /\nbody\[data-view="about"\] main:has\(> \.kit-hub\) \{ padding-top: calc\(var\(--hud-h\) \+ 1rem\); \}/);
  // main is the screen, its own padding clears the HUD (--hud-h) and a phone's dock; the hub fills what is left
  assert.match(kit, /body\[data-view="about"\] main:has\(> \.kit-hub:not\(\.is-admin\)\) \{ box-sizing: border-box; height: 100dvh; \}/);
  assert.match(kit, /\.kit-hub:not\(\.is-admin\) \{ height: 100%; padding: 0;/);
  assert.doesNotMatch(kit, /\.kit-hub:not\(\.is-admin\) \{ height: calc\(100dvh/);
  // (the short bottom padding is a wide screen's only: a phone keeps main's own, which clears the dock)
  assert.match(kit, /@media \(min-height: 520px\) and \(min-width: 761px\) \{ body\[data-view="about"\] main:has\(> \.kit-hub:not\(\.is-admin\)\) \{ padding-bottom: 1rem; \} \}/);
  assert.match(read("css/engine.css"), /main \{ padding-top: calc\(var\(--hud-h\) \+ 1rem\); \}/);
  // a phone: the four tabs two by two, none off the edge
  assert.match(kit, /@media \(max-width: 519\.98px\) \{ \.kit-hub-tabs \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); overflow: visible; \} \}/);
});

test("the Menu never cuts a world's name: its tab and its title take a second line (\"Send Royale Aren…\", 2026-12-24)", () => {
  const css = read("css/meta.css");
  const rules = [...css.matchAll(/([^{}]*\.(?:meta-tab-word|meta-tab-short|meta-title)\b[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length >= 4, "the Menu's tab and title rules are where this test looks");
  for (const [, sel, body] of rules) assert.doesNotMatch(body, /text-overflow|white-space:\s*nowrap|-webkit-line-clamp/, sel.trim());
});

test("the top bar never cuts the next step, and a phone on its side gives it a row of its own", () => {
  const css = read("css/engine.css");
  const rules = [...css.matchAll(/([^{}]*\.(?:hud-obj-step|hud-obj-ch)\b[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length >= 5, "the next step's rules are where this test looks");
  for (const [, sel, body] of rules) assert.doesNotMatch(body, /text-overflow|white-space:\s*nowrap|-webkit-line-clamp/, sel.trim());
  const go = [...read("css/meta.css").matchAll(/([^{}]*\.meta-go-txt b\b[^{}]*)\{([^}]*)\}/g)];
  assert.equal(go.length, 2, "the Go card's place name");
  for (const [, sel, body] of go) assert.doesNotMatch(body, /text-overflow|white-space:\s*nowrap|overflow: hidden/, sel.trim());
  // (sharing the buttons' row on its side it was a 53 px column of single words, and the bar over half the screen)
  const side = css.slice(css.indexOf("/* any phone on its side: while the next step is open"));
  assert.match(side, /^[^@]*@media \(orientation: landscape\) and \(pointer: coarse\) and \(max-height: 500px\) \{\n  \.hud:has\(> \.hud-obj:not\(\.hud-obj-min\)\) \{ flex-wrap: wrap; \}\n  \.hud \.hud-obj:not\(\.hud-obj-min\) \{ order: 5; flex: 1 1 100%;/);
  // the folded Go ▶ stays on the screen: a big phone on its side keeps the same few buttons as one held upright
  const phoneSet = /:is\(#hud-map, #hud-journal, #hud-trophy, #hud-pass, #hud-rank, #hud-about, #hud-settings\) \{ display: none; \}/g;
  assert.equal(css.match(phoneSet).length, 2);
});

test("the Menu's search hint is chosen by the box as it is now, not by the screen it was first opened on", () => {
  const js = read("js/meta/menu.js");
  assert.match(js, /new ResizeObserver\(\(\) => \(input\.placeholder = input\.clientWidth >= 20 \* parseFloat\(getComputedStyle\(input\)\.fontSize\) \? "Search places and things to do…" : "Search…"\)\)\.observe\(input\)/);
  assert.doesNotMatch(js, /placeholder: matchMedia/);
});
