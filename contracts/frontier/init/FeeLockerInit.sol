// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrFeeLocker, IFeeLockerEvents, FeeLockerAlreadyInitialized} from "../libraries/LibFrFeeLocker.sol";

/// @title FeeLockerInit
/// @notice Run once, with delegatecall, in the cut that adds the fee locker
///         facets: marks the module initialised and sets the shortest dated
///         lock to its default, one day. The module needs the `amm` module
///         (the SEND/ETH pool) in the same diamond.
contract FeeLockerInit {
    address private immutable SELF = address(this);

    function initFeeLocker() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        if (st.initialized) revert FeeLockerAlreadyInitialized();
        st.initialized = true;
        st.minLockDuration = LibFrFeeLocker.DEFAULT_MIN_LOCK_DURATION;
        emit IFeeLockerEvents.FeeLockerMinLockDurationSet(0, LibFrFeeLocker.DEFAULT_MIN_LOCK_DURATION);
    }
}
