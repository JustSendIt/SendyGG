// The launch pad's Sendling card, and every Sendling wearable on it (the owner, 2026-12-05: "Don't ever let this happen
// in the launch pad for any user that comes to the site"; "make sure all wearables on sendlings show up properly all
// the time"). The card was Sendy's rocket: an avatar made before the asset manifest loaded (the pad opens over a world
// still loading) fell back to models/Sendy.glb, whose fins drew as flat shards behind it, with every Sendling piece hung
// on spots made for his body; and its "drag to turn" sat over the pedestal in whatever font the page had, two lines
// high. Drawn for real by tools/pad-card-steps.js (every piece worn, checked hung, visible, sized and by its anchor).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ATTACH_EMPTY } from "../../public/js/meta/sendlings/data.js";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => readFileSync(path.join(GAME, f), "utf8");
/** A GLB's JSON chunk. */
const glbJson = (file) => {
  const b = readFileSync(file);
  assert.equal(b.toString("latin1", 0, 4), "glTF", `${file} is a GLB`);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
};

test("pad card: an avatar waits for the manifest, so it is always the Sendling model, never Sendy's rocket", () => {
  const av = read("public/js/meta/avatar.js");
  const ready = av.slice(av.indexOf("const ready = (async () => {"));
  assert.match(ready.slice(0, 600), /const man = await loadManifest\(\);/, "the manifest is loaded before the model is picked");
  assert.doesNotMatch(ready.slice(0, 600), /getManifest\(\)/, "never the manifest as it happens to be (empty while it loads)");
  assert.match(read("public/js/meta/assets.js"), /if \(manifestP && !force\) return manifestP;/, "one fetch however many avatars ask at once");
  // the Sendling model has every spot a piece hangs on
  const man = JSON.parse(read("public/models/meta/manifest.json"));
  const nodes = new Set(glbJson(path.join(GAME, "public/models/meta", man.avatar.file)).nodes.map((n) => n.name));
  assert.ok(nodes.has("Sendling_Body") && ![...nodes].some((n) => /Fin_[BC]/.test(n)), "the avatar model is the Sendling's");
  for (const [slot, name] of Object.entries(ATTACH_EMPTY)) assert.ok(nodes.has(name), `the Sendling model has ${name} (${slot})`);
  const ward = JSON.parse(read("public/models/wardrobe/manifest.json"));
  for (const [slot, s] of Object.entries(ward.slots)) for (const a of [s.attach, s.attachAlt].filter(Boolean)) assert.ok(nodes.has(a), `${slot} hangs on ${a}, which the model has`);
});

// the slots elementgear.js builds an element piece for (it imports three: read as text)
const ELEMENT_DRAWN = JSON.parse(read("public/js/meta/sendlings/elementgear.js").match(/export const DRAWN = (\[[^\]]*\])/)[1]);

test("pad card: every wearable's art is there and has a mesh to draw", () => {
  const ward = JSON.parse(read("public/models/wardrobe/manifest.json"));
  let n = 0;
  for (const [id, it] of Object.entries(ward.items)) {
    if (!it.file) {
      // (an element set's piece is built to fit at the wearer's gear tier: elementgear.js draws every one of its slots)
      assert.ok(it.wrap || it.slot === "trail" || (it.element && ELEMENT_DRAWN.includes(it.slot)), `${id} ${it.name}: no art, and it isn't a wrap, a trail or an element piece`);
      continue;
    }
    const f = path.join(GAME, "public", it.file);
    assert.ok(existsSync(f), `${id} ${it.name}: ${it.file} is missing`);
    const j = glbJson(f);
    assert.ok(j.meshes?.length > 0 && j.meshes.some((m) => m.primitives?.length), `${id} ${it.name}: no mesh in ${it.file}`);
    n++;
  }
  assert.ok(n > 300, `every piece checked (${n})`);
});

test("pad card: the drag hint is one small line under the stage, never over the Sendling", () => {
  const css = read("public/css/meta-social.css");
  const rule = css.match(/\.meta-turn-hint \{[^}]*\}/)?.[0] ?? "";
  assert.ok(rule, "the hint has its rule");
  assert.doesNotMatch(rule, /position:\s*absolute/, "never laid over the canvas");
  assert.match(rule, /white-space: nowrap/, "one line");
  assert.match(rule, /font-family: var\(--font-body\)/, "the body font, whatever the page's own");
  assert.match(read("public/js/meta/social/wardrobe.js"), /h\("div\.meta-turn", canvas, h\("small\.meta-turn-hint"/, "after the canvas, under it");
  assert.ok(existsSync(path.join(GAME, "tools/pad-card-steps.js")), "the card's real drawing is checked by tools/pad-card-steps.js");
});
