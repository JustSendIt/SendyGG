// One Menu a world (the owner, 2026-12-06: "make the menu view unique for the world that the user is in and let the main
// sendy universe world be a side tab on the menu when users are playing in other worlds than the Sendy Universe"):
// which world the Menu is in, what's its own and what goes everywhere, every entry somewhere and within three clicks,
// and the way into Sendy Universe from another world's 🌌 tab (the move stored, made once the Universe is up).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIRST, GAMES, HIDDEN, NEXT_MS, SEARCH_ONLY, PLAYGROUND, SHARED, UNIVERSE, UNIVERSE_OWN, WORLD_OWN, nextOf, sectionsFor, universeOnly, worldOf } from "../../public/js/meta/menuworld.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const MENU = src("public/js/meta/menu.js");
const idsOf = (name) => [...MENU.slice(MENU.indexOf(`const ${name} = [`), MENU.indexOf("];", MENU.indexOf(`const ${name} = [`))).matchAll(/\{ id: "([a-z]+)"/g)].map((m) => m[1]);

test("which world the Menu is in: a land's own look, Sendy Universe's spiral, the Playground's islands", () => {
  assert.equal(worldOf({ layoutKind: "spiral", path: "/world" }), UNIVERSE);
  assert.equal(worldOf({ layoutKind: null, path: "/playground" }), PLAYGROUND, "before its layout is up, by its address");
  assert.equal(worldOf({ layoutKind: "islands", path: "/market" }), PLAYGROUND);
  assert.equal(worldOf({ path: "/world" }), UNIVERSE);
  const land = worldOf({ land: { id: "citadel", name: "The Sendlands", icon: "⚔️", accent: "#ffb340" }, layoutKind: "spiral" });
  assert.deepEqual(land, { id: "land:citadel", name: "The Sendlands", icon: "⚔️", accent: "#ffb340", land: true }, "a land wins over the layout under it");
});

test("every Menu entry is somewhere: the island worlds' own, everywhere, or none of them on purpose", () => {
  const all = [...idsOf("FEATURES"), ...idsOf("MORE")];
  assert.ok(all.length > 30, `read ${all.length} entries`);
  for (const id of all) assert.equal([[FIRST], UNIVERSE_OWN, WORLD_OWN, SHARED, GAMES, SEARCH_ONLY, HIDDEN].filter((l) => l.includes(id)).length, 1, `${id}: in exactly one list`);
  for (const id of [FIRST, ...UNIVERSE_OWN, ...WORLD_OWN, ...SHARED, ...GAMES, ...SEARCH_ONLY, ...HIDDEN]) assert.ok(all.includes(id), `${id}: a real Menu entry`);
  for (const id of ["settings", "sendling", "account", "journal", "social", "wallet"]) assert.ok(SHARED.includes(id), `${id} goes everywhere`);
});

test("each world's Menu: its own first, then everywhere's; past Sendy Universe a 🌌 tab, never in it", () => {
  const u = sectionsFor(UNIVERSE);
  assert.equal(u.universeTab, null, "no extra tab in Sendy Universe");
  assert.ok(u.places && u.own.includes("ski") && !u.own.includes("journal"));
  assert.equal(u.own[0], "tour", "the Grand Tour: Sendy Universe's own (meta/tour.js)");
  const p = sectionsFor(PLAYGROUND);
  assert.equal(p.own[0], "journal", "the Playground's story's chapters come first there");
  assert.ok(!p.shared.includes("journal"), "and only once");
  assert.ok(p.universeTab && p.universeTab.places);
  assert.ok(!p.own.includes("tour") && p.universeTab.entries.includes("tour"), "the Grand Tour is Sendy Universe's alone: the Playground has it in its 🌌 tab");
  assert.ok(universeOnly("tour", PLAYGROUND) && !universeOnly("ski", PLAYGROUND) && universeOnly("ski", worldOf({ land: { name: "A land" } })) && !universeOnly("tour", UNIVERSE));
  const land = sectionsFor(worldOf({ land: { name: "The Sendlands" } }));
  assert.deepEqual(land.own, [], "a land's own are its sheets (Menu.setLand)");
  assert.equal(land.places, false, "the Universe's places are in its tab there");
  assert.deepEqual(land.universeTab.entries, [...UNIVERSE_OWN, ...WORLD_OWN], "the tab holds Sendy Universe's own");
  assert.deepEqual(land.shared, SHARED, "and what goes everywhere stays");
  // three clicks: the Menu (1), the 🌌 tab (2), anything in it (3)
  for (const w of [PLAYGROUND, worldOf({ land: { name: "A land" } })]) assert.ok(sectionsFor(w).universeTab.entries.length && sectionsFor(w).universeTab.places, `${w.name}: the tab's things are its third click`);
});

test("the 🌌 tab's move: stored, read once Sendy Universe is up, only fresh and well-formed", () => {
  const now = 1_800_000_000_000;
  assert.deepEqual(nextOf(JSON.stringify({ place: "market", at: now - 1000 }), now), { place: "market" });
  assert.deepEqual(nextOf(JSON.stringify({ region: "heights", at: now }), now), { region: "heights" });
  assert.deepEqual(nextOf(JSON.stringify({ feature: "ski", at: now }), now), { feature: "ski" });
  assert.deepEqual(nextOf(JSON.stringify({ moon: true, at: now }), now), { moon: true });
  assert.equal(nextOf(JSON.stringify({ place: "market", at: now - NEXT_MS - 1 }), now), null, "a stale one is dropped");
  assert.equal(nextOf(JSON.stringify({ place: "market", at: now + 60_000 }), now), null, "and one from the future");
  assert.deepEqual(nextOf(JSON.stringify({ to: [-41, 339, 3.1], at: now }), now), { to: [-41, 339, 3.1] }, "a spot of the 2D map's");
  for (const to of [[1, 2], [1, 2, "3"], [1, null, 3], [1e9, 0, 0], "1,2,3"]) assert.equal(nextOf(JSON.stringify({ to, at: now }), now), null);
  assert.equal(nextOf(JSON.stringify({ place: "<script>", at: now }), now), null);
  assert.equal(nextOf("{not json", now), null);
  assert.equal(nextOf(JSON.stringify({ at: now }), now), null, "{}: just into Sendy Universe, nothing more");
});

test("the wiring: the Menu draws by world, its tab goes by the world change (and a portal's confirm card), the Universe makes the move", () => {
  assert.match(MENU, /function toUniverse\(next = \{\}\)/);
  assert.match(MENU, /D\.destOf\(\{ word: "world" \}[\s\S]*uCard\.open\(dest, \{ onGo: \(\) => resolve\(true\), onStay: \(\) => resolve\(false\) \}\)/, "the portal's card first: Go or Stay");
  assert.match(MENU, /sessionStorage\.setItem\(NEXT_KEY/);
  assert.match(MENU, /setWarp\(fn\) \{\s*onWarp = fn;\s*if \(fn\) setTimeout\(runNext/, "Sendy Universe up: the move");
  assert.match(MENU, /data-tab": id/, "the side tab");
  assert.match(MENU, /there \? toUniverse\(\{ feature: f\.id \}\)/, "the search labels Sendy Universe's things and takes you there first");
  // a World Kit world's own Menu, and the pages of their own
  const kit = src("public/js/kit/install.js");
  assert.match(kit, /Menu\.setLand\(\{\s*id: `kit:/, "a World Kit world's own Menu");
  for (const e of ["quest", "rooms", "board", "edit", "report"]) assert.match(kit, new RegExp(`id: "${e}"`), `its ${e}`);
  assert.match(kit, /Menu\.setLand\(null\)/, "and gone with it");
  const page = src("public/js/engine/pagemenu.js");
  assert.match(page, /Join a party[\s\S]*Start a party[\s\S]*Copy the party code[\s\S]*Play the NPCs/, "a page's party tools");
  assert.match(page, /data-tab": i \? "universe" : "here"/, "and its 🌌 tab");
  assert.match(page, /sessionStorage\.setItem\(NEXT_KEY/);
  for (const [f, a] of [["land/host.js", "#ffb340"], ["land/realm-install.js", "#9fe0ff"], ["colosseum/install.js", "#ff9a52"]]) assert.match(src(`public/js/meta/${f}`), new RegExp(`accent: "${a}"`), `${f}: its own accent`);
});
