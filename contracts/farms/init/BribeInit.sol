// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendBribe, BribeAlreadyInitialized} from "../libraries/LibSendBribe.sol";

/// @title BribeInit
/// @notice Run once, with delegatecall, in the cut that adds the bribe
///         facets. Sets the 3% fee of the deployment (bribeFeeBps 300) and
///         whitelists the two currencies, SEND and ETH.
contract BribeInit {
    address private immutable SELF = address(this);

    function initBribe() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendBribe.Storage storage st = LibSendBribe.s();
        if (st.initialized) revert BribeAlreadyInitialized();
        st.initialized = true;
        st.feeBps = LibSendBribe.DEFAULT_FEE_BPS;
        st.whitelisted[LibLedger.SEND] = true;
        st.whitelisted[LibLedger.ETH] = true;
    }
}
