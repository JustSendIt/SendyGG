// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrAuction, IAuctionEvents, AuctionAlreadyInitialized} from "../libraries/LibFrAuction.sol";

/// @title AuctionInit
/// @notice Run once, with delegatecall, in the cut that adds the auction
///         facets: marks the module initialised and sets the house fee to its
///         default (2.5% of a settled lot's proceeds, to the treasury).
contract AuctionInit {
    address private immutable SELF = address(this);

    function initAuction() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrAuction.Storage storage st = LibFrAuction.s();
        if (st.initialized) revert AuctionAlreadyInitialized();
        st.initialized = true;
        st.feeBps = LibFrAuction.DEFAULT_FEE_BPS;
        emit IAuctionEvents.AuctionFeeSet(0, LibFrAuction.DEFAULT_FEE_BPS);
    }
}
