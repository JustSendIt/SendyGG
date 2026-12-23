/**
 * The testnet path end to end, against a local JSON-RPC stand-in for Robinhood
 * Chain Testnet: the operator key tool, and testnet.mjs's own signer (castSend's
 * nonce-tracked, preflight-first signedSend) under the relay and the vouch.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import { fixedAbi } from "../abi.mjs";
import { testnetAdapter } from "../chain.mjs";
import { createNet, serve } from "../index.mjs";
import { STUB_ABI, stubChain } from "./stub-chain.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("testnet: the operator key tool, and relays and vouches signed by testnet.mjs's own signer", async () => {
  const tmp = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "sendrh-testnet-"));
  const stub = stubChain({ chainId: 46630 });
  const rpcServer = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { id, method, params } = JSON.parse(body);
    let out;
    try {
      out = { jsonrpc: "2.0", id, result: await stub.adapter.rpc(method, params) };
    } catch (e) {
      out = { jsonrpc: "2.0", id, error: { code: e.code ?? 3, message: e.message, data: e.data } };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  });
  await new Promise((r) => rpcServer.listen(0, "127.0.0.1", r));
  let net;
  try {
    const state = path.join(tmp, "state");
    const dir = path.join(tmp, "testnet");
    mkdirSync(dir, { recursive: true });
    // the tool: a key on disk (0600), only the address printed
    const out = execFileSync(process.execPath, [path.join(GAME, "tools/testnet-operator.mjs"), "--state", state, "--out", path.join(dir, "operator.json")], { encoding: "utf8" });
    const keyFile = path.join(state, "operator-key.json");
    assert.equal(statSync(keyFile).mode & 0o777, 0o600);
    const key = JSON.parse(readFileSync(keyFile, "utf8")).key;
    const operator = new Wallet(key).address;
    assert.ok(out.includes(operator), "prints the address");
    assert.ok(!out.toLowerCase().includes(key.slice(2).toLowerCase()), "never the key");
    assert.equal(JSON.parse(readFileSync(path.join(dir, "operator.json"), "utf8")).address, operator);
    assert.match(execFileSync(process.execPath, [path.join(GAME, "tools/testnet-operator.mjs"), "--state", state, "--out", path.join(dir, "operator.json")], { encoding: "utf8" }), /already exists/);
    assert.equal(JSON.parse(readFileSync(keyFile, "utf8")).key, key, "a second run keeps the key");
    stub.st.operators.add(operator.toLowerCase());

    // testnet.mjs reads its environment when it loads
    writeFileSync(path.join(dir, "world.json"), JSON.stringify({ diamond: stub.diamond, chainId: 46630, cast: [], modules: {}, startBlock: 0 }));
    process.env.SEND_TESTNET_RPC = `http://127.0.0.1:${rpcServer.address().port}`;
    process.env.SEND_TESTNET_DIR = dir;
    process.env.SEND_TESTNET_STATE = state;
    const tn = await import("../../testnet.mjs");
    const adapter = testnetAdapter({ stateDir: state, upstream: tn.upstream, signedSend: tn.signedSend, world: tn.testnetWorld });
    net = createNet({ adapter, abi: fixedAbi(STUB_ABI), dir: path.join(state, "rh") });
    const http = createServer((req, res) => serve(net, req, res, new URL(req.url, `http://${req.headers.host}`)));
    await new Promise((r) => http.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${http.address().port}`;
    let cookie = "";
    const post = async (p, b) => {
      const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(b) });
      const sc = r.headers.getSetCookie()[0];
      if (sc) cookie = sc.split(";")[0];
      return { status: r.status, body: await r.json() };
    };
    try {
      const st = await (await fetch(base + "/api/rh/status")).json();
      assert.equal(st.operator, operator);
      // a wallet signs in: the message names the testnet
      const w = Wallet.createRandom();
      const account = stub.signUp(w.address, "tess");
      const n = await post("/api/rh/auth/nonce", { address: w.address });
      assert.match(n.body.message, /\nChain ID: 46630\n/);
      assert.equal((await post("/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(n.body.message) })).status, 200);
      // two relays: signed by the operator's key, nonces 0 and 1
      for (let i = 0; i < 2; i++) {
        const r = await post("/api/rh/relay", { data: stub.postData({ hash: "0x" + String(i + 1).repeat(64), bytes: 3 }) });
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }
      const sent = stub.st.broadcast.filter((b) => b.from.toLowerCase() === operator.toLowerCase());
      assert.deepEqual(sent.map((b) => b.nonce), [0, 1]);
      assert.equal(stub.st.posts.at(-1).author, account);
      // a refusal: decoded, and nothing broadcast (castSend's preflight)
      stub.st.readOnly.set(account, stub.now() + 600);
      const before = stub.st.broadcast.length;
      const no = await post("/api/rh/relay", { data: stub.postData({ hash: "0x" + "3".repeat(64), bytes: 3 }) });
      assert.equal(no.status, 422);
      assert.equal(no.body.refusal.name, "RhReadOnly");
      assert.equal(stub.st.broadcast.length, before);
      // an email account vouched over the testnet, nonce 2
      cookie = "";
      const reg = await post("/api/rh/auth/register", { email: "t@x.io", username: "testy", password: "a long one", adult: true, terms: true });
      assert.equal(reg.status, 200, JSON.stringify(reg.body));
      assert.ok(reg.body.account > account);
      assert.equal(stub.st.broadcast.at(-1).nonce, 2);
    } finally {
      await new Promise((r) => http.close(r));
    }
  } finally {
    await net?.keeper.stop();
    await net?.duties.stop();
    await net?.indexer.stop();
    net?.db.close();
    await new Promise((r) => rpcServer.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});
