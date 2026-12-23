// The Sendlands' water (js/meta/land/water-shapes.js, land-water.js): every lake, pond, bog and river as a mesh facing
// up, each vertex its shore distance (where the foam laps), depth and current; the Universe's sea's look as a shader
// whose every uniform the material gives.
import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../../public/realm/citadel/geo.js";
import { heightAt, LAKE_LEVEL, RIVER_LEVEL } from "../../public/realm/citadel/terrain.js";
import { waterShapes, LAKE_RINGS } from "../../public/js/meta/land/water-shapes.js";
import { createWaterLook } from "../../public/js/meta/land/land-water.js";

const shapes = waterShapes();
const vert = (sh, i) => ({ x: sh.pos[i * 3], y: sh.pos[i * 3 + 1], z: sh.pos[i * 3 + 2], shore: sh.shore[i * 2], depth: sh.shore[i * 2 + 1], fx: sh.flow[i * 2], fz: sh.flow[i * 2 + 1] });

test("every water triangle faces up (counter-clockwise seen from above: drawn, not culled)", () => {
  for (const [name, sh] of Object.entries(shapes)) {
    assert.ok(sh.index.length > 0, `${name} has triangles`);
    for (let t = 0; t < sh.index.length; t += 3) {
      const a = vert(sh, sh.index[t]), b = vert(sh, sh.index[t + 1]), c = vert(sh, sh.index[t + 2]);
      const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
      assert.ok(cross < 1e-6, `${name} triangle ${t / 3} faces down`);
    }
  }
});

test("a lake's disc: deep in the middle, its shore at the ellipse, the last ring a little past it under the bank", () => {
  const L = G.LAKES.find((l) => l.id === "deep"), sh = shapes.water, lv = LAKE_LEVEL.get(L.id);
  let mid = null, rim = [];
  for (let i = 0; i < sh.pos.length / 3; i++) {
    const v = vert(sh, i);
    if (Math.abs(v.y - lv) > 1e-3) continue;
    if (Math.hypot(v.x - L.cx, v.z - L.cy) < 0.01) mid = v;
    const q = Math.hypot((v.x - L.cx) / L.rx, (v.z - L.cy) / L.ry);
    if (q > 1.001 && q < 1.1) rim.push(v);
  }
  assert.ok(mid, "the middle vertex");
  assert.ok(mid.depth > 3, `deep in the middle: ${mid.depth}`);
  assert.ok(Math.abs(mid.shore - Math.min(L.rx, L.ry)) < 1e-3);
  assert.ok(rim.length >= 50, "a ring past the shore");
  for (const v of rim) assert.ok(Math.abs(v.shore + 3) < 0.01, `past the shore: ${v.shore}`);
  // dry under the bank there, but where a river's channel runs in or out
  assert.ok(rim.filter((v) => v.depth === 0).length >= rim.length * 0.8, "the bank is dry past the shore");
  assert.equal(LAKE_RINGS[0], 0);
  // depth is the land's own: the level over heightAt
  const any = rim[0];
  assert.ok(Math.abs(Math.max(0, lv - heightAt(any.x, any.z)) - any.depth) < 1e-3);
});

test("a river's ribbon: its shore bank to bank, deepest mid-stream, the current downstream and quicker where it falls", () => {
  const sh = shapes.water;
  for (const R of G.RIVERS) {
    const lv = RIVER_LEVEL.get(R.id), hw = R.w / 2, mine = [];
    for (let i = 0; i < sh.pos.length / 3; i++) { const v = vert(sh, i); if (v.fx || v.fz) if (G.lineDist(v.x, v.z, R.pts) <= hw + 4.01) mine.push(v); }
    assert.ok(mine.length > 20, `${R.id}: a ribbon`);
    const centre = mine.filter((v) => Math.abs(v.shore - hw) < 1e-3), banks = mine.filter((v) => Math.abs(v.shore + 4) < 1e-3);
    assert.ok(centre.length > 5 && banks.length >= centre.length * 1.5, `${R.id}: a middle and two banks`);
    for (const v of centre) {
      const s = Math.hypot(v.fx, v.fz);
      assert.ok(s >= 0.5 - 1e-6 && s <= 3 + 1e-6, `${R.id}: the current's speed ${s}`);
      // downstream: along the river toward its mouth (its level falls that way)
      let k = 0, best = Infinity;
      for (let i = 0; i < R.pts.length - 1; i++) { const d = G.lineDist(v.x, v.z, R.pts, i, i + 1); if (d < best) (best = d), (k = i); }
      const [ax, az] = R.pts[k], [bx, bz] = R.pts[k + 1];
      assert.ok(v.fx * (bx - ax) + v.fz * (bz - az) > 0, `${R.id}: the current runs downstream`);
      assert.ok(lv[k] >= lv[k + 1]);
    }
    // where it runs into a lake or the sea the river's ribbon stops (their own water is there)
    for (const v of centre) assert.ok(!G.LAKES.some((L) => ((v.x - L.cx) / L.rx) ** 2 + ((v.z - L.cy) / L.ry) ** 2 < 1) && !G.seaAt(v.x, v.z));
  }
});

test("the bogs and the lava pools are their own meshes; every vertex has its colours", () => {
  assert.equal(shapes.bog.pos.length / 3, G.LAKES.filter((l) => l.kind === "bog").length * (1 + (LAKE_RINGS.length - 1) * 56));
  assert.equal(shapes.lava.pos.length / 3, G.LAKES.filter((l) => l.kind === "lava").length * (1 + (LAKE_RINGS.length - 1) * 56));
  for (const sh of Object.values(shapes)) {
    assert.equal(sh.shallow.length, sh.pos.length);
    assert.equal(sh.deep.length, sh.pos.length);
    for (const c of sh.shallow) assert.ok(c >= 0 && c <= 1);
  }
});

test("the look: the sea's shader, every uniform it reads given, the reflection caught now and then", () => {
  const meta = { daynight: null };
  const look = createWaterLook({ renderer: null, scene: { fog: null, getObjectByName: () => null }, camera: { position: { x: 4400, y: 30, z: 4400 } }, meta, farMesh: null, levelNear: () => 5, phone: false });
  for (const m of [look.material({ key: "inland" }), look.material({ key: "sea", sea: true, seaTex: {}, seaBox: {} })]) {
    const sea = !!m.defines.SEA;
    const src = m.fragmentShader.replace(/#ifdef SEA[\s\S]*?#endif/g, (b) => (sea ? b : ""));
    for (const [, name] of src.matchAll(/uniform \w+ (\w+);/g)) assert.ok(name in m.uniforms, `${m.name}: ${name} given`);
    assert.ok(m.transparent && m.premultipliedAlpha && m.fog);
  }
  look.update(0.016, 3);
  assert.ok(look.stats().envSize === 128, "a desktop's reflection: 128² a face");
  assert.equal(look.uniforms.uEnvOn.value, 0, "no renderer: the sky's colours stand in");
  const phone = createWaterLook({ renderer: null, scene: { fog: null, getObjectByName: () => null }, camera: { position: { x: 0, y: 0, z: 0 } }, meta, phone: true });
  phone.update(0.016, 3);
  assert.equal(phone.stats().envSize, 32, "a phone: the sky alone, small");
  look.dispose();
  phone.dispose();
});
