// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhPoints.sol";

/// @notice An account's Send Power, as the dashboard shows it.
struct RhPointsView {
    uint256 points; // Send Power now: the stored balance less any decay not settled yet
    uint256 stored; // the balance as last written
    uint256 pendingDecay; // what the days not settled yet will take
    uint256 level;
    string title;
    uint256 levelXp; // the threshold of `level`
    uint256 nextLevelXp; // the threshold of the next level (0 past the table's last level)
    uint256 weekScore; // this week's Biggest Sender score
    uint256 eggsFound;
}

/// @notice The boost stack, broken down, in hundredths (100 = 1×). The holder, OG and beta
///         boosts are SendRH.com's (they need prices or snapshots) and are not part of it.
struct RhStackView {
    uint256 total100;
    uint256 community100; // 1000 while in a live community, else 100
    uint256 liveCommunities;
    uint256 arcade100; // the Rocket Run boost while it runs, else 100
    uint256 arcadeUntil;
    uint256 weekly100; // the Biggest Sender prize while it runs, else 100
    uint256 weeklyUntil;
    uint256 weeklyWeek; // the week the prize was won in
}

/// @notice One kind: how it pays and what the account has used of it today (UTC).
struct RhKindToday {
    bytes32 kind;
    bool social;
    bool race;
    bool ledgerOnly;
    uint256 dailyCap; // 0 = no count cap
    uint256 count; // awards today
}

struct RhCheckInView {
    uint256 checkinAt; // the last paid check-in (0 = never)
    uint256 visitAt; // the last tap, paid or refused
    bool open; // a check-in would pay now
    uint256 nextAt; // when the next one opens (0 while open)
    bool showedUp; // a tap within 24 h 15 min: decay reads today as present
}

/// @notice The decay forecast: what the next 00:00 UTC sweep takes if nothing changes (decayState).
struct RhDecayView {
    uint256 points; // Send Power now (after the days not settled yet)
    uint256 pending; // what those unsettled days take
    uint256 settledThrough; // the last UTC day applied (or that a settle now would apply)
    bool showedUp;
    uint256 streak; // the absence streak the next sweep sees
    uint256 awayPct10; // the absence charge, in tenths of a percent
    uint256 readOnlyPct10; // the read-only charge
    uint256 pct10; // their sum, capped at 4 %
    bool readOnly;
    bool protectedByFloor; // at or under 5,000: never touched
    uint256 drain; // what the next sweep takes
    uint256 nextSweepAt; // the next 00:00 UTC
}

/// @notice One place on a board.
struct RhStanding {
    uint256 account;
    uint256 score; // points (all-time) or base points this week (Biggest Sender)
    uint256 rank; // competition ranking: ties share a rank
    uint256 level; // all-time board only
    uint256 boost100; // a settled week's prize
}

struct RhWeekView {
    uint256 week;
    uint256 startsAt;
    uint256 endsAt;
    bool settled;
    uint256 settledAt;
    uint256 until; // the prizes run until then
    RhStanding[] standings; // the top ten, best first (with each prize once settled)
    uint256 settleClosesAt; // a finished week settles only until then (its end + 7 days); never retroactively
}

struct RhEggsView {
    uint256[] found;
    uint256[] unpaid; // found, waiting for a day with room
    uint256 total;
}

struct RhPointsConfigView {
    uint256 eventCap;
    uint256 socialDayCap;
    uint256 communityBoost100;
    uint256 checkinGap;
    uint256 showedUpSlack;
    uint256 dailyBase;
    uint256 eggBase;
    uint256 eggTotal;
    uint256 decayGraceDays;
    uint256 decayBase10;
    uint256 decayAccel10;
    uint256 decayMax10;
    uint256 decayReadOnly10;
    uint256 decayFloor;
    uint256 decayMaxDays;
    uint256 weekWinners;
    uint256 allTimeTop;
    uint256 maxLevel;
    uint256 firstWeek;
}

/**
 * @title RhPointsViewFacet
 * @notice Read side of Send Power: an account's points, level and title, the
 *         boost stack, today's counts against each cap, check-in state, the
 *         decay forecast, the Biggest Sender race and the all-time board, and
 *         the hunt.
 * @dev    Points read here are net of decay the account has not been charged
 *         yet (decay is applied lazily), so they match what the site shows
 *         after its daily sweep.
 */
contract RhPointsViewFacet {
    // ------------------------------------------------------------------
    // an account
    // ------------------------------------------------------------------

    /// @notice Send Power now, net of decay not settled yet.
    function rhPointsOf(uint256 account) external view returns (uint256 points) {
        (points,,,) = LibRhPoints.previewDecay(account);
    }

    function rhPoints(uint256 account) external view returns (RhPointsView memory v) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        v.stored = st.points[account];
        (v.points,, v.pendingDecay,) = LibRhPoints.previewDecay(account);
        v.level = LibRhPoints.levelOf(v.points);
        v.title = LibRhPoints.titleOf(v.level);
        v.levelXp = LibRhPoints.xpForLevel(v.level);
        v.nextLevelXp = v.level < RH_MAX_LEVEL ? LibRhPoints.xpForLevel(v.level + 1) : 0;
        v.weekScore = st.weekScore[LibRhPoints.week(block.timestamp)][account];
        v.eggsFound = LibRhPoints.popcount(st.eggs[account].found);
    }

    function rhBoostStack(uint256 account) external view returns (RhStackView memory v) {
        RhBoosts storage b = LibRhPoints.s().boosts[account];
        v.total100 = LibRhPoints.stack100(account);
        v.liveCommunities = b.liveCommunities;
        v.community100 = b.liveCommunities > 0 ? 100 + RH_COMMUNITY_BOOST100 : 100;
        bool arcade = b.arcadeUntil > block.timestamp && b.arcade100 > 100;
        v.arcade100 = arcade ? b.arcade100 : 100;
        v.arcadeUntil = arcade ? b.arcadeUntil : 0;
        bool weekly = b.weeklyUntil > block.timestamp && b.weekly100 > 100;
        v.weekly100 = weekly ? b.weekly100 : 100;
        v.weeklyUntil = weekly ? b.weeklyUntil : 0;
        v.weeklyWeek = weekly ? b.weeklyWeek : 0;
    }

    /// @notice Every kind with the account's count today against its cap.
    function rhTodayCounts(uint256 account) external view returns (RhKindToday[] memory list) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        uint256 today = LibRhPoints.day(block.timestamp);
        uint256 n = st.kindList.length;
        list = new RhKindToday[](n);
        for (uint256 i; i < n; ++i) {
            bytes32 kind = st.kindList[i];
            RhPointKind memory k = st.kinds[kind];
            list[i] = RhKindToday({
                kind: kind,
                social: k.social,
                race: k.race,
                ledgerOnly: k.ledgerOnly,
                dailyCap: k.dailyCap,
                count: st.dayCount[account][kind][today]
            });
        }
    }

    /// @notice What the account has been paid today in social kinds, against the 73,762 budget.
    function rhSocialToday(uint256 account) external view returns (uint256 paid, uint256 cap) {
        return (LibRhPoints.s().socialPaid[account][LibRhPoints.day(block.timestamp)], RH_SOCIAL_DAY_CAP);
    }

    function rhCheckInState(uint256 account) external view returns (RhCheckInView memory v) {
        RhPresence storage pr = LibRhPoints.s().presence[account];
        v.checkinAt = pr.checkinAt;
        v.visitAt = pr.visitAt;
        v.open = v.checkinAt == 0 || LibRhPoints.day(v.checkinAt) != LibRhPoints.day(block.timestamp);
        v.nextAt = v.open ? 0 : LibRhPoints.nextDay(block.timestamp);
        uint256 last = v.checkinAt > v.visitAt ? v.checkinAt : v.visitAt;
        v.showedUp = last != 0 && block.timestamp - last < RH_CHECKIN_GAP + RH_SHOWED_UP_SLACK;
    }

    /// @notice What decay will take at the next 00:00 UTC if nothing changes, and why.
    function rhDecayForecast(uint256 account) external view returns (RhDecayView memory v) {
        RhPresence storage pr = LibRhPoints.s().presence[account];
        uint256 streak;
        (v.points, streak, v.pending, v.settledThrough) = LibRhPoints.previewDecay(account);
        uint256 last = pr.checkinAt > pr.visitAt ? pr.checkinAt : pr.visitAt;
        v.showedUp = last != 0 && block.timestamp - last < RH_CHECKIN_GAP + RH_SHOWED_UP_SLACK;
        v.streak = v.showedUp ? 0 : streak + 1;
        if (v.streak > RH_DECAY_GRACE_DAYS) v.awayPct10 = RH_DECAY_BASE10 + RH_DECAY_ACCEL10 * (v.streak - RH_DECAY_GRACE_DAYS - 1);
        v.readOnly = LibRhAccounts.isReadOnly(account);
        if (v.readOnly) v.readOnlyPct10 = RH_DECAY_READONLY10;
        v.pct10 = v.awayPct10 + v.readOnlyPct10;
        if (v.pct10 > RH_DECAY_MAX10) v.pct10 = RH_DECAY_MAX10;
        v.protectedByFloor = v.points <= RH_DECAY_FLOOR;
        if (!v.protectedByFloor) {
            v.drain = (v.points * v.pct10) / 1000;
            if (v.drain > v.points - RH_DECAY_FLOOR) v.drain = v.points - RH_DECAY_FLOOR;
        }
        v.nextSweepAt = (LibRhPoints.day(block.timestamp) + 1) * 1 days;
    }

    // ------------------------------------------------------------------
    // levels and titles (the site's xpForLevel / levelForXp / titleFor)
    // ------------------------------------------------------------------

    function rhLevelForXp(uint256 xp) external pure returns (uint256) {
        return LibRhPoints.levelOf(xp);
    }

    /// @notice Send Power needed to reach `level` (1..381).
    function rhXpForLevel(uint256 level) external pure returns (uint256) {
        return LibRhPoints.xpForLevel(level);
    }

    function rhTitleForLevel(uint256 level) external pure returns (string memory) {
        return LibRhPoints.titleOf(level);
    }

    // ------------------------------------------------------------------
    // boards
    // ------------------------------------------------------------------

    /// @notice The race week now: its number and window (Monday 00:00 UTC to the next).
    function rhRaceWeek() external view returns (uint256 week, uint256 startsAt, uint256 endsAt) {
        week = LibRhPoints.week(block.timestamp);
        return (week, LibRhPoints.weekStart(week), LibRhPoints.weekEnd(week));
    }

    function rhWeekScoreOf(uint256 week, uint256 account) external view returns (uint256) {
        return LibRhPoints.s().weekScore[week][account];
    }

    /// @notice A Biggest Sender week: its top ten (base points, ties to the older account, tied
    ///         ranks shared) and, once settled, each one's prize.
    function rhBiggestSender(uint256 week) public view returns (RhWeekView memory v) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        RhWeekResult storage r = st.weekResults[week];
        v.week = week;
        v.startsAt = LibRhPoints.weekStart(week);
        v.endsAt = LibRhPoints.weekEnd(week);
        v.settled = r.settled;
        v.settledAt = r.settledAt;
        v.until = r.until;
        v.settleClosesAt = v.endsAt + 7 days;
        RhBoard storage b = st.weekBoards[week];
        uint256 n = b.len;
        v.standings = new RhStanding[](n);
        uint256 rank;
        uint256 prev;
        for (uint256 i; i < n; ++i) {
            uint256 key = b.at[i];
            uint256 score = LibRhPoints.boardScore(key);
            if (i == 0 || score != prev) {
                rank = i + 1;
                prev = score;
            }
            v.standings[i] = RhStanding({
                account: LibRhPoints.boardAccount(key),
                score: score,
                rank: rank,
                level: 0,
                boost100: r.settled ? LibRhPoints.weekPrize100(rank) : 0
            });
        }
    }

    /// @notice The latest settled week, with its winners (week 0 and no standings before the first).
    function rhLastBiggestSender() external view returns (RhWeekView memory v) {
        uint256 w = LibRhPoints.s().lastSettledWeek;
        if (w != 0) v = rhBiggestSender(w);
    }

    /// @notice The all-time top twenty by Send Power (ties to the older account, tied ranks shared),
    ///         each at its points net of decay not settled yet.
    function rhAllTimeTop() external view returns (RhStanding[] memory list) {
        RhBoard storage b = LibRhPoints.s().allTime;
        uint256 n = b.len;
        list = new RhStanding[](n);
        for (uint256 i; i < n; ++i) {
            uint256 account = LibRhPoints.boardAccount(b.at[i]);
            (uint256 points,,,) = LibRhPoints.previewDecay(account);
            // insertion sort on the net points (decay not settled yet can reorder neighbours)
            uint256 j = i;
            while (j > 0 && _after(list[j - 1], points, account)) {
                list[j] = list[j - 1];
                --j;
            }
            list[j] = RhStanding({account: account, score: points, rank: 0, level: LibRhPoints.levelOf(points), boost100: 0});
        }
        for (uint256 i; i < n; ++i) {
            list[i].rank = i > 0 && list[i].score == list[i - 1].score ? list[i - 1].rank : i + 1;
        }
    }

    /// @notice An account's place on the all-time board (0 = not among the twenty).
    function rhAllTimePlace(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().allTime.pos[account];
    }

    function _after(RhStanding memory a, uint256 points, uint256 account) private pure returns (bool) {
        return a.score < points || (a.score == points && a.account > account);
    }

    // ------------------------------------------------------------------
    // the hunt
    // ------------------------------------------------------------------

    function rhEggs(uint256 account) external view returns (RhEggsView memory v) {
        RhEggs storage eg = LibRhPoints.s().eggs[account];
        uint256 found = eg.found;
        uint256 unpaid = found & ~uint256(eg.paid);
        v.found = new uint256[](LibRhPoints.popcount(found));
        v.unpaid = new uint256[](LibRhPoints.popcount(unpaid));
        v.total = RH_EGG_TOTAL;
        uint256 f;
        uint256 u;
        for (uint256 id = 1; id <= RH_EGG_TOTAL; ++id) {
            if (found & (1 << id) == 0) continue;
            v.found[f++] = id;
            if (unpaid & (1 << id) != 0) v.unpaid[u++] = id;
        }
    }

    /// @notice Has the owner hidden egg `id` (committed its secret's hash)?
    function rhEggHidden(uint256 id) external view returns (bool) {
        return LibRhPoints.s().eggHash[id] != bytes32(0);
    }

    /// @notice A pending commitment: whose it is and the block it was made in (0, 0 for none).
    function rhEggCommitment(bytes32 commitment) external view returns (uint256 account, uint256 blockNumber) {
        uint256 c = LibRhPoints.s().eggCommits[commitment];
        return (c >> 64, uint64(c));
    }

    /// @notice The hash the owner commits for an egg. Compute it (and the commitment) locally:
    ///         calling a node with a secret shows the secret to that node.
    function rhEggHashOf(uint256 id, bytes32 secret) external pure returns (bytes32) {
        return LibRhPoints.eggHashOf(id, secret);
    }

    function rhEggCommitmentOf(uint256 account, uint256 id, bytes32 secret, bytes32 salt) external pure returns (bytes32) {
        return LibRhPoints.eggCommitmentOf(account, id, secret, salt);
    }

    // ------------------------------------------------------------------
    // kinds, refs and the rules
    // ------------------------------------------------------------------

    function rhPointKinds() external view returns (bytes32[] memory kinds, RhPointKind[] memory configs) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        uint256 n = st.kindList.length;
        kinds = new bytes32[](n);
        configs = new RhPointKind[](n);
        for (uint256 i; i < n; ++i) {
            kinds[i] = st.kindList[i];
            configs[i] = st.kinds[kinds[i]];
        }
    }

    function rhRefSpent(bytes32 ref) external view returns (bool) {
        return LibRhPoints.s().refSpent[ref];
    }

    /// @notice The ref this module writes for `tag:a:b` (daily: account, UTC day; egg: account, id; decay: account, day).
    function rhPointRef(bytes32 tag, uint256 a, uint256 b) external pure returns (bytes32) {
        return LibRhPoints.ref(tag, a, b);
    }

    function rhPointsConfig() external view returns (RhPointsConfigView memory c) {
        c.eventCap = RH_EVENT_CAP;
        c.socialDayCap = RH_SOCIAL_DAY_CAP;
        c.communityBoost100 = RH_COMMUNITY_BOOST100;
        c.checkinGap = RH_CHECKIN_GAP;
        c.showedUpSlack = RH_SHOWED_UP_SLACK;
        c.dailyBase = RH_BASE_DAILY;
        c.eggBase = RH_BASE_EGG;
        c.eggTotal = RH_EGG_TOTAL;
        c.decayGraceDays = RH_DECAY_GRACE_DAYS;
        c.decayBase10 = RH_DECAY_BASE10;
        c.decayAccel10 = RH_DECAY_ACCEL10;
        c.decayMax10 = RH_DECAY_MAX10;
        c.decayReadOnly10 = RH_DECAY_READONLY10;
        c.decayFloor = RH_DECAY_FLOOR;
        c.decayMaxDays = RH_DECAY_MAX_DAYS;
        c.weekWinners = RH_WEEK_WINNERS;
        c.allTimeTop = RH_TOP_ALL_TIME;
        c.maxLevel = RH_MAX_LEVEL;
        c.firstWeek = LibRhPoints.s().firstWeek;
    }
}
