// What the owner changes at a desk in the Playground is what Sendy Universe (/world) plays by (the owner, 2026-12-08:
// "have anything that is changed from the owners desk in the playground world update the main /world functions").
//
// The desks themselves stay the Playground's alone (owner-desks.test.mjs). What each one changes is the Send diamond's
// own setting, kept once on the chain the tab plays on, and Sendy Universe reads that same copy: a place's page is one
// module (game/play/<id>.js) whichever world's tab opens it, the chain and the diamond a tab talks to are picked by the
// player's chain, never by the world, and no desk keeps a copy of its own per world (in the page, the browser's storage
// or the server). So a desk move in the Playground is live in /world as soon as it's mined: these tests pin that, desk
// by desk, so a later desk can't quietly start a Playground-only copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js");
const src = (rel) => readFileSync(path.join(JS, rel), "utf8");
/** Source without comments (a "//" inside a URL's "://" or a string stays). */
const code = (rel) => src(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const LISTS = JSON.parse(src("owner-fns.json"));
const OWNER_FNS = new Set(LISTS.functions);

/** Anything that would tell one world from the other: the tab's world, a world's page, a world's own saved state. */
const WORLD_READS = /\bworldWordNow\b|\bworldOfWord\b|\bBASE_WORLD\b|\bWORLDS\b|location\.pathname|\bmeta3d\b|["'`]\/?playground\b|["'`]\/world\b/g;
const worldReads = (rel) => [...new Set([...code(rel).matchAll(WORLD_READS)].map((m) => m[0]))];

/** The owner-only Send diamond functions a desk's module calls ("Facet.fn" tags, and sendAs("Facet", "fn", …) calls). */
function ownerCalls(rel) {
  const s = code(rel);
  const out = new Set();
  for (const m of s.matchAll(/["'`]([A-Z][A-Za-z0-9]*Facet)\.([A-Za-z0-9_]+)["'`]/g)) out.add(`${m[1]}.${m[2]}`);
  for (const m of s.matchAll(/["'`]([A-Z][A-Za-z0-9]*Facet)["'`]\s*,\s*["'`]([A-Za-z0-9_]+)["'`]/g)) out.add(`${m[1]}.${m[2]}`);
  return [...out].filter((f) => OWNER_FNS.has(f)).sort();
}

// --- every desk ------------------------------------------------------------------------------------------------------
// A place's "👑 Owner's desk" (game/play/*.js: the fold itself, or staking.js's ownerDesk), and the owner's levers that
// live elsewhere: the Workbench's owner tools (screens/kit.js ownerTools), the AirDrop Party's dials, the Loom (the
// whole page a desk), and the Forge's and Crown's world crown and cutting table (screens/forge.js, the Send diamond's).
const PLAY = path.join(JS, "game", "play");
const placeDesks = readdirSync(PLAY)
  .filter((f) => f.endsWith(".js"))
  .map((f) => `game/play/${f}`)
  .filter((rel) => /👑 Owner's desk|\bownerDesk\(/.test(code(rel)));
const OTHER_DESKS = {
  "game/play/loom.js": "the Loom (all of it an owner's desk): the wardrobe catalogue's kinds, sets, prices, art and mints",
  "meta/party/panel.js": "the AirDrop Party's owner's dials",
  "screens/farms/nft.js": "the Workbench's owner tools: the ladder, the NFT pool, loans",
  "screens/kingdom/items.js": "the Workbench's owner tools: the kingdom's items",
  "screens/forge.js": "the Forge's and Crown's world crown and cutting table",
};
const DESKS = [...placeDesks.map((rel) => [rel, `${path.basename(rel, ".js")}'s 👑 Owner's desk`]), ...Object.entries(OTHER_DESKS)];

test("desks → /world: every desk is found (a desk the sweep misses isn't checked)", () => {
  assert.ok(placeDesks.length >= 60, `found ${placeDesks.length} places with an owner's desk`);
  for (const rel of ["game/play/treasure.js", "game/play/season.js", "game/play/realm.js", "game/play/staking.js", "game/play/airdrop.js"]) assert.ok(placeDesks.includes(rel), `${rel} is swept`);
  assert.match(code("screens/kit.js"), /export function ownerTools\(/, "the Workbench's owner tools are where the list says");
  assert.match(code("meta/party/panel.js"), /function ownerDials\(/);
  assert.match(code("screens/forge.js"), /function crownCard\(/);
  assert.match(code("screens/forge.js"), /export function cutCard\(/);
});

for (const [rel, name] of DESKS)
  test(`desks → /world: ${name} (${rel}) changes the Send diamond's one copy, and nothing in it reads the world`, () => {
    const calls = ownerCalls(rel);
    if (rel === "screens/forge.js") {
      // the core's own: the world crown hands the Send diamond over, the cutting table cuts it ("world" = the Send diamond)
      assert.match(code(rel), /export function cutCard\(\{ target = "world" \} = \{\}\)/);
      assert.match(code(rel), /OwnershipFacet|transferOwnership/, "the crown moves the Send diamond's ownership");
    } else assert.ok(calls.length > 0, `${rel}: its desk calls at least one owner-only Send diamond function`);
    assert.deepEqual(worldReads(rel), [], `${rel} reads the world (${calls.join(", ")}): a desk move would stop at the Playground`);
  });

// --- what the desks and Sendy Universe share -------------------------------------------------------------------------
test("desks → /world: a place's page is one module whichever world's tab opens it", () => {
  const scene = code("engine/scene.js");
  assert.match(scene, /import\(`\.\.\/game\/play\/\$\{id\}\.js`\)/, "picked by the place's id alone");
  // the only thing the world changes on a place's page: the desks come off it (they stay the Playground's)
  assert.deepEqual(worldReads("engine/scene.js"), []);
  assert.match(scene, /if \(!ownerDesksHere\(\)\) offs\.add\(ui\.dropOwnerDesks\(body\)\);/);
});

test("desks → /world: the chain and the Send diamond a tab plays on are the player's chain's, never the world's", () => {
  for (const rel of ["chain.js", "game.js", "state.js", "screens/kit.js", "engine/ui-game.js", "screens/farms/common.js", "screens/kingdom/common.js"])
    assert.deepEqual(worldReads(rel), [], `${rel} reads the world`);
  // net.js's one word of the Playground is whether this player may see it (/api/config), not where a call goes
  const lines = code("net.js").split("\n").filter((l) => /playground/i.test(l)).map((l) => l.trim());
  assert.deepEqual(lines, ["playground: true,", "NET.playground = cfg?.playground !== false;"], "net.js's Playground flag only");
  // and its one look at the address keeps it as it is (taking a ?net= off), whichever world it is
  assert.deepEqual(worldReads("net.js"), ["location.pathname"]);
  assert.deepEqual(code("net.js").split("\n").filter((l) => /location\.pathname/.test(l)).map((l) => l.trim()), ['history.replaceState(history.state, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash);']);
});

test("desks → /world: the tab's world is read in five places only, none of them a desk's setting", () => {
  const readers = [];
  const walk = (dir) => {
    for (const e of readdirSync(path.join(JS, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".js") && /\bworldWordNow\b/.test(code(rel))) readers.push(rel);
    }
  };
  walk("");
  // nav.js keeps it; meta.js hides the desks past the Playground; questline.js keeps the chapters there; the Menu
  // takes the world's look; area.js says a building's district, or its island in the Playground (words only). A new reader is a new per-world difference: look at it before it lands.
  assert.deepEqual(readers.sort(), ["engine/meta.js", "engine/questline.js", "meta/area.js", "meta/menu.js", "nav.js"]);
  assert.match(code("engine/meta.js"), /export const ownerDesksHere = \(\) => location\.pathname === "\/playground" \|\| worldWordNow\(\) === "playground";/);
});
