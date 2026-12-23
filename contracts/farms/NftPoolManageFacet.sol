// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendNftPool,
    INftPoolEvents,
    NftPoolType,
    NftPoolParam,
    NftPoolTypeMismatch,
    NftPoolInvalidFee,
    NftPoolProposalPending,
    NftPoolNoPendingChange,
    NftPoolTimelockNotElapsed,
    NftPoolZeroAddress,
    NftPoolNotPendingOwner,
    NftPoolNoPendingOwnerChange,
    NftPoolOwnerChangePending,
    NftPoolNoPriorOwnerCredit,
    NftPoolNothingToSweep
} from "./libraries/LibSendNftPool.sol";

/**
 * @title NftPoolManageFacet
 * @notice Pool owners: reprice on a 24-hour delay, hand a pool over on a
 *         48-hour delay, claim LP fees, pause their own pool. Diamond owner:
 *         the protocol fee new pools snapshot, and sweeping ids sent to the
 *         escrow by mistake.
 * @dev    Ported from the original `NFTPool` and :809-815. The nine
 *         propose/execute/cancel functions per parameter become three that
 *         take an `NftPoolParam`. The factory's 48-hour protocol-fee timelock,
 *         recipient timelock, emergency-pause cooldown and rate-limited fee
 *         withdrawal (the original `NFTPoolFactory`) are
 *         dropped: fees go to `LibGuard.treasury()` at swap time and the
 *         emergency pause is the module pause in AdminFacet.
 */
contract NftPoolManageFacet is Guarded {
    bytes32 private constant MODULE = LibSendNftPool.MODULE;

    // ------------------------------------------------------------------
    // repricing (pool owner)
    // ------------------------------------------------------------------

    /// @notice Queues a new spot price, delta or LP fee; it can be executed
    ///         24 hours later. One proposal per parameter at a time.
    /// @dev Ported from the original `NFTPool` (spot), :567-574 (delta),
    ///      :594-602 (fee, TRADE pools only), DEEP-NFTPOOL-02's one-at-a-time rule.
    function nftPoolPropose(uint256 poolId, NftPoolParam param, uint256 value) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        if (param == NftPoolParam.SPOT) {
            LibSendNftPool.checkSpot(value);
        } else if (param == NftPoolParam.DELTA) {
            LibSendNftPool.checkDelta(p.curve, value);
        } else {
            if (p.poolType != NftPoolType.TRADE) revert NftPoolTypeMismatch(poolId, p.poolType);
            if (value > LibSendNftPool.MAX_FEE_BPS) revert NftPoolInvalidFee(value);
        }
        uint256 i = uint256(param);
        if (p.pendingAfter[i] != 0) revert NftPoolProposalPending(poolId, param);
        uint256 executeAfter = block.timestamp + LibSendNftPool.PARAMETER_TIMELOCK;
        p.pendingValue[i] = value;
        p.pendingAfter[i] = executeAfter;
        emit INftPoolEvents.NftPoolChangeProposed(poolId, param, _current(p, param), value, executeAfter);
    }

    /// @dev Ported from the original `NFTPool` / :576-584 / :604-612.
    function nftPoolExecute(uint256 poolId, NftPoolParam param) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        uint256 i = uint256(param);
        uint256 readyAt = p.pendingAfter[i];
        if (readyAt == 0) revert NftPoolNoPendingChange(poolId, param);
        if (block.timestamp < readyAt) revert NftPoolTimelockNotElapsed(readyAt);
        uint256 oldValue = _current(p, param);
        uint256 newValue = p.pendingValue[i];
        if (param == NftPoolParam.SPOT) p.spotPrice = newValue;
        else if (param == NftPoolParam.DELTA) p.delta = newValue;
        else p.feeBps = newValue;
        p.pendingValue[i] = 0;
        p.pendingAfter[i] = 0;
        emit INftPoolEvents.NftPoolChangeExecuted(poolId, param, oldValue, newValue);
    }

    function nftPoolCancel(uint256 poolId, NftPoolParam param) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        uint256 i = uint256(param);
        if (p.pendingAfter[i] == 0) revert NftPoolNoPendingChange(poolId, param);
        emit INftPoolEvents.NftPoolChangeCancelled(poolId, param, p.pendingValue[i]);
        p.pendingValue[i] = 0;
        p.pendingAfter[i] = 0;
    }

    // ------------------------------------------------------------------
    // ownership (pool owner, 48-hour handover)
    // ------------------------------------------------------------------

    /// @dev Ported from the original `NFTPool` (DEEP-NFTPOOL-03).
    function nftPoolProposeOwner(uint256 poolId, address newOwner) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        if (newOwner == address(0)) revert NftPoolZeroAddress();
        if (p.pendingOwnerAfter != 0) revert NftPoolOwnerChangePending(poolId);
        uint256 executeAfter = block.timestamp + LibSendNftPool.OWNER_TIMELOCK;
        p.pendingOwner = newOwner;
        p.pendingOwnerAfter = executeAfter;
        emit INftPoolEvents.NftPoolOwnerChangeProposed(poolId, msg.sender, newOwner, executeAfter);
    }

    /// @dev Ported from the original `NFTPool`.
    function nftPoolCancelOwner(uint256 poolId) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        if (p.pendingOwnerAfter == 0) revert NftPoolNoPendingOwnerChange(poolId);
        emit INftPoolEvents.NftPoolOwnerChangeCancelled(poolId, p.pendingOwner);
        p.pendingOwner = address(0);
        p.pendingOwnerAfter = 0;
    }

    /// @notice The nominee takes the pool after 48 hours. The old owner's
    ///         unclaimed LP fees are set aside for them, and every queued
    ///         repricing is cancelled so the new owner inherits no time bomb.
    /// @dev Ported from the original `NFTPool` (DEEP-NFTPOOL-05 snapshot,
    ///      V3-NFTPOOL-06 self-transfer skip, V2-NFTPOOL-07 cancel-all). Open
    ///      while the pool or module is paused (V3-NFTPOOL-04).
    function nftPoolAcceptOwner(uint256 poolId) external {
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        LibSendNftPool.Pool storage p = LibSendNftPool.pool(poolId);
        if (msg.sender != p.pendingOwner || msg.sender == address(0)) revert NftPoolNotPendingOwner(poolId, msg.sender);
        if (p.pendingOwnerAfter == 0 || block.timestamp < p.pendingOwnerAfter) {
            revert NftPoolTimelockNotElapsed(p.pendingOwnerAfter);
        }
        address oldOwner = p.owner;
        uint256 snapshot = p.lpFees;
        if (snapshot != 0 && msg.sender != oldOwner) {
            st.priorOwnerOwed[poolId][oldOwner] += snapshot;
            p.priorOwed += snapshot;
            p.lpFees = 0;
            emit INftPoolEvents.NftPoolPriorOwnerFeesSnapshotted(poolId, oldOwner, snapshot);
        }
        p.owner = msg.sender;
        p.pendingOwner = address(0);
        p.pendingOwnerAfter = 0;
        if (msg.sender != oldOwner) {
            LibSendNftPool.removeOwned(st, oldOwner, poolId);
            LibSendNftPool.addOwned(st, msg.sender, poolId);
        }
        for (uint256 i = 0; i < 3; ++i) {
            if (p.pendingAfter[i] != 0) {
                emit INftPoolEvents.NftPoolChangeCancelled(poolId, NftPoolParam(i), p.pendingValue[i]);
                p.pendingValue[i] = 0;
                p.pendingAfter[i] = 0;
            }
        }
        emit INftPoolEvents.NftPoolOwnerChanged(poolId, oldOwner, msg.sender);
    }

    // ------------------------------------------------------------------
    // fees and pause (pool owner)
    // ------------------------------------------------------------------

    /// @notice Pays the pool's accrued LP fees to the owner calling it.
    /// @dev Ported from the original `NFTPool` (pays msg.sender, V2-NFTPOOL-06).
    function nftPoolClaimLpFees(uint256 poolId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        amount = p.lpFees;
        if (amount == 0) return 0;
        p.lpFees = 0;
        LibSendNftPool.s().ethHeld -= amount;
        LibLedger.move(LibSendNftPool.escrow(), msg.sender, LibLedger.ETH, amount);
        emit INftPoolEvents.NftPoolLpFeesClaimed(poolId, msg.sender, amount);
    }

    /// @notice A previous owner collects the LP fees set aside at handover.
    /// @dev Ported from the original `NFTPool`.
    function nftPoolClaimPriorOwnerFees(uint256 poolId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        LibSendNftPool.Pool storage p = LibSendNftPool.pool(poolId);
        amount = st.priorOwnerOwed[poolId][msg.sender];
        if (amount == 0) revert NftPoolNoPriorOwnerCredit(poolId, msg.sender);
        st.priorOwnerOwed[poolId][msg.sender] = 0;
        p.priorOwed -= amount;
        st.ethHeld -= amount;
        LibLedger.move(LibSendNftPool.escrow(), msg.sender, LibLedger.ETH, amount);
        emit INftPoolEvents.NftPoolPriorOwnerFeesClaimed(poolId, msg.sender, amount);
    }

    /// @notice Halts (or resumes) this pool's swaps at once. A paused pool
    ///         also lifts the 10-minute withdrawal cooldown.
    /// @dev Ported from the original `NFTPool`.
    function nftPoolSetPoolPaused(uint256 poolId, bool paused) external {
        LibSendNftPool.Pool storage p = LibSendNftPool.ownedPool(poolId);
        p.paused = paused;
        emit INftPoolEvents.NftPoolPausedSet(poolId, paused);
    }

    // ------------------------------------------------------------------
    // diamond owner
    // ------------------------------------------------------------------

    /// @notice The protocol fee (≤ 10%) that pools created from now on
    ///         snapshot; existing pools keep theirs.
    /// @dev Ported from the original `NFTPoolFactory` without its 48-hour timelock.
    function nftPoolSetProtocolFee(uint256 bps) external onlyOwner {
        if (bps > LibSendNftPool.MAX_PROTOCOL_FEE_BPS) revert NftPoolInvalidFee(bps);
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        emit INftPoolEvents.NftPoolProtocolFeeSet(st.protocolFeeBps, bps);
        st.protocolFeeBps = bps;
    }

    /// @notice Sends an id that reached the escrow outside a pool (a plain
    ///         ledger transfer) to `to`: a unique id no pool holds, or the
    ///         escrow's balance of a fungible id above what the pools track.
    /// @dev Replaces the original `NFTPool`.syncNFTs (:797-807), which in a shared
    ///      escrow would let any pool owner claim a stray NFT.
    function nftPoolSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert NftPoolZeroAddress();
        LibSendNftPool.Storage storage st = LibSendNftPool.s();
        address esc = LibSendNftPool.escrow();
        if (LibLedger.isUnique(id)) {
            if (LibLedger.ownerOf(id) != esc || st.poolOfToken[id] != 0) revert NftPoolNothingToSweep(id);
            amount = 1;
        } else {
            uint256 tracked = id == LibLedger.ETH ? st.ethHeld : 0;
            uint256 balance = LibLedger.balanceOf(esc, id);
            if (balance <= tracked) revert NftPoolNothingToSweep(id);
            amount = balance - tracked;
        }
        LibLedger.move(esc, to, id, amount);
        emit INftPoolEvents.NftPoolStrandedSwept(id, to, amount);
    }

    function _current(LibSendNftPool.Pool storage p, NftPoolParam param) private view returns (uint256) {
        if (param == NftPoolParam.SPOT) return p.spotPrice;
        if (param == NftPoolParam.DELTA) return p.delta;
        return p.feeBps;
    }
}
