/**
 * The game server's practice world on a real in-process chain, wired as game/server.mjs wires it: the whole world
 * forged (the Sendlings group included), the practice queue with the Sendlings keeper's hooks
 * (game/practice-queue.mjs createPracticeQueue + wireMoveHooks, the very functions server.mjs calls), SendRH's half
 * and the meta half on that queue (createRh, createMeta), and public mode's gate (createGate) behind an HTTP server.
 *
 *   R15 (the c0b2dc9 check): nothing drove the real queue wiring. Here a visitor opens a Toy Box through the gate, 300
 *       moves queue up behind it, and the settle lands at commit + 2 from the operator; and one step that mines 300
 *       transactions (an upgrade's, through stepSend) can't carry a roll past its window either (R14).
 *   R1: on the real diamond, a visitor's own rhLinkWallet with a consent a published key signed (the cast's, the
 *       deployer's, the operator's: Hardhat signs for them, as anyone holding the mnemonic can) is refused by the gate,
 *       and now by the chain too (each published account holds a Send ID of its own: decision 1(b)); the visitor's own
 *       second wallet links; the email account's link doors refuse the same.
 *   Round 4 (T1/T6): the same consent with its signature's padding dropped runs on the diamond (Solidity never asks for
 *       padding) and the gate refuses it as non-canonical calldata (sendrh/canonical.mjs) before it is mined.
 *   Round 5 (G2 redesigned, U1-U3, U8-U11, H1): a name a Send ID takes where no check before a move sees it (a
 *       contract's constructor with no payable receive, a forwarder, a factory naming 30 Send IDs in one move; a move
 *       mined while the walker is mid-pass) is recorded by the log walker (sendrh/handles.mjs) and judged after the
 *       fact (gate/handle-watch.mjs): a SendRH.com member's name is taken back by the operator's own
 *       rhAdminClearHandles, at most 16 a pass, one journaled transaction, only on sendrh.com's positive answer (never
 *       on an outage), never a member's own (any browser of theirs), with no ETH to anyone's contract and nothing held
 *       in the queue while sendrh.com is asked; a restart's replay gives the same blocks and nothing is cleared twice.
 *       Published wallets: the chain refuses their link (RhWalletTaken) because each holds a Send ID, and the gate
 *       takes no visitor move while one doesn't.
 *       H1 (the pocket half, the owner's rule): the cast takes or hands back the crown of a genuine pocket diamond only,
 *       the build's Send code (as game.js forgePocket deploys it) with the called selector routed to the world's
 *       OwnershipFacet: a look-alike is refused, so is a real pocket whose owner cut acceptOwnership to their own
 *       contract, and so is one cut while the cast's move waits in the queue.
 *   Round 6 (V10, V11): the cast hands a lent pocket's crown on only for the visitor who lent it (the pocket's own
 *       OwnershipTransferred log), never for another visitor; and a pocket forged with 5965e75's exact Send code (sendy.gg's
 *       build before this deploy, lib/pocket-code.json) is lent to the cast and comes home.
 */
import { expect } from "chai";
import { artifacts, network } from "hardhat";
import { BaseWallet, Interface, Wallet, encodeBytes32String, getAddress, id, keccak256 } from "ethers";
import { createServer, type Server } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { LAB_CONTRACTS, forgeWorld, type Runner } from "../lib/forge-world.ts";
import { WORLD } from "../lib/world.ts";

process.env.FORGE_SEED_WAIT = "0";
const ROOT = path.resolve(import.meta.dirname, "..");
const load = (p: string) => import(p) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const [{ createPracticeQueue, stepSend, wireMoveHooks }, { createRh }, { createMeta }, { createGate, PUBLISHED_RECHECK_MS = 60_000 }, { readConfig }, { LOCAL_OPERATOR_INDEX }, helpers, { revertData: revertOf }, { pocketCodeOf }] = await Promise.all(
  ["../game/practice-queue.mjs", "../game/sendrh/index.mjs", "../game/meta/index.mjs", "../game/gate/index.mjs", "../game/gate/config.mjs", "../game/sendrh/chain.mjs", "../game/gate/test/helpers.mjs", "../game/sendrh/abi.mjs", "../game/gate/cast.mjs"].map(load),
);
const { jar, raw, tunnel } = helpers;
const EXTRA = ["MockSendToken", "Send", "SendFaucet", "TestMemeToken", "MockV2Factory", "MockV2Pair"];
const PUBLIC_ENV: Record<string, string | undefined> = { PUBLIC_ORIGIN: "http://play.example.test", TRUST_PROXY: undefined, PUBLIC_EMAIL: "1", PRACTICE_TX_PER_MIN: "200" };
/** SendRH.com's members, as its handles check answers (a stub of sendrh.com: "Sign in with SendRH.com" set up). */
const MEMBERS = ["bob", "bob2", "gwen", "hank", "jack"];
const isMember = (h: string) => MEMBERS.includes(h.toLowerCase()) || /^(g2m|r6m|r7m)\d+$/.test(h.toLowerCase());
/**
 * The stub's state: "up" answers, "down" answers 503, "hang" holds every answer until release(). `limit`: sendrh.com's
 * handles check takes that many requests per app in a fixed 60 s window that counts refused hits too, then answers 429
 * (JustSendIt lib/oidc.js LIMITS.handlesApp, 120); null for none.
 */
const stub: { mode: "up" | "down" | "hang"; asks: string[][]; held: (() => void)[]; limit: number | null; window: { at: number; n: number }; refused: number } = { mode: "up", asks: [], held: [], limit: null, window: { at: 0, n: 0 }, refused: 0 };
const release = () => stub.held.splice(0).forEach((go) => go());
/** The visitors' contracts (test/sendrh/HandleTakers.sol), read from the build's test artifacts. */
const taker = (name: string) => JSON.parse(readFileSync(path.join(ROOT, "artifacts", "test", "sendrh", "HandleTakers.sol", `${name}.json`), "utf8")) as { abi: any; bytecode: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
/**
 * A forwarding contract, hand-assembled: its fallback calls `target` with the same calldata, as itself, and returns or
 * reverts what the target answers (CALLDATACOPY, CALL, RETURNDATACOPY, then RETURN or REVERT).
 */
const forwarderInit = (target: string) => {
  const runtime = "366000600037" + "60006000366000600073" + target.slice(2).toLowerCase() + "5af1" + "3d600060003e" + "603357" + "3d6000fd" + "5b3d6000f3";
  return "0x60" + (runtime.length / 2).toString(16).padStart(2, "0") + "80600b6000396000f3" + runtime;
};
const SL_OPENING = 2n;
const SL_OPENED = 3n;

describe("practice server: the real queue, keeper hooks and gate on a forged world", function () {
  this.timeout(600_000);
  let rpc: (method: string, params?: unknown[]) => Promise<any>;
  let accounts: string[];
  let contracts: Record<string, { abi: any; bytecode: string }>;
  const ifaces: Record<string, Interface> = {};
  const iface = (name: string) => (ifaces[name] ??= new Interface(contracts[name].abi));
  let manifest: any;
  let D: string;
  let dir: string;
  let queue: any;
  let rh: any;
  let meta: any;
  let gate: any;
  let server: Server;
  let handlesStub: Server | undefined;
  let base: string;
  const journal: any[] = [];
  const logs: string[] = [];
  const keepEnv: Record<string, string | undefined> = {};
  let skew = 0; // the gate's clock runs this far ahead of the machine's (ms): retries and re-checks come due
  let pocketCode: Record<string, string> = {};
  let built: { world: unknown; contracts: unknown; pocketCode: Record<string, string> } | undefined; // the gate's artifacts // server.mjs gameArtifacts' pocketCode: the build's pocket diamonds' code hashes
  const queued: (() => void)[] = []; // called when the gate next puts a step in the practice queue (H1's race)

  const call = async (contract: string, fn: string, args: unknown[] = []) => {
    const r = iface(contract).decodeFunctionResult(fn, await rpc("eth_call", [{ to: D, data: iface(contract).encodeFunctionData(fn, args) }, "latest"]));
    return r.length === 1 ? r[0] : r;
  };
  /** A visitor through the tunnel, with a cookie jar (gate/test/helpers.mjs). */
  const visitor = (ip = "203.0.113.9") => {
    const j = jar();
    const go = async (method: string, p: string, body?: unknown) => j.take(await raw(base, method, p, { ...tunnel(ip), ...(j.m.size ? { cookie: j.header() } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body));
    const rpcCall = async (method: string, params: unknown[]) => (await go("POST", "/rpc", { jsonrpc: "2.0", id: 1, method, params })).json;
    return { j, go, rpc: rpcCall };
  };
  const block = async () => Number(BigInt(await rpc("eth_blockNumber")));
  const txAt = async (n: number) => (await rpc("eth_getBlockByNumber", ["0x" + n.toString(16), true])).transactions[0];

  before(async function () {
    // sendrh.com's handles check (gate/sendrh-connect.mjs): MEMBERS are taken there, so the name rule reserves them here
    handlesStub = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        const hs: string[] = JSON.parse(b || "{}").handles ?? [];
        if (stub.limit !== null) {
          if (Date.now() - stub.window.at >= 60_000) stub.window = { at: Date.now(), n: 0 };
          if (++stub.window.n > stub.limit) return void (stub.refused++, res.writeHead(429, { "content-type": "application/json" }).end(JSON.stringify({ error: "slow_down" })));
        }
        stub.asks.push(hs);
        const answer = () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ taken: hs.filter(isMember) }));
        if (stub.mode === "down") return void res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: "down" }));
        if (stub.mode === "hang") return void stub.held.push(answer);
        answer();
      });
    });
    await new Promise<void>((ok) => handlesStub!.listen(0, "127.0.0.1", ok));
    const connectDir = mkdtempSync(path.join(os.tmpdir(), "practice-server-connect-"));
    const clientFile = path.join(connectDir, "sendrh-client.json");
    writeFileSync(clientFile, JSON.stringify({ client_id: "sendy.gg", secret: "cd".repeat(32) }), { mode: 0o600 });
    chmodSync(clientFile, 0o600);
    PUBLIC_ENV.SENDRH_CLIENT_FILE = clientFile;
    PUBLIC_ENV.SENDRH_CONNECT_BASE = `http://127.0.0.1:${(handlesStub.address() as any).port}`;
    for (const [k, v] of Object.entries(PUBLIC_ENV)) {
      keepEnv[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    const conn = await network.create();
    rpc = (method, params = []) => conn.provider.request({ method, params });
    accounts = (await rpc("eth_accounts")).map((a: string) => a.toLowerCase());
    contracts = {};
    const names = new Set([...EXTRA, ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])]);
    for (const name of names) {
      const a = await artifacts.readArtifact(name);
      contracts[name] = { abi: a.abi, bytecode: a.bytecode };
    }
    pocketCode = await pocketCodeOf((name: string) => artifacts.readArtifact(name)); // as server.mjs gameArtifacts reads it
    const deployer = accounts[0];
    const mined = async (tx: Record<string, unknown>) => rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from: deployer, ...tx }])]);
    const r: Runner = {
      deployer: getAddress(deployer),
      deploy: async (_k, name, args = []) => getAddress((await mined({ data: contracts[name].bytecode + iface(name).encodeDeploy(args).slice(2) })).contractAddress),
      send: async (_k, c) => void (await mined({ to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), ...(c.value ? { value: "0x" + c.value.toString(16) } : {}) })),
      pay: async (_k, to, value) => void (await mined({ to, value: "0x" + value.toString(16) })),
      read: async (to, contract, fn, args = []) => {
        const out = iface(contract).decodeFunctionResult(fn, await rpc("eth_call", [{ to, data: iface(contract).encodeFunctionData(fn, args) }, "latest"]));
        return out.length === 1 ? out[0] : out;
      },
      iface,
      log: () => {},
    };
    // the whole world, as a fresh practice save gets it (server.mjs forgeLocalWorld)
    manifest = await forgeWorld(r, { net: "local", chainId: 31337, cast: accounts.slice(1, 8).map((a) => getAddress(a)), operator: getAddress(accounts[LOCAL_OPERATOR_INDEX]) });
    D = manifest.diamond;
    dir = mkdtempSync(path.join(os.tmpdir(), "practice-server-"));

    // --- server.mjs's wiring, piece for piece ---------------------------------------------------------------------
    const log = (...a: unknown[]) => logs.push(a.join(" "));
    // server.mjs's journal line: the entry, its block's number, time and hash (what a restart's replay checks)
    const record = async (e: any, n: string) => {
      const b = await rpc("eth_getBlockByNumber", [n, false]);
      journal.push({ ...e, n: Number(BigInt(n)), ts: Number(BigInt(b.timestamp)), h: b.hash });
    };
    queue = createPracticeQueue({ rpc, accounts: () => accounts, isVisitor: (a: string) => gate.isVisitorAccount(a), record, log });
    const world = async () => manifest;
    rh = createRh({
      artifactsDir: path.join(ROOT, "artifacts"),
      log,
      local: { dir: () => path.join(dir, "rh"), rpc, serialized: queue.serialized, sendTransaction: queue.sendTransaction, accounts: () => accounts, world },
      testnet: { stateDir: path.join(dir, "testnet"), upstream: async () => null, signedSend: async () => null, world: async () => null },
      handleGuard: (handle: string, ctx: unknown, opts: unknown) => (gate?.handleGuard ? gate.handleGuard(handle, ctx, opts) : null),
      refuseWallet: (address: string) => accounts.includes(String(address).toLowerCase()), // public mode (server.mjs)
      watchHandles: true, // public mode with the practice world (server.mjs)
      visitorOf: (req: unknown) => (gate?.visitorOf ? gate.visitorOf(req) : null), // the relay's name-rule limits (round 7, H5)
    });
    meta = createMeta({ rh, root: ROOT, autoTick: false, log });
    wireMoveHooks(queue, meta);
    gate = createGate({
      cfg: readConfig(process.env),
      port: 4872,
      index: path.join(ROOT, "game", "public", "index.html"),
      practice: {
        rpc,
        accounts: () => accounts,
        // the practice queue; a test may wait for the gate's next step to be queued (H1: a cut racing a cast move)
        serialized: (fn: () => Promise<unknown>) => {
          const step = queue.serialized(fn);
          queued.splice(0).forEach((f) => f());
          return step;
        },
        sendTransaction: queue.sendTransaction,
        fund: (a: string, wei: bigint) =>
          queue.serialized(async () => {
            const v = "0x" + (BigInt(await rpc("eth_getBalance", [a, "latest"])) + BigInt(wei)).toString(16);
            await rpc("hardhat_setBalance", [a, v]);
          }),
        world,
        saveDir: () => dir,
        saveId: () => "practice-server",
        poke: () => rh.poke("local"),
      },
      testnet: { world: async () => null, read: rpc, fresh: rpc, castMove: async () => null, readPlayer: async () => ({}), writePlayer: async () => {}, stateDir: path.join(dir, "testnet") },
      rh,
      // one object, as server.mjs gameArtifacts caches its own (the gate keys what it builds from it by the object)
      artifacts: async () => (built ??= { world: WORLD, contracts, pocketCode }),
      log,
      clock: () => Date.now() + skew,
    });
    rh.start("local");
    meta.start("local"); // the hooks have a half from here on (R14: before anything else runs)
    server = createServer(async (req, res) => {
      gate.wrap(req, res);
      try {
        if (!gate.allowed(req)) return void res.writeHead(403).end("{}");
        const url = new URL(req.url!, `http://${req.headers.host}`);
        const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
        if (await gate.handle(req, res, url, net)) return;
        if (url.pathname.startsWith("/api/rh/") && (await meta.handle(req, res, url, net))) return;
        if (url.pathname.startsWith("/api/rh/")) return void (await rh.handle(req, res, url, net));
        res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "no such route" }));
      } catch (e: any) {
        const { status, body } = gate.error(req, e);
        if (!res.headersSent) res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ ...body, ...(e.extra && status < 500 ? e.extra : {}) }));
      }
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async function () {
    release();
    await new Promise((ok) => server?.close(ok));
    if (handlesStub) await new Promise((ok) => handlesStub!.close(ok));
    await queue?.drain();
    await meta?.stopAll().catch(() => {});
    await rh?.stopAll().catch(() => {});
    if (dir) rmSync(dir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(keepEnv)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });

  /** A move the server makes for a practice account, through the queue (sendrh-connect.mjs mined, the sign-in's join). */
  async function serverMove(from: string, contract: string, fn: string, args: unknown[]) {
    const hash = await queue.serialized(() => queue.sendTransaction({ from: from.toLowerCase(), to: D, data: iface(contract).encodeFunctionData(fn, args) }));
    expect(Number(BigInt((await rpc("eth_getTransactionReceipt", [hash])).status)), `${fn} from ${from}`).to.equal(1);
    return hash;
  }
  /**
   * A visitor with a practice account and a Send ID of its own, not connected to SendRH.com (an account from before
   * 2026-12-15). The page can't make one any more (one Send ID, SendRH.com's: the first test), so the server joins it,
   * as it does for a member who signs in with SendRH.com (sendrh-connect.mjs ensureSendId).
   */
  async function member(ip: string) {
    const v = visitor(ip);
    const r = await v.go("POST", "/api/visitor", {});
    expect(r.status, r.text).to.equal(200);
    const me: string = r.json.visitor.address;
    await serverMove(me, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
    const account = await call("RhAccountsViewFacet", "rhAccountOf", [me]);
    expect(account > 0n).to.equal(true);
    return { v, me, account };
  }
  /** A sealed Toy Box of the visitor's own: the free starter, claimed through the gate. */
  async function starterBox(m: { v: any; me: string; account: bigint }) {
    const c = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: iface("SendlingFacet").encodeFunctionData("sendlingClaimStarter", []) }]);
    expect(c.result, JSON.stringify(c)).to.match(/^0x/);
    const ids = (await call("SendlingViewFacet", "sendlingIdsOf", [m.account, 1n, 100n]))[0];
    return ids.at(-1) as bigint;
  }
  /** The block box `id`'s SendlingSettled landed in, or null; and its re-arms. */
  async function settledAt(id: bigint) {
    const topic = iface("SendlingFacet").getEvent("SendlingSettled")!.topicHash;
    const logsOf = await rpc("eth_getLogs", [{ address: D, fromBlock: "0x0", toBlock: "latest", topics: [topic, "0x" + id.toString(16).padStart(64, "0")] }]);
    const info = await call("SendlingViewFacet", "sendlingInfo", [id]);
    return { block: logsOf.length ? Number(BigInt(logsOf[0].blockNumber)) : null, status: BigInt(info.status), rearms: BigInt(info.rearms), commit: Number(info.commitBlock) };
  }

  it("one Send ID, SendRH.com's: the page's own rhJoin is refused on the real diamond, whatever the name, and nothing is mined", async function () {
    const v = visitor("203.0.113.19");
    const me: string = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
    const head = await block();
    for (const name of ["", "nobodys_name", "bob"]) {
      const j = await v.rpc("eth_sendTransaction", [{ from: me, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", [name, 3, "0x"]) }]);
      expect(j.error?.data?.refusal?.name, JSON.stringify(j)).to.equal("SendIdIsSendRH");
    }
    expect(await block(), "nothing mined").to.equal(head);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [me])).to.equal(0n);
  });

  it("R15: a Toy Box opened through the gate, with 300 moves queued behind it, is settled from the operator at commit + 2", async function () {
    const m = await member("203.0.113.20");
    const box = await starterBox(m);
    const open = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: iface("SendlingFacet").encodeFunctionData("sendlingOpen", [box]) }]);
    expect(open.result, JSON.stringify(open)).to.match(/^0x/);
    const commit = Number((await rpc("eth_getTransactionReceipt", [open.result])).blockNumber);
    expect((await settledAt(box)).status).to.equal(SL_OPENING);
    // the flood: 300 moves from ten other accounts, all queued at once behind the opening
    const flood = Array.from({ length: 300 }, (_, i) => {
      const from = accounts[10 + (i % 10)];
      return queue.serialized(() => queue.sendTransaction({ from, to: from, value: "0x0", data: "0x" }));
    });
    await Promise.all(flood);
    const s = await settledAt(box);
    expect(s.block, `settled (logs: ${logs.filter((l) => /sendlings/.test(l)).join(" | ")})`).to.equal(commit + 2);
    expect([s.status, s.rearms], "its own seed: never re-armed to a forced choice").to.deep.equal([SL_OPENED, 0n]);
    expect(await block()).to.be.greaterThan(commit + 300);
    const op = accounts[LOCAL_OPERATOR_INDEX];
    expect((await txAt(commit + 1)).from.toLowerCase(), "its seed block is the operator's, not a visitor's").to.equal(op);
    expect((await txAt(commit + 2)).from.toLowerCase(), "and the settle is the operator's").to.equal(op);
    expect(journal.some((e) => e.n === commit + 2 && e.p.from.toLowerCase() === op), "the settle is journaled like any move").to.equal(true);
    expect(meta.half("local").sendlings.status().preSettled).to.be.greaterThan(0);
  });

  it("R14: inside one step that mines many transactions (PRACTICE_UPGRADE's, through stepSend) a roll opened by one of them settles at commit + 2", async function () {
    const m = await member("203.0.113.21");
    const box = await starterBox(m);
    const send = stepSend(queue);
    let commit = 0;
    await queue.serialized(async () => {
      // the step's first transaction opens a roll; 300 more follow in the same step (an upgrade's cuts and seeds)
      const h = await send({ from: m.me.toLowerCase(), to: D, data: iface("SendlingFacet").encodeFunctionData("sendlingOpen", [box]) });
      commit = Number((await rpc("eth_getTransactionReceipt", [h])).blockNumber);
      for (let i = 0; i < 300; i++) await send({ from: accounts[10 + (i % 10)], to: accounts[11], value: "0x0", data: "0x" });
    });
    const s = await settledAt(box);
    expect(s.block, "settled between the step's own transactions").to.equal(commit + 2);
    expect([s.status, s.rearms]).to.deep.equal([SL_OPENED, 0n]);
  });

  it("R14: at shutdown the queue drains with the hooks on (drain, then close the halves); closing them first would leave the roll to lapse", async function () {
    const op = accounts[LOCAL_OPERATOR_INDEX];
    /** A box opened through the gate, 300 moves queued behind it without waiting, then server.mjs's shutdown order. */
    const scenario = async (ip: string, closeFirst: boolean) => {
      const m = await member(ip);
      const box = await starterBox(m);
      const open = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: iface("SendlingFacet").encodeFunctionData("sendlingOpen", [box]) }]);
      const commit = Number((await rpc("eth_getTransactionReceipt", [open.result])).blockNumber);
      let mined = 0;
      for (let i = 0; i < 300; i++) queue.serialized(() => queue.sendTransaction({ from: accounts[10 + (i % 10)], to: accounts[13], value: "0x0", data: "0x" })).then(() => mined++);
      if (closeFirst) await meta.close("local"); // the old SIGTERM order: meta.stopAll() before the queue drained
      await queue.drain();
      expect(mined, "drain waited for every queued step").to.equal(300);
      if (closeFirst) meta.start("local");
      return { s: await settledAt(box), commit, settler: (await txAt(commit + 2)).from.toLowerCase() };
    };
    const now = await scenario("203.0.113.22", false);
    expect(now.s.block).to.equal(now.commit + 2);
    expect(now.settler).to.equal(op);
    const old = await scenario("203.0.113.23", true);
    expect(old.s.block, "the halves closed first: nobody settled it while the queue drained").to.equal(null);
    expect(old.s.status).to.equal(SL_OPENING);
    // server.mjs keeps that order: the hooks before PRACTICE_UPGRADE at boot, the drain before the halves close at SIGTERM
    const src = readFileSync(path.join(ROOT, "game", "server.mjs"), "utf8");
    const boot = src.slice(src.indexOf("await startPracticeChain();"));
    expect(boot.indexOf('meta.start("local")'), "boot: the meta half (and so the hooks) before the upgrade").to.be.within(0, boot.indexOf("await upgradePractice();"));
    const term = src.slice(src.indexOf('for (const sig of ["SIGINT", "SIGTERM"])'));
    expect(term.indexOf("await queue.drain();"), "shutdown: drained before the halves close").to.be.within(0, term.indexOf("meta.stopAll()"));
    expect(src).to.match(/createUpgrade\(\{ rpc, send: stepSend\(queue\)/, "the upgrade sends through stepSend");
    expect(src).to.match(/wireMoveHooks\(queue, meta\)/);
  });

  it("R1: a visitor's own rhLinkWallet with a consent a published key signed is refused on the real diamond (by the gate, and by the chain now that every published account holds a Send ID); their own second wallet links", async function () {
    const m = await member("203.0.113.30");
    const linkData = (consent: { wallet: string; deadline: bigint; signature: string }) => iface("RhAccountsLinkFacet").encodeFunctionData("rhLinkWallet", [consent]);
    const now = Number(BigInt((await rpc("eth_getBlockByNumber", ["latest", false])).timestamp));
    const deadline = BigInt(now + 3600);
    const domain = { name: "SendRH", version: "1", chainId: "31337", verifyingContract: D };
    const types = {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }],
    };
    /** The consent `wallet` signs (through the chain's eth_signTypedData_v4: Hardhat holds the published keys, as anyone may). */
    const signedBy = async (wallet: string) => {
      const nonce = await call("RhAccountsViewFacet", "rhConsentNonce", [getAddress(wallet)]);
      const message = { account: m.account.toString(), wallet: getAddress(wallet), nonce: nonce.toString(), deadline: deadline.toString() };
      const signature = await rpc("eth_signTypedData_v4", [wallet, JSON.stringify({ domain, types, primaryType: "RhLink", message })]);
      return { wallet: getAddress(wallet), deadline, signature };
    };
    for (const [who, i] of [["cast member 1", 1], ["the deployer", 0], ["the operator", LOCAL_OPERATOR_INDEX]] as [string, number][]) {
      const consent = await signedBy(accounts[i]);
      // on 5965e75 the chain itself took a cast wallet's (rhLinkWallet's own checks passed for the visitor's Send ID).
      // Now every published account holds a Send ID of its own from @send's setup (decision 1(b), game/published.mjs:
      // the visitor's own join above went through the gate, which set it up first), so the chain refuses it too
      const onChain = await rpc("eth_estimateGas", [{ from: m.me, to: D, data: linkData(consent) }]).then(
        () => "would link",
        (e: any) => iface("RhAccountsLinkFacet").parseError(revertOf(e) ?? "0x")?.name ?? `refused: ${e?.message}`,
      );
      expect(onChain, who).to.equal("RhWalletTaken");
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: linkData(consent) }]);
      expect(r.error?.data?.refusal?.name, `${who}: ${JSON.stringify(r)}`).to.equal("PublishedKey");
      expect(await call("RhAccountsViewFacet", "rhAccountOf", [accounts[i]]), `${who} is no one's here`).to.not.equal(m.account);
    }
    // the visitor's own second wallet: their second practice account (another browser, which signs only for itself)
    const w = visitor("198.51.100.30");
    const second: string = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
    const nonce = await call("RhAccountsViewFacet", "rhConsentNonce", [getAddress(second)]);
    const message = { account: m.account.toString(), wallet: getAddress(second), nonce: nonce.toString(), deadline: deadline.toString() };
    const sig = (await w.rpc("eth_signTypedData_v4", [second, JSON.stringify({ domain, types, primaryType: "RhLink", message })])).result;
    const ok = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: linkData({ wallet: getAddress(second), deadline, signature: sig }) }]);
    expect(ok.result, JSON.stringify(ok)).to.match(/^0x/);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [second])).to.equal(m.account);
    // ...or a wallet of theirs off this chain
    const outside = Wallet.createRandom();
    const osig = await outside.signTypedData({ ...domain, chainId: 31337 }, { RhLink: types.RhLink }, { account: m.account, wallet: outside.address, nonce: 0n, deadline });
    const ok2 = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: linkData({ wallet: outside.address, deadline, signature: osig }) }]);
    expect(ok2.result, JSON.stringify(ok2)).to.match(/^0x/);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [outside.address])).to.equal(m.account);
  });

  it("R1: the email account's link doors refuse a game wallet and a consent its published key signed; the account's own wallet links", async function () {
    const v = visitor("203.0.113.40");
    const reg = await v.go("POST", "/api/rh/auth/register", { email: "eve@example.test", username: "eve_r1", password: "a long password", adult: true, terms: true });
    expect(reg.status, reg.text).to.equal(200);
    const account = BigInt(reg.json.account);
    const cast = accounts[1];
    expect((await v.go("GET", `/api/rh/account/link?wallet=${cast}`)).status).to.equal(403);
    const own = Wallet.createRandom();
    const td = (await v.go("GET", `/api/rh/account/link?wallet=${own.address}`)).json;
    const castMsg = { ...td.message, wallet: getAddress(cast) };
    const castSig = await rpc("eth_signTypedData_v4", [cast, JSON.stringify({ domain: td.domain, types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], ...td.types }, primaryType: "RhLink", message: castMsg })]);
    let r = await v.go("POST", "/api/rh/account/link", { wallet: cast, deadline: td.message.deadline, signature: castSig });
    expect(r.status, r.text).to.equal(403);
    expect((await v.go("POST", "/api/rh/account/offer", { wallet: cast })).status).to.equal(403);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [cast])).to.not.equal(account);
    r = await v.go("POST", "/api/rh/account/link", { wallet: own.address, deadline: td.message.deadline, signature: await own.signTypedData(td.domain, td.types, td.message) });
    expect(r.status, r.text).to.equal(200);
    await rpc("eth_getTransactionReceipt", [r.json.hash]);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [own.address])).to.equal(account);
  });
  /** The RhLink consent `wallet` signs for Send ID `account` (eth_signTypedData_v4: Hardhat holds the published keys, as anyone may). */
  async function consentOf(account: bigint, wallet: string, deadline: bigint) {
    const nonce = await call("RhAccountsViewFacet", "rhConsentNonce", [getAddress(wallet)]);
    const types = {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }],
    };
    const message = { account: account.toString(), wallet: getAddress(wallet), nonce: nonce.toString(), deadline: deadline.toString() };
    const signature = await rpc("eth_signTypedData_v4", [wallet, JSON.stringify({ domain: { name: "SendRH", version: "1", chainId: "31337", verifyingContract: D }, types, primaryType: "RhLink", message })]);
    return { wallet: getAddress(wallet), deadline, signature };
  }
  const later = async () => BigInt(Number(BigInt((await rpc("eth_getBlockByNumber", ["latest", false])).timestamp)) + 3600);

  /** A consent `w` (a key of its own, off this chain) signs for Send ID `account`. */
  const ownConsent = async (w: BaseWallet, account: bigint) => { // a Wallet, or Wallet.createRandom()'s HDNodeWallet
    const deadline = await later();
    const signature = await w.signTypedData({ name: "SendRH", version: "1", chainId: 31337, verifyingContract: D }, { RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] }, { account, wallet: w.address, nonce: 0n, deadline });
    return { wallet: w.address, deadline, signature };
  };
  const stripPadding = (data: string) => data.slice(0, data.length - 62); // the 65-byte signature's 31 bytes of padding

  it("round 4 (T1/T6), its premise proven (U11): a consent whose signature's padding is dropped links on the real diamond when sent raw, and the gate refuses the same bytes as non-canonical before anything is mined", async function () {
    const m = await member("203.0.113.31");
    const linkData = (c: unknown) => iface("RhAccountsLinkFacet").encodeFunctionData("rhLinkWallet", [c]);
    // a wallet of the visitor's own, off this chain: a consent the chain accepts
    const own = Wallet.createRandom();
    const stripped = stripPadding(linkData(await ownConsent(own, m.account)));
    expect((stripped.length - 2) / 2).to.equal(229);
    const head = await block();
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: stripped }]);
    expect(r.error?.data?.refusal?.name, JSON.stringify(r)).to.equal("NonCanonical");
    expect(r.error.message).to.match(/^rhLinkWallet: its calldata isn't the standard ABI encoding/);
    expect(await block(), "nothing mined").to.equal(head);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [own.address])).to.equal(0n);
    // the very same bytes sent raw, past the gate: Solidity's decoder never asks for the padding, and the wallet links
    const raw = await rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from: m.me, to: D, data: stripped }])]);
    expect(Number(BigInt(raw.status)), "the stripped encoding runs on the diamond").to.equal(1);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [own.address])).to.equal(m.account);
    // a published key's consent, stripped: the gate refuses it the same way; the chain would refuse it too (RhWalletTaken)
    const cast1 = accounts[1];
    const castStripped = stripPadding(linkData(await consentOf(m.account, cast1, await later())));
    const r2 = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: castStripped }]);
    expect(r2.error?.data?.refusal?.name, JSON.stringify(r2)).to.equal("NonCanonical");
    const onChain = await rpc("eth_estimateGas", [{ from: m.me, to: D, data: castStripped }]).then(
      () => "would link",
      (e: any) => iface("RhAccountsLinkFacet").parseError(revertOf(e) ?? "0x")?.name ?? `refused: ${e?.message}`,
    );
    expect(onChain).to.equal("RhWalletTaken");
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [cast1])).to.not.equal(m.account);
  });

  it("round 4 (T2/T6), tightened (U11): a forwarder linking a published wallet with that wallet's own consent is refused by the chain itself, RhWalletTaken (every published account holds a Send ID)", async function () {
    const m = await member("203.0.113.53");
    const dep = await m.v.rpc("eth_sendTransaction", [{ from: m.me, data: forwarderInit(D) }]);
    const F: string = (await rpc("eth_getTransactionReceipt", [dep.result])).contractAddress;
    const j = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: F, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]) }]);
    expect(j.result, JSON.stringify(j)).to.match(/^0x/);
    const V = await call("RhAccountsViewFacet", "rhAccountOf", [F]);
    const cast2 = accounts[2];
    const held = await call("RhAccountsViewFacet", "rhAccountOf", [cast2]);
    expect(held > 0n, "the premise: the published account holds a Send ID of its own").to.equal(true);
    const head = await block();
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: F, data: iface("RhAccountsLinkFacet").encodeFunctionData("rhLinkWallet", [await consentOf(V, cast2, await later())]) }]);
    expect(iface("RhAccountsLinkFacet").parseError(r.error?.data?.data ?? "0x")?.name, JSON.stringify(r)).to.equal("RhWalletTaken");
    expect(await block(), "nothing mined").to.equal(head);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [cast2])).to.equal(held);
  });

  it("round 6 ((d) self-healing; V6, V9), round 7 (S3): a published account found with no Send ID gets one of its own through the queue before the next move is taken, with an admin code the owner adds while the invite gate is on; refused only while the accounts module is paused (an ERROR and @send's bell); goes through again within one check, with no restart and no snapshot revert", async function () {
    const m = await member("203.0.113.57");
    // signed in (an email account of theirs), so the cast takes their asks
    const reg = await m.v.go("POST", "/api/rh/auth/register", { email: "d57@example.test", username: "d_world57", password: "a long password", adult: true, terms: true });
    expect(reg.status, reg.text).to.equal(200);
    const k = accounts[15];
    const raw = async (from: string, contract: string, fn: string, args: unknown[]) => {
      const rc = await rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from, to: D, data: iface(contract).encodeFunctionData(fn, args) }])]);
      expect(Number(BigInt(rc.status)), fn).to.equal(1);
    };
    /** Machine-side (Hardhat signs for the published key): a fresh wallet joins #15's Send ID, becomes primary, and the
     *  published wallet leaves: #15 holds no Send ID, as on a world whose published step never ran. */
    const free15 = async (before: () => Promise<void> = async () => {}) => {
      const S = await call("RhAccountsViewFacet", "rhAccountOf", [k]);
      expect(S > 0n).to.equal(true);
      const R = Wallet.createRandom().address.toLowerCase();
      await rpc("hardhat_setBalance", [R, "0xde0b6b3a7640000"]);
      await rpc("hardhat_impersonateAccount", [R]);
      await raw(k, "RhAccountsLinkFacet", "rhLinkOffer", [getAddress(R)]);
      await raw(R, "RhAccountsLinkFacet", "rhLinkAccept", [S]);
      await raw(k, "RhAccountsLinkFacet", "rhSetPrimary", [getAddress(R)]);
      await before(); // the owner's lever first, so the walker's own heal (it hears the unlink) meets it too
      await raw(k, "RhAccountsLinkFacet", "rhUnlinkWallet", [getAddress(k)]); // open while paused (no pause check)
      expect(await call("RhAccountsViewFacet", "rhAccountOf", [k])).to.equal(0n);
      return S;
    };
    const L = iface("RhAccountsLinkFacet");
    const linkable = async () => rpc("eth_estimateGas", [{ from: m.me, to: D, data: L.encodeFunctionData("rhLinkWallet", [await consentOf(m.account, k, await later())]) }]).then(() => "would link", (e: any) => iface("RhAccountsLinkFacet").parseError(revertOf(e) ?? "0x")?.name ?? "refused");
    // 1. the invite gate on (the owner's): the heal's join has the owner add one admin code in the same turn, and goes
    const S = await free15(() => raw(accounts[0], "RhAccountsAdminFacet", "rhSetInviteGate", [true]));
    skew += PUBLISHED_RECHECK_MS + 1; // past the gate's last "every published account holds one"
    const ok = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: m.me, value: "0x0" }]);
    expect(ok.result, JSON.stringify(ok)).to.match(/^0x/);
    const own = await call("RhAccountsViewFacet", "rhAccountOf", [k]);
    expect(own > S, "a new Send ID of its own").to.equal(true);
    const acc = await call("RhAccountsViewFacet", "rhAccount", [own]);
    expect([...acc.wallets].map((w: string) => w.toLowerCase())).to.deep.equal([k]);
    expect(Number(acc.flags) & 16, "the house's").to.equal(16);
    expect(acc.adminInvite, "joined with the owner's admin code").to.equal(true);
    expect(logs.some((l) => /the invite gate is on: the diamond's owner added 1 admin code \(rhInviteAdminBatch\) for published account #15/.test(l)), logs.join("\n")).to.equal(true);
    expect(logs.some((l) => /practice: self-heal: published account #15 \(0x[0-9a-fA-F]{40}\) had no Send ID; it holds Send ID #\d+ of its own now/.test(l)), logs.join("\n")).to.equal(true);
    expect(await linkable(), "the chain refuses the link it would have taken").to.equal("RhWalletTaken");
    await raw(accounts[0], "RhAccountsAdminFacet", "rhSetInviteGate", [false]);
    // 2. the accounts module paused (the owner's): no join can go, so moves are refused, with an ERROR and @send's bell
    await free15(() => raw(accounts[0], "AdminFacet", "adminSetPaused", [encodeBytes32String("sendrh.accounts"), true]));
    skew += PUBLISHED_RECHECK_MS + 1;
    const head = await block();
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: m.me, value: "0x0" }]);
    expect(r.error?.data?.refusal?.name, JSON.stringify(r)).to.equal("WorldSetup");
    const c = await m.v.rpc("eth_sendTransaction", [{ from: getAddress(accounts[1]), to: D, data: iface("RhCommunityFacet").encodeFunctionData("rhCommunityJoin", [1n]) }]);
    expect(c.error?.data?.refusal?.name, JSON.stringify(c)).to.equal("WorldSetup");
    expect(await block(), "nothing mined").to.equal(head);
    for (let i = 0; i < 100 && !logs.some((l) => /^ERROR: practice: the accounts module \(sendrh\.accounts\) is paused/.test(l)); i++) await new Promise((done) => setTimeout(done, 20));
    expect(logs.some((l) => /^ERROR: practice: the accounts module \(sendrh\.accounts\) is paused, so a published account with no Send ID can't be given one/.test(l)), logs.join("\n")).to.equal(true);
    const sendId = Number(await call("RhAccountsViewFacet", "rhAccountByHandle", ["send"]));
    expect(rh.net("local").bell.list(sendId).items.some((n: any) => /the accounts module is paused/.test(n.text)), "@send's bell rings").to.equal(true);
    expect(logs.some((l) => /WARNING: practice: published account #15 holds no Send ID: visitor moves wait while the server joins it/.test(l)), logs.join("\n")).to.equal(true);
    // 3. unpaused: the very next move heals first and goes through, in the same check: no restart, no PRACTICE_UPGRADE
    await raw(accounts[0], "AdminFacet", "adminSetPaused", [encodeBytes32String("sendrh.accounts"), false]);
    const ok2 = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: m.me, value: "0x0" }]);
    expect(ok2.result, JSON.stringify(ok2)).to.match(/^0x/);
    expect(await call("RhAccountsViewFacet", "rhAccountOf", [k]) > own, "#15's Send ID of its own again").to.equal(true);
    // the cast move goes again too
    const c2 = await m.v.rpc("eth_sendTransaction", [{ from: getAddress(accounts[1]), to: D, data: iface("RhCommunityFacet").encodeFunctionData("rhCommunityJoin", [1n]) }]);
    expect(c2.error?.data?.refusal?.name, JSON.stringify(c2)).to.not.equal("WorldSetup");
    expect(await linkable()).to.equal("RhWalletTaken");
  });

  // --- round 5: the names a Send ID takes, judged after the fact (gate/handle-watch.mjs) ---------------------------
  const CLEAR = id("rhAdminClearHandles(uint256[],bytes32[])").slice(0, 10);
  /**
   * The log walker reads up to the head, then one pass of the name check (null on a server without it). A poke joins
   * the walker's pass in flight, which may have read the head before the last move was mined (its own 1.5 s loop, or
   * the gate's poke after an earlier move): so poke until the walker's cursor has passed the head.
   */
  const walked = async () => {
    const head = await block();
    const ix = rh.net("local").indexer;
    for (let i = 0; i < 50 && !(Number(ix.cursor() ?? -1) >= head); i++) await ix.poke();
    expect(Number(ix.cursor() ?? -1), "the log walker reached the head").to.be.at.least(head);
  };
  const reconcile = async () => {
    await walked();
    return gate.handleWatch ? await gate.handleWatch.pass() : null;
  };
  /** Every name waiting is judged (sendrh.com up, retry times passed): each test starts with nothing pending. */
  const settleAll = async () => {
    stub.mode = "up";
    skew += 11 * 60_000;
    for (let i = 0; i < 20; i++) if (!(await reconcile())?.seen) return;
  };
  const handleOf = async (n: bigint) => String((await call("RhAccountsViewFacet", "rhAccount", [n])).handle);
  /** A handle's on-chain key (RhAccountsRules.parseHandle), as the handle log keeps it. */
  const keyOf = (h: string) => "0x" + Buffer.from(h.toLowerCase(), "utf8").toString("hex").padEnd(64, "0");
  const holder = (h: string) => call("RhAccountsViewFacet", "rhAccountByHandle", [h]);
  const accountOf = (a: string) => call("RhAccountsViewFacet", "rhAccountOf", [a]) as Promise<bigint>;
  /** One of test/sendrh/HandleTakers.sol's contracts, deployed by the visitor through the gate (a deploy: no `to`). */
  const deployVia = async (m: { v: any; me: string }, name: string, args: unknown[]) => {
    const t = taker(name);
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, data: t.bytecode + new Interface(t.abi).encodeDeploy(args).slice(2) }]);
    expect(r.result, `${name}: ${JSON.stringify(r)}`).to.match(/^0x[0-9a-f]{64}$/);
    return (await rpc("eth_getTransactionReceipt", [r.result])).contractAddress as string;
  };

  it("round 5 (G2, U1, U2): a constructor-only rhJoin contract with no payable receive takes a member's name; the operator's own clear takes it back (the name free, no ETH to the contract); a forwarder's re-take is taken back again; the replay gives the same blocks; nothing is cleared twice", async function () {
    await settleAll();
    const m = await member("203.0.113.50");
    const m2 = await member("203.0.113.71"); // before the snapshot: its play money isn't journaled in this harness
    const op = accounts[LOCAL_OPERATOR_INDEX];
    const snapshot = await rpc("evm_snapshot");
    const from = await block();
    // 1. @bob, a SendRH.com member's, taken in a constructor: nothing before a move reads a deploy's inner calls
    const C = await deployVia(m, "G2Joiner", [D, "bob"]);
    const V = await accountOf(C);
    expect(V > 0n, "the contract holds a Send ID").to.equal(true);
    const r1 = await reconcile();
    expect(await holder("bob"), "the name is still taken").to.equal(0n);
    expect(await handleOf(V), "no name now: the game shows Send ID #n, nothing a visitor can take first").to.equal("");
    expect(r1?.cleared).to.equal(1);
    const clears = journal.filter((e) => e.n > from && String(e.p.data ?? "").startsWith(CLEAR));
    expect(clears.map((e) => [e.n, e.p.from.toLowerCase(), e.p.to.toLowerCase(), e.ok]), "one clear, the operator's own, to the diamond, a block of its own").to.deep.equal([[from + 2, op, D.toLowerCase(), true]]);
    // nothing sent to or as the contract, no ETH to anyone
    expect(BigInt(await rpc("eth_getBalance", [C, "latest"]))).to.equal(0n);
    const since = () => journal.filter((e) => e.n > from);
    expect(since().some((e) => [e.p.to, e.p.from].some((a) => String(a ?? "").toLowerCase() === C.toLowerCase()))).to.equal(false);
    expect(since().every((e) => !e.p.value || BigInt(e.p.value) === 0n), "no ETH in any move since").to.equal(true);
    expect(logs.some((l) => l.startsWith(`practice: cleared @bob from Send ID #${V}: a SendRH.com member's name`)), logs.join("\n")).to.equal(true);
    expect(rh.net("local").bell.list(Number(V)).items.some((x: any) => /^Your @bob was taken back/.test(x.text))).to.equal(true);
    // 2. a forwarder (payable fallback) takes @bob2, takes it again after the clear; a name no member has stays (another
    // visitor's: round 6 charges each visitor 3 names taken back a day, and this one has had one)
    const dep = await m2.v.rpc("eth_sendTransaction", [{ from: m2.me, data: forwarderInit(D) }]);
    const F: string = (await rpc("eth_getTransactionReceipt", [dep.result])).contractAddress;
    const viaF = async (fn: string, args: unknown[]) => {
      const r = await m2.v.rpc("eth_sendTransaction", [{ from: m2.me, to: F, data: iface("RhAccountsFacet").encodeFunctionData(fn, args) }]);
      expect(r.result, `${fn}: ${JSON.stringify(r)}`).to.match(/^0x[0-9a-f]{64}$/);
    };
    await viaF("rhJoin", ["bob2", 3, "0x"]);
    const W = await accountOf(F);
    expect((await reconcile())?.cleared).to.equal(1);
    expect(await holder("bob2")).to.equal(0n);
    await viaF("rhSetHandle", ["BOB2"]);
    expect((await reconcile())?.cleared, "taken again: taken back again").to.equal(1);
    expect(await handleOf(W)).to.equal("");
    await viaF("rhSetHandle", ["carol_fwd"]);
    expect((await reconcile())?.cleared ?? 0).to.equal(0);
    expect(await handleOf(W), "not a member's: kept").to.equal("carol_fwd");
    // 3. a stop just after a clear landed, before its row was written: read again, nothing is sent twice
    const H = rh.net("local").handles;
    expect(H.row(Number(V)).state).to.equal("done");
    rh.net("local").db.prepare("UPDATE handle_watch SET state = 'pending', outcome = NULL WHERE account = ?").run(Number(V));
    const head = await block();
    expect((await reconcile())?.cleared ?? 0).to.equal(0);
    expect(await block(), "nothing sent").to.equal(head);
    expect(H.row(Number(V)).outcome).to.equal("kept: no name now");
    // 4. every block since the snapshot is in the journal; a restart replays it (server.mjs startChain's loop, inside
    // one step of the queue so nothing else mines): the same blocks, hash for hash
    const to = await block();
    expect(since().map((e) => e.n)).to.deep.equal(Array.from({ length: to - from }, (_, i) => from + 1 + i));
    const state = async () => [await accountOf(C), await handleOf(V), await holder("bob"), await handleOf(W), await holder("bob2"), (await rpc("eth_getBlockByNumber", ["latest", false])).hash];
    const want = await state();
    const divergences = await queue.serialized(async () => {
      const replay = since();
      expect(await rpc("evm_revert", [snapshot])).to.equal(true);
      let d = 0;
      for (const e of replay) {
        const now = await rpc("eth_getBlockByNumber", ["latest", false]);
        if (e.ts > Number(BigInt(now.timestamp))) await rpc("evm_setNextBlockTimestamp", [e.ts]);
        if (e.k === "tx") {
          try {
            const sender = String(e.p?.from ?? "").toLowerCase();
            if (sender && !accounts.includes(sender)) await rpc("hardhat_impersonateAccount", [sender]);
            const hash = await rpc("eth_sendTransaction", [e.p]);
            if (e.c) {
              const r = await rpc("eth_getTransactionReceipt", [hash]);
              if (String(r?.contractAddress).toLowerCase() !== e.c.toLowerCase()) d++;
            }
            if (!e.ok) d++;
          } catch {
            if (e.ok) d++;
          }
        }
        const after = await rpc("eth_getBlockByNumber", ["latest", false]);
        if (Number(BigInt(after.number)) !== e.n || (e.h && after.hash !== e.h)) d++;
      }
      return d;
    });
    expect(divergences, "saved blocks replayed differently").to.equal(0);
    expect(await state()).to.deep.equal(want);
    const end = await block();
    await reconcile();
    expect(await block(), "after the replay every name is judged: nothing sent").to.equal(end);
  });

  it("round 5 (G2): a move mined while the log walker is mid-pass is not lost: the walker's next pass records its name and the name check takes it back", async function () {
    await settleAll();
    const m = await member("203.0.113.59");
    const n = rh.net("local");
    // hold the walker inside a pass: a listener on the same walk (game/meta's hook) that waits on the first log it sees
    let release: () => void = () => {};
    const held = new Promise<void>((ok) => (release = ok));
    let holding = false;
    const off = n.listen(async () => {
      if (!holding) return;
      holding = false;
      await held;
    });
    try {
      holding = true;
      // a move that gives the walker a log to read (a name nobody has): the gate's poke after it starts a pass, held there
      const r0 = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["walker_busy"]) }]);
      expect(r0.result, JSON.stringify(r0)).to.match(/^0x/);
      for (let i = 0; i < 500 && holding; i++) await new Promise((ok) => setTimeout(ok, 10));
      expect(holding, "the walker is held mid-pass").to.equal(false);
      // round 7 (H4): the gate records its own moves' names from their receipts as it sends them, walker or no walker
      expect(n.handles.row(Number(m.account))?.key, "the gate's own move is recorded as it is sent").to.equal(keyOf("walker_busy"));
      // meanwhile @bob is taken in a constructor by a move the gate didn't send (only the walker sees it): mined while
      // the held pass, which read the head before it, is still in flight
      const t = taker("G2Joiner");
      const dep = await rpc("eth_sendTransaction", [{ from: accounts[0], data: t.bytecode + new Interface(t.abi).encodeDeploy([D, "bob"]).slice(2) }]);
      const V = await accountOf((await rpc("eth_getTransactionReceipt", [dep])).contractAddress);
      setTimeout(release, 50);
      await n.indexer.poke(); // joins the held pass too (what a single poke did before: castclient's 13/15 run)
      expect(n.handles.row(Number(V)), "not recorded by the pass that read the head before the move").to.equal(null);
      expect((await gate.handleWatch.pass()).cleared ?? 0, "so a name check now has nothing of it to judge").to.equal(0);
      expect(await holder("bob")).to.equal(V);
      // nothing lost: the walker's next pass records it, and the name check after it takes the name back
      expect((await reconcile())?.cleared).to.equal(1);
      expect(await holder("bob")).to.equal(0n);
      expect(await handleOf(V)).to.equal("");
    } finally {
      off();
      release();
    }
  });

  it("round 5 (U3, U9): a factory names 30 Send IDs in one move; that move is one block, sendrh.com is asked once, at most 16 names a pass are taken back in one transaction, and a hanging sendrh.com holds no one's move", async function () {
    await settleAll();
    const m = await member("203.0.113.51");
    const other = await member("203.0.113.52");
    const fac = await deployVia(m, "G2Factory", [D]);
    const FI = new Interface(taker("G2Factory").abi);
    for (let i = 0; i < 3; i++) {
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: fac, data: FI.encodeFunctionData("spawn", [10]) }]);
      expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    }
    await settleAll(); // thirty children, each a Send ID with no name
    const names = Array.from({ length: 30 }, (_, i) => `g2m${i}`);
    const before = await block();
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: fac, data: FI.encodeFunctionData("nameAll", [names]) }]);
    expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    expect(await block(), "the move is one block: nothing else ran in its step").to.equal(before + 1);
    const set = iface("RhAccountsFacet").getEvent("RhHandleSet")!.topicHash;
    const ids = (await rpc("eth_getTransactionReceipt", [r.result])).logs.filter((l: any) => l.address.toLowerCase() === D.toLowerCase() && l.topics[0] === set).map((l: any) => BigInt(l.topics[1]));
    expect(ids.length, "thirty Send IDs named in one move").to.equal(30);
    // sendrh.com hangs while the pass asks it: another visitor's move goes through meanwhile (the ask is outside the queue)
    stub.mode = "hang";
    stub.asks.length = 0;
    const pass1 = reconcile();
    for (let i = 0; i < 500 && !stub.held.length; i++) await new Promise((ok) => setTimeout(ok, 20));
    expect(stub.held.length, `the pass is asking (the server's last words: ${logs.slice(-2).join(" | ")})`).to.equal(1);
    const meanwhile = await other.v.rpc("eth_sendTransaction", [{ from: other.me, to: other.me, value: "0x0" }]);
    expect(meanwhile.result, JSON.stringify(meanwhile)).to.match(/^0x/);
    const mid = await block();
    expect(mid, "only that move was mined while sendrh.com was asked").to.equal(before + 2);
    stub.mode = "up";
    release();
    const p1 = await pass1;
    expect(stub.asks.map((a) => a.length), "one question for the thirty names").to.deep.equal([30]);
    expect([p1?.cleared, p1?.later]).to.deep.equal([16, 14]);
    expect(await block(), "one transaction for the sixteen").to.equal(mid + 1);
    expect((await reconcile())?.cleared).to.equal(14);
    expect(await block()).to.equal(mid + 2);
    expect((await reconcile())?.seen).to.equal(0);
    for (const n of ids) expect(await handleOf(n)).to.equal("");
    for (const h of names) expect(await holder(h)).to.equal(0n);
    const op = accounts[LOCAL_OPERATOR_INDEX];
    const clears = journal.filter((e) => e.n > before && String(e.p.data ?? "").startsWith(CLEAR));
    expect(clears.map((e) => [e.p.from.toLowerCase(), e.ok])).to.deep.equal([[op, true], [op, true]]);
  });

  it("rounds 5 and 6 (U3, V1): the name clears' daily budget is a backstop: its last fifth still clears Send IDs not cleared earlier today, the owner is told loudly when it runs low, and past it the names wait (nothing sent) until there is room", async function () {
    await settleAll();
    const m = await member("203.0.113.58");
    const V = await accountOf(await deployVia(m, "G2Joiner", [D, "bob"]));
    const n = rh.net("local");
    const day = new Date().toISOString().slice(0, 10);
    const used = n.db.prepare("SELECT count FROM operator_usage WHERE what = 'handle-clear' AND day = ?").get(day)?.count ?? 0;
    const setUsed = (count: number) => n.db.prepare("INSERT INTO operator_usage (what, day, count, gas) VALUES ('handle-clear', ?, ?, '0') ON CONFLICT(what, day) DO UPDATE SET count = excluded.count").run(day, count);
    const { max, reserve } = n.purse.status().handleClears;
    const sendId = await holder("send");
    const alarms = () => n.bell.list(Number(sendId)).items.filter((x: any) => /budget of @handle clears/.test(x.text)).length;
    try {
      // the whole budget used: nothing sent, an ERROR and @send's bell
      setUsed(max);
      const head = await block();
      const p = await reconcile();
      expect(p?.waiting, JSON.stringify(p)).to.equal(1);
      expect(await block(), "nothing sent past the budget").to.equal(head);
      expect(await handleOf(V)).to.equal("bob");
      expect(logs.some((l) => /^ERROR: practice: today's whole budget of name clears is used up/.test(l)), logs.slice(-3).join("\n")).to.equal(true);
      expect(alarms(), "@send's bell rang").to.be.at.least(1);
      // only the reserve left: a Send ID not cleared earlier today is still cleared from it, and the owner is told
      setUsed(max - reserve);
      skew += 11 * 60_000;
      const q = await reconcile();
      expect(q?.cleared, JSON.stringify(q)).to.equal(1);
      expect(await handleOf(V)).to.equal("");
      expect(n.purse.status().handleClears.count).to.equal(max - reserve + 1);
      expect(logs.some((l) => /^ERROR: practice: the general part of today's budget of name clears is used up/.test(l))).to.equal(true);
      expect(alarms(), "@send's bell rang for the reserve too").to.be.at.least(2);
    } finally {
      setUsed(used);
    }
  });

  it("round 5 (U8): a member who plays from two browsers keeps their own @handle, set from either one (the SendRH.com link is on the second browser's practice account)", async function () {
    await settleAll();
    const m = await member("203.0.113.54"); // browser 1
    const w = visitor("198.51.100.54"); // browser 2
    const second: string = (await w.go("POST", "/api/visitor", {})).json.visitor.address;
    // browser 2's practice account joins browser 1's Send ID with its own consent (the game signs only for it)
    const deadline = await later();
    const nonce = await call("RhAccountsViewFacet", "rhConsentNonce", [getAddress(second)]);
    const td = {
      domain: { name: "SendRH", version: "1", chainId: "31337", verifyingContract: D },
      types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }], RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
      primaryType: "RhLink",
      message: { account: m.account.toString(), wallet: getAddress(second), nonce: nonce.toString(), deadline: deadline.toString() },
    };
    const sig = (await w.rpc("eth_signTypedData_v4", [second, JSON.stringify(td)])).result;
    const l = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: D, data: iface("RhAccountsLinkFacet").encodeFunctionData("rhLinkWallet", [{ wallet: getAddress(second), deadline, signature: sig }]) }]);
    expect(l.result, JSON.stringify(l)).to.match(/^0x/);
    expect(await accountOf(second)).to.equal(m.account);
    // browser 2 signed in with SendRH.com as gwen (what the callback stores: visitors.sendrhLink)
    const vs = gate.visitors();
    vs.sendrhLink(vs.byAddress(second), { sub: "sub-gwen", username: "gwen", send_no: 77 }, "tag", { keep: true });
    const rename = (who: any, from: string, h: string) => who.rpc("eth_sendTransaction", [{ from, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", [h]) }]);
    // a connected account's @handle is SendRH.com's: the page can't change it, the server sets it from there (2026-12-15)
    const r2 = await rename(w, second, "Gwen");
    expect(r2.error?.data?.refusal?.name, JSON.stringify(r2)).to.equal("SendIdIsSendRH");
    expect(await handleOf(m.account), "nothing set").to.equal("");
    await serverMove(second, "RhAccountsFacet", "rhSetHandle", ["Gwen"]);
    await reconcile();
    expect(await handleOf(m.account), "the member's own, set from the linked browser: kept").to.equal("Gwen");
    // from browser 1, whose own practice account has no link: the Send ID's link counts, before the move and after it
    const r1 = await rename(m.v, m.me, "GWEN");
    expect(r1.result, JSON.stringify(r1)).to.match(/^0x/);
    await reconcile();
    expect(await handleOf(m.account), "the member's own, set from the other browser: kept").to.equal("GWEN");
    // checked before the move (the Send ID's link counts there too), so kept without asking again (round 6, V5)
    expect(rh.net("local").handles.row(Number(m.account)).outcome).to.match(/^kept: (the member's own|checked before the move)$/);
  });

  it("round 5 (U9): sendrh.com down when names are judged: nothing is cleared, they wait and are asked again; then a positive answer takes the member's back and a negative one keeps the other", async function () {
    await settleAll();
    const m = await member("203.0.113.55");
    stub.mode = "down"; // from before the moves: names set inside contracts, asked only after
    const V1 = await accountOf(await deployVia(m, "G2Joiner", [D, "hank"])); // a member's
    // nobody's, through a forwarder that takes ETH (round 4's check paid such a contract's gas and cleared it on an outage)
    const dep = await m.v.rpc("eth_sendTransaction", [{ from: m.me, data: forwarderInit(D) }]);
    const F: string = (await rpc("eth_getTransactionReceipt", [dep.result])).contractAddress;
    const j = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: F, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["ivy_free", 3, "0x"]) }]);
    expect(j.result, JSON.stringify(j)).to.match(/^0x/);
    const V2 = await accountOf(F);
    const head = await block();
    stub.asks.length = 0;
    const p = await reconcile();
    expect(await handleOf(V2), "an outage clears no honest name").to.equal("ivy_free");
    expect(await handleOf(V1), "nor a member's: only a positive answer does").to.equal("hank");
    expect(p?.waiting).to.equal(2);
    expect(await block(), "nothing sent").to.equal(head);
    const H = rh.net("local").handles;
    expect([H.row(Number(V1)).state, H.row(Number(V1)).tries]).to.deep.equal(["pending", 1]);
    // back up: not before its retry time
    stub.mode = "up";
    expect((await reconcile())?.seen).to.equal(0);
    expect(await handleOf(V1)).to.equal("hank");
    skew += 31_000;
    const q = await reconcile();
    expect(stub.asks.at(-1), "asked again").to.have.members(["hank", "ivy_free"]);
    expect([q?.cleared, q?.kept]).to.deep.equal([1, 1]);
    expect(await handleOf(V1)).to.equal("");
    expect(await handleOf(V2), "a negative answer keeps it").to.equal("ivy_free");
    expect(H.row(Number(V2)).outcome).to.equal("kept: not a member's");
  });

  /** A visitor signed in with an email Send ID (what the cast acts for), and their practice account. */
  const emailVisitor = async (ip: string, name: string) => {
    const v = visitor(ip);
    const me: string = (await v.go("POST", "/api/visitor", {})).json.visitor.address;
    const reg = await v.go("POST", "/api/rh/auth/register", { email: `${name}@example.test`, username: name, password: "a long password", adult: true, terms: true });
    expect(reg.status, reg.text).to.equal(200);
    return { v, me };
  };
  const CROWN = new Interface(["function acceptOwnership()", "function transferOwnership(address)", "function owner() view returns (address)", "function pendingOwner() view returns (address)", "function diamondCut((address,uint8,bytes4[])[],address,bytes)"]);
  const pocketRead = async (P: string, fn: string) => CROWN.decodeFunctionResult(fn, await rpc("eth_call", [{ to: P, data: CROWN.encodeFunctionData(fn, []) }, "latest"]))[0] as string;
  /** A pocket diamond forged as game.js forgePocket forges one: the build's Send, the world's core facets and DiamondInit, one deploy. */
  const forgePocket = async (m: { v: any; me: string }, creationCode: string = contracts.Send.bytecode) => {
    const cuts = WORLD.core.facets.map((name) => {
      const sels: string[] = [];
      iface(name).forEachFunction((f) => void sels.push(f.selector));
      return [manifest.contracts[name], 0, sels];
    });
    const init = manifest.contracts[WORLD.core.init.contract];
    const data = creationCode + iface("Send").encodeDeploy([cuts, [getAddress(m.me), init, iface(WORLD.core.init.contract).encodeFunctionData(WORLD.core.init.function)]]).slice(2);
    const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, data }]);
    expect(r.result, `the forge: ${JSON.stringify(r)}`).to.match(/^0x[0-9a-f]{64}$/);
    return getAddress((await rpc("eth_getTransactionReceipt", [r.result])).contractAddress);
  };

  // H1 of the e099c46 check (the owner's rule): the cast takes or hands back the crown of a genuine pocket diamond only.
  it("round 5 (H1): the cast refuses a visitor's look-alike pocket diamond (its facetAddress answers the world's OwnershipFacet); a name it takes in the visitor's own move is still taken back", async function () {
    await settleAll();
    const m = await emailVisitor("203.0.113.56", "h1_visitor");
    const X = await deployVia(m, "G2FakePocket", [D, manifest.contracts.OwnershipFacet, "jack"]);
    const head = await block();
    const r = await m.v.rpc("eth_sendTransaction", [{ from: getAddress(accounts[1]), to: X, data: new Interface(taker("G2FakePocket").abi).encodeFunctionData("acceptOwnership", []) }]);
    // 43f828f: the guard asked X's facetAddress(owner()) only, took X for a pocket diamond, and the cast ran X's code
    expect(r.error?.message ?? "", `the cast guard refused it: ${JSON.stringify(r)}`).to.match(/isn't one of the game's contracts: the cast only plays the Send world and the pocket diamonds the game forges/);
    expect(await block(), "nothing mined").to.equal(head);
    expect(await accountOf(X), "X's code never ran as a cast move").to.equal(0n);
    // the same door, opened by the visitor's own move: the name rule after the fact still takes the name back (G2)
    const own = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: X, data: new Interface(taker("G2FakePocket").abi).encodeFunctionData("acceptOwnership", []) }]);
    expect(own.result, JSON.stringify(own)).to.match(/^0x[0-9a-f]{64}$/);
    const V = await accountOf(X);
    expect(V > 0n).to.equal(true);
    await reconcile();
    expect(await holder("jack"), "the name is still taken back").to.equal(0n);
    expect(await handleOf(V)).to.equal("");
  });

  it("round 5 (H1): a pocket diamond forged as the page forges it: the cast takes and hands back its crown; once its owner cuts acceptOwnership to their own contract the cast refuses, and a cut landing while the move waits in the queue is refused there", async function () {
    await settleAll();
    // the harness's pocketCode is server.mjs's: the build's pocket code hashes, served with the artifacts to the gate
    expect(readFileSync(path.join(ROOT, "game", "server.mjs"), "utf8")).to.match(/artifactCache = \{ world, contracts, pocketCode: await pocketCodeOf\(\(name\) => artifacts\.readArtifact\(name\)\) \};/);
    expect(Object.keys(pocketCode)).to.deep.equal(["Send", "ImmutableSend"]);
    const m = await emailVisitor("203.0.113.57", "h1_forger");
    const cast1 = getAddress(accounts[1]);
    const P = await forgePocket(m);
    expect((await pocketRead(P, "owner")).toLowerCase()).to.equal(m.me.toLowerCase());
    const own = async (data: string) => {
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: P, data }]);
      expect(r.result, JSON.stringify(r)).to.match(/^0x[0-9a-f]{64}$/);
    };
    const asCast = (data: string) => m.v.rpc("eth_sendTransaction", [{ from: cast1, to: P, data }]);
    const accept = CROWN.encodeFunctionData("acceptOwnership", []);
    // the genuine pocket: lent to the cast and handed back (crown.js's "Lend the crown to Sendy" and back)
    await own(CROWN.encodeFunctionData("transferOwnership", [cast1]));
    const a = await asCast(accept);
    expect(a.result, `the cast takes a genuine pocket's crown: ${JSON.stringify(a)}`).to.match(/^0x[0-9a-f]{64}$/);
    expect(await pocketRead(P, "owner")).to.equal(cast1);
    const back = await asCast(CROWN.encodeFunctionData("transferOwnership", [getAddress(m.me)]));
    expect(back.result, JSON.stringify(back)).to.match(/^0x[0-9a-f]{64}$/);
    await own(accept);
    expect((await pocketRead(P, "owner")).toLowerCase()).to.equal(m.me.toLowerCase());
    // its owner cuts acceptOwnership to a contract of their own, then nominates the cast again
    const X = getAddress(await deployVia(m, "G2FakePocket", [D, manifest.contracts.OwnershipFacet, "jack"]));
    const cut = (facet: string) => CROWN.encodeFunctionData("diamondCut", [[[facet, 1, [accept.slice(0, 10)]]], getAddress("0x" + "00".repeat(20)), "0x"]);
    await own(cut(X));
    await own(CROWN.encodeFunctionData("transferOwnership", [cast1]));
    const head = await block();
    const refused = await asCast(accept);
    expect(refused.error?.message ?? "", JSON.stringify(refused)).to.match(new RegExp(`only through the world's own OwnershipFacet, and this pocket's acceptOwnership runs the contract at ${X.toLowerCase()} \\(its owner cut it there\\)`));
    expect(await block(), "nothing mined").to.equal(head);
    expect((await pocketRead(P, "owner")).toLowerCase(), "the crown stays the visitor's").to.equal(m.me.toLowerCase());
    // cut back to the world's OwnershipFacet: the cast takes it again...
    await own(cut(getAddress(manifest.contracts.OwnershipFacet)));
    // ...unless the owner's cut lands while the cast's move waits for its turn in the queue: the move passed check() and
    // its estimate, then the step reads the pocket again and sends nothing
    let open!: () => void;
    const held = new Promise<void>((go) => (open = go));
    const hold = queue.serialized(async () => {
      await held;
      await stepSend(queue)({ from: m.me.toLowerCase(), to: P, data: cut(X) });
    });
    const waiting = new Promise<void>((go) => queued.push(go));
    const nonce = async () => Number(BigInt(await rpc("eth_getTransactionCount", [cast1, "latest"])));
    const castNonce = await nonce();
    const late = asCast(accept);
    await waiting; // the cast's move is checked, estimated, and queued behind the held step
    open();
    await hold;
    const r = await late;
    expect(r.error?.message ?? "", JSON.stringify(r)).to.match(new RegExp(`this pocket's acceptOwnership runs the contract at ${X.toLowerCase()} \\(its owner cut it there while the move waited to be sent: nothing was sent\\)`));
    expect(await nonce(), "the cast sent nothing").to.equal(castNonce);
    expect((await pocketRead(P, "pendingOwner")).toLowerCase(), "the owner's cut was mined; the cast's move was not").to.equal(cast1.toLowerCase());
    expect((await pocketRead(P, "owner")).toLowerCase()).to.equal(m.me.toLowerCase());
    expect(await accountOf(P), "X's code never ran in the pocket as a cast move").to.equal(0n);
  });

  // --- round 6: who a name taken back is charged to, sendrh.com's quota, and names the game checked before the move ----
  /** A forwarder of the visitor's (its fallback forwards any call to the diamond, as itself), and a move through it. */
  const forwarderOf = async (m: { v: any; me: string }) => {
    const dep = await m.v.rpc("eth_sendTransaction", [{ from: m.me, data: forwarderInit(D) }]);
    expect(dep.result, JSON.stringify(dep)).to.match(/^0x[0-9a-f]{64}$/);
    const F: string = (await rpc("eth_getTransactionReceipt", [dep.result])).contractAddress;
    const via = (fn: string, args: unknown[]) => m.v.rpc("eth_sendTransaction", [{ from: m.me, to: F, data: iface("RhAccountsFacet").encodeFunctionData(fn, args) }]);
    return { F, via };
  };
  const visitorId = (address: string) => gate.visitors().byAddress(address).id as number;
  /** A batch of `count` JSON-RPC eth_sendTransaction rhSetHandle(<prefix><n>) from `m`, as a script would send. */
  const floodOf = (m: { me: string }, prefix: string, from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ jsonrpc: "2.0", id: from + i, method: "eth_sendTransaction", params: [{ from: m.me, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", [`${prefix}${from + i}`]) }] }));

  it("round 6 (V1): a visitor whose moves keep taking a member's name back is refused until 00:00 UTC once 3 of their names are taken back; another visitor's squat is still cleared meanwhile", async function () {
    await settleAll();
    const a = await member("203.0.113.61");
    const b = await member("203.0.113.62");
    const A = await forwarderOf(a);
    let r = await A.via("rhJoin", ["r6m1", 3, "0x"]);
    expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    const FA = await accountOf(A.F);
    expect((await reconcile())?.cleared, "taken back once").to.equal(1);
    for (const n of [2, 3]) {
      r = await A.via("rhSetHandle", ["R6M1"]);
      expect(r.result, `re-take ${n}: ${JSON.stringify(r)}`).to.match(/^0x/);
      expect((await reconcile())?.cleared, `taken back ${n} times`).to.equal(1);
    }
    // the next re-take, and any other move of theirs: refused in words, nothing mined
    const head = await block();
    r = await A.via("rhSetHandle", ["r6m1"]);
    expect(r.error?.data?.refusal?.name, JSON.stringify(r)).to.equal("NamesTakenBack");
    expect(r.error.message).to.match(/^Your moves on the practice world wait until 00:00 UTC: 3 @handles your moves set were taken back today because they belong to SendRH.com members/);
    expect((await a.v.rpc("eth_sendTransaction", [{ from: a.me, to: a.me, value: "0x0" }])).error?.data?.refusal?.name, "any move of theirs").to.equal("NamesTakenBack");
    expect(await block(), "nothing mined").to.equal(head);
    expect(await handleOf(FA)).to.equal("");
    expect(rh.net("local").handles.clearsOf(visitorId(a.me))).to.equal(3);
    // another visitor's squat is still taken back
    const B = await forwarderOf(b);
    expect((await B.via("rhJoin", ["r6m2", 3, "0x"])).result).to.match(/^0x/);
    const FB = await accountOf(B.F);
    expect((await reconcile())?.cleared).to.equal(1);
    expect(await handleOf(FB)).to.equal("");
    expect(await holder("r6m2")).to.equal(0n);
  });

  it("rounds 6 and 7 (V1, H2): past a network's 10 names taken back today, only its visitors whose moves had one taken back wait until 00:00 UTC, and no new practice account is made from it; an honest visitor there plays on, and so does a moderator", async function () {
    await settleAll();
    const ip = "198.51.100.72";
    const FI = new Interface(taker("G2Factory").abi);
    // every visitor here is made before the network fills up (after, no new practice account is)
    const honest = await member(ip);
    const p = await member(ip);
    const mod = await member(ip);
    const ks = [await member(ip), await member(ip)];
    // p and mod each have one member's name taken back: their own allowance (3 a day) is far off
    for (const [who, name] of [[p, "r7m20"], [mod, "r7m21"]] as const) {
      const F = await forwarderOf(who);
      expect((await F.via("rhJoin", [name, 3, "0x"])).result).to.match(/^0x/);
      expect((await reconcile())?.cleared).to.equal(1);
    }
    // two visitors there whose factories' 5 children take members' names in one move: the network passes 10
    for (const [k, m] of ks.entries()) {
      const fac = await deployVia(m, "G2Factory", [D]);
      expect((await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: fac, data: FI.encodeFunctionData("spawn", [5]) }])).result).to.match(/^0x/);
      const names = Array.from({ length: 5 }, (_, i) => `r7m${22 + 5 * k + i}`);
      expect((await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: fac, data: FI.encodeFunctionData("nameAll", [names]) }])).result).to.match(/^0x/);
      expect((await reconcile())?.cleared).to.equal(5);
    }
    const move = (m: { v: any; me: string }) => m.v.rpc("eth_sendTransaction", [{ from: m.me, to: m.me, value: "0x0" }]);
    // the honest visitor on that network (nothing of theirs taken back) plays on
    const h = await move(honest);
    expect(h.result, `the honest visitor's move: ${JSON.stringify(h)}`).to.match(/^0x[0-9a-f]{64}$/);
    // p (one taken back) waits for the network's reason; a factory's owner for their own
    let r = await move(p);
    expect(r.error?.data?.refusal?.name, JSON.stringify(r)).to.equal("NamesTakenBack");
    expect(r.error.message).to.match(/^Your moves on the practice world wait until 00:00 UTC: 12 @handles set from your network today belong to SendRH.com members \(one of them from your moves\)/);
    r = await move(ks[0]);
    expect(r.error?.message ?? "", JSON.stringify(r)).to.match(/^Your moves on the practice world wait until 00:00 UTC: 5 @handles your moves set were taken back today/);
    // no new practice account from that network; another network's is made
    const fresh = await visitor(ip).go("POST", "/api/visitor", {});
    expect([fresh.status, fresh.json?.error], fresh.text).to.deep.equal([429, "No new practice accounts from your network until 00:00 UTC: names set from it today belong to SendRH.com members, and a member's @handle is theirs on the game too."]);
    expect((await visitor("198.51.100.73").go("POST", "/api/visitor", {})).status).to.equal(200);
    // a moderator is never held: mod waits as p does, until the owner names them a moderator
    expect((await move(mod)).error?.data?.refusal?.name).to.equal("NamesTakenBack");
    const setMod = async (on: boolean) => {
      const rc = await rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from: accounts[0], to: D, data: iface("RhAccountsAdminFacet").encodeFunctionData("rhSetModerator", [getAddress(mod.me), on]) }])]);
      expect(Number(BigInt(rc.status))).to.equal(1);
    };
    await setMod(true);
    try {
      skew += 61_000; // the gate reads who is a moderator at most once a minute
      const ok = await move(mod);
      expect(ok.result, `the moderator's move: ${JSON.stringify(ok)}`).to.match(/^0x[0-9a-f]{64}$/);
    } finally {
      await setMod(false);
      skew += 61_000;
    }
  });

  it("round 6 (V2): a flood of fresh names checked before moves can't use up sendrh.com's 120 checks a minute: the name check after the fact still judges a squat while it runs; a real 429 makes the squat wait, never cleared blind", async function () {
    await settleAll();
    const sq = await member("203.0.113.64");
    const S = await forwarderOf(sq);
    expect((await S.via("rhJoin", ["r6m3", 3, "0x"])).result).to.match(/^0x/);
    const FS = await accountOf(S.F);
    await walked(); // recorded, not judged yet
    const attacker = await member("203.0.113.65");
    stub.limit = 120;
    stub.window = { at: Date.now(), n: 0 };
    stub.refused = 0;
    try {
      for (const at of [0, 100]) await attacker.v.go("POST", "/rpc", floodOf(attacker, "flood", at, 100));
      const p = await reconcile();
      expect(await holder("r6m3"), "the name is still taken").to.equal(0n);
      expect(p?.cleared).to.equal(1);
      expect(stub.refused, "sendrh.com never had to refuse the game").to.equal(0);
      expect(stub.window.n, "the game kept under sendrh.com's 120 a minute").to.be.below(120);
      // sendrh.com answering 429 anyway (another reason): the squat waits, and is cleared once it answers again
      const S2 = await forwarderOf(sq);
      expect((await S2.via("rhJoin", ["r6m8", 3, "0x"])).result).to.match(/^0x/);
      const F2 = await accountOf(S2.F);
      stub.limit = 0;
      const q = await reconcile();
      expect([q?.waiting, await handleOf(F2)], JSON.stringify(q)).to.deep.equal([1, "r6m8"]);
      stub.limit = null;
      skew += 31_000;
      expect((await reconcile())?.cleared).to.equal(1);
      expect(await handleOf(F2)).to.equal("");
    } finally {
      stub.limit = null;
    }
    expect(await handleOf(FS)).to.equal("");
  });

  it("round 6 (V5, C1): a name the game checked before the move is never taken back later, even once someone registers it on sendrh.com and the game's cached answer is gone", async function () {
    await settleAll();
    const p = await member("203.0.113.66");
    const r = await p.v.rpc("eth_sendTransaction", [{ from: p.me, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["coolname6"]) }]);
    expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    expect(await handleOf(p.account)).to.equal("coolname6");
    // the attacker floods fresh names checked before moves (5,100: the game's answer cache is cleared at 5,000)...
    const attacker = await member("203.0.113.67");
    for (let at = 0; at < 5100; at += 100) await attacker.v.go("POST", "/rpc", floodOf(attacker, "wipe", at, 100));
    // ...and registers the honest player's new name on sendrh.com (open sign-up)
    MEMBERS.push("coolname6");
    try {
      await reconcile();
      expect(await handleOf(p.account), "the honest player keeps the name the game accepted").to.equal("coolname6");
      expect(rh.net("local").handles.row(Number(p.account)).outcome).to.equal("kept: checked before the move");
    } finally {
      MEMBERS.pop();
    }
  });

  it("round 6 (V3): a Send ID that renames between the name check's read and its clear is skipped by the contract, and nothing says it was taken back (no 'cleared' line, no bell)", async function () {
    await settleAll();
    const m = await member("203.0.113.68");
    const F = await forwarderOf(m);
    expect((await F.via("rhJoin", ["r6m4", 3, "0x"])).result).to.match(/^0x/);
    const V = await accountOf(F.F);
    await walked();
    stub.mode = "hang";
    const pass = gate.handleWatch.pass();
    for (let i = 0; i < 500 && !stub.held.length; i++) await new Promise((ok) => setTimeout(ok, 10));
    expect(stub.held.length, "the pass read the name and is asking").to.equal(1);
    // the Send ID renames meanwhile, a move of its own, mined at once
    expect((await F.via("rhSetHandle", ["zzz_free6"])).result).to.match(/^0x/);
    stub.mode = "up";
    release();
    const p = await pass;
    expect(logs.some((l) => l.startsWith(`practice: cleared @r6m4 from Send ID #${V}`)), "no 'cleared' line for a clear that didn't happen").to.equal(false);
    expect(rh.net("local").bell.list(Number(V)).items.some((x: any) => /taken back/.test(x.text)), "no bell").to.equal(false);
    expect([p?.renamed, p?.cleared ?? 0], JSON.stringify(p)).to.deep.equal([1, 0]);
    expect(await handleOf(V)).to.equal("zzz_free6");
    await reconcile(); // the new name is judged on its own: kept
    expect(await handleOf(V)).to.equal("zzz_free6");
  });

  it("round 6 (V4): a house Send ID's or a moderator's holding a member's name is logged loudly, and nothing is sent", async function () {
    await settleAll();
    const raw = async (from: string, contract: string, fn: string, args: unknown[]) => {
      const rc = await rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from, to: D, data: iface(contract).encodeFunctionData(fn, args) }])]);
      expect(Number(BigInt(rc.status)), fn).to.equal(1);
    };
    const cast3 = accounts[3];
    const C3 = await accountOf(cast3);
    const was = await handleOf(C3);
    const m = await member("203.0.113.69");
    // machine-side (Hardhat signs for the published key; the owner, the server's key here, names the moderator)
    await raw(cast3, "RhAccountsFacet", "rhSetHandle", ["r6m5"]);
    await raw(accounts[0], "RhAccountsAdminFacet", "rhSetModerator", [getAddress(m.me), true]);
    await raw(m.me, "RhAccountsFacet", "rhSetHandle", ["r6m6"]);
    try {
      const head = await block();
      const p = await reconcile();
      expect([p?.house, p?.protected], JSON.stringify(p)).to.deep.equal([1, 1]);
      expect(await block(), "nothing sent").to.equal(head);
      expect([await handleOf(C3), await handleOf(m.account)]).to.deep.equal(["r6m5", "r6m6"]);
      expect(logs.some((l) => l.startsWith(`WARNING: practice: house Send ID #${C3} `) && l.includes("@r6m5")), logs.slice(-4).join("\n")).to.equal(true);
      expect(logs.some((l) => l.startsWith(`WARNING: practice: Send ID #${m.account} holds @r6m6`))).to.equal(true);
    } finally {
      await raw(cast3, "RhAccountsFacet", "rhSetHandle", [was || "PaperHands"]);
      await raw(accounts[0], "RhAccountsAdminFacet", "rhSetModerator", [getAddress(m.me), false]);
    }
  });

  it("round 6 (V2 (e)): names sendrh.com leaves unanswered past 15 minutes: a WARNING and @send's bell", async function () {
    await settleAll();
    const m = await member("203.0.113.70");
    const F = await forwarderOf(m);
    expect((await F.via("rhJoin", ["r6m7", 3, "0x"])).result).to.match(/^0x/);
    const V = await accountOf(F.F);
    stub.mode = "down";
    try {
      expect((await reconcile())?.waiting).to.equal(1);
      skew += 16 * 60_000;
      expect((await reconcile())?.waiting).to.equal(1);
      expect(logs.some((l) => /^WARNING: practice: names set on the chain have waited \d+ minutes for SendRH.com's answer/.test(l)), logs.slice(-3).join("\n")).to.equal(true);
      const sendId = await holder("send");
      expect(rh.net("local").bell.list(Number(sendId)).items.some((x: any) => /have waited \d+ minutes for SendRH.com/.test(x.text)), "@send's bell").to.equal(true);
    } finally {
      stub.mode = "up";
    }
    skew += 11 * 60_000;
    expect((await reconcile())?.cleared).to.equal(1);
    expect(await handleOf(V)).to.equal("");
  });

  // V10 of the 27fd58f check: "back to you" was whoever asked while the cast held a lent pocket's crown
  it("round 6 (V10): while the cast holds a visitor's lent pocket, another visitor can't have it handed to them or passed on; the lender brings it home", async function () {
    await settleAll();
    const a = await emailVisitor("203.0.113.58", "v10_lender");
    const b = await emailVisitor("203.0.113.59", "v10_other");
    const cast1 = getAddress(accounts[1]);
    const P = await forgePocket(a);
    const own = async (m: { v: any; me: string }, data: string) => {
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: P, data }]);
      expect(r.result, JSON.stringify(r)).to.match(/^0x[0-9a-f]{64}$/);
    };
    const asCast = (m: { v: any }, data: string) => m.v.rpc("eth_sendTransaction", [{ from: cast1, to: P, data }]);
    await own(a, CROWN.encodeFunctionData("transferOwnership", [cast1]));
    const lent = await asCast(a, CROWN.encodeFunctionData("acceptOwnership", []));
    expect(lent.result, JSON.stringify(lent)).to.match(/^0x[0-9a-f]{64}$/);
    expect(await pocketRead(P, "owner")).to.equal(cast1);
    // the other visitor, signed in with a Send ID of their own, asks the cast to name them heir (27fd58f signed it)
    for (const heir of [getAddress(b.me), getAddress(accounts[3])]) {
      const r = await asCast(b, CROWN.encodeFunctionData("transferOwnership", [heir]));
      expect(r.error?.message ?? "", JSON.stringify(r)).to.match(new RegExp(`only for the visitor who lent it to the cast \\(${a.me.toLowerCase()}\\)`));
    }
    expect(await pocketRead(P, "pendingOwner"), "nobody was named").to.equal(getAddress("0x" + "00".repeat(20)));
    // the lender asks: the crown comes home
    const back = await asCast(a, CROWN.encodeFunctionData("transferOwnership", [getAddress(a.me)]));
    expect(back.result, JSON.stringify(back)).to.match(/^0x[0-9a-f]{64}$/);
    await own(a, CROWN.encodeFunctionData("acceptOwnership", []));
    expect((await pocketRead(P, "owner")).toLowerCase()).to.equal(a.me.toLowerCase());
  });

  // V11 of the 27fd58f check: a pocket sendy.gg's old build forged keeps the cast door by the record, not by luck
  it("round 6 (V11): a pocket forged with 5965e75's own Send code (sendy.gg's build before this deploy) is lent to the cast and comes home: lib/pocket-code.json seeds the save", async function () {
    await settleAll();
    const fx = JSON.parse(readFileSync(path.join(ROOT, "game", "gate", "test", "fixtures", "pocket-5965e75.json"), "utf8"));
    const record = JSON.parse(readFileSync(path.join(ROOT, "lib", "pocket-code.json"), "utf8"));
    const old = record.builds.find((x: any) => x.commit.startsWith("5965e75"));
    const m = await emailVisitor("203.0.113.60", "v11_forger");
    const cast1 = getAddress(accounts[1]);
    const P = await forgePocket(m, fx.contracts.Send.bytecode);
    const code = keccak256(await rpc("eth_getCode", [P, "latest"]));
    expect(code, "the pocket runs exactly 5965e75's Send").to.equal(old.code.Send);
    // on the default profile the test build's Send code differs, so only the record keeps the door; on the production
    // profile (the gate's, and sendy.gg's) this build compiles Send to 5965e75's code exactly, and the record names it too
    if (code === pocketCode.Send) console.log("      V11: this profile compiles Send to 5965e75's code; the record names it as well");
    const own = async (data: string) => {
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: P, data }]);
      expect(r.result, JSON.stringify(r)).to.match(/^0x[0-9a-f]{64}$/);
    };
    const asCast = (data: string) => m.v.rpc("eth_sendTransaction", [{ from: cast1, to: P, data }]);
    await own(CROWN.encodeFunctionData("transferOwnership", [cast1]));
    const lent = await asCast(CROWN.encodeFunctionData("acceptOwnership", []));
    expect(lent.result, `the cast takes the old pocket's crown: ${JSON.stringify(lent)}`).to.match(/^0x[0-9a-f]{64}$/);
    const back = await asCast(CROWN.encodeFunctionData("transferOwnership", [getAddress(m.me)]));
    expect(back.result, `and hands it back: ${JSON.stringify(back)}`).to.match(/^0x[0-9a-f]{64}$/);
    await own(CROWN.encodeFunctionData("acceptOwnership", []));
    expect((await pocketRead(P, "owner")).toLowerCase()).to.equal(m.me.toLowerCase());
    const saved = JSON.parse(readFileSync(path.join(dir, "visitors", "pocket-code.json"), "utf8")).hashes;
    expect(saved[old.code.Send]?.from, "the save's pocket-code.json is seeded with the record").to.equal("lib/pocket-code.json: 5965e75");
    expect(saved[old.code.ImmutableSend]?.from).to.equal("lib/pocket-code.json: 5965e75");
  });

  // --- round 7: a row's place in line, names still waiting counted, an older build's window, who a clear is charged to --
  const FACTORY = () => new Interface(taker("G2Factory").abi);
  /** A factory of the visitor's with `n` children (each a Send ID with no name), made through the gate. */
  const factoryOf = async (m: { v: any; me: string }, n: number) => {
    const FI = FACTORY();
    const fac = await deployVia(m, "G2Factory", [D]);
    for (let left = n; left > 0; left -= 10) {
      const r = await m.v.rpc("eth_sendTransaction", [{ from: m.me, to: fac, data: FI.encodeFunctionData("spawn", [Math.min(10, left)]) }]);
      expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    }
    const child = async (i: number) => accountOf(FI.decodeFunctionResult("children", await rpc("eth_call", [{ to: fac, data: FI.encodeFunctionData("children", [i]) }, "latest"]))[0]);
    const nameAll = (who: { v: any; me: string }, names: string[]) => who.v.rpc("eth_sendTransaction", [{ from: who.me, to: fac, data: FI.encodeFunctionData("nameAll", [names]) }]);
    return { fac, child, nameAll };
  };
  const anyMove = (m: { v: any; me: string }) => m.v.rpc("eth_sendTransaction", [{ from: m.me, to: m.me, value: "0x0" }]);

  it("round 7 (H1, H4): a squat behind 50 junk names that its factory re-sets on every move is read and taken back in the first pass each time; past 3 a day the factory's owner waits until 00:00 UTC", async function () {
    await settleAll();
    const a = await member("198.51.100.74");
    const f = await factoryOf(a, 51);
    await settleAll(); // 51 children, none named yet
    const S = await f.child(50);
    // 50 junk names (51 names in one move is about 10.5M gas, under the practice world's 12M): 1d0363a read 50 rows a pass, in block order
    const junk = Array.from({ length: 50 }, (_, i) => `r7junk${i}`);
    for (let round = 1; round <= 3; round++) {
      const r = await f.nameAll(a, [...junk, "r7m1"]); // the squat last, behind the junk, every time
      expect(r.result, `round ${round}: ${JSON.stringify(r)}`).to.match(/^0x/);
      expect(await handleOf(S)).to.equal("r7m1");
      const p = await reconcile();
      expect([p?.seen, p?.cleared], `round ${round}: ${JSON.stringify(p)}`).to.deep.equal([51, 1]);
      expect(await handleOf(S), `round ${round}: the squat is taken back in the first pass`).to.equal("");
    }
    const r4 = await f.nameAll(a, [...junk, "r7m1"]);
    expect(r4.error?.message ?? "", JSON.stringify(r4)).to.match(/^Your moves on the practice world wait until 00:00 UTC: 3 @handles your moves set were taken back today/);
  });

  it("round 7 (H4): names still waiting to be judged count against the visitor's allowance, again inside each move's turn: of three moves sent at once, each naming three members' names, one is mined; a visitor whose names are kept plays on once they are judged", async function () {
    await settleAll();
    const b = await member("198.51.100.75");
    const c = await member("198.51.100.80");
    const fb = await factoryOf(b, 3);
    const fc = await factoryOf(c, 3);
    await settleAll();
    const FI = FACTORY();
    const head = await block();
    const batch = [0, 1, 2].map((k) => ({ jsonrpc: "2.0", id: 1 + k, method: "eth_sendTransaction", params: [{ from: b.me, to: fb.fac, data: FI.encodeFunctionData("nameAll", [[0, 1, 2].map((i) => `r7m${40 + 3 * k + i}`)]) }] }));
    const out = (await b.v.go("POST", "/rpc", batch)).json as any[];
    expect(out.filter((x) => x.result).length, `one of the three is mined: ${JSON.stringify(out)}`).to.equal(1);
    expect(await block()).to.equal(head + 1);
    for (const x of out.filter((x) => !x.result)) {
      expect(x.error?.data?.refusal?.name, JSON.stringify(x)).to.equal("NamesTakenBack");
      expect(x.error.message).to.match(/^Your moves on the practice world wait a moment: 3 @handles your moves set are being checked with SendRH.com first \(0 taken back today/);
    }
    // any move of theirs waits for the judgement; then for 00:00 UTC, with 3 taken back
    expect((await anyMove(b)).error?.data?.refusal?.name).to.equal("NamesTakenBack");
    expect((await reconcile())?.cleared).to.equal(3);
    expect((await anyMove(b)).error?.message ?? "").to.match(/^Your moves on the practice world wait until 00:00 UTC: 3 @handles your moves set were taken back today/);
    // three names nobody has: a moment's wait, then the visitor plays on
    expect((await fc.nameAll(c, ["r7free1", "r7free2", "r7free3"])).result).to.match(/^0x/);
    expect((await anyMove(c)).error?.message ?? "").to.match(/wait a moment: 3 @handles your moves set are being checked/);
    expect((await reconcile())?.kept).to.equal(3);
    expect((await anyMove(c)).result, "judged and kept: the visitor plays on").to.match(/^0x[0-9a-f]{64}$/);
  });

  it("round 7 (H6): another visitor's contract that renames its own Send IDs during an honest visitor's move: the names are taken back and charged to no one, so the honest visitor plays on; the same names set by the contract's owner are theirs", async function () {
    await settleAll();
    const att = await member("198.51.100.76");
    const hon = await member("198.51.100.77");
    const f = await factoryOf(att, 4);
    await settleAll();
    // nameAll is anyone's to call (think of a token whose transfer renames the attacker's Send IDs)
    const r = await f.nameAll(hon, ["r7m60", "r7m61", "r7m62"]);
    expect(r.result, JSON.stringify(r)).to.match(/^0x/);
    expect((await anyMove(hon)).result, "none of those Send IDs is the honest visitor's: nothing of theirs waits").to.match(/^0x/);
    expect((await reconcile())?.cleared).to.equal(3);
    const H = rh.net("local").handles;
    expect([H.clearsOf(visitorId(hon.me)), H.clearsOf(visitorId(att.me))]).to.deep.equal([0, 0]);
    const lines = logs.filter((l) => /^practice: the clear of @r7m6[012] from Send ID #\d+ is charged to no visitor \(global budget only\): visitor #\d+'s move set it, on a Send ID their moves didn't found$/.test(l));
    expect(lines.length, logs.slice(-6).join("\n")).to.equal(3);
    expect((await anyMove(hon)).result, "the honest visitor plays on").to.match(/^0x[0-9a-f]{64}$/);
    // the factory's owner naming its own children: charged to them
    expect((await f.nameAll(att, ["r7m63"])).result).to.match(/^0x/);
    expect((await reconcile())?.cleared).to.equal(1);
    expect(H.clearsOf(visitorId(att.me))).to.equal(1);
  });

  it("round 7 (H3, H7): the upgrade's mark lets the next build read a window a rolled-back older build walked; a top-level rhSetHandle there counts as checked before the move (kept, charged to no one), a forwarder's name is judged as usual", async function () {
    await settleAll();
    const m = await member("198.51.100.78");
    const b = await member("198.51.100.79");
    const F = await forwarderOf(b);
    expect((await F.via("rhJoin", ["", 3, "0x"])).result).to.match(/^0x/);
    const FB = await accountOf(F.F);
    await settleAll();
    const n = rh.net("local");
    const ix = n.indexer;
    const TOPIC = id("RhHandleSet(uint256,bytes32,bytes32)");
    const walkedOf = () => JSON.parse(n.db.meta.get("walked:local") ?? "{}");
    await ix.stop();
    try {
      // a save upgraded from a build before the handle log's mark (5965e75): the upgrade's hook marks it at the saved cursor
      const w = walkedOf();
      delete w[TOPIC];
      n.db.meta.set("walked:local", JSON.stringify(w));
      expect(n.markHandles?.(), "the upgrade's hook sets the mark").to.equal(true);
      expect(walkedOf()[TOPIC]).to.equal(Number(ix.cursor()));
      // the switch rolls back: the older build's own gate checked and sent these (this build has no note of them)...
      const raw = async (from: string, to: string, data: string) => {
        const rc = await rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from, to, data }])]);
        expect(Number(BigInt(rc.status))).to.equal(1);
      };
      await raw(m.me, D, iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["r7m70"])); // a top-level call
      await raw(b.me, F.F, iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["r7m71"])); // a forwarder's
      // ...and walks past them, without the mark
      n.db.meta.set("cursor:local", String(await block()));
    } finally {
      ix.start();
    }
    await ix.poke(); // this build again: the window is read for RhHandleSet alone
    const H = n.handles;
    expect([H.row(Number(m.account))?.late, H.row(Number(FB))?.late], "both names read again, late").to.deep.equal([1, 1]);
    await reconcile();
    expect(await handleOf(m.account), "the older build's checked name stays").to.equal("r7m70");
    expect(H.row(Number(m.account)).outcome).to.equal("kept: checked before the move (an older build's)");
    expect(await handleOf(FB), "the forwarder's is judged as usual: taken back").to.equal("");
    expect([H.clearsOf(visitorId(m.me)), H.clearsOf(visitorId(b.me))]).to.deep.equal([0, 1]);
  });
});
