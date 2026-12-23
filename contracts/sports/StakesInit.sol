// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibStakes.sol";

/// @title StakesInit
/// @notice Run once, with delegatecall, in the cut that adds the sports stakes: the default limits.
contract StakesInit is IStakesEvents {
    address private immutable SELF = address(this);

    function initStakes() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibStakes.Storage storage st = LibStakes.s();
        if (st.initialized) revert StakesAlreadyInitialized();
        st.initialized = true;
        st.config = StakesConfig(LibStakes.DEFAULT_MAX_SEND, LibStakes.DEFAULT_MAX_ETH, LibStakes.DEFAULT_MAX_SEATS, LibStakes.DEFAULT_MAX_LOCK, LibStakes.DEFAULT_MAX_PLAY);
        emit StakesConfigSet(st.config.maxSend, st.config.maxEth, st.config.maxSeats, st.config.maxLock, st.config.maxPlay);
    }
}
