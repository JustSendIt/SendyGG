// One day for everything daily, and one way to say when it turns over.
//
// The game server's day is the UTC day (sendrh/util.mjs utcDay): the Send Blocks, the boards' "today", the XP caps and
// the hunts all turn over at 00:00 UTC. The page's own dailies (the check-in calendar and the daily quests, state.js)
// keep the same day, and so do the chain's: the Send ID's XP check-in, the arena's daily purse and the Send Calls
// allowance (the owner, 2026-12-13: every daily thing resets at 00:00 UTC).
//
// Pure: no DOM, no imports (game/meta/test/shell-fixes.test.mjs).

export const DAY_MS = 86_400_000;

/** The day `t` falls in, as the server names it: "2026-12-08". */
export const dayOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
/** The day before a named day. */
export const dayBefore = (day) => dayOf(Date.parse(`${day}T00:00:00Z`) - DAY_MS);
/** When the day `t` falls in ends (ms). */
export const nextReset = (t = Date.now()) => (Math.floor(t / DAY_MS) + 1) * DAY_MS;

/** A stretch of time in the words every countdown uses: "5 h 12 min", "12 min", "under a minute". */
export function leftWords(ms) {
  const min = Math.max(0, Math.ceil(ms / 60_000));
  if (min < 1) return "under a minute";
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** That moment on this device's own clock: "7:00 PM". */
export const clockWords = (t, locale = undefined, timeZone = undefined) => new Date(t).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone });

/** The one line for "when does today end": "New day in 5 h 12 min (7:00 PM your time)". */
export const resetWords = (now = Date.now(), { locale, timeZone } = {}) => `New day in ${leftWords(nextReset(now) - now)} (${clockWords(nextReset(now), locale, timeZone)} your time)`;
