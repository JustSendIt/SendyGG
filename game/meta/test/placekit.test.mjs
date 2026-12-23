// The buildings' shared screen kit (public/js/engine/placekit.js, placekit-core.js, place-purpose.js): the strip under
// every building's name (the one main thing to do, what it costs, what it gives, whether you can do it now), one lime
// button a page, a failure's next step, and a move's before → after. The choices are plain functions, tested here; the
// page itself is walked by tools/building-audit-steps.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLACES } from "../../public/js/routes.js";
import { PURPOSE } from "../../public/js/engine/place-purpose.js";
import { changeLine, diffReadouts, nextStepFor, nowLine, pickMain, plainLabel } from "../../public/js/engine/placekit-core.js";
import { guestLine } from "../../public/js/engine/guest-words.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const src = (rel) => readFileSync(path.join(PUBLIC, rel), "utf8");

test("placekit: every building says what it is for, in three short lines", () => {
  assert.deepEqual(Object.keys(PURPOSE).sort(), [...PLACES].sort(), "one entry per place, no more");
  for (const [id, p] of Object.entries(PURPOSE)) {
    for (const k of ["do", "cost", "gives"]) {
      assert.equal(typeof p[k], "string", `${id}.${k}`);
      assert.ok(p[k].length >= 2, `${id}.${k} says something`);
      assert.ok(!/metaverse/i.test(p[k]), `${id}.${k}: the game is Sendy Universe`);
      assert.ok(!/[.!]$/.test(p[k]), `${id}.${k} is a line, not a sentence with a full stop: ${p[k]}`);
    }
    // each line fits a phone's column in three rows at the text floor
    assert.ok(p.do.length <= 72, `${id}.do is ${p.do.length} long: ${p.do}`);
    assert.ok(p.cost.length <= 56, `${id}.cost is ${p.cost.length} long: ${p.cost}`);
    assert.ok(p.gives.length <= 56, `${id}.gives is ${p.gives.length} long: ${p.gives}`);
    if (p.pay !== undefined) assert.ok(["send", "eth", "any"].includes(p.pay), `${id}.pay`);
    if (p.warn !== undefined) assert.ok(p.warn.length >= 10 && p.warn.length <= 56 && !/[.!]$/.test(p.warn), `${id}.warn: ${p.warn}`);
    if (p.to !== undefined) assert.ok(PLACES.includes(p.to) && p.to !== id, `${id}.to is another place`);
    assert.deepEqual(Object.keys(p).filter((k) => !["do", "cost", "gives", "warn", "more", "whole", "look", "needs", "pay", "to", "free"].includes(k)), [], `${id}: no other keys`);
  }
});

test("placekit: a page has one main action, the one a player can press first", () => {
  const c = (o) => ({ main: false, big: false, glow: false, primary: false, enabled: true, ...o });
  assert.equal(pickMain([]), -1);
  assert.equal(pickMain([c({}), c({})]), -1, "ghost buttons alone are not a main action");
  // the play layer's own word beats everything it could press
  assert.equal(pickMain([c({ big: true, glow: true }), c({ main: true })]), 1);
  // the big verb of the glowing station, then any big verb, then a lime button
  assert.equal(pickMain([c({ primary: true }), c({ big: true }), c({ big: true, glow: true })]), 2);
  assert.equal(pickMain([c({ primary: true }), c({ big: true })]), 1);
  assert.equal(pickMain([c({}), c({ primary: true }), c({ primary: true, glow: true })]), 2);
  // one that can be pressed beats a better-placed one that can't
  assert.equal(pickMain([c({ big: true, glow: true, enabled: false }), c({ primary: true })]), 1);
  // nothing can be pressed: the page still has its main action, shown with its reason
  assert.equal(pickMain([c({ primary: true, enabled: false }), c({ big: true, enabled: false })]), 1);
  assert.equal(pickMain([c({ primary: true, enabled: false })]), -1, "a disabled small lime button is not the page's point");
});

test("placekit: a move's answer lists the numbers it changed, before → after", () => {
  const before = [
    { key: "purse|SEND in your ledger", label: "SEND in your ledger", value: "5,000" },
    { key: "Vault|Locked", label: "Locked", value: "0 SEND" },
    { key: "Vault|Rate", label: "Rate", value: "4%" },
    { key: "gone", label: "Gone", value: "1" },
  ];
  const after = [
    { key: "purse|SEND in your ledger", label: "SEND  in your ledger", value: " 4,000 " },
    { key: "Vault|Locked", label: "Locked", value: "1,000 SEND" },
    { key: "Vault|Rate", label: "Rate", value: "4%" },
    { key: "new", label: "New", value: "7" },
  ];
  const d = diffReadouts(before, after);
  assert.deepEqual(d.map(changeLine), ["SEND in your ledger: 5,000 → 4,000", "Locked: 0 SEND → 1,000 SEND"]);
  assert.equal(diffReadouts(before, after, 1).length, 1, "never a wall of numbers");
  assert.deepEqual(diffReadouts(before, before), []);
  // a number that only appeared, or went blank while the page redraws, is not a change
  assert.deepEqual(diffReadouts([{ key: "a", label: "A", value: "1" }], [{ key: "a", label: "A", value: "" }]), []);
  assert.equal(plainLabel("🔒  Lock   SEND"), "Lock SEND");
  assert.equal(plainLabel("⚒️Forge a hero"), "Forge a hero");
});

test("placekit: a failure says what happened to your coins and where to go next", () => {
  const short = nextStepFor({ name: "LedgerInsufficientBalance", text: "Not enough in your ledger" }, { place: "staking", sent: 0 });
  assert.match(short.say, /^Nothing was spent\./);
  assert.equal(short.route, "loc/ledger/play");
  assert.ok(short.label);
  // at the Ledger Bank itself there is nowhere else to send them
  assert.equal(nextStepFor({ name: "LedgerInsufficientBalance" }, { place: "ledger" }).route, undefined);
  // a move of several transactions that stopped part-way says so
  assert.match(nextStepFor({ name: "Reverted" }, { sent: 1 }).say, /^The step before it went through; this one was refused\./);
  assert.match(nextStepFor({ name: "Reverted" }, { sent: 2 }).say, /^The steps before it went through/);
  assert.match(nextStepFor({ name: "Reverted", mined: true }).say, /^None of your coins moved \(only the network fee\)\./);
  assert.match(nextStepFor({ name: "ModulePaused" }).say, /paused/);
  assert.match(nextStepFor({ name: "NotContractOwner" }).say, /owner's alone/);
  assert.equal(nextStepFor({ name: "RhNotJoined" }, { place: "forum" }).route, "loc/idoffice/play");
  assert.equal(nextStepFor({ name: "RhNotJoined" }, { place: "idoffice" }).route, undefined);
  assert.equal(nextStepFor({ name: "RhReadOnly" }).route, "loc/lodge/play");
  // words the page or the game server wrote for the player are shown as they are
  assert.deepEqual(nextStepFor({ userFacing: true, name: "LedgerInsufficientBalance" }), { say: "" });
  assert.deepEqual(nextStepFor({ guard: true, name: "Budget" }), { say: "" });
  assert.equal(nextStepFor({ name: "SomethingNew" }).say, "Nothing was spent.");
  for (const r of [short, nextStepFor({ name: "RhNotJoined" }), nextStepFor({ name: "RhReadOnly" })]) assert.ok(PLACES.includes(r.route.split("/")[1]), r.route);
});

test("placekit: the 'now' line says whether you can do the main thing, and the way in when you can't", () => {
  const main = { hasMain: true, mainLabel: "Lock SEND", mainEnabled: true };
  assert.deepEqual([nowLine({ guest: true, ...main }).state, nowLine({ guest: true, ...main }).action], ["guest", "signup"]);
  assert.equal(nowLine({ guest: true }).text, guestLine("to do this"), "the guest line is the shell's one sentence (engine/guest-words.js)");
  assert.match(nowLine({ guest: true }).text, /Sign in with SendRH\.com \(free\) to do this\./);
  assert.deepEqual(nowLine({ guest: true, free: true, ...main }), { state: "read", text: "Open to everyone, guests too.", action: null }, "a place a guest may do all of never asks them to sign up");
  assert.equal(nowLine({ to: "wardrobe", hasMain: false }).action, "elsewhere");
  assert.equal(nowLine({ to: "wardrobe", ...main }).state, "ready", "an owner at their own desk has something to press");
  assert.equal(nowLine({ walletless: true, pay: "send", ...main }).action, "wallet");
  assert.equal(nowLine({ walletless: true, ...main }).state, "ready", "a free move needs no wallet");
  const broke = nowLine({ broke: true, pay: "send", ...main });
  assert.deepEqual([broke.state, broke.action], ["blocked", "ledger"]);
  assert.match(broke.text, /no SEND in your ledger/);
  assert.equal(nowLine({ hasMain: false }).state, "read");
  assert.equal(nowLine({ hasMain: false, waiting: "2 quests back" }).text, "2 quests back");
  const blocked = nowLine({ hasMain: true, mainLabel: "Claim", mainEnabled: false, mainWhy: "Your lock ends in 3 days." });
  assert.deepEqual([blocked.state, blocked.action, blocked.text], ["blocked", "jump", "Not yet: Your lock ends in 3 days."]);
  assert.equal(nowLine(main).text, "You can do this now: Lock SEND");
  assert.equal(nowLine({ ...main, waiting: "a prize to claim" }).text, "Waiting for you: a prize to claim");
});

test("placekit: every action button and every building's page goes through the kit", () => {
  const kit = src("js/engine/placekit.js");
  // (a test page's stand-in for a module makes every export a function: the kit exports nothing else)
  assert.deepEqual([...kit.matchAll(/^export (?!function |async function )(.*)$/gm)].map((m) => m[1]), []);
  for (const name of ["glance", "onePrimary", "tellWhy", "keepPlace", "readouts", "showChanges", "failNote", "clearNote", "stepStart", "stepsDone", "pressed", "answered", "mainOf", "sections", "inView"]) assert.match(kit, new RegExp(`^export (async )?function ${name}\\(`, "m"), name);
  // one lime button: the others are marked, never re-classed (a layer's own lead() toggles the classes itself)
  assert.match(kit, /b\.dataset\.second = ""/);
  assert.ok(!/classList\.(add|remove)\("btn-(primary|ghost)"\)/.test(kit), "the kit leaves a button's classes alone");
  const verb = src("js/engine/ui-game.js");
  assert.match(verb, /const mark = pressed\(b\);/);
  assert.match(verb, /onFail: \(f\) => failNote\(b, f\)/);
  assert.match(verb, /answered\(b, mark, true\)/);
  const forms = src("js/screens/kit.js");
  assert.match(forms, /const back = drawn \? keepPlace\(el\) : null;\s*clear\(el, out\);\s*back\?\.\(\);/, "a panel that redraws keeps scroll and focus");
  assert.match(forms, /onFail: \(f\) => failNote\(b, f\)/);
  const scene = src("js/engine/scene.js");
  assert.match(scene, /bar = glance\(\{/);
  assert.match(scene, /keepPlace\(body\)/, "a tab that redraws keeps scroll and focus");
  assert.match(scene, /role: "tablist"/);
  // the page never scrolls: its stations stand side by side in the frame, their chips beside the tabs, and the
  // glance sits in the header (one band: name, one line of purpose, cost, gives, whether you can do it now)
  assert.match(scene, /const sec = sections\(body, \{ onMove: \(\) => bar\.seen\(\), off: \(\) => fr\.on\(\) \}\);/);
  assert.match(scene, /h\("div\.scene-bar", nav, sec\.rail, fr\.less\)/);
  assert.match(scene, /glanceSlot\.append\(bar\.el\);/);
  assert.match(scene, /h\("p\.scene-blurb", PURPOSE\[id\]\?\.do \?\? L\.blurb\)/);
  // sections never hide or re-parent a station (the story's pointer and the Menu's search find every button)
  const secSrc = kit.slice(kit.indexOf("export function sections("));
  assert.ok(!/\.hidden = true[^\n]*station|appendChild|insertBefore/.test(secSrc.replace(/rail\.hidden = [^;]+;/g, "")), "sections only scroll");
  const game = src("js/game.js");
  assert.match(game, /onSendStart\(\(t\) => stepStart\(stepWords\(t\)\)\)/, "a move of several transactions says which step it is on");
  assert.match(game, /if \(owner\) stepsDone\(ok\);/);
  const css = src("css/engine.css");
  for (const sel of [".place-glance", ".place-now", ".place-rail", ".place-chip", ".scene-bar", ".scene-host-face", ".ctl-why", ".place-note", "#act-steps", ".was", ".changed", ".place-point", ".scene-tab-count", '.btn-primary[data-second]:not(:disabled):not([aria-disabled="true"])']) assert.ok(css.includes(`${sel} {`), `${sel} is styled`);
  // every size in the kit's styles keeps to the text floor (the house rule)
  const mine = css.slice(css.indexOf("the buildings' shared screen kit"));
  const block = mine.slice(0, mine.indexOf("/* =====", 10) > 0 ? mine.indexOf("/* =====", 10) : undefined);
  for (const m of block.matchAll(/font-size:\s*([^;]+);/g)) assert.match(m[1], /^max\(var\(--text-floor\)/, m[1]);
  // the frame: a building's page is as tall as the window and its body is the box that scrolls
  assert.match(css, /body\[data-view="scene"\] \.scene \{[^}]*height: calc\(100dvh - var\(--hud-h\) - 1\.2rem\);/);
  assert.match(css, /body\[data-view="scene"\] \.scene > \.scene-body \{[^}]*overflow-y: auto;/);
  assert.match(css, /\.place-stage > \.station > \.station-actions:not\(\[data-tall\]\), \.place-stage > \.station > \[data-pin\] \{\s*position: sticky; bottom: 0;/);
});
