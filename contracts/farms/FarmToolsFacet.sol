// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendLadder, LadderLockTooShort, LadderLockTooLong} from "./libraries/LibSendLadder.sol";
import {LibSendStaking, ITgStakingEvents, StakeNotNotifier, StakeNotifyTooSmall} from "./libraries/LibSendStaking.sol";
import {LibSendAmm, AmmNoPool} from "./libraries/LibSendAmm.sol";
import {
    LibSendFarmTools,
    IFarmToolsEvents,
    FarmToolsRelockView,
    FarmToolsStakeFundView,
    FarmToolsLockEnded,
    FarmToolsLockNotLater,
    FarmToolsBoostWouldDrop
} from "./libraries/LibSendFarmTools.sol";

/**
 * @title FarmToolsFacet
 * @notice Three Send Farms moves that came upstream after the first port:
 *         - extending a running ladder lock in place, priced from now;
 *         - funding the staking pot so it pays out over four years;
 *         - starting a SEND/ETH pool nobody owns again at the caller's price.
 * @dev    Cut in as the optional module `farmTools`, so a world built before it gains them without a reset. Each
 *         move takes the target module's reentrancy lock and honours its pause switch as well as `farms.farmTools`.
 *         The AMM half derives from the original `Router` and `Pair` (Uniswap V2 forks), so this file is
 *         GPL-3.0-or-later like the AMM module's.
 */
contract FarmToolsFacet is Guarded {
    bytes32 private constant MODULE = LibSendFarmTools.MODULE;

    // ------------------------------------------------------------------
    // ladder: extend a lock
    // ------------------------------------------------------------------

    /// @notice Re-locks an open, still-running ladder position until now + `duration`. The new end must be later,
    ///         the lock stays on the 7-day to 4-year ladder, and the reward weight may never fall; rewards are
    ///         settled at the old weight first. Moves no SEND. An ended lock is refused: withdraw it (free) and
    ///         stake again.
    /// @dev Ported from upstream's ladder `extend_lock` (2026-10-29), which follows the venue's staking
    ///      `extendLock` (veCRV's increase_unlock_time). The pool's divisor moves by exactly the difference.
    function farmToolsLadderExtend(uint256 positionId, uint256 duration)
        external
        whenNotPaused(MODULE)
        whenNotPaused(LibSendLadder.MODULE)
        nonReentrant(LibSendLadder.MODULE)
        returns (uint64 newLockEnd, uint256 newBoosted)
    {
        LibSendLadder.Position memory pos = LibSendLadder.owned(positionId);
        (newLockEnd, newBoosted) = _checkRelock(positionId, pos, duration);
        LibSendLadder.Pool storage p = LibSendLadder.update(pos.poolId, msg.sender);
        LibSendLadder.Storage storage st = LibSendLadder.s();
        uint256 delta = newBoosted - pos.boosted;
        st.accounts[pos.poolId][msg.sender].boosted += delta;
        p.totalBoosted += delta;
        LibSendLadder.Position storage sp = st.positions[positionId];
        sp.lockEnd = newLockEnd;
        sp.boosted = newBoosted;
        emit IFarmToolsEvents.LadderLockExtended(
            pos.poolId, msg.sender, positionId, pos.lockEnd, newLockEnd, pos.boosted, newBoosted
        );
        LibSendPower.earn(msg.sender, LibSendPower.FARM_TOOLS_RELOCK, LibSendPower.ref2(positionId, newLockEnd));
    }

    /// @notice What `farmToolsLadderExtend(positionId, duration)` would do now; `allowed` is false where it
    ///         would revert.
    function farmToolsLadderExtendPreview(uint256 positionId, uint256 duration)
        external
        view
        returns (FarmToolsRelockView memory v)
    {
        LibSendLadder.Position memory pos = LibSendLadder.s().positions[positionId];
        if (pos.amount == 0) return v;
        v.lockEnd = pos.lockEnd;
        v.boosted = pos.boosted;
        uint256 end = block.timestamp + duration;
        v.newLockEnd = uint64(end);
        v.newBoosted = (pos.amount * LibSendLadder.boostFor(duration)) / LibSendLadder.BPS;
        LibSendLadder.Pool storage p = LibSendLadder.pool(pos.poolId);
        v.penaltyNow = LibSendLadder.penaltyFor(p, pos.amount, pos.lockEnd);
        v.penaltyAfter = LibSendLadder.penaltyFor(p, pos.amount, uint64(end));
        v.allowed = block.timestamp < pos.lockEnd && duration >= LibSendLadder.MIN_LOCK_DURATION
            && duration <= LibSendLadder.MAX_LOCK_DURATION && end > pos.lockEnd && v.newBoosted >= pos.boosted;
    }

    function _checkRelock(uint256 positionId, LibSendLadder.Position memory pos, uint256 duration)
        private
        view
        returns (uint64 newLockEnd, uint256 newBoosted)
    {
        if (block.timestamp >= pos.lockEnd) revert FarmToolsLockEnded(positionId, pos.lockEnd);
        if (duration < LibSendLadder.MIN_LOCK_DURATION) revert LadderLockTooShort(duration);
        if (duration > LibSendLadder.MAX_LOCK_DURATION) revert LadderLockTooLong(duration);
        uint256 end = block.timestamp + duration;
        if (end <= pos.lockEnd) revert FarmToolsLockNotLater(end, pos.lockEnd);
        newBoosted = (pos.amount * LibSendLadder.boostFor(duration)) / LibSendLadder.BPS;
        if (newBoosted < pos.boosted) revert FarmToolsBoostWouldDrop(pos.boosted, newBoosted);
        newLockEnd = uint64(end);
    }

    // ------------------------------------------------------------------
    // staking: the pot paid out over four years
    // ------------------------------------------------------------------

    /// @notice Adds `amount` SEND (at least 10,000) to the staking reward pot and sets the reward rate so the
    ///         whole pot, old and new, pays out over four years. Only the owner and the staking notifiers.
    /// @dev Ported from upstream's staking release (2026-10-18): rate = (funds + leftover) / 4 years, set at
    ///      funding. Staking already emits nothing while nobody is locked, so an empty stretch leaves the pot
    ///      for later, as upstream's pushed-back `periodFinish` does. The owner's `stakeSetRewardRate` stays.
    function farmToolsStakeFund(uint256 amount)
        external
        whenNotPaused(MODULE)
        whenNotPaused(LibSendStaking.MODULE)
        nonReentrant(LibSendStaking.MODULE)
    {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (msg.sender != LibDiamond.contractOwner() && !st.notifiers[msg.sender]) revert StakeNotNotifier(msg.sender);
        if (amount < LibSendStaking.MIN_NOTIFY_AMOUNT) revert StakeNotifyTooSmall(amount, LibSendStaking.MIN_NOTIFY_AMOUNT);
        LibSendStaking.accrueFull(st);
        LibLedger.move(msg.sender, LibSendStaking.escrow(), LibLedger.SEND, amount);
        st.rewardPot += amount;
        st.totalRewardsFunded += amount;
        uint256 rate = _fourYearRate(st.rewardPot);
        st.rewardRate = rate;
        emit ITgStakingEvents.StakeRewardAdded(msg.sender, amount);
        emit ITgStakingEvents.StakeRewardRateSet(rate);
        emit IFarmToolsEvents.StakeFundedOverFourYears(msg.sender, amount, st.rewardPot, rate);
    }

    /// @notice What `farmToolsStakeFund(amount)` would set (the pot as of the last staking update).
    function farmToolsStakeFundPreview(uint256 amount) external view returns (FarmToolsStakeFundView memory v) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        v.potAfter = st.rewardPot + amount;
        v.rate = _fourYearRate(v.potAfter);
        v.rateNow = st.rewardRate;
        v.runsFor = v.rate == 0 ? 0 : v.potAfter / v.rate;
    }

    function _fourYearRate(uint256 pot) private pure returns (uint256 rate) {
        rate = pot / LibSendFarmTools.STAKE_FUND_DURATION;
        if (rate > LibSendStaking.MAX_REWARD_RATE) rate = LibSendStaking.MAX_REWARD_RATE;
    }

    // ------------------------------------------------------------------
    // AMM: restart a pool nobody owns
    // ------------------------------------------------------------------

    /// @notice Starts the `tokenA`/`tokenB` pool again when nobody owns any of it (only the MINIMUM_LIQUIDITY its
    ///         first deposit locked): the dust its reserves hold goes to the treasury, and `amountA` / `amountB`
    ///         of the caller's ledger balances (ETH may come as `msg.value`) become a first deposit at exactly
    ///         that ratio. LP shares go to `to`.
    /// @dev Upstream restarts an almost empty pool at the market price (2026-11-26). See `LibSendAmm.restart`.
    function farmToolsAmmRestart(uint256 tokenA, uint256 tokenB, uint256 amountA, uint256 amountB, address to)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(LibSendAmm.MODULE)
        returns (uint256 liquidity)
    {
        LibLedger.wrapValue();
        uint256 poolId = LibSendAmm.poolIdOf(tokenA, tokenB);
        if (poolId == 0) revert AmmNoPool(tokenA, tokenB);
        liquidity = LibSendAmm.restart(msg.sender, poolId, tokenA, amountA, amountB, to);
    }

    /// @notice Whether `farmToolsAmmRestart` can start the pool again, its LP supply, and the dust its reserves
    ///         hold (which a restart sends to the treasury).
    function farmToolsAmmRestartable(uint256 poolId)
        external
        view
        returns (bool can, uint256 totalSupply, uint256 dust0, uint256 dust1)
    {
        (can, totalSupply) = LibSendAmm.restartable(poolId);
        LibSendAmm.Pool storage p = LibSendAmm.s().pools[poolId];
        (dust0, dust1) = (p.reserve0, p.reserve1);
    }
}
