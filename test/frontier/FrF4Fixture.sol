// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbWorldFixture} from "../farms/base/FbWorldFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {StakingAdminFacet} from "../../contracts/farms/StakingAdminFacet.sol";
import {FarmFacet} from "../../contracts/farms/FarmFacet.sol";
import {FarmAdminFacet} from "../../contracts/farms/FarmAdminFacet.sol";
import {FarmViewFacet} from "../../contracts/farms/FarmViewFacet.sol";
import {FarmInit} from "../../contracts/farms/init/FarmInit.sol";
import {RestakingFacet} from "../../contracts/frontier/RestakingFacet.sol";
import {RestakingViewFacet} from "../../contracts/frontier/RestakingViewFacet.sol";
import {RestakingInit} from "../../contracts/frontier/init/RestakingInit.sol";
import {HarvestFacet} from "../../contracts/frontier/HarvestFacet.sol";
import {HarvestAdminFacet} from "../../contracts/frontier/HarvestAdminFacet.sol";
import {HarvestViewFacet} from "../../contracts/frontier/HarvestViewFacet.sol";
import {HarvestInit} from "../../contracts/frontier/init/HarvestInit.sol";
import {StreamFacet} from "../../contracts/frontier/StreamFacet.sol";
import {StreamViewFacet} from "../../contracts/frontier/StreamViewFacet.sol";
import {StreamInit} from "../../contracts/frontier/init/StreamInit.sol";

/// @dev Builder F4's modules (restaking, harvest, stream) on top of the real
///      amm, twap, staking and farm modules, each cut in as world.json does.
abstract contract FrF4Fixture is FbWorldFixture {
    StakingAdminFacet internal stakeAdmin;
    FarmFacet internal farm;
    FarmAdminFacet internal farmAdmin;
    FarmViewFacet internal farmView;
    RestakingFacet internal shrine;
    RestakingViewFacet internal shrineView;
    HarvestFacet internal silo;
    HarvestAdminFacet internal siloAdmin;
    HarvestViewFacet internal siloView;
    StreamFacet internal stream;
    StreamViewFacet internal streamView;

    address internal carol = makeAddr("carol");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant MAX_LOCK = 4 * 365 days;
    uint256 internal constant STAKES = uint256(LibLedger.KIND_STAKE) << 248;

    function setUpF4() internal {
        setUpWorldWithStaking();
        stakeAdmin = StakingAdminFacet(diamond);
        admin.adminSetTreasury(treasury);
        IDiamond.FacetCut[] memory c3 = new IDiamond.FacetCut[](3);
        c3[0] = IDiamond.FacetCut(address(new FarmFacet()), ADD, _farmSelectors());
        c3[1] = IDiamond.FacetCut(address(new FarmAdminFacet()), ADD, _farmAdminSelectors());
        c3[2] = IDiamond.FacetCut(address(new FarmViewFacet()), ADD, _farmViewSelectors());
        cutIn(c3, address(new FarmInit()), abi.encodeCall(FarmInit.initFarm, ()));
        farm = FarmFacet(diamond);
        farmAdmin = FarmAdminFacet(diamond);
        farmView = FarmViewFacet(diamond);

        IDiamond.FacetCut[] memory c2 = new IDiamond.FacetCut[](2);
        c2[0] = IDiamond.FacetCut(address(new RestakingFacet()), ADD, restakingSelectors());
        c2[1] = IDiamond.FacetCut(address(new RestakingViewFacet()), ADD, restakingViewSelectors());
        cutIn(c2, address(new RestakingInit()), abi.encodeCall(RestakingInit.initRestaking, ()));
        shrine = RestakingFacet(diamond);
        shrineView = RestakingViewFacet(diamond);

        c3[0] = IDiamond.FacetCut(address(new HarvestFacet()), ADD, harvestSelectors());
        c3[1] = IDiamond.FacetCut(address(new HarvestAdminFacet()), ADD, harvestAdminSelectors());
        c3[2] = IDiamond.FacetCut(address(new HarvestViewFacet()), ADD, harvestViewSelectors());
        cutIn(c3, address(new HarvestInit()), abi.encodeCall(HarvestInit.initHarvest, ()));
        silo = HarvestFacet(diamond);
        siloAdmin = HarvestAdminFacet(diamond);
        siloView = HarvestViewFacet(diamond);

        c2[0] = IDiamond.FacetCut(address(new StreamFacet()), ADD, streamSelectors());
        c2[1] = IDiamond.FacetCut(address(new StreamViewFacet()), ADD, streamViewSelectors());
        cutIn(c2, address(new StreamInit()), abi.encodeCall(StreamInit.initStream, ()));
        stream = StreamFacet(diamond);
        streamView = StreamViewFacet(diamond);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function stakeId(uint256 positionId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_STAKE, positionId);
    }

    function lockAs(address who, uint256 amount, uint256 duration) internal returns (uint256 id) {
        giveSend(who, amount);
        vm.prank(who);
        id = stake.stakeLock(amount, duration);
    }

    /// @dev Ledger SEND for the owner (this test), backed by stand-in $SEND.
    function ownerSend(uint256 amount) internal {
        sendToken.approve(diamond, amount);
        ledger.ledgerDepositSend(amount);
    }

    function fundStaking(uint256 amount) internal {
        ownerSend(amount);
        stakeAdmin.stakeNotifyReward(amount);
    }

    function boostFor(uint256 duration) internal pure returns (uint256) {
        if (duration <= 7 days) return 4000;
        if (duration >= MAX_LOCK) return 40000;
        return 4000 + ((duration - 7 days) * 36000) / (MAX_LOCK - 7 days);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function _farmSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = FarmFacet.farmStake.selector;
        s[1] = FarmFacet.farmWithdraw.selector;
        s[2] = FarmFacet.farmExit.selector;
        s[3] = FarmFacet.farmClaim.selector;
        s[4] = FarmFacet.farmEmergencyWithdraw.selector;
        s[5] = FarmFacet.farmRefreshBoost.selector;
        s[6] = FarmFacet.farmUpdateAll.selector;
        s[7] = FarmFacet.farmCatchUp.selector;
    }

    function _farmAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = FarmAdminFacet.farmAdd.selector;
        s[1] = FarmAdminFacet.farmSetAllocation.selector;
        s[2] = FarmAdminFacet.farmSetActive.selector;
        s[3] = FarmAdminFacet.farmNotifyReward.selector;
        s[4] = FarmAdminFacet.farmSetRewardsDuration.selector;
        s[5] = FarmAdminFacet.farmReclaim.selector;
    }

    function _farmViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = FarmViewFacet.farmCount.selector;
        s[1] = FarmViewFacet.farmAt.selector;
        s[2] = FarmViewFacet.farmInfo.selector;
        s[3] = FarmViewFacet.farmList.selector;
        s[4] = FarmViewFacet.farmIdsOfLp.selector;
        s[5] = FarmViewFacet.farmStakeOf.selector;
        s[6] = FarmViewFacet.farmStakesOf.selector;
        s[7] = FarmViewFacet.farmPending.selector;
        s[8] = FarmViewFacet.farmShareAt.selector;
        s[9] = FarmViewFacet.farmConfig.selector;
        s[10] = FarmViewFacet.farmRewardForDuration.selector;
        s[11] = FarmViewFacet.farmStakersOf.selector;
    }

    function restakingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = RestakingFacet.restakingDeposit.selector;
        s[1] = RestakingFacet.restakingHarvest.selector;
        s[2] = RestakingFacet.restakingSetPayout.selector;
        s[3] = RestakingFacet.restakingWithdraw.selector;
        s[4] = RestakingFacet.restakingFundBonus.selector;
        s[5] = RestakingFacet.restakingCatchUp.selector;
        s[6] = RestakingFacet.restakingSetBonusRate.selector;
        s[7] = RestakingFacet.restakingSweepStranded.selector;
    }

    function restakingViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = RestakingViewFacet.restakingDepositOf.selector;
        s[1] = RestakingViewFacet.restakingDepositsOf.selector;
        s[2] = RestakingViewFacet.restakingDepositViewsOf.selector;
        s[3] = RestakingViewFacet.restakingCount.selector;
        s[4] = RestakingViewFacet.restakingAt.selector;
        s[5] = RestakingViewFacet.restakingProjection.selector;
        s[6] = RestakingViewFacet.restakingPendingBonus.selector;
        s[7] = RestakingViewFacet.restakingPowerOf.selector;
        s[8] = RestakingViewFacet.restakingStats.selector;
        s[9] = RestakingViewFacet.restakingConfig.selector;
    }

    function harvestSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = HarvestFacet.harvestDeposit.selector;
        s[1] = HarvestFacet.harvestWithdraw.selector;
        s[2] = HarvestFacet.harvestPlant.selector;
        s[3] = HarvestFacet.harvestRun.selector;
    }

    function harvestAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = HarvestAdminFacet.harvestSweepStranded.selector;
        s[0] = HarvestAdminFacet.harvestOpenSilo.selector;
        s[1] = HarvestAdminFacet.harvestSetSiloActive.selector;
        s[2] = HarvestAdminFacet.harvestSetFee.selector;
        s[3] = HarvestAdminFacet.harvestSetCallerReward.selector;
        s[4] = HarvestAdminFacet.harvestSetSlippage.selector;
        s[5] = HarvestAdminFacet.harvestSetTwapPeriod.selector;
        s[6] = HarvestAdminFacet.harvestSetKeeper.selector;
    }

    function harvestViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = HarvestViewFacet.harvestSiloCount.selector;
        s[1] = HarvestViewFacet.harvestSilo.selector;
        s[2] = HarvestViewFacet.harvestSiloAt.selector;
        s[3] = HarvestViewFacet.harvestSiloOfFarm.selector;
        s[4] = HarvestViewFacet.harvestShareId.selector;
        s[5] = HarvestViewFacet.harvestAccount.selector;
        s[6] = HarvestViewFacet.harvestPreviewDeposit.selector;
        s[7] = HarvestViewFacet.harvestPreviewWithdraw.selector;
        s[8] = HarvestViewFacet.harvestPreview.selector;
        s[9] = HarvestViewFacet.harvestIsKeeper.selector;
        s[10] = HarvestViewFacet.harvestKeepers.selector;
        s[11] = HarvestViewFacet.harvestConfig.selector;
    }

    function streamSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = StreamFacet.streamFund.selector;
        s[1] = StreamFacet.streamNotify.selector;
        s[2] = StreamFacet.streamSync.selector;
        s[3] = StreamFacet.streamSyncMany.selector;
        s[4] = StreamFacet.streamClaim.selector;
        s[5] = StreamFacet.streamCatchUp.selector;
        s[6] = StreamFacet.streamSetDuration.selector;
    }

    function streamViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[7] = StreamViewFacet.streamPosition.selector;
        s[8] = StreamViewFacet.streamPositionsOf.selector;
        s[0] = StreamViewFacet.streamAccountOf.selector;
        s[1] = StreamViewFacet.streamEarned.selector;
        s[2] = StreamViewFacet.streamIsSynced.selector;
        s[3] = StreamViewFacet.streamPowerOf.selector;
        s[4] = StreamViewFacet.streamRewardPerToken.selector;
        s[5] = StreamViewFacet.streamStats.selector;
        s[6] = StreamViewFacet.streamConfig.selector;
    }
}
