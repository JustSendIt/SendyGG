// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {
    LibFrAggregator, IAggregatorEvents, AggregatorAlreadyInitialized
} from "../libraries/LibFrAggregator.sol";

/// @title AggregatorInit
/// @notice Run once, with delegatecall, in the cut that adds the route
///         finder: sets its fee to 0.25%.
contract AggregatorInit {
    address private immutable SELF = address(this);

    function initAggregator() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrAggregator.Storage storage st = LibFrAggregator.s();
        if (st.initialized) revert AggregatorAlreadyInitialized();
        st.initialized = true;
        st.feeBps = uint16(LibFrAggregator.DEFAULT_FEE_BPS);
        emit IAggregatorEvents.AggregatorFeeSet(0, LibFrAggregator.DEFAULT_FEE_BPS);
    }
}
