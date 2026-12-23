// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityFixture, RhCommunityTestToken} from "./RhCommunityFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_SQUADXP} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {RhSquadView, RhSquadMemberView, RhSquadBoardRow} from "../../contracts/sendrh/RhSquadViewFacet.sol";

contract RhCommunitySquadTest is RhCommunityFixture {
    function setUp() public {
        setUpCommunity();
    }

    function create(uint256 i, string memory name, address token, uint8 kind, uint256 value) internal returns (uint256) {
        vm.prank(wallet(i));
        return squads.rhSquadCreate(name, bytes32("bio"), bytes32(0), bytes32(0), token, kind, value);
    }

    function joinSquad(uint256 i, uint256 sid) internal returns (bool) {
        vm.prank(wallet(i));
        return squads.rhSquadJoin(sid);
    }

    function sq(uint256 sid) internal pure returns (uint256) {
        return space(RH_SPACE_SQUAD, sid);
    }

    // ------------------------------------------------------------------
    // starting a squad (Q1)
    // ------------------------------------------------------------------

    function test_AnOpenSquadStartsWithItsOwner() public {
        uint256 a = t.rhcTestOpen(wallet(1));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadCreated(1, a, address(0), RH_GATE_NONE, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadProfileSet(1, "Diamond Crew", bytes32("bio"), bytes32(0), bytes32(0));
        uint256 sid = create(1, "Diamond Crew", address(0), RH_GATE_NONE, 0);
        assertEq(sid, 1);
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertEq(v.owner, a);
        assertEq(v.name, "Diamond Crew");
        assertEq(v.bio, bytes32("bio"));
        assertEq(v.memberCount, 1);
        assertEq(v.rosterCount, 1);
        assertEq(v.level, 1);
        assertEq(v.createdAt, T0);
        RhSquadMemberView memory m = squadViews.rhSquadMember(sid, a);
        assertTrue(m.member && m.verified);
        assertEq(m.role, RH_ROLE_OWNER);
        assertEq(squadViews.rhSquadOfName(a, "diamond CREW"), sid, "names are one per owner, any case");
        assertEq(squadViews.rhSquadMemberOf(a)[0], sid);
        assertEq(squadViews.rhSquadCount(), 1);
    }

    function test_SquadNamesFollowTheSitesPattern() public {
        t.rhcTestOpen(wallet(1));
        string[7] memory bad = ["ab", "  abc", "abc ", "a  bc", "tab\there", unicode"émoji", "this name is forty-one characters long!!!"];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(wallet(1));
            vm.expectRevert(RhSquadBadName.selector);
            squads.rhSquadCreate(bad[i], 0, 0, 0, address(0), RH_GATE_NONE, 0);
        }
        create(1, "this name is forty characters long!!!!!!", address(0), RH_GATE_NONE, 0);
        create(1, "A_b .-'$&!?9", address(0), RH_GATE_NONE, 0);
        assertEq(squadViews.rhSquadCount(), 2);
    }

    function test_OneNamePerOwnerTenPerPersonThreeADay() public {
        uint256 a = t.rhcTestOpen(wallet(1));
        t.rhcTestOpen(wallet(2));
        create(1, "Alpha", address(0), RH_GATE_NONE, 0);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhSquadNameTaken.selector, a));
        squads.rhSquadCreate("ALPHA", 0, 0, 0, address(0), RH_GATE_NONE, 0);
        create(2, "alpha", address(0), RH_GATE_NONE, 0); // others may reuse it
        create(1, "Beta", address(0), RH_GATE_NONE, 0);
        create(1, "Gamma", address(0), RH_GATE_NONE, 0);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, a, bytes32("sqcreate"), (T0 / 1 days + 1) * 1 days));
        squads.rhSquadCreate("Delta", 0, 0, 0, address(0), RH_GATE_NONE, 0);
        string[7] memory more = ["Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa"];
        for (uint256 i; i < 7; ++i) {
            vm.warp(T0 + (i / 3 + 1) * 1 days);
            create(1, more[i], address(0), RH_GATE_NONE, 0);
        }
        vm.warp(T0 + 10 days);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhSquadLimit.selector, a));
        squads.rhSquadCreate("Lambda", 0, 0, 0, address(0), RH_GATE_NONE, 0);
    }

    function test_PicturesAndOpenGatesAreChecked() public {
        t.rhcTestOpen(wallet(1));
        vm.startPrank(wallet(1));
        vm.expectRevert(RhSamePicture.selector);
        squads.rhSquadCreate("Pics", 0, bytes32("p"), bytes32("p"), address(0), RH_GATE_NONE, 0);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_NONE, 0));
        squads.rhSquadCreate("Pics", 0, 0, 0, address(tok), RH_GATE_NONE, 0);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_NONE, 5));
        squads.rhSquadCreate("Pics", 0, 0, 0, address(0), RH_GATE_NONE, 5);
        vm.stopPrank();
    }

    function test_TheCreatorMustPassTheirOwnGate() public {
        uint256 a = holder(1, tok, 60e18);
        t.rhcTestLink(a, wallet(11));
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(tok), 60e18, 100e18));
        squads.rhSquadCreate("Gated", 0, 0, 0, address(tok), RH_GATE_TOKENS, 100e18);
        tok.mint(wallet(11), 40e18); // the sum of every linked wallet
        uint256 sid = create(1, "Gated", address(tok), RH_GATE_TOKENS, 100e18);
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertEq(v.gateToken, address(tok));
        assertEq(v.gateKind, RH_GATE_TOKENS);
        assertEq(v.gateNeed, 100e18);
        assertEq(v.decimals, 18);
        tok.setBroken(wallet(11), true);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhUnreadable.selector, address(tok)));
        squads.rhSquadCreate("Gated two", 0, 0, 0, address(tok), RH_GATE_TOKENS, 1);
        RhCommunityTestToken nodec = new RhCommunityTestToken(18);
        nodec.mint(wallet(1), 1);
        nodec.setNoDecimals(true);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhNotAToken.selector, address(nodec)));
        squads.rhSquadCreate("Gated three", 0, 0, 0, address(nodec), RH_GATE_PCT, 100);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_PCT, 1_000_001));
        squads.rhSquadCreate("Gated four", 0, 0, 0, address(tok), RH_GATE_PCT, 1_000_001);
    }

    // ------------------------------------------------------------------
    // membership, pauses (Q2)
    // ------------------------------------------------------------------

    function test_APercentGateReadsTheLiveSupply() public {
        tok.mint(address(0xD00D), 980e18);
        holder(1, tok, 20e18); // 2 % of 1,000
        uint256 sid = create(1, "Two Percent", address(tok), RH_GATE_PCT, 20_000);
        assertEq(squadViews.rhSquad(sid).gateNeed, 20e18);
        uint256 b = holder(2, tok, 0);
        tok.move(address(0xD00D), wallet(2), 19e18);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(tok), 19e18, 20e18));
        squads.rhSquadJoin(sid);
        tok.move(address(0xD00D), wallet(2), 1e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadJoined(sid, b, false);
        assertTrue(joinSquad(2, sid));
        assertFalse(joinSquad(2, sid), "already verified");
        assertEq(squadViews.rhSquad(sid).memberCount, 2);
        (bool readable, bool ok, uint256 held, uint256 needed) = squadViews.rhSquadHolds(sid, b);
        assertTrue(readable && ok);
        assertEq(held, 20e18);
        assertEq(needed, 20e18);
    }

    function test_ARecheckPausesAndAJoinResumes() public {
        holder(1, tok, 100e18);
        uint256 sid = create(1, "Gated", address(tok), RH_GATE_TOKENS, 50e18);
        uint256 b = holder(2, tok, 50e18);
        joinSquad(2, sid);
        assertTrue(squadViews.rhSquadCanCall(sid, b));
        tok.burn(wallet(2), 1);
        assertFalse(squadViews.rhSquadCanCall(sid, b), "the gate is read at once");
        vm.warp(T0 + 1 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadPaused(sid, b, 50e18 - 1, 50e18);
        assertFalse(comm.rhRecheck(b, sq(sid)));
        RhSquadMemberView memory m = squadViews.rhSquadMember(sid, b);
        assertTrue(m.member, "the row stays");
        assertFalse(m.verified);
        assertEq(m.checkedAt, T0 + 1 hours);
        assertEq(squadViews.rhSquad(sid).memberCount, 1);
        assertEq(squadViews.rhSquad(sid).rosterCount, 2);
        // the owner is checked like anyone
        tok.setBroken(wallet(1), true);
        assertTrue(comm.rhRecheck(1, sq(sid)), "an unreadable read decides nothing");
        tok.setBroken(wallet(1), false);
        // full at 500: a new member waits, a paused one comes back
        t.rhcTestSetSquadCount(sid, 500);
        holder(3, tok, 50e18);
        vm.prank(wallet(3));
        vm.expectRevert(abi.encodeWithSelector(RhSquadFull.selector, sid));
        squads.rhSquadJoin(sid);
        tok.mint(wallet(2), 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadJoined(sid, b, true);
        assertTrue(joinSquad(2, sid));
        assertEq(squadViews.rhSquad(sid).memberCount, 501);
        assertEq(squadViews.rhSquadMember(sid, b).joinedAt, T0, "the same row");
    }

    function test_AnOpenSquadNeverPauses() public {
        t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Open", address(0), RH_GATE_NONE, 0);
        uint256 b = t.rhcTestOpenVouched();
        vm.prank(operator);
        t.rhcTestRelay(b, abi.encodeCall(RhSquadFacet.rhSquadJoin, (sid)));
        assertTrue(squadViews.rhSquadMember(sid, b).verified, "no wallet needed for an open squad");
        assertTrue(comm.rhRecheck(b, sq(sid)));
        assertTrue(squadViews.rhSquadCanCall(sid, b));
    }

    function test_LeavingAndTheOwner() public {
        uint256 a = t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Open", address(0), RH_GATE_NONE, 0);
        uint256 sid2 = create(1, "Open two", address(0), RH_GATE_NONE, 0);
        uint256 b = t.rhcTestOpen(wallet(2));
        joinSquad(2, sid);
        joinSquad(2, sid2);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhSquadOwnerCannotLeave.selector, sid));
        squads.rhSquadLeave(sid);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadLeft(sid, b);
        vm.prank(wallet(2));
        assertTrue(squads.rhSquadLeave(sid));
        assertFalse(squadViews.rhSquadMember(sid, b).member);
        assertEq(squadViews.rhSquad(sid).memberCount, 1);
        uint256[] memory mine = squadViews.rhSquadMemberOf(b);
        assertEq(mine.length, 1);
        assertEq(mine[0], sid2);
        vm.prank(wallet(2));
        assertFalse(squads.rhSquadLeave(sid), "not a member");
        // a read-only member may leave, not join
        t.rhcTestSetReadOnly(b, uint64(T0 + 1 days));
        vm.prank(wallet(2));
        assertTrue(squads.rhSquadLeave(sid2));
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, b, uint64(T0 + 1 days)));
        squads.rhSquadJoin(sid);
        (RhSquadMemberView[] memory list, uint256 total) = squadViews.rhSquadMembers(sid, 0, 10);
        assertEq(total, 1);
        assertEq(list[0].account, a);
    }

    function test_SettingsAreTheOwnersAndNeverTheGate() public {
        uint256 a = holder(1, tok, 100e18);
        uint256 sid = create(1, "Old Name", address(tok), RH_GATE_TOKENS, 10e18);
        create(1, "Taken", address(0), RH_GATE_NONE, 0);
        t.rhcTestOpen(wallet(2));
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhNotSquadOwner.selector, sid, 2));
        squads.rhSquadSetProfile(sid, "Mine Now", 0, 0, 0);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhSquadNameTaken.selector, a));
        squads.rhSquadSetProfile(sid, "TAKEN", 0, 0, 0);
        vm.prank(wallet(1));
        vm.expectRevert(RhSamePicture.selector);
        squads.rhSquadSetProfile(sid, "New Name", 0, bytes32("x"), bytes32("x"));
        vm.prank(wallet(1));
        squads.rhSquadSetProfile(sid, "New Name", bytes32("b2"), bytes32("av"), bytes32("bn"));
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertEq(v.name, "New Name");
        assertEq(v.avatar, bytes32("av"));
        assertEq(v.banner, bytes32("bn"));
        assertEq(v.gateValue, 10e18, "the gate is fixed forever");
        assertEq(squadViews.rhSquadOfName(a, "old name"), 0, "the old name is free again");
        assertEq(squadViews.rhSquadOfName(a, "new name"), sid);
        vm.prank(wallet(1));
        squads.rhSquadSetProfile(sid, "NEW NAME", 0, 0, 0); // the same name in another case
        t.rhcTestSetReadOnly(a, uint64(T0 + 1 days));
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, a, uint64(T0 + 1 days)));
        squads.rhSquadSetProfile(sid, "Another", 0, 0, 0);
    }

    function test_SettingsAreTwentyAnHour() public {
        uint256 a = t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Open", address(0), RH_GATE_NONE, 0);
        vm.startPrank(wallet(1));
        for (uint256 i; i < 20; ++i) {
            squads.rhSquadSetProfile(sid, "Open", bytes32(i), 0, 0);
        }
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, a, bytes32("sqedit"), (T0 / 1 hours + 1) * 1 hours));
        squads.rhSquadSetProfile(sid, "Open", 0, 0, 0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // squad points, levels, the weekly board (Q4, Q6)
    // ------------------------------------------------------------------

    function test_SquadPointsComeOnlyFromTheDiamond() public {
        t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Callers", address(0), RH_GATE_NONE, 0);
        vm.expectRevert(abi.encodeWithSelector(RhNotSelfCall.selector, address(this)));
        squads.rhSquadCredit(sid, 1, 100, bytes32("x"));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhSquadXp(sid, 1, bytes32("callopen"), 1_000, 1_000);
        assertEq(t.rhcTestSquadCredit(sid, 1, 1_000, bytes32("callopen")), 1_000);
        assertEq(t.rhcTestSquadCredit(sid, 1, 1_000, bytes32("callopen")), 0, "once per ref");
        assertEq(t.rhcTestSquadCredit(sid, 1, 83, 0), 83, "no ref: no dedupe");
        assertEq(t.rhcTestSquadCredit(sid, 1, 83, 0), 83);
        assertEq(t.rhcTestSquadCredit(sid, 0, 83, 0), 0, "a credit names who earned it");
        assertEq(t.rhcTestSquadCredit(99, 1, 83, 0), 0, "no such squad");
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertEq(v.xp, 1_166);
        assertEq(v.xpWeek, 1_166);
        assertEq(v.level, LibRhPoints.levelOf(1_166));
        assertEq(t.rhcTestPoints(1), 0, "squad points are never the person's Send Power");
        assertTrue(t.rhcTestRefSpent(bytes32("callopen")));
        admin.adminSetPaused(MODULE, true);
        assertEq(t.rhcTestSquadCredit(sid, 1, 50, bytes32("paused")), 0, "paused: nothing credited, nothing reverts");
    }

    function test_TheWeekRollsOverLazilyKeepingLastWeek() public {
        t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Callers", address(0), RH_GATE_NONE, 0);
        t.rhcTestSquadCredit(sid, 1, 300, 0);
        // T0 is a Thursday: the ISO week ends Monday 2026-01-05
        vm.warp(T0 + 4 days);
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertEq(v.xpWeek, 0);
        assertEq(v.xpLast, 300, "last week's bucket, before any rollover");
        t.rhcTestSquadCredit(sid, 1, 70, 0);
        v = squadViews.rhSquad(sid);
        assertEq(v.xpWeek, 70);
        assertEq(v.xpLast, 300);
        assertEq(v.xp, 370);
        vm.warp(T0 + 18 days);
        v = squadViews.rhSquad(sid);
        assertEq(v.xpWeek, 0);
        assertEq(v.xpLast, 0, "two weeks on: nothing last week");
    }

    function test_TheWeeklyBoardKeepsTheTopTwentyAndLastWeeksTopThree() public {
        for (uint256 i = 1; i <= 22; ++i) {
            t.rhcTestOpen(wallet(i));
            create(i, "Squad", address(0), RH_GATE_NONE, 0);
        }
        // squad k earns 10 × k; squad 21 ties the smallest kept (10) and stays out
        for (uint256 k = 1; k <= 20; ++k) {
            t.rhcTestSquadCredit(k, k, 10 * k, 0);
        }
        t.rhcTestSquadCredit(21, 21, 10, 0);
        (uint256 week, RhSquadBoardRow[] memory board, RhSquadBoardRow[] memory last) = squadViews.rhSquadWeekly();
        assertEq(week, LibRhPoints.week(T0));
        assertEq(board.length, 20);
        assertEq(board[0].id, 20);
        assertEq(board[0].xp, 200);
        assertEq(board[19].id, 1);
        assertEq(last.length, 0);
        // squad 22 passes the smallest and takes its place
        t.rhcTestSquadCredit(22, 22, 15, 0);
        (, board,) = squadViews.rhSquadWeekly();
        assertEq(board.length, 20);
        assertEq(board[19].id, 22);
        assertEq(board[19].xp, 15);
        // ties sort by members: squad 3 gains a member and passes squad 2 at the same XP
        t.rhcTestSquadCredit(2, 2, 10, 0); // 30, level with squad 3
        joinSquad(1, 3);
        (, board,) = squadViews.rhSquadWeekly();
        assertEq(board[17].id, 3);
        assertEq(board[18].id, 2);
        // next week: an empty board and last week's top three
        vm.warp(T0 + 4 days);
        t.rhcTestSquadCredit(5, 5, 7, 0);
        (week, board, last) = squadViews.rhSquadWeekly();
        assertEq(week, LibRhPoints.week(T0) + 1);
        assertEq(board.length, 1);
        assertEq(board[0].id, 5);
        assertEq(board[0].xp, 7);
        assertEq(last.length, 3);
        assertEq(last[0].id, 20);
        assertEq(last[1].id, 19);
        assertEq(last[2].id, 18);
    }

    // ------------------------------------------------------------------
    // the squad space and rhCalls' questions
    // ------------------------------------------------------------------

    function test_TheSquadWallIsPrivateToVerifiedMembers() public {
        holder(1, tok, 100e18);
        uint256 sid = create(1, "Gated", address(tok), RH_GATE_TOKENS, 50e18);
        uint256 b = holder(2, tok, 50e18);
        uint256 c = holder(3, tok, 50e18);
        joinSquad(2, sid);
        assertTrue(views.rhSpaceIsPrivate(sq(sid)));
        assertTrue(views.rhSpaceCanPost(sq(sid), 1));
        assertTrue(views.rhSpaceCanPost(sq(sid), b));
        assertTrue(views.rhSpaceCanRead(sq(sid), b));
        assertFalse(views.rhSpaceCanPost(sq(sid), c), "not a member");
        assertFalse(views.rhSpaceCanRead(sq(sid), c));
        tok.burn(wallet(2), 1);
        assertFalse(views.rhSpaceCanPost(sq(sid), b), "below the gate now");
        assertFalse(views.rhSpaceCanRead(sq(sid), b));
        t.rhcTestSetReadOnly(1, uint64(T0 + 1 days));
        assertFalse(views.rhSpaceCanPost(sq(sid), 1), "read-only posts nowhere");
        assertFalse(squadViews.rhSquadCanCall(sid, 1));
        assertTrue(views.rhSpaceCanRead(sq(sid), 1), "but still reads");
        assertFalse(views.rhSpaceCanPost(sq(99), 1));
    }

    // ------------------------------------------------------------------
    // the owner's squads
    // ------------------------------------------------------------------

    function test_TheOwnerOpensTheHouseSquad() public {
        tok.mint(address(0xD00D), 1_000e18);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, address(0xBAD), owner));
        squads.rhSquadOwnerOpen("House 2% Squad", 0, 0, 0, address(tok), RH_GATE_PCT, 20_000);
        uint256 sid = squads.rhSquadOwnerOpen("House 2% Squad", 0, 0, 0, address(tok), RH_GATE_PCT, 20_000);
        RhSquadView memory v = squadViews.rhSquad(sid);
        assertTrue(v.official);
        assertEq(v.owner, 0);
        assertEq(v.memberCount, 0, "the site itself is no member");
        assertEq(v.gateNeed, 20e18);
        vm.expectRevert(abi.encodeWithSelector(RhSquadNameTaken.selector, 0));
        squads.rhSquadOwnerOpen("house 2% squad", 0, 0, 0, address(0), RH_GATE_NONE, 0);
        squads.rhSquadSetOfficial(sid, false);
        assertFalse(squadViews.rhSquad(sid).official);
        holder(1, tok, 0);
        tok.move(address(0xD00D), wallet(1), 20e18);
        assertTrue(joinSquad(1, sid));
    }

    function test_PauseStopsSquadJoinsNotLeaves() public {
        t.rhcTestOpen(wallet(1));
        uint256 sid = create(1, "Open", address(0), RH_GATE_NONE, 0);
        t.rhcTestOpen(wallet(2));
        joinSquad(2, sid);
        admin.adminSetPaused(MODULE, true);
        t.rhcTestOpen(wallet(3));
        vm.prank(wallet(3));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        squads.rhSquadJoin(sid);
        vm.prank(wallet(2));
        assertTrue(squads.rhSquadLeave(sid));
    }
}
