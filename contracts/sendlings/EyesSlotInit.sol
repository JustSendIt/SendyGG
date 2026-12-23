// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibEyesSlot.sol";

/// @title EyesSlotInit
/// @notice Run once, with delegatecall, in the cut that adds the eyes slot module: the Season items (eyewear) worn in
///         face slots move to the eyes slots, with their saved looks (LibEyesSlot).
contract EyesSlotInit {
    address private immutable SELF = address(this);

    function initEyesSlot() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibEyesSlot.move();
    }
}
