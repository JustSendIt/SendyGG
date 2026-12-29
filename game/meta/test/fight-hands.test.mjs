// A fight with your own arms in VR (js/meta/combat/hands.js): what your blade passes through is hit, once a blow, harder the
// harder you swing; a flick of the wrist or a slow arm hits nobody; down from over your head is the heavy blow; held up
// across you it guards, and at ease it doesn't; duck or step aside and you're out of the way.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createFightHands, createRibbon, passes } from "../../public/js/meta/combat/hands.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z), DT = 1 / 72;
/** A hand as vr/motion.js has it, moved along a path: at(t) → { p, q } in the room. */
function mover() {
  const h = { on: true, ui: false, trigger: 0, grip: 0, p: V(0, 0, 0), q: new THREE.Quaternion(), v: V(0, 0, 0), w: V(0, 0, 0), d: V(0, 0, 0), to: V(0, 0, -1) };
  let was = null;
  return { h, step({ p, q = new THREE.Quaternion() }) {
    h.d.copy(was ? V(...p).sub(was.p) : V(0, 0, 0));
    if (was) {
      h.v.lerp(h.d.clone().divideScalar(DT), 0.5);
      const D = q.clone().multiply(was.q.clone().invert()), s = Math.sqrt(Math.max(0, 1 - D.w * D.w)), a = 2 * Math.acos(Math.min(1, Math.abs(D.w)));
      h.w.lerp(s > 1e-5 ? V(D.x, D.y, D.z).multiplyScalar((Math.sign(D.w) * a) / s / DT) : V(0, 0, 0), 0.5);
    }
    h.p.set(...p), h.q.copy(q), (was = { p: h.p.clone(), q: h.q.clone() });
  } };
}
const turn = (pitch, yaw = 0, roll = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
const EYES = { p: [0, 1.6, 0] }, REST = { p: [-0.3, 0.9, -0.2] };
/** A fight of `s` seconds: main(t), off(t), head(t) → { hits: [[who, k, hand]], began: [[hand, chop]], out }. */
function fight({ s = 1, main, off = () => REST, head = () => EYES, foes = [{ it: "a", x: 0, y: 0, z: -1.5, r: 0.5, h: 1.7 }], arms = [{ tip: V(0, 0, -0.9), r: 0.05, kind: "blade" }, { tip: V(0, 0, -0.1), r: 0.13, kind: "fist" }], begin = () => 2, each = () => {} }) {
  const H = createFightHands(), M = mover(), O = mover(), E = mover(), hits = [], began = [], guards = [], slips = [];
  const G = { arms, bodies: () => foes, land: (it, k, i) => hits.push([it, k, i]), begin: (i, chop) => { const go = begin(i, chop); if (go) began.push([i, chop]); return go; } };
  for (let i = 0; i < s / DT; i++) {
    const t = i * DT;
    M.step(main(t)), O.step(off(t)), E.step(head(t)), each(t, M.h, O.h);
    H.step(DT, [M.h, O.h], E.h, G), guards.push(H.out.guard), slips.push(H.out.slip);
  }
  return { hits, began, guards, slips, H };
}
/** From a to b in the time from t0 to t1 (still before and after), eased as an arm goes. */
const go = (t, t0, t1, a, b) => { const k = Math.max(0, Math.min(1, (t - t0) / (t1 - t0))), e = k * k * (3 - 2 * k); return a + (b - a) * e; };
/** A cut across at chest height, over in `d` s: your hand 0.7 m, your blade turned with it. */
const cut = (d, t0 = 0.3) => (t) => ({ p: [go(t, t0, t0 + d, 0.45, -0.25), 1.25, -0.45], q: turn(0, go(t, t0, t0 + d, -0.8, 0.8)) });

test("a cut hits whoever the blade goes through, once, harder the harder you swing", () => {
  const hard = fight({ main: cut(0.18) }), easy = fight({ main: cut(0.34) });
  assert.deepEqual(hard.hits.map((h) => [h[0], h[2]]), [["a", 0]]);
  assert.deepEqual(easy.hits.map((h) => h[0]), ["a"]);
  assert.ok(hard.hits[0][1] > easy.hits[0][1] && hard.hits[0][1] <= 1 && easy.hits[0][1] >= 0.75, `${easy.hits[0][1]} … ${hard.hits[0][1]}`);
  assert.deepEqual(hard.began, [[0, false]]);
  // two who stand together are both hit; one out of reach, or behind you, isn't
  const pair = fight({ main: cut(0.18), foes: [{ it: "a", x: -0.4, y: 0, z: -1.3, r: 0.4, h: 1.7 }, { it: "b", x: 0.5, y: 0, z: -1.3, r: 0.4, h: 1.7 }, { it: "far", x: 0, y: 0, z: -2.6, r: 0.5, h: 1.7 }, { it: "behind", x: 0, y: 0, z: 1.2, r: 0.5, h: 1.7 }] });
  assert.deepEqual(pair.hits.map((h) => h[0]).sort(), ["a", "b"]);
  // over the head of someone low, and under one who flies
  assert.equal(fight({ main: cut(0.18), foes: [{ it: "low", x: 0, y: 0, z: -1.5, r: 0.3, h: 0.9 }] }).hits.length, 0);
  assert.equal(fight({ main: cut(0.18), foes: [{ it: "up", x: 0, y: 1.8, z: -1.5, r: 0.4, h: 1 }] }).hits.length, 0);
});

test("a slow arm, a waggled wrist and a hand on the page's buttons hit nobody", () => {
  assert.equal(fight({ s: 2, main: cut(1.2) }).hits.length, 0, "slowly across");
  assert.equal(fight({ s: 2, main: (t) => ({ p: [0.1, 1.25, -0.6], q: turn(0, 0.5 * Math.sin(t * 16)) }) }).began.length, 0, "the wrist alone");
  assert.equal(fight({ main: cut(0.18), each: (t, h) => ((h.ui = true), (h.trigger = 1)) }).began.length, 0, "a button pressed");
  // held in someone and left there: nothing more
  assert.equal(fight({ s: 2, main: () => ({ p: [0, 1.25, -0.8] }) }).hits.length, 0);
});

test("one blow at a time: not before you may strike again, and each new one needs a new swing", () => {
  const twice = (t) => (t < 0.8 ? cut(0.18)(t) : { p: [go(t, 0.9, 1.08, -0.25, 0.45), 1.25, -0.45], q: turn(0, go(t, 0.9, 1.08, 0.8, -0.8)) });
  assert.equal(fight({ s: 1.5, main: twice }).hits.length, 2, "there, and back again");
  let n = 0;
  const wait = fight({ main: cut(0.3), begin: () => (n++ < 6 ? 0 : 2) });
  assert.equal(wait.began.length, 1, "a swing that's a little early counts from when it may");
  const wand = fight({ main: cut(0.18), begin: () => 1 });
  assert.deepEqual([wand.began.length, wand.hits.length], [1, 0], "a flick that casts is spent, and hits nobody itself");
});

test("down from over your head is the heavy blow", () => {
  const chop = (t) => ({ p: [0.1, go(t, 0.3, 0.5, 1.75, 1.0), go(t, 0.3, 0.5, -0.2, -0.55)], q: turn(go(t, 0.3, 0.5, 1.2, -0.4)) });
  const c = fight({ main: chop });
  assert.deepEqual(c.began, [[0, true]]), assert.equal(c.hits.length, 1);
  // up from below, or down from your chest, is a light one
  const rise = (t) => ({ p: [0.1, go(t, 0.3, 0.5, 0.8, 1.45), go(t, 0.3, 0.5, -0.3, -0.65)], q: turn(go(t, 0.3, 0.5, -0.6, 0.5)) }), low = (t) => ({ p: [0.1, go(t, 0.3, 0.48, 1.3, 0.7), -0.5], q: turn(go(t, 0.3, 0.48, 0.4, -0.6)) });
  for (const [name, main] of [["rise", rise], ["low", low]]) assert.deepEqual(fight({ main }).began, [[0, false]], name);
  // raised for it, or drawn back for a thrust: no blow yet, so the one that follows isn't spent on it
  const raised = (t) => (t < 0.6 ? { p: [0.1, go(t, 0.3, 0.5, 1.1, 1.78), go(t, 0.3, 0.5, -0.35, -0.15)], q: turn(go(t, 0.3, 0.5, 0.3, 1.3)) } : { p: [0.1, go(t, 0.6, 0.8, 1.78, 1.0), go(t, 0.6, 0.8, -0.15, -0.55)], q: turn(go(t, 0.6, 0.8, 1.3, -0.4)) });
  assert.deepEqual(fight({ s: 1.2, main: raised }).began, [[0, true]], "up, then down");
  const thrust = (t) => ({ p: [0.1, 1.25, t < 0.6 ? go(t, 0.3, 0.45, -0.6, -0.15) : go(t, 0.6, 0.75, -0.15, -0.75)] }), stab = fight({ s: 1.2, main: thrust });
  assert.deepEqual([stab.began, stab.hits.length], [[[0, false]], 1], "back, then ahead");
});

test("your weapon held up across you guards, at ease it doesn't, and a swing takes the guard down", () => {
  const across = () => ({ p: [0.25, 1.35, -0.4], q: turn(0, Math.PI / 2) }), ahead = () => ({ p: [0.25, 1.2, -0.4], q: turn(0.3) }), down = () => ({ p: [0.3, 0.8, -0.1], q: turn(-0.6, 1.2) });
  const on = fight({ s: 0.5, main: across }).guards;
  assert.ok(fight({ s: 0.5, main: () => ({ p: [0.3, 1.25, -0.4], q: turn(0.7, Math.PI / 2) }) }).guards.at(-1), "aslant, as a hand holds it"), assert.ok(!fight({ main: () => ({ p: [0.25, 1.2, -0.4], q: turn(1.3, 0.8) }) }).guards.includes(true), "upright");
  assert.ok(on.at(-1) && on.indexOf(true) * DT < 0.1, "up, and counted at once");
  assert.ok(!fight({ main: ahead }).guards.includes(true), "pointed at them"), assert.ok(!fight({ main: down }).guards.includes(true), "by your side");
  const cutFrom = fight({ main: (t) => (t < 0.3 ? across() : { p: [go(t, 0.3, 0.48, 0.25, -0.45), 1.3, -0.45], q: turn(0, go(t, 0.3, 0.48, Math.PI / 2, 2.4)) }) });
  assert.ok(cutFrom.guards[Math.round(0.25 / DT)] && cutFrom.began.length === 1 && !cutFrom.guards[Math.round(0.42 / DT)]);
  // a shield before you, whichever way it's turned; not hanging at your side
  const arms = [{ tip: V(0, 0, -0.9), r: 0.05, kind: "blade" }, { tip: V(0, 0.3, -0.1), r: 0.2, kind: "shield" }];
  assert.ok(fight({ s: 0.5, main: ahead, off: () => ({ p: [-0.15, 1.3, -0.4] }), arms }).guards.at(-1)), assert.ok(!fight({ s: 0.5, main: ahead, arms }).guards.at(-1));
  assert.ok(!fight({ s: 0.5, main: ahead, off: () => ({ p: [-0.25, 1.1, -0.35] }), arms }).guards.at(-1), "carried, not raised");
  const then = fight({ s: 1, main: (t) => (t < 0.4 ? across() : { p: [go(t, 0.4, 0.9, 0.25, 0.3), go(t, 0.4, 0.9, 1.35, 1.1), -0.4], q: turn(0.3, go(t, 0.4, 0.9, Math.PI / 2, 0)) }), off: () => ({ p: [-0.25, 1.1, -0.35] }), arms }).guards;
  assert.ok(then[Math.round(0.3 / DT)] && !then.at(-1), "nor does a shield that's carried keep up what the sword began");
  // with nothing in them, both your fists by your chin; one alone is only a hand
  const bare = [0, 1].map(() => ({ tip: V(0, 0, -0.1), r: 0.13, kind: "fist" })), fist = (x) => () => ({ p: [x, 1.42, -0.28] });
  assert.ok(fight({ s: 0.5, main: fist(0.15), off: fist(-0.15), arms: bare }).guards.at(-1)), assert.ok(!fight({ s: 0.5, main: fist(0.15), arms: bare }).guards.at(-1));
});

test("duck or step aside and you're out of a blow's way, for a moment; looking round or standing up isn't it", () => {
  const still = () => ({ p: [0.3, 1, -0.3] });
  const duck = fight({ s: 1.2, main: still, head: (t) => ({ p: [0, go(t, 0.3, 0.55, 1.6, 1.2), 0] }) }).slips, step = fight({ s: 1.2, main: still, head: (t) => ({ p: [go(t, 0.3, 0.55, 0, 0.4), 1.6, 0] }) }).slips;
  for (const [name, s] of [["duck", duck], ["step", step]]) assert.ok(Math.min(...s) === 0 && s.at(-1) > 0.4 && s[20] > 1, name);
  // (your hands come along: no blow of yours)
  const y = (t) => go(t, 0.3, 0.45, 0, -0.42);
  assert.equal(fight({ s: 1.2, main: (t) => ({ p: [0.3, 1.2 + y(t), -0.4] }), off: (t) => ({ p: [-0.3, 1.2 + y(t), -0.4] }), head: (t) => ({ p: [0, 1.6 + y(t), 0] }) }).began.length, 0, "a quick duck, hands and all");
  for (const [name, head] of [["up", (t) => ({ p: [0, go(t, 0.3, 0.55, 1.2, 1.6), 0] })], ["round", (t) => ({ p: [0.06 * Math.sin(t * 4), 1.6, 0], q: turn(0, Math.sin(t * 4)) })], ["slowly", (t) => ({ p: [0, go(t, 0, 1.2, 1.6, 1.1), 0] })]]) assert.ok(Math.min(...fight({ s: 1.2, main: still, head }).slips) > 0, name);
});

test("a fast blade never skips anyone between two pictures, and its ribbon fades and goes", () => {
  const body = { x: 0, y: 0, z: -1.4, r: 0.3, h: 1.7 };
  assert.ok(passes(V(0.6, 1.2, -0.5), V(1.3, 1.2, -1), V(-0.6, 1.2, -0.5), V(-1.3, 1.2, -1), 0.05, { ...body, z: -0.9 }), "right through, in one picture");
  assert.ok(!passes(V(0.6, 1.2, -0.3), V(1.3, 1.2, -0.3), V(-0.6, 1.2, -0.3), V(-1.3, 1.2, -0.3), 0.05, body), "in front of them");
  const scene = new THREE.Scene(), r = createRibbon(scene), s = { on: true, a: V(0, 1, 0), b: V(0, 1, -1) };
  for (let i = 0; i < 10; i++) s.b.x += 0.1, r.step(DT, s, "#eaff8a");
  assert.ok(r.mesh.visible && r.mesh.geometry.attributes.color.array.some((x) => x > 0.1));
  s.on = false;
  for (let i = 0; i < 20; i++) r.step(DT, s, "#eaff8a");
  assert.equal(r.mesh.visible, false), r.dispose(), assert.equal(scene.children.length, 0);
});
