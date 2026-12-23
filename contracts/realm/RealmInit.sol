// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibRealm.sol";

/// @title RealmInit
/// @notice Run once, with delegatecall, in the cut that adds the Kingdom Realm: six farm plots on seven-day leases.
///         The catalogue (gear, materials, recipes) and the relayable moves come from the seed (lib/seeds/realm.ts).
contract RealmInit is IRealmEvents {
    address private immutable SELF = address(this);

    function initRealm() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRealm.Storage storage st = LibRealm.s();
        if (st.initialized) revert RealmAlreadyInitialized();
        st.initialized = true;
        st.plots = LibRealm.DEFAULT_PLOTS;
        st.leaseSecs = LibRealm.DEFAULT_LEASE;
        emit RealmConfigSet(st.plots, st.leaseSecs);
    }
}
