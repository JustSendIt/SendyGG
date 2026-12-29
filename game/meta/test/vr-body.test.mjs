// Boards, skis and sleds ridden with your body in VR (public/js/vr/body.js): leaning, crouching, springing up, sweeping your arms.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { readFileSync } from "node:fs";
import { createBody } from "../../public/js/vr/body.js";
import { createRide, SKI } from "../../public/js/meta/ski/ride.js";
import { createBoard, seeded } from "../../public/js/meta/skate/physics.js";
import { PARKS, buildPark } from "../../public/js/meta/skate/park.js";
import { layoutOf, LAYOUTS } from "../../public/js/vr/map.js";
import { sayRows } from "../../public/js/vr/words.js";
import { clean, CHOICES } from "../../public/js/vr/prefs.js";

const HZ = 72, AHEAD = { x: 0, z: -1 };
/** Somebody in the room: hips on a spot, leaning, crouching, looking about. rides(o): what they're on, a step with each picture. */
function person({ tall = 1.62, ahead = AHEAD, rides = null } = {}) {
  const B = createBody(), me = { x: 0, z: 0, y: tall, side: 0, fore: 0, yaw: Math.atan2(-ahead.x, -ahead.z), pitch: 0, roll: 0, L: null, R: null }, hands = [{ on: false, p: new THREE.Vector3(), trigger: 0, grip: 0 }, { on: false, p: new THREE.Vector3(), trigger: 0, grip: 0 }];
  const q = new THREE.Quaternion(), neck = new THREE.Vector3(), rx = -ahead.z, rz = ahead.x;
  const said = { springs: 0, shoves: 0, most: {} };
  const step = () => {
    q.setFromEuler(new THREE.Euler(me.pitch, me.yaw, me.roll, "YXZ"));
    // (the neck goes where the body takes it, and the eyes turn about it)
    neck.set(me.x + rx * me.side + ahead.x * me.fore, me.y - 0.1, me.z + rz * me.side + ahead.z * me.fore);
    const p = new THREE.Vector3(0, 0.1, -0.1).applyQuaternion(q).add(neck);
    for (const [i, h] of [me.R, me.L].entries()) if ((hands[i].on = Boolean(h))) hands[i].p.set(neck.x + rx * h.side + ahead.x * h.fore, h.y, neck.z + rz * h.side + ahead.z * h.fore), (hands[i].grip = h.grip ?? 0);
    const o = B.update(1 / HZ, { p, q }, hands, ahead);
    rides?.(o);
    if (o.sprung()) said.springs++;
    if (o.shoved()) said.shoves++;
    for (const k of ["steer", "low", "push", "bob", "fore"]) said.most[k] = Math.max(said.most[k] ?? 0, Math.abs(o[k]));
    return o;
  };
  return {
    B, me, said, o: B.out,
    /** For s seconds, each of `to` gone over to (from where it is, eased), or worked out: (t: 0 … 1, seconds). */
    go(s, to = {}, fn = null) {
      const from = { ...me }, n = Math.max(1, Math.round(s * HZ));
      said.springs = said.shoves = 0, (said.most = {});
      for (let i = 1; i <= n; i++) {
        const t = i / n, k = t * t * (3 - 2 * t);
        for (const [name, v] of Object.entries(to)) me[name] = from[name] + (v - from[name]) * k;
        fn?.(t, i / HZ);
        step();
      }
      return B.out;
    },
  };
}

test("body: you lean and it carves that way, for as long as you lean, and upright is straight on", () => {
  for (const tall of [1.75, 1.15]) {
    const P = person({ tall });
    P.go(1);
    assert.ok(Math.abs(P.o.steer) < 0.02);
    // (nobody stands like a post)
    P.go(4, {}, (t, s) => ((P.me.side = 0.02 * Math.sin(s * 2.1)), (P.me.roll = 0.03 * Math.sin(s * 1.3))));
    assert.ok(P.said.most.steer < 0.12, `swaying: ${P.said.most.steer}`);
    P.go(0.3, { side: 0.14, roll: -0.2 });
    assert.ok(P.go(0.1).steer > 0.6, `right: ${P.o.steer}`);
    assert.ok(P.go(5).steer > 0.55, `held: ${P.o.steer}`);
    P.go(0.3, { side: 0, roll: 0 });
    assert.ok(Math.abs(P.go(0.15).steer) < 0.1, `straight: ${P.o.steer}`);
    P.go(0.35, { side: -0.2, roll: 0.3 });
    assert.ok(P.go(0.1).steer < -0.9);
    P.go(0.35, { side: 0, roll: 0 });
    // (your head alone, tipped right over: that carves too)
    assert.ok(P.go(0.4, { roll: -0.45 }).steer > 0.6);
  }
});
test("body: looking round, up and down and behind you is no lean", () => {
  const P = person();
  P.go(1);
  P.go(1.2, { yaw: 1.2 }), P.go(0.6, { pitch: -0.6 }), P.go(1, { yaw: -1.3 }), P.go(0.6, { pitch: 0.5 }), P.go(1, { yaw: 2.6 });
  for (const [yaw, pitch] of [[1.2, -0.7], [-1.3, 0.5], [2.6, -0.4], [0, -1]]) {
    P.go(0.7, { yaw, pitch });
    assert.ok(P.said.most.steer < 0.12, `yaw ${yaw}, pitch ${pitch}: ${P.said.most.steer}`);
  }
});
test("body: stood sideways on your board your toes and your heels carve, whichever way the room lies", () => {
  for (const a of [0, 1.1, 2.7, -1.9]) {
    const ahead = { x: -Math.sin(a), z: -Math.cos(a) }, P = person({ ahead });
    // (your chest is to the side, your face to where you go: the lean's the same way over the board)
    P.go(1);
    P.go(0.3, { side: 0.16 });
    assert.ok(P.go(0.1).steer > 0.6, `toes, ${a}: ${P.o.steer}`);
    P.go(0.5, { side: -0.16 });
    assert.ok(P.go(0.1).steer < -0.6, `heels, ${a}: ${P.o.steer}`);
  }
});
test("body: a step to the side is where you stand now, a few seconds later", () => {
  const P = person();
  P.go(1), P.go(0.6, { x: 0.3 });
  assert.ok(P.go(14).steer < 0.15, `${P.o.steer}`);
  P.go(0.3, { side: 0.15, roll: -0.15 });
  assert.ok(P.go(0.1).steer > 0.6);
});
test("body: you crouch and it's a tuck for as long as you hold it; up slowly is nothing, up fast is a jump, once", () => {
  for (const tall of [1.75, 1.15]) {
    const P = person({ tall });
    P.go(1);
    assert.equal(P.go(0.5, { y: tall - 0.3 }).low, 1);
    assert.ok(P.go(45).low > 0.75, `still a tuck: ${P.o.low}`);
    P.go(1.1, { y: tall });
    assert.equal(P.said.springs, 0, "up slowly");
    assert.ok(P.go(0.2).low < 0.1);
    P.go(0.4, { y: tall - 0.25 }), P.go(0.3);
    assert.equal(P.said.springs, 0);
    P.go(0.24, { y: tall });
    assert.equal(P.said.springs, 1, "up fast");
    P.go(1);
    assert.equal(P.said.springs, 0, "and no more");
    // straight down and up again: one, too
    P.go(0.3, { y: tall - 0.22 }), P.go(0.22, { y: tall + 0.02 }), P.go(0.4, { y: tall });
    assert.equal(P.said.springs, 0), P.go(0.1);
  }
  // (a real hop off your floor: the crouch before it is one jump, the landing leaves you stood up)
  const P = person();
  P.go(1), P.go(0.35, { y: 1.42 }), P.go(0.2, { y: 1.82 });
  assert.equal(P.said.springs, 1);
  P.go(0.2, { y: 1.5 }), P.go(0.4, { y: 1.62 });
  assert.ok(P.go(0.5).low < 0.15, `${P.o.low}`);
  // you sit down on the way: a while later that's how you are
  P.go(1, { y: 1.12 }), P.go(16);
  assert.ok(P.o.low < 0.05, `sat down: ${P.o.low}`);
  P.go(1.2, { y: 1.62 }), P.go(2);
  // looking down at your board lowers your eyes, not you
  P.go(0.5, { pitch: -0.9 });
  assert.ok(P.said.most.low < 0.1 && !P.said.springs);
  P.go(0.3, { pitch: 0.2 });
  assert.equal(P.said.springs, 0);
});
test("body: bobbing up and down pumps", () => {
  const P = person();
  P.go(1);
  assert.equal(P.o.bob, 0);
  P.go(2, {}, (t, s) => (P.me.y = 1.62 - 0.08 + 0.08 * Math.cos(s * 2 * Math.PI * 1.4)));
  assert.ok(P.o.bob > 0.6, `${P.o.bob}`);
  P.me.y = 1.62;
  assert.ok(P.go(1.5).bob < 0.05);
});
test("body: arms that sweep back push you on, at each sweep, and nothing else they do is a push", () => {
  const P = person(), hand = (side) => ({ side, fore: 0.3, y: 1, grip: 0 });
  P.me.R = hand(0.25), P.me.L = hand(-0.25);
  P.go(1);
  // poles: both forward in the air, both back low
  const swing = (t, s) => {
    const a = s * 2 * Math.PI * 0.9;
    for (const h of [P.me.R, P.me.L]) (h.fore = 0.1 + 0.42 * Math.cos(a)), (h.y = 1 + (Math.sin(a) > 0 ? 0 : 0.25));
  };
  P.go(4, {}, swing);
  assert.ok(P.said.most.push > 0.9 && P.said.shoves >= 3 && P.said.shoves <= 5, `${P.said.most.push}, ${P.said.shoves}`);
  P.go(1.5);
  assert.equal(P.o.push, 0);
  // one arm back by your hip: a foot's shove
  P.go(0.3, {}, (t) => (P.me.R.fore = 0.3 - 0.55 * t));
  assert.equal(P.said.shoves, 1);
  // slowly back to the front, out to the sides, up in the air, and a wave over your head
  P.go(0.9, {}, (t) => (P.me.R.fore = -0.25 + 0.55 * t)), P.go(1);
  P.go(0.5, {}, (t) => ((P.me.R.side = 0.25 + 0.4 * t), (P.me.L.side = -0.25 - 0.4 * t)));
  assert.ok(P.said.most.push < 0.05, `sides: ${P.said.most.push}`);
  P.go(0.5, {}, (t) => (P.me.R.y = 1 + 0.8 * t));
  P.go(1.2, {}, (t, s) => (P.me.R.fore = 0.3 + 0.3 * Math.cos(s * 9)));
  assert.equal(P.said.shoves, 0, "waving");
  // (you lean back, your hands with you)
  P.me.R.y = 1;
  P.go(1), P.go(0.2, { fore: -0.25 });
  assert.equal(P.said.shoves, 0, "leaning back");
  // a hand that's lost and found again somewhere else
  P.go(1), (P.me.R = null), P.go(0.2), (P.me.R = { ...hand(0.25), fore: -0.4 }), P.go(0.3);
  assert.equal(P.said.shoves, 0, "found again");
});
test("body: a closed hand down by your feet has hold of your board", () => {
  const P = person();
  P.me.R = { side: 0.25, fore: 0, y: 0.75, grip: 1 }, P.me.L = { side: -0.25, fore: 0, y: 0.75, grip: 0 };
  assert.equal(P.go(1).reach, 0, "hanging down is no reach");
  P.go(0.4, { y: 1.25 }), (P.me.L.y = 0.42);
  assert.equal(P.go(0.1).reach, 0, "an open one");
  P.me.L.grip = 1;
  assert.equal(P.go(0.1).reach, -1);
  (P.me.L.grip = 0), (P.me.R.y = 0.4);
  assert.equal(P.go(0.1).reach, 1);
});
test("body: leaning back and forward; off your board it's all nothing, and the next one starts afresh", () => {
  const P = person();
  P.go(1), P.go(0.3, { fore: -0.18 });
  assert.ok(P.go(1.5).fore < -0.6, `${P.o.fore}`);
  P.go(0.3, { fore: 0 });
  assert.ok(Math.abs(P.go(0.2).fore) < 0.15);
  P.go(0.3, { fore: 0.16, side: 0.15 });
  assert.ok(P.go(0.1).fore > 0.5);
  const o = P.B.update(1 / HZ, { p: new THREE.Vector3(), q: new THREE.Quaternion() }, [null, null], null);
  assert.deepEqual([o.steer, o.fore, o.low, o.bob, o.push, o.reach, o.sprung(), o.shoved(), o.risen()], [0, 0, 0, 0, 0, 0, false, false, false]);
  P.go(0.2);
  assert.ok(Math.abs(P.o.steer) < 0.02 && P.o.low === 0, "as you stand now");
});

/** On skis down a plain slope (or on the flat), your body and nothing else. */
function skier(drop) {
  const n = Math.hypot(drop, 1), ride = createRide({ heightAt: (x, z) => -drop * z, normalAt: (x, z, o) => ((o[0] = 0), (o[1] = 1 / n), (o[2] = drop / n), o) }), at = { hops: 0, top: 0 };
  ride.place(0, 0, 0, 0, 0);
  const P = person({ rides: (o) => {
    const inp = o.skis({ steer: 0, fwd: 0, jump: false, grab: false }, ride.s, SKI.pushMax);
    for (const e of ride.step(1 / HZ, inp)) at[e.type] = (at[e.type] ?? 0) + 1;
    at.top = Math.max(at.top, ride.s.y + drop * ride.s.z);
  } });
  P.me.R = { side: 0.25, fore: 0.25, y: 1, grip: 0 }, P.me.L = { side: -0.25, fore: 0.25, y: 1, grip: 0 };
  return { P, ride, s: ride.s, at, v: () => Math.hypot(ride.s.vx, ride.s.vz) };
}
test("body: skis go where you lean, a crouch is faster, a spring is a hop, and poles start you on the flat", () => {
  // the flat: nothing moves you but your arms
  const F = skier(0);
  F.P.go(1.5);
  assert.ok(F.v() < 0.05, "stood on the flat");
  F.P.go(0.4, { y: 1.3 }), F.P.go(0.6), F.P.go(1, { y: 1.62 });
  assert.ok(F.v() < 0.05, "a crouch is no push");
  const poles = (t, s) => {
    for (const h of [F.P.me.R, F.P.me.L]) (h.fore = 0.05 + 0.4 * Math.cos(s * 6)), (h.y = Math.sin(s * 6) > 0 ? 1 : 1.2);
  };
  F.P.go(4, {}, poles);
  assert.ok(F.v() > 3, `poled along: ${F.v()} m/s`);
  // down the hill: stood, then tucked
  const speed = (low) => {
    const D = skier(0.3);
    D.P.go(1), D.P.go(0.5, { y: 1.62 - low }), D.P.go(12);
    return D.v();
  };
  const stood = speed(0), tucked = speed(0.3);
  assert.ok(tucked > stood + 2, `${tucked} against ${stood} m/s`);
  // leaning turns them, to the side you lean to
  for (const way of [1, -1]) {
    const D = skier(0.3);
    D.P.go(3);
    const was = D.s.heading;
    D.P.go(0.3, { side: 0.14 * way, roll: -0.18 * way }), D.P.go(0.7);
    assert.ok((was - D.s.heading) * way > 0.3, `leaned ${way > 0 ? "right" : "left"}: ${was - D.s.heading}`);
    D.P.go(0.3, { side: 0, roll: 0 }), D.P.go(0.3);
    const now = D.s.heading;
    D.P.go(0.7);
    assert.ok(Math.abs(D.s.heading - now) < 0.06, "upright runs straight");
  }
  // a hop, one, and a crouch in the air is no flip
  const J = skier(0.3);
  J.P.go(3), J.P.go(0.3, { y: 1.35 }), J.P.go(0.3), (J.at.top = 0);
  J.P.go(0.22, { y: 1.62 }), J.P.go(0.15);
  assert.ok(!J.s.onSnow && J.at.top > 0.15, `up: ${J.at.top}`);
  J.P.go(0.2, { y: 1.3 }), J.P.go(2);
  assert.ok(J.s.onSnow && Math.abs(J.s.flip % (2 * Math.PI)) < 0.01 && !J.s.crash);
  // (the stick pulled back brakes, whatever you do)
  const o = J.P.B.out, held = o.skis({ steer: 0, fwd: -1, jump: false, grab: false }, J.s, SKI.pushMax);
  assert.equal(held.fwd, -1);
});
test("body: leaning back brakes, coming up from your poles doesn't; arms swung hard are a sprint; on skates a crouch is no tuck", () => {
  const go = (P, o = {}) => P.o.skis({ steer: 0, fwd: 0, jump: false, grab: false }, { vx: 0, vz: 9, onSnow: true, ...o.s }, SKI.pushMax, o.arms, o.tuck).fwd;
  const P = person(), hand = (side) => ({ side, fore: 0.3, y: 1, grip: 0 });
  (P.me.R = hand(0.25)), (P.me.L = hand(-0.25));
  P.go(1), P.go(0.3, { fore: -0.2 }), P.go(0.3);
  assert.ok(go(P) < -0.6, `leaning back: ${go(P)}`);
  assert.equal(go(P, { s: { vz: 0.4 } }), 0, "stood still it's nothing"), assert.equal(go(P, { s: { onSnow: false } }), 0, "nor in the air"), assert.equal(go(P, { s: { rail: {} } }), 0, "nor on a rail");
  P.go(0.3, { fore: 0 }), P.go(1);
  // a sweep of both arms, your weight going back with it
  const swing = (hz, reach) => (t, s) => {
    const k = s * 2 * Math.PI * hz;
    for (const h of [P.me.R, P.me.L]) (h.fore = 0.1 + reach * Math.cos(k)), (h.y = 1 + (Math.sin(k) > 0 ? 0 : 0.25));
  };
  P.go(2, {}, swing(0.8, 0.3));
  assert.ok(P.said.most.push > 0.35 && P.o.rush < 0.3, `easy: push ${P.said.most.push}, rush ${P.o.rush}`);
  P.go(0.2, { fore: -0.2 });
  assert.ok(P.o.fore < -0.4 && go(P, { arms: true }) >= 0, "just after a push it's no brake");
  P.go(0.3, { fore: 0 }), P.go(2, {}, swing(1.3, 0.45));
  assert.ok(P.o.rush > 0.4, `hard: ${P.o.rush}`);
  P.go(2, { fore: 0 });
  assert.equal(P.o.rush, 0);
  P.go(0.3, { y: 1.3 }), P.go(0.2);
  assert.ok(go(P) > 0.8 && go(P, { arms: true, tuck: false }) === 0, "low");
});
test("body: a skateboard pops when you spring up, not when you just stand up", () => {
  const park = buildPark(PARKS.land);
  for (const [up, pops] of [[0.2, 1], [1.2, 0]]) {
    const b = createBoard(park, { rand: seeded(7) }), at = park.spots.find((s) => s.id === "plaza"), seen = [];
    b.place(at.x, at.z, at.ry), (b.state.sp = 5);
    let down = false;
    // (as skate/rider.js reads it)
    const P = person({ rides: (o) => {
      const sprung = o.risen(0.45), was = down;
      down = !sprung && o.low > (was ? 0.15 : 0.35);
      for (const e of b.step(1 / HZ, { steer: 0, push: 0, run: false, jumpHeld: down, eased: was && !down && !sprung, dirX: 0, dirY: 0 })) if (e.type === "air" || e.how) seen.push(e.how ?? e.type);
    } });
    P.go(0.5), P.go(0.3, { y: 1.32 }), P.go(0.25), P.go(up, { y: 1.62 }), P.go(0.15);
    assert.equal(seen.filter((h) => h === "ollie").length, pops, `up in ${up} s: ${seen}`);
  }
  const rider = readFileSync(new URL("../../public/js/meta/skate/rider.js", import.meta.url), "utf8");
  assert.match(rider, /sprung = Boolean\(B\?\.risen\(0\.45\)\), was = down;\n\s*down = Boolean\(B\) && !sprung && B\.low > \(was \? 0\.15 : 0\.35\);/);
  assert.match(rider, /jumpHeld: Boolean\(input\.jumpHeld\) \|\| down,\n\s*eased: was && !down && !sprung,/);
});
test("body: its words are the first on a board's card, only while it rides, and the choice in Settings is kept right", () => {
  const rides = Object.keys(LAYOUTS).filter((n) => LAYOUTS[n].byBody).sort();
  assert.deepEqual(rides, ["board", "slope", "snow", "swell", "wave"]);
  for (const n of rides) {
    const own = sayRows(layoutOf(n, { arms: "on", view: "eyes", lean: "boards" }));
    assert.equal(own[0][0], "Your body"), assert.match(own[0][1], /^(Lean|Paddle|Spring)/);
    // (every button it had is still named)
    for (const [k] of sayRows(LAYOUTS[n])) assert.ok(own.some(([w]) => w === k), `${n}: ${k}`);
    assert.equal(sayRows(layoutOf(n, { arms: "on", view: "eyes" }), "bare")[0][0], "Your body");
    for (const o of [{ lean: "off" }, { view: "behind" }, { arms: "off" }]) assert.ok(!sayRows(layoutOf(n, { arms: "on", view: "eyes", lean: "boards", ...o })).some(([w]) => w === "Your body"), `${n} ${JSON.stringify(o)}`);
  }
  assert.deepEqual(CHOICES.lean.values.map(([v]) => v), ["boards", "all", "off"]);
  // (it was off unless you turned it on, till boards were ridden so)
  assert.equal(clean({ kept: 2, lean: "off" }).lean, "boards"), assert.equal(clean({ kept: 1 }).lean, "boards");
  assert.equal(clean({ kept: 2, lean: "on" }).lean, "all"), assert.equal(clean({ kept: 3, lean: "off" }).lean, "off");
  assert.equal(clean({ kept: 2, turn: "snap" }).turn, "snap"), assert.equal(clean({ kept: 1, turn: "snap" }).turn, "smooth");
});
