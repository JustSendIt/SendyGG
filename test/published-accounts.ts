/**
 * The owner's decision 1(b), round 4: on the public game every practice-chain account from Hardhat's published test
 * mnemonic holds a Send ID of its own, so no path a visitor can take links one into theirs (RhWalletTaken, on-chain).
 * On a real in-process world wired as game/server.mjs wires it (the practice queue with the Sendlings keeper's hooks,
 * SendRH's half with its relay, vouches and seed keeper, the meta half, public mode's gate behind HTTP):
 *
 *   - a new public world: @send's setup (gate/owner.mjs) makes the server's key @send (#1) and then gives every other
 *     published account its own, the cast with their @handles, before any visitor has a practice account; the claim
 *     works as before and takes the key out of @send into a Send ID of its own in the same turn of the queue;
 *   - sendy.gg's shape (built before the rule, @send claimed by 5965e75's flow, the cast joined): PRACTICE_UPGRADE
 *     (game/upgrade.mjs) joins exactly #0 and #8-19 after the modules, journaled and recorded in world.json, once;
 *   - nothing changes for the operator (#9) with its own Send ID: the relay, a vouch, a seed's commit,
 *     the Sendlings keeper's settle and the prize draw's re-arm all go through, and none of its transactions reads
 *     its own Send ID (each one traced: no SLOAD of accountOf[operator]);
 *   - the deployer (#0): owner paths, the claim and the upgrade's own sends go through; the one change is that its own
 *     SEND deposits on the ledger (lib/seeds/owner-funds.ts) now earn game.ledger.deposit for its Send ID;
 *   - round 5 (U14, the owner's decision "House Send IDs"): every published account's own Send ID is the house's, marked
 *     on-chain (RhPointsFacet.rhSetHouse) and recorded in world.json `published.house`: off the all-time and Biggest
 *     Sender boards whatever others pay it, passed over by the week's settle (no rung, no prize);
 *   - round 5 (U12): a published account linked into a visitor's Send ID before the deploy is reported loudly (a WARNING
 *     in the plan and the run, `published.notHouse`), never recorded as the house's or as done;
 *   - round 5 (U13): a new world set up while sendrh.com is down joins no cast member with no @handle: they wait (visitor
 *     moves with them), and with sendrh.com back the server's own retry joins them with their @handles, no page load
 *     needed; a cast member that already holds a Send ID with no @handle gets its own then too;
 *   - round 6 (the coordinator's decision 3, V6-V9): the pre-linked #19's unlink is refused through the gate; sent
 *     through a contract of that Send ID's, the very next move gives #19 a Send ID of its own first (the gate's
 *     self-heal), so another visitor's forwarder can't link it, and moves go on with no restart and no PRACTICE_UPGRADE;
 *   - round 6 (V29): a claimed save whose published step never ran, served by this build, heals at the first move.
 */
import { expect } from "chai";
import { artifacts, network } from "hardhat";
import { AbiCoder, Interface, encodeBytes32String, getAddress, keccak256, toBeHex } from "ethers";
import { createServer, type Server } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { LAB_CONTRACTS, forgeWorld, type Runner } from "../lib/forge-world.ts";
import { WORLD } from "../lib/world.ts";
import { createUpgrade, readPowerSource } from "../game/upgrade.mjs";

process.env.FORGE_SEED_WAIT = "0";
const ROOT = path.resolve(import.meta.dirname, "..");
const load = (p: string) => import(p) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const [{ createPracticeQueue, stepSend, wireMoveHooks }, { createRh }, { createMeta }, { createGate }, { readConfig }, { LOCAL_OPERATOR_INDEX }, helpers, { CAST_HANDLES }] = await Promise.all(
  ["../game/practice-queue.mjs", "../game/sendrh/index.mjs", "../game/meta/index.mjs", "../game/gate/index.mjs", "../game/gate/config.mjs", "../game/sendrh/chain.mjs", "../game/gate/test/helpers.mjs", "../game/published.mjs"].map(load),
);
const { jar, raw, tunnel } = helpers;
const EXTRA = ["MockSendToken", "Send", "SendFaucet", "TestMemeToken", "MockV2Factory", "MockV2Pair"];
const PUBLIC_ENV: Record<string, string | undefined> = { PUBLIC_ORIGIN: "http://play.example.test", TRUST_PROXY: undefined, PUBLIC_EMAIL: "1", PRACTICE_TX_PER_MIN: "200" };
const lc = (a: string) => String(a).toLowerCase();
const E18 = 10n ** 18n;
const ZERO32 = "0x" + "0".repeat(64);
const ZERO_ADDRESS = "0x" + "0".repeat(40);
const SL_OPENED = 3n;

/**
 * A forwarding contract, hand-assembled (as test/practice-server.ts's): its fallback calls `target` with the same
 * calldata, as itself, and returns or reverts what the target answers.
 */
const forwarderInit = (target: string) => {
  const runtime = "366000600037" + "60006000366000600073" + target.slice(2).toLowerCase() + "5af1" + "3d600060003e" + "603357" + "3d6000fd" + "5b3d6000f3";
  return "0x60" + (runtime.length / 2).toString(16).padStart(2, "0") + "80600b6000396000f3" + runtime;
};

/** A test-only contract of test/sendrh/WalletMovers.sol, from the build's test artifacts. */
const mover = (name: string) => JSON.parse(readFileSync(path.join(ROOT, "artifacts", "test", "sendrh", "WalletMovers.sol", `${name}.json`), "utf8")) as { abi: any; bytecode: string }; // eslint-disable-line @typescript-eslint/no-explicit-any

let contracts: Record<string, { abi: any; bytecode: string }>;
const ifaces: Record<string, Interface> = {};
const iface = (name: string) => (ifaces[name] ??= new Interface(contracts[name].abi));
/** Every facet's functions by selector, to name the transactions traced. */
let names: Map<string, string>;

/** A whole world forged on its own in-process chain (lib/forge-world.ts, as a fresh save gets it), and server.mjs's wiring around it. */
async function practiceWorld(port: number, without: string[] = [], { before = null, retryMs }: { before?: ((w: { rpc: any; accounts: string[]; manifest: any }) => Promise<void>) | null; retryMs?: number } = {}) {
  const conn = await network.create();
  const rpc = (method: string, params: unknown[] = []) => conn.provider.request({ method, params }) as Promise<any>;
  const accounts: string[] = (await rpc("eth_accounts")).map(lc);
  const deployer = accounts[0];
  const mined = async (tx: Record<string, unknown>) => rpc("eth_getTransactionReceipt", [await rpc("eth_sendTransaction", [{ from: deployer, ...tx }])]);
  const callAt = async (to: string, contract: string, fn: string, args: unknown[] = []) => {
    const r = iface(contract).decodeFunctionResult(fn, await rpc("eth_call", [{ to, data: iface(contract).encodeFunctionData(fn, args) }, "latest"]));
    return r.length === 1 ? r[0] : r;
  };
  const r: Runner = {
    deployer: getAddress(deployer),
    deploy: async (_k, name, args = []) => getAddress((await mined({ data: contracts[name].bytecode + iface(name).encodeDeploy(args).slice(2) })).contractAddress),
    send: async (_k, c) => void (await mined({ to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), ...(c.value ? { value: "0x" + c.value.toString(16) } : {}) })),
    pay: async (_k, to, value) => void (await mined({ to, value: "0x" + value.toString(16) })),
    read: (to, contract, fn, args = []) => callAt(to, contract, fn, args),
    iface,
    log: () => {},
  };
  const manifest: any = await forgeWorld(r, { net: "local", chainId: 31337, cast: accounts.slice(1, 8).map((a) => getAddress(a)), operator: getAddress(accounts[LOCAL_OPERATOR_INDEX]), without }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const D: string = manifest.diamond;
  if (before) await before({ rpc, accounts, manifest });
  const dir = mkdtempSync(path.join(os.tmpdir(), "published-accounts-"));
  writeFileSync(path.join(dir, "world.json"), JSON.stringify(manifest, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
  const journal: any[] = [];
  const logs: string[] = [];
  const log = (...a: unknown[]) => logs.push(a.join(" "));
  const kept = new Set<string>(); // practice accounts the server keeps besides the gate's visitors (sendy.gg's @send claimer)
  let gate: any;
  let entered = 0; // the gate's steps of the practice queue so far (its own sends and every move it takes)
  const queue = createPracticeQueue({ rpc, accounts: () => accounts, isVisitor: (a: string) => kept.has(lc(a)) || Boolean(gate?.isVisitorAccount(a)), record: async (e: any, n: string) => void journal.push({ ...e, n: Number(BigInt(n)) }), log });
  const world = async () => manifest;
  const rh = createRh({
    artifactsDir: path.join(ROOT, "artifacts"),
    log,
    local: { dir: () => path.join(dir, "rh"), rpc, serialized: queue.serialized, sendTransaction: queue.sendTransaction, accounts: () => accounts, world },
    testnet: { stateDir: path.join(dir, "testnet"), upstream: async () => null, signedSend: async () => null, world: async () => null },
    handleGuard: (handle: string, ctx: unknown) => (gate?.handleGuard ? gate.handleGuard(handle, ctx) : null),
    refuseWallet: (address: string) => accounts.includes(lc(address)), // public mode (server.mjs)
  });
  const meta = createMeta({ rh, root: ROOT, autoTick: false, log });
  wireMoveHooks(queue, meta);
  gate = createGate({
    cfg: readConfig(process.env),
    port,
    index: path.join(ROOT, "game", "public", "index.html"),
    practice: {
      rpc,
      accounts: () => accounts,
      // counted (round 7, S1): a test holds the queue with one step and lines moves up behind it
      serialized: (fn: () => Promise<unknown>) => (entered++, queue.serialized(fn)),
      sendTransaction: queue.sendTransaction,
      fund: (a: string, wei: bigint) =>
        queue.serialized(async () => {
          const v = "0x" + (BigInt(await rpc("eth_getBalance", [a, "latest"])) + BigInt(wei)).toString(16);
          await rpc("hardhat_setBalance", [a, v]);
        }),
      world,
      // server.mjs's world.json `published` write (the page's house list): the file as it is now, `published` replaced
      recordPublished: async (rec: any) => {
        manifest.published = rec;
        const file = path.join(dir, "world.json");
        const w = JSON.parse(readFileSync(file, "utf8"));
        w.published = rec;
        writeFileSync(file, JSON.stringify(w, null, 2) + "\n");
      },
      saveDir: () => dir,
      saveId: () => `published-${port}`,
      poke: () => rh.poke("local"),
    },
    testnet: { world: async () => null, read: rpc, fresh: rpc, castMove: async () => null, readPlayer: async () => ({}), writePlayer: async () => {}, stateDir: path.join(dir, "testnet") },
    rh,
    artifacts: async () => ({ world: WORLD, contracts }),
    log,
    ...(retryMs ? { publishedRetryMs: retryMs } : {}),
  });
  rh.start("local");
  meta.start("local");
  const server: Server = createServer(async (req, res) => {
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
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  const call = (contract: string, fn: string, args: unknown[] = []) => callAt(D, contract, fn, args);
  const visitor = (ip: string) => {
    const j = jar();
    const go = async (method: string, p: string, body?: unknown) => j.take(await raw(base, method, p, { ...tunnel(ip), ...(j.m.size ? { cookie: j.header() } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body));
    const rpcCall = async (method: string, params: unknown[]) => (await go("POST", "/rpc", { jsonrpc: "2.0", id: 1, method, params })).json;
    return { j, go, rpc: rpcCall };
  };
  /** A move through the server's queue, as a practice account the server signs for (journaled, the keeper's hooks on). */
  const move = async (from: string, contract: string, fn: string, args: unknown[] = [], to = D) => {
    const hash = await queue.serialized(() => queue.sendTransaction({ from: lc(from), to, data: iface(contract).encodeFunctionData(fn, args) }));
    const rc = await rpc("eth_getTransactionReceipt", [hash]);
    expect(Number(BigInt(rc.status)), `${fn} from ${from}`).to.equal(1);
    return rc;
  };
  /** A visitor with a practice account and a Send ID of its own, joined through the gate as the page does. */
  const member = async (ip: string) => {
    const v = visitor(ip);
    const res = await v.go("POST", "/api/visitor", {});
    expect(res.status, res.text).to.equal(200);
    const me: string = res.json.visitor.address;
    const j = await v.rpc("eth_sendTransaction", [{ from: me, to: D, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]) }]);
    expect(j.result, JSON.stringify(j)).to.match(/^0x[0-9a-f]{64}$/);
    const account = (await call("RhAccountsViewFacet", "rhAccountOf", [me])) as bigint;
    expect(account > 0n).to.equal(true);
    const own = async (contract: string, fn: string, args: unknown[] = []) => {
      const x = await v.rpc("eth_sendTransaction", [{ from: me, to: D, data: iface(contract).encodeFunctionData(fn, args) }]);
      expect(x.result, `${fn}: ${JSON.stringify(x)}`).to.match(/^0x[0-9a-f]{64}$/);
      return rpc("eth_getTransactionReceipt", [x.result]);
    };
    return { v, me, account, own };
  };
  /** The storage slot of LibRhAccounts' accountOf[who]: the one slot rhAccountOf reads for `who` and not for another. */
  const accountSlot = async (who: string) => {
    const keys = async (w: string) =>
      new Set<bigint>(
        (await rpc("debug_traceCall", [{ to: D, data: iface("RhAccountsViewFacet").encodeFunctionData("rhAccountOf", [w]) }, "latest", { disableMemory: true, disableStorage: true }])).structLogs
          .filter((s: any) => s.op === "SLOAD")
          .map((s: any) => BigInt(s.stack.at(-1))),
      );
    const mine = await keys(who);
    const other = await keys("0x00000000000000000000000000000000000000a1");
    const only = [...mine].filter((k) => !other.has(k));
    expect(only.length, "one slot of rhAccountOf's reads depends on the wallet").to.equal(1);
    return only[0];
  };
  /** Does transaction `hash` read storage slot `slot` (an SLOAD of it anywhere in the call tree)? */
  const reads = async (hash: string, slot: bigint) =>
    (await rpc("debug_traceTransaction", [hash, { disableMemory: true, disableStorage: true }])).structLogs.some((s: any) => s.op === "SLOAD" && BigInt(s.stack.at(-1)) === slot);
  /** Every transaction `from` sent in blocks [first, latest]: { hash, fn } (fn: the diamond function, "transfer" for a plain one). */
  const sentBy = async (from: string, first: number) => {
    const out: { hash: string; fn: string; block: number }[] = [];
    const last = Number(BigInt(await rpc("eth_blockNumber")));
    for (let n = first; n <= last; n++) {
      const b = await rpc("eth_getBlockByNumber", [toBeHex(n), true]);
      for (const t of b.transactions) {
        if (lc(t.from) !== lc(from)) continue;
        const sel = String(t.input ?? t.data ?? "0x").slice(0, 10);
        out.push({ hash: t.hash, fn: sel.length < 10 ? "transfer" : (names.get(sel) ?? sel), block: n });
      }
    }
    return out;
  };
  const block = async () => Number(BigInt(await rpc("eth_blockNumber")));
  /** A wallet's RhLink consent for Send ID `account`, signed by the in-process node for that (unlocked) account. */
  const consentOf = async (account: bigint, wallet: string) => {
    const nonce = await call("RhAccountsViewFacet", "rhConsentNonce", [getAddress(wallet)]);
    const deadline = BigInt(Number(BigInt((await rpc("eth_getBlockByNumber", ["latest", false])).timestamp)) + 3600);
    const types = {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      RhLink: [{ name: "account", type: "uint256" }, { name: "wallet", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }],
    };
    const message = { account: account.toString(), wallet: getAddress(wallet), nonce: nonce.toString(), deadline: deadline.toString() };
    const signature = await rpc("eth_signTypedData_v4", [lc(wallet), JSON.stringify({ domain: { name: "SendRH", version: "1", chainId: "31337", verifyingContract: D }, types, primaryType: "RhLink", message })]);
    return { wallet: getAddress(wallet), deadline, signature };
  };
  /** The house's Send IDs as the chain marks them (RhPointsFacet.rhSetHouse: RH_FLAG_HOUSE in rhAccount's flags). */
  const marked = async (id: bigint | number) => (Number((await call("RhAccountsViewFacet", "rhAccount", [BigInt(id)])).flags) & 16) !== 0;
  const close = async () => {
    gate.stop?.();
    await new Promise((ok) => server.close(ok));
    await queue.drain();
    await meta.stopAll().catch(() => {});
    await rh.stopAll().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  };
  /** One step of the practice queue that waits until released (the moves sent meanwhile line up behind it). */
  const hold = async () => {
    let release: () => void = () => {};
    let started = false;
    const done = queue.serialized(() => new Promise<void>((ok) => ((release = ok), (started = true))));
    for (let i = 0; i < 500 && !started; i++) await new Promise((ok) => setTimeout(ok, 10));
    return { release: () => release(), done };
  };
  /** Waits until the gate has queued `n` more steps than it had at `from`. */
  const queuedTo = async (from: number, n: number) => {
    for (let i = 0; i < 1500 && entered < from + n; i++) await new Promise((ok) => setTimeout(ok, 10));
    expect(entered, "the move reached the queue").to.equal(from + n);
  };
  return { rpc, accounts, D, manifest, dir, journal, logs, kept, queue, rh, meta, gate, call, visitor, move, member, accountSlot, reads, sentBy, block, marked, consentOf, hold, queuedTo, entered: () => entered, close };
}
type World = Awaited<ReturnType<typeof practiceWorld>>;

/**
 * V14: the boards every player is owed, from the chain's own numbers: the all-time top's twenty and this week's ten among
 * the Send IDs not marked the house's, by points (ties to the older account), as LibRhPoints.place orders them.
 */
async function owedBoards(W: World, week: bigint) {
  const count = Number(await W.call("RhAccountsViewFacet", "rhAccountCount"));
  const rows: { id: number; points: bigint; ws: bigint }[] = [];
  for (let id = 1; id <= count; id++) {
    if (await W.marked(id)) continue;
    rows.push({ id, points: (await W.call("RhPointsViewFacet", "rhPointsOf", [BigInt(id)])) as bigint, ws: (await W.call("RhPointsViewFacet", "rhWeekScoreOf", [week, BigInt(id)])) as bigint });
  }
  const top = (k: "points" | "ws", n: number) => rows.filter((r) => r[k] > 0n).sort((p, q) => (q[k] > p[k] ? 1 : q[k] < p[k] ? -1 : p.id - q.id)).slice(0, n).map((r) => r.id);
  return { allTime: top("points", 20), week: top("ws", 10) };
}
const boardsNow = async (W: World, week: bigint) => ({
  allTime: (await W.call("RhPointsViewFacet", "rhAllTimeTop")).map((x: any) => Number(x.account)) as number[],
  week: (await W.call("RhPointsViewFacet", "rhBiggestSender", [week])).standings.map((x: any) => Number(x.account)) as number[],
});

describe("1(b): every published practice account holds a Send ID of its own on the public game", function () {
  this.timeout(900_000);
  const keepEnv: Record<string, string | undefined> = {};

  before(async function () {
    for (const [k, v] of Object.entries(PUBLIC_ENV)) {
      keepEnv[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    contracts = {};
    const all = new Set([...EXTRA, ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])]);
    for (const name of all) {
      const a = await artifacts.readArtifact(name);
      contracts[name] = { abi: a.abi, bytecode: a.bytecode };
    }
    names = new Map();
    for (const f of [...WORLD.core.facets, ...WORLD.modules.flatMap((m) => m.facets)]) iface(f).forEachFunction((fn) => names.set(fn.selector, fn.name));
  });
  after(function () {
    for (const [k, v] of Object.entries(keepEnv)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });

  describe("a new public world", function () {
    let A: World;
    let v: any;
    before(async function () {
      A = await practiceWorld(4876);
    });
    after(async () => A?.close());

    it("@send's setup makes the server's key @send (#1), then every other published account its own Send ID (the cast with their @handles), before any visitor has a practice account", async function () {
      for (const a of A.accounts) expect(await A.call("RhAccountsViewFacet", "rhAccountOf", [a]), "the build itself leaves them alone").to.equal(0n);
      const from = A.journal.length;
      v = A.visitor("203.0.113.50");
      const r = await v.go("POST", "/api/visitor", {}); // waits for @send's setup: no visitor's account comes before it
      expect(r.status, r.text).to.equal(200);
      expect(await A.call("RhAccountsViewFacet", "rhAccountByHandle", ["send"])).to.equal(1n);
      for (const [i, a] of A.accounts.entries()) {
        const id = (await A.call("RhAccountsViewFacet", "rhAccountOf", [a])) as bigint;
        expect(Number(id), `published account #${i}`).to.equal(i + 1);
        const acc = await A.call("RhAccountsViewFacet", "rhAccount", [id]);
        expect(acc.handle, `#${i}'s handle`).to.equal(i === 0 ? "send" : (CAST_HANDLES[i] ?? ""));
      }
      // journaled, each from its own account, @send's first and the rest straight after it (consecutive blocks)
      const sel = iface("RhAccountsFacet").getFunction("rhJoin")!.selector;
      const joins = A.journal.slice(from).filter((e) => String(e.p?.data ?? "").startsWith(sel));
      expect(joins.map((e) => lc(e.p.from))).to.deep.equal(A.accounts);
      expect(joins.slice(1).every((e, k) => e.n === joins[1].n + k), "the 19 in one turn of the queue").to.equal(true);
      // the visitor's practice account exists only now, and has no Send ID: theirs would be #21
      expect(await A.call("RhAccountsViewFacet", "rhAccountOf", [r.json.visitor.address])).to.equal(0n);
      // an owner path from the deployer, which still holds the unclaimed world and @send: as before
      const rc = await A.move(A.accounts[0], "PrizeDrawAdminFacet", "prizeDrawSetEarnCap", [12n]);
      expect(Number(BigInt(rc.status))).to.equal(1);
      expect(A.logs.join("\n")).to.match(/practice: published account #19 \(0x[0-9a-fA-F]{40}\) holds Send ID #20/);
      // round 5 (U14): the house's Send IDs (#2-#20, never @send's #1) are marked on-chain and recorded for the page
      for (let id = 1; id <= 20; id++) expect(await A.marked(id), `Send ID #${id}`).to.equal(id > 1);
      expect(A.manifest.published.house).to.deep.equal(Array.from({ length: 19 }, (_, k) => k + 2));
      const [week] = await A.call("RhPointsViewFacet", "rhRaceWeek");
      const board = (await A.call("RhPointsViewFacet", "rhBiggestSender", [week])).standings.map((x: any) => Number(x.account));
      expect(board, "the week's board: @send's founding join only").to.deep.equal([1]);
      expect((await A.call("RhPointsViewFacet", "rhAllTimeTop")).map((x: any) => Number(x.account))).to.deep.equal([1]);
    });

    it("the claim works as before (the visitor becomes @send, its moderator and the diamond's owner) and takes the server's key out of @send into a Send ID of its own in the same turn", async function () {
      const code = /\n {4}([A-Z0-9-]+)\n/.exec(readFileSync(path.join(A.dir, "owner", "OWNER-CODE.txt"), "utf8"))![1];
      const me = (await v.go("GET", "/api/visitor")).json.visitor.address;
      const from = A.journal.length;
      const r = await v.go("POST", "/api/owner/claim", { code });
      expect(r.status, r.text).to.equal(200);
      expect(r.json).to.deep.equal({ sendId: 1, handle: "send" });
      const key = A.accounts[0];
      expect(lc(await A.call("OwnershipFacet", "owner"))).to.equal(lc(me));
      expect(lc((await A.call("RhAccountsViewFacet", "rhAccount", [1n])).primary)).to.equal(lc(me));
      expect(await A.call("RhAccountsViewFacet", "rhIsModerator", [me])).to.equal(true);
      expect(await A.call("RhAccountsViewFacet", "rhIsModerator", [key])).to.equal(false);
      const keyId = (await A.call("RhAccountsViewFacet", "rhAccountOf", [key])) as bigint;
      expect(keyId, "the server's key: its own Send ID, the next one").to.equal(21n);
      expect((await A.call("RhAccountsViewFacet", "rhAccount", [keyId])).handle).to.equal("");
      const steps = A.journal.slice(from).map((e) => ({ fn: names.get(String(e.p?.data ?? "").slice(0, 10)), from: lc(e.p?.from ?? ""), n: e.n }));
      const unlink = steps.find((s) => s.fn === "rhUnlinkWallet")!;
      const join = steps.find((s) => s.fn === "rhJoin")!;
      expect([unlink.from, join.from]).to.deep.equal([key, key]);
      expect(join.n, "nothing mined between the key leaving @send and its own Send ID").to.equal(unlink.n + 1);
      // the gate's R1 refusal and the chain now agree: a consent the key signs can't link it anywhere
      expect(existsOwnerCode(A.dir)).to.equal(false);
      // round 5 (U14): the key's own Send ID is the house's, marked by the new owner and recorded
      expect(await A.marked(keyId)).to.equal(true);
      expect(A.manifest.published.house).to.include(21);
      expect(A.manifest.published.notHouse).to.deep.equal({});
      const mark = steps.find((s) => s.fn === "rhSetHouse")!;
      expect(mark.from, "sent by the diamond's owner, @send's claimer").to.equal(lc(me));
    });
  });

  describe("sendy.gg's shape: built before the rule, @send claimed by 5965e75's flow, the cast joined", function () {
    let B: World;
    let op: string;
    const claimer = lc(getAddress("0x00000000000000000000000000000000005e4d00")); // @send's owner's practice account
    // U12: a visitor who linked #19 into their Send ID on 5965e75; that Send ID also holds a forwarder of theirs (F)
    let linker = "";
    let LV: any; // the linker's browser, through the gate
    let F = "";
    const PRELINKED = 19;
    const missing = [0, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
    let linkerId = 0n;
    const walletPlayers: string[] = [];
    let up: ReturnType<typeof createUpgrade>;
    let stepBlock = 0;

    before(async function () {
      B = await practiceWorld(4877, ["rally"]);
      op = B.accounts[LOCAL_OPERATOR_INDEX];
      B.kept.add(claimer);
      await B.rpc("hardhat_setBalance", [claimer, toBeHex(100n * E18)]);
      const key = B.accounts[0];
      // 5965e75's @send: the key joins as send, the claim links the claimer, hands it the diamond, and the key leaves
      await B.move(key, "RhAccountsFacet", "rhJoin", ["send", 3, "0x"]);
      await B.move(key, "RhAccountsLinkFacet", "rhLinkOffer", [claimer]);
      await B.move(claimer, "RhAccountsLinkFacet", "rhLinkAccept", [1n]);
      await B.move(key, "RhAccountsLinkFacet", "rhSetPrimary", [claimer]);
      await B.move(key, "RhAccountsAdminFacet", "rhSetModerator", [claimer, true]);
      await B.move(key, "OwnershipFacet", "transferOwnership", [claimer]);
      await B.move(claimer, "OwnershipFacet", "acceptOwnership");
      await B.move(key, "RhAccountsLinkFacet", "rhUnlinkWallet", [key]);
      await B.move(claimer, "RhAccountsAdminFacet", "rhSetModerator", [key, false]);
      // the cast, as the client's ensureCast joined them on sendy.gg
      for (let i = 1; i <= 7; i++) await B.move(B.accounts[i], "RhAccountsFacet", "rhJoin", [CAST_HANDLES[i], 3, "0x"]);
      // U12: on 5965e75 a visitor linked published account #19 into their own Send ID (nothing refused it there); their
      // practice account is the gate's (a browser of theirs), their moves then sent machine-side as 5965e75 took them.
      // (Opening it runs @send's setup on this claimed world, which marks the cast the house's already.)
      LV = B.visitor("203.0.113.90");
      const opened = await LV.go("POST", "/api/visitor", {});
      expect(opened.status, opened.text).to.equal(200);
      linker = lc(opened.json.visitor.address);
      await B.move(linker, "RhAccountsFacet", "rhJoin", ["linker_vee", 3, "0x"]);
      linkerId = (await B.call("RhAccountsViewFacet", "rhAccountOf", [linker])) as bigint;
      await B.move(linker, "RhAccountsLinkFacet", "rhLinkOffer", [B.accounts[PRELINKED]]);
      await B.move(B.accounts[PRELINKED], "RhAccountsLinkFacet", "rhLinkAccept", [linkerId]);
      // and a forwarder of theirs, F, linked into the same Send ID (F accepts the offer itself: it forwards rhLinkAccept)
      const dep = await B.queue.serialized(() => B.queue.sendTransaction({ from: linker, data: forwarderInit(B.D) }));
      F = lc((await B.rpc("eth_getTransactionReceipt", [dep])).contractAddress);
      await B.move(linker, "RhAccountsLinkFacet", "rhLinkOffer", [getAddress(F)]);
      await B.move(linker, "RhAccountsLinkFacet", "rhLinkAccept", [linkerId], F);
      // V14 (round 6): players on the boards before the step, as on sendy.gg mid-week. Four wallet players joined last
      // week (150 then, from connect_wallet); the week turns; they and sixteen email players (no wallet, so no
      // connect_wallet) check in this week: ten players under 150 on this week's board (60 each), and the all-time top
      // full (20: the cast are the house's already) with the email players at 60 at its foot, two of them off it
      for (let k = 0; k < 4; k++) {
        const w = lc(getAddress("0x00000000000000000000000000000000005e4d" + (0x30 + k).toString(16)));
        B.kept.add(w);
        await B.rpc("hardhat_setBalance", [w, toBeHex(100n * E18)]);
        await B.move(w, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
        walletPlayers.push(w);
      }
      const [, , endsAt] = await B.call("RhPointsViewFacet", "rhRaceWeek");
      const t = Number((await B.rpc("eth_getBlockByNumber", ["latest", false])).timestamp);
      await B.rpc("evm_increaseTime", [Number(endsAt) - t + 2 * 3600]);
      await B.rpc("evm_mine", []);
      for (const w of walletPlayers) await B.move(w, "RhPointsFacet", "rhCheckIn");
      for (let k = 0; k < 16; k++) {
        await B.move(op, "RhAccountsFacet", "rhVouch", ["", 3, "0x", { wallet: ZERO_ADDRESS, deadline: 0n, signature: "0x" }]);
        const id = (await B.call("RhAccountsViewFacet", "rhAccountCount")) as bigint;
        await B.move(op, "RhAccountsFacet", "rhRelay", [id, iface("RhPointsFacet").encodeFunctionData("rhCheckIn")]);
      }
      up = createUpgrade({
        rpc: B.rpc,
        send: stepSend(B.queue),
        contracts,
        world: WORLD,
        accounts: () => B.accounts,
        isVisitor: (a: string) => lc(a) === claimer || lc(a) === linker,
        save: { dir: B.dir, journal: path.join(B.dir, "journal.jsonl"), world: path.join(B.dir, "world.json") },
        powerSource: readPowerSource(ROOT),
        artifact: (n: string) => artifacts.readArtifact(n),
        log: (m: string) => B.logs.push(m),
        published: () => B.accounts,
      });
    });
    after(async () => B?.close());

    it("PRACTICE_UPGRADE plans it, then joins exactly #0 and #8-18 after the modules (journaled, recorded in world.json); a second run sends nothing", async function () {
      const without = [];
      for (const [i, a] of B.accounts.entries()) if ((await B.call("RhAccountsViewFacet", "rhAccountOf", [a])) === 0n) without.push(i);
      expect(without, "sendy.gg today: the deployer, #8, the operator and #10-18 have none (#19 is in a visitor's)").to.deep.equal(missing);
      const plan = await B.queue.serialized(() => up.run("plan"));
      expect(plan).to.deep.include({ plan: true, ids: ["rally"], published: missing, notHouse: [PRELINKED] });
      expect(B.logs.join("\n")).to.include(`upgrade plan: published accounts: 12 of 20 have no Send ID (${missing.map((i) => `#${i}`).join(", ")}): each gets its own, one rhJoin from it, after the modules`);
      // U12: reported loudly, never as fine
      const why = `a wallet of Send ID #${linkerId} (wallets ${linker}, ${B.accounts[PRELINKED]}, ${F}, primary ${linker}), not a Send ID of its own`;
      const warn = `published account #${PRELINKED} (${getAddress(B.accounts[PRELINKED])}) is ${why}: it is not recorded as the house's, and nothing here unlinks it (only that Send ID's own vouching wallet can); the owner decides`;
      expect(B.logs.join("\n")).to.include(`WARNING: upgrade plan: ${warn}`);
      const deployerPointsBefore = 0n;
      // V14: the boards before the step: this week's Biggest Sender (ten players under 150), last week's while it waits
      // to be settled, and the all-time top (full)
      const [raceWeek] = await B.call("RhPointsViewFacet", "rhRaceWeek");
      const standings = async (w: bigint) => (await B.call("RhPointsViewFacet", "rhBiggestSender", [w])).standings.map((x: any) => ({ id: Number(x.account), score: Number(x.score) }));
      const weekBefore = await standings(raceWeek);
      const lastView = await B.call("RhPointsViewFacet", "rhBiggestSender", [raceWeek - 1n]);
      const lastBefore: number[] = lastView.settled ? [] : lastView.standings.map((x: any) => Number(x.account));
      const hallBefore: number[] = (await B.call("RhPointsViewFacet", "rhAllTimeTop")).map((x: any) => Number(x.account));
      expect(weekBefore.length, "this week's board is full").to.equal(10);
      expect(weekBefore.every((x: { score: number }) => x.score > 0 && x.score < 150), "ten players under 150 on it").to.equal(true);
      expect(hallBefore.length, "the all-time top is full").to.equal(20);
      const from = B.journal.length;
      stepBlock = (await B.block()) + 1;
      const res = await B.queue.serialized(() => up.run("all"));
      expect(res.done).to.deep.equal(["rally"]);
      expect(res.published).to.deep.equal(missing);
      // after the module: rally's cut and seed (the deployer's own SEND deposit included) come first
      const sent = B.journal.slice(from).map((e) => ({ fn: names.get(String(e.p?.data ?? "").slice(0, 10)) ?? "?", from: lc(e.p?.from ?? "") }));
      const firstJoin = sent.findIndex((s) => s.fn === "rhJoin");
      const markAt = sent.findIndex((s) => s.fn === "rhSetHouse");
      expect(sent.slice(0, firstJoin).some((s) => s.fn === "diamondCut"), "the cut before any join").to.equal(true);
      expect(sent.slice(firstJoin, markAt).map((s) => `${s.fn} ${s.from}`)).to.deep.equal(missing.map((i) => `rhJoin ${B.accounts[i]}`));
      for (const i of missing) expect((await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[i]])) > 0n, `#${i}`).to.equal(true);
      const rec = JSON.parse(readFileSync(path.join(B.dir, "world.json"), "utf8")).published;
      expect(Object.keys(rec.accounts).map(lc)).to.deep.equal(B.accounts);
      expect(Object.values(rec.accounts).every((id) => Number(id) > 0)).to.equal(true);
      // U12: #19 is recorded apart, under the visitor's Send ID, with why; the run says it again
      expect(rec.accounts[getAddress(B.accounts[PRELINKED])]).to.equal(Number(linkerId));
      expect(rec.notHouse).to.deep.equal({ [getAddress(B.accounts[PRELINKED])]: { id: Number(linkerId), why, warn: true } });
      expect(rec.house).to.not.include(Number(linkerId));
      expect(B.logs.join("\n")).to.include(`WARNING: upgrade: ${warn}`);
      // U14: the house is every other published account's own Send ID, the cast's included, marked after the joins
      const own: number[] = [];
      for (const [i, a] of B.accounts.entries()) if (i !== PRELINKED) own.push(Number(await B.call("RhAccountsViewFacet", "rhAccountOf", [a])));
      expect(rec.house).to.deep.equal([...own].sort((x, y) => x - y));
      for (const id of own) expect(await B.marked(id), `Send ID #${id}`).to.equal(true);
      expect(await B.marked(linkerId), "the visitor's Send ID").to.equal(false);
      expect(await B.marked(1n), "@send").to.equal(false);
      // the upgrade marked the ones it joined (the cast's may already be: @send's setup marked them when the linker's
      // browser opened, a claimed world's start)
      expect(res.marked).to.include.members(missing.map((i) => own[i]));
      expect(sent[markAt], "one rhSetHouse after the joins, from the owner").to.deep.equal({ fn: "rhSetHouse", from: claimer });
      // V14: then every player the joins pushed off a board is back in its place
      const inOrder = (before: number[], after: number[]) => after.filter((id) => before.includes(id));
      const weekPlayers = weekBefore.map((x: { id: number }) => x.id).filter((id: number) => !rec.house.includes(id));
      expect(weekPlayers.length, "ten players held this week's board").to.equal(10);
      const weekAfter = (await standings(raceWeek)).map((x: { id: number }) => x.id);
      expect(inOrder(weekPlayers, weekAfter), "every player back on this week's board, in its place").to.deep.equal(weekPlayers);
      const hallPlayers = hallBefore.filter((id) => !rec.house.includes(id));
      const hallAfter: number[] = (await B.call("RhPointsViewFacet", "rhAllTimeTop")).map((x: any) => Number(x.account));
      expect(inOrder(hallPlayers, hallAfter), "every player back in the all-time top, in its place").to.deep.equal(hallPlayers);
      if (lastBefore.length) {
        const lastAfter = (await B.call("RhPointsViewFacet", "rhBiggestSender", [raceWeek - 1n])).standings.map((x: any) => Number(x.account));
        const lastPlayers = lastBefore.filter((id) => !rec.house.includes(id));
        expect(inOrder(lastPlayers, lastAfter), "last week's players keep their places").to.deep.equal(lastPlayers);
      }
      // put back by rhSettleDecay from the owner, in the same turn, after the mark
      const resynced = sent.slice(markAt + 1);
      expect(resynced.length, "players put back").to.be.greaterThan(0);
      // then, once, Season Hall's board (lib/seeds/season-board.ts): the Send IDs just marked leave it, players move up
      expect(resynced.pop(), "the season's board last").to.deep.equal({ fn: "seasonPlace", from: claimer });
      expect(resynced.every((x) => x.fn === "rhSettleDecay" && x.from === claimer), JSON.stringify(resynced)).to.equal(true);
      const season = (await B.call("SeasonsViewFacet", "seasonNow"))[0] as bigint;
      const seasonXp = async (id: number) => Number(await B.call("SeasonsViewFacet", "seasonXp", [season, BigInt(id)]));
      const seasonBoard: number[] = (await B.call("SeasonsViewFacet", "seasonBoard", [season])).map((x: any) => Number(x.account));
      const everyone = Number(await B.call("RhAccountsViewFacet", "rhAccountCount"));
      const earners: { id: number; xp: number }[] = [];
      for (let id = 1; id <= everyone; id++) if (!rec.house.includes(id) && (await seasonXp(id)) > 0) earners.push({ id, xp: await seasonXp(id) });
      const bestXp = earners.map((x) => x.xp).sort((x, y) => y - x).slice(0, 25);
      expect(seasonBoard.filter((id) => rec.house.includes(id)), "a house Send ID on the season's board").to.deep.equal([]);
      expect(await Promise.all(seasonBoard.map(seasonXp)), "the season's board is the best players', in order").to.deep.equal(bestXp);
      expect(B.logs.join("\n")).to.match(/moved again after the house's marks \(rhSettleDecay\): every player is in its place/);
      // and the boards are exactly what the players are owed: the top twenty and this week's ten not marked the house's
      const owed = await owedBoards(B, raceWeek);
      expect(await boardsNow(B, raceWeek)).to.deep.equal(owed);
      console.log(`      V14: ${weekPlayers.length} players on this week's board and ${hallPlayers.length} in the all-time top before the step; all back after it (${resynced.length} put back)`);
      // this push's own upgrade earned the deployer's new Send ID nothing (its deposit ran before it had one), and its
      // connect_wallet was spent long ago (it founded @send): 0 Send Power
      const deployerId = (await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[0]])) as bigint;
      expect(await B.call("RhPointsViewFacet", "rhPointsOf", [deployerId])).to.equal(deployerPointsBefore);
      // the others' join paid connect_wallet (150), once per wallet ever, and its base is in the week's score; but marked
      // as the house's, none of them holds a place on the week's board or the all-time board (round 5, U14)
      const opId = (await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[LOCAL_OPERATOR_INDEX]])) as bigint;
      expect(await B.call("RhPointsViewFacet", "rhPointsOf", [opId])).to.equal(150n);
      const week = raceWeek;
      const inRace = [];
      for (const i of missing) {
        const id = await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[i]]);
        inRace.push(Number(await B.call("RhPointsViewFacet", "rhWeekScoreOf", [week, id])));
      }
      expect(inRace).to.deep.equal(missing.map((i) => (i === 0 ? 0 : 150)));
      const board = (await B.call("RhPointsViewFacet", "rhBiggestSender", [week])).standings.map((x: any) => Number(x.account));
      const hall = (await B.call("RhPointsViewFacet", "rhAllTimeTop")).map((x: any) => Number(x.account));
      expect(board.filter((id: number) => rec.house.includes(id)), "a house Send ID on the week's board").to.deep.equal([]);
      expect(hall.filter((id: number) => rec.house.includes(id)), "a house Send ID in the Hall of Fame").to.deep.equal([]);
      console.log(`      the week's race: ${inRace.filter(Boolean).length} new house Send IDs at 150 each, none on its board (${board.length} places: Send IDs #${board.join(", #")})`);
      // once: nothing more to send
      const n = B.journal.length;
      expect(await B.queue.serialized(() => up.run("all"))).to.deep.equal({ done: [] });
      expect(B.journal.length).to.equal(n);
      expect((await B.queue.serialized(() => up.run("plan"))).published).to.equal(undefined);
    });

    it("the operator (#9) with its own Send ID: the relay, a vouch, the keeper's settle and the prize draw's re-arm all go through, and none of its transactions reads its own Send ID", async function () {
      const opId = (await B.call("RhAccountsViewFacet", "rhAccountOf", [op])) as bigint;
      expect(opId > 0n).to.equal(true);
      expect(await B.call("RhAccountsViewFacet", "rhIsOperator", [op])).to.equal(true);
      const opPoints = await B.call("RhPointsViewFacet", "rhPointsOf", [opId]);
      const start = await B.block();
      const chain = B.rh.net("local").chain;
      const m = await B.member("203.0.113.61");

      // 1. the Sendlings keeper: a Toy Box opened through the gate is settled from the operator at commit + 2
      const c = await m.own("SendlingFacet", "sendlingClaimStarter");
      expect(Number(BigInt(c.status))).to.equal(1);
      const ids = (await B.call("SendlingViewFacet", "sendlingIdsOf", [m.account, 1n, 100n]))[0];
      const box = ids.at(-1) as bigint;
      const open = await m.own("SendlingFacet", "sendlingOpen", [box]);
      await B.move(B.accounts[12], "RhAccountsFacet", "rhAcceptTerms"); // any move: the keeper's hooks run first
      await B.move(B.accounts[13], "RhAccountsFacet", "rhAcceptTerms");
      expect(BigInt((await B.call("SendlingViewFacet", "sendlingInfo", [box])).status), "the box settled").to.equal(SL_OPENED);
      expect(Number(BigInt(open.blockNumber))).to.be.greaterThan(start);

      // 2. the relay: a move for the member's Send ID, sent by the operator (the relay's own on-chain call)
      expect(await B.call("RhAccountsViewFacet", "rhIsRelayable", [iface("RhAccountsFacet").getFunction("rhSetHandle")!.selector])).to.equal(true);
      const relayed = await chain.send("rhRelay", [m.account, iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["relayed_one"])]);
      expect(Number(BigInt((await B.rpc("eth_getTransactionReceipt", [relayed])).status))).to.equal(1);
      expect((await B.call("RhAccountsViewFacet", "rhAccount", [m.account])).handle, "the member's handle, not the operator's").to.equal("relayed_one");
      expect((await B.call("RhAccountsViewFacet", "rhAccount", [opId])).handle).to.equal("");

      // 3. a vouch: an email account the operator opens (the gate's register route)
      const e = B.visitor("203.0.113.62");
      const reg = await e.go("POST", "/api/rh/auth/register", { email: "op-check@example.test", username: "op_check", password: "a long password", adult: true, terms: true });
      expect(reg.status, reg.text).to.equal(200);
      expect(BigInt(reg.json.account) > opId).to.equal(true);

      // 4. Rocket Run, retired (lib/seeds/rocket.ts): the world's own seed paused it, so a member's launch is refused and
      // the keeper queues no seeds. The operator's commit itself still lands, so it stays in the list checked below
      expect(await B.call("AdminFacet", "adminIsPaused", [encodeBytes32String("sendrh.arcade")]), "Rocket Run is paused").to.equal(true);
      expect((await B.call("RhArcadeViewFacet", "rhRocketQueue"))[1], "no seed was ever queued").to.equal(0n);
      const seed = keccak256("0x5eed");
      await chain.send("rhRocketCommit", [[keccak256(AbiCoder.defaultAbiCoder().encode(["bytes32"], [seed]))]]);
      let refused = "";
      await m.own("RhArcadeFacet", "rhRocketLaunch", [keccak256("0x1234")]).catch((e: Error) => (refused = e.message));
      expect(refused, "a launch is refused").to.not.equal("");
      expect(await B.call("RhArcadeViewFacet", "rhRocketFlightCount"), "and no flight took the seed").to.equal(0n);

      // 5. the prize draw: a draw rolled, its seed block lapsed (> 256 blocks with no settle), re-armed by the operator
      const owner = claimer;
      const draw = (await B.call("PrizeDrawViewFacet", "prizeDrawCount")) as bigint;
      await B.move(owner, "PrizeDrawAdminFacet", "prizeDrawGrant", [[m.account], [2n], ZERO32]);
      await m.own("PrizeDrawFacet", "prizeDrawEnter", [draw, 1n]);
      await B.rpc("evm_increaseTime", [8 * 86_400]);
      await chain.nudge();
      await chain.send("prizeDrawCommit", [draw]);
      await B.rpc("hardhat_mine", ["0x12c"]); // 300 blocks nobody's hooks saw: the roll's seed block is gone
      await chain.nudge(); // the next move through the queue: the keeper re-arms it, then settles it
      await chain.nudge();
      await chain.nudge();
      const ev = async (name: string) => (await B.rpc("eth_getLogs", [{ address: B.D, fromBlock: toBeHex(start), toBlock: "latest", topics: [iface("PrizeDrawFacet").getEvent(name)!.topicHash] }])) as any[];
      const rearmed = await ev("PrizeDrawRearmed");
      expect(rearmed.length, "re-armed").to.be.greaterThan(0);
      expect(lc((await B.rpc("eth_getTransactionByHash", [rearmed[0].transactionHash])).from), "by the operator (only it or the owner may)").to.equal(op);
      expect((await ev("PrizeDrawSettled")).length, "and settled").to.be.greaterThan(0);

      // every transaction the operator sent: what it was, that it went through, and that it never read its own Send ID
      const slot = await B.accountSlot(op);
      const txs = await B.sentBy(op, start);
      const fns = new Set(txs.map((t) => t.fn));
      for (const fn of ["sendlingSettle", "rhRelay", "rhVouch", "rhRocketCommit", "prizeDrawCommit", "prizeDrawSettle"]) expect(fns.has(fn), `the operator sent ${fn} (${[...fns].join(", ")})`).to.equal(true);
      const readers: string[] = [];
      for (const t of txs) {
        expect(Number(BigInt((await B.rpc("eth_getTransactionReceipt", [t.hash])).status)), `${t.fn} ${t.hash}`).to.equal(1);
        if (await B.reads(t.hash, slot)) readers.push(`${t.fn} ${t.hash}`);
      }
      console.log(`      the operator's ${txs.length} transactions (${[...fns].join(", ")}): ${readers.length} read its own Send ID`);
      expect(readers, "an operator transaction that reads the operator's own Send ID").to.deep.equal([]);
      // nothing credited to it either
      expect(await B.call("RhPointsViewFacet", "rhPointsOf", [opId])).to.equal(opPoints);
      expect(await B.call("RhAccountsViewFacet", "rhIsOperator", [op])).to.equal(true);
    });

    it("the deployer (#0) with its own Send ID: the owner's paths and the upgrade's sends go through; its own SEND deposits now earn game.ledger.deposit for it (the one change)", async function () {
      const key = B.accounts[0];
      const keyId = (await B.call("RhAccountsViewFacet", "rhAccountOf", [key])) as bigint;
      const slot = await B.accountSlot(key);
      const start = await B.block();
      // an owner path (the owner is @send's practice account): as before
      await B.move(claimer, "PrizeDrawAdminFacet", "prizeDrawSetEarnCap", [11n]);
      // the deployer's own: a contract deployed, a token approval, a SEND deposit on the ledger
      const before = (await B.call("RhPointsViewFacet", "rhPointsOf", [keyId])) as bigint;
      const deployed = await B.queue.serialized(() => B.queue.sendTransaction({ from: key, data: contracts.SendFaucet.bytecode + iface("SendFaucet").encodeDeploy([B.manifest.sendToken, 1n, 1n]).slice(2) }));
      expect(Number(BigInt((await B.rpc("eth_getTransactionReceipt", [deployed])).status))).to.equal(1);
      await B.move(key, "MockSendToken", "approve", [B.D, 10_000n * E18], B.manifest.sendToken);
      const dep = await B.move(key, "LedgerFacet", "ledgerDepositSend", [5_000n * E18]);
      const after = (await B.call("RhPointsViewFacet", "rhPointsOf", [keyId])) as bigint;
      const awarded = dep.logs.filter((l: any) => l.topics[0] === iface("RhPointsFacet").getEvent("RhPointsAwarded")!.topicHash);
      console.log(`      the deployer's Send ID #${keyId}: ${before} → ${after} Send Power after its own 5,000 SEND deposit (${awarded.length} RhPointsAwarded)`);
      expect(after > before, "the change: its deposit earns game.ledger.deposit now that it has a Send ID").to.equal(true);
      // which of its transactions read its Send ID: only the deposit (LibSendPower.earn for the sender)
      const txs = await B.sentBy(key, start);
      const readers = [];
      for (const t of txs) if (await B.reads(t.hash, slot)) readers.push(t.fn);
      expect(readers).to.deep.equal(["ledgerDepositSend"]);
      expect(lc(await B.call("OwnershipFacet", "owner"))).to.equal(claimer);
    });

    it("U14: a house Send ID others pay (a follow's be_followed) stays off the boards, and the week's settle passes it over: no rung, no prize, the players ranked as if it weren't there", async function () {
      const rec = JSON.parse(readFileSync(path.join(B.dir, "world.json"), "utf8")).published;
      const house12 = (await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[12]])) as bigint;
      const cast1 = (await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[1]])) as bigint;
      expect(rec.house).to.include.members([Number(house12), Number(cast1)]);
      const [week] = await B.call("RhPointsViewFacet", "rhRaceWeek");
      // a member follows a house Send ID and the cast's Sendy: both earn be_followed (a race kind), and stay off
      const m = await B.member("203.0.113.71");
      const before = (await B.call("RhPointsViewFacet", "rhWeekScoreOf", [week, house12])) as bigint;
      await m.own("RhGraphFacet", "rhSocialFollow", [house12]);
      await m.own("RhGraphFacet", "rhSocialFollow", [cast1]);
      expect(await B.call("RhPointsViewFacet", "rhWeekScoreOf", [week, house12])).to.equal(before + 15n);
      const board = async (w: bigint) => (await B.call("RhPointsViewFacet", "rhBiggestSender", [w])).standings.map((x: any) => Number(x.account));
      const now = await board(week);
      expect(now.filter((id: number) => rec.house.includes(id))).to.deep.equal([]);
      expect(now, "the member and the other players are on it").to.include(Number(m.account));
      // the week ends; its settle (anyone's) pays the players only
      const [, , endsAt] = await B.call("RhPointsViewFacet", "rhRaceWeek");
      const t = Number((await B.rpc("eth_getBlockByNumber", ["latest", false])).timestamp);
      await B.rpc("evm_increaseTime", [Number(endsAt) - t + 60]);
      const res = await B.call("RhPointsViewFacet", "rhBiggestSender", [week]);
      if (!res.settled) await B.move(m.me, "RhPointsFacet", "rhSettleWeek", [week]);
      const topic = iface("RhPointsFacet").getEvent("RhWeekPrize")!.topicHash;
      const prizes = (await B.rpc("eth_getLogs", [{ address: B.D, fromBlock: "0x0", toBlock: "latest", topics: [topic, toBeHex(week, 32)] }])).map((l: any) => iface("RhPointsFacet").parseLog(l)!.args);
      const paid = prizes.map((a: any) => Number(a.account));
      expect(paid.length, "someone was paid").to.be.greaterThan(0);
      expect(paid.filter((id: number) => rec.house.includes(id)), "a house Send ID paid a rung").to.deep.equal([]);
      expect(Number(prizes[0].rank), "the first player is first").to.equal(1);
      console.log(`      week ${week}: ${paid.length} players paid (Send IDs #${paid.join(", #")}), no house Send ID among them`);
    });

    it("round 6 (decision 3: V6, V7, V8, V9): the pre-linked #19's unlink is refused through the gate; through a forwarder the gate can't read it goes, and the very next move gives #19 a Send ID of its own first, so another visitor's forwarder can't link it; moves go through again, with no restart and no PRACTICE_UPGRADE", async function () {
      const U = iface("RhAccountsLinkFacet");
      const w19 = getAddress(B.accounts[PRELINKED]);
      expect(await B.call("RhAccountsViewFacet", "rhAccountOf", [w19]), "the U12 leftover").to.equal(linkerId);
      // 1. the ID Office's Unlink, a visitor's own move: refused, nothing estimated or mined
      let head = await B.block();
      const r1 = await LV.rpc("eth_sendTransaction", [{ from: linker, to: B.D, data: U.encodeFunctionData("rhUnlinkWallet", [w19]) }]);
      expect(r1.error?.data?.refusal?.name, JSON.stringify(r1)).to.equal("PublishedWallet");
      expect(r1.error?.message).to.match(/stays in the Send ID that holds it/);
      expect(await B.block(), "nothing mined").to.equal(head);
      expect(await B.call("RhAccountsViewFacet", "rhAccountOf", [w19])).to.equal(linkerId);
      // another visitor, X, with a forwarder FX that holds a Send ID of its own (T2's shape), set up beforehand
      const x = await B.member("203.0.113.91");
      const depX = await x.v.rpc("eth_sendTransaction", [{ from: x.me, data: forwarderInit(B.D) }]);
      expect(depX.result, JSON.stringify(depX)).to.match(/^0x/);
      const FX: string = (await B.rpc("eth_getTransactionReceipt", [depX.result])).contractAddress;
      const jx = await x.v.rpc("eth_sendTransaction", [{ from: x.me, to: FX, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]) }]);
      expect(jx.result, JSON.stringify(jx)).to.match(/^0x/);
      const FXid = (await B.call("RhAccountsViewFacet", "rhAccountOf", [FX])) as bigint;
      expect(FXid > 0n).to.equal(true);
      // 2. the same unlink through F, a wallet of the linker's Send ID: the gate can't read a call to a contract, so it goes
      const r2 = await LV.rpc("eth_sendTransaction", [{ from: linker, to: F, data: U.encodeFunctionData("rhUnlinkWallet", [w19]) }]);
      expect(r2.result, JSON.stringify(r2)).to.match(/^0x[0-9a-f]{64}$/);
      expect(await B.call("RhAccountsViewFacet", "rhAccountOf", [w19]), "#19 is free").to.equal(0n);
      // 3. the very next move: X's forwarder links #19 with a consent its published key signs. The gate gives #19 a Send
      // ID of its own first (well inside the minute its last full check stands: V7), so the chain refuses the link
      const consent = await B.consentOf(FXid, w19);
      head = await B.block();
      const r3 = await x.v.rpc("eth_sendTransaction", [{ from: x.me, to: FX, data: U.encodeFunctionData("rhLinkWallet", [consent]) }]);
      expect(U.parseError(r3.error?.data?.data ?? "0x")?.name, JSON.stringify(r3)).to.equal("RhWalletTaken");
      const own19 = (await B.call("RhAccountsViewFacet", "rhAccountOf", [w19])) as bigint;
      expect(own19 !== 0n && own19 !== FXid && own19 !== linkerId, `#19's Send ID (#${own19})`).to.equal(true);
      expect([...(await B.call("RhAccountsViewFacet", "rhAccount", [own19])).wallets].map(lc)).to.deep.equal([lc(w19)]);
      expect(await B.marked(own19), "the house's").to.equal(true);
      expect(B.logs.join("\n")).to.match(/practice: self-heal: published account #19 \(0x[0-9a-fA-F]{40}\) had no Send ID; it holds Send ID #\d+ of its own now \(no restart, no PRACTICE_UPGRADE\)/);
      // 4. visitor moves go through again (no WorldSetup), and world.json counts #19 the house's now
      const r4 = await x.v.rpc("eth_sendTransaction", [{ from: x.me, to: x.me, value: "0x0" }]);
      expect(r4.result, JSON.stringify(r4)).to.match(/^0x[0-9a-f]{64}$/);
      const r5 = await LV.rpc("eth_sendTransaction", [{ from: linker, to: linker, value: "0x0" }]);
      expect(r5.result, JSON.stringify(r5)).to.match(/^0x[0-9a-f]{64}$/);
      const rec = JSON.parse(readFileSync(path.join(B.dir, "world.json"), "utf8")).published;
      expect(rec.house).to.include(Number(own19));
      expect(rec.notHouse).to.deep.equal({});
    });

    it("V25: the owner's unmark on the Owner's desk holds: world.json lists the Send ID as a player again at once, and the next PRACTICE_UPGRADE never marks it again", async function () {
      const cast3 = (await B.call("RhAccountsViewFacet", "rhAccountOf", [B.accounts[3]])) as bigint;
      expect(await B.marked(cast3)).to.equal(true);
      const published = () => JSON.parse(readFileSync(path.join(B.dir, "world.json"), "utf8")).published;
      const until = async (what: string, ok: () => boolean, ms = 60_000) => {
        const t0 = Date.now();
        while (!ok()) {
          if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
          await new Promise((r) => setTimeout(r, 250));
        }
      };
      await B.member("203.0.113.81"); // a page load: the gate hears the log walker's RhHouseSet from now on
      // the owner's desk: rhSetHouse([cast #3's Send ID], false) from the owner's own wallet
      await B.move(claimer, "RhPointsFacet", "rhSetHouse", [[cast3], false]);
      expect(await B.marked(cast3)).to.equal(false);
      await until("world.json's houseOff", () => (published().houseOff ?? []).includes(Number(cast3)));
      expect(published().house, "still the published accounts' own Send IDs (the name reconciler's list)").to.include(Number(cast3));
      // the next PRACTICE_UPGRADE (a deploy): the owner's unmark stands, and all it sends is the season's board, where the
      // Send ID now takes the place its XP earns as any player's does (lib/seeds/season-board.ts)
      const n = B.journal.length;
      const next = await B.queue.serialized(() => up.run("all"));
      expect(next.done).to.deep.equal([]);
      expect(next.marked, "no rhSetHouse(ids, true) again").to.equal(undefined);
      expect(B.journal.slice(n).map((e) => names.get(String(e.p?.data ?? "").slice(0, 10)))).to.deep.equal(["seasonPlace"]);
      const season = (await B.call("SeasonsViewFacet", "seasonNow"))[0] as bigint;
      expect((await B.call("SeasonsViewFacet", "seasonStandingOf", [season, cast3])).rank > 0n, "a player's place on the season's board").to.equal(true);
      // and once only
      const n2 = B.journal.length;
      expect(await B.queue.serialized(() => up.run("all"))).to.deep.equal({ done: [] });
      expect(B.journal.length).to.equal(n2);
      expect(await B.marked(cast3)).to.equal(false);
      expect(published().houseOff).to.deep.equal([Number(cast3)]);
      // marked again by the owner: the record drops it from houseOff
      await B.move(claimer, "RhPointsFacet", "rhSetHouse", [[cast3], true]);
      await until("world.json without houseOff", () => published().houseOff === undefined);
    });
  });

  describe("V14 (round 6, the coordinator's decision): the places the house's marks free go to the players they were kept from", function () {
    let E: World;
    const claimer = lc(getAddress("0x00000000000000000000000000000000005e4d00"));
    let up: ReturnType<typeof createUpgrade>;
    let week = 0n;
    before(async function () {
      E = await practiceWorld(4878, ["rally"]);
      const op = E.accounts[LOCAL_OPERATOR_INDEX];
      E.kept.add(claimer);
      await E.rpc("hardhat_setBalance", [claimer, toBeHex(100n * E18)]);
      const key = E.accounts[0];
      // sendy.gg as 5965e75 left it: @send claimed, the cast joined (not the house's yet), #0 and #8-19 with no Send ID
      await E.move(key, "RhAccountsFacet", "rhJoin", ["send", 3, "0x"]);
      await E.move(key, "RhAccountsLinkFacet", "rhLinkOffer", [claimer]);
      await E.move(claimer, "RhAccountsLinkFacet", "rhLinkAccept", [1n]);
      await E.move(key, "RhAccountsLinkFacet", "rhSetPrimary", [claimer]);
      await E.move(key, "OwnershipFacet", "transferOwnership", [claimer]);
      await E.move(claimer, "OwnershipFacet", "acceptOwnership");
      await E.move(key, "RhAccountsLinkFacet", "rhUnlinkWallet", [key]);
      for (let i = 1; i <= 7; i++) await E.move(E.accounts[i], "RhAccountsFacet", "rhJoin", [CAST_HANDLES[i], 3, "0x"]);
      // players: four wallet players joined last week (150), the week turns, they check in (60); twelve email players
      // check in this week (60). The all-time top is full with the cast's seven at 150 in it, so four email players are
      // off it, kept out by the cast (live's #18 and #20 before the deploy)
      const wallets: string[] = [];
      for (let k = 0; k < 4; k++) {
        const w = lc(getAddress("0x00000000000000000000000000000000005e4e" + (0x30 + k).toString(16)));
        E.kept.add(w);
        await E.rpc("hardhat_setBalance", [w, toBeHex(100n * E18)]);
        await E.move(w, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
        wallets.push(w);
      }
      const [, , endsAt] = await E.call("RhPointsViewFacet", "rhRaceWeek");
      const t = Number((await E.rpc("eth_getBlockByNumber", ["latest", false])).timestamp);
      await E.rpc("evm_increaseTime", [Number(endsAt) - t + 2 * 3600]);
      await E.rpc("evm_mine", []);
      for (const w of wallets) await E.move(w, "RhPointsFacet", "rhCheckIn");
      for (let k = 0; k < 12; k++) {
        await E.move(op, "RhAccountsFacet", "rhVouch", ["", 3, "0x", { wallet: ZERO_ADDRESS, deadline: 0n, signature: "0x" }]);
        const id = (await E.call("RhAccountsViewFacet", "rhAccountCount")) as bigint;
        await E.move(op, "RhAccountsFacet", "rhRelay", [id, iface("RhPointsFacet").encodeFunctionData("rhCheckIn")]);
      }
      [week] = await E.call("RhPointsViewFacet", "rhRaceWeek");
      up = createUpgrade({
        rpc: E.rpc,
        send: stepSend(E.queue),
        contracts,
        world: WORLD,
        accounts: () => E.accounts,
        isVisitor: (a: string) => lc(a) === claimer,
        save: { dir: E.dir, journal: path.join(E.dir, "journal.jsonl"), world: path.join(E.dir, "world.json") },
        powerSource: readPowerSource(ROOT),
        artifact: (n: string) => artifacts.readArtifact(n),
        log: (m: string) => E.logs.push(m),
        published: () => E.accounts,
      });
    });
    after(async () => E?.close());

    it("PRACTICE_UPGRADE marks the cast and the new house Send IDs, and every player is then where its points put it: the ones the cast kept off the all-time top fill the places the marks free", async function () {
      const castIds: number[] = [];
      for (let i = 1; i <= 7; i++) castIds.push(Number(await E.call("RhAccountsViewFacet", "rhAccountOf", [E.accounts[i]])));
      const before = await boardsNow(E, week);
      expect(before.allTime.length, "the all-time top is full").to.equal(20);
      expect(castIds.every((id) => before.allTime.includes(id)), "the cast hold seven of its places").to.equal(true);
      const count = Number(await E.call("RhAccountsViewFacet", "rhAccountCount"));
      const keptOff: number[] = [];
      for (let id = 1; id <= count; id++) if (!castIds.includes(id) && (await E.call("RhPointsViewFacet", "rhPointsOf", [BigInt(id)])) > 0n && !before.allTime.includes(id)) keptOff.push(id);
      expect(keptOff.length, "players the cast keep off the all-time top").to.equal(4);
      const res = await E.queue.serialized(() => up.run("all"));
      expect(res.done).to.deep.equal(["rally"]);
      for (const id of castIds) expect(await E.marked(id), `cast Send ID #${id}`).to.equal(true);
      const after = await boardsNow(E, week);
      for (const id of keptOff) expect(after.allTime, `Send ID #${id}, kept off by the cast before the step`).to.include(id);
      expect(after).to.deep.equal(await owedBoards(E, week));
      expect(E.logs.join("\n")).to.match(/moved again after the house's marks \(rhSettleDecay\)/);
      console.log(`      V14: Send IDs #${keptOff.join(", #")}, off the all-time top while the cast held seven places, are in it after the marks (${after.allTime.length} places, ${after.week.length} on this week's board)`);
    });
  });

  describe("round 7 (S1, S2 of round 6's review): leftover links on sendy.gg's shape, moved where the gate can't read the call", function () {
    let E: World;
    const claimer = lc(getAddress("0x00000000000000000000000000000000005e4d00"));
    // two visitors who linked published wallets into their Send IDs on 5965e75 (U12): V = {L, #19, #18, batcher BT},
    // V2 = {L2, #17, forwarder F2}
    let L: any, L2: any;
    let l = "", l2 = "", BT = "", F2 = "";
    let V = 0n, V2 = 0n;
    const deployOf = async (from: string, data: string) => lc((await E.rpc("eth_getTransactionReceipt", [await E.queue.serialized(() => E.queue.sendTransaction({ from, data }))])).contractAddress);
    before(async function () {
      E = await practiceWorld(4874, ["rally"]);
      E.kept.add(claimer);
      await E.rpc("hardhat_setBalance", [claimer, toBeHex(100n * E18)]);
      const key = E.accounts[0];
      await E.move(key, "RhAccountsFacet", "rhJoin", ["send", 3, "0x"]);
      await E.move(key, "RhAccountsLinkFacet", "rhLinkOffer", [claimer]);
      await E.move(claimer, "RhAccountsLinkFacet", "rhLinkAccept", [1n]);
      await E.move(key, "RhAccountsLinkFacet", "rhSetPrimary", [claimer]);
      await E.move(key, "OwnershipFacet", "transferOwnership", [claimer]);
      await E.move(claimer, "OwnershipFacet", "acceptOwnership");
      await E.move(key, "RhAccountsLinkFacet", "rhUnlinkWallet", [key]);
      for (let i = 1; i <= 7; i++) await E.move(E.accounts[i], "RhAccountsFacet", "rhJoin", [CAST_HANDLES[i], 3, "0x"]);
      const open = async (ip: string) => {
        const v = E.visitor(ip);
        const r = await v.go("POST", "/api/visitor", {});
        expect(r.status, r.text).to.equal(200);
        return { v, me: lc(r.json.visitor.address) };
      };
      ({ v: L, me: l } = await open("203.0.113.101"));
      ({ v: L2, me: l2 } = await open("203.0.113.102"));
      const link = async (from: string, id: bigint, wallet: string) => {
        await E.move(from, "RhAccountsLinkFacet", "rhLinkOffer", [getAddress(wallet)]);
        await E.move(wallet, "RhAccountsLinkFacet", "rhLinkAccept", [id]);
      };
      await E.move(l, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
      V = (await E.call("RhAccountsViewFacet", "rhAccountOf", [l])) as bigint;
      await link(l, V, E.accounts[19]);
      await link(l, V, E.accounts[18]);
      const Bt = mover("RhBatcher");
      BT = await deployOf(l, Bt.bytecode + new Interface(Bt.abi).encodeDeploy([E.D]).slice(2));
      await E.move(l, "RhAccountsLinkFacet", "rhLinkOffer", [getAddress(BT)]);
      await E.rpc("eth_getTransactionReceipt", [await E.queue.serialized(() => E.queue.sendTransaction({ from: l, to: BT, data: new Interface(Bt.abi).encodeFunctionData("batch", [[iface("RhAccountsLinkFacet").encodeFunctionData("rhLinkAccept", [V])]]) }))]);
      await E.move(l2, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
      V2 = (await E.call("RhAccountsViewFacet", "rhAccountOf", [l2])) as bigint;
      await link(l2, V2, E.accounts[17]);
      F2 = await deployOf(l2, forwarderInit(E.D));
      await E.move(l2, "RhAccountsLinkFacet", "rhLinkOffer", [getAddress(F2)]);
      await E.move(l2, "RhAccountsLinkFacet", "rhLinkAccept", [V2], F2);
      expect((await E.call("RhAccountsViewFacet", "rhAccount", [V])).wallets.length).to.equal(4);
      expect((await E.call("RhAccountsViewFacet", "rhAccount", [V2])).wallets.length).to.equal(3);
      // a day on, so the contracts' links may vouch (VOUCH_AGE); then the first visitor move heals the rest (#0, #8-#16)
      await E.rpc("evm_increaseTime", [2 * 86_400]);
      await E.rpc("evm_mine", []);
      await E.member("203.0.113.103");
      for (const i of [0, 8, 9, 10, 16]) expect((await E.call("RhAccountsViewFacet", "rhAccountOf", [E.accounts[i]])) > 0n, `#${i} healed`).to.equal(true);
    });
    after(async () => E?.close());

    it("S2: a visitor's Send ID whittled down to one published wallet as its primary (in one move, through a contract) is never judged the house's: the heal joins the freed #18, and V stays a visitor's, unmarked and under notHouse", async function () {
      const A = iface("RhAccountsLinkFacet");
      // the primary first, to the batcher (not a published wallet: the gate lets it)
      const p1 = await L.rpc("eth_sendTransaction", [{ from: l, to: E.D, data: A.encodeFunctionData("rhSetPrimary", [getAddress(BT)]) }]);
      expect(p1.result, JSON.stringify(p1)).to.match(/^0x[0-9a-f]{64}$/);
      // then one move through it: a name, #19 the primary, and every other wallet out (L, #18, the batcher itself)
      const calls = [
        iface("RhAccountsFacet").encodeFunctionData("rhSetHandle", ["vee_whittled"]),
        A.encodeFunctionData("rhSetPrimary", [getAddress(E.accounts[19])]),
        A.encodeFunctionData("rhUnlinkWallet", [getAddress(l)]),
        A.encodeFunctionData("rhUnlinkWallet", [getAddress(E.accounts[18])]),
        A.encodeFunctionData("rhUnlinkWallet", [getAddress(BT)]),
      ];
      const w = await L.rpc("eth_sendTransaction", [{ from: l, to: BT, data: new Interface(mover("RhBatcher").abi).encodeFunctionData("batch", [calls]) }]);
      expect(w.result, JSON.stringify(w)).to.match(/^0x[0-9a-f]{64}$/);
      const v = await E.call("RhAccountsViewFacet", "rhAccount", [V]);
      expect([...v.wallets].map(lc), "V is #19 alone now").to.deep.equal([E.accounts[19]]);
      expect(lc(v.primary)).to.equal(E.accounts[19]);
      // the next visitor move heals the freed #18 (its own Send ID, marked), and judges V by who founded it
      const x = await E.member("203.0.113.104");
      const own18 = (await E.call("RhAccountsViewFacet", "rhAccountOf", [E.accounts[18]])) as bigint;
      expect(own18 > 0n && own18 !== V, "#18 has a Send ID of its own").to.equal(true);
      expect(await E.marked(own18)).to.equal(true);
      expect(await E.marked(V), "V, a visitor's Send ID, is never marked the house's").to.equal(false);
      const rec = JSON.parse(readFileSync(path.join(E.dir, "world.json"), "utf8")).published;
      expect(rec.house, "nor recorded as the house's").to.not.include(Number(V));
      expect(rec.notHouse[getAddress(E.accounts[19])]?.id).to.equal(Number(V));
      expect(rec.notHouse[getAddress(E.accounts[19])]?.why).to.match(new RegExp(`which ${l} founded`));
      expect(x.account > 0n).to.equal(true);
    });

    it("S2: rhSetPrimary naming a published wallet is refused at the gate, a visitor's own move and a cast move alike", async function () {
      const A = iface("RhAccountsLinkFacet");
      const head = await E.block();
      const r = await L2.rpc("eth_sendTransaction", [{ from: l2, to: E.D, data: A.encodeFunctionData("rhSetPrimary", [getAddress(E.accounts[17])]) }]);
      expect(r.error?.data?.refusal?.name, JSON.stringify(r)).to.equal("PublishedWallet");
      expect(r.error?.message).to.match(/never made a Send ID's primary wallet/);
      expect(await E.block(), "nothing mined").to.equal(head);
      expect(lc((await E.call("RhAccountsViewFacet", "rhAccount", [V2])).primary)).to.equal(l2);
    });

    it("S1: moves A (frees #17 through a forwarder), B' (harmless) and B (links #17 through a contract that swallows the failure, its gas named) queued behind one step: B' and B are refused in the queue, #17 gets a Send ID of its own, never X's", async function () {
      const A = iface("RhAccountsLinkFacet");
      // X: a contract that forwards and swallows failures, with a Send ID of its own (its preflight of the link passes)
      const x = await E.member("203.0.113.105");
      const Sw = mover("RhSwallower");
      const dep = await x.v.rpc("eth_sendTransaction", [{ from: x.me, data: Sw.bytecode + new Interface(Sw.abi).encodeDeploy([E.D]).slice(2) }]);
      expect(dep.result, JSON.stringify(dep)).to.match(/^0x/);
      const FX: string = (await E.rpc("eth_getTransactionReceipt", [dep.result])).contractAddress;
      // its gas named: a call it swallows is estimated at what the swallowing costs, not the join
      const j = await x.v.rpc("eth_sendTransaction", [{ from: x.me, to: FX, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]), gas: "0x" + (1_500_000).toString(16) }]);
      expect(j.result, JSON.stringify(j)).to.match(/^0x/);
      const FXid = (await E.call("RhAccountsViewFacet", "rhAccountOf", [FX])) as bigint;
      expect(FXid > 0n).to.equal(true);
      const w17 = getAddress(E.accounts[17]);
      const consent = await E.consentOf(FXid, w17);
      expect(await E.call("RhAccountsViewFacet", "rhAccountOf", [w17]), "#17 still V2's").to.equal(V2);
      // one step holds the queue; A, B' and B line up behind it in that order
      const from = E.entered();
      const held = await E.hold();
      const a = L2.rpc("eth_sendTransaction", [{ from: l2, to: F2, data: A.encodeFunctionData("rhUnlinkWallet", [w17]) }]);
      await E.queuedTo(from, 1);
      const bp = x.v.rpc("eth_sendTransaction", [{ from: x.me, to: x.me, value: "0x0" }]);
      await E.queuedTo(from, 2);
      const b = x.v.rpc("eth_sendTransaction", [{ from: x.me, to: FX, data: A.encodeFunctionData("rhLinkWallet", [consent]), gas: "0x" + (3_000_000).toString(16) }]);
      await E.queuedTo(from, 3);
      held.release();
      await held.done;
      const [ra, rbp, rb] = await Promise.all([a, bp, b]);
      expect(ra.result, `A: ${JSON.stringify(ra)}`).to.match(/^0x[0-9a-f]{64}$/);
      expect(rbp.error?.data?.refusal?.name, `B': ${JSON.stringify(rbp)}`).to.equal("WorldSetup");
      expect(rb.error?.data?.refusal?.name, `B: ${JSON.stringify(rb)}`).to.equal("WorldSetup");
      // the heal B' started runs after them (its own turn of the queue: the join, then the mark)
      let own17 = 0n;
      for (let i = 0; i < 400; i++) {
        own17 = (await E.call("RhAccountsViewFacet", "rhAccountOf", [w17])) as bigint;
        if (own17 === FXid || (own17 && (await E.marked(own17)))) break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      expect(own17, "#17 is never X's").to.not.equal(FXid);
      expect(own17 > 0n && own17 !== V2, "#17 holds a Send ID of its own").to.equal(true);
      expect(await E.marked(own17)).to.equal(true);
      // and X plays on
      const ok = await x.v.rpc("eth_sendTransaction", [{ from: x.me, to: x.me, value: "0x0" }]);
      expect(ok.result, JSON.stringify(ok)).to.match(/^0x[0-9a-f]{64}$/);
    });
  });

  describe("V29: a claimed world whose save never ran the published step, served by this build (no PRACTICE_UPGRADE)", function () {
    let D: World;
    const claimer = lc(getAddress("0x00000000000000000000000000000000005e4d00"));
    before(async function () {
      D = await practiceWorld(4874, ["rally"]);
      D.kept.add(claimer);
      await D.rpc("hardhat_setBalance", [claimer, toBeHex(100n * E18)]);
      const key = D.accounts[0];
      // sendy.gg as 5965e75 left it: @send claimed, the cast joined, #0 and #8-19 with no Send ID, no `published` record
      await D.move(key, "RhAccountsFacet", "rhJoin", ["send", 3, "0x"]);
      await D.move(key, "RhAccountsLinkFacet", "rhLinkOffer", [claimer]);
      await D.move(claimer, "RhAccountsLinkFacet", "rhLinkAccept", [1n]);
      await D.move(key, "RhAccountsLinkFacet", "rhSetPrimary", [claimer]);
      await D.move(key, "OwnershipFacet", "transferOwnership", [claimer]);
      await D.move(claimer, "OwnershipFacet", "acceptOwnership");
      await D.move(key, "RhAccountsLinkFacet", "rhUnlinkWallet", [key]);
      for (let i = 1; i <= 7; i++) await D.move(D.accounts[i], "RhAccountsFacet", "rhJoin", [CAST_HANDLES[i], 3, "0x"]);
    });
    after(async () => D?.close());

    it("the first visitor move has the running server join #0 and #8-19 with Send IDs of their own and mark the house's, and goes through", async function () {
      const gone = [0, ...Array.from({ length: 12 }, (_, k) => k + 8)];
      for (const i of gone) expect(await D.call("RhAccountsViewFacet", "rhAccountOf", [D.accounts[i]]), `#${i} before`).to.equal(0n);
      expect(JSON.parse(readFileSync(path.join(D.dir, "world.json"), "utf8")).published, "no record").to.equal(undefined);
      const m = await D.member("203.0.113.95"); // its own rhJoin through the gate: refused on 283cddf (WorldSetup, for good)
      for (const i of gone) {
        const id = (await D.call("RhAccountsViewFacet", "rhAccountOf", [D.accounts[i]])) as bigint;
        expect(id > 0n, `#${i}`).to.equal(true);
        expect([...(await D.call("RhAccountsViewFacet", "rhAccount", [id])).wallets].map(lc), `#${i}'s own`).to.deep.equal([D.accounts[i]]);
        expect(await D.marked(id), `#${i} the house's`).to.equal(true);
      }
      expect(m.account > 0n).to.equal(true);
      const rec = JSON.parse(readFileSync(path.join(D.dir, "world.json"), "utf8")).published;
      expect(rec.house.length, "the cast and #0, #8-19").to.equal(20);
      expect(D.logs.filter((l) => /practice: self-heal: published account #\d+ /.test(l)).length).to.equal(13);
    });
  });
});

describe("U13: a new public world set up while sendrh.com can't be asked", function () {
  this.timeout(900_000);
  const keepEnv: Record<string, string | undefined> = {};
  /** sendrh.com's handles check: "down" answers 503; nobody of the cast's names is a member there. */
  const stub = { mode: "down" as "up" | "down", asks: 0, batches: [] as string[][] };
  let handles: Server;
  let C: World;
  let connectDir = "";

  before(async function () {
    handles = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        stub.asks++;
        stub.batches.push(JSON.parse(b || "{}").handles ?? []);
        if (stub.mode === "down") return void res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: "down" }));
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ taken: (JSON.parse(b || "{}").handles ?? []).filter((h: string) => h.toLowerCase() === "bob") }));
      });
    });
    await new Promise<void>((ok) => handles.listen(0, "127.0.0.1", ok));
    connectDir = mkdtempSync(path.join(os.tmpdir(), "published-connect-"));
    const clientFile = path.join(connectDir, "sendrh-client.json");
    writeFileSync(clientFile, JSON.stringify({ client_id: "sendy.gg", secret: "cd".repeat(32) }), { mode: 0o600 });
    chmodSync(clientFile, 0o600);
    const env = { ...PUBLIC_ENV, SENDRH_CLIENT_FILE: clientFile, SENDRH_CONNECT_BASE: `http://127.0.0.1:${(handles.address() as any).port}` };
    for (const [k, v] of Object.entries(env)) {
      keepEnv[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    contracts ??= {};
    const all = new Set([...EXTRA, ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])]);
    for (const name of all) {
      if (contracts[name]) continue;
      const a = await artifacts.readArtifact(name);
      contracts[name] = { abi: a.abi, bytecode: a.bytecode };
    }
    names ??= new Map();
    for (const f of [...WORLD.core.facets, ...WORLD.modules.flatMap((m) => m.facets)]) iface(f).forEachFunction((fn) => names.set(fn.selector, fn.name));
    // 43f828f's code on an earlier outage: cast member #6 (Merlina) already holds a Send ID with no @handle
    C = await practiceWorld(4874, [], { retryMs: 250, before: async (w) => void (await w.rpc("eth_getTransactionReceipt", [await w.rpc("eth_sendTransaction", [{ from: w.accounts[6], to: w.manifest.diamond, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]) }])])) });
  });
  after(async function () {
    await C?.close();
    await new Promise((ok) => handles?.close(ok));
    if (connectDir) rmSync(connectDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(keepEnv)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  });

  it("no cast member joins with no @handle while sendrh.com is down (visitor moves wait with them); with it back, the server's own retry joins them with their @handles and gives the one that already held none its own, no page load needed", async function () {
    const castIds = async () => Promise.all(C.accounts.slice(1, 8).map(async (a) => Number(await C.call("RhAccountsViewFacet", "rhAccountOf", [a]))));
    expect((await castIds())[5], "#6 joined before, with no handle").to.be.greaterThan(0);
    const from = C.journal.length;
    const v = C.visitor("203.0.113.80");
    const r = await v.go("POST", "/api/visitor", {}); // @send's setup, during the outage
    expect(r.status, r.text).to.equal(200);
    const me: string = r.json.visitor.address;
    expect(stub.asks, "sendrh.com was asked").to.be.greaterThan(0);
    // round 7 (the V18 side effect): the waiting cast's names go to sendrh.com in ONE request, not one each, so a
    // hanging sendrh.com holds the step for one timeout
    const castNames = ["Sendy", "Rugger", "PaperHands", "DiamondDave", "FarmerSend", "PepeTheHodler"];
    expect(stub.batches[0], "the first ask: every waiting cast member's name at once").to.have.members(castNames);
    for (const b of stub.batches) if (b.includes("Sendy")) expect(b, "never one name at a time").to.have.members(castNames);
    const during = await castIds();
    expect(during.map((id, k) => (k === 5 ? 1 : id)), "cast #1-5 and #7 wait: no Send ID").to.deep.equal([0, 0, 0, 0, 0, 1, 0]);
    for (const i of [8, 9, 10, 19]) expect(await C.call("RhAccountsViewFacet", "rhAccountOf", [C.accounts[i]]), `#${i} joined`).to.not.equal(0n);
    expect(C.logs.join("\n")).to.match(/practice: published account #1 \(0x[0-9a-fA-F]{40}\) waits for its Send ID: its @Sendy can't be checked with SendRH\.com now/);
    // the gate keeps visitor moves back meanwhile: a world where a published account has no Send ID takes none
    const j = await v.rpc("eth_sendTransaction", [{ from: me, to: me, value: "0x0" }]);
    expect(j.error?.data?.refusal?.name, JSON.stringify(j)).to.equal("WorldSetup");
    // sendrh.com back; nobody loads a page: the server's retry (every 250 ms here) does it
    const asked = stub.asks;
    stub.mode = "up";
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000) {
      const ids = await castIds();
      const named = await Promise.all(ids.map(async (id) => (id ? String((await C.call("RhAccountsViewFacet", "rhAccount", [BigInt(id)])).handle) : "")));
      // (and marked the house's: that is the retry's last step, a moment after the handles on a busy machine)
      const marked = await Promise.all(ids.map(async (id) => (id ? await C.marked(id) : false)));
      if (ids.every(Boolean) && named.every(Boolean) && marked.every(Boolean)) break;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect(stub.asks, "asked again with no page load").to.be.greaterThan(asked);
    const ids = await castIds();
    for (const [k, id] of ids.entries()) {
      expect(id, `cast #${k + 1}`).to.be.greaterThan(0);
      expect((await C.call("RhAccountsViewFacet", "rhAccount", [BigInt(id)])).handle, `cast #${k + 1}'s handle`).to.equal(CAST_HANDLES[k + 1]);
      expect(await C.marked(id), `cast #${k + 1} is the house's`).to.equal(true);
    }
    // never a cast rhJoin with no handle from this setup on; #6's name came by rhSetHandle, from its own wallet
    const sel = iface("RhAccountsFacet").getFunction("rhJoin")!.selector;
    const castJoins = C.journal.slice(from).filter((e) => String(e.p?.data ?? "").startsWith(sel) && C.accounts.slice(1, 8).includes(lc(e.p.from)));
    expect(castJoins.map((e) => iface("RhAccountsFacet").decodeFunctionData("rhJoin", e.p.data)[0])).to.deep.equal(["Sendy", "Rugger", "PaperHands", "DiamondDave", "FarmerSend", "PepeTheHodler"]);
    const setSel = iface("RhAccountsFacet").getFunction("rhSetHandle")!.selector;
    const sets = C.journal.slice(from).filter((e) => String(e.p?.data ?? "").startsWith(setSel));
    expect(sets.map((e) => [lc(e.p.from), iface("RhAccountsFacet").decodeFunctionData("rhSetHandle", e.p.data)[0]])).to.deep.equal([[C.accounts[6], "Merlina"]]);
    // the house list is re-recorded once the marks' logs settle (owner.houseChanged waits up to 2 s): a busy machine is slower
    for (const t0 = Date.now(); Date.now() - t0 < 15_000 && !ids.every((id) => C.manifest.published.house.includes(id)); ) await new Promise((ok) => setTimeout(ok, 200));
    expect(C.manifest.published.house).to.include.members(ids);
    // and the visitor plays, with the Send ID the server makes for them (the page's own rhJoin is refused since
    // 2026-12-15: one Send ID, SendRH.com's; sendrh-connect.mjs ensureSendId)
    const page = await v.rpc("eth_sendTransaction", [{ from: me, to: C.D, data: iface("RhAccountsFacet").encodeFunctionData("rhJoin", ["", 3, "0x"]) }]);
    expect(page.error?.data?.refusal?.name, JSON.stringify(page)).to.equal("SendIdIsSendRH");
    await C.move(me, "RhAccountsFacet", "rhJoin", ["", 3, "0x"]);
    const ok = await v.rpc("eth_sendTransaction", [{ from: me, to: C.D, data: iface("SendlingFacet").encodeFunctionData("sendlingClaimStarter", []) }]);
    expect(ok.result, JSON.stringify(ok)).to.match(/^0x[0-9a-f]{64}$/);
  });
});

function existsOwnerCode(dir: string) {
  try {
    readFileSync(path.join(dir, "owner", "OWNER-CODE.txt"));
    return true;
  } catch {
    return false;
  }
}
