// One queue for every animation frame on the page. In a headset the browser's own requestAnimationFrame slows down or
// stops (the headset has a clock of its own, 72 to 120 a second), and every game here, its HUD and its menus run on it.
// So from the moment a page with a 3D world opens, each request goes through this queue: on a screen the browser runs
// it as ever, one native request each; in VR the headset's clock runs whatever is waiting (session.js), so no game
// needs a loop of its own for VR.
const FIRST = 2 ** 20; // (our ids start here: a smaller one was given out before we were)
const live = new Map(); // id → { fn, nid: the browser's own id, 0 while VR runs it }
let n = FIRST, inVr = false, native = null, cancel = null;
let still = 0, beating = false; // headset frames since the browser last had one of its own
const beat = () => {
  still = 0;
  beating = inVr;
  if (inVr) native(beat);
};

// The browser's clock and the headset's needn't agree, and a game that's handed a time before its last one steps backwards
// (its camera flung off, for good): whichever of them runs the page, its time only ever goes on.
// (Safari counts a headset's frames from the session's start, the page from its own; and a browser's own frame clock may
// have stood still meanwhile. So from the first visit on, the gap to the page's clock is found anew at every change of
// hands: the smallest one seen, as a frame that runs late only makes it look larger)
let last = 0, skew = 0, been = false;
const told = (t) => {
  if (been) skew = Math.min(skew, performance.now() - t);
  return (last = Math.max(last, t + skew));
};

const ask = (id, e) => {
  e.nid = native((t) => {
    if (live.get(id) !== e || inVr) return;
    live.delete(id);
    e.fn(told(t));
  });
};

/** Puts the queue in place of the page's requestAnimationFrame (once; only where a browser knows headsets at all). */
export function installFrames(win = globalThis) {
  if (native || typeof win.requestAnimationFrame !== "function") return false;
  native = win.requestAnimationFrame.bind(win);
  cancel = win.cancelAnimationFrame.bind(win);
  win.requestAnimationFrame = (fn) => {
    const id = ++n, e = { fn, nid: 0 };
    live.set(id, e);
    if (!inVr) ask(id, e);
    return id;
  };
  win.cancelAnimationFrame = (id) => {
    const e = live.get(id);
    if (!e) return void (id <= FIRST && cancel(id));
    live.delete(id);
    if (e.nid) cancel(e.nid);
  };
  return true;
}

export const frames = {
  get inVr() {
    return inVr;
  },
  get waiting() {
    return live.size;
  },
  /** Whether the browser has stopped drawing the page while the headset draws (about a quarter of a second of it). */
  get quiet() {
    return inVr && still > 18;
  },
  /** The headset has the clock: what was waiting on the browser waits on run() now. */
  start() {
    if (inVr || !native) return;
    inVr = been = true;
    skew = Infinity;
    for (const e of live.values()) if (e.nid) cancel(e.nid), (e.nid = 0);
    still = 0;
    if (!beating) (beating = true), native(beat);
  },
  /** One headset frame: everything that was waiting when it began (what those ask for is the next frame's). */
  run(time) {
    const t = told(time);
    still++;
    for (const id of [...live.keys()]) {
      const e = live.get(id);
      if (!e) continue; // (cancelled by one before it)
      live.delete(id);
      try {
        e.fn(t);
      } catch (err) {
        // (one that throws never stops the rest, as in the browser's own)
        if (globalThis.reportError) globalThis.reportError(err);
        else console.error(err);
      }
    }
  },
  /** Back on the screen: the browser runs what's waiting. */
  stop() {
    if (!inVr) return;
    inVr = false;
    skew = Infinity;
    for (const [id, e] of live) ask(id, e);
  },
};
