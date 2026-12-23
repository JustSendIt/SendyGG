/**
 * Plan (and optionally execute) a diamondCut that adds, upgrades or removes one
 * facet on a deployed Send diamond. Prints the plan; sends nothing unless EXECUTE=1.
 *
 *   DIAMOND=0x... FACET=MyFacet                npx hardhat run scripts/facet-cut.ts --network robinhoodTestnet
 *   DIAMOND=0x... FACET=MyFacet REPLACES=0x... npx hardhat run scripts/facet-cut.ts --network robinhoodTestnet
 *   DIAMOND=0x... REMOVE=0x...                 npx hardhat run scripts/facet-cut.ts --network robinhoodTestnet
 *
 * Variables:
 *   DIAMOND        the diamond address (required)
 *   FACET          contract name of the facet to add or upgrade to; it is deployed
 *                  unless FACET_ADDRESS points at an existing deployment
 *   FACET_ADDRESS  use this already-deployed facet instead of deploying FACET
 *   REPLACES       address of the facet being superseded: its selectors that the
 *                  new facet does not implement are removed in the same cut
 *   EXCLUDE        comma-separated function names/signatures to keep off the diamond
 *   REMOVE         remove every selector this facet address serves (no FACET needed)
 *   INIT           initialiser address to delegatecall after the cut (default: none)
 *   INIT_CALLDATA  hex calldata for INIT (default: 0x)
 *   CHAIN_ID       required with EXECUTE: the chain id you expect (4663 mainnet, 46630
 *                  testnet), so a mistyped --network cannot send the cut elsewhere
 *   EXECUTE        set to 1 to send the transaction; otherwise only the plan is printed
 *   PROPOSE        set to 1 on a chain whose cuts wait behind a delay (GOVERNANCE.md; every chain but
 *                  the practice chain once its owner armed it): the facet is deployed now and the cut is
 *                  proposed in public (DiamondCutFacet.diamondProposeCut). Nothing changes yet. Once the
 *                  delay is over, the same command with EXECUTE=1 and FACET_ADDRESS=<that facet> runs it.
 *
 * With EXECUTE the cut is simulated with eth_call (after the new facet is deployed,
 * since diamondCut checks that facets have code) and only sent if the simulation passes.
 */
import { artifacts, network } from "hardhat";

import { FacetCutAction, getSelectors, planFacetUpgrade, type FacetCut } from "../lib/diamond.ts";

const env = process.env;
const diamond = env.DIAMOND;
if (!diamond) throw new Error("DIAMOND is required");

const { ethers } = await network.create();
const [signer] = await ethers.getSigners();
const chainId = (await ethers.provider.getNetwork()).chainId;
if ((await ethers.provider.getCode(diamond)) === "0x") throw new Error(`no contract at ${diamond} on chain ${chainId}`);
if (env.EXECUTE && env.PROPOSE) throw new Error("PROPOSE=1 proposes the cut and EXECUTE=1 runs a proposed one: set one of them");
if (env.EXECUTE || env.PROPOSE) {
  if (!env.CHAIN_ID) throw new Error("set CHAIN_ID to the chain you mean to change (4663 or 46630) before EXECUTE=1 or PROPOSE=1");
  if (BigInt(env.CHAIN_ID) !== chainId) throw new Error(`connected to chain ${chainId}, but CHAIN_ID=${env.CHAIN_ID}`);
}
const loupe = await ethers.getContractAt("DiamondLoupeFacet", diamond);
const cut = await ethers.getContractAt("DiamondCutFacet", diamond);
const current = (await loupe.facets()).map((f) => ({
  facetAddress: f.facetAddress,
  functionSelectors: [...f.functionSelectors],
}));

let cuts: FacetCut[];
let facetUsed: string | undefined;
if (env.REMOVE) {
  const victim = current.find((f) => f.facetAddress.toLowerCase() === env.REMOVE!.toLowerCase());
  if (!victim) throw new Error(`${env.REMOVE} serves no selector on ${diamond}`);
  cuts = [{ facetAddress: ethers.ZeroAddress, action: FacetCutAction.Remove, functionSelectors: [...victim.functionSelectors] }];
} else {
  if (!env.FACET) throw new Error("FACET (contract name) or REMOVE (facet address) is required");
  const artifact = await artifacts.readArtifact(env.FACET);
  const exclude = env.EXCLUDE ? env.EXCLUDE.split(",").map((s) => s.trim()) : [];
  const selectors = getSelectors(artifact.abi, exclude);
  let facetAddress = env.FACET_ADDRESS;
  if (!facetAddress) {
    if (!env.EXECUTE && !env.PROPOSE) {
      console.log(`[plan] would deploy ${env.FACET} from ${signer.address}`);
      facetAddress = "0x" + "f".repeat(40);
    } else {
      const facet = await ethers.deployContract(env.FACET);
      facetAddress = await facet.getAddress();
      console.log(`${env.FACET} deployed at ${facetAddress}`);
    }
  }
  cuts = planFacetUpgrade(current, facetAddress, selectors, { replaces: env.REPLACES, diamond });
  facetUsed = facetAddress;
}

const init = env.INIT ?? ethers.ZeroAddress;
const initCalldata = env.INIT_CALLDATA ?? "0x";
const actionName = ["Add", "Replace", "Remove"];
console.log(`diamond ${diamond} on chain ${chainId}`);
for (const c of cuts) console.log(`  ${actionName[c.action]} ${c.functionSelectors.length} selector(s) -> ${c.facetAddress}:`, c.functionSelectors.join(" "));
if (init !== ethers.ZeroAddress) console.log(`  then delegatecall ${init} with ${initCalldata}`);
if (!cuts.length) console.log("  nothing to do: the facet already serves every selector");

if (env.PROPOSE && cuts.length) {
  // a chain whose cuts wait: the whole cut goes out in public now (DiamondCutProposed) and can only run after the delay
  const [delay] = await cut.diamondCutDelay();
  if (delay === 0n) throw new Error("this chain has no cut delay in force (DiamondCutFacet.diamondCutDelay is 0): nothing is proposed without one; arm it (diamondSetCutDelay, GOVERNANCE.md) or run the cut with EXECUTE=1");
  const id = await cut.diamondCutId(cuts, init, initCalldata);
  await cut.diamondProposeCut.staticCall(cuts, init, initCalldata, { from: signer.address });
  const tx = await cut.diamondProposeCut(cuts, init, initCalldata);
  console.log(`sent ${tx.hash}`);
  const receipt = await tx.wait();
  const [readyAt, expiresAt] = await cut.diamondCutReadyAt(id);
  const when = (t: bigint) => new Date(Number(t) * 1000).toISOString();
  console.log(`mined in block ${receipt!.blockNumber}: cut ${id} is proposed (the delay is ${delay} s)`);
  console.log(`  it may run from ${when(readyAt)} until ${when(expiresAt)}; nothing has changed yet`);
  console.log(`  to run it then: the same command with EXECUTE=1 instead of PROPOSE=1${facetUsed ? ` and FACET_ADDRESS=${facetUsed}` : ""}`);
  console.log(`  to call it off: DiamondCutFacet.diamondCancelCut(${id})`);
} else if (env.EXECUTE && cuts.length) {
  // eth_call first: a cut that would revert costs nothing (on a chain whose cuts wait: CutNotProposed, CutNotReady
  // or CutExpired until this exact cut was proposed with PROPOSE=1 and its delay is over)
  await cut.diamondCut.staticCall(cuts, init, initCalldata, { from: signer.address });
  const tx = await cut.diamondCut(cuts, init, initCalldata);
  console.log(`sent ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`mined in block ${receipt!.blockNumber}, status ${receipt!.status}`);
  const after = await loupe.facets();
  console.log(`facets now: ${after.length}`);
} else if (cuts.length) {
  console.log("dry run; set EXECUTE=1 to send (or PROPOSE=1 on a chain whose cuts wait behind a delay)");
}
