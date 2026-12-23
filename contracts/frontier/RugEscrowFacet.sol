// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendDrop} from "../farms/libraries/LibSendDrop.sol";
import "./libraries/LibFrRugEscrow.sol";

/**
 * @title RugEscrowFacet
 * @notice The launch escrow: a team escrows its own ETH, SEND or LP shares
 *         behind promises the chain can check, collects it in tranches as
 *         the window runs (or as the refunder approves milestones), and loses
 *         what is left to its backers if a promise breaks and stays broken.
 * @dev    The breach is two-step: `rugEscrowFlag` records a promise broken
 *         right now (anyone, inside the window); from three days later any
 *         `rugEscrowConfirm` that finds it still broken seizes the escrow.
 *         The cure is two-step too: `rugEscrowCure` starts it while the
 *         promise is kept, and a confirm clears the flag only once the
 *         promise has been seen kept a whole day after the cure window,
 *         during which any confirm that finds it broken breaches. So neither
 *         a breach nor a cure can be manufactured in one transaction, and a
 *         team that really restores its holding keeps its escrow. While a
 *         flag waits, nothing is released; a flag never expires. See
 *         `LibFrRugEscrow` for the trust model.
 *
 *         Pause (key `frontier.rugEscrow`) stops new escrows only: no pause
 *         ever traps a team's or a backer's money.
 */
contract RugEscrowFacet is Guarded, IRugEscrowEvents {
    bytes32 private constant MODULE = LibFrRugEscrow.MODULE;

    // ------------------------------------------------------------------
    // opening
    // ------------------------------------------------------------------

    /// @notice Escrows `t.principal` of the caller's ledger `t.asset` (ETH,
    ///         SEND or LP shares; send ETH as `msg.value` or deposit it first)
    ///         for launch `t.name`, releasing in `t.tranches` equal steps over
    ///         `t.window` seconds, behind `covenants` that must all hold once
    ///         the principal is escrowed. `t.refunder` (not the caller) posts
    ///         the backers' split if a promise breaks.
    function rugEscrowOpen(RugEscrowTerms calldata t, RugEscrowCovenantInput[] calldata covenants)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 escrowId)
    {
        LibLedger.wrapValue();
        _check(t, covenants.length);
        LibFrRugEscrow.Storage storage st = LibFrRugEscrow.s();
        escrowId = ++st.count;
        LibFrRugEscrow.Escrow storage e = st.escrows[escrowId];
        e.creator = msg.sender;
        e.refunder = t.refunder;
        e.openedAt = uint64(block.timestamp);
        e.windowEnd = uint64(block.timestamp + t.window);
        e.cleanFeeBps = st.cleanFeeBps;
        e.tranches = uint8(t.tranches);
        e.status = RugEscrowStatus.Active;
        e.asset = t.asset;
        e.principal = uint128(t.principal);
        e.name = t.name;
        st.byCreator[msg.sender].push(escrowId);
        // the principal moves first, so promises are measured as they stand once it is escrowed
        LibLedger.move(msg.sender, LibFrRugEscrow.escrow(), t.asset, t.principal);
        st.held[t.asset] += t.principal;
        for (uint256 i; i < covenants.length; ++i) {
            _publish(escrowId, i, covenants[i]);
        }
        _announce(escrowId, e);
        // a launch's money held to its promises for at least 7 days: once per escrow
        LibSendPower.earn(msg.sender, LibSendPower.RUG_ESCROW_OPEN, LibSendPower.ref1(escrowId));
    }

    // ------------------------------------------------------------------
    // the team's money
    // ------------------------------------------------------------------

    /// @notice Refunder: the team met a milestone; one more tranche vests
    ///         now. The last tranche always waits for the window to end.
    function rugEscrowApproveMilestone(uint256 escrowId) external {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Active);
        if (msg.sender != e.refunder) revert RugEscrowNotRefunder(msg.sender);
        if (e.pendingFlags != 0) revert RugEscrowFlagsPending(e.pendingFlags);
        (uint256 vested,) = LibFrRugEscrow.vestedTranches(e);
        if (vested + 1 >= e.tranches) revert RugEscrowNoMilestoneLeft();
        e.milestones += 1;
        emit RugEscrowMilestoneApproved(escrowId, e.milestones);
    }

    /// @notice Pays the team every tranche vested so far, less the release
    ///         fee fixed at opening (to the treasury). Anyone may call it.
    ///         The final release closes the escrow.
    function rugEscrowRelease(uint256 escrowId) external nonReentrant(MODULE) returns (uint256 toCreator) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Active);
        if (e.pendingFlags != 0) revert RugEscrowFlagsPending(e.pendingFlags);
        uint256 amount = LibFrRugEscrow.releasable(e);
        if (amount == 0) revert RugEscrowNothingToRelease();
        uint256 fee = (amount * e.cleanFeeBps) / LibFrRugEscrow.BPS;
        toCreator = amount - fee;
        e.released += uint128(amount);
        e.feesPaid += fee;
        if (e.released == e.principal) e.status = RugEscrowStatus.Closed;
        LibFrRugEscrow.pay(e, LibGuard.treasury(), fee);
        LibFrRugEscrow.pay(e, e.creator, toCreator);
        emit RugEscrowReleased(escrowId, e.creator, toCreator, fee);
    }

    // ------------------------------------------------------------------
    // the trigger
    // ------------------------------------------------------------------

    /// @notice Records that promise `index` is broken right now. Anyone may,
    ///         inside the window; it reverts if the promise holds.
    function rugEscrowFlag(uint256 escrowId, uint256 index) external {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Active);
        if (block.timestamp > e.windowEnd) revert RugEscrowWindowClosed(e.windowEnd);
        LibFrRugEscrow.Covenant storage c = LibFrRugEscrow.covenant(escrowId, index);
        if (c.flaggedAt != 0) revert RugEscrowAlreadyFlagged(index);
        (,, uint256 bps) = LibFrRugEscrow.measure(c);
        if (bps >= c.minBps) revert RugEscrowCovenantSatisfied(bps, c.minBps);
        c.flaggedAt = uint64(block.timestamp);
        c.curedAt = 0;
        e.pendingFlags += 1;
        emit RugEscrowFlagged(escrowId, index, msg.sender, bps);
    }

    /// @notice Starts the cure of flagged promise `index`, which must be kept
    ///         right now. Anyone may, the team included, at any time after the
    ///         flag. The flag clears only when a confirm still finds the promise
    ///         kept a whole day after the later of now and the end of the cure
    ///         window; any confirm in between that finds it broken breaches.
    ///         A cure starts once per flag: calling again cannot move its clock.
    /// @return matureAt When a confirm that finds the promise kept cures the flag.
    function rugEscrowCure(uint256 escrowId, uint256 index) external returns (uint256 matureAt) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Active);
        LibFrRugEscrow.Covenant storage c = LibFrRugEscrow.covenant(escrowId, index);
        if (c.flaggedAt == 0) revert RugEscrowNotFlagged(index);
        if (c.curedAt != 0) revert RugEscrowAlreadyCuring(index, LibFrRugEscrow.cureMatureAt(c));
        (,, uint256 bps) = LibFrRugEscrow.measure(c);
        if (bps < c.minBps) revert RugEscrowCovenantBroken(bps, c.minBps);
        c.curedAt = uint64(block.timestamp);
        matureAt = LibFrRugEscrow.cureMatureAt(c);
        emit RugEscrowCureStarted(escrowId, index, block.timestamp, matureAt);
    }

    /// @notice Re-reads a flagged promise, from three days after the flag.
    ///         Broken: the escrow is seized for the backers and the refunder
    ///         has 14 days to post the split; this holds whenever it is found
    ///         broken, also while a cure is underway. Kept: the flag clears
    ///         only if a cure was started and has matured (`rugEscrowCure`);
    ///         a holding seen once proves nothing, so otherwise it reverts.
    ///         Anyone may call it, the team included.
    function rugEscrowConfirm(uint256 escrowId, uint256 index) external returns (bool breached) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Active);
        LibFrRugEscrow.Covenant storage c = LibFrRugEscrow.covenant(escrowId, index);
        uint256 flaggedAt = c.flaggedAt;
        if (flaggedAt == 0) revert RugEscrowNotFlagged(index);
        if (block.timestamp < flaggedAt + LibFrRugEscrow.CURE_WINDOW) {
            revert RugEscrowCureWindowOpen(flaggedAt + LibFrRugEscrow.CURE_WINDOW);
        }
        (,, uint256 bps) = LibFrRugEscrow.measure(c);
        if (bps >= c.minBps) {
            if (c.curedAt == 0) revert RugEscrowCureNotStarted(index);
            uint256 matureAt = LibFrRugEscrow.cureMatureAt(c);
            if (block.timestamp < matureAt) revert RugEscrowCureNotMature(matureAt);
            c.flaggedAt = 0;
            c.curedAt = 0;
            e.pendingFlags -= 1;
            emit RugEscrowCured(escrowId, index, bps);
            return false;
        }
        e.status = RugEscrowStatus.Breached;
        e.seized = e.principal - e.released;
        e.deadline = uint64(block.timestamp + LibFrRugEscrow.ROOT_WINDOW);
        emit RugEscrowBreached(escrowId, index, bps, e.seized);
        return true;
    }

    // ------------------------------------------------------------------
    // refunds
    // ------------------------------------------------------------------

    /// @notice Refunder: posts the backers' split of a seized escrow, a merkle
    ///         root of (index, account, weight) leaves (`rugEscrowLeaf`) and
    ///         the weights' total. Backers then have 60 days to claim.
    function rugEscrowPostRefundRoot(uint256 escrowId, bytes32 root, uint256 totalWeight) external {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Breached);
        if (msg.sender != e.refunder) revert RugEscrowNotRefunder(msg.sender);
        if (block.timestamp > e.deadline) revert RugEscrowDeadlinePassed(e.deadline);
        if (root == bytes32(0)) revert RugEscrowZeroRoot();
        if (totalWeight == 0) revert RugEscrowZeroWeight();
        e.refundRoot = root;
        e.refundTotalWeight = totalWeight;
        e.status = RugEscrowStatus.Refunding;
        e.deadline = uint64(block.timestamp + LibFrRugEscrow.CLAIM_WINDOW);
        emit RugEscrowRefundRootPosted(escrowId, root, totalWeight, e.deadline);
    }

    /// @notice Pays backer `account` its share: seized × weight / total, at
    ///         most what is left. Anyone may submit; the refund always goes
    ///         to the leaf's account.
    function rugEscrowClaimRefund(
        uint256 escrowId,
        uint256 index,
        address account,
        uint256 weight,
        bytes32[] calldata proof
    ) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Refunding);
        if (block.timestamp > e.deadline) revert RugEscrowDeadlinePassed(e.deadline);
        if (LibFrRugEscrow.isClaimed(escrowId, index)) revert RugEscrowAlreadyClaimed(index);
        bytes32 node = LibFrRugEscrow.leaf(escrowId, index, account, weight);
        if (!LibSendDrop.verify(proof, e.refundRoot, node)) revert RugEscrowInvalidProof();
        amount = (uint256(e.seized) * weight) / e.refundTotalWeight;
        uint256 left = uint256(e.seized) - e.refunded;
        // the posted weights are not trusted to add up: the seized amount is the ceiling
        if (amount > left) amount = left;
        if (amount == 0) revert RugEscrowNothingToClaim();
        LibFrRugEscrow.setClaimed(escrowId, index);
        e.refunded += uint128(amount);
        LibFrRugEscrow.pay(e, account, amount);
        emit RugEscrowRefundClaimed(escrowId, index, account, amount);
    }

    /// @notice The refunder stayed silent past its 14 days: the seized
    ///         principal returns to the team. Anyone may call it.
    function rugEscrowReclaimOnSilence(uint256 escrowId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Breached);
        if (block.timestamp <= e.deadline) revert RugEscrowDeadlineNotReached(e.deadline);
        amount = uint256(e.seized) - e.refunded;
        e.status = RugEscrowStatus.Closed;
        LibFrRugEscrow.pay(e, e.creator, amount);
        emit RugEscrowReclaimedOnSilence(escrowId, e.creator, amount);
    }

    /// @notice After the 60-day claim window, what backers left unclaimed
    ///         returns to the team. Anyone may call it.
    function rugEscrowSweepRemainder(uint256 escrowId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrRugEscrow.Escrow storage e = LibFrRugEscrow.get(escrowId);
        LibFrRugEscrow.requireStatus(e, RugEscrowStatus.Refunding);
        if (block.timestamp <= e.deadline) revert RugEscrowDeadlineNotReached(e.deadline);
        amount = uint256(e.seized) - e.refunded;
        e.status = RugEscrowStatus.Closed;
        LibFrRugEscrow.pay(e, e.creator, amount);
        emit RugEscrowRemainderSwept(escrowId, e.creator, amount);
    }

    // ------------------------------------------------------------------
    // owner (future escrows only)
    // ------------------------------------------------------------------

    /// @notice Opens or closes the office to new escrows. Live ones carry on.
    function rugEscrowSetOpenings(bool enabled) external onlyOwner {
        LibFrRugEscrow.s().openingsEnabled = enabled;
        emit RugEscrowOpeningsSet(enabled);
    }

    /// @notice Sets the fee on releases to the team (at most 10%) for
    ///         escrows opened from now on; each escrow keeps the fee it
    ///         opened with. No fee is ever taken from a refund.
    function rugEscrowSetCleanFee(uint256 bps) external onlyOwner {
        if (bps > LibFrRugEscrow.MAX_CLEAN_FEE_BPS) revert RugEscrowFeeTooHigh(bps);
        LibFrRugEscrow.s().cleanFeeBps = uint16(bps);
        emit RugEscrowCleanFeeSet(bps);
    }

    /// @notice Sends what reached the module's escrow outside any launch (a
    ///         plain ledger transfer) of ledger id `id` to `to`. Escrowed
    ///         principal is never touched.
    function rugEscrowSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert RugEscrowZeroAddress();
        address esc = LibFrRugEscrow.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 tracked = LibFrRugEscrow.s().held[id];
        if (balance <= tracked) revert RugEscrowNothingToSweep();
        amount = balance - tracked;
        LibLedger.move(esc, to, id, amount);
        emit RugEscrowStrandedSwept(id, to, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _announce(uint256 escrowId, LibFrRugEscrow.Escrow storage e) private {
        emit RugEscrowOpened(
            escrowId, e.creator, e.asset, e.principal, e.windowEnd, e.tranches, e.refunder, e.cleanFeeBps, e.name
        );
    }

    function _check(RugEscrowTerms calldata t, uint256 covenantCount) private view {
        if (!LibFrRugEscrow.s().openingsEnabled) revert RugEscrowOpeningsClosed();
        if (t.principal == 0) revert RugEscrowZeroAmount();
        if (t.principal > type(uint128).max) revert RugEscrowPrincipalTooLarge();
        if (t.asset != LibLedger.ETH && t.asset != LibLedger.SEND && !LibFrRugEscrow.isLp(t.asset)) {
            revert RugEscrowBadAsset(t.asset);
        }
        uint256 nameLength = bytes(t.name).length;
        if (nameLength == 0 || nameLength > LibFrRugEscrow.MAX_NAME_BYTES) revert RugEscrowBadName();
        if (t.window < LibFrRugEscrow.MIN_WINDOW || t.window > LibFrRugEscrow.MAX_WINDOW) {
            revert RugEscrowWindowOutOfRange(t.window);
        }
        if (t.tranches == 0 || t.tranches > LibFrRugEscrow.MAX_TRANCHES) revert RugEscrowTranchesOutOfRange(t.tranches);
        if (t.refunder == address(0)) revert RugEscrowZeroAddress();
        if (t.refunder == msg.sender) revert RugEscrowRefunderIsCreator();
        if (covenantCount == 0 || covenantCount > LibFrRugEscrow.MAX_COVENANTS) {
            revert RugEscrowCovenantCountOutOfRange(covenantCount);
        }
    }

    function _publish(uint256 escrowId, uint256 index, RugEscrowCovenantInput calldata input) private {
        if (input.id != LibLedger.SEND && !LibFrRugEscrow.isLp(input.id)) revert RugEscrowBadAsset(input.id);
        if (input.minBps == 0 || input.minBps > LibFrRugEscrow.BPS) revert RugEscrowMinBpsOutOfRange(input.minBps);
        uint256 h = input.holders.length;
        if (h == 0 || h > LibFrRugEscrow.MAX_HOLDERS) revert RugEscrowHolderCountOutOfRange(h);
        uint256 supply = LibLedger.totalSupply(input.id);
        if (supply == 0) revert RugEscrowEmptySupply(input.id);
        LibFrRugEscrow.Covenant storage c = LibFrRugEscrow.s().covenants[escrowId].push();
        c.id = input.id;
        c.minBps = input.minBps;
        c.snapshotSupply = supply;
        for (uint256 i; i < h; ++i) {
            address holder = input.holders[i];
            if (holder == address(0)) revert RugEscrowZeroAddress();
            // a holder named twice would count twice and loosen the promise
            for (uint256 j; j < i; ++j) {
                if (input.holders[j] == holder) revert RugEscrowDuplicateHolder(holder);
            }
            c.holders.push(holder);
        }
        (,, uint256 bps) = LibFrRugEscrow.measure(c);
        if (bps < input.minBps) revert RugEscrowBornBreached(index, bps, input.minBps);
        emit RugEscrowCovenantPublished(escrowId, index, input.id, input.minBps, supply, bps, input.holders);
    }
}
