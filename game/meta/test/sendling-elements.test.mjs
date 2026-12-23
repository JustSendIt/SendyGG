// Elemental Sendlings in the client (contracts/sendlings/ELEMENTS.md): the catalogue the game names and draws them by
// (public/js/meta/sendlings/elements.js) against the chain's rules, the look card's element fields, and the gear's
// promise never to touch what a Sendling wears.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ELEMENTS, gearOf, gearTitle, powerOf } from "../../public/js/meta/sendlings/elements.js";
import { normalizeSendling } from "../../public/js/meta/sendlings/data.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "../../..");
const src = (p) => readFileSync(path.join(root, p), "utf8");

test("elements: six, in the chain's order, each branch honing the skill LibSendlingElements gives it", () => {
  assert.deepEqual(ELEMENTS.map((e) => e.name), ["Fire", "Water", "Earth", "Air", "Lightning", "Ice"]);
  const stats = src("contracts/sendlings/libraries/LibSendlingStats.sol");
  const skill = Object.fromEntries([...stats.matchAll(/uint8 internal constant ([A-Z]+) = (\d+);/g)].map(([, k, v]) => [k, Number(v)]));
  const lib = src("contracts/sendlings/libraries/LibSendlingElements.sol");
  const pairs = [...lib.matchAll(/return \(LibSendlingStats\.([A-Z]+), LibSendlingStats\.([A-Z]+)\)/g)].map(([, a, b]) => [skill[a], skill[b]]);
  assert.equal(pairs.length, 6, "an affinity pair for every element");
  ELEMENTS.forEach((E, e) => assert.deepEqual([E.branches[0].skill, E.branches[1].skill], pairs[e], `${E.name}'s branches`));
  assert.match(lib, /LEVELS_PER_TIER = 10;/, "a tier every 10 levels");
  assert.match(lib, /TIERS = 9;/, "tiers 1 to 9 over the base set");
});

test("elements: every tier its own look and every branch tier its own power, none named twice", () => {
  const powers = new Set();
  for (const E of ELEMENTS) {
    assert.equal(E.tiers.length, 10, `${E.name}: tier 0 (the base set) to 9`);
    assert.equal(E.lines.length, 10, `${E.name}: a look line a tier`);
    assert.equal(new Set(E.tiers).size, 10, `${E.name}: every tier named apart`);
    assert.equal(new Set(E.lines).size, 10, `${E.name}: every tier looks apart`);
    for (const B of E.branches) {
      assert.equal(B.powers.length, 9, `${E.name} ${B.name}: a power a tier`);
      for (const p of B.powers) {
        assert.ok(!powers.has(p), `${p} named once`);
        powers.add(p);
      }
    }
    assert.match(E.lines[0], /plain|dry|bare|still|quiet/, `${E.name}: tier 0 is the plain base set`);
  }
  assert.equal(powers.size, 6 * 2 * 9);
  assert.equal(powerOf(0, 0, 0), null, "tier 0 brings no power");
  assert.equal(powerOf(0, 10, 0), null);
  assert.deepEqual(powerOf(5, 9, 1), { name: "Northern Star", text: "Polar Crown: a crown of ice crystals and an aurora. +1 to every skill and +9 Magic." });
  assert.equal(gearTitle(0, 3), "Ember Bracers");
  assert.equal(gearTitle(4, 0), "Bare Copper Coils");
  const titles = ELEMENTS.flatMap((E) => E.tiers);
  assert.equal(new Set(titles).size, titles.length, "no two elements share a tier's name");
});

test("gearOf: the gear shows the highest tier picked and the branch taken there; none picked is the base set", () => {
  const picked = Array(9).fill(false);
  const branch = Array(9).fill(0);
  assert.deepEqual(gearOf({ picked, branch }), { gear: 0, style: 0 });
  picked[0] = picked[4] = true;
  branch[4] = 1;
  assert.deepEqual(gearOf({ picked, branch }), { gear: 5, style: 1 });
  picked[8] = true;
  assert.deepEqual(gearOf({ picked, branch }), { gear: 9, style: 0 });
  assert.deepEqual(gearOf(null), { gear: 0, style: 0 });
});

test("look card: element, gear and style made safe; an older server's card has no element", () => {
  const base = { id: "5", name: "Bubbles", level: 30, tint: 1, eyeShape: 4, eyeColour: 9, worn: [] };
  assert.deepEqual(pick(normalizeSendling({ ...base, element: 3, gear: 4, style: 1 })), [3, 4, 1]);
  assert.deepEqual(pick(normalizeSendling(base)), [null, 0, 0]);
  assert.deepEqual(pick(normalizeSendling({ ...base, element: null, gear: 7 })), [null, 0, 0]);
  assert.deepEqual(pick(normalizeSendling({ ...base, element: 9, gear: 4 })), [null, 0, 0], "no such element");
  assert.deepEqual(pick(normalizeSendling({ ...base, element: "1", gear: 40, style: 7 })), [1, 9, 0], "clamped");
});
const pick = (s) => [s.element, s.gear, s.style];

test("element gear: only what is worn shows, built at the wearer's gear tier; nothing goes on by itself", () => {
  const gear = src("game/public/js/meta/sendlings/elementgear.js");
  const dress = src("game/public/js/meta/sendlings/dress.js");
  const look = src("game/public/js/meta/sendlings/look.js");
  assert.doesNotMatch(dress, /wearElementGear|buildElementPiece/, "dressAvatar draws no gear of its own: what shows is what is worn");
  assert.match(dress, /hangWardrobe\(avatar, s \? s\.worn : \[\], token, s \? \{ gear: s\.gear, style: s\.style, eyes: token\.eyesJob, eyesKey \} : \{\}\)/, "the worn pieces, at the look's gear tier and branch, the face's once its eyes are on");
  assert.match(look, /w\.byFace \? Promise\.resolve\(gear\.eyes\)/, "eyewear and face pieces are built round the eye shape as drawn");
  assert.match(look, /buildElementPiece\(avatar, w\.element\)/, "an element piece is built, not loaded");
  assert.match(look, /\$\{tier\}:\$\{style\}/, "and built again when the tier or the branch changes");
  assert.match(look, /disposeTree\(avatar\.hung\[key\]\)/, "a built piece is freed as it comes off");
  assert.doesNotMatch(gear, /\.unhang\(|\.detach\(|\.hang\(|attachItem\(|wardrobeEquip/, "building a piece never takes off, replaces or puts on anything");
  assert.deepEqual(JSON.parse(gear.match(/export const DRAWN = (\[[^\]]*\])/)[1]), ["body", "face", "eyes", "head", "handLeft", "hand", "back", "feet", "pet"], "every slot but the trail and the wrap");
});

test("element sets: eleven pieces an element, one a slot, common and never sold, trails and wraps drawn by their own code", async () => {
  const cat = JSON.parse(src("lib/seeds/wardrobe-catalogue.json")).fits.filter((t) => t.event === "element");
  const SLOTS = ["body", "face", "eyes", "head", "handLeft", "hand", "back", "trail", "pet", "wrap", "feet"];
  assert.equal(cat.length, 66);
  const names = new Set();
  ELEMENTS.forEach((E, e) =>
    SLOTS.forEach((slot, k) => {
      const t = cat.find((x) => x.id === 390 + e * 11 + k);
      assert.ok(t, `type ${390 + e * 11 + k}`);
      assert.deepEqual([t.element, t.slot, t.tier, t.forSale, t.mods.every((m) => m === 0)], [E.id, slot, 0, false, true], `${t.name}: ${E.id} ${slot}, common, never sold, no trait modifiers`);
      assert.ok(!names.has(t.name), `${t.name} named once`);
      names.add(t.name);
    }),
  );
  const { TRAIL_STYLES } = await import("../../public/js/meta/social/trails.js");
  const { WRAPS } = await import("../../public/js/meta/wrapskin.js");
  for (const t of cat.filter((x) => x.slot === "trail")) assert.ok(TRAIL_STYLES.includes(t.trail), `${t.name}: its trail style ${t.trail}`);
  for (const t of cat.filter((x) => x.slot === "wrap")) assert.ok(WRAPS[t.wrap], `${t.name}: its skin ${t.wrap}`);
  // each raises one of its element's two skills (wardrobe-skills.json), so its boost is a common piece's
  const skills = JSON.parse(src("lib/seeds/wardrobe-skills.json"));
  for (const t of cat) {
    const E = ELEMENTS.find((x) => x.id === t.element);
    assert.ok(E.branches.map((b) => skills.skills[b.skill]).includes(skills.types[String(t.id)]), `${t.name} raises ${skills.types[String(t.id)]}`);
  }
  // the manifest draws each: no model, its element, its icon
  const man = JSON.parse(src("game/public/models/wardrobe/manifest.json")).items;
  for (const t of cat) {
    const m = man[String(t.id)];
    assert.ok(m && !m.file && m.icon === `img/wardrobe/${t.id}.png`, `${t.name}: in the manifest, no model, an icon`);
    assert.equal(m.element, t.element);
  }
});

test("elements: the sheet and the stats read them only through the elements module's views", () => {
  const chain = src("game/public/js/meta/sendlings/chain.js");
  assert.match(chain, /sendlingElements && G\.diamond/);
  assert.match(chain, /"SendlingElementsFacet", "sendlingElementOf"/);
  assert.match(chain, /"SendlingElementsFacet", "sendlingElementPick"/);
  const world = JSON.parse(src("lib/world.json"));
  const mod = world.modules.find((m) => m.id === "sendlingElements");
  assert.ok(mod, "the module is in the world");
  assert.deepEqual(mod.facets, ["SendlingElementsFacet"]);
});
