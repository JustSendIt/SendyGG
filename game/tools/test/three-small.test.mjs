// The 3D library as the pages ask for it (tools/three-small.mjs): three.js without its comments and spaces. It's the same
// one, made from the files beside it; and a page never asks for both, or it'd have two of everything.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUILD, PARTS, hashOf } from "../three-small.mjs";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public");

test("the small three.js: made from the one beside it, with everything it has, under the same names", async () => {
  for (const part of PARTS) {
    const text = readFileSync(new URL(`${part}.small.js`, BUILD), "utf8");
    assert.equal(/from ([0-9a-f]{64})\n/.exec(text.slice(0, 300))?.[1], hashOf(part), `${part}.small.js is of an older ${part}.js: node game/tools/three-small.mjs`);
    assert.ok(text.includes("SPDX-License-Identifier: MIT"), "its license goes with it");
    assert.ok(!text.includes("three.core.js\"") && text.length < 0.8 * readFileSync(new URL(`${part}.js`, BUILD)).length);
  }
  const [full, small] = await Promise.all(["three.module.js", "three.module.small.js"].map((f) => import(new URL(f, BUILD))));
  assert.deepEqual(Object.keys(small).sort(), Object.keys(full).sort());
  assert.equal(small.REVISION, full.REVISION);
  // (every shader's text and every class's name: the same, letter for letter)
  assert.deepEqual(small.ShaderChunk, full.ShaderChunk);
  for (const [k, v] of Object.entries(full)) if (typeof v === "function") assert.equal(small[k].name, v.name), assert.deepEqual(Object.getOwnPropertyNames(small[k].prototype ?? {}), Object.getOwnPropertyNames(v.prototype ?? {}), k);
});

test("every page asks for the small one, and nothing asks for the other by its address", () => {
  const all = [], walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? !/^(vendor|models|img|audio|media)$/.test(e.name) && walk(path.join(d, e.name)) : /\.(html|m?js|json)$/.test(e.name) && all.push(path.join(d, e.name))));
  walk(PUBLIC);
  let maps = 0;
  for (const f of all) {
    const text = readFileSync(f, "utf8");
    assert.ok(!/vendor\/three\/build\/three\.(module|core)\.js/.test(text), path.relative(PUBLIC, f));
    if (/"three":\s*"\/vendor\/three\/build\/three\.module\.small\.js"/.test(text)) maps++;
  }
  assert.ok(maps >= 11, `${maps} pages`);
});
