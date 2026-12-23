// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {BribeInit} from "../../contracts/farms/init/BribeInit.sol";
import {
    ITgBribeEvents,
    BribePotView,
    BribeClaimView,
    BribeConfig,
    BribeAlreadyInitialized,
    BribeZeroAmount,
    BribeTokenNotWhitelisted,
    BribeNotCurrency,
    BribeInvalidGauge,
    BribeEpochClosed,
    BribeTooSmall,
    BribeFeeAboveMax,
    BribeFeeOutOfRange,
    BribeMinTooHigh,
    BribeClaimNotOpen,
    BribeNothingToClaim,
    BribeBelowQuorum,
    BribeSelfBribe,
    BribeTooManyEpochs,
    BribeTooManyTransfers,
    BribeRefundNotOpen,
    BribeNotRefundable,
    BribeNothingToRefund,
    BribeNoGauge
} from "../../contracts/farms/libraries/LibSendBribe.sol";

contract BribeNoGaugeTest is FaBase {
    function test_BribesNeedTheGaugeModule() public {
        setUpStaking();
        cutFarm();
        cutBribe();
        farmAdmin.farmAdd(lpId(1), 100);
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        vm.expectRevert(BribeNoGauge.selector);
        bribe.bribeDeposit(1, 0, SEND, 10_000 ether, 500);
        vm.expectRevert(BribeNoGauge.selector);
        bribe.bribeClaim(0, 1);
        assertFalse(bribeView.bribeDepositOpen(0));
        BribeInit init = new BribeInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initBribe();
        vm.expectRevert(BribeAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(BribeInit.initBribe, ()));
    }
}

contract BribeTest is FaBase {
    address internal treasury = makeAddr("treasury");
    address internal erin = makeAddr("erin");
    uint256 internal pa;
    uint256 internal pb;
    uint256 internal pc;
    bytes32 internal constant SALT = keccak256("salt");

    function setUp() public {
        setUpStaking();
        cutFarm();
        cutGauge();
        cutBribe();
        admin.adminSetTreasury(treasury);
        farmAdmin.farmAdd(lpId(1), 100);
        farmAdmin.farmAdd(lpId(1), 100);
        farmAdmin.farmAdd(lpId(1), 100);
        pa = lockAs(alice, 10_000 ether, MAX_LOCK); // 40,000 veSEND each
        pb = lockAs(bob, 10_000 ether, MAX_LOCK);
        pc = lockAs(carol, 10_000 ether, MAX_LOCK);
        vm.warp(epochStart(1) + 1 hours);
        giveSend(erin, 300_000_000 ether);
    }

    function bribeEscrow() internal pure returns (address) {
        return LibLedger.escrow("farms.bribe");
    }

    function depositAs(address who, uint256 g, uint256 epoch, uint256 token, uint256 amount) internal returns (uint256) {
        vm.prank(who);
        return bribe.bribeDeposit(g, epoch, token, amount, 500);
    }

    function commitAs(address who, uint256 pos, uint256[] memory g, uint256[] memory w) internal {
        uint256 epoch = gaugeView.gaugeCurrentEpoch();
        bytes32 h = gaugeView.gaugeComputeCommitment(who, pos, g, w, SALT, epoch);
        vm.prank(who);
        gauge.gaugeCommit(pos, h);
    }

    function revealAs(address who, uint256 pos, uint256[] memory g, uint256[] memory w) internal {
        vm.prank(who);
        gauge.gaugeReveal(pos, g, w, SALT);
    }

    function toRevealWindow(uint256 epoch) internal {
        vm.warp(epochStart(epoch) + 6 days);
    }

    function toFinal(uint256 epoch) internal {
        vm.warp(epochStart(epoch + 1) + GRACE + 1);
    }

    function assertSolvent() internal view {
        assertEq(bal(bribeEscrow(), SEND), bribeView.bribeHeld(SEND), "SEND held");
        assertEq(bal(bribeEscrow(), ETH), bribeView.bribeHeld(ETH), "ETH held");
    }

    // ------------------------------------------------------------------
    // settings
    // ------------------------------------------------------------------

    function test_InitSetsTheFeeAndTheTwoCurrencies() public view {
        BribeConfig memory c = bribeView.bribeConfig();
        assertEq(c.feeBps, 300);
        assertEq(c.maxFeeBps, 500);
        assertTrue(c.ethWhitelisted);
        assertTrue(c.sendWhitelisted);
        assertEq(c.ethMinimum, 0.001 ether);
        assertEq(c.sendMinimum, 10_000 ether); // 0.001 ETH at 10,000,000 SEND per ETH
        assertEq(c.claimQuorum, 1000 ether);
        assertEq(c.refundGrace, 14 days);
        assertEq(c.maxClaimEpochs, 500);
        assertEq(c.maxBatchTransfers, 200);
        assertEq(c.maxTokensPerPot, 20);
        assertEq(c.escrow, bribeEscrow());
        assertEq(c.treasury, treasury);
    }

    function test_SettingsAreTheOwnersAndBounded() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        bribeAdmin.bribeSetFee(100);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        bribeAdmin.bribeSetWhitelist(SEND, false);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        bribeAdmin.bribeSetMinAmount(SEND, 1);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(BribeFeeOutOfRange.selector, 0));
        bribeAdmin.bribeSetFee(0);
        vm.expectRevert(abi.encodeWithSelector(BribeFeeOutOfRange.selector, 501));
        bribeAdmin.bribeSetFee(501);
        vm.expectRevert(abi.encodeWithSelector(BribeNotCurrency.selector, lpId(1)));
        bribeAdmin.bribeSetWhitelist(lpId(1), true);
        vm.expectRevert(abi.encodeWithSelector(BribeNotCurrency.selector, lpId(1)));
        bribeAdmin.bribeSetMinAmount(lpId(1), 1);
        vm.expectRevert(abi.encodeWithSelector(BribeMinTooHigh.selector, 1e25 + 1, 1e25));
        bribeAdmin.bribeSetMinAmount(SEND, 1e25 + 1);
        vm.expectRevert(abi.encodeWithSelector(BribeMinTooHigh.selector, 1e24 + 1, 1e24));
        bribeAdmin.bribeSetMinAmount(ETH, 1e24 + 1); // the ETH bound is unchanged
        bribeAdmin.bribeSetMinAmount(SEND, 20_000 ether);
        assertEq(bribeView.bribeMinimumOf(SEND), 20_000 ether);
        bribeAdmin.bribeSetFee(500);
        assertEq(depositAs(erin, 1, 1, SEND, 100_000 ether), 95_000 ether);
    }

    // ------------------------------------------------------------------
    // deposits
    // ------------------------------------------------------------------

    function test_DepositTakesTheFeeAndHoldsTheRest() public {
        vm.prank(erin);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgBribeEvents.BribeDeposited(erin, 1, 1, SEND, 970_000 ether, 30_000 ether);
        assertEq(bribe.bribeDeposit(1, 1, SEND, 1_000_000 ether, 500), 970_000 ether);
        assertEq(bal(treasury, SEND), 30_000 ether);
        assertEq(bal(bribeEscrow(), SEND), 970_000 ether);
        assertEq(bribeView.bribeFeesPaid(SEND), 30_000 ether);
        assertEq(bribeView.bribeDepositOf(1, 1, SEND, erin), 970_000 ether);
        BribePotView memory p = bribeView.bribePot(1, 1);
        assertEq(p.tokens.length, 1);
        assertEq(p.amounts[0], 970_000 ether);
        assertTrue(p.depositOpen);
        assertEq(p.claimOpensAt, epochStart(2) + GRACE);
        assertEq(p.refundOpensAt, epochStart(2) + GRACE + 14 days);
        assertEq(bribeView.bribeCount(), 1);
        assertEq(bribeView.bribeAt(0).gauge, 1);

        // ETH can come with the call
        vm.deal(erin, 1 ether);
        vm.prank(erin);
        assertEq(bribe.bribeDeposit{value: 1 ether}(1, 1, ETH, 1 ether, 500), 0.97 ether);
        assertEq(bal(treasury, ETH), 0.03 ether);
        assertEq(bribeView.bribePot(1, 1).tokens.length, 2);
        assertSolvent();
    }

    /// @dev Regression (R4 review): the owner sets the fee with no delay, so a
    ///      depositor bounds it like slippage. A fee raised under a pending
    ///      deposit makes that deposit revert instead of charging more.
    function test_RegressionTheDepositorCapsTheFee() public {
        bribeAdmin.bribeSetFee(500); // the owner raises 3% -> 5% under a pending deposit
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeFeeAboveMax.selector, 500, 300));
        bribe.bribeDeposit(1, 1, SEND, 1_000_000 ether, 300);
        vm.prank(erin);
        assertEq(bribe.bribeDeposit(1, 1, SEND, 1_000_000 ether, 500), 950_000 ether);
        assertEq(bal(treasury, SEND), 50_000 ether);
        assertSolvent();
    }

    function test_DepositsGoOnTheCurrentOrNextEpoch() public {
        depositAs(erin, 1, 2, SEND, 10_000 ether);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeEpochClosed.selector, 3));
        bribe.bribeDeposit(1, 3, SEND, 10_000 ether, 500);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeEpochClosed.selector, 0));
        bribe.bribeDeposit(1, 0, SEND, 10_000 ether, 500);
        vm.warp(epochStart(1) + 6 days - 5 minutes); // commits closed
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeEpochClosed.selector, 1));
        bribe.bribeDeposit(1, 1, SEND, 10_000 ether, 500);
        assertFalse(bribeView.bribeDepositOpen(1));
        assertTrue(bribeView.bribeDepositOpen(2));
    }

    function test_DepositRejectsBadInput() public {
        vm.startPrank(erin);
        vm.expectRevert(BribeZeroAmount.selector);
        bribe.bribeDeposit(1, 1, SEND, 0, 500);
        vm.expectRevert(abi.encodeWithSelector(BribeTokenNotWhitelisted.selector, lpId(1)));
        bribe.bribeDeposit(1, 1, lpId(1), 10_000 ether, 500);
        vm.expectRevert(abi.encodeWithSelector(BribeInvalidGauge.selector, 0));
        bribe.bribeDeposit(0, 1, SEND, 10_000 ether, 500);
        vm.expectRevert(abi.encodeWithSelector(BribeInvalidGauge.selector, 4));
        bribe.bribeDeposit(4, 1, SEND, 10_000 ether, 500);
        vm.expectRevert(abi.encodeWithSelector(BribeTooSmall.selector, 10_000 ether - 1, 10_000 ether));
        bribe.bribeDeposit(1, 1, SEND, 10_000 ether - 1, 500);
        vm.stopPrank();
        farmAdmin.farmSetActive(2, false);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeInvalidGauge.selector, 2));
        bribe.bribeDeposit(2, 1, SEND, 10_000 ether, 500);
    }

    /// @dev Regression for the original `VoteIncentives`: ETH bribes skipped the
    ///      token whitelist entirely.
    function test_RegressionTheWhitelistAppliesToEth() public {
        bribeAdmin.bribeSetWhitelist(ETH, false);
        vm.deal(erin, 1 ether);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeTokenNotWhitelisted.selector, ETH));
        bribe.bribeDeposit{value: 1 ether}(1, 1, ETH, 1 ether, 500);
        bribeAdmin.bribeSetWhitelist(ETH, true);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeTooSmall.selector, 0.001 ether - 1, 0.001 ether));
        bribe.bribeDeposit{value: 0.001 ether - 1}(1, 1, ETH, 0.001 ether - 1, 500);
        vm.prank(erin);
        bribe.bribeDeposit{value: 0.001 ether}(1, 1, ETH, 0.001 ether, 500);
    }

    function test_PauseStopsDepositsNotClaimsOrRefunds() public {
        depositAs(erin, 1, 1, SEND, 1_000_000 ether);
        depositAs(erin, 3, 1, SEND, 1_000_000 ether);
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        admin.adminSetPaused(BRIBE, true);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, BRIBE));
        bribe.bribeDeposit(1, 1, SEND, 1_000_000 ether, 500);
        toRevealWindow(1);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toFinal(1);
        vm.prank(alice);
        bribe.bribeClaim(1, 1);
        vm.warp(block.timestamp + 14 days);
        vm.prank(erin);
        assertEq(bribe.bribeRefund(1, 3, SEND), 970_000 ether);
    }

    // ------------------------------------------------------------------
    // claims
    // ------------------------------------------------------------------

    /// @dev Regression for the original `VoteIncentives`/1751-1753: bribes were
    ///      paid on a separate vote ledger that steered no emission. Here the
    ///      only votes are the gauge module's, and shares follow them exactly.
    function test_RegressionVotersArePaidFromTheirGaugeVotes() public {
        depositAs(erin, 1, 1, SEND, 1_000_000 ether); // 970,000 net
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000)); // 20,000 on gauge 1
        commitAs(bob, pb, arr(1, 2, 3), arr(3000, 2000, 5000)); // 12,000 on gauge 1
        vm.prank(carol);
        gauge.gaugeVote(pc, arr(1, 2), arr(5000, 5000)); // open vote: steers, earns no bribe
        toRevealWindow(1);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        revealAs(bob, pb, arr(1, 2, 3), arr(3000, 2000, 5000));
        assertEq(gaugeView.gaugeWeightAt(1, 1), 52_000 ether);
        assertEq(gaugeView.gaugeRevealedWeightAt(1, 1), 32_000 ether);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BribeClaimNotOpen.selector, epochStart(2) + GRACE));
        bribe.bribeClaim(1, 1);
        toFinal(1);

        (uint256[] memory tokens, uint256[] memory amounts) = bribeView.bribeClaimable(alice, 1, 1);
        assertEq(tokens[0], SEND);
        assertEq(amounts[0], (970_000 ether * 20_000) / 32_000);
        BribeClaimView[] memory list = bribeView.bribeClaimablesOf(bob);
        assertEq(list.length, 1);
        assertEq(list[0].amounts[0], (970_000 ether * 12_000) / 32_000);

        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgBribeEvents.BribeClaimed(alice, 1, 1, SEND, 606_250 ether);
        assertEq(bribe.bribeClaim(1, 1), 1);
        vm.prank(bob);
        bribe.bribeClaim(1, 1);
        assertEq(bal(alice, SEND), 606_250 ether);
        assertEq(bal(bob, SEND), 363_750 ether);
        vm.prank(carol);
        vm.expectRevert(BribeNothingToClaim.selector);
        bribe.bribeClaim(1, 1);
        vm.prank(alice);
        vm.expectRevert(BribeNothingToClaim.selector);
        bribe.bribeClaim(1, 1);
        assertEq(bribeView.bribeDustOf(1, 1, SEND), 0);
        assertSolvent();
    }

    function test_ClaimNeedsQuorumAndNoSelfBribe() public {
        uint256 pd = lockAs(dave, 1000 ether, 30 days); // 456.9 veSEND, from epoch 2
        vm.warp(epochStart(2) + 1 hours);
        depositAs(erin, 3, 2, SEND, 100_000 ether);
        giveSend(alice, 100_000 ether);
        depositAs(alice, 1, 2, SEND, 100_000 ether);
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        commitAs(dave, pd, arr(2, 3), arr(5000, 5000)); // 228.45 on each
        toRevealWindow(2);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        revealAs(dave, pd, arr(2, 3), arr(5000, 5000));
        toFinal(2);
        vm.prank(alice);
        vm.expectRevert(BribeSelfBribe.selector);
        bribe.bribeClaim(2, 1);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(BribeBelowQuorum.selector, 228.45 ether, 1000 ether));
        bribe.bribeClaim(2, 3);
    }

    /// @dev Regression (Send Farms panel / R4 batch): the depositor's revealed
    ///      votes count toward the quorum and every voter's pro-rata total,
    ///      but the self-bribe rule refuses its claim. As the only revealer it
    ///      left the whole pot stuck (quorum met, so no refund either). Its
    ///      own vote share of its own deposit now comes back as a refund.
    function test_RegressionTheOnlyRevealerDepositorGetsItsWholeDepositBack() public {
        vm.warp(epochStart(2) + 1 hours);
        giveSend(alice, 6_000_000 ether);
        depositAs(alice, 1, 2, SEND, 6_000_000 ether); // 5,820,000 net
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toRevealWindow(2);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BribeClaimNotOpen.selector, epochStart(3) + GRACE));
        bribe.bribeRefund(2, 1, SEND); // the tally is not final yet
        toFinal(2);
        vm.prank(alice);
        vm.expectRevert(BribeSelfBribe.selector);
        bribe.bribeClaim(2, 1); // the rule stays: never earned from its own deposit
        assertEq(bribeView.bribeRefundable(2, 1, SEND, alice), 5_820_000 ether);
        uint256 before = bal(alice, SEND);
        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgBribeEvents.BribeRefunded(alice, 2, 1, SEND, 5_820_000 ether);
        assertEq(bribe.bribeRefund(2, 1, SEND), 5_820_000 ether);
        assertEq(bal(alice, SEND) - before, 5_820_000 ether);
        assertEq(bribeView.bribeDustOf(2, 1, SEND), 0, "nothing stranded");
        assertEq(bribeView.bribeHeld(SEND), 0);
        vm.prank(alice);
        vm.expectRevert(BribeNothingToRefund.selector);
        bribe.bribeRefund(2, 1, SEND);
        assertSolvent();
    }

    /// @dev With other voters, the depositor gets back exactly its own vote
    ///      share of its own deposit; the other voters' shares are untouched.
    function test_RegressionADepositorTakesBackItsOwnVoteShareOfItsDeposit() public {
        vm.warp(epochStart(2) + 1 hours);
        giveSend(alice, 1_000_000 ether);
        depositAs(alice, 1, 2, SEND, 1_000_000 ether); // 970,000 net
        depositAs(erin, 1, 2, SEND, 1_000_000 ether); // 970,000 net
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000)); // 20,000 on gauge 1
        commitAs(bob, pb, arr(1, 2), arr(5000, 5000)); // 20,000 on gauge 1
        toRevealWindow(2);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        revealAs(bob, pb, arr(1, 2), arr(5000, 5000));
        toFinal(2);
        vm.prank(bob);
        bribe.bribeClaim(2, 1);
        assertEq(bal(bob, SEND), 970_000 ether, "half of the 1,940,000 pot");
        vm.prank(alice);
        assertEq(bribe.bribeRefund(2, 1, SEND), 485_000 ether, "half of its own 970,000");
        vm.prank(erin); // a depositor that did not vote refunds nothing once quorum is met
        vm.expectRevert(abi.encodeWithSelector(BribeNotRefundable.selector, 40_000 ether));
        bribe.bribeRefund(2, 1, SEND);
        // Alice's vote share of ERIN's deposit stays unclaimed: the self-bribe
        // rule bars a depositor from that whole pot, as in the source.
        assertEq(bribeView.bribeDustOf(2, 1, SEND), 485_000 ether);
        assertEq(bribeView.bribeHeld(SEND), 485_000 ether);
        assertSolvent();
    }

    function test_SubQuorumAndUnvotedBribesGoBack() public {
        depositAs(erin, 3, 1, SEND, 1_000_000 ether); // nobody votes gauge 3
        depositAs(erin, 1, 1, SEND, 1_000_000 ether);
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toRevealWindow(1);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toFinal(1);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeRefundNotOpen.selector, epochStart(2) + GRACE + 14 days));
        bribe.bribeRefund(1, 3, SEND);
        vm.warp(epochStart(2) + GRACE + 14 days);
        vm.prank(erin);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgBribeEvents.BribeRefunded(erin, 1, 3, SEND, 970_000 ether);
        bribe.bribeRefund(1, 3, SEND);
        vm.prank(erin);
        vm.expectRevert(BribeNothingToRefund.selector);
        bribe.bribeRefund(1, 3, SEND);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(BribeNotRefundable.selector, 20_000 ether));
        bribe.bribeRefund(1, 1, SEND);
        vm.prank(stranger);
        vm.expectRevert(BribeNothingToRefund.selector);
        bribe.bribeRefund(1, 3, ETH);
        assertSolvent();
    }

    function test_BatchClaimsSeveralEpochs() public {
        depositAs(erin, 1, 1, SEND, 1_000_000 ether);
        depositAs(erin, 1, 2, SEND, 2_000_000 ether);
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toRevealWindow(1);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        vm.warp(epochStart(2) + 1 hours);
        commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toRevealWindow(2);
        revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        toFinal(2);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(BribeTooManyEpochs.selector, 501));
        bribe.bribeClaimBatch(0, 501, 1);
        vm.expectRevert(BribeNothingToClaim.selector);
        bribe.bribeClaimBatch(2, 2, 1);
        assertEq(bribe.bribeClaimBatch(0, 3, 1), 2);
        assertEq(bal(alice, SEND), 970_000 ether + 1_940_000 ether);
        vm.expectRevert(BribeNothingToClaim.selector);
        bribe.bribeClaimBatch(0, 3, 1);
        vm.stopPrank();
        assertSolvent();
    }

    function test_BatchClaimsAreCappedAtTwoHundredTransfers() public {
        giveEth(erin, 1 ether); // ledger ETH already held, no msg.value
        for (uint256 e = 1; e <= 101; ++e) {
            vm.warp(epochStart(e) + 1 hours);
            depositAs(erin, 1, e, SEND, 10_000 ether);
            vm.prank(erin);
            bribe.bribeDeposit(1, e, ETH, 0.001 ether, 500);
            commitAs(alice, pa, arr(1, 2), arr(5000, 5000));
            toRevealWindow(e);
            revealAs(alice, pa, arr(1, 2), arr(5000, 5000));
        }
        toFinal(101);
        vm.prank(alice);
        vm.expectRevert(BribeTooManyTransfers.selector);
        bribe.bribeClaimBatch(1, 102, 1);
        vm.prank(alice);
        assertEq(bribe.bribeClaimBatch(1, 101, 1), 200);
        vm.prank(alice);
        assertEq(bribe.bribeClaimBatch(101, 102, 1), 2);
        assertSolvent();
    }

    // ------------------------------------------------------------------
    // fuzz: payouts never exceed the pot, the escrow always matches
    // ------------------------------------------------------------------

    function testFuzz_BribesPayAtMostWhatWasDeposited(uint256 seed) public {
        uint256 s1 = 10_000 ether + (seed % 100_000_000 ether);
        uint256 s2 = 0.001 ether + ((seed >> 64) % 10 ether);
        depositAs(erin, 1, 1, SEND, s1);
        vm.deal(erin, s2);
        vm.prank(erin);
        bribe.bribeDeposit{value: s2}(1, 1, ETH, s2, 500);
        address[3] memory who = [alice, bob, carol];
        uint256[3] memory pos = [pa, pb, pc];
        uint256[3] memory wt;
        for (uint256 i; i < 3; ++i) {
            wt[i] = 1 + (uint256(keccak256(abi.encode(seed, i))) % 4999);
            commitAs(who[i], pos[i], arr(1, 2, 3), arr(wt[i], 5000, 5000 - wt[i]));
        }
        toRevealWindow(1);
        for (uint256 i; i < 3; ++i) {
            revealAs(who[i], pos[i], arr(1, 2, 3), arr(wt[i], 5000, 5000 - wt[i]));
        }
        toFinal(1);
        uint256 netSend = s1 - (s1 * 300) / 10000;
        uint256 netEth = s2 - (s2 * 300) / 10000;
        for (uint256 i; i < 3; ++i) {
            vm.prank(who[i]);
            try bribe.bribeClaim(1, 1) {} catch {}
            assertSolvent();
        }
        uint256 paidSend = bal(alice, SEND) + bal(bob, SEND) + bal(carol, SEND);
        uint256 paidEth = bal(alice, ETH) + bal(bob, ETH) + bal(carol, ETH);
        assertLe(paidSend, netSend);
        assertLe(paidEth, netEth);
        assertLe(netSend - paidSend, 3);
        assertLe(netEth - paidEth, 3);
        assertEq(bribeView.bribeHeld(SEND), netSend - paidSend);
    }
}
