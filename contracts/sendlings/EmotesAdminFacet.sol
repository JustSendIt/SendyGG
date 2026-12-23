// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibEmotes.sol";

/// @title EmotesAdminFacet
/// @notice The owner's emote catalogue (contracts/sendlings/EMOTES.md): a new type, and which are in the starter set.
contract EmotesAdminFacet is Guarded {
    /// @notice Adds emote type `name` (1 to 32 bytes; 255 types at most); `starter`: the free starter set has it.
    function emotesAdminAddType(string calldata name, bool starter) external onlyOwner returns (uint256 typeId) {
        return LibEmotes.addType(name, starter);
    }

    /// @notice Puts emote type `typeId` in the free starter set, or takes it out (a set already claimed stays).
    function emotesAdminSetStarter(uint256 typeId, bool starter) external onlyOwner {
        LibEmotes.setStarter(typeId, starter);
    }
}
