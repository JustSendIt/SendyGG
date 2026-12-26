// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {PresentsFacet} from "../../contracts/sendlings/PresentsFacet.sol";
import {PresentsViewFacet} from "../../contracts/sendlings/PresentsViewFacet.sol";
import {PresentsAdminFacet} from "../../contracts/sendlings/PresentsAdminFacet.sol";
import {PresentsInit} from "../../contracts/sendlings/PresentsInit.sol";
import "../../contracts/sendlings/libraries/LibPresents.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Sendy's Present Hunt (contracts/sendlings/PRESENTS.md): the operator opens a day's present for a Send ID, one
///      wardrobe copy from the hunt's pool, once per Send ID per day, between the day's start and the hunt's end.
contract PresentsTest is WardrobeFixture, IPresentsEvents {
    PresentsFacet internal presents;
    PresentsViewFacet internal pview;
    PresentsAdminFacet internal padmin;
    uint64 internal start;
    LibPresents.Hunt private _h; // (test_The2026HuntStaysOpenUntilTheYearEnds)

    function setUp() public {
        setUpWardrobe();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new PresentsFacet()), ADD, _one(PresentsFacet.presentsOpen.selector));
        bytes4[] memory v = new bytes4[](2);
        (v[0], v[1]) = (PresentsViewFacet.presentsHunt.selector, PresentsViewFacet.presentsOf.selector);
        cuts[1] = IDiamond.FacetCut(address(new PresentsViewFacet()), ADD, v);
        bytes4[] memory a = new bytes4[](2);
        (a[0], a[1]) = (PresentsAdminFacet.presentsAdminNewHunt.selector, PresentsAdminFacet.presentsAdminSetPool.selector);
        cuts[2] = IDiamond.FacetCut(address(new PresentsAdminFacet()), ADD, a);
        cutIn(cuts, address(new PresentsInit()), abi.encodeCall(PresentsInit.initPresents, ()));
        presents = PresentsFacet(diamond);
        pview = PresentsViewFacet(diamond);
        padmin = PresentsAdminFacet(diamond);
        start = uint64(T0 + 1 days);
        padmin.presentsAdminNewHunt(start, 25, _pool3(CAP, SHADES, PUP));
    }

    function _pool3(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory p) {
        p = new uint256[](3);
        (p[0], p[1], p[2]) = (a, b, c);
    }

    function _open(uint256 account, uint256 day, uint256 typeId) internal {
        vm.prank(operator);
        presents.presentsOpen(account, day, typeId);
    }

    function test_InitRunsOnce() public {
        PresentsInit init = new PresentsInit();
        vm.expectRevert(PresentsAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(PresentsInit.initPresents, ()));
    }

    function test_TheHuntAsTheGameReadsIt() public {
        PresentsHuntView memory h = pview.presentsHunt();
        assertEq(h.hunt, 1);
        assertEq(h.start, start);
        assertEq(h.dayCount, 25);
        assertEq(h.day, 0, "before day 1");
        assertEq(h.pool.length, 3);
        vm.warp(start + 2 days + 5);
        assertEq(pview.presentsHunt().day, 3);
        vm.warp(start + 25 days);
        assertEq(pview.presentsHunt().day, 26, "over");
    }

    function test_OpensADaysPresentIntoTheFirstWallet() public {
        vm.warp(start + 3 days); // day 4
        uint256 lid = LibWardrobe.ledgerId(SHADES);
        vm.expectEmit(true, true, true, true, diamond);
        emit PresentOpened(aliceId, 1, 2, SHADES, alice);
        _open(aliceId, 2, SHADES); // an earlier day's present can still be found
        assertEq(ledger.balanceOf(alice, lid), 1);
        (uint32 mask, uint256[] memory got) = pview.presentsOf(aliceId);
        assertEq(mask, 2);
        assertEq(got.length, 25);
        assertEq(got[1], SHADES);
        assertEq(got[0], 0);
        PresentsHuntView memory h = pview.presentsHunt();
        assertEq(h.opened, 1);
        assertEq(h.openers, 1);
        assertGt(t.wtPoints(aliceId), 0, "it earns Send Power");
    }

    function test_AWalletlessSendIdsPresentWaitsInItsVault() public {
        vm.warp(start);
        _open(erinId, 1, PUP);
        assertEq(ledger.balanceOf(vaultOf(erinId), LibWardrobe.ledgerId(PUP)), 1);
    }

    function test_OncePerSendIdPerDay() public {
        vm.warp(start + 1 days);
        _open(bobId, 1, CAP);
        vm.expectRevert(abi.encodeWithSelector(PresentsAlreadyOpened.selector, bobId, 1));
        _open(bobId, 1, SHADES);
        _open(bobId, 2, CAP); // the next day's is another present
        _open(carolId, 1, CAP); // and another Send ID opens its own
        assertEq(pview.presentsHunt().openers, 2);
    }

    function test_OnlyOnItsDayAndBeforeTheEnd() public {
        vm.warp(start + 4 days - 1);
        vm.expectRevert(abi.encodeWithSelector(PresentsNotYet.selector, 5, uint256(start) + 4 days));
        _open(aliceId, 5, CAP);
        vm.expectRevert(abi.encodeWithSelector(PresentsBadDay.selector, 0, 25));
        _open(aliceId, 0, CAP);
        vm.expectRevert(abi.encodeWithSelector(PresentsBadDay.selector, 26, 25));
        _open(aliceId, 26, CAP);
        vm.warp(start + 25 days);
        vm.expectRevert(abi.encodeWithSelector(PresentsOver.selector, uint256(start) + 25 days));
        _open(aliceId, 25, CAP);
    }

    /// @dev The 2026 hunt (the owner, 2026-12-25): its presents stay to be found until 31 December ends in New York.
    ///      Any other start, or length, ends with its last day (as the test above opens and refuses).
    function test_The2026HuntStaysOpenUntilTheYearEnds() public {
        _h.start = 1_796_083_200; // 2026-12-01T00:00:00Z
        _h.dayCount = 25;
        assertEq(LibPresents.endsAt(_h), 1_798_779_600, "2027-01-01T05:00:00Z");
        assertEq(LibPresents.dayAt(_h, 1_796_083_200 + 25 days - 1), 25);
        assertEq(LibPresents.dayAt(_h, 1_796_083_200 + 25 days), 26, "its days are as they were");
        _h.start = start;
        assertEq(LibPresents.endsAt(_h), uint256(start) + 25 days);
        _h.dayCount = 3;
        assertEq(LibPresents.endsAt(_h), uint256(start) + 3 days);
    }

    function test_OnlyThePoolsPiecesAndRealSendIds() public {
        vm.warp(start);
        vm.expectRevert(abi.encodeWithSelector(PresentsNotInPool.selector, PISTOL));
        _open(aliceId, 1, PISTOL);
        vm.expectRevert(abi.encodeWithSelector(PresentsNoAccount.selector, 999));
        _open(999, 1, CAP);
    }

    function test_OnlyTheOperatorOpens() public {
        vm.warp(start);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        presents.presentsOpen(aliceId, 1, CAP);
        // and never through the relay: the diamond calling itself is no operator
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, diamond));
        presents.presentsOpen(aliceId, 1, CAP);
    }

    function test_PausedOrAPausedWardrobeStopsIt() public {
        vm.warp(start);
        admin.adminSetPaused(LibPresents.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibPresents.MODULE));
        _open(aliceId, 1, CAP);
        admin.adminSetPaused(LibPresents.MODULE, false);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        _open(aliceId, 1, CAP);
    }

    function test_ASoldOutPieceIsRefusedAndThePoolCanChange() public {
        vm.warp(start);
        wadmin.wardrobeAdminSetMaxSupply(PUP, 1);
        _open(aliceId, 1, PUP);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, PUP, 1, 0));
        _open(bobId, 1, PUP);
        padmin.presentsAdminSetPool(_pool3(CAP, SHADES, MASK));
        _open(bobId, 1, MASK);
        vm.expectRevert(abi.encodeWithSelector(PresentsNotInPool.selector, PUP));
        _open(carolId, 1, PUP);
        (, uint256[] memory got) = pview.presentsOf(aliceId);
        assertEq(got[0], PUP, "what was opened keeps what it held");
    }

    function test_TheOwnersRules() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        padmin.presentsAdminNewHunt(start, 25, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(PresentsBadHunt.selector);
        padmin.presentsAdminNewHunt(start, 32, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(PresentsBadHunt.selector);
        padmin.presentsAdminNewHunt(start, 0, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(PresentsBadHunt.selector);
        padmin.presentsAdminNewHunt(start, 25, _pool3(CAP, CAP, PUP));
        vm.expectRevert(PresentsBadHunt.selector);
        padmin.presentsAdminNewHunt(start, 25, new uint256[](0));
        vm.expectRevert(); // an unknown wardrobe type
        padmin.presentsAdminNewHunt(start, 25, _pool3(CAP, SHADES, 77));
    }

    function test_ANewHuntStartsFresh() public {
        vm.warp(start);
        _open(aliceId, 1, CAP);
        uint64 next = start + 365 days;
        assertEq(padmin.presentsAdminNewHunt(next, 12, _pool3(CAP, SHADES, PUP)), 2);
        (uint32 mask, uint256[] memory got) = pview.presentsOf(aliceId);
        assertEq(mask, 0);
        assertEq(got.length, 12);
        vm.warp(next);
        _open(aliceId, 1, CAP);
        assertEq(ledger.balanceOf(alice, LibWardrobe.ledgerId(CAP)), 2, "last year's is still hers");
    }
}
