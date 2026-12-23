/**
 * Support: everyone's feedback about the game, sent from wherever they are in it and shown to everyone at /support
 * (the owner, 2026-12-10: "a simple user feedback loop so users can give feedback on any feature in the entire
 * application from wherever they are that sends their responses back to a support page that is visible to everyone").
 *
 *   GET  /api/rh/meta/support?sort=new|top&kind=&status=&spot=&mine=1&q=&skip=   the board: { posts, more, counts, spots, you }
 *   POST /api/rh/meta/support {kind, text, spots, device}   a comment; `spots` are the features it's about, the first
 *                                                           one where they were: [{ id | label, note? }, ...]
 *   POST /api/rh/meta/support/<id>/vote {on}                "me too" (a Send ID's, one each)
 *   POST /api/rh/meta/support/<id>/reply {text}             an answer (a Send ID's)
 *   POST /api/rh/meta/support/<id>/status {status}          the team's: open | looking | planned | done
 *   POST /api/rh/meta/support/<id>/delete                   its author's, or the team's
 *   POST /api/rh/meta/support/reply/<id>/delete             the same for an answer
 *
 * The team is the diamond's owner and the moderators. An answer or a new status rings its author's 🔔.
 *
 * Guests may comment too, by SendRH.com's Support board's own rules: one an hour, and the same words again and again
 * makes that visitor read-only for a day. A guest is a day-keyed tag of their address (sendrh/util.mjs ipTag), in this
 * process's memory only: the board keeps "Guest 1234" and nothing that says who.
 *
 * Every word is cleaned as chat is (text.mjs: links, keys, recovery phrases, IP addresses, listed words), and shown as
 * text. One board for the whole site: both chains' players write to one file, <save>/support/support.db.
 */
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DAY, HOUR, MIN, fail, ipTag, privateDir, rateLimiter, readBody, sendJson } from "../sendrh/util.mjs";
import { cleanChat, secretIn } from "./text.mjs";
import { LIMITS, STATUSES, featureOf, kindOf } from "../public/js/support/features.js";

export const SUPPORT = { page: 20, skipMax: 2000, postsPerHour: 12, guestEveryMs: HOUR, repeatsAllowed: 1, readOnlyMs: DAY, repliesPerHour: 40, votesPerMin: 40, readsPerMin: 90, repliesShown: 60, spotsShown: 24 };
export const SUPPORT_SCHEMA = `
CREATE TABLE IF NOT EXISTS support_posts (id INTEGER PRIMARY KEY, net TEXT NOT NULL, account INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, device TEXT, at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', status_at INTEGER, score INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS support_posts_at ON support_posts(hidden, at);
-- the features a comment is about, the first (n 0) where its writer was; key: a feature's id (public/js/support/features.js), else "~" and its own words
CREATE TABLE IF NOT EXISTS support_spots (post INTEGER NOT NULL, n INTEGER NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (post, n));
CREATE INDEX IF NOT EXISTS support_spots_key ON support_spots(key);
CREATE TABLE IF NOT EXISTS support_votes (post INTEGER NOT NULL, net TEXT NOT NULL, account INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (post, net, account));
CREATE TABLE IF NOT EXISTS support_replies (id INTEGER PRIMARY KEY, post INTEGER NOT NULL, net TEXT NOT NULL, account INTEGER NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, staff INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS support_replies_post ON support_replies(post, at);
`;

/** The board's own file in `dir` (0600 in a 0700 folder); without a folder, one in memory (tests). */
export function openSupportDb(dir = null) {
  let db;
  if (dir) {
    privateDir(dir);
    const file = path.join(dir, "support.db");
    if (!existsSync(file)) closeSync(openSync(file, "a", 0o600));
    chmodSync(file, 0o600);
    db = new DatabaseSync(file);
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 2000;");
  } else db = new DatabaseSync(":memory:");
  db.exec(SUPPORT_SCHEMA);
  db.tx = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  return db;
}

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
/** Words as the board may show them, line by line. */
export function cleanWords(text, max) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .slice(0, max * 2)
    .split("\n")
    .map((l) => cleanChat(l.replace(EMAIL, "[hidden]"), max))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}
const oneLine = (text, max) => cleanWords(String(text ?? "").replace(/\s+/g, " "), max);
/** A comment's words as they're compared: the same again, whatever its case, spacing and punctuation. */
const normWords = (t) => String(t ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const DEVICES = ["phone", "tablet", "desktop"];

/** A comment's features as the board keeps them: [{ key, label, note }], each once, the first one where they were. */
export function spotsOf(list) {
  const out = [], seen = new Set();
  for (const s of Array.isArray(list) ? list.slice(0, LIMITS.spots * 2) : []) {
    const f = featureOf(s?.id);
    const label = f ? f.name : oneLine(s?.label, LIMITS.label);
    if (!label) continue;
    const key = f ? f.id : `~${label.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, label, note: cleanWords(s?.note, LIMITS.note) });
    if (out.length >= LIMITS.spots) break;
  }
  return out;
}

/**
 * @param o.db      openSupportDb()
 * @param o.ring    (net, account, { icon, text, href, src, actor }) rings a Send ID's bell; unring(net, account, src) takes it back
 */
export function createSupport({ db, ring = () => {}, unring = () => {}, clock = Date.now, limit = rateLimiter(clock), log = () => {} }) {
  const q = {
    add: db.prepare("INSERT INTO support_posts (net, account, name, kind, text, device, at) VALUES (?,?,?,?,?,?,?)"),
    spot: db.prepare("INSERT INTO support_spots (post, n, key, label, note) VALUES (?,?,?,?,?)"),
    get: db.prepare("SELECT * FROM support_posts WHERE id = ? AND hidden = 0"),
    spots: db.prepare("SELECT * FROM support_spots WHERE post = ? ORDER BY n"),
    replies: db.prepare("SELECT * FROM support_replies WHERE post = ? AND hidden = 0 ORDER BY at, id LIMIT ?"),
    reply: db.prepare("SELECT * FROM support_replies WHERE id = ? AND hidden = 0"),
    addReply: db.prepare("INSERT INTO support_replies (post, net, account, name, text, staff, at) VALUES (?,?,?,?,?,?,?)"),
    hideReply: db.prepare("UPDATE support_replies SET hidden = 1 WHERE id = ?"),
    dropReply: db.prepare("DELETE FROM support_replies WHERE id = ?"),
    voted: db.prepare("SELECT 1 AS y FROM support_votes WHERE post = ? AND net = ? AND account = ?"),
    vote: db.prepare("INSERT OR IGNORE INTO support_votes (post, net, account, at) VALUES (?,?,?,?)"),
    unvote: db.prepare("DELETE FROM support_votes WHERE post = ? AND net = ? AND account = ?"),
    tally: db.prepare("UPDATE support_posts SET score = (SELECT COUNT(*) FROM support_votes v WHERE v.post = support_posts.id) WHERE id = ?"),
    status: db.prepare("UPDATE support_posts SET status = ?, status_at = ? WHERE id = ?"),
    hide: db.prepare("UPDATE support_posts SET hidden = 1 WHERE id = ?"),
    mineRecent: db.prepare("SELECT text FROM support_posts WHERE net = ? AND account = ? AND at > ? AND hidden = 0"),
    counts: db.prepare("SELECT status, COUNT(*) AS n FROM support_posts WHERE hidden = 0 GROUP BY status"),
    top: db.prepare("SELECT s.key, s.label, COUNT(*) AS n FROM support_spots s JOIN support_posts p ON p.id = s.post AND p.hidden = 0 GROUP BY s.key ORDER BY n DESC, s.label LIMIT ?"),
  };
  // guests, in memory only: tag -> { name, last, words: Set, repeats, roUntil }
  const guests = new Map();
  const guestOf = (tag) => {
    const t = clock();
    let g = guests.get(tag);
    if (!g) {
      if (guests.size > 5000) for (const [k, x] of guests) if (t - x.seen > 2 * DAY) guests.delete(k);
      g = { name: `Guest ${1000 + (createHash("sha256").update(`support:${tag}`).digest().readUInt32BE(0) % 9000)}`, last: 0, words: new Set(), repeats: 0, roUntil: 0, seen: t };
      guests.set(tag, g);
    }
    g.seen = t;
    return g;
  };
  const guestView = (tag) => {
    const g = guestOf(tag), t = clock();
    return { name: g.name, nextAt: g.last && g.last + SUPPORT.guestEveryMs > t ? g.last + SUPPORT.guestEveryMs : null, readOnlyUntil: g.roUntil > t ? g.roUntil : null };
  };
  const needsId = (what) => fail(401, `Sign in with SendRH.com to ${what}.`, { needAccount: true });

  return {
    limits: SUPPORT,
    guestView,
    /**
     * A comment: { id }. `who` is { net, account, name } for a Send ID, { net, guest: <tag> } for a guest.
     * Throws an HttpError whose words are for the writer.
     */
    post(who, { kind, text, spots, device } = {}) {
      const t = clock();
      const g = who.account ? null : guestOf(who.guest);
      if (g && g.roUntil > t) fail(403, "You've sent the same thing a few times, so this visit can only read the board for a day. Sign in with SendRH.com to send more.", { readOnlyUntil: g.roUntil });
      const raw = `${text ?? ""}\n${(Array.isArray(spots) ? spots : []).map((s) => s?.note ?? "").join("\n")}`;
      if (secretIn(raw)) fail(400, "That looks like a private key or a recovery phrase, so it wasn't sent. Never share it with anyone. If it's a real one, move what it holds to a fresh wallet.");
      const k = kindOf(kind)?.id ?? "idea";
      const words = cleanWords(text, LIMITS.text);
      const list = spotsOf(spots);
      const body = [words, ...list.map((s) => s.note)].join("\n");
      if (normWords(body.replace(/\[(?:link|hidden)[^\]]*\]/g, "")).length < 3) fail(400, "Write a few words first.");
      const norm = normWords(body);
      if (g) {
        if (g.words.has(norm)) {
          g.repeats++;
          if (g.repeats > SUPPORT.repeatsAllowed) {
            g.roUntil = t + SUPPORT.readOnlyMs;
            fail(403, "You've sent the same thing a few times, so this visit can only read the board for a day. Sign in with SendRH.com to send more.", { readOnlyUntil: g.roUntil });
          }
          fail(409, "You've already sent that one: it's on the board. Sending it again will make this visit read-only.");
        }
        if (g.last && t - g.last < SUPPORT.guestEveryMs) fail(429, "Guests can send one comment an hour. Sign in with SendRH.com to send more now.", { nextAt: g.last + SUPPORT.guestEveryMs, needAccount: true });
      } else {
        if (q.mineRecent.all(who.net, who.account, t - 7 * DAY).some((r) => normWords(r.text) === normWords(words) && normWords(words))) fail(409, "You've already sent that one: it's on the board.");
        if (!limit(`support:${who.net}:a${who.account}`, SUPPORT.postsPerHour, HOUR)) fail(429, "That's a lot of feedback, thank you! Give it an hour before the next one.");
      }
      const id = db.tx(() => {
        const n = Number(q.add.run(who.net, who.account || 0, g ? g.name : who.name, k, words, DEVICES.includes(device) ? device : null, t).lastInsertRowid);
        list.forEach((s, i) => q.spot.run(n, i, s.key, s.label, s.note));
        return n;
      });
      if (g) (g.last = t), g.words.add(norm);
      log(`support: comment ${id} (${k})`); // (never its words)
      return { id };
    },
    vote(who, id, on) {
      if (!who.account) needsId("vote");
      const p = q.get.get(id) ?? fail(404, "That comment has gone.");
      if (p.account === who.account && p.net === who.net) fail(400, "It's your own comment: you're already counted.");
      if (!limit(`supportvote:${who.net}:a${who.account}`, SUPPORT.votesPerMin, MIN)) fail(429, "Slow down a moment.");
      db.tx(() => {
        if (on) q.vote.run(p.id, who.net, who.account, clock());
        else q.unvote.run(p.id, who.net, who.account);
        q.tally.run(p.id);
      });
      return { score: q.get.get(p.id).score, voted: Boolean(on) };
    },
    reply(who, id, text) {
      if (!who.account) needsId("answer");
      const p = q.get.get(id) ?? fail(404, "That comment has gone.");
      if (secretIn(text)) fail(400, "That looks like a private key or a recovery phrase, so it wasn't sent. Never share it with anyone.");
      const words = cleanWords(text, LIMITS.reply);
      if (normWords(words).length < 2) fail(400, "Write a few words first.");
      if (!limit(`supportreply:${who.net}:a${who.account}`, SUPPORT.repliesPerHour, HOUR)) fail(429, "That's a lot of answers, thank you! Give it an hour before the next one.");
      const rid = Number(q.addReply.run(p.id, who.net, who.account, who.name, words, who.staff ? 1 : 0, clock()).lastInsertRowid);
      if (p.account && !(p.account === who.account && p.net === who.net)) ring(p.net, p.account, { icon: "🛟", text: `${who.staff ? "The team" : who.name} answered your feedback: ${words.replace(/\s+/g, " ").slice(0, 120)}`, href: `/support#c${p.id}`, src: `support:r${rid}`, ...(p.net === who.net ? { actor: who.account } : {}) });
      return { id: rid };
    },
    setStatus(who, id, status) {
      if (!who.staff) fail(403, "Only the team can do that.");
      const s = STATUSES.find((x) => x.id === status) ?? fail(400, "no such status");
      const p = q.get.get(id) ?? fail(404, "That comment has gone.");
      q.status.run(s.id, clock(), p.id);
      if (s.id !== p.status && s.id !== "open" && p.account && !(p.account === who.account && p.net === who.net)) ring(p.net, p.account, { icon: s.icon, text: `Your feedback is now "${s.name}": ${(p.text || "your comment").replace(/\s+/g, " ").slice(0, 90)}`, href: `/support#c${p.id}`, src: `support:s${p.id}:${s.id}` });
      return { status: s.id };
    },
    /** Its author takes it away for good; the team hides it. */
    remove(who, id) {
      const p = q.get.get(id) ?? fail(404, "That comment has gone.");
      const mine = Boolean(who.account) && p.account === who.account && p.net === who.net;
      if (!mine && !who.staff) fail(403, "Only its writer or the team can do that.");
      for (const r of q.replies.all(p.id, 10_000)) if (p.account) unring(p.net, p.account, `support:r${r.id}`);
      if (!mine) {
        q.hide.run(p.id);
        log(`support: comment ${p.id} hidden by the team`);
        return { ok: true };
      }
      db.tx(() => {
        for (const tb of ["support_spots", "support_votes", "support_replies"]) db.prepare(`DELETE FROM ${tb} WHERE post = ?`).run(p.id);
        db.prepare("DELETE FROM support_posts WHERE id = ?").run(p.id);
      });
      return { ok: true };
    },
    removeReply(who, id) {
      const r = q.reply.get(id) ?? fail(404, "That answer has gone.");
      const mine = Boolean(who.account) && r.account === who.account && r.net === who.net;
      if (!mine && !who.staff) fail(403, "Only its writer or the team can do that.");
      const p = q.get.get(r.post);
      if (p?.account) unring(p.net, p.account, `support:r${r.id}`);
      (mine ? q.dropReply : q.hideReply).run(r.id);
      return { ok: true };
    },
    /**
     * The board: { posts, more, counts, spots }. `viewer` is { net, account }; `nameOf(account)` the live name of one
     * of this chain's Send IDs (another chain's keeps the name it was written under).
     */
    async list({ sort = "new", kind = "", status = "", spot = "", mine = false, q: find = "", skip = 0, id = 0 } = {}, viewer = { net: "local", account: 0 }, nameOf = null) {
      const where = ["p.hidden = 0"], args = [];
      if (id) where.push("p.id = ?"), args.push(id);
      if (kindOf(kind)) where.push("p.kind = ?"), args.push(kind);
      if (STATUSES.some((s) => s.id === status)) where.push("p.status = ?"), args.push(status);
      if (spot) where.push("EXISTS (SELECT 1 FROM support_spots s WHERE s.post = p.id AND s.key = ?)"), args.push(String(spot).slice(0, 80));
      if (mine) where.push("p.account = ? AND p.account > 0 AND p.net = ?"), args.push(viewer.account, viewer.net);
      const word = String(find ?? "").trim().slice(0, 60).replace(/[\\%_]/g, "\\$&");
      if (word) where.push("(p.text LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM support_spots s WHERE s.post = p.id AND (s.label LIKE ? ESCAPE '\\' OR s.note LIKE ? ESCAPE '\\')))"), args.push(`%${word}%`, `%${word}%`, `%${word}%`);
      const at = Math.min(SUPPORT.skipMax, Math.max(0, Number(skip) | 0));
      const rows = db.prepare(`SELECT p.* FROM support_posts p WHERE ${where.join(" AND ")} ORDER BY ${sort === "top" ? "p.score DESC, p.at DESC" : "p.at DESC"}, p.id DESC LIMIT ? OFFSET ?`).all(...args, SUPPORT.page + 1, at);
      const names = new Map();
      const name = async (r) => {
        if (!r.account || r.net !== viewer.net || !nameOf) return r.name;
        if (!names.has(r.account)) names.set(r.account, await nameOf(r.account).catch(() => r.name));
        return names.get(r.account) || r.name;
      };
      const mineIs = (r) => Boolean(viewer.account) && r.account === viewer.account && r.net === viewer.net;
      const posts = [];
      for (const p of rows.slice(0, SUPPORT.page)) {
        const replies = [];
        for (const r of q.replies.all(p.id, SUPPORT.repliesShown)) replies.push({ id: r.id, at: r.at, text: r.text, name: await name(r), staff: Boolean(r.staff), mine: mineIs(r) });
        posts.push({
          id: p.id,
          at: p.at,
          kind: p.kind,
          text: p.text,
          name: await name(p),
          guest: !p.account,
          device: p.device,
          status: p.status,
          score: p.score,
          voted: Boolean(viewer.account && q.voted.get(p.id, viewer.net, viewer.account)),
          mine: mineIs(p),
          spots: q.spots.all(p.id).map(spotView),
          replies,
        });
      }
      const counts = { all: 0 };
      for (const r of q.counts.all()) (counts[r.status] = r.n), (counts.all += r.n);
      return { posts, more: rows.length > SUPPORT.page && at + SUPPORT.page <= SUPPORT.skipMax, counts, spots: q.top.all(SUPPORT.spotsShown).map((r) => ({ ...spotView(r), n: r.n })) };
    },
    close() {
      try {
        db.close();
      } catch {}
    },
  };
}
/** A feature as the page shows it: its icon, name, and page when it has one. */
const spotView = (s) => {
  const f = featureOf(s.key);
  return { key: s.key, icon: f?.icon ?? "📍", label: f?.name ?? s.label, path: f?.path ?? null, ...(s.note ? { note: s.note } : {}) };
};

/** /api/rh/meta/support...: the board (everyone's) and its comments. False for any other path. */
export async function supportRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/support" && !p.startsWith("/api/rh/meta/support/")) return false;
  const S = m.support?.();
  if (!S) fail(503, "The Support board isn't open right now.");
  const ok = (body) => (sendJson(res, 200, body), true);
  const tag = ipTag(req);
  const staff = async () => Boolean(who.account) && ((await m.facts.isOwnerSession(who.s, who.account)) || (await m.facts.isModerator(who.s, who.account)));
  if (req.method === "GET") {
    if (p !== "/api/rh/meta/support") fail(404, "no such page of the board");
    if (!m.limit(`support:${who.account ? `a${who.account}` : tag}`, SUPPORT.readsPerMin, MIN)) fail(429, "slow down");
    const g = (k) => url.searchParams.get(k) ?? "";
    const board = await S.list({ sort: g("sort"), kind: g("kind"), status: g("status"), spot: g("spot"), mine: g("mine") === "1", q: g("q"), skip: g("skip"), id: Number(g("id")) | 0 }, { net: m.net, account: who.account }, (a) => m.facts.name(a));
    const you = who.account ? { account: who.account, name: await m.facts.name(who.account), staff: await staff() } : { account: 0, ...S.guestView(tag) };
    return ok({ ...board, you, limits: LIMITS });
  }
  if (req.method !== "POST") fail(405, "method not allowed");
  if (who.banned) fail(403, "This Send ID can't post.");
  if (who.readOnly) fail(403, "Your Send ID is read-only right now, so it can read the board but not post.");
  if (!m.limit(`supportpost:${who.account ? `a${who.account}` : tag}`, 60, MIN)) fail(429, "slow down");
  const b = await readBody(req, 64 * 1024);
  const by = who.account ? { net: m.net, account: who.account, name: await m.facts.name(who.account), staff: await staff() } : { net: m.net, account: 0, guest: tag };
  if (p === "/api/rh/meta/support") {
    const { id } = S.post(by, b);
    const { posts } = await S.list({ id }, { net: m.net, account: who.account }, (a) => m.facts.name(a));
    return ok({ ok: true, post: posts[0] ?? null });
  }
  const r = /^\/api\/rh\/meta\/support\/(\d{1,12})\/(vote|reply|status|delete)$/.exec(p);
  if (r) {
    const id = Number(r[1]);
    if (r[2] === "vote") return ok({ ok: true, ...S.vote(by, id, b.on !== false) });
    if (r[2] === "reply") return ok({ ok: true, ...S.reply(by, id, b.text) });
    if (r[2] === "status") return ok({ ok: true, ...S.setStatus(by, id, b.status) });
    return ok(S.remove(by, id));
  }
  const rr = /^\/api\/rh\/meta\/support\/reply\/(\d{1,12})\/delete$/.exec(p);
  if (rr) return ok(S.removeReply(by, Number(rr[1])));
  return fail(404, "no such page of the board");
}
