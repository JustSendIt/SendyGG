// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibSeasonServerCredit.sol";

/// @title SeasonServerCreditInit
/// @notice Run once, with delegatecall, in the cut that adds the `seasonServerCredit` module: sets the day cap. Nothing
///         is credited for the past: the game server posts only what is earned from the day it is cut in.
contract SeasonServerCreditInit is ISeasonServerCreditEvents {
    address private immutable SELF = address(this);

    function initSeasonServerCredit() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSeasonServerCredit.Storage storage st = LibSeasonServerCredit.s();
        if (st.initialized) revert SeasonServerCreditAlreadyInitialized();
        st.initialized = true;
        st.dayCap = LibSeasonServerCredit.DEFAULT_DAY_CAP;
        emit SeasonServerCreditCapSet(LibSeasonServerCredit.DEFAULT_DAY_CAP);
    }
}
