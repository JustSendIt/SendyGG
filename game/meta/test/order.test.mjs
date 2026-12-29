// The order solid things are drawn in (public/js/engine/order.js): whatever shares a shader comes together, each draw is the
// very same as before, and what's see-through stays where three.js has it.
//   node --test game/meta/test/order.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { keepShaders } from "../../public/js/engine/keepshaders.js";
import { byShader } from "../../public/js/engine/order.js";
import { chip } from "./chip.mjs";

/** Thirty materials of three kinds, made in turns, each on three boxes near and far (one of them in a row), and four panes of glass. */
function place() {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), M4 = new THREE.Matrix4(), solid = [];
  for (let i = 0; i < 30; i++) {
    const color = new THREE.Color().setHSL(i / 30, 0.6, 0.5), m = i % 3 === 0 ? new THREE.MeshStandardMaterial({ color }) : i % 3 === 1 ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color });
    solid.push(m);
    for (let k = 0; k < 3; k++) {
      const o = k === 2 && i % 6 === 0 ? new THREE.InstancedMesh(box, m, 2) : new THREE.Mesh(box, m);
      if (o.isInstancedMesh) o.setMatrixAt(0, M4.makeTranslation(1, 0, 0)), o.setMatrixAt(1, M4.makeTranslation(-1, 0, 0));
      o.position.set((i % 7) - 3, k - 1, -6 - ((i * 7 + k * 5) % 23)), scene.add(o);
    }
  }
  for (let i = 0; i < 4; i++) scene.add(Object.assign(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: "#88ccff", transparent: true, opacity: 0.2 + i / 10 })), { name: "glass" })), scene.children.at(-1).position.set(0, 0, -4 - ((i * 3) % 4));
  // (one that's to come first, whatever it wears)
  const first = new THREE.Mesh(box, solid[29]);
  (first.renderOrder = -1), first.position.set(0, 2, -9), scene.add(first, new THREE.HemisphereLight("#ffffff", "#446622", 1), new THREE.DirectionalLight("#ffffff", 2));
  return scene;
}
const says = (d) => JSON.stringify([d.text, d.numbers, d.points, d.draw]), switches = (list) => list.filter((d, i) => i && d.text.join() !== list[i - 1].text.join()).length;

test("solid things that share a shader are drawn one after the other: the same draws, a tenth of the switches", () => {
  const { g, draws } = chip(), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
  const r = keepShaders(new THREE.WebGLRenderer({ canvas, context: g })), scene = place(), cam = new THREE.PerspectiveCamera(80, 1, 0.1, 100);
  const picture = () => (r.render(scene, cam), draws.splice(0));
  picture();
  const was = picture();
  r.setOpaqueSort(byShader);
  const now = picture();
  assert.ok(was.length > 70 && switches(was) > 30, `${was.length} draws, ${switches(was)} switches by material`);
  assert.ok(switches(now) <= 6, `${switches(now)} switches by shader`);
  assert.deepEqual(now.map(says).sort(), was.map(says).sort());
  assert.equal(says(now[0]), says(was[0]), "what's to come first does");
  const clear = (list) => list.slice(-4).map((d) => d.numbers.opacity.join());
  assert.deepEqual(clear(now), clear(was), "see-through: back to front, as ever, after all the rest");
  assert.deepEqual(picture().map(says), now.map(says), "and so it stays");
});

test("in one shader it goes by material and then by nearness; one that's never been drawn comes where it would have", () => {
  const m = [0, 1, 2, 3].map(() => new THREE.MeshBasicMaterial()), item = (material, z, id, more = {}) => ({ groupOrder: 0, renderOrder: 0, material, materialVariant: 0, z, id, ...more });
  const list = [item(m[2], 1, 1), item(m[0], 9, 2), item(m[1], 5, 3), item(m[0], 2, 4), item(m[3], 0, 5), item(m[1], 5, 6, { renderOrder: 2 }), item(m[0], 2, 7, { materialVariant: 2 })];
  assert.deepEqual([...list].sort(byShader).map((i) => i.id), [4, 2, 7, 3, 1, 5, 6], "by material alone, as three.js has it");
});
