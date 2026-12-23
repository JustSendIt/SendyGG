/**
 * The Sendlings' workshop, prizeDraw and rally modules as lib/world.json cuts them: the selectors match what the
 * Solidity fixture (test/sendlings/ToyFixture.sol) cuts, the seeds relay only player moves the facets serve (never
 * the diamond-only earning hook, never a move of SEND or a wallet's items), and the workshop seed reads the
 * wardrobe catalogue into the slots and tiers LibWorkshop expects.
 */
import { expect } from "chai";
import { artifacts, network } from "hardhat";

import { WORLD, deployWorld } from "../../lib/world.ts";
import { RELAYABLE as WORKSHOP_RELAYABLE, workshopTypes } from "../../lib/seeds/workshop.ts";
import { RELAYABLE as PRIZE_DRAW_RELAYABLE } from "../../lib/seeds/prizeDraw.ts";
import { RELAYABLE as RALLY_RELAYABLE } from "../../lib/seeds/rally.ts";

const { ethers, networkHelpers } = await network.create();

const MODULES = ["workshop", "prizeDraw", "rally"];

describe("Sendlings: workshop, prizeDraw and rally in the world", function () {
  this.timeout(180_000); // it builds a whole world: on a busy machine (other builds running) 40 s wasn't enough
  async function deploy() {
    const [owner] = await ethers.getSigners();
    const sendToken = await ethers.deployContract("MockSendToken", [10n ** 27n, 0n]);
    const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
    const v2Factory = await ethers.deployContract("MockV2Factory");
    return deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
  }

  it("are optional Sendlings modules cut after Season Hall", function () {
    const ids = WORLD.modules.map((m) => m.id);
    for (const id of MODULES) {
      const m = WORLD.modules.find((x) => x.id === id)!;
      expect(m.group).to.equal("Sendlings");
      expect(m.optional, id).to.equal(true);
      expect(ids.indexOf(id)).to.be.greaterThan(ids.indexOf("season"));
    }
  });

  it("cuts in every selector the Solidity fixture lists", async function () {
    const world = await networkHelpers.loadFixture(deploy);
    expect({ workshop: world.selectors.workshop, prizeDraw: world.selectors.prizeDraw, rally: world.selectors.rally }).to.deep.equal({
      workshop: 5 + 3 + 13 + 7, // + workshopWithdraw, workshopRestock (the 78d93b3 audit: S18, S17)
      prizeDraw: 5 + 11 + 7, // + prizeDrawCommitSecret, prizeDrawReveal, prizeDrawSecretOf (the 2026-12-08 audit)
      rally: 4 + 8 + 2 + 2, // + rallyDropSentOff, rallyShineCountsFrom (S8); + rallyOutfitChanged, rallySentOff (#47 #53)
    });
    const rally = await ethers.getContractAt("RallyViewFacet", world.diamond);
    expect((await rally.rallyNow()).season, "the Rally runs on Season Hall's calendar").to.equal(1n);
    const workshop = await ethers.getContractAt("WorkshopViewFacet", world.diamond);
    expect((await workshop.workshopConfig()).cutBps).to.equal(1_000n);
  });

  it("relays only player moves the facets serve", async function () {
    const lists: [string, string[], string][] = [
      ["workshop", WORKSHOP_RELAYABLE, "WorkshopFacet"],
      ["prizeDraw", PRIZE_DRAW_RELAYABLE, "PrizeDrawFacet"],
      ["rally", RALLY_RELAYABLE, "RallyFacet"],
    ];
    const never = ["prizeDrawEarn", "workshopRecycle", "workshopBuild", "workshopRush", "workshopCrack", "rallyFund", "prizeDrawCreate", "prizeDrawGrant"];
    for (const [id, list, facet] of lists) {
      const abi = (await artifacts.readArtifact(facet)).abi as { type: string; name?: string }[];
      for (const fn of list) {
        expect(abi.some((x) => x.type === "function" && x.name === fn), `${id}: ${fn} is a ${facet} function`).to.equal(true);
        expect(never, `${id}: ${fn} must never be relayed`).to.not.include(fn);
      }
    }
  });

  it("reads the wardrobe catalogue into the workshop's slots and tiers", function () {
    const types = workshopTypes();
    expect(types.length).to.equal(310); // (eight Season Hall face pieces, 4f75758)
    for (const [id, slot, tier] of types) {
      expect(id).to.be.within(1, 0xffff);
      expect(slot).to.be.within(0, 7);
      expect(tier).to.be.within(0, 5);
    }
    const perTier = [0, 0, 0, 0, 0, 0];
    for (const t of types) if (t[3]) perTier[t[2]]++;
    expect(Math.max(...perTier), "every tier's Capsule Egg pool fits (128)").to.be.at.most(128);
    expect(types.filter((t) => t[3]).length, "what the Drip Shop doesn't sell hatches from eggs").to.equal(244);
  });
});
