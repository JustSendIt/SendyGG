// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_KIND_WALLET} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhPointsFacet} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhPointsViewFacet} from "../../contracts/sendrh/RhPointsViewFacet.sol";
import {RhPointsInit} from "../../contracts/sendrh/init/RhPointsInit.sol";

/// @notice The test relay refused a selector the owner did not mark relayable.
error RhPointsTestNotRelayable(bytes4 selector);

/**
 * @dev TEST ONLY. Stands in for the rhAccounts module and for the modules
 *      that pay Send Power, through the shared libraries: opens accounts,
 *      sanctions, relays as DESIGN.md describes `rhRelay`, pays through
 *      `LibRhPoints.award` exactly as another module's facet would, and reads
 *      the raw storage the views summarise.
 */
contract RhPointsTestFacet {
    function rhPointsTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function rhPointsTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function rhPointsTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function rhPointsTestRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    /// @dev rhRelay as DESIGN.md has it: an operator, a relayable selector, one self-call for the account.
    function rhPointsTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert RhPointsTestNotRelayable(selector);
        LibRhAccounts.setRelayed(account);
        bool ok;
        (ok, ret) = address(this).call(data);
        LibRhAccounts.setRelayed(0);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    function rhPointsTestAward(uint256 account, bytes32 kind, uint256 base, bytes32 ref, uint256 maxAmount, uint256 compBase)
        external
        returns (uint256)
    {
        return LibRhPoints.award(account, kind, base, ref, maxAmount, compBase);
    }

    function rhPointsTestAward4(uint256 account, bytes32 kind, uint256 base, bytes32 ref) external returns (uint256) {
        return LibRhPoints.award(account, kind, base, ref);
    }

    function rhPointsTestLiveCommunity(uint256 account, bool live) external {
        LibRhPoints.addLiveCommunity(account, live);
    }

    function rhPointsTestArcade(uint256 account, uint32 mult100, uint64 until) external {
        LibRhPoints.setArcadeBoost(account, mult100, until);
    }

    /// @dev Sets a balance outright, for decay runs too long to earn in a test.
    function rhPointsTestSetPoints(uint256 account, uint256 points) external {
        LibRhPoints.s().points[account] = points;
    }

    function rhPointsTestWeekly(uint256 account, uint32 mult100, uint64 until) external {
        LibRhPoints.setWeeklyBoost(account, mult100, until);
    }

    function rhPointsTestStored(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function rhPointsTestDayCount(uint256 account, bytes32 kind) external view returns (uint256) {
        return LibRhPoints.s().dayCount[account][kind][LibRhPoints.day(block.timestamp)];
    }

    function rhPointsTestSocialPaid(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().socialPaid[account][LibRhPoints.day(block.timestamp)];
    }

    function rhPointsTestPresence(uint256 account) external view returns (RhPresence memory) {
        return LibRhPoints.s().presence[account];
    }

    function rhPointsTestBoosts(uint256 account) external view returns (RhBoosts memory) {
        return LibRhPoints.s().boosts[account];
    }
}

/// @dev Base for the points module's tests: a Send diamond with the test
///      accounts facet, then the module cut in with its initialiser.
abstract contract RhPointsFixture is SendFixture {
    // Monday 2024-10-07 12:00 UTC: day 20,003, ISO week 2,858.
    uint256 internal constant DAY0 = 20_003;
    uint256 internal constant T0 = DAY0 * 1 days + 12 hours;
    uint256 internal constant WEEK0 = 2_858;

    RhPointsFacet internal pts;
    RhPointsViewFacet internal views;
    RhPointsTestFacet internal t;

    address internal operator = makeAddr("operator");
    address internal stranger = makeAddr("stranger");

    function setUpPoints() internal {
        vm.warp(T0);
        vm.roll(100);
        setUpSend();
        cutIn(address(new RhPointsTestFacet()), testSelectors(), address(0), "");
        cutPoints();
        pts = RhPointsFacet(diamond);
        views = RhPointsViewFacet(diamond);
        t = RhPointsTestFacet(diamond);
        t.rhPointsTestSetOperator(operator, true);
    }

    function cutPoints() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, pointsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhPointsViewFacet()), ADD, pointsViewSelectors());
        cutIn(cuts, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    /// @dev Opens an account for a fresh wallet named `name`.
    function open(string memory name) internal returns (uint256 id, address wallet) {
        wallet = makeAddr(name);
        id = t.rhPointsTestOpen(wallet);
    }

    function pay(uint256 account, bytes32 kind, uint256 base, bytes32 ref) internal returns (uint256) {
        return t.rhPointsTestAward4(account, kind, base, ref);
    }

    /// @dev A distinct ref per call site and counter.
    function r(string memory tag, uint256 n) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, n));
    }

    function stored(uint256 account) internal view returns (uint256) {
        return t.rhPointsTestStored(account);
    }

    function checkIn(address wallet) internal returns (bool checkedIn, uint256 awarded, uint256 nextAt) {
        vm.prank(wallet);
        return pts.rhCheckIn();
    }

    /// @dev Warps to `secs` past 00:00 UTC of day DAY0 + `d`.
    function warpDay(uint256 d, uint256 secs) internal {
        vm.warp((DAY0 + d) * 1 days + secs);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function testSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = RhPointsTestFacet.rhPointsTestOpen.selector;
        s[1] = RhPointsTestFacet.rhPointsTestSetOperator.selector;
        s[2] = RhPointsTestFacet.rhPointsTestSetReadOnly.selector;
        s[3] = RhPointsTestFacet.rhPointsTestRelayable.selector;
        s[4] = RhPointsTestFacet.rhPointsTestRelay.selector;
        s[5] = RhPointsTestFacet.rhPointsTestAward.selector;
        s[6] = RhPointsTestFacet.rhPointsTestAward4.selector;
        s[7] = RhPointsTestFacet.rhPointsTestLiveCommunity.selector;
        s[8] = RhPointsTestFacet.rhPointsTestArcade.selector;
        s[9] = RhPointsTestFacet.rhPointsTestStored.selector;
        s[10] = RhPointsTestFacet.rhPointsTestDayCount.selector;
        s[11] = RhPointsTestFacet.rhPointsTestSocialPaid.selector;
        s[12] = RhPointsTestFacet.rhPointsTestPresence.selector;
        s[13] = RhPointsTestFacet.rhPointsTestBoosts.selector;
        s[14] = RhPointsTestFacet.rhPointsTestSetPoints.selector;
        s[15] = RhPointsTestFacet.rhPointsTestWeekly.selector;
    }

    function pointsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RhPointsFacet.rhCheckIn.selector;
        s[1] = RhPointsFacet.rhSettleDecay.selector;
        s[2] = RhPointsFacet.rhSettleWeek.selector;
        s[3] = RhPointsFacet.rhEggCommit.selector;
        s[4] = RhPointsFacet.rhEggReveal.selector;
        s[5] = RhPointsFacet.rhEggPayUnpaid.selector;
        s[6] = RhPointsFacet.rhEggSetHashes.selector;
        s[7] = RhPointsFacet.rhSetPointKind.selector;
        s[8] = RhPointsFacet.rhSetHouse.selector;
    }

    function pointsViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](25);
        s[0] = RhPointsViewFacet.rhPointsOf.selector;
        s[1] = RhPointsViewFacet.rhPoints.selector;
        s[2] = RhPointsViewFacet.rhBoostStack.selector;
        s[3] = RhPointsViewFacet.rhTodayCounts.selector;
        s[4] = RhPointsViewFacet.rhSocialToday.selector;
        s[5] = RhPointsViewFacet.rhCheckInState.selector;
        s[6] = RhPointsViewFacet.rhDecayForecast.selector;
        s[7] = RhPointsViewFacet.rhLevelForXp.selector;
        s[8] = RhPointsViewFacet.rhXpForLevel.selector;
        s[9] = RhPointsViewFacet.rhTitleForLevel.selector;
        s[10] = RhPointsViewFacet.rhRaceWeek.selector;
        s[11] = RhPointsViewFacet.rhWeekScoreOf.selector;
        s[12] = RhPointsViewFacet.rhBiggestSender.selector;
        s[13] = RhPointsViewFacet.rhLastBiggestSender.selector;
        s[14] = RhPointsViewFacet.rhAllTimeTop.selector;
        s[15] = RhPointsViewFacet.rhAllTimePlace.selector;
        s[16] = RhPointsViewFacet.rhEggs.selector;
        s[17] = RhPointsViewFacet.rhEggHidden.selector;
        s[18] = RhPointsViewFacet.rhEggCommitment.selector;
        s[19] = RhPointsViewFacet.rhEggHashOf.selector;
        s[20] = RhPointsViewFacet.rhEggCommitmentOf.selector;
        s[21] = RhPointsViewFacet.rhPointKinds.selector;
        s[22] = RhPointsViewFacet.rhRefSpent.selector;
        s[23] = RhPointsViewFacet.rhPointRef.selector;
        s[24] = RhPointsViewFacet.rhPointsConfig.selector;
    }
}
