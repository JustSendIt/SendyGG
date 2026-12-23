// A Sendling's sixteen slots (contracts/sendlings/WARDROBE.md, "Slots"): the eleven named ones kept at their indices
// (the Vehicle wrap's is 9, the backdrop's before: every backdrop is a wrap now, LibWrapSlot; the feet's is 10, shoes,
// LibShoeSlot), five spare, and a catalogue type's slots as a 16-bit mask. The client's rules (public/js/meta/sendlings/data.js) and
// the seed's (lib/seeds/wardrobe.ts) read the same mask from the same names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NAMED_SLOTS, SLOTS, SLOT_KEYS, SLOT_NAMES, maskOf, maskSlots, placesOf, typeSlots } from "../../public/js/meta/sendlings/data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CAT = JSON.parse(readFileSync(path.join(ROOT, "lib/seeds/wardrobe-catalogue.json"), "utf8"));
const SEED = readFileSync(path.join(ROOT, "lib/seeds/wardrobe.ts"), "utf8");

test("sixteen slots: the eleven named ones at their indices (the Vehicle wrap's is 9, the feet's 10), then five spare", () => {
  assert.equal(SLOTS, 16);
  assert.equal(NAMED_SLOTS, 11);
  assert.deepEqual(SLOT_NAMES.slice(0, 12), ["body", "face", "eyes", "head", "left hand", "right hand", "back", "trail", "pet", "vehicle wrap", "feet", "spare 11"]);
  assert.deepEqual(SLOT_KEYS.slice(0, 12), ["body", "face", "eyes", "head", "handLeft", "handRight", "back", "trail", "pet", "wrap", "feet", "slot11"]);
  // shoes: the catalogue's feet pieces fill slot 10 alone
  const shoes = CAT.fits.filter((f) => f.slot === "feet");
  assert.ok(shoes.length >= 13, "a season's worth of shoes");
  for (const f of shoes) assert.deepEqual(placesOf(f), { at: [10], fills: null }, f.name);
  assert.ok(!SLOT_KEYS.includes("backdrop") && !SLOT_NAMES.includes("backdrop"), "one slot: no backdrop beside the wrap");
  assert.equal(new Set(SLOT_KEYS).size, 16);
  assert.equal(SLOT_NAMES.length, 16);
  // the seed names the slots the same way, in the same order (a type's mask bit i = slot i)
  const seedSlots = SEED.match(/export const SLOTS = (\[[^\]]+\])/)?.[1];
  assert.ok(seedSlots, "lib/seeds/wardrobe.ts exports SLOTS");
  assert.deepEqual(JSON.parse(seedSlots.replace(/'/g, '"')), SLOT_KEYS);
});

test("a mask and its slots, both ways", () => {
  assert.equal(maskOf(["handLeft", "handRight"]), 0b110000);
  assert.deepEqual(maskSlots(0b110000), [4, 5]);
  assert.deepEqual(maskSlots(1 << 15), [15]);
  assert.equal(maskOf(["nope", "head"]), 8, "an unknown name adds nothing");
  for (let i = 0; i < 16; i++) assert.deepEqual(maskSlots(maskOf([SLOT_KEYS[i]])), [i]);
});

test("where a piece goes: one slot, either hand, or several at once", () => {
  assert.deepEqual(placesOf({ slot: "head" }), { at: [3], fills: null });
  assert.deepEqual(placesOf({ slot: "hand" }), { at: [4, 5], fills: null }, "an either-hand item: one hand at a time");
  assert.deepEqual(placesOf({ slot: "hand", slots: ["handLeft", "handRight"] }), { at: [4], fills: [4, 5] }, "a two-handed toy: put on once, both hands");
  assert.deepEqual(placesOf(null), { at: [], fills: null });
  // the chain's own: a type's mask, or the either-hand flag (its mask then the right hand)
  assert.deepEqual(typeSlots(1 << 5, true), [4, 5]);
  assert.deepEqual(typeSlots(0b110000, false), [4]);
  assert.deepEqual(typeSlots(1 << 3, false), [3]);
});

test("the catalogue's multi-slot items name real slots, and only the hand toys use them", () => {
  const multi = CAT.fits.filter((f) => f.slots);
  assert.deepEqual(multi.map((f) => f.id).sort((a, b) => a - b), [69, 89, 217], "the Toy Rake, Toy Pickaxe and Toy Guitar");
  for (const f of multi) {
    assert.deepEqual(f.slots, ["handLeft", "handRight"], `${f.name}`);
    assert.equal(f.slot, "hand");
  }
});
