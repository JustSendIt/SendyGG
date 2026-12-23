// Send Golf's swipe swing (public/js/golf/swipe.js): pull down for how far, push straight up through the ball to hit. The
// pull is the power; the push's drift off straight up is the hook or slice, its pace the strike; a pull let go without a
// push hits nothing; a tap is not a swing (the page aims there instead). The gamepad's right stick swings the same way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSwipe } from "../../public/js/golf/swipe.js";

/** Points from (x0, y0) to (x1, y1) over t0..t1 seconds. */
const line = (x0, y0, x1, y1, t0, t1, n = 12) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, t0 + ((t1 - t0) * i) / n]);
/** A whole swing: down to `pull` px in 0.5 s, then up to `to` (drifting `drift` px sideways) over `push` seconds. */
function swing({ pull = 200, to = -40, drift = 0, push = 0.22, full = 200, putt = false } = {}) {
  const s = createSwipe({ full, putt });
  const pts = [...line(100, 300, 100, 300 + pull, 0, 0.5), ...line(100, 300 + pull, 100 + drift, 300 + to, 0.5, 0.5 + push).slice(1)];
  s.start(...pts[0]);
  for (const p of pts.slice(1, -1)) {
    const r = s.move(...p);
    if (r) return r;
  }
  return s.end(...pts.at(-1));
}

test("golf swipe: the pull is how far, a straight crisp push is pure", () => {
  const full = swing();
  assert.equal(full.power, 1);
  assert.equal(full.acc, 0);
  assert.equal(full.pure, true);
  assert.equal(full.how, "Pure!");
  const half = swing({ pull: 100 });
  assert.ok(Math.abs(half.power - 0.5) < 0.01, `half a pull is half power (${half.power})`);
  assert.equal(half.pure, true, "a short chip, pushed through briskly, is pure too");
  assert.equal(swing({ pull: 400 }).power, 1.1, "past full it's capped at 1.1 (the server's limit)");
});

test("golf swipe: drifting left hooks, right slices, a little drift is forgiven, and past full nothing is", () => {
  const hook = swing({ drift: -70 }), slice = swing({ drift: 70 });
  assert.ok(hook.acc < -1 && slice.acc > 1, `left hooks, right slices (${hook.acc}, ${slice.acc})`);
  assert.match(hook.how, /left/);
  assert.match(slice.how, /right/);
  assert.equal(swing({ drift: 6 }).acc, 0, "a couple of degrees off straight up is still straight");
  assert.ok(swing({ drift: 6, pull: 220 }).acc > 0, "pulled past full, the same small drift costs you");
  assert.ok(Math.abs(swing({ drift: 40, putt: true }).acc) < Math.abs(swing({ drift: 40 }).acc), "a putt's line is kinder to drift");
  assert.ok(Math.abs(swing({ drift: 900 }).acc) <= 3, "never past the server's limit");
});

test("golf swipe: a lazy push comes up short", () => {
  const lazy = swing({ push: 1.4 });
  assert.ok(lazy.power < 0.9 && lazy.power >= 0.7, `slow costs distance, never more than 30% (${lazy.power})`);
  assert.match(lazy.how, /short/);
  assert.equal(lazy.pure, false);
});

test("golf swipe: a pause at the top of the backswing costs nothing; the push's own pace is what counts", () => {
  const s = createSwipe({ full: 200 });
  s.start(100, 300, 0);
  for (const p of line(100, 300, 100, 500, 0, 0.5).slice(1)) s.move(...p);
  for (let t = 0.55; t < 1.3; t += 0.05) s.move(100 + (t * 7) % 2, 500, t); // (a held finger's jitter at the top)
  let r = null;
  for (const p of line(100, 500, 100, 260, 1.3, 1.52).slice(1)) r ??= s.move(...p);
  r ??= s.end(100, 260, 1.52);
  assert.equal(r.tempo, 1, `a crisp push after a rest is crisp (${r.tempo})`);
  assert.ok(r.pure && r.power > 0.99, r.how);
  // a slow push after the same rest is still lazy
  const slow = createSwipe({ full: 200 });
  slow.start(100, 300, 0);
  for (const p of line(100, 300, 100, 500, 0, 0.5).slice(1)) slow.move(...p);
  let q = null;
  for (const p of line(100, 500, 100, 260, 1.3, 2.6).slice(1)) q ??= slow.move(...p);
  q ??= slow.end(100, 260, 2.6);
  assert.match(q.how, /short/);
});

test("golf swipe: a pull let go without a push hits nothing; a tap is not a swing; letting go most of the way through still hits", () => {
  const s = createSwipe({ full: 200 });
  s.start(0, 0, 0);
  for (const p of line(0, 0, 0, 150, 0, 0.4)) s.move(...p);
  assert.deepEqual(s.end(0, 145, 0.5), { cancel: true });
  const tap = createSwipe({ full: 200 });
  tap.start(0, 0, 0);
  assert.equal(tap.end(3, 4, 0.1), null);
  const late = createSwipe({ full: 200 });
  late.start(0, 0, 0);
  for (const p of line(0, 0, 0, 200, 0, 0.4)) late.move(...p);
  for (const p of line(0, 200, 0, 40, 0.4, 0.55).slice(1)) assert.equal(late.move(...p), null, "not through the ball yet");
  const r = late.end(0, 40, 0.56);
  assert.ok(r && !r.cancel && r.power === 1, "80% of the way back up counts as the strike");
});

test("golf swipe: pulling back down mid-push is still the backswing; the gamepad's stick must push past centre", () => {
  const s = createSwipe({ full: 200 });
  s.start(0, 0, 0);
  for (const p of line(0, 0, 0, 120, 0, 0.3)) s.move(...p);
  for (const p of line(0, 120, 0, 90, 0.3, 0.35).slice(1)) s.move(...p);
  assert.equal(s.phase, "through");
  for (const p of line(0, 90, 0, 200, 0.35, 0.6).slice(1)) s.move(...p);
  assert.equal(s.phase, "back");
  assert.equal(s.back, 1);
  const stick = createSwipe({ full: 100, follow: 35 });
  stick.start(0, 0, 0);
  for (const p of line(0, 0, 0, 100, 0, 0.3)) stick.move(...p);
  let r = null;
  for (const p of line(0, 100, 0, -20, 0.3, 0.42).slice(1)) r ||= stick.move(...p);
  assert.equal(r, null, "back to centre (a stick let go springs there) is not a strike");
  for (const p of line(0, -20, 0, -100, 0.42, 0.46).slice(1)) r ||= stick.move(...p);
  assert.ok(r && r.power === 1 && r.acc === 0, "pushed through: the strike");
});
