// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";
import {
    LibSendStaking,
    ITgStakingEvents,
    StakeZeroAmount,
    StakeTooSmall,
    StakeLockTooShort,
    StakeLockTooLong,
    StakeTooManyPositions,
    StakePositionCapExceeded,
    StakeTotalCapExceeded,
    StakeNotPositionOwner,
    StakeNoPosition,
    StakeLockExpired,
    StakeLockNotExtended,
    StakeZeroHero,
    StakeNotHeroOwner,
    StakeHeroBusy,
    StakeEmergencyActive
} from "./libraries/LibSendStaking.sol";

/**
 * @title StakingFacet
 * @notice veSEND staking (the original `Staking`, ported): lock SEND for 7 days to
 *         4 years and get a position, a KIND_STAKE ledger id you can hold or
 *         sell. Its boost runs from 0.4x to 4.0x by lock length, +0.5x while a
 *         Kingdoms hero is deposited with it; the boosted amount earns the
 *         SEND stream and is your voting power until the lock ends.
 * @dev    Opening, topping up, extending and auto-max-locking are entries:
 *         blocked while the module is paused and after an emergency is
 *         declared. Claims and syncs always work; exits are in
 *         StakingExitFacet.
 *
 *         Whoever holds the position on the ledger (`LibLedger.ownerOf`, read
 *         at call time) controls it, and its unclaimed reward goes with it
 *         when it is transferred.
 */
contract StakingFacet is Guarded {
    bytes32 private constant MODULE = LibSendStaking.MODULE;

    /// @notice Locks `amount` SEND for `duration` seconds in a new position.
    /// @dev Ported from the original `Staking` (stake).
    /// @return positionId the new position (its ledger id is `stakeLedgerId(positionId)`)
    function stakeLock(uint256 amount, uint256 duration)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 positionId)
    {
        positionId = _open(amount, duration, 0);
    }

    /// @notice As `stakeLock`, depositing Kingdoms hero `heroId` for +0.5x.
    ///         The hero stays in the module's escrow and goes to whoever
    ///         closes the position. It must be idle.
    /// @dev Ported from the original `Staking` (stakeWithBoost); the
    ///      NFT-boost vault becomes the module's ledger escrow.
    function stakeLockWithHero(uint256 amount, uint256 duration, uint256 heroId)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 positionId)
    {
        if (heroId == 0) revert StakeZeroHero();
        positionId = _open(amount, duration, heroId);
    }

    /// @notice Adds `amount` SEND to a running position. Claims first.
    /// @notice The WHOLE position is re-rated to the smaller of its current
    ///         boost and the boost the time left would earn (the original `Staking`
    ///         semantics): extend the lock first to keep a high boost.
    /// @dev Ported from the original `Staking`.
    function stakeIncreaseAmount(uint256 positionId, uint256 amount)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.emergency) revert StakeEmergencyActive();
        LibSendStaking.Position storage p = _owned(st, positionId);
        if (amount == 0) revert StakeZeroAmount();
        if (amount < LibSendStaking.MIN_STAKE) revert StakeTooSmall(amount, LibSendStaking.MIN_STAKE);
        if (p.lockEnd <= block.timestamp) revert StakeLockExpired(positionId);
        uint256 newAmount = uint256(p.amount) + amount;
        if (newAmount > st.maxStakePerPosition) revert StakePositionCapExceeded(newAmount, st.maxStakePerPosition);
        if (st.totalStaked + amount > st.maxTotalStaked) {
            revert StakeTotalCapExceeded(st.totalStaked + amount, st.maxTotalStaked);
        }
        _begin(st, positionId);
        LibSendStaking.settle(st, positionId, p, msg.sender);

        st.totalStaked += amount;
        p.amount = uint128(newAmount);
        uint256 end = p.lockEnd;
        if (p.autoMaxLock) {
            end = block.timestamp + LibSendStaking.MAX_LOCK_DURATION;
            p.lockDuration = uint32(LibSendStaking.MAX_LOCK_DURATION);
        }
        uint256 remainingBoost = LibSendStaking.calculateBoost(end - block.timestamp) + _heroBonus(p);
        uint256 cached = p.boostBps;
        LibSendStaking.setWeight(st, p, remainingBoost < cached ? remainingBoost : cached, end);

        LibLedger.move(msg.sender, LibSendStaking.escrow(), LibLedger.SEND, amount);
        LibSendStaking.checkpoint(st, msg.sender);
        emit ITgStakingEvents.StakeAmountIncreased(positionId, amount, newAmount, p.boostBps);
    }

    /// @notice Restarts a running lock at `newDuration` from now (it must end
    ///         later than it does) and re-rates the boost from that duration.
    /// @dev Ported from the original `Staking`.
    function stakeExtendLock(uint256 positionId, uint256 newDuration)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
    {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.emergency) revert StakeEmergencyActive();
        LibSendStaking.Position storage p = _owned(st, positionId);
        uint256 newEnd = block.timestamp + newDuration;
        if (newEnd <= p.lockEnd) revert StakeLockNotExtended(newEnd, p.lockEnd);
        if (newDuration > LibSendStaking.MAX_LOCK_DURATION) revert StakeLockTooLong(newDuration);
        if (p.lockEnd <= block.timestamp) revert StakeLockExpired(positionId);
        _begin(st, positionId);
        LibSendStaking.settle(st, positionId, p, msg.sender);

        p.lockDuration = uint32(newDuration);
        LibSendStaking.setWeight(st, p, LibSendStaking.calculateBoost(newDuration) + _heroBonus(p), newEnd);
        LibSendStaking.checkpoint(st, msg.sender);
        emit ITgStakingEvents.StakeLockExtended(positionId, newDuration, newEnd, p.boostBps);
        LibSendPower.earn(msg.sender, LibSendPower.STAKING_EXTEND, 0); // SEND committed for longer
    }

    /// @notice Turns auto-max-lock on or off. On: claims, sets the lock to 4
    ///         years from now at 4.0x, and every claim re-extends it to 4
    ///         years. Off: stops the re-extension only.
    /// @notice ENABLING COMMITS THE PRINCIPAL FOR FOUR YEARS. Turning it off
    ///         never shortens the lock (the original `Staking` semantics).
    /// @dev Ported from the original `Staking`.
    function stakeToggleAutoMaxLock(uint256 positionId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.Position storage p = _owned(st, positionId);
        bool wasOn = p.autoMaxLock;
        if (!wasOn) {
            if (st.emergency) revert StakeEmergencyActive();
            if (p.lockEnd <= block.timestamp) revert StakeLockExpired(positionId);
        }
        p.autoMaxLock = !wasOn;
        if (!wasOn) {
            _begin(st, positionId);
            LibSendStaking.settle(st, positionId, p, msg.sender);
            p.lockDuration = uint32(LibSendStaking.MAX_LOCK_DURATION);
            LibSendStaking.setWeight(
                st, p, LibSendStaking.MAX_BOOST_BPS + _heroBonus(p), block.timestamp + LibSendStaking.MAX_LOCK_DURATION
            );
            LibSendStaking.checkpoint(st, msg.sender);
        }
        emit ITgStakingEvents.StakeAutoMaxLockToggled(positionId, !wasOn);
    }

    /// @notice Pays the position's reward to its holder. With auto-max-lock,
    ///         also re-extends the lock to 4 years (and restores 4.0x if it
    ///         had run out). Works while paused and in an emergency.
    /// @dev Ported from the original `Staking` (getReward).
    function stakeClaim(uint256 positionId) external nonReentrant(MODULE) returns (uint256 claimed) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.Position storage p = _owned(st, positionId);
        _begin(st, positionId);
        claimed = LibSendStaking.settle(st, positionId, p, msg.sender);
        if (p.autoMaxLock) {
            p.lockDuration = uint32(LibSendStaking.MAX_LOCK_DURATION);
            uint256 boost = p.lockEnd <= block.timestamp ? LibSendStaking.MAX_BOOST_BPS + _heroBonus(p) : p.boostBps;
            LibSendStaking.setWeight(st, p, boost, block.timestamp + LibSendStaking.MAX_LOCK_DURATION);
            LibSendStaking.checkpoint(st, msg.sender);
        }
    }

    /// @notice Brings a position's voting record up to date after a plain
    ///         ledger transfer. Anyone may drop the old holder's stale record;
    ///         only the holder can adopt the position into its own (any
    ///         staking action on the position by the holder does it too).
    /// @return changed whether a record was dropped or written
    function stakeSync(uint256 positionId) external nonReentrant(MODULE) returns (bool changed) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.positions[positionId].amount == 0) revert StakeNoPosition(positionId);
        changed = LibSendStaking.release(st, positionId) != address(0);
        if (LibLedger.ownerOf(LibSendStaking.ledgerId(positionId)) == msg.sender) {
            if (st.positions[positionId].holder != msg.sender) {
                if (!LibSendStaking.adopt(st, positionId, msg.sender)) revert StakeTooManyPositions(msg.sender);
                changed = true;
            }
        }
    }

    /// @notice Processes up to `maxSteps` lock ends of a long backlog, so the
    ///         next transaction fits in a block (`StakeCatchUpNeeded`).
    ///         Anyone may call it; correctness never depends on it.
    /// @return done whether the stream has reached now
    function stakeCatchUp(uint256 maxSteps) external nonReentrant(MODULE) returns (bool done) {
        done = LibSendStaking.accrue(LibSendStaking.s(), maxSteps);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _open(uint256 amount, uint256 duration, uint256 heroId) private returns (uint256 id) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.emergency) revert StakeEmergencyActive();
        if (amount == 0) revert StakeZeroAmount();
        if (amount < LibSendStaking.MIN_STAKE) revert StakeTooSmall(amount, LibSendStaking.MIN_STAKE);
        if (duration < LibSendStaking.MIN_LOCK_DURATION) revert StakeLockTooShort(duration);
        if (duration > LibSendStaking.MAX_LOCK_DURATION) revert StakeLockTooLong(duration);
        if (amount > st.maxStakePerPosition) revert StakePositionCapExceeded(amount, st.maxStakePerPosition);
        if (st.totalStaked + amount > st.maxTotalStaked) {
            revert StakeTotalCapExceeded(st.totalStaked + amount, st.maxTotalStaked);
        }
        LibSendStaking.accrueFull(st);
        LibSendStaking.repair(st, msg.sender);

        uint256 boost = LibSendStaking.calculateBoost(duration);
        if (heroId != 0) {
            _takeHero(heroId);
            boost += LibSendStaking.HERO_BONUS_BPS;
        }
        id = ++st.positionCount;
        LibSendStaking.Position storage p = st.positions[id];
        p.amount = uint128(amount);
        p.lockDuration = uint32(duration);
        p.stakeTimestamp = uint64(block.timestamp);
        p.heroId = uint96(heroId);
        if (!LibSendStaking.attach(st, id, msg.sender)) revert StakeTooManyPositions(msg.sender);
        st.totalStaked += amount;
        LibSendStaking.setWeight(st, p, boost, block.timestamp + duration);

        LibLedger.move(msg.sender, LibSendStaking.escrow(), LibLedger.SEND, amount);
        LibLedger.mint(msg.sender, LibSendStaking.ledgerId(id), 1);
        LibSendStaking.checkpoint(st, msg.sender);
        emit ITgStakingEvents.StakeLocked(msg.sender, id, amount, duration, boost, heroId);
        // at least 1,000 SEND for at least 7 days (leaving early costs a penalty): once per position
        LibSendPower.earn(msg.sender, LibSendPower.STAKING_LOCK, LibSendPower.ref1(id));
    }

    /// @dev Moves an idle hero the caller holds into the escrow.
    function _takeHero(uint256 heroId) private {
        if (heroId > type(uint96).max) revert StakeNotHeroOwner(heroId, msg.sender);
        uint256 lid = LibKdHero.ledgerId(heroId);
        if (LibLedger.ownerOf(lid) != msg.sender) revert StakeNotHeroOwner(heroId, msg.sender);
        uint256 status = LibKdHero.s().heroes[heroId].status;
        if (status != LibKdHero.IDLE) revert StakeHeroBusy(heroId, status);
        LibLedger.move(msg.sender, LibSendStaking.escrow(), lid, 1);
    }

    /// @dev Stream up to now, the caller's stale records dropped, and this
    ///      position recorded under the caller (if it has room).
    function _begin(LibSendStaking.Storage storage st, uint256 positionId) private {
        LibSendStaking.accrueFull(st);
        LibSendStaking.repair(st, msg.sender);
        LibSendStaking.adopt(st, positionId, msg.sender);
    }

    function _owned(LibSendStaking.Storage storage st, uint256 positionId)
        private
        view
        returns (LibSendStaking.Position storage p)
    {
        p = st.positions[positionId];
        if (p.amount == 0) revert StakeNoPosition(positionId);
        if (LibLedger.ownerOf(LibSendStaking.ledgerId(positionId)) != msg.sender) {
            revert StakeNotPositionOwner(positionId, msg.sender);
        }
    }

    function _heroBonus(LibSendStaking.Position storage p) private view returns (uint256) {
        return p.heroId != 0 ? LibSendStaking.HERO_BONUS_BPS : 0;
    }
}
