// The practice world's one owner (gate/owner.mjs): @send set up by the server's key, claimed once with the
// code from this machine, and the browser guard. The chain is a small model of the diamond's account rules.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Interface, id as keccak } from "ethers";
import { CAST_HANDLE_WAIT_MS, CLAIM, MACHINE_ONLY_CALLS, createOwner, normalizeCode } from "../owner.mjs";

const I = new Interface([
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function transferOwnership(address newOwner)",
  "function acceptOwnership()",
  "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)",
  "function rhAccountByHandle(string handle) view returns (uint256)",
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
  "function rhIsModerator(address who) view returns (bool)",
  "function rhLinkOffer(address wallet)",
  "function rhLinkAccept(uint256 account)",
  "function rhSetPrimary(address wallet)",
  "function rhUnlinkWallet(address wallet)",
  "function rhSetModerator(address moderator, bool allowed)",
  "function rhHandleStatus(string handle, uint256 asAccount) view returns (uint8)",
]);
const KEY = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
const DIAMOND = "0x0165878a594ca255338adfa4d48449f69242eb8f";
const ME = "0x00000000000000000000000000000000000000a1";
const OTHER = "0x00000000000000000000000000000000000000b2";

/** The diamond's account rules, just enough of them; `failOn` makes one step fail once (a claim cut short). */
function chain() {
  const c = { owner: KEY, pending: null, accounts: new Map(), accountOf: new Map(), handles: new Map(), offers: new Map(), mods: new Set(), sent: [], failOn: null };
  const exec = (from, fn, a) => {
    const need = (ok, why) => {
      if (!ok) throw Object.assign(new Error(`execution reverted: ${why}`), { code: 3 });
    };
    switch (fn) {
      case "rhJoin": {
        need(!c.accountOf.has(from), "wallet taken");
        need(a[0].toLowerCase() !== "send" || from === c.owner, "RhHandleUnavailable");
        const id = c.accounts.size + 1;
        c.accounts.set(id, { primary: from, wallets: [from], handle: a[0] });
        c.accountOf.set(from, id);
        c.handles.set(a[0].toLowerCase(), id);
        return;
      }
      case "rhLinkOffer":
        need(c.accountOf.has(from), "no account");
        need(!c.accountOf.has(a[0].toLowerCase()), "wallet taken");
        c.offers.set(a[0].toLowerCase(), c.accountOf.get(from));
        return;
      case "rhLinkAccept":
        need(c.offers.get(from) === Number(a[0]), "no offer");
        c.offers.delete(from);
        c.accounts.get(Number(a[0])).wallets.push(from);
        c.accountOf.set(from, Number(a[0]));
        return;
      case "rhSetPrimary": {
        const acc = c.accounts.get(c.accountOf.get(from));
        need(acc && acc.primary === from, "RhNotPrimary");
        need(c.accountOf.get(a[0].toLowerCase()) === c.accountOf.get(from), "not linked");
        acc.primary = a[0].toLowerCase();
        return;
      }
      case "rhUnlinkWallet": {
        const id = c.accountOf.get(from);
        const acc = c.accounts.get(id);
        const w = a[0].toLowerCase();
        need(from === acc.wallets[0], "RhWalletTooNew"); // the founding wallet may; one linked today may not
        need(c.accountOf.get(w) === id && w !== acc.primary, "can't unlink");
        acc.wallets = acc.wallets.filter((x) => x !== w);
        c.accountOf.delete(w);
        return;
      }
      case "rhSetModerator":
        need(from === c.owner, "NotContractOwner");
        if (a[1]) c.mods.add(a[0].toLowerCase());
        else c.mods.delete(a[0].toLowerCase());
        return;
      case "transferOwnership":
        need(from === c.owner, "NotContractOwner");
        c.pending = a[0].toLowerCase();
        return;
      case "acceptOwnership":
        need(from === c.pending, "NotPendingOwner");
        c.owner = c.pending;
        c.pending = null;
        return;
    }
    throw new Error(`model has no ${fn}`);
  };
  const run = (tx) => {
    const fn = I.parseTransaction({ data: tx.data }).name;
    const args = I.decodeFunctionData(fn, tx.data);
    exec(tx.from.toLowerCase(), fn, args);
    return fn;
  };
  const snapshot = () => structuredClone({ owner: c.owner, pending: c.pending, accounts: [...c.accounts], accountOf: [...c.accountOf], handles: [...c.handles], offers: [...c.offers], mods: [...c.mods] });
  const restore = (s) => {
    c.owner = s.owner;
    c.pending = s.pending;
    c.accounts = new Map(s.accounts);
    c.accountOf = new Map(s.accountOf);
    c.handles = new Map(s.handles);
    c.offers = new Map(s.offers);
    c.mods = new Set(s.mods);
  };
  const rpc = async (method, params) => {
    if (method === "eth_call") {
      const { name, args } = I.parseTransaction({ data: params[0].data });
      const out = {
        owner: () => [c.owner],
        pendingOwner: () => [c.pending ?? "0x" + "0".repeat(40)],
        rhAccountByHandle: () => [c.handles.get(args[0].toLowerCase()) ?? 0],
        rhAccountOf: () => [c.accountOf.get(args[0].toLowerCase()) ?? 0],
        rhIsModerator: () => [c.mods.has(args[0].toLowerCase())],
        rhHandleStatus: () => [c.handles.has(args[0].toLowerCase()) ? 3 : 0],
        rhAccount: () => {
          const acc = c.accounts.get(Number(args[0]));
          return [[args[0], 1, 0, 3, acc.handle, acc.primary, acc.wallets, acc.wallets.map(() => 0), 0, false, KEY, "0x" + "0".repeat(64), 0, 0, false, true]];
        },
      }[name]();
      return I.encodeFunctionResult(name, out);
    }
    if (method === "eth_estimateGas") {
      const s = snapshot();
      try {
        run(params[0]);
      } finally {
        restore(s);
      }
      return "0x5208";
    }
    if (method === "eth_getTransactionReceipt") return { status: "0x1" };
    throw new Error(`model has no ${method}`);
  };
  const P = {
    rpc,
    accounts: () => [KEY],
    serialized: (fn) => fn(),
    sendTransaction: async (tx) => {
      const fn = I.parseTransaction({ data: tx.data }).name;
      if (c.failOn === fn) {
        c.failOn = null;
        throw new Error("the node went away");
      }
      c.sent.push(run(tx));
      return "0x" + "1".repeat(64);
    },
    world: async () => ({ diamond: DIAMOND }),
    saveDir: () => c.dir,
    saveId: () => "save-1",
  };
  c.dir = mkdtempSync(path.join(os.tmpdir(), "owner-"));
  return { c, P };
}
const codeIn = (dir) => /\n {4}([A-Z0-9-]+)\n/.exec(readFileSync(path.join(dir, "owner", "OWNER-CODE.txt"), "utf8"))[1];

test("owner: the server's key takes @send as Send ID #1 and leaves a one-time code readable only by this account", async () => {
  const { c, P } = chain();
  const o = createOwner({ practice: P });
  assert.deepEqual(await o.ensure(), { sendId: 1 });
  assert.equal(c.handles.get("send"), 1);
  assert.equal(c.accounts.get(1).primary, KEY);
  const file = path.join(c.dir, "owner", "OWNER-CODE.txt");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(path.join(c.dir, "owner")).mode & 0o777, 0o700);
  assert.match(codeIn(c.dir), /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
  const rec = JSON.parse(readFileSync(path.join(c.dir, "owner", "owner.json"), "utf8"));
  assert.ok(!JSON.stringify(rec).includes(normalizeCode(codeIn(c.dir))), "only the code's hash is recorded");
  // once per save: no second @send, no new code
  const before = codeIn(c.dir);
  await o.ensure();
  assert.equal(c.sent.filter((f) => f === "rhJoin").length, 1);
  assert.equal(codeIn(c.dir), before);
});

test("owner: a wrong code is refused; the right one makes the visitor @send, its moderator and the diamond's only owner, once", async () => {
  const { c, P } = chain();
  const o = createOwner({ practice: P });
  await o.ensure();
  const code = codeIn(c.dir);
  await assert.rejects(o.claim({ address: ME }, "ABCDE-FGHJK-MNPQR-STUVW", "ip:a"), (e) => e.status === 403);
  await assert.rejects(o.claim({ address: ME }, "", "ip:a"), (e) => e.status === 403);
  await assert.rejects(o.claim(null, code, "ip:a"), (e) => e.status === 400);
  // typed in lower case with spaces: the same code
  assert.deepEqual(await o.claim({ address: ME }, code.toLowerCase().replace(/-/g, " "), "ip:a"), { sendId: 1, handle: "send" });
  assert.equal(c.owner, ME);
  assert.equal(c.accountOf.get(ME), 1);
  assert.equal(c.accounts.get(1).primary, ME);
  assert.notEqual(c.accountOf.get(KEY), 1, "the server's key is no longer part of @send");
  assert.equal(c.accountOf.get(KEY), 2, "it holds a Send ID of its own (a published key: decision 1(b))");
  assert.equal(c.accounts.get(2).handle, "", "with no @handle");
  assert.ok(c.mods.has(ME));
  assert.equal(existsSync(path.join(c.dir, "owner", "OWNER-CODE.txt")), false, "the code file is gone once used");
  await assert.rejects(o.claim({ address: OTHER }, code, "ip:b"), (e) => e.status === 409);
  assert.equal(c.owner, ME);
});

test("owner: an account that already has its own Send ID can't claim; tries are limited per address", async () => {
  const { c, P } = chain();
  const o = createOwner({ practice: P });
  await o.ensure();
  const code = codeIn(c.dir);
  c.accounts.set(2, { primary: OTHER, wallets: [OTHER], handle: "other" });
  c.accountOf.set(OTHER, 2);
  await assert.rejects(o.claim({ address: OTHER }, code, "ip:c"), (e) => e.status === 409 && /already has its own Send ID/.test(e.message));
  assert.equal(c.owner, KEY);
  for (let i = 0; i < 5; i++) await assert.rejects(o.claim({ address: ME }, "WRONG", "ip:d"), (e) => e.status === 403);
  await assert.rejects(o.claim({ address: ME }, code, "ip:d"), (e) => e.status === 429, "five tries an hour from one address");
  assert.deepEqual(await o.claim({ address: ME }, code, "ip:e"), { sendId: 1, handle: "send" });
});

test("owner: other people's wrong codes never use up the owner's claim; this machine is never limited", async () => {
  const { c, P } = chain();
  const o = createOwner({ practice: P });
  await o.ensure();
  const code = codeIn(c.dir);
  assert.deepEqual([CLAIM.perHour, CLAIM.wrongPerDay], [5, 30]);
  // six addresses use up the day's wrong codes between them (five an hour each): the seventh's wrong code is told to wait
  for (let a = 0; a < 6; a++) for (let i = 0; i < CLAIM.perHour; i++) await assert.rejects(o.claim({ address: OTHER }, "WRONG", `ip:x${a}`), (e) => e.status === 403);
  await assert.rejects(o.claim({ address: OTHER }, "WRONG", "ip:x6"), (e) => e.status === 429 && e.message === CLAIM.wait);
  // this machine: any number of tries, wrong ones said plainly
  for (let i = 0; i < 12; i++) await assert.rejects(o.claim({ address: OTHER }, "WRONG", "ip:home", { local: true }), (e) => e.status === 403);
  assert.equal(c.owner, KEY, "nobody has it yet");
  // the owner, the same day, from an address of their own, types the right code: it goes through
  assert.deepEqual(await o.claim({ address: ME }, code, "ip:owner"), { sendId: 1, handle: "send" });
  assert.equal(c.owner, ME);
});

test("owner: a claim cut short carries on where it stopped", async () => {
  const { c, P } = chain();
  const o = createOwner({ practice: P });
  await o.ensure();
  const code = codeIn(c.dir);
  c.failOn = "acceptOwnership";
  await assert.rejects(o.claim({ address: ME }, code, "ip:f"));
  assert.equal(c.accountOf.get(ME), 1, "linked before the cut");
  assert.equal(c.owner, KEY);
  assert.deepEqual(await o.claim({ address: ME }, code, "ip:f"), { sendId: 1, handle: "send" });
  assert.equal(c.owner, ME);
  assert.equal(c.sent.filter((f) => f === "rhLinkAccept").length, 1, "the link isn't made twice");
  assert.equal(c.sent.filter((f) => f === "transferOwnership").length, 1, "nor the transfer");
});

test("owner: a claim that stopped after the diamond changed hands is finished by the server on its next start", async () => {
  const { c, P } = chain();
  await createOwner({ practice: P }).ensure();
  const code = codeIn(c.dir);
  c.failOn = "rhUnlinkWallet";
  await assert.rejects(createOwner({ practice: P }).claim({ address: ME }, code, "ip:g"));
  assert.equal(c.owner, ME, "the diamond had already moved");
  assert.equal(c.accountOf.get(KEY), 1, "the server's key still in @send");
  // the next start: nothing for the visitor to redo
  await createOwner({ practice: P }).ensure();
  assert.equal(c.accountOf.get(KEY), 2, "out of @send, into a Send ID of its own");
  assert.equal(existsSync(path.join(c.dir, "owner", "OWNER-CODE.txt")), false);
  assert.ok(JSON.parse(readFileSync(path.join(c.dir, "owner", "owner.json"), "utf8")).claimedAt);
});

test("1(b): the server's key leaves @send and takes a Send ID of its own in one turn of the queue; a claim stopped between the two is finished at the next start", async () => {
  const { c, P } = chain();
  // which turn of the queue each step was sent in
  let turn = 0;
  const turns = [];
  const send = P.sendTransaction;
  P.serialized = async (fn) => {
    turn++;
    return fn();
  };
  P.sendTransaction = async (tx) => {
    const h = await send(tx);
    turns.push([I.parseTransaction({ data: tx.data }).name, turn]);
    return h;
  };
  const o = createOwner({ practice: P });
  await o.ensure();
  await o.claim({ address: ME }, codeIn(c.dir), "ip:i");
  const unlink = turns.find(([f]) => f === "rhUnlinkWallet");
  const join = turns.filter(([f]) => f === "rhJoin").at(-1);
  assert.ok(unlink && join, JSON.stringify(turns));
  assert.equal(join[1], unlink[1], "nothing can be mined between them: no visitor's move ever finds the key outside a Send ID");
  assert.equal(c.accountOf.get(KEY), 2);
  // stopped between the two (the node went away on the join): the next start finishes it
  const w = chain();
  await createOwner({ practice: w.P }).ensure();
  w.c.failOn = "rhJoin";
  await assert.rejects(createOwner({ practice: w.P }).claim({ address: ME }, codeIn(w.c.dir), "ip:j"));
  assert.equal(w.c.owner, ME);
  await createOwner({ practice: w.P }).ensure();
  assert.equal(w.c.accountOf.get(KEY), 2);
  assert.ok(JSON.parse(readFileSync(path.join(w.c.dir, "owner", "owner.json"), "utf8")).claimedAt);
});

test("owner: the browser guard knows diamondCut, transferOwnership and renounceOwnership", () => {
  assert.equal(MACHINE_ONLY_CALLS.get("0x1f931c1c"), "replacing the world's code");
  assert.equal(MACHINE_ONLY_CALLS.get("0xf2fde38b"), "giving the world to someone else");
  assert.equal(MACHINE_ONLY_CALLS.get("0x715018a6"), "giving the world up");
  // operators relay for every account: naming one, or widening what is relayable, is the machine's too
  assert.match(MACHINE_ONLY_CALLS.get(keccak("rhSetOperator(address,bool)").slice(0, 10)), /every account/);
  assert.match(MACHINE_ONLY_CALLS.get(keccak("rhSetRelayable(bytes4[],bool)").slice(0, 10)), /for others/);
  assert.equal(MACHINE_ONLY_CALLS.size, 5);
});

test("owner: the claim takes the server key's moderator role back (its key is the practice chain's published test key)", async () => {
  const { c, P } = chain();
  c.mods.add(KEY); // lib/seeds/sendrh.ts: rhSetModerator(deployer, true)
  const o = createOwner({ practice: P });
  await o.ensure();
  await o.claim({ address: ME }, codeIn(c.dir), "ip:h");
  assert.equal(c.mods.has(KEY), false, "revoked");
  assert.ok(c.mods.has(ME), "@send's owner is the moderator now");
  const revokes = c.sent.filter((f) => f === "rhSetModerator");
  assert.equal(revokes.length, 2, "one grant to the owner, one revoke of the key");
});

test("owner: a world claimed before that rule has the server key's moderator role revoked once at the next start, sent by the owner", async () => {
  const { c, P } = chain();
  c.mods.add(KEY);
  const o = createOwner({ practice: P });
  await o.ensure();
  await o.claim({ address: ME }, codeIn(c.dir), "ip:i");
  c.mods.add(KEY); // as a world claimed by the server before the revoke existed was left
  const log = [];
  const sentBefore = c.sent.length;
  const started = createOwner({ practice: P, log: (m) => log.push(m) });
  await started.ensure();
  assert.equal(c.mods.has(KEY), false);
  assert.deepEqual(c.sent.slice(sentBefore), ["rhSetModerator"], "one move, the owner's");
  assert.ok(log.some((m) => /no longer a moderator/.test(m)), "logged");
  assert.equal(c.owner, ME, "the diamond's owner unchanged");
  // idempotent: another start sends nothing
  await createOwner({ practice: P }).ensure();
  assert.equal(c.sent.length, sentBefore + 1);
});

test("owner: an unclaimed world keeps the server key as it is (this machine's own game plays as it always has)", async () => {
  const { c, P } = chain();
  c.mods.add(KEY);
  await createOwner({ practice: P }).ensure();
  await createOwner({ practice: P }).ensure();
  assert.ok(c.mods.has(KEY));
  assert.equal(c.sent.filter((f) => f === "rhSetModerator").length, 0);
});

test("V18: a cast member left waiting on SendRH.com keeps its wait across a restart (the save keeps when it began): past CAST_HANDLE_WAIT_MS it joins with no @handle instead of waiting ten more minutes", async () => {
  const { c, P } = chain();
  const CAST1 = "0x00000000000000000000000000000000000000c1";
  P.accounts = () => [KEY, CAST1]; // the deployer and cast member #1
  let t = 1_800_000_000_000;
  const outage = async () => {
    throw Object.assign(new Error("sendrh.com answered 503"), { outage: true });
  };
  const first = createOwner({ practice: P, clock: () => t, handleGuard: outage, retryMs: 3_600_000 });
  await first.ensure();
  first.stop();
  assert.equal(c.accountOf.get(CAST1), undefined, "it waits for its @Sendy");
  // the server restarts after the wait has run out: it doesn't start it over
  t += CAST_HANDLE_WAIT_MS + 1;
  const again = createOwner({ practice: P, clock: () => t, handleGuard: outage, retryMs: 3_600_000 });
  await again.ensure();
  again.stop();
  const id = c.accountOf.get(CAST1);
  assert.ok(id, "joined, so the world plays on");
  assert.equal(c.accounts.get(id).handle, "", "with no @handle: it takes @Sendy once SendRH.com answers");
  assert.equal(existsSync(path.join(c.dir, "owner", "cast-wait.json")), false, "nothing waits now");
});
