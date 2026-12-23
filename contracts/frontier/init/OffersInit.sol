// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrOffers, OffersAlreadyInitialized} from "../libraries/LibFrOffers.sol";

/// @title OffersInit
/// @notice Run once, with delegatecall, in the cut that adds Bazaar Offers. Offers pay the Bazaar's own fee, so
///         there is nothing to set: it marks the module as installed (a second run reverts).
contract OffersInit {
    address private immutable SELF = address(this);

    function initOffers() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrOffers.Storage storage st = LibFrOffers.s();
        if (st.initialized) revert OffersAlreadyInitialized();
        st.initialized = true;
    }
}
