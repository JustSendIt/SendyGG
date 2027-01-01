// Nobody waits for a shader (public/js/engine/patient.js): the real three.js draws a small world on a chip that takes its time.
//   node --test game/meta/test/patient.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { keepShaders } from "../../public/js/engine/keepshaders.js";
import { patienceOf } from "../../public/js/engine/patient.js";
import { chip, world } from "./chip.mjs";

function drawer({ slow = true, bad } = {}) {
  const c = chip({ slow, bad }), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const r = keepShaders(new THREE.WebGLRenderer({ canvas, context: c.g })), W = world(), cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100), P = patienceOf(r);
  r.shadowMap.enabled = true;
  r.debug.checkShaderErrors = false;
  const shot = (patient = true, ms = 1e9) => {
    c.draws.length = 0;
    const paint = () => r.render(W.scene, cam);
    patient ? P.picture(paint, { ms }) : paint();
    return c.draws.slice();
  };
  return { ...c, r, P, W, cam, shot };
}
// (uB: a number only its rows' shader has. Of that three.js itself sends only the first one, whatever becomes of it)
const same = (a, b, what) => {
  assert.equal(a.length, b.length, `${what}: as many draws`);
  b.forEach((d, i) => { for (const k in d) assert.deepEqual({ ...a[i][k], uB: 0 }, { ...d[k], uB: 0 }, `${what}, draw ${i}: ${k}`), assert.ok(!d.numbers.uB || a[i].numbers.uB); });
};

test("a patient picture waits for no shader: what has none yet is left out, and in the end it's the very same picture", () => {
  const a = drawer(), b = drawer({ slow: false });
  a.W.step(0), b.W.step(0);
  const whole = (b.shot(false), b.shot(false)); // (the second: what a picture before it has left on the chip counts too)
  assert.ok(whole.length > 40);
  assert.equal(a.shot().length, 0, "nothing is there yet");
  assert.ok(a.P.left > 20 && a.P.dark > 0, `${a.P.left} things and ${a.P.dark} shadows are left out`);
  const n = a.made.n;
  assert.equal(a.shot().length, 0), assert.equal(a.made.n, n, "and none is asked for twice");
  for (let i = 0, had = 0; i < 40 && a.P.left; i++) {
    a.made.finish(1);
    const now = a.shot().length;
    assert.ok(now >= had, "more of it from picture to picture"), (had = now);
  }
  same(a.shot(), whole, "with all of them there");
  assert.deepEqual([a.P.left, a.P.dark, a.P.old, a.P.pending, a.made.waited], [0, 0, 0, 0, 0]);
});

test("what gets another shader keeps the one it had until the new one is there: it never disappears", () => {
  const a = drawer(), b = drawer({ slow: false });
  for (let i = 0; i < 24; i++) {
    a.W.step(i), b.W.step(i);
    const whole = b.shot(false), { waited } = a.made;
    if (i === 0) a.shot(), a.made.finish();
    const now = a.shot(), kind = (d) => /#define USE_INSTANCING\b/.test(d.text[0]);
    assert.equal(a.made.waited, waited, `picture ${i}: nobody waits`);
    // (a light joins, a texture, haze, the sky's light: each time all it has in it is still drawn)
    assert.equal(now.length, whole.length, `picture ${i}: ${a.P.left} left out, ${a.P.dark} shadows`);
    now.forEach((d, k) => assert.equal(kind(d), kind(whole[k]), `picture ${i}, draw ${k}: a row by a row's shader, one thing by one thing's`));
    if ([4, 8, 12, 20].includes(i)) assert.ok(a.P.old > 0, `picture ${i}: ${a.P.old} by the shader they had`);
    a.made.finish();
    same(a.shot(), b.shot(false), `picture ${i}, once they're there`);
    assert.deepEqual([a.P.left, a.P.old], [0, 0]);
  }
});

test("fewer lights than a shader was made for: it can't be used for that any more, and nothing breaks", () => {
  const a = drawer(), b = drawer({ slow: false });
  a.W.step(4), b.W.step(4), a.shot(), a.made.finish(), a.shot(), b.shot(false);
  a.W.step(6), b.W.step(6); // (the lamp goes that was there from the start)
  a.shot(), a.shot();
  assert.ok(a.P.left > 0), assert.equal(a.made.waited, 0);
  a.made.finish();
  same(a.shot(), b.shot(false), "and then it's as it should be");
});

test("only so much of a picture's time goes to new shaders, and every picture brings at least one", () => {
  const a = drawer();
  a.W.step(0);
  let n = 0, pics = 0;
  do {
    a.shot(true, 0);
    assert.ok(a.made.n - n <= 1, "one at a time where there's no time");
    n = a.made.n, a.made.finish();
  } while ((a.P.left || a.P.dark) && ++pics < 200);
  // (one picture asks for it, another takes it in)
  assert.ok(n > 8 && pics <= 2 * n + 2, `${n} shaders in ${pics} pictures`), assert.equal(a.made.waited, 0);
});

test("any other picture waits, as ever: a photo is whole", () => {
  const a = drawer(), b = drawer({ slow: false });
  a.W.step(0), b.W.step(0), a.shot();
  same(a.shot(false), b.shot(false), "a photo");
  assert.ok(a.made.waited > 0);
  assert.equal(a.shot().length, b.shot(false).length), assert.equal(a.P.left, 0);
});

test("whole(): once nothing is left out, or when the time is up", async () => {
  const a = drawer();
  a.W.step(0);
  let is = null;
  const wait = a.P.whole(5000).then((x) => (is = x));
  a.shot(), await null, assert.equal(is, null);
  a.made.finish(), a.P.picture(() => a.r.render(a.W.scene, a.cam), { ms: 1e9, aside: true }), await null;
  assert.equal(is, null, "a picture aside isn't it");
  a.shot(), await wait, assert.equal(is, true);
  a.W.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial())), a.shot(), assert.equal(a.P.left, 1);
  assert.equal(await a.P.whole(20), false);
});

test("what joins has its shader asked for ahead, a few at a time, and then it's the one it's drawn with", () => {
  const a = drawer(), target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType });
  a.W.step(0), a.W.scene.traverse((o) => a.P.meet(o));
  let turns = 0;
  for (; a.P.queued && turns < 400; turns++) {
    const n = a.made.n;
    a.P.ahead(a.W.scene, a.cam, target);
    assert.ok(a.made.n - n <= 16 && a.made.todo.length <= 24, `${a.made.n - n} at once, ${a.made.todo.length} on the way`);
    a.made.finish(3);
  }
  assert.ok(turns < 400 && a.made.n > 8), assert.equal(a.r.getRenderTarget(), null);
  a.made.finish();
  const n = a.made.n, paint = () => (a.r.setRenderTarget(target), a.r.render(a.W.scene, a.cam), a.r.setRenderTarget(null));
  a.P.picture(paint, { ms: 1e9 });
  assert.equal(a.P.left, 0, "all there in the first picture"), assert.equal(a.made.waited, 0);
  // (the shadows' own are asked for by the picture)
  const own = a.r.info.programs.filter((p) => !/depth|distance/i.test(p.name)).length;
  assert.ok(a.made.n - n <= 6, `${a.made.n - n} more made, for ${own}`);
  // gone before its turn: none is made for it
  const m = a.made.n, o = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
  a.P.meet(o), a.P.ahead(a.W.scene, a.cam, target), assert.equal(a.made.n, m), assert.equal(a.P.queued, 0);
});

test("ask(): the shaders of things that aren't in the scene, at once, for the light there is, and nobody waits", () => {
  const a = drawer(), target = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType }), paint = () => (a.r.setRenderTarget(target), a.r.render(a.W.scene, a.cam), a.r.setRenderTarget(null));
  a.W.step(0), a.W.scene.traverse((o) => a.P.meet(o)), a.P.picture(paint, { ms: 1e9 }), a.made.finish(), a.P.picture(paint, { ms: 1e9 });
  assert.equal(a.P.left, 0);
  // (as vr/draw.js asks for a whole bunch's shader before anything of it is drawn that way)
  const row = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial(), 2), one = new THREE.Mesh(row.geometry, row.material), n = a.made.n;
  let through = 0;
  a.P.ask([row, one], a.W.scene, a.cam, target, (fn) => (through++, fn()));
  assert.deepEqual([a.made.n - n, a.made.waited, through, a.r.getRenderTarget()], [2, 0, 1, null], "one for a row, one for one thing alone");
  a.made.finish();
  const m = a.made.n;
  a.W.scene.add(row, one), a.P.picture(paint, { ms: 1e9 });
  assert.deepEqual([a.P.left, a.P.old, a.made.n - m, a.made.waited], [0, 0, 0, 0], "they're the ones it's drawn with");
});

test("a shader that doesn't come out right still says so, though nobody asks for every one's log", () => {
  const said = [], was = console.error;
  console.error = (...x) => said.push(x.join(" "));
  try {
    const a = drawer({ bad: (t) => /#define SHADER_TYPE MeshToonMaterial/.test(t ?? "") });
    a.W.step(0), a.W.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial({ name: "odd one" })));
    a.shot(), a.made.finish(), a.shot();
    assert.equal(a.r.debug.checkShaderErrors, false);
  } finally {
    console.error = was;
  }
  assert.equal(said.length, 1), assert.match(said[0], /Shader Error[^]*odd one[^]*MeshToonMaterial/);
});
