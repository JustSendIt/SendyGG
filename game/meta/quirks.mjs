/**
 * Quirks (UNIVERSE.md §4 "Quirks", §6): the toys scattered round the islands (public/js/meta/fun/quirks.js).
 * Most of what they do is each player's own; a press other players should see (a Boing Shroom's boing, the
 * HODL Button's cheer, a hat from the Hat-o-Matic, a kicked beach ball, the gong…) goes through the world
 * socket as one small message, checked here and passed to everyone else in the sender's instance:
 *
 *   c→s  {t:"quirk", q, k, at:[x,z], p?:[x,y,z], v?:[vx,vy,vz], of?}
 *   s→c  {t:"quirk", id, q, k, at, p?, v?, st?, now?}
 *
 * `q` names a quirk (`<kind>.<region>.<n>`), `k` is what happened (0–1023: which chant, which hat, which way the
 * cannon points), `at` is where (the quirk, or the ball), within QUIRK_REACH m of the sender as the server last
 * kept them; `p` and `v` are a kicked ball's position and velocity. A Send ID only (guests are invisible), at most
 * QUIRK_BURST at once and one more every QUIRK_EVERY_MS. The server keeps no score and no Send Power; each client
 * checks a message against its own copy of the quirk before playing it.
 *
 * The beach balls are the one thing kept, so every screen in an instance shows the ball in the same place. A ball's
 * kick (k BALL.kick, with p and v) or its coming to rest (k BALL.rest, from the kicker's screen) is stamped with the
 * server's time (`st`, ms, always rising), kept as that instance's last word on that ball, and passed to everyone in
 * the instance, the sender too: the echo tells the sender the stamp, and so the order of two kicks at once. A rest
 * names the kick it settles (`of`, that kick's stamp): one that comes after someone else's kick is dropped. Every
 * screen runs the same fixed-step roll from the last kick (quirk-kinds.js), so they agree where it stops. A screen
 * that comes into an instance asks (k BALL.ask; guests may) and gets the last word back with the server's `now`, so
 * it rolls the ball on by now − st; or k BALL.none: nothing kept, the ball is at home. Nothing is written to disk.
 * A ball someone picks up (k BALL.hold, p where it is in their hands, v zero) is kept the same way: every screen
 * draws it in that player's hands until their next kick or throw (a screen that can't see them drops it from p).
 *
 * A Send Block's item (public/js/meta/fun/cubes.js) speaks the same way, as `cube.<region>.<n>`: `k` says what popped
 * out, which power that player has now and for how long, or that it's over (cube-powers.js hear). It is only a show.
 */
import { ALL_WORLD_REGIONS } from "../public/js/meta/worlds.js";
export const QUIRK_KINDS = ["shroom", "hodl", "hats", "rock", "disco", "mole", "cannon", "well", "zip", "ball", "gong", "selfie", "cat", "dnp", "duck", "portal", "cloud", "bell", "bench", "kiosk", "board", "busker", "pup", "arcade", "striker", "cube"]; // (the last eight stand at buildings' doors: front-words.js)
export const QUIRK_REGIONS = ["forge", "kingdom", "valley", "frontier", "town", "sendlings", "beach"]; // (beach: Sendy Beach round the mountains, public/js/meta/beach/layout.js)
// and Sendy Universe's districts: the islands of both worlds (public/js/meta/worlds.js)
for (const r of ALL_WORLD_REGIONS) if (!QUIRK_REGIONS.includes(r)) QUIRK_REGIONS.push(r);
export const QUIRK_LIMITS = { burst: 4, everyMs: 500, reach: 16, kMax: 1023, speed: 40, idMax: 40, restReach: 48, balls: 40 };
/** What a beach ball's `k` says (BALL.none is the server's answer only). */
export const BALL = { kick: 0, rest: 1, ask: 2, none: 3, hold: 4 };

import { HttpError, MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";
import { HUNT_ALL_XP, HUNT_KINDS, HUNT_XP, huntDistance, huntNear } from "../public/js/meta/fun/quirk-hunt.js";

const ID = /^([a-z]{3,8})\.([a-z]{4,8})\.(\d{1,2})$/;
const finite = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => typeof v === "number" && Number.isFinite(v));
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Checks one c→s `quirk` frame from a player last kept at `p` ([x, y, z]). Answers { out } (the s→c message,
 * without `id`), { bad } (a malformed frame: counts against the socket), or { drop } (well-formed but not
 * passed on: too far from the sender). A beach ball's frame also says `ball`: "frame" (a kick or a rest, with p and
 * v: kept, and passed to everyone, the sender too) or "ask" (answered to the sender only).
 */
export function checkQuirk(m, p, L = QUIRK_LIMITS) {
  if (typeof m.q !== "string" || m.q.length > L.idMax) return { bad: "a quirk needs its id" };
  const id = ID.exec(m.q);
  if (!id || !QUIRK_KINDS.includes(id[1]) || !QUIRK_REGIONS.includes(id[2])) return { bad: "unknown quirk" };
  if (!Number.isInteger(m.k) || m.k < 0 || m.k > L.kMax) return { bad: "bad quirk value" };
  if (!finite(m.at, 2)) return { bad: "a quirk needs where" };
  if (m.p !== undefined && !finite(m.p, 3)) return { bad: "bad quirk position" };
  if (m.v !== undefined && (!finite(m.v, 3) || Math.hypot(...m.v) > L.speed)) return { bad: "bad quirk velocity" };
  if (m.of !== undefined && !(Number.isInteger(m.of) && m.of > 0)) return { bad: "bad quirk stamp" };
  const isBall = id[1] === "ball";
  if (isBall && m.k > BALL.ask && m.k !== BALL.hold) return { bad: "bad ball value" };
  if (isBall && m.k === BALL.hold && (m.p === undefined || m.v === undefined)) return { bad: "a held ball needs where" };
  const frame = isBall && m.k !== BALL.ask && m.p !== undefined && m.v !== undefined;
  if (isBall && m.k === BALL.rest && !frame) return { bad: "a ball at rest needs where" };
  // a ball comes to rest a little way from whoever kicked it: where it rests may be further off than a press
  const reach = frame && m.k === BALL.rest ? Math.max(L.reach, L.restReach) : L.reach;
  const near = (x, z) => Math.hypot(x - p[0], z - p[2]) <= reach;
  if (!near(m.at[0], m.at[1]) || (m.p && !near(m.p[0], m.p[2]))) return { drop: "too far" };
  const out = { t: "quirk", q: m.q, k: m.k, at: m.at.map(r2) };
  if (isBall && m.k === BALL.ask) return { out, ball: "ask" };
  if (m.p) out.p = m.p.map(r2);
  if (m.v) out.v = m.v.map(r2);
  return frame ? { out, ball: "frame", of: m.k === BALL.rest ? m.of ?? null : null } : { out };
}

/**
 * The beach balls' last word per instance (an instance is any object: the world's own). take(inst, out) stamps a
 * ball frame (checkQuirk's out, with the sender's `id`) with `st`, keeps it and returns it to pass on (null: a rest
 * that settles a kick (`of`) which isn't the last word any more, dropped); answer(inst, q, at) is the reply to an
 * ask. Kept in memory with the instance (at most `balls` an instance), never written anywhere.
 */
export function createBallKeeper({ clock = Date.now, limits = QUIRK_LIMITS } = {}) {
  const kept = new WeakMap(); // instance → Map(q → frame)
  let last = 0;
  return {
    take(inst, out, of = null) {
      const was = kept.get(inst)?.get(out.q);
      if (out.k === BALL.rest && of !== null && was && was.st !== of) return null;
      const st = Math.max(Math.round(clock()), last + 1);
      last = st;
      const f = { ...out, st };
      let m = kept.get(inst);
      if (!m) kept.set(inst, (m = new Map()));
      if (m.has(out.q) || m.size < limits.balls) m.set(out.q, f);
      return f;
    },
    answer(inst, q, at) {
      const f = kept.get(inst)?.get(q);
      const now = Math.round(clock());
      return f ? { ...f, now } : { t: "quirk", q, k: BALL.none, at, now };
    },
    /** The frame kept for ball q in inst, or null (tests). */
    get: (inst, q) => kept.get(inst)?.get(q) ?? null,
  };
}

// --- the Quirk Hunt (public/js/meta/fun/quirk-hunt.js): one of each quirk on the main islands, a first find each ---------
export const HUNT_SCHEMA = `
CREATE TABLE IF NOT EXISTS quirk_finds (account INTEGER NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, kind));
`;
/**
 * A Send ID's Quirk Hunt: which quirks it has found (once each, ever) and what a find pays. find(account, kind) takes a
 * find only where the world socket last saw the player near that quirk (`where`: world.whereIs): { kind, xp, bonus, n,
 * total } (bonus: HUNT_ALL_XP with the last one), or { notHere, d } / { already } / { unknown }. The pay is game XP,
 * which the client adds to the player's level (state.js gainXP); nothing here touches Send Power or the chain.
 */
export function createQuirkHunt({ db, where = () => null, clock = Date.now, score = () => 0 }) {
  db.exec(HUNT_SCHEMA);
  const q = {
    add: db.prepare("INSERT INTO quirk_finds (account, kind, at) VALUES (?,?,?) ON CONFLICT DO NOTHING"),
    mine: db.prepare("SELECT kind, at FROM quirk_finds WHERE account = ? ORDER BY at"),
    hunters: db.prepare("SELECT COUNT(*) AS n FROM (SELECT account FROM quirk_finds WHERE kind IN (" + HUNT_KINDS.map(() => "?").join(",") + ") GROUP BY account HAVING COUNT(*) = ?)"),
  };
  const found = (account) => q.mine.all(account).filter((r) => HUNT_KINDS.includes(r.kind));
  return {
    found,
    /** How many Send IDs have found every one. */
    hunters: () => q.hunters.get(...HUNT_KINDS, HUNT_KINDS.length).n,
    find(account, kind) {
      if (!HUNT_KINDS.includes(kind)) return { unknown: true };
      const at = where(account);
      if (!at?.p) return { notHere: true, d: null };
      if (!huntNear(kind, at.p[0], at.p[2])) return { notHere: true, d: Math.round(huntDistance(kind, at.p[0], at.p[2])) };
      if (!q.add.run(account, kind, clock()).changes) return { already: true };
      const n = found(account).length;
      // Universe XP toward the level (xp.mjs SCORE_XP): the first find of each, and finding them all
      const uxp = score(account, "quirkFind") + (n === HUNT_KINDS.length ? score(account, "huntComplete") : 0);
      return { kind, xp: HUNT_XP, bonus: n === HUNT_KINDS.length ? HUNT_ALL_XP : 0, n, total: HUNT_KINDS.length, uxp };
    },
  };
}

/**
 * GET  /api/rh/meta/quirkhunt         { found: [{ kind, at }], n, total, xp, allXp, hunters } (a guest's found is empty:
 *                                      theirs is the browser's)
 * POST /api/rh/meta/quirkhunt {kind}  a first find: { kind, saved, xp, bonus, n, total } (a guest: saved false, xp 0:
 *                                      the browser pays its own); 409 { notHere } or { already }
 * Answers false for any other path.
 */
export async function quirkHuntRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/quirkhunt") return false;
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`;
  if (!m.quirkHunt) fail(503, "the Quirk Hunt isn't open on this chain yet");
  if (req.method === "GET") {
    if (!m.limit(`quirkhunt:${key}`, 60, MIN)) fail(429, "slow down");
    const found = who.account ? m.quirkHunt.found(who.account) : [];
    return ok({ found, n: found.length, total: HUNT_KINDS.length, xp: HUNT_XP, allXp: HUNT_ALL_XP, hunters: m.quirkHunt.hunters() });
  }
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!m.limit(`quirkfind:${key}`, 30, MIN)) fail(429, "slow down");
  const { kind } = await readBody(req, 1024);
  if (!HUNT_KINDS.includes(String(kind ?? ""))) fail(404, "no such quirk");
  if (!who.account) return ok({ kind, saved: false, xp: 0, bonus: 0 });
  const r = m.quirkHunt.find(who.account, kind);
  if (r.notHere) throw new HttpError(409, "the world hasn't seen you at that quirk", { notHere: true, d: r.d });
  if (r.already) throw new HttpError(409, "you've found this quirk already", { already: true });
  return ok({ ...r, saved: true });
}
