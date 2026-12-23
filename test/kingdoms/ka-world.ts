/**
 * Agent KA's Kingdoms modules (hero, heroDrop, train, quest, monster, arena)
 * deployed from lib/world.json the way the game does it, then one short
 * playthrough through the merged diamond: fund the SEND reward pot, mint a
 * hero, quest, fight, claim the daily reward.
 */
import { expect } from "chai";
import { network } from "hardhat";

import { deployWorld } from "../../lib/world.ts";

const { ethers, networkHelpers } = await network.create();

const KA = ["ledger", "hero", "heroDrop", "train", "quest", "monster", "arena"];
const SEND = 2n;
const e18 = 10n ** 18n;
const GOLD = 1000n * e18; // the Kingdom's price unit, 1,000 SEND (LibKdPot.GOLD)

describe("kingdoms (agent KA) in the world", function () {
  async function deployKa() {
    const [owner, alice] = await ethers.getSigners();
    const sendToken = await ethers.deployContract("MockSendToken", [10n ** 27n, 0n]);
    const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress() }, KA);
    return { owner, alice, sendToken, world };
  }

  it("cuts in every selector the Solidity fixture lists", async function () {
    const { world } = await networkHelpers.loadFixture(deployKa);
    expect(world.selectors).to.deep.equal({
      ledger: world.selectors.ledger,
      hero: 22,
      heroDrop: 9,
      train: 8,
      quest: 17,
      monster: 24,
      arena: 24,
    });
  });

  it("plays a short session paid from the reward pot", async function () {
    const { owner, alice, sendToken, world } = await networkHelpers.loadFixture(deployKa);
    const d = world.diamond;
    const ledger = await ethers.getContractAt("LedgerFacet", d);
    const hero = await ethers.getContractAt("HeroFacet", d);
    const heroView = await ethers.getContractAt("HeroViewFacet", d);
    const quest = await ethers.getContractAt("QuestFacet", d);
    const monster = await ethers.getContractAt("MonsterFacet", d);
    const arena = await ethers.getContractAt("ArenaFacet", d);

    await (await sendToken.approve(d, 1000n * GOLD)).wait();
    await (await ledger.ledgerDepositSend(1000n * GOLD)).wait();
    await (await hero.heroFundPot(1000n * GOLD)).wait();
    expect((await heroView.heroPot()).balance).to.equal(1000n * GOLD);

    await (await hero.connect(alice).heroMint("Arthur", true, 0, alice.address, { value: 16n * 10n ** 15n })).wait();
    expect(await heroView.heroIdsOf(alice.address)).to.deep.equal([1n]);
    expect(await ledger.balanceOf(owner.address, 1n)).to.equal(16n * 10n ** 15n); // treasury = owner

    await (await quest.connect(alice).questStartGold(1, 1)).wait();
    await networkHelpers.time.increase(600); // Village Errands: 600 s at agility 10
    await (await quest.connect(alice).questEndGold(1, 1)).wait();
    expect(await ledger.balanceOf(alice.address, SEND)).to.equal(10n * GOLD); // 10,000 SEND

    await (await monster.connect(alice).monsterFightBasic(1, 1)).wait();
    expect((await heroView.heroGet(1)).xp).to.equal(1n);

    await (await arena.connect(alice).arenaDailyReward(1)).wait();
    expect(await ledger.balanceOf(alice.address, SEND)).to.equal(110n * GOLD); // + the 100,000 SEND daily
    expect((await heroView.heroPot()).balance).to.equal(890n * GOLD);
    expect(await ledger.totalSupply(SEND)).to.equal(1000n * GOLD); // no SEND was minted
  });
});
