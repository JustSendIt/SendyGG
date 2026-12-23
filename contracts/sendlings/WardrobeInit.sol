// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibWardrobe.sol";

/// @title WardrobeInit
/// @notice Run once, with delegatecall, in the cut that adds the wardrobe: the tier prices of the catalogue
///         (25,000, 50,000, 100,000, 500,000, 2,000,000 and 10,000,000 SEND a copy, common to cosmic) and the look
///         fee (25,000 SEND for each look past the free three). The catalogue itself (302 types, 166 sets) is
///         the seed's (lib/seeds/wardrobe.ts), in batches, and so are the relayable moves. Never re-runnable.
contract WardrobeInit is IWardrobeEvents {
    address private immutable SELF = address(this);

    function initWardrobe() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibWardrobe.Storage storage st = LibWardrobe.s();
        if (st.initialized) revert WardrobeAlreadyInitialized();
        st.initialized = true;
        for (uint8 t; t < LibWardrobe.TIERS; ++t) {
            uint256 price = LibWardrobe.defaultTierPrice(t);
            st.tierPrice[t] = uint96(price);
            emit WardrobeTierPriceSet(t, price);
        }
        st.lookFee = uint96(LibWardrobe.DEFAULT_LOOK_FEE);
        emit WardrobeLookFeeSet(LibWardrobe.DEFAULT_LOOK_FEE);
    }
}
