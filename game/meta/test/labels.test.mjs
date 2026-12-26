// Speech over the world (js/meta/labels.js): all of it can be read, however near the screen's edge whoever says it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { insideOf } from "../../public/js/meta/labels.js";

test("labels: speech stays inside the screen's sides", () => {
  assert.equal(insideOf({ x: 195, y: 300, half: 120, h: 90, w: 390 }), 195, "room for it: right over the speaker");
  assert.equal(insideOf({ x: 330, y: 300, half: 120, h: 90, w: 390 }), 262, "off the right edge: 8 px in from it");
  assert.equal(insideOf({ x: 20, y: 300, half: 120, h: 90, w: 390 }), 128);
  assert.equal(insideOf({ x: 330, y: 300, half: 220, h: 90, w: 390 }), 195, "wider than the screen: the middle");
});
test("labels: speech keeps off the map and the chips beside it, where there's room", () => {
  const chips = { l: 312, r: 390, t: 200, b: 350 };
  assert.equal(insideOf({ x: 330, y: 340, half: 120, h: 90, w: 390, boxes: [chips] }), 192);
  assert.equal(insideOf({ x: 330, y: 500, half: 120, h: 90, w: 390, boxes: [chips] }), 262, "below them: only the edge counts");
  assert.equal(insideOf({ x: 330, y: 340, half: 170, h: 90, w: 390, boxes: [chips] }), 212, "no room beside them: the edge still holds");
});
