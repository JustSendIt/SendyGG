/**
 * The Sunken Treasure: the server half (contracts/sendlings/SUNKEN.md; the chests on the deep sea floor are
 * game/public/js/meta/sea/treasure.js).
 *
 *   GET  /api/rh/meta/sunken                 the chests (their spots and hints), how many there are on the chain, what
 *                                            your Send ID found, and the names of the pieces a chest may hold
 *   POST /api/rh/meta/sunken/open {chest}    opens that chest for your Send ID if you are right by it now (the world
 *                                            socket's own position, within `reach` m across and `reachY` m up or down):
 *                                            the operator's sunkenOpen with a piece you don't have yet of that chest's
 *                                            own (a wreck's chest: that ship's and its time's pieces, catalogue `wreck`;
 *                                            the others: the treasure's own), the rarer less often, another if one has
 *                                            sold out
 *
 * Where the chests lie is this file's (game/meta/sunken.json); the chain holds how many there are, which pieces may come
 * out and who opened which chest, once each.
 */
import { MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";
import { pickPiece } from "./presents.mjs";

const num = (v) => Number(v ?? 0);

/**
 * @param o.chain     the net's SendRH chain (view, send, has, deployed)
 * @param o.where     account → { region, p: [x, y, z] } where its world socket is now, or null
 * @param o.doc       game/meta/sunken.json
 * @param o.pieces    wardrobe type id → { name, tier } (the catalogue)
 * @param o.twins     chest → [x, y, z]: its spot in Sendy Universe, whose floor lies higher or lower (universe-twins.json
 *                    `sunken`); a chest opens at either world's spot
 */
export function createSunken({ chain, where, doc, pieces, twins = {}, clock = Date.now, log = () => {}, random = Math.random }) {
  const opening = new Map(); // account -> Promise (one at a time per Send ID)
  let deployed = null; // { at, ok }
  let cached = null; // { at, info }
  async function ready() {
    const t = clock();
    if (deployed && t - deployed.at < MIN) return deployed.ok;
    let ok = false;
    try {
      ok = chain.has("sunkenInfo") && (await chain.deployed("sunkenInfo"));
    } catch {}
    deployed = { at: t, ok };
    return ok;
  }
  /** The chests and pool as the chain has them (read at most every 30 s unless `fresh`). */
  async function info(fresh = false) {
    const t = clock();
    if (!fresh && cached && t - cached.at < 30_000) return cached.info;
    const v = await chain.view("sunkenInfo");
    const i = { chests: num(v.chests ?? v[0]), pool: [...(v.pool ?? v[1] ?? [])].map(num), opened: num(v.opened ?? v[2]), finders: num(v.finders ?? v[3]) };
    cached = { at: t, info: i };
    return i;
  }
  /** What `account` found: a bit per chest and each chest's piece (0 for none). */
  async function mine(account) {
    const r = await chain.view("sunkenOf", [account]);
    return { mask: num(r.mask ?? r[0]), got: [...(r.got ?? r[1] ?? [])].map(num) };
  }
  /** The chests the chain knows (the first `chests` of the file's spots). */
  const spots = (i) => doc.spots.slice(0, i.chests).map((s, chest) => ({ chest, x: s.x, y: s.y, z: s.z, where: s.where, hint: s.hint, ...(s.wreck ? { wreck: s.wreck } : {}), ...(twins[chest] ? { u: twins[chest] } : {}) }));
  /** The pieces chest `spot` may hold: of the chain's pool, its wreck's own (catalogue `wreck`), else those of no wreck. */
  const poolOf = (pool, spot) => {
    const own = pool.filter((t) => (pieces.get(t)?.wreck ?? null) === (spot.wreck ?? null));
    return own.length ? own : pool;
  };
  /** Opens chest `chest` for `account`, who must be right by it. */
  async function open(account, chest) {
    const prev = opening.get(account);
    if (prev) await prev.catch(() => {});
    const run = (async () => {
      if (!(await ready())) fail(503, "the Sunken Treasure comes to this world with its next update");
      const i = await info(true);
      if (!Number.isInteger(chest) || chest < 0 || chest >= Math.min(i.chests, doc.spots.length)) fail(400, "which chest?");
      const spot = doc.spots[chest];
      const p = where(account)?.p, u = twins[chest];
      const by = (x, y, z) => p && Math.hypot(num(p[0]) - x, num(p[2]) - z) <= doc.reach && Math.abs(num(p[1]) - y) <= doc.reachY;
      if (!by(spot.x, spot.y, spot.z) && !(u && by(u[0], u[1], u[2]))) fail(409, "swim right down to the chest first", { away: true });
      const m = await mine(account);
      if (Math.floor(m.mask / 2 ** chest) % 2) fail(409, "you already opened this chest", { already: true });
      const avoid = new Set();
      for (;;) {
        const typeId = pickPiece(poolOf(i.pool, spot), m.got, avoid, (t) => pieces.get(t)?.tier ?? 0, random);
        if (!typeId) fail(409, "every piece of the Sunken Treasure is gone");
        try {
          const hash = await chain.send("sunkenOpen", [account, chest, typeId]);
          cached = null;
          const piece = pieces.get(typeId) ?? { name: `Piece #${typeId}`, tier: 0 };
          log(`sunken: Send ID #${account} opened chest ${chest}: ${piece.name} (${hash})`);
          return { chest, typeId, name: piece.name, tier: piece.tier, hash };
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
  return { ready, info, mine, open, spots, pieces };
}

/** Handles /api/rh/meta/sunken[...]; false for any other path. `m` is one net's meta half, `who` the caller. */
export async function sunkenRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/sunken" && !p.startsWith("/api/rh/meta/sunken/")) return false;
  const S = m.sunken;
  if (!S) fail(503, "the Sunken Treasure isn't on this chain yet");
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (!m.limit(`sunken:${key}`, 60, MIN)) fail(429, "slow down");
  if (req.method === "GET" && p === "/api/rh/meta/sunken") {
    if (!(await S.ready())) return ok({ module: false, chests: [], mine: null, pieces: {} });
    const i = await S.info();
    const mine = who.account ? await S.mine(who.account) : null;
    const pieces = Object.fromEntries(i.pool.map((t) => [t, S.pieces.get(t) ?? { name: `Piece #${t}`, tier: 0 }]));
    return ok({ module: true, chests: S.spots(i), opened: i.opened, finders: i.finders, mine, pieces });
  }
  if (req.method === "POST" && p === "/api/rh/meta/sunken/open") {
    if (!who.account) fail(401, "treasure is opened for a Send ID: sign up (free) and come back to it", { needAccount: true });
    if (who.readOnly) fail(403, "this Send ID is read-only for now");
    if (!m.limit(`sunken-open:${key}`, 10, MIN)) fail(429, "slow down");
    const body = await readBody(req, 1024);
    return ok(await S.open(who.account, Number(body.chest)));
  }
  fail(405, "method not allowed");
}
