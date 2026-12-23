// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibFrAirdrop, IAirdropEvents, AirdropAlreadyInitialized} from "../libraries/LibFrAirdrop.sol";

/// @title AirdropInit
/// @notice Run once, with delegatecall, in the cut that adds the airdrop
///         facets: new drops may stay open for claims for up to 180 days.
contract AirdropInit {
    address private immutable SELF = address(this);

    function initAirdrop() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrAirdrop.Storage storage st = LibFrAirdrop.s();
        if (st.initialized) revert AirdropAlreadyInitialized();
        st.initialized = true;
        st.maxClaimWindow = LibFrAirdrop.DEFAULT_MAX_CLAIM_WINDOW;
        emit IAirdropEvents.AirdropMaxClaimWindowSet(st.maxClaimWindow);
    }
}
