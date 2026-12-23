// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendGauge} from "./LibSendGauge.sol";

// ---------------------------------------------------------------------------
// Errors of the bribe module (VoteIncentives, ported).
// ---------------------------------------------------------------------------

/// @notice The bribe module has been initialised already.
error BribeAlreadyInitialized();
/// @notice The amount is zero.
error BribeZeroAmount();
/// @notice Bribes are paid in whitelisted currencies only.
error BribeTokenNotWhitelisted(uint256 token);
/// @notice Only the diamond's currencies, SEND and ETH, can be bribes.
error BribeNotCurrency(uint256 token);
/// @notice Not an active farm's gauge.
error BribeInvalidGauge(uint256 gauge);
/// @notice Bribes go on the current epoch until its commits close, or on the next.
error BribeEpochClosed(uint256 epoch);
/// @notice A bribe is at least `minimum` of its token.
error BribeTooSmall(uint256 amount, uint256 minimum);
/// @notice At most 20 tokens per gauge and epoch.
error BribeTooManyTokens();
/// @notice The fee is 1 to 500 bps.
error BribeFeeOutOfRange(uint256 feeBps);
/// @notice The live fee is above the depositor's `maxFeeBps` (it changed since the quote).
error BribeFeeAboveMax(uint256 feeBps, uint256 maxFeeBps);
/// @notice A token minimum is at most `max` (1e24 wei of ETH, 10,000,000 SEND).
error BribeMinTooHigh(uint256 amount, uint256 max);
/// @notice Claims open when the epoch's reveals are over, after `opensAt`.
error BribeClaimNotOpen(uint256 opensAt);
/// @notice No revealed vote of the caller's on this gauge, or nothing left to claim.
error BribeNothingToClaim();
/// @notice Claims need `quorum` revealed veSEND on the gauge.
error BribeBelowQuorum(uint256 votes, uint256 quorum);
/// @notice A depositor cannot claim the bribes of the gauge-epoch it bribed.
error BribeSelfBribe();
/// @notice A batch claim covers at most 500 epochs.
error BribeTooManyEpochs(uint256 count);
/// @notice A batch claim makes at most 200 transfers.
error BribeTooManyTransfers();
/// @notice Refunds open 14 days after the epoch's reveals, at `opensAt`.
error BribeRefundNotOpen(uint256 opensAt);
/// @notice The gauge met the claim quorum: voters claim this bribe (a
///         depositor refunds only its own vote share of its own deposit).
error BribeNotRefundable(uint256 votes);
/// @notice You have nothing to refund here.
error BribeNothingToRefund();
/// @notice The gauge module is not installed.
error BribeNoGauge();

/// @notice Events of the bribe module, emitted as `ITgBribeEvents.<Name>`.
interface ITgBribeEvents {
    event BribeDeposited(
        address indexed depositor, uint256 indexed epoch, uint256 indexed gauge, uint256 token, uint256 amount, uint256 fee
    );
    event BribeClaimed(address indexed voter, uint256 indexed epoch, uint256 indexed gauge, uint256 token, uint256 amount);
    event BribeRefunded(
        address indexed depositor, uint256 indexed epoch, uint256 indexed gauge, uint256 token, uint256 amount
    );
    event BribeFeeSet(uint256 feeBps);
    event BribeWhitelistSet(uint256 indexed token, bool allowed);
    event BribeMinAmountSet(uint256 indexed token, uint256 amount);
}

/// @notice A gauge-epoch with bribes on it.
struct BribePotView {
    uint256 epoch;
    uint256 gauge;
    uint256[] tokens;
    uint256[] amounts; // net of the fee and of refunds
    uint256[] claimed;
    uint256 revealedVotes; // veSEND revealed on the gauge in the epoch
    bool quorumMet; // revealedVotes ≥ 1,000 veSEND: voters can claim
    uint256 claimOpensAt; // claims from just after this
    uint256 refundOpensAt; // depositors' refunds below quorum
    bool depositOpen;
}

/// @notice One claimable gauge-epoch for a voter.
struct BribeClaimView {
    uint256 epoch;
    uint256 gauge;
    uint256[] tokens;
    uint256[] amounts;
}

/// @notice The module's settings and constants.
struct BribeConfig {
    uint256 feeBps;
    uint256 maxFeeBps;
    uint256 maxTokensPerPot;
    uint256 minEthBribe;
    uint256 defaultMinTokenBribe;
    uint256 claimQuorum;
    uint256 refundGrace;
    uint256 maxClaimEpochs;
    uint256 maxBatchTransfers;
    bool ethWhitelisted;
    bool sendWhitelisted;
    uint256 ethMinimum; // effective minimum for an ETH bribe
    uint256 sendMinimum;
    address escrow;
    address treasury;
}

/**
 * @title LibSendBribe
 * @notice Storage of the bribe module: SEND or ETH deposited on a farm's
 *         gauge for an epoch, minus a fee to the treasury, paid out to that
 *         epoch's voters pro rata to the veSEND they REVEALED on the gauge in
 *         the gauge module (the one record of votes), refunded to the
 *         depositors when the gauge got under 1,000 revealed veSEND.
 * @dev    Ported from the original `VoteIncentives` and the original `VoteIncentivesAdmin`.
 */
library LibSendBribe {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.bribe")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x9eac38006792bcaa1a8d60079da19d6ee03b308e419ff77eee6761677ad75900;

    bytes32 internal constant MODULE = "farms.bribe";

    // Ported from the original `VoteIncentives`.
    uint256 internal constant BPS = 10_000;
    uint256 internal constant MAX_FEE_BPS = 500;
    uint256 internal constant DEFAULT_FEE_BPS = 300; // DeployVoteIncentives: 3%
    uint256 internal constant MAX_BRIBE_TOKENS = 20;
    uint256 internal constant MIN_BRIBE_AMOUNT = 0.001 ether; // ETH bribes
    // Robinhood calibration: the SEND default is the 0.001 ETH minimum at
    // 10,000,000 SEND per ETH (the source's 1e15 was a token-agnostic floor).
    uint256 internal constant DEFAULT_MIN_TOKEN_BRIBE = 10_000e18;
    uint256 internal constant MAX_CLAIM_EPOCHS = 500;
    uint256 internal constant MAX_BATCH_ITERATIONS = 200;
    uint256 internal constant MIN_BRIBE_CLAIM_QUORUM = 1_000e18; // source 100 veTokens, x10
    uint256 internal constant UNVOTED_REFUND_GRACE = 14 days;
    /// @dev The source's 1e24 cap on a token minimum ("1M tokens"), kept for
    ///      ETH; for SEND x10 (10,000,000 SEND), the same share of supply.
    uint256 internal constant MAX_MIN_BRIBE_AMOUNT = 1e24;
    uint256 internal constant MAX_MIN_BRIBE_SEND = 1e25;

    struct Pot {
        uint256 epoch;
        uint256 gauge;
    }

    /// @custom:storage-location erc7201:send.farms.bribe
    struct Storage {
        bool initialized;
        uint256 feeBps;
        mapping(uint256 => bool) whitelisted; // ETH and SEND only
        mapping(uint256 => uint256) minAmount;
        mapping(uint256 => mapping(uint256 => uint256[])) tokens; // epoch => gauge => tokens
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) amount; // epoch => gauge => token
        mapping(uint256 => mapping(uint256 => mapping(uint256 => mapping(address => uint256)))) deposits;
        mapping(uint256 => mapping(uint256 => mapping(address => bool))) depositedOn; // epoch => gauge => account
        mapping(address => mapping(uint256 => mapping(uint256 => mapping(uint256 => bool)))) claimed;
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) claimedTotal;
        mapping(uint256 => uint256) held; // token => in escrow, owed to voters or depositors
        mapping(uint256 => uint256) feesPaid;
        Pot[] pots;
        mapping(uint256 => mapping(uint256 => uint256)) potIndex; // epoch => gauge => index + 1
        // epoch => gauge => token => what depositors took back as their own vote
        // share of their own deposits (a pot that met quorum; see bribeRefund)
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) selfRefunded;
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

    /// @notice The minimum bribe in `token`: its own, else 0.001 ETH / 10,000 SEND.
    function minimumOf(Storage storage st, uint256 token) internal view returns (uint256 m) {
        m = st.minAmount[token];
        if (m == 0) m = token == LibLedger.ETH ? MIN_BRIBE_AMOUNT : DEFAULT_MIN_TOKEN_BRIBE;
    }

    /// @notice The veSEND `voter` revealed on `gauge` in `epoch` (open votes earn no bribes).
    function revealedVotesOf(uint256 epoch, address voter, uint256 gauge) internal view returns (uint256) {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        return g.revealed[epoch][voter] ? g.votesOf[epoch][voter][gauge] : 0;
    }

    /// @notice Whether deposits on `epoch` are open now.
    function depositOpen(uint256 epoch) internal view returns (bool) {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        if (g.genesis == 0) return false;
        uint256 current = LibSendGauge.currentEpoch(g);
        if (epoch == current + 1) return true;
        return epoch == current && block.timestamp + LibSendGauge.REVEAL_GRACE < LibSendGauge.revealOpens(g, epoch);
    }
}
