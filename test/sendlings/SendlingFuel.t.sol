// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";

/// @dev Fuel, the Send-off, the cross-module hooks (and that the relay can never reach them), Shine with the
///      wardrobe, and what a Send ID holds.
contract SendlingFuelTest is SendlingFixture {
    uint256 internal a; // Alice's Sendling
    uint256 internal spark;

    function setUp() public {
        setUpSendling();
        a = adopt(alice, 0);
        slt.slTestSetXp(a, 0); // XP from 0 (a start level's XP is SendlingStats.t.sol's)
        spark = LibSendlingIds.workshopId(LibSendlingIds.SPARK);
    }

    function _books() internal view {
        SendlingConfigView memory c = slr.sendlingConfig();
        assertGe(c.escrowSend, c.fuelTotal, "the escrow backs every Fuel");
    }

    // ------------------------------------------------------------------
    // Fuel
    // ------------------------------------------------------------------

    function test_FuelAndUnfuel() public {
        vm.expectEmit(diamond);
        emit SendlingFuelled(a, alice, 5_000e18, 5_000e18);
        vm.prank(alice);
        fuel.sendlingFuel(a, 5_000e18);
        assertEq(slv.sendlingFuelOf(a), 5_000e18);
        assertEq(slv.sendlingFuelEarnedOf(a), 0, "a top-up is Fuel, not earnings");
        assertEq(bal(escrow, LibLedger.SEND), 5_000e18);
        // anyone may fuel it
        vm.prank(bob);
        fuel.sendlingFuel(a, 1e18);
        // only its holder's Send ID takes Fuel out, to the calling wallet
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        fuel.sendlingUnfuel(a, 1e18);
        vm.prank(alice2);
        fuel.sendlingUnfuel(a, 2_000e18);
        assertEq(bal(alice2, LibLedger.SEND), 2_000e18);
        assertEq(slv.sendlingFuelOf(a), 3_001e18);
        assertEq(slv.sendlingFuelEarnedOf(a), 0, "nor a gift");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughFuel.selector, a, 3_001e18, 3_002e18));
        fuel.sendlingUnfuel(a, 3_002e18);
        vm.prank(alice);
        vm.expectRevert(SendlingZeroAmount.selector);
        fuel.sendlingUnfuel(a, 0);
        vm.prank(alice);
        vm.expectRevert(SendlingZeroAmount.selector);
        fuel.sendlingFuel(a, 0);
        _books();
    }

    function test_FuelOnlyForAdoptedSendlings() public {
        uint256 box = claim(bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        fuel.sendlingFuel(box, 1e18);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, 77));
        fuel.sendlingFuel(77, 1e18);
    }

    /// @dev Upstream finding (approvals left on a sold character's pocket): Fuel is booked to the id, so the
    ///      buyer gets all of it and the seller keeps no way in.
    function test_FuelTravelsWithASaleAndNothingIsLeftBehind() public {
        vm.prank(alice);
        fuel.sendlingFuel(a, 10_000e18);
        vm.prank(alice);
        ledger.transfer(bob, a, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, aliceId));
        fuel.sendlingUnfuel(a, 1);
        vm.prank(bob);
        fuel.sendlingUnfuel(a, 10_000e18);
        assertEq(slv.sendlingFuelOf(a), 0);
        _books();
    }

    function test_NoUnfuelWhileInAnotherModulesEscrowOrRented() public {
        vm.prank(alice);
        fuel.sendlingFuel(a, 1_000e18);
        vm.prank(alice);
        mod_.mockModTake(a);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, aliceId));
        fuel.sendlingUnfuel(a, 1);
        mod_.mockModGiveBack(a, alice);
        uint64 until = uint64(block.timestamp + 1 days);
        mod_.mockModSetRenter(a, bobId, until);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingRented.selector, a, bobId, until));
        fuel.sendlingUnfuel(a, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        fuel.sendlingUnfuel(a, 1);
        vm.warp(until);
        vm.prank(alice);
        fuel.sendlingUnfuel(a, 1_000e18);
    }

    function test_UnfuelStaysOpenWhilePausedAndFuelDoesNot() public {
        vm.prank(alice);
        fuel.sendlingFuel(a, 1_000e18);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        fuel.sendlingFuel(a, 1);
        vm.prank(alice);
        fuel.sendlingUnfuel(a, 1_000e18);
    }

    function test_FuelIsNeverRelayed() public {
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, SendlingFuelFacet.sendlingFuel.selector));
        relay(aliceId, abi.encodeCall(SendlingFuelFacet.sendlingFuel, (a, 1)));
        slt.slTestForceRelayable(SendlingFuelFacet.sendlingUnfuel.selector, true);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        relay(aliceId, abi.encodeCall(SendlingFuelFacet.sendlingUnfuel, (a, 1)));
    }

    function test_FuelEarnsAboveTheDustFloor() public {
        uint256 p = sp(aliceId);
        vm.prank(alice);
        fuel.sendlingFuel(a, 999e18);
        assertEq(sp(aliceId), p, "dust earns nothing");
        vm.prank(alice);
        fuel.sendlingFuel(a, 1_000e18);
        assertEq(sp(aliceId) - p, 15, "game.sendling.fuel");
    }

    // ------------------------------------------------------------------
    // the Send-off
    // ------------------------------------------------------------------

    /// @dev Bug: a sacrifice destroyed worn items, took any id as the heir, and left approvals, the name and the
    ///      avatar behind. A Send-off returns what it wears and all its Fuel (stake included), passes its XP to a live
    ///      Sendling of the same Send ID, and clears its name, jobs, rider and the active pointer.
    function test_Fix_SendOffReturnsWornItemsAndEverythingElse() public {
        uint256 b = adoptBought(alice, 1);
        uint256 stake = info(b).minFuel;
        assertGt(stake, 0, "a shop Sendling holds a stake");
        uint256 start = info(b).xp; // the XP of its start level: never passed on
        slt.slTestSetXp(b, uint64(start + 900)); // it earned 900
        slt.slTestSetXp(a, 100);
        vm.prank(alice);
        care.sendlingName(b, "Goodbye");
        vm.prank(alice);
        care.sendlingSetActive(b);
        slt.slTestHero(1, 10, alice);
        uint256[] memory hs = new uint256[](1);
        hs[0] = 1;
        vm.prank(alice);
        jobs.sendlingSetJobs(b, hs);
        vm.prank(bob);
        fuel.sendlingFuel(b, 2_000e18); // a gift, returned to the holder
        wardrobe.mockWardrobeWear(b, 2);
        uint256 item = wardrobe.mockWardrobeItem();
        uint256 w0 = bal(alice2, LibLedger.SEND);
        uint256 owed = slv.sendlingRideAlongOf(b).xp; // its ride-along, settled first
        uint256 heirXp = info(a).xp; // 100, plus what a's own ride paid when Alice switched to b
        vm.expectEmit(diamond);
        emit SendlingSentOff(b, a, aliceId, 900 + owed, 2_000e18 + stake, 2);
        vm.prank(alice2);
        fuel.sendlingSendOff(b, a);
        assertEq(info(a).xp, heirXp + 900 + owed, "its XP passed on");
        assertEq(bal(alice2, LibLedger.SEND) - w0, 2_000e18 + stake, "all its Fuel, the stake too, to the calling wallet");
        assertEq(bal(alice2, item), 2, "what it wore comes back");
        assertEq(bal(alice2, spark), 1, "a Sendy Spark");
        assertEq(ledger.name(spark), "Sendy Spark");
        assertEq(ledger.ledgerOwnerOf(b), address(0), "burned");
        assertTrue(slr.sendlingNameAvailable("goodbye"), "its name is free");
        assertEq(slv.sendlingActiveOf(aliceId), 0, "it was active: now none");
        SendlingRecord memory rec = slt.slTestRecord(b);
        assertEq(rec.jobs[0], 0, "jobs cleared");
        assertEq(rec.minFuel, 0);
        assertEq(info(b).status, SL_SENT_OFF);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, b));
        slv.sendlingFriendshipOf(b);
        assertEq(slv.sendlingPlayerOf(b), 0);
        _books();
        assertEq(slr.sendlingConfig().fuelTotal, 0);
    }

    function test_SendOffWaitsForAWardrobeThatCannotReleaseAndGoesOnWithoutOne() public {
        uint256 b = adoptBought(alice, 1);
        wardrobe.mockWardrobeWear(b, 1);
        wardrobe.mockWardrobeBreakRelease(true);
        vm.prank(alice);
        vm.expectRevert(bytes("release broken"));
        fuel.sendlingSendOff(b, a); // never burned with items still on it
        // a diamond with no wardrobe module: nothing to release
        bytes4[] memory gone = new bytes4[](1);
        gone[0] = MockWardrobeFacet.wardrobeReleaseAll.selector;
        IDiamond.FacetCut[] memory cut = new IDiamond.FacetCut[](1);
        cut[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutter.diamondCut(cut, address(0), "");
        vm.prank(alice);
        fuel.sendlingSendOff(b, a);
        assertEq(info(b).status, SL_SENT_OFF);
    }

    function test_SendOffRefusals() public {
        uint256 b = adopt(bob, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadHeir.selector, a, a));
        fuel.sendlingSendOff(a, a);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadHeir.selector, a, b)); // someone else's Sendling
        fuel.sendlingSendOff(a, b);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        fuel.sendlingSendOff(a, b);
        uint256 box = claim(carol);
        vm.prank(alice);
        ledger.transfer(carol, a, 1);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED)); // not to a box
        fuel.sendlingSendOff(a, box);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, 5)); // not to an id that is no Sendling
        fuel.sendlingSendOff(a, 5);
        // not while rented out, nor relayed
        uint256 c2 = adoptBought(bob, 0);
        mod_.mockModSetRenter(b, carolId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingRented.selector, b, carolId, uint64(block.timestamp + 1 days)));
        fuel.sendlingSendOff(b, c2);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, SendlingFuelFacet.sendlingSendOff.selector));
        relay(bobId, abi.encodeCall(SendlingFuelFacet.sendlingSendOff, (c2, b)));
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        fuel.sendlingSendOff(c2, b);
    }

    function test_SendOffEarns() public {
        uint256 b = adoptBought(alice, 1);
        uint256 p = sp(aliceId);
        vm.prank(alice);
        fuel.sendlingSendOff(b, a);
        assertEq(sp(aliceId) - p, 20, "game.sendling.sendOff");
    }

    // ------------------------------------------------------------------
    // the stake
    // ------------------------------------------------------------------

    function test_StakeBands() public pure {
        assertEq(LibSendling.stakeBand(306), 10);
        assertEq(LibSendling.stakeBand(449), 10);
        assertEq(LibSendling.stakeBand(450), 25);
        assertEq(LibSendling.stakeBand(525), 25);
        assertEq(LibSendling.stakeBand(526), 100);
        assertEq(LibSendling.stakeBand(580), 100);
        assertEq(LibSendling.stakeBand(581), 1_000);
        assertEq(LibSendling.stakeBand(600), 1_000);
    }

    function test_AdoptStakesTheUnitTimesTheChoicesBand() public {
        vm.prank(bob);
        uint256 id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        openAndSettle(bob, id);
        SendlingChoice[10] memory ch = slv.sendlingChoices(id);
        for (uint256 i; i < 10; ++i) assertEq(ch[i].minFuel, STAKE_UNIT * LibSendling.stakeBand(ch[i].shine), "unit x band of its base Shine");
        uint256 w0 = bal(bob, LibLedger.SEND);
        vm.prank(bob);
        sl.sendlingAdopt(id, 6);
        SendlingInfo memory v = info(id);
        assertEq(v.minFuel, ch[6].minFuel);
        assertEq(v.fuel, ch[6].minFuel, "paid in at adoption");
        assertEq(v.freeFuel, 0);
        assertEq(v.baseShine, ch[6].shine);
        assertEq(w0 - bal(bob, LibLedger.SEND), ch[6].minFuel);
        _books();
        // withdraw down to the stake, never into it
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughFuel.selector, id, 0, 1));
        fuel.sendlingUnfuel(id, 1);
        vm.prank(bob);
        fuel.sendlingFuel(id, 300e18);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughFuel.selector, id, 300e18, 300e18 + 1));
        fuel.sendlingUnfuel(id, 300e18 + 1);
        vm.prank(bob);
        fuel.sendlingUnfuel(id, 300e18);
        assertEq(info(id).fuel, ch[6].minFuel);
        // nor does another module's payout dip into it
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughFuel.selector, id, 0, 1));
        mod_.mockModPay(id, carol, 1);
        // the stake travels with a sale
        vm.prank(bob);
        ledger.transfer(carol, id, 1);
        assertEq(info(id).minFuel, ch[6].minFuel);
    }

    function test_TheFreeBoxStaysFreeAndAStakedAdoptionIsTheWalletsOwn() public {
        assertEq(info(a).minFuel, 0, "the starter batch has no stake");
        assertEq(info(a).fuel, 0);
        uint256 id = sladmin.sendlingGrantBoxes(shop, emmaId, 1); // to Emma's vault
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingOpen, (id)));
        vm.roll(block.number + 2);
        sl.sendlingSettle(id);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingAdopt, (id, 0)));
        // a wallet short of the stake can't adopt it
        giveSend(carol, SHOP_PRICE);
        vm.prank(carol);
        uint256 c = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        openAndSettle(carol, c);
        vm.prank(carol);
        vm.expectRevert();
        sl.sendlingAdopt(c, 0);
    }

    // ------------------------------------------------------------------
    // the hooks
    // ------------------------------------------------------------------

    function test_HooksAreDiamondOnly() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingOnlyDiamond.selector, alice));
        fuel.sendlingGrantXp(a, 10, "x");
        vm.expectRevert(abi.encodeWithSelector(SendlingOnlyDiamond.selector, address(this)));
        fuel.sendlingSetRenter(a, bobId, uint64(block.timestamp + 1));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingOnlyDiamond.selector, alice));
        fuel.sendlingFuelCredit(a, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingOnlyDiamond.selector, alice));
        fuel.sendlingFuelPay(a, alice, 1);
    }

    /// @dev The relay calls the diamond from itself: the hooks are not relayable, and even one the owner marked
    ///      relayable by mistake refuses to run.
    function test_TheRelayNeverReachesAHook() public {
        bytes[5] memory calls = [
            abi.encodeCall(SendlingFuelFacet.sendlingGrantXp, (a, 10, bytes32("x"))),
            abi.encodeCall(SendlingFuelFacet.sendlingSetRenter, (a, bobId, uint64(block.timestamp + 1 days))),
            abi.encodeCall(SendlingFuelFacet.sendlingFuelCredit, (a, 1)),
            abi.encodeCall(SendlingFuelFacet.sendlingFuelPay, (a, bob, 1)),
            abi.encodeCall(SendlingFuelFacet.sendlingFuelCreditEarned, (a, 1, 0))
        ];
        bytes4[5] memory sels = [
            SendlingFuelFacet.sendlingGrantXp.selector,
            SendlingFuelFacet.sendlingSetRenter.selector,
            SendlingFuelFacet.sendlingFuelCredit.selector,
            SendlingFuelFacet.sendlingFuelPay.selector,
            SendlingFuelFacet.sendlingFuelCreditEarned.selector
        ];
        for (uint256 i; i < 5; ++i) {
            assertFalse(views.rhIsRelayable(sels[i]), "the seed never marks a hook");
            vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, sels[i]));
            relay(bobId, calls[i]);
            slt.slTestForceRelayable(sels[i], true);
            vm.expectRevert(abi.encodeWithSelector(SendlingOnlyDiamond.selector, diamond));
            relay(bobId, calls[i]);
        }
        assertEq(info(a).renter, 0);
        assertEq(info(a).xp, 0);
    }

    /// @dev Bug: game managers could grant (and drop) any amount of XP. A hook grant is capped per grant and per
    ///      Sendling per day; XP drops have their own budget (SendlingCare.t.sol).
    function test_Fix_GrantsAreCappedPerGrantAndPerDay() public {
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 1_001, 1_000));
        mod_.mockModGrantXp(a, 1_001);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 0, 1_000));
        mod_.mockModGrantXp(a, 0);
        for (uint256 i; i < 6; ++i) mod_.mockModGrantXp(a, 1_000);
        assertEq(info(a).xp, 5_000, "5,000 a Sendling a day");
        vm.warp(block.timestamp + 1 days);
        mod_.mockModGrantXp(a, 1_000);
        assertEq(info(a).xp, 6_000);
        uint256 box = claim(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        mod_.mockModGrantXp(box, 10);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        mod_.mockModGrantXp(a, 10);
    }

    function test_SetRenterChecks() public {
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        mod_.mockModSetRenter(a, 99, uint64(block.timestamp + 1));
        vm.expectRevert(abi.encodeWithSelector(SendlingBadUntil.selector, uint64(block.timestamp)));
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp));
        uint256 box = claim(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        mod_.mockModSetRenter(box, aliceId, uint64(block.timestamp + 1));
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        assertEq(slv.sendlingPlayerOf(a), bobId);
        assertTrue(info(a).rented);
        mod_.mockModSetRenter(a, 0, 123); // ends it
        assertEq(slv.sendlingPlayerOf(a), aliceId);
        assertEq(info(a).rentUntil, 0);
    }

    function test_FuelCreditMustBeBacked() public {
        vm.prank(alice);
        fuel.sendlingFuel(a, 100e18);
        vm.expectRevert(abi.encodeWithSelector(SendlingFuelUnbacked.selector, 100e18, 101e18));
        mod_.mockModCreditUnbacked(a, 1e18);
        vm.prank(bob);
        mod_.mockModCredit(a, 40e18);
        assertEq(slv.sendlingFuelOf(a), 140e18);
        assertEq(slv.sendlingFuelEarnedOf(a), 40e18, "only the module's credit counts as earned");
        // credits stay open while paused: the SEND has already arrived
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(bob);
        mod_.mockModCredit(a, 1e18);
        _books();
    }

    /// @dev S9: a rental splits what the Sendling earned while rented (`sendlingFuelEarnedOf`). Before the fix a
    ///      renter took a listing whose Sendling held an unclaimed Rally place from an ended season, claimed it in
    ///      the same block and took the renter's split of a prize won before the rental. A credit now says when it
    ///      was earned; earned before the rental began, it is Fuel for the holder, not rental income.
    function test_S9_APrizeEarnedBeforeTheRentalIsNotRentalIncome() public {
        uint256 seasonEnd = block.timestamp;
        vm.warp(block.timestamp + 3 days);
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 7 days));
        vm.prank(bob);
        mod_.mockModCreditEarned(a, 100e18, seasonEnd); // the place Alice's Sendling won before the rental
        assertEq(slv.sendlingFuelOf(a), 100e18, "it is Fuel");
        assertEq(slv.sendlingFuelEarnedOf(a), 0, "but never rental income");
        vm.prank(bob);
        mod_.mockModCreditEarned(a, 30e18, block.timestamp); // earned during the rental
        assertEq(slv.sendlingFuelEarnedOf(a), 30e18, "what it earns while rented is shared");
        // outside a rental every credit counts as earned, as before
        mod_.mockModSetRenter(a, 0, 0);
        vm.prank(bob);
        mod_.mockModCreditEarned(a, 5e18, seasonEnd);
        assertEq(slv.sendlingFuelEarnedOf(a), 35e18);
        _books();
    }

    function test_FuelPayPaysOutOfTheSendlingsFuelOnly() public {
        uint256 b = adopt(bob, 0);
        vm.prank(alice);
        fuel.sendlingFuel(a, 100e18);
        vm.prank(bob);
        fuel.sendlingFuel(b, 50e18);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughFuel.selector, b, 50e18, 51e18));
        mod_.mockModPay(b, carol, 51e18);
        mod_.mockModPay(b, carol, 20e18);
        assertEq(bal(carol, LibLedger.SEND), 20e18);
        assertEq(slv.sendlingFuelOf(b), 30e18);
        assertEq(slv.sendlingFuelOf(a), 100e18, "another Sendling's Fuel is untouched");
        assertEq(slv.sendlingFuelEarnedOf(b), 0, "its Fuel was a top-up");
        vm.expectRevert(SendlingZeroAddress.selector);
        mod_.mockModPay(b, address(0), 1);
        vm.expectRevert(SendlingZeroAmount.selector);
        mod_.mockModPay(b, carol, 0);
        _books();
    }

    function testFuzz_EscrowBacksFuel(uint96 x, uint96 y, uint96 z) public {
        uint256 b = adopt(bob, 0);
        uint256 fx = bound(x, 1, 1_000_000e18);
        uint256 fy = bound(y, 1, 1_000_000e18);
        vm.prank(alice);
        fuel.sendlingFuel(a, fx);
        vm.prank(bob);
        mod_.mockModCredit(b, fy);
        uint256 out = bound(z, 0, fx);
        if (out != 0) {
            vm.prank(alice);
            fuel.sendlingUnfuel(a, out);
        }
        SendlingConfigView memory c = slr.sendlingConfig();
        assertEq(c.fuelTotal, fx + fy - out);
        assertEq(c.escrowSend, c.fuelTotal);
    }

    // ------------------------------------------------------------------
    // Shine and the wardrobe
    // ------------------------------------------------------------------

    function test_ShineCountsWhatTheSendlingItselfWears() public {
        int256[6] memory t = slv.sendlingTraitsOf(a);
        uint256 shine = slv.sendlingShineOf(a);
        uint256 base = info(a).baseShine;
        assertEq(shine, base, "its base Shine (its start level's): traits no longer count");
        wardrobe.mockWardrobeSet(a, [int256(2), 0, -1, 3], 40);
        int256[6] memory w = slv.sendlingTraitsOf(a);
        assertEq(w[0], t[0] + 2);
        assertEq(w[2], t[2] - 1);
        assertEq(w[3], t[3] + 3);
        assertEq(w[4], t[4], "eye shape: no wardrobe");
        assertEq(slv.sendlingShineOf(a), base + 40);
        // active or not, sold or not: what it wears is its own
        uint256 b = adoptBought(alice, 1);
        vm.prank(alice);
        care.sendlingSetActive(b);
        assertEq(slv.sendlingShineOf(a), base + 40, "not active, still dressed");
        vm.prank(alice);
        ledger.transfer(bob, a, 1);
        assertEq(slv.sendlingShineOf(a), base + 40, "it went with the Sendling");
        assertEq(slv.sendlingShineOf(b), info(b).baseShine, "another Sendling wears nothing of it");
        // a broken or short-answering wardrobe reads as nothing worn
        wardrobe.mockWardrobeMode(1);
        assertEq(slv.sendlingShineOf(a), shine);
        wardrobe.mockWardrobeMode(2);
        assertEq(slv.sendlingShineOf(a), shine);
    }

    function test_ShineWithoutAWardrobeModule() public {
        bytes4[] memory gone = new bytes4[](1);
        gone[0] = MockWardrobeFacet.wardrobeBonusOf.selector;
        IDiamond.FacetCut[] memory cut = new IDiamond.FacetCut[](1);
        cut[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutter.diamondCut(cut, address(0), "");
        assertEq(slv.sendlingShineOf(a), info(a).baseShine);
        SendlingInfo memory v = info(a);
        assertTrue(v.active);
        assertEq(v.wardrobeShine, 0);
        assertEq(v.shine, v.baseShine);
    }

    function test_RarityPerTrait() public view {
        assertEq(slr.sendlingRarityOf([int256(49), 50, 0, 99, -3, 120]), 51 + 51 + 100 + 100 + 103 + 121);
    }

    // ------------------------------------------------------------------
    // what a Send ID holds
    // ------------------------------------------------------------------

    function test_IdsOfScansHoldingsInPages() public {
        giveSend(alice2, 3 * SHOP_PRICE);
        vm.prank(alice2);
        uint256 first = sl.sendlingBuyBox(shop, 3, SHOP_PRICE); // serials 2, 3, 4 in alice2
        vm.prank(bob);
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE); // serial 5
        uint256 e = abi.decode(relay(emmaId, abi.encodeCall(SendlingFacet.sendlingClaimStarter, ())), (uint256)); // 6, in a vault
        (uint256[] memory ids, uint256 next) = slv.sendlingIdsOf(aliceId, 0, 3);
        assertEq(ids.length, 3);
        assertEq(ids[0], a);
        assertEq(ids[1], first);
        assertEq(next, 4);
        (ids, next) = slv.sendlingIdsOf(aliceId, next, 100);
        assertEq(ids.length, 1);
        assertEq(next, 0, "done");
        (ids,) = slv.sendlingIdsOf(emmaId, 1, 100);
        assertEq(ids.length, 1);
        assertEq(ids[0], e);
        (ids,) = slv.sendlingIdsOf(carolId, 1, 100);
        assertEq(ids.length, 0);
        (ids, next) = slv.sendlingIdsOf(aliceId, 50, 10);
        assertEq(ids.length, 0);
        assertEq(next, 0);
    }

    // ------------------------------------------------------------------
    // the views' edges
    // ------------------------------------------------------------------

    function test_ViewsRefuseWhatTheyCannotAnswer() public {
        uint256 box = claim(bob);
        uint256 none = LibSendlingIds.sendlingId(999);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, none));
        slv.sendlingInfo(none);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, 5));
        slv.sendlingInfo(5); // not a Sendling id at all
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_OPENED));
        slv.sendlingChoices(box);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        slv.sendlingTraitsOf(box);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        slv.sendlingShineOf(box);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        slv.sendlingSkillPointsOf(box);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, none));
        slv.sendlingLevelOf(none);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchDrop.selector, 1));
        slr.sendlingXpDrop(1);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchBatch.selector, 3));
        slr.sendlingBatch(3);
        assertEq(slv.sendlingPlayerOf(none), 0);
        assertEq(slv.sendlingActiveOf(carolId), 0);
        assertEq(slv.sendlingFuelEarnedOf(none), 0);
        assertEq(slv.sendlingPlayerOf(box), bobId, "a box's player is its holder");
        (uint256 xp, uint256 lvl) = slv.sendlingLevelOf(box);
        assertEq(xp, 0);
        assertEq(lvl, 1);
    }

    function test_AccountBatchesAndConfigViews() public view {
        SendlingBatchView[] memory list = slr.sendlingBatches();
        assertEq(list.length, 2);
        assertTrue(list[0].starter);
        assertEq(list[1].price, SHOP_PRICE);
        assertEq(list[1].left, 100);
        SendlingAccountView memory av = slv.sendlingAccount(aliceId);
        assertEq(av.account, aliceId);
        assertEq(av.active, a);
        assertTrue(av.starterClaimed);
        assertEq(av.vault, LibSendling.vaultOf(aliceId));
        assertEq(av.streakDays, 0);
        SendlingConfigView memory c = slr.sendlingConfig();
        assertEq(c.minted, 1);
        assertEq(c.maxBuy, 10);
        assertEq(c.maxGrant, 50);
        assertEq(c.grantMax, 1_000);
        assertEq(c.grantDayCap, 5_000);
        SendlingInfo memory v = info(a);
        assertEq(v.serial, 1);
        assertEq(v.batch, 1);
        assertEq(v.holder, alice);
        assertEq(v.holderAccount, aliceId);
        assertEq(v.player, aliceId);
        assertEq(v.name, "Sendling #1");
        assertFalse(v.named);
        assertTrue(v.active);
        assertEq(v.tintName, slr.sendlingTintPacks()[v.tint].name);
    }

    // ------------------------------------------------------------------
    // earned Fuel and the adopted view (for the rental module)
    // ------------------------------------------------------------------

    /// @dev Bug (found by the rental builder): a player's own top-up during a rental counted as earned Fuel, so the
    ///      rental split it like income. Earned Fuel is only what modules credit through the hook.
    function test_Fix_ATopUpIsNotEarnedFuelButAModuleCreditIs() public {
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 3 days));
        uint256 e0 = slv.sendlingFuelEarnedOf(a);
        vm.prank(bob); // the renter tops it up
        fuel.sendlingFuel(a, 1_000e18);
        vm.prank(alice); // and so does its holder
        fuel.sendlingFuel(a, 500e18);
        assertEq(slv.sendlingFuelEarnedOf(a), e0, "a top-up leaves earned unchanged");
        assertEq(slv.sendlingFuelOf(a), 1_500e18, "but it is Fuel");
        vm.prank(bob);
        mod_.mockModCredit(a, 70e18); // a rally prize, say
        assertEq(slv.sendlingFuelEarnedOf(a) - e0, 70e18, "a module credit raises it");
        assertEq(info(a).fuelEarned, 70e18);
        // the stake paid at adoption is the player's own too
        uint256 b = adoptBought(alice, 1);
        assertGt(info(b).fuel, 0);
        assertEq(slv.sendlingFuelEarnedOf(b), 0, "the stake is not earnings");
        _books();
    }

    function test_AdoptedOfIsTrueOnlyForALiveAdoptedSendling() public {
        assertTrue(slv.sendlingAdoptedOf(a));
        vm.prank(bob);
        uint256 id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        assertFalse(slv.sendlingAdoptedOf(id), "sealed");
        vm.prank(bob);
        sl.sendlingOpen(id);
        assertFalse(slv.sendlingAdoptedOf(id), "opening");
        vm.roll(block.number + 2);
        sl.sendlingSettle(id);
        assertFalse(slv.sendlingAdoptedOf(id), "opened, not yet adopted");
        vm.prank(bob);
        sl.sendlingAdopt(id, 0);
        assertTrue(slv.sendlingAdoptedOf(id), "adopted");
        assertFalse(slv.sendlingAdoptedOf(LibSendlingIds.sendlingId(999)), "no such Sendling");
        assertFalse(slv.sendlingAdoptedOf(4), "not a Sendling id at all");
        uint256 heir = adopt(bob, 0);
        vm.prank(bob);
        fuel.sendlingSendOff(id, heir);
        assertFalse(slv.sendlingAdoptedOf(id), "sent off: no longer a live Sendling");
    }
}
