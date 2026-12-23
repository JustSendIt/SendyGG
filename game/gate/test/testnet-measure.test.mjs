/**
 * The testnet's side of what a visitor's cast move costs: testnet.mjs signs it in the cast wallet's own
 * queue, reads the ledger just before broadcasting and again after the receipt, and the next move of that
 * wallet waits until then, so two moves can't blur each other's measure. Against a JSON-RPC stand-in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Wallet } from "ethers";

test("testnet: a measured cast move reads the ledger before it is sent and after its receipt; the wallet's next move waits", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "gate-testnet-"));
  const cast = Wallet.createRandom();
  const events = [];
  let balance = 5000n;
  const mined = new Map(); // hash -> polls left before it is mined
  const rpc = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { id, method, params } = JSON.parse(body);
    let result = null;
    if (method === "eth_estimateGas") result = "0x5208";
    else if (method === "eth_gasPrice") result = "0x1";
    else if (method === "eth_getTransactionCount") result = "0x0";
    else if (method === "eth_sendRawTransaction") {
      const hash = "0x" + String(mined.size + 1).padStart(64, "0");
      mined.set(hash, 2);
      events.push(`sent ${hash.slice(-1)}`);
      result = hash;
    } else if (method === "eth_getTransactionReceipt") {
      const left = mined.get(params[0]);
      if (left > 0) mined.set(params[0], left - 1);
      else {
        if (left === 0) (balance -= 600n), mined.set(params[0], -1), events.push(`mined ${params[0].slice(-1)}`); // the move pays 600 when it lands
        result = { status: "0x1", transactionHash: params[0], blockNumber: "0x2" };
      }
    } else if (method === "eth_call") result = "0x" + balance.toString(16).padStart(64, "0");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise((r) => rpc.listen(0, "127.0.0.1", r));
  try {
    const dir = path.join(tmp, "testnet");
    const state = path.join(tmp, "state");
    mkdirSync(dir, { recursive: true });
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(dir, "world.json"), JSON.stringify({ diamond: "0x" + "d1".padStart(40, "0"), chainId: 46630, cast: [cast.address], modules: {}, startBlock: 0 }));
    writeFileSync(path.join(state, "cast-keys.json"), JSON.stringify({ keys: [cast.privateKey] }), { mode: 0o600 });
    process.env.SEND_TESTNET_RPC = `http://127.0.0.1:${rpc.address().port}`;
    process.env.SEND_TESTNET_DIR = dir;
    process.env.SEND_TESTNET_STATE = state;
    const { castMove, upstream } = await import("../../testnet.mjs");
    const read = async () => BigInt(await upstream("eth_call", [{ to: "0x" + "d1".padStart(40, "0"), data: "0x" }, "latest"]));
    const paid = [];
    const move = (n) =>
      castMove(
        { from: cast.address, to: "0x" + "d1".padStart(40, "0"), data: "0x12345678", value: "0x0" },
        {
          maxGas: 8_000_000,
          measure: {
            read: async () => (events.push(`read ${n}`), read()),
            done: ({ before, after, receipt }) => (events.push(`done ${n}`), paid.push({ n, paid: before - after, status: receipt.status })),
          },
        },
      );
    const [h1, h2] = await Promise.all([move(1), move(2)]);
    assert.notEqual(h1, h2);
    assert.deepEqual(paid.map((x) => x.paid), [600n, 600n], "each measured what it alone paid");
    assert.deepEqual(paid.map((x) => x.n).sort(), [1, 2]);
    // read, send, mined, read again, done: and only then the next move of the same wallet starts (whichever queued first)
    const [a, b] = paid.map((x) => x.n);
    assert.deepEqual(events.map((e) => e.replace(/\d$/, "")), ["read ", "sent ", "mined ", "read ", "done ", "read ", "sent ", "mined ", "read ", "done "]);
    assert.deepEqual(events.filter((e) => /^(read|done)/.test(e)).map((e) => Number(e.at(-1))), [a, a, a, b, b, b]);
    // over the gas ceiling: never broadcast, never measured
    await assert.rejects(castMove({ from: cast.address, to: "0x" + "d1".padStart(40, "0"), data: "0x12345678" }, { maxGas: 1000 }), (e) => e.data?.preflight === true && /more than a cast move for a visitor may use/.test(e.message));
    assert.equal(events.filter((e) => e.startsWith("sent")).length, 2);
    // H1: the move's last check (a pocket diamond's crown function read again) runs in the wallet's queue before it is
    // signed; a refusal there broadcasts nothing, and the wallet's next move goes as usual
    const refusal = Object.assign(new Error("this pocket's acceptOwnership runs the contract at 0x…"), { code: 3, data: { preflight: true } });
    const checked = [];
    await assert.rejects(
      castMove({ from: cast.address, to: "0x" + "9c".padStart(40, "0"), data: "0x79ba5097", value: "0x0" }, { maxGas: 8_000_000, measure: { ready: async () => (checked.push("ready"), Promise.reject(refusal)), read: async () => (events.push("read x"), read()), done: () => events.push("done x") } }),
      (e) => e === refusal,
    );
    assert.deepEqual(checked, ["ready"]);
    assert.equal(events.filter((e) => e.startsWith("sent")).length, 2, "nothing broadcast");
    assert.ok(!events.includes("read x"), "nor measured");
    await move(3);
    assert.equal(events.filter((e) => e.startsWith("sent")).length, 3, "the wallet's next move goes");
  } finally {
    rpc.close();
  }
});
