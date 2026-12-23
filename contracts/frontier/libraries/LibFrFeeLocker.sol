// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {ISendAmm} from "../../interfaces/ISendAmm.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {AmmPoolView} from "../../farms/libraries/LibSendAmm.sol";

/// @notice The one AMM read the fee locker needs beyond `ISendAmm`: the pool
///         with its LP supply and the protocol fee it has not minted yet.
interface IFeeLockerAmmView {
    function ammPool(uint256 poolId) external view returns (AmmPoolView memory);
}

/// @notice Everything the UI shows about one lock, with live numbers.
struct FeeLockerLockView {
    uint256 id;
    address owner;
    bool open;
    bool forever;
    bool unlockable; // the owner may take the LP back now
    uint64 lockedAt;
    uint64 unlockAt; // 0 for a lock that never opens
    uint64 lastCollectAt;
    uint256 lp; // LP shares the lock holds now
    uint256 principal; // the lock's liquidity in √k units, kept for good
    uint256 value; // what `lp` is worth now, in the same units
    uint256 pendingLp; // LP a collect would burn now
    uint256 pendingSend; // what it would pay out
    uint256 pendingEth;
    uint256 collects;
    uint256 collectedSend;
    uint256 collectedEth;
    address[] payees;
    uint256[] sharesBps;
}

/// @notice What collecting a lock's fees would do now.
struct FeeLockerPreview {
    uint256 lpOut;
    uint256 sendOut;
    uint256 ethOut;
    uint256 value; // the lock's LP now, in √k units
    uint256 principal;
    uint256 feeValue; // value − principal: the fee growth since the last collect
}

struct FeeLockerTotalsView {
    uint256 locks; // ever made
    uint256 openLocks;
    uint256 lockedLp; // LP the escrow holds for open locks
    uint256 foreverLp; // of which in locks that never open
    uint256 collects;
    uint256 collectedSend;
    uint256 collectedEth;
    uint256 poolId;
    uint256 lpId;
    uint256 growthE18; // √k per LP share × 1e18: the pool's fee-growth index
}

struct FeeLockerConfigView {
    uint256 minLockDuration;
    uint256 defaultMinLockDuration;
    uint256 maxMinLockDuration;
    uint256 maxLockDuration;
    uint256 maxPayees;
    uint256 minLockLp;
    address escrow;
}

error FeeLockerAlreadyInitialized();
/// @notice The SEND/ETH pool does not exist yet.
error FeeLockerNoPool();
error FeeLockerNoSuchLock(uint256 lockId);
error FeeLockerNotLockOwner(uint256 lockId, address caller);
error FeeLockerBelowMinimum(uint256 lp, uint256 minLp);
error FeeLockerZeroAmount();
error FeeLockerUnlockTooSoon(uint256 unlockAt, uint256 earliest);
error FeeLockerUnlockTooLate(uint256 unlockAt, uint256 latest);
error FeeLockerTooManyPayees(uint256 count, uint256 max);
error FeeLockerPayeesMismatch(uint256 payees, uint256 shares);
error FeeLockerZeroAddress();
error FeeLockerZeroShare();
/// @notice Payees are listed in ascending address order, each once.
error FeeLockerDuplicateOrUnsortedPayee(address payee);
error FeeLockerSharesMustSumToBps(uint256 total);
error FeeLockerStillLocked(uint256 lockId, uint64 unlockAt);
/// @notice This lock never opens: its LP stays for good, its fees still flow.
error FeeLockerLockedForever(uint256 lockId);
error FeeLockerNothingToCollect(uint256 lockId);
error FeeLockerNotPayee(uint256 lockId, address caller);
error FeeLockerAlreadyPayee(uint256 lockId, address payee);
error FeeLockerMustLengthen(uint256 newUnlockAt, uint256 unlockAt);
error FeeLockerMinDurationTooLong(uint256 duration, uint256 max);
error FeeLockerNothingToSweep(uint256 id);
error FeeLockerSameOwner(uint256 lockId);

/// @notice Events of the fee locker module.
interface IFeeLockerEvents {
    event FeeLockerLocked(uint256 indexed lockId, address indexed owner, uint256 lp, uint256 principal, uint64 unlockAt);
    event FeeLockerAdded(uint256 indexed lockId, address indexed owner, uint256 lp, uint256 principal);
    event FeeLockerCollected(uint256 indexed lockId, address indexed caller, uint256 lpBurned, uint256 sendOut, uint256 ethOut);
    event FeeLockerPaid(uint256 indexed lockId, address indexed payee, uint256 sendAmount, uint256 ethAmount);
    event FeeLockerExtended(uint256 indexed lockId, uint64 oldUnlockAt, uint64 newUnlockAt);
    event FeeLockerUnlocked(uint256 indexed lockId, address indexed owner, uint256 lp);
    event FeeLockerTransferred(uint256 indexed lockId, address indexed from, address indexed to);
    event FeeLockerPayeeMoved(uint256 indexed lockId, address indexed from, address indexed to);
    event FeeLockerMinLockDurationSet(uint256 oldDuration, uint256 newDuration);
    event FeeLockerStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibFrFeeLocker
 * @notice State and fee maths of the fee locker: SEND/ETH LP shares locked
 *         for a term or for good, whose trading fees can still be collected.
 * @dev    In a constant-product pool the swap fee stays in the reserves, so
 *         an LP share's claim on the pool grows: its liquidity, measured as
 *         √(reserveSend × reserveEth) per share, rises with every fee and
 *         never falls (a swap without its fee keeps √k flat; the protocol's
 *         share is minted as new LP, which this module counts by using the
 *         supply after that mint, `totalSupply + pendingProtocolFeeLp`).
 *
 *         A lock records its `principal` in those √k units when it is made:
 *         `lp × √k / supply`, rounded up. Later the same LP is worth
 *         `lp × √k' / supply'`. The excess is the fee growth since the last
 *         collect. Collecting burns just the LP that carries it,
 *         `lp − ⌈principal × supply' / √k'⌉`, through the AMM, so the LP left
 *         in the lock is still worth at least `principal`: fees leave, the
 *         locked liquidity never does. Every rounding favours the principal.
 *
 *         Books: the escrow holds `lockedLp` LP shares (the sum of every open
 *         lock's `lp`) and no SEND or ETH between transactions (collected
 *         fees pass straight through to the payees).
 */
library LibFrFeeLocker {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.feeLocker")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xe8840ff602dc16d5756c2a2d331f513fc2402422f6b4b5f92842e5b85ab08100;

    /// @dev Pause key, reentrancy lock and escrow name of the module.
    bytes32 internal constant MODULE = "frontier.feeLocker";

    uint256 internal constant BPS = 10_000;
    uint256 internal constant DEFAULT_MIN_LOCK_DURATION = 1 days;
    uint256 internal constant MAX_MIN_LOCK_DURATION = 365 days;
    /// @dev The furthest a dated lock may open (a lock for good has no date).
    uint256 internal constant MAX_LOCK_DURATION = 10 * 365 days;
    uint256 internal constant MAX_PAYEES = 5;
    /// @dev One LP share: about 1/36,000 of a 10 ETH SEND/ETH pool.
    uint256 internal constant MIN_LOCK_LP = 1e18;

    struct Lock {
        address owner;
        bool open;
        uint64 lockedAt;
        uint64 unlockAt; // 0: never
        uint64 lastCollectAt;
        uint256 lp;
        uint256 principal;
        uint256 collects;
        uint256 collectedSend;
        uint256 collectedEth;
        address[] payees;
        uint256[] sharesBps;
    }

    /// @custom:storage-location erc7201:send.frontier.feeLocker
    struct Storage {
        bool initialized;
        uint256 minLockDuration;
        uint256 count;
        uint256 openLocks;
        uint256 lockedLp;
        uint256 foreverLp;
        uint256 collects;
        uint256 collectedSend;
        uint256 collectedEth;
        mapping(uint256 => Lock) locks;
        mapping(address => uint256[]) owned; // owner => open lock ids
        mapping(uint256 => uint256) ownedIndex; // lock id => index in its owner's list
    }

    /// @notice The pool as the fee maths reads it.
    struct Pool {
        uint256 poolId;
        uint256 lpId;
        uint256 rootK; // √(reserveSend × reserveEth)
        uint256 supply; // LP supply once the pending protocol fee is minted
        uint256 reserveSend;
        uint256 reserveEth;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function lock(uint256 lockId) internal view returns (Lock storage l) {
        l = s().locks[lockId];
        if (!l.open) revert FeeLockerNoSuchLock(lockId);
    }

    function owned(uint256 lockId) internal view returns (Lock storage l) {
        l = lock(lockId);
        if (l.owner != msg.sender) revert FeeLockerNotLockOwner(lockId, msg.sender);
    }

    // ------------------------------------------------------------------
    // the pool, read through the AMM's own facets (static self-calls)
    // ------------------------------------------------------------------

    function pool() internal view returns (Pool memory p) {
        p.poolId = ISendAmm(address(this)).ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        if (p.poolId == 0) revert FeeLockerNoPool();
        AmmPoolView memory v = IFeeLockerAmmView(address(this)).ammPool(p.poolId);
        p.lpId = v.lpTokenId;
        p.rootK = LibSendMath.sqrt(v.reserve0 * v.reserve1);
        p.supply = v.totalSupply + v.pendingProtocolFeeLp;
        (p.reserveEth, p.reserveSend) = v.token0 == LibLedger.ETH ? (v.reserve0, v.reserve1) : (v.reserve1, v.reserve0);
    }

    /// @notice `lp` in √k units, rounded down (what it is worth).
    function valueOf(Pool memory p, uint256 lp) internal pure returns (uint256) {
        return p.supply == 0 ? 0 : (lp * p.rootK) / p.supply;
    }

    /// @notice `lp` in √k units, rounded up (the principal a lock records).
    function principalOf(Pool memory p, uint256 lp) internal pure returns (uint256) {
        return p.supply == 0 ? 0 : (lp * p.rootK + p.supply - 1) / p.supply;
    }

    /// @notice What collecting `l` now burns and pays: zeros when the fee
    ///         growth is too small to pay out one wei of each currency.
    function pending(Lock storage l, Pool memory p) internal view returns (FeeLockerPreview memory v) {
        v.principal = l.principal;
        v.value = valueOf(p, l.lp);
        v.feeValue = v.value > l.principal ? v.value - l.principal : 0;
        if (p.rootK == 0 || p.supply == 0) return v;
        // the LP that must stay to keep `principal`, rounded up
        uint256 keep = (l.principal * p.supply + p.rootK - 1) / p.rootK;
        if (keep >= l.lp) return v;
        uint256 lpOut = l.lp - keep;
        uint256 sendOut = (lpOut * p.reserveSend) / p.supply;
        uint256 ethOut = (lpOut * p.reserveEth) / p.supply;
        if (sendOut == 0 || ethOut == 0) return v;
        (v.lpOut, v.sendOut, v.ethOut) = (lpOut, sendOut, ethOut);
    }

    // ------------------------------------------------------------------
    // payees
    // ------------------------------------------------------------------

    /// @notice Checks a fee split: 1 to 5 payees in ascending order, each
    ///         with a share above 0, the shares summing to 10,000 bps. An
    ///         empty list means "all to the lock's owner".
    function checkPayees(address[] calldata payees, uint256[] calldata shares) internal pure {
        if (payees.length != shares.length) revert FeeLockerPayeesMismatch(payees.length, shares.length);
        if (payees.length > MAX_PAYEES) revert FeeLockerTooManyPayees(payees.length, MAX_PAYEES);
        uint256 total;
        address previous;
        for (uint256 i; i < payees.length; ++i) {
            if (payees[i] == address(0)) revert FeeLockerZeroAddress();
            if (shares[i] == 0) revert FeeLockerZeroShare();
            if (payees[i] <= previous) revert FeeLockerDuplicateOrUnsortedPayee(payees[i]);
            previous = payees[i];
            total += shares[i];
        }
        if (payees.length != 0 && total != BPS) revert FeeLockerSharesMustSumToBps(total);
    }

    /// @notice Pays `sendAmount` and `ethAmount` out of the escrow by the
    ///         lock's shares; the last payee takes the remainder, so nothing
    ///         is left behind and nothing is over-paid.
    function payOut(uint256 lockId, Lock storage l, uint256 sendAmount, uint256 ethAmount) internal {
        address esc = escrow();
        uint256 n = l.payees.length;
        uint256 sendLeft = sendAmount;
        uint256 ethLeft = ethAmount;
        for (uint256 i; i < n; ++i) {
            uint256 sa;
            uint256 ea;
            if (i + 1 == n) {
                (sa, ea) = (sendLeft, ethLeft);
            } else {
                sa = (sendAmount * l.sharesBps[i]) / BPS;
                ea = (ethAmount * l.sharesBps[i]) / BPS;
            }
            sendLeft -= sa;
            ethLeft -= ea;
            address to = l.payees[i];
            if (sa != 0) LibLedger.move(esc, to, LibLedger.SEND, sa);
            if (ea != 0) LibLedger.move(esc, to, LibLedger.ETH, ea);
            emit IFeeLockerEvents.FeeLockerPaid(lockId, to, sa, ea);
        }
    }

    // ------------------------------------------------------------------
    // owners' lists
    // ------------------------------------------------------------------

    function addOwned(address owner, uint256 lockId) internal {
        Storage storage st = s();
        st.ownedIndex[lockId] = st.owned[owner].length;
        st.owned[owner].push(lockId);
    }

    function removeOwned(address owner, uint256 lockId) internal {
        Storage storage st = s();
        uint256[] storage ids = st.owned[owner];
        uint256 i = st.ownedIndex[lockId];
        uint256 last = ids[ids.length - 1];
        ids[i] = last;
        st.ownedIndex[last] = i;
        ids.pop();
        delete st.ownedIndex[lockId];
    }
}
