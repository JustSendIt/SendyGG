// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {SendlingPocket} from "./SendlingPocket.sol";
import "./libraries/LibSendlingPocket.sol";

/// @title SendlingPocketInit
/// @notice Run once, with delegatecall, in the cut that adds the Sendling's pocket: deploys the SendlingPocket
///         contract (the diamond is its only caller) and marks the module installed. Nothing of it is relayable.
///         Never re-runnable.
contract SendlingPocketInit {
    address private immutable SELF = address(this);

    function initSendlingPocket() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendlingPocket.Storage storage st = LibSendlingPocket.s();
        if (st.initialized) revert SendlingPocketAlreadyInitialized();
        st.initialized = true;
        st.pocket = address(new SendlingPocket(address(this)));
    }
}
