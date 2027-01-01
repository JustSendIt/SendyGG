// The shared measuring steps for playtest.mjs: tools/fit-steps.js (does a screen fit the window without page
// scrolling, and is its main action in view) and tools/building-audit-steps.js (every building against the buildings
// bar). They run in a browser; here they are checked to be whole (a steps file is the body of an async function) and
// to keep the three sizes the owner's rule names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOOLS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(path.join(TOOLS, f), "utf8");
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

test("fit-steps: the steps files are whole async function bodies", () => {
  for (const f of ["fit-steps.js", "building-audit-steps.js"]) assert.doesNotThrow(() => new AsyncFunction("sleep", "until", "shot", "click", "press", "text", "size", src(f)), f);
});

test("fit-steps: three sizes by default, page scroll and the main action in view decide", () => {
  const fit = src("fit-steps.js");
  assert.match(fit, /\[\[1280, 800\], \[1440, 900\], \[390, 844\]\]/);
  assert.match(fit, /Math\.max\(doc\.scrollHeight, document\.body\.scrollHeight\) - innerHeight/, "the page scrolls when the document or the body is taller than the window");
  assert.match(fit, /row\.fits = row\.over === 0 && row\.overX === 0 && row\.rootOver === 0 && mainInView !== false;/);
  // the playtest tool gives a steps file size(width, height) to show the page at another size, with touch or not
  const pt = src("playtest.mjs");
  assert.match(pt, /await cdp\("Runtime\.addBinding", \{ name: "__size" \}\);/);
  assert.match(pt, /const size = async \(w, h, touch\) => \{ window\.__size\(JSON\.stringify\(\[w, h, touch\]\)\);/);
});
