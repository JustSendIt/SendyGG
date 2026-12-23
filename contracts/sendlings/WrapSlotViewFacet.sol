// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibWrapSlot.sol";

/// @title WrapSlotViewFacet
/// @notice The Vehicle wrap's slot, and what the one-time move to it did on this world (contracts/sendlings/WARDROBE.md).
contract WrapSlotViewFacet {
    /// @notice The Vehicle wrap slot (9), whether the move ran, and how many wrap types, worn copies moved, worn copies
    ///         handed back (their slot 9 was taken), saved looks it changed and backdrops it renamed ("… Wrap").
    function wardrobeWrapSlot() external view returns (uint8 slot, bool moved, uint256 types, uint256 worn, uint256 returned, uint256 looks, uint256 renamed) {
        LibWrapSlot.Storage storage st = LibWrapSlot.s();
        return (LibWrapSlot.WRAP, st.moved, st.types, st.worn, st.returned, st.looks, st.renamed);
    }
}
