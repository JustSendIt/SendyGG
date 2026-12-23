// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Where a launch escrow stands.
enum RugEscrowStatus {
    None,
    Active, // promises in force; tranches release on schedule
    Breached, // a broken promise was confirmed; the rest is held for backers
    Refunding, // the refund split is posted; backers claim
    Closed // everything is paid out
}

/// @notice A promise published at opening: the named holders together keep
///         at least `minBps` of ledger id `id` (SEND, or a pool's LP shares)
///         until the window ends.
struct RugEscrowCovenantInput {
    uint256 id;
    uint16 minBps;
    address[] holders;
}

/// @notice The terms a team opens an escrow with.
struct RugEscrowTerms {
    string name; // the launch, 1 to 48 bytes
    uint256 asset; // what is escrowed: ledger ETH, SEND or LP shares
    uint256 principal;
    uint256 window; // how long the promises bind: 7 to 365 days
    uint256 tranches; // the principal releases in 1 to 12 equal steps over the window
    address refunder; // posts the backers' split after a breach (not the team)
}

/// @notice A launch escrow with its live numbers.
struct RugEscrowView {
    uint256 id;
    string name;
    address creator;
    address refunder; // posts the backers' refund split after a breach
    RugEscrowStatus status;
    uint256 asset; // the ledger id escrowed: ETH, SEND or LP shares
    uint256 principal;
    uint256 released; // paid out to the team so far (fees included)
    uint256 feesPaid; // the treasury's part of `released`
    uint256 seized; // what was still held when the breach was confirmed (0 before)
    uint256 refunded; // paid to backers
    uint256 openedAt;
    uint256 windowEnd;
    uint256 deadline; // to post the split while Breached; to claim while Refunding
    uint256 tranches;
    uint256 milestones; // tranches the refunder unlocked early
    uint256 pendingFlags;
    uint256 cleanFeeBps; // fixed at opening
    bytes32 refundRoot;
    uint256 refundTotalWeight;
    uint256 vested; // released by schedule and milestones so far (live)
    uint256 releasable; // vested − released, while Active
    uint256 held; // still in the escrow
    uint256 nextUnlockAt; // when the next tranche vests (0 when none will)
}

/// @notice One published promise with its live measurement.
struct RugEscrowCovenantView {
    uint256 index;
    uint256 id; // the ledger id watched
    uint256 minBps;
    uint256 snapshotSupply; // its supply at opening
    address[] holders;
    uint256 held; // what the holders hold now
    uint256 supply; // the measure: the smaller of the supply now and at opening
    uint256 currentBps;
    bool breachedNow;
    uint256 flaggedAt; // 0 when not flagged
    uint256 confirmFrom; // the cure window ends: from here on a confirm that finds it broken breaches
    uint256 curedAt; // when a cure was started (0: none)
    uint256 cureMatureAt; // when a confirm that still finds it kept cures the flag (0: no cure started)
}

/// @notice A launch at a glance: its escrow and what its promises lock.
struct RugEscrowReport {
    uint256 id;
    string name;
    RugEscrowStatus status;
    address creator;
    address refunder;
    uint256 asset;
    uint256 principal;
    uint256 stillHeld; // in the escrow now
    uint256 releasedToTeam; // net of fees
    uint256 refundedToBackers;
    uint256 releasableNow;
    uint256 claimableByBackers; // left for backers to claim, while Refunding
    uint256 windowEnd;
    uint256 nextUnlockAt;
    uint256 tranchesVested;
    uint256 tranches;
    uint256 milestonesApproved;
    uint256 covenants;
    uint256 breachedNow; // promises broken at this moment
    uint256 flagged; // flags waiting to be confirmed or cured
    uint256 curing; // of those, how many have a cure underway
    int256 tightestHeadroomBps; // the smallest (current − promised) bps over the promises
    bool insured; // Active with the window open: a broken promise can still be flagged
    uint256 deadline;
}

struct RugEscrowConfigView {
    uint256 minWindow;
    uint256 maxWindow;
    uint256 cureWindow;
    uint256 cureHold;
    uint256 rootWindow;
    uint256 claimWindow;
    uint256 maxCovenants;
    uint256 maxHolders;
    uint256 maxTranches;
    uint256 maxCleanFeeBps;
    uint256 maxNameBytes;
    bool openingsEnabled;
    uint256 cleanFeeBps;
    address escrow;
    string trustModel;
}

error RugEscrowAlreadyInitialized();
error RugEscrowOpeningsClosed();
error RugEscrowZeroAmount();
error RugEscrowPrincipalTooLarge();
/// @notice Escrows hold ETH, SEND or LP shares; promises watch SEND or LP shares.
error RugEscrowBadAsset(uint256 id);
/// @notice A launch name is 1 to 48 bytes.
error RugEscrowBadName();
/// @notice The promise window is 7 to 365 days.
error RugEscrowWindowOutOfRange(uint256 window);
/// @notice The principal releases in 1 to 12 tranches.
error RugEscrowTranchesOutOfRange(uint256 tranches);
error RugEscrowZeroAddress();
/// @notice The team cannot apportion its own refunds.
error RugEscrowRefunderIsCreator();
error RugEscrowCovenantCountOutOfRange(uint256 count);
error RugEscrowHolderCountOutOfRange(uint256 count);
error RugEscrowDuplicateHolder(address holder);
error RugEscrowMinBpsOutOfRange(uint256 minBps);
error RugEscrowEmptySupply(uint256 id);
/// @notice A promise already broken at opening insures nothing.
error RugEscrowBornBreached(uint256 index, uint256 currentBps, uint256 minBps);
error RugEscrowUnknown(uint256 escrowId);
error RugEscrowWrongStatus(RugEscrowStatus expected, RugEscrowStatus actual);
/// @notice Promises bind until the window ends; a breach after it cannot be flagged.
error RugEscrowWindowClosed(uint256 windowEnd);
error RugEscrowCovenantIndexOutOfRange(uint256 index);
error RugEscrowAlreadyFlagged(uint256 index);
error RugEscrowNotFlagged(uint256 index);
/// @notice The promise holds right now.
error RugEscrowCovenantSatisfied(uint256 currentBps, uint256 minBps);
/// @notice A flag is confirmed only after the three-day cure window.
error RugEscrowCureWindowOpen(uint256 confirmFrom);
/// @notice A cure starts only while the promise is kept.
error RugEscrowCovenantBroken(uint256 currentBps, uint256 minBps);
/// @notice A cure is already underway; starting it again would not move its clock.
error RugEscrowAlreadyCuring(uint256 index, uint256 matureAt);
/// @notice The promise holds now, but a holding seen once proves nothing: start a cure and keep it a day.
error RugEscrowCureNotStarted(uint256 index);
/// @notice The cure has not been kept for a whole day after the cure window yet.
error RugEscrowCureNotMature(uint256 matureAt);
/// @notice A flag is waiting to be confirmed or cured; nothing is released meanwhile.
error RugEscrowFlagsPending(uint256 count);
error RugEscrowNothingToRelease();
error RugEscrowNotRefunder(address caller);
/// @notice The last tranche always waits for the window's end.
error RugEscrowNoMilestoneLeft();
error RugEscrowDeadlinePassed(uint256 deadline);
error RugEscrowDeadlineNotReached(uint256 deadline);
error RugEscrowZeroRoot();
error RugEscrowZeroWeight();
error RugEscrowAlreadyClaimed(uint256 index);
error RugEscrowInvalidProof();
error RugEscrowNothingToClaim();
/// @notice The release fee is at most 10%.
error RugEscrowFeeTooHigh(uint256 bps);
error RugEscrowNothingToSweep();

/// @notice Events of the launch escrow.
interface IRugEscrowEvents {
    event RugEscrowOpened(
        uint256 indexed escrowId,
        address indexed creator,
        uint256 indexed asset,
        uint256 principal,
        uint256 windowEnd,
        uint256 tranches,
        address refunder,
        uint256 cleanFeeBps,
        string name
    );
    event RugEscrowCovenantPublished(
        uint256 indexed escrowId,
        uint256 indexed index,
        uint256 indexed id,
        uint256 minBps,
        uint256 snapshotSupply,
        uint256 openBps,
        address[] holders
    );
    event RugEscrowMilestoneApproved(uint256 indexed escrowId, uint256 milestones);
    event RugEscrowReleased(uint256 indexed escrowId, address indexed creator, uint256 toCreator, uint256 fee);
    event RugEscrowFlagged(uint256 indexed escrowId, uint256 indexed index, address indexed flagger, uint256 currentBps);
    event RugEscrowCured(uint256 indexed escrowId, uint256 indexed index, uint256 currentBps);
    event RugEscrowBreached(uint256 indexed escrowId, uint256 indexed index, uint256 currentBps, uint256 seized);
    event RugEscrowCureStarted(uint256 indexed escrowId, uint256 indexed index, uint256 curedAt, uint256 matureAt);
    event RugEscrowRefundRootPosted(uint256 indexed escrowId, bytes32 root, uint256 totalWeight, uint256 claimDeadline);
    event RugEscrowRefundClaimed(uint256 indexed escrowId, uint256 indexed index, address indexed account, uint256 amount);
    event RugEscrowReclaimedOnSilence(uint256 indexed escrowId, address indexed creator, uint256 amount);
    event RugEscrowRemainderSwept(uint256 indexed escrowId, address indexed creator, uint256 amount);
    event RugEscrowOpeningsSet(bool enabled);
    event RugEscrowCleanFeeSet(uint256 bps);
    event RugEscrowStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibFrRugEscrow
 * @notice State and rules of the launch escrow. A launch's team escrows its
 *         own ETH, SEND or LP shares and publishes, at the same moment and
 *         for good, promises the chain can check: "these holders keep at
 *         least this share of SEND (or of the pool's LP shares) until the
 *         window ends". The principal releases to the team in tranches over
 *         the window (or earlier, tranche by tranche, as the refunder
 *         approves milestones). If a promise breaks, anyone flags it; from
 *         three days later, anyone confirms it whenever it is found broken,
 *         and what the escrow still holds is seized for the launch's
 *         backers, split as the refunder named at opening posts (a merkle
 *         root of weights).
 *
 *         Mending is two-step, like breaking: a cure starts while the
 *         promise is kept (`curedAt`), and clears the flag only when a
 *         confirm still finds it kept a whole day after the later of the
 *         cure's start and the end of the cure window. Throughout that day
 *         any confirm that finds the promise broken breaches, so a holding
 *         borrowed for one transaction (a loan repaid in the same call,
 *         liquidity added and removed) cannot cure; a second cure call
 *         cannot restart the clock; and a flag never goes stale: it ends
 *         cured or breached, and holds every release until then.
 * @dev    Trust, stated plainly: the chain proves the breach; it cannot say
 *         who backed the launch or by how much, so the split is the
 *         refunder's. If the refunder stays silent for 14 days, the seized
 *         principal returns to the team: a captured refunder can withhold a
 *         refund but never redirect it. Backers left unclaimed after 60 days
 *         also return to the team. The owner never touches a live escrow's
 *         money: it can only close new openings and set the release fee
 *         future escrows snapshot.
 *
 *         A holding is measured against the smaller of the id's supply now
 *         and at opening, so supply growth cannot push the team into breach
 *         and burns by others only raise its share. Ledger reads cannot fail,
 *         so unlike a token that stops answering, a promise is always readable.
 *         A team that means to stake or lock what it promised must list that
 *         module's escrow among the holders at opening (and that escrow
 *         counts everyone's deposits).
 */
library LibFrRugEscrow {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.rugEscrow")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xa372c50eabdb0d9cdc190d6dca453aa74fbb01e3d4a0dcb27ea34005f1c0d400;

    bytes32 internal constant MODULE = "frontier.rugEscrow";

    uint256 internal constant BPS = 10_000;
    /// @dev The flag-to-confirm gap, and the team's chance to mend.
    uint256 internal constant CURE_WINDOW = 3 days;
    /// @dev How long a mended promise must be seen kept, after the cure window,
    ///      before a confirm clears the flag: a whole day in which any confirm
    ///      that finds it broken breaches, so a holding that lasts one
    ///      transaction can never cure.
    uint256 internal constant CURE_HOLD = 1 days;
    /// @dev The refunder's time to post the split after a breach.
    uint256 internal constant ROOT_WINDOW = 14 days;
    /// @dev The backers' time to claim once the split is posted.
    uint256 internal constant CLAIM_WINDOW = 60 days;
    /// @dev Shorter than the cure window plus slack, a breach could never be confirmed in time.
    uint256 internal constant MIN_WINDOW = 7 days;
    uint256 internal constant MAX_WINDOW = 365 days;
    uint256 internal constant MAX_COVENANTS = 4;
    uint256 internal constant MAX_HOLDERS = 10;
    uint256 internal constant MAX_TRANCHES = 12;
    uint256 internal constant MAX_CLEAN_FEE_BPS = 1_000;
    uint256 internal constant MAX_NAME_BYTES = 48;

    string internal constant TRUST_MODEL = "A broken promise is proven on chain from present ledger balances. Who backed the launch, and by how much,"
        " is posted by the escrow's named refunder; if it never posts, the seized principal returns to the team."
        " The diamond never funds a refund.";

    struct Covenant {
        uint256 id;
        uint16 minBps;
        uint64 flaggedAt;
        uint64 curedAt; // when a cure was started while the promise was kept (0: none)
        uint256 snapshotSupply;
        address[] holders;
    }

    struct Escrow {
        address creator;
        uint64 openedAt;
        uint32 pendingFlags;
        address refunder;
        uint64 windowEnd;
        uint16 cleanFeeBps;
        uint8 tranches;
        uint8 milestones;
        RugEscrowStatus status;
        uint64 deadline;
        uint256 asset;
        uint128 principal;
        uint128 released;
        uint128 refunded;
        uint128 seized;
        uint256 feesPaid;
        bytes32 refundRoot;
        uint256 refundTotalWeight;
        string name;
    }

    /// @custom:storage-location erc7201:send.frontier.rugEscrow
    struct Storage {
        bool initialized;
        bool openingsEnabled;
        uint16 cleanFeeBps; // for escrows opened from now on
        uint256 count; // escrow ids run 1..count
        mapping(uint256 => Escrow) escrows;
        mapping(uint256 => Covenant[]) covenants;
        mapping(uint256 => mapping(uint256 => uint256)) claimed; // escrow => bitmap of refund leaves claimed
        mapping(address => uint256[]) byCreator;
        mapping(uint256 => uint256) held; // ledger id => what every escrow still holds of it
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

    function get(uint256 escrowId) internal view returns (Escrow storage e) {
        e = s().escrows[escrowId];
        if (e.status == RugEscrowStatus.None) revert RugEscrowUnknown(escrowId);
    }

    function requireStatus(Escrow storage e, RugEscrowStatus expected) internal view {
        if (e.status != expected) revert RugEscrowWrongStatus(expected, e.status);
    }

    function covenant(uint256 escrowId, uint256 index) internal view returns (Covenant storage c) {
        Covenant[] storage list = s().covenants[escrowId];
        if (index >= list.length) revert RugEscrowCovenantIndexOutOfRange(index);
        c = list[index];
    }

    function isLp(uint256 id) internal pure returns (bool) {
        return LibLedger.kindOf(id) == LibLedger.KIND_LP;
    }

    // ------------------------------------------------------------------
    // promises
    // ------------------------------------------------------------------

    /// @notice The holders' share of the id now, in bps of the smaller of
    ///         its supply now and at opening (0 when that is 0).
    function measure(Covenant storage c) internal view returns (uint256 held, uint256 supply, uint256 bps) {
        uint256 live = LibLedger.totalSupply(c.id);
        supply = live < c.snapshotSupply ? live : c.snapshotSupply;
        uint256 n = c.holders.length;
        for (uint256 i; i < n; ++i) {
            held += LibLedger.balanceOf(c.holders[i], c.id);
        }
        bps = supply == 0 ? 0 : (held * BPS) / supply;
    }

    /// @notice When a cure started at `c.curedAt` may clear the flag: one
    ///         whole day after the later of the cure's start and the end of
    ///         the cure window (0 when no cure was started).
    function cureMatureAt(Covenant storage c) internal view returns (uint256) {
        if (c.curedAt == 0) return 0;
        uint256 from = uint256(c.flaggedAt) + CURE_WINDOW;
        if (c.curedAt > from) from = c.curedAt;
        return from + CURE_HOLD;
    }

    // ------------------------------------------------------------------
    // the schedule
    // ------------------------------------------------------------------

    /// @notice Tranches vested now: by time (the last one only after the
    ///         window), plus the milestones approved (never the last one early).
    function vestedTranches(Escrow storage e) internal view returns (uint256 n, uint256 byTime) {
        uint256 total = e.tranches;
        if (block.timestamp > e.windowEnd) return (total, total);
        byTime = ((block.timestamp - e.openedAt) * total) / (uint256(e.windowEnd) - e.openedAt);
        if (byTime > total - 1) byTime = total - 1;
        n = byTime + e.milestones;
        if (n > total - 1) n = total - 1;
    }

    function vestedAmount(Escrow storage e) internal view returns (uint256) {
        (uint256 n,) = vestedTranches(e);
        if (n == e.tranches) return e.principal;
        return (uint256(e.principal) * n) / e.tranches;
    }

    /// @notice What `release` would pay out now (fee included).
    function releasable(Escrow storage e) internal view returns (uint256) {
        if (e.status != RugEscrowStatus.Active) return 0;
        return vestedAmount(e) - e.released;
    }

    /// @notice When the next tranche vests by time (0 when none will).
    function nextUnlockAt(Escrow storage e) internal view returns (uint256) {
        if (e.status != RugEscrowStatus.Active || block.timestamp > e.windowEnd) return 0;
        (uint256 n, uint256 byTime) = vestedTranches(e);
        if (n + 1 >= e.tranches) return uint256(e.windowEnd) + 1;
        uint256 window = uint256(e.windowEnd) - e.openedAt;
        // the first second at which (t − openedAt) × tranches / window reaches byTime + 1
        return e.openedAt + ((byTime + 1) * window + e.tranches - 1) / e.tranches;
    }

    /// @notice What the escrow still holds for this launch.
    function heldBy(Escrow storage e) internal view returns (uint256) {
        if (e.status == RugEscrowStatus.Active) return uint256(e.principal) - e.released;
        if (e.status == RugEscrowStatus.Closed) return 0;
        return uint256(e.seized) - e.refunded;
    }

    /// @dev Pays `amount` of the escrow's asset out of the module escrow.
    function pay(Escrow storage e, address to, uint256 amount) internal {
        if (amount == 0) return;
        s().held[e.asset] -= amount;
        LibLedger.move(escrow(), to, e.asset, amount);
    }

    // ------------------------------------------------------------------
    // refunds
    // ------------------------------------------------------------------

    /// @notice A backer's leaf: bound to this diamond and this escrow, double-hashed.
    function leaf(uint256 escrowId, uint256 index, address account, uint256 weight) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(address(this), escrowId, index, account, weight))));
    }

    function isClaimed(uint256 escrowId, uint256 index) internal view returns (bool) {
        return s().claimed[escrowId][index >> 8] & (uint256(1) << (index & 0xff)) != 0;
    }

    function setClaimed(uint256 escrowId, uint256 index) internal {
        s().claimed[escrowId][index >> 8] |= uint256(1) << (index & 0xff);
    }
}
