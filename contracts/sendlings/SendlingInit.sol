// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibSendling.sol";

/// @title SendlingInit
/// @notice Run once, with delegatecall, in the cut that adds the sendling module: the respec fee (50,000 SEND), the
///         ride-along rate (2,000 basis points: a Sendling gains a fifth of its rider's season XP), and batch 1, the
///         starter batch every Send ID claims its free Toy Box from (all 13 tint packs, the even roll, not for sale,
///         no stake unit; its cap of 0 leaves it nothing to sell or grant until the owner raises it). A second run reverts. The player's relayable moves are marked by
///         the module's seed (lib/seeds/sendling.ts), once the selectors are served.
contract SendlingInit is ISendlingEvents {
    address private immutable SELF = address(this);

    function initSendling() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendling.Storage storage st = LibSendling.s();
        if (st.initialized) revert SendlingAlreadyInitialized();
        st.initialized = true;
        st.respecFee = LibSendling.DEFAULT_RESPEC_FEE;
        st.rideAlongBps = LibSendling.DEFAULT_RIDE_BPS;
        emit SendlingConfigSet(st.respecFee, st.rideAlongBps);
        uint256 batch = ++st.batchCount;
        SendlingBatch storage b = st.batches[batch];
        b.tints = SL_ALL_TINTS;
        b.rule = SL_RULE_EVEN;
        emit SendlingBatchCreated(batch, 0, 0, SL_ALL_TINTS, SL_RULE_EVEN, false, 0);
        st.starterBatch = uint32(batch);
        emit SendlingStarterBatchSet(batch);
    }
}
