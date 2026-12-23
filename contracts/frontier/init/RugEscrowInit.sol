// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrRugEscrow, IRugEscrowEvents, RugEscrowAlreadyInitialized} from "../libraries/LibFrRugEscrow.sol";

/// @title RugEscrowInit
/// @notice Run once, with delegatecall, in the cut that adds the launch
///         escrow. Opens the office to new escrows with no release fee; the
///         owner can close it or set a fee (at most 10%) for later escrows.
contract RugEscrowInit {
    address private immutable SELF = address(this);

    function initRugEscrow() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrRugEscrow.Storage storage st = LibFrRugEscrow.s();
        if (st.initialized) revert RugEscrowAlreadyInitialized();
        st.initialized = true;
        st.openingsEnabled = true;
        emit IRugEscrowEvents.RugEscrowOpeningsSet(true);
    }
}
