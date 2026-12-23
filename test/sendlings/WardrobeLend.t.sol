// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {WardrobeLendFacet} from "../../contracts/sendlings/WardrobeLendFacet.sol";
import {WardrobeLoanView, WardrobeEscrowBooks} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Lending copies between Send IDs: the escrow, the borrower's holdings, the loan stopping by itself at its
///      expiry, rent paid to the lender, returning, reclaiming, the lists' caps, stranded copies, and the rules
///      the upstream registry broke (loans that never ended, the owner reaching escrowed copies, approvals).
contract WardrobeLendTest is WardrobeFixture {
    uint64 internal week;
    address internal loanEscrow;

    function setUp() public {
        setUpWardrobe();
        loanEscrow = wview.wardrobeConfig().loanEscrow;
        week = uint64(block.timestamp + 7 days);
        give(bob, PUP, 3);
    }

    /// @dev Bob lends `amount` Robo Pups to `to` for free, and `to` takes the loan (a free loan is an offer too).
    function _lendFree(uint256 amount, uint256 to, bool revocable) internal returns (uint256 id) {
        id = _offerFree(amount, to, revocable);
        takeFree(to, id);
    }

    function _offerFree(uint256 amount, uint256 to, bool revocable) internal returns (uint256 id) {
        vm.prank(bob);
        id = lend.wardrobeLend(PUP, amount, to, week, revocable, 0);
    }

    // ------------------------------------------------------------------
    // a free loan
    // ------------------------------------------------------------------

    function test_AFreeLoanCountsForTheBorrowerAtOnce() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLent(1, bobId, aliceId, PUP, 2, week, false, 0);
        uint256 id = _lendFree(2, aliceId, false);
        assertEq(id, 1);
        assertEq(bal(loanEscrow, lid(PUP)), 2);
        assertEq(bal(bob, lid(PUP)), 1);
        assertEq(wview.wardrobeLentOf(PUP), 2);
        (uint256 owned, uint256 borrowed) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(owned, 0);
        assertEq(borrowed, 2);
        (owned, borrowed) = wview.wardrobeHeldOf(bobId, PUP);
        assertEq(owned, 1);
        assertEq(borrowed, 0);
        WardrobeLoanView memory v = wview.wardrobeLoan(id);
        assertEq(v.lender, bobId);
        assertEq(v.borrower, aliceId);
        assertEq(v.state, LibWardrobe.LOAN_LIVE);
        assertTrue(v.live);
        assertEq(v.startedAt, block.timestamp);
        assertEq(v.lenderWallet, bob);
        equip(alice, s1, PET, PUP);
        assertEq(wornOf(s1)[PET], PUP);
        (, uint256 shine) = bonus(s1);
        assertEq(shine, 20);
        // worn from the loan: nothing moved, the loan books it
        assertEq(bal(loanEscrow, lid(PUP)), 2);
        assertEq(bal(escrow, lid(PUP)), 0, "the worn escrow never holds a lent copy");
        assertEq(wview.wardrobeLoan(id).worn, 1);
        assertEq(wview.wardrobeLoadoutOf(s1).loans[PET], id);
        (, borrowed) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(borrowed, 1, "one copy of the loan left to put on");
    }

    function test_BothHandsFromOneLoanAndGivingItBackPullsThemOff() public {
        give(bob, PISTOL, 2);
        vm.prank(bob);
        uint256 id = lend.wardrobeLend(PISTOL, 2, aliceId, week, false, 0);
        takeFree(aliceId, id);
        equip(alice, s1, LEFT, PISTOL);
        equip(alice, s1, RIGHT, PISTOL);
        assertEq(wview.wardrobeLoan(id).worn, 2);
        assertEq(wview.wardrobeLoanWornAt(id).length, 2);
        // a third hand there isn't: the loan's two copies are both worn
        (, uint256 free) = wview.wardrobeHeldOf(aliceId, PISTOL);
        assertEq(free, 0);
        vm.prank(alice);
        lend.wardrobeReturn(id);
        assertEq(wornOf(s1)[LEFT], 0);
        assertEq(wornOf(s1)[RIGHT], 0);
        assertEq(bal(bob, lid(PISTOL)), 2);
        assertEq(wview.wardrobeLoanWornAt(id).length, 0);
    }

    function test_ABorrowedCopyOnASoldSendlingStaysTheLoans() public {
        _lendFree(1, aliceId, false);
        equip(alice, s1, PET, PUP);
        vm.prank(alice);
        ledger.transfer(carol, s1, 1);
        assertEq(wornOf(s1)[PET], PUP, "it goes with the Sendling while the loan runs");
        vm.prank(carol);
        wardrobe.wardrobeUnequip(s1, PET);
        assertEq(bal(carol, lid(PUP)), 0, "a borrowed copy goes back to its loan, never to the holder");
        (, uint256 borrowed) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(borrowed, 1, "Alice may wear it again");
    }

    function test_ABorrowedPieceCountsForTheLookButNeverForAFirstCompletion() public {
        give(alice, CAP, 1);
        give(bob, PANTS, 1);
        vm.prank(bob);
        lend.wardrobeLend(PANTS, 1, aliceId, week, false, 0);
        takeFree(aliceId, lastLoan());
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, BODY, PANTS);
        assertEq(wview.wardrobeSetsWornOf(s1).length, 1, "the bonus counts the borrowed pants");
        assertEq(wview.wardrobeSetsDoneOf(s1).length, 0, "no first completion on a borrowed piece");
        assertEq(prize.mockPrizeTickets(aliceId), 0);
        give(alice, PANTS, 1);
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, BODY); // the borrowed pair goes back to its loan (putting on never swaps)
        equip(alice, s1, BODY, PANTS); // her own pants now
        assertEq(wview.wardrobeSetsDoneOf(s1).length, 1);
        assertEq(prize.mockPrizeTickets(aliceId), 1);
    }

    function test_ASendOffSendsBorrowedCopiesBackToTheirLoan() public {
        uint256 id = _lendFree(1, aliceId, false);
        give(alice, CAP, 1);
        equip(alice, s1, PET, PUP);
        equip(alice, s1, HEAD, CAP);
        vm.prank(diamond);
        assertEq(wardrobe.wardrobeReleaseAll(s1, alice), 1, "only her own cap moved");
        assertEq(bal(alice, lid(CAP)), 1);
        assertEq(bal(alice, lid(PUP)), 0);
        assertEq(wview.wardrobeLoan(id).worn, 0);
        assertEq(bal(loanEscrow, lid(PUP)), 1);
    }

    function test_ALoanStopsCountingAtItsExpiryWithNoTransaction() public {
        uint256 id = _lendFree(1, aliceId, false);
        equip(alice, s1, PET, PUP);
        vm.warp(week - 1);
        assertEq(wornOf(s1)[PET], PUP);
        vm.warp(week);
        assertEq(wornOf(s1)[PET], 0, "expired: it reads empty");
        (, uint256 borrowed) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(borrowed, 0);
        (, uint256 shine) = bonus(s1);
        assertEq(shine, 0);
        assertFalse(wview.wardrobeLoan(id).live);
        // nothing to put on any more, and the lender takes it back, pulled off her Sendling
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHeld.selector, lid(PUP)));
        wardrobe.wardrobeEquip(s1, PET, lid(PUP));
        assertEq(wview.wardrobeLoadoutOf(s1).booked[PET], lid(PUP), "still booked until it ends");
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeUnequipped(s1, PET, uint16(1) << PET, lid(PUP), address(0), id);
        vm.prank(bob);
        lend.wardrobeReclaim(id);
        assertEq(wview.wardrobeLoadoutOf(s1).booked[PET], 0);
        assertEq(bal(bob, lid(PUP)), 3);
    }

    function test_LendingEarnsTheLenderSendPower() public {
        uint256 before = points(bobId);
        _lendFree(1, aliceId, false);
        assertGt(points(bobId), before);
    }

    // ------------------------------------------------------------------
    // the terms
    // ------------------------------------------------------------------

    function test_LendingRefusesBadTerms() public {
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 99));
        lend.wardrobeLend(99, 1, aliceId, week, false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 0, 10));
        lend.wardrobeLend(PUP, 0, aliceId, week, false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 11, 10));
        lend.wardrobeLend(PUP, 11, aliceId, week, false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchAccount.selector, 99));
        lend.wardrobeLend(PUP, 1, 99, week, false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchAccount.selector, 0));
        lend.wardrobeLend(PUP, 1, 0, week, false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSelfLoan.selector, bobId));
        lend.wardrobeLend(PUP, 1, bobId, week, false, 0);
        uint256 earliest = block.timestamp + 1 hours;
        uint256 latest = block.timestamp + 90 days;
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadExpiry.selector, earliest - 1, earliest, latest));
        lend.wardrobeLend(PUP, 1, aliceId, uint64(earliest - 1), false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadExpiry.selector, latest + 1, earliest, latest));
        lend.wardrobeLend(PUP, 1, aliceId, uint64(latest + 1), false, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadRent.selector, 1_000_000_001 * E18, 1_000_000_000 * E18));
        lend.wardrobeLend(PUP, 1, aliceId, week, false, 1_000_000_001 * E18);
        vm.expectRevert(WardrobeRentNeedsFixedTerm.selector);
        lend.wardrobeLend(PUP, 1, aliceId, week, true, 1);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, lid(PUP), 3, 4));
        lend.wardrobeLend(PUP, 4, aliceId, week, false, 0);
        vm.stopPrank();
        // the edges are fine
        vm.prank(bob);
        lend.wardrobeLend(PUP, 1, aliceId, uint64(earliest), false, 0);
        takeFree(aliceId, lastLoan());
        vm.prank(bob);
        lend.wardrobeLend(PUP, 1, aliceId, uint64(latest), false, 0);
        takeFree(aliceId, lastLoan());
    }

    function test_LendingIsTheWalletsOwnCall() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        lend.wardrobeLend(PUP, 1, aliceId, week, false, 0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeLendFacet.wardrobeLend.selector));
        relay.rhRelay(bobId, abi.encodeCall(WardrobeLendFacet.wardrobeLend, (PUP, 1, aliceId, week, false, 0)));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeLendFacet.wardrobeAcceptLoan.selector));
        relay.rhRelay(aliceId, abi.encodeCall(WardrobeLendFacet.wardrobeAcceptLoan, (1, 0)));
        t.wtSetReadOnly(bobId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(block.timestamp + 1 days)));
        lend.wardrobeLend(PUP, 1, aliceId, week, false, 0);
    }

    function test_ALedgerOperatorCannotLendSomeoneElsesCopies() public {
        // Bob makes Carol an ERC-6909 operator of all his tokens: the wardrobe never reads that approval
        vm.prank(bob);
        ledger.setOperator(carol, true);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, lid(PUP), 0, 1));
        lend.wardrobeLend(PUP, 1, aliceId, week, false, 0);
        assertEq(bal(bob, lid(PUP)), 3);
    }

    function test_TheListsAreCapped() public {
        give(bob, PUP, 47); // 50 in all: Robo Pup's whole supply
        // a borrower takes at most 16 live loans: the 17th waits as an offer she can't take yet
        for (uint256 i; i < 16; ++i) _lendFree(1, aliceId, false);
        uint256 extra = _offerFree(1, aliceId, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeTooManyLoans.selector, aliceId, 16));
        lend.wardrobeTakeFreeLoan(extra);
        // she clears one by giving it back, and takes the waiting one
        vm.prank(alice);
        lend.wardrobeReturn(1);
        takeFree(aliceId, extra);
        // a lender has at most 32 out
        for (uint256 i; i < 16; ++i) _lendFree(1, carolId, false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeTooManyLoans.selector, bobId, 32));
        lend.wardrobeLend(PUP, 1, erinId, week, false, 0);
        (WardrobeLoanView[] memory borrowed,) = wview.wardrobeLoansOf(aliceId);
        assertEq(borrowed.length, 16);
        (, WardrobeLoanView[] memory out) = wview.wardrobeLoansOf(bobId);
        assertEq(out.length, 32);
        (uint256 owned, uint256 b) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(owned, 0);
        assertEq(b, 16);
    }

    /// @dev S15: a free loan is an offer until its borrower takes it, so nobody fills another Send ID's sixteen live
    ///      loans unasked (before the fix a free loan went live inside wardrobeLend, and sixteen of them from a
    ///      griefer blocked every real loan to the victim).
    function test_S15_UnaskedFreeLoansNeverFillTheBorrowersList() public {
        give(bob, PUP, 47);
        for (uint256 i; i < 20; ++i) _offerFree(1, aliceId, false); // twenty unasked
        (WardrobeLoanView[] memory borrowed,) = wview.wardrobeLoansOf(aliceId);
        assertEq(borrowed.length, 0, "an offer is not on her list");
        (, uint256 b) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(b, 0, "nor does it count");
        assertEq(wview.wardrobeLoan(1).state, LibWardrobe.LOAN_OFFERED);
        // a real loan from a friend still goes through
        give(carol, CAP, 1);
        vm.prank(carol);
        uint256 real = lend.wardrobeLend(CAP, 1, aliceId, week, false, 0);
        takeFree(aliceId, real);
        assertEq(wview.wardrobeLoan(real).state, LibWardrobe.LOAN_LIVE);
        // she turns an unasked one down (it goes back to the lender), and a rented loan is never taken as free
        vm.prank(alice);
        lend.wardrobeReturn(1);
        assertEq(wview.wardrobeLoan(1).state, LibWardrobe.LOAN_ENDED);
        vm.prank(bob);
        uint256 rented = lend.wardrobeLend(PUP, 1, aliceId, week, false, 1_000 * E18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanNotFree.selector, rented));
        lend.wardrobeTakeFreeLoan(rented);
        // only its borrower takes it, by her wallet or relayed
        uint256 toCarol = _offerFree(1, carolId, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotBorrower.selector, toCarol, aliceId));
        lend.wardrobeTakeFreeLoan(toCarol);
        vm.prank(operator);
        relay.rhRelay(carolId, abi.encodeCall(WardrobeLendFacet.wardrobeTakeFreeLoan, (toCarol)));
        assertEq(wview.wardrobeLoan(toCarol).state, LibWardrobe.LOAN_LIVE);
    }

    // ------------------------------------------------------------------
    // a rented loan
    // ------------------------------------------------------------------

    function test_ARentedLoanCountsOnceTheBorrowerPaysTheLender() public {
        vm.prank(bob);
        uint256 id = lend.wardrobeLend(PUP, 1, aliceId, week, false, 5_000 * E18);
        assertEq(wview.wardrobeLoan(id).state, LibWardrobe.LOAN_OFFERED);
        assertFalse(wview.wardrobeLoan(id).live);
        (, uint256 b) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(b, 0, "an offer doesn't count");
        (WardrobeLoanView[] memory borrowed,) = wview.wardrobeLoansOf(aliceId);
        assertEq(borrowed.length, 0);
        giveSend(alice, 10_000 * E18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeRentAbove.selector, id, 5_000 * E18, 4_999 * E18));
        lend.wardrobeAcceptLoan(id, 4_999 * E18);
        giveSend(carol, 10_000 * E18);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotBorrower.selector, id, carolId));
        lend.wardrobeAcceptLoan(id, 5_000 * E18);
        uint256 before = points(bobId);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLoanAccepted(id, aliceId, 5_000 * E18);
        vm.prank(alice);
        lend.wardrobeAcceptLoan(id, 5_000 * E18);
        assertEq(bal(bob, 2), 5_000 * E18, "the rent goes to the lender's wallet");
        assertEq(bal(alice, 2), 5_000 * E18);
        assertGt(points(bobId), before, "the lender earns when it goes live");
        assertTrue(wview.wardrobeLoan(id).live);
        (, b) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(b, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanNotOffered.selector, id));
        lend.wardrobeAcceptLoan(id, 5_000 * E18);
        // a rented loan is never revocable: the lender waits out the term she paid for
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanRunning.selector, id, week));
        lend.wardrobeReclaim(id);
    }

    function test_AnOfferCanNotBeTakenOnceExpired() public {
        vm.prank(bob);
        uint256 id = lend.wardrobeLend(PUP, 1, aliceId, uint64(block.timestamp + 1 hours), false, 1_000 * E18);
        giveSend(alice, 1_000 * E18);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanExpired.selector, id, block.timestamp));
        lend.wardrobeAcceptLoan(id, 1_000 * E18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchLoan.selector, 2));
        lend.wardrobeAcceptLoan(2, 1_000 * E18);
    }

    // ------------------------------------------------------------------
    // ending
    // ------------------------------------------------------------------

    function test_TheBorrowerReturnsAtAnyTime() public {
        uint256 id = _lendFree(2, aliceId, false);
        equip(alice, s1, PET, PUP);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotBorrower.selector, id, bobId));
        lend.wardrobeReturn(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLoanEnded(id, aliceId, LibWardrobe.END_RETURNED);
        vm.prank(alice);
        lend.wardrobeReturn(id);
        assertEq(bal(bob, lid(PUP)), 3);
        assertEq(bal(loanEscrow, lid(PUP)), 0);
        assertEq(wview.wardrobeLentOf(PUP), 0);
        assertEq(wornOf(s1)[PET], 0);
        assertEq(wview.wardrobeLoan(id).state, LibWardrobe.LOAN_ENDED);
        (WardrobeLoanView[] memory borrowed,) = wview.wardrobeLoansOf(aliceId);
        assertEq(borrowed.length, 0);
        (, WardrobeLoanView[] memory out) = wview.wardrobeLoansOf(bobId);
        assertEq(out.length, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanOver.selector, id));
        lend.wardrobeReturn(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanOver.selector, id));
        lend.wardrobeReclaim(id);
    }

    function test_TheBorrowerMayTurnDownAnOffer() public {
        vm.prank(bob);
        uint256 id = lend.wardrobeLend(PUP, 1, aliceId, week, false, 1_000 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLoanEnded(id, aliceId, LibWardrobe.END_DECLINED);
        vm.prank(alice);
        lend.wardrobeReturn(id);
        assertEq(bal(bob, lid(PUP)), 3);
    }

    function test_TheLenderReclaimsAnOfferAtAnyTimeAndALiveLoanOnceExpired() public {
        vm.prank(bob);
        uint256 offer = lend.wardrobeLend(PUP, 1, aliceId, week, false, 1_000 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLoanEnded(offer, bobId, LibWardrobe.END_CANCELLED);
        vm.prank(bob);
        lend.wardrobeReclaim(offer);
        uint256 id = _lendFree(1, aliceId, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotLender.selector, id, aliceId));
        lend.wardrobeReclaim(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLoanRunning.selector, id, week));
        lend.wardrobeReclaim(id);
        vm.warp(week);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLoanEnded(id, bobId, LibWardrobe.END_RECLAIMED);
        vm.prank(bob);
        lend.wardrobeReclaim(id);
        assertEq(bal(bob, lid(PUP)), 3);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchLoan.selector, 0));
        lend.wardrobeReclaim(0);
    }

    function test_AReadOnlySendIdStillEndsItsLoans() public {
        uint256 a = _lendFree(1, aliceId, false);
        uint256 b = _lendFree(1, aliceId, true);
        t.wtSetReadOnly(aliceId, uint64(block.timestamp + 30 days));
        t.wtSetReadOnly(bobId, uint64(block.timestamp + 30 days));
        vm.prank(alice);
        lend.wardrobeReturn(a);
        vm.prank(bob);
        lend.wardrobeReclaim(b);
        assertEq(bal(bob, lid(PUP)), 3);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchLoan.selector, 3));
        wview.wardrobeLoan(3);
    }

    function test_ARevocableLoanIsReclaimedAtAnyTime() public {
        uint256 id = _lendFree(1, aliceId, true);
        equip(alice, s1, PET, PUP);
        vm.prank(bob);
        lend.wardrobeReclaim(id);
        assertEq(wornOf(s1)[PET], 0);
        assertEq(bal(bob, lid(PUP)), 3);
    }

    function test_CopiesGoBackToTheWalletTheyCameFrom() public {
        give(alice2, CAP, 1);
        vm.prank(alice2);
        uint256 id = lend.wardrobeLend(CAP, 1, bobId, week, false, 0);
        takeFree(bobId, id);
        assertEq(wview.wardrobeLoan(id).lender, aliceId);
        // her other wallet, or the relay, may take it back once it ends: it lands in alice2
        vm.warp(week);
        relayAs(aliceId, abi.encodeCall(WardrobeLendFacet.wardrobeReclaim, (id)));
        assertEq(bal(alice2, lid(CAP)), 1);
        assertEq(bal(alice, lid(CAP)), 0);
    }

    function test_ReturningAndReclaimingAreRelayableAndOpenWhilePaused() public {
        uint256 a = _lendFree(1, aliceId, false);
        uint256 b = _lendFree(1, carolId, true);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        relayAs(aliceId, abi.encodeCall(WardrobeLendFacet.wardrobeReturn, (a)));
        vm.prank(bob);
        lend.wardrobeReclaim(b);
        assertEq(bal(bob, lid(PUP)), 3);
        // lending and taking a loan wait for the unpause
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE);
        vm.prank(bob);
        vm.expectRevert(paused);
        lend.wardrobeLend(PUP, 1, aliceId, week, false, 0);
        vm.prank(alice);
        vm.expectRevert(paused);
        lend.wardrobeAcceptLoan(1, 0);
    }

    // ------------------------------------------------------------------
    // the escrow
    // ------------------------------------------------------------------

    function test_TheOwnerSweepsOnlyStrandedCopiesNeverLentOrWornOnes() public {
        _lendFree(2, aliceId, false);
        equip(alice, s1, PET, PUP); // one of them worn: still the loan's
        vm.expectRevert(abi.encodeWithSelector(WardrobeNothingStranded.selector, lid(PUP)));
        wadmin.wardrobeAdminSweepStranded(lid(PUP), owner);
        // a copy sent to the loan escrow by a plain ledger transfer is stranded
        vm.prank(bob);
        ledger.transfer(loanEscrow, lid(PUP), 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSweepStranded(lid(PUP), stranger);
        vm.expectRevert(WardrobeZeroAddress.selector);
        wadmin.wardrobeAdminSweepStranded(lid(PUP), address(0));
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeStrandedSwept(lid(PUP), bob, 1, true);
        assertEq(wadmin.wardrobeAdminSweepStranded(lid(PUP), bob), 1);
        assertEq(bal(loanEscrow, lid(PUP)), 2, "the loan's copies stay");
        assertEq(wornOf(s1)[PET], PUP);
        (, uint256 b) = wview.wardrobeHeldOf(aliceId, PUP);
        assertEq(b, 1);
    }

    function test_TheWornAndLoanEscrowsAreKeptApart() public {
        assertTrue(escrow != loanEscrow);
        give(alice, PUP, 1);
        _lendFree(1, carolId, false);
        equip(alice, s1, PET, PUP); // her own: the worn escrow
        WardrobeEscrowBooks memory b = wview.wardrobeEscrowBooks(lid(PUP));
        assertEq(b.wornBooked, 1);
        assertEq(b.wornBalance, 1);
        assertEq(b.lent, 1);
        assertEq(b.loanBalance, 1);
        assertEq(b.loanEscrow, loanEscrow);
    }
}
