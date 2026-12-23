// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibWearables.sol";

/**
 * @title WearablesAdminFacet
 * @notice The owner's desk for Wearables (contracts/sendlings/WEARABLES.md): the ERC-1155 metadata URI and the gifts.
 *         Nothing here moves a copy or SEND.
 */
contract WearablesAdminFacet is Guarded, IWearablesEvents {
    /// @notice Sets the ERC-1155 metadata URI every wearable answers (`{id}`: the id in 64 hex digits), at most 256
    ///         bytes; "" leaves `uri` empty.
    function wearablesAdminSetUri(string calldata newUri) external onlyOwner {
        LibWearables.setUri(newUri);
    }

    /// @notice Adds gift `giftId` (the next id) or changes one: one copy of wardrobe type `typeId` for every Send ID,
    ///         open from `start` until `end` (0: no end; set `end` to close it).
    function wearablesAdminSetGift(uint256 giftId, uint256 typeId, uint64 start, uint64 end) external onlyOwner {
        LibWearables.setGift(giftId, typeId, start, end);
    }
}
