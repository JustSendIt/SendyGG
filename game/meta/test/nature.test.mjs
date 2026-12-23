// Rocks and cactuses as real as the trees (the owner, 2026-12-06: "make all the plants like cactuses and natural forms
// like rocks etc more realistic to match the realism of the other natural elements in the world"): js/meta/nature.js's
// shapes are the same on every machine, within their triangle budgets, sit in the ground (never floating, never lost
// under it), carry their flowers and fruit on the plant, and their colliders match them; props.js scatters them with the
// old props' draws, so every spot after them stays put; the Sendlands' and the Kingdom Realm's kits take them baked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import * as N from "../../public/js/meta/nature.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

/** A geometry's points and triangles per form (aForm): { [form]: { pos: [[x, y, z]], tris, bits: [[part]] } }. */
function byForm(g) {
  const P = g.attributes.position, F = g.attributes.aForm, B = g.attributes.aBits, I = g.index.array, out = {};
  for (let i = 0; i < P.count; i++) ((out[F.getX(i)] ??= { pos: [], bits: [], tris: 0 }).pos.push([P.getX(i), P.getY(i), P.getZ(i)]), out[F.getX(i)].bits.push(B.getX(i)));
  for (let i = 0; i < I.length; i += 3) out[F.getX(I[i])].tris++;
  return out;
}
const digest = (arr) => {
  let h = 0;
  for (const v of arr) h = (Math.imul(h, 31) + Math.round(v * 1e4)) | 0;
  return h;
};

test("nature: every shape is the same on every machine (no Math.random, no clock)", async () => {
  const again = await import(`../../public/js/meta/nature.js?again=${Date.now()}`);
  for (const [a, b] of [[N.rockSet().geometry, again.rockSet().geometry], [N.cactusSet().geometry, again.cactusSet().geometry]])
    for (const k of ["position", "normal", "color", "aForm", "aBits"]) assert.equal(digest(a.attributes[k].array), digest(b.attributes[k].array), k);
  for (const k of N.PLANT_KINDS) assert.equal(digest(N.bakedPlant(k, 3).pos), digest(again.bakedPlant(k, 3).pos), k);
  for (const k of [...N.ROCK_FORMS, "mesa"]) assert.equal(digest(N.bakedNature(k, N.ROCK_LOOK.treasury, 2).col), digest(again.bakedNature(k, N.ROCK_LOOK.treasury, 2).col), k);
  assert.equal(N.formAt(12.5, -40.25, [1, 2, 3]), again.formAt(12.5, -40.25, [1, 2, 3]));
  assert.equal(src("public/js/meta/nature.js").match(/Math\.random|Date\.now|performance\.now/g), null);
});

test("nature: within their triangle budgets (one instance draws every form, so every form's vertices count)", () => {
  const rock = N.rockSet(), cactus = N.cactusSet();
  const R = byForm(rock.geometry), C = byForm(cactus.geometry);
  for (const [f, o] of Object.entries(R)) assert.ok(o.tris <= 1000, `rock ${N.ROCK_FORMS[f]}: ${o.tris} triangles`);
  for (const [f, o] of Object.entries(C)) assert.ok(o.tris <= 3500, `cactus ${N.CACTUS_FORMS[f]}: ${o.tris} triangles`);
  assert.ok(rock.geometry.attributes.position.count <= 2200, `rocks: ${rock.geometry.attributes.position.count} vertices an instance`);
  assert.ok(cactus.geometry.attributes.position.count <= 5500, `cactuses: ${cactus.geometry.attributes.position.count} vertices an instance`);
  for (const k of N.PLANT_KINDS) assert.ok(N.bakedPlant(k).pos.length / 9 <= 1100, `${k}: ${N.bakedPlant(k).pos.length / 9} triangles`);
  for (const k of [...N.ROCK_FORMS, "mesa"]) assert.ok(N.bakedNature(k).pos.length / 9 <= 750, `baked ${k}`);
});

test("nature: nothing floats and nothing is lost under the ground; flowers and fruit grow on the plant", () => {
  const R = byForm(N.rockSet().geometry);
  for (const [f, o] of Object.entries(R)) {
    const ys = o.pos.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    assert.ok(lo < -0.05 && lo > -0.2, `rock ${N.ROCK_FORMS[f]}: its foot ${lo.toFixed(2)} m (sunk a little, so it sits in the ground)`);
    assert.ok(hi > 0.1, `rock ${N.ROCK_FORMS[f]}: ${hi.toFixed(2)} m tall`);
    // most of it above the ground: no more than its pressed-flat foot under it
    assert.ok(ys.filter((y) => y < 0).length < ys.length * 0.32, `rock ${N.ROCK_FORMS[f]}: mostly above the ground (${ys.filter((y) => y < 0).length} of ${ys.length} under)`);
  }
  const C = byForm(N.cactusSet().geometry);
  for (const [f, o] of Object.entries(C)) {
    const body = o.pos.filter((_, i) => o.bits[i] === 0 || o.bits[i] === 3), ys = body.map((p) => p[1]);
    assert.ok(Math.min(...ys) < 0 && Math.min(...ys) > -0.3, `cactus ${N.CACTUS_FORMS[f]}: planted (its foot ${Math.min(...ys).toFixed(2)} m)`);
    const extras = o.pos.filter((_, i) => o.bits[i] === 1 || o.bits[i] === 2);
    assert.ok(extras.length > 0, `cactus ${N.CACTUS_FORMS[f]}: flowers and fruit`);
    for (const p of extras) {
      const d = Math.min(...body.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])));
      assert.ok(d < 0.16, `cactus ${N.CACTUS_FORMS[f]}: a flower or fruit ${d.toFixed(2)} m off the plant at ${p.map((v) => v.toFixed(2))}`);
    }
  }
  for (const k of N.PLANT_KINDS) {
    const p = N.bakedPlant(k).pos;
    let lo = Infinity;
    for (let i = 1; i < p.length; i += 3) lo = Math.min(lo, p[i]);
    assert.ok(lo <= 0.04 && lo > -0.12, `${k}: its foot at ${lo.toFixed(2)} m`);
    assert.ok([...p, ...N.bakedPlant(k).nrm, ...N.bakedPlant(k).col].every(Number.isFinite), `${k}: finite`);
  }
});

test("nature: each form's collider matches it (a rock you stand on, a cactus's trunk, no collider for pebbles)", () => {
  for (const [set, names] of [[N.rockSet(), N.ROCK_FORMS], [N.cactusSet(), N.CACTUS_FORMS]]) {
    const F = byForm(set.geometry);
    set.forms.forEach((c, f) => {
      assert.equal(c.form, names[f]);
      const top = Math.max(...F[f].pos.map((p) => p[1])), reach = Math.max(...F[f].pos.map((p) => Math.hypot(p[0], p[2])));
      assert.ok(Math.abs(c.h - top) < 0.01, `${c.form}: collider ${c.h} m tall, the shape ${top.toFixed(2)}`);
      assert.ok(c.r <= reach && c.r >= reach * (c.form.startsWith("saguaro") ? 0.2 : 0.6), `${c.form}: collider r ${c.r} in a reach of ${reach.toFixed(2)}`);
    });
  }
  const got = [];
  const pts = [];
  for (let i = 0; i < 40; i++) pts.push({ x: i * 7.3 - 120, y: 0, z: (i * 13.1) % 90, s: 1, ry: i });
  const rocks = N.plantNature("rock", "keep", pts, { colliders: { circle: (c) => got.push(c) } });
  const forms = pts.map((p) => N.formAt(p.x, p.z, N.ROCK_LOOK.keep.forms));
  assert.equal(got.length, forms.filter((f) => N.ROCK_FORMS[f] !== "pebbles").length, "a collider for every rock but a clutch of pebbles");
  assert.ok(got.every((c) => c.walk && c.wall && c.tag === "rock"), "rocks are stood on");
  // the instance colour carries the form (r), the bloom (g) and the shade (b), read back as the shader reads it
  const cactuses = N.plantNature("cactus", "treasury", pts, { colliders: { circle: () => {} } });
  const col = new THREE.Color();
  for (const [im, w] of [[rocks, N.ROCK_LOOK.keep.forms], [cactuses, [3, 2, 3, 2]]])
    pts.forEach((p, i) => {
      im.getColorAt(i, col);
      assert.equal(Math.floor(col.r * 8), N.formAt(p.x, p.z, w));
      assert.ok(col.g > 0 && col.g < 1 && col.b >= 0 && col.b < 1);
    });
  const blooms = pts.map((_, i) => (cactuses.getColorAt(i, col), Math.floor(col.g * 4)));
  assert.ok(blooms.some((b) => b >= 2) && blooms.some((b) => b < 2), "some in flower, some not");
});

test("nature: the far stand-ins are lighter, the same forms, still planted, and drawn instead of the near ones (never both)", () => {
  for (const [near, far, names, k] of [[N.rockSet(), N.rockSet(N.FAR_DETAIL), N.ROCK_FORMS, 0.4], [N.cactusSet(), N.cactusSet(true), N.CACTUS_FORMS, 0.4]]) {
    const a = near.geometry.attributes.position.count, b = far.geometry.attributes.position.count;
    assert.ok(b <= a * k, `${names[0]}…: far ${b} vertices an instance against near ${a}`);
    const A = byForm(near.geometry), B = byForm(far.geometry);
    names.forEach((n, f) => {
      const top = (o) => Math.max(...o.pos.map((p) => p[1])), foot = (o) => Math.min(...o.pos.map((p) => p[1]));
      assert.ok(Math.abs(top(A[f]) - top(B[f])) < 0.2 * top(A[f]), `${n}: as tall far (${top(B[f]).toFixed(2)}) as near (${top(A[f]).toFixed(2)})`);
      assert.ok(foot(B[f]) < 0 && foot(B[f]) > -0.3, `${n}: the far one planted too (${foot(B[f]).toFixed(2)})`);
    });
  }
  assert.equal(N.cactusSet(), N.cactusSet(), "built once");
  assert.equal(N.rockSet(), N.rockSet(6), "built once");
  const pts = [0, 1, 2].map((i) => ({ x: i * 9, y: 0, z: 0, s: 1, ry: 0 }));
  for (const kind of ["rock", "cactus"]) {
    const im = N.plantNature(kind, "treasury", pts), far = im.userData.far;
    assert.ok(far?.isInstancedMesh && far.count === im.count && far.visible === false, `${kind}: a far stand-in, hidden till props.js shows it`);
    assert.equal(far.instanceMatrix, im.instanceMatrix);
    assert.equal(far.instanceColor, im.instanceColor);
    assert.equal(far.material, im.material);
    assert.equal(far.customDepthMaterial, im.customDepthMaterial);
  }
  const props = src("public/js/meta/props.js");
  assert.match(props, /c\.mesh\.visible = d < far \* 0\.4;\s*c\.far\.visible = !c\.mesh\.visible && d < far;/);
  assert.match(props, /far\.instanceMatrix = c\.instanceMatrix;/);
});

test("nature: props.js draws for each rock and cactus what the old props drew, so every spot after them is where it was", () => {
  const props = src("public/js/meta/props.js");
  const branch = props.slice(props.indexOf("if (shape.nature) {"), props.indexOf("if (kind === \"lamp\") {"));
  // a rock: the factory model's two (its scale, its turn); a cactus: the old shape's three (scale, turn, height)
  assert.match(branch, /const sc = kind === "rock" \? 0\.8 \+ rnd\(\) \* 0\.45 : 0\.8 \+ rnd\(\) \* 0\.5, ry = rnd\(\) \* Math\.PI \* 2;/);
  assert.match(branch, /sy: kind === "cactus" \? sc \* \(0\.9 \+ rnd\(\) \* 0\.25\) : sc/);
  assert.equal(branch.match(/rnd\(\)/g).length, 4);
  assert.doesNotMatch(src("public/js/meta/nature.js"), /rnd\(/, "nature.js draws nothing from the scatter's stream");
  // the forms they used are gone from the islands: no dodecahedron rock, no capsule cactus
  assert.doesNotMatch(props, /DodecahedronGeometry|CapsuleGeometry/);
});

test("nature: the Sendlands' and the Kingdom Realm's kits build their rocks, plants and wood from nature.js", async () => {
  const K = await import("../../public/realm/citadel/kit.js");
  const kinds = ["fern", "mushroom", "log", "stone", "reeds", "boulder", "rock", "rockspire", "pebbles", "mesa", "redrock", "drybush", "cliff", "deadtree", "succulent", "dunerock", "darkrock", "stump", "reefrock"];
  for (const k of kinds) {
    const b = new K.Batch();
    b.at(0, 0);
    K.BUILD[k](b, 0.5);
    const g = b.geometry("toon");
    assert.ok(g && g.attributes.position.count > 100, `${k}: drawn in detail`);
    assert.ok([...g.attributes.color.array].every((v) => Number.isFinite(v) && v >= 0 && v <= 1.2), `${k}: its colours`);
    assert.equal(b.geometry("flat"), null, `${k}: no faceted primitives left`);
  }
  const kit = src("public/realm/citadel/kit.js"), art = src("public/realm/areas/art.js");
  for (const k of ["fern", "mushroom", "log", "stone", "reeds", "boulder", "pebbles", "mesa", "redrock", "drybush", "cliff", "succulent", "dunerock", "darkrock", "stump"])
    assert.doesNotMatch(kit.match(new RegExp(`\\n  ${k}\\(b[^)]*\\) \\{[^\\n]*`))[0], /b\.put\('flat', '(dod|cone6)'/, k);
  for (const k of ["stump_tall", "stump_short", "boulder", "boulders", "log", "stalagmite_small"]) assert.match(art.match(new RegExp(`\\n    ${k}\\([^)]*\\) \\{[^\\n]*`))[0], /putNature\(/, k);
  assert.match(art.slice(art.indexOf("stalagmite_big(r) {"), art.indexOf("stalagmite_small(")), /putNature\(bakedNature\('outcrop'/);
  assert.doesNotMatch(art.slice(art.indexOf("stalagmite_big(r) {"), art.indexOf("crystal_blue(")), /put\('flat', 'cone'/);
});
