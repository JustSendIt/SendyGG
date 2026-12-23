// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "../kingdoms/KaFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {ArenaFacet} from "../../contracts/kingdoms/ArenaFacet.sol";
import {LibKdArena} from "../../contracts/kingdoms/libraries/LibKdArena.sol";
import {KdHeroSettlingIn, LibKdPot} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {NftPoolFacet} from "../../contracts/farms/NftPoolFacet.sol";
import {NftPoolInit} from "../../contracts/farms/init/NftPoolInit.sol";
import "../../contracts/farms/libraries/LibSendNftPool.sol";

/// @dev R4 review, follow-up to F1: the one-transaction rental applied to a
///      pooled HERO and the arena's daily reward. A renter with no hero bought
///      a pooled hero, claimed the daily reward (then 100 SEND, now 100,000)
///      from the Kingdom pot, sold it straight
///      back for the swap fees, and spent the hero's daily slot. Fixed: the
///      ledger records when a unique item last changed hands, and a hero that
///      did so less than a day ago earns no pot SEND (`KdHeroSettlingIn`).
contract HeroPoolRentalTest is KaFixture {
    NftPoolFacet internal pools;
    address internal mallory = makeAddr("mallory");
    uint256 internal constant HEROES = uint256(LibLedger.KIND_HERO) << 248;

    function setUp() public {
        setUpKa();
        cutArena();
        bytes4[] memory s = new bytes4[](4);
        s[0] = NftPoolFacet.nftPoolCreate.selector;
        s[1] = NftPoolFacet.nftPoolBuy.selector;
        s[2] = NftPoolFacet.nftPoolSell.selector;
        s[3] = NftPoolFacet.nftPoolRemoveLiquidity.selector;
        cutIn(address(new NftPoolFacet()), s, address(new NftPoolInit()), abi.encodeCall(NftPoolInit.initNftPool, ()));
        pools = NftPoolFacet(diamond);
        fundPot(10_000 * GOLD);
    }

    function test_RegressionARentedPooledHeroCannotClaimTheArenaDaily() public {
        uint256 heroId = mintHero(alice, "Arthur", 0); // Alice's only hero
        uint256 lid = LibKdHero.ledgerId(heroId);
        uint256[] memory ids = new uint256[](1);
        ids[0] = lid;
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        uint256 poolId = pools.nftPoolCreate(
            NftPoolSpec(HEROES, NftPoolType.TRADE, NftPoolCurve.LINEAR, 0.05 ether, 0, 100), ids, 1 ether
        );

        // Mallory buys the hero to claim with it: refused while it settles in.
        giveEth(mallory, 1 ether);
        vm.startPrank(mallory);
        pools.nftPoolBuy(poolId, ids, 1 ether, block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(KdHeroSettlingIn.selector, heroId, block.timestamp + LibKdPot.SETTLE_IN));
        arena.arenaDailyReward(heroId);
        pools.nftPoolSell(poolId, ids, 0, block.timestamp);
        vm.stopPrank();
        assertEq(bal(mallory, SEND), 0, "no SEND for a renter");

        // The hero's daily slot is untouched: Alice claims once it has settled in.
        vm.warp(block.timestamp + 11 minutes); // the pool's withdrawal cooldown
        vm.prank(alice);
        pools.nftPoolRemoveLiquidity(poolId, ids, 0);
        vm.warp(block.timestamp + LibKdPot.SETTLE_IN);
        vm.prank(alice);
        assertEq(arena.arenaDailyReward(heroId), LibKdArena.DEFAULT_DAILY_REWARD); // 100,000 SEND
    }

    /// @dev A freshly minted hero earns at once: only a change of hands counts.
    function test_AMintedHeroClaimsAtOnce() public {
        uint256 heroId = mintHero(alice, "Bea", 0);
        assertEq(heroView.heroSettledAt(heroId), 0);
        vm.prank(alice);
        assertEq(arena.arenaDailyReward(heroId), LibKdArena.DEFAULT_DAILY_REWARD);
    }
}
