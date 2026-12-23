// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLockVault,
    ILockVaultEvents,
    LockVaultZeroAddress,
    LockVaultZeroAmount,
    LockVaultItemNotLockable,
    LockVaultInvalidUnlock,
    LockVaultNotMatured,
    LockVaultNotExtended,
    LockVaultNoPendingOwner,
    LockVaultNotPendingOwner,
    LockVaultAlreadyWithdrawn,
    LockVaultDurationOutOfRange,
    LockVaultFeeAboveCap,
    LockVaultNothingToSweep
} from "./libraries/LibFrLockVault.sol";

/**
 * @title LockVaultFacet
 * @notice Lock SEND, ETH or a fungible ledger item (LP shares, for a launch's
 *         liquidity) until a time everyone can check. Only the lock's owner
 *         takes it out, and only from the unlock time on. The owner may add
 *         to a lock, push its unlock time later (never earlier) and hand it
 *         to another account in two steps (propose, then accept).
 *
 *         Pause (key `frontier.lockVault`) stops new locks and top-ups only.
 *         Withdrawals, extensions and hand-overs never stop: a pause that
 *         could hold a matured lock would be a seizure.
 */
contract LockVaultFacet is Guarded {
    bytes32 private constant MODULE = LibFrLockVault.MODULE;

    // ------------------------------------------------------------------
    // lock owners
    // ------------------------------------------------------------------

    /// @notice Locks `amount` of the caller's ledger `item` until `unlockAt`
    ///         (at least a day away, at most the owner's longest duration).
    ///         Pays the lock fee (ledger ETH, 0 by default) to the treasury.
    function lockVaultLock(uint256 item, uint256 amount, uint64 unlockAt)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        if (!LibFrLockVault.lockable(item)) revert LockVaultItemNotLockable(item);
        if (amount == 0) revert LockVaultZeroAmount();
        LibFrLockVault.Storage storage st = LibFrLockVault.s();
        uint64 earliest = uint64(block.timestamp) + LibFrLockVault.MIN_LOCK_DURATION;
        uint64 latest = uint64(block.timestamp) + st.maxLockDuration;
        if (unlockAt < earliest || unlockAt > latest) revert LockVaultInvalidUnlock(unlockAt, earliest, latest);

        id = ++st.count;
        LibFrLockVault.Lock storage l = st.locks[id];
        l.owner = msg.sender;
        l.lockedAt = uint64(block.timestamp);
        l.unlockAt = unlockAt;
        l.item = item;
        l.amount = amount;
        LibFrLockVault.addOwned(msg.sender, id);
        st.byItem[item].push(id);
        st.totalLocked[item] += amount;
        LibLedger.move(msg.sender, LibFrLockVault.escrow(), item, amount);
        emit ILockVaultEvents.LockVaultLocked(id, msg.sender, item, amount, unlockAt);

        uint256 fee = st.lockFee;
        if (fee != 0) {
            address treasury = LibGuard.treasury();
            LibLedger.move(msg.sender, treasury, LibLedger.ETH, fee);
            emit ILockVaultEvents.LockVaultFeePaid(msg.sender, treasury, fee);
        }
        // SEND (or ETH) locked for at least a day: once per lock
        if ((item == LibLedger.SEND && amount >= LibSendPower.DUST_SEND) || (item == LibLedger.ETH && amount >= LibSendPower.DUST_ETH)) {
            LibSendPower.earn(msg.sender, LibSendPower.LOCK_VAULT_LOCK, LibSendPower.ref1(id));
        }
    }

    /// @notice Adds `amount` more of the lock's item to lock `id`, under the
    ///         same unlock time. No fee. Allowed after the unlock time too
    ///         (that is the same as withdrawing and locking again).
    function lockVaultIncrease(uint256 id, uint256 amount) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibFrLockVault.Lock storage l = LibFrLockVault.owned(id);
        if (amount == 0) revert LockVaultZeroAmount();
        l.amount += amount;
        LibFrLockVault.s().totalLocked[l.item] += amount;
        LibLedger.move(msg.sender, LibFrLockVault.escrow(), l.item, amount);
        emit ILockVaultEvents.LockVaultIncreased(id, amount, l.amount);
    }

    /// @notice Moves lock `id`'s unlock time later, to `newUnlockAt` (at
    ///         most the owner's longest duration from now). Works after the
    ///         unlock time too, to renew a promise without withdrawing.
    function lockVaultExtend(uint256 id, uint64 newUnlockAt) external nonReentrant(MODULE) {
        LibFrLockVault.Lock storage l = LibFrLockVault.owned(id);
        uint64 current = l.unlockAt;
        if (newUnlockAt <= current) revert LockVaultNotExtended(id, current, newUnlockAt);
        uint64 latest = uint64(block.timestamp) + LibFrLockVault.s().maxLockDuration;
        if (newUnlockAt > latest) revert LockVaultInvalidUnlock(newUnlockAt, current, latest);
        l.unlockAt = newUnlockAt;
        emit ILockVaultEvents.LockVaultExtended(id, current, newUnlockAt);
    }

    /// @notice From the unlock time on, the owner takes the whole lock out.
    function lockVaultWithdraw(uint256 id) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrLockVault.Lock storage l = LibFrLockVault.owned(id);
        if (block.timestamp < l.unlockAt) revert LockVaultNotMatured(id, l.unlockAt);
        amount = l.amount;
        uint256 item = l.item;
        l.withdrawn = true;
        l.amount = 0;
        l.pendingOwner = address(0);
        LibFrLockVault.removeOwned(msg.sender, id);
        LibFrLockVault.s().totalLocked[item] -= amount;
        LibLedger.move(LibFrLockVault.escrow(), msg.sender, item, amount);
        emit ILockVaultEvents.LockVaultWithdrawn(id, msg.sender, item, amount);
    }

    // ------------------------------------------------------------------
    // hand-over (two steps, so a mistyped address never gets a lock)
    // ------------------------------------------------------------------

    /// @notice The owner names `newOwner` for lock `id`; nothing changes
    ///         until `newOwner` accepts. Naming again replaces the proposal.
    function lockVaultProposeOwner(uint256 id, address newOwner) external nonReentrant(MODULE) {
        LibFrLockVault.Lock storage l = LibFrLockVault.owned(id);
        if (newOwner == address(0)) revert LockVaultZeroAddress();
        l.pendingOwner = newOwner;
        emit ILockVaultEvents.LockVaultOwnerProposed(id, msg.sender, newOwner);
    }

    /// @notice The owner withdraws a proposal before it is accepted.
    function lockVaultCancelOwner(uint256 id) external nonReentrant(MODULE) {
        LibFrLockVault.Lock storage l = LibFrLockVault.owned(id);
        address pending = l.pendingOwner;
        if (pending == address(0)) revert LockVaultNoPendingOwner(id);
        l.pendingOwner = address(0);
        emit ILockVaultEvents.LockVaultOwnerCancelled(id, pending);
    }

    /// @notice The proposed owner takes lock `id`, unlock time unchanged.
    function lockVaultAcceptOwner(uint256 id) external nonReentrant(MODULE) {
        LibFrLockVault.Lock storage l = LibFrLockVault.lock(id);
        if (l.withdrawn) revert LockVaultAlreadyWithdrawn(id);
        address pending = l.pendingOwner;
        if (pending == address(0)) revert LockVaultNoPendingOwner(id);
        if (msg.sender != pending) revert LockVaultNotPendingOwner(id, msg.sender);
        address old = l.owner;
        LibFrLockVault.removeOwned(old, id);
        LibFrLockVault.addOwned(pending, id);
        l.owner = pending;
        l.pendingOwner = address(0);
        emit ILockVaultEvents.LockVaultOwnerTransferred(id, old, pending);
    }

    // ------------------------------------------------------------------
    // diamond owner (no path to any lock)
    // ------------------------------------------------------------------

    /// @notice The longest a new lock or an extension may run from now (1
    ///         day to 10 years). Existing unlock times never change.
    function lockVaultSetMaxDuration(uint64 maxLockDuration) external onlyOwner {
        if (
            maxLockDuration < LibFrLockVault.MIN_LOCK_DURATION
                || maxLockDuration > LibFrLockVault.MAX_LOCK_DURATION_CAP
        ) {
            revert LockVaultDurationOutOfRange(
                maxLockDuration, LibFrLockVault.MIN_LOCK_DURATION, LibFrLockVault.MAX_LOCK_DURATION_CAP
            );
        }
        LibFrLockVault.s().maxLockDuration = maxLockDuration;
        emit ILockVaultEvents.LockVaultMaxDurationSet(maxLockDuration);
    }

    /// @notice The flat fee, in ledger ETH, a new lock pays the treasury (at
    ///         most 0.02 ETH). Top-ups pay nothing.
    function lockVaultSetFee(uint256 fee) external onlyOwner {
        if (fee > LibFrLockVault.MAX_LOCK_FEE) revert LockVaultFeeAboveCap(fee, LibFrLockVault.MAX_LOCK_FEE);
        LibFrLockVault.Storage storage st = LibFrLockVault.s();
        emit ILockVaultEvents.LockVaultFeeSet(st.lockFee, fee);
        st.lockFee = fee;
    }

    /// @notice Sends `item` that reached the escrow outside any lock (a
    ///         plain ledger transfer) to `to`. Locked amounts are never touched.
    function lockVaultSweepStranded(uint256 item, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert LockVaultZeroAddress();
        if (!LibFrLockVault.lockable(item)) revert LockVaultItemNotLockable(item);
        address esc = LibFrLockVault.escrow();
        uint256 balance = LibLedger.balanceOf(esc, item);
        uint256 locked = LibFrLockVault.s().totalLocked[item];
        if (balance <= locked) revert LockVaultNothingToSweep(item);
        amount = balance - locked;
        LibLedger.move(esc, to, item, amount);
        emit ILockVaultEvents.LockVaultStrandedSwept(item, to, amount);
    }
}
