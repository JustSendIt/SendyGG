// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {
    LibFrPositionMarket,
    IPositionMarketEvents,
    PositionMarketAlreadyInitialized
} from "../libraries/LibFrPositionMarket.sol";

/// @title PositionMarketInit
/// @notice Run once, with delegatecall, in the cut that adds the relic
///         exchange: sets the sale fee to 1%.
contract PositionMarketInit {
    address private immutable SELF = address(this);

    function initPositionMarket() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        if (st.initialized) revert PositionMarketAlreadyInitialized();
        st.initialized = true;
        st.feeBps = uint16(LibFrPositionMarket.DEFAULT_FEE_BPS);
        emit IPositionMarketEvents.PositionMarketFeeSet(0, LibFrPositionMarket.DEFAULT_FEE_BPS);
    }
}
