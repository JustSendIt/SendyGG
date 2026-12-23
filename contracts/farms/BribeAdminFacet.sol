// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendBribe, ITgBribeEvents, BribeNotCurrency, BribeFeeOutOfRange, BribeMinTooHigh
} from "./libraries/LibSendBribe.sol";

/**
 * @title BribeAdminFacet
 * @notice The owner's bribe settings: the fee, which of the two currencies
 *         (SEND, ETH) bribes may use, and per-token minimums.
 * @dev    Ported from the original `VoteIncentives` and
 *         the original `VoteIncentivesAdmin`. The admin sister, its 24 h / 48 h
 *         timelocks with value-and-ETA binding, the treasury setting (LibGuard
 *         owns it), the restaking hook, the dead commit-reveal switch and the
 *         sweeps are dropped. `setGaugeController`'s one-shot hazard does not
 *         exist: the gauge module lives in the same diamond.
 */
contract BribeAdminFacet is Guarded {
    /// @notice Bribe fee in bps, 1 to 500 (3% at launch).
    function bribeSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps == 0 || feeBps > LibSendBribe.MAX_FEE_BPS) revert BribeFeeOutOfRange(feeBps);
        LibSendBribe.s().feeBps = feeBps;
        emit ITgBribeEvents.BribeFeeSet(feeBps);
    }

    /// @notice Allows or stops bribes in `token`, which must be SEND or ETH.
    function bribeSetWhitelist(uint256 token, bool allowed) external onlyOwner {
        if (!LibLedger.isCurrency(token)) revert BribeNotCurrency(token);
        LibSendBribe.s().whitelisted[token] = allowed;
        emit ITgBribeEvents.BribeWhitelistSet(token, allowed);
    }

    /// @notice The smallest bribe in `token` (0 = the default: 0.001 ETH, or
    ///         10,000 SEND), at most 1e24 wei of ETH or 10,000,000 SEND.
    function bribeSetMinAmount(uint256 token, uint256 amount) external onlyOwner {
        if (!LibLedger.isCurrency(token)) revert BribeNotCurrency(token);
        uint256 max = token == LibLedger.SEND ? LibSendBribe.MAX_MIN_BRIBE_SEND : LibSendBribe.MAX_MIN_BRIBE_AMOUNT;
        if (amount > max) revert BribeMinTooHigh(amount, max);
        LibSendBribe.s().minAmount[token] = amount;
        emit ITgBribeEvents.BribeMinAmountSet(token, amount);
    }
}
