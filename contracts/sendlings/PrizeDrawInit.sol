// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibPrizeDraw.sol";

/// @title PrizeDrawInit
/// @notice Run once, with delegatecall, in the cut that adds the Prize Draw: the daily cap on tickets earned by
///         play (10 per Send ID). The relayable moves (entering, claiming items) are marked by the seed
///         (lib/seeds/prizeDraw.ts); the earning hook never is. Never re-runnable.
contract PrizeDrawInit is IPrizeDrawEvents {
    address private immutable SELF = address(this);

    function initPrizeDraw() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        if (st.initialized) revert PrizeDrawAlreadyInitialized();
        st.initialized = true;
        st.dailyEarnCap = uint16(LibPrizeDraw.DEFAULT_DAILY_EARN);
        emit PrizeDrawEarnCapSet(LibPrizeDraw.DEFAULT_DAILY_EARN);
    }
}
