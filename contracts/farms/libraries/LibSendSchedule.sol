// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @title LibSendSchedule
 * @notice An ordered schedule of future weight drops, so a reward stream can
 *         let weight leave at the exact second it stops qualifying (a lock
 *         ending, a farm boost lapsing) without anybody poking it.
 * @dev    The fix for the original "expired locks keep their boost until someone
 *         kicks them" (the original `Staking`;
 *         the original `LPFarming`). A module schedules `add(t, w)` when
 *         weight `w` will stop earning at time `t`, and its accrual walks the
 *         schedule in time order with `next`, emitting each segment over the
 *         weight that was really there, then dropping `dropAt[t]`, storing the
 *         accumulator in `valueAt[t]` (so positions that ended at `t` settle
 *         later at the value they really stopped at) and calling `pop(t)`.
 *
 *         Times are kept in a five-level 256-ary bitmap over 40-bit
 *         timestamps: level 0 has one bit per second, and each higher level
 *         one bit per non-empty word of the level below. `next` and every
 *         update touch at most five words per level climbed, so a walk costs
 *         O(1) storage reads per scheduled time it passes, however the times
 *         are spread. A time is listed exactly while weight is scheduled on
 *         it: adding to a listed time does not list it twice, and removing
 *         its last weight (a lock extended away) unlists it, so the only
 *         times a walk visits are real drops.
 *
 *         It holds no storage of its own: the struct lives inside the
 *         module's namespaced storage (LibSendStaking, LibSendFarm).
 */
library LibSendSchedule {
    uint256 private constant LEVELS = 5;

    struct Schedule {
        mapping(uint256 => mapping(uint256 => uint256)) bits; // level => word key => bitmap
        mapping(uint256 => uint256) dropAt; // time => weight that stops earning at that time
        mapping(uint256 => uint256) valueAt; // time => accumulator value when the drop was processed
    }

    /// @notice Weight `w` stops earning at `t` (in the future).
    function add(Schedule storage sc, uint256 t, uint256 w) internal {
        if (w == 0) return;
        uint256 d = sc.dropAt[t];
        if (d == 0) _set(sc, t);
        sc.dropAt[t] = d + w;
    }

    /// @notice Takes back weight scheduled earlier with `add` (still in the future).
    function remove(Schedule storage sc, uint256 t, uint256 w) internal {
        if (w == 0) return;
        uint256 d = sc.dropAt[t] - w;
        sc.dropAt[t] = d;
        if (d == 0) _clear(sc, t);
    }

    /// @notice Unlists a time the walk has processed.
    function pop(Schedule storage sc, uint256 t) internal {
        delete sc.dropAt[t];
        _clear(sc, t);
    }

    /// @notice The smallest listed time in `(afterTs, untilTs]`, or 0 when there is none.
    function next(Schedule storage sc, uint256 afterTs, uint256 untilTs) internal view returns (uint256) {
        if (untilTs <= afterTs) return 0;
        uint256 t = afterTs + 1;
        for (uint256 level; level < LEVELS; ++level) {
            uint256 shift = 8 * level;
            uint256 key = t >> (shift + 8);
            uint256 bit = (t >> shift) & 255;
            uint256 word = sc.bits[level][key] >> bit;
            if (word != 0) {
                uint256 idx = (key << 8) | (bit + lowestBit(word));
                for (uint256 l = level; l > 0; --l) {
                    idx = (idx << 8) | lowestBit(sc.bits[l - 1][idx]);
                }
                return idx <= untilTs ? idx : 0;
            }
            t = (key + 1) << (shift + 8);
            if (t > untilTs) return 0;
        }
        return 0;
    }

    function _set(Schedule storage sc, uint256 t) private {
        for (uint256 level; level < LEVELS; ++level) {
            uint256 shift = 8 * level;
            uint256 key = t >> (shift + 8);
            uint256 w = sc.bits[level][key];
            sc.bits[level][key] = w | (uint256(1) << ((t >> shift) & 255));
            if (w != 0) return;
        }
    }

    function _clear(Schedule storage sc, uint256 t) private {
        for (uint256 level; level < LEVELS; ++level) {
            uint256 shift = 8 * level;
            uint256 key = t >> (shift + 8);
            uint256 w = sc.bits[level][key] & ~(uint256(1) << ((t >> shift) & 255));
            sc.bits[level][key] = w;
            if (w != 0) return;
        }
    }

    /// @dev Index of the lowest set bit of a non-zero word.
    function lowestBit(uint256 x) internal pure returns (uint256 r) {
        if (x & type(uint128).max == 0) {
            r += 128;
            x >>= 128;
        }
        if (x & type(uint64).max == 0) {
            r += 64;
            x >>= 64;
        }
        if (x & type(uint32).max == 0) {
            r += 32;
            x >>= 32;
        }
        if (x & type(uint16).max == 0) {
            r += 16;
            x >>= 16;
        }
        if (x & type(uint8).max == 0) {
            r += 8;
            x >>= 8;
        }
        if (x & 0xf == 0) {
            r += 4;
            x >>= 4;
        }
        if (x & 0x3 == 0) {
            r += 2;
            x >>= 2;
        }
        if (x & 0x1 == 0) r += 1;
    }
}
