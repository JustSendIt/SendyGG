/**
 * The cast's moves for visitors: decoded with the world's own ABI (the compiled facets of
 * lib/world.json), every guard (where to, value, the denied selectors, unknown calls), the pocket
 * diamond's crown, and the daily budgets.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AbiCoder, Interface, ZeroAddress, concat, keccak256 } from "ethers";
import { readConfig } from "../config.mjs";
import { BUY_LIKE, CAST_FACETS, CAST_REFUSED, CastRefusal, DIAMOND_DENY, EARLIER_POCKET_CODE, KEEPS, OFF_CAST, PRICED, RUG_BACKERS, SAFE, createCastGuard, merkleRoot, pocketLenderOf, routeSlot } from "../cast.mjs";
import { openText } from "../../sendrh/atrest.mjs";
import { memKeyring } from "../../sendrh/keyring.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
function artifactIndex() {
  const idx = new Map();
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".json") && !f.endsWith(".dbg.json")) idx.set(f.slice(0, -5), p);
    }
  };
  walk(path.join(ROOT, "artifacts", "contracts"));
  return idx;
}
const IDX = artifactIndex();
const abiOf = (name) => JSON.parse(readFileSync(IDX.get(name), "utf8")).abi;
const WORLD_JSON = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
const FACETS = [...WORLD_JSON.core.facets, ...WORLD_JSON.modules.flatMap((m) => m.facets)].map((name) => ({ name, abi: abiOf(name) }));
const I = Object.fromEntries(["StakingFacet", "NftLoanFacet", "AuctionFacet", "BazaarFacet", "ExchangeFacet", "TreasureFacet", "VestingFacet", "ShopFacet", "PositionMarketFacet", "LedgerFacet", "OwnershipFacet", "DiamondCutFacet", "AdminFacet", "AmmFacet", "ReferralFacet", "HeroFacet", "GrantFacet", "LockVaultFacet", "RhAccountsLinkFacet", "RhAccountsAdminFacet", "RugEscrowFacet", "AuctionFacet", "RhCommunityFacet", "StakingFacet", "LendingLiquidateFacet", "MockSendToken", "TestMemeToken", "SendFaucet", "MockV2Pair"].map((n) => [n, new Interface(abiOf(n))]));

const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const CAST = [1, 2, 3, 4, 5, 6, 7].map((i) => A(0xca00 + i));
const W = {
  diamond: A(0xd1),
  sendToken: A(0x5e),
  faucet: A(0xfa),
  weth: A(0xee),
  v2Factory: A(0xf0),
  cast: CAST,
  contracts: { OwnershipFacet: A(0x0f), LedgerFacet: A(0x1f) },
  seeds: { sendrh: { wethFaucet: A(0xfb), memes: [{ token: A(0x111), pair: A(0x222), faucet: A(0x333) }] } },
};
const PLAYER = A(0xbeef);
const OUTSIDER = A(0xbad);
const POCKET = A(0x9c);
const E18 = 10n ** 18n;
/** A deadline far ahead, for the Send DEX calls that carry one (the gate reads no meaning into it). */
const DL = 2n ** 64n;
// H1 of the e099c46 check: a pocket diamond is the runtime code game.js forgePocket deploys (a build's Send or
// ImmutableSend: these stand in for the build's), with its crown functions routed in storage to the world's OwnershipFacet
const SEND_CODE = "0x6080604052" + "5b".repeat(40);
const IMMUTABLE_CODE = "0x6080604052" + "5a".repeat(40);
const BUILT = { Send: keccak256(SEND_CODE), ImmutableSend: keccak256(IMMUTABLE_CODE) };
const LOOKALIKE = A(0x9d); // a visitor's contract: its facetAddress() answers the world's OwnershipFacet, its code is its own
const LEGENDARY = A(0x9e); // an ImmutableSend pocket
const OLD_BUILD = A(0x9f); // a pocket an earlier build forged: other code, recorded on the save by that build
const OLD_CODE = "0x6080604052" + "59".repeat(40);
const SEL = { acceptOwnership: "0x79ba5097", transferOwnership: "0xf2fde38b" };
/** The chain's pocket state: each address's code, and its routing table (address -> selector -> facet). */
const POCKETS = { code: {}, routes: {}, history: {} };
/** V10: a pocket's OwnershipTransferred log, [previousOwner, newOwner] in order. PLAYER forged these and lent them to cast#1. */
const lentBy = (lender) => [[ZeroAddress, lender], [lender, CAST[0]]];
function resetPockets() {
  POCKETS.code = { [POCKET]: SEND_CODE, [LEGENDARY]: IMMUTABLE_CODE, [OLD_BUILD]: OLD_CODE, [LOOKALIKE]: "0x6080604052fe" };
  POCKETS.routes = {};
  POCKETS.history = {};
  for (const a of [POCKET, LEGENDARY, OLD_BUILD]) {
    POCKETS.routes[a] = { [SEL.acceptOwnership]: W.contracts.OwnershipFacet, [SEL.transferOwnership]: W.contracts.OwnershipFacet };
    POCKETS.history[a] = lentBy(PLAYER);
  }
}
const OWNERSHIP_TRANSFERRED = "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0";
resetPockets();
const word = (addr) => "0x" + String(addr).slice(2).padStart(64, "0");

/** Every view and function of the world's facets, to answer the guard's price reads from fixtures. */
const ALL = (() => {
  const seen = new Set();
  const frags = [];
  for (const f of FACETS) new Interface(f.abi).forEachFunction((fn) => !seen.has(fn.selector) && (seen.add(fn.selector), frags.push(fn)));
  return new Interface(frags);
})();
/** A value for an ABI parameter: the fixture's field where given, zero otherwise. */
function fill(param, v) {
  if (param.baseType === "tuple") return param.components.map((c) => fill(c, v?.[c.name]));
  if (param.baseType === "array") return (v ?? []).map((x) => fill(param.arrayChildren, x));
  if (v !== undefined) return v;
  return param.baseType === "address" ? ZeroAddress : param.baseType === "bool" ? false : param.baseType === "string" ? "" : param.baseType.startsWith("bytes") ? "0x" + "00".repeat(Number(param.type.slice(5)) || 0) : 0n;
}

function guard({ env = {}, clock = Date.now, views = {}, facets = FACETS, world = W, pocketCode = async () => BUILT, pocketFile } = {}) {
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env });
  const read = async (method, [call, slot]) => {
    // the pocket check (H1): the pocket's runtime code, and the facet its routing table names for a selector
    if (method === "eth_getCode") return POCKETS.code[String(call).toLowerCase()] ?? "0x";
    if (method === "eth_getLogs") {
      if (call.topics?.[0] !== OWNERSHIP_TRANSFERRED) throw new Error("unexpected log filter");
      return (POCKETS.history[String(call.address).toLowerCase()] ?? []).map(([from, to]) => ({ address: call.address, topics: [OWNERSHIP_TRANSFERRED, word(from), word(to)], data: "0x" }));
    }
    if (method === "eth_getStorageAt") {
      const routes = POCKETS.routes[String(call).toLowerCase()] ?? {};
      const sel = Object.keys(routes).find((x) => routeSlot(x) === slot);
      return word(sel ? routes[sel] : ZeroAddress);
    }
    // a look-alike's loupe (and a genuine pocket's) answers the world's OwnershipFacet: the round-4 check asked only this
    if (method === "eth_call" && [POCKET, LOOKALIKE, LEGENDARY, OLD_BUILD].includes(call.to)) return word(W.contracts.OwnershipFacet);
    if (method !== "eth_call") throw new Error("unexpected " + method);
    const p = (() => {
      try {
        return ALL.parseTransaction({ data: call.data });
      } catch {
        return null;
      }
    })();
    if (p && views[p.name]) {
      const out = await views[p.name](...p.args);
      return ALL.encodeFunctionResult(p.fragment, p.fragment.outputs.length === 1 ? [fill(p.fragment.outputs[0], out)] : p.fragment.outputs.map((o) => fill(o, out[o.name])));
    }
    return "0x" + "0".repeat(64);
  };
  const dir = mkdtempSync(path.join(os.tmpdir(), "gate-cast-"));
  return { cfg, g: createCastGuard({ net: "local", cfg, world: async () => world, facets: async () => facets, read, ethUnit: E18, recordFile: path.join(dir, "moves.jsonl"), clock, pocketCode, pocketFile: pocketFile ?? path.join(dir, "pocket-code.json") }), dir };
}
const who = { account: 7, wallet: PLAYER, player: PLAYER };
const tx = (contract, fn, args = [], o = {}) => ({ from: o.from ?? CAST[0], to: o.to ?? W.diamond, data: I[contract].encodeFunctionData(fn, args), ...(o.value ? { value: "0x" + o.value.toString(16) } : {}) });
async function refused(g, t, re) {
  await assert.rejects(g.check(t, who), (e) => e instanceof CastRefusal && e.data.preflight === true && e.data.refusal.name === "CastGuard" && re.test(e.message));
}

test("cast: the game's own moves go through (diamond, $SEND approve, faucets, a coin's pair, a pocket diamond's crown)", async () => {
  const { g } = guard();
  const ok = async (t, fn) => assert.equal((await g.check(t, who)).fn, fn);
  await ok(tx("LedgerFacet", "ledgerDepositSend", [10n * E18]), "LedgerFacet.ledgerDepositSend");
  await ok(tx("LedgerFacet", "ledgerDepositEth", [], { value: E18 / 2n }), "LedgerFacet.ledgerDepositEth");
  await ok(tx("LedgerFacet", "ledgerWithdrawSend", [E18]), "LedgerFacet.ledgerWithdrawSend");
  await ok(tx("LedgerFacet", "transfer", [CAST[3], 2n, E18]), "LedgerFacet.transfer");
  await ok(tx("LedgerFacet", "transfer", [W.diamond, 2n, E18]), "LedgerFacet.transfer");
  await ok(tx("LedgerFacet", "approve", [W.diamond, 2n, E18]), "LedgerFacet.approve");
  await ok(tx("LedgerFacet", "approve", [OUTSIDER, 2n, 0n]), "LedgerFacet.approve"); // a revoke
  await ok(tx("LedgerFacet", "setOperator", [OUTSIDER, false]), "LedgerFacet.setOperator");
  await ok(tx("LedgerFacet", "transferFrom", [PLAYER, CAST[1], 2n, E18]), "LedgerFacet.transferFrom"); // pulls only what you allowed it, into the cast
  await ok(tx("AmmFacet", "ammSwapExactIn", [[2n, 1n], E18, 0n, CAST[0], DL]), "AmmFacet.ammSwapExactIn");
  await ok(tx("AmmFacet", "ammAddLiquidityEth", [2n, E18, 0n, 0n, CAST[0], DL], { value: E18 / 10n }), "AmmFacet.ammAddLiquidityEth");
  await ok(tx("ReferralFacet", "referralSet", [CAST[5]]), "ReferralFacet.referralSet");
  await ok(tx("RhCommunityFacet", "rhCommunityJoin", [3n]), "RhCommunityFacet.rhCommunityJoin");
  await ok(tx("RugEscrowFacet", "rugEscrowClaimRefund", [1n, 0n, OUTSIDER, 5n, []]), "RugEscrowFacet.rugEscrowClaimRefund"); // pays the backer, from the escrow
  await ok(tx("LendingLiquidateFacet", "lendingLiquidate", [2n, OUTSIDER, E18]), "LendingLiquidateFacet.lendingLiquidate");
  await ok(tx("MockSendToken", "approve", [W.diamond, E18], { to: W.sendToken }), "MockSendToken.approve");
  await ok(tx("TestMemeToken", "approve", [W.seeds.sendrh.memes[0].pair, E18], { to: W.weth }), "TestMemeToken.approve");
  await ok(tx("TestMemeToken", "approve", [W.diamond, E18], { to: W.seeds.sendrh.memes[0].token }), "TestMemeToken.approve");
  for (const f of [W.faucet, W.seeds.sendrh.wethFaucet, W.seeds.sendrh.memes[0].faucet]) await ok(tx("SendFaucet", "drip", [], { to: f }), "SendFaucet.drip");
  await ok(tx("MockV2Pair", "swapExactIn", [W.weth, E18, 0n, CAST[0]], { to: W.seeds.sendrh.memes[0].pair }), "MockV2Pair.swapExactIn");
  await ok(tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), "OwnershipFacet.acceptOwnership (pocket diamond)");
  await ok(tx("OwnershipFacet", "transferOwnership", [PLAYER], { to: POCKET }), "OwnershipFacet.transferOwnership (pocket diamond)");
  await ok(tx("OwnershipFacet", "transferOwnership", [CAST[2]], { to: POCKET }), "OwnershipFacet.transferOwnership (pocket diamond)");
});

test("cast: value out of the cast's custody to anyone else is refused", async () => {
  const { g } = guard();
  await refused(g, tx("LedgerFacet", "transfer", [OUTSIDER, 2n, E18]), /other players/);
  await refused(g, tx("LedgerFacet", "transferFrom", [CAST[0], OUTSIDER, 2n, E18]), /other players/);
  await refused(g, tx("LedgerFacet", "transferFrom", [OUTSIDER, CAST[0], 2n, E18]), /other players/); // pulling a stranger's allowance
  await refused(g, tx("LedgerFacet", "approve", [OUTSIDER, 2n, E18]), /only to the diamond/);
  await refused(g, tx("LedgerFacet", "approve", [CAST[1], 2n, E18]), /only to the diamond/);
  await refused(g, tx("LedgerFacet", "setOperator", [PLAYER, true]), /only to the diamond, never/); // an operator moves everything: never the visitor
  await refused(g, tx("AmmFacet", "ammSwapExactIn", [[2n, 1n], E18, 0n, OUTSIDER, DL]), /other players/);
  await refused(g, tx("AmmFacet", "ammAddLiquidityEth", [2n, E18, 0n, 0n, OUTSIDER, DL], { value: 1n }), /other players/);
  await refused(g, tx("ReferralFacet", "referralSet", [OUTSIDER]), /other players/);
  await refused(g, tx("HeroFacet", "heroMint", ["Bob", true, 1n, OUTSIDER], { value: 1n }), /other players/);
  await refused(g, tx("GrantFacet", "grantPropose", [OUTSIDER, "x", []]), /other players/);
  await refused(g, tx("LockVaultFacet", "lockVaultProposeOwner", [1n, OUTSIDER]), /other players/);
  await refused(g, tx("RhAccountsLinkFacet", "rhLinkOffer", [OUTSIDER]), /doesn't play RhAccountsLinkFacet/); // nobody takes over the cast's Send ID
  await refused(g, tx("RhAccountsLinkFacet", "rhLinkOffer", [PLAYER]), /doesn't play RhAccountsLinkFacet/); // not even the visitor
  await refused(g, tx("AmmFacet", "ammSwapExactIn", [[2n, 1n], E18, 0n, PLAYER, DL]), /only its gifts, priced, may name you/);
  await refused(g, tx("MockSendToken", "approve", [OUTSIDER, E18], { to: W.sendToken }), /only for the diamond/);
  await refused(g, tx("MockSendToken", "approve", [W.seeds.sendrh.memes[0].pair, E18], { to: W.sendToken }), /only for the diamond/);
  await refused(g, tx("TestMemeToken", "approve", [OUTSIDER, E18], { to: W.weth }), /only for the diamond and the coins' pairs/);
  await refused(g, tx("MockV2Pair", "swapExactIn", [W.weth, E18, 0n, OUTSIDER], { to: W.seeds.sendrh.memes[0].pair }), /own wallets/);
  await refused(g, tx("OwnershipFacet", "transferOwnership", [OUTSIDER], { to: POCKET }), /only to the cast or back to you/);
});

test("cast: the diamond's crown, cuts, admin and sweeps, plain token transfers and unknown calls are refused", async () => {
  const { g } = guard();
  await refused(g, tx("OwnershipFacet", "transferOwnership", [CAST[1]]), /crown/);
  await refused(g, tx("OwnershipFacet", "acceptOwnership"), /crown/);
  await refused(g, tx("OwnershipFacet", "renounceOwnership"), /crown/);
  await refused(g, tx("DiamondCutFacet", "diamondCut", [[], ZeroAddress, "0x"]), /cutting/);
  await refused(g, tx("AdminFacet", "adminSetPaused", ["0x" + "00".repeat(32), true]), /owner-only/);
  await refused(g, tx("AdminFacet", "adminSetTreasury", [CAST[0]]), /owner-only/);
  await refused(g, tx("AuctionFacet", "auctionSweepStranded", [2n, CAST[0]]), /sweeps/);
  // round 5: the name clear (a moderator's, the owner's, the operator's own address's): never the cast's for a visitor
  await refused(g, tx("RhAccountsAdminFacet", "rhAdminClearHandles", [[1n], ["0x" + Buffer.from("bob").toString("hex").padEnd(64, "0")]]), /RhAccountsAdminFacet\.rhAdminClearHandles\): owner-only/);
  for (const [c, to] of [["MockSendToken", W.sendToken], ["TestMemeToken", W.weth]]) {
    await refused(g, tx(c, "transfer", [CAST[1], E18], { to }), /only takes the calls/);
    await refused(g, tx(c, "transferFrom", [CAST[0], CAST[1], E18], { to }), /only takes the calls/);
  }
  await refused(g, tx("TestMemeToken", "transferOwnership", [CAST[1]], { to: W.seeds.sendrh.memes[0].token }), /only takes the calls/);
  await refused(g, tx("SendFaucet", "withdraw", [CAST[1], 1n], { to: W.faucet }), /only takes the calls/);
  await refused(g, tx("MockV2Pair", "skim", [CAST[0]], { to: W.seeds.sendrh.memes[0].pair }), /only takes the calls/);
  await refused(g, { from: CAST[0], to: W.diamond, data: "0xdeadbeef" }, /only takes the calls/); // no such function
  await refused(g, { from: CAST[0], to: W.diamond, data: "0xzz" }, /isn't a move/);
  await refused(g, { from: CAST[0], to: OUTSIDER, data: "0x" }, /isn't one of the game's contracts/); // plain ETH or a stranger's contract
  await refused(g, { from: CAST[0], to: OUTSIDER, data: "0x", value: "0x1" }, /isn't one of the game's contracts/);
  await refused(g, { from: CAST[0], data: "0x6080" }, /deploys nothing/);
  await refused(g, tx("OwnershipFacet", "renounceOwnership", [], { to: POCKET }), /a pocket diamond only takes/);
  await refused(g, { ...tx("LedgerFacet", "ledgerDepositSend", [1n]), from: OUTSIDER }, /only for its cast/);
});

// H1 of the e099c46 check (the owner's rule): the cast takes or hands back the crown of a genuine pocket diamond only. Its
// runtime code is one the build forges (or an earlier build recorded on the save), and the selector the move calls is
// routed, in the pocket's own storage, to the world's OwnershipFacet. The round-4 check asked the address's loupe only.
test("cast (H1): a look-alike pocket diamond is refused though its facetAddress answers the world's OwnershipFacet", async () => {
  resetPockets();
  const { g } = guard();
  for (const t of [tx("OwnershipFacet", "acceptOwnership", [], { to: LOOKALIKE }), tx("OwnershipFacet", "transferOwnership", [PLAYER], { to: LOOKALIKE })]) {
    await refused(g, t, /isn't one of the game's contracts: the cast only plays the Send world and the pocket diamonds the game forges/);
  }
  // without the build's pocket code nothing is a pocket diamond (fail closed)
  const none = guard({ pocketCode: async () => null }).g;
  await refused(none, tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), /isn't one of the game's contracts/);
});

test("cast (H1): a genuine pocket whose owner cut acceptOwnership or transferOwnership to their own contract is refused; ImmutableSend's and the untouched selector go", async () => {
  resetPockets();
  const { g } = guard();
  POCKETS.routes[POCKET][SEL.acceptOwnership] = OUTSIDER; // the owner's re-cut: acceptOwnership runs their contract
  await refused(g, tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), new RegExp(`only through the world's own OwnershipFacet, and this pocket's acceptOwnership runs the contract at ${OUTSIDER}`));
  // the selector this move calls is the one checked: transferOwnership still runs the world's OwnershipFacet
  assert.equal((await g.check(tx("OwnershipFacet", "transferOwnership", [PLAYER], { to: POCKET }), who)).fn, "OwnershipFacet.transferOwnership (pocket diamond)");
  POCKETS.routes[POCKET][SEL.transferOwnership] = ZeroAddress; // removed
  await refused(g, tx("OwnershipFacet", "transferOwnership", [PLAYER], { to: POCKET }), /this pocket's transferOwnership runs nothing/);
  // a legendary (ImmutableSend) pocket is a pocket too
  const r = await g.check(tx("OwnershipFacet", "acceptOwnership", [], { to: LEGENDARY }), who);
  assert.equal(r.fn, "OwnershipFacet.acceptOwnership (pocket diamond)");
  assert.deepEqual(r.pocket, { to: LEGENDARY, selector: SEL.acceptOwnership, name: "acceptOwnership" }, "check() hands the move's pocket on, to be read again where it is sent");
  // ...and read again just before the send: a cut that lands between check() and the send is refused there
  POCKETS.routes[LEGENDARY][SEL.acceptOwnership] = OUTSIDER;
  await assert.rejects(g.pocketStill(r.pocket), (e) => e instanceof CastRefusal && e.data.pocketCut === true && /runs the contract at .* while the move waited to be sent: nothing was sent/.test(e.message));
  resetPockets();
  await g.pocketStill(r.pocket);
});

test("cast (H1): a pocket an earlier build forged keeps its door: the save records every build's pocket code, and a replaced OwnershipFacet still counts", async () => {
  resetPockets();
  const { dir } = guard();
  const file = path.join(dir, "pockets.json");
  // an earlier build (other code) ran this rule on the save and recorded its hash
  writeFileSync(file, JSON.stringify({ hashes: { [keccak256(OLD_CODE)]: { contract: "Send", since: "2026-11-01T00:00:00.000Z" } } }));
  const { g } = guard({ pocketFile: file });
  assert.equal((await g.check(tx("OwnershipFacet", "acceptOwnership", [], { to: OLD_BUILD }), who)).fn, "OwnershipFacet.acceptOwnership (pocket diamond)");
  const saved = JSON.parse(readFileSync(file, "utf8")).hashes;
  assert.deepEqual(Object.keys(saved).sort(), [keccak256(OLD_CODE), BUILT.Send, BUILT.ImmutableSend, ...EARLIER_POCKET_CODE.map((x) => x.hash)].map((x) => x.toLowerCase()).sort(), "this build's hashes (and lib/pocket-code.json's earlier builds') are recorded beside it");
  // a world that replaced its OwnershipFacet: a pocket forged before still routes to the one it reused
  const OLD_OWNERSHIP = A(0x0e);
  POCKETS.routes[POCKET][SEL.acceptOwnership] = OLD_OWNERSHIP;
  await refused(g, tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), /runs the contract at/);
  const replaced = guard({ world: { ...W, replaced: [{ id: "x", facet: "OwnershipFacet", module: "core", from: OLD_OWNERSHIP, to: W.contracts.OwnershipFacet }] } }).g;
  assert.equal((await replaced.check(tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), who)).fn, "OwnershipFacet.acceptOwnership (pocket diamond)");
  resetPockets();
});

// V10 of the 27fd58f check: while the cast held a visitor's lent pocket, any other signed-in visitor could have it name
// them heir ("back to you" was whoever asked). Now the cast moves a pocket's crown only for the visitor who lent it,
// read from the pocket's own OwnershipTransferred log.
test("cast (V10): only the visitor who lent the cast a pocket's crown has it handed on, back to them or to the cast", async () => {
  resetPockets();
  const { g } = guard();
  const OTHER = A(0xb0b);
  const other = { account: 8, wallet: OTHER, player: OTHER };
  const hand = (heir, w = who) => g.check(tx("OwnershipFacet", "transferOwnership", [heir], { to: POCKET }), w);
  assert.equal((await hand(PLAYER)).fn, "OwnershipFacet.transferOwnership (pocket diamond)", "the lender takes it back");
  assert.equal((await hand(CAST[2])).fn, "OwnershipFacet.transferOwnership (pocket diamond)", "or passes it within the cast");
  for (const heir of [OTHER, CAST[2]]) {
    await assert.rejects(hand(heir, other), (e) => e instanceof CastRefusal && new RegExp(`only for the visitor who lent it to the cast \\(${PLAYER}\\)`).test(e.message), `another visitor can't have it handed to ${heir}`);
  }
  // a move between cast members keeps the lender; a later lend by someone else makes them the lender
  POCKETS.history[POCKET] = [...lentBy(PLAYER), [CAST[0], CAST[3]]];
  assert.equal((await hand(PLAYER)).fn, "OwnershipFacet.transferOwnership (pocket diamond)");
  POCKETS.history[POCKET] = [...lentBy(PLAYER), [CAST[0], PLAYER], [PLAYER, OTHER], [OTHER, CAST[1]]];
  assert.equal((await hand(OTHER, other)).fn, "OwnershipFacet.transferOwnership (pocket diamond)", "the latest lender's");
  await assert.rejects(hand(PLAYER), /only for the visitor who lent it/);
  // a pocket born owned by the cast has no lender: nobody has it handed on
  POCKETS.history[POCKET] = [[ZeroAddress, CAST[0]]];
  await assert.rejects(hand(PLAYER), (e) => /only for the visitor who lent it to the cast: ask/.test(e.message));
  // taking the crown is anyone's to ask (it only completes a nomination the pocket's owner made)
  assert.equal((await g.check(tx("OwnershipFacet", "acceptOwnership", [], { to: POCKET }), other)).fn, "OwnershipFacet.acceptOwnership (pocket diamond)");
  assert.equal(pocketLenderOf([], new Set()), null);
  resetPockets();
});

// V11 of the 27fd58f check: a save made before the pocket rule (sendy.gg's, built by 5965e75) has no pocket-code.json,
// so its pockets kept the door only if this build compiled Send to the same bytes. lib/pocket-code.json records that
// build's hashes, derived from its own artifacts (game/tools/pocket-code.mjs), and every save is seeded with them.
test("cast (V11): a pocket 5965e75 forged keeps its door on a save that never recorded a pocket, whatever this build's code", async () => {
  resetPockets();
  const fx = JSON.parse(readFileSync(path.join(ROOT, "game", "gate", "test", "fixtures", "pocket-5965e75.json"), "utf8"));
  const OLD5965 = A(0x5965);
  POCKETS.code[OLD5965] = fx.contracts.Send.deployedBytecode;
  POCKETS.routes[OLD5965] = { [SEL.acceptOwnership]: W.contracts.OwnershipFacet, [SEL.transferOwnership]: W.contracts.OwnershipFacet };
  POCKETS.history[OLD5965] = lentBy(PLAYER);
  assert.deepEqual(EARLIER_POCKET_CODE.map((x) => [x.contract, x.hash, x.from]), [
    ["Send", keccak256(fx.contracts.Send.deployedBytecode), "lib/pocket-code.json: 5965e75"],
    ["ImmutableSend", keccak256(fx.contracts.ImmutableSend.deployedBytecode), "lib/pocket-code.json: 5965e75"],
  ]);
  const { g, dir } = guard(); // this build's hashes are the stand-ins' (other code); the save has no pocket-code.json yet
  assert.equal((await g.check(tx("OwnershipFacet", "acceptOwnership", [], { to: OLD5965 }), who)).fn, "OwnershipFacet.acceptOwnership (pocket diamond)");
  assert.equal((await g.check(tx("OwnershipFacet", "transferOwnership", [PLAYER], { to: OLD5965 }), who)).fn, "OwnershipFacet.transferOwnership (pocket diamond)", "a crown lent across the deploy comes home");
  const saved = JSON.parse(readFileSync(path.join(dir, "pocket-code.json"), "utf8")).hashes;
  assert.equal(saved[keccak256(fx.contracts.Send.deployedBytecode).toLowerCase()]?.from, "lib/pocket-code.json: 5965e75", "the save is seeded with the record");
  resetPockets();
});

test("cast: ETH only into the diamond's payable functions, at most the cap a move; gas capped", async () => {
  const { g } = guard();
  await refused(g, tx("LedgerFacet", "ledgerDepositSend", [1n], { value: 1n }), /takes no ETH/);
  await refused(g, tx("LedgerFacet", "ledgerDepositEth", [], { value: 11n * E18 }), /at most 10 game ETH/); // practice: its places move up to 10
  assert.equal((await g.check(tx("LedgerFacet", "ledgerDepositEth", [], { value: 10n * E18 }), who)).fn, "LedgerFacet.ledgerDepositEth");
  await refused(g, tx("MockSendToken", "approve", [W.diamond, 1n], { to: W.sendToken, value: 1n }), /only into the diamond/);
  await refused(g, tx("SendFaucet", "drip", [], { to: W.faucet, value: 1n }), /only into the diamond/);
  await refused(g, { ...tx("LedgerFacet", "ledgerDepositSend", [1n]), value: "12" }, /value must be a hex quantity/);
  await refused(g, { ...tx("LedgerFacet", "ledgerDepositSend", [1n]), gas: "lots" }, /gas must be a hex quantity/);
  // the testnet's game ETH is a thousandth: the same cap reads 0.001 ETH there
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test" });
  const t = createCastGuard({ net: "testnet", cfg, world: async () => W, facets: async () => FACETS, read: async () => "0x", ethUnit: 10n ** 15n });
  await assert.rejects(t.check(tx("LedgerFacet", "ledgerDepositEth", [], { value: 2n * 10n ** 15n }), who), /at most 1 game ETH/);
  assert.equal((await t.check(tx("LedgerFacet", "ledgerDepositEth", [], { value: 10n ** 15n }), who)).fn, "LedgerFacet.ledgerDepositEth");
});

test("cast: per-Send-ID and global daily budgets (moves and ETH), refunds, a new day", async () => {
  let now = Date.UTC(2026, 9, 29, 23, 0);
  const { g } = guard({ clock: () => now, env: { CAST_MOVES_PER_ACCOUNT_DAY: "3", CAST_MOVES_GLOBAL_DAY: "5", PRACTICE_CAST_VALUE_PER_ACCOUNT_DAY: "2", PRACTICE_CAST_VALUE_GLOBAL_DAY: "3" } });
  const r1 = g.reserve(1);
  g.reserve(1);
  g.reserve(1);
  assert.throws(() => g.reserve(1), (e) => e instanceof CastRefusal && e.data.daily === true && /3 moves for you today/.test(e.message));
  g.refund(r1); // nothing was sent: it gives the move back
  g.reserve(1);
  g.reserve(2);
  g.reserve(2);
  assert.throws(() => g.reserve(3), (e) => e.data.global === true, "everyone's five");
  now += 2 * 3600 * 1000; // past 00:00 UTC
  g.reserve(1, 2n * E18);
  assert.throws(() => g.reserve(1, 1n), /at most 2 game ETH a day for you/);
  g.reserve(2, E18);
  assert.throws(() => g.reserve(4, 1n), (e) => e.data.global === true, "everyone's 3 ETH");
  assert.deepEqual(g.usage(1), { moves: 1, value: 2n * E18, paidSend: 0n, paidEth: 0n, items: 0, votes: 0 });
});

test("cast: each move sent is recorded with who asked (Send ID, wallet), never an IP, and encrypted at rest", async () => {
  const { g, dir } = guard();
  g.record({ account: 7, wallet: PLAYER, cast: CAST[0], to: W.diamond, fn: "LedgerFacet.ledgerDepositSend", value: 0n, hash: "0x" + "ab".repeat(32) });
  const raw = readFileSync(path.join(dir, "moves.jsonl"), "utf8").trim();
  assert.ok(!raw.toLowerCase().includes(PLAYER.toLowerCase().slice(2)) && !raw.includes("ledgerDepositSend"), "who asked for what is not on disk in the clear");
  const line = JSON.parse(openText(memKeyring(path.join(dir, "moves.jsonl")), raw));
  assert.deepEqual(Object.keys(line).sort(), ["account", "at", "cast", "fn", "hash", "net", "to", "value", "wallet"]);
  assert.equal(line.value, "0");
  assert.equal(line.account, 7);
  assert.equal(statSync(path.join(dir, "moves.jsonl")).mode & 0o777, 0o600);
});

// --- what a move pays out --------------------------------------------------------------------------

const HERO = (1n << 251n) + 5n; // kind 3: a hero
const LP_ID = (1n << 248n) + 1n; // kind 1: SEND/ETH LP
const priced = (env = {}) =>
  guard({
    env: { PRACTICE_CAST_PAY_SEND_MAX: "1000", PRACTICE_CAST_PAY_ETH_MAX: "2", ...env },
    views: {
      bazaarListing: (id) => ({ id, status: 1, seller: OUTSIDER, currency: 2n, price: id === 9n ? 50_000n * E18 : 500n * E18 }),
      exchangeListing: (id) => ({ id, heroId: 4n, seller: OUTSIDER, currency: id === 9n ? 1n : 2n, price: id === 9n ? 3n * E18 : 800n * E18 }),
      lockVaultGet: (id) => ({ id, owner: CAST[3], item: id === 7n ? LP_ID : 2n, amount: id === 8n ? 5000n * E18 : 300n * E18 }),
      shopOffer: () => ({ offer: { id: 1n, price: 10n * E18, active: true } }),
      positionMarketOrder: (id) => ({ id, currency: 1n, positionId: 4n }),
      stakePosition: (id) => ({ id, amount: id === 4n ? 900n * E18 : 5000n * E18 }),
    },
  });

test("cast: a purchase is priced before it is sent; one over the per-move cap is refused", async () => {
  const { g } = priced();
  // the bazaar: the listing's currency, the max-price argument as the bound (a seller may reprice before the block)
  let r = await g.check(tx("BazaarFacet", "bazaarBuy", [1n, 500n * E18]), who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 500n * E18, now: false }]);
  await refused(g, tx("BazaarFacet", "bazaarBuy", [9n, 50_000n * E18]), /at most 1,000 SEND in one move .*50,000 SEND/); // a listing at an absurd price
  await refused(g, tx("BazaarFacet", "bazaarBuy", [1n, 2000n * E18]), /at most 1,000 SEND/); // a fair listing, but a max price past the cap
  // the hero exchange has no max price: the listing's own price, in its own currency
  r = await g.check(tx("ExchangeFacet", "exchangeBuyHero", [1n]), who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 800n * E18, now: false }]);
  await refused(g, tx("ExchangeFacet", "exchangeBuyHero", [9n]), /at most 2 game ETH in one move .*3 game ETH/);
  // the shop: the owner's price times the quantity
  assert.deepEqual((await g.check(tx("ShopFacet", "shopBuy", [1n, 3n, 30n * E18]), who)).costs, [{ id: 2n, amount: 30n * E18, now: false }]);
  await refused(g, tx("ShopFacet", "shopBuy", [1n, 101n, 1010n * E18]), /at most 1,000 SEND/);
  // swaps: what goes in
  assert.deepEqual((await g.check(tx("AmmFacet", "ammSwapExactIn", [[2n, 1n], 900n * E18, 0n, CAST[0], DL]), who)).costs, [{ id: 2n, amount: 900n * E18, now: false }]);
  await refused(g, tx("AmmFacet", "ammSwapExactIn", [[2n, 1n], 1001n * E18, 0n, CAST[0], DL]), /at most 1,000 SEND/);
  await refused(g, tx("PositionMarketFacet", "positionMarketBuy", [3n, 3n * E18], { value: 0n }), /at most 2 game ETH/);
  // a coin's pair: at most the cast's own trades
  await refused(g, tx("MockV2Pair", "swapExactIn", [W.weth, 2n * E18, 0n, CAST[0]], { to: W.seeds.sendrh.memes[0].pair }), /at most 1 WETH/);
});

test("cast: a buy, bid, purchase or swap the game doesn't price is refused, so a new market can't slip past", async () => {
  // a market facet added later, not in PRICED
  const extra = { name: "BazaarV2Facet", abi: [{ type: "function", name: "bazaarV2Buy", stateMutability: "payable", inputs: [{ name: "listingId", type: "uint256" }], outputs: [] }, { type: "function", name: "marketBid", stateMutability: "nonpayable", inputs: [{ name: "lot", type: "uint256" }], outputs: [] }] };
  const { g } = guard({ facets: [...FACETS, extra] });
  const X = new Interface(extra.abi);
  // a facet nobody classified is off the cast whole (S2)
  await refused(g, { from: CAST[0], to: W.diamond, data: X.encodeFunctionData("bazaarV2Buy", [1n]) }, /doesn't play BazaarV2Facet/);
  // and once it is put on the cast, an unpriced buy or bid is still refused
  CAST_FACETS.add("BazaarV2Facet");
  try {
    await refused(g, { from: CAST[0], to: W.diamond, data: X.encodeFunctionData("bazaarV2Buy", [1n]) }, /doesn't make that purchase .*BazaarV2Facet\.bazaarV2Buy/);
    await refused(g, { from: CAST[0], to: W.diamond, data: X.encodeFunctionData("marketBid", [1n]) }, /doesn't make that purchase/);
  } finally {
    CAST_FACETS.delete("BazaarV2Facet");
  }
  // and the world's own unpriced one: treasureCreateSwap (the owner's anyway)
  await refused(g, tx("TreasureFacet", "treasureCreateSwap", [1n, 2n, 3n]), /doesn't make that purchase/);
  assert.deepEqual((await g.check(tx("TreasureFacet", "treasureSwap", [1n, 1n]), who)).costs, [], "the owner's recipes: priced as items for items");
});

test("cast: gifts to the visitor's own address go through, priced; to anyone else they are still refused", async () => {
  const { g } = priced();
  let r = await g.check(tx("LedgerFacet", "transfer", [PLAYER, 2n, 200n * E18]), who); // Dave's SEND back
  assert.deepEqual(r.costs, [{ id: 2n, amount: 200n * E18, now: false }]);
  r = await g.check(tx("LedgerFacet", "transfer", [PLAYER, HERO, 1n]), who); // Merlina's hero
  assert.equal(r.items, 1);
  r = await g.check(tx("LedgerFacet", "approve", [PLAYER, 2n, 100n * E18]), who); // the friend's allowance: counted when given
  assert.deepEqual(r.costs, [{ id: 2n, amount: 100n * E18, now: true }]);
  r = await g.check(tx("LockVaultFacet", "lockVaultProposeOwner", [1n, PLAYER]), who); // Dave's locker: its contents, counted when offered
  assert.deepEqual(r.costs, [{ id: 2n, amount: 300n * E18, now: true }]);
  r = await g.check(tx("VestingFacet", "vestingCreate", [PLAYER, 50n * E18, 0n, 0n, 100n]), who); // Farmer Send's tree
  assert.deepEqual(r.costs, [{ id: 2n, amount: 50n * E18, now: false }]);
  assert.deepEqual((await g.check(tx("ReferralFacet", "referralSet", [PLAYER]), who)).costs, []);
  // the caps still hold, and nothing the budgets can't measure goes to the visitor
  await refused(g, tx("LedgerFacet", "transfer", [PLAYER, 2n, 1001n * E18]), /at most 1,000 SEND/);
  await refused(g, tx("LockVaultFacet", "lockVaultProposeOwner", [8n, PLAYER]), /at most 1,000 SEND/);
  await refused(g, tx("LockVaultFacet", "lockVaultProposeOwner", [7n, PLAYER]), /LP or stakes/);
  await refused(g, tx("LedgerFacet", "transfer", [PLAYER, LP_ID, 1n]), /LP or stakes/);
  await refused(g, tx("LedgerFacet", "transfer", [PLAYER, HERO, 6n]), /at most 5 of an item/);
  // a third address: never
  await refused(g, tx("LedgerFacet", "transfer", [OUTSIDER, 2n, 1n]), /other players/);
  await refused(g, tx("LedgerFacet", "approve", [OUTSIDER, 2n, 1n]), /only to the diamond or to you/);
  await refused(g, tx("VestingFacet", "vestingCreate", [OUTSIDER, 1n, 0n, 0n, 100n]), /other players/);
  await refused(g, tx("ReferralFacet", "referralSet", [OUTSIDER]), /other players/);
  // a "player" that is itself a cast wallet is no visitor: no allowance to it
  await assert.rejects(g.check(tx("LedgerFacet", "approve", [CAST[1], 2n, 1n]), { ...who, player: CAST[1] }), /only to the diamond/);
});

test("cast: what moves pay out counts per Send ID and for everyone a day; once used up, refused until 00:00 UTC", async () => {
  let now = Date.UTC(2026, 9, 29, 20, 0);
  const { g } = guard({ clock: () => now, env: { PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY: "1000", PRACTICE_CAST_PAID_SEND_GLOBAL_DAY: "1500", PRACTICE_CAST_PAID_ETH_PER_ACCOUNT_DAY: "2", CAST_ITEMS_PER_ACCOUNT_DAY: "2" } });
  // measured: what left the ledger (msg.value counts: payable functions wrap it in first)
  assert.deepEqual(g.paidOut({ eth: 5n * E18, send: 900n * E18 }, { eth: 5n * E18, send: 100n * E18 }, E18), { eth: E18, send: 800n * E18 });
  assert.deepEqual(g.paidOut({ eth: 0n, send: 10n }, { eth: 0n, send: 20n }), { eth: 0n, send: 0n }, "a move that brought value in paid nothing");
  g.reserve(1, 0n, { costs: [{ id: 2n, amount: 700n * E18, now: false }] });
  g.countPaid(1, { send: 700n * E18, eth: 0n });
  // a priced move that wouldn't fit is refused before it is sent
  assert.throws(() => g.reserve(1, 0n, { costs: [{ id: 2n, amount: 400n * E18, now: false }] }), (e) => e.data.paidOut === true && /paid out what it pays for you today \(1,000 SEND\)/.test(e.message));
  g.reserve(1, 0n);
  g.countPaid(1, { send: 350n * E18, eth: 0n }); // an unpriced move that turned out dear: counted all the same
  assert.throws(() => g.reserve(1, 0n), (e) => e.data.paidOut === true, "used up: nothing more today, priced or not");
  // everyone's: 1,050 of 1,500 SEND is out
  g.reserve(2, 0n);
  g.countPaid(2, { send: 450n * E18, eth: 0n });
  assert.throws(() => g.reserve(3, 0n), (e) => e.data.global === true && e.data.paidOut === true);
  // approvals and lockers count at once, and a move that is never sent gives them back
  now += 6 * 3600_000; // a new UTC day
  const r = g.reserve(4, 0n, { costs: [{ id: 1n, amount: 2n * E18, now: true }], items: 2 });
  assert.equal(g.usage(4).paidEth, 2n * E18);
  assert.throws(() => g.reserve(4, 0n), (e) => e.data.paidOut === true, "the ETH budget is out");
  g.refund(r);
  assert.deepEqual(g.usage(4), { moves: 0, value: 0n, paidSend: 0n, paidEth: 0n, items: 0, votes: 0 });
  g.reserve(4, 0n, { items: 2 });
  assert.throws(() => g.reserve(4, 0n, { items: 1 }), /at most 2 items a day/);
  assert.equal(g.usage(1).paidSend, 0n, "yesterday's is gone");
});

test("cast: the cast's own stakes and liquidity are capped per move but not counted as paid out; its listings count at once", async () => {
  const { g } = priced();
  // a stake the cast keeps: capped like a price, and the measure's decrease up to it is not paid out
  let r = await g.check(tx("StakingFacet", "stakeLock", [900n * E18, 86_400n]), who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 900n * E18, now: false, keep: true }]);
  assert.deepEqual(g.paidOut({ eth: 0n, send: 1000n * E18 }, { eth: 0n, send: 100n * E18 }, 0n, r.costs), { eth: 0n, send: 0n });
  assert.deepEqual(g.paidOut({ eth: 0n, send: 1000n * E18 }, { eth: 0n, send: 0n }, 0n, r.costs), { eth: 0n, send: 100n * E18 }, "anything beyond it still counts");
  await refused(g, tx("StakingFacet", "stakeLock", [1001n * E18, 86_400n]), /puts at most 1,000 SEND in one move/);
  r = await g.check(tx("LedgerFacet", "ledgerWithdrawSend", [600n * E18]), who); // into the cast's own wallet
  assert.deepEqual(r.costs, [{ id: 2n, amount: 600n * E18, now: false, keep: true }]);
  r = await g.check(tx("AmmFacet", "ammAddLiquidityEth", [2n, 500n * E18, 0n, 0n, CAST[0], DL], { value: E18 }), who);
  assert.deepEqual(r.costs.map((c) => [c.id, c.keep]), [[2n, true], [1n, true]]);
  // what the cast puts up for sale at a visitor's price: anyone may buy it, the visitor too, so it counts now
  r = await g.check(tx("PositionMarketFacet", "positionMarketList", [4n, 2n, 1n]), who); // a relic of 900 SEND for 1 wei
  assert.deepEqual(r.costs, [{ id: 2n, amount: 900n * E18, now: true }]);
  await refused(g, tx("PositionMarketFacet", "positionMarketList", [5n, 2n, 1n]), /at most 1,000 SEND/); // a 5,000 SEND relic
  r = await g.check(tx("PositionMarketFacet", "positionMarketUpdatePrice", [1n, 1n]), who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 900n * E18, now: true }]);
  assert.equal((await g.check(tx("ExchangeFacet", "exchangeListHero", [7n, 2n, 1n]), who)).items, 1);
  assert.equal((await g.check(tx("AuctionFacet", "auctionCreate", [[HERO, HERO + 1n], 2n, 10n, 1n, 0n, 60n, 60n]), who)).items, 2);
  await refused(g, tx("BazaarFacet", "bazaarList", [LP_ID, 2n, 1n]), /hand over or sell its LP or stakes/);
  // a loan offer: whoever takes it gets the principal
  assert.deepEqual((await g.check(tx("NftLoanFacet", "nftLoanCreateOffer", [1n, 1n, E18, 100n, 3600n, 0n], { value: E18 }), who)).costs, [{ id: 1n, amount: E18, now: false }]);
  await refused(g, tx("NftLoanFacet", "nftLoanCreateOffer", [1n, 1n, 3n * E18, 100n, 3600n, 0n], { value: 0n }), /at most 2 game ETH/);
});

// S2 of the 78d93b3 audit: a deny-list let the Sendlings group's accept, take, lend and fuel moves through for visitors,
// unpriced. The diamond rule is an allow-list by facet now; these fail for any world facet nobody classified.
/** A zero value for any ABI parameter, fixed-size arrays filled to their length. */
const zero = (p) => (p.baseType === "tuple" ? p.components.map(zero) : p.baseType === "array" ? Array.from({ length: p.arrayLength > 0 ? p.arrayLength : 0 }, () => zero(p.arrayChildren)) : fill(p));
test("cast (S2): every facet of the world is classified, on the cast (CAST_FACETS) or kept off it (OFF_CAST)", () => {
  const names = [...WORLD_JSON.core.facets, ...WORLD_JSON.modules.flatMap((m) => m.facets)];
  const unclassified = names.filter((n) => !CAST_FACETS.has(n) && !OFF_CAST.has(n));
  assert.deepEqual(unclassified, [], `classify these facets in game/gate/cast.mjs: on the cast (CAST_FACETS, every move then passes the price and argument rules) or off it (OFF_CAST, with why): ${unclassified.join(", ")}`);
  const both = names.filter((n) => CAST_FACETS.has(n) && OFF_CAST.has(n));
  assert.deepEqual(both, []);
  for (const n of [...CAST_FACETS, ...OFF_CAST.keys()]) assert.ok(names.includes(n), `${n} is classified but isn't in lib/world.json`);
});

test("cast (S2): a facet kept off the cast refuses every non-view move a visitor could ask for, whatever its arguments", async () => {
  const { g } = guard();
  let checked = 0;
  for (const f of FACETS.filter((f) => OFF_CAST.has(f.name))) {
    for (const fn of new Interface(f.abi).fragments.filter((x) => x.type === "function" && !x.constant)) {
      const name = `${f.name}.${fn.name}`;
      if (PRICED[name] || KEEPS[name] || SAFE.has(name)) continue; // classified one by one
      const data = new Interface([fn]).encodeFunctionData(fn.name, fn.inputs.map(zero));
      await assert.rejects(g.check({ from: CAST[0], to: W.diamond, data }, who), (e) => e instanceof CastRefusal && /doesn't play|doesn't touch|doesn't make that purchase/.test(e.message), name);
      checked++;
    }
  }
  assert.ok(checked > 60, `checked ${checked}`);
});

test("cast (S2): the audit's moves are refused for visitors: offersAccept, rentalTake, wardrobeLend, sendlingFuel", async () => {
  const { g } = guard();
  const off = async (facet, fn, args) => {
    const i = new Interface(abiOf(facet));
    const frag = i.getFunction(fn);
    await refused(g, { from: CAST[0], to: W.diamond, data: i.encodeFunctionData(frag, args ?? frag.inputs.map(zero)) }, new RegExp(`doesn't play ${facet}`));
  };
  await off("OffersFacet", "offersAccept");
  await off("OffersFacet", "offersPlaceItem");
  await off("RentalFacet", "rentalTake");
  await off("RentalFacet", "rentalExtendAccept");
  await off("WardrobeLendFacet", "wardrobeLend", [1n, 1n, 9n, 2_000_000_000n, true, 0n]);
  await off("WardrobeLendFacet", "wardrobeAcceptLoan");
  await off("SendlingFuelFacet", "sendlingFuel");
  await off("WorkshopFacet", "workshopRush");
  // a facet on the cast still goes through
  assert.equal((await g.check(tx("LedgerFacet", "ledgerDepositSend", [E18]), who)).fn, "LedgerFacet.ledgerDepositSend");
});

// #1 of the f4d8199 check: RhAccountsLinkFacet sat on the cast, and rhLinkAccept takes only a Send ID (a uint), so the
// address rule never saw it: a visitor offered a cast wallet from their own account and had the cast accept, and the
// wallet (and the items the cast gathered into it) belonged to the visitor's Send ID for good.
test("cast (#1): a cast wallet never accepts a link into the visitor's Send ID, nor any other link move", async () => {
  const { g } = guard();
  await refused(g, tx("RhAccountsLinkFacet", "rhLinkAccept", [7n]), /doesn't play RhAccountsLinkFacet .*linking a wallet hands a cast wallet to the visitor's Send ID for good/);
  const link = new Interface(abiOf("RhAccountsLinkFacet"));
  for (const fn of link.fragments.filter((x) => x.type === "function" && !x.constant)) {
    await refused(g, { from: CAST[0], to: W.diamond, data: link.encodeFunctionData(fn, fn.inputs.map(zero)) }, /doesn't play RhAccountsLinkFacet/);
  }
  assert.ok(OFF_CAST.has("RhAccountsLinkFacet") && !CAST_FACETS.has("RhAccountsLinkFacet"));
});

// #11 of the f4d8199 check: the per-function rule covered only OFF_CAST, so a facet kept on the cast still let through
// moves nobody had looked at (nftLoanAccept handed a cast item to a visitor's loan offer, unpriced and uncounted). Every
// non-view function of every facet on the cast is now classified one by one, and one nobody classified is refused.
/** How check() classes one function of a CAST_FACETS facet: [class, why] (null: unclassified). */
const classOf = (name, fnName) => {
  const deny = DIAMOND_DENY.find(([re]) => re.test(name));
  if (deny) return ["deny", deny[1]];
  if (CAST_REFUSED.has(name)) return ["refused", CAST_REFUSED.get(name)];
  if (PRICED[name]) return ["priced", "priced"];
  if (KEEPS[name]) return ["keeps", "keeps"];
  if (SAFE.has(name)) return ["safe", SAFE.get(name)];
  if (BUY_LIKE.test(fnName)) return ["buyLike", "a purchase with no price"];
  return null;
};
const castMoves = () => FACETS.filter((f) => CAST_FACETS.has(f.name)).flatMap((f) => new Interface(f.abi).fragments.filter((x) => x.type === "function" && !x.constant).map((fn) => ({ facet: f.name, fn, name: `${f.name}.${fn.name}` })));

test("cast (#11): every non-view function of every facet on the cast is priced, kept, safe (with why) or refused (with why)", async () => {
  const counts = {};
  const unclassified = [];
  for (const m of castMoves()) {
    const c = classOf(m.name, m.fn.name);
    if (!c) {
      unclassified.push(m.name);
      continue;
    }
    counts[c[0]] = (counts[c[0]] ?? 0) + 1;
    if (c[0] === "safe" || c[0] === "refused") assert.ok(typeof c[1] === "string" && c[1].length > 20, `${m.name}: a reason`);
  }
  assert.deepEqual(unclassified, [], `classify these in game/gate/cast.mjs (PRICED, KEEPS, SAFE with why, or CAST_REFUSED with why): ${unclassified.join(", ")}`);
  assert.ok(counts.safe > 150 && counts.refused > 80 && counts.priced > 50, JSON.stringify(counts));
  // no function in two classes, and every entry names a function the world has
  const names = new Set(FACETS.flatMap((f) => new Interface(f.abi).fragments.filter((x) => x.type === "function").map((x) => `${f.name}.${x.name}`)));
  for (const n of [...SAFE.keys(), ...CAST_REFUSED.keys(), ...Object.keys(PRICED), ...Object.keys(KEEPS)]) assert.ok(names.has(n), `${n} is classified but isn't a function of the world`);
  for (const n of SAFE.keys()) assert.ok(!CAST_REFUSED.has(n) && !PRICED[n] && !KEEPS[n], `${n}: safe and something else`);
  for (const n of CAST_REFUSED.keys()) assert.ok(!PRICED[n] && !KEEPS[n], `${n}: refused and priced`);
});

test("cast (#11): every refused function is refused by the guard, saying why, whatever its arguments", async () => {
  const { g } = guard();
  let n = 0;
  for (const m of castMoves().filter((m) => CAST_REFUSED.has(m.name))) {
    const data = new Interface([m.fn]).encodeFunctionData(m.fn.name, m.fn.inputs.map(zero));
    const why = CAST_REFUSED.get(m.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await assert.rejects(g.check({ from: CAST[0], to: W.diamond, data }, who), (e) => e instanceof CastRefusal && new RegExp(`doesn't make that move for visitors \\(${m.name}\\): ${why}`).test(e.message), m.name);
    n++;
  }
  assert.ok(n > 80, `refused ${n}`);
  await refused(g, tx("TreasureFacet", "treasureMint", [CAST[0], 1n, 1n]), /only the diamond's owner may: the cast holds no such role/);
});

test("cast (#11): a function nobody classified is refused, and the classification test names it", async () => {
  const { g } = guard();
  const name = "HeroFacet.heroChangeName";
  const why = SAFE.get(name);
  assert.equal((await g.check(tx("HeroFacet", "heroChangeName", [5n, "Rex"]), who)).fn, name, "classified: it goes through");
  SAFE.delete(name);
  try {
    await refused(g, tx("HeroFacet", "heroChangeName", [5n, "Rex"]), /doesn't make that move for visitors \(HeroFacet\.heroChangeName\): nobody has classified it yet/);
    assert.deepEqual(castMoves().filter((m) => !classOf(m.name, m.fn.name)).map((m) => m.name), [name], "the walk finds it");
  } finally {
    SAFE.set(name, why);
  }
});

const valueViews = (env = {}) =>
  guard({
    env: { PRACTICE_CAST_PAY_SEND_MAX: "1000", PRACTICE_CAST_PAY_ETH_MAX: "2", ...env },
    views: {
      nftLoanDue: () => ({ total: E18 + E18 / 10n }),
      lendVaultLoan: (id) => ({ id, borrower: id === 1n ? CAST[0] : PLAYER, tokenId: HERO }),
      lendVaultDue: () => ({ total: E18 / 2n }),
      bnplPlan: (id) => ({ id, buyer: id === 1n ? CAST[0] : PLAYER, currency: 2n, price: 900n * E18, paid: 300n * E18 }),
      bnplSchedule: () => ({ nextAmount: 200n * E18 }),
      arenaBasicAt: (id) => ({ id, cost: id === 9n ? 5000n * E18 : 100n * E18 }),
      arenaHillAt: (id) => ({ id, cost: 200n * E18 }),
      rugEscrowGet: (id) => ({ id, creator: id === 1n ? CAST[2] : PLAYER, asset: 1n, seized: 2n * E18, refunded: 0n }),
    },
  });
const itf = (name) => new Interface(abiOf(name));
const call = (name, fn, args, o = {}) => ({ from: o.from ?? CAST[0], to: W.diamond, data: itf(name).encodeFunctionData(fn, args), ...(o.value ? { value: "0x" + o.value.toString(16) } : {}) });

test("cast (#11): a pledge to a visitor's loan offer counts the item; a repayment pays at most what is owed, and only the cast's own debt", async () => {
  const { g } = valueViews();
  // Pepe pledges to you (the place asks for it): the NFT is put up, counted against the day's items
  let r = await g.check(tx("NftLoanFacet", "nftLoanAccept", [3n, HERO]), who);
  assert.deepEqual(r.costs, [{ id: HERO, amount: 1n, now: true }]);
  assert.equal(r.items, 1);
  await refused(g, tx("NftLoanFacet", "nftLoanAccept", [3n, LP_ID]), /hand over or sell its LP or stakes/);
  // the cast repays its loan: principal and interest to the lender, priced at the loan's own due
  r = await g.check(tx("NftLoanFacet", "nftLoanRepay", [3n]), who);
  assert.deepEqual(r.costs, [{ id: 1n, amount: E18 + E18 / 10n, now: false }]);
  // the cast as lender takes the NFT pledged to it
  assert.equal((await g.check(tx("NftLoanFacet", "nftLoanClaimDefault", [3n]), who)).items, 0);
  // the hall: a repayment of the visitor's own loan would pay off the visitor's debt
  await refused(g, call("LendVaultFacet", "lendVaultRepay", [2n, E18]), /repays only its own hall loans/);
  r = await g.check(call("LendVaultFacet", "lendVaultRepay", [1n, (1n << 255n)]), who);
  assert.deepEqual(r.costs, [{ id: 1n, amount: E18 / 2n, now: false }], "capped at what is owed");
  assert.equal((await g.check(call("LendVaultFacet", "lendVaultBorrow", [HERO, E18]), who)).items, 1, "a pledge to the hall is an item put up");
  assert.equal((await g.check(call("LendVaultFacet", "lendVaultSurrender", [1n]), who)).items, 1);
  // a plan: anyone may pay any plan, so only the cast's own, at what is due
  await refused(g, call("BnplFacet", "bnplPay", [2n]), /pays only its own plans/);
  await refused(g, call("BnplFacet", "bnplPayOff", [2n]), /pays only its own plans/);
  assert.deepEqual((await g.check(call("BnplFacet", "bnplPay", [1n]), who)).costs, [{ id: 2n, amount: 200n * E18, now: false }]);
  assert.deepEqual((await g.check(call("BnplFacet", "bnplPayOff", [1n]), who)).costs, [{ id: 2n, amount: 600n * E18, now: false }]);
});

test("cast (#11): SEND or ETH into a pot the visitor draws from is priced and capped per move; a pot no place funds is refused", async () => {
  const { g } = valueViews();
  // a wager the visitor's hero may win: the arena's cost
  assert.deepEqual((await g.check(call("ArenaFacet", "arenaEnterBasic", [5n, 1n]), who)).costs, [{ id: 2n, amount: 100n * E18, now: false }]);
  assert.deepEqual((await g.check(call("ArenaFacet", "arenaFightHill", [5n, 2n]), who)).costs, [{ id: 2n, amount: 200n * E18, now: false }]);
  await refused(g, call("ArenaFacet", "arenaFightBasic", [5n, 9n]), /at most 1,000 SEND in one move/);
  // pots and pools
  assert.deepEqual((await g.check(call("BribeFacet", "bribeDeposit", [1n, 1n, 2n, 900n * E18, 100n]), who)).costs, [{ id: 2n, amount: 900n * E18, now: false }]);
  await refused(g, call("BribeFacet", "bribeDeposit", [1n, 1n, 2n, 1001n * E18, 100n]), /at most 1,000 SEND/);
  await refused(g, call("AirdropFacet", "airdropCreate", ["0x" + "11".repeat(32), 5000n * E18, 9_999_999_999n]), /at most 1,000 SEND/);
  assert.deepEqual((await g.check(call("GrantFacet", "grantFund", [E18, 10n * E18]), who)).costs, [{ id: 1n, amount: E18, now: false }, { id: 2n, amount: 10n * E18, now: false }]);
  await refused(g, call("StreamFacet", "streamFund", [3n * E18], { value: 3n * E18 }), /at most 2 game ETH/);
  await refused(g, call("CurveFacet", "curveSell", [1n, 2000n * E18, 0n]), /at most 1,000 SEND/);
  await refused(g, call("AggregatorFacet", "aggregatorSellSend", [2000n * E18, 0n, 100n]), /at most 1,000 SEND/);
  // a launch the cast filed: a backers' split it posts as refunder is counted at once; on another's only the office's own
  // split goes through (T21, below), never one the visitor wrote
  assert.deepEqual((await g.check(call("RugEscrowFacet", "rugEscrowPostRefundRoot", [1n, "0x" + "22".repeat(32), 10n]), who)).costs, [{ id: 1n, amount: 2n * E18, now: true }]);
  await refused(g, call("RugEscrowFacet", "rugEscrowPostRefundRoot", [2n, "0x" + "22".repeat(32), 10n]), /posts only the office's own backers' split/);
  // pots no place asks the cast to fund
  await refused(g, call("AirdropFacet", "airdropTopUp", [1n, E18]), /adds the cast's SEND to a drop the visitor picks/);
  await refused(g, call("PartyFacet", "partyStart", [E18, 10, 1, 0n, 600, 0n]), /drops its host's SEND for whoever catches it/);
});

// --- round 3 of the c0b2dc9 check: R2, R6, R7, R8, R9, R10 ----------------------------------------------------

// R2: rugEscrowPostRefundRoot cost nothing for any launch the cast didn't file, so a visitor had the cast refunder
// post a split of a third player's seized escrow paying the visitor, and claimed it from their own wallet.
// T21 of the a00ccec check (the owner's decision 10: "Let the place's own backers' split on another player's breached
// launch through. Allow only recipients the chain itself names as that escrow's backers, never a visitor-picked one"):
// R2's fix refused the place's own split on a third player's launch, so only the rugging creator could drive Dave.
const RUG_LEAF = (diamond) => (id, k, account, weight) => keccak256(concat([keccak256(AbiCoder.defaultAbiCoder().encode(["address", "uint256", "uint256", "address", "uint256"], [diamond, id, k, account, weight]))]));
function rugGuard() {
  return guard({
    views: {
      rugEscrowGet: (id) => ({ id, creator: id === 1n ? CAST[2] : id === 2n ? PLAYER : OUTSIDER, refunder: CAST[3], asset: 1n, seized: 2n * E18, refunded: 0n, status: 2 }),
      rugEscrowLeaf: RUG_LEAF(W.diamond), // LibFrRugEscrow.leaf: bound to this diamond and this escrow, double-hashed
    },
  });
}
/** The place's BACKERS and its own tree() (rugEscrow.js, run as written), read from its source. */
const RUG_PLACE = (() => {
  const src = readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", "rugEscrow.js"), "utf8");
  const idx = (name) => Number(new RegExp(`^const ${name} = (\\d+);$`, "m").exec(src)[1]);
  const list = /^const BACKERS = \[((?:\[[A-Z]+, \d+n\](?:, )?)+)\];$/m.exec(src)[1];
  const backers = [...list.matchAll(/\[([A-Z]+), (\d+)n\]/g)].map((m) => [idx(m[1]), BigInt(m[2])]);
  assert.match(src, /const sp = await split\(id\);\n\s*return asRefunder\(e, "rugEscrowPostRefundRoot", \[id, sp\.t\.root, sp\.total\]/, "rugEscrow.js posts its own split");
  assert.match(src, /view\("RugEscrowViewFacet", "rugEscrowLeaf", \[id, BigInt\(k\), C\.accounts\[i\], w\]\)/, "rugEscrow.js builds its leaves from the escrow's own view");
  const code = /^const pairHash = [\s\S]*?^}$/m.exec(src)[0];
  const tree = new Function("keccak256", "concat", `${code}\nreturn tree;`)(keccak256, concat);
  return { backers, tree };
})();
/** The place's own split of escrow `id`, as rugEscrow.js split() builds it, with its own tree(). */
function placeSplit(id, backers = RUG_PLACE.backers) {
  const leaves = backers.map(([i, w], k) => RUG_LEAF(W.diamond)(id, BigInt(k), CAST[i - 1], w));
  return { root: RUG_PLACE.tree(leaves).root, total: backers.reduce((n, [, w]) => n + w, 0n) };
}
const post = (id, root, total) => call("RugEscrowFacet", "rugEscrowPostRefundRoot", [id, root, total], { from: CAST[3] });

test("cast (R2): any other split is posted only for a launch the cast filed, counted at once; on anyone else's it is refused", async () => {
  const { g } = rugGuard();
  const theirs = "0x" + "22".repeat(32); // a split the visitor's own page wrote
  // Rugger's launch (the cast's): the split counts at once, as before
  assert.deepEqual((await g.check(post(1n, theirs, 1n), who)).costs, [{ id: 1n, amount: 2n * E18, now: true }]);
  // a third player's launch: refused, whatever split the visitor's page wrote
  await assert.rejects(g.check(post(3n, theirs, 1n), who), (e) => e instanceof CastRefusal && /posts only the office's own backers' split \(Pepe 5, Paper Hands 3, Merlina 2 parts\) for a launch it didn't file \(escrow #3 is /.test(e.message) && e.data.recipient === OUTSIDER.toLowerCase());
  // and on the visitor's own launch too (T21: never a visitor-picked recipient; silence returns it to them anyway)
  await assert.rejects(g.check(post(2n, theirs, 1n), who), /for a launch it didn't file \(escrow #2 is /);
  await assert.rejects(g.check(post(2n, theirs, 1n), { ...who, player: null }), /for a launch it didn't file/);
});

test("cast (T21): the office's own backers' split goes through on any launch, a third player's included; a visitor-picked one is refused", async () => {
  assert.deepEqual(RUG_PLACE.backers, RUG_BACKERS, "the guard's backers are the place's BACKERS (Pepe 5, Paper Hands 3, Merlina 2)");
  for (let n = 1; n <= 7; n++) {
    const leaves = Array.from({ length: n }, (_, i) => keccak256("0x" + (i + 1).toString(16).padStart(2, "0")));
    assert.equal(merkleRoot(leaves), RUG_PLACE.tree(leaves).root, `the guard's root is the page's tree(), ${n} leaves`);
  }
  const { g } = rugGuard();
  // the place's own split, on a third player's breached launch (and the visitor's own, and Rugger's): it pays only the
  // cast, so nothing is counted
  for (const id of [3n, 2n, 1n]) {
    const sp = placeSplit(id);
    assert.deepEqual((await g.check(post(id, sp.root, sp.total), who)).costs, [], `escrow #${id}`);
    assert.deepEqual((await g.check(post(id, sp.root, sp.total), { ...who, player: null })).costs, [], `escrow #${id}, no playing address`);
  }
  // anything else on the third player's launch is a split the visitor picked: refused
  const sp = placeSplit(3n);
  const picked = [
    ["the visitor paid instead of Pepe", { root: RUG_PLACE.tree([RUG_LEAF(W.diamond)(3n, 0n, PLAYER, 5n), RUG_LEAF(W.diamond)(3n, 1n, CAST[2], 3n), RUG_LEAF(W.diamond)(3n, 2n, CAST[5], 2n)]).root, total: 10n }],
    ["the visitor alone", { root: RUG_LEAF(W.diamond)(3n, 0n, PLAYER, 1n), total: 1n }],
    ["the place's backers at other weights", placeSplit(3n, [[7, 8n], [3, 1n], [6, 1n]])],
    ["the place's root with another total", { root: sp.root, total: 1n }],
    ["another escrow's split", placeSplit(1n)],
    ["the place's backers on another diamond", { root: RUG_PLACE.tree(RUG_PLACE.backers.map(([i, w], k) => RUG_LEAF(OUTSIDER)(3n, BigInt(k), CAST[i - 1], w))).root, total: 10n }],
  ];
  for (const [what, x] of picked) await assert.rejects(g.check(post(3n, x.root, x.total), who), (e) => e instanceof CastRefusal && /posts only the office's own backers' split/.test(e.message) && e.data.recipient === OUTSIDER.toLowerCase(), what);
  // a world without the whole cast can't build the office's split: refused, never guessed
  const short = createCastGuard({ net: "local", cfg: readConfig({ PUBLIC_ORIGIN: "https://play.example.test" }), world: async () => ({ ...W, cast: CAST.slice(0, 5) }), facets: async () => FACETS, read: async (m, [c]) => {
    const p = ALL.parseTransaction({ data: c.data });
    if (p.name === "rugEscrowGet") return ALL.encodeFunctionResult(p.fragment, [fill(p.fragment.outputs[0], { creator: OUTSIDER, asset: 1n, seized: E18 })]);
    return ALL.encodeFunctionResult(p.fragment, [RUG_LEAF(W.diamond)(...p.args)]);
  }, ethUnit: E18 });
  await assert.rejects(short.check({ ...post(3n, sp.root, sp.total), from: CAST[3] }, who), /posts only the office's own backers' split/);
});

// R7: feeLockerAdd was CREW (both arguments are numbers), but a locker handed to the cast keeps the payees the visitor
// set, so the cast's LP went into a forever lock paying its fees to the visitor.
test("cast (R7): the cast adds LP only to a locker whose every payee is the cast", async () => {
  const payees = { 1n: [CAST[3]], 2n: [CAST[3], CAST[0]], 3n: [CAST[3], PLAYER], 4n: [OUTSIDER] };
  const { g } = guard({ views: { feeLockerGet: (id) => ({ id, owner: CAST[3], open: true, forever: true, payees: payees[id], sharesBps: payees[id].map(() => 10_000n / BigInt(payees[id].length)) }) } });
  const add = (id) => call("FeeLockerFacet", "feeLockerAdd", [id, E18], { from: CAST[3] });
  assert.deepEqual((await g.check(add(1n), who)).costs, [], "Dave's own forever lock (the place's)");
  assert.deepEqual((await g.check(add(2n), who)).costs, []);
  await assert.rejects(g.check(add(3n), who), (e) => e instanceof CastRefusal && /adds LP only to a locker whose fees all go to the cast \(locker #3 pays /.test(e.message) && e.data.recipient === PLAYER.toLowerCase());
  await assert.rejects(g.check(add(4n), who), /locker #4 pays/);
  assert.ok(KEEPS["FeeLockerFacet.feeLockerAdd"] && !SAFE.has("FeeLockerFacet.feeLockerAdd"));
});

// R8: an early or emergency exit was 'OWN' safe, so stake (KEEPS, uncounted) → exit moved up to 75% of each stake into
// a pot the visitor draws from, or 25% to the treasury, and the measure saw SEND come back: nothing counted.
test("cast (R8): an early or emergency exit counts its penalty as paid out at once, at the position's own view", async () => {
  const { g } = guard({
    env: { PRACTICE_CAST_PAY_SEND_MAX: "1000000" },
    views: {
      ladderExitPreview: (id) => ({ matured: false, penalty: id === 9n ? 7_500_000n * E18 : 750_000n * E18, principalOut: 250_000n * E18 }),
      stakePosition: (id) => ({ id, exists: true, owner: CAST[2], amount: 1_000_000n * E18, earlyExitPenalty: 250_000n * E18 }),
    },
  });
  for (const fn of ["ladderEarlyExit", "ladderEmergencyWithdraw"]) {
    const r = await g.check(call("LadderFacet", fn, [4n], { from: CAST[2] }), who);
    assert.deepEqual(r.costs, [{ id: 2n, amount: 750_000n * E18, now: true }], fn);
    await refused(g, call("LadderFacet", fn, [9n], { from: CAST[2] }), /pays at most 1,000,000 SEND in one move .*7,500,000 SEND/);
  }
  const r = await g.check(call("StakingExitFacet", "stakeEarlyWithdraw", [3n], { from: CAST[2] }), who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 250_000n * E18, now: true }]);
  // counted when reserved; the measure then sees SEND come back (principal less the penalty) and adds nothing
  g.reserve(7, 0n, r);
  assert.equal(g.usage(7).paidSend, 250_000n * E18);
  assert.deepEqual(g.paidOut({ eth: 0n, send: 0n }, { eth: 0n, send: 750_000n * E18 }, 0n, r.costs), { eth: 0n, send: 0n });
  for (const fn of ["LadderFacet.ladderEarlyExit", "LadderFacet.ladderEmergencyWithdraw", "StakingExitFacet.stakeEarlyWithdraw"]) assert.ok(PRICED[fn] && !SAFE.has(fn), fn);
});

// R9: rhSetHandle was 'OWN' safe with no name rule: a visitor freed @Sendy and took it, or had the cast squat a
// SendRH.com member's reserved name. No place renames the cast (the ID Office's rename is the player's own move).
test("cast (R9): the cast never renames itself for a visitor; its rhJoin is still played (the name rule is in gate/index.mjs)", async () => {
  const { g } = guard();
  const RH = new Interface(abiOf("RhAccountsFacet"));
  await refused(g, { from: CAST[0], to: W.diamond, data: RH.encodeFunctionData("rhSetHandle", ["x123"]) }, /doesn't make that move for visitors \(RhAccountsFacet\.rhSetHandle\): no place renames the cast/);
  assert.equal((await g.check({ from: CAST[1], to: W.diamond, data: RH.encodeFunctionData("rhJoin", ["Rugger", 3, "0x"]) }, who)).fn, "RhAccountsFacet.rhJoin", "the places' cast sign-ups (wall.js, calls.js, lodge.js)");
  for (const place of ["wall", "calls", "lodge", "idoffice"]) {
    const src = readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", `${place}.js`), "utf8");
    assert.ok(!/sendAs\("RhAccountsFacet", "rhSetHandle"/.test(src), `${place}.js asks the cast to rename: un-refuse it with the name rule`);
  }
});

// R10: sequencerPost was 'moves no asset', but once the owner names a cast attester any visitor could post "down" and
// freeze the Credit Union's liquidations and borrowing for everyone, as often as it was cleared.
test("cast (R10): the cast never posts the sequencer beacon for a visitor; the place's own demo is a preflight read", async () => {
  const { g } = guard();
  const SEQ = new Interface(abiOf("SequencerFacet"));
  for (const down of [true, false]) await refused(g, { from: CAST[0], to: W.diamond, data: SEQ.encodeFunctionData("sequencerPost", [down]) }, /doesn't make that move for visitors \(SequencerFacet\.sequencerPost\): the beacon freezes the Credit Union/);
  // the place's cast posts are its "the contract refuses an un-named cast member" demos (expectRevert: the page's own
  // eth_estimateGas reverts first and the move is never sent, game/public/js/chain.js), and Sendy or Rugger once the
  // owner named him: T22 of the a00ccec check and U21 of the e099c46 one, a dry run (eth_call, nothing sent) on the
  // shared worlds, a real post only on this machine's own page (pressed in game/gate/test/cast-sequencer.test.mjs)
  const src = readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", "sequencer.js"), "utf8");
  assert.equal([...src.matchAll(/sendAs\("SequencerFacet", "sequencerPost", \[[^\]]*\], \{ from: C\.accounts\[/g)].length, 3, "the place's three cast posts");
  assert.match(src, /const shared = NET\.testnet \|\| NET\.visitor;\n\s*const sendyVerb = !sendyOn\n\s*\? verb\("Sendy tries to post",[^\n]*expectRevert: true/, "an un-named Sendy is the refusal demo");
  assert.match(src, /\n\s*: shared\n\s*\? verb\([^\n]*a free dry run of sequencerPost that sends nothing[^\n]*\n\s*await call\(G\.diamond, "SequencerFacet", "sequencerPost", \[!s\.down\], C\.accounts\[SENDY\]\);/, "on the shared worlds a named Sendy's post is only asked");
  assert.match(src, /\n\s*: verb\(s\.down \? "Sendy calls the all-clear"/, "this machine's own page posts for real");
  assert.match(src, /verb\("Rugger fakes an all-clear",[^\n]*\n[^\n]*expectRevert: true/);
  assert.match(src, /if \(shared\) \{\n\s*return verb\("Would Rugger's fake all-clear count\?",[^\n]*a free dry run of sequencerPost\(false\) that sends nothing[^\n]*\n\s*try \{\n\s*await call\(G\.diamond, "SequencerFacet", "sequencerPost", \[false\], C\.accounts\[RUGGER\]\);/, "on the shared worlds a named Rugger's post is only asked (U21)");
  const chain = readFileSync(path.join(ROOT, "game", "public", "js", "chain.js"), "utf8");
  assert.match(chain, /if \(!o\.onChain \|\| NET\.testnet \|\| NET\.visitor\) throw new TxError\(decoded, \{ preflight: true \}\);/, "a visitor's move that would revert is never sent");
});

// R6 (Decision 1 of the c0b2dc9 check; the owner, 2026-11-17: "Don't refuse them: the places need them. Price them
// instead"): cast votes were SAFE with costs [], so a visitor had seven cast members approve a grant to their own
// second wallet (up to 30% of the chest, 15M SEND) or win any bounty, outside every budget.
const DAY = 86_400n;
const SECOND = A(0xbeef2); // the visitor's second wallet
/** A world of grants and bounties for the votes to read: grantAt and bountyAt answer from these tables. */
function council({ env = {}, net = "local", clock = Date.now } = {}) {
  const grants = new Map();
  const bounties = new Map();
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env });
  const ALLI = ALL;
  const read = async (method, [c]) => {
    const p = ALLI.parseTransaction({ data: c.data });
    const out = p.name === "grantAt" ? grants.get(p.args[0]) : p.name === "bountyAt" ? bounties.get(p.args[0]) : null;
    if (!out) throw Object.assign(new Error("execution reverted"), { code: 3 });
    return ALLI.encodeFunctionResult(p.fragment, [fill(p.fragment.outputs[0], out)]);
  };
  const g = createCastGuard({ net, cfg, world: async () => W, facets: async () => FACETS, read, ethUnit: net === "testnet" ? 10n ** 15n : E18, clock });
  /** What grantPropose stores: the plan's totals (LibSendGrant: the sum of its milestones). */
  const propose = (id, proposer, recipient, plan) => grants.set(id, { proposer, recipient, ethTotal: plan.reduce((n, m) => n + m[0], 0n), sendTotal: plan.reduce((n, m) => n + m[1], 0n), status: 0 });
  /** One cast move for the visitor, as gate/index.mjs makes it: checked, then reserved. */
  const ask = async (data, from, w = who) => g.reserve(w.account, 0n, await g.check({ from, to: W.diamond, data }, w));
  return { g, cfg, grants, bounties, propose, ask };
}
const GRANT = itf("GrantFacet");
const BOUNTY = itf("BountyFacet");
const GAUGE = itf("GaugeFacet");

test("cast (R6): a FOR vote on a grant counts its whole payout, once per grant per Send ID; AGAINST and gauge votes count against a daily cap", async () => {
  assert.equal(readConfig({}).cast.votesPerAccountDay, 20, "the vote cap's default");
  const { g, propose, ask, bounties } = council({ env: { CAST_VOTES_PER_ACCOUNT_DAY: "3" } });
  propose(1n, PLAYER, CAST[4], [[E18, 2_000_000n * E18, 0n]]);
  // the price: the grant's milestones, SEND and ETH, decided at once (the vote itself moves nothing of the cast's)
  const r = await g.check({ from: CAST[0], to: W.diamond, data: GRANT.encodeFunctionData("grantVote", [1n, true]) }, who);
  assert.deepEqual(r.costs, [{ id: 2n, amount: 2_000_000n * E18, now: true, once: "grant:1" }, { id: 1n, amount: E18, now: true, once: "grant:1" }]);
  // six cast members FOR the same grant: counted once (it pays out once, however many vote)
  for (const c of [0, 2, 3, 4, 5, 6]) await ask(GRANT.encodeFunctionData("grantVote", [1n, true]), CAST[c]);
  assert.deepEqual([g.usage(7).paidSend, g.usage(7).paidEth, g.usage(7).moves, g.usage(7).votes], [2_000_000n * E18, E18, 6, 0]);
  // another Send ID asking about the same grant pays from its own budget
  await ask(GRANT.encodeFunctionData("grantVote", [1n, true]), CAST[1], { ...who, account: 8 });
  assert.equal(g.usage(8).paidSend, 2_000_000n * E18);
  // a bounty vote: the bounty's reward, once per bounty
  bounties.set(4n, { creator: OUTSIDER, rewardToken: 2n, reward: 500_000n * E18, status: 0 });
  for (const c of [3, 4, 0]) await ask(BOUNTY.encodeFunctionData("bountyVote", [4n, 0n]), CAST[c]);
  assert.equal(g.usage(7).paidSend, 2_500_000n * E18);
  // AGAINST and every gauge move: one each against the day's votes (3 here), no value
  assert.deepEqual((await g.check({ from: CAST[0], to: W.diamond, data: GRANT.encodeFunctionData("grantVote", [1n, false]) }, who)).costs, [{ id: 0n, amount: 1n, now: false, vote: true }]);
  await ask(GRANT.encodeFunctionData("grantVote", [1n, false]), CAST[1]);
  await ask(GAUGE.encodeFunctionData("gaugeVote", [1n, [1n, 2n], [5000n, 5000n]]), CAST[3]);
  await ask(GAUGE.encodeFunctionData("gaugeCommit", [2n, "0x" + "ab".repeat(32)]), CAST[4]);
  await assert.rejects(ask(GAUGE.encodeFunctionData("gaugeReveal", [2n, [1n], [10_000n], "0x" + "cd".repeat(32)]), CAST[4]), (e) => e instanceof CastRefusal && e.data.votes === true && /at most 3 gauge and against votes a day for you/.test(e.message));
  await assert.rejects(ask(GAUGE.encodeFunctionData("gaugeCancelCommit", [1n]), CAST[4]), /at most 3 gauge and against votes/);
  assert.equal(g.usage(7).votes, 3);
  assert.equal(g.usage(7).paidSend, 2_500_000n * E18, "votes are no value");
});

test("cast (R6): a vote's charge is given back only when every reservation holding it is refunded; a new day forgets it", async () => {
  let now = Date.UTC(2026, 10, 17, 12, 0);
  const { g, propose } = council({ clock: () => now });
  propose(1n, PLAYER, SECOND, [[0n, 3_000_000n * E18, 0n]]);
  const vote = async (c) => g.check({ from: CAST[c], to: W.diamond, data: GRANT.encodeFunctionData("grantVote", [1n, true]) }, who);
  // two votes on the same grant at once: the first charges, the second holds the same charge
  const a = g.reserve(7, 0n, await vote(0));
  const b = g.reserve(7, 0n, await vote(3));
  assert.equal(g.usage(7).paidSend, 3_000_000n * E18);
  // the first fails its preflight (nothing sent): the second, sent, still carries the charge
  g.refund(a);
  assert.equal(g.usage(7).paidSend, 3_000_000n * E18, "a refused vote can't strip the charge from one sent beside it");
  const c = g.reserve(7, 0n, await vote(4));
  assert.equal(g.usage(7).paidSend, 3_000_000n * E18, "still once");
  g.refund(c);
  g.refund(b);
  assert.equal(g.usage(7).paidSend, 0n, "no vote on it was sent: nothing is counted");
  assert.equal(g.usage(7).moves, 0);
  g.reserve(7, 0n, await vote(0));
  now += DAY_MS;
  assert.equal(g.usage(7).paidSend, 0n, "a new UTC day");
  g.reserve(7, 0n, await vote(3));
  assert.equal(g.usage(7).paidSend, 3_000_000n * E18, "counted again on the new day (an over-count, never an under-count)");
});
const DAY_MS = 86_400_000;

/** The places' own arguments, read from their source: what the Grants Council, the Bounty Billboard and the Town Hall send. */
function placeFlows() {
  const src = (n) => readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", `${n}.js`), "utf8");
  const grant = src("grant");
  const bounty = src("bounty");
  const gauge = src("gauge");
  // the scribe's desk: its default milestones (addRow(send, eth, days)) for its default recipient
  const rows = [...grant.matchAll(/^\s*addRow\("(\d+)", "(\d+)", (\d+)\);$/gm)].map((m) => [BigInt(m[2]) * E18, BigInt(m[1]) * E18, BigInt(m[3]) * DAY]);
  assert.ok(rows.length >= 1, "grant.js: the desk's default milestones");
  const to = Number(/let to = playerIndex\(\) === 5 \? 6 : (\d);/.exec(grant)?.[1]);
  // the council: every cast member but the player, Rugger and the proposer, FOR
  assert.match(grant, /if \(i === playerIndex\(\) \|\| i === 2\) continue; \/\/ Rugger abstains/);
  assert.match(grant, /sendAs\("GrantFacet", "grantVote", \[id, true\], \{ from: C\.accounts\[i\]/);
  // Merlina's own proposal
  const m = /verb\("Merlina proposes",[^\n]*\n\s*const from = C\.accounts\[(\d)\];[\s\S]{0,600}?sendAs\("GrantFacet", "grantPropose", \[C\.accounts\[(\d)\], IDEAS\[0\]\[1\], \[\[0n, ([\d_]+)n \* E18, 0n\]\]\]/.exec(grant);
  assert.ok(m, "grant.js: Merlina's proposal");
  // the Bounty Billboard: the pinned reward's default and the crowd that votes
  const reward = BigInt(/amountInput\("(\d+)", "Reward"/.exec(bounty)[1]) * E18;
  const crowd = JSON.parse(/async function crowdOf[\s\S]{0,200}?for \(const i of (\[[\d, ]+\])\)/.exec(bounty)[1]);
  assert.match(bounty, /sendAs\("BountyFacet", "bountyVote", \[id, target\], \{ from: C\.accounts\[i\]/);
  // the Town Hall: "Everyone votes", every cast member but the player and Rugger
  assert.match(gauge, /if \(i === playerIndex\(\) \|\| i === 2\) continue; \/\/ Rugger votes where the money is\n[\s\S]{0,600}?sendAs\("GaugeFacet", "gaugeVote", \[run\[0\]\.id, gs, ws\], \{ from,/);
  return { rows, to, merlina: { from: Number(m[1]), to: Number(m[2]), send: BigInt(m[3].replaceAll("_", "")) * E18 }, reward, crowd };
}
/** C.accounts[i] for a visitor: the visitor first, then the cast (gate/index.mjs practiceRpc's accounts()). */
const acct = (i) => (i === 0 ? PLAYER : CAST[i - 1]);

test("cast (R6): the places' own vote flows pass inside a fresh visitor's budget, on the practice world and the testnet", async () => {
  const f = placeFlows();
  for (const net of ["local", "testnet"]) {
    const { g, propose, bounties, ask } = council({ net }); // the default budgets
    // the Grants Council: the visitor proposes from their own wallet (no cast move), the council votes FOR
    propose(1n, PLAYER, acct(f.to), f.rows);
    let votes = 0;
    for (let i = 1; i <= 7; i++) if (i !== 2 && acct(i) !== PLAYER) (await ask(GRANT.encodeFunctionData("grantVote", [1n, true]), acct(i)), votes++);
    assert.equal(votes, 6, "the council's six voters");
    // Merlina proposes from her own account (the cast's own move), and the council votes on hers
    const plan = [[0n, f.merlina.send, 0n]];
    assert.equal((await g.check({ from: acct(f.merlina.from), to: W.diamond, data: GRANT.encodeFunctionData("grantPropose", [acct(f.merlina.to), "A new barn", plan]) }, who)).fn, "GrantFacet.grantPropose");
    propose(2n, acct(f.merlina.from), acct(f.merlina.to), plan);
    for (let i = 1; i <= 7; i++) if (i !== 2 && i !== f.merlina.from) await ask(GRANT.encodeFunctionData("grantVote", [2n, true]), acct(i));
    // the Bounty Billboard: the visitor pins the default reward, the crowd votes for the top entry
    bounties.set(1n, { creator: PLAYER, rewardToken: 2n, reward: f.reward, status: 0 });
    for (const i of f.crowd) await ask(BOUNTY.encodeFunctionData("bountyVote", [1n, 0n]), acct(i));
    // the Town Hall: everyone votes, 50/50 between the first two fields
    for (let i = 1; i <= 7; i++) if (i !== 2) await ask(GAUGE.encodeFunctionData("gaugeVote", [BigInt(i), [0n, 1n], [5000n, 5000n]]), acct(i));
    const sum = f.rows.reduce((n, r) => n + r[1], 0n) + f.merlina.send + f.reward;
    assert.deepEqual([g.usage(7).paidSend, g.usage(7).votes], [sum, 6], net);
    assert.ok(sum <= g.caps.account[2n] / 2n, `${net}: the places' votes take at most half a fresh visitor's day (${sum / E18} of ${g.caps.account[2n] / E18} SEND)`);
  }
});

test("cast (R6): a large grant to the visitor's second wallet is counted at its payout, and refused past the budgets", async () => {
  // the seeded chest is 50,000,000 SEND: the biggest ask is 30% of it
  const big = [[0n, 15_000_000n * E18, 0n]];
  // the testnet: past the cast's per-move cap (5,000,000 SEND), refused before anything is sent
  let w = council({ net: "testnet" });
  w.propose(1n, PLAYER, SECOND, big);
  await assert.rejects(w.ask(GRANT.encodeFunctionData("grantVote", [1n, true]), CAST[0]), (e) => e instanceof CastRefusal && e.data.priced === true && /a cast vote counts the payout it decides, and the cast backs at most 5,000,000 SEND in one move for a visitor \(GrantFacet\.grantVote decides 15,000,000 SEND\)/.test(e.message));
  assert.equal(w.g.usage(7).moves, 0);
  // and two grants of 4,000,000 each fit the per-move cap but not the day's 10,000,000 together with a third
  for (const id of [2n, 3n, 4n]) w.propose(id, PLAYER, SECOND, [[0n, 4_000_000n * E18, 0n]]);
  for (const id of [2n, 3n]) for (const c of [0, 2, 3]) await w.ask(GRANT.encodeFunctionData("grantVote", [id, true]), CAST[c]);
  assert.equal(w.g.usage(7).paidSend, 8_000_000n * E18);
  await assert.rejects(w.ask(GRANT.encodeFunctionData("grantVote", [4n, true]), CAST[0]), (e) => e.data.paidOut === true && /paid out what it pays for you today \(10,000,000 SEND\) \(a cast vote counts the payout it decides\)/.test(e.message));
  // a vote on a grant already counted still goes through (it adds nothing; T8: even once the day is used up)
  await w.ask(GRANT.encodeFunctionData("grantVote", [2n, true]), CAST[4]);
  // the practice world: counted at its payout, once for the whole council, and the day's budget bounds the sum
  w = council({ env: { PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY: "40000000" } });
  for (const id of [1n, 2n, 3n]) w.propose(id, PLAYER, SECOND, big);
  for (const id of [1n, 2n]) for (const c of [0, 2, 3, 4, 5, 6]) await w.ask(GRANT.encodeFunctionData("grantVote", [id, true]), CAST[c]);
  assert.equal(w.g.usage(7).paidSend, 30_000_000n * E18, "two 15M grants, six cast votes each");
  await assert.rejects(w.ask(GRANT.encodeFunctionData("grantVote", [3n, true]), CAST[0]), (e) => e.data.paidOut === true);
  // a bounty the visitor entered: its reward counts the same way
  w.bounties.set(1n, { creator: OUTSIDER, rewardToken: 2n, reward: 20_000_000n * E18, status: 0 });
  await assert.rejects(w.ask(BOUNTY.encodeFunctionData("bountyVote", [1n, 3n]), CAST[3]), (e) => e.data.paidOut === true);
  // and an ETH bounty against the ETH budget (50 game ETH a day on practice)
  w.bounties.set(2n, { creator: OUTSIDER, rewardToken: 1n, reward: 51n * E18, status: 0 });
  await assert.rejects(w.ask(BOUNTY.encodeFunctionData("bountyVote", [2n, 0n]), CAST[3]), /at most 10 game ETH in one move/);
});

// T8 of the a00ccec check (the owner's decision 5: "A vote on a grant or bounty already charged today for that Send ID
// costs nothing more, so it is never refused for budget"): the vote whose own charge brought the day exactly to the cap
// stopped the rest of the crowd or the council ("the cast has paid out what it pays for you today"), so the visitor's
// day paid the bounty's whole reward and the bounty never got the three votes bountyComplete needs.
test("cast (T8): once a vote's own charge fills the day exactly, the rest of the crowd and the council still vote; nothing new gets past", async () => {
  const f = placeFlows();
  const five = BigInt(/\["5M", "(\d+)"\]/.exec(readFileSync(path.join(ROOT, "game", "public", "js", "game", "play", "bounty.js"), "utf8"))[1]) * E18;
  // the testnet, a fresh Send ID's 10,000,000 SEND day, and everyone's day 20,000,000 here (the global budget's turn)
  const { g, bounties, propose, ask } = council({ net: "testnet", env: { CAST_PAID_SEND_GLOBAL_DAY: "20000000" } });
  assert.equal(g.caps.account[2n], 2n * five, "the testnet's day is two of the Billboard's 5M preset");
  // the Billboard's crowd on two 5M bounties: the first voter on #2 brings the day to exactly 10M, and the rest vote
  for (const id of [1n, 2n]) bounties.set(id, { creator: PLAYER, rewardToken: 2n, reward: five, status: 0 });
  for (const id of [1n, 2n]) for (const i of f.crowd) await ask(BOUNTY.encodeFunctionData("bountyVote", [id, 0n]), acct(i));
  assert.deepEqual([g.usage(7).paidSend, g.usage(7).moves], [2n * five, 2 * f.crowd.length], "every crowd vote went out; each reward counted once");
  // a vote on a bounty not counted yet, and any other move, meet the used-up day as before
  bounties.set(3n, { creator: PLAYER, rewardToken: 2n, reward: E18, status: 0 });
  await assert.rejects(ask(BOUNTY.encodeFunctionData("bountyVote", [3n, 0n]), acct(f.crowd[0])), (e) => e instanceof CastRefusal && e.data.paidOut === true && /paid out what it pays for you today \(10,000,000 SEND\)/.test(e.message));
  await assert.rejects(ask(I.LedgerFacet.encodeFunctionData("ledgerDepositSend", [E18]), CAST[0]), (e) => e.data.paidOut === true);
  // the Council on another Send ID's day: a 5M bounty, then a 5M grant whose first FOR vote fills both its day and
  // everyone's 20M exactly
  const other = { ...who, account: 8 };
  bounties.set(4n, { creator: PLAYER, rewardToken: 2n, reward: five, status: 0 });
  await ask(BOUNTY.encodeFunctionData("bountyVote", [4n, 0n]), acct(f.crowd[0]), other);
  propose(5n, PLAYER, acct(f.to), [[0n, five, 0n]]);
  let votes = 0;
  for (let i = 1; i <= 7; i++) if (i !== 2) (await ask(GRANT.encodeFunctionData("grantVote", [5n, true]), acct(i), other), votes++);
  assert.equal(votes, 6, "the council's six FOR votes all went out");
  assert.equal(g.usage(8).paidSend, 2n * five);
  // everyone's day is used up: a new Send ID's first vote is refused on the global budget
  bounties.set(6n, { creator: PLAYER, rewardToken: 2n, reward: E18, status: 0 });
  await assert.rejects(ask(BOUNTY.encodeFunctionData("bountyVote", [6n, 0n]), acct(f.crowd[0]), { ...who, account: 9 }), (e) => e.data.global === true && /paid out all it pays for visitors today/.test(e.message));
});
