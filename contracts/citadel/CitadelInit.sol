// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibCitadel.sol";

/// @title CitadelInit
/// @notice Run once, with delegatecall, in the cut that adds the Sendlands: the daily XP cap per skill (2,000,000, the
///         catalogue's `rules.xpPerDayCap`). The catalogue, the shops, the quests and the relayable moves come from
///         the seed (lib/seeds/citadel.ts).
contract CitadelInit is ICitadelEvents {
    address private immutable SELF = address(this);

    function initCitadel() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibCitadel.Storage storage st = LibCitadel.s();
        if (st.initialized) revert CitadelAlreadyInitialized();
        st.initialized = true;
        st.xpCap = LibCitadel.DEFAULT_XP_CAP;
        emit CitadelXpCapSet(st.xpCap);
    }
}
