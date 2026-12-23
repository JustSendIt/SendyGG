// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibSunken.sol";

/**
 * @title SunkenAdminFacet
 * @notice The owner's desk for the Sunken Treasure (contracts/sendlings/SUNKEN.md): how many chests lie on the sea
 *         floor and which wardrobe types they may hold. Nothing here moves a copy or SEND.
 */
contract SunkenAdminFacet is Guarded, ISunkenEvents {
    /// @notice Sets the number of chests (1 to 64, never fewer than before) and the pool (1 to 32 types, none twice).
    function sunkenAdminSet(uint8 chests, uint256[] calldata pool) external onlyOwner {
        LibSunken.set(chests, pool);
    }
}
