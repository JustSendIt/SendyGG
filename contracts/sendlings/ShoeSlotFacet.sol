// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSeasons} from "../seasons/libraries/LibSeasons.sol";
import "./libraries/LibShoeSlot.sol";

/// @title ShoeSlotFacet
/// @notice Claiming a week's shoes at Season Hall (contracts/sendlings/WARDROBE.md "Shoes"), as the player's Send ID,
///         so the game server can relay it (it moves no SEND or ETH).
contract ShoeSlotFacet is Guarded {
    /// @notice Claims shoes item `itemId` (`season << 16 | week << 8 | 10`) for the caller's Send ID: its week has
    ///         opened, the season's XP reaches `xpNeeded(week, 10)`, and the season ended at most 14 days ago; each
    ///         week's shoes once per account. Mints one copy of the wardrobe type the week names (none: no such item)
    ///         where Season Hall's items land. Paused with Season Hall, and refused while the wardrobe is. Relayable.
    function seasonClaimShoes(uint256 itemId) external nonReentrant(LibSeasons.MODULE) whenNotPaused(LibSeasons.MODULE) {
        LibShoeSlot.claim(LibRhAccounts.activeActor(), itemId);
    }
}
