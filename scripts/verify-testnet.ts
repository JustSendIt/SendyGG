/**
 * Publishes the source of every contract scripts/deploy-testnet.ts deployed
 * (from its journal) on Sourcify and the testnet's Blockscout explorer, so
 * anyone can read the code behind each address. Resumable: what is verified
 * is remembered next to the journal, and a second run only does the rest.
 *
 *   npm run verify:game-testnet
 *
 * Variables:
 *   JOURNAL    the deploy journal (default deployments/robinhoodTestnet-46630.journal.json)
 *   PROVIDERS  comma list of sourcify,blockscout (default both)
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import hre, { artifacts } from "hardhat";
import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import { AbiCoder, Interface } from "ethers";

const ROOT = path.resolve(import.meta.dirname, "..");
const journalFile = path.resolve(ROOT, process.env.JOURNAL ?? "deployments/robinhoodTestnet-46630.journal.json");
if (!existsSync(journalFile)) throw new Error(`no deploy journal at ${path.relative(ROOT, journalFile)}: deploy first (npm run deploy:game-testnet)`);
const journal = JSON.parse(readFileSync(journalFile, "utf8"));
const doneFile = journalFile.replace(/\.journal\.json$/, ".verified.json");
const verified: Record<string, string[]> = existsSync(doneFile) ? JSON.parse(readFileSync(doneFile, "utf8")) : {};
const providers = (process.env.PROVIDERS ?? "sourcify,blockscout").split(",").map((s) => s.trim()) as ("sourcify" | "blockscout")[];

const deployments = Object.entries(journal.steps as Record<string, { address?: string; contract?: string; ctor?: string; hash?: string; done?: boolean }>).filter(
  ([, s]) => s.done && s.address && s.contract,
);
console.log(`${deployments.length} contracts in ${path.relative(ROOT, journalFile)}; providers: ${providers.join(", ")}`);
let ok = 0;
let failed = 0;
for (const [key, s] of deployments) {
  const art = await artifacts.readArtifact(s.contract!);
  const iface = new Interface(art.abi);
  const types = iface.deploy.inputs;
  const constructorArgs = types.length ? [...AbiCoder.defaultAbiCoder().decode(types, s.ctor ?? "0x")].map(plain) : [];
  for (const provider of providers) {
    if (verified[s.address!.toLowerCase()]?.includes(provider)) continue;
    try {
      await verifyContract({ address: s.address!, constructorArgs, contract: `${art.sourceName}:${art.contractName}`, provider, creationTxHash: s.hash }, hre);
      (verified[s.address!.toLowerCase()] ??= []).push(provider);
      writeFileSync(doneFile + ".tmp", JSON.stringify(verified, null, 2) + "\n");
      renameSync(doneFile + ".tmp", doneFile);
      ok++;
      console.log(`  ✓ ${provider.padEnd(10)} ${s.contract} ${s.address} (${key})`);
    } catch (e) {
      failed++;
      console.log(`  ✗ ${provider.padEnd(10)} ${s.contract} ${s.address}: ${String((e as Error).message).split("\n")[0].slice(0, 160)}`);
    }
    await new Promise((r) => setTimeout(r, 1200)); // explorers throttle bursts
  }
}
console.log(`verified ${ok} now, ${failed} failed (run again to retry those); record in ${path.relative(ROOT, doneFile)}`);

/** ethers Result → plain arrays and values, as hardhat-verify expects. */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) return [...v].map(plain);
  return v;
}
