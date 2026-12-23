// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibParty.sol";

/// @title PartyInit
/// @notice Run once, with delegatecall, in the cut that adds AirDrop Parties: the default limits (500 drops, two
///         hours, 1 SEND a drop), the redeem floor (0.0037 WETH, $10 at $2,700 per ETH) and a price no older than
///         three hours. The owner names the SEND/WETH price pair afterwards (`partySetPricePair`), once rhCalls
///         has observed it. Nothing here is relayable: hosting and redeeming move SEND, so a wallet signs them.
contract PartyInit is IPartyEvents {
    address private immutable SELF = address(this);

    function initParty() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibParty.Storage storage st = LibParty.s();
        if (st.initialized) revert PartyAlreadyInitialized();
        st.initialized = true;
        st.maxDrops = LibParty.DEFAULT_MAX_DROPS;
        st.maxDuration = LibParty.DEFAULT_MAX_DURATION;
        st.minDrop = LibParty.DEFAULT_MIN_DROP;
        st.redeemFloor = LibParty.DEFAULT_REDEEM_FLOOR;
        st.maxPriceAge = LibParty.DEFAULT_MAX_PRICE_AGE;
        emit PartyConfigSet(st.maxDrops, st.maxDuration, st.minDrop, st.redeemFloor, st.maxPriceAge);
    }
}
