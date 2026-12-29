// Every portal asks first (the owner, 2026-12-06: "show a preview and description of where someone is going to end up
// before the go through a portal and have them confirm that they want to go through the portal then take them to that
// location. Make sure users know clearly where they are going to end up."): every portal of every world has a
// destination with a picture, words and an arrival spot (portal-dest.js), and a portal you said Stay to (or arrived by)
// opens again only once you've walked off it and stepped back in (createPortalGuard).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { buildLayout } from "../../public/js/meta/layout.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { PAGE_DEST, createPortalGuard, destOf, preview, ringTarget } from "../../public/js/meta/portal-dest.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const json = (rel) => JSON.parse(read(rel));
const { LOCATIONS, REGIONS } = locationsOf();
const UNI = buildSpiral(json("public/meta/universe3d.json"), LOCATIONS);
const PLAY = buildLayout(json("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS);
const fileOf = (img) => path.join(GAME, "public", img);

/** What a world.js world draws as its rings (islands.js): its home rings, the Launchpad's, its portals. */
function ringsOf(L) {
  const homes = L.regionIds.filter((r) => L.arrivals[r]?.ring).map((r) => ({ x: L.arrivals[r].ring.x, y: 0, z: L.arrivals[r].ring.z, to: "launchpad", label: "home" }));
  return [...homes, ...L.launchpad.rings.map((r) => ({ ...r, y: 0.42, to: r.region })), ...L.portals.map((p) => ({ ...p, to: p.id }))];
}
function sound(d, what) {
  assert.ok(d, `${what}: no destination`);
  for (const k of ["name", "world", "about", "arrive"]) assert.ok(typeof d[k] === "string" && d[k].trim().length > 2, `${what}: no ${k}`);
  assert.ok(d.img, `${what}: no picture`);
  assert.ok(existsSync(fileOf(d.img)), `${what}: ${d.img} isn't drawn (node game/tools/portal-previews.mjs)`);
}

test("portals: every one of Sendy Universe's and the Playground's says where it goes, with its arrival picture", () => {
  for (const [world, L] of [["universe", UNI], ["playground", PLAY]]) {
    const rings = ringsOf(L);
    assert.ok(rings.length > 5, `${world}: ${rings.length} rings`);
    for (const r of rings) sound(destOf(ringTarget(r), { world, layout: L, places: LOCATIONS }), `${world} ${r.to} at ${Math.round(r.x)},${Math.round(r.z)}`);
  }
  // the Deck's: each district's warp names the district and what's in it; home is the Deck
  const forge = destOf({ region: "heights" }, { world: "universe", layout: UNI, places: LOCATIONS });
  assert.equal(forge.name, "Forge Heights");
  assert.match(forge.about, /buildings to walk into, among them /);
  assert.match(destOf({ home: true }, { world: "universe" }).name, /Ascension Deck/);
  assert.match(destOf({ home: true }, { world: "playground" }).name, /Town Center/);
});

test("portals: every page a portal opens (the lands', the World Kit's) is told, with its picture", () => {
  const words = new Set(["world", "worlds", "playground"]);
  // the lands' portals (land/*.js), the worlds' (layout portals), the Fun Fair's (universe3d.json), the showcase worlds'
  for (const f of readdirSync(path.join(GAME, "public/js/meta/land")).filter((f) => f.endsWith(".js"))) for (const m of read(`public/js/meta/land/${f}`).matchAll(/href: "\/(\w+)"/g)) words.add(m[1]);
  for (const p of [...UNI.portals, ...PLAY.portals]) words.add(ringTarget(p).word);
  for (const slug of ["robinhood", "arbitrum"]) for (const o of json(`public/meta/kit/${slug}.json`).objects) if (o.kind === "portal" && o.act?.to) words.add(o.act.to);
  words.delete(undefined);
  for (const w of words) {
    assert.ok(PAGE_DEST[w], `/${w}: a portal opens it, but portal-dest.js PAGE_DEST doesn't say what it is`);
    const kit = (slug) => (existsSync(path.join(GAME, `public/meta/kit/${slug}.json`)) ? json(`public/meta/kit/${slug}.json`) : null);
    sound(destOf({ word: w }, { places: LOCATIONS, kit }), `/${w}`);
  }
  // a World Kit world: its maker's own words
  const rh = json("public/meta/kit/robinhood.json");
  assert.equal(destOf({ word: "robinhoodworld" }, { kit: (s) => (s === "robinhood" ? rh : null) }).about, rh.about);
  for (const slug of ["robinhood", "arbitrum"]) assert.equal(PAGE_DEST[`${slug}world`].about, json(`public/meta/kit/${slug}.json`).about, `${slug}: its maker's words, as its world says them`);
  // one nobody drew a picture of (a player's own world): its own words and name, a tile in place of the picture
  const mine = destOf({ word: "pebbleworld" }, { kit: () => ({ name: "Pebble World", about: "My pebble beach." }) });
  assert.deepEqual([mine.name, mine.about, mine.img], ["Pebble World", "My pebble beach.", null]);
});

test("portals: a world that keeps your spot says where you'll be back, with the view you had as you left", () => {
  const back = (key) => (key === "world" ? { where: "by the portal to Robinhood World, on the Ascension Deck", snap: "data:image/webp;base64,AAAA" } : null);
  const d = destOf({ word: "world" }, { back });
  assert.deepEqual([d.lead, d.arrive], ["You'll be back where you left it,", "by the portal to Robinhood World, on the Ascension Deck"]);
  assert.equal(d.snap, "data:image/webp;base64,AAAA");
  // never there yet: where everyone first arrives, and its picture
  const first = destOf({ word: "world" }, { back: () => null });
  assert.match(first.arrive, /Ascension Deck/);
  assert.equal(first.img, preview("universe-deck"));
  // a land: its own record (by its land id, as world.js writes it)
  assert.equal(destOf({ word: "citadel" }, { back: (k) => (k === "sendlands" ? { where: "in the Dunes" } : null) }).arrive, "in the Dunes");
  // the Colosseum always takes you in at its gate
  assert.match(destOf({ word: "colosseum" }, { back: () => ({ where: "nowhere" }) }).arrive, /gate/);
});

test("portals: walking in asks once; after Stay it waits till you've left it and stepped back in; arriving by one asks nothing", () => {
  const g = createPortalGuard();
  const ring = { x: 0, y: 0, z: 0 }, rings = [ring];
  const at = (x) => ({ x, y: 0.6, z: 0 });
  assert.equal(g.frame(rings, at(5)), null, "far off");
  assert.equal(g.frame(rings, at(0.5)), ring, "walked in: its card");
  // its card is open: nothing more
  assert.equal(g.frame(rings, at(0.5), true), null);
  // Stay, still standing in it, and moving about in it: it doesn't ask again
  g.stay(ring);
  for (const x of [0.2, 0, 1, 2, 2.9, 0.3]) assert.equal(g.frame(rings, at(x)), null, `still in it at ${x} m`);
  // walked off, then back in: it asks again
  assert.equal(g.frame(rings, at(3.5)), null);
  assert.equal(g.frame(rings, at(0.4)), ring, "stepped back in");
  // over it in flight (well above): nothing
  const h = createPortalGuard();
  assert.equal(h.frame(rings, { x: 0, y: 5, z: 0 }), null);
  // arriving inside one (a spot saved in it, a warp beside it): nothing till you've walked off (b50aa21)
  const a = createPortalGuard();
  a.arrive(rings, at(0.3));
  assert.equal(a.frame(rings, at(0.3)), null, "arrived in it");
  assert.equal(a.frame(rings, at(4)), null);
  assert.equal(a.frame(rings, at(0.3)), ring, "back in after walking off");
});

test("portals: the arrival pictures are small enough to open at once", () => {
  const dir = path.join(GAME, "public/img/portals");
  const files = readdirSync(dir).filter((f) => f.endsWith(".webp"));
  assert.ok(files.length >= 20, `${files.length} pictures`);
  // (1280 × 720 for sharp screens; only the card you open loads its one picture)
  for (const f of files) {
    const b = readFileSync(path.join(dir, f));
    assert.equal(b.subarray(8, 12).toString(), "WEBP", `${f}: a WebP`);
    assert.ok(statSync(path.join(dir, f)).size < 140_000, `${f}: ${statSync(path.join(dir, f)).size} bytes`);
  }
});

test("portals: world.js and the World Kit ask before they take you (no straight walk-through left)", () => {
  const world = read("public/js/meta/world.js"), kit = read("public/js/kit/install.js");
  assert.match(world, /portalGuard\.frame\(isl\.rings/);
  assert.match(world, /onInteract: \(\) => askRing\(ring\)/);
  assert.doesNotMatch(world, /< 1\.1\) \{\s*ringGo\(ring\)/, "the old straight walk-through");
  assert.match(kit, /portalGuard\.frame\(ports/);
  assert.doesNotMatch(kit, /\.then\(\(m\) => m\.go\(p\.o\.act\.to\)\)/, "the old straight walk-through");
});
