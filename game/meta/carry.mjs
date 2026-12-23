/**
 * Sendy's Universe: a guest's progress, carried over to the Send ID they get (UNIVERSE.md §6, "A guest's
 * progress").
 *
 *   POST /api/rh/meta/carry {found, shards, day, blocks, dex, dryRun?}
 *        → { saved, nothing, carried: { shards, foundShards, blockShards, blocks, catches, species, stars }, left, total }
 *        409 { already: true, at } once this Send ID has taken a guest's progress
 *
 * A guest's shards, Send Blocks and Glitchdex live in their browser (public/js/meta/fun/progress.js): the server
 * rolled each block and each catch but kept nothing, so it can't know what the guest really earned. The browser's
 * record is a claim, and it is taken only as far as the world allows:
 *
 *   placed shards   only ids that are placed shards in world-items.json; +1 shard each that is new to the Send ID
 *   block shards    the record's shards beyond its placed ones, up to one day of every Send Block at the jackpot
 *                   (BLOCK_SHARD_TOP a block): older days can't be checked, so they are capped, not believed
 *   today's blocks  only real Send Blocks, only when the record is today's (UTC): marked bopped, so they don't pay
 *                   twice today; their shards are in the block shards above
 *   Glitchdex       only real species, at most DEX_PER_SPECIES catches of each, the best level at most the
 *                   species' top level (maxLevel, as makeEncounter rolls it)
 *   stars           recomputed by the server's rules from what was carried (every placed shard of a region,
 *                   every Glitchling of a type), never taken from the record
 *   stars of space  not carried: the server takes one only when the world socket saw you near it (rings.mjs),
 *                   and it never watches a guest fly, so a Send ID flies to them again
 *
 * Once per Send ID (guest_carries), in one transaction. Shards, stars and Glitchlings are the game's own: no
 * Send Power, no board, no tokens, nothing on the chain. The sky race's rings, AirDrop catches and Universe XP are
 * a Send ID's only, so a guest never has any to carry, and a carried star pays no Universe XP (only a star this
 * server saw found does: progress.star, xp.mjs).
 */
import { HttpError, MIN, fail, readBody, sendJson } from "../sendrh/util.mjs";

export const CARRY_SCHEMA = `
-- a guest's progress taken by a Send ID, once: when, and counts of what was taken (no ids, no address)
CREATE TABLE IF NOT EXISTS guest_carries (account INTEGER PRIMARY KEY, at INTEGER NOT NULL, carried TEXT NOT NULL);
`;
export const DEX_PER_SPECIES = 10;
export const BLOCK_SHARD_TOP = 5; // a Send Block's jackpot (items.mjs rollBlock)
const DAY_MS = 86_400_000;
const MAX_IDS = 500; // a record's lists are looked at up to this many entries
const MAX_SPECIES = 64;

/** The highest level an encounter of species `g` can roll (items.mjs makeEncounter: 2 + 0..8, +4 rare, +2 in the frontier). */
export const maxLevel = (g) => 2 + 8 + (g.rarity === "rare" ? 4 : 0) + (g.regions?.includes("frontier") ? 2 : 0);
export const MIN_LEVEL = 2;

const ids = (v) => (Array.isArray(v) ? [...new Set(v.slice(0, MAX_IDS).filter((x) => typeof x === "string" && x.length <= 64))] : []);
const int = (v) => (Number.isSafeInteger(v) ? v : null);

/**
 * What the server would take from a guest's `record` for a Send ID that already `have`s some progress
 * ({ found: Set, blocksToday: Set, dex: Map species→{count,best}, stars: Set }). Pure: writes nothing.
 */
export function planCarry(items, record, have, now) {
  const r = record && typeof record === "object" ? record : {};
  const shardIds = ids(r.found).filter((id) => items.items.get(id)?.kind === "shard");
  const found = shardIds.filter((id) => !have.found.has(id));
  const blockCount = [...items.items.values()].filter((it) => it.kind === "sendBlock").length;
  const cap = BLOCK_SHARD_TOP * blockCount;
  const claimed = Math.max(0, (int(r.shards) ?? 0) - shardIds.length);
  const blockShards = Math.min(claimed, cap);
  const today = Math.floor(now / DAY_MS);
  const blocks = int(r.day) === today ? ids(r.blocks).filter((id) => items.items.get(id)?.kind === "sendBlock" && !have.blocksToday.has(id)) : [];
  const dex = [];
  let over = 0;
  const entries = r.dex && typeof r.dex === "object" && !Array.isArray(r.dex) ? Object.entries(r.dex).slice(0, MAX_SPECIES) : [];
  for (const [species, d] of entries) {
    const g = items.species.get(species);
    const count = int(d?.count);
    if (!g || count == null || count < 1) continue;
    const best = Math.min(maxLevel(g), Math.max(MIN_LEVEL, int(d?.best) ?? MIN_LEVEL));
    dex.push({ species, count: Math.min(count, DEX_PER_SPECIES), best });
    over += Math.max(0, count - DEX_PER_SPECIES);
  }
  // the stars this would complete, by the server's own rules (routes.mjs /shard and /catch)
  const allFound = new Set([...have.found, ...found]);
  const allDex = new Set([...have.dex.keys(), ...dex.map((d) => d.species)]);
  const stars = [];
  for (const [region, list] of items.shardsByRegion) if (list.every((id) => allFound.has(id)) && !have.stars.has(`shards:${region}`)) stars.push(`shards:${region}`);
  for (const type of new Set([...items.species.values()].map((g) => g.type))) {
    const ofType = [...items.species.values()].filter((g) => g.type === type);
    if (ofType.every((g) => allDex.has(g.id)) && !have.stars.has(`dex:${type}`)) stars.push(`dex:${type}`);
  }
  const catches = dex.reduce((n, d) => n + d.count, 0);
  return {
    found,
    blocks,
    blockShards,
    dex,
    stars,
    counts: { shards: found.length + blockShards, foundShards: found.length, blockShards, blocks: blocks.length, catches, species: dex.length, stars },
    left: { blockShards: claimed - blockShards, blockShardCap: cap, catches: over },
    empty: !found.length && !blockShards && !blocks.length && !dex.length,
  };
}

/** The carry-over on one net's meta store (store.mjs): `done(account)`, `plan(account, record)`, `take(account, record)`. */
export function createCarry({ db, items, progress, clock = Date.now }) {
  db.exec(CARRY_SCHEMA);
  const q = {
    done: db.prepare("SELECT at FROM guest_carries WHERE account = ?"),
    mark: db.prepare("INSERT INTO guest_carries (account, at, carried) VALUES (?,?,?) ON CONFLICT(account) DO NOTHING"),
    ensure: db.prepare("INSERT INTO players (account) VALUES (?) ON CONFLICT(account) DO NOTHING"),
    addShards: db.prepare("UPDATE players SET shards = shards + ? WHERE account = ?"),
    found: db.prepare("INSERT INTO shards_found (account, shard, at) VALUES (?,?,?) ON CONFLICT DO NOTHING"),
    hit: db.prepare("INSERT INTO blocks_hit (account, block, day, shards, at) VALUES (?,?,?,0,?) ON CONFLICT DO NOTHING"),
    dex: db.prepare("INSERT INTO glitchdex (account, species, count, best, first_at) VALUES (?,?,?,?,?) ON CONFLICT(account, species) DO UPDATE SET count = count + excluded.count, best = MAX(best, excluded.best)"),
    star: db.prepare("INSERT INTO stars (account, star, at) VALUES (?,?,?) ON CONFLICT DO NOTHING"),
  };
  const haveOf = (account) => ({
    found: new Set(progress.found(account)),
    blocksToday: new Set(progress.blocksToday(account)),
    dex: new Map(progress.glitchdex(account).map((d) => [d.species, d])),
    stars: new Set(progress.stars(account)),
  });
  return {
    /** When this Send ID took a guest's progress (ms), or 0. */
    done: (account) => q.done.get(account)?.at ?? 0,
    plan: (account, record) => planCarry(items, record, haveOf(account), clock()),
    /** Takes it, once: the plan, or { already: at } when this Send ID already did. */
    take(account, record) {
      return db.tx(() => {
        const t = clock();
        const at = q.done.get(account)?.at;
        if (at) return { already: at };
        const plan = planCarry(items, record, haveOf(account), t);
        if (plan.empty) return plan; // nothing to take: the once isn't spent
        q.mark.run(account, t, JSON.stringify(plan.counts));
        q.ensure.run(account);
        // found and today's blocks only as the plan named them (new to this Send ID), +1 shard for each placed one
        for (const id of plan.found) q.found.run(account, id, t);
        const day = new Date(t).toISOString().slice(0, 10); // the store's day key (sendrh/util.mjs utcDay)
        for (const id of plan.blocks) q.hit.run(account, id, day, t);
        q.addShards.run(plan.found.length + plan.blockShards, account);
        for (const d of plan.dex) q.dex.run(account, d.species, d.count, d.best, t);
        for (const s of plan.stars) q.star.run(account, s, t);
        return plan;
      });
    },
  };
}

/**
 * POST /api/rh/meta/carry: answers false for any other path. `who` is routes.mjs caller(): a guest (account 0) is
 * refused; `dryRun: true` answers what would be taken, and writes nothing.
 */
export async function carryRoute(m, req, res, url, who) {
  if (url.pathname !== "/api/rh/meta/carry") return false;
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!who.account) fail(401, "carrying a guest's progress over needs a Send ID, signed in", { needAccount: true });
  if (!m.limit(`metacarry:a${who.account}`, 10, MIN)) fail(429, "slow down");
  const body = await readBody(req, 8 * 1024);
  m.carry ??= createCarry({ db: m.db, items: m.items, progress: m.progress, clock: m.clock });
  const at = m.carry.done(who.account);
  if (at) throw new HttpError(409, "this Send ID already took a guest's progress once", { already: true, at });
  const out = body.dryRun === true ? m.carry.plan(who.account, body) : m.carry.take(who.account, body);
  if (out.already) throw new HttpError(409, "this Send ID already took a guest's progress once", { already: true, at: out.already });
  const saved = body.dryRun !== true && !out.empty;
  sendJson(res, 200, { saved, nothing: out.empty, carried: out.counts, left: out.left, total: m.progress.shards(who.account), ...(saved ? { stars: m.progress.stars(who.account) } : {}) });
  return true;
}
