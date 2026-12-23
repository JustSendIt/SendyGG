// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts, RhAccount} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhPoints.sol";

// A house Send ID (`rhSetHouse`): a bit of LibRhAccounts' `RhAccount.flags`, next to RH_FLAG_ADULT (1), RH_FLAG_TERMS (2),
// RH_FLAG_INVITED (4) and RH_FLAG_NO_RELAY (8). Only `rhSetHouse` sets or clears it: every other write of `flags` only
// ORs in or clears its own bit (rhAcceptTerms, rhSetRelayOptIn), or sets them all when the account opens (rhJoin, rhVouch).
uint32 constant RH_FLAG_HOUSE = 16;
// The most Send IDs one `rhSetHouse` takes.
uint256 constant RH_HOUSE_BATCH_MAX = 64;

/// @notice rhSetHouse takes 1 to RH_HOUSE_BATCH_MAX Send IDs.
error RhHouseBatch(uint256 length);

interface IRhHouseEvents {
    /// @notice `account` is (or no longer is) a house Send ID: off every Send Power board, never a Biggest Sender winner.
    event RhHouseSet(uint256 indexed account, bool house);
}

/**
 * @title RhPointsFacet
 * @notice Send Power's own actions: the daily check-in, the lazy decay
 *         settle, the Biggest Sender week settle and the 100-egg hunt, as
 *         SendRH.com runs them (JustSendIt server.js).
 * @dev    Relayable (the owner's init marks them, so the game server can tap
 *         for a player without a wallet pop-up): `rhCheckIn`, `rhEggCommit`,
 *         `rhEggReveal`, `rhEggPayUnpaid`. None of them moves SEND or ETH.
 *         `rhSettleDecay` and `rhSettleWeek` are open to anyone: they apply the
 *         rules to what storage already holds, so nobody gains by calling them
 *         early, late or often. Pausing the module (key `sendrh.points`) stops
 *         check-ins and egg claims only; awards from other modules and the
 *         settles keep running, so a pause never blocks the rest of SendRH.
 *
 *         House Send IDs (`rhSetHouse`, the owner's; game/PUBLIC.md "House Send IDs"): the game's
 *         own accounts, which nobody plays (the practice chain's published test accounts: the cast, the deployer, the
 *         operator). They still earn what others' moves pay them, but they never hold a place on the all-time board or
 *         a week's Biggest Sender board (every award moves its account on the boards through `rhSettleDecay`, which
 *         takes a house account off them instead), and a week's settle passes over one, ranking the rest as if it
 *         were not there: no rung, no prize.
 */
contract RhPointsFacet is Guarded {
    bytes32 private constant MODULE = LibRhPoints.MODULE;

    // The site's rate limits (Appendix 2): check-in 20 and egg claims 30 per account per 10 minutes.
    bytes32 private constant RATE_CHECKIN = "rh.checkin";
    bytes32 private constant RATE_EGG = "rh.egg";
    uint256 private constant RATE_WINDOW = 10 minutes;
    uint256 private constant RATE_CHECKIN_MAX = 20;
    uint256 private constant RATE_EGG_MAX = 30;

    // ------------------------------------------------------------------
    // check-in (/api/checkin, server.js:18267-18286)
    // ------------------------------------------------------------------

    /// @notice Checks in: once per UTC day; the next one opens at 00:00 UTC. A second tap in the
    ///         same day only stamps the visit (which still counts as showing up for decay) and
    ///         says when the next check-in opens. A paid tap stamps both and pays
    ///         `daily` 60 base (ref `daily:<account>:<UTC day>`), which the social day budget may
    ///         squeeze to 0. Open to read-only accounts, as on the site.
    /// @return checkedIn true when this tap was the check-in (even if the budget squeezed its pay to 0)
    /// @return awarded the Send Power paid
    /// @return nextAt when the next check-in opens
    function rhCheckIn() external whenNotPaused(MODULE) returns (bool checkedIn, uint256 awarded, uint256 nextAt) {
        uint256 account = LibRhAccounts.actor();
        LibRhAccounts.rateLimit(account, RATE_CHECKIN, RATE_CHECKIN_MAX, RATE_WINDOW);
        // decay first, on the stamps as they stood before this tap
        _sync(account);
        RhPresence storage pr = LibRhPoints.s().presence[account];
        nextAt = LibRhPoints.nextDay(block.timestamp);
        if (LibRhPoints.day(pr.checkinAt) == LibRhPoints.day(block.timestamp)) {
            pr.visitAt = uint64(block.timestamp);
            emit IRhPointEvents.RhCheckInRefused(account, nextAt);
            return (false, 0, nextAt);
        }
        pr.checkinAt = uint64(block.timestamp);
        pr.visitAt = uint64(block.timestamp);
        awarded = LibRhPoints.award(account, RH_DAILY, RH_BASE_DAILY, LibRhPoints.ref(RH_DAILY, account, LibRhPoints.day(block.timestamp)));
        emit IRhPointEvents.RhCheckedIn(account, awarded, nextAt);
        return (true, awarded, nextAt);
    }

    // ------------------------------------------------------------------
    // decay and boards
    // ------------------------------------------------------------------

    /// @notice Applies `account`'s decay for every UTC day since it was last applied (at most 366 per
    ///         call), then moves the account on the all-time board and this week's board. Anyone may
    ///         call it; every award calls it too. Calling it just before and just after changing an
    ///         account's read-only sanction makes decay charge the sanction for exactly the days it held
    ///         (otherwise it counts from the account's next touch, and missed days get the benefit).
    ///         A house Send ID (`rhSetHouse`) is taken off both boards instead of moved on them.
    /// @return drained the Send Power the missed days took
    function rhSettleDecay(uint256 account) external returns (uint256 drained) {
        return _sync(account);
    }

    /// @dev LibRhPoints.sync, except that a house account leaves the boards (all-time, this week's) instead.
    function _sync(uint256 account) private returns (uint256 drained) {
        if (!_isHouse(account)) return LibRhPoints.sync(account);
        drained = LibRhPoints.settleDecay(account);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        _unplace(st.allTime, account);
        _unplace(st.weekBoards[LibRhPoints.week(block.timestamp)], account);
    }

    function _isHouse(uint256 account) private view returns (bool) {
        return LibRhAccounts.s().accounts[account].flags & RH_FLAG_HOUSE != 0;
    }

    /// @dev Takes `account` off board `b` (if it is on it): the places below move up one.
    function _unplace(RhBoard storage b, uint256 account) private {
        uint256 p = b.pos[account];
        if (p == 0) return;
        uint256 len = b.len;
        for (uint256 i = p; i < len; ++i) {
            uint256 key = b.at[i];
            b.at[i - 1] = key;
            b.pos[LibRhPoints.boardAccount(key)] = i;
        }
        delete b.at[len - 1];
        b.pos[account] = 0;
        b.len = len - 1;
    }

    // ------------------------------------------------------------------
    // Biggest Sender (settleCompetitions, server.js:12908-12944)
    // ------------------------------------------------------------------

    /// @notice Settles a finished race week, only during the week after it (the site settles the week
    ///         just ended and never pays a week retroactively): its top ten (by base points, ties to the
    ///         older account) take the prize ladder by finishing rank, tied ranks sharing a rung, as a boost
    ///         on top of everything they earn until the end of the following week (the site's
    ///         `max(end + 7 days, end of the current week)`). A prize overwrites an earlier week's, never a
    ///         later week's. A house Send ID still on the board (`rhSetHouse`) is passed over: no rank, no
    ///         rung, and the players below it keep their order and take the ranks as if it were not there.
    /// @return winners how many were paid
    function rhSettleWeek(uint256 week) external returns (uint256 winners) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        if (week < st.firstWeek) revert RhWeekNotOpen(week, st.firstWeek);
        uint256 endsAt = LibRhPoints.weekEnd(week);
        if (block.timestamp < endsAt) revert RhWeekNotOver(week, endsAt);
        if (block.timestamp >= endsAt + 7 days) revert RhWeekSettleClosed(week, endsAt + 7 days);
        RhWeekResult storage r = st.weekResults[week];
        if (r.settled) revert RhWeekAlreadySettled(week);

        uint256 currentEnd = LibRhPoints.weekEnd(LibRhPoints.week(block.timestamp));
        uint256 until = endsAt + 7 days > currentEnd ? endsAt + 7 days : currentEnd;
        r.settled = true;
        r.settledAt = uint64(block.timestamp);
        r.until = uint64(until);
        if (week > st.lastSettledWeek) st.lastSettledWeek = week;

        RhBoard storage b = st.weekBoards[week];
        uint256 len = b.len;
        uint256 rank;
        uint256 prev;
        for (uint256 i; i < len; ++i) {
            uint256 key = b.at[i];
            uint256 account = LibRhPoints.boardAccount(key);
            if (_isHouse(account)) continue;
            uint256 score = LibRhPoints.boardScore(key);
            if (winners == 0 || score != prev) {
                rank = winners + 1;
                prev = score;
            }
            ++winners;
            _payPrize(week, account, rank, score, until);
        }
        emit IRhPointEvents.RhWeekSettled(week, winners, until);
    }

    /// @dev One winner's rung of the ladder, unless the account already holds a later week's prize.
    function _payPrize(uint256 week, uint256 account, uint256 rank, uint256 score, uint256 until) private {
        uint256 boost100 = LibRhPoints.weekPrize100(rank);
        RhBoosts storage bo = LibRhPoints.s().boosts[account];
        bool applied = bo.weeklyWeek <= week;
        if (applied) {
            LibRhPoints.setWeeklyBoost(account, uint32(boost100), uint64(until));
            bo.weeklyWeek = uint32(week);
        }
        emit IRhPointEvents.RhWeekPrize(week, account, rank, score, boost100, until, applied);
    }

    // ------------------------------------------------------------------
    // the hunt (/api/eggs/claim, server.js:18245-18266)
    // ------------------------------------------------------------------

    /// @notice Step one of claiming an egg: commit to `eggCommitmentOf(account, id, secret, salt)`,
    ///         computed locally. Reveal it in a later block. Behind read-only, as on the site; a commit
    ///         is one claim against the site's 30 per 10 minutes.
    function rhEggCommit(bytes32 commitment) external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        if (commitment == bytes32(0)) revert RhEggBadCommitment();
        LibRhAccounts.rateLimit(account, RATE_EGG, RATE_EGG_MAX, RATE_WINDOW);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        if (st.eggCommits[commitment] != 0) revert RhEggCommitmentTaken(commitment);
        st.eggCommits[commitment] = (account << 64) | block.number;
        emit IRhPointEvents.RhEggCommitted(account, commitment);
    }

    /// @notice Step two: reveal the egg's secret against the commitment. The find is recorded once and
    ///         pays `egg` 20 base (ref `egg:<account>:<id>`); a find the day's cap or budget leaves
    ///         unpaid stays recorded, and `rhEggPayUnpaid` pays it on a later day.
    /// @return awarded the Send Power paid (0 when the find waits for a later day)
    function rhEggReveal(uint256 id, bytes32 secret, bytes32 salt) external whenNotPaused(MODULE) returns (uint256 awarded) {
        uint256 account = LibRhAccounts.activeActor();
        if (id == 0 || id > RH_EGG_TOTAL) revert RhNoSuchEgg(id);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        bytes32 commitment = LibRhPoints.eggCommitmentOf(account, id, secret, salt);
        uint256 c = st.eggCommits[commitment];
        if (c == 0 || c >> 64 != account) revert RhEggNoCommitment(commitment);
        if (block.number <= uint64(c)) revert RhEggRevealTooSoon(uint64(c) + 1);
        bytes32 hidden = st.eggHash[id];
        if (hidden == bytes32(0)) revert RhEggNotHidden(id);
        if (LibRhPoints.eggHashOf(id, secret) != hidden) revert RhEggWrongSecret(id);
        delete st.eggCommits[commitment];

        RhEggs storage eg = st.eggs[account];
        uint128 bit = uint128(1 << id);
        if (eg.paid & bit != 0) revert RhEggAlreadyFound(id);
        if (eg.found & bit == 0) {
            eg.found |= bit;
            emit IRhPointEvents.RhEggFound(account, id);
            if (LibRhPoints.popcount(eg.found) == RH_EGG_TOTAL) emit IRhPointEvents.RhEggHuntComplete(account);
        }
        awarded = _payEgg(account, id, eg, bit);
    }

    /// @notice Pays finds that were recorded while the day's egg cap or social budget was full
    ///         (the client's hourly re-send). Ids already paid are skipped; at most 100 per call, each
    ///         one a claim against the rate limit.
    /// @return awarded the Send Power paid
    function rhEggPayUnpaid(uint256[] calldata ids) external whenNotPaused(MODULE) returns (uint256 awarded) {
        uint256 account = LibRhAccounts.activeActor();
        if (ids.length > RH_EGG_TOTAL) revert RhEggBatchTooLong(ids.length);
        LibRhAccounts.spendRate(account, RATE_EGG, RATE_EGG_MAX, RATE_WINDOW, ids.length);
        RhEggs storage eg = LibRhPoints.s().eggs[account];
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            if (id == 0 || id > RH_EGG_TOTAL) revert RhNoSuchEgg(id);
            uint128 bit = uint128(1 << id);
            if (eg.found & bit == 0) revert RhEggNotUnpaid(id);
            if (eg.paid & bit != 0) continue;
            uint256 paid = _payEgg(account, id, eg, bit);
            if (paid == 0) break; // the day is full: the rest wait too
            awarded += paid;
        }
    }

    function _payEgg(uint256 account, uint256 id, RhEggs storage eg, uint128 bit) private returns (uint256 awarded) {
        awarded = LibRhPoints.award(account, RH_EGG, RH_BASE_EGG, LibRhPoints.ref(RH_EGG, account, id));
        if (awarded != 0) {
            eg.paid |= bit;
            emit IRhPointEvents.RhEggPaid(account, id, awarded);
        }
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Hides eggs: commits each one's `eggHashOf(id, secret)`. Only ids and hashes go
    ///         on-chain; names, hints and detectors stay in the game. Use 32 random bytes per secret
    ///         (a guessable one can be found from its hash). A hash may be replaced, for a leaked
    ///         secret; finds already recorded stay.
    function rhEggSetHashes(uint256[] calldata ids, bytes32[] calldata hashes) external onlyOwner {
        if (ids.length != hashes.length) revert RhLengthMismatch();
        if (ids.length > RH_EGG_TOTAL) revert RhEggBatchTooLong(ids.length);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            if (id == 0 || id > RH_EGG_TOTAL) revert RhNoSuchEgg(id);
            st.eggHash[id] = hashes[i];
            emit IRhPointEvents.RhEggHashSet(id, hashes[i]);
        }
    }

    /// @notice Configures (or re-tunes) how a kind pays: shares the social budget, counts for the race,
    ///         its daily count cap (0 = none), and whether it is ledger-only XP rather than Send Power.
    function rhSetPointKind(bytes32 kind, bool social, bool race, uint16 dailyCap, bool ledgerOnly) external onlyOwner {
        LibRhPoints.setKind(kind, social, race, dailyCap, ledgerOnly);
    }

    /// @notice Marks Send IDs as the house's (`house` true) or not: the game's own accounts, which nobody plays
    ///         (the game server marks the practice chain's published accounts' own Send IDs: game/published.mjs).
    ///         A house Send ID keeps what it earns but holds no place on the all-time board or any week's
    ///         Biggest Sender board: marking it takes it off the all-time board and this week's board (and
    ///         off last week's while that waits to be settled), and every later award leaves it off (`rhSettleDecay`); a settle
    ///         passes over it. Unmarking puts it back by its points. Sets only RH_FLAG_HOUSE in the account's
    ///         flags; nothing an account holder can call clears it. At most RH_HOUSE_BATCH_MAX at once.
    function rhSetHouse(uint256[] calldata accounts, bool house) external onlyOwner {
        uint256 n = accounts.length;
        if (n == 0 || n > RH_HOUSE_BATCH_MAX) revert RhHouseBatch(n);
        LibRhPoints.Storage storage st = LibRhPoints.s();
        uint256 last = LibRhPoints.week(block.timestamp) - 1;
        for (uint256 i; i < n; ++i) {
            uint256 account = accounts[i];
            LibRhAccounts.requireExists(account);
            RhAccount storage a = LibRhAccounts.s().accounts[account];
            if (house) a.flags |= RH_FLAG_HOUSE;
            else a.flags &= ~RH_FLAG_HOUSE;
            emit IRhHouseEvents.RhHouseSet(account, house);
            _sync(account);
            if (house && !st.weekResults[last].settled) _unplace(st.weekBoards[last], account);
        }
    }
}
