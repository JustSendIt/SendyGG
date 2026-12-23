// What Sendlings do with hand pieces (js/meta/held.js): every hand piece in the wardrobe has a kind, every kind a move
// that starts and ends at rest, the codes others see are the server's, and what each piece fights as (weapons.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { HELD, KIND, MOVES, USE_ANIM, kindOf, sampleKeys, typeOfUrl, useCooldown } from "../../public/js/meta/held.js";
import { armsOf, heldArms, skillOf } from "../../public/js/meta/combat/weapons.js";
import { ANIMS } from "../world.mjs";

const man = JSON.parse(fs.readFileSync(new URL("../../public/models/wardrobe/manifest.json", import.meta.url)));
const hands = Object.entries(man.items).filter(([, v]) => v.slot === "hand" || v.slot === "handLeft" || v.slot === "handRight");

test("held: every hand piece in the wardrobe has a kind, and every kind a move", () => {
  const missing = hands.filter(([id]) => !kindOf(Number(id))).map(([id, v]) => `${id} ${v.name}`);
  assert.deepEqual(missing, [], "a new hand piece needs its kind in held.js HELD");
  for (const [id, kind] of Object.entries(HELD)) assert.ok(KIND[kind], `${id}: no kind ${kind}`);
  for (const [k, spec] of Object.entries(KIND)) {
    assert.ok(MOVES[spec.move], `${k}: no move ${spec.move}`);
    assert.match(spec.hue, /^#[0-9a-f]{6}$/i);
  }
  // a two-handed piece in the wardrobe is a two-handed kind
  for (const [id, v] of hands) if (v.slots?.length > 1) assert.ok(KIND[HELD[id]].two, `${id} ${v.name} fills both hands`);
});

test("held: each move starts and ends with the arm at rest and the piece as it was put on", () => {
  for (const [name, M] of Object.entries(MOVES)) {
    assert.equal(M.keys[0][0], 0, name);
    assert.equal(M.keys.at(-1)[0], M.dur, `${name}: its last key is its end`);
    assert.ok(M.peak > 0 && M.peak < M.dur, `${name}: the peak is inside the move`);
    for (const k of [M.keys[0], M.keys.at(-1)]) {
      assert.deepEqual(k.slice(1, 3), [1.57, -0.84], `${name}: the main arm at rest`);
      if (k[3] != null) assert.deepEqual(k.slice(3, 5), [1.57, -0.84], `${name}: the other arm at rest`);
    }
    for (const row of [...M.keys, ...M.item]) for (let i = 1; i < row.length; i++) assert.ok(row[i] == null || Number.isFinite(row[i]), `${name}: ${row}`);
    for (let i = 1; i < M.keys.length; i++) assert.ok(M.keys[i][0] > M.keys[i - 1][0], `${name}: keys in time order`);
    const end = M.item.at(-1);
    const turn = (v) => Math.abs(Math.sin(v / 2)) < 1e-3; // (whole turns are home)
    assert.ok(turn(end[1]) && turn(end[2]) && turn(end[3]), `${name}: the wrist back home`);
    assert.equal(end[4], 0, `${name}: the piece back on its grip`);
    assert.equal(end[5], 1, `${name}: the piece its own size`);
    if (end[6] != null) assert.ok(turn(end[6]), `${name}: a spin ends a whole turn round`);
    assert.ok(useCooldown(name) >= 0.45);
  }
});

test("held: sampleKeys eases between keys and holds the ends", () => {
  const k = [[0, 0], [1, 10]];
  assert.equal(sampleKeys(k, -1, 1), 0);
  assert.equal(sampleKeys(k, 0.5, 1), 5);
  assert.equal(sampleKeys(k, 2, 1), 10);
  assert.ok(sampleKeys(k, 0.25, 1) < 2.5, "smooth: slow out of a key");
  assert.equal(sampleKeys([[0, null], [1, null]], 0.5, 1, 7), 7);
});

test("held: the use codes are the world socket's", () => {
  assert.equal(ANIMS[USE_ANIM.R], "use");
  assert.equal(ANIMS[USE_ANIM.L], "useL");
  assert.equal(typeOfUrl("/models/wardrobe/243.glb"), 243);
  assert.equal(typeOfUrl("/models/meta/sendling.glb"), null);
});

test("held: what each piece fights as, and its charged skill", () => {
  const as = (kind, two = false) => ({ kind, two });
  assert.equal(armsOf(heldArms(as("hammer"))).skill, "slam");
  assert.equal(armsOf(heldArms(as("trident"))).skill, "lunge");
  assert.equal(armsOf(heldArms(as("sword"))).skill, "spin");
  assert.equal(armsOf(heldArms(as("shield"))).skill, "rush");
  const wand = armsOf(heldArms(as("wand")));
  assert.equal(wand.skill, "burst");
  assert.ok(wand.cast, "a wand casts");
  assert.ok(armsOf(heldArms(as("wand"))).own, "own pieces: nothing hung for the fight");
  assert.equal(heldArms(as("guitar", true), as("coin")).lhand, null, "a two-handed piece fills both hands");
  assert.equal(skillOf("ember_blade"), "spin");
  assert.equal(skillOf("iron_sword"), "spin");
  assert.equal(armsOf({ rhand: "iron_sword" }).own, false);
  for (const k of Object.keys(KIND)) assert.ok(armsOf(heldArms(as(k))), k);
});
