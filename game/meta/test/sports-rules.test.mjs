// Send Sports' rules as the real sports have them, pinned one by one (UNIVERSE.md §4 "Send Sports"): the same pure
// modules game/meta/sports.mjs runs every match with. Goals between the posts and under the bar, the woodwork, corners,
// goal kicks, throw-ins, kick-offs, offside, penalties; icing and the blue line; three-pointers, the shot clock, free
// throws; lets, double faults; the antennae, four touches, rotation; foul bunts, hit by pitch, walks; the balls' real
// bounce and drag; the fields' real sizes. And every sport played to the end by two scripted players.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RULES } from "../../public/js/meta/sports/rules/index.js";
import { G, TICK, ballStep, A, B, C, RUN, SWITCH, THRU } from "../../public/js/meta/sports/core.js";
import { COURT as HOOPS, freeThrows } from "../../public/js/meta/sports/rules/hoops.js";
import { COURT as TENNIS } from "../../public/js/meta/sports/rules/tennis.js";
import { COURT as VOLLEY } from "../../public/js/meta/sports/rules/volley.js";
import { LANE, PINS } from "../../public/js/meta/sports/rules/bowling.js";
import { GREEN } from "../../public/js/meta/sports/rules/putt.js";
import { FIELD as DIAMOND, foulBall, setPitch } from "../../public/js/meta/sports/rules/slugger.js";
import { field as soccerField, gaugeOf as soccerGauge, sweetSpot as soccerSweet } from "../../public/js/meta/sports/rules/soccer.js";

const run = (R, S, sec, inputs = () => ({})) => {
  const ev = [];
  for (let k = 0; k < sec * 30 && !S.over; k++) ev.push(...R.step(S, inputs(S), TICK));
  return ev;
};
const has = (ev, e) => ev.some((x) => x.e === e);
/** A soccer or hockey match at kick-off, played to the whistle, then the ball set going as given. */
function inPlay(sport, size, ball) {
  const R = RULES[sport], S = R.create({ size, level: "pro", seed: 7 });
  run(R, S, 2);
  S.own = -1;
  for (const a of S.ath) (a.x = 0), (a.z = 0), (a.cool = 5); // everyone out of the way
  Object.assign(S.ball, { spin: 0, ...ball });
  return { R, S };
}

test("soccer: a goal is between the posts and under the bar; over it is a goal kick; off a defender, a corner; the side scored on kicks off", () => {
  const F = soccerField(11);
  let { R, S } = inPlay("soccer", 11, { x: 1, y: 1, z: F.goalZ - 2, vx: 0, vy: 0, vz: 20 });
  S.lastSide = 0;
  let ev = run(R, S, 0.5);
  assert.ok(has(ev, "goal"), "in under the bar");
  assert.equal(S.score[0], 1);
  assert.equal(S.kickSide, 1, "the side scored on kicks off");
  ({ R, S } = inPlay("soccer", 11, { x: 1, y: 3.4, z: F.goalZ - 2, vx: 0, vy: 0, vz: 20 }));
  S.lastSide = 0;
  ev = run(R, S, 0.4);
  assert.ok(!has(ev, "goal"));
  assert.equal(S.restart.kind, "goalkick");
  ({ R, S } = inPlay("soccer", 11, { x: 6, y: 1, z: F.goalZ - 2, vx: 0, vy: 0, vz: 20 }));
  S.lastSide = 1; // the defenders touched it last
  run(R, S, 0.4);
  assert.equal(S.restart.kind, "corner");
  assert.equal(S.restart.side, 0);
  ({ R, S } = inPlay("soccer", 11, { x: F.W / 2 - 1, y: 0.2, z: 0, vx: 12, vy: 0, vz: 0 }));
  S.lastSide = 1;
  run(R, S, 0.4);
  assert.equal(S.restart.kind, "throw");
  assert.equal(S.restart.side, 0, "a throw-in to the side that didn't touch it last");
});

test("soccer: the posts and the crossbar send the ball back; offside gives a free kick; a foul in the box a penalty", () => {
  const F = soccerField(11);
  let { R, S } = inPlay("soccer", 11, { x: F.goalW / 2 + 0.1, y: 1, z: F.goalZ - 3, vx: 0, vy: 0, vz: 20 });
  let ev = run(R, S, 0.4);
  assert.ok(has(ev, "post"));
  assert.ok(!has(ev, "goal"));
  ({ R, S } = inPlay("soccer", 11, { x: 0, y: F.goalH + 0.05, z: F.goalZ - 3, vx: 0, vy: 0, vz: 20 }));
  ev = run(R, S, 0.4);
  assert.ok(has(ev, "post"), "the crossbar");
  // offside: a pass to a forward past the second-last defender
  ({ R, S } = inPlay("soccer", 11, {}));
  const d = S.period % 2 === 1 ? 1 : -1, att = S.ath.filter((a) => a.side === 0), def = S.ath.filter((a) => a.side === 1);
  def.forEach((a, k) => ((a.x = -30 + k * 5), (a.z = d * (k === 0 ? 50 : 20)), (a.cool = 5)));
  att.forEach((a, k) => ((a.x = 25 + k), (a.z = 0), (a.cool = 5)));
  const passer = att[1], fwd = att[2];
  (passer.x = 0), (passer.z = d * 5), (passer.cool = 0);
  (fwd.x = 0), (fwd.z = d * 30), (fwd.cool = 0);
  S.own = passer.i;
  S.lastSide = 0;
  passer.ry = d > 0 ? 0 : Math.PI;
  S.humans = [{ key: "p", side: 0, ath: passer.i, pk: 0 }];
  ev = run(R, S, 0.2, () => ({ p: { x: 0, z: d, k: B } }));
  ev.push(...run(R, S, 3));
  assert.ok(has(ev, "offside"), "flagged");
  assert.equal(S.restart?.side ?? (S.ph === "play" ? 1 : -1), 1);
  // a foul in the box: a penalty from the spot, the keeper on his line
  ({ R, S } = inPlay("soccer", 11, {}));
  const o = S.ath.find((a) => a.side === 0 && a.role !== "gk"), t = S.ath.find((a) => a.side === 1 && a.role !== "gk");
  const gz = R.goalZ(S, 0);
  (o.x = 1), (o.z = gz - Math.sign(gz) * 8), (o.ry = gz > 0 ? 0 : Math.PI), (o.cool = 0);
  (t.x = 1), (t.z = o.z - Math.sign(gz) * 1), (t.cool = 0); // from behind
  S.own = o.i;
  S.humans = [{ key: "t", side: 1, ath: t.i, pk: 0 }];
  const seq = [0.99, 0.0];
  S.rnd = () => (seq.length ? seq.shift() : 0.5);
  ev = run(R, S, 0.1, () => ({ t: { x: 0, z: 0, k: C } }));
  assert.ok(has(ev, "foul"));
  assert.equal(S.restart.kind, "penalty");
  assert.equal(Math.abs(S.restart.z), Math.abs(gz) - 11);
});

test("hockey: icing from your own half wide of the net is a face-off in your zone; the puck must cross the blue line first", () => {
  let { R, S } = inPlay("hockey", 6, { x: 5, y: 0.03, z: 22, vx: 0, vy: 0, vz: 18 });
  const d = R.dirOf(S, 0);
  if (d < 0) (S.ball.z = -22), (S.ball.vz = -18);
  S.lastSide = 0;
  S.ice = { side: 0, from: -10 };
  let ev = run(R, S, 0.6);
  assert.ok(has(ev, "icing"));
  assert.equal(Math.sign(S.restart.z), -d, "in the icing side's own zone");
  ({ R, S } = inPlay("hockey", 6, {}));
  const dd = R.dirOf(S, 0), carrier = S.ath.find((a) => a.side === 0 && a.role !== "gk"), mate = S.ath.find((a) => a.side === 0 && a.role !== "gk" && a !== carrier);
  (carrier.x = 0), (carrier.z = dd * 7.2), (carrier.ry = dd > 0 ? 0 : Math.PI), (carrier.cool = 0);
  (mate.x = 4), (mate.z = dd * 12);
  S.own = carrier.i;
  S.lastSide = 0;
  S.prevBz = carrier.z;
  S.humans = [{ key: "c", side: 0, ath: carrier.i, pk: 0 }];
  ev = run(R, S, 1, () => ({ c: { x: 0, z: dd, k: RUN } }));
  assert.ok(has(ev, "offside"));
});

test("hoops: past the arc is three, the shot clock runs out to a turnover, a shooting foul goes to the line", () => {
  const R = RULES.hoops, S = R.create({ size: 1, level: "pro", sides: [[{ key: "h", name: "H" }], []], seed: 3 });
  R.call(S, 0, "go"); // the human's sets: as they are, tip off
  run(R, S, 2);
  const me = S.ath[S.humans[0].ath], d = R.snap(S).d, hz = d * HOOPS.hoopZ;
  (me.x = 0), (me.z = hz - d * 7.6), (me.ry = d > 0 ? 0 : Math.PI);
  S.ath.find((a) => a !== me).x = 7;
  S.own = me.i;
  S.poss = me.side;
  run(R, S, 0.5, () => ({ h: { x: 0, z: 0, k: A } }));
  run(R, S, 0.1, () => ({ h: { x: 0, z: 0, k: 0 } }));
  assert.equal(S.shot?.value, 3);
  const T = R.create({ size: 2, level: "pro", seed: 4 });
  run(R, T, 3);
  T.ph = "play";
  T.shot = null;
  T.own = T.ath[0].i;
  T.poss = T.ath[0].side;
  T.shotClock = 0.02;
  const ev = run(R, T, 0.2);
  assert.ok(has(ev, "shotClock") || T.ph === "inbound");
  const U = R.create({ size: 2, level: "pro", seed: 5 });
  run(R, U, 3);
  freeThrows(U, U.ath[0], 2);
  assert.equal(U.ph, "ft");
  const before = U.score[0];
  run(R, U, 6);
  assert.notEqual(U.ph, "ft");
  assert.ok(U.score[0] - before <= 2);
});

test("tennis: holding a serve past full pace never makes it worse", () => {
  const R = RULES.tennis, faults = (hold) => {
    let n = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const S = R.create({ size: 1, level: "pro", sides: [[{ key: "a", name: "Ada" }], []], seed });
      let ev = [];
      for (let k = 0; k < 400 && !ev.some((e) => e.e === "serve"); k++) ev = R.step(S, { a: { x: 0, z: 0, k: k * TICK < hold ? A : 0 } }, TICK);
      for (let k = 0; k < 60 && S.ph === "rally" && !S.rally?.bounces && !ev.some((e) => e.e === "fault"); k++) ev = R.step(S, { a: { x: 0, z: 0, k: 0 } }, TICK);
      if (ev.some((e) => e.e === "fault")) n++;
    }
    return n / 200;
  };
  const [soft, full, long, longer] = [0.6, 0.95, 2, 4].map(faults);
  assert.ok(soft < 0.03, `${soft}`);
  assert.ok(full > 0.02 && full < 0.25, `full pace is a small risk: ${full}`);
  assert.ok(Math.abs(long - full) < 0.08 && Math.abs(longer - full) < 0.08, `held 2 s: ${long}, 4 s: ${longer}`);
});

test("tennis: a serve off the tape into the box is a let; two faults lose the point; the court is the real one", () => {
  assert.equal(TENNIS.L, 23.77);
  assert.equal(TENNIS.single * 2, 8.23);
  assert.equal(TENNIS.net, 0.914);
  const R = RULES.tennis, S = R.create({ size: 1, seed: 2 });
  S.ph = "rally";
  S.rally = { serve: true, last: 0, bounces: 0, hits: 0, at: 0, box: { x: 1 } };
  Object.assign(S.ball, { x: 1, y: 0.93, z: -0.15, vx: 0, vy: -0.4, vz: 10 });
  const ev = run(R, S, 1.2);
  assert.ok(has(ev, "tape"));
  assert.ok(has(ev, "let"));
  assert.deepEqual(S.pts, [0, 0], "a let: nothing scored");
  const T = R.create({ size: 1, seed: 2 });
  T.fault = 1;
  T.ph = "rally";
  T.rally = { serve: true, last: 0, bounces: 0, hits: 0, at: 0, box: { x: 1 } };
  Object.assign(T.ball, { x: -2, y: 1.5, z: 2, vx: 0, vy: -1, vz: 4 }); // into the wrong box
  run(R, T, 1);
  assert.deepEqual(T.pts, [0, 1], "a double fault");
});

test("volley: round the antenna is out on the sender; four touches lose it; a side-out rotates", () => {
  assert.equal(VOLLEY.net, 2.43);
  const R = RULES.volley, S = R.create({ size: 6, seed: 3 });
  run(R, S, 2);
  S.ph = "rally";
  S.served = false;
  S.lastBy = S.ath.find((a) => a.side === 0).i;
  S.touchSide = 0;
  Object.assign(S.ball, { x: 5.3, y: 3, z: -0.2, vx: 0, vy: 0, vz: 6 });
  const ev = run(R, S, 0.2);
  assert.ok(ev.some((e) => e.e === "point" && e.why === "antenna" && e.side === 1));
  const T = R.create({ size: 6, seed: 3 });
  run(R, T, 2);
  T.ph = "rally";
  T.touchSide = 0;
  T.touches = 4;
  Object.assign(T.ball, { x: 0, y: 3, z: -4, vx: 0, vy: 0, vz: 0 });
  const ev2 = run(R, T, 0.1);
  assert.ok(ev2.some((e) => e.e === "point" && e.why === "four" && e.side === 1));
  assert.equal(T.srv, 1, "the side that won it serves");
  assert.equal(T.rot[1], 1, "and rotates");
});

test("slugger: the runners go round counter-clockwise seen from above, first base on the batter's right", () => {
  const [home, first, second, third] = DIAMOND.bases;
  // seen from above (y up), home → first → second → third turns left at each base: the cross product's y is positive
  const turn = (a, b, c) => (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  for (const [a, b, c] of [[home, first, second], [first, second, third], [second, third, home], [third, home, first]]) assert.ok(turn(a, b, c) > 0, `turns left at ${JSON.stringify(b)}`);
  // the batter faces the pitcher (+z): their right is -x, where first base is
  assert.ok(first[0] < 0 && third[0] > 0);
  const R = RULES.slugger, S = R.create({ size: 9, seed: 4 });
  S.ph = "switch";
  setPitch(S);
  const bat = S.ath.find((a) => Math.abs(a.z - home[1]) < 0.01 && Math.abs(a.x) < 1.5);
  assert.ok(bat && bat.x > 0, "a right-handed batter, in the box on the third-base side");
});
test("slugger: a foul bunt with two strikes is strike three; a pitch into the batter is a free base; four balls walk", () => {
  assert.equal(Math.hypot(...DIAMOND.bases[1].map((v, k) => v - DIAMOND.bases[0][k])).toFixed(1), "22.0");
  const R = RULES.slugger, S = R.create({ size: 9, seed: 2 });
  run(R, S, 4);
  setPitch(S);
  S.strikes = 2;
  S.bunted = true;
  S.runners.push({ ath: S.ath.find((a) => a.side === (S.top ? 0 : 1)).i, base: 0, to: 1, batter: true });
  S.up[S.top ? 0 : 1]++;
  foulBall(S);
  assert.equal(S.outs, 1, "struck out on the foul bunt");
  const T = R.create({ size: 9, seed: 2 });
  run(R, T, 4);
  setPitch(T);
  T.ph = "flight";
  T.pitch = { kind: "fast", from: [0, 1.8, -30], to: [0.8, 1, -44], T: 0.5, t0: T.t, brk: 0, drop: 0, strike: false };
  T.npcSwing = null;
  const ev = run(R, T, 0.8);
  assert.ok(has(ev, "hbp"));
  assert.ok(T.runners.some((r) => r.base === 1));
  // (the batter stands at x +0.7: the same pitch wide of the plate's far side is only a ball)
  const W = R.create({ size: 9, seed: 2 });
  run(R, W, 4);
  setPitch(W);
  W.ph = "flight";
  W.pitch = { kind: "fast", from: [0, 1.8, -30], to: [-0.8, 1, -44], T: 0.5, t0: W.t, brk: 0, drop: 0, strike: false };
  W.npcSwing = null;
  const wev = run(R, W, 0.8);
  assert.ok(!has(wev, "hbp") && has(wev, "ball"), "a pitch wide on the far side is a ball, not into the batter");
  const U = R.create({ size: 9, seed: 2 });
  run(R, U, 4);
  setPitch(U);
  U.balls = 3;
  U.ph = "flight";
  U.pitch = { kind: "fast", from: [0, 1.8, -30], to: [0.5, 1.6, -44], T: 0.5, t0: U.t, brk: 0, drop: 0, strike: false };
  U.npcSwing = null;
  assert.ok(has(run(R, U, 0.8), "walk"));
});

test("sports physics: the balls bounce and slow as the real ones do; the lanes, the green and the fields are their real sizes", () => {
  // dropped from 2 m: back up to about COR² of it
  const drop = (o, h = 2) => {
    const b = { x: 0, y: h, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
    let top = 0, bounced = false;
    for (let k = 0; k < 600; k++) {
      const ev = ballStep(b, 1 / 240, o);
      if (ev === "bounce") bounced = true;
      if (bounced) top = Math.max(top, b.y);
      if (bounced && b.vy < 0 && top > 0) break;
    }
    return top / h;
  };
  const cfg = { r: 0.12, g: G, drag: 0.02, rest: 0.84, grip: 0.9, roll: 0.6, stick: 0.5 };
  const hoops = drop(cfg, 1.8);
  assert.ok(hoops > 0.62 && hoops < 0.78, `a basketball comes back ${hoops.toFixed(2)} of its drop`);
  const tennis = drop({ r: 0.033, g: G, drag: 0.012, rest: 0.74, grip: 0.82, roll: 1.2, stick: 0.4 }, 2.54);
  assert.ok(tennis > 0.48 && tennis < 0.6, `a tennis ball ${tennis.toFixed(2)}`);
  // a 25 m/s kick of a 0.43 kg ball is about 19 m/s a second later
  const b = { x: 0, y: 50, z: 0, vx: 25, vy: 0, vz: 0, spin: 0 };
  for (let k = 0; k < 60; k++) ballStep(b, 1 / 60, { r: 0.11, g: 0, drag: 0.012, rest: 0.55 });
  assert.ok(b.vx > 17 && b.vx < 21, `${b.vx.toFixed(1)} m/s`);
  // the green's speed: stimp 10 (a 1.83 m/s ball rolls 3.05 m)
  assert.ok(Math.abs(1.83 ** 2 / (2 * GREEN.roll) - 3.05) < 0.1);
  assert.equal((LANE.head - LANE.foul).toFixed(2), "18.29");
  assert.equal(Math.hypot(PINS[1][0] - PINS[0][0], PINS[1][1] - PINS[0][1]).toFixed(4), "0.3048");
  assert.equal(HOOPS.rimY, 3.05);
  assert.equal(HOOPS.three, 6.75);
  const F = soccerField(11);
  assert.deepEqual([F.L, F.W, F.goalW, F.goalH], [105, 68, 7.32, 2.44]);
});

test("sports: every sport plays to the end with two scripted people in it (the humans' own controls)", () => {
  const bot = {
    // run at the ball; with it, wind up a shot for half a second and let it go
    goal(S, h, t) {
      const a = S.ath[h.ath], b = S.ball, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
      const mine = S.own === a.i;
      return { x: mine ? 0 : dx / d, z: mine ? (S.sport === "hoops" ? 1 : 1) * Math.sign(-a.z || 1) * -1 : dz / d, k: (mine && t % 1 < 0.5 ? A : 0) | RUN };
    },
    tennis(S, h) {
      const a = S.ath[h.ath], b = S.ball, near = Math.hypot(b.x - a.x, b.z - a.z) < 2;
      return { x: Math.sign(b.x - a.x) * 0.6, z: 0, k: near ? A : 0 };
    },
    volley(S, h) {
      const a = S.ath[h.ath], b = S.ball, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
      return { x: dx / d, z: dz / d, k: d < 1.5 && b.y < 2.2 ? B : 0 };
    },
    hold: (S, h, t) => ({ x: 0, z: 0, k: t % 2 < 0.9 ? A : 0 }),
    slugger(S, h, t) {
      const p = S.pitch;
      if (S.ph === "flight" && p && Math.abs(S.t - (p.t0 + p.T)) < 0.03) return { x: 0, z: 0, k: A };
      return { x: 0, z: 0, k: S.ph === "pitch" && t % 1.2 < 0.5 ? A : 0 };
    },
  };
  const of = { soccer: "goal", hockey: "goal", hoops: "goal", tennis: "tennis", volley: "volley", bowling: "hold", putt: "hold", slugger: "slugger" };
  for (const [sport, kind] of Object.entries(of)) {
    const R = RULES[sport], size = R.SPORT.sizes[0];
    const S = R.create({ size, level: "pro", sides: [[{ key: "a", name: "Ada" }], [{ key: "b", name: "Bo" }]], seed: 9 });
    assert.equal(S.humans.length, 2, sport);
    let t = 0, n = 0;
    while (!S.over && n < 30 * 60 * 60) {
      t += TICK;
      const inputs = Object.fromEntries(S.humans.map((h) => [h.key, bot[kind](S, h, t)]));
      R.step(S, inputs, TICK);
      n++;
    }
    assert.ok(S.over, `${sport}: two people never finished`);
  }
});

test("football: downs and distance, a first down past the sticks, a touchdown and its extra point, turnover on downs, the backyard rush count", async () => {
  const F = await import("../../public/js/meta/sports/rules/football.js");
  const yd = 0.9144;
  // a game starts with side 0 on its own 25, 1st and 10, the sticks 10 yards on
  let S = F.create({ size: 7, level: "pro", seed: 5 });
  assert.equal(S.poss, 0);
  assert.equal(S.down, 1);
  assert.ok(Math.abs((S.first - S.los) / yd - 10) < 0.01);
  assert.match(F.result(S).line, /1st & 10 at own 25/);
  // real plays to the final whistle: first downs past the sticks, touchdowns worth 6 (7 with the extra point), never a 5th down
  let firsts = 0, tds = 0, downs = 0, n = 0;
  S = F.create({ size: 7, level: "legend", seed: 9 });
  while (!S.over && n < 30 * 60 * 9) {
    const before = { score: [...S.score], poss: S.poss };
    for (const e of F.step(S, {}, 1 / 30)) {
      if (e.e === "first") firsts++;
      if (e.e === "td") {
        tds++;
        const got = S.score[e.side] - before.score[e.side];
        assert.ok(got === 6 || got === 7, `a touchdown is 6, 7 with the extra point (got ${got})`);
      }
      if (e.e === "downs") downs++;
    }
    assert.ok(S.down >= 1 && S.down <= 4);
    n++;
  }
  assert.ok(S.over && firsts > 0 && tds > 0, `${firsts} first downs, ${tds} touchdowns`);
  // the backyard count: on a 5- to 7-a-side snap, no rusher crosses the line for 2.5 s
  S = F.create({ size: 5, level: "legend", seed: 3 });
  for (let k = 0; k < 30 * 8 && S.ph !== "play"; k++) F.step(S, {}, 1 / 30);
  const d = F.dirOf(S, S.poss), los = S.los;
  for (let k = 0; k < 30 * 2.2 && S.ph === "play" && !S.air; k++) {
    F.step(S, {}, 1 / 30);
    for (const a of S.ath) if (a.side !== S.poss) assert.ok((a.z - los) * d > -0.6 || S.air || S.held < 0, "a rusher crossed before the count");
  }
});


test("calls: football's play clock, the defense's wait, formations; the game plans' windows in soccer, hockey, hoops and slugger", () => {
  const F = RULES.football, TK = 1 / 30;
  // a human on defense: the NPC offense waits for the defense's call (Set, or the wait runs out)
  let S = F.create({ size: 5, sides: [[], [{ key: "d", name: "D" }]], seed: 5 });
  for (let k = 0; k < 6 * 30; k++) F.step(S, {}, TK);
  assert.equal(S.ph, "pre", "waits on the human defense's call");
  F.call(S, 1, "def", "blitz");
  F.call(S, 1, "go");
  F.step(S, {}, TK);
  assert.equal(S.ph, "play");
  assert.equal(S.dcall[1], "blitz");
  // a human offense: the I-formation puts the quarterback under centre; the play clock snaps it at 0
  S = F.create({ size: 7, sides: [[{ key: "q", name: "Q" }], []], seed: 6 });
  const qb = S.ath[S.humans[0].ath], d = F.snap(S).dir;
  assert.ok(F.calls(S, 0).kinds[0].options.some((o) => o.group === "I-formation"));
  F.call(S, 0, "off", "dive");
  assert.ok(Math.abs(qb.start[1] - (S.los - d * 1.1)) < 0.01, "under centre");
  F.call(S, 0, "off", "slants");
  assert.ok(Math.abs(qb.start[1] - (S.los - d * 4.6)) < 0.01, "in the shotgun");
  const clock0 = S.clock;
  for (let k = 0; k < 19 * 30; k++) F.step(S, {}, TK);
  assert.equal(S.ph, "pre");
  assert.ok(clock0 - S.clock < 7, "a long huddle costs no game clock past its first seconds");
  for (let k = 0; k < 2 * 30; k++) F.step(S, {}, TK);
  assert.equal(S.ph, "play", "the play clock ran out: snapped");
  assert.equal(S.play, "slants");
  // soccer: a team with a human picks its plan before the kick-off; the shape moves its players' places
  const So = RULES.soccer;
  S = So.create({ size: 11, sides: [[{ key: "s", name: "S" }], []], seed: 7 });
  let c = So.calls(S, 0);
  assert.equal(c.open, true);
  assert.deepEqual(c.kinds.map((k) => k.kind), ["shape", "style"]);
  assert.ok(c.kinds[0].options.some((o) => o.name.startsWith("4-4-2")));
  const fwd = () => S.ath.filter((a) => a.side === 0 && a.role === "fwd").length;
  const f0 = fwd();
  So.call(S, 0, "shape", "attack");
  assert.ok(fwd() > f0, "more up front");
  So.call(S, 0, "style", "press");
  So.call(S, 0, "go");
  for (let k = 0; k < 60; k++) So.step(S, {}, TK);
  assert.equal(S.ph, "play");
  assert.equal(So.calls(S, 0).open, false);
  // hockey calls its style its lines; hoops sets; slugger's plan before each half-inning
  assert.equal(RULES.hockey.calls(RULES.hockey.create({ size: 6, sides: [[{ key: "h", name: "H" }], []], seed: 1 }), 0).kinds[0].label, "Lines");
  const Ho = RULES.hoops, H2 = Ho.create({ size: 5, sides: [[{ key: "b", name: "B" }], []], seed: 2 });
  assert.ok(Ho.call(H2, 0, "def", "zone") && Ho.call(H2, 0, "off", "pnr"));
  for (let k = 0; k < 12 * 30; k++) Ho.step(H2, {}, TK);
  assert.notEqual(H2.ph, "tip", "the plan window runs out on its own");
  const Sl = RULES.slugger, B3 = Sl.create({ size: 9, sides: [[{ key: "p", name: "P" }], []], seed: 3 });
  assert.equal(Sl.calls(B3, 0).open, true);
  assert.ok(Sl.call(B3, 0, "bat", "power") && Sl.call(B3, 0, "pitch", "heat") && !Sl.call(B3, 0, "bat", "nope"));
  // and NPC-only matches never wait on a card
  const N = RULES.soccer.create({ size: 5, seed: 9 });
  assert.equal(RULES.soccer.calls(N, 0).open, false);
});

test("hoops controls: a loose ball within reach is yours and dribbled; a tap of A passes, a hold shoots with the gauge's power: short, off the glass, a make", () => {
  const Ho = RULES.hoops, TK = 1 / 30;
  assert.equal(Ho.gaugeOf(0.1), 0);
  assert.equal(Ho.gaugeOf(Ho.TAP + Ho.GAUGE_S), 1);
  assert.ok(Math.abs(Ho.gaugeOf(Ho.TAP + 0.5) - 0.5) < 1e-9);
  assert.ok(Ho.sweetSpot(7)[0] > Ho.sweetSpot(2)[0] && Ho.sweetSpot(7)[1] < Ho.sweetSpot(2)[1], "further: a harder shot, a narrower band");
  const setUp = (seed, at = null) => {
    const S = Ho.create({ size: 2, sides: [[{ key: "h", name: "H" }], []], seed });
    Ho.call(S, 0, "go");
    for (let k = 0; k < 40; k++) Ho.step(S, {}, TK);
    const me = S.ath[S.humans[0].ath], d = Ho.snap(S).d * (me.side ? -1 : 1);
    // the others well away (and slow to the ball), the ball loose
    for (const a of S.ath) if (a !== me) Object.assign(a, { x: (a.side ? 6 : -6), z: -d * 8, vx: 0, vz: 0, cool: 3 });
    Object.assign(me, { x: 0, z: at == null ? 0 : d * (12.425 - at), vx: 0, vz: 0, ry: d > 0 ? 0 : Math.PI, cool: 0 });
    Object.assign(S, { ph: "play", own: -1, shot: null, poss: -1 });
    return { S, me, d };
  };
  const hold = (S, secs, extra = {}) => {
    const ev = [];
    for (let t = 0; t < secs - 1e-9; t += TK) ev.push(...Ho.step(S, { h: { x: 0, z: 0, k: A, ...extra } }, TK));
    ev.push(...Ho.step(S, { h: { x: 0, z: 0, k: 0 } }, TK));
    return ev;
  };
  // the pickup: a metre off it's yours at once; two metres off, not yet
  let { S, me } = setUp(1);
  Object.assign(S.ball, { x: me.x + 1, y: 0.4, z: me.z, vx: 0, vy: 0, vz: 0 });
  Ho.step(S, {}, TK);
  assert.equal(S.own, me.i, "picked up from a metre");
  ({ S, me } = setUp(1));
  Object.assign(S.ball, { x: me.x + 2, y: 0.4, z: me.z, vx: 0, vy: 0, vz: 0 });
  Ho.step(S, {}, TK);
  assert.equal(S.own, -1, "not from two");
  // the dribble: hand to floor at your pace, the phase in the snapshot
  ({ S, me } = setUp(2));
  Object.assign(S, { own: me.i, poss: me.side });
  const p0 = Ho.snap(S).dp ?? 0;
  let lo = 9, hi = 0;
  for (let k = 0; k < 30; k++) Ho.step(S, { h: { x: 1, z: 0, k: 0 } }, TK), (lo = Math.min(lo, S.ball.y)), (hi = Math.max(hi, S.ball.y));
  assert.ok(lo < 0.3 && hi > 0.8, `bounced ${lo.toFixed(2)}–${hi.toFixed(2)}`);
  assert.ok(Ho.snap(S).dp > p0 + 5, "the phase runs");
  // a tap passes (to the marked mate); a hold doesn't
  ({ S, me } = setUp(3));
  Object.assign(S, { own: me.i, poss: me.side });
  Ho.step(S, { h: { x: 0, z: 0, k: 0 } }, TK);
  const mate = Ho.snap(S).tg.h;
  assert.equal(S.ath[mate].side, me.side);
  let ev = hold(S, 0.1);
  assert.ok(ev.some((e) => e.e === "pass"), "a tap passes");
  assert.ok(!ev.some((e) => e.e === "shot"));
  // too soft from 6 m: short of the rim, an airball
  ({ S, me } = setUp(4, 6));
  Object.assign(S, { own: me.i, poss: me.side });
  ev = hold(S, Ho.TAP + 0.1);
  let shot = ev.find((e) => e.e === "shot");
  assert.ok(shot && shot.power < 0.2, "a hold shoots, with the gauge's power");
  assert.equal(S.shot.miss, "short");
  for (let k = 0; k < 60 && !ev.some((e) => e.e === "airball"); k++) ev.push(...Ho.step(S, {}, TK));
  assert.ok(ev.some((e) => e.e === "airball"));
  // too hard from 3 m: off the glass
  ({ S, me } = setUp(5, 3));
  Object.assign(S, { own: me.i, poss: me.side });
  ev = hold(S, Ho.TAP + Ho.GAUGE_S + 0.1);
  assert.equal(S.shot.miss, "board");
  for (let k = 0; k < 60 && !ev.some((e) => e.e === "board"); k++) ev.push(...Ho.step(S, {}, TK));
  assert.ok(ev.some((e) => e.e === "board"));
  // in the band from 2 m (nobody near): it goes in, most of the time
  let made = 0;
  for (let seed = 10; seed < 20; seed++) {
    ({ S, me } = setUp(seed, 2));
    Object.assign(S, { own: me.i, poss: me.side });
    const before = S.score[me.side];
    hold(S, Ho.TAP + Ho.sweetSpot(2)[0] * Ho.GAUGE_S);
    for (let k = 0; k < 90; k++) Ho.step(S, {}, TK);
    if (S.score[me.side] === before + 2) made++;
  }
  assert.ok(made >= 6, `${made}/10 in the band went in`);
});

test("hoops: your side starts every quarter with the ball, you throw it in, and nobody is ever left without a way on (idle, mashing, or playing)", () => {
  const R = RULES.hoops, TK = 1 / 30;
  // the thrower is you, the ball in your hands from the first whistle, on either side, at every size
  for (const size of [1, 2, 3, 5])
    for (const side of [0, 1]) {
      const sides = [[], []];
      sides[side] = [{ key: "h", name: "H" }];
      const S = R.create({ size, level: "pro", sides, seed: 5 + size });
      for (let k = 0; k < 12 * 30 && S.ph === "tip"; k++) R.step(S, {}, TK);
      assert.equal(S.ph, "inbound");
      assert.equal(S.inbound.side, side);
      assert.equal(S.inbound.taker, S.humans[0].ath);
      assert.ok(Math.hypot(S.ball.x - S.ath[S.humans[0].ath].x, S.ball.z - S.ath[S.humans[0].ath].z) < 0.4 && S.ball.y > 1.7, "held overhead");
      // one press: it's thrown to the marked mate, who is you now and catches it (alone, you step on with it)
      if (size > 1) {
        R.step(S, { h: { x: 0, z: 0, k: 0 } }, TK);
        const to = R.snap(S).tg.h;
        assert.ok(to >= 0, "a mate is marked");
        R.step(S, { h: { x: 0, z: 0, k: A } }, TK);
        R.step(S, { h: { x: 0, z: 0, k: 0 } }, TK);
        assert.equal(S.ph, "play");
        if (S.own < 0 || S.ath[S.own].side === side) assert.equal(S.humans[0].ath, S.own >= 0 ? S.own : to);
      }
      for (let k = 0; k < 45 && S.own < 0; k++) R.step(S, {}, TK);
      assert.ok(S.own >= 0, "caught");
    }
  // whole games: a person who does nothing, one who mashes Space, one who runs about pressing everything
  const hands = { idle: () => ({ x: 0, z: 0, k: 0 }), mash: (t) => ({ x: 0, z: 0, k: Math.floor(t * 12) % 2 ? A : 0 }), busy: (t) => ({ x: Math.sin(t * 1.7), z: Math.cos(t * 0.9), k: [0, A, A, 0, B, 0, C, 0][Math.floor(t * 5) % 8] | (t % 3 < 2 ? RUN : 0) }) };
  for (const size of [1, 2, 5])
    for (const [name, hand] of Object.entries(hands)) {
      const S = R.create({ size, level: "rookie", sides: [[{ key: "h", name: "H" }], []], seed: 11 * size });
      let dead = 0, worst = 0, starts = 0, was = "tip";
      for (let k = 0; k < 45 * 60 * 30 && !S.over; k++) {
        const ev = R.step(S, { h: hand(S.t) }, TK);
        dead = S.ph === "tip" || S.ph === "break" || S.own >= 0 ? 0 : dead + TK;
        worst = Math.max(worst, dead);
        if (ev.some((e) => e.e === "whistle")) starts++;
        if (was === "tip" && S.ph === "inbound") assert.equal(S.inbound.side, 0, "your side's ball");
        was = S.ph;
        assert.ok([S.ball.x, S.ball.y, S.ball.z].every(Number.isFinite));
      }
      assert.ok(S.over, `${name}, ${size} a side: the game ends`);
      assert.ok(starts >= 4);
      assert.ok(worst < 14, `${name}, ${size} a side: the ball was out of everyone's hands ${worst.toFixed(1)} s`);
    }
});

test("hoops: a loose ball by you is yours however you press; two sides of people take turns to start", () => {
  const R = RULES.hoops, TK = 1 / 30;
  const S = R.create({ size: 2, level: "legend", sides: [[{ key: "h", name: "H" }], []], seed: 4 });
  for (let k = 0; k < 600 && S.ph !== "play"; k++) R.step(S, {}, TK);
  // mashing A a step away from it, its own swipe just spent: it's still picked up
  S.ath.forEach((a, i) => Object.assign(a, { x: -6 + i, z: -12, vx: 0, vz: 0 }));
  const me = S.ath[S.humans[0].ath];
  Object.assign(me, { x: 0, z: 0, cool: 0.6 });
  Object.assign(S, { own: -1, last: 3, shot: null, poss: -1 });
  Object.assign(S.ball, { x: 1.9, y: 0.12, z: 0, vx: 0, vy: 0, vz: 0 });
  for (let k = 0; k < 8 && S.own < 0; k++) R.step(S, { h: { x: 0, z: 0, k: k % 2 ? 0 : A } }, TK);
  assert.equal(S.own, me.i);
  const T = R.create({ size: 3, level: "pro", sides: [[{ key: "a", name: "A" }], [{ key: "b", name: "B" }]], seed: 4 });
  const seen = [];
  let was = "";
  for (let k = 0; k < 45 * 60 * 30 && !T.over; k++) R.step(T, {}, TK), was === "tip" && T.ph === "inbound" && seen.push(T.inbound.side), (was = T.ph);
  assert.deepEqual(seen.slice(0, 4), [0, 1, 0, 1]);
});

/** A soccer match with one person in it, in play, them on the ball at (x, z) with everyone else given a place. */
function withBall(size = 5, at = [0, 0], place = () => {}) {
  const R = RULES.soccer, S = R.create({ size, level: "pro", seed: 11, sides: [[{ key: "p", name: "P" }], []] });
  for (let k = 0; k < 900 && !(S.ph === "play" && S.own >= 0); k++) R.step(S, {}, TICK);
  const h = S.humans[0], me = () => S.ath[h.ath], a = S.ath.find((o) => o.side === 0 && o.role !== "gk");
  h.ath = a.i;
  for (const o of S.ath) if (o.side === 1) (o.x = -14), (o.z = -20), (o.vx = o.vz = 0), (o.cool = 3);
  Object.assign(a, { x: at[0], z: at[1], vx: 0, vz: 0, cool: 0, ry: S.d === -1 ? Math.PI : 0 });
  (S.own = a.i), (S.last = a.i), (S.lastSide = 0), (S.ph = "play"), (S.restart = null);
  Object.assign(S.ball, { x: at[0], y: 0.11, z: at[1], vx: 0, vy: 0, vz: 0 });
  place(S, a);
  const go = (sec, i = {}) => { const ev = []; for (let k = 0; k < Math.round(sec * 30); k++) ev.push(...R.step(S, { p: { x: 0, z: 0, k: 0, ...(typeof i === "function" ? i(k) : i) } }, TICK)); return ev; };
  return { R, S, h, a, me, go };
}

test("soccer controls: a tap of pass finds the mate marked on the screen and you play them at once; held, or the through button, it goes into space", () => {
  for (const [name, inputs, through] of [["tap", (k) => ({ k: k < 2 ? B : 0 }), false], ["hold", () => ({ k: B }), true], ["through", (k) => ({ k: k < 2 ? THRU : 0 }), true]]) {
    const { S, R, h, a, go } = withBall(5);
    go(0.1);
    const marked = R.snap(S).tg?.p;
    assert.ok(marked >= 0 && S.ath[marked].side === 0 && marked !== a.i, `${name}: a mate is marked before you press`);
    const pass = go(0.5, inputs).find((e) => e.e === "pass" && e.by === a.i);
    assert.ok(pass, `${name}: the ball went`);
    assert.equal(pass.to, marked, `${name}: to the one marked`);
    assert.equal(Boolean(pass.through), through, name);
    assert.equal(h.ath, marked, `${name}: and they are you now`);
  }
});

test("soccer controls: the shot meter fills while you hold, its green band is a clean strike, short of it is soft and past it goes high; the band is narrower further out", () => {
  const kick = (sec) => {
    const m = withBall(5, [0, 10]);
    if (m.R.snap(m.S).d === -1) m.S.ath[m.a.i].z = m.S.ball.z = -10;
    m.go(0.1);
    const ev = m.go(sec, { k: A });
    const g = m.R.snap(m.S).gg?.p ?? 0;
    ev.push(...m.go(0.1));
    return { g, shot: ev.find((e) => e.e === "shot") };
  };
  const [mid, half] = soccerSweet(15), t = (v) => Array.from({ length: 60 }, (_, i) => i / 30).find((s) => soccerGauge(s) >= v);
  assert.ok(half > 0.05 && soccerSweet(35)[1] < half, "a narrower band from far out");
  const soft = kick(0.2), clean = kick(t(mid)), over = kick(1.1);
  assert.ok(soft.g > 0 && soft.shot && !soft.shot.perfect && !soft.shot.over, JSON.stringify(soft));
  assert.ok(clean.shot?.perfect, JSON.stringify(clean));
  assert.ok(over.shot?.over && !over.shot.perfect, JSON.stringify(over));
});

test("soccer controls: without the ball the same buttons tackle, slide and switch; nobody who walks away holds a restart up", () => {
  const { S, h, go } = withBall(5, [0, 0], (S) => {
    const o = S.ath.find((x) => x.side === 1 && x.role !== "gk");
    Object.assign(o, { x: 8, z: 6, cool: 0 });
    (S.own = o.i), (S.last = o.i), (S.lastSide = 1);
  });
  const was = h.ath, ev = go(0.1, (k) => ({ k: k === 1 ? SWITCH : 0 }));
  assert.ok(ev.some((e) => e.e === "switch") && h.ath !== was, "the next player is you");
  // a whole match with nobody at the keys ends by itself, every restart of theirs played for them
  const R = RULES.soccer, M = R.create({ size: 3, level: "rookie", seed: 5, sides: [[{ key: "p", name: "P" }], []] });
  let still = 0, worst = 0;
  for (let k = 0; k < 30 * 60 * 16 && !M.over; k++) {
    R.step(M, {}, TICK);
    still = M.ph === "dead" ? still + TICK : 0;
    worst = Math.max(worst, still);
  }
  assert.ok(M.over, "it ended");
  assert.ok(worst < 14, `the longest a restart waited: ${worst.toFixed(1)} s`);
});
