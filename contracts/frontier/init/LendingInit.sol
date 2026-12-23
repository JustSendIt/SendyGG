// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibFrLending, ILendingEvents, LendingAlreadyInitialized} from "../libraries/LibFrLending.sol";

/// @title LendingInit
/// @notice Run once, with delegatecall, in the cut that adds the credit
///         union. Opens its two pools with their starting terms:
///         - ETH lent against SEND: LTV 50%, liquidation at 65%, bonus 10%;
///         - SEND lent against ETH: LTV 70%, liquidation at 80%, bonus 5%;
///         - both: 2% a year plus 20% × utilization, 5% of the interest to
///           the treasury, caps of 100 ETH or 1,000,000,000 SEND.
contract LendingInit {
    address private immutable SELF = address(this);

    function initLending() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibFrLending.Storage storage st = LibFrLending.s();
        if (st.initialized) revert LendingAlreadyInitialized();
        st.initialized = true;
        _open(
            LibLedger.ETH,
            LibFrLending.ETH_POOL_LTV_BPS,
            LibFrLending.ETH_POOL_LIQ_THRESHOLD_BPS,
            LibFrLending.ETH_POOL_LIQ_BONUS_BPS,
            LibFrLending.DEFAULT_CAP_ETH
        );
        _open(
            LibLedger.SEND,
            LibFrLending.SEND_POOL_LTV_BPS,
            LibFrLending.SEND_POOL_LIQ_THRESHOLD_BPS,
            LibFrLending.SEND_POOL_LIQ_BONUS_BPS,
            LibFrLending.DEFAULT_CAP_SEND
        );
    }

    function _open(uint256 asset, uint16 ltv, uint16 threshold, uint16 bonus, uint256 cap) private {
        LibFrLending.Pool storage p = LibFrLending.s().pools[asset];
        p.borrowIndex = LibFrLending.RAY;
        p.lastAccrual = block.timestamp;
        p.ltvBps = ltv;
        p.liqThresholdBps = threshold;
        p.liqBonusBps = bonus;
        p.baseAprBps = LibFrLending.DEFAULT_BASE_APR_BPS;
        p.slopeAprBps = LibFrLending.DEFAULT_SLOPE_APR_BPS;
        p.reserveFactorBps = LibFrLending.DEFAULT_RESERVE_FACTOR_BPS;
        p.supplyCap = cap;
        p.borrowCap = cap;
        emit ILendingEvents.LendingRiskSet(asset, ltv, threshold, bonus);
        emit ILendingEvents.LendingRatesSet(
            asset,
            LibFrLending.DEFAULT_BASE_APR_BPS,
            LibFrLending.DEFAULT_SLOPE_APR_BPS,
            LibFrLending.DEFAULT_RESERVE_FACTOR_BPS
        );
        emit ILendingEvents.LendingCapsSet(asset, cap, cap);
    }
}
