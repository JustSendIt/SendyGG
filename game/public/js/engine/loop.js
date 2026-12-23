// One requestAnimationFrame loop for the whole game: the world map, particles
// and anything else that animates subscribes here, so there is a single
// frame callback, it stops when nothing is listening, and it pauses while the
// tab is hidden.
import { reducedMotion } from "../helpers.js";
export { reducedMotion };

const subs = new Set();
let raf = 0;
let last = 0;

function frame(t) {
  raf = 0;
  const dt = last ? Math.min(0.1, (t - last) / 1000) : 1 / 60;
  last = t;
  for (const fn of [...subs]) {
    try {
      fn(dt, t / 1000);
    } catch (e) {
      console.error(e);
      subs.delete(fn);
    }
  }
  if (subs.size && !document.hidden) raf = requestAnimationFrame(frame);
}

function kick() {
  if (!raf && subs.size && !document.hidden) {
    last = 0;
    raf = requestAnimationFrame(frame);
  }
}

document.addEventListener("visibilitychange", kick);

export const Loop = {
  /** Calls fn(dt seconds, t seconds) every frame until the returned function is called. */
  on(fn) {
    subs.add(fn);
    kick();
    return () => subs.delete(fn);
  },
};

export const ease = {
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  outElastic: (t) => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
};

/** Animates a number from a to b over ms, calling step(value, progress); resolves at the end. */
export function tween(a, b, ms, step, fn = ease.outCubic) {
  if (reducedMotion() || ms <= 0) {
    step(b, 1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let el = 0;
    const off = Loop.on((dt) => {
      el += dt * 1000;
      const p = Math.min(1, el / ms);
      step(a + (b - a) * fn(p), p);
      if (p >= 1) {
        off();
        resolve();
      }
    });
  });
}
