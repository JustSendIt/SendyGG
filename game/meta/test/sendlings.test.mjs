// The Sendlings group's server half (game/meta/sendlings.mjs): the keeper settles opened Toy Boxes and cracked Capsule
// Eggs from their commit block + 2 (asking for the one block they wait for on a chain that makes none), settles a
// re-armed one again, commits and settles Prize Draws when their window closes, closes what someone else settled
// without a send, picks its work back up after a restart without sending twice, finds what the logs never brought,
// stays inside its budgets and is quiet with nothing due; and the world's player card carries the active Sendling's
// look, re-sent when its events arrive.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSendlings, isSendlingId, sendlingsRoute, LOOK_TTL, KEEPER_ENV, envMax, keeperLimits } from "../sendlings.mjs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorld } from "../world.mjs";
import { rateLimiter } from "../../sendrh/util.mjs";
import { rhChain } from "../../sendrh/chain.mjs";
import { fixedAbi } from "../../sendrh/abi.mjs";
import { NUDGE_FN } from "../../sendrh/purse.mjs";
import { MODULE_PROBES } from "../sendlings.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";

/** A Sendling's ledger id: makeId(KIND_DROP, 7_777_777 << 64 | serial). */
const sid = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial); // LibLedger.KIND_DROP = 6
const wid = (type) => (4n << 248n) | (1n << 200n) | BigInt(type); // a wardrobe copy
const refusal = (name) => Object.assign(new Error(`refused: ${name}`), { refusal: { name }, status: 422 });

/**
 * A stub of the diamond's Sendlings modules, enough for the server: Toy Boxes, cracks and draws with the contracts'
 * commit-then-settle rules (a send lands in head + 1, settles from commit + 2, re-arms past 256 blocks), a chain that
 * mines only on sends and nudges, logs for the catch-up walk, and the looks' views.
 */
function stubChain(clock, { parent = false } = {}) {
  // parent: a Nitro chain (Robinhood Chain), where block.number is the parent chain's block. The parent moves with time
  // (st.l1, parentTicks), but each L2 block records the l1 it was made at (st.latestL1): the RPC's latest block, and so
  // evmBlock and a settle's preflight, read that one, which nothing renews until some block is made (#36)
  const st = { reads: 0, head: 10, l1: 500, latestL1: 500, latestTs: Math.floor(clock() / 1000), boxes: new Map(), cracks: new Map(), draws: new Map(), stays: new Map(), active: new Map(), info: new Map(), worn: new Map(), sends: [], views: 0, logs: [], receipts: new Map(), deployed: true, refuse: null };
  const evm = () => (parent ? st.l1 : st.head); // the block.number a transaction lands at
  const nowS = () => Math.floor(clock() / 1000);
  /** One L2 block made (a send, a nudge, someone else's transaction): it records the parent block it was made at. */
  const made = (n = 1) => {
    st.head += n;
    st.latestL1 = st.l1;
    st.latestTs = nowS();
  };
  const emit = (ev) => (st.logs.push({ block: st.head, ev }), ev);
  const c = {
    net: "local",
    adapter: { logSpan: 1000 },
    st,
    emit,
    has: () => true,
    deployed: async () => st.deployed,
    // the purse's word on an operator send (rhChain.allows): yes unless a test says otherwise (st.allows)
    allows: async (fn) => (st.allows ? st.allows(fn) : true),
    ready: async () => ({ diamond: "0x00000000000000000000000000000000000d1a30", startBlock: 0 }),
    iface: () => ({ getEvent: (n) => ({ topicHash: `t:${n}` }) }),
    blockNumber: async () => (st.reads++, st.head),
    ...(parent ? { evmBlock: async () => (st.reads++, { n: st.latestL1, parent: true, ts: st.latestTs }) } : {}),
    now: async () => (st.reads++, nowS()),
    nudge: async () => {
      made();
      st.sends.push({ fn: "nudge", block: st.head, l1: st.latestL1 });
      return true;
    },
    logs: async (from, to, [topics]) => st.logs.filter((l) => l.block >= from && l.block <= to && topics.includes(`t:${l.ev.name}`)),
    parseLog: (l) => l.ev,
    async view(fn, args = []) {
      st.views++;
      const k = String(args[0]);
      switch (fn) {
        case "sendlingInfo": {
          const b = st.boxes.get(k);
          if (!b) throw refusal("SendlingNoSuch");
          return { status: b.status, commitBlock: BigInt(b.commit ?? 0), ...(st.info.get(k) ?? {}) };
        }
        case "workshopCrackOf": {
          const x = st.cracks.get(k);
          return x ? { id: BigInt(k), state: x.state, commitBlock: BigInt(x.commit) } : { id: 0n, state: 0, commitBlock: 0n };
        }
        case "prizeDrawGet": {
          const d = st.draws.get(k);
          return d ? { id: BigInt(k), state: d.state, endsAt: BigInt(d.endsAt), totalEntered: BigInt(d.entered), commitBlock: BigInt(d.commit ?? 0) } : { id: 0n, state: 0 };
        }
        case "prizeDrawCount":
          return BigInt(st.draws.size);
        case "workshopTotals":
          return { cracks: BigInt(st.cracks.size) };
        case "sendlingActiveOf":
          return st.active.get(Number(args[0])) ?? 0n;
        case "sendlingPlayDue": {
          // the contract's rule (LibSendlingPlay.refusal): game XP today (st.played: account -> day), once a day
          const acct = [...st.active.entries()].find(([, id]) => String(id) === k)?.[0];
          const day = Math.floor(nowS() / 86400);
          const why = acct === undefined ? 1 : (st.credited ?? new Map()).get(k) === day ? 3 : (st.played ?? new Map()).get(acct) === day ? 0 : 2;
          return Object.assign([why === 0, why], { due: why === 0, why });
        }
        case "wardrobeWornOf":
          return st.worn.get(k) ?? Array(16).fill(0n);
        case "sendlingElementSetOf":
          // its element set: given once its give lands; ready unless the test says its types aren't set
          return { given: (st.setGiven ?? new Set()).has(k), ready: st.setReady ?? true };
        case "sendlingElementOf":
          // its element (Earth unless set) and the skill-tree tiers its holder picked (none unless set)
          return st.elements?.get(k) ?? { element: 2, picked: Array(9).fill(false), branch: Array(9).fill(0) };
        case "dayCareOf": {
          // the contract's lazy pats: a slot every 12 hours from nextPat, inside the paid time
          const x = st.stays.get(k);
          if (!x) return { staying: false, ended: false, until: 0n, nextPat: 0n, owed: 0 };
          const end = Math.min(nowS(), x.until - 1);
          const owed = x.nextPat > end ? 0 : Math.floor((end - x.nextPat) / 43200) + 1;
          return { staying: nowS() < x.until, ended: nowS() >= x.until, until: BigInt(x.until), nextPat: BigInt(x.nextPat), owed };
        }
        case "dayCareGuests": {
          const ids = [...st.stays.keys()].map(BigInt);
          return { ids: ids.slice(Number(args[0]), Number(args[0]) + Number(args[1])), total: BigInt(ids.length) };
        }
      }
      throw new Error(`stub has no view ${fn}`);
    },
    async send(fn, args = []) {
      const k = String(args[0]);
      const block = parent ? st.l1 : st.head + 1; // the block.number this send lands at
      const pre = parent ? st.latestL1 : block; // and what its preflight (eth_estimateGas against latest) reads
      if (st.refuse?.(fn, k)) throw refusal("SomethingElse");
      const logs = [];
      const settleOf = (x, kind) => {
        if (pre <= x.commit + 1 || block <= x.commit + 1) throw refusal(kind === "box" ? "SendlingNotYet" : kind === "egg" ? "WorkshopTooEarly" : "PrizeDrawTooEarly");
        if (block - (x.commit + 1) > 256) {
          x.commit = block;
          x.rearms = (x.rearms ?? 0) + 1;
          return false;
        }
        return true;
      };
      if (fn === "sendlingSettle") {
        const b = st.boxes.get(k);
        if (!b || b.status !== 2) throw refusal("SendlingBadStatus");
        if (settleOf(b, "box")) (b.status = 3), logs.push({ name: "SendlingSettled", args: { id: BigInt(k) } });
        else logs.push({ name: "SendlingRearmed", args: { id: BigInt(k), commitBlock: BigInt(b.commit) } });
      } else if (fn === "workshopCrackSettle") {
        const x = st.cracks.get(k);
        if (!x || x.state !== 1) throw refusal("WorkshopCrackNotPending");
        // a lapsed crack with no stock it can hatch never gives its egg back: it waits (WORKSHOP.md, #12)
        if (st.noStock && block - (x.commit + 1) > 256) throw refusal("WorkshopCrackWaiting");
        if (st.rearmLapsed && block - (x.commit + 1) > 256) {
          // the integrator's change (R17): a lapsed crack that waited is re-armed from a fresh block, not hatched
          x.commit = block;
          x.rearms = (x.rearms ?? 0) + 1;
          logs.push({ name: "WorkshopCrackRearmed", args: { crackId: BigInt(k), commitBlock: BigInt(block), rearms: BigInt(x.rearms) } });
        } else if (st.noStock === false && block - (x.commit + 1) > 256) {
          x.state = 2;
          logs.push({ name: "WorkshopCrackLapsed", args: { crackId: BigInt(k) } }, { name: "WorkshopCrackWon", args: { crackId: BigInt(k) } });
        } else if (settleOf(x, "egg")) (x.state = 2), logs.push({ name: "WorkshopCrackWon", args: { crackId: BigInt(k) } });
        else logs.push({ name: "WorkshopCrackRearmed", args: { crackId: BigInt(k), commitBlock: BigInt(x.commit) } });
      } else if (fn === "prizeDrawCommit") {
        const d = st.draws.get(k);
        if (!d || d.state !== 1) throw refusal("PrizeDrawBadState");
        if (nowS() < d.endsAt) throw refusal("PrizeDrawNotOver");
        if (!d.entered) throw refusal("PrizeDrawNothingEntered");
        d.state = 2;
        d.commit = block;
        logs.push({ name: "PrizeDrawCommitted", args: { drawId: BigInt(k), commitBlock: BigInt(block) } });
      } else if (fn === "prizeDrawSettle") {
        const d = st.draws.get(k);
        if (!d || d.state !== 2) throw refusal("PrizeDrawBadState");
        if (settleOf(d, "draw")) (d.state = 3), logs.push({ name: "PrizeDrawSettled", args: { drawId: BigInt(k) } });
        else logs.push({ name: "PrizeDrawRearmed", args: { drawId: BigInt(k), commitBlock: BigInt(d.commit) } });
      } else if (fn === "sendlingPlayCredit") {
        st.credited ??= new Map();
        const day = Math.floor(nowS() / 86400);
        if (st.credited.get(k) === day) throw refusal("SendlingPlayedToday");
        st.credited.set(k, day);
        logs.push({ name: "SendlingPlayed", args: { id: BigInt(k) } });
      } else if (fn === "sendlingElementSetGive") {
        st.setGiven ??= new Set();
        if (st.setGiven.has(k)) throw refusal("SendlingElementSetGiven");
        st.setGiven.add(k);
        logs.push({ name: "SendlingElementSetGivenTo", args: { id: BigInt(k) } });
      } else if (fn === "dayCareTend") {
        const x = st.stays.get(k);
        if (!x) throw refusal("DayCareNotStaying");
        const end = Math.min(nowS(), x.until - 1);
        const owed = x.nextPat > end ? 0 : Math.floor((end - x.nextPat) / 43200) + 1;
        if (owed) {
          x.pats += owed;
          x.nextPat += owed * 43200;
          logs.push({ name: "DayCarePatted", args: { id: BigInt(k), pats: owed } });
        }
        if (nowS() >= x.until) st.stays.delete(k), logs.push({ name: "DayCareEnded", args: { id: BigInt(k), toTreasury: 0n } });
      } else throw new Error(`stub has no send ${fn}`);
      made();
      for (const ev of logs) emit(ev);
      const hash = `0x${(st.sends.length + 1).toString(16).padStart(64, "0")}`;
      st.sends.push({ fn, id: k, block, hash });
      st.receipts.set(hash, { status: "0x1", logs });
      return hash;
    },
    receipt: async (h) => st.receipts.get(h),
    // what beforeMove uses: the operator, the diamond, calldata (here a JSON pair), a preflight with the send's refusals
    operator: () => "0x00000000000000000000000000000000000000a9",
    diamond: async () => "0x00000000000000000000000000000000000d1a30",
    encode: (fn, args = []) => JSON.stringify([fn, String(args[0])]),
    async estimate(data) {
      const [fn, k] = JSON.parse(data);
      const block = parent ? st.l1 : st.head + 1;
      const pre = parent ? st.latestL1 : block;
      const x = fn === "sendlingSettle" ? st.boxes.get(k) : fn === "workshopCrackSettle" ? st.cracks.get(k) : st.draws.get(k);
      const open = fn === "sendlingSettle" ? x?.status === 2 : fn === "workshopCrackSettle" ? x?.state === 1 : x?.state === 2;
      if (!open) throw refusal(fn === "sendlingSettle" ? "SendlingBadStatus" : fn === "workshopCrackSettle" ? "WorkshopCrackNotPending" : "PrizeDrawBadState");
      if (pre <= x.commit + 1 || block <= x.commit + 1) throw refusal(fn === "sendlingSettle" ? "SendlingNotYet" : fn === "workshopCrackSettle" ? "WorkshopTooEarly" : "PrizeDrawTooEarly");
      if (fn === "workshopCrackSettle" && st.noStock && block - (x.commit + 1) > 256) throw refusal("WorkshopCrackWaiting");
      return 100_000n;
    },
    /** The server's journaled send inside the queue (beforeMove's `send`): "0x" is a nudge, else a settle. */
    async sendRaw(tx) {
      if (tx.data === "0x") {
        made();
        st.sends.push({ fn: "nudge", block: st.head, pre: true });
        return `0xn${st.head}`;
      }
      const [fn, k] = JSON.parse(tx.data);
      if (st.noop?.has(k)) {
        made(); // mined, and changed nothing (a roll that has to wait)
        st.sends.push({ fn, id: k, block: st.head, pre: true });
        const hash = `0x${(st.sends.length + 1).toString(16).padStart(64, "0")}`;
        st.receipts.set(hash, { status: "0x1", logs: [] });
        return hash;
      }
      const hash = await c.send(fn, [BigInt(k)]);
      st.sends.at(-1).pre = true;
      return hash;
    },
    /** A move's receipt as server.mjs hands it to noteReceipt: the diamond's logs (and a stranger contract's). */
    receiptOf: (ev, address = "0x00000000000000000000000000000000000d1a30") => ({ status: "0x1", logs: [{ address, ev }] }),
    eventsOf: (r) => r.logs.map((ev) => ({ ev })),
    // --- what players do, as the modules emit it ---
    open(serial) {
      made();
      st.boxes.set(String(sid(serial)), { status: 2, commit: evm() });
      return emit({ name: "SendlingOpened", args: { id: sid(serial), account: 7n, commitBlock: BigInt(evm()) } });
    },
    crack(id) {
      made();
      st.cracks.set(String(id), { state: 1, commit: evm() });
      return emit({ name: "WorkshopCrackCommitted", args: { crackId: BigInt(id), account: 7n, commitBlock: BigInt(evm()) } });
    },
    draw(id, endsAt, entered = 3) {
      made();
      st.draws.set(String(id), { state: 1, endsAt, entered });
      return emit({ name: "PrizeDrawCreated", args: { drawId: BigInt(id), startsAt: 0n, endsAt: BigInt(endsAt) } });
    },
    /** A holder checks a Sendling in at the Day Care for `hours`: its first pat due at once. */
    checkIn(serial, hours) {
      made();
      const x = { until: nowS() + hours * 3600, nextPat: nowS(), pats: 0 };
      st.stays.set(String(sid(serial)), x);
      return emit({ name: "DayCareCheckedIn", args: { id: sid(serial), account: 7n, hours_: BigInt(hours), price: 0n, until: BigInt(x.until), nextPat: BigInt(x.nextPat) } });
    },
    checkOut(serial) {
      made();
      st.stays.delete(String(sid(serial)));
      return emit({ name: "DayCareCheckedOut", args: { id: sid(serial), account: 7n, refund: 0n, toTreasury: 0n } });
    },
    /** Someone else's blocks. */
    mine(n = 1) {
      made(n);
    },
    /** The parent chain moves on (time passes on Robinhood Chain): no L2 block is made, so the latest l1 stays. */
    parentTicks(n = 1) {
      st.l1 += n;
    },
  };
  return c;
}

function setup({ dayMax, settleDayMax, perTick, reconcileMs = 0, env = {}, parent = false } = {}) {
  const clock = clockAt();
  const s = store(clock);
  const chain = stubChain(clock, { parent });
  const logs = [];
  let cursor = null;
  const make = (e = env) => createSendlings({ db: s.db, chain, clock, log: (m) => logs.push(m), nudgeAfterMs: 0, reconcileMs, env: e, cursor: () => cursor, ...(dayMax ? { dayMax } : {}), ...(settleDayMax ? { settleDayMax } : {}), ...(perTick ? { perTick } : {}) });
  const k = make();
  return { clock, s, chain, k, logs, make, setCursor: (n) => (cursor = n), done: () => (k.stop(), s.close()) };
}
const fns = (chain) => chain.st.sends.map((x) => x.fn);

test("keeper: an opened Toy Box is settled from its commit block + 2, asking for the one block it waits for", async () => {
  const w = setup();
  try {
    const ev = w.chain.open(1); // block 11
    await w.k.onLog(null, ev);
    w.clock.advance(1000);
    let r = await w.k.tick();
    assert.equal(r.sent, 0, "block 12 can't settle a commit at 11 until 12 exists... a send now lands in 12: too early");
    assert.equal(r.nudged, true, "so it asks the chain for block 12");
    assert.deepEqual(fns(w.chain), ["nudge"]);
    w.clock.advance(1000);
    r = await w.k.tick();
    assert.equal(r.sent, 1);
    const settle = w.chain.st.sends.at(-1);
    assert.deepEqual([settle.fn, settle.id, settle.block], ["sendlingSettle", String(sid(1)), 13], "it lands in commit + 2");
    assert.equal(w.chain.st.boxes.get(String(sid(1))).status, 3);
    w.clock.advance(1000);
    const before = w.chain.st.sends.length;
    r = await w.k.tick();
    assert.equal(w.chain.st.sends.length, before, "settled: nothing more");
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    assert.equal(w.k.status().sendsToday, 1, "the nudge");
    assert.equal(w.k.status().settlesToday, 1, "and the settle, on its own budget");
  } finally {
    w.done();
  }
});

test("keeper: a player's game XP credits its active Sendling's Frenship once a UTC day; other XP, or none, credits nothing", async () => {
  const w = setup();
  try {
    const GAME = "0x" + Buffer.from("game.wearables.gift").toString("hex").padEnd(64, "0");
    const SITE = "0x" + Buffer.from("site.post").toString("hex").padEnd(64, "0");
    const day = () => Math.floor(w.clock() / 86400000);
    w.chain.st.active.set(7, sid(3));
    w.chain.st.played = new Map([[7, day()]]);
    await w.k.onLog(null, { name: "RhPointsAwarded", args: { account: 7n, kind: SITE, amount: 10n } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), [], "SendRH.com's points are not play");
    await w.k.onLog(null, { name: "RhPointsAwarded", args: { account: 7n, kind: GAME, amount: 10n } });
    w.clock.advance(1000);
    assert.equal((await w.k.tick()).sent, 1);
    assert.deepEqual(fns(w.chain), ["sendlingPlayCredit"]);
    assert.equal(w.chain.st.sends[0].id, String(sid(3)), "to the Sendling it plays as");
    assert.equal(w.k.status().sendsToday, 0, "credits have their own budget");
    // more XP the same day: the due check says no, nothing is sent
    await w.k.onLog(null, { name: "RhPointsAwarded", args: { account: 7n, kind: GAME, amount: 10n } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingPlayCredit"], "one a day");
    // a Send ID with no Sendling: nothing
    await w.k.onLog(null, { name: "RhPointsAwarded", args: { account: 8n, kind: GAME, amount: 10n } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingPlayCredit"]);
  } finally {
    w.done();
  }
});

test("keeper: an adopted Sendling's holder gets its element set once; one in an escrow, or before its types are set, waits", async () => {
  const w = setup();
  try {
    const adopted = (n, account) => w.chain.st.boxes.set(String(sid(n)), { status: 4 }) && w.chain.st.info.set(String(sid(n)), { holderAccount: BigInt(account) });
    adopted(4, 7);
    await w.k.onLog(null, { name: "SendlingAdopted", args: { account: 7n, id: sid(4) } });
    w.clock.advance(1000);
    assert.equal((await w.k.tick()).sent, 1);
    assert.deepEqual(fns(w.chain), ["sendlingElementSetGive"]);
    assert.equal(w.chain.st.sends[0].id, String(sid(4)));
    // the same Sendling again: given, nothing sent
    await w.k.onLog(null, { name: "SendlingAdopted", args: { account: 7n, id: sid(4) } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingElementSetGive"], "one set a Sendling");
    // held in an escrow (no Send ID holds it): it waits, and goes once a Send ID holds it
    adopted(5, 0);
    await w.k.onLog(null, { name: "SendlingAdopted", args: { account: 8n, id: sid(5) } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingElementSetGive"], "waits");
    adopted(5, 8);
    w.clock.advance(3_601_000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingElementSetGive", "sendlingElementSetGive"]);
    // its element's types not set yet: waits too
    w.chain.st.setReady = false;
    adopted(6, 8);
    await w.k.onLog(null, { name: "SendlingAdopted", args: { account: 8n, id: sid(6) } });
    w.clock.advance(1000);
    await w.k.tick();
    assert.equal(fns(w.chain).length, 2);
  } finally {
    w.done();
  }
});

test("keeper: a Day Care guest is tended at each 12-hour pat slot and once its stay is over, on its own budget; a check-out closes it", async () => {
  const w = setup();
  try {
    await w.k.onLog(null, w.chain.checkIn(1, 24)); // a day: slots now and in 12 hours
    w.clock.advance(1000);
    let r = await w.k.tick();
    assert.equal(r.sent, 1, "the pat due at check-in");
    assert.deepEqual(fns(w.chain), ["dayCareTend"]);
    assert.equal(w.k.status().tendsToday, 1, "tends have their own budget");
    assert.equal(w.k.status().sendsToday, 0);
    assert.equal(w.k.status().settlesToday, 0);
    w.clock.advance(60_000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["dayCareTend"], "nothing more until its next slot");
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 1 });
    w.clock.advance(12 * 3600_000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["dayCareTend", "dayCareTend"], "the second slot");
    assert.equal(w.chain.st.stays.get(String(sid(1))).pats, 2);
    w.clock.advance(12 * 3600_000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["dayCareTend", "dayCareTend", "dayCareTend"], "the stay is over: one tend closes it");
    assert.equal(w.chain.st.stays.has(String(sid(1))), false);
    w.clock.advance(12 * 3600_000);
    await w.k.tick();
    assert.equal(fns(w.chain).length, 3, "closed by its DayCareEnded: never tended again");
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    // checked in again, then out early: the row reopens, then closes without a send
    await w.k.onLog(null, w.chain.checkIn(1, 72));
    w.clock.advance(1000);
    await w.k.tick();
    assert.equal(fns(w.chain).length, 4);
    await w.k.onLog(null, w.chain.checkOut(1));
    w.clock.advance(13 * 3600_000);
    await w.k.tick();
    assert.equal(fns(w.chain).length, 4, "checked out: nothing to tend");
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
  } finally {
    w.done();
  }
});

test("keeper: a Day Care guest no log brought is found by the reconcile and tended", async () => {
  const w = setup();
  try {
    w.chain.checkIn(3, 24); // nobody heard it
    await w.k.reconcile();
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["dayCareTend"]);
    assert.equal(w.chain.st.stays.get(String(sid(3))).pats, 1);
  } finally {
    w.done();
  }
});

test("keeper: a box left past the 256-block window is re-armed and settled again from its new block", async () => {
  const w = setup();
  try {
    await w.k.onLog(null, w.chain.open(2)); // block 11
    w.chain.mine(400); // the server was down (or nobody settled): the hash of block 12 is gone
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle", "nudge"], "the settle re-arms it at its own block, and the keeper asks for the next");
    const box = w.chain.st.boxes.get(String(sid(2)));
    assert.equal(box.status, 2, "re-armed, not settled");
    assert.equal(box.rearms, 1);
    w.clock.advance(1000);
    await w.k.tick(); // the new commit is the re-arm's block: one more block first
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle", "nudge", "sendlingSettle"]);
    assert.equal(box.status, 3, "settled from the re-arm's block + 2");
    assert.equal(w.chain.st.sends.at(-1).block, box.commit + 2);
  } finally {
    w.done();
  }
});

test("keeper: a cracked Capsule Egg is settled; a box someone else settled is closed without a send", async () => {
  const w = setup();
  try {
    await w.k.onLog(null, w.chain.open(3));
    await w.k.onLog(null, w.chain.crack(1));
    w.chain.mine(1);
    // the player settled their own box first (sendlingSettle is relayable and anyone's), and the keeper hasn't heard
    w.chain.st.boxes.get(String(sid(3))).status = 3;
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["workshopCrackSettle"]);
    assert.equal(w.chain.st.cracks.get("1").state, 2);
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 }, "the box's row closed from the view");
  } finally {
    w.done();
  }
});

test("keeper: a Prize Draw is committed when its window closes with tickets in it, then settled; one nobody entered is the owner's", async () => {
  const w = setup();
  try {
    const t0 = Math.floor(w.clock() / 1000);
    await w.k.onLog(null, w.chain.draw(1, t0 + 3600));
    await w.k.onLog(null, w.chain.draw(2, t0 + 3600, 0));
    let r = await w.k.tick();
    assert.equal(r.sent, 0, "the window is still open");
    assert.equal(w.chain.st.sends.length, 0);
    w.clock.advance(3600_000);
    r = await w.k.tick();
    assert.deepEqual(fns(w.chain), ["prizeDrawCommit", "nudge"], "committed, and the block after asked for");
    assert.equal(w.chain.st.draws.get("1").state, 2);
    assert.equal(w.chain.st.draws.get("2").state, 1, "nobody entered draw 2: nothing to draw (the owner reclaims it)");
    w.clock.advance(1000);
    await w.k.tick();
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["prizeDrawCommit", "nudge", "prizeDrawSettle"]);
    assert.equal(w.chain.st.draws.get("1").state, 3);
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
  } finally {
    w.done();
  }
});

test("keeper: after a restart it picks up where it was and never sends twice", async () => {
  const w = setup();
  try {
    await w.k.onLog(null, w.chain.open(4));
    await w.k.onLog(null, w.chain.open(5));
    w.chain.mine(1);
    // a send that never reached the chain (the server stopped mid-send): box 5's settle is lost
    const real = w.chain.send;
    w.chain.send = async (fn, args) => {
      if (fn === "sendlingSettle" && String(args[0]) === String(sid(5))) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
      return real(fn, args);
    };
    await w.k.tick();
    assert.deepEqual(w.chain.st.sends.map((x) => `${x.fn}:${x.id === String(sid(4)) ? 4 : 5}`), ["sendlingSettle:4"]);
    w.k.stop();
    w.chain.send = real;
    // the next start: a new keeper on the same store, the chain as the journal replayed it
    const k2 = w.make();
    w.clock.advance(MAX_WAIT);
    await k2.tick();
    assert.deepEqual(w.chain.st.sends.map((x) => `${x.fn}:${x.id === String(sid(4)) ? 4 : 5}`), ["sendlingSettle:4", "sendlingSettle:5"], "box 5 again, box 4 never twice");
    w.clock.advance(MAX_WAIT);
    await k2.tick();
    assert.equal(w.chain.st.sends.length, 2);
    // the walker replaying old blocks (a new topic resets its cursor) brings the same events again: nothing reopens
    for (const l of w.chain.st.logs) await k2.onLog(null, l.ev);
    await k2.tick();
    assert.equal(w.chain.st.sends.length, 2);
    assert.deepEqual(k2.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    k2.stop();
  } finally {
    w.done();
  }
});
const MAX_WAIT = 11 * 60_000;

test("keeper: it catches up on events from before it listened, and the counters find what no log brought", async () => {
  const w = setup();
  try {
    w.chain.open(6); // emitted before any keeper heard it
    w.chain.crack(1);
    w.chain.st.draws.set("1", { state: 1, endsAt: 0, entered: 2 }); // a draw whose event no walk will find
    w.chain.st.cracks.set("2", { state: 1, commit: w.chain.st.head }); // and a crack's
    w.chain.mine(1);
    await w.k.tick();
    assert.ok(w.logs.some((l) => /caught up on 2 events/.test(l)), w.logs.join("\n"));
    assert.deepEqual(fns(w.chain), ["sendlingSettle", "workshopCrackSettle", "workshopCrackSettle", "prizeDrawCommit", "nudge"], "oldest first; the draw then waits a block");
    assert.equal(Number(w.k._kv.get("followed")), 13, "it walked to the head it found");
    // the walker's cursor moves on: the keeper follows it (a restart walks only from there)
    w.setCursor(40);
    await w.k.tick();
    assert.equal(Number(w.k._kv.get("followed")), 40);
  } finally {
    w.done();
  }
});

test("keeper: bounded per pass and per day, a refusal backs off, and with nothing due it is quiet", async () => {
  const w = setup({ perTick: 3, settleDayMax: 5, reconcileMs: 3600_000 });
  try {
    for (let i = 10; i < 18; i++) await w.k.onLog(null, w.chain.open(i));
    w.chain.mine(1);
    let r = await w.k.tick();
    assert.equal(r.sent, 3, "PER_TICK");
    r = await w.k.tick();
    assert.equal(r.sent, 2, "then the day's budget");
    r = await w.k.tick();
    assert.equal(r.sent, 0);
    assert.ok(w.logs.some((l) => /today's 5 settles are used/.test(l)));
    assert.equal(w.logs.filter((l) => /today's 5 settles are used/.test(l)).length, 1, "said once");
    w.clock.advance(86_400_000);
    // a refusal the keeper doesn't expect backs off (and is counted, not repeated every pass)
    w.chain.st.refuse = (fn) => fn === "sendlingSettle";
    await w.k.tick();
    const tried = w.chain.st.sends.length;
    await w.k.tick();
    await w.k.tick();
    assert.equal(w.chain.st.sends.length, tried, "nothing reached the chain");
    w.chain.st.refuse = null;
    w.clock.advance(MAX_WAIT);
    await w.k.tick();
    await w.k.tick();
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    // quiet: nothing due, nothing read but its own table (not even the chain's head)
    const views = w.chain.st.views;
    const reads = w.chain.st.reads;
    const sends = w.chain.st.sends.length;
    const lines = w.logs.length;
    for (let i = 0; i < 5; i++) {
      w.clock.advance(2000);
      await w.k.tick();
    }
    assert.equal(w.chain.st.views, views, "no views");
    assert.equal(w.chain.st.reads, reads, "no reads of the head or the clock");
    assert.equal(w.chain.st.sends.length, sends, "no sends");
    assert.equal(w.logs.length, lines, "no log");
  } finally {
    w.done();
  }
});

// S4 of the 78d93b3 audit: settles shared one day's budget with nudges and draw commits (cheap starter boxes could use
// it up), a box whose SendlingOpened no listener heard was never found again, and the cap couldn't be raised on the
// practice chain (S24). S23: block.number on Robinhood Chain is the parent chain's, not the height.
test("keeper (S4): settles have their own day's budget, so nudges and commits can't use up what keeps rolls from lapsing", async () => {
  const w = setup({ dayMax: 1, settleDayMax: 100 });
  try {
    await w.k.onLog(null, w.chain.open(1)); // commit 11
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge"], "the day's one nudge");
    w.clock.advance(3000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"], "before the fix this settle found the shared budget used up");
    await w.k.onLog(null, w.chain.open(2)); // commit 14
    w.clock.advance(3000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"], "no nudge left today: it waits for the chain to move");
    w.chain.mine(1); // someone else's transaction
    w.clock.advance(3000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle", "sendlingSettle"], "the settle still goes out");
    const st = w.k.status();
    assert.equal(st.sendsToday, 1);
    assert.equal(st.settlesToday, 2);
    assert.equal(st.settleDayMax, 100);
    assert.ok(w.logs.some((l) => /today's 1 draw commits and nudges are used/.test(l)), w.logs.join("\n"));
    assert.ok(!w.logs.some((l) => /settles are used/.test(l)));
  } finally {
    w.done();
  }
});

test("keeper (S4): a Toy Box opened while no listener heard it is found by the next walk and settled", async () => {
  const w = setup({ reconcileMs: 60_000 });
  try {
    await w.k.tick(); // caught up (nothing yet)
    w.chain.open(4); // its log reaches no listener, and the walker's cursor never says
    w.chain.mine(2);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), [], "not yet reconciled");
    w.clock.advance(61_000);
    await w.k.tick();
    assert.ok(fns(w.chain).includes("sendlingSettle"), fns(w.chain).join());
    assert.ok(w.logs.some((l) => /found 1 event no listener brought/.test(l)), w.logs.join("\n"));
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
  } finally {
    w.done();
  }
});

test("keeper (S24): SENDLINGS_KEEPER_DAY_MAX and SENDLINGS_KEEPER_SETTLE_DAY_MAX apply on the practice chain too", async () => {
  const w = setup({ env: { SENDLINGS_KEEPER_DAY_MAX: "7", SENDLINGS_KEEPER_SETTLE_DAY_MAX: "9" } });
  try {
    assert.equal(w.chain.net, "local");
    assert.equal(w.k.status().dayMax, 7);
    assert.equal(w.k.status().settleDayMax, 9);
    const plain = setup();
    assert.equal(plain.k.status().dayMax, 5000);
    assert.equal(plain.k.status().settleDayMax, 50_000);
    plain.done();
  } finally {
    w.done();
  }
});

test("keeper (#38): a day-max reads plain or with thousands separators, and anything else stops the server naming the variable", () => {
  assert.equal(envMax({ X: "50000" }, "X"), 50000);
  assert.equal(envMax({ X: "50,000" }, "X"), 50000, "as UNIVERSE.md used to write it");
  assert.equal(envMax({ X: "100_000" }, "X"), 100000);
  assert.equal(envMax({ X: " 7 " }, "X"), 7);
  assert.equal(envMax({}, "X"), null, "unset: the default");
  assert.equal(envMax({ X: "" }, "X"), null);
  for (const bad of ["100k", "1e5", "-3", "50.5", "0", "5,0000", "abc", "1,000_000"]) {
    assert.throws(() => envMax({ SENDLINGS_KEEPER_SETTLE_DAY_MAX: bad }, "SENDLINGS_KEEPER_SETTLE_DAY_MAX"), /SENDLINGS_KEEPER_SETTLE_DAY_MAX=/, bad);
  }
  assert.throws(() => keeperLimits({ SENDLINGS_KEEPER_DAY_MAX: "5k" }), /SENDLINGS_KEEPER_DAY_MAX="5k" is not a whole number/);
  assert.deepEqual(keeperLimits({ SENDLINGS_KEEPER_SETTLE_DAY_MAX: "100,000" }), { dayMax: null, settleDayMax: 100000 });
  // the keeper itself refuses too (a half built without server.mjs's check)
  const clock = clockAt();
  const s = store(clock);
  try {
    assert.throws(() => createSendlings({ db: s.db, chain: stubChain(clock), clock, env: { SENDLINGS_KEEPER_SETTLE_DAY_MAX: "100k" } }), /SENDLINGS_KEEPER_SETTLE_DAY_MAX/);
  } finally {
    s.close();
  }
  // and server.mjs checks them before anything starts
  const server = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server.mjs"), "utf8");
  assert.match(server, /keeperLimits\(process\.env\);[\s\S]{0,120}refusing to start/);
});

test("keeper (#37): the public launcher passes through every variable the keeper tells the operator to set", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const run = readFileSync(path.join(here, "..", "..", "ops", "public-run.sh"), "utf8");
  // the pass-through case: `    NAME | PREFIX_* | ...)` inside `for name in $(compgen -e)`
  const loop = run.slice(run.indexOf("for name in $(compgen -e)"));
  const line = loop.split("\n").find((l) => /ANTHROPIC_API_KEY/.test(l));
  assert.ok(line, "the pass-through line");
  const globs = line.replace(/\)\s*$/, "").split("|").map((g) => g.trim()).filter(Boolean);
  const passes = (name) => globs.some((g) => new RegExp(`^${g.replace(/\*/g, ".*")}$`).test(name));
  const src = readFileSync(path.join(here, "..", "sendlings.mjs"), "utf8");
  const told = new Set([...src.matchAll(/SENDLINGS_KEEPER_[A-Z_]+/g)].map((m) => m[0]));
  for (const v of KEEPER_ENV) told.add(v);
  assert.ok(told.size >= 2, [...told].join());
  for (const v of told) assert.ok(passes(v), `${v} is stripped by game/ops/public-run.sh`);
  assert.ok(!passes("SEND_TESTNET_KEY"), "and nothing else gets through by accident");
  const doc = readFileSync(path.join(here, "..", "..", "PUBLIC.md"), "utf8");
  for (const v of KEEPER_ENV) assert.match(doc, new RegExp(`\\| [^\\n]*\`${v}\``), `PUBLIC.md's variables table names ${v}`);
});

test("keeper (#39): settles used up, a restart on the same store with a higher SENDLINGS_KEEPER_SETTLE_DAY_MAX sends the waiting settle the same day", async () => {
  const w = setup({ env: { SENDLINGS_KEEPER_SETTLE_DAY_MAX: "1" } });
  let k2;
  try {
    assert.equal(w.k.status().settleDayMax, 1);
    await w.k.onLog(null, w.chain.open(1));
    w.chain.mine(1);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle"], "the day's one settle");
    await w.k.onLog(null, w.chain.open(2));
    w.chain.mine(1);
    w.clock.advance(1000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle"], "the second waits: the budget is used");
    assert.ok(w.logs.some((l) => /today's 1 settles are used/.test(l)), w.logs.join("\n"));
    w.k.stop();
    // the operator raises it and restarts: the same store, so today's count (1) is kept
    k2 = w.make({ SENDLINGS_KEEPER_SETTLE_DAY_MAX: "3" });
    assert.equal(k2.status().settleDayMax, 3);
    assert.equal(k2.status().settlesToday, 1, "today's count carried over");
    w.clock.advance(1000);
    await k2.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle", "sendlingSettle"], "carried on at once, the same UTC day");
    assert.equal(w.chain.st.boxes.get(String(sid(2))).status, 3);
    assert.equal(k2.status().settlesToday, 2);
  } finally {
    k2?.stop();
    w.done();
  }
});

test("keeper (S23): on a parent-chain clock a roll is due by the parent's block, not the height, and a fresh latest block is never nudged", async () => {
  // the parent chain's number far above the height (Robinhood mainnet today), on a busy chain (others make blocks) ...
  const w = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    await w.k.onLog(null, w.chain.open(1)); // committed at parent block 500, the height 11
    w.chain.mine(5); // the height moves; the parent clock doesn't
    await w.k.tick();
    await w.k.tick();
    assert.deepEqual(fns(w.chain), [], "not due (502), and no nudge: the latest block is fresh");
    const reads = w.chain.st.views;
    await w.k.tick();
    assert.equal(w.chain.st.views, reads, "nor is it preflighted every pass while it waits");
    w.chain.parentTicks(2); // time passes: the parent is at 502 ...
    w.chain.mine(1); // ... and someone's block records it
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle"]);
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
  } finally {
    w.done();
  }
  // ... and far below it (a fresh Orbit chain): still due by the parent number, not the height
  const v = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    v.chain.st.l1 = v.chain.st.latestL1 = 3;
    v.chain.st.head = 9_000;
    await v.k.onLog(null, v.chain.open(2)); // commit 3
    await v.k.tick();
    assert.deepEqual(fns(v.chain), []);
    v.chain.parentTicks(2);
    v.chain.mine(1);
    await v.k.tick();
    assert.deepEqual(fns(v.chain), ["sendlingSettle"]);
  } finally {
    v.done();
  }
});

test("keeper (#35/#36): on an idle parent-clock chain nothing renews l1BlockNumber, so the keeper makes a block, then settles before the lapse", async () => {
  const w = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    await w.k.onLog(null, w.chain.open(1)); // commit 500; then nobody sends anything
    w.clock.advance(5_000);
    w.chain.parentTicks(1);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), [], "5 s on: the parent can't have reached 502 yet (12 s a block): no nudge");
    w.clock.advance(25_000);
    w.chain.parentTicks(2); // 30 s after the commit the parent is at 503; the latest block still says 500
    let r = await w.k.tick();
    assert.equal(r.nudged, true, "the latest block is 30 s old and the roll waits for 2 parent blocks: the keeper makes one");
    assert.equal(w.chain.st.latestL1, 503, "the nudge's block records the parent's block now");
    r = await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"]);
    assert.equal(w.chain.st.boxes.get(String(sid(1))).status, 3, "settled from its own seed, long before 256 parent blocks");
    assert.equal(w.chain.st.boxes.get(String(sid(1))).rearms, undefined, "never re-armed");
    assert.equal(w.k.status().sendsToday, 1, "the nudge counts against the sends budget");
    // nothing waits now: no more nudges, however old the latest block gets
    w.clock.advance(120_000);
    w.chain.parentTicks(10);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"]);
  } finally {
    w.done();
  }
  // a nudge whose block still reads before the due block: the next one waits for the parent, at most one per nudgeAfterMs
  const v = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    await v.k.onLog(null, v.chain.crack(9)); // commit 500
    v.clock.advance(30_000); // the parent hasn't moved (a slow parent)
    await v.k.tick();
    assert.deepEqual(fns(v.chain), ["nudge"], "30 s: a nudge");
    await v.k.tick();
    v.clock.advance(1_000);
    await v.k.tick();
    assert.deepEqual(fns(v.chain), ["nudge"], "its block is fresh: no second nudge at once");
    v.clock.advance(30_000);
    v.chain.parentTicks(2);
    await v.k.tick();
    await v.k.tick();
    assert.deepEqual(fns(v.chain), ["nudge", "nudge", "workshopCrackSettle"]);
  } finally {
    v.done();
  }
});

test("keeper (#4, testnet): settles falling behind raise a WARNING line and status().behind, again as more fall behind, and a line when they catch up", async () => {
  const w = setup();
  try {
    let refuse = true;
    w.chain.st.refuse = (fn) => refuse && fn === "sendlingSettle"; // the settle keeps failing
    await w.k.onLog(null, w.chain.open(1)); // commit 11, due 13
    w.chain.mine(10);
    await w.k.tick();
    assert.equal(w.k.status().behind, null, "due 9 blocks ago: not behind yet");
    w.chain.mine(60); // reach 82: due 13 is 69 blocks ago
    w.clock.advance(5_000);
    await w.k.tick();
    const b = w.k.status().behind;
    assert.equal(b?.n, 1, JSON.stringify(w.k.status()));
    assert.equal(b.oldestDue, 13);
    assert.equal(b.blocksLeft, 256 - (82 - 13));
    const warn = w.logs.filter((l) => /^WARNING: sendlings keeper: 1 roll is behind/.test(l));
    assert.equal(warn.length, 1, w.logs.join("\n"));
    assert.match(warn[0], /the oldest was due at block 13, block\.number is 82 \(187 blocks before it lapses\); the last error: sendlingSettle/);
    w.clock.advance(5_000);
    await w.k.tick();
    assert.equal(w.logs.filter((l) => /^WARNING: sendlings keeper/.test(l)).length, 1, "not every pass");
    await w.k.onLog(null, w.chain.open(2));
    w.chain.mine(70);
    w.clock.advance(5_000);
    await w.k.tick();
    assert.ok(w.logs.some((l) => /^WARNING: sendlings keeper: 2 rolls are behind/.test(l)), "again when more fall behind");
    refuse = false;
    for (let i = 0; i < 4 && w.k.status().behind; i++) {
      w.clock.advance(11 * 60_000); // past the backoff
      await w.k.tick();
    }
    assert.equal(w.k.status().behind, null, JSON.stringify(w.k.status()));
    assert.ok(w.logs.some((l) => /the settles have caught up/.test(l)), w.logs.join("\n"));
  } finally {
    w.done();
  }
});

test("keeper (#12): a lapsed crack waiting for stock is retried every 10 minutes, never counted as behind, and settled once stock arrives", async () => {
  const w = setup();
  try {
    w.chain.st.noStock = true;
    await w.k.onLog(null, w.chain.crack(1)); // commit 11
    w.chain.mine(400); // lapsed: block.number 411
    await w.k.tick();
    assert.deepEqual(fns(w.chain), [], "refused: nothing mined");
    assert.ok(w.logs.some((l) => /egg 1 lapsed with no stock it can hatch: it waits, still cracked/.test(l)), w.logs.join("\n"));
    assert.equal(w.k.status().behind, null, "waiting for stock is not behind");
    assert.ok(!w.logs.some((l) => /^WARNING/.test(l)));
    w.clock.advance(60_000);
    await w.k.tick();
    assert.equal(w.logs.filter((l) => /lapsed with no stock/.test(l)).length, 1, "said once");
    // stock arrives (a restock): the next try, 10 minutes on, hatches it
    w.chain.st.noStock = false;
    w.clock.advance(10 * 60_000);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["workshopCrackSettle"]);
    assert.equal(w.chain.st.cracks.get("1").state, 2);
  } finally {
    w.done();
  }
});

// R12/R37 of the c0b2dc9 check: the "waiting for stock" mark lived in memory (noStock), set only by a tick's own send
// and cleared only by its next successful send, so a crack someone else settled kept hiding a late roll from the alarm,
// and after every restart a waiting crack counted as late (a false WARNING that failed the deploy rehearsal). It is the
// stored row's now: set by the tick's and beforeMove's WAITING refusal, gone when the row closes or re-arms.
const waitingOf = (w, id) => w.s.db.prepare("SELECT waiting FROM sendling_duties WHERE kind = 'egg' AND id = ?").get(String(id))?.waiting;

test("keeper (R12): a waiting crack someone else settles stops counting as waiting, so a roll that falls behind later still raises the WARNING", async () => {
  const w = setup();
  try {
    w.chain.st.noStock = true;
    await w.k.onLog(null, w.chain.crack(7)); // commit 11, due 13
    w.chain.mine(400); // lapsed while the keeper was out
    await w.k.tick();
    assert.equal(waitingOf(w, 7), 1, "the chain said it waits for stock");
    assert.equal(w.k.status().behind, null);
    // the owner restocks; before the keeper's 10-minute retry the holder settles it from the workshop page
    w.chain.st.noStock = false;
    w.chain.st.cracks.get("7").state = 2;
    w.chain.mine(1);
    await w.k.onLog(null, w.chain.emit({ name: "WorkshopCrackWon", args: { crackId: 7n } }));
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    // later the keeper really falls behind: box 12's settles keep failing
    w.chain.st.refuse = (fn) => fn === "sendlingSettle";
    await w.k.onLog(null, w.chain.open(12));
    w.chain.mine(70);
    w.clock.advance(5_000);
    await w.k.tick();
    assert.equal(w.k.status().behind?.n, 1, JSON.stringify(w.k.status()));
    assert.ok(w.logs.some((l) => /^WARNING: sendlings keeper: 1 roll is behind/.test(l)), w.logs.join("\n"));
  } finally {
    w.done();
  }
  // the same when the keeper's own view finds it gone (step's 'gone'), or the chain refuses it as gone (GONE)
  for (const how of ["view", "refusal"]) {
    const v = setup();
    try {
      v.chain.st.noStock = true;
      await v.k.onLog(null, v.chain.crack(8));
      v.chain.mine(400);
      await v.k.tick();
      assert.equal(waitingOf(v, 8), 1);
      if (how === "view") v.chain.st.cracks.get("8").state = 2; // settled by someone the logs never told the keeper about
      else v.chain.st.refuse = (fn, k) => fn === "workshopCrackSettle" && k === "8";
      if (how === "refusal") {
        // the view still says pending, the send is refused as gone
        const send = v.chain.send;
        v.chain.send = async (fn, args) => (fn === "workshopCrackSettle" ? Promise.reject(refusal("WorkshopCrackNotPending")) : send(fn, args));
      }
      v.clock.advance(MAX_WAIT);
      await v.k.tick();
      assert.deepEqual(v.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 }, how);
      v.chain.st.refuse = (fn) => fn === "sendlingSettle";
      await v.k.onLog(null, v.chain.open(13));
      v.chain.mine(70);
      v.clock.advance(5_000);
      await v.k.tick();
      assert.equal(v.k.status().behind?.n, 1, `${how}: ${JSON.stringify(v.k.status())}`);
    } finally {
      v.done();
    }
  }
});

test("keeper (R37): a crack waiting for stock is not behind after a restart either, whichever path found it waiting", async () => {
  for (const via of ["tick", "beforeMove"]) {
    const w = setup({ reconcileMs: 3600_000 });
    try {
      w.chain.st.noStock = true;
      const ev = w.chain.crack(4); // commit 11
      if (via === "tick") await w.k.onLog(null, ev);
      else await w.k.noteReceipt(w.chain.receiptOf(ev));
      w.chain.mine(400);
      if (via === "tick") await w.k.tick();
      else assert.equal(await w.k.beforeMove({ send: (tx) => w.chain.sendRaw(tx) }), 0, "refused in the preflight: nothing mined");
      assert.equal(waitingOf(w, 4), 1, `${via}: stored as waiting`);
      w.clock.advance(1000);
      await w.k.tick();
      assert.equal(w.k.status().behind, null, via);
      assert.equal(w.chain.st.sends.length, 0, `${via}: the tick doesn't send it again before its retry`);
      // a restart (a deploy rehearsal's next run) within the 10 minutes: a new keeper on the same store
      w.k.stop();
      const k2 = w.make();
      w.clock.advance(60_000);
      await k2.tick();
      assert.equal(k2.status().behind, null, `${via}: ${JSON.stringify(k2.status())}`);
      assert.ok(!w.logs.some((l) => /^WARNING/.test(l)), `${via}: ${w.logs.join("\n")}`);
      k2.stop();
    } finally {
      w.done();
    }
  }
});

test("keeper (R12, the egg re-arm): a waiting crack that a settle re-arms is a fresh roll: kept open, settled from its new commit + 2, counted again", async () => {
  // the keeper's own retry is the settle that re-arms it (the contract's change: a lapsed crack that waited gets a fresh block)
  const w = setup({ reconcileMs: 3600_000 });
  try {
    w.chain.st.noStock = true;
    await w.k.onLog(null, w.chain.crack(3)); // commit 11
    w.chain.mine(400); // head 411
    await w.k.tick();
    assert.equal(waitingOf(w, 3), 1);
    w.chain.st.noStock = false; // restocked
    w.chain.st.rearmLapsed = true;
    w.clock.advance(MAX_WAIT);
    let r = await w.k.tick();
    assert.equal(r.sent, 1, "the retry went out");
    const x = w.chain.st.cracks.get("3");
    assert.deepEqual([x.state, x.rearms, x.commit], [1, 1, 412], "the chain re-armed it from block 412: still pending");
    assert.deepEqual(w.k.status().open, { box: 0, egg: 1, draw: 0, care: 0 }, "a successful send that left it pending is not done");
    assert.equal(waitingOf(w, 3), 0, "and no longer waiting");
    assert.equal(w.s.db.prepare("SELECT due_block FROM sendling_duties WHERE kind = 'egg' AND id = '3'").get().due_block, 414, "due at its new commit + 2");
    w.chain.st.rearmLapsed = false;
    w.clock.advance(1000);
    r = await w.k.tick(); // 413 would be too early: it asks for the block
    w.clock.advance(1000);
    r = await w.k.tick();
    assert.deepEqual(fns(w.chain), ["workshopCrackSettle", "nudge", "workshopCrackSettle"]);
    assert.equal(w.chain.st.sends.at(-1).block, 414, "settled from its own new seed, at once (not 10 minutes on)");
    assert.equal(x.state, 2);
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
  } finally {
    w.done();
  }
  // someone else's settle re-arms it: the event reschedules it at once, and it counts as a roll again (so it can be behind)
  const v = setup({ reconcileMs: 3600_000 });
  try {
    v.chain.st.noStock = true;
    await v.k.onLog(null, v.chain.crack(6));
    v.chain.mine(400);
    await v.k.tick();
    assert.equal(waitingOf(v, 6), 1);
    v.chain.st.noStock = false;
    const x = v.chain.st.cracks.get("6");
    v.chain.mine(1);
    x.commit = v.chain.st.head;
    x.rearms = 1;
    await v.k.onLog(null, v.chain.emit({ name: "WorkshopCrackRearmed", args: { crackId: 6n, commitBlock: BigInt(x.commit), rearms: 1n } }));
    assert.equal(waitingOf(v, 6), 0);
    v.chain.st.refuse = (fn) => fn === "workshopCrackSettle"; // and now its settles fail
    v.chain.mine(70);
    v.clock.advance(1000);
    await v.k.tick();
    assert.equal(v.k.status().behind?.n, 1, "the re-armed roll is behind like any other");
    v.chain.st.refuse = null;
    v.clock.advance(MAX_WAIT);
    await v.k.tick();
    assert.equal(x.state, 2, "settled from its new seed, before 256 blocks");
  } finally {
    v.done();
  }
  // practice: a re-arm learnt from a move's receipt is settled before the next move, at its new commit + 2
  const p = setup({ reconcileMs: 3600_000 });
  try {
    const ctx = { send: (tx) => p.chain.sendRaw(tx) };
    p.chain.st.noStock = true;
    await p.k.noteReceipt(p.chain.receiptOf(p.chain.crack(9)));
    p.chain.mine(400);
    await p.k.beforeMove(ctx);
    assert.equal(waitingOf(p, 9), 1);
    for (let i = 0; i < 3; i++) await p.k.beforeMove(ctx), p.chain.mine(1);
    assert.deepEqual(fns(p.chain), [], "while it waits, never sent before a move");
    p.chain.st.noStock = false;
    p.chain.st.rearmLapsed = true; // someone's settle re-arms it in their move
    const x = p.chain.st.cracks.get("9");
    p.chain.mine(1);
    x.commit = p.chain.st.head;
    await p.k.noteReceipt(p.chain.receiptOf(p.chain.emit({ name: "WorkshopCrackRearmed", args: { crackId: 9n, commitBlock: BigInt(x.commit), rearms: 1n } })));
    p.chain.st.rearmLapsed = false;
    await p.k.beforeMove(ctx);
    assert.deepEqual(p.chain.st.sends.map((t) => [t.fn, t.block]), [["nudge", x.commit + 1], ["workshopCrackSettle", x.commit + 2]]);
    assert.equal(x.state, 2);
  } finally {
    p.done();
  }
});

test("keeper (R13): on an idle parent-clock chain the lag alarm reads the parent's block from the clock, so a roll the keeper can't nudge is warned about before it lapses", async () => {
  // the operator has no ETH for a nudge: nothing makes a block, and the latest l1BlockNumber stands still at 500
  const w = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    w.chain.nudge = async () => {
      throw new Error("insufficient funds for gas");
    };
    await w.k.onLog(null, w.chain.open(1)); // commit 500, due 502
    w.clock.advance(60 * 12_000);
    w.chain.parentTicks(60);
    await w.k.tick();
    assert.equal(w.k.status().behind, null, "60 parent blocks on: due 2 blocks after the commit, not 64 past due yet");
    w.clock.advance(10 * 12_000);
    w.chain.parentTicks(10);
    await w.k.tick();
    const b = w.k.status().behind;
    assert.equal(b?.n, 1, JSON.stringify(w.k.status()));
    assert.equal(b.estimated, true);
    assert.equal(b.blocksLeft, 256 - (570 - 502));
    const warn = w.logs.find((l) => /^WARNING: sendlings keeper: 1 roll is behind/.test(l));
    assert.match(warn ?? "", /block\.number is about 570 by the clock \(the chain's latest block still reads 500/, w.logs.join("\n"));
    assert.match(warn, /the last error: asking for a block: insufficient funds/);
    assert.equal(w.chain.st.boxes.get(String(sid(1))).status, 2, "still open: no block was made");
  } finally {
    w.done();
  }
  // the day's nudges are used up (draw commits and nudges share them): the same alarm, naming that
  const v = setup({ parent: true, reconcileMs: 3600_000, dayMax: 3 });
  try {
    v.k._kv.set("sends", `${new Date(v.clock()).toISOString().slice(0, 10)}:3`);
    await v.k.onLog(null, v.chain.crack(1)); // commit 500
    v.clock.advance(70 * 12_000);
    v.chain.parentTicks(70);
    await v.k.tick();
    assert.equal(v.k.status().behind?.n, 1);
    assert.ok(v.logs.some((l) => /^WARNING: .*block\.number is about 570.*today's 3 commits and nudges are used/.test(l)), v.logs.join("\n"));
  } finally {
    v.done();
  }
});

test("keeper (#3/#4, practice): before every move it settles what is due, so a queue of 300 visitor moves can't make a box, an egg or a draw lapse", async () => {
  // the control: the keeper only ticks (every 1.5 s), and 300 queued visitor moves are mined first, one block each
  const c = setup({ reconcileMs: 3600_000 });
  try {
    await c.k.noteReceipt(c.chain.receiptOf(c.chain.open(1))); // committed at 11
    c.chain.mine(300); // the flood
    await c.k.tick();
    assert.equal(c.chain.st.boxes.get(String(sid(1))).rearms, 1, "the old way: the keeper's settle came too late and re-armed it (the roll lapsed)");
  } finally {
    c.done();
  }
  const w = setup({ reconcileMs: 3600_000 });
  try {
    const ctx = { send: (tx) => w.chain.sendRaw(tx) };
    const move = async () => (await w.k.beforeMove(ctx), w.chain.mine(1)); // a step of server.mjs's queue: the hook, then the visitor's block
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.open(1))); // the opening's own receipt: the keeper knows at once
    assert.deepEqual(w.k.rolls().map((r) => [r.kind, r.commit]), [["box", 11]]);
    await move(); // the very next step
    assert.deepEqual(w.chain.st.sends.map((x) => [x.fn, x.block]), [["nudge", 12], ["sendlingSettle", 13]], "its seed block is the operator's, and it settles before the visitor's move");
    assert.equal(w.chain.st.boxes.get(String(sid(1))).status, 3);
    assert.equal(w.chain.st.head, 14, "the visitor's move came after");
    // an egg and a draw, mid-flood
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.crack(5)));
    for (let i = 0; i < 3; i++) await move();
    w.chain.st.draws.set("2", { state: 2, endsAt: 0, entered: 3, commit: w.chain.st.head + 1 });
    w.chain.mine(1);
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.emit({ name: "PrizeDrawCommitted", args: { drawId: 2n, commitBlock: BigInt(w.chain.st.head) } })));
    for (let i = 0; i < 296; i++) await move();
    assert.equal(w.chain.st.cracks.get("5").state, 2, "the egg hatched from its own seed");
    assert.equal(w.chain.st.cracks.get("5").rearms, undefined);
    assert.equal(w.chain.st.draws.get("2").state, 3, "the draw settled");
    assert.equal(w.chain.st.draws.get("2").rearms, undefined, "never re-rolled");
    assert.deepEqual(w.k.rolls(), [], "nothing left open");
    assert.equal(fns(w.chain).filter((f) => f !== "nudge").length, 3, "one settle each, no more");
    assert.equal(w.k.status().preSettled, 3);
    assert.equal(w.k.status().settlesToday, 0, "not taken from the day's budget");
    // with nothing open, a step is free: not even the head is read
    const reads = w.chain.st.reads;
    await move();
    assert.equal(w.chain.st.reads, reads);
  } finally {
    w.done();
  }
});

test("keeper (R42, practice): before a move it settles nothing once the operator is down to Rocket Run's reveal reserve", async () => {
  const w = setup({ reconcileMs: 3600_000 });
  try {
    const ctx = { send: (tx) => w.chain.sendRaw(tx) };
    let rich = false;
    const asked = [];
    w.chain.allows = async (fn) => (asked.push(fn), rich);
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.open(1)));
    assert.equal(await w.k.beforeMove(ctx), 0, "no nudge, no settle");
    assert.deepEqual(fns(w.chain), []);
    assert.deepEqual(asked, ["sendlingSettle"], "the purse's rule for the settle, once a move");
    assert.match(w.k.status().lastError?.why ?? "", /reserve kept for Rocket Run's reveals/);
    rich = true; // topped up
    assert.equal(await w.k.beforeMove(ctx), 2);
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"]);
  } finally {
    w.done();
  }
});

test("keeper (#3/#4, practice): before a move it closes what someone else settled, waits for what isn't due, ignores a stranger's look-alike log, and never re-sends a settle that left its roll open", async () => {
  const w = setup({ reconcileMs: 3600_000 });
  try {
    const ctx = { send: (tx) => w.chain.sendRaw(tx) };
    // a stranger's contract emitting the diamond's event: not the diamond's log, so no roll
    await w.k.noteReceipt(w.chain.receiptOf({ name: "SendlingOpened", args: { id: sid(9), account: 7n, commitBlock: 5n } }, "0x00000000000000000000000000000000000bad01"));
    assert.deepEqual(w.k.rolls(), []);
    // a box someone else settled: preflight says so, the row closes, nothing is sent
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.open(1)));
    w.chain.mine(2);
    w.chain.st.boxes.get(String(sid(1))).status = 3;
    assert.equal(await w.k.beforeMove(ctx), 0);
    assert.deepEqual(w.k.rolls(), []);
    assert.deepEqual(w.k.status().open, { box: 0, egg: 0, draw: 0, care: 0 });
    // a settle that is mined but leaves its roll open (it has to wait): sent once, then left to the tick's retries
    await w.k.noteReceipt(w.chain.receiptOf(w.chain.open(2)));
    w.chain.st.noop = new Set([String(sid(2))]);
    for (let i = 0; i < 5; i++) await w.k.beforeMove(ctx), w.chain.mine(1);
    assert.deepEqual(fns(w.chain).filter((f) => f === "sendlingSettle"), ["sendlingSettle"], "not once a move");
    assert.equal(fns(w.chain).filter((f) => f === "nudge").length, 1, "nor a nudge a move");
  } finally {
    w.done();
  }
});

test("keeper (#44): finished rows older than a week are pruned on a parent-clock chain too", async () => {
  const w = setup({ parent: true, reconcileMs: 30 * 86_400_000 }); // (a walk would bring the old settle's row back fresh)
  try {
    await w.k.onLog(null, w.chain.open(1));
    w.chain.parentTicks(2);
    w.chain.mine(1);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["sendlingSettle"]);
    const rows = () => w.s.db.prepare("SELECT COUNT(*) AS n FROM sendling_duties").get().n;
    assert.equal(rows(), 1, "the finished row is kept a while");
    w.clock.advance(8 * 86_400_000); // eight days on
    await w.k.onLog(null, w.chain.open(2)); // something to do, so the pass doesn't stop at the quiet check
    await w.k.tick();
    assert.equal(w.s.db.prepare("SELECT COUNT(*) AS n FROM sendling_duties WHERE state = 1").get().n, 0, "the old finished row is gone");
    assert.equal(rows(), 1, "the open one stays");
  } finally {
    w.done();
  }
});

test("chain (S23): evmBlock reads block.number as contracts see it: the parent chain's on Nitro, else the height", async () => {
  const { rhChain } = await import("../../sendrh/chain.mjs");
  let block = { number: "0x64", l1BlockNumber: "0x1388", timestamp: "0x6553f100" };
  const c = rhChain({ net: "testnet", rpc: async (m, p) => (m === "eth_getBlockByNumber" ? (assert.deepEqual(p, ["latest", false]), block) : "0x64") }, { now: () => null });
  assert.deepEqual(await c.evmBlock(), { n: 5000, parent: true, ts: 0x6553f100 }, "with the latest block's time (#35: how stale its l1 may be)");
  block = { number: "0x64" };
  assert.deepEqual(await c.evmBlock(), { n: 100, parent: false, ts: null });
});

test("keeper: a world without the modules does nothing at all", async () => {
  const w = setup();
  try {
    w.chain.st.deployed = false;
    await w.k.onLog(null, w.chain.open(1));
    w.chain.mine(2);
    await w.k.tick();
    assert.equal(w.chain.st.sends.length, 0);
    assert.equal(w.k.ready, false);
  } finally {
    w.done();
  }
});

// --- the looks ---------------------------------------------------------------------------------------------------

function lookSetup() {
  const w = setup();
  const s = w.chain.st;
  // Send ID 7 plays Sendling #1 (Grape Fizz, Starry eyes, Gold irises), wearing a head piece
  s.boxes.set(String(sid(1)), { status: 4 });
  s.info.set(String(sid(1)), { name: "Bubbles", level: 7n, tint: 1, traits: [50n, 50n, 50n, 50n, 0n, 95n] });
  s.active.set(7, sid(1));
  const worn = Array(16).fill(0n);
  worn[3] = wid(42);
  s.worn.set(String(sid(1)), worn);
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: w.s.progress, clock: w.clock, limits: { helloMs: 60_000 }, random: () => 0.5, sendlings: w.k });
  async function join(account) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    ws.msg({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 });
    return { ws, pl };
  }
  return { ...w, world, join, done: () => (world.stop(), w.done()) };
}
const BUBBLES = { id: String(sid(1)), name: "Bubbles", level: 7, tint: 1, eyeShape: 0, eyeColour: 95, worn: ["0", "0", "0", String(wid(42)), ...Array(12).fill("0")], element: 2, gear: 0, style: 0 };

test("looks: a player's card carries its active Sendling, and none is null", async () => {
  const w = lookSetup();
  try {
    await w.k.modules();
    const a = await w.join(7);
    assert.deepEqual(a.ws.last("welcome").you.sendling, BUBBLES);
    assert.equal(a.ws.last("welcome").sendlings, true, "the client is told the sendling module is here");
    const b = await w.join(8);
    assert.deepEqual(b.ws.last("welcome").players[0].sendling, BUBBLES, "others see it on the card");
    assert.equal(a.ws.last("join").sendling, null, "Send ID 8 plays no Sendling");
    assert.ok(isSendlingId(sid(1)) && !isSendlingId(wid(42)));
  } finally {
    w.done();
  }
});

test("looks: an equip, a rename or a new active Sendling re-sends the look at once; quiet otherwise", async () => {
  const w = lookSetup();
  try {
    await w.k.modules();
    const a = await w.join(7);
    const b = await w.join(8);
    b.ws.clear();
    // Bubbles puts on a pet: the wardrobe's event reaches the keeper through the SendRH walker
    w.chain.st.worn.get(String(sid(1)))[8] = wid(7);
    await w.k.onLog(null, { name: "WardrobeEquipped", args: { sendlingId: sid(1), slot: 8, ledgerId: wid(7) } });
    await new Promise((r) => setTimeout(r, 400));
    const look = b.ws.last("look");
    assert.equal(look.id, a.pl.id);
    assert.equal(look.sendling.worn[8], String(wid(7)), "within the debounce, not the 30 s cache");
    // Send ID 8 adopts a Sendling and plays it
    w.chain.st.boxes.set(String(sid(2)), { status: 4 });
    w.chain.st.info.set(String(sid(2)), { name: "Sendling #2", level: 1n, tint: 12, traits: [1n, 2n, 3n, 4n, 99n, 0n] });
    w.chain.st.active.set(8, sid(2));
    await w.k.onLog(null, { name: "SendlingActiveSet", args: { account: 8n, id: sid(2) } });
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(a.ws.last("look").sendling, { id: String(sid(2)), name: "Sendling #2", level: 1, tint: 12, eyeShape: 99, eyeColour: 0, worn: Array(16).fill("0"), element: 2, gear: 0, style: 0 });
    // an unrelated event re-reads nothing
    const views = w.chain.st.views;
    await w.k.onLog(null, { name: "WardrobeEquipped", args: { sendlingId: sid(99), slot: 1, ledgerId: wid(1) } });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(w.chain.st.views, views);
    // Bubbles is sold: a ledger Transfer of its id; Send ID 7 no longer plays it
    w.chain.st.active.delete(7);
    a.ws.clear();
    b.ws.clear();
    await w.k.onLog(null, { name: "Transfer", args: { caller: "0x1", sender: "0x2", receiver: "0x3", id: sid(1), amount: 1n } });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(b.ws.last("look").sendling, null);
  } finally {
    w.done();
  }
});

test("looks: a skill-tree pick re-sends the look with its element gear (the highest tier picked and its branch)", async () => {
  const w = lookSetup();
  try {
    await w.k.modules();
    const a = await w.join(7);
    const b = await w.join(8);
    b.ws.clear();
    const picked = Array(9).fill(false);
    const branch = Array(9).fill(0);
    picked[0] = picked[2] = true;
    branch[2] = 1;
    w.chain.st.elements = new Map([[String(sid(1)), { element: 0, picked, branch }]]);
    await w.k.onLog(null, { name: "SendlingElementPicked", args: { id: sid(1), element: 0, tier: 3, branch: 1 } });
    await new Promise((r) => setTimeout(r, 400));
    const look = b.ws.last("look");
    assert.equal(look.id, a.pl.id);
    assert.deepEqual([look.sendling.element, look.sendling.gear, look.sendling.style], [0, 3, 1], "Fire, tier 3, its second branch");
    // a world without the elements module: no element, the plain look
    w.clock.advance(LOOK_TTL + 61_000);
    w.chain.has = (fn) => fn !== "sendlingElementOf";
    w.k.forget?.(7);
    assert.deepEqual(await w.k.lookOf(7), { ...BUBBLES, element: null, gear: 0, style: 0 });
  } finally {
    w.done();
  }
});

test("looks: cached for LOOK_TTL; without the wardrobe nothing is worn; without the sendling module every card is null", async () => {
  const w = lookSetup();
  try {
    assert.deepEqual(await w.k.lookOf(7), BUBBLES);
    const views = w.chain.st.views;
    assert.deepEqual(await w.k.lookOf(7), BUBBLES);
    assert.equal(w.chain.st.views, views, "cached");
    w.clock.advance(LOOK_TTL + 61_000);
    w.chain.has = (fn) => fn !== "wardrobeWornOf";
    assert.deepEqual((await w.k.lookOf(7)).worn, Array(16).fill("0"));
    w.clock.advance(LOOK_TTL + 61_000);
    w.chain.st.deployed = false;
    assert.equal(await w.k.lookOf(7), null);
  } finally {
    w.done();
  }
});

test("route: GET /api/rh/meta/sendlings says which modules are here, what the keeper does, and your card's Sendling", async () => {
  const w = lookSetup();
  try {
    const m = { sendlings: w.k, limit: rateLimiter(w.clock) };
    const call = async (who) => {
      let out;
      const res = { writeHead: (status) => (out = { status }), end: (text) => (out.body = JSON.parse(text)) };
      await sendlingsRoute(m, { method: "GET" }, res, new URL("http://x/api/rh/meta/sendlings"), who);
      return out;
    };
    const me = await call({ account: 7 });
    assert.equal(me.status, 200);
    assert.equal(me.body.ready, true);
    assert.deepEqual(Object.keys(me.body.modules).sort(), ["dayCare", "offers", "prizeDraw", "rally", "rental", "sendling", "sendlingElementSets", "sendlingElements", "sendlingPlay", "sendlingPocket", "wardrobe", "workshop"]);
    assert.deepEqual(me.body.me.sendling, BUBBLES);
    assert.deepEqual(me.body.keeper.open, { box: 0, egg: 0, draw: 0, care: 0 });
    const guest = await call({ account: 0 });
    assert.equal(guest.body.me, undefined);
    assert.equal(await sendlingsRoute(m, { method: "GET" }, {}, new URL("http://x/api/rh/meta/party"), { account: 0 }), false);
  } finally {
    w.done();
  }
});

// T10 of the a00ccec check (the owner's decision 4): a nudge is the operator's transaction, so it is spent like a settle
// (purse.mjs NUDGE_FN): below SETTLE_FLOOR the reserve is Rocket Run's reveals', and a nudge for a settle that would be
// refused there anyway is never sent, on a parent-chain clock (Robinhood Chain) or the practice chain's.
test("keeper (round 4, T10): with the operator down to the reveals' reserve, no nudge goes out for a waiting roll, on a parent-chain clock or a height clock; once topped up it does", async () => {
  const asked = [];
  const w = setup({ parent: true, reconcileMs: 3600_000 });
  try {
    w.chain.st.allows = (fn) => (asked.push(fn), false); // the purse: under SETTLE_FLOOR
    await w.k.onLog(null, w.chain.open(1)); // commit 500; then nobody sends anything
    w.clock.advance(30_000);
    w.chain.parentTicks(2); // the parent is at 502: the roll waits for a block nobody makes
    let r = await w.k.tick();
    assert.equal(r.nudged, false);
    assert.deepEqual(fns(w.chain), [], "nothing sent: the nudge would spend the reserve for a settle the purse refuses");
    assert.deepEqual(asked, [NUDGE_FN], "the purse was asked, as for a settle");
    assert.equal(w.k.status().sendsToday, 0, "no budget taken");
    assert.match(w.k.status().lastError.why, /reserve kept for Rocket Run's reveals/);
    assert.ok(w.logs.some((l) => /sendlings keeper: the operator is down to the reserve/.test(l)), w.logs.join("\n"));
    // topped up: the next nudge goes, then the settle
    w.chain.st.allows = null;
    w.clock.advance(31_000);
    r = await w.k.tick();
    assert.equal(r.nudged, true);
    await w.k.tick();
    assert.deepEqual(fns(w.chain), ["nudge", "sendlingSettle"]);
  } finally {
    w.done();
  }
  // a height clock (no parent): the one more block a roll waits for
  const v = setup();
  try {
    v.chain.st.allows = () => false;
    await v.k.onLog(null, v.chain.open(2));
    v.clock.advance(1000);
    const r = await v.k.tick();
    assert.equal(r.nudged, false);
    assert.deepEqual(fns(v.chain), []);
  } finally {
    v.done();
  }
});

// T9 of the a00ccec check: refreshModules (server.mjs, after PRACTICE_UPGRADE cut the group in) must read the loupe
// again. The keeper's first pass runs during the upgrade, and the chain's deployed() cached each probe's "not cut" for
// a minute, so the refreshed read still saw nothing and the keeper cached that for five minutes more.
test("keeper (round 4, T9): after a first pass saw no Sendlings modules, the cut and refreshModules make the next pass see them at once", async () => {
  const clock = clockAt();
  const s = store(clock);
  let cut = false;
  const D = "0x00000000000000000000000000000000000d1a30";
  const loupe = [];
  const abi = fixedAbi(["function facetAddress(bytes4 selector) view returns (address)", ...Object.values(MODULE_PROBES).map((fn) => `function ${fn}(uint256 a)`)]);
  const adapter = {
    net: "local",
    world: async () => ({ diamond: D, startBlock: 0 }),
    address: () => null,
    rpc: async (method, params) => {
      if (method !== "eth_call") throw new Error(`no ${method} here`);
      loupe.push(params[0].data);
      return "0x" + (cut ? "00".repeat(31) + "fa" : "00".repeat(32)); // facetAddress: a facet once the upgrade cut it in
    },
  };
  const k = createSendlings({ db: s.db, chain: rhChain(adapter, abi), clock, log: () => {} });
  try {
    assert.equal((await k.modules()).sendling, false, "the first pass, while the upgrade still runs");
    cut = true; // the upgrade cuts the group in, a few seconds later
    clock.advance(3_000);
    k.refreshModules(); // server.mjs, once upgradePractice() returns
    const before = loupe.length;
    const m = await k.modules();
    assert.equal(m.sendling, true, "the next pass sees the cut at once, not five minutes later");
    assert.equal(m.workshop, true);
    assert.equal(loupe.length - before, Object.keys(MODULE_PROBES).length, "every probe asked the loupe again");
    await k.tick();
    assert.equal(k.status().modules.sendling, true);
    assert.equal(k.ready, true);
  } finally {
    k.stop();
    s.close();
  }
});
