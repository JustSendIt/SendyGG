// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";

/// @dev Test-only (agent KA's module tests). Lets a test set any numeric hero
///      field, standing in for gear (which another module adds to the same
///      fields) and for long grinds. Never cut into a real diamond.
contract MockKaHeroFacet is Guarded {
    uint256 internal constant LEVEL = 0;
    uint256 internal constant XP = 1;
    uint256 internal constant STATUS = 2;
    uint256 internal constant STRENGTH = 3;
    uint256 internal constant HEALTH = 4;
    uint256 internal constant CURRENT_HEALTH = 5;
    uint256 internal constant MAGIC = 6;
    uint256 internal constant MANA = 7;
    uint256 internal constant MAX_MANA = 8;
    uint256 internal constant AGILITY = 9;
    uint256 internal constant LUCK = 10;
    uint256 internal constant DEFENSE = 14;

    function mockKaSetStat(uint256 heroId, uint256 field, uint256 value) external onlyOwner {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        if (field == LEVEL) h.level = value;
        else if (field == XP) h.xp = value;
        else if (field == STATUS) h.status = value;
        else if (field == STRENGTH) h.strength = value;
        else if (field == HEALTH) h.health = value;
        else if (field == CURRENT_HEALTH) h.currentHealth = value;
        else if (field == MAGIC) h.magic = value;
        else if (field == MANA) h.mana = value;
        else if (field == MAX_MANA) h.maxMana = value;
        else if (field == AGILITY) h.agility = value;
        else if (field == LUCK) h.luck = value;
        else if (field == DEFENSE) h.defense = value;
        else revert("mockKaSetStat: field");
    }
}
