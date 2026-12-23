// What you're in the middle of out in the world (a race on the Sky Circuit, a Send Cup heat, a lap, a run, a BASE jump)
// waits when the link to the world drops or the server restarts for an update (owner, 2026-12-12: "Let users play every
// game to completion even if server is getting updated"). The server keeps the place and stops the clock (game/meta/keep.mjs);
// here you stand still where you are till it has spoken of it again, under the "Reconnecting, your place is kept" card.
//
//   const W = createWait({ bus, kind, lost, ask });   W.still() every frame (W.stood: the ms since the last one);  W.heard(hold) when the server speaks of it
//   kind()  what you're in now: "race" (others in it: kept three minutes), "solo" (yours alone: a minute), or null
//   lost(k) it couldn't be picked up again: clear it (k null: it went on in another window of yours, so not a word)
//   ask     sent each time the link opens (a page just opened too): is a place of mine kept somewhere?
import { busyWhile, holdCard } from "../engine/rejoin.js";

export const WAIT = { race: 180_000, solo: 60_000, hear: 2_500, near: 45 }; // ms; `hear`: the link's back, and the server has said nothing of it
// (near: m. This close to where the server last saw you, you're where you were: a car at 60 m/s is some way past its last word)
let owner = null; // (one card for them all: whoever put it up takes it down)

export function createWait({ bus, kind, lost, ask = null, now = () => performance.now() }) {
  const link = () => globalThis.window?.metaSocial?.link;
  const me = {};
  let off = null; // the link dropped in the middle of it: { kind, at, backAt (0: still down) }
  let hold = null; // the server's word: everyone stands still
  let seen = 0, stood = 0; // the last still frame, and how long before it the one before was
  let member = false; // (a guest's are this page's own: nothing to wait for)
  const card = () => {
    const h = off ? "off" : hold;
    if (!h && owner !== me) return;
    owner = h ? me : null;
    holdCard(h);
  };
  function opened(guest) {
    member = !guest;
    if (off) off.backAt = now();
    if (off && !member) end();
    if (member && ask) link()?.send(ask);
  }
  function end() {
    const k = off.kind;
    off = null;
    card();
    lost(k);
  }
  const offs = [
    bus.on("worldShut", ({ moved } = {}) => {
      if (moved) {
        if (off || kind()) lost(null);
        off = hold = null;
        return card();
      }
      if (off) return void (off.backAt = 0);
      const k = member ? kind() : null;
      if (!k) return;
      off = { kind: k, at: now(), backAt: 0 };
      hold = null;
      card();
    }),
    bus.on("worldOpen", ({ guest }) => opened(guest)),
    busyWhile(() => Boolean(off || hold)),
  ];
  if (link()?.open) opened(Boolean(link().you?.guest));
  return {
    /** Do you stand still this frame? */
    still() {
      const t = now(), was = seen;
      if (off && (off.backAt ? t - off.backAt > WAIT.hear : t - off.at > WAIT[off.kind])) end();
      const on = Boolean(off || hold);
      stood = on && was ? t - was : 0;
      seen = on ? t : 0;
      return on;
    },
    /** How long you've stood since the last still frame (ms): what your own clocks move on by. */
    get stood() {
      return stood;
    },
    /** The server has spoken of it: on again, or everyone waits (`h`: { for, ms } | { ms }). */
    heard(h = null) {
      off = null;
      hold = h ?? null;
      card();
    },
    get waiting() {
      return Boolean(off || hold);
    },
    dispose() {
      for (const f of offs) f?.();
      off = hold = null;
      card();
    },
  };
}
