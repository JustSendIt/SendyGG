// Sendy Universe's one level, as the game server counts it (game/meta/xp.mjs, GET /api/rh/meta/xp; owner, 2026-12-04:
// "Sendy Universe all points earned go towards their level in the game"). A Send ID's level is its Universe XP: every
// reward the chain paid it (the actions of every place, check-ins, ghosts, the Wall, calls, follows) and the scores the
// server keeps (sky rings, stars, ski runs and tricks, golf rounds, Sky Circuit laps, Send Sports wins, BASE jumps,
// AirDrop Party catches), and what your Sendlings earn (they keep their own XP and levels), never going down. The page only shows it: it never sends a level or an XP total anywhere.
// A guest without a Send ID keeps the page's own local level (state.js levelOf), as before.
import { P, SERVER_LEVEL, STEP, save, today } from "../state.js";
import { RH, onRh, rhApi, rhJoined, rhSignedIn } from "../sendrh/rh.js";
import { SFX } from "../sfx.js";
import { confetti, toast } from "../ui.js";
import { celebrate as cheer } from "../engine/celebrate.js";
import { titleOf } from "./levels.js";

/** The server's answer for this Send ID ({ account, xp, level, title, at, next, floor, chain, scores, extra, credited, today }) and when. */
export const UXP = { me: null, at: 0 };
const listeners = new Set();
export const onUxp = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(UXP.me));

/** This Send ID's level from the server, or null (a guest, signed out, or not read yet). */
export const myLevel = () => (UXP.me && Number(UXP.me.account) === Number(RH.account) && rhJoined() ? UXP.me : null);

let inflight = null;
/** Reads this Send ID's level from the server (at most every 15 s unless `force`). */
export function loadUxp({ force = false } = {}) {
  if (!rhJoined() || !rhSignedIn()) {
    if (UXP.me) (UXP.me = null), emit();
    return Promise.resolve(null);
  }
  if (!force && myLevel() && Date.now() - UXP.at < 15_000) return Promise.resolve(UXP.me);
  return (inflight ??= rhApi("meta/xp?v=2")
    .then((r) => {
      const had = myLevel();
      UXP.me = r?.me ? { ...r.me, account: Number(r.me.account) } : null;
      UXP.at = Date.now();
      // (XP given at once for the past, `credited`, is no level-up: nothing to celebrate, no shards)
      const caughtUp = Number(UXP.me?.credited ?? 0) !== Number(had?.credited ?? 0);
      if (had && UXP.me && UXP.me.level > had.level && !caughtUp) celebrate(had.level, UXP.me.level, UXP.me.title);
      emit();
      return UXP.me;
    })
    .catch(() => UXP.me)
    .finally(() => (inflight = null)));
}

/** A level up (the server's count passed a threshold): the old local level-up's fanfare and shards. */
function celebrate(from, to, title) {
  const shards = 25 * (to - from);
  P.shards += shards;
  SFX.play("levelup");
  confetti(innerWidth / 2, innerHeight / 3, { count: 60 });
  toast(`⭐ Level ${to}! You are now a ${title || titleOf(to)}. +${shards} 💎 shards`, { ms: 4200 });
  // Sendy's small pop (engine/celebrate.js: it takes no input, so a level up in the middle of a game is never in the way)
  cheer({ kind: "level", tier: "small", title: `Level ${to}!`, sub: `${title || titleOf(to)} · +${shards} 💎` });
  save();
}

let soon = 0;
/** The world said a score paid Universe XP (`uxp` on its message): read the level again shortly. */
export function noteUxp(n) {
  if (!(Number(n) > 0)) return;
  clearTimeout(soon);
  soon = setTimeout(() => loadUxp({ force: true }).catch(() => {}), 800);
}

// --- a step only the page sees (state.js stepDone): told to the server, which pays it by its own table -----------------
const steps = [];
let telling = false;
const FIRST = RH.session; // (rh.js's placeholder: until it is replaced, the page hasn't read who is signed in)
const sessionRead = () => RH.session !== FIRST;
const HOLD_MS = 60_000; // a step done before the session was read waits this long for it
/**
 * Queues a step for the Send ID that did it (a guest's stays the page's alone: never told, even if they join later) and
 * tells the server, in order, a few tries each. `day`: the page's UTC day when it was done.
 */
// the Send ID the server credits: the signed-in session's (RH.account follows it a chain read later)
const sessionAccount = () => (rhSignedIn() ? Number(RH.session.account) : -1);
function tellStep(kind, id, day = today(), at = Date.now()) {
  if (steps.length >= 50) return;
  if (sessionRead() && !rhSignedIn()) return;
  steps.push({ kind, id: id ?? null, day, at, account: sessionRead() ? sessionAccount() : 0, tries: 0 });
  pump();
}
async function pump() {
  if (telling) return;
  telling = true;
  try {
    while (steps.length) {
      const s = steps[0];
      if (!sessionRead()) {
        if (Date.now() - s.at < HOLD_MS) break; // (told when the session is read: onRh)
        steps.shift();
        continue;
      }
      // the session is read: every held step is the Send ID's signed in now (if it was done within HOLD_MS), at once
      for (const h of steps) if (!h.account) h.account = Date.now() - h.at < HOLD_MS ? sessionAccount() : -1;
      // signed out, or another Send ID now: a step is only ever the Send ID's that did it
      if (s.account < 1 || s.account !== sessionAccount()) {
        steps.shift();
        continue;
      }
      try {
        const r = await rhApi("meta/step", { kind: s.kind, id: s.id, day: s.day });
        steps.shift();
        noteUxp(Number(r?.xp ?? 0) + Number(r?.later ?? 0)); // (paid: read the level again, and celebrate a level up)
      } catch (e) {
        // the server said no (not a Send ID, too fast, unknown) or isn't there: a few tries, then let it go
        if (++s.tries >= 3 || (e?.status >= 400 && e?.status < 500 && e?.status !== 429)) steps.shift();
        else await new Promise((r) => setTimeout(r, 3000 * s.tries));
      }
    }
  } finally {
    telling = false;
  }
}

let started = false;
/** Keeps the level fresh while the page is open: on a Send ID change, and every 30 s while the page is seen. */
export function startUxp() {
  if (started) return;
  started = true;
  SERVER_LEVEL.of = myLevel; // state.js gainXP: a Send ID's level-ups are the server's (celebrated here), never the page's local count's
  STEP.done = tellStep; // state.js stepDone: a chapter, a campaign step, a tour stop, a Codex mastery, a daily quest
  for (const [kind, id, day, at] of STEP.waiting.splice(0)) tellStep(kind, id, day, at); // (done before this started)
  onRh(() => (loadUxp().catch(() => {}), pump()));
  setInterval(() => document.visibilityState === "visible" && loadUxp().catch(() => {}), 30_000);
  loadUxp().catch(() => {});
}
