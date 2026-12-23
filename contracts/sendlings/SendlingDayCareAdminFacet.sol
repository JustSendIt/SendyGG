// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibSendlingDayCare.sol";

/**
 * @title SendlingDayCareAdminFacet
 * @notice The owner's desk for the Sendling Day Care (contracts/sendlings/DAYCARE.md): the stays on offer and their
 *         prices, and whether an early check-out refunds anything. Stays already paid for keep their terms. Nothing
 *         here moves anyone's SEND or touches a Sendling.
 */
contract SendlingDayCareAdminFacet is Guarded {
    /// @notice Sets the price list: 1 to 8 stays, hours strictly rising (1 hour to 30 days), prices strictly rising (a
    ///         longer stay always costs more), each more than 0 and at most 10,000,000 SEND.
    function dayCareAdminSetPrices(uint32[] calldata hours_, uint128[] calldata prices) external onlyOwner {
        LibSendlingDayCare.setPrices(hours_, prices);
    }

    /// @notice The share of each new payment (basis points, 0 to 10,000) held back for an early check-out's refund,
    ///         pro rata to the paid time left; the rest goes to the treasury at once. 0 (the default): no refunds.
    function dayCareAdminSetRefund(uint16 bps) external onlyOwner {
        LibSendlingDayCare.setRefund(bps);
    }
}
