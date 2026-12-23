/**
 * Chat reports: a signed-in player reports another, and the owner and moderators read it on their review list.
 *
 *   on the world socket   { t: "report", id: <the reported player's socket id>, why: "abuse" | "spam" | "cheat" | "other" }
 *                         → { t: "reported", id, merged } or { t: "err", code: "report" | "guest", msg }     (world.mjs)
 *   on the realm socket   { e: "report", p: { id: <their id in the room>, why } }
 *                         → { e: "reported", id, merged } or { e: "err", code: "report", msg }                (realm.mjs)
 *   in chat               /report #<Send ID> [abuse | spam | cheat | other]      (beside /ignore)
 *   the review            GET  /api/rh/meta/reports            { allowed: true, reports: [...] } for the owner or a
 *                                                              moderator, { allowed: false } for anyone else
 *                         POST /api/rh/meta/reports/<id>       { op: "done" } closes one (the same people)
 *
 * What is kept, and for how long (game/PRIVACY.md):
 *   - every player's last REPORTS.lines chat lines for REPORTS.linesMs, in this process's memory only (never on disk
 *     unless someone reports them): `heard`
 *   - a report: who reported, who was reported, why, when, and those lines (sealed with the save's keyring), for
 *     REPORTS.keepDays days, then deleted (`prune`, once an hour)
 *
 * Limits: REPORTS.perHour reports an hour per Send ID; the same reporter and reported player inside REPORTS.mergeMs
 * are one report (its count goes up and its lines are brought up to date), which costs nothing of the hour's five.
 * Nothing is done to anyone automatically: a moderator reads the lines and uses the existing /mute, or closes it.
 */
import { memKeyring } from "../sendrh/keyring.mjs";
import { DAY, HOUR, HttpError, MIN, fail, rateLimiter, sendJson } from "../sendrh/util.mjs";

export const REPORTS = { perHour: 5, triesPerHour: 30, mergeMs: HOUR, lines: 10, linesMs: 10 * MIN, keepDays: 30, listMax: 200 };
export const REPORT_WHYS = ["abuse", "spam", "cheat", "other"];
export const REPORTS_SCHEMA = `
-- a player's report of another (reports.mjs): lines is the reported player's last chat lines, sealed; kept 30 days
CREATE TABLE IF NOT EXISTS chat_reports (id INTEGER PRIMARY KEY, reporter INTEGER NOT NULL, reported INTEGER NOT NULL, why TEXT NOT NULL, lines TEXT NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 1, done_at INTEGER, done_by INTEGER);
CREATE INDEX IF NOT EXISTS chat_reports_pair ON chat_reports(reporter, reported, at);
`;

export function createReports({ db, clock = Date.now, keys = memKeyring(db.file), limit = rateLimiter(clock), log = () => {} }) {
  db.exec(REPORTS_SCHEMA);
  const q = {
    recent: db.prepare("SELECT id, n FROM chat_reports WHERE reporter = ? AND reported = ? AND at > ? AND done_at IS NULL ORDER BY id DESC LIMIT 1"),
    add: db.prepare("INSERT INTO chat_reports (reporter, reported, why, lines, at) VALUES (?,?,?,?,?)"),
    again: db.prepare("UPDATE chat_reports SET n = n + 1, why = ?, lines = ? WHERE id = ?"),
    open: db.prepare("SELECT * FROM chat_reports WHERE done_at IS NULL ORDER BY id DESC LIMIT ?"),
    all: db.prepare("SELECT * FROM chat_reports ORDER BY id DESC LIMIT ?"),
    done: db.prepare("UPDATE chat_reports SET done_at = ?, done_by = ? WHERE id = ? AND done_at IS NULL"),
    old: db.prepare("DELETE FROM chat_reports WHERE at < ?"),
    count: db.prepare("SELECT COUNT(*) AS n FROM chat_reports WHERE done_at IS NULL"),
  };
  const said = new Map(); // account -> [{ at, text }] (this run's memory only)
  let timer = null;
  const prune = () => Number(q.old.run(clock() - REPORTS.keepDays * DAY).changes);
  const fresh = (account, t) => (said.get(account) ?? []).filter((l) => t - l.at <= REPORTS.linesMs);

  return {
    limits: REPORTS,
    /** A chat line `account` just sent (as it was shown), remembered a little while in case it is reported. */
    heard(account, text) {
      if (!account || !text) return;
      const t = clock();
      const lines = fresh(account, t);
      lines.push({ at: t, text: String(text).slice(0, 300) });
      said.set(account, lines.slice(-REPORTS.lines));
      if (said.size > 20_000) for (const [a, l] of said) if (!l.length || t - l.at(-1).at > REPORTS.linesMs) said.delete(a);
    },
    /** What a report of `account` would carry now. */
    linesOf: (account) => fresh(account, clock()).map((l) => ({ at: l.at, text: l.text })),
    /**
     * `reporter` reports `reported` (Send IDs) for `why`: { ok: true, merged } or an HttpError whose message is for
     * the reporter (401 no Send ID, 400 a bad target or reason, 429 the hour's reports are used).
     */
    report({ reporter, reported, why }) {
      if (!reporter) fail(401, "Sign in with SendRH.com to report a player.", { needAccount: true });
      reported = Number(reported) | 0;
      if (!reported || reported < 0) fail(400, "Only a signed-in player can be reported: they've left, or they are a guest.");
      if (reported === reporter) fail(400, "You can't report yourself.");
      if (!REPORT_WHYS.includes(why)) fail(400, `Say why: ${REPORT_WHYS.join(", ")}.`);
      // (every try is counted too, the ones that merge as well: each one is a write)
      if (!limit(`reporttry:a${reporter}`, REPORTS.triesPerHour, HOUR)) fail(429, "That's enough reports for now: try again in an hour. The moderators have the ones you sent.");
      const t = clock();
      const lines = keys.seal(JSON.stringify(fresh(reported, t)));
      return db.tx(() => {
        const had = q.recent.get(reporter, reported, t - REPORTS.mergeMs);
        if (had) {
          q.again.run(why, lines, had.id);
          return { ok: true, merged: true, id: had.id };
        }
        if (!limit(`report:a${reporter}`, REPORTS.perHour, HOUR)) fail(429, "That's enough reports for now: try again in an hour. The moderators have the ones you sent.");
        const id = Number(q.add.run(reporter, reported, why, lines, t).lastInsertRowid);
        log(`chat: Send ID #${reporter} reported Send ID #${reported} (${why})`); // (never the lines)
        return { ok: true, merged: false, id };
      });
    },
    /** The review's list, newest first: open ones, or with `all` the closed too. Lines opened; one that can't be is []. */
    list({ all = false } = {}) {
      return (all ? q.all : q.open).all(REPORTS.listMax).map((r) => {
        let lines = [];
        try {
          const v = JSON.parse(keys.open(r.lines) ?? "[]");
          if (Array.isArray(v)) lines = v.map((l) => ({ at: Number(l.at) || 0, text: String(l.text ?? "") }));
        } catch {}
        return { id: r.id, reporter: r.reporter, reported: r.reported, why: r.why, lines, at: r.at, n: r.n, doneAt: r.done_at ?? null, doneBy: r.done_by ?? null };
      });
    },
    openCount: () => q.count.get().n,
    /** A moderator read it and it needs nothing more: true, or false when there is no open report `id`. */
    done: (id, by) => q.done.run(clock(), by, Number(id) | 0).changes === 1,
    /** Deletes reports older than REPORTS.keepDays: how many. start() does it now and every hour. */
    prune,
    start() {
      if (timer) return;
      prune();
      timer = setInterval(() => {
        try {
          prune();
        } catch (e) {
          log(`chat: reports: ${e.message}`);
        }
      }, HOUR);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}

/** /api/rh/meta/reports: the owner's and moderators' list, and closing one. False for any other path. */
export async function reportsRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/reports" && !p.startsWith("/api/rh/meta/reports/")) return false;
  if (!m.reports) fail(503, "reports aren't open on this chain yet");
  const staff = Boolean(who.account) && ((await m.facts.isOwnerSession(who.s, who.account)) || (await m.facts.isModerator(who.s, who.account)));
  if (p === "/api/rh/meta/reports") {
    if (req.method !== "GET") throw new HttpError(405, "method not allowed");
    if (!staff) return sendJson(res, 200, { allowed: false }), true; // (a 200: the page hides the screen without a refusal in the console)
    if (!m.limit(`reports:a${who.account}`, 60, MIN)) fail(429, "slow down");
    const reports = m.reports.list({ all: url.searchParams.get("all") === "1" });
    const names = new Map();
    for (const a of new Set(reports.flatMap((r) => [r.reporter, r.reported]))) names.set(a, await m.facts.name(a).catch(() => `Send ID #${a}`));
    return sendJson(res, 200, { allowed: true, keepDays: REPORTS.keepDays, reports: reports.map((r) => ({ ...r, reporterName: names.get(r.reporter), reportedName: names.get(r.reported), mutedUntil: m.progress?.mutedUntil(r.reported) ?? 0 })) }), true;
  }
  const id = /^\/api\/rh\/meta\/reports\/(\d{1,12})$/.exec(p)?.[1];
  if (!id) fail(404, "no such report");
  if (req.method !== "POST") throw new HttpError(405, "method not allowed");
  if (!staff) fail(403, "reports are for the diamond's owner and moderators");
  if (!m.limit(`reports:a${who.account}`, 60, MIN)) fail(429, "slow down");
  if (!m.reports.done(id, who.account)) fail(404, "no open report has that number");
  m.log?.(`chat: report ${id} closed by Send ID #${who.account}`);
  return sendJson(res, 200, { ok: true }), true;
}
