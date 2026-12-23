// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendPremium} from "../libraries/LibSendPremium.sol";

/// @notice The premium module has been initialised already.
error PremiumAlreadyInitialized();

/// @title PremiumInit
/// @notice Run once, with delegatecall, in the cut that adds the premium
///         facets. Prices premium at 100,000 SEND per 30 days (the deployed
///         10,000 tokens, the original deploy script, x10 for $SEND's supply); ETH payments and the pass stay off until the
///         owner sets them (`premiumSetPrices`, `premiumSetPass`).
contract PremiumInit {
    address private immutable SELF = address(this);

    function initPremium() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendPremium.Storage storage st = LibSendPremium.s();
        if (st.initialized) revert PremiumAlreadyInitialized();
        st.initialized = true;
        st.sendPerMonth = LibSendPremium.DEFAULT_SEND_PER_MONTH;
    }
}
