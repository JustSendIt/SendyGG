// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {PartyFixture} from "./PartyFixture.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {LibRhAccounts, RhNotOperator, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_COMM_LIVE, RH_COMM_OFFICIAL} from "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {PartyFacet} from "../../contracts/party/PartyFacet.sol";
import "../../contracts/party/libraries/LibParty.sol";
import {IFeeEvents, FeeSinkIsDiamond} from "../../contracts/libraries/LibFees.sol";

/// @dev AirDrop Parties: hosting, the drops the game server credits, the in-game wallet, the $10 floor at the
///      pool's credited price, closing, cancelling, the owner's dials and the escrow's books.
contract PartyTest is PartyFixture {
    function setUp() public {
        setUpParty();
    }

    // ------------------------------------------------------------------
    // hosting
    // ------------------------------------------------------------------

    function test_StartPutsTheSendInTheEscrowAndOpensTheParty() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyStarted(1, aliceId, 0, alice, HOST_SEND, DROPS, DROP, 10, uint64(block.timestamp), uint64(block.timestamp + 10 minutes));
        uint256 id = _start();
        assertEq(id, 1);
        assertEq(bal(alice, LibLedger.SEND), 0);
        assertEq(bal(escrow, LibLedger.SEND), HOST_SEND);
        PartyView memory v = pview.partyGet(id);
        assertEq(v.host, aliceId);
        assertEq(v.funder, alice);
        assertEq(v.dropAmount, DROP);
        assertEq(v.drops, DROPS);
        assertEq(v.closesAt, v.endsAt + LibParty.GRACE);
        assertEq(v.state, LibParty.PARTY_OPEN);
        assertTrue(v.running);
        assertEq(pview.partyOpen().length, 1);
        assertEq(pview.partyHostedBy(aliceId), id);
        _assertBooks();
    }

    function test_HostingEarnsSendPowerOnceADay() public {
        uint256 before = acct.rhCallsTestPoints(aliceId);
        uint256 id = _start();
        assertGt(acct.rhCallsTestPoints(aliceId), before, "hosting paid game.party.host");
        // a second party the same day pays nothing more (daily cap 1)
        vm.warp(block.timestamp + 26 minutes);
        party.partyClose(id);
        uint256 mid = acct.rhCallsTestPoints(aliceId);
        vm.prank(alice);
        party.partyStart(HOST_SEND / 2, DROPS, 10, 0, 10 minutes, 0);
        assertEq(acct.rhCallsTestPoints(aliceId), mid);
    }

    function test_AHostThrowsOnePartyAtATime() public {
        uint256 id = _start();
        giveSend(alice, HOST_SEND);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PartyHostBusy.selector, aliceId, id));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        // the same Send ID through its second wallet is the same host
        vm.prank(alice2);
        vm.expectRevert(abi.encodeWithSelector(PartyHostBusy.selector, aliceId, id));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
    }

    function test_StartRefusesShapesOutsideTheLimits() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(PartyBadDrops.selector, 4, 5, 500));
        party.partyStart(HOST_SEND, 4, 1, 0, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadDrops.selector, 501, 5, 500));
        party.partyStart(HOST_SEND, 501, 1, 0, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadDuration.selector, 299, 300, 2 hours));
        party.partyStart(HOST_SEND, DROPS, 1, 0, 299, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadDuration.selector, 2 hours + 1, 300, 2 hours));
        party.partyStart(HOST_SEND, DROPS, 1, 0, 2 hours + 1, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadPerPlayer.selector, 0, DROPS));
        party.partyStart(HOST_SEND, DROPS, 0, 0, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadPerPlayer.selector, DROPS + 1, DROPS));
        party.partyStart(HOST_SEND, DROPS, DROPS + 1, 0, 10 minutes, 0);
        uint64 t = uint64(block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(PartyBadStart.selector, t - 1, t, t + 1 days));
        party.partyStart(HOST_SEND, DROPS, 1, t - 1, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyBadStart.selector, t + 1 days + 1, t, t + 1 days));
        party.partyStart(HOST_SEND, DROPS, 1, t + 1 days + 1, 10 minutes, 0);
        // 99 wei of SEND split 100 ways is no drop at all
        vm.expectRevert(abi.encodeWithSelector(PartyDropTooSmall.selector, 0, 1 ether));
        party.partyStart(99, DROPS, 1, 0, 10 minutes, 0);
        vm.stopPrank();
    }

    function test_StartNeedsAnActiveSendIdAndItsOwnSend() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        acct.rhCallsTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(block.timestamp + 1 days)));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        acct.rhCallsTestSetReadOnly(aliceId, 0);
        // bob holds no ledger SEND
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, LibLedger.SEND, 0, HOST_SEND));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
    }

    function test_MoneyIsNeverRelayed() public {
        acct.rhCallsTestSetOperator(operator, true);
        bytes memory start = abi.encodeCall(PartyFacet.partyStart, (HOST_SEND, DROPS, 10, 0, 10 minutes, 0));
        vm.prank(operator);
        vm.expectRevert(); // the selector is not relayable, and the facet takes wallets only
        acct.rhCallsTestRelay(aliceId, start);
        assertFalse(acct.rhCallsTestRelayable(PartyFacet.partyStart.selector));
        assertFalse(acct.rhCallsTestRelayable(PartyFacet.partyRedeem.selector));
    }

    function test_PausedStopsNewPartiesAndCollectionsOnly() public {
        uint256 id = _start();
        admin.adminSetPaused(LibParty.MODULE, true);
        giveSend(bob, HOST_SEND);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibParty.MODULE));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibParty.MODULE));
        party.partyCollect(id, new uint256[](0), new uint32[](0));
        // closing stays open: the funder gets the SEND back
        vm.warp(block.timestamp + 10 minutes + LibParty.GRACE);
        party.partyClose(id);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND);
    }

    // ------------------------------------------------------------------
    // communities
    // ------------------------------------------------------------------

    function test_ALiveCommunitysFounderHostsInItsName() public {
        ptest.partyTestCommunity(7, address(meme), aliceId, RH_COMM_LIVE);
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 7);
        assertEq(pview.partyGet(id).community, 7);
        (bool ok,) = pview.partyCanHost(bobId, 7);
        assertFalse(ok);
    }

    function test_OnlyTheFounderOfALiveCommunityHostsInItsName() public {
        ptest.partyTestCommunity(7, address(meme), bobId, RH_COMM_LIVE);
        ptest.partyTestCommunity(8, address(meme), aliceId, 0);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(PartyNotFounder.selector, aliceId, 7));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 7);
        vm.expectRevert(abi.encodeWithSelector(PartyCommunityNotLive.selector, 8));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 8);
        vm.expectRevert(abi.encodeWithSelector(PartyNotFounder.selector, aliceId, 9));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 9);
        vm.stopPrank();
        (bool ok, uint8 why) = pview.partyCanHost(aliceId, 8);
        assertFalse(ok);
        assertEq(why, 5);
    }

    function test_TheSitesOwnCommunitiesAreHostedByModerators() public {
        ptest.partyTestCommunity(3, address(meme), 0, RH_COMM_OFFICIAL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PartyNotFounder.selector, aliceId, 3));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 3);
        ptest.partyTestSetModerator(alice, true);
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 3);
        assertEq(pview.partyGet(id).community, 3);
    }

    // ------------------------------------------------------------------
    // collections
    // ------------------------------------------------------------------

    function test_TheOperatorCreditsDropsToSendIdWallets() public {
        uint256 id = _start();
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollected(id, bobId, 0, DROP);
        assertEq(_collect(id, bobId, _drops(0, 3)), 3);
        assertEq(pview.partyWalletOf(bobId).amount, 3 * DROP);
        assertEq(pview.partyCollectedBy(id, bobId), 3);
        assertEq(pview.partyGet(id).taken, 3);
        assertEq(pview.partyTaken(id)[0], 7);
        // the SEND stays in the escrow: a wallet is the module's record, not a ledger balance
        assertEq(bal(escrow, LibLedger.SEND), HOST_SEND);
        assertEq(bal(bob, LibLedger.SEND), 0);
        _assertBooks();
    }

    function test_OnlyAnOperatorCollects() public {
        uint256 id = _start();
        uint256[] memory a = new uint256[](1);
        a[0] = bobId;
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, bob));
        party.partyCollect(id, a, _drops(0, 1));
    }

    function test_CollectionsSkipWhatTheyMustNotCredit() public {
        uint256 id = _start();
        acct.rhCallsTestSetReadOnly(carolId, uint64(block.timestamp + 1 days));
        uint256[] memory a = new uint256[](6);
        uint32[] memory d = new uint32[](6);
        (a[0], d[0]) = (bobId, 5);
        (a[1], d[1]) = (daveId, 5); // taken a moment ago
        (a[2], d[2]) = (aliceId, 6); // the host
        (a[3], d[3]) = (99, 7); // no such Send ID
        (a[4], d[4]) = (carolId, 8); // read-only
        (a[5], d[5]) = (bobId, DROPS); // out of range
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollected(id, bobId, 5, DROP);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, daveId, 5, LibParty.COLLECT_TAKEN);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, aliceId, 6, LibParty.COLLECT_HOST);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, 99, 7, LibParty.COLLECT_NO_ACCOUNT);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, carolId, 8, LibParty.COLLECT_READ_ONLY);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, bobId, DROPS, LibParty.COLLECT_TAKEN);
        vm.prank(operator);
        assertEq(party.partyCollect(id, a, d), 1);
        assertEq(pview.partyGet(id).taken, 1);
        _assertBooks();
    }

    function test_APlayerCollectsAtMostTheHostsShare() public {
        uint256 id = _start();
        assertEq(_collect(id, bobId, _drops(0, 12)), 10, "10 a player");
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyCollectSkipped(id, bobId, 12, LibParty.COLLECT_CAP);
        assertEq(_collect(id, bobId, _drops(12, 1)), 0);
        assertEq(pview.partyWalletOf(bobId).amount, 10 * DROP);
        // the two skipped drops are still there for others
        assertEq(_collect(id, daveId, _drops(10, 2)), 2);
    }

    function test_CollectionsRunFromTheStartUntilTheGraceEnds() public {
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, DROPS, 10, uint64(block.timestamp + 1 hours), 10 minutes, 0);
        PartyView memory v = pview.partyGet(id);
        assertFalse(v.running);
        uint256[] memory a = new uint256[](1);
        a[0] = bobId;
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PartyNotRunning.selector, id, v.startsAt, v.closesAt));
        party.partyCollect(id, a, _drops(0, 1));
        vm.warp(v.closesAt - 1);
        assertEq(_collect(id, bobId, _drops(0, 1)), 1);
        vm.warp(v.closesAt);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PartyNotRunning.selector, id, v.startsAt, v.closesAt));
        party.partyCollect(id, a, _drops(1, 1));
    }

    function test_ABatchIsBounded() public {
        uint256 id = _start();
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(PartyLengthMismatch.selector, 2, 1));
        party.partyCollect(id, new uint256[](2), new uint32[](1));
        vm.expectRevert(abi.encodeWithSelector(PartyBatchTooLarge.selector, 65, 64));
        party.partyCollect(id, new uint256[](65), new uint32[](65));
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // closing and cancelling
    // ------------------------------------------------------------------

    function test_CloseGivesTheFunderWhatWasNotCollected() public {
        // 10,000,000 SEND + 7 wei over 100 drops: the 7 wei come back too
        giveSend(alice, 7);
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND + 7, DROPS, 10, 0, 10 minutes, 0);
        _collect(id, bobId, _drops(0, 4));
        PartyView memory v = pview.partyGet(id);
        vm.expectRevert(abi.encodeWithSelector(PartyNotOver.selector, id, v.closesAt));
        party.partyClose(id);
        vm.warp(v.closesAt);
        vm.prank(stranger);
        assertEq(party.partyClose(id), HOST_SEND + 7 - 4 * DROP);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND + 7 - 4 * DROP);
        assertEq(bal(escrow, LibLedger.SEND), 4 * DROP, "bob's wallet stays");
        assertEq(pview.partyOpen().length, 0);
        assertEq(pview.partyHostedBy(aliceId), 0);
        vm.expectRevert(abi.encodeWithSelector(PartyNotOpen.selector, id));
        party.partyClose(id);
        _assertBooks();
    }

    function test_APartyWithEveryDropTakenClosesAtOnce() public {
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, 5, 5, 0, 10 minutes, 0);
        _collect(id, bobId, _drops(0, 5));
        assertEq(party.partyClose(id), 0);
        assertEq(pview.partyGet(id).state, LibParty.PARTY_CLOSED);
    }

    function test_TheHostCancelsOnlyBeforeTheStart() public {
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, DROPS, 10, uint64(block.timestamp + 1 hours), 10 minutes, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNotHost.selector, id, bobId));
        party.partyCancel(id);
        vm.prank(alice2); // the host's other wallet may
        assertEq(party.partyCancel(id), HOST_SEND);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND, "back to the funder, not the caller");
        uint256 id2 = _start();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PartyAlreadyStarted.selector, id2, uint64(block.timestamp)));
        party.partyCancel(id2);
    }

    function test_TheOwnerCallsOffAPartyNotYetStarted() public {
        vm.prank(alice);
        uint256 id = party.partyStart(HOST_SEND, DROPS, 10, uint64(block.timestamp + 1 hours), 10 minutes, 0);
        vm.prank(bob);
        vm.expectRevert();
        padmin.partyAdminCancel(id);
        assertEq(padmin.partyAdminCancel(id), HOST_SEND);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND);
        assertEq(pview.partyGet(id).state, LibParty.PARTY_CANCELLED);
    }

    function test_TheOpenListIsBounded() public {
        address[] memory hosts = new address[](65);
        for (uint256 i; i < 65; ++i) {
            hosts[i] = address(uint160(0x9000 + i));
            acct.rhCallsTestOpen(hosts[i]);
            giveSend(hosts[i], 5 ether);
        }
        for (uint256 i; i < 64; ++i) {
            vm.prank(hosts[i]);
            party.partyStart(5 ether, 5, 1, 0, 10 minutes, 0);
        }
        vm.prank(hosts[64]);
        vm.expectRevert(abi.encodeWithSelector(PartyTooManyOpen.selector, 64));
        party.partyStart(5 ether, 5, 1, 0, 10 minutes, 0);
        // closing one (from the middle of the list) frees a slot
        vm.warp(block.timestamp + 10 minutes + LibParty.GRACE);
        party.partyClose(30);
        assertEq(pview.partyOpen().length, 63);
        vm.prank(hosts[64]);
        party.partyStart(5 ether, 5, 1, 0, 10 minutes, 0);
        assertEq(pview.partyOpen().length, 64);
    }

    // ------------------------------------------------------------------
    // the in-game wallet and the $10 floor
    // ------------------------------------------------------------------

    function test_RedeemNeedsAPrice() public {
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 10));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_NO_PAIR));
        party.partyRedeem();
        // a fresh pair, observed once, gives no credited price yet
        settle.rhObserve(address(sendPair));
        padmin.partySetPricePair(address(sendPair));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_UNOBSERVED));
        party.partyRedeem();
        _tick(sendPair);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_NOT_CREDITED));
        party.partyRedeem();
        for (uint256 i; i < 3; ++i) _tick(sendPair);
        vm.prank(bob);
        party.partyRedeem();
    }

    /// @dev The audit of 2026-12-08 (LOW): with no usable price (no pair named, a keeper that stopped) every
    ///      collected balance was frozen. A wallet that has waited REDEEM_ESCAPE now redeems without one; with a
    ///      usable price the floor stands.
    function test_AWalletThatWaitedRedeemsWithoutAPrice() public {
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 1)); // 100,000 SEND: under the floor at the pool's price
        _collect(id, carolId, _drops(1, 1));
        uint256 opens = block.timestamp + LibParty.REDEEM_ESCAPE;
        (uint256 opensAt, uint32 wait) = pview.partyRedeemEscape(bobId);
        assertEq(opensAt, opens);
        assertEq(wait, 14 days);
        // the owner never named a price pair: nothing redeems, until the wait is over
        assertFalse(pview.partyWalletOf(bobId).canRedeem);
        vm.warp(opens - 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_NO_PAIR));
        party.partyRedeem();
        vm.warp(opens);
        assertTrue(pview.partyWalletOf(bobId).canRedeem);
        uint256 before = bal(bob, LibLedger.SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyRedeemed(bobId, bob, DROP, 0);
        vm.prank(bob);
        assertEq(party.partyRedeem(), DROP);
        assertEq(bal(bob, LibLedger.SEND), before + DROP);
        (opensAt,) = pview.partyRedeemEscape(bobId);
        assertEq(opensAt, 0, "an empty wallet waits for nothing");

        // with a usable price the floor stands, however long carol's wallet has waited
        _priced();
        assertTrue(pview.partyWalletOf(carolId).priced);
        assertFalse(pview.partyWalletOf(carolId).canRedeem);
        uint256 value = pview.partyWalletOf(carolId).valueWeth; // (read before the prank: a call uses it up)
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PartyBelowFloor.selector, carolId, value, LibParty.DEFAULT_REDEEM_FLOOR));
        party.partyRedeem();
        // the price keeper stops: the price goes stale, and carol's wait is long over
        vm.warp(block.timestamp + LibParty.DEFAULT_MAX_PRICE_AGE + 1);
        assertEq(pview.partyWalletOf(carolId).priceReason, LibParty.PRICE_STALE);
        before = bal(carol, LibLedger.SEND);
        vm.prank(carol);
        party.partyRedeem();
        assertEq(bal(carol, LibLedger.SEND), before + DROP);

        // a new balance waits anew
        party.partyClose(id);
        vm.prank(alice);
        uint256 next = party.partyStart(5_000_000 ether, 50, 10, 0, 10 minutes, 0);
        _collect(next, bobId, _drops(0, 1));
        (opensAt,) = pview.partyRedeemEscape(bobId);
        assertEq(opensAt, block.timestamp + LibParty.REDEEM_ESCAPE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_STALE));
        party.partyRedeem();
        _assertBooks();
    }

    function test_RedeemAtTheFloorPaysTheCallingWallet() public {
        _priced();
        uint256 id = _start();
        // 3 drops: 300,000 SEND = 0.003 WETH, under the 0.0037 floor
        _collect(id, bobId, _drops(0, 3));
        PartyWalletView memory w = pview.partyWalletOf(bobId);
        assertTrue(w.priced);
        assertFalse(w.canRedeem);
        assertApproxEqRel(w.valueWeth, 0.003 ether, 1e15);
        assertEq(w.floorWeth, 0.0037 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyBelowFloor.selector, bobId, w.valueWeth, 0.0037 ether));
        party.partyRedeem();
        // a fourth: 0.004 WETH
        _collect(id, bobId, _drops(3, 1));
        w = pview.partyWalletOf(bobId);
        assertTrue(w.canRedeem);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyRedeemed(bobId, bob, 4 * DROP, w.valueWeth);
        vm.prank(bob);
        assertEq(party.partyRedeem(), 4 * DROP);
        assertEq(bal(bob, LibLedger.SEND), 4 * DROP);
        assertEq(pview.partyWalletOf(bobId).amount, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNothingToRedeem.selector, bobId));
        party.partyRedeem();
        // and the Ledger Bank takes it out as $SEND
        vm.prank(bob);
        ledger.ledgerWithdrawSend(4 * DROP);
        assertEq(sendToken.balanceOf(bob), 4 * DROP);
        _assertBooks();
    }

    function test_TheWalletOutlivesItsParty() public {
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 2));
        vm.warp(block.timestamp + 10 minutes + LibParty.GRACE);
        party.partyClose(id);
        // a second party later tops the same wallet up past the floor
        _ticks(4);
        giveSend(carol, HOST_SEND);
        vm.prank(carol);
        uint256 id2 = party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        _collect(id2, bobId, _drops(0, 2));
        assertEq(pview.partyWalletOf(bobId).amount, 4 * DROP);
        vm.prank(bob);
        party.partyRedeem();
        _assertBooks();
    }

    function test_AStalePriceDoesNotCount() public {
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 10));
        vm.warp(block.timestamp + 3 hours + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_STALE));
        party.partyRedeem();
        // after a long gap the pair needs an hour of readings again before it credits
        settle.rhObserve(address(sendPair));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_NOT_CREDITED));
        party.partyRedeem();
    }

    function test_AThinPoolDoesNotCount() public {
        // rhCalls' liquidity floor above the pool's 20 WETH
        settle.rhCallsSetFloors(30 ether, 1 ether, 1 ether);
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 10));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyNoPrice.selector, LibParty.PRICE_THIN));
        party.partyRedeem();
    }

    function test_AOneSecondPumpDoesNotLiftAWalletPastTheFloor() public {
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 3)); // 0.003 WETH, 19% under the floor
        // a 100× pump held for one second before the next observation (spot: 0.3 WETH)
        vm.warp(block.timestamp + GAP - 1);
        _scale(sendPair, 100, 1);
        vm.warp(block.timestamp + 1);
        settle.rhObserve(address(sendPair));
        PartyWalletView memory w = pview.partyWalletOf(bobId);
        assertFalse(w.canRedeem, "credited = min(interval, hour) averages");
        assertLt(w.valueWeth, 0.0032 ether, "the second weighs 1/900 of its interval, then a quarter of the hour");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PartyBelowFloor.selector, bobId, w.valueWeth, 0.0037 ether));
        party.partyRedeem();
    }

    function test_RedeemStaysOpenWhilePausedAndTakesWalletsOnly() public {
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 5));
        admin.adminSetPaused(LibParty.MODULE, true);
        acct.rhCallsTestSetOperator(operator, true);
        vm.prank(operator);
        vm.expectRevert();
        acct.rhCallsTestRelay(bobId, abi.encodeCall(PartyFacet.partyRedeem, ()));
        vm.prank(bob);
        party.partyRedeem();
        assertEq(bal(bob, LibLedger.SEND), 5 * DROP);
    }

    function test_RedeemCannotBeMadeFromTheDiamondItself() public {
        vm.prank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        party.partyRedeem();
    }

    // ------------------------------------------------------------------
    // the owner
    // ------------------------------------------------------------------

    function test_ThePricePairMustBeAnObservedSendPair() public {
        vm.expectRevert(abi.encodeWithSelector(PartyBadPricePair.selector, address(sendPair)));
        padmin.partySetPricePair(address(sendPair)); // not observed yet
        settle.rhObserve(address(pair));
        vm.expectRevert(abi.encodeWithSelector(PartyBadPricePair.selector, address(pair)));
        padmin.partySetPricePair(address(pair)); // MEME's
        settle.rhObserve(address(sendPair));
        vm.prank(alice);
        vm.expectRevert();
        padmin.partySetPricePair(address(sendPair));
        padmin.partySetPricePair(address(sendPair));
        assertEq(pview.partyConfig().pricePair, address(sendPair));
    }

    function test_TheOwnersDialsHaveBounds() public {
        vm.expectRevert(PartyBadConfig.selector);
        padmin.partySetConfig(4, 1 hours, 1 ether, 1 ether, 3 hours);
        vm.expectRevert(PartyBadConfig.selector);
        padmin.partySetConfig(100, 1 days + 1, 1 ether, 1 ether, 3 hours);
        vm.expectRevert(PartyBadConfig.selector);
        padmin.partySetConfig(100, 1 hours, 0, 1 ether, 3 hours);
        vm.expectRevert(PartyBadConfig.selector);
        padmin.partySetConfig(100, 1 hours, 1 ether, 0, 3 hours);
        vm.expectRevert(PartyBadConfig.selector);
        padmin.partySetConfig(100, 1 hours, 1 ether, 1 ether, 59 minutes);
        vm.prank(alice);
        vm.expectRevert();
        padmin.partySetConfig(100, 1 hours, 1 ether, 1 ether, 3 hours);
        // a $20 floor: four drops no longer redeem
        padmin.partySetConfig(1000, 1 days, 1 ether, 0.0074 ether, 6 hours);
        PartyConfigView memory c = pview.partyConfig();
        assertEq(c.maxDrops, 1000);
        assertEq(c.redeemFloor, 0.0074 ether);
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 4));
        assertFalse(pview.partyWalletOf(bobId).canRedeem);
    }

    function test_StrandedSendIsSweptAndTheBooksAreNot() public {
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 3));
        vm.expectRevert(PartyNothingToSweep.selector);
        padmin.partySweepStranded(owner);
        giveSend(stranger, 5 ether);
        vm.prank(stranger);
        ledger.transfer(escrow, LibLedger.SEND, 5 ether);
        uint256 before = bal(owner, LibLedger.SEND);
        assertEq(padmin.partySweepStranded(owner), 5 ether);
        assertEq(bal(owner, LibLedger.SEND), before + 5 ether);
        _assertBooks();
    }

    function test_TheBooksBalanceThroughAWholeParty() public {
        _priced();
        uint256 id = _start();
        _collect(id, bobId, _drops(0, 10));
        _collect(id, daveId, _drops(10, 7));
        _assertBooks();
        vm.prank(bob);
        party.partyRedeem();
        _assertBooks();
        vm.warp(block.timestamp + 10 minutes + LibParty.GRACE);
        party.partyClose(id);
        _assertBooks();
        (uint256 held, uint256 owed,, uint256 collected, uint256 redeemed) = pview.partyTotals();
        assertEq(held, 0);
        assertEq(owed, 7 * DROP);
        assertEq(collected, 17 * DROP);
        assertEq(redeemed, 10 * DROP);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND - 17 * DROP);
    }

    function test_TheInitRunsOnce() public view {
        PartyConfigView memory c = pview.partyConfig();
        assertEq(c.maxDrops, 500);
        assertEq(c.maxDuration, 2 hours);
        assertEq(c.minDrop, 1 ether);
        assertEq(c.redeemFloor, 0.0037 ether);
        assertEq(c.maxPriceAge, 3 hours);
        assertEq(c.escrow, escrow);
        assertEq(LibSendPower.PARTY_HOST, bytes32("game.party.host"));
    }
}

/// @dev The open list (the audit of 2026-12-08, LOW): it holds 64 parties, and a party's own SEND all comes back
///      to its host, so 64 throwaway hosts held every slot for nothing, a day at a time. Now parties set for
///      later take at most half the list, and while the list is full a party that started half an hour ago with
///      not one drop collected makes room for the next host, its SEND back to its funder as any close pays it.
///      A party set for later, and one with a single drop collected, are never displaced.
contract PartyOpenSlotsTest is PartyFixture {
    uint256 internal constant SMALLEST = 5 ether; // 5 drops of 1 SEND
    address[] internal hosts;

    function setUp() public {
        setUpParty();
        for (uint256 i; i < 70; ++i) {
            address a = address(uint160(0x9000 + i));
            hosts.push(a);
            acct.rhCallsTestOpen(a);
            giveSend(a, SMALLEST);
        }
    }

    /// @dev Throwaway host `i` starts the smallest party.
    function _squat(uint256 i, uint64 startsAt, uint32 duration) internal returns (uint256 id) {
        vm.prank(hosts[i]);
        id = party.partyStart(SMALLEST, 5, 1, startsAt, duration, 0);
    }

    /// @dev The finding's attack as written: every host schedules the smallest party a day ahead. Only 32 fit,
    ///      and a host who starts now still gets a slot.
    function test_PartiesSetForLaterTakeAtMostHalfTheList() public {
        uint64 later = uint64(block.timestamp + 1 days);
        for (uint256 i; i < 32; ++i) {
            _squat(i, later, 2 hours);
        }
        vm.prank(hosts[32]);
        vm.expectRevert(abi.encodeWithSelector(PartyTooManyScheduled.selector, 32));
        party.partyStart(SMALLEST, 5, 1, later, 2 hours, 0);
        // a party that starts now is not one of them
        _squat(32, 0, 10 minutes);
        assertEq(pview.partyOpen().length, 33);
        // a host calls its own off: the wait frees at once, all of the SEND back
        vm.prank(hosts[0]);
        assertEq(party.partyCancel(1), SMALLEST);
        _squat(33, later, 2 hours);
        // once they start they no longer count as waiting
        vm.warp(later);
        _squat(34, uint64(block.timestamp + 1 hours), 10 minutes);
        _assertBooks();
    }

    /// @dev The other way to sit on the list: 64 parties that start now and run as long as they may. While it is
    ///      full, the ones nobody collected from in their first half hour make room, one per new host.
    function test_AFullListMakesRoomFromPartiesNobodyCameTo() public {
        uint64 t0 = uint64(block.timestamp);
        for (uint256 i; i < 64; ++i) {
            _squat(i, 0, 2 hours);
        }
        _collect(7, bobId, _drops(0, 1)); // somebody is at party 7
        uint64 closes = t0 + 2 hours + LibParty.GRACE;
        // before the half hour nothing gives: the list is full, as before
        vm.warp(t0 + LibParty.IDLE_CLOSE - 1);
        vm.prank(hosts[64]);
        vm.expectRevert(abi.encodeWithSelector(PartyTooManyOpen.selector, 64));
        party.partyStart(SMALLEST, 5, 1, 0, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyNotOver.selector, 1, closes));
        party.partyClose(1);
        // from then on a new host gets in: the first party nobody came to closes, all of it back to its funder
        vm.warp(t0 + LibParty.IDLE_CLOSE);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyClosed(1, 0, SMALLEST);
        uint256 id = _squat(64, 0, 10 minutes);
        assertEq(id, 65);
        assertEq(bal(hosts[0], LibLedger.SEND), SMALLEST, "exactly what a cancel returns");
        PartyView memory gone = pview.partyGet(1);
        assertEq(gone.state, LibParty.PARTY_CLOSED);
        assertEq(gone.refunded, SMALLEST);
        assertEq(pview.partyOpen().length, 64);
        _assertBooks();
        // anyone may close such a party while the list is full; the one somebody came to stays
        vm.expectRevert(abi.encodeWithSelector(PartyNotOver.selector, 7, closes));
        party.partyClose(7);
        vm.prank(stranger);
        assertEq(party.partyClose(2), SMALLEST);
        assertEq(bal(hosts[1], LibLedger.SEND), SMALLEST);
        // and once the list has room, a quiet party is left alone again
        assertEq(pview.partyOpen().length, 63);
        vm.expectRevert(abi.encodeWithSelector(PartyNotOver.selector, 3, closes));
        party.partyClose(3);
        _squat(65, 0, 10 minutes);
        // every other quiet party makes room in turn; party 7 is never the one
        for (uint256 i = 66; i < 70; ++i) {
            _squat(i, 0, 10 minutes);
        }
        assertEq(pview.partyGet(7).state, LibParty.PARTY_OPEN);
        assertEq(pview.partyOpen().length, 64);
        _assertBooks();
    }

    /// @dev What never makes room: a party set for later, and a running party somebody collected from.
    function test_APartySetForLaterOrWithAGuestIsNeverDisplaced() public {
        uint64 t0 = uint64(block.timestamp);
        for (uint256 i; i < 32; ++i) {
            _squat(i, t0 + 1 days, 2 hours);
        }
        for (uint256 i = 32; i < 64; ++i) {
            uint256 id = _squat(i, 0, 2 hours);
            _collect(id, bobId, _drops(0, 1));
        }
        vm.warp(t0 + LibParty.IDLE_CLOSE + 1 hours);
        vm.prank(hosts[64]);
        vm.expectRevert(abi.encodeWithSelector(PartyTooManyOpen.selector, 64));
        party.partyStart(SMALLEST, 5, 1, 0, 10 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(PartyNotOver.selector, 1, t0 + 1 days + 2 hours + LibParty.GRACE));
        party.partyClose(1);
        // a finished party makes room before any other: the running ones end, and the next host gets in
        vm.warp(t0 + 2 hours + LibParty.GRACE);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyClosed(33, 1, SMALLEST - 1 ether);
        _squat(64, 0, 10 minutes);
        for (uint256 id = 1; id <= 32; ++id) {
            assertEq(pview.partyGet(id).state, LibParty.PARTY_OPEN);
        }
        _assertBooks();
    }
}

/// @dev The start fee (the owner, 2026-12-08: "starting an airdrop should cost a 1% fee"): a share of the SEND the
///      host puts in, at the owner's rate in basis points (100 to begin with, 500 at most), paid on top once, when
///      the party starts, through LibFees to the fee sink (the treasury). No cancel, close or displacement
///      returns it.
contract PartyStartFeeTest is PartyFixture, IFeeEvents {
    address internal treasury = makeAddr("treasury");
    uint256 internal constant FEE = HOST_SEND / 100; // 1%

    event AdminFeeSinkSet(address indexed previousSink, address indexed newSink);

    function setUp() public {
        setUpPartyWithFee();
        admin.adminSetTreasury(treasury);
    }

    function _startLater() internal returns (uint256 id) {
        vm.prank(alice);
        id = party.partyStart(HOST_SEND, DROPS, 10, uint64(block.timestamp + 1 hours), 10 minutes, 0);
    }

    /// @dev Taken once, at the start, on top of the party's SEND, and paid to the treasury.
    function test_StartingCostsOnePercentPaidOnceToTheTreasury() public {
        (uint256 fee, uint256 bps) = pview.partyStartFee(HOST_SEND);
        assertEq(bps, 100, "1% until the owner says otherwise");
        assertEq(fee, FEE);
        // alice holds the party's SEND and nothing for the fee
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LibLedger.SEND, 0, FEE));
        party.partyStart(HOST_SEND, DROPS, 10, 0, 10 minutes, 0);
        giveSend(alice, FEE);
        vm.expectEmit(true, true, true, true, diamond);
        emit FeeCollected(LibLedger.SEND, "party.start", alice, treasury, FEE);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyStartFeePaid(1, alice, FEE, 100);
        uint256 id = _start();
        assertEq(bal(alice, LibLedger.SEND), 0);
        assertEq(bal(treasury, LibLedger.SEND), FEE);
        assertEq(bal(escrow, LibLedger.SEND), HOST_SEND, "the fee is outside the party's books");
        assertEq(pview.partyGet(id).total, HOST_SEND, "every drop is as big as the host asked");
        _assertBooks();
        // nothing more is taken while it runs or when it ends
        _collect(id, bobId, _drops(0, 10));
        vm.warp(block.timestamp + 10 minutes + LibParty.GRACE);
        assertEq(party.partyClose(id), HOST_SEND - 10 * DROP);
        assertEq(bal(treasury, LibLedger.SEND), FEE, "once");
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND - 10 * DROP, "what nobody caught came back; the fee did not");
        _assertBooks();
    }

    /// @dev The refund path, said plainly: a cancel returns the party's SEND and never the fee (the host's own
    ///      cancel and the owner's), and the owner's sweep cannot reach it either.
    function test_ACancelReturnsThePartysSendAndNeverTheFee() public {
        giveSend(alice, 2 * FEE);
        uint256 id = _startLater();
        vm.prank(alice);
        assertEq(party.partyCancel(id), HOST_SEND);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND + FEE, "the party's SEND came back, the first fee did not");
        id = _startLater();
        assertEq(padmin.partyAdminCancel(id), HOST_SEND);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND);
        assertEq(bal(treasury, LibLedger.SEND), 2 * FEE);
        vm.expectRevert(PartyNothingToSweep.selector);
        padmin.partySweepStranded(treasury);
        _assertBooks();
    }

    /// @dev Only the owner sets the rate, never above 5%, with an event; 0 turns the fee off.
    function test_OnlyTheOwnerSetsTheRateAndNeverAboveTheCap() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        padmin.partySetStartFeeBps(50);
        vm.expectRevert(abi.encodeWithSelector(PartyFeeTooHigh.selector, 501, 500));
        padmin.partySetStartFeeBps(501);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyStartFeeSet(500);
        padmin.partySetStartFeeBps(500);
        (uint256 fee, uint256 bps) = pview.partyStartFee(HOST_SEND);
        assertEq(bps, 500);
        assertEq(fee, HOST_SEND / 20);
        // off: starting is free, and nothing is paid or announced
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyStartFeeSet(0);
        padmin.partySetStartFeeBps(0);
        (fee, bps) = pview.partyStartFee(HOST_SEND);
        assertEq(fee + bps, 0);
        _start();
        assertEq(bal(treasury, LibLedger.SEND), 0);
    }

    /// @dev A party pays the rate in force when it starts: a later change takes nothing more and gives nothing
    ///      back, and the next party pays the new rate.
    function test_APartyPaysTheRateInForceWhenItStarts() public {
        giveSend(alice, FEE);
        uint256 id = _startLater(); // at 1%
        padmin.partySetStartFeeBps(250);
        assertEq(bal(treasury, LibLedger.SEND), FEE);
        vm.prank(alice);
        party.partyCancel(id);
        assertEq(bal(alice, LibLedger.SEND), HOST_SEND);
        // the next one costs 2.5%
        uint256 more = (HOST_SEND * 250) / 10_000;
        giveSend(alice, more);
        vm.expectEmit(true, true, true, true, diamond);
        emit PartyStartFeePaid(2, alice, more, 250);
        _start();
        assertEq(bal(alice, LibLedger.SEND), 0);
        assertEq(bal(treasury, LibLedger.SEND), FEE + more);
        _assertBooks();
    }

    /// @dev The fee rounds down, as the view says it will, and a share too small to be a wei is no fee at all.
    function testFuzz_TheFeeIsTheViewsNumber(uint256 total, uint16 bps) public {
        total = bound(total, 5 ether, 1_000_000 ether);
        bps = uint16(bound(bps, 0, 500));
        padmin.partySetStartFeeBps(bps);
        (uint256 fee, uint256 rate) = pview.partyStartFee(total);
        assertEq(rate, bps);
        assertEq(fee, (total * bps) / 10_000);
        assertLe(fee, total / 20, "never more than 5%");
        address host = makeAddr("fuzz host");
        acct.rhCallsTestOpen(host);
        giveSend(host, total + fee);
        vm.prank(host);
        party.partyStart(total, 5, 1, 0, 10 minutes, 0);
        assertEq(bal(host, LibLedger.SEND), 0, "the party's SEND and the fee, not a wei more");
        assertEq(bal(treasury, LibLedger.SEND), fee);
        _assertBooks();
    }

    /// @dev One destination for every fee collected through LibFees: the owner names it, and the party fee
    ///      follows it (address(0): back to the treasury; never the diamond, where nothing could move it).
    function test_TheFeeGoesWhereverTheOwnerPointsTheSink() public {
        address sink = makeAddr("fee sink");
        assertEq(admin.adminFeeSink(), treasury, "the treasury until a sink is named");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        admin.adminSetFeeSink(sink);
        vm.expectRevert(FeeSinkIsDiamond.selector);
        admin.adminSetFeeSink(diamond);
        vm.expectEmit(true, true, true, true, diamond);
        emit AdminFeeSinkSet(treasury, sink);
        admin.adminSetFeeSink(sink);
        assertEq(admin.adminFeeSink(), sink);
        giveSend(alice, FEE);
        vm.expectEmit(true, true, true, true, diamond);
        emit FeeCollected(LibLedger.SEND, "party.start", alice, sink, FEE);
        _start();
        assertEq(bal(sink, LibLedger.SEND), FEE);
        assertEq(bal(treasury, LibLedger.SEND), 0);
        admin.adminSetFeeSink(address(0));
        assertEq(admin.adminFeeSink(), treasury);
    }

    /// @dev A party that made room for another (a full list) gets its own SEND back, as a cancel does: not the fee.
    function test_ADisplacedPartyGetsItsSendBackNotItsFee() public {
        uint256 small = 500 ether; // 5 drops of 100 SEND; the fee is 5 SEND
        for (uint256 i; i < 65; ++i) {
            address a = address(uint160(0xA000 + i));
            acct.rhCallsTestOpen(a);
            giveSend(a, small + small / 100);
            if (i == 64) vm.warp(block.timestamp + LibParty.IDLE_CLOSE);
            vm.prank(a);
            party.partyStart(small, 5, 1, 0, 2 hours, 0);
        }
        assertEq(pview.partyGet(1).state, LibParty.PARTY_CLOSED, "the first quiet party made room");
        assertEq(bal(address(uint160(0xA000)), LibLedger.SEND), small);
        assertEq(bal(treasury, LibLedger.SEND), 65 * (small / 100));
        _assertBooks();
    }
}
