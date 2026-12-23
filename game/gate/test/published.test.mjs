// The practice chain's published accounts each take a Send ID of their own on the public game (game/published.mjs, the
// owner's decision 1(b)): which ones, in what order, with which @handles, on a small model of the diamond's rules. The
// real world's run (and what it changes for the deployer and the operator) is test/published-accounts.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { Interface } from "ethers";
import { CAST_HANDLES, createPublished, publishedRecord } from "../../published.mjs";
import { RH_FLAG_HOUSE, houseOf } from "../../public/js/house.js";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const TUPLE = "tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn)";
const I = new Interface([
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhSetHandle(string handle)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  `function rhAccount(uint256 id) view returns (${TUPLE})`,
  "function rhHandleStatus(string handle, uint256 asAccount) view returns (uint8)",
  "function rhSetHouse(uint256[] accounts, bool house)",
  "function facetAddress(bytes4 selector) view returns (address)",
  "function owner() view returns (address)",
  "event RhAccountCreated(uint256 indexed account, uint8 kind, address indexed wallet, address indexed by)",
]);
const ACCOUNTS = Array.from({ length: 20 }, (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"));
const DIAMOND = "0x" + "d".repeat(40);
const VISITOR = "0x" + "a1".repeat(20);

/**
 * A diamond that knows rhJoin's rules (one Send ID per wallet, one holder per handle), its accounts (wallets, primary,
 * flags), the house mark (rhSetHouse, by the owner; `marks: false`: a world without it) and who owns it. `linked`:
 * published account index -> a visitor's Send ID it was linked into (U12).
 */
function model({ owner = ACCOUNTS[0], have = {}, taken = [], refuse = null, linked = {}, marks = true, named = {} } = {}) {
  const ids = new Map(Object.entries(have).map(([i, id]) => [ACCOUNTS[i], id]));
  const accts = new Map([...ids].map(([w, id]) => [id, { wallets: [w], primary: w, flags: 3, handle: named[ACCOUNTS.indexOf(w)] ?? "" }]));
  for (const [i, id] of Object.entries(linked)) {
    if (!accts.has(id)) accts.set(id, { wallets: [VISITOR], primary: VISITOR, flags: 3, handle: "visitor" });
    accts.get(id).wallets.push(ACCOUNTS[i]);
    ids.set(ACCOUNTS[i], id);
  }
  const handles = new Set([...taken, ...Object.values(named)].map((h) => h.toLowerCase()));
  // who founded each Send ID (its RhAccountCreated wallet): the house rule's S2 half
  const founder = new Map([...accts].map(([id, a]) => [id, a.wallets[0]]));
  let last = Math.max(0, ...ids.values());
  const sent = [];
  const exec = (from, data) => {
    const { name, args } = I.parseTransaction({ data });
    if (name === "rhJoin") {
      const handle = args[0];
      if (ids.has(from)) throw new Error("execution reverted: RhWalletTaken");
      if (handle && handles.has(handle.toLowerCase())) throw new Error("execution reverted: RhHandleTaken");
      if (refuse === from) throw new Error("execution reverted: RhNeedInvite");
      ids.set(from, ++last);
      accts.set(last, { wallets: [from], primary: from, flags: Number(args[1]), handle });
      founder.set(last, from);
      if (handle) handles.add(handle.toLowerCase());
      return { name, from, handle, flags: Number(args[1]), invite: args[2] };
    }
    if (name === "rhSetHandle") {
      const a = accts.get(ids.get(from));
      if (handles.has(args[0].toLowerCase())) throw new Error("execution reverted: RhHandleTaken");
      a.handle = args[0];
      handles.add(args[0].toLowerCase());
      return { name, from, handle: args[0] };
    }
    if (name === "rhSetHouse") {
      if (!marks) throw new Error("execution reverted: FunctionNotFound");
      if (from !== owner.toLowerCase()) throw new Error("execution reverted: NotContractOwner");
      for (const id of args[0]) accts.get(Number(id)).flags |= RH_FLAG_HOUSE;
      return { name, from, ids: args[0].map(Number) };
    }
    throw new Error(`model can't send ${name}`);
  };
  const snapshot = () => ({ ids: new Map(ids), accts: new Map([...accts].map(([k, v]) => [k, { ...v, wallets: [...v.wallets] }])), handles: new Set(handles), last });
  const restore = (k) => {
    ids.clear();
    for (const [a, b] of k.ids) ids.set(a, b);
    accts.clear();
    for (const [a, b] of k.accts) accts.set(a, b);
    handles.clear();
    for (const h of k.handles) handles.add(h);
    last = k.last;
  };
  const rpc = async (method, params) => {
    const [tx] = params;
    if (method === "eth_call") {
      const { name, args } = I.parseTransaction({ data: tx.data });
      if (name === "rhAccountOf") return I.encodeFunctionResult(name, [ids.get(args[0].toLowerCase()) ?? 0]);
      if (name === "rhAccount") {
        const a = accts.get(Number(args[0]));
        return I.encodeFunctionResult(name, [[args[0], 1, 0, a.flags, a.handle, a.primary, a.wallets, a.wallets.map(() => 0), 0, false, ACCOUNTS[0].replace(/./g, (c, k) => (k < 2 ? c : "0")), "0x" + "0".repeat(64), 0, 0, false, true]]);
      }
      if (name === "rhHandleStatus") {
        const holder = [...accts].find(([, a]) => a.handle.toLowerCase() === args[0].toLowerCase())?.[0];
        const taken = holder ? holder !== Number(args[1]) : handles.has(args[0].toLowerCase());
        return I.encodeFunctionResult(name, [taken ? 3 : 0]);
      }
      if (name === "facetAddress") return I.encodeFunctionResult(name, [marks ? DIAMOND : "0x" + "0".repeat(40)]);
      if (name === "owner") return I.encodeFunctionResult(name, [owner]);
    }
    if (method === "eth_estimateGas") {
      const keep = snapshot();
      try {
        exec(tx.from, tx.data);
      } finally {
        restore(keep);
      }
      return "0x5208";
    }
    if (method === "eth_getTransactionReceipt") return { status: "0x1" };
    if (method === "eth_getLogs") {
      const id = Number(BigInt(tx.topics[1]));
      if (!founder.has(id)) return [];
      const w = founder.get(id);
      return [{ address: DIAMOND, ...I.encodeEventLog("RhAccountCreated", [id, 1, w, w]) }];
    }
    throw new Error(`model has no ${method}`);
  };
  const send = async (tx) => {
    sent.push(exec(tx.from, tx.data));
    return "0x" + "1".repeat(64);
  };
  return { rpc, send, sent, ids, accts, founder };
}
const joins = (m) => m.sent.filter((s) => s.name === "rhJoin");

test("1(b): the cast's @handles are the client's own (wall.js and calls.js give the same when they join a cast member)", () => {
  const wall = readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", "wall.js"), "utf8");
  const list = /const CAST_HANDLES = (\[[^\]]+\]);/.exec(wall)?.[1];
  assert.ok(list, "wall.js has CAST_HANDLES");
  assert.deepEqual(JSON.parse(list), CAST_HANDLES);
  const calls = readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", "calls.js"), "utf8");
  const map = /const CAST_HANDLES = (\{[^}]+\});/.exec(calls)?.[1];
  assert.ok(map, "calls.js has CAST_HANDLES");
  for (const [i, h] of Object.entries(eval(`(${map})`))) assert.equal(CAST_HANDLES[Number(i)], h);
});

test("1(b): every published account without a Send ID joins, from its own wallet, the cast with their @handles; those in one are left; the house is marked and recorded", async () => {
  // a new world right after @send's setup: #0 is @send (Send ID 1)
  const m = model({ have: { 0: 1 }, named: { 0: "send" } });
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS, handles: true });
  const before = await pub.inspect();
  assert.deepEqual(before.todo.map((x) => x.index), Array.from({ length: 19 }, (_, i) => i + 1));
  const { joined, skipped, marked } = await pub.run();
  assert.deepEqual(skipped, []);
  assert.deepEqual(joined.map((x) => [x.index, x.id, x.handle]), Array.from({ length: 19 }, (_, k) => [k + 1, k + 2, CAST_HANDLES[k + 1] ?? ""]));
  assert.ok(joins(m).every((s, k) => s.from === ACCOUNTS[k + 1] && s.flags === 3 && s.invite === "0x"), "rhJoin(handle, adult|terms, no invite) from each account itself");
  // the house: every published account's own Send ID, @send (the owner's) never; marked by the owner, once
  assert.deepEqual(marked, Array.from({ length: 19 }, (_, k) => k + 2));
  assert.deepEqual(m.sent.at(-1), { name: "rhSetHouse", from: ACCOUNTS[0], ids: marked });
  // once: a second run finds them all in and marked, and sends nothing
  assert.deepEqual(await pub.run(), { joined: [], skipped: [], marked: [] });
  assert.equal(m.sent.length, 20);
  const rec = publishedRecord((await pub.inspect()).list, "t");
  assert.equal(rec.at, "t");
  assert.deepEqual(Object.values(rec.accounts), Array.from({ length: 20 }, (_, i) => i + 1), "every published account and its Send ID, in order");
  assert.deepEqual(rec.house, marked);
  assert.deepEqual(rec.notHouse, { [ACCOUNTS[0]]: { id: 1, why: "@send (Send ID #1), the owner's" } });
  // the one list the page and the reconciler read: the cast's among the house's
  const h = houseOf({ published: rec, cast: ACCOUNTS.slice(1, 8) });
  assert.deepEqual([...h.cast], [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(h.house.has(1), false);
});

test("1(b): live's shape (claimed, the cast already in): only #0 and #8-19 join, with no @handle; the cast are marked with them; the deployer waits while it still holds an unclaimed world", async () => {
  const cast = { 1: 3, 2: 6, 3: 7, 4: 8, 5: 9, 6: 13, 7: 14 };
  const owner = "0x" + "e".repeat(40);
  const m = model({ owner, have: cast });
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS }); // handles: false (an upgrade)
  const { joined, marked } = await pub.run();
  assert.deepEqual(joined.map((x) => x.index), [0, ...Array.from({ length: 12 }, (_, i) => i + 8)]);
  assert.ok(joined.every((x) => x.handle === ""));
  assert.deepEqual(new Set(marked), new Set([...Object.values(cast), ...joined.map((x) => x.id)]));
  assert.equal(m.sent.at(-1).from, owner, "marked by the diamond's owner");
  // an unclaimed world whose @send isn't set up: the server's key holds the diamond, @send's setup takes #0
  const fresh = model({ owner: ACCOUNTS[0] });
  const p2 = createPublished({ rpc: fresh.rpc, send: fresh.send, diamond: DIAMOND, accounts: ACCOUNTS });
  const look = await p2.inspect();
  assert.equal(look.waitsForSend, true);
  assert.equal(look.todo.some((x) => x.index === 0), false);
  // a world whose RhPointsFacet has no rhSetHouse yet: joins as before, nothing marked
  const old = model({ owner, have: cast, marks: false });
  const r = await createPublished({ rpc: old.rpc, send: old.send, diamond: DIAMOND, accounts: ACCOUNTS }).run();
  assert.equal(r.joined.length, 13);
  assert.deepEqual(r.marked, []);
});

test("1(b), U13: a cast @handle taken on-chain gets the client's fallback (<handle>_NNN); one the SendRH.com name rule keeps for a member is left off (the Send ID still comes); a refused join stops the step", async () => {
  const m = model({ have: { 0: 1 }, taken: ["Rugger"] });
  const guard = async (h) => (h === "Merlina" ? "@Merlina belongs to a SendRH.com account" : null);
  const { joined } = await createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 8), handles: true, handleGuard: guard }).run();
  assert.deepEqual(Object.fromEntries(joined.map((x) => [x.index, x.handle])), { 1: "Sendy", 2: "Rugger_100", 3: "PaperHands", 4: "DiamondDave", 5: "FarmerSend", 6: "", 7: "PepeTheHodler" });
  const r = model({ have: { 0: 1 }, refuse: ACCOUNTS[3] });
  await assert.rejects(createPublished({ rpc: r.rpc, send: r.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 5) }).run(), /published account #3 .* would be refused: execution reverted: RhNeedInvite/);
  assert.deepEqual(joins(r).map((s) => s.from), [ACCOUNTS[1], ACCOUNTS[2]], "nothing refused is mined");
});

test("U13: SendRH.com down: a cast member is skipped this turn (never joined with no @handle), the others join; asked again with it up, it joins with its @handle", async () => {
  let down = true;
  const outage = () => Object.assign(new Error("sendrh.com answered 503"), { outage: true });
  const guard = async () => {
    if (down) throw outage();
    return null;
  };
  const m = model({ have: { 0: 1 } });
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 10), handles: true, handleGuard: guard });
  const a = await pub.run();
  assert.deepEqual(a.skipped.map((x) => [x.index, x.handle]), CAST_HANDLES.slice(1).map((h, k) => [k + 1, h]));
  assert.deepEqual(a.joined.map((x) => [x.index, x.handle]), [[8, ""], [9, ""]], "the others don't wait");
  assert.equal(joins(m).some((s) => ACCOUNTS.slice(1, 8).includes(s.from)), false, "no cast member joined with no @handle");
  // asked before the queue's turn (names), then run with the answers
  down = false;
  const given = await pub.names();
  assert.deepEqual([...given.values()], CAST_HANDLES.slice(1));
  const b = await pub.run({ given });
  assert.deepEqual(b.joined.map((x) => [x.index, x.handle]), CAST_HANDLES.slice(1).map((h, k) => [k + 1, h]));
  assert.deepEqual(b.skipped, []);
  // after the caller's wait (noHandleOnOutage): it joins with none
  const m2 = model({ have: { 0: 1 } });
  down = true;
  const late = await createPublished({ rpc: m2.rpc, send: m2.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 3), handles: true, handleGuard: guard, noHandleOnOutage: true }).run();
  assert.deepEqual(late.joined.map((x) => [x.index, x.handle]), [[1, ""], [2, ""]]);
  // any other error from the guard stops the step
  const m3 = model({ have: { 0: 1 } });
  await assert.rejects(createPublished({ rpc: m3.rpc, send: m3.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 3), handles: true, handleGuard: async () => { throw new Error("boom"); } }).run(), /boom/);
});

test("U13, V17: a cast member that joined with no @handle gets its own once SendRH.com answers it isn't a member's; one someone took first gets the client's fallback (<handle>_NNN, judged by the name rule too); a member's is left", async () => {
  let down = true;
  const guard = async (h) => {
    if (down) throw Object.assign(new Error("down"), { outage: true });
    return h === "Merlina" ? "@Merlina belongs to a SendRH.com account" : null;
  };
  // the cast joined on 43f828f's code during an outage: no @handles; a visitor has since taken @Rugger
  const m = model({ have: { 0: 1, 1: 2, 2: 3, 3: 4, 6: 7 }, named: { 0: "send" }, taken: ["Rugger"] });
  m.accts.set(99, { wallets: [VISITOR], primary: VISITOR, flags: 3, handle: "Rugger" });
  const asked = [];
  const judged = async (h) => (asked.push(h), guard(h));
  const pub2 = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS.slice(0, 8), handles: true, handleGuard: judged });
  const a = await pub2.castHandles();
  assert.deepEqual(a, { set: [], waiting: [1, 2, 3, 6] }, "SendRH.com down: nothing set");
  assert.equal(m.sent.length, 0);
  down = false;
  let inQueue = 0;
  const b = await pub2.castHandles(async (f) => (inQueue++, f()));
  assert.deepEqual(b, { set: [{ index: 1, id: 2, handle: "Sendy" }, { index: 2, id: 3, handle: "Rugger_100" }, { index: 3, id: 4, handle: "PaperHands" }], waiting: [] });
  assert.ok(asked.includes("Rugger_100") && !asked.includes("Rugger"), "the fallback, not the taken name, is what SendRH.com's rule judges");
  assert.equal(inQueue, 3, "each set in one turn of the queue");
  assert.deepEqual(m.sent.map((s) => [s.name, s.from, s.handle]), [["rhSetHandle", ACCOUNTS[1], "Sendy"], ["rhSetHandle", ACCOUNTS[2], "Rugger_100"], ["rhSetHandle", ACCOUNTS[3], "PaperHands"]]);
  assert.deepEqual(await pub2.castHandles(), { set: [], waiting: [] }, "once");
});

test("U12: a published account inside a Send ID that isn't its own is never recorded as done: inspect names it, the record keeps it apart, the house leaves it out", async () => {
  const cast = { 1: 3, 2: 6, 3: 7, 4: 8, 5: 9, 6: 13, 7: 14 };
  const m = model({ owner: "0x" + "e".repeat(40), have: cast, linked: { 8: 20 } });
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS });
  const look = await pub.inspect();
  assert.equal(look.todo.some((x) => x.index === 8), false, "it has a Send ID: nothing joins it");
  assert.deepEqual(look.notHouse.map((x) => [x.index, x.id]), [[8, 20]]);
  assert.match(look.notHouse[0].why, new RegExp(`a wallet of Send ID #20 \\(wallets ${VISITOR}, ${ACCOUNTS[8]}, primary ${VISITOR}\\), not a Send ID of its own`));
  const { marked } = await pub.run();
  assert.equal(marked.includes(20), false, "the visitor's Send ID is never marked");
  const rec = publishedRecord((await pub.inspect()).list, "t");
  assert.deepEqual(rec.notHouse[ACCOUNTS[8]], { id: 20, why: look.notHouse[0].why, warn: true });
  assert.equal(rec.house.includes(20), false);
  assert.equal(rec.accounts[ACCOUNTS[8]], 20);
});

test("S2 (round 7): a visitor's Send ID whittled down to one published wallet, as its primary, is still the visitor's: never the house's, never marked, kept under notHouse", async () => {
  const cast = { 1: 3, 2: 6, 3: 7, 4: 8, 5: 9, 6: 13, 7: 14 };
  const m = model({ owner: "0x" + "e".repeat(40), have: cast, linked: { 19: 20 } });
  // the visitor's Send ID #20 (founded by VISITOR) now holds #19 alone, as its primary (a contract did it in one move)
  const v = m.accts.get(20);
  v.wallets = [ACCOUNTS[19]];
  v.primary = ACCOUNTS[19];
  v.handle = "vee_whittled";
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS });
  const look = await pub.inspect();
  const x19 = look.list.find((x) => x.index === 19);
  assert.equal(x19.house, false, "not the house's: VISITOR founded it");
  assert.match(x19.why, new RegExp(`in Send ID #20, which ${VISITOR} founded`));
  const { marked } = await pub.run();
  assert.equal(marked.includes(20), false, "never marked");
  const rec = publishedRecord((await pub.inspect()).list, "t");
  assert.equal(rec.house.includes(20), false);
  assert.equal(rec.notHouse[ACCOUNTS[19]]?.id, 20);
  // a Send ID the published wallet founded itself stays the house's
  assert.equal(look.list.find((x) => x.index === 1).house, true);
});
