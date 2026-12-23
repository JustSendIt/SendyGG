// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdTreasure} from "./LibKdTreasure.sol";

/**
 * @title LibKdKaSeed
 * @notice The treasure schemas the quest and monster modules seed (no storage).
 * @dev    Cross-module convention for the shared catalogue: these four are
 *         created by whichever of QuestInit / MonsterInit runs first, and only
 *         while the catalogue is empty, so a world deployed from
 *         lib/world.json always has
 *           1 "Gem"          rank 1  (gem quest reward; Omni-Kingdoms' GEM)
 *           2 "Dragon Scale" rank 2  (Dragon; Omni's "Dscale")
 *           3 "Goblin Ear"   rank 1  (Goblin Chief)
 *           4 "Wisp Essence" rank 1  (Wisp Queen)
 *         Other modules (agent KB's) create their schemas after these.
 */
library LibKdKaSeed {
    uint256 internal constant GEM = 1;
    uint256 internal constant DRAGON_SCALE = 2;
    uint256 internal constant GOBLIN_EAR = 3;
    uint256 internal constant WISP_ESSENCE = 4;

    /// @notice Creates the four schemas if the catalogue is empty.
    /// @return ours True when ids 1-4 are these schemas (just created, or
    ///         created earlier by the other KA init); false when another
    ///         module filled the catalogue first.
    function treasures() internal returns (bool ours) {
        LibKdTreasure.Storage storage st = LibKdTreasure.s();
        if (st.schemaCount == 0) {
            LibKdTreasure.create(1, "Gem", "");
            LibKdTreasure.create(2, "Dragon Scale", "");
            LibKdTreasure.create(1, "Goblin Ear", "");
            LibKdTreasure.create(1, "Wisp Essence", "");
            return true;
        }
        return st.schemaCount >= 4 && _is(st, GEM, "Gem") && _is(st, DRAGON_SCALE, "Dragon Scale")
            && _is(st, GOBLIN_EAR, "Goblin Ear") && _is(st, WISP_ESSENCE, "Wisp Essence");
    }

    function _is(LibKdTreasure.Storage storage st, uint256 id, string memory name) private view returns (bool) {
        return keccak256(bytes(st.schemas[id].name)) == keccak256(bytes(name));
    }
}
