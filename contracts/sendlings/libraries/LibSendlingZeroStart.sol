// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./LibSendlingStats.sol";
import "./LibSendlingPlay.sol";

/// @notice The one-time move ran already (SendlingZeroStartInit).
error SendlingZeroStartAlreadyRun();

interface ISendlingZeroStartEvents {
    /// @notice Sendling `id`, never played with, went back to level 1 and 0 XP: the `xp` XP its adoption gave it (level
    ///         `level`) is gone. Its base level (its rarity), base Shine, stake, Fuel and everything else stay.
    event SendlingBornAtZero(uint256 indexed id, uint256 xp, uint8 level);
    /// @notice The one-time move is done: `sendlings` Sendlings never played with went back to 0 XP, `xp` XP in all.
    event SendlingZeroStartDone(uint256 sendlings, uint256 xp);
}

/**
 * @title  LibSendlingZeroStart
 * @notice Born at zero (the owner, 2026-12-14: "only what they earn and Sendlings should start at zero XP when they are
 *         born, so any sendling that has not been played with should start at lvl 1 with zero xp"). A new Sendling
 *         starts at level 1 with 0 XP (SendlingFacet); the 1–10 its box rolls is its rarity (its base level: base
 *         Shine, the stake band, the forced choice), no longer XP. The one-time move (SendlingZeroStartInit) puts every
 *         adopted Sendling never played with back to 0 XP; every other Sendling keeps its XP and level. Module
 *         `sendlingZeroStart`, storage `send.sendlings.zeroStart` (contracts/sendlings/SENDLINGSTATS.md "Born at zero").
 */
library LibSendlingZeroStart {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.zeroStart")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xdb2e9ef3ea12a00624e04f0975657576923a83add8c7723100c487f6561c9b00;

    /// @custom:storage-location erc7201:send.sendlings.zeroStart
    struct Storage {
        bool done; // the one-time move ran
        uint32 sendlings; // Sendlings it put back to 0 XP
        uint64 xp; // the XP it took off them, in all
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Adopted Sendling `id` was never played with: it holds no XP but its start XP (no ride-along, treat, drop,
    ///         workshop or Send-off XP), it never had a Frenship point or a pat (either moves its `lastPat` past its
    ///         adoption), was never fed, never had a skill point spent, and has no ride-along XP waiting.
    function neverPlayed(uint256 id, SendlingRecord storage r) internal view returns (bool) {
        if (r.status != SL_ADOPTED) return false;
        if (r.xp != LibSendlingStats.s().stats[id].startXp) return false;
        if (r.friendship != 0 || LibSendlingPlay.s().sendlingDay[id] != 0 || r.lastPat >= r.adoptedAt) return false;
        if (r.treatDay != 0 || r.spent != 0 || r.respecs != 0) return false;
        (,,, uint256 waiting,,) = LibSendling.ridePending(id);
        return waiting == 0;
    }
}
