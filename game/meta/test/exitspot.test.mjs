// Leaving a building (public/js/meta/exitspot.js): the stand is outside the door
// mat on every screen, and still on ground when the street ahead is water.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXIT_NEAR, exitCandidates, exitReach, pickExit } from "../../public/js/meta/exitspot.js";

const door = { x: 10, y: 0, z: 20, ry: 0 }; // facing +z

test("exit: a phone's camera asks for a longer step than a wide screen", () => {
  const phone = exitReach(8.6, 0.6);
  const desk = exitReach(8.6, 1.6);
  assert.ok(phone > desk, `${phone} should be further than ${desk}`);
  assert.ok(desk >= EXIT_NEAR && phone >= EXIT_NEAR);
  assert.ok(phone <= 14 && desk <= 14);
});

test("exit: every candidate is outside the door mat, straight ahead first", () => {
  const far = 9;
  const spots = exitCandidates(door, { near: EXIT_NEAR, far });
  assert.ok(spots.length > 1);
  assert.equal(spots[0].a, 0);
  assert.ok(Math.abs(spots[0].d - far) < 1e-9);
  for (const s of spots) {
    const fromMat = Math.hypot(s.x - door.x, s.z - door.z);
    assert.ok(fromMat + 1e-9 >= EXIT_NEAR, `spot at ${fromMat} m is still on the mat`);
  }
});

test("exit: water straight ahead takes a step to the side that still has ground", () => {
  // the island is only to +x of the mat; facing +z walks into the sea
  const ground = (x, z) => x > door.x + 1 && Math.hypot(x - door.x, z - door.z) < 12;
  const spot = pickExit(door, ground, { near: EXIT_NEAR, far: 9 });
  assert.ok(spot, "a side step is found");
  assert.ok(ground(spot.x, spot.z));
  assert.ok(Math.hypot(spot.x - door.x, spot.z - door.z) >= EXIT_NEAR);
});

test("exit: nowhere to stand returns null rather than the doorstep", () => {
  assert.equal(pickExit(door, () => false, { near: EXIT_NEAR, far: 8 }), null);
});
