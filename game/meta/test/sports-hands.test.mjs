// The sports played by hand in VR: what a ball does off a racket, a bat, a throw and a bowler's swing (rules/hand.js and
// each sport's own), a move put back into the tick it was made in (sports-rewind.mjs), and a match over the server's socket.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { TICK, ballStep } from "../../public/js/meta/sports/core.js";
import { nearRod, offFace } from "../../public/js/meta/sports/rules/hand.js";
import * as tennis from "../../public/js/meta/sports/rules/tennis.js";
import * as slugger from "../../public/js/meta/sports/rules/slugger.js";
import * as bowling from "../../public/js/meta/sports/rules/bowling.js";
import { createMotion } from "../../public/js/vr/motion.js";
import { createRewind, handOf } from "../sports-rewind.mjs";
import { createSports } from "../sports.mjs";
import { clockAt, store } from "./helpers.mjs";

const you = [[{ key: "1", name: "You" }], []], len = (v) => Math.hypot(...v);
/** Where a tennis ball comes down. */
const lands = (b, v) => {
  const p = { ...b, vx: v[0], vy: v[1], vz: v[2], spin: 0 };
  let net = null;
  for (let k = 0; k < 600; k++) {
    const z = p.z, y = p.y;
    if (ballStep(p, 1 / 120, tennis.BALL) === "bounce" || p.y <= tennis.BALL.r + 1e-6) break;
    if (z * p.z <= 0) net = y;
  }
  return { x: p.x, z: p.z, net };
};

test("by hand: a ball off a flat face: a swing sends it, a still racket only gives some back, one going away never hits", () => {
  const v = offFace([0, 0, -20], [0, 0, 10], [0, 0, 1], 0.45);
  assert.ok(Math.abs(v[2] - 23.5) < 1e-6, `met at 30 m/s, ${v[2]}`);
  assert.ok(Math.abs(offFace([0, 0, -20], [0, 0, 0], [0, 0, -1], 0.45)[2] - 9) < 1e-6, "blocked: 45 % of it back, whichever side of the strings");
  assert.equal(offFace([0, 0, 10], [0, 0, 4], [0, 0, 1], 0.45), null, "it's leaving already");
  const a = offFace([0, 0, -12], [6, 0, 10], [0, 0, 1], 0.45);
  assert.ok(a[0] > 2 && a[2] > 10, "a swing across it sends it across");
  assert.ok(nearRod([0, 1, -1], [0, 1, 1], [-0.5, 1.05, 0], [0.5, 1.05, 0]).d < 0.0501);
});

test("by hand, tennis: any fair swing is in, on the side it was swung to; a wild one is out, one hit down is in the net", () => {
  const hw = tennis.COURT.single, b = { x: 1.5, y: 1, z: -11.5 };
  for (const [x, y, z] of [[0, 3, 14], [2, 5, 22], [-3, 1, 26], [0, 8, 18], [-2.5, 2, 9], [0, 12, 10]]) {
    const at = lands(b, tennis.offRacket(b, [x, y, z], 0, hw));
    assert.ok(at.z > 0 && at.z < tennis.COURT.base && Math.abs(at.x) <= hw + 0.05 && at.net > tennis.COURT.net, `swung ${[x, y, z]}: ${JSON.stringify(at)}`);
  }
  const L = lands(b, tennis.offRacket(b, [-4, 4, 20], 0, hw)), R = lands(b, tennis.offRacket(b, [1, 4, 20], 0, hw));
  assert.ok(R.x - L.x > 2, "the swing's way is the ball's way");
  assert.ok(Math.abs(lands(b, tennis.offRacket(b, [16, 4, 18], 0, hw)).x) > hw + 1, "swung well wide: out");
  assert.ok(lands(b, tennis.offRacket(b, [0, -9, 20], 0, hw)).z < 0, "hit down: the net");
  // a serve: into the box across from you
  for (const x of [-0.9, 0.9]) {
    const p = { x, y: 2.4, z: -11.9 }, at = lands(p, tennis.offServe(p, [-Math.sign(x) * 2, -1, 17], 0, x));
    assert.ok(Math.sign(at.x) === -Math.sign(x) && at.z > 0 && at.z < tennis.COURT.service && at.net > tennis.COURT.net, JSON.stringify(at));
  }
});

test("by hand, baseball: the sweet spot sends it far, the handle doesn't; under it flies, over it rolls; no swing is a bunt; a hard straight throw is a strike", () => {
  const pitch = [0, -1, -24], hit = (r, along, over) => slugger.offBat(pitch, r, along, over);
  const sweet = hit([0, 1, 15], 0.58, 0.02), handle = hit([0, 1, 15], 0.2, 0.02);
  assert.ok(len(sweet.v) > 30 && len(sweet.v) <= slugger.BAT.hot && len(handle.v) < len(sweet.v) - 6 && sweet.q > handle.q);
  assert.ok(hit([0, 0, 14], 0.58, 0.1).v[1] > 8 && hit([0, 0, 14], 0.58, -0.12).v[1] < 0);
  assert.ok(hit([8, 0, 10], 0.58, 0).v[0] > 5, "swung early it's pulled");
  assert.ok(hit([0, 0, 1], 0.5, 0).bunt);
  const Z = slugger.FIELD.zone, hand = [-0.3, 1.6, -29.8], fair = slugger.offHand(hand, [0.02 * 8, 0.4, -8], 0);
  assert.ok(fair.kind === "fast" && Math.abs(fair.aim[0]) < Z.x && fair.aim[1] > Z.y0 && fair.aim[1] < Z.y1, JSON.stringify(fair));
  assert.equal(slugger.offHand(hand, [0, 0.2, -7], 14).kind, "curve");
  assert.equal(slugger.offHand(hand, [0, 0.2, -3.2], 0).kind, "change");
  assert.ok(Math.abs(slugger.offHand(hand, [3, 0.2, -6], 0).aim[0]) > Z.x, "thrown well off: a ball");
});

test("by hand, bowling: a straight swing stays on the lane, a harder one is faster, a turned wrist hooks", () => {
  const at = (v, w = 0, x = 0) => bowling.offSwing([x, 0.4, bowling.AT_LINE], v, w), slow = at([0, 0, 2]), fast = at([0, 0, 6]);
  assert.ok(slow.speed < fast.speed && slow.speed >= 6.2 && fast.speed <= 9.4 && slow.ang === 0);
  assert.ok(Math.abs(Math.tan(at([0.35, 0, 5]).ang) * (bowling.LANE.head - bowling.LANE.foul)) < bowling.LANE.half, "four degrees off is still on the boards");
  assert.ok(at([0, 0, 5], 8).spin > 0.5 && at([0, 0, 5], -8).spin < -0.5);
  // and a whole ball: aimed at the pocket it takes most of them
  let best = 0;
  for (let k = -6; k <= 6; k++) {
    const S = bowling.create({ sides: you, seed: 3 }), key = "1";
    for (let i = 0; i < 60; i++) bowling.step(S, { [key]: { hv: 1 } }, TICK);
    assert.ok(Math.abs(S.ath[0].z - bowling.AT_LINE) < 1e-9, "you stand at the line");
    bowling.step(S, { [key]: { hv: 1, m: { n: 1, s: "bowl", b: [k * 0.03, 0.4, bowling.AT_LINE], v: [0, 0, 5], w: 0 } } }, TICK);
    assert.equal(S.ph, "roll");
    for (let i = 0; i < 400 && S.ph === "roll"; i++) bowling.step(S, { [key]: { hv: 1 } }, TICK);
    best = Math.max(best, S.pins.filter((p) => p.st !== 0).length);
  }
  assert.ok(best >= 7, `${best} pins at best`);
});

/** A tennis match to where the NPC's ball has bounced on your side and can be hit: { S, at }. */
function toYou(R, seed) {
  const S = tennis.create({ sides: you, seed }), back = createRewind(S, { random: () => seed / 100 }), run = (n = 1, i = { hv: 1 }) => {
    for (let k = 0; k < n; k++) back.step(tennis, { 1: { x: 0, z: 0, k: 0, ...i } }, TICK);
  };
  for (let k = 0; k < 400 && !(S.ph === "serve" && S.srv === 0 && S.timer < 0); k++) run();
  run(1, { hv: 1, m: { n: 1, at: S.t, s: "serve", b: [S.ath[0].x, 2.4, S.ath[0].z + 0.4], v: tennis.offServe({ x: S.ath[0].x, y: 2.4, z: S.ath[0].z + 0.4 }, [0, 0, 16], 0, S.ath[0].x), w: 0 } });
  for (let k = 0; k < 200; k++) {
    if (S.ph === "rally" && S.rally.last === 1 && S.rally.bounces === 1 && S.ball.y > 0.6) return { S, back, run };
    if (S.ph === "point") return null;
    run();
  }
  return null;
}

test("by hand: a move made a moment ago is played from then: the match is the one it would have been", () => {
  let played = 0;
  for (let seed = 1; seed < 40 && played < 5; seed++) {
    const a = toYou(tennis, seed), b = toYou(tennis, seed);
    if (!a) continue;
    played++;
    assert.equal(JSON.stringify(a.S), JSON.stringify(b.S), "the same dice, the same match");
    // the same ball at the same moment: told at once to one server, a quarter second late to the other
    const m = { n: 2, at: a.S.t, s: "hit", b: [a.S.ball.x, a.S.ball.y, a.S.ball.z], v: [1, 5, 22], w: 0 }, LATE = 8;
    assert.ok(Math.abs(a.S.ath[0].x - a.S.ball.x) < 3, "you ran to it by yourself");
    a.run(1, { hv: 1, m: { ...m } });
    a.run(LATE);
    b.run(LATE);
    b.run(1, { hv: 1, m: { ...m } });
    assert.equal(a.S.rally?.hits, b.S.rally?.hits);
    assert.equal(JSON.stringify(a.S), JSON.stringify(b.S), `seed ${seed}`);
    assert.ok(a.S.rally.last === 0 && a.S.ball.z > a.S.ath[0].z);
  }
  assert.ok(played >= 3, `${played} rallies`);
});

test("by hand: a word the match said too soon is never told once a move undoes it, and nothing is told twice", () => {
  const say = { t: 0, ph: "x", over: false, hit: false }, rules = {
    step(S, inputs, dt) {
      const ev = [];
      S.t += dt;
      if (inputs.a?.m) (S.hit = true), ev.push({ e: "hit" });
      if (!S.hit && !S.out && S.t > 1) (S.out = true), ev.push({ e: "out" }), (S.over = true);
      return ev;
    },
  };
  const play = (late) => {
    const S = { ...say, rnd: Math.random }, back = createRewind(S), heard = [];
    back.lag(-0.4); // (a slow line: words wait their longest)
    for (let k = 0; k < 60 && !back.over(); k++) heard.push(...back.step(rules, { a: k === 29 + late ? { m: { n: 1, at: 29 * TICK } } : {} }, TICK).map((e) => e.e));
    return { heard, S, over: back.over() };
  };
  assert.deepEqual(play(0).heard, ["hit"]);
  const late = play(6);
  assert.deepEqual([late.heard, late.S.over, late.over], [["hit"], false, false], "out was called, and taken back before anybody heard it");
  const lost = play(26);
  assert.deepEqual([lost.heard, lost.over], [["out"], true], "too late by most of a second: it stands");
});

test("by hand: what a page says is cleaned", () => {
  assert.equal(handOf({ op: "in", k: 1 }), null);
  assert.equal(handOf({ hv: 3, at: 1 }), null);
  assert.deepEqual(handOf({ hv: 1 }), { hv: 1, at: null });
  assert.deepEqual(handOf({ hv: 2, at: 5, m: { n: 1, at: 9, s: "hit", b: [0, 1, 2], v: [0, 1e9, NaN] } }), { hv: 2, at: 5 }, "no such speed: no move");
  const m = handOf({ hv: 1, at: 5, m: { n: 4, at: 9, s: "hit", b: [0, 1e9, 2], v: [0, 1e9, 3], w: "x" } }).m;
  assert.deepEqual(m, { n: 4, at: 5, s: "hit", b: [0, 150, 2], v: [0, 60, 3], w: 0 });
});

test("by hand: your hand's speed is your own, whichever way your athlete runs or the stick turns you; a throw goes at its best", () => {
  const M = createMotion("right"), room = new THREE.Object3D(), from = { on: true, p: new THREE.Vector3(), q: new THREE.Quaternion(), trigger: 1, grip: 0, ui: false };
  room.rotation.y = Math.PI / 2;
  let h;
  for (let k = 0; k < 40; k++) {
    room.position.x += 7 / 72, room.updateMatrixWorld(true);
    from.p.z = -3 * (k / 72), from.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (5 * k) / 72);
    h = M.step(1 / 72, from, room);
  }
  assert.ok(Math.abs(h.v.x + 3) < 0.05 && Math.abs(h.v.z) < 0.05, `ahead in the room is -x here: ${h.v.toArray()}`);
  assert.ok(Math.abs(h.w.y - 5) < 0.1 && h.squeeze);
  // the end of a throw: the hand has slowed a little by the time the finger opens
  for (let k = 0; k < 4; k++) (from.p.z -= 1 / 72), (h = M.step(1 / 72, from, room));
  assert.ok(Math.abs(h.fling().x + 3) < 0.1 && h.v.length() < 2.6, "it went as fast as it had been going");
  M.step(1 / 72, { on: false }, room);
  assert.equal(h.v.length(), 0);
});

test("by hand, over the server: the snapshots tell its time and the last move played; a move rides out any input after it, and is played once", async () => {
  const clock = clockAt(), st = store(clock);
  try {
    let seed = 3;
    const sp = createSports({ db: st.db, clock, random: () => ((seed = (seed * 16807) % 2147483647) / 2147483647) });
    const ws = { sent: [], send(x) { this.sent.push(JSON.parse(x)); }, on() {}, ping() {} }, pl = await sp.connect(ws, {}, async () => null);
    const say = (m) => sp.onMsg(pl, m), snaps = () => ws.sent.filter((m) => m.op === "snap"), last = () => snaps().at(-1);
    clock.advance(300), say({ op: "solo", sport: "tennis", size: 1, level: "rookie" });
    const run = (n, i = {}) => {
      for (let k = 0; k < n; k++) clock.advance(34), say({ op: "in", x: 0, z: 0, k: 0, ...i }), sp.tick();
    };
    run(3);
    assert.ok(last() && !last().vr, "nobody plays by hand: no word of it");
    run(2, { hv: 1 });
    assert.ok(last().vr.t > 0 && Object.keys(last().vr.mv).length === 0);
    for (let k = 0; k < 900 && !(last().s.ph === "serve" && last().s.srv === 0 && last().s.b[2] < -11); k++) run(1, { hv: 1, at: last().vr.t - 0.1 });
    run(45, { hv: 1, at: last().vr.t });
    const s = last().s, b = [s.a[0], 2.4, s.a[1] + 0.4], at = last().vr.t - 0.1, before = ws.sent.length;
    clock.advance(34);
    say({ op: "in", x: 0, z: 0, k: 0, hv: 1, at, m: { n: 1, at, s: "serve", b, v: tennis.offServe({ x: b[0], y: b[1], z: b[2] }, [0, 0, 16], 0, b[0]), w: 0 } });
    clock.advance(34);
    say({ op: "in", x: 0, z: 0, k: 0, hv: 1, at }); // (another word before the server's next tick)
    sp.tick();
    assert.equal(last().s.ph, "rally");
    assert.equal(last().vr.mv[String(pl.id)], 1);
    assert.ok(last().s.b[2] > b[2] + 1, "the ball has flown since you struck it");
    run(20, { hv: 1, at: last().vr.t - 0.1 });
    assert.equal(ws.sent.slice(before).flatMap((m) => m.ev ?? []).filter((e) => e.e === "serve").length, 1);
  } finally {
    st.close();
  }
});
