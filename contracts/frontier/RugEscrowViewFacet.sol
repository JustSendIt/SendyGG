// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibFrRugEscrow.sol";

/**
 * @title RugEscrowViewFacet
 * @notice Read side of the launch escrow: every escrow with its live
 *         schedule, every promise with its live measurement, the launch
 *         report (escrow and promises at a glance), refund leaves and claims,
 *         and the office's rules.
 */
contract RugEscrowViewFacet {
    function rugEscrowCount() external view returns (uint256) {
        return LibFrRugEscrow.s().count;
    }

    /// @notice Escrow `escrowId` with what is vested, releasable and held now.
    function rugEscrowGet(uint256 escrowId) public view returns (RugEscrowView memory v) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        v.id = escrowId;
        v.name = e.name;
        v.creator = e.creator;
        v.refunder = e.refunder;
        v.status = e.status;
        v.asset = e.asset;
        v.principal = e.principal;
        v.released = e.released;
        v.feesPaid = e.feesPaid;
        v.seized = e.seized;
        v.refunded = e.refunded;
        v.openedAt = e.openedAt;
        v.windowEnd = e.windowEnd;
        v.deadline = e.deadline;
        v.tranches = e.tranches;
        v.milestones = e.milestones;
        v.pendingFlags = e.pendingFlags;
        v.cleanFeeBps = e.cleanFeeBps;
        v.refundRoot = e.refundRoot;
        v.refundTotalWeight = e.refundTotalWeight;
        v.vested = e.status == RugEscrowStatus.Active ? LibFrRugEscrow.vestedAmount(e) : e.released;
        v.releasable = LibFrRugEscrow.releasable(e);
        v.held = LibFrRugEscrow.heldBy(e);
        v.nextUnlockAt = LibFrRugEscrow.nextUnlockAt(e);
    }

    /// @notice Promise `index` of escrow `escrowId`, measured now.
    function rugEscrowCovenant(uint256 escrowId, uint256 index) public view returns (RugEscrowCovenantView memory v) {
        LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.Covenant storage c = LibFrRugEscrow.covenant(escrowId, index);
        v.index = index;
        v.id = c.id;
        v.minBps = c.minBps;
        v.snapshotSupply = c.snapshotSupply;
        v.holders = c.holders;
        (v.held, v.supply, v.currentBps) = LibFrRugEscrow.measure(c);
        v.breachedNow = v.currentBps < c.minBps;
        v.flaggedAt = c.flaggedAt;
        if (c.flaggedAt != 0) {
            v.confirmFrom = uint256(c.flaggedAt) + LibFrRugEscrow.CURE_WINDOW;
            v.curedAt = c.curedAt;
            v.cureMatureAt = LibFrRugEscrow.cureMatureAt(c);
        }
    }

    /// @notice Every promise of escrow `escrowId`, measured now.
    function rugEscrowCovenants(uint256 escrowId) external view returns (RugEscrowCovenantView[] memory list) {
        LibFrRugEscrow.get(escrowId);
        uint256 n = LibFrRugEscrow.s().covenants[escrowId].length;
        list = new RugEscrowCovenantView[](n);
        for (uint256 i; i < n; ++i) {
            list[i] = rugEscrowCovenant(escrowId, i);
        }
    }

    function rugEscrowIsClaimed(uint256 escrowId, uint256 index) external view returns (bool) {
        return LibFrRugEscrow.isClaimed(escrowId, index);
    }

    /// @notice The launch report: what the escrow holds and has paid, when the
    ///         next tranche unlocks, and how its promises stand right now.
    function rugEscrowLaunchReport(uint256 escrowId) external view returns (RugEscrowReport memory r) {
        RugEscrowView memory v = rugEscrowGet(escrowId);
        r.id = escrowId;
        r.name = v.name;
        r.status = v.status;
        r.creator = v.creator;
        r.refunder = v.refunder;
        r.asset = v.asset;
        r.principal = v.principal;
        r.stillHeld = v.held;
        r.releasedToTeam = v.released - v.feesPaid;
        r.refundedToBackers = v.refunded;
        r.releasableNow = v.releasable;
        r.claimableByBackers = v.status == RugEscrowStatus.Refunding ? v.seized - v.refunded : 0;
        r.windowEnd = v.windowEnd;
        r.nextUnlockAt = v.nextUnlockAt;
        r.tranches = v.tranches;
        r.milestonesApproved = v.milestones;
        (r.tranchesVested,) = LibFrRugEscrow.vestedTranches(LibFrRugEscrow.s().escrows[escrowId]);
        r.deadline = v.deadline;
        r.insured = v.status == RugEscrowStatus.Active && block.timestamp <= v.windowEnd;
        LibFrRugEscrow.Covenant[] storage list = LibFrRugEscrow.s().covenants[escrowId];
        r.covenants = list.length;
        r.tightestHeadroomBps = type(int256).max;
        for (uint256 i; i < list.length; ++i) {
            (,, uint256 bps) = LibFrRugEscrow.measure(list[i]);
            int256 headroom = int256(bps) - int256(uint256(list[i].minBps));
            if (headroom < r.tightestHeadroomBps) r.tightestHeadroomBps = headroom;
            if (headroom < 0) r.breachedNow += 1;
            if (list[i].flaggedAt != 0) r.flagged += 1;
            if (list[i].curedAt != 0) r.curing += 1;
        }
    }

    /// @notice Escrows `creator` opened, oldest first.
    function rugEscrowsOf(address creator) external view returns (uint256[] memory) {
        return LibFrRugEscrow.s().byCreator[creator];
    }

    /// @notice The leaf a refund split commits to for (`index`, `account`, `weight`).
    function rugEscrowLeaf(uint256 escrowId, uint256 index, address account, uint256 weight)
        external
        view
        returns (bytes32)
    {
        return LibFrRugEscrow.leaf(escrowId, index, account, weight);
    }

    /// @notice What every escrow together still holds of ledger id `id`.
    function rugEscrowHeld(uint256 id) external view returns (uint256) {
        return LibFrRugEscrow.s().held[id];
    }

    function rugEscrowConfig() external view returns (RugEscrowConfigView memory c) {
        LibFrRugEscrow.Storage storage st = LibFrRugEscrow.s();
        c.minWindow = LibFrRugEscrow.MIN_WINDOW;
        c.maxWindow = LibFrRugEscrow.MAX_WINDOW;
        c.cureWindow = LibFrRugEscrow.CURE_WINDOW;
        c.cureHold = LibFrRugEscrow.CURE_HOLD;
        c.rootWindow = LibFrRugEscrow.ROOT_WINDOW;
        c.claimWindow = LibFrRugEscrow.CLAIM_WINDOW;
        c.maxCovenants = LibFrRugEscrow.MAX_COVENANTS;
        c.maxHolders = LibFrRugEscrow.MAX_HOLDERS;
        c.maxTranches = LibFrRugEscrow.MAX_TRANCHES;
        c.maxCleanFeeBps = LibFrRugEscrow.MAX_CLEAN_FEE_BPS;
        c.maxNameBytes = LibFrRugEscrow.MAX_NAME_BYTES;
        c.openingsEnabled = st.openingsEnabled;
        c.cleanFeeBps = st.cleanFeeBps;
        c.escrow = LibFrRugEscrow.escrow();
        c.trustModel = LibFrRugEscrow.TRUST_MODEL;
    }
}
