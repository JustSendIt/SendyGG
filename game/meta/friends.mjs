/**
 * Sendy's Universe: friends in the world (UNIVERSE.md §6, "Friends").
 *
 * A friend is a Send ID you follow that follows you back: the SendRH follow graph on the chain
 * (rhSocialFollow, Frens Plaza), read here through rhSocialFollowSince both ways and cached for a
 * minute. Only friends see each other's presence (in the world now, which region, whether their
 * instance has room), wave to each other across the world, or ask to join each other's instance
 * (world.mjs: `region` with `with`, `wave`). A one-way follow sees nothing: following is free and one-sided,
 * so it must not become a way to watch someone come and go.
 *
 *   POST /api/rh/meta/friends {accounts: [Send ID, …]}   at most 200; the client reads its own graph from the
 *        chain (Frens Plaza's RhFollowed replay) and asks which of them are friends in the world now:
 *        → { online: [{ account, name, region, instance, room }] }
 *        Anyone else in `accounts` is left out, so "offline" and "not a friend" read the same.
 *
 * Nothing here is stored: presence lives in the world's memory while a socket is open (PRIVACY.md).
 */
import { MIN, fail, readBody, sendJson } from "../sendrh/util.mjs";

export const FRIENDS = { maxAsk: 200, ttlMs: 60_000, perMin: 20 };

/** The follow checks, cached: `follows(a, b)` and `mutual(a, b)` (both Promise<boolean>; false when the chain can't say). */
export function createFriends({ chain, clock = Date.now, ttlMs = FRIENDS.ttlMs } = {}) {
  const cache = new Map(); // "a>b" -> { at, v }
  async function follows(a, b) {
    if (!(a > 0 && b > 0) || a === b) return false;
    const key = `${a}>${b}`;
    const hit = cache.get(key);
    if (hit && clock() - hit.at < ttlMs) return hit.v;
    let v = false;
    try {
      if (chain?.has?.("rhSocialFollowSince")) v = Number(await chain.view("rhSocialFollowSince", [a, b])) > 0;
    } catch {
      v = hit ? hit.v : false; // the chain is away: the last answer we had (or no)
    }
    cache.set(key, { at: clock(), v });
    if (cache.size > 20_000) cache.delete(cache.keys().next().value);
    return v;
  }
  return {
    follows,
    async mutual(a, b) {
      const [x, y] = await Promise.all([follows(a, b), follows(b, a)]);
      return x && y;
    },
    /** A follow move just landed (or is about to): ask the chain again next time. */
    forget(a, b) {
      cache.delete(`${a}>${b}`);
      cache.delete(`${b}>${a}`);
    },
  };
}

/** POST /api/rh/meta/friends; answers false for any other path. `who` is routes.mjs's caller. */
export async function friendsRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/friends") return false;
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!who.account) fail(401, "friends need a Send ID: get one at the ID Office (one transaction)", { needAccount: true });
  if (!m.limit(`metafriends:a${who.account}`, FRIENDS.perMin, MIN)) fail(429, "slow down");
  const b = await readBody(req, 8 * 1024);
  if (!Array.isArray(b.accounts)) fail(400, "accounts must be a list of Send IDs");
  const ask = [...new Set(b.accounts.map(Number).filter((a) => Number.isInteger(a) && a > 0 && a !== who.account))].slice(0, FRIENDS.maxAsk);
  const online = [];
  for (const a of ask) {
    const here = m.world.presence(a);
    if (!here || !(await m.friends.mutual(who.account, a))) continue;
    online.push({ account: a, ...here });
  }
  return sendJson(res, 200, { online });
}
