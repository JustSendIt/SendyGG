// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdMonster} from "../libraries/LibKdMonster.sol";
import {LibKdKaSeed} from "../libraries/LibKdKaSeed.sol";
import {LibKdPot} from "../libraries/LibKdPot.sol";

/// @notice The monster module has been initialised already.
error MonsterAlreadyInitialized();

/// @title MonsterInit
/// @notice Run once, with delegatecall, in the cut that adds the monster
///         module. Seeds a default roster: four basic and three magic
///         monsters, and three treasure monsters dropping KA's treasure
///         schemas (LibKdKaSeed: created here if the catalogue is empty).
///         Omni-Kingdoms shipped no monster data, so these numbers are the
///         port's (see PORTING-KA.md); the Dragon follows Omni's commented-out
///         dragon quest (12 h cooldown, 5% for a rank-2 scale, 1 xp).
/// @dev    If another module filled the treasure catalogue first, the
///         treasure monsters are not seeded (the owner can add them).
contract MonsterInit {
    address private immutable SELF = address(this);

    /// @dev 1 GOLD = 1,000 SEND (LibKdPot.GOLD).
    uint256 internal constant GOLD = LibKdPot.GOLD;

    function initMonster() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (st.initialized) revert MonsterAlreadyInitialized();
        st.initialized = true;

        // id, xp, SEND reward, damage, hp, cooldown (s), name, uri
        LibKdMonster.createBasic(LibKdMonster.BasicMonster(0, 1, 0, 1, 5, 60, "Slime", ""));
        LibKdMonster.createBasic(LibKdMonster.BasicMonster(0, 3, 0, 13, 11, 300, "Goblin", ""));
        LibKdMonster.createBasic(LibKdMonster.BasicMonster(0, 6, 0, 18, 14, 900, "Orc Brute", ""));
        LibKdMonster.createBasic(LibKdMonster.BasicMonster(0, 12, 0, 25, 18, 1800, "Troll", ""));

        // id, xp, SEND reward, damage, hp (magic), cooldown (s), mana cost, name, uri
        LibKdMonster.createMagic(LibKdMonster.MagicMonster(0, 2, 0, 5, 10, 300, 1, "Wisp", ""));
        LibKdMonster.createMagic(LibKdMonster.MagicMonster(0, 5, 0, 12, 12, 900, 2, "Shade", ""));
        LibKdMonster.createMagic(LibKdMonster.MagicMonster(0, 15, 0, 20, 18, 3600, 4, "Lich", ""));

        if (!LibKdKaSeed.treasures()) return;
        // id, xp, SEND reward, damage, hp, cooldown (s), schema, drop %, name, uri
        LibKdMonster.createTreasure(
            LibKdMonster.TreasureMonster(0, 4, 10 * GOLD, 14, 12, 3600, LibKdKaSeed.GOBLIN_EAR, 50, "Goblin Chief", "")
        );
        LibKdMonster.createTreasure(
            LibKdMonster.TreasureMonster(0, 6, 15 * GOLD, 12, 13, 7200, LibKdKaSeed.WISP_ESSENCE, 25, "Wisp Queen", "")
        );
        LibKdMonster.createTreasure(
            LibKdMonster.TreasureMonster(0, 1, 50 * GOLD, 30, 20, 43200, LibKdKaSeed.DRAGON_SCALE, 5, "Dragon", "")
        );
    }
}
