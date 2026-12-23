// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibRally.sol";

/**
 * @title RallyAdminFacet
 * @notice The owner's side of the Rarity Rally: funding a season's pot from the owner's own ledger SEND (only
 *         before that season ends, so no share is ever worked out from a total that can still change), and
 *         sending what reached the escrow outside any pot to the treasury. Nothing here can touch a funded pot.
 */
contract RallyAdminFacet is Guarded, IRallyEvents {
    bytes32 private constant MODULE = LibRally.MODULE;

    /// @notice Moves `amount` of the owner's ledger SEND into `season`'s pot, before that season ends.
    function rallyFund(uint256 season, uint256 amount) external onlyOwner nonReentrant(MODULE) whenNotPaused(MODULE) {
        if (amount == 0) revert RallyZeroAmount();
        (, uint256 end) = LibRally.bounds(season);
        if (block.timestamp >= end) revert RallySeasonEnded(season, end);
        LibRally.Storage storage st = LibRally.s();
        LibRally.Season storage se = st.seasons[season];
        se.funded += amount;
        st.held += amount;
        LibLedger.move(msg.sender, LibRally.escrow(), LibLedger.SEND, amount);
        emit RallyFunded(season, amount, se.funded);
    }

    /// @notice Sends what of ledger id `id` reached the escrow outside the pots (a plain transfer) to the treasury.
    function rallySweepStranded(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        address esc = LibRally.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 kept = id == LibLedger.SEND ? LibRally.s().held : 0;
        if (balance <= kept) revert RallyNothingToSweep();
        amount = balance - kept;
        address to = LibGuard.treasury();
        LibLedger.move(esc, to, id, amount);
        emit RallyStrandedSwept(id, to, amount);
    }
}
