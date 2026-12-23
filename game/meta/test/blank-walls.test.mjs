// No white walls in Sendy Universe (the owner, 2026-12-06: "Make sure these white walls don't show up when new Sendy
// Universe world pushes to /world"): no building draws a blank face. A walk-in room never shows outside its building
// (every face it draws, its walls, ceiling, vestibule and furniture, stands inside the building's shell: the old
// bbox-sized rooms poked their white walls out through the buildings' fronts and roofs), and a building waiting for its
// model stands in its own district's look.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { createRooms } from "../../public/js/meta/rooms-in.js";
import { DISTRICTS, islandOf } from "../../public/js/meta/worlds.js";
import { ROOM_FIT, scaleAt, solidOf } from "../../tools/room-fit.mjs";
import { bareWalls, blank } from "../../tools/bare-walls.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const MAN = read("public/models/meta/manifest.json").landmarks;
const FITS = read("public/models/meta/rooms.json");
const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);

test("no white walls: every face a walk-in room draws stands inside its own building", () => {
  const C = createColliders(L), root = new THREE.Group();
  const rooms = createRooms({ root, colliders: C, interact: { add: () => () => {} }, player: { pos: new THREE.Vector3() }, open: () => {}, fits: FITS });
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), all = solidOf(e.file, { all: true }), d = solidOf(e.file).door;
    const mid = new THREE.Box3();
    for (const t of all.tris) for (const q of t) if (q[1] >= 0.85 && q[1] <= 6) mid.expandByPoint(new THREE.Vector3(...q));
    rooms.attach({ p, cat: e.category, fam: "#c6f000", body: null }, { k, door: new THREE.Vector3(...d), mid, entry: e, baked: null });
  }
  assert.ok(rooms.list.length >= 50, `${rooms.list.length} rooms`);
  const v = new THREE.Vector3();
  for (const r of rooms.list) {
    rooms.build(r);
    root.updateMatrixWorld(true);
    const p = r.pl.p, f = FITS[p.id], k = scaleAt(p, MAN[p.id]), door = solidOf(MAN[p.id].file).door;
    // inside: within the room's box grown by most of its margin (rooms-fit.test: that's all inside the building), or
    // its vestibule's, out to the doorway; from the floor to its ceiling
    const spare = (ROOM_FIT.margin - 0.08) / k, [x0, x1, z0, z1] = f.box, [vx0, vx1] = f.vest ?? [0, 0];
    const yLo = door[1] - 0.6 / k, yHi = door[1] + f.h + spare;
    let n = 0, out = 0, worst = null;
    r.room.g.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position, inst = o.isInstancedMesh ? o.count : 1, m = new THREE.Matrix4();
      for (let i = 0; i < inst; i++) {
        if (o.isInstancedMesh) o.getMatrixAt(i, m);
        for (let j = 0; j < pos.count; j++) {
          v.fromBufferAttribute(pos, j);
          if (o.isInstancedMesh) v.applyMatrix4(m);
          v.applyMatrix4(o.matrixWorld);
          const dx = v.x - p.x, dz = v.z - p.z, lx = (dx * Math.cos(p.ry) - dz * Math.sin(p.ry)) / k, lz = (dx * Math.sin(p.ry) + dz * Math.cos(p.ry)) / k, ly = v.y / k;
          const inBox = lx >= x0 - spare && lx <= x1 + spare && lz >= z0 - spare && lz <= z1 + spare;
          const inVest = f.vest && lx >= vx0 - spare && lx <= vx1 + spare && lz >= z1 - spare && lz <= door[2];
          n++;
          if ((inBox || inVest) && ly >= yLo && ly <= yHi) continue;
          out++;
          worst ??= [lx, ly, lz].map((x) => +x.toFixed(2));
        }
      }
    });
    assert.ok(n > 100, `${p.id}: a room with nothing drawn`);
    assert.equal(out, 0, `${p.id}: ${out} of the room's ${n} points outside the building (one at ${worst}, model metres; its box ${f.box}, h ${f.h})`);
    rooms.drop(r);
  }
});

test("no white walls: a building waiting for its model stands in its own district's look, never a plain box", () => {
  // standins.js reads a Sendy Universe district as its island (worlds.js islandOf), so no district falls to one look
  const src = readFileSync(path.join(GAME, "public/js/meta/standins.js"), "utf8");
  assert.match(src, /const dist = DISTRICT\[p\.region\] \?\? DISTRICT\[islandOf\(p\.region\)\] \?\? DISTRICT\.town;/);
  const looks = new Set(["forge", "kingdom", "valley", "frontier", "town", "sendlings"]);
  for (const d of DISTRICTS) assert.ok(looks.has(islandOf(d.id)), `${d.id}: no island look`);
  assert.ok(new Set(DISTRICTS.map((d) => islandOf(d.id))).size >= 5, "the districts in five looks or more");
});

test("no white walls: no building shows a big blank wall at the size it's drawn (tools/bare-walls.mjs)", () => {
  const bad = [];
  for (const [id, p] of L.places) {
    const e = MAN[id];
    if (!e?.file) continue;
    const top = bareWalls(e.file, scaleAt(p, e)).find(blank);
    if (top) bad.push(`${id}: ${top.area} m² (${top.w} × ${top.h} m) of plain ${top.mat} at ${top.at}`);
  }
  assert.deepEqual(bad, [], "a blank wall: dress it in the factory (parts_arch.py), then build_world.py -- --only <ids>");
});
