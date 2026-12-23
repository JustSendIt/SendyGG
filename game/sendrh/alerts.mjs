/**
 * SendRH server: "tell me when this person posts" (G2). A switch on each follow, kept here off-chain
 * (nobody else's business: on-chain it would publish who watches whom, SOCIAL.md "Wall alerts"),
 * feeding the bell (notifications.mjs) when someone you follow posts.
 *
 *   GET  /api/rh/alerts                    { alerts: [{ account, at }], max }: whose posts ring your bell
 *   POST /api/rh/alerts { account, on }    turns one on (you must follow them) or off
 *
 * The rules:
 *   - Only for someone you follow (rhSocialFollowSince), never yourself; at most ALERTS_MAX switches.
 *     Unfollowing (RhFollowed off) turns it off.
 *   - A post rings the bell when it lands in a block after the switch was turned on (so a re-read of old
 *     logs never rings for posts from before), unless you muted them. A private post (a squad or
 *     holders-only wall) rings only for someone the chain lets read it, and never quotes it; a
 *     community's founder announcements don't ring.
 *   - The flood guard: at most ALERT_ROWS bell rows per person you follow per ALERT_WINDOW; later posts
 *     in the window are rolled into the last row ("posted 5 new posts"), which shows as unread again.
 *     At most ALERT_DAY_MAX post alerts per account a UTC day, whoever posts.
 *   - A post its author deletes or a moderator hides takes its quote out of every bell it rang: a row about it alone
 *     goes; a rolled-up row keeps its count and loses the quote.
 */
import { MEDIA_DROP, followSince, nameOf, postOf, spaceCanRead, unfollowOf } from "./glue.mjs";
import { memKeyring } from "./keyring.mjs";
import { notifyLink, raiseMark } from "./notifications.mjs";
import { MIN, fail, now, utcDay } from "./util.mjs";

const POST_ANNOUNCE = 4; // LibRhSocial RH_POST_ANNOUNCE: a community's founder sentence
/** The dials (env; game/PUBLIC.md). */
export function alertLimits(env = process.env) {
  const n = (k, d, lo = 0) => {
    const v = Number(env[k]);
    return env[k] === undefined || env[k] === "" || !Number.isFinite(v) ? d : Math.max(lo, v);
  };
  return {
    max: n("SEND_RH_ALERTS_MAX", 200, 1),
    windowMs: n("SEND_RH_ALERT_WINDOW_MINUTES", 60, 1) * MIN,
    rows: n("SEND_RH_ALERT_ROWS", 3, 1),
    dayMax: n("SEND_RH_ALERT_DAY_MAX", 100, 1),
    fanout: n("SEND_RH_ALERT_FANOUT", 1000, 1),
  };
}

/**
 * @param o.db, o.chain, o.limit, o.clock
 * @param o.bell     notifications.mjs (notify, muted)
 * @param o.content  content.mjs (quote: public, confirmed words only)
 * @param o.keys     the save's keyring (a rolled-up row's new text is sealed like any bell text)
 */
export function createAlerts({ db, chain, bell, content, limit, keys = memKeyring(db.file), clock = now, limits = alertLimits() }) {
  const L = limits;
  const names = new Map();
  async function name(account) {
    const hit = names.get(account);
    if (hit && clock() - hit.at < 5 * MIN) return hit.name;
    const v = await nameOf(chain, account).catch(() => `Send ID #${account}`);
    if (names.size > 2000) names.clear();
    names.set(account, { at: clock(), name: v });
    return v;
  }

  function list(account) {
    const alerts = db.prepare("SELECT target, at FROM post_alerts WHERE account = ? ORDER BY at DESC").all(account).map((r) => ({ account: r.target, at: r.at }));
    return { alerts, max: L.max };
  }

  async function set(account, target, on) {
    target = Number(target);
    if (!Number.isSafeInteger(target) || target <= 0) fail(400, "account must be a Send ID");
    if (target === account) fail(400, "your own posts don't need an alert");
    if (!limit(`alerts:${account}`, 60, 10 * MIN)) fail(429, "slow down");
    if (!on) return { ok: true, on: false, changed: Number(db.prepare("DELETE FROM post_alerts WHERE account = ? AND target = ?").run(account, target).changes) };
    if (db.prepare("SELECT 1 FROM post_alerts WHERE account = ? AND target = ?").get(account, target)) return { ok: true, on: true, changed: 0 };
    if (db.prepare("SELECT COUNT(*) AS n FROM post_alerts WHERE account = ?").get(account).n >= L.max) fail(400, `at most ${L.max} people's posts can ring your bell: turn one off first`);
    if (!(await followSince(chain, account, target))) fail(409, "follow them first: post alerts are for people you follow");
    const fromBlock = await chain.blockNumber();
    db.prepare("INSERT OR IGNORE INTO post_alerts (account, target, at, from_block) VALUES (?, ?, ?, ?)").run(account, target, clock(), fromBlock);
    return { ok: true, on: true, changed: 1 };
  }

  /**
   * The furthest post this handler has rung for, per chain ("block:logIndex", like the bell's own mark; post alerts
   * call notify, not the bell's onLog, so they keep their own): a post at or before it is a replay and never rings or
   * rolls into a row again, even when its row was cleared since (#22). The indexer raises it to its cursor at its first
   * pass and before any replay (#54).
   */
  const hwKey = (net) => `alerts:hw:${net ?? chain?.net ?? "local"}`;
  const passed = (ctx) => {
    const [b, i] = String(db.meta?.get?.(hwKey(ctx.net)) ?? "").split(":").map(Number);
    if (!Number.isFinite(b) || !Number.isFinite(i) || ctx.block === undefined) return false;
    return ctx.block < b || (ctx.block === b && (ctx.logIndex ?? 0) <= i);
  };
  const pass = (ctx) => ctx.block !== undefined && db.meta?.set?.(hwKey(ctx.net), `${ctx.block}:${ctx.logIndex ?? 0}`);
  const handledUpTo = (block, net) => raiseMark(db, hwKey(net), block);

  /** The indexer's handler (after the content store's, so a post's words are confirmed and quotable). */
  async function onLog(log, ev, ctx) {
    const gone = ev && MEDIA_DROP[ev.name]?.(ev); // RhPostDeleted / RhPostHidden: { ref: "post:<id>" }
    if (gone?.ref?.startsWith("post:")) return void forgetPost(gone.ref.slice(5));
    const unf = unfollowOf(ev);
    if (unf) {
      // only an unfollow after the switch was turned on ends it: an old one read again (a replay) never does (S12)
      db.prepare("DELETE FROM post_alerts WHERE account = ? AND target = ? AND from_block < ?").run(unf.follower, unf.followee, ctx.block);
      return;
    }
    const post = postOf(ev);
    if (!post || !post.author || post.kind === POST_ANNOUNCE) return;
    if (passed(ctx)) return; // a replay: rung (or rolled up, or passed) already
    await ring(post, ctx);
    pass(ctx); // after every row it rang: a pass that failed half-way is read again, and src keeps each row once
  }

  async function ring(post, ctx) {
    const rows = db.prepare("SELECT * FROM post_alerts WHERE target = ? AND from_block < ? ORDER BY at LIMIT ?").all(post.author, ctx.block, L.fanout);
    if (!rows.length) return;
    const t = ctx.time ? ctx.time * 1000 : clock();
    const who = await name(post.author);
    const quote = post.private ? null : content?.quote(post.hash, 60, post.author);
    const pictured = post.media && !/^0x0*$/.test(post.media);
    const one = `${who} posted${quote ? `: “${quote}”` : pictured ? " a picture" : ""}`;
    const href = notifyLink(`/p/${post.id}`);
    const dayStart = Date.parse(`${utcDay(t)}T00:00:00Z`);
    for (const r of rows) {
      if (r.win_at !== null && t < r.win_at) continue; // an older log read again: its window has passed
      if (bell.muted(r.account, post.author)) continue;
      if (post.private && !(await spaceCanRead(chain, post.space, r.account).catch(() => false))) continue;
      const win = r.win_at === null || t - r.win_at >= L.windowMs ? { at: t, n: 0 } : { at: r.win_at, n: r.win_n };
      const src = `pa:${ctx.block}:${ctx.logIndex}:${r.account}`;
      if (db.prepare("SELECT 1 FROM notifications WHERE src = ?").get(src)) continue; // rung already (a re-read)
      if (win.n < L.rows) {
        if (db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account = ? AND src LIKE 'pa:%' AND created_at >= ?").get(r.account, dayStart).n >= L.dayMax) continue;
        if (!bell.notify(r.account, { kind: "social", icon: "📣", text: one, href, actor: post.author, src, at: t })) continue;
        const id = db.prepare("SELECT id FROM notifications WHERE src = ?").get(src)?.id ?? null;
        db.prepare("UPDATE post_alerts SET win_at = ?, win_n = ?, last_id = ?, last_n = 1 WHERE account = ? AND target = ?").run(win.at, win.n + 1, id, r.account, post.author);
        continue;
      }
      // the window is full: the last row stands for this post too
      const last = r.last_id ? db.prepare("SELECT id FROM notifications WHERE id = ? AND account = ?").get(r.last_id, r.account) : null;
      if (!last) continue; // cleared: nothing to roll into until the next window
      const n = r.last_n + 1;
      const text = `${who} posted ${n} new posts${quote ? `. The latest: “${quote}”` : ""}`;
      db.prepare("UPDATE notifications SET text = ?, href = ?, read_at = NULL WHERE id = ? AND account = ?").run(keys.seal(text.slice(0, 240)), href, last.id, r.account);
      db.prepare("UPDATE post_alerts SET last_n = ? WHERE account = ? AND target = ?").run(n, r.account, post.author);
    }
  }

  /** A deleted or hidden post leaves the bells it rang: rows about it alone go, rolled-up rows lose its quote. */
  function forgetPost(id) {
    const href = notifyLink(`/p/${id}`);
    for (const r of db.prepare("SELECT id, text FROM notifications WHERE src LIKE 'pa:%' AND href = ?").all(href)) {
      const text = keys.open(r.text) ?? "";
      const rolled = /^(.*? posted \d+ new posts)/.exec(text);
      if (rolled) db.prepare("UPDATE notifications SET text = ? WHERE id = ?").run(keys.seal(rolled[1]), r.id);
      else db.prepare("DELETE FROM notifications WHERE id = ?").run(r.id);
    }
  }

  return { list, set, onLog, handledUpTo, limits: L };
}
