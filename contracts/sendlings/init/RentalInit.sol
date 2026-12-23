// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import "../libraries/LibRental.sol";

/// @title RentalInit
/// @notice Run once, with delegatecall, in the cut that adds Borrow a Buddy: three rentals at once per Send ID and
///         a day's grace after a period. The relayable moves (cancelling an open listing, claiming, offering an
///         extension) are marked by the seed (lib/seeds/rental.ts), since rhAccounts may come later in a cut order.
contract RentalInit is IRentalEvents {
    address private immutable SELF = address(this);

    function initRental() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRental.Storage storage st = LibRental.s();
        if (st.initialized) revert RentalAlreadyInitialized();
        st.initialized = true;
        st.maxLive = LibRental.DEFAULT_MAX_LIVE;
        st.grace = LibRental.DEFAULT_GRACE;
        emit RentalConfigSet(LibRental.DEFAULT_MAX_LIVE, LibRental.DEFAULT_GRACE);
    }
}
