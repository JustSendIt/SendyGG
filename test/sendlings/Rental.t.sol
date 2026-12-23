// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import {RentalFixture} from "./RentalFixture.sol";
import {MockSendlingFacet, MockSendlingSelectors, MockWardrobeFacet} from "./MockSendlings.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IERC6909} from "../../contracts/interfaces/IERC6909.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly, RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {ISendlingView, ISendlingHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalInit} from "../../contracts/sendlings/init/RentalInit.sol";
import "../../contracts/sendlings/libraries/LibRental.sol";

/// @dev Borrow a Buddy: every function, every revert, every owner lever's bound, a pause test, the relay, and the
///      lessons of the upstream rental's findings (inventory-markets.md 7.6) as checks.
contract RentalTest is RentalFixture {
    function setUp() public {
        setUpRental();
    }

    function _removeSendlings() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, MockSendlingSelectors.module());
        cutIn(cuts, address(0), "");
    }

    function _same(RentalTerms memory a, RentalTerms memory b) internal pure returns (bool) {
        return keccak256(abi.encode(a)) == keccak256(abi.encode(b));
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaultsAndRunsOnce() public {
        RentalConfigView memory c = rview.rentalConfig();
        assertEq(c.maxLive, 3);
        assertEq(c.maxLiveCap, 25);
        assertEq(c.grace, 1 days);
        assertEq(c.minPeriod, 1 hours);
        assertEq(c.maxPeriod, 30 days);
        assertEq(c.escrow, esc());
        assertTrue(c.sendlingsLive);
        RentalInit again = new RentalInit();
        vm.expectRevert(RentalAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RentalInit.initRental, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRental();
    }

    // ------------------------------------------------------------------
    // listing
    // ------------------------------------------------------------------

    function test_ListEscrowsTheSendlingAndKeepsTheTerms() public {
        RentalTerms memory t = terms();
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalListed(1, buddy, A, alice, t, 0);
        uint256 id = list(t);
        assertEq(id, 1);
        assertEq(bal(esc(), buddy), 1, "in the rental escrow");
        assertEq(bal(alice, buddy), 0);
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.status, RENTAL_OPEN);
        assertEq(v.sendlingId, buddy);
        assertEq(v.lister, A);
        assertEq(v.holder, alice);
        assertEq(v.renter, 0);
        assertEq(v.listedAt, block.timestamp);
        assertTrue(_same(v.terms, t), "the terms read back");
        assertEq(rview.rentalOfSendling(buddy), id);
        assertEq(rview.rentalActiveCount(), 1);
        assertEq(rview.rentalCount(), 1);
        // a listed Sendling can't be moved by its old holder
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, buddy, 0, 1));
        ledger.transfer(bob, buddy, 1);
    }

    function test_ListEarnsSendPowerOncePerSendling() public {
        uint256 id = list(terms());
        assertEq(spPower(A), 15, "game.rental.list");
        vm.prank(alice);
        rental.rentalCancel(id);
        list(terms());
        assertEq(spPower(A), 15, "the same Sendling pays once");
    }

    function test_ListRefusesWhatIsNotTheCallersSendling() public {
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 5);
        mintTo(alice, hero, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotASendling.selector, hero));
        rental.rentalList(hero, terms());
        uint256 otherDrop = LibLedger.makeId(LibLedger.KIND_DROP, (3 << 64) | 1);
        mintTo(alice, otherDrop, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotASendling.selector, otherDrop));
        rental.rentalList(otherDrop, terms());
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNotHolder.selector, buddy, bob));
        rental.rentalList(buddy, terms());
        uint256 stray = sl.mockSendlingMint(stranger, 3);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        rental.rentalList(stray, terms());
    }

    function test_ListRefusesAReadOnlyAccount() public {
        uint64 until = uint64(block.timestamp + 1 days);
        sl.mockSendlingSetReadOnly(A, until);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, A, until));
        rental.rentalList(buddy, terms());
    }

    function test_ListChecksEveryTerm() public {
        RentalTerms memory t = terms();
        t.period = 1 hours - 1;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalBadPeriod.selector, 1 hours - 1, 1 hours, 30 days));
        rental.rentalList(buddy, t);
        t.period = 30 days + 1;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalBadPeriod.selector, 30 days + 1, 1 hours, 30 days));
        rental.rentalList(buddy, t);

        t = terms();
        t.split = [uint8(60), 30, 11];
        vm.prank(alice);
        vm.expectRevert(RentalBadSplit.selector);
        rental.rentalList(buddy, t);
        t.split = [uint8(60), 30, 10];
        t.partner = 0;
        vm.prank(alice);
        vm.expectRevert(RentalBadSplit.selector);
        rental.rentalList(buddy, t);

        t = terms();
        t.partner = 999;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 999));
        rental.rentalList(buddy, t);
        t = terms();
        t.payout = 998;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 998));
        rental.rentalList(buddy, t);

        t = terms();
        t.upfront = LibRental.MAX_UPFRONT + 1;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalUpfrontTooHigh.selector, LibRental.MAX_UPFRONT + 1, LibRental.MAX_UPFRONT));
        rental.rentalList(buddy, t);

        t = terms();
        t.reservedFor = B;
        t.reservedSquad = 5;
        vm.prank(alice);
        vm.expectRevert(RentalBadReservation.selector);
        rental.rentalList(buddy, t);
        t.reservedSquad = 0;
        t.reservedFor = A;
        vm.prank(alice);
        vm.expectRevert(RentalBadReservation.selector);
        rental.rentalList(buddy, t);
        t.reservedFor = 997;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 997));
        rental.rentalList(buddy, t);
        t.reservedFor = 0;
        t.reservedSquad = 77; // no such squad
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalSquadUnreadable.selector, 77));
        rental.rentalList(buddy, t);
    }

    function test_ListTakesZeroUpfrontAndNoPartner() public {
        RentalTerms memory t = terms();
        t.upfront = 0;
        t.partner = 0;
        t.payout = 0;
        t.split = [uint8(50), 50, 0];
        uint256 id = list(t);
        uint256 before = bal(bob, SEND);
        take(bob, id, t);
        assertEq(bal(bob, SEND), before, "nothing paid upfront");
        credit(buddy, 100 ether);
        uint256 a0 = bal(alice, SEND);
        vm.prank(bob);
        rental.rentalClaim(id);
        assertEq(bal(alice, SEND) - a0, 50 ether, "payout 0 = the lister's own wallet");
    }

    /// @dev S16: a Sendling wearing a borrowed copy isn't listed (the loan could be pulled off the rented
    ///      Sendling mid-rental). Before the fix it listed.
    function test_S16_ASendlingWearingABorrowedCopyIsNotListed() public {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new MockWardrobeFacet()), IDiamond.FacetCutAction.Add, MockSendlingSelectors.wardrobe());
        cutIn(cuts, address(0), "");
        MockWardrobeFacet w = MockWardrobeFacet(diamond);
        w.mockWardrobeWear(buddy, 1, 777);
        w.mockWardrobeWearBorrowed(buddy, 2, 778);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalWearsBorrowed.selector, buddy, 1));
        rental.rentalList(buddy, terms());
        w.mockWardrobeWear(buddy, 2, 0); // took the borrowed copy off
        uint256 id = list(terms());
        assertEq(rview.rentalGet(id).status, RENTAL_OPEN);
    }

    function test_ListNeedsAnAdoptedSendling() public {
        sl.mockSendlingSetAdoption(buddy, 1); // a sealed Toy Box
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotAdopted.selector, buddy));
        rental.rentalList(buddy, terms());
        sl.mockSendlingSetAdoption(buddy, 2); // an answer that is no bool
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalAdoptionUnreadable.selector, buddy));
        rental.rentalList(buddy, terms());
        // the view gone (the hooks still there): unreadable, refused
        sl.mockSendlingSetAdoption(buddy, 0);
        bytes4[] memory adopted = new bytes4[](1);
        adopted[0] = ISendlingView.sendlingAdoptedOf.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, adopted);
        cutIn(cuts, address(0), "");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalAdoptionUnreadable.selector, buddy));
        rental.rentalList(buddy, terms());
        assertEq(bal(alice, buddy), 1, "it stays with its holder");
    }

    /// @dev A player's own top-up is Fuel (the stake) but not Fuel earned (ISendlings), so a rental never shares
    ///      it out as income.
    function test_ATopUpDuringTheRentalIsNotShared() public {
        uint256 id = running();
        vm.prank(bob);
        sl.mockSendlingTopUp(buddy, 500 ether);
        credit(buddy, 100 ether);
        vm.prank(bob);
        assertEq(rental.rentalClaim(id), 100 ether, "only the module credit");
        assertEq(fuelOf(buddy), 500 ether, "the top-up stays in the Sendling");
    }

    function test_ListNeedsTheSendlingsModule() public {
        _removeSendlings();
        vm.prank(alice);
        vm.expectRevert(RentalNoSendlingModule.selector);
        rental.rentalList(buddy, terms());
        assertFalse(rview.rentalConfig().sendlingsLive);
    }

    // ------------------------------------------------------------------
    // cancelling
    // ------------------------------------------------------------------

    function test_CancelGivesTheSendlingBack() public {
        uint256 id = list(terms());
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalCancelled(id, A, false);
        vm.prank(alice2); // any wallet of the lister's Send ID
        rental.rentalCancel(id);
        assertEq(bal(alice, buddy), 1, "back to the wallet it came from");
        assertEq(bal(esc(), buddy), 0);
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.status, RENTAL_CANCELLED);
        assertEq(v.endedAt, block.timestamp);
        assertEq(rview.rentalOfSendling(buddy), 0);
        assertEq(rview.rentalActiveCount(), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotOpen.selector, id));
        rental.rentalCancel(id);
    }

    function test_CancelIsTheListersAlone() public {
        uint256 id = list(terms());
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNotLister.selector, id, B));
        rental.rentalCancel(id);
        vm.expectRevert(abi.encodeWithSelector(RentalNoSuchRental.selector, 9));
        rental.rentalCancel(9);
        take(bob, id, terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotOpen.selector, id));
        rental.rentalCancel(id);
    }

    // ------------------------------------------------------------------
    // taking
    // ------------------------------------------------------------------

    function test_TakePaysTheListerAndLendsThePlay() public {
        uint256 id = list(terms());
        credit(buddy, 500 ether); // before the rental: the lister's alone
        uint256 aliceBefore = bal(alice, SEND);
        uint256 bobBefore = bal(bob, SEND);
        uint64 until = uint64(block.timestamp) + PERIOD;
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalTaken(id, buddy, B, UPFRONT, until, 500 ether);
        take(bob, id, terms());
        assertEq(bal(alice, SEND) - aliceBefore, UPFRONT, "the upfront goes straight to the lister: no fee");
        assertEq(bobBefore - bal(bob, SEND), UPFRONT);
        (uint256 renter, uint64 u) = renterOf(buddy);
        assertEq(renter, B);
        assertEq(u, until);
        assertEq(sl.sendlingPlayerOf(buddy), B, "bob plays it");
        assertEq(bal(esc(), buddy), 1, "the ownership never moves to the renter");
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.status, RENTAL_RUNNING);
        assertEq(v.renter, B);
        assertEq(v.startedAt, block.timestamp);
        assertEq(v.until, until);
        assertEq(v.endableBy, until + 1 days);
        assertEq(v.fuelStart, 500 ether);
        assertEq(v.fuelSettled, 500 ether);
        assertEq(rview.rentalLiveOf(B), 1);
        assertEq(spPower(B), 20, "game.rental.take");
        RentalConfigView memory c = rview.rentalConfig();
        assertEq(c.taken, 1);
        assertEq(c.upfrontPaid, UPFRONT);
    }

    function test_TakeRestatesEveryTerm() public {
        uint256 id = list(terms());
        RentalTerms[8] memory bad;
        for (uint256 i; i < 8; ++i) bad[i] = terms();
        bad[0].upfront = UPFRONT - 1;
        bad[1].period = PERIOD + 1;
        bad[2].split = [uint8(59), 31, 10];
        bad[3].partner = D;
        bad[4].payout = C;
        bad[5].reservedFor = B;
        bad[6].reservedSquad = 1;
        bad[7].autoRelist = true;
        for (uint256 i; i < 8; ++i) {
            vm.prank(bob);
            vm.expectRevert(abi.encodeWithSelector(RentalTermsChanged.selector, id));
            rental.rentalTake(id, bad[i]);
        }
        take(bob, id, terms());
    }

    function test_TakeRefusesTheListerAndAnyoneOutsideTheReservation() public {
        uint256 id = list(terms());
        vm.prank(alice2);
        vm.expectRevert(abi.encodeWithSelector(RentalOwnListing.selector, id));
        rental.rentalTake(id, terms());
        vm.prank(alice);
        rental.rentalCancel(id);

        RentalTerms memory t = terms();
        t.reservedFor = F;
        id = list(t);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalReserved.selector, id, B));
        rental.rentalTake(id, t);
        take(frank, id, t);
        assertEq(rview.rentalGet(id).renter, F);
    }

    function test_TakeReservedForASquadNeedsAVerifiedMember() public {
        squads.mockSquadSet(5, 0, false, false);
        RentalTerms memory t = terms();
        t.reservedSquad = 5;
        uint256 id = list(t);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalReserved.selector, id, B));
        rental.rentalTake(id, t);
        squads.mockSquadSet(5, B, true, false); // a paused membership
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalReserved.selector, id, B));
        rental.rentalTake(id, t);
        squads.mockSquadSet(5, B, true, true);
        take(bob, id, t);
        assertEq(rview.rentalGet(id).status, RENTAL_RUNNING);
    }

    /// @dev S19: the squad's stored "verified" bit stays set after a member sold what the gate needs; the
    ///      reservation asks the gate as it reads now. Before the fix Bob took it with the stale bit.
    function test_S19_ASquadReservationAsksTheGateNowNotAStoredBit() public {
        squads.mockSquadSet(5, B, true, true);
        squads.mockSquadFailGate(5, B, true); // still "verified", but no longer holds what the gate needs
        RentalTerms memory t = terms();
        t.reservedSquad = 5;
        uint256 id = list(t);
        (bool can,) = rview.rentalCanTake(id, B);
        assertFalse(can, "the view asks the gate now too");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalReserved.selector, id, B));
        rental.rentalTake(id, t);
        squads.mockSquadFailGate(5, B, false);
        take(bob, id, t);
        assertEq(rview.rentalGet(id).renter, B);
    }

    function test_TakeRefusesAReservationThatCantBeRead() public {
        squads.mockSquadSet(5, 0, false, false);
        RentalTerms memory t = terms();
        t.reservedSquad = 5;
        uint256 id = list(t);
        // the squads module goes away
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, MockSendlingSelectors.squads());
        cutIn(cuts, address(0), "");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalSquadUnreadable.selector, 5));
        rental.rentalTake(id, t);
    }

    function test_TakeKeepsTheOwnersCap() public {
        radmin.rentalSetConfig(1, 1 days);
        uint256 id = running();
        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy2, terms());
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalTooMany.selector, B, 1));
        rental.rentalTake(id2, terms());
        vm.prank(bob);
        rental.rentalEnd(id);
        take(bob, id2, terms());
        assertEq(rview.rentalLiveOf(B), 1);
    }

    function test_TakeRefusesWhatIsNotOpen() public {
        uint256 id = running();
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(RentalNotOpen.selector, id));
        rental.rentalTake(id, terms());
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(RentalNoSuchRental.selector, 5));
        rental.rentalTake(5, terms());
    }

    function test_TakeNeedsTheSendlingsModuleAndTheUpfront() public {
        uint256 id = list(terms());
        vm.prank(dave); // no SEND
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, dave, SEND, 0, UPFRONT));
        rental.rentalTake(id, terms());
        uint64 until = uint64(block.timestamp + 1 days);
        sl.mockSendlingSetReadOnly(B, until);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, B, until));
        rental.rentalTake(id, terms());
        sl.mockSendlingSetReadOnly(B, 0);
        _removeSendlings();
        vm.prank(bob);
        vm.expectRevert(RentalNoSendlingModule.selector);
        rental.rentalTake(id, terms());
    }

    // ------------------------------------------------------------------
    // claiming: only what the rental earned (upstream M-3)
    // ------------------------------------------------------------------

    function test_ClaimSplitsOnlyWhatTheRentalEarned() public {
        credit(buddy, 1_000 ether); // before it was listed: the lister's
        uint256 id = list(terms());
        credit(buddy, 70 ether); // listed, not yet taken: still before the rental
        take(bob, id, terms());
        credit(buddy, 1_000 ether); // during the rental
        uint256 d0 = bal(dave, SEND);
        uint256 b0 = bal(bob, SEND);
        uint256 c0 = bal(carol, SEND);
        (uint256 pe, uint256 pl, uint256 pr, uint256 pp) = rview.rentalPending(id);
        assertEq(pe, 1_000 ether);
        assertEq(pl, 600 ether);
        assertEq(pr, 300 ether);
        assertEq(pp, 100 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalClaimed(id, 1_000 ether, 600 ether, 300 ether, 100 ether);
        vm.prank(carol);
        assertEq(rental.rentalClaim(id), 1_000 ether);
        assertEq(bal(dave, SEND) - d0, 600 ether, "the lister's share to the payout Send ID");
        assertEq(bal(bob, SEND) - b0, 300 ether, "the renter's");
        assertEq(bal(carol, SEND) - c0, 100 ether, "the partner's");
        assertEq(fuelOf(buddy), 1_070 ether, "what it earned before the rental stays in it");

        // the next claim pays only what came after, rounding to the lister
        credit(buddy, 10 ether + 1);
        vm.prank(bob);
        assertEq(rental.rentalClaim(id), 10 ether + 1);
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.toLister, 606 ether + 1);
        assertEq(v.toRenter, 303 ether);
        assertEq(v.toPartner, 101 ether);
        assertEq(v.fuelSettled, 2_080 ether + 1);
        vm.prank(dave); // the payout Send ID may claim too; nothing new
        assertEq(rental.rentalClaim(id), 0);
        assertEq(rview.rentalConfig().fuelSplit, 1_010 ether + 1);
    }

    function test_ClaimIsForTheParties() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(RentalNotParty.selector, id, F));
        rental.rentalClaim(id);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        rental.rentalClaim(id);
        vm.prank(alice2);
        assertEq(rental.rentalClaim(id), 100 ether);
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotRunning.selector, open));
        rental.rentalClaim(open);
    }

    function test_ClaimNeedsTheSendlingsModule() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        sl.mockSendlingSetPaused(true);
        vm.prank(bob);
        vm.expectRevert(MockSendlingFacet.MockSendlingPaused.selector);
        rental.rentalClaim(id);
        sl.mockSendlingSetPaused(false);
        _removeSendlings();
        vm.prank(bob);
        vm.expectRevert(RentalNoSendlingModule.selector);
        rental.rentalClaim(id);
    }

    function test_ASendIdWithNoWalletIsOwedAndCollectsLater() public {
        RentalTerms memory t = terms();
        t.partner = E; // an email account with no wallet yet
        uint256 id = list(t);
        take(bob, id, t);
        credit(buddy, 1_000 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalOwed(E, id, 100 ether);
        vm.prank(bob);
        rental.rentalClaim(id);
        assertEq(rview.rentalOwedOf(E), 100 ether);
        assertEq(bal(esc(), SEND), 100 ether, "held in the escrow for it");
        assertEq(rview.rentalConfig().owedTotal, 100 ether);
        // the sweep never takes it
        vm.expectRevert(abi.encodeWithSelector(RentalNothingToSweep.selector, SEND));
        radmin.rentalSweepStranded(SEND, address(this));

        address erinWallet = makeAddr("erinWallet");
        sl.mockSendlingLink(E, erinWallet);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalCollected(E, erinWallet, 100 ether);
        vm.prank(erinWallet);
        assertEq(rental.rentalCollect(), 100 ether);
        assertEq(bal(erinWallet, SEND), 100 ether);
        assertEq(rview.rentalOwedOf(E), 0);
        vm.prank(erinWallet);
        vm.expectRevert(abi.encodeWithSelector(RentalNothingOwed.selector, E));
        rental.rentalCollect();
    }

    function test_APayoutWithNoWalletLeftIsOwed() public {
        uint256 id = running();
        sl.mockSendlingUnlink(D, dave); // dave's Send ID now has no wallet
        credit(buddy, 1_000 ether);
        vm.prank(bob);
        rental.rentalClaim(id);
        assertEq(rview.rentalOwedOf(D), 600 ether);
        assertEq(bal(dave, SEND), 0);
    }

    // ------------------------------------------------------------------
    // ending
    // ------------------------------------------------------------------

    function test_TheRenterEndsAtOnceAndTheSendlingGoesBack() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        uint256 b0 = bal(bob, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalEnded(id, B, true, 0);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(bal(bob, SEND) - b0, 30 ether, "the rest shared out, no upfront back");
        assertEq(bal(alice, buddy), 1, "back to the lister's wallet");
        assertEq(bal(esc(), buddy), 0);
        (uint256 renter,) = renterOf(buddy);
        assertEq(renter, 0, "the play ended");
        assertEq(sl.sendlingPlayerOf(buddy), A);
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.status, RENTAL_ENDED);
        assertEq(v.endedAt, block.timestamp);
        assertEq(rview.rentalLiveOf(B), 0);
        assertEq(rview.rentalOfSendling(buddy), 0);
        assertEq(rview.rentalActiveCount(), 0);
        // Fuel after the end is the lister's again: no rental to split it
        credit(buddy, 50 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNotRunning.selector, id));
        rental.rentalClaim(id);
        assertEq(fuelOf(buddy), 50 ether);
    }

    function test_TheListerEndsOnlyAfterThePeriodAndAnyoneAfterTheGrace() public {
        uint256 id = running();
        uint64 until = uint64(block.timestamp) + PERIOD;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotEndable.selector, id, until, until + 1 days));
        rental.rentalEnd(id);
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(RentalNotEndable.selector, id, until, until + 1 days));
        rental.rentalEnd(id);
        vm.warp(until);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RentalNotEndable.selector, id, until, until + 1 days));
        rental.rentalEnd(id);
        vm.prank(alice2); // the lister's Send ID, any of its wallets
        rental.rentalEnd(id);
        assertEq(rview.rentalGet(id).status, RENTAL_ENDED);

        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy, terms());
        take(frank, id2, terms());
        vm.warp(block.timestamp + PERIOD + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalEnded(id2, 0, true, 0);
        vm.prank(stranger); // no Send ID at all: a keeper
        rental.rentalEnd(id2);
        assertEq(bal(alice, buddy), 1);
    }

    function test_EachRentalSplitsOnlyItsOwnFuel() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        vm.prank(bob);
        rental.rentalEnd(id);
        credit(buddy, 999 ether); // between rentals: the lister's
        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy, terms());
        take(frank, id2, terms());
        credit(buddy, 40 ether);
        uint256 f0 = bal(frank, SEND);
        vm.prank(frank);
        assertEq(rental.rentalClaim(id2), 40 ether);
        assertEq(bal(frank, SEND) - f0, 12 ether);
        assertEq(rview.rentalGet(id).toRenter, 30 ether, "the first rental's books stay as they were");
    }

    function test_AutoRelistListsItAgainOnTheSameTerms() public {
        RentalTerms memory t = terms();
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.warp(rview.rentalGet(id).until); // S7: relisted only after a full period
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalListed(2, buddy, A, alice, t, id);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalEnded(id, B, true, 2);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(bal(esc(), buddy), 1, "it stays in the escrow");
        assertEq(rview.rentalOfSendling(buddy), 2);
        assertEq(rview.rentalGet(id).next, 2);
        RentalView memory v = rview.rentalGet(2);
        assertEq(v.previous, id);
        assertEq(v.status, RENTAL_OPEN);
        assertTrue(_same(v.terms, t));
        take(frank, 2, t);
        assertEq(rview.rentalGet(2).renter, F);
    }

    /// @dev S7: before the fix a renter could end at once and the end relisted it: the renter retook it for ever
    ///      (the lister never got its Sendling back), and an early end put it straight back on the market.
    function test_S7_AnEarlyOrListersEndNeverRelistsAndTheRenterNeverRetakes() public {
        RentalTerms memory t = terms();
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.prank(bob);
        rental.rentalEnd(id); // early: back to Alice, no new listing
        assertEq(rview.rentalGet(id).next, 0, "an early end never relists");
        assertEq(bal(alice, buddy), 1, "the Sendling is back with the lister");

        // a full period then the lister's own end: still no relist
        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy, t);
        take(bob, id2, t);
        vm.warp(rview.rentalGet(id2).until);
        vm.prank(alice);
        rental.rentalEnd(id2);
        assertEq(rview.rentalGet(id2).next, 0, "the lister's own end never relists");

        // a full period ended by the renter relists, and that renter can't take the relisting
        vm.prank(alice);
        uint256 id3 = rental.rentalList(buddy, t);
        take(bob, id3, t);
        vm.warp(rview.rentalGet(id3).until);
        vm.prank(bob);
        rental.rentalEnd(id3);
        uint256 next = rview.rentalGet(id3).next;
        assertGt(next, 0, "relisted after a full period");
        (bool can, uint8 why) = rview.rentalCanTake(next, B);
        assertFalse(can);
        assertEq(why, 9, "the view says why: TAKE_RETAKE");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalRetake.selector, next, B));
        rental.rentalTake(next, t);
        take(frank, next, t);
        assertEq(rview.rentalGet(next).renter, F);
    }

    /// @dev S7: the lister turns auto-relist off while it runs (before the fix it was fixed at listing).
    function test_S7_TheListerTurnsAutoRelistOffWhileItRuns() public {
        RentalTerms memory t = terms();
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNotLister.selector, id, B));
        rental.rentalSetAutoRelist(id, false);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalAutoRelistSet(id, false);
        vm.prank(alice);
        rental.rentalSetAutoRelist(id, false);
        vm.warp(rview.rentalGet(id).until);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(rview.rentalGet(id).next, 0);
        assertEq(bal(alice, buddy), 1);
        // and through the relay (it's a seeded relayable move)
        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy, t);
        relay(A, abi.encodeCall(RentalFacet.rentalSetAutoRelist, (id2, false)));
        assertFalse(rview.rentalGet(id2).terms.autoRelist);
    }

    function test_AutoRelistGivesItBackWhilePaused() public {
        RentalTerms memory t = terms();
        t.autoRelist = true;
        uint256 id = list(t);
        take(bob, id, t);
        vm.warp(rview.rentalGet(id).until);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(bal(alice, buddy), 1, "paused: no new listing, so it goes back");
        assertEq(rview.rentalGet(id).next, 0);
    }

    function test_EndNeverNeedsAMissingSendlingsModule() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        _removeSendlings();
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalEnded(id, B, false, 0);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(bal(alice, buddy), 1, "the Sendling goes back even with the module gone");
    }

    function test_EndRevertsClearlyWhileThePresentModuleRefuses() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        sl.mockSendlingSetPaused(true);
        vm.prank(bob);
        vm.expectRevert(MockSendlingFacet.MockSendlingPaused.selector);
        rental.rentalEnd(id);
        sl.mockSendlingSetPaused(false);
        vm.prank(bob);
        rental.rentalEnd(id);
        assertEq(bal(alice, buddy), 1);
    }

    /// @dev Upstream H-1 (release custody last, after closing stale records): in an end, every Fuel payment and
    ///      the renter's release come before the Sendling's move back, which is the last ledger move.
    function test_EndReleasesCustodyLast() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        vm.recordLogs();
        vm.prank(bob);
        rental.rentalEnd(id);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 transfer = IERC6909.Transfer.selector;
        uint256 lastMove;
        uint256 sendlingMove;
        uint256 claimed;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == transfer) {
                lastMove = i;
                if (uint256(logs[i].topics[3]) == buddy) sendlingMove = i;
            }
            if (logs[i].topics[0] == RentalClaimed.selector) claimed = i;
        }
        assertGt(sendlingMove, 0);
        assertEq(sendlingMove, lastMove, "the Sendling's move is the last ledger move");
        assertLt(claimed, sendlingMove, "the Fuel was shared out before");
        assertEq(rview.rentalGet(id).status, RENTAL_ENDED);
    }

    function test_EndRefusesWhatIsNotRunning() public {
        uint256 id = list(terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotRunning.selector, id));
        rental.rentalEnd(id);
    }

    // ------------------------------------------------------------------
    // extending, by mutual terms
    // ------------------------------------------------------------------

    function test_ExtendByTheListersOfferAndTheRentersAcceptance() public {
        uint256 id = running();
        uint64 until = rview.rentalGet(id).until;
        uint64 offerEnds = uint64(block.timestamp + 2 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalExtendOffered(id, 3 days, 200 ether, offerEnds);
        vm.prank(alice);
        rental.rentalExtendOffer(id, 3 days, 200 ether, offerEnds);
        RentalView memory v = rview.rentalGet(id);
        assertEq(v.extPeriod, 3 days);
        assertEq(v.extPrice, 200 ether);
        assertEq(v.extExpiresAt, offerEnds);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNoExtension.selector, id));
        rental.rentalExtendAccept(id, 3 days, 199 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNoExtension.selector, id));
        rental.rentalExtendAccept(id, 2 days, 200 ether);
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(RentalNotRenter.selector, id, F));
        rental.rentalExtendAccept(id, 3 days, 200 ether);

        uint256 a0 = bal(alice, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalExtended(id, 3 days, 200 ether, until + 3 days);
        vm.prank(bob);
        rental.rentalExtendAccept(id, 3 days, 200 ether);
        assertEq(bal(alice, SEND) - a0, 200 ether, "the price to the lister");
        v = rview.rentalGet(id);
        assertEq(v.until, until + 3 days, "the new end reads back");
        assertEq(v.extPeriod, 0, "the offer is used up");
        (, uint64 u) = renterOf(buddy);
        assertEq(u, until + 3 days, "the Sendlings module was told");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNoExtension.selector, id));
        rental.rentalExtendAccept(id, 3 days, 200 ether);
    }

    function test_ExtendOffersAreBoundedAndExpire() public {
        uint256 id = running();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNotLister.selector, id, B));
        rental.rentalExtendOffer(id, 1 days, 0, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(RentalBadExtension.selector);
        rental.rentalExtendOffer(id, 30 days, 0, uint64(block.timestamp + 1 days)); // a week left + 30 days
        vm.prank(alice);
        vm.expectRevert(RentalBadExtension.selector);
        rental.rentalExtendOffer(id, 1 days, 0, uint64(block.timestamp));
        vm.prank(alice);
        vm.expectRevert(RentalBadExtension.selector);
        rental.rentalExtendOffer(id, 1 days, LibRental.MAX_UPFRONT + 1, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        rental.rentalExtendOffer(id, 1 days, 0, uint64(block.timestamp + 1 hours));
        vm.warp(block.timestamp + 1 hours);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNoExtension.selector, id));
        rental.rentalExtendAccept(id, 1 days, 0);
        // withdrawn
        vm.prank(alice);
        rental.rentalExtendOffer(id, 1 days, 0, uint64(block.timestamp + 1 hours));
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalExtendOffered(id, 0, 0, 0);
        vm.prank(alice);
        rental.rentalExtendOffer(id, 0, 0, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RentalNoExtension.selector, id));
        rental.rentalExtendAccept(id, 1 days, 0);
        // not on an open listing
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotRunning.selector, open));
        rental.rentalExtendOffer(open, 1 days, 0, uint64(block.timestamp + 1 hours));
    }

    // ------------------------------------------------------------------
    // the owner's levers
    // ------------------------------------------------------------------

    function test_SetConfigIsBoundedAndOwnerOnly() public {
        vm.expectRevert(RentalBadConfig.selector);
        radmin.rentalSetConfig(0, 1 days);
        vm.expectRevert(RentalBadConfig.selector);
        radmin.rentalSetConfig(26, 1 days);
        vm.expectRevert(RentalBadConfig.selector);
        radmin.rentalSetConfig(3, 1 hours - 1);
        vm.expectRevert(RentalBadConfig.selector);
        radmin.rentalSetConfig(3, 7 days + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        radmin.rentalSetConfig(5, 2 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalConfigSet(25, 7 days);
        radmin.rentalSetConfig(25, 7 days);
        RentalConfigView memory c = rview.rentalConfig();
        assertEq(c.maxLive, 25);
        assertEq(c.grace, 7 days);
        radmin.rentalSetConfig(1, 1 hours);
        assertEq(rview.rentalConfig().grace, 1 hours);
    }

    /// @dev Upstream M-4: the owner's take-down restores everything the lister's own cancel restores.
    function test_AdminCancelRestoresWhatTheListersCancelDoes() public {
        uint256 id = list(terms());
        vm.prank(alice);
        uint256 id2 = rental.rentalList(buddy2, terms());
        vm.prank(alice);
        rental.rentalCancel(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalCancelled(id2, 0, true);
        radmin.rentalAdminCancel(id2);
        RentalView memory a = rview.rentalGet(id);
        RentalView memory b = rview.rentalGet(id2);
        assertEq(a.status, b.status);
        assertEq(b.status, RENTAL_CANCELLED);
        assertEq(a.endedAt, b.endedAt);
        assertEq(bal(alice, buddy), 1);
        assertEq(bal(alice, buddy2), 1);
        assertEq(rview.rentalOfSendling(buddy), 0);
        assertEq(rview.rentalOfSendling(buddy2), 0);
        assertEq(rview.rentalActiveCount(), 0);
        assertEq(bal(esc(), buddy2), 0);
        // and alice can list it again
        vm.prank(alice);
        rental.rentalList(buddy2, terms());
    }

    function test_AdminCancelNeverTouchesARunningRental() public {
        uint256 id = running();
        vm.expectRevert(abi.encodeWithSelector(RentalNotOpen.selector, id));
        radmin.rentalAdminCancel(id);
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        radmin.rentalAdminCancel(open);
    }

    function test_SweepTakesOnlyStrays() public {
        uint256 id = list(terms());
        vm.expectRevert(abi.encodeWithSelector(RentalNothingToSweep.selector, buddy));
        radmin.rentalSweepStranded(buddy, address(this));
        vm.expectRevert(RentalZeroAddress.selector);
        radmin.rentalSweepStranded(SEND, address(0));
        // a Sendling and SEND sent to the escrow by a plain transfer
        uint256 stray = sl.mockSendlingMint(carol, 9);
        vm.prank(carol);
        ledger.transfer(esc(), stray, 1);
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 5 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit RentalSwept(stray, 1, carol);
        assertEq(radmin.rentalSweepStranded(stray, carol), 1);
        assertEq(radmin.rentalSweepStranded(SEND, bob), 5 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        radmin.rentalSweepStranded(SEND, alice);
        assertEq(bal(esc(), buddy), 1, "the listed one stays");
        id;
    }

    // ------------------------------------------------------------------
    // pause: new business stops; cancelling, claiming, ending and collecting never do
    // ------------------------------------------------------------------

    function test_PauseStopsNewBusinessOnly() public {
        uint256 id = running();
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        RentalTerms memory t = terms();
        t.partner = E;
        admin.adminSetPaused(MODULE, true);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        rental.rentalList(buddy, terms());
        vm.prank(frank);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        rental.rentalTake(open, terms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        rental.rentalExtendOffer(id, 1 days, 0, uint64(block.timestamp + 1 hours));

        credit(buddy, 100 ether);
        vm.prank(bob);
        assertEq(rental.rentalClaim(id), 100 ether, "claims work");
        vm.prank(alice);
        rental.rentalExtendOffer(id, 0, 0, 0); // withdrawing works
        vm.prank(alice);
        rental.rentalCancel(open); // cancels work
        vm.prank(bob);
        rental.rentalEnd(id); // ends work
        assertEq(bal(alice, buddy), 1);
        assertEq(bal(alice, buddy2), 1);

        admin.adminSetPaused(MODULE, false);
        vm.prank(alice);
        uint256 id3 = rental.rentalList(buddy, t);
        take(bob, id3, t);
        vm.prank(alice);
        rental.rentalExtendOffer(id3, 1 days, 0, uint64(block.timestamp + 1 hours));
        credit(buddy, 100 ether);
        vm.prank(bob);
        rental.rentalClaim(id3);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        rental.rentalExtendAccept(id3, 1 days, 0);
        address erinWallet = makeAddr("erinWallet");
        sl.mockSendlingLink(E, erinWallet);
        vm.prank(erinWallet);
        assertEq(rental.rentalCollect(), 10 ether, "collecting works");
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    function test_TheRelayPlaysOnlyTheSeededMoves() public {
        uint256 id = running();
        credit(buddy, 100 ether);
        uint256 b0 = bal(bob, SEND);
        relay(B, abi.encodeCall(RentalFacet.rentalClaim, (id)));
        assertEq(bal(bob, SEND) - b0, 30 ether, "a relayed claim pays the renter's wallet");
        relay(A, abi.encodeCall(RentalFacet.rentalExtendOffer, (id, 1 days, 0, uint64(block.timestamp + 1 hours))));
        assertEq(rview.rentalGet(id).extPeriod, 1 days);
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        relay(A, abi.encodeCall(RentalFacet.rentalCancel, (open)));
        assertEq(bal(alice, buddy2), 1);
        // the relay can't claim as an outsider
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RentalNotParty.selector, id, F));
        acc.rhRelay(F, abi.encodeCall(RentalFacet.rentalClaim, (id)));
    }

    function test_TheRelayNeverMovesMoneyOrCallsTheHooks() public {
        uint256 id = list(terms());
        bytes[] memory calls = new bytes[](8);
        calls[0] = abi.encodeCall(RentalFacet.rentalList, (buddy2, terms()));
        calls[1] = abi.encodeCall(RentalFacet.rentalTake, (id, terms()));
        calls[2] = abi.encodeCall(RentalFacet.rentalEnd, (id));
        calls[3] = abi.encodeCall(RentalFacet.rentalExtendAccept, (id, 1 days, 0));
        calls[4] = abi.encodeCall(RentalFacet.rentalCollect, ());
        // the Sendlings hooks the module calls (diamond only)
        calls[5] = abi.encodeCall(ISendlingHooks.sendlingSetRenter, (buddy, B, uint64(block.timestamp + 1 days)));
        calls[6] = abi.encodeCall(ISendlingHooks.sendlingFuelPay, (buddy, bob, 1));
        calls[7] = abi.encodeCall(ISendlingHooks.sendlingFuelCredit, (buddy, 1));
        for (uint256 i; i < calls.length; ++i) {
            bytes memory c = calls[i];
            bytes4 sel;
            assembly ("memory-safe") {
                sel := mload(add(c, 32))
            }
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, sel));
            acc.rhRelay(B, c);
        }
        // even marked relayable by mistake, the money moves refuse a relay
        bytes4[] memory oops = new bytes4[](4);
        oops[0] = RentalFacet.rentalList.selector;
        oops[1] = RentalFacet.rentalTake.selector;
        oops[2] = RentalFacet.rentalExtendAccept.selector;
        oops[3] = RentalFacet.rentalCollect.selector;
        adm.rhSetRelayable(oops, true);
        for (uint256 i; i < 5; ++i) {
            if (i == 2) continue; // rentalEnd stays unmarked
            vm.prank(operator);
            vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
            acc.rhRelay(B, calls[i]);
        }
        // and a hook called by anyone but the diamond is refused by the hook itself
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(MockSendlingFacet.MockSendlingNotDiamond.selector, bob));
        ISendlingHooks(diamond).sendlingFuelPay(buddy, bob, 1);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function test_ViewsPageAndExplain() public {
        uint256 id = running();
        vm.prank(alice);
        uint256 open = rental.rentalList(buddy2, terms());
        RentalView[] memory page = rview.rentalActive(0, 10);
        assertEq(page.length, 2);
        assertEq(page[0].id, id);
        assertEq(page[1].id, open);
        assertEq(rview.rentalActive(1, 10).length, 1);
        assertEq(rview.rentalActive(5, 10).length, 0);
        (uint256[] memory mine, uint256 next) = rview.rentalsOf(A, 0);
        assertEq(mine.length, 2);
        assertEq(next, 2);
        (mine,) = rview.rentalsOf(B, 0);
        assertEq(mine.length, 1);
        assertEq(mine[0], id);
        assertEq(rview.rentalGet(77).status, 0);

        (bool ok, uint8 why) = rview.rentalCanTake(open, F);
        assertTrue(ok);
        assertEq(why, 0);
        (, why) = rview.rentalCanTake(id, F);
        assertEq(why, 1, "not open");
        (, why) = rview.rentalCanTake(open, A);
        assertEq(why, 2, "its own");
        (, why) = rview.rentalCanTake(open, 999);
        assertEq(why, 8, "no such Send ID");
        sl.mockSendlingSetReadOnly(F, uint64(block.timestamp + 1 days));
        (, why) = rview.rentalCanTake(open, F);
        assertEq(why, 6, "read-only");
        radmin.rentalSetConfig(1, 1 days);
        (, why) = rview.rentalCanTake(open, B);
        assertEq(why, 4, "at its cap");
        admin.adminSetPaused(MODULE, true);
        (, why) = rview.rentalCanTake(open, B);
        assertEq(why, 7, "paused");
        admin.adminSetPaused(MODULE, false);
        vm.prank(alice);
        rental.rentalCancel(open);
        RentalTerms memory t = terms();
        t.reservedFor = D;
        vm.prank(alice);
        uint256 reserved = rental.rentalList(buddy2, t);
        (, why) = rview.rentalCanTake(reserved, C);
        assertEq(why, 3, "reserved");
        _removeSendlings();
        (, why) = rview.rentalCanTake(reserved, D);
        assertEq(why, 5, "no Sendlings module");
        (uint256 e,,,) = rview.rentalPending(id);
        assertEq(e, 0, "nothing to read without the module");
    }
}
