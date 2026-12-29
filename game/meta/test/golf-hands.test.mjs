// Send Golf by hand in VR (public/js/golf/hands.js): the club fits whoever holds it, the ball goes as the head met it, a
// swing without the trigger is practice, and nothing but an arm hits it.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createMotion } from "../../public/js/vr/motion.js";
import { createClubhead, fullOf, standOf, strike } from "../../public/js/golf/hands.js";
import { CLUBS, launchOf } from "../../public/js/golf/physics.js";

const RAD = Math.PI / 180, UP = new THREE.Vector3(0, 1, 0), BALL = new THREE.Vector3(12, 3.045, -40);
/**
 * Somebody at the ball: `aim` their line, `tall` how high their hand is over the grass, `lean` the shaft's angle from
 * level, `left` a left-hander; the swing turns about their hand, in the plane of the shaft and the line. at(s) says how far
 * round it is (rad, + back), and turn (rad) twists the club in the hand.
 */
function golfer({ club = "7i", aim = 0.7, tall = 0.8, lean = 58 * RAD, left = false, hz = 72, trigger = () => 1, room = null } = {}) {
  const s = left ? -1 : 1, ahead = new THREE.Vector3(-Math.cos(aim) * s, 0, Math.sin(aim) * s), line = new THREE.Vector3(Math.sin(aim), 0, Math.cos(aim)), long = tall / Math.sin(lean);
  const shaft = ahead.clone().multiplyScalar(Math.cos(lean)).addScaledVector(UP, -Math.sin(lean)), hand = BALL.clone().addScaledVector(shaft, -long), axis = shaft.clone().cross(line).normalize();
  // (the controller points down the shaft, its top as it comes: turned a little, as nobody holds one square)
  const base = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), shaft).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.5));
  const M = createMotion(left ? "left" : "right"), C = createClubhead(), rig = room ?? new THREE.Object3D(), said = [], dt = 1 / hz;
  rig.updateMatrixWorld(true);
  let t = 0;
  return {
    C, long, said,
    /** Runs `secs` of a swing: way(s) → { back (rad), push (m along the line), twist (rad about the shaft), off (m toward the toe) }. */
    run(secs, way, can = true) {
      for (const end = t + secs - 1e-9; t < end; t += dt) {
        const w = way(t - (end - secs)), q = new THREE.Quaternion().setFromAxisAngle(axis, -(w.back ?? 0)).multiply(new THREE.Quaternion().setFromAxisAngle(shaft, w.twist ?? 0)).multiply(base);
        const p = hand.clone().addScaledVector(line, w.push ?? 0).addScaledVector(ahead, w.off ?? 0).addScaledVector(UP, w.up ?? 0);
        w.move?.(rig), rig.updateMatrixWorld(true);
        const inv = rig.matrixWorld.clone().invert(), rq = new THREE.Quaternion().setFromRotationMatrix(rig.matrixWorld).invert();
        const h = M.step(dt, { on: true, p: p.applyMatrix4(w.world ? new THREE.Matrix4() : inv), q: w.world ? q : rq.multiply(q), trigger: trigger(t), grip: 0 }, rig), r = C.step(dt, h, { ball: BALL, aim, club, can, left });
        if (r) said.push({ t, ...r });
      }
      return said;
    },
  };
}
/** Address, back to `top`, and through at `pace` (the head's m/s). */
const swing = (g, pace, { top = 1.5, more = {}, can } = {}) => {
  g.run(0.6, () => ({}), can);
  g.run(0.7, (s) => ({ back: (top * (1 - Math.cos((Math.PI * s) / 0.7))) / 2, ...more }), can);
  const w = pace / g.long, down = top / w;
  g.run(down + 0.5 / w, (s) => ({ back: top - w * s, ...more }), can);
  return g.said;
};
const hits = (said) => said.filter((r) => r.hit).map((r) => r.hit);

test("golf by hand: the club fits you: its head on the grass by the ball, whoever holds it and however they hold it", () => {
  for (const [tall, lean] of [[0.62, 64], [0.8, 58], [0.95, 50], [0.7, 75]]) {
    const g = golfer({ tall, lean: lean * RAD });
    g.run(0.8, () => ({}));
    assert.ok(Math.abs(g.C.long - tall / Math.sin(lean * RAD)) < 0.01, `${tall} m, ${lean}°: ${g.C.long}`);
    assert.ok(g.C.head.distanceTo(BALL) < 0.02);
    assert.deepEqual(g.said.map((r) => Boolean(r.near)), [true], "and your hand hears of it once");
    // flat on the grass, its face down the line
    const face = new THREE.Vector3(1, 0, 0).applyQuaternion(g.C.lie), sole = new THREE.Vector3(0, -1, 0).applyQuaternion(g.C.lie);
    assert.ok(face.length() > 0.99 && sole.length() > 0.99);
  }
});

test("golf by hand: a straight swing flies straight, and harder goes further, for either hand and any headset's pace", () => {
  for (const left of [false, true]) for (const hz of [36, 72, 120]) {
    let was = 0;
    for (const pace of [4.5, 7, 10, 12.9]) {
      const g = golfer({ left, hz }), H = hits(swing(g, pace));
      assert.equal(H.length, 1, `${pace} m/s at ${hz} Hz${left ? ", left-handed" : ""}: ${JSON.stringify(g.said)}`);
      const [h] = H, want = (pace / fullOf("7i") - 0.3) / 0.7;
      assert.ok(Math.abs(h.power - want) < 0.09, `power ${h.power}, ${want} asked`);
      assert.ok(Math.abs(h.aim - 0.7) < 0.03 && Math.abs(h.shape) < 0.3, `off line: ${JSON.stringify(h)}`);
      assert.ok(h.power > was, "harder is further"), (was = h.power);
    }
  }
});

test("golf by hand: nothing but a swing hits it: the takeaway, a waggle, a club set down, a hand lost and found, the stick turning you", () => {
  const g = golfer();
  g.run(0.6, () => ({}));
  g.run(1, (s) => ({ back: 1.5 * s })); // drawn back
  assert.equal(hits(g.said).length, 0);
  const w = golfer();
  w.run(0.6, () => ({})), w.run(2, (s) => ({ back: 0.12 * Math.sin(s * 5) }));
  assert.equal(hits(w.said).length, 0, "a waggle");
  // put down from the far side, the trigger held
  const d = golfer();
  d.run(0.5, () => ({ push: 0.6 })), d.run(0.2, (s) => ({ push: 0.6 - 3 * s })), d.run(0.4, () => ({}));
  assert.equal(hits(d.said).length, 0);
  // set down behind it, a hand's width off, and pushed at it: a nudge, not a swing
  const n = golfer();
  n.run(0.5, () => ({ push: -0.12 })), n.run(0.15, (s) => ({ push: 3 * s - 0.12 }));
  assert.equal(hits(n.said).length, 0, "a nudge");
  const j = golfer();
  j.run(0.5, () => ({ push: -0.6 })), j.run(1 / 72, () => ({ push: 0.6 }));
  assert.equal(hits(j.said).length, 0, "the headset found your hand again");
  // turned by the stick, the club held behind the ball: the whole room goes round and the head with it, through the ball
  const M = createMotion("right"), C = createClubhead(), room = new THREE.Object3D(), eyes = BALL.clone().add(new THREE.Vector3(0, 0, -1)), spun = [];
  const at = new THREE.Vector3(-0.35, 0.8, 0.45), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -0.8, 0.55).normalize());
  let near = Infinity;
  for (let i = 0; i < 90; i++) {
    room.position.copy(eyes), (room.rotation.y = i * 0.02), room.updateMatrixWorld(true);
    const h = M.step(1 / 72, { on: true, p: at, q, trigger: 1, grip: 0 }, room), r = C.step(1 / 72, h, { ball: BALL, aim: Math.PI / 2, club: "P" });
    if (r && !r.near) spun.push(r);
    near = Math.min(near, C.head.distanceTo(BALL));
  }
  assert.ok(near < 0.1, `it did go through the ball (${near.toFixed(2)} m)`);
  assert.deepEqual(spun, []);
});

test("golf by hand: without the trigger, or when it isn't yours to hit, it's practice; a swing past the ball is a miss that costs nothing", () => {
  const p = golfer({ trigger: () => 0 }), said = swing(p, 9);
  assert.equal(hits(said).length, 0);
  assert.equal(said.filter((r) => r.tried).length, 1, JSON.stringify(said));
  assert.ok(Math.abs(said.find((r) => r.tried).tried.power - (9 / fullOf("7i") - 0.3) / 0.7) < 0.09, "and it says what it would have done");
  const o = golfer(), away = swing(o, 9, { can: false });
  assert.equal(hits(away).length, 0), assert.equal(away.filter((r) => r.tried).length, 1);
  const m = golfer(), over = (m.run(0.6, () => ({})), swing(m, 9, { more: { up: 0.4 } }));
  assert.equal(hits(over).length, 0), assert.equal(over.filter((r) => r.miss).length, 1, JSON.stringify(over));
  // (and one lifted at the top: right over the ball, not beside it)
  const a = golfer();
  a.run(0.6, () => ({})), a.run(0.5, (s) => ({ back: 3 * s })), a.run(0.4, (s) => ({ back: 1.5, up: 1.1 * s })), a.run(0.25, (s) => ({ back: 1.5 - 11 * s, up: 0.44 }));
  assert.equal(hits(a.said).length, 0), assert.equal(a.said.filter((r) => r.miss).length, 1, JSON.stringify(a.said));
});

test("golf by hand: putts: a few feet and a long one, from a stroke as long as they need; a tap is a tap", () => {
  for (const [pace, back] of [[0.6, 0.12], [1.35, 0.25], [3, 0.5]]) {
    const g = golfer({ club: "P", tall: 0.75, lean: 70 * RAD }), H = hits(swing(g, pace, { top: back }));
    assert.equal(H.length, 1, `${pace} m/s: ${JSON.stringify(g.said)}`);
    const roll = 32 * H[0].power ** 2, want = (1.35 * pace) ** 2 / (2 * 0.056 * 9.81);
    assert.ok(Math.abs(roll - want) < 0.35 * want + 0.1, `${pace} m/s rolls ${roll.toFixed(2)} m, ${want.toFixed(2)} asked`);
    assert.ok(Math.abs(H[0].aim - 0.7) < 0.02 && H[0].shape === 0);
  }
});

test("golf by hand: the face and the path make the shot, with a good deal forgiven; the toe and the heel give less", () => {
  const v = (a, k) => ({ x: Math.sin(a) * k, y: 0, z: Math.cos(a) * k }), full = fullOf("7i");
  const s = strike("7i", v(0, full), 0, 0);
  assert.ok(s.power === 1 && s.aim === 0 && s.shape === 0 && s.pure && s.how === "Pure!");
  assert.ok(strike("7i", v(3 * RAD, full), 0, 2 * RAD).pure, "a few degrees either way are nothing");
  // (+ is left) swung to the left with the face where it was: it starts a little left and slices back, a face shut hooks
  const out = strike("7i", v(20 * RAD, full), 0, 0), shut = strike("7i", v(0, full), 0, 20 * RAD), wild = strike("7i", v(60 * RAD, full), 0, 60 * RAD);
  assert.ok(out.shape < -0.5 && shut.shape > 0.5 && /right/.test(out.how) && /left/.test(shut.how), JSON.stringify([out, shut]));
  assert.ok(Math.abs(wild.aim) < 13 * RAD, "the wildest is still on the hole's side of the course");
  // a twist and its mirror: the same shot to the other side
  const a = strike("5i", v(0.4 + 15 * RAD, 9), 0.4, 6 * RAD), b = strike("5i", v(-15 * RAD, 9), 0, -6 * RAD);
  assert.ok(Math.abs(a.aim - 0.4 + b.aim) < 1e-9 && Math.abs(a.shape + b.shape) < 1e-9 && a.power === b.power);
  assert.ok(strike("7i", v(0, full), 0, 0, 0.16).power < 0.85 && strike("7i", v(0, full), 0, 0, 0.16).how === "Off the toe" && strike("7i", v(0, full), 0, 0, -0.16).how === "Off the heel");
  // (your toe is the far end of the club, on whichever side of the ball you stand)
  for (const left of [false, true]) for (const [off, how] of [[0.15, "Off the toe"], [-0.15, "Off the heel"]]) {
    const H = hits(swing(golfer({ left }), 9, { more: { off } }));
    assert.deepEqual(H.map((h) => h.how), [how], `${left ? "left" : "right"}-handed`);
  }
  // it starts mostly where the face looks, a little where the club was going, as physics.js flies it
  const starts = (r) => launchOf("7i", "tee", { ...r, acc: 0, spin: 0 }).yaw / RAD;
  const open = starts(strike("7i", v(0, full), 0, -20 * RAD)), across = starts(strike("7i", v(20 * RAD, full), 0, 0));
  assert.ok(open < -4 && open > -7 && across > 1 && across < 2.5, `${open.toFixed(1)}°, ${across.toFixed(1)}°`);
  // whatever's swung, physics.js can play it
  for (const c of CLUBS) for (const k of [0.1, 3, 40]) {
    const r = strike(c.id, v(1, k), -3, -1, 0.3);
    assert.ok(r.power > 0 && r.power <= 1 && Math.abs(r.shape) <= 1 && Number.isFinite(r.aim), `${c.id} ${k}`);
    if (c.id !== "P") assert.ok(launchOf(c.id, "tee", { ...r, acc: 0, spin: 0 }));
    assert.ok(standOf(c.id) > 0.5 && standOf(c.id) < 1.1);
  }
});
