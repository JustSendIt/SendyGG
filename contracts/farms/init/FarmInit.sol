// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendFarm, FarmAlreadyInitialized} from "../libraries/LibSendFarm.sol";

/// @title FarmInit
/// @notice Run once, with delegatecall, in the cut that adds the farm
///         facets. Sets the 7-day reward period of
///         the original deploy script. No farm exists yet: the
///         owner registers the SEND/ETH LP with `farmAdd` once the AMM pool
///         is open, then funds a period with `farmNotifyReward`.
contract FarmInit {
    address private immutable SELF = address(this);

    function initFarm() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendFarm.Storage storage st = LibSendFarm.s();
        if (st.initialized) revert FarmAlreadyInitialized();
        st.initialized = true;
        st.rewardsDuration = LibSendFarm.DEFAULT_REWARDS_DURATION;
    }
}
