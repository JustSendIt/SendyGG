// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import {KaFixture} from "./KaFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdArena, IKdArenaEvents} from "../../contracts/kingdoms/libraries/LibKdArena.sol";
import {
    ArenaFacet,
    ArenaNoSuchArena,
    ArenaOccupied,
    ArenaEmpty,
    ArenaCoolingDown,
    ArenaNotEnoughSend,
    ArenaNotHost,
    ArenaDailyTooSoon,
    ArenaPotEmpty,
    ArenaFeeTooHigh,
    ArenaChallengePending,
    ArenaNoChallenge,
    ArenaSettleTooEarly
} from "../../contracts/kingdoms/ArenaFacet.sol";
import {KdRewardTooHigh} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {ArenaInit, ArenaAlreadyInitialized} from "../../contracts/kingdoms/init/ArenaInit.sol";

contract ArenaTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.arena";
    uint256 internal constant BASIC = 0;
    uint256 internal constant HILL = 1;
    uint256 internal constant PIT = 1; // basic: 10 SEND, cooldown 600
    uint256 internal constant HILL_ID = 1; // hill: 50 SEND, cooldown 600

    uint256 internal a1; // alice's warrior
    uint256 internal b1; // bob's warrior
    uint256 internal c1; // carol's mage
    address internal escrow;

    function setUp() public {
        setUpKa();
        cutArena();
        a1 = mintHero(alice, "Arthur", 0);
        b1 = mintHero(bob, "Bobby", 0);
        c1 = mintHero(carol, "Merlin", 2);
        giveSend(alice, 100 * GOLD);
        giveSend(bob, 100 * GOLD);
        giveSend(carol, 100 * GOLD);
        escrow = ledger.ledgerEscrowOf(MODULE);
    }

    // ------------------------------------------------------------------
    // init and owner
    // ------------------------------------------------------------------

    function test_InitSeedsArenasAndConfig() public view {
        assertEq(arena.arenaBasicCount(), 2);
        assertEq(arena.arenaHillCount(), 1);
        _assertArena(arena.arenaBasicAt(1), 1, 10 * GOLD, 600, "Training Pit");
        _assertArena(arena.arenaBasicAt(2), 2, 100 * GOLD, 3600, "Champion's Ring");
        _assertArena(arena.arenaHillAt(1), 1, 50 * GOLD, 600, "King of the Hill");
        ArenaFacet.ArenaConfig memory c = arena.arenaConfig();
        assertEq(c.dailyReward, 100 * GOLD);
        assertEq(c.dailyPeriod, 1 days);
        assertEq(c.feeBps, 0);
        assertEq(c.maxFeeBps, 1000);
        assertEq(c.agilityBonus, 10);
        assertEq(c.rollBase, 100);
        assertEq(c.rollSpan, 99);
        assertEq(c.pot, 0);
    }

    function test_InitRunsOnce() public {
        ArenaInit again = new ArenaInit();
        vm.expectRevert(ArenaAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(ArenaInit.initArena, ()));
    }

    function test_OwnerFunctions() public {
        bytes memory err = abi.encodeWithSelector(NotContractOwner.selector, alice, owner);
        vm.startPrank(alice);
        vm.expectRevert(err);
        arena.arenaCreateBasic(1, 1, "x", "");
        vm.expectRevert(err);
        arena.arenaCreateHill(1, 1, "x", "");
        vm.expectRevert(err);
        arena.arenaSetFee(1);
        vm.expectRevert(err);
        arena.arenaSetDailyReward(1);
        vm.stopPrank();

        assertEq(arena.arenaCreateBasic(5 * GOLD, 60, "Alley", "u"), 3);
        assertEq(arena.arenaCreateHill(7 * GOLD, 120, "Peak", ""), 2);
        _assertArena(arena.arenaHillAt(2), 2, 7 * GOLD, 120, "Peak");
        vm.expectRevert(abi.encodeWithSelector(ArenaFeeTooHigh.selector, 1001));
        arena.arenaSetFee(1001);
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaFeeSet(1000);
        arena.arenaSetFee(1000);
        arena.arenaSetDailyReward(5 * GOLD);
        assertEq(arena.arenaConfig().feeBps, 1000);
        assertEq(arena.arenaConfig().dailyReward, 5 * GOLD);
    }

    // ------------------------------------------------------------------
    // basic arena
    // ------------------------------------------------------------------

    function test_EnterBasicStakesTheCost() public {
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaEntered(BASIC, PIT, a1, alice);
        vm.prank(alice);
        arena.arenaEnterBasic(a1, PIT);
        assertEq(bal(alice, SEND), 90 * GOLD);
        assertEq(bal(escrow, SEND), 10 * GOLD);
        assertEq(arena.arenaEscrowedSend(), 10 * GOLD);
        assertEq(heroOf(a1).status, LibKdHero.ARENA);
        LibKdArena.Arena memory a = arena.arenaBasicAt(PIT);
        assertFalse(a.open);
        assertEq(a.hostId, a1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaOccupied.selector, BASIC, PIT, a1));
        arena.arenaEnterBasic(b1, PIT);
    }

    function test_BasicHostWinsTheChallengersCost() public {
        _host(alice, a1, BASIC, PIT);
        _rig(a1, b1); // alice's host wins
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaChallenged(BASIC, PIT, b1, a1, bob, block.number);
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        assertEq(bal(bob, SEND), 90 * GOLD); // the wager waits in escrow
        assertEq(bal(escrow, SEND), 20 * GOLD);
        assertEq(arena.arenaEscrowedSend(), 20 * GOLD);
        assertEq(heroOf(b1).status, LibKdHero.ARENA);
        vm.roll(block.number + 1);
        vm.expectEmit(true, true, true, false, diamond);
        emit IKdArenaEvents.ArenaFought(BASIC, PIT, a1, b1, 0, 0, 0);
        vm.prank(carol); // anyone may settle
        (uint256 winner, uint256 loser) = arena.arenaSettleBasic(PIT);
        assertEq(winner, a1);
        assertEq(loser, b1);
        assertEq(bal(alice, SEND), 110 * GOLD); // stake back + bob's cost
        assertEq(bal(bob, SEND), 90 * GOLD);
        assertEq(bal(escrow, SEND), 0);
        assertEq(arena.arenaEscrowedSend(), 0);
        assertEq(heroOf(a1).status, LibKdHero.IDLE);
        assertEq(heroOf(b1).status, LibKdHero.IDLE);
        assertEq(heroOf(b1).currentHealth, 0);
        LibKdArena.Arena memory a = arena.arenaBasicAt(PIT);
        assertTrue(a.open);
        assertEq(a.hostId, 0);
        assertEq(arena.arenaRecord(a1).wins, 1);
        assertEq(arena.arenaRecord(b1).losses, 1);
        assertEq(arena.arenaLastFight(BASIC, a1, PIT), T0);
        assertEq(arena.arenaLastFight(BASIC, b1, PIT), T0);
    }

    function test_BasicChallengerWinsTheStake() public {
        _host(alice, a1, BASIC, PIT);
        _rig(b1, a1); // bob's challenger wins
        (uint256 winner,) = _fightBasic(bob, b1, PIT);
        assertEq(winner, b1);
        assertEq(bal(bob, SEND), 110 * GOLD);
        assertEq(bal(alice, SEND), 90 * GOLD);
        assertEq(bal(escrow, SEND), 0);
        assertEq(arena.arenaRecord(b1).wins, 1);
        assertEq(arena.arenaRecord(a1).losses, 1);
        assertEq(heroOf(a1).currentHealth, 0);
    }

    function test_TiesGoToTheHost() public {
        _host(alice, a1, BASIC, PIT);
        setStat(a1, F_STRENGTH, 0);
        setStat(b1, F_STRENGTH, 0);
        (uint256 winner,) = _fightBasic(bob, b1, PIT);
        assertEq(winner, a1);
    }

    function test_BasicCooldownAfterAFight() public {
        _host(alice, a1, BASIC, PIT);
        _rig(a1, b1);
        _fightBasic(bob, b1, PIT);
        // cooldown 600: half 300, agility 10 < 300: 300 - 10 + 10 = 300
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaCoolingDown.selector, a1, T0 + 300));
        arena.arenaEnterBasic(a1, PIT);
        vm.warp(T0 + 300);
        _host(alice, a1, BASIC, PIT);
        setStat(b1, F_CUR_HEALTH, 12);
        _fightBasic(bob, b1, PIT); // bob's cooldown ran out at T0 + 300 too
    }

    function test_FightAndEnterChecks() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaEmpty.selector, BASIC, PIT));
        arena.arenaFightBasic(b1, PIT);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaNoSuchArena.selector, BASIC, 9));
        arena.arenaEnterBasic(b1, 9);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaNoSuchArena.selector, HILL, 0));
        arena.arenaEnterHill(b1, 0);
        uint256 vault = arena.arenaCreateBasic(100 * GOLD + 1, 60, "Vault", "");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaNotEnoughSend.selector, bob, 100 * GOLD, 100 * GOLD + 1));
        arena.arenaEnterBasic(b1, vault);

        _host(alice, a1, BASIC, PIT);
        uint256 poor = mintHero(makeAddr("poor"), "Poor", 0);
        vm.prank(makeAddr("poor"));
        vm.expectRevert(abi.encodeWithSelector(ArenaNotEnoughSend.selector, makeAddr("poor"), 0, 10 * GOLD));
        arena.arenaFightBasic(poor, PIT);
        setStat(b1, F_STATUS, LibKdHero.GOLD_QUEST);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, b1, LibKdHero.GOLD_QUEST));
        arena.arenaFightBasic(b1, PIT);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, b1, carol));
        arena.arenaFightBasic(b1, PIT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, a1, LibKdHero.ARENA));
        arena.arenaFightBasic(a1, PIT); // the host cannot fight itself
    }

    function test_LeaveBasicRefundsTheStake() public {
        _host(alice, a1, BASIC, PIT);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, a1, bob));
        arena.arenaLeaveBasic(a1, PIT);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaNotHost.selector, BASIC, PIT, b1));
        arena.arenaLeaveBasic(b1, PIT);
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaLeft(BASIC, PIT, a1);
        vm.prank(alice);
        arena.arenaLeaveBasic(a1, PIT);
        assertEq(bal(alice, SEND), 100 * GOLD);
        assertEq(arena.arenaEscrowedSend(), 0);
        assertEq(heroOf(a1).status, LibKdHero.IDLE);
        assertTrue(arena.arenaBasicAt(PIT).open);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaNotHost.selector, BASIC, PIT, a1));
        arena.arenaLeaveBasic(a1, PIT);
    }

    /// @dev The stake travels with the hero: whoever holds the host when the
    ///      fight happens is paid.
    function test_PayoutGoesToTheHostsCurrentHolder() public {
        _host(alice, a1, BASIC, PIT);
        vm.prank(alice);
        ledger.transfer(carol, LibKdHero.ledgerId(a1), 1);
        _rig(a1, b1);
        _fightBasic(bob, b1, PIT);
        assertEq(bal(carol, SEND), 120 * GOLD);
        assertEq(bal(alice, SEND), 90 * GOLD);
    }

    // ------------------------------------------------------------------
    // hill
    // ------------------------------------------------------------------

    function test_HillHostWinsAndStays() public {
        _host(alice, a1, HILL, HILL_ID);
        assertEq(bal(alice, SEND), 50 * GOLD);
        vm.warp(T0 + 100);
        _rig(a1, b1);
        (uint256 winner,) = _fightHill(bob, b1, HILL_ID);
        assertEq(winner, a1);
        assertEq(bal(alice, SEND), 100 * GOLD);
        assertEq(bal(bob, SEND), 50 * GOLD);
        assertEq(bal(escrow, SEND), 50 * GOLD); // alice's stake stays
        assertEq(heroOf(a1).status, LibKdHero.ARENA);
        assertEq(arena.arenaHillAt(HILL_ID).hostId, a1);
        assertEq(arena.arenaRecord(a1).hillScore, 0);
    }

    /// @dev Regressions: Omni credited a winning hill challenger the cost AND
    ///      made it host with no stake behind it (its later refund was GOLD
    ///      from nothing), and left the new host idle, so it could quest while
    ///      hosting and could never leave. Here SEND is conserved and the new
    ///      host is in the arena and can leave.
    function test_HillChallengerTakesTheHillWithTheStake() public {
        _host(alice, a1, HILL, HILL_ID);
        vm.warp(T0 + 100);
        _rig(c1, a1);
        uint256 total = _held();
        (uint256 winner, uint256 loser) = _fightHill(carol, c1, HILL_ID);
        assertEq(winner, c1);
        assertEq(loser, a1);
        assertEq(bal(carol, SEND), 100 * GOLD); // the prize stays staked
        assertEq(bal(escrow, SEND), 50 * GOLD);
        assertEq(heroOf(c1).status, LibKdHero.ARENA);
        assertEq(heroOf(a1).status, LibKdHero.IDLE);
        assertEq(arena.arenaHillAt(HILL_ID).hostId, c1);
        assertEq(arena.arenaRecord(a1).hillScore, 100);
        assertEq(arena.arenaPreview(HILL, b1, HILL_ID).hostSince, T0 + 100);
        assertEq(_held(), total);

        vm.warp(T0 + 400);
        vm.prank(carol);
        arena.arenaLeaveHill(c1, HILL_ID);
        assertEq(bal(carol, SEND), 150 * GOLD);
        assertEq(bal(alice, SEND), 50 * GOLD);
        assertEq(bal(escrow, SEND), 0);
        assertEq(arena.arenaRecord(c1).hillScore, 300);
        assertEq(_held(), total);
        assertTrue(arena.arenaHillAt(HILL_ID).open);
    }

    function test_LeaveHillBanksTheScore() public {
        _host(alice, a1, HILL, HILL_ID);
        vm.warp(T0 + 250);
        vm.prank(alice);
        arena.arenaLeaveHill(a1, HILL_ID);
        assertEq(arena.arenaRecord(a1).hillScore, 250);
        assertEq(bal(alice, SEND), 100 * GOLD);
    }

    // ------------------------------------------------------------------
    // fee
    // ------------------------------------------------------------------

    function test_FeeRefillsThePot() public {
        arena.arenaSetFee(500); // 5%
        _host(alice, a1, BASIC, PIT);
        _rig(a1, b1);
        _fightBasic(bob, b1, PIT);
        assertEq(bal(alice, SEND), 109_500 ether);
        assertEq(bal(bob, SEND), 90 * GOLD);
        assertEq(potBalance(), 500 ether);

        vm.warp(T0 + 300);
        _host(alice, a1, BASIC, PIT);
        setStat(b1, F_CUR_HEALTH, 12);
        _rig(b1, a1);
        _fightBasic(bob, b1, PIT);
        assertEq(bal(bob, SEND), 99_500 ether);
        assertEq(potBalance(), 1 * GOLD);
        assertEq(arena.arenaPreview(BASIC, b1, PIT).fee, 500 ether);
    }

    function test_FeeOnTheHill() public {
        arena.arenaSetFee(1000); // 10%
        _host(alice, a1, HILL, HILL_ID);
        _rig(a1, b1);
        _fightHill(bob, b1, HILL_ID); // host wins: 45 to alice, 5 to the pot
        assertEq(bal(alice, SEND), 95 * GOLD);
        assertEq(bal(bob, SEND), 50 * GOLD);
        assertEq(potBalance(), 5 * GOLD);
        _rig(c1, a1);
        _fightHill(carol, c1, HILL_ID); // challenger wins: pays 5 on its prize
        assertEq(bal(carol, SEND), 95 * GOLD);
        assertEq(potBalance(), 10 * GOLD);
        assertEq(bal(escrow, SEND), 50 * GOLD);
    }

    // ------------------------------------------------------------------
    // daily reward
    // ------------------------------------------------------------------

    uint256 private constant MIDNIGHT = (T0 / 1 days + 1) * 1 days; // the next 00:00 UTC

    /// @dev Regression: Omni's `freeGold` minted 100 to anyone, every call.
    function test_DailyRewardOncePerDayFromThePot() public {
        fundPot(1_000 * GOLD);
        uint256 supply = ledger.totalSupply(SEND);
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaDailyRewardClaimed(alice, a1, 100 * GOLD);
        vm.prank(alice);
        assertEq(arena.arenaDailyReward(a1), 100 * GOLD);
        assertEq(bal(alice, SEND), 200 * GOLD);
        assertEq(potBalance(), 900 * GOLD);
        assertEq(ledger.totalSupply(SEND), supply);
        assertEq(arena.arenaDailyReadyAt(alice, a1), MIDNIGHT);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaDailyTooSoon.selector, alice, a1, MIDNIGHT));
        arena.arenaDailyReward(a1);
        vm.warp(MIDNIGHT - 1); // 23:59:59 UTC: still the same day
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaDailyTooSoon.selector, alice, a1, MIDNIGHT));
        arena.arenaDailyReward(a1);
        vm.warp(MIDNIGHT); // 00:00 UTC: a new day, however late yesterday's claim was
        vm.prank(alice);
        arena.arenaDailyReward(a1);
        assertEq(bal(alice, SEND), 300 * GOLD);
        assertEq(arena.arenaDailyReadyAt(alice, a1), MIDNIGHT + 1 days);
    }

    /// @dev Every daily thing resets at 00:00 UTC (the owner, 2026-12-13): the later of the two claims says which day.
    function test_DailyRewardOpensAtMidnightUtcForTheAccountAndTheHero() public {
        fundPot(1_000 * GOLD);
        vm.warp(MIDNIGHT - 60); // alice claims at 23:59
        vm.prank(alice);
        arena.arenaDailyReward(a1);
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(a1), 1);
        assertEq(arena.arenaDailyReadyAt(bob, a1), MIDNIGHT, "the hero's day");
        assertEq(arena.arenaDailyReadyAt(alice, b1), MIDNIGHT, "the account's day");
        assertEq(arena.arenaDailyReadyAt(bob, b1), 0);
        vm.warp(MIDNIGHT + 60);
        vm.prank(bob);
        arena.arenaDailyReward(b1);
        assertEq(arena.arenaDailyReadyAt(bob, a1), MIDNIGHT + 1 days, "bob's own claim is the later day");
        assertEq(arena.arenaDailyReadyAt(alice, a1), MIDNIGHT);
    }

    function test_DailyRewardIsPerAccountAndPerHero() public {
        fundPot(1_000 * GOLD);
        vm.prank(alice);
        arena.arenaDailyReward(a1);
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(a1), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaDailyTooSoon.selector, bob, a1, MIDNIGHT));
        arena.arenaDailyReward(a1); // the same hero cannot vouch twice a day
        vm.prank(bob);
        arena.arenaDailyReward(b1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaDailyTooSoon.selector, bob, a1, MIDNIGHT));
        arena.arenaDailyReward(a1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, b1, alice));
        arena.arenaDailyReward(b1);
    }

    function test_DailyRewardCappedToThePotAndRefusedWhenEmpty() public {
        vm.prank(alice);
        vm.expectRevert(ArenaPotEmpty.selector);
        arena.arenaDailyReward(a1);
        assertEq(arena.arenaDailyReadyAt(alice, a1), 0); // the day was not used up
        fundPot(30 * GOLD);
        vm.prank(alice);
        assertEq(arena.arenaDailyReward(a1), 30 * GOLD);
        arena.arenaSetDailyReward(0);
        fundPot(30 * GOLD);
        vm.prank(bob);
        vm.expectRevert(ArenaPotEmpty.selector);
        arena.arenaDailyReward(b1);
    }

    // ------------------------------------------------------------------
    // pause and views
    // ------------------------------------------------------------------

    function test_PauseBlocksEntriesFightsAndClaimsNotLeaves() public {
        fundPot(1_000 * GOLD);
        _host(alice, a1, BASIC, PIT);
        _host(carol, c1, HILL, HILL_ID);
        admin.adminSetPaused(MODULE, true);
        bytes memory err = abi.encodeWithSelector(ModulePaused.selector, MODULE);
        vm.startPrank(bob);
        vm.expectRevert(err);
        arena.arenaEnterBasic(b1, 2);
        vm.expectRevert(err);
        arena.arenaEnterHill(b1, HILL_ID);
        vm.expectRevert(err);
        arena.arenaFightBasic(b1, PIT);
        vm.expectRevert(err);
        arena.arenaFightHill(b1, HILL_ID);
        vm.expectRevert(err);
        arena.arenaDailyReward(b1);
        vm.stopPrank();
        vm.prank(alice);
        arena.arenaLeaveBasic(a1, PIT);
        vm.prank(carol);
        arena.arenaLeaveHill(c1, HILL_ID);
        assertEq(arena.arenaEscrowedSend(), 0);
    }

    function test_Preview() public {
        _host(alice, a1, BASIC, PIT);
        ArenaFacet.ArenaView memory v = arena.arenaPreview(BASIC, b1, PIT);
        assertEq(v.arena.hostId, a1);
        assertEq(v.hostOwner, alice);
        assertEq(v.wait, 300);
        assertEq(v.readyAt, 300);
        assertEq(v.hostSince, 0);
        assertEq(v.fee, 0);
        setStat(b1, F_AGILITY, 300);
        assertEq(arena.arenaPreview(BASIC, b1, PIT).wait, 300); // agility >= half: half
        setStat(b1, F_AGILITY, 299);
        assertEq(arena.arenaPreview(BASIC, b1, PIT).wait, 11); // 300 - 299 + 10
        vm.expectRevert(abi.encodeWithSelector(ArenaNoSuchArena.selector, 2, 1));
        arena.arenaPreview(2, b1, 1);
    }

    /// @dev Attacks are strength x 1.00-1.98, damage is past defense, the
    ///      winner is the side with more health left, and SEND is conserved.
    function testFuzz_FightMaths(uint256[6] memory stats, bool hill) public {
        uint256 hs = bound(stats[0], 0, 1e12); // host strength
        uint256 cs = bound(stats[1], 0, 1e12); // challenger strength
        uint256 hDef = bound(stats[2], 0, 1e12);
        uint256 cDef = bound(stats[3], 0, 1e12);
        uint256 hCur = bound(stats[4], 0, 1e12);
        uint256 cCur = bound(stats[5], 0, 1e12);
        uint256 kind = hill ? HILL : BASIC;
        _host(alice, a1, kind, 1);
        _setFighter(a1, hs, hDef, hCur);
        _setFighter(b1, cs, cDef, cCur);
        uint256 total = _held();

        vm.recordLogs();
        uint256 winner;
        if (hill) (winner,) = _fightHill(bob, b1, 1);
        else (winner,) = _fightBasic(bob, b1, 1);
        (uint256 cAtk, uint256 hAtk) = _attacks(vm.getRecordedLogs());

        assertGe(cAtk, cs);
        assertLe(cAtk, (cs * 198) / 100);
        assertGe(hAtk, hs);
        assertLe(hAtk, (hs * 198) / 100);
        uint256 hostLeft = _after(hCur, hDef, cAtk);
        uint256 challengerLeft = _after(cCur, cDef, hAtk);
        assertEq(heroOf(a1).currentHealth, hostLeft);
        assertEq(heroOf(b1).currentHealth, challengerLeft);
        assertEq(winner, challengerLeft > hostLeft ? b1 : a1);
        assertEq(_held(), total);
        assertEq(bal(escrow, SEND), arena.arenaEscrowedSend());
    }

    // ------------------------------------------------------------------
    // challenge, then settle
    // ------------------------------------------------------------------

    function test_SettleFromTheNextBlockOnly() public {
        _host(alice, a1, BASIC, PIT);
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        uint256 n = block.number;
        vm.expectRevert(abi.encodeWithSelector(ArenaSettleTooEarly.selector, BASIC, PIT, n + 1));
        arena.arenaSettleBasic(PIT);
        vm.roll(n + 1);
        arena.arenaSettleBasic(PIT);
        vm.expectRevert(abi.encodeWithSelector(ArenaNoChallenge.selector, BASIC, PIT));
        arena.arenaSettleBasic(PIT);
        vm.expectRevert(abi.encodeWithSelector(ArenaNoChallenge.selector, HILL, HILL_ID));
        arena.arenaSettleHill(HILL_ID);
    }

    /// @dev One pending challenge per arena, the challenger is busy until it
    ///      is settled, and the host cannot leave a pending fight.
    function test_PendingChallengeLocksTheArenaAndBothHeroes() public {
        _host(alice, a1, BASIC, PIT);
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(ArenaChallengePending.selector, BASIC, PIT, b1));
        arena.arenaFightBasic(c1, PIT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaChallengePending.selector, BASIC, PIT, b1));
        arena.arenaLeaveBasic(a1, PIT);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, b1, LibKdHero.ARENA));
        arena.arenaEnterHill(b1, HILL_ID);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArenaNotHost.selector, BASIC, PIT, b1));
        arena.arenaLeaveBasic(b1, PIT); // a challenger cannot back out
        vm.roll(block.number + 1);
        arena.arenaSettleBasic(PIT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArenaNotHost.selector, BASIC, PIT, a1));
        arena.arenaLeaveBasic(a1, PIT); // the fight sent the host home
    }

    /// @dev A challenge nobody settles within 256 blocks goes to the host with
    ///      no fight: a challenger who saw a losing hash cannot wait for a
    ///      re-roll.
    function test_ExpiredChallengeGoesToTheHost() public {
        _host(alice, a1, BASIC, PIT);
        _rig(b1, a1); // bob would have won
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        uint256 n = block.number;
        vm.roll(n + 256);
        assertFalse(arena.arenaChallengeOf(BASIC, PIT).expired);
        vm.roll(n + 257);
        ArenaFacet.ChallengeView memory v = arena.arenaChallengeOf(BASIC, PIT);
        assertTrue(v.settleable);
        assertTrue(v.expired);
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaChallengeExpired(BASIC, PIT, b1);
        vm.expectEmit(diamond);
        emit IKdArenaEvents.ArenaFought(BASIC, PIT, a1, b1, 0, 0, 0);
        (uint256 winner,) = arena.arenaSettleBasic(PIT);
        assertEq(winner, a1);
        assertEq(bal(alice, SEND), 110 * GOLD);
        assertEq(bal(bob, SEND), 90 * GOLD);
        assertEq(heroOf(a1).currentHealth, 12); // no fight, no damage
        assertEq(heroOf(b1).currentHealth, 12);
        assertEq(heroOf(b1).status, LibKdHero.IDLE);
        assertEq(arena.arenaRecord(b1).losses, 1);
    }

    function test_ExpiredHillChallengeKeepsTheHost() public {
        _host(alice, a1, HILL, HILL_ID);
        _rig(b1, a1);
        vm.prank(bob);
        arena.arenaFightHill(b1, HILL_ID);
        vm.roll(block.number + 300);
        (uint256 winner,) = arena.arenaSettleHill(HILL_ID);
        assertEq(winner, a1);
        assertEq(arena.arenaHillAt(HILL_ID).hostId, a1);
        assertEq(heroOf(a1).status, LibKdHero.ARENA);
        assertEq(heroOf(b1).status, LibKdHero.IDLE);
        assertEq(bal(alice, SEND), 100 * GOLD); // bob's 50 wager
        assertEq(bal(escrow, SEND), 50 * GOLD); // alice's stake stays
    }

    /// @dev The fight uses both heroes' numbers as they were at the challenge:
    ///      a level-up (or anything else) after it changes nothing.
    function test_FightUsesTheNumbersFixedAtTheChallenge() public {
        _host(alice, a1, BASIC, PIT);
        _rig(a1, b1); // as challenged, alice wins
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        _rig(b1, a1); // bob grows strong after the challenge
        setStat(b1, F_HEALTH, 50);
        setStat(b1, F_CUR_HEALTH, 50);
        vm.roll(block.number + 1);
        (uint256 winner,) = arena.arenaSettleBasic(PIT);
        assertEq(winner, a1);
        assertEq(heroOf(b1).currentHealth, 0); // alice's 1000+ attack, from 12 health
        assertEq(heroOf(a1).currentHealth, 12); // bob attacked with strength 0
    }

    function test_ChallengeView() public {
        ArenaFacet.ChallengeView memory v = arena.arenaChallengeOf(BASIC, PIT);
        assertFalse(v.pending);
        _host(alice, a1, BASIC, PIT);
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        v = arena.arenaChallengeOf(BASIC, PIT);
        assertTrue(v.pending);
        assertEq(v.challengerId, b1);
        assertEq(v.challenger, bob);
        assertEq(v.hostId, a1);
        assertEq(v.wager, 10 * GOLD);
        assertEq(v.challengeBlock, block.number);
        assertEq(v.settleFrom, block.number + 1);
        assertFalse(v.settleable);
        assertFalse(v.expired);
        vm.roll(block.number + 1);
        v = arena.arenaChallengeOf(BASIC, PIT);
        assertTrue(v.settleable);
        assertFalse(v.expired);
        vm.expectRevert(abi.encodeWithSelector(ArenaNoSuchArena.selector, BASIC, 9));
        arena.arenaChallengeOf(BASIC, 9);
    }

    function test_SettleStaysOpenWhilePaused() public {
        _host(alice, a1, BASIC, PIT);
        _rig(a1, b1);
        vm.prank(bob);
        arena.arenaFightBasic(b1, PIT);
        admin.adminSetPaused(MODULE, true);
        vm.roll(block.number + 1);
        arena.arenaSettleBasic(PIT);
        assertEq(bal(alice, SEND), 110 * GOLD);
        assertEq(arena.arenaEscrowedSend(), 0);
    }

    function test_DailyRewardIsBounded() public {
        vm.expectRevert(abi.encodeWithSelector(KdRewardTooHigh.selector, 10_000 * GOLD + 1, 10_000 * GOLD));
        arena.arenaSetDailyReward(10_000 * GOLD + 1);
        arena.arenaSetDailyReward(10_000 * GOLD);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _host(address who, uint256 heroId, uint256 kind, uint256 arenaId) internal {
        vm.prank(who);
        if (kind == BASIC) arena.arenaEnterBasic(heroId, arenaId);
        else arena.arenaEnterHill(heroId, arenaId);
    }

    /// @dev A whole fight: `who` challenges with `heroId`, a block passes, and
    ///      a bystander settles it.
    function _fightBasic(address who, uint256 heroId, uint256 arenaId) internal returns (uint256 winner, uint256 loser) {
        vm.prank(who);
        arena.arenaFightBasic(heroId, arenaId);
        vm.roll(block.number + 1);
        vm.prank(makeAddr("settler"));
        (winner, loser) = arena.arenaSettleBasic(arenaId);
    }

    function _fightHill(address who, uint256 heroId, uint256 hillId) internal returns (uint256 winner, uint256 loser) {
        vm.prank(who);
        arena.arenaFightHill(heroId, hillId);
        vm.roll(block.number + 1);
        vm.prank(makeAddr("settler"));
        (winner, loser) = arena.arenaSettleHill(hillId);
    }

    /// @dev Makes `winner` beat `loser` whatever the rolls.
    function _rig(uint256 winner, uint256 loser) internal {
        setStat(winner, F_STRENGTH, 1000);
        setStat(loser, F_STRENGTH, 0);
    }

    function _setFighter(uint256 heroId, uint256 strength, uint256 defense, uint256 current) internal {
        setStat(heroId, F_HEALTH, 1e12); // a fight's result is capped at max health
        setStat(heroId, F_STRENGTH, strength);
        setStat(heroId, F_DEFENSE, defense);
        setStat(heroId, F_CUR_HEALTH, current);
    }

    function _after(uint256 current, uint256 defense, uint256 attack) internal pure returns (uint256) {
        if (attack >= current + defense) return 0;
        if (attack >= defense) return current - (attack - defense);
        return current;
    }

    function _attacks(Vm.Log[] memory logs) internal pure returns (uint256 cAtk, uint256 hAtk) {
        bytes32 topic = IKdArenaEvents.ArenaFought.selector;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == topic) {
                (, cAtk, hAtk,) = abi.decode(logs[i].data, (uint256, uint256, uint256, uint256));
                return (cAtk, hAtk);
            }
        }
        revert("no ArenaFought");
    }

    /// @dev SEND held by the three players, the arena escrow and the pot.
    function _held() internal view returns (uint256) {
        return bal(alice, SEND) + bal(bob, SEND) + bal(carol, SEND) + bal(escrow, SEND) + potBalance();
    }

    function _assertArena(LibKdArena.Arena memory a, uint256 id, uint256 cost, uint256 cooldown, string memory name)
        internal
        pure
    {
        assertEq(a.id, id);
        assertEq(a.cost, cost);
        assertEq(a.cooldown, cooldown);
        assertEq(a.hostId, 0);
        assertTrue(a.open);
        assertEq(a.name, name);
    }
}
