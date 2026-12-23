/**
 * SendRH server: the @handles the practice world's Send IDs take, as the log walker reads them (round 5, G2 redesigned;
 * game/PUBLIC.md "Handles a Send ID took"). One indexer handler that only records: every `RhHandleSet` the diamond
 * emits, from any transaction (a visitor's own move, a contract of theirs, the cast's, a relay, the server's own doors;
 * so also a door into visitor code a check before the move would miss, round 4's H1 being closed at the cast guard now),
 * becomes a row "Send ID n set handle key k", pending until the public game's
 * reconciler (game/gate/handle-watch.mjs) has judged it. Nothing here touches the network: the walker's cursor never
 * waits on sendrh.com.
 *
 *   - One row per Send ID: a later name replaces an earlier one (the reconciler judges the name the Send ID holds when
 *     it looks, read from the chain, never the event's).
 *   - `RhHandleSet` with key 0 (a name taken away: RhAccountsAdminFacet.rhAdminClearHandles) records nothing.
 *   - A high-water mark ("block:logIndex", like the bell's): a log at or before it is never recorded again, so a walk of
 *     old blocks (the indexer's reset for a new module's events) doesn't reopen names judged long ago. The indexer
 *     raises it to its saved cursor at its first pass (`handledUpTo`).
 *   - Its own walked-to mark (round 6, C3): `RhHandleSet` is one of the walker's tracked topics (HANDLE_SET_TOPIC,
 *     sendrh/indexer.mjs `track`), so a walk by a server without this recorder (an older build started again by a
 *     rollback) leaves that topic's mark behind, and the next build reads that gap for it alone, once; those logs come
 *     with `ctx.late` and are recorded although they lie behind the high-water mark. A store that never had the mark
 *     starts it at the saved cursor: on a world that already had a cursor when the recorder first arrived, handles set
 *     before it are not back-checked (game/PUBLIC.md says why).
 *   - Notes of the game's own moves (round 6, V1, V5): for a transaction the gate, the relay or "Sign in with SendRH.com"
 *     sent, which visitor it was for and, when a handle was checked before the move, that handle and its verdict. The
 *     name check after the fact keeps a name the game checked before the move without asking again, and charges a
 *     clear to the visitor whose move set the name. And the clears themselves, a UTC day each: the per-visitor
 *     allowance and the global budget's reserve read them.
 *   - A row keeps its place while it stays pending (round 7, H1): `pending_since` is set when it becomes pending and
 *     kept through any re-set until it is judged, and due() reads rows by it, so a Send ID that re-sets its own name on
 *     every move can't keep its row behind a flood of others. A re-set with the same key keeps its retry state too.
 *   - Rows read again for a window an older build walked (`ctx.late`: C3) are marked `late`: the name check keeps those
 *     set by a top-level rhJoin/rhSetHandle to the diamond (or the operator's relay or vouch of one) as checked before the
 *     move, the way the older build's own name rule read them (round 7, H3).
 *   - Who founded each Send ID (round 7, H6): the transaction of its RhAccountCreated, and the visitor whose move that was
 *     (from the game's note of it). A clear is charged to the mover only when the mover founded the Send ID.
 *   - The rows are on disk (the chain's own store, rh.db), so pending work survives a restart; notes and clears older
 *     than a few days are pruned, at most once a minute (round 7, H8: both tables are indexed by time).
 */
import { id } from "ethers";
import { arg } from "./glue.mjs";
import { raiseMark } from "./notifications.mjs";
import { addColumn, utcDay } from "./util.mjs";

/** RhHandleSet's topic: the log walker carries a walked-to mark for it (C3). */
export const HANDLE_SET_TOPIC = id("RhHandleSet(uint256,bytes32,bytes32)");
/** A handle's on-chain key: its lower-case name, left-aligned in 32 bytes (RhAccountsRules.parseHandle). */
export const keyOf = (h) => "0x" + Buffer.from(String(h).toLowerCase(), "utf8").toString("hex").padEnd(64, "0");
const NOTES_KEPT_MS = 3 * 86_400_000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS handle_watch (
  account   INTEGER PRIMARY KEY,         -- a Send ID whose @handle a RhHandleSet named
  key       TEXT NOT NULL,               -- that handle's on-chain key (bytes32 hex: the lower-case name)
  block     INTEGER NOT NULL,
  log_index INTEGER NOT NULL,
  tx        TEXT,                        -- the transaction that set it
  state     TEXT NOT NULL DEFAULT 'pending', -- pending | done
  outcome   TEXT,                        -- what the reconciler decided (kept, own, cleared, house, ...)
  tries     INTEGER NOT NULL DEFAULT 0,  -- asks that sendrh.com couldn't answer, in a row
  next_at   INTEGER NOT NULL DEFAULT 0,  -- not before this (ms): the retry after an outage
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS handle_watch_due ON handle_watch(state, next_at);
CREATE TABLE IF NOT EXISTS handle_moves (
  tx       TEXT PRIMARY KEY,            -- a transaction the game itself sent
  visitor  INTEGER,                     -- the practice visitor it was for (the mover, or who drove the cast or relay)
  account  INTEGER,                     -- the Send ID it was for, when known
  key      TEXT,                        -- the handle checked before the move (bytes32 hex), if one was
  verdict  TEXT,                        -- that check's answer: allowed (free) | own (the member's own name)
  at       INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS handle_clears (
  tx       TEXT NOT NULL,               -- the operator's rhAdminClearHandles
  account  INTEGER NOT NULL,            -- a Send ID whose handle it took away
  visitor  INTEGER,                     -- the visitor whose move set the name, when known
  day      TEXT NOT NULL,               -- UTC day
  at       INTEGER NOT NULL,
  PRIMARY KEY (tx, account)
);
CREATE INDEX IF NOT EXISTS handle_clears_day ON handle_clears(day, visitor);
CREATE INDEX IF NOT EXISTS handle_moves_at ON handle_moves(at);
CREATE INDEX IF NOT EXISTS handle_clears_at ON handle_clears(at);
CREATE TABLE IF NOT EXISTS handle_founders (
  account  INTEGER PRIMARY KEY,         -- a Send ID
  tx       TEXT,                        -- the transaction of its RhAccountCreated
  visitor  INTEGER                      -- the practice visitor whose move that was, once known (kept: one row per Send ID)
);`;
const PRUNE_EVERY_MS = 60_000;

const ZERO = /^0x0*$/;

/** @param o.db the chain's store (db.mjs); @param o.net "local" | "testnet" (the mark's key) */
export function createHandleLog({ db, net = "local", clock = Date.now }) {
  db.exec(SCHEMA);
  addColumn(db, "handle_watch", "waiting_since", "INTEGER"); // when sendrh.com first failed to answer for the row (V2 (e))
  addColumn(db, "handle_watch", "pending_since", "INTEGER"); // when the row last became pending: its place in line (H1)
  addColumn(db, "handle_watch", "late", "INTEGER NOT NULL DEFAULT 0"); // read again for a window an older build walked (H3)
  db.exec("CREATE INDEX IF NOT EXISTS handle_watch_line ON handle_watch(state, pending_since)");
  // rows an earlier build left: their place in line is the time they were last written
  db.prepare("UPDATE handle_watch SET pending_since = updated_at WHERE pending_since IS NULL").run();
  let pruned = 0;
  /** Notes and clears older than NOTES_KEPT_MS go, at most once a minute (H8). */
  function prune() {
    if (clock() - pruned < PRUNE_EVERY_MS) return;
    pruned = clock();
    db.prepare("DELETE FROM handle_moves WHERE at < ?").run(clock() - NOTES_KEPT_MS);
    db.prepare("DELETE FROM handle_clears WHERE at < ?").run(clock() - NOTES_KEPT_MS);
  }
  const hwKey = `handles:hw:${net}`;
  const passed = (ctx) => {
    const [b, i] = String(db.meta?.get?.(hwKey) ?? "").split(":").map(Number);
    if (!Number.isFinite(b) || !Number.isFinite(i) || ctx?.block === undefined) return false;
    return ctx.block < b || (ctx.block === b && ctx.logIndex <= i);
  };
  // never lowered: a late log (behind the mark) leaves it where it is
  const pass = (ctx) => ctx?.block !== undefined && !passed(ctx) && db.meta?.set?.(hwKey, `${ctx.block}:${ctx.logIndex ?? 0}`);
  // a pending row keeps its place (pending_since) and, for the same key, its retry state; a judged one starts afresh
  const upsert = db.prepare(`INSERT INTO handle_watch (account, key, block, log_index, tx, state, outcome, tries, next_at, updated_at, pending_since, late)
    VALUES (?, ?, ?, ?, ?, 'pending', NULL, 0, 0, ?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET
      pending_since = CASE WHEN handle_watch.state = 'pending' THEN COALESCE(handle_watch.pending_since, excluded.pending_since) ELSE excluded.pending_since END,
      tries = CASE WHEN handle_watch.state = 'pending' AND handle_watch.key = excluded.key THEN handle_watch.tries ELSE 0 END,
      next_at = CASE WHEN handle_watch.state = 'pending' AND handle_watch.key = excluded.key THEN handle_watch.next_at ELSE 0 END,
      waiting_since = CASE WHEN handle_watch.state = 'pending' THEN handle_watch.waiting_since ELSE NULL END,
      key = excluded.key, block = excluded.block, log_index = excluded.log_index, tx = excluded.tx, late = excluded.late,
      state = 'pending', outcome = NULL, updated_at = excluded.updated_at
    WHERE excluded.block > handle_watch.block OR (excluded.block = handle_watch.block AND excluded.log_index > handle_watch.log_index)`);
  const founder = db.prepare(`INSERT OR IGNORE INTO handle_founders (account, tx, visitor) VALUES (?, ?, (SELECT visitor FROM handle_moves WHERE tx = ?))`);

  const txOf = (l) => (l?.transactionHash ? String(l.transactionHash).toLowerCase() : null);
  const founded = (l, ev) => {
    const account = Number(arg(ev, "account") ?? 0);
    if (account && txOf(l)) founder.run(account, txOf(l), txOf(l));
  };
  const put = (l, ev, ctx, late) => {
    const key = String(arg(ev, "key") ?? "0x0");
    const account = Number(arg(ev, "account") ?? 0);
    if (account && !ZERO.test(key)) upsert.run(account, key.toLowerCase(), ctx.block, ctx.logIndex, txOf(l), clock(), clock(), late ? 1 : 0);
  };

  /** The indexer's handler: records, never asks anyone. A late log (C3) was never read with this topic: recorded. */
  function onLog(l, ev, ctx) {
    if (ev?.name === "RhAccountCreated") return founded(l, ev);
    if (ev?.name !== "RhHandleSet") return;
    if (!ctx?.late && passed(ctx)) return;
    put(l, ev, ctx, ctx?.late);
    pass(ctx);
  }

  return {
    onLog,
    /**
     * A move's own diamond logs, recorded as the game sends it (round 7, H4: its names count against the visitor's
     * allowance before their next move's turn). The walker's mark is left where it is: when it reads the same logs, the
     * rows are there already (same block and log index: nothing changes), and no earlier log is skipped.
     */
    recordNow(l, ev, ctx) {
      if (ev?.name === "RhAccountCreated") return founded(l, ev);
      if (ev?.name === "RhHandleSet" && ctx?.block !== undefined) put(l, ev, ctx, false);
    },
    /** Every log up to the end of `block` was handled already (the walker's saved cursor): never recorded again. */
    handledUpTo: (block) => raiseMark(db, hwKey, block),
    /** Rows waiting for a judgement whose retry time has come, in their place in line (pending_since: H1). */
    due: (now = clock(), limit = 64) => db.prepare("SELECT * FROM handle_watch WHERE state = 'pending' AND next_at <= ? ORDER BY pending_since, block, log_index LIMIT ?").all(now, limit),
    /** Judged: done with `outcome`, unless a newer name replaced the row meanwhile (then it stays pending for that one). */
    settle: (row, outcome) => Number(db.prepare("UPDATE handle_watch SET state = 'done', outcome = ?, waiting_since = NULL, updated_at = ? WHERE account = ? AND block = ? AND log_index = ?").run(String(outcome), clock(), row.account, row.block, row.log_index).changes),
    /** Not judged now: again at `at`. `since`: sendrh.com gave no answer for it (the first such wait's time is kept). */
    retry: (row, at, why, { since = null } = {}) =>
      Number(
        db
          .prepare(`UPDATE handle_watch SET tries = tries + 1, next_at = ?, outcome = ?, updated_at = ?${since !== null ? ", waiting_since = COALESCE(waiting_since, ?)" : ""} WHERE account = ? AND block = ? AND log_index = ? AND state = 'pending'`)
          .run(...[at, `waiting: ${String(why).slice(0, 200)}`, clock(), ...(since !== null ? [since] : []), row.account, row.block, row.log_index]).changes,
      ),
    /** The oldest time a pending row has been waiting for an answer from sendrh.com (ms), or null. */
    oldestUnanswered: () => db.prepare("SELECT MIN(waiting_since) AS t FROM handle_watch WHERE state = 'pending' AND waiting_since IS NOT NULL").get()?.t ?? null,
    /**
     * A transaction the game sent: who it was for, and the handle checked before it (`handle`, `verdict`): merged with
     * what was noted for it already. Old notes are pruned.
     */
    noteMove(tx, { visitor = null, account = null, handle = null, verdict = null } = {}) {
      if (!tx) return;
      db.prepare(
        `INSERT INTO handle_moves (tx, visitor, account, key, verdict, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tx) DO UPDATE SET visitor = COALESCE(excluded.visitor, visitor), account = COALESCE(excluded.account, account),
           key = COALESCE(excluded.key, key), verdict = COALESCE(excluded.verdict, verdict)`,
      ).run(String(tx).toLowerCase(), visitor === null ? null : Number(visitor), account === null ? null : Number(account), handle ? keyOf(handle) : null, verdict, clock());
      if (visitor !== null) db.prepare("UPDATE handle_founders SET visitor = ? WHERE tx = ? AND visitor IS NULL").run(Number(visitor), String(tx).toLowerCase());
      prune();
    },
    /** What was noted for `tx`, or null. */
    moveOf: (tx) => (tx ? (db.prepare("SELECT * FROM handle_moves WHERE tx = ?").get(String(tx).toLowerCase()) ?? null) : null),
    /** A clear that happened: Send ID `account`'s handle taken away in `tx`, charged to `visitor`. */
    noteClear({ tx, account, visitor = null }) {
      const day = utcDay(clock());
      db.prepare("INSERT OR IGNORE INTO handle_clears (tx, account, visitor, day, at) VALUES (?, ?, ?, ?, ?)").run(String(tx).toLowerCase(), Number(account), visitor === null ? null : Number(visitor), day, clock());
      prune();
    },
    /** Who founded Send ID `account`: { tx, visitor } (visitor null when no note says), or null when unknown. */
    founderOf: (account) => {
      const f = db.prepare("SELECT tx, visitor FROM handle_founders WHERE account = ?").get(Number(account));
      return f ? { tx: f.tx, visitor: f.visitor } : null;
    },
    /** Send ID `account` was founded in `tx` (its RhAccountCreated, read from the chain when no row had it). */
    addFounder: (account, tx) => founder.run(Number(account), String(tx).toLowerCase(), String(tx).toLowerCase()),
    /** The visitor whose move founded `account`, found some other way (the founding transaction's sender): kept. */
    setFounder: (account, visitor) => db.prepare("UPDATE handle_founders SET visitor = ? WHERE account = ? AND visitor IS NULL").run(Number(visitor), Number(account)),
    /** Rows still waiting for a judgement that `visitor`'s moves set (H1: past about 200, their moves wait). */
    unjudgedOf: (visitor) => (visitor ? db.prepare("SELECT COUNT(*) AS n FROM handle_watch w JOIN handle_moves m ON m.tx = w.tx WHERE w.state = 'pending' AND m.visitor = ?").get(Number(visitor)).n : 0),
    /**
     * Pending rows that may each cost `visitor` a clear (H4): names their moves set, unchecked before the move, on Send IDs
     * their moves founded. With `txs`, the transactions of every such row (anyone's), for the networks' counts.
     */
    candidatesOf: (visitor) =>
      visitor
        ? db.prepare("SELECT COUNT(*) AS n FROM handle_watch w JOIN handle_moves m ON m.tx = w.tx JOIN handle_founders f ON f.account = w.account WHERE w.state = 'pending' AND m.verdict IS NULL AND m.visitor = ? AND f.visitor = ?").get(Number(visitor), Number(visitor)).n
        : 0,
    candidateTxs: () => db.prepare("SELECT w.tx FROM handle_watch w JOIN handle_moves m ON m.tx = w.tx JOIN handle_founders f ON f.account = w.account WHERE w.state = 'pending' AND m.verdict IS NULL AND f.visitor = m.visitor LIMIT 20000").all().map((r) => r.tx),
    /** Clears charged to `visitor` today (UTC). */
    clearsOf: (visitor) => (visitor ? db.prepare("SELECT COUNT(*) AS n FROM handle_clears WHERE day = ? AND visitor = ?").get(utcDay(clock()), Number(visitor)).n : 0),
    /** Was Send ID `account`'s handle taken away earlier today (UTC)? */
    clearedToday: (account) => Boolean(db.prepare("SELECT 1 FROM handle_clears WHERE day = ? AND account = ?").get(utcDay(clock()), Number(account))),
    /** One Send ID's row (tests, /api/rh/status). */
    row: (account) => db.prepare("SELECT * FROM handle_watch WHERE account = ?").get(Number(account)) ?? null,
    counts: () => Object.fromEntries(db.prepare("SELECT state, COUNT(*) AS n FROM handle_watch GROUP BY state").all().map((r) => [r.state, r.n])),
    mark: () => db.meta?.get?.(hwKey) ?? null,
  };
}
