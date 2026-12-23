// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrHarvest, HarvestAlreadyInitialized} from "../libraries/LibFrHarvest.sol";

/// @title HarvestInit
/// @notice Run once, with delegatecall, in the cut that adds the harvest
///         facets. Sets the defaults: a 3% fee to the treasury, 0.5% to
///         whoever runs a harvest, a 3% slippage band and a 30-minute TWAP
///         window. No silo exists yet: the owner opens one with
///         `harvestOpenSilo` once a farm of the SEND/ETH LP exists.
contract HarvestInit {
    address private immutable SELF = address(this);

    function initHarvest() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        if (st.initialized) revert HarvestAlreadyInitialized();
        st.initialized = true;
        st.feeBps = LibFrHarvest.DEFAULT_FEE_BPS;
        st.callerRewardBps = LibFrHarvest.DEFAULT_CALLER_REWARD_BPS;
        st.slippageBps = LibFrHarvest.DEFAULT_SLIPPAGE_BPS;
        st.twapPeriod = LibFrHarvest.DEFAULT_TWAP_PERIOD;
    }
}
