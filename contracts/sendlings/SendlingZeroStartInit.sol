// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibSendlingZeroStart.sol";

/// @title SendlingZeroStartInit
/// @notice Run once, with delegatecall, in the cut that adds the `sendlingZeroStart` module: every adopted Sendling never
///         played with (`LibSendlingZeroStart.neverPlayed`) goes back to level 1 and 0 XP, and its start XP to 0. Its
///         base level (the 1–10 its box rolled: its rarity, base Shine and stake band), traits, name, what it wears,
///         stake and Fuel stay. Every other Sendling is left exactly as it is. Every serial is read once (a practice
///         world's few). It never changes a player's overall level (the game server's, which never counted start XP).
contract SendlingZeroStartInit {
    address private immutable SELF = address(this);

    function initSendlingZeroStart() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendlingZeroStart.Storage storage zs = LibSendlingZeroStart.s();
        if (zs.done) revert SendlingZeroStartAlreadyRun();
        zs.done = true;
        uint256 serials = LibSendling.s().serials;
        uint256 count;
        uint256 total;
        for (uint256 serial = 1; serial <= serials; ++serial) {
            uint256 id = LibSendlingIds.sendlingId(serial);
            SendlingRecord storage r = LibSendling.s().sendlings[id];
            if (!LibSendlingZeroStart.neverPlayed(id, r)) continue;
            uint256 xp = r.xp;
            uint256 level = LibSendling.levelOf(xp);
            r.xp = 0;
            LibSendlingStats.s().stats[id].startXp = 0;
            ++count;
            total += xp;
            emit ISendlingZeroStartEvents.SendlingBornAtZero(id, xp, uint8(level));
        }
        zs.sendlings = uint32(count);
        zs.xp = uint64(total);
        emit ISendlingZeroStartEvents.SendlingZeroStartDone(count, total);
    }
}
