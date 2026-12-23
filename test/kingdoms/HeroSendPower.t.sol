// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "./KaFixture.sol";
import {SendPowerProbe} from "../base/SendPowerProbe.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";

/// @dev What a hero earns its holder's Send ID (the stories of test/world-play.ts never level one up): a
///      mint pays the payer once per hero, a level once per hero and level for each account that reaches it.
contract HeroSendPowerTest is KaFixture, SendPowerProbe {
    uint256 internal a;
    uint256 internal b;

    function setUp() public {
        setUpKa();
        cutSendPower();
        a = spOpen(alice);
        b = spOpen(bob);
    }

    function test_AMintPaysItsPayerOnce() public {
        mintHero(alice, "Arthur", 0);
        assertEq(spPower(a), 40);
        mintHero(carol, "Carolus", 0); // no Send ID: nothing, and the mint stands
        assertEq(heroView.heroCount(), 2);
    }

    function test_EachLevelPaysOncePerHeroAndAccount() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        uint256 start = spPower(a);
        setStat(id, F_XP, 30);
        vm.prank(alice);
        hero.heroLevelUp(id, 0);
        assertEq(spPower(a) - start, 25, "level 2");
        vm.prank(alice);
        hero.heroLevelUp(id, 1);
        assertEq(spPower(a) - start, 50, "level 3: a new level, a new ref");
        // the hero changes hands and climbs on: its new holder's levels are its own
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(id), 1);
        setStat(id, F_XP, 30);
        vm.prank(bob);
        hero.heroLevelUp(id, 0);
        assertEq(spPower(b), 25, "level 4, for bob");
        assertEq(spPower(a) - start, 50);
    }
}
