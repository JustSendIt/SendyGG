// Everything's first use before you're let in (public/js/vr/firsts.js): the real three.js draws a small world on a chip that
// writes down what it's sent. Nothing in the place's own first picture may be new to it, and nobody sees a trace of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { keepShaders } from "../../public/js/engine/keepshaders.js";
import { firstUses } from "../../public/js/vr/firsts.js";
import { lightsOf, pieces } from "../../public/js/vr/draw.js";
import { chip, world } from "./chip.mjs";

function place({ slow = false } = {}) {
  const c = chip({ slow }), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const renderer = keepShaders(new THREE.WebGLRenderer({ canvas, context: c.g })), W = world(), camera = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  (renderer.shadowMap.enabled = true), (renderer.debug.checkShaderErrors = false);
  // (all with normals: of several that share a material three.js only asks the one it has just made the shader for)
  for (const o of W.all) if (!o.geometry.attributes.normal) o.geometry = W.all[0].geometry;
  const target = Object.assign(new THREE.WebGLRenderTarget(4, 4, { colorSpace: THREE.SRGBColorSpace }), { isXRRenderTarget: true }), E = { renderer, scene: W.scene, camera };
  const draws = (fn) => {
    renderer.setRenderTarget(target);
    try {
      fn(renderer);
    } finally {
      renderer.setRenderTarget(null);
    }
  };
  const some = (fn) => ((c.draws.length = 0), fn(), c.draws.slice());
  const F = firstUses(E, target, draws);
  F.lit(lightsOf(W.scene));
  return { ...c, E, W, target, draws, some, F, shot: () => some(() => renderer.render(W.scene, camera)) };
}
// (what a chip makes a shader's last part by: its text, how the points are kept, how it's mixed with what's behind it)
const kind = (d) => JSON.stringify([d.text, Object.entries(d.points ?? {}).filter(([k]) => k !== "index").map(([k, v]) => [k, v.replace(/^\S+ /, "")]), d.settings.split(" ").filter((s) => (/^BLEND,enable/m.test(d.settings.replace(/ /g, "\n")) ? /^(blend|BLEND|colorMask)/ : /^(BLEND|colorMask)/).test(s))]);
const seen = (d) => ({ text: d.text, numbers: d.numbers, draw: d.draw });

test("vr: whatever a place's first picture draws, the chip has drawn before, and each kind of thing just once", () => {
  const P = place();
  P.W.step(0);
  const all = pieces(P.W.scene);
  P.draws((r) => r.compile(P.W.scene, P.E.camera));
  const n = P.some(() => all.forEach((o) => assert.equal(P.F.draw(o), true, "every shader is there"))).map(kind), had = new Set(n);
  assert.ok(all.length > 12);
  assert.equal(P.some(() => all.forEach((o) => P.F.draw(o))).length, 0, "nothing is drawn a second time");
  const shot = P.shot().map(kind);
  assert.ok(shot.length > 40);
  for (const k of shot) assert.ok(had.has(k), k.slice(0, 200));
  assert.ok(n.length < shot.length * 1.5, `${n.length} draws for a picture of ${shot.length}`);
});

test("vr: the place is as it was, and its next picture the very same one", () => {
  const a = place(), b = place();
  for (const p of [a, b]) p.W.step(0), p.draws((r) => r.compile(p.W.scene, p.E.camera));
  const { scene } = a.W, { shadowMap } = a.E.renderer, was = [scene.children, scene.children.length, scene.background, scene.matrixWorldAutoUpdate];
  for (const o of pieces(scene)) a.F.draw(o);
  a.F.stop();
  assert.ok(was[0] === scene.children && was[1] === scene.children.length && was[2] === scene.background && was[3] === scene.matrixWorldAutoUpdate);
  assert.ok(shadowMap.autoUpdate && !shadowMap.needsUpdate && a.W.scene.children.find((o) => o.castShadow && o.isLight).shadow.needsUpdate, "its shadows are made anew");
  assert.ok(a.E.renderer.getRenderTarget() === null);
  const [x, y] = [a.shot(), b.shot()];
  assert.equal(x.length, y.length);
  x.forEach((d, i) => assert.deepEqual(seen(d), seen(y[i]), `draw ${i}`));
});

test("vr: each kind of shadow once, and shadows that are asleep stay so", () => {
  const shadows = (P) => { P.W.step(0), P.draws((r) => r.compile(P.W.scene, P.E.camera)); return P.some(() => pieces(P.W.scene).forEach((o) => P.F.draw(o))).filter((d) => /DEPTH_PACKING|gl_FragCoord\.z/.test(d.text[1]) && !/STANDARD/.test(d.text[1])); };
  const a = place(), awake = shadows(a).map(kind);
  assert.ok(awake.length >= 2 && awake.length < 8, `${awake.length} shadows, of ${new Set(awake).size} kinds`);
  // (one that never had any is given its map all the same: what's lit is drawn by it)
  for (const had of [true, false]) {
    const b = place(), sun = b.W.scene.children.find((o) => o.isLight && o.castShadow), AWAY = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 0, 1];
    if (had) b.shot();
    (b.E.renderer.shadowMap.autoUpdate = false), sun.shadow.matrix.fromArray(AWAY);
    assert.ok(shadows(b).length <= (had ? 0 : 1)), assert.ok(sun.shadow.map), assert.deepEqual([...sun.shadow.matrix.elements], AWAY), assert.equal(b.E.renderer.shadowMap.autoUpdate, false);
  }
});

test("vr: also what's hidden, far off or empty, and a batch with nothing of it in view, but none of what it does as it's drawn", () => {
  const P = place(), box = new THREE.BoxGeometry(1, 1, 1), told = [];
  const far = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: "#123456" })), row = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial(), 4), batch = new THREE.BatchedMesh(3, 100, 200, new THREE.MeshNormalMaterial());
  far.position.set(900, -50, 900), (far.visible = false), (row.count = 0), (far.onBeforeRender = () => told.push("drawn"));
  const id = batch.addGeometry(box);
  for (let i = 0; i < 3; i++) batch.setMatrixAt(batch.addInstance(id), new THREE.Matrix4().makeTranslation(500 + i, 0, 500));
  const counts = () => [batch._multiDrawCount, batch._visibilityChanged, batch.perObjectFrustumCulled, batch.sortObjects, row.count, far.visible, far.frustumCulled];
  const was = counts();
  P.W.scene.add(far, row, batch), P.draws((r) => r.compile(P.W.scene, P.E.camera));
  for (const [o, n] of [[far, 1], [row, 1], [batch, 3]]) assert.equal(P.some(() => P.F.draw(o)).length, n, o.type);
  assert.deepEqual(told, []), assert.deepEqual(counts(), was, "and they know nothing of it");
});

test("vr: one whose shader isn't there yet is left for later, nobody waits for it, and a draw that goes wrong leaves nothing behind", () => {
  const P = place({ slow: true });
  P.W.step(0), P.draws((r) => r.compile(P.W.scene, P.E.camera));
  const all = pieces(P.W.scene), { scene } = P.W, was = scene.children;
  assert.ok(all.every((o) => P.F.draw(o) === false)), assert.equal(P.draws.length && P.made.waited, 0);
  for (let i = 0; i < 6 && !all.every((o) => P.F.draw(o)); i++) P.made.finish();
  assert.ok(all.every((o) => P.F.draw(o)), "its shadow's too, which is only asked for here"), assert.equal(P.made.waited, 0);
  const render = P.E.renderer.render, odd = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshToonMaterial());
  P.E.renderer.render = () => { throw new Error("no"); };
  assert.throws(() => P.F.draw(odd), /no/);
  P.E.renderer.render = render;
  assert.ok(scene.children === was && scene.matrixWorldAutoUpdate && P.E.renderer.shadowMap.autoUpdate);
});
