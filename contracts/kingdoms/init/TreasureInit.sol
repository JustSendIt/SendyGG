// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdTreasureSwap, TreasureAlreadyInitialized} from "../libraries/LibKdTreasureSwap.sol";

/// @title TreasureInit
/// @notice Run once, with delegatecall, in the cut that adds the treasure
///         module. Makes sure Kyber Shard, Gravity Orb and Dragon Scale exist
///         (reusing, by name, any another Kingdoms initialiser made) and seeds
///         one swap: 3 Kyber Shards for 1 Gravity Orb.
contract TreasureInit {
    address private immutable SELF = address(this);

    /// @dev Swap ratio chosen for the port: Omni-Kingdoms shipped no swap
    ///      recipes (its `_createTreasureSwap` was never called).
    uint256 internal constant KYBER_PER_ORB = 3;

    function initTreasure() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdTreasureSwap.Storage storage st = LibKdTreasureSwap.s();
        if (st.initialized) revert TreasureAlreadyInitialized();
        st.initialized = true;
        (uint256 kyber, uint256 orb,) = LibKdTreasureSwap.ensureDefaults();
        if (kyber != 0 && orb != 0) LibKdTreasureSwap.createSwap(kyber, orb, KYBER_PER_ORB);
    }
}
