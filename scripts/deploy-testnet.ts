/**
 * Deploys the whole playable Send world to Robinhood Chain Testnet (or a
 * local stand-in for it) from the deploying key in the Hardhat keystore, and
 * writes the world manifest the Diamond Forge game reads. See
 * lib/forge-world.ts for what goes out.
 *
 * Every step is journaled (deployments/<network>-<chainId>.journal.json) as
 * soon as its transaction is sent, so a run that stops for any reason (the
 * RPC throttles, the laptop sleeps, ETH runs out) picks up where it left off
 * when run again. Prints the plan and sends nothing unless EXECUTE=1.
 *
 *   npx hardhat keystore set ROBINHOOD_TESTNET_PRIVATE_KEY      # once
 *   node game/tools/testnet-cast.mjs                            # once: the cast's wallets
 *   node game/tools/testnet-operator.mjs                        # once: SendRH's operator (the game server)
 *   npm run deploy:game-testnet                                 # the plan
 *   EXECUTE=1 CHAIN_ID=46630 npm run deploy:game-testnet        # deploy (or resume)
 *
 * Variables:
 *   EXECUTE     1 to send; otherwise only the plan is printed.
 *   CHAIN_ID    required with EXECUTE: the chain you mean (46630), so a
 *               mistyped --network cannot deploy elsewhere.
 *   CAST_FILE   the cast's public addresses (default game/testnet/cast.json).
 *   OPERATOR_FILE  SendRH's operator address (default game/testnet/operator.json, from
 *               `npm run game:testnet-operator`): the game server's key, named and funded by a seed.
 *   WORLD_OUT   where the manifest goes (default game/testnet/world.json).
 *   JOURNAL     the resume journal (default deployments/<network>-<chainId>.journal.json).
 *   STOP_AFTER  stop after this many new steps (to rehearse a resume on a local stand-in).
 *   CUT_DELAY   seconds a proposed diamondCut waits once the world is built (default 172800, two days;
 *               GOVERNANCE.md). The last step arms it: from then on a cut is proposed, waits, then runs
 *               (scripts/facet-cut.ts PROPOSE=1, then EXECUTE=1). Skipped on a local stand-in (chain 31337,
 *               where the contract refuses a delay) and with CUT_DELAY=0.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { artifacts, network } from "hardhat";
import { Interface, formatEther, type TransactionReceipt, type TransactionRequest } from "ethers";

import { AMOUNTS, LAB_CONTRACTS, forgeWorld, type Runner } from "../lib/forge-world.ts";
import { WORLD } from "../lib/world.ts";
import { ROBINHOOD } from "../lib/chains.ts";

const env = process.env;
const ROOT = path.resolve(import.meta.dirname, "..");
const conn = await network.create();
const { ethers } = conn;
const [signer] = await ethers.getSigners();
const provider = ethers.provider;
const chainId = Number((await provider.getNetwork()).chainId);
if (chainId === ROBINHOOD.chainId) throw new Error("this script is for the testnet: it deploys a stand-in $SEND and a faucet, which mainnet must never get");
if (env.EXECUTE) {
  if (!env.CHAIN_ID) throw new Error("set CHAIN_ID to the chain you mean to deploy to (46630) before EXECUTE=1");
  if (Number(env.CHAIN_ID) !== chainId) throw new Error(`connected to chain ${chainId}, but CHAIN_ID=${env.CHAIN_ID}`);
}

const castFile = path.resolve(ROOT, env.CAST_FILE ?? "game/testnet/cast.json");
if (!existsSync(castFile)) throw new Error(`no cast at ${path.relative(ROOT, castFile)}: run \`node game/tools/testnet-cast.mjs\` first (it makes the cast's testnet wallets)`);
const cast: string[] = JSON.parse(readFileSync(castFile, "utf8")).addresses;
if (!Array.isArray(cast) || cast.length !== 7) throw new Error(`${castFile} should list the 7 cast addresses`);

const operatorFile = path.resolve(ROOT, env.OPERATOR_FILE ?? "game/testnet/operator.json");
if (!existsSync(operatorFile)) throw new Error(`no SendRH operator at ${path.relative(ROOT, operatorFile)}: run \`node game/tools/testnet-operator.mjs\` first (the game server's relay key)`);
const operator: string = JSON.parse(readFileSync(operatorFile, "utf8")).address;

const worldOut = path.resolve(ROOT, env.WORLD_OUT ?? "game/testnet/world.json");
const journalFile = path.resolve(ROOT, env.JOURNAL ?? `deployments/${conn.networkName}-${chainId}.journal.json`);

interface Step {
  hash?: string;
  nonce?: number;
  address?: string;
  block?: number;
  done?: boolean;
  /** a deployment: the contract's name and its ABI-encoded constructor arguments (for scripts/verify-testnet.ts) */
  contract?: string;
  ctor?: string;
}
interface Journal {
  chainId: number;
  deployer: string;
  startBlock?: number;
  steps: Record<string, Step>;
}
const journal: Journal = existsSync(journalFile) ? JSON.parse(readFileSync(journalFile, "utf8")) : { chainId, deployer: signer.address, steps: {} };
if (journal.chainId !== chainId || journal.deployer.toLowerCase() !== signer.address.toLowerCase()) {
  throw new Error(`${path.relative(ROOT, journalFile)} belongs to deployer ${journal.deployer} on chain ${journal.chainId}, not ${signer.address} on ${chainId}: move it aside to start a new world`);
}
const saveJournal = () => {
  mkdirSync(path.dirname(journalFile), { recursive: true });
  writeFileSync(journalFile + ".tmp", JSON.stringify(journal, null, 2) + "\n");
  renameSync(journalFile + ".tmp", journalFile);
};

// --- the plan ---------------------------------------------------------------
const amounts = AMOUNTS.testnet;
const names = new Set<string>(["MockSendToken", "Send", "SendFaucet", "TestMemeToken", "MockV2Factory", "MockV2Pair", ...WORLD.core.facets, WORLD.core.init.contract, ...LAB_CONTRACTS]);
for (const m of WORLD.modules) {
  m.facets.forEach((f) => names.add(f));
  if (m.init) names.add(m.init.contract);
}
const ifaces: Record<string, Interface> = {};
const bytecode: Record<string, string> = {};
let bytes = 0;
for (const name of names) {
  const a = await artifacts.readArtifact(name);
  ifaces[name] = new Interface(a.abi);
  bytecode[name] = a.bytecode;
  bytes += (a.deployedBytecode.length - 2) / 2;
}
const done = Object.values(journal.steps).filter((s) => s.done).length;
const fee = (await provider.getFeeData()).gasPrice ?? 0n;
// measured: the whole world is ~212M gas on a local chain; the testnet adds the parent chain's data fee
const gasGuess = 300_000_000n;
// ETH the seeds put into the world: the pool's 0.01, the first lenders' 0.005, two NFT loan offers, a little LP top-up
const SEED_ETH = 20n * 10n ** 15n;
const cost = gasGuess * fee + BigInt(cast.length) * amounts.castEth + SEED_ETH + 10n ** 16n; // + the operator's 0.01
const balance = await provider.getBalance(signer.address);
console.log(`Send world for the game on chain ${chainId}`);
console.log(`  deployer and owner ${signer.address}: ${formatEther(balance)} ETH`);
console.log(`  ${names.size} contracts (${bytes.toLocaleString("en-US")} bytes of code), ${WORLD.modules.length} modules, ${cast.length} cast wallets`);
console.log(`  about ${formatEther(cost)} ETH at ${Number(fee) / 1e9} gwei (gas ~${gasGuess / 1_000_000n}M, ${formatEther(amounts.castEth)} ETH per cast member, ${formatEther(SEED_ETH)} ETH of starting state)`);
console.log(`  journal ${path.relative(ROOT, journalFile)}: ${done} steps already done`);
console.log(`  manifest -> ${path.relative(ROOT, worldOut)}`);
if (!env.EXECUTE) {
  console.log("[plan] nothing sent. Set EXECUTE=1 and CHAIN_ID to deploy (or resume).");
  process.exit(0);
}
if (balance < cost) throw new Error(`the deployer holds ${formatEther(balance)} ETH, about ${formatEther(cost)} is needed: top it up from the testnet faucet`);

// --- the runner ---------------------------------------------------------------
journal.startBlock ??= await provider.getBlockNumber();
saveJournal();

async function waitFor(hash: string): Promise<TransactionReceipt | null> {
  for (let i = 0; i < 120; i++) {
    const rc = await provider.getTransactionReceipt(hash).catch(() => null);
    if (rc) return rc;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

async function run(key: string, build: () => TransactionRequest): Promise<Step> {
  const prior = journal.steps[key];
  if (prior?.done) return prior;
  if (prior?.hash) {
    // sent by an earlier run: did it land?
    const rc = (await provider.getTransactionReceipt(prior.hash).catch(() => null)) ?? (await provider.getTransaction(prior.hash).catch(() => null) ? await waitFor(prior.hash) : null);
    if (rc) return finish(key, prior.hash, rc);
    const nonce = await provider.getTransactionCount(signer.address, "latest");
    if (prior.nonce !== undefined && nonce > prior.nonce) {
      throw new Error(`step ${key}: its transaction ${prior.hash} is gone but nonce ${prior.nonce} was used by another; check the explorer before resuming`);
    }
    console.log(`  ${key}: the earlier transaction was dropped, sending again`);
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const tx = await signer.sendTransaction(build());
      journal.steps[key] = { hash: tx.hash, nonce: tx.nonce };
      saveJournal();
      const rc = await waitFor(tx.hash);
      if (!rc) throw new Error(`step ${key}: no receipt for ${tx.hash} after 3 minutes; run again to resume`);
      return finish(key, tx.hash, rc);
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      // a throttled RPC is worth a few retries; anything else stops the run (resumable)
      if (attempt < 5 && /429|rate|timeout|ECONNRESET|socket|503|502/i.test(msg) && !journal.steps[key]?.hash) {
        console.log(`  ${key}: ${msg.slice(0, 80)}; retrying in ${attempt * 5} s`);
        await new Promise((r) => setTimeout(r, attempt * 5000));
        continue;
      }
      throw e;
    }
  }
}

let newSteps = 0;
function finish(key: string, hash: string, rc: TransactionReceipt): Step {
  if (rc.status !== 1) throw new Error(`step ${key} reverted in ${hash}: fix the cause, then run again (the journal resumes here)`);
  const step: Step = { hash, block: rc.blockNumber, done: true, ...(rc.contractAddress ? { address: rc.contractAddress } : {}) };
  journal.steps[key] = step;
  saveJournal();
  const n = Object.values(journal.steps).filter((s) => s.done).length;
  console.log(`  ✓ ${key}${step.address ? ` ${step.address}` : ""} (${n})`);
  if (env.STOP_AFTER && ++newSteps >= Number(env.STOP_AFTER)) {
    console.log(`stopping after ${newSteps} new steps (STOP_AFTER); run again to resume`);
    process.exit(3);
  }
  return step;
}

const runner: Runner = {
  deployer: signer.address,
  async deploy(key, name, args = []) {
    const ctor = ifaces[name].encodeDeploy(args);
    const step = await run(key, () => ({ data: bytecode[name] + ctor.slice(2) }));
    if (!step.address) throw new Error(`step ${key} made no contract`);
    if (step.contract !== name) {
      journal.steps[key] = { ...step, contract: name, ctor };
      saveJournal();
    }
    return step.address;
  },
  async send(key, c) {
    await run(key, () => ({ to: c.to, data: ifaces[c.contract].encodeFunctionData(c.fn, c.args ?? []), value: c.value ?? 0n }));
  },
  async pay(key, to, value) {
    await run(key, () => ({ to, value }));
  },
  async read(to, contract, fn, args = []) {
    const out = await provider.call({ from: signer.address, to, data: ifaces[contract].encodeFunctionData(fn, args) });
    const r = ifaces[contract].decodeFunctionResult(fn, out);
    return r.length === 1 ? r[0] : r;
  },
  iface: (name) => ifaces[name] ?? (() => { throw new Error(`no artifact ${name}`); })(),
  log: (m) => console.log(`• ${m}`),
};

const manifest = await forgeWorld(runner, { net: "testnet", chainId, cast, operator });
// the world is built: from here every cut is proposed in public and waits (GOVERNANCE.md)
const cutDelay = BigInt(env.CUT_DELAY ?? 2 * 24 * 60 * 60);
if (chainId !== 31337 && cutDelay > 0n) {
  await runner.send("timelock.arm", { to: manifest.diamond, contract: "DiamondCutFacet", fn: "diamondSetCutDelay", args: [cutDelay] });
  console.log(`• cuts now wait ${cutDelay} s after being proposed (DiamondCutFacet.diamondSetCutDelay)`);
}
const out = { ...manifest, startBlock: journal.startBlock, finishedAt: new Date().toISOString() };
mkdirSync(path.dirname(worldOut), { recursive: true });
writeFileSync(worldOut, JSON.stringify(out, null, 2) + "\n");
const spent = balance - (await provider.getBalance(signer.address));
console.log(`Done: the Send diamond is ${manifest.diamond}, with ${Object.keys(manifest.modules).length} modules.`);
console.log(`  manifest written to ${path.relative(ROOT, worldOut)}; this run spent ${formatEther(spent)} ETH`);
await conn.close();
