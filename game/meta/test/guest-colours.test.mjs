// The guest's Sendy wears SendRH's colours: lime, black and white, no pink (the owner, 2026-12-10: "make the base guest
// sendy SendRH colors, no pink."), but his tongue ("keep the sendling tounge's pink as they were"): his model, the tints every page paints him with, and his likenesses far
// off (lod.js), in a crowd (folk.js) and in the realm (sendy3d.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultColors } from "../../public/js/meta/social/looks.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
/** Pink, magenta or rose: red high, well over green, and blue over green. */
const pink = (hex) => {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return r > 150 && r - g > 60 && b - g > 10;
};

test("guest Sendy: the test knows pink when it sees it", () => {
  for (const c of ["#ff3ba7", "#ff2bd6", "#ff7aa8", "#e83e8c"]) assert.ok(pink(c), c);
  for (const c of ["#c6f000", "#f4f6f0", "#7bc400", "#ffb340", "#23281c", "#45e5ff", "#ff5d5d"]) assert.ok(!pink(c), c);
});

test("guest Sendy: his model and his tints are lime, black and white", () => {
  for (const f of ["manifest.json", "manifest.chars.json"]) {
    const m = JSON.parse(src(`public/models/meta/${f}`));
    const t = (m.chars?.sendling ?? m.sendling ?? Object.values(m.chars ?? m).find((x) => x?.tintDefaults?.Tint_Accent))?.tintDefaults ?? m.tintDefaults;
    assert.equal(t?.Tint_Accent, "#14170f", f); // black nose cap, band and boots (the owner, 2026-12-14)
    for (const [k, c] of Object.entries(t)) if (/^#[0-9a-f]{6}$/i.test(c)) assert.ok(!pink(c), `${f} ${k} ${c}`);
  }
  for (const c of Object.values(defaultColors(0) ?? {})) if (/^#[0-9a-f]{6}$/i.test(c)) assert.ok(!pink(c), `looks.js ${c}`);
  // the model file's own materials (a page that paints none of them shows these)
  const b = readFileSync(path.join(GAME, "public/models/meta/sendling.glb"));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
  const accent = json.materials.find((x) => x.name === "Tint_Accent");
  const [r, g, bl] = accent.pbrMetallicRoughness.baseColorFactor;
  assert.ok(Math.max(r, g, bl) < 0.02, "the model's accent is black");
  assert.match(src("public/js/meta/avatar.js"), /BASE_FACE = \{ Blush: "#c6ff5e" \}/, "green cheeks; the tongue pink, as every Sendling's");
});
