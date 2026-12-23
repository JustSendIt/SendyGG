/**
 * The game's JSON-RPC routes for visitors (public mode, game/PUBLIC.md): /rpc (the shared practice
 * world) and /rpc/testnet. This machine's own page keeps server.mjs's and testnet.mjs's handlers as
 * they were; a visitor gets this gate in front of them:
 *
 *   - reads from an allowlist (VISITOR_READS), each checked for shape and size;
 *   - eth_getLogs only for the world's own contracts on the testnet, over a bounded span;
 *   - batches of at most cfg.rpc.batch[net] calls;
 *   - per-address rate limits, and on the testnet a pace for the calls that reach its RPC (its public
 *     endpoint allows about 25 reads a second for this whole server): they wait their turn at
 *     cfg.rpc.upstreamPerSec, first come first served, and a visitor may have only so many waiting;
 *     only a call that would wait too long is refused ("busy");
 *   - on the testnet, one short shared cache: many visitors asking the same thing cost one call. A
 *     visitor whose own move just landed reads fresh for a few seconds, so their next screen is current;
 *   - eth_sendTransaction, personal_sign and eth_signTypedData_v4 go to the server's hooks (the cast's
 *     guard, a practice visitor's own account): this file signs nothing;
 *   - on the practice chain (in-process: a heavy read is everyone's wait), eth_call and eth_estimateGas run with at
 *     most the gas one of a visitor's own moves may use, whatever the call asked for; an eth_call needs a `to`, and a
 *     `to`-less eth_estimateGas (the page's step before it deploys a contract) is for a visitor with a practice account,
 *     so many per ten minutes; and they take turns (practiceTurn): one in the chain at a time, each address's in its
 *     own line, the next from the address that has used the chain least lately, with a budget of chain time a minute
 *     per address. (An eth_call's answer doesn't say what gas it used, so the budget is the time it held the chain.)
 *
 * Everything refused comes back as a JSON-RPC error in words.
 */
import { LIMIT, MIN, isAddress, isHex32, lc, noteRefusal, rateLimiter } from "../sendrh/util.mjs";

/** Reads a visitor may make. eth_getBlockByNumber with whole transactions only on practice (in-process, no RPC budget). */
export const VISITOR_READS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_call",
  "eth_estimateGas",
  "eth_getBalance",
  "eth_getCode",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "eth_getBlockByNumber",
  "eth_gasPrice",
  "eth_getLogs",
]);
/** What goes to the server's hooks rather than the chain. */
const HOOKED = new Set(["eth_accounts", "eth_sendTransaction", "personal_sign", "eth_signTypedData_v4"]);
/** Reads whose answer is the same for every visitor for a moment (the testnet's shared cache). */
const SHARED = new Set(["eth_chainId", "net_version", "eth_blockNumber", "eth_call", "eth_estimateGas", "eth_getBalance", "eth_getCode", "eth_getBlockByNumber", "eth_gasPrice", "eth_getLogs"]);
/** Answers that never change once they exist (a mined receipt or transaction). */
const FOREVER = new Set(["eth_getTransactionReceipt", "eth_getTransactionByHash"]);
const LOG_CHUNK = 9_000_000; // testnet.mjs reads an address-filtered eth_getLogs in chunks of this many blocks
const DATA_MAX = 2 + 2 * 128 * 1024; // calldata of a read: 128 KB (a pocket diamond's deploy is about 7)
const GAS_MAX = 30_000_000n;
const TAGS = new Set(["latest", "pending", "safe", "finalized", "earliest"]);
const FRESH_MS = 5000;

export class RpcRefusal extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}
const refuse = (message, code = -32602, data) => {
  throw new RpcRefusal(code, message, data);
};
const hexQty = (v) => typeof v === "string" && /^0x[0-9a-fA-F]{1,64}$/.test(v);
const isTag = (v) => v === undefined || (typeof v === "string" && (TAGS.has(v) || hexQty(v)));
const tagOk = (v) => isTag(v) || refuse("the block must be latest, pending or a block number");

function checkCall(tx) {
  if (!tx || typeof tx !== "object" || Array.isArray(tx)) refuse("a call is an object: { to, data }");
  for (const k of Object.keys(tx)) if (!["from", "to", "data", "input", "value", "gas"].includes(k)) refuse(`a read call can't carry ${k}`);
  if (tx.from !== undefined && !isAddress(tx.from)) refuse("from must be an address");
  if (tx.to !== undefined && tx.to !== null && !isAddress(tx.to)) refuse("to must be an address");
  const data = tx.data ?? tx.input;
  if (data !== undefined && !(typeof data === "string" && /^0x([0-9a-fA-F]{2})*$/.test(data) && data.length <= DATA_MAX)) refuse("data must be hex, at most 128 KB");
  if (tx.value !== undefined && !hexQty(tx.value)) refuse("value must be a hex quantity");
  if (tx.gas !== undefined && !(hexQty(tx.gas) && BigInt(tx.gas) <= GAS_MAX)) refuse("gas must be a hex quantity of at most 30M");
}
const topicOk = (t) => t === null || isHex32(t) || (Array.isArray(t) && t.length <= 8 && t.every((x) => x === null || isHex32(x)));

/**
 * @param o.net       "local" | "testnet"
 * @param o.cfg       gate/config.mjs readConfig()
 * @param o.read      (method, params) => Promise: the chain (testnet.mjs testnetRead, or the practice chain)
 * @param o.addresses () => Promise<Set<lowercase address>>: the world's own contracts (the testnet's eth_getLogs)
 * @param o.head      () => Promise<number>: the chain's newest block (for an eth_getLogs span)
 */
export function createRpcGate({ net, cfg, read, addresses = async () => new Set(), head, clock = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const testnet = net === "testnet";
  const limit = rateLimiter(clock);
  // the most gas a visitor's read of the practice chain runs with: what one of their own moves may use (config.mjs
  // visitor.gasMax; a move that needs more is refused anyway, so no check of one needs more either)
  const READ_GAS = BigInt(cfg.visitor?.gasMax ?? 12_000_000);
  const HEAVY = new Set(["eth_call", "eth_estimateGas"]);

  /** A visitor's eth_call or eth_estimateGas on the practice chain as it is run: its `to` rule, and its gas held to READ_GAS. */
  function practiceCall(method, tx, ctx) {
    if (tx.to === undefined || tx.to === null) {
      if (method === "eth_call") refuse("a read needs the address it reads (`to`)");
      if (!ctx.visitor) refuse("start a practice game first: the game makes you an account");
      if (!limit(`depest:${ctx.who}`, R.deployEstimatesPer10Min, 10 * MIN)) refuse("slow down: that's a lot of contracts checked in ten minutes. Try again in a few minutes.", -32005, { rateLimited: true });
    }
    const asked = tx.gas === undefined ? READ_GAS : BigInt(tx.gas);
    return { ...tx, gas: "0x" + (asked < READ_GAS ? asked : READ_GAS).toString(16) };
  }

  // --- the practice chain's turns (visitors' eth_call and eth_estimateGas) -------------------------------------
  const lines = new Map(); // ip -> { q: [{ fn, ok, no, since }], used (ms of chain time, draining), at }
  let turn = false; // one is in the chain
  /** How much chain time an address has used lately: it drains at the minute's budget, so a full budget is a minute's. */
  const usedBy = (L, t) => {
    L.used = Math.max(0, L.used - ((t - L.at) * R.practiceBusyMsPerIpMin) / MIN);
    L.at = t;
    return L.used;
  };
  const busy = (message, data) => new RpcRefusal(-32005, message, { rateLimited: true, ...data });
  function pump() {
    if (turn) return;
    const t = clock();
    let best = null;
    for (const [ip, L] of lines) {
      const used = usedBy(L, t);
      if (!L.q.length) {
        if (used <= 0) lines.delete(ip);
      } else if (!best || used < best.used) best = L;
    }
    if (!best) return;
    const job = best.q.shift();
    if (t - job.since > R.practiceWaitMs) {
      noteRefusal(LIMIT.practiceWait);
      job.no(busy("the practice chain is busy right now: try again in a moment", { busy: true }));
      return pump();
    }
    turn = true;
    let over = false;
    // the turn ends when the chain answers; a call that never does gives the turn up (its answer still goes to its caller)
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(stuck);
      const t1 = clock();
      usedBy(best, t1);
      best.used += t1 - t;
      turn = false;
      pump();
    };
    const stuck = setTimeout(end, R.practiceStuckMs);
    stuck.unref?.();
    Promise.resolve()
      .then(job.fn)
      .then(job.ok, job.no)
      .finally(end);
  }
  /** A turn at the practice chain for one of `ip`'s heavy reads; refused (rate-limited) only past its budget or its line. */
  function practiceTurn(ip, fn) {
    const t = clock();
    let L = lines.get(ip);
    if (!L) lines.set(ip, (L = { q: [], used: 0, at: t }));
    if (usedBy(L, t) >= R.practiceBusyMsPerIpMin) throw (noteRefusal(LIMIT.practiceBusy), busy("slow down: your address has kept the practice chain busy for the last minute"));
    if (L.q.length >= R.practiceQueuePerIp) throw (noteRefusal(LIMIT.practiceLine), busy("the practice chain is busy with your earlier reads: try again in a moment", { busy: true }));
    return new Promise((ok, no) => {
      L.q.push({ fn, ok, no, since: t });
      pump();
    });
  }
  const cache = new Map(); // key -> { at, ttl, value: Promise }
  const fresh = new Map(); // who -> until (their own move landed: read past the cache)
  const R = cfg.rpc;
  const pace = { tokens: R.upstreamPerSec, at: clock(), line: Promise.resolve() }; // the testnet RPC's budget, shared by every visitor
  const waiting = new Map(); // ip -> calls waiting their turn

  /**
   * A turn at the testnet's RPC for `cost` calls (an eth_getLogs costs its chunks): at most
   * upstreamPerIpMin a minute per address, at most upstreamQueuePerIp of its calls waiting, then in line
   * at upstreamPerSec for everyone, refused only after upstreamWaitMs in line.
   */
  async function upstreamTurn(ip, cost = 1) {
    if (!testnet) return;
    if (!limit(`up:${ip}`, R.upstreamPerIpMin, MIN, cost)) refuse("slow down: this address asked the testnet too much in the last minute", -32005, { rateLimited: true });
    const mine = waiting.get(ip) ?? 0;
    if (mine >= R.upstreamQueuePerIp) refuse("the testnet is busy with your earlier reads: try again in a moment", -32005, { rateLimited: true, busy: true });
    waiting.set(ip, mine + 1);
    const since = clock();
    const turn = pace.line.then(async () => {
      for (;;) {
        const t = clock();
        pace.tokens = Math.min(R.upstreamPerSec, pace.tokens + ((t - pace.at) / 1000) * R.upstreamPerSec);
        pace.at = t;
        if (pace.tokens >= Math.min(cost, R.upstreamPerSec)) return (pace.tokens -= cost), true;
        if (t - since >= R.upstreamWaitMs) return false;
        await sleep(Math.max(5, Math.ceil(((cost - pace.tokens) / R.upstreamPerSec) * 1000)));
      }
    });
    pace.line = turn.catch(() => {});
    try {
      if (!(await turn)) refuse("the testnet is busy right now: try again in a moment", -32005, { rateLimited: true, busy: true });
    } finally {
      const left = (waiting.get(ip) ?? 1) - 1;
      if (left > 0) waiting.set(ip, left);
      else waiting.delete(ip);
    }
  }

  function sweep() {
    if (cache.size < 5000) return;
    const t = clock();
    for (const [k, v] of cache) if (t - v.at > v.ttl) cache.delete(k);
    for (const [k, until] of fresh) if (until < t) fresh.delete(k);
  }

  /** One read through the shared cache (testnet), counting what reaches the RPC. */
  async function cachedRead(method, params, ctx, cost = 1) {
    const shareable = testnet && (SHARED.has(method) || FOREVER.has(method));
    const key = method + JSON.stringify(params);
    const t = clock();
    const mine = (fresh.get(ctx.who) ?? 0) > t;
    if (shareable) {
      const hit = cache.get(key);
      if (hit && t - hit.at < hit.ttl && !(mine && SHARED.has(method))) return hit.value;
    }
    const value = !testnet && HEAVY.has(method) ? practiceTurn(ctx.ip, () => read(method, params)) : upstreamTurn(ctx.ip, cost).then(() => read(method, params));
    if (shareable) {
      cache.set(key, { at: t, ttl: R.cacheMs, value });
      value.then(
        (v) => {
          // a mined receipt or transaction never changes; "not yet" is asked again soon
          if (FOREVER.has(method)) cache.set(key, { at: clock(), ttl: v ? 10 * MIN : Math.min(R.cacheMs, 1000), value });
        },
        () => cache.delete(key),
      );
      sweep();
    }
    return value;
  }

  async function getLogs(filter, ctx) {
    if (!filter || typeof filter !== "object" || Array.isArray(filter)) refuse("eth_getLogs takes one filter object");
    for (const k of Object.keys(filter)) if (!["address", "fromBlock", "toBlock", "topics"].includes(k)) refuse(`eth_getLogs can't filter by ${k} here`);
    const addrs = Array.isArray(filter.address) ? filter.address : [filter.address];
    if (!addrs.length || addrs.length > 4 || !addrs.every(isAddress)) refuse("eth_getLogs needs the address of one of the game's contracts (at most 4)");
    if (testnet) {
      const known = await addresses();
      const stranger = addrs.find((a) => !known.has(lc(a)));
      if (stranger) refuse(`eth_getLogs reads the Send world's own contracts here; ${stranger} isn't one of them`, -32602, { notWorld: true });
    }
    if (filter.topics !== undefined && !(Array.isArray(filter.topics) && filter.topics.length <= 4 && filter.topics.every(topicOk))) refuse("topics: at most 4, each a 32-byte hash, a list of them, or null");
    tagOk(filter.fromBlock);
    tagOk(filter.toBlock);
    const top = await head();
    const n = (b, d) => (b === undefined || b === "latest" || b === "pending" || b === "safe" || b === "finalized" ? d : b === "earliest" ? 0 : Number(BigInt(b)));
    const from = n(filter.fromBlock, top);
    const to = Math.min(n(filter.toBlock, top), top);
    const span = Math.max(0, to - from + 1);
    if (testnet && span > R.logSpanMax) refuse(`eth_getLogs may read at most ${R.logSpanMax.toLocaleString("en-US")} blocks at once; ask for a shorter span`, -32602, { spanMax: R.logSpanMax });
    return cachedRead("eth_getLogs", [filter], ctx, Math.max(1, Math.ceil(span / LOG_CHUNK)));
  }

  /** One call: the result, or a thrown RpcRefusal / chain error. */
  async function call(msg, ctx) {
    const { method } = msg ?? {};
    let { params = [] } = msg ?? {};
    if (typeof method !== "string") refuse("a JSON-RPC call needs a method", -32600);
    if (!Array.isArray(params)) refuse("params must be a list");
    if (HOOKED.has(method)) {
      if (method === "eth_accounts") return ctx.accounts();
      if (method === "eth_sendTransaction") return ctx.send(params[0] ?? {});
      if (!ctx.sign) refuse(`${method} is not available here: your own wallet signs for you`, -32601);
      return ctx.sign(method, params);
    }
    if (!VISITOR_READS.has(method)) refuse(`${method} is not available to the game's visitors`, -32601);
    switch (method) {
      case "eth_call":
      case "eth_estimateGas":
        checkCall(params[0]);
        tagOk(params[1]);
        if (params.length > 2) refuse(`${method} takes a call and a block`);
        if (!testnet) params = [practiceCall(method, params[0], ctx), ...params.slice(1)];
        break;
      case "eth_getBalance":
      case "eth_getCode":
        if (!isAddress(params[0])) refuse("the first parameter is an address");
        tagOk(params[1]);
        break;
      case "eth_getTransactionReceipt":
      case "eth_getTransactionByHash":
        if (!isHex32(params[0]) || params.length > 1) refuse("give one transaction hash");
        break;
      case "eth_getBlockByNumber":
        tagOk(params[0]);
        if (params[1] === true && testnet) refuse("whole transactions per block aren't served on the testnet: read eth_getLogs and eth_getTransactionByHash");
        if (params.length > 2 || (params[1] !== undefined && typeof params[1] !== "boolean")) refuse("eth_getBlockByNumber takes a block and true/false");
        break;
      case "eth_getLogs":
        if (params.length !== 1) refuse("eth_getLogs takes one filter");
        return getLogs(params[0], ctx);
      default:
        if (params.length) refuse(`${method} takes no parameters`);
    }
    const result = await cachedRead(method, params, ctx);
    if (method === "eth_getTransactionReceipt" && result) fresh.set(ctx.who, clock() + FRESH_MS); // their move landed: their next reads are fresh
    return result;
  }

  /** One message or a batch: JSON-RPC answers, refusals included. `ctx`: { ip, who, accounts, send, sign? }. */
  async function handle(body, ctx) {
    const list = Array.isArray(body) ? body : [body];
    const max = R.batch[net];
    if (Array.isArray(body) && (body.length === 0 || body.length > max)) {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: `send between 1 and ${max} calls in one batch` } };
    }
    const one = async (msg) => {
      const id = msg?.id ?? null;
      try {
        if (!limit(`rpc:${ctx.ip}`, testnet ? R.perIpMin : R.practicePerIpMin, MIN)) refuse("slow down: too many calls from your address in the last minute", -32005, { rateLimited: true });
        return { jsonrpc: "2.0", id, result: await call(msg, ctx) };
      } catch (e) {
        // a chain's answer (a revert with its data, a throttle) has a JSON-RPC code; a fault of this server has none
        const known = e instanceof RpcRefusal || typeof e?.code === "number";
        return { jsonrpc: "2.0", id, error: known ? { code: e.code, message: e.message, ...(e.data !== undefined ? { data: e.data } : {}) } : { code: -32603, message: "the chain didn't answer that: try again in a moment" } };
      }
    };
    const out = await Promise.all(list.map(one));
    return Array.isArray(body) ? out : out[0];
  }

  return { handle, call, limit, cache, fresh };
}
