// `npm audit` names zod (GHSA-mrhx-c7xc-m3w5: memory while validating oversized collections; fixed only in 4.6.6, and
// the Hardhat tools that bring it in need ^3.23.8, so it stays until they move). It is in the tree as a dev tool's
// dependency and as an optional peer of @anthropic-ai/sdk; nothing the game server or its pages run may import it, so
// nothing a visitor sends is ever validated by it.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function* sources(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "vendor" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* sources(p);
    else if (/\.(mjs|js|cjs)$/.test(e.name)) yield p;
  }
}

test("deps: nothing under game/ imports zod (nor the SDK's zod helper): the advisory's code is never run by the game", () => {
  const uses = [];
  let n = 0;
  for (const f of sources(GAME)) {
    n++;
    if (f.endsWith(path.join("gate", "test", "deps.test.mjs"))) continue;
    if (/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](?:zod(?:\/[^"']*)?|@anthropic-ai\/sdk\/helpers\/zod)["']/.test(readFileSync(f, "utf8"))) uses.push(path.relative(GAME, f));
  }
  assert.ok(n > 500, `read the tree (${n} files)`);
  assert.deepEqual(uses, []);
});
