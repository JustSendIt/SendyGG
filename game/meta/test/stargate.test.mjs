// The star gates (public/js/meta/stargate.js): every portal in Sendy Universe (the owner, 2026-12-06: "also make sure all
// portals are like star gates with intelligent design like the crystal palace"). Built from the real layout: the
// Ascension Deck's eleven drawn together, each gate in its own colour, hidden one at a time, and light to draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { GATE, starGates } from "../../public/js/meta/stargate.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const L = buildSpiral(JSON.parse(readFileSync(path.join(GAME, "public/meta/universe3d.json"), "utf8")), locationsOf().LOCATIONS);

test("star gates: every portal of Sendy Universe one, the Deck's drawn together, each its own colour, one hidden alone", () => {
  const root = new THREE.Group(), time = { value: 0 };
  const gates = L.portals.map((p) => ({ ...p, to: p.id }));
  const rings = starGates(root, gates, { time });
  assert.equal(rings.length, gates.length);
  for (const g of gates) {
    const r = rings.find((q) => q.to === g.id && q.x === g.x && q.z === g.z);
    assert.ok(r, `${g.id}: a gate`);
    assert.deepEqual([r.y, r.ry, r.href, r.label], [g.y ?? 0, g.ry, g.href, g.label]);
    assert.ok(r.mesh.isObject3D && r.mesh.parent === root, `${r.to}: an anchor for its label`);
  }
  // the Deck's eleven: one set of three instanced draws
  const sets = root.children.filter((o) => o.isInstancedMesh);
  const deckSet = sets.filter((m) => m.count === L.portals.filter((p) => p.deck).length);
  assert.equal(deckSet.length, 3, "the Deck's gates: three draws for the lot");
  assert.ok(sets.length <= 3 * (L.portals.length - L.portals.filter((p) => p.deck).length + 1), `${sets.length} draws for ${L.portals.length} gates`);
  // light: a gate's stone, crystal and gilt, its glow and its horizon
  const tris = (g) => g.attributes.position.count / 3;
  const per = deckSet.reduce((n, m) => n + tris(m.geometry), 0);
  assert.ok(per < 4000, `${Math.round(per)} triangles a gate`);
  // its colour: the glow's and the horizon's instance colour, the portal's own
  const glow = deckSet.find((m) => m.name === "Neon_stargates"), deck = rings.filter((r) => L.portals.find((p) => p.x === r.x && p.z === r.z)?.deck);
  deck.forEach((r, i) => assert.equal("#" + glow.getColorAt(i, new THREE.Color()).getHexString(), r.color, `${r.to}'s glow`));
  assert.equal(new Set(deck.map((r) => r.color)).size, deck.length, "no two the same");
  // hidden alone (the camera passing through it), and back
  const m = new THREE.Matrix4(), scale = new THREE.Vector3();
  deck[3].mesh.visible = false;
  for (const set of deckSet) {
    set.getMatrixAt(3, m);
    assert.equal(scale.setFromMatrixScale(m).length(), 0, "hidden");
    set.getMatrixAt(4, m);
    assert.ok(scale.setFromMatrixScale(m).length() > 1, "its neighbour still there");
  }
  assert.equal(deck[3].mesh.visible, false);
  deck[3].mesh.visible = true;
  deckSet[0].getMatrixAt(3, m);
  assert.ok(Math.abs(m.elements[12] - deck[3].x) < 1e-6 && Math.abs(m.elements[13] - deck[3].y) < 1e-6, "back where it stands");
  // you walk through its horizon: centred over the walk-through spot, at a Sendling's height and wider than one
  assert.ok(GATE.y - GATE.horizon < 1 && GATE.y + GATE.horizon > 3.5 && GATE.horizon > 1.5);
});

test("star gates: on the Deck they stand clear of each other", () => {
  const deck = L.portals.filter((p) => p.deck);
  const half = 2.5; // (m: half the widest gate, its dais and the crown's lowest rays)
  for (const p of deck)
    for (const q of deck) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 2 * half + 0.6, `${p.id} and ${q.id} ${Math.hypot(p.x - q.x, p.z - q.z).toFixed(1)} m apart`);
});
