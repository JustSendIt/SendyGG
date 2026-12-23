// How pieces go on together (public/js/meta/sendlings/fit.js): the table the wearables audit writes
// (assets-src/blender/wardrobe/audit/clip.py and fitsearch.py -> models/wardrobe/fit.json) names only pieces the game
// has, each pair once across two different slots; two that would cross are fitted (fit-pairs.test.mjs), never hidden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIT_GROUP, FIT_ORDER, backPush, clashes, fitKey, fitsOf, readFit } from "../../public/js/meta/sendlings/fit.js";
import { SLOT_ATTACH } from "../../public/js/meta/sendlings/data.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const read = (f) => JSON.parse(readFileSync(path.join(PUB, f), "utf8"));
const FIT = read("models/wardrobe/fit.json");
const WARD = read("models/wardrobe/manifest.json").items;
const META = read("models/meta/manifest.json").items;
const slotOf = (k) => (k.startsWith("w") ? WARD[k.slice(1)]?.slot : k.startsWith("s:") ? META[k.slice(2)]?.slot : undefined);
const fit = { push: FIT.push, clash: new Set(FIT.clash) };

test("fit.json names only pieces the game has, each pair once, never two of one slot", () => {
  assert.ok(FIT.clash.length > 0);
  const seen = new Set();
  for (const p of FIT.clash) {
    const [a, b] = p.split("|");
    assert.ok(a < b, `${p} is in order`);
    assert.ok(slotOf(a) && slotOf(b), `${p}: both pieces exist`);
    assert.ok(!seen.has(p), `${p} once`);
    seen.add(p);
  }
  for (const [body, backs] of Object.entries(FIT.push)) {
    assert.equal(slotOf(body), "body", body);
    for (const [back, d] of Object.entries(backs)) {
      assert.equal(slotOf(back), "back", back);
      assert.ok(d > 0 && d <= 0.16, `${body}/${back} push ${d}`);
      assert.ok(!seen.has([body, back].sort().join("|")), `${body}/${back}: pushed, so not a clash`);
    }
  }
});

test("the fit groups follow the slots", () => {
  // (the feet's group hangs at the body, its shoes riding the legs)
  assert.deepEqual(FIT_GROUP.map((g, i) => (g ? SLOT_ATTACH[i] : null)), SLOT_ATTACH.slice(0, 11));
  for (const g of FIT_GROUP) if (g) assert.ok(FIT_ORDER.includes(g), g);
});

test("pieces that would cross are fitted round each other, none hidden", () => {
  const f = readFit({ clash: ["s:visor|w36", "w36|w9", "w5|w9"], fit: { "s:visor|w36": { k: "w36", d: [0, 0, 0.03] }, "w36|w9": { k: "w9", s: 1.06 }, "w5|w9": { k: "w9", d: [0, 0.02, 0] } } });
  // glasses under a visor move forward; a hat over glasses and a top grows and lifts: every piece shows
  const m = fitsOf(f, ["w36", "s:visor", "w9", "w5"]);
  assert.deepEqual(m.get("w36"), { d: [0, 0, 0.03], s: 1 });
  assert.deepEqual(m.get("w9"), { d: [0, 0.02, 0], s: 1.06 });
  assert.ok(!m.has("w5") && !m.has("s:visor"), "the other of each pair stays at home");
  assert.ok(clashes(f, "w9", "w36") && clashes(f, "w36", "w9"));
});

test("keys and pushes", () => {
  assert.equal(fitKey({ kind: "wardrobe", typeId: 12 }), "w12");
  assert.equal(fitKey({ kind: "season", key: "cyberVisor" }), "s:cyberVisor");
  assert.equal(fitKey(null), null);
  const [body, backs] = Object.entries(FIT.push)[0];
  const [back, d] = Object.entries(backs)[0];
  assert.equal(backPush(fit, body, back), d);
  assert.equal(backPush(fit, body, undefined), 0);
  assert.equal(backPush(fit, undefined, back), 0);
});
