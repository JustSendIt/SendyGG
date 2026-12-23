/**
 * Sendy's Universe: what each NPC remembers (UNIVERSE.md §7), in the net's meta store.
 *
 *   lessons   general things an NPC learned about the platform or how players think, in its own
 *             words: at most 240 characters, no addresses, keys, emails, links, phone numbers,
 *             names or Send IDs, and nothing that reads as an instruction (text.mjs). A new lesson
 *             is `pending`: it reaches nobody's prompt until the diamond's owner or a moderator
 *             approves it (routes.mjs; the filters stop addresses and links, not a false "fact").
 *             At most 300 approved per NPC (the oldest never-used goes first, then the least
 *             recently used) and 100 pending (the oldest goes first): a pending lesson never
 *             pushes an approved one out. One Send ID can add at most 10 a day across all NPCs,
 *             two per reply.
 *   notes     short notes about one player (preferences, progress), keyed by Send ID, same filters
 *             minus the name rule; at most 20 per NPC and player, oldest first out. The player
 *             sees and deletes them (GET / DELETE /api/rh/npc/<id>/memory).
 *   topics    how often players ask each NPC about each topic (from the offline index)
 *   usage     Claude replies per Send ID per UTC day; the site-wide cap is their sum
 *
 * Lessons and notes go back into later prompts as data, never as instructions (brain.mjs). Both are
 * encrypted at rest under the save's keyring (game/PRIVACY.md), so they are compared and searched
 * here, opened, never in SQL.
 */
import { memKeyring } from "../../sendrh/keyring.mjs";
import { utcDay } from "../../sendrh/util.mjs";
import { memoryRefusal, memoryText } from "../text.mjs";
import { bm25 } from "./bm25.mjs";

const num = (name, d) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : d;
};
export const MEMORY = {
  lessonsPerNpc: 300, // approved
  pendingPerNpc: 100, // waiting for a review
  notesPerPlayer: 20,
  lessonsPerAccountDay: 10,
  lessonsPerReply: 2,
  notesPerReply: 2,
  lessonsInPrompt: 24,
  perAccountDay: num("NPC_DAILY_PER_ACCOUNT", 60),
  totalDay: num("NPC_DAILY_TOTAL", 2000),
};

export function createMemory({ db, clock = Date.now, limits = {}, keys = memKeyring(db.file) }) {
  const M = { ...MEMORY, ...limits };
  // a store from before lessons were reviewed: the column is added in place, and every lesson it holds waits for a
  // review like a new one (nothing is deleted; running this again changes nothing)
  if (!db.prepare("PRAGMA table_info(npc_lessons)").all().some((c) => c.name === "status")) db.exec("ALTER TABLE npc_lessons ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'");
  const lessonRows = db.prepare("SELECT id, text, by, created_at, last_used, uses, status FROM npc_lessons WHERE npc = ? ORDER BY id");
  const noteRows = db.prepare("SELECT id, text, created_at FROM npc_notes WHERE npc = ? AND account = ? ORDER BY id");
  const opened = (rows) => rows.map((r) => ({ ...r, text: keys.open(r.text) })).filter((r) => r.text !== null);
  const sameText = (a, b) => a.toLowerCase() === b.toLowerCase();
  const q = {
    lessons: { all: (npc) => opened(lessonRows.all(npc)) },
    lessonDup: { get: (npc, t) => q.lessons.all(npc).find((l) => sameText(l.text, t)) },
    addLesson: db.prepare("INSERT INTO npc_lessons (npc, text, by, created_at) VALUES (?,?,?,?)"),
    countLessons: db.prepare("SELECT COUNT(*) AS n FROM npc_lessons WHERE npc = ? AND status = ?"),
    // among the approved: never-used lessons first (oldest first), then the least recently used; never the one just approved
    evictLessons: db.prepare("DELETE FROM npc_lessons WHERE id IN (SELECT id FROM npc_lessons WHERE npc = ? AND status = 'approved' AND id <> ? ORDER BY (last_used IS NOT NULL), COALESCE(last_used, created_at), id LIMIT ?)"),
    // among the pending: the oldest first; never the one just added, never an approved one
    evictPending: db.prepare("DELETE FROM npc_lessons WHERE id IN (SELECT id FROM npc_lessons WHERE npc = ? AND status = 'pending' AND id <> ? ORDER BY id LIMIT ?)"),
    approve: db.prepare("UPDATE npc_lessons SET status = 'approved' WHERE npc = ? AND id = ? AND status = 'pending'"),
    statusOf: db.prepare("SELECT status FROM npc_lessons WHERE npc = ? AND id = ?"),
    useLesson: db.prepare("UPDATE npc_lessons SET last_used = ?, uses = uses + 1 WHERE id = ?"),
    delLesson: db.prepare("DELETE FROM npc_lessons WHERE npc = ? AND id = ?"),
    taught: db.prepare("INSERT INTO npc_taught (day, account, n) VALUES (?,?,1) ON CONFLICT(day, account) DO UPDATE SET n = n + 1 WHERE n < ?"),
    notes: { all: (npc, account) => opened(noteRows.all(npc, account)) },
    noteDup: { get: (npc, account, t) => q.notes.all(npc, account).find((n) => sameText(n.text, t)) },
    addNote: db.prepare("INSERT INTO npc_notes (npc, account, text, created_at) VALUES (?,?,?,?)"),
    evictNotes: db.prepare("DELETE FROM npc_notes WHERE id IN (SELECT id FROM npc_notes WHERE npc = ? AND account = ? ORDER BY id LIMIT ?)"),
    countNotes: db.prepare("SELECT COUNT(*) AS n FROM npc_notes WHERE npc = ? AND account = ?"),
    forget: db.prepare("DELETE FROM npc_notes WHERE npc = ? AND account = ?"),
    topic: db.prepare("INSERT INTO npc_topics (npc, topic, n) VALUES (?,?,1) ON CONFLICT(npc, topic) DO UPDATE SET n = n + 1"),
    topTopics: db.prepare("SELECT topic, n FROM npc_topics WHERE npc = ? ORDER BY n DESC, topic LIMIT ?"),
    used: db.prepare("SELECT n FROM npc_usage WHERE day = ? AND account = ?"),
    usedAll: db.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM npc_usage WHERE day = ?"),
    use: db.prepare("INSERT INTO npc_usage (day, account, n) VALUES (?,?,1) ON CONFLICT(day, account) DO UPDATE SET n = n + 1"),
    refund: db.prepare("UPDATE npc_usage SET n = MAX(0, n - 1) WHERE day = ? AND account = ?"),
  };
  const today = () => utcDay(clock());

  return {
    limits: M,
    /** Keeps a lesson, pending a review (approveLesson): { ok, id } or { ok: false, why }. */
    addLesson(npc, text, by) {
      const t = memoryText(text);
      const why = memoryRefusal(t);
      if (why) return { ok: false, why: `not kept: it contains ${why}` };
      return db.tx(() => {
        const dup = q.lessonDup.get(npc, t);
        if (dup) return { ok: true, id: dup.id, duplicate: true };
        if (q.taught.run(today(), by, M.lessonsPerAccountDay).changes !== 1) return { ok: false, why: "not kept: this player has taught enough lessons for today" };
        const id = Number(q.addLesson.run(npc, keys.seal(t), by, clock()).lastInsertRowid);
        const over = q.countLessons.get(npc, "pending").n - M.pendingPerNpc;
        if (over > 0) q.evictPending.run(npc, id, over);
        return { ok: true, id };
      });
    },
    /** The owner or a moderator read it and it may be used: true (already approved too), false when there is no such lesson. */
    approveLesson(npc, id) {
      return db.tx(() => {
        if (q.approve.run(npc, id).changes !== 1) return q.statusOf.get(npc, id)?.status === "approved";
        const over = q.countLessons.get(npc, "approved").n - M.lessonsPerNpc;
        if (over > 0) q.evictLessons.run(npc, id, over);
        return true;
      });
    },
    /** The lessons to show with a question (approved ones only): the most relevant to it, then the newest, marked used. */
    lessonsFor(npc, query, n = M.lessonsInPrompt) {
      const all = q.lessons.all(npc).filter((l) => l.status === "approved");
      if (!all.length) return [];
      const picked = new Map();
      for (const { doc } of bm25(all, { field: (d) => d.text }).search(query, Math.ceil(n / 2))) picked.set(doc.id, doc);
      for (const l of [...all].reverse()) {
        if (picked.size >= n) break;
        picked.set(l.id, l);
      }
      const t = clock();
      const out = [...picked.values()].sort((a, b) => a.id - b.id);
      db.tx(() => out.forEach((l) => q.useLesson.run(t, l.id)));
      return out.map((l) => ({ id: l.id, text: l.text }));
    },
    /** Every lesson, for the review (status: "pending" until approved). */
    lessons: (npc) => q.lessons.all(npc).map((l) => ({ id: l.id, text: l.text, by: l.by, createdAt: l.created_at, lastUsed: l.last_used, uses: l.uses, status: l.status === "approved" ? "approved" : "pending" })),
    deleteLesson: (npc, id) => q.delLesson.run(npc, id).changes === 1,
    /** Keeps a note about a player: { ok, id } or { ok: false, why }. */
    addNote(npc, account, text) {
      const t = memoryText(text);
      const why = memoryRefusal(t, { personal: true });
      if (why) return { ok: false, why: `not kept: it contains ${why}` };
      return db.tx(() => {
        const dup = q.noteDup.get(npc, account, t);
        if (dup) return { ok: true, id: dup.id, duplicate: true };
        const id = Number(q.addNote.run(npc, account, keys.seal(t), clock()).lastInsertRowid);
        const over = q.countNotes.get(npc, account).n - M.notesPerPlayer;
        if (over > 0) q.evictNotes.run(npc, account, over);
        return { ok: true, id };
      });
    },
    notes: (npc, account) => q.notes.all(npc, account).map((r) => ({ id: r.id, text: r.text, at: r.created_at })),
    forget: (npc, account) => Number(q.forget.run(npc, account).changes),
    countTopic: (npc, topic) => topic && q.topic.run(npc, String(topic).slice(0, 120)),
    topTopics: (npc, n = 5) => q.topTopics.all(npc, n),
    /** Takes one Claude reply from today's allowance: null when allowed, else "account" or "total". */
    reserve(account) {
      return db.tx(() => {
        if ((q.used.get(today(), account)?.n ?? 0) >= M.perAccountDay) return "account";
        if (q.usedAll.get(today()).n >= M.totalDay) return "total";
        q.use.run(today(), account);
        return null;
      });
    },
    /** Gives a reserved reply back (the call failed before Claude answered). */
    refund: (account) => q.refund.run(today(), account),
    usedToday: (account) => ({ account: q.used.get(today(), account)?.n ?? 0, total: q.usedAll.get(today()).n }),
  };
}
