// Other skaters as you see them (skate/anim.js, skate/others.js): a BMX rider is seen on a BMX and a scooter rider on a
// scooter, under their feet, tilted with the ramp, their tricks turning the right parts; and the codes that say so are
// the server's (world.mjs ANIMS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { ANIMS } from "../world.mjs";
import { SKATE_ANIM, skateCode, skateOf } from "../../public/js/meta/skate/anim.js";
import { PARKS, buildPark } from "../../public/js/meta/skate/park.js";
import { RIDE_SEAT, SPIN_OF, rideModel } from "../../public/js/meta/skate/rides.js";
import { createSkaters, turning } from "../../public/js/meta/skate/others.js";

globalThis.addEventListener ??= () => {}; // (sfx.js listens for the page's first touch)
const { motionOf } = await import("../../public/js/meta/hear.js");

test("every ride and pose has a code of its own, and it's the server's", () => {
  const all = Object.entries(SKATE_ANIM).flatMap(([ride, A]) => Object.entries(A).map(([pose, code]) => [ride, pose, code]));
  assert.equal(new Set(all.map((x) => x[2])).size, all.length);
  assert.equal(Math.max(...all.map((x) => x[2])), ANIMS.length - 1);
  assert.ok(ANIMS.length <= 256, "the skate server takes codes under 256");
  const NAME = { ride: "", air: "Air", grind: "Grind", manual: "Manual", bail: "Bail", flip: "Flip", grab: "Grab", bars: "Bars", back: "Back", front: "Front", nitro: "Nitro", nohands: "NoHands", cancan: "CanCan" };
  for (const [ride, pose, code] of all) {
    assert.equal(ANIMS[code], `${ride === "board" ? "skate" : ride}${NAME[pose]}`);
    assert.equal(skateOf(code).ride, ride);
    assert.equal(skateOf(code).pose, pose);
  }
  assert.equal(skateOf(106), null);
  assert.equal(skateOf(ANIMS.length), null);
  assert.deepEqual([motionOf(SKATE_ANIM.bmx.nitro), motionOf(SKATE_ANIM.bmx.ride)], [{ nitro: true }, { nitro: false }]);
});

test("your code says your ride and what you're doing on it", () => {
  for (const ride of ["board", "bmx", "scooter"]) {
    const A = SKATE_ANIM[ride], is = (S, o) => skateCode(ride, S, o);
    assert.equal(is({ phase: "ride" }), A.ride);
    assert.equal(is({ phase: "ride" }, { nitro: true }), A.nitro);
    assert.equal(is({ phase: "ride", manual: { id: "manual" } }), A.manual);
    assert.equal(is({ phase: "grind" }), A.grind);
    assert.equal(is({ phase: "bail" }, { nitro: true }), A.bail);
    assert.equal(is({ phase: "air", air: {} }), A.air);
    assert.equal(is({ phase: "air", air: { flip: { id: "kickflip" } } }), A.flip);
    assert.equal(is({ phase: "air", air: { flip: { id: "heelflip" } } }, { spin: "bars" }), A.bars);
    assert.equal(is({ phase: "air", air: { pitchRate: 6 } }), A.back);
    assert.equal(is({ phase: "air", air: { pitchRate: -6 } }), A.front);
    assert.equal(is({ phase: "air", air: { grab: { id: "indy" } } }, { hold: "nohands" }), ride === "board" ? A.grab : A.nohands);
  }
  assert.equal(SPIN_OF("Barspin"), "bars");
});

const dt = 1 / 60;
function someone(x, y, z, ry = 0) {
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.rotation.y = ry;
  const avatar = { root: new THREE.Group(), motion: {} };
  root.add(avatar.root);
  return { id: "sk:2", root, avatar, vx: 0, vy: 0, vz: 0, turn: 0, lod: 0, skate: null };
}
const worldOf = (o) => (o.updateWorldMatrix(true, true), o.getWorldPosition(new THREE.Vector3()));

for (const ride of ["bmx", "scooter"])
  test(`a ${ride} rider is seen on a ${ride}: its wheels on the ground, them stood up on it, gone when they step off`, () => {
    const park = buildPark(PARKS.land), draw = createSkaters({ park });
    const s = park.spots.find((p) => p.id === "plaza"), y = RIDE_SEAT[ride].y;
    const e = someone(s.x, s.y + y, s.z, 0.7);
    e.vx = Math.sin(0.7) * 6; e.vz = Math.cos(0.7) * 6;
    const show = (pose, n = 1) => { for (let i = 0; i < n; i++) draw(e, skateOf(SKATE_ANIM[ride][pose]), { speed: 6, dt, t: i * dt, reduced: false }); };
    show("ride", 3);
    const ud = e.skate.ud;
    assert.equal(e.skate.model.name, `ride-${ride}`);
    assert.equal(e.root.children.filter((c) => c.name === `skater-${ride}`).length, 1);
    assert.ok(Math.abs(worldOf(e.skate.model).y - s.y) < 0.02, "the wheels on the ground");
    assert.ok(worldOf(ud.wheels[0]).clone().sub(worldOf(ud.wheels[1])).normalize().dot(new THREE.Vector3(Math.sin(0.7), 0, Math.cos(0.7))) > 0.99, "its front wheel the way they face");
    const mo = e.avatar.motion;
    assert.deepEqual([mo.jet, mo.jetStand, mo.board, mo.ski], [1, 1, false, 0]);
    assert.equal(mo.jetSeat, RIDE_SEAT[ride]);
    assert.ok(ud.wheels[0].rotation.x > 0, "the wheels roll");
    // a tailwhip turns the frame, a barspin the bars; both finish the turn they're in
    show("flip", 10);
    assert.ok(ud.whip.rotation.y > 1 && ud.bars.rotation.y === 0);
    show("ride", 30);
    assert.equal(ud.whip.rotation.y, 0);
    show("bars", 10);
    assert.ok(ud.bars.rotation.y > 1 && ud.whip.rotation.y === 0);
    show("ride", 30);
    // a backflip's nose goes up, a frontflip's down
    show("back", 8);
    assert.ok(mo.jet === 2 && mo.jetPitch > 0.5);
    show("ride", 90);
    show("front", 8);
    assert.ok(mo.jetPitch < -0.5);
    show("ride", 90);
    show("nohands", 20);
    assert.ok(mo.jetPose === "nohands" && mo.jetPoseK > 0.9);
    show("nitro", 1);
    assert.ok(ud.rocket.fires.some((f) => f.group.visible), "the rocket's lit");
    show("ride", 1);
    assert.ok(ud.rocket.fires.every((f) => !f.group.visible));
    show("bail", 5);
    assert.deepEqual([mo.jet, mo.ski], [0, 3]);
    draw(e, null, {});
    assert.equal(e.skate, null);
    assert.ok(!e.root.children.some((c) => c.name.startsWith("skater-")) && mo.jet === 0 && !mo.jetSeat);
  });

test("on a ramp the ride lies along it, wheels on the surface, and the rider turns with it", () => {
  const park = buildPark(PARKS.land), draw = createSkaters({ park });
  const q = park.pieces.find((p) => p.kind === "bank"), at = [(q.box[0] + q.box[2]) / 2, (q.box[1] + q.box[3]) / 2], su = park.surface(at[0], at[1], {});
  assert.ok(su.ny < 0.99 && su.ny > 0.5, "a slope");
  const uphill = Math.atan2(-su.nx, -su.nz), e = someone(at[0], su.h + RIDE_SEAT.bmx.y, at[1], uphill);
  for (let i = 0; i < 60; i++) draw(e, skateOf(SKATE_ANIM.bmx.ride), { speed: 0, dt, t: 0, reduced: false });
  const [wf, wr] = e.skate.ud.wheels.map(worldOf);
  for (const w of [wf, wr]) {
    const g = park.surface(w.x, w.z, {}), above = (w.y - g.h) * g.ny;
    assert.ok(Math.abs(above - 0.254 * 1.3) < 0.03, `a wheel ${above.toFixed(3)} m off the slope`);
  }
  assert.ok(Math.abs(e.avatar.motion.jetPitch - Math.acos(su.ny)) < 0.02, "nose up by the slope");
  assert.ok(Math.abs(e.avatar.motion.jetRoll) < 0.02);
});

test("a turn goes on while it's done and ends whole", () => {
  let a = 0;
  for (let i = 0; i < 20; i++) a = turning(a, true, 10, dt);
  assert.ok(a > 3);
  for (let i = 0; i < 60; i++) a = turning(a, false, 10, dt);
  assert.equal(a, 0);
});

test("both parks draw the others' rides, and a page without a park leaves them stood as before", () => {
  const src = (f) => readFileSync(new URL(`../../public/js/meta/${f}`, import.meta.url), "utf8");
  for (const f of ["skate/install.js", "skate/island.js"]) {
    assert.match(src(f), /meta\.entities\.skaters = createSkaters\(\{ park, kickup: rider\.kickup, .*lookOf/);
    assert.match(src(f), /meta\.entities\.skaters = null/);
  }
  assert.match(src("entities.js"), /ext\.skaters\?\.\(e, skC,/);
  assert.match(src("skate/rider.js"), /s\.ride = skateCode\(rideId, S,/);
});

test("a tailwhip takes the rocket round with the frame, and the bars stay in the hands", () => {
  const at = (o) => (o.updateWorldMatrix(true, true), new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()));
  for (const ride of ["bmx", "scooter"]) {
    const m = rideModel(ride), ud = m.userData;
    const rocket = at(ud.rocket), bars = at(ud.bars);
    assert.ok(rocket.z < -0.3, "the rocket sits behind");
    ud.whip.rotation.y = Math.PI;
    assert.ok(at(ud.rocket).z > bars.z, `${ride}: half round, the rocket is in front`);
    assert.ok(at(ud.bars).distanceTo(bars) < 1e-6);
  }
});
