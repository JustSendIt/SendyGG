// The double-tap detector (public/js/meta/doubletap.js: W W nitro, A A and D D the dodges, in the Universe and the
// realm) and the frame-rate parts of public/js/meta/perf.js: the auto lag handler, the cap, the refresh estimate and
// the saved choices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOUBLE_TAP, doubler } from "../../public/js/meta/doubletap.js";
import { CAPS, LADDER, PERF, createAutoQuality, createCapper, createPacer, createRate, headset, pixelRatio, setPerf } from "../../public/js/meta/perf.js";

test("double-tap: the second fresh press within 0.3 s, by the presses' own stamps; holds and repeats are one press", () => {
  const tap = doubler();
  assert.equal(DOUBLE_TAP, 0.3);
  assert.equal(tap(true, 1), false, "the first press");
  assert.equal(tap(true, 1.05), false, "a key repeat (still held) is not a press");
  assert.equal(tap(false, 1.1), false);
  assert.equal(tap(true, 1.25), true, "pressed again 0.25 s after the first");
  tap(false, 1.3);
  assert.equal(tap(true, 1.4), false, "a third press starts a new pair");
  tap(false, 1.45);
  assert.equal(tap(true, 1.65), true, "…which the fourth completes");
  tap(false, 1.7);
  assert.equal(tap(true, 3), false);
  tap(false, 3.1);
  assert.equal(tap(true, 3.31), false, "0.31 s apart is too slow");
  // held: walking left with A held is one long press, never a dodge
  const a = doubler();
  assert.equal(a(true, 10), false);
  for (let t = 10; t < 12; t += 0.033) assert.equal(a(true, t), false);
  assert.equal(a(false, 12), false);
  assert.equal(a(true, 12.5), false, "a press after a long hold is a first press");
  // forget(): the other side was pressed between (A D A is no dodge)
  const b = doubler();
  b(true, 20);
  b(false, 20.05);
  b.forget();
  assert.equal(b(true, 20.15), false);
  // a slow frame doesn't stretch it: the stamps are what count, not when they were read
  const c = doubler();
  c(true, 30);
  c(false, 30.1);
  assert.equal(c(true, 30.2), true);
});

// feeds the handler `s` seconds of frames `ms` apart (work: ms busy in each) and answers the steps it moved to
function run(q, s, ms, work = ms * 0.3) {
  const moves = [];
  for (let t = 0; t < s * 1000; t += ms) {
    const r = q.frame(ms, work);
    if (r >= 0) moves.push(r);
  }
  return moves;
}

test("auto quality: frames that drop step it down at once, two steps when far behind; it climbs back slowly", () => {
  const q = createAutoQuality({ steps: LADDER.length });
  q.budget = 1000 / 60;
  assert.deepEqual(run(q, 10, 16.7), [], "steady 60 at the full picture: it stays at the top");
  assert.equal(q.step, 0);
  // a slowdown to 40 fps (25 ms, 1.5×): down within a second
  let moves = run(q, 1.2, 25);
  assert.ok(moves.length >= 1 && q.step >= 1, `down from 0 to ${q.step}`);
  // far behind (15 fps): two steps at a time
  const before = q.step;
  moves = run(q, 1.1, 66); // (the window after the last change is skipped)
  assert.ok(q.step - before >= 2 || q.step === LADDER.length - 1, `66 ms frames: ${before} → ${q.step}`);
  // the bottom holds: no step past the ladder
  run(q, 10, 66);
  assert.equal(q.step, LADDER.length - 1);
  // smooth again with room: one step up per 4 s, never a jump
  const bottom = q.step;
  moves = run(q, 3, 16.7);
  assert.equal(q.step, bottom, "3 s of room is not enough");
  moves = run(q, 2.5, 16.7);
  assert.equal(q.step, bottom - 1, "4 s of room: one step up");
  run(q, 60, 16.7);
  assert.equal(q.step, 0, "a minute of room: back to the full picture");
  // on time but the frame nearly all work: it climbs, but at half the pace (8 s a step)
  const busy = createAutoQuality({ start: 3 });
  busy.budget = 1000 / 60;
  run(busy, 6.5, 16.7, 15.5);
  assert.equal(busy.step, 3, "not after 6 s");
  run(busy, 3, 16.7, 15.5);
  assert.equal(busy.step, 2, "one step after 8 s");
});

test("auto quality: a climb that doesn't hold waits twice as long next time (no flicker between two steps)", () => {
  const q = createAutoQuality({ start: 2 });
  q.budget = 1000 / 60;
  // a device that holds step 2 but drops frames on step 1
  let flips = 0, last = q.step;
  const need0 = q.need[1];
  for (let t = 0; t < 180000; ) {
    const ms = q.step <= 1 ? 24 : 16.7;
    const r = q.frame(ms, ms * 0.3);
    if (r >= 0 && r !== last) (flips++, (last = r));
    t += ms;
  }
  assert.ok(q.need[1] > need0 * 4, `the wait for step 1 grew: ${need0} → ${q.need[1]} s`);
  assert.ok(flips <= 14, `three minutes: only ${flips} changes (a fixed 4 s wait would make ~60)`);
  assert.ok(q.need[1] <= 120, "never past two minutes");
});

test("auto quality: pauses aren't lag, and the first second after a change doesn't count", () => {
  const q = createAutoQuality();
  q.budget = 1000 / 60;
  for (let i = 0; i < 30; i++) q.frame(900); // a hidden tab: rAF a second apart
  q.frame(5000);
  run(q, 3, 16.7);
  assert.equal(q.step, 0, "long gaps are skipped, not counted as dropped frames");
  // a 120 Hz screen: 8.3 ms is on time, 16.7 is late
  const fast = createAutoQuality();
  fast.budget = 1000 / 120;
  run(fast, 5, 8.3);
  assert.equal(fast.step, 0);
  run(fast, 1.5, 16.7);
  assert.ok(fast.step >= 1, "60 fps on a 120 Hz screen steps down");
});

test("auto quality: a change that rebuilds things gets longer to settle before its frames count", () => {
  const q = createAutoQuality({ steps: 9, start: 7, settle: (a, b) => (Math.max(a, b) >= 7 && Math.min(a, b) < 7 ? 6 : 1) });
  q.budget = 1000 / 60;
  run(q, 5.1, 16.7); // (the first second, then 4 s of room)
  assert.equal(q.step, 6, "climbed across the boundary");
  run(q, 2.5, 30); // the rebuild's hitch
  assert.equal(q.step, 6, "the hitch inside the settle isn't held against it");
  run(q, 1.2, 30);
  assert.equal(q.step, 7, "slow after it is");
});

test("the ladder: best first, every knob only ever cheaper; the full device resolution at the top", () => {
  assert.deepEqual(LADDER[0], { scale: 1, shadow: 1, bloom: true, grass: 1, dist: 1 });
  for (let i = 1; i < LADDER.length; i++)
    for (const k of ["scale", "shadow", "grass", "dist"]) assert.ok(LADDER[i][k] <= LADDER[i - 1][k], `step ${i} ${k}`);
  assert.equal(LADDER.at(-1).bloom, false);
  assert.equal(pixelRatio(3, 1), 3, "a phone at its full 3×");
  assert.equal(pixelRatio(2, 1), 2);
  assert.equal(pixelRatio(4, 1), 3, "never past 3×");
  assert.equal(pixelRatio(1, 0.5), 0.6, "never under 0.6");
  assert.equal(pixelRatio(0.5, 0.5), 0.5, "(or the device's own, if that's lower)");
  assert.equal(pixelRatio(undefined, 1), 1);
});

test("the cap: holds 30, 60, 90, 120 or 144 on any screen, in step with its own beat; 0 draws every frame", () => {
  const count = (hz, cap, s = 10) => {
    const c = createCapper();
    let n = 0;
    for (let t = 0; t < s * 1000; t += 1000 / hz) if (c.ready(t, cap)) n++;
    return n / s;
  };
  assert.equal(Math.round(count(60, 0)), 60);
  assert.equal(Math.round(count(144, 0)), 144);
  assert.equal(Math.round(count(60, 30)), 30);
  assert.equal(Math.round(count(144, 60)), 60);
  assert.equal(Math.round(count(144, 120)), 120);
  assert.equal(Math.round(count(240, 144)), 144);
  assert.equal(Math.round(count(144, 90)), 90);
  assert.ok(count(60, 90) >= 59.5, "a cap over the screen's rate draws every frame");
  assert.ok(count(120, 30) <= 30.2 && count(120, 30) >= 29.8);
});

test("the refresh estimate: the shortest steady interval, one quick frame ignored", () => {
  const r = createRate();
  assert.equal(r.period, 1000 / 60, "60 Hz until it knows");
  for (let i = 0; i < 20; i++) r.tick(i === 7 ? 2 : 6.94);
  assert.ok(Math.abs(r.period - 6.94) < 0.01, "144 Hz");
  for (let i = 0; i < 50; i++) r.tick(33);
  assert.ok(Math.abs(r.period - 6.94) < 0.01, "slow frames don't lower the target");
  r.reset();
  for (let i = 0; i < 10; i++) r.tick(16.67);
  assert.ok(Math.abs(r.period - 16.67) < 0.01, "a reset (another screen) learns it again");
});

test("the saved choices: Unlimited and no counter by default; an unknown cap is Unlimited", () => {
  assert.deepEqual(CAPS, [0, 30, 60, 90, 120, 144]);
  assert.deepEqual({ ...PERF }, { fps: false, cap: 0 });
  assert.deepEqual(setPerf({ fps: true, cap: 144 }), { fps: true, cap: 144 });
  assert.deepEqual(setPerf({ cap: 75 }), { fps: true, cap: 0 });
  setPerf({ fps: false });
});

test("auto quality: steps down that buy nothing are taken back, and it stays with the full picture", () => {
  // 48 fps whatever it draws (the browser or the processor is what's slow, not the picture)
  const q = createAutoQuality({ steps: LADDER.length });
  q.budget = 1000 / 60;
  const moves = run(q, 20, 21);
  assert.equal(q.step, 0, `back at the full picture (${moves.join(" ")})`);
  assert.ok(Math.max(...moves) === 3, "after three steps, no more");
  assert.deepEqual(run(q, 30, 21), [], "and it stays there");
  assert.ok(run(q, 3, 40).length > 0, "until the frames get worse");
  // a picture that is what's slow: every step helps, so it goes down as before and holds where it's smooth
  const g = createAutoQuality({ steps: LADDER.length });
  g.budget = 1000 / 60;
  for (let k = 0; k < 40; k++) run(g, 0.5, 5 + 22 * LADDER[g.step].scale ** 2);
  assert.ok(g.step >= 2, `down to ${g.step}`);
  // under half the screen's rate it takes whatever it can get
  const w = createAutoQuality({ steps: LADDER.length });
  w.budget = 1000 / 60;
  run(w, 12, 50);
  assert.equal(w.step, LADDER.length - 1);
});

test("a headset has a rate of its own: Auto holds that one, whatever the screen's was and whatever the cap says", () => {
  // the picture's own work is nothing here: only how often a frame comes
  const run = (p, hz, s, from = 0) => {
    let t = from, moved = -1;
    for (const end = from + s * 1000; t < end; t += 1000 / hz) if (p.begin(t)) moved = Math.max(moved, p.end());
    return { t, moved };
  };
  const auto = createAutoQuality({ steps: LADDER.length }), p = createPacer({ auto });
  try {
    let { t } = run(p, 120, 5); // (a 120 Hz screen)
    assert.ok(Math.abs(auto.budget - 1000 / 120) < 0.1);
    Object.assign(headset, { on: true, hz: 72 }), setPerf({ cap: 30 });
    const vr = run(p, 72, 20, t + 40);
    assert.ok(Math.abs(auto.budget - 1000 / 72) < 0.1, `held ${auto.budget} ms`);
    assert.equal(vr.moved, -1, "72 a second is on time: no step down");
    // one that says nothing, and is slow: that's lag, never its rate
    headset.hz = 0;
    const slow = run(p, 36, 6, vr.t + 40);
    assert.ok(auto.budget <= 1000 / 60 + 0.01);
    assert.ok(slow.moved > 0, "it steps down");
    // out again: the screen's own, learned anew
    Object.assign(headset, { on: false, hz: 0 }), setPerf({ cap: 0 });
    run(p, 120, 3, vr.t + 9000);
    assert.ok(Math.abs(auto.budget - 1000 / 120) < 0.1);
  } finally {
    Object.assign(headset, { on: false, hz: 0 }), setPerf({ cap: 0 });
  }
});
