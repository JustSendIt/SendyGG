// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {IRallyHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import "../../contracts/sendlings/libraries/LibRally.sol";

/// @dev The Rarity Rally on the real sendling, wardrobe and rally modules (fixverify #14, #47, #52, #53): one kept
///      outfit counts toward one Sendling's Shine place at a time, borrowed copies never touch the outfit stamp,
///      and a Send-off takes the Sendling's places off at once.
contract GroupRallyTest is GroupFixture, IRallyEvents {
    uint256 internal a; // Alice's first Sendling
    uint256 internal b; // her second

    function setUp() public {
        setUpGroup();
        a = adopt(alice, 0);
        b = adoptBought(alice, 1);
        vm.warp(block.timestamp + 1 days + 1); // past the Rally's change-of-hands hold
    }

    function submit(uint256 sid) internal {
        vm.prank(alice);
        rally.rallySubmit(sid);
    }

    /// @dev #14: the real wardrobe stamps the outfit when a kept piece goes on or comes off (no mock stamp).
    function test_14_TheRealWardrobeStampsWhatItKeeps() public {
        assertEq(changedAt(a), 0);
        give(alice, CROWN, 1);
        wear(alice, a, HEAD, CROWN);
        assertEq(changedAt(a), block.timestamp, "putting a kept piece on stamps it");
        vm.warp(block.timestamp + 1 hours);
        takeOff(alice, a, HEAD);
        assertEq(changedAt(a), block.timestamp, "taking it off stamps it");
        assertEq(rv.rallyShineCountsFrom(a), block.timestamp + LibRally.OUTFIT_HOLD);
    }

    /// @dev #47: before, a Sendling kept its season best after its outfit left, so one top outfit filled a new Shine
    ///      place every week (about 13 a season). Now the place goes the moment what it keeps changes, and the outfit
    ///      counts again only on the Sendling now wearing it, once it has stayed a week.
    function test_47_OneOutfitHoldsOneShinePlaceAtATime() public {
        give(alice, CROWN, 1);
        wear(alice, a, HEAD, CROWN);
        vm.warp(block.timestamp + LibRally.OUTFIT_HOLD);
        play(aliceId, a); // a Frenship point (it starts at 0): a place on the Friendship board
        submit(a);
        (uint256 season,) = seasonNow();
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 1);
        uint256 dressed = slv.sendlingKeptShineOf(a);

        // the crown comes off A: A's Shine place goes at once (and its best), its other places stay
        vm.expectEmit(true, true, true, true, diamond);
        emit RallyDropped(season, LibRally.BOARD_SHINE, a, 1);
        takeOff(alice, a, HEAD);
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 0, "off the Shine board");
        assertEq(rv.rallyStandingOf(season, a).best[LibRally.BOARD_SHINE], 0, "its best forgotten");
        assertEq(rankNow(a, LibRally.BOARD_FRIENDSHIP), 1, "the other boards don't change");

        // on B, the crown counts only after a week there (B, born at zero with no Frenship yet, has nothing else to put
        // on a board until then)
        wear(alice, b, HEAD, CROWN);
        vm.expectRevert(abi.encodeWithSelector(RallyNothingToRecord.selector, b));
        submit(b);
        assertEq(rankNow(b, LibRally.BOARD_SHINE), 0, "a new outfit waits its week");
        vm.warp(block.timestamp + LibRally.OUTFIT_HOLD);
        submit(b);
        assertEq(rankNow(b, LibRally.BOARD_SHINE), 1);
        // A can come back, with what it keeps now (its own Shine, no crown): one crown, one place
        submit(a);
        RallyPlace[] memory board = rv.rallyBoard(season, LibRally.BOARD_SHINE);
        assertEq(board.length, 2, "two Sendlings, one crown");
        assertEq(rv.rallyStandingOf(season, b).best[LibRally.BOARD_SHINE], slv.sendlingKeptShineOf(b), "B stands with the crown");
        assertEq(rv.rallyStandingOf(season, a).best[LibRally.BOARD_SHINE], slv.sendlingKeptShineOf(a), "A stands at what it keeps now");
        assertLt(slv.sendlingKeptShineOf(a), dressed, "below its crowned best");

        // putting a piece ON also restarts the week (what it keeps changed): B's place goes until it re-qualifies
        give(alice, PANTS, 1);
        wear(alice, b, BODY, PANTS);
        assertEq(rankNow(b, LibRally.BOARD_SHINE), 0);
    }

    /// @dev #52: before, a borrowed copy going on or coming off (a lender's reclaim, the borrower's return) stamped the
    ///      outfit, zeroing the Sendling's Shine for a week though borrowed copies never count. Now only a kept piece
    ///      does: the hold and the place stay.
    function test_52_BorrowedCopiesNeverTouchTheOutfitHold() public {
        give(alice, CROWN, 1);
        wear(alice, a, HEAD, CROWN);
        uint256 stamped = changedAt(a);
        vm.warp(block.timestamp + LibRally.OUTFIT_HOLD);
        submit(a);
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 1);

        // Bob lends Alice shades, revocably; she wears them on A
        give(bob, SHADES, 1);
        vm.prank(bob);
        uint256 loanId = wlend.wardrobeLend(SHADES, 1, aliceId, uint64(block.timestamp + 30 days), true, 0);
        vm.prank(alice);
        wlend.wardrobeTakeFreeLoan(loanId);
        wear(alice, a, EYES, SHADES);
        assertEq(changedAt(a), stamped, "a borrowed copy going on doesn't stamp");
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 1, "nor drop the place");

        // Bob reclaims it: off A, still no stamp, the place stays, and A's next submit keeps its Shine
        vm.warp(block.timestamp + 1 hours);
        vm.prank(bob);
        wlend.wardrobeReclaim(loanId);
        assertEq(changedAt(a), stamped, "a reclaim pulling it off doesn't stamp");
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 1);
        submit(a);
        (uint256 season,) = seasonNow();
        assertGt(rv.rallyStandingOf(season, a).best[LibRally.BOARD_SHINE], 0, "its Shine still counts");
    }

    /// @dev #53: before, a Sendling sent off near the season's end kept its place (never payable) while its heir took
    ///      a second one, pushing an honest 25th off. Now the Send-off takes its places off every board at once.
    function test_53_ASendOffTakesItsPlacesOffAtOnce() public {
        slt.slTestSetXp(a, 50_000);
        play(aliceId, a); // a Frenship point (it starts at 0): a place on the Friendship board
        submit(a);
        assertEq(rankNow(a, LibRally.BOARD_XP), 1);
        assertEq(rankNow(a, LibRally.BOARD_FRIENDSHIP), 1);
        (uint256 season,) = seasonNow();
        vm.prank(alice);
        fuel.sendlingSendOff(a, b);
        assertEq(rankNow(a, LibRally.BOARD_XP), 0, "dropped at once, no volunteer needed");
        assertEq(rankNow(a, LibRally.BOARD_FRIENDSHIP), 0);
        assertEq(rankNow(a, LibRally.BOARD_SHINE), 0);
        assertEq(rv.rallyBoard(season, LibRally.BOARD_XP).length, 0);
        // its heir takes one place, not a second beside it
        vm.warp(block.timestamp + 1 days + 1);
        submit(b);
        RallyPlace[] memory xp = rv.rallyBoard(season, LibRally.BOARD_XP);
        assertEq(xp.length, 1);
        assertEq(xp[0].sendlingId, b);
    }

    /// @dev The two Rally hooks are the diamond's own: never a wallet, never through the relay.
    function test_TheRallyHooksAreDiamondOnly() public {
        vm.expectRevert(abi.encodeWithSelector(RallyOnlyDiamond.selector, alice));
        vm.prank(alice);
        IRallyHooks(diamond).rallyOutfitChanged(a);
        vm.expectRevert(abi.encodeWithSelector(RallyOnlyDiamond.selector, alice));
        vm.prank(alice);
        IRallyHooks(diamond).rallySentOff(a);
    }
}
