// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount, RhReadOnly, RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";

/// @dev Toy Boxes: the init, batches and their levers, buying, the free starter, owner grants, opening, settling
///      (and re-arming past 256 blocks), the ten choices, adopting, the vault and its withdrawal, the relay, the pause.
contract SendlingBoxesTest is SendlingFixture {
    function setUp() public {
        setUpSendling();
    }

    // ------------------------------------------------------------------
    // the init
    // ------------------------------------------------------------------

    function test_InitSetsTheStarterBatchAndDefaults() public view {
        SendlingConfigView memory c = slr.sendlingConfig();
        assertTrue(c.initialized);
        assertEq(c.starterBatch, 1);
        assertEq(c.batches, 2, "starter + the fixture's shop");
        assertEq(c.respecFee, 50_000e18);
        assertEq(c.rideAlongBps, 2_000);
        assertEq(c.escrow, escrow);
        SendlingBatchView memory b = slr.sendlingBatch(1);
        assertTrue(b.starter);
        assertEq(b.maxSize, 0);
        assertEq(b.price, 0);
        assertEq(b.tints, SL_ALL_TINTS);
        assertEq(b.stakeUnit, 0, "the free box stays free");
        assertFalse(b.open);
    }

    function test_InitCannotRunTwice() public {
        SendlingInit init = new SendlingInit();
        vm.expectRevert(SendlingAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(SendlingInit.initSendling, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        init.initSendling();
    }

    // ------------------------------------------------------------------
    // batches
    // ------------------------------------------------------------------

    function test_BatchLeversAreOwnerOnlyAndBounded() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingBatchCreate(10, 1, 1, 0, true, 0);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(uint32(LibSendling.MAX_BATCH_SIZE + 1), 1, 1, 0, true, 0);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(10, uint128(LibSendling.MAX_BOX_PRICE + 1), 1, 0, true, 0);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(10, 1, 0, 0, true, 0); // no tint pack
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(10, 1, SL_ALL_TINTS + 1, 0, true, 0); // a 14th pack
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(10, 1, 1, 2, true, 0); // no rule 2
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(10, 1, 1, 0, true, uint128(LibSendling.MAX_STAKE_UNIT + 1)); // stake unit bound
        uint256 b = sladmin.sendlingBatchCreate(uint32(LibSendling.MAX_BATCH_SIZE), uint128(LibSendling.MAX_BOX_PRICE), SL_ALL_TINTS, SL_RULE_TILT, false, 0);
        assertEq(b, 3);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingBatchSet(b, 10, 1, 1, 0, true, 0);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchBatch.selector, 9));
        sladmin.sendlingBatchSet(9, 10, 1, 1, 0, true, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingSetStarterBatch(b);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchBatch.selector, 0));
        sladmin.sendlingSetStarterBatch(0);
        // the free box stays free: no starter batch with a stake, and no stake on the starter batch
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingSetStarterBatch(shop);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchSet(1, 0, 0, SL_ALL_TINTS, SL_RULE_EVEN, false, 1);
    }

    function test_BatchCountIsCapped() public {
        for (uint256 i = slr.sendlingConfig().batches; i < LibSendling.MAX_BATCHES; ++i) sladmin.sendlingBatchCreate(1, 1, 1, 0, false, 0);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingBatchCreate(1, 1, 1, 0, false, 0);
    }

    /// @dev Upstream finding (owner changing history): the roll of a batch that has made a box never changes.
    function test_BatchRollIsFixedOnceItMadeABox() public {
        sladmin.sendlingBatchSet(shop, 100, uint128(SHOP_PRICE), 1, SL_RULE_EVEN, true, uint128(STAKE_UNIT)); // nothing made yet: free to change
        vm.prank(alice);
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        vm.expectRevert(abi.encodeWithSelector(SendlingBatchRollFixed.selector, shop));
        sladmin.sendlingBatchSet(shop, 100, uint128(SHOP_PRICE), SL_ALL_TINTS, SL_RULE_EVEN, true, uint128(STAKE_UNIT));
        vm.expectRevert(abi.encodeWithSelector(SendlingBatchRollFixed.selector, shop));
        sladmin.sendlingBatchSet(shop, 100, uint128(SHOP_PRICE), 1, SL_RULE_TILT, true, uint128(STAKE_UNIT));
        vm.expectRevert(abi.encodeWithSelector(SendlingBatchRollFixed.selector, shop)); // the stake unit too
        sladmin.sendlingBatchSet(shop, 100, uint128(SHOP_PRICE), 1, SL_RULE_EVEN, true, uint128(2 * STAKE_UNIT));
        vm.expectRevert(SendlingBadConfig.selector); // the cap never drops below what it sold
        sladmin.sendlingBatchSet(shop, 0, uint128(SHOP_PRICE), 1, SL_RULE_EVEN, true, uint128(STAKE_UNIT));
        sladmin.sendlingBatchSet(shop, 1, 7, 1, SL_RULE_EVEN, false, uint128(STAKE_UNIT)); // price, cap and the switch stay free
        SendlingBatchView memory v = slr.sendlingBatch(shop);
        assertEq(v.price, 7);
        assertEq(v.left, 0);
        assertFalse(v.open);
        // the starter batch is fixed by its first claim too
        claim(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBatchRollFixed.selector, 1));
        sladmin.sendlingBatchSet(1, 0, 0, 1, SL_RULE_EVEN, false, 0);
    }

    // ------------------------------------------------------------------
    // buying
    // ------------------------------------------------------------------

    function test_BuyPaysTheTreasuryAndMintsToTheWallet() public {
        vm.expectEmit(diamond);
        emit SendlingBoxesBought(aliceId, shop, 3, SHOP_PRICE, 3 * SHOP_PRICE);
        vm.prank(alice);
        uint256 first = sl.sendlingBuyBox(shop, 3, SHOP_PRICE);
        assertEq(first, LibSendlingIds.sendlingId(1));
        assertEq(bal(treasury, LibLedger.SEND), 3 * SHOP_PRICE, "all SEND to the treasury");
        assertEq(bal(alice, LibLedger.SEND), 10_000_000e18 - 3 * SHOP_PRICE);
        for (uint256 i = 1; i <= 3; ++i) {
            uint256 id = LibSendlingIds.sendlingId(i);
            assertEq(ledger.ledgerOwnerOf(id), alice);
            assertEq(ledger.name(id), string.concat("Sendling #", vm.toString(i)));
            assertEq(ledger.symbol(id), "SENDLING");
            assertEq(info(id).status, SL_SEALED);
        }
        assertEq(slr.sendlingBatch(shop).sold, 3);
        assertGt(sp(aliceId), 0, "game.sendling.buy paid");
    }

    function test_BuyRefusals() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchBatch.selector, 7));
        sl.sendlingBuyBox(7, 1, SHOP_PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotOnSale.selector, 1)); // the starter batch is not for sale
        sl.sendlingBuyBox(1, 1, SHOP_PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 0, 10));
        sl.sendlingBuyBox(shop, 0, SHOP_PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 11, 10));
        sl.sendlingBuyBox(shop, 11, SHOP_PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingPriceAbove.selector, SHOP_PRICE, SHOP_PRICE - 1));
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE - 1);
        // closed, or open at price 0 (never a free mint)
        sladmin.sendlingBatchSet(shop, 100, uint128(SHOP_PRICE), SL_ALL_TINTS, SL_RULE_TILT, false, uint128(STAKE_UNIT));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotOnSale.selector, shop));
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        sladmin.sendlingBatchSet(shop, 100, 0, SL_ALL_TINTS, SL_RULE_TILT, true, uint128(STAKE_UNIT));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotOnSale.selector, shop));
        sl.sendlingBuyBox(shop, 1, 0);
        // the cap
        sladmin.sendlingBatchSet(shop, 2, uint128(SHOP_PRICE), SL_ALL_TINTS, SL_RULE_TILT, true, uint128(STAKE_UNIT));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingSoldOut.selector, shop, 2));
        sl.sendlingBuyBox(shop, 3, SHOP_PRICE);
        // a wallet short of SEND
        vm.prank(carol);
        vm.expectRevert();
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        // a read-only account
        slt.slTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(block.timestamp + 1 days)));
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
    }

    function test_BuyIsNeverRelayed() public {
        bytes4[] memory one = new bytes4[](1);
        one[0] = SendlingFacet.sendlingBuyBox.selector;
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, SendlingFacet.sendlingBuyBox.selector));
        relay(aliceId, abi.encodeCall(SendlingFacet.sendlingBuyBox, (shop, 1, SHOP_PRICE)));
        // even marked relayable by mistake, it asks for the wallet
        adm.rhSetRelayable(one, true);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        relay(aliceId, abi.encodeCall(SendlingFacet.sendlingBuyBox, (shop, 1, SHOP_PRICE)));
    }

    // ------------------------------------------------------------------
    // the free starter
    // ------------------------------------------------------------------

    function test_StarterOncePerSendIdEver() public {
        uint256 id = claim(alice);
        assertEq(ledger.ledgerOwnerOf(id), alice);
        assertTrue(slv.sendlingAccount(aliceId).starterClaimed);
        vm.prank(alice2); // another wallet of the same Send ID
        vm.expectRevert(abi.encodeWithSelector(SendlingStarterAlreadyClaimed.selector, aliceId));
        sl.sendlingClaimStarter();
        // a new starter batch does not open a second claim
        uint256 b = sladmin.sendlingBatchCreate(0, 0, 1, 0, false, 0);
        sladmin.sendlingSetStarterBatch(b);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingStarterAlreadyClaimed.selector, aliceId));
        sl.sendlingClaimStarter();
        uint256 bobBox = claim(bob);
        assertEq(slv.sendlingInfo(bobBox).batch, b, "new claims come from the new starter batch");
        assertEq(slr.sendlingBatch(1).claimed, 1);
        assertEq(slr.sendlingBatch(b).claimed, 1);
        assertEq(slr.sendlingBatch(b).sold, 0, "claims never count against the cap (0)");
    }

    function test_StarterForEveryoneWhoJoinsLater() public {
        for (uint256 i; i < 30; ++i) {
            uint256 pk = 0x5000 + i;
            uint256 acct = join(pk, string.concat("late", vm.toString(i)));
            vm.prank(vm.addr(pk));
            uint256 id = sl.sendlingClaimStarter();
            assertEq(ledger.ledgerOwnerOf(id), vm.addr(pk));
            assertEq(slv.sendlingPlayerOf(id), acct);
        }
        assertEq(slr.sendlingBatch(1).claimed, 30);
    }

    function test_StarterRelayedLandsInTheFirstWalletOrTheVault() public {
        bytes memory c = abi.encodeCall(SendlingFacet.sendlingClaimStarter, ());
        uint256 id = abi.decode(relay(aliceId, c), (uint256));
        assertEq(ledger.ledgerOwnerOf(id), alice, "the first linked wallet");
        uint256 eid = abi.decode(relay(emmaId, c), (uint256));
        address vault = slv.sendlingAccount(emmaId).vault;
        assertEq(ledger.ledgerOwnerOf(eid), vault, "an email account's vault");
        assertEq(slv.sendlingPlayerOf(eid), emmaId, "the vault is Emma's");
        assertGt(sp(emmaId), 0, "a relayed claim earns for the relayed account");
    }

    function test_StarterRefusesNonAccountsAndReadOnly() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        sl.sendlingClaimStarter();
        slt.slTestSetReadOnly(bobId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(block.timestamp + 1 days)));
        sl.sendlingClaimStarter();
    }

    // ------------------------------------------------------------------
    // owner grants
    // ------------------------------------------------------------------

    function test_GrantInsideTheCap() public {
        uint256 first = sladmin.sendlingGrantBoxes(shop, bobId, 2);
        assertEq(ledger.ledgerOwnerOf(first), bob);
        uint256 e = sladmin.sendlingGrantBoxes(shop, emmaId, 1);
        assertEq(ledger.ledgerOwnerOf(e), slv.sendlingAccount(emmaId).vault);
        assertEq(slr.sendlingBatch(shop).sold, 3);
        vm.expectRevert(abi.encodeWithSelector(SendlingSoldOut.selector, 1, 0)); // the starter batch's cap is 0
        sladmin.sendlingGrantBoxes(1, bobId, 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 51, 50));
        sladmin.sendlingGrantBoxes(shop, bobId, 51);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadCount.selector, 0, 50));
        sladmin.sendlingGrantBoxes(shop, bobId, 0);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        sladmin.sendlingGrantBoxes(shop, 99, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingGrantBoxes(shop, aliceId, 1);
        sladmin.sendlingBatchSet(shop, 4, uint128(SHOP_PRICE), SL_ALL_TINTS, SL_RULE_TILT, true, uint128(STAKE_UNIT));
        vm.expectRevert(abi.encodeWithSelector(SendlingSoldOut.selector, shop, 1));
        sladmin.sendlingGrantBoxes(shop, bobId, 2);
    }

    // ------------------------------------------------------------------
    // opening, settling, choosing
    // ------------------------------------------------------------------

    function test_OpenSettleAdopt() public {
        uint256 id = claim(alice);
        vm.expectEmit(diamond);
        emit SendlingOpened(id, aliceId, uint64(block.number));
        vm.prank(alice);
        sl.sendlingOpen(id);
        assertEq(info(id).status, SL_OPENING);
        assertEq(info(id).settleFrom, block.number + 2);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYet.selector, id, block.number + 2));
        sl.sendlingSettle(id);
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYet.selector, id, block.number + 1));
        sl.sendlingSettle(id);
        vm.roll(block.number + 1);
        vm.prank(stranger); // anyone settles
        assertTrue(sl.sendlingSettle(id));
        SendlingInfo memory v = info(id);
        assertEq(v.status, SL_OPENED);
        assertTrue(v.seed != 0);

        SendlingChoice[10] memory ch = slv.sendlingChoices(id);
        vm.prank(alice);
        sl.sendlingAdopt(id, 7);
        v = info(id);
        assertEq(v.status, SL_ADOPTED);
        assertEq(v.choice, 7);
        assertEq(v.tint, ch[7].tint);
        for (uint256 t; t < 6; ++t) {
            assertEq(v.base[t], ch[7].base[t]);
            assertEq(v.traits[t], ch[7].traits[t]);
            assertLe(v.base[t], 99);
        }
        assertEq(v.shine, ch[7].shine, "nothing worn: the choice's Shine");
        assertEq(v.friendship, 0, "pat points start at 0");
        assertLe(v.nextPatAt, block.timestamp, "patted at once");
        assertEq(v.level, 1, "born at zero: level 1");
        assertEq(v.xp, 0, "with 0 XP");
        assertEq(slv.sendlingActiveOf(aliceId), id, "the first Sendling becomes the active one");
        assertEq(slv.sendlingPlayerOf(id), aliceId);
        // the choices stay readable after adopting
        assertEq(slv.sendlingChoices(id)[7].shine, ch[7].shine);
    }

    function test_ChoicesFollowTheSeedRuleAndTints() public {
        // a batch that may roll only Neon Pink (pack 12, Moxie −1)
        uint256 b = sladmin.sendlingBatchCreate(10, 1, uint16(1 << 12), SL_RULE_EVEN, true, 0);
        vm.prank(alice);
        uint256 id = sl.sendlingBuyBox(b, 1, 1);
        openAndSettle(alice, id);
        SendlingChoice[10] memory ch = slv.sendlingChoices(id);
        bytes32 seed = info(id).seed;
        for (uint256 i; i < 10; ++i) {
            assertEq(ch[i].tint, 12);
            (uint8[6] memory base,) = _roll(seed, i, SL_RULE_EVEN);
            for (uint256 t; t < 6; ++t) assertEq(ch[i].base[t], base[t]);
            assertEq(ch[i].traits[2], int256(uint256(base[2])) - 1, "Neon Pink: Moxie -1");
            assertEq(ch[i].traits[0], int256(uint256(base[0])));
        }
        SendlingTintView[13] memory packs = slr.sendlingTintPacks();
        assertEq(packs[12].name, "Neon Pink");
        assertEq(packs[0].name, "Orange Soda");
        assertEq(packs[0].trait, 0);
        assertEq(packs[0].delta, 1);
        assertEq(packs[5].trait, 1); // Mint Leaf: Grit −1
        assertEq(packs[5].delta, -1);
    }

    /// @dev The rule's arithmetic, re-done here from the bytes of the choice's hash.
    function _roll(bytes32 seed, uint256 choice, uint8 rule) internal pure returns (uint8[6] memory base, bytes32 r) {
        r = keccak256(abi.encode(seed, choice));
        for (uint256 t; t < 6; ++t) {
            uint256 b = uint8(uint256(r) >> (8 * t));
            if (b <= 99) base[t] = uint8(b);
            else if (b <= 199) base[t] = uint8(rule == SL_RULE_TILT ? b / 2 : b - 100);
            else base[t] = uint8(uint256(keccak256(abi.encode(r, bytes32(t)))) % 100);
        }
    }

    function testFuzz_RollRules(bytes32 seed, uint8 choice) public pure {
        for (uint8 rule; rule <= SL_RULE_TILT; ++rule) {
            (uint8[6] memory base, uint8 tint) = LibSendling.roll(seed, choice % 10, rule, SL_ALL_TINTS);
            (uint8[6] memory want,) = _roll(seed, choice % 10, rule);
            for (uint256 t; t < 6; ++t) {
                assertLe(base[t], 99);
                assertEq(base[t], want[t]);
            }
            assertLt(tint, 13);
        }
    }

    /// @dev Bug: a reveal missed by more than 256 blocks must re-arm (never fail, never roll from nothing) and be
    ///      counted on the Sendling.
    function test_MissedRevealReArmsAndCounts() public {
        uint256 id = claim(alice);
        vm.prank(alice);
        sl.sendlingOpen(id);
        uint256 committed = block.number;
        vm.roll(committed + 300);
        vm.expectEmit(diamond);
        emit SendlingRearmed(id, uint64(block.number), 1);
        assertFalse(sl.sendlingSettle(id), "re-armed, not failed");
        SendlingInfo memory v = info(id);
        assertEq(v.status, SL_OPENING);
        assertEq(v.commitBlock, block.number);
        assertEq(v.rearms, 1, "counted");
        assertEq(v.seed, bytes32(0), "never rolled from nothing");
        vm.roll(block.number + 258);
        assertFalse(sl.sendlingSettle(id));
        assertEq(info(id).rearms, 2);
        vm.roll(block.number + 2);
        assertTrue(sl.sendlingSettle(id));
        assertEq(info(id).status, SL_OPENED);
        assertEq(info(id).rearms, 2);
        // settled once: never again
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, id, SL_OPENED, SL_OPENING));
        sl.sendlingSettle(id);
    }

    /// @dev S4: before the fix a re-armed box rolled ten fresh choices, so an opener who disliked the first roll
    ///      (or saw the keeper's settle miss) let it lapse and picked from a second set. Now a re-armed box allows
    ///      one choice only, the lowest-Shine of the ten its new seed shows: the opener still gets a Sendling, and
    ///      a lapse never pays.
    function test_S4_ARearmedBoxSettlesToOneForcedChoice() public {
        uint256 id = claim(alice);
        vm.prank(alice);
        sl.sendlingOpen(id);
        vm.roll(block.number + 300);
        assertFalse(sl.sendlingSettle(id), "re-armed");
        vm.roll(block.number + 2);
        assertTrue(sl.sendlingSettle(id));
        SendlingInfo memory v = info(id);
        assertEq(v.rearms, 1);
        SendlingChoice[10] memory ch = slv.sendlingChoices(id);
        uint256 low = type(uint256).max;
        uint256 lowest;
        for (uint256 i; i < 10; ++i) {
            if (ch[i].shine < low) (low, lowest) = (ch[i].shine, i);
        }
        assertEq(v.forced, lowest, "the view names the one choice");
        uint256 other = lowest == 0 ? 1 : 0;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingForcedChoice.selector, id, lowest));
        sl.sendlingAdopt(id, other);
        vm.prank(alice);
        sl.sendlingAdopt(id, lowest);
        assertEq(info(id).status, SL_ADOPTED);
        assertEq(info(id).shine, low);

        // a box settled on time keeps the free pick
        uint256 id2 = claim(bob);
        openAndSettle(bob, id2);
        assertEq(info(id2).forced, 255);
    }

    function test_OpenAndAdoptRefusals() public {
        uint256 id = claim(alice);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, id, bobId));
        sl.sendlingOpen(id);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, id, SL_SEALED, SL_OPENED));
        vm.prank(alice);
        sl.sendlingAdopt(id, 0);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, 12345));
        sl.sendlingSettle(12345);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuch.selector, LibSendlingIds.sendlingId(99)));
        vm.prank(alice);
        sl.sendlingOpen(LibSendlingIds.sendlingId(99));
        openAndSettle(alice2, id); // any wallet of the holder's Send ID
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadChoice.selector, 10));
        sl.sendlingAdopt(id, 10);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, id, bobId));
        sl.sendlingAdopt(id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, id, SL_OPENED, SL_SEALED));
        sl.sendlingOpen(id);
        vm.prank(alice);
        sl.sendlingAdopt(id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, id, SL_ADOPTED, SL_OPENED));
        sl.sendlingAdopt(id, 2);
    }

    /// @dev A box that changed hands opens and adopts for its new holder only; a listed one for nobody.
    function test_BoxesTradeAndListedOnesCannotBeOpened() public {
        uint256 id = claim(alice);
        vm.prank(alice);
        ledger.transfer(bob, id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, id, aliceId));
        sl.sendlingOpen(id);
        vm.prank(bob);
        mod_.mockModTake(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, id, bobId));
        sl.sendlingOpen(id);
        assertEq(slv.sendlingPlayerOf(id), 0, "an escrow is nobody's Send ID");
        mod_.mockModGiveBack(id, bob);
        openAndSettle(bob, id);
    }

    function test_RelayedOpenAdoptForAnEmailAccount() public {
        uint256 id = abi.decode(relay(emmaId, abi.encodeCall(SendlingFacet.sendlingClaimStarter, ())), (uint256));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingOpen, (id)));
        vm.roll(block.number + 2);
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingSettle, (id)));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingAdopt, (id, 3)));
        assertEq(info(id).status, SL_ADOPTED);
        assertEq(slv.sendlingActiveOf(emmaId), id);
        // not out of someone else's vault
        vm.expectRevert(abi.encodeWithSelector(SendlingNotInVault.selector, id, bobId));
        relay(bobId, abi.encodeCall(SendlingFacet.sendlingWithdraw, (id, bob)));
    }

    // ------------------------------------------------------------------
    // the vault
    // ------------------------------------------------------------------

    function test_WithdrawFromTheVaultToAnOwnWalletOnly() public {
        uint256 id = abi.decode(relay(emmaId, abi.encodeCall(SendlingFacet.sendlingClaimStarter, ())), (uint256));
        address emmaWallet = makeAddr("emma wallet");
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYourWallet.selector, emmaWallet));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingWithdraw, (id, emmaWallet)));
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYourWallet.selector, bob));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingWithdraw, (id, bob)));
        slt.slTestLink(emmaId, emmaWallet);
        // open while paused and read-only: it only moves her own box to her own wallet
        admin.adminSetPaused(LibSendling.MODULE, true);
        slt.slTestSetReadOnly(emmaId, uint64(block.timestamp + 1 days));
        vm.expectEmit(diamond);
        emit SendlingWithdrawn(id, emmaId, emmaWallet);
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingWithdraw, (id, emmaWallet)));
        assertEq(ledger.ledgerOwnerOf(id), emmaWallet);
        vm.prank(emmaWallet);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotInVault.selector, id, emmaId));
        sl.sendlingWithdraw(id, emmaWallet);
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_PauseStopsEveryMoveButSettlingAndWithdrawals() public {
        uint256 id = claim(alice);
        vm.prank(alice);
        sl.sendlingOpen(id);
        uint256 other = claim(bob);
        admin.adminSetPaused(LibSendling.MODULE, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE);
        vm.prank(alice);
        vm.expectRevert(paused);
        sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        vm.prank(carol);
        vm.expectRevert(paused);
        sl.sendlingClaimStarter();
        vm.prank(bob);
        vm.expectRevert(paused);
        sl.sendlingOpen(other);
        vm.roll(block.number + 2);
        assertTrue(sl.sendlingSettle(id), "settling stays open");
        vm.prank(alice);
        vm.expectRevert(paused);
        sl.sendlingAdopt(id, 0);
        // the owner too: the pause exempts nobody
        vm.expectRevert(paused);
        sl.sendlingClaimStarter();
        admin.adminSetPaused(LibSendling.MODULE, false);
        vm.prank(alice);
        sl.sendlingAdopt(id, 0);
    }

    // ------------------------------------------------------------------
    // Send Power
    // ------------------------------------------------------------------

    function test_EveryBoxMoveEarnsItsKind() public {
        uint256 before = sp(bobId);
        vm.prank(bob);
        uint256 id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        uint256 afterBuy = sp(bobId);
        assertEq(afterBuy - before, 15, "buy");
        uint256 sid = claim(bob);
        assertEq(sp(bobId) - afterBuy, 30, "claim");
        uint256 p = sp(bobId);
        vm.prank(bob);
        sl.sendlingOpen(id);
        assertEq(sp(bobId) - p, 5, "open");
        vm.roll(block.number + 2);
        sl.sendlingSettle(id);
        p = sp(bobId);
        vm.prank(bob);
        sl.sendlingAdopt(id, 0);
        assertEq(sp(bobId) - p, 25, "adopt");
        // each box pays its open and adopt once
        openAndSettle(bob, sid);
        p = sp(bobId);
        vm.prank(bob);
        sl.sendlingAdopt(sid, 0);
        assertEq(sp(bobId) - p, 25, "a second Sendling's adopt pays too");
        assertEq(LibSendPower.SENDLING_ADOPT, "game.sendling.adopt");
    }
}
