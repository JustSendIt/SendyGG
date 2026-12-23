// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibStakes.sol";

/// @title StakesAdminFacet
/// @notice The owner's limits for new sports stakes (contracts/sports/STAKES.md). Pots already open keep their terms.
contract StakesAdminFacet is Guarded, IStakesEvents {
    /// @notice The most one player may stake in SEND and in ETH (wei), the most players in a pot, the longest a pot
    ///         stays open for locking and the longest a started match may run before anyone can refund it.
    function stakesSetConfig(uint128 maxSend, uint128 maxEth, uint8 maxSeats, uint32 maxLock, uint32 maxPlay) external onlyOwner {
        if (maxSend == 0 || maxEth == 0 || maxSeats < LibStakes.MIN_SEATS || maxSeats > LibStakes.MAX_SEATS_CAP) revert StakesBadConfig();
        if (maxLock < LibStakes.MIN_WINDOW || maxLock > LibStakes.MAX_WINDOW_CAP || maxPlay < LibStakes.MIN_WINDOW || maxPlay > LibStakes.MAX_WINDOW_CAP) revert StakesBadConfig();
        LibStakes.s().config = StakesConfig(maxSend, maxEth, maxSeats, maxLock, maxPlay);
        emit StakesConfigSet(maxSend, maxEth, maxSeats, maxLock, maxPlay);
    }
}
