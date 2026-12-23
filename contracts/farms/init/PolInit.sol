// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendPol} from "../libraries/LibSendPol.sol";

/// @notice The POL module has been initialised already.
error PolAlreadyInitialized();

/// @title PolInit
/// @notice Run once, with delegatecall, in the cut that adds PolFacet. Sets
///         the source's caps: 10 ETH per accumulate and 50 ETH per day.
/// @dev    Ported from the original `POLAccumulator`,163, whose declaration
///         initialisers never run in a diamond (a zero daily cap would make
///         every accumulate revert).
contract PolInit {
    address private immutable SELF = address(this);

    function initPol() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendPol.Storage storage st = LibSendPol.s();
        if (st.initialized) revert PolAlreadyInitialized();
        st.initialized = true;
        st.maxAccumulateAmount = LibSendPol.DEFAULT_MAX_ACCUMULATE_AMOUNT;
        st.dailyETHCap = LibSendPol.DEFAULT_DAILY_ETH_CAP;
    }
}
