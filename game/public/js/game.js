// The game's shared context: who is playing, the cast of local accounts, the
// world's diamond, and `act()`, which wraps every on-chain action with the
// game's feedback (toasts, XP, quests, Codex mastery, the activity feed).
import { C, FacetCutAction, LEDGER, NET, TxError, ZeroAddress, bytecodeOf, call, iface, loupe, nameAddress, nameOf, onSendStart, onTx, selectorsOf, send, spaced } from "./chain.js";
import { SFX } from "./sfx.js";
import { P, gainXP, logTx, master, save, today, track } from "./state.js";
import { confetti, h, toast } from "./ui.js";
import { guestPrompt, isGuest } from "./engine/guest.js";
import { stepStart, stepsDone, cheer } from "./engine/placekit.js";
import { nextStepFor } from "./engine/placekit-core.js";
import { go } from "./nav.js";

let Music = null;
import("./engine/music.js").then((m) => (Music = m.Music)).catch(() => {});

/** One character per built-in test account. */
export const CAST = [
  { emoji: "🧑‍🚀", name: () => P.name || "You", role: "The player: that's you" },
  { emoji: "🚀", name: () => "Sendy", role: "Your apprentice, heir to your pocket diamond's crown" },
  { emoji: "🦹", name: () => "Rugger", role: "A would-be thief who never stops trying" },
  { emoji: "🧻", name: () => "Paper Hands", role: "A nervous trader" },
  { emoji: "💎", name: () => "Diamond Dave", role: "A whale who never sells" },
  { emoji: "🧑‍🌾", name: () => "Farmer Send", role: "Runs the farm stand" },
  { emoji: "🧙", name: () => "Merlina", role: "A mage who loves the arena" },
  { emoji: "🐸", name: () => "Pepe the Hodler", role: "Buys every launch" },
];
export const castOf = (addr) => C.accounts.findIndex((a) => a.toLowerCase() === String(addr).toLowerCase());
/** The player's address: their own wallet on the testnet, their own account on the shared practice world, else the chosen character. */
export const me = () => C.accounts[NET.testnet || NET.visitor ? 0 : P.player ?? 0];
export const who = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/**
 * A testnet player signed in to Send Town with email only (sendrh/shell.js) has
 * no wallet: me() is the zero address. Their SendRH taps are relayed; anything
 * that needs the player's own signature says so (and G.needWallet offers the
 * wallet connect) instead of failing on chain.
 */
export const walletless = () => NET.testnet && String(me()).toLowerCase() === ZeroAddress;
function walletError(from) {
  if (!NET.testnet || String(from).toLowerCase() !== ZeroAddress) return null;
  G.needWallet?.();
  return Object.assign(new Error("Connect a wallet to play this: it moves SEND or ETH, or needs your own wallet's signature. You're signed in with email, so connect a wallet (the ✉️ pill) and play on."), { userFacing: true, needWallet: true });
}

export const G = {
  diamond: null,
  owner: null,
  pendingOwner: null,
  facets: [], // loupe, annotated
  refreshers: new Set(),
  busy: false,
  acting: 0, // > 0 while a player's action runs (reads inside it count in the Codex)
  quiet: 0, // > 0 while the game reads for itself (the map's badges): those reads never count, even mid-action
  sendId: () => 0, // the player's Send ID (sendrh/rh.js sets it: rh.js imports this file, not the other way round)
};

/** Moves whose XP a play layer already floated itself, keyed by their logs array (every copy of a receipt shares it). */
export const pointsShown = new WeakSet();

export function nameCast() {
  // an email-only player is the zero address: never name "nobody (0x0)" after them
  CAST.forEach((c, i) => C.accounts[i] && C.accounts[i] !== ZeroAddress && nameAddress(C.accounts[i], `${c.emoji} ${c.name()}`));
  for (const [name, addr] of Object.entries(P.world.contracts ?? {})) nameAddress(addr, name);
  if (P.world.diamond) nameAddress(P.world.diamond, "💎 The Send diamond");
  // the world's keeper (its deployer and owner): on the testnet a wallet of its own, on the practice chain the player
  const keeper = C.manifest?.owner;
  if (keeper && castOf(keeper) < 0) nameAddress(keeper, "👑 The world's keeper");
  for (const p of P.pockets ?? []) namePocket(p);
  if (P.world.contracts.MockSendToken) nameAddress(P.world.contracts.MockSendToken, "🪙 $SEND (stand-in)");
  if (P.world.contracts.SendFaucet) nameAddress(P.world.contracts.SendFaucet, "🚰 $SEND faucet");
}

/**
 * A module's key in the diamond (its pause switch, and its escrow in the ledger), as each module's library
 * defines it: "kingdoms.<id>", "farms.<id>", "frontier.<id>", Send Town's "sendrh.<name>" (rhCalls → "sendrh.calls"),
 * the season module's own "season", AirDrop Parties' "party", and the Sendlings' "sendlings.<id>"
 * (contracts/sendlings/SENDLINGS.md). The ledger has no key (it is the ledger); uri cards hold nothing.
 */
export function moduleKey(m) {
  if (m.id === "ledger") return "ledger";
  if (m.id === "uri") return null;
  if (m.group === "SendRH") return `sendrh.${m.id.replace(/^rh/, "").replace(/^./, (c) => c.toLowerCase())}`;
  if (m.group === "Send Seasons" || m.group === "Sendy's Universe") return m.id;
  if (m.group === "Sendlings") return `sendlings.${m.id}`;
  return `${m.group === "Kingdoms" ? "kingdoms" : m.group === "Send Frontier" ? "frontier" : "farms"}.${m.id}`;
}

/** Which district a facet address belongs to. */
export function facetGroup(addr) {
  if (addr.toLowerCase() === String(G.diamond).toLowerCase()) return { group: "immutable", label: "Immutable (compiled into the diamond)" };
  const name = Object.entries(P.world.contracts).find(([, a]) => a.toLowerCase() === addr.toLowerCase())?.[0];
  if (!name) return { group: "unknown", label: nameOf(addr) };
  if (C.world.core.facets.includes(name)) return { group: "core", label: name, name };
  const mod = C.world.modules.find((m) => m.facets.includes(name));
  if (mod) {
    const group = mod.group === "Kingdoms" ? "kingdoms" : mod.group === "Send Farms" ? "farms" : mod.group === "Send Frontier" ? "frontier" : mod.group === "SendRH" || mod.group === "Send Seasons" ? "town" : mod.group === "Sendlings" ? "sendlings" : "send";
    return { group, label: `${mod.title}: ${name}`, name, module: mod.id };
  }
  return { group: "lab", label: `Forge lab: ${name}`, name };
}

/**
 * The world is built before anyone plays: on the testnet by
 * scripts/deploy-testnet.ts, on the practice chain by the server on a fresh
 * save, both from lib/forge-world.ts. The page takes it from the manifest.
 */
export function applyWorld(m = C.manifest) {
  if (!m) return false;
  P.world = {
    diamond: m.diamond,
    contracts: { ...m.contracts, MockSendToken: m.sendToken, SendFaucet: m.faucet },
    modules: Object.fromEntries(Object.entries(m.modules).map(([id, n]) => [id, { at: 0, selectors: n }])),
    seeded: { cast: true },
    seeds: m.seeds ?? {},
  };
  G.diamond = m.diamond;
  LEDGER.diamond = m.diamond;
  if (NET.testnet || NET.visitor) P.player = 0; // you are your wallet (or your own practice account)
  return true;
}

/** Re-reads the diamond's loupe and owner. */
export async function readDiamond() {
  if (!G.diamond) return;
  const [facets, owner, pending] = await Promise.all([
    loupe(G.diamond),
    call(G.diamond, "OwnershipFacet", "owner").catch(() => ZeroAddress),
    call(G.diamond, "OwnershipFacet", "pendingOwner").catch(() => ZeroAddress),
  ]);
  G.owner = owner;
  G.pendingOwner = pending;
  G.facets = facets.map((f) => ({
    ...f,
    ...facetGroup(f.facet),
    signatures: f.selectors.map((s) => C.selectors.get(s)?.signature ?? s),
  }));
  P.stats.faces = G.facets.reduce((n, f) => n + f.selectors.length, 0);
}

export function refreshAll() {
  for (const fn of G.refreshers) fn();
}

// --- the activity feed: every transaction the game sends --------------------------
const sameAddr = (a, b) => Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();
onTx((r) => {
  // the faucet is not a diamond function, so sendAs never sees it: a drip the player took (from any button) is theirs in the Codex
  if (r.status === 1 && r.fn === "drip" && sameAddr(r.to, P.world.contracts?.SendFaucet) && sameAddr(r.from, me())) master(fnId("SendFaucet", "drip"), null, 5);
  if (r.timeTravel) {
    logTx({ label: `⏩ Time machine: +${Math.round(r.timeTravel / 3600)} h`, ok: true, events: [] });
    return;
  }
  logTx({
    label: r.label ?? "Transaction",
    from: r.from ? nameOf(r.from) : "",
    to: r.to ? nameOf(r.to) : "",
    ok: r.status === 1,
    gas: r.gasUsed?.toString() ?? "0",
    block: r.block,
    hash: r.hash,
    events: (r.logs ?? []).map((l) => l.name).filter(Boolean),
    error: r.error?.text,
  });
});

const errorSeen = () => (P.days[today()] ??= { quests: [], bonus: false }).errors ??= [];

/**
 * Runs an on-chain action with game feedback.
 * @param o.xp       XP for success
 * @param o.quest    quest key to advance on success
 * @param o.feature  Codex feature id(s) mastered on success
 * @param o.near     element to pop the XP from
 * @param o.win      celebrate with confetti
 * @param o.okText   toast text on success (default: label)
 * @param o.quiet    no success toast or sound: the screen that asked shows the step itself (a failure still says so)
 * @param o.expectRevert  the point is to watch it fail (raids, traps): a revert is a success for the player
 * @param o.onFail   told a failure as { text, say, label, onGo } (what went wrong, what happened to the player's coins,
 *                   and the next step when there is somewhere to go), so the button that was pressed can say it beside
 *                   itself (ui-game.js verb); the toast says it either way
 *
 * While it runs, every transaction it sends shows as a step under the HUD ("Step 2: Deposit $SEND into the ledger":
 * engine/placekit.js stepStart), so a move of several transactions says where it is.
 */
/** A transaction's label as a step's words: its own when the place gave one, else its function's name spaced out. */
const stepWords = (s) => (s.label && !/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+( on your pocket diamond)?$/.test(s.label) ? s.label : spaced(s.fn ?? String(s.label ?? "Sending").split(".").pop()));
/** The building whose page is open ("staking"), or null: a failure's next step never sends you where you already are. */
const placeNow = () => document.querySelector?.(".scene[data-loc]")?.dataset.loc ?? null; // (a page with no such lookup, a test's stand-in: nowhere)
/** A failure, said once in a toast (with its next step as a button) and handed to the button that was pressed. */
function sayFailure(o, text, next) {
  next ??= { say: "" };
  const onGo = next.route ? () => go(next.route) : null;
  o.onFail?.({ text, say: next.say, label: next.label ?? null, onGo });
  toast(h("span", text, next.say ? ` ${next.say}` : "", next.label ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `${next.label}: takes you there`, onclick: onGo }, `${next.label} →`) : null), { kind: "bad", ms: next.label ? 8000 : undefined });
}
/** Every move that earns XP says so: "+57 XP" over the button (unless its place already floated it). */
function showEarned(moved, near) {
  const id = G.sendId();
  if (!id) return;
  let n = 0;
  for (const logs of moved) {
    if (pointsShown.has(logs)) continue;
    for (const l of logs) if (l?.name === "RhPointsAwarded" && Number(l.args?.account) === id) n += Number(l.args.amount);
  }
  if (n > 0) import("./engine/juice.js").then((j) => j.floatText(near ?? document.body, `+${n.toLocaleString("en-US")} XP`, { kind: "xp" })).catch(() => {});
}

export async function act(label, fn, o = {}) {
  if (isGuest()) return guestPrompt(), null; // exploring with no account: sign up first
  if (G.busy && !o.concurrent) {
    toast("One thing at a time: your last move is still going.", { kind: "gold" });
    return null;
  }
  // a concurrent action (a raid) runs alongside one in flight: only whoever took the lock may release it
  o.label = label;
  const owner = !G.busy;
  G.busy = true;
  G.acting++;
  document.documentElement.classList.add("is-busy");
  const moved = []; // the logs of every transaction this action sends, for the XP it earned
  let sent = 0; // how many of its transactions went through (a later step's failure says the earlier ones stand)
  const off = onTx((t) => (t?.status === 1 && !t.timeTravel && sent++, t?.status && t.logs?.length && moved.push(t.logs)));
  const offStart = owner ? onSendStart((t) => stepStart(stepWords(t))) : () => {};
  let ok = false;
  try {
    const r = await fn();
    if (o.expectRevert) {
      toast(`🤔 ${label}: that went through, though it was expected to fail.`, { kind: "gold" });
    } else {
      if (!o.quiet) {
        SFX.play(o.sound ?? "success");
        toast(o.okText ?? `✅ ${label}`);
      }
      if (o.win) {
        confetti(innerWidth / 2, innerHeight / 3);
        Music?.sting("victory");
        cheer({ kind: "win", title: "You did it!", sub: label, tier: "small" }); // (Sendy pops in at the edge: engine/celebrate.js)
      }
      award(o);
      setTimeout(() => showEarned(moved, o.near)); // after the button's own float, which may already say it
    }
    ok = true;
    return r ?? true;
  } catch (err) {
    if (err instanceof TxError) {
      if (err.cancelled) {
        toast("👛 Canceled in your wallet: nothing was sent.", { kind: "gold" });
        return null;
      }
      const seen = errorSeen();
      if (!seen.includes(err.decoded.name)) {
        seen.push(err.decoded.name);
        track("error", 1);
      }
      if (err.needSignIn) {
        // the public game's cast acts only for a signed-in Send ID: one press to sign in (or get one)
        toast(h("span", `🔑 ${err.decoded.text}. `, h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Sign in to keep playing", onclick: () => G.needSignIn?.() }, "Sign in")), { kind: "gold", ms: 7000 });
        return null;
      }
      // a verb whose point is the contract's refusal (a raid, a trap) succeeds on that refusal alone: never on the game
      // server's (err.guard: the cast doesn't make that move for a visitor, a budget, sign in), which is not the
      // contract's answer and is shown and scored as what it is (V20 of the 27fd58f check)
      if (o.expectRevert && !err.guard) {
        SFX.play("shield");
        toast(`🛡️ ${o.revertText ?? "Blocked by the contract"}: ${err.decoded.text}`, { kind: "gold", ms: 5200 });
        award(o);
        ok = true; // (the refusal was the point)
        return null;
      }
      // in plain words: what it was, what happened to the player's coins, and where to go when there is somewhere to go
      sayFailure(o, `${err.guard ? "⛔" : "⛔ That didn't go through:"} ${err.decoded.text}`, nextStepFor({ name: err.decoded.name, text: err.decoded.text, guard: err.guard, mined: !err.guard && !err.preflight }, { place: placeNow(), sent }));
      return null;
    }
    if (!err.userFacing) console.error(err);
    sayFailure(o, `⚠️ ${err.message ?? err}`, err.userFacing ? { say: "" } : nextStepFor({ name: "Unknown", text: String(err.message ?? err) }, { place: placeNow(), sent }));
    return null;
  } finally {
    off();
    offStart?.();
    if (owner) stepsDone(ok);
    G.acting--;
    if (owner) {
      G.busy = false;
      document.documentElement.classList.remove("is-busy");
    }
    await readDiamond().catch(() => {});
    save();
    refreshAll();
    G.refreshNav?.();
  }
}

function award(o) {
  if (o.feature) for (const f of [o.feature].flat()) master(f, o.near, 0);
  if (o.quest) track(o.quest, o.questAmount ?? 1, o.near);
  if (o.xp) gainXP(Math.round(o.xp * repeatFactor(o.label)), o.near);
}

/** XP for doing the same thing again today tapers off (full for the first three, then half, then a tenth). */
function repeatFactor(label = "") {
  const day = (P.days[today()] ??= { quests: [], bonus: false });
  day.done ??= {};
  const n = (day.done[label] = (day.done[label] ?? 0) + 1);
  return n <= 3 ? 1 : n <= 10 ? 0.5 : 0.1;
}

/** The functions mastered in the Codex: `fn:<Contract>.<function>`. */
export const fnId = (contract, fn) => `fn:${contract}.${fn}`;

/**
 * A send to the diamond. When the player sends it, the function is marked in
 * the Codex; a cast member's send ({ from }) is theirs, not the player's.
 */
export function sendAs(contract, fn, args = [], extra = {}) {
  const from = extra.from ?? me();
  const noWallet = walletError(from);
  if (noWallet) return Promise.reject(noWallet);
  return send({ from, to: extra.to ?? G.diamond, contract, fn, args, value: extra.value, onChain: extra.onChain, label: extra.label ?? `${contract}.${fn}` }).then((r) => {
    if (String(from).toLowerCase() === String(me()).toLowerCase()) master(fnId(contract, fn), null, 5);
    return r;
  });
}
/**
 * Wraps a redraw so its reads are the game's, not the player's: a station
 * redrawing itself (after an action, or on the 15 s tick while a wallet
 * pop-up waits) never fills in the Codex.
 */
export const quietly = (draw) => async (...a) => {
  G.quiet++;
  try {
    return await draw(...a);
  } finally {
    G.quiet--;
  }
};
/**
 * A read. It counts in the Codex only inside the player's own action (a verb), never from a screen redrawing itself.
 * `o.block` reads at that block (chain.js headBlock()), so the reads of one look are one state of the chain.
 */
export function view(contract, fn, args = [], from, o) {
  const counting = G.acting > 0 && !G.quiet; // asked for while an action of the player's runs, and not by the game for itself
  return call(G.diamond, contract, fn, args, from ?? me(), o).then((r) => {
    if (counting && G.acting > 0 && !G.quiet) master(fnId(contract, fn), null, 0);
    return r;
  });
}

// --- your pocket diamond ----------------------------------------------------------------
// The world's diamond is built before anyone plays and belongs to its keeper
// (the deployer on the testnet). The diamond functions a player could never
// touch there (cutting, the two-step crown, renouncing, an immutable core) are
// played on a pocket diamond of the player's own: a Send diamond deployed in ONE
// transaction whose constructor reuses the world's already-deployed core facets
// and DiamondInit. The Cutting Lab's example contracts are pre-deployed too
// (P.world.contracts), so every lab cut is one diamondCut and nothing more.

/** The player's pocket diamonds, newest last: { addr, at, by, immutable?, sealed? }. */
export const pockets = () => (P.pockets ??= []);
/** The pocket diamond the Cutting Lab and Crown Hall play on: the newest plain one that isn't sealed. */
export const pocket = () => [...pockets()].reverse().find((p) => !p.immutable && !p.sealed) ?? null;
/** Whether `addr` is one of the world's own contracts (never a pocket's target). */
const isWorld = (addr) => String(addr).toLowerCase() === String(G.diamond).toLowerCase();

/**
 * Deploys a pocket diamond owned by the player: Send (or ImmutableSend, whose
 * constructor compiles immutableVersion() into the diamond itself) with the
 * world's three core facets and DiamondInit. One transaction, one pop-up.
 */
export async function forgePocket({ immutable = false } = {}) {
  const core = C.world.core;
  const cuts = core.facets.map((name) => {
    const at = P.world.contracts[name];
    if (!at) throw Object.assign(new Error(`This world has no ${name} to reuse.`), { userFacing: true });
    return [at, FacetCutAction.Add, selectorsOf(name)];
  });
  const init = P.world.contracts[core.init.contract];
  if (!init) throw Object.assign(new Error(`This world has no ${core.init.contract} to reuse.`), { userFacing: true });
  const owner = me();
  const noWallet = walletError(owner);
  if (noWallet) throw noWallet;
  const name = immutable ? "ImmutableSend" : "Send";
  const data = (await bytecodeOf(name)) + iface(name).encodeDeploy([cuts, [owner, init, iface(core.init.contract).encodeFunctionData(core.init.function)]]).slice(2);
  const r = await send({ from: owner, data, label: immutable ? "Forge a legendary pocket diamond (ImmutableSend)" : "Forge your pocket diamond" });
  const p = { addr: r.contractAddress, at: Date.now(), by: owner, block: r.block, ...(immutable ? { immutable: true } : {}) };
  pockets().push(p);
  namePocket(p);
  save();
  return p;
}
function namePocket(p) {
  nameAddress(p.addr, p.immutable ? `🌟 Your legendary diamond` : `💠 Your pocket diamond`);
}

/** A send to one of the player's pocket diamonds (never the world's), mastered in the Codex like sendAs. */
export async function pocketSend(addr, contract, fn, args = [], extra = {}) {
  if (!addr) throw Object.assign(new Error("Forge your pocket diamond first."), { userFacing: true });
  if (isWorld(addr)) throw Object.assign(new Error("That is the world's own diamond: pocket moves never touch it."), { userFacing: true });
  const from = extra.from ?? me();
  const noWallet = walletError(from);
  if (noWallet) throw noWallet;
  const r = await send({ from, to: addr, contract, fn, args, value: extra.value, onChain: extra.onChain, label: extra.label ?? `${contract}.${fn} on your pocket diamond` });
  if (String(from).toLowerCase() === String(me()).toLowerCase()) master(fnId(contract, fn), null, 5);
  return r;
}
/** A read on a pocket diamond; it counts in the Codex only inside the player's own action. */
export function pocketView(addr, contract, fn, args = [], from) {
  const counting = G.acting > 0 && !G.quiet;
  return call(addr, contract, fn, args, from ?? me()).then((r) => {
    if (counting && G.acting > 0 && !G.quiet) master(fnId(contract, fn), null, 0);
    return r;
  });
}
/** A pocket diamond's loupe, annotated like G.facets: core, lab or compiled into the diamond. */
export async function pocketFacets(addr) {
  const fs = await loupe(addr);
  return fs.map((f) => {
    const own = f.facet.toLowerCase() === String(addr).toLowerCase();
    const g = own ? { group: "immutable", label: "Immutable (compiled into the diamond)" } : facetGroup(f.facet);
    return { ...f, ...g, signatures: f.selectors.map((s) => C.selectors.get(s)?.signature ?? s) };
  });
}

// --- Rug Raids: Rugger keeps trying, the contracts keep saying no ------------------------
// Every move is something only the world's owner (G.owner) or nobody may do, so
// it reverts: on the practice chain it is mined and refused; on the testnet
// send() checks it first and the refusal costs nothing.
export const RUGGER = 2;
export function raidMoves() {
  const rugger = C.accounts[RUGGER];
  const moves = [
    { text: "Rugger tries to cut his own facet into the diamond", run: () => send({ from: rugger, to: G.diamond, contract: "DiamondCutFacet", fn: "diamondCut", args: [[[P.world.contracts.DiamondLoupeFacet, 0, ["0x12345678"]]], ZeroAddress, "0x"], onChain: true, label: "🦹 Raid: hostile diamondCut" }) },
    { text: "Rugger tries to make himself the heir", run: () => send({ from: rugger, to: G.diamond, contract: "OwnershipFacet", fn: "transferOwnership", args: [rugger], onChain: true, label: "🦹 Raid: transferOwnership" }) },
    { text: "Rugger tries to grab the crown", run: () => send({ from: rugger, to: G.diamond, contract: "OwnershipFacet", fn: "acceptOwnership", args: [], onChain: true, label: "🦹 Raid: acceptOwnership" }) },
    { text: "Rugger tries to renounce the crown for its keeper", run: () => send({ from: rugger, to: G.diamond, contract: "OwnershipFacet", fn: "renounceOwnership", args: [], onChain: true, label: "🦹 Raid: renounceOwnership" }) },
  ];
  if (P.world.modules.ledger) {
    moves.push(
      { text: "Rugger tries to pull your SEND without an allowance", run: () => send({ from: rugger, to: G.diamond, contract: "LedgerFacet", fn: "transferFrom", args: [me(), rugger, 2n, 10n ** 18n], onChain: true, label: "🦹 Raid: transferFrom" }) },
      { text: "Rugger tries to redirect the treasury to himself", run: () => send({ from: rugger, to: G.diamond, contract: "AdminFacet", fn: "adminSetTreasury", args: [rugger], onChain: true, label: "🦹 Raid: adminSetTreasury" }) },
      { text: "Rugger tries to pause the ledger", run: () => send({ from: rugger, to: G.diamond, contract: "AdminFacet", fn: "adminSetPaused", args: ["0x6c65646765720000000000000000000000000000000000000000000000000000", true], onChain: true, label: "🦹 Raid: adminSetPaused" }) },
    );
  }
  // a raid only proves something while Rugger is neither the owner nor the heir
  const r = String(rugger).toLowerCase();
  if (String(G.owner).toLowerCase() === r || String(G.pendingOwner).toLowerCase() === r) return [];
  return moves;
}

export async function rugRaid(near, { random = false } = {}) {
  if (!G.diamond) return;
  const moves = raidMoves();
  if (!moves.length) return;
  const m = moves[Math.floor(Math.random() * moves.length)];
  toast(`🚨 RUG RAID! ${m.text}…`, { kind: "gold", ms: 2600 });
  Music?.sting("raid");
  P.stats.raids++;
  await act(m.text, m.run, { expectRevert: true, revertText: "Raid blocked", xp: 35, quest: "raid", feature: random ? null : "raid", near, concurrent: true });
}

/** After an action, sometimes Rugger shows up (at most three times a day). */
export function maybeRaid() {
  const day = (P.days[today()] ??= { quests: [], bonus: false });
  day.raids ??= 0;
  if (!G.diamond || day.raids >= 3 || Math.random() > 0.12) return;
  day.raids++;
  setTimeout(() => !G.busy && rugRaid(null, { random: true }), 900); // never in the middle of the player's next action
}

// --- SEND: the stand-in $SEND token ----------------------------------------------------
// It behaves like the real $SEND on Robinhood Chain (SEND_IT, 0xa40a…e105): the
// same 10B supply, a 1% fee on every transfer that is not fee-exempt (so
// deposits and withdrawals pay it), and the supply holder exempt, as the
// real token exempts its own. lib/forge-world.ts deploys it with the world.
export const REAL_SEND = "0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105";

/** $SEND held in an account's own wallet (outside the diamond). */
export function walletSend(addr) {
  return call(P.world.contracts.MockSendToken, "MockSendToken", "balanceOf", [addr]);
}

/** Approve + deposit: moves $SEND from the player's wallet into the diamond's ledger. */
export async function depositSend(amount, from = me()) {
  const noWallet = walletError(from);
  if (noWallet) throw noWallet;
  const token = P.world.contracts.MockSendToken;
  const allowed = await call(token, "MockSendToken", "allowance", [from, G.diamond]);
  if (allowed < amount) {
    // On the testnet every approval is a wallet pop-up: approve once, for good.
    const max = (1n << 256n) - 1n;
    await send({ from, to: token, contract: "MockSendToken", fn: "approve", args: [G.diamond, NET.testnet ? max : amount], label: NET.testnet ? "Let the diamond take your test $SEND (asked once)" : "Approve the diamond to take $SEND" });
  }
  return sendAs("LedgerFacet", "ledgerDepositSend", [amount], { from, label: "Deposit $SEND into the ledger" });
}
