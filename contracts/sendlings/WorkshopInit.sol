// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibWorkshop.sol";

/// @title WorkshopInit
/// @notice Run once, with delegatecall, in the cut that adds the Toy Workshop: the default cut (10 %), Capsule Egg
///         progress, tier tables, build times and rush rate. The wardrobe types come from the seed
///         (lib/seeds/workshop.ts, `workshopSetTypes` from the wardrobe catalogue). Never re-runnable.
contract WorkshopInit is IWorkshopEvents {
    address private immutable SELF = address(this);

    function initWorkshop() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibWorkshop.Storage storage st = LibWorkshop.s();
        if (st.initialized) revert WorkshopAlreadyInitialized();
        st.initialized = true;
        st.cutBps = uint16(LibWorkshop.DEFAULT_CUT);
        st.rushRate = LibWorkshop.DEFAULT_RUSH_RATE;
        uint32[6] memory times = LibWorkshop.defaultBuildTimes();
        st.buildTime = times;
        uint16[6] memory eggBps = LibWorkshop.defaultEggBps();
        st.eggBps = eggBps;
        uint16[6][6] memory table = LibWorkshop.defaultEggTable();
        st.eggTable = table;
        LibWorkshop.requireLoopCostsMore(); // the defaults keep recycle → build → recycle costing more than it pays
        emit WorkshopCutSet(LibWorkshop.DEFAULT_CUT);
        emit WorkshopRushRateSet(LibWorkshop.DEFAULT_RUSH_RATE);
        emit WorkshopBuildTimesSet(times);
        for (uint8 t; t < LibWorkshop.TIERS; ++t) {
            emit WorkshopEggYieldSet(t, eggBps[t]);
            emit WorkshopEggTableSet(t, table[t]);
        }
    }
}
