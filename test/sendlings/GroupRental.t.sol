// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/sendlings/libraries/LibRally.sol";
import "../../contracts/sendlings/libraries/LibRental.sol";

/// @dev Rentals on the real sendling, rally and rental modules (fixverify #5, #6, #15, #16, #42, #51): a Rally prize
///      is rental income only when its board became final inside the rental's own window, judged by the rental (not
///      the clock), an extension never moves the window's start, and a reserved listing is never relisted.
contract GroupRentalTest is GroupFixture {
    uint256 internal a; // Alice's Sendling, on the Rally boards of season 1
    uint256 internal constant POT = 1_000_000e18;

    function setUp() public {
        setUpGroup();
        a = adopt(alice, 0);
        slt.slTestSetXp(a, 50_000);
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(alice);
        rally.rallySubmit(a); // Friendship #1 and XP #1 of season 1
        radm.rallyFund(1, POT);
        giveSend(carol, 1_000_000e18);
    }

    function terms(uint32 period) internal pure returns (RentalTerms memory t) {
        t.period = period;
        t.split = [uint8(10), 90, 0];
    }

    function list(RentalTerms memory t) internal returns (uint256 id) {
        vm.prank(alice);
        id = rental.rentalList(a, t);
    }

    function take(address who, uint256 id, RentalTerms memory t) internal {
        vm.prank(who);
        rental.rentalTake(id, t);
    }

    /// @dev The XP board's #1 prize for season 1.
    function xpPrize() internal view returns (uint256) {
        return rv.rallyShare(1, LibRally.BOARD_XP, 1);
    }

    function claimXpPrize() internal {
        rally.rallyClaim(1, LibRally.BOARD_XP, 1);
    }

    function seasonEnd() internal view returns (uint256 end) {
        (, end) = seasonNow();
    }

    /// @dev #15: a rental taken in the very second the season ends doesn't share that season's places: the board was
    ///      final a second before (a submit at the end already counts for the next season).
    function test_15_ARentalTakenAtTheSeasonEndSharesNothingOfIt() public {
        uint256 end = seasonEnd();
        vm.warp(end);
        uint256 id = list(terms(1 hours));
        take(bob, id, terms(1 hours));
        uint256 before = ledger.balanceOf(bob, LibLedger.SEND);
        claimXpPrize(); // same block as the take
        vm.prank(bob);
        assertEq(rental.rentalClaim(id), 0, "nothing for the renter");
        assertEq(ledger.balanceOf(bob, LibLedger.SEND), before);
        assertGe(slv.sendlingInfo(a).fuel, xpPrize(), "the holder's Fuel");
    }

    /// @dev #15 (the other side of the boundary): a rental already in place in the board's last second shares it.
    function test_15_ARentalInPlaceInTheBoardsLastSecondSharesIt() public {
        uint256 end = seasonEnd();
        vm.warp(end - 1);
        uint256 id = list(terms(1 days));
        take(bob, id, terms(1 days));
        vm.warp(end + 1);
        uint256 before = ledger.balanceOf(bob, LibLedger.SEND);
        claimXpPrize();
        vm.prank(bob);
        rental.rentalClaim(id);
        assertEq(ledger.balanceOf(bob, LibLedger.SEND) - before, (xpPrize() * 90) / 100, "the renter's 90 %");
    }

    /// @dev #5: before, `rented()` read the clock: after `until`, before anyone ended the rental, a prize earned
    ///      before it was booked as rental income and the renter took 90 % of it. Now the rental's own window decides.
    function test_5_APrizeFromBeforeTheRentalClaimedAfterItsPeriodIsTheHolders() public {
        uint256 end = seasonEnd();
        vm.warp(end + 1 hours);
        uint256 id = list(terms(1 hours));
        take(bob, id, terms(1 hours));
        vm.warp(block.timestamp + 1 hours + 10); // past `until`, the rental still in place
        uint256 before = ledger.balanceOf(bob, LibLedger.SEND);
        uint256 fuel0 = slv.sendlingInfo(a).fuel;
        claimXpPrize();
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(ledger.balanceOf(bob, LibLedger.SEND), before, "the renter gets none of it");
        assertEq(slv.sendlingInfo(a).fuel, fuel0 + xpPrize(), "all of it stays with the holder's Sendling");
        assertEq(ledger.balanceOf(alice, a), 1, "and it came back");
    }

    /// @dev R24 (#5's after-period half): a one-hour rental taken before the season's end and left in place past it.
    ///      The place is decided at the end minus one second, after the rental's period, so the claim (sent before
    ///      anyone ended the rental) is the holder's Fuel, not rental income. A before-the-start-only rule (dropping
    ///      `earnedAt >= rentUntil`) paid the renter 90 % of it at its end.
    function test_R24_APlaceDecidedAfterThePeriodIsTheHoldersBeforeTheRentalEnds() public {
        uint256 end = seasonEnd();
        vm.warp(end - 2 hours);
        uint256 id = list(terms(1 hours));
        take(bob, id, terms(1 hours)); // its window: [end - 2 h, end - 1 h)
        vm.warp(end + 1 hours); // past the season's end; nobody ended the rental
        uint256 before = ledger.balanceOf(bob, LibLedger.SEND);
        uint256 fuel0 = slv.sendlingInfo(a).fuel;
        claimXpPrize();
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(ledger.balanceOf(bob, LibLedger.SEND), before, "the renter gets none of it");
        assertEq(slv.sendlingInfo(a).fuel, fuel0 + xpPrize(), "the Sendling's Fuel rises by the whole prize");
        assertEq(ledger.balanceOf(alice, a), 1, "and it came back");
    }

    /// @dev R25 (#6's new-renter condition): a new rental starts its own window on a Sendling rented before. Bob rents
    ///      it for an hour and ends; the season ends; Carol takes a new rental and the season's place is claimed during
    ///      it: decided before her take, it is the holder's. A stamp-once start (`rentFrom == 0`) kept Bob's start, so
    ///      the place was shared with Carol.
    function test_R25_ASecondRentalStartsItsOwnWindow() public {
        uint256 end = seasonEnd();
        vm.warp(end - 1 days);
        uint256 first = list(terms(1 hours));
        take(bob, first, terms(1 hours));
        vm.warp(block.timestamp + 1 hours);
        vm.prank(bob);
        rental.rentalEnd(first);
        assertEq(ledger.balanceOf(alice, a), 1, "back after the first rental");
        vm.warp(end + 1 hours); // the season ended between the two rentals
        uint256 second = list(terms(7 days));
        take(carol, second, terms(7 days));
        uint256 before = ledger.balanceOf(carol, LibLedger.SEND);
        uint256 fuel0 = slv.sendlingInfo(a).fuel;
        claimXpPrize();
        vm.prank(carol);
        assertEq(rental.rentalClaim(second), 0, "nothing earned inside Carol's window");
        assertEq(ledger.balanceOf(carol, LibLedger.SEND), before, "Carol gets none of it");
        assertEq(slv.sendlingInfo(a).fuel, fuel0 + xpPrize(), "the holder's Fuel");
    }

    /// @dev #6: before, accepting an extension restamped the rental's start, so a place the rental shared (its board
    ///      final inside the rental) stopped being shared: a lister could offer a free extension right after the
    ///      season, then claim. Now an extension moves only the window's end.
    function test_6_AnExtensionNeverMovesTheWindowsStart() public {
        uint256 end = seasonEnd();
        vm.warp(end - 2 days);
        uint256 id = list(terms(7 days));
        take(bob, id, terms(7 days));
        vm.warp(end + 1 days);
        vm.prank(alice);
        rental.rentalExtendOffer(id, 7 days, 0, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        rental.rentalExtendAccept(id, 7 days, 0);
        uint256 before = ledger.balanceOf(bob, LibLedger.SEND);
        claimXpPrize();
        vm.prank(bob);
        rental.rentalClaim(id);
        assertEq(ledger.balanceOf(bob, LibLedger.SEND) - before, (xpPrize() * 90) / 100, "the renter is still paid");
    }

    /// @dev #42: before, a listing reserved for one Send ID was relisted at its end with the same reservation, which
    ///      its one renter couldn't take (RentalRetake): the Sendling sat in escrow. Now it goes back to the lister.
    function test_42_AReservedListingIsNeverRelisted() public {
        RentalTerms memory t = terms(1 hours);
        t.reservedFor = bobId;
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(bob);
        rental.rentalEnd(id); // a full period
        assertEq(ledger.balanceOf(alice, a), 1, "back to the lister");
        assertEq(rentv.rentalGet(id).next, 0, "no relisting");
    }

    /// @dev #51: auto-relist keeps the Sendling in escrow between renters (two renters can take turns); the lister's
    ///      switch ends it: the next end gives the Sendling back.
    function test_51_TheListersSwitchEndsTheRelistLoop() public {
        RentalTerms memory t = terms(1 hours);
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(bob);
        rental.rentalEnd(id);
        uint256 next = rentv.rentalGet(id).next;
        assertGt(next, 0, "relisted");
        assertEq(ledger.balanceOf(LibRental.escrow(), a), 1, "still in escrow between renters");
        take(carol, next, t);
        vm.prank(alice);
        rental.rentalSetAutoRelist(next, false);
        t.autoRelist = false;
        vm.warp(block.timestamp + 1 hours);
        vm.prank(carol);
        rental.rentalEnd(next);
        assertEq(ledger.balanceOf(alice, a), 1, "the switch gave it back");
        assertEq(rentv.rentalGet(next).next, 0);
    }
}
