// The New Year fireworks' one shared start (public/js/meta/fireworks/show.js has the show itself: the same ten minutes
// for everybody, from its start time). Whoever presses Play starts it for the whole world: their world hears it, each
// other player is asked whether they'd like to watch, and whoever comes in later is told one is on. One at a time: a
// press while one is on joins it. On New Year's Eve one starts by itself a minute before midnight, for each US time
// zone. Nothing is kept: a restart forgets the show that was on (whoever was watching goes on watching).
//
//   const fw = createFireworks({ clock });   fw.attach({ all(obj), one(pl, obj) });   fw.hello(pl); fw.press(pl)
import { MIDNIGHTS, SECS, midnightNear, openAt } from "../public/js/meta/fireworks/show.js";

const LONG = SECS * 1000, LATER = 3600_000;

export function createFireworks({ clock = Date.now, wait = setTimeout } = {}) {
  let out = null, show = null, timer = null;
  /** The show that's on at `now`, or null; a midnight's own takes the place of one someone started. */
  function on(now) {
    const m = midnightNear(now);
    if (m && show?.at !== m.start && !(show?.at > m.start)) show = { at: m.start, by: null, id: null, zone: m.zone };
    return show && now < show.at + LONG ? show : null;
  }
  const say = (s) => ({ t: "fireworks", at: s.at, by: s.by, id: s.id, zone: s.zone ?? null });
  /** At each midnight's start the whole world hears it. */
  function arm() {
    const now = clock(), next = MIDNIGHTS.find((m) => m.start > now);
    clearTimeout(timer);
    if (!next) return;
    timer = wait(() => {
      const s = clock() >= next.start ? on(clock()) : null;
      if (s?.at === next.start) out?.all(say(s));
      arm();
    }, Math.min(LATER, Math.max(20, next.start - now + 5)));
    timer?.unref?.();
  }
  return {
    attach(o) {
      out = o;
      arm();
    },
    hello(pl) {
      const s = on(clock());
      if (s) out?.one(pl, say(s));
    },
    press(pl) {
      const now = clock(), s = on(now);
      if (s) return out?.one(pl, { ...say(s), join: true });
      if (!openAt(now)) return out?.one(pl, { t: "fireworks", at: 0 }); // (from midnight Eastern until January ends)
      show = { at: Math.round(now) + 1200, by: pl.name ?? null, id: pl.id, zone: null };
      out?.all(say(show));
    },
    /** What's on (the tests). */
    now: () => on(clock()),
    stop: () => clearTimeout(timer),
  };
}
