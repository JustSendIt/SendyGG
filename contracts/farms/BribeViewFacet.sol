// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendGauge} from "./libraries/LibSendGauge.sol";
import {LibSendBribe, BribePotView, BribeClaimView, BribeConfig} from "./libraries/LibSendBribe.sol";

/**
 * @title BribeViewFacet
 * @notice Everything the game needs to draw the bribe market: every pot
 *         (gauge-epoch with bribes), what a voter can claim and where, what
 *         a depositor can get back, and the settings.
 * @dev    Ported from the views of the original `VoteIncentives` and :1493-1500.
 */
contract BribeViewFacet {
    function bribeConfig() external view returns (BribeConfig memory c) {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        c.feeBps = st.feeBps;
        c.maxFeeBps = LibSendBribe.MAX_FEE_BPS;
        c.maxTokensPerPot = LibSendBribe.MAX_BRIBE_TOKENS;
        c.minEthBribe = LibSendBribe.MIN_BRIBE_AMOUNT;
        c.defaultMinTokenBribe = LibSendBribe.DEFAULT_MIN_TOKEN_BRIBE;
        c.claimQuorum = LibSendBribe.MIN_BRIBE_CLAIM_QUORUM;
        c.refundGrace = LibSendBribe.UNVOTED_REFUND_GRACE;
        c.maxClaimEpochs = LibSendBribe.MAX_CLAIM_EPOCHS;
        c.maxBatchTransfers = LibSendBribe.MAX_BATCH_ITERATIONS;
        c.ethWhitelisted = st.whitelisted[LibLedger.ETH];
        c.sendWhitelisted = st.whitelisted[LibLedger.SEND];
        c.ethMinimum = LibSendBribe.minimumOf(st, LibLedger.ETH);
        c.sendMinimum = LibSendBribe.minimumOf(st, LibLedger.SEND);
        c.escrow = LibSendBribe.escrow();
        c.treasury = LibGuard.treasury();
    }

    function bribeIsWhitelisted(uint256 token) external view returns (bool) {
        return LibSendBribe.s().whitelisted[token];
    }

    /// @notice The smallest bribe accepted in `token`.
    function bribeMinimumOf(uint256 token) external view returns (uint256) {
        return LibSendBribe.minimumOf(LibSendBribe.s(), token);
    }

    /// @notice Whether `epoch` takes deposits now.
    function bribeDepositOpen(uint256 epoch) external view returns (bool) {
        return LibSendBribe.depositOpen(epoch);
    }

    /// @notice Gauge-epochs that ever got a bribe.
    function bribeCount() external view returns (uint256) {
        return LibSendBribe.s().pots.length;
    }

    function bribeAt(uint256 index) external view returns (BribePotView memory) {
        LibSendBribe.Pot storage p = LibSendBribe.s().pots[index];
        return bribePot(p.epoch, p.gauge);
    }

    /// @notice The bribes on `gauge` for `epoch`, with the vote behind them.
    function bribePot(uint256 epoch, uint256 gauge) public view returns (BribePotView memory v) {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        LibSendGauge.Storage storage g = LibSendGauge.s();
        v.epoch = epoch;
        v.gauge = gauge;
        v.tokens = st.tokens[epoch][gauge];
        v.amounts = new uint256[](v.tokens.length);
        v.claimed = new uint256[](v.tokens.length);
        for (uint256 i; i < v.tokens.length; ++i) {
            v.amounts[i] = st.amount[epoch][gauge][v.tokens[i]];
            v.claimed[i] = st.claimedTotal[epoch][gauge][v.tokens[i]];
        }
        v.revealedVotes = g.revealedWeight[epoch][gauge];
        v.quorumMet = v.revealedVotes >= LibSendBribe.MIN_BRIBE_CLAIM_QUORUM;
        if (g.genesis != 0) {
            v.claimOpensAt = LibSendGauge.finalAt(g, epoch);
            v.refundOpensAt = v.claimOpensAt + LibSendBribe.UNVOTED_REFUND_GRACE;
        }
        v.depositOpen = LibSendBribe.depositOpen(epoch);
    }

    /// @notice What `voter` can claim on `gauge` for `epoch` now (zeros when
    ///         not eligible yet or at all).
    /// @dev Ported from the original `VoteIncentives`.
    function bribeClaimable(address voter, uint256 epoch, uint256 gauge)
        public
        view
        returns (uint256[] memory tokens, uint256[] memory amounts)
    {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        tokens = st.tokens[epoch][gauge];
        amounts = new uint256[](tokens.length);
        if (!_eligible(st, voter, epoch, gauge)) return (tokens, amounts);
        uint256 mine = LibSendBribe.revealedVotesOf(epoch, voter, gauge);
        uint256 total = LibSendGauge.s().revealedWeight[epoch][gauge];
        for (uint256 i; i < tokens.length; ++i) {
            if (st.claimed[voter][epoch][gauge][tokens[i]]) continue;
            amounts[i] = (st.amount[epoch][gauge][tokens[i]] * mine) / total;
        }
    }

    /// @notice Every pot `voter` can claim from now.
    function bribeClaimablesOf(address voter) external view returns (BribeClaimView[] memory out) {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        uint256 n = st.pots.length;
        BribeClaimView[] memory buf = new BribeClaimView[](n);
        uint256 k;
        for (uint256 i; i < n; ++i) {
            LibSendBribe.Pot storage p = st.pots[i];
            (uint256[] memory tokens, uint256[] memory amounts) = bribeClaimable(voter, p.epoch, p.gauge);
            bool any;
            for (uint256 j; j < amounts.length; ++j) {
                if (amounts[j] != 0) any = true;
            }
            if (any) buf[k++] = BribeClaimView(p.epoch, p.gauge, tokens, amounts);
        }
        out = new BribeClaimView[](k);
        for (uint256 i; i < k; ++i) {
            out[i] = buf[i];
        }
    }

    /// @notice What `depositor` put (net) into the pot in `token` and has not
    ///         taken back (0 after a `bribeRefund`).
    function bribeDepositOf(uint256 epoch, uint256 gauge, uint256 token, address depositor)
        external
        view
        returns (uint256)
    {
        return LibSendBribe.s().deposits[epoch][gauge][token][depositor];
    }

    /// @notice SEND or ETH the module holds for voters and depositors.
    function bribeHeld(uint256 token) external view returns (uint256) {
        return LibSendBribe.s().held[token];
    }

    /// @notice Fees sent to the treasury, per token.
    function bribeFeesPaid(uint256 token) external view returns (uint256) {
        return LibSendBribe.s().feesPaid[token];
    }

    /// @notice What is left of a pot after claims and depositors' self-share
    ///         refunds (rounding dust and unclaimed shares).
    /// @dev Ported from the original `VoteIncentives`.
    function bribeDustOf(uint256 epoch, uint256 gauge, uint256 token) external view returns (uint256) {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        return st.amount[epoch][gauge][token] - st.claimedTotal[epoch][gauge][token]
            - st.selfRefunded[epoch][gauge][token];
    }

    /// @notice What `depositor` could take back now with `bribeRefund` in
    ///         `token`: all of its deposit below quorum (from 14 days after the
    ///         reveals), its own vote share of it once a pot met quorum.
    function bribeRefundable(uint256 epoch, uint256 gauge, uint256 token, address depositor)
        external
        view
        returns (uint256)
    {
        LibSendBribe.Storage storage st = LibSendBribe.s();
        LibSendGauge.Storage storage g = LibSendGauge.s();
        uint256 deposit = st.deposits[epoch][gauge][token][depositor];
        if (deposit == 0 || g.genesis == 0) return 0;
        uint256 finalAt = LibSendGauge.finalAt(g, epoch);
        uint256 votes = g.revealedWeight[epoch][gauge];
        if (votes >= LibSendBribe.MIN_BRIBE_CLAIM_QUORUM) {
            if (block.timestamp <= finalAt) return 0;
            return (deposit * LibSendBribe.revealedVotesOf(epoch, depositor, gauge)) / votes;
        }
        return block.timestamp < finalAt + LibSendBribe.UNVOTED_REFUND_GRACE ? 0 : deposit;
    }

    function _eligible(LibSendBribe.Storage storage st, address voter, uint256 epoch, uint256 gauge)
        private
        view
        returns (bool)
    {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        if (g.genesis == 0 || block.timestamp <= LibSendGauge.finalAt(g, epoch)) return false;
        if (LibSendBribe.revealedVotesOf(epoch, voter, gauge) == 0) return false;
        if (g.revealedWeight[epoch][gauge] < LibSendBribe.MIN_BRIBE_CLAIM_QUORUM) return false;
        return !st.depositedOn[epoch][gauge][voter];
    }
}
