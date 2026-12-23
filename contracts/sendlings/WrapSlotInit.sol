// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibWrapSlot.sol";

/// @title WrapSlotInit
/// @notice Run once, with delegatecall, in the cut that adds the wrap slot module: the wraps that filled slot 10 fill
///         the Vehicle wrap slot (9, the backdrop's before), with their worn copies and saved looks (LibWrapSlot).
contract WrapSlotInit {
    address private immutable SELF = address(this);

    function initWrapSlot() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibWrapSlot.move();
    }
}
