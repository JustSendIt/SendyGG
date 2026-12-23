// Send Golf's swipe swing: the course is the trackball. Pull down to take the club back (how far you pull is how far it
// goes: the ring on the course moves out as you pull), then push straight up through where you started to hit it. The
// push is the strike: straight up is straight, drifting left pulls it and hooks it, drifting right pushes and slices,
// and a lazy, slow push comes up short. Pulled past full, the ball goes further but any drift is punished harder
// (physics.js launchOf). A gamepad's right stick swings the same way. Pure: numbers in, numbers out (golf.test.mjs).

/** How a swipe is judged. `full`: the pull (px) for full power; `follow`: how far past the start the push must reach. */
export function createSwipe({ full = 200, follow = 0, putt = false } = {}) {
  const S = { phase: "idle", x0: 0, y0: 0, top: 0, xTop: 0, tTop: 0, tGo: null, yGo: 0, last: null, back: 0 };
  const start = (x, y, t) => Object.assign(S, { phase: "back", x0: x, y0: y, top: 0, xTop: x, yTop: y, tTop: t, tGo: null, yGo: 0, last: { x, y, t }, back: 0 });
  /** The pull so far as power: 0 at the start, 1 at a full pull, up to 1.1 past it. */
  const pullOf = (dy) => Math.max(0, Math.min(1.1, dy / full));
  function judge(xc, tc) {
    const b = Math.max(0.05, pullOf(S.top));
    // tempo: a crisp push covers the pull in well under half a second (a short chip's in less); slower comes up short.
    // It's the push's own pace, timed from where it left the top: a pause at the top of the backswing costs nothing.
    const need = 0.18 + 0.27 * Math.min(1, b), want = (S.top + follow) / need;
    const go = S.tGo ?? S.tTop, from = S.tGo === null ? S.top : S.yGo;
    const k = Math.min(1, (from + follow) / Math.max(0.001, tc - go) / want);
    const power = Math.max(0.05, b * (0.7 + 0.3 * k));
    // the line: the push's drift off straight up, in degrees, with a little give (nobody pushes dead straight)
    // (pulled past full there's no give at all: the extra distance costs you any drift)
    const deg = (Math.atan2(xc - S.xTop, Math.max(1, S.yTop - S.y0)) * 180) / Math.PI, give = (putt ? 3 : 2.5) * Math.max(0, 1 - Math.max(0, b - 1) * 10), per = putt ? 14 : 10;
    const off = Math.sign(deg) * Math.max(0, Math.abs(deg) - give);
    const acc = Math.max(-3, Math.min(3, off / per));
    const how = Math.abs(acc) > 1 ? (acc < 0 ? "Hooked it left" : "Sliced it right") : k < 0.9 ? "Lazy push: short" : Math.abs(acc) < 0.3 ? "Pure!" : acc < 0 ? "Pulled a touch left" : "Pushed a touch right";
    S.phase = "idle";
    return { power, acc, tempo: k, deg, how, pure: Math.abs(acc) < 0.3 && k >= 0.9 };
  }
  /** A move: returns the result when this move completes the strike, else null. */
  function move(x, y, t) {
    if (S.phase === "idle") return null;
    const dy = y - S.y0;
    if (S.phase === "back") {
      if (dy > S.top) (S.top = dy), (S.xTop = x), (S.yTop = y), (S.tTop = t);
      // the push's start: its first move off the top (resting there, or pulling deeper, it hasn't started)
      if (dy >= S.top - 2) S.tGo = null;
      else if (S.tGo === null) (S.tGo = t), (S.yGo = dy);
      S.back = pullOf(S.top);
      // coming back up by a clear margin from a real pull: the push has begun
      if (S.top >= full * 0.06 && dy < S.top - Math.max(8, full * 0.08)) S.phase = "through";
    } else if (S.phase === "through" && dy > S.top) {
      // pulled down again past the old top: it's still the backswing
      (S.phase = "back"), (S.top = dy), (S.xTop = x), (S.yTop = y), (S.tTop = t), (S.tGo = null), (S.back = pullOf(dy));
    }
    let out = null;
    if (S.phase === "through" && dy <= -follow) {
      // through the start line: the strike, timed where it crossed (between the last move and this one)
      const L = S.last, ly = L.y - S.y0, f = ly > dy ? Math.max(0, Math.min(1, (ly + follow) / (ly - dy))) : 1;
      out = judge(L.x + (x - L.x) * f, L.t + (t - L.t) * f);
    }
    S.last = { x, y, t };
    return out;
  }
  return {
    start,
    move,
    get phase() {
      return S.phase;
    },
    /** The pull now, as power (the meter and the ring follow it). */
    get back() {
      return S.back;
    },
    /** Where the stroke began and its deepest point (px), for the guide on screen. */
    get marks() {
      return { x0: S.x0, y0: S.y0, top: S.top, xTop: S.xTop };
    },
    /**
     * Let go: the result if the push got most of the way back (counted where it was let go), `{ cancel }` for a pull
     * let go without a push (nothing is hit), or null for something too small to be a swing (a tap: the page aims).
     */
    end(x, y, t) {
      if (S.phase === "idle") return null;
      const r = move(x, y, t);
      if (r) return r;
      const was = S.phase, dy = y - S.y0, pulled = S.top;
      S.phase = "idle";
      if (pulled < full * 0.06) return null;
      if (was === "through" && pulled - dy >= pulled * 0.6) return judge(x, t);
      return { cancel: true };
    },
    cancel() {
      S.phase = "idle";
      S.back = 0;
    },
  };
}
