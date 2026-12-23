// Every building's floor at ground level (the owner, 2026-12-08: "make sure all building have their floor at ground
// level so no user is walking through a raised floor in any building"). In Sendy Universe's world each landmark stands
// on its Send tile, flush with the ground: the floor you walk on at its door (world.js's tile collider and rooms-in.js's
// room floor, both the Door node's height at the landmark's scale) is the ground there, and nothing of the building
// stands above it from the doormat through the doorway into its room (the door leaves aside: they slide away).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { solidOf, scaleAt, voxels, ROOM_FIT } from "../../tools/room-fit.mjs";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { FLOOR_TOP, createRooms } from "../../public/js/meta/rooms-in.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { flush, pressSill } from "../../tools/classic-flush.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const MAN = read("public/models/meta/manifest.json").landmarks;
const CLASSIC = read("public/models/meta/manifest.classic.json").landmarks;
const ROOMS = read("public/models/meta/rooms.json");
const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);
const FLOOR = 0.06; // m: the floor at the door, at most this over the ground (the tile's top: a few cm, never a step)
const LIP = 0.04; // m: anything underfoot from the doormat into the room, at most this over that floor

/** The highest surface under (x, z) below `under` among tris (model metres), or -Infinity. */
function topAt(tris, x, z, under) {
  let top = -Infinity;
  for (const [a, b, c] of tris) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    // (an upward face only: a floor, a step or a ledge you could stand in; a crooked body's underside is none)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const ny = uz * vx - ux * vz;
    if (ny < 0.3 * Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx)) continue;
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
    if (l1 < -1e-6 || l2 < -1e-6 || l1 + l2 > 1 + 1e-6) continue;
    const y = l1 * a[1] + l2 * b[1] + (1 - l1 - l2) * c[1];
    if (y < under && y > top) top = y;
  }
  return top;
}

test("floors: every building's floor at its door is the ground there, and nothing raised stands between the doormat and its room", () => {
  let n = 0;
  const bad = [];
  for (const [id, p] of L.places) {
    const e = MAN[id];
    if (!e?.file) continue;
    const k = scaleAt(p, e);
    const { tris, door } = solidOf(e.file);
    assert.ok(door, `${id}: no Door node`);
    const [dx, dy, dz] = door;
    // the door's floor (model dy, drawn dy·k) against the ground the world has at the door
    const wx = p.x + dx * k * Math.cos(p.ry) + dz * k * Math.sin(p.ry), wz = p.z - dx * k * Math.sin(p.ry) + dz * k * Math.cos(p.ry);
    const ground = L.groundAt(wx, wz);
    const floor = dy * k;
    if (floor - ground > FLOOR || floor < ground - 0.01) bad.push(`${id}: floor ${floor.toFixed(3)} m over ground ${ground.toFixed(3)} at its door`);
    // underfoot from the doormat (1.6 m out from the door face) through the doorway's reveal, the middle of the way in
    const W = Math.min(1.1, ((e.doorway?.[0] ?? 3) / 2) - 0.4), under = dy + 0.5 / k;
    const near = tris.filter((t) => Math.max(t[0][0], t[1][0], t[2][0]) >= dx - W && Math.min(t[0][0], t[1][0], t[2][0]) <= dx + W
      && Math.max(t[0][2], t[1][2], t[2][2]) >= dz - 1.6 && Math.min(t[0][2], t[1][2], t[2][2]) <= dz + 0.7 && Math.min(t[0][1], t[1][1], t[2][1]) < under);
    let worst = -Infinity, at = null;
    for (let x = dx - W; x <= dx + W + 1e-6; x += 0.2)
      for (let z = dz - 1.6; z <= dz + 0.7 + 1e-6; z += 0.2) {
        const t = topAt(near, x, z, under);
        if (t > worst) (worst = t), (at = [x, z]);
      }
    if ((worst - dy) * k > LIP) bad.push(`${id}: ${((worst - dy) * k).toFixed(3)} m raised underfoot at ${at.map((v) => v.toFixed(1))} (model)`);
    // and in its room (rooms.json, rooms-in.js): nothing of the building between the floor and 1 m over it, where you
    // can stand (the room inside its own walls, IN m; the vestibule as wide as the doorway)
    const r = ROOMS[id], IN = 0.35, half = (e.doorway?.[0] ?? 3) / 2 - 0.1;
    const spaces = r ? [[r.box[0] + IN, r.box[1] - IN, r.box[2] + IN, r.box[3] - IN]] : [];
    if (r?.vest) spaces.push([Math.max(r.vest[0], dx - half), Math.min(r.vest[1], dx + half), r.vest[2], r.vest[3]]);
    for (const b of spaces) {
      const knee = dy + 1.0 / k;
      const inRoom = tris.filter((t) => Math.max(t[0][0], t[1][0], t[2][0]) >= b[0] && Math.min(t[0][0], t[1][0], t[2][0]) <= b[1]
        && Math.max(t[0][2], t[1][2], t[2][2]) >= b[2] && Math.min(t[0][2], t[1][2], t[2][2]) <= b[3] && Math.min(t[0][1], t[1][1], t[2][1]) < knee);
      // (a floor: raised a metre or more both ways, every sample half a metre round it raised too; a statue's foot, or
      // the foot of a wall the room runs through, is no floor)
      const up = new Map(), key = (i, j) => i * 10000 + j;
      for (let i = 0, x = b[0] + 0.1; x <= b[1] - 0.1; i++, x += 0.25)
        for (let j = 0, z = b[2] + 0.1; z <= b[3] - 0.1; j++, z += 0.25) {
          const t = topAt(inRoom, x, z, knee);
          if ((t - dy) * k > LIP) up.set(key(i, j), [t, x, z]);
        }
      const floors = [...up].filter(([q]) => [[2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, c]) => up.has(q + a * 10000 + c)));
      if (floors.length) {
        const [, [t, x, z]] = floors.reduce((m, f) => (f[1][0] > m[1][0] ? f : m));
        bad.push(`${id}: a floor ${((t - dy) * k).toFixed(3)} m up in its room at ${x.toFixed(1)},${z.toFixed(1)} (model)`);
      }
    }
    n++;
  }
  assert.ok(n >= 70, `checked ${n} buildings`);
  assert.deepEqual(bad, []);
});

test("floors: the stand-in a building shows before its model loads stands flush too (its tile and its collider)", () => {
  const src = readFileSync(path.join(GAME, "public/js/meta/standins.js"), "utf8");
  const sink = Number(src.match(/const SINK = ([\d.]+);/)?.[1]);
  const top = Number(src.match(/STANDIN_FLOOR = ([\d.]+) - SINK/)?.[1]);
  assert.ok(Number.isFinite(sink) && Number.isFinite(top), "standins.js says how far it sinks its tile");
  assert.ok(top - sink >= 0 && top - sink <= FLOOR, `the stand-in tile's top: ${(top - sink).toFixed(2)} m over the ground`);
  assert.match(src, /new THREE\.Group\(\);\n\s*sunk\.position\.y = -SINK;/, "the whole stand-in sits sunk");
  const world = readFileSync(path.join(GAME, "public/js/meta/world.js"), "utf8");
  assert.match(world, /y1: STANDIN_FLOOR, tag: `tile:\$\{p\.id\}`/, "world.js's tile collider is the stand-in's floor");
});

test("no wall to walk through: a room and its way in hold nothing of the building at body height, but where the wall has an opening", () => {
  // (the owner, 2026-12-08: a room that runs into a hall's tower, a neighbouring hall or a dam's reservoir walks like one
  // place: an opening where it passes a wall, or the room stops at it; never a wall you go through)
  const bad = [];
  for (const [id, p] of L.places) {
    const e = MAN[id], r = ROOMS[id];
    if (!e?.file || !r) continue;
    const k = scaleAt(p, e), { tris, door } = solidOf(e.file), V = voxels(tris), { lo, cell, solidAt } = V;
    const [dx, dy] = door, half = (e.doorway?.[0] ?? 3) / 2 - 0.15, IN = 0.35;
    const spaces = [[r.box[0] + IN, r.box[1] - IN, r.box[2] + IN, r.box[3] - IN]];
    if (r.vest) spaces.push([Math.max(r.vest[0], dx - half), Math.min(r.vest[1], dx + half), r.vest[2], r.vest[3]]);
    const k0 = Math.floor((dy + ROOM_FIT.body[0] / k - lo[1]) / cell), k1 = Math.floor((dy + ROOM_FIT.body[1] / k - lo[1]) / cell);
    // (the doorway's own reveal, its sides as you pass: the opening; the door face is 0.9 m in from the Door node)
    const face = door[2] - 0.9, reveal = (x, z) => Math.abs(x - dx) <= half + 0.5 && z <= face + 0.3 && z >= face - 0.9;
    let hits = 0, at = null;
    for (const [x0, x1, z0, z1] of spaces)
      for (let i = Math.ceil((x0 - lo[0]) / cell); (i + 1) * cell + lo[0] <= x1; i++)
        for (let l = Math.ceil((z0 - lo[2]) / cell); (l + 1) * cell + lo[2] <= z1; l++)
          for (let kk = k0; kk <= k1; kk++)
            if (solidAt(i, kk, l) && !reveal(lo[0] + (i + 0.5) * cell, lo[2] + (l + 0.5) * cell)) {
              hits++, (at ??= [lo[0] + (i + 0.5) * cell, lo[2] + (l + 0.5) * cell]);
              break;
            }
    if (hits) bad.push(`${id}: ${hits} cells of wall where you walk (one at ${at.map((v) => v.toFixed(1))}, model)`);
  }
  assert.deepEqual(bad, []);
});

/** The highest upward surface under the walk to a building's door (from `back` m inside its Door node out to `out` m
 * past it, `half` m either side), under `under` m over its floor: how far up it is over the floor, and where. */
function walkTop(tris, [dx, dy, dz], { half = 1.0, back = 0.25, out = 1.6, under = 0.9 } = {}) {
  const near = tris.filter((t) => Math.max(t[0][0], t[1][0], t[2][0]) >= dx - half && Math.min(t[0][0], t[1][0], t[2][0]) <= dx + half
    && Math.max(t[0][2], t[1][2], t[2][2]) >= dz - back && Math.min(t[0][2], t[1][2], t[2][2]) <= dz + out && Math.min(t[0][1], t[1][1], t[2][1]) < dy + under);
  let worst = -Infinity, at = null;
  for (let x = dx - half; x <= dx + half + 1e-6; x += 0.2)
    for (let z = dz - back; z <= dz + out + 1e-6; z += 0.2) {
      const t = topAt(near, x, z, dy + under);
      if (t > worst) (worst = t), (at = [x, z]);
    }
  return [worst - dy, at];
}

test("floors: the Playground's buildings (the classic ones) stand flush too: their floor at the door is the ground, no step or sill on the way to it", () => {
  // (they stood on the old Send tile, 0.46 m up: tools/classic-flush.mjs sank them and pressed their sills; the islands
  // draw them at most life size, so a model metre is at most a drawn one)
  const bad = [];
  let n = 0;
  for (const [id, e] of Object.entries(CLASSIC)) {
    const file = path.join(GAME, "public/models/meta", e.file);
    if (flush(file, { write: false }) || pressSill(file, undefined, { write: false })) bad.push(`${id}: not flush yet (node game/tools/classic-flush.mjs)`);
    const { tris, door } = solidOf(e.file);
    assert.ok(door, `${id}: no Door node`);
    if (door[1] > FLOOR) bad.push(`${id}: its floor at the door ${door[1].toFixed(3)} m up`);
    const [up, at] = walkTop(tris, door);
    if (up > LIP) bad.push(`${id}: ${up.toFixed(3)} m raised on the way to its door at ${at.map((v) => v.toFixed(1))} (model)`);
    n++;
  }
  assert.ok(n >= 70, `checked ${n} classic buildings`);
  assert.deepEqual(bad, []);
});

test("floors: inside every room as the game furnishes it, the floor is flush and nothing on it is a floor raised over it (no stage, dais or step)", () => {
  // (rooms-in.js: its floor FLOOR_TOP over the building's, which is the ground; a rug or a mat a few millimetres; and no
  // piece you could step up onto: no walkable piece at all, no flat top 0.6 m or more across low enough to step onto)
  const ROOMS_FIT = ROOMS, C = createColliders(L), root = new THREE.Group();
  const rooms = createRooms({ root, colliders: C, interact: { add: () => () => {} }, player: { pos: new THREE.Vector3() }, open: () => {}, fits: ROOMS_FIT });
  for (const [id, f] of Object.entries(ROOMS_FIT)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), all = solidOf(e.file, { all: true }), d = solidOf(e.file).door, mid = new THREE.Box3();
    for (const t of all.tris) for (const q of t) if (q[1] >= 0.85 && q[1] <= 6) mid.expandByPoint(new THREE.Vector3(...q));
    rooms.attach({ p, cat: e.category, fam: "#c6f000", body: null }, { k, door: new THREE.Vector3(...d), mid, entry: e, baked: null });
  }
  assert.ok(FLOOR_TOP > 0 && FLOOR_TOP <= 0.015, `the room's floor ${FLOOR_TOP} m over the building's`);
  const bad = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const r of rooms.list) {
    rooms.build(r);
    const id = r.pl.p.id;
    // the floor it's drawn on is the building's floor at its door, which is the ground there (the first test)
    if (Math.abs(r.floor - (MAN[id] && solidOf(MAN[id].file).door[1] * scaleAt(r.pl.p, MAN[id]))) > 1e-6) bad.push(`${id}: its room's floor isn't its building's`);
    for (const col of r.room.cols) if (col.walk) bad.push(`${id}: a piece to stand on, ${(col.y1 - r.floor).toFixed(2)} m up`);
    // its flat tops low enough to step onto: in the room's own frame (the group's), y over its floor
    let worst = null;
    r.room.g.traverse((o) => {
      if (!o.isMesh || o.parent !== r.room.g || o.position.lengthSq() > 0) return; // (the merged room: its moving parts stand apart)
      const P = o.geometry.attributes.position;
      for (let i = 0; i + 2 < P.count; i += 3) {
        a.fromBufferAttribute(P, i), b.fromBufferAttribute(P, i + 1), c.fromBufferAttribute(P, i + 2);
        n.subVectors(b, a).cross(c.clone().sub(a));
        if (n.y < 0.95 * n.length() || n.length() < 1e-9) continue;
        const y = (a.y + b.y + c.y) / 3;
        if (y <= FLOOR_TOP + LIP || y > 0.3) continue;
        const w = Math.max(a.x, b.x, c.x) - Math.min(a.x, b.x, c.x), dd = Math.max(a.z, b.z, c.z) - Math.min(a.z, b.z, c.z);
        if (w < 0.6 || dd < 0.6 || (worst && y <= worst[0])) continue;
        // (the foot of a piece of furniture, inside its solid, half a metre tall or more, is no floor: a plinth's base)
        const mx = (a.x + b.x + c.x) / 3, mz = (a.z + b.z + c.z) / 3, wp = r.at((r.fx0 + r.fx1) / 2 + mx, (r.fz0 + r.fz1) / 2 + mz);
        const foot = r.room.cols.some((q) => {
          const dx = wp.x - q.x, dz = wp.z - q.z, u = dx * q.c - dz * q.s, v = dx * q.s + dz * q.c;
          return Math.abs(u) <= q.hw + 1e-3 && Math.abs(v) <= q.hd + 1e-3 && q.y1 - r.floor >= 0.5;
        });
        if (!foot) worst = [y, w, dd];
      }
    });
    if (worst) bad.push(`${id}: a ${worst[1].toFixed(1)} × ${worst[2].toFixed(1)} m top ${worst[0].toFixed(2)} m over its floor`);
    rooms.drop(r);
  }
  assert.ok(rooms.list.length >= 60, `${rooms.list.length} rooms`);
  assert.deepEqual(bad, []);
});
