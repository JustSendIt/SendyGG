// The headset's clock of its graphics chip (public/js/vr/clock.js): asked now and then, read when it's through, never waited for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../../public/js/vr/clock.js";

/** A chip that answers `after` pictures later, how long each took it: times. */
function chip(times, { after = 2, has = true } = {}) {
  const it = { asked: 0, open: false, disjoint: false, n: 0, live: 0, gl: null, marks: 0, slow: 0 };
  it.gl = {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, getExtension: (k) => (has && k === "EXT_disjoint_timer_query_webgl2" ? { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 } : null),
    createQuery: () => (it.live++, { ms: times[it.asked++ % times.length] }), deleteQuery: () => it.live--,
    beginQuery: (_, q) => (assert.ok(!it.open, "one at a time"), (it.open = q)), endQuery: () => (assert.ok(it.open), (it.open.at = it.n), (it.open = null)),
    getQueryParameter: (q, what) => (what === 1 ? it.n - q.at >= after : (assert.ok(it.n - q.at >= after, "nobody waits for the chip"), q.ms * 1e6)),
    getParameter: () => it.disjoint,
    SYNC_GPU_COMMANDS_COMPLETE: 5, SYNC_STATUS: 6, SIGNALED: 7, isContextLost: () => false,
    fenceSync: () => (it.marks++, { at: it.n }), getSyncParameter: (m) => (it.n - m.at > it.slow ? 7 : 8), deleteSync: () => it.marks--,
  };
  it.pictures = (c, k) => { for (let i = 0; i < k; i++) c.begin(it.gl), c.end(), it.n++; };
  /** The same with a word at the start of each and one at its end: what's said at the starts. */
  it.said = (c, k) => Array.from({ length: k }, () => { const was = c.next(); c.sent(it.gl), it.n++; return was; });
  return it;
}

test("vr: the chip is asked now and then how long it has a picture, and nobody waits for the answer", () => {
  const c = createClock({ every: 10 }), a = chip([9, 30, 11, 10, 12]);
  assert.equal(c.ms, 0), a.pictures(c, 9), assert.equal(a.asked, 0), a.pictures(c, 60);
  assert.equal(a.asked, 6), assert.equal(c.ms, 11, "one that's far off is no matter"), assert.ok(a.live <= 1, "none is left lying about");
  // (its time isn't to be had: it slept, or was at something else)
  const b = chip([7]);
  (b.disjoint = true), b.pictures(c, 40), assert.equal(c.ms, 0, "another chip: nothing's known of it yet"), (b.disjoint = false), b.pictures(c, 20), assert.equal(c.ms, 7);
});

test("vr: a chip that can't say, says nonsense or never answers is no trouble", () => {
  const c = createClock({ every: 1 }), none = chip([1], { has: false });
  none.pictures(c, 50), assert.deepEqual([c.ms, none.asked], [0, 0]);
  const odd = chip([0, NaN, 5e6]);
  odd.pictures(c, 50), assert.equal(c.ms, 0);
  const slow = chip([5], { after: 1e9 });
  slow.pictures(c, 500), assert.ok(slow.asked <= 4, `${slow.asked} asked`), assert.equal(c.ms, 0);
});

test("vr: any chip says whether it's still at the last picture as the next begins, one in four of them, two sheets or not", () => {
  const c = createClock(), quick = chip([1], { has: false });
  assert.equal(c.behind, 0);
  const said = quick.said(c, 41);
  assert.deepEqual([said.filter((v) => v === null).length, said.filter((v) => v === false).length, c.behind], [31, 10, 0], "through each time");
  const late = chip([1]);
  late.slow = 1;
  const d = createClock(), more = late.said(d, 41);
  assert.deepEqual([more.filter((v) => v === true).length, d.behind], [10, 1]), assert.ok(late.marks <= 1, "none is left lying about");
  late.slow = 0, late.said(d, 40), assert.equal(d.behind, 0.5);
  // (a chip that let go of everything is asked nothing)
  const gone = createClock();
  gone.sent({ isContextLost: () => true }), gone.sent({ isContextLost: () => true }), gone.sent({ isContextLost: () => true }), gone.sent({ isContextLost: () => true }), assert.equal(gone.next(), null);
});
