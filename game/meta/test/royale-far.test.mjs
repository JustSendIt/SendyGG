// Send Royale's buildings, cars, street lamps and chests from afar, on a headset's own chip (public/js/meta/royale/far.js,
// far-worker.js, island3d.js, car.js, near-far.js): copies of the models with fewer triangles, never further off the model
// than a dot of the picture, in the same colors, for every building there is, made on a thread of their own; and room for all
// of them from the start.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bakeForInstancing } from "../../public/js/meta/bake.js";
import { CELLS, DOT, FAR_ROOM, LONG, ROOM, at, copies, done, fewer } from "../../public/js/meta/royale/far.js";
import { nearFar } from "../../public/js/meta/royale/near-far.js";
import * as THREE from "three";
import { catalogueOf } from "../../public/js/meta/royale/map.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public/models/meta"), read = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
const CATALOGUE = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
async function bake(c) {
  const buf = fs.readFileSync(path.join(DIR, path.basename(c.file)));
  return bakeForInstancing((await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "")).scene);
}
const raw = (g) => ({ position: g.attributes.position.array, normal: g.attributes.normal.array, color: g.attributes.color.array, index: g.index.array });
const box = (P) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) (lo[i % 3] = Math.min(lo[i % 3], P[i])), (hi[i % 3] = Math.max(hi[i % 3], P[i])); return [...lo, ...hi]; };
/** The ground all of its triangles cover, each by its size and the way it faces, in six directions. */
function sides({ position: P, index: I }) {
  const out = [0, 0, 0, 0, 0, 0];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].forEach((n, k) => (out[k * 2 + (n < 0 ? 1 : 0)] += Math.abs(n) / 2));
  }
  return out;
}

test("which copy: none near by, and never one whose cells are wider than a dot from there", () => {
  assert.equal(at(-5), -1), assert.equal(at(0), -1), assert.equal(at(CELLS[0] / DOT - 1), -1);
  for (let d = 1; d < 4000; d += 7) { const k = at(d); k >= 0 && assert.ok(CELLS[k] <= d * DOT + 1e-9, `${d} m`), k + 1 < CELLS.length && assert.ok(CELLS[k + 1] > d * DOT); }
  assert.equal(at(4000), CELLS.length - 1);
});

test("fewer(): what's smaller than a cell goes, a wall stays a flat wall, and two colors stay two", () => {
  // a wall of two triangles, 4 m wide, and a knob of 3 cm on it
  const P = [0, 0, 0, 4, 0, 0, 4, 3, 0, 0, 3, 0, 0.96, 0.96, 0, 0.99, 0.96, 0, 0.96, 0.99, 0.02], N = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8];
  const C = [...[0, 1, 2, 3].flatMap(() => [0.2, 0.4, 0.1]), ...[0, 1, 2].flatMap(() => [1, 0, 0])], I = [0, 1, 2, 0, 2, 3, 4, 5, 6];
  const o = fewer({ position: new Float32Array(P), normal: new Float32Array(N), color: new Float32Array(C), index: new Uint16Array(I) }, 0.12);
  assert.equal(o.index.length, 6), assert.equal(o.position.length, 12), assert.ok(o.index instanceof Uint16Array);
  assert.deepEqual(box(o.position).map((v) => Math.round(v * 1000) / 1000), [0, 0, 0, 4, 3, 0]);
  for (let i = 0; i < 4; i++) assert.deepEqual([...o.normal.subarray(i * 3, i * 3 + 3)], [0, 0, 1]), assert.ok(Math.abs(o.color[i * 3] - 0.2) < 1e-6 && Math.abs(o.color[i * 3 + 1] - 0.4) < 1e-6);
  // a pole 6 cm thick: 3 m of it stays (thin as it is), a stub of it goes
  const pole = (h) => { const P = [], N = [], I = []; for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a); P.push(0.06 + c * 0.03, 0, s * 0.03, 0.06 + c * 0.03, h, s * 0.03), N.push(c, 0, s, c, 0, s), I.push(i * 2, i * 2 + 1, ((i + 1) % 8) * 2, i * 2 + 1, ((i + 1) % 8) * 2 + 1, ((i + 1) % 8) * 2); } return fewer({ position: new Float32Array(P), normal: new Float32Array(N), color: null, index: new Uint16Array(I) }, 0.12); };
  const tall = box(pole(3).position);
  assert.ok(tall[4] - tall[1] > 2.95 && tall[3] - tall[0] > 0.03 && tall[3] - tall[0] < 0.08, `a pole is ${tall}`), assert.equal(pole(0.05).index.length, 0);
  // two triangles that meet, one red and one blue: the two points they share stay apart, one of each color
  const two = fewer({ position: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), normal: new Float32Array([0, 1, 2, 3, 4, 5].flatMap(() => [0, 0, 1])), color: new Float32Array([...[0, 1, 2].flatMap(() => [1, 0, 0]), ...[0, 1, 2].flatMap(() => [0, 0, 1])]), index: null }, 0.3);
  assert.equal(two.index.length, 6), assert.equal(two.position.length, 18);
  // the same triangle twice is there once; its back stays its back
  const same = fewer({ position: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]), normal: new Float32Array([0, 1, 2].flatMap(() => [0, 0, 1])), color: null, index: new Uint16Array([0, 1, 2, 1, 2, 0, 2, 1, 0]) }, 0.3);
  assert.equal(same.index.length, 6), assert.equal(same.color, null), assert.equal(same.finish, null);
  // (how rough and how metal it is goes along, two numbers a corner; and no index is as good as one)
  const car = fewer({ position: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), normal: new Float32Array([0, 1, 2, 3, 4, 5].flatMap(() => [0, 0, 1])), color: null, finish: new Float32Array([0, 1, 2, 3, 4, 5].flatMap(() => [0.25, 0.75])), index: null }, 0.3);
  assert.equal(car.position.length, 12), assert.deepEqual([...car.finish], [0, 1, 2, 3].flatMap(() => [0.25, 0.75]));
});

test("every building there is: its copies are its own shape, as big as it is, and there's room for all from the start", async () => {
  const use = {}, far = {};
  let full = 0;
  const cut = CELLS.map(() => 0);
  for (const c of CATALOGUE) {
    for (const [k, geo] of Object.entries(await bake(c))) {
      const g = raw(geo), u = (use[k] ??= [0, 0]);
      (u[0] += g.position.length / 3), (u[1] += g.index.length);
      if (k === "glass") continue;
      const B = box(g.position), S = sides(g);
      CELLS.forEach((cell, i) => {
        const o = fewer(g, cell), f = (far[k] ??= [0, 0]);
        (f[0] += o.position.length / 3), (f[1] += o.index.length);
        if (k !== "satin") return;
        (full += i ? 0 : g.index.length / 3), (cut[i] += o.index.length / 3);
        box(o.position).forEach((v, j) => assert.ok(Math.abs(v - B[j]) <= cell * LONG, `${c.key}: its copy at ${cell} m ends ${Math.abs(v - B[j]).toFixed(3)} m off`));
        for (const v of o.index) if (!(v < o.position.length / 3)) assert.fail(`${c.key}: a corner that isn't there`);
        if (i < 2) sides(o).forEach((a, j) => assert.ok(a > S[j] * 0.6 && a < S[j] * 1.25, `${c.key}: at ${cell} m its side ${j} is ${a.toFixed(0)} m² of ${S[j].toFixed(0)}`));
      });
    }
  }
  assert.ok(cut[0] < full * 0.7 && cut[1] < full * 0.4 && cut[2] < full * 0.15, `of ${full} triangles ${cut.map(Math.round).join(", ")} are left`);
  for (const k of Object.keys(ROOM)) {
    assert.ok(use[k][0] <= ROOM[k][0] && use[k][1] <= ROOM[k][1], `${k}: the models need ${use[k]}, and ROOM has ${ROOM[k]}`);
    assert.ok((far[k]?.[0] ?? 0) <= FAR_ROOM[k][0] && (far[k]?.[1] ?? 0) <= FAR_ROOM[k][1], `${k}: the copies need ${far[k]}, and FAR_ROOM has ${FAR_ROOM[k]}`);
  }
});

test("the lamps and the chests' gilding: whole near you, the copy further off, each of them in exactly one of the two", () => {
  const n = 40, mesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.4, 0.05, 12, 48).toNonIndexed(), new THREE.MeshStandardMaterial(), n), M = new THREE.Matrix4(), cell = 0.07, edge = cell / DOT;
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, M.makeTranslation(i * 5, 0, 0));
  mesh.name = "ring", (mesh.castShadow = true);
  const T = nearFar(mesh, cell), size = (im, i) => (im.getMatrixAt(i, M), Math.hypot(M.elements[0], M.elements[1], M.elements[2]));
  assert.equal(T.far.name, "ring-far"), assert.equal(T.far.material === mesh.material, true), assert.equal(T.far.castShadow, true);
  assert.ok(T.far.geometry.index.count < mesh.geometry.attributes.position.count * 0.5, `${T.far.geometry.index.count} of ${mesh.geometry.attributes.position.count}`);
  assert.equal(T.far.boundingSphere.radius, mesh.boundingSphere.radius), assert.ok(mesh.boundingSphere.radius > 95);
  const look = () => Array.from({ length: n }, (_, i) => `${size(mesh, i)}${size(T.far, i)}`);
  assert.deepEqual(look(), Array(n).fill("10"), "until it's been sorted: all whole");
  T.sort(0, 0, 0);
  assert.deepEqual(look(), Array.from({ length: n }, (_, i) => (i * 5 < edge ? "10" : "01")));
  // (nothing has crossed over: nothing's written)
  const was = [mesh.instanceMatrix.version, T.far.instanceMatrix.version];
  T.sort(0.4, 0, 0);
  assert.deepEqual([mesh.instanceMatrix.version, T.far.instanceMatrix.version], was);
  // one that moves does it in the one that's drawing it, and is found at its new place
  T.set(3, M.makeTranslation(1, 7, 0)), T.set(39, M.makeTranslation(190, 7, 0));
  assert.deepEqual([size(mesh, 3), size(T.far, 3), size(mesh, 39), size(T.far, 39)], [1, 0, 0, 1]);
  T.far.getMatrixAt(39, M), assert.equal(M.elements[13], 7), mesh.getMatrixAt(3, M), assert.equal(M.elements[13], 7);
  T.sort(190, 0, 0);
  mesh.getMatrixAt(39, M), assert.deepEqual([M.elements[12], M.elements[13], size(mesh, 39), size(T.far, 39), size(T.far, 3)], [190, 7, 1, 0, 1]);
});

test("the match's cars: yours and what's near are the model itself, one further off its copies, and its skin a step later than the rest", async () => {
  const was = globalThis.Worker, sent = [];
  let thread = null;
  globalThis.Worker = class { constructor() { thread = this; } postMessage(m) { sent.push(m); } terminate() {} };
  for (const k of ["addEventListener", "removeEventListener"]) globalThis[k] ??= () => {};
  const { CELLS: FINE, createCars } = await import("../../public/js/meta/royale/car.js"), V = THREE.Vector3;
  const meta = { scene: new THREE.Scene(), camera: { position: new V(0, 2, 0) }, bus: { emit() {} }, interact: { list: [], add(x) { return this.list.push(x), () => {}; } }, player: { pos: new V(), vel: new V(), state: {}, hooks: {} } };
  try {
    const spots = [{ id: "a", x: 6, z: 0, yaw: 0 }, { id: "b", x: 0, z: 60, yaw: 1 }, { id: "c", x: 0, z: 300, yaw: 2 }, { id: "d", x: 900, z: 0, yaw: 2 }];
    const cars = await createCars({ meta, map: { SEA_Y: -50 }, spots, groundAt: () => 0, lite: true });
    const roots = meta.scene.getObjectByName("royale-cars").children, parts = (r) => { const out = []; r.traverse((o) => /^baked-/.test(o.name) && out.push(o)); return out; }, sizes = (r) => parts(r).map((o) => (o.geometry.index ?? o.geometry.attributes.position).count / 3);
    const whole = sizes(roots[0]);
    assert.ok(whole.length >= 8 && whole.reduce((a, b) => a + b) > 40000), assert.equal(sent.length, new Set(parts(roots[0]).map((o) => o.geometry)).size, "a part's copies are asked for once, whatever the paints");
    cars.update(1 / 60, 0);
    for (const r of roots) assert.deepEqual(sizes(r), whole, "until they're there: the model");
    for (const m of sent) thread.onmessage({ data: { id: m.id, out: m.cells.map((cell) => fewer(m.geo, cell)) } });
    await new Promise((ok) => setTimeout(ok, 5));
    cars.update(1 / 60, 0);
    const [a, b, c, d] = roots.map(sizes), skin = parts(roots[0]).findIndex((o) => o.material.name === "CarPaint"), sum = (l) => l.reduce((x, y) => x + y);
    assert.deepEqual(a, whole), assert.equal(roots[3].visible, false), assert.deepEqual(d, whole);
    assert.ok(at(60 - 2.25, FINE) === 0 && at(300 - 2.25, FINE) === 2);
    assert.equal(b[skin], whole[skin], "its stickers lie closer on its skin than the first copy is fine"), assert.ok(sum(b) < sum(whole) * 0.5, `${sum(b)} of ${sum(whole)} at 60 m`), assert.ok(sum(c) < sum(whole) * 0.08, `${sum(c)} at 300 m`);
    for (const o of parts(roots[2])) for (const k of Object.keys(o.geometry.attributes)) assert.ok(["position", "normal", "color", "aFinish"].includes(k));
    for (const [i, o] of parts(roots[2]).entries()) assert.equal("aFinish" in o.geometry.attributes, "aFinish" in parts(roots[0])[i].geometry.attributes, o.name);
    // you drive off in it: whole, however far your camera is for a moment; the others by where that is
    meta.camera.position.set(0, 2, 300);
    cars.update(1 / 60, 0);
    assert.deepEqual(sizes(roots[2]), whole), assert.deepEqual(sizes(roots[0]), c);
    meta.player.pos.set(6, 0, 0), meta.interact.list[0].onInteract();
    meta.player.hooks.car(1 / 60, { move: { x: 0, y: 0 } }), cars.update(1 / 60, 0);
    assert.equal(cars.rideIndex(), 0), assert.deepEqual(sizes(roots[0]), whole);
    let freed = 0;
    for (const o of parts(roots[3])) o.geometry.addEventListener("dispose", () => assert.fail("the model itself is the next match's too"));
    for (const o of new Set(parts(roots[1]).map((x) => x.geometry))) o.addEventListener("dispose", () => freed++);
    cars.dispose();
    assert.ok(freed > 4);
  } finally {
    done();
    globalThis.Worker = was;
  }
});

test("the thread: a copy for each of the cells from one request; none to be had, or the island gone: null, and nobody waits", async () => {
  const was = globalThis.Worker, made = [];
  const geo = { attributes: { position: { array: new Float32Array([0, 0, 0, 4, 0, 0, 4, 3, 0]) }, normal: { array: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, color: { array: new Float32Array(9) } }, index: { array: new Uint16Array([0, 1, 2]) } };
  try {
    globalThis.Worker = undefined;
    assert.equal(await copies(geo), null);
    globalThis.Worker = class { constructor(url) { (this.url = String(url)), (this.sent = []), made.push(this); } postMessage(m) { this.sent.push(m); } terminate() { this.ended = true; } };
    const one = copies(geo), two = copies(geo);
    assert.equal(made.length, 1), assert.match(made[0].url, /far-worker\.js$/), assert.equal(made[0].sent.length, 2);
    // (the thread's own code, on what it was sent)
    const back = [];
    globalThis.self = { postMessage: (m, list) => back.push([m, list]) };
    await import("../../public/js/meta/royale/far-worker.js");
    globalThis.self.onmessage({ data: made[0].sent[0] });
    assert.equal(back[0][0].out.length, CELLS.length), assert.equal(back[0][1].length, CELLS.length * 4);
    globalThis.self.onmessage({ data: { ...made[0].sent[0], cells: [0.05, 0.1] } });
    assert.equal(back[1][0].out.length, 2);
    made[0].onmessage({ data: back[0][0] });
    assert.equal((await one).length, CELLS.length);
    done();
    assert.equal(await two, null), assert.equal(made[0].ended, true);
    const three = copies(geo); // (the next island: a thread again)
    assert.equal(made.length, 2), made[1].onerror({});
    assert.equal(await three, null), assert.equal(await copies(geo), null), assert.equal(made.length, 2); // (it can't be had here: not tried again)
  } finally {
    globalThis.Worker = was;
    delete globalThis.self;
  }
});
