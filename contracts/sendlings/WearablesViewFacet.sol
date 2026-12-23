// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibWearables.sol";

/// @title WearablesViewFacet
/// @notice What the game reads of Wearables (contracts/sendlings/WEARABLES.md).
contract WearablesViewFacet {
    /// @notice Whether ledger id `id` is a wearable (a wardrobe copy of a type that exists, or a Season Hall item).
    function wearablesIsWearable(uint256 id) external view returns (bool) {
        return LibWearables.isWearable(id);
    }

    /// @notice How many gifts there are (ids 1 to `count`).
    function wearablesGifts() external view returns (uint256 count) {
        return LibWearables.s().gifts;
    }

    /// @notice Gift `giftId` (a zero one for an id that doesn't exist), and whether Send ID `account` got it.
    function wearablesGiftOf(uint256 giftId, uint256 account) external view returns (WearablesGift memory gift, bool got) {
        LibWearables.Storage storage st = LibWearables.s();
        gift = st.gift[giftId];
        got = st.got[giftId][account];
    }
}
