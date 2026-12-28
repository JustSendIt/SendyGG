/**
 * The auto lag handler's new look (meta/engine.js applyTier: the render scale, so the canvas's size) goes in before a
 * frame is drawn, never after: a canvas resized after its draw is wiped, and the screen showed a black frame (the World
 * Kit's editor, adding and recolouring pieces, set it off; tools/kit-stress.js counts them in a browser).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../public/js/meta/engine.js", import.meta.url), "utf8");

test("engine: a new look from the lag handler is applied before the frame is drawn, never after it", () => {
  const start = src.indexOf("function render(dt, flat = false) {");
  assert.ok(start > 0, "engine.js has render(dt, flat)");
  const body = src.slice(start, src.indexOf("\n  }\n", start));
  const apply = body.indexOf("applyTier()"), draw = body.indexOf("composer.render(");
  assert.ok(draw > 0, "render draws through the composer");
  assert.ok(apply > 0 && apply < draw, "applyTier() comes before composer.render() in render()");
  assert.equal(body.indexOf("applyTier()", draw), -1, "nothing resizes the canvas after the draw");
});
