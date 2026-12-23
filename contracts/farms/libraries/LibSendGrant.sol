// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../../interfaces/IVotingPower.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";

/// @notice `id` is not a proposal.
error GrantUnknownProposal(uint256 id);
/// @notice The recipient may not be address(0).
error GrantZeroAddress();
/// @notice A proposer cannot name themselves as the recipient.
error GrantProposerIsRecipient();
/// @notice The proposer's 1-day cooldown runs until `readyAt`.
error GrantCooldownActive(uint256 readyAt);
/// @notice A grant needs 1 to 10 milestones, in release order.
error GrantBadMilestones();
/// @notice A milestone must pay something.
error GrantEmptyMilestone(uint256 index);
/// @notice Milestone `index` pays `amount` of `asset` (1 = ETH, 2 = SEND), under
///         the per-milestone minimum: 0.01 ETH, or 100,000 SEND.
error GrantMilestoneTooSmall(uint256 index, uint256 asset, uint256 amount, uint256 minimum);
/// @notice The ask is above 30% of the pot's unreserved `asset` (1 = ETH, 2 = SEND).
error GrantAmountTooLarge(uint256 asset, uint256 amount, uint256 cap);
/// @notice 50 proposals are already active.
error GrantTooManyActive();
/// @notice Descriptions are capped at 2,000 bytes.
error GrantDescriptionTooLong();
/// @notice Proposers must hold live veSEND (a running staking lock).
error GrantNoStake();
/// @notice The proposal is not Active.
error GrantNotActive(uint256 id);
/// @notice The proposal is not Approved.
error GrantNotApproved(uint256 id);
/// @notice Voting opens 1 day after creation, at `opensAt`.
error GrantVotingNotStarted(uint256 opensAt);
/// @notice Voting closed at the deadline.
error GrantVotingEnded();
/// @notice Voting is still open.
error GrantVotingNotEnded();
/// @notice One vote per address per proposal.
error GrantAlreadyVoted();
/// @notice The proposer may not vote on their own proposal.
error GrantProposerCannotVote();
/// @notice The voter had no veSEND at the snapshot (or has none now).
error GrantNoVotingPower();
/// @notice Total votes missed the absolute or the 10% quorum.
error GrantQuorumNotMet(uint256 votes, uint256 needed);
/// @notice Fewer than 3 addresses voted.
error GrantTooFewVoters(uint256 voters);
/// @notice Only the proposer or the diamond owner may cancel.
error GrantNotAuthorized();
/// @notice The next milestone opens at `readyAt` for this caller.
error GrantMilestoneNotReady(uint256 readyAt);
/// @notice The next milestone's 30-day payment window closed; lapse the grant.
error GrantMilestoneExpired(uint256 expiredAt);
/// @notice The next milestone's payment window is still open.
error GrantNotExpired(uint256 expiresAt);
/// @notice The 30%-per-30-days cap on `asset` would be exceeded.
error GrantRollingCapExceeded(uint256 asset, uint256 rolling, uint256 amount, uint256 cap);
/// @notice 500 payments sit in the rolling window; wait for the oldest to age out.
error GrantRollingBufferFull();
/// @notice The proposal could still be finalized, so it cannot be lapsed as stale.
error GrantCanFinalize(uint256 id);
/// @notice A cancellation of this approved grant is already queued.
error GrantCancelPending(uint256 id, uint256 readyAt);
/// @notice No cancellation is queued for this grant.
error GrantNoCancelPending(uint256 id);
/// @notice The queued cancellation becomes executable at `readyAt`.
error GrantCancelNotReady(uint256 readyAt);
/// @notice The queued cancellation's 7-day execution window closed.
error GrantCancelExpired(uint256 expiredAt);
/// @notice The queued cancellation was proposed by a previous diamond owner.
error GrantCancelStale(address proposedBy);
/// @notice Funding needs a non-zero amount.
error GrantZeroAmount();

/// @notice Events of the grant module, emitted by its facets.
interface ITgGrantEvents {
    event GrantFunded(address indexed funder, uint256 eth, uint256 send);
    event GrantProposed(
        uint256 indexed id, address indexed proposer, address indexed recipient, uint256 eth, uint256 send, string description
    );
    event GrantVoted(uint256 indexed id, address indexed voter, bool support, uint256 power);
    event GrantApproved(uint256 indexed id, uint256 votesFor, uint256 votesAgainst);
    event GrantRejected(uint256 indexed id, uint256 votesFor, uint256 votesAgainst, bool unfundable);
    event GrantMilestonePaid(uint256 indexed id, uint256 indexed index, address indexed recipient, uint256 eth, uint256 send);
    event GrantExecuted(uint256 indexed id);
    event GrantCancelled(uint256 indexed id, address indexed by);
    event GrantLapsed(uint256 indexed id);
    event GrantCancelApprovedProposed(uint256 indexed id, uint256 readyAt);
    event GrantCancelApprovedAborted(uint256 indexed id);
    event GrantDepositRefunded(uint256 indexed id, address indexed proposer, uint256 amount);
    event GrantDepositForfeited(uint256 indexed id, address indexed proposer, uint256 amount);
}

/**
 * @title LibSendGrant
 * @notice Storage and shared rules of the grant module, the port of the original *         CommunityGrants: veSEND holders vote grants out of a community
 *         pot of ledger ETH and SEND, paid in milestones.
 * @dev    Ported from the original `CommunityGrants`. The pot is counted here
 *         (`potEth`, `potSend`), never read from a ledger balance, so a
 *         grant can only ever spend what was funded into this module.
 */
library LibSendGrant {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.grant")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x14b03567c126afe6fbe82e2a2bdbbca162121f346dac6dcfa10d60aa5d9e4b00;

    /// @dev Pause key, reentrancy lock and escrow name of the module.
    bytes32 internal constant MODULE = "farms.grant";

    // ------------------------------------------------------------------
    // numbers (the original `CommunityGrants`)
    // ------------------------------------------------------------------

    // Robinhood calibration: tokens amounts x10 (same share of supply).
    uint256 internal constant PROPOSAL_FEE = 420_690 ether; // :72, 42,069 tokens
    uint256 internal constant VOTING_PERIOD = 7 days; // :117
    uint256 internal constant PROPOSAL_COOLDOWN = 1 days; // :118
    uint256 internal constant EXECUTION_DEADLINE = 30 days; // :119
    uint256 internal constant PERMISSIONLESS_EXECUTION_DELAY = 3 days; // :120
    /// @dev The source's MIN_PROPOSAL_AMOUNT (:121, 0.01), now applied to the
    ///      ETH of EVERY milestone that pays ETH. Each payment takes a slot of
    ///      the rolling-cap ring, so dust milestones must not be able to fill it.
    uint256 internal constant MIN_MILESTONE_ETH = 0.01 ether;
    /// @dev Port choice: the SEND of every milestone that pays SEND.
    ///      0.01 ETH (MIN_MILESTONE_ETH) at 10,000,000 SEND per ETH.
    uint256 internal constant MIN_MILESTONE_SEND = 100_000 ether;
    uint256 internal constant MIN_QUORUM_BPS = 1000; // :122
    uint256 internal constant MIN_ABSOLUTE_QUORUM = 40_000e18; // :134, 4,000 veTokens
    uint256 internal constant MAX_GRANT_PERCENT_BPS = 5000; // :135
    uint256 internal constant MAX_ACTIVE_PROPOSALS = 50; // :144
    uint256 internal constant VOTING_DELAY = 1 days; // :146
    uint256 internal constant SNAPSHOT_LOOKBACK = 1 hours; // :153
    uint256 internal constant EXECUTION_DELAY = 1 days; // :155
    uint256 internal constant MIN_UNIQUE_VOTERS = 3; // :157
    uint256 internal constant ROLLING_WINDOW = 30 days; // :165
    uint256 internal constant MAX_ROLLING_DISBURSEMENT_BPS = 3000; // :166
    // MAX_DISBURSEMENTS (:168) was 100 slots for one payment per grant. Here a
    // grant pays up to MAX_MILESTONES times, so the ring holds one window's
    // payments of MAX_ACTIVE_PROPOSALS grants x MAX_MILESTONES milestones (500);
    // a ring of N slots holds N - 1 entries.
    uint256 internal constant CANCEL_APPROVED_TIMELOCK = 24 hours; // :195
    uint256 internal constant TIMELOCK_GRACE = 7 days; // the original `TimelockAdmin` execution window
    uint256 internal constant MAX_DESCRIPTION_BYTES = 2000; // :310
    uint256 internal constant BPS = 10_000;
    /// @dev Port addition: a grant pays in at most 10 milestones, the last at
    ///      most 365 days after the vote closes.
    uint256 internal constant MAX_MILESTONES = 10;
    uint256 internal constant MAX_MILESTONE_OFFSET = 365 days;
    /// @dev Payments the rolling window can hold, and the ring's slot count.
    uint256 internal constant MAX_ROLLING_PAYMENTS = MAX_ACTIVE_PROPOSALS * MAX_MILESTONES; // 500
    uint256 internal constant MAX_DISBURSEMENTS = MAX_ROLLING_PAYMENTS + 1;

    /// @dev Asset tags used in errors and the rolling-cap buffers.
    uint256 internal constant ASSET_ETH = 1;
    uint256 internal constant ASSET_SEND = 2;

    enum Status {
        Active,
        Approved,
        Rejected,
        Executed,
        Cancelled,
        Lapsed
    }

    /// @notice One payment of a grant, `releaseAfter` seconds after the vote closes.
    struct MilestonePlan {
        uint256 eth;
        uint256 send;
        uint64 releaseAfter;
    }

    struct Milestone {
        uint256 eth;
        uint256 send;
        uint64 releaseAfter;
        uint64 paidAt; // 0 until paid
    }

    struct Proposal {
        address proposer;
        address recipient;
        string description;
        uint256 ethTotal;
        uint256 sendTotal;
        uint256 ethPaid;
        uint256 sendPaid;
        uint256 votesFor;
        uint256 votesAgainst;
        uint256 uniqueVoters;
        uint256 snapshotTotalPower; // stakeTotalVotingPowerAt(snapshotTimestamp)
        uint256 ethCap; // per-grant caps locked at creation (DEEP-GOV-09)
        uint256 sendCap;
        uint256 potEthAtFinalize; // rolling-cap denominators (D-CG-M1)
        uint256 potSendAtFinalize;
        uint64 createdAt;
        uint64 deadline;
        uint64 snapshotTimestamp;
        uint64 cancelReadyAt; // queued cancel of an Approved grant, 0 if none
        address cancelProposedBy;
        uint8 milestoneCount;
        uint8 milestonesPaid;
        Status status;
        bool depositSettled; // the held half of the fee was refunded or forfeited
    }

    struct Vote {
        bool voted;
        bool support;
        uint256 power;
    }

    /// @dev H-07 / DEEP-GOV-05 ring buffer of payments inside the rolling window
    ///      (MAX_DISBURSEMENTS slots, MAX_ROLLING_PAYMENTS entries).
    struct Ring {
        mapping(uint256 => uint256) timestamps;
        mapping(uint256 => uint256) amounts;
        uint256 head;
        uint256 tail;
        uint256 rolling;
    }

    /// @custom:storage-location erc7201:send.farms.grant
    struct Storage {
        bool initialized;
        Proposal[] proposals;
        mapping(uint256 => Milestone[]) milestones;
        mapping(uint256 => mapping(address => Vote)) votes;
        mapping(address => uint256) lastProposalAt;
        mapping(address => uint256[]) proposalsOf;
        mapping(address => uint256[]) grantsTo;
        uint256 activeCount;
        // the pot, all held in the module escrow
        uint256 potEth;
        uint256 potSend;
        uint256 reservedEth; // unpaid milestones of Approved grants
        uint256 reservedSend;
        uint256 heldDeposits; // refundable halves of proposal fees (SEND)
        // lifetime totals
        uint256 fundedEth;
        uint256 fundedSend;
        uint256 grantedEth;
        uint256 grantedSend;
        uint256 feesCollected;
        Ring ethRing;
        Ring sendRing;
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

    function proposal(uint256 id) internal view returns (Proposal storage p) {
        Storage storage st = s();
        if (id >= st.proposals.length) revert GrantUnknownProposal(id);
        p = st.proposals[id];
    }

    // ------------------------------------------------------------------
    // voting power (VotePowerOracle: min(snapshot, live))
    // ------------------------------------------------------------------

    /// @dev Ported from the original `CommunityGrants`: power is the smaller of
    ///      the snapshot and the live reading, so a stake taken after the
    ///      snapshot counts 0 and an expired lock counts 0.
    function powerOf(address voter, uint256 snapshot) internal view returns (uint256) {
        IVotingPower vp = IVotingPower(address(this));
        uint256 historical = vp.stakeVotingPowerAt(voter, snapshot);
        uint256 live = vp.stakeVotingPower(voter);
        return historical < live ? historical : live;
    }

    /// @dev The four conditions under which `grantFinalize` reverts
    ///      (the original `CommunityGrants`, mirrored by :952-955).
    function quorumMet(Proposal storage p) internal view returns (bool) {
        uint256 totalVotes = p.votesFor + p.votesAgainst;
        return p.snapshotTotalPower != 0 && totalVotes >= MIN_ABSOLUTE_QUORUM
            && totalVotes * BPS >= MIN_QUORUM_BPS * p.snapshotTotalPower && p.uniqueVoters >= MIN_UNIQUE_VOTERS;
    }

    // ------------------------------------------------------------------
    // deposit settlement
    // ------------------------------------------------------------------

    function refundableHalf() internal pure returns (uint256) {
        return PROPOSAL_FEE - PROPOSAL_FEE / 2;
    }

    /// @dev Returns the held half of the proposal fee to the proposer.
    function refundDeposit(uint256 id, Proposal storage p) internal {
        if (p.depositSettled) return;
        p.depositSettled = true;
        uint256 amount = refundableHalf();
        s().heldDeposits -= amount;
        LibLedger.move(escrow(), p.proposer, LibLedger.SEND, amount);
        emit ITgGrantEvents.GrantDepositRefunded(id, p.proposer, amount);
    }

    /// @dev Sends the held half of the proposal fee to the treasury.
    function forfeitDeposit(uint256 id, Proposal storage p) internal {
        if (p.depositSettled) return;
        p.depositSettled = true;
        uint256 amount = refundableHalf();
        s().heldDeposits -= amount;
        LibLedger.move(escrow(), LibGuard.treasury(), LibLedger.SEND, amount);
        emit ITgGrantEvents.GrantDepositForfeited(id, p.proposer, amount);
    }

    /// @dev Frees what an Approved grant still had reserved.
    function releaseReservation(Proposal storage p) internal {
        Storage storage st = s();
        st.reservedEth -= p.ethTotal - p.ethPaid;
        st.reservedSend -= p.sendTotal - p.sendPaid;
    }

    // ------------------------------------------------------------------
    // rolling disbursement window (the original `CommunityGrants`)
    // ------------------------------------------------------------------

    function cutoff() internal view returns (uint256) {
        return block.timestamp > ROLLING_WINDOW ? block.timestamp - ROLLING_WINDOW : 0;
    }

    /// @dev Ported from the original `CommunityGrants`.
    function prune(Ring storage r) internal returns (uint256) {
        uint256 cut = cutoff();
        uint256 head = r.head;
        uint256 tail = r.tail;
        while (head != tail) {
            if (r.timestamps[head] >= cut) break;
            r.rolling -= r.amounts[head];
            delete r.timestamps[head];
            delete r.amounts[head];
            head = (head + 1) % MAX_DISBURSEMENTS;
        }
        r.head = head;
        return r.rolling;
    }

    /// @dev Ported from the original `CommunityGrants` (read-only projection).
    function rollingView(Ring storage r) internal view returns (uint256 disbursed) {
        uint256 cut = cutoff();
        uint256 head = r.head;
        uint256 tail = r.tail;
        disbursed = r.rolling;
        while (head != tail) {
            if (r.timestamps[head] >= cut) break;
            disbursed -= r.amounts[head];
            head = (head + 1) % MAX_DISBURSEMENTS;
        }
    }

    /// @dev Ported from the original `CommunityGrants`, including the
    ///      DEEP-GOV-05 refusal to evict an entry still inside the window.
    function record(Ring storage r, uint256 amount) internal {
        uint256 tail = r.tail;
        uint256 nextTail = (tail + 1) % MAX_DISBURSEMENTS;
        if (nextTail == r.head) {
            if (r.timestamps[r.head] >= cutoff()) revert GrantRollingBufferFull();
            r.rolling -= r.amounts[r.head];
            delete r.timestamps[r.head];
            delete r.amounts[r.head];
            r.head = (r.head + 1) % MAX_DISBURSEMENTS;
        }
        r.timestamps[tail] = block.timestamp;
        r.amounts[tail] = amount;
        r.tail = nextTail;
        r.rolling += amount;
    }

    /// @dev The per-grant cap: 30% of the unreserved pot
    ///      (min(MAX_GRANT_PERCENT_BPS, MAX_ROLLING_DISBURSEMENT_BPS),
    ///      the original `CommunityGrants`).
    function capOf(uint256 pot, uint256 reserved) internal pure returns (uint256) {
        uint256 available = pot > reserved ? pot - reserved : 0;
        uint256 capBps =
            MAX_GRANT_PERCENT_BPS < MAX_ROLLING_DISBURSEMENT_BPS ? MAX_GRANT_PERCENT_BPS : MAX_ROLLING_DISBURSEMENT_BPS;
        return (available * capBps) / BPS;
    }
}
