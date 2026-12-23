/**
 * Public mode's routes end to end over stubs (a practice chain, a testnet, SendRH sessions): the
 * practice sandbox (an account per visitor, signed for only as itself, no time machine or reset), the
 * cast's moves behind a session, saves keyed by who you are, PUBLIC_PRACTICE=0, and this machine's own
 * page unchanged.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Interface, TypedDataEncoder, Wallet, getAddress, hexlify, toUtf8Bytes, verifyMessage } from "ethers";
import { readConfig } from "../config.mjs";
import { createGate, sendlingsIn } from "../index.mjs";
import { jar, raw, tunnel, withEnv } from "./helpers.mjs";
import { openText } from "../../sendrh/atrest.mjs";
import { keyDirOf, openKeyring } from "../../sendrh/keyring.mjs";
import { LIMIT, REFUSALS } from "../../sendrh/util.mjs";

// (the limits that turn visitors away say so in the owner's log, a line a minute each: the last test here reads them)
const refusalLines = [];
REFUSALS.log = (line) => refusalLines.push(line);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const GAME = path.join(ROOT, "game");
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
const BAZAAR = new Interface([...contracts.BazaarFacet.abi, ...contracts.BazaarViewFacet.abi]);
const OWNERSHIP = new Interface(contracts.OwnershipFacet.abi);

const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const ACCOUNTS = Array.from({ length: 20 }, (_, i) => A(0xac00 + i)); // the practice chain's built-in accounts (0 the owner, 1-7 the cast, 9 the operator)
const TCAST = [1, 2, 3, 4, 5, 6, 7].map((i) => A(0x7c00 + i));
const manifest = (cast, extra = {}) => ({ diamond: A(0xd1), sendToken: A(0x5e), faucet: A(0xfa), weth: A(0xee), v2Factory: A(0xf0), cast: cast.map((a) => getAddress(a)), contracts: { OwnershipFacet: A(0x0f) }, seeds: { sendrh: { memes: [] } }, ...extra });
const PUB = { PUBLIC_ORIGIN: "http://play.example.test", TRUST_PROXY: undefined };

/** The SendRH views the gate reads to recover a consent's or an invite's signer (R1): the chain's own EIP-712 digests. */
const RH_VIEWS = new Interface([
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhConsentNonce(address wallet) view returns (uint256)",
  "function rhLinkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function rhInviteDigest(address redeemer) view returns (bytes32)",
]);
const RH_DOMAIN = { name: "SendRH", version: "1", chainId: 31337, verifyingContract: getAddress(A(0xd1)) };
const RH_LINK = { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] };
const RH_INVITE = { RhInvite: [{ name: "redeemer", type: "address" }] };

/** `accounts`: the practice chain's built-in accounts (default ACCOUNTS; R1's tests pass real keys' addresses). `sendIds`: wallet -> Send ID. */
async function gateHarness(env = {}, { accounts: BUILTIN = ACCOUNTS, sendIds = new Map() } = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "gate-routes-"));
  const sent = [];
  const publishedJoins = []; // the published accounts' rhJoins (kept apart from the visitor and cast moves the tests count)
  const funds = [];
  const castMoves = [];
  const players = new Map();
  let block = 10;
  const rpcLog = []; // every method the gate asked the stub chain, in order
  // every published account holds a Send ID of its own (round 5's (d): the gate takes no visitor move before that)
  for (const [i, a] of BUILTIN.entries()) if (!sendIds.has(a.toLowerCase())) sendIds.set(a.toLowerCase(), 1000n + BigInt(i));
  const rpc = async (method, params = []) => {
    rpcLog.push(method);
    if (method === "eth_chainId") return "0x7a69";
    if (method === "eth_blockNumber") return "0x" + block.toString(16);
    if (method === "eth_getBlockByNumber") return { number: "0x" + block.toString(16), timestamp: "0x6720" };
    if (method === "eth_estimateGas") {
      if (params[0].data === LEDGER.encodeFunctionData("ledgerWithdrawSend", [999n])) throw Object.assign(new Error("execution reverted"), { code: 3, data: "0xfeedbeef" });
      if (params[0].data === LEDGER.encodeFunctionData("ledgerWithdrawSend", [777n])) return "0x" + (50_000_000).toString(16);
      return "0x5208";
    }
    if (method === "eth_call") {
      // the cast's ledger (LedgerFacet.balanceOf) and a bazaar listing (bazaarListing), from the stub's own tables
      const data = params[0].data ?? "0x";
      if (data.startsWith(LEDGER.getFunction("balanceOf").selector)) {
        const [owner, id] = LEDGER.decodeFunctionData("balanceOf", data);
        return LEDGER.encodeFunctionResult("balanceOf", [ledger.get(`${owner.toLowerCase()}:${id}`) ?? 0n]);
      }
      const rhView = (() => {
        try {
          return RH_VIEWS.parseTransaction({ data });
        } catch {
          return null;
        }
      })();
      if (rhView?.name === "rhAccountOf") return RH_VIEWS.encodeFunctionResult("rhAccountOf", [sendIds.get(rhView.args[0].toLowerCase()) ?? 0n]);
      if (rhView?.name === "rhConsentNonce") return RH_VIEWS.encodeFunctionResult("rhConsentNonce", [0n]);
      if (rhView?.name === "rhLinkDigest") return TypedDataEncoder.hash(RH_DOMAIN, RH_LINK, { account: rhView.args[0], wallet: rhView.args[1], nonce: rhView.args[2], deadline: rhView.args[3] });
      if (rhView?.name === "rhInviteDigest") return TypedDataEncoder.hash(RH_DOMAIN, RH_INVITE, { redeemer: rhView.args[0] });
      if (data.startsWith(BAZAAR.getFunction("bazaarListing").selector)) {
        const [id] = BAZAAR.decodeFunctionData("bazaarListing", data);
        const f = BAZAAR.getFunction("bazaarListing").outputs[0];
        const l = { id, status: 1n, seller: A(0xbad), buyer: A(0), tokenId: 1n, kind: 0n, currency: 2n, price: listings.get(id) ?? 0n, feeBps: 0n, listedAt: 0n, closedAt: 0n, referrer: A(0), referralCut: 0n, amount: 1n };
        return BAZAAR.encodeFunctionResult("bazaarListing", [f.components.map((c) => l[c.name])]);
      }
      return "0x" + "0".repeat(64);
    }
    if (method === "eth_getBalance") return "0x0";
    if (method === "eth_getTransactionReceipt") return { status: "0x1" };
    throw Object.assign(new Error(`stub has no ${method}`), { code: -32601 });
  };
  // a published account's own Send ID (game/published.mjs, from @send's setup): the stub's table learns it
  const JOIN = new Interface(["function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)"]);
  let lastId = 100n;
  const joined = (tx) => {
    const from = String(tx.from).toLowerCase();
    if (!BUILTIN.includes(from) || !String(tx.data ?? "").startsWith(JOIN.getFunction("rhJoin").selector)) return false;
    if (!sendIds.has(from)) sendIds.set(from, ++lastId);
    return true;
  };
  // the stub's ledger: a move from a cast account pays what it says (a transfer, a bazaar buy at the listing's price)
  const ledger = new Map(); // `${owner}:${id}` -> wei
  const listings = new Map(); // bazaar listing id -> price (SEND)
  const pay = (tx) => {
    const key = `${String(tx.from).toLowerCase()}:2`;
    let out = 0n;
    try {
      const p = LEDGER.parseTransaction({ data: tx.data });
      if (p?.name === "transfer" && p.args[1] === 2n) out = p.args[2];
    } catch {}
    try {
      const p = BAZAAR.parseTransaction({ data: tx.data });
      if (p?.name === "bazaarBuy") out = listings.get(p.args[0]) ?? 0n;
    } catch {}
    if (out) ledger.set(key, (ledger.get(key) ?? 0n) - out);
  };
  // SendRH sessions, stubbed: a cookie rh_<net>=<token> names a session from this table
  const sessions = { local: new Map(), testnet: new Map() };
  const rh = {
    net: (net) => ({
      sessions: {
        current(req) {
          const m = new RegExp(`rh_${net}=([a-z0-9]+)`).exec(req.headers.cookie ?? "");
          if (!m) return null;
          return sessions[net].get(m[1]) ?? { stale: true };
        },
        accountFor: async (s) => s?.account ?? 0,
        // (signing out: sendrh/sessions.mjs logout, endWallet, clearCookie)
        logout: (s) => void sessions[net].delete(s.token),
        endWallet(wallet, except = null) {
          let n = 0;
          for (const [k, v] of sessions[net]) if (String(v.wallet).toLowerCase() === String(wallet).toLowerCase() && k !== except) sessions[net].delete(k), n++;
          return n;
        },
        clearCookie: () => `rh_${net}=; Path=/api/rh; HttpOnly; SameSite=Strict; Max-Age=0`,
      },
    }),
  };
  const gate = createGate({
    cfg: readConfig({ ...PUB, ...env }),
    port: 4999,
    index: path.join(GAME, "public", "index.html"),
    practice: {
      rpc,
      accounts: () => BUILTIN,
      serialized: (fn) => fn(),
      sendTransaction: async (tx) => (joined(tx) ? publishedJoins.push(tx) : sent.push(tx), pay(tx), block++, "0x" + block.toString(16).padStart(64, "0")),
      fund: async (a, wei) => void funds.push([a, wei]),
      world: async () => manifest(BUILTIN.slice(1, 8)),
      saveDir: () => tmp,
      saveId: () => "save-1",
      poke: () => {},
    },
    testnet: {
      world: async () => manifest(TCAST),
      read: rpc,
      castMove: async (tx) => (castMoves.push(tx), "0x" + "77".repeat(32)),
      readPlayer: async (k) => players.get(k) ?? { saveId: "tn" },
      writePlayer: async (k, b) => void players.set(k, b),
      stateDir: tmp,
    },
    rh,
    artifacts: async () => ({ world: WORLD_JSON, contracts }),
  });
  const server = createServer(async (req, res) => {
    gate.wrap(req, res);
    try {
      if (!gate.allowed(req)) return res.writeHead(403).end(JSON.stringify({ error: "forbidden" }));
      const url = new URL(req.url, "http://x");
      const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
      if (await gate.handle(req, res, url, net)) return;
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ server: "as before" }));
    } catch (e) {
      const { status, body } = gate.error(req, e);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ ...body, ...(e.extra && status < 500 ? e.extra : {}) }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  /** A visitor through the tunnel, with a cookie jar. */
  const visitor = (ip = "203.0.113.9") => {
    const j = jar();
    const go = async (method, p, body, headers = {}) => j.take(await raw(base, method, p, { ...tunnel(ip), ...(j.m.size ? { cookie: j.header() } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body));
    const rpcCall = async (pathName, method, params) => (await go("POST", pathName, { jsonrpc: "2.0", id: 1, method, params })).json;
    return { j, go, rpc: (method, params) => rpcCall("/rpc", method, params), trpc: (method, params) => rpcCall("/rpc/testnet", method, params) };
  };
  const local = (method, p, body) => raw(base, method, p, { host: "127.0.0.1:4999", ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body);
  return { gate, base, visitor, local, sent, funds, castMoves, players, sessions, ledger, listings, rpcLog, tmp, close: () => new Promise((r) => server.close(r)) };
}

test("practice sandbox: a visitor's own account, funded once, named first in /api/state; no time machine, reset or cast words", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const v = h.visitor();
      let r = await v.go("GET", "/api/config");
      assert.deepEqual(r.json, { public: true, origin: "http://play.example.test", practice: true, email: false, sendrhConnect: false, sendrhSite: null, ownerOpen: false, testnetReady: true, sendlings: { local: [], testnet: [] }, build: null, playground: true, ownerLands: true });
      // the Sendlings group's modules each world has, in lib/world.json's order (none before PRACTICE_UPGRADE cuts them in)
      assert.deepEqual(sendlingsIn({ modules: { rally: 12, season: 40, sendling: 70, wardrobe: 48 } }), ["sendling", "wardrobe", "rally"]);
      assert.deepEqual(sendlingsIn(null), []);
      r = await v.go("GET", "/api/state");
      assert.equal(r.json.visitor, null);
      assert.equal(r.json.accounts[0], "0x0000000000000000000000000000000000000000", "no account until they start");
      assert.equal(r.json.timeMachine, false);
      assert.equal(r.json.save, undefined, "no save path for a visitor");
      r = await v.go("POST", "/api/visitor", {});
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.created, true);
      const me = r.json.visitor.address;
      assert.match(r.headers.get("set-cookie"), /^forge_visitor=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax/);
      r = await v.go("POST", "/api/visitor", {});
      assert.equal(r.json.created, false, "the same browser keeps its account");
      assert.equal(r.json.visitor.address, me);
      assert.equal(h.funds.length, 1, "funded once");
      assert.equal(h.sent.filter((t) => t.to === A(0xfa)).length, 1, "one faucet drip, from the account itself");
      r = await v.go("GET", "/api/state");
      assert.equal(getAddress(r.json.accounts[0]), me);
      assert.deepEqual(r.json.accounts.slice(1), ACCOUNTS.slice(1, 8), "then the cast: never the owner (#0), the spares or the operator");
      for (const [p, body] of [["/api/time", { seconds: 3600 }], ["/api/reset", { confirm: "RESET" }], ["/api/rh/cast/content", { cast: ACCOUNTS[1] }]]) {
        r = await v.go("POST", p, body);
        assert.equal(r.status, 403, p);
      }
      assert.equal((await v.go("GET", "/api/rh/keeper?detail=1")).status, 403);
      assert.equal((await v.go("GET", "/api/rh/keeper")).json.server, "as before", "the keeper's health is anyone's");
      // a second browser is a second player
      const w = h.visitor("198.51.100.7");
      const other = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
      assert.notEqual(other, me);
    } finally {
      await h.close();
    }
  });
});

test("practice /rpc: a visitor signs only for their own account, never #0, the operator or another visitor; reads are allowlisted", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      const w = h.visitor("198.51.100.7");
      const other = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
      const deposit = LEDGER.encodeFunctionData("ledgerDepositSend", [5n]);
      h.sent.length = 0;
      let r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: deposit }]);
      assert.match(r.result, /^0x[0-9a-f]{64}$/, JSON.stringify(r));
      assert.equal(h.sent.length, 1);
      assert.equal(h.sent[0].from, me.toLowerCase());
      for (const from of [ACCOUNTS[0], ACCOUNTS[8], ACCOUNTS[9], ACCOUNTS[12], other]) {
        r = await v.rpc("eth_sendTransaction", [{ from, to: A(0xd1), data: deposit }]);
        assert.match(r.error?.message ?? "", /signs only for your own practice account/, from);
      }
      assert.equal(h.sent.length, 1, "nothing else was sent");
      // signing: only as yourself
      const msg = hexlify(toUtf8Bytes("play.example.test wants you to sign in"));
      r = await v.rpc("personal_sign", [msg, me]);
      assert.equal(verifyMessage(toUtf8Bytes("play.example.test wants you to sign in"), r.result), me);
      for (const who of [ACCOUNTS[0], ACCOUNTS[9], other]) assert.match((await v.rpc("personal_sign", [msg, who])).error.message, /only for your own practice account/);
      // a stranger without an account signs nothing and sends nothing
      const s = h.visitor("192.0.2.1");
      assert.match((await s.rpc("personal_sign", [msg, me])).error.message, /start a practice game/);
      assert.match((await s.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: deposit }])).error.message, /start a practice game/);
      // a move that would revert is never mined; one over the gas ceiling neither
      r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [999n]) }]);
      assert.equal(r.error.code, 3);
      assert.deepEqual(r.error.data, { data: "0xfeedbeef", preflight: true });
      r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [777n]) }]);
      assert.match(r.error.message, /at most 12000000/);
      assert.equal(h.sent.length, 1);
      // not even the owner's browser replaces the world's code or gives it away (owner.mjs); elsewhere they're ordinary data
      const giveAway = "0xf2fde38b" + me.slice(2).toLowerCase().padStart(64, "0");
      for (const data of [giveAway, "0x1f931c1c" + "00".repeat(96), "0x715018a6"]) {
        r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data }]);
        assert.match(r.error?.message ?? "", /done on the game's own computer, never from a browser/, data.slice(0, 10));
      }
      assert.equal(h.sent.length, 1);
      assert.match((await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd2), data: giveAway }])).result, /^0x[0-9a-f]{64}$/, "another contract's transferOwnership");
      h.sent.length = 1;
      // the chain's own controls are not reads
      for (const m of ["evm_increaseTime", "evm_mine", "hardhat_setBalance", "hardhat_impersonateAccount", "eth_sendRawTransaction", "evm_revert"]) assert.equal((await v.rpc(m, [])).error.code, -32601, m);
      assert.deepEqual((await v.rpc("eth_accounts", [])).result.map((a) => a.toLowerCase()), [me.toLowerCase(), ...ACCOUNTS.slice(1, 8)]);
    } finally {
      await h.close();
    }
  });
});

test("cast moves: no session is refused in words; a signed-in Send ID's allowed move goes through and is recorded; others refused", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      const castMove = { from: ACCOUNTS[2], to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerDepositSend", [5n]) };
      let r = await v.rpc("eth_sendTransaction", [castMove]);
      assert.equal(r.error.message, "Sign in so the cast can act for you");
      assert.equal(r.error.data.needSignIn, true);
      assert.equal(r.error.data.preflight, true);
      // signed in, but no Send ID yet
      h.sessions.local.set("s0", { kind: "wallet", wallet: me.toLowerCase(), account: 0 });
      v.j.m.set("rh_local", "s0");
      r = await v.rpc("eth_sendTransaction", [castMove]);
      assert.equal(r.error.data.needAccount, true);
      h.sessions.local.set("s1", { kind: "wallet", wallet: me.toLowerCase(), account: 12 });
      v.j.m.set("rh_local", "s1");
      h.sent.length = 0;
      r = await v.rpc("eth_sendTransaction", [castMove]);
      assert.match(r.result ?? "", /^0x/, JSON.stringify(r));
      assert.equal(h.sent[0].from, ACCOUNTS[2]);
      const rec = readFileSync(path.join(h.tmp, "visitors", "cast-moves.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(openText(openKeyring(keyDirOf(h.tmp)), l)));
      assert.equal(rec.length, 1);
      assert.deepEqual([rec[0].account, rec[0].wallet, rec[0].cast, rec[0].fn], [12, me.toLowerCase(), ACCOUNTS[2], "LedgerFacet.ledgerDepositSend"]);
      // denied: the ledger's SEND to a third address, the crown
      r = await v.rpc("eth_sendTransaction", [{ ...castMove, data: LEDGER.encodeFunctionData("transfer", [A(0xbad), 2n, 10n ** 18n]) }]);
      assert.match(r.error.message, /other players/);
      r = await v.rpc("eth_sendTransaction", [{ ...castMove, data: OWNERSHIP.encodeFunctionData("transferOwnership", [me]) }]);
      assert.match(r.error.message, /crown/);
      assert.equal(h.sent.length, 1, "nothing refused was sent");
      r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: castMove.data, value: "1e18" }]);
      assert.match(r.error.message, /value must be a hex quantity/);
      // a refused preflight gives the day's move back; so does a move over the gas ceiling (the server's estimate, not the page's)
      r = await v.rpc("eth_sendTransaction", [{ ...castMove, data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [999n]) }]);
      assert.equal(r.error.data.data, "0xfeedbeef");
      r = await v.rpc("eth_sendTransaction", [{ ...castMove, data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [777n]) }]);
      assert.match(r.error.message, /more than a cast move for a visitor may use/);
      r = await v.rpc("eth_sendTransaction", [{ ...castMove, gas: "0x" + (9_000_000).toString(16) }]);
      assert.match(r.result ?? "", /^0x/, "a generous ceiling from the page is not the move's size");
      assert.equal(h.gate.guards.local.usage(12).moves, 2);

      // the testnet: the same rules, the testnet's own sessions
      const t = h.visitor("203.0.113.50");
      const tmove = { from: TCAST[0], to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerDepositSend", [5n]) };
      r = await t.trpc("eth_sendTransaction", [tmove]);
      assert.equal(r.error.message, "Sign in so the cast can act for you");
      h.sessions.testnet.set("t1", { kind: "email", wallet: null, account: 33 });
      t.j.m.set("rh_testnet", "t1");
      r = await t.trpc("eth_sendTransaction", [tmove]);
      assert.equal(r.result, "0x" + "77".repeat(32));
      assert.equal(h.castMoves.length, 1);
      r = await t.trpc("eth_sendTransaction", [{ ...tmove, from: A(0xbeef) }]);
      assert.match(r.error.message, /signs only for its cast/);
      assert.equal((await t.trpc("personal_sign", ["0x00", TCAST[0]])).error.code, -32601, "the testnet route signs no messages");
      assert.deepEqual((await t.trpc("eth_accounts", [])).result, TCAST.map((a) => getAddress(a)));
    } finally {
      await h.close();
    }
  });
});

test("saves: keyed by who you are, never by ?player; two players never touch each other's; a body cap", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      // practice: per visitor account
      const a = h.visitor("10.1.0.1");
      const b = h.visitor("10.1.0.2");
      assert.equal((await a.go("GET", "/api/progress")).status, 401, "no account yet: the page keeps it");
      await a.go("POST", "/api/visitor", {});
      await b.go("POST", "/api/visitor", {});
      assert.equal((await a.go("PUT", "/api/progress", { saveId: "save-1", name: "Ada", xp: 5 })).status, 200);
      assert.equal((await b.go("PUT", "/api/progress", { saveId: "save-1", name: "Bo" })).status, 200);
      assert.equal((await a.go("GET", "/api/progress")).json.name, "Ada");
      assert.equal((await b.go("GET", "/api/progress")).json.name, "Bo");
      assert.equal((await a.go("PUT", "/api/progress", { saveId: "old-world" })).status, 409, "a save from before a reset");
      const big = { saveId: "save-1", blob: "x".repeat(300 * 1024) };
      assert.equal((await a.go("PUT", "/api/progress", big)).status, 413, "about 256 KB at most");
      assert.equal((await a.go("GET", "/api/progress")).json.name, "Ada");
      const f = readdirSync(path.join(h.tmp, "visitors", "saves")).map((n) => statSync(path.join(h.tmp, "visitors", "saves", n)).mode & 0o777);
      assert.deepEqual(f, [0o600, 0o600]);

      // testnet: the session's wallet, or acct-<Send ID> for email; ?player is ignored
      const x = h.visitor("10.2.0.1");
      const y = h.visitor("10.2.0.2");
      const walletX = A(0xaaaa);
      assert.equal((await x.go("GET", `/api/progress?net=testnet&player=${walletX}`)).status, 401);
      h.sessions.testnet.set("wx", { kind: "wallet", wallet: walletX, account: 0 });
      h.sessions.testnet.set("ey", { kind: "email", wallet: null, account: 9 });
      h.sessions.testnet.set("e0", { kind: "email", wallet: null, account: 0 });
      x.j.m.set("rh_testnet", "wx");
      y.j.m.set("rh_testnet", "ey");
      await x.go("PUT", `/api/progress?net=testnet&player=${A(0xbbbb)}`, { saveId: "tn", name: "X" });
      await y.go("PUT", `/api/progress?net=testnet&player=${walletX}`, { saveId: "tn", name: "Y" });
      assert.deepEqual([...h.players.keys()].sort(), ["0x000000000000000000000000000000000000aaaa", "acct-9"]);
      assert.equal((await x.go("GET", `/api/progress?net=testnet&player=acct-9`)).json.name, "X", "x reads only x's");
      assert.equal((await y.go("GET", `/api/progress?net=testnet&player=${walletX}`)).json.name, "Y", "y reads only y's");
      y.j.m.set("rh_testnet", "e0");
      assert.equal((await y.go("GET", "/api/progress?net=testnet")).status, 409, "an email account mid-vouch has no save key yet (never the zero address's)");
      y.j.m.set("rh_testnet", "gone");
      assert.equal((await y.go("GET", "/api/progress?net=testnet")).json.stale, true);
    } finally {
      await h.close();
    }
  });
});

test("PUBLIC_PRACTICE=0: the practice chain is refused to visitors on every route and the world socket; the testnet stays", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness({ PUBLIC_PRACTICE: "0" });
    try {
      const v = h.visitor();
      assert.equal((await v.go("GET", "/api/config")).json.practice, false);
      for (const [m, p, body] of [
        ["GET", "/api/state"],
        ["GET", "/api/world"],
        ["GET", "/api/progress"],
        ["POST", "/rpc", { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }],
        ["GET", "/api/rh/me"],
        ["GET", "/api/rh/meta/me?net=local"],
        ["POST", "/api/rh/npc/sendy/talk", { text: "hi" }],
        ["POST", "/api/visitor", {}],
      ]) {
        const r = await v.go(m, p, body);
        assert.equal(r.status, 403, `${m} ${p}`);
        assert.match(r.json.error, /practice chain is only on the game's own computer/);
      }
      assert.equal(h.gate.upgradeRefusal({ headers: tunnel(), socket: { remoteAddress: "127.0.0.1" } }, "local"), "the practice chain is only on the game's own computer: play the Robinhood Chain Testnet here");
      assert.equal(h.gate.upgradeRefusal({ headers: tunnel(), socket: { remoteAddress: "127.0.0.1" } }, "testnet"), null);
      assert.equal((await v.go("GET", "/api/state?net=testnet")).json.server, "as before");
      assert.equal((await v.go("GET", "/api/rh/me?net=testnet")).json.server, "as before");
      // this machine's own page still plays practice
      assert.equal((await h.local("GET", "/api/state")).json.server, "as before");
    } finally {
      await h.close();
    }
  });
});

test("local unchanged: this machine's page reaches server.mjs's own routes as before; with PUBLIC_ORIGIN unset there are no visitors", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      for (const [m, p, body] of [["GET", "/api/state"], ["GET", "/api/progress"], ["POST", "/rpc", { jsonrpc: "2.0", id: 1, method: "evm_mine", params: [] }], ["POST", "/api/time", { seconds: 1 }], ["POST", "/api/reset", {}], ["GET", "/api/rh/keeper?detail=1"], ["POST", "/rpc/testnet", {}]]) {
        assert.equal((await h.local(m, p, body)).json.server, "as before", `${m} ${p}`);
      }
      assert.deepEqual((await h.local("GET", "/api/config")).json, { public: false, origin: "http://play.example.test", practice: true, email: true, sendrhConnect: false, sendrhSite: null, ownerOpen: false, testnetReady: true, sendlings: { local: [], testnet: [] }, build: null, playground: true, ownerLands: true });
    } finally {
      await h.close();
    }
  });
  await withEnv({ PUBLIC_ORIGIN: undefined }, async () => {
    const h = await gateHarness({ PUBLIC_ORIGIN: undefined });
    try {
      // even a request that looks tunnelled is just refused or served as before: no visitor routes exist
      const r = await raw(h.base, "GET", "/api/state", { host: "127.0.0.1:4999", "cf-connecting-ip": "203.0.113.9" });
      assert.equal(r.json.server, "as before");
      assert.equal(r.headers.get("content-security-policy"), null);
      assert.equal((await raw(h.base, "GET", "/", tunnel())).status, 403, "the public host is a stranger with public mode off");
      assert.equal((await h.local("GET", "/api/config")).json.public, false);
    } finally {
      await h.close();
    }
  });
});

test("world refresh notice: /api/config names a planned refresh of the practice world from a week ahead, never before or without PRACTICE_REFRESH_AT", async () => {
  const DAY = 86_400_000;
  const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");
  const soon = Date.now() + 3 * DAY;
  await withEnv(PUB, async () => {
    for (const [env, want] of [
      [{}, null],
      [{ PRACTICE_REFRESH_AT: iso(soon) }, { at: Math.floor(soon / 1000) * 1000 }],
      [{ PRACTICE_REFRESH_AT: iso(soon), PRACTICE_REFRESH_NOTE: "Season 2 starts on a fresh world." }, { at: Math.floor(soon / 1000) * 1000, note: "Season 2 starts on a fresh world." }],
      [{ PRACTICE_REFRESH_AT: iso(Date.now() + 30 * DAY) }, null],
      [{ PRACTICE_REFRESH_AT: iso(Date.now() + 30 * DAY), PRACTICE_REFRESH_NOTICE_DAYS: "45" }, { at: Math.floor((Date.now() + 30 * DAY) / 1000) * 1000 }],
      [{ PRACTICE_REFRESH_AT: iso(Date.now() - 2 * DAY) }, null],
      [{ PRACTICE_REFRESH_AT: iso(soon), PUBLIC_PRACTICE: "0" }, null],
    ]) {
      const h = await gateHarness(env);
      try {
        const v = (await h.visitor().go("GET", "/api/config")).json;
        if (want) assert.deepEqual(v.refresh, want, JSON.stringify(env));
        else assert.equal("refresh" in v, false, JSON.stringify(env));
      } finally {
        await h.close();
      }
    }
  });
});

test("visitors: new practice accounts are limited per visitor address, read from the tunnel's header", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness({ PRACTICE_NEW_PER_IP_HOUR: "2" });
    try {
      for (let i = 0; i < 2; i++) assert.equal((await raw(h.base, "POST", "/api/visitor", { ...tunnel("10.9.0.1"), "content-type": "application/json" }, {})).status, 200);
      const third = await raw(h.base, "POST", "/api/visitor", { ...tunnel("10.9.0.1"), "content-type": "application/json" }, {});
      assert.equal(third.status, 429);
      assert.match(third.json.error, /^Your network has made enough new practice accounts for this hour/);
      assert.equal((await raw(h.base, "POST", "/api/visitor", { ...tunnel("10.9.0.2"), "content-type": "application/json" }, {})).status, 200, "another visitor behind the same tunnel");
    } finally {
      await h.close();
    }
  });
});

test("world sockets: a visitor address may hold only so many open; this machine's page is not counted", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness({ PUBLIC_SOCKETS_PER_IP: "2" });
    try {
      const { EventEmitter } = await import("node:events");
      const req = (ip) => ({ headers: tunnel(ip), socket: { remoteAddress: "127.0.0.1" } });
      const socks = [new EventEmitter(), new EventEmitter()];
      for (const s of socks) {
        assert.equal(h.gate.upgradeRefusal(req("10.7.0.1"), "local"), null);
        h.gate.socketOpened(req("10.7.0.1"), s);
      }
      assert.match(h.gate.upgradeRefusal(req("10.7.0.1"), "testnet"), /too many world windows/);
      assert.equal(h.gate.upgradeRefusal(req("10.7.0.2"), "local"), null, "another address");
      socks[0].emit("close");
      assert.equal(h.gate.upgradeRefusal(req("10.7.0.1"), "local"), null, "a closed socket frees its place");
      const local = { headers: { host: "127.0.0.1:4999" }, socket: { remoteAddress: "127.0.0.1" } };
      for (let i = 0; i < 5; i++) h.gate.socketOpened(local, new EventEmitter());
      assert.equal(h.gate.upgradeRefusal(local, "local"), null);
    } finally {
      await h.close();
    }
    // guests' sockets per wider network: one IPv6 line's many /64s share it; a signed-in page is never counted
    const g = await gateHarness({ PUBLIC_SOCKETS_PER_IP: "2", PUBLIC_GUEST_SOCKETS_PER_NET: "3" });
    try {
      const { EventEmitter } = await import("node:events");
      const req = (ip, cookie) => ({ headers: { ...tunnel(ip), ...(cookie ? { cookie } : {}) }, socket: { remoteAddress: "127.0.0.1" } });
      const open = [];
      for (const ip of ["2001:db8:5:1::1", "2001:db8:5:2::1", "2001:db8:5:3::1"]) {
        assert.equal(g.gate.upgradeRefusal(req(ip), "local"), null, ip);
        open.push(new EventEmitter());
        g.gate.socketOpened(req(ip), open.at(-1));
      }
      assert.match(g.gate.upgradeRefusal(req("2001:db8:5:4::1"), "local"), /too many guest windows from your network: sign up free/);
      assert.equal(g.gate.upgradeRefusal(req("2001:db8:6:4::1"), "local"), null, "another line");
      g.sessions.local.set("abc", { account: 7 });
      assert.equal(g.gate.upgradeRefusal(req("2001:db8:5:4::1", "rh_local=abc"), "local"), null, "a signed-in page on the same line");
      g.gate.socketOpened(req("2001:db8:5:4::1", "rh_local=abc"), new EventEmitter());
      assert.match(g.gate.upgradeRefusal(req("2001:db8:5:5::1"), "local"), /guest windows/, "and it took no guest's place");
      open[0].emit("close");
      assert.equal(g.gate.upgradeRefusal(req("2001:db8:5:5::1"), "local"), null);
      assert.equal(readConfig({ ...PUB }).guestSocketsPerNet, 64);
      assert.equal(readConfig({ ...PUB }).socketsPerIp, 8);
    } finally {
      await g.close();
    }
  });
});

test("cast purchases: priced before sending (an overpriced listing never goes out), measured after, counted per Send ID and for everyone", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness({ PRACTICE_CAST_PAY_SEND_MAX: "1000", PRACTICE_CAST_PAID_SEND_PER_ACCOUNT_DAY: "1500", PRACTICE_CAST_PAID_SEND_GLOBAL_DAY: "2500" });
    try {
      const E18 = 10n ** 18n;
      const dave = ACCOUNTS[4];
      h.ledger.set(`${dave}:2`, 100_000n * E18);
      h.listings.set(1n, 600n * E18); // fair
      h.listings.set(2n, 90_000n * E18); // a visitor's listing at an absurd price
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      h.sessions.local.set("p1", { kind: "wallet", wallet: me.toLowerCase(), account: 21 });
      v.j.m.set("rh_local", "p1");
      const buy = (id, max) => v.rpc("eth_sendTransaction", [{ from: dave, to: A(0xd1), data: BAZAAR.encodeFunctionData("bazaarBuy", [id, max]) }]);
      h.sent.length = 0;
      // the overpriced listing: refused before anything is sent, whatever max price the visitor names
      let r = await buy(2n, 90_000n * E18);
      assert.match(r.error.message, /at most 1,000 SEND in one move/);
      assert.equal(r.error.data.priced, true);
      assert.equal(h.sent.length, 0);
      assert.equal(h.ledger.get(`${dave}:2`), 100_000n * E18, "Dave's SEND untouched");
      // a fair purchase goes through, and what it paid is measured and counted
      r = await buy(1n, 600n * E18);
      assert.match(r.result ?? "", /^0x/, JSON.stringify(r));
      assert.equal(h.gate.guards.local.usage(21).paidSend, 600n * E18);
      const rec = readFileSync(path.join(h.tmp, "visitors", "cast-moves.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(openText(openKeyring(keyDirOf(h.tmp)), l))).at(-1);
      assert.deepEqual([rec.fn, rec.paid], ["BazaarFacet.bazaarBuy", { eth: "0", send: (600n * E18).toString() }]);
      // a gift to the visitor themselves (Dave's SEND back): through, counted
      r = await v.rpc("eth_sendTransaction", [{ from: dave, to: A(0xd1), data: LEDGER.encodeFunctionData("transfer", [me, 2n, 500n * E18]) }]);
      assert.match(r.result ?? "", /^0x/, JSON.stringify(r));
      assert.equal(h.gate.guards.local.usage(21).paidSend, 1100n * E18);
      // the per-Send-ID budget: 1,100 of 1,500 is out, so a 600 purchase doesn't fit
      r = await buy(1n, 600n * E18);
      assert.equal(r.error.data.paidOut, true);
      assert.match(r.error.message, /paid out what it pays for you today/);
      // another Send ID still may, until everyone's 2,500 is out
      const w = h.visitor("198.51.100.20");
      const me2 = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
      h.sessions.local.set("p2", { kind: "wallet", wallet: me2.toLowerCase(), account: 22 });
      w.j.m.set("rh_local", "p2");
      const buy2 = (id, max) => w.rpc("eth_sendTransaction", [{ from: dave, to: A(0xd1), data: BAZAAR.encodeFunctionData("bazaarBuy", [id, max]) }]);
      assert.match((await buy2(1n, 600n * E18)).result ?? "", /^0x/);
      assert.match((await buy2(1n, 600n * E18)).result ?? "", /^0x/);
      h.listings.set(3n, 250n * E18);
      r = await buy2(3n, 250n * E18); // 2,300 out: 250 fits this Send ID's 1,500 but not everyone's 2,500
      assert.equal(r.error.data.global, true);
      assert.equal(r.error.data.paidOut, true);
      // and a gift to a third address is still refused
      r = await w.rpc("eth_sendTransaction", [{ from: dave, to: A(0xd1), data: LEDGER.encodeFunctionData("transfer", [me, 2n, E18]) }]);
      assert.match(r.error.message, /other players/, "visitor 2 can't have the cast pay visitor 1");
    } finally {
      await h.close();
    }
  });
});

test("one Send ID, SendRH.com's: no new account and no Send ID made on the game; a member's @handle stays theirs (gate/sendrh-connect.mjs)", async () => {
  // a stub of sendrh.com's handles check: "bob" is a member there
  const stub = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      const hs = JSON.parse(b || "{}").handles ?? [];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ taken: hs.filter((h) => h.toLowerCase() === "bob").map((h) => h.toLowerCase()) }));
    });
  });
  await new Promise((r) => stub.listen(0, "127.0.0.1", r));
  const dir = mkdtempSync(path.join(os.tmpdir(), "sendrh-file-"));
  const file = path.join(dir, "sendrh-client.json");
  const { writeFileSync, chmodSync } = await import("node:fs");
  writeFileSync(file, JSON.stringify({ client_id: "sendy.gg", secret: "cd".repeat(32) }));
  chmodSync(file, 0o644); // (ignored until it's 0600: the practice account below is one made before SendRH.com was the way in)
  const env = { ...PUB, SENDRH_CLIENT_FILE: file, SENDRH_CONNECT_BASE: `http://127.0.0.1:${stub.address().port}` };
  await withEnv(env, async () => {
    const h = await gateHarness(env);
    try {
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      chmodSync(file, 0o600); // Sign in with SendRH.com is set up from here on
      // a new browser makes no account of the game's own: SendRH.com's sign-in makes it
      const fresh = await h.visitor().go("POST", "/api/visitor", {});
      assert.equal(fresh.status, 403, JSON.stringify(fresh.json));
      assert.match(fresh.json?.error ?? "", /Your Send ID is your SendRH\.com account/);
      assert.equal(fresh.json?.needSendrh, true);
      // an account from before keeps playing, but makes no Send ID of the game's own, whatever the name
      const RH = new Interface(["function rhJoin(string,uint32,bytes)", "function rhSetHandle(string)"]);
      h.sent.length = 0;
      for (const name of ["Bob", "carol", ""]) {
        const r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: RH.encodeFunctionData("rhJoin", [name, 3, "0x"]) }]);
        assert.match(r.error?.message ?? "", /Your Send ID is your SendRH\.com account/, name);
        assert.equal(r.error.data?.refusal?.name, "SendIdIsSendRH", name);
      }
      // a member's @handle is still theirs (an account that isn't connected may rename, to any other name)
      let r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: RH.encodeFunctionData("rhSetHandle", ["bob"]) }]);
      assert.match(r.error?.message ?? "", /belongs to a SendRH.com account/);
      assert.equal(h.sent.length, 0, "nothing was sent");
      r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: RH.encodeFunctionData("rhSetHandle", ["carol"]) }]);
      assert.match(r.result ?? "", /^0x[0-9a-f]{64}$/, "a name no member has goes through");
      // a connected member's @handle is SendRH.com's: changed there, never here
      const vs = h.gate.visitors();
      const row = vs.byId ? [...Array(5).keys()].map((i) => vs.byId(i + 1)).find((x) => x && x.address.toLowerCase() === me.toLowerCase()) : null;
      assert.ok(row, "the visitor's row");
      vs.sendrhLink(row, { sub: "sub-carol", username: "carol", send_no: 9, points: 0, level: 1, title: "" }, null);
      r = await v.rpc("eth_sendTransaction", [{ from: me, to: A(0xd1), data: RH.encodeFunctionData("rhSetHandle", ["carol2"]) }]);
      assert.match(r.error?.message ?? "", /Your @handle comes from SendRH\.com/);
      assert.equal(r.error.data?.refusal?.name, "SendIdIsSendRH");
      const conf = (await v.go("GET", "/api/config")).json;
      assert.equal(conf.sendrhConnect, true, "the page is told to show the button");
      assert.match(conf.sendrhSite, /^http:\/\/127\.0\.0\.1:\d+$/, "and where a wallet on no account there makes one");
    } finally {
      await h.close();
      await new Promise((r) => stub.close(r));
    }
  });
});

// R1 of the c0b2dc9 check (the owner's decision: "treat this as one class, not one function"): the practice chain's own
// accounts come from a published mnemonic, so a visitor could sign an RhLink consent as a cast wallet offline and send
// rhLinkWallet from their own account: the cast guard was never asked. Every signature-bearing move on the diamond is
// read now (sendrh/signed.mjs): a game wallet named, or a signature that recovers to one, is refused before anything
// is estimated; the visitor's own second wallet signs as before. (The real diamond: test/practice-server.ts.)
test("practice (R1): a visitor's own move never links a game wallet or carries a signature a published key made; their own second wallet still signs", async () => {
  await withEnv(PUB, async () => {
    const KEYS = Array.from({ length: 20 }, () => Wallet.createRandom()); // the published keys, as the chain lists them
    const BUILT = KEYS.map((k) => k.address.toLowerCase());
    const sendIds = new Map();
    const h = await gateHarness({}, { accounts: BUILT, sendIds });
    try {
      const SIGNED = new Interface(["function rhLinkWallet((address wallet, uint256 deadline, bytes signature) consent)", "function rhLinkOffer(address wallet)", "function rhJoin(string handle, uint32 flags, bytes invite) returns (uint256)"]);
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      sendIds.set(me.toLowerCase(), 31n); // their Send ID (they joined from this account)
      const deadline = 2_000_000_000n;
      const consent = async (signer, wallet = signer.address) => ({ wallet, deadline, signature: await signer.signTypedData(RH_DOMAIN, RH_LINK, { account: 31n, wallet, nonce: 0n, deadline }) });
      const send = (data, from = me) => v.rpc("eth_sendTransaction", [{ from, to: A(0xd1), data }]);
      const refused = (r, what) => {
        assert.equal(r.error?.data?.refusal?.name, "PublishedKey", `${what}: ${JSON.stringify(r)}`);
        assert.match(r.error.message, /keys are published/, what);
        assert.equal(r.error.data.preflight, true, what);
      };
      h.sent.length = 0;
      // a consent signed by the deployer's, a cast member's, the operator's or a spare's published key
      for (const [who, i] of [["the deployer", 0], ["cast member 1", 1], ["cast member 7", 7], ["the spare #8", 8], ["the operator", 9], ["account #15", 15]]) {
        refused(await send(SIGNED.encodeFunctionData("rhLinkWallet", [await consent(KEYS[i])])), who);
      }
      // the visitor's own wallet named, but the signature recovers to a published key: the signer is what counts
      const own = Wallet.createRandom();
      refused(await send(SIGNED.encodeFunctionData("rhLinkWallet", [await consent(KEYS[1], own.address)])), "a published key's signature over another wallet");
      // the offer door (the cast would accept it itself) and an invite whose code key is a published one
      refused(await send(SIGNED.encodeFunctionData("rhLinkOffer", [KEYS[3].address])), "an offer to a cast wallet");
      refused(await send(SIGNED.encodeFunctionData("rhJoin", ["", 3, await KEYS[2].signTypedData(RH_DOMAIN, RH_INVITE, { redeemer: getAddress(me) })])), "an invite a published key signed");
      assert.equal(h.sent.length, 0, "nothing reached the chain, not even a preflight's send");
      // their own second wallet: one of theirs off this chain...
      let r = await send(SIGNED.encodeFunctionData("rhLinkWallet", [await consent(own)]));
      assert.match(r.result ?? "", /^0x[0-9a-f]{64}$/, JSON.stringify(r));
      // ...or their second practice account (another browser), which the game signs for only in that browser
      const w = h.visitor("198.51.100.7");
      const second = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
      const typed = { domain: RH_DOMAIN, types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...RH_LINK }, primaryType: "RhLink", message: { account: "31", wallet: second, nonce: "0", deadline: deadline.toString() } };
      const sig = (await w.rpc("eth_signTypedData_v4", [second, JSON.stringify(typed)])).result;
      r = await send(SIGNED.encodeFunctionData("rhLinkWallet", [{ wallet: second, deadline, signature: sig }]));
      assert.match(r.result ?? "", /^0x[0-9a-f]{64}$/, JSON.stringify(r));
      r = await send(SIGNED.encodeFunctionData("rhLinkOffer", [own.address]));
      assert.match(r.result ?? "", /^0x/, "an offer to their own wallet");
      r = await send(SIGNED.encodeFunctionData("rhJoin", ["", 3, "0x"]));
      assert.match(r.result ?? "", /^0x/, "a join with no invite");
      const toDiamond = () => h.sent.filter((t) => t.to === A(0xd1)).length; // (the second browser's faucet drip aside)
      assert.equal(toDiamond(), 4);
      // through the cast: a signed-in Send ID asks cast member 2 to join with an invite cast member 3's key signed
      h.sessions.local.set("c1", { kind: "wallet", wallet: me.toLowerCase(), account: 31 });
      v.j.m.set("rh_local", "c1");
      refused(await send(SIGNED.encodeFunctionData("rhJoin", ["", 3, await KEYS[3].signTypedData(RH_DOMAIN, RH_INVITE, { redeemer: getAddress(KEYS[2].address) })]), BUILT[2]), "a cast move carrying a published key's invite");
      refused(await send(SIGNED.encodeFunctionData("rhLinkWallet", [await consent(KEYS[4])]), BUILT[2]), "a cast move linking another cast wallet");
      assert.equal(toDiamond(), 4);
    } finally {
      await h.close();
    }
  });
});

// Round 4 of the a00ccec check (the owner's decision (a) on T1/T2/G2): the chain's decoder is looser than ethers' strict
// one, so calldata the server couldn't read passed the published-key and name checks as "nothing to refuse" and ran on
// the chain (T1: a published key's consent with its signature's padding dropped linked that wallet; T7: the same for
// a member's @handle). Every move to the diamond, the visitor's own or the cast's, must now be exactly the standard
// ABI encoding of a function the world has (sendrh/canonical.mjs). The real diamond taking the stripped encoding:
// test/practice-server.ts.
test("practice (round 4, T1/T7): a move to the diamond, the visitor's own or the cast's, that isn't the standard ABI encoding is refused before anything is read or estimated; the standard one goes", async () => {
  await withEnv(PUB, async () => {
    const KEYS = Array.from({ length: 20 }, () => Wallet.createRandom()); // the published keys, as the chain lists them
    const BUILT = KEYS.map((k) => k.address.toLowerCase());
    const sendIds = new Map();
    const h = await gateHarness({}, { accounts: BUILT, sendIds });
    try {
      const v = h.visitor();
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      sendIds.set(me.toLowerCase(), 31n);
      const RH = new Interface(["function rhLinkWallet((address wallet, uint256 deadline, bytes signature) consent)", "function rhJoin(string handle, uint32 flags, bytes invite)", "function rhSetHandle(string handle)"]);
      const deadline = 2_000_000_000n;
      const signature = await KEYS[1].signTypedData(RH_DOMAIN, RH_LINK, { account: 31n, wallet: KEYS[1].address, nonce: 0n, deadline });
      const link = RH.encodeFunctionData("rhLinkWallet", [{ wallet: KEYS[1].address, deadline, signature }]);
      const send = (data, from = me, to = A(0xd1)) => v.rpc("eth_sendTransaction", [{ from, to, data }]);
      const refused = (r, what, re) => {
        assert.equal(r.error?.data?.refusal?.name, "NonCanonical", `${what}: ${JSON.stringify(r)}`);
        assert.equal(r.error.data.preflight, true, what);
        if (re) assert.match(r.error.message, re, what);
      };
      const word = (n) => BigInt(n).toString(16).padStart(64, "0");
      h.sent.length = 0;
      h.rpcLog.length = 0;
      // T1: cast member 1's published key signed the consent; the signature's 31 bytes of padding dropped (229 bytes)
      refused(await send(link.slice(0, link.length - 62)), "padding dropped", /^rhLinkWallet: its calldata isn't the standard ABI encoding of its arguments \(it doesn't decode strictly/);
      // every function, not only the signed ones: a ledger transfer with one byte after its arguments...
      const transfer = LEDGER.encodeFunctionData("transfer", [getAddress(A(0xbeef)), 2n, 5n]);
      refused(await send(transfer + "00"), "a byte after the arguments", /1 bytes after the arguments/);
      // ...rhSetHandle (T7) with its string's padding dropped, rhJoin with its two tails swapped, a selector no facet has
      refused(await send(RH.encodeFunctionData("rhSetHandle", ["bob"]).slice(0, -58)), "rhSetHandle unpadded");
      const join = RH.encodeFunctionData("rhJoin", ["bob", 3, "0x"]);
      const w = join.slice(10).match(/.{64}/g);
      refused(await send(join.slice(0, 10) + [word(0x80), w[1], word(0x60), word(0), w[3], w[4]].join("")), "offsets out of order");
      refused(await send("0xdeadbeef"), "no such function", /no function the game knows has selector 0xdeadbeef/);
      assert.equal(h.sent.length, 0, "nothing sent");
      assert.deepEqual(h.rpcLog.filter((m) => m === "eth_estimateGas" || m === "eth_call"), [], "nothing read from the chain, nothing estimated");
      // the standard encodings go; a call to a contract that isn't the diamond is the chain's alone
      assert.match((await send(transfer)).result ?? "", /^0x[0-9a-f]{64}$/);
      assert.match((await send(join)).result ?? "", /^0x[0-9a-f]{64}$/);
      assert.match((await send(transfer + "00", me, A(0xc0de))).result ?? "", /^0x[0-9a-f]{64}$/, "the visitor's own contract");
      // the cast: a signed-in Send ID asks cast member 2 for a transfer with a byte too many
      h.sessions.local.set("c4", { kind: "wallet", wallet: me.toLowerCase(), account: 31 });
      v.j.m.set("rh_local", "c4");
      const sent = h.sent.length;
      refused(await send(transfer + "00", BUILT[2]), "a cast move");
      assert.equal(h.sent.length, sent);
    } finally {
      await h.close();
    }
  });
});

test("practice day budgets: moves that would revert spend none of everyone's day; an address past its day is refused while another passes", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness({ PRACTICE_TX_PER_MIN: "500", PRACTICE_TX_GLOBAL_DAY: "6", PRACTICE_TX_PER_IP_DAY: "3", PRACTICE_TX_PER_NET_DAY: "0" });
    try {
      const v = h.visitor("203.0.113.9");
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      const good = { from: me, to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerDepositSend", [5n]) };
      const reverting = { from: me, to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [999n]) };
      const tooBig = { from: me, to: A(0xd1), data: LEDGER.encodeFunctionData("ledgerWithdrawSend", [777n]) };
      h.sent.length = 0;
      for (let i = 0; i < 100; i++) {
        const r = await v.rpc("eth_sendTransaction", [i % 10 === 9 ? tooBig : reverting]);
        assert.equal(r.error?.code, 3, `reverting move ${i + 1}: ${JSON.stringify(r)}`);
      }
      assert.equal(h.sent.length, 0);
      // the address's three for the day are all still there
      for (let i = 0; i < 3; i++) assert.match((await v.rpc("eth_sendTransaction", [good])).result ?? "", /^0x[0-9a-f]{64}$/, `move ${i + 1}`);
      let r = await v.rpc("eth_sendTransaction", [good]);
      assert.equal(r.error.code, -32005);
      assert.equal(r.error.data.network, true);
      assert.match(r.error.message, /from your network today/);
      const estimates = h.rpcLog.filter((m) => m === "eth_estimateGas").length;
      r = await v.rpc("eth_sendTransaction", [good]);
      assert.equal(h.rpcLog.filter((m) => m === "eth_estimateGas").length, estimates, "a spent day is refused before the preflight");
      // a second account at the same address shares the address's day
      const v2 = h.visitor("203.0.113.9");
      const me2 = (await v2.go("POST", "/api/visitor", {})).json.visitor.address;
      assert.equal((await v2.rpc("eth_sendTransaction", [{ ...good, from: me2 }])).error.data.network, true);
      // another address still plays: everyone's six had only three taken
      const w = h.visitor("198.51.100.7");
      const other = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
      for (let i = 0; i < 3; i++) assert.match((await w.rpc("eth_sendTransaction", [{ ...good, from: other }])).result ?? "", /^0x[0-9a-f]{64}$/);
      assert.equal(h.sent.filter((t) => t.data === good.data).length, 6);
      const x = h.visitor("198.51.100.99");
      const last = (await x.go("POST", "/api/visitor", {})).json.visitor.address;
      r = await x.rpc("eth_sendTransaction", [{ ...good, from: last }]);
      assert.equal(r.error.data.global, true, "everyone's ceiling is the backstop");
    } finally {
      await h.close();
    }
  });
});

test("practice /rpc: a deploy's estimate (no `to`) is for a visitor with an account; a guest's, and any `to`-less eth_call, are refused", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const guest = h.visitor("203.0.113.50");
      let r = await guest.rpc("eth_estimateGas", [{ data: "0x6000" }]);
      assert.match(r.error.message, /start a practice game first/);
      r = await guest.rpc("eth_call", [{ data: "0x6000" }, "latest"]);
      assert.match(r.error.message, /needs the address/);
      const v = h.visitor("203.0.113.51");
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
      r = await v.rpc("eth_estimateGas", [{ from: me, data: "0x6000" }]);
      assert.equal(r.result, "0x5208", JSON.stringify(r));
      r = await v.rpc("eth_call", [{ from: me, data: "0x6000" }, "latest"]);
      assert.match(r.error.message, /needs the address/);
      assert.equal((await v.rpc("eth_call", [{ to: A(0xd1), data: "0x12345678" }, "latest"])).result, "0x" + "0".repeat(64));
    } finally {
      await h.close();
    }
  });
});

test("/api/artifacts through the gate: one text per build, a 304 for a page that has it, whole copies counted per visitor address only", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const get = (ip, headers = {}) => raw(h.base, "GET", "/api/artifacts", { ...tunnel(ip), ...headers });
      const first = await get("203.0.113.60");
      assert.equal(first.status, 200);
      assert.ok(first.json.contracts.LedgerFacet.abi.length > 0);
      assert.equal(first.headers.get("cache-control"), "no-cache", "the harness runs no build: nothing is kept");
      const etag = first.headers.get("etag");
      assert.equal((await get("203.0.113.60", { "if-none-match": etag })).status, 304);
      for (let i = 1; i < 30; i++) assert.equal((await get("203.0.113.60")).status, 200, `copy ${i + 1}`);
      const over = await get("203.0.113.60");
      assert.equal(over.status, 429);
      assert.equal((await get("203.0.113.60", { "if-none-match": etag })).status, 304, "still told it is current");
      assert.equal((await get("203.0.113.61")).status, 200, "another address");
      for (let i = 0; i < 35; i++) assert.equal((await h.local("GET", "/api/artifacts")).status, 200, "this machine's page is never counted");
    } finally {
      await h.close();
    }
  });
});

test("POST /api/visitor/signout: the cookie is cleared and no account any more; everywhere ends the wallet's sessions; an account with no other way in is only ever signed out \"everywhere else\"", async () => {
  await withEnv(PUB, async () => {
    const h = await gateHarness();
    try {
      const v = h.visitor("203.0.113.40");
      const me = (await v.go("POST", "/api/visitor", {})).json.visitor;
      const old = v.j.header();
      // two sessions this account's wallet signed in (this browser's, another's), and someone else's
      h.sessions.local.set("mine", { token: "mine", wallet: me.address, account: 5 });
      h.sessions.local.set("elsewhere", { token: "elsewhere", wallet: me.address, account: 5 });
      h.sessions.local.set("other", { token: "other", wallet: A(0x999), account: 6 });
      const cookie = (c) => ({ cookie: `${c}; rh_local=mine` });
      // no SendRH.com link, no email sign-in: a plain sign-out would lose the account, so it is refused, in words
      const no = await v.go("POST", "/api/visitor/signout", {}, cookie(old));
      assert.equal(no.status, 409);
      assert.equal(no.json.noWayBack, true);
      assert.match(no.json.error, /^Connect your SendRH\.com account first/);
      assert.equal((await v.go("GET", "/api/visitor")).json.visitor.address, me.address, "still signed in");
      assert.equal(h.sessions.local.size, 3);
      // "sign out everywhere else": a new cookie here, the old one nobody, every other session of the wallet ended
      const stay = await v.go("POST", "/api/visitor/signout", { everywhere: true, stay: true }, cookie(old));
      assert.equal(stay.status, 200);
      assert.deepEqual(stay.json, { ok: true, signedOut: false, everywhere: true, sessionsEnded: 1 });
      assert.deepEqual([...h.sessions.local.keys()].sort(), ["mine", "other"], "this browser's session and other people's stay");
      assert.notEqual(v.j.header(), old);
      assert.equal((await v.go("GET", "/api/visitor")).json.visitor.address, me.address, "this browser carries on");
      const thief = await raw(h.base, "GET", "/api/visitor", { ...tunnel("198.51.100.7"), cookie: old });
      assert.equal(thief.json.visitor, null, "a copy of the old cookie is no account");
      const theirs = (await raw(h.base, "POST", "/rpc", { ...tunnel("198.51.100.7"), cookie: old, "content-type": "application/json" }, { jsonrpc: "2.0", id: 1, method: "eth_accounts", params: [] })).json.result ?? [];
      assert.ok(!theirs.map((a) => a.toLowerCase()).includes(me.address.toLowerCase()), "and the account isn't theirs to sign with");
      // a guest may leave the account behind for good by saying so: cookie cleared, this browser's session ended
      const gone = await v.go("POST", "/api/visitor/signout", { forget: true }, { cookie: `${v.j.header()}; rh_local=mine` });
      assert.deepEqual(gone.json, { ok: true, signedOut: true, everywhere: false, sessionsEnded: 1 });
      assert.ok(!h.sessions.local.has("mine") && h.sessions.local.has("other"));
      assert.equal((await v.go("GET", "/api/visitor")).json.visitor, null);
      // with no cookie at all: nothing to do, said plainly
      const none = await raw(h.base, "POST", "/api/visitor/signout", { ...tunnel("203.0.113.41"), "content-type": "application/json" }, {});
      assert.deepEqual([none.status, none.json.ok], [200, true]);
      // not from another site: the gate's own rule for a visitor's POST (allowedRequest) still stands
      assert.equal((await raw(h.base, "GET", "/api/visitor/signout", tunnel("203.0.113.41"))).status, 404);
    } finally {
      await h.close();
    }
  });
});

test("limits: the refusals in this file were tallied for the owner's log: which limit and how many, never who", () => {
  REFUSALS.flush({ all: true });
  for (const name of ["guestWindows", "movesDay"]) assert.ok(refusalLines.some((l) => l.startsWith(`limit reached: ${LIMIT[name]}: `)), `${name}: ${refusalLines.join(" | ")}`);
  for (const l of refusalLines) assert.match(l, /^limit reached: [A-Za-z' ,]+: \d+ refusals? in the last minute$/);
  assert.equal(REFUSALS.open(), 0, "nothing kept once the lines are written");
});
