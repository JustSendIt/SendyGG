// The follow camera's orbit (public/js/meta/camera.js): pitch runs almost pole to
// pole, yaw is free, and first person looks from the eyes along that same view.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { PITCH_MAX, PITCH_MIN, carry, clampPitch, createCamera } from "../../public/js/meta/camera.js";

function rig() {
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.25, 2400);
  const cam = createCamera(camera, { ray: () => 1e6 });
  const player = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, grounded: true, state: { speed: 0, flying: false } };
  return { camera, cam, player };
}

const still = { orbit: { dx: 0, dy: 0 }, zoom: 0 };

test("camera: pitch can travel from underneath you to overhead, and stops short of the poles", () => {
  assert.ok(PITCH_MIN < -1.2 && PITCH_MIN > -Math.PI / 2);
  assert.ok(PITCH_MAX > 1.2 && PITCH_MAX < Math.PI / 2);
  assert.equal(clampPitch(-9), PITCH_MIN);
  assert.equal(clampPitch(9), PITCH_MAX);
  assert.equal(clampPitch("nope"), 0.34);
  const { cam, player } = rig();
  cam.snap(player);
  for (let i = 0; i < 400; i++) cam.update(0.016, i, player, { orbit: { dx: 0, dy: -80 }, zoom: 0 }, true, 0);
  assert.ok(cam.state.pitch < -1.2, `pitch should pass the old floor, got ${cam.state.pitch}`);
  assert.equal(cam.state.pitch, PITCH_MIN);
  for (let i = 0; i < 800; i++) cam.update(0.016, i, player, { orbit: { dx: 0, dy: 80 }, zoom: 0 }, true, 0);
  assert.equal(cam.state.pitch, PITCH_MAX);
});

test("camera: yaw orbits all the way around", () => {
  const { cam, player } = rig();
  cam.snap(player);
  const start = cam.yaw;
  for (let i = 0; i < 40; i++) cam.update(0.016, i, player, { orbit: { dx: 20, dy: 0 }, zoom: 0 }, true, 0);
  const turned = cam.yaw - start;
  assert.ok(Math.abs(turned) > Math.PI, `expected more than half a turn, turned ${turned}`);
  assert.ok(Math.abs(turned - -40 * 20 * 0.0062) < 1e-6, "yaw is not clamped");
});

test("camera: first person looks from the eyes along the third-person view", () => {
  const { camera, cam, player } = rig();
  cam.snap(player);
  cam.update(0.016, 0, player, still, true, 0);
  const third = camera.position.clone();
  assert.ok(third.distanceTo(player.pos) > 3, "third person stands back from you");
  cam.setView("first");
  cam.update(0.016, 1, player, still, true, 0);
  assert.equal(cam.view, "first");
  assert.ok(Math.abs(camera.position.y - 1.55) < 1e-6, `eye height, got ${camera.position.y}`);
  assert.ok(Math.hypot(camera.position.x, camera.position.z) < 1e-6, "the lens is on you, not behind you");
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  assert.ok(dir.z > 0.9, `first person should look along +Z (the way you face), got ${dir.z}`);
  cam.setView("third");
  cam.update(0.016, 2, player, still, true, 0);
  assert.equal(cam.view, "third");
  assert.ok(camera.position.distanceTo(player.pos) > 3, "third person comes back");
});

test("camera: V cycles free → third person (over the shoulder) → first person; the last two aim at the crosshair", async () => {
  const { nextView, VIEWS, VIEW_LABEL, aimView } = await import("../../public/js/meta/camera.js");
  assert.deepEqual(VIEWS, ["third", "shoulder", "first"]);
  assert.equal(nextView(undefined), "shoulder", "unset is the free camera");
  assert.equal(nextView("third"), "shoulder");
  assert.equal(nextView("shoulder"), "first");
  assert.equal(nextView("first"), "third");
  assert.deepEqual(VIEWS.map((v) => VIEW_LABEL[v]), ["Free camera", "Third person", "First person"]);
  assert.deepEqual(VIEWS.map(aimView), [false, true, true]);
  const { camera, cam, player } = rig();
  player.state.yaw = 0;
  player.hooks = {};
  cam.snap(player);
  assert.equal(cam.setView("third"), false);
  assert.equal(cam.mode, "free");
  assert.equal(cam.setView("shoulder"), true, "over the shoulder aims");
  assert.equal(cam.view, "third", "(still a third-person view: the hero shows)");
  assert.equal(cam.mode, "shoulder");
  cam.state.yaw = Math.PI; // looking along +z
  cam.state.pitch = 0;
  cam.update(0.016, 0, player, still, true, 0);
  // the lens sits behind and to the right of the head, and the hero turns to face where it looks
  assert.ok(camera.position.z < -2.5, `behind you, got z ${camera.position.z}`);
  assert.ok(camera.position.x < -0.4, `to your right (-x facing +z), got x ${camera.position.x}`);
  assert.ok(Math.abs(Math.atan2(Math.sin(player.state.yaw), Math.cos(player.state.yaw))) < 1e-9, "the hero faces the camera's way");
  // the aim ray goes through the middle of the screen, the way the camera looks
  const a = cam.aim();
  assert.ok(a.dir.z > 0.99, `the crosshair looks along +z, got ${a.dir.z}`);
  assert.ok(a.origin.distanceTo(camera.position) < 1e-9);
  const p = cam.aimPoint(20);
  assert.ok(Math.abs(p.distanceTo(camera.position) - 20) < 1e-6, "nothing in the way: out at range");
  // photo mode keeps the free orbit
  cam.setPhoto(true);
  assert.equal(cam.setView("shoulder"), false);
  assert.equal(cam.mode, "free");
});

// where your middle is on the screen (-1..1 each way), and whether it's in front of the lens
function onScreen(camera, player) {
  camera.updateMatrixWorld();
  const b = new THREE.Vector3(player.pos.x, player.pos.y + 0.9, player.pos.z);
  const front = b.clone().applyMatrix4(camera.matrixWorldInverse).z < 0;
  const n = b.project(camera);
  return { x: n.x, y: n.y, front };
}
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

test("camera: carry() takes none of a jump's or a run's move along, all of a launch's or a fall from space's", () => {
  assert.equal(carry(0), 0);
  assert.equal(carry(9.2), 0); // a jump
  assert.equal(carry(12), 0); // a cruise in flight
  assert.equal(carry(24), 1);
  assert.equal(carry(72), 1); // re-entry
  assert.equal(carry(115), 1); // a launch pad's blast
  assert.ok(carry(18) > 0.3 && carry(18) < 0.7);
  assert.equal(carry(NaN), 0);
});

test("camera: launched to space and falling back, you stay in the middle of the view in Free and Third person, and the lens stays at your eyes in First", () => {
  for (const view of ["third", "shoulder", "first"]) {
    for (const aspect of [1.6, 0.46]) {
      const { camera, cam, player } = rig();
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      cam.setView(view);
      player.pos.set(-12, 0.35, -0.5);
      cam.snap(player);
      const dt = 1 / 60;
      let t = 0, worst = 0, step = 0, last = null;
      const look = (phase) => {
        if (view === "first") {
          const e = camera.position.distanceTo(new THREE.Vector3(player.pos.x, player.pos.y + 1.55, player.pos.z));
          assert.ok(e < 0.05, `${view} ${phase}: the lens is ${e} m from the eyes`);
          return;
        }
        const s = onScreen(camera, player);
        assert.ok(s.front, `${view} ${phase}: behind the lens`);
        const off = Math.max(Math.abs(s.x), Math.abs(s.y));
        if (t > 0.4) worst = Math.max(worst, off);
        if (last) step = Math.max(step, Math.hypot(s.x - last.x, s.y - last.y));
        last = s;
      };
      // the pad's blast: 18 m/s at once, 115 within a second, easing off near 720 m (pads.js)
      player.grounded = false;
      player.state.flying = true;
      for (let L = 0; player.pos.y < 714; L += dt, t += dt) {
        const v = Math.max(18, Math.min(115 * smooth(0, 1.1, L + 0.25), 115 * smooth(0, 170, 720 - player.pos.y)));
        player.pos.y += v * dt;
        player.state.speed = 0;
        cam.update(dt, t, player, still, false, 0);
        look("launch");
      }
      // up there: a hover, then flight off; the fall from space at up to 72 m/s, slowing to the float near the ground
      for (let i = 0; i < 60; i++, t += dt) cam.update(dt, t, player, still, false, 0), look("hover");
      player.state.flying = false;
      let vy = 0;
      while (player.pos.y > 0.35) {
        vy = Math.max(-72 * smooth(0, 300, player.pos.y) - 5.5, vy - 26 * dt);
        player.pos.y = Math.max(0.35, player.pos.y + vy * dt);
        cam.update(dt, (t += dt), player, still, false, 0);
        look("fall");
      }
      // landed: the view settles on you, never dipping under the ground
      player.grounded = true;
      let low = Infinity;
      for (let i = 0; i < 120; i++, t += dt) cam.update(dt, t, player, still, false, 0), look("landing"), (low = Math.min(low, cam.state.focus.y));
      if (view === "first") continue;
      const tol = view === "third" ? 0.12 : 0.45; // (third person sits you a little left of the crosshair)
      assert.ok(worst < tol, `${view} at ${aspect}: you drifted ${worst.toFixed(2)} off the middle`);
      assert.ok(step < 0.08, `${view} at ${aspect}: the view jumped ${step.toFixed(2)} in a frame`);
      assert.ok(low > player.pos.y + 0.8, `${view} at ${aspect}: the focus dipped to ${low.toFixed(2)} on landing`);
    }
  }
});

test("camera: a jump keeps its soft follow (the focus isn't carried at a jump's speed)", () => {
  const { cam, player } = rig();
  cam.snap(player);
  const dt = 1 / 60;
  let vy = 9.2, top = 0, focusTop = 0;
  player.grounded = false;
  for (let i = 0; i < 90; i++) {
    vy -= 26 * dt;
    player.pos.y = Math.max(0, player.pos.y + vy * dt);
    top = Math.max(top, player.pos.y);
    cam.update(dt, i * dt, player, still, false, 0);
    focusTop = Math.max(focusTop, cam.state.focus.y - 1.35);
  }
  assert.ok(focusTop < top * 0.8, `the view rose ${focusTop.toFixed(2)} m with a ${top.toFixed(2)} m jump: it should lag it`);
});

test("camera: a ride keeps the follow it had (nothing is carried on skis, a bike, a jet ski)", () => {
  const go = (mount) => {
    const { cam, player } = rig();
    cam.snap(player);
    player.state.mount = mount;
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) {
      player.pos.x += 30 * dt; // 30 m/s across
      player.pos.y = Math.sin(i * 0.5) * 0.4; // over bumps
      cam.update(dt, i * dt, player, still, false, 0);
    }
    return cam.state;
  };
  assert.equal(go("ski").along, 0);
  assert.ok(go("ski").focus.x < go(null).focus.x - 1, "on foot at 30 m/s the focus is carried; on skis it springs after you as before");
});

test("camera: a long fall (off the moon's edge, a BASE exit) is followed from its first frame, not after a second's lag", () => {
  for (const how of ["floating", "airborne"]) {
    const { camera, cam, player } = rig();
    player.pos.set(0, 760, 0);
    cam.snap(player);
    player.grounded = false;
    if (how === "floating") player.state.floating = true;
    else cam.airborne(true);
    const dt = 1 / 60;
    let vy = 0, worst = 0;
    for (let i = 0; i < 90; i++) {
      vy = Math.max(-72, vy - 40 * dt);
      player.pos.y += vy * dt;
      cam.update(dt, i * dt, player, still, false, 0);
      worst = Math.max(worst, Math.abs(onScreen(camera, player).y));
    }
    assert.ok(worst < 0.15, `${how}: you dropped ${worst.toFixed(2)} off the middle in the first second and a half`);
  }
});

test("camera: sat in a Sky Gondola's cabin, first person looks from your eyes on its bench; the other views orbit the cabin from outside, on it with no lag", () => {
  const { camera, cam, player } = rig();
  cam.snap(player);
  // a cabin going +z at 20 m/s, frames of uneven length (a busy machine): wherever it is, the view is the same distance
  // and angle from its middle (no spring trailing it, nothing to rubber-band)
  let z = 0;
  const seatAt = () => ({ x: 0, y: 40.95, z: z - 0.55, face: 0, roll: 0, nod: 0, mid: { x: 0, y: 39.8, z } });
  const off = new THREE.Vector3();
  const offsets = [];
  for (const [i, dt] of [0.016, 0.033, 0.008, 0.05, 0.016, 0.041, 0.016].entries()) {
    z += 20 * dt;
    cam.seat(seatAt());
    cam.update(dt, i, player, still, true, 0);
    offsets.push(off.copy(camera.position).sub(new THREE.Vector3(0, 39.8, z)).toArray());
  }
  for (const o of offsets.slice(1)) for (const k of [0, 1, 2]) assert.ok(Math.abs(o[k] - offsets[0][k]) < 1e-9, `the view kept its place round the cabin: ${o} vs ${offsets[0]}`);
  assert.ok(Math.abs(Math.hypot(...offsets[0]) - cam.state.dist) < 1e-6, "out at the orbit's distance, outside the cabin");
  assert.ok(offsets[0][2] < 0 && offsets[0][1] > 0, "behind it and a little above, looking the way it goes");
  assert.ok(offsets[0][0] < -2 && offsets[0][1] - 2.2 > 0.5, "off to its left and over its grip: clear of the cable it hangs from (the other runs on its right)");
  assert.equal(cam.mode, "free");
  assert.equal(cam.view, "third", "your Sendling shows, sat in the cabin");
  // drag round it, zoom out
  const yaw0 = cam.yaw, d0 = cam.state.dist;
  cam.update(0.016, 9, player, { orbit: { dx: 120, dy: 0 }, zoom: 3 }, true, 0);
  assert.ok(Math.abs(cam.yaw - yaw0) > 0.5, "dragging orbits the cabin");
  assert.ok(cam.state.dist > d0, "the wheel zooms out");
  // first person: your eyes on the bench, the cabin's view (and V back out again mid-ride)
  cam.setView("first");
  cam.seat(seatAt());
  cam.update(0.016, 10, player, still, true, 0);
  assert.equal(cam.mode, "seat");
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 40.95, z - 0.55)) < 1e-9, "from your eyes");
  cam.setView("third");
  cam.seat(seatAt());
  cam.update(0.016, 11, player, still, true, 0);
  assert.equal(cam.mode, "free");
  assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 39.8, z)) > 3, "outside the cabin again");
  assert.ok(camera.position.x < -2, "back to the three-quarter view, off the cable");
  // a warp mid-ride (changing at the Sky Port) keeps the view you had
  const yaw1 = cam.yaw;
  cam.snap({ ...player, yaw: 2 });
  assert.equal(cam.yaw, yaw1);
  cam.seat(null);
  assert.equal(cam.state.seat, null);
});
