// Big meshes sorted beside the page (public/js/vr/cut-worker.js, asked by thin.js): the same answer as the page's own, to the
// number; each shape asked for once, however many things have it; the page's own numbers stay its own; and without a helper,
// or with one that fails, it's done on the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";

/** A browser's helper, which answers when it's told to: with the site's own code for it. */
const made = [];
class Helper {
  constructor(url, how) {
    Object.assign(this, { url: String(url), how, sent: [], all: 0, over: false }), made.push(this);
  }
  postMessage(m, list) {
    this.sent.push(structuredClone(m, { transfer: list })), this.all++;
  }
  terminate() {
    this.over = true;
  }
  answer(n = this.sent.length) {
    for (const m of this.sent.splice(0, n)) {
      let back = null;
      globalThis.self = { postMessage: (x, list) => (back = structuredClone(x, { transfer: list })) };
      self.onmessage = HEARS, self.onmessage({ data: m }), this.onmessage({ data: back });
    }
  }
}
globalThis.Worker = Helper;
globalThis.self = {};
await import("../../public/js/vr/cut-worker.js");
const HEARS = globalThis.self.onmessage;
const { createThin, cut, hears, same } = await import("../../public/js/vr/thin.js");

const ran = (it) => {
  for (;;) {
    const x = it.next();
    if (x.done) return x.value;
  }
};
const built = (kind, defines) => {
  const all = (s) => s.replace(/^[ \t]*#include +<([\w.]+)>/gm, (_, k) => all(THREE.ShaderChunk[k]));
  return `${defines.map((d) => `#define ${d}`).join("\n")}\n${all(THREE.ShaderLib[kind].vertexShader)}`;
};
/** A renderer that has a chip which takes everything, and the shaders a material would have. */
function pretend() {
  const S = new WeakMap(), gl = { TRIANGLES: 4, shaderSource() {}, getExtension: () => null };
  const r = { getContext: () => gl, info: { update() {}, render: { calls: 0 } }, properties: { get: (m) => S.get(m) ?? {} }, renderBufferDirect() {} };
  const wear = (m) => {
    const back = hears(gl), programs = new Map();
    for (const defines of [["USE_INSTANCING", "USE_COLOR"], ["USE_COLOR"]]) {
      const vertexShader = {}, fragmentShader = {};
      gl.shaderSource(vertexShader, built("standard", defines)), gl.shaderSource(fragmentShader, `${m.flatShading ? "#define FLAT_SHADED\n" : ""}${THREE.ShaderLib.standard.fragmentShader}`);
      programs.set(programs.size, { vertexShader, fragmentShader });
    }
    return back(), S.set(m, { programs }), m;
  };
  return { r, wear };
}
const SAME = (a, b, what) => {
  assert.equal(a.constructor.name, b.constructor.name, what), assert.equal(a.length, b.length, what);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) assert.fail(`${what}: number ${i} is ${a[i]}, not ${b[i]}`);
};
const lots = (got, want, what) => {
  assert.equal(got.n, want.n, what), SAME(got.index.array, want.index.array, `${what}, its index`);
  for (const k of ["first", "many", "ball"]) SAME(got[k], want[k], `${what}, ${k}`);
};
/** As many kinds of meshes as there are: with an index and without, part of one, numbers side by side, and packed ones. */
function shapes() {
  const torus = new THREE.TorusKnotGeometry(4, 1, 140, 14), loose = torus.toNonIndexed(), half = torus.clone(), src = loose.attributes.position;
  half.setDrawRange(600, 7500);
  const packed = new THREE.BufferGeometry(), small = new Int16Array(src.count * 4), mixed = new THREE.BufferGeometry(), data = new THREE.InterleavedBuffer(new Float32Array(src.count * 6), 6);
  for (let i = 0; i < src.count; i++) {
    for (let k = 0; k < 3; k++) small[i * 4 + k] = Math.round((src.getComponent(i, k) / 8) * 32767);
    data.array.set([src.getX(i), src.getY(i), src.getZ(i), 0, i % 3, 1], i * 6);
  }
  packed.setAttribute("position", new THREE.BufferAttribute(small, 4, true));
  mixed.setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0)), mixed.setAttribute("uv", new THREE.InterleavedBufferAttribute(data, 2, 4));
  return { torus, loose, half, packed, mixed };
}

test("vr: a big mesh sorted by the helper is sorted as the page would, and the page's own numbers stay as they are", () => {
  const { r, wear } = pretend(), thin = createThin(r), plain = wear(new THREE.MeshStandardMaterial()), flat = wear(new THREE.MeshStandardMaterial({ flatShading: true })), clear = wear(new THREE.MeshStandardMaterial({ transparent: true }));
  const all = shapes(), want = new Map(), scene = new THREE.Scene(), nums = new Map();
  for (const [name, geo] of Object.entries(all)) {
    for (const t of Object.values(geo.attributes)) nums.set(t, (t.data ?? t).array.slice());
    for (const [how, m, asIs, face] of [["plain", plain, false, false], ["flat", flat, false, !geo.index], ["clear", clear, true, false]]) {
      const shape = how === "plain" ? geo : geo.clone(), o = scene.add(new THREE.Mesh(shape, m)).children.at(-1);
      if (how !== "plain") shape.drawRange = { ...geo.drawRange };
      want.set(o, [`${name}, ${how}`, ran(cut(shape, asIs, face))]);
    }
  }
  const many = scene.add(new THREE.InstancedMesh(all.loose.clone(), plain, 6)).children.at(-1);
  scene.traverse(thin.meet);
  for (let i = 0; i < 60 && thin.lots.size + thin.places.size < want.size + 1; i++) {
    thin.work(50), assert.ok(made.at(-1).sent.length <= 6, "a few at a time"), made.at(-1).answer(1 + (i % 3));
  }
  assert.equal(made.length, 1), assert.match(made[0].url, /\/vr\/cut-worker\.js$/), assert.equal(made[0].how.type, "module"), assert.equal(made[0].all, want.size + 1, "each of them was the helper's");
  for (const e of thin.lots) lots(e.s, want.get(e.o)[1], want.get(e.o)[0]);
  const [e] = thin.places, to = ran(same(many.geometry));
  assert.equal(e.o, many);
  for (let i = 0; i < to.length; i++) if (e.s.index.array[i] !== to[i]) assert.fail(`one of many: point ${i}`);
  for (const [t, was] of nums) SAME((t.data ?? t).array, was, "the page's own");
  assert.equal(thin.waits, false, "nothing more to wait for"), thin.stop();
});

test("vr: a shape many things have is asked for once, one that has changed meanwhile is sorted anew, and a small one never leaves the page", () => {
  const { r, wear } = pretend(), thin = createThin(r), m = wear(new THREE.MeshStandardMaterial()), geo = new THREE.TorusKnotGeometry(4, 1, 150, 14), small = new THREE.TorusKnotGeometry(3, 1, 60, 14).toNonIndexed();
  const three = [0, 1, 2].map(() => new THREE.Mesh(geo, m)), W = made.at(-1), was = W.all, scene = new THREE.Scene().add(...three);
  three.forEach(thin.meet), thin.work(50), assert.equal(W.all, was + 1), assert.equal(thin.lots.size, 0), assert.equal(thin.waits, true, "the helper has all there is");
  for (let i = 0; i < 20; i++) assert.equal(thin.work(50), true);
  assert.equal(W.all, was + 1, "and it isn't asked again");
  W.answer(), assert.equal(thin.waits, false), thin.work(50);
  assert.deepEqual([thin.lots.size, new Set([...thin.lots].map((e) => e.s.index)).size], [3, 1]);
  // (its points move while the helper has it: what comes back is for what it was)
  const next = scene.add(new THREE.Mesh(new THREE.TorusKnotGeometry(5, 1, 150, 14), m)).children.at(-1), eye = new THREE.PerspectiveCamera(90, 1, 0.1, 400);
  eye.position.z = 30, eye.updateMatrixWorld(true), scene.updateMatrixWorld(true);
  thin.meet(next), thin.work(50), next.geometry.attributes.position.setX(0, 9), (next.geometry.attributes.position.needsUpdate = true), W.answer(), thin.work(50);
  const F = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
  const draw = () => (thin.look(eye), thin.before(), scene.traverse((o) => o.isMesh && o.intersectsFrustum(F) && r.renderBufferDirect(eye, scene, o.geometry, o.material, o, null)), thin.after());
  assert.ok([...thin.lots].some((x) => x.o === next)), draw(), assert.ok(![...thin.lots].some((x) => x.o === next), "seen with the first picture, which draws it whole");
  thin.work(50), W.answer(), thin.work(50), draw();
  const e = [...thin.lots].find((x) => x.o === next);
  lots(e.s, ran(cut(next.geometry)), "as it is now");
  const n = W.all, few = new THREE.InstancedMesh(small, m, 6);
  scene.add(few), thin.meet(few), thin.work(50), assert.equal(W.all, n), assert.ok([...thin.places].some((x) => x.o === few)), thin.stop();
});

test("vr: a helper that fails is done with, and what it had is sorted on the page", () => {
  const { r, wear } = pretend(), thin = createThin(r), m = wear(new THREE.MeshStandardMaterial()), scene = new THREE.Scene(), W = made.at(-1);
  for (let i = 0; i < 9; i++) scene.add(new THREE.Mesh(new THREE.TorusKnotGeometry(4 + i, 1, 150, 14), m));
  scene.traverse(thin.meet), thin.work(50), assert.equal(W.sent.length, 6);
  // (one it can't do comes back empty)
  const first = W.sent.shift();
  W.onmessage({ data: { id: first.id, got: null } }), W.onerror({ preventDefault() {} });
  assert.equal(W.over, true);
  for (let i = 0; i < 60 && thin.lots.size < 9; i++) thin.work(50);
  assert.equal(thin.lots.size, 9), assert.equal(made.length, 1, "no other is asked for");
  for (const e of thin.lots) lots(e.s, ran(cut(e.o.geometry)), "on the page");
  thin.stop();
  // (what the helper loads is numbers only: three.js in there would be a second one)
  const src = (f) => fs.readFileSync(new URL(`../../public/js/vr/${f}`, import.meta.url), "utf8");
  assert.deepEqual([...src("cut-worker.js").matchAll(/^import .* from "(.+)";/gm)].map((x) => x[1]), ["./cut.js"]), assert.ok(!/^import /m.test(src("cut.js")));
});
