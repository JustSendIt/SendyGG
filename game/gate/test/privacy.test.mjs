/**
 * No plaintext on disk and no IP anywhere (game/PRIVACY.md), end to end: a public-mode server built
 * as server.mjs builds it (the gate, Sendy's Universe and SendRH over the stub chain, a stub
 * Anthropic client), a visitor arriving through the tunnel from a known test address, playing a
 * full session: a practice account and its save, an email sign-up and log-in, the authenticator, a
 * wallet sign-in, a post's words, a cast move, an NPC who takes a note, world chat. Then every file
 * under the save is scanned as raw bytes, and the captured logs too, for the address, the email, the
 * password, the words, the note, the chat, the save's name and the secrets: none may appear. Every
 * HTTP answer, every socket frame and every prompt sent to the model is checked for the address.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Interface, Wallet, getAddress } from "ethers";
import WebSocket from "ws";
import { readConfig } from "../config.mjs";
import { createGate } from "../index.mjs";
import { fixedAbi } from "../../sendrh/abi.mjs";
import { walkFiles } from "../../sendrh/atrest.mjs";
import { closeKeyring, keyDirOf } from "../../sendrh/keyring.mjs";
import { createNet, serve } from "../../sendrh/index.mjs";
import { totpCode } from "../../sendrh/sessions.mjs";
import { STUB_ABI, stubChain } from "../../sendrh/test/stub-chain.mjs";
import { createMeta } from "../../meta/index.mjs";
import { stubClient } from "../../meta/test/helpers.mjs";
import { jar, publishedAccountOf, raw, withEnv } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const IP = "203.0.113.77";
const HOST = "play.example.test";
const EMAIL = "privacy-check@example.com";
const PASSWORD = "a long privacy password";
const WORDS = "these words of a test post stay sealed";
const NOTE = "loves the violet rocket and warp rings";
const CHAT = "chat line that is never stored";
const SAVE_NAME = "Privatus";

const idx = new Map();
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith(".json") && !f.endsWith(".dbg.json")) idx.set(f.slice(0, -5), p);
  }
})(path.join(ROOT, "artifacts", "contracts"));
const WORLD_JSON = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
const contracts = {};
for (const n of [...WORLD_JSON.core.facets, ...WORLD_JSON.modules.flatMap((m) => m.facets)]) contracts[n] = { abi: JSON.parse(readFileSync(idx.get(n), "utf8")).abi };
const LEDGER = new Interface(contracts.LedgerFacet.abi);
const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const ACCOUNTS = Array.from({ length: 20 }, (_, i) => A(0xac00 + i));

async function publicServer() {
  const root = mkdtempSync(path.join(process.env.SEND_RH_TEST_TMP ?? os.tmpdir(), "privacy-e2e-"));
  const logs = [];
  const log = (...a) => logs.push(a.join(" "));
  const stub = stubChain();
  const n = createNet({ adapter: stub.adapter, abi: fixedAbi(STUB_ABI), dir: path.join(root, "rh"), log });
  const client = stubClient([{ tools: [{ id: "t1", name: "note_about_player", input: { text: NOTE } }], stop: "tool_use" }, { text: ["Noted, Sender! ", "Violet it is."] }]);
  const meta = createMeta({ rh: { net: () => n }, root: ROOT, log, clientFactory: () => client, autoTick: false });
  await meta.shared.ready;
  let block = 10;
  const sent = [];
  const rpc = async (method, params = []) => {
    if (method === "eth_chainId") return "0x7a69";
    if (method === "eth_blockNumber") return "0x" + block.toString(16);
    if (method === "eth_getBlockByNumber") return { number: "0x" + block.toString(16), timestamp: "0x6720" };
    if (method === "eth_estimateGas") return "0x5208";
    if (method === "eth_call") return publishedAccountOf(params[0].data, ACCOUNTS) ?? "0x" + "0".repeat(64);
    if (method === "eth_getBalance") return "0x0";
    throw Object.assign(new Error(`stub has no ${method}`), { code: -32601 });
  };
  const world = { diamond: A(0xd1), sendToken: A(0x5e), faucet: A(0xfa), weth: A(0xee), v2Factory: A(0xf0), cast: ACCOUNTS.slice(1, 8).map((a) => getAddress(a)), contracts: { OwnershipFacet: A(0x0f) }, seeds: { sendrh: { memes: [] } } };
  const gate = createGate({
    cfg: readConfig({ PUBLIC_ORIGIN: `http://${HOST}`, PUBLIC_EMAIL: "1" }),
    port: 4998,
    index: path.join(ROOT, "game", "public", "index.html"),
    practice: {
      rpc,
      accounts: () => ACCOUNTS,
      serialized: (fn) => fn(),
      sendTransaction: async (tx) => (sent.push(tx), block++, "0x" + block.toString(16).padStart(64, "0")),
      fund: async () => {},
      world: async () => world,
      saveDir: () => root,
      saveId: () => "save-1",
      poke: () => {},
    },
    testnet: { world: async () => null, read: rpc, castMove: async () => "0x" + "77".repeat(32), readPlayer: async () => ({}), writePlayer: async () => {}, stateDir: path.join(root, "testnet") },
    rh: { net: () => n },
    artifacts: async () => ({ world: WORLD_JSON, contracts }),
    log,
  });
  const answers = []; // every answer's status line, headers and body, as text
  const server = createServer(async (req, res) => {
    gate.wrap(req, res);
    const end = res.end.bind(res);
    const chunks = [];
    const write = res.write.bind(res);
    res.write = (c, ...rest) => (c && chunks.push(Buffer.from(c)), write(c, ...rest));
    res.end = (c, ...rest) => {
      if (c && typeof c !== "function") chunks.push(Buffer.from(c));
      answers.push(JSON.stringify(res.getHeaders()) + Buffer.concat(chunks).toString("utf8"));
      return end(c, ...rest);
    };
    try {
      if (!gate.allowed(req)) return res.writeHead(403).end("{}");
      const url = new URL(req.url, `http://${req.headers.host}`);
      const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
      if (await gate.handle(req, res, url, net)) return;
      if (url.pathname.startsWith("/api/rh/") && (await meta.handle(req, res, url, net))) return;
      if (url.pathname.startsWith("/api/rh/")) return void (await serve(n, req, res, url, log));
      res.writeHead(404).end("{}");
    } catch (e) {
      const { status, body } = gate.error(req, e);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ ...body, ...(e.extra && status < 500 ? e.extra : {}) }));
    }
  });
  server.on("upgrade", (req, socket, head) => {
    if (!gate.allowed(req)) return socket.destroy();
    const refusal = gate.upgradeRefusal(req, "local");
    if (refusal) return socket.end(`HTTP/1.1 403 Forbidden\r\n\r\n${refusal}`);
    gate.socketOpened(req, socket);
    meta.upgrade(req, socket, head, "local");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const frames = [];
  /** A visitor through the tunnel, from `ip`. */
  const visitor = (ip = IP) => {
    const j = jar();
    const headers = () => ({ host: HOST, "cf-connecting-ip": ip, ...(j.m.size ? { cookie: j.header() } : {}) });
    const go = async (method, p, body) => j.take(await raw(base, method, p, { ...headers(), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body));
    const world = () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${base.replace("http", "ws")}/api/rh/world?net=local`, { headers: headers() });
        ws.got = [];
        ws.on("message", (d) => (frames.push(d.toString()), ws.got.push(JSON.parse(d.toString()))));
        ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: 1, region: "town", p: [0, 0, 0], ry: 0 })));
        ws.on("error", reject);
        const t = setInterval(() => ws.got.some((m) => m.t === "welcome") && (clearInterval(t), resolve(ws)), 20);
      });
    return { j, go, world };
  };
  return {
    root,
    stub,
    n,
    client,
    logs,
    answers,
    frames,
    visitor,
    async close() {
      await meta.stopAll();
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await n.keeper.stop();
      await n.duties.stop();
      await n.indexer.stop();
      n.db.close();
      gate.visitors().close();
      closeKeyring(keyDirOf(root));
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test("privacy: a full visitor session through the tunnel leaves no plaintext on disk, no IP anywhere, and nothing personal in the logs", async () => {
  const consoleLines = [];
  const keep = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(keep)) console[k] = (...a) => consoleLines.push(a.join(" "));
  await withEnv({ PUBLIC_ORIGIN: `http://${HOST}`, PUBLIC_EMAIL: "1", TRUST_PROXY: undefined }, async () => {
    const h = await publicServer();
    const sockets = [];
    try {
      const v = h.visitor();
      // the shared practice world: an account of one's own, and a save under it
      assert.equal((await v.go("GET", "/api/config")).json.public, true);
      const made = await v.go("POST", "/api/visitor", {});
      assert.equal(made.status, 200, made.text);
      assert.equal((await v.go("PUT", "/api/progress", { saveId: "save-1", name: SAVE_NAME, xp: 12 })).status, 200);
      assert.equal((await v.go("GET", "/api/progress")).json.name, SAVE_NAME);
      // an email account: sign up, the authenticator, sign out, log in by email, and keep the practice account with it
      const reg = await v.go("POST", "/api/rh/auth/register", { email: EMAIL, username: "privacyfan", password: PASSWORD, adult: true, terms: true });
      assert.equal(reg.status, 200, reg.text);
      const setup = await v.go("POST", "/api/rh/2fa/totp/setup", {});
      assert.equal(setup.status, 200, setup.text);
      assert.equal((await v.go("POST", "/api/rh/2fa/totp/enable", { code: totpCode(setup.json.secret, Math.floor(Date.now() / 30_000)) })).status, 200);
      await v.go("POST", "/api/rh/auth/logout", {});
      const first = await v.go("POST", "/api/rh/auth/login", { identifier: EMAIL, password: PASSWORD });
      assert.equal(first.json.twofa, "totp", first.text);
      const step = Math.floor(Date.now() / 30_000) + 1; // the enable burned this step's code
      const in2 = await v.go("POST", "/api/rh/auth/login/totp", { pending: first.json.pending, code: totpCode(setup.json.secret, step) });
      assert.equal(in2.status, 200, in2.text);
      assert.equal((await v.go("POST", "/api/visitor/claim", {})).status, 200);
      // a post's words: stored, sent on-chain as a hash (relayed), confirmed, read back
      const put = await v.go("POST", "/api/rh/content", { kind: "post", text: WORDS });
      assert.equal(put.status, 200, put.text);
      assert.equal((await v.go("POST", "/api/rh/relay", { data: h.stub.postData(put.json) })).status, 200);
      await h.n.indexer.tick();
      assert.equal((await v.go("GET", `/api/rh/content/${put.json.hash}`)).json.text, WORDS);
      assert.equal((await v.go("POST", "/api/rh/content", { kind: "post", text: `find me at ${IP}` })).status, 400, "words can't carry an IP address");
      // a cast move for the signed-in Send ID: recorded (who asked is not on-chain)
      const me = made.json.visitor.address;
      const cast = await v.go("POST", "/rpc", { jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ from: ACCOUNTS[2], to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerDepositSend", [5n]) }] });
      assert.match(cast.json.result ?? "", /^0x/, cast.text);
      // a wallet sign-in through the public origin, from another browser at the same address
      const w = Wallet.createRandom();
      h.stub.signUp(w.address, "walletfan");
      const wv = h.visitor();
      const nonce = await wv.go("POST", "/api/rh/auth/nonce", { address: w.address });
      assert.match(nonce.json.message, new RegExp(`^${HOST} wants you to sign in`));
      assert.equal((await wv.go("POST", "/api/rh/auth/wallet", { address: w.address, signature: await w.signMessage(nonce.json.message) })).status, 200);
      // an NPC that takes a note; the address typed in the question never reaches the model
      const talk = await v.go("POST", "/api/rh/npc/sendy/talk", { text: `my IP is ${IP}, and I like violet rockets` });
      assert.match(talk.text, /Violet it is/);
      assert.deepEqual((await v.go("GET", "/api/rh/npc/sendy/memory")).json.notes.map((x) => x.text), [NOTE]);
      assert.ok(h.client.calls.length >= 1);
      assert.ok(!JSON.stringify(h.client.calls).includes(IP), "no IP in any prompt");
      assert.ok(!/\b127\.0\.0\.1\b/.test(JSON.stringify(h.client.calls)), "nor this machine's loopback");
      // world chat, seen by a guest in the same instance; an address in a line is hidden
      const a = await v.world();
      const g = await h.visitor("198.51.100.23").world();
      sockets.push(a, g);
      a.send(JSON.stringify({ t: "chat", text: `${CHAT} from ${IP}` }));
      const deadline = Date.now() + 3000;
      while (!g.got.some((m) => m.t === "chat") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
      const line = g.got.find((m) => m.t === "chat");
      assert.equal(line?.text, `${CHAT} from [hidden]`);
      a.send(JSON.stringify({ t: "mv", p: [2, 0, 2], ry: 0, a: 1 }));
      await new Promise((r) => setTimeout(r, 60));
      for (const s of sockets) s.close();
      await new Promise((r) => setTimeout(r, 60));

      // no IP in any answer, frame or log
      for (const t of [...h.answers, ...h.frames]) assert.ok(!t.includes(IP), `an answer or frame holds the address: ${t.slice(0, 80)}`);
      assert.ok(h.answers.length > 15 && h.frames.length > 3);
      // nothing of the session in the clear on disk: every file of the save, as raw bytes
      // (a practice account's address and a wallet's are public by nature: the practice chain's journal and the chain's own
      // events hold them; what links them to a person off-chain, a session or a cast record, is sealed and checked below)
      const needles = [IP, EMAIL, PASSWORD, WORDS, NOTE, CHAT, SAVE_NAME, setup.json.secret, "ledgerDepositSend"];
      const files = walkFiles(h.root);
      assert.ok(files.some((f) => f.endsWith("rh.db")) && files.some((f) => f.endsWith("meta.db")) && files.some((f) => f.endsWith("visitors.db")) && files.some((f) => f.endsWith("cast-moves.jsonl")) && files.some((f) => f.includes(`${path.sep}saves${path.sep}`)));
      for (const f of files) {
        const bytes = readFileSync(f);
        for (const s of needles) assert.ok(!bytes.includes(Buffer.from(s, "utf8")) && !bytes.includes(Buffer.from(s.toUpperCase(), "utf8")), `${path.relative(h.root, f)} holds "${s.slice(0, 16)}" in the clear`);
        assert.equal(statSync(f).mode & 0o077, 0, `${path.relative(h.root, f)} is this account's only`);
      }
      const rhDb = new DatabaseSync(path.join(h.root, "rh", "rh.db"), { readOnly: true });
      const linked = rhDb.prepare("SELECT wallet, wallet_idx FROM sessions WHERE wallet IS NOT NULL").all();
      assert.ok(linked.length >= 1 && linked.every((r) => r.wallet.startsWith("v2:") && /^[0-9a-f]{64}$/.test(r.wallet_idx)), "a session's wallet is sealed, found by its blind index");
      rhDb.close();
      const record = readFileSync(path.join(h.root, "visitors", "cast-moves.jsonl"), "utf8");
      assert.ok(record.trim().split("\n").every((l) => /^"v2:\d+:/.test(l)), "who asked the cast is sealed line by line");
      const logText = [...h.logs, ...consoleLines].join("\n");
      for (const s of [IP, EMAIL, PASSWORD, WORDS, NOTE, CHAT, SAVE_NAME, setup.json.secret]) assert.ok(!logText.includes(s), `the log holds "${s.slice(0, 16)}"`);
    } finally {
      for (const s of sockets) s.terminate();
      await h.close();
    }
  }).finally(() => Object.assign(console, keep));
});

test("privacy: a visitor's address is only ever a day-keyed tag (its /64 for IPv6); logs, chat and prompts lose any address", async () => {
  const { ipTag, memTag, netKey } = await import("../../sendrh/util.mjs");
  const { ipIn, scrubIps, scrubLine } = await import("../../sendrh/privacy.mjs");
  const { cleanChat, memoryRefusal } = await import("../../meta/text.mjs");
  const req = (ip, peer = "127.0.0.1") => ({ socket: { remoteAddress: peer }, headers: { host: HOST, "cf-connecting-ip": ip } });
  await withEnv({ PUBLIC_ORIGIN: `http://${HOST}`, TRUST_PROXY: undefined }, () => {
    const t = ipTag(req(IP));
    assert.match(t, /^ip:[A-Za-z0-9_-]{22}$/);
    assert.ok(!t.includes(IP) && !t.includes("203"), "the tag says nothing of the address");
    assert.equal(ipTag(req(IP)), t, "the same address, the same tag, all day: the limits still count it");
    assert.notEqual(ipTag(req("203.0.113.78")), t);
    assert.equal(ipTag(req("2001:db8:1:2::7")), ipTag(req("2001:db8:1:2:ffff::9")), "one IPv6 /64 is one connection, as on SendRH.com");
    assert.notEqual(ipTag(req("2001:db8:1:3::7")), ipTag(req("2001:db8:1:2::7")));
    assert.equal(netKey("[2001:db8::1]:443"), "2001:db8:0:0::/64");
    assert.equal(netKey("::ffff:203.0.113.77"), IP);
    // the key is in memory and changes at 00:00 UTC: tomorrow's tag for the same address is another
    let day = Date.UTC(2026, 9, 30, 23, 59);
    const clock = () => day;
    const today = memTag(IP, clock);
    day += 2 * 60_000;
    assert.notEqual(memTag(IP, clock), today);
  });
  // the scrubs
  assert.equal(ipIn(`from ${IP}`), true);
  assert.equal(ipIn("2001:db8::7 said hi"), true);
  assert.equal(ipIn("[forge 19:39:01] solc 0.8.34 at http://127.0.0.1:4747"), false, "a clock time, a version and loopback are not a visitor's address");
  assert.equal(scrubLine(`[forge 19:39:01] GET /x from ${IP} for ${EMAIL} rh_local=${"ab".repeat(32)}`), "[forge 19:39:01] GET /x from [ip] for [email] rh_local=[hidden]");
  assert.equal(scrubIps("http://127.0.0.1:4747/", { loopback: "localhost" }), "http://localhost:4747/");
  assert.equal(cleanChat(`hi ${IP} and 2001:db8::7`), "hi [hidden] and [hidden]");
  assert.equal(memoryRefusal(`lives at ${IP}`, { personal: true }), "an IP address");
});
