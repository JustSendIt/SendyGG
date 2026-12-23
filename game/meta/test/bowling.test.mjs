// Send Bowling (public/js/meta/sports/rules/bowling.js): the real scorecard (a perfect 300, all spares, the tenth's
// bonus balls, X / - F, a split ringed), splits the USBC way, fouls (nothing counts, the pins set back), the power meter
// (its fill, its band, past full a foul) and the ball's speed from it, and the bowler on the approach: W and S do nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as B from "../../public/js/meta/sports/rules/bowling.js";
import { A, B as B_, C } from "../../public/js/meta/sports/core.js";
import { RULES } from "../../public/js/meta/sports/rules/index.js";
import { resolve } from "../../public/js/meta/bindings.js";

const TICK = 1 / 30;
const marks = (rolls, fl) => B.scorecard(rolls, fl).frames.map((f) => f.box.map((b) => (b.split ? `(${b.t})` : b.t)).join(""));
const totals = (rolls, fl) => B.scorecard(rolls, fl).frames.map((f) => f.total);

test("bowling scorecard: a perfect 300, all spares, the tenth's bonus balls, X / - F, the running total", () => {
  // twelve strikes: X in each frame's second box, three in the tenth, 30 a frame
  assert.deepEqual(marks(Array(12).fill(10)), [..."XXXXXXXXX"].map(() => "X").concat("XXX"));
  assert.deepEqual(totals(Array(12).fill(10)), [30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
  assert.equal(B.scorecard(Array(12).fill(10)).total, 300);
  // all spares (5 and 5, a 5 for the tenth's bonus ball): 15 a frame, 150
  assert.deepEqual(marks(Array(21).fill(5)), [...Array(9).fill("5/"), "5/5"]);
  assert.equal(B.scorecard(Array(21).fill(5)).total, 150);
  // a game with everything: an open, a strike's bonus, a spare's, a miss (-), the tenth's strike then a spare
  const g = [7, 2, 10, 9, 1, 0, 10, 8, 0, 10, 10, 10, 3, 6, 10, 7, 3];
  assert.deepEqual(marks(g), ["72", "X", "9/", "-/", "8-", "X", "X", "X", "36", "X7/"]);
  assert.deepEqual(totals(g), [9, 29, 39, 57, 65, 95, 118, 137, 146, 166]);
  // the tenth: a spare earns one more ball, a strike two, an open frame none
  assert.deepEqual(marks([...Array(18).fill(0), 7, 3, 10]).at(-1), "7/X");
  assert.equal(B.scorecard([...Array(18).fill(0), 7, 3, 10]).total, 20);
  assert.deepEqual(marks([...Array(18).fill(0), 10, 10, 4]).at(-1), "XX4");
  assert.equal(B.scorecard([...Array(18).fill(0), 10, 10, 4]).total, 24);
  assert.deepEqual(marks([...Array(18).fill(0), 10, 4, 6]).at(-1), "X4/");
  assert.deepEqual(marks([...Array(18).fill(0), 6, 2]).at(-1), "62");
  // a bonus not yet bowled leaves the total blank
  assert.deepEqual(totals([10, 10]), Array(10).fill(null));
  assert.deepEqual(totals([7, 3]), Array(10).fill(null));
  assert.deepEqual(totals([7, 3, 4]).slice(0, 2), [14, null]);
});

test("bowling splits, the USBC way: the head pin down and a pin down between the ones left", () => {
  const up = (...ks) => Array.from({ length: 10 }, (_, k) => ks.includes(k + 1));
  for (const s of [[7, 10], [5, 6], [4, 5], [2, 7], [3, 10], [4, 6, 7, 10], [2, 8], [8, 10]]) assert.equal(B.isSplit(up(...s)), true, `${s.join("-")} is a split`);
  for (const s of [[1, 2, 4, 7], [4, 7], [6, 10], [7], [4, 7, 8], [2, 4, 5, 8], [3, 5, 6, 9]]) assert.equal(B.isSplit(up(...s)), false, `${s.join("-")} isn't`);
  // in a game: the first ball leaves the bedposts: its count ringed on the card, a "split" said
  const S = B.create({ size: 1, seed: 3 }), who = S.order[S.turn];
  const ev = rollOut(S, (p, k) => (k === 6 || k === 9 ? 0 : 2));
  assert.deepEqual(S.rolls[who], [8]);
  assert.ok(S.fl[who][0] & B.SPLIT);
  assert.ok(ev.some((e) => e.e === "split" && e.left === "7-10"));
  assert.equal(marks(S.rolls[who], S.fl[who])[0], "(8)");
  // a second ball's leave is never a split
  rollOut(S, (p, k) => (k === 6 ? 2 : p.st));
  assert.equal(S.fl[who][1] & B.SPLIT, 0);
});

test("bowling fouls: over the line the ball counts nothing and its pins go back; a full rack's next ball can spare (F/)", () => {
  const S = B.create({ size: 1, seed: 5 }), who = S.order[S.turn];
  // a foul on the first ball that took all ten: 0, F, and the ten stand again for the second
  rollOut(S, () => 2, true);
  assert.deepEqual(S.rolls[who], [0]);
  assert.ok(S.fl[who][0] & B.FOUL);
  assert.equal(S.pins.filter((p) => p.st === 0 && !p.gone).length, 10, "the pins are set back as they stood");
  rollOut(S, () => 2);
  assert.deepEqual(marks(S.rolls[who], S.fl[who])[0], "F/");
  // a foul on a second ball: 0 for it, the frame over
  const T = B.create({ size: 1, seed: 6 }), t = T.order[T.turn];
  rollOut(T, (p, k) => (k < 3 ? 2 : 0)); // (1, 2 and 3 down: 4 to 10 stand together, no split)
  rollOut(T, () => 2, true);
  assert.deepEqual(T.rolls[t], [3, 0]);
  assert.deepEqual(marks(T.rolls[t], T.fl[t])[0], "3F");
  // a human who holds on past full slides over the line: a foul, taken at once
  const H = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 2 }), me = H.ath.find((a) => a.human);
  untilMyBall(H, me);
  let ev = [];
  for (let k = 0; k < Math.ceil((B.METER.fill + B.METER.over) / TICK) + 2 && H.ph === "aim"; k++) ev = B.step(H, { me: { x: 0, z: 0, k: A } }, TICK);
  assert.equal(H.ph, "step");
  assert.equal(H.rel.foul, true);
  while (H.ph === "step") ev = ev.concat(B.step(H, {}, TICK));
  assert.ok(ev.some((e) => e.e === "foul"), "the foul's said as the ball goes");
  assert.ok(me.z > B.LANE.foul, "the slide ends over the line");
  // let go just as the page's meter reached the line (its measure a little ahead of the server's ticks): a foul too
  const L = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 7 }), m2 = L.ath.find((a) => a.human);
  untilMyBall(L, m2);
  const edge = B.METER.fill + B.METER.over;
  for (let k = 0; k < Math.floor((edge - 0.15) / TICK); k++) B.step(L, { me: { x: 0, z: 0, k: A } }, TICK);
  assert.equal(L.ph, "aim");
  B.step(L, { me: { x: 0, z: 0, k: 0, ha: edge + 0.02 } }, TICK);
  assert.equal(L.ph, "step");
  assert.equal(L.rel.foul, true);
});

test("bowling power: the meter fills to full, its band is the clean release, held past full it's a foul; the ball's speed comes from it", () => {
  assert.deepEqual(B.meterOf(0), { v: 0, zone: "soft" });
  assert.equal(B.meterOf(B.METER.fill).v, 1);
  assert.equal(B.meterOf(B.METER.fill * (B.METER.band[0] + B.METER.band[1]) * 0.5).zone, "band");
  assert.equal(B.meterOf(B.METER.fill + 0.1).zone, "hard");
  assert.equal(B.meterOf(B.METER.fill + B.METER.over).zone, "foul");
  // power to speed: a gentle roll to a cannon, always faster for more power (about 14 to 21 mph)
  let last = 0;
  for (let p = 0; p <= 1.0001; p += 0.05) assert.ok(B.speedOf(p) > last), (last = B.speedOf(p));
  assert.ok(Math.abs(B.speedOf(0) * B.MPH - 13.9) < 0.2 && Math.abs(B.speedOf(1) * B.MPH - 21) < 0.2);
  assert.equal(B.scatterOf((B.METER.band[0] + B.METER.band[1]) / 2), 1, "the band: a clean release");
  assert.ok(B.scatterOf(0.3) > 2 && B.scatterOf(1) > 1, "out of it, wilder");
  // a human's hold: let go at h s and the ball leaves at speedOf(meterOf(h).v)
  for (const h of [0.4, 0.85, 1.05]) {
    const S = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 9 }), me = S.ath.find((a) => a.human);
    untilMyBall(S, me);
    for (let k = 0; k < Math.round(h / TICK); k++) B.step(S, { me: { x: 0, z: 0, k: A } }, TICK);
    let ev = B.step(S, { me: { x: 0, z: 0, k: 0, ha: h } }, TICK);
    assert.equal(S.ph, "step", "let go: the steps to the line");
    for (let k = 0; k < 60 && !ev.some((e) => e.e === "bowl"); k++) ev = B.step(S, {}, TICK);
    const bowl = ev.find((e) => e.e === "bowl"), want = B.speedOf(B.meterOf(h).v);
    assert.ok(bowl && Math.abs(bowl.speed - want) < 0.3, `held ${h} s: ${bowl?.speed} m/s, want about ${want.toFixed(2)}`);
    assert.ok(Math.abs(bowl.power - B.meterOf(h).v) < 0.02);
  }
});

test("bowling: you stand on the approach behind the foul line; W and S (the stick's up and down) do nothing, left and right line you up", () => {
  const S = B.create({ size: 2, sides: [[{ key: "me", name: "Me" }], []], seed: 4 }), me = S.ath.find((a) => a.human);
  untilMyBall(S, me);
  assert.equal(me.z, B.STANCE);
  assert.ok(B.STANCE < B.LANE.foul - 3 && B.STANCE > B.LANE.foul - 4.6, "on the approach, at its 12-ft dots");
  const x0 = S.aim.x, a0 = S.aim.ang;
  for (let k = 0; k < 60; k++) B.step(S, { me: { x: 0, z: k % 2 ? 1 : -1, k: 0 } }, TICK);
  assert.equal(me.z, B.STANCE, "W and S don't walk you up or down the lane");
  assert.equal(S.aim.x, x0);
  assert.equal(S.aim.ang, a0);
  assert.equal(S.ph, "aim");
  for (let k = 0; k < 15; k++) B.step(S, { me: { x: 1, z: 0, k: 0 } }, TICK);
  assert.ok(S.aim.x > x0 && me.x === S.aim.x, "right lines you up to the right");
  // the others wait by the settee, behind the camera
  for (const a of S.ath) if (a !== me) assert.ok(a.z < B.STANCE - 3);
  // the page's controls: bowling binds no W, S, up or down, and its stick reads left and right only
  const ins = new Set(resolve("bowling").map((r) => r.input));
  for (const k of ["KeyW", "KeyS", "ArrowUp", "ArrowDown"]) assert.ok(!ins.has(k), `${k} does nothing in bowling`);
  const page = fs.readFileSync(new URL("../../public/js/sports/main.js", import.meta.url), "utf8");
  assert.match(page, /let my = SPORT === "bowling" \? 0 :/);
  assert.match(page, /my -= SPORT === "bowling" \? 0 : pad\.axes\[1\]/);
  assert.match(page, /dy = SPORT === "bowling" \? 0 :/);
});

test("bowling aim: Q turns it left and E right (a tap a fine step, held it keeps turning); the keys, hints and buttons say so", () => {
  const S = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 11 }), me = S.ath.find((a) => a.human);
  untilMyBall(S, me);
  const go = (k, n) => { for (let i = 0; i < n; i++) B.step(S, { me: { x: 0, z: 0, k } }, TICK); B.step(S, { me: { x: 0, z: 0, k: 0 } }, TICK); };
  const a0 = S.aim.ang;
  go(C, 1); // a tap of Q
  assert.ok(Math.abs(S.aim.ang - (a0 + B.AIM.step)) < 1e-9, "Q: a fine step left");
  go(B_, 1); // a tap of E
  assert.ok(Math.abs(S.aim.ang - a0) < 1e-9, "E: back again");
  go(C, 30); // Q held a second: keeps turning
  assert.ok(S.aim.ang > a0 + B.AIM.step + B.AIM.rate * 0.6, `held, it turns on (${S.aim.ang})`);
  go(B_, 150); // E held five seconds: all the way right, and no further
  assert.equal(S.aim.ang, -B.AIM.max);
  assert.equal(S.ph, "aim");
  // +ang rolls the ball to +x (the bowler's left, as the camera looks down +z): the ball goes where the line points
  S.aim.ang = 0.04;
  holdAndLetGo(S, 0.85);
  for (let k = 0; k < 60 && S.ph !== "roll"; k++) B.step(S, {}, TICK);
  assert.ok(S.ball.vx > 0, "aimed left, it rolls left");
  // the controls: Q aims left, E right, on keys, pad and phone; the hints put Q first, the phone's buttons ◀ then ▶
  const rows = resolve("bowling"), does = (k) => rows.find((r) => r.input === k)?.does;
  for (const k of ["KeyQ", "KeyK", "Pad:B", "Touch:C"]) assert.match(does(k), /^aim left/);
  for (const k of ["KeyE", "KeyJ", "Pad:X", "Touch:B"]) assert.match(does(k), /^aim right/);
  assert.match(B.SPORT.help.C, /^Aim left/);
  assert.match(B.SPORT.help.B, /^Aim right/);
  const page = fs.readFileSync(new URL("../../public/js/sports/main.js", import.meta.url), "utf8");
  assert.match(page, /B: "Aim right", C: "Aim left"/);
  assert.match(page, /SPORT === "bowling" \? \[el\.pad\.C, el\.pad\.B\]/);
  assert.match(page, /SPORT === "bowling" \? \[chip\("C", a\.C\), chip\("B", a\.B\)\]/);
});

test("bowling: aiming never rolls the ball; only a real release of the meter does (a tap, or a let-go never pressed, is nothing)", () => {
  const S = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 12 }), me = S.ath.find((a) => a.human);
  untilMyBall(S, me);
  let ev = [];
  // ten seconds of lining up, aiming, W and S, every button but A, in every mix
  for (let k = 0; k < 300; k++) ev = ev.concat(B.step(S, { me: { x: Math.sin(k / 7), z: Math.cos(k / 5), k: [0, B_, C, B_ | C, 8][k % 5] } }, TICK));
  assert.equal(S.ph, "aim");
  assert.ok(!ev.some((e) => e.e === "bowl"), "no ball rolled");
  // a stray tap of A (shorter than the meter's least): nothing
  for (const n of [1, 2, 3]) {
    for (let k = 0; k < n; k++) B.step(S, { me: { x: 0, z: 0, k: A } }, TICK);
    B.step(S, { me: { x: 0, z: 0, k: 0, ha: n * TICK } }, TICK);
    assert.equal(S.ph, "aim", `a tap of ${n} tick(s) doesn't bowl`);
  }
  // a let-go the server never saw pressed (a page saying "I held it"): nothing
  B.step(S, { me: { x: 0, z: 0, k: 0, ha: 0.8 } }, TICK);
  assert.equal(S.ph, "aim");
  // a real hold and let-go: that bowls
  holdAndLetGo(S, 0.8);
  assert.equal(S.ph, "step");
});

test("bowling's shot clock: shown (in the snapshot) only while a person's ball waits, counting down; at 0 bowled for them; no other sport has one", () => {
  const S = B.create({ size: 1, sides: [[{ key: "me", name: "Me" }], []], seed: 13 }), me = S.ath.find((a) => a.human);
  // an NPC's ball: no clock
  for (let k = 0; k < 30 * 600 && !(S.ph === "aim" && !S.ath[S.order[S.turn]].human && S.timer <= 0); k++) B.step(S, {}, TICK);
  if (S.ph === "aim" && !S.ath[S.order[S.turn]].human) assert.equal(B.snap(S).clk, null);
  untilMyBall(S, me);
  const c0 = B.snap(S).clk;
  assert.ok(c0 > B.CLOCK - 1 && c0 <= B.CLOCK, `full at the start (${c0})`);
  for (let k = 0; k < 30 * 10; k++) B.step(S, { me: { x: 0, z: 0, k: k % 9 ? 0 : C } }, TICK);
  const c1 = B.snap(S).clk;
  assert.ok(Math.abs(c1 - (B.CLOCK - 10)) < 0.3, `aiming doesn't stop it (${c1})`);
  let ev = [];
  for (let k = 0; k < 30 * (B.CLOCK - 9) && S.ph === "aim"; k++) ev = ev.concat(B.step(S, { me: { x: 0, z: 0, k: 0 } }, TICK));
  assert.equal(S.ph, "step");
  assert.ok(ev.some((e) => e.e === "clock" && e.by === me.i), "at 0: \"Time!\"");
  assert.equal(S.rel.power, B.CLOCK_POWER);
  assert.equal(B.snap(S).clk, null, "and no clock while the ball's away");
  // no other sport sends a clock, so the page shows none there; the page shows bowling's only from the snapshot
  for (const [id, R] of Object.entries(RULES)) if (id !== "bowling") assert.equal(R.snap(R.create({ size: 1, seed: 1 })).clk, undefined, id);
  const page = fs.readFileSync(new URL("../../public/js/sports/main.js", import.meta.url), "utf8");
  assert.match(page, /el\.clock = SPORT === "bowling" \?/);
  assert.match(page, /bowlReady\(s\) && s\.clk != null/);
  const css = fs.readFileSync(new URL("../../public/css/sports.css", import.meta.url), "utf8");
  assert.match(css, /\.sp-shotclock\.urgent/);
  assert.match(css, /^\.sp-clock \{ font-weight/m, "the call card's own clock keeps its style");
});

/** Holds A `s` seconds and lets go (the page's own measure sent with it). */
function holdAndLetGo(S, s) {
  for (let k = 0; k < Math.round(s / TICK); k++) B.step(S, { me: { x: 0, z: 0, k: A } }, TICK);
  B.step(S, { me: { x: 0, z: 0, k: 0, ha: s } }, TICK);
}
/** Steps the match until it's `me`'s ball and they can bowl. */
function untilMyBall(S, me) {
  for (let k = 0; k < 30 * 600 && !(S.ph === "aim" && S.ath[S.order[S.turn]] === me && S.timer <= 0); k++) B.step(S, {}, TICK);
  assert.ok(S.ph === "aim" && S.ath[S.order[S.turn]] === me, "never my ball");
}
/** One ball as if bowled: the pins left as `st(pin, k)` says (0 up, 2 down), a foul or not; then the count. */
function rollOut(S, st, foul = false) {
  S.rel = { power: 0.8, spin: 0, foul, by: S.order[S.turn] };
  S.pins.forEach((p, k) => {
    if (p.gone) return;
    const v = st(p, k);
    if (v !== 0) (p.st = 2), (p.lie = true);
  });
  S.ph = "count";
  S.timer = 0;
  return B.step(S, {}, TICK);
}
