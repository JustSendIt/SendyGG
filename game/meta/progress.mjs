/**
 * Sendy's Universe: a Send ID's own progress in the world, over the net's meta store
 * (store.mjs): last position, colours, shards, Send Blocks, stars, the Glitchdex, mutes
 * and chat budgets. Guests keep theirs in the browser (UNIVERSE.md §6).
 */
import { utcDay } from "../sendrh/util.mjs";

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** Default colours, picked by Send ID until the player sets their own: Sendy's lime on black first, then the brand's
 *  black, white and greens with a few other accents (pink is one accent among them, not the theme). */
const PALETTE = [
  ["#9ee81f", "#111410", "#f4f6f0"],
  ["#f4f6f0", "#111410", "#9ee81f"],
  ["#111410", "#f4f6f0", "#c6f000"],
  ["#00c805", "#111410", "#ffb340"],
  ["#00e5ff", "#111410", "#9ee81f"],
  ["#ffb340", "#111410", "#9fe0ff"],
  ["#9fe0ff", "#1d2a3a", "#c6f000"],
  ["#c6f000", "#111410", "#ff7a3d"],
  ["#7b5cff", "#f4f6f0", "#c6f000"],
  ["#ff5c5c", "#111410", "#ffe14d"],
  ["#4dffb8", "#111410", "#f4f6f0"],
  ["#ff2bd6", "#111410", "#9ee81f"],
];
export const defaultColors = (account) => {
  const [primary, secondary, accent] = PALETTE[(Math.max(0, Number(account) || 0) * 7) % PALETTE.length];
  return { primary, secondary, accent };
};
/** The UTC midnight after `t` (when the day's Send Blocks come back). */
export const nextUtcMidnight = (t) => (Math.floor(t / 86_400_000) + 1) * 86_400_000;

export function createProgress({ db, clock = Date.now, score = () => 0 }) {
  const q = {
    pos: db.prepare("SELECT region, x, y, z, ry, at FROM positions WHERE account = ?"),
    setPos: db.prepare("INSERT INTO positions (account, region, x, y, z, ry, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET region = excluded.region, x = excluded.x, y = excluded.y, z = excluded.z, ry = excluded.ry, at = excluded.at"),
    player: db.prepare("SELECT shards, colors FROM players WHERE account = ?"),
    ensure: db.prepare("INSERT INTO players (account) VALUES (?) ON CONFLICT(account) DO NOTHING"),
    addShards: db.prepare("UPDATE players SET shards = shards + ? WHERE account = ?"),
    setColors: db.prepare("UPDATE players SET colors = ? WHERE account = ?"),
    found: db.prepare("INSERT INTO shards_found (account, shard, at) VALUES (?,?,?) ON CONFLICT DO NOTHING"),
    foundList: db.prepare("SELECT shard FROM shards_found WHERE account = ? ORDER BY at"),
    hit: db.prepare("INSERT INTO blocks_hit (account, block, day, shards, at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING"),
    hitToday: db.prepare("SELECT block FROM blocks_hit WHERE account = ? AND day = ?"),
    star: db.prepare("INSERT INTO stars (account, star, at) VALUES (?,?,?) ON CONFLICT DO NOTHING"),
    stars: db.prepare("SELECT star FROM stars WHERE account = ? ORDER BY at"),
    dex: db.prepare("SELECT species, count, best, first_at FROM glitchdex WHERE account = ? ORDER BY first_at"),
    catch: db.prepare("INSERT INTO glitchdex (account, species, count, best, first_at) VALUES (?,?,1,?,?) ON CONFLICT(account, species) DO UPDATE SET count = count + 1, best = MAX(best, excluded.best)"),
    used: db.prepare("INSERT INTO encounters_used (nonce, exp) VALUES (?,?) ON CONFLICT DO NOTHING"),
    sweepUsed: db.prepare("DELETE FROM encounters_used WHERE exp < ?"),
    mute: db.prepare("INSERT INTO mutes (account, until, by) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET until = excluded.until, by = excluded.by"),
    unmute: db.prepare("DELETE FROM mutes WHERE account = ?"),
    muted: db.prepare("SELECT until FROM mutes WHERE account = ? AND until > ?"),
    chatUse: db.prepare("INSERT INTO chat_budget (account, day, count) VALUES (?,?,1) ON CONFLICT(account, day) DO UPDATE SET count = count + 1 WHERE count < ?"),
    sweepChat: db.prepare("DELETE FROM chat_budget WHERE day < ?"),
  };
  const ensure = (a) => q.ensure.run(a);

  return {
    position: (account) => q.pos.get(account) ?? null,
    savePosition(account, region, p, ry) {
      q.setPos.run(account, region, p[0], p[1], p[2], ry, clock());
    },
    colors(account) {
      const row = q.player.get(account);
      try {
        return row?.colors ? JSON.parse(row.colors) : defaultColors(account);
      } catch {
        return defaultColors(account);
      }
    },
    setColors(account, c) {
      ensure(account);
      q.setColors.run(JSON.stringify({ primary: c.primary.toLowerCase(), secondary: c.secondary.toLowerCase(), accent: c.accent.toLowerCase() }), account);
    },
    shards: (account) => q.player.get(account)?.shards ?? 0,
    found: (account) => q.foundList.all(account).map((r) => r.shard),
    blocksToday: (account) => q.hitToday.all(account, utcDay(clock())).map((r) => r.block),
    stars: (account) => q.stars.all(account).map((r) => r.star),
    glitchdex: (account) => q.dex.all(account).map((r) => ({ species: r.species, count: r.count, best: r.best, firstAt: r.first_at })),
    /** A Send Block's shards for today, once: { ok, shards } or { ok: false } when it was already hit today. */
    hitBlock(account, block, shards) {
      return db.tx(() => {
        ensure(account);
        if (q.hit.run(account, block, utcDay(clock()), shards, clock()).changes !== 1) return { ok: false };
        q.addShards.run(shards, account);
        return { ok: true, shards };
      });
    },
    /** A placed shard, once ever: true when it was new. */
    findShard(account, shard) {
      return db.tx(() => {
        ensure(account);
        if (q.found.run(account, shard, clock()).changes !== 1) return false;
        q.addShards.run(1, account);
        return true;
      });
    },
    /** A star for a challenge met: true when it is new (and then Universe XP toward the level: xp.mjs SCORE_XP). */
    star(account, star) {
      const fresh = q.star.run(account, star, clock()).changes === 1;
      if (fresh) score(account, "star");
      return fresh;
    },
    recordCatch(account, species, level) {
      q.catch.run(account, species, level, clock());
    },
    /** Marks an encounter spent; false if it already was (a second catch of one encounter). */
    spendEncounter(nonce, exp) {
      if (Math.random() < 0.02) q.sweepUsed.run(clock());
      return q.used.run(nonce, exp).changes === 1;
    },
    mute: (account, until, by) => q.mute.run(account, until, by),
    unmute: (account) => q.unmute.run(account),
    mutedUntil: (account) => q.muted.get(account, clock())?.until ?? 0,
    /** One line of today's chat budget: false once the account has sent `max` today. */
    chatBudget(account, max) {
      if (Math.random() < 0.01) q.sweepChat.run(utcDay(clock() - 2 * 86_400_000));
      return q.chatUse.run(account, utcDay(clock()), max).changes === 1;
    },
  };
}
