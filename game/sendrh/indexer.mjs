/**
 * SendRH server: one log walker per chain. It reads the diamond's SendRH events
 * (topic0 in the merged ABI) in ranges from a saved cursor and hands each log,
 * decoded, to the content store, the bell and the Rocket Run keeper in block
 * order. The cursor moves only after every handler took the range, so a restart
 * or a failed read resumes where it stopped.
 *
 * Ranges adapt: a refusal for size ("more than 10000 results", a timeout) halves
 * the span, a clean read doubles it again, up to the adapter's cap (the testnet
 * RPC's 10M-block limit). The practice chain's journal replays the same blocks,
 * so its cursor stays valid across restarts.
 *
 * Fresh topics (abi.mjs: a module that came with the release that taught the server its events) carry a mark of their
 * own, `walked:<net>` (topic → the block a walk that read that topic reached). A build whose walk lacks a topic (an
 * older server started again by a rollback, after the new one had learnt it) moves the cursor past that topic's events
 * without its mark: the next build that knows it reads that topic alone from its mark up to the cursor first, its
 * logs handed on with `ctx.late` (the bell keeps a mark of its own for them: they were never rung), so its events are
 * not lost behind the cursor (U18). The older server ignores the key. `track` adds topics that carry the same mark
 * though they aren't fresh: an old topic a new handler must see every log of (round 6, C3: the handle recorder's
 * RhHandleSet, sendrh/handles.mjs). Its mark starts at the saved cursor (nothing behind it is read again), so only a
 * walk without it from then on (a rollback's older server) is read again, for that topic alone, once.
 */
import { now } from "./util.mjs";

const TOO_BIG = /more than|too many|limit|exceed|range|timeout|timed out|response size|10000/i;

/**
 * @param o.handledUpTo  (block) => void: told that every log up to `block` was handled already, once with the saved
 *                       cursor at the first pass and again with the old cursor before a reset reads blocks again (the
 *                       bell and post alerts raise their high-water marks to it: a replay never rings again; #22/#54)
 */
export function createIndexer({ db, chain, handlers, intervalMs = 2000, log = () => {}, clock = now, handledUpTo = () => {}, track = [] }) {
  let timer = null;
  let running = null;
  let stopped = false;
  let span = Math.min(chain.adapter.logSpan ?? 100_000, 200_000);
  let lastError = null;
  let marked = false; // the saved cursor was handed to handledUpTo
  const times = new Map(); // block -> timestamp (bounded)

  const cursor = () => {
    const v = db.meta.get(`cursor:${chain.net}`);
    return v === null || v === "" ? null : Number(v);
  };
  const setCursor = (n) => db.meta.set(`cursor:${chain.net}`, n);
  // the fresh topics' own marks (topic -> block walked to with that topic read: U18)
  const walkedKey = `walked:${chain.net}`;
  const readWalked = () => {
    try {
      const w = JSON.parse(db.meta.get(walkedKey) ?? "{}");
      return w && typeof w === "object" && !Array.isArray(w) ? w : {};
    } catch {
      return {};
    }
  };
  /** Raises the marks of `ts` to `to` (never lowers one), and saves them when one moved. */
  function raiseWalked(walked, ts, to) {
    let moved = false;
    for (const t of ts) {
      if (!(walked[t] >= to)) {
        walked[t] = to;
        moved = true;
      }
    }
    if (moved) db.meta.set(walkedKey, JSON.stringify(walked));
  }
  /** Reads [from, to] for `filter` range by range (the span adapts), handing each log on; `fn(to)` after each range. */
  async function walkRange(from, to, filter, ctxMore, skip, after) {
    let handled = 0;
    while (from <= to && !stopped) {
      const end = Math.min(to, from + span - 1);
      let logs;
      try {
        logs = await chain.logs(from, end, [filter]);
      } catch (e) {
        if (TOO_BIG.test(String(e?.message)) && span > 1) {
          span = Math.max(1, Math.floor(span / 2));
          continue;
        }
        throw e;
      }
      logs.sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)));
      for (const l of logs) {
        if (l.removed || skip(l)) continue;
        const ev = chain.parseLog(l);
        const ctx = { time: await blockTime(Number(BigInt(l.blockNumber))), block: Number(BigInt(l.blockNumber)), logIndex: Number(BigInt(l.logIndex)), net: chain.net, ...ctxMore };
        for (const h of handlers) await h(l, ev, ctx);
        handled++;
      }
      after(end);
      from = end + 1;
      if (span < (chain.adapter.logSpan ?? span)) span = Math.min(chain.adapter.logSpan ?? span, span * 2);
    }
    return handled;
  }

  async function blockTime(n) {
    if (times.has(n)) return times.get(n);
    const t = await chain.blockTime(n).catch(() => null);
    if (times.size > 500) times.clear();
    times.set(n, t);
    return t;
  }

  /** One pass: up to the head, range by range. Answers the number of logs handled. */
  async function tick() {
    const world = await chain.ready();
    if (!world?.diamond) return 0;
    const topics = chain.topics();
    if (!topics.length) return 0; // no SendRH module in this build yet
    // events the walker did not know when it passed those blocks (a module that landed since): read again from
    // the start (every handler is replay-safe: the bell by src and its high-water mark, the store by hash, the keeper
    // by flight, a post alert's unfollow only after the switch). A fresh module's events (chain.freshTopics: the
    // worlds get the module with the release that taught the server its events) can't lie behind the cursor, so
    // their topics are learnt without a replay (S12 of the 78d93b3 audit).
    // the marks of the handlers that must never act twice (the bell, post alerts): at least the saved cursor, from the
    // first pass of this build on (a store from before the marks existed has a cursor and no marks: #54)
    if (!marked) {
      marked = true;
      const c = cursor();
      if (c !== null) handledUpTo(c);
    }
    // U18: the topics this build reads that carry a mark (its fresh ones, and any an earlier build marked) and whose
    // mark is behind the cursor: a walk without them passed those blocks. Each is read alone from its mark to the
    // cursor before anything else (a log at or before its own topic's mark was read already, and is skipped)
    const fresh = new Set([...(chain.freshTopics?.() ?? []), ...track]);
    const walked = readWalked();
    const tracked = topics.filter((t) => fresh.has(t) || t in walked);
    let handled = 0;
    const at = cursor();
    if (at !== null) {
      const late = tracked.filter((t) => Number.isFinite(walked[t]) && walked[t] < at);
      if (late.length) {
        const from = Math.min(...late.map((t) => walked[t])) + 1;
        log(`indexer (${chain.net}): ${late.length} topic${late.length === 1 ? "" : "s"} a walk without ${late.length === 1 ? "it" : "them"} passed (an older server ran): reading ${late.length === 1 ? "it" : "them"} alone from block ${from} to ${at}`);
        handled += await walkRange(from, at, late, { late: true }, (l) => !(walked[l.topics?.[0]] < Number(BigInt(l.blockNumber))), (to) => raiseWalked(walked, late, to));
      }
    }
    const known = new Set(JSON.parse(db.meta.get(`topics:${chain.net}`) ?? "[]"));
    const unknown = topics.filter((t) => !known.has(t));
    if (unknown.length) {
      const fresh = new Set(chain.freshTopics?.() ?? []);
      const stale = unknown.filter((t) => !fresh.has(t));
      if (known.size && stale.length) {
        const old = cursor();
        const from = Number(world.startBlock ?? 0);
        if (old !== null) handledUpTo(old); // before a single old log is read again
        db.meta.set(`cursor:${chain.net}`, "");
        // one line, so a rehearsal (game/ops/update-live.sh) can see that this build reads every block again
        log(`indexer (${chain.net}): index cursor reset: ${stale.length} new topic${stale.length === 1 ? "" : "s"} of a module already in this world (not fresh); reading again from block ${from} to ${old ?? "the head"} (the bell and post alerts stay quiet up to block ${old ?? "-"})`);
      }
      db.meta.set(`topics:${chain.net}`, JSON.stringify([...new Set([...known, ...topics])]));
    }
    // a tracked topic with no mark yet (learnt just now, or a store from before the marks): nothing of it is known to
    // lie behind the cursor, so its mark starts there
    const now = cursor();
    const start = now === null ? Number(world.startBlock ?? 0) - 1 : now;
    const unmarkedTopics = tracked.filter((t) => !Number.isFinite(walked[t]));
    if (unmarkedTopics.length) raiseWalked(walked, unmarkedTopics, start);
    const head = await chain.blockNumber();
    const from = now === null ? Number(world.startBlock ?? 0) : now + 1;
    handled += await walkRange(
      from,
      head,
      topics,
      {},
      () => false,
      (to) => {
        setCursor(to);
        raiseWalked(walked, tracked, to);
      },
    );
    return handled;
  }

  /** Runs a pass now (or joins the one running). */
  function poke() {
    running ??= tick()
      .then((n) => ((lastError = null), n))
      .catch((e) => {
        if (String(e?.message) !== String(lastError?.message)) log(`indexer: ${e.message}`);
        lastError = e;
        return 0;
      })
      .finally(() => (running = null));
    return running;
  }

  function start() {
    stopped = false;
    const loop = async () => {
      await poke();
      if (!stopped) timer = setTimeout(loop, intervalMs);
    };
    timer = setTimeout(loop, 50);
  }
  async function stop() {
    stopped = true;
    clearTimeout(timer);
    await running?.catch(() => {});
  }

  /**
   * Gives tracked `topic` a mark at the saved cursor now, if it has none yet (round 7, H7: the upgrade step calls it
   * before it sends anything, so a rollback to an older build before this build's walker ever ran still leaves the
   * window behind the mark, and the next build reads it for that topic). True when it set one.
   */
  function markTracked(topic) {
    const at = cursor();
    const walked = readWalked();
    if (at === null || Number.isFinite(walked[topic])) return false;
    raiseWalked(walked, [topic], at);
    return true;
  }

  return { tick, poke, start, stop, cursor, markTracked, status: () => ({ cursor: cursor(), span, error: lastError?.message ?? null, at: clock() }) };
}
