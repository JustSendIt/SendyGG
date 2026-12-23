// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../../interfaces/ISendAmm.sol";
import {LibDiamond, NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendAmm} from "../libraries/LibSendAmm.sol";

/// @notice The AMM module has been initialised already.
error AmmAlreadyInitialized();

/// @title AmmInit
/// @notice Run once, with delegatecall, in the cut that adds the AMM facets.
///         Marks the module initialised and advertises `ISendAmm` over ERC-165.
/// @dev    The AMM needs no defaults: its fee (0.3%, 1/6 to the treasury) is
///         fixed, as in Uniswap V2, and pools are created on demand.
contract AmmInit {
    address private immutable SELF = address(this);

    function initAmm() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendAmm.Storage storage st = LibSendAmm.s();
        if (st.initialized) revert AmmAlreadyInitialized();
        st.initialized = true;
        LibDiamond.diamondStorage().supportedInterfaces[type(ISendAmm).interfaceId] = true;
    }
}
