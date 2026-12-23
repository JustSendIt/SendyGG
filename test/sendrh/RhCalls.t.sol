// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount, RhReadOnly, RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_SEND_CALL} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {RhCallsFacet} from "../../contracts/sendrh/RhCallsFacet.sol";
import {RhCallsHopFacet} from "../../contracts/sendrh/RhCallsHopFacet.sol";
import {RhCallsReactFacet} from "../../contracts/sendrh/RhCallsReactFacet.sol";
import {RhCallsSettleFacet} from "../../contracts/sendrh/RhCallsSettleFacet.sol";
import {RhCallsInit} from "../../contracts/sendrh/init/RhCallsInit.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Factory, MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";
import {
    RhCallsFixture, RhCallsFakePair, RhCallsMockHooksFacet, RhCallsMockSquadsFacet
} from "./RhCallsFixture.sol";

/// @dev Making a Send Call (C1), the daily allowance and spam trap (C2), the
///      relay, squads and the optional hooks.
contract RhCallsTest is RhCallsFixture {
    function setUp() public {
        setUpCalls();
    }

    // ------------------------------------------------------------------
    // init and configuration
    // ------------------------------------------------------------------

    function test_InitSetsWethFloorsFactoryAndRelayableActions() public view {
        RhCallsConfigView memory c = views.rhCallsConfig();
        assertEq(c.weth, address(weth));
        assertEq(c.minLiquidity, 0.74 ether, "$2,000 at $2,700/ETH, both sides");
        assertEq(c.rugLiquidity, 0.037 ether, "$100");
        assertEq(c.depthPerX, 0.185 ether, "$500 per X");
        assertEq(c.observationGap, 15 minutes);
        assertEq(c.observationRing, 96);
        assertEq(c.entryWindow, 15 minutes);
        assertEq(c.hourWindow, 1 hours);
        assertEq(c.maxInterval, 2 hours);
        assertEq(c.settleMaxSteps, 96);
        assertEq(c.callPointsCap, 737_627, "xpForLevel(70)");
        assertEq(c.hopPointsCap, 184_407);
        assertTrue(views.rhCallsFactoryAllowed(address(factory)));
        assertTrue(acct.rhCallsTestRelayable(RhCallsFacet.rhCall.selector));
        assertTrue(acct.rhCallsTestRelayable(RhCallsHopFacet.rhHop.selector));
        assertTrue(acct.rhCallsTestRelayable(RhCallsReactFacet.rhHopReact.selector));
        assertTrue(acct.rhCallsTestRelayable(RhCallsReactFacet.rhHopComment.selector));
        assertFalse(acct.rhCallsTestRelayable(RhCallsSettleFacet.rhSettleCall.selector), "settling needs no account");
        assertFalse(acct.rhCallsTestRelayable(RhCallsSettleFacet.rhObserve.selector));
    }

    function test_InitRunsOnceOnlyByDelegatecallAndNeedsWeth() public {
        RhCallsInit again = new RhCallsInit();
        vm.expectRevert(RhCallsAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhCallsInit.initRhCalls, (address(weth), address(0))));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhCalls(address(weth), address(0));

        setUpSend(); // a fresh diamond
        cutIn(address(new RhCallsSettleFacet()), settleSelectors(), address(0), "");
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new RhCallsFacet()), ADD, callsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhCallsHopFacet()), ADD, hopSelectors());
        vm.expectRevert(RhCallsZeroAddress.selector);
        cutIn(cuts, address(again), abi.encodeCall(RhCallsInit.initRhCalls, (address(0), address(factory))));
    }

    function test_OwnerNamesFactoriesAndFloors() public {
        MockV2Factory other = new MockV2Factory();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallFactorySet(address(other), true);
        settle.rhCallsSetFactory(address(other), true);
        assertTrue(views.rhCallsFactoryAllowed(address(other)));
        vm.expectRevert(RhCallsSameValue.selector);
        settle.rhCallsSetFactory(address(other), true);
        vm.expectRevert(RhCallsZeroAddress.selector);
        settle.rhCallsSetFactory(address(0), true);
        settle.rhCallsSetFactory(address(other), false);
        assertFalse(views.rhCallsFactoryAllowed(address(other)));

        settle.rhCallsSetFloors(1 ether, 0.1 ether, 0.5 ether);
        RhCallsConfigView memory c = views.rhCallsConfig();
        assertEq(c.minLiquidity, 1 ether);
        assertEq(c.rugLiquidity, 0.1 ether);
        assertEq(c.depthPerX, 0.5 ether);
        vm.expectRevert(RhCallsBadFloors.selector);
        settle.rhCallsSetFloors(0, 0, 1);
        vm.expectRevert(RhCallsBadFloors.selector);
        settle.rhCallsSetFloors(1 ether, 2 ether, 1);
        vm.expectRevert(RhCallsBadFloors.selector);
        settle.rhCallsSetFloors(1 ether, 0, 0);

        vm.prank(alice);
        vm.expectRevert();
        settle.rhCallsSetFactory(address(other), true);
        vm.prank(alice);
        vm.expectRevert();
        settle.rhCallsSetFloors(1 ether, 0, 1);
    }

    // ------------------------------------------------------------------
    // making a call
    // ------------------------------------------------------------------

    function test_CallRecordsTheCallAndPaysTheOpeningAward() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallMade(1, aliceId, address(meme), address(pair), 0, NOTE, 0, false, 120);
        assertEq(_call(alice), 1);
        assertEq(views.rhCallCount(), 1);
        assertEq(views.rhCallOf(aliceId, address(meme), 0), 1);
        assertEq(views.rhCallsOfCount(aliceId), 1);
        assertEq(views.rhCallsOf(aliceId, 0, 10)[0], 1);

        // send_call 120 × size 1, once per token per caller, counted against the kind's daily cap
        assertEq(_points(aliceId), 120);
        assertTrue(acct.rhCallsTestRefSpent(LibRhCalls.ref(LibRhCalls.TAG_CALLOPEN, aliceId, uint256(uint160(address(meme))))));
        assertEq(acct.rhCallsTestDayCount(aliceId, RH_SEND_CALL), 1);

        RhCallView memory v = views.rhCallInfo(1);
        assertEq(v.id, 1);
        assertEq(v.account, aliceId);
        assertEq(v.squad, 0);
        assertEq(v.token, address(meme));
        assertEq(v.pair, address(pair));
        assertEq(v.createdAt, T0);
        assertEq(v.noteHash, NOTE);
        assertEq(v.noteLen, NOTE_LEN);
        assertEq(v.postId, 0, "rhSocial not cut in");
        assertFalse(v.noDyor);
        assertFalse(v.entryFixed, "the entry window is open for 15 minutes");
        assertEq(v.entry, 0);
        assertEq(v.grade, bytes1("-"));
        assertEq(v.pointsPaid, 120, "the opening award comes out of the call's budget");
        assertEq(v.senders, 0);

        // the call observed its pair (the first sight registers it)
        RhPairView memory p = views.rhPairInfo(address(pair));
        assertTrue(p.registered);
        assertEq(p.token, address(meme));
        assertEq(p.tokenIs0, pair.token0() == address(meme));
        assertEq(p.factory, address(factory));
        assertEq(p.count, 1);
        assertEq(p.latest.timestamp, T0);
        // the pool was minted this very second: its k is not trusted (carried, and none yet)
        assertEq(p.latest.flags, LibRhCalls.OBS_FIRST | LibRhCalls.OBS_CARRIED_K);
        assertEq(p.latest.rootK, 0);
        assertEq(p.nextObserveAt, T0 + GAP);

        RhCallAllowanceView memory a = views.rhCallAllowance(aliceId);
        assertEq(a.base, 5);
        assertEq(a.earned, 5);
        assertEq(a.diamondLevel, 0, "Diamond Hands stays on SendRH.com");
        assertEq(a.limit, 5);
        assertEq(a.used, 1);
        assertEq(a.remaining, 4);
        assertEq(a.resetAt, 0);
        assertFalse(a.evalDue, "judged at this call");
        assertEq(a.unscored, 1);
    }

    function test_ACallWithoutTheDetailIsMarkedNoDyor() public {
        vm.prank(alice);
        uint256 id = calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, false);
        assertTrue(views.rhCallInfo(id).noDyor);
    }

    function test_CallRefusesBadTokensAndNotes() public {
        vm.startPrank(alice);
        vm.expectRevert(RhCallsZeroAddress.selector);
        calls.rhCall(address(0), address(pair), NOTE, NOTE_LEN, 0, true);
        vm.expectRevert(abi.encodeWithSelector(RhCallsBaseAsset.selector, address(weth)));
        calls.rhCall(address(weth), address(pair), NOTE, NOTE_LEN, 0, true);
        vm.expectRevert(RhCallsEmptyText.selector);
        calls.rhCall(address(meme), address(pair), bytes32(0), 0, 0, true);
        vm.expectRevert(abi.encodeWithSelector(RhCallsTextTooLong.selector, 841, 840));
        calls.rhCall(address(meme), address(pair), NOTE, 841, 0, true);
        calls.rhCall(address(meme), address(pair), NOTE, 840, 0, true);
        vm.stopPrank();
    }

    function test_CallRefusesPairsThatAreNotTheFactorysWethPair() public {
        TestMemeToken other = new TestMemeToken("Other", "OTH", 18, 1e40, address(this));
        acct.rhCallsTestList(address(other), true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotAPair.selector, stranger));
        calls.rhCall(address(meme), stranger, NOTE, NOTE_LEN, 0, true);

        // a look-alike naming the real factory
        RhCallsFakePair fake = new RhCallsFakePair(address(factory), address(meme), address(weth));
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotFactoryPair.selector, address(fake), address(factory)));
        calls.rhCall(address(meme), address(fake), NOTE, NOTE_LEN, 0, true);
        vm.stopPrank();

        // a real pair from a factory the owner has not named
        MockV2Factory unnamed = new MockV2Factory();
        address elsewhere = unnamed.createPair(address(meme), address(weth));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsUnknownFactory.selector, address(unnamed)));
        calls.rhCall(address(meme), elsewhere, NOTE, NOTE_LEN, 0, true);

        // the right factory, but no WETH in it
        address noWeth = factory.createPair(address(meme), address(other));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotWethPair.selector, noWeth));
        calls.rhCall(address(meme), noWeth, NOTE, NOTE_LEN, 0, true);

        // the pair is another token's
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsTokenMismatch.selector, address(other), address(meme)));
        calls.rhCall(address(other), address(pair), NOTE, NOTE_LEN, 0, true);
    }

    function test_CallNeedsALivePriceAndAPoolPastTheFloor() public {
        TestMemeToken empty = new TestMemeToken("Empty", "EMP", 18, 1e40, address(this));
        MockV2Pair emptyPair = _newPool(empty, 0, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNoPrice.selector, address(emptyPair)));
        calls.rhCall(address(empty), address(emptyPair), NOTE, NOTE_LEN, 0, true);

        // 0.3 WETH a side is a 0.6-WETH pool: under the $2,000 floor
        TestMemeToken thin = new TestMemeToken("Thin", "THN", 18, 1e40, address(this));
        MockV2Pair thinPair = _newPool(thin, 0.3 ether, 300_000 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsThinPool.selector, 0.6 ether, 0.74 ether));
        calls.rhCall(address(thin), address(thinPair), NOTE, NOTE_LEN, 0, true);

        // exactly at the floor passes
        TestMemeToken edge = new TestMemeToken("Edge", "EDG", 18, 1e40, address(this));
        MockV2Pair edgePair = _newPool(edge, 0.37 ether, 370_000 ether);
        assertEq(_call(alice, address(edge), address(edgePair)), 1);
    }

    function test_CallRefusesYourOwnToken() public {
        meme.transferOwnership(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsOwnToken.selector, address(meme), alice));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
        // any linked wallet counts
        address second = makeAddr("alice-second");
        acct.rhCallsTestLink(aliceId, second);
        vm.prank(alice);
        meme.transferOwnership(second);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsOwnToken.selector, address(meme), second));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
        // someone else may call it, and a renounced token is nobody's
        assertEq(_call(bob), 1);
        vm.prank(second);
        meme.transferOwnership(address(0));
        assertEq(_call(alice), 2);
    }

    function test_OneCallPerTokenPerCallerPerSquad() public {
        assertEq(_call(alice), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsDuplicate.selector, 1));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
        assertEq(_call(bob), 2, "another caller may call the same token");
        (TestMemeToken t2, MockV2Pair p2) = _newToken("T2");
        assertEq(_call(alice, address(t2), address(p2)), 3);
    }

    function test_CallNeedsAnActiveAccount() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
        uint64 until = uint64(T0 + 1 days);
        acct.rhCallsTestSetReadOnly(aliceId, until);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, until));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
    }

    function test_PausedModuleRefusesEveryWrite() public {
        admin.adminSetPaused(LibRhCalls.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhCalls.MODULE));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 0, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhCalls.MODULE));
        settle.rhObserve(address(pair));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhCalls.MODULE));
        settle.rhSettleCall(1);
        admin.adminSetPaused(LibRhCalls.MODULE, false);
        assertEq(_call(alice), 1);
    }

    // ------------------------------------------------------------------
    // the daily allowance and the spam trap (C2)
    // ------------------------------------------------------------------

    /// @dev Every daily thing resets at 00:00 UTC (the owner, 2026-12-13): the allowance counts the UTC day's calls.
    function test_FiveCallsAUtcDayThenAWholeAllowanceAtMidnight() public {
        uint256 midnight = (T0 / 1 days + 1) * 1 days;
        address[7] memory tokens;
        address[7] memory pairs;
        for (uint256 i; i < 7; ++i) {
            (TestMemeToken t, MockV2Pair p) = _newToken("T");
            tokens[i] = address(t);
            pairs[i] = address(p);
        }
        uint256 from = midnight - 10 hours;
        for (uint256 i; i < 5; ++i) {
            vm.warp(from + i * 2 hours); // two hours apart: no spam
            _call(alice, tokens[i], pairs[i]);
        }
        vm.warp(midnight - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsDailyLimit.selector, 5, 5, midnight));
        calls.rhCall(tokens[5], pairs[5], NOTE, NOTE_LEN, 0, true);
        RhCallAllowanceView memory a = views.rhCallAllowance(aliceId);
        assertEq(a.remaining, 0);
        assertEq(a.resetAt, midnight);
        assertFalse(a.evalDue, "judged once today");

        // 00:00 UTC: all five are back, two hours after the last call
        vm.warp(midnight);
        a = views.rhCallAllowance(aliceId);
        assertEq(a.used, 0);
        assertEq(a.remaining, 5);
        assertEq(a.resetAt, 0);
        assertTrue(a.evalDue, "and the day's judgement is due");
        _call(alice, tokens[5], pairs[5]);
        a = views.rhCallAllowance(aliceId);
        assertEq(a.used, 1);
        assertEq(a.earned, 5, "no call has matured: nothing to judge");
        assertFalse(a.evalDue);

        // the next day the day-old calls are judged first. They have no entry (nobody observed their pairs
        // again), so they are duds: 5 -> 4
        vm.warp(midnight + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallLimitJudged(aliceId, 4, false);
        _call(alice, tokens[6], pairs[6]);
        a = views.rhCallAllowance(aliceId);
        assertEq(a.earned, 4);
        assertEq(a.used, 1, "only today's");
        assertTrue(views.rhCallInfo(1).scored);
        assertTrue(views.rhCallInfo(6).scored, "the call at midnight is a day old too");
        assertFalse(views.rhCallInfo(7).scored);
    }

    function test_SpamTrapWithoutTheStrikeHookOnlyEmits() public {
        address[5] memory tokens;
        address[5] memory pairs;
        for (uint256 i; i < 5; ++i) {
            (TestMemeToken t, MockV2Pair p) = _newToken("T");
            tokens[i] = address(t);
            pairs[i] = address(p);
        }
        for (uint256 i; i < 4; ++i) {
            vm.warp(T0 + i * 10 minutes);
            _call(alice, tokens[i], pairs[i]);
        }
        vm.warp(T0 + 40 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallSpam(aliceId, false);
        _call(alice, tokens[4], pairs[4]);
    }

    function test_SpamTrapFlagsThroughRhAccounts() public {
        cutHooks();
        address[3] memory tokens;
        address[3] memory pairs;
        for (uint256 i; i < 3; ++i) {
            (TestMemeToken t, MockV2Pair p) = _newToken("T");
            tokens[i] = address(t);
            pairs[i] = address(p);
        }
        acct.rhCallsTestSetEarned(aliceId, 3); // an allowance of three is the smallest the trap watches
        _call(alice, tokens[0], pairs[0]);
        vm.warp(T0 + 30 minutes);
        _call(alice, tokens[1], pairs[1]);
        vm.warp(T0 + 59 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallSpam(aliceId, true);
        _call(alice, tokens[2], pairs[2]);
        RhCallsMockHooksFacet.Seen memory seen = RhCallsMockHooksFacet(diamond).rhCallsTestSeen();
        assertEq(seen.flags, 1);
        assertEq(seen.flagged, aliceId);
        assertEq(seen.reason, LibRhCalls.SPAM_REASON);
    }

    function test_SpamTrapSparesSmallAllowancesAndSlowCallers() public {
        address[4] memory tokens;
        address[4] memory pairs;
        for (uint256 i; i < 4; ++i) {
            (TestMemeToken t, MockV2Pair p) = _newToken("T");
            tokens[i] = address(t);
            pairs[i] = address(p);
        }
        // an allowance of two used in a minute: never punished
        acct.rhCallsTestSetEarned(bobId, 2);
        vm.recordLogs();
        _call(bob, tokens[0], pairs[0]);
        vm.warp(T0 + 1 minutes);
        _call(bob, tokens[1], pairs[1]);
        _assertNoSpam();
        // three used over exactly an hour: not a burst
        acct.rhCallsTestSetEarned(carolId, 3);
        uint256 start = block.timestamp;
        _call(carol, tokens[0], pairs[0]);
        vm.warp(start + 30 minutes);
        _call(carol, tokens[1], pairs[1]);
        vm.warp(start + 1 hours);
        vm.recordLogs();
        _call(carol, tokens[2], pairs[2]);
        _assertNoSpam();
    }

    function _assertNoSpam() internal view {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics[0] != IRhCallsEvents.RhCallSpam.selector, "no spam flag");
        }
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    function test_TheOperatorRelaysACallForTheAccount() public {
        bytes memory data = abi.encodeCall(RhCallsFacet.rhCall, (address(meme), address(pair), NOTE, NOTE_LEN, 0, true));
        vm.prank(operator);
        bytes memory ret = acct.rhCallsTestRelay(aliceId, data);
        assertEq(abi.decode(ret, (uint256)), 1);
        assertEq(views.rhCallInfo(1).account, aliceId, "the account, not the operator");
        assertEq(_points(aliceId), 120);

        // the own-token rule reads the account's wallets, not the sender
        (TestMemeToken t2, MockV2Pair p2) = _newToken("T2");
        t2.transferOwnership(bob);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhCallsOwnToken.selector, address(t2), bob));
        acct.rhCallsTestRelay(bobId, abi.encodeCall(RhCallsFacet.rhCall, (address(t2), address(p2), NOTE, NOTE_LEN, 0, true)));

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        acct.rhCallsTestRelay(aliceId, data);
        vm.prank(operator);
        vm.expectRevert();
        acct.rhCallsTestRelay(aliceId, abi.encodeCall(RhCallsSettleFacet.rhSettleCall, (1)));
    }

    // ------------------------------------------------------------------
    // squads (Q4) and the optional hooks
    // ------------------------------------------------------------------

    function test_SquadCallsWaitForTheSquadHooks() public {
        vm.prank(alice);
        vm.expectRevert(RhCallsSquadsUnavailable.selector);
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
    }

    function test_ASquadCallPaysTheSquadAndIsItsOwnCall() public {
        cutSquads();
        RhCallsMockSquadsFacet sq = RhCallsMockSquadsFacet(diamond);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSquadMember.selector, 7, aliceId));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        uint256 huge = uint256(type(uint64).max) + 1;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSquadMember.selector, huge, aliceId));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, huge, true);

        sq.rhCallsTestSetMember(7, aliceId, true);
        vm.prank(alice);
        uint256 id = calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        assertEq(_points(aliceId), 0, "the person earns nothing from a squad call");
        (uint256 xp, uint256 credits) = sq.rhCallsTestSquadXp(7);
        assertEq(xp, 120, "the squad gets the opening award, flat");
        assertEq(credits, 1);
        assertEq(views.rhCallInfo(id).squad, 7);
        assertEq(views.rhCallInfo(id).pointsPaid, 120);
        assertEq(views.rhCallOf(aliceId, address(meme), 7), id);

        // the same token in public is a different call, with its own opening award
        assertEq(_call(alice), id + 1);
        assertEq(_points(aliceId), 120);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsDuplicate.selector, id));
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
    }

    function test_HooksPostTheCallAndCreditTheCommunity() public {
        cutHooks();
        cutSquads();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallMade(1, aliceId, address(meme), address(pair), 0, NOTE, 101, false, 120);
        _call(alice);
        RhCallsMockHooksFacet.Seen memory seen = RhCallsMockHooksFacet(diamond).rhCallsTestSeen();
        assertEq(seen.posts, 1);
        assertEq(seen.author, aliceId);
        assertEq(seen.kind, 3, "RH_POST_CALL");
        assertEq(seen.link, 1);
        assertEq(seen.space, 0, "the public wall");
        assertEq(seen.hash, NOTE);
        assertEq(seen.len, NOTE_LEN);
        assertEq(views.rhCallInfo(1).postId, 101);
        assertEq(seen.community, 1);
        assertEq(seen.token, address(meme));
        assertEq(seen.caller, aliceId);
        assertEq(seen.callId, 1);

        // a squad call posts privately in the squad, and never scores for a community
        RhCallsMockSquadsFacet(diamond).rhCallsTestSetMember(7, bobId, true);
        vm.prank(bob);
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        seen = RhCallsMockHooksFacet(diamond).rhCallsTestSeen();
        assertEq(seen.posts, 2);
        assertEq(seen.space, (uint256(2) << 248) | 7);
        assertEq(seen.community, 1);
    }
}
