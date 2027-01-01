// VR's small things in bunches (public/js/vr/bunch.js): made-up worlds in which things move, join, leave, hide and change at
// random, drawn this way and compared with the plain list. Whatever is on three.js's list must be drawn once, with its own
// shape, where it is; and the scene must be as it was after every picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { TOGETHER, createBunches, goes, layoutOf } from "../../public/js/vr/bunch.js";

const dice = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const V = new THREE.Vector3(), M = new THREE.Matrix4();

/** As much of three.js's renderer as this needs: its list for a picture, in its order, and the sky put in front of it. */
function renderer({ sky = null, ready = () => true } = {}) {
  const target = {}, lists = new Map(), drawn = [];
  const item = (o, geometry, material, z) => ({ id: o.id, object: o, geometry, material, groupOrder: 0, renderOrder: o.renderOrder, z, group: null });
  const of = (m, L) => (m.transmission > 0 ? L.transmissive : m.transparent ? L.transparent : L.opaque);
  const r = {
    target, drawn,
    getRenderTarget: () => target,
    properties: { get: (m) => ({ programs: new Map([["it", { isReady: () => ready(m) }]]) }) },
    renderLists: {
      get(scene, depth) {
        if (!lists.has(scene)) lists.set(scene, []);
        const at = lists.get(scene);
        if (!at[depth]) {
          const L = (at[depth] = { opaque: [], transmissive: [], transparent: [], finish() {}, unshift: (o, geometry, material, groupOrder, z) => of(material, L).unshift(item(o, geometry, material, z)) });
        }
        return at[depth];
      },
    },
    /** A picture of it as three.js goes about one: everything in view on the list, sorted, the sky before it all, then drawn in that order. */
    render(scene, eye) {
      const L = r.renderLists.get(scene, 0);
      for (const l of [L.opaque, L.transmissive, L.transparent]) l.length = 0;
      scene.updateMatrixWorld();
      const go = (o) => {
        if (!o.visible) return;
        if (o.isMesh) of(o.material, L).push(item(o, o.geometry, o.material, V.setFromMatrixPosition(o.matrixWorld).distanceTo(eye)));
        for (const c of o.children) go(c);
      };
      go(scene);
      L.finish();
      L.opaque.sort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z), L.transparent.sort((a, b) => a.renderOrder - b.renderOrder || b.z - a.z);
      if (sky) L.unshift(sky, sky.geometry, sky.material, 0, 0);
      drawn.length = 0;
      for (const l of [L.opaque, L.transmissive, L.transparent]) drawn.push(...l);
    },
  };
  return r;
}

/** What a picture drew, each thing by its shape and its place: a bunch is taken apart. */
function apart(B, r, geos) {
  const out = [];
  for (const it of r.drawn) {
    if (!it.object.bunch) { out.push({ geo: it.geometry, at: it.object.matrixWorld, m: it.material, order: it.renderOrder, alone: true }); continue; }
    const b = it.object, g = [...B.all].find((x) => x.mesh === b), bytes = b.geometry.index ? b.geometry.index.array.BYTES_PER_ELEMENT : 1, A = b._matricesTexture.image.data;
    for (let n = 0; n < b._multiDrawCount; n++) {
      const geo = geos.find((x) => { const s = g.shape.get(x); return s && s.start * bytes === b._multiDrawStarts[n] && s.count === b._multiDrawCounts[n]; });
      assert.ok(geo, "a stretch of points that's no shape's");
      // (and they're this shape's own points, as they are now)
      const P = geo.attributes.position, at = b.geometry.index ? b.geometry.index.array[b._multiDrawStarts[n] / bytes] : b._multiDrawStarts[n], first = geo.index ? geo.index.array[0] : 0;
      assert.ok([0, 1, 2].every((k) => b.geometry.attributes.position.array[at * 3 + k] === P.array[first * 3 + k]), "an old shape");
      out.push({ geo, at: new THREE.Matrix4().multiplyMatrices(b.matrixWorld, new THREE.Matrix4().fromArray(A, n * 16)), m: it.material, order: it.renderOrder, alone: false });
    }
  }
  return out;
}
const off = (a, b) => Math.max(...a.elements.map((v, i) => Math.abs(v - b.elements[i])));

test("vr: small things of one stuff go over in one send: each once, with its own shape, where it is, whatever the world does", () => {
  const rnd = dice(11), some = (k) => (rnd() - 0.5) * 2 * k, scene = new THREE.Scene(), home = new THREE.Group();
  home.position.set(900, 12, -700), scene.add(home); // (far from the world's middle: a place is counted from near you)
  const geos = [new THREE.BoxGeometry(1, 1, 1), new THREE.SphereGeometry(0.5, 6, 4), new THREE.ConeGeometry(0.4, 1, 5), new THREE.BoxGeometry(0.2, 2, 0.2).toNonIndexed()];
  const stuff = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial({ color: 0x228833 }), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, depthWrite: false })];
  const sticker = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const all = [], r = renderer(), B = createBunches(r, () => ({ bunch: true }), (e) => { throw e; }), eye = new THREE.Vector3(900, 14, -700);
  const join = () => {
    const o = new THREE.Mesh(geos[Math.floor(rnd() * 4)], rnd() < 0.15 ? sticker : stuff[Math.floor(rnd() * 3)]);
    o.position.set(some(30), some(4), some(30)), o.rotation.set(some(3), some(3), some(3)), o.scale.setScalar(0.4 + rnd());
    if (rnd() < 0.1) o.scale.x *= -1; // (a mirrored one)
    if (rnd() < 0.1) o.renderOrder = 2;
    home.add(o), all.push(o);
  };
  for (let i = 0; i < 90; i++) join();
  let together = 0, asked = 0;
  for (let pic = 0; pic < 400; pic++) {
    for (const o of all) if (rnd() < 0.05) o.position.x += some(2), (o.rotation.y += some(1));
    if (rnd() < 0.2) join();
    if (rnd() < 0.15) { const o = all.splice(Math.floor(rnd() * all.length), 1)[0]; home.remove(o); }
    if (rnd() < 0.2) { const o = all[Math.floor(rnd() * all.length)]; o.visible = !o.visible; }
    if (rnd() < 0.05) { const o = all[Math.floor(rnd() * all.length)]; o.material = stuff[Math.floor(rnd() * 2)]; }
    if (pic === 150) geos[1].attributes.position.array.fill(0.25, 0, 9), (geos[1].attributes.position.needsUpdate = true); // (a shape changes)
    if (pic === 220) eye.x += 80; // (you've gone a way)
    const kids = scene.children.length;
    B.round(scene, r.target, eye, () => r.render(scene, eye));
    assert.equal(scene.children.length, kids, "the scene has all of its own back, and nothing more");
    const got = apart(B, r, geos), want = [];
    const go = (o) => { if (o.visible) { if (o.isMesh) want.push(o); o.children.forEach(go); } };
    go(scene);
    assert.equal(got.length, want.length, `picture ${pic}: as many as there are`);
    for (const o of want) {
      const i = got.findIndex((x) => x.geo === o.geometry && x.m === o.material && x.order === o.renderOrder && off(x.at, o.matrixWorld) < 2e-4);
      assert.ok(i >= 0, `picture ${pic}: one is missing, or elsewhere`);
      together += Number(!got[i].alone), got.splice(i, 1);
    }
    B.rest(() => asked++);
  }
  assert.ok(together > 400 * 40 && asked >= 3, `${together} went together, ${asked} bunches`);
  // what you see through is drawn one by one, from the back to the front; so is a mirrored one
  for (const g of B.all) assert.ok(g.m !== stuff[2]);
  B.stop();
  assert.equal(B.all.size, 0);
});

test("vr: who may go together: solid things and stickers whose points are kept the same way", () => {
  const box = new THREE.BoxGeometry(1, 1, 1), how = layoutOf(box);
  assert.ok(how && how === layoutOf(new THREE.SphereGeometry(1, 8, 6)));
  const bare = box.clone(), part = box.clone(), live = box.clone(), morph = box.clone(), many = new THREE.InstancedBufferGeometry().copy(box);
  bare.deleteAttribute("uv"), part.setDrawRange(0, 12), live.attributes.position.setUsage(THREE.DynamicDrawUsage), (morph.morphAttributes.position = [box.attributes.position.clone()]);
  assert.ok(layoutOf(bare) && layoutOf(bare) !== how && layoutOf(box.toNonIndexed()) !== how);
  for (const g of [part, live, morph, many, new THREE.PlaneGeometry(1, 1, 120, 120), new THREE.BufferGeometry()]) assert.equal(layoutOf(g), "");
  const M3 = THREE.MeshStandardMaterial, may = [new M3(), new M3({ alphaTest: 0.5 }), new M3({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, blending: THREE.AdditiveBlending })];
  const mayNot = [new M3({ transparent: true }), new M3({ transparent: true, depthWrite: false }), new M3({ depthTest: false }), new M3({ depthWrite: false }), new M3({ wireframe: true }), new M3({ colorWrite: false }), new THREE.MeshPhysicalMaterial({ transmission: 1 }), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending }), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), [new M3()]];
  assert.deepEqual([...may, ...mayNot].map(goes), [...may.map(() => true), ...mayNot.map(() => false)]);
});

test("vr: a bunch waits for its shader, and a shader that won't do for it never gets one", () => {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), good = new THREE.MeshStandardMaterial(), odd = new THREE.MeshStandardMaterial(), late = new THREE.MeshStandardMaterial();
  for (const m of [good, odd, late]) for (let i = 0; i < 6; i++) { const o = new THREE.Mesh(box, m); o.position.set(i, 0, 0), scene.add(o); }
  let up = false, known = false;
  const r = renderer({ ready: (m) => m !== good || up }), B = createBunches(r, (m) => (m === late && !known ? null : { bunch: m !== odd }), (e) => { throw e; }), eye = new THREE.Vector3(), asked = [];
  const pictures = (n) => { for (let i = 0; i < n; i++) B.round(scene, r.target, eye, () => r.render(scene, eye)), B.rest((o) => asked.push(o.material)); };
  const sends = (m) => r.drawn.filter((it) => it.material === m).length;
  pictures(8);
  assert.deepEqual([sends(good), sends(odd), sends(late), asked.length], [6, 6, 6, 1], "its shader isn't there: one by one");
  (up = known = true), pictures(8);
  assert.deepEqual([sends(good), sends(odd), sends(late)], [1, 6, 1]);
  // fewer than that of one stuff aren't worth it
  const two = new THREE.MeshStandardMaterial();
  for (let i = 0; i < TOGETHER - 1; i++) scene.add(new THREE.Mesh(box, two));
  pictures(6);
  assert.equal(sends(two), TOGETHER - 1);
  // gone with its material
  good.dispose();
  assert.ok(![...B.all].some((g) => g.m === good));
  B.stop();
});

test("vr: ahead of a place, one of every bunch there'll be stands ready, for its shader's first use", () => {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(1, 8, 6), m = new THREE.MeshStandardMaterial(), one = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 5; i++) { const o = new THREE.Mesh(i % 2 ? box : ball, m); o.position.x = i; scene.add(o); }
  scene.add(new THREE.Mesh(box, one));
  const r = renderer(), B = createBunches(r, () => ({ bunch: true })), meant = B.meant(scene);
  assert.deepEqual(meant.map((o) => o.material), [m]);
  assert.equal(meant[0]._multiDrawCount, 1);
  B.asked(meant[0]);
  const eye = new THREE.Vector3(), go = () => (B.round(scene, r.target, eye, () => r.render(scene, eye)), B.rest(() => assert.fail("asked for twice")));
  go(), go(), go();
  assert.deepEqual(r.drawn.map((it) => [it.object.bunch === true, it.material === m ? it.object._multiDrawCount : 1]).sort(), [[false, 1], [true, 5]]);
  B.stop();
});

test("vr: the sky is drawn behind all that's solid, and is three.js's own again after the picture", () => {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), sky = new THREE.Mesh(box, new THREE.ShaderMaterial({ name: "BackgroundCubeMaterial", depthTest: false, depthWrite: false }));
  const glow = new THREE.MeshBasicMaterial({ depthWrite: false });
  for (const m of [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()]) { const o = new THREE.Mesh(box, m); o.position.z = -5; scene.add(o); }
  const last = new THREE.Mesh(box, glow);
  (last.renderOrder = 5), scene.add(last);
  const r = renderer({ sky }), B = createBunches(r, () => ({ bunch: true })), eye = new THREE.Vector3();
  let tested = null;
  B.round(scene, r.target, eye, () => (r.render(scene, eye), (tested = sky.material.depthTest)));
  assert.deepEqual(r.drawn.map((it) => (it.object === sky ? "sky" : it.material === glow ? "glow" : "solid")), ["solid", "solid", "sky", "glow"]);
  assert.deepEqual([tested, sky.material.depthTest], [true, false]);
  B.stop();
});

test("vr: a picture that goes wrong gives the scene back, and after three of them everything's drawn one by one", () => {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), m = new THREE.MeshStandardMaterial();
  for (let i = 0; i < 5; i++) { const o = new THREE.Mesh(box, m); o.position.x = i; scene.add(o); }
  const r = renderer(), B = createBunches(r, () => ({ bunch: true })), eye = new THREE.Vector3(), pic = () => (B.round(scene, r.target, eye, () => r.render(scene, eye)), B.rest(() => {}));
  pic(), pic(), pic();
  assert.equal(r.drawn.length, 1);
  for (let i = 0; i < 3; i++) assert.throws(() => B.round(scene, r.target, eye, () => { throw new Error("no"); }), /no/);
  assert.equal(scene.children.length, 5);
  pic();
  assert.equal(r.drawn.length, 5);
  B.stop();
});
