// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdArena} from "../libraries/LibKdArena.sol";
import {LibKdPot} from "../libraries/LibKdPot.sol";

/// @notice The arena module has been initialised already.
error ArenaAlreadyInitialized();

/// @title ArenaInit
/// @notice Run once, with delegatecall, in the cut that adds the arena module.
///         Seeds two basic arenas and one hill, with SEND wagers, and sets the
///         daily claim to 100,000 SEND and the fight fee to 0. Omni-Kingdoms
///         shipped no arena data, so the costs and cooldowns are the port's
///         (see PORTING-KA.md).
contract ArenaInit {
    address private immutable SELF = address(this);

    uint256 internal constant GOLD = LibKdPot.GOLD;

    function initArena() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdArena.Storage storage st = LibKdArena.s();
        if (st.initialized) revert ArenaAlreadyInitialized();
        st.initialized = true;

        st.dailyReward = LibKdArena.DEFAULT_DAILY_REWARD;
        //                kind,             SEND cost (GOLD = 1,000 SEND), cooldown (s)
        LibKdArena.create(LibKdArena.BASIC, 10 * GOLD, 600, "Training Pit", "");
        LibKdArena.create(LibKdArena.BASIC, 100 * GOLD, 3600, "Champion's Ring", "");
        LibKdArena.create(LibKdArena.HILL, 50 * GOLD, 600, "King of the Hill", "");
    }
}
