// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendGauge, GaugeAlreadyInitialized} from "../libraries/LibSendGauge.sol";

/// @title GaugeInit
/// @notice Run once, with delegatecall, in the cut that adds the gauge
///         facets. Fixes epoch 0 at the install time floored to a Unix week
///         (Thursday 00:00 UTC), as GaugeController's constructor did
///         (the original `GaugeController`), but in storage, so replacing a facet
///         never renumbers the epochs.
contract GaugeInit {
    address private immutable SELF = address(this);

    function initGauge() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendGauge.Storage storage st = LibSendGauge.s();
        if (st.initialized) revert GaugeAlreadyInitialized();
        st.initialized = true;
        st.genesis = (block.timestamp / LibSendGauge.EPOCH_DURATION) * LibSendGauge.EPOCH_DURATION;
    }
}
