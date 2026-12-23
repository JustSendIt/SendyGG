/**
 * The read-only JSON-RPC route for visitors: the allowlist, eth_getLogs's addresses and span, batch
 * caps, rate limits (per address, and the testnet's upstream budget), and the shared cache.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig } from "../config.mjs";
import { VISITOR_READS, createRpcGate } from "../rpc.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

const WORLD = "0x00000000000000000000000000000000000000d1";
const STRANGER = "0x00000000000000000000000000000000000000e1";
function setup({ net = "testnet", env = {}, clock = Date.now, sleep } = {}) {
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env });
  const calls = [];
  const read = async (method, params) => {
    calls.push([method, params]);
    if (method === "eth_blockNumber") return "0x" + (100_000_000).toString(16);
    if (method === "eth_getTransactionReceipt") return params[0].endsWith("1") ? { status: "0x1" } : null;
    if (method === "eth_call" && params[0].data === "0xdead") throw Object.assign(new Error("execution reverted"), { code: 3, data: "0x08c379a0" });
    return `${method}:ok`;
  };
  const gate = createRpcGate({ net, cfg, read, addresses: async () => new Set([WORLD]), head: async () => 100_000_000, clock, ...(sleep ? { sleep } : {}) });
  const ctx = (ip = "203.0.113.9", extra = {}) => ({ ip, who: ip, accounts: () => ["0xcast"], send: async () => "0xhash", ...extra });
  const one = (method, params = [], c = ctx()) => gate.handle({ jsonrpc: "2.0", id: 1, method, params }, c);
  const upstream = (m) => calls.filter(([x]) => !m || x === m).length;
  return { cfg, gate, calls, one, ctx, upstream };
}

test("rpc: only the allowlisted reads; signing and sending go to the server's hooks; nothing else", async () => {
  const { one, ctx } = setup();
  for (const m of ["eth_sendRawTransaction", "eth_getStorageAt", "eth_getTransactionCount", "debug_traceTransaction", "hardhat_setBalance", "evm_increaseTime", "eth_signTransaction", "admin_peers", "eth_newFilter", "eth_subscribe"]) {
    const r = await one(m, []);
    assert.equal(r.error?.code, -32601, m);
    assert.match(r.error.message, /not available/);
  }
  assert.deepEqual([...VISITOR_READS].sort(), ["eth_blockNumber", "eth_call", "eth_chainId", "eth_estimateGas", "eth_gasPrice", "eth_getBalance", "eth_getBlockByNumber", "eth_getCode", "eth_getLogs", "eth_getTransactionByHash", "eth_getTransactionReceipt", "net_version"]);
  assert.equal((await one("eth_chainId")).result, "eth_chainId:ok");
  assert.deepEqual((await one("eth_accounts")).result, ["0xcast"]);
  assert.equal((await one("eth_sendTransaction", [{ from: "0xcast" }])).result, "0xhash");
  const sign = await one("personal_sign", ["0x00", "0xabc"]);
  assert.equal(sign.error.code, -32601, "the testnet route signs nothing");
  assert.equal((await one("personal_sign", ["0x00", "0xabc"], ctx("1.2.3.4", { sign: async () => "0xsig" }))).result, "0xsig");
  // shapes
  assert.equal((await one("eth_call", [{ to: WORLD, data: "0x12", nonce: "0x1" }, "latest"])).error.code, -32602);
  assert.equal((await one("eth_call", [{ to: "nope" }, "latest"])).error.code, -32602);
  assert.equal((await one("eth_call", [{ to: WORLD, data: "0x" + "00".repeat(200_000) }, "latest"])).error.code, -32602, "calldata over 128 KB");
  assert.equal((await one("eth_call", [{ to: WORLD, gas: "0x" + (40_000_000).toString(16) }, "latest"])).error.code, -32602, "gas over 30M");
  assert.equal((await one("eth_getBalance", ["0x12", "latest"])).error.code, -32602);
  assert.equal((await one("eth_getTransactionReceipt", ["0x12"])).error.code, -32602);
  assert.equal((await one("eth_blockNumber", ["x"])).error.code, -32602);
  // a revert keeps its code and data (the page decodes the reason)
  const rev = await one("eth_call", [{ to: WORLD, data: "0xdead" }, "latest"]);
  assert.deepEqual(rev.error, { code: 3, message: "execution reverted", data: "0x08c379a0" });
});

test("rpc: whole blocks only on practice; eth_getLogs for the world's own contracts over a bounded span", async () => {
  const t = setup();
  assert.match((await t.one("eth_getBlockByNumber", ["latest", true])).error.message, /whole transactions/);
  assert.equal((await t.one("eth_getBlockByNumber", ["latest", false])).result, "eth_getBlockByNumber:ok");
  const p = setup({ net: "local" });
  assert.equal((await p.one("eth_getBlockByNumber", ["0x5", true])).result, "eth_getBlockByNumber:ok");

  const logs = (f) => t.one("eth_getLogs", [f]);
  assert.match((await logs({ fromBlock: "0x0" })).error.message, /address/);
  assert.equal((await logs({ address: STRANGER, fromBlock: "latest" })).error.data.notWorld, true);
  assert.equal((await logs({ address: [WORLD, STRANGER] })).error.data.notWorld, true);
  assert.match((await logs({ address: WORLD, blockHash: "0x" + "1".repeat(64) })).error.message, /can't filter by blockHash/);
  assert.match((await logs({ address: WORLD, topics: [1, 2] })).error.message, /topics/);
  assert.match((await logs({ address: WORLD, topics: [null, null, null, null, null] })).error.message, /topics/);
  const wide = await logs({ address: WORLD, fromBlock: "0x0", toBlock: "latest" });
  assert.equal(wide.error.data.spanMax, t.cfg.rpc.logSpanMax, "100M blocks is past the 60M cap");
  const before = t.upstream("eth_getLogs");
  const ok = await logs({ address: WORLD, fromBlock: "0x" + (60_000_000).toString(16), toBlock: "latest", topics: ["0x" + "a".repeat(64), null] });
  assert.equal(ok.result, "eth_getLogs:ok");
  assert.equal(t.upstream("eth_getLogs"), before + 1);
  // practice: any address (pocket diamonds), no span cap (the chain is in-process)
  assert.equal((await p.one("eth_getLogs", [{ address: STRANGER, fromBlock: "0x0", toBlock: "latest" }])).result, "eth_getLogs:ok");
});

test("rpc: batches are capped per chain", async () => {
  const t = setup();
  const batch = (n) => Array.from({ length: n }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "eth_blockNumber", params: [] }));
  const ok = await t.gate.handle(batch(64), t.ctx());
  assert.equal(ok.length, 64);
  const over = await t.gate.handle(batch(65), t.ctx());
  assert.equal(over.error.code, -32600);
  assert.match(over.error.message, /between 1 and 64/);
  assert.equal((await t.gate.handle([], t.ctx())).error.code, -32600);
  const p = setup({ net: "local" });
  assert.equal((await p.gate.handle(batch(100), p.ctx())).length, 100);
  assert.equal((await p.gate.handle(batch(101), p.ctx())).error.code, -32600);
});

test("rpc: per-address limits hold; the testnet's RPC budget is paced for everyone, and refused only past a wait", async () => {
  let now = Date.UTC(2026, 9, 29, 12);
  const clock = () => now;
  const t = setup({ clock, env: { RPC_PER_IP_MIN: "5", PRACTICE_RPC_PER_IP_MIN: "8", RPC_UPSTREAM_PER_IP_MIN: "1000", RPC_UPSTREAM_PER_SEC: "1000", RPC_CACHE_MS: "0" } });
  for (let i = 0; i < 5; i++) assert.ok(!(await t.one("eth_chainId", [], t.ctx("10.0.0.1"))).error, `call ${i}`);
  const sixth = await t.one("eth_chainId", [], t.ctx("10.0.0.1"));
  assert.equal(sixth.error.code, -32005);
  assert.equal(sixth.error.data.rateLimited, true);
  assert.ok(!(await t.one("eth_chainId", [], t.ctx("10.0.0.2"))).error, "another address has its own allowance");
  now += 61_000;
  assert.ok(!(await t.one("eth_chainId", [], t.ctx("10.0.0.1"))).error, "a minute later it may call again");
  // the testnet's pace: 3 calls a second for every address together; a fourth waits its turn (the clock moves while it sleeps)
  const sleep = async (ms) => void (now += ms);
  const g = setup({ clock, sleep, env: { RPC_UPSTREAM_PER_SEC: "3", RPC_CACHE_MS: "0" } });
  const t0 = now;
  const r = [];
  for (const ip of ["10.0.1.1", "10.0.1.2", "10.0.1.3", "10.0.1.4"]) r.push(await g.one("eth_gasPrice", [], g.ctx(ip)));
  assert.ok(r.every((x) => !x.error), "nobody refused: the fourth waited");
  assert.ok(now - t0 >= 330, `the fourth waited about a third of a second (${now - t0} ms)`);
  // with no time to wait, the same call is refused as busy
  const b = setup({ clock, sleep, env: { RPC_UPSTREAM_PER_SEC: "3", RPC_CACHE_MS: "0", RPC_UPSTREAM_WAIT_MS: "0" } });
  const rb = [];
  for (const ip of ["10.0.2.1", "10.0.2.2", "10.0.2.3", "10.0.2.4"]) rb.push(await b.one("eth_gasPrice", [], b.ctx(ip)));
  assert.equal(rb.filter((x) => x.error?.data?.busy).length, 1, "the fourth this second is busy");
  // one address may only have so many calls waiting: the rest are refused at once (others keep their turn)
  const q = setup({ clock: Date.now, env: { RPC_UPSTREAM_PER_SEC: "1", RPC_CACHE_MS: "0", RPC_UPSTREAM_QUEUE_PER_IP: "2", RPC_UPSTREAM_WAIT_MS: "60000" } });
  const flood = Array.from({ length: 5 }, (_, i) => q.one("eth_call", [{ to: WORLD, data: "0x0" + i }, "latest"], q.ctx("10.0.3.1")));
  const settled = await Promise.race([Promise.all(flood.slice(2)), new Promise((r) => setTimeout(() => r("timeout"), 2000))]);
  assert.notEqual(settled, "timeout");
  assert.ok(settled.every((x) => x.error?.data?.busy), "past two waiting, refused at once");
  // per-address upstream: a wide eth_getLogs costs its 9M-block chunks
  const u = setup({ clock, sleep, env: { RPC_UPSTREAM_PER_IP_MIN: "4", RPC_UPSTREAM_PER_SEC: "100", RPC_CACHE_MS: "0" } });
  const wide = await u.one("eth_getLogs", [{ address: WORLD, fromBlock: "0x" + (60_000_000).toString(16) }], u.ctx("10.0.2.1"));
  assert.equal(wide.error.data.rateLimited, true, "40M blocks is 5 chunks, over this address's 4");
  // practice has no upstream: the in-process chain answers
  const p = setup({ net: "local", clock, env: { RPC_UPSTREAM_PER_SEC: "1", RPC_CACHE_MS: "0" } });
  for (let i = 0; i < 5; i++) assert.ok(!(await p.one("eth_gasPrice", [], p.ctx(`10.0.3.${i}`))).error);
  // and its own per-address limit (in-process reads cost no RPC budget): the testnet's 5 don't apply
  const pq = setup({ net: "local", clock, env: { RPC_PER_IP_MIN: "5", PRACTICE_RPC_PER_IP_MIN: "8" } });
  for (let i = 0; i < 8; i++) assert.ok(!(await pq.one("eth_chainId", [], pq.ctx("10.0.4.1"))).error, `practice call ${i}`);
  assert.equal((await pq.one("eth_chainId", [], pq.ctx("10.0.4.1"))).error.data.rateLimited, true);
});

test("rpc: the testnet cache shares one upstream call among visitors; your own landed move reads fresh", async () => {
  let now = Date.UTC(2026, 9, 29, 12);
  const clock = () => now;
  const t = setup({ clock });
  const call = [{ to: WORLD, data: "0x70a08231" }, "latest"];
  await Promise.all(["1.1.1.1", "2.2.2.2", "3.3.3.3"].map((ip) => t.one("eth_call", call, t.ctx(ip))));
  assert.equal(t.upstream("eth_call"), 1, "three visitors, one call to the testnet");
  await t.one("eth_call", call, t.ctx("4.4.4.4"));
  assert.equal(t.upstream("eth_call"), 1, "still inside the 2 s");
  now += 2500;
  await t.one("eth_call", call, t.ctx("4.4.4.4"));
  assert.equal(t.upstream("eth_call"), 2, "stale after the window");
  // a mined receipt is kept; "not mined yet" is asked again soon
  const mined = "0x" + "0".repeat(63) + "1";
  const pending = "0x" + "0".repeat(63) + "2";
  await t.one("eth_getTransactionReceipt", [mined], t.ctx("5.5.5.5"));
  now += 60_000;
  await t.one("eth_getTransactionReceipt", [mined], t.ctx("6.6.6.6"));
  assert.equal(t.upstream("eth_getTransactionReceipt"), 1, "a mined receipt never changes");
  await t.one("eth_getTransactionReceipt", [pending], t.ctx("5.5.5.5"));
  now += 1500;
  await t.one("eth_getTransactionReceipt", [pending], t.ctx("5.5.5.5"));
  assert.equal(t.upstream("eth_getTransactionReceipt"), 3);
  // 5.5.5.5's move landed: its next read of the same thing bypasses the cache; others still share it
  await t.one("eth_call", call, t.ctx("7.7.7.7"));
  const n = t.upstream("eth_call");
  await t.one("eth_getTransactionReceipt", [mined], { ...t.ctx("5.5.5.5"), who: "me" });
  await t.one("eth_call", call, { ...t.ctx("5.5.5.5"), who: "me" });
  assert.equal(t.upstream("eth_call"), n + 1, "fresh for the one whose move landed");
  await t.one("eth_call", call, t.ctx("8.8.8.8"));
  assert.equal(t.upstream("eth_call"), n + 1, "and the fresh answer is shared");
  // the practice route reads the in-process chain directly
  const p = setup({ net: "local", clock });
  await p.one("eth_call", call, p.ctx("1.1.1.1"));
  await p.one("eth_call", call, p.ctx("2.2.2.2"));
  assert.equal(p.upstream("eth_call"), 2);
});

// --- the practice chain's heavy reads (eth_call, eth_estimateGas): gas held, `to` rules, turns, a budget of chain time ---
/** A practice gate over a chain the test steers: `hold` makes each read wait for release(); `cost` moves the clock per read. */
function practice({ env = {}, cost = 0, hold = false } = {}) {
  let now = Date.UTC(2026, 11, 8, 12);
  const cfg = readConfig({ PUBLIC_ORIGIN: "https://play.example.test", ...env });
  const ran = []; // [method, call, ip-marker] in the order the chain saw them
  const waiting = [];
  const read = async (method, params) => {
    ran.push([method, params[0]]);
    if (hold) await new Promise((r) => waiting.push(r));
    now += cost;
    return "0x01";
  };
  const gate = createRpcGate({ net: "local", cfg, read, head: async () => 1, clock: () => now });
  const ctx = (ip = "203.0.113.9", extra = {}) => ({ ip, who: ip, accounts: () => [], send: async () => "0xhash", ...extra });
  const one = (method, params, c = ctx()) => gate.handle({ jsonrpc: "2.0", id: 1, method, params }, c);
  return { cfg, gate, ran, one, ctx, release: () => waiting.shift()?.(), held: () => waiting.length, tick: (ms) => (now += ms) };
}
const settle = () => new Promise((r) => setImmediate(r));

test("practice rpc: a visitor's eth_call and eth_estimateGas run with at most a move's gas, whatever they asked for", async () => {
  const p = practice();
  const top = "0x" + (12_000_000).toString(16);
  assert.equal((await p.one("eth_call", [{ to: WORLD, data: "0x12", gas: "0x" + (30_000_000).toString(16) }, "latest"])).result, "0x01");
  assert.equal(p.ran.at(-1)[1].gas, top, "30M asked, 12M run");
  await p.one("eth_call", [{ to: WORLD, data: "0x12" }, "latest"]);
  assert.equal(p.ran.at(-1)[1].gas, top, "none asked, 12M run (never the chain's own block limit)");
  await p.one("eth_estimateGas", [{ to: WORLD, data: "0x12", gas: "0x186a0" }]);
  assert.equal(p.ran.at(-1)[1].gas, "0x186a0", "less is kept");
  assert.equal((await p.one("eth_call", [{ to: WORLD, data: "0x12", gas: "0x" + (30_000_001).toString(16) }, "latest"])).error.code, -32602);
  // a smaller PRACTICE_GAS_MAX is the reads' ceiling too
  const q = practice({ env: { PRACTICE_GAS_MAX: "3000000" } });
  await q.one("eth_call", [{ to: WORLD, data: "0x12" }, "latest"]);
  assert.equal(q.ran.at(-1)[1].gas, "0x" + (3_000_000).toString(16));
});

test("practice rpc: a call with no `to` is never an eth_call; as a deploy's estimate it is for a visitor with an account, so many per ten minutes", async () => {
  const p = practice({ env: { PRACTICE_DEPLOY_ESTIMATES_PER_10MIN: "3" } });
  const init = [{ from: "0x" + "a1".repeat(20), data: "0x6000" }];
  let r = await p.one("eth_call", [init[0], "latest"]);
  assert.equal(r.error.code, -32602);
  assert.match(r.error.message, /needs the address/);
  r = await p.one("eth_call", [{ to: null, data: "0x6000" }, "latest"]);
  assert.equal(r.error.code, -32602, "to: null is no `to` either");
  r = await p.one("eth_estimateGas", init);
  assert.match(r.error.message, /start a practice game first/, "a guest with no account");
  assert.equal(p.ran.length, 0, "none of them reached the chain");
  const mine = p.ctx("203.0.113.9", { who: "v7", visitor: true });
  for (let i = 0; i < 3; i++) assert.equal((await p.one("eth_estimateGas", init, mine)).result, "0x01", `deploy estimate ${i + 1}`);
  assert.equal(p.ran.at(-1)[1].gas, "0x" + (12_000_000).toString(16), "held to a move's gas");
  r = await p.one("eth_estimateGas", init, mine);
  assert.equal(r.error.code, -32005);
  assert.equal(r.error.data.rateLimited, true);
  assert.equal((await p.one("eth_estimateGas", init, p.ctx("203.0.113.9", { who: "v8", visitor: true }))).result, "0x01", "another account at the same address");
  assert.equal((await p.one("eth_estimateGas", [{ to: WORLD, data: "0x12" }], mine)).result, "0x01", "an estimate of a move to a contract is not counted here");
  p.tick(10 * 60_000 + 1);
  assert.equal((await p.one("eth_estimateGas", init, mine)).result, "0x01", "ten minutes later");
  // the default leaves room for a day's deploys in one sitting
  assert.ok(readConfig({ PUBLIC_ORIGIN: "https://play.example.test" }).rpc.deployEstimatesPer10Min >= 3 * readConfig({ PUBLIC_ORIGIN: "https://play.example.test" }).visitor.deploysPerDay);
  // the testnet's route is the wallet's own business: unchanged
  const t = setup();
  assert.equal((await t.one("eth_estimateGas", init)).result, "eth_estimateGas:ok");
});

test("practice rpc: heavy reads take turns, one in the chain at a time, the next from the address that has used it least", async () => {
  const p = practice({ hold: true, cost: 100 });
  const call = (n) => [{ to: WORLD, data: "0x" + n.toString(16).padStart(2, "0") }, "latest"];
  const done = [];
  const go = (n, ip) => p.one("eth_call", call(n), p.ctx(ip)).then((r) => done.push([n, r.result ?? r.error.message]));
  // address A sends five at once (a batch); then B sends one
  const all = [1, 2, 3, 4, 5].map((n) => go(n, "10.0.0.1"));
  await settle();
  assert.equal(p.ran.length, 1, "one in the chain, four waiting");
  all.push(go(9, "10.0.0.2"));
  await settle();
  assert.equal(p.ran.length, 1);
  p.release();
  await settle();
  assert.equal(p.ran.at(-1)[1].data, "0x09", "B's one read goes ahead of A's four that wait");
  for (let i = 0; i < 5; i++) {
    p.release();
    await settle();
  }
  await Promise.all(all);
  assert.deepEqual(p.ran.map(([, c]) => c.data), ["0x01", "0x09", "0x02", "0x03", "0x04", "0x05"]);
  assert.equal(done.length, 6);
  assert.ok(done.every(([, r]) => r === "0x01"));
  // light reads never wait in that line
  const q = practice({ hold: true });
  const heavy = q.one("eth_call", call(1), q.ctx("10.0.0.1"));
  await settle();
  const light = q.one("eth_blockNumber", [], q.ctx("10.0.0.2"));
  await settle();
  assert.equal(q.ran.length, 2, "eth_blockNumber went straight in");
  q.release();
  q.release();
  await Promise.all([heavy, light]);
});

test("practice rpc: an address may keep the chain busy only so long a minute, and have only so many reads waiting; others are untouched", async () => {
  // each read holds the chain 5 s (a 12M-gas loop); the budget is 20 s of chain time a minute
  const p = practice({ cost: 5000, env: { PRACTICE_RPC_BUSY_MS_PER_IP_MIN: "20000" } });
  const call = [{ to: WORLD, data: "0x12" }, "latest"];
  // (the count drains as the minute runs, so it is 30 s of chain time in a row before the first refusal: six reads)
  for (let i = 0; i < 6; i++) assert.equal((await p.one("eth_call", call, p.ctx("10.0.0.1"))).result, "0x01", `read ${i + 1}`);
  const over = await p.one("eth_call", call, p.ctx("10.0.0.1"));
  assert.equal(over.error.code, -32005);
  assert.equal(over.error.data.rateLimited, true);
  assert.match(over.error.message, /kept the practice chain busy/);
  assert.equal(p.ran.length, 6, "the seventh never reached the chain");
  assert.equal((await p.one("eth_call", call, p.ctx("10.0.0.2"))).result, "0x01", "another address");
  assert.equal((await p.one("eth_blockNumber", [], p.ctx("10.0.0.1"))).result, "0x01", "a light read is not in this budget");
  p.tick(30_000); // half a minute drains half the budget
  assert.equal((await p.one("eth_call", call, p.ctx("10.0.0.1"))).result, "0x01");
  // ordinary play, and well past it: 5,000 reads of 5 ms each, one after another, never meet the default budget
  const n = practice({ cost: 5 });
  for (let i = 0; i < 5000; i++) assert.equal((await n.one("eth_call", call, n.ctx("10.0.0.1"))).result, "0x01");
  // a line of its own: at most PRACTICE_RPC_QUEUE_PER_IP waiting
  const q = practice({ hold: true, env: { PRACTICE_RPC_QUEUE_PER_IP: "3" } });
  const sent = [1, 2, 3, 4].map(() => q.one("eth_call", call, q.ctx("10.0.0.1"))); // one runs, three wait
  await settle();
  const fifth = await q.one("eth_call", call, q.ctx("10.0.0.1"));
  assert.equal(fifth.error.data.busy, true);
  const other = q.one("eth_call", call, q.ctx("10.0.0.2"));
  for (let i = 0; i < 5; i++) {
    q.release();
    await settle();
  }
  assert.ok((await Promise.all([...sent, other])).every((r) => r.result === "0x01"));
});

test("practice rpc: a read that waited too long is refused as busy, and a read the chain never answers gives its turn up", async () => {
  const call = [{ to: WORLD, data: "0x12" }, "latest"];
  // waited too long: its turn comes 2.5 s after it asked, past PRACTICE_RPC_WAIT_MS
  const p = practice({ hold: true, env: { PRACTICE_RPC_WAIT_MS: "2000" } });
  const first = p.one("eth_call", call, p.ctx("10.0.0.1"));
  await settle();
  const late = p.one("eth_call", call, p.ctx("10.0.0.3"));
  await settle();
  assert.equal(p.ran.length, 1);
  p.tick(2500);
  p.release();
  const r = await late;
  assert.equal(r.error.code, -32005);
  assert.equal(r.error.data.busy, true);
  assert.equal((await first).result, "0x01");
  assert.equal(p.ran.length, 1, "the late one never reached the chain");
  // never answered: the turn is given up after PRACTICE_RPC_STUCK_MS, and the next read goes in
  const q = practice({ hold: true, env: { PRACTICE_RPC_STUCK_MS: "30" } });
  const stuck = q.one("eth_call", call, q.ctx("10.0.0.1"));
  await settle();
  const next = q.one("eth_call", call, q.ctx("10.0.0.2"));
  for (let i = 0; i < 200 && q.ran.length < 2; i++) await new Promise((ok) => setTimeout(ok, 10));
  assert.equal(q.ran.length, 2, "the second got its turn");
  q.release();
  q.release();
  assert.equal((await stuck).result, "0x01", "a slow answer still reaches its caller");
  assert.equal((await next).result, "0x01");
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["practiceBusy"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
