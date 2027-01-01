// VR's picture without what you can't see (public/js/vr/still.js, thin.js): made-up worlds in which things move, join, leave,
// hide and change at random, drawn this way and gone through by brute force. Whatever is in view must be drawn, where it
// belongs, and after every picture the game must have all of it back as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { createStill } from "../../public/js/vr/still.js";
import { DOT, SPARK, createThin, cut, hears, reads, same } from "../../public/js/vr/thin.js";
import { createDrawer } from "../../public/js/vr/draw.js";
import { SEE } from "../../public/js/vr/see.js";

const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
/** The same numbers every time. */
const dice = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ran = (it) => {
  let x;
  while (!(x = it.next()).done);
  return x.value;
};
const V = new THREE.Vector3(), M = new THREE.Matrix4(), B = new THREE.Sphere(), ADD = THREE.Object3D.prototype.add;
/** Both eyes' camera, as draw.js has it: its place worked out, never by three.js. */
function look(x, y, z, yaw = 0, pitch = 0, far = 4000) {
  const c = new THREE.PerspectiveCamera(95, 1, 0.1, far);
  c.position.set(x, y, z), c.rotation.set(pitch, yaw, 0, "YXZ"), c.updateMatrixWorld(true);
  return c;
}
const sidesOf = (c) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
/** Where everything is, by the book, and nothing touched. */
function places(scene) {
  const out = new Map();
  const go = (o, up, on) => {
    const own = o.matrixAutoUpdate ? new THREE.Matrix4().compose(o.position, o.quaternion, o.scale) : o.matrix.clone(), at = up ? own.premultiply(up) : own;
    out.set(o, { at, on: (on &&= o.visible) });
    for (const c of o.children) go(c, at, on);
  };
  go(scene, null, true);
  return out;
}
const off = (a, b) => Math.max(...a.elements.map((v, i) => Math.abs(v - b.elements[i])));

test("vr: what stands still isn't worked out again, and nothing in view is missing, elsewhere or left out of its place", () => {
  const rnd = dice(5), scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(0.6, 6, 4);
  box.computeBoundingSphere(), ball.computeBoundingSphere();
  const some = (r) => (rnd() - 0.5) * 2 * r, all = [];
  const thing = () => {
    const o = rnd() < 0.25 ? new THREE.Group() : new THREE.Mesh(rnd() < 0.5 ? box : ball, undefined);
    o.position.set(some(4), some(2), some(4)), o.rotation.set(some(1), some(3), 0), o.scale.setScalar(0.6 + rnd());
    if (rnd() < 0.15) o.visible = false;
    if (rnd() < 0.1) o.frustumCulled = false;
    if (rnd() < 0.15) o.updateMatrix(), (o.matrixAutoUpdate = false);
    all.push(o);
    return o;
  };
  const tree = (deep) => {
    const o = thing();
    for (let k = deep ? Math.floor(rnd() * 5) : 0; k > 0; k--) o.add(tree(deep - 1));
    return o;
  };
  // a field of small groups, a crowd of three hundred in one group, and one that keeps its own order
  for (let i = 0; i < 60; i++) {
    const o = tree(3);
    o.position.set(some(150), some(4), some(150)), o.matrixAutoUpdate || o.updateMatrix(), scene.add(o);
  }
  const crowd = new THREE.Group(), boat = new THREE.Group();
  for (let i = 0; i < 300; i++) crowd.add(thing()), crowd.children[i].position.set(some(120), 0, some(120)), crowd.children[i].matrixAutoUpdate || crowd.children[i].updateMatrix();
  for (let i = 0; i < 40; i++) boat.add(thing());
  scene.add(crowd, boat);
  const still = createStill();
  try {
    const late = new Map(); // a thing → the picture it began to be elsewhere in than its place says
    let shown = 0, drawn = 0, works = 0, quiet = 0, worst = 0, went = -1, street = 0;
    const { updateMatrix } = THREE.Object3D.prototype;
    THREE.Object3D.prototype.updateMatrix = function () {
      return works++, updateMatrix.call(this);
    };
    try {
      for (let n = 0; n < 900; n++) {
        const wild = n > 300 && n < 700;
        // what a game does between two pictures
        if (n % 3 === 0) (boat.position.x = Math.sin(n / 30) * 60), (boat.rotation.y = n / 40);
        crowd.children[7].position.y = Math.sin(n / 9);
        if (wild && n % 45 === 0) (crowd.position.y = n / 100), (went = n);
        for (let k = wild ? 2 : 0; k > 0; k--) {
          const o = all[Math.floor(rnd() * all.length)], what = rnd();
          let up = all[Math.floor(rnd() * all.length)];
          if (what < 0.35) o.position.x += some(3), o.matrixAutoUpdate || o.updateMatrix();
          else if (what < 0.5) o.visible = !o.visible;
          else if (what < 0.6) o.parent?.remove(o);
          else if (what < 0.8) {
            for (let x = up; x; x = x.parent) if (x === o) up = scene;
            up.add(o);
          } else if (what < 0.9) {
            const c = thing();
            c.position.set(some(2), some(2), some(2)), c.matrixAutoUpdate || c.updateMatrix(), up.add(c);
          } else if (what < 0.95) o.isMesh && (o.geometry = o.geometry === box ? ball : box);
          else o.layers.mask = o.layers.mask ? 0 : 1; // (left out of every camera, or not any more)
        }
        const eye = look(some(1) + 20 * Math.sin(n / 200), 1.7, 20 * Math.cos(n / 170), n / 50, 0.1), F = sidesOf(eye), truth = places(scene), kids = new Map([...truth.keys()].map((o) => [o, [o.children, [...o.children]]]));
        works = 0;
        still.before(scene, (b) => F.intersectsSphere(B.set(V.fromArray(b), b[3])), eye.position);
        if (n > 260 && n <= 300) quiet += works;
        if (still.of(crowd)?.asleep?.filter(Boolean).length > 60) street++;
        // as three.js goes through it
        const seen = new Set();
        const go = (o) => {
          if (!o.visible) return;
          seen.add(o), drawn++;
          for (const c of o.children) go(c);
        };
        go(scene), assert.equal(scene.matrixWorldAutoUpdate, false, "three.js needn't work it out again");
        for (const [o, { at, on }] of truth) {
          if (!on || !o.isMesh || o.layers.mask === 0) {
            late.delete(o);
            continue;
          }
          B.copy(o.geometry.boundingSphere).applyMatrix4(at);
          const near = B.center.distanceTo(eye.position) < 6;
          if (o.frustumCulled && !F.intersectsSphere(B)) {
            late.delete(o);
            continue;
          }
          shown++;
          // (one that has just begun to stir in a place that was at rest may be a few pictures late, never one near you)
          if (seen.has(o) && off(o.matrixWorld, at) < 1e-9) late.delete(o);
          else {
            if (!late.has(o)) late.set(o, n);
            worst = Math.max(worst, n - late.get(o));
            assert.ok(!(went === n && crowd.children.includes(o) && o.position.y === 0), "what stands in a field goes where the field goes, at once");
            assert.ok(wild && !near && n - late.get(o) < 16, `picture ${n}: ${seen.has(o) ? `${off(o.matrixWorld, at).toFixed(2)} off` : "missing"} for ${n - late.get(o)} pictures, ${B.center.distanceTo(eye.position).toFixed(0)} m away`);
          }
        }
        still.after();
        assert.equal(scene.matrixWorldAutoUpdate, true);
        for (const [o, [list, was]] of kids) assert.ok(o.children === list && list.length === was.length && list.every((c, i) => c === was[i]), "all put back");
      }
    } finally {
      THREE.Object3D.prototype.updateMatrix = updateMatrix;
    }
    assert.ok(shown > 50000 && worst > 0, `${shown} things in view, the latest ${worst} pictures late`);
    assert.ok(quiet / 40 < 60, `${quiet / 40} places worked out a picture, of ${all.length}`);
    // (its first eighty go by till it counts as still, and so do eighty each time the whole field goes)
    assert.ok(street > 400, `most of a crowd that stands still is left alone in ${street} of 900 pictures`);
  } finally {
    still.stop();
  }
  assert.equal(THREE.Object3D.prototype.add, ADD, "three.js's own way to add, once VR is over");
});

test("vr: what joins a place at rest is there in the very next picture, and what moves near you is never late", () => {
  const scene = new THREE.Scene(), town = new THREE.Group(), house = new THREE.Group(), box = new THREE.BoxGeometry(2, 2, 2), eye = look(0, 1.7, 60), F = sidesOf(eye);
  box.computeBoundingSphere(), scene.add(town.add(house)), house.position.set(0, 0, 0);
  for (let i = 0; i < 10; i++) house.add(new THREE.Mesh(box)), (house.children[i].position.x = i);
  const still = createStill(), other = createStill(), met = [];
  try {
    const draw = (at = eye) => {
      const seen = [], go = (o) => o.visible && (seen.push(o), o.children.forEach(go)), G = sidesOf(at);
      still.before(scene, (b) => G.intersectsSphere(B.set(V.fromArray(b), b[3])), at.position), go(scene), still.after();
      return seen;
    };
    // (each time it was wrong to call it at rest, it takes longer to)
    const settled = (at) => {
      for (let i = 0; i < 9000 && !(i > 16 && still.of(town).rests); i++) draw(at);
      assert.equal(still.of(town).rests, true);
    };
    settled();
    const far = new THREE.Mesh(box), deep = new THREE.Group();
    far.position.set(3, 1, 4), house.add(deep.add(far));
    assert.ok(draw().includes(far)), assert.deepEqual(far.matrixWorld.elements.slice(12, 15), [3, 1, 4]);
    // so is one that's shown again (out where nothing else of its place is), and a house that's moved
    const lamp = new THREE.Mesh(box), eyes = look(300, 1.7, 60);
    lamp.position.set(300, 1, 0), (lamp.visible = false), house.add(lamp);
    settled(eyes), assert.equal(draw(eyes).length, 1), (lamp.visible = true), assert.ok(draw(eyes).includes(lamp)), assert.ok(still.of(town).rests, "nothing in it moved: it rests on"), house.remove(lamp);
    settled(eyes), assert.equal(draw(eyes).length, 1), (town.position.x = 300), assert.ok(draw(eyes).includes(house.children[0])), assert.equal(house.children[0].matrixWorld.elements[12], 300), (town.position.x = 0);
    settled();
    // (one put there by hand, and as many as before, is seen at the next look)
    const [old] = house.children, put = new THREE.Mesh(box);
    old.parent = null, (put.parent = house), (house.children[0] = put), put.position.set(0, 9, 0);
    for (let i = 0; i < 16; i++) draw();
    assert.equal(put.matrixWorld.elements[13], 9), (house.children[0] = old), (old.parent = house);
    settled();
    // one taken away is gone at once, and a place that's nowhere in view isn't gone through at all
    house.remove(deep), assert.ok(!draw().includes(far));
    settled();
    assert.deepEqual(draw(look(0, 1.7, 60, Math.PI)), [scene]);
    const [first] = house.children, close = look(0, 1.7, 6);
    for (let i = 0; i < 3; i++) (first.position.y = i + 1), draw(close), assert.equal(first.matrixWorld.elements[13], i + 1);
    // a street of houses that have never stirred: only their balls are asked about. What joins one of them is there at once
    const row = new THREE.Group(), away = look(0, 1.7, 0, Math.PI), here = look(0, 1.7, 0), naps = () => still.of(row)?.asleep?.filter(Boolean).length ?? 0;
    const rest = (at, k = 80) => {
      for (let i = 0; i < 3000 && naps() < k; i++) draw(at);
      assert.ok(naps() >= k, `${naps()} of ${row.children.length} left alone`);
    };
    for (let i = 0; i < 90; i++) row.add(new THREE.Mesh(box).add(new THREE.Group())), row.children[i].position.set((i % 10) * 9, 0, -100 - Math.floor(i / 10) * 9);
    scene.add(row), rest(away), assert.ok(!draw(away).some((o) => o.parent === row));
    const [one] = row.children, two = row.children[50], came = new THREE.Mesh(box);
    came.position.set(0, 5, 0), one.children[0].add(came), assert.ok(draw(here).includes(came));
    // one that goes elsewhere is there soon after, and from then on it's looked at for every picture
    rest(away), two.position.set(0, 0, 50);
    let late = 0;
    while (!draw(away).includes(two)) assert.ok(++late < 16);
    assert.equal(two.matrixWorld.elements[14], 50), assert.equal(still.of(two).woke, 1), rest(away), assert.equal(still.of(row).asleep[50], 0);
    // you come to one: never late
    const [, , near] = row.children, next = look(18, 1.7, -96);
    rest(away), (near.position.y = 3), draw(next), assert.equal(near.matrixWorld.elements[13], 3);
    // the whole of it goes, one is taken away, one comes to it, it's off and on again, or gone and back elsewhere: at once
    for (const change of [() => (row.position.x = 5), () => row.remove(row.children[70]), () => row.add(new THREE.Mesh(box)), () => ((row.visible = false), draw(here), (row.visible = true)), () => (scene.remove(row), draw(here), (row.children[60].position.y = 2), (row.position.z = 4), scene.add(row))]) {
      rest(here), change();
      const seen = draw(here), F = sidesOf(here);
      let some = 0;
      for (const o of row.children) {
        const at = M.compose(o.position, o.quaternion, o.scale).premultiply(new THREE.Matrix4().compose(row.position, row.quaternion, row.scale));
        if (F.intersectsSphere(B.copy(box.boundingSphere).applyMatrix4(at))) some++, assert.ok(seen.includes(o) && off(o.matrixWorld, at) < 1e-9);
      }
      assert.ok(some > 20);
    }
    // a forest that's switched off: a tree of it is there in the very picture it's on in, where it is by then; and it's not awake for that
    const forest = new THREE.Group(), tree = (i) => forest.children[i], dark = () => still.of(forest).asleep.filter((k, i) => k && still.of(forest).dark[i]).length;
    for (let i = 0; i < 70; i++) forest.add(new THREE.Mesh(box).add(new THREE.Mesh(box))), tree(i).position.set(i - 35, 0, -50), (tree(i).visible = false);
    scene.add(forest);
    for (let i = 0; i < 200; i++) draw(here);
    assert.equal(dark(), 70), assert.ok(!draw(here).some((o) => o.parent === forest)), (tree(3).visible = tree(4).visible = true), (tree(4).position.y = 2);
    const lit = draw(here);
    for (const i of [3, 4]) assert.ok(lit.includes(tree(i)) && lit.includes(tree(i).children[0])), assert.equal(tree(i).children[0].matrixWorld.elements[13], i === 4 ? 2 : 0);
    assert.deepEqual([still.of(tree(3)).rests, still.of(tree(3)).woke, still.of(tree(4)).rests, still.of(tree(4)).woke], [true, 0, false, 1]);
    for (let i = 0; i < 40; i++) draw(here);
    assert.deepEqual([dark(), draw(here).filter((o) => o.parent === forest).length], [68, 2]), (tree(3).visible = false), assert.ok(!draw(here).includes(tree(3)));
    for (let i = 0; i < 20; i++) draw(here);
    assert.equal(dark(), 69), scene.remove(forest);
    // a boat that has lain still for long counts as standing still; off it goes again as a whole, and none of it is worked out anew
    const boat = new THREE.Group(), out = look(0, 1.7, 0);
    for (let i = 0; i < 5; i++) boat.add(new THREE.Mesh(box));
    scene.add(boat);
    for (let i = 0; i < 400; i++) boat.position.set(0, 0, -20 - i / 50), draw(out);
    assert.equal(still.of(boat).goes, true);
    for (let i = 0; i < 400; i++) draw(out);
    assert.equal(still.of(boat).goes, false), assert.equal(still.of(boat).rests, true);
    for (let i = 0; i < 20; i++) boat.position.x = i / 9, assert.ok(draw(out).includes(boat.children[4])), assert.ok(i < 9 || Math.abs(boat.children[4].matrixWorld.elements[12] - i / 9) < 1e-9);
    assert.equal(still.of(boat).goes, true), assert.equal(still.of(boat).woke, 0);
    // two games' scenes in one visit: three.js has its own way back when the last of them is over
    other.stop(), assert.notEqual(THREE.Object3D.prototype.add, ADD);
  } finally {
    still.stop();
  }
  assert.equal(THREE.Object3D.prototype.add, ADD), assert.deepEqual(met, []);
});

test("vr: what every camera leaves out isn't gone through, and it's there again in the picture after that's over", () => {
  // (a parked bike's fifty parts, while a stand-in of it is shown: meta/stream.js)
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), eye = look(0, 1.7, 5), still = createStill(), bike = new THREE.Group(), stand = new THREE.Mesh(box);
  box.computeBoundingSphere(), scene.add(bike, stand);
  for (let i = 0; i < 50; i++) bike.add(new THREE.Group().add(new THREE.Mesh(box)));
  const parts = bike.children.map((g) => g.children[0]), walk = () => {
    const seen = new Set(), go = (o) => o.visible && (seen.add(o), o.children.forEach(go)), F = sidesOf(eye);
    still.before(scene, (b) => F.intersectsSphere(B.set(V.fromArray(b), b[3])), eye.position), go(scene), still.after();
    return seen;
  }, drawnOf = (seen) => parts.filter((o) => seen.has(o)).length;
  try {
    for (let i = 0; i < 200; i++) assert.equal(drawnOf(walk()), 50, "all of it, while it's shown");
    for (let k = 0; k < 4; k++) {
      for (const o of parts) o.layers.mask = 0;
      let gone = 0;
      for (let i = 0; i < 200; i++) { const seen = walk(); assert.ok(seen.has(stand)), (gone += drawnOf(seen) === 0); }
      assert.ok(gone > 180, `gone through in ${200 - gone} of 200 pictures while it's left out`);
      // (one part is back by itself, then all of them: near you, so at once)
      parts[k].layers.mask = 1, assert.ok(walk().has(parts[k]), `one of them, the ${k + 1}th time`);
      for (const o of parts) o.layers.mask = 1;
      assert.equal(drawnOf(walk()), 50, `all of it, the ${k + 1}th time`);
    }
  } finally {
    still.stop();
  }
});

test("vr: one that stands in many places is seen where they are now, not where they were when it came to rest", () => {
  // (the rings under the loot near you, all of them one thing: none of them at first, and others with every few steps you take. On its own, and as one of more than one part holds)
  for (const beside of [0, 20, 150]) for (const first of [0, 60, -24]) {
    const scene = new THREE.Scene(), loot = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1), eye = look(0, 1.7, 0), still = createStill(), rings = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 8), M4 = new THREE.Matrix4();
    (rings.count = 0), box.computeBoundingSphere(), scene.add(loot), loot.add(rings);
    for (let i = 0; i < beside; i++) loot.add(new THREE.Mesh(box)), loot.children[i + 1].position.set(i, 0, 40);
    const lay = (n, x, z) => {
      for (let i = 0; i < n; i++) rings.setMatrixAt(i, M4.makeTranslation(x + i, 0, z));
      (rings.count = n), rings.computeBoundingSphere();
    }, F = sidesOf(eye), walk = (times = 1) => {
      let seen = false;
      const go = (o) => o.visible && ((seen ||= o === rings), o.children.forEach(go));
      for (; times > 0; times--) (seen = false), still.before(scene, (b) => F.intersectsSphere(B.set(V.fromArray(b), b[3])), eye.position), go(scene), still.after();
      return seen;
    };
    try {
      // (laid anew a few times, somewhere else or in front of you, and then left alone: it's taken to stand still there)
      for (let k = 0; k < 9; k++) lay(k % 2 && first ? 4 : first ? 5 : 0, k / 9, first), walk(18);
      walk(500);
      for (const rest of [3, 30, 300, 700]) for (const z of [-20, -28]) {
        for (let k = 0; k < 4; k++) lay(3 + k, k, z), assert.ok(walk(20), `in front of you at ${z}: ${beside} beside it, at ${first} at first, ${rest} pictures at rest`);
        assert.ok(walk(rest), "and still, at rest");
        lay(4, 0, 60), walk(20), assert.ok(!F.intersectsSphere(rings.boundingSphere)), walk(rest), lay(0, 0, 0), walk(rest);
      }
    } finally {
      still.stop();
    }
  }
});

test("vr: what's switched off on somebody who's never still sleeps on as they walk, and on it's there at once, where they are by then", () => {
  const scene = new THREE.Scene(), body = new THREE.Group(), box = new THREE.BoxGeometry(2, 2, 2), eye = look(0, 1.7, 60), still = createStill();
  // (boots they aren't wearing: seventy pieces, two of them on)
  const boot = (i) => body.children[i], x = (i) => boot(i).children[0].matrixWorld.elements[12], sleeps = (i) => still.of(boot(i)).host?.asleep[i] > 0;
  box.computeBoundingSphere(), scene.add(body);
  for (let i = 0; i < 70; i++) body.add(new THREE.Mesh(box).add(new THREE.Mesh(box))), boot(i).position.set(0, i % 9, 0), (boot(i).visible = i < 2);
  const walk = () => {
    const seen = [], go = (o) => o.visible && (seen.push(o), o.children.forEach(go)), F = sidesOf(eye);
    (body.position.x += 0.01), still.before(scene, (b) => F.intersectsSphere(B.set(V.fromArray(b), b[3])), eye.position), go(scene), still.after();
    return seen;
  };
  const is = (seen, i, why) => assert.ok(seen.includes(boot(i)) && seen.includes(boot(i).children[0]) && Math.abs(x(i) - body.position.x - boot(i).position.x) < 1e-9, why);
  try {
    let behind = 0, resting = 0;
    for (let i = 0; i < 700; i++) is(walk(), 1, "what's on goes along"), i >= 300 && ((behind = Math.max(behind, body.position.x - x(5))), (resting += sleeps(5)));
    assert.ok(behind < 0.01 * 16.5 && resting > 390, `${behind} m behind while it's off, and left alone in ${resting} of 400 pictures`);
    // on and off again and again, and elsewhere on the body each time
    for (let k = 1; k < 9; k++) {
      (boot(5).visible = true), (boot(5).position.x = k / 4), is(walk(), 5, `the ${k}th time`), is(walk(), 5), (boot(5).visible = false);
      for (let i = 0; i < 25; i++) assert.ok(!walk().includes(boot(5)));
    }
    // it only stirs while it's off; something in it is on by itself; one of the others goes, and one comes
    for (let i = 0; i < 700; i++) walk();
    (boot(6).children[0].position.y = 3), (boot(7).children[0].visible = false), body.remove(boot(69));
    walk(), (boot(6).visible = boot(7).visible = true), is(walk(), 6), assert.equal(boot(6).children[0].matrixWorld.elements[13], (6 % 9) + 3), assert.ok(!walk().includes(boot(7).children[0]));
    (boot(7).children[0].visible = true), is(walk(), 7), (boot(6).visible = boot(7).visible = false);
    for (let i = 0; i < 700; i++) walk();
    const more = new THREE.Mesh(box);
    boot(8).add(more), walk(), (boot(8).visible = true), assert.ok(walk().includes(more) && Math.abs(more.matrixWorld.elements[12] - body.position.x) < 1e-9);
    // they stand still in the end: all as it is, on or off
    for (let i = 0; i < 40; i++) (body.position.x -= 0.01), walk();
    for (const i of [1, 5, 20, 68]) assert.ok(Math.abs(x(i) - body.position.x - boot(i).position.x) < 1e-9, `${i}`);
  } finally {
    still.stop();
  }
});

/** A vertex shader as three.js makes it for a thing of that kind. */
const built = (name, defines = [], change = (s) => s) => {
  const open = (s) => s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, k) => open(THREE.ShaderChunk[k]));
  return `#version 300 es\n#define varying out\n${defines.map((d) => `#define ${d}`).join("\n")}\n${open(change(THREE.ShaderLib[name].vertexShader))}`.replace(/NUM_\w+/g, "0");
};

test("vr: a shader that moves its points is told from one that leaves them where the model has them", () => {
  const at = (line) => (s) => s.replace("#include <begin_vertex>", `#include <begin_vertex>\n${line}`);
  for (const name of ["basic", "lambert", "phong", "standard", "physical", "toon", "matcap"]) for (const d of [[], ["USE_INSTANCING", "USE_INSTANCING_COLOR"], ["USE_COLOR", "USE_SHADOWMAP", "USE_FOG"]]) assert.deepEqual(reads(built(name, d)), { stays: true, less: false, rows: d.includes("USE_INSTANCING"), ids: false, many: d.includes("USE_INSTANCING") }, `${name} ${d}`);
  const moves = {
    "a wave": at("transformed.y += sin(uT + transformed.x);"),
    "flattened": at("transformed.x *= 0.0;"),
    "narrower": at("transformed.xz *= 1.0 - uGone;"),
    "a wave, whole": at("transformed += wind * 0.1;"),
    "in a branch": at("if (uT > 0.5) { transformed = position * 2.0; }"),
    "in a branch, one line": at("if (uT > 0.5) transformed = position + vec3(0.0, uT, 0.0);"),
    "by a function's hand": (s) => at("{ vec3 n0 = vec3(0.0); turnIt(transformed, n0); }")(s).replace("void main()", "void turnIt(inout vec3 p, inout vec3 n) { p.x += uT; }\nvoid main()"),
    "after three.js": (s) => s.replace("#include <project_vertex>", "#include <project_vertex>\nmvPosition.xyz += sway;\ngl_Position = projectionMatrix * mvPosition;"),
    "on the screen": (s) => s.replace("#include <project_vertex>", "#include <project_vertex>\ngl_Position.xy += shake;"),
    "always before your eyes": (s) => s.replace("#include <project_vertex>", "#include <project_vertex>\ngl_Position = vec4(position.xy, 1.0, 1.0);"),
  };
  for (const [name, change] of Object.entries(moves)) assert.equal(reads(built("standard", [], change)).stays, false, name);
  assert.equal(reads(built("standard", ["USE_SKINNING"])).stays, false), assert.equal(reads(built("standard", ["USE_MORPHTARGETS"])).stays, false), assert.equal(reads(built("standard", ["USE_DISPLACEMENTMAP"])).stays, false);
  // one that goes altogether is nowhere; one that gets smaller comes nearer its middle: no matter for one of many, but in a big mesh that's somewhere else
  assert.deepEqual(["transformed *= 1.0 - uGone;", "transformed *= 0.0;", "if (uT > 0.5) transformed = vec3(0.0);"].map((s) => reads(built("standard", [], at(s)))).map((s) => [s.stays, s.less]), [[true, true], [true, false], [true, false]]);
  // what isn't built in doesn't count
  assert.equal(reads(built("standard", [], at("#ifdef WINDY\ntransformed.x += uT;\n#endif"))).stays, true), assert.equal(reads(built("standard", ["WINDY"], at("#ifdef WINDY\ntransformed.x += uT;\n#endif"))).stays, false);
  assert.equal(reads(built("standard", [], at("#if WINDS > 2\ntransformed.x += uT;\n#endif"))).stays, false, "what can't be told counts");
  // a shader of one's own
  const own = (body, more = "") => reads(`uniform float uT;\nvarying vec3 vAt;\n${more}\nvoid main() {\n${body}\n}`).stays;
  assert.equal(own("vec4 w = modelMatrix * vec4(position, 1.0);\nvAt = w.xyz;\ngl_Position = projectionMatrix * viewMatrix * w;"), true);
  assert.equal(own("vec4 w = modelMatrix * vec4(position, 1.0);\nw.y += uT;\ngl_Position = projectionMatrix * viewMatrix * w;"), false);
  assert.equal(own("gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);"), false, "not where the model stands");
  assert.equal(own("gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\nif (uT > 0.5) gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);"), false);
  assert.equal(own("vec3 p = position + normal * uT;\ngl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);"), false);
  assert.equal(own("vAt = position;\nlift();\ngl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0);", "void lift() { vAt.y += uT; }"), false);
  assert.equal(own("place();", "void place() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"), false);
  // which of many it is: that's another number once only some of them are drawn
  assert.equal(reads(built("standard", ["USE_INSTANCING"], (s) => s.replace("#include <color_vertex>", "#include <color_vertex>\nvColor.r = float(gl_InstanceID) * 0.1;"))).ids, true);
});

/** A mesh's triangles, each as its three points' numbers in everything it has, in its own order. */
const corners = (geo, i) => Object.entries(geo.attributes).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, t]) => Array.from({ length: t.itemSize }, (_, k) => t.getComponent(i, k))).join();
const triangles = (geo, index = geo.index, start = geo.drawRange.start, many = geo.drawRange.count) => {
  const out = [], n = Math.min(index ? index.count : geo.attributes.position.count, start + many);
  for (let i = start; i + 2 < n; i += 3) out.push([0, 1, 2].map((k) => corners(geo, index ? index.getX(i + k) : i + k)).join("|"));
  return out;
};

test("vr: a mesh in lots has every triangle once, turned the way it was, and each lot in its ball", () => {
  const torus = new THREE.TorusKnotGeometry(4, 1, 140, 14), loose = torus.toNonIndexed(), half = torus.clone();
  half.setDrawRange(600, 6000);
  const packed = new THREE.BufferGeometry(), src = loose.attributes.position, small = new Int16Array(src.count * 4);
  for (let i = 0; i < src.count; i++) for (let k = 0; k < 3; k++) small[i * 4 + k] = Math.round((src.getComponent(i, k) / 8) * 32767);
  packed.setAttribute("position", new THREE.BufferAttribute(small, 4, true)); // (four numbers to a point, as some packers leave them)
  const mixed = new THREE.BufferGeometry(), data = new THREE.InterleavedBuffer(new Float32Array(src.count * 6), 6);
  for (let i = 0; i < src.count; i++) data.array.set([src.getX(i), src.getY(i), src.getZ(i), 0, i % 3, 1], i * 6);
  mixed.setAttribute("position", new THREE.InterleavedBufferAttribute(data, 3, 0)), mixed.setAttribute("uv", new THREE.InterleavedBufferAttribute(data, 2, 4));
  for (const [name, geo] of Object.entries({ torus, loose, half, packed, mixed })) {
    const before = Object.values(geo.attributes).map((t) => t.version), s = ran(cut(geo));
    assert.deepEqual(triangles(geo, s.index, 0, Infinity).sort(), triangles(geo).sort(), name);
    assert.ok(s.n > 12, `${name}: ${s.n} lots`), assert.deepEqual(Object.values(geo.attributes).map((t) => t.version), before);
    let next = 0, size = 0;
    for (let l = 0; l < s.n; l++) {
      assert.equal(s.first[l], next), (next += s.many[l]);
      const [x, y, z, r] = s.ball.subarray(l * 4, l * 4 + 4);
      for (let i = s.first[l]; i < next; i++) assert.ok(V.fromBufferAttribute(geo.attributes.position, s.index.getX(i)).distanceTo(new THREE.Vector3(x, y, z)) <= r + 1e-5, `${name}: lot ${l}`);
      size += r / s.n;
    }
    assert.equal(next, s.index.count), geo.computeBoundingSphere(), assert.ok(size < geo.boundingSphere.radius * 0.45, `${name}: lots ${size.toFixed(2)} m wide of ${geo.boundingSphere.radius.toFixed(2)}`);
  }
  // flat faces share no points: a chip that takes neighbors together would light the dots between them like neither
  for (const asIs of [false, true]) {
    const s = ran(cut(loose, asIs, true));
    assert.equal(new Set(s.index.array).size, src.count), assert.deepEqual(triangles(loose, s.index, 0, Infinity).sort(), triangles(loose).sort());
  }
  assert.ok(new Set(ran(cut(loose)).index.array).size < src.count / 4);
  // one you see through keeps its order; one with three points of its own to each triangle has each of them once
  assert.deepEqual(triangles(torus, ran(cut(torus, true)).index, 0, Infinity), triangles(torus));
  const to = ran(same(loose));
  assert.ok(new Set(to).size < loose.attributes.position.count / 4), to.forEach((f, i) => assert.ok(f <= i && corners(loose, f) === corners(loose, i)));
});

/** Which of a mesh's triangles stand where in an index (each number once for each that's the same): worked out once. */
const NUMBERS = new WeakMap();
function numbers(geo, index) {
  const by = NUMBERS.get(geo) ?? { names: new Map(), of: new Map() };
  NUMBERS.set(geo, by);
  if (!by.of.has(index)) by.of.set(index, triangles(geo, index, 0, Infinity).map((s) => by.names.get(s) ?? (by.names.set(s, by.names.size), by.names.size - 1)));
  return by.of.get(index);
}

/** A chip and a renderer that only write down what they're asked for. */
function pretend(many = true) {
  const drawn = [], S = new WeakMap();
  const gl = { TRIANGLES: 4, UNSIGNED_SHORT: 0x1403, UNSIGNED_INT: 0x1405, shaderSource() {}, getExtension: (k) => (many && k === "WEBGL_multi_draw" ? { multiDrawElementsWEBGL: (mode, counts, a, type, offs, b, n) => { for (let i = 0; i < n; i++) gl.drawElements(mode, counts[a + i], type, offs[b + i]); } } : null), drawElements: (mode, n, type, at) => drawn.at(-1).runs.push([at / (type === 0x1403 ? 2 : 4), n]) };
  const r = {
    pass: 0, getContext: () => gl, info: { update() {}, render: { calls: 0 } }, properties: { get: (m) => S.get(m) ?? {} },
    renderBufferDirect(camera, scene, geo, material, o) {
      assert.equal(!scene, r.pass > 0), drawn.push({ o, geo, pass: r.pass, count: o.count, runs: [[geo.drawRange.start, geo.drawRange.count]] });
    },
  };
  /** Its shaders have come: one for things in many places, one for the others (or one more of either). */
  const has = (m, change, kinds = [["USE_INSTANCING", "USE_COLOR"], ["USE_COLOR"]]) => {
    const programs = S.get(m)?.programs ?? new Map(), back = hears(gl);
    for (const defines of kinds) {
      const vertexShader = {}, fragmentShader = {};
      gl.shaderSource(vertexShader, built("standard", defines, change)), gl.shaderSource(fragmentShader, `${m.flatShading ? "#define FLAT_SHADED\n" : ""}${THREE.ShaderLib.standard.fragmentShader}`);
      programs.set(programs.size, { vertexShader, fragmentShader });
    }
    back(), S.set(m, { programs });
  };
  return { r, gl, drawn, built: has };
}
/**
 * three.js's own picture: the shadows of what's in each light's box, then what's in view. → what each of these saw, the eyes'
 * first. (It has one frustum for all its pictures, and each light its own: a lamp's, which looks several ways one after the
 * other with one camera, is the same for all of them.)
 */
const FRUSTA = new WeakMap(), its = (who, camera) => (FRUSTA.has(who) || FRUSTA.set(who, new THREE.Frustum()), FRUSTA.get(who).copy(sidesOf(camera)));
function picture(r, scene, camera, lights = []) {
  const F = its(r, camera), list = [], saw = [F.clone()], go = (o, fn) => o.visible && (fn(o), o.children.forEach((c) => go(c, fn)));
  go(scene, (o) => o.isMesh && (!o.frustumCulled || o.intersectsFrustum(F)) && list.push([o, o.geometry]));
  for (const l of lights) for (const way of l.ways ?? [0]) {
    if (l.ways) l.lookAt(l.position.x + Math.cos(way), l.position.y - 0.4, l.position.z + Math.sin(way)), l.updateMatrixWorld(true);
    const G = its(l, l);
    (r.pass = saw.push(G.clone()) - 1), go(scene, (o) => o.isMesh && o.castShadow && (!o.frustumCulled || o.intersectsFrustum(G)) && r.renderBufferDirect(l, null, o.geometry, null, o, null));
  }
  r.pass = 0;
  for (const [o, geo] of list) o.onBeforeRender(), r.renderBufferDirect(camera, scene, geo, o.material, o, null);
  return saw;
}

test("vr: of a heavy thing only what can't be seen is left out, and the game has it back as it was", () => {
  for (const many of [true, false]) {
    const rnd = dice(11), some = (r) => (rnd() - 0.5) * 2 * r, { r, drawn, built } = pretend(many), scene = new THREE.Scene();
    const wall = new THREE.MeshStandardMaterial(), rock = new THREE.MeshStandardMaterial({ flatShading: true }), pane = new THREE.MeshStandardMaterial({ transparent: true }), glow = new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true });
    for (const m of [wall, rock, pane, glow]) built(m);
    const hill = new THREE.PlaneGeometry(400, 400, 60, 60).rotateX(-Math.PI / 2), knot = new THREE.TorusKnotGeometry(3, 1, 140, 14).toNonIndexed(), post = new THREE.CylinderGeometry(0.1, 0.15, 1.2, 12, 3);
    post.setDrawRange(0, 90);
    const land = new THREE.Mesh(hill, wall), art = new THREE.Mesh(knot, wall), twin = new THREE.Mesh(knot, rock), tower = new THREE.Mesh(new THREE.TorusKnotGeometry(6, 2.5, 320, 40), wall), glass = new THREE.Mesh(knot, pane), lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), glow), rails = new THREE.InstancedMesh(post, wall, 900);
    art.position.set(10, 3, -20), twin.position.set(-420, 5, 40), twin.rotation.x = 1, twin.scale.setScalar(2), (rails.frustumCulled = false), glass.position.set(-8, 4, -12);
    tower.position.set(900, 20, -2900); // (some seven dots wide from here, and most of its lots not as wide as one)
    lamp.position.set(0, 2, -90), scene.add(land, art, twin, tower, glass, lamp, rails);
    const seed = new THREE.InstancedBufferAttribute(Float32Array.from({ length: 900 }, (_, i) => i), 1);
    post.setAttribute("aSeed", seed);
    for (let i = 0; i < 900; i++) rails.setMatrixAt(i, M.makeRotationY(some(3)).setPosition(some(150), 0.6, some(150))), rails.setColorAt(i, new THREE.Color(i / 900, 0, 0));
    for (const o of [land, art, twin, rails]) o.castShadow = true;
    const sun = new THREE.OrthographicCamera(-30, 30, 30, -30, 1, 200);
    sun.position.set(20, 100, 10), sun.lookAt(0, 0, 0), sun.updateMatrixWorld(true);
    const moon = new THREE.OrthographicCamera(-20, 20, 20, -20, 1, 200), torch = Object.assign(new THREE.PerspectiveCamera(90, 1, 0.5, 40), { ways: [0, 1, 2, 3, 4, 5] });
    moon.position.set(60, 80, -70), moon.lookAt(55, 0, -60), moon.updateMatrixWorld(true), torch.position.set(8, 3, -14);
    const thin = createThin(r), draws = r.renderBufferDirect, asks = THREE.Mesh.prototype.intersectsFrustum;
    scene.traverse(thin.meet);
    while (thin.work(50));
    assert.deepEqual([thin.lots.size, thin.places.size, thin.wait.length], [5, 1, 0]);
    for (const e of thin.lots) if (e.o === tower) assert.ok(e.s.ball.filter((r, i) => i % 4 === 3 && r < DOT * 2900).length > e.s.n / 2, "most of its lots are smaller than a dot");
    let left = 0, whole = 0, cast = 0, far = 0, stand = null;
    const shared = new Map([...thin.lots].map((e) => [e.o, new Set(e.s.index.array).size]));
    assert.ok(shared.get(twin) === knot.attributes.position.count && shared.get(art) < shared.get(twin) / 4, "a flat one shares no points");
    for (const e of thin.lots) if (e.o === glass) assert.deepEqual(numbers(knot, e.s.index), numbers(knot, knot.index), "what's behind a pane stays behind it");
    for (let n = 0; n < 160; n++) {
      if (n % 40 === 39) for (let i = 0; i < 900; i += 7) rails.setMatrixAt(i, M.makeTranslation(some(150), 0.6, some(150))), (rails.instanceMatrix.needsUpdate = true), (rails.boundingSphere = null);
      if (n > 80) art.position.x += 0.2;
      if (n % 25 === 0) stand = new THREE.Vector2(some(3), some(3));
      if (n > 125) stand.x += 0.12; // (on foot)
      if (n === 100) rails.count = 500;
      if (n === 50) rails.setMatrixAt(5, M.makeTranslation(NaN, 0, 0)), (rails.instanceMatrix.needsUpdate = true); // (one that's nowhere: the others stay)
      // (a game may write how many while they're drawn)
      rails.onBeforeRender = n === 120 ? () => (rails.count = 480) : () => {};
      const eye = look(stand.x, 1.7, stand.y, n * 0.05, Math.sin(n / 20) * 0.5), said = rails.count;
      scene.updateMatrixWorld(true);
      const held = [land, art, twin, tower, glass, lamp, rails].map((o) => [o, o.geometry, o.frustumCulled, o.children]);
      let saw;
      drawn.length = 0;
      thin.look(eye), thin.before();
      try {
        // (no light, the sun, two of them, and a lamp that looks six ways)
        saw = picture(r, scene, eye, [[], [sun], [], [sun, moon], [torch], [sun]][n % 6]);
      } finally {
        thin.after();
      }
      for (const [o, geo, culled] of held) assert.ok(o.geometry === geo && o.frustumCulled === culled, "put back"), assert.deepEqual([geo.drawRange.start, geo.drawRange.count], [0, geo === post ? 90 : Infinity]);
      assert.equal(rails.count, n === 120 ? 480 : said), assert.equal(r.renderBufferDirect, draws), assert.equal(THREE.Mesh.prototype.intersectsFrustum, asks);
      const [F] = saw;
      for (const [pass, sides] of saw.entries()) {
        const shadow = pass > 0;
        for (const o of [land, art, twin, tower, glass]) {
          if (shadow && !o.castShadow) continue;
          const d = drawn.find((x) => x.o === o && x.pass === pass), P = o.geometry.attributes.position, has = new Set(), X = o.geometry.index, T = (X ?? P).count / 3, mine = d && numbers(o.geometry, d.geo.index), all = numbers(o.geometry, X);
          for (const [a, c] of d?.runs ?? []) for (let i = a / 3; i < Math.min((a + c) / 3, mine.length); i++) has.add(mine[i]);
          whole += T, (left += T - has.size);
          for (let t = n % 5; t < T; t += o === tower ? 55 : 5) {
            const p = [0, 1, 2].map((k) => V.clone().fromBufferAttribute(P, X ? X.getX(t * 3 + k) : t * 3 + k).applyMatrix4(o.matrixWorld));
            if (sides.planes.some((q) => p.every((v) => q.distanceToPoint(v) < 0))) continue;
            assert.ok(has.has(all[t]), `picture ${n}: a triangle ${shadow ? `in light ${pass}'s box` : "in view"} is missing`), o === tower && far++;
          }
        }
        const d = drawn.find((x) => x.o === rails && x.pass === pass), A = d && d.geo.attributes.instanceMatrix ? d.geo.attributes : null, rows = new Set();
        for (let i = 0; d && i < d.count; i++) {
          // each has all that's its own: its place, its color, its seed
          const seedOf = (A?.aSeed ?? seed).getX(i);
          rows.add(seedOf), assert.ok(seedOf < said, "no more than there are");
          if (!A) continue;
          assert.ok(A.instanceMatrix.array.subarray(i * 16, i * 16 + 16).every((v, k) => v === rails.instanceMatrix.array[seedOf * 16 + k])), assert.equal(A.instanceColor.getX(i), rails.instanceColor.getX(seedOf));
        }
        if (d) assert.equal(rows.size, d.count), assert.deepEqual([d.geo.drawRange.start, d.geo.drawRange.count], [0, 90], "as much of each as the game draws");
        for (let i = 0; i < said; i++) {
          rails.getMatrixAt(i, M), B.copy(post.boundingSphere).applyMatrix4(M);
          if (Number.isNaN(B.center.x)) continue;
          if (sides.intersectsSphere(B) && (shadow || B.radius > DOT * B.center.distanceTo(eye.position))) assert.ok(rows.has(i), `picture ${n}: post ${i} is missing${shadow ? ` in light ${pass}'s shadows` : ""}`), shadow && cast++;
        }
      }
      const L = drawn.some((x) => x.o === lamp), at = lamp.position.distanceTo(eye.position);
      if (F.intersectsSphere(B.set(lamp.position, 0.05))) assert.equal(L, 0.05 > SPARK * at);
      thin.rest();
    }
    assert.ok(left > whole * 0.55, `${Math.round((100 * left) / whole)} % left out`), assert.ok(cast > 200 && far > 1000, `${cast} ${far}`);
    // thrown away by the game: gone here too, and what the chip has of the game's own isn't touched
    // (three.js may know its points by the shape made here alone: so they go with it. Else only what was made here does)
    const off = (e, name) => e.s.shape.addEventListener("dispose", ({ target: t }) => gone.push([name, Object.values(t.attributes).filter((a) => Object.values(e.s.geo.attributes).includes(a)).length, Object.keys(t.attributes).length, t.index === e.s.index]));
    let gone = [];
    for (const e of thin.lots) if (e.o === art) off(e, "art");
    knot.dispose();
    assert.deepEqual([gone, thin.lots.size], [[["art", 3, 3, true]], 2]);
    for (const e of [...thin.lots, ...thin.places]) off(e, { [rails.id]: "rails", [land.id]: "land", [tower.id]: "tower" }[e.o.id]);
    (gone = []), thin.stop(), assert.deepEqual([thin.lots.size, thin.places.size, gone.sort()], [0, 0, [["land", 0, 0, true], ["rails", 0, 3, false], ["tower", 0, 0, true]]]);
  }
});

test("vr: a heavy thing that changes is taken anew, one that never stops changing is drawn whole, and what isn't fit for it is let be", () => {
  const { r, built } = pretend(), wall = new THREE.MeshStandardMaterial(), eye = look(0, 0, 30), scene = new THREE.Scene(), thin = createThin(r);
  const mesh = (geo = new THREE.TorusKnotGeometry(3, 1, 120, 14), m = wall) => scene.add(new THREE.Mesh(geo, m)).children.at(-1);
  const draw = () => (scene.updateMatrixWorld(true), thin.look(eye), thin.before(), picture(r, scene, eye), thin.after(), thin.work(50));
  const named = new THREE.MeshStandardMaterial(), many = new THREE.InstancedMesh(new THREE.TorusKnotGeometry(1, 0.3, 60, 8), named, 6), lone = new THREE.InstancedMesh(many.geometry, named.clone(), 6);
  const plain = mesh(), wire = mesh(undefined, new THREE.MeshStandardMaterial({ wireframe: true })), light = mesh(new THREE.BoxGeometry(1, 1, 1)), waving = mesh(), two = mesh(undefined, [wall, wall]);
  waving.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage), waving.geometry.morphAttributes = {};
  const pairs = new THREE.InstancedMesh(new THREE.TorusKnotGeometry(1, 0.3, 60, 8), wall, 6), odd = new THREE.InstancedBufferAttribute(new Float32Array(3), 1);
  (odd.meshPerAttribute = 2), pairs.geometry.setAttribute("odd", odd), scene.add(pairs, many, lone);
  scene.traverse(thin.meet), assert.equal(thin.wait.length, 4, "worth it, as far as one can see");
  thin.work(50), assert.deepEqual([thin.lots.size, thin.wait.length], [0, 4], "not before its shader's there");
  // (one that asks which of many it is, and one whose shader for many hasn't come)
  built(named, (s) => s.replace("#include <color_vertex>", "#include <color_vertex>\nvColor.r = float(gl_InstanceID);")), built(lone.material, undefined, [[]]);
  built(wall), thin.work(50);
  assert.deepEqual([...thin.lots].map((e) => e.o), [plain]), assert.deepEqual([thin.places.size, thin.wait], [0, [lone]]);
  // its points moved for good: cut anew. For the fourth time: let be
  for (let n = 1; n < 6; n++) {
    plain.geometry.attributes.position.setX(0, n), (plain.geometry.attributes.position.needsUpdate = true), draw(), draw();
    assert.equal(thin.lots.size, n < 3 ? 1 : 0, `change ${n}`);
    for (const e of thin.lots) assert.deepEqual(e.s.was.of.map(([k, , v]) => [k, v]), [["position", plain.geometry.attributes.position.version]]);
  }
  // another material, another shape; and out of the world, it's let go of
  const next = mesh();
  thin.meet(next), thin.work(50), assert.equal(thin.lots.size, 1);
  const paint = new THREE.MeshStandardMaterial({ transparent: true });
  built(paint), (next.material = paint), draw(), draw();
  assert.deepEqual([...thin.lots].map((e) => [e.m === paint, e.through]), [[true, true]]);
  next.geometry = new THREE.TorusKnotGeometry(2, 1, 120, 14), draw(), draw(), assert.equal([...thin.lots][0].s.geo, next.geometry);
  scene.remove(next);
  for (let i = 0; i < 1300; i++) thin.look(eye), thin.rest();
  assert.equal(thin.lots.size, 0);
  // the next visit has it sorted already
  const again = createThin(r), three = mesh(next.geometry, paint), t0 = [...[three].map((o) => (again.meet(o), again.work(50), [...again.lots][0].s.index))];
  thin.meet(three), thin.work(50), assert.equal([...thin.lots][0].s.index, t0[0]);
  thin.stop(), again.stop(), assert.ok(wire && light && two);
});

test("vr: a lean picture that goes wrong is drawn whole in the very same frame, and after three of those every one is", () => {
  const was = globalThis.XRWebGLLayer, session = { renderState: {}, updateRenderState(s) { Object.assign(this.renderState, s); } };
  globalThis.XRWebGLLayer = class {
    framebufferWidth = 8;
    framebufferHeight = 8;
    framebuffer = {};
    getViewport = () => ({ x: 0, y: 0, width: 4, height: 8 });
  };
  // a street behind you, and one before you
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), said = [], seen = [];
  box.computeBoundingSphere();
  for (const z of [-20, 20]) for (let i = 0; i < 12; i++) {
    const house = new THREE.Group();
    house.position.set(i * 3 - 18, 0, z), scene.add(house);
    for (let k = 0; k < 6; k++) house.add(new THREE.Mesh(box)), (house.children[k].position.y = k);
  }
  let fail = 0, asked = 0;
  const gl = { COLOR: 6144, colorMask() {}, clearBufferfv() {}, shaderSource() {}, getExtension: () => null, fenceSync: () => ({}), deleteSync() {}, getSyncParameter() {} };
  const renderer = {
    getContext: () => gl, domElement: new EventTarget(), state: { setMaterial() {} }, info: { reset() {}, update() {}, render: {} }, properties: { get: () => ({}) },
    getRenderTarget: () => null, setRenderTarget() {}, setRenderTargetFramebuffer() {}, renderBufferDirect() {}, shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
    render(s) {
      let n = 0;
      asked++, s.traverseVisible((o) => o.isMesh && n++), seen.push(n);
      if (fail > 0) throw (fail--, new Error("no such thing"));
    },
  };
  const E = { renderer, scene, camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500) }, d = createDrawer(session, (e) => said.push(e.message)), I = new THREE.Matrix4().elements;
  const pose = { transform: { matrix: I }, views: ["left", "right"].map((eye) => ({ eye, projectionMatrix: E.camera.projectionMatrix.elements.slice(), transform: { matrix: I } })) }, rig = new THREE.Object3D();
  const all = () => scene.children.length === 24 && scene.children.every((h) => h.children.length === 6), draw = () => ((seen.length = 0), d.draw(pose, rig), assert.ok(all(), "the game has all of it back"), [...seen]);
  E.camera.updateProjectionMatrix();
  try {
    d.use(E);
    for (let i = 0; i < 400; i++) draw();
    const [lean] = draw();
    assert.ok(lean >= 72 && lean < 110, `${lean} of 144: the street behind you isn't gone through`);
    // (a test may ask for the whole of it, to lay it beside a lean one)
    (SEE.whole = true), assert.deepEqual(draw(), [144]), (SEE.whole = false), assert.deepEqual(draw(), [lean]);
    for (let n = 1; n <= 3; n++) {
      fail = 1;
      assert.deepEqual(draw(), [lean, 144], `fault ${n}: the headset has its picture all the same`), assert.equal(said.length, n);
    }
    assert.deepEqual([said, draw()], [Array(3).fill("no such thing"), [144]], "and from then on it's whole");
    // one that can't be drawn even so is the frame's own trouble (session.js: a plain color, and a word in the report)
    (fail = 1), assert.throws(() => d.draw(pose, rig), /no such thing/), assert.ok(all());
  } finally {
    SEE.whole = false;
    d.stop();
    globalThis.XRWebGLLayer = was;
  }
  assert.equal(THREE.Object3D.prototype.add, ADD), assert.ok(asked > 400);
});

test("vr: the sun's shadows are made anew in every so-manieth picture, and never missing from one", () => {
  const was = globalThis.XRWebGLLayer, session = { renderState: {}, updateRenderState(s) { Object.assign(this.renderState, s); } };
  globalThis.XRWebGLLayer = class { framebufferWidth = 200; framebufferHeight = 100; getViewport = (v) => ({ x: v.eye === "left" ? 0 : 100, y: 0, width: 100, height: 100 }); };
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), lamp = new THREE.SpotLight(), shop = new THREE.Group(), out = [];
  (sun.castShadow = lamp.castShadow = true), shop.add(lamp), scene.add(sun, sun.target, shop), (shop.visible = false);
  // (a thing out of view that throws a shadow into it: gone through only when the shadows are made)
  const tree = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  (tree.castShadow = true), tree.position.set(0, 0, 9), scene.add(tree), sun.position.set(0, 9, 12), sun.target.position.set(0, 0, 6);
  let fail = 0;
  const apart = [], shadowMap = { enabled: true, autoUpdate: true, needsUpdate: false }, gl = { colorMask() {}, clearBufferfv() {}, shaderSource() {}, getExtension: () => null, fenceSync: () => ({}), deleteSync() {}, getSyncParameter() {} };
  const renderer = {
    getContext: () => gl, domElement: new EventTarget(), state: { setMaterial() {} }, info: { reset() {}, update() {}, render: {} }, properties: { get: () => ({}) }, shadowMap,
    getRenderTarget: () => null, setRenderTarget() {}, setRenderTargetFramebuffer() {}, renderBufferDirect() {},
    render() {
      if (fail > 0) throw (fail--, new Error("no such thing"));
      // (as three.js: every light that shines and has no map yet, or all of them, unless it's told to leave them)
      const all = shadowMap.autoUpdate || shadowMap.needsUpdate;
      if (scene.children.includes(tree) !== all) apart.push(all ? "shadows made without what throws them" : "gone through for nothing");
      if (all) for (const l of [sun, lamp]) if (l.castShadow && l.visible && (l === sun || shop.visible)) l.shadow.map ??= {};
      out.push(all ? "S" : "-"), (shadowMap.needsUpdate = false);
      for (const l of [sun, lamp]) assert.ok(l.shadow.map || (l === lamp && !shop.visible), "a picture with a light that has no shadows yet");
    },
  };
  const E = { renderer, scene, camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), look: { every: 1 } }, d = createDrawer(session, assert.ifError), I = new THREE.Matrix4().elements;
  const pose = { transform: { matrix: I }, views: ["left", "right"].map((eye) => ({ eye, projectionMatrix: E.camera.projectionMatrix.elements.slice(), transform: { matrix: I } })) }, rig = new THREE.Object3D();
  const draw = (n) => { out.length = 0; for (let i = 0; i < n; i++) d.draw(pose, rig), assert.ok(shadowMap.autoUpdate, "the game's own again"); return out.join(""); };
  try {
    d.use(E);
    assert.equal(draw(4), "SSSS"), (E.look.every = 2), assert.match(draw(8), /^(S-|-S){4}$/), (E.look.every = 3), assert.match(draw(12), /^-{0,2}(S--){3}S?-{0,2}$/);
    // (once it's known what stands still: what's out of view and only throws a shadow is gone through for the shadows alone)
    draw(400), (apart.length = 0), draw(30), assert.deepEqual(apart, []);
    // a light that comes on, a map of another size: at once, not when its turn comes
    draw(1), (shop.visible = true);
    while (draw(1) !== "S");
    assert.ok(lamp.shadow.map), assert.equal(draw(1), "-"), (sun.shadow.map = null), assert.equal(draw(1), "S");
    assert.equal(draw(1), "-"), (sun.shadow.needsUpdate = true), assert.equal(draw(1), "S"), (sun.shadow.needsUpdate = false);
    assert.equal(draw(1), "-"), (shadowMap.needsUpdate = true), assert.equal(draw(1), "S"), assert.deepEqual(apart.filter((w) => /without/.test(w)), []);
    // a place that makes its shadows itself (or has none) is left alone
    (shadowMap.autoUpdate = false), d.draw(pose, rig), assert.equal(shadowMap.autoUpdate, false), (shadowMap.autoUpdate = true);
    // one that goes wrong is drawn again there and then, its shadows with it
    const said = [], F = createDrawer(session, (e) => said.push(e.message));
    F.use(E), draw(1), (fail = 1), (out.length = 0), F.draw(pose, rig), assert.deepEqual([out.join(""), said.length, shadowMap.autoUpdate], ["S", 1, true]), F.stop();
  } finally {
    d.stop();
    globalThis.XRWebGLLayer = was;
  }
});

test("vr: a picture is made lean before it's drawn, and all is put back whatever goes wrong in it", () => {
  const src = read("js/vr/draw.js"), draw = src.slice(src.indexOf("    draw(pose, rig"), src.indexOf("    stop() {", src.indexOf("    draw(pose, rig")));
  assert.match(draw, /try \{[\s\S]*waits\.picture\(\(\) => lean\.draw\(both, \(\) => \(r\.info\.reset\(\), dressed\(E, rt, [\s\S]*\), oops, E\.look\?\.every \?\? 1\)\);\n\s*\} finally \{/);
  // one that goes wrong is drawn whole, there and then; and whatever happens, the game has all of it back
  const lean = read("js/engine/lean.js");
  assert.match(lean, /thin\.before\(\);\n\s*paint\(\);\n\s*\} catch \(err\) \{\n\s*bad\+\+, oops\(err\), lean\.back\(\), \(shadowMap\.autoUpdate = auto\), paint\(\);\n\s*\} finally \{\n\s*lean\.back\(\), \(shadowMap\.autoUpdate = auto\);/), assert.match(lean, /back: \(\) => \(still\?\.after\(\), thin\.after\(\)\),/);
  // over with VR, and with a chip that let go of everything (the page's own picture, made the same way, begins anew)
  assert.match(src, /stop\(\) \{\n\s*over = true;\n\s*made\.clear\(\);\n\s*for \(const k of \[\.\.\.LEAN\.values\(\)\]\) k\.stop\(\);/), assert.match(lean, /canvas\.addEventListener\("webglcontextlost", lean\.stop\);/);
  // a screen's picture goes the same way, from where its camera is in the world, by the size of its own dots; and every shader is heard from the start
  const engine = read("js/meta/engine.js");
  assert.match(engine, /camera\.updateWorldMatrix\(true, false\);[\s\S]*?\n\s*const paint = \(\) => leanOf\(api\)\.draw\(camera, \(\) => passRender\(\.\.\.a\), slip, every, dotOf\(camera, size\.y \* renderer\.getPixelRatio\(\)\)\);/);
  // and it waits for no shader (engine/patient.js), but for a photo: there's only the one of it
  assert.match(engine, /\n\s*photo \? paint\(\) : patience\.picture\(paint\);/), assert.match(engine, /photo = flat;[\s\S]{0,120}composer\.render\(dt\);\n\s*\} finally \{\n\s*photo = false;/);
  assert.ok(engine.indexOf("listen(renderer.getContext())") > 0 && engine.indexOf("listen(renderer.getContext())") < engine.indexOf("new THREE.Scene()"), "before anything has a shader");
  // sorted while the chip has the shaders to make, so nobody waits for it
  assert.match(src, /isReady\(\) === false\)\) await nap\(\), thin\?\.work\(easy \? 2 : 4\);/);
});
