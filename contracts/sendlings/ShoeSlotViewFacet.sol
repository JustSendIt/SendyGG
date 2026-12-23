// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibWardrobe} from "./libraries/LibWardrobe.sol";
import "./libraries/LibShoeSlot.sol";

/// @title ShoeSlotViewFacet
/// @notice The shoe slot and Season Hall's shoes (contracts/sendlings/WARDROBE.md "Shoes").
contract ShoeSlotViewFacet {
    /// @notice The feet slot (10), Season Hall's item idx for shoes (10), and how many pairs have been claimed.
    function wardrobeShoeSlot() external view returns (uint8 slot, uint256 idx, uint256 claims) {
        return (LibWardrobe.SLOT_FEET, LibShoeSlot.SHOES_IDX, LibShoeSlot.s().claims);
    }

    /// @notice `season`'s shoes, week by week (weeks 1–13 at 0–12; 0: none that week).
    function seasonShoes(uint256 season) external view returns (uint16[13] memory) {
        return LibShoeSlot.weeksOf(season);
    }

    /// @notice The weeks of `season` whose shoes Send ID `account` claimed, a bit per week (week 1 the lowest).
    function seasonShoesClaimed(uint256 account, uint256 season) external view returns (uint256) {
        return LibShoeSlot.s().claimed[account][season];
    }
}
