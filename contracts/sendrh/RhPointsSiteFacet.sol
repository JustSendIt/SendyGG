// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhPoints.sol";

/// @notice One award SendRH.com's operator posts.
struct RhSiteAwardIn {
    uint256 account;
    bytes32 kind;
    uint256 base;
    bytes32 siteRef;
}

/// @notice A kind the site may post, and the largest base it may post for it.
struct RhSiteKindView {
    bytes32 kind;
    uint256 maxBase;
}

/// @notice The site sends no ref (its event id is how the chain dedupes).
error RhSiteNoRef();
/// @notice The site may not post this kind: not opened to it (or a game kind, which only the game pays).
error RhSiteKindClosed(bytes32 kind);
/// @notice A posted base is 1..`maxBase` for its kind.
error RhSiteBaseOutOfRange(bytes32 kind, uint256 base, uint256 maxBase);
/// @notice A batch holds at most `max` awards (or import rows).
error RhSiteBatchTooLong(uint256 length, uint256 max);
/// @notice The import is not in the state this needs (`state`: 0 never opened, 1 open, 2 closed for good).
error RhSiteImportState(uint8 state);
/// @notice The import's caps and snapshot: a snapshot hash, and caps within the hard ceilings.
error RhSiteImportBadTerms();
/// @notice That account's balance was imported already (once per account).
error RhSiteImportTwice(uint256 account);
/// @notice A row is 1..`cap` Send Power.
error RhSiteImportOverCap(uint256 account, uint256 amount, uint256 cap);
/// @notice The rows would take the import past its total cap.
error RhSiteImportOverTotal(uint256 total, uint256 cap);

interface IRhSiteEvents {
    /// @notice One award the site posted (`amount` 0: the day's caps or budget held it back). Each siteRef once.
    event RhSiteAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed siteRef, uint256 base, uint256 amount);
    event RhSiteKindSet(bytes32 indexed kind, uint256 maxBase);
    event RhSiteBudgetSet(uint256 budget);
    event RhSiteImportOpened(bytes32 snapshot, uint256 perAccountCap, uint256 totalCap);
    event RhSiteImported(uint256 indexed account, uint256 amount);
    event RhSiteImportClosed(uint256 accounts, uint256 total);
}

/**
 * @title LibRhSite
 * @notice The site's side of the points module's rules: which kinds SendRH.com
 *         may post and how large, and its day budget. The rhPoints inits set
 *         them up; the owner re-tunes them through RhPointsSiteFacet.
 */
library LibRhSite {
    function setKind(bytes32 kind, uint256 maxBase) internal {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        if (!st.kinds[kind].known) revert RhUnknownPointKind(kind);
        if (LibRhPoints.isGameKind(kind)) revert RhSiteKindClosed(kind);
        st.siteBaseMax[kind] = maxBase;
        emit IRhSiteEvents.RhSiteKindSet(kind, maxBase);
    }

    function setBudget(uint256 budget) internal {
        LibRhPoints.s().siteDayBudget = budget;
        emit IRhSiteEvents.RhSiteBudgetSet(budget);
    }

    /// @notice Opens every Send Power kind the site pays at its PTS base (server.js:2306); the size-scaled
    ///         call kinds at 10x (the site's cap on a call's size), the call performance kinds at the event
    ///         clamp. The ledger-only kinds stay closed: they are the communities' and squads' own ledgers.
    function setUp() internal {
        setKind(RH_POST, RH_BASE_POST);
        setKind(RH_EGG, RH_BASE_EGG);
        setKind(RH_FIRST_POST, RH_BASE_FIRST_POST);
        setKind(RH_COMMENT, RH_BASE_COMMENT);
        setKind(RH_REACT_GIVE, RH_BASE_REACT_GIVE);
        setKind(RH_REACT_GET, RH_BASE_REACT_GET);
        setKind(RH_VOTE_GIVE, RH_BASE_VOTE_GIVE);
        setKind(RH_VOTE_GET, RH_BASE_VOTE_GET);
        setKind(RH_FOLLOW, RH_BASE_FOLLOW);
        setKind(RH_BE_FOLLOWED, RH_BASE_BE_FOLLOWED);
        setKind(RH_WATCH_TOKEN, RH_BASE_WATCH_TOKEN);
        setKind(RH_CONNECT_WALLET, RH_BASE_CONNECT_WALLET);
        setKind(RH_CUSTOMIZE, RH_BASE_CUSTOMIZE);
        setKind(RH_DAILY, RH_BASE_DAILY);
        setKind(RH_SEND_CALL, 10 * RH_BASE_SEND_CALL);
        setKind(RH_HOP_ON, 10 * RH_BASE_HOP_ON);
        setKind(RH_COMMUNITY_FOUNDER, RH_BASE_COMMUNITY_FOUNDER);
        setKind(RH_CALL_X, RH_EVENT_CAP);
        setKind(RH_CALL_HOLD, RH_EVENT_CAP);
        setKind(RH_HOP_HOLD, RH_EVENT_CAP);
        setBudget(RH_SITE_DAY_BUDGET);
    }
}

/**
 * @title RhPointsSiteFacet
 * @notice The diamond's side of the Send Power bridge with SendRH.com
 *         (SENDPOWER-BRIDGE.md): the site's operator posts the site's own
 *         awards here, so the diamond holds one Send Power per person, and the
 *         owner may import the site's existing balances once.
 * @dev    Posting (`rhSiteAward`, `rhSiteAwardBatch`): operator only, pausing
 *         key `sendrh.site`. Only kinds the diamond already knows and the owner
 *         opened to the site (with the largest base it may post), never a game
 *         kind; paid through `award`, so under the same count caps, social
 *         budget and event clamp as everything else, plus a site day budget per
 *         account so a leaked operator key cannot mint without limit. Each
 *         site event (`siteRef`) is taken once: posting it again does nothing,
 *         so a retry after a lost receipt is safe.
 *
 *         The import: owner only, opened once with the hash of the balance file
 *         the site publishes and per-account and total caps (within hard
 *         ceilings), once per account, and closed for good by
 *         `rhSiteImportClose` (which may also be called before it ever opens).
 *         Every row is an event.
 */
contract RhPointsSiteFacet is Guarded, IRhSiteEvents {
    /// @dev The bridge's own pause key.
    bytes32 internal constant SITE = "sendrh.site";
    /// @dev The tag of the ref a posted award spends (`ref(SITE_REF, siteRef, 0)`).
    bytes32 internal constant SITE_REF = "site";
    uint256 internal constant MAX_BATCH = 100;
    uint256 internal constant MAX_IMPORT_ROWS = 200;

    // ------------------------------------------------------------------
    // the site's awards (operator)
    // ------------------------------------------------------------------

    /// @notice Posts one of SendRH.com's awards for `account`: `kind` (one the owner opened to the site) at
    ///         `base` (1..its max), deduplicated by the site's event ref `siteRef`. Paid through the same
    ///         caps as every award, and the site's day budget per account.
    /// @return amount the Send Power paid (0 when held back, or when `siteRef` was posted before)
    function rhSiteAward(uint256 account, bytes32 kind, uint256 base, bytes32 siteRef)
        external
        whenNotPaused(SITE)
        returns (uint256 amount)
    {
        LibRhAccounts.requireOperator();
        return _post(account, kind, base, siteRef);
    }

    /// @notice `rhSiteAward` for up to 100 awards in one transaction; refs posted before are skipped.
    /// @return paid the Send Power paid in all
    function rhSiteAwardBatch(RhSiteAwardIn[] calldata awards) external whenNotPaused(SITE) returns (uint256 paid) {
        LibRhAccounts.requireOperator();
        if (awards.length > MAX_BATCH) revert RhSiteBatchTooLong(awards.length, MAX_BATCH);
        for (uint256 i; i < awards.length; ++i) {
            RhSiteAwardIn calldata a = awards[i];
            paid += _post(a.account, a.kind, a.base, a.siteRef);
        }
    }

    function _post(uint256 account, bytes32 kind, uint256 base, bytes32 siteRef) private returns (uint256 amount) {
        if (siteRef == bytes32(0)) revert RhSiteNoRef();
        LibRhPoints.Storage storage st = LibRhPoints.s();
        uint256 maxBase = LibRhPoints.isGameKind(kind) ? 0 : st.siteBaseMax[kind];
        if (maxBase == 0) revert RhSiteKindClosed(kind);
        if (base == 0 || base > maxBase) revert RhSiteBaseOutOfRange(kind, base, maxBase);
        LibRhAccounts.requireExists(account);
        if (st.siteRefSeen[siteRef]) return 0;
        st.siteRefSeen[siteRef] = true;
        uint256 today = LibRhPoints.day(block.timestamp);
        uint256 posted = st.sitePaid[account][today];
        uint256 budget = st.siteDayBudget;
        if (posted < budget) {
            amount = LibRhPoints.award(account, kind, base, LibRhPoints.ref(SITE_REF, uint256(siteRef), 0), budget - posted, 0);
            st.sitePaid[account][today] = posted + amount;
        }
        emit RhSiteAwarded(account, kind, siteRef, base, amount);
    }

    // ------------------------------------------------------------------
    // the one-time import (owner)
    // ------------------------------------------------------------------

    /// @notice Opens the import, once ever: `snapshot` is the hash of the balance file the site publishes
    ///         (so anyone can check every row against it), each account takes at most `perAccountCap`, and
    ///         the whole import at most `totalCap`.
    function rhSiteImportOpen(bytes32 snapshot, uint256 perAccountCap, uint256 totalCap) external onlyOwner {
        RhSiteImport storage im = LibRhPoints.s().siteImport;
        if (im.state != RH_IMPORT_NEVER) revert RhSiteImportState(im.state);
        if (snapshot == bytes32(0) || perAccountCap == 0 || perAccountCap > RH_IMPORT_ACCOUNT_CEILING) revert RhSiteImportBadTerms();
        if (totalCap < perAccountCap || totalCap > RH_IMPORT_TOTAL_CEILING) revert RhSiteImportBadTerms();
        im.state = RH_IMPORT_OPEN;
        im.openedAt = uint64(block.timestamp);
        im.snapshot = snapshot;
        im.perAccountCap = perAccountCap;
        im.totalCap = totalCap;
        emit RhSiteImportOpened(snapshot, perAccountCap, totalCap);
    }

    /// @notice Imports rows of the published snapshot (at most 200 per call): each account once, each amount
    ///         1..the per-account cap, the import's total within its cap. The Send Power is added outside every
    ///         award rule (no stack, no clamp, no race), after the account's decay is settled, and moves the
    ///         account on the all-time board.
    function rhSiteImport(uint256[] calldata accounts, uint256[] calldata amounts) external onlyOwner {
        if (accounts.length != amounts.length) revert RhLengthMismatch();
        if (accounts.length > MAX_IMPORT_ROWS) revert RhSiteBatchTooLong(accounts.length, MAX_IMPORT_ROWS);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        RhSiteImport storage im = st.siteImport;
        if (im.state != RH_IMPORT_OPEN) revert RhSiteImportState(im.state);
        uint256 total = im.total;
        for (uint256 i; i < accounts.length; ++i) {
            uint256 account = accounts[i];
            uint256 amount = amounts[i];
            LibRhAccounts.requireExists(account);
            if (st.imported[account] != 0) revert RhSiteImportTwice(account);
            if (amount == 0 || amount > im.perAccountCap) revert RhSiteImportOverCap(account, amount, im.perAccountCap);
            total += amount;
            if (total > im.totalCap) revert RhSiteImportOverTotal(total, im.totalCap);
            st.imported[account] = amount;
            LibRhPoints.sync(account); // decay first, on the balance as it stood
            st.points[account] += amount;
            LibRhPoints.sync(account); // the boards
            emit RhSiteImported(account, amount);
        }
        im.total = total;
        im.accounts += uint64(accounts.length);
    }

    /// @notice Closes the import for good (also before it ever opened, to renounce it).
    function rhSiteImportClose() external onlyOwner {
        RhSiteImport storage im = LibRhPoints.s().siteImport;
        if (im.state == RH_IMPORT_CLOSED) revert RhSiteImportState(im.state);
        im.state = RH_IMPORT_CLOSED;
        im.closedAt = uint64(block.timestamp);
        emit RhSiteImportClosed(im.accounts, im.total);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Opens a kind the diamond already knows to the site with the largest base it may post (0
    ///         closes it). Game kinds never: only the game pays them.
    function rhSetSiteKind(bytes32 kind, uint256 maxBase) external onlyOwner {
        LibRhSite.setKind(kind, maxBase);
    }

    /// @notice The most Send Power the site may post one account in a UTC day (0 stops it paying).
    function rhSetSiteBudget(uint256 budget) external onlyOwner {
        LibRhSite.setBudget(budget);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Every kind open to the site, with its largest base.
    function rhSiteKinds() external view returns (RhSiteKindView[] memory list) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        bytes32[] storage all = st.kindList;
        uint256 n;
        for (uint256 i; i < all.length; ++i) if (st.siteBaseMax[all[i]] != 0) ++n;
        list = new RhSiteKindView[](n);
        n = 0;
        for (uint256 i; i < all.length; ++i) {
            uint256 m = st.siteBaseMax[all[i]];
            if (m != 0) list[n++] = RhSiteKindView(all[i], m);
        }
    }

    /// @notice What the site has posted `account` today, against its day budget.
    function rhSiteToday(uint256 account) external view returns (uint256 posted, uint256 budget) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        return (st.sitePaid[account][LibRhPoints.day(block.timestamp)], st.siteDayBudget);
    }

    /// @notice Has the site's event `siteRef` been posted?
    function rhSiteRefSeen(bytes32 siteRef) external view returns (bool) {
        return LibRhPoints.s().siteRefSeen[siteRef];
    }

    /// @notice The import: its state, terms and progress.
    function rhSiteImportState() external view returns (RhSiteImport memory) {
        return LibRhPoints.s().siteImport;
    }

    /// @notice What was imported for `account` (0 = nothing yet).
    function rhSiteImported(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().imported[account];
    }
}
