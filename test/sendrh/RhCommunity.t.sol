// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityFixture, RhCommunityTestToken, RhCommunityTestNotRelayable} from "./RhCommunityFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly, RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_COMMUNITY_FOUNDER, RH_COMMXP, RH_CONVXP, RH_COMMACT, RH_SQUADXP} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {RhCommunityFacet} from "../../contracts/sendrh/RhCommunityFacet.sol";
import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhTokenNotListed, RhTokenNotAContract} from "../../contracts/sendrh/libraries/LibRhTokens.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {RhProposalFacet} from "../../contracts/sendrh/RhProposalFacet.sol";
import {RhCommunityAdminFacet} from "../../contracts/sendrh/RhCommunityAdminFacet.sol";
import {RhCommunityView, RhCommunityMemberView} from "../../contracts/sendrh/RhCommunityViewFacet.sol";
import {RhCommunityInit} from "../../contracts/sendrh/init/RhCommunityInit.sol";

contract RhCommunityTest is RhCommunityFixture {
    function setUp() public {
        setUpCommunity();
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSeedsTheSandboxAndTheOfficialSendCommunity() public view {
        assertEq(views.rhCommunityCount(), 2);
        RhCommunityView memory sb = views.rhCommunity(SANDBOX);
        assertEq(sb.token, SANDBOX_TOKEN);
        assertEq(SANDBOX_TOKEN, address(bytes20(sha256("justsendit:sandbox:HOOD"))), "the site's synthetic address");
        assertTrue(sb.live && sb.sandbox && sb.founderPaid);
        assertFalse(sb.official, "the sandbox is never official");
        assertEq(sb.founder, 0);
        assertEq(sb.gateKind, RH_GATE_NONE);

        RhCommunityView memory sc = views.rhCommunity(SEND_COMMUNITY);
        assertEq(sc.token, address(sendToken));
        assertTrue(sc.live && sc.official && sc.founderPaid);
        assertFalse(sc.sandbox);
        assertEq(sc.gateKind, RH_GATE_TOKENS);
        assertEq(sc.gateValue, 489_000 ether);
        assertEq(sc.gateNeed, 489_000 ether);
        assertEq(sc.wentLiveAt, T0);

        assertEq(views.rhCommunityOfToken(SANDBOX_TOKEN), 0, "the sandbox tags no token");
        assertEq(views.rhCommunityOfToken(address(sendToken)), SEND_COMMUNITY);
    }

    function test_InitMarksTheSocialActionsRelayableAndNothingElse() public view {
        bytes4[11] memory yes = [
            RhCommunityFacet.rhCommunityStart.selector,
            RhCommunityFacet.rhCommunityJoin.selector,
            RhCommunityFacet.rhCommunityLeave.selector,
            RhSquadFacet.rhSquadCreate.selector,
            RhSquadFacet.rhSquadSetProfile.selector,
            RhSquadFacet.rhSquadJoin.selector,
            RhSquadFacet.rhSquadLeave.selector,
            RhProposalFacet.rhProposalCreate.selector,
            RhProposalFacet.rhProposalWithdraw.selector,
            RhProposalFacet.rhProposalOpen.selector,
            RhProposalFacet.rhProposalVote.selector
        ];
        for (uint256 i; i < yes.length; ++i) {
            assertTrue(t.rhcTestRelayable(yes[i]));
        }
        bytes4[8] memory no = [
            RhCommunityFacet.rhRecheck.selector,
            RhCommunityHooksFacet.rhSpaceOnWall.selector,
            RhCommunityHooksFacet.rhCommunityOnCall.selector,
            RhCommunityHooksFacet.rhSpaceCredit.selector,
            RhSquadFacet.rhSquadCredit.selector,
            RhCommunityAdminFacet.rhCommunityOwnerOpen.selector,
            RhProposalFacet.rhProposalResolve.selector,
            RhSquadFacet.rhSquadOwnerOpen.selector
        ];
        for (uint256 i; i < no.length; ++i) {
            assertFalse(t.rhcTestRelayable(no[i]));
        }
    }

    function test_InitConfiguresThePointKindsItPays() public view {
        (bool known, bool ledgerOnly, uint16 cap) = t.rhcTestKnown(RH_COMMUNITY_FOUNDER);
        assertTrue(known);
        assertFalse(ledgerOnly, "the founder bonus is Send Power");
        assertEq(cap, 1);
        bytes32[4] memory xp = [RH_COMMXP, RH_CONVXP, RH_COMMACT, RH_SQUADXP];
        for (uint256 i; i < 4; ++i) {
            (known, ledgerOnly, cap) = t.rhcTestKnown(xp[i]);
            assertTrue(known && ledgerOnly, "community and squad XP are never Send Power");
            assertEq(cap, 0);
        }
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RhCommunityInit again = new RhCommunityInit();
        vm.expectRevert(RhCommunityAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhCommunityInit.initRhCommunity, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhCommunity();
    }

    // ------------------------------------------------------------------
    // starting (K1)
    // ------------------------------------------------------------------

    function test_StartGivesTheFounderAVerifiedSlot() public {
        uint256 a = holder(1, tok, 150e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityStarted(3, address(tok), a, RH_GATE_TOKENS, 100e18, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityJoined(3, a, true, false);
        // the site's order: the founder joins, then the invite post goes up (rhSocial is not cut in here: the event alone)
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityInvite(3, a, RH_INVITE_STARTED);
        uint256 cid = start(1, address(tok), 100e18);
        assertEq(cid, 3);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertFalse(v.live);
        assertEq(v.founder, a);
        assertEq(v.memberCount, 1);
        assertEq(v.verifiedCount, 1);
        assertEq(v.remaining, 9);
        assertEq(v.decimals, 18);
        assertEq(v.xp, 0, "community XP only while live");
        assertEq(v.activity, 0, "activity only while live");
        RhCommunityMemberView memory m = views.rhCommunityMember(cid, a);
        assertTrue(m.member && m.verified && m.founder);
        assertEq(m.joinedAt, T0);
        assertEq(m.convictionXp, 40, "join conviction needs a slot, not a live community");
        assertEq(views.rhCommunityOfToken(address(tok)), cid);
        assertEq(views.rhCommunitiesOf(a)[0], cid);
        assertEq(t.rhcTestLiveCommunities(a), 0, "a pending community grants no 10x");
    }

    function test_OneCommunityPerToken() public {
        holder(1, tok, 150e18);
        holder(2, tok, 150e18);
        uint256 cid = start(1, address(tok), 100e18);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhCommunityExists.selector, address(tok), cid));
        comm.rhCommunityStart(address(tok), RH_GATE_PCT, 100);
    }

    function test_StartRefusesGatesOutsideTheSiteBounds() public {
        holder(1, tok, 150e18);
        vm.startPrank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_TOKENS, 0));
        comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, 0);
        uint256 tooMany = 1e18 * 1e18 + 1;
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_TOKENS, tooMany));
        comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, tooMany);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_PCT, 99));
        comm.rhCommunityStart(address(tok), RH_GATE_PCT, 99);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_PCT, 1_000_001));
        comm.rhCommunityStart(address(tok), RH_GATE_PCT, 1_000_001);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_NONE, 0));
        comm.rhCommunityStart(address(tok), RH_GATE_NONE, 0);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, 3, 1));
        comm.rhCommunityStart(address(tok), 3, 1);
        vm.stopPrank();
    }

    function test_StartNeedsARealToken() public {
        holder(1, tok, 150e18);
        // an address with no code can never be listed, so it is refused as unlisted
        vm.expectRevert(abi.encodeWithSelector(RhTokenNotAContract.selector, address(0xBEEF)));
        commAdmin.rhTokenSetListed(address(0xBEEF), true);
        RhCommunityTestToken empty = new RhCommunityTestToken(18);
        list(address(empty));
        vm.startPrank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhTokenNotListed.selector, address(0xBEEF)));
        comm.rhCommunityStart(address(0xBEEF), RH_GATE_TOKENS, 1);
        tok.setNoDecimals(true);
        vm.expectRevert(abi.encodeWithSelector(RhNotAToken.selector, address(tok)));
        comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, 1);
        vm.expectRevert(abi.encodeWithSelector(RhNotAToken.selector, address(empty)));
        comm.rhCommunityStart(address(empty), RH_GATE_PCT, 100);
        vm.stopPrank();
    }

    function test_StartNeedsTheFounderToHoldTheFloor() public {
        holder(1, tok, 99e18);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(tok), 99e18, 100e18));
        comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, 100e18);
    }

    function test_AnUnreadableHoldingDecidesNothing() public {
        holder(1, tok, 500e18);
        tok.setBroken(wallet(1), true);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhUnreadable.selector, address(tok)));
        comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, 100e18);
    }

    function test_TheTokensOwnerStartsItWithoutASlot() public {
        uint256 a = holder(1, tok, 0);
        tok.mint(address(0xD00D), 1_000e18);
        tok.setOwner(wallet(1));
        uint256 cid = start(1, address(tok), 100e18);
        RhCommunityMemberView memory m = views.rhCommunityMember(cid, a);
        assertTrue(m.member && m.founder);
        assertFalse(m.verified, "the dev gets the community, not a holder slot");
        assertEq(m.convictionXp, 0);
        assertEq(views.rhCommunity(cid).verifiedCount, 0);
        assertEq(views.rhCommunity(cid).memberCount, 1);
    }

    function test_StartIsThreeADayAndNeedsAnActiveAccount() public {
        uint256 a = holder(1, tok, 0);
        RhCommunityTestToken[4] memory toks;
        for (uint256 i; i < 4; ++i) {
            toks[i] = new RhCommunityTestToken(6);
            toks[i].mint(wallet(1), 10e6);
        }
        for (uint256 i; i < 3; ++i) {
            start(1, address(toks[i]), 1e6);
        }
        list(address(toks[3]));
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, a, bytes32("commnew"), (T0 / 1 days + 1) * 1 days));
        comm.rhCommunityStart(address(toks[3]), RH_GATE_TOKENS, 1e6);
        vm.warp(T0 + 1 days);
        start(1, address(toks[3]), 1e6);

        RhCommunityTestToken other = new RhCommunityTestToken(18);
        holder(2, other, 10e18);
        t.rhcTestSetReadOnly(2, uint64(T0 + 2 days));
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 2, uint64(T0 + 2 days)));
        comm.rhCommunityStart(address(other), RH_GATE_TOKENS, 1e18);
        vm.prank(address(0xF00));
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, address(0xF00)));
        comm.rhCommunityStart(address(other), RH_GATE_TOKENS, 1e18);
    }

    // ------------------------------------------------------------------
    // holdings
    // ------------------------------------------------------------------

    function test_HoldingsSumEveryLinkedWallet() public {
        uint256 a = holder(1, tok, 40e18);
        t.rhcTestLink(a, wallet(101));
        t.rhcTestLink(a, wallet(102));
        tok.mint(wallet(101), 30e18);
        tok.mint(wallet(102), 30e18);
        // any linked wallet acts for the account
        vm.prank(wallet(102));
        uint256 cid = comm.rhCommunityStart(address(tok), RH_GATE_TOKENS, 100e18);
        (bool readable, bool ok, uint256 held, uint256 needed) = views.rhCommunityHolds(cid, a);
        assertTrue(readable && ok);
        assertEq(held, 100e18);
        assertEq(needed, 100e18);
        assertEq(views.rhCommunity(cid).founder, a);
        // one broken wallet makes the whole holding unreadable, never zero
        tok.setBroken(wallet(101), true);
        (readable,, held,) = views.rhCommunityHolds(cid, a);
        assertFalse(readable);
        assertEq(held, 0);
    }

    function test_APercentFloorReadsTheLiveSupply() public {
        tok.mint(address(0xD00D), 999_000e18);
        holder(1, tok, 1_000e18); // supply 1,000,000
        uint256 cid;
        vm.prank(wallet(1));
        cid = comm.rhCommunityStart(address(tok), RH_GATE_PCT, 1_000); // 0.1 %
        assertEq(views.rhCommunity(cid).gateNeed, 1_000e18);
        holder(2, tok, 0);
        tok.move(address(0xD00D), wallet(2), 999e18);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(tok), 999e18, 1_000e18));
        comm.rhCommunityJoin(cid);
        tok.burn(address(0xD00D), 1_000e18); // supply 999,000: the floor is now 999
        assertEq(views.rhCommunity(cid).gateNeed, 999e18);
        assertTrue(join(2, cid));
    }

    function test_SendCountsTheWalletAndTheLedger() public {
        uint256 a = t.rhcTestOpen(wallet(1));
        sendToken.transfer(wallet(1), 300_000 ether);
        giveSend(wallet(1), 188_999 ether);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(sendToken), 488_999 ether, 489_000 ether));
        comm.rhCommunityJoin(SEND_COMMUNITY);
        giveSend(wallet(1), 1 ether);
        assertTrue(join(1, SEND_COMMUNITY));
        assertTrue(views.rhCommunityMember(SEND_COMMUNITY, a).verified);
        assertEq(t.rhcTestLiveCommunities(a), 1, "the official community is live: the 10x");
    }

    // ------------------------------------------------------------------
    // joining, going live (K2, K4)
    // ------------------------------------------------------------------

    function test_JoinNeedsTheFloorAndIsIdempotent() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        uint256 b = holder(2, tok, 50e18);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(tok), 50e18, 100e18));
        comm.rhCommunityJoin(cid);
        tok.mint(wallet(2), 50e18);
        assertTrue(join(2, cid));
        assertFalse(join(2, cid), "already verified: nothing changes");
        assertEq(views.rhCommunity(cid).memberCount, 2);
        assertEq(views.rhCommunity(cid).verifiedCount, 2);
        assertEq(views.rhCommunityMember(cid, b).convictionXp, 40);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhCommunityUnknown.selector, 99));
        comm.rhCommunityJoin(99);
    }

    function test_TheTenthSlotTakesItLiveAndPaysTheFounderOnce() public {
        uint256 f = holder(1, tok, 1_000e18);
        uint256 cid = start(1, address(tok), 100e18);
        for (uint256 i = 2; i <= 9; ++i) {
            holder(i, tok, 100e18);
            join(i, cid);
        }
        assertFalse(views.rhCommunity(cid).live);
        assertEq(views.rhCommunity(cid).remaining, 1);
        uint256 last = holder(10, tok, 100e18);
        vm.warp(T0 + 1 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityLive(cid, 10);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityInvite(cid, f, RH_INVITE_LIVE);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhFounderBonus(cid, f, 73_762);
        join(10, cid);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertTrue(v.live && v.founderPaid);
        assertEq(v.wentLiveAt, T0 + 1 hours);
        assertEq(v.remaining, 0);
        for (uint256 i = 1; i <= 10; ++i) {
            assertEq(t.rhcTestLiveCommunities(i), 1, "go-live grants the 10x to every verified member");
        }
        // 15,000 x the 10x stack = 150,000, clamped to the 73,762 per-event cap
        assertEq(t.rhcTestPoints(f), 73_762);
        assertEq(v.xp, 200, "only the join that found it live earns community XP");
        assertEq(views.rhCommunityMember(cid, last).convictionXp, 40);
        assertEq(v.activity, 5e18, "the first-ever join of a live community");
        assertEq(v.activityTier, 1);

        // a second community the same founder takes live pays no second bonus (one per account, ever)
        RhCommunityTestToken other = new RhCommunityTestToken(18);
        other.mint(wallet(1), 100e18);
        uint256 cid2 = start(1, address(other), 1e18);
        for (uint256 i = 2; i <= 9; ++i) {
            other.mint(wallet(i), 1e18);
            join(i, cid2);
        }
        other.mint(wallet(10), 1e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhFounderBonus(cid2, f, 0);
        join(10, cid2);
        assertEq(t.rhcTestPoints(f), 73_762);
        assertTrue(views.rhCommunity(cid2).founderPaid);
        assertEq(t.rhcTestLiveCommunities(f), 2);
    }

    function test_TheTippingJoinReReadsEverySlot() public {
        uint256 cid;
        holder(1, tok, 100e18);
        cid = start(1, address(tok), 100e18);
        for (uint256 i = 2; i <= 9; ++i) {
            holder(i, tok, 100e18);
            join(i, cid);
        }
        tok.move(wallet(5), address(0xD00D), 1); // sold a little: below the floor
        tok.setBroken(wallet(6), true); // unreadable: keeps its slot, not counted this time
        holder(10, tok, 100e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunitySlotLost(cid, 5, 100e18 - 1, 100e18);
        join(10, cid);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertFalse(v.live, "8 confirmed: one bag moved through accounts cannot tip it");
        assertEq(v.verifiedCount, 9);
        assertFalse(views.rhCommunityMember(cid, 5).verified);
        assertTrue(views.rhCommunityMember(cid, 6).verified);
        assertEq(views.rhCommunityMember(cid, 5).checkedAt, T0);

        tok.setBroken(wallet(6), false);
        holder(11, tok, 100e18);
        join(11, cid);
        assertTrue(views.rhCommunity(cid).live);
        assertEq(views.rhCommunity(cid).verifiedCount, 10);
        assertEq(t.rhcTestLiveCommunities(5), 0, "the seller missed the go-live");
        // re-joining while holding again re-verifies the same row, and now earns the 10x
        tok.mint(wallet(5), 1);
        assertTrue(join(5, cid));
        assertEq(views.rhCommunityMember(cid, 5).joinedAt, T0, "the same row");
        assertEq(t.rhcTestLiveCommunities(5), 1);
        assertEq(views.rhCommunity(cid).memberCount, 11);
    }

    function test_APendingCommunityHoldsAtMostThirtySlots() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        for (uint256 i = 2; i <= 30; ++i) {
            holder(i, tok, 100e18);
            join(i, cid);
            tok.setBroken(wallet(i), true); // never readable again: never counted
        }
        assertFalse(views.rhCommunity(cid).live);
        assertEq(views.rhCommunity(cid).verifiedCount, 30);
        holder(31, tok, 100e18);
        vm.prank(wallet(31));
        vm.expectRevert(abi.encodeWithSelector(RhPendingFull.selector, cid));
        comm.rhCommunityJoin(cid);
    }

    function test_TheSandboxNeedsNoWalletAndGrantsNo10x() public {
        uint256 v = t.rhcTestOpenVouched();
        vm.prank(operator);
        t.rhcTestRelay(v, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (SANDBOX)));
        RhCommunityMemberView memory m = views.rhCommunityMember(SANDBOX, v);
        assertTrue(m.verified, "anyone gets a sandbox slot");
        assertEq(t.rhcTestLiveCommunities(v), 0, "the sandbox never multiplies Send Power");
        assertEq(views.rhCommunity(SANDBOX).xp, 200, "the sandbox is live: XP accrues");
        // a wallet-less account cannot verify anywhere else
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhHoldingTooLow.selector, address(sendToken), 0, 489_000 ether));
        t.rhcTestRelay(v, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (SEND_COMMUNITY)));
    }

    // ------------------------------------------------------------------
    // leaving
    // ------------------------------------------------------------------

    function test_LeaveDropsTheSlotButNeverTheLiveStatusOrTheBonus() public {
        uint256 cid = liveCommunity(1);
        uint256 f = 1;
        uint256 paid = t.rhcTestPoints(f);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityLeft(cid, 4, true);
        vm.prank(wallet(4));
        assertTrue(comm.rhCommunityLeave(cid));
        assertEq(t.rhcTestLiveCommunities(4), 0);
        vm.prank(wallet(1));
        assertTrue(comm.rhCommunityLeave(cid), "the founder may leave");
        RhCommunityView memory v = views.rhCommunity(cid);
        assertTrue(v.live, "never un-goes-live");
        assertEq(v.memberCount, 8);
        assertEq(v.verifiedCount, 8);
        assertEq(t.rhcTestPoints(f), paid, "never claws back the founder bonus");
        assertFalse(views.rhCommunityMember(cid, 4).member);
        assertEq(views.rhCommunitiesOf(4).length, 0);
        vm.prank(wallet(4));
        assertFalse(comm.rhCommunityLeave(cid), "not a member: nothing to do");
        // the conviction went with the row, and the join's conviction is paid once ever
        assertEq(views.rhCommunityMember(cid, 4).convictionXp, 0);
        join(4, cid);
        assertEq(views.rhCommunityMember(cid, 4).convictionXp, 0);
        assertEq(views.rhCommunityMember(cid, 4).joinedAt, T0);
        assertEq(t.rhcTestLiveCommunities(4), 1);
    }

    function test_JoinAndLeaveShareThirtyPerTenMinutes() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        uint256 b = holder(2, tok, 100e18);
        for (uint256 i; i < 15; ++i) {
            join(2, cid);
            vm.prank(wallet(2));
            comm.rhCommunityLeave(cid);
        }
        vm.prank(wallet(2));
        uint256 window = 10 minutes;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, b, bytes32("commjoin"), (T0 / window + 1) * window));
        comm.rhCommunityJoin(cid);
        vm.warp(T0 + 10 minutes);
        assertTrue(join(2, cid));
    }

    function test_AReadOnlyAccountMayLeaveButNotJoin() public {
        uint256 cid = liveCommunity(1);
        t.rhcTestSetReadOnly(3, uint64(T0 + 1 days));
        vm.prank(wallet(3));
        assertTrue(comm.rhCommunityLeave(cid));
        vm.prank(wallet(3));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 3, uint64(T0 + 1 days)));
        comm.rhCommunityJoin(cid);
    }

    // ------------------------------------------------------------------
    // lazy re-checks (K3)
    // ------------------------------------------------------------------

    function test_RecheckEndsTheSlotOfASeller() public {
        uint256 cid = liveCommunity(1);
        tok.move(wallet(3), address(0xD00D), 60e18);
        vm.warp(T0 + 5 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunitySlotLost(cid, 3, 40e18, 100e18);
        vm.prank(address(0xA11)); // anyone
        assertFalse(comm.rhRecheck(3, space(RH_SPACE_COMMUNITY, cid)));
        RhCommunityMemberView memory m = views.rhCommunityMember(cid, 3);
        assertTrue(m.member);
        assertFalse(m.verified);
        assertEq(m.checkedAt, T0 + 5 hours);
        assertEq(views.rhCommunity(cid).verifiedCount, 9);
        assertEq(t.rhcTestLiveCommunities(3), 0);
        assertFalse(comm.rhRecheck(3, space(RH_SPACE_COMMUNITY, cid)), "no slot: nothing to check");
        // a holder keeps the slot and is stamped
        assertTrue(comm.rhRecheck(4, space(RH_SPACE_HOLDERS, cid)));
        assertEq(views.rhCommunityMember(cid, 4).checkedAt, T0 + 5 hours);
        // an unreadable holding decides nothing
        tok.setBroken(wallet(5), true);
        vm.warp(T0 + 6 hours);
        assertTrue(comm.rhRecheck(5, space(RH_SPACE_COMMUNITY, cid)));
        assertEq(views.rhCommunityMember(cid, 5).checkedAt, T0);
        assertTrue(views.rhCommunityMember(cid, 5).verified);
        // unknown spaces and communities
        assertFalse(comm.rhRecheck(5, space(9, cid)));
        assertFalse(comm.rhRecheck(5, space(RH_SPACE_COMMUNITY, 99)));
    }

    function test_UnlinkingAWalletShowsAtOnceAndARecheckSettlesIt() public {
        uint256 cid = liveCommunity(1);
        uint256 a = holder(20, tok, 50e18);
        t.rhcTestLink(a, wallet(21));
        tok.mint(wallet(21), 50e18);
        join(20, cid);
        assertTrue(views.rhSpaceCanPost(space(RH_SPACE_COMMUNITY, cid), a));
        t.rhcTestUnlink(a, wallet(21));
        assertFalse(views.rhSpaceCanPost(space(RH_SPACE_COMMUNITY, cid), a), "every check reads the wallets linked now");
        assertTrue(views.rhCommunityMember(cid, a).verified, "the stored slot waits for a re-check");
        comm.rhRecheck(a, space(RH_SPACE_COMMUNITY, cid));
        assertFalse(views.rhCommunityMember(cid, a).verified);
        assertEq(t.rhcTestLiveCommunities(a), 0);
    }

    function test_PendingCommunitiesAreRecheckedToo() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        tok.burn(wallet(1), 1);
        assertFalse(comm.rhRecheck(1, space(RH_SPACE_COMMUNITY, cid)));
        assertEq(views.rhCommunity(cid).verifiedCount, 0);
        assertEq(t.rhcTestLiveCommunities(1), 0, "a pending community never granted the 10x, so none is taken");
    }

    // ------------------------------------------------------------------
    // relays and the owner's levers
    // ------------------------------------------------------------------

    function test_TheOperatorRelaysJoinsAndLeaves() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        uint256 b = holder(2, tok, 100e18);
        vm.prank(operator);
        t.rhcTestRelay(b, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (cid)));
        assertTrue(views.rhCommunityMember(cid, b).verified);
        vm.prank(operator);
        t.rhcTestRelay(b, abi.encodeCall(RhCommunityFacet.rhCommunityLeave, (cid)));
        assertFalse(views.rhCommunityMember(cid, b).member);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, address(0xBAD)));
        t.rhcTestRelay(b, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (cid)));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhCommunityTestNotRelayable.selector, RhCommunityFacet.rhRecheck.selector));
        t.rhcTestRelay(b, abi.encodeCall(RhCommunityFacet.rhRecheck, (b, space(RH_SPACE_COMMUNITY, cid))));
    }

    function test_TheOwnerOpensHouseCommunities() public {
        RhCommunityTestToken gwc = new RhCommunityTestToken(18);
        gwc.mint(address(0xD00D), 1_000_000e18);
        vm.prank(address(0xBAD));
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, address(0xBAD), owner));
        commAdmin.rhCommunityOwnerOpen(address(gwc), RH_GATE_PCT, 100, false);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_TOKENS, 1));
        commAdmin.rhCommunityOwnerOpen(address(0x5A5A), RH_GATE_TOKENS, 1, true);
        uint256 cid = commAdmin.rhCommunityOwnerOpen(address(gwc), RH_GATE_PCT, 100, false);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertTrue(v.live && v.official && v.founderPaid);
        assertEq(v.founder, 0);
        assertEq(v.gateNeed, 100e18);
        uint256 sb = commAdmin.rhCommunityOwnerOpen(address(0x5A5A), RH_GATE_NONE, 0, true);
        assertTrue(views.rhCommunity(sb).sandbox);
        vm.expectRevert(abi.encodeWithSelector(RhBadGate.selector, RH_GATE_NONE, 0));
        commAdmin.rhCommunitySetOfficial(sb, true);
    }

    function test_MakingAPendingCommunityOfficialTakesItLive() public {
        holder(1, tok, 100e18);
        uint256 cid = start(1, address(tok), 100e18);
        holder(2, tok, 100e18);
        join(2, cid);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityOfficialSet(cid, true);
        commAdmin.rhCommunitySetOfficial(cid, true);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertTrue(v.live && v.official && v.founderPaid);
        assertEq(t.rhcTestLiveCommunities(1), 1);
        assertEq(t.rhcTestLiveCommunities(2), 1);
        assertEq(t.rhcTestPoints(1), 0, "an official community pays no founder bonus");
        holder(3, tok, 100e18);
        join(3, cid);
        assertEq(t.rhcTestPoints(1), 0);
        commAdmin.rhCommunitySetOfficial(cid, false);
        assertFalse(views.rhCommunity(cid).official);
        assertTrue(views.rhCommunity(cid).live);
    }

    function test_PauseStopsJoinsNotLeaves() public {
        uint256 cid = liveCommunity(1);
        admin.adminSetPaused(MODULE, true);
        holder(20, tok, 100e18);
        vm.prank(wallet(20));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        comm.rhCommunityJoin(cid);
        vm.prank(wallet(3));
        assertTrue(comm.rhCommunityLeave(cid));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        comm.rhRecheck(4, space(RH_SPACE_COMMUNITY, cid));
    }

    // ------------------------------------------------------------------
    // the roster (K8)
    // ------------------------------------------------------------------

    function test_TheRosterPages() public {
        uint256 cid = liveCommunity(1);
        (RhCommunityMemberView[] memory list, uint256 total) = views.rhCommunityMembers(cid, 0, 4);
        assertEq(total, 10);
        assertEq(list.length, 4);
        assertEq(list[0].account, 1);
        assertTrue(list[0].founder);
        assertEq(list[3].account, 4);
        (list,) = views.rhCommunityMembers(cid, 8, 500);
        assertEq(list.length, 2);
        assertEq(list[1].account, 10);
        assertEq(list[1].convictionXp, 40);
        assertEq(list[1].convictionLevel, 1);
        (list,) = views.rhCommunityMembers(cid, 10, 5);
        assertEq(list.length, 0);
        // leaving swaps the last member into the gap
        vm.prank(wallet(2));
        comm.rhCommunityLeave(cid);
        (list, total) = views.rhCommunityMembers(cid, 0, 3);
        assertEq(total, 9);
        assertEq(list[1].account, 10);
    }

    function test_ConvictionTitles() public view {
        assertEq(views.rhConvictionTitle(1), "Newcomer");
        assertEq(views.rhConvictionTitle(5), "Curious");
        assertEq(views.rhConvictionTitle(14), "Curious");
        assertEq(views.rhConvictionTitle(15), "Committed");
        assertEq(views.rhConvictionTitle(30), "Regular");
        assertEq(views.rhConvictionTitle(45), "Faithful");
        assertEq(views.rhConvictionTitle(60), "Devotee");
        assertEq(views.rhConvictionTitle(75), "Zealot");
        assertEq(views.rhConvictionTitle(90), "True Believer");
        assertEq(views.rhConvictionTitle(99), unicode"Ride-or-Die 🪦");
    }
}
