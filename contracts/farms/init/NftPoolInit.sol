// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendNftPool, NftPoolAlreadyInitialized} from "../libraries/LibSendNftPool.sol";

/// @title NftPoolInit
/// @notice Run once, with delegatecall, in the cut that adds the nftPool
///         facets. Sets the protocol fee new pools snapshot to 25 bps, the
///         default of the original deploy script
///         (script/DeployNFTPoolFactory.s.sol:12-15; the registry quotes
///         50 bps for the live factory, read `nftPoolConfig()` and change it
///         with `nftPoolSetProtocolFee`).
contract NftPoolInit {
    address private immutable SELF = address(this);

    function initNftPool() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        if (st.initialized) revert NftPoolAlreadyInitialized();
        st.initialized = true;
        st.protocolFeeBps = LibSendNftPool.DEFAULT_PROTOCOL_FEE_BPS;
    }
}
