/**
 * The Sendlings group and Bazaar Offers through the server's relay (contracts/sendlings/, contracts/frontier/OFFERS.md):
 *   - the ABI the server reads from the build (abi.mjs ABI_SOURCES) has every function the seeds mark relayable and
 *     every diamond-only hook, and decodes the modules' refusals by name;
 *   - every relayable function round-trips: the page's calldata goes out byte for byte as rhRelay(account, call)
 *     from the operator, the stub diamond runs it as the account, and a module's refusal comes back decoded;
 *   - no diamond-only hook is ever relayed, even when the chain's list marks it (glue NEVER_RELAY), and every
 *     function of those contracts that trusts a self-call is on that list (found the way the security review found
 *     SendRH's: a grep of the facets for the check).
 * The same moves on the real diamond: test/practice-upgrade.ts relays each of them through this relay module.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet, ZeroHash } from "ethers";
import { ABI_SOURCES, FRESH_EVENTS, abiFiles, abiSource, decodeRevert } from "../abi.mjs";
import { EARN_GAS_NEEDED, NEVER_RELAY, NEVER_RELAY_SELECTORS, RELAY_GAS_CAP, relayGasCap } from "../glue.mjs";
import { harness } from "./harness.mjs";
import { OPERATOR_FLOOR, SETTLE_FLOOR } from "../purse.mjs";
import { RELAYABLE as SENDLING } from "../../../lib/seeds/sendling.ts";
import { RELAYABLE as WARDROBE } from "../../../lib/seeds/wardrobe.ts";
import { RELAYABLE as WORKSHOP } from "../../../lib/seeds/workshop.ts";
import { RELAYABLE as PRIZE_DRAW } from "../../../lib/seeds/prizeDraw.ts";
import { RELAYABLE as RALLY } from "../../../lib/seeds/rally.ts";
import { RENTAL_RELAYABLE as RENTAL } from "../../../lib/seeds/rental.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const ARTIFACTS = path.join(ROOT, "artifacts");

/** Every function the seeds mark relayable (Bazaar Offers marks none: every move is a wallet's). */
export const RELAYABLE = [...SENDLING.map(([, fn]) => fn), ...WARDROBE.map(([, fn]) => fn), ...WORKSHOP, ...PRIZE_DRAW, ...RALLY, ...RENTAL];
/**
 * The group's diamond-only hooks, by name: every function ISendlings.sol documents as "Diamond only, never relayable"
 * (read from the interface, so a hook added there is checked here without editing this list).
 */
function hooksOf(src) {
  const out = [];
  for (const m of src.matchAll(/\/\/\/\s*@notice\s+Diamond only, never relayable[\s\S]*?function\s+(\w+)\s*\(/g)) out.push(m[1]);
  return out;
}
const HOOKS = hooksOf(readFileSync(path.join(ROOT, "contracts", "sendlings", "interfaces", "ISendlings.sol"), "utf8"));
const PREFIX = /^(sendling|wardrobe|workshop|prizeDraw|rally|rental|offers)[A-Z]/;

/** The modules' ABIs as the server's ABI source finds them in the build (Sendlings and Offers only). */
function moduleAbi() {
  const files = abiFiles(ARTIFACTS).filter((f) => /[/\\]contracts[/\\](sendlings|frontier)[/\\]/.test(f));
  const items = [];
  for (const f of files) items.push(...(JSON.parse(readFileSync(f, "utf8")).abi ?? []));
  return { files, items };
}

/** A value of the right shape for each parameter, so any function can be encoded. */
function sample(p, who) {
  if (p.baseType === "array") {
    const n = p.arrayLength >= 0 ? p.arrayLength : 1;
    return Array.from({ length: n }, () => sample(p.arrayChildren, who));
  }
  if (p.baseType === "tuple") return p.components.map((c) => sample(c, who));
  if (p.type === "address") return who;
  if (p.type === "bool") return true;
  if (p.type === "string") return "Buddy";
  if (p.type === "bytes") return "0x";
  if (p.type.startsWith("bytes")) return ZeroHash.slice(0, 2 + 2 * Number(p.type.slice(5)));
  return 1n; // uint*, int*
}

test("sendlings relay: the server's ABI has every relayable move and every hook, and reads the modules' refusals", async () => {
  assert.deepEqual(ABI_SOURCES.map(([d]) => d), ["sendrh", "seasons", "party", "sendlings", "frontier", "realm", "citadel", "sports"]);
  const { files } = moduleAbi();
  assert.ok(files.some((f) => f.includes("SendlingFacet.json")), "the build has the sendling module (run a build first)");
  assert.ok(files.some((f) => f.includes("OffersBuyFacet.json")), "and Bazaar Offers");
  assert.deepEqual(files.filter((f) => /[/\\]frontier[/\\]/.test(f) && !/[/\\]frontier[/\\]Offers\w*\.sol[/\\]/.test(f)), [], "no other Send Frontier module");
  const iface = await abiSource({ artifactsDir: ARTIFACTS, checkMs: 0 }).current();
  for (const fn of [...RELAYABLE, ...HOOKS, "sendlingSettle", "workshopCrackSettle", "prizeDrawCommit", "prizeDrawSettle", "sendlingActiveOf", "sendlingInfo", "wardrobeWornOf", "offersPlaceItem", "stakesOpen", "stakesSettle", "stakesSeatOf"]) {
    assert.ok(iface.getFunction(fn), `the server's ABI knows ${fn}`);
  }
  for (const ev of ["SendlingOpened", "SendlingRearmed", "SendlingSettled", "WorkshopCrackCommitted", "WorkshopCrackWon", "PrizeDrawCreated", "PrizeDrawCommitted", "PrizeDrawSettled", "WardrobeEquipped", "SendlingActiveSet", "OffersAccepted"]) {
    assert.ok(iface.getEvent(ev), `and the event ${ev}`);
  }
  // S12: the Sendlings group's and Offers' events are fresh (learnt without a replay), the older modules' never
  const src = abiSource({ artifactsDir: ARTIFACTS, checkMs: 0 });
  await src.current();
  const fresh = new Set(src.fresh());
  for (const ev of ["SendlingOpened", "WardrobeEquipped", "RallyDropped", "OffersAccepted"]) assert.ok(fresh.has(iface.getEvent(ev).topicHash), `${ev} is fresh`);
  const older = [];
  iface.forEachEvent((e) => /^(Rh|Season|Party)/.test(e.name) && older.push(e));
  assert.ok(older.length > 50, "the older modules' events are in the ABI");
  const late = new Set(FRESH_EVENTS.map((sig) => iface.getEvent(sig)?.topicHash));
  for (const e of older) {
    if (late.has(e.topicHash)) continue;
    assert.ok(!fresh.has(e.topicHash), `${e.name} is an older module's: a new one of those still reads every block again`);
  }
  // round 5 (the rehearsal's cursor reset): an event a release adds to an older module together with its only emitter
  // (RhHouseSet, from rhSetHouse in the replaced RhPointsFacet) is learnt as fresh, so the upgrade never resets the cursor
  for (const sig of FRESH_EVENTS) {
    const e = iface.getEvent(sig);
    assert.ok(e, `FRESH_EVENTS lists ${sig}, an event the build declares`);
    assert.ok(fresh.has(e.topicHash), `${sig} is fresh`);
  }
  assert.ok(fresh.has(iface.getEvent("RhHouseSet").topicHash), "RhHouseSet is fresh");
  // Season Hall's own calendar keeps its names (the Rally declares the same signature through an interface)
  assert.equal(iface.getFunction("seasonNow").outputs.length, 4);
  // a module's refusal comes back by name
  const id = 7n;
  const d = decodeRevert(iface, iface.encodeErrorResult("SendlingBadStatus", [id, 1, 3]));
  assert.equal(d.name, "SendlingBadStatus");
  assert.equal(d.args.id ?? d.args[0], "7");
  // the hooks as ISendlings.sol documents them (R27: the Rally's two among them)
  assert.deepEqual(HOOKS, ["sendlingGrantXp", "sendlingSetRenter", "sendlingFuelCredit", "sendlingFuelCreditEarned", "sendlingFuelPay", "wardrobeMintFor", "wardrobeReleaseAll", "rallyOutfitChanged", "rallySentOff", "prizeDrawEarn"]);
  // the seeds' lists and the hooks never meet
  assert.equal(RELAYABLE.length, 33); // + wardrobeTakeFreeLoan, workshopWithdraw, rallyDropSentOff, rentalSetAutoRelist (the 78d93b3 audit)
  for (const fn of HOOKS) assert.ok(!RELAYABLE.includes(fn), `${fn} is never marked relayable`);
  for (const sig of NEVER_RELAY) assert.ok(!RELAYABLE.includes(sig.split("(")[0]), `${sig} is never marked relayable`);
  // every hook's selector is on the relay's own list
  for (const fn of HOOKS) assert.ok(NEVER_RELAY_SELECTORS.has(iface.getFunction(fn).selector), `${fn} is on NEVER_RELAY by its real signature`);
});

test("sendlings relay: every relayable move round-trips, byte for byte, as the account", async () => {
  const { items } = moduleAbi();
  const ran = [];
  const refuse = new Set(["sendlingAdopt"]); // one move the stub diamond refuses, to see a module's refusal come back
  const h = await harness({
    extraAbi: items,
    extra: (t, ctx) => {
      if (!PREFIX.test(t.name)) return undefined;
      if (refuse.has(t.name)) ctx.revert("SendlingBadStatus", [t.args[0], 1, 3]);
      if (ctx.write) ran.push({ fn: t.name, account: ctx.relayed });
      return [];
    },
  });
  try {
    const w = Wallet.createRandom();
    const account = h.stub.signUp(w.address, "sendlingfan");
    const c = h.client();
    await h.walletSignIn(c, w);
    for (const fn of RELAYABLE) h.stub.st.relayable.add(h.stub.iface.getFunction(fn).selector); // what the seeds mark
    for (const fn of RELAYABLE) {
      const f = h.stub.iface.getFunction(fn);
      const data = h.stub.iface.encodeFunctionData(f, f.inputs.map((p) => sample(p, w.address)));
      const before = h.stub.st.broadcast.length;
      const r = await c.post("/api/rh/relay", { data });
      if (refuse.has(fn)) {
        assert.equal(r.status, 422, fn);
        assert.equal(r.body.refusal.name, "SendlingBadStatus", "the module's own error, by name");
        assert.equal(h.stub.st.broadcast.length, before, "a refusal is never broadcast");
        continue;
      }
      assert.equal(r.status, 200, `${fn}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.fn, fn, "the server names the move");
      const sent = h.stub.st.broadcast.at(-1);
      assert.equal(sent.from.toLowerCase(), h.stub.operator.toLowerCase(), "sent by the operator");
      const outer = h.stub.iface.parseTransaction({ data: sent.data });
      assert.equal(outer.name, "rhRelay");
      assert.equal(Number(outer.args[0]), account);
      assert.equal(outer.args[1].toLowerCase(), data.toLowerCase(), "the page's calldata, untouched");
      assert.deepEqual(ran.at(-1), { fn, account }, `${fn} ran on the diamond as Send ID #${account}`);
    }
    assert.equal(ran.length, RELAYABLE.length - refuse.size);
    assert.equal(h.n.relay.usage(account).count, RELAYABLE.length - refuse.size, "each counted against the account's day");
    // a move of the group may estimate past the relay's usual cap (its self-calls want their allowance first): a
    // starter claim estimates about 3.5M; the usual cap still holds for everything else
    assert.equal(EARN_GAS_NEEDED, 3_057_619n, "LibSendPower.EARN_GAS_NEEDED");
    const cap = relayGasCap("sendlingClaimStarter");
    assert.equal(cap, EARN_GAS_NEEDED + 2_000_000n);
    assert.equal(relayGasCap("rhSocialPost"), RELAY_GAS_CAP, "the usual cap for everything else");
    // the estimate holds the allowance; the receipt says what it burned, and that is what the day's budget counts
    const orig = h.stub.adapter.rpc;
    h.stub.adapter.rpc = async (m, p) => {
      if (m === "eth_estimateGas") return await orig(m, p), "0x" + 3_600_000n.toString(16);
      const r = await orig(m, p);
      return m === "eth_getTransactionReceipt" && r ? { ...r, gasUsed: "0x" + 420_000n.toString(16) } : r;
    };
    const gasBefore = BigInt(h.n.relay.usage(account).gas);
    const big = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingClaimStarter", []) });
    assert.equal(big.status, 200, JSON.stringify(big.body));
    assert.equal(big.body.gas, "3600000");
    for (let i = 0; i < 50 && BigInt(h.n.relay.usage(account).gas) - gasBefore !== 420_000n; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(BigInt(h.n.relay.usage(account).gas) - gasBefore, 420_000n, "counted at the receipt's gas, not the estimate");
    h.stub.adapter.rpc = async (m, p) => (m === "eth_estimateGas" ? (await orig(m, p), "0x" + (cap + 1n).toString(16)) : orig(m, p));
    const over = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingClaimStarter", []) });
    assert.equal(over.status, 422);
    assert.equal(over.body.gasCap, cap.toString());
    h.stub.adapter.rpc = orig;
  } finally {
    await h.close();
  }
});

test("sendlings relay (#4): under the operator's floor a roll's settle still goes out, a player's relayed one and the keeper's own; everything else waits", async () => {
  const { items } = moduleAbi();
  const ran = [];
  const anyone = Wallet.createRandom().address;
  const h = await harness({ extraAbi: items, extra: (t, ctx) => (PREFIX.test(t.name) ? (ctx.write && ran.push({ fn: t.name, account: ctx.relayed ?? null }), t.fragment.outputs.map((p) => sample(p, anyone))) : undefined) });
  try {
    const w = Wallet.createRandom();
    const account = h.stub.signUp(w.address, "lowpurse");
    const c = h.client();
    await h.walletSignIn(c, w);
    for (const fn of ["sendlingSettle", "sendlingPat"]) h.stub.st.relayable.add(h.stub.iface.getFunction(fn).selector);
    h.stub.st.balance = OPERATOR_FLOOR.local - 1n; // the operator ran low
    h.advance(31_000); // past the purse's balance cache
    // an email player's own settle (they have no wallet to sign it): relayed, floor or not
    const settle = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingSettle", [7n]) });
    assert.equal(settle.status, 200, JSON.stringify(settle.body));
    assert.deepEqual(ran.at(-1), { fn: "sendlingSettle", account });
    // any other relay waits for the top-up
    const sent = h.stub.st.broadcast.length;
    const pat = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingPat", [7n]) });
    assert.equal(pat.status, 503);
    assert.match(pat.body.error, /low on test ETH/);
    assert.equal(h.stub.st.broadcast.length, sent, "nothing sent");
    // the keeper's own sends (chain.send as the operator): its settles go out, a draw's commit waits
    for (const fn of ["sendlingSettle", "workshopCrackSettle", "prizeDrawSettle"]) {
      await h.n.chain.send(fn, [1n]);
      assert.equal(ran.at(-1).fn, fn, `${fn} went out under the floor`);
    }
    await assert.rejects(h.n.chain.send("prizeDrawCommit", [1n]), (e) => e.status === 503);
    // R15: a relay LABELLED as a settle can't smuggle another call under the floor: the guard decodes rhRelay's inner
    // calldata and never trusts the label (a mislabelled pat waits; a settle labelled as anything still goes)
    const smuggled = h.stub.iface.encodeFunctionData("rhRelay", [account, h.stub.iface.encodeFunctionData("sendlingPat", [7n])]);
    for (const label of ["sendlingSettle", "workshopCrackSettle", "prizeDrawSettle", "rhRocketReveal", "sendlingPat", undefined]) {
      const before = h.stub.st.broadcast.length;
      await assert.rejects(h.n.chain.sendData(smuggled, "operator", label), (e) => e.status === 503, `labelled ${label}`);
      assert.equal(h.stub.st.broadcast.length, before, `labelled ${label}: nothing sent`);
    }
    assert.equal(h.n.chain.guardName(smuggled, "sendlingSettle"), "sendlingPat", "guarded as what it carries");
    const settleInside = h.stub.iface.encodeFunctionData("rhRelay", [account, h.stub.iface.encodeFunctionData("sendlingSettle", [7n])]);
    await h.n.chain.sendData(settleInside, "operator", "sendlingPat");
    assert.deepEqual(ran.at(-1), { fn: "sendlingSettle", account }, "a relayed settle goes out under the floor whatever it is labelled");
    // a direct call labelled as a settle is guarded as itself too
    await assert.rejects(h.n.chain.sendData(h.stub.iface.encodeFunctionData("prizeDrawCommit", [1n]), "operator", "prizeDrawSettle"), (e) => e.status === 503);
  } finally {
    await h.close();
  }
});

test("sendlings relay (R42): settles spend under the floor only down to SETTLE_FLOOR; what is left is Rocket Run's reveals' alone", async () => {
  const { items } = moduleAbi();
  const ran = [];
  const anyone = Wallet.createRandom().address;
  const h = await harness({ extraAbi: items, extra: (t, ctx) => (PREFIX.test(t.name) ? (ctx.write && ran.push({ fn: t.name, account: ctx.relayed ?? null }), t.fragment.outputs.map((p) => sample(p, anyone))) : undefined) });
  try {
    assert.equal(SETTLE_FLOOR.local, OPERATOR_FLOOR.local / 2n, "half the floor");
    assert.equal(SETTLE_FLOOR.testnet, OPERATOR_FLOOR.testnet / 2n);
    const w = Wallet.createRandom();
    const account = h.stub.signUp(w.address, "reserve");
    const c = h.client();
    await h.walletSignIn(c, w);
    h.stub.st.relayable.add(h.stub.iface.getFunction("sendlingSettle").selector);
    // between the floor and SETTLE_FLOOR: settles still go (the keeper's and a relayed one), and the log asks for a top-up
    h.stub.st.balance = SETTLE_FLOOR.local + 1n;
    h.advance(31_000);
    await h.n.chain.send("workshopCrackSettle", [1n]);
    assert.equal(ran.at(-1).fn, "workshopCrackSettle");
    assert.equal((await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingSettle", [7n]) })).status, 200);
    assert.ok(h.logs.some((l) => /^WARNING: SendRH: the operator is under its floor .*the Sendlings' settles are spending it/.test(l)), h.logs.join("\n"));
    // under SETTLE_FLOOR: the reserve is the reveals'; no settle spends it, however many are due
    h.stub.st.balance = SETTLE_FLOOR.local - 1n;
    h.advance(31_000);
    const sent = h.stub.st.broadcast.length;
    for (const fn of ["sendlingSettle", "workshopCrackSettle", "prizeDrawSettle"]) {
      await assert.rejects(h.n.chain.send(fn, [1n]), (e) => e.status === 503 && /kept for Rocket Run's reveals/.test(e.message), fn);
    }
    const relayed = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("sendlingSettle", [7n]) });
    assert.equal(relayed.status, 503, JSON.stringify(relayed.body));
    assert.match(relayed.body.error, /rolls wait to be settled/);
    assert.equal(h.n.relay.usage(account).count, 1, "the refused relay reserved nothing");
    // a relay labelled as a reveal that carries a settle is a settle: it waits too
    const inner = h.stub.iface.encodeFunctionData("rhRelay", [account, h.stub.iface.encodeFunctionData("sendlingSettle", [7n])]);
    await assert.rejects(h.n.chain.sendData(inner, "operator", "rhRocketReveal"), (e) => e.status === 503);
    assert.equal(h.stub.st.broadcast.length, sent, "nothing sent");
    assert.ok(h.logs.some((l) => /^WARNING: SendRH: the operator is under half its floor/.test(l)), h.logs.join("\n"));
    // Rocket Run's own go out at any balance (the purse's rule; the stub refuses the reveal itself, after the purse let it by)
    for (const fn of ["rhRocketReveal", "rhRocketCommit", "rhRocketClaim"]) assert.equal(await h.n.purse.allows(fn), true, fn);
    assert.equal(await h.n.purse.allows("sendlingSettle"), false);
    assert.equal(h.n.purse.status().settleFloor, SETTLE_FLOOR.local.toString());
  } finally {
    await h.close();
  }
});

test("sendlings relay: a diamond-only hook is refused even when the chain lists it, and nothing is estimated", async () => {
  const { items } = moduleAbi();
  const ran = [];
  const h = await harness({ extraAbi: items, extra: (t, ctx) => (PREFIX.test(t.name) ? (ctx.write && ran.push(t.name), []) : undefined) });
  try {
    const w = Wallet.createRandom();
    h.stub.signUp(w.address, "hooky");
    const c = h.client();
    await h.walletSignIn(c, w);
    for (const fn of HOOKS) {
      const f = h.stub.iface.getFunction(fn);
      h.stub.st.relayable.add(f.selector); // the owner's mistake: marked relayable on the chain
      const before = { sent: h.stub.st.broadcast.length, est: h.stub.st.estimates };
      const r = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData(f, f.inputs.map((p) => sample(p, w.address))) });
      assert.equal(r.status, 403, fn);
      assert.equal(r.body.diamondOnly, true);
      assert.match(r.body.error, new RegExp(`${fn} is the diamond's own hook`));
      assert.equal(h.stub.st.broadcast.length, before.sent, `${fn}: nothing sent`);
      assert.equal(h.stub.st.estimates, before.est, `${fn}: not even a preflight`);
    }
    assert.deepEqual(ran, []);
  } finally {
    await h.close();
  }
});

test("relay (round 5): the name clear (rhAdminClearHandles) is never relayed, even when the chain lists it, and nothing is estimated", async () => {
  const CLEAR = ["function rhAdminClearHandles(uint256[] ids, bytes32[] keys) returns (uint256)"];
  const h = await harness({ extraAbi: CLEAR, extra: (t) => (t.name === "rhAdminClearHandles" ? [0n] : undefined) });
  try {
    const w = Wallet.createRandom();
    h.stub.signUp(w.address, "clearer");
    const c = h.client();
    await h.walletSignIn(c, w);
    const f = h.stub.iface.getFunction("rhAdminClearHandles");
    assert.ok(NEVER_RELAY_SELECTORS.has(f.selector), "on NEVER_RELAY by its real signature");
    h.stub.st.relayable.add(f.selector); // marked on the chain (the contract refuses the mark: LibRhAccounts.diamondOnly)
    const before = { sent: h.stub.st.broadcast.length, est: h.stub.st.estimates };
    const r = await c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData(f, [[1n], [ZeroHash]]) });
    assert.equal(r.status, 403);
    assert.equal(r.body.diamondOnly, true);
    assert.match(r.body.error, /^rhAdminClearHandles is a moderator's, the owner's or the game operator's own move: it is never relayed/);
    assert.equal(h.stub.st.broadcast.length, before.sent, "nothing sent");
    assert.equal(h.stub.st.estimates, before.est, "not even a preflight");
  } finally {
    await h.close();
  }
});

// --- the grep: every function of these contracts that trusts a self-call is on NEVER_RELAY -----------------------

// any module's diamond-only helper (LibSendling.requireDiamond(), LibRally.requireDiamond(), a later Lib*.requireDiamond())
const SELF_CALL = [/msg\.sender\s*!=\s*address\(this\)\s*\)\s*revert/, /msg\.sender\s*!=\s*address\(this\)\s*\|\|/, /\b_onlyDiamond\(\)/, /\brequireDiamond\(\)/, /\brequireSelfCall\(\)/];
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
function functionsOf(src) {
  const out = [];
  const re = /function\s+(\w+)\s*\(([^)]*)\)[^{;]*\{/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
    }
    const types = m[2].split(",").map((p) => p.trim()).filter(Boolean).map((p) => p.split(/\s+/)[0]);
    out.push({ name: m[1], sig: `${m[1]}(${types.join(",")})`, body: src.slice(re.lastIndex, i) });
  }
  return out;
}

test("sendlings relay: every function that trusts a self-call is one the relay never sends", () => {
  const dirs = [
    [path.join(ROOT, "contracts", "sendlings"), /Facet\.sol$/],
    [path.join(ROOT, "contracts", "frontier"), /^Offers\w*Facet\.sol$/],
  ];
  const found = [];
  for (const [dir, re] of dirs) {
    for (const f of readdirSync(dir).filter((n) => re.test(n))) {
      for (const fn of functionsOf(code(readFileSync(path.join(dir, f), "utf8")))) {
        if (fn.name.startsWith("_")) continue; // a private helper (its callers are found by their own call of it)
        if (SELF_CALL.some((x) => x.test(fn.body))) found.push(`${f}: ${fn.sig}`);
      }
    }
  }
  assert.deepEqual(found.map((x) => x.split(": ")[1].split("(")[0]).sort(), [...HOOKS].sort(), `the grep finds exactly the hooks:\n${found.join("\n")}`);
  const listed = new Set(NEVER_RELAY);
  const missing = found.filter((x) => !listed.has(x.split(": ")[1]));
  assert.deepEqual(missing, [], `diamond-only hooks the relay would send:\n${missing.join("\n")}`);
});
