/**
 * Send: Diamond Forge — the local game server.
 *
 * The game plays on one of two chains, chosen on the title screen:
 *   - Robinhood Chain Testnet (game/testnet.mjs): the world deployed once by
 *     scripts/deploy-testnet.ts; players sign in their own wallets and the
 *     server only forwards reads and signs the cast's moves.
 *   - The practice chain: a private in-process Hardhat chain (chain id 31337;
 *     nothing leaves this machine), with a time machine. A fresh save builds
 *     the same world as the testnet (lib/forge-world.ts) before the first
 *     page loads. The browser never holds a key: it sends
 *     `eth_sendTransaction` from the chain's built-in test accounts.
 *
 * It serves the game from game/public and proxies JSON-RPC: /rpc for the
 * practice chain, /rpc/testnet for the testnet.
 *
 * Who may use it: this machine, and in public mode (PUBLIC_ORIGIN set, see
 * game/PUBLIC.md) visitors through that origin. It listens on 127.0.0.1 (HOST),
 * refuses other Host and Origin headers (DNS rebinding, other sites), and the
 * routes that act with no session at all (LOCAL_ONLY below: the practice chain's
 * signing /rpc, the time machine, resets, saves, the testnet cast's signer, the
 * cast's words) are this machine's page's only (isLocal: a loopback peer, no
 * proxy in between). A visitor reaches game/gate/ instead: read-only JSON-RPC,
 * cast moves only for a signed-in Send ID and only what the game's places send,
 * a practice account of their own, and saves keyed by who they are.
 *
 * Saving: every block the game produces (each transaction, mined or
 * reverted, and every time-machine jump) is appended to
 * game/.save/journal.jsonl together with the block's timestamp. On the next
 * start the journal is replayed against a fresh chain with the same
 * timestamps, so every contract comes back at the same address with the same
 * state. Then the chain clock moves forward by the real time that passed while
 * the server was off, so staking and farm rewards keep accruing between
 * sessions. Player progress (XP, streaks, quests) is game/.save/progress.json.
 *
 * Privacy (game/PRIVACY.md): each save (game/.save, game/.testnet) has its own keyring in
 * <save>/keys/ (game/sendrh/keyring.mjs). Personal data in it is encrypted at rest (the list is
 * game/sendrh/atrest.mjs), migrated when the server starts and re-encrypted at every key rotation
 * (checked every few minutes). No IP address is written anywhere: rate limits count a day-keyed
 * tag held in memory (util.ipTag), and every line this process logs goes through a scrub
 * (sendrh/privacy.mjs) that takes out IPs, emails, cookies and secrets.
 *
 *   npm run game            # builds the contracts, then serves http://127.0.0.1:4747
 *   PORT=5000 npm run game
 */
import { createServer } from "node:http";
import v8 from "node:v8";
import { PerformanceObserver } from "node:perf_hooks";
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { artifacts, network } from "hardhat";
import { Interface, getAddress } from "ethers";

import { forgeWorld } from "../lib/forge-world.ts";
import { createUpgrade, readPowerSource } from "./upgrade.mjs";
import { holdSave, releaseSave } from "./save-lock.mjs";
import { LATER } from "./gate/later.mjs";
import { createPages } from "./gate/pages.mjs";
import { inDevFolder, streamFile } from "./gate/static.mjs";
import { TESTNET, castMove, handleTestnetRpc, readPlayer, signedSend, testnetManifest, testnetRead, testnetState, testnetWorld, upstream, writePlayer } from "./testnet.mjs";
import { createRh } from "./sendrh/index.mjs";
import { GAME_SOCKETS, createMeta } from "./meta/index.mjs";
import { createPracticeQueue, stepSend, wireMoveHooks } from "./practice-queue.mjs";
import { keeperLimits } from "./meta/sendlings.mjs";
import { LOCAL_OPERATOR_INDEX } from "./sendrh/chain.mjs";
import { isLocal, privateDir } from "./sendrh/util.mjs";
import { maintain, migrateSave, readSealedJson, sealText } from "./sendrh/atrest.mjs";
import { closeKeyring, keyDirOf, openKeyring } from "./sendrh/keyring.mjs";
import { installLogScrub } from "./sendrh/privacy.mjs";
import { readConfig } from "./gate/config.mjs";
import { createGate } from "./gate/index.mjs";
import { tidyUrl } from "./gate/http.mjs";
import { listenOn } from "./gate/listen.mjs";
import { cloudflareViews, createSiteStats } from "./gate/stats.mjs";
import { pocketCodeOf } from "./gate/cast.mjs";
import { syncAbout } from "./tools/about-sync.mjs";
import { OWNER_LANDS, resolve as resolveRoute } from "./public/js/routes.js";
const OWNER_LAND_WORDS = new Set(OWNER_LANDS);

const GAME = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(GAME, "..");
const PUBLIC = path.join(GAME, "public");
const SAVE = process.env.SEND_GAME_SAVE ?? path.join(GAME, ".save");
const JOURNAL = path.join(SAVE, "journal.jsonl");
const PROGRESS = path.join(SAVE, "progress.json");
const GENESIS = path.join(SAVE, "genesis.json");
const WORLD_FILE = path.join(SAVE, "world.json"); // the practice world's manifest, written once it is built
const FORGING = path.join(SAVE, "forging"); // present while the world is being built
const PORT = Number(process.env.PORT ?? 4747);
const FRONT_PORT = Number(process.env.FRONT_PORT) || PORT;
// the build this server runs: game/.build, the commit sendy.gg's deploy checked out (game/ops/live-switch.sh writes it);
// /api/config says it, and an open page whose build it isn't refreshes itself (js/engine/update.js). None here: no refresh.
const BUILD = (() => {
  try {
    const b = readFileSync(path.join(PROJECT, "game", ".build"), "utf8").trim();
    return /^[\w.-]{1,64}$/.test(b) ? b : null;
  } catch {
    return null;
  }
})(); // the port in front of this one (sendy.gg's relay: game/ops/relay.mjs)
/** Public mode (game/PUBLIC.md): off unless PUBLIC_ORIGIN is set. */
const CFG = readConfig();
// the Sendlings keeper's day limits (meta/sendlings.mjs): a figure the operator set but the server can't read
// ("100k") stops the server here rather than leaving the old limit in force without a word
try {
  keeperLimits(process.env);
} catch (e) {
  console.error(`refusing to start: ${e.message}`);
  process.exit(1);
}
const HOST = CFG.bind;
/**
 * The sandboxed public instance (game/ops/public-run.sh) sets PUBLIC_ONLY=1: a request that would count
 * as this machine's page (isLocal) is turned away, so nothing on this machine reaches the public world's
 * owner routes (reset, time machine, signing as the owner) through 127.0.0.1. Visitors are unchanged.
 */
const PUBLIC_ONLY = CFG.public && process.env.PUBLIC_ONLY === "1";
const MAX_BODY = 4 * 1024 * 1024;
/**
 * The most JSON-RPC calls one batch may hold. On the testnet each call can reach the shared testnet RPC
 * (testnet.mjs caches and queues them, six at a time), so it is kept just above the biggest batch the page
 * sends: the Watchtower's pause flags, one per module (53 today; chunking that read would allow 50). The
 * practice chain is in-process, with nothing upstream to amplify: the Crier reads 100 blocks at once there.
 */
const MAX_BATCH = { "/rpc": 200, "/rpc/testnet": 64 };
let progressWrites = Promise.resolve();

/**
 * Routes that act with no session, for this machine only (isLocal: a loopback peer, no proxy headers).
 * They sign as the practice chain's accounts 0-8 (the owner among them) or as the testnet cast (ETH sends
 * included), move the practice chain's clock, reset it, or read and write players' saves. They are open
 * to the page on this machine BECAUSE nothing else can reach them: the bind address, the Host and Origin
 * checks and this list. Serving the game to other players means giving these real authentication first
 * (game/TESTNET.md, "Serving the game to other machines"); the SendRH routes that already ask for a
 * session (game/sendrh/) stay open to sessions.
 */
const LOCAL_ONLY = (p) => p === "/rpc" || p === "/rpc/testnet" || p === "/api/time" || p === "/api/reset" || p === "/api/progress" || p === "/api/rh/cast/content";

/** Contracts the game may deploy, beyond the ones lib/world.json lists. */
const EXTRA_CONTRACTS = [
  "MockSendToken",
  "SendFaucet",
  "Send",
  "ImmutableSend",
  "DiamondInit",
  "DiamondMultiInit",
  "ExampleFacetA",
  "ExampleFacetB",
  "ExampleInit",
  "RevertingInit",
  "PayableInit",
  "ObservingInit",
  "TestMemeToken",
  "MockV2Factory",
  "MockV2Pair",
];

/** JSON-RPC methods the browser may call. Everything else is refused. */
const READ_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "web3_clientVersion",
  "eth_accounts",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_getTransactionByHash",
  "eth_getTransactionReceipt",
  "eth_getLogs",
  "eth_call",
  "eth_estimateGas",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
]);

installLogScrub(); // every line this process logs: no IPs, emails, cookies or secrets (sendrh/privacy.mjs)
const log = (...a) => console.log(`[forge ${new Date().toISOString().slice(11, 19)}]`, ...a);

/**
 * SEND_MEMORY_LOG_MS=<ms> (G3 of round 4: how much heap the live upgrade and the restart really take): the V8 heap is
 * sampled every <ms> (and after every garbage collection), and "[memory] ..." lines log its peaks as they grow by a
 * tenth, the heap's limit (what NODE_OPTIONS left it), and, at "is running at" and at exit, the peaks so far with the
 * memory outside the heap (Buffers) and the process's own peak RSS (getrusage). Off by default; game/ops/public-run.sh
 * passes it through.
 */
const MEMORY_MS = Number(process.env.SEND_MEMORY_LOG_MS ?? 0);
const memory = (() => {
  if (!(MEMORY_MS > 0)) return { report: () => {} };
  const MB = (b) => Math.round(b / 1048576);
  const peak = { used: 0, committed: 0, rss: 0, external: 0 };
  let said = 0;
  const limit = v8.getHeapStatistics().heap_size_limit;
  const sample = () => {
    const h = v8.getHeapStatistics();
    const m = process.memoryUsage();
    const rss = m.rss;
    peak.used = Math.max(peak.used, h.used_heap_size);
    peak.committed = Math.max(peak.committed, h.total_heap_size);
    peak.rss = Math.max(peak.rss, rss);
    peak.external = Math.max(peak.external, m.external);
    if (peak.used > said * 1.1) {
      said = peak.used;
      log(`[memory] heap used peaked at ${MB(peak.used)} MB (committed ${MB(peak.committed)} MB, limit ${MB(limit)} MB), rss ${MB(rss)} MB`);
    }
  };
  setInterval(sample, MEMORY_MS).unref();
  new PerformanceObserver(sample).observe({ entryTypes: ["gc"] });
  const report = (when) => {
    sample();
    log(`[memory] ${when}: peak heap used ${MB(peak.used)} MB, peak heap committed ${MB(peak.committed)} MB, heap limit ${MB(limit)} MB, peak external (buffers outside the heap) ${MB(peak.external)} MB, peak rss ${MB(Math.max(peak.rss, process.resourceUsage().maxRSS * 1024))} MB (the rest of rss is native: the in-process chain)`);
  };
  log(`[memory] sampling every ${MEMORY_MS} ms; heap limit ${MB(limit)} MB (NODE_OPTIONS ${process.env.NODE_OPTIONS ? `"${process.env.NODE_OPTIONS}"` : "unset: Node's default"})`);
  process.on("exit", () => report("at exit"));
  return { report };
})();

// ---------------------------------------------------------------------------
// the chain
// ---------------------------------------------------------------------------

let conn; // the current Hardhat network connection
let accounts = [];
let restoredEntries = 0;
let saveId = ""; // which world the save belongs to (its genesis date); progress from another is refused
let divergences = 0;

const rpc = (method, params = []) => conn.provider.request({ method, params });
const hexToNum = (h) => Number(BigInt(h));

/**
 * The practice chain's one queue (practice-queue.mjs): state changes one at a time, each transaction journaled, and
 * the Sendlings keeper's hooks around every step (wireMoveHooks, once the meta half is made below): before each step
 * every due roll is settled (and a roll committed in the head block gets its seed block from the operator first), and
 * each mined move's rolls are learnt from its receipt, so no queue of visitor moves can push a roll past its 256-block
 * window (#3/#4 of the f4d8199 check). The hooks are on before PRACTICE_UPGRADE runs at boot (between each of its
 * transactions too) and stay on while the queue drains at shutdown (R14, the owner's decision).
 */
const queue = createPracticeQueue({ rpc: (method, params) => rpc(method, params), accounts: () => accounts, isVisitor: (a) => gate.isVisitorAccount(a), record, log });
const { serialized, sendTransaction, impersonate } = queue;

async function latestBlock() {
  return rpc("eth_getBlockByNumber", ["latest", false]);
}


/**
 * A practice visitor's play money (public mode): their balance raised by `wei`, journaled (the
 * entry mines no block; a replay sets the same balance at the same point).
 */
async function fundBalance(address, wei) {
  return serialized(async () => {
    const a = String(address).toLowerCase();
    const v = "0x" + (BigInt(await rpc("eth_getBalance", [a, "latest"])) + BigInt(wei)).toString(16);
    await rpc("hardhat_setBalance", [a, v]);
    await record({ k: "fund", a, v }, (await latestBlock()).number);
  });
}

/** Moves the chain clock forward and mines a block (the time machine). */
async function timeTravel(seconds, { journal = true } = {}) {
  const s = Math.max(1, Math.floor(seconds));
  const before = await latestBlock();
  await rpc("evm_setNextBlockTimestamp", [hexToNum(before.timestamp) + s]);
  await rpc("evm_mine", []);
  const after = await latestBlock();
  if (journal) await record({ k: "time", s }, after.number);
  return hexToNum(after.timestamp);
}

async function record(entry, blockNumberHex) {
  const block = await rpc("eth_getBlockByNumber", [blockNumberHex, false]);
  const line = JSON.stringify({ ...entry, ts: hexToNum(block.timestamp), n: hexToNum(block.number), h: block.hash, w: Date.now() });
  await mkdir(SAVE, { recursive: true, mode: 0o700 });
  await appendFile(JOURNAL, line + "\n", { mode: 0o600 });
}

/**
 * The save's genesis date. Every replay starts from the same genesis block,
 * so with the journal's timestamps it mines the very same blocks: block
 * hashes, which some fights are settled with, come out identical too. A save
 * from before this file existed gets a genesis just before its first entry.
 */
async function genesisDate() {
  try {
    return JSON.parse(await readFile(GENESIS, "utf8")).date;
  } catch {}
  let seconds = Math.floor(Date.now() / 1000);
  if (existsSync(JOURNAL)) {
    const first = (await readFile(JOURNAL, "utf8")).split("\n").find(Boolean);
    try {
      seconds = JSON.parse(first).ts - 60;
    } catch {}
  }
  const date = new Date(seconds * 1000).toISOString();
  await mkdir(SAVE, { recursive: true, mode: 0o700 });
  await writeFile(GENESIS, JSON.stringify({ date }) + "\n", { mode: 0o600 });
  return date;
}

const standingBy = (pid) => log(`standing by: server ${pid} has this save; this one takes it over when it stops`);
async function startChain() {
  // A save from before the world was built for the player (the page used to
  // build it), or one whose build was cut off, is set aside and started again.
  if (existsSync(SAVE) && (existsSync(FORGING) || (existsSync(JOURNAL) && !existsSync(WORLD_FILE)) || (await worldIsOutdated()))) {
    // A public world is everyone's progress: it is never started again by surprise (a module added without
    // `optional`, a build cut short). The server stops instead, and only PRACTICE_RESET=1 sets the save aside.
    if (CFG.public && process.env.PRACTICE_RESET !== "1") {
      log(`STOPPED: this public save (${SAVE}) would have to start again (its world predates a module that isn't optional in lib/world.json, or its build was cut short). Nothing was changed. Mark new modules optional and cut them in with PRACTICE_UPGRADE (game/PUBLIC.md), or start again on purpose with PRACTICE_RESET=1.`);
      process.exit(78);
    }
    await holdSave(SAVE, { onWait: standingBy }); // (never set aside a save another server still has)
    const to = `${SAVE}-backup-${Date.now()}`;
    await rename(SAVE, to);
    log(`set aside an older save as ${path.basename(to)}: the world it was built from has changed, so it starts again`);
  }
  saveId = await genesisDate();
  // the chain itself: the slow part of a start (most of a minute on a busy machine), needing nothing of the save but
  // its genesis date, which never changes
  conn = await network.create({ override: { initialDate: saveId } });
  accounts = (await rpc("eth_accounts")).map((a) => a.toLowerCase());
  queue.impersonated.clear();
  restoredEntries = 0;
  divergences = 0;
  // one server per save (save-lock.mjs): the next build, started beside the live one (game/ops/live-switch.sh), has
  // made its slow start by now (the imports, the chain) and waits here until the live one has stopped; then the journal
  // below is all of it, and the handover is only its replay
  await holdSave(SAVE, { onWait: standingBy });
  if (!existsSync(JOURNAL)) return;

  const lines = (await readFile(JOURNAL, "utf8")).split("\n").filter(Boolean);
  log(`restoring ${lines.length} saved blocks...`);
  let last;
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue; // a torn final line after a crash
    }
    const head = await latestBlock();
    if (e.ts > hexToNum(head.timestamp)) await rpc("evm_setNextBlockTimestamp", [e.ts]);
    if (e.k === "time") {
      await rpc("evm_mine", []);
    } else if (e.k === "fund") {
      await rpc("hardhat_setBalance", [e.a, e.v]); // a practice visitor's play money (no block)
    } else if (e.k === "tx") {
      try {
        const from = String(e.p?.from ?? "").toLowerCase();
        if (from && !accounts.includes(from)) await impersonate(from); // a practice visitor's own move
        const hash = await rpc("eth_sendTransaction", [e.p]);
        if (e.c) {
          const r = await rpc("eth_getTransactionReceipt", [hash]);
          if (String(r?.contractAddress).toLowerCase() !== e.c.toLowerCase()) divergences++;
        }
        if (!e.ok) divergences++;
      } catch {
        if (e.ok) divergences++;
      }
    }
    const now = await latestBlock();
    // Same block number and, for entries that recorded it, the same block hash
    // (anything settled from a block hash depends on it).
    if (hexToNum(now.number) !== e.n || (e.h && now.hash !== e.h)) divergences++;
    restoredEntries++;
    last = e;
  }
  if (divergences) log(`WARNING: ${divergences} saved blocks replayed differently; the save may have been made with other contract code`);

  // The world kept turning while the server was off.
  if (last) {
    const away = Math.floor((Date.now() - last.w) / 1000);
    if (away > 0) {
      await timeTravel(away);
      log(`advanced the chain clock by ${Math.round(away / 60)} min of real time away`);
    }
  }
  log(`restored ${restoredEntries} blocks; chain is at block ${hexToNum((await latestBlock()).number)}`);
}

const pidFiles = new Set();
process.on("exit", () => {
  releaseSave(SAVE);
  for (const f of pidFiles) {
    try {
      unlinkSync(f);
    } catch {}
  }
});
/** The practice save's keyring (asked for each time: a reset starts a new one). */
const practiceKeys = () => openKeyring(keyDirOf(SAVE));
const keyNews = (did) =>
  [did.index && `index epoch ${did.index}`, did.data && `data key ${did.data}`, did.dropped.length && `dropped data key ${did.dropped.join(", ")}`, did.droppedEpochs.length && `dropped index epoch ${did.droppedEpochs.join(", ")}`].filter(Boolean).join("; ");

/**
 * A save brought to its keyring before anything opens it (game/PRIVACY.md): the folder made this
 * account's only, every store and file encrypted under the current key (a save from before the ring
 * migrates here, once), and a rotation run if one is due. Counts only, never a value.
 */
function prepareSave(root, name) {
  if (!existsSync(root)) return;
  privateDir(root);
  for (const f of readdirSync(root)) if (statSync(path.join(root, f)).isFile()) chmodSync(path.join(root, f), 0o600); // the journal, the world, the progress
  const keys = openKeyring(keyDirOf(root));
  // this server owns the save's keys now: game/tools/privacy-migrate.mjs refuses to run beside it
  writeFileSync(path.join(keyDirOf(root), "server.pid"), String(process.pid), { mode: 0o600 });
  pidFiles.add(path.join(keyDirOf(root), "server.pid"));
  const st = migrateSave(root, keys);
  if (st.rewritten || st.flipped) log(`keys (${name}): encrypted ${st.rewritten} value(s) at rest (${st.plaintext} were in the clear, ${st.legacy} under the old store keys), moved ${st.flipped} index(es)${st.unreadable ? `; ${st.unreadable} no key opens were left as they are` : ""}`);
  const did = maintain(root, keys);
  if (did.data || did.index || did.dropped.length) log(`keys (${name}): ${keyNews(did)}`);
}

/** A practice world built before modules were added to lib/world.json (it would lack them). */
async function worldIsOutdated() {
  if (!existsSync(WORLD_FILE)) return false;
  try {
    const built = JSON.parse(await readFile(WORLD_FILE, "utf8"));
    // an `optional` module (lib/world.json) comes with the next fresh build: a save without it keeps playing
    const want = JSON.parse(await readFile(path.join(PROJECT, "lib", "world.json"), "utf8")).modules.filter((m) => !m.optional).map((m) => m.id);
    return want.some((id) => !(id in (built.modules ?? {}))) || !built.weth;
  } catch {
    return true;
  }
}

/** Starts (or restores) the practice chain, and builds its world if the save is new. */
async function startPracticeChain() {
  await startChain();
  if (!existsSync(WORLD_FILE)) await serialized(forgeLocalWorld);
}

/**
 * PRACTICE_UPGRADE (game/upgrade.mjs, PUBLIC.md "Upgrading a practice world in place"): "plan" logs what cutting the
 * optional modules this save lacks would do; a list of their ids does it, journaled, before the server listens.
 */
/**
 * Round 7, H7: before the upgrade sends anything, the handle log's walked-to mark is set at the log walker's saved cursor
 * (the pre-upgrade one) if this save has none yet, so names set after it are judged even when the switch rolls back to
 * an older build before this build's walker ever ran (sendrh/indexer.mjs markTracked).
 */
function markHandlesBeforeUpgrade() {
  try {
    if (rh.net("local").markHandles()) log("upgrade: the handle log's mark is set at the log walker's saved cursor before anything is sent");
  } catch (e) {
    log(`upgrade: the handle log's mark couldn't be set (${e.message ?? e}): names set during a rollback before this build's first walk would not be judged`);
  }
}
async function upgradePractice() {
  // PRACTICE_UPGRADE, or a deploy's one-time ask for this build: game/ops/live-switch.sh writes
  // <save>/deploy-upgrade-<build> before this server starts; it runs as the server takes the save, then the file goes,
  // so a restart later never runs it again
  const asked = BUILD ? path.join(SAVE, `deploy-upgrade-${BUILD}`) : null;
  let want = (process.env.PRACTICE_UPGRADE ?? "").trim();
  const once = !want && asked && existsSync(asked);
  if (once) want = readFileSync(asked, "utf8").trim() || "all";
  if (!want || !existsSync(WORLD_FILE)) return false;
  const { contracts, world } = await gameArtifacts();
  // each of its transactions after the keeper's before-hook (R14): a long upgrade can't carry an open roll past its window
  // on the public game, the published accounts' own Send IDs too (game/published.mjs): a one-time step, recorded
  const up = createUpgrade({ rpc, send: stepSend(queue), contracts, world, accounts: () => accounts, isVisitor: (a) => gate.isVisitorAccount(a), save: { dir: SAVE, journal: JOURNAL, world: WORLD_FILE }, powerSource: readPowerSource(PROJECT), artifact: (name) => artifacts.readArtifact(name), root: PROJECT, log, published: CFG.public && CFG.practice ? () => accounts : null, handleGuard: (h) => (gate?.handleGuard ? gate.handleGuard(h, {}, { outage: "throw" }) : null), beforeSend: () => markHandlesBeforeUpgrade() });
  try {
    await serialized(() => up.run(want));
  } catch (e) {
    log(`upgrade stopped: ${e.message}. The world plays on as it is; the copy of the journal and world.json (if one was made) is in the save's upgrade-… folder`);
  } finally {
    if (once) {
      try {
        unlinkSync(asked);
      } catch {}
    }
  }
  return true;
}

/** Builds the whole world on a fresh practice chain: the same recipe the testnet got. */
async function forgeLocalWorld() {
  const { contracts } = await gameArtifacts();
  const ifaces = {};
  const iface = (name) => {
    if (!contracts[name]) throw new Error(`no artifact ${name}`);
    return (ifaces[name] ??= new Interface(contracts[name].abi));
  };
  const deployer = accounts[0];
  const mined = async (tx) => {
    const hash = await sendTransaction({ from: deployer, ...tx });
    const rc = await rpc("eth_getTransactionReceipt", [hash]);
    if (hexToNum(rc.status) !== 1) throw new Error(`a world-building transaction reverted (${hash})`);
    return rc;
  };
  const toHex = (v) => "0x" + BigInt(v).toString(16);
  const runner = {
    deployer: getAddress(deployer),
    deploy: async (key, name, args = []) => getAddress((await mined({ data: contracts[name].bytecode + iface(name).encodeDeploy(args).slice(2) })).contractAddress),
    send: async (key, c) => void (await mined({ to: c.to, data: iface(c.contract).encodeFunctionData(c.fn, c.args ?? []), ...(c.value ? { value: toHex(c.value) } : {}) })),
    pay: async (key, to, value) => void (await mined({ to, value: toHex(value) })),
    read: async (to, contract, fn, args = []) => {
      const out = await rpc("eth_call", [{ from: deployer, to, data: iface(contract).encodeFunctionData(fn, args) }, "latest"]);
      const r = iface(contract).decodeFunctionResult(fn, out);
      return r.length === 1 ? r[0] : r;
    },
    iface,
    log: () => {},
  };
  const started = Date.now();
  await mkdir(SAVE, { recursive: true, mode: 0o700 });
  await writeFile(FORGING, "", { mode: 0o600 });
  log("building the world on the fresh practice chain...");
  const manifest = await forgeWorld(runner, {
    net: "local",
    chainId: hexToNum(await rpc("eth_chainId")),
    cast: accounts.slice(1, 8).map((a) => getAddress(a)),
    operator: getAddress(accounts[LOCAL_OPERATOR_INDEX]), // SendRH's operator (game/sendrh/), never in the cast
    // FORGE_WITHOUT=party: a fresh world without these optional modules, to rehearse PRACTICE_UPGRADE (game/upgrade.mjs)
    without: (process.env.FORGE_WITHOUT ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  });
  await writeFile(WORLD_FILE, JSON.stringify(manifest, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n", { mode: 0o600 });
  await rm(FORGING);
  log(`built ${Object.keys(manifest.modules).length} modules in ${((Date.now() - started) / 1000).toFixed(1)} s; the diamond is ${manifest.diamond}`);
}

// ---------------------------------------------------------------------------
// artifacts
// ---------------------------------------------------------------------------

let artifactCache;

async function gameArtifacts() {
  if (artifactCache) return artifactCache;
  const world = JSON.parse(await readFile(path.join(PROJECT, "lib", "world.json"), "utf8"));
  const names = new Set([...world.core.facets, world.core.init.contract, ...EXTRA_CONTRACTS]);
  for (const m of world.modules) {
    for (const f of m.facets) names.add(f);
    if (m.init) names.add(m.init.contract);
  }
  const contracts = {};
  for (const name of names) {
    const a = await artifacts.readArtifact(name);
    contracts[name] = { abi: a.abi, bytecode: a.bytecode };
  }
  // the runtime code hash of the pocket diamonds the page forges (game.js forgePocket): the only contracts outside the
  // world whose crown the cast takes or hands back for a visitor (gate/cast.mjs, H1)
  artifactCache = { world, contracts, pocketCode: await pocketCodeOf((name) => artifacts.readArtifact(name)) };
  return artifactCache;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

function rpcError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

async function handleRpc(msg) {
  const { id = null, method, params = [] } = msg ?? {};
  try {
    let result;
    if (method === "eth_sendTransaction") {
      // the SendRH operator's moves are the server's own (relays, vouches, Rocket Run seeds)
      if (String(params[0]?.from ?? "").toLowerCase() === accounts[LOCAL_OPERATOR_INDEX]) throw rpcError(-32602, "the SendRH operator signs only for the game server");
      result = await serialized(() => sendTransaction(params[0] ?? {}));
      rh.poke("local");
    } else if (READ_METHODS.has(method)) {
      result = await rpc(method, params);
    } else if (method === "personal_sign" || method === "eth_signTypedData_v4") {
      // SendRH's sign-in message (EIP-4361) and wallet-link consents (EIP-712) for one of the
      // practice chain's own accounts; never the operator's
      const who = String(method === "personal_sign" ? params[1] : params[0] ?? "").toLowerCase();
      if (!accounts.includes(who) || who === accounts[LOCAL_OPERATOR_INDEX]) throw rpcError(-32602, "only the practice chain's own accounts sign here");
      result = await rpc(method, params);
    } else {
      throw rpcError(-32601, `method ${method} is not available to the game`);
    }
    return { jsonrpc: "2.0", id, result };
  } catch (err) {
    return { jsonrpc: "2.0", id, error: { code: err.code ?? -32603, message: err.message, data: err.data } };
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".vtt": "text/vtt; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

// Heavy files that rarely change (3D models, pictures, video, the vendored three.js) are revalidated, not re-sent:
// the browser asks with the file's content tag (or its date) and gets a 304 only when the text is the same
// (gate/static.mjs: never by date alone, so an undo always shows). Code and pages stay no-store, so an edit always shows.
const REVALIDATE = new Set([".glb", ".png", ".jpg", ".webp", ".mp4", ".vtt", ".woff2", ".mp3", ".ogg"]);

/** The pages, each with the list of its code and a stamp on every file of it (a deployed build's files never change). */
const ETHERS = path.join(PROJECT, "node_modules", "ethers", "dist", "ethers.min.js");
const pages = createPages({ root: PUBLIC, at: { "/vendor/ethers.min.js": ETHERS }, later: LATER, fresh: BUILD ? Infinity : 1000, log });

/**
 * A static file. With `req`: HEAD gets the headers only, and a single `Range: bytes=a-b` gets a 206 (so videos can seek).
 * stamp: the `?v=` it was asked for with (gate/static.mjs).
 */
async function serveFile(res, file, req = null, stamp = null) {
  const ext = path.extname(file);
  // a visitor of the public game (gate/http.mjs): heavy files a day, code and pages revalidated
  const pub = req && gate.staticCache(req, ext, file.includes(`${path.sep}vendor${path.sep}`) || file.includes(`${path.sep}node_modules${path.sep}`));
  const cached = pub ? pub.revalidate : REVALIDATE.has(ext) || file.includes(`${path.sep}vendor${path.sep}three${path.sep}`);
  const head = { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": pub ? pub["cache-control"] : cached ? "no-cache" : "no-store", "accept-ranges": "bytes" };
  // the World Kit's compiler (public/js/kit/solc-worker.js): a worker that may run itself, the compiler and WebAssembly,
  // and reach nothing else (no fetch, no socket: what it compiles never leaves the page)
  if (file.endsWith(`${path.sep}js${path.sep}kit${path.sep}solc-worker.js`)) head["content-security-policy"] = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'";
  // sent as a stream (gate/static.mjs): a 304, a HEAD and a range never read the rest of the file
  // (never a rejection out of here: one visitor's file must not be able to stop the server)
  return streamFile(res, file, req, { head, cached, stamp, notFound: () => send(res, 404, { error: "not found" }) }).catch((err) => {
    log(`static ${path.basename(file)}: ${err?.message ?? err}`);
    if (!res.destroyed) res.destroy();
  });
}

function send(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}

async function readJson(req) {
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) throw rpcError(415, "send application/json");
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw rpcError(413, "body too large");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
}

/**
 * Only this page may drive the chain: refuse other hosts (DNS rebinding) and other origins. In public
 * mode the public origin's pages too (gate/http.mjs allowedRequest).
 */
const allowed = (req) => gate.allowed(req);

/** Send Town's off-chain half (game/sendrh/): sessions, the relay, words, the bell, the Rocket Run keeper. */
const rh = createRh({
  artifactsDir: path.join(PROJECT, "artifacts"),
  local: {
    dir: () => path.join(SAVE, "rh"),
    rpc: (method, params) => rpc(method, params),
    serialized,
    sendTransaction,
    accounts: () => accounts,
    world: async () => (existsSync(WORLD_FILE) ? JSON.parse(await readFile(WORLD_FILE, "utf8")) : null),
  },
  testnet: { stateDir: TESTNET.state, upstream, signedSend, world: testnetWorld },
  // the public game's name rule on the practice world (gate/sendrh-connect.mjs): read late, the gate is made below
  handleGuard: (handle, ctx, opts) => (gate?.handleGuard ? gate.handleGuard(handle, ctx, opts) : null),
  // The practice chain's own accounts (the deployer, the cast, the operator) come from a published test mnemonic, so
  // anyone holds their keys: on the public game no wallet sign-in (nor wallet link) may claim to be one of them.
  // This machine's own game (not public) keeps them, as it always has.
  refuseWallet: (address) => Boolean(CFG.public && accounts.includes(String(address).toLowerCase())),
  // every @handle the practice world's Send IDs take, recorded as the log walker reads it, for the public game's name
  // rule after the fact (gate/handle-watch.mjs; this machine's own game has no such rule)
  watchHandles: Boolean(CFG.public && CFG.practice),
  // the practice visitor of a request (public mode), for the relay's name-rule limits (round 7, H5)
  visitorOf: (req) => (gate?.visitorOf ? gate.visitorOf(req) : null),
});

/** Sendy's Universe (game/meta/): the world socket at /api/rh/world, /api/rh/meta/... and the NPCs at /api/rh/npc... */
/** Send Power matches in the sports games (meta/stakes.mjs): SendRH.com keeps what's put up, asked through the gate (made below). */
const sendPower = { on: () => Boolean(gate?.power?.on()), hold: (...a) => gate.power.hold(...a), back: (...a) => gate.power.back(...a), settle: (...a) => gate.power.settle(...a), off: (...a) => gate.power.off(...a) };
const meta = createMeta({ rh, root: PROJECT, badgeOf: (account) => (gate?.badgeOf ? gate.badgeOf(account) : null), verifiedOf: (o) => (gate?.verifiedOf ? gate.verifiedOf(o) : null), power: sendPower, playgroundLocked: Boolean(CFG.public), supportDir: () => path.join(SAVE, "support") }); // "✓ sendrh.com #N"; the Playground @send's alone on the public game
wireMoveHooks(queue, meta); // the Sendlings keeper's settles around every step of the practice queue

/** Public mode (game/gate/, game/PUBLIC.md): what visitors through PUBLIC_ORIGIN may reach. Off unless it is set. */
let worldWrites = Promise.resolve(); // world.json's own writes after the build, one at a time
const gate = createGate({
  cfg: CFG,
  playgroundOpen: (req, net) => meta.playgroundOpenFor(req, net), // (/api/config: whether this page shows the Playground)
  ownerLandsOpen: (req, net) => meta.ownerLandsOpenFor(req, net), // (/api/config: whether the Kingdom Realm and the Sendlands are this page's)
  port: PORT,
  front: FRONT_PORT,
  build: BUILD,
  index: path.join(PUBLIC, "index.html"),
  practice: {
    rpc: (method, params) => rpc(method, params),
    accounts: () => accounts,
    serialized,
    sendTransaction,
    fund: fundBalance,
    world: async () => (existsSync(WORLD_FILE) ? JSON.parse(await readFile(WORLD_FILE, "utf8")) : null),
    // world.json `published` (game/published.mjs): the published accounts' Send IDs, the house's among them, which the
    // page reads with the world (GET /api/world) to leave the house out of its lists of players
    recordPublished: (rec) =>
      (worldWrites = worldWrites.catch(() => {}).then(async () => {
        if (!existsSync(WORLD_FILE)) return;
        const w = JSON.parse(await readFile(WORLD_FILE, "utf8"));
        if (JSON.stringify({ ...w.published, at: null }) === JSON.stringify({ ...rec, at: null })) return;
        w.published = rec;
        await writeFile(WORLD_FILE + ".tmp", JSON.stringify(w, null, 2) + "\n", { mode: 0o600 });
        await rename(WORLD_FILE + ".tmp", WORLD_FILE);
      })),
    saveDir: () => SAVE,
    saveId: () => saveId,
    poke: () => rh.poke("local"),
  },
  testnet: { world: () => testnetWorld().catch(() => null), read: testnetRead, fresh: upstream, castMove, readPlayer, writePlayer, stateDir: TESTNET.state },
  rh,
  artifacts: gameArtifacts,
  log,
});

/**
 * The site's numbers for the HUD's "🚀 N" pill (gate/stats.mjs): players in the 3D world now (guests included), Cloudflare's
 * page views (CF_ANALYTICS_TOKEN: a token with Analytics Read on the zone; game/ops/public-run.sh reads it from
 * ~/.config/sendy-cloudflare-analytics-token) and the practice accounts, with their daily history.
 */
const siteStats = createSiteStats({
  file: () => path.join(SAVE, "site-stats.json"),
  online: () => {
    try {
      return Object.values(meta.half("local").world.stats().instances).flat().reduce((a, n) => a + n, 0);
    } catch {
      return 0;
    }
  },
  people: () => gate.people(),
  views: cloudflareViews({ token: process.env.CF_ANALYTICS_TOKEN, zone: process.env.CF_ZONE_ID || undefined }),
  log,
});

/** One JSON-RPC message, or a batch of at most `max`. */
async function rpcBatch(body, handle, max) {
  if (!Array.isArray(body)) return handle(body);
  if (body.length > max) throw rpcError(413, `at most ${max} calls in one batch`);
  return Promise.all(body.map(handle));
}

const server = createServer(async (req, res) => {
  gate.wrap(req, res); // public mode: security headers, and a visitor's session cookies Secure and Path=/
  try {
    if (!allowed(req)) return send(res, 403, { error: "forbidden" });
    if (PUBLIC_ONLY && isLocal(req)) return send(res, 403, { error: "this game server is for visitors: open it at its public address" });
    req.url = tidyUrl(req.url);
    const url = new URL(req.url, `http://${req.headers.host}`);
    const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
    // a visitor of the public game: its own routes first (game/gate/); everything else as below
    if (await gate.handle(req, res, url, net)) return;
    if (LOCAL_ONLY(url.pathname) && !isLocal(req)) return send(res, 403, { error: "this is for the game on this machine only" });

    if (url.pathname.startsWith("/api/rh/") && (await meta.handle(req, res, url, net))) return;
    if (url.pathname.startsWith("/api/rh/")) return void (await rh.handle(req, res, url, net));
    if (req.method === "POST" && url.pathname === "/rpc/testnet") {
      return send(res, 200, await rpcBatch(await readJson(req), handleTestnetRpc, MAX_BATCH["/rpc/testnet"]));
    }
    if (req.method === "GET" && url.pathname === "/api/world") {
      if (net === "testnet") {
        const w = await testnetManifest();
        return w ? send(res, 200, w) : send(res, 404, { error: "the Send world is not on the testnet yet" });
      }
      return existsSync(WORLD_FILE) ? serveFile(res, WORLD_FILE) : send(res, 503, { error: "the practice world is still being built" });
    }
    if (req.method === "POST" && url.pathname === "/rpc") {
      return send(res, 200, await rpcBatch(await readJson(req), handleRpc, MAX_BATCH["/rpc"]));
    }
    if (req.method === "GET" && url.pathname === "/api/state") {
      if (net === "testnet") return send(res, 200, await testnetState());
      const head = await latestBlock();
      return send(res, 200, {
        net: "local",
        ready: existsSync(WORLD_FILE),
        chainId: hexToNum(await rpc("eth_chainId")),
        accounts,
        block: hexToNum(head.number),
        timestamp: hexToNum(head.timestamp),
        restored: restoredEntries,
        divergences,
        save: path.relative(PROJECT, SAVE),
      });
    }
    if (req.method === "GET" && url.pathname === "/api/stats") return send(res, 200, await siteStats.read());
    if (req.method === "GET" && url.pathname === "/api/plays") {
      // the locations that have a play layer (js/game/play/<id>.js), so the page asks only for those
      const dir = path.join(PUBLIC, "js/game/play");
      const ids = existsSync(dir) ? (await readdir(dir)).filter((f) => /^[A-Za-z0-9]+\.js$/.test(f)).map((f) => f.slice(0, -3)) : [];
      return send(res, 200, { ids });
    }
    if (req.method === "POST" && url.pathname === "/api/time") {
      const { seconds } = (await readJson(req)) ?? {};
      if (!Number.isFinite(seconds) || seconds < 1 || seconds > 5 * 365 * 86400) return send(res, 400, { error: "seconds must be 1 to 5 years" });
      const timestamp = await serialized(() => timeTravel(seconds));
      rh.poke("local"); // Rocket Run flights may have reached their crash time
      return send(res, 200, { timestamp });
    }
    if (url.pathname === "/api/progress" && net === "testnet") {
      const player = url.searchParams.get("player");
      if (req.method === "GET") return send(res, 200, await readPlayer(player));
      if (req.method === "PUT") {
        await writePlayer(player, await readJson(req));
        return send(res, 200, { ok: true });
      }
    }
    if (url.pathname === "/api/progress") {
      if (req.method === "GET") {
        const saved = readSealedJson(practiceKeys(), PROGRESS) ?? {}; // encrypted (a save from before the keyring is read as it is)
        return send(res, 200, { ...saved, saveId });
      }
      if (req.method === "PUT") {
        const body = await readJson(req);
        // A page still holding the world from before a reset must not write
        // that world's progress into the fresh save.
        if (body?.saveId !== saveId) return send(res, 409, { error: "stale save: this page belongs to a world that was reset" });
        // one write at a time, in the order they arrived (two at once raced on the temp file)
        const text = sealText(practiceKeys(), JSON.stringify(body));
        progressWrites = progressWrites.catch(() => {}).then(async () => {
          await mkdir(SAVE, { recursive: true, mode: 0o700 });
          await writeFile(PROGRESS + ".tmp", text, { mode: 0o600 });
          await rename(PROGRESS + ".tmp", PROGRESS);
        });
        await progressWrites;
        return send(res, 200, { ok: true });
      }
    }
    if (req.method === "POST" && url.pathname === "/api/reset") {
      const { confirm } = (await readJson(req)) ?? {};
      if (confirm !== "RESET") return send(res, 400, { error: 'send {"confirm":"RESET"}' });
      await meta.close("local"); // the world's store too (beside SendRH's)
      await rh.close("local"); // its store lives in the save folder that is about to move
      gate.onReset(); // and the practice visitors' accounts (public mode)
      closeKeyring(keyDirOf(SAVE)); // the save's keyring goes with it (the backup stays readable with its own ring)
      try {
        unlinkSync(path.join(keyDirOf(SAVE), "server.pid")); // and the backup is nobody's while it waits
      } catch {}
      await serialized(async () => {
        if (existsSync(SAVE)) await rename(SAVE, `${SAVE}-backup-${Date.now()}`);
        await conn.close();
        await startChain();
      });
      if (!existsSync(WORLD_FILE)) await serialized(forgeLocalWorld);
      prepareSave(SAVE, "practice");
      rh.start("local");
      meta.start("local"); // its keepers (the Sendlings' settles) run without a visitor
      log("world reset; the old save was kept as a backup folder");
      return send(res, 200, { ok: true });
    }
    if (req.method === "GET" || req.method === "HEAD") {
      if (url.pathname === "/vendor/ethers.min.js") {
        return serveFile(res, ETHERS, req, url.searchParams.get("v"));
      }
      // the pages: one word of letters each (/world, /forge, /kingdomfields: public/js/routes.js); an old address
      // (/index.html, /realm/world3d/?area=..., /World, /world/) answers a 301 to its word, for good
      const page = resolveRoute(url.pathname, url.search);
      if (page?.redirect) {
        res.writeHead(301, { Location: page.redirect, "cache-control": "public, max-age=86400" });
        return res.end();
      }
      // the Playground is @send's alone on the public game: anyone else at /playground plays Sendy Universe, no word of it
      if (page?.page && url.pathname.replace(/\/+$/, "").toLowerCase() === "/playground" && !(await meta.playgroundOpenFor(req, net))) {
        res.writeHead(302, { Location: "/world", "cache-control": "no-store" });
        return res.end();
      }
      // the Kingdom Realm and the Sendlands are @send's alone too (the owner, 2026-12-15): anyone else at one of their
      // addresses plays Sendy Universe (the Menu shows the Sendlands as "Coming soon"; the Kingdom Realm not at all)
      if (page?.page && OWNER_LAND_WORDS.has(url.pathname.replace(/^\/+|\/+$/g, "").toLowerCase()) && !(await meta.ownerLandsOpenFor(req, net))) {
        res.writeHead(302, { Location: "/world", "cache-control": "no-store" });
        return res.end();
      }
      if (page?.page) {
        const file = path.join(PUBLIC, page.page);
        if (await pages.send(res, file, req, { word: url.pathname.replace(/\/+/g, "").toLowerCase(), cache: gate.staticCache(req, ".html", false)?.["cache-control"] ?? "no-store" })) return;
        return serveFile(res, file, req);
      }
      let rel;
      try {
        rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
        if (rel.endsWith("/")) rel += "index.html"; // a folder's own page (public/dev/)
      } catch {
        return send(res, 400, { error: "bad path" }); // a malformed %-escape: a refusal, not a server fault in the log
      }
      const file = path.resolve(PUBLIC, rel);
      if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, { error: "forbidden" });
      // public/dev (the art, audio and 3D test pages) is for this machine: a visitor of the public game finds nothing there
      if (inDevFolder(PUBLIC, file) && gate.isVisitor(req)) return send(res, 404, { error: "not found" });
      return serveFile(res, file, req, url.searchParams.get("v"));
    }
    send(res, 405, { error: "method not allowed" });
  } catch (err) {
    if (!(err.status || (err.code >= 400 && err.code < 600))) log(`${req.method} ${req.url?.split("?")[0]}: ${err.message}`);
    const { status, body } = gate.error(req, err); // a visitor never sees this machine's details
    if (res.headersSent) return void res.end();
    send(res, status, { ...body, ...(err.extra && status < 500 ? err.extra : {}) });
  }
});

// the About page's counts, test totals and What's new follow the platform: recompiled at every start
// (ABOUT_SYNC=0, the sandboxed public instance: this machine's own instance keeps them, game/ops/README.md)
if (process.env.ABOUT_SYNC !== "0") {
  syncAbout()
    .then(({ changed }) => changed.length && log(`about: ${changed.length} change${changed.length === 1 ? "" : "s"} logged in What's new`))
    .catch((e) => log(`about: facts not refreshed (${e.message})`));
}
// WebSocket upgrades: only the world socket and the Kingdom Realm's rooms, with the same Host and Origin checks as every request
// (a page on another site must not open it with this browser's cookie).
server.on("upgrade", (req, socket, head) => {
  try {
    req.url = tidyUrl(req.url);
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (!allowed(req) || (PUBLIC_ONLY && isLocal(req)) || (url.pathname !== "/api/rh/world" && url.pathname !== "/api/rh/realm" && !GAME_SOCKETS.has(url.pathname))) return void socket.end("HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n");
    const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
    const refusal = gate.upgradeRefusal(req, net); // a visitor: the practice chain kept private, too many sockets from one address
    if (refusal) return void socket.end("HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n" + refusal);
    gate.socketOpened(req, socket);
    meta.upgrade(req, socket, head, net);
  } catch {
    socket.destroy();
  }
});

await startPracticeChain();
prepareSave(SAVE, "practice");
rh.start("local");
meta.start("local"); // the Sendlings keeper settles boxes, eggs and draws without a page open (meta/sendlings.mjs); its hooks are on from here (R14)
const upgraded = await upgradePractice(); // PRACTICE_UPGRADE (or a deploy's one-time ask): an optional module cut into this save in place (after the keyring: it may read the visitors' store), the keeper's hooks on
if (upgraded) {
  try {
    meta.half("local").sendlings.refreshModules(); // modules the upgrade cut in are the keeper's at once
  } catch {}
}
if (await testnetWorld().catch(() => null)) {
  prepareSave(TESTNET.state, "testnet"); // only once the testnet is played here (its store also migrates when it first opens)
  rh.start("testnet"); // the Rocket Run keeper and the bell run without a page open
  meta.start("testnet");
}
listenOn(server, PORT, HOST, () => {
  log(`Sendy Universe is running at http://${HOST}:${PORT}${CFG.public ? `, and for visitors at ${CFG.origin} (public mode: game/PUBLIC.md)` : ""}`);
  memory.report("listening");
  if (CFG.public) gate.started(); // @send's one-time steps (gate/owner.mjs), e.g. the server key's moderator role revoked once claimed
}, { log });
// key rotation (sendrh/atrest.mjs maintain): a new data key daily, a new index epoch weekly, old keys dropped once unused
const keyTimer = setInterval(() => {
  for (const [root, name] of [[SAVE, "practice"], [TESTNET.state, "testnet"]]) {
    if (!existsSync(keyDirOf(root))) continue;
    try {
      const did = maintain(root, openKeyring(keyDirOf(root)));
      if (did.data || did.index || did.dropped.length || did.droppedEpochs.length) log(`keys (${name}): ${keyNews(did)}`);
    } catch (e) {
      log(`keys (${name}): maintenance stopped part-way (${e.message}); the save runs on the keys it has and tries again`);
    }
  }
}, Number(process.env.GAME_KEY_TICK_SEC ?? 300) * 1000);
keyTimer.unref();
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    server.close();
    // what is queued is mined with the settle hooks still on (R14): a long queue at a restart can't lapse a roll
    await queue.drain();
    await meta.stopAll().catch(() => {});
    await rh.stopAll().catch(() => {});
    await queue.drain(); // anything they queued on their way out
    process.exit(0);
  });
}
