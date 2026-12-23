/**
 * SendRH server: the two chains behind one shape.
 *
 * An adapter is the raw, chain-specific part:
 *   net                       "local" | "testnet"
 *   world()                   the manifest ({ diamond, chainId, startBlock?, ... }) or null
 *   rpc(method, params)       reads (eth_call, eth_estimateGas, eth_getLogs, receipts, blocks, code, balance)
 *   address(role)             the operator's address (or the practice chain's owner), null if there is none
 *   sendAs(role, tx)          signs and sends { to, data }: checked with eth_estimateGas first, never
 *                             broadcast when it would revert (the error then has `preflight: true`)
 *   now()                     the chain's clock, in seconds
 *   nudge()                   makes the chain mine a block now (an operator 0-value send to itself): for a
 *                             chain that mines only on transactions, so the keeper's reveal can see a block
 *                             at or past a flight's crash moment
 *   logSpan                   the most blocks one eth_getLogs may cover
 *
 * rhChain() adds what every module needs over the merged SendRH ABI: views by name,
 * sends by name with decoded refusals, receipts, and the diamond's logs in ranges.
 */
import { Interface, Wallet, ZeroAddress, getAddress } from "ethers";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { decodeRevert, parseLog, revertData } from "./abi.mjs";
import { HttpError } from "./util.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (n) => "0x" + BigInt(n).toString(16);
const TIMESTAMP_CODE = "0x425f5260205ff3"; // TIMESTAMP PUSH0 MSTORE PUSH1 32 PUSH0 RETURN: the pending block's time
const LOUPE = new Interface(["function facetAddress(bytes4 selector) view returns (address)"]);

/** A refusal: the chain would revert this, so it was not sent. */
export class Refusal extends HttpError {
  constructor(decoded, fn) {
    super(422, `refused${fn ? ` (${fn})` : ""}: ${decoded.message}`, { refusal: decoded, preflight: true });
    this.refusal = decoded;
  }
}

/** A SendRH function this world's diamond does not have (yet). */
export class NotYet extends HttpError {
  constructor(what) {
    super(503, `SendRH's ${what} is not in this world yet`, { notYet: what });
  }
}

// ---------------------------------------------------------------------------
// the practice chain: in-process Hardhat, every send journaled by server.mjs
// ---------------------------------------------------------------------------

/** The practice chain's operator: built-in test account 9 (the player is 0, the cast 1-7). */
export const LOCAL_OPERATOR_INDEX = 9;

/**
 * @param o.rpc               (method, params) => Promise: the in-process chain
 * @param o.serialized        server.mjs's one-at-a-time queue for state changes
 * @param o.sendTransaction   server.mjs's journaled send (replayed on restart)
 * @param o.accounts          () => the chain's unlocked accounts (lower case)
 * @param o.world             () => Promise<manifest | null>
 */
export function localAdapter(o) {
  const address = (role) => {
    const a = o.accounts();
    const i = role === "operator" ? LOCAL_OPERATOR_INDEX : role === "owner" ? 0 : -1;
    return a[i] ? getAddress(a[i]) : null;
  };
  return {
    net: "local",
    logSpan: 1_000_000,
    world: o.world,
    rpc: o.rpc,
    address,
    async sendAs(role, tx) {
      const from = address(role);
      if (!from) throw new HttpError(503, `no ${role} account on the practice chain`);
      const call = { from, to: tx.to, data: tx.data ?? "0x" };
      return o.serialized(async () => {
        try {
          await o.rpc("eth_estimateGas", [call]);
        } catch (e) {
          const err = new Error(e.message ?? "execution reverted");
          err.data = revertData(e);
          err.preflight = true;
          throw err;
        }
        return o.sendTransaction(call);
      });
    },
    async now() {
      return Number(BigInt(await o.rpc("eth_call", [{ data: TIMESTAMP_CODE }, "pending"])));
    },
    /** One journaled block now (the practice chain mines only on transactions): the operator sends itself nothing. */
    async nudge() {
      const from = address("operator");
      if (!from) throw new HttpError(503, "no operator account on the practice chain");
      return o.serialized(() => o.sendTransaction({ from, to: from, value: "0x0", data: "0x" }));
    },
  };
}

// ---------------------------------------------------------------------------
// Robinhood Chain Testnet: reads through testnet.mjs, the operator signs with its own key
// ---------------------------------------------------------------------------

/** The operator's testnet-only key, from game/.testnet/operator-key.json (made by game/tools/testnet-operator.mjs). */
export function loadOperatorKey(stateDir) {
  const file = path.join(stateDir, "operator-key.json");
  if (!existsSync(file)) return null;
  const { key } = JSON.parse(readFileSync(file, "utf8"));
  return new Wallet(key);
}

/**
 * @param o.upstream     testnet.mjs's one-request-at-a-time RPC with retries
 * @param o.signedSend   testnet.mjs's nonce-tracked, preflight-first signer (castSend's)
 * @param o.world        testnet.mjs's testnetWorld
 * @param o.stateDir     where operator-key.json lives (game/.testnet)
 */
export function testnetAdapter(o) {
  let wallet;
  let head = null; // { ts, at }
  const operator = () => (wallet !== undefined ? wallet : (wallet = loadOperatorKey(o.stateDir)));
  return {
    net: "testnet",
    logSpan: 9_000_000, // the RPC caps an address-filtered eth_getLogs at 10M blocks
    world: o.world,
    rpc: o.upstream,
    address: (role) => (role === "operator" ? (operator()?.address ?? null) : null),
    async sendAs(role, tx) {
      const w = role === "operator" ? operator() : null;
      if (!w) {
        throw new HttpError(503, role === "operator" ? "no SendRH operator key on this machine: run node game/tools/testnet-operator.mjs" : "the server cannot sign for the testnet's owner");
      }
      try {
        return await o.signedSend(w, { from: w.address, to: tx.to, data: tx.data ?? "0x" });
      } catch (e) {
        if (e?.data?.preflight) {
          const err = new Error(e.message);
          err.data = e.data.data;
          err.preflight = true;
          throw err;
        }
        throw e;
      }
    },
    async now() {
      if (!head || Date.now() - head.at > 10_000) {
        const b = await o.upstream("eth_getBlockByNumber", ["latest", false]);
        head = { ts: Number(b.timestamp), at: Date.now() };
      }
      return head.ts + Math.floor((Date.now() - head.at) / 1000);
    },
    /** A block now, when the chain has made none since a flight's crash moment: the operator sends itself nothing. */
    async nudge() {
      const w = operator();
      if (!w) throw new HttpError(503, "no SendRH operator key on this machine: run node game/tools/testnet-operator.mjs");
      return o.signedSend(w, { from: w.address, to: w.address, data: "0x", value: "0x0" });
    },
    /** Forget the key (it was just made). */
    reloadKey: () => (wallet = undefined),
  };
}

// ---------------------------------------------------------------------------
// what every module uses
// ---------------------------------------------------------------------------

export function rhChain(adapter, abi) {
  const deployedCache = new Map(); // selector -> { at, ok }
  let purse = null;
  /** A decoded refusal; the diamond's FunctionNotFound means the module is not in this world (503). */
  const refusal = (data, fn) => {
    const d = decodeRevert(abi.now(), data);
    if (d.name === "FunctionNotFound") return new NotYet(fn ?? d.args.selector ?? "that function");
    return new Refusal(d, fn);
  };
  const c = {
    net: adapter.net,
    adapter,
    iface: () => abi.now(),
    async ready() {
      await abi.current();
      return adapter.world();
    },
    async diamond() {
      const w = await adapter.world();
      if (!w?.diamond) throw new HttpError(503, adapter.net === "testnet" ? "the Send world is not on the testnet yet" : "the practice world is still being built");
      return getAddress(w.diamond);
    },
    async chainId() {
      const w = await adapter.world();
      return Number(w?.chainId ?? BigInt(await adapter.rpc("eth_chainId", [])));
    },
    operator: () => adapter.address("operator"),
    has: (fn) => {
      try {
        return !!abi.now().getFunction(fn);
      } catch {
        return false;
      }
    },
    hasEvent: (name) => {
      try {
        return !!abi.now().getEvent(name);
      } catch {
        return false;
      }
    },
    need(fn) {
      if (!c.has(fn)) throw new NotYet(fn);
    },
    /**
     * Forgets what `deployed` read (every selector, or `fns`'): the next answer comes from the loupe again (T9: the
     * Sendlings keeper's refreshModules after PRACTICE_UPGRADE cut modules in, which a cached "not cut" hid a minute).
     */
    forgetDeployed(fns) {
      if (!fns) return deployedCache.clear();
      for (const fn of fns) {
        try {
          deployedCache.delete(abi.now().getFunction(fn).selector);
        } catch {}
      }
    },
    /** Is `fn` cut into this world's diamond (ERC-2535 loupe), not just in the build? Cached a minute. */
    async deployed(fn) {
      if (!c.has(fn)) return false;
      const sel = abi.now().getFunction(fn).selector;
      const hit = deployedCache.get(sel);
      if (hit && Date.now() - hit.at < 60_000) return hit.ok;
      let ok = false;
      try {
        const out = await adapter.rpc("eth_call", [{ to: await c.diamond(), data: LOUPE.encodeFunctionData("facetAddress", [sel]) }, "latest"]);
        ok = LOUPE.decodeFunctionResult("facetAddress", out)[0] !== ZeroAddress;
      } catch {}
      deployedCache.set(sel, { at: Date.now(), ok });
      return ok;
    },
    encode(fn, args = []) {
      c.need(fn);
      return abi.now().encodeFunctionData(fn, args);
    },
    /** A view of the diamond by name; a single output comes back bare. */
    async view(fn, args = [], { from } = {}) {
      await abi.current();
      const data = c.encode(fn, args);
      const to = await c.diamond();
      let out;
      try {
        out = await adapter.rpc("eth_call", [{ to, data, ...(from ? { from } : {}) }, "latest"]);
      } catch (e) {
        const d = revertData(e);
        if (d !== undefined) throw refusal(d, fn);
        throw e;
      }
      const r = abi.now().decodeFunctionResult(fn, out);
      return r.length === 1 ? r[0] : r;
    },
    /**
     * eth_estimateGas of a diamond call as `role` (against `block`, e.g. "latest", when given); a revert comes
     * back as a decoded Refusal.
     */
    async estimate(data, role = "operator", block) {
      const from = adapter.address(role);
      const to = await c.diamond();
      try {
        return BigInt(await adapter.rpc("eth_estimateGas", block ? [{ from, to, data }, block] : [{ from, to, data }]));
      } catch (e) {
        const d = revertData(e);
        if (d === undefined && !/revert/i.test(String(e?.message))) throw e; // the RPC's trouble, not a refusal
        throw refusal(d);
      }
    },
    /** The latest mined block's time (what a transaction sent now can count on: its own block is no earlier). */
    async latestTime() {
      const b = await adapter.rpc("eth_getBlockByNumber", ["latest", false]);
      return Number(BigInt(b.timestamp));
    },
    /**
     * Asks the chain for a block now (adapter.nudge); false when the adapter cannot. The operator pays for it: the
     * keepers and the route ask `allows(NUDGE_FN)` first (purse.mjs: like a settle, never the reveals' reserve), except
     * Rocket Run's own keeper, whose nudges are its reveals'.
     */
    async nudge() {
      if (!adapter.nudge) return false;
      try {
        await adapter.nudge();
      } finally {
        purse?.spent();
      }
      return true;
    },
    /**
     * Sends raw calldata to the diamond as `role` (preflighted; a refusal is never broadcast). An
     * operator send asks the purse first (purse.mjs: the floor kept for Rocket Run's reveals).
     */
    async sendData(data, role = "operator", label) {
      const to = await c.diamond();
      const op = role === "operator" && purse;
      if (op) await purse.guard(c.guardName(data, label));
      try {
        return await adapter.sendAs(role, { to, data });
      } catch (e) {
        if (e.preflight) throw refusal(e.data, label);
        throw e;
      } finally {
        if (op) purse.spent();
      }
    },
    /**
     * The name the purse guards an operator send by: the function the calldata itself calls, never a caller's label
     * (`label` only names calldata this ABI can't read). A relay is guarded as what it carries, read from its own inner
     * calldata: a player's own settle goes out under the floor like the keeper's, and an rhRelay labelled as a settle
     * that carries anything else is guarded as that (R15).
     */
    guardName(data, label) {
      const iface = abi.now();
      let fn = null;
      try {
        fn = iface.getFunction(String(data).slice(0, 10))?.name ?? null;
      } catch {}
      if (fn === null) return label;
      if (fn !== "rhRelay") return fn;
      try {
        const inner = String(iface.decodeFunctionData("rhRelay", data)[1]);
        return iface.getFunction(inner.slice(0, 10))?.name ?? inner.slice(0, 10);
      } catch {
        return "rhRelay"; // calldata that doesn't decode: guarded as a plain relay (never a priority)
      }
    },
    /** The operator's purse (purse.mjs), asked before every operator send. */
    setPurse: (p) => (purse = p),
    /** May the operator send `fn` at its balance now (purse.mjs allows; true with no purse)? For sends that skip sendData. */
    allows: async (fn) => (purse ? purse.allows(fn) : true),
    /** Sends a diamond function by name as `role`. */
    async send(fn, args = [], role = "operator") {
      await abi.current();
      return c.sendData(c.encode(fn, args), role, fn);
    },
    async receipt(hash, { timeoutMs = 90_000 } = {}) {
      const until = Date.now() + timeoutMs;
      for (let i = 0; ; i++) {
        const r = await adapter.rpc("eth_getTransactionReceipt", [hash]).catch(() => null);
        if (r) return r;
        if (Date.now() > until) throw new HttpError(504, `${hash} is not mined yet; it may still land`);
        await sleep(Math.min(2000, 250 * (i + 1)));
      }
    },
    /** The SendRH events in a receipt, decoded. */
    eventsOf(receipt) {
      return (receipt?.logs ?? []).map((l) => ({ log: l, ev: parseLog(abi.now(), l) })).filter((x) => x.ev);
    },
    async blockNumber() {
      return Number(BigInt(await adapter.rpc("eth_blockNumber", [])));
    },
    /**
     * What `block.number` reads inside a contract now: { n, parent }. On an Arbitrum Nitro chain (Robinhood Chain) that
     * is the parent chain's block, which the RPC reports as the latest block's l1BlockNumber and only time moves (a
     * transaction sent now lands at that same number); elsewhere it is the block height (parent false). Log ranges stay
     * in heights (blockNumber).
     */
    async evmBlock() {
      const b = await adapter.rpc("eth_getBlockByNumber", ["latest", false]);
      const ts = b?.timestamp !== undefined && b?.timestamp !== null ? Number(BigInt(b.timestamp)) : null; // the latest block's time (s)
      if (b && b.l1BlockNumber !== undefined && b.l1BlockNumber !== null) return { n: Number(BigInt(b.l1BlockNumber)), parent: true, ts };
      return { n: Number(BigInt(b?.number ?? (await adapter.rpc("eth_blockNumber", [])))), parent: false, ts };
    },
    async blockTime(n) {
      const b = await adapter.rpc("eth_getBlockByNumber", [hex(n), false]);
      return b ? Number(BigInt(b.timestamp)) : null;
    },
    now: () => adapter.now(),
    async balance(address) {
      return BigInt(await adapter.rpc("eth_getBalance", [address, "latest"]));
    },
    async code(address) {
      return adapter.rpc("eth_getCode", [address, "latest"]);
    },
    /** The diamond's logs for `topics` in [from, to] (one request; the indexer sizes the range). */
    async logs(fromBlock, toBlock, topics) {
      const address = await c.diamond();
      return adapter.rpc("eth_getLogs", [{ address, fromBlock: hex(fromBlock), toBlock: hex(toBlock), ...(topics ? { topics } : {}) }]);
    },
    /** Every SendRH event's topic0. */
    topics() {
      const t = [];
      abi.now().forEachEvent((e) => t.push(e.topicHash));
      return t;
    },
    /** The topic0s of modules that came with the release that taught the server their events (abi.mjs ABI_SOURCES). */
    freshTopics: () => abi.fresh?.() ?? [],
    parseLog: (log) => parseLog(abi.now(), log),
    decodeRevert: (data) => decodeRevert(abi.now(), data),
  };
  return c;
}
