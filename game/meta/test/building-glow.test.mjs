// Every building glows at the same level (the owner, 2026-12-05: "the same glow levels so there is consistency in
// design"): each building model of both worlds (the islands' classic ones, the Crystal Palace's), its neon tinted in
// its colour at the shared glow (mats.js tintNeon, building-neon.js glowRGB) and baked as world.js bakes it, lands
// every neon part in one luminance band, whatever the colour; so does a stand-in's glow; by day it's over the
// bloom's threshold and at night it stays short of washing out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { liftNeon, neon, tintNeon } from "../../public/js/meta/mats.js";
import { bakeInPlace } from "../../public/js/meta/bake.js";
import { BUILDING_NIGHT } from "../../public/js/meta/neon.js";
import { BUILDING_GLOW, BUILDING_NEON, glowRGB, luminance } from "../../public/js/meta/building-neon.js";

const MODELS = new URL("../../public/models/meta/", import.meta.url);
const json = (u) => JSON.parse(readFileSync(u, "utf8"));
const BAND = [BUILDING_GLOW * 0.995, BUILDING_GLOW * 1.005];
const BLOOM = Number(readFileSync(new URL("../../public/js/meta/engine.js", import.meta.url), "utf8").match(/new UnrealBloomPass\(new THREE\.Vector2\([^)]*\),\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)\)/)[1]);

/** A building model's materials as the loader makes them (assets.js lifts the neon), one thin strip each, up off the
 *  ground (neon flat on the ground, the Send tile's, and broad neon facing the sky, a roof's, are dimmed on purpose:
 *  bake.js GROUND_NEON and BROAD_NEON, ground-neon.test). */
function modelOf(file) {
  const glb = readFileSync(new URL(file, MODELS));
  const j = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const root = new THREE.Group();
  (j.materials ?? []).forEach((mj, i) => {
    const p = mj.pbrMetallicRoughness ?? {};
    const m = new THREE.MeshStandardMaterial({ name: mj.name, roughness: p.roughnessFactor ?? 1 });
    m.color.setRGB(...(p.baseColorFactor ?? [1, 1, 1]).slice(0, 3));
    m.emissive.setRGB(...(mj.emissiveFactor ?? [0, 0, 0]));
    m.emissiveIntensity = mj.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    liftNeon(m);
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 0.06).translate(i * 2, 1, 0), m));
  });
  return { root, neonParts: (j.materials ?? []).filter((m) => /^Neon_/i.test(m.name ?? "")).length };
}
/** Every baked neon vertex's luminance, as drawn (its material's colour times its own). */
function bakedGlow(root) {
  const out = [];
  root.traverse((o) => {
    if (!o.isMesh || !/^Neon_/.test(o.material?.name ?? "")) return;
    const c = o.geometry.attributes.color, k = o.material.color;
    for (let i = 0; i < c.count; i++) out.push(luminance(c.getX(i) * k.r, c.getY(i) * k.g, c.getZ(i) * k.b));
  });
  return out;
}

test("building glow: every colour at the one luminance, glowing by day, not washed out at night", () => {
  for (const hex of BUILDING_NEON) {
    const rgb = glowRGB(hex);
    assert.ok(Math.abs(luminance(...rgb) - BUILDING_GLOW) < 1e-9, hex);
    assert.ok(luminance(...rgb) > BLOOM, `${hex} glows in daylight (over the bloom's ${BLOOM})`);
    assert.ok(Math.max(...rgb) * BUILDING_NIGHT < 8, `${hex} keeps its colour at night`);
  }
});

for (const [world, man] of [["Sendy Universe", "manifest.classic.json"], ["Crystal Palace", "manifest.json"]]) {
  test(`building glow (${world}): every building's neon lands in one band, whatever its colour`, () => {
    const landmarks = Object.entries(json(new URL(man, MODELS)).landmarks);
    assert.ok(landmarks.length > 50);
    landmarks.forEach(([id, e], n) => {
      const { root, neonParts } = modelOf(e.file);
      if (!neonParts) return;
      tintNeon(root, glowRGB(BUILDING_NEON[n % BUILDING_NEON.length]));
      root.updateMatrixWorld(true);
      bakeInPlace(root, { neonGain: 1, shadows: false });
      const lum = bakedGlow(root);
      assert.ok(lum.length > 0, `${id}: its neon baked`);
      for (const L of lum) assert.ok(L >= BAND[0] && L <= BAND[1], `${id}: a neon part at ${L.toFixed(3)}, not ${BUILDING_GLOW}`);
    });
  });
}

test("building glow: a stand-in's glow (a 2.2× tube, vertex coloured) shows the same level", () => {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(0.7), 3));
  const g = new THREE.Group().add(new THREE.Mesh(geo, neon("#ffffff", 2.2, { vertexColors: true, name: "standin" })));
  tintNeon(g, glowRGB("#7fb0ff"));
  const lum = bakedGlow(g);
  assert.ok(lum.length && lum.every((L) => L >= BAND[0] && L <= BAND[1]), `stand-in at ${lum[0]?.toFixed(3)}`);
});
