// Nobody is left behind in VR. A headset put down with a game on falls asleep with it; hours later it wakes with VR still
// open, asks for no picture any more, and there's no way out but closing its browser (seen in a Quest 3's own notes twice,
// 2026-12-28 and 29: golf after 3 hours, the arenas after 5½). So VR ends by itself, back to the page, while it still can:
//   - nothing pressed and nobody moving for IDLE: "Still playing?" (asks.js), and ASK to say yes with any button;
//   - off your head for AWAY: at once, before it's asleep. Asleep sooner than that: the moment it wakes, before a thing is drawn;
//   - on your head and no picture asked for in STUCK: it has let go of VR without a word.
// By the clock on the wall: the page's own stands still while a headset sleeps. Pure, so the tests have a clock of their own.
export const IDLE = 5 * 60, ASK = 30, AWAY = 2 * 60, STUCK = 6; // s

const DOWN = 0.5; // a trigger or a stick this far is pressed
const HEAD = { far: 0.05, turn: 0.09 }, HAND = { far: 0.07, turn: 0.17 }; // m and rad within a second: somebody's moving it (one lying there drifts by less)

const here = (h) => Boolean(h && (h.on || h.src)); // (one held behind your back has no place, but its buttons still tell)
/** What's pressed on a controller, as one word: it's a new one that counts, so one that lies on its own trigger is nobody. */
const keys = (h) => (!here(h) ? "" : [h.trigger > DOWN, h.grip > DOWN, h.a, h.b, h.menu, h.click, h.x > DOWN, h.x < -DOWN, h.y > DOWN, h.y < -DOWN].map(Number).join(""));

export function createIdle({ now = Date.now, from = null } = {}) {
  const at = { head: null, left: null, right: null }; // where each was a second ago
  let used = from ?? now(), seen = now(), off = 0, asked = 0, was = "", looked = 0, yes = false, longest = 0;
  /** Moved on its own since a second ago? (told apart from a slow drift: it's the pace that counts) */
  function moved(name, o, { far, turn }, look) {
    const a = at[name];
    const go = Boolean(a && o && (a.p.distanceTo(o.p) > far || a.q.angleTo(o.q) > turn));
    if (look || go || !a) at[name] = o ? { p: o.p.clone(), q: o.q.clone() } : null;
    return go;
  }
  return {
    /** One picture: your head (null: not found), your hands. */
    frame(head, left, right) {
      const t = now(), look = t - looked >= 1000;
      if (look) looked = t;
      const key = `${keys(left)}/${keys(right)}`, down = key.includes("1"), nod = moved("head", head, HEAD, look);
      const hands = [moved("left", left?.on ? left : null, HAND, look), moved("right", right?.on ? right : null, HAND, look)].some(Boolean);
      const press = down && key !== was;
      was = key;
      seen = t;
      if (!asked) return void ((press || hands || nod) && (used = t));
      // (asked: any button says yes, once it's let go again, or the game would have the press too. With nothing in your hands, a look around does)
      if (press || (nod && !here(left) && !here(right))) yes = true;
      if (yes && !down) (yes = false), (asked = 0), (used = t);
    },
    /** Every second, and first of all as anything wakes. hidden: it's off your head. → "" all is well, "ask", or why VR is over: "idle", "away" */
    check(hidden = false) {
      const t = now(), gap = Math.max(0, t - seen) / 1000;
      seen = t;
      longest = Math.max(longest, gap);
      if (gap >= AWAY) return "away"; // (not a picture and not a second counted for that long: it slept)
      if (hidden) return (t - (off ||= t - gap * 1000)) / 1000 >= AWAY ? "away" : "";
      if (off) (off = asked = 0), (yes = false), (used = t); // (somebody has put it on again)
      if ((t - used) / 1000 < IDLE) return "";
      asked ||= t;
      return (t - asked) / 1000 >= ASK ? "idle" : "ask";
    },
    /** s left to say yes. */
    get left() {
      return asked ? Math.max(0, Math.ceil(ASK - (now() - asked) / 1000)) : 0;
    },
    get asking() {
      return asked > 0;
    },
    /** Somebody is, and said so another way (the card's own button, with a mouse). */
    here() {
      (asked = 0), (yes = false), (used = now());
    },
    /** When somebody last did something (the next page goes on counting from there). */
    get used() {
      return used;
    },
    /** s it slept at the longest. */
    get slept() {
      return Math.round(longest);
    },
  };
}
