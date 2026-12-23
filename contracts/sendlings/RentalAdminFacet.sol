// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibRental.sol";

/**
 * @title RentalAdminFacet
 * @notice The owner's levers for Borrow a Buddy: how many rentals one Send ID may run at once (1 to 25) and the
 *         grace after a period before anyone may end it (an hour to a week); taking down an open listing (the
 *         Sendling goes back to the wallet it came from, exactly as the lister's own cancel does); and whatever
 *         reached the escrow outside the rentals. A running rental and what Send IDs are owed are never touched.
 */
contract RentalAdminFacet is Guarded, IRentalEvents {
    bytes32 private constant MODULE = LibRental.MODULE;

    function rentalSetConfig(uint16 maxLive, uint32 grace) external onlyOwner {
        if (maxLive == 0 || maxLive > LibRental.MAX_LIVE_CAP) revert RentalBadConfig();
        if (grace < LibRental.MIN_GRACE || grace > LibRental.MAX_GRACE) revert RentalBadConfig();
        LibRental.Storage storage st = LibRental.s();
        st.maxLive = maxLive;
        st.grace = grace;
        emit RentalConfigSet(maxLive, grace);
    }

    /// @notice Takes down open listing `id` (a mistake, an abusive reservation): the Sendling goes back to its
    ///         holder's wallet, as `rentalCancel` does. A running rental can't be taken down.
    function rentalAdminCancel(uint256 id) external onlyOwner nonReentrant(MODULE) {
        LibRental.Rental storage r = LibRental.rental(id);
        if (r.status != RENTAL_OPEN) revert RentalNotOpen(id);
        LibRental.cancel(id, r, 0, true);
    }

    /// @notice Sends what reached the escrow outside the rentals (a plain ledger transfer) to `to`: SEND beyond
    ///         what Send IDs are owed, a Sendling in no open or running rental, or any other id.
    function rentalSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert RentalZeroAddress();
        LibRental.Storage storage st = LibRental.s();
        address esc = LibRental.escrow();
        amount = LibLedger.balanceOf(esc, id);
        if (id == LibLedger.SEND) amount = amount > st.owedTotal ? amount - st.owedTotal : 0;
        if (amount == 0 || st.ofSendling[id] != 0) revert RentalNothingToSweep(id);
        LibLedger.move(esc, to, id, amount);
        emit RentalSwept(id, amount, to);
    }
}
