// In a building's room the free camera on foot eases lower, flatter and nearer at the door (camera.js ROOM, room()),
// so the room's far wall and its centrepiece are in view as you come in (sendy.gg, 2026-12-09: indoors it looked
// steeply down from high behind you), and back to how you had it as you leave; a look of your own is always yours.
// Everywhere else the camera is just as it was: out of rooms, driving, riding, sat in a cabin, over the shoulder and
// from the eyes, a camera told it's in a room follows frame for frame the same path as one never told.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { ROOM, createCamera } from "../../public/js/meta/camera.js";
import { createRooms } from "../../public/js/meta/rooms-in.js";

function rig() {
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.25, 2400);
  const cam = createCamera(camera, { ray: () => 1e6 });
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), yaw: 0, grounded: true, state: { speed: 0, flying: false } };
  return { camera, cam, player };
}
const input = (dx = 0, dy = 0, zoom = 0) => ({ orbit: { dx, dy }, zoom });

/** A scripted few seconds of play (moves, looks, zooms, a jump, a car, a cabin, a ride, the views), the camera told
 *  `room` every frame; its position and look, every frame. */
function play(kind, room, ray = null) {
  const { camera, cam, player } = rig();
  cam.snap(player);
  const out = [], dir = new THREE.Vector3();
  for (let i = 0; i < 420; i++) {
    const t = i / 60, dt = 1 / 60, st = player.state;
    // on the move: walking, running, turning, a jump in the middle
    st.speed = i < 60 ? 0 : i < 200 ? 4 : 9;
    player.yaw = Math.sin(t * 0.7) * 1.2;
    player.pos.x += Math.sin(player.yaw) * st.speed * dt;
    player.pos.z += Math.cos(player.yaw) * st.speed * dt;
    player.grounded = !(i > 240 && i < 290);
    player.pos.y = player.grounded ? 0 : Math.sin(((i - 240) / 50) * Math.PI) * 1.6;
    if (kind === "car") cam.chase({ x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, speed: st.speed * 4 });
    if (kind === "cabin") cam.seat({ x: player.pos.x, y: 30, z: player.pos.z, face: 0.4, roll: Math.sin(t) * 0.05, nod: 0, mid: { x: player.pos.x, y: 29.5, z: player.pos.z } });
    if (kind === "ride") st.mount = "bike";
    if (kind === "shoulder" || kind === "first") cam.setView(kind);
    if (kind === "ride") cam.setView("shoulder");
    if (room != null) cam.room(room(i), ray);
    const look = i > 120 && i < 140 ? input(6, i % 2 ? 3 : -2) : i === 300 ? input(0, 0, 2) : input();
    cam.update(dt, t, player, look, false, 0);
    camera.getWorldDirection(dir);
    out.push([...camera.position.toArray(), ...dir.toArray(), camera.fov]);
  }
  return out;
}

test("camera in a room: out of rooms, and in a car, a cabin, on a ride, over the shoulder or from the eyes, nothing changes", () => {
  const same = (a, b, what) => {
    assert.equal(a.length, b.length);
    for (let i = 0; i < a.length; i++)
      for (let j = 0; j < a[i].length; j++) assert.ok(Math.abs(a[i][j] - b[i][j]) < 1e-9, `${what}: frame ${i} differs (${a[i]} vs ${b[i]})`);
  };
  // outdoors: told "not in a room" every frame, the same path as never told
  same(play("foot", null), play("foot", () => false), "on foot outdoors");
  // the other cameras ignore a room altogether, in and out of it as they go
  for (const kind of ["car", "cabin", "ride", "shoulder", "first"]) {
    const base = play(kind, null);
    same(base, play(kind, () => true), `${kind}, in a room`);
    same(base, play(kind, () => true, () => 1.2), `${kind}, in a room by its doorway`);
    same(base, play(kind, (i) => i > 100 && i < 300), `${kind}, through a room`);
  }
});

test("camera in a room: on foot it eases lower, flatter and nearer at the door, and back to how you had it as you leave", () => {
  const { camera, cam, player } = rig();
  cam.snap(player);
  const was = { ...cam.orbit };
  assert.ok(was.pitch > ROOM.pitch + 0.1 && was.dist > ROOM.dist + 2, "the usual view is higher and further out");
  for (let i = 0; i < 30; i++) cam.update(1 / 60, i / 60, player, input(), false, 0);
  const high = camera.position.y;
  cam.room(true);
  let last = cam.orbit, maxStep = 0;
  for (let i = 0; i < 120; i++) {
    cam.room(true);
    cam.update(1 / 60, 1 + i / 60, player, input(), false, 0);
    maxStep = Math.max(maxStep, Math.abs(cam.orbit.pitch - last.pitch), Math.abs(cam.orbit.dist - last.dist));
    last = cam.orbit;
  }
  assert.ok(Math.abs(cam.orbit.pitch - ROOM.pitch) < 0.01 && Math.abs(cam.orbit.dist - ROOM.dist) < 0.05, `in the room ${JSON.stringify(cam.orbit)}`);
  assert.ok(maxStep < 0.2, `a smooth change, not a cut (largest step ${maxStep.toFixed(3)})`);
  assert.ok(camera.position.y < high - 1.5 && camera.position.y > 1.6, `lower, a little over head height: ${camera.position.y.toFixed(2)} (was ${high.toFixed(2)})`);
  // in a 10 m room, its far wall's top (3 m) and a centrepiece at the back (2 m tall) are in view over your head
  const v = (x, y, z) => new THREE.Vector3(x, y, z).project(camera);
  const dirAhead = new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  const at = (d, y) => v(player.pos.x + dirAhead.x * d, y, player.pos.z + dirAhead.z * d);
  for (const [d, y, what] of [[10, 3, "the far wall's top"], [8.5, 2, "the centrepiece's top"], [8.5, 0.6, "the centrepiece's middle"]]) {
    const p = at(d, y);
    assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1, `${what} in view (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
  }
  assert.ok(at(8.5, 2).y > at(0, 1.7).y, "the centrepiece's top shows over your head");
  // you look round freely: the room doesn't pull your look back
  for (let i = 0; i < 30; i++) cam.update(1 / 60, 3 + i / 60, player, input(0, 12), false, 0);
  const mine = cam.orbit.pitch;
  assert.ok(mine > ROOM.pitch + 0.5);
  for (let i = 0; i < 120; i++) (cam.room(true), cam.update(1 / 60, 4 + i / 60, player, input(), false, 0));
  assert.ok(Math.abs(cam.orbit.pitch - mine) < 1e-9, "your own look stays");
  // out of the door: back to how you had it, eased
  cam.room(false);
  for (let i = 0; i < 180; i++) (cam.room(false), cam.update(1 / 60, 6 + i / 60, player, input(), false, 0));
  assert.ok(Math.abs(cam.orbit.pitch - was.pitch) < 0.01 && Math.abs(cam.orbit.dist - was.dist) < 0.05, `outside again ${JSON.stringify(cam.orbit)}`);
});

test("camera in a room: the world tells it every frame, on foot only, from where your head is (rooms-in.js holding())", () => {
  const world = readFileSync(new URL("../../public/js/meta/world.js", import.meta.url), "utf8");
  // (the world's own rooms, or a land's: Send Royale's buildings, royale/install.js meta.landWalkIn)
  assert.match(world, /const walkIn = rooms \?\? api\.landWalkIn;/, "a land's walk-in rooms when the world has none");
  const call = world.indexOf("cam.room(onFoot && walkIn?.holding(player.pos.x, player.pos.y + 1, player.pos.z), walkIn?.doorRay)");
  assert.ok(call > 0, "world.js tells the camera");
  assert.ok(call < world.indexOf("cam.update(dt, t, player, input, reduced, idle)"), "before the camera's update");
  assert.doesNotMatch(readFileSync(new URL("../../public/js/meta/ridecam.js", import.meta.url), "utf8"), /room/i, "ridecam.js untouched by rooms");
});

test("camera in a room: on foot it stays inside, short of the doorway (out through it, the building's lit arch was at arm's length)", () => {
  const { camera, cam, player } = rig();
  cam.snap(player);
  // the doorway 2 m behind you (the way the camera looks from): the camera stops 0.45 m short of it
  for (let i = 0; i < 240; i++) (cam.room(true, () => 2), cam.update(1 / 60, i / 60, player, input(), false, 0));
  const back = Math.hypot(camera.position.x - player.pos.x, camera.position.z - player.pos.z);
  assert.ok(back < 2 - 0.45 + 0.01 && back > 1.3, `${back.toFixed(2)} m back, inside the doorway`);
  // right at the doorway it comes in close, not through
  for (let i = 0; i < 120; i++) (cam.room(true, () => 0), cam.update(1 / 60, 4 + i / 60, player, input(), false, 0));
  const close = camera.position.distanceTo(new THREE.Vector3(player.pos.x, player.pos.y + 1.35, player.pos.z));
  assert.ok(Math.abs(close - ROOM.near) < 0.05, `${close.toFixed(2)} m from your head`);
  // out of the room: the doorway no longer holds it
  for (let i = 0; i < 300; i++) (cam.room(false, () => 0), cam.update(1 / 60, 6 + i / 60, player, input(), false, 0));
  assert.ok(Math.hypot(camera.position.x - player.pos.x, camera.position.z - player.pos.z) > 6, "back out to the usual view");
});

test("camera in a room: walking in through a door it follows you in, never jumping to your back (rooms-in.js doorRay's `far`)", () => {
  // (sendy.gg, 2026-12-09: at the threshold it dropped 2.3 m in a frame, to a metre behind you, under 2 m for 0.8 s)
  const rooms = createRooms({ root: new THREE.Group(), colliders: {}, interact: { add: () => () => {} }, player: { pos: new THREE.Vector3() }, open: () => {} });
  const R = { pl: { p: { x: 0, z: 0, ry: 0 } }, bz1: 0, fz1: -2.3 }, ray = (o, d, far) => rooms.doorRay(o, d, far, R); // (a door on z = 0, out to +z)
  for (const v of [4, 6, 9]) {
    const { camera, cam, player } = rig();
    player.pos.set(0, 0, 5), (player.yaw = Math.PI);
    cam.snap(player);
    for (let i = 0; i < 60; i++) cam.update(1 / 60, i / 60, player, input(), false, 0);
    let prev = null, drop = 0, min = Infinity, under = 0, t0 = null, flips = 0, inside = camera.position.z < 0;
    for (let i = 0; i < 400; i++) {
      const dt = 1 / 60, back = i >= 200;
      player.pos.z += (back ? v : -v) * dt, (player.yaw = back ? 0 : Math.PI), (player.state.speed = v);
      cam.room(player.pos.z < -0.05, ray);
      cam.update(dt, 1 + i * dt, player, input(), false, 0);
      const d = camera.position.distanceTo(new THREE.Vector3(player.pos.x, player.pos.y + 1.35, player.pos.z));
      if (player.pos.z < -0.05 && t0 == null) t0 = i;
      if (t0 != null && i - t0 <= 90) (min = Math.min(min, d)), (under += d < 2 ? dt : 0), (drop = Math.max(drop, prev - d));
      if (!back && player.pos.z < -2.3 - v / 10) assert.ok(camera.position.z < 0, `${v} m/s: through the vestibule, the camera's inside too`);
      if (camera.position.z < 0 !== inside) (flips += 1), (inside = !inside);
      prev = d;
    }
    assert.ok(drop < 0.7, `${v} m/s: no jump (largest one-frame drop ${drop.toFixed(2)} m)`);
    assert.ok(min > 1.6, `${v} m/s: never at your back (nearest ${min.toFixed(2)} m)`);
    assert.ok(under < 0.35, `${v} m/s: under 2 m for ${under.toFixed(2)} s`);
    assert.equal(flips, 2, `${v} m/s: the camera crosses the doorway once in, once out`);
  }
  // deep in the room, a quick look round never swings the camera out through the doorway (its building would flash)
  const { camera, cam, player } = rig();
  player.pos.set(0, 0, -3), (player.yaw = Math.PI);
  cam.snap(player);
  let out = 0;
  for (let i = 0; i < 360; i++) (cam.room(true, ray), cam.update(1 / 60, i / 60, player, input(i < 120 ? 0 : 20), false, 0), (out += i >= 120 && camera.position.z > 0 ? 1 : 0)); // (after it has settled in)
  assert.equal(out, 0, `${out} frames out past the doorway`);
});
