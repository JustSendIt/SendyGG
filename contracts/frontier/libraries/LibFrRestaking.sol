// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendSchedule} from "../../farms/libraries/LibSendSchedule.sol";
import {LibSendStaking, ITgStakingEvents} from "../../farms/libraries/LibSendStaking.sol";

// ---------------------------------------------------------------------------
// Errors of the restaking module (the Compounding Shrine).
// ---------------------------------------------------------------------------

/// @notice The restaking module has been initialised already.
error RestakingAlreadyInitialized();
/// @notice No live staking position has this id.
error RestakingNoPosition(uint256 positionId);
/// @notice Only the ledger holder of a position may hand it in.
error RestakingNotPositionOwner(uint256 positionId, address caller);
/// @notice The position's lock has ended: an ended lock earns nothing to compound.
error RestakingLockExpired(uint256 positionId);
/// @notice The staking module is in an emergency: positions only leave.
error RestakingStakingEmergency();
/// @notice `holder` already keeps the most positions one account may keep here.
error RestakingTooManyDeposits(address holder, uint256 max);
/// @notice The shrine does not hold this position.
error RestakingNotDeposited(uint256 positionId);
/// @notice Only the account that handed the position in may do this.
error RestakingNotHolder(uint256 positionId, address caller);
/// @notice The amount is zero.
error RestakingZeroAmount();
/// @notice The bonus rate may be at most `max` wei of ETH per second.
error RestakingRateTooHigh(uint256 rate, uint256 max);
/// @notice More lock ends passed since the last update than one transaction
///         processes: call `restakingCatchUp` (anyone may), then retry.
error RestakingCatchUpNeeded();
/// @notice The escrow holds nothing of `id` beyond what the shrine owes.
error RestakingNothingToSweep(uint256 id);
/// @notice address(0) is not a destination.
error RestakingZeroAddress();

/// @notice Why a harvest can or cannot compound right now (`RestakingProjection.blocker`).
enum RestakingBlocker {
    None, // compounding works now
    PayoutMode, // the holder chose to be paid out
    BelowMinimum, // banked SEND is under the staking module's 1,000 SEND top-up floor
    LockEnded, // a lock that ended cannot be topped up
    StakingPaused, // the staking module is paused (top-ups are entries)
    ShrinePaused, // this module is paused
    StakingEmergency, // the staking module declared an emergency
    CapReached // the per-position or total staking cap leaves no room
}

/// @notice Events of the restaking module.
interface IRestakingEvents {
    event RestakingDeposited(address indexed holder, uint256 indexed positionId, uint256 weight, uint256 lockEnd);
    event RestakingHarvested(
        address indexed holder, uint256 indexed positionId, uint256 harvested, uint256 compounded, uint256 paidOut
    );
    event RestakingCompounded(uint256 indexed positionId, uint256 amount, uint256 newAmount, uint256 boostBps);
    event RestakingPayoutSet(uint256 indexed positionId, bool payout);
    event RestakingWithdrawn(address indexed holder, uint256 indexed positionId, uint256 bankedPaid, uint256 bonusPaid);
    event RestakingBonusFunded(address indexed funder, uint256 amount);
    event RestakingBonusPaid(address indexed holder, uint256 indexed positionId, uint256 amount);
    /// @notice The bonus pot ran dry: `unpaid` wei of the rate was not emitted.
    event RestakingBonusShortfall(uint256 unpaid);
    event RestakingBonusRateSet(uint256 oldRate, uint256 newRate);
    event RestakingStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/// @notice Everything the game shows about one position held by the shrine.
struct RestakingDepositView {
    uint256 positionId;
    bool held; // the shrine holds it now
    address holder; // who handed it in and gets it back
    uint256 depositedAt;
    bool payout; // true = harvests are paid out, false = they compound
    uint256 amount; // SEND locked in the position
    uint256 boostBps; // the position's lock boost
    uint256 boosted; // amount x boost: its staking weight and veSEND
    uint256 lockEnd;
    bool autoMaxLock;
    uint256 weight; // its share of the bonus stream (its weight while the lock runs)
    uint256 pendingReward; // SEND the staking stream owes the position now
    uint256 banked; // harvested SEND waiting here to be compounded
    uint256 pendingBonus; // ETH bonus owed now
    uint256 harvested; // SEND harvested for it so far
    uint256 compounded; // SEND compounded into it so far
}

/// @notice What a harvest would do now.
struct RestakingProjection {
    uint256 pendingReward; // SEND a harvest collects from staking
    uint256 banked; // SEND already waiting
    uint256 compoundable; // what would go into the position (0 when blocked)
    RestakingBlocker blocker;
    uint256 amountNow;
    uint256 amountAfter;
    uint256 boostNow; // bps
    uint256 boostAfter; // bps after compounding (top-ups re-rate the whole position)
    uint256 boostedNow;
    uint256 boostedAfter;
    uint256 lockEndAfter; // auto-max-lock positions re-extend to 4 years
    uint256 pendingBonus; // ETH paid with the harvest
}

struct RestakingStats {
    uint256 deposits; // positions in the shrine now
    uint256 totalWeight; // bonus weight of running locks, now
    uint256 bonusRate; // wei of ETH per second
    uint256 bonusPot; // funded, not yet emitted (now)
    uint256 bonusReserved; // emitted, not yet paid (now)
    uint256 totalBonusFunded;
    uint256 totalBonusPaid;
    uint256 banked; // SEND waiting in the escrow for its positions
    uint256 totalHarvested;
    uint256 totalCompounded;
    uint256 totalPaidOut; // SEND harvested and paid to holders
    uint256 lastUpdate;
}

struct RestakingConfig {
    uint256 maxDepositsPerHolder;
    uint256 maxBonusRate;
    uint256 defaultBonusRate;
    uint256 minCompound; // the staking module's top-up floor
    uint256 maxAccrueSteps;
    address escrow;
}

/**
 * @title LibFrRestaking
 * @notice Storage and maths of the Compounding Shrine. Holders hand in a
 *         running veSEND position (a KIND_STAKE ledger id); the shrine keeps it
 *         in its own escrow, harvests the position's SEND from the staking
 *         stream and either tops the position up with it (compounding) or
 *         pays it to the holder. On top, positions here share an ETH bonus
 *         stream funded by anyone, weighted by each position's boosted amount
 *         for as long as its lock runs. The holder takes the position back at
 *         any time.
 * @dev    Acting inside the staking module. The staking facets act only for
 *         the position's ledger holder (`msg.sender`), and an external
 *         self-call reaches them as the diamond itself, so the shrine would
 *         have to park positions on the diamond's own ledger account: shared
 *         with every module that self-calls, voting for nobody, and capped at
 *         50 records. The shrine instead keeps positions in its own escrow and
 *         drives them through `LibSendStaking`'s internal functions on the
 *         staking module's storage, under the staking module's reentrancy
 *         lock, honouring its pause and emergency for top-ups exactly as
 *         `stakeIncreaseAmount` does, and its claim (with the auto-max-lock
 *         re-extension) exactly as `stakeClaim` does.
 *
 *         The bonus stream emits `bonusRate` per second over the weight really
 *         locked, out of a funded pot (an emission moves from `bonusPot` to
 *         `bonusReserved`, so nothing is promised twice), and a position's
 *         weight leaves at its lock end exactly (LibSendSchedule).
 */
library LibFrRestaking {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.restaking")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xb74e550b243e9762d14c209fb78588e8b446ed5c8846250f2ac6e232c3d4eb00;

    /// @dev Pause key, reentrancy lock and escrow name.
    bytes32 internal constant MODULE = "frontier.restaking";

    /// @dev Positions one account may keep in the shrine (bounds every loop over them).
    uint256 internal constant MAX_DEPOSITS_PER_HOLDER = 20;
    /// @dev 0.01 ETH per second (864 ETH a day) at most.
    uint256 internal constant MAX_BONUS_RATE = 0.01 ether;
    /// @dev 0.00001 ETH per second, about 0.864 ETH a day: a game-sized stream.
    uint256 internal constant DEFAULT_BONUS_RATE = 1e13;
    uint256 internal constant ACC_PRECISION = 1e18;
    /// @dev Lock ends one transaction's bonus accrual processes.
    uint256 internal constant MAX_ACCRUE_STEPS = 128;
    /// @dev Lock ends a read-only simulation walks before giving up.
    uint256 internal constant MAX_SIMULATE_STEPS = 1024;

    struct Deposit {
        address holder;
        uint64 depositedAt;
        bool payout;
        uint64 weightEnd; // the lock end the weight was scheduled to leave at
        uint256 weight; // bonus weight: the position's boosted amount while its lock runs
        uint256 accPaid; // bonus per weight already settled
        uint256 bonusOwed; // settled bonus not yet paid
        uint256 banked; // harvested SEND waiting to be compounded
        uint256 harvested;
        uint256 compounded;
    }

    /// @custom:storage-location erc7201:send.frontier.restaking
    struct Storage {
        bool initialized;
        // bonus stream (ETH)
        uint256 bonusRate;
        uint256 lastUpdate;
        uint256 acc; // ETH per weight, 1e18 precision
        uint256 totalWeight; // weight of the locks still running at lastUpdate
        uint256 bonusPot;
        uint256 bonusReserved;
        uint256 totalBonusFunded;
        uint256 totalBonusPaid;
        LibSendSchedule.Schedule ends;
        // SEND
        uint256 bankedTotal;
        uint256 totalHarvested;
        uint256 totalCompounded;
        uint256 totalPaidOut;
        // positions
        mapping(uint256 => Deposit) deposits;
        mapping(address => uint256[]) held;
        mapping(uint256 => uint256) heldSlot; // position id => index + 1 in held[holder]
        uint256[] all;
        mapping(uint256 => uint256) allSlot; // position id => index + 1 in all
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

    // ------------------------------------------------------------------
    // bonus stream
    // ------------------------------------------------------------------

    struct Walk {
        uint256 cursor;
        uint256 acc;
        uint256 total;
        uint256 pot;
        uint256 wanted;
        uint256 steps;
    }

    /// @notice Brings the bonus stream up to now, or reverts `RestakingCatchUpNeeded`.
    function accrueFull(Storage storage st) internal {
        if (!accrue(st, MAX_ACCRUE_STEPS)) revert RestakingCatchUpNeeded();
    }

    /// @notice Brings the bonus stream forward over at most `maxSteps` lock
    ///         ends: `bonusRate` per second over the weight locked in each
    ///         segment, capped to the pot, each lock's weight leaving at its end.
    /// @return done whether the stream reached now
    function accrue(Storage storage st, uint256 maxSteps) internal returns (bool done) {
        uint256 nowTs = block.timestamp;
        Walk memory w = Walk(st.lastUpdate, st.acc, st.totalWeight, st.bonusPot, 0, 0);
        if (nowTs <= w.cursor) return true;
        uint256 potBefore = w.pot;
        uint256 rate = st.bonusRate;
        done = true;
        while (true) {
            uint256 t = LibSendSchedule.next(st.ends, w.cursor, nowTs);
            if (t != 0 && w.steps == maxSteps) {
                done = false;
                break;
            }
            uint256 end = t == 0 ? nowTs : t;
            if (w.total != 0) w.wanted += (end - w.cursor) * rate;
            uint256 inc;
            (inc, w.pot) = _emit(rate, w.total, w.pot, end - w.cursor);
            w.acc += inc;
            w.cursor = end;
            if (t == 0) break;
            w.total -= st.ends.dropAt[t];
            st.ends.valueAt[t] = w.acc;
            LibSendSchedule.pop(st.ends, t);
            ++w.steps;
        }
        uint256 emitted = potBefore - w.pot;
        st.acc = w.acc;
        st.totalWeight = w.total;
        st.bonusPot = w.pot;
        st.bonusReserved += emitted;
        st.lastUpdate = w.cursor;
        if (w.wanted > emitted && w.pot == 0) emit IRestakingEvents.RestakingBonusShortfall(w.wanted - emitted);
    }

    /// @notice The stream as it would stand at `target` (≥ lastUpdate), without writing.
    function simulate(Storage storage st, uint256 target)
        internal
        view
        returns (uint256 acc, uint256 total, uint256 pot)
    {
        uint256 cursor = st.lastUpdate;
        acc = st.acc;
        total = st.totalWeight;
        pot = st.bonusPot;
        if (target <= cursor) return (acc, total, pot);
        uint256 rate = st.bonusRate;
        uint256 steps;
        while (true) {
            uint256 t = LibSendSchedule.next(st.ends, cursor, target);
            uint256 end = t == 0 ? target : t;
            uint256 inc;
            (inc, pot) = _emit(rate, total, pot, end - cursor);
            acc += inc;
            if (t == 0) break;
            if (++steps > MAX_SIMULATE_STEPS) revert RestakingCatchUpNeeded();
            total -= st.ends.dropAt[t];
            cursor = t;
        }
    }

    /// @dev One segment: `rate * dt` over `total`, capped to `pot`. Nothing
    ///      leaves the pot while nobody is locked or the share rounds to zero.
    function _emit(uint256 rate, uint256 total, uint256 pot, uint256 dt)
        private
        pure
        returns (uint256 inc, uint256 potLeft)
    {
        potLeft = pot;
        if (total == 0 || dt == 0) return (0, potLeft);
        uint256 r = dt * rate;
        if (r > potLeft) r = potLeft;
        inc = (r * ACC_PRECISION) / total;
        if (inc == 0) return (0, potLeft);
        potLeft -= r;
    }

    /// @notice Moves a deposit's earned bonus into `bonusOwed` (after `accrue`).
    ///         A weight whose lock ended is settled at the value it stopped at
    ///         and dropped.
    function settleBonus(Storage storage st, Deposit storage d) internal {
        uint256 w = d.weight;
        if (w != 0) {
            uint256 end = d.weightEnd;
            bool ended = end <= st.lastUpdate;
            uint256 r = ended ? st.ends.valueAt[end] : st.acc;
            if (r > d.accPaid) d.bonusOwed += (w * (r - d.accPaid)) / ACC_PRECISION;
            if (ended) {
                d.weight = 0;
                d.weightEnd = 0;
            }
        }
        d.accPaid = st.acc;
    }

    /// @notice Bonus a deposit has earned as of now, without writing.
    function pendingBonus(Storage storage st, Deposit storage d) internal view returns (uint256 owed) {
        owed = d.bonusOwed;
        uint256 w = d.weight;
        if (w == 0) return owed;
        uint256 end = d.weightEnd;
        uint256 r;
        if (end <= st.lastUpdate) {
            r = st.ends.valueAt[end];
        } else {
            (r,,) = simulate(st, end < block.timestamp ? end : block.timestamp);
        }
        if (r > d.accPaid) owed += (w * (r - d.accPaid)) / ACC_PRECISION;
    }

    /// @notice Re-weights a settled deposit: takes its old weight out of the
    ///         running total and the schedule, puts `weight` in until `end`.
    function setWeight(Storage storage st, Deposit storage d, uint256 weight, uint256 end) internal {
        uint256 old = d.weight;
        if (old != 0) {
            // settled after accrue, so a weight still held is still scheduled
            st.totalWeight -= old;
            LibSendSchedule.remove(st.ends, d.weightEnd, old);
        }
        if (weight != 0 && end > block.timestamp) {
            st.totalWeight += weight;
            LibSendSchedule.add(st.ends, end, weight);
            d.weight = weight;
            d.weightEnd = uint64(end);
        } else {
            d.weight = 0;
            d.weightEnd = 0;
        }
        d.accPaid = st.acc;
    }

    /// @notice Pays a deposit's settled bonus to `to` (never more than was emitted).
    function payBonus(Storage storage st, uint256 positionId, Deposit storage d, address to)
        internal
        returns (uint256 paid)
    {
        paid = d.bonusOwed;
        if (paid == 0) return 0;
        uint256 reserved = st.bonusReserved;
        if (paid > reserved) paid = reserved; // rounding guard
        d.bonusOwed = 0;
        if (paid == 0) return 0;
        st.bonusReserved = reserved - paid;
        st.totalBonusPaid += paid;
        LibLedger.move(escrow(), to, LibLedger.ETH, paid);
        emit IRestakingEvents.RestakingBonusPaid(to, positionId, paid);
    }

    // ------------------------------------------------------------------
    // the staking side (run under the staking module's lock)
    // ------------------------------------------------------------------

    /// @notice A live staking position, or a revert.
    function livePosition(uint256 positionId) internal view returns (LibSendStaking.Position storage p) {
        p = LibSendStaking.s().positions[positionId];
        if (p.amount == 0) revert RestakingNoPosition(positionId);
    }

    function heroBonus(LibSendStaking.Position storage p) internal view returns (uint256) {
        return p.heroId != 0 ? LibSendStaking.HERO_BONUS_BPS : 0;
    }

    /// @notice The position's claim, as `stakeClaim` makes it, paid to the
    ///         shrine's escrow: settles its reward and, with auto-max-lock,
    ///         re-extends the lock to 4 years (restoring 4.0x once it had run out).
    function claim(LibSendStaking.Storage storage ss, uint256 positionId, LibSendStaking.Position storage p)
        internal
        returns (uint256 claimed)
    {
        claimed = LibSendStaking.settle(ss, positionId, p, escrow());
        if (p.autoMaxLock) {
            p.lockDuration = uint32(LibSendStaking.MAX_LOCK_DURATION);
            uint256 boost = p.lockEnd <= block.timestamp ? LibSendStaking.MAX_BOOST_BPS + heroBonus(p) : p.boostBps;
            LibSendStaking.setWeight(ss, p, boost, block.timestamp + LibSendStaking.MAX_LOCK_DURATION);
        }
    }

    /// @notice How much of `banked` a top-up could take now, and what stops it.
    function compoundable(LibSendStaking.Storage storage ss, LibSendStaking.Position storage p, uint256 banked)
        internal
        view
        returns (uint256 amount, RestakingBlocker blocker)
    {
        if (ss.emergency) return (0, RestakingBlocker.StakingEmergency);
        if (LibGuard.s().paused[LibSendStaking.MODULE]) return (0, RestakingBlocker.StakingPaused);
        if (LibGuard.s().paused[MODULE]) return (0, RestakingBlocker.ShrinePaused);
        if (p.lockEnd <= block.timestamp && !p.autoMaxLock) return (0, RestakingBlocker.LockEnded);
        uint256 perPosition = ss.maxStakePerPosition > p.amount ? ss.maxStakePerPosition - p.amount : 0;
        uint256 total = ss.maxTotalStaked > ss.totalStaked ? ss.maxTotalStaked - ss.totalStaked : 0;
        uint256 room = perPosition < total ? perPosition : total;
        amount = banked < room ? banked : room;
        if (amount < LibSendStaking.MIN_STAKE) {
            return (0, banked < LibSendStaking.MIN_STAKE ? RestakingBlocker.BelowMinimum : RestakingBlocker.CapReached);
        }
    }

    /// @notice The boost and lock end a top-up would leave the position with
    ///         (the whole position is re-rated, as `stakeIncreaseAmount` does).
    function boostAfterTopUp(LibSendStaking.Position storage p) internal view returns (uint256 boost, uint256 end) {
        end = p.lockEnd;
        if (p.autoMaxLock) end = block.timestamp + LibSendStaking.MAX_LOCK_DURATION;
        if (end <= block.timestamp) return (p.boostBps, end);
        uint256 remaining = LibSendStaking.calculateBoost(end - block.timestamp) + heroBonus(p);
        uint256 cached = p.boostBps;
        boost = remaining < cached ? remaining : cached;
    }

    /// @notice Tops the (settled) position up with `amount` of the shrine's
    ///         SEND, as `stakeIncreaseAmount` does for a holder.
    function topUp(LibSendStaking.Storage storage ss, uint256 positionId, LibSendStaking.Position storage p, uint256 amount)
        internal
    {
        (uint256 boost, uint256 end) = boostAfterTopUp(p);
        uint256 newAmount = uint256(p.amount) + amount;
        ss.totalStaked += amount;
        p.amount = uint128(newAmount);
        if (p.autoMaxLock) p.lockDuration = uint32(LibSendStaking.MAX_LOCK_DURATION);
        LibSendStaking.setWeight(ss, p, boost, end);
        LibLedger.move(escrow(), LibSendStaking.escrow(), LibLedger.SEND, amount);
        emit ITgStakingEvents.StakeAmountIncreased(positionId, amount, newAmount, p.boostBps);
        emit IRestakingEvents.RestakingCompounded(positionId, amount, newAmount, p.boostBps);
    }

    // ------------------------------------------------------------------
    // the shrine's records
    // ------------------------------------------------------------------

    function record(Storage storage st, uint256 positionId, address holder) internal {
        uint256[] storage list = st.held[holder];
        if (list.length >= MAX_DEPOSITS_PER_HOLDER) revert RestakingTooManyDeposits(holder, MAX_DEPOSITS_PER_HOLDER);
        list.push(positionId);
        st.heldSlot[positionId] = list.length;
        st.all.push(positionId);
        st.allSlot[positionId] = st.all.length;
    }

    function forget(Storage storage st, uint256 positionId, address holder) internal {
        _drop(st.held[holder], st.heldSlot, positionId);
        _drop(st.all, st.allSlot, positionId);
        delete st.deposits[positionId];
    }

    function _drop(uint256[] storage list, mapping(uint256 => uint256) storage slots, uint256 id) private {
        uint256 slot = slots[id];
        uint256 last = list[list.length - 1];
        list[slot - 1] = last;
        slots[last] = slot;
        list.pop();
        delete slots[id];
    }

    /// @notice A deposit the caller handed in, or a revert.
    function mine(Storage storage st, uint256 positionId) internal view returns (Deposit storage d) {
        d = st.deposits[positionId];
        if (d.holder == address(0)) revert RestakingNotDeposited(positionId);
        if (d.holder != msg.sender) revert RestakingNotHolder(positionId, msg.sender);
    }

    /// @notice `holder`'s veSEND held in the shrine: the weight of its running
    ///         locks handed in before this second, and the earliest of their
    ///         lock ends (when that number first drops).
    function powerOf(Storage storage st, address holder) internal view returns (uint256 power, uint256 until) {
        uint256[] storage list = st.held[holder];
        uint256 nowTs = block.timestamp;
        for (uint256 i; i < list.length; ++i) {
            Deposit storage d = st.deposits[list[i]];
            uint256 end = d.weightEnd;
            if (d.weight == 0 || end <= nowTs || d.depositedAt >= nowTs) continue;
            power += d.weight;
            if (until == 0 || end < until) until = end;
        }
    }
}
