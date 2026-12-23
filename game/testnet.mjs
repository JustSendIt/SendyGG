/**
 * The Diamond Forge on Robinhood Chain Testnet: the server's half.
 *
 * The world there was deployed once by scripts/deploy-testnet.ts, which wrote
 * game/testnet/world.json. Players sign their own moves in their own wallet
 * (Brave Wallet, MetaMask, ...), which sends them to the chain itself; this
 * side only
 *   - forwards the page's reads to the testnet RPC (over HTTP/2, with an
 *     honest user agent, a short cache, a few at a time, and backing off when
 *     the RPC throttles),
 *   - signs the moves of the game's cast (Sendy, Rugger, ...) with their
 *     testnet-only keys from game/.testnet/cast-keys.json, after checking each
 *     one would succeed (a move that would revert is never broadcast, so
 *     Rugger's raids cost nothing), and
 *   - keeps one progress save per player wallet in game/.testnet/players/, encrypted under
 *     the testnet save's keyring (game/.testnet/keys/, game/sendrh/atrest.mjs).
 *
 * None of that asks who is calling: server.mjs serves /rpc/testnet and
 * /api/progress like this to this machine's own page only (its LOCAL_ONLY routes), in
 * batches of at most 64 calls, and the cast's keys sign whatever that page asks. A
 * visitor of the public game (game/PUBLIC.md) goes through game/gate/ instead:
 * testnetRead behind the read-only allowlist, castMove only for a signed-in Send ID
 * and only what gate/cast.mjs allows, and saves keyed by the session.
 *
 * Environment (for rehearsing against a local stand-in):
 *   SEND_TESTNET_RPC       the RPC (default https://rpc.testnet.chain.robinhood.com)
 *   SEND_TESTNET_DIR       world.json + cast.json (default game/testnet)
 *   SEND_TESTNET_STATE     cast keys + player saves (default game/.testnet)
 *   SEND_TESTNET_EXPLORER  block explorer (default https://explorer.testnet.chain.robinhood.com)
 */
import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Agent } from "undici";
import { Transaction, Wallet, getAddress } from "ethers";
import { openText, sealText } from "./sendrh/atrest.mjs";
import { keyDirOf, openKeyring } from "./sendrh/keyring.mjs";

const GAME = path.dirname(fileURLToPath(import.meta.url));
export const TESTNET = {
  name: "Robinhood Chain Testnet",
  rpcUrl: process.env.SEND_TESTNET_RPC ?? "https://rpc.testnet.chain.robinhood.com",
  /** What the player's wallet is told to use (a local stand-in keeps its own URL). */
  walletRpcUrl: process.env.SEND_TESTNET_RPC ?? "https://rpc.testnet.chain.robinhood.com",
  explorer: process.env.SEND_TESTNET_EXPLORER ?? "https://explorer.testnet.chain.robinhood.com",
  faucet: "https://faucet.testnet.chain.robinhood.com",
  dir: process.env.SEND_TESTNET_DIR ?? path.join(GAME, "testnet"),
  state: process.env.SEND_TESTNET_STATE ?? path.join(GAME, ".testnet"),
};
// honest about what is calling, without naming the person who runs it
const UA = "SendDiamondForge/1.0 (+https://sendy.gg)";
const WORLD_FILE = path.join(TESTNET.dir, "world.json");
const KEYS_FILE = path.join(TESTNET.state, "cast-keys.json");
const PLAYERS = path.join(TESTNET.state, "players");

/** Reads the page may make. */
const READS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getLogs",
  "eth_call",
  "eth_estimateGas",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
]);
/** Reads whose answer for "latest" may be reused for a moment. */
const CACHEABLE = new Set(["eth_call", "eth_getBalance", "eth_getCode", "eth_getBlockByNumber", "eth_blockNumber", "eth_getTransactionCount", "eth_gasPrice", "eth_getStorageAt"]);
const CACHE_MS = 1200;
const MAX_LOG_SPAN = 9_000_000; // the RPC caps an address-filtered eth_getLogs at 10M blocks

const log = (...a) => console.log(`[testnet ${new Date().toISOString().slice(11, 19)}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rpcError(code, message, data) {
  const e = new Error(message);
  e.code = code;
  if (data !== undefined) e.data = data;
  return e;
}

// --- the world and the cast ------------------------------------------------------
let world = null; // the manifest
let worldMtime = 0;
let cast = new Map(); // lowercase address -> Wallet

/** The manifest, re-read when the deploy script rewrites it; null before the first deploy. */
export async function testnetWorld() {
  if (!existsSync(WORLD_FILE)) return (world = null);
  const m = statSync(WORLD_FILE).mtimeMs;
  if (world && m === worldMtime) return world;
  world = JSON.parse(await readFile(WORLD_FILE, "utf8"));
  worldMtime = m;
  cast = new Map();
  if (existsSync(KEYS_FILE)) {
    const { keys } = JSON.parse(await readFile(KEYS_FILE, "utf8"));
    for (const k of keys) {
      const w = new Wallet(k);
      cast.set(w.address.toLowerCase(), w);
    }
  }
  const missing = world.cast.filter((a) => !cast.has(a.toLowerCase()));
  if (missing.length) log(`WARNING: no key for ${missing.length} cast wallet(s) in ${KEYS_FILE}; their moves will be refused`);
  log(`world ${world.diamond} on chain ${world.chainId} (${Object.keys(world.modules).length} modules)`);
  return world;
}

// --- reads ----------------------------------------------------------------------
const agent = new Agent({ allowH2: true, keepAliveTimeout: 15_000, connect: { timeout: 10_000 } });
let inFlight = 0;
const waiting = [];
async function slot() {
  if (inFlight < 6) return inFlight++;
  await new Promise((r) => waiting.push(r));
  return inFlight++;
}
function release() {
  inFlight--;
  waiting.shift()?.();
}

let rpcId = 0;
/** One JSON-RPC request to the testnet, retried through throttling. */
export async function upstream(method, params = []) {
  await slot();
  try {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(TESTNET.rpcUrl, {
          method: "POST",
          dispatcher: agent,
          headers: { "content-type": "application/json", accept: "application/json", "user-agent": UA },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        if (attempt < 4) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw rpcError(-32603, `the testnet RPC did not answer (${e.cause?.code ?? e.message})`);
      }
      // 429 is a throttle; a 403 here is the edge's bot check, which passes again after a pause
      if ((res.status === 429 || res.status === 403 || res.status >= 500) && attempt < 5) {
        await sleep(600 * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw rpcError(-32603, `the testnet RPC answered HTTP ${res.status}`);
      const j = await res.json();
      if (j.error) throw rpcError(j.error.code ?? -32603, j.error.message ?? "RPC error", j.error.data);
      return j.result;
    }
  } finally {
    release();
  }
}

const cache = new Map(); // key -> { at, value: Promise }
function cached(method, params) {
  const key = method + JSON.stringify(params);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = upstream(method, params);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  if (cache.size > 2000) for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
  return value;
}

/** "pending" means "latest" here: the game never sees another player's unmined moves. */
const pendingToLatest = (params) => params.map((p) => (p === "pending" ? "latest" : p));

async function getLogs(filter) {
  if (!filter?.address) throw rpcError(-32602, "eth_getLogs needs an address on the testnet");
  const w = await testnetWorld();
  const head = Number(await cached("eth_blockNumber", []));
  const num = (b, d) => (b === undefined || b === "latest" || b === "pending" ? d : b === "earliest" ? 0 : Number(b));
  let from = Math.max(num(filter.fromBlock, head), w?.startBlock ?? 0);
  const to = Math.min(num(filter.toBlock, head), head);
  const out = [];
  while (from <= to) {
    const end = Math.min(to, from + MAX_LOG_SPAN - 1);
    out.push(...(await upstream("eth_getLogs", [{ ...filter, fromBlock: "0x" + from.toString(16), toBlock: "0x" + end.toString(16) }])));
    from = end + 1;
  }
  return out;
}

// --- the cast's moves ---------------------------------------------------------------
// Nitro says "insufficient funds"; a Hardhat node (the local stand-in) "doesn't have enough funds"
const OUT_OF_FUNDS = /insufficient funds|doesn't have enough funds|not enough funds/i;
const outOfFunds = (w, from) =>
  rpcError(-32000, `${cast.has(from) ? "This cast member" : "The game server's wallet"} (${w.address.slice(0, 8)}…) is out of test ETH: tip ${cast.has(from) ? "them" : "it"} a little from your wallet (🌐 wallet sheet)`);
const nonces = new Map(); // address -> next nonce
const queues = new Map(); // address -> Promise (one move at a time per wallet)

async function castSend(tx, opts) {
  const w = cast.get(String(tx.from ?? "").toLowerCase());
  if (!w) throw rpcError(-32602, "the game signs only for its cast; your own moves go through your wallet");
  return signedSend(w, tx, opts);
}

/**
 * Signs and sends one move for a wallet the server holds (the cast, or the SendRH
 * operator in game/sendrh/): checked with eth_estimateGas first (a move that would
 * revert is never broadcast), one at a time per wallet, with its nonce tracked here.
 */
export async function signedSend(w, tx, { maxGas, measure } = {}) {
  if (!(await testnetWorld())) throw rpcError(-32000, "the Send world is not on the testnet yet: run scripts/deploy-testnet.ts");
  const from = w.address.toLowerCase();
  const run = (queues.get(from) ?? Promise.resolve()).then(async () => {
    const call = { from: w.address, to: tx.to, data: tx.data ?? "0x", value: tx.value ?? "0x0" };
    // a move that would revert is never broadcast: the refusal is the result
    let gas;
    try {
      gas = BigInt(await upstream("eth_estimateGas", [call]));
    } catch (e) {
      if (OUT_OF_FUNDS.test(e.message ?? "")) throw outOfFunds(w, from);
      throw rpcError(3, e.message ?? "execution reverted", { data: typeof e.data === "string" ? e.data : e.data?.data, preflight: true });
    }
    // a visitor's cast move (game/gate/) has a gas ceiling; nothing above it is broadcast
    if (maxGas !== undefined && gas > BigInt(maxGas)) throw rpcError(3, `that move needs ${gas} gas, more than a cast move for a visitor may use (${maxGas})`, { preflight: true, refusal: { name: "CastGuard", message: "that move is too big for the cast to make for a visitor" } });
    const [price, pending] = await Promise.all([upstream("eth_gasPrice", []), nonces.has(from) ? null : upstream("eth_getTransactionCount", [w.address, "pending"])]);
    // a visitor's cast move (game/gate/): its last check (a pocket diamond's crown function, H1) and what the wallet
    // holds just before, in this wallet's own queue; a refusal here broadcasts nothing
    if (measure?.ready) await measure.ready();
    const before = measure ? await measure.read() : null;
    if (pending !== null) nonces.set(from, Number(pending));
    const nonce = nonces.get(from);
    const signed = await w.signTransaction(
      Transaction.from({
        type: 2,
        chainId: world.chainId,
        nonce,
        to: tx.to ? getAddress(tx.to) : null,
        data: call.data,
        value: BigInt(call.value),
        gasLimit: (gas * 13n) / 10n + 20_000n,
        maxFeePerGas: BigInt(price) * 2n,
        maxPriorityFeePerGas: 0n,
      }),
    );
    try {
      const hash = await upstream("eth_sendRawTransaction", [signed]);
      nonces.set(from, nonce + 1);
      log(`${cast.has(from) ? "cast" : "server wallet"} ${w.address.slice(0, 8)} sent ${hash}`);
      if (measure) {
        // ...and after its receipt, before this wallet's next move: what the move cost it (gate/cast.mjs countPaid)
        let receipt = null;
        for (let i = 0; i < 180 && !receipt; i++) {
          receipt = await upstream("eth_getTransactionReceipt", [hash]).catch(() => null);
          if (!receipt) await sleep(500);
        }
        const after = receipt ? await measure.read().catch(() => null) : null;
        try {
          measure.done({ before, after, receipt, hash });
        } catch {}
      }
      return hash;
    } catch (e) {
      nonces.delete(from); // re-read it next time
      if (OUT_OF_FUNDS.test(e.message ?? "")) throw outOfFunds(w, from);
      throw e;
    }
  });
  queues.set(from, run.catch(() => {}));
  return run;
}

/**
 * One read for a visitor of the public game (gate/rpc.mjs checked it first): the same path as the page's
 * reads below, without clearing the shared cache when a receipt lands (the gate keeps its own).
 */
export async function testnetRead(method, params = []) {
  if (!(await testnetWorld())) throw rpcError(-32000, "the Send world is not on the testnet yet");
  if (method === "eth_chainId") return "0x" + world.chainId.toString(16);
  if (method === "eth_getLogs") return getLogs(params[0]);
  if (!READS.has(method)) throw rpcError(-32601, `method ${method} is not available to the game`);
  const p = pendingToLatest(params);
  const latest = !p.some((x) => typeof x === "string" && /^0x[0-9a-f]+$/i.test(x) && x.length < 20);
  return CACHEABLE.has(method) && latest ? cached(method, p) : upstream(method, p);
}

/** The cast's move for a visitor, once gate/cast.mjs allowed it (the same signer as the page's). */
export const castMove = async (tx, opts) => (await testnetWorld(), castSend(tx, opts)); // the cast's keys load with the world

/** Answers one JSON-RPC message from the page. */
export async function handleTestnetRpc(msg) {
  const { id = null, method, params = [] } = msg ?? {};
  try {
    if (!(await testnetWorld())) throw rpcError(-32000, "the Send world is not on the testnet yet: run scripts/deploy-testnet.ts");
    let result;
    if (method === "eth_sendTransaction") result = await castSend(params[0] ?? {});
    else if (method === "eth_accounts") result = world.cast;
    else if (method === "eth_chainId") result = "0x" + world.chainId.toString(16);
    else if (method === "eth_getLogs") result = await getLogs(params[0]);
    else if (method === "eth_getTransactionReceipt") {
      result = await upstream(method, params);
      if (result) cache.clear(); // a move landed: reads from before it are stale
    }
    else if (!READS.has(method)) throw rpcError(-32601, `method ${method} is not available to the game`);
    else {
      const p = pendingToLatest(params);
      const latest = !p.some((x) => typeof x === "string" && /^0x[0-9a-f]+$/i.test(x) && x.length < 20); // no explicit block number
      result = CACHEABLE.has(method) && latest ? await cached(method, p) : await upstream(method, p);
    }
    return { jsonrpc: "2.0", id, result };
  } catch (err) {
    return { jsonrpc: "2.0", id, error: { code: err.code ?? -32603, message: err.message, data: err.data } };
  }
}

/** What the page needs to know before it plays. */
export async function testnetState() {
  const w = await testnetWorld();
  const base = {
    net: "testnet",
    name: TESTNET.name,
    rpcUrl: TESTNET.walletRpcUrl,
    explorer: TESTNET.explorer,
    faucet: TESTNET.faucet,
  };
  if (!w) return { ...base, ready: false, chainId: 46630 };
  const head = await cached("eth_getBlockByNumber", ["latest", false]).catch(() => null);
  return {
    ...base,
    ready: true,
    chainId: w.chainId,
    accounts: w.cast,
    castSigner: w.cast.map((a) => cast.has(a.toLowerCase())),
    block: head ? Number(head.number) : null,
    timestamp: head ? Number(head.timestamp) : null,
    saveId: w.diamond.toLowerCase(),
  };
}

export async function testnetManifest() {
  return testnetWorld();
}

// --- progress, one save per player wallet ---------------------------------------------
const writes = new Map();
// a wallet's save, or (public mode, gate/saves.mjs) an email session's: acct-<Send ID>
const fileOf = (player) => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(player)) && !/^acct-[1-9][0-9]{0,15}$/.test(String(player))) throw rpcError(400, "player must be a wallet address");
  return path.join(PLAYERS, `${player.toLowerCase()}.json`);
};
export async function readPlayer(player) {
  const w = await testnetWorld();
  const f = fileOf(player);
  const text = existsSync(f) ? openText(openKeyring(keyDirOf(TESTNET.state)), await readFile(f, "utf8")) : null;
  const saved = text ? JSON.parse(text) : {};
  // a save from an earlier testnet world (a redeploy) starts over
  const saveId = w?.diamond.toLowerCase() ?? "";
  return saved.saveId === saveId ? saved : { saveId };
}
export async function writePlayer(player, body) {
  const w = await testnetWorld();
  if (!w || body?.saveId !== w.diamond.toLowerCase()) throw rpcError(409, "stale save: this page belongs to another testnet world");
  const f = fileOf(player);
  const text = sealText(openKeyring(keyDirOf(TESTNET.state)), JSON.stringify(body));
  const prev = writes.get(f) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await mkdir(PLAYERS, { recursive: true, mode: 0o700 });
    await writeFile(f + ".tmp", text, { mode: 0o600 });
    await rename(f + ".tmp", f);
  });
  writes.set(f, next);
  await next;
}
