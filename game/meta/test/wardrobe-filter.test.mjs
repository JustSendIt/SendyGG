// Finding a piece in the wardrobe (sendlings/wardrobe-filter.js; the owner, 2026-12-06: "search your inventory by
// categories of slots or other relevant categories ... a simple search box ... by name ... filter them by skill"): the
// search, the filters that combine, the chip counts, the sorts, kept filters made safe, and the page's facets file the
// same as the catalogue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EMPTY, activeOf, cleanFilters, cleared, countFor, fold, matches, nameMatches, prepare, sortItems, toggle } from "../../public/js/meta/sendlings/wardrobe-filter.js";
import { OUT, facetsText, sourceOf } from "../../tools/wardrobe-facets.mjs";

const ITEMS = [
  { name: "Frost Sash", slots: [0], rarity: "common", element: "ice", source: "element", sets: [60], skill: 1, boost: 1, worn: true, order: 446 },
  { name: "Frost Band", slots: [3], rarity: "rare", element: "ice", source: "element", sets: [60], skill: 1, boost: 3, worn: false, order: 447 },
  { name: "Ice Crown", slots: [3], rarity: "legendary", element: null, source: "shop", sets: [], skill: 2, boost: 8, worn: false, order: 120 },
  { name: "Nice Hat", slots: [3], rarity: "rare", element: null, source: "workshop", sets: [], skill: 0, boost: 3, worn: false, order: 12 },
  { name: "Éclair Wand", slots: [4, 5], rarity: "epic", element: null, source: "sendmas", sets: [7], skill: 2, boost: 5, worn: false, order: 310 },
  { name: "Wave", slots: ["emotes"], rarity: null, element: null, source: null, sets: [], skill: null, boost: 0, worn: true, order: 1 },
].map(prepare);
const names = (xs) => xs.map((x) => x.name);
const pass = (f) => names(ITEMS.filter((it) => matches(it, { ...EMPTY, ...f })));

test("the search: by name as you type, any case and accent, every word typed starting a word of the name", () => {
  assert.equal(fold("Éclair"), "eclair");
  assert.deepEqual(pass({ q: "frost" }), ["Frost Sash", "Frost Band"]);
  assert.deepEqual(pass({ q: "ICE" }), ["Ice Crown"], "never Nice Hat: a word starts with it");
  assert.deepEqual(pass({ q: "eclair" }), ["Éclair Wand"]);
  assert.deepEqual(pass({ q: "fr ba" }), ["Frost Band"]);
  assert.ok(nameMatches("Anything", "  "), "an empty search keeps everything");
});

test("filters combine: any value within a kind, every kind at once; worn, a set, a skill, a slot (both hands count for each)", () => {
  assert.deepEqual(pass({ slot: [3], rarity: ["rare"] }), ["Frost Band", "Nice Hat"]);
  assert.deepEqual(pass({ slot: [3], rarity: ["rare", "legendary"], q: "ice" }), ["Ice Crown"]);
  assert.deepEqual(pass({ slot: [5] }), ["Éclair Wand"]);
  assert.deepEqual(pass({ skill: [2] }), ["Ice Crown", "Éclair Wand"]);
  assert.deepEqual(pass({ element: ["ice"], worn: "off" }), ["Frost Band"]);
  assert.deepEqual(pass({ worn: "on" }), ["Frost Sash", "Wave"]);
  assert.deepEqual(pass({ set: 60 }), ["Frost Sash", "Frost Band"]);
  assert.deepEqual(pass({ source: ["shop", "sendmas"] }), ["Ice Crown", "Éclair Wand"]);
  assert.deepEqual(pass({ slot: ["emotes"] }), ["Wave"]);
});

test("a chip's count is what it would show with the other filters on; chips toggle, take themselves off, and clear", () => {
  const f = { ...EMPTY, slot: [3] };
  assert.equal(countFor(ITEMS, f, "rarity", "rare"), 2);
  assert.equal(countFor(ITEMS, f, "rarity", "common"), 0);
  let g = toggle(f, "rarity", "rare");
  assert.deepEqual(g.rarity, ["rare"]);
  g = toggle(g, "worn", "off");
  assert.deepEqual(activeOf(g), [{ kind: "slot", value: 3 }, { kind: "rarity", value: "rare" }, { kind: "worn", value: "off" }]);
  assert.deepEqual(toggle(g, "worn", "off").worn, null);
  assert.deepEqual(cleared({ ...g, sort: "name" }), { ...EMPTY, sort: "name" });
});

test("sorts: newest, rarity (rarest first), name, skill boost (biggest first)", () => {
  const pieces = ITEMS.filter((x) => x.rarity);
  assert.deepEqual(names(sortItems(pieces, "new")), ["Frost Band", "Frost Sash", "Éclair Wand", "Ice Crown", "Nice Hat"]);
  assert.deepEqual(names(sortItems(pieces, "rarity")), ["Ice Crown", "Éclair Wand", "Frost Band", "Nice Hat", "Frost Sash"]);
  assert.deepEqual(names(sortItems(pieces, "name")), ["Éclair Wand", "Frost Band", "Frost Sash", "Ice Crown", "Nice Hat"]);
  assert.deepEqual(names(sortItems(pieces, "boost")), ["Ice Crown", "Éclair Wand", "Frost Band", "Nice Hat", "Frost Sash"]);
});

test("filters kept in the browser come back safe: unknown kinds, values and sorts dropped", () => {
  assert.deepEqual(cleanFilters(null), EMPTY);
  const f = cleanFilters({ slot: [3, "3", { x: 1 }, 3], worn: "maybe", set: "60", sort: "price", rarity: "rare", nope: 1 });
  assert.deepEqual(f, { ...EMPTY, slot: [3, "3"] });
  assert.equal(cleanFilters({ q: "x".repeat(99) }).q.length, 60);
});

test("the page's facets file is the catalogue's: every type's source and the outfit sets (node game/tools/wardrobe-facets.mjs)", () => {
  assert.equal(readFileSync(OUT, "utf8"), facetsText(), "run node game/tools/wardrobe-facets.mjs");
  assert.equal(sourceOf({ event: "christmas" }), "sendmas");
  assert.equal(sourceOf({ hall: "feet", forSale: false }), "season");
  assert.equal(sourceOf({ forSale: true }), "shop");
  assert.equal(sourceOf({}), "workshop");
});
