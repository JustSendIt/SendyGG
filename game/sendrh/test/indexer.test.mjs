/**
 * The log walker's topics (S12 of the 78d93b3 audit): a build that teaches it a fresh module's events (abi.mjs
 * ABI_SOURCES: the module comes with the same release, so none of its events lie behind the cursor) learns them
 * without reading every block again; any other new topic still reads again from the start.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createIndexer } from "../indexer.mjs";

function fake({ topics, fresh, head = 200, cursor = 100, known, marks = [], logs = [] }) {
  const meta = new Map([["cursor:local", String(cursor)], ["topics:local", JSON.stringify(known)]]);
  const asked = [];
  const chain = {
    net: "local",
    adapter: { logSpan: 1_000_000 },
    ready: async () => ({ diamond: "0x00000000000000000000000000000000000d1a30", startBlock: 0 }),
    topics: () => topics,
    freshTopics: () => fresh,
    blockNumber: async () => head,
    blockTime: async () => 0,
    logs: async (from, to) => (asked.push([from, to]), []),
    parseLog: (l) => l,
  };
  const db = { meta: { get: (k) => meta.get(k) ?? null, set: (k, v) => meta.set(k, String(v)) } };
  return { indexer: createIndexer({ db, chain, handlers: [], handledUpTo: (b) => marks.push(b), log: (m) => logs.push(m) }), meta, asked, marks, logs };
}

test("indexer (S12): a fresh module's new topics are learnt without a replay; the walk goes on from its cursor", async () => {
  const f = fake({ known: ["0xa"], topics: ["0xa", "0xb", "0xc"], fresh: ["0xb", "0xc"] });
  await f.indexer.tick();
  assert.deepEqual(f.asked[0], [101, 200], "from the cursor, not from the world's start");
  assert.deepEqual(JSON.parse(f.meta.get("topics:local")).sort(), ["0xa", "0xb", "0xc"]);
  assert.equal(f.meta.get("cursor:local"), "200");
});

test("indexer: a new topic of an older module still reads every block again (its events may lie behind the cursor)", async () => {
  const f = fake({ known: ["0xa"], topics: ["0xa", "0xb", "0xd"], fresh: ["0xb"] });
  await f.indexer.tick();
  assert.deepEqual(f.asked[0], [0, 200], "from the world's start");
  // a walker that never ran knows no topics: it starts at the start anyway, with no reset to make
  const g = fake({ known: [], topics: ["0xa"], fresh: [], cursor: "" });
  await g.indexer.tick();
  assert.deepEqual(g.asked[0], [0, 200]);
});

test("indexer (#54): the handlers' marks are raised to the saved cursor at its first pass and before any reset, and a reset is one log line", async () => {
  const f = fake({ known: ["0xa"], topics: ["0xa", "0xd"], fresh: [] });
  await f.indexer.tick();
  assert.deepEqual(f.marks, [100, 100], "at the first pass, and again before the replay");
  assert.deepEqual(f.asked[0], [0, 200]);
  assert.equal(f.logs.filter((l) => /index cursor reset/.test(l)).length, 1);
  assert.match(f.logs[0], /indexer \(local\): index cursor reset: 1 new topic of a module already in this world \(not fresh\); reading again from block 0 to 100/);
  await f.indexer.tick();
  assert.deepEqual(f.marks, [100, 100], "once a start: no more");
  // a fresh module's topics: no reset, no line
  const g = fake({ known: ["0xa"], topics: ["0xa", "0xb"], fresh: ["0xb"] });
  await g.indexer.tick();
  assert.deepEqual(g.marks, [100]);
  assert.deepEqual(g.logs, []);
  // a walker that never ran: nothing handled, nothing to raise
  const n = fake({ known: [], topics: ["0xa"], fresh: [], cursor: "" });
  await n.indexer.tick();
  assert.deepEqual(n.marks, []);
});

// ---------------------------------------------------------------------------------------------------------------
// U18: a rollback to a server that doesn't read a fresh module's events (the module already cut in) must not hide
// those events behind the cursor: each fresh topic carries its own walked-to mark, and the next build that reads it
// reads the gap for it alone, its logs marked late
// ---------------------------------------------------------------------------------------------------------------

/** One store's meta shared by several builds' walkers over one chain of `logs` ({ blockNumber, logIndex, topics }). */
function shared({ cursor = 100, known = ["0xa"], logs = [] } = {}) {
  const meta = new Map([["cursor:local", String(cursor)], ["topics:local", JSON.stringify(known)]]);
  const db = { meta: { get: (k) => meta.get(k) ?? null, set: (k, v) => meta.set(k, String(v)) } };
  const build = ({ topics, fresh, head }) => {
    const asked = [];
    const seen = [];
    const chain = {
      net: "local",
      adapter: { logSpan: 1_000_000 },
      ready: async () => ({ diamond: "0x00000000000000000000000000000000000d1a30", startBlock: 0 }),
      topics: () => topics,
      freshTopics: () => fresh,
      blockNumber: async () => head,
      blockTime: async () => 0,
      logs: async (from, to, [filter]) => (asked.push([from, to, filter]), logs.filter((l) => l.blockNumber >= from && l.blockNumber <= to && filter.includes(l.topics[0]))),
      parseLog: (l) => ({ name: l.topics[0] }),
    };
    const indexer = createIndexer({ db, chain, handlers: [async (l, ev, ctx) => seen.push(`${ev.name}@${ctx.block}${ctx.late ? " late" : ""}`)] });
    return { indexer, asked, seen };
  };
  return { meta, build };
}

test("U18: a fresh topic's events emitted while an older server ran (a rollback) are read on the next start of a build that knows it, once, marked late", async () => {
  const logs = [
    { blockNumber: 150, logIndex: 0, topics: ["0xb"] }, // under the new build: read as ever
    { blockNumber: 250, logIndex: 0, topics: ["0xb"] }, // under the old server after a rollback: its walk lacks 0xb
    { blockNumber: 260, logIndex: 0, topics: ["0xa"] }, // the old server reads this one itself
    { blockNumber: 350, logIndex: 0, topics: ["0xb"] },
  ];
  const s = shared({ logs });
  const neu = (head) => s.build({ topics: ["0xa", "0xb"], fresh: ["0xb"], head });
  // 1. the new build's first start (the upgrade run): 0xb is learnt without a replay, and its mark set
  const first = neu(200);
  await first.indexer.tick();
  assert.deepEqual(first.seen, ["0xb@150"]);
  assert.deepEqual(JSON.parse(s.meta.get("walked:local")), { "0xb": 200 });
  // 2. a rollback: the old server walks on with its own topics only (and never touches the mark)
  const old = s.build({ topics: ["0xa"], fresh: [], head: 300 });
  await old.indexer.tick();
  assert.deepEqual(old.seen, ["0xa@260"]);
  assert.equal(s.meta.get("cursor:local"), "300");
  assert.deepEqual(JSON.parse(s.meta.get("walked:local")), { "0xb": 200 }, "the old server knows nothing of the mark");
  // 3. the new build again: 0xb alone, from its mark to the cursor, late; then on from the cursor as ever
  const again = neu(400);
  await again.indexer.tick();
  assert.deepEqual(again.asked, [
    [201, 300, ["0xb"]],
    [301, 400, ["0xa", "0xb"]],
  ]);
  assert.deepEqual(again.seen, ["0xb@250 late", "0xb@350"]);
  assert.deepEqual(JSON.parse(s.meta.get("walked:local")), { "0xb": 400 });
  // 4. and never again
  const later = neu(400);
  await later.indexer.tick();
  assert.deepEqual(later.seen, []);
  assert.deepEqual(later.asked, []);
});

test("U18: a store from before the marks (the fresh topics known, no mark) starts each mark at the cursor; a topic marked by a newer build is left to it", async () => {
  const s = shared({ known: ["0xa", "0xb"], logs: [{ blockNumber: 50, logIndex: 0, topics: ["0xb"] }] });
  const b = s.build({ topics: ["0xa", "0xb"], fresh: ["0xb"], head: 120 });
  await b.indexer.tick();
  assert.deepEqual(b.asked, [[101, 120, ["0xa", "0xb"]]], "nothing read again");
  assert.deepEqual(JSON.parse(s.meta.get("walked:local")), { "0xb": 120 });
  // a newer build's fresh topic 0xc (marked by it), then this older build runs: it doesn't read 0xc, so its mark stays
  s.meta.set("walked:local", JSON.stringify({ "0xb": 120, "0xc": 120 }));
  const older = s.build({ topics: ["0xa", "0xb"], fresh: ["0xb"], head: 140 });
  await older.indexer.tick();
  assert.deepEqual(JSON.parse(s.meta.get("walked:local")), { "0xb": 140, "0xc": 120 });
});
