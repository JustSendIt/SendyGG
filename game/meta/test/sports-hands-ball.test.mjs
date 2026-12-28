// The team sports played by hand in VR (sports/hands-ball.js): what a throw, a touch, a swing of a stick or a leg does
// (each sport's own rules), that you stay who you are, and that none of it can be done from where you aren't.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { G, TICK, ballStep } from "../../public/js/meta/sports/core.js";
import * as football from "../../public/js/meta/sports/rules/football.js";
import * as hockey from "../../public/js/meta/sports/rules/hockey.js";
import * as hoops from "../../public/js/meta/sports/rules/hoops.js";
import * as soccer from "../../public/js/meta/sports/rules/soccer.js";
import * as volley from "../../public/js/meta/sports/rules/volley.js";
import { createStroke, inHand } from "../../public/js/sports/hands-kit.js";
import { createRewind, handOf } from "../sports-rewind.mjs";

const you = [[{ key: "1", name: "You" }], []], len = (...v) => Math.hypot(...v), BY = { hv: 1, x: 0, z: 0, k: 0 };
const move = (s, b, v, n = 1) => ({ ...BY, m: { n, at: 0, s, b, v, w: 0 } });
/** Steps till `on` is true (at most `s` seconds); every step's events in one list. */
function play(rules, S, input, s, on = () => false) {
  const said = [];
  for (let t = 0; t < s && !S.over && !on(S); t += TICK) said.push(...rules.step(S, { 1: typeof input === "function" ? input(S) : input }, TICK).map((e) => ({ ...e })));
  return said;
}
const flight = (b, v, rules, until) => {
  const p = { x: b[0], y: b[1], z: b[2], vx: v[0], vy: v[1], vz: v[2], spin: 0 };
  for (let t = 0; t < 4; t += 1 / 120) if ((ballStep(p, 1 / 120, rules.BALL), until(p))) return { ...p, t };
  return null;
};

test("by hand, basketball: about right goes in, far too soft falls short, too hard comes off the glass, one thrown flat is a pass", () => {
  const h = { x: 0, z: hoops.COURT.hoopZ };
  for (const z of [12.425 - 4.225, 12.425 - 7.4, 12.425 - 2.2]) {
    const b = [0.2, 2, z], good = [];
    for (let s = 2; s < 9; s += 0.1) {
      const out = hoops.offShot(b, [0, s * 0.8, s * 0.6], h);
      if (out?.make) good.push(s);
      if (out?.make) assert.ok(flight(b, out.v, hoops, (p) => p.vy < 0 && p.y < 3.06 && len(p.x - h.x, p.z - h.z) < 0.24), `it really goes through from ${z}`);
    }
    assert.ok(good.length > 6 && good.at(-1) - good[0] < 5.5 && good[0] > 1.9, `from ${(12.425 - z).toFixed(1)} m a throw of ${good[0]?.toFixed(1)} to ${good.at(-1)?.toFixed(1)} m/s`);
    assert.equal(hoops.offShot(b, [0, 1.3, 1], h)?.make ?? false, false, "a soft one never gets there");
  }
  assert.equal(hoops.offShot([0, 2, 5], [0, 7.5, 5.6], h).miss, "board");
  assert.equal(hoops.offShot([0, 1.5, 5], [0, 0.2, 6], h), null, "flat: no shot");
  assert.equal(hoops.offShot([0, 2, 5], [0, 4, -4], h), null, "away from it: no shot");
  const mates = [{ i: 1, x: 5, z: 5, vx: 0, vz: 0 }, { i: 2, x: -5, z: 5, vx: 0, vz: 0 }];
  assert.equal(hoops.offPass([0, 1.4, 5], [5, 0.5, 0.6], mates).to.i, 1);
  assert.equal(hoops.offPass([0, 1.4, 5], [0, 0.5, -5], mates), null);
});

test("by hand, basketball: your throw is the shot the server plays, and a made one counts; you stay who you are; a steal and a grab are yours", () => {
  const S = hoops.create({ size: 3, level: "pro", sides: you, seed: 5 }), a = S.ath[0];
  play(hoops, S, BY, 30, () => S.ph === "play");
  const give = (x, z) => {
    for (const o of S.ath) if (o !== a) (o.x = 6), (o.z = -9);
    Object.assign(S, { ph: "play", own: a.i, poss: 0, shot: null, shotClock: 20 }), (a.x = x), (a.z = z), (a.cool = 0);
  };
  const dir = Math.sign(hoops.snap(S).d), hoop = { x: 0, z: dir * hoops.COURT.hoopZ };
  give(0, hoop.z - dir * 4.5);
  let s = 3;
  while (!hoops.offShot([0, 2, a.z], [0, s * 0.8, dir * s * 0.6], hoop)?.clean) s += 0.05;
  const was = S.score[0], said = play(hoops, S, move("throw", [0, 2, a.z], [0, s * 0.8, dir * s * 0.6]), TICK / 2).concat(play(hoops, S, BY, 2.5, () => S.score[0] > was));
  assert.ok(said.some((e) => e.e === "shot" && e.by === 0) && S.score[0] === was + 2, `${was} → ${S.score[0]}: ${said.map((e) => e.e)}`);
  assert.equal(S.humans[0].ath, 0);
  // off somebody else's dribble
  play(hoops, S, BY, 30, () => S.ph === "play" && S.own >= 0 && S.ath[S.own].side === 1);
  const o = S.ath[S.own];
  (a.x = o.x + 0.8), (a.z = o.z), (a.cool = 0), (o.spin = 0);
  play(hoops, S, move("grab", [S.ball.x, 1, S.ball.z], [0, 0, 0]), TICK / 2);
  assert.equal(S.own, 0, "in your hands");
  // a throw from across the court is nobody's
  const at = { ...S.ball };
  play(hoops, S, move("throw", [a.x + 6, 2, a.z], [0, 4, dir * 4]), TICK / 2);
  assert.equal(S.own, 0, `not from there (${at.x})`);
});

test("by hand, volleyball: pass, set, then down hard over the net; a serve swung well is in, one swung wild is long", () => {
  const pass = volley.offHands([1, 0.9, -6], [0, 1, 1], 0, 0, 6), set = volley.offHands([0.5, 2, -1.5], [1, 2, 0], 0, 1, 6);
  assert.deepEqual([pass.kind, set.kind], ["pass", "set"]);
  const up = flight([1, 0.9, -6], pass.v, volley, (p) => p.vy < 0 && p.y < 2.6);
  assert.ok(up.z < 0 && up.z > -4 && up.t > 0.8, "up by the net, on your side");
  for (const [v, long] of [[[0, -3, 7], false], [[3, -5, 6], false]]) {
    const out = volley.offHands([2, 2.9, -1.2], v, 0, 2, 6), net = { y: 9 }, down = flight([2, 2.9, -1.2], out.v, volley, (p) => (p.z > 0 && net.y === 9 && (net.y = p.y), p.y <= volley.BALL.r + 0.001));
    assert.equal(out.kind, "spike");
    assert.ok(net.y > volley.COURT.net && (down.z > 9) === long && Math.abs(down.x) < 4.6, JSON.stringify([net, down]));
  }
  const lands = (fwd) => { const o = volley.offServe([0, 2.5, -9.2], [0, 0, fwd], 0); return o && flight([0, 2.5, -9.2], o.v, volley, (p) => p.y <= volley.BALL.r + 0.001).z; };
  assert.ok(lands(6) > 3 && lands(6) < 9 && lands(9) < 9 && lands(13) > 9 && lands(0.5) === null, `${lands(6)}, ${lands(9)}, ${lands(13)}`);
});

test("by hand, volleyball: a rally played by a pair of hands, the server's way", () => {
  const S = volley.create({ size: 3, level: "rookie", sides: you, seed: 3 }), a = S.ath[0], made = [];
  let n = 0;
  const hands = () => {
    const f = 1, b = S.ball;
    if (S.ph === "serve" && S.srv === 0 && S.waitT > 0.4 && len(b.x - a.x, b.z - a.z) < 1.3) return move("serve", [a.x, 2.4, a.z + 0.3], [0, 0, 6.5], ++n);
    if (S.ph === "rally" && b.z < 0 && len(b.x - a.x, b.z - a.z) < 0.9 && b.y < 2.6 && b.vy < 0) return move("touch", [b.x, b.y, b.z], [0, S.touches >= 2 ? -2 : 1, (S.touches >= 2 ? 6 : 0.6) * f], ++n);
    return BY;
  };
  for (let t = 0; t < 90 && !S.over; t += TICK) for (const e of volley.step(S, { 1: hands() }, TICK)) if (e.hand && e.by === 0) made.push(e.e);
  assert.ok(made.length > 8 && made.some((e) => /serve/.test(e)) && made.includes("pass"), `${made}`);
  assert.equal(S.humans[0].ath, 0, "you're one player");
});

test("by hand, football: a throw goes to the receiver it's thrown at, led; hands on the carrier bring him down more often than not", () => {
  const rec = [{ i: 1, x: 8, z: 14, vx: 0, vz: 4 }, { i: 2, x: -9, z: 6, vx: 0, vz: 0 }], b = [0, 1.9, -5];
  const out = football.offThrow(b, [2.4, 1.5, 6.6], rec);
  assert.equal(out.to.i, 1);
  const y = b[1] + out.v[1] * out.t - 0.5 * G * out.t ** 2;
  assert.ok(Math.abs(y - 1.35) < 1e-6 && len(b[0] + out.v[0] * out.t - 8, b[2] + out.v[2] * out.t - (14 + 4 * out.t)) < 2, "into their arms");
  assert.equal(football.offThrow(b, [0, 0, -7], rec).to, null, "thrown away");
  assert.equal(football.offThrow(b, [0.3, -1, 0.5], rec), null, "only put down");
  let thrown = 0, down = 0, stayed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const S = football.create({ size: 7, level: "pro", sides: you, seed }), a = S.ath[0];
    football.call(S, 0, "off", "slants");
    play(football, S, (s) => ({ ...BY, k: s.huddle > 1 && s.ph === "pre" ? 1 : 0 }), 6, () => S.ph === "play");
    play(football, S, BY, 1.1, () => S.ph !== "play");
    if (S.ph !== "play" || S.held !== 0) continue;
    const to = S.ath.find((o) => o.side === 0 && football.catches(o.i, 7) && o.z !== a.z), d = Math.atan2(to.x - a.x, to.z - a.z);
    const said = play(football, S, move("throw", [a.x, 1.9, a.z], [Math.sin(d) * 7, 1.5, Math.cos(d) * 7]), TICK / 2);
    if (said.some((e) => e.e === "pass" && e.by === 0)) thrown++;
    play(football, S, BY, 3, () => S.ph !== "play");
    if (S.humans[0].ath === 0) stayed++;
  }
  assert.ok(thrown >= 9 && stayed === thrown, `${thrown} thrown, ${stayed} still the quarterback`);
  for (let seed = 1; seed <= 30; seed++) {
    const S = football.create({ size: 7, level: "pro", sides: [[], [{ key: "1", name: "You" }]], seed }), a = S.ath[7];
    play(football, S, BY, 12, () => S.ph === "play" && S.held >= 0 && S.snapT > 0.6);
    if (S.ph !== "play" || S.held < 0) continue;
    const c = S.ath[S.held];
    (a.x = c.x + 1.2), (a.z = c.z), (a.cool = 0);
    if (play(football, S, move("tackle", [c.x + 0.3, 1.1, c.z], [-3, 0, 0]), TICK / 2).some((e) => e.e === "tackle" || e.e === "sack")) down++;
  }
  assert.ok(down >= 15 && down < 30, `${down} of 30 brought down`);
});

test("by hand, hockey and soccer: a hard swing at the goal is a shot on it, one at a mate a pass, one well wide misses", () => {
  for (const [rules, F, r] of [[hockey, hockey.field(), 0.03], [soccer, soccer.field(11), 0.11]]) {
    const g = rules.mouth(F, 1), b = [3, r, g.z - 14], mate = [{ i: 1, x: -9, z: g.z - 20, vx: 0, vz: 0 }];
    const line = (o) => flight(b, o.v, rules, (p) => p.z >= g.z);
    const on = rules.offStroke(b, [-1.4, 0.6, 7], mate, g), at = line(on);
    assert.ok(on.shot && Math.abs(at.x) < g.w / 2 && at.y < g.h, `${JSON.stringify(at)}`);
    assert.ok(len(...on.v) > 18, "a real shot");
    const wide = rules.offStroke(b, [2.6, 0, 7], [], g);
    assert.ok(!wide.shot || Math.abs(line(wide)?.x ?? 99) > g.w / 2, "past the post");
    const p = rules.offStroke(b, [-4, 0.2, -2], mate, g);
    assert.ok(!p.shot && p.to.i === 1 && p.v[0] < 0);
    assert.ok(len(...rules.offStroke(b, [-1.4, 0.6, 9], mate, g).v) > len(...rules.offStroke(b, [-1.4, 0.6, 5], mate, g).v), "harder is faster");
  }
  assert.ok(soccer.offStroke([0, 0.11, 0], [0, 4, 3], [{ i: 1, x: 0, z: 20 }], soccer.mouth(soccer.field(11), 1)).lob, "swung up at a mate: a lob");
});

test("by hand, hockey and soccer: struck from your own feet or stick, taken off an opponent's, never from across the field", () => {
  for (const rules of [hockey, soccer]) {
    const S = rules.create({ size: 3, level: "pro", sides: you, seed: 9 }), a = S.ath[S.humans[0].ath], me = a.i;
    play(rules, S, BY, 20, () => S.ph === "play");
    Object.assign(S, { own: me }), (a.cool = 0), (a.x = 0), (a.z = 0);
    rules.step(S, { 1: BY }, TICK);
    const d = rules.dirOf(S, 0), said = play(rules, S, move("stroke", [a.x, 0.1, a.z + d * 0.6], [0, 0.4, d * 7]), TICK / 2);
    assert.ok(said.some((e) => (e.e === "shot" || e.e === "pass") && e.by === me && e.hand) && S.own !== me && S.ball.vz * d > 5, `${said.map((e) => e.e)}`);
    assert.equal(S.humans[0].ath, me);
    const o = S.ath.find((p) => p.side === 1 && p.role !== "gk");
    play(rules, S, BY, 0.7);
    if (S.ph !== "play") play(rules, S, BY, 20, () => S.ph === "play");
    Object.assign(S, { own: o.i }), (o.x = 2), (o.z = 0), (a.x = 2), (a.z = -1.2 * d), (a.cool = 0);
    const far = S.ath[me].x;
    rules.step(S, { 1: move("stroke", [far + 9, 0.1, 9], [0, 0, 5]) }, TICK);
    assert.equal(S.own, o.i, "not from there");
    (a.x = o.x), (a.z = o.z - d);
    assert.ok(play(rules, S, move("stroke", [S.ball.x, 0.1, S.ball.z], [4, 0, 0]), TICK / 2).some((e) => e.e === "tackle" && e.by === me) && S.own !== o.i);
  }
});

test("by hand: every team sport's match plays on, rewound move after move, to its end and with nothing in it lost", () => {
  for (const [rules, size, kinds] of [[hoops, 3, ["throw", "grab", "tip"]], [volley, 4, ["serve", "touch"]], [football, 7, ["throw", "grab", "tackle", "stiff"]], [hockey, 4, ["stroke", "shove"]], [soccer, 7, ["stroke", "throw", "shove"]]]) {
    const S = rules.create({ size, level: "pro", sides: you, seed: 21 }), back = createRewind(S, { random: () => 0.37 });
    let n = 0, r = 7;
    const roll = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 40 / TICK && !back.over(); k++) {
      const a = S.ath[S.humans[0]?.ath ?? 0], near = roll() < 0.12;
      const inp = { ...BY, x: roll() * 2 - 1, z: roll() * 2 - 1, k: rules === football && S.ph === "pre" && k % 60 === 0 ? 1 : 0, ...(roll() < 0.05 ? { c: 1 } : {}) };
      if (near) inp.m = { n: ++n, at: S.t - 0.15, s: kinds[n % kinds.length], b: [S.ball.x, Math.min(2.4, S.ball.y + 0.05), S.ball.z], v: [roll() * 8 - 4, roll() * 4, roll() * 12 - 6], w: 0 };
      back.step(rules, { 1: inp }, TICK);
      assert.ok(Number.isFinite(S.ball.x + S.ball.y + S.ball.z + a.x + a.z), `${rules.SPORT.id}: the ball is somewhere`);
      assert.ok(JSON.stringify(rules.snap(S)).indexOf("null,") < 0 || rules !== hoops);
    }
    assert.ok(S.t > 30 && n > 60, `${rules.SPORT.id}: ${S.t} s, ${n} moves`);
  }
});

test("by hand: a ball leaves as both hands went when both had it; a stroke is told once, at its fastest; an arm up is cleaned", () => {
  const hand = (v, squeeze) => ({ on: true, ui: false, squeeze, fling: (out) => out.copy(v) });
  const st = {}, L = hand(new THREE.Vector3(0, 2, 4), true), R = hand(new THREE.Vector3(0, 4, 2), true);
  assert.equal(inHand(st, R, L).held.length, 2);
  L.squeeze = false;
  assert.deepEqual(inHand(st, R, L).let.toArray(), [0, 3, 3]);
  R.squeeze = false;
  assert.equal(inHand(st, R, L).let, null, "gone already: once");
  const s = createStroke(), out = [];
  for (const v of [0, 1, 3, 6, 7, 6.5, 5, 3, 1, 0, 0, 2, 4, 3, 0]) out.push(s.step(1 / 72, [0, 0, v], 2.6)?.[2] ?? null);
  assert.deepEqual(out.filter((v) => v !== null), [7, 4]);
  assert.deepEqual(handOf({ hv: 1, at: 2, c: 1 }), { hv: 1, at: 2, c: 1 });
  assert.equal(handOf({ hv: 1, at: 2, c: 7 }).c, undefined);
});
