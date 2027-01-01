// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibWardrobe} from "./LibWardrobe.sol";

error PresentsAlreadyInitialized();
error PresentsBadHunt();
error PresentsNoHunt();
error PresentsBadDay(uint256 day, uint256 dayCount);
error PresentsNotYet(uint256 day, uint256 opensAt);
error PresentsOver(uint256 endedAt);
error PresentsAlreadyOpened(uint256 account, uint256 day);
error PresentsNotInPool(uint256 typeId);
error PresentsNoAccount(uint256 account);

/// @notice The hunt running now (or the last one) as the game reads it.
struct PresentsHuntView {
    uint256 hunt; // 0 before the first
    uint64 start; // day 1's present appears at this UTC second
    uint8 dayCount; // a present a day for this many days
    uint256 day; // the day it is now: 0 before the start, dayCount + 1 once the last is over
    uint256[] pool; // the wardrobe types a present may hold
    uint32 opened; // presents opened in this hunt, by everyone
    uint32 openers; // Send IDs that opened at least one
}

interface IPresentsEvents {
    event PresentsHuntSet(uint256 indexed hunt, uint64 start, uint8 dayCount, uint256[] pool);
    event PresentsPoolSet(uint256 indexed hunt, uint256[] pool);
    event PresentOpened(uint256 indexed account, uint256 indexed hunt, uint256 indexed day, uint256 typeId, address to);
}

/**
 * @title LibPresents
 * @notice Sendy's Present Hunt (contracts/sendlings/PRESENTS.md): a present a day hidden somewhere in the 3D world for
 *         a set run of days (the first, December 2026: 1 to 25). The game server sees who walks up to one and, as the
 *         operator, opens it for their Send ID: one wardrobe copy of a type from the hunt's pool, minted where Season
 *         Hall's pieces land (the Send ID's first linked wallet, else its vault). Each Send ID opens each day's
 *         present once; a day's present stays to be found until the hunt ends: when its last day does, but for the
 *         Christmas hunt of 2026, whose presents stay until the year does, and the New Year's hunt of 2027 (14 days
 *         from the year's first), whose stay until January does (`endsAt`). A hunt set ahead of time waits its turn:
 *         the one before it runs on until the new one starts (`current`).
 * @dev    The copies are the wardrobe's own (`LibWardrobe.mint`, within each type's supply cap, refused while the
 *         wardrobe is paused). Where the presents stand and which piece a present holds are the game server's;
 *         the chain holds when each day opens, which types may come out and who opened which day.
 */
library LibPresents {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.presents")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x84c5763011edccccddf37911f96afa2406709b4aab89f0dc4825a8043eda1300;

    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "sendlings.presents";

    uint256 internal constant MAX_DAYS = 31;
    uint256 internal constant MAX_POOL = 32;

    /// @dev The 2026 hunt (the one that starts on 2026-12-01T00:00:00Z) stays open past its 25th day, until the end of
    ///      31 December in New York (2027-01-01T05:00:00Z): the owner, 2026-12-25. Its days, pool and what each Send ID
    ///      opened are as they were; a hunt with any other start ends with its last day.
    uint64 internal constant SENDMAS_2026_START = 1_796_083_200;
    uint64 internal constant SENDMAS_2026_END = 1_798_779_600;

    /// @dev The New Year's hunt of 2027 (the one that starts as 2027 does in New York, 2027-01-01T05:00:00Z, the moment
    ///      the 2026 hunt ends): 14 days, a piece of the New Year's outfit each, all there to be found until the end of
    ///      31 January in New York (2027-02-01T05:00:00Z): the owner, 2026-12-31.
    uint64 internal constant NEW_YEAR_2027_START = 1_798_779_600;
    uint64 internal constant NEW_YEAR_2027_END = 1_801_458_000;

    struct Hunt {
        uint64 start;
        uint8 dayCount;
        uint32 opened;
        uint32 openers;
        uint256[] pool;
        mapping(uint256 => bool) inPool;
        mapping(uint256 => uint32) openedBy; // account => a bit per day (bit 0: day 1)
        mapping(uint256 => mapping(uint256 => uint256)) got; // account => day => the type it held
    }

    struct Storage {
        bool initialized;
        uint256 hunts; // the current hunt's number (0: none yet)
        mapping(uint256 => Hunt) hunt;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The hunt running now: the newest that has started. One set ahead of time doesn't cut the one before it
    ///         short; before the very first starts, that one is the hunt (its day is 0). Reverts when there is none.
    function current() internal view returns (Hunt storage h, uint256 id) {
        id = currentId();
        if (id == 0) revert PresentsNoHunt();
        h = s().hunt[id];
    }

    /// @notice The number of the hunt running now (0: none was ever set).
    function currentId() internal view returns (uint256 id) {
        Storage storage st = s();
        id = st.hunts;
        while (id > 1 && block.timestamp < st.hunt[id].start) --id;
    }

    /// @notice A new hunt: day 1 opens at `start`, a present a day for `dayCount` days (1 to MAX_DAYS), holding
    ///         types of `pool` (1 to MAX_POOL wardrobe types, none twice). It takes over at its start: the hunt running
    ///         now goes on until then. What Send IDs opened in an earlier hunt stays theirs and is not carried into
    ///         this one.
    function newHunt(uint64 start, uint8 dayCount, uint256[] calldata pool) internal returns (uint256 id) {
        if (start == 0 || dayCount == 0 || dayCount > MAX_DAYS) revert PresentsBadHunt();
        Storage storage st = s();
        id = ++st.hunts;
        Hunt storage h = st.hunt[id];
        h.start = start;
        h.dayCount = dayCount;
        setPool(h, pool);
        emit IPresentsEvents.PresentsHuntSet(id, start, dayCount, pool);
    }

    /// @notice Replaces a hunt's pool (a type sold out, a piece added): what was opened keeps what it held.
    function setPool(Hunt storage h, uint256[] calldata pool) internal {
        uint256 n = pool.length;
        if (n == 0 || n > MAX_POOL) revert PresentsBadHunt();
        for (uint256 i; i < h.pool.length; ++i) delete h.inPool[h.pool[i]];
        delete h.pool;
        for (uint256 i; i < n; ++i) {
            uint256 t = pool[i];
            LibWardrobe.typeOf(t); // (an unknown type is refused by the wardrobe)
            if (h.inPool[t]) revert PresentsBadHunt();
            h.inPool[t] = true;
            h.pool.push(t);
        }
    }

    /// @notice When hunt `h` ends: no present opens from this UTC second on.
    function endsAt(Hunt storage h) internal view returns (uint256) {
        if (h.start == SENDMAS_2026_START) return SENDMAS_2026_END;
        if (h.start == NEW_YEAR_2027_START) return NEW_YEAR_2027_END;
        return uint256(h.start) + uint256(h.dayCount) * 1 days;
    }

    /// @notice The day it is in hunt `h` at `t`: 0 before it starts, dayCount + 1 once its last day is over (its
    ///         presents may still be there: `endsAt`).
    function dayAt(Hunt storage h, uint256 t) internal view returns (uint256) {
        if (t < h.start) return 0;
        uint256 d = (t - h.start) / 1 days + 1;
        return d > h.dayCount ? uint256(h.dayCount) + 1 : d;
    }

    /// @notice Where a present for `account` lands: its first linked wallet, else its vault (Season Hall's, the
    ///         wardrobe's: a walletless Send ID dresses from it and withdraws to a wallet it links later).
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : LibWardrobe.vaultOf(account);
    }
}
