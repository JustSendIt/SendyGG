// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IVotingPower} from "../../contracts/interfaces/IVotingPower.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {StakingFacet} from "../../contracts/farms/StakingFacet.sol";
import {StakingExitFacet} from "../../contracts/farms/StakingExitFacet.sol";
import {StakingAdminFacet} from "../../contracts/farms/StakingAdminFacet.sol";
import {StakingViewFacet} from "../../contracts/farms/StakingViewFacet.sol";
import {StakingInit} from "../../contracts/farms/init/StakingInit.sol";
import {MockFaHeroFacet} from "../../contracts/mocks/MockFaHeroFacet.sol";
import {FarmFacet} from "../../contracts/farms/FarmFacet.sol";
import {FarmAdminFacet} from "../../contracts/farms/FarmAdminFacet.sol";
import {FarmViewFacet} from "../../contracts/farms/FarmViewFacet.sol";
import {FarmInit} from "../../contracts/farms/init/FarmInit.sol";
import {GaugeFacet} from "../../contracts/farms/GaugeFacet.sol";
import {GaugeViewFacet} from "../../contracts/farms/GaugeViewFacet.sol";
import {GaugeInit} from "../../contracts/farms/init/GaugeInit.sol";
import {BribeFacet} from "../../contracts/farms/BribeFacet.sol";
import {BribeAdminFacet} from "../../contracts/farms/BribeAdminFacet.sol";
import {BribeViewFacet} from "../../contracts/farms/BribeViewFacet.sol";
import {BribeInit} from "../../contracts/farms/init/BribeInit.sol";

/// @dev Shared setup for agent FA's Send Farms module tests: cuts the real
///      staking module (and, on request, farm, gauge and bribe) into a
///      SendFixture diamond, as `lib/world.json` does.
abstract contract FaBase is SendFixture {
    StakingFacet internal stake;
    StakingExitFacet internal stakeExit;
    StakingAdminFacet internal stakeAdmin;
    StakingViewFacet internal stakeView;
    MockFaHeroFacet internal heroMock;
    FarmFacet internal farm;
    FarmAdminFacet internal farmAdmin;
    FarmViewFacet internal farmView;
    GaugeFacet internal gauge;
    GaugeViewFacet internal gaugeView;
    BribeFacet internal bribe;
    BribeAdminFacet internal bribeAdmin;
    BribeViewFacet internal bribeView;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant ETH = LibLedger.ETH;
    bytes32 internal constant STAKING = "farms.staking";
    bytes32 internal constant FARM = "farms.farm";
    bytes32 internal constant GAUGE = "farms.gauge";
    bytes32 internal constant BRIBE = "farms.bribe";
    uint256 internal constant EPOCH = 7 days;
    uint256 internal constant GRACE = 5 minutes;

    uint256 internal constant DAY = 1 days;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant MAX_LOCK = 4 * 365 days;

    function setUpStaking() internal {
        setUpSend();
        vm.warp(1_800_000_000); // a realistic clock (2027), well past genesis
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](5);
        cuts[0] = IDiamond.FacetCut(address(new StakingFacet()), ADD, stakingSelectors());
        cuts[1] = IDiamond.FacetCut(address(new StakingExitFacet()), ADD, stakingExitSelectors());
        cuts[2] = IDiamond.FacetCut(address(new StakingAdminFacet()), ADD, stakingAdminSelectors());
        cuts[3] = IDiamond.FacetCut(address(new StakingViewFacet()), ADD, stakingViewSelectors());
        cuts[4] = IDiamond.FacetCut(address(new MockFaHeroFacet()), ADD, _one(MockFaHeroFacet.mockTaSetHeroStatus.selector));
        StakingInit init = new StakingInit();
        cutIn(cuts, address(init), abi.encodeCall(StakingInit.initStaking, ()));
        stake = StakingFacet(diamond);
        stakeExit = StakingExitFacet(diamond);
        stakeAdmin = StakingAdminFacet(diamond);
        stakeView = StakingViewFacet(diamond);
        heroMock = MockFaHeroFacet(diamond);
    }

    function cutFarm() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new FarmFacet()), ADD, farmSelectors());
        cuts[1] = IDiamond.FacetCut(address(new FarmAdminFacet()), ADD, farmAdminSelectors());
        cuts[2] = IDiamond.FacetCut(address(new FarmViewFacet()), ADD, farmViewSelectors());
        FarmInit init = new FarmInit();
        cutIn(cuts, address(init), abi.encodeCall(FarmInit.initFarm, ()));
        farm = FarmFacet(diamond);
        farmAdmin = FarmAdminFacet(diamond);
        farmView = FarmViewFacet(diamond);
    }

    function cutGauge() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new GaugeFacet()), ADD, gaugeSelectors());
        cuts[1] = IDiamond.FacetCut(address(new GaugeViewFacet()), ADD, gaugeViewSelectors());
        GaugeInit init = new GaugeInit();
        cutIn(cuts, address(init), abi.encodeCall(GaugeInit.initGauge, ()));
        gauge = GaugeFacet(diamond);
        gaugeView = GaugeViewFacet(diamond);
    }

    function cutBribe() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new BribeFacet()), ADD, bribeSelectors());
        cuts[1] = IDiamond.FacetCut(address(new BribeAdminFacet()), ADD, bribeAdminSelectors());
        cuts[2] = IDiamond.FacetCut(address(new BribeViewFacet()), ADD, bribeViewSelectors());
        BribeInit init = new BribeInit();
        cutIn(cuts, address(init), abi.encodeCall(BribeInit.initBribe, ()));
        bribe = BribeFacet(diamond);
        bribeAdmin = BribeAdminFacet(diamond);
        bribeView = BribeViewFacet(diamond);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function lpId(uint256 pool) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_LP, pool);
    }

    /// @dev Gives `who` LP shares of `pool` (the AMM is another agent's module).
    function giveLp(address who, uint256 pool, uint256 amount) internal {
        mintTo(who, lpId(pool), amount);
    }

    function stakeLp(address who, uint256 farmId, uint256 amount) internal {
        uint256 lp = farmView.farmInfo(farmId).lpId;
        mintTo(who, lp, amount);
        vm.prank(who);
        farm.farmStake(farmId, amount);
    }

    /// @dev The owner deposits stand-in $SEND and funds a farm reward period.
    function fundFarms(uint256 amount, uint256 duration) internal {
        depositOwnerSend(amount);
        farmAdmin.farmNotifyReward(amount, duration);
    }

    function genesis() internal view returns (uint256) {
        return gaugeView.gaugeConfig().genesis;
    }

    function epochStart(uint256 e) internal view returns (uint256) {
        return genesis() + e * EPOCH;
    }

    function arr(uint256 a) internal pure returns (uint256[] memory x) {
        x = new uint256[](1);
        x[0] = a;
    }

    function arr(uint256 a, uint256 b) internal pure returns (uint256[] memory x) {
        x = new uint256[](2);
        x[0] = a;
        x[1] = b;
    }

    function arr(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory x) {
        x = new uint256[](3);
        x[0] = a;
        x[1] = b;
        x[2] = c;
    }

    function lockAs(address who, uint256 amount, uint256 duration) internal returns (uint256 id) {
        giveSend(who, amount);
        vm.prank(who);
        id = stake.stakeLock(amount, duration);
    }

    /// @dev The owner deposits stand-in $SEND into the ledger and funds the pot.
    function fundStaking(uint256 amount) internal {
        depositOwnerSend(amount);
        stakeAdmin.stakeNotifyReward(amount);
    }

    /// @dev Credits the owner (this test) with ledger SEND backed by stand-in $SEND.
    function depositOwnerSend(uint256 amount) internal {
        sendToken.approve(diamond, amount);
        ledger.ledgerDepositSend(amount);
    }

    function heroLedgerId(uint256 heroId) internal pure returns (uint256) {
        return LibKdHero.ledgerId(heroId);
    }

    function stakeId(uint256 positionId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_STAKE, positionId);
    }

    function boostFor(uint256 duration) internal pure returns (uint256) {
        if (duration <= 7 days) return 4000;
        if (duration >= MAX_LOCK) return 40000;
        return 4000 + ((duration - 7 days) * 36000) / (MAX_LOCK - 7 days);
    }

    function stakingEscrow() internal pure returns (address) {
        return LibLedger.escrow(STAKING);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function stakingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = StakingFacet.stakeCatchUp.selector;
        s[0] = StakingFacet.stakeLock.selector;
        s[1] = StakingFacet.stakeLockWithHero.selector;
        s[2] = StakingFacet.stakeIncreaseAmount.selector;
        s[3] = StakingFacet.stakeExtendLock.selector;
        s[4] = StakingFacet.stakeToggleAutoMaxLock.selector;
        s[5] = StakingFacet.stakeClaim.selector;
        s[6] = StakingFacet.stakeSync.selector;
    }

    function stakingExitSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = StakingExitFacet.stakeWithdraw.selector;
        s[1] = StakingExitFacet.stakeEarlyWithdraw.selector;
        s[2] = StakingExitFacet.stakeEmergencyWithdraw.selector;
    }

    function stakingAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = StakingAdminFacet.stakeNotifyReward.selector;
        s[1] = StakingAdminFacet.stakeSetRewardRate.selector;
        s[2] = StakingAdminFacet.stakeSetMaxStakePerPosition.selector;
        s[3] = StakingAdminFacet.stakeSetMaxTotalStaked.selector;
        s[4] = StakingAdminFacet.stakeSetNotifier.selector;
        s[5] = StakingAdminFacet.stakeDeclareEmergency.selector;
        s[6] = StakingAdminFacet.stakeSweep.selector;
    }

    function stakingViewSelectors() internal pure returns (bytes4[] memory s) {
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

    function farmSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = FarmFacet.farmCatchUp.selector;
        s[0] = FarmFacet.farmStake.selector;
        s[1] = FarmFacet.farmWithdraw.selector;
        s[2] = FarmFacet.farmExit.selector;
        s[3] = FarmFacet.farmClaim.selector;
        s[4] = FarmFacet.farmEmergencyWithdraw.selector;
        s[5] = FarmFacet.farmRefreshBoost.selector;
        s[6] = FarmFacet.farmUpdateAll.selector;
    }

    function farmAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = FarmAdminFacet.farmAdd.selector;
        s[1] = FarmAdminFacet.farmSetAllocation.selector;
        s[2] = FarmAdminFacet.farmSetActive.selector;
        s[3] = FarmAdminFacet.farmNotifyReward.selector;
        s[4] = FarmAdminFacet.farmSetRewardsDuration.selector;
        s[5] = FarmAdminFacet.farmReclaim.selector;
    }

    function farmViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[11] = FarmViewFacet.farmStakersOf.selector;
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
    }

    function gaugeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = GaugeFacet.gaugeVote.selector;
        s[1] = GaugeFacet.gaugeCommit.selector;
        s[2] = GaugeFacet.gaugeCancelCommit.selector;
        s[3] = GaugeFacet.gaugeReveal.selector;
    }

    function gaugeViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](21);
        s[0] = GaugeViewFacet.gaugeConfig.selector;
        s[1] = GaugeViewFacet.gaugeCurrentEpoch.selector;
        s[2] = GaugeViewFacet.gaugeEpochStart.selector;
        s[3] = GaugeViewFacet.gaugeEpoch.selector;
        s[4] = GaugeViewFacet.gaugeCurrent.selector;
        s[5] = GaugeViewFacet.gaugeQuorumMet.selector;
        s[6] = GaugeViewFacet.gaugeCount.selector;
        s[7] = GaugeViewFacet.gaugeAt.selector;
        s[8] = GaugeViewFacet.gaugeInfo.selector;
        s[9] = GaugeViewFacet.gaugeList.selector;
        s[10] = GaugeViewFacet.gaugeWeightAt.selector;
        s[11] = GaugeViewFacet.gaugeRevealedWeightAt.selector;
        s[12] = GaugeViewFacet.gaugeRelativeWeightAt.selector;
        s[13] = GaugeViewFacet.gaugeVoteOf.selector;
        s[14] = GaugeViewFacet.gaugeVotesOf.selector;
        s[15] = GaugeViewFacet.gaugePositionVotes.selector;
        s[16] = GaugeViewFacet.gaugePositionVoted.selector;
        s[17] = GaugeViewFacet.gaugeCommitOf.selector;
        s[18] = GaugeViewFacet.gaugeComputeCommitment.selector;
        s[19] = GaugeViewFacet.gaugeRevealWindow.selector;
        s[20] = GaugeViewFacet.gaugeVotingPowerOf.selector;
    }

    function bribeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = BribeFacet.bribeDeposit.selector;
        s[1] = BribeFacet.bribeClaim.selector;
        s[2] = BribeFacet.bribeClaimBatch.selector;
        s[3] = BribeFacet.bribeRefund.selector;
    }

    function bribeAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = BribeAdminFacet.bribeSetFee.selector;
        s[1] = BribeAdminFacet.bribeSetWhitelist.selector;
        s[2] = BribeAdminFacet.bribeSetMinAmount.selector;
    }

    function bribeViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[13] = BribeViewFacet.bribeRefundable.selector;
        s[0] = BribeViewFacet.bribeConfig.selector;
        s[1] = BribeViewFacet.bribeIsWhitelisted.selector;
        s[2] = BribeViewFacet.bribeMinimumOf.selector;
        s[3] = BribeViewFacet.bribeDepositOpen.selector;
        s[4] = BribeViewFacet.bribeCount.selector;
        s[5] = BribeViewFacet.bribeAt.selector;
        s[6] = BribeViewFacet.bribePot.selector;
        s[7] = BribeViewFacet.bribeClaimable.selector;
        s[8] = BribeViewFacet.bribeClaimablesOf.selector;
        s[9] = BribeViewFacet.bribeDepositOf.selector;
        s[10] = BribeViewFacet.bribeHeld.selector;
        s[11] = BribeViewFacet.bribeFeesPaid.selector;
        s[12] = BribeViewFacet.bribeDustOf.selector;
    }
}
