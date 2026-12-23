// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibShoeSlot.sol";

/// @title ShoeSlotAdminFacet
/// @notice The owner names Season Hall's shoes (contracts/sendlings/WARDROBE.md "Shoes").
contract ShoeSlotAdminFacet is Guarded {
    /// @notice Names the shoes of `season`'s weeks `firstWeek`, `firstWeek + 1`, …: each a wardrobe type that fills the
    ///         feet slot alone, or 0 (none that week). A claim made stays made; a week renamed hands out its new pair.
    function seasonSetShoes(uint256 season, uint256 firstWeek, uint16[] calldata types) external onlyOwner {
        LibShoeSlot.set(season, firstWeek, types);
    }
}
