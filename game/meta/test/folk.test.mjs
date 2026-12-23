// The game's people (public/js/meta/folk.js): the real Sendling in its poses, simplified, tinted, in one draw; and
// none of the old simple figures (a ball head on a cylinder) left where people stand.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DETAIL, FOLK_HEIGHT, createFolk, folkBakeSync, folkColors, folkSoup, useFolkModel } from "../../public/js/meta/folk.js";
const here = path.dirname(fileURLToPath(import.meta.url));
const pub = (f) => path.join(here, "../../public", f);

async function sendling() {
  const buf = fs.readFileSync(pub("models/meta/sendling.glb"));
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
}
const bounds = (p) => {
  const b = new THREE.Box3();
  for (let i = 0; i < p.pos.length; i += 3) b.expandByPoint(new THREE.Vector3(p.pos[i], p.pos[i + 1], p.pos[i + 2]));
  return b;
};

test("a person is the real Sendling: 1.8 m, feet on the ground, its tint slots and its own colours, fewer triangles further off", async () => {
  useFolkModel(await sendling());
  const tris = {};
  for (const d of Object.keys(DETAIL)) {
    const b = folkBakeSync("stand", d);
    const box = bounds(b.body);
    assert.ok(Math.abs(box.min.y) < 0.05, `${d}: feet at the ground (${box.min.y.toFixed(3)})`);
    assert.ok(box.max.y > FOLK_HEIGHT * 0.85 && box.max.y < FOLK_HEIGHT * 1.05, `${d}: about ${FOLK_HEIGHT} m (${box.max.y.toFixed(2)})`);
    for (const k of [1, 2, 3]) assert.ok(b.body.slot.includes(k), `${d}: tint slot ${k}`);
    assert.ok(b.body.col.some((v, i) => i % 3 === 0 && v < 0.2), `${d}: its own dark parts (eyes, mouth) stay`);
    for (const v of b.body.pos) assert.ok(Number.isFinite(v));
    tris[d] = b.body.index.length / 3;
  }
  assert.ok(tris.full > tris.near && tris.near > tris.crowd && tris.crowd > tris.far, JSON.stringify(tris));
  assert.ok(tris.crowd < 700, `a crowd's person is cheap (${tris.crowd} triangles)`);
});

test("poses from the Sendling's own clips: a cheer has its arms up, a stride its legs apart", async () => {
  useFolkModel(await sendling());
  const stand = bounds(folkBakeSync("stand", "near").body), cheer = bounds(folkBakeSync("cheer", "near").body);
  assert.ok(cheer.max.y > stand.max.y + 0.05 || cheer.max.x - cheer.min.x < stand.max.x - stand.min.x, "the cheer's hands go up");
  const a = folkBakeSync("walkA", "near").body.pos.join(), b = folkBakeSync("walkB", "near").body.pos.join();
  assert.notEqual(a, b, "two strides, not one");
});

test("an arm baked apart turns at the shoulder and carries what's in its hand", async () => {
  useFolkModel(await sendling());
  const b = folkBakeSync("stand", "near", true);
  assert.ok(b.arm && b.arm.index.length > 0, "the right arm on its own");
  assert.ok(b.shoulder.x > 0.2 && b.shoulder.y > 0.6 && b.shoulder.y < 1.3, "the right shoulder");
  assert.ok(b.hand.y < -0.1, "the hand hangs below the shoulder at rest");
  const f = createFolk({ cap: 2, pose: "stand", detail: "near", arm: true, item: new THREE.BoxGeometry(0.1, 0.2, 0.1).toNonIndexed() });
  assert.equal(await f.ready, true);
  f.put(0, 1, 0, 2, 0, 1, 0);
  f.put(1, 1, 0, 2, 0, 1, 2.4);
  f.flush();
  const [body, arms] = f.meshes;
  assert.ok(body && arms, "two draws");
  const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4();
  arms.getMatrixAt(0, m0);
  arms.getMatrixAt(1, m1);
  const hand = (m) => b.hand.clone().applyMatrix4(m);
  assert.ok(hand(m1).y > hand(m0).y + 0.4, "a raised arm lifts its hand");
});

test("a crowd: one draw, each person in its own colours, the bob on the GPU", async () => {
  useFolkModel(await sendling());
  const f = createFolk({ cap: 300, pose: "cheer", detail: "crowd", bob: 0.1 });
  await f.ready;
  for (let i = 0; i < 300; i++) (f.put(i, i, 0, 0), f.colors(i, folkColors(["#ff0000", "#00ff00"][i % 2], i)));
  f.flush(true);
  assert.equal(f.meshes.length, 1);
  const tp = f.meshes[0].geometry.attributes.lodTintP;
  assert.ok(tp.array[0] > 0.9 && tp.array[1] < 0.05, "the first in red");
  assert.ok(tp.array[4] > 0.9 && tp.array[3] < 0.05, "the second in green");
  const c = folkColors("#3a6ad8", 2);
  assert.match(c.secondary, /^#[0-9a-f]{6}$/);
  assert.notEqual(c.secondary, c.primary, "a lighter second colour");
});

test("a person merged into a building's batch: triangles with their colours in, the tints applied", async () => {
  useFolkModel(await sendling());
  const s = folkSoup({ primary: "#ff0000", secondary: "#ffffff", accent: "#0000ff" });
  assert.equal(s.pos.length % 9, 0, "whole triangles");
  assert.equal(s.col.length, s.pos.length);
  let red = 0;
  for (let i = 0; i < s.col.length; i += 3) if (s.col[i] > 0.9 && s.col[i + 1] < 0.05 && s.col[i + 2] < 0.05) red++;
  assert.ok(red > 50, "its body in the person's own colour");
});

test("no simple figures left: the places people stand use the real Sendling", () => {
  const src = (f) => fs.readFileSync(pub(f), "utf8");
  // the old figure: a ball head in Sendling green with two eyes, on a cylinder or a trunk
  const OLD = /put\(\s*["']toon["'],\s*["']sph["'],\s*["']#9ee81f["']/;
  for (const f of ["js/meta/land/scenery.js", "js/meta/land/rooms/exchange.js", "js/meta/land/rooms/tavern.js", "js/meta/land/rooms/council.js", "js/meta/land/rooms/vault.js", "realm/citadel/kit.js"]) {
    const s = src(f);
    assert.ok(!OLD.test(s.replace(/function figureOld[\s\S]*?\n}\n/, "")), `${f}: no ball-head figure`);
    assert.match(s, /folk\.js/, `${f}: its people from folk.js`);
  }
  // the stadiums' and the Colosseum's fans: no capsule-and-ball people
  for (const f of ["js/meta/sports/scene.js", "js/meta/colosseum/stadium.js"]) {
    const s = src(f);
    assert.ok(!/CapsuleGeometry\(0\.22, 0\.35/.test(s), `${f}: no capsule fans`);
    assert.match(s, /createFolk/, `${f}: its crowd from folk.js`);
  }
  // the busker: a dressed Sendling, not a cylinder with a ball head
  const fm = src("js/meta/fun/front-models.js");
  assert.ok(!/geoS\(0\.3, 14, 10\), "#ffd9b0"/.test(fm), "front-models.js: no ball-head busker");
  assert.match(src("js/meta/fun/front-kinds.js"), /createAvatar/, "front-kinds.js: the busker is a Sendling");
});
