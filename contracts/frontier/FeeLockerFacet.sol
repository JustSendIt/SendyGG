// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {
    LibFrFeeLocker,
    IFeeLockerEvents,
    FeeLockerPreview,
    FeeLockerBelowMinimum,
    FeeLockerZeroAmount,
    FeeLockerUnlockTooSoon,
    FeeLockerUnlockTooLate,
    FeeLockerStillLocked,
    FeeLockerLockedForever,
    FeeLockerNothingToCollect,
    FeeLockerNotPayee,
    FeeLockerAlreadyPayee,
    FeeLockerZeroAddress,
    FeeLockerMustLengthen,
    FeeLockerMinDurationTooLong,
    FeeLockerNothingToSweep,
    FeeLockerSameOwner
} from "./libraries/LibFrFeeLocker.sol";

/**
 * @title FeeLockerFacet
 * @notice The fee locker: lock SEND/ETH LP shares until a date, or for good,
 *         and keep collecting the trading fees the locked liquidity earns.
 *         Each lock names who gets its fees (up to five payees with fixed
 *         shares, or its owner); collecting pays them straight away, in SEND
 *         and ETH, and anyone may trigger it.
 * @dev    The pool belongs to the `amm` module, which this module reaches only
 *         through external self-calls on the diamond: `ammPoolOf` and
 *         `ammPool` to read it, `ammRemoveLiquidity` to burn the fee share.
 *         A collect moves exactly that much LP from the escrow to the
 *         diamond's own ledger account and burns it from there (the AMM
 *         trades its caller's balances), with the proceeds paid to the
 *         escrow and passed on to the payees in the same call. The AMM keeps
 *         its own rules (its protocol-fee mint, reserves, events), and this
 *         facet never writes AMM storage.
 *
 *         Pause (key `frontier.feeLocker`) stops new locks and top-ups only:
 *         collects, unlocks, extensions and hand-overs stay open.
 */
contract FeeLockerFacet is Guarded {
    bytes32 private constant MODULE = LibFrFeeLocker.MODULE;

    // ------------------------------------------------------------------
    // locking
    // ------------------------------------------------------------------

    /// @notice Locks `lp` of the caller's SEND/ETH LP shares until
    ///         `unlockAt`, or for good with `unlockAt` 0. `payees` and
    ///         `sharesBps` split the fees (ascending addresses, shares summing
    ///         to 10,000); leave both empty to keep every fee yourself. The
    ///         split is fixed for the life of the lock.
    function feeLockerLock(uint256 lp, uint64 unlockAt, address[] calldata payees, uint256[] calldata sharesBps)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 lockId)
    {
        if (lp < LibFrFeeLocker.MIN_LOCK_LP) revert FeeLockerBelowMinimum(lp, LibFrFeeLocker.MIN_LOCK_LP);
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        if (unlockAt != 0) {
            uint256 earliest = block.timestamp + st.minLockDuration;
            uint256 latest = block.timestamp + LibFrFeeLocker.MAX_LOCK_DURATION;
            if (unlockAt < earliest) revert FeeLockerUnlockTooSoon(unlockAt, earliest);
            if (unlockAt > latest) revert FeeLockerUnlockTooLate(unlockAt, latest);
        }
        LibFrFeeLocker.checkPayees(payees, sharesBps);
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();

        LibLedger.move(msg.sender, LibFrFeeLocker.escrow(), p.lpId, lp);
        lockId = ++st.count;
        LibFrFeeLocker.Lock storage l = st.locks[lockId];
        l.owner = msg.sender;
        l.open = true;
        l.lockedAt = uint64(block.timestamp);
        l.unlockAt = unlockAt;
        l.lp = lp;
        l.principal = LibFrFeeLocker.principalOf(p, lp);
        if (payees.length == 0) {
            l.payees.push(msg.sender);
            l.sharesBps.push(LibFrFeeLocker.BPS);
        } else {
            for (uint256 i; i < payees.length; ++i) {
                l.payees.push(payees[i]);
                l.sharesBps.push(sharesBps[i]);
            }
        }
        st.openLocks += 1;
        st.lockedLp += lp;
        if (unlockAt == 0) st.foreverLp += lp;
        LibFrFeeLocker.addOwned(msg.sender, lockId);
        emit IFeeLockerEvents.FeeLockerLocked(lockId, msg.sender, lp, l.principal, unlockAt);
        LibSendPower.earn(msg.sender, LibSendPower.FEE_LOCKER_LOCK, LibSendPower.ref1(lockId)); // LP locked a day or more
    }

    /// @notice Adds `lp` more LP shares to the caller's lock. They join the
    ///         principal at today's value, so fees already earned stay
    ///         exactly as collectable as before.
    function feeLockerAdd(uint256 lockId, uint256 lp) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        if (lp == 0) revert FeeLockerZeroAmount();
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.owned(lockId);
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();
        LibLedger.move(msg.sender, LibFrFeeLocker.escrow(), p.lpId, lp);
        uint256 added = LibFrFeeLocker.principalOf(p, lp);
        l.lp += lp;
        l.principal += added;
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        st.lockedLp += lp;
        if (l.unlockAt == 0) st.foreverLp += lp;
        emit IFeeLockerEvents.FeeLockerAdded(lockId, msg.sender, lp, added);
    }

    // ------------------------------------------------------------------
    // fees
    // ------------------------------------------------------------------

    /// @notice Collects the lock's trading fees since the last collect and
    ///         pays them to its payees, in SEND and ETH. Anyone may call it;
    ///         the money only ever goes to the payees. `minSend` / `minEth`
    ///         bound what the burn must pay (0 to accept the pool as it is).
    function feeLockerCollect(uint256 lockId, uint256 minSend, uint256 minEth)
        external
        nonReentrant(MODULE)
        returns (uint256 sendOut, uint256 ethOut)
    {
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.lock(lockId);
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();
        (sendOut, ethOut) = _collect(lockId, l, p, minSend, minEth);
        if (sendOut == 0) revert FeeLockerNothingToCollect(lockId);
    }

    // ------------------------------------------------------------------
    // the lock's term and hands
    // ------------------------------------------------------------------

    /// @notice Moves the caller's unlock date later, or (with 0) makes the
    ///         lock last for good. A lock for good never changes again.
    function feeLockerExtend(uint256 lockId, uint64 newUnlockAt) external nonReentrant(MODULE) {
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.owned(lockId);
        uint64 old = l.unlockAt;
        if (old == 0) revert FeeLockerLockedForever(lockId);
        if (newUnlockAt == 0) {
            LibFrFeeLocker.s().foreverLp += l.lp;
        } else {
            if (newUnlockAt <= old) revert FeeLockerMustLengthen(newUnlockAt, old);
            uint256 latest = block.timestamp + LibFrFeeLocker.MAX_LOCK_DURATION;
            if (newUnlockAt > latest) revert FeeLockerUnlockTooLate(newUnlockAt, latest);
        }
        l.unlockAt = newUnlockAt;
        emit IFeeLockerEvents.FeeLockerExtended(lockId, old, newUnlockAt);
    }

    /// @notice Once the unlock date has passed, pays out any fees still
    ///         waiting (to the payees, as a collect would) and gives the
    ///         lock's LP shares back to its owner.
    function feeLockerUnlock(uint256 lockId) external nonReentrant(MODULE) returns (uint256 lp) {
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.owned(lockId);
        if (l.unlockAt == 0) revert FeeLockerLockedForever(lockId);
        if (block.timestamp < l.unlockAt) revert FeeLockerStillLocked(lockId, l.unlockAt);
        LibFrFeeLocker.Pool memory p = LibFrFeeLocker.pool();
        _collect(lockId, l, p, 0, 0);
        lp = l.lp;
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        l.open = false;
        l.lp = 0;
        st.lockedLp -= lp;
        st.openLocks -= 1;
        LibFrFeeLocker.removeOwned(msg.sender, lockId);
        LibLedger.move(LibFrFeeLocker.escrow(), msg.sender, p.lpId, lp);
        emit IFeeLockerEvents.FeeLockerUnlocked(lockId, msg.sender, lp);
    }

    /// @notice Hands the lock (the right to its LP at unlock, and to manage
    ///         it) to `to`. The fee split does not change.
    function feeLockerTransfer(uint256 lockId, address to) external nonReentrant(MODULE) {
        if (to == address(0)) revert FeeLockerZeroAddress();
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.owned(lockId);
        if (to == msg.sender) revert FeeLockerSameOwner(lockId);
        l.owner = to;
        LibFrFeeLocker.removeOwned(msg.sender, lockId);
        LibFrFeeLocker.addOwned(to, lockId);
        emit IFeeLockerEvents.FeeLockerTransferred(lockId, msg.sender, to);
    }

    /// @notice A payee points its own share of the lock's fees at `to`
    ///         (another wallet it controls, or a buyer). Nobody else can move
    ///         a payee's share, the lock's owner included.
    function feeLockerMovePayee(uint256 lockId, address to) external nonReentrant(MODULE) {
        if (to == address(0)) revert FeeLockerZeroAddress();
        LibFrFeeLocker.Lock storage l = LibFrFeeLocker.lock(lockId);
        uint256 n = l.payees.length;
        uint256 at = n;
        for (uint256 i; i < n; ++i) {
            if (l.payees[i] == to) revert FeeLockerAlreadyPayee(lockId, to);
            if (l.payees[i] == msg.sender) at = i;
        }
        if (at == n) revert FeeLockerNotPayee(lockId, msg.sender);
        l.payees[at] = to;
        emit IFeeLockerEvents.FeeLockerPayeeMoved(lockId, msg.sender, to);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice The shortest dated lock allowed from now on (at most a year).
    function feeLockerSetMinLockDuration(uint256 duration) external onlyOwner {
        if (duration > LibFrFeeLocker.MAX_MIN_LOCK_DURATION) {
            revert FeeLockerMinDurationTooLong(duration, LibFrFeeLocker.MAX_MIN_LOCK_DURATION);
        }
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        emit IFeeLockerEvents.FeeLockerMinLockDurationSet(st.minLockDuration, duration);
        st.minLockDuration = duration;
    }

    /// @notice Sends what reached the escrow outside any lock (a plain ledger
    ///         transfer of LP shares, SEND or ETH) to `to`. Locked LP is never
    ///         touched.
    /// @param id the SEND/ETH LP id, or ledger id 1 (ETH) or 2 (SEND)
    function feeLockerSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert FeeLockerZeroAddress();
        uint256 poolId = ISendAmm(address(this)).ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        uint256 lpId = poolId == 0 ? 0 : LibLedger.makeId(LibLedger.KIND_LP, poolId);
        if (id != LibLedger.SEND && id != LibLedger.ETH && (lpId == 0 || id != lpId)) revert FeeLockerNothingToSweep(id);
        address esc = LibFrFeeLocker.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 kept = id == lpId ? LibFrFeeLocker.s().lockedLp : 0;
        if (balance <= kept) revert FeeLockerNothingToSweep(id);
        amount = balance - kept;
        LibLedger.move(esc, to, id, amount);
        emit IFeeLockerEvents.FeeLockerStrandedSwept(id, to, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Burns the LP that carries the fee growth (none when there is too
    ///      little to pay a wei of each side) and pays the payees.
    function _collect(uint256 lockId, LibFrFeeLocker.Lock storage l, LibFrFeeLocker.Pool memory p, uint256 minSend, uint256 minEth)
        private
        returns (uint256 sendOut, uint256 ethOut)
    {
        FeeLockerPreview memory v = LibFrFeeLocker.pending(l, p);
        if (v.lpOut == 0) return (0, 0);
        address esc = LibFrFeeLocker.escrow();
        l.lp -= v.lpOut;
        LibFrFeeLocker.Storage storage st = LibFrFeeLocker.s();
        st.lockedLp -= v.lpOut;
        if (l.unlockAt == 0) st.foreverLp -= v.lpOut;
        // the AMM burns its caller's LP: move it to the diamond's own account first
        LibLedger.move(esc, address(this), p.lpId, v.lpOut);
        (sendOut, ethOut) = ISendAmm(address(this)).ammRemoveLiquidity(LibLedger.SEND, LibLedger.ETH, v.lpOut, minSend, minEth, esc, block.timestamp);
        l.collects += 1;
        l.lastCollectAt = uint64(block.timestamp);
        l.collectedSend += sendOut;
        l.collectedEth += ethOut;
        st.collects += 1;
        st.collectedSend += sendOut;
        st.collectedEth += ethOut;
        emit IFeeLockerEvents.FeeLockerCollected(lockId, msg.sender, v.lpOut, sendOut, ethOut);
        LibFrFeeLocker.payOut(lockId, l, sendOut, ethOut);
    }
}
