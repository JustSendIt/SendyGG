/**
 * On-chain checks for a deployed Send diamond (step 3 of the testnet task).
* Usage: npx hardhat run scripts/check-testnet.ts --network robinhoodTestnet
 * Reads ignition/deployments/chain-<id>/deployed_addresses.json.
 */
import { readFile } from "node:fs/promises";
import { network } from "hardhat";

import { INTERFACE_IDS } from "../lib/diamond.ts";

const { ethers, networkName, networkConfig } = await network.create();
const chainId = Number((await ethers.provider.getNetwork()).chainId);
if (networkConfig.chainId !== undefined && networkConfig.chainId !== chainId) {
  throw new Error(`connected to chain ${chainId}, config says ${networkConfig.chainId}`);
}
const file = `ignition/deployments/chain-${chainId}/deployed_addresses.json`;
const addrs = JSON.parse(await readFile(file, "utf8")) as Record<string, string>;
const diamond = addrs["SendModule#Send"];
const facets = {
  DiamondCutFacet: addrs["SendModule#DiamondCutFacet"],
  DiamondLoupeFacet: addrs["SendModule#DiamondLoupeFacet"],
  OwnershipFacet: addrs["SendModule#OwnershipFacet"],
};
console.log("network", networkName, "chainId", chainId);
console.log("addresses", addrs);

const provider = ethers.provider;

let failures = 0;
const check = (name: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) failures++;
};

for (const [name, a] of Object.entries({ Send: diamond, ...facets, DiamondInit: addrs["SendModule#DiamondInit"] })) {
  const code = await provider.getCode(a);
  check(`${name} has code`, code.length > 2, `${a} (${(code.length - 2) / 2} bytes)`);
}

const loupe = await ethers.getContractAt("DiamondLoupeFacet", diamond);
const owned = await ethers.getContractAt("OwnershipFacet", diamond);

const facetAddresses = (await loupe.facetAddresses()).map((x: string) => x.toLowerCase());
const expected = Object.values(facets).map((x) => x.toLowerCase());
check(
  "facetAddresses() lists the three facets",
  facetAddresses.length === 3 && expected.every((x) => facetAddresses.includes(x)),
  JSON.stringify(facetAddresses),
);

const allFacets = await loupe.facets();
for (const f of allFacets) {
  console.log("  facet", f.facetAddress, "selectors", f.functionSelectors.length, [...f.functionSelectors].join(","));
}

for (const [name, id] of Object.entries(INTERFACE_IDS)) {
  const ok = await loupe.supportsInterface(id);
  check(`supportsInterface(${id}) ${name}`, ok === true, String(ok));
}
const bogus = await loupe.supportsInterface("0xffffffff");
check("supportsInterface(0xffffffff) is false", bogus === false, String(bogus));

const owner = (await owned.owner()).toLowerCase();
const configured = JSON.parse(await readFile("ignition/SendModule.config.json", "utf8")).SendModule.owner.toLowerCase();
check("owner() is the configured owner", owner === configured, `${owner} (configured ${configured})`);
const pending = await owned.pendingOwner();
check("no ownership handover is pending", pending === ethers.ZeroAddress, pending);

// GOVERNANCE.md: off the practice chain a cut is proposed in public and waits before it can run.
try {
  const cutFacet = await ethers.getContractAt("DiamondCutFacet", diamond);
  const [cutDelay, pendingDelay, pendingAt] = await cutFacet.diamondCutDelay();
  check("diamondCut waits behind a delay (diamondSetCutDelay)", chainId === 31337 || cutDelay > 0n, `${cutDelay} s`);
  check("no shorter cut delay is pending", pendingAt === 0n, pendingAt === 0n ? "none" : `${pendingDelay} s from ${pendingAt}`);
} catch (e: any) {
  check("diamondCut waits behind a delay (diamondSetCutDelay)", false, `diamondCutDelay() failed: ${e?.shortMessage ?? e?.message}`);
}

// Unknown selector must revert FunctionNotFound(bytes4).
const sendIface = (await ethers.getContractFactory("Send")).interface;
const unknown = "0xdeadbeef";
try {
  await provider.call({ to: diamond, data: unknown });
  check("unknown selector reverts FunctionNotFound", false, "call succeeded");
} catch (e: any) {
  const data: string | undefined = e?.data ?? e?.info?.error?.data ?? e?.error?.data;
  let decoded = "";
  try {
    const parsed = sendIface.parseError(data!);
    decoded = parsed ? `${parsed.name}(${parsed.args.join(",")})` : "";
  } catch {}
  check("unknown selector reverts FunctionNotFound", decoded === `FunctionNotFound(${unknown})`, decoded || `revert data ${data} / ${e?.shortMessage ?? e?.message}`);
}

// Facet called directly sees empty storage: owner() on the facet is address(0).
const facetDirect = await ethers.getContractAt("OwnershipFacet", facets.OwnershipFacet);
const directOwner = await facetDirect.owner();
check("OwnershipFacet.owner() called directly is address(0)", directOwner === ethers.ZeroAddress, directOwner);

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
