// The trees and bushes (public/js/meta/trees.js): they stand exactly where the old lollipop props stood (the same draws
// from the same stream, so everything placed after them, the colliders and the quirks' plan don't move), each region
// gets its own species mix (the same for every player), and every species builds within its triangle budget.
import { test } from "node:test";
import assert from "node:assert/strict";

// just enough of a browser for the module to load (it draws its leaf atlas only when the world finishes building)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } }, hidden: false, querySelector: () => null };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const THREE = await import("three");
const { HIDE, KEPT, SPECIES, createTrees, hides, speciesFor } = await import("../../public/js/meta/trees.js");
const { rng } = await import("../../public/js/meta/layout.js");

function plantAll(kind, region, n, seed) {
  const circles = [];
  const trees = createTrees({ root: new THREE.Group(), flora: null, colliders: { circle: (c) => circles.push(c) } });
  const pts = Array.from({ length: n }, (_, i) => [((i * 37) % 90) - 45 + i * 0.013, ((i * 53) % 80) - 40]);
  const rnd = rng(seed);
  trees.plant(kind, region, pts, rnd);
  return { trees, circles, pts, next: rnd() };
}

test("trees: the same draws as the old props (a tree or a pine: scale, turn, height; a bush: scale, turn), so nothing after them moves", () => {
  for (const [kind, region, per] of [["tree", "kingdom", 3], ["pine", "kingdom", 3], ["bush", "valley", 2], ["tree", "valley", 3], ["bush", "town", 2]]) {
    const { trees, circles, pts, next } = plantAll(kind, region, 12, 77);
    const old = rng(77);
    const scattered = trees.list.filter((t) => !t.kept); // (a find's kept tree draws nothing: below)
    for (const t of scattered) {
      // the old props' instance: scale 0.8 + 0.5 r (a bush 0.8 + 0.45 r), a turn, and a tree's height 0.9–1.15 × its scale
      let sc = kind === "bush" ? 0.8 + old() * 0.45 : 0.8 + old() * 0.5;
      const yaw = old() * Math.PI * 2;
      let sy = kind === "bush" ? sc : sc * (0.9 + old() * 0.25);
      if (SPECIES[t.sp].hide) (sc = Math.max(1, sc) * 1.05), (sy = sc); // (a bush to hide in is never small: the stream's draws are the same)
      assert.deepEqual([t.sx, t.yaw, t.sy, t.sz], [sc, yaw, sy, sc], `${kind} in ${region}`);
    }
    assert.equal(next, old(), `${kind}: the stream is where the old props left it (${per} draws a plant)`);
    assert.deepEqual(scattered.map((t) => [t.x, t.z]), pts);
    // trunks are walls (a tree's or a pine's, as before); a bush has none
    assert.equal(circles.length, kind === "bush" ? 0 : trees.list.length);
    for (const [i, c] of circles.entries()) {
      const t = trees.list[i];
      assert.equal(c.r, (kind === "pine" ? 0.3 : 0.35) * t.sx);
      assert.equal(c.tag, kind);
      assert.ok(c.wall && c.y1 > SPECIES[t.sp].H * t.sy * 0.9 && c.y1 < SPECIES[t.sp].H * t.sy + 1e-9, "up to the crown's top (a rocket perches there)");
    }
  }
});

test("trees: a map find's tree stands on the find's spot as its species, whatever the scatter drew there (the Falling Leaves' maple)", async () => {
  const { readFile } = await import("node:fs/promises");
  const finds = JSON.parse(await readFile(new URL("../finds.json", import.meta.url), "utf8")).finds.filter((f) => f.tree);
  assert.ok(finds.length >= 1);
  for (const f of finds) {
    const k = KEPT.find((k) => k.find === f.id);
    assert.ok(k, `${f.id}: trees.js KEPT keeps its tree`);
    assert.deepEqual([k.x, k.z], [f.x, f.z], `${f.id}: on the find's spot`);
    assert.match(f.hint, new RegExp(k.sp), `${f.id}: the hint names the tree it is (${k.sp})`);
    // a scatter that drew a tree of another species 0.3 m off the spot (the live world's moved 0.2 m once its layout
    // changed, and became a cherry) and others round it: the kept tree stands on the spot, the near one gives way, the
    // stream is drawn as before
    const near = [k.x, k.z - 0.3];
    const pts = [[k.x - 20, k.z + 5], near, [k.x + 2.5, k.z + 1], [k.x + 9, k.z - 6]];
    assert.notEqual(speciesFor(k.kind, k.region, ...near), k.sp, "(the near spot draws another species)");
    const circles = [];
    const trees = createTrees({ root: new THREE.Group(), flora: null, colliders: { circle: (c) => circles.push(c) } });
    const rnd = rng(5);
    trees.plant(k.kind, k.region, pts, rnd);
    trees.plant(k.kind, k.region, [[k.x + 1, k.z]], rnd); // (a second scatter of the region: no second maple, and its near tree gives way too)
    const old = rng(5);
    for (let i = 0; i < pts.length * 3 + 3; i++) old();
    assert.equal(rnd(), old(), "every scattered spot's draws are taken, the kept tree's room too");
    const room = trees.list.filter((t) => Math.hypot(t.x - k.x, t.z - k.z) < 3);
    assert.equal(room.length, 1);
    assert.deepEqual([room[0].sp, room[0].x, room[0].z, room[0].kept], [k.sp, k.x, k.z, k]);
    assert.deepEqual(trees.list.filter((t) => !t.kept).map((t) => [t.x, t.z]), [pts[0], pts[3]]);
    assert.equal(circles.length, 3, "its trunk is a wall, as every tree's");
    // and a poke at the find's spot shakes it
    assert.equal(trees.list.reduce((b, t) => (Math.hypot(t.x - f.x, t.z - f.z) < Math.hypot(b.x - f.x, b.z - f.z) ? t : b)), room[0]);
  }
  // a region a kept tree isn't in plants none
  const other = createTrees({ root: new THREE.Group(), flora: null, colliders: { circle() {} } });
  other.plant("tree", "kingdom", [[0, 0]], rng(1));
  assert.ok(!other.list.some((t) => t.kept));
});

test("trees: each region its own species, picked by spot (the same for every player)", () => {
  const seen = {};
  for (let i = 0; i < 400; i++) {
    const x = (i * 7.31) % 200, z = (i * 3.17) % 150;
    for (const [kind, region] of [["tree", "kingdom"], ["pine", "kingdom"], ["bush", "kingdom"], ["tree", "valley"], ["bush", "valley"], ["bush", "town"]]) {
      const sp = speciesFor(kind, region, x, z);
      assert.equal(sp, speciesFor(kind, region, x, z));
      (seen[`${kind}:${region}`] ??= new Set()).add(sp);
    }
  }
  assert.deepEqual([...seen["tree:kingdom"]].sort(), ["birch", "oak"]);
  assert.deepEqual([...seen["pine:kingdom"]], ["pine"]);
  assert.deepEqual([...seen["tree:valley"]].sort(), ["apple", "cherry", "maple"]);
  assert.deepEqual([...seen["bush:valley"]].sort(), ["azalea", "hideout", "shrub"]);
  assert.deepEqual([...seen["bush:kingdom"]].sort(), ["azalea", "hideout", "shrub"]);
  assert.deepEqual([...seen["bush:town"]], ["boxwood"]);
});

test("trees: every species builds near and far, leaves and bark apart, within budget", () => {
  for (const [sp, S] of Object.entries(SPECIES)) {
    const [far, near] = [1, 2].map((d) => S.build(d, rng(9)));
    const tn = near.index.count / 3, tf = far.index.count / 3;
    assert.ok(tn > tf * 2, `${sp}: the far one is lighter (${tf} vs ${tn})`);
    assert.ok(tn <= 900 && tf <= 200, `${sp}: ${tn} / ${tf} triangles`);
    for (const g of [far, near]) {
      for (const a of ["position", "normal", "uv", "color", "aWind", "aLeaf"]) assert.ok(g.attributes[a], `${sp} has ${a}`);
      const lf = g.attributes.aLeaf, w = g.attributes.aWind, p = g.attributes.position;
      let leaves = 0;
      for (let i = 0; i < lf.count; i++) {
        if (lf.getX(i) > 0.5) leaves++;
        assert.ok(w.getX(i) >= 0 && w.getX(i) <= 1.5, "a bend weight");
        if (p.getY(i) < 0.05) assert.ok(w.getX(i) < 0.03, "the foot never moves");
      }
      assert.ok(leaves > lf.count * 0.3, `${sp}: leaves (${leaves} of ${lf.count} vertices)`);
    }
    const top = near.boundingBox ?? (near.computeBoundingBox(), near.boundingBox);
    assert.ok(Math.abs(top.max.y - S.H) < S.H * 0.25, `${sp}: as tall as it says (${top.max.y.toFixed(2)} vs ${S.H})`);
  }
});

test("trees: the quirks' zipline check knows every species' real shape (CROWNS holds each model, swaying, with room)", async () => {
  const { CROWNS } = await import("../../public/js/meta/fun/quirk-place.js");
  const { speciesGeometry } = await import("../../public/js/meta/trees.js");
  for (const [sp, S] of Object.entries(SPECIES)) {
    if (S.bush) continue;
    const slabs = CROWNS[sp];
    assert.ok(slabs, `CROWNS has ${sp}`);
    for (const g of speciesGeometry(sp)) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = Math.max(0, p.getY(i)), r = Math.hypot(p.getX(i), p.getZ(i));
        assert.ok(slabs.some(([y0, y1, rr]) => y >= y0 && y <= y1 + 0.3 && r + 0.3 <= rr), `${sp}: a vertex at ${y.toFixed(2)} m, ${r.toFixed(2)} m out is inside a slab with room for the sway`);
      }
    }
    // the widest of the broadleaf species is the plain tree's shape
    if (sp !== "pine") for (const [y0, y1, r] of slabs) assert.ok(CROWNS.tree.some(([a, b, rr]) => a <= y0 && b >= Math.min(y1, 8.7) && rr >= r), `tree covers ${sp} at ${y0}–${y1}`);
  }
});

test("trees: a big bush to hide in: its solid core comes down to the grass and over a Sendling's head, and it hides one standing in its middle (not at its edge, not jumping out of it)", () => {
  const S = SPECIES.hideout;
  assert.ok(S.bush && S.hide);
  for (const d of [1, 2]) {
    const g = S.build(d, rng(9)), p = g.attributes.position, lf = g.attributes.aLeaf;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.count; i++) if (lf.getX(i) < 0.5) (lo = Math.min(lo, p.getY(i))), (hi = Math.max(hi, p.getY(i)));
    assert.ok(lo <= 0.02, `the core reaches the ground (${lo.toFixed(2)} m, detail ${d})`);
    assert.ok(hi >= HIDE.top, `the core stands over the hiding height (${hi.toFixed(2)} m, detail ${d})`);
  }
  // every one planted is big enough to hide in
  const { trees } = plantAll("bush", "valley", 40, 5);
  const hideouts = trees.list.filter((t) => t.sp === "hideout");
  assert.ok(hideouts.length >= 4, `some are hiding bushes (${hideouts.length} of 40)`);
  for (const t of hideouts) {
    assert.ok(t.sx >= 1.05 && t.sy >= 1.05, "never a small one");
    assert.ok(HIDE.top * t.sy >= HIDE.body + 0.3, "its core over a Sendling's head");
    assert.ok(hides(t, t.x, 0, t.z) && hides(t, t.x + 0.4, 0, t.z - 0.3), "stood in its middle: hidden");
    assert.ok(!hides(t, t.x + HIDE.r * t.sx, 0, t.z), "at its edge: seen");
    assert.ok(!hides(t, t.x, 1.2, t.z), "jumping up out of it: seen");
    assert.ok(hides(t, t.x + HIDE.r * t.sx - HIDE.edge + 0.2, 0, t.z, HIDE.out), "a little way back out, still hidden (no flicker at the edge)");
  }
});
