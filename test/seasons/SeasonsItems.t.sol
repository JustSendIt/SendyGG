// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonStanding} from "../../contracts/seasons/SeasonsViewFacet.sol";

/// @dev Items: ids, the curve, release by week, every claim rule and refusal, the 14-day grace, the ledger
///      token a claim mints, and re-tuning the rules.
contract SeasonsItemsTest is SeasonsFixture {
    uint256 internal alice;
    address internal aliceW;

    function setUp() public {
        setUpSeasons();
        (alice, aliceW) = open("alice");
    }

    // ------------------------------------------------------------------
    // the catalogue's numbers
    // ------------------------------------------------------------------

    function test_TheCurveRisesWeekByWeekAndItemByItem() public view {
        uint256 last;
        for (uint256 w = 1; w <= 13; ++w) {
            for (uint256 i; i < 4; ++i) {
                uint256 xp = needed(1, w, i);
                assertEq(xp, curve(w, i));
                assertGt(xp, last, "every item needs more than the one before");
                last = xp;
            }
        }
        assertEq(needed(1, 1, 0), 300, "half a day of play: the first item");
        assertEq(needed(1, 7, 3), 24_024, "week 7's last item: 40.04 days, the casual player's reach");
        assertEq(needed(1, 8, 0), 27_516, "week 8's first: 45.86 days");
        assertEq(needed(1, 13, 3), 52_896, "week 13's last: 88.16 days of daily play");
    }

    function test_ItemsCarryLevelRaritySlotAndRelease() public view {
        uint8[13] memory rarity = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5];
        for (uint256 w = 1; w <= 13; ++w) {
            for (uint256 i; i < 4; ++i) {
                (uint256 s, uint256 week, uint256 idx, uint256 level, uint8 r, uint8 slot, uint256 releasedAt,) = views.seasonItem(item(1, w, i));
                assertEq(s, 1);
                assertEq(week, w);
                assertEq(idx, i);
                assertEq(level, 10 * w + i);
                assertEq(r, rarity[w - 1]);
                assertEq(slot, i);
                assertEq(releasedAt, T0 + (w - 1) * 7 days);
            }
        }
        // the crowns: week 13's idx 255 gold to 252 laurel, legendary, on the head, released at the season's end,
        // levelled by tier, needing no XP (rank earns them)
        for (uint256 tier = 1; tier <= 4; ++tier) {
            (,, uint256 cidx, uint256 clevel, uint8 crarity, uint8 cslot, uint256 cat, uint256 cxp) = views.seasonItem(crown(1, tier));
            assertEq(cidx, 256 - tier);
            assertEq(clevel, 155 - 5 * tier);
            assertEq(crarity, 5);
            assertEq(cslot, 0);
            assertEq(cat, T0 + 90 days);
            assertEq(cxp, 0);
        }
    }

    function test_ItemIdsThatCannotBeAreRefused() public {
        uint256[8] memory bad = [item(0, 1, 0), item(1, 0, 0), item(1, 14, 0), item(1, 1, 4), item(1, 12, 255), item(1, 12, 252), item(1, 13, 251), item(1, 255, 0)];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, bad[i]));
            views.seasonItem(bad[i]);
            vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, bad[i]));
            claimItem(aliceW, bad[i]);
        }
        for (uint256 tier = 1; tier <= 4; ++tier) {
            vm.expectRevert(abi.encodeWithSelector(SeasonCrownItem.selector, crown(1, tier)));
            claimItem(aliceW, crown(1, tier));
        }
    }

    // ------------------------------------------------------------------
    // claiming
    // ------------------------------------------------------------------

    function test_AClaimNeedsTheSeasonXpForTheItem() public {
        uint256 id = item(1, 1, 1); // 600 XP
        credit(alice, 599);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotEnoughXp.selector, id, 599, 600));
        claimItem(aliceW, id);
        credit(alice, 1);
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonItemClaimed(alice, id, 1, 11, 1);
        claimItem(aliceW, id);
        assertTrue(views.seasonOwns(alice, id));
        assertEq(views.seasonXp(1, alice), 600, "claiming spends no XP");
        // the cheaper item of the same week is still there to claim
        claimItem(aliceW, item(1, 1, 0));
    }

    function test_AClaimWaitsForItsWeek() public {
        credit(alice, 100_000);
        uint256 id = item(1, 2, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonItemNotReleased.selector, id, T0 + 7 days));
        claimItem(aliceW, id);
        vm.warp(T0 + 7 days - 1);
        vm.expectRevert(abi.encodeWithSelector(SeasonItemNotReleased.selector, id, T0 + 7 days));
        claimItem(aliceW, id);
        vm.warp(T0 + 7 days);
        claimItem(aliceW, id);
        // a later season's item waits for its season
        uint256 next = item(2, 1, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonItemNotReleased.selector, next, T0 + 90 days));
        claimItem(aliceW, next);
    }

    function test_EachItemOncePerAccount() public {
        credit(alice, 1_000);
        claimItem(aliceW, item(1, 1, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonAlreadyOwned.selector, item(1, 1, 0)));
        claimItem(aliceW, item(1, 1, 0));
        // another account claims its own
        (uint256 bob, address bobW) = open("bob");
        credit(bob, 300);
        claimItem(bobW, item(1, 1, 0));
        assertTrue(views.seasonOwns(bob, item(1, 1, 0)));
    }

    function test_ClaimsCloseFourteenDaysAfterTheSeason() public {
        credit(alice, 100_000);
        vm.warp(T0 + 90 days + 14 days - 1);
        claimItem(aliceW, item(1, 13, 0)); // in season 2, from season 1's XP
        assertEq(views.seasonXp(2, alice), 0);
        vm.warp(T0 + 90 days + 14 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonClaimsClosed.selector, 1, T0 + 104 days));
        claimItem(aliceW, item(1, 13, 1));
    }

    function test_ClaimsNeedALiveSendId() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        seasons.seasonClaimItem(item(1, 1, 0));
        credit(alice, 300);
        t.seasonsTestSetReadOnly(alice, uint64(T0 + 1 days));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, alice, uint64(T0 + 1 days)));
        claimItem(aliceW, item(1, 1, 0));
        vm.warp(T0 + 1 days);
        claimItem(aliceW, item(1, 1, 0));
    }

    function test_PausingStopsClaimsButNotTheCredit() public {
        admin.adminSetPaused("season", true);
        credit(alice, 300);
        assertEq(views.seasonXp(1, alice), 300, "season XP keeps counting while paused");
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("season")));
        claimItem(aliceW, item(1, 1, 0));
        admin.adminSetPaused("season", false);
        claimItem(aliceW, item(1, 1, 0));
    }

    function test_ItemsOfListsAnAccountsSeasonInOrder() public {
        credit(alice, 100_000);
        vm.warp(T0 + 40 days); // week 6
        uint256[4] memory ids = [item(1, 6, 2), item(1, 1, 0), item(1, 3, 3), item(1, 1, 1)];
        for (uint256 i; i < 4; ++i) claimItem(aliceW, ids[i]);
        uint256[] memory got = views.seasonItemsOf(alice, 1);
        assertEq(got.length, 4);
        assertEq(got[0], item(1, 1, 0));
        assertEq(got[1], item(1, 1, 1));
        assertEq(got[2], item(1, 3, 3));
        assertEq(got[3], item(1, 6, 2));
        assertEq(views.seasonItemsOf(alice, 2).length, 0);
        SeasonStanding memory st = views.seasonStandingOf(1, alice);
        assertEq(st.items, 4);
        assertEq(st.xp, 100_000);
        assertFalse(views.seasonOwns(alice, item(1, 2, 0)));
        assertFalse(views.seasonOwns(alice, 0));
        assertFalse(views.seasonOwns(alice, item(1, 1, 7)));
    }

    /// @dev A claim mints one ERC-6909 token of kind 9 (named in the ledger) to the claiming wallet. Holding is
    ///      what wearing needs: another account cannot wear it until it holds one.
    function test_AClaimMintsALedgerToken() public {
        credit(alice, 300);
        uint256 id = item(1, 1, 0);
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonItemDelivered(alice, id, aliceW);
        claimItem(aliceW, id);
        assertEq(ledger.totalSupply(lid(id)), 1);
        assertEq(ledger.balanceOf(aliceW, lid(id)), 1);
        assertEq(ledger.totalSupply(id), 0, "the item id itself is no ledger id");
        assertEq(ledger.ledgerKindOf(lid(id)), 9);
        assertEq(ledger.name(lid(id)), "Season 1 Week 1 Head");
        assertEq(ledger.symbol(lid(id)), "SEASON");
        assertEq(ledger.decimals(lid(id)), 0);
        assertEq(views.seasonLedgerId(id), lid(id));
        assertTrue(views.seasonClaimed(alice, id));
        (uint256 bob, address bobW) = open("bob");
        vm.prank(bobW);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOwned.selector, id));
        seasons.seasonEquip(0, id);
        assertFalse(views.seasonOwns(bob, id));
        assertFalse(views.seasonClaimed(bob, id));
        // the module's write functions: the five player moves, the vault's withdrawal, the board put right and the hook
        assertEq(loupe.facetFunctionSelectors(loupe.facetAddress(SeasonsFixtureSelectors.CLAIM_ITEM)).length, 8);
    }

    // ------------------------------------------------------------------
    // re-tuning
    // ------------------------------------------------------------------

    function test_TheOwnerRetunesTheCurveFromTheSeasonRunningNow() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonSetRules(1, rules(4, 300));

        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonRulesSet(1, rules(4, 300));
        sadmin.seasonSetRules(1, rules(4, 300));
        assertEq(needed(1, 13, 3), 26_448, "half the XP a day: half the XP an item");
        assertEq(views.seasonRules().scheduled.length, 1, "re-tuning the same season overwrites its entry");

        // a change scheduled for season 3 leaves season 2 on season 1's rules
        sadmin.seasonSetRules(3, rules(2, 1_200));
        assertEq(needed(2, 13, 3), 26_448);
        assertEq(needed(3, 1, 0), 600);
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, item(3, 1, 2)));
        views.seasonItem(item(3, 1, 2));
        vm.expectRevert(abi.encodeWithSelector(SeasonRulesTooEarly.selector, 2, 3));
        sadmin.seasonSetRules(2, rules(4, 600));

        // once season 2 runs, season 1's rules are history
        vm.warp(T0 + 90 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonRulesTooEarly.selector, 1, 2));
        sadmin.seasonSetRules(1, rules(4, 600));
    }

    function test_RulesMustMakeSense() public {
        SeasonRules memory r = rules(0, 600);
        vm.expectRevert(SeasonBadRules.selector);
        sadmin.seasonSetRules(1, r);
        r = rules(11, 600); // at most 10 a week: Season Hall's four and the six wardrobe pieces
        vm.expectRevert(SeasonBadRules.selector);
        sadmin.seasonSetRules(1, r);
        r = rules(4, 0);
        vm.expectRevert(SeasonBadRules.selector);
        sadmin.seasonSetRules(1, r);
        vm.expectRevert(abi.encodeWithSelector(SeasonRulesTooEarly.selector, 0, 1));
        sadmin.seasonSetRules(0, rules(4, 600));
    }

    function test_FewerItemsPerWeekCloseTheHigherSlots() public {
        sadmin.seasonSetRules(1, rules(2, 600));
        credit(alice, 100_000);
        claimItem(aliceW, item(1, 1, 1));
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, item(1, 1, 2)));
        claimItem(aliceW, item(1, 1, 2));
    }
}

library SeasonsFixtureSelectors {
    bytes4 internal constant CLAIM_ITEM = bytes4(keccak256("seasonClaimItem(uint256)"));
}
