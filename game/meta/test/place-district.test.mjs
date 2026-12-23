// Which district each building is in (public/js/meta/place-district.js), said by its card, its page, the Menu's search
// and the characters: the same as the world itself has it (public/meta/universe3d.json), and no old island's name left
// in what a player reads in Sendy Universe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DISTRICT_OF, inDistrict, placeDistrict } from "../../public/js/meta/place-district.js";
import { DISTRICTS } from "../../public/js/meta/worlds.js";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("place-district: every building is in the district the world puts it in", () => {
  const w = JSON.parse(read("public/meta/universe3d.json"));
  const want = Object.fromEntries([...Object.keys(w.palace.places).map((p) => [p, "palace"]), ...w.districts.flatMap((d) => d.places.map((p) => [p, d.id]))]);
  assert.deepEqual(DISTRICT_OF, want);
  for (const id of Object.keys(want)) assert.ok(DISTRICTS.some((d) => d.name === placeDistrict(id)), id);
  assert.equal(placeDistrict("nowhere"), null);
  assert.equal(inDistrict("nowhere"), null);
  assert.equal(inDistrict("amm"), "in the Market Quarter");
  assert.equal(inDistrict("ledger"), "on Bank Street");
  assert.equal(inDistrict("forge"), "in Forge Heights");
});

test("place-district: what a player reads names today's districts, not the old islands", () => {
  const old = /Send Valley|Sendling Isle|Forge Peak|[Tt]he Frontier|between the islands/;
  for (const f of ["public/js/engine/about-content.js", "public/js/engine/about-tour.js", "public/meta/features.json", "meta/guide-cards.mjs", "public/js/meta/seapanel.js", "public/js/meta/xmas.js", "public/js/meta/sea/treasure.js", "public/js/meta/sendlings/panel.js", "public/js/meta/sendlings/launchplan.js", "public/js/game/play/season.js", "public/js/game/play/daycare.js", "public/js/game/play/forge.js"]) {
    const said = read(f).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n").replace(/\s\/\/ .*$/gm, "");
    assert.doesNotMatch(said, old, f);
  }
  const npcs = JSON.parse(read("meta/npcs.json"));
  assert.doesNotMatch(JSON.stringify(npcs.npcs), old, "the characters' own lines");
});
