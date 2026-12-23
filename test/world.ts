import { expect } from "chai";
import { artifacts, network } from "hardhat";

import { mergeAbis } from "../lib/diamond.ts";
import { WORLD, deployWorld } from "../lib/world.ts";

const { ethers } = await network.create();

/** EIP-170: the most runtime bytecode a contract may have on Ethereum and Robinhood Chain. */
const MAX_CODE_SIZE = 24_576;

describe("world", function () {
  it("names every module's facets once and gives each module an id of its own", function () {
    const ids = WORLD.modules.map((m) => m.id);
    expect(new Set(ids).size, "module ids").to.equal(ids.length);
    const facets = [...WORLD.core.facets, ...WORLD.modules.flatMap((m) => m.facets)];
    expect(new Set(facets).size, "a facet appears in two modules").to.equal(facets.length);
  });

  it("merges every facet's ABI without a selector clash", async function () {
    const names = ["Send", ...WORLD.core.facets, ...WORLD.modules.flatMap((m) => m.facets)];
    const abis = await Promise.all(names.map(async (name) => (await artifacts.readArtifact(name)).abi));
    expect(() => mergeAbis(abis)).to.not.throw();
  });

  it("keeps every facet and initialiser under the EIP-170 size limit", async function () {
    const names = [...WORLD.core.facets, ...WORLD.modules.flatMap((m) => [...m.facets, ...(m.init ? [m.init.contract] : [])])];
    const tooBig: string[] = [];
    for (const name of names) {
      const size = ((await artifacts.readArtifact(name)).deployedBytecode.length - 2) / 2;
      if (size > MAX_CODE_SIZE) tooBig.push(`${name}: ${size} bytes`);
    }
    expect(tooBig).to.deep.equal([]);
  });

  it("deploys the whole world into one diamond", async function () {
    this.timeout(120_000);
    const [owner] = await ethers.getSigners();
    const sendToken = await ethers.deployContract("MockSendToken", [10n ** 27n, 0n]);
    // SendRH's calls price against WETH through a v2 factory: test stand-ins
    const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
    const v2Factory = await ethers.deployContract("MockV2Factory");
    const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
    const loupe = await ethers.getContractAt("DiamondLoupeFacet", world.diamond);
    const facetAddresses = await loupe.facetAddresses();
    expect(facetAddresses.length).to.equal(WORLD.core.facets.length + WORLD.modules.reduce((n, m) => n + m.facets.length, 0));
    let selectorCount = 0;
    for (const f of await loupe.facets()) selectorCount += f.functionSelectors.length;
    expect(selectorCount).to.equal(7 + 5 + 5 + Object.values(world.selectors).reduce((a, b) => a + b, 0));
    expect(await loupe.supportsInterface("0x0f632fb3"), "ERC-6909").to.equal(true);

    // The Kingdoms inits share one treasure catalogue: the quest and monster
    // seed comes first, and the treasure and craft inits reuse its Dragon
    // Scale by name instead of making a second one.
    const treasure = await ethers.getContractAt("TreasureFacet", world.diamond);
    const names = (await treasure.treasureSchemas()).map((t) => t.name);
    expect(names).to.deep.equal(["Gem", "Dragon Scale", "Goblin Ear", "Wisp Essence", "Kyber Shard", "Gravity Orb"]);
    const craft = await ethers.getContractAt("CraftFacet", world.diamond);
    expect(await craft.craftCount(), "every recipe found its treasure").to.equal(11n);
  });
});
