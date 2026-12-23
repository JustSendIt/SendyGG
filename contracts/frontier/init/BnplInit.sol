// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrBnpl, IBnplEvents, BnplAlreadyInitialized} from "../libraries/LibFrBnpl.sol";

/// @title BnplInit
/// @notice Run once, with delegatecall, in the cut that adds the bnpl facets.
///         Sets the smallest down payment to 20% of the price; the sale fee
///         starts at zero.
contract BnplInit {
    address private immutable SELF = address(this);

    function initBnpl() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrBnpl.Storage storage st = LibFrBnpl.s();
        if (st.initialized) revert BnplAlreadyInitialized();
        st.initialized = true;
        st.minDownBps = LibFrBnpl.DEFAULT_MIN_DOWN_BPS;
        emit IBnplEvents.BnplMinDownSet(st.minDownBps);
    }
}
