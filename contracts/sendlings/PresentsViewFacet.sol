// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibPresents.sol";

/// @title PresentsViewFacet
/// @notice What the game reads of Sendy's Present Hunt (contracts/sendlings/PRESENTS.md).
contract PresentsViewFacet {
    /// @notice The hunt running now (or the last one; an empty view before the first). One set ahead of time that
    ///         hasn't started yet waits its turn (`presentsHuntAt` has it): it takes over at its start.
    function presentsHunt() external view returns (PresentsHuntView memory v) {
        return _view(LibPresents.currentId());
    }

    /// @notice Hunt number `hunt` (the first: 1), running, over or still to start, and the UTC second no present of
    ///         its opens from; an empty view and 0 for one never set.
    function presentsHuntAt(uint256 hunt) external view returns (PresentsHuntView memory v, uint256 ends) {
        v = _view(hunt);
        if (v.hunt != 0) ends = LibPresents.endsAt(LibPresents.s().hunt[hunt]);
    }

    function _view(uint256 id) private view returns (PresentsHuntView memory v) {
        LibPresents.Storage storage st = LibPresents.s();
        if (id == 0 || id > st.hunts) return v;
        LibPresents.Hunt storage h = st.hunt[id];
        v.hunt = id;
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
        uint256 id = LibPresents.currentId();
        if (id == 0) return (0, new uint256[](0));
        LibPresents.Hunt storage h = st.hunt[id];
        mask = h.openedBy[account];
        got = new uint256[](h.dayCount);
        for (uint256 d = 1; d <= h.dayCount; ++d) got[d - 1] = h.got[account][d];
    }
}
