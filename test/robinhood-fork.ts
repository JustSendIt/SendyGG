/**
 * The whole Send world on a local fork of Robinhood Chain mainnet, against
 * the REAL $SEND token (SEND_IT, 0xa40a…e105), its Uniswap V2 pair and the
 * router it swaps its fees through. Nothing is sent to the chain: the fork
 * runs in-process, pinned to the block it starts at.
 *
 * What the real token does that a mock does not, and what this checks:
 *   - every transfer pays its owner-set fee (1% today, up to 25%) out of the
 *     amount, to the token contract: deposits credit what arrived, and a
 *     withdrawal pays the fee on the way out;
 *   - a transfer can trigger the token's own swap-and-add-liquidity through
 *     the router, inside our deposit or withdrawal;
 *   - the token's owner can exempt an address from fees, or blacklist it.
 *
 * Run: ROBINHOOD_FORK=1 npm run test:fork   (skipped otherwise; it needs the
 * public RPC, and the public node keeps only ~14 minutes of state).
 */
import { expect } from "chai";
import { network } from "hardhat";

import { deployWorld } from "../lib/world.ts";
import { ROBINHOOD } from "../lib/chains.ts";
import { NO_DEADLINE } from "../lib/seeds/farms.ts";

const FORK = process.env.ROBINHOOD_FORK === "1";
const ETH = 1n;
const SEND = 2n;
/** Arbitrum's per-transaction gas cap, which Robinhood Chain (Nitro) inherits. */
const MAX_TX_GAS = 32_000_000n;

const SEND_IT_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function transfer(address,uint256) returns (bool)",
  "function totalFees(uint256) view returns (uint16)",
  "function isExcludedFromFees(address) view returns (bool)",
  "function owner() view returns (address)",
  "function routerV2() view returns (address)",
  "function pairV2() view returns (address)",
  "function blacklist(address,bool)",
  "function excludeFromFees(address,bool)",
];
const ROUTER_ABI = [
  "function WETH() view returns (address)",
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256) payable",
];

(FORK ? describe : describe.skip)("Robinhood Chain fork: the world against the real $SEND", function () {
  this.timeout(600_000);

  it("deploys the whole world, moves real $SEND in and out, plays, and stays solvent", async function () {
    const { ethers, networkHelpers } = await network.create("robinhoodFork");
    const forkBlock = await ethers.provider.getBlockNumber();
    const [owner, alice, bob, carol] = await ethers.getSigners();
    const token = new ethers.Contract(ROBINHOOD.sendToken, SEND_IT_ABI, ethers.provider);
    expect(await ethers.provider.getCode(ROBINHOOD.sendToken)).to.not.equal("0x");
    const fee = BigInt(await token.totalFees(2)); // wallet-to-wallet transfers, bps
    const router = new ethers.Contract(await token.routerV2(), ROUTER_ABI, ethers.provider);
    console.log(`      fork at L2 block ${forkBlock}; $SEND transfer fee ${Number(fee) / 100}%`);

    // The whole world, with the real token as $SEND.
    const world = await deployWorld(ethers, owner.address, { sendToken: ROBINHOOD.sendToken });
    const d = world.diamond;
    const ledger = await ethers.getContractAt("LedgerFacet", d);
    const amm = await ethers.getContractAt("AmmFacet", d);
    const staking = await ethers.getContractAt("StakingFacet", d);
    const stakingExit = await ethers.getContractAt("StakingExitFacet", d);
    expect((await ledger.ledgerSendToken()).token).to.equal(ROBINHOOD.sendToken);
    expect(await token.isExcludedFromFees(d), "a fresh diamond pays the token's fee").to.equal(false);

    const held = async () => (await ledger.ledgerSendToken()).held;
    const solvent = async (label: string) =>
      expect(await held(), `${label}: the ledger's $SEND equals what the diamond really holds`).to.equal(await token.balanceOf(d));

    // Players buy real $SEND on the real DEX, as anyone on Robinhood would.
    const weth = await router.WETH();
    for (const p of [alice, bob, carol]) {
      const deadline = (await ethers.provider.getBlock("latest"))!.timestamp + 3600;
      await (await router.connect(p).getFunction("swapExactETHForTokensSupportingFeeOnTransferTokens")(0n, [weth, ROBINHOOD.sendToken], p.address, deadline, { value: ethers.parseEther("0.2") })).wait();
      expect(await token.balanceOf(p.address)).to.be.greaterThan(0n);
    }

    // Deposits credit exactly what arrived, after the token's fee.
    const deposit = async (p: typeof alice, amount: bigint): Promise<bigint> => {
      await (await token.connect(p).getFunction("approve")(d, amount)).wait();
      const before: bigint = await token.balanceOf(d);
      await (await ledger.connect(p).ledgerDepositSend(amount)).wait();
      const after: bigint = await token.balanceOf(d);
      const arrived = after - before;
      expect(arrived).to.equal(amount - (amount * fee) / 10_000n);
      return arrived;
    };
    const aliceIn = await deposit(alice, (await token.balanceOf(alice.address)) / 2n);
    expect(await ledger.balanceOf(alice.address, SEND)).to.equal(aliceIn);
    await deposit(bob, (await token.balanceOf(bob.address)) / 2n);
    await deposit(carol, (await token.balanceOf(carol.address)) / 2n);
    await solvent("after deposits");

    // A withdrawal pays the fee on the way out; the preview says how much arrives.
    const out = aliceIn / 4n;
    const preview = await ledger.ledgerWithdrawSendPreview(alice.address, out);
    expect(preview.fee).to.equal((out * fee) / 10_000n);
    const walletBefore = await token.balanceOf(alice.address);
    await (await ledger.connect(alice).ledgerWithdrawSend(out)).wait();
    expect((await token.balanceOf(alice.address)) - walletBefore).to.equal(preview.received);
    await solvent("after a withdrawal");

    // Play inside the diamond: the SEND/ETH pool, a swap, a veSEND lock.
    await (await amm.connect(owner).ammCreatePool(SEND, ETH)).wait();
    const lpSend = (await ledger.balanceOf(bob.address, SEND)) / 2n;
    await (await amm.connect(bob).ammAddLiquidityEth(SEND, lpSend, 0n, 0n, bob.address, NO_DEADLINE, { value: ethers.parseEther("1") })).wait();
    const poolId = await amm.ammPoolOf(SEND, ETH);
    expect(poolId).to.not.equal(0n);
    await (await amm.connect(carol).ammSwapExactEthIn([ETH, SEND], 0n, carol.address, NO_DEADLINE, { value: ethers.parseEther("0.05") })).wait();
    const stakeView = await ethers.getContractAt("StakingViewFacet", d);
    const cap = (await stakeView.stakeConfig()).maxStakePerPosition;
    const half = (await ledger.balanceOf(carol.address, SEND)) / 2n;
    const lockAmount = half < cap ? half : cap;
    const position = await staking.connect(carol).stakeLock.staticCall(lockAmount, 7n * 86_400n);
    await (await staking.connect(carol).stakeLock(lockAmount, 7n * 86_400n)).wait();
    await networkHelpers.time.increase(7 * 86_400 + 1);
    await (await stakingExit.connect(carol).stakeWithdraw(position)).wait();
    await solvent("after play");

    // The token's owner can exempt the diamond: deposits and withdrawals then pay no fee.
    const tokenOwner = await token.owner();
    await networkHelpers.impersonateAccount(tokenOwner);
    await networkHelpers.setBalance(tokenOwner, ethers.parseEther("1"));
    const ownerSigner = await ethers.getSigner(tokenOwner);
    await (await token.connect(ownerSigner).getFunction("excludeFromFees")(d, true)).wait();
    const exempt = await ledger.ledgerWithdrawSendPreview(bob.address, 10n ** 18n);
    expect(exempt.fee).to.equal(0n);
    const bobWallet = await token.balanceOf(bob.address);
    await (await ledger.connect(bob).ledgerWithdrawSend(10n ** 18n)).wait();
    expect((await token.balanceOf(bob.address)) - bobWallet).to.equal(10n ** 18n);
    await solvent("after a fee-exempt withdrawal");

    // A blacklisted player cannot withdraw to itself, but its ledger SEND is
    // not stuck: it moves inside the ledger to another address and leaves from there.
    await (await token.connect(ownerSigner).getFunction("blacklist")(alice.address, true)).wait();
    await expect(ledger.connect(alice).ledgerWithdrawSend(10n ** 18n)).to.be.revertedWithCustomError(ledger, "LedgerSendTransferFailed");
    const aliceLeft = await ledger.balanceOf(alice.address, SEND);
    await (await ledger.connect(alice).transfer(owner.address, SEND, aliceLeft)).wait();
    await (await ledger.connect(owner).ledgerWithdrawSend(aliceLeft)).wait();
    await solvent("after the blacklist detour");

    // Everyone leaves: every player's ledger SEND goes back to their wallet.
    for (const p of [bob, carol]) {
      const bal = await ledger.balanceOf(p.address, SEND);
      if (bal > 0n) await (await ledger.connect(p).ledgerWithdrawSend(bal)).wait();
    }
    await solvent("after everyone left");

    // Every transaction fits Robinhood Chain's per-transaction gas cap.
    const latest = await ethers.provider.getBlockNumber();
    let maxGas = 0n;
    let txs = 0;
    for (let n = forkBlock + 1; n <= latest; n++) {
      const block = await ethers.provider.getBlock(n);
      for (const hash of block!.transactions) {
        const r = await ethers.provider.getTransactionReceipt(hash);
        if (r!.gasUsed > maxGas) maxGas = r!.gasUsed;
        txs++;
      }
    }
    console.log(`      ${txs} transactions; the largest used ${maxGas.toLocaleString()} gas`);
    expect(maxGas).to.be.lessThan(MAX_TX_GAS);
  });
});
