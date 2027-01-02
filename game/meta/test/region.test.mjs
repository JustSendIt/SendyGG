// The Moon is its own region for the HUD (public/js/meta/region.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CLUB_REGION, MOON_REGION, hudRegion, partUnder, serverRegion } from "../../public/js/meta/region.js";

test("the moon is its own region, and it wins over whatever island is below", () => {
  assert.equal(MOON_REGION.name, "Send Moon");
  assert.equal(hudRegion(true, null), "moon");
  assert.equal(hudRegion(true, "town"), "moon");
  assert.equal(hudRegion(false, "town"), "town");
  assert.equal(hudRegion(false, null), null, "over the sea the last region stays");
});

test("the club inside the moon is a region of its own, over the moon's", () => {
  assert.equal(CLUB_REGION.name, "Holo Moon");
  assert.equal(hudRegion(true, null, true), "holomoon");
  assert.equal(hudRegion(true, "town", false), "moon");
  assert.equal(hudRegion(false, "town"), "town");
});

test("the server hears the part of the world you're really in, never a name only the HUD knows", () => {
  const at = ({ net = null, land = null, near = "quarter", hud = "farms" }) => ({ player: { pos: { x: 1, z: 2 } }, region: hud, netRegion: () => net, layout: { islandAt: () => land, regionAt: () => near } });
  assert.equal(serverRegion(at({ land: "fair" })), "fair");
  assert.equal(serverRegion(at({ net: "space", land: "fair" })), "space", "high over a district");
  assert.equal(serverRegion(at({ net: "ski" })), "ski");
  for (const hud of ["moon", "holomoon"]) assert.equal(serverRegion(at({ hud })), "quarter", "fallen off the Moon over the sea: the nearest district");
  assert.equal(serverRegion({ player: { pos: { x: 0, z: 0 } }, layout: {} }), "town");
  assert.equal(partUnder(at({})), null, "over the sea there is none");
  assert.equal(partUnder(at({ net: "sports" })), "sports");
});

test("the mountains say whether you're on them while they're still being built: the world's socket asks as it opens", () => {
  const src = fs.readFileSync(new URL("../../public/js/meta/ski/index.js", import.meta.url), "utf8");
  const from = src.indexOf("let onMtn = false;"), to = src.indexOf("\n", src.indexOf("meta.netRegion = ", from));
  assert.ok(from > 0 && to > from);
  const ask = (on) => new Function("meta", "player", "farOut", "M", `${src.slice(from, to)}\nreturn meta.netRegion();`)({}, { pos: { x: 1, z: 2 } }, () => on, { onMountains: () => on });
  assert.equal(ask(false), null, "in the city");
  assert.equal(ask(true), "ski");
});
