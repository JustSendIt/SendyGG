// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RH_KIND_WALLET, RH_FLAG_ADULT, RH_FLAG_TERMS, RhNotOperator, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {StakesFacet} from "../../contracts/sports/StakesFacet.sol";
import {StakesViewFacet} from "../../contracts/sports/StakesViewFacet.sol";
import {StakesAdminFacet} from "../../contracts/sports/StakesAdminFacet.sol";
import {StakesInit} from "../../contracts/sports/StakesInit.sol";
import "../../contracts/sports/libraries/LibStakes.sol";

/// @dev Send IDs for the stakes tests: open one, link a wallet, name an operator, set flags and a read-only sanction.
contract StakesTestAccountsFacet {
    function stakesTestOpen(address wallet, uint32 flags) external returns (uint256 id) {
        id = LibRhAccounts.create(RH_KIND_WALLET, wallet);
        LibRhAccounts.s().accounts[id].flags = flags;
    }

    function stakesTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function stakesTestSetOperator(address who, bool on) external {
        LibRhAccounts.s().operator[who] = on;
    }

    function stakesTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }
}

/// @dev Sports stakes (contracts/sports/STAKES.md): the server opens a pot, players lock in from their wallets, the
///      server starts and settles it (winner, tie, team), and every way it can end without a result gives everyone back
///      their stake. The escrow's books always match the pots.
contract StakesTest is SendFixture, IStakesEvents {
    uint128 internal constant STAKE = 100 ether; // SEND
    uint128 internal constant ETH_STAKE = 0.01 ether;
    uint8 internal constant ETH = 1;
    uint8 internal constant SEND_ = 2;

    StakesFacet internal stakes;
    StakesViewFacet internal sview;
    StakesAdminFacet internal sadmin;
    StakesTestAccountsFacet internal acct;
    address internal escrow;

    address internal operator = makeAddr("operator");
    address internal alice = makeAddr("alice");
    address internal alice2 = makeAddr("alice2");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal kid = makeAddr("kid");
    address internal stranger = makeAddr("stranger");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;
    uint256 internal daveId;
    uint256 internal kidId;

    function setUp() public {
        vm.chainId(31337);
        setUpSend();
        bytes4[] memory a = new bytes4[](4);
        (a[0], a[1], a[2], a[3]) = (
            StakesTestAccountsFacet.stakesTestOpen.selector,
            StakesTestAccountsFacet.stakesTestLink.selector,
            StakesTestAccountsFacet.stakesTestSetOperator.selector,
            StakesTestAccountsFacet.stakesTestSetReadOnly.selector
        );
        cutIn(address(new StakesTestAccountsFacet()), a, address(0), "");
        acct = StakesTestAccountsFacet(diamond);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        bytes4[] memory f = new bytes4[](8);
        (f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7]) = (
            StakesFacet.stakesOpen.selector,
            StakesFacet.stakesRelease.selector,
            StakesFacet.stakesStart.selector,
            StakesFacet.stakesSettle.selector,
            StakesFacet.stakesCancel.selector,
            StakesFacet.stakesLock.selector,
            StakesFacet.stakesRefund.selector,
            StakesFacet.stakesInvite.selector
        );
        cuts[0] = IDiamond.FacetCut(address(new StakesFacet()), ADD, f);
        bytes4[] memory v = new bytes4[](6);
        (v[0], v[1], v[2], v[3], v[4], v[5]) = (
            StakesViewFacet.stakesPot.selector,
            StakesViewFacet.stakesCount.selector,
            StakesViewFacet.stakesSeatOf.selector,
            StakesViewFacet.stakesConfig.selector,
            StakesViewFacet.stakesTotals.selector,
            StakesViewFacet.stakesOnThisChain.selector
        );
        cuts[1] = IDiamond.FacetCut(address(new StakesViewFacet()), ADD, v);
        cuts[2] = IDiamond.FacetCut(address(new StakesAdminFacet()), ADD, _one(StakesAdminFacet.stakesSetConfig.selector));
        cutIn(cuts, address(new StakesInit()), abi.encodeCall(StakesInit.initStakes, ()));
        stakes = StakesFacet(diamond);
        sview = StakesViewFacet(diamond);
        sadmin = StakesAdminFacet(diamond);
        escrow = ledger.ledgerEscrowOf(LibStakes.MODULE);

        uint32 adult = RH_FLAG_ADULT | RH_FLAG_TERMS;
        aliceId = acct.stakesTestOpen(alice, adult);
        bobId = acct.stakesTestOpen(bob, adult);
        carolId = acct.stakesTestOpen(carol, adult);
        daveId = acct.stakesTestOpen(dave, adult);
        kidId = acct.stakesTestOpen(kid, RH_FLAG_TERMS);
        acct.stakesTestLink(aliceId, alice2);
        acct.stakesTestSetOperator(operator, true);
        for (uint256 i; i < 6; ++i) giveSend([alice, alice2, bob, carol, dave, kid][i], 1_000 ether);
    }

    // --- helpers ---------------------------------------------------------------------------------------------------

    function _open(uint8 currency, uint128 amount, uint8 seats) internal returns (uint256 id) {
        vm.prank(operator);
        id = stakes.stakesOpen(currency, amount, seats, 10 minutes);
    }

    function _lock(address who, uint256 id) internal {
        vm.prank(who);
        stakes.stakesLock(id);
    }

    function _start(uint256 id) internal {
        vm.prank(operator);
        stakes.stakesStart(id, 30 minutes);
    }

    function _settle(uint256 id, uint256[] memory winners) internal {
        vm.prank(operator);
        stakes.stakesSettle(id, winners);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function _ids(uint256 a, uint256 b) internal pure returns (uint256[] memory r) {
        r = new uint256[](2);
        (r[0], r[1]) = (a, b);
    }

    function _books() internal view {
        (uint256 heldEth, uint256 heldSend, uint256 escrowEth, uint256 escrowSend) = sview.stakesTotals();
        assertEq(heldEth, escrowEth, "ETH: held == escrow");
        assertEq(heldSend, escrowSend, "SEND: held == escrow");
    }

    // --- set-up ----------------------------------------------------------------------------------------------------

    function test_InitRunsOnceWithTheDefaults() public {
        StakesConfig memory c = sview.stakesConfig();
        assertEq(c.maxSend, 10_000 ether);
        assertEq(c.maxEth, 0.05 ether);
        assertEq(c.maxSeats, 22);
        assertEq(c.maxLock, 1 hours);
        assertEq(c.maxPlay, 2 hours);
        StakesInit init = new StakesInit();
        vm.expectRevert(StakesAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(StakesInit.initStakes, ()));
    }

    function test_PracticeChainsOnly_NeverRobinhoodMainnet() public {
        assertTrue(sview.stakesOnThisChain());
        vm.chainId(46630);
        assertTrue(sview.stakesOnThisChain(), "Robinhood Chain Testnet: play money too");
        _open(SEND_, STAKE, 2);
        for (uint256 i; i < 3; ++i) {
            uint256 chain = [uint256(4663), 1, 8453][i];
            vm.chainId(chain);
            assertFalse(sview.stakesOnThisChain());
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(StakesPracticeOnly.selector, chain));
            stakes.stakesOpen(SEND_, STAKE, 2, 10 minutes);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(StakesPracticeOnly.selector, chain));
            stakes.stakesLock(1);
        }
    }

    function test_OnlyTheOperatorOpensStartsSettlesReleasesAndCancels() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        stakes.stakesOpen(SEND_, STAKE, 2, 10 minutes);
        uint256 id = _open(SEND_, STAKE, 2);
        _lock(alice, id);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        stakes.stakesRelease(id, aliceId);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        stakes.stakesStart(id, 30 minutes);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        stakes.stakesSettle(id, _ids(aliceId));
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        stakes.stakesCancel(id);
        vm.stopPrank();
    }

    function test_TermsAreCappedAndSane() public {
        vm.startPrank(operator);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, 0, 2, 10 minutes);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, 10_000 ether + 1, 2, 10 minutes);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(ETH, 0.05 ether + 1, 2, 10 minutes);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(3, 1, 2, 10 minutes); // no other currency
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, STAKE, 1, 10 minutes);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, STAKE, 23, 10 minutes);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, STAKE, 2, 59);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, STAKE, 2, 1 hours + 1);
        vm.stopPrank();
    }

    // --- locking in ------------------------------------------------------------------------------------------------

    function test_LockMovesTheStakeIntoTheEscrowFromTheCallingWallet() public {
        uint256 id = _open(SEND_, STAKE, 4);
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesLocked(id, aliceId, alice2);
        _lock(alice2, id); // the same Send ID through its second wallet
        assertEq(bal(alice2, LibLedger.SEND), 1_000 ether - STAKE);
        assertEq(bal(escrow, LibLedger.SEND), STAKE);
        assertEq(sview.stakesSeatOf(id, aliceId), 1);
        vm.expectRevert(abi.encodeWithSelector(StakesAlreadyIn.selector, id, aliceId));
        _lock(alice, id);
        StakesPot memory p = sview.stakesPot(id);
        assertEq(p.accounts.length, 1);
        assertEq(p.payers[0], alice2);
        _books();
    }

    function test_EthLocksWithTheCallOrFromLedgerEth() public {
        uint256 id = _open(ETH, ETH_STAKE, 3);
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakesWrongValue.selector, ETH_STAKE + 1, ETH_STAKE));
        stakes.stakesLock{value: ETH_STAKE + 1}(id);
        vm.prank(alice);
        stakes.stakesLock{value: ETH_STAKE}(id);
        giveEth(bob, ETH_STAKE);
        _lock(bob, id); // from bob's ledger ETH
        assertEq(bal(escrow, LibLedger.ETH), 2 * ETH_STAKE);
        assertEq(bal(bob, LibLedger.ETH), 0);
        uint256 sendPot = _open(SEND_, STAKE, 2);
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(StakesWrongValue.selector, ETH_STAKE, 0));
        stakes.stakesLock{value: ETH_STAKE}(sendPot);
        _books();
    }

    function test_LockRefusesMinorsReadOnlyStrangersRelaysAndAFullOrClosedPot() public {
        uint256 id = _open(SEND_, STAKE, 2);
        vm.expectRevert(abi.encodeWithSelector(StakesNotAdult.selector, kidId));
        _lock(kid, id);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        _lock(stranger, id);
        acct.stakesTestSetReadOnly(daveId, uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, daveId, uint64(block.timestamp + 1 days)));
        _lock(dave, id);
        vm.prank(diamond); // a relay (the diamond calling itself) is never a wallet
        vm.expectRevert();
        stakes.stakesLock(id);
        _lock(alice, id);
        _lock(bob, id);
        vm.expectRevert(abi.encodeWithSelector(StakesFull.selector, id));
        _lock(carol, id);
        uint256 late = _open(SEND_, STAKE, 2);
        vm.warp(block.timestamp + 10 minutes + 1);
        vm.expectRevert(abi.encodeWithSelector(StakesLockingOver.selector, late, uint64(block.timestamp - 1)));
        _lock(alice, late);
        vm.expectRevert(abi.encodeWithSelector(StakesNoPot.selector, 99));
        _lock(alice, 99);
    }

    function test_APlayerWhoLeavesBeforeTheMatchGetsTheirStakeBack() public {
        uint256 id = _open(SEND_, STAKE, 4);
        _lock(alice, id);
        _lock(bob, id);
        _lock(carol, id);
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesReleased(id, aliceId, alice, STAKE);
        vm.prank(operator);
        stakes.stakesRelease(id, aliceId);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);
        assertEq(sview.stakesSeatOf(id, aliceId), 0);
        assertEq(sview.stakesSeatOf(id, carolId), 1, "the last seat moved into the empty one");
        _lock(alice, id); // and may lock in again (a rejoin)
        assertEq(sview.stakesSeatOf(id, aliceId), 3);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesNotIn.selector, id, daveId));
        stakes.stakesRelease(id, daveId);
        _books();
    }

    // --- the result ------------------------------------------------------------------------------------------------

    function test_TheWinnerTakesThePot() public {
        uint256 id = _open(SEND_, STAKE, 2);
        _lock(alice, id);
        _lock(bob, id);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesNotStarted.selector, id));
        stakes.stakesSettle(id, _ids(aliceId));
        _start(id);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOpen.selector, id));
        _lock(carol, id); // locking closed at the start
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesSettled(id, _ids(bobId), 2 * STAKE);
        _settle(id, _ids(bobId));
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether + STAKE);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether - STAKE);
        assertEq(bal(escrow, LibLedger.SEND), 0);
        assertEq(sview.stakesPot(id).state, LibStakes.SETTLED);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesNotStarted.selector, id));
        stakes.stakesSettle(id, _ids(aliceId)); // once
        _books();
    }

    function test_ATieSplitsThePotAndATeamSplitsItsShare() public {
        uint256 tie = _open(ETH, ETH_STAKE, 2);
        giveEth(alice, ETH_STAKE);
        giveEth(bob, ETH_STAKE);
        _lock(alice, tie);
        _lock(bob, tie);
        _start(tie);
        _settle(tie, _ids(aliceId, bobId));
        assertEq(bal(alice, LibLedger.ETH), ETH_STAKE);
        assertEq(bal(bob, LibLedger.ETH), ETH_STAKE);

        // 2 v 1 (and a teammate who paid from her second wallet): the winning pair split three stakes
        uint256 team = _open(SEND_, 10 ether + 1, 3);
        _lock(alice2, team);
        _lock(bob, team);
        _lock(carol, team);
        _start(team);
        _settle(team, _ids(aliceId, bobId));
        uint256 total = 3 * (10 ether + 1);
        assertEq(bal(alice2, LibLedger.SEND), 1_000 ether - (10 ether + 1) + total / 2 + total % 2, "the remainder to the first winner");
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether - (10 ether + 1) + total / 2);
        assertEq(bal(carol, LibLedger.SEND), 1_000 ether - (10 ether + 1));
        assertEq(bal(escrow, LibLedger.SEND), 0);
        _books();
    }

    function test_WinnersMustHaveLockedInEachOnce() public {
        uint256 id = _open(SEND_, STAKE, 3);
        _lock(alice, id);
        _lock(bob, id);
        _start(id);
        vm.startPrank(operator);
        vm.expectRevert(StakesBadWinners.selector);
        stakes.stakesSettle(id, new uint256[](0));
        vm.expectRevert(StakesBadWinners.selector);
        stakes.stakesSettle(id, _ids(carolId));
        vm.expectRevert(StakesBadWinners.selector);
        stakes.stakesSettle(id, _ids(aliceId, aliceId));
        vm.stopPrank();
    }

    function test_AMatchNeedsTwoPlayersLockedIn() public {
        uint256 id = _open(SEND_, STAKE, 2);
        _lock(alice, id);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesTooFew.selector, id, 1));
        stakes.stakesStart(id, 30 minutes);
        _lock(bob, id);
        vm.prank(operator);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesStart(id, 2 hours + 1);
    }

    // --- refunds ---------------------------------------------------------------------------------------------------

    function test_TheServerCallsItOffAndEveryoneIsRefunded() public {
        uint256 id = _open(SEND_, STAKE, 3);
        _lock(alice, id);
        _lock(bob, id);
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesRefunded(id, 1);
        vm.prank(operator);
        stakes.stakesCancel(id);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether);
        assertEq(sview.stakesPot(id).state, LibStakes.REFUNDED);
        assertEq(sview.stakesSeatOf(id, aliceId), 0);
        // a started match can be called off too (the host left mid-way)
        uint256 started = _open(SEND_, STAKE, 2);
        _lock(alice, started);
        _lock(bob, started);
        _start(started);
        vm.prank(operator);
        stakes.stakesCancel(started);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOpen.selector, started));
        stakes.stakesCancel(started);
        _books();
    }

    function test_AnyoneRefundsAPotWhoseTimeRanOut() public {
        uint256 never = _open(SEND_, STAKE, 2);
        _lock(alice, never);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOver.selector, never, uint64(block.timestamp + 10 minutes)));
        stakes.stakesRefund(never);
        vm.warp(block.timestamp + 10 minutes + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesRefunded(never, 2);
        vm.prank(stranger);
        stakes.stakesRefund(never);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);

        uint256 stuck = _open(SEND_, STAKE, 2);
        _lock(alice, stuck);
        _lock(bob, stuck);
        _start(stuck);
        // a started match: its 30 minutes, then the server's 30 minutes of grace to post the result
        uint64 open = uint64(block.timestamp + 30 minutes + LibStakes.SETTLE_GRACE);
        vm.warp(open - LibStakes.SETTLE_GRACE + 1); // one second past its end: not yet
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOver.selector, stuck, open));
        stakes.stakesRefund(stuck);
        vm.warp(open);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOver.selector, stuck, open));
        stakes.stakesRefund(stuck);
        vm.warp(open + 1);
        vm.prank(stranger);
        stakes.stakesRefund(stuck);
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOpen.selector, stuck));
        stakes.stakesRefund(stuck);
        _books();
    }

    function test_APauseNeverHoldsARefund() public {
        uint256 id = _open(SEND_, STAKE, 2);
        _lock(alice, id);
        _lock(bob, id);
        admin.adminSetPaused(LibStakes.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibStakes.MODULE));
        _lock(carol, id);
        vm.prank(operator);
        stakes.stakesRelease(id, bobId);
        vm.prank(operator);
        stakes.stakesCancel(id);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether);
    }

    /// @dev The audit of 2026-12-08 (LOW): a result that landed after `endBy`, or while the module was paused,
    ///      could be undone by the loser's `stakesRefund`. The server now settles in a pause, and has
    ///      SETTLE_GRACE after the end before the refund opens.
    function test_ALateOrPausedResultIsNotUndoneByTheLoser() public {
        // 1. paused: alice wins, the owner pauses the module before the result lands
        uint256 id = _open(SEND_, STAKE, 2);
        _lock(alice, id);
        _lock(bob, id);
        _start(id);
        admin.adminSetPaused(LibStakes.MODULE, true);
        // the loser (bob) tries the refund first: the match is not over
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOver.selector, id, uint64(block.timestamp + 30 minutes + LibStakes.SETTLE_GRACE)));
        stakes.stakesRefund(id);
        // the pause still stops new pots, locking and starts ...
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibStakes.MODULE));
        stakes.stakesOpen(SEND_, STAKE, 2, 10 minutes);
        // ... but not the payout of a match already played
        _settle(id, _ids(aliceId));
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether + STAKE);
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether - STAKE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOpen.selector, id));
        stakes.stakesRefund(id);
        admin.adminSetPaused(LibStakes.MODULE, false);

        // 2. late: the server's settle lands 20 minutes after the match's end (a restart, a busy machine)
        uint256 late = _open(SEND_, STAKE, 2);
        _lock(carol, late);
        _lock(dave, late);
        _start(late);
        uint64 end = uint64(block.timestamp + 30 minutes);
        vm.warp(end + 20 minutes);
        // the loser (dave) is there first: before the fix this refunded every stake
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOver.selector, late, end + LibStakes.SETTLE_GRACE));
        stakes.stakesRefund(late);
        _settle(late, _ids(carolId));
        assertEq(bal(carol, LibLedger.SEND), 1_000 ether + STAKE);
        assertEq(bal(dave, LibLedger.SEND), 1_000 ether - STAKE);

        // 3. a server that never comes back: after the grace anyone refunds, as before
        uint256 stuck = _open(SEND_, STAKE, 2);
        _lock(alice, stuck);
        _lock(bob, stuck);
        _start(stuck);
        vm.warp(block.timestamp + 30 minutes + LibStakes.SETTLE_GRACE + 1);
        vm.prank(bob);
        stakes.stakesRefund(stuck);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether + STAKE);
        assertEq(bal(bob, LibLedger.SEND), 1_000 ether - STAKE);
        _books();
    }

    /// @dev The audit of 2026-12-08 (LOW, the same finding): `stakesLock` seated any adult Send ID, first come.
    ///      The server may now name a pot's party; once it has, only the party locks in.
    function test_TheServerNamesThePartyAndOnlyItLocksIn() public {
        uint256 id = _open(SEND_, STAKE, 2);
        // only the operator names a party, only for an open pot, and a list that names nobody new is refused
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        stakes.stakesInvite(id, _ids(aliceId, bobId));
        vm.prank(operator);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesInvite(id, new uint256[](0));
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesInvited(id, _ids(aliceId, bobId));
        vm.prank(operator);
        stakes.stakesInvite(id, _ids(aliceId, bobId));
        // a stranger with the stake in hand is not seated; the party is, from any of its linked wallets
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(StakesNotInvited.selector, id, carolId));
        stakes.stakesLock(id);
        _lock(alice2, id);
        assertEq(sview.stakesSeatOf(id, aliceId), 1);
        // a player who joins the party later is named too
        vm.prank(operator);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesInvite(id, _ids(aliceId));
        vm.prank(operator);
        stakes.stakesInvite(id, _ids(daveId));
        _lock(dave, id);
        _start(id);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesNotOpen.selector, id));
        stakes.stakesInvite(id, _ids(carolId));
        _settle(id, _ids(daveId));
        assertEq(bal(dave, LibLedger.SEND), 1_000 ether + STAKE);

        // a pot with no party named seats any adult Send ID, as before
        uint256 open = _open(SEND_, STAKE, 2);
        _lock(carol, open);
        assertEq(sview.stakesSeatOf(open, carolId), 1);
        // and naming a party never reaches a chain stakes don't run on
        vm.chainId(4663);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(StakesPracticeOnly.selector, 4663));
        stakes.stakesInvite(open, _ids(aliceId));
        vm.chainId(31337);
        _books();
    }

    // --- the owner -------------------------------------------------------------------------------------------------

    function test_TheOwnerSetsTheLimits() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.stakesSetConfig(1 ether, 1 ether, 4, 1 hours, 1 hours);
        vm.expectRevert(StakesBadConfig.selector);
        sadmin.stakesSetConfig(1 ether, 1 ether, 33, 1 hours, 1 hours);
        vm.expectRevert(StakesBadConfig.selector);
        sadmin.stakesSetConfig(1 ether, 1 ether, 4, 1 days + 1, 1 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit StakesConfigSet(5 ether, 1 ether, 4, 30 minutes, 1 hours);
        sadmin.stakesSetConfig(5 ether, 1 ether, 4, 30 minutes, 1 hours);
        vm.prank(operator);
        vm.expectRevert(StakesBadTerms.selector);
        stakes.stakesOpen(SEND_, 5 ether + 1, 2, 10 minutes);
    }

    function testFuzz_TheBooksAlwaysBalance(uint8 players, uint8 winners, uint96 amount) public {
        players = uint8(bound(players, 2, 5));
        winners = uint8(bound(winners, 1, players));
        amount = uint96(bound(amount, 1, 100 ether));
        address[5] memory who = [alice, bob, carol, dave, alice2];
        uint256 id = _open(SEND_, amount, 5);
        uint256 lockers;
        for (uint256 i; i < players; ++i) {
            if (who[i] == alice2) continue; // the same Send ID as alice
            _lock(who[i], id);
            ++lockers;
        }
        _books();
        _start(id);
        StakesPot memory p = sview.stakesPot(id);
        uint256 w = winners > lockers ? lockers : winners;
        uint256[] memory ws = new uint256[](w);
        for (uint256 i; i < w; ++i) ws[i] = p.accounts[i];
        _settle(id, ws);
        _books();
        assertEq(bal(escrow, LibLedger.SEND), 0);
    }
}
