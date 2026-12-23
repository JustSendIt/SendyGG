// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../../interfaces/IVotingPower.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice `id` is not a bounty.
error BountyUnknown(uint256 id);
/// @notice `submission` is not an entry of bounty `id`.
error BountyUnknownSubmission(uint256 id, uint256 submission);
/// @notice The reward is below the minimum for its currency (0.001 ETH / 10,000 SEND by default).
error BountyRewardTooSmall(uint256 reward, uint256 minimum);
/// @notice Rewards are paid in ETH (id 1) or SEND (id 2).
error BountyBadRewardToken(uint256 token);
/// @notice Descriptions must be 1 to 2,000 bytes.
error BountyBadDescription();
/// @notice Submissions are capped at 2,000 bytes.
error BountySubmissionTooLong();
/// @notice The deadline must be 1 to 180 days away.
error BountyBadDeadline();
/// @notice The bounty is not Open.
error BountyNotOpen(uint256 id);
/// @notice Submissions and votes closed at the deadline.
error BountyDeadlinePassed();
/// @notice The deadline has not passed yet.
error BountyDeadlineNotPassed();
/// @notice The 2-day dispute period after the deadline runs until `endsAt`.
error BountyDisputeActive(uint256 endsAt);
/// @notice Only the creator may complete before `opensAt` (deadline + 32 days).
error BountyGracePeriodActive(uint256 opensAt);
/// @notice The creator may not enter their own bounty.
error BountyCreatorCannotSubmit();
/// @notice The creator may not vote on their own bounty.
error BountyCreatorCannotVote();
/// @notice Entrants may not vote on the bounty they entered.
error BountySubmitterCannotVote();
/// @notice One entry per address per bounty.
error BountyAlreadySubmitted();
/// @notice One vote per address per bounty.
error BountyAlreadyVoted();
/// @notice 100 entries is the maximum.
error BountyMaxSubmissions();
/// @notice Entering needs 5,000e18 veSEND, voting 10,000e18 (min of snapshot and now).
error BountyInsufficientPower(uint256 power, uint256 needed);
/// @notice The bounty has no entries.
error BountyNoSubmissions();
/// @notice No entry reached 30,000e18 votes from 3 voters.
error BountyQuorumNotMet(uint256 topVotes, uint256 topVoters);
/// @notice An entry qualifies to win; complete the bounty instead.
error BountyWinnerExists();
/// @notice Only the creator or the diamond owner may cancel.
error BountyNotCreatorOrOwner();
/// @notice Cancelling opens at `opensAt` (24 h after creation, less for short bounties).
error BountyCancelTooEarly(uint256 opensAt);
/// @notice A bounty with entries cannot be cancelled (the work is on chain).
error BountyHasSubmissions();
/// @notice The stale refund opens at `opensAt`.
error BountyRefundTooEarly(uint256 opensAt);
/// @notice The owner's force-cancel opens at `opensAt` (deadline + 7 days).
error BountyForceCancelTooEarly(uint256 opensAt);
/// @notice The minimum reward must be above 0 and at most 1 ETH (10,000,000 SEND).
error BountyBadMinReward();

/// @notice Events of the bounty module, emitted by its facets.
interface ITgBountyEvents {
    event BountyCreated(
        uint256 indexed id, address indexed creator, uint256 rewardToken, uint256 reward, uint256 deadline, string description
    );
    event BountySubmitted(uint256 indexed id, uint256 indexed submission, address indexed submitter, string content);
    event BountyVoted(uint256 indexed id, uint256 indexed submission, address indexed voter, uint256 power);
    event BountyCompleted(uint256 indexed id, uint256 indexed submission, address indexed winner, uint256 reward);
    /// @dev `how`: 0 creator/owner cancel, 1 stale refund, 2 owner emergency cancel, 3 owner force cancel.
    event BountyRefunded(uint256 indexed id, address indexed creator, uint256 reward, uint8 how);
    event BountyMinRewardSet(uint256 indexed token, uint256 minReward);
}

/**
 * @title LibSendBounty
 * @notice Storage and shared rules of the bounty module, the port of
 *         the original MemeBountyBoard: bounties funded in ETH or SEND, text or
 *         URI entries, veSEND-weighted voting, payout to the top entry.
 * @dev    Ported from the original `MemeBountyBoard`. Rewards sit in the module escrow
 *         and are counted per bounty, so no other module's funds are ever
 *         paid out here.
 */
library LibSendBounty {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.bounty")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xec3c2673fce34d83004377ed8f01fb177035e38b522450ae924d293a20159e00;

    bytes32 internal constant MODULE = "farms.bounty";

    // the original `MemeBountyBoard`
    // Robinhood calibration: the source's veTokens bars x10 (same share of supply).
    uint256 internal constant MIN_VOTE_BALANCE = 10_000 ether; // :68, 1,000
    uint256 internal constant MIN_DEADLINE_DURATION = 1 days; // :69
    uint256 internal constant MIN_COMPLETION_VOTES = 30_000e18; // :70, 3,000
    uint256 internal constant MIN_UNIQUE_VOTERS = 3; // :71
    uint256 internal constant DISPUTE_PERIOD = 2 days; // :85
    uint256 internal constant TOP_FREEZE_WINDOW = 1 days; // :90
    uint256 internal constant GRACE_PERIOD = 30 days; // :91
    uint256 internal constant MAX_SUBMISSIONS_PER_BOUNTY = 100; // :92
    uint256 internal constant MIN_SUBMIT_BALANCE = 5_000 ether; // :93, 500
    uint256 internal constant MAX_DEADLINE_DURATION = 180 days; // :94
    uint256 internal constant SNAPSHOT_LOOKBACK = 250 * 12 seconds; // :103-104, 3,000 s
    uint256 internal constant DEFAULT_MIN_REWARD = 0.001 ether; // :106
    uint256 internal constant MAX_MIN_REWARD = 1 ether; // :380
    /// @dev Port choice: the source paid ETH only. SEND rewards get their own
    ///      floor, the ETH ones at 10,000,000 SEND per ETH: 10,000 SEND
    ///      (0.001 ETH), settable up to 10,000,000 SEND (1 ETH).
    uint256 internal constant DEFAULT_MIN_REWARD_SEND = 10_000 ether;
    uint256 internal constant MAX_MIN_REWARD_SEND = 10_000_000 ether;
    uint256 internal constant MIN_CANCEL_DELAY = 24 hours; // :115
    uint256 internal constant EMERGENCY_FORCE_CANCEL_DELAY = 7 days; // :125
    uint256 internal constant MAX_TEXT_BYTES = 2000; // :424, :458

    enum Status {
        Open,
        Completed,
        Cancelled
    }

    struct Bounty {
        address creator;
        string description;
        uint256 rewardToken; // LibLedger.ETH or LibLedger.SEND
        uint256 reward; // held in escrow
        uint64 deadline;
        uint64 createdAt;
        uint64 snapshotTimestamp; // creation - 3,000 s
        Status status;
        address winner;
        uint256 winningSubmission;
        uint256 submissionCount;
        uint256 totalVotes;
        uint256 uniqueVoters;
        uint256 topSubmission;
        uint256 topVotes;
    }

    struct Submission {
        address submitter;
        string content; // text, or an IPFS hash / URL
        uint256 votes;
        uint256 voters;
        uint64 submittedAt;
    }

    struct VoteRecord {
        bool voted;
        uint256 submission;
        uint256 power;
    }

    /// @custom:storage-location erc7201:send.farms.bounty
    struct Storage {
        bool initialized;
        mapping(uint256 => uint256) minReward; // per reward currency
        Bounty[] bounties;
        mapping(uint256 => Submission[]) submissions;
        mapping(uint256 => mapping(address => VoteRecord)) votes;
        mapping(uint256 => mapping(address => bool)) hasSubmitted;
        mapping(address => uint256[]) createdBy;
        mapping(address => uint256[]) enteredBy;
        mapping(address => uint256[]) votedBy;
        mapping(uint256 => uint256) escrowed; // per currency, held for Open bounties
        mapping(uint256 => uint256) totalPaidOut;
        mapping(uint256 => uint256) totalRefunded;
        uint256 totalPosted;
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

    function bounty(uint256 id) internal view returns (Bounty storage b) {
        Storage storage st = s();
        if (id >= st.bounties.length) revert BountyUnknown(id);
        b = st.bounties[id];
    }

    /// @dev min(power at the snapshot, power now) — the original `MemeBountyBoard`.
    function powerOf(address account, uint256 snapshot) internal view returns (uint256) {
        IVotingPower vp = IVotingPower(address(this));
        uint256 historical = vp.stakeVotingPowerAt(account, snapshot);
        uint256 live = vp.stakeVotingPower(account);
        return historical < live ? historical : live;
    }

    /// @dev True iff the top entry clears both payout gates (the original `MemeBountyBoard`).
    function topQualified(uint256 id, Bounty storage b) internal view returns (bool) {
        if (b.submissionCount == 0) return false;
        return b.topVotes >= MIN_COMPLETION_VOTES && s().submissions[id][b.topSubmission].voters >= MIN_UNIQUE_VOTERS;
    }

    /// @dev Ends an Open bounty and returns its reward to the creator.
    function refund(uint256 id, Bounty storage b, uint8 how) internal {
        Storage storage st = s();
        b.status = Status.Cancelled;
        uint256 reward = b.reward;
        st.escrowed[b.rewardToken] -= reward;
        st.totalRefunded[b.rewardToken] += reward;
        LibLedger.move(escrow(), b.creator, b.rewardToken, reward);
        emit ITgBountyEvents.BountyRefunded(id, b.creator, reward, how);
    }

    /// @dev The cancel delay, shortened for short bounties (V2-GOV-09, :740-747).
    function cancelOpensAt(Bounty storage b) internal view returns (uint256) {
        uint256 duration = uint256(b.deadline) - b.createdAt;
        uint256 delay = MIN_CANCEL_DELAY;
        if (duration < MIN_CANCEL_DELAY + 1 hours) delay = duration > 1 hours ? duration - 1 hours : 0;
        return uint256(b.createdAt) + delay;
    }
}
