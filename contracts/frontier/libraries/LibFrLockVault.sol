// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice One lock as the UI shows it.
struct LockVaultLockView {
    uint256 id;
    address owner;
    address pendingOwner; // proposed new owner, or address(0)
    uint256 item; // the ledger id locked (SEND, ETH, LP shares, items, treasures)
    uint256 amount; // 0 once withdrawn
    uint64 lockedAt;
    uint64 unlockAt;
    bool withdrawn;
    bool matured; // block.timestamp >= unlockAt
    uint64 timeLeft; // seconds until unlockAt (0 once matured)
}

/// @notice What one page of an item's locks adds up to.
struct LockVaultItemSummary {
    uint256 amountLocked; // Σ amount of the page's active locks
    uint64 earliestUnlock; // 0 when the page has no active lock
    uint64 latestUnlock;
    uint256 activeCount;
    uint256 next; // offset of the next page, 0 when this was the last
}

struct LockVaultConfigView {
    uint64 minLockDuration;
    uint64 maxLockDuration;
    uint64 maxLockDurationCap;
    uint256 lockFee; // ledger ETH paid to the treasury per new lock
    uint256 maxLockFee;
    address escrow;
}

error LockVaultAlreadyInitialized();
error LockVaultZeroAddress();
error LockVaultZeroAmount();
/// @notice Only SEND, ETH and fungible ledger items (LP shares, items, treasures) can be locked.
error LockVaultItemNotLockable(uint256 item);
error LockVaultInvalidUnlock(uint64 unlockAt, uint64 earliest, uint64 latest);
error LockVaultNoSuchLock(uint256 id);
error LockVaultNotOwner(uint256 id, address caller);
error LockVaultAlreadyWithdrawn(uint256 id);
error LockVaultNotMatured(uint256 id, uint64 unlockAt);
/// @notice An unlock time only ever moves later.
error LockVaultNotExtended(uint256 id, uint64 current, uint64 supplied);
error LockVaultNoPendingOwner(uint256 id);
error LockVaultNotPendingOwner(uint256 id, address caller);
error LockVaultDurationOutOfRange(uint64 duration, uint64 minimum, uint64 maximum);
error LockVaultFeeAboveCap(uint256 fee, uint256 cap);
error LockVaultNothingToSweep(uint256 item);

/// @notice Events of the lock vault module.
interface ILockVaultEvents {
    event LockVaultLocked(
        uint256 indexed id, address indexed owner, uint256 indexed item, uint256 amount, uint64 unlockAt
    );
    event LockVaultIncreased(uint256 indexed id, uint256 added, uint256 amount);
    event LockVaultExtended(uint256 indexed id, uint64 oldUnlockAt, uint64 newUnlockAt);
    event LockVaultWithdrawn(uint256 indexed id, address indexed owner, uint256 indexed item, uint256 amount);
    event LockVaultOwnerProposed(uint256 indexed id, address indexed owner, address indexed pendingOwner);
    event LockVaultOwnerCancelled(uint256 indexed id, address indexed pendingOwner);
    event LockVaultOwnerTransferred(uint256 indexed id, address indexed from, address indexed to);
    event LockVaultFeePaid(address indexed payer, address indexed treasury, uint256 fee);
    event LockVaultMaxDurationSet(uint64 maxLockDuration);
    event LockVaultFeeSet(uint256 oldFee, uint256 newFee);
    event LockVaultStrandedSwept(uint256 indexed item, address indexed to, uint256 amount);
}

/**
 * @title LibFrLockVault
 * @notice State of the lock vault: SEND, ETH or a fungible ledger item (LP
 *         shares above all) locked until a time anyone can read, so a launch
 *         can show its liquidity cannot leave before then. Only the lock's
 *         owner can take it out, and only from the unlock time on; the unlock
 *         time only ever moves later.
 * @dev    Every lock's items sit in the module's ledger escrow, and
 *         `totalLocked[item]` counts what active locks of `item` hold, so the
 *         escrow's balance of each item is at least that; anything above it
 *         is a stray transfer the owner may sweep. The diamond owner has no
 *         path to a lock: it cannot shorten, take or reassign one.
 */
library LibFrLockVault {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.lockVault")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x4927caac857d8cdd587a0aaa7ecaa92f51608b8cc06b5d6b0cb7dcd4c9262400;

    bytes32 internal constant MODULE = "frontier.lockVault";

    /// @dev Under a day a lock is only a delay.
    uint64 internal constant MIN_LOCK_DURATION = 1 days;
    /// @dev Ten years: the longest anyone can lock, so a typo never locks forever.
    uint64 internal constant MAX_LOCK_DURATION_CAP = 3650 days;
    uint64 internal constant DEFAULT_MAX_LOCK_DURATION = 3650 days;
    /// @dev The per-lock fee in ledger ETH can never go above this; it starts at 0.
    uint256 internal constant MAX_LOCK_FEE = 0.02 ether;

    struct Lock {
        address owner;
        uint64 lockedAt;
        bool withdrawn;
        address pendingOwner;
        uint64 unlockAt;
        uint256 item;
        uint256 amount;
    }

    /// @custom:storage-location erc7201:send.frontier.lockVault
    struct Storage {
        bool initialized;
        uint64 maxLockDuration;
        uint256 lockFee;
        uint256 count; // lock ids issued, from 1
        mapping(uint256 => Lock) locks;
        mapping(address => uint256[]) byOwner; // active locks an account owns now
        mapping(uint256 => uint256) ownerIndex; // lock id => index in its owner's list
        mapping(uint256 => uint256[]) byItem; // append-only, withdrawn locks included
        mapping(uint256 => uint256) totalLocked; // item => Σ amount of its active locks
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

    /// @notice SEND, ETH, and every fungible kind but the currencies' kind 0
    ///         (LP shares, items, treasures). Unique ids (positions, heroes,
    ///         gear, drops) are not amounts and cannot be locked here.
    function lockable(uint256 item) internal pure returns (bool) {
        if (LibLedger.isUnique(item)) return false;
        if (LibLedger.kindOf(item) == LibLedger.KIND_FUNGIBLE) return LibLedger.isCurrency(item);
        return true;
    }

    function lock(uint256 id) internal view returns (Lock storage l) {
        if (id == 0 || id > s().count) revert LockVaultNoSuchLock(id);
        l = s().locks[id];
    }

    /// @notice A live lock owned by the caller, or a revert.
    function owned(uint256 id) internal view returns (Lock storage l) {
        l = lock(id);
        if (msg.sender != l.owner) revert LockVaultNotOwner(id, msg.sender);
        if (l.withdrawn) revert LockVaultAlreadyWithdrawn(id);
    }

    function addOwned(address owner, uint256 id) internal {
        Storage storage st = s();
        st.ownerIndex[id] = st.byOwner[owner].length;
        st.byOwner[owner].push(id);
    }

    function removeOwned(address owner, uint256 id) internal {
        Storage storage st = s();
        uint256[] storage ids = st.byOwner[owner];
        uint256 idx = st.ownerIndex[id];
        uint256 last = ids[ids.length - 1];
        ids[idx] = last;
        st.ownerIndex[last] = idx;
        ids.pop();
        delete st.ownerIndex[id];
    }

    function lockView(uint256 id) internal view returns (LockVaultLockView memory v) {
        Lock storage l = lock(id);
        v.id = id;
        v.owner = l.owner;
        v.pendingOwner = l.pendingOwner;
        v.item = l.item;
        v.amount = l.amount;
        v.lockedAt = l.lockedAt;
        v.unlockAt = l.unlockAt;
        v.withdrawn = l.withdrawn;
        v.matured = block.timestamp >= l.unlockAt;
        v.timeLeft = v.matured ? 0 : l.unlockAt - uint64(block.timestamp);
    }
}
