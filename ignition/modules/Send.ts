/**
 * Deploys the Send diamond with its three standard facets and runs
 * DiamondInit.init() in the same transaction as the constructor cuts.
 *
 *   npx hardhat ignition deploy ignition/modules/Send.ts                              # local simulated chain
 *   npx hardhat ignition deploy ignition/modules/Send.ts --network robinhoodTestnet --verify
 *   npx hardhat ignition deploy ignition/modules/Send.ts --network robinhood --verify
 *
 * Parameters:
 *   SendModule.owner   initial ERC-173 owner. Defaults to the network's first
 *                      configured account (accounts[0]), which is also the
 *                      deployer unless --default-sender says otherwise.
 *
 * Ignition reads parameters from ignition/SendModule.config.json automatically
 * (see ignition/SendModule.config.example.json), or from the file given with
 * --parameters <path.json>. Any other file name is ignored.
 */
import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { Interface } from "ethers";
import { artifacts } from "hardhat";

import { FacetCutAction, getSelectors } from "../../lib/diamond.ts";

const diamondCutAbi = (await artifacts.readArtifact("DiamondCutFacet")).abi;
const diamondLoupeAbi = (await artifacts.readArtifact("DiamondLoupeFacet")).abi;
const ownershipAbi = (await artifacts.readArtifact("OwnershipFacet")).abi;
const diamondInitAbi = (await artifacts.readArtifact("DiamondInit")).abi;

const initCalldata = new Interface(diamondInitAbi).encodeFunctionData("init");

export default buildModule("SendModule", (m) => {
  const owner = m.getParameter("owner", m.getAccount(0));

  const diamondCutFacet = m.contract("DiamondCutFacet");
  const diamondLoupeFacet = m.contract("DiamondLoupeFacet");
  const ownershipFacet = m.contract("OwnershipFacet");
  const diamondInit = m.contract("DiamondInit");

  const cuts = [
    {
      facetAddress: diamondCutFacet,
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(diamondCutAbi),
    },
    {
      facetAddress: diamondLoupeFacet,
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(diamondLoupeAbi),
    },
    {
      facetAddress: ownershipFacet,
      action: FacetCutAction.Add,
      functionSelectors: getSelectors(ownershipAbi),
    },
  ];

  const send = m.contract("Send", [cuts, { owner, init: diamondInit, initCalldata }]);

  return { send, diamondCutFacet, diamondLoupeFacet, ownershipFacet, diamondInit };
});
