/**
 * T17/T18 of the a00ccec check, the server's half: what the pages that pin what they show rely on. Two reads at
 * "latest" a moment apart can be one shared answer (the public gate keeps a testnet answer RPC_CACHE_MS, testnet.mjs
 * a "latest" one 1.2 s), so such a page reads at one block number instead (chain.js headBlock()): on every path a read
 * takes (the public gate's testnet and practice routes, this machine's own /rpc/testnet), an answer at a block number is
 * that block's, never the cached "latest" one, and a block past the head is the node's refusal, never kept.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { blockChain, gateOver, testnetEnv } from "./block-chain.mjs";

process.env.PUBLIC_ORIGIN = "http://play.example.test";
delete process.env.TRUST_PROXY;

const TO = "0x" + "d1".padStart(40, "0");
const hex = (n) => "0x" + n.toString(16);
const word = (v) => "0x" + BigInt(v).toString(16).padStart(64, "0");
// one view: whatever the call asks, the block's `value` (and a selector per test, so no test meets another's cache)
const testnetChain = blockChain({ value: 1n }, (_tx, s) => word(s.value));
const practiceChain = blockChain({ value: 1n }, (_tx, s) => word(s.value));
const tmp = mkdtempSync(path.join(os.tmpdir(), "gate-blocks-"));
const up = await testnetChain.listen();
testnetEnv(tmp, up.url);
const testnet = await import("../../testnet.mjs");
const g = await gateOver({ practice: practiceChain.rpc, testnet, tmp });
after(async () => {
  await g.close();
  await up.close();
});
const rpcVia = (p, ip) => async (method, params) => {
  const r = await g.visitorRpc(p, { jsonrpc: "2.0", id: 1, method, params }, ip);
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
  return r.result;
};
const value = async (read, data, tag) => BigInt(await read("eth_call", [{ to: TO, data }, tag]));

test("public gate, testnet: two 'latest' reads straddling a move are one shared answer; a read at a block number is that block's", async () => {
  const read = rpcVia("/rpc/testnet");
  const data = "0x11111111";
  const b0 = testnetChain.head();
  assert.equal(await value(read, data, "latest"), 1n);
  const b1 = testnetChain.move((s) => ((s.value = 2n), s));
  // the premise of T17: the vault's second travel-hash read at "latest" was the first one's answer
  assert.equal(await value(read, data, "latest"), 1n, "a 'latest' read a moment later is the shared answer from before the move");
  const from = testnetChain.served.length;
  assert.equal(await value(read, data, hex(b1)), 2n, "at the new block: its answer");
  assert.equal(await value(read, data, hex(b0)), 1n, "at the old block: its answer");
  assert.deepEqual(
    testnetChain.served.slice(from).map((s) => s.tag),
    [hex(b1), hex(b0)],
    "both reached the chain with the block asked (neither gate nor testnet.mjs answered them from 'latest')",
  );
  // another visitor at the same block gets that block's answer (shared per block: one call to the RPC)
  const n = testnetChain.served.length;
  assert.equal(await value(rpcVia("/rpc/testnet", "198.51.100.7"), data, hex(b1)), 2n);
  assert.equal(testnetChain.served.length, n, "shared per block, never across blocks");
});

test("public gate, testnet: a block past the head is the node's refusal, never kept: once it is mined the same read answers", async () => {
  const read = rpcVia("/rpc/testnet");
  const data = "0x22222222";
  const next = testnetChain.head() + 1;
  await assert.rejects(value(read, data, hex(next)), /past the head/);
  testnetChain.move((s) => ((s.value = 7n), s));
  assert.equal(await value(read, data, hex(next)), 7n);
});

test("this machine's own /rpc/testnet (testnet.mjs handleTestnetRpc): 'latest' is shared for a moment, a block number never", async () => {
  const read = async (method, params) => {
    const r = await testnet.handleTestnetRpc({ id: 1, method, params });
    if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
    return r.result;
  };
  const data = "0x33333333";
  assert.equal(await value(read, data, "latest"), BigInt(testnetChain.blocks.at(-1).value));
  const was = testnetChain.blocks.at(-1).value;
  const b = testnetChain.move((s) => ((s.value = 9n), s));
  assert.equal(await value(read, data, "latest"), BigInt(was), "the shared 'latest' answer from before the move");
  assert.equal(await value(read, data, hex(b)), 9n, "at the block: its answer");
  assert.equal(await value(read, data, hex(b - 1)), BigInt(was));
});

test("public gate, practice: a read at a block number is that block's; 'latest', 'pending' and eth_blockNumber are the head", async () => {
  const read = rpcVia("/rpc");
  const data = "0x44444444";
  const b0 = practiceChain.head();
  const b1 = practiceChain.move((s) => ((s.value = 5n), s));
  assert.equal(BigInt(await read("eth_blockNumber", [])), BigInt(b1));
  assert.equal(await value(read, data, "pending"), 5n);
  assert.equal(await value(read, data, "latest"), 5n);
  assert.equal(await value(read, data, hex(b0)), 1n, "the block before the move: its answer");
  assert.equal(await value(read, data, hex(b1)), 5n);
  await assert.rejects(value(read, data, hex(b1 + 1)), /past the head/);
});
