// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {Vm} from "forge-std/Vm.sol";
import {RhUnknownAccount, RH_FLAG_ADULT} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhBadFlags} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {RH_FLAG_HOUSE, RhHouseBatch, IRhHouseEvents} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhStanding, RhWeekView, RhStackView} from "../../contracts/sendrh/RhPointsViewFacet.sol";
import {RhAccountView} from "../../contracts/sendrh/RhAccountsTypes.sol";

/// @dev TEST ONLY: sets an account's flags outright (no board move), to put a house account on a board the way a
///      path that never calls `rhSettleDecay` would (the site import's own sync), so the settle's own skip is seen.
contract RhHouseTestFacet {
    function rhHouseTestSetFlags(uint256 account, uint32 flags) external {
        LibRhAccounts.s().accounts[account].flags = flags;
    }

    function rhHouseTestFlags(uint256 account) external view returns (uint32) {
        return LibRhAccounts.s().accounts[account].flags;
    }
}

/// @dev House Send IDs (round 5, the owner's decision on U14: the game's own accounts, which nobody plays, never
///      hold a Send Power board place and never win a Biggest Sender rung): `rhSetHouse`, the boards, the settle.
contract RhPointsHouseTest is RhPointsFixture {
    uint256[] internal acct; // acct[i] is Send ID i + 1
    RhHouseTestFacet internal hx;
    uint256 private nonce;

    uint256 internal constant WEEK0_END = DAY0 * 1 days + 7 days;

    function setUp() public {
        setUpPoints();
        bytes4[] memory s = new bytes4[](2);
        s[0] = RhHouseTestFacet.rhHouseTestSetFlags.selector;
        s[1] = RhHouseTestFacet.rhHouseTestFlags.selector;
        cutIn(address(new RhHouseTestFacet()), s, address(0), "");
        hx = RhHouseTestFacet(diamond);
        for (uint256 i; i < 13; ++i) {
            (uint256 id,) = open(string(abi.encodePacked("player", vm.toString(i + 1))));
            acct.push(id);
        }
    }

    /// @dev Base points into this week's race (call_x: uncapped, outside the social budget).
    function score(uint256 account, uint256 base) internal {
        pay(account, RH_CALL_X, base, r("race", ++nonce));
    }

    function one(uint256 a) internal pure returns (uint256[] memory l) {
        l = new uint256[](1);
        l[0] = a;
    }

    function onWeekBoard(uint256 week, uint256 account) internal view returns (bool) {
        RhStanding[] memory st = views.rhBiggestSender(week).standings;
        for (uint256 i; i < st.length; ++i) if (st[i].account == account) return true;
        return false;
    }

    function onAllTime(uint256 account) internal view returns (bool) {
        RhStanding[] memory st = views.rhAllTimeTop();
        for (uint256 i; i < st.length; ++i) if (st[i].account == account) return true;
        return false;
    }

    function test_OnlyTheOwnerMarksHouseSendIdsOfAccountsThatExist() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        pts.rhSetHouse(one(acct[0]), true);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 999));
        pts.rhSetHouse(one(999), true);
        vm.expectRevert(abi.encodeWithSelector(RhHouseBatch.selector, 0));
        pts.rhSetHouse(new uint256[](0), true);
        vm.expectRevert(abi.encodeWithSelector(RhHouseBatch.selector, 65));
        pts.rhSetHouse(new uint256[](65), true);

        vm.expectEmit(true, false, false, true, diamond);
        emit IRhHouseEvents.RhHouseSet(acct[0], true);
        pts.rhSetHouse(one(acct[0]), true);
        assertEq(hx.rhHouseTestFlags(acct[0]) & RH_FLAG_HOUSE, RH_FLAG_HOUSE);
        assertEq(hx.rhHouseTestFlags(acct[1]) & RH_FLAG_HOUSE, 0, "only the ones named");
        // the other flags stay as they were
        hx.rhHouseTestSetFlags(acct[1], 1 | 2 | 8);
        pts.rhSetHouse(one(acct[1]), true);
        assertEq(hx.rhHouseTestFlags(acct[1]), 1 | 2 | 8 | RH_FLAG_HOUSE);
        pts.rhSetHouse(one(acct[1]), false);
        assertEq(hx.rhHouseTestFlags(acct[1]), 1 | 2 | 8);
    }

    function test_AHouseSendIdKeepsWhatItEarnsButHoldsNoBoardPlace() public {
        score(acct[0], 500);
        score(acct[1], 300);
        score(acct[2], 100);
        assertTrue(onWeekBoard(WEEK0, acct[0]));
        assertTrue(onAllTime(acct[0]));
        pts.rhSetHouse(one(acct[0]), true);
        // off both boards; the others move up
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertEq(v.standings.length, 2);
        assertEq(v.standings[0].account, acct[1]);
        assertEq(v.standings[0].rank, 1);
        assertEq(v.standings[1].account, acct[2]);
        assertFalse(onAllTime(acct[0]));
        assertEq(views.rhAllTimePlace(acct[0]), 0);
        assertEq(views.rhAllTimePlace(acct[1]), 1);
        // it keeps earning (its points and its week score grow) and stays off
        uint256 before = stored(acct[0]);
        score(acct[0], 1_000);
        assertEq(stored(acct[0]), before + 1_000);
        assertEq(views.rhWeekScoreOf(WEEK0, acct[0]), 1_500);
        assertFalse(onWeekBoard(WEEK0, acct[0]));
        assertFalse(onAllTime(acct[0]));
        // anyone's rhSettleDecay of it leaves it off too
        vm.prank(stranger);
        pts.rhSettleDecay(acct[0]);
        assertFalse(onWeekBoard(WEEK0, acct[0]));
        // unmarked, it is back by its points
        pts.rhSetHouse(one(acct[0]), false);
        v = views.rhBiggestSender(WEEK0);
        assertEq(v.standings[0].account, acct[0]);
        assertEq(v.standings[0].score, 1_500);
        assertTrue(onAllTime(acct[0]));
    }

    function test_AHouseSendIdNeverPushesAPlayerOffTheTopTen() public {
        // ten players fill the board; a house account outscoring them all never takes the tenth's place
        pts.rhSetHouse(one(acct[12]), true);
        for (uint256 i; i < 10; ++i) score(acct[i], 100 + i);
        score(acct[12], 10_000);
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertEq(v.standings.length, 10);
        for (uint256 i; i < 10; ++i) assertTrue(v.standings[i].account != acct[12]);
        assertTrue(onWeekBoard(WEEK0, acct[0]), "the tenth stays");
        // one marked while on a full board leaves its place free, and the next player's award takes it
        score(acct[10], 99); // off the board: 99 < the tenth's 100
        score(acct[11], 5_000);
        assertTrue(onWeekBoard(WEEK0, acct[11]));
        assertFalse(onWeekBoard(WEEK0, acct[0]), "pushed off by a player");
        pts.rhSetHouse(one(acct[11]), true);
        assertEq(views.rhBiggestSender(WEEK0).standings.length, 9);
        score(acct[0], 1);
        assertTrue(onWeekBoard(WEEK0, acct[0]), "back in at its next award");
    }

    function test_MarkingTakesItOffLastWeeksBoardWhileThatWaitsToBeSettled() public {
        score(acct[0], 900);
        score(acct[1], 800);
        vm.warp(WEEK0_END + 1 hours);
        assertTrue(onWeekBoard(WEEK0, acct[0]));
        pts.rhSetHouse(one(acct[0]), true);
        assertFalse(onWeekBoard(WEEK0, acct[0]));
        assertEq(pts.rhSettleWeek(WEEK0), 1);
        assertEq(views.rhBoostStack(acct[0]).weekly100, 100, "no prize");
        assertEq(views.rhBoostStack(acct[1]).weekly100, 500, "the player is first");
    }

    function test_TheSettlePassesOverAHouseSendIdStillOnTheBoardAndRanksTheRest() public {
        // ranks 1, 2, 2 (tie), 4 ... with the house account second; flagged without a board move (the site import's
        // own sync, or a board kept from before the mark), so only the settle's own skip keeps it from a rung
        uint256[6] memory pts6 = [uint256(1_000), 950, 900, 900, 800, 700];
        for (uint256 i; i < 6; ++i) score(acct[i], pts6[i]);
        hx.rhHouseTestSetFlags(acct[1], RH_FLAG_HOUSE);
        assertTrue(onWeekBoard(WEEK0, acct[1]), "still on it");
        vm.warp(WEEK0_END + 1 hours);
        uint256 until = WEEK0_END + 7 days;
        vm.recordLogs();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[0], 1, 1_000, 500, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[2], 2, 900, 450, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[3], 2, 900, 450, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[4], 4, 800, 350, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[5], 5, 700, 300, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekSettled(WEEK0, 5, until);
        vm.prank(stranger);
        assertEq(pts.rhSettleWeek(WEEK0), 5);
        assertEq(views.rhBoostStack(acct[1]).weekly100, 100, "the house account: no rung");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == IRhPointEvents.RhWeekPrize.selector) assertTrue(uint256(logs[i].topics[2]) != acct[1], "no prize event for it");
        }
    }
}

/// @dev The house mark is a bit of the account's flags that nothing an account holder can call clears.
contract RhPointsHouseFlagsTest is RhAccountsFixture {
    uint256 internal constant ALICE = 0xA11CE;
    address internal alice = vm.addr(ALICE);

    function setUp() public {
        setUpRh(false);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        bytes4[] memory p = new bytes4[](6);
        p[0] = RhPointsFacet.rhSettleDecay.selector;
        p[1] = RhPointsFacet.rhCheckIn.selector; // the init marks the taps relayable: they must be served
        p[2] = RhPointsFacet.rhEggCommit.selector;
        p[3] = RhPointsFacet.rhEggReveal.selector;
        p[4] = RhPointsFacet.rhEggPayUnpaid.selector;
        p[5] = RhPointsFacet.rhSetHouse.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, p);
        cutIn(cuts, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));
    }

    function test_NothingAnAccountHolderCallsClearsTheHouseMark() public {
        uint256 id = join(ALICE, "alice");
        uint256[] memory l = new uint256[](1);
        l[0] = id;
        RhPointsFacet(diamond).rhSetHouse(l, true);
        assertEq(views.rhAccount(id).flags & RH_FLAG_HOUSE, RH_FLAG_HOUSE);
        vm.startPrank(alice);
        acc.rhAcceptTerms();
        acc.rhSetRelayOptIn(false);
        acc.rhSetRelayOptIn(true);
        acc.rhSetHandle("alice_two");
        vm.stopPrank();
        RhAccountView memory v = views.rhAccount(id);
        assertEq(v.flags & RH_FLAG_HOUSE, RH_FLAG_HOUSE, "still the house's");
        assertTrue(v.relayOptIn);
        // a join can't ask for it either: only the age and terms flags may be given
        uint256 bobKey = 0xB0B;
        vm.prank(vm.addr(bobKey));
        vm.expectRevert(abi.encodeWithSelector(RhBadFlags.selector, RH_FLAG_ADULT | RH_FLAG_HOUSE));
        acc.rhJoin("bob", RH_FLAG_ADULT | RH_FLAG_HOUSE, "");
    }
}
