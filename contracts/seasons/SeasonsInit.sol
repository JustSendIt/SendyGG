// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibSeasons.sol";

/// @title SeasonsInit
/// @notice Run once, with delegatecall, in the cut that adds Season Hall. Sets
///         genesis (0: the cut's own block, so season 1 starts at once) and the
///         default item curve from season 1 on (SEASONS.md, "Calibration").
///         Challenges are the world's own (they point at its views, some with
///         ids only a seed knows), so lib/seeds/seasons.ts sets the standing
///         set and marks the relayable moves.
contract SeasonsInit {
    address private immutable SELF = address(this);

    // The default curve, in days of daily-active play (SEASONS.md): week 13's last item needs 88.16 days.
    uint8 internal constant ITEMS_PER_WEEK = 4;
    uint32 internal constant DAY_XP = 600;
    uint32 internal constant FIRST_DAYS100 = 50;
    uint32 internal constant WEEK_DAYS100 = 550;
    uint32 internal constant WEEK_SQ_DAYS100 = 14;
    uint32 internal constant IDX_DAYS100 = 50;

    function initSeasons(uint64 genesis) external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSeasons.Storage storage st = LibSeasons.s();
        if (st.initialized) revert SeasonsAlreadyInitialized();
        st.initialized = true;
        uint64 g = genesis == 0 ? uint64(block.timestamp) : genesis;
        st.genesis = g;
        emit ISeasonEvents.SeasonGenesisSet(0, g);
        LibSeasons.setRules(
            1,
            SeasonRules({
                itemsPerWeek: ITEMS_PER_WEEK,
                dayXp: DAY_XP,
                firstDays100: FIRST_DAYS100,
                weekDays100: WEEK_DAYS100,
                weekSqDays100: WEEK_SQ_DAYS100,
                idxDays100: IDX_DAYS100
            })
        );
    }
}
