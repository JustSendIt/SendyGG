// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibSendling.sol";
import "./libraries/LibSendlingStats.sol";

/// @title SendlingStatsInit
/// @notice Run once, with delegatecall, in the cut that adds the stats module: every Sendling players already have moves
///         to the stats (the owner, 2026-12-05: "just reset all sendlings to these stats that are already being played
///         with by users, but keep the same lvl and game meta data stats so players don't lose their progress").
///         Each adopted Sendling's pat points go to 0 and it gets a base level, which sets its base Shine. With
///         `raise`, it also rolls a start level from 1 to 10 from its own box, as a new Sendling does, and stands at
///         the higher of that and the level it has (XP only ever goes up; what was added is start XP, which a Send-off
///         never passes on); without, it keeps its level as its base level. Its XP, skill points, traits, name,
///         outfit, Fuel and everything else stay as they are. Boxes not adopted yet roll at adoption. Every serial is
///         read once (a practice world's few).
contract SendlingStatsInit {
    address private immutable SELF = address(this);

    function initSendlingStats(bool raise) external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendlingStats.Storage storage st = LibSendlingStats.s();
        if (st.migrated) revert SendlingStatsAlreadyMigrated();
        st.migrated = true;
        uint256 serials = LibSendling.s().serials;
        uint256 moved;
        uint256 raised;
        for (uint256 serial = 1; serial <= serials; ++serial) {
            uint256 id = LibSendlingIds.sendlingId(serial);
            SendlingRecord storage r = LibSendling.s().sendlings[id];
            // a Sendling adopted under these rules already (its adoption rolled its start) is left as it is
            if (r.status != SL_ADOPTED || st.stats[id].baseLevel != 0) continue;
            // pat points from 0: banked now, the pat clock (lastPat) as it was, so a Sendling patted today earns its
            // next point tomorrow
            r.friendship = 0;
            r.friendAt = uint64(block.timestamp);
            uint256 level = LibSendling.levelOf(r.xp);
            uint256 added;
            if (raise) {
                uint256 start = LibSendlingStats.startLevelOf(r.seed, r.choice);
                if (start > level) {
                    added = LibSendling.addXp(id, r, LibSendling.xpForLevel(start) - r.xp, LibSendling.XP_START);
                    level = LibSendling.levelOf(r.xp);
                    ++raised;
                }
            }
            if (level > type(uint8).max) level = type(uint8).max;
            st.stats[id] = SendlingStat({baseLevel: uint8(level), startXp: uint64(added)});
            ++moved;
            emit ISendlingStatsEvents.SendlingStatsMigrated(id, uint8(level), added, LibSendlingStats.baseShineOf(level));
        }
        st.moved = uint32(moved);
        st.raised = uint32(raised);
        emit ISendlingStatsEvents.SendlingStatsMigrationDone(moved, raised);
    }
}
