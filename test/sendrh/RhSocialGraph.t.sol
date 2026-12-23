// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhSocialFixture} from "./RhSocialFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {LibRhAccounts, RhReadOnly, RhUnknownAccount, RhNoAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_FOLLOW, RH_BE_FOLLOWED, RH_WATCH_TOKEN} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhSocialMockFactory, RhSocialMockPair} from "./RhSocialMocks.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";

/// @dev Follows, Conviction Plays and the watchlist.
contract RhSocialGraphTest is RhSocialFixture {
    RhSocialMockFactory internal factory;
    address internal weth;
    address internal usdg;
    address internal token;
    RhSocialMockPair internal pair;

    function setUp() public {
        setUpSocial();
        factory = new RhSocialMockFactory();
        weth = newToken();
        usdg = newToken();
        token = newToken();
        graph.rhSocialSetPairSource(address(factory));
        graph.rhSocialSetQuote(weth, true);
        graph.rhSocialSetQuote(usdg, true);
        pair = pairFor(factory, token, weth, 1_000_000e18, 10e18); // 1e-5 WETH a token
    }

    // ------------------------------------------------------------------
    // follows
    // ------------------------------------------------------------------

    function test_FollowTogglesAndPaysBothSidesOnce() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhFollowed(aliceId, bobId, true, 1);
        assertTrue(follow(alice, bobId));
        assertEq(views.rhSocialFollowSince(aliceId, bobId), T0);
        assertEq(profile(aliceId).following, 1);
        assertEq(profile(bobId).followers, 1);
        assertEq(pts(aliceId), 18, "follow");
        assertEq(pts(bobId), 15, "be_followed");
        assertTrue(spent("follow", aliceId, bobId));
        assertTrue(spent("befollowed", aliceId, bobId));

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhFollowed(aliceId, bobId, false, 0);
        assertFalse(follow(alice, bobId));
        assertEq(views.rhSocialFollowSince(aliceId, bobId), 0);
        assertEq(profile(aliceId).following, 0);
        assertEq(profile(bobId).followers, 0);
        vm.warp(T0 + 5);
        assertTrue(follow(alice, bobId));
        assertEq(views.rhSocialFollowSince(aliceId, bobId), T0 + 5);
        assertEq(pts(aliceId), 18, "once per followee ever");
        assertEq(pts(bobId), 15);
        follow(bob, aliceId);
        assertEq(profile(aliceId).followers, 1);
        assertEq(profile(bobId).following, 1);
    }

    function test_FollowRules() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialSelfFollow.selector, aliceId));
        graph.rhSocialFollow(aliceId);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        graph.rhSocialFollow(99);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 0));
        graph.rhSocialFollow(0);
        acct.rhSocialTestSetReadOnly(aliceId, uint64(T0 + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(T0 + 1 days)));
        graph.rhSocialFollow(bobId);
    }

    function test_FollowRateLimitIsThirtyAMinute() public {
        for (uint256 i; i < 15; ++i) {
            follow(alice, bobId);
            follow(alice, bobId);
        }
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_FOLLOW, T0 + 60));
        graph.rhSocialFollow(bobId);
        vm.warp(T0 + 60);
        follow(alice, bobId);
    }

    function test_FollowAndBeFollowedAreCappedAtTenADay() public {
        (address[] memory fans, uint256[] memory ids) = openMany(11);
        for (uint256 i; i < 11; ++i) follow(alice, ids[i]);
        assertEq(pts(aliceId), 10 * 18, "follow: 10 a day");
        assertEq(acct.rhSocialTestDayCount(aliceId, RH_FOLLOW), 10);
        assertEq(profile(aliceId).following, 11, "the follow itself always lands");
        for (uint256 i; i < 11; ++i) follow(fans[i], bobId);
        assertEq(pts(bobId), 10 * 15, "be_followed: 10 a day");
        assertEq(acct.rhSocialTestDayCount(bobId, RH_BE_FOLLOWED), 10);
        assertEq(profile(bobId).followers, 11);
    }

    // ------------------------------------------------------------------
    // Conviction Plays
    // ------------------------------------------------------------------

    function test_PinSetsTheBaselineFromThePair() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPinned(aliceId, token, address(pair), weth, 1_000_000e18, 10e18, uint64(T0), false);
        vm.prank(alice);
        assertTrue(graph.rhSocialPin(token, weth));
        RhPinView memory v = views.rhSocialPinOf(aliceId, token);
        assertEq(v.token, token);
        assertEq(v.pinnedAt, T0);
        assertEq(v.baselineAt, T0);
        assertEq(v.pair, address(pair));
        assertEq(v.quote, weth);
        assertEq(v.reserveToken, 1_000_000e18);
        assertEq(v.reserveQuote, 10e18);
        assertEq(profile(aliceId).pins, 1);
        assertEq(pts(aliceId), 0, "pins pay nothing");
        (bool ok, int256 x) = views.rhSocialPinX(aliceId, token);
        assertTrue(ok);
        assertEq(x, 0);

        setReserves(pair, token, 500_000e18, 20e18, uint32(block.timestamp), 0); // price ×4
        (ok, x) = views.rhSocialPinX(aliceId, token);
        assertEq(x, 3e18, "+300% = 3x, the site's callX");
        setReserves(pair, token, 2_000_000e18, 5e18, uint32(block.timestamp), 0); // price ÷4
        (ok, x) = views.rhSocialPinX(aliceId, token);
        assertEq(x, -0.75e18);
    }

    function test_PinRecordsTheCumulativePriceNow() public {
        // the pair last updated 100 s ago at a cumulative of 7; the baseline extrapolates to now
        setReserves(pair, token, 1_000_000e18, 10e18, uint32(block.timestamp - 100), 7);
        vm.prank(alice);
        graph.rhSocialPin(token, weth);
        uint256 price = (uint256(10e18) << 112) / 1_000_000e18;
        assertEq(views.rhSocialPinOf(aliceId, token).priceCumulative, 7 + price * 100);
    }

    function test_PinWorksWhicheverSideTheTokenIs() public {
        address low = address(0x1000); // sorts before the quote: token0
        address high = address(type(uint160).max - 1); // sorts after it: token1
        vm.etch(low, hex"00");
        vm.etch(high, hex"00");
        RhSocialMockPair p0 = pairFor(factory, low, usdg, 4e18, 8e6);
        RhSocialMockPair p1 = pairFor(factory, high, usdg, 5e18, 9e6);
        assertEq(p0.token0(), low);
        assertEq(p1.token1(), high);
        vm.startPrank(alice);
        graph.rhSocialPin(low, usdg);
        graph.rhSocialPin(high, usdg);
        vm.stopPrank();
        RhPinView memory v = views.rhSocialPinOf(aliceId, low);
        assertEq(v.pair, address(p0));
        assertEq(v.reserveToken, 4e18);
        assertEq(v.reserveQuote, 8e6);
        v = views.rhSocialPinOf(aliceId, high);
        assertEq(v.pair, address(p1));
        assertEq(v.reserveToken, 5e18);
        assertEq(v.reserveQuote, 9e6);
        setReserves(p1, high, 5e18, 18e6, uint32(block.timestamp), 0);
        (bool ok, int256 x) = views.rhSocialPinX(aliceId, high);
        assertTrue(ok);
        assertEq(x, 1e18, "doubled = 1x");
    }

    function test_PinWithoutBaselineAndBackfillIt() public {
        address other = newToken();
        vm.prank(alice);
        assertTrue(graph.rhSocialPin(other, address(0)));
        RhPinView memory v = views.rhSocialPinOf(aliceId, other);
        assertEq(v.pinnedAt, T0);
        assertEq(v.baselineAt, 0);
        (bool ok,) = views.rhSocialPinX(aliceId, other);
        assertFalse(ok);

        vm.warp(T0 + 1 days);
        vm.prank(alice);
        assertFalse(graph.rhSocialPin(other, address(0)), "a re-pin without a quote changes nothing");
        RhSocialMockPair p2 = pairFor(factory, other, weth, 100e18, 1e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPinned(aliceId, other, address(p2), weth, 100e18, 1e18, uint64(T0), true);
        vm.prank(alice);
        assertTrue(graph.rhSocialPin(other, weth));
        v = views.rhSocialPinOf(aliceId, other);
        assertEq(v.pinnedAt, T0, "the date never moves");
        assertEq(v.baselineAt, T0 + 1 days);
        assertEq(profile(aliceId).pins, 1);
    }

    function test_ARePinNeverOverwritesTheBaseline() public {
        vm.prank(alice);
        graph.rhSocialPin(token, weth);
        setReserves(pair, token, 1e18, 1e18, uint32(block.timestamp), 0);
        vm.warp(T0 + 3 days);
        vm.prank(alice);
        assertFalse(graph.rhSocialPin(token, weth));
        RhPinView memory v = views.rhSocialPinOf(aliceId, token);
        assertEq(v.pinnedAt, T0);
        assertEq(v.baselineAt, T0);
        assertEq(v.reserveToken, 1_000_000e18);
    }

    function test_AtMostTwelvePins() public {
        for (uint256 i; i < 12; ++i) {
            address t = newToken();
            vm.prank(alice);
            graph.rhSocialPin(t, address(0));
        }
        address thirteenth = newToken();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooManyPins.selector, 12));
        graph.rhSocialPin(thirteenth, address(0));
        RhPinView[] memory list = views.rhSocialPins(aliceId);
        assertEq(list.length, 12);
        vm.prank(alice);
        graph.rhSocialPin(list[3].token, address(0)); // a re-pin at 12 is fine
        vm.prank(alice);
        graph.rhSocialUnpin(list[3].token, RH_CONFIRM_REMOVE);
        vm.prank(alice);
        graph.rhSocialPin(thirteenth, address(0));
        assertEq(views.rhSocialPins(aliceId).length, 12);
    }

    function test_PinRules() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadToken.selector, bob));
        graph.rhSocialPin(bob, address(0));
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadToken.selector, address(0)));
        graph.rhSocialPin(address(0), address(0));
        address notQuote = newToken();
        vm.expectRevert(abi.encodeWithSelector(RhSocialNotAQuote.selector, notQuote));
        graph.rhSocialPin(token, notQuote);
        vm.expectRevert(abi.encodeWithSelector(RhSocialQuoteSide.selector, weth));
        graph.rhSocialPin(weth, usdg);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPair.selector, token, usdg));
        graph.rhSocialPin(token, usdg);
        vm.stopPrank();

        address dry = newToken();
        pairFor(factory, dry, usdg, 0, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPair.selector, dry, usdg));
        graph.rhSocialPin(dry, usdg);

        acct.rhSocialTestSetReadOnly(aliceId, uint64(T0 + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(T0 + 1 days)));
        graph.rhSocialPin(token, weth);
    }

    function test_PinNeedsAPairSource() public {
        setUpSocial(); // a fresh diamond with no factory set
        graph.rhSocialSetQuote(weth, true);
        vm.prank(alice);
        vm.expectRevert(RhSocialNoPairSource.selector);
        graph.rhSocialPin(token, weth);
    }

    function test_PinRateLimitIsSixtyAMinute() public {
        for (uint256 i; i < 60; ++i) {
            vm.prank(alice);
            graph.rhSocialPin(token, address(0));
        }
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_PIN, T0 + 60));
        graph.rhSocialPin(token, address(0));
    }

    function test_UnpinNeedsTheConfirmAndKeepsTheRecordInTheEvent() public {
        vm.prank(alice);
        graph.rhSocialPin(token, weth);
        vm.prank(alice);
        vm.expectRevert(RhSocialConfirmRemove.selector);
        graph.rhSocialUnpin(token, "remove");
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhUnpinned(aliceId, token, address(pair), weth, 1_000_000e18, 10e18, uint64(T0));
        vm.prank(alice);
        assertTrue(graph.rhSocialUnpin(token, RH_CONFIRM_REMOVE));
        assertEq(views.rhSocialPinOf(aliceId, token).pinnedAt, 0);
        assertEq(profile(aliceId).pins, 0);
        vm.prank(alice);
        assertFalse(graph.rhSocialUnpin(token, RH_CONFIRM_REMOVE), "nothing to remove");

        vm.warp(T0 + 9 days);
        vm.prank(alice);
        graph.rhSocialPin(token, weth);
        assertEq(views.rhSocialPinOf(aliceId, token).pinnedAt, T0 + 9 days, "pinning again starts over");
    }

    function test_AReadOnlyAccountMayStillUnpin() public {
        vm.prank(alice);
        graph.rhSocialPin(token, weth);
        acct.rhSocialTestSetReadOnly(aliceId, uint64(T0 + 1 days));
        vm.prank(alice);
        assertTrue(graph.rhSocialUnpin(token, RH_CONFIRM_REMOVE));
    }

    function test_UnpinKeepsTheOtherPins() public {
        address[] memory tokens = new address[](4);
        for (uint256 i; i < 4; ++i) {
            tokens[i] = newToken();
            vm.prank(alice);
            graph.rhSocialPin(tokens[i], address(0));
        }
        vm.prank(alice);
        graph.rhSocialUnpin(tokens[1], RH_CONFIRM_REMOVE);
        RhPinView[] memory list = views.rhSocialPins(aliceId);
        assertEq(list.length, 3);
        assertEq(list[1].token, tokens[3], "the last one took its place");
        vm.prank(alice);
        graph.rhSocialUnpin(tokens[3], RH_CONFIRM_REMOVE);
        vm.prank(alice);
        graph.rhSocialUnpin(tokens[0], RH_CONFIRM_REMOVE);
        list = views.rhSocialPins(aliceId);
        assertEq(list.length, 1);
        assertEq(list[0].token, tokens[2]);
        assertEq(views.rhSocialPinOf(aliceId, tokens[2]).pinnedAt, T0);
    }

    function test_OnlyTheOwnerSetsThePairSourceAndQuotes() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        graph.rhSocialSetPairSource(address(factory));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        graph.rhSocialSetQuote(weth, false);
        vm.expectRevert(RhSocialZeroAddress.selector);
        graph.rhSocialSetPairSource(bob);
        vm.expectRevert(RhSocialZeroAddress.selector);
        graph.rhSocialSetQuote(address(0), true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhSocialQuoteSet(weth, false);
        graph.rhSocialSetQuote(weth, false);
        assertFalse(views.rhSocialIsQuote(weth));
        assertTrue(views.rhSocialIsQuote(usdg));
        assertEq(views.rhSocialConfig().pairFactory, address(factory));
    }

    // ------------------------------------------------------------------
    // the watchlist
    // ------------------------------------------------------------------

    function test_WatchPaysOncePerPairEver() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhWatched(aliceId, address(pair), token, true);
        vm.prank(alice);
        assertTrue(graph.rhSocialWatch(address(pair), token));
        assertEq(pts(aliceId), 15);
        assertTrue(spent("watch", aliceId, uint160(address(pair))));
        assertEq(views.rhSocialWatchingSince(aliceId, address(pair)), T0);
        vm.prank(alice);
        assertFalse(graph.rhSocialWatch(address(pair), token), "already there");
        vm.prank(alice);
        assertTrue(graph.rhSocialUnwatch(address(pair)));
        assertEq(views.rhSocialWatchingSince(aliceId, address(pair)), 0);
        vm.prank(alice);
        assertFalse(graph.rhSocialUnwatch(address(pair)));
        vm.prank(alice);
        assertTrue(graph.rhSocialWatch(address(pair), token));
        assertEq(pts(aliceId), 15, "once per pair, ever");
    }

    function test_WatchHasNoReadOnlyGate() public {
        acct.rhSocialTestSetReadOnly(aliceId, uint64(T0 + 1 days));
        vm.prank(alice);
        graph.rhSocialWatch(address(pair), token);
        vm.prank(alice);
        graph.rhSocialUnwatch(address(pair));
    }

    function test_WatchRules() public {
        vm.startPrank(alice);
        vm.expectRevert(RhSocialZeroAddress.selector);
        graph.rhSocialWatch(address(0), token);
        vm.expectRevert(RhSocialZeroAddress.selector);
        graph.rhSocialWatch(address(pair), address(0));
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        graph.rhSocialWatch(address(pair), token);
    }

    function test_WatchTokenIsCappedAtFiveADay() public {
        for (uint256 i; i < 6; ++i) {
            vm.prank(alice);
            graph.rhSocialWatch(address(uint160(0xBEEF00 + i)), token);
        }
        assertEq(pts(aliceId), 5 * 15);
        assertEq(acct.rhSocialTestDayCount(aliceId, RH_WATCH_TOKEN), 5);
        assertEq(profile(aliceId).watching, 6);
    }

    function test_WatchlistHoldsFiveHundredAndChecksFullFirst() public {
        for (uint256 i; i < 500; ++i) {
            if (i % 60 == 0) vm.warp(block.timestamp + 60); // the 60-a-minute bucket
            vm.prank(alice);
            graph.rhSocialWatch(address(uint160(0x5000 + i)), token);
        }
        vm.warp(block.timestamp + 60);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialWatchlistFull.selector, 500));
        graph.rhSocialWatch(address(uint160(0x9999)), token);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialWatchlistFull.selector, 500));
        graph.rhSocialWatch(address(uint160(0x5000)), token); // the site checks "full" before "already there"

        (RhWatchView[] memory page, uint256 total) = views.rhSocialWatchlist(aliceId, 450, 1000);
        assertEq(total, 500);
        assertEq(page.length, 50);
        (page,) = views.rhSocialWatchlist(aliceId, 0, 1000);
        assertEq(page.length, 100, "pages of 100");
        assertEq(page[7].pair, address(uint160(0x5007)));
        assertEq(page[7].token, token);
    }

    function test_WatchRateLimitIsSixtyAMinute() public {
        for (uint256 i; i < 60; ++i) {
            vm.prank(alice);
            graph.rhSocialWatch(address(pair), token);
        }
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_WATCH, T0 + 60));
        graph.rhSocialWatch(address(pair), token);
        vm.prank(alice);
        graph.rhSocialUnwatch(address(pair)); // removing has no limit, as on the site
    }

    function test_UnwatchKeepsTheRest() public {
        for (uint256 i; i < 3; ++i) {
            vm.prank(alice);
            graph.rhSocialWatch(address(uint160(0x7000 + i)), token);
        }
        vm.prank(alice);
        graph.rhSocialUnwatch(address(uint160(0x7000)));
        (RhWatchView[] memory page, uint256 total) = views.rhSocialWatchlist(aliceId, 0, 10);
        assertEq(total, 2);
        assertEq(page[0].pair, address(uint160(0x7002)));
        assertEq(page[1].pair, address(uint160(0x7001)));
        assertEq(views.rhSocialWatchingSince(aliceId, address(uint160(0x7002))), T0);
    }
}
