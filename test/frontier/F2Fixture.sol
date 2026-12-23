// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {SequencerFacet} from "../../contracts/frontier/SequencerFacet.sol";
import {SequencerViewFacet} from "../../contracts/frontier/SequencerViewFacet.sol";
import {SequencerInit} from "../../contracts/frontier/init/SequencerInit.sol";
import {LendingFacet} from "../../contracts/frontier/LendingFacet.sol";
import {LendingLiquidateFacet} from "../../contracts/frontier/LendingLiquidateFacet.sol";
import {LendingAdminFacet} from "../../contracts/frontier/LendingAdminFacet.sol";
import {LendingViewFacet} from "../../contracts/frontier/LendingViewFacet.sol";
import {LendingInit} from "../../contracts/frontier/init/LendingInit.sol";
import {RugEscrowFacet} from "../../contracts/frontier/RugEscrowFacet.sol";
import {RugEscrowViewFacet} from "../../contracts/frontier/RugEscrowViewFacet.sol";
import {RugEscrowInit} from "../../contracts/frontier/init/RugEscrowInit.sol";

/// @dev Test-only stand-in for the market and oracle modules the credit
///      union reads by self-call: a SEND/ETH pool id, its reserves and a
///      30-minute average, all set by the test, so prices are exact.
contract MockLendingMarketFacet {
    bytes32 private constant SLOT = keccak256("test.frontier.lending.market");

    struct Market {
        uint256 poolId;
        uint256 twap; // wei of ETH per 1e24 SEND
        uint8 status;
        uint256 reserveSend;
        uint256 reserveEth;
        bool ethFirst;
    }

    function _m() private pure returns (Market storage m) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            m.slot := slot
        }
    }

    function mockMarketSet(uint256 poolId, uint256 twap, uint8 status, uint256 reserveSend, uint256 reserveEth, bool ethFirst)
        external
    {
        Market storage m = _m();
        m.poolId = poolId;
        m.twap = twap;
        m.status = status;
        m.reserveSend = reserveSend;
        m.reserveEth = reserveEth;
        m.ethFirst = ethFirst;
    }

    function ammPoolOf(uint256, uint256) external view returns (uint256) {
        return _m().poolId;
    }

    function ammReserves(uint256)
        external
        view
        returns (uint256 token0, uint256 token1, uint256 reserve0, uint256 reserve1)
    {
        Market storage m = _m();
        return m.ethFirst
            ? (LibLedger.ETH, LibLedger.SEND, m.reserveEth, m.reserveSend)
            : (LibLedger.SEND, LibLedger.ETH, m.reserveSend, m.reserveEth);
    }

    function twapTryConsult(uint256, uint256 tokenIn, uint256 amountIn, uint256)
        external
        view
        returns (uint256 amountOut, uint8 status)
    {
        Market storage m = _m();
        if (m.status != 0) return (0, m.status);
        amountOut = tokenIn == LibLedger.SEND ? (amountIn * m.twap) / 1e24 : (amountIn * 1e24) / m.twap;
        status = 0;
    }
}

/// @dev Cuts the sequencer beacon, the credit union and the launch escrow
///      in as lib/world.json lists them (no state, so it mixes with any
///      other fixture).
abstract contract F2Cuts is SendFixture {
    function cutSequencer() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new SequencerFacet()), ADD, sequencerSelectors());
        cuts[1] = IDiamond.FacetCut(address(new SequencerViewFacet()), ADD, sequencerViewSelectors());
        cutIn(cuts, address(new SequencerInit()), abi.encodeCall(SequencerInit.initSequencer, ()));
    }

    function cutLending() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = IDiamond.FacetCut(address(new LendingFacet()), ADD, lendingSelectors());
        cuts[1] = IDiamond.FacetCut(address(new LendingLiquidateFacet()), ADD, lendingLiquidateSelectors());
        cuts[2] = IDiamond.FacetCut(address(new LendingAdminFacet()), ADD, lendingAdminSelectors());
        cuts[3] = IDiamond.FacetCut(address(new LendingViewFacet()), ADD, lendingViewSelectors());
        cutIn(cuts, address(new LendingInit()), abi.encodeCall(LendingInit.initLending, ()));
    }

    function cutMockMarket() internal {
        bytes4[] memory s = new bytes4[](4);
        s[0] = MockLendingMarketFacet.mockMarketSet.selector;
        s[1] = MockLendingMarketFacet.ammPoolOf.selector;
        s[2] = MockLendingMarketFacet.ammReserves.selector;
        s[3] = MockLendingMarketFacet.twapTryConsult.selector;
        cutIn(address(new MockLendingMarketFacet()), s, address(0), "");
    }

    function cutRugEscrow() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new RugEscrowFacet()), ADD, rugEscrowSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RugEscrowViewFacet()), ADD, rugEscrowViewSelectors());
        cutIn(cuts, address(new RugEscrowInit()), abi.encodeCall(RugEscrowInit.initRugEscrow, ()));
    }

    // ------------------------------------------------------------------
    // selector lists (every function of every facet)
    // ------------------------------------------------------------------

    function sequencerSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = SequencerFacet.sequencerPost.selector;
        s[1] = SequencerFacet.sequencerSetAttester.selector;
        s[2] = SequencerFacet.sequencerSetGracePeriod.selector;
        s[3] = SequencerFacet.sequencerIsUp.selector;
        s[4] = SequencerFacet.sequencerRequireUp.selector;
    }

    function sequencerViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = SequencerViewFacet.sequencerStatus.selector;
        s[1] = SequencerViewFacet.sequencerLatestRoundData.selector;
        s[2] = SequencerViewFacet.sequencerAttesters.selector;
        s[3] = SequencerViewFacet.sequencerIsAttester.selector;
        s[4] = SequencerViewFacet.sequencerRound.selector;
        s[5] = SequencerViewFacet.sequencerHistory.selector;
        s[6] = SequencerViewFacet.sequencerConfig.selector;
    }

    function lendingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = LendingFacet.lendingSupply.selector;
        s[1] = LendingFacet.lendingWithdraw.selector;
        s[2] = LendingFacet.lendingDepositCollateral.selector;
        s[3] = LendingFacet.lendingWithdrawCollateral.selector;
        s[4] = LendingFacet.lendingBorrow.selector;
        s[5] = LendingFacet.lendingRepay.selector;
        s[6] = LendingFacet.lendingAccrue.selector;
    }

    function lendingLiquidateSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = LendingLiquidateFacet.lendingLiquidate.selector;
    }

    function lendingAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = LendingAdminFacet.lendingSetRisk.selector;
        s[1] = LendingAdminFacet.lendingSetRates.selector;
        s[2] = LendingAdminFacet.lendingSetCaps.selector;
        s[3] = LendingAdminFacet.lendingWithdrawReserves.selector;
        s[4] = LendingAdminFacet.lendingSweepStranded.selector;
    }

    function lendingViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = LendingViewFacet.lendingPool.selector;
        s[1] = LendingViewFacet.lendingPosition.selector;
        s[2] = LendingViewFacet.lendingSupplyOf.selector;
        s[3] = LendingViewFacet.lendingQuoteLiquidation.selector;
        s[4] = LendingViewFacet.lendingBorrowers.selector;
        s[5] = LendingViewFacet.lendingPrice.selector;
        s[6] = LendingViewFacet.lendingSequencerGate.selector;
        s[7] = LendingViewFacet.lendingHeld.selector;
        s[8] = LendingViewFacet.lendingConfig.selector;
    }

    function rugEscrowSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = RugEscrowFacet.rugEscrowOpen.selector;
        s[1] = RugEscrowFacet.rugEscrowApproveMilestone.selector;
        s[2] = RugEscrowFacet.rugEscrowRelease.selector;
        s[3] = RugEscrowFacet.rugEscrowFlag.selector;
        s[4] = RugEscrowFacet.rugEscrowConfirm.selector;
        s[5] = RugEscrowFacet.rugEscrowCure.selector;
        s[6] = RugEscrowFacet.rugEscrowPostRefundRoot.selector;
        s[7] = RugEscrowFacet.rugEscrowClaimRefund.selector;
        s[8] = RugEscrowFacet.rugEscrowReclaimOnSilence.selector;
        s[9] = RugEscrowFacet.rugEscrowSweepRemainder.selector;
        s[10] = RugEscrowFacet.rugEscrowSetOpenings.selector;
        s[11] = RugEscrowFacet.rugEscrowSetCleanFee.selector;
        s[12] = RugEscrowFacet.rugEscrowSweepStranded.selector;
    }

    function rugEscrowViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = RugEscrowViewFacet.rugEscrowCount.selector;
        s[1] = RugEscrowViewFacet.rugEscrowGet.selector;
        s[2] = RugEscrowViewFacet.rugEscrowCovenant.selector;
        s[3] = RugEscrowViewFacet.rugEscrowCovenants.selector;
        s[4] = RugEscrowViewFacet.rugEscrowIsClaimed.selector;
        s[5] = RugEscrowViewFacet.rugEscrowLaunchReport.selector;
        s[6] = RugEscrowViewFacet.rugEscrowsOf.selector;
        s[7] = RugEscrowViewFacet.rugEscrowLeaf.selector;
        s[8] = RugEscrowViewFacet.rugEscrowHeld.selector;
        s[9] = RugEscrowViewFacet.rugEscrowConfig.selector;
    }
}

/// @dev Shared setup for the sequencer beacon, the credit union and the launch escrow.
abstract contract F2Fixture is F2Cuts {
    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant T0 = 1_700_000_000;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal rugger = makeAddr("rugger");
    address internal stranger = makeAddr("stranger");
}
