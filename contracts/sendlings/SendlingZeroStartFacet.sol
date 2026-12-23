// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibSendlingZeroStart.sol";

/// @title SendlingZeroStartFacet
/// @notice Born at zero (contracts/sendlings/SENDLINGSTATS.md "Born at zero"): a new Sendling starts at level 1 with 0
///         XP, and the one-time move put every Sendling never played with back to it. Reads what the move did.
contract SendlingZeroStartFacet {
    /// @notice What the one-time move did (SendlingZeroStartInit): whether it ran, how many Sendlings never played with
    ///         it put back to level 1 and 0 XP, and the XP it took off them in all (only XP their adoption gave them).
    function sendlingZeroStart() external view returns (bool done, uint256 sendlings, uint256 xp) {
        LibSendlingZeroStart.Storage storage zs = LibSendlingZeroStart.s();
        return (zs.done, zs.sendlings, zs.xp);
    }
}
