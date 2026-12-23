// The Crystal Palace world's walk-in rooms fit their buildings (the owner, 2026-12-06: "make the buildings bigger in
// the crystal palace world so the insides of the buildings fit perfectly inside without the walls extruding outside
// covering the designs outside ... Also make the insides of the buildings realistic"): every room sits wholly inside
// its building's shell with room to spare, its way in lined up with the building's doorway; built as the game builds
// it (rooms-in.js), you walk in from the door down the aisle to the counter without meeting a thing, every piece of
// furniture stands inside the room and is solid, and nobody stands inside a wall at a building's front.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { ROOM, createRooms } from "../../public/js/meta/rooms-in.js";
import { ROOM_FIT, fitAll, outside, scaleAt, solidOf, voxels } from "../../tools/room-fit.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const MAN = read("public/models/meta/manifest.json").landmarks;
const FITS = read("public/models/meta/rooms.json");
const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);
const OPEN_AIR = ["forum", "plaza", "prizeDraw", "rally"]; // (a plaza, an amphitheatre, a stadium, a prize stand: no hall to go into)

test("rooms fit: rooms.json is current (tools/room-fit.mjs), a room for every place with a doorway but the open-air ones", async () => {
  assert.deepEqual(await fitAll(), FITS, "rooms.json is out of date: run node game/tools/room-fit.mjs");
  for (const [id, p] of L.places) {
    if (!MAN[id]?.doorway) continue;
    if (OPEN_AIR.includes(id)) assert.equal(FITS[id], null, `${id}: open air`);
    else assert.ok(FITS[id], `${id}: no room fits it`);
    void p;
  }
});

test("rooms fit: every room wholly inside its building, with room to spare, its way in on the doorway", () => {
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), { tris, door } = solidOf(e.file), V = voxels(tris);
    const [x0, x1, z0, z1] = f.box, spare = (ROOM_FIT.margin - 0.08) / k;
    // grown by most of its margin all round, still none of it outside the building
    const grown = { x0: x0 - spare, x1: x1 + spare, z0: z0 - spare, z1, y0: door[1], y1: door[1] + f.h };
    assert.ok(outside(V, grown, door) < 0.005, `${id}: ${Math.round(outside(V, grown, door) * 100)}% of its room out of the building`);
    // as big as a room should be, at the size it's drawn
    assert.ok((x1 - x0) * k >= ROOM_FIT.minW - 0.01 && (z1 - z0) * k >= ROOM_FIT.minD - 0.01, `${id}: ${((x1 - x0) * k).toFixed(1)} × ${((z1 - z0) * k).toFixed(1)} m`);
    assert.ok(f.h * k >= ROOM_FIT.minH - 0.01, `${id}: ${(f.h * k).toFixed(1)} m high`);
    // its way in: across the door, out to the doorway's plane, as wide as the doorway
    const [ox0, ox1] = f.vest ?? [door[0] - e.doorway[0] / 2, door[0] + e.doorway[0] / 2];
    assert.ok(ox0 <= door[0] - e.doorway[0] / 2 + 0.01 && ox1 >= door[0] + e.doorway[0] / 2 - 0.01, `${id}: its way in is narrower than the doorway`);
    assert.ok(x0 <= door[0] && x1 >= door[0], `${id}: the room isn't across the door`);
    if (f.vest) assert.ok(Math.abs(f.vest[3] - (door[2] - 0.25)) < 0.01 && Math.abs(f.vest[2] - z1) < 0.01, `${id}: its vestibule from the room to the doorway`);
    else assert.ok(door[2] - 0.25 - z1 < ROOM_FIT.wall / k + 0.05, `${id}: the room stops short of the doorway with no way through`);
  }
});

test("rooms fit: built as the game builds them, in from the door to the counter clear, the furniture inside and solid", () => {
  const C = createColliders(L), root = new THREE.Group(), interacts = [];
  const rooms = createRooms({ root, colliders: C, interact: { add: (o) => (interacts.push(o), () => {}) }, player: { pos: new THREE.Vector3() }, open: () => {}, fits: FITS });
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e);
    const all = solidOf(e.file, { all: true }), d = solidOf(e.file).door;
    const mid = new THREE.Box3();
    for (const t of all.tris) for (const q of t) if (q[1] >= 0.85 && q[1] <= 6) mid.expandByPoint(new THREE.Vector3(...q));
    const pl = { p, cat: e.category, fam: "#c6f000", body: null };
    assert.ok(rooms.attach(pl, { k, door: new THREE.Vector3(...d), mid, entry: e, baked: null }), `${id}: attached`);
  }
  assert.equal(rooms.list.length, Object.values(FITS).filter(Boolean).length);
  const pos = { x: 0, z: 0 };
  for (const r of rooms.list) {
    rooms.build(r);
    const id = r.pl.p.id, cx = (r.fx0 + r.fx1) / 2, cz = (r.fz0 + r.fz1) / 2, ax = (r.ox0 + r.ox1) / 2, back = r.fz0;
    // walk in: from 1.5 m out in front of the doorway, through it and down the aisle to where you open the place
    const from = { x: ax, z: r.bz1 + 1.5 }, to = { x: ax, z: back + 1.9 + 1.3 };
    for (let t = 0; t <= 1; t += 0.01) {
      const w = r.at(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
      (pos.x = w.x), (pos.z = w.z);
      assert.equal(C.push(pos, 0.4, r.floor, r.floor + 1.8), false, `${id}: something in the way ${((1 - t) * (from.z - to.z)).toFixed(1)} m from the counter`);
    }
    const open = interacts.find((o) => o.id === `room:${id}`);
    const w = r.at(to.x, to.z);
    assert.ok(open && Math.hypot(open.at.x - w.x, open.at.z - w.z) < open.radius, `${id}: the counter's E in reach`);
    // every piece of furniture inside the room (its walls' inner faces) and in none of the aisle
    for (const c of r.room.cols) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const wx = c.x + sx * c.hw * c.c + sz * c.hd * c.s, wz = c.z - sx * c.hw * c.s + sz * c.hd * c.c;
        const lx = (wx - r.pl.p.x) * Math.cos(r.pl.p.ry) - (wz - r.pl.p.z) * Math.sin(r.pl.p.ry), lz = (wx - r.pl.p.x) * Math.sin(r.pl.p.ry) + (wz - r.pl.p.z) * Math.cos(r.pl.p.ry);
        assert.ok(lx >= r.fx0 - 0.02 && lx <= r.fx1 + 0.02 && lz >= r.fz0 - 0.02 && lz <= r.fz1 + 0.02, `${id}: a piece of furniture through the wall (${lx.toFixed(2)}, ${lz.toFixed(2)})`);
      }
    }
    // a room's worth of things in it, its draw calls few
    assert.ok(r.room.cols.length >= 2, `${id}: an empty room`);
    let meshes = 0, tris = 0;
    r.room.g.traverse((o) => o.isMesh && (meshes++, (tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3)));
    assert.ok(meshes <= 16 && tris < 120_000, `${id}: ${meshes} meshes, ${Math.round(tris)} triangles`);
    // and nobody stands in a wall at its front
    const f = r.at(ax, r.bz1 + 1.3);
    (pos.x = f.x), (pos.z = f.z);
    assert.equal(C.push(pos, 0.45, r.floor, r.floor + 1.8), false, `${id}: its front spot inside a wall`);
    rooms.drop(r);
    assert.equal(r.room, null);
  }
  void ROOM;
});
