/**
 * Wrong party codes, counted (Send Sports, Send Racing, Send Skiing, the Send Colosseum and Send Golf share one code space).
 *
 * A code is the only thing between a stranger and a private party, and a page used to be able to try one six times a
 * second on each of its sockets with nothing counting the misses. Now a code that is no party of this page's (no such
 * party, or another game's) is a miss, and after CODE_MISSES.perSocket of them in CODE_MISSES.windowMs from one
 * socket, or CODE_MISSES.perAddress from one address (a household mistypes together), joining by code is refused for
 * the rest of the window, in words, right code or wrong (a guesser learns nothing more). Nothing is closed and nothing
 * else is slowed: a host's own party, a seat kept for a page that dropped, and playing alone all go on as before.
 *
 * A real player mistypes a code two or three times. Ten is three times that and more. A Send ID is counted by itself,
 * never with its address, so players behind one address (a school, a phone network) can't use up each other's tries;
 * only guests share their address's forty.
 */
import { MIN, rateLimiter } from "../sendrh/util.mjs";

export const CODE_MISSES = { perSocket: 10, perAddress: 40, windowMs: 10 * MIN };
export const CODE_MISSES_TEXT = "Too many wrong codes: wait a few minutes, then check the letters with your host.";

/**
 * One counter for every game of a server (meta/index.mjs passes the same one to each). `key`: the socket or the Send ID
 * (null: a guest with no socket, counted by address alone); `ip`: util.ipTag's tag, or null. `code`: the wrong code,
 * when the caller has it: the same wrong code again is no new guess (a page looks a typed code up, then tries to join
 * with it: one miss, not three).
 */
export function createCodeMisses({ clock = Date.now } = {}) {
  const limit = rateLimiter(clock);
  const tried = new Map(); // counter -> { at, codes: Set } (the wrong codes it has been charged for, this window)
  const again = (k, code, t) => {
    let e = tried.get(k);
    if (!e || t - e.at >= CODE_MISSES.windowMs) tried.set(k, (e = { at: t, codes: new Set() }));
    if (e.codes.has(code)) return true;
    if (e.codes.size < 64) e.codes.add(code);
    if (tried.size > 20_000) for (const [x, v] of tried) if (t - v.at >= CODE_MISSES.windowMs) tried.delete(x);
    return false;
  };
  const count = (k, max, code) => {
    const t = clock();
    if (code && again(k, String(code), t)) return;
    limit(k, max, CODE_MISSES.windowMs);
  };
  return {
    /** May this page try a code now? (false: say CODE_MISSES_TEXT, and say nothing about the code) */
    allowed: (key, ip = null) => (!key || limit.peek(`s:${key}`) < CODE_MISSES.perSocket) && (!ip || limit.peek(`a:${ip}`) < CODE_MISSES.perAddress),
    /** A code that was no party of this page's. */
    miss(key, ip = null, code = null) {
      if (key) count(`s:${key}`, CODE_MISSES.perSocket, code);
      if (ip) count(`a:${ip}`, CODE_MISSES.perAddress, code);
    },
  };
}

/** Who a page's misses are counted as: [key, ip] for allowed() and miss(). A Send ID by itself; a guest by socket and address. */
export const missKeys = (pl) => (pl.account ? [`a${pl.account}`, null] : [pl.missKey ?? null, pl.ip ?? null]);
