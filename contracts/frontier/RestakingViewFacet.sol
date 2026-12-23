// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendStaking} from "../farms/libraries/LibSendStaking.sol";
import {
    LibFrRestaking,
    RestakingBlocker,
    RestakingDepositView,
    RestakingProjection,
    RestakingStats,
    RestakingConfig
} from "./libraries/LibFrRestaking.sol";

/// @dev The one staking view the shrine reads through the diamond.
interface IRestakingStakeViews {
    function stakePending(uint256 positionId) external view returns (uint256);
}

/**
 * @title RestakingViewFacet
 * @notice Read side of the Compounding Shrine: each position with its live
 *         reward, banked SEND and ETH bonus, what a harvest would do to it
 *         now (the projected amount and boost), the veSEND the shrine holds
 *         for each holder, and the module's totals and constants.
 */
contract RestakingViewFacet {
    /// @notice One position the shrine holds (`held` false when it holds none by that id).
    function restakingDepositOf(uint256 positionId) public view returns (RestakingDepositView memory v) {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.Deposit storage d = st.deposits[positionId];
        v.positionId = positionId;
        if (d.holder == address(0)) return v;
        v.held = true;
        v.holder = d.holder;
        v.depositedAt = d.depositedAt;
        v.payout = d.payout;
        LibSendStaking.Position storage p = LibSendStaking.s().positions[positionId];
        v.amount = p.amount;
        v.boostBps = p.boostBps;
        v.boosted = p.boosted;
        v.lockEnd = p.lockEnd;
        v.autoMaxLock = p.autoMaxLock;
        v.weight = d.weightEnd > block.timestamp ? d.weight : 0;
        v.pendingReward = IRestakingStakeViews(address(this)).stakePending(positionId);
        v.banked = d.banked;
        v.pendingBonus = LibFrRestaking.pendingBonus(st, d);
        v.harvested = d.harvested;
        v.compounded = d.compounded;
    }

    /// @notice Ids of the positions `holder` has in the shrine.
    function restakingDepositsOf(address holder) external view returns (uint256[] memory) {
        return LibFrRestaking.s().held[holder];
    }

    /// @notice `restakingDepositsOf` with every position's details.
    function restakingDepositViewsOf(address holder) external view returns (RestakingDepositView[] memory views) {
        uint256[] storage ids = LibFrRestaking.s().held[holder];
        views = new RestakingDepositView[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            views[i] = restakingDepositOf(ids[i]);
        }
    }

    /// @notice Positions in the shrine now.
    function restakingCount() external view returns (uint256) {
        return LibFrRestaking.s().all.length;
    }

    /// @notice The `index`-th position in the shrine (any order).
    function restakingAt(uint256 index) external view returns (RestakingDepositView memory) {
        return restakingDepositOf(LibFrRestaking.s().all[index]);
    }

    /// @notice What `restakingHarvest(positionId)` would do now: the SEND it
    ///         collects, how much would compound (or why none can), and the
    ///         position's amount, boost and weight before and after.
    function restakingProjection(uint256 positionId) external view returns (RestakingProjection memory v) {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        LibFrRestaking.Deposit storage d = st.deposits[positionId];
        if (d.holder == address(0)) return v;
        LibSendStaking.Storage storage ss = LibSendStaking.s();
        LibSendStaking.Position storage p = ss.positions[positionId];
        v.pendingReward = IRestakingStakeViews(address(this)).stakePending(positionId);
        v.banked = d.banked;
        v.pendingBonus = LibFrRestaking.pendingBonus(st, d);
        v.amountNow = p.amount;
        v.boostNow = p.boostBps;
        v.boostedNow = p.lockEnd > block.timestamp ? p.boosted : 0;

        // the harvest's claim first: auto-max-lock re-extends to 4 years
        uint256 end = p.lockEnd;
        uint256 boost = p.boostBps;
        uint256 hero = LibFrRestaking.heroBonus(p);
        if (p.autoMaxLock) {
            if (end <= block.timestamp) boost = LibSendStaking.MAX_BOOST_BPS + hero;
            end = block.timestamp + LibSendStaking.MAX_LOCK_DURATION;
        }
        if (d.payout) {
            v.blocker = RestakingBlocker.PayoutMode;
        } else {
            (v.compoundable, v.blocker) = LibFrRestaking.compoundable(ss, p, v.banked + v.pendingReward);
        }
        if (v.compoundable != 0) {
            uint256 remaining = LibSendStaking.calculateBoost(end - block.timestamp) + hero;
            if (remaining < boost) boost = remaining;
        }
        v.amountAfter = v.amountNow + v.compoundable;
        v.boostAfter = boost;
        v.lockEndAfter = end;
        v.boostedAfter = end > block.timestamp ? (v.amountAfter * boost) / LibSendStaking.BOOST_PRECISION : 0;
    }

    /// @notice ETH bonus position `positionId` has earned and not been paid.
    function restakingPendingBonus(uint256 positionId) external view returns (uint256) {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        return LibFrRestaking.pendingBonus(st, st.deposits[positionId]);
    }

    /// @notice `holder`'s veSEND held in the shrine (running locks handed in
    ///         before this second) and the earliest of their lock ends. The
    ///         positions leave the holder's staking voting record while they
    ///         are here, so this is where their weight still shows.
    function restakingPowerOf(address holder) external view returns (uint256 power, uint256 until) {
        return LibFrRestaking.powerOf(LibFrRestaking.s(), holder);
    }

    function restakingStats() external view returns (RestakingStats memory v) {
        LibFrRestaking.Storage storage st = LibFrRestaking.s();
        (, uint256 total, uint256 pot) = LibFrRestaking.simulate(st, block.timestamp);
        v.deposits = st.all.length;
        v.totalWeight = total;
        v.bonusRate = st.bonusRate;
        v.bonusPot = pot;
        v.bonusReserved = st.bonusReserved + (st.bonusPot - pot);
        v.totalBonusFunded = st.totalBonusFunded;
        v.totalBonusPaid = st.totalBonusPaid;
        v.banked = st.bankedTotal;
        v.totalHarvested = st.totalHarvested;
        v.totalCompounded = st.totalCompounded;
        v.totalPaidOut = st.totalPaidOut;
        v.lastUpdate = st.lastUpdate;
    }

    function restakingConfig() external pure returns (RestakingConfig memory c) {
        c.maxDepositsPerHolder = LibFrRestaking.MAX_DEPOSITS_PER_HOLDER;
        c.maxBonusRate = LibFrRestaking.MAX_BONUS_RATE;
        c.defaultBonusRate = LibFrRestaking.DEFAULT_BONUS_RATE;
        c.minCompound = LibSendStaking.MIN_STAKE;
        c.maxAccrueSteps = LibFrRestaking.MAX_ACCRUE_STEPS;
        c.escrow = LibFrRestaking.escrow();
    }
}
