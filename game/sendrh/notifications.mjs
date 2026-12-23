/**
 * SendRH server: the bell, built from the SendRH modules' events.
 *
 *   GET    /api/rh/notifications          newest 50 and the unread count
 *   POST   /api/rh/notifications/read     {ids?}: mark read (all when no ids)
 *   DELETE /api/rh/notifications[/:id]    clear all, or one
 *   GET|POST /api/rh/mutes, DELETE /api/rh/mutes/:account
 *
 * The site's rules (inventory-social.md N1/N2, inventory-identity.md E1/E2;
 * S:4436-4482): text cut to 240; links are game paths only (site-relative,
 * <= 200 characters, a conservative character set, never //host); three buckets
 * trimmed separately (social 50, alert 50, everything else 200) so social volume
 * never pushes out a level-up or a restriction notice; notifyOnce skips the same
 * text to the same person within 10 minutes and a fourth row from one actor in
 * that window. Muted actors never reach a bell. Which event tells whom is the
 * catalogue in glue.mjs (NOTIFY). A bell's text can quote someone's words, so it
 * is encrypted at rest under the save's keyring (game/PRIVACY.md).
 */
import { NOTIFY, accountOf, isModerator, nameOf } from "./glue.mjs";
import { memKeyring } from "./keyring.mjs";
import { MIN, fail, now } from "./util.mjs";

export const NOTIF_KEEP = 50;
export const NOTIF_KEEP_ALERT = 50;
export const NOTIF_KEEP_SYSTEM = 200;
export const SOCIAL_PER_ACTOR = 3;
export const ONCE_WINDOW = 10 * MIN;
const MUTES_MAX = 500;

/** S:4446: a game path, or nothing. */
export function notifyLink(href) {
  const h = String(href ?? "");
  if (!h || h.length > 200 || !h.startsWith("/") || h.startsWith("//")) return null;
  return /^\/[A-Za-z0-9/_\-.~%?#=&+]*$/.test(h) ? h : null;
}

export function createBell({ db, chain, content, limit, keys = memKeyring(db.file), clock = now }) {
  const names = new Map(); // account -> { at, name }

  function notify(account, { kind = "update", icon = "🔔", text, href = null, actor = null, src = null, at = clock() }) {
    account = Number(account);
    if (!account || !text) return false;
    const r = db
      .prepare("INSERT OR IGNORE INTO notifications (account, kind, icon, text, href, actor, created_at, src) VALUES (?,?,?,?,?,?,?,?)")
      .run(account, kind, icon, keys.seal(String(text).slice(0, 240)), notifyLink(href), actor ? Number(actor) : null, at, src);
    if (!r.changes) return false;
    if (kind === "social" || kind === "alert") {
      db.prepare(`DELETE FROM notifications WHERE account = ? AND kind = ? AND id NOT IN (SELECT id FROM notifications WHERE account = ? AND kind = ? ORDER BY id DESC LIMIT ?)`).run(
        account,
        kind,
        account,
        kind,
        kind === "social" ? NOTIF_KEEP : NOTIF_KEEP_ALERT,
      );
    } else {
      db.prepare(
        `DELETE FROM notifications WHERE account = ? AND kind NOT IN ('social','alert') AND id NOT IN (SELECT id FROM notifications WHERE account = ? AND kind NOT IN ('social','alert') ORDER BY id DESC LIMIT ?)`,
      ).run(account, account, NOTIF_KEEP_SYSTEM);
    }
    return true;
  }

  /** S:4470: the social throttle. */
  function notifyOnce(account, row) {
    const at = row.at ?? clock();
    const t = String(row.text).slice(0, 240);
    // the same words within the window: each one opened (they are encrypted, so SQL can't compare them)
    if (db.prepare("SELECT text FROM notifications WHERE account = ? AND created_at > ?").all(account, at - ONCE_WINDOW).some((r) => keys.open(r.text) === t)) return false;
    if (row.actor && db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account = ? AND actor = ? AND created_at > ?").get(account, Number(row.actor), at - ONCE_WINDOW).n >= SOCIAL_PER_ACTOR) return false;
    return notify(account, { ...row, text: t });
  }

  const muted = (account, actor) => !!actor && !!db.prepare("SELECT 1 FROM mutes WHERE account = ? AND muted = ?").get(Number(account), Number(actor));

  async function name(account) {
    const hit = names.get(String(account));
    if (hit && clock() - hit.at < 5 * MIN) return hit.name;
    const n = await nameOf(chain, Number(account)).catch(() => `Send ID #${account}`);
    names.set(String(account), { at: clock(), name: n });
    return n;
  }
  const ctxFor = () => ({
    ref: (r) => db.prepare("SELECT * FROM refs WHERE ref = ?").get(r) ?? null,
    name,
    quote: (hash, n, author) => content?.quote(hash, n, author) ?? null,
    members: (grp, cap = 200) => db.prepare("SELECT account FROM members WHERE grp = ? ORDER BY account LIMIT ?").all(grp, cap).map((r) => r.account),
    /** The Send IDs of the moderators' wallets (RhModeratorSet), still moderators on-chain. */
    moderators: async (cap = 50) => {
      const out = new Set();
      for (const { address } of db.prepare("SELECT address FROM moderators LIMIT ?").all(cap)) {
        if (!(await isModerator(chain, address).catch(() => false))) continue;
        const id = await accountOf(chain, address).catch(() => 0);
        if (id) out.add(id);
      }
      return [...out];
    },
  });

  /**
   * The furthest log the bell has rung for, per chain ("block:logIndex" in the store's meta): a log at or before it is
   * a replay (the walker read old blocks again) and never rings, even when its row was trimmed or cleared since (S12
   * of the 78d93b3 audit: a replay brought cleared bells back unread and trimmed people's current ones).
   */
  const hwKey = (net) => `bell:hw:${net ?? chain?.net ?? "local"}`;
  // a late log (ctx.late: a fresh topic read alone from its own mark, because a walk without it passed its block: the
  // indexer, U18) lies behind the walker's mark but was never rung: it has a mark of its own, so a late read that
  // stopped half-way and runs again rings nothing twice either
  const markKey = (ctx) => (ctx.late ? `bell:late:${ctx.net ?? chain?.net ?? "local"}` : hwKey(ctx.net));
  const passed = (ctx) => {
    const [b, i] = String(db.meta?.get?.(markKey(ctx)) ?? "").split(":").map(Number);
    if (!Number.isFinite(b) || !Number.isFinite(i) || ctx.block === undefined) return false;
    return ctx.block < b || (ctx.block === b && ctx.logIndex <= i);
  };
  const pass = (ctx) => ctx.block !== undefined && db.meta?.set?.(markKey(ctx), `${ctx.block}:${ctx.logIndex ?? 0}`);
  /** Raises the mark to the end of `block` when it is below (never lowers it): every log up to it was handled (#54). */
  const handledUpTo = (block, net) => raiseMark(db, hwKey(net), block);

  /** The indexer's handler. */
  async function onLog(log, ev, ctx) {
    const rule = ev && NOTIFY[ev.name];
    if (!rule || (rule.when && !rule.when(ev))) return;
    if (passed(ctx)) return; // a replay: rung (or passed) already
    const x = ctxFor();
    let to = await rule.to(ev, x);
    to = (Array.isArray(to) ? to : [to]).map((v) => (v === undefined || v === null ? 0 : Number(v))).filter(Boolean);
    const actor = rule.actor ? Number(rule.actor(ev) ?? 0) || null : null;
    for (const account of new Set(to)) {
      if (actor && account === actor) continue; // never about your own doing
      if (!rule.noMute && muted(account, actor)) continue;
      const row = {
        kind: rule.kind,
        icon: typeof rule.icon === "function" ? rule.icon(ev) : rule.icon,
        text: await rule.text(ev, x),
        href: rule.href ? rule.href(ev, x) : null,
        actor,
        src: `${ctx.block}:${ctx.logIndex}:${account}`,
        at: ctx.time ? ctx.time * 1000 : clock(),
      };
      if (rule.once) notifyOnce(account, row);
      else notify(account, row);
    }
    pass(ctx); // (after every bell it rings: a pass that failed half-way is read again, and src keeps it once)
  }

  function list(account) {
    const items = db
      .prepare("SELECT id, kind, icon, text, href, actor, created_at, read_at FROM notifications WHERE account = ? ORDER BY id DESC LIMIT 50")
      .all(account)
      .map((r) => ({ id: r.id, kind: r.kind, icon: r.icon, text: keys.open(r.text) ?? "", href: r.href, actor: r.actor, createdAt: r.created_at, read: !!r.read_at }));
    const unread = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE account = ? AND read_at IS NULL").get(account).n;
    return { items, unread };
  }
  function markRead(account, ids) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 200 || !ids.every((i) => Number.isSafeInteger(i)))) fail(400, "ids must be a list of notification ids");
    const t = clock();
    if (!ids) return Number(db.prepare("UPDATE notifications SET read_at = ? WHERE account = ? AND read_at IS NULL").run(t, account).changes);
    let n = 0;
    for (const id of ids) n += Number(db.prepare("UPDATE notifications SET read_at = ? WHERE account = ? AND id = ? AND read_at IS NULL").run(t, account, id).changes);
    return n;
  }
  function clear(account, id) {
    if (id === undefined) return Number(db.prepare("DELETE FROM notifications WHERE account = ?").run(account).changes);
    return Number(db.prepare("DELETE FROM notifications WHERE account = ? AND id = ?").run(account, Number(id)).changes);
  }
  /** Clears the row a source rang (a party invite that's over: game/meta/invites.mjs). */
  const clearSrc = (account, src) => Number(db.prepare("DELETE FROM notifications WHERE account = ? AND src = ?").run(Number(account), String(src)).changes);

  // --- mutes (G3: sign-in only, 60 per 10 min, not yourself) ------------------------------
  function mutes(account) {
    return db.prepare("SELECT muted FROM mutes WHERE account = ? ORDER BY at DESC").all(account).map((r) => r.muted);
  }
  function mute(account, target, on = true) {
    target = Number(target);
    if (!Number.isSafeInteger(target) || target <= 0) fail(400, "account must be a Send ID");
    if (target === account) fail(400, "you cannot mute yourself");
    if (!limit(`mute:${account}`, 60, 10 * MIN)) fail(429, "slow down");
    if (!on) return { ok: true, changed: Number(db.prepare("DELETE FROM mutes WHERE account = ? AND muted = ?").run(account, target).changes) };
    if (db.prepare("SELECT COUNT(*) AS n FROM mutes WHERE account = ?").get(account).n >= MUTES_MAX) fail(400, `at most ${MUTES_MAX} mutes`);
    const r = db.prepare("INSERT OR IGNORE INTO mutes (account, muted, at) VALUES (?,?,?)").run(account, target, clock());
    // their rows leave your bell with them
    db.prepare("DELETE FROM notifications WHERE account = ? AND actor = ?").run(account, target);
    return { ok: true, changed: Number(r.changes) };
  }

  return { notify, notifyOnce, onLog, list, markRead, clear, clearSrc, mutes, mute, muted, passed, pass, handledUpTo };
}

/** A log's last index for a mark at the end of a block. */
export const END_OF_BLOCK = 1_000_000_000;
/** Raises the "block:logIndex" mark at `key` to the end of `block` when it is below; a missing mark is set. */
export function raiseMark(db, key, block) {
  if (block === null || block === undefined || !Number.isFinite(Number(block))) return;
  const [b] = String(db.meta?.get?.(key) ?? "").split(":").map(Number);
  if (Number.isFinite(b) && b >= Number(block)) return;
  db.meta?.set?.(key, `${Number(block)}:${END_OF_BLOCK}`);
}
