// Send Royale's guns drawn (public/js/meta/royale/gunparts.js, guns3d.js; the owner, 2026-12-15: "make all the guns
// look realistic but in the style of Sendy and have the user's wraps apply to all the guns as well"): every gun in the
// arsenal built from its own parts at its real size, in a budget a hundred players can carry; its paint apart from its
// metal, so a Vehicle wrap (wrap.js) covers the paint and leaves the barrel, the magazine and the sights; held guns and
// the view model wear their Sendling's wrap, a gun on the floor its own paint.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GUNS, GUN_IDS, RARITY_COLOR } from "../../public/js/meta/royale/arsenal.js";
import { GUN_TONES, gunRecipe, wrapUnits } from "../../public/js/meta/royale/gunparts.js";

// a page's canvas and pictures, enough for a wrap's skin (wrapskin.js reads its pixels back) and the SEND sticker
// (brand.js) to be made in Node
const noop = () => {};
const ctx = new Proxy({ getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => (k in o ? o[k] : noop), set: (o, k, v) => ((o[k] = v), true) });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }), createElementNS: () => ({ style: {}, addEventListener: noop, removeEventListener: noop }) };
globalThis.Image ??= class { complete = false; naturalWidth = 0; };
const { createGuns3d, flashShape, sparkShape } = await import("../../public/js/meta/royale/guns3d.js");
const { setMyWrap, WRAPS } = await import("../../public/js/meta/wrap.js");

// lengths, muzzle to butt (m): a pistol ~0.2, a rifle ~0.9, the long guns longer
const LEN = { pistol: [0.15, 0.32], smg: [0.35, 0.85], rifle: [0.7, 1.05], lmg: [0.95, 1.2], shotgun: [0.85, 1.15], marksman: [0.95, 1.2], sniper: [1.1, 1.5], launcher: [0.65, 1.25] };
const tris = (g) => (g ? g.attributes.position.count / 3 : 0);

test("royale guns: every gun builds from a paint part and a detail part, at its class's size, under 2,500 triangles, clean", () => {
  assert.ok(GUN_IDS.length >= 20);
  for (const id of GUN_IDS) {
    const R = gunRecipe(id), G = GUNS[id];
    assert.ok(R, `${id}: built`);
    assert.ok(tris(R.paint) + tris(R.paint2) > 40, `${id}: a paint part (what a wrap covers)`);
    assert.ok(tris(R.detail) > 100, `${id}: a detail part`);
    for (const g of [R.paint, R.paint2]) if (g) assert.equal(g.attributes.color, undefined, `${id}: the paint carries no vertex colors (a wrap's skin would be darkened by them)`);
    assert.ok(R.detail.attributes.color, `${id}: the detail is vertex-colored`);
    assert.ok(tris(R.band) > 0, `${id}: its rarity band`);
    const [lo, hi] = LEN[G.cls];
    assert.ok(R.length >= lo && R.length <= hi, `${id} (${G.cls}): ${R.length.toFixed(3)} m long, not ${lo}-${hi}`);
    assert.ok(R.tris < 2500, `${id}: ${R.tris} triangles`);
    // clean: no NaN anywhere, normals of unit length
    for (const g of [R.paint, R.paint2, R.detail, R.band]) {
      if (!g) continue;
      assert.ok(g.attributes.position.array.every(Number.isFinite), `${id}: a NaN position`);
      const n = g.attributes.normal.array;
      for (let i = 0; i < n.length; i += 3) assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 1e-3, `${id}: a normal not of unit length`);
    }
    // the SEND sticker on both flanks, on the gun
    assert.ok(R.stickers.length >= 1, `${id}: a sticker`);
    for (const s of R.stickers) assert.ok(s.x > 0 && s.x < R.box.max.x + 0.01 && s.w > 0.02 && s.h > 0.005 && s.z > R.box.min.z && s.z < R.box.max.z, `${id}: its sticker ${JSON.stringify(s)}`);
  }
});

test("royale guns: the grip at the origin, the muzzle forward along +z at the barrel's end, nothing past it but a loaded rocket", () => {
  for (const id of GUN_IDS) {
    const R = gunRecipe(id), [mx, my, mz] = R.muzzle;
    assert.ok(mz > 0.1, `${id}: the muzzle ahead (${mz})`);
    assert.ok(Math.abs(mz - R.barrelEnd) <= 0.02, `${id}: the muzzle ${mz.toFixed(3)} at the barrel's end ${R.barrelEnd.toFixed(3)}`);
    assert.ok(R.box.max.z - mz <= 0.02 + R.ahead, `${id}: ${(R.box.max.z - mz).toFixed(3)} m of it past the muzzle`);
    assert.ok(R.ahead === 0 || GUNS[id].cls === "launcher", `${id}: only a launcher's round sticks out`);
    assert.ok(Math.abs(mx) < 1e-9 && my > 0.03 && my < 0.12, `${id}: the bore above the hand (${my})`);
    // the hand's grip round the origin: something solid near it, the gun's butt behind it, its grip below it
    let near = Infinity;
    for (const g of [R.paint, R.paint2, R.detail]) {
      if (!g) continue;
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 3) near = Math.min(near, Math.hypot(p[i], p[i + 1] + 0.02, p[i + 2]));
    }
    assert.ok(near < 0.04, `${id}: nothing to hold at the origin (${near.toFixed(3)} m)`);
    assert.ok(R.box.min.z < -0.04 && R.box.min.y < -0.05, `${id}: a grip under the hand, the gun behind it (${JSON.stringify(R.box.min)})`);
  }
});

test("royale guns: each gun its own model (no two alike), a new gun in the arsenal drawn as its class's", () => {
  const seen = new Map();
  for (const id of GUN_IDS) {
    const R = gunRecipe(id), sig = `${R.tris}|${R.length.toFixed(3)}`;
    assert.ok(!seen.has(sig), `${id} looks just like ${seen.get(sig)}`);
    seen.set(sig, id);
  }
  // the class's own shape for an id it doesn't know yet
  GUNS.testrifle = { ...GUNS.carbine, name: "Test Rifle" };
  try {
    const R = gunRecipe("testrifle");
    assert.ok(R && R.tris === gunRecipe("carbine").tris && R.muzzle[2] > 0.1);
  } finally {
    delete GUNS.testrifle;
  }
  assert.equal(gunRecipe("nope"), null);
});

test("royale guns: a wrap's pattern repeats along a gun (its paint drawn bigger), as it does along a ride", () => {
  for (const id of GUN_IDS) {
    const k = wrapUnits(id), L = gunRecipe(id).length;
    assert.ok(k >= 3 && k <= 13, `${id}: drawn ${k} times bigger`);
    // a skin's 0.6 to 0.9 tiles a meter (wrapskin.js) across the gun drawn k times bigger
    assert.ok(k * L * 0.6 >= 1 && k * L * 0.9 <= 5, `${id}: ${(k * L * 0.6).toFixed(2)}-${(k * L * 0.9).toFixed(2)} tiles along it`);
  }
  for (const W of Object.values(WRAPS)) assert.ok(W.scale >= 0.5 && W.scale <= 1, `a skin's scale ${W.scale} (wrapUnits assumes 0.6-0.9)`);
});

test("royale guns: a model is its paint (two plain paintable tones, shrunk back from its wrap size), its detail and its band", () => {
  const scene = new THREE.Scene(), g3 = createGuns3d({ meta: {}, scene });
  const mats = new Set();
  for (const id of GUN_IDS) {
    for (const r of [0, 4]) {
      const m = g3.model(id, r), meshes = m.children.filter((o) => o.isMesh);
      const paint = meshes.filter((o) => o.material.userData.paint), rest = meshes.filter((o) => !o.material.userData.paint);
      assert.ok(paint.length >= 1 && paint.length <= 2, `${id}: ${paint.length} paint meshes`);
      for (const o of paint) {
        assert.equal(o.material.vertexColors, false, `${id}: a paint material with vertex colors`);
        assert.ok(Math.abs(o.scale.x - 1 / wrapUnits(id)) < 1e-9, `${id}: the paint shrunk back by its wrap units`);
        mats.add(o.material);
      }
      assert.ok(meshes.length <= 5, `${id}: ${meshes.length} draws`);
      const sticker = rest.filter((o) => o.material.map);
      assert.ok(sticker.length === 1 && sticker[0].castShadow === false, `${id}: the SEND sticker`);
      assert.equal(sticker[0].geometry.attributes.position.count, gunRecipe(id).stickers.length * 8, `${id}: a sticker on each flank`);
      const glow = rest.filter((o) => /^Neon_/.test(o.material.name));
      assert.equal(glow.length, r >= 3 ? 1 : 0, `${id} rarity ${r}: a glowing band only on an epic or a legendary`);
      if (glow.length) assert.ok(glow[0].material.color.getHex() !== 0 && glow[0].castShadow === false);
      assert.ok(m.userData.muzzle.equals(new THREE.Vector3(...gunRecipe(id).muzzle)), `${id}: its muzzle`);
      // its size as drawn: the paint shrunk back lines up with the detail
      const box = new THREE.Box3().setFromObject(m);
      assert.ok(Math.abs(box.max.z - box.min.z - gunRecipe(id).length) < 1e-3, `${id}: ${(box.max.z - box.min.z).toFixed(3)} m as drawn`);
    }
  }
  assert.equal(mats.size, 2, "the paint: one light, one dark material, shared by every gun");
  const light = [...mats].find((m) => m.name === "royale-gun-paint");
  assert.ok(light && light.color.getHexString() === new THREE.Color(GUN_TONES.light).getHexString());
  assert.equal(g3.model("nope"), null);
});

test("royale guns: held guns and the view model wear their Sendling's wrap (yours by default), the floor's gun its own paint", () => {
  const scene = new THREE.Scene();
  const fake = () => {
    const root = new THREE.Group(), hand = new THREE.Group();
    root.add(hand);
    scene.add(root);
    return { root, hung: null, hangObject(key, at, g) { hand.add(g); this.hung = g; }, unhang() { this.hung?.removeFromParent(); this.hung = null; } };
  };
  const me = fake(), them = fake();
  const g3 = createGuns3d({ meta: { avatar: me }, scene });
  const paintOf = (g) => g.children.filter((o) => o.isMesh && (o.material.userData.paint || o.userData.wrapBase));
  const wornBy = (g) => [...new Set(paintOf(g).map((o) => o.material.userData.wrap ?? null))];
  const camera = new THREE.PerspectiveCamera();
  // your wrap on your gun: by default, as you put one on, as you swap guns
  setMyWrap("checkered");
  g3.hold(me, "royale-gun", { id: "carbine", rarity: 2 });
  assert.equal(me.hung.scale.x, 1.6);
  assert.deepEqual(wornBy(me.hung), ["checkered"]);
  setMyWrap("sendmas");
  g3.update(1 / 60, 0, camera, false);
  assert.deepEqual(wornBy(me.hung), ["sendmas"], "yours follows your wrap");
  g3.hold(me, "royale-gun", { id: "pump", rarity: 0 });
  assert.deepEqual(wornBy(me.hung), ["sendmas"], "and goes on the next gun");
  // the detail keeps its own material: only the paint is wrapped
  assert.ok(me.hung.children.some((o) => o.isMesh && o.material.name === "royale-gun" && !o.userData.wrapBase));
  // someone else's: none until told, then theirs (as hold's fourth argument or on its own), null their own paint again
  g3.hold(them, "royale-gun", { id: "assault", rarity: 1 });
  assert.deepEqual(wornBy(them.hung), [null]);
  g3.hold(them, "royale-gun", { id: "assault", rarity: 1 }, "checkered");
  assert.deepEqual(wornBy(them.hung), ["checkered"]);
  g3.hold(them, "royale-gun", { id: "bolt", rarity: 4 });
  assert.deepEqual(wornBy(them.hung), ["checkered"], "a swapped gun keeps the Sendling's wrap");
  g3.wrap(them, null);
  assert.deepEqual(wornBy(them.hung), [null]);
  // an explicit wrap on you wins over myWrap(); undefined hands you back to it
  g3.wrap(me, "checkered");
  g3.update(1 / 60, 0, camera, false);
  assert.deepEqual(wornBy(me.hung), ["checkered"]);
  g3.wrap(me, undefined);
  g3.update(1 / 60, 0, camera, false);
  assert.deepEqual(wornBy(me.hung), ["sendmas"]);
  // the view model: yours by default, or what it's told
  g3.view({ id: "battle", rarity: 3 }, true);
  const vm = () => scene.children.find((o) => o.name === "royale-gun");
  assert.deepEqual(wornBy(vm()), ["sendmas"]);
  g3.view({ id: "battle", rarity: 3 }, true, null);
  assert.deepEqual(wornBy(vm()), [null]);
  g3.viewWrap("checkered");
  assert.deepEqual(wornBy(vm()), ["checkered"]);
  g3.viewWrap(undefined);
  g3.update(1 / 60, 0, camera, true);
  assert.deepEqual(wornBy(vm()), ["sendmas"]);
  assert.ok(vm().children.every((o) => !o.isMesh || (o.castShadow === false && o.renderOrder >= 10)));
  // a gun on the floor (loot3d.js): its own paint, whoever's wrap is on
  assert.deepEqual(wornBy(g3.model("carbine", 2)), [null]);
  // nothing in hand, or a gun the arsenal doesn't have: nothing hung
  g3.hold(them, "royale-gun", null);
  assert.equal(them.hung, null);
  g3.hold(them, "royale-gun", { id: "nope" });
  assert.equal(them.hung, null);
  setMyWrap(null);
  g3.dispose();
});

test("royale loot: every ring under what lies near you in one draw, each at its place and in its color, and none left of what's gone", async () => {
  const { createLoot3d } = await import("../../public/js/meta/royale/loot3d.js");
  const scene = new THREE.Scene(), L = createLoot3d({ scene, map: { chests: [{ x: 5, y: 0, z: 5 }] }, guns3d: { model: () => new THREE.Group() } }), rings = scene.getObjectByName("loot-rings");
  const drop = (id, x, kind, name, rarity) => ({ id, x, y: 2, z: -3, items: [{ kind, id: name, rarity, n: 1 }] }), me = { x: 0, y: 0, z: 0 };
  const M = new THREE.Matrix4(), C = new THREE.Color(), now = () => {
    const out = {};
    for (let i = 0; i < rings.count; i++) rings.getMatrixAt(i, M), rings.getColorAt(i, C), assert.deepEqual([M.elements[13], M.elements[14]].map((v) => Math.round(v * 100) / 100), [2.06, -3]), (out[M.elements[12]] = `#${C.multiplyScalar(1 / 1.6).getHexString()}`);
    return out;
  };
  assert.equal(rings.count, 0);
  L.set([drop("a", 1, "gun", "carbine", 2), drop("b", 2, "item", "medkit"), drop("far", 300, "gun", "carbine", 1)]), L.update(0.016, 0, me);
  assert.deepEqual(now(), { 1: RARITY_COLOR[2].toLowerCase(), 2: "#f4f6f2" }, "the two near you, not the one far off");
  L.gone("a"), L.update(0.016, 0, me), assert.deepEqual(Object.keys(now()), ["2"], "taken: its ring is gone in the very next picture");
  L.drop(drop("b", 2, "gun", "carbine", 4)), L.update(0.016, 0, me), assert.deepEqual(now(), { 2: RARITY_COLOR[4].toLowerCase() }, "something better on the same spot");
  L.update(1, 0, { x: 300, y: 0, z: 0 }), assert.deepEqual(now(), { 300: RARITY_COLOR[1].toLowerCase() }, "and it goes where you go");
  // (it's drawn while any of it is in view: its ball is of what's there now)
  assert.ok(rings.boundingSphere.center.distanceTo(new THREE.Vector3(300, 2.06, -3)) < 0.01);
  let n = 0;
  scene.traverse((o) => (n += o.geometry?.type === "TorusGeometry")), assert.equal(n, 1);
  L.dispose();
});

test("royale guns: a muzzle flash is a burst of rays, hot in the middle and gone at its edges, never a hard-edged block", () => {
  const g = flashShape(), P = g.attributes.position, C = g.attributes.color, far = new Set();
  assert.equal(P.count, C.count);
  for (let i = 0; i < P.count; i++) {
    const r = Math.hypot(P.getX(i), P.getY(i)), z = P.getZ(i), hot = C.getX(i);
    assert.ok(Number.isFinite(r + z + hot) && r <= 0.26 && z >= 0 && z <= 0.51);
    if (r < 1e-6 && z < 0.02) assert.equal(hot, 1, "the bore");
    if (r > 0.14) assert.ok(hot === 0), far.add(Math.round((Math.atan2(P.getY(i), P.getX(i)) * 180) / Math.PI / 20));
  }
  assert.ok(far.size >= 6, `${far.size} rays round the bore`);
  assert.ok(P.count / 3 <= 60);
  // a spark off a wall the same: fine rays every way, gone at their ends
  const s = sparkShape(), Q = s.attributes.position, D = s.attributes.color, ways = new Set();
  for (let i = 0; i < Q.count; i++) {
    const p = [Q.getX(i), Q.getY(i), Q.getZ(i)], r = Math.hypot(...p);
    assert.ok(r <= 0.2 && D.getX(i) <= 1);
    if (r > 0.095) assert.equal(D.getX(i), 0), ways.add(p.map((n) => Math.round(n * 9)).join());
  }
  assert.ok(ways.size >= 10 && Q.count / 3 <= 110, `${ways.size} ways, ${Q.count / 3} triangles`);
});
