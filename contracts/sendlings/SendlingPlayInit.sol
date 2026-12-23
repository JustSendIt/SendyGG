// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibSendlingPlay.sol";
import "./libraries/LibSendlingStats.sol";

/// @title SendlingPlayInit
/// @notice Run once, with delegatecall, in the cut that adds the play module, after the stats module's own move (which
///         kept every level exactly). The owner's choice for the Sendlings players already had (2026-12-05, "Roll, keep
///         the higher"): each adopted Sendling rolls a start level from 1 to 10 from its own box, as a new Sendling does,
///         and stands at the higher of that and its level: XP only goes up, and what is added is start XP (a Send-off
///         never passes it on); its base level, which sets its base Shine, is the higher of the roll and the base level
///         it had. Its Frenship starts again at 0 (the pat points of before are not play). A Sendling adopted under the
///         stats module's rules already stands at its roll, so nothing changes for it but its Frenship. Every serial is
///         read once (a practice world's few). XP, skill points, traits, name, what it wears and Fuel stay.
contract SendlingPlayInit {
    address private immutable SELF = address(this);

    function initSendlingPlay() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendlingPlay.Storage storage ps = LibSendlingPlay.s();
        if (ps.moved) revert SendlingPlayAlreadyMoved();
        ps.moved = true;
        uint256 serials = LibSendling.s().serials;
        uint256 moved;
        uint256 raised;
        for (uint256 serial = 1; serial <= serials; ++serial) {
            uint256 id = LibSendlingIds.sendlingId(serial);
            SendlingRecord storage r = LibSendling.s().sendlings[id];
            if (r.status != SL_ADOPTED) continue;
            r.friendship = 0;
            r.friendAt = uint64(block.timestamp);
            (uint256 level, uint256 added, uint8 base) = _raise(id, r);
            if (added != 0) ++raised;
            ++moved;
            emit ISendlingPlayEvents.SendlingPlayMoved(id, uint8(level), added, base);
        }
        ps.movedCount = uint32(moved);
        ps.raisedCount = uint32(raised);
        emit ISendlingPlayEvents.SendlingPlayMoveDone(moved, raised);
    }

    function _raise(uint256 id, SendlingRecord storage r) private returns (uint256 level, uint256 added, uint8 base) {
        uint256 roll = LibSendlingStats.startLevelOf(r.seed, r.choice);
        level = LibSendling.levelOf(r.xp);
        if (roll > level) {
            added = LibSendling.addXp(id, r, LibSendling.xpForLevel(roll) - r.xp, LibSendling.XP_START);
            level = LibSendling.levelOf(r.xp);
        }
        SendlingStat storage st = LibSendlingStats.s().stats[id];
        uint256 had = st.baseLevel != 0 ? st.baseLevel : level;
        base = uint8(roll > had ? roll : had);
        st.baseLevel = base;
        st.startXp += uint64(added);
    }
}
