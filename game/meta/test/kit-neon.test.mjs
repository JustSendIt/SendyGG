/**
 * A building's neon tinted to a colour (mats.js tintNeon) is always a real colour: a World Kit world handed it its trim
 * as "#ffffff" and every landmark's neon went NaN, which the bloom smeared over the whole screen (black, at night).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { tintNeon } from "../../public/js/meta/mats.js";

const building = () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count * 3).fill(0.5), 3));
  root.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name: "Neon_baked", vertexColors: true })));
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ name: "Neon_sign", color: 0xffffff })));
  return root;
};
const colours = (root) => {
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    out.push(...o.material.color.toArray());
    if (o.geometry.attributes.color) out.push(...o.geometry.attributes.color.array);
  });
  return out;
};

test("tintNeon: a hex colour, linear rgb, black, or nonsense: every neon colour stays a real number", () => {
  for (const c of ["#ffffff", "#ccff00", "#000000", [1.2, 0.4, 0.1], [0, 0, 0], "white", "#fff", [NaN, 1, 1], ["#", "f", "f"], 7]) {
    const b = building();
    tintNeon(b, c);
    assert.ok(colours(b).every(Number.isFinite), `${JSON.stringify(c)}: no NaN, no Infinity`);
  }
  // a hex is really taken: the sign's copy is lime now, not white
  const lime = building();
  tintNeon(lime, "#ccff00");
  const sign = lime.children[1].material.color;
  assert.ok(sign.g > sign.b * 4, "lime");
  // nonsense changes nothing
  const kept = building();
  tintNeon(kept, "white");
  assert.deepEqual(colours(kept), colours(building()));
});
