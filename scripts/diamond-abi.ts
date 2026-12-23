/**
 * Writes one ABI for the whole diamond (every facet's functions, events and
 * errors plus the diamond's own) to abi/Send.diamond.json, the file a
 * front-end or indexer uses against the diamond address. Fails if two facets
 * define the same function, because only one facet can serve a selector.
 * It is written outside artifacts/ on purpose: a second JSON file named after
 * a contract there makes Hardhat's artifact lookup ambiguous (HHE1001).
 *
 *   npx hardhat build && npx hardhat run scripts/diamond-abi.ts
 *   FACETS=DiamondCutFacet,DiamondLoupeFacet,OwnershipFacet,MyFacet npx hardhat run scripts/diamond-abi.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import type { InterfaceAbi } from "ethers";
import { artifacts } from "hardhat";

import { mergeAbis } from "../lib/diamond.ts";

const names = (process.env.FACETS ?? "DiamondCutFacet,DiamondLoupeFacet,OwnershipFacet").split(",").map((s) => s.trim()).filter(Boolean);
const abis: InterfaceAbi[] = [(await artifacts.readArtifact("Send")).abi];
for (const name of names) abis.push((await artifacts.readArtifact(name)).abi);
const abi = mergeAbis(abis, { strict: true });

await mkdir("abi", { recursive: true });
const out = "abi/Send.diamond.json";
await writeFile(out, JSON.stringify({ contractName: "Send", facets: names, abi }, null, 2) + "\n");
console.log(`${out}: ${abi.filter((f) => f.type === "function").length} functions, ${abi.filter((f) => f.type === "event").length} events, ${abi.filter((f) => f.type === "error").length} errors from Send + ${names.join(", ")}`);
