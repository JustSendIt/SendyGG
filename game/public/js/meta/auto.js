// Auto (Settings → Graphics): the best picture this device can hold on a page, and as many of them a second as its screen shows.
// The headset's governor (vr/govern.js) steers it, with a screen's own steps. What's late decides what gives:
//   the graphics chip:  the picture gets a little less sharp, never so much that you'd see its dots (crisp());
//   the page itself:    a smaller picture would be no use to it (it would only be blurred for nothing), so there's less in it:
//                       first what nobody misses (shadows made anew in every other picture, the farthest grass), then more;
//   whatever helps:     on a screen of 120 or more, an even 60 a second rather than 70 to 110 by turns.
// What held in a place on this screen is where it begins the next time.
import { createGovernor } from "../vr/govern.js";

/** How sharp, × the screen's own dots. */
export const SHARPS = [0.5, 0.58, 0.66, 0.75, 0.85, 1];
/** The dots a page's px takes for a picture to look clean: a screen's own where it has one, and of a fine one's about half of what's beyond. */
export const crisp = (dpr) => (dpr <= 1 ? dpr : 1 + (Math.min(3, dpr) - 1) * 0.45);
const placeIn = (dpr, least) => SHARPS.findIndex((s) => Math.min(3, dpr) * s >= least - 0.03);

/**
 * What's in the picture, step by step (as LADDER, perf.js; every: the shadows are made anew in every so-manieth picture; tier: how
 * much detail is built, meta/engine.js TIERS). base: the device's own detail. whole: never without shadows, nor another tier (a headset's page).
 */
export function fullOf(base, whole = false) {
  const all = [
    { shadow: 1, bloom: true, grass: 1, dist: 1, every: 1, tier: base },
    { shadow: 1, bloom: true, grass: 0.9, dist: 1, every: 2, tier: base },
    { shadow: 1, bloom: true, grass: 0.75, dist: 0.9, every: 2, tier: base },
    { shadow: 0.5, bloom: true, grass: 0.6, dist: 0.8, every: 3, tier: base },
    { shadow: 0.5, bloom: false, grass: 0.4, dist: 0.7, every: 3, tier: base },
  ];
  if (!whole) for (let t = base; t > 0; t--) all.push({ shadow: 0, bloom: false, grass: 0.25, dist: 0.6, every: 1, tier: t });
  return all;
}
const SOFT = 3; // (up to there you'd have to look for what's missing)

const KEY = "sendy.look", store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};
const all = () => {
  try {
    const o = JSON.parse(store()?.getItem(KEY));
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
};
/** What held in each place on each screen: { "world 1512x982@2": { sharp, less, half } }. */
export const kept = {
  get(at) {
    const o = all()[at], ok = (v, n) => Number.isInteger(v) && v >= 0 && v < n;
    return o && ok(o.sharp, SHARPS.length) && ok(o.less, 9) && ok(o.half ?? 0, 4) ? { sharp: o.sharp, less: o.less, half: o.half ?? 0 } : null;
  },
  set(at, { sharp, less, half = 0 }) {
    const o = all(), now = { sharp, less, half };
    if (JSON.stringify(o[at]) === JSON.stringify(now)) return;
    delete o[at], (o[at] = now);
    for (const old of Object.keys(o).slice(0, -30)) delete o[old];
    try {
      store()?.setItem(KEY, JSON.stringify(o));
    } catch {}
  },
};

/**
 * base: the detail the device starts with (1–3); touch: a phone or tablet (it starts a little under everything, at 60 a second);
 * whole: a headset's page; dpr(): the screen's dots a px; at(): the name it's remembered by ("": it isn't).
 * → { frame(ms, work): the new step when its look has changed, else -1, budget, slower, look, step, steps, last, reset() }, a pacer's auto (perf.js).
 */
export function createAuto({ base = 3, touch = false, whole = false, dpr = () => globalThis.devicePixelRatio || 1, at = () => "" } = {}) {
  const full = fullOf(base, whole), last = full.length - 1;
  let budget = 1000 / 60, screen = 1000 / 60, g = null, saved = 0;
  // (a finger's width of time over 60 a second is enough: 120 → 60, 144 → 72, 240 → 120, 80, 60; a screen of 60 or 90 has its own)
  const halves = () => Math.max(0, Math.floor(1000 / screen / 58) - 1);
  function begin(from = null) {
    const d = dpr();
    const floor = placeIn(d, crisp(d)), deep = Math.min(floor, placeIn(d, Math.min(1, d) * 0.75));
    g = createGovernor({
      screen: true, sharps: SHARPS, usual: SHARPS.length - 1, floor, deep, full, soft: Math.min(SOFT, last), halves,
      from: from ?? (touch ? { sharp: Math.max(floor, 3), less: 1 } : {}),
      settle: (a, b) => (full[a].tier !== full[b].tier ? 6 : 2), // (parts of the world are made anew)
    });
    g.pause(4); // (the first seconds, while a place fills in, say nothing)
  }
  const from = at() ? kept.get(at()) : null;
  begin(from && { ...from, less: Math.min(last, from.less) });
  let first = touch && !from;
  return {
    /** ms there are for a picture: the pacer tells, the screen's own time for one × slower. */
    get budget() {
      return budget;
    },
    set budget(ms) {
      if (ms > 0) budget = ms;
    },
    /** The screen's own time for a picture, ms (the pacer's too). */
    set screen(ms) {
      if (ms > 0) screen = ms;
    },
    /** Every so-manieth of the screen's pictures is drawn. */
    get slower() {
      return g.slower;
    },
    /** What the picture is now: { scale, shadow, bloom, grass, dist, every, tier }. */
    get look() {
      return { scale: g.sharp, ...full[g.less] };
    },
    /** How much it has given up in all (0: nothing), and the most it can. */
    get step() {
      return SHARPS.length - 1 - g.state.sharp + g.less + g.slower - 1;
    },
    get steps() {
      return SHARPS.length + last;
    },
    get last() {
      return { avg: g.seen.avg, late: g.seen.late, busy: g.seen.own };
    },
    frame(ms, work) {
      // (a phone of 120 a second starts at an even 60: its battery and its warmth; it goes on from there if there's plenty of room)
      if (first && screen < 1000 / 60 - 2) (first = false), begin({ ...g.state, half: halves() });
      const moved = g.frame(ms, work, budget);
      if (g.steady > 12 && (saved += ms) > 5000 && at()) (saved = 0), kept.set(at(), g.state);
      return moved ? this.step : -1;
    },
    /** Another picture altogether (another screen, back from a headset): what's been seen says nothing of it. */
    reset() {
      begin(g.state);
      return this.step;
    },
    pause: (n) => g.pause(n),
  };
}
