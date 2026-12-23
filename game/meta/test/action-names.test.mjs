// The Menu's search says what an action does in plain words, never the contract's own names (the owner, 2026-12-14:
// "fix the contract names in the menu"). Every action a player can press has a written name; a read of the contract is a
// look-up, found by its exact function name alone; functions behind one name at one place are one row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WRITTEN, actionName, isLookup, plainWords, writtenName } from "../../public/js/meta/action-names.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CONTRACTS = path.join(GAME, "..", "contracts");
const json = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const MENU = readFileSync(path.join(GAME, "public/js/meta/menu.js"), "utf8");

// "Contract.fn" → its mutability, from the sources
const fns = new Map();
for (const f of readdirSync(CONTRACTS, { recursive: true }).filter((f) => /(^|\/)(?!I[A-Z]|Mock)\w*(Facet|TestMemeToken)\.sol$/.test(f))) {
  const src = readFileSync(path.join(CONTRACTS, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  const contract = path.basename(f, ".sol");
  for (const m of src.matchAll(/\bfunction\s+([a-z]\w*)\s*\([^)]*\)([^{;]*)\{/g))
    if (/\b(external|public)\b/.test(m[2])) fns.set(`${contract}.${m[1]}`, /\b(view|pure)\b/.exec(m[2])?.[1] ?? "nonpayable");
}
const roles = json("public/js/owner-fns.json");
const others = new Set(Object.values(roles).filter(Array.isArray).flat());
const tagged = Object.keys(json("public/meta/verbs.json").verbs);

test("every action a player can press has a written name", () => {
  assert.ok(fns.size > 900, `read ${fns.size} functions`);
  const players = [...new Set([...tagged, ...fns.keys()])].filter((t) => !others.has(t) && !/\.rhRocket/.test(t) && !isLookup(t, fns.get(t))); // (Rocket Run is retired: engine/meta.js isRetired)
  assert.ok(players.length > 380, `${players.length} actions`);
  assert.deepEqual(players.filter((t) => !writtenName(t)), [], "name them in public/js/meta/action-names.js");
});

test("no name shows the contract's: not a facet, not a function's own spelling", () => {
  for (const t of new Set([...tagged, ...fns.keys()])) {
    const n = actionName(t);
    assert.match(n, /^[A-Z][A-Za-z0-9 ,:'-]+$/, `${t}: ${n}`);
    assert.doesNotMatch(n.replace(/AirDrop/g, ""), /[a-z][A-Z]|facet|\b(bps|wei|uint)\b/, `${t}: ${n}`);
    assert.ok(n.length <= 46, `${t}: ${n} is short`);
  }
  const names = new Set([...fns.keys(), ...tagged].map((t) => t.split(".")[1]));
  for (const k of WRITTEN) assert.ok(k.includes(".") ? fns.has(k) : names.has(k), `${k}: a function the contracts have`);
});

test("the words it falls back to", () => {
  assert.equal(plainWords("ammSetPoolDisabled"), "Set pool disabled");
  assert.equal(plainWords("nftPoolSetProtocolFee"), "Set protocol fee", "a two-word module's prefix goes too");
  assert.equal(plainWords("feeRouterSetFeeBps"), "Set fee");
  assert.equal(plainWords("ledgerDepositSendPreview"), "Deposit SEND preview");
  assert.equal(actionName("TestMemeToken.transferOwnership"), "Give up a meme coin for good");
  assert.equal(actionName("OwnershipFacet.transferOwnership"), "Name an heir to the crown");
});

test("a read is a look-up; the Arcade's spin is a thing to press; what only contracts call is no player's", () => {
  assert.ok(isLookup("AmmViewFacet.ammQuoteIn", "view") && isLookup("X.y", "pure"));
  assert.ok(!isLookup("RhArcadeViewFacet.rhSpin", "view") && !isLookup("AmmFacet.ammAddLiquidity", "nonpayable") && !isLookup("X.y", undefined));
  assert.ok(isLookup("SendlingFuelFacet.sendlingGrantXp", "nonpayable"));
});

test("the Menu's rows: the plain name and the place, a look-up only by its exact name, one row a name and place", () => {
  assert.equal(MENU.match(/items\.push\(actionItem\(/g)?.length, 2, "both kinds of action row are made in one place");
  const item = /function actionItem\([\s\S]*?\n\}/.exec(MENU)[0];
  assert.match(item, /const label = actionName\(fn\);/);
  assert.match(item, /\blabel, sub: `\$\{LOCATIONS\[place\]\.name\}\$\{tag\}`, hay:/, "the small line is the place, and no more than where in it");
  assert.match(MENU, /const place = places\.includes\(home\) \? home : places\[0\];/, "an action goes to its own building (locking SEND: the Staking Temple, not the first place with a button for it)");
  assert.doesNotMatch(MENU, /prettyFn/, "nothing else names a function its own way");
  assert.match(MENU, /if \(named\) score = 9;\s*else if \(it\.lookup\) continue;/);
  assert.match(MENU, /!rows\.has\(`\$\{it\.label\}\|\$\{it\.sub\}`\)/);
  assert.match(readFileSync(path.join(GAME, "tools/click-depth.mjs"), "utf8"), /b\.dataset\.verb === /, "the three-click check finds a row by its tag");
});

test("the button a search result points at is on screen: its station first, then the button", () => {
  const juice = readFileSync(path.join(GAME, "public/js/engine/juice.js"), "utf8");
  assert.match(juice, /el\.closest\?\.\("\.place-stage > \*"\)\?\.scrollIntoView\(\{ inline: "start"/);
  assert.equal(juice.match(/(?<!function )bringTo\(el, /g)?.length, 2, "as the spotlight starts, and again if the page settles under it");
});
