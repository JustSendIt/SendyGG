// What takes long to build goes up in short steps with pictures in between (engine/breath.js), and what's built that way is
// the very same thing: the ring of mountains, a stand-in for the distance, the meadow.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// a page that draws a picture every 16 ms, each of them noted; by a clock of its own, that only work and pictures move on (by
// the wall's a busy machine takes 5 ms for 2, and every number here is another)
let pictures = 0, clock = 1000;
Object.defineProperty(performance, "now", { configurable: true, value: () => clock });
globalThis.requestAnimationFrame = (fn) => setImmediate(() => ((clock = Math.max(clock, (Math.floor(clock / 16) + 1) * 16)), pictures++, fn(clock)));
globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => null, style: {} }), documentElement: { classList: { contains: () => false } } };
const { atOnce, breath, building, curtain, inSteps, onto, raise, STEP } = await import("../../public/js/engine/breath.js");
const { SEE } = await import("../../public/js/vr/see.js");
const THREE = await import("three");
const { liteOf, liteSteps } = await import("../../public/js/meta/stream.js");
const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), "utf8");
const spin = (ms) => void (clock += ms);
/** Builds `n` things of `ms` each: → the pictures drawn meanwhile, the longest time without one, how many steps it took. */
async function build(n, ms) {
  const from = pictures;
  let longest = 0, t = performance.now(), seen = pictures, steps = 1;
  for (let i = 0; i < n; i++) {
    if (pictures !== seen) (seen = pictures), (t = performance.now());
    spin(ms);
    longest = Math.max(longest, performance.now() - t);
    const rest = breath();
    if (rest) steps++, await rest;
  }
  return { drawn: pictures - from, longest, steps };
}

test("a long job lets a picture through every few milliseconds", async () => {
  await breath();
  const r = await build(40, 2);
  assert.ok(r.drawn >= 6, `${r.drawn} pictures while 80 ms of work went on`);
  assert.ok(r.longest <= STEP.screen + 2 + 16, `${r.longest.toFixed(1)} ms without a picture`);
  const ms = building();
  assert.ok(ms >= 70 && ms <= 80, `${ms.toFixed(0)} ms of the 80 are known, so the graphics aren't judged by those`);
  assert.equal(building(), 0, "told once");
});
test("short work isn't held up at all", async () => {
  spin(30);
  await breath();
  const from = pictures;
  for (let i = 0; i < 500; i++) await breath();
  assert.ok(pictures - from <= 1);
});
test("several builders take turns, and all of them get done", async () => {
  const went = [];
  await Promise.all(["a", "b", "c"].map(async (who) => {
    for (let i = 0; i < 6; i++) await breath(), spin(5), went.push(who);
  }));
  assert.equal(went.length, 18);
  assert.ok(new Set(went.slice(0, 9)).size === 3, `one after another: ${went.join("")}`);
});
test("under the loading screen a step may be longer (less so with the launch pad over it), and unseen nothing waits", async () => {
  globalThis.SendyLoading = { isOpen: true };
  await breath();
  const under = await build(80, 2);
  globalThis.SendyLoading.starting = true;
  const starting = await build(80, 2);
  globalThis.SendyLoading.held = true;
  const held = await build(80, 2);
  delete globalThis.SendyLoading;
  assert.ok(under.steps >= 5 && under.steps <= 7, `${under.steps} steps for 160 ms of work`);
  assert.ok(starting.steps >= 18 && starting.steps <= 24, `${starting.steps} while its clip starts`);
  assert.ok(held.drawn >= 5 && held.longest <= STEP.held + 2 + 16, `${held.drawn} pictures, ${held.longest} ms`);
  document.hidden = true;
  const from = pictures;
  for (let i = 0; i < 10; i++) spin(STEP.screen + 1), await breath();
  document.hidden = false;
  assert.equal(pictures, from);
});
test("in a headset's waiting room it's the headset's picture that's waited for", async () => {
  let rested = 0;
  Object.assign(SEE, { on: true, room: true, rest: async () => void rested++ });
  spin(STEP.room + 5);
  await breath(), await breath();
  assert.equal(rested, 1, "once a step");
  // it knows when its next picture is due: a step lasts till then, however long that is
  const from = performance.now();
  SEE.till = from + 2 * STEP.room;
  while (performance.now() < from + STEP.room + 4) spin(2), await breath();
  assert.equal(rested, 1, "there's time left");
  spin(STEP.room);
  await breath();
  assert.equal(rested, 2);
  Object.assign(SEE, { on: false, room: false, rest: null, till: 0 });
});

test("a builder in steps gives what it gives at once, waits for what it asks for, and leaves nothing when it's given up", async () => {
  const say = [];
  function* house(root) {
    for (let i = 0; i < 3; i++) root.add(new THREE.Object3D()), say.push(i), yield;
    say.push(yield new Promise((ok) => setTimeout(() => (say.push("photos"), ok()), 5)));
    return { rooms: root.children.length, dispose: () => root.removeFromParent() };
  }
  const scene = new THREE.Scene(), site = () => { const g = new THREE.Group(); scene.add(g); return g; };
  assert.equal((await inSteps(house(site()))).rooms, 3);
  assert.deepEqual(say.splice(0), [0, 1, 2, "photos", undefined], "it went on once they were in");
  assert.equal(atOnce(house(site())).rooms, 3);
  await new Promise((ok) => setTimeout(ok, 10));
  scene.clear(), say.splice(0);
  // given up halfway: it stops there, and its half-built root goes
  let left = 2;
  const a = site();
  assert.equal(await raise(onto(a, house(a)), () => left-- > 0), null);
  assert.deepEqual([say.splice(0), scene.children.length], [[0, 1, 2], 0]);
  // a mistake on the way: the root goes, whoever waits hears of it
  const b = site();
  await assert.rejects(raise(onto(b, (function* () { yield; throw new Error("no wall"); })())), /no wall/);
  assert.equal(scene.children.length, 0);
  // done, its own photos waited for; and given up while they come: taken away again
  let ready = false, wanted = true;
  const c = site(), one = (g, then) => onto(g, (function* () { yield; return { ready: new Promise((ok) => setTimeout(() => (then(), ok()), 5)), dispose: () => g.removeFromParent() }; })());
  const w = await raise(one(c, () => (ready = true)));
  assert.ok(w && ready), assert.equal(scene.children.length, 1);
  const d = site();
  assert.equal(await raise(one(d, () => (wanted = false)), () => wanted), null);
  assert.equal(scene.children.length, 1);
});

test("a stand-in made a mesh at a time is the one that was made at once, however its pieces move on meanwhile", () => {
  const make = () => {
    const root = new THREE.Group(), box = new THREE.BoxGeometry(1, 2, 3, 6, 6, 6), mats = ["#c6f000", "#335577", "#ff8a1f"].map((c) => new THREE.MeshStandardMaterial({ color: c }));
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(box, mats[i % 3]);
      m.position.set(i * 2, i % 2, -i), m.rotation.set(0.1 * i, 0.3 * i, 0);
      root.add(m);
    }
    const many = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 8), mats[1], 5);
    for (let i = 0; i < 5; i++) many.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 4, 0));
    root.add(many, new THREE.Line(box, new THREE.LineBasicMaterial()));
    return root;
  };
  const flat = (g) => g.children.map((o) => [o.name, o.type, o.matrix.elements, ...Object.values(o.geometry.attributes).map((a) => [...a.array]), [...(o.geometry.index?.array ?? [])]]);
  for (const cell of [0, 0.4]) {
    const once = liteOf(make(), { cell }), root = make(), steps = liteSteps(root, { cell });
    let r = steps.next(), n = 1;
    for (; !r.done; n++) {
      for (const o of root.children) (o.rotation.y += 0.2), o.updateMatrixWorld(true); // (cars turning on their podiums)
      r = steps.next();
    }
    assert.ok(n > 10, `${n} steps`);
    assert.deepEqual(flat(r.value), flat(once), `cell ${cell}`);
  }
});

test("the world's long builders let pictures through", () => {
  const uses = {
    "meta/ski/scene.js": 12, "meta/mountains.js": 1, "meta/xmas.js": 6, "meta/fun/grass.js": 2, "meta/fun/quirks.js": 3, "meta/flora.js": 1, "meta/skyworld.js": 1, "meta/circuit/index.js": 2, "meta/stream.js": 1, "meta/world.js": 2,
  };
  for (const [f, least] of Object.entries(uses)) assert.ok((read(f).match(/await breath\(\)/g) ?? []).length >= least, `${f}: at least ${least}`);
  // who builds in steps is waited for
  assert.match(read("meta/ski/index.js"), /const R = await buildResort\(/);
  assert.match(read("meta/skyworld.js"), /await buildRanges\(/);
  // and the loading screen stays up until what you see from where you start is there
  assert.match(read("meta/world.js"), /api\.firstView = \(\) => \(S\.far \? S\.settled : Promise\.all\(\[seaUp, api\.skyReady, Promise\.race\(\[mountains, api\.skiReady\]\)\]\)\)/);
  assert.match(read("main.js"), /Promise\.all\(\[w\.landReady, w\.firstView\(\)\]\)/);
  // (the Send Spire is seen from everywhere; your ski clothes, the snowmobiles, bikes and ATVs by nobody)
  const ski = read("meta/ski/index.js"), at = (s) => (assert.equal(ski.split(s).length, 2, s), ski.indexOf(s));
  const order = ["= await buildResort(", "spire = raiseSpire(", "\n  up();\n", "await meta.rest?.();", "await dress();", "createSleds(", "createBikes(", "createMotos(", "createAtvs(", "= installPeak(", "R.letter();"];
  assert.deepEqual(order.toSorted((a, b) => at(a) - at(b)), order);
});

test("what nobody sees from where they start is built once the loading screen has gone", async () => {
  const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), veil = (globalThis.SendyLoading = { isOpen: true, held: false });
  let on = 0;
  const wait = () => void curtain().then(() => on++);
  wait(), await nap(130), assert.equal(on, 0, "behind it: later");
  veil.isOpen = false, await nap(80), assert.equal(on, 1, "it's gone");
  wait(), await nap(5), assert.equal(on, 2, "no loading screen: at once");
  veil.isOpen = veil.held = true, wait(), await nap(5), assert.equal(on, 3, "with the launch pad over it, too");
  veil.held = false, SEE.on = true, wait(), await nap(5), assert.equal(on, 4, "and in a headset");
  SEE.on = false, delete globalThis.SendyLoading;
});
