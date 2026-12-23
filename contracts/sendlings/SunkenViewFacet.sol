// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibSunken.sol";

/// @title SunkenViewFacet
/// @notice What the game reads of the Sunken Treasure (contracts/sendlings/SUNKEN.md).
contract SunkenViewFacet {
    /// @notice How many chests, the pool, and how many were opened by how many Send IDs.
    function sunkenInfo() external view returns (SunkenView memory v) {
        LibSunken.Storage storage st = LibSunken.s();
        v.chests = st.chests;
        v.pool = st.pool;
        v.opened = st.opened;
        v.finders = st.finders;
    }

    /// @notice What `account` found: a bit per chest (bit 0: chest 0) and, by chest, the wardrobe type each held (0 for
    ///         one not opened).
    function sunkenOf(uint256 account) external view returns (uint64 mask, uint256[] memory got) {
        LibSunken.Storage storage st = LibSunken.s();
        mask = st.foundBy[account];
        got = new uint256[](st.chests);
        for (uint256 c; c < st.chests; ++c) got[c] = st.got[account][c];
    }
}
