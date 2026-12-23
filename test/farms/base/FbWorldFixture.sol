// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./FbFixture.sol";
import {IDiamond} from "../../../contracts/interfaces/IDiamond.sol";
import {CurveFacet} from "../../../contracts/farms/CurveFacet.sol";
import {CurveViewFacet} from "../../../contracts/farms/CurveViewFacet.sol";
import {CurveInit} from "../../../contracts/farms/init/CurveInit.sol";
import {IVotingPower} from "../../../contracts/interfaces/IVotingPower.sol";
import {MockVotingPowerFacet} from "../../../contracts/mocks/MockVotingPowerFacet.sol";
import {StakingFacet} from "../../../contracts/farms/StakingFacet.sol";
import {StakingExitFacet} from "../../../contracts/farms/StakingExitFacet.sol";
import {StakingAdminFacet} from "../../../contracts/farms/StakingAdminFacet.sol";
import {StakingViewFacet} from "../../../contracts/farms/StakingViewFacet.sol";
import {StakingInit} from "../../../contracts/farms/init/StakingInit.sol";

/// @dev FB's six real modules (amm, twap, referral, revenue, pol, feeRouter)
///      plus the real curve module, and on request the real staking module
///      instead of a voting-power mock: the cross-module paths the per-module
///      suites only ever ran against mocks (the curve's graduation into the
///      AMM, revenue and referral against real veSEND). Added by the R3 review.
abstract contract FbWorldFixture is FbFixture {
    CurveFacet internal curve;
    CurveViewFacet internal curveView;

    function setUpWorld(bool historyVotes) internal {
        setUpTb(historyVotes);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new CurveFacet()), ADD, _curveSelectors());
        cuts[1] = IDiamond.FacetCut(address(new CurveViewFacet()), ADD, _curveViewSelectors());
        cutIn(cuts, address(new CurveInit()), abi.encodeCall(CurveInit.initCurve, ()));
        curve = CurveFacet(diamond);
        curveView = CurveViewFacet(diamond);
    }

    StakingFacet internal stake;
    StakingExitFacet internal stakeExit;
    StakingViewFacet internal stakeView;

    /// @dev As setUpWorld(false), then swaps the voting-power mock for the REAL
    ///      staking module (all four facets + StakingInit), as world.json does.
    function setUpWorldWithStaking() internal {
        setUpWorld(false);
        IDiamond.FacetCut[] memory rm = new IDiamond.FacetCut[](1);
        rm[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, mockVotingPowerFacetSelectors());
        cutter.diamondCut(rm, address(0), "");
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = IDiamond.FacetCut(address(new StakingFacet()), ADD, _stakingSelectors());
        cuts[1] = IDiamond.FacetCut(address(new StakingExitFacet()), ADD, _stakingExitSelectors());
        cuts[2] = IDiamond.FacetCut(address(new StakingAdminFacet()), ADD, _stakingAdminSelectors());
        cuts[3] = IDiamond.FacetCut(address(new StakingViewFacet()), ADD, _stakingViewSelectors());
        cutIn(cuts, address(new StakingInit()), abi.encodeCall(StakingInit.initStaking, ()));
        stake = StakingFacet(diamond);
        stakeExit = StakingExitFacet(diamond);
        stakeView = StakingViewFacet(diamond);
    }

    function _stakingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = StakingFacet.stakeLock.selector;
        s[1] = StakingFacet.stakeLockWithHero.selector;
        s[2] = StakingFacet.stakeIncreaseAmount.selector;
        s[3] = StakingFacet.stakeExtendLock.selector;
        s[4] = StakingFacet.stakeToggleAutoMaxLock.selector;
        s[5] = StakingFacet.stakeClaim.selector;
        s[6] = StakingFacet.stakeSync.selector;
        s[7] = StakingFacet.stakeCatchUp.selector;
    }

    function _stakingExitSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = StakingExitFacet.stakeWithdraw.selector;
        s[1] = StakingExitFacet.stakeEarlyWithdraw.selector;
        s[2] = StakingExitFacet.stakeEmergencyWithdraw.selector;
    }

    function _stakingAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = StakingAdminFacet.stakeNotifyReward.selector;
        s[1] = StakingAdminFacet.stakeSetRewardRate.selector;
        s[2] = StakingAdminFacet.stakeSetMaxStakePerPosition.selector;
        s[3] = StakingAdminFacet.stakeSetMaxTotalStaked.selector;
        s[4] = StakingAdminFacet.stakeSetNotifier.selector;
        s[5] = StakingAdminFacet.stakeDeclareEmergency.selector;
        s[6] = StakingAdminFacet.stakeSweep.selector;
    }

    function _stakingViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](18);
        s[0] = IVotingPower.stakeVotingPower.selector;
        s[1] = IVotingPower.stakeVotingPowerAt.selector;
        s[2] = IVotingPower.stakeTotalVotingPower.selector;
        s[3] = StakingViewFacet.stakeTotalVotingPowerAt.selector;
        s[4] = StakingViewFacet.stakeNumCheckpoints.selector;
        s[5] = StakingViewFacet.stakeCount.selector;
        s[6] = StakingViewFacet.stakeAt.selector;
        s[7] = StakingViewFacet.stakePosition.selector;
        s[8] = StakingViewFacet.stakePositionsOf.selector;
        s[9] = StakingViewFacet.stakePositionViewsOf.selector;
        s[10] = StakingViewFacet.stakeVotingPositionsOf.selector;
        s[11] = StakingViewFacet.stakePending.selector;
        s[12] = StakingViewFacet.stakeLedgerId.selector;
        s[13] = StakingViewFacet.stakeCalculateBoost.selector;
        s[14] = StakingViewFacet.stakeBoostOf.selector;
        s[15] = StakingViewFacet.stakeStats.selector;
        s[16] = StakingViewFacet.stakeConfig.selector;
        s[17] = StakingViewFacet.stakeIsNotifier.selector;
    }

    function _curveSelectors() internal pure returns (bytes4[] memory s) {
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

    function _curveViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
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
        s[13] = CurveViewFacet.curveGraduationStatus.selector;
    }
}
