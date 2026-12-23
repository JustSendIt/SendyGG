// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {MockFcVotingHistoryFacet} from "../../contracts/mocks/MockFcVotingHistoryFacet.sol";
import {MockCurveAmmFacet} from "../../contracts/mocks/MockCurveAmmFacet.sol";
import {GrantFacet} from "../../contracts/farms/GrantFacet.sol";
import {GrantPayFacet} from "../../contracts/farms/GrantPayFacet.sol";
import {GrantViewFacet} from "../../contracts/farms/GrantViewFacet.sol";
import {GrantInit} from "../../contracts/farms/init/GrantInit.sol";
import {BountyFacet} from "../../contracts/farms/BountyFacet.sol";
import {BountyViewFacet} from "../../contracts/farms/BountyViewFacet.sol";
import {BountyInit} from "../../contracts/farms/init/BountyInit.sol";
import {PremiumFacet} from "../../contracts/farms/PremiumFacet.sol";
import {PremiumViewFacet} from "../../contracts/farms/PremiumViewFacet.sol";
import {PremiumInit} from "../../contracts/farms/init/PremiumInit.sol";
import {DropFacet} from "../../contracts/farms/DropFacet.sol";
import {DropAdminFacet} from "../../contracts/farms/DropAdminFacet.sol";
import {DropViewFacet} from "../../contracts/farms/DropViewFacet.sol";
import {DropInit} from "../../contracts/farms/init/DropInit.sol";
import {CurveFacet} from "../../contracts/farms/CurveFacet.sol";
import {CurveViewFacet} from "../../contracts/farms/CurveViewFacet.sol";
import {CurveInit} from "../../contracts/farms/init/CurveInit.sol";

/// @dev Shared setup for agent FC's module tests (grant, bounty, premium,
///      drop, curve): cuts a module in exactly as lib/world.json does, plus
///      the test-only veSEND and AMM stand-ins. Selector lists are generated
///      from the facets' ABIs.
abstract contract FcBase is SendFixture {
    uint256 internal constant START = 1_750_000_000; // a realistic block timestamp

    function setUpTc() internal {
        setUpSend();
        vm.warp(START);
    }

    function cutVotingPower() internal {
        cutIn(address(new MockVotingPowerFacet()), mockVotingPowerSelectors(), address(0), "");
    }

    function cutVotingHistory() internal {
        cutIn(address(new MockFcVotingHistoryFacet()), mockTcVotingHistorySelectors(), address(0), "");
    }

    function cutGrant() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new GrantFacet()), ADD, grantSelectors());
        cuts[1] = IDiamond.FacetCut(address(new GrantPayFacet()), ADD, grantPaySelectors());
        cuts[2] = IDiamond.FacetCut(address(new GrantViewFacet()), ADD, grantViewSelectors());
        cutIn(cuts, address(new GrantInit()), abi.encodeCall(GrantInit.initGrant, ()));
    }

    function cutBounty() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new BountyFacet()), ADD, bountySelectors());
        cuts[1] = IDiamond.FacetCut(address(new BountyViewFacet()), ADD, bountyViewSelectors());
        cutIn(cuts, address(new BountyInit()), abi.encodeCall(BountyInit.initBounty, ()));
    }

    function cutPremium() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new PremiumFacet()), ADD, premiumSelectors());
        cuts[1] = IDiamond.FacetCut(address(new PremiumViewFacet()), ADD, premiumViewSelectors());
        cutIn(cuts, address(new PremiumInit()), abi.encodeCall(PremiumInit.initPremium, ()));
    }

    function cutDrop() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new DropFacet()), ADD, dropSelectors());
        cuts[1] = IDiamond.FacetCut(address(new DropAdminFacet()), ADD, dropAdminSelectors());
        cuts[2] = IDiamond.FacetCut(address(new DropViewFacet()), ADD, dropViewSelectors());
        cutIn(cuts, address(new DropInit()), abi.encodeCall(DropInit.initDrop, ()));
    }

    function cutCurve() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new CurveFacet()), ADD, curveSelectors());
        cuts[1] = IDiamond.FacetCut(address(new CurveViewFacet()), ADD, curveViewSelectors());
        cutIn(cuts, address(new CurveInit()), abi.encodeCall(CurveInit.initCurve, ()));
    }

    function cutCurveAmm() internal {
        cutIn(address(new MockCurveAmmFacet()), mockCurveAmmSelectors(), address(0), "");
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function mockVotingPowerSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = MockVotingPowerFacet.mockSetVotingPower.selector;
        s[1] = MockVotingPowerFacet.stakeVotingPower.selector;
        s[2] = MockVotingPowerFacet.stakeVotingPowerAt.selector;
        s[3] = MockVotingPowerFacet.stakeTotalVotingPower.selector;
        s[4] = MockVotingPowerFacet.stakeTotalVotingPowerAt.selector;
    }

    function mockTcVotingHistorySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = MockFcVotingHistoryFacet.mockTcSetPower.selector;
        s[1] = MockFcVotingHistoryFacet.stakeTotalVotingPower.selector;
        s[2] = MockFcVotingHistoryFacet.stakeVotingPower.selector;
        s[3] = MockFcVotingHistoryFacet.stakeVotingPowerAt.selector;
        s[4] = MockFcVotingHistoryFacet.stakeTotalVotingPowerAt.selector;
    }

    function grantSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = GrantFacet.grantFinalize.selector;
        s[1] = GrantFacet.grantFund.selector;
        s[2] = GrantFacet.grantPropose.selector;
        s[3] = GrantFacet.grantVote.selector;
    }

    function grantPaySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = GrantPayFacet.grantAbortCancelApproved.selector;
        s[1] = GrantPayFacet.grantCancel.selector;
        s[2] = GrantPayFacet.grantExecuteCancelApproved.selector;
        s[3] = GrantPayFacet.grantLapse.selector;
        s[4] = GrantPayFacet.grantLapseStale.selector;
        s[5] = GrantPayFacet.grantProposeCancelApproved.selector;
        s[6] = GrantPayFacet.grantRelease.selector;
    }

    function grantViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = GrantViewFacet.grantAt.selector;
        s[1] = GrantViewFacet.grantConfig.selector;
        s[2] = GrantViewFacet.grantCooldownEnds.selector;
        s[3] = GrantViewFacet.grantCount.selector;
        s[4] = GrantViewFacet.grantEscrow.selector;
        s[5] = GrantViewFacet.grantIdsByStatus.selector;
        s[6] = GrantViewFacet.grantMilestones.selector;
        s[7] = GrantViewFacet.grantNextPayment.selector;
        s[8] = GrantViewFacet.grantOutcome.selector;
        s[9] = GrantViewFacet.grantPot.selector;
        s[10] = GrantViewFacet.grantProposalsOf.selector;
        s[11] = GrantViewFacet.grantRange.selector;
        s[12] = GrantViewFacet.grantStats.selector;
        s[13] = GrantViewFacet.grantVoteOf.selector;
        s[14] = GrantViewFacet.grantVotingPowerOf.selector;
        s[15] = GrantViewFacet.grantsTo.selector;
    }

    function bountySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = BountyFacet.bountyCancel.selector;
        s[1] = BountyFacet.bountyComplete.selector;
        s[2] = BountyFacet.bountyCreate.selector;
        s[3] = BountyFacet.bountyEmergencyCancel.selector;
        s[4] = BountyFacet.bountyForceCancel.selector;
        s[5] = BountyFacet.bountyRefundStale.selector;
        s[6] = BountyFacet.bountySetMinReward.selector;
        s[7] = BountyFacet.bountySubmit.selector;
        s[8] = BountyFacet.bountyVote.selector;
    }

    function bountyViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = BountyViewFacet.bountyAt.selector;
        s[1] = BountyViewFacet.bountyConfig.selector;
        s[2] = BountyViewFacet.bountyCount.selector;
        s[3] = BountyViewFacet.bountyEscrow.selector;
        s[4] = BountyViewFacet.bountyHasSubmitted.selector;
        s[5] = BountyViewFacet.bountyIdsCreatedBy.selector;
        s[6] = BountyViewFacet.bountyIdsEnteredBy.selector;
        s[7] = BountyViewFacet.bountyIdsVotedBy.selector;
        s[8] = BountyViewFacet.bountyPowerOf.selector;
        s[9] = BountyViewFacet.bountyStats.selector;
        s[10] = BountyViewFacet.bountySubmissionAt.selector;
        s[11] = BountyViewFacet.bountySubmissions.selector;
        s[12] = BountyViewFacet.bountyTimeline.selector;
        s[13] = BountyViewFacet.bountyVoteOf.selector;
    }

    function premiumSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = PremiumFacet.premiumCancel.selector;
        s[1] = PremiumFacet.premiumLockPass.selector;
        s[2] = PremiumFacet.premiumReconcile.selector;
        s[3] = PremiumFacet.premiumReconcileMany.selector;
        s[4] = PremiumFacet.premiumSetPass.selector;
        s[5] = PremiumFacet.premiumSetPrices.selector;
        s[6] = PremiumFacet.premiumSubscribe.selector;
        s[7] = PremiumFacet.premiumUnlockPass.selector;
        s[8] = PremiumFacet.premiumWithdrawToTreasury.selector;
    }

    function premiumViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = PremiumViewFacet.premiumConfig.selector;
        s[1] = PremiumViewFacet.premiumEscrow.selector;
        s[2] = PremiumViewFacet.premiumHasSubscription.selector;
        s[3] = PremiumViewFacet.premiumIsActive.selector;
        s[4] = PremiumViewFacet.premiumIsPass.selector;
        s[5] = PremiumViewFacet.premiumPaidBy.selector;
        s[6] = PremiumViewFacet.premiumPassOf.selector;
        s[7] = PremiumViewFacet.premiumQuote.selector;
        s[8] = PremiumViewFacet.premiumStats.selector;
        s[9] = PremiumViewFacet.premiumStatusOf.selector;
        s[10] = PremiumViewFacet.premiumSubscriberAt.selector;
        s[11] = PremiumViewFacet.premiumSubscriberCount.selector;
        s[12] = PremiumViewFacet.premiumSubscribers.selector;
        s[13] = PremiumViewFacet.premiumSubscriptionOf.selector;
    }

    function dropSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = DropFacet.dropAcceptCreator.selector;
        s[1] = DropFacet.dropCancel.selector;
        s[2] = DropFacet.dropCreate.selector;
        s[3] = DropFacet.dropMint.selector;
        s[4] = DropFacet.dropTransferCreator.selector;
        s[5] = DropFacet.dropWithdraw.selector;
    }

    function dropAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = DropAdminFacet.dropFreezePlaceholder.selector;
        s[1] = DropAdminFacet.dropReveal.selector;
        s[2] = DropAdminFacet.dropSetContractURI.selector;
        s[3] = DropAdminFacet.dropSetMaxPerWallet.selector;
        s[4] = DropAdminFacet.dropSetMerkleRoot.selector;
        s[5] = DropAdminFacet.dropSetMintPrice.selector;
        s[6] = DropAdminFacet.dropSetPhase.selector;
        s[7] = DropAdminFacet.dropSetPlaceholderURI.selector;
        s[8] = DropAdminFacet.dropSetPlatformFee.selector;
    }

    function dropViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = DropViewFacet.dropAllowlistLeaf.selector;
        s[1] = DropViewFacet.dropAt.selector;
        s[2] = DropViewFacet.dropCollectionsOf.selector;
        s[3] = DropViewFacet.dropConfig.selector;
        s[4] = DropViewFacet.dropContractURI.selector;
        s[5] = DropViewFacet.dropCount.selector;
        s[6] = DropViewFacet.dropEscrow.selector;
        s[7] = DropViewFacet.dropMinterOf.selector;
        s[8] = DropViewFacet.dropMintsOf.selector;
        s[9] = DropViewFacet.dropOwnedOf.selector;
        s[10] = DropViewFacet.dropQuote.selector;
        s[11] = DropViewFacet.dropRoyaltyInfo.selector;
        s[12] = DropViewFacet.dropTokenId.selector;
        s[13] = DropViewFacet.dropTokenInfo.selector;
        s[14] = DropViewFacet.dropTokenURI.selector;
        s[15] = DropViewFacet.dropVerifyProof.selector;
        s[16] = DropViewFacet.dropWithdrawPreview.selector;
    }

    function curveSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = CurveFacet.curveBuy.selector;
        s[1] = CurveFacet.curveClaimOpenerFees.selector;
        s[2] = CurveFacet.curveFinalizeGraduation.selector;
        s[3] = CurveFacet.curveOpenSale.selector;
        s[4] = CurveFacet.curveSell.selector;
        s[5] = CurveFacet.curveSetConfig.selector;
        s[6] = CurveFacet.curveSweepVenueFees.selector;
        s[7] = CurveFacet.curveTransferOpener.selector;
    }

    function curveViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[13] = CurveViewFacet.curveGraduationStatus.selector;
        s[0] = CurveViewFacet.curveAccounts.selector;
        s[1] = CurveViewFacet.curveAt.selector;
        s[2] = CurveViewFacet.curveConfig.selector;
        s[3] = CurveViewFacet.curveCount.selector;
        s[4] = CurveViewFacet.curveFees.selector;
        s[5] = CurveViewFacet.curveIdsOf.selector;
        s[6] = CurveViewFacet.curveIdsTradedBy.selector;
        s[7] = CurveViewFacet.curveLimits.selector;
        s[8] = CurveViewFacet.curvePositionOf.selector;
        s[9] = CurveViewFacet.curveProgress.selector;
        s[10] = CurveViewFacet.curveQuoteBuy.selector;
        s[11] = CurveViewFacet.curveQuoteSell.selector;
        s[12] = CurveViewFacet.curveSpotPrice.selector;
    }

    function mockCurveAmmSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = MockCurveAmmFacet.ammAddLiquidity.selector;
        s[1] = MockCurveAmmFacet.ammCreatePool.selector;
        s[2] = MockCurveAmmFacet.ammLpTokenId.selector;
        s[3] = MockCurveAmmFacet.ammPoolOf.selector;
        s[4] = MockCurveAmmFacet.ammReserves.selector;
        s[5] = MockCurveAmmFacet.mockCurveAmmSetRefuse.selector;
    }
}
