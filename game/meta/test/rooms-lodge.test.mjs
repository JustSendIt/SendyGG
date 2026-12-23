// The ski lodges and gear huts have insides in the house style (the owner, 2026-12-11: "make sure all buildings have
// interiors that are similar in branding and style to the rest of the interiors"): ski/houses.js is their shapes and
// doors, rooms-in.js house() their walls and room, rooms-lodge.js what's in it. Their view from the door is held by
// rooms-view.test.mjs, with every other room's.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createColliders } from "../../public/js/meta/collide.js";
import { ROOM, createRooms } from "../../public/js/meta/rooms-in.js";
import { createDoors, DOOR, FLOOR, HUT, HUT_FIT, hutShell, lodgeFit, lodgeShell } from "../../public/js/meta/ski/houses.js";
import { LODGE } from "../../public/js/meta/ski/resort.js";

const SENDY = { W: 22, D: 16, H: 13 };
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, ...o });
const MATS = { wood: std("#6b4630"), white: std("#f4ecff"), dark: std("#141a12"), lime: std("#c6f000"), glass: std("#9fe0ff"), stone: std("#5b5470"), skis: [1, 2, 3, 4, 5].map(() => std("#c6f000")) };
const HOUSES = [
  ["a base lodge", "ski-lodge", lodgeFit(LODGE), () => lodgeShell(MATS, LODGE)],
  ["the Sendy Ski Lodge", "ski-lodge", lodgeFit(SENDY), () => lodgeShell(MATS, SENDY)],
  ["a gear hut", "gear-hut", HUT_FIT, () => hutShell(MATS)],
];
const Y = 6, AT = { x: 900, y: Y, z: -700, ry: 2.1 };
const world = (lx, lz) => ({ x: AT.x + lx * Math.cos(AT.ry) + lz * Math.sin(AT.ry), z: AT.z - lx * Math.sin(AT.ry) + lz * Math.cos(AT.ry) });

/** A house with its room, as the resort stands it, on flat snow at Y. */
function stand(centre, fit, id = "h") {
  const colliders = createColliders({ groundAt: () => Y }), used = [];
  const player = { pos: new THREE.Vector3() }, root = new THREE.Group();
  const rooms = createRooms({ root, colliders, interact: { add: (o) => (used.push(o), () => {}) }, player, open: () => {} });
  let opened = 0;
  const door = { k: 0, set(k) { this.k = k; } }, grp = new THREE.Group();
  const r = rooms.house({ id, name: "Test Lodge", centre, ...AT, ...fit, grp, door, verb: "Gear up at", open: () => opened++ });
  return { colliders, rooms, r, player, used, door, grp, root, opened: () => opened };
}

test("lodges and huts: the room fits inside its walls and under its roof, and its floor is flush with the snow", () => {
  assert.ok(FLOOR <= 0.06, "never a step up into one");
  for (const [name, , f, shell] of HOUSES) {
    const [x0, x1, z0, z1] = f.room, [bx0, bx1, bz0, bz1] = f.body;
    assert.ok(x0 > bx0 && x1 < bx1 && z0 > bz0 && z1 < bz1, `${name}: its room is inside its walls`);
    assert.ok(x1 - x0 >= 7 && z1 - z0 >= 5.4 && f.h >= 3.2, `${name}: room to walk round in (${(x1 - x0).toFixed(1)} × ${(z1 - z0).toFixed(1)} × ${f.h.toFixed(1)} m)`);
    assert.ok(f.dh < f.h - 0.2 && f.way[1] - f.way[0] >= ROOM.aisle, `${name}: its doorway`);
    // nothing of the model inside the room (a ray down the middle of each square metre from under its ceiling to its floor
    // and, from the middle, to its walls), and nothing in the doorway
    const g = shell();
    g.updateMatrixWorld(true);
    for (const o of g.children) o.material.side = THREE.DoubleSide;
    const ray = new THREE.Raycaster(), clear = (a, b, what) => {
      const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), len = d.length();
      ray.set(new THREE.Vector3(...a), d.normalize());
      ray.far = len;
      const hit = ray.intersectObjects(g.children)[0];
      assert.ok(!hit, `${name}: ${what} (at ${hit?.point.toArray().map((v) => v.toFixed(2))})`);
    };
    const top = f.floor + f.h;
    for (let x = x0 + 0.02; x <= x1; x += (x1 - x0 - 0.04) / 8) for (let z = z0 + 0.02; z <= z1; z += (z1 - z0 - 0.04) / 8) clear([x, top + 0.1, z], [x, f.floor + 0.02, z], "nothing of its shell in its room");
    for (const x of [f.way[0] + 0.1, 0, f.way[1] - 0.1]) for (const y of [0.3, 1.2, f.dh - 0.1]) clear([x, f.floor + y, z1 - 0.1], [x, f.floor + y, bz1 + 3], "its doorway is open");
  }
});

test("lodges and huts: you walk in off the snow to the counter, the gear opens there, and the walls hold everywhere else", () => {
  for (const [name, centre, f] of HOUSES) {
    const w = stand(centre, f), r = w.r, y = Y + f.floor;
    // (the resort lays its floor: scene.js addHouse)
    w.rooms.build(r);
    assert.ok(r.room.view.cg && !r.room.view.centre.isEmpty(), `${name}: its centrepiece`);
    const ray = (a, b) => {
      const p = world(...a), q = world(...b), d = new THREE.Vector3(q.x - p.x, 0, q.z - p.z), len = d.length();
      return w.colliders.ray(new THREE.Vector3(p.x, y + 1, p.z), d.normalize(), len) >= len - 1e-6;
    };
    const [x0, x1, z0, z1] = f.room, front = f.body[3] + 2;
    assert.ok(ray([0, front], [0, z0 + ROOM.counter + 0.2]), `${name}: a clear way in up the aisle`);
    for (const x of [f.way[0] - 0.6, f.way[1] + 0.6]) assert.ok(!ray([x, front], [x, z1 - 0.5]), `${name}: its front is solid beside the door`);
    for (const [a, b] of [[[f.body[0] - 2, 0], [x0 + 0.5, 0]], [[f.body[1] + 2, 0], [x1 - 0.5, 0]], [[0, f.body[2] - 2], [0, z0 + 0.4]]]) assert.ok(!ray(a, b), `${name}: no way through its walls`);
    const e = w.used.at(-1), at = world(0, z0 + 3.2);
    assert.equal(e.verb, "Gear up at");
    assert.ok(Math.hypot(e.at.x - at.x, e.at.z - at.z) < 3 && Math.abs(e.at.y - y) < 1.5, `${name}: E is at its counter`);
    e.onInteract();
    assert.equal(w.opened(), 1, `${name}: E opens its gear`);
    w.rooms.drop(r);
  }
});

test("lodges and huts: built as you come near, doors open to you, the building hidden while the camera is inside, gone again when you leave", () => {
  const [, centre, f] = HOUSES[0], w = stand(centre, f), camera = { position: new THREE.Vector3(0, 0, 0) };
  const rooms = createRooms({ root: w.root, colliders: w.colliders, interact: { add: () => () => {} }, player: w.player, open: () => {}, camera });
  const r = rooms.house({ id: "x", name: "Lodge", centre, ...AT, ...f, grp: w.grp, door: w.door });
  const go = (lx, lz, dt = 0.1, n = 30) => {
    const p = world(lx, lz);
    w.player.pos.set(p.x, Y + f.floor, p.z), camera.position.set(p.x, Y + f.floor + 1.8, p.z);
    for (let i = 0; i < n; i++) rooms.update(dt, i * dt);
  };
  go(0, 90);
  assert.equal(r.room, null);
  go(0, f.body[3] + 3);
  assert.ok(r.room && w.door.k === 1, "its room is up and its doors are open");
  assert.equal(w.grp.visible, true);
  assert.equal(rooms.inside, false);
  go(0, 0);
  assert.ok(rooms.holding(w.player.pos.x, Y + 1, w.player.pos.z) === r, "the camera keeps to the room");
  assert.equal(w.grp.visible, false, "the A-frame doesn't show through its room");
  assert.equal(rooms.inside, true, "no snow falls in it");
  go(0, 90);
  assert.equal(r.room, null);
  assert.equal(w.grp.visible, true);
  assert.equal(w.door.k, 0, "its doors are shut again");
});

test("lodges and huts: the doors meet in the middle shut, and clear the doorway open", () => {
  const D = createDoors(new THREE.Group(), 2), d = D.add({ x: 0, y: 0, z: 0, ry: 0, doorZ: 1 }), m = new THREE.Matrix4();
  const leaf = (i) => (D.mesh.getMatrixAt(i, m), m.elements[12]);
  assert.ok(Math.abs(leaf(0) + DOOR.leaf / 2) < 0.02 && Math.abs(leaf(1) - DOOR.leaf / 2) < 0.02);
  assert.ok(DOOR.leaf * 2 >= DOOR.w, "shut, they cover it");
  d.set(1);
  assert.ok(leaf(1) - DOOR.leaf / 2 >= DOOR.w / 2 - 0.02 && leaf(0) + DOOR.leaf / 2 <= -DOOR.w / 2 + 0.02, "open, they're out of the way");
  assert.ok(HUT.W / 2 > DOOR.leaf * 1.5 + DOOR.slide - DOOR.leaf / 2, "a hut is wide enough for them to slide along");
});
