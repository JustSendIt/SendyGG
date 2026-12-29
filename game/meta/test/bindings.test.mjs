// Every mode's controls (public/js/meta/bindings.js): one input does one thing in a mode, a mode rebinds its base's
// inputs only by naming them (over), the keys a mode takes from the world's controls are ones they'd swallow and the
// mode claims them, the README's table is drawn from the file, and interact.js gives E to a ride's way off.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODES, problems, resolve, tables, takes } from "../../public/js/meta/bindings.js";
import { createInteract } from "../../public/js/meta/interact.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const META = path.join(HERE, "../../public/js/meta");
const read = (f) => fs.readFileSync(path.join(META, f), "utf8");

// still one key for two things, owned by another session's code (circuit/): listed until it's fixed, and the test fails
// once it is, so this list only shrinks
const KNOWN = {};

test("bindings: no input does two things in the same mode", () => {
  for (const m of MODES) {
    const known = KNOWN[m.id] ?? [];
    const bad = problems(m.id).filter((p) => !known.some((k) => p.startsWith(`${m.id}: ${k} does two things`)));
    assert.deepEqual(bad, [], `${m.name}:\n${bad.join("\n")}`);
  }
});

test("bindings: the known two-thing keys are still two-thing (fixed ones come off KNOWN)", () => {
  for (const [id, keys] of Object.entries(KNOWN)) {
    for (const k of keys) {
      const n = resolve(id).filter((r) => r.input === k).length;
      assert.ok(n > 1, `${id}: ${k} does one thing now: take it off KNOWN`);
    }
  }
});

test("bindings: every mode is reachable from its base and names real inputs", () => {
  const ids = new Set(MODES.map((m) => m.id));
  assert.equal(ids.size, MODES.length, "a mode id twice");
  for (const m of MODES) {
    if (m.base) assert.ok(ids.has(m.base), `${m.id}: no base ${m.base}`);
    for (const [inputs, does] of m.bind) {
      assert.ok(inputs.length && typeof does === "string" && does, `${m.id}: an empty binding`);
      for (const k of inputs) assert.match(k, /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Enter|Escape|Tab|Shift(Left|Right)?|Bracket(Left|Right)|Mouse:\w+|Pad:\w+|Touch:\S+)(×2|·hold)?(\+\w+)?$/u, `${m.id}: ${k}`);
    }
  }
});

test("bindings: what a mode takes, the world's controls would swallow, and the mode claims it", () => {
  const controls = read("controls.js");
  const swallowed = new Set([...controls.matchAll(/code === "(\w+)"/g)].map((m) => m[1]));
  for (const m of controls.matchAll(/claimed\("(Pad:\w+)"\)/g)) swallowed.add(m[1]); // (the gamepad's: the objective, a ride's second prompt, the zoom, the D-pad's steps)
  for (const m of MODES) {
    for (const k of takes(m.id)) assert.ok(swallowed.has(k) || /^Digit[1-6]$/.test(k) || ["KeyW", "KeyA", "KeyS", "KeyD"].includes(k), `${m.id}: takes ${k}, which the world's controls never swallow (no claim needed)`);
  }
  const src = ["peak/index.js", "land/realm-farm.js", "land/realm-player.js", "world.js", "royale/game.js", "royale/arena-game.js", "skate/rider.js"].map(read).join("\n");
  for (const m of MODES.filter((x) => takes(x.id).length)) assert.match(src, new RegExp(`claim\\??\\.?\\(\\s*"${m.id}", (upTo\\()?takes\\("${m.id}"\\)`), `${m.id} takes keys but nothing claims them`);
});

test("bindings: the README's table is drawn from bindings.js", () => {
  const md = read("README.md");
  const block = /<!-- bindings:start -->\n([\s\S]*?)\n?<!-- bindings:end -->/.exec(md)?.[1]?.trim();
  assert.equal(block, tables().trim(), "README.md's table is stale: node game/tools/bindings-table.mjs");
});

test("interact: on a ride E is its way off, what's here from it is the second slot, the rest waits", () => {
  const bus = { emit() {} };
  const I = createInteract(bus);
  let riding = true;
  const ran = [];
  I.add({ id: "bike:0", at: { x: 0, y: 0, z: 0 }, radius: 3, verb: "Step off", priority: 6, leave: () => riding, enabled: () => true, onInteract: () => ran.push("off") });
  I.add({ id: "ski:lift:a", at: { x: 1, y: 0, z: 0 }, radius: 4, verb: "Ride", priority: 7, fromRide: true, onInteract: () => ran.push("lift") });
  I.add({ id: "door:x", at: { x: 0.5, y: 0, z: 0 }, radius: 4, verb: "Enter", priority: 9, onInteract: () => ran.push("door") });
  assert.equal(I.update({ x: 0, y: 0, z: 0 }, Math.PI / 2).id, "bike:0", "E on a ride: its way off, whatever's nearer or higher");
  assert.equal(I.alt?.id, "ski:lift:a", "F: what's here from the ride");
  I.trigger();
  I.triggerAlt();
  assert.deepEqual(ran, ["off", "lift"]);
  riding = false; // off it: the bike's entry is a "Ride" again (not a way off), and the second slot is gone
  assert.equal(I.update({ x: 0, y: 0, z: 0 }, Math.PI / 2).id, "door:x");
  assert.equal(I.alt, null);
  assert.equal(I.triggerAlt(), false);
});

test("interact: what stands far away isn't even asked whether it has something for you", () => {
  const I = createInteract({ emit() {} }), asked = { near: 0, far: 0, moving: 0 };
  I.add({ id: "near", at: { x: 1, y: 0, z: 0 }, radius: 3, enabled: () => (asked.near++, false) });
  I.add({ id: "far", at: { x: 90, y: 0, z: 0 }, radius: 3, enabled: () => (asked.far++, true) });
  // (where it is is only worth asking once it has something: a car you may not have)
  I.add({ id: "moving", at: () => assert.fail("asked where it is"), radius: 3, enabled: () => (asked.moving++, false) });
  assert.equal(I.update({ x: 0, y: 0, z: 0 }, 0), null);
  assert.deepEqual(asked, { near: 1, far: 0, moving: 1 });
  assert.equal(I.update({ x: 88, y: 0, z: 0 }, Math.PI / 2).id, "far", "and once you're there, it is");
});

test("interact: rides mark their way off, lifts take bikes from the ride", () => {
  for (const f of ["bike/index.js", "moto/index.js", "atv/index.js", "sled/index.js", "jetski.js"]) assert.match(read(f), /verb: on \? "Step off" : "Ride",\s*leave: on,/, `${f}: its Step off isn't marked leave`);
  assert.match(read("ski/index.js"), /id: `ski:lift:\$\{L\.id\}`[^\n]*fromRide:/, "a lift's loading spot isn't offered from a ride");
});
