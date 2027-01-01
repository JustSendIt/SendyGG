// Send Slugger's baseball (rules/diamond.js, batball.js, slugger.js and the page's camera and words): the field's real
// measures, nine in the field and the batting side where a real one is, the pitch and its power meter, the bat on the
// ball, and the innings (nobody lost off the bases, no run on a third out made by force).
import test from "node:test";
import assert from "node:assert/strict";
import * as D from "../../public/js/meta/sports/rules/diamond.js";
import * as B from "../../public/js/meta/sports/rules/batball.js";
import * as R from "../../public/js/meta/sports/rules/slugger.js";
import { bowlDist, inPorch, STADIUMS, standsAt } from "../../public/js/meta/sports/stadiums.js";
import { goOf } from "../sports-rewind.mjs";

const ft = (m) => m / D.FT, near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a.toFixed(2)}, not ${b}`), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), DT = 1 / 30;
const you = [{ key: "me", name: "Me" }];
/** A game's steps till `when`, each step's events to `see`. */
function till(S, when, { inputs = {}, see = () => {}, s = 60 } = {}) {
  for (let k = 0; k < s * 30 && !when(S); k++) for (const e of R.step(S, typeof inputs === "function" ? inputs(S) : inputs, DT)) see(e, S);
  return when(S);
}

test("baseball's field: bases, rubber, mound, boxes, lane, circles and fences at their real distances", () => {
  // (the square's corners; the bags at first and third lie inside theirs, the one at second on top of its own)
  const h = D.HOME, [one, two, three] = D.BASES.length === 3 ? D.BASES : D.BASES.slice(1);
  for (const [a, b] of [[h, one], [one, two], [two, three], [three, h]]) near(ft(far(a, b)), 90, 0.05, "feet between the bases");
  near(ft(far(h, two)), 127.28, 0.1, "home to second");
  for (const [bag, at] of [[1, one], [2, two], [3, three]]) near(far(D.BAGS[bag], at), bag === 2 ? 0 : D.BAG_SIZE / Math.SQRT2, 0.12, `the bag at ${bag}`);
  assert.ok(one[0] < 0 && three[0] > 0, "first base is on the right as the batter looks out (-x), third on the left");
  near(ft(D.RUBBER.front - h[1]), 60.5, 0.03, "the rubber from the back of the plate");
  near(D.RUBBER.w / D.IN, 24, 0.1, "the rubber, inches"), near(D.PLATE.w / D.IN, 17, 0.05, "the plate, inches"), near(D.BAG_SIZE / D.IN, 18, 0.05, "a bag, inches");
  near(ft(D.HILL.r * 2), 18, 0.05, "the mound across"), near(ft(D.HILL.at[1] - h[1]), 59, 0.05, "its middle"), near(D.HILL.h / D.IN, 10, 0.05, "its height, inches");
  near(D.hillAt(0, D.RUBBER.front + 0.05), D.HILL.h, 0.01, "the top of the mound"), assert.equal(D.hillAt(0, -10), 0);
  near(ft(D.BOX.w), 4, 0.01, "a batter's box across"), near(ft(D.BOX.l), 6, 0.01, "…and along"), near(D.BOX.off / D.IN, 6, 0.05, "…off the plate, inches");
  near(ft(D.LANE.from), 45, 0.02, "the lane to first starts halfway"), near(ft(D.LANE.to), 90, 0.02, "…and ends at the bag"), near(ft(D.LANE.w), 3, 0.01, "…three feet wide");
  near(ft(D.DECK.r * 2), 5, 0.01, "the on-deck circle across");
  // foul lines at a right angle, through the bases, to the poles
  const [l, r] = D.POLES;
  for (const [pole, bag] of [[l, one], [r, three]]) {
    near(Math.atan2(pole[0] - h[0], pole[1] - h[1]), Math.atan2(bag[0] - h[0], bag[1] - h[1]), 1e-3, "the pole stands on its foul line");
    assert.ok(ft(far(pole, h)) > 320 && ft(far(pole, h)) < 325, "320 feet or more down the line");
  }
  near(ft(D.FENCE - h[1]), 400, 1, "center field"), near(ft(D.FENCE_H), 8, 0.01, "the wall");
  assert.ok(D.fair(0, 0) && D.fair(-1, -48) && !D.fair(-30, -45) && !D.fair(0, -52), "fair between the lines");
});

test("baseball's chalk: both boxes, the catcher's, the coaches', the lane and the foul lines, none through the plate", () => {
  const rows = D.chalk(), line = (c) => [c.a, c.b].map((p) => p.map((v) => v.toFixed(3)).join()).sort().join(" ");
  assert.equal(new Set(rows.map(line)).size, rows.length, "each line once");
  for (const [id, n] of [["line", 2], ["lane", 2], ["box", 8], ["catch", 3], ["coach", 6]]) assert.equal(rows.filter((c) => c.id.startsWith(id)).length, n, id);
  for (const c of rows) for (const p of [c.a, c.b]) assert.ok(p.every(Number.isFinite) && Math.hypot(...p) <= D.FENCE + 0.2, c.id);
  // the same left and right of the plate, but for the lane to first
  const key = ([x, z]) => `${Math.abs(x).toFixed(2)},${z.toFixed(2)}`, flip = (c) => [c.a, c.b].map(key).sort().join(" "), left = [], right = [];
  for (const c of rows) {
    const x = (c.a[0] + c.b[0]) / 2;
    if (Math.abs(x) > 0.01) (x < 0 ? left : right).push(flip(c));
  }
  for (const k of right) assert.ok(left.includes(k), `a line with no twin: ${k}`);
  assert.ok(left.length > right.length, "the running lane is first base's alone");
  for (const c of rows) assert.ok(!(Math.abs(c.a[0]) < D.PLATE.side && Math.abs(c.b[0]) < D.PLATE.side && c.a[1] > D.HOME[1] && c.b[1] > D.HOME[1] && c.a[1] < D.PLATE.front), `${c.id} over the plate`);
});

test("baseball's people: nine at their posts, the batter in the box, the next on deck, the rest in the dugout; the visitors bat first", () => {
  assert.deepEqual([...R.SPORT.sizes], [9, 9]);
  const S = R.create({ seed: 5 });
  till(S, () => S.ph === "pitch");
  assert.equal(D.upNow(S), 1, "side 1, the visitors, bat in the top");
  const field = S.ath.filter((a) => a.side === 0), bat = S.ath.filter((a) => a.side === 1);
  assert.equal(field.length, 9);
  assert.deepEqual(field.map((a) => a.pos).sort(), ["1B", "2B", "3B", "C", "CF", "LF", "P", "RF", "SS"]);
  for (const f of field) near(Math.hypot(f.x - R.POS[f.pos][0], f.z - R.POS[f.pos][1]), 0, 0.5, `${f.pos} at the post`), assert.ok(f.pos === "C" || D.fair(f.x, f.z), `${f.pos} in fair ground`);
  const at = bat.filter((a) => Math.abs(Math.abs(a.x) - D.BOX.x) < 0.4 && Math.abs(a.z - D.BOX.z) < 0.5), deck = bat.filter((a) => Math.hypot(Math.abs(a.x) - D.DECK.x, a.z - D.DECK.z) < 0.4), seated = bat.filter((a) => a.rest === 12);
  assert.deepEqual([at.length, deck.length, seated.length], [1, 1, 7]);
  for (const a of seated) assert.ok(!D.fair(a.x, a.z) && a.x > 0, "in the third-base dugout, out of play");
  const s = R.snap(S);
  assert.equal(s.a.length, 18 * 5), assert.equal(s.bat, at[0].i), assert.equal(s.dk, deck[0].i), assert.equal(S.ath[s.pt].pos, "P");
  // after three outs the sides change, and the home side is up
  till(S, () => !S.top && S.ph === "pitch", { s: 600 });
  assert.equal(D.upNow(S), 0), assert.equal(S.ath[R.snap(S).pt].side, 1);
});

test("baseball's power meter: soft, the green band, past it; the speed and the aim follow, and a hold runs out by itself", () => {
  const [lo, hi] = B.METER.band, at = (v) => B.meterOf(v * B.METER.fill);
  assert.equal(at(0.4).zone, "soft"), assert.equal(at((lo + hi) / 2).zone, "band"), assert.equal(at(0.97).zone, "hard");
  assert.ok(at(0.4).power < at(0.7).power && at(0.7).power < at(0.8).power, "fuller is faster");
  assert.ok(at(0.8).wild < at(0.3).wild && at(0.8).wild < at(0.95).wild && at(0.95).wild < at(1.2).wild, "the band is the surest");
  const pitch = (held, k = "fast", seed = 3) => {
    const S = R.create({ sides: [you, []], seed });
    R.call(S, 0, "go");
    assert.ok(till(S, () => S.ph === "pitch" && S.timer <= 0), "on the mound");
    till(S, () => S.ph === "flight", { inputs: { me: { x: 0, z: 0, k: 0, go: { n: 1, s: k, h: held * B.METER.fill, x: 0.1, y: 0.9 } } } });
    return S.pitch;
  };
  const band = pitch(0.8), soft = pitch(0.2);
  assert.ok(band.mph >= 96 && soft.mph < 92 && soft.T > band.T, `${band.mph} and ${soft.mph} miles an hour`);
  let miss = [0, 0];
  for (let k = 0; k < 40; k++) for (const [j, held] of [0.8, 1.25].entries()) miss[j] += Math.hypot(pitch(held, "fast", k + 1).p[0] - 0.1, pitch(held, "fast", k + 1).p[1] - 0.9);
  assert.ok(miss[0] / 40 < 0.08 && miss[1] > miss[0] * 2.5, `in the band ${(miss[0] / 40).toFixed(3)} m off, past it ${(miss[1] / 40).toFixed(3)}`);
  // held on the button and never let go: it goes by itself
  const S = R.create({ sides: [you, []], seed: 3 });
  R.call(S, 0, "go");
  till(S, () => S.ph === "pitch" && S.timer <= 0);
  assert.ok(till(S, () => S.ph === "flight", { inputs: { me: { x: 0, z: 0, k: 1 } }, s: 3 }), "thrown");
});

test("baseball's pitches: each kind has its own speed and break, late, and ends where it was going", () => {
  const P = (k) => ({ k, f: [0.5, 1.86, D.MOUND[1] - 1.8], p: [0.1, 0.8], T: 0.55 * B.PITCHES[k].slow, t0: 2, b: [B.PITCHES[k].side, B.PITCHES[k].drop], mph: B.PITCHES[k].mph[1], l: [0, 0, 0] });
  for (const k of B.PITCH_IDS) {
    const p = P(k), end = B.pitchAt(p, p.t0 + p.T), half = B.pitchAt(p, p.t0 + p.T / 2), straight = [(p.f[0] + p.p[0]) / 2, (p.f[1] + p.p[1]) / 2];
    near(end[0], 0.1, 1e-6, `${k} across`), near(end[1], 0.8, 1e-6, `${k} up`), near(end[2], D.PLATE.mid, 1e-6, `${k} at the plate`);
    assert.ok(half[1] > straight[1], `${k} drops late`);
    if (Math.abs(p.b[0]) > 0.05) assert.equal(Math.sign(half[0] - straight[0]), -Math.sign(p.b[0]), `${k} breaks late to its side`);
  }
  assert.ok(B.PITCHES.curve.drop > B.PITCHES.slide.drop && B.PITCHES.slide.side < 0 && B.PITCHES.change.slow > 1.1 && B.PITCHES.fast.mph[1] >= 95);
  assert.ok(B.inZone([0, 0.8]) && !B.inZone([0.4, 0.8]) && !B.inZone([0, 1.3]) && !B.inZone([0, 0.3]));
});

test("baseball's bat: in time and on the barrel it goes far, early pulls it, late pushes it, off it's a foul or a miss", () => {
  const P = { k: "fast", f: [0.5, 1.86, -33.283], p: [0, 0.8], T: 0.55, t0: 1, b: [0, 0.36], mph: 95, l: [0, 0, 0] }, due = P.t0 + P.T - B.SWING.front - B.SWING.lead;
  const at = (off, o = {}) => B.meet(P, { s: "swing", at: due + off, x: 0, y: 0.8, ...o }, 1, { help: 0 });
  const sweet = at(0);
  assert.ok(sweet.hit && sweet.q > 0.95 && sweet.mph > 98 && Math.abs(sweet.way) < 2, `${sweet.mph?.toFixed(0)} mph`);
  assert.ok(at(-0.05).way > 20 && at(0.04).way < -20, "early to the pull side, late the other way");
  assert.deepEqual([at(-0.13).why, at(0.1).why], ["early", "late"]);
  assert.equal(B.meet({ ...P, p: [0.7, 0.8] }, { s: "swing", at: due, x: 0.6, y: 0.8 }, 1).why, "reach");
  assert.equal(at(0, { y: 1.15 }).why, "over"), assert.equal(at(0, { y: 0.45 }).why, "under");
  assert.ok(at(0, { y: 0.72 }).lift > sweet.lift && at(0, { y: 0.88 }).lift < sweet.lift, "under it goes up, over it goes down");
  assert.ok(at(0, { s: "power" }).mph > sweet.mph + 2 && !at(-0.085, { s: "power" }).hit && at(-0.085).hit, "a power swing: harder, and harder to time");
  assert.ok(at(0, { s: "bunt" }).mph < 25);
  // a left-handed batter's the mirror of it
  const L = B.meet(P, { s: "swing", at: due - 0.05, x: 0, y: 0.8 }, -1, { help: 0 });
  near(L.b.vx, -at(-0.05).b.vx, 1e-9, "left-handed");
});

test("baseball in the air: 100 miles an hour at 28 degrees goes about 400 feet; 110 farther; a grounder rolls out", () => {
  const ball = (mph, deg, up = 1) => ({ x: 0, y: 1, z: D.HOME[1], vx: 0, vy: (Math.sin((deg * Math.PI) / 180) * mph) / B.MPH, vz: (Math.cos((deg * Math.PI) / 180) * mph) / B.MPH, up, side: 0 });
  const hundred = B.landing(ball(100, 28));
  near(hundred.ft, 400, 18, "feet"), near(hundred.t, 5, 0.9, "seconds up"), assert.ok(B.landing(ball(110, 28)).ft > hundred.ft + 30);
  assert.ok(B.landing(ball(100, 10, 0.6)).ft < 300 && B.landing(ball(90, 60)).ft < 300);
  const g = ball(85, -6, 0);
  for (let t = 0; t < 6; t += DT) B.flyOn(g, DT);
  assert.ok(g.y < 0.06 && Math.hypot(g.vx, g.vz) < 12 && g.z > 0, "it rolls through the infield, slowing");
});

test("baseball: a swing counts when the player saw it, by the same sums as their page; one word, one swing", () => {
  const go = () => {
    const S = R.create({ sides: [[], you], seed: 12 });
    R.call(S, 1, "go");
    till(S, () => S.ph === "flight", { inputs: { me: { x: 0, z: 0, k: 0 } } });
    return S;
  };
  const S = go(), P = S.pitch, w = { n: 1, s: "swing", at: P.t0 + P.T - B.SWING.front - B.SWING.lead + 0.01, x: P.p[0], y: P.p[1] }, mine = B.meet(P, w, 1, { win: P.o[0], pop: P.o[1], help: P.o[2] });
  assert.equal(R.snap(S).h.me, R.snap(S).bat, "you're the batter");
  // the word gets there a seventh of a second after the press
  let hit = null;
  till(S, () => hit, { inputs: (G) => ({ me: { x: 0, z: 0, k: 0, ...(G.t >= w.at + 0.14 ? { go: w } : {}) } }), see: (e) => e.e === "contact" && (hit = e), s: 3 });
  assert.ok(mine.hit && hit, "met");
  near(hit.mph, mine.mph, 0.6, "as hard as the page said"), near(hit.lift, mine.lift, 0.6, "as high"), near(hit.way, mine.way, 0.6, "the same way");
  // what a page sends is cleaned up: whole numbers, known words, nothing else
  for (const m of [undefined, null, 7, {}, { n: "x", s: "swing" }, { n: 1e99, s: "swing" }, { n: 1 }]) assert.equal(goOf(m), null, JSON.stringify(m));
  const clean = goOf({ n: 3, s: "fast", h: 99, x: 0.1, y: "a", extra: "<b>" });
  assert.deepEqual(clean, { n: 3, s: "fast", at: null, x: 0.1, y: 0, h: 5 });
  // …and a word that's no swing (an object's own "toString" least of all) is none
  const T = go();
  for (const s of ["toString", "valueOf", "swingg"]) R.step(T, { me: { x: 0, z: 0, k: 0, go: goOf({ n: 9 + s.length, s, at: T.t, x: 0, y: 0.8 }) } }, DT);
  assert.equal(T.swung, null), assert.ok(!R.call(T, 1, "bat", "toString") && !R.call(T, 1, "pitch", "valueOf") && R.call(T, 1, "bat", "power"));
});

test("baseball's innings: nobody is lost off the bases, no run on a third out made by force, a foul puts everyone back", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const S = R.create({ seed, level: seed % 2 ? "pro" : "rookie" });
    let batters = 0, done = 0, left = 0, base = [0, 0];
    const up = [0, 0];
    while (!S.over && S.t < 3000) {
      const was = { bat: D.upNow(S), outs: S.outs, on: S.runners.length, sc: [...S.score] }, ev = R.step(S, {}, DT);
      for (const e of ev) {
        if (e.e === "side") {
          // everyone who came up is out, home, or left on base
          const s = was.bat, came = S.up[s] - up[s], runs = S.score[s] - base[s];
          assert.equal(came, 3 + runs + was.on, `seed ${seed}, ${e.top ? "top" : "bottom"} of ${e.inning}: ${came} up, ${runs} home, ${was.on} left on`);
          (up[s] = S.up[s]), (base[s] = S.score[s]), (batters += came), (done += runs), (left += was.on);
        }
      }
      assert.ok(S.outs <= 3 && S.strikes <= 2 + (S.ph === "dead" ? 1 : 0) && S.balls <= 4);
      assert.equal(new Set(S.runners.map((r) => r.ath)).size, S.runners.length, "a runner once");
    }
    assert.ok(S.over && batters > 12, `seed ${seed} played out (${(S.t / 60).toFixed(1)} min)`);
  }
  // a foul: the batter's back up, and the runners are back where they were
  const S = R.create({ seed: 2 });
  till(S, () => S.ph === "play" && S.play && S.runners.length > 1, { s: 900 });
  const was = S.play.was.map(([a, b]) => `${a}:${b}`).sort(), up = S.up[D.upNow(S)];
  R.foulBall(S);
  assert.deepEqual(S.runners.map((r) => `${r.ath}:${r.base}`).sort(), was), assert.equal(S.up[D.upNow(S)], up - 1), assert.equal(S.ph, "dead");
});

test("baseball plays like the real thing: runs, strikeouts, walks, hits and home runs in their bands", () => {
  const C = {}, add = (k, n = 1) => (C[k] = (C[k] ?? 0) + n);
  let runs = 0, minutes = 0;
  for (let g = 0; g < 14; g++) {
    const S = R.create({ seed: 500 + g, level: "pro" });
    while (!S.over && S.t < 3600) for (const e of R.step(S, {}, DT)) add(e.e === "out" ? e.why : e.e);
    (runs += S.score[0] + S.score[1]), (minutes += S.t / 60);
  }
  const per = runs / C.side, hr = C.homer / 14;
  assert.ok(per > 0.25 && per < 0.85, `${per.toFixed(2)} runs a half inning (about 0.5 in the pros)`);
  assert.ok(C.strikeout > C.homer && C.walk > 10 && C.foul > C.contact * 0.2, JSON.stringify(C));
  assert.ok(hr > 0.1 && hr < 3, `${hr.toFixed(1)} home runs a game`);
  assert.ok(minutes / 14 > 6 && minutes / 14 < 16, `${(minutes / 14).toFixed(1)} minutes a game`);
});

test("baseball: a match kept from before the new field goes on from its next pitch", () => {
  const S = R.create({ seed: 4 });
  till(S, () => S.runners.length > 0 && S.ph === "pitch", { s: 900 });
  const old = JSON.parse(JSON.stringify({ ...S, rnd: undefined }));
  Object.assign(old, { rnd: S.rnd, ph: "flight", pitch: { kind: "fast", x: 0 } });
  old.ball.spin = 1;
  R.wake(old);
  assert.equal(old.ph, "pitch"), assert.ok(!("spin" in old.ball));
  assert.ok(till(old, () => old.ph === "dead" || old.ph === "play", { s: 20 }), "the next pitch is thrown");
  assert.ok(Number.isFinite(R.snap(old).b[0]));
});

test("the ball park's wall: from pole to pole the first rows make way for it, with a walk behind level with its top", () => {
  const st = STADIUMS.find((x) => x.id === "slugger"), b = st.bowl;
  assert.ok(Math.abs(b.az - D.FENCE) < 0.01 && b.porch.h === D.FENCE_H);
  const on = [0, D.FENCE + 1], foul = [D.FENCE + 1, 0];
  assert.ok(inPorch(b, ...on) && !inPorch(b, D.FENCE * Math.sin(2.2) * 1.02, D.FENCE * Math.cos(2.2) * 1.02) && !inPorch(b, 0, D.FENCE + b.porch.rows * b.step + 0.1));
  assert.equal(standsAt(st, ...on), D.FENCE_H);
  near(standsAt(st, 0, D.FENCE + b.porch.rows * b.step + 0.1) - D.FENCE_H, 0, b.rise, "the first row of seats, a step from the walk");
  assert.ok(bowlDist(b, ...foul) > 0);
  for (const s of STADIUMS) if (s.id !== "slugger") assert.ok(!inPorch(s.bowl, 0, s.bowl.az + 1), `${s.id} has no such wall`);
});
test("baseball between two pitches: the ball is tossed back to the pitcher, it never jumps into the glove", () => {
  const S = R.create({ size: 9, level: "pro", sides: [[], []], seed: 11 });
  let was = null, ph = null, tossed = 0, worst = 0, step = 0, b0 = null, back = null;
  for (let i = 0; i < 30 * 240 && !S.over; i++) {
    R.step(S, {}, DT);
    const b = [S.ball.x, S.ball.y, S.ball.z], p = S.ath.find((a) => a.side !== (S.top ? 1 : 0) && a.pos === "P");
    // (how far from the pitcher it still was as the next pitch began; the half's end is a cut, everybody changes places)
    if (S.ph === "pitch" && ph === "dead") worst = Math.max(worst, was);
    if (S.back) tossed++;
    if (S.back && S.back === back) step = Math.max(step, Math.hypot(...b.map((v, k) => v - b0[k])));
    (was = Math.hypot(b[0] - p.x, b[2] - p.z)), (ph = S.ph), (b0 = b), (back = S.back);
  }
  assert.ok(tossed > 200, `${tossed} moments of it on its way back`);
  assert.ok(worst < 2.2, `${worst.toFixed(2)} m from the pitcher as the next pitch began`);
  assert.ok(step < 3.2, `${step.toFixed(2)} m between two moments on its way back`);
});
test("baseball's players are never inside one another: the catcher waits till the batter's off, a runner has the bag to themselves", () => {
  let least = 9, tight = 0, all = 0, early = 0;
  for (let g = 0; g < 4; g++) {
    const S = R.create({ seed: 40 + g, level: "pro" });
    while (!S.over && S.t < 1800) {
      R.step(S, {}, DT);
      if (S.ph !== "play" && S.ph !== "dead" && S.ph !== "switch") continue;
      all++;
      const up = S.ath.filter((a) => a.rest !== 12);
      let d = 9;
      for (const [k, a] of up.entries()) for (const b of up.slice(k + 1)) d = Math.min(d, Math.hypot(a.x - b.x, a.z - b.z));
      least = Math.min(least, d), (tight += d < 0.85 ? 1 : 0);
      // (the plate is the batter's till they've left it)
      const r = S.runners.find((q) => q.batter && !q.base), a = r && S.ath[r.ath], c = S.ath.find((q) => q.pos === "C" && q.side !== a?.side);
      if (S.ph === "play" && a && S.play.chase !== c.i && Math.hypot(a.x - D.HOME[0], a.z - D.HOME[1]) < 2 && c.z > D.HOME[1] - 0.6) early++;
    }
  }
  assert.ok(least > 0.7, `two bodies ${least.toFixed(2)} m apart`);
  assert.ok(tight < all * 0.002, `${tight} of ${all} pictures with two bodies touching`);
  assert.equal(early, 0, "the catcher steps through the batter");
});
