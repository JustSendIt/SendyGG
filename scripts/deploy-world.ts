/**
 * Plan (and optionally execute) a deployment of the whole Send world: the core
 * diamond, then every module of lib/world.json, one diamondCut each, with the
 * chain's $SEND as the ledger's token. Prints the plan; sends nothing unless
 * EXECUTE=1.
 *
 *   npx hardhat run scripts/deploy-world.ts --network robinhood          # plan for mainnet
 *   ROBINHOOD_FORK=1 EXECUTE=1 CHAIN_ID=4663 \
 *     npx hardhat run scripts/deploy-world.ts --network robinhoodFork    # rehearse on a local fork
 *   SEND_TOKEN=0x... npx hardhat run scripts/deploy-world.ts --network robinhoodTestnet
 *
 * Variables:
 *   OWNER       the diamond's owner (default: the deploying account). Use the
 *               multisig that will run the world; ownership is two-step.
 *   SEND_TOKEN  the $SEND ERC-20 to use. Default: the real $SEND on Robinhood
 *               Chain mainnet (lib/chains.ts). Required on the testnet, which
 *               has no real $SEND, unless MOCK_SEND=1 deploys the stand-in.
 *   MOCK_SEND   1: deploy MockSendToken as $SEND (testnet and local only).
 *   CHAIN_ID    required with EXECUTE: the chain you mean (4663 or 46630), so
 *               a mistyped --network cannot deploy elsewhere.
 *   EXECUTE     1 to deploy; otherwise only the plan is printed.
 */
import { artifacts, network } from "hardhat";

import { ROBINHOOD, chainParams } from "../lib/chains.ts";
import { WORLD, deployWorld } from "../lib/world.ts";

const env = process.env;
const { ethers } = await network.create();
const [signer] = await ethers.getSigners();
const chainId = (await ethers.provider.getNetwork()).chainId;
const chain = chainParams(chainId);
const owner = env.OWNER ?? signer.address;
if (env.EXECUTE) {
  if (!env.CHAIN_ID) throw new Error("set CHAIN_ID to the chain you mean to deploy to (4663 or 46630) before EXECUTE=1");
  if (BigInt(env.CHAIN_ID) !== chainId) throw new Error(`connected to chain ${chainId}, but CHAIN_ID=${env.CHAIN_ID}`);
}

// Which $SEND the ledger takes in.
let sendToken = env.SEND_TOKEN ?? chain?.sendToken;
const mock = env.MOCK_SEND === "1";
if (mock && chainId === BigInt(ROBINHOOD.chainId)) throw new Error("MOCK_SEND is for the testnet and local chains: mainnet uses the real $SEND");
if (!sendToken && !mock) throw new Error(`no $SEND known for chain ${chainId}: set SEND_TOKEN, or MOCK_SEND=1 for a stand-in`);

console.log(`Send world on ${chain?.name ?? "chain " + chainId} (${chainId})`);
console.log(`  deployer ${signer.address}, owner ${owner}`);
if (sendToken) {
  if ((await ethers.provider.getCode(sendToken)) === "0x") throw new Error(`no contract at SEND_TOKEN ${sendToken}`);
  const token = new ethers.Contract(
    sendToken,
    ["function symbol() view returns (string)", "function totalSupply() view returns (uint256)", "function totalFees(uint256) view returns (uint16)"],
    ethers.provider,
  );
  const fees = await Promise.all([0, 1, 2].map((i) => token.totalFees(i).then((f: bigint) => `${Number(f) / 100}%`).catch(() => "none")));
  console.log(`  $SEND ${sendToken} (${await token.symbol()}, supply ${ethers.formatEther(await token.totalSupply())})`);
  console.log(`  its fees: buy ${fees[0]}, sell ${fees[1]}, transfer ${fees[2]} (deposits and withdrawals pay the transfer fee unless the token's owner exempts the diamond)`);
} else {
  console.log("  $SEND: MockSendToken, deployed first");
}

// Facets, initialisers and their sizes.
let txs = 1 + WORLD.core.facets.length + 1 + (mock ? 1 : 0);
let largest = { name: "", size: 0 };
for (const mod of WORLD.modules) {
  const names = [...mod.facets, ...(mod.init ? [mod.init.contract] : [])];
  for (const name of names) {
    const size = ((await artifacts.readArtifact(name)).deployedBytecode.length - 2) / 2;
    if (size > largest.size) largest = { name, size };
  }
  txs += names.length + 1;
}
console.log(`  ${WORLD.modules.length} modules, about ${txs} transactions; largest contract ${largest.name} at ${largest.size.toLocaleString()} bytes (limit 24,576)`);
for (const mod of WORLD.modules) console.log(`    ${mod.id.padEnd(13)} ${mod.facets.join(", ")}${mod.init ? ` + ${mod.init.contract}` : ""}`);

if (!env.EXECUTE) {
  console.log("[plan] nothing sent. Set EXECUTE=1 and CHAIN_ID to deploy.");
} else {
  if (mock) {
    const t = await ethers.deployContract("MockSendToken", [10n ** 28n, 100n]);
    await t.waitForDeployment();
    sendToken = await t.getAddress();
    console.log(`MockSendToken (1% fee, like the real $SEND) at ${sendToken}`);
  }
  // SendRH's calls need the chain's WETH and Uniswap-v2 factory (lib/chains.ts; WETH= / V2_FACTORY= override)
  const weth = env.WETH ?? chain?.weth;
  const v2Factory = env.V2_FACTORY ?? chain?.v2Factory;
  if (!weth || !v2Factory) throw new Error(`no WETH / v2 factory known for chain ${chainId}: set WETH and V2_FACTORY (the testnet uses scripts/deploy-testnet.ts, which deploys stand-ins)`);
  const world = await deployWorld(ethers, owner, { sendToken, weth, v2Factory });
  console.log(`Send diamond ${world.diamond}`);
  console.log(JSON.stringify({ chainId: Number(chainId), diamond: world.diamond, sendToken, contracts: world.contracts }, null, 2));
}
