// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibEyesSlot.sol";

/// @title EyesSlotViewFacet
/// @notice What the one-time move of Season eyewear to the eyes slot did on this world (contracts/sendlings/WARDROBE.md).
contract EyesSlotViewFacet {
    /// @notice Whether the move ran, and how many worn Season items it moved, handed back (their eyes slot was taken)
    ///         and saved looks it changed.
    function wardrobeEyesSlot() external view returns (bool moved, uint256 worn, uint256 returned, uint256 looks) {
        LibEyesSlot.Storage storage st = LibEyesSlot.s();
        return (st.moved, st.worn, st.returned, st.looks);
    }
}
