// How smoothly the game draws, shared by Sendy's Universe (meta/engine.js, world.js) and the realm engine
// (realm/world3d/main.js: the Kingdom Realm, the Colosseum and the Sendlands).
//
//   PERF, setPerf(patch)     the player's two choices (Settings → Graphics), kept per browser (localStorage
//                            "sendy.perf"): fps (show the frame counter) and cap (0 Unlimited: every frame the screen
//                            refreshes, the most a browser draws; or 30, 60, 90, 120, 144 a second). setPerf saves and
//                            fires "sendy:perf" (another tab hears it through the storage event).
//   LADDER, pixelRatio()     the auto lag handler's steps, best first: the render scale (× the device's own pixel
//                            ratio: step 0 is its full resolution), the shadows (× the map's size, 0 none), the bloom
//                            pass, the grass (× how much is drawn) and the draw distance (×). Each engine applies a
//                            step its own way.
//   createAutoQuality(o)     the handler: frame(ms, work) for every drawn frame answers a new step (or -1). Frames that
//                            drop step it down at once (two steps when far behind); a run of frames on time steps it up
//                            one (4 s; twice that when the frames are nearly all work), and a climb that doesn't hold
//                            doubles the wait before that step is tried again (up to two minutes), so the picture never
//                            flickers between two. Three steps down that buy nothing (the picture isn't what's slow,
//                            and it still plays at half the screen's rate or better) are taken back, and it stays there a
//                            minute, longer each time, unless it gets worse.
//   createPacer(o)           one per render loop: begin(now) first in every animation frame (false: the cap skips this
//                            one), end() after the frame is drawn. It learns the screen's refresh rate, times the frames
//                            for the counter and the handler, and holds the target: the refresh, or the cap if lower.
//   fpsBadge(parent, pacer)  the small counter (shown while PERF.fps), on the text floor: fixed over the view, or inline
//                            in a row of the page's own (inline: true).
//
// For tests, perfDebug.lag (ms per million pixels drawn) busy-waits that long after each frame: a forced slowdown that
// eases as the render scale comes down, as a GPU's would. It imports nothing, so the Node tests load it.

export const CAPS = [0, 30, 60, 90, 120, 144];
const KEY = "sendy.perf";
export const PERF = { fps: false, cap: 0 };
export const perfDebug = { lag: 0 };

const store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // storage blocked (a private window, cleared site data)
  }
};
function tidy(o) {
  PERF.fps = o?.fps === true;
  PERF.cap = CAPS.includes(o?.cap) ? o.cap : 0;
}
export function loadPerf() {
  try {
    tidy(JSON.parse(store()?.getItem(KEY) || "{}"));
  } catch {
    tidy({});
  }
  return { ...PERF };
}
export function setPerf(patch = {}) {
  tidy({ ...PERF, ...patch });
  try {
    store()?.setItem(KEY, JSON.stringify(PERF));
  } catch {}
  globalThis.dispatchEvent?.(new Event("sendy:perf"));
  return { ...PERF };
}
loadPerf();
globalThis.addEventListener?.("storage", (e) => {
  if (e.key !== KEY) return;
  loadPerf();
  globalThis.dispatchEvent?.(new Event("sendy:perf"));
});

export const LADDER = [
  { scale: 1, shadow: 1, bloom: true, grass: 1, dist: 1 }, // the full picture, at the device's own resolution
  { scale: 0.85, shadow: 1, bloom: true, grass: 1, dist: 1 },
  { scale: 0.75, shadow: 1, bloom: true, grass: 0.8, dist: 1 },
  { scale: 0.75, shadow: 0.5, bloom: true, grass: 0.65, dist: 0.9 },
  { scale: 0.65, shadow: 0.5, bloom: false, grass: 0.5, dist: 0.85 },
  { scale: 0.55, shadow: 0, bloom: false, grass: 0.35, dist: 0.75 },
  { scale: 0.5, shadow: 0, bloom: false, grass: 0.2, dist: 0.65 },
];
export const MAX_PR = 3, MIN_PR = 0.6;
/** The pixel ratio to draw at: the device's own (to MAX_PR) × the step's scale, never under MIN_PR (or the device's). */
export const pixelRatio = (dpr, scale = 1) => {
  const d = Math.min(MAX_PR, dpr > 0 ? dpr : 1);
  return Math.max(Math.min(MIN_PR, d), d * scale);
};

/**
 * The auto lag handler. steps: how many (the engine's LADDER, plus any it adds under it); start: where it begins.
 * window: s of frames judged at a time; hold: s of room before a first climb; maxHold: the longest wait it grows to;
 * settle(from, to): how many windows after a change go unjudged (1; more for a change that rebuilds things).
 */
export function createAutoQuality({ steps = LADDER.length, start = 0, window = 0.5, hold = 4, maxHold = 120, settle: settleOf = () => 1 } = {}) {
  const top = steps - 1;
  let step = Math.max(0, Math.min(top, start)), budget = 1000 / 60;
  let acc = 0, n = 0, late = 0, work = 0, bad = 0, good = 0, clock = 0, upAt = -Infinity, upTo = -1;
  let settle = 2; // the first second (shaders compiling, the world filling in) doesn't count
  const need = new Array(steps).fill(hold); // s of room before climbing to step i (doubled each time a climb to it fails)
  let fall = null, held = null, stay = 60; // where a descent began ({ step, avg }), and one found to be no use ({ avg, until })
  const last = { avg: 0, late: 0, busy: 0 }; // the last window judged (ms, share, ms)
  const clear = () => (acc = n = late = work = 0);
  return {
    get step() {
      return step;
    },
    /** The frame time to hold (ms): the screen's refresh, or the cap's if that's longer. */
    get budget() {
      return budget;
    },
    set budget(ms) {
      if (ms > 0) budget = ms;
    },
    /** The last window judged: { avg, late, busy } (the counter's tip, tests). */
    get last() {
      return last;
    },
    /** s of room each step needs before a climb to it (tests). */
    get need() {
      return need.slice();
    },
    /** A drawn frame: ms since the last one, and the ms of work in it. Answers the new step when it moves, else -1. */
    frame(ms, w = ms) {
      if (!(ms > 0) || ms > 250) return clear(), -1; // a pause (a hidden tab, a load, a menu): not lag
      clock += ms / 1000;
      acc += ms;
      n++;
      work += w;
      if (ms > budget * 1.5) late++;
      if (acc < window * 1000) return -1;
      const avg = acc / n, lateK = late / n, busy = work / n;
      clear();
      (last.avg = avg), (last.late = lateK), (last.busy = busy);
      if (settle > 0) return settle--, -1; // the window after a change (new buffers, a recompile) doesn't count
      const far = avg > budget * 1.5;
      if (far || avg > budget * 1.12 || lateK > 0.1) {
        bad++;
        good = 0;
      } else {
        bad = 0;
        // room: on time with none late; a frame that's nearly all work counts half (a climb then needs twice as long)
        good = avg < budget * 1.05 && lateK < 0.04 ? good + (busy < budget * 0.85 ? 1 : 0.5) : 0;
        fall = null;
      }
      if (held && (clock > held.until || avg > held.avg * 1.25 || avg > budget * 2 || !bad)) held = null;
      if (held) return -1;
      if (bad && fall && step - fall.step >= 3) {
        if (avg > fall.avg * 0.92 && avg <= budget * 2) {
          const from = step;
          step = fall.step;
          held = { avg: fall.avg, until: clock + stay };
          stay = Math.min(600, stay * 2);
          (fall = null), (bad = good = 0), (upTo = -1);
          settle = settleOf(from, step);
          return step;
        }
        fall = null; // (it helped: the next three are judged from here)
      }
      if ((far || bad >= 2) && step < top) {
        fall ??= { step, avg };
        // a climb that didn't hold: twice as long before that step is tried again
        if (upTo === step && clock - upAt < 10) need[step] = Math.min(maxHold, need[step] * 2);
        const from = step;
        step = Math.min(top, step + (avg > budget * 1.8 ? 2 : 1));
        bad = good = 0;
        settle = settleOf(from, step);
        upTo = -1;
        return step;
      }
      if (step > 0 && good * window >= need[step - 1]) {
        step--;
        upAt = clock;
        upTo = step;
        bad = good = 0;
        settle = settleOf(step + 1, step);
        return step;
      }
      return -1;
    },
    /** Starts again at `to` (a resize, a pinned level let go), forgetting the window but not the failed climbs. */
    reset(to = step) {
      step = Math.max(0, Math.min(top, to));
      clear();
      bad = good = 0;
      fall = held = null;
      settle = 1;
      return step;
    },
  };
}

/** The cap: ready(now, cap) says whether to draw this animation frame (now: its time stamp, ms; cap 0 is unlimited). */
export function createCapper() {
  let next = 0;
  return {
    ready(now, cap) {
      if (!cap) return (next = 0), true;
      const iv = 1000 / cap;
      if (now < next - 1) return false; // (1 ms of slack: frame stamps jitter)
      next = now - next > iv ? now + iv : next + iv; // in step with the cap's own beat, unless far behind it
      return true;
    },
  };
}

/** The screen's refresh period (ms): the shortest steady animation-frame interval (a median of 5) since reset(). */
export function createRate() {
  const ring = [];
  let best = Infinity;
  return {
    tick(ms) {
      if (!(ms > 0) || ms > 250) return;
      ring.push(ms);
      if (ring.length > 5) ring.shift();
      if (ring.length === 5) best = Math.min(best, [...ring].sort((a, b) => a - b)[2]);
    },
    get period() {
      return best === Infinity ? 1000 / 60 : Math.max(1000 / 360, best);
    },
    reset() {
      ring.length = 0;
      best = Infinity;
    },
  };
}

/** A headset, while it has the picture (vr/session.js): how many it takes a second (0: it doesn't say). */
export const headset = { on: false, hz: 0 };
const now = () => globalThis.performance?.now() ?? Date.now();
/** One per render loop. auto: a createAutoQuality (or null: a level is pinned); pixels(): the drawing buffer's size. */
export function createPacer({ auto = null, pixels = () => 0 } = {}) {
  const cap = createCapper(), rate = createRate();
  const meter = { fps: 0, n: 0, t: 0, frames: 0 };
  let lastRaf = 0, lastDraw = 0, t0 = 0, interval = 0, open = false, worn = false;
  globalThis.addEventListener?.("resize", () => rate.reset()); // (a move to another screen)
  return {
    auto,
    rate,
    meter,
    /** First thing in every animation frame (now: its time stamp, ms): false when the cap skips this one. */
    begin(t) {
      // (into a headset or out of it: another screen, with a rate and a clock of its own)
      if (headset.on !== worn) (worn = headset.on), rate.reset(), (lastRaf = lastDraw = 0), this.auto?.reset();
      if (lastRaf) rate.tick(t - lastRaf);
      lastRaf = t;
      if (!worn && !cap.ready(t, PERF.cap)) return false; // (a headset sets its own pace)
      // (Auto holds an even beat, every other picture of a fast screen, where it can't hold them all: meta/auto.js)
      if (!worn && this.auto?.slower > 1 && lastDraw && t - lastDraw < (this.auto.slower - 0.5) * rate.period) return false;
      interval = lastDraw ? t - lastDraw : 0;
      lastDraw = t;
      t0 = now();
      open = true;
      return true;
    },
    /** After the frame is drawn: the counter and the handler see it. Answers the handler's new step, or -1 (also for a
     * draw with no begin before it). busy: the ms since the last one that went into building the world (engine/breath.js):
     * a frame that's late for that says nothing about the graphics. */
    end(busy = 0) {
      if (!open) return -1; // a draw outside the loop (a photo, a test's read): not a frame
      open = false;
      if (perfDebug.lag > 0) {
        const until = now() + (perfDebug.lag * pixels()) / 1e6;
        while (now() < until);
      }
      const work = now() - t0;
      meter.frames++;
      if (interval > 0 && interval < 250) {
        meter.n++;
        meter.t += interval;
        if (meter.t >= 500) (meter.fps = (1000 * meter.n) / meter.t), (meter.n = meter.t = 0);
      }
      if (!this.auto) return -1;
      // (no headset shows fewer than 60 a second: slower than that is lag, never its rate)
      const least = PERF.cap ? 1000 / PERF.cap : 0;
      this.auto.screen = Math.max(rate.period, least);
      this.auto.budget = worn ? (headset.hz > 0 ? 1000 / headset.hz : Math.min(1000 / 60, Math.max(1000 / 90, rate.period))) : Math.max(rate.period * (this.auto.slower ?? 1), least);
      return this.auto.frame(busy > 0 && interval > this.auto.budget ? Math.max(this.auto.budget, interval - busy) : interval, work);
    },
  };
}

/** The frame counter, shown while PERF.fps: a small box fixed over the view (style places it), or inline in parent. */
export function fpsBadge(parent, pacer, { label = () => "", style = "", inline = false } = {}) {
  const el = document.createElement("div");
  el.className = "sendy-fps";
  el.setAttribute("aria-hidden", "true"); // (a number that changes twice a second: for the eye only)
  el.style.cssText = `${inline ? "" : "position:fixed;z-index:60;"}pointer-events:none;padding:2px 8px;border-radius:8px;background:rgba(10,6,20,.72);color:#c6f000;font:700 max(var(--text-floor, 14px), .8rem)/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;${style}`;
  const show = (on) => ((el.hidden = !on), (el.style.display = on ? (inline ? "inline-block" : "") : "none"));
  show(PERF.fps);
  parent.append(el);
  let at = 0;
  return {
    el,
    /** Every frame (cheap: it writes twice a second). */
    update(t) {
      if (el.hidden !== !PERF.fps) show(PERF.fps);
      if (!PERF.fps || t - at < 500) return;
      at = t;
      const text = `${Math.round(pacer.meter.fps)} FPS${label()}`;
      if (el.textContent !== text) el.textContent = text;
    },
    dispose() {
      el.remove();
    },
  };
}
