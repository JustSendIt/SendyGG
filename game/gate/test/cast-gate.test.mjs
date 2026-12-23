/**
 * The cast's moves for visitors through the real gate wiring (gate/index.mjs practiceCast and testnetRpc over stubs of
 * the practice chain, the testnet and SendRH sessions), for round 3 of the c0b2dc9 check: cast votes priced at what
 * they decide on both paths (R6), the SendRH.com name rule on a cast member's handle (R9), and the sequencer beacon
 * kept off the cast while the place's demo stays a preflight read (R10).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Interface, getAddress } from "ethers";
import { readConfig } from "../config.mjs";
import { createGate } from "../index.mjs";
import { jar, publishedAccountOf, raw, tunnel, withEnv } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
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
const I = (...names) => new Interface(names.flatMap((n) => contracts[n].abi));
const LEDGER = I("LedgerFacet");
const GRANT = I("GrantFacet", "GrantViewFacet");
const RH = I("RhAccountsFacet");
const SEQ = I("SequencerFacet");

const E18 = 10n ** 18n;
const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const ACCOUNTS = Array.from({ length: 20 }, (_, i) => A(0xac00 + i)); // 0 the owner, 1-7 the cast
const TCAST = [1, 2, 3, 4, 5, 6, 7].map((i) => A(0x7c00 + i));
const DIAMOND = A(0xd1);
const manifest = (cast) => ({ diamond: DIAMOND, sendToken: A(0x5e), faucet: A(0xfa), weth: A(0xee), v2Factory: A(0xf0), cast: cast.map((a) => getAddress(a)), contracts: { OwnershipFacet: A(0x0f) }, seeds: { sendrh: { memes: [] } } });
const PUB = { PUBLIC_ORIGIN: "http://play.example.test", TRUST_PROXY: undefined };

/** A gate over stub chains. `estimate(call)`: the chain's gas estimate (throw for a revert); grants: id -> grantAt fields. */
async function harness(env = {}, { estimate = () => "0x5208" } = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "gate-cast-"));
  const sent = [];
  const castMoves = [];
  const grants = new Map();
  let block = 10;
  const grantAt = GRANT.getFunction("grantAt");
  const rpc = async (method, params = []) => {
    if (method === "eth_chainId") return "0x7a69";
    if (method === "eth_blockNumber") return "0x" + block.toString(16);
    if (method === "eth_getBlockByNumber") return { number: "0x" + block.toString(16), timestamp: "0x6720" };
    if (method === "eth_estimateGas") return estimate(params[0]);
    if (method === "eth_call") {
      const data = params[0].data ?? "0x";
      const pub = publishedAccountOf(data, ACCOUNTS);
      if (pub) return pub;
      if (data.startsWith(grantAt.selector)) {
        const g = grants.get(GRANT.decodeFunctionData(grantAt, data)[0]);
        if (!g) throw Object.assign(new Error("execution reverted"), { code: 3 });
        return GRANT.encodeFunctionResult(grantAt, [grantAt.outputs[0].components.map((c) => g[c.name] ?? (c.type === "address" ? A(0) : c.type === "string" ? "" : c.type === "bool" ? false : 0n))]);
      }
      return "0x" + "0".repeat(64); // the cast's ledger and anything else: zero
    }
    if (method === "eth_getBalance") return "0x0";
    throw Object.assign(new Error(`stub has no ${method}`), { code: -32601 });
  };
  const sessions = { local: new Map(), testnet: new Map() };
  const rh = {
    net: (net) => ({
      sessions: {
        current(req) {
          const m = new RegExp(`rh_${net}=([a-z0-9]+)`).exec(req.headers.cookie ?? "");
          return m ? (sessions[net].get(m[1]) ?? { stale: true }) : null;
        },
        accountFor: async (s) => s?.account ?? 0,
      },
    }),
  };
  const gate = createGate({
    cfg: readConfig({ ...PUB, ...env }),
    port: 4999,
    index: path.join(ROOT, "game", "public", "index.html"),
    practice: {
      rpc,
      accounts: () => ACCOUNTS,
      serialized: (fn) => fn(),
      sendTransaction: async (tx) => (sent.push(tx), block++, "0x" + block.toString(16).padStart(64, "0")),
      fund: async () => {},
      world: async () => manifest(ACCOUNTS.slice(1, 8)),
      saveDir: () => tmp,
      saveId: () => "save-1",
      poke: () => {},
    },
    testnet: {
      world: async () => manifest(TCAST),
      read: rpc,
      fresh: rpc,
      castMove: async (tx) => (castMoves.push(tx), "0x" + "77".repeat(32)),
      readPlayer: async () => ({ saveId: "tn" }),
      writePlayer: async () => {},
      stateDir: tmp,
    },
    rh,
    artifacts: async () => ({ world: WORLD_JSON, contracts }),
  });
  const server = createServer(async (req, res) => {
    gate.wrap(req, res);
    try {
      if (!gate.allowed(req)) return res.writeHead(403).end("{}");
      const url = new URL(req.url, "http://x");
      if (await gate.handle(req, res, url, url.searchParams.get("net") === "testnet" ? "testnet" : "local")) return;
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    } catch (e) {
      const { status, body } = gate.error(req, e);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  /** A visitor through the tunnel with a practice account, signed in to both nets as Send ID `account`. */
  const visitor = async (account, ip = "203.0.113.9") => {
    const j = jar();
    const go = async (method, p, body) => j.take(await raw(base, method, p, { ...tunnel(ip), ...(j.m.size ? { cookie: j.header() } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body));
    const me = (await go("POST", "/api/visitor", {})).json.visitor.address;
    sent.length = 0; // the new account's own faucet drip
    for (const net of ["local", "testnet"]) {
      sessions[net].set(`s${account}`, { kind: "wallet", wallet: me.toLowerCase(), account, token: `s${account}` });
      j.m.set(`rh_${net}`, `s${account}`);
    }
    const call = async (p, method, params) => (await go("POST", p, { jsonrpc: "2.0", id: 1, method, params })).json;
    return { me, rpc: (m, p) => call("/rpc", m, p), trpc: (m, p) => call("/rpc/testnet", m, p) };
  };
  return { gate, sent, castMoves, grants, visitor, close: () => new Promise((r) => server.close(r)) };
}

test("cast votes (R6): a FOR vote counts the grant's payout once on both worlds' real wiring; the testnet's per-move cap refuses a big one before it is sent", async () => {
  await withEnv(PUB, async () => {
    const h = await harness();
    try {
      // the place's default: two milestones of 1,000,000 SEND for Farmer Send; then a 15,000,000 SEND ask for the visitor's second wallet
      h.grants.set(1n, { proposer: A(0xbeef), recipient: ACCOUNTS[5], sendTotal: 2_000_000n * E18, status: 0n });
      h.grants.set(2n, { proposer: A(0xbeef), recipient: A(0xbeef2), sendTotal: 15_000_000n * E18, status: 0n });
      const v = await h.visitor(31);
      const vote = (id, support) => GRANT.encodeFunctionData("grantVote", [id, support]);
      // the practice world: the council's six FOR votes go out and count 2,000,000 once
      for (const c of [1, 3, 4, 5, 6, 7]) assert.match((await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[c], to: DIAMOND, data: vote(1n, true) }])).result ?? "", /^0x/);
      assert.equal(h.sent.length, 6);
      assert.deepEqual([h.gate.guards.local.usage(31).paidSend, h.gate.guards.local.usage(31).moves], [2_000_000n * E18, 6]);
      assert.match((await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[1], to: DIAMOND, data: vote(2n, true) }])).result ?? "", /^0x/);
      assert.equal(h.gate.guards.local.usage(31).paidSend, 17_000_000n * E18, "the big grant counted at its payout");
      // an AGAINST vote is one of the day's votes
      assert.match((await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[3], to: DIAMOND, data: vote(2n, false) }])).result ?? "", /^0x/);
      assert.equal(h.gate.guards.local.usage(31).votes, 1);
      // the testnet (testnetRpc, untouched: the costs carry the rule): the same, and 15M is past its 5M a move
      for (const c of [0, 2, 3]) assert.match((await v.trpc("eth_sendTransaction", [{ from: TCAST[c], to: DIAMOND, data: vote(1n, true) }])).result ?? "", /^0x/);
      assert.equal(h.gate.guards.testnet.usage(31).paidSend, 2_000_000n * E18);
      const r = await v.trpc("eth_sendTransaction", [{ from: TCAST[0], to: DIAMOND, data: vote(2n, true) }]);
      assert.match(r.error?.message ?? "", /a cast vote counts the payout it decides, and the cast backs at most 5,000,000 SEND in one move for a visitor/);
      assert.equal(h.castMoves.length, 3, "the refused vote was never sent");
    } finally {
      await h.close();
    }
  });
});

// T8 of the a00ccec check (the owner's decision 5: "A vote on a grant or bounty already charged today for that Send ID
// costs nothing more, so it is never refused for budget"): the vote whose own charge fills the day exactly is followed
// by the rest of the council, on both worlds' real wiring; a grant not yet counted is then refused.
test("cast votes (T8): once a FOR vote's own charge fills the day exactly, the rest of the council's votes still go out on both worlds", async () => {
  const env = { ...PUB, PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY: "4000000" };
  await withEnv(env, async () => {
    const h = await harness(env);
    try {
      const v = await h.visitor(34);
      const vote = (id) => GRANT.encodeFunctionData("grantVote", [id, true]);
      // the testnet's 10,000,000 SEND day: two grants at its 5,000,000 a move
      for (const id of [1n, 2n]) h.grants.set(id, { proposer: A(0xbeef), recipient: TCAST[4], sendTotal: 5_000_000n * E18, status: 0n });
      for (const id of [1n, 2n]) for (const c of [0, 2, 3, 4, 5, 6]) {
        const r = await v.trpc("eth_sendTransaction", [{ from: TCAST[c], to: DIAMOND, data: vote(id) }]);
        assert.match(r.result ?? "", /^0x/, `testnet grant #${id}, ${TCAST[c]}: ${JSON.stringify(r.error ?? r)}`);
      }
      assert.deepEqual([h.castMoves.length, h.gate.guards.testnet.usage(34).paidSend], [12, 10_000_000n * E18], "all twelve votes went out, two payouts counted");
      h.grants.set(3n, { proposer: A(0xbeef), recipient: TCAST[4], sendTotal: E18, status: 0n });
      let r = await v.trpc("eth_sendTransaction", [{ from: TCAST[0], to: DIAMOND, data: vote(3n) }]);
      assert.match(r.error?.message ?? "", /the cast has paid out what it pays for you today \(10,000,000 SEND\)/);
      assert.equal(h.castMoves.length, 12, "the new grant's vote was never sent");
      // practice with a 4,000,000 SEND day: the Council's default grant (2,000,000) twice
      for (const id of [4n, 5n]) h.grants.set(id, { proposer: A(0xbeef), recipient: ACCOUNTS[5], sendTotal: 2_000_000n * E18, status: 0n });
      for (const id of [4n, 5n]) for (const c of [1, 3, 4, 5, 6, 7]) {
        r = await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[c], to: DIAMOND, data: vote(id) }]);
        assert.match(r.result ?? "", /^0x/, `practice grant #${id}, ${ACCOUNTS[c]}: ${JSON.stringify(r.error ?? r)}`);
      }
      assert.deepEqual([h.sent.length, h.gate.guards.local.usage(34).paidSend], [12, 4_000_000n * E18]);
      r = await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[1], to: DIAMOND, data: vote(3n) }]);
      assert.match(r.error?.message ?? "", /the cast has paid out what it pays for you today \(4,000,000 SEND\)/);
      assert.equal(h.sent.length, 12);
    } finally {
      await h.close();
    }
  });
});

test("cast handles (R9): a cast member's rhJoin with a SendRH.com member's @handle is refused before it is sent; rhSetHandle is never the cast's", async () => {
  const stub = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      const hs = JSON.parse(b || "{}").handles ?? [];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ taken: hs.filter((x) => x.toLowerCase() === "bob").map((x) => x.toLowerCase()) }));
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const dir = mkdtempSync(path.join(os.tmpdir(), "sendrh-file-"));
  const file = path.join(dir, "sendrh-client.json");
  writeFileSync(file, JSON.stringify({ client_id: "sendy.gg", secret: "cd".repeat(32) }));
  chmodSync(file, 0o644); // (ignored until it's 0600: the practice account below is one made before SendRH.com was the way in)
  const env = { ...PUB, SENDRH_CLIENT_FILE: file, SENDRH_CONNECT_BASE: `http://127.0.0.1:${stub.address().port}` };
  await withEnv(env, async () => {
    const h = await harness(env);
    try {
      const v = await h.visitor(32);
      chmodSync(file, 0o600); // Sign in with SendRH.com is set up from here on
      const join = (handle) => v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[1], to: DIAMOND, data: RH.encodeFunctionData("rhJoin", [handle, 3, "0x"]) }]);
      let r = await join("Bob");
      assert.match(r.error?.message ?? "", /@Bob belongs to a SendRH.com account: sign in with SendRH.com/);
      assert.equal(r.error.data?.refusal?.name, "HandleReserved");
      assert.equal(h.sent.length, 0, "nothing was sent");
      assert.equal(h.gate.guards.local.usage(32).moves, 0, "and no move was taken from the day");
      r = await v.rpc("eth_sendTransaction", [{ from: ACCOUNTS[1], to: DIAMOND, data: RH.encodeFunctionData("rhSetHandle", ["x123"]) }]);
      assert.match(r.error?.message ?? "", /no place renames the cast/);
      assert.equal(r.error.data?.refusal?.name, "CastGuard");
      // the places' own cast sign-ups (wall.js CAST_HANDLES) go through
      r = await join("Sendy");
      assert.match(r.result ?? "", /^0x[0-9a-f]{64}$/, JSON.stringify(r));
      assert.equal(h.sent.length, 1);
    } finally {
      await h.close();
      await new Promise((r) => stub.close(r));
    }
  });
});

test("the sequencer beacon (R10, T22): a visitor's preflight read and dry run of a cast post are served (the place's demos); the post itself is refused, even from a named attester", async () => {
  // SequencerNotAttester(address) for Rugger, who is no attester; Sendy, whom the owner named, would succeed
  const notAttester = SEQ.getError("SequencerNotAttester").selector + ACCOUNTS[2].slice(2).padStart(64, "0");
  const estimate = (call) => {
    if (call.from?.toLowerCase() === ACCOUNTS[2] && call.data?.startsWith(SEQ.getFunction("sequencerPost").selector)) throw Object.assign(new Error("execution reverted"), { code: 3, data: notAttester });
    return "0x5208";
  };
  await withEnv(PUB, async () => {
    const h = await harness({}, { estimate });
    try {
      const v = await h.visitor(33);
      const post = (from, down) => ({ from, to: DIAMOND, data: SEQ.encodeFunctionData("sequencerPost", [down]) });
      // "Rugger fakes an all-clear": the page's own eth_estimateGas comes back with the contract's refusal (expectRevert)
      let r = await v.rpc("eth_estimateGas", [post(ACCOUNTS[2], false)]);
      assert.equal(r.error?.data, notAttester, JSON.stringify(r));
      // T22: on the shared worlds the page only asks the beacon whether it would take a named Sendy's post (eth_call
      // from his account, chain.js call()): served as a read on both nets, nothing sent
      r = await v.rpc("eth_call", [post(ACCOUNTS[1], true), "pending"]);
      assert.equal(r.result, "0x" + "0".repeat(64), JSON.stringify(r));
      r = await v.trpc("eth_call", [post(TCAST[0], true), "latest"]);
      assert.equal(r.result, "0x" + "0".repeat(64), JSON.stringify(r));
      // a named Sendy posting "down" would freeze the Credit Union for everyone: refused, never sent
      r = await v.rpc("eth_sendTransaction", [post(ACCOUNTS[1], true)]);
      assert.match(r.error?.message ?? "", /the beacon freezes the Credit Union's loans and liquidations for every player/);
      r = await v.trpc("eth_sendTransaction", [post(TCAST[0], true)]);
      assert.match(r.error?.message ?? "", /the beacon freezes the Credit Union/);
      assert.deepEqual([h.sent.length, h.castMoves.length], [0, 0]);
    } finally {
      await h.close();
    }
  });
});
