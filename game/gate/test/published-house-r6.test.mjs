// V25 (round 6): the owner's unmark on Send Power's Owner's desk (rhSetHouse(ids, false)) didn't stick. At the server's
// next start (gate/owner.mjs setUp -> publishedIds) or the next PRACTICE_UPGRADE, published.mjs inspect() found the
// published account's own Send ID unmarked and mark() sent rhSetHouse(ids, true) again from the owner's wallet; and
// world.json `published.house`, the page's list, kept hiding it meanwhile. Now the chain's RhHouseSet events say which
// marks the owner took off: mark() leaves those, and the record lists them (`houseOff`, and `houseOn` for any other Send
// ID the owner marked), so the page's lists follow the chain. On a small model of the diamond's marks and their events;
// the real world's run is test/published-accounts.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Interface } from "ethers";
import { createPublished, publishedRecord } from "../../published.mjs";
import { RH_FLAG_HOUSE, houseOf, players, withMarks } from "../../public/js/house.js";

const TUPLE = "tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn)";
const I = new Interface([
  "function rhAccountOf(address wallet) view returns (uint256)",
  `function rhAccount(uint256 id) view returns (${TUPLE})`,
  "function rhSetHouse(uint256[] accounts, bool house)",
  "function facetAddress(bytes4 selector) view returns (address)",
  "function owner() view returns (address)",
  "event RhHouseSet(uint256 indexed account, bool house)",
  "event RhAccountCreated(uint256 indexed account, uint8 kind, address indexed wallet, address indexed by)",
]);
const ACCOUNTS = Array.from({ length: 8 }, (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"));
const OWNER = "0x" + "e".repeat(40);
const VISITOR = "0x" + "a1".repeat(20);
const DIAMOND = "0x" + "d".repeat(40);
const ZERO = "0x" + "0".repeat(40);

/** Published accounts #1-#7 each in a Send ID of its own (2..8), the deployer #0 in #10, @send #1 the owner's, a visitor's #9. */
function model() {
  const ids = new Map([...ACCOUNTS.slice(1).map((w, k) => [w, k + 2]), [ACCOUNTS[0], 10]]);
  const accts = new Map([[1, { wallets: [OWNER], handle: "send", flags: 3 }], [9, { wallets: [VISITOR], handle: "vee", flags: 3 }], ...[...ids].map(([w, id]) => [id, { wallets: [w], handle: "", flags: 3 }])]);
  const logs = [];
  const sent = [];
  const exec = (from, data) => {
    const { name, args } = I.parseTransaction({ data });
    if (name !== "rhSetHouse") throw new Error(`model can't send ${name}`);
    if (from !== OWNER) throw new Error("execution reverted: NotContractOwner");
    const out = [];
    for (const id of args[0]) {
      const a = accts.get(Number(id));
      a.flags = args[1] ? a.flags | RH_FLAG_HOUSE : a.flags & ~RH_FLAG_HOUSE;
      out.push(I.encodeEventLog("RhHouseSet", [id, args[1]]));
    }
    return { name, from, ids: args[0].map(Number), house: args[1], logs: out };
  };
  const rpc = async (method, params) => {
    const [tx] = params;
    if (method === "eth_call") {
      const { name, args } = I.parseTransaction({ data: tx.data });
      if (name === "rhAccountOf") return I.encodeFunctionResult(name, [ids.get(args[0].toLowerCase()) ?? 0]);
      if (name === "rhAccount") {
        const id = Number(args[0]);
        const a = accts.get(id);
        return I.encodeFunctionResult(name, [[id, 1, 0, a.flags, a.handle, a.wallets[0], a.wallets, a.wallets.map(() => 0), 0, false, ZERO, "0x" + "0".repeat(64), 0, 0, false, true]]);
      }
      if (name === "facetAddress") return I.encodeFunctionResult(name, [DIAMOND]);
      if (name === "owner") return I.encodeFunctionResult(name, [OWNER]);
      throw new Error(`model has no ${name}`);
    }
    if (method === "eth_estimateGas") return "0x5208";
    if (method === "eth_getTransactionReceipt") return { status: "0x1" };
    if (method === "eth_getLogs") {
      // round 7 (S2): who founded a Send ID (its RhAccountCreated): each here by its first wallet
      if (tx.topics[0] === I.getEvent("RhAccountCreated").topicHash) {
        const a = accts.get(Number(BigInt(tx.topics[1])));
        return a ? [{ address: DIAMOND, ...I.encodeEventLog("RhAccountCreated", [BigInt(tx.topics[1]), 1, a.wallets[0], a.wallets[0]]) }] : [];
      }
      assert.equal(tx.topics[0], I.getEvent("RhHouseSet").topicHash);
      return logs.map((l) => ({ address: DIAMOND, ...l }));
    }
    throw new Error(`model has no ${method}`);
  };
  /** A transaction: the server's (through `send`) or the owner's own from the Owner's desk. */
  const send = async (tx) => {
    const r = exec(tx.from, tx.data);
    sent.push(r);
    logs.push(...r.logs);
    return "0x" + "1".repeat(64);
  };
  const desk = (list, house) => send({ from: OWNER, data: I.encodeFunctionData("rhSetHouse", [list.map(BigInt), house]) });
  return { rpc, send, sent, desk, accts };
}

test("V25: the owner's unmark holds: the next pass (a server start, PRACTICE_UPGRADE) never marks it again, and the record lists it as the owner left it", async () => {
  const m = model();
  const lines = [];
  const pub = createPublished({ rpc: m.rpc, send: m.send, diamond: DIAMOND, accounts: ACCOUNTS, log: (l) => lines.push(l) });
  // the step marks the house: the cast's Send IDs 2..8
  assert.deepEqual(await pub.mark(), [10, 2, 3, 4, 5, 6, 7, 8]);
  // the owner takes #4's mark off on the Owner's desk, and marks the visitor's #9 as the house's
  await m.desk([4], false);
  await m.desk([9], true);
  assert.equal(m.accts.get(4).flags & RH_FLAG_HOUSE, 0);
  // the next start: nothing is sent; #4 stays unmarked, and the log says why
  const sends = m.sent.length;
  const again = await pub.run();
  assert.deepEqual(again.marked, []);
  assert.equal(m.sent.length, sends, "no rhSetHouse(ids, true) for the owner's unmark");
  assert.equal(m.accts.get(4).flags & RH_FLAG_HOUSE, 0);
  assert.ok(lines.some((l) => /house Send IDs #4 stay unmarked: the diamond's owner took their mark off/.test(l)), lines.join("\n"));
  assert.deepEqual(await pub.unmarks(), [4]);
  // the record: `house` stays the published accounts' own (the name reconciler's list); the page's `listed` follows the owner
  const rec = publishedRecord((await pub.inspect()).list, "t", await pub.houseMarks());
  assert.deepEqual(rec.house, [2, 3, 4, 5, 6, 7, 8, 10]);
  assert.deepEqual(rec.houseOff, [4]);
  assert.deepEqual(rec.houseOn, [9]);
  const h = houseOf({ published: rec, cast: ACCOUNTS.slice(1, 8) });
  assert.equal(h.house.has(4), true, "still a published account's own Send ID for the reconciler");
  assert.deepEqual([...h.listed].sort((p, q) => p - q), [2, 3, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(players([1, 2, 4, 9, 11], { published: rec }), [1, 4, 11], "the boards list #4 again and leave the owner's #9 out");
  // the owner marks #4 again: an ordinary house Send ID once more
  await m.desk([4], true);
  const rec2 = publishedRecord((await pub.inspect()).list, "t", await pub.houseMarks());
  assert.equal(rec2.houseOff, undefined);
  // with no unmark ever, the record is as before (no new keys)
  const fresh = model();
  const p2 = createPublished({ rpc: fresh.rpc, send: fresh.send, diamond: DIAMOND, accounts: ACCOUNTS });
  await p2.mark();
  assert.deepEqual(Object.keys(publishedRecord((await p2.inspect()).list, "t", await p2.houseMarks())), ["at", "accounts", "house", "notHouse"]);
});

test("V25: the owner's page lists the desk's move at once (withMarks), until the server records it", () => {
  const rec = { at: "t", accounts: {}, house: [2, 3, 4], notHouse: {} };
  const off = withMarks(rec, [3], false);
  assert.notEqual(off, rec, "a new record: houseOf reads it afresh");
  assert.deepEqual(off.houseOff, [3]);
  assert.deepEqual([...houseOf({ published: off }).listed], [2, 4]);
  const on = withMarks(off, [3, 12], true);
  assert.equal(on.houseOff, undefined);
  assert.deepEqual(on.houseOn, [12]);
  assert.deepEqual([...houseOf({ published: on }).listed].sort((p, q) => p - q), [2, 3, 4, 12]);
  assert.deepEqual(withMarks(on, [12], false).houseOn, undefined);
});
