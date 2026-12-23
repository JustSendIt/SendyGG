// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendFarm} from "./libraries/LibSendFarm.sol";
import {LibSendGauge} from "./libraries/LibSendGauge.sol";
import {
    LibSendBribe,
    ITgBribeEvents,
    BribeZeroAmount,
    BribeTokenNotWhitelisted,
    BribeInvalidGauge,
    BribeEpochClosed,
    BribeTooSmall,
    BribeFeeAboveMax,
    BribeTooManyTokens,
    BribeClaimNotOpen,
    BribeNothingToClaim,
    BribeBelowQuorum,
    BribeSelfBribe,
    BribeTooManyEpochs,
    BribeTooManyTransfers,
    BribeRefundNotOpen,
    BribeNotRefundable,
    BribeNothingToRefund,
    BribeNoGauge
} from "./libraries/LibSendBribe.sol";

/**
 * @title BribeFacet
 * @notice Vote incentives (VoteIncentives, ported): pay SEND or ETH to a
 *         farm's gauge for an epoch, and that epoch's voters share it pro
 *         rata to the veSEND they revealed on that gauge. Votes come from the
 *         gauge module itself, so a bribe buys real emission weight.
 * @dev    Ported from the original `VoteIncentives`. Deposits are entries and
 *         stop while the module is paused; claims and refunds never do. The
 *         ledger replaces the push-with-fallback payouts and the pull credits:
 *         a ledger move cannot fail, so `pendingETHWithdrawals` and friends
 *         are gone.
 */
contract BribeFacet is Guarded {
    bytes32 private constant MODULE = LibSendBribe.MODULE;

    /// @notice Deposits a bribe of `amount` `token` (SEND or ETH; ETH may be
    ///         sent with the call) on gauge `gauge` for epoch `epoch`: the
    ///         current epoch until its commits close, or the next one. The fee
    ///         (3% at launch) goes to the treasury at once. `maxFeeBps` is the
    ///         highest fee the depositor accepts: the owner sets the fee with
    ///         no delay, so it works like slippage protection.
    /// @dev Ported from the original `VoteIncentives`; the whitelist applies to
    ///      ETH too (fix of :802-846). The source's 24 h fee timelock is
    ///      replaced by the depositor's `maxFeeBps`.
    function bribeDeposit(uint256 gauge, uint256 epoch, uint256 token, uint256 amount, uint256 maxFeeBps)
        external
        payable
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 net)
    {
        LibLedger.wrapValue();
        LibSendBribe.Storage storage st = LibSendBribe.s();
        if (LibSendGauge.s().genesis == 0) revert BribeNoGauge();
        if (amount == 0) revert BribeZeroAmount();
        if (!st.whitelisted[token]) revert BribeTokenNotWhitelisted(token);
        _requireGauge(gauge);
        if (!LibSendBribe.depositOpen(epoch)) revert BribeEpochClosed(epoch);
        uint256 minimum = LibSendBribe.minimumOf(st, token);
        if (amount < minimum) revert BribeTooSmall(amount, minimum);

        uint256 feeBps = st.feeBps;
        if (feeBps > maxFeeBps) revert BribeFeeAboveMax(feeBps, maxFeeBps);
        uint256 fee = (amount * feeBps) / LibSendBribe.BPS;
        net = amount - fee;
        if (st.amount[epoch][gauge][token] == 0) {
            uint256[] storage list = st.tokens[epoch][gauge];
            if (list.length >= LibSendBribe.MAX_BRIBE_TOKENS) revert BribeTooManyTokens();
            list.push(token);
        }
        if (st.potIndex[epoch][gauge] == 0) {
            st.pots.push(LibSendBribe.Pot(epoch, gauge));
            st.potIndex[epoch][gauge] = st.pots.length;
        }
        st.amount[epoch][gauge][token] += net;
        st.deposits[epoch][gauge][token][msg.sender] += net;
        st.depositedOn[epoch][gauge][msg.sender] = true;
        st.held[token] += net;
        st.feesPaid[token] += fee;
        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), token, fee);
        LibLedger.move(msg.sender, LibSendBribe.escrow(), token, net);
        emit ITgBribeEvents.BribeDeposited(msg.sender, epoch, gauge, token, net, fee);
        LibSendPower.earn(msg.sender, LibSendPower.BRIBE_DEPOSIT, 0); // at least the token's minimum
    }

    /// @notice Claims your share of every bribe on `gauge` for `epoch`, once
    ///         its reveals are over. Needs a revealed vote on the gauge, at
    ///         least 1,000 revealed veSEND on it in all, and no deposit of yours
    ///         (a depositor takes its own vote share of its own deposit back
    ///         with `bribeRefund` instead).
    /// @dev Ported from the original `VoteIncentives`.
    function bribeClaim(uint256 epoch, uint256 gauge) external nonReentrant(MODULE) returns (uint256 transfers) {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        if (g.genesis == 0) revert BribeNoGauge();
        uint256 opensAt = LibSendGauge.finalAt(g, epoch);
        if (block.timestamp <= opensAt) revert BribeClaimNotOpen(opensAt);
        uint256 mine = LibSendBribe.revealedVotesOf(epoch, msg.sender, gauge);
        if (mine == 0) revert BribeNothingToClaim();
        uint256 total = g.revealedWeight[epoch][gauge];
        if (total < LibSendBribe.MIN_BRIBE_CLAIM_QUORUM) revert BribeBelowQuorum(total, LibSendBribe.MIN_BRIBE_CLAIM_QUORUM);
        LibSendBribe.Storage storage st = LibSendBribe.s();
        if (st.depositedOn[epoch][gauge][msg.sender]) revert BribeSelfBribe();
        bool any;
        (any, transfers) = _pay(st, epoch, gauge, mine, total);
        if (!any) revert BribeNothingToClaim();
        LibSendPower.earn(msg.sender, LibSendPower.BRIBE_CLAIM, LibSendPower.ref2(epoch, gauge));
    }

    /// @notice Claims on `gauge` for every epoch in [`fromEpoch`, `toEpoch`)
    ///         that qualifies, skipping the rest (at most 500 epochs and 200
    ///         transfers).
    /// @dev Ported from the original `VoteIncentives`.
    function bribeClaimBatch(uint256 fromEpoch, uint256 toEpoch, uint256 gauge)
        external
        nonReentrant(MODULE)
        returns (uint256 transfers)
    {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        if (g.genesis == 0) revert BribeNoGauge();
        if (fromEpoch >= toEpoch) revert BribeNothingToClaim();
        if (toEpoch - fromEpoch > LibSendBribe.MAX_CLAIM_EPOCHS) revert BribeTooManyEpochs(toEpoch - fromEpoch);
        LibSendBribe.Storage storage st = LibSendBribe.s();
        bool any;
        for (uint256 e = fromEpoch; e < toEpoch; ++e) {
            if (block.timestamp <= LibSendGauge.finalAt(g, e)) continue;
            uint256 mine = LibSendBribe.revealedVotesOf(e, msg.sender, gauge);
            if (mine == 0) continue;
            uint256 total = g.revealedWeight[e][gauge];
            if (total < LibSendBribe.MIN_BRIBE_CLAIM_QUORUM) continue;
            if (st.depositedOn[e][gauge][msg.sender]) continue;
            (bool paid, uint256 n) = _pay(st, e, gauge, mine, total);
            any = any || paid;
            transfers += n;
            if (transfers > LibSendBribe.MAX_BATCH_ITERATIONS) revert BribeTooManyTransfers();
        }
        if (!any) revert BribeNothingToClaim();
        LibSendPower.earn(msg.sender, LibSendPower.BRIBE_CLAIM, 0);
    }

    /// @notice Gives a depositor back its bribe in `token`:
    ///         - on a gauge-epoch that got under 1,000 revealed veSEND, all of
    ///           it, 14 days after its reveals closed;
    ///         - on one that met quorum, the depositor's OWN revealed vote
    ///           share of its own deposit, once its reveals are over. The
    ///           self-bribe rule bars a depositor from claiming that pot, so
    ///           this share would otherwise be owed to nobody; a depositor
    ///           that was the only revealer gets its whole deposit back.
    ///         The fee is not refunded.
    /// @dev Ported from the original `VoteIncentives` (refundUnvotedBribe and
    ///      refundSubQuorumBribe, one function here), plus the self-share
    ///      refund (R4 review): the depositor's votes count in the quorum and
    ///      in every voter's pro-rata denominator, and the source stranded
    ///      their share. A self-share refund leaves `amount` (the pro-rata
    ///      base) alone and is counted in `selfRefunded`.
    function bribeRefund(uint256 epoch, uint256 gauge, uint256 token)
        external
        nonReentrant(MODULE)
        returns (uint256 amount)
    {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        if (g.genesis == 0) revert BribeNoGauge();
        uint256 votes = g.revealedWeight[epoch][gauge];
        LibSendBribe.Storage storage st = LibSendBribe.s();
        uint256 deposit = st.deposits[epoch][gauge][token][msg.sender];
        if (votes >= LibSendBribe.MIN_BRIBE_CLAIM_QUORUM) {
            uint256 finalAt = LibSendGauge.finalAt(g, epoch);
            if (block.timestamp <= finalAt) revert BribeClaimNotOpen(finalAt);
            uint256 mine = LibSendBribe.revealedVotesOf(epoch, msg.sender, gauge);
            if (mine == 0) revert BribeNotRefundable(votes);
            if (deposit == 0) revert BribeNothingToRefund();
            amount = (deposit * mine) / votes;
            st.deposits[epoch][gauge][token][msg.sender] = 0;
            if (amount == 0) revert BribeNothingToRefund();
            st.selfRefunded[epoch][gauge][token] += amount;
        } else {
            uint256 opensAt = LibSendGauge.finalAt(g, epoch) + LibSendBribe.UNVOTED_REFUND_GRACE;
            if (block.timestamp < opensAt) revert BribeRefundNotOpen(opensAt);
            amount = deposit;
            if (amount == 0) revert BribeNothingToRefund();
            st.deposits[epoch][gauge][token][msg.sender] = 0;
            st.amount[epoch][gauge][token] -= amount;
        }
        st.held[token] -= amount;
        LibLedger.move(LibSendBribe.escrow(), msg.sender, token, amount);
        emit ITgBribeEvents.BribeRefunded(msg.sender, epoch, gauge, token, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Pays the caller's unclaimed share of each token of one pot.
    function _pay(LibSendBribe.Storage storage st, uint256 epoch, uint256 gauge, uint256 mine, uint256 total)
        private
        returns (bool any, uint256 transfers)
    {
        uint256[] storage list = st.tokens[epoch][gauge];
        address escrow = LibSendBribe.escrow();
        for (uint256 i; i < list.length; ++i) {
            uint256 token = list[i];
            if (st.claimed[msg.sender][epoch][gauge][token]) continue;
            uint256 pot = st.amount[epoch][gauge][token];
            if (pot == 0) continue;
            st.claimed[msg.sender][epoch][gauge][token] = true;
            any = true;
            uint256 share = (pot * mine) / total;
            if (share == 0) continue;
            st.claimedTotal[epoch][gauge][token] += share;
            st.held[token] -= share;
            LibLedger.move(escrow, msg.sender, token, share);
            ++transfers;
            emit ITgBribeEvents.BribeClaimed(msg.sender, epoch, gauge, token, share);
        }
    }

    function _requireGauge(uint256 gauge) private view {
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        if (gauge == 0 || gauge > fs.farmCount || !fs.farms[gauge].active) revert BribeInvalidGauge(gauge);
    }
}
