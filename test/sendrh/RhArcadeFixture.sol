// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_KIND_WALLET, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints, RhBoosts} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {LibRhArcade} from "../../contracts/sendrh/libraries/LibRhArcade.sol";
import {RhArcadeFacet} from "../../contracts/sendrh/RhArcadeFacet.sol";
import {RhArcadeViewFacet} from "../../contracts/sendrh/RhArcadeViewFacet.sol";
import {RhArcadeInit} from "../../contracts/sendrh/init/RhArcadeInit.sol";

/// @notice The relay refused a selector the owner did not mark relayable.
error RhArcadeTestNotRelayable(bytes4 selector);

/**
 * @dev TEST ONLY. Stands in for the rhAccounts and rhPoints modules (built in
 *      parallel) through their shared libraries: opens accounts, names
 *      operators and moderators, sanctions, relays exactly as DESIGN.md
 *      describes `rhRelay`, and reads or pays through the points stack.
 */
contract RhArcadeTestAccountsFacet {
    function rhArcadeTestOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function rhArcadeTestOpenVouched() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function rhArcadeTestSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function rhArcadeTestSetModerator(address who, bool allowed) external {
        LibRhAccounts.s().moderator[who] = allowed;
    }

    function rhArcadeTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function rhArcadeTestRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    /// @dev rhRelay as DESIGN.md has it: an operator, a relayable selector, one self-call for the account.
    function rhArcadeTestRelay(uint256 account, bytes calldata data) external returns (bytes memory ret) {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        bytes4 selector = bytes4(data[:4]);
        if (!LibRhAccounts.s().relayable[selector]) revert RhArcadeTestNotRelayable(selector);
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

    function rhArcadeTestStack(uint256 account) external view returns (uint256) {
        return LibRhPoints.stack100(account);
    }

    function rhArcadeTestBoost(uint256 account) external view returns (uint256 mult100, uint256 until) {
        RhBoosts storage b = LibRhPoints.s().boosts[account];
        return (b.arcade100, b.arcadeUntil);
    }

    function rhArcadeTestSetKind(bytes32 kind, bool social, bool race, uint16 dailyCap) external {
        LibRhPoints.setKind(kind, social, race, dailyCap);
    }

    function rhArcadeTestAward(uint256 account, bytes32 kind, uint256 base, bytes32 ref) external returns (uint256) {
        return LibRhPoints.award(account, kind, base, ref);
    }

    function rhArcadeTestPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }

    function rhArcadeTestLiveCommunity(uint256 account, bool live) external {
        LibRhPoints.addLiveCommunity(account, live);
    }
}

/// @dev Base for the arcade's tests: a Send diamond with the test accounts
///      facet and the rhArcade module cut in exactly as the world cuts it.
abstract contract RhArcadeFixture is SendFixture {
    RhArcadeFacet internal rocket;
    RhArcadeViewFacet internal views;
    RhArcadeTestAccountsFacet internal acct;

    address internal operator = makeAddr("operator");
    address internal moderator = makeAddr("moderator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;

    bytes32 internal constant MODULE = "sendrh.arcade";
    /// @dev 2024-10-04 10:00 UTC: mid-morning, so a flight never crosses midnight by accident.
    uint256 internal constant T0 = 20_000 days + 10 hours;
    uint256 internal constant DAY0 = 20_000;
    /// @dev The player's own salt the tests launch with (the game picks 32 random bytes per launch).
    bytes32 internal constant SALT = keccak256("player salt");

    function setUpArcade() internal {
        vm.warp(T0);
        setUpSend();
        cutIn(address(new RhArcadeTestAccountsFacet()), testAccountsSelectors(), address(0), "");
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new RhArcadeFacet()), ADD, arcadeSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhArcadeViewFacet()), ADD, arcadeViewSelectors());
        cutIn(cuts, address(new RhArcadeInit()), abi.encodeCall(RhArcadeInit.initRhArcade, ()));
        rocket = RhArcadeFacet(diamond);
        views = RhArcadeViewFacet(diamond);
        acct = RhArcadeTestAccountsFacet(diamond);
        acct.rhArcadeTestSetOperator(operator, true);
        acct.rhArcadeTestSetModerator(moderator, true);
        aliceId = acct.rhArcadeTestOpen(alice);
        bobId = acct.rhArcadeTestOpen(bob);
        carolId = acct.rhArcadeTestOpen(carol);
    }

    // ------------------------------------------------------------------
    // flights
    // ------------------------------------------------------------------

    /// @dev A seed whose crash point for (SALT, account, flightId) is in [minX, maxX).
    function seedFor(uint256 account, uint256 flightId, uint256 minX, uint256 maxX) internal pure returns (bytes32 seed) {
        for (uint256 i; i < 100_000; ++i) {
            seed = keccak256(abi.encode("rocket-seed", account, flightId, i));
            uint256 c = LibRhArcade.crashFor(seed, SALT, account, flightId);
            if (c >= minX && c < maxX) return seed;
        }
        revert("no seed in range");
    }

    function commitSeed(bytes32 seed) internal {
        bytes32[] memory h = new bytes32[](1);
        h[0] = keccak256(abi.encode(seed));
        vm.prank(operator);
        rocket.rhRocketCommit(h);
    }

    function nextFlightId() internal view returns (uint256) {
        return views.rhRocketFlightCount() + 1;
    }

    /// @dev Commits a seed with a crash in [minX, maxX) for the account's next flight, and launches it.
    function launchWithCrash(address wallet, uint256 account, uint256 minX, uint256 maxX) internal returns (uint256 flightId, bytes32 seed) {
        flightId = nextFlightId();
        seed = seedFor(account, flightId, minX, maxX);
        commitSeed(seed);
        vm.prank(wallet);
        assertEq(rocket.rhRocketLaunch(SALT), flightId);
    }

    function cashOut(address wallet) internal returns (uint256 flightId, uint256 cashedX) {
        vm.prank(wallet);
        return rocket.rhRocketCashOut();
    }

    function reveal(uint256 flightId, bytes32 seed) internal {
        vm.prank(operator);
        rocket.rhRocketReveal(flightId, seed);
    }

    /// @dev A whole winning flight: launch now, cash out `secs` later, reveal. The clock ends at the cash-out.
    function winFlight(address wallet, uint256 account, uint256 secs) internal returns (uint256 flightId) {
        bytes32 seed;
        (flightId, seed) = launchWithCrash(wallet, account, LibRhArcade.xAt(secs) + 1, type(uint256).max);
        vm.warp(block.timestamp + secs);
        cashOut(wallet);
        reveal(flightId, seed);
    }

    function x(uint256 secs) internal pure returns (uint256) {
        return LibRhArcade.xAt(secs);
    }

    function today() internal view returns (uint256) {
        return block.timestamp / 1 days;
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function testAccountsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = RhArcadeTestAccountsFacet.rhArcadeTestOpen.selector;
        s[1] = RhArcadeTestAccountsFacet.rhArcadeTestOpenVouched.selector;
        s[2] = RhArcadeTestAccountsFacet.rhArcadeTestSetOperator.selector;
        s[3] = RhArcadeTestAccountsFacet.rhArcadeTestSetModerator.selector;
        s[4] = RhArcadeTestAccountsFacet.rhArcadeTestSetReadOnly.selector;
        s[5] = RhArcadeTestAccountsFacet.rhArcadeTestRelayable.selector;
        s[6] = RhArcadeTestAccountsFacet.rhArcadeTestRelay.selector;
        s[7] = RhArcadeTestAccountsFacet.rhArcadeTestStack.selector;
        s[8] = RhArcadeTestAccountsFacet.rhArcadeTestBoost.selector;
        s[9] = RhArcadeTestAccountsFacet.rhArcadeTestSetKind.selector;
        s[10] = RhArcadeTestAccountsFacet.rhArcadeTestAward.selector;
        s[11] = RhArcadeTestAccountsFacet.rhArcadeTestPoints.selector;
        s[12] = RhArcadeTestAccountsFacet.rhArcadeTestLiveCommunity.selector;
    }

    function arcadeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = RhArcadeFacet.rhRocketCommit.selector;
        s[1] = RhArcadeFacet.rhRocketDiscard.selector;
        s[2] = RhArcadeFacet.rhRocketLaunch.selector;
        s[3] = RhArcadeFacet.rhRocketCashOut.selector;
        s[4] = RhArcadeFacet.rhRocketReveal.selector;
        s[5] = RhArcadeFacet.rhRocketClaim.selector;
        s[6] = RhArcadeFacet.rhRocketBoard.selector;
        s[7] = RhArcadeFacet.rhRocketBoardHide.selector;
        s[8] = RhArcadeFacet.rhRocketSetRevealWindow.selector;
    }

    function arcadeViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](20);
        s[19] = RhArcadeViewFacet.rhRocketBacklog.selector;
        s[0] = RhArcadeViewFacet.rhRocketFlight.selector;
        s[1] = RhArcadeViewFacet.rhArcadeState.selector;
        s[2] = RhArcadeViewFacet.rhRocketQueue.selector;
        s[3] = RhArcadeViewFacet.rhRocketCommitment.selector;
        s[4] = RhArcadeViewFacet.rhRocketFlightCount.selector;
        s[5] = RhArcadeViewFacet.rhRocketCurve.selector;
        s[6] = RhArcadeViewFacet.rhRocketBoostFor.selector;
        s[7] = RhArcadeViewFacet.rhRocketCrashFor.selector;
        s[8] = RhArcadeViewFacet.rhRocketCommitmentOf.selector;
        s[9] = RhArcadeViewFacet.rhRocketConfig.selector;
        s[10] = RhArcadeViewFacet.rhArcadeBoard.selector;
        s[11] = RhArcadeViewFacet.rhArcadeBoardPage.selector;
        s[12] = RhArcadeViewFacet.rhArcadeRiderOf.selector;
        s[13] = RhArcadeViewFacet.rhArcadeBoardHint.selector;
        s[14] = RhArcadeViewFacet.rhArcadeTotals.selector;
        s[15] = RhArcadeViewFacet.rhArcadeToday.selector;
        s[16] = RhArcadeViewFacet.rhSpin.selector;
        s[17] = RhArcadeViewFacet.rhSpinStops.selector;
        s[18] = RhArcadeViewFacet.rhSpinPaytable.selector;
    }
}
