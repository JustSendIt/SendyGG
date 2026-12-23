// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrFeeLocker,
    FeeLockerLockView,
    FeeLockerPreview,
    FeeLockerTotalsView,
    FeeLockerConfigView
} from "./libraries/LibFrFeeLocker.sol";

/**
 * @title FeeLockerViewFacet
 * @notice Read side of the fee locker for the game: every lock with what it
 *         holds, what it is worth, and the fees waiting in it; the owner's
 *         open locks; what locking some LP would record; the pool's
 *         fee-growth index; totals and constants.
 */
contract FeeLockerViewFacet {
    /// @notice Locks ever made; ids run from 1 to this.
    function feeLockerCount() external view returns (uint256) {
        return LibFrFeeLocker.s().count;
    }

    /// @notice One lock, with its live value and the fees waiting in it (id 0
    ///         when there is none). A closed lock keeps its history.
    function feeLockerGet(uint256 lockId) external view returns (FeeLockerLockView memory v) {
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.s().locks[lockId];
        if (l.owner == address(0)) return v;
        v.id = lockId;
        v.owner = l.owner;
        v.open = l.open;
        v.forever = l.unlockAt == 0;
        v.unlockable = l.open && l.unlockAt != 0 && block.timestamp >= l.unlockAt;
        v.lockedAt = l.lockedAt;
        v.unlockAt = l.unlockAt;
        v.lastCollectAt = l.lastCollectAt;
        v.lp = l.lp;
        v.principal = l.principal;
        v.collects = l.collects;
        v.collectedSend = l.collectedSend;
        v.collectedEth = l.collectedEth;
        v.payees = l.payees;
        v.sharesBps = l.sharesBps;
        if (l.open) {
            FeeLockerPreview memory p = LibFrFeeLocker.pending(l, LibFrFeeLocker.pool());
            v.value = p.value;
            v.pendingLp = p.lpOut;
            v.pendingSend = p.sendOut;
            v.pendingEth = p.ethOut;
        }
    }

    /// @notice What collecting `lockId` now would burn and pay, and the fee
    ///         growth behind it.
    function feeLockerPending(uint256 lockId) external view returns (FeeLockerPreview memory) {
        return LibFrFeeLocker.pending(LibFrFeeLocker.lock(lockId), LibFrFeeLocker.pool());
    }

    /// @notice The open locks `owner` holds.
    function feeLockerLocksOf(address owner) external view returns (uint256[] memory) {
        return LibFrFeeLocker.s().owned[owner];
    }

    /// @notice What locking `lp` LP shares now records as principal, and the
    ///         SEND and ETH that LP stands for.
    function feeLockerQuote(uint256 lp) external view returns (uint256 principal, uint256 sendAmount, uint256 ethAmount) {
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();
        principal = LibFrFeeLocker.principalOf(p, lp);
        if (p.supply != 0) {
            sendAmount = (lp * p.reserveSend) / p.supply;
            ethAmount = (lp * p.reserveEth) / p.supply;
        }
    }

    /// @notice The pool's fee-growth index: √(reserveSend × reserveEth) per
    ///         LP share, × 1e18. It only rises, with every swap fee.
    function feeLockerGrowth() public view returns (uint256) {
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();
        return p.supply == 0 ? 0 : (p.rootK * 1e18) / p.supply;
    }

    function feeLockerTotals() external view returns (FeeLockerTotalsView memory v) {
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        v.locks = st.count;
        v.openLocks = st.openLocks;
        v.lockedLp = st.lockedLp;
        v.foreverLp = st.foreverLp;
        v.collects = st.collects;
        v.collectedSend = st.collectedSend;
        v.collectedEth = st.collectedEth;
        v.poolId = ISendAmm(address(this)).ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        if (v.poolId != 0) {
            v.lpId = LibLedger.makeId(LibLedger.KIND_LP, v.poolId);
            v.growthE18 = feeLockerGrowth();
        }
    }

    function feeLockerConfig() external view returns (FeeLockerConfigView memory c) {
        c.minLockDuration = LibFrFeeLocker.s().minLockDuration;
        c.defaultMinLockDuration = LibFrFeeLocker.DEFAULT_MIN_LOCK_DURATION;
        c.maxMinLockDuration = LibFrFeeLocker.MAX_MIN_LOCK_DURATION;
        c.maxLockDuration = LibFrFeeLocker.MAX_LOCK_DURATION;
        c.maxPayees = LibFrFeeLocker.MAX_PAYEES;
        c.minLockLp = LibFrFeeLocker.MIN_LOCK_LP;
        c.escrow = LibFrFeeLocker.escrow();
    }
}
