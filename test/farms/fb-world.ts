/**
 * Agent FB's modules driven from TypeScript the way the game UI will: the
 * world deployer cuts them into one diamond, then a player trades through the
 * ABIs (ledger deposit, liquidity, a fee-router swap, distribution).
 */
import { expect } from "chai";
import { network } from "hardhat";

import { deployWorld } from "../../lib/world.ts";
import { NO_DEADLINE } from "../../lib/seeds/farms.ts";

const { ethers, networkHelpers } = await network.create();

const ETH = 1n;
const SEND = 2n;
const TB = ["ledger", "amm", "twap", "referral", "revenue", "pol", "feeRouter"];

async function tbWorldFixture() {
  const [owner, alice] = await ethers.getSigners();
  const sendToken = await ethers.deployContract("MockSendToken", [10n ** 27n, 0n]);
  const world = await deployWorld(ethers, owner.address, { sendToken: await sendToken.getAddress() }, TB);
  return {
    owner,
    alice,
    sendToken,
    world,
    ledger: await ethers.getContractAt("LedgerFacet", world.diamond),
    amm: await ethers.getContractAt("AmmFacet", world.diamond),
    ammView: await ethers.getContractAt("AmmViewFacet", world.diamond),
    router: await ethers.getContractAt("FeeRouterFacet", world.diamond),
    routerAdmin: await ethers.getContractAt("FeeRouterAdminFacet", world.diamond),
    revenue: await ethers.getContractAt("RevenueFacet", world.diamond),
    pol: await ethers.getContractAt("PolFacet", world.diamond),
  };
}

describe("farms DEX and revenue (agent FB) in the world", function () {
  it("cuts the six modules in with their initialisers", async function () {
    const { world, routerAdmin, pol } = await networkHelpers.loadFixture(tbWorldFixture);
    for (const id of TB.slice(1)) expect(world.selectors[id], id).to.be.greaterThan(0);
    const config = await routerAdmin.feeRouterConfig();
    expect(config.feeBps).to.equal(50n);
    expect(config.stakerShareBps).to.equal(10_000n);
    expect((await pol.polState()).maxAccumulateAmount).to.equal(ethers.parseEther("10"));
  });

  it("lets a player seed SEND/ETH, swap through the fee router and fund stakers", async function () {
    const { owner, alice, sendToken, world, ledger, amm, ammView, router, revenue } =
      await networkHelpers.loadFixture(tbWorldFixture);
    const seed = ethers.parseEther("1000000");
    await (await sendToken.approve(world.diamond, seed)).wait();
    await (await ledger.ledgerDepositSend(seed)).wait();
    // the first add opens the pool: its opening fee comes off the top of the ETH sent
    const openingFee = await ammView.ammOpeningFee();
    await (await amm.ammAddLiquidityEth(SEND, seed, 0n, 0n, owner.address, NO_DEADLINE, { value: ethers.parseEther("100") + openingFee })).wait();
    const pool = await ammView.ammPool(1n);
    expect(pool.token0).to.equal(ETH);
    expect(pool.token1).to.equal(SEND);
    expect(pool.reserve0).to.equal(ethers.parseEther("100"));
    expect(pool.reserve1).to.equal(seed);
    expect(await ledger.name(pool.lpTokenId)).to.equal("Send LP ETH/SEND");

    const [quoted, fee] = await router.feeRouterQuote([ETH, SEND], ethers.parseEther("1"));
    expect(fee).to.equal(ethers.parseEther("0.005"));
    await (
      await router
        .connect(alice)
        .feeRouterSwap([ETH, SEND], ethers.parseEther("1"), quoted, alice.address, 50n, { value: ethers.parseEther("1") })
    ).wait();
    expect(await ledger.balanceOf(alice.address, SEND)).to.equal(quoted);

    await (await router.feeRouterDistribute()).wait();
    expect((await revenue.revenueStats()).inbox).to.equal(ethers.parseEther("0.005"));
  });

  it("refuses any pool but SEND/ETH", async function () {
    const { amm } = await networkHelpers.loadFixture(tbWorldFixture);
    await expect(amm.ammCreatePool(SEND, 3n)).to.be.revertedWithCustomError(amm, "AmmNotCurrency").withArgs(3n);
  });
});
