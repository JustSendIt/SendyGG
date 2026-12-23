// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibFrOffers.sol";

/**
 * @title OffersAdminFacet
 * @notice The owner's levers for Bazaar Offers: taking down an open offer (an abusive or mistaken one), which
 *         refunds the bidder exactly as the bidder's own cancel does, and what reached the escrow outside the open
 *         offers. The owner never moves a bid anywhere but back to its bidder. The fee is the Bazaar's
 *         (`bazaarSetFee`); the pause is `adminSetPaused("frontier.offers")`.
 */
contract OffersAdminFacet is Guarded, IOffersEvents {
    bytes32 private constant MODULE = LibFrOffers.MODULE;

    /// @notice Closes open offer `id` as cancelled: what it holds goes back to the bidder's wallet.
    function offersAdminCancel(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 refund) {
        LibFrOffers.openOffer(id);
        refund = LibFrOffers.close(id, OFFER_CANCELLED, msg.sender);
    }

    /// @notice Sends what reached the escrow outside the open offers (a plain ledger transfer) to `to`: SEND or
    ///         ETH beyond what open offers hold, or any other id (the escrow never holds an item of its own).
    function offersSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert OffersZeroAddress();
        address esc = LibFrOffers.escrow();
        amount = LibLedger.balanceOf(esc, id) - LibFrOffers.s().held[id];
        if (amount == 0) revert OffersNothingToSweep(id);
        LibLedger.move(esc, to, id, amount);
        emit OffersSwept(id, amount, to);
    }
}
