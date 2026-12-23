/**
 * The testnet's playability fixes (QA, 2026-10-29), on the contracts: the
 * owner-settable minimums the testnet seeds lower (lib/forge-world.ts
 * `AMOUNTS`), with the contracts' own values as the defaults and the ceilings.
 * The seeds themselves (the lowered minimums, three rockets on the Rocket Pad,
 * the oracle's four owner snapshots) are checked by test/forge-world.ts.
 */
import { expect } from "chai";
import { network } from "hardhat";

import { deployWorld } from "../lib/world.ts";
import { NO_DEADLINE } from "../lib/seeds/farms.ts";

const { ethers, networkHelpers } = await network.create();
const { time } = networkHelpers;

const ETH = 1n;
const SEND = 2n;
const E18 = 10n ** 18n;
const send = (n: number | bigint) => BigInt(n) * E18;
const eth = (s: string) => ethers.parseEther(s);

async function tx(p: Promise<{ wait: () => Promise<unknown> }>) {
  return (await p).wait();
}

async function world() {
  const [owner, alice, bob] = await ethers.getSigners();
  const sendToken = await ethers.deployContract("MockSendToken", [10n ** 28n, 0n]);
  const weth = await ethers.deployContract("TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, 10n ** 24n, owner.address]);
  const v2Factory = await ethers.deployContract("MockV2Factory");
  const w = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress(), weth: await weth.getAddress(), v2Factory: await v2Factory.getAddress() });
  const D = w.diamond;
  const c = {
    ledger: await ethers.getContractAt("LedgerFacet", D),
    amm: await ethers.getContractAt("AmmFacet", D),
    farm: await ethers.getContractAt("FarmFacet", D),
    farmAdmin: await ethers.getContractAt("FarmAdminFacet", D),
    farmView: await ethers.getContractAt("FarmViewFacet", D),
    revenue: await ethers.getContractAt("RevenueFacet", D),
    staking: await ethers.getContractAt("StakingFacet", D),
  };
  for (const who of [owner, alice, bob]) {
    if (who !== owner) await tx(sendToken.transfer(who.address, send(1_000_000_000)));
    await tx(sendToken.connect(who).approve(w.diamond, ethers.MaxUint256));
    await tx(c.ledger.connect(who).ledgerDepositSend(send(900_000_000)));
  }
  return { owner, alice, bob, c };
}

describe("testnet playability: owner-settable minimums", function () {
  it("the Fields: 1,000 LP by default, lowered by the owner to as little as 1 wei, never raised", async function () {
    const { owner, alice, bob, c } = await world();
    await tx(c.amm.connect(alice).ammAddLiquidityEth(SEND, send(1_000_000), 0n, 0n, alice.address, NO_DEADLINE, { value: eth("0.1") }));
    const pool = await c.amm.ammPoolOf(SEND, ETH);
    const lp = (1n << 248n) | pool;
    await tx(c.farmAdmin.connect(owner).farmAdd(lp, 100n));
    expect((await c.farmView.farmConfig()).minStake).to.equal(send(1_000));
    await expect(c.farm.connect(alice).farmStake(1n, E18)).to.be.revertedWithCustomError(c.farm, "FarmStakeBelowMinimum").withArgs(E18, send(1_000));

    await expect(c.farmAdmin.connect(bob).farmSetMinStake(E18)).to.be.revertedWithCustomError(c.farmAdmin, "NotContractOwner");
    await expect(c.farmAdmin.farmSetMinStake(send(1_000) + 1n)).to.be.revertedWithCustomError(c.farmAdmin, "FarmMinStakeOutOfRange");
    await expect(c.farmAdmin.farmSetMinStake(E18)).to.emit(c.farmAdmin, "FarmMinStakeSet").withArgs(E18);
    expect((await c.farmView.farmConfig()).minStake).to.equal(E18);
    await tx(c.farm.connect(alice).farmStake(1n, E18)); // one LP plants now
    await expect(c.farmAdmin.farmSetMinStake(0n)).to.emit(c.farmAdmin, "FarmMinStakeSet").withArgs(send(1_000));
    expect((await c.farmView.farmConfig()).minStake, "0 restores the contract's own").to.equal(send(1_000));
  });

  it("the Revenue Well: 1 ETH by default, lowered by the owner, never raised", async function () {
    const { owner, alice, bob, c } = await world();
    await tx(c.staking.connect(alice).stakeLock(send(100_000), 365n * 86_400n)); // the 10,000 veSEND an epoch needs
    await time.increase(60);
    await tx(c.revenue.connect(bob).revenueDeposit(eth("0.001"), { value: eth("0.001") }));
    await expect(c.revenue.revenueDistribute()).to.be.revertedWithCustomError(c.revenue, "RevenueAmountTooSmall").withArgs(eth("0.001"), eth("1"));

    await expect(c.revenue.connect(bob).revenueSetMinDistribute(eth("0.001"))).to.be.revertedWithCustomError(c.revenue, "NotContractOwner");
    await expect(c.revenue.connect(owner).revenueSetMinDistribute(eth("1") + 1n)).to.be.revertedWithCustomError(c.revenue, "RevenueMinDistributeOutOfRange");
    await expect(c.revenue.revenueSetMinDistribute(eth("0.001"))).to.emit(c.revenue, "RevenueMinDistributeSet").withArgs(eth("0.001"));
    expect((await c.revenue.revenueConfig()).minDistributeAmount).to.equal(eth("0.001"));
    await expect(c.revenue.revenueDistribute()).to.emit(c.revenue, "RevenueEpochDistributed");
    await tx(c.revenue.revenueSetMinDistribute(0n));
    expect((await c.revenue.revenueConfig()).minDistributeAmount, "0 restores the contract's own").to.equal(eth("1"));
  });
});
