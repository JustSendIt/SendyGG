// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "../farms/base/FbFixture.sol";
import {F2Cuts} from "./F2Fixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {SequencerFacet} from "../../contracts/frontier/SequencerFacet.sol";
import {LendingFacet} from "../../contracts/frontier/LendingFacet.sol";
import {LendingLiquidateFacet} from "../../contracts/frontier/LendingLiquidateFacet.sol";
import {LendingViewFacet} from "../../contracts/frontier/LendingViewFacet.sol";
import "../../contracts/frontier/libraries/LibFrLending.sol";

/// @dev The credit union against the real market and oracle modules (no
///      mocks): the price it reads is the oracle's 30-minute consult of the
///      SEND/ETH pool, a dump only reaches liquidations through the average,
///      and the sequencer beacon gates it all.
contract LendingMarketTest is FbFixture, F2Cuts {
    LendingFacet internal lend;
    LendingLiquidateFacet internal liq;
    LendingViewFacet internal views;
    uint256 internal poolId;
    address internal borrower = makeAddr("borrower");
    address internal rugger = makeAddr("rugger");

    /// @dev 1,000,000,000 SEND against 100 ETH: 10,000,000 SEND per ETH.
    uint256 internal constant S = 1e27;
    uint256 internal constant E = 100 ether;

    function setUp() public {
        setUpTb(false);
        cutSequencer();
        cutLending();
        lend = LendingFacet(diamond);
        liq = LendingLiquidateFacet(diamond);
        views = LendingViewFacet(diamond);
        (poolId,) = seedPool(S, E);
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        giveEth(alice, 100 ether);
        vm.prank(alice);
        lend.lendingSupply(ETH, 50 ether);
        giveSend(borrower, 5e26);
        vm.prank(borrower);
        lend.lendingDepositCollateral(ETH, 5e26); // 50 ETH of SEND
    }

    function test_ThePriceIsTheOraclesThirtyMinuteConsult() public view {
        LendingPriceView memory v = views.lendingPrice();
        assertTrue(v.ok, "the oracle answers a 30-minute consult");
        assertEq(v.ammPoolId, poolId);
        assertEq(v.twap, twap.twapConsult(poolId, SEND, 1e24, 30 minutes));
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        assertEq(v.spot, (r0 * 1e24) / r1, "ETH per 1,000,000 SEND from the reserves");
        assertApproxEqRel(v.twap, 1e17, 1e15, "about 0.1 ETH per 1,000,000 SEND");
        assertTrue(views.lendingSequencerGate().ok, "the beacon settled during the bootstrap");
    }

    function test_ADumpReachesLiquidationsOnlyThroughTheAverage() public {
        uint256 room = views.lendingPosition(ETH, borrower).maxBorrow;
        assertApproxEqRel(room, 25 ether, 1e16);
        vm.prank(borrower);
        lend.lendingBorrow(ETH, 24 ether);

        // Rugger sells 500,000,000 SEND, half the pool's: spot falls by more than half at once
        giveSend(rugger, 5e26);
        vm.prank(rugger);
        amm.ammSwapExactIn(sendToEth(), 5e26, 0, rugger, type(uint256).max);
        LendingPriceView memory v = views.lendingPrice();
        assertLt(v.spot, (v.twap * 60) / 100);
        LendingPositionView memory p = views.lendingPosition(ETH, borrower);
        assertFalse(p.liquidatable, "the average has not moved yet");
        assertEq(p.maxBorrow, 0, "but borrowing is judged at the dumped spot");
        vm.prank(rugger);
        vm.expectRevert();
        liq.lendingLiquidate(ETH, borrower, type(uint256).max);

        // the keepers carry the new price into the average over the next hour
        for (uint256 i; i < 6; ++i) {
            keeperUpdate(poolId, 15 minutes);
        }
        v = views.lendingPrice();
        assertTrue(v.ok);
        p = views.lendingPosition(ETH, borrower);
        assertTrue(p.liquidatable, "24 ETH owed on ~22 ETH of SEND");
        uint256 ethBefore = bal(rugger, ETH);
        vm.prank(rugger);
        (uint256 repaid, uint256 seized) = liq.lendingLiquidate(ETH, borrower, type(uint256).max);
        assertGt(repaid, 0);
        assertEq(bal(rugger, ETH), ethBefore - repaid);
        assertEq(bal(rugger, SEND), seized);
        // the seized SEND is worth the repayment plus the 10% bonus at the average
        assertApproxEqRel((seized * v.twap) / 1e24, (repaid * 11) / 10, 1e12);
        _assertBooks();
    }

    function test_AnOutageFreezesTheCreditUnion() public {
        vm.prank(borrower);
        lend.lendingBorrow(ETH, 10 ether);
        SequencerFacet(diamond).sequencerPost(true);
        vm.prank(borrower);
        vm.expectRevert(abi.encodeWithSelector(LendingSequencerNotReady.selector, 1, 0));
        lend.lendingBorrow(ETH, 1 ether);
        vm.prank(borrower);
        lend.lendingRepay(ETH, borrower, 1 ether);
        _assertBooks();
    }

    function _assertBooks() internal view {
        address esc = LibLedger.escrow("frontier.lending");
        assertEq(bal(esc, ETH), views.lendingHeld(ETH));
        assertEq(bal(esc, SEND), views.lendingHeld(SEND));
        assertEscrowsBalanced();
    }
}
