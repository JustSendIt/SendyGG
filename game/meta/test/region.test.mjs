// The Moon is its own region for the HUD (public/js/meta/region.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLUB_REGION, MOON_REGION, hudRegion } from "../../public/js/meta/region.js";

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
