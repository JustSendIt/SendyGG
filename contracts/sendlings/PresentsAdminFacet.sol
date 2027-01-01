// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibPresents.sol";

/**
 * @title PresentsAdminFacet
 * @notice The owner's desk for Sendy's Present Hunt (contracts/sendlings/PRESENTS.md): a new hunt (when, how many
 *         days, which wardrobe types a present may hold) and its pool. Nothing here moves a copy or SEND.
 */
contract PresentsAdminFacet is Guarded, IPresentsEvents {
    /// @notice Starts a new hunt: day 1's present appears at `start` (a UTC second), a present a day for `dayCount`
    ///         days (1 to 31), each holding one of `pool`'s wardrobe types (1 to 32, none twice). One set ahead of time
    ///         takes over at its start; the hunt before it runs on until then. Returns its number.
    function presentsAdminNewHunt(uint64 start, uint8 dayCount, uint256[] calldata pool) external onlyOwner returns (uint256) {
        return LibPresents.newHunt(start, dayCount, pool);
    }

    /// @notice Replaces the running hunt's pool (a type sold out, a new piece; never one still to start): presents
    ///         already opened keep theirs.
    function presentsAdminSetPool(uint256[] calldata pool) external onlyOwner {
        (LibPresents.Hunt storage h, uint256 hunt) = LibPresents.current();
        LibPresents.setPool(h, pool);
        emit PresentsPoolSet(hunt, pool);
    }
}
