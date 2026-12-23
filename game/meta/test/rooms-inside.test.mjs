// A room never shows the outside world through its floor (2026-12-09: on sendy.gg at night, the Moderators' Lodge's
// room showed its Send tile's orange rim light and glow lines through its floor). A room's floor lies a centimetre
// over its door's sill (floors.test), and under it, inside the building's shell, are the tile's ground neon and paving
// (4–5 cm) and a few bodies' bases (up to 27 cm). So while the camera is in a room or its vestibule (both closed all
// round), its building's own model is hidden (rooms-in.js `pl.inRoom`, world.js hides `pl.grp`); and no road, the one
// other thing on the ground, runs under any room. Built as the game builds them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { createRooms } from "../../public/js/meta/rooms-in.js";
import { scaleAt, solidOf } from "../../tools/room-fit.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const MAN = read("public/models/meta/manifest.json").landmarks;
const FITS = read("public/models/meta/rooms.json");
const L = buildSpiral(read("public/meta/universe3d.json"), locationsOf().LOCATIONS);

function setup() {
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.05, 500), player = { pos: new THREE.Vector3() }, root = new THREE.Group();
  const rooms = createRooms({ root, colliders: createColliders(L), interact: { add: () => () => {} }, player, open: () => {}, fits: FITS, camera });
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), all = solidOf(e.file, { all: true }), d = solidOf(e.file).door, mid = new THREE.Box3();
    for (const t of all.tris) for (const q of t) if (q[1] >= 0.85 && q[1] <= 6) mid.expandByPoint(new THREE.Vector3(...q));
    rooms.attach({ p, cat: e.category, fam: "#c6f000", body: null }, { k, door: new THREE.Vector3(...d), mid, entry: e, baked: null });
  }
  return { rooms, camera, player, root };
}

test("rooms inside: anywhere a camera can be in a room or its vestibule counts as inside it, nowhere outside does", () => {
  const { rooms } = setup();
  assert.ok(rooms.list.length >= 60, `${rooms.list.length} rooms`);
  const bad = [];
  for (const r of rooms.list) {
    const id = r.pl.p.id, pt = (lx, lz, y) => [r.at(lx, lz).x, r.floor + y, r.at(lx, lz).z];
    // the room's floor all over, from a crouch to under the ceiling, a hand's width in from the walls
    for (let i = 0; i <= 6; i++)
      for (let j = 0; j <= 6; j++)
        for (const y of [0.3, 1.6, r.Hr - 0.1]) {
          const lx = r.fx0 + 0.1 + ((r.fx1 - r.fx0 - 0.2) * i) / 6, lz = r.fz0 + 0.1 + ((r.fz1 - r.fz0 - 0.2) * j) / 6;
          if (!rooms.within(r, ...pt(lx, lz, y))) bad.push(`${id}: (${lx.toFixed(1)}, ${y.toFixed(1)}, ${lz.toFixed(1)}) in the room isn't inside`);
        }
    const ax = (r.ox0 + r.ox1) / 2;
    if (r.bz1 - r.fz1 > 0.3 && !rooms.within(r, ...pt(ax, (r.fz1 + r.bz1) / 2, 1.6))) bad.push(`${id}: its vestibule isn't inside`);
    // outside: out past the doorway, beside the building, over its roof, under the ground
    if (rooms.within(r, ...pt(ax, r.bz1 + 1, 1.6))) bad.push(`${id}: a metre out of its doorway counts as inside`);
    if (rooms.within(r, ...pt(r.fx1 + 2, (r.fz0 + r.fz1) / 2, 1.6))) bad.push(`${id}: beside it counts as inside`);
    if (rooms.within(r, ...pt(ax, (r.fz0 + r.fz1) / 2, r.H + 2))) bad.push(`${id}: over its roof counts as inside`);
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} wrong:\n${bad.slice(0, 20).join("\n")}`);
});

test("rooms inside: with the camera in a built room its building's model is hidden, and back when the camera leaves or the room goes", () => {
  const { rooms, camera, player } = setup();
  for (const r of rooms.list.slice(0, 12)) {
    const id = r.pl.p.id, mid = r.at((r.fx0 + r.fx1) / 2, (r.fz0 + r.fz1) / 2);
    player.pos.set(r.doorAt.x, r.floor, r.doorAt.z);
    rooms.update(0.016, 1); // (built as you come to its door)
    assert.ok(r.room, `${id}: built at its door`);
    camera.position.set(mid.x, r.floor + 1.6, mid.z);
    rooms.update(0.016, 1.1);
    assert.equal(r.pl.inRoom, true, `${id}: camera in the room, its building shown`);
    const out = r.at((r.ox0 + r.ox1) / 2, r.bz1 + 6);
    camera.position.set(out.x, r.floor + 3, out.z);
    rooms.update(0.016, 1.2);
    assert.equal(r.pl.inRoom, false, `${id}: camera outside, its building hidden`);
    camera.position.set(mid.x, r.floor + 1.6, mid.z);
    rooms.update(0.016, 1.3);
    rooms.drop(r);
    assert.equal(r.pl.inRoom, false, `${id}: room gone, its building still hidden`);
  }
  // world.js hands the rooms its camera, and hides a place's group while the camera is in its room
  const world = readFileSync(path.join(GAME, "public/js/meta/world.js"), "utf8");
  assert.match(world, /createRooms\(\{.*\bcamera \}\);/, "world.js: createRooms gets the camera");
  assert.match(world, /pl\.grp\.visible = !pl\.inRoom && /, "world.js: a place's group hidden while the camera is in its room");
});

test("rooms inside: with you in the room, a camera swung a little past its walls (into the building's body) keeps the building hidden", () => {
  // (sendy.gg, 2026-12-09: a quick look round a metre from the Lodge's back wall flashed the building 10 times in 2 s)
  const { rooms, camera, player } = setup(), bad = [];
  let spots = 0;
  for (const r of rooms.list) {
    const id = r.pl.p.id, ax = (r.ox0 + r.ox1) / 2;
    player.pos.set(r.doorAt.x, r.floor, r.doorAt.z);
    rooms.update(0.016, 1);
    if (!r.room) { bad.push(`${id}: not built`); continue; }
    const look = (lx, lz, y, want, what) => {
      const w = r.at(lx, lz);
      camera.position.set(w.x, y, w.z);
      rooms.update(0.016, 1.1);
      if (r.pl.inRoom !== want) bad.push(`${id}: camera ${what}: building ${want ? "drawn" : "hidden"}`);
    };
    // you, mid-room
    const me = r.at((r.fx0 + r.fx1) / 2, (r.fz0 + r.fz1) / 2);
    player.pos.set(me.x, r.floor, me.z);
    const mx = (r.fx0 + r.fx1) / 2, mz = (r.fz0 + r.fz1) / 2, y = r.floor + 1.6;
    for (const [lx, lz, yy, what] of [[mx, r.fz0 - 0.3, y, "behind the back wall"], [r.fx0 - 0.3, mz, y, "past the left wall"], [r.fx1 + 0.3, mz, y, "past the right wall"], [mx, mz, r.floor + r.Hr + 0.3, "over the ceiling"]])
      if (lx > r.bx0 + 0.05 && lx < r.bx1 - 0.05 && lz > r.bz0 + 0.05 && yy < r.floor + r.H - 0.05) (look(lx, lz, yy, true, what), spots++);
    // out of the building it's drawn: behind it, and out of its door
    look(mx, r.bz0 - 1, y, false, "behind the building");
    look(ax, r.bz1 + 1, y, false, "out of the door");
    // the body is the walls' own box, ending at the door plane (not the model's bounds, which take in a porch, steps,
    // an awning or the roof's overhang): you just inside the door, a camera outside it is outside, under an overhang or
    // not, so walking in you see the building you're walking into
    const door = r.at(ax, r.bz1 - 0.3);
    player.pos.set(door.x, r.floor, door.z);
    look(ax, r.bz1 + 2, r.floor + 2.5, false, "2 m out of the door under its overhang, you just inside");
    look(ax, r.bz1 + 0.1, y, false, "just out of the door, you just inside");
    look(r.bx0 + 0.3, r.bz1 + 0.5, y, false, "out by the front corner, you just inside");
    // you outside, at the door: only a camera in the room itself hides it, as before
    const front = r.at(ax, r.bz1 + 3);
    player.pos.set(front.x, r.floor, front.z);
    if (r.fz0 - 0.3 > r.bz0 + 0.05) look(mx, r.fz0 - 0.3, y, false, "in the back wall, you outside");
    look(mx, mz, y, true, "in the room, you outside");
    rooms.drop(r);
  }
  assert.ok(spots > 100, `${spots} spots in the building's body`);
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} wrong`);
});

test("rooms inside: no road runs under any room (the one other thing on the ground that could show through a floor)", () => {
  const segs = Object.values(L.roads).flat(), bad = [];
  for (const [id, f] of Object.entries(FITS)) {
    if (!f) continue;
    const e = MAN[id], p = L.places.get(id), k = scaleAt(p, e), [x0, x1, z0, z1] = f.box.map((v) => v * k), c = Math.cos(p.ry), s = Math.sin(p.ry);
    for (const g of segs) {
      const w = (typeof g[6] === "number" ? g[6] : 4.6) / 2;
      for (let i = 0; i <= 40; i++) {
        const x = g[0] + ((g[2] - g[0]) * i) / 40 - p.x, z = g[1] + ((g[3] - g[1]) * i) / 40 - p.z, lx = x * c - z * s, lz = x * s + z * c;
        if (lx > x0 - w && lx < x1 + w && lz > z0 - w && lz < z1 + w) {
          bad.push(`${id}: road ${g[4]} under its room`);
          break;
        }
      }
    }
  }
  assert.deepEqual(bad, []);
});

test("rooms inside: a room's floor is solid all over, the joints between its boards and tiles closed underneath", () => {
  const { rooms, root } = setup(), ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), bad = [];
  for (const r of rooms.list) {
    rooms.build(r);
    root.updateMatrixWorld(true);
    const meshes = [];
    r.room.g.traverse((o) => o.isMesh && meshes.push(o));
    // a line of points 5 mm apart across the room's middle, both ways (more than a board's or a tile's width)
    const cx = (r.fx0 + r.fx1) / 2, cz = (r.fz0 + r.fz1) / 2 + 0.17;
    for (let i = 0; i <= 130; i++) {
      const d = -0.33 + i * 0.005;
      for (const [lx, lz] of [[cx + d + 0.4, cz], [cx + 0.4, cz + d]]) {
        const w = r.at(lx, lz);
        ray.set(new THREE.Vector3(w.x, r.floor + 1.2, w.z), down);
        ray.far = 1.3;
        const hit = ray.intersectObjects(meshes, false)[0];
        if (!hit || hit.point.y < r.floor - 0.045) {
          bad.push(`${r.pl.p.id}: through its floor at (${lx.toFixed(3)}, ${lz.toFixed(3)})`);
          break;
        }
      }
    }
    rooms.drop(r);
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} holes:\n${bad.slice(0, 20).join("\n")}`);
});

test("rooms inside: the camera stops short of a room's centrepiece (turned to the door mid-room, it sat inside the Diamond Forge's diamond), and looks through the rest of the furniture", () => {
  const { rooms } = setup(), bad = [];
  let centres = 0;
  for (const r of rooms.list) {
    rooms.build(r);
    const { boxes } = r.room.view, cols = r.room.cols.slice(-boxes.length); // (solid() makes one of each, in step)
    boxes.forEach((b, i) => {
      if (b.who === "centre") centres++;
      if ((cols[i].cam !== false) !== (b.who === "centre")) bad.push(`${r.pl.p.id}: ${b.who || "furniture"} at (${b.x.toFixed(1)}, ${b.z.toFixed(1)}) cam ${cols[i].cam}`);
    });
    rooms.drop(r);
  }
  assert.ok(centres >= 60, `${centres} centrepiece solids`);
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} wrong`);
});

test("rooms inside: from inside, the way out through the doorway stops just inside it (rooms-in.js doorRay, for the camera)", () => {
  const { rooms } = setup(), bad = [];
  for (const r of rooms.list) {
    const id = r.pl.p.id, ax = (r.ox0 + r.ox1) / 2, mid = (r.fz0 + r.fz1) / 2, w = r.at(ax, mid), o = new THREE.Vector3(w.x, r.floor + 1.4, w.z);
    const out = new THREE.Vector3(Math.sin(r.pl.p.ry), 0, Math.cos(r.pl.p.ry)); // (the place's +z: out of its door)
    const d = rooms.doorRay(o, out, 9, r), want = r.bz1 - 0.25 - mid;
    if (Math.abs(d - want) > 1e-6) bad.push(`${id}: ${d} out, not ${want}`);
    if (rooms.doorRay(o, out.clone().negate(), 9, r) !== Infinity) bad.push(`${id}: the doorway stops a look further in`);
    const stop = o.clone().addScaledVector(out, d), q = { x: stop.x, y: stop.y, z: stop.z };
    if (!rooms.within(r, q.x, q.y, q.z)) bad.push(`${id}: where it stops isn't inside`);
  }
  assert.equal(rooms.doorRay(new THREE.Vector3(), new THREE.Vector3(0, 0, 1)), Infinity, "in no room: no stop");
  assert.deepEqual(bad.slice(0, 10), []);
});

test("rooms inside: coming in through the doorway, its stop eases in over the vestibule (the camera follows you in, no jump to your back)", () => {
  // (sendy.gg, 2026-12-09: walking in, the camera dropped 2.3 m in one frame to a metre behind you)
  const { rooms } = setup(), bad = [];
  for (const r of rooms.list) {
    const id = r.pl.p.id, ax = (r.ox0 + r.ox1) / 2, out = new THREE.Vector3(Math.sin(r.pl.p.ry), 0, Math.cos(r.pl.p.ry));
    const D = Math.max(1.6, r.bz1 - r.fz1), far = 5;
    let last = null;
    for (let x = 0.01; x <= D + 1; x += 0.01) {
      const w = r.at(ax, r.bz1 - x), o = new THREE.Vector3(w.x, r.floor + 1.4, w.z);
      const L = rooms.doorRay(o, out, far, r), stop = Math.max(0, x - 0.25);
      if (L < stop - 1e-9) bad.push(`${id} ${x.toFixed(2)} m in: ${L.toFixed(2)} stops short of the doorway's own ${stop.toFixed(2)}`);
      if (x < 0.05 && L < far - 0.05) bad.push(`${id} at the door: ${L.toFixed(2)}, not about ${far} (where the camera was)`);
      if (x >= D && Math.abs(L - stop) > 1e-6) bad.push(`${id} ${x.toFixed(2)} m in, through: ${L.toFixed(2)}, not ${stop.toFixed(2)}`);
      if (last != null && Math.abs(L - last) > 0.06) bad.push(`${id} ${x.toFixed(2)} m in: jumps ${(L - last).toFixed(2)} in a centimetre`);
      last = L;
    }
    if (bad.length > 10) break;
  }
  assert.deepEqual(bad.slice(0, 10), []);
});
