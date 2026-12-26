// The Sendlings modules as the 3D world reads and plays them (contracts/sendlings/SENDLING.md, WARDROBE.md), through
// the game's own paths: view() for reads (quietly: a screen redrawing itself never counts in the Codex), rhAct() for
// every relayable move (relayed by the game server for a signed-in Send ID, so email accounts play without a
// wallet; see move() for the moves the relay's gas cap can't carry), sendAs() for the moves the relay never carries
// (a staked adoption moves SEND; the Pocket's moves are an ERC-20 wallet's own, SENDLINGPOCKET.md), each inside act()
// (toasts, sounds, XP, the activity feed).
import { NET, call, iface, onTx, rpc } from "../../chain.js";
import { keccak256, toUtf8Bytes } from "/vendor/ethers.min.js";
import { G, act, me, quietly, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { RH, rhAct, rhApi, rhRelayOff, rhSignedIn } from "../../sendrh/rh.js";
import { onArrived } from "./arrived.js";
import { gearOf } from "./elements.js";
import { SLOTS, allPages, big, evmBlockOf, normalizeSendling, seasonLedgerId, SEASON_TO_SLOT, wardrobeLedgerId, withdrawDryRun } from "./data.js";

export const hasSendlings = () => Boolean(P.world?.modules?.sendling && G.diamond);
export const hasWardrobe = () => Boolean(P.world?.modules?.wardrobe && G.diamond);
export const hasSeasons = () => Boolean(P.world?.modules?.season && G.diamond);
export const hasPocket = () => Boolean(P.world?.modules?.sendlingPocket && G.diamond);
export const hasDayCare = () => Boolean(P.world?.modules?.dayCare && G.diamond);
export const hasStats = () => Boolean(P.world?.modules?.sendlingStats && G.diamond);
const acct = () => BigInt(RH.account || 0);
const S = "SendlingViewFacet";
const R = "SendlingRulesViewFacet";
const W = "WardrobeViewFacet";
export const STATUS = { SEALED: 1, OPENING: 2, OPENED: 3, ADOPTED: 4, SENT: 5 };

/** Reads that never count as the player's own (the screens and the HUD read for themselves). */
const q = (contract, fn, args = []) => quietly(() => view(contract, fn, args))();

/** One view per argument list, as JSON-RPC batches of 50 (one call each if the node won't batch). */
export async function viewMany(contract, fn, argsList) {
  const ai = iface(contract);
  const out = [];
  for (let at = 0; at < argsList.length; at += 50) {
    const part = argsList.slice(at, at + 50);
    const body = part.map((args, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ from: me(), to: G.diamond, data: ai.encodeFunctionData(fn, args) }, NET.testnet ? "latest" : "pending"] }));
    try {
      const res = await (await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!Array.isArray(res)) throw new Error("no batch");
      const byId = new Map(res.map((r) => [r.id, r]));
      out.push(
        ...part.map((_, i) => {
          const r = byId.get(i + 1);
          if (!r || r.error) throw new Error(r?.error?.message ?? "missing answer");
          return ai.decodeFunctionResult(fn, r.result);
        }),
      );
    } catch {
      out.push(...(await Promise.all(part.map(async (args) => [await q(contract, fn, args)].flat()))));
    }
  }
  return out;
}

/** Every box and Sendling a Send ID holds (sendlingIdsOf pages 1,000 serials at a time, read until the last). */
export const idsOf = (account = RH.account) => allPages((from) => q(S, "sendlingIdsOf", [BigInt(account), from, 1000n]));

export const accountOf = (account = RH.account) => q(S, "sendlingAccount", [BigInt(account)]);
/** Every Sendling's stats (SENDLINGSTATS.md): an adopted Sendling's skills, levels, base Shine and Frenship clock (stats.js). */
export const statsViewOf = (id) => q("SendlingStatsViewFacet", "sendlingStatsOf", [big(id)]);
/** The rarity (1–10) and base Shine each of an opened box's ten choices rolled. */
export const statsChoicesOf = (id) => q("SendlingStatsViewFacet", "sendlingStatsChoicesOf", [big(id)]);
/** Frenship and its clock for an adopted Sendling (SendlingPlayFacet.sendlingPlayOf; module sendlingPlay). */
export const hasPlay = () => Boolean(P.world?.modules?.sendlingPlay && G.diamond);
export const playViewOf = (id) => q("SendlingPlayFacet", "sendlingPlayOf", [big(id)]);
/** A Sendling's element, gear tier and skill-tree picks (SendlingElementsFacet; module sendlingElements). */
export const hasElements = () => Boolean(P.world?.modules?.sendlingElements && G.diamond);
export const elementViewOf = (id) => q("SendlingElementsFacet", "sendlingElementOf", [big(id)]);
/** A Sendling's element set: whether its holder got it, and its eleven wardrobe types (module sendlingElementSets). */
export const hasElementSets = () => Boolean(P.world?.modules?.sendlingElementSets && G.diamond);
export const elementSetOf = (id) => q("SendlingElementSetsFacet", "sendlingElementSetOf", [big(id)]);
/** The element each of an opened box's ten choices has. */
export const elementChoicesOf = (id) => q("SendlingElementsFacet", "sendlingElementChoicesOf", [big(id)]);
/** The skill and boost of up to 500 wardrobe types from `from` on. */
export const typeSkillsFrom = (from) => q("SendlingStatsViewFacet", "wardrobeTypeSkillsOf", [BigInt(from), 500n]);
export const infoOf = (id) => q(S, "sendlingInfo", [big(id)]);
export const choicesOf = (id) => q(S, "sendlingChoices", [big(id)]);
export const wornOf = async (id) => (hasWardrobe() ? [...(await q(W, "wardrobeWornOf", [big(id)]))].map(big) : Array(SLOTS).fill(0n));
export const loadoutOf = (id) => q(W, "wardrobeLoadoutOf", [big(id)]);
export const looksOf = (id) => q(W, "wardrobeLooksOf", [big(id)]);
export const treatsInfo = () => q(R, "sendlingTreats");
export const tintPacks = () => q(R, "sendlingTintPacks");
/** Whether the signed-in Send ID may give Sendling `id` the name now, as sendlingName checks it: [ok, why] (T16). */
export const nameAvailableFor = (name, id, account = RH.account) => q(R, "sendlingNameAvailableFor", [name, BigInt(account || 0), big(id)]);
/** The Sendling name `name` is held for (sendlingNameHeldFor of its key: the name with A–Z lowered, hashed), 0 for none. */
export const nameHeldFor = (name) => q(R, "sendlingNameHeldFor", [keccak256(toUtf8Bytes(String(name).replace(/[A-Z]/g, (c) => c.toLowerCase())))]);
/** block.number as a contract reads it now ({ n, parent }: data.js evmBlockOf; the parent chain's on Robinhood Chain). */
export const blockClock = async () => evmBlockOf(await rpc("eth_getBlockByNumber", ["latest", false]));

/**
 * A Sendling's look as the world card carries it ({ id, name, level, tint, eyeShape, eyeColour, worn, element, gear,
 * style }), from its record and, with the elements module, its sendlingElementOf view.
 */
export function lookOf(info, worn, el = null) {
  const gear = el ? gearOf(el) : {};
  return normalizeSendling({ id: info.id, name: info.name, level: Number(info.level), tint: Number(info.tint), eyeShape: Number(info.traits[4]), eyeColour: Number(info.traits[5]), worn, element: el ? Number(el.element) : null, ...gear });
}

/**
 * What the HUD and the sheet need about the player: { account, active (bigint), look (the active Sendling's, or
 * null), info (its record) }. Null without the module or a Send ID.
 */
export async function readMine() {
  if (!hasSendlings() || !(RH.account > 0)) return null;
  const a = await accountOf();
  const id = big(a.active);
  if (!id) return { account: a, active: 0n, look: null, info: null };
  const [info, worn, care, el] = await Promise.all([infoOf(id), wornOf(id).catch(() => Array(SLOTS).fill(0n)), dayCareOf(id), hasElements() ? elementViewOf(id).catch(() => null) : null]);
  return { account: a, active: id, look: lookOf(info, worn, el), info, care, element: el };
}

/** Sendling `id`'s Day Care stay while it stays ({ until, nextPat, owed, pats, friendship }), else null (or no Day Care). */
export async function dayCareOf(id) {
  if (!hasDayCare()) return null;
  const v = await q("SendlingDayCareViewFacet", "dayCareOf", [big(id)]).catch(() => null);
  return v?.staying ? { until: Number(v.until), nextPat: Number(v.nextPat), owed: Number(v.owed), pats: Number(v.pats), friendship: Number(v.friendship) } : null;
}

/**
 * The treats the player can feed: { list (sendlingTreats), held: { kind: count } } at `from`, the address a feed burns
 * from (the calling wallet; a relayed feed burns the Send ID's vault's).
 */
export async function treatsHeld(from) {
  const list = [...(await treatsInfo())];
  const ok = from && !/^0x0+$/i.test(from);
  const rows = ok ? await viewMany("LedgerFacet", "balanceOf", list.map((t) => [from, big(t.ledgerId)])) : [];
  const held = {};
  list.forEach((t, i) => (held[Number(t.kind)] = ok ? big(rows[i][0]) : 0n));
  return { list, held };
}

/**
 * Every wardrobe type the Send ID has (owned in a wallet or its vault, or borrowed): wardrobeHoldingsOf, one read per
 * 500 types (S11 of the 78d93b3 audit: one wardrobeHeldOf per catalogue type, on every paint, was ~600 calls a draw).
 * Shared by the HUD and the sheet, and kept HELD_MS (long enough for one paint: a friend's piece is there the next time
 * you look), or until one of your own moves lands (any of them may dress, lend, buy or move an item) or the game server
 * gives you a piece (arrived.js). [{ typeId, ledgerId, owned, borrowed, inVault }]
 */
const HELD_MS = 20_000;
const heldCache = { key: null, at: 0, p: null };
export const forgetHeld = () => void (heldCache.p = null);
onTx((t) => t?.status && forgetHeld());
onArrived(forgetHeld);
export function wardrobeHoldings(account = RH.account) {
  const key = String(account);
  if (heldCache.p && heldCache.key === key && Date.now() - heldCache.at < HELD_MS) return heldCache.p;
  Object.assign(heldCache, { key, at: Date.now() });
  const p = (async () => {
    const out = [];
    for (let from = 1n, pages = 0; from !== 0n && pages < 64; pages++) {
      const [list, next] = await q(W, "wardrobeHoldingsOf", [BigInt(account), from, 500n]);
      for (const x of list) out.push({ typeId: Number(x.typeId), ledgerId: wardrobeLedgerId(x.typeId), owned: big(x.owned), borrowed: big(x.borrowed), inVault: big(x.inVault ?? 0) });
      from = big(next);
    }
    return out;
  })();
  heldCache.p = p;
  p.catch(() => heldCache.p === p && forgetHeld());
  return p;
}
/** The wardrobe types among `typeIds` the Send ID has to put on (from wardrobeHoldings: one read, shared). */
export async function wardrobeHeld(typeIds, account = RH.account) {
  if (!hasWardrobe() || !typeIds.length) return [];
  const want = new Set(typeIds.map(Number));
  return (await wardrobeHoldings(account)).filter((x) => want.has(x.typeId));
}

/** The Season Hall items the Send ID holds now (seasonHoldingsOf, this season and up to eleven before): [{ itemId, piece, slot }]. */
export async function seasonHeld(account = RH.account) {
  if (!hasSeasons()) return [];
  const [s] = await q("SeasonsViewFacet", "seasonNow");
  const cur = Number(s);
  const seasons = Array.from({ length: Math.min(cur, 12) }, (_, i) => cur - i).filter((k) => k > 0);
  const rows = (await Promise.all(seasons.map((k) => q("SeasonsViewFacet", "seasonHoldingsOf", [BigInt(account), BigInt(k)])))).flat();
  return rows
    .filter((r) => big(r.inVault) + big(r.inWallets) > 0n)
    .map((r) => {
      const itemId = Number(r.itemId);
      const idx = itemId & 0xff;
      return { itemId, piece: seasonLedgerId(itemId), slot: idx >= 252 ? 3 : SEASON_TO_SLOT[idx] };
    })
    .filter((x) => x.slot != null);
}

/** The account's own Season Hall look ({ head, face, back, trail } item ids). */
export async function seasonLoadout(account = RH.account) {
  if (!hasSeasons() || !(account > 0)) return {};
  const lo = await q("SeasonsViewFacet", "seasonLoadout", [BigInt(account)]);
  return { head: Number(lo.head ?? lo[0]), face: Number(lo.face ?? lo[1]), back: Number(lo.back ?? lo[2]), trail: Number(lo.trail ?? lo[3]) };
}

// --- the moves (each one act(): its toast, sound and XP float) -------------------------------------------
const go = (label, fn, o = {}) => act(label, fn, { sound: "success", ...o });
/**
 * A relayable move: relayed for a signed-in Send ID. A move that earns XP needs room for the earn (about
 * 3.1M gas left: LibSendPower's EARN_GAS_NEEDED), which can put its estimate over the relay's gas cap
 * (glue RELAY_GAS_CAP); the relay then says so (422, gasCap) and the player's own wallet sends it instead (on the
 * practice world a visitor's wallet signs without a pop-up; a walletless email account is asked to connect one).
 */
async function move(contract, fn, args, o = {}) {
  if (await overRelayCap(contract, fn, args)) return sendAs(contract, fn, args, o);
  try {
    return await rhAct(contract, fn, args, o);
  } catch (e) {
    if (e?.body?.gasCap) return sendAs(contract, fn, args, o); // (the cap changed under us)
    throw e;
  }
}
/** The relay's gas cap (game/sendrh/glue.mjs RELAY_GAS_CAP): a relay whose estimate is over it is refused. */
const RELAY_GAS_CAP = 3_000_000n;
let operatorP = null;
/** Would the relay refuse this move for its gas? (The estimate the relay itself makes, from the operator.) */
async function overRelayCap(contract, fn, args) {
  if (!rhSignedIn() || rhRelayOff() || !(RH.account > 0)) return false;
  operatorP ??= rhApi("status").then((s) => s.operator ?? null, () => null);
  const from = await operatorP;
  if (!from) return false;
  try {
    const data = iface("RhAccountsFacet").encodeFunctionData("rhRelay", [BigInt(RH.account), iface(contract).encodeFunctionData(fn, args)]);
    return BigInt(await rpc("eth_estimateGas", [{ from, to: G.diamond, data }])) > RELAY_GAS_CAP;
  } catch {
    return false; // a refusal: rhAct's own free check says why
  }
}

// (o: act()'s options: the first-Sendling present passes { quiet: true }, its own loader shows each step)
export const claimStarter = (o) => go("🎁 Free Toy Box claimed", () => move("SendlingFacet", "sendlingClaimStarter", [], { label: "🎁 Claim my free Toy Box" }), o);
export const openBox = (id, o) => go("📦 Toy Box opened", () => move("SendlingFacet", "sendlingOpen", [big(id)], { label: "📦 Open the Toy Box" }), o);
export const settleBox = (id, o) => go("🎲 Settled: ten Sendlings to choose from", () => move("SendlingFacet", "sendlingSettle", [big(id)], { label: "🎲 Settle the Toy Box" }), o);
/** Adopting a staked choice moves SEND from the wallet, so the wallet signs it; an unstaked one is relayed. */
export const adopt = (id, choice, staked) =>
  go("💛 Adopted!", () => (staked ? sendAs("SendlingFacet", "sendlingAdopt", [big(id), BigInt(choice)], { label: "💛 Adopt a Sendling (staked)" }) : move("SendlingFacet", "sendlingAdopt", [big(id), BigInt(choice)], { label: "💛 Adopt a Sendling" })), { win: true });
export const nameIt = (id, name) => go(`🏷️ Named ${name}`, () => move("SendlingCareFacet", "sendlingName", [big(id), name], { label: "🏷️ Name the Sendling" }));
export const setActive = (id) => go(big(id) ? "▶ You play as it now" : "⏹ You play as no Sendling", () => move("SendlingCareFacet", "sendlingSetActive", [big(id)], { label: big(id) ? "▶ Play as this Sendling" : "⏹ Stop playing as it" }));
export const feed = (id, kind, name) => go(`😋 Yum: ${name}`, () => move("SendlingJobsFacet", "sendlingFeedTreat", [big(id), Number(kind)], { label: `🍪 Feed a ${name}` }));
/** Takes branch `branch` of tier `tier` of Sendling `id`'s skill tree, for good: `power` is what it unlocks. */
export const pickElement = (id, tier, branch, power) => go(`✨ ${power} unlocked`, () => move("SendlingElementsFacet", "sendlingElementPick", [big(id), Number(tier), Number(branch)], { label: `✨ Unlock ${power}` }), { win: true });
export const equip = (id, slot, piece, name) => go(`👕 ${name} on`, () => move("WardrobeFacet", "wardrobeEquip", [big(id), Number(slot), big(piece)], { label: `👕 Put on ${name}` }));
export const unequip = (id, slot, name) => go(`🧺 ${name} off`, () => move("WardrobeFacet", "wardrobeUnequip", [big(id), Number(slot)], { label: `🧺 Take off ${name}` }));
/**
 * Puts a piece on at `slot`, filling `fills` (its slots: a two-handed toy both hands). Putting on never swaps on the
 * chain (WardrobeSlotTaken), so whatever those slots hold comes off first, each piece once: `worn` is the Sendling's
 * worn[16] now and `nameOf(piece)` names what comes off. Each is its own move; a refused take-off stops it there.
 */
export async function putOn(id, slot, fills, piece, name, worn = [], nameOf = () => "a piece") {
  const seen = new Set();
  for (const s of fills) {
    const there = big(worn[s]);
    if (!there || there === big(piece) || seen.has(String(there))) continue;
    seen.add(String(there));
    if (!(await unequip(id, s, await nameOf(there)))) return null;
  }
  return equip(id, slot, piece, name);
}
export const saveLook = (id, name, items) => go(`📸 Saved “${name}”`, () => move("WardrobeLookFacet", "wardrobeSaveLook", [big(id), name, items.map(big)], { label: `📸 Save the look ${name}` }));
export const wearLook = (id, lookId, name) => go(`🪞 Wearing “${name}”`, () => move("WardrobeLookFacet", "wardrobeWearLook", [big(id), big(lookId)], { label: `🪞 Wear ${name}` }));

// --- the Pocket (module sendlingPocket, SENDLINGPOCKET.md) ---------------------------------------------------------
// ERC-20s a Sendling carries, in the pocket contract (never the diamond). Both moves are the holding Send ID's wallet's
// own (never relayed): a deposit pulls from the calling wallet, which approves the pocket contract (not the diamond).
const PK = "SendlingPocketFacet";
/** { pocket (the contract's address), maxTokens, paused } */
export const pocketConfig = () => q(PK, "sendlingPocketConfig");
/** What Sendling `id`'s pocket holds: [{ token, amount }]. */
export const pocketOf = async (id) => [...(await q(PK, "sendlingPocketOf", [big(id)]))].map((r) => ({ token: r.token ?? r[0], amount: big(r.amount ?? r[1]) }));
/** An ERC-20's symbol, decimals and what `who` holds and has allowed `spender` (any standard token: the stand-in's ABI). */
export async function tokenFacts(token, who = me(), spender = null) {
  const c = (fn, args = []) => call(token, "MockSendToken", fn, args).catch(() => null);
  const [symbol, decimals, balance, allowed] = await Promise.all([c("symbol"), c("decimals"), who ? c("balanceOf", [who]) : null, who && spender ? c("allowance", [who, spender]) : null]);
  return { symbol: symbol ?? "?", decimals: decimals == null ? 18 : Number(decimals), balance: big(balance), allowed: big(allowed) };
}
/** The practice world's $SEND stand-in (an ERC-20 with the real one's 1% transfer fee), if this world has one. */
export const practiceToken = () => P.world?.contracts?.MockSendToken ?? null;
/**
 * Puts `amount` (base units) of `token` from your wallet into Sendling `id`'s pocket: approves the pocket contract for
 * exactly that when its allowance is short (one wallet move), then the deposit (another). What arrived is credited.
 */
export function pocketDeposit(id, token, amount, label = "tokens") {
  return go(`👛 ${label} into the pocket`, async () => {
    const { pocket } = await pocketConfig();
    const from = me();
    const { allowed } = await tokenFacts(token, from, pocket);
    if (allowed < big(amount)) await sendAs("MockSendToken", "approve", [pocket, big(amount)], { to: token, label: `👛 Let the Sendling's pocket take ${label}` });
    return sendAs(PK, "sendlingPocketDeposit", [big(id), token, big(amount)], { label: `👛 Put ${label} in the pocket` });
  });
}
/** Takes `amount` of `token` out of Sendling `id`'s pocket, to the wallet holding it (your wallet's own move). */
export const pocketWithdraw = (id, token, amount, label = "tokens") => go(`👛 ${label} out of the pocket`, () => sendAs(PK, "sendlingPocketWithdraw", [big(id), token, big(amount)], { label: `👛 Take ${label} out of the pocket` }));
/**
 * A dry run of taking `amount` of `token` out of Sendling `id`'s pocket, from your wallet (an eth_call: nothing is
 * sent): { ok, sent }. A forfeit is offered only when this fails or leaves some behind (#9 of the f4d8199 check); a
 * read that couldn't run (a gate's limit, a dropped connection) throws instead of reading as a failure (R29).
 */
export async function pocketWithdrawDryRun(id, token, amount) {
  return withdrawDryRun(() => call(G.diamond, PK, "sendlingPocketWithdraw", [big(id), token, big(amount)], me()));
}
/** Gives up all of `token` in the pocket (a token that won't come out would block the Send-off): the wallet's own move. */
export const pocketForfeit = (id, token, label = "a token") => go(`🗑️ ${label} given up`, () => sendAs(PK, "sendlingPocketForfeit", [big(id), token], { label: `🗑️ Give up ${label} in the pocket` }));
