/**
 * The name check's pass (gate/handle-watch.mjs), on stubs of its store and chain: a pass asked for while one is in
 * flight is the next pass, never the one in flight (which may have read the due rows before the caller's newest were
 * recorded). The real wiring: test/practice-server.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandleWatch } from "../handle-watch.mjs";

/** A store of rows (sendrh/handles.mjs's shape) and a chain where Send ID n holds `free<n>`, a name nobody has. */
function stubs() {
  const rows = new Map(); // account -> row
  let at = 0;
  const W = {
    add: (account) => rows.set(account, { account, key: "0x", block: ++at, log_index: 0, tx: null, state: "pending", tries: 0, next_at: 0 }),
    due: () => [...rows.values()].filter((r) => r.state === "pending"),
    settle: (r, outcome) => ((rows.get(r.account).state = "done"), (rows.get(r.account).outcome = outcome), 1),
    retry: () => 1,
    moveOf: () => null,
    oldestUnanswered: () => null,
    clearedToday: () => false,
  };
  let hold = null; // the first world read waits for this (a pass held mid-way)
  const P = {
    accounts: () => [],
    world: () => (hold ? hold.then(() => null) : null),
  };
  const chain = {
    diamond: async () => "0x" + "d1".padStart(40, "0"),
    adapter: { rpc: async () => "0x" + "0".repeat(64) },
    view: async (fn, [id]) => ({ handle: `free${id}`, wallets: [] }),
  };
  const connect = {
    enabled: () => true,
    ownNames: async () => new Set(),
    checkNames: async (names) => ({ answers: new Map(names.map((h) => [h.toLowerCase(), false])), missing: [], error: null }),
  };
  const net = { handles: W, chain, bell: null, purse: null };
  return { W, rows, P, connect, net: () => net, holdWith: (p) => (hold = p) };
}

test("handle watch: a pass asked for while one is in flight is the next pass, which judges the rows recorded meanwhile", async () => {
  const s = stubs();
  const H = createHandleWatch({ net: s.net, connect: s.connect, practice: s.P });
  s.W.add(1);
  let release;
  s.holdWith(new Promise((ok) => (release = ok)));
  const first = H.pass(); // reads Send ID 1's row, then waits
  await new Promise((ok) => setImmediate(ok));
  s.W.add(2); // recorded while the first pass is in flight
  const a = H.pass();
  const b = H.pass();
  assert.notEqual(a, first, "not the pass in flight");
  assert.equal(a, b, "every caller meanwhile shares the one pass that follows");
  s.holdWith(null);
  release();
  assert.deepEqual(await first, { seen: 1, kept: 1 }, "the first pass judged only what it read");
  assert.equal(s.rows.get(2).state, "pending", "and left the newer row pending");
  assert.deepEqual(await a, { seen: 1, kept: 1 }, "the next pass judged the newer row");
  assert.equal(s.rows.get(2).outcome, "kept: not a member's");
  // with nothing in flight, a pass is a new one, and a pass with nothing due says so
  assert.deepEqual(await H.pass(), { seen: 0 });
});

// --- round 7 -----------------------------------------------------------------------------------------------------------
import { Interface, encodeBytes32String } from "ethers";
import * as HW from "../handle-watch.mjs";

const { handleKey } = HW;
const UNJUDGED_MAX = HW.UNJUDGED_MAX ?? 200; // read through the module, so an older build's file still runs these tests

const RH = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite)",
  "function rhSetHandle(string handle)",
  "function rhRelay(uint256 account, bytes call)",
  "function rhVouch(string handle, uint32 flags, bytes invite, (address wallet, uint256 deadline, bytes signature) consent)",
  "function owner() view returns (address)",
]);
const DIAMOND = "0x" + "d1".padStart(40, "0");
const OPERATOR = "0x" + "0e".padStart(40, "0");
const OWNER = "0x" + "a1".padStart(40, "0");
const MOD = "0x" + "a2".padStart(40, "0");

/**
 * A fuller stub: rows with keys and transactions, the store's round-7 reads, a chain whose names, transactions and
 * moderators a test sets, sendrh.com's answers (`members`), and the operator's clear (every entry cleared).
 */
function world7({ members = new Set() } = {}) {
  const rows = new Map();
  const notes = new Map(); // tx -> note
  const founders = new Map(); // account -> { tx, visitor }
  const clears = []; // { tx, account, visitor }
  const names = new Map(); // account -> handle
  const txs = new Map(); // hash -> { from, to, input }
  const W = {
    put: (account, handle, { tx = null, late = 0 } = {}) => {
      names.set(account, handle);
      rows.set(account, { account, key: handleKey(handle), block: rows.size + 1, log_index: 0, tx, late, state: "pending", tries: 0, next_at: 0 });
    },
    due: (_now, limit) => [...rows.values()].filter((r) => r.state === "pending").slice(0, limit),
    settle: (r, outcome) => ((rows.get(r.account).state = "done"), (rows.get(r.account).outcome = outcome), 1),
    retry: (r, _at, why) => ((rows.get(r.account).outcome = `waiting: ${why}`), 1),
    moveOf: (tx) => notes.get(tx) ?? null,
    oldestUnanswered: () => null,
    clearedToday: () => false,
    founderOf: (a) => founders.get(a) ?? null,
    setFounder: (a, v) => (founders.get(a).visitor = v),
    addFounder: (a, tx) => founders.set(a, { tx, visitor: null }),
    noteMove: (tx, n) => notes.set(tx, n),
    noteClear: (c) => clears.push(c),
    clearsOf: (v) => clears.filter((c) => c.visitor === v).length,
    candidatesOf: () => 0,
    unjudgedOf: () => 0,
    candidateTxs: () => [],
  };
  const asks = [];
  const moderators = new Set();
  const chain = {
    diamond: async () => DIAMOND,
    operator: () => OPERATOR,
    adapter: {
      rpc: async (method, params) => {
        if (method === "eth_getTransactionByHash") return txs.get(params[0]) ?? null;
        if (method === "eth_call") return RH.encodeFunctionResult("owner", [OWNER]);
        throw new Error(`no ${method}`);
      },
    },
    view: async (fn, [a]) => (fn === "rhIsModerator" ? moderators.has(String(a).toLowerCase()) : { handle: names.get(Number(a)) ?? "", wallets: [] }),
    blockNumber: async () => 100,
    logs: async () => [],
    send: async () => "0xc1ea",
    receipt: async () => ({ logs: [] }),
    eventsOf: () => [...rows.values()].filter((r) => r.state === "pending" && members.has(names.get(r.account))).map((r) => ({ ev: { name: "RhHandleSet", args: { account: BigInt(r.account), key: "0x" + "0".repeat(64) } } })),
  };
  const connect = {
    enabled: () => true,
    ownNames: async () => new Set(),
    checkNames: async (hs) => (asks.push(hs.length), { answers: new Map(hs.map((h) => [h.toLowerCase(), members.has(h)])), missing: [], error: null }),
  };
  const net = { handles: W, chain, bell: null, purse: null };
  return { W, rows, notes, founders, clears, names, txs, asks, moderators, connect, net: () => net, P: { accounts: () => [], world: () => null } };
}

test("handle watch (round 7, H4): a pass reads rows ROWS_PER_PASS at a time, one ask each, until it has names to take back or ROWS_PER_PASS_MAX rows", async () => {
  const w = world7({ members: new Set(["member1"]) });
  for (let i = 0; i < 120; i++) w.W.put(i + 1, i === 100 ? "member1" : `free${i}`);
  const logs = [];
  const H = createHandleWatch({ net: w.net, connect: w.connect, practice: w.P, log: (l) => logs.push(l) });
  const p = await H.pass();
  assert.deepEqual(w.asks, [50, 50, 20], "three asks of one pass");
  assert.deepEqual([p.seen, p.kept, p.cleared], [120, 119, 1], "the member's name 101st in line is taken back in the first pass");
  assert.deepEqual([HW.ROWS_PER_PASS, HW.ROWS_PER_PASS_MAX], [50, 500]);
  // past ROWS_PER_PASS_MAX rows the rest wait for the next pass (soon: behind)
  const v = world7();
  for (let i = 0; i < 620; i++) v.W.put(i + 1, `free${i}`);
  const q = await createHandleWatch({ net: v.net, connect: v.connect, practice: v.P }).pass();
  assert.deepEqual([q.seen, q.behind, v.asks.length], [500, true, 10]);
  // sixteen names to take back in the first chunk: no second ask
  const u = world7({ members: new Set(Array.from({ length: 20 }, (_, i) => `m${i}`)) });
  for (let i = 0; i < 120; i++) u.W.put(i + 1, i < 20 ? `m${i}` : `free${i}`);
  await createHandleWatch({ net: u.net, connect: u.connect, practice: u.P }).pass();
  assert.deepEqual(u.asks, [50]);
});

test("handle watch (round 7, H3/H7): a late row with no note set by a top-level rhJoin or rhSetHandle to the diamond, or the operator's relay or vouch of one, is kept as checked before the move; contract-set names and other rows are judged", async () => {
  const members = new Set(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"]);
  const w = world7({ members });
  const tx = (hash, from, to, input) => (w.txs.set(hash, { from, to, input }), hash);
  const consent = ["0x" + "0".repeat(40), 0, "0x"];
  w.W.put(1, "alpha", { late: 1, tx: tx("0x01", "0xv1", DIAMOND, RH.encodeFunctionData("rhSetHandle", ["Alpha"])) });
  w.W.put(2, "bravo", { late: 1, tx: tx("0x02", "0xv2", DIAMOND, RH.encodeFunctionData("rhJoin", ["bravo", 3, "0x"])) });
  w.W.put(3, "charlie", { late: 1, tx: tx("0x03", OPERATOR, DIAMOND, RH.encodeFunctionData("rhRelay", [3, RH.encodeFunctionData("rhSetHandle", ["charlie"])])) });
  w.W.put(4, "delta", { late: 1, tx: tx("0x04", OPERATOR, DIAMOND, RH.encodeFunctionData("rhVouch", ["delta", 3, "0x", consent])) });
  // judged as usual: a contract's call (the forwarder), a relay for another Send ID, a relay not from the operator,
  // a top-level call naming another name, and a row read on time (not late) with no note
  w.W.put(5, "echo", { late: 1, tx: tx("0x05", "0xv5", "0x" + "f0".padStart(40, "0"), RH.encodeFunctionData("rhSetHandle", ["echo"])) });
  w.W.put(6, "foxtrot", { late: 1, tx: tx("0x06", OPERATOR, DIAMOND, RH.encodeFunctionData("rhRelay", [99, RH.encodeFunctionData("rhSetHandle", ["foxtrot"])])) });
  w.W.put(7, "golf", { late: 1, tx: tx("0x07", "0xv7", DIAMOND, RH.encodeFunctionData("rhRelay", [7, RH.encodeFunctionData("rhSetHandle", ["golf"])])) });
  w.W.put(8, "hotel", { late: 0, tx: tx("0x08", "0xv8", DIAMOND, RH.encodeFunctionData("rhSetHandle", ["hotel"])) });
  const logs = [];
  const p = await createHandleWatch({ net: w.net, connect: w.connect, practice: w.P, log: (l) => logs.push(l) }).pass();
  assert.deepEqual([p.checked, p.cleared], [4, 4], JSON.stringify(p));
  for (const a of [1, 2, 3, 4]) assert.equal(w.rows.get(a).outcome, "kept: checked before the move (an older build's)", `Send ID ${a}`);
  for (const a of [5, 6, 7, 8]) assert.match(w.rows.get(a).outcome, /^cleared in /, `Send ID ${a}`);
  assert.equal(w.asks.reduce((x, y) => x + y, 0), 4, "nothing asked for the kept ones");
});

test("handle watch (round 7, H6): a clear is charged to the mover only when the mover's moves founded the Send ID; otherwise to no one, and the log says so", async () => {
  const w = world7({ members: new Set(["mine1", "theirs1", "unknown1"]) });
  w.notes.set("0xm1", { visitor: 7 });
  w.founders.set(1, { tx: "0xf1", visitor: 7 }); // the mover's own child
  w.founders.set(2, { tx: "0xf2", visitor: 8 }); // another visitor's child, renamed during visitor 7's move
  w.W.put(1, "mine1", { tx: "0xm1" });
  w.W.put(2, "theirs1", { tx: "0xm1" });
  w.W.put(3, "unknown1", { tx: "0xm1" }); // founded who knows how (no record, nothing on the chain): no one
  const logs = [];
  const p = await createHandleWatch({ net: w.net, connect: w.connect, practice: w.P, log: (l) => logs.push(l) }).pass();
  assert.equal(p.cleared, 3);
  assert.deepEqual(w.clears.map((c) => [c.account, c.visitor]), [[1, 7], [2, null], [3, null]]);
  assert.ok(logs.some((l) => l.startsWith("practice: the clear of @theirs1 from Send ID #2 is charged to no visitor (global budget only): visitor #7's move set it, on a Send ID their moves didn't found")), logs.join("\n"));
});

test("handle watch (round 7, H1, H2, H4): who is refused: the visitor's own (cleared, then still waiting), more than UNJUDGED_MAX unjudged, a full network only for its visitors with a name taken back; the owner and moderators never", async () => {
  const w = world7();
  const counts = { cleared: new Map(), waiting: new Map(), unjudged: new Map() };
  w.W.clearsOf = (v) => counts.cleared.get(v) ?? 0;
  w.W.candidatesOf = (v) => counts.waiting.get(v) ?? 0;
  w.W.unjudgedOf = (v) => counts.unjudged.get(v) ?? 0;
  const pendingTxs = [];
  w.W.candidateTxs = () => pendingTxs;
  const H = createHandleWatch({ net: w.net, connect: w.connect, practice: w.P });
  counts.cleared.set(1, 3);
  assert.match(await H.refusal(1, null), /^Your moves on the practice world wait until 00:00 UTC: 3 @handles your moves set were taken back today/);
  counts.cleared.set(2, 1);
  counts.waiting.set(2, 2);
  assert.match(await H.refusal(2, null), /^Your moves on the practice world wait a moment: 2 @handles your moves set are being checked with SendRH.com first \(1 taken back today/);
  counts.unjudged.set(3, UNJUDGED_MAX);
  assert.equal(await H.refusal(3, null), null, `${UNJUDGED_MAX} unjudged: still plays`);
  counts.unjudged.set(3, UNJUDGED_MAX + 1);
  assert.match(await H.refusal(3, null), /wait a moment: 201 @handles your moves set are being checked/);
  // a network with 10 of its visitors' names still waiting (H4 counts them): full
  for (let i = 0; i < 10; i++) H.noteMove(`0xn${i}`, { visitor: 9, ip: "net-a" }), pendingTxs.push(`0xn${i}`);
  assert.equal(H.networkFull("net-a"), true, "no new practice account from it");
  assert.equal(H.networkFull("net-b"), false);
  assert.equal(await H.refusal(4, "net-a"), null, "a visitor of that network with nothing taken back plays on");
  counts.cleared.set(5, 1);
  assert.match(await H.refusal(5, "net-a"), /^Your moves on the practice world wait until 00:00 UTC: 10 @handles set from your network today belong to SendRH.com members/);
  assert.equal(await H.refusal(5, "net-b"), null);
  // the owner and a moderator: never refused, whatever their counts
  counts.cleared.set(6, 9);
  assert.equal(await H.refusal(6, "net-a", { address: OWNER }), null);
  w.moderators.add(MOD);
  assert.equal(await H.refusal(6, "net-a", { address: MOD }), null);
  assert.match(await H.refusal(6, "net-a", { address: "0x" + "a3".padStart(40, "0") }), /until 00:00 UTC: 9 @handles/);
});
