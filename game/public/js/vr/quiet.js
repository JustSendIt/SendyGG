// While a headset has the picture, its browser may stop drawing the page itself: no frames of its own, so nothing that
// waits on them comes either. A menu that fades in stays unseen, a pop-up that goes away once its fade ends never goes,
// a smooth scroll never moves, and nobody hears that something changed its size. The page is still there and still
// shown in VR (screen.js), so VR moves it along itself: only while the browser is quiet (frames.quiet), and once it
// draws again everything is the browser's own.
const RATE = 1000 / 30; // ms between two steps of what moves
const NET = 250; // ms from one look at what's moving to the next, while nothing says there's more of it

export function createQuiet({ quiet, doc = document, win = window }) {
  let began = new WeakMap(), sized = new Set(), seen = new Set(), last = -1e9, n = 0, going = [], looked = -1e9, woke = true;

  /** It's over: what waits for the end hears of it, as it would from the browser. */
  function end(a) {
    a.finish(); // (settles a.finished; the events come with a frame, so never)
    const to = a.effect.target, more = { bubbles: true, pseudoElement: a.effect.pseudoElement ?? "" };
    if (a.animationName !== undefined) to?.dispatchEvent(new win.AnimationEvent("animationend", { ...more, animationName: a.animationName }));
    else if (a.transitionProperty !== undefined) to?.dispatchEvent(new win.TransitionEvent("transitionend", { ...more, propertyName: a.transitionProperty }));
    else a.dispatchEvent(new win.AnimationPlaybackEvent("finish", { currentTime: a.currentTime }));
  }

  const size = (el) => {
    const cs = win.getComputedStyle(el), px = (v) => parseFloat(v) || 0;
    const w = el.clientWidth ? el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight) : 0, h = el.clientHeight ? el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom) : 0;
    return w || h ? [w, h] : ((b) => [b.width, b.height])(el.getBoundingClientRect());
  };

  return {
    /** The page is another than it was: something may have begun to move on it. */
    wake: () => (woke = true),
    /** Each headset frame. True: something moved that ends (the screen reads the page again). */
    step(now) {
      if (!quiet()) return n && ((began = new WeakMap()), (n = 0), (going = []), (woke = true)), false;
      if (now - last < RATE) return false;
      last = now;
      n++;
      let moved = false;
      // (to say which there are the browser works out how all of the page looks: that's a good part of a picture's time)
      if (woke || now - looked > NET) (going = doc.getAnimations()), (looked = now), (woke = false);
      for (const a of going) {
        const rate = a.playbackRate, t0 = a.currentTime;
        if (a.playState !== "running" || !(rate > 0) || !a.effect || (t0 !== null && typeof t0 !== "number")) continue; // (nor one that runs with a scroll)
        if (!began.has(a)) began.set(a, now - (t0 ?? 0) / rate);
        const over = a.effect.getComputedTiming().endTime, t = (now - began.get(a)) * rate;
        if (over === Infinity) {
          if (n % 4 === 0) a.currentTime = t; // (one that never ends is only for show: it needn't be smooth)
          continue;
        }
        moved = true;
        t < over ? (a.currentTime = t) : (end(a), (woke = true));
      }
      if (n % 4 === 0) {
        for (const o of sized) o.look();
        for (const o of seen) o.look();
      }
      return moved;
    },
    /** Stands in for what waits on a frame, made while in VR. own(object, key, descriptor) puts it back at the end. */
    take(own) {
      const E = win.Element.prototype;
      // (a smooth scroll needs frames: here it's at once)
      for (const k of ["scrollIntoView", "scrollTo", "scrollBy"]) {
        const was = E[k];
        own(E, k, { writable: true, value(...a) {
          return a[0] && typeof a[0] === "object" ? was.call(this, { ...a[0], behavior: "instant" }) : was.apply(this, a);
        } });
      }
      for (const k of ["scroll", "scrollTo", "scrollBy"]) {
        const was = win[k];
        if (was) own(win, k, { writable: true, value: (...a) => (a[0] && typeof a[0] === "object" ? was.call(win, { ...a[0], behavior: "instant" }) : was.apply(win, a)) });
      }
      const watcher = (Native, list, look) => class extends Native {
        #of = new Map();
        #fn;
        constructor(fn, o) {
          super(fn, o);
          this.#fn = fn;
        }
        observe(el, o) {
          super.observe(el, o);
          this.#of.set(el, null);
          list.add(this);
        }
        unobserve(el) {
          super.unobserve(el);
          this.#of.delete(el);
          if (!this.#of.size) list.delete(this);
        }
        disconnect() {
          super.disconnect();
          this.#of.clear();
          list.delete(this);
        }
        look() {
          const news = [];
          for (const [el, was] of this.#of) {
            const [key, entry] = look(el);
            if (key !== was) this.#of.set(el, key), news.push(entry);
          }
          if (news.length) this.#fn.call(this, news, this);
        }
      };
      if (win.ResizeObserver) own(win, "ResizeObserver", { writable: true, value: watcher(win.ResizeObserver, sized, (el) => {
        const [width, height] = size(el), box = [{ inlineSize: width, blockSize: height }];
        return [`${width}|${height}`, { target: el, contentRect: { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height }, contentBoxSize: box, borderBoxSize: [{ inlineSize: el.offsetWidth ?? width, blockSize: el.offsetHeight ?? height }] }];
      }) });
      if (win.IntersectionObserver) own(win, "IntersectionObserver", { writable: true, value: watcher(win.IntersectionObserver, seen, (el) => {
        const b = el.getBoundingClientRect(), on = b.width > 0 && b.height > 0 && b.bottom > 0 && b.right > 0 && b.top < win.innerHeight && b.left < win.innerWidth;
        return [on, { target: el, isIntersecting: on, intersectionRatio: on ? 1 : 0, boundingClientRect: b, intersectionRect: b, rootBounds: null, time: last }];
      }) });
    },
    stop() {
      sized.clear(), seen.clear();
    },
  };
}
