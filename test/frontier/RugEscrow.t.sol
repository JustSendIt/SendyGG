// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {F2Fixture} from "./F2Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RugEscrowFacet} from "../../contracts/frontier/RugEscrowFacet.sol";
import {RugEscrowViewFacet} from "../../contracts/frontier/RugEscrowViewFacet.sol";
import {RugEscrowInit} from "../../contracts/frontier/init/RugEscrowInit.sol";
import "../../contracts/frontier/libraries/LibFrRugEscrow.sol";

/// @dev The launch escrow cut into a fresh diamond, with a team holding half
///      of all ledger SEND, and the helpers every escrow test uses.
abstract contract RugEscrowBase is F2Fixture {
    RugEscrowFacet internal rug;
    RugEscrowViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.rugEscrow";
    uint256 internal constant DAY = 1 days;
    /// @dev LP shares of pool 1, minted directly for the tests.
    uint256 internal immutable LP = LibLedger.makeId(LibLedger.KIND_LP, 1);

    address internal team = makeAddr("team");
    address internal team2 = makeAddr("team2");
    address internal notary = makeAddr("notary");

    function setUp() public {
        vm.warp(T0);
        setUpSend();
        cutRugEscrow();
        rug = RugEscrowFacet(diamond);
        views = RugEscrowViewFacet(diamond);
        // ledger SEND: 2,000,000,000 in all, half of it the team's
        giveSend(team, 1e27);
        giveSend(alice, 6e26);
        giveSend(bob, 4e26);
        giveEth(team, 100 ether);
        mintTo(team, LP, 800 ether);
        mintTo(alice, LP, 200 ether);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.rugEscrow");
    }

    function terms(uint256 asset, uint256 principal, uint256 window, uint256 tranches)
        internal
        view
        returns (RugEscrowTerms memory)
    {
        return RugEscrowTerms({
            name: "Moon Rocket",
            asset: asset,
            principal: principal,
            window: window,
            tranches: tranches,
            refunder: notary
        });
    }

    /// @dev One promise: `holders` keep `minBps` of `id`.
    function pledge(uint256 id, uint16 minBps, address holder) internal pure returns (RugEscrowCovenantInput[] memory c) {
        c = new RugEscrowCovenantInput[](1);
        address[] memory h = new address[](1);
        h[0] = holder;
        c[0] = RugEscrowCovenantInput({id: id, minBps: minBps, holders: h});
    }

    /// @dev The team escrows 10 ETH for 30 days in `tranches` steps, promising to keep 40% of SEND.
    function openEth(uint256 tranches) internal returns (uint256 id) {
        vm.prank(team);
        id = rug.rugEscrowOpen(terms(ETH, 10 ether, 30 * DAY, tranches), pledge(SEND, 4_000, team));
    }

    /// @dev The team dumps 300,000,000 SEND on bob: its share falls to 35%.
    function dump() internal {
        vm.prank(team);
        ledger.transfer(bob, SEND, 3e26);
    }

    function hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function proof1(bytes32 x) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = x;
    }

    /// @dev Breaches escrow `id` (dump, flag, three days, confirm).
    function breach(uint256 id) internal {
        dump();
        vm.prank(stranger);
        rug.rugEscrowFlag(id, 0);
        vm.warp(block.timestamp + 3 * DAY);
        vm.prank(stranger);
        assertTrue(rug.rugEscrowConfirm(id, 0));
    }

    /// @dev Every escrow's books equal what the module escrow holds.
    function assertBooks() internal view {
        uint256[3] memory ids = [ETH, SEND, LP];
        for (uint256 k; k < 3; ++k) {
            uint256 sum;
            uint256 n = views.rugEscrowCount();
            for (uint256 i = 1; i <= n; ++i) {
                RugEscrowView memory v = views.rugEscrowGet(i);
                if (v.asset == ids[k]) sum += v.held;
            }
            assertEq(views.rugEscrowHeld(ids[k]), sum, "held == every escrow's balance");
            assertEq(bal(esc(), ids[k]), sum, "the escrow holds exactly the books");
        }
    }
}

contract RugEscrowTest is RugEscrowBase {
    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitOpensTheOffice() public view {
        RugEscrowConfigView memory c = views.rugEscrowConfig();
        assertTrue(c.openingsEnabled);
        assertEq(c.cleanFeeBps, 0);
        assertEq(c.minWindow, 7 days);
        assertEq(c.maxWindow, 365 days);
        assertEq(c.cureWindow, 3 days);
        assertEq(c.cureHold, 1 days);
        assertEq(c.rootWindow, 14 days);
        assertEq(c.claimWindow, 60 days);
        assertEq(c.maxCovenants, 4);
        assertEq(c.maxHolders, 10);
        assertEq(c.maxTranches, 12);
        assertEq(c.maxCleanFeeBps, 1_000);
        assertEq(c.maxNameBytes, 48);
        assertEq(c.escrow, esc());
        assertGt(bytes(c.trustModel).length, 0);
        assertEq(views.rugEscrowCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RugEscrowInit again = new RugEscrowInit();
        vm.expectRevert(RugEscrowAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RugEscrowInit.initRugEscrow, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRugEscrow();
    }

    // ------------------------------------------------------------------
    // opening
    // ------------------------------------------------------------------

    function test_OpenEscrowsThePrincipalAndPublishesThePromise() public {
        address[] memory h = new address[](1);
        h[0] = team;
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowCovenantPublished(1, 0, SEND, 4_000, 2e27, 5_000, h);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowOpened(1, team, ETH, 10 ether, T0 + 30 * DAY, 1, notary, 0, "Moon Rocket");
        assertEq(openEth(1), 1);
        assertEq(bal(team, ETH), 90 ether);
        assertEq(bal(esc(), ETH), 10 ether);
        RugEscrowView memory v = views.rugEscrowGet(1);
        assertEq(v.name, "Moon Rocket");
        assertEq(v.creator, team);
        assertEq(v.refunder, notary);
        assertEq(uint8(v.status), uint8(RugEscrowStatus.Active));
        assertEq(v.principal, 10 ether);
        assertEq(v.openedAt, T0);
        assertEq(v.windowEnd, T0 + 30 * DAY);
        assertEq(v.tranches, 1);
        assertEq(v.held, 10 ether);
        assertEq(v.vested, 0);
        assertEq(v.releasable, 0);
        assertEq(v.nextUnlockAt, T0 + 30 * DAY + 1, "one tranche: all of it once the window is over");
        RugEscrowCovenantView memory c = views.rugEscrowCovenant(1, 0);
        assertEq(c.id, SEND);
        assertEq(c.minBps, 4_000);
        assertEq(c.snapshotSupply, 2e27);
        assertEq(c.holders[0], team);
        assertEq(c.held, 1e27);
        assertEq(c.supply, 2e27);
        assertEq(c.currentBps, 5_000);
        assertFalse(c.breachedNow);
        assertEq(views.rugEscrowCovenants(1).length, 1);
        assertEq(views.rugEscrowsOf(team)[0], 1);
        assertBooks();
    }

    function test_OpenWithSendLpAndMsgValue() public {
        // SEND principal: promises are measured after it is escrowed
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowBornBreached.selector, 0, 4_500, 5_000));
        rug.rugEscrowOpen(terms(SEND, 1e26, 30 * DAY, 1), pledge(SEND, 5_000, team));
        vm.prank(team);
        rug.rugEscrowOpen(terms(SEND, 1e26, 30 * DAY, 1), pledge(SEND, 4_500, team));
        // LP principal, promising to keep 60% of the LP
        vm.prank(team);
        rug.rugEscrowOpen(terms(LP, 100 ether, 30 * DAY, 2), pledge(LP, 6_000, team));
        // ETH sent with the call
        vm.deal(team2, 1 ether);
        giveSend(team2, 1e26);
        vm.prank(team2);
        rug.rugEscrowOpen{value: 1 ether}(terms(ETH, 1 ether, 7 * DAY, 1), pledge(SEND, 400, team2));
        assertEq(bal(team2, ETH), 0);
        assertEq(views.rugEscrowCount(), 3);
        assertEq(views.rugEscrowHeld(SEND), 1e26);
        assertEq(views.rugEscrowHeld(LP), 100 ether);
        assertEq(views.rugEscrowHeld(ETH), 1 ether);
        assertBooks();
    }

    function test_OpenRefusals() public {
        RugEscrowCovenantInput[] memory ok = pledge(SEND, 4_000, team);
        vm.startPrank(team);
        vm.expectRevert(RugEscrowZeroAmount.selector);
        rug.rugEscrowOpen(terms(ETH, 0, 30 * DAY, 1), ok);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowBadAsset.selector, 7));
        rug.rugEscrowOpen(terms(7, 1, 30 * DAY, 1), ok);
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowBadAsset.selector, hero));
        rug.rugEscrowOpen(terms(hero, 1, 30 * DAY, 1), ok);
        RugEscrowTerms memory t = terms(ETH, 1 ether, 30 * DAY, 1);
        t.name = "";
        vm.expectRevert(RugEscrowBadName.selector);
        rug.rugEscrowOpen(t, ok);
        t.name = "0123456789012345678901234567890123456789012345678";
        vm.expectRevert(RugEscrowBadName.selector);
        rug.rugEscrowOpen(t, ok);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWindowOutOfRange.selector, 7 * DAY - 1));
        rug.rugEscrowOpen(terms(ETH, 1 ether, 7 * DAY - 1, 1), ok);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWindowOutOfRange.selector, 365 * DAY + 1));
        rug.rugEscrowOpen(terms(ETH, 1 ether, 365 * DAY + 1, 1), ok);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowTranchesOutOfRange.selector, 0));
        rug.rugEscrowOpen(terms(ETH, 1 ether, 30 * DAY, 0), ok);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowTranchesOutOfRange.selector, 13));
        rug.rugEscrowOpen(terms(ETH, 1 ether, 30 * DAY, 13), ok);
        t = terms(ETH, 1 ether, 30 * DAY, 1);
        t.refunder = address(0);
        vm.expectRevert(RugEscrowZeroAddress.selector);
        rug.rugEscrowOpen(t, ok);
        t.refunder = team;
        vm.expectRevert(RugEscrowRefunderIsCreator.selector);
        rug.rugEscrowOpen(t, ok);
        t = terms(ETH, 1 ether, 30 * DAY, 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantCountOutOfRange.selector, 0));
        rug.rugEscrowOpen(t, new RugEscrowCovenantInput[](0));
        RugEscrowCovenantInput[] memory five = new RugEscrowCovenantInput[](5);
        for (uint256 i; i < 5; ++i) five[i] = ok[0];
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantCountOutOfRange.selector, 5));
        rug.rugEscrowOpen(t, five);
        // the promises themselves
        vm.expectRevert(abi.encodeWithSelector(RugEscrowBadAsset.selector, ETH));
        rug.rugEscrowOpen(t, pledge(ETH, 100, team));
        vm.expectRevert(abi.encodeWithSelector(RugEscrowMinBpsOutOfRange.selector, 0));
        rug.rugEscrowOpen(t, pledge(SEND, 0, team));
        vm.expectRevert(abi.encodeWithSelector(RugEscrowMinBpsOutOfRange.selector, 10_001));
        rug.rugEscrowOpen(t, pledge(SEND, 10_001, team));
        vm.expectRevert(RugEscrowZeroAddress.selector);
        rug.rugEscrowOpen(t, pledge(SEND, 100, address(0)));
        RugEscrowCovenantInput[] memory c = pledge(SEND, 100, team);
        c[0].holders = new address[](0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowHolderCountOutOfRange.selector, 0));
        rug.rugEscrowOpen(t, c);
        c[0].holders = new address[](11);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowHolderCountOutOfRange.selector, 11));
        rug.rugEscrowOpen(t, c);
        c[0].holders = new address[](2);
        c[0].holders[0] = team;
        c[0].holders[1] = team;
        vm.expectRevert(abi.encodeWithSelector(RugEscrowDuplicateHolder.selector, team));
        rug.rugEscrowOpen(t, c);
        uint256 emptyLp = LibLedger.makeId(LibLedger.KIND_LP, 9);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowEmptySupply.selector, emptyLp));
        rug.rugEscrowOpen(t, pledge(emptyLp, 100, team));
        vm.expectRevert(abi.encodeWithSelector(RugEscrowBornBreached.selector, 0, 5_000, 5_001));
        rug.rugEscrowOpen(t, pledge(SEND, 5_001, team));
        vm.stopPrank();
        // the office's own switches
        admin.adminSetPaused(MODULE, true);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        rug.rugEscrowOpen(t, ok);
        admin.adminSetPaused(MODULE, false);
        rug.rugEscrowSetOpenings(false);
        vm.prank(team);
        vm.expectRevert(RugEscrowOpeningsClosed.selector);
        rug.rugEscrowOpen(t, ok);
        assertEq(views.rugEscrowCount(), 0);
    }

    // ------------------------------------------------------------------
    // the schedule
    // ------------------------------------------------------------------

    function test_OneTrancheReleasesOnlyAfterTheWindow() public {
        uint256 id = openEth(1);
        vm.warp(T0 + 30 * DAY);
        vm.expectRevert(RugEscrowNothingToRelease.selector);
        rug.rugEscrowRelease(id);
        vm.warp(T0 + 30 * DAY + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowReleased(id, team, 10 ether, 0);
        vm.prank(stranger);
        assertEq(rug.rugEscrowRelease(id), 10 ether, "anyone may release it, to the team");
        assertEq(bal(team, ETH), 100 ether);
        RugEscrowView memory v = views.rugEscrowGet(id);
        assertEq(uint8(v.status), uint8(RugEscrowStatus.Closed));
        assertEq(v.released, 10 ether);
        assertEq(v.held, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Closed));
        rug.rugEscrowRelease(id);
        assertBooks();
    }

    function test_TranchesVestOverTheWindow() public {
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 12 ether, 40 * DAY, 4), pledge(SEND, 4_000, team));
        RugEscrowView memory v = views.rugEscrowGet(id);
        assertEq(v.nextUnlockAt, T0 + 10 * DAY);
        vm.warp(T0 + 10 * DAY - 1);
        assertEq(views.rugEscrowGet(id).releasable, 0);
        vm.warp(T0 + 10 * DAY);
        assertEq(views.rugEscrowGet(id).releasable, 3 ether);
        assertEq(rug.rugEscrowRelease(id), 3 ether);
        assertEq(views.rugEscrowGet(id).nextUnlockAt, T0 + 20 * DAY);
        vm.warp(T0 + 35 * DAY);
        assertEq(rug.rugEscrowRelease(id), 6 ether, "tranches two and three");
        v = views.rugEscrowGet(id);
        assertEq(v.nextUnlockAt, T0 + 40 * DAY + 1, "the last waits for the window's end");
        vm.warp(T0 + 40 * DAY);
        vm.expectRevert(RugEscrowNothingToRelease.selector);
        rug.rugEscrowRelease(id);
        vm.warp(T0 + 40 * DAY + 1);
        assertEq(rug.rugEscrowRelease(id), 3 ether);
        assertEq(uint8(views.rugEscrowGet(id).status), uint8(RugEscrowStatus.Closed));
        assertEq(bal(team, ETH), 100 ether);
        assertBooks();
    }

    function test_MilestonesUnlockTranchesEarlyButNeverTheLast() public {
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 9 ether, 30 * DAY, 3), pledge(SEND, 4_000, team));
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowNotRefunder.selector, team));
        rug.rugEscrowApproveMilestone(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowMilestoneApproved(id, 1);
        vm.prank(notary);
        rug.rugEscrowApproveMilestone(id);
        assertEq(views.rugEscrowGet(id).releasable, 3 ether);
        vm.prank(notary);
        rug.rugEscrowApproveMilestone(id);
        assertEq(views.rugEscrowGet(id).releasable, 6 ether);
        vm.prank(notary);
        vm.expectRevert(RugEscrowNoMilestoneLeft.selector);
        rug.rugEscrowApproveMilestone(id);
        // time cannot add to milestones beyond the last-but-one either
        vm.warp(T0 + 25 * DAY);
        assertEq(views.rugEscrowGet(id).releasable, 6 ether);
        assertEq(rug.rugEscrowRelease(id), 6 ether);
        RugEscrowReport memory r = views.rugEscrowLaunchReport(id);
        assertEq(r.tranchesVested, 2);
        assertEq(r.milestonesApproved, 2);
        assertEq(r.stillHeld, 3 ether);
        assertTrue(r.insured);
        assertBooks();
    }

    function test_TheReleaseFeeIsFixedAtOpening() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        rug.rugEscrowSetCleanFee(100);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFeeTooHigh.selector, 1_001));
        rug.rugEscrowSetCleanFee(1_001);
        uint256 before = openEth(1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowCleanFeeSet(1_000);
        rug.rugEscrowSetCleanFee(1_000);
        uint256 after_ = openEth(1);
        assertEq(views.rugEscrowGet(before).cleanFeeBps, 0);
        assertEq(views.rugEscrowGet(after_).cleanFeeBps, 1_000);
        admin.adminSetTreasury(carol);
        vm.warp(T0 + 31 * DAY);
        assertEq(rug.rugEscrowRelease(before), 10 ether);
        assertEq(rug.rugEscrowRelease(after_), 9 ether);
        assertEq(bal(carol, ETH), 1 ether);
        assertEq(views.rugEscrowGet(after_).feesPaid, 1 ether);
        assertEq(views.rugEscrowLaunchReport(after_).releasedToTeam, 9 ether);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // the trigger
    // ------------------------------------------------------------------

    function test_ABrokenPromiseIsSeizedForTheBackers() public {
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 12 ether, 40 * DAY, 4), pledge(SEND, 4_000, team));
        vm.warp(T0 + 10 * DAY);
        rug.rugEscrowRelease(id); // 3 ETH reach the team first
        // a promise that holds cannot be flagged
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantSatisfied.selector, 5_000, 4_000));
        rug.rugEscrowFlag(id, 0);
        dump();
        assertTrue(views.rugEscrowCovenant(id, 0).breachedNow);
        assertEq(views.rugEscrowLaunchReport(id).breachedNow, 1);
        assertEq(views.rugEscrowLaunchReport(id).tightestHeadroomBps, -500);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowFlagged(id, 0, stranger, 3_500);
        vm.prank(stranger);
        rug.rugEscrowFlag(id, 0);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowAlreadyFlagged.selector, 0));
        rug.rugEscrowFlag(id, 0);
        // a pending flag holds every release and milestone
        vm.warp(T0 + 12 * DAY);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFlagsPending.selector, 1));
        rug.rugEscrowRelease(id);
        vm.prank(notary);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFlagsPending.selector, 1));
        rug.rugEscrowApproveMilestone(id);
        vm.warp(T0 + 10 * DAY + 3 * DAY - 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureWindowOpen.selector, T0 + 13 * DAY));
        rug.rugEscrowConfirm(id, 0);
        vm.warp(T0 + 13 * DAY);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowBreached(id, 0, 3_500, 9 ether);
        assertTrue(rug.rugEscrowConfirm(id, 0));
        RugEscrowView memory v = views.rugEscrowGet(id);
        assertEq(uint8(v.status), uint8(RugEscrowStatus.Breached));
        assertEq(v.seized, 9 ether, "what was still held");
        assertEq(v.deadline, T0 + 27 * DAY);
        assertEq(v.held, 9 ether);
        assertFalse(views.rugEscrowLaunchReport(id).insured);

        // the notary posts the split: alice 3 parts, bob 1
        bytes32 la = views.rugEscrowLeaf(id, 0, alice, 3);
        bytes32 lb = views.rugEscrowLeaf(id, 1, bob, 1);
        assertEq(la, keccak256(bytes.concat(keccak256(abi.encode(diamond, id, uint256(0), alice, uint256(3))))));
        bytes32 root = hashPair(la, lb);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowNotRefunder.selector, stranger));
        rug.rugEscrowPostRefundRoot(id, root, 4);
        vm.prank(notary);
        vm.expectRevert(RugEscrowZeroRoot.selector);
        rug.rugEscrowPostRefundRoot(id, bytes32(0), 4);
        vm.prank(notary);
        vm.expectRevert(RugEscrowZeroWeight.selector);
        rug.rugEscrowPostRefundRoot(id, root, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowRefundRootPosted(id, root, 4, T0 + 73 * DAY);
        vm.prank(notary);
        rug.rugEscrowPostRefundRoot(id, root, 4);

        // anyone submits a claim; the refund goes to the leaf's account
        vm.prank(stranger);
        vm.expectRevert(RugEscrowInvalidProof.selector);
        rug.rugEscrowClaimRefund(id, 0, alice, 4, proof1(lb));
        vm.prank(stranger);
        vm.expectRevert(RugEscrowInvalidProof.selector);
        rug.rugEscrowClaimRefund(id, 0, stranger, 3, proof1(lb));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowRefundClaimed(id, 0, alice, 6.75 ether);
        vm.prank(stranger);
        assertEq(rug.rugEscrowClaimRefund(id, 0, alice, 3, proof1(lb)), 6.75 ether);
        assertEq(bal(alice, ETH), 6.75 ether);
        assertTrue(views.rugEscrowIsClaimed(id, 0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowAlreadyClaimed.selector, 0));
        rug.rugEscrowClaimRefund(id, 0, alice, 3, proof1(lb));
        assertEq(views.rugEscrowLaunchReport(id).claimableByBackers, 2.25 ether);
        // bob never claims: after 60 days the rest returns to the team
        vm.expectRevert(abi.encodeWithSelector(RugEscrowDeadlineNotReached.selector, T0 + 73 * DAY));
        rug.rugEscrowSweepRemainder(id);
        vm.warp(T0 + 73 * DAY + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowDeadlinePassed.selector, T0 + 73 * DAY));
        rug.rugEscrowClaimRefund(id, 1, bob, 1, proof1(la));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowRemainderSwept(id, team, 2.25 ether);
        assertEq(rug.rugEscrowSweepRemainder(id), 2.25 ether);
        v = views.rugEscrowGet(id);
        assertEq(uint8(v.status), uint8(RugEscrowStatus.Closed));
        assertEq(v.refunded, 6.75 ether);
        assertEq(bal(team, ETH), 88 ether + 3 ether + 2.25 ether);
        assertBooks();
    }

    function test_BackersClaimItAllAndTheCeilingHolds() public {
        uint256 id = openEth(1);
        breach(id);
        // an over-allocating split pays out until the seized ETH is gone, no further
        bytes32 la = views.rugEscrowLeaf(id, 0, alice, 3);
        bytes32 lb = views.rugEscrowLeaf(id, 1, bob, 3);
        vm.prank(notary);
        rug.rugEscrowPostRefundRoot(id, hashPair(la, lb), 4);
        assertEq(rug.rugEscrowClaimRefund(id, 0, alice, 3, proof1(lb)), 7.5 ether);
        assertEq(rug.rugEscrowClaimRefund(id, 1, bob, 3, proof1(la)), 2.5 ether, "only what is left");
        assertEq(views.rugEscrowGet(id).held, 0);
        vm.warp(block.timestamp + 61 * DAY);
        assertEq(rug.rugEscrowSweepRemainder(id), 0);
        assertBooks();
    }

    function test_NothingLeftToClaim() public {
        uint256 id = openEth(1);
        breach(id);
        bytes32 la = views.rugEscrowLeaf(id, 0, alice, 4);
        bytes32 lb = views.rugEscrowLeaf(id, 1, bob, 0);
        vm.prank(notary);
        rug.rugEscrowPostRefundRoot(id, hashPair(la, lb), 4);
        vm.expectRevert(RugEscrowNothingToClaim.selector);
        rug.rugEscrowClaimRefund(id, 1, bob, 0, proof1(la));
    }

    function test_ARestoredPromiseCuresTheFlagAfterADayKept() public {
        uint256 id = openEth(1);
        dump();
        vm.prank(stranger);
        rug.rugEscrowFlag(id, 0);
        assertEq(views.rugEscrowLaunchReport(id).flagged, 1);
        RugEscrowCovenantView memory c = views.rugEscrowCovenant(id, 0);
        assertEq(c.flaggedAt, T0);
        assertEq(c.confirmFrom, T0 + 3 * DAY);
        assertEq(c.curedAt, 0);
        assertEq(c.cureMatureAt, 0);
        // a cure starts only while the promise is kept
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantBroken.selector, 3_500, 4_000));
        rug.rugEscrowCure(id, 0);
        // bob sells the SEND back to the team a day later, and the team starts the cure
        vm.warp(T0 + DAY);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowCureStarted(id, 0, T0 + DAY, T0 + 4 * DAY);
        vm.prank(team);
        assertEq(rug.rugEscrowCure(id, 0), T0 + 4 * DAY, "a day kept after the cure window");
        c = views.rugEscrowCovenant(id, 0);
        assertEq(c.curedAt, T0 + DAY);
        assertEq(c.cureMatureAt, T0 + 4 * DAY);
        assertEq(views.rugEscrowLaunchReport(id).curing, 1);
        // the cure window is still open, then the cure is not ripe yet
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureWindowOpen.selector, T0 + 3 * DAY));
        rug.rugEscrowConfirm(id, 0);
        vm.warp(T0 + 4 * DAY - 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureNotMature.selector, T0 + 4 * DAY));
        rug.rugEscrowConfirm(id, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFlagsPending.selector, 1));
        rug.rugEscrowRelease(id);
        vm.warp(T0 + 4 * DAY);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowCured(id, 0, 5_000);
        vm.prank(stranger);
        assertFalse(rug.rugEscrowConfirm(id, 0), "anyone may complete it");
        assertEq(views.rugEscrowGet(id).pendingFlags, 0);
        c = views.rugEscrowCovenant(id, 0);
        assertEq(c.flaggedAt, 0);
        assertEq(c.curedAt, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowNotFlagged.selector, 0));
        rug.rugEscrowConfirm(id, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowNotFlagged.selector, 0));
        rug.rugEscrowCure(id, 0);
        vm.warp(T0 + 31 * DAY);
        assertEq(rug.rugEscrowRelease(id), 10 ether);
        assertBooks();
    }

    function test_AKeptPromiseSeenOnceDoesNotCure() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.warp(T0 + 3 * DAY);
        // kept right now, but nobody has watched it stay kept
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureNotStarted.selector, 0));
        rug.rugEscrowConfirm(id, 0);
        // a cure started after the cure window ripens a day after it started
        vm.warp(T0 + 5 * DAY);
        assertEq(rug.rugEscrowCure(id, 0), T0 + 6 * DAY);
        vm.warp(T0 + 6 * DAY);
        assertFalse(rug.rugEscrowConfirm(id, 0));
    }

    function test_ACureUndoneBeforeItRipensIsABreach() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.prank(team);
        rug.rugEscrowCure(id, 0);
        // the team dumps again while the cure ripens
        vm.warp(T0 + 3 * DAY + 2 hours);
        dump();
        vm.prank(stranger);
        assertTrue(rug.rugEscrowConfirm(id, 0), "any confirm that finds it broken breaches");
        assertEq(uint8(views.rugEscrowGet(id).status), uint8(RugEscrowStatus.Breached));
        assertEq(views.rugEscrowGet(id).seized, 10 ether);
        assertBooks();
    }

    function test_ACureUndoneIsABreachEvenAtItsRipeHour() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        rug.rugEscrowCure(id, 0);
        vm.warp(T0 + 3 * DAY + 1 hours);
        dump();
        vm.warp(T0 + 4 * DAY);
        assertTrue(rug.rugEscrowConfirm(id, 0), "a ripe cure counts only while the promise is kept");
    }

    function test_ACureCannotBeRestartedOrStretched() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.prank(team);
        rug.rugEscrowCure(id, 0);
        vm.warp(T0 + 2 * DAY);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowAlreadyCuring.selector, 0, T0 + 4 * DAY));
        rug.rugEscrowCure(id, 0);
        assertEq(views.rugEscrowCovenant(id, 0).cureMatureAt, T0 + 4 * DAY, "the clock did not move");
    }

    function test_AFlagNeverGoesStale() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        // nobody confirms for months: the flag still holds every release
        vm.warp(T0 + 100 * DAY);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFlagsPending.selector, 1));
        rug.rugEscrowRelease(id);
        // and a confirm that finds the promise broken still breaches
        assertTrue(rug.rugEscrowConfirm(id, 0));
        assertEq(views.rugEscrowGet(id).seized, 10 ether);
    }

    function test_AFlagRaisedAtTheEndOfTheWindowStillNeedsADayKept() public {
        uint256 id = openEth(1);
        vm.warp(T0 + 30 * DAY);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.prank(team);
        assertEq(rug.rugEscrowCure(id, 0), T0 + 34 * DAY);
        vm.warp(T0 + 34 * DAY);
        assertFalse(rug.rugEscrowConfirm(id, 0));
        assertEq(rug.rugEscrowRelease(id), 10 ether, "kept to the end, released");
    }

    function test_NoFlagAfterTheWindow() public {
        uint256 id = openEth(1);
        vm.warp(T0 + 30 * DAY + 1);
        dump();
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWindowClosed.selector, T0 + 30 * DAY));
        rug.rugEscrowFlag(id, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantIndexOutOfRange.selector, 1));
        views.rugEscrowCovenant(id, 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowUnknown.selector, 9));
        rug.rugEscrowFlag(9, 0);
        assertEq(rug.rugEscrowRelease(id), 10 ether);
    }

    function test_ASilentRefunderReturnsTheMoneyToTheTeam() public {
        uint256 id = openEth(1);
        breach(id);
        uint256 deadline = views.rugEscrowGet(id).deadline;
        vm.expectRevert(abi.encodeWithSelector(RugEscrowDeadlineNotReached.selector, deadline));
        rug.rugEscrowReclaimOnSilence(id);
        vm.warp(deadline + 1);
        vm.prank(notary);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowDeadlinePassed.selector, deadline));
        rug.rugEscrowPostRefundRoot(id, bytes32(uint256(1)), 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowReclaimedOnSilence(id, team, 10 ether);
        vm.prank(stranger);
        assertEq(rug.rugEscrowReclaimOnSilence(id), 10 ether);
        assertEq(bal(team, ETH), 100 ether);
        assertEq(uint8(views.rugEscrowGet(id).status), uint8(RugEscrowStatus.Closed));
        assertBooks();
    }

    function test_WrongStatusRefusals() public {
        uint256 id = openEth(1);
        vm.prank(notary);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Breached, RugEscrowStatus.Active));
        rug.rugEscrowPostRefundRoot(id, bytes32(uint256(1)), 1);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Refunding, RugEscrowStatus.Active));
        rug.rugEscrowClaimRefund(id, 0, alice, 1, new bytes32[](0));
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Breached, RugEscrowStatus.Active));
        rug.rugEscrowReclaimOnSilence(id);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Refunding, RugEscrowStatus.Active));
        rug.rugEscrowSweepRemainder(id);
        breach(id);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowRelease(id);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowFlag(id, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowConfirm(id, 0);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowCure(id, 0);
        vm.prank(notary);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowApproveMilestone(id);
    }

    // ------------------------------------------------------------------
    // how a holding is measured
    // ------------------------------------------------------------------

    function test_SupplyGrowthCannotPushTheTeamIntoBreach() public {
        uint256 id = openEth(1);
        // others deposit 2,000,000,000 more SEND: the team holds 25% of the live supply
        giveSend(carol, 2e27);
        RugEscrowCovenantView memory c = views.rugEscrowCovenant(id, 0);
        assertEq(c.supply, 2e27, "measured against the supply at opening");
        assertEq(c.currentBps, 5_000);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCovenantSatisfied.selector, 5_000, 4_000));
        rug.rugEscrowFlag(id, 0);
    }

    function test_OthersLeavingOnlyRaisesTheTeamsShare() public {
        uint256 id = openEth(1);
        // alice withdraws all her SEND from the ledger: the supply shrinks
        vm.prank(alice);
        ledger.ledgerWithdrawSend(6e26);
        RugEscrowCovenantView memory c = views.rugEscrowCovenant(id, 0);
        assertEq(c.supply, 1.4e27);
        assertEq(c.currentBps, 7_142);
        // and the team taking its SEND out of the ledger is a dump like any other
        vm.prank(team);
        ledger.ledgerWithdrawSend(5e26);
        c = views.rugEscrowCovenant(id, 0);
        assertEq(c.supply, 0.9e27);
        assertEq(c.currentBps, 5_555);
        vm.prank(team);
        ledger.ledgerWithdrawSend(3e26);
        assertTrue(views.rugEscrowCovenant(id, 0).breachedNow, "2 of 6 hundred million: 33%");
        rug.rugEscrowFlag(id, 0);
    }

    function test_PullingTheLiquidityIsABreach() public {
        address[] memory h = new address[](2);
        h[0] = team;
        h[1] = team2;
        RugEscrowCovenantInput[] memory c = new RugEscrowCovenantInput[](2);
        c[0] = RugEscrowCovenantInput({id: SEND, minBps: 4_000, holders: h});
        c[1] = RugEscrowCovenantInput({id: LP, minBps: 7_000, holders: h});
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 10 ether, 30 * DAY, 1), c);
        assertEq(views.rugEscrowCovenant(id, 1).currentBps, 8_000);
        // moving LP between the team's own named wallets changes nothing
        vm.prank(team);
        ledger.transfer(team2, LP, 300 ether);
        assertEq(views.rugEscrowCovenant(id, 1).currentBps, 8_000);
        // pulling it out to an unnamed wallet does
        vm.prank(team2);
        ledger.transfer(stranger, LP, 200 ether);
        RugEscrowReport memory r = views.rugEscrowLaunchReport(id);
        assertEq(r.covenants, 2);
        assertEq(r.breachedNow, 1);
        assertEq(r.tightestHeadroomBps, -1_000);
        rug.rugEscrowFlag(id, 1);
        vm.warp(T0 + 3 * DAY);
        assertTrue(rug.rugEscrowConfirm(id, 1));
        assertEq(views.rugEscrowGet(id).seized, 10 ether);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSwitchesAndStrays() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        rug.rugEscrowSetOpenings(false);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowOpeningsSet(false);
        rug.rugEscrowSetOpenings(false);
        assertFalse(views.rugEscrowConfig().openingsEnabled);
        rug.rugEscrowSetOpenings(true);
        uint256 id = openEth(1);
        // value sent straight to the escrow belongs to no launch
        vm.prank(team);
        ledger.transfer(esc(), ETH, 2 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        rug.rugEscrowSweepStranded(ETH, alice);
        vm.expectRevert(RugEscrowZeroAddress.selector);
        rug.rugEscrowSweepStranded(ETH, address(0));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRugEscrowEvents.RugEscrowStrandedSwept(ETH, carol, 2 ether);
        assertEq(rug.rugEscrowSweepStranded(ETH, carol), 2 ether);
        vm.expectRevert(RugEscrowNothingToSweep.selector);
        rug.rugEscrowSweepStranded(ETH, carol);
        assertEq(views.rugEscrowGet(id).held, 10 ether, "the launch's principal is untouched");
        assertBooks();
    }

    function test_PauseNeverTrapsMoney() public {
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 8 ether, 40 * DAY, 4), pledge(SEND, 4_000, team));
        admin.adminSetPaused(MODULE, true);
        vm.prank(notary);
        rug.rugEscrowApproveMilestone(id);
        assertEq(rug.rugEscrowRelease(id), 2 ether);
        uint256 id2 = id;
        breach(id2);
        bytes32 la = views.rugEscrowLeaf(id2, 0, alice, 1);
        vm.prank(notary);
        rug.rugEscrowPostRefundRoot(id2, la, 1);
        assertEq(rug.rugEscrowClaimRefund(id2, 0, alice, 1, new bytes32[](0)), 6 ether);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // conservation under random play
    // ------------------------------------------------------------------

    /// @dev Several launches, random releases, dumps, flags, confirms and
    ///      cures over random time: the escrow always holds exactly the books.
    function testFuzz_BooksBalance(uint256 seed) public {
        giveSend(team2, 1e27);
        giveEth(team2, 100 ether);
        vm.prank(team);
        rug.rugEscrowOpen(terms(ETH, 10 ether, 30 * DAY, 3), pledge(SEND, 3_000, team));
        vm.prank(team2);
        rug.rugEscrowOpen(terms(SEND, 1e26, 60 * DAY, 6), pledge(SEND, 2_900, team2));
        vm.prank(team);
        rug.rugEscrowOpen(terms(LP, 100 ether, 20 * DAY, 2), pledge(LP, 6_000, team));
        for (uint256 step; step < 60; ++step) {
            seed = uint256(keccak256(abi.encode(seed, step)));
            uint256 id = seed % 3 + 1;
            uint256 op = (seed >> 8) % 8;
            if (op == 0) {
                try rug.rugEscrowRelease(id) {} catch {}
            } else if (op == 1) {
                address who = (seed >> 16) % 2 == 0 ? team : team2;
                vm.prank(who);
                if ((seed >> 40) % 3 == 0) {
                    try ledger.transfer(bob, LP, 50 ether) {} catch {}
                } else {
                    try ledger.transfer(bob, SEND, ((seed >> 24) % 3e26) + 1) {} catch {}
                }
            } else if (op == 2) {
                vm.prank(bob);
                try ledger.transfer((seed >> 16) % 2 == 0 ? team : team2, SEND, ((seed >> 24) % 1e26) + 1) {} catch {}
            } else if (op == 3) {
                for (uint256 k = 1; k <= 3; ++k) {
                    try rug.rugEscrowFlag(k, 0) {} catch {}
                }
            } else if (op == 4) {
                for (uint256 k = 1; k <= 3; ++k) {
                    try rug.rugEscrowCure(k, 0) {} catch {}
                    try rug.rugEscrowConfirm(k, 0) {} catch {}
                }
            } else if (op == 5) {
                vm.prank(notary);
                try rug.rugEscrowApproveMilestone(id) {} catch {}
            } else if (op == 6) {
                vm.warp(block.timestamp + (seed >> 32) % 6 days);
            } else {
                bytes32 la = views.rugEscrowLeaf(id, 0, alice, 1);
                vm.prank(notary);
                try rug.rugEscrowPostRefundRoot(id, la, 1) {} catch {}
                try rug.rugEscrowClaimRefund(id, 0, alice, 1, new bytes32[](0)) {} catch {}
                try rug.rugEscrowReclaimOnSilence(id) {} catch {}
                try rug.rugEscrowCure(id, 0) {} catch {}
            }
            assertBooks();
            for (uint256 i = 1; i <= 3; ++i) {
                RugEscrowView memory v = views.rugEscrowGet(i);
                assertLe(v.released + v.seized, v.principal, "nothing is paid twice");
                assertLe(v.refunded, v.seized);
            }
        }
    }
}
