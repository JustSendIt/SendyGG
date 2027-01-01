// The turn of the year, one second for everything (the owner, 2026-12-31: "make the new years event stuff go live when
// the sendmas event stuff goes away"): as the 25 Days of Sendmas end, midnight Eastern as 2027 begins, their card,
// decorations, presents and Menu entry go, and the New Year Hunt and its fireworks come in their place, on a page that
// was already open too. All that comes before it is the sky's last minute of countdown (meta/fireworks/show.js), whose
// zero is that very second. The hunts' own times are the chain's (LibPresents.sol), the same ones. Pure: the game
// server and the tests read it too.

/** The second Sendmas ends and the New Year begins. */
export const NEW_YEAR = Date.UTC(2027, 0, 1, 5);
/** The second January ends in New York, and the New Year's hunt and fireworks with it. */
export const JANUARY_ENDS = Date.UTC(2027, 1, 1, 5);
/** Whether the New Year's things are out at `now`. */
export const newYearOut = (now = Date.now()) => now >= NEW_YEAR && now < JANUARY_ENDS;
/** Whether the world gets them ready, out of sight: from a day before, so that they come out on the second. */
export const newYearNear = (now = Date.now()) => now >= NEW_YEAR - 86_400_000 && now < JANUARY_ENDS;
/** Whether something of a holiday's is still to come: { from: ms } (nothing to wait for without one). */
export const toCome = (x, now = Date.now()) => (x?.from ?? 0) > now;
