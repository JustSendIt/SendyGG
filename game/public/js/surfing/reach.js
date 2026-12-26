// Why the surf won't connect, in words (js/surfing/main.js): "Connecting…" for ever tells nobody anything. After a few
// tries that never opened, one other live address of the game is knocked on once. If it opens, the surf's server is the
// one not answering; if it doesn't either, this browser or its network lets no live connection through, and no heat can
// start here. Pure but for the socket it's given, so the tests knock without one.
export const TRIES = 4, KNOCK_MS = 8000;
export const WAITING = "Connecting… try again in a moment.";
export const SURF_AWAY = "The surf isn't answering right now, though the rest of the game is. Try again in a few minutes.";
export const NO_LINE = "This browser or its network blocks live connections, so heats can't start here. Try another browser or network.";

/** o: { url (another live address of the game), away, noLine (the two answers, in the asking game's words: Send Climbing), say(words or ""), Socket, tries } */
export function createReach({ url, away = SURF_AWAY, noLine = NO_LINE, say = () => {}, Socket = globalThis.WebSocket, tries = TRIES }) {
  let failed = 0, open = false, asked = false, why = "";
  const tell = (w) => w !== why && ((why = w), say(w));
  function knock() {
    asked = true;
    let s, done = false;
    const answer = (yes) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        s?.close();
      } catch {}
      if (!open) tell(yes ? away : noLine);
    };
    const timer = setTimeout(() => answer(false), KNOCK_MS);
    try {
      s = new Socket(url);
      s.onopen = () => answer(true);
      s.onerror = s.onclose = () => answer(false);
    } catch {
      answer(false);
    }
  }
  return {
    opened() {
      open = true;
      failed = 0;
      asked = false;
      tell("");
    },
    closed() {
      open = false;
      if (++failed >= tries && !asked) knock();
    },
    /** What to tell someone who wants to start now. */
    get words() {
      return why || WAITING;
    },
    get why() {
      return why;
    },
  };
}
