// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendFeeRouter} from "../libraries/LibSendFeeRouter.sol";

/// @notice The fee-router module has been initialised already.
error FeeRouterAlreadyInitialized();

/// @title FeeRouterInit
/// @notice Run once, with delegatecall, in the cut that adds the fee-router
///         facets. Sets the source's live numbers: a 50 bps venue fee and a
///         10,000 / 0 bps staker / POL split.
/// @dev    `stakerShareBps = 10_000` was a declaration initialiser
///         (the original `SwapFeeRouter`), which never runs in a diamond: without
///         this the first distribution would send 100% to the treasury. The
///         fee is the original deploy script and RobinhoodChainConfig.sol:60.
contract FeeRouterInit {
    address private immutable SELF = address(this);

    function initFeeRouter() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        if (st.initialized) revert FeeRouterAlreadyInitialized();
        st.initialized = true;
        st.feeBps = LibSendFeeRouter.DEFAULT_FEE_BPS;
        st.stakerShareBps = LibSendFeeRouter.DEFAULT_STAKER_SHARE_BPS;
        st.polShareBps = LibSendFeeRouter.DEFAULT_POL_SHARE_BPS;
    }
}
