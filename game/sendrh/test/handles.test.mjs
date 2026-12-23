/**
 * The handle log (sendrh/handles.mjs, round 5's G2 redesign): the log walker's handler that records every RhHandleSet
 * for the public game's name check after the fact (gate/handle-watch.mjs). It only writes rows; a walk of old blocks
 * never reopens a name; a world that had a cursor before this build is not back-checked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { encodeBytes32String } from "ethers";
import { openDb } from "../db.mjs";
import { memKeyring } from "../keyring.mjs";
import { createHandleLog } from "../handles.mjs";

const key = (h) => encodeBytes32String(h.toLowerCase());
const set = (account, h) => ({ name: "RhHandleSet", args: { account: BigInt(account), key: h ? key(h) : "0x" + "0".repeat(64), display: h ? encodeBytes32String(h) : "0x" + "0".repeat(64) } });
const at = (block, logIndex = 0) => ({ block, logIndex, net: "local" });
const log = (tx) => ({ transactionHash: tx });

function store() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "handles-"));
  const db = openDb(dir, memKeyring(path.join(dir, "rh.db")));
  let now = 1_000_000;
  const H = createHandleLog({ db, net: "local", clock: () => now });
  return { db, H, tick: (ms) => (now += ms), now: () => now, close: () => (db.close(), rmSync(dir, { recursive: true, force: true })) };
}

test("handles: every RhHandleSet with a name is a pending row (one per Send ID, the latest name); a cleared one (key 0) and other events record nothing", () => {
  const s = store();
  try {
    s.H.onLog(log("0xa1"), set(7, "Bob"), at(10, 2));
    s.H.onLog(log("0xa2"), set(8, ""), at(10, 3)); // a name taken away
    s.H.onLog(log("0xa3"), { name: "RhWalletLinked", args: { account: 9n } }, at(10, 4));
    s.H.onLog(log("0xa4"), null, at(10, 5));
    assert.deepEqual(s.H.counts(), { pending: 1 });
    const r = s.H.row(7);
    assert.deepEqual([r.key, r.block, r.log_index, r.tx, r.state], [key("bob"), 10, 2, "0xa1", "pending"]);
    s.H.onLog(log("0xb1"), set(7, "carol"), at(12, 0));
    assert.equal(s.H.row(7).key, key("carol"), "a later name replaces the row");
    assert.equal(s.H.row(8), null);
    assert.equal(s.H.mark(), "12:0");
  } finally {
    s.close();
  }
});

test("handles: a walk of old blocks (the indexer's reset) never reopens a judged name; the walker's saved cursor at first boot means no back-check of older names", () => {
  const s = store();
  try {
    s.H.onLog(log("0xa1"), set(7, "bob"), at(10, 1));
    const row = s.H.due()[0];
    assert.equal(s.H.settle(row, "kept: not a member's"), 1);
    s.H.handledUpTo(10); // before a reset reads blocks again
    s.H.onLog(log("0xa1"), set(7, "bob"), at(10, 1));
    s.H.onLog(log("0x00"), set(5, "alice"), at(3, 0));
    assert.deepEqual(s.H.counts(), { done: 1 }, "nothing reopened, nothing older recorded");
    // a store whose world already had a cursor when this build came (the live world): the first pass raises the mark
    const t = store();
    try {
      t.H.handledUpTo(2363);
      t.H.onLog(log("0x01"), set(5, "Emilycartoons"), at(725, 0));
      assert.equal(t.H.due().length, 0, "names set before this build are not back-checked");
      t.H.onLog(log("0x02"), set(23, "newname"), at(2364, 0));
      assert.deepEqual(t.H.due().map((r) => r.account), [23], "names set after it are");
    } finally {
      t.close();
    }
  } finally {
    s.close();
  }
});

test("handles: a retry waits until its time; a settle names the row it judged, so a newer name set meanwhile stays pending", () => {
  const s = store();
  try {
    s.H.onLog(log("0xa1"), set(7, "hank"), at(10, 0));
    s.H.onLog(log("0xa2"), set(9, "ivy"), at(10, 1));
    const [r7, r9] = s.H.due();
    assert.equal(s.H.retry(r7, s.now() + 30_000, "sendrh.com didn't answer"), 1);
    assert.deepEqual(s.H.due().map((r) => r.account), [9], "not before its time");
    assert.equal(s.H.row(7).tries, 1);
    assert.match(s.H.row(7).outcome, /^waiting: sendrh.com didn't answer/);
    s.tick(30_000);
    assert.deepEqual(s.H.due().map((r) => r.account), [7, 9]);
    // Send ID 9 renames between the read and the settle: the old judgement doesn't close the new name
    s.H.onLog(log("0xa3"), set(9, "ivy2"), at(11, 0));
    assert.equal(s.H.settle(r9, "kept: not a member's"), 0);
    assert.equal(s.H.row(9).state, "pending");
    assert.equal(s.H.row(9).tries, 0);
    assert.equal(s.H.settle(s.H.due().find((r) => r.account === 7), "cleared in 0xc1"), 1);
    assert.deepEqual(s.H.counts(), { done: 1, pending: 1 });
  } finally {
    s.close();
  }
});

// --- round 6, C3: names set while a rollback's older server walks the chain are still judged -------------------------
import { fixedAbi } from "../abi.mjs";
import { createNet } from "../index.mjs";
import { STUB_ABI, stubChain } from "./stub-chain.mjs";

const EV = ["event RhHandleSet(uint256 indexed account, bytes32 indexed key, bytes32 display)"];
/** One chain's SendRH half over the stub chain, opened (and closed) as a build of the server would. */
function world() {
  const stub = stubChain({ extraAbi: EV });
  const dir = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "handles-gap-"));
  const open = (watchHandles) => createNet({ adapter: stub.adapter, abi: fixedAbi([...STUB_ABI, ...EV]), dir: path.join(dir, "rh"), log: () => {}, watchHandles });
  const name = (account, h) => stub.emitLog("RhHandleSet", [BigInt(account), key(h), encodeBytes32String(h)]);
  const head = async () => Number(BigInt(await stub.adapter.rpc("eth_blockNumber", [])));
  return { stub, open, name, head, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("handles (round 6, C3): a name set while an older server without the recorder walked the chain (a rollback) is recorded once by the next build, and a re-read changes nothing", async () => {
  const w = world();
  try {
    let n = w.open(true);
    w.name(7, "alice");
    await n.indexer.tick();
    assert.deepEqual([n.handles.row(7)?.state, n.handles.row(8)], ["pending", null]);
    // the rollback: 5965e75 runs without the recorder and walks on (its cursor moves; it knows nothing of the marks)
    w.name(8, "bob");
    n.db.meta.set("cursor:local", await w.head());
    await n.stop();
    // this build again: the gap is read for RhHandleSet alone and its name recorded, though it lies behind the cursor
    n = w.open(true);
    await n.indexer.tick();
    const row = n.handles.row(8);
    assert.equal(row?.state, "pending", "the name set during the rollback is recorded");
    assert.equal(row.key, key("bob"));
    // once: judged, then read again (a later pass, a restart) it stays judged
    n.handles.settle(row, "kept: not a member's");
    await n.indexer.tick();
    await n.stop();
    n = w.open(true);
    await n.indexer.tick();
    assert.equal(n.handles.row(8).state, "done", "never reopened");
    await n.stop();
  } finally {
    w.done();
  }
});

test("handles (round 6, C3): a store that never had the recorder is not back-checked when it first comes (its mark starts at the saved cursor)", async () => {
  const w = world();
  try {
    let n = w.open(false); // an older build: no recorder
    w.name(5, "emily");
    await n.indexer.tick();
    await n.stop();
    n = w.open(true);
    await n.indexer.tick();
    assert.equal(n.handles.row(5), null, "names set before the recorder came are not judged");
    w.name(6, "frank");
    await n.indexer.tick();
    assert.equal(n.handles.row(6)?.state, "pending", "names set after it are");
    await n.stop();
  } finally {
    w.done();
  }
});

// --- round 7: a row keeps its place in line (H1), founders (H6), a move's own receipt (H4), pruning (H8), H7's mark ---
const created = (account) => ({ name: "RhAccountCreated", args: { account: BigInt(account), kind: 1, wallet: "0x" + "0".repeat(40), by: "0x" + "0".repeat(40) } });

test("handles (round 7, H1): a pending row keeps its place in line through re-sets; a same-key re-set keeps its retry state; a judged row that is set again goes to the back", () => {
  const s = store();
  try {
    s.H.onLog(log("0xa0"), set(1, "squat"), at(10, 0)); // the squatter, first in line
    s.tick(1000);
    for (let i = 0; i < 60; i++) s.H.onLog(log("0xa1"), set(100 + i, `junk${i}`), at(11, i)); // a flood behind it
    s.tick(1000);
    // the squatter re-sets its own name on every move: its row moves to the newest block, never back in line
    for (let b = 12; b < 20; b++) s.H.onLog(log(`0xb${b}`), set(1, "squat"), at(b, 0));
    assert.equal(s.H.row(1).block, 19, "the row is the newest name");
    assert.deepEqual(s.H.due(s.now(), 5).map((r) => r.account), [1, 100, 101, 102, 103], "and still first in line");
    // waiting for an answer, then re-set with the same name: the wait and the tries stay
    assert.equal(s.H.retry(s.H.row(1), s.now() + 30_000, "no answer"), 1);
    s.H.onLog(log("0xb20"), set(1, "SQUAT"), at(20, 0));
    assert.deepEqual([s.H.row(1).tries, s.H.row(1).state], [1, "pending"]);
    assert.equal(s.H.due(s.now(), 100).some((r) => r.account === 1), false, "a re-set doesn't bring the retry forward");
    // another name: due now, tries afresh, the same place in line
    s.H.onLog(log("0xb21"), set(1, "other"), at(21, 0));
    assert.deepEqual([s.H.row(1).tries, s.H.due(s.now(), 1)[0].account], [0, 1]);
    // judged, then set again: a new place, at the back
    assert.equal(s.H.settle(s.H.row(1), "kept: not a member's"), 1);
    s.tick(1000);
    s.H.onLog(log("0xb22"), set(1, "squat"), at(22, 0));
    assert.equal(s.H.due(s.now(), 100).at(-1).account, 1);
  } finally {
    s.close();
  }
});

test("handles (round 7, H6, H4): who founded a Send ID, from its RhAccountCreated and the game's note of that move in either order; a visitor's unjudged and candidate rows", () => {
  const s = store();
  try {
    s.H.onLog(log("0xf1"), created(5), at(1, 0)); // the walker first, the note after
    assert.deepEqual(s.H.founderOf(5), { tx: "0xf1", visitor: null });
    s.H.noteMove("0xF1", { visitor: 7 });
    assert.deepEqual(s.H.founderOf(5), { tx: "0xf1", visitor: 7 });
    s.H.noteMove("0xf2", { visitor: 8 }); // the note first
    s.H.onLog(log("0xf2"), created(6), at(2, 0));
    s.H.onLog(log("0xf9"), created(6), at(3, 0)); // never replaced
    assert.deepEqual(s.H.founderOf(6), { tx: "0xf2", visitor: 8 });
    assert.equal(s.H.founderOf(9), null);
    s.H.addFounder(9, "0xF3");
    s.H.setFounder(9, 7);
    s.H.setFounder(9, 8); // once known, kept
    assert.deepEqual(s.H.founderOf(9), { tx: "0xf3", visitor: 7 });
    // visitor 7's move names Send IDs 5 (theirs) and 6 (visitor 8's); a checked move of 7's names 9
    s.H.noteMove("0xa5", { visitor: 7 });
    s.H.onLog(log("0xa5"), set(5, "one"), at(4, 0));
    s.H.onLog(log("0xa5"), set(6, "two"), at(4, 1));
    s.H.noteMove("0xa6", { visitor: 7, handle: "three", verdict: "allowed" });
    s.H.onLog(log("0xa6"), set(9, "three"), at(5, 0));
    assert.equal(s.H.unjudgedOf(7), 3, "every row their moves set, still pending");
    assert.equal(s.H.candidatesOf(7), 1, "only the unchecked one on a Send ID their moves founded may cost them a clear");
    assert.equal(s.H.candidatesOf(8), 0, "never the founder's when someone else's move set it");
    assert.deepEqual(s.H.candidateTxs(), ["0xa5"]);
    s.H.settle(s.H.row(5), "kept: not a member's");
    assert.deepEqual([s.H.unjudgedOf(7), s.H.candidatesOf(7)], [2, 0]);
  } finally {
    s.close();
  }
});

test("handles (round 7, H4): a move's own receipt recorded as it is sent leaves the walker's mark alone; the walker's read of the same logs changes nothing, and an earlier log is still recorded", () => {
  const s = store();
  try {
    s.H.handledUpTo(9);
    const mark = s.H.mark();
    s.H.recordNow(log("0xc1"), created(4), at(20, 0));
    s.H.recordNow(log("0xc1"), set(4, "early"), at(20, 1));
    assert.deepEqual([s.H.row(4)?.state, s.H.founderOf(4)?.tx, s.H.mark()], ["pending", "0xc1", mark]);
    const was = s.H.row(4);
    s.tick(5000);
    s.H.onLog(log("0xb1"), set(3, "older"), at(15, 0)); // a log before it, read by the walker afterwards
    s.H.onLog(log("0xc1"), set(4, "early"), at(20, 1));
    assert.equal(s.H.row(3)?.state, "pending", "not skipped behind a mark the receipt raised");
    assert.deepEqual(s.H.row(4), was, "the walker's read of the same log changes nothing");
    assert.equal(s.H.mark(), "20:1");
  } finally {
    s.close();
  }
});

test("handles (round 7, H8): notes and clears older than three days are pruned, at most once a minute, through an index on their time; H3's late rows are marked", () => {
  const s = store();
  try {
    for (const t of ["handle_moves", "handle_clears"]) {
      const plan = s.db.prepare(`EXPLAIN QUERY PLAN DELETE FROM ${t} WHERE at < 5`).all().map((r) => r.detail).join(" ");
      assert.match(plan, new RegExp(`USING (COVERING )?INDEX ${t}_at`), plan);
    }
    s.H.noteMove("0xd1", { visitor: 1 });
    s.H.noteClear({ tx: "0xe1", account: 2, visitor: 1 });
    s.tick(3 * 86_400_000 + 1);
    s.H.noteMove("0xd2", { visitor: 1 }); // prunes: a minute since the last
    assert.equal(s.H.moveOf("0xd1"), null);
    assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM handle_clears").get().n, 0);
    s.H.noteMove("0xd3", { visitor: 1 });
    s.db.prepare("UPDATE handle_moves SET at = 0 WHERE tx = '0xd3'").run(); // old, but within the minute: kept
    s.tick(30_000);
    s.H.noteMove("0xd4", { visitor: 1 });
    assert.notEqual(s.H.moveOf("0xd3"), null, "no prune within the minute");
    s.tick(31_000);
    s.H.noteMove("0xd5", { visitor: 1 });
    assert.equal(s.H.moveOf("0xd3"), null);
    s.H.onLog(log("0xd6"), set(8, "late"), { ...at(3, 0), late: true });
    s.H.onLog(log("0xd7"), set(9, "ontime"), at(30, 0));
    assert.deepEqual([s.H.row(8).late, s.H.row(9).late], [1, 0]);
  } finally {
    s.close();
  }
});

test("handles (round 7, H7): the upgrade's mark, set at the saved cursor before anything is sent, lets the next build read names set during a rollback that came before this build's walker ever ran", async () => {
  const w = world();
  try {
    let n = w.open(false); // the build before the recorder
    w.name(5, "emily");
    await n.indexer.tick();
    await n.stop();
    // this build boots for the upgrade: the hook marks the handle log at the saved cursor, then the upgrade sends
    n = w.open(true);
    assert.equal(n.markHandles?.(), true, "the mark is set");
    assert.equal(n.markHandles(), false, "once");
    w.name(6, "frank"); // a name set by a transaction of the upgrade's, or just after it
    await n.stop();
    // the switch rolls back before this build's walker ran: the older build (no marks at all) walks on
    n = w.open(false);
    w.name(7, "gina");
    n.db.meta.set("cursor:local", await w.head());
    await n.stop();
    n = w.open(true);
    await n.indexer.tick();
    assert.equal(n.handles.row(5), null, "names before the mark are not back-checked");
    assert.deepEqual([n.handles.row(6)?.state, n.handles.row(7)?.state], ["pending", "pending"], "the window the older build walked is read");
    assert.deepEqual([n.handles.row(6).late, n.handles.row(7).late], [1, 1]);
    await n.stop();
  } finally {
    w.done();
  }
});
