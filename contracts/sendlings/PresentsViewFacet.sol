// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibPresents.sol";

/// @title PresentsViewFacet
/// @notice What the game reads of Sendy's Present Hunt (contracts/sendlings/PRESENTS.md).
contract PresentsViewFacet {
    /// @notice The hunt running now (or the last one; an empty view before the first).
    function presentsHunt() external view returns (PresentsHuntView memory v) {
        LibPresents.Storage storage st = LibPresents.s();
        v.hunt = st.hunts;
        if (v.hunt == 0) return v;
        LibPresents.Hunt storage h = st.hunt[v.hunt];
        v.start = h.start;
        v.dayCount = h.dayCount;
        v.day = LibPresents.dayAt(h, block.timestamp);
        v.pool = h.pool;
        v.opened = h.opened;
        v.openers = h.openers;
    }

    /// @notice What `account` opened in the hunt running now: a bit per day (bit 0: day 1) and, by day (index 0:
    ///         day 1), the wardrobe type each present held (0 for one not opened).
    function presentsOf(uint256 account) external view returns (uint32 mask, uint256[] memory got) {
        LibPresents.Storage storage st = LibPresents.s();
        if (st.hunts == 0) return (0, new uint256[](0));
        LibPresents.Hunt storage h = st.hunt[st.hunts];
        mask = h.openedBy[account];
        got = new uint256[](h.dayCount);
        for (uint256 d = 1; d <= h.dayCount; ++d) got[d - 1] = h.got[account][d];
    }
}
