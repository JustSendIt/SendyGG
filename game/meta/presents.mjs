/**
 * Sendy's hunts: the server half (contracts/sendlings/PRESENTS.md). The 25 Days of Sendmas (hunt 1, December 2026: its
 * presents and decorations in the 3D world are game/public/js/meta/xmas.js) and the New Year Hunt (hunt 2, from the
 * second Sendmas ends: 14 days, a piece of the New Year's outfit each: js/meta/newyear.js). The chain has which one
 * runs now; each has its own spots.
 *
 *   GET  /api/rh/meta/presents              the hunt (its start, length, end, the day it is), the spot and hint of every day's
 *                                           present that has appeared (never a day still to come), what your Send ID
 *                                           opened and the Christmas decorations' dates; `next`: a hunt set and still to start
 *                                           (when it starts, how many days, its pieces), never its spots
 *   POST /api/rh/meta/presents/open {day}   opens that day's present for your Send ID if you stand by it now (the world
 *                                           socket's own position, within `reach` m of the spot): the operator's
 *                                           presentsOpen with that day's own piece (the hunt's pool is in day order:
 *                                           day n's is the n-th, a new Christmas wearable each day), or, when you
 *                                           already have it or it has sold out, another of the pool you don't have yet
 *                                           (the rarer pieces less often)
 *
 * Where the presents stand is this file's (game/meta/presents.json and newyear.json, never served whole): a page can't learn tomorrow's
 * spot, and can't open a present it isn't standing by. The chain holds when each day opens, which pieces may come out,
 * and who opened which day, once each.
 */
import { MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";

const DAY_S = 86_400;
/** How often each tier comes out of a present, relative to a common. */
export const PRESENT_WEIGHT = [6, 3, 1.5, 0.6, 0.3, 0.1];
const num = (v) => Number(v ?? 0);

/** Picks the piece a present holds: one of `pool` not in `got` if any is left, else any; never one in `avoid`. */
export function pickPiece(pool, got, avoid, tierOf, random = Math.random) {
  const open = pool.filter((t) => !avoid.has(t));
  const fresh = open.filter((t) => !got.includes(t));
  const from = fresh.length ? fresh : open;
  if (!from.length) return 0;
  const w = from.map((t) => PRESENT_WEIGHT[tierOf(t)] ?? 0.1);
  let r = random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < from.length; i++) if ((r -= w[i]) < 0) return from[i];
  return from[from.length - 1];
}

/**
 * The piece day `day`'s present holds: its own, the pool's `day`-th (lib/seeds/presents.ts keeps the pool in day order),
 * unless `got` has it or `avoid` (sold out) names it; then one as pickPiece picks.
 */
export function dayPiece(pool, day, got, avoid, tierOf, random = Math.random) {
  const own = pool[day - 1] ?? 0;
  if (own && !avoid.has(own) && !got.includes(own)) return own;
  return pickPiece(pool, got, avoid, tierOf, random);
}

/**
 * @param o.chain     the net's SendRH chain (view, send, has, deployed)
 * @param o.where     account → { region, p: [x, y, z] } where its world socket is now, or null
 * @param o.doc       game/meta/presents.json (Sendmas)
 * @param o.more      the other hunts' docs (game/meta/newyear.json), each for the hunt that starts at its `open.start`
 * @param o.pieces    wardrobe type id → { name, tier } (the catalogue)
 * @param o.onOpen    (account) => void as a present lands: a hunt's last one earns its prize (wearables.mjs PRIZES)
 */
// twins: public/meta/universe-twins.json `presents` ({ day: [x, y, z] }): the same present's spot in Sendy Universe
// (meta/worlds.js), for a day whose spot stands on the Playground's islands; either one opens it
export function createPresents({ chain, where, doc, more = [], pieces, twins = {}, clock = Date.now, log = () => {}, random = Math.random, onOpen = () => {} }) {
  /** Hunt `h`'s own doc: the one written for its start; Sendmas's for any other (a rehearsal's). */
  const docOf = (h) => more.find((d) => d.open?.start === h?.start) ?? doc;
  const twinOf = (h, day) => (docOf(h) === doc ? twins[day] : undefined); // (the New Year's spots are Sendy Universe's own)
  const spots = new Map(doc.spots.map((s) => [s.day, s]));
  const opening = new Map(); // account -> Promise (one at a time per Send ID)
  let deployed = null; // { at, ok }
  let cached = null; // { at, hunt }

  async function ready() {
    const t = clock();
    if (deployed && t - deployed.at < MIN) return deployed.ok;
    let ok = false;
    try {
      ok = chain.has("presentsHunt") && (await chain.deployed("presentsHunt"));
    } catch {}
    deployed = { at: t, ok };
    return ok;
  }
  /** The hunt running now, as the chain has it (read at most every 30 s unless `fresh`, and again as it ends). */
  async function hunt(fresh = false) {
    const t = clock();
    if (!fresh && cached && t - cached.at < (t < endsAt(cached.hunt) * 1000 ? 30_000 : 3000)) return cached.hunt;
    let h = read(await chain.view("presentsHunt"));
    // the chain reads its clock off its last block: on the stroke of midnight the next hunt may still wait for one, so
    // the one set to follow has begun when its second has come (nobody has opened anything in it yet)
    const n = h.hunt && t >= endsAt(h) * 1000 ? await follows(h) : null;
    if (n && t >= n.start * 1000) h = { ...n, young: true };
    cached = { at: t, hunt: h };
    return h;
  }
  const read = (v) => ({ hunt: num(v.hunt ?? v[0]), start: num(v.start ?? v[1]), days: num(v.dayCount ?? v[2]), pool: [...(v.pool ?? v[4] ?? [])].map(num), opened: num(v.opened ?? v[5]), openers: num(v.openers ?? v[6]) });
  /** The hunt set to follow `h`, or null (read at most every 5 minutes; a chain without the read has none). */
  let after = null; // { at, of, hunt }
  async function follows(h) {
    const t = clock();
    if (after && after.of === h.hunt && t - after.at < 5 * MIN) return after.hunt;
    let n = null;
    try {
      if (chain.has("presentsHuntAt")) {
        const r = await chain.view("presentsHuntAt", [h.hunt + 1]);
        const v = read(r.v ?? r[0]);
        if (v.hunt > h.hunt) n = v;
      }
    } catch {} // (a diamond from before the read)
    after = { at: t, of: h.hunt, hunt: n };
    return n;
  }
  /** The hunt after `h` while it is still to start, or null. */
  const next = async (h) => {
    const n = await follows(h);
    return n && n.start * 1000 > clock() ? n : null;
  };
  /** What `account` opened in the hunt now: a bit per day and each day's piece (0 for none). */
  async function mine(account) {
    if (cached?.hunt?.young) return { mask: 0, got: [] }; // (the chain's own clock still says the hunt before it)
    const r = await chain.view("presentsOf", [account]);
    return { mask: num(r.mask ?? r[0]), got: [...(r.got ?? r[1] ?? [])].map(num) };
  }
  /** When hunt `h` ends (a UTC second): with its last day, but for the one the doc keeps open longer (as the chain does). */
  const endsAt = (h) => {
    const o = docOf(h).open;
    return o && o.start === h.start ? Date.parse(o.to) / 1000 : h.start + h.days * DAY_S;
  };
  /** The day it is in hunt `h` now: 0 before it, days + 1 after it (its last day for as long as it stays open past it). */
  const dayNow = (h) => {
    const s = Math.floor(clock() / 1000);
    if (!h.hunt || s < h.start) return 0;
    if (s >= endsAt(h)) return h.days + 1;
    return Math.min(h.days, Math.floor((s - h.start) / DAY_S) + 1);
  };
  /** The spots of the days that have appeared (all of them stay until the hunt ends; none once it has). */
  function shown(h) {
    const d = dayNow(h);
    if (d < 1 || d > h.days) return [];
    return docOf(h).spots.filter((s) => s.day <= d).map((s) => ({ day: s.day, x: s.x, y: s.y, z: s.z, ...(twinOf(h, s.day) ? { u: twinOf(h, s.day) } : {}), where: s.where, hint: s.hint }));
  }

  /** Opens day `day`'s present for `account`, who must be standing by it. */
  async function open(account, day) {
    const prev = opening.get(account);
    if (prev) await prev.catch(() => {});
    const run = (async () => {
      if (!(await ready())) fail(503, "the hunt comes to this world with its next update");
      const h = await hunt(true);
      if (!h.hunt) fail(409, "no hunt is running");
      const d = dayNow(h);
      if (!Number.isInteger(day) || day < 1 || day > h.days) fail(400, "which day's present?");
      if (d > h.days) fail(409, "the hunt is over: see you at the next one!", { over: true });
      if (day > d) fail(409, "that present hasn't appeared yet", { notYet: true });
      const spot = docOf(h).spots.find((s) => s.day === day);
      if (!spot) fail(404, "no such present");
      const at = where(account);
      const p = at?.p;
      const tw = twinOf(h, day), reach = docOf(h).reach;
      if (!p || (Math.hypot(num(p[0]) - spot.x, num(p[2]) - spot.z) > reach && !(tw && Math.hypot(num(p[0]) - tw[0], num(p[2]) - tw[2]) <= reach))) fail(409, "walk right up to the present first", { away: true });
      // right beside it, but only just landed there (a warp, a hello): a present is for whoever travels to it (travel.mjs)
      if (at.settled === false) fail(409, "you only just arrived: walk a few steps, then open it", { away: true, arrived: true });
      const m = await mine(account);
      if (m.mask & (1 << (day - 1))) fail(409, "you already opened that present", { already: true });
      const avoid = new Set();
      for (;;) {
        const typeId = dayPiece(h.pool, day, m.got, avoid, (t) => pieces.get(t)?.tier ?? 0, random);
        if (!typeId) fail(409, "every piece in this hunt's presents is gone");
        try {
          const hash = await chain.send("presentsOpen", [account, day, typeId]);
          cached = null;
          const piece = pieces.get(typeId) ?? { name: `Piece #${typeId}`, tier: 0 };
          log(`presents: Send ID #${account} opened day ${day}: ${piece.name} (${hash})`);
          onOpen(account);
          return { day, typeId, name: piece.name, tier: piece.tier, hash };
        } catch (e) {
          if (e?.refusal?.name !== "WardrobeSoldOut") throw e;
          avoid.add(typeId); // that piece is all gone: another one
        }
      }
    })();
    opening.set(account, run);
    try {
      return await run;
    } finally {
      if (opening.get(account) === run) opening.delete(account);
    }
  }

  /** What hunt `h` is called ("sendmas-2026", "newyear-2027": the page picks its look by it). */
  const idOf = (h) => docOf(h).id ?? "sendmas-2026";
  return { ready, hunt, next, mine, open, shown, dayNow, endsAt, idOf, spots, pieces };
}

/** Handles /api/rh/meta/presents[...]; false for any other path. `m` is one net's meta half, `who` the caller. */
export async function presentsRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/presents" && !p.startsWith("/api/rh/meta/presents/")) return false;
  const P = m.presents;
  if (!P) fail(503, "the hunt isn't open on this chain yet");
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (!m.limit(`presents:${key}`, 60, MIN)) fail(429, "slow down");
  const decor = m.presentsDoc?.decor ?? null;

  if (req.method === "GET" && p === "/api/rh/meta/presents") {
    if (!(await P.ready())) return ok({ module: false, hunt: null, spots: [], mine: null, decor });
    const h = await P.hunt();
    const mine = who.account ? await P.mine(who.account) : null;
    const n = h.hunt ? await P.next(h) : null;
    const pieces = Object.fromEntries([...h.pool, ...(n?.pool ?? [])].map((t) => [t, P.pieces.get(t) ?? { name: `Piece #${t}`, tier: 0 }])); // (the names of what a present may hold)
    // (pool: the pieces in day order, day n's the n-th: a new wearable each day, shown before its day comes)
    const next = n && { id: P.idOf(n), start: n.start, days: n.days, ends: P.endsAt(n), pool: n.pool };
    return ok({ module: true, ...(next ? { next } : {}), hunt: h.hunt ? { id: P.idOf(h), start: h.start, days: h.days, ends: P.endsAt(h), day: P.dayNow(h), opened: h.opened, openers: h.openers, pool: h.pool } : null, spots: h.hunt ? P.shown(h) : [], mine, pieces, decor });
  }
  if (req.method === "POST" && p === "/api/rh/meta/presents/open") {
    if (!who.account) fail(401, "presents are opened for a Send ID: sign up (free) and come back to it", { needAccount: true });
    if (who.readOnly) fail(403, "this Send ID is read-only for now");
    if (!m.limit(`presents-open:${key}`, 10, MIN)) fail(429, "slow down");
    const body = await readBody(req, 1024);
    return ok(await P.open(who.account, Number(body.day)));
  }
  fail(405, "method not allowed");
}
