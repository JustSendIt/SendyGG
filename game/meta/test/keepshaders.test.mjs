// What keepShaders (public/js/engine/keepshaders.js) saves is only the asking: the graphics chip must get the very same
// commands, one for one. The real three.js draws a small world here, on a chip that writes down all it's told.
//   node --test game/meta/test/keepshaders.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FOUND, keepShaders } from "../../public/js/engine/keepshaders.js";
import { chip, world } from "./chip.mjs";

/** Twenty-eight pictures of it, something else in every fourth. → each one's draws, how often a shader was looked up for it, and how many were made */
function pictures(keep) {
  const { g, draws, made } = chip(), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const r = new THREE.WebGLRenderer({ canvas, context: g }), W = world(), other = world(), cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100), out = [], asked = [], KEY = THREE.Material.prototype.customProgramCacheKey;
  r.shadowMap.enabled = true;
  // (a second scene with the same walls, but only in rows, and lit its own way)
  for (const o of other.all) if (o.material === other.wall) o.isInstancedMesh ? (o.material = W.wall) : other.scene.remove(o);
  other.scene.children.filter((o) => o.isLight).forEach((l) => (l.color.set("#ff2200"), (l.castShadow = false)));
  if (keep) keepShaders(r);
  let n = 0;
  THREE.Material.prototype.customProgramCacheKey = function () { return n++, KEY.call(this); };
  try {
    for (let i = 0; i < 28; i++) {
      W.step(i), (draws.length = n = 0);
      cam.position.x = i * 0.1, cam.updateMatrixWorld();
      if (i >= 24) r.render(other.scene, cam);
      r.render(W.scene, cam);
      out.push(draws.slice()), asked.push(n);
    }
  } finally {
    THREE.Material.prototype.customProgramCacheKey = KEY;
  }
  return { out, asked, made: made.n };
}

test("a shader kept for every kind of thing: each draw is the very same, and it's looked up only when something has changed", () => {
  const plain = pictures(false), kept = pictures(true);
  assert.ok(plain.out[3].length > 40 && new Set(plain.out[3].map((d) => d.text.join())).size > 8, "a world worth the test");
  assert.ok(plain.out[3].every((d) => Object.keys(d.numbers).length > 2 && Object.keys(d.points).length > 1));
  const lit = (i) => new Set(plain.out[i].filter((d) => d.numbers["directionalLights[0].color"]).map((d) => `${d.numbers["directionalLights[0].color"]} ${d.numbers.ambientLightColor}`)).size;
  assert.deepEqual([lit(3), lit(26)], [1, 2], "and in the last pictures one lit two ways");
  for (let i = 0; i < plain.out.length; i++) {
    assert.equal(kept.out[i].length, plain.out[i].length, `picture ${i}`);
    plain.out[i].forEach((d, k) => { for (const what in d) assert.deepEqual(kept.out[i][k][what], d[what], `picture ${i}, draw ${k}: ${what}`); });
  }
  for (let i = 3; i < 24; i += 4) assert.ok(plain.asked[i] > 16, `three.js asks ${plain.asked[i]} times`), assert.equal(kept.asked[i], 0, `picture ${i}: ${kept.asked}`);
  for (const i of [4, 8, 12]) assert.ok(kept.asked[i] > 0, "and it does ask when something has changed");
  assert.ok(kept.made <= plain.made, `${kept.made} shaders made, not ${plain.made}`);
});

test("what's kept is all that three.js sets when it looks a shader up", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../../public/vendor/three/build/three.module.js", import.meta.url), "utf8"), body = (name) => { const i = src.indexOf(`function ${name}(`), j = src.indexOf("\n\t\t}\n", i); return src.slice(i, j); };
  const sets = new Set([...`${body("getProgram")}${body("updateCommonMaterialProperties")}`.matchAll(/materialProperties\.(\w+)\s*=[^=]/g)].map((m) => m[1]));
  for (const k of ["programs", "uniforms"]) assert.ok(sets.delete(k)); // (one for all kinds)
  assert.deepEqual([...sets].filter((k) => !FOUND.includes(k)), []);
  assert.deepEqual(FOUND.filter((k) => !sets.has(k)), ["__version"]);
});
