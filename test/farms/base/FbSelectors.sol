// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

// Generated from the compiled ABIs: every external function of each TB facet.
import {AmmFacet} from "../../../contracts/farms/AmmFacet.sol";
import {AmmViewFacet} from "../../../contracts/farms/AmmViewFacet.sol";
import {AmmAdminFacet} from "../../../contracts/farms/AmmAdminFacet.sol";
import {TwapFacet} from "../../../contracts/farms/TwapFacet.sol";
import {ReferralFacet} from "../../../contracts/farms/ReferralFacet.sol";
import {RevenueFacet} from "../../../contracts/farms/RevenueFacet.sol";
import {PolFacet} from "../../../contracts/farms/PolFacet.sol";
import {PolAdminFacet} from "../../../contracts/farms/PolAdminFacet.sol";
import {FeeRouterFacet} from "../../../contracts/farms/FeeRouterFacet.sol";
import {FeeRouterAdminFacet} from "../../../contracts/farms/FeeRouterAdminFacet.sol";
import {MockFbVotingPowerFacet} from "../../../contracts/mocks/MockFbVotingPowerFacet.sol";
import {MockVotingPowerFacet} from "../../../contracts/mocks/MockVotingPowerFacet.sol";

/// @dev Selector lists of agent FB's facets and the voting-power mocks.
abstract contract FbSelectors {
    function ammFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = AmmFacet.ammAddLiquidity.selector;
        s[1] = AmmFacet.ammAddLiquidityEth.selector;
        s[2] = AmmFacet.ammCreatePool.selector;
        s[3] = AmmFacet.ammLpTokenId.selector;
        s[4] = AmmFacet.ammPoolOf.selector;
        s[5] = AmmFacet.ammQuoteExactIn.selector;
        s[6] = AmmFacet.ammQuoteExactOut.selector;
        s[7] = AmmFacet.ammRemoveLiquidity.selector;
        s[8] = AmmFacet.ammReserves.selector;
        s[9] = AmmFacet.ammSwapEthForExactOut.selector;
        s[10] = AmmFacet.ammSwapExactEthIn.selector;
        s[11] = AmmFacet.ammSwapExactIn.selector;
        s[12] = AmmFacet.ammSwapExactOut.selector;
    }

    function ammViewFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = AmmViewFacet.ammAccounted.selector;
        s[1] = AmmViewFacet.ammConfig.selector;
        s[2] = AmmViewFacet.ammCumulativePrices.selector;
        s[3] = AmmViewFacet.ammIsTokenBlocked.selector;
        s[4] = AmmViewFacet.ammPool.selector;
        s[5] = AmmViewFacet.ammPoolAt.selector;
        s[6] = AmmViewFacet.ammPoolCount.selector;
        s[7] = AmmViewFacet.ammPoolsOfToken.selector;
        s[8] = AmmViewFacet.ammPositionsOf.selector;
        s[9] = AmmViewFacet.ammQuoteAddLiquidity.selector;
        s[10] = AmmViewFacet.ammQuoteRemoveLiquidity.selector;
        s[11] = AmmViewFacet.ammSpotPrice.selector;
        s[12] = AmmViewFacet.ammOpeningFee.selector;
    }

    function ammAdminFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = AmmAdminFacet.ammHarvest.selector;
        s[1] = AmmAdminFacet.ammSetPoolDisabled.selector;
        s[2] = AmmAdminFacet.ammSetTokenBlocked.selector;
        s[3] = AmmAdminFacet.ammSkim.selector;
    }

    function twapFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = TwapFacet.twapAt.selector;
        s[1] = TwapFacet.twapCanUpdate.selector;
        s[2] = TwapFacet.twapConfig.selector;
        s[3] = TwapFacet.twapConsult.selector;
        s[4] = TwapFacet.twapCount.selector;
        s[5] = TwapFacet.twapLatest.selector;
        s[6] = TwapFacet.twapObservations.selector;
        s[7] = TwapFacet.twapOracle.selector;
        s[8] = TwapFacet.twapResetPool.selector;
        s[9] = TwapFacet.twapSetMinLiquidity.selector;
        s[10] = TwapFacet.twapSetUpdateFee.selector;
        s[11] = TwapFacet.twapTryConsult.selector;
        s[12] = TwapFacet.twapUpdate.selector;
        s[13] = TwapFacet.twapWithdrawFees.selector;
    }

    function referralFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = ReferralFacet.referralArmForfeiture.selector;
        s[1] = ReferralFacet.referralAt.selector;
        s[2] = ReferralFacet.referralClaim.selector;
        s[3] = ReferralFacet.referralClearBelowStakeMark.selector;
        s[4] = ReferralFacet.referralConfig.selector;
        s[5] = ReferralFacet.referralCount.selector;
        s[6] = ReferralFacet.referralForfeit.selector;
        s[7] = ReferralFacet.referralInfo.selector;
        s[8] = ReferralFacet.referralMarkBelowStake.selector;
        s[9] = ReferralFacet.referralPreviewShare.selector;
        s[10] = ReferralFacet.referralRefereesOf.selector;
        s[11] = ReferralFacet.referralSet.selector;
        s[12] = ReferralFacet.referralSetBanned.selector;
        s[13] = ReferralFacet.referralSetFeeBps.selector;
        s[14] = ReferralFacet.referralUpdate.selector;
        s[15] = ReferralFacet.referralDisarm.selector;
    }

    function revenueFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[10] = RevenueFacet.revenueRollOver.selector;
        s[0] = RevenueFacet.revenueClaim.selector;
        s[1] = RevenueFacet.revenueClaimUpTo.selector;
        s[2] = RevenueFacet.revenueClaimedIn.selector;
        s[3] = RevenueFacet.revenueConfig.selector;
        s[4] = RevenueFacet.revenueDeposit.selector;
        s[5] = RevenueFacet.revenueDistribute.selector;
        s[6] = RevenueFacet.revenueEpochAt.selector;
        s[7] = RevenueFacet.revenueEpochCount.selector;
        s[8] = RevenueFacet.revenueStats.selector;
        s[9] = RevenueFacet.revenueUserState.selector;
    }

    function polFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = PolFacet.polAccumulate.selector;
        s[1] = PolFacet.polAccumulationAt.selector;
        s[2] = PolFacet.polAccumulationCount.selector;
        s[3] = PolFacet.polDeposit.selector;
        s[4] = PolFacet.polState.selector;
    }

    function polAdminFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = PolAdminFacet.polCancelHarvest.selector;
        s[1] = PolAdminFacet.polExecuteHarvest.selector;
        s[2] = PolAdminFacet.polProposeHarvest.selector;
        s[3] = PolAdminFacet.polSetDailyEthCap.selector;
        s[4] = PolAdminFacet.polSetMaxAccumulateAmount.selector;
    }

    function feeRouterFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = FeeRouterFacet.feeRouterAbsorb.selector;
        s[1] = FeeRouterFacet.feeRouterConvertSendFees.selector;
        s[2] = FeeRouterFacet.feeRouterDepositFees.selector;
        s[3] = FeeRouterFacet.feeRouterDistribute.selector;
        s[4] = FeeRouterFacet.feeRouterQuote.selector;
        s[5] = FeeRouterFacet.feeRouterSwap.selector;
    }

    function feeRouterAdminFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = FeeRouterAdminFacet.feeRouterClearInputTokenFee.selector;
        s[1] = FeeRouterAdminFacet.feeRouterConfig.selector;
        s[2] = FeeRouterAdminFacet.feeRouterConvertPreview.selector;
        s[3] = FeeRouterAdminFacet.feeRouterEffectiveFeeBps.selector;
        s[4] = FeeRouterAdminFacet.feeRouterSetFeeBps.selector;
        s[5] = FeeRouterAdminFacet.feeRouterSetInputTokenFee.selector;
        s[6] = FeeRouterAdminFacet.feeRouterSetSplit.selector;
        s[7] = FeeRouterAdminFacet.feeRouterStats.selector;
        s[8] = FeeRouterAdminFacet.feeRouterWithdrawSendFees.selector;
    }

    function mockTbVotingPowerFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = MockFbVotingPowerFacet.mockTbSetVotingPower.selector;
        s[1] = MockFbVotingPowerFacet.stakeTotalVotingPower.selector;
        s[2] = MockFbVotingPowerFacet.stakeVotingPower.selector;
        s[3] = MockFbVotingPowerFacet.stakeVotingPowerAt.selector;
        s[4] = MockFbVotingPowerFacet.stakeTotalVotingPowerAt.selector;
    }

    function mockVotingPowerFacetSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = MockVotingPowerFacet.mockSetVotingPower.selector;
        s[1] = MockVotingPowerFacet.stakeTotalVotingPower.selector;
        s[2] = MockVotingPowerFacet.stakeVotingPower.selector;
        s[3] = MockVotingPowerFacet.stakeVotingPowerAt.selector;
        s[4] = MockVotingPowerFacet.stakeTotalVotingPowerAt.selector;
    }
}
