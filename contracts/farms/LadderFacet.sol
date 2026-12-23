// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendLadder,
    ILadderEvents,
    LadderExitRule,
    LadderZeroAddress,
    LadderLockTooShort,
    LadderLockTooLong,
    LadderTooManyPositions,
    LadderStakeBelowMinimum,
    LadderStillLocked,
    LadderUseWithdraw,
    LadderNotDistributor,
    LadderRewardTooHigh,
    LadderZeroAmount,
    LadderNothingToSweep
} from "./libraries/LibSendLadder.sol";

/**
 * @title LadderFacet
 * @notice Lighthouse lock-ladder pools for SEND: stake SEND, earn SEND.
 *         Lock 7 days to 4 years for 0.4x to 4.0x reward weight; the
 *         pool's distributor starts 60-day reward periods backed by a funded
 *         pot; leaving early costs a penalty that stays in the pot as rewards
 *         for everyone else.
 * @dev    Ported from the original `LighthouseLadder`. Every pool is a record keyed by
 *         pool id. The source staked any ERC-20 (stake token == reward token);
 *         in Send, SEND is the only token, so every pool is a SEND pool. All
 *         pools' SEND sits in the module's ledger escrow and each
 *         pool's share is its `totalSupply` (principal) plus its `rewardPot`,
 *         both explicit counters. A reward is never paid from more than the
 *         pool's own pot, so principal can always leave.
 *
 *         Pause (key `farms.ladder`) blocks new stakes and funding only;
 *         withdrawals, early exits, the emergency hatch, reward claims and
 *         notifications stay open.
 */
contract LadderFacet is Guarded {
    bytes32 private constant MODULE = LibSendLadder.MODULE;

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Opens another SEND pool (a "room"), whose reward periods
    ///         `distributor` starts. `exitRule` SCHEDULE is the source's
    ///         75%-capped schedule, FLAT_25 the live pools' flat 25%.
    /// @dev Ported from the original `LighthouseLadder` (a non-zero distributor;
    ///      the same-token rule holds by construction). In the original anyone
    ///      could deploy a ladder; here the diamond owner opens them.
    function ladderCreatePool(address distributor, LadderExitRule exitRule)
        external
        onlyOwner
        returns (uint256 poolId)
    {
        if (distributor == address(0)) revert LadderZeroAddress();
        LibSendLadder.Storage storage st = LibSendLadder.s();
        poolId = ++st.poolCount;
        LibSendLadder.Pool storage p = st.pools[poolId];
        p.distributor = distributor;
        p.exitRule = exitRule;
        p.createdAt = block.timestamp;
        emit ILadderEvents.LadderPoolCreated(poolId, distributor, exitRule);
    }

    /// @notice Replaces a pool's distributor (the source had no setter; a
    ///         diamond owner could change it by a cut anyway).
    function ladderSetDistributor(uint256 poolId, address distributor) external onlyOwner {
        if (distributor == address(0)) revert LadderZeroAddress();
        LibSendLadder.Pool storage p = LibSendLadder.pool(poolId);
        emit ILadderEvents.LadderDistributorSet(poolId, p.distributor, distributor);
        p.distributor = distributor;
    }

    /// @notice Sends SEND that reached the escrow outside the pools (a plain
    ///         ledger transfer) to `to`. Pool principal and pots are never
    ///         touched. (Anything other than SEND sent there is not tracked
    ///         and stays.)
    function ladderSweepStranded(address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert LadderZeroAddress();
        address esc = LibSendLadder.escrow();
        uint256 balance = LibLedger.balanceOf(esc, LibLedger.SEND);
        uint256 tracked = LibSendLadder.s().held;
        if (balance <= tracked) revert LadderNothingToSweep();
        amount = balance - tracked;
        LibLedger.move(esc, to, LibLedger.SEND, amount);
        emit ILadderEvents.LadderStrandedSwept(to, amount);
    }

    // ------------------------------------------------------------------
    // stakers
    // ------------------------------------------------------------------

    /// @notice Opens a new position of `amount` locked for `duration`. Every
    ///         stake is its own position: no top-ups, no boost blending.
    /// @dev Ported from the original `LighthouseLadder`: 7 days to 4 years, at
    ///      least 1,000e18, at most 20 open positions per account per pool.
    ///      Ledger moves are exact, so `received` is `amount`.
    function ladderStake(uint256 poolId, uint256 amount, uint256 duration)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 positionId)
    {
        LibSendLadder.Pool storage p = LibSendLadder.update(poolId, msg.sender);
        if (duration < LibSendLadder.MIN_LOCK_DURATION) revert LadderLockTooShort(duration);
        if (duration > LibSendLadder.MAX_LOCK_DURATION) revert LadderLockTooLong(duration);
        LibSendLadder.Storage storage st = LibSendLadder.s();
        LibSendLadder.Account storage a = st.accounts[poolId][msg.sender];
        if (a.ids.length >= LibSendLadder.MAX_POSITIONS) revert LadderTooManyPositions(msg.sender);
        if (amount < LibSendLadder.MIN_STAKE) revert LadderStakeBelowMinimum(amount);

        LibLedger.move(msg.sender, LibSendLadder.escrow(), LibLedger.SEND, amount);
        st.held += amount;
        uint256 boosted = (amount * LibSendLadder.boostFor(duration)) / LibSendLadder.BPS;
        positionId = ++st.positionCount;
        st.positions[positionId] = LibSendLadder.Position({
            poolId: poolId,
            owner: msg.sender,
            startedAt: uint64(block.timestamp),
            lockEnd: uint64(block.timestamp + duration),
            amount: amount,
            boosted: boosted
        });
        st.idIndex[positionId] = a.ids.length;
        a.ids.push(positionId);
        a.balance += amount;
        a.boosted += boosted;
        p.totalSupply += amount;
        p.totalBoosted += boosted;
        p.openPositions += 1;
        emit ILadderEvents.LadderStaked(poolId, msg.sender, positionId, amount, duration, boosted);
        // SEND locked for its term (leaving early costs a penalty): once per position
        LibSendPower.earn(msg.sender, LibSendPower.LADDER_STAKE, LibSendPower.ref1(positionId));
    }

    /// @notice Closes a matured position: principal in full, plus rewards.
    /// @dev Ported from the original `LighthouseLadder` (pay, then close).
    function ladderWithdraw(uint256 positionId) external nonReentrant(MODULE) {
        LibSendLadder.Position memory pos = LibSendLadder.owned(positionId);
        if (block.timestamp < pos.lockEnd) revert LadderStillLocked(positionId, pos.lockEnd);
        LibSendLadder.Pool storage p = LibSendLadder.update(pos.poolId, msg.sender);
        LibSendLadder.payRewards(pos.poolId, p, msg.sender);
        LibSendLadder.close(positionId, pos);
        _sendPrincipal(pos.amount);
        emit ILadderEvents.LadderWithdrawn(pos.poolId, msg.sender, positionId, pos.amount, 0);
    }

    /// @notice Leaves before the lock ends: principal minus the penalty, plus
    ///         rewards. The penalty stays in the pool's pot.
    /// @dev Ported from the original `LighthouseLadder`.
    function ladderEarlyExit(uint256 positionId) external nonReentrant(MODULE) returns (uint256 penalty) {
        LibSendLadder.Position memory pos = LibSendLadder.owned(positionId);
        if (block.timestamp >= pos.lockEnd) revert LadderUseWithdraw(positionId);
        LibSendLadder.Pool storage p = LibSendLadder.update(pos.poolId, msg.sender);
        LibSendLadder.payRewards(pos.poolId, p, msg.sender);
        LibSendLadder.close(positionId, pos);
        penalty = _keepPenalty(p, pos);
        _sendPrincipal(pos.amount - penalty);
        emit ILadderEvents.LadderWithdrawn(pos.poolId, msg.sender, positionId, pos.amount - penalty, penalty);
    }

    /// @notice The last resort, open at any time: principal (minus the same
    ///         penalty while locked) and no reward transfer. Accrued rewards
    ///         stay claimable through `ladderGetReward`.
    /// @dev Ported from the original `LighthouseLadder`, checkpointing first (AUDIT C3).
    function ladderEmergencyWithdraw(uint256 positionId) external nonReentrant(MODULE) returns (uint256 penalty) {
        LibSendLadder.Position memory pos = LibSendLadder.owned(positionId);
        LibSendLadder.Pool storage p = LibSendLadder.update(pos.poolId, msg.sender);
        LibSendLadder.close(positionId, pos);
        penalty = _keepPenalty(p, pos);
        _sendPrincipal(pos.amount - penalty);
        emit ILadderEvents.LadderEmergencyWithdrawn(pos.poolId, msg.sender, positionId, pos.amount - penalty, penalty);
    }

    /// @notice Claims rewards without closing anything (at most the pot).
    /// @dev Ported from the original `LighthouseLadder`.
    function ladderGetReward(uint256 poolId) external nonReentrant(MODULE) returns (uint256 paid) {
        LibSendLadder.Pool storage p = LibSendLadder.update(poolId, msg.sender);
        paid = LibSendLadder.payRewards(poolId, p, msg.sender);
    }

    // ------------------------------------------------------------------
    // rewards
    // ------------------------------------------------------------------

    /// @notice Adds `amount` of the caller's ledger SEND to the pool's reward
    ///         pot. Anyone may fund (the owner, fees, players); only the
    ///         distributor turns it into a rate. Nothing is ever minted: a
    ///         pool pays out only what was funded or forfeited.
    /// @dev Replaces "transfer reward tokens to the pool before notify"
    ///      (the original `LighthouseLadder`), which a shared escrow cannot read.
    function ladderFund(uint256 poolId, uint256 amount) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        if (amount == 0) revert LadderZeroAmount();
        LibSendLadder.Pool storage p = LibSendLadder.pool(poolId);
        LibLedger.move(msg.sender, LibSendLadder.escrow(), LibLedger.SEND, amount);
        p.rewardPot += amount;
        p.totalFunded += amount;
        LibSendLadder.s().held += amount;
        emit ILadderEvents.LadderFunded(poolId, msg.sender, amount);
    }

    /// @notice Distributor: starts (or extends) a 60-day period paying
    ///         `reward` plus any leftover of the running period.
    /// @dev Ported from the original `LighthouseLadder`: the rate may not exceed
    ///      `fundableBudget / 60 days`, the pot minus rewards already owed
    ///      (AUDIT C2), so no period promises tokens the pot does not hold.
    function ladderNotifyRewardAmount(uint256 poolId, uint256 reward) external nonReentrant(MODULE) {
        LibSendLadder.Pool storage p = LibSendLadder.update(poolId, address(0));
        if (msg.sender != p.distributor) revert LadderNotDistributor(poolId, msg.sender);
        uint256 duration = LibSendLadder.REWARDS_DURATION;
        if (block.timestamp >= p.periodFinish) {
            p.rewardRate = reward / duration;
        } else {
            uint256 leftover = (p.periodFinish - block.timestamp) * p.rewardRate;
            p.rewardRate = (reward + leftover) / duration;
        }
        uint256 maxRate = LibSendLadder.fundableBudget(p) / duration;
        if (p.rewardRate > maxRate) revert LadderRewardTooHigh(p.rewardRate, maxRate);
        p.lastUpdateTime = block.timestamp;
        p.periodFinish = block.timestamp + duration;
        emit ILadderEvents.LadderRewardAdded(poolId, reward, p.rewardRate, p.periodFinish);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev The penalty moves from principal into the pool's pot.
    function _keepPenalty(LibSendLadder.Pool storage p, LibSendLadder.Position memory pos)
        private
        returns (uint256 penalty)
    {
        penalty = LibSendLadder.penaltyFor(p, pos.amount, pos.lockEnd);
        if (penalty != 0) {
            p.rewardPot += penalty;
            p.totalPenalties += penalty;
        }
    }

    function _sendPrincipal(uint256 amount) private {
        LibSendLadder.s().held -= amount;
        LibLedger.move(LibSendLadder.escrow(), msg.sender, LibLedger.SEND, amount);
    }
}
