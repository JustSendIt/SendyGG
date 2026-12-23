/**
 * The World Kit's quest steps, judged where the game lets you do them: for every castle piece and fountain, at any size
 * the kit allows, a player pressing E at its door (6 m out at most: install.js) is within the server's reach of it
 * (kitworlds.mjs reachOf), so no step can be one the server never takes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { reachOf } from "../kitworlds.mjs";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
// (the pieces' own imports, as the browser resolves them)
registerHooks({ resolve: (spec, ctx, next) => (spec.startsWith("/realm/") ? { url: pathToFileURL(path.join(PUB, spec)).href, shortCircuit: true } : next(spec, ctx)) });
const at = (rel) => import(pathToFileURL(path.join(PUB, rel)).href);

test("kit quests: every castle piece's and fountain's door is within the server's reach, at every size", async () => {
  const { buildCastle } = await at("js/kit/castle.js");
  const { buildFountain } = await at("js/kit/water.js");
  const { CASTLE, FOUNTAIN } = await at("js/kit/catalogue.js");
  for (const ref of [...CASTLE, ...FOUNTAIN]) {
    const { door } = FOUNTAIN.has(ref) ? buildFountain(ref, {}) : buildCastle(ref, {});
    for (const s of [0.25, 1, 2.8, 4]) {
      const far = Math.hypot(...door) * s + 6;
      assert.ok(far <= reachOf({ kind: "kit", ref, s }), `${ref} at ×${s}: its door's press is ${far.toFixed(1)} m out, the reach ${reachOf({ kind: "kit", ref, s }).toFixed(1)} m`);
    }
  }
});
