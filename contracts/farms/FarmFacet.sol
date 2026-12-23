// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendSchedule} from "./libraries/LibSendSchedule.sol";
import {
    LibSendFarm,
    ITgFarmEvents,
    FarmZeroAmount,
    FarmStakeBelowMinimum,
    FarmInsufficientBalance,
    FarmNoSuchFarm,
    FarmInactive
} from "./libraries/LibSendFarm.sol";

/**
 * @title FarmFacet
 * @notice LP farming (the original `LPFarming`, ported): stake the AMM's SEND/ETH LP
 *         shares in a farm and earn SEND, your LP weighted by your veSEND
 *         lock boost (1.0x with no lock, up to 4.5x). Farms split one
 *         owner-funded stream by last epoch's gauge vote, or by the owner's
 *         allocation when the vote missed quorum.
 * @dev    Staking is an entry and stops while the module is paused;
 *         withdrawals, claims and boost refreshes always work.
 */
contract FarmFacet is Guarded {
    bytes32 private constant MODULE = LibSendFarm.MODULE;

    /// @notice Stakes `amount` LP (at least 1,000, or the owner's lower minimum) in farm `farmId`.
    /// @dev Ported from the original `LPFarming`.
    function farmStake(uint256 farmId, uint256 amount) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        if (!f.active) revert FarmInactive(farmId);
        if (amount == 0) revert FarmZeroAmount();
        uint256 minimum = LibSendFarm.minStake();
        if (amount < minimum) revert FarmStakeBelowMinimum(amount, minimum);
        LibSendFarm.accrueFull(st, farmId);
        LibSendFarm.settle(f, msg.sender);
        uint256 eff = LibSendFarm.setRaw(f, farmId, msg.sender, f.stakes[msg.sender].raw + amount);
        LibLedger.move(msg.sender, LibSendFarm.escrow(), f.lpId, amount);
        emit ITgFarmEvents.FarmStaked(msg.sender, farmId, amount, eff);
        // once a day: planting and pulling straight back out can't be looped for points
        LibSendPower.earn(msg.sender, LibSendPower.FARM_STAKE, 0);
    }

    /// @notice Takes `amount` LP back out (the reward stays claimable).
    /// @dev Ported from the original `LPFarming`.
    function farmWithdraw(uint256 farmId, uint256 amount) external nonReentrant(MODULE) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        _withdraw(st, f, farmId, amount);
    }

    /// @notice Withdraws everything and claims.
    /// @dev Ported from the original `LPFarming`.
    function farmExit(uint256 farmId) external nonReentrant(MODULE) returns (uint256 claimed) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        uint256 raw = f.stakes[msg.sender].raw;
        if (raw != 0) _withdraw(st, f, farmId, raw);
        else _update(st, f, farmId, msg.sender);
        claimed = LibSendFarm.pay(st, f, farmId, msg.sender);
    }

    /// @notice Pays your SEND reward from farm `farmId` and re-reads your boost.
    /// @dev Ported from the original `LPFarming`.
    function farmClaim(uint256 farmId) external nonReentrant(MODULE) returns (uint256 claimed) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        _update(st, f, farmId, msg.sender);
        claimed = LibSendFarm.pay(st, f, farmId, msg.sender);
        // a harvest only stakes that stayed planted can grow
        if (claimed != 0) LibSendPower.earn(msg.sender, LibSendPower.FARM_CLAIM, 0);
    }

    /// @notice Takes all your LP out and gives up the reward.
    /// @dev Ported from the original `LPFarming`. The forfeit stays in the
    ///      reserve, where `farmReclaim` can send it to the treasury.
    function farmEmergencyWithdraw(uint256 farmId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        amount = f.stakes[msg.sender].raw;
        if (amount == 0) revert FarmZeroAmount();
        LibSendFarm.accrueFull(st, farmId);
        LibSendFarm.settle(f, msg.sender);
        LibSendFarm.Stake storage u = f.stakes[msg.sender];
        uint256 forfeited = u.rewards;
        u.rewards = 0;
        f.forfeited += forfeited;
        // out with the boost removed by hand: no read of the staking module
        if (u.boostUntil != 0) _unschedule(f, u);
        f.totalEffective -= u.effective;
        f.totalRaw -= amount;
        LibSendFarm.removeStaker(f, msg.sender);
        u.raw = 0;
        u.effective = 0;
        LibLedger.move(LibSendFarm.escrow(), msg.sender, f.lpId, amount);
        emit ITgFarmEvents.FarmEmergencyWithdrawn(msg.sender, farmId, amount, forfeited);
    }

    /// @notice Re-reads `account`'s boost in farm `farmId`. Anyone may call
    ///         it to bring a stale boost DOWN (the locks behind it were sold,
    ///         closed or re-rated); only the account itself can have it go up
    ///         or move its lapse time.
    /// @dev Ported from the original `LPFarming`, restricted for third
    ///      parties to downgrades.
    /// @return changed whether the effective stake changed
    function farmRefreshBoost(uint256 farmId, address account) external nonReentrant(MODULE) returns (bool changed) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        LibSendFarm.accrueFull(st, farmId);
        LibSendFarm.settle(f, account);
        LibSendFarm.Stake storage u = f.stakes[account];
        uint256 raw = u.raw;
        if (raw == 0) return false;
        uint256 before = u.effective;
        if (account != msg.sender) {
            (uint256 bps,) = LibSendFarm.boostOf(account);
            if ((raw * bps) / LibSendFarm.BOOST_PRECISION >= before) return false;
        }
        changed = LibSendFarm.setRaw(f, farmId, account, raw) != before;
    }

    /// @notice Brings every farm's accounting up to now (anyone may).
    function farmUpdateAll() external nonReentrant(MODULE) {
        LibSendFarm.accrueAll(LibSendFarm.s());
    }

    /// @notice Walks up to `maxSteps` epochs and boost lapses of a farm's
    ///         backlog, so the next transaction fits (`FarmCatchUpNeeded`).
    ///         Anyone may call it; correctness never depends on it.
    /// @return done whether the farm has reached now
    function farmCatchUp(uint256 farmId, uint256 maxSteps) external nonReentrant(MODULE) returns (bool done) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        _farm(st, farmId);
        done = LibSendFarm.accrue(st, farmId, maxSteps);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _withdraw(LibSendFarm.Storage storage st, LibSendFarm.Farm storage f, uint256 farmId, uint256 amount) private {
        uint256 raw = f.stakes[msg.sender].raw;
        if (amount == 0) revert FarmZeroAmount();
        if (amount > raw) revert FarmInsufficientBalance(raw, amount);
        LibSendFarm.accrueFull(st, farmId);
        LibSendFarm.settle(f, msg.sender);
        LibSendFarm.setRaw(f, farmId, msg.sender, raw - amount);
        LibLedger.move(LibSendFarm.escrow(), msg.sender, f.lpId, amount);
        emit ITgFarmEvents.FarmWithdrawn(msg.sender, farmId, amount);
    }

    function _update(LibSendFarm.Storage storage st, LibSendFarm.Farm storage f, uint256 farmId, address account) private {
        LibSendFarm.accrueFull(st, farmId);
        LibSendFarm.settle(f, account);
        uint256 raw = f.stakes[account].raw;
        if (raw != 0) LibSendFarm.setRaw(f, farmId, account, raw);
    }

    function _unschedule(LibSendFarm.Farm storage f, LibSendFarm.Stake storage u) private {
        // the boost-until is in the future (settle cleared a past one)
        LibSendSchedule.remove(f.boostEnds, u.boostUntil, u.effective - u.raw);
        u.boostUntil = 0;
    }

    function _farm(LibSendFarm.Storage storage st, uint256 farmId) private view returns (LibSendFarm.Farm storage f) {
        if (farmId == 0 || farmId > st.farmCount) revert FarmNoSuchFarm(farmId);
        f = st.farms[farmId];
    }
}
