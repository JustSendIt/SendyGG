// The game's line to the chain: JSON-RPC through the game server (the practice
// chain at /rpc, Robinhood Chain Testnet at /rpc/testnet; see net.js), an ABI
// registry built from every compiled contract, transaction sending with
// decoded results, errors and events, and the pocket-diamond deployer (core
// diamond, then one diamondCut per module from lib/world.json).
import { AbiCoder, Interface, ZeroAddress, formatUnits, getAddress, parseUnits } from "/vendor/ethers.min.js";
import { NET, Wallet, isRejection, isWalletAddr } from "./net.js";
import { shortAddr as short } from "./helpers.js";
export { short };

export { NET, ZeroAddress, formatUnits, getAddress, parseUnits };

const coder = AbiCoder.defaultAbiCoder();
export const C = {
  accounts: [],
  chainId: 0,
  artifacts: {}, // name -> { abi } (its code: bytecodeOf)
  world: null, // lib/world.json
  ifaces: {}, // name -> Interface (this and the next three made as they're asked for: register)
  selectors: new Map(), // selector -> { contract, signature, fragment }
  errors: new Map(), // error selector -> { contract, fragment }
  events: new Map(), // topic0 -> { contract, fragment }
  names: new Map(), // lowercase address -> display name
  listeners: new Set(),
};

let rpcId = 0;
export async function rpc(method, params = []) {
  let j;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(NET.rpcPath, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    });
    j = await res.json();
    // the public game paces reads (game/PUBLIC.md): a read told to slow down waits a moment and asks again
    if (j.error?.code === -32005 && j.error.data?.rateLimited && !j.error.data.daily && method !== "eth_sendTransaction" && attempt < 5) {
      await new Promise((r) => setTimeout(r, 700 * 2 ** attempt));
      continue;
    }
    break;
  }
  if (j.error) {
    const e = new Error(j.error.message);
    e.code = j.error.code;
    e.data = j.error.data;
    throw e;
  }
  return j.result;
}

export async function api(path, body, method) {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
  return j;
}

export async function boot() {
  // (all three asked for at once: none waits for another's answer. With the server's build in the address, a visitor's
  // browser and Cloudflare may keep the contracts' list: gate/artifacts.mjs)
  const contracted = api(`/api/abis${ofBuild()}`), built = api(`/api/world${NET.q}`).catch(() => null);
  contracted.catch(() => {}); // (told below, once it's its turn)
  const state = await api(`/api/state${NET.q}`);
  // on the testnet the player is their own wallet; the server signs only for the cast (accounts 1..7)
  const addr = (a) => getAddress(String(a).toLowerCase()); // whatever case the wallet or server wrote it in
  C.accounts = NET.testnet ? [Wallet.account ? addr(Wallet.account) : ZeroAddress, ...(state.accounts ?? []).map(addr)] : state.accounts.map(addr);
  C.chainId = state.chainId;
  C.manifest = state.ready ? await built : null;
  const { world, contracts } = await contracted;
  C.world = world;
  register(contracts);
  return state;
}

const ofBuild = () => (NET.build ? `?b=${encodeURIComponent(NET.build)}` : "");

/**
 * The build's contracts, each read as somebody asks for it: all 290 at once held every page up for a third of a second before
 * its first picture (a phone's for more than one). What finds a function, an error or an event by its selector needs them
 * all: put together a contract at a time once the page has settled, or at once for whoever asks before that.
 */
function register(contracts) {
  const names = Object.keys(contracts), read = new Map();
  const of = (name) => read.get(name) ?? (read.set(name, new Interface(contracts[name].abi)), read.get(name));
  C.artifacts = contracts;
  C.ifaces = {};
  for (const name of names) Object.defineProperty(C.ifaces, name, { enumerable: true, configurable: true, get: () => of(name) });
  const found = { selectors: new Map(), errors: new Map(), events: new Map() };
  let at = 0;
  const next = () => {
    const name = names[at++], i = of(name);
    i.forEachFunction((f) => found.selectors.has(f.selector) || found.selectors.set(f.selector, { contract: name, signature: f.format("sighash"), fragment: f }));
    i.forEachError((e) => found.errors.has(e.selector) || found.errors.set(e.selector, { contract: name, fragment: e }));
    i.forEachEvent((e) => found.events.has(e.topicHash) || found.events.set(e.topicHash, { contract: name, fragment: e }));
  };
  const all = () => {
    while (at < names.length) next();
  };
  for (const key of Object.keys(found)) Object.defineProperty(C, key, { enumerable: true, configurable: true, get: () => (all(), found[key]) });
  const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(() => fn({ timeRemaining: () => 4 }), 60));
  const some = (left) => {
    while (at < names.length && left.timeRemaining() > 3) next();
    if (at < names.length) idle(some);
  };
  setTimeout(() => idle(some), 12000)?.unref?.();
}

let codes = null;
/** A contract's compiled code, to deploy one: 900 KB of them, asked for only then (/api/abis has none). */
export async function bytecodeOf(name) {
  codes ??= api(`/api/artifacts${ofBuild()}`).then((r) => r.contracts);
  const code = (await codes.catch((e) => ((codes = null), Promise.reject(e))))[name]?.bytecode;
  if (!code) throw new Error(`no compiled contract named ${name}`);
  return code;
}

export function iface(name) {
  const i = C.ifaces[name];
  if (!i) throw new Error(`no compiled contract named ${name}`);
  return i;
}

/** Function selectors of a contract, as lib/diamond.ts getSelectors() does. */
export function selectorsOf(name) {
  const out = [];
  iface(name).forEachFunction((f) => out.push(f.selector));
  return out;
}

export function nameOf(addr) {
  if (!addr) return "—";
  const n = C.names.get(String(addr).toLowerCase());
  if (n) return n;
  if (addr === ZeroAddress) return "nobody (0x0)";
  return short(addr);
}
export function nameAddress(addr, name) {
  if (addr) C.names.set(String(addr).toLowerCase(), name);
}

// ---------------------------------------------------------------------------
// errors
// ---------------------------------------------------------------------------

const PANIC = { 0x01: "an assertion failed", 0x11: "a number overflowed", 0x12: "division by zero", 0x32: "an index was out of range" };

/** Turns revert data into { name, args, text }. */
export function decodeRevert(data) {
  if (!data || data === "0x") return { name: "Reverted", args: [], text: "The call reverted without a reason." };
  const sel = data.slice(0, 10);
  if (sel === "0x08c379a0") {
    const [reason] = coder.decode(["string"], "0x" + data.slice(10));
    return { name: "Error", args: [reason], text: reason };
  }
  if (sel === "0x4e487b71") {
    const [code] = coder.decode(["uint256"], "0x" + data.slice(10));
    return { name: "Panic", args: [code], text: `Panic: ${PANIC[Number(code)] ?? "code " + code}` };
  }
  const hit = C.errors.get(sel);
  if (hit) {
    try {
      const args = coder.decode(hit.fragment.inputs, "0x" + data.slice(10));
      return { name: hit.fragment.name, args: [...args], inputs: hit.fragment.inputs, text: errorText(hit.fragment, [...args]) };
    } catch {}
  }
  return { name: "Unknown", args: [], text: `Reverted with unknown error ${sel}` };
}

// Plain-English lines for the errors a player meets most. Anything else is
// shown as its name and arguments.
const FRIENDLY = {
  NotContractOwner: (a) => `Only the diamond's owner can do that. ${nameOf(a[0])} is not the owner (${nameOf(a[1])} is).`,
  NotPendingOwner: (a) => `Only the nominated heir can accept the crown. ${nameOf(a[0])} is not ${a[1] === ZeroAddress ? "nominated: nobody is" : nameOf(a[1])}.`,
  FunctionNotFound: (a) => C.describeMissing?.(a[0]) ?? `No facet serves ${a[0]}. The diamond has no such function.`,
  CannotAddFunctionToDiamondThatAlreadyExists: (a) => `${fnName(a[0])} is already cut into the diamond. Use Replace to swap it.`,
  CannotReplaceFunctionWithTheSameFunctionFromTheSameFacet: (a) => `${fnName(a[0])} already comes from that facet.`,
  CannotRemoveFunctionThatDoesNotExist: (a) => `${fnName(a[0])} is not in the diamond, so there is nothing to remove.`,
  CannotReplaceFunctionThatDoesNotExists: (a) => `${fnName(a[0])} is not in the diamond, so it cannot be replaced.`,
  CannotRemoveImmutableFunction: (a) => `${fnName(a[0])} is compiled into the diamond itself. It can never be removed.`,
  CannotReplaceImmutableFunction: (a) => `${fnName(a[0])} is compiled into the diamond itself. It can never be replaced.`,
  InitializationFunctionReverted: () => `The cut's initialiser failed, so the whole cut was rolled back.`,
  LedgerInsufficientBalance: (a) => `${nameOf(a[0])} has ${ledgerAmount(a[2], a[1])} but needs ${ledgerAmount(a[3], a[1])}.`,
  ModulePaused: (a) => `That module is paused by the owner (${bytes32Text(a[0])}).`,
  NftPoolHeroNotBare: (a) => `Hero #${a[0]} must go into a pool bare: take its gear off in the Armory and withdraw its monster stake first.`,
  NftPoolStakeNotPoolable: () => `Staking positions can't go into NFT pools (a buyer could strip their rewards in one transaction). They can still back a loan.`,
  KdHeroSettlingIn: (a) => `Hero #${a[0]} changed hands less than a day ago, so it earns no pot SEND until it has settled in (${errorArg(a[1], { name: "readyAt" })}).`,
  WorkshopCrackWaiting: (a) => `Capsule Egg crack #${a[0]} is waiting for a restock: the game's keeper re-arms it (only the keeper or the owner can, within about 10 minutes of stock coming back).`,
  LedgerTransferToDiamond: () => `That address is the game's own contract: anything sent there could never come back, so nothing was sent.`,
  AmmExpired: () => `This trade waited too long to land, so it was called off and nothing moved. Try it again at today's price.`,
  ShopCostTooHigh: (a) => `The price went up to ${ledgerAmount(a[0], 2n)} since you looked, so nothing was bought. Check the new price and buy again.`,
  PartyTooManyScheduled: (a) => `${a[0]} parties are already waiting to start, which is all the sky has room for. Start yours now, or try a later start again soon.`,
  ReentrantCall: () => `Blocked a re-entrant call.`,
};

function errorText(fragment, args) {
  const f = FRIENDLY[fragment.name];
  if (f) {
    try {
      return f(args);
    } catch {}
  }
  const parts = fragment.inputs.map((inp, i) => `${inp.name || "arg" + i}: ${errorArg(args[i], inp)}`);
  return `${spaced(fragment.name)}${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

const KIND_NAME = { 1: "SEND/ETH LP", 2: "staking position", 3: "hero", 4: "item", 5: "gear", 6: "drop NFT", 8: "treasure", 9: "season item" };
/**
 * An error argument for a toast, in words: times (named *At / *From / until / deadline / earliest /
 * *Finish / expiry / due) read "in 3h 20m"; ledger ids read "hero #4"; other big numbers are 18-decimal
 * amounts ("1.0000"), never 20 raw digits.
 */
function errorArg(v, inp) {
  const now = chainNowGuess();
  if (typeof v === "bigint" && now && /(At|From|Until|until|deadline|Deadline|readyAt|End|end|earliest|Earliest|Finish|finish|expiry|Expiry|due|Due)$/.test(inp?.name ?? "") && v > 1_000_000_000n && v < 100_000_000_000n) {
    const d = Number(v) - now;
    return Math.abs(d) < 1 ? "now" : d > 0 ? `in ${durationText(d)}` : `${durationText(-d)} ago`;
  }
  if (typeof v === "bigint" && v >= 1n << 248n) {
    const k = kindOf(v);
    return `${KIND_NAME[k] ?? `kind-${k} item`} #${subOf(v)}`;
  }
  if (typeof v === "bigint" && v > 1_000_000_000_000n && inp?.type?.startsWith("uint")) return fmtAmount(v);
  return fmtValue(v, inp);
}
function durationText(sec) {
  sec = Math.round(sec);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  return `${Math.floor(sec / 86400)}d ${Math.floor((sec % 86400) / 3600)}h`;
}

export function spaced(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

export function bytes32Text(b) {
  try {
    const hex = String(b).replace(/^0x/, "").replace(/(00)+$/, "");
    const s = hex.match(/.{2}/g)?.map((h) => String.fromCharCode(parseInt(h, 16))).join("") ?? "";
    return /^[\x20-\x7e]+$/.test(s) ? s : String(b);
  } catch {
    return String(b);
  }
}

export function fnName(selector) {
  return C.selectors.get(selector)?.signature ?? selector;
}

/** An amount of ledger id `id`: SEND and ETH in whole tokens, items by count and name. */
function ledgerAmount(amount, id) {
  id = BigInt(id);
  if (id === 1n) return `${fmtAmount(amount)} ETH`;
  if (id === 2n) return `${fmtAmount(amount)} SEND`;
  // LP shares are 18-decimal amounts, not counts (their ids are 76 digits long)
  if (kindOf(id) === KIND.LP) return `${fmtAmount(amount)} ${LEDGER.meta.has(id) ? LEDGER.label(id) : "SEND/ETH LP"}`;
  return `${amount} × ${LEDGER.meta.has(id) ? LEDGER.label(id) : `item #${subOf(id)}`}`;
}

export function fmtValue(v, input) {
  if (v === null || v === undefined) return "—";
  if (input?.type === "address") return nameOf(v);
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return `[${v.map((x) => fmtValue(x)).join(", ")}]`;
  return String(v);
}

/** Pulls revert data out of a server error. */
function revertData(err) {
  const d = err?.data;
  if (typeof d === "string") return d;
  if (d && typeof d.data === "string") return d.data;
  return undefined;
}

export class TxError extends Error {
  constructor(decoded, extra = {}) {
    super(decoded.text);
    this.decoded = decoded;
    Object.assign(this, extra);
  }
}

// ---------------------------------------------------------------------------
// calls and transactions
// ---------------------------------------------------------------------------

/**
 * A read. `o.block` reads at that block number (headBlock()) instead of the newest state: reads made at one block see
 * one state of the chain (T17/T18 of the a00ccec check), and no cache answers them from another moment.
 */
export async function call(to, contract, fn, args = [], from = C.accounts[0], { block } = {}) {
  const i = iface(contract);
  const data = i.encodeFunctionData(fn, args);
  try {
    // The pending block: on this automining chain the latest block's time stands
    // still between transactions, so views that compare against
    // block.timestamp (cooldowns, "ready" flags) would read stale.
    const out = await rpc("eth_call", [{ from, to, data }, block ?? (NET.testnet ? "latest" : "pending")]);
    const r = i.decodeFunctionResult(fn, out);
    return r.length === 1 ? r[0] : r;
  } catch (err) {
    if (err instanceof TxError) throw err;
    // a read sends nothing: its refusal is the diamond saying no, never a revert on chain. `revert` says whether the
    // node answered that the call reverted (revert data, or "execution reverted"): false for a read that never ran (a
    // gate's limit, a dropped connection), which a caller must not take for the contract's refusal (R29, c0b2dc9 check)
    const data = revertData(err);
    throw new TxError(decodeRevert(data), { preflight: true, revert: data !== undefined || err?.code === 3 || /revert/i.test(String(err?.message ?? "")) });
  }
}

const toHex = (v) => "0x" + BigInt(v).toString(16);

/**
 * The newest block's number, as the block tag a read takes (call()'s `o.block`). A screen that pins what it shows (a
 * Sendling loan offer's travel hash, a bid's outfit and pocket) makes every read of one look at this one block, so no
 * move can land between two of them, and no cache can answer one from another moment: the server and the gate share
 * "latest" answers for a moment on the testnet, but an answer at a block number is that block's, whoever asked it.
 */
export async function headBlock() {
  return toHex(await rpc("eth_blockNumber"));
}

/** How long a signed trade may wait before the chain refuses it (AmmExpired): 20 minutes of chain time. */
export const DEADLINE_WINDOW = 20 * 60;
/**
 * A function whose last argument is `deadline` (the Send DEX's swaps and liquidity calls, since the audit of
 * 2026-12-08) gets it here when the caller left it out: the chain's own "now" plus DEADLINE_WINDOW. Never the wall
 * clock: the practice chain's time can be moved forward, and a wall-clock deadline would already be past there.
 */
export async function withDeadline(contract, fn, args) {
  const f = iface(contract).getFunction(fn);
  const last = f?.inputs[f.inputs.length - 1];
  if (!last || last.name !== "deadline" || last.type !== "uint256" || args.length !== f.inputs.length - 1) return args;
  // (the pending block is the time the call would be mined at; an RPC that has none answers with the newest block's)
  const now = await pendingTime().catch(async () => (await chainTime()).time);
  return [...args, BigInt(now) + BigInt(DEADLINE_WINDOW)];
}

/**
 * Sends a transaction from one of the chain's test accounts.
 * @param o.from     sender address
 * @param o.to       target (omit to deploy)
 * @param o.contract ABI name for encoding/decoding (with o.fn and o.args)
 * @param o.data     raw calldata instead of contract/fn/args
 * @param o.value    wei
 * @param o.onChain  send even when gas estimation says it will revert, so the
 *                   revert is mined and visible on chain (raids, botched rituals)
 */
export async function send(o) {
  for (const fn of starts) {
    try {
      fn({ label: o.label, contract: o.contract, fn: o.fn, from: o.from });
    } catch (e) {
      console.error(e);
    }
  }
  const data = o.data ?? iface(o.contract).encodeFunctionData(o.fn, await withDeadline(o.contract, o.fn, o.args ?? []));
  const tx = { from: o.from, data };
  if (o.to) tx.to = o.to;
  if (o.value) tx.value = toHex(o.value);
  let gas;
  try {
    gas = BigInt(await rpc("eth_estimateGas", [tx]));
    tx.gas = toHex((gas * 13n) / 10n + 30_000n);
  } catch (err) {
    const decoded = decodeRevert(revertData(err));
    // On the testnet nothing that would revert is ever broadcast (it would cost
    // real gas for nothing), nor on the shared practice world (every move there
    // is everyone's journal): the refusal itself is the result.
    if (!o.onChain || NET.testnet || NET.visitor) throw new TxError(decoded, { preflight: true });
    tx.gas = toHex(3_000_000);
  }
  let hash;
  try {
    if (isWalletAddr(o.from)) {
      try {
        hash = await Wallet.sendTransaction(tx);
      } catch (err) {
        if (isRejection(err)) throw new TxError({ name: "Canceled", args: [], text: "You canceled it in your wallet." }, { preflight: true, cancelled: true });
        // the wallet's own refusal (no funds, wrong chain, ...), not the contract's
        const msg = /insufficient funds/i.test(err?.message ?? "") ? "Your wallet doesn't have enough test ETH for this and its gas. Get some from the faucet (the 🌐 wallet panel)." : `Your wallet said: ${err?.message ?? err}`;
        throw Object.assign(new Error(msg), { userFacing: true });
      }
    } else hash = await rpc("eth_sendTransaction", [tx]);
  } catch (err) {
    if (err instanceof TxError || err.userFacing) throw err;
    // the public game's guard said no, in words (game/gate/cast.mjs): "Sign in so the cast can act for you", …
    const refusal = err?.data?.refusal;
    if (refusal) throw new TxError({ name: refusal.name ?? "Refused", args: [], text: refusal.message ?? err.message }, { preflight: true, guard: true, needSignIn: Boolean(err.data.needSignIn) });
    // on the testnet a cast move the server could not send (out of test ETH, RPC trouble) is not a revert;
    // nor, on the shared practice world, a limit (too many moves today)
    if ((NET.testnet || NET.visitor) && !revertData(err) && !err?.data?.preflight) throw Object.assign(new Error(err.message), { userFacing: true });
    const decoded = decodeRevert(revertData(err));
    if (err?.data?.preflight) throw new TxError(decoded, { preflight: true }); // the server refused to broadcast it
    const h = err?.data?.txHash;
    const receipt = h ? await rpc("eth_getTransactionReceipt", [h]) : null;
    const result = { hash: h, status: 0, gasUsed: receipt ? BigInt(receipt.gasUsed) : 0n, block: receipt ? Number(receipt.blockNumber) : null, logs: [], label: o.label };
    emit({ ...result, error: decoded, from: o.from, to: o.to });
    throw new TxError(decoded, { result });
  }
  const receipt = await waitReceipt(hash);
  if (Number(receipt.status) !== 1) {
    // mined but reverted (on the testnet: the state moved between the check and the block)
    const decoded = decodeRevert(await rpc("eth_call", [tx, "0x" + (Number(receipt.blockNumber) - 1).toString(16)]).then(() => "0x", revertData));
    const result = { hash, status: 0, gasUsed: BigInt(receipt.gasUsed), block: Number(receipt.blockNumber), logs: [], label: o.label };
    emit({ ...result, error: decoded, from: o.from, to: o.to });
    throw new TxError(decoded, { result });
  }
  const result = {
    hash,
    status: Number(receipt.status),
    gasUsed: BigInt(receipt.gasUsed),
    block: Number(receipt.blockNumber),
    contractAddress: receipt.contractAddress ? getAddress(receipt.contractAddress) : null,
    logs: receipt.logs.map(decodeLog),
    label: o.label,
  };
  if (o.contract && o.fn) {
    // the return value, read by replaying the call at the block before
    result.fn = o.fn;
  }
  emit({ ...result, from: o.from, to: o.to });
  return result;
}

/** The receipt of a sent transaction: at once on the practice chain, within seconds on the testnet. */
async function waitReceipt(hash) {
  for (let i = 0; ; i++) {
    const r = await rpc("eth_getTransactionReceipt", [hash]);
    if (r) return r;
    if (i > 240) throw Object.assign(new Error(`No receipt for ${hash} after two minutes: it may still land. Check the explorer.`), { userFacing: true });
    await new Promise((res) => setTimeout(res, i < 10 ? 300 : 700));
  }
}

export function decodeLog(log) {
  const hit = C.events.get(log.topics[0]);
  if (!hit) return { address: log.address, name: null, raw: log };
  try {
    const parsed = C.ifaces[hit.contract].parseLog(log);
    return { address: getAddress(log.address), name: parsed.name, args: parsed.args, fragment: parsed.fragment };
  } catch {
    return { address: log.address, name: null, raw: log };
  }
}

/** Reports a transaction the game didn't send through send() (a SendRH move the server relayed) to the activity feed. */
export function emitTx(r) {
  emit(r);
}

/** Hears every transaction as it sets out ({ label, contract, fn, from }), before it is estimated or signed: the step a move is on (game.js act). */
const starts = new Set();
export function onSendStart(fn) {
  starts.add(fn);
  return () => starts.delete(fn);
}

export function onTx(fn) {
  C.listeners.add(fn);
  return () => C.listeners.delete(fn);
}
function emit(r) {
  for (const fn of C.listeners) {
    try {
      fn(r);
    } catch (e) {
      console.error(e);
    }
  }
}

export async function chainTime() {
  const b = await rpc("eth_getBlockByNumber", ["latest", false]);
  return { block: Number(b.number), time: Number(b.timestamp) };
}

/** The last chain time read, against the wall clock, so sync code can estimate "now". */
const seen = { chain: 0, wall: 0 };
/** The chain's "now": the time the next transaction would be mined at. */
export async function pendingTime() {
  const b = await rpc("eth_getBlockByNumber", ["pending", false]);
  seen.chain = Number(b.timestamp);
  seen.wall = Date.now() / 1000;
  return seen.chain;
}
/** An estimate of chain time without a round trip (0 before the first read). */
const chainNowGuess = () => (seen.chain ? seen.chain + (Date.now() / 1000 - seen.wall) : 0);

/**
 * Moves the chain's clock forward. In the game a skip costs a few shards
 * (C.timeToll, set by the meta layer); the tester's time machines in the
 * Chronicle and the Workbench pass { free: true }.
 */
export async function timeTravel(seconds, { free = false } = {}) {
  if (!NET.timeMachine) throw Object.assign(new Error(`${NET.testnet ? "The testnet" : "The shared practice world"} runs on real time: there is no time machine. Come back when the countdown ends.`), { userFacing: true });
  const refund = free ? null : await C.timeToll?.(seconds);
  let r;
  try {
    r = await api("/api/time", { seconds });
  } catch (e) {
    refund?.();
    throw e;
  }
  emit({ timeTravel: seconds, status: 1, logs: [] });
  return r;
}

/** What a play layer means by "1 ETH": 1 ETH on the practice chain, 0.001 ETH on the testnet (its ETH comes from a faucet). */
export const ethUnit = () => NET.ethUnit;
/** `n` game ETH in wei (n may be a decimal: ethAmount(0.5)). */
export const ethAmount = (n) => (NET.ethUnit * BigInt(Math.round(Number(n) * 1e6))) / 1_000_000n;

/**
 * The block number contracts see as `block.number`. On Robinhood Chain (an
 * Arbitrum chain) that is the parent chain's block, about 12 s apart, not the
 * L2 block eth_blockNumber reports.
 */
export async function evmBlockNumber() {
  const b = await rpc("eth_getBlockByNumber", ["latest", false]);
  return Number(b.l1BlockNumber ?? b.number);
}

export async function ethBalance(addr) {
  return BigInt(await rpc("eth_getBalance", [addr, "latest"]));
}

// ---------------------------------------------------------------------------
// the diamond
// ---------------------------------------------------------------------------

export const FacetCutAction = { Add: 0, Replace: 1, Remove: 2 };

/** Reads the loupe: [{ facet, selectors }]. */
export async function loupe(diamond) {
  const facets = await call(diamond, "DiamondLoupeFacet", "facets");
  return facets.map((f) => ({ facet: getAddress(f.facetAddress ?? f[0]), selectors: [...(f.functionSelectors ?? f[1])] }));
}

// ---------------------------------------------------------------------------
// the ledger (ERC-6909 inside the diamond)
// ---------------------------------------------------------------------------

export const KIND = { FUNGIBLE: 0, LP: 1, STAKE: 2, HERO: 3, ITEM: 4, GEAR: 5, DROP: 6, TREASURE: 8, SEASON: 9 };
/** The ledger's only two currencies (LibLedger.ETH / LibLedger.SEND). */
export const TOKEN = { ETH: 1n, SEND: 2n };
export const makeId = (kind, sub) => (BigInt(kind) << 248n) | BigInt(sub);
export const kindOf = (id) => Number(BigInt(id) >> 248n);
export const subOf = (id) => BigInt(id) & ((1n << 248n) - 1n);

export const LEDGER = {
  diamond: null,
  meta: new Map(), // id -> { name, symbol, decimals }
  async info(id) {
    id = BigInt(id);
    if (this.meta.has(id)) return this.meta.get(id);
    let m = { name: `#${id}`, symbol: "", decimals: 18 };
    if (this.diamond) {
      try {
        const [name, symbol, decimals] = await Promise.all([
          call(this.diamond, "LedgerFacet", "name", [id]),
          call(this.diamond, "LedgerFacet", "symbol", [id]),
          call(this.diamond, "LedgerFacet", "decimals", [id]),
        ]);
        m = { name, symbol, decimals: Number(decimals) };
      } catch {}
    }
    this.meta.set(id, m);
    return m;
  },
  label(id) {
    const m = this.meta.get(BigInt(id));
    return m ? m.symbol || m.name : String(id);
  },
  async balance(owner, id) {
    return call(this.diamond, "LedgerFacet", "balanceOf", [owner, BigInt(id)]);
  },
  async fmt(amount, id, digits = 4) {
    const m = await this.info(id);
    return fmtAmount(amount, m.decimals, digits);
  },
};

export function fmtAmount(amount, decimals = 18, digits = 4) {
  const s = formatUnits(BigInt(amount), decimals);
  const [w, f = ""] = s.split(".");
  const whole = BigInt(w).toLocaleString("en-US");
  const frac = f.replace(/0+$/, "").slice(0, digits);
  return frac ? `${whole}.${frac}` : whole;
}
