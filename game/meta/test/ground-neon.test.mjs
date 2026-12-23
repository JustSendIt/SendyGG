// A building's Send tile has been flush with the ground since exteriors 89e750ca, and its neon lies flat on the lawn:
// its rim light round the plot, the glow lines across its top, the path from the door. Baked at full strength, at
// night under bloom it lit the lawn round every building as a blinding grid in the building's colour (sendy.gg,
// 2026-12-09). bake.js keeps that ground neon at GROUND_NEON of its glow, and leaves alone any neon standing up from
// the ground (door frames, signs, windows, a strip with its foot on the ground).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { BROAD_NEON, GROUND_NEON, GROUND_Y, dimBroad, dimGround } from "../../public/js/meta/bake.js";
import { BUILDING_GLOW } from "../../public/js/meta/building-neon.js";
import { BUILDING_NIGHT } from "../../public/js/meta/neon.js";
import { solidOf } from "../../tools/room-fit.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAN = JSON.parse(readFileSync(path.join(GAME, "public/models/meta/manifest.json"), "utf8")).landmarks;
const BLOOM = Number(readFileSync(path.join(GAME, "public/js/meta/engine.js"), "utf8").match(/new UnrealBloomPass\(new THREE\.Vector2\([^)]*\),\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)\)/)[1]);

/** Indexed triangles with white vertex colours. */
function geo(tris) {
  const pos = [], idx = [];
  for (const t of tris) for (const v of t) idx.push(pos.push(v) - 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos.flat(), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(pos.length * 3).fill(1), 3));
  g.setIndex(idx);
  return g;
}

test("ground neon: flat on the ground it's dimmed, standing up it keeps its glow", () => {
  assert.ok(GROUND_NEON > 0.2 && GROUND_NEON < 0.6, "dimmed, still lit");
  // lit lines on the lawn, never a bloom's blaze: under the bloom's threshold at night too (the buildings' own neon is over it by day)
  assert.ok(BUILDING_GLOW * GROUND_NEON * BUILDING_NIGHT < BLOOM, `ground neon at night ${(BUILDING_GLOW * GROUND_NEON * BUILDING_NIGHT).toFixed(2)}, bloom from ${BLOOM}`);
  assert.ok(BUILDING_GLOW > BLOOM);
  // a strip on the lawn at 3 cm
  const flat = geo([[[0, 0.03, 0], [1, 0.03, 0], [1, 0.03, 0.2]], [[0, 0.03, 0], [1, 0.03, 0.2], [0, 0.03, 0.2]]]);
  assert.equal(dimGround(flat), 6);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(flat.attributes.color.getX(i) - GROUND_NEON) < 1e-6);
  // a door frame's strip from the sill up, its foot shared with nothing low
  const up = geo([[[0, 0.03, 0], [0.1, 0.03, 0], [0.1, 1.9, 0]], [[0, 0.03, 0], [0.1, 1.9, 0], [0, 1.9, 0]]]);
  assert.equal(dimGround(up), 0);
  // shared corners: the strip's foot (indexed with the flat piece) keeps its glow, the flat piece's far end dims
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.03, 0, 1, 0.03, 0, 1, 0.03, 1, 0, 1.5, 0], 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
  g.setIndex([0, 1, 2, 0, 1, 3]);
  assert.equal(dimGround(g), 1, "only the corner no standing triangle uses");
  assert.ok(Math.abs(g.attributes.color.getX(2) - GROUND_NEON) < 1e-6 && g.attributes.color.getX(0) === 1);
});

test("ground neon: every building's tile rim light and glow lines lie wholly under GROUND_Y (so all are dimmed)", () => {
  const bad = [];
  let rims = 0;
  for (const [id, e] of Object.entries(MAN)) {
    if (!/^place-/.test(e.file ?? "")) continue;
    const A = solidOf(e.file, { all: true });
    for (const t of A.tris) {
      const nm = A.materials[t.m]?.name ?? "";
      if (!/^Neon_(Rim_|GlowLimeD$)/.test(nm)) continue;
      rims++;
      const top = Math.max(t[0][1], t[1][1], t[2][1]);
      if (top >= GROUND_Y) {
        bad.push(`${id}: ${nm} up to ${top.toFixed(3)}`);
        break;
      }
    }
  }
  assert.ok(rims > 1000, `${rims} rim triangles`);
  assert.deepEqual(bad, []);
});

test("broad neon facing the sky (a roof of it, a pool's face) is dimmed under the bloom's threshold; windows, signs and lines keep their glow", () => {
  assert.ok(BUILDING_GLOW * BROAD_NEON * BUILDING_NIGHT < BLOOM && BROAD_NEON > GROUND_NEON, "a lit surface, never a blaze, even at night");
  const at = (g, i) => g.attributes.color.getX(i);
  // a 3 m square of neon roof at 4 m (the Diamond Forge's lower roof): dimmed
  const roof = geo([[[0, 4, 0], [0, 4, 3], [3, 4, 3]], [[0, 4, 0], [3, 4, 3], [3, 4, 0]]]);
  assert.equal(dimBroad(roof), 6);
  assert.ok(Math.abs(at(roof, 0) - BROAD_NEON) < 1e-6);
  // a window (standing up), a strip along a roof's edge (narrow): their glow kept
  const win = geo([[[0, 2, 0], [2, 2, 0], [2, 4, 0]], [[0, 2, 0], [2, 4, 0], [0, 4, 0]]]);
  const strip = geo([[[0, 4, 0], [0, 4, 0.1], [3, 4, 0.1]], [[0, 4, 0], [3, 4, 0.1], [3, 4, 0]]]);
  assert.equal(dimBroad(win), 0);
  assert.equal(dimBroad(strip), 0);
  // on the ground it's dimGround's alone (not dimmed twice)
  const pad = geo([[[0, 0.03, 0], [0, 0.03, 2], [2, 0.03, 2]]]);
  assert.equal(dimBroad(pad), 0);
});
