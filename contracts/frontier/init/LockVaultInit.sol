// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrLockVault, ILockVaultEvents, LockVaultAlreadyInitialized} from "../libraries/LibFrLockVault.sol";

/// @title LockVaultInit
/// @notice Run once, with delegatecall, in the cut that adds the lock vault
///         facets: locks of up to ten years, and no lock fee.
contract LockVaultInit {
    address private immutable SELF = address(this);

    function initLockVault() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrLockVault.Storage storage st = LibFrLockVault.s();
        if (st.initialized) revert LockVaultAlreadyInitialized();
        st.initialized = true;
        st.maxLockDuration = LibFrLockVault.DEFAULT_MAX_LOCK_DURATION;
        emit ILockVaultEvents.LockVaultMaxDurationSet(st.maxLockDuration);
    }
}
