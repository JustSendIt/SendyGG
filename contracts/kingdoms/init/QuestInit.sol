// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdQuest} from "../libraries/LibKdQuest.sol";
import {LibKdKaSeed} from "../libraries/LibKdKaSeed.sol";
import {LibKdPot} from "../libraries/LibKdPot.sol";

/// @notice The quest module has been initialised already.
error QuestAlreadyInitialized();

/// @title QuestInit
/// @notice Run once, with delegatecall, in the cut that adds the quest module.
///         Seeds three gold quests so a fresh world is playable, and makes
///         gem quests yield the "Gem" treasure (schema 1, see LibKdKaSeed;
///         created here if the catalogue is empty). Omni-Kingdoms shipped no
///         quest data (its admin created quests by hand), so these numbers are
///         the port's: see PORTING-KA.md. Rewards are SEND from the reward
///         pot, which the owner funds with `heroFundPot`.
contract QuestInit {
    address private immutable SELF = address(this);

    /// @dev 1 GOLD = 1,000 SEND (LibKdPot.GOLD).
    uint256 internal constant GOLD = LibKdPot.GOLD;

    function initQuest() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdQuest.Storage storage st = LibKdQuest.s();
        if (st.initialized) revert QuestAlreadyInitialized();
        st.initialized = true;

        //                    SEND reward, SEND budget,    level, damage, seconds
        LibKdQuest.createGold(10 * GOLD, 100_000 * GOLD, 1, 2, 600, "Village Errands");
        LibKdQuest.createGold(30 * GOLD, 100_000 * GOLD, 3, 8, 600, "Bandit Camp");
        LibKdQuest.createGold(100 * GOLD, 100_000 * GOLD, 5, 14, 3600, "Haunted Mine");
        if (LibKdKaSeed.treasures()) st.gemTreasure = LibKdKaSeed.GEM;
    }
}
