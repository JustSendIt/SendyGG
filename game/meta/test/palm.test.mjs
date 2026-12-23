// The palm (public/js/meta/palm.js): one real coconut palm for the whole game, with the neon it has always worn: two
// magenta and two cyan rings up the trunk and three glowing coconuts. Its model file is written from it; every detail
// keeps to its budget, its height and its reach (the colliders and the quirks are measured against them).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PALM, PALM_NEON, PALM_RINGS, palmGeos, palmParts, trunkAt } from "../../public/js/meta/palm.js";
import { palmGLB } from "../../tools/palm-glb.mjs";

const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url));
const BUDGET = { full: 3400, light: 1500, far: 900 };

test("palm: every detail keeps its budget, its height and its reach; every face looks out, its blades from both sides", () => {
  for (const [detail, most] of Object.entries(BUDGET)) {
    const P = palmParts(detail);
    let tris = 0, top = 0, reach = 0;
    for (const [k, B] of Object.entries(P)) {
      tris += B.i.length / 3;
      assert.ok(B.p.length < 65536 * 3 && B.p.length === B.n.length && B.p.length === B.c.length);
      for (const v of [...B.p, ...B.n, ...B.c]) assert.ok(Number.isFinite(v));
      for (let i = 0; i < B.p.length; i += 3) (top = Math.max(top, B.p[i + 1])), (reach = Math.max(reach, Math.hypot(B.p[i], B.p[i + 2])));
      let back = 0;
      for (let t = 0; t < B.i.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((j) => B.p.slice(B.i[t + j] * 3, B.i[t + j] * 3 + 3)), n = B.n.slice(B.i[t] * 3, B.i[t] * 3 + 3);
        const u = b.map((v, j) => v - a[j]), w = c.map((v, j) => v - a[j]);
        if ((u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2] < 0) back++;
      }
      if (k === "frond") assert.ok(back > 0 && back < B.i.length / 6, `${detail}: the blades' undersides are there (${back})`);
      else assert.equal(back, 0, `${detail} ${k}`);
    }
    assert.ok(tris <= most, `${detail}: ${tris} triangles`);
    assert.ok(Math.abs(top - PALM.height) < 0.2, `${detail}: ${top.toFixed(2)} m tall`);
    assert.ok(reach < 2.75 && reach > 2.2, `${detail}: reaches ${reach.toFixed(2)} m`);
  }
  for (let y = 0.5; y <= 4.2; y += 0.1) assert.ok(Math.hypot(trunkAt(y).x, trunkAt(y).z) + trunkAt(y).r < 0.6, "the trunk stays in the room the quirks leave it");
});

test("palm: the same neon: rings at 1 and 3 m in magenta, 2 and 4 m in cyan, three coconuts; a world whose lights are white gets white", () => {
  assert.deepEqual(PALM_RINGS, [[1, "magenta"], [2, "cyan"], [3, "magenta"], [4, "cyan"]]);
  const pink = palmGeos("light").neon.attributes.color.array, white = palmGeos("light", "#ffffff").neon.attributes.color.array;
  const kinds = (c) => new Set(Array.from({ length: c.length / 3 }, (_, i) => [...c.slice(i * 3, i * 3 + 3)].map((v) => v.toFixed(2)).join()));
  assert.equal(kinds(pink).size, 2);
  assert.ok(kinds(white).has("2.16,2.16,2.16"));
  assert.equal(palmGeos("light"), palmGeos("light"), "made once");
  assert.notEqual(PALM_NEON.magenta, PALM_NEON.cyan);
});

test("palm: its model file is the palm's (node game/tools/palm-glb.mjs), and everywhere palms grow uses it", () => {
  assert.ok(read("public/models/meta/prop-neonPalm.glb").equals(palmGLB()), "palm.js changed since prop-neonPalm.glb was written: run node game/tools/palm-glb.mjs, then node game/assets-src/model-versions.mjs");
  for (const f of ["public/js/meta/props.js", "public/js/meta/beach/scene.js", "public/js/kit/install.js", "public/js/engine/coast.js"]) assert.match(read(f).toString(), /from "\.{1,2}\/(meta\/)?palm\.js"/, f);
  // (Send Racing's and Send Surfing's groves are the coast's)
  assert.match(read("public/js/racing/dressing.js").toString(), /grove as plantGrove[^;]*from "\.\.\/engine\/coast\.js"/);
  assert.match(read("public/js/surfing/shore.js").toString(), /import \{[^}]*\bgrove\b[^}]*\} from "\.\.\/engine\/coast\.js"/);
  assert.match(read("public/js/meta/bake.js").toString(), /tint = g\.attributes\.color/, "a model's painted vertices keep their paint when it is baked (the Sendlands')");
});
