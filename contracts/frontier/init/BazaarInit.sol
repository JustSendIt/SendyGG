// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrBazaar, IBazaarEvents, BazaarAlreadyInitialized} from "../libraries/LibFrBazaar.sol";

/// @title BazaarInit
/// @notice Run once, with delegatecall, in the cut that adds the NFT bazaar:
///         sets the platform fee to 1%.
contract BazaarInit {
    address private immutable SELF = address(this);

    function initBazaar() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        if (st.initialized) revert BazaarAlreadyInitialized();
        st.initialized = true;
        st.feeBps = uint16(LibFrBazaar.DEFAULT_FEE_BPS);
        emit IBazaarEvents.BazaarFeeSet(0, LibFrBazaar.DEFAULT_FEE_BPS);
    }
}
