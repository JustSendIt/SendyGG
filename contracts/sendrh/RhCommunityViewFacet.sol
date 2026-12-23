// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints} from "./libraries/LibRhPoints.sol";
import "./libraries/LibRhCommunity.sol";
import {IRhSpaces} from "./interfaces/IRhSpaces.sol";
import {LibRhTokens} from "./libraries/LibRhTokens.sol";

/// @notice One community, as the grid and its page show it.
struct RhCommunityView {
    uint256 id;
    address token;
    uint256 founder; // 0 = the site itself
    bool live;
    bool official;
    bool sandbox;
    bool founderPaid;
    uint8 gateKind;
    uint8 decimals;
    uint256 gateValue;
    uint256 gateNeed; // the floor in base units right now (0 when the supply cannot be read)
    uint256 memberCount;
    uint256 verifiedCount;
    uint256 remaining; // verified slots still needed to go live
    uint256 xp;
    uint256 level;
    uint256 xpWeek; // this ISO week's XP
    uint256 activity; // decayed to now, 1e18 = one unit
    uint8 activityTier; // 0 Dormant, 1 Warm, 2 Active, 3 Hot, 4 Blazing
    uint64 createdAt;
    uint64 wentLiveAt;
    uint256 runningVotes;
}

/// @notice One member of a community.
struct RhCommunityMemberView {
    uint256 account;
    bool member;
    bool verified;
    bool founder;
    uint64 joinedAt;
    uint64 checkedAt;
    uint256 convictionXp;
    uint256 convictionLevel;
}

/// @notice One row of a weekly board.
struct RhBoardRow {
    uint256 id;
    uint256 xp;
    uint256 members;
}

/// @notice One proposal. While a round runs only its turnout shows, as on the site.
struct RhProposalView {
    uint256 id;
    uint256 community;
    uint256 author;
    bytes32 textHash;
    uint8 status;
    uint8 reason;
    uint8 round;
    uint256 electorate;
    uint256 quorumR1;
    uint256 quorumR2;
    uint256 ballots; // turnout of the running round
    bool r1Shown;
    uint256[3] r1; // yes, no, abstain once round 1 closed
    bool r2Shown;
    uint256[3] r2;
    uint64 createdAt;
    uint64 openedAt;
    uint64 endsAt;
    uint64 resolvedAt;
    uint64 deadline;
    bool due; // past its clock and not yet settled
    uint8 dueStatus; // what settling it now would make it
    uint8 dueReason;
}

/**
 * @title RhCommunityViewFacet
 * @notice Read side of communities and proposals, and the IRhSpaces answers
 *         rhSocial asks before a post (and before acting on a private one).
 *         Sorting (the grid, the roster by conviction) is the reader's job:
 *         lists come in pages.
 */
contract RhCommunityViewFacet is IRhSpaces {
    uint256 private constant PAGE_MAX = 200;

    // ------------------------------------------------------------------
    // IRhSpaces
    // ------------------------------------------------------------------

    /// @notice May `account` post in `space` now? A community wall (public, or the holders-only wall of a
    ///         community that has one): the community is live, the account holds a verified slot and (outside
    ///         the sandbox) the floor, read now. A squad wall: a verified member who passes the gate now. A
    ///         read-only account may not post anywhere. rhSocial also reads it as "may read the private space".
    function rhSpaceCanPost(uint256 space, uint256 account) external view returns (bool) {
        if (!LibRhAccounts.exists(account)) return false;
        if (LibRhAccounts.isReadOnly(account)) return false;
        (uint8 kind, uint256 id) = LibRhCommunity.splitSpace(space);
        if (kind == RH_SPACE_SQUAD) return LibRhCommunity.squadMemberNow(id, account);
        if (kind != RH_SPACE_COMMUNITY && kind != RH_SPACE_HOLDERS) return false;
        if (id == 0 || id > LibRhCommunity.s().communityCount) return false;
        RhCommunity storage c = LibRhCommunity.s().communities[id];
        if (!LibRhCommunity.isLive(c)) return false;
        if (kind == RH_SPACE_HOLDERS && LibRhCommunity.isSandbox(c)) return false;
        return LibRhCommunity.slotHoldsNow(id, account, false);
    }

    /// @notice Squad walls and holders-only walls are private; a community's public wall is not.
    function rhSpaceIsPrivate(uint256 space) external pure returns (bool) {
        uint8 kind = uint8(space >> 248);
        return kind == RH_SPACE_SQUAD || kind == RH_SPACE_HOLDERS;
    }

    /// @notice May `account` read `space`? Public walls: anyone. A holders-only wall: a verified holder who holds
    ///         the floor now (never in the sandbox). A squad wall: a verified member who passes the gate now.
    ///         The game server asks this before it shows private words (the author always sees their own).
    function rhSpaceCanRead(uint256 space, uint256 account) external view returns (bool) {
        (uint8 kind, uint256 id) = LibRhCommunity.splitSpace(space);
        if (kind == RH_SPACE_SQUAD) return LibRhCommunity.squadMemberNow(id, account);
        if (kind != RH_SPACE_HOLDERS) return true;
        if (id == 0 || id > LibRhCommunity.s().communityCount) return false;
        if (LibRhCommunity.isSandbox(LibRhCommunity.s().communities[id])) return false;
        return LibRhCommunity.slotHoldsNow(id, account, false);
    }

    // ------------------------------------------------------------------
    // communities
    // ------------------------------------------------------------------

    function rhCommunityCount() external view returns (uint256) {
        return LibRhCommunity.s().communityCount;
    }

    /// @notice The community of a token (K12), 0 for none. The sandbox tags nothing.
    function rhCommunityOfToken(address token) external view returns (uint256 cid) {
        cid = LibRhCommunity.s().communityOfToken[token];
        if (cid != 0 && LibRhCommunity.isSandbox(LibRhCommunity.s().communities[cid])) cid = 0;
    }

    function rhCommunity(uint256 cid) external view returns (RhCommunityView memory v) {
        RhCommunity storage c = LibRhCommunity.community(cid);
        v.id = cid;
        v.token = c.token;
        v.founder = c.founder;
        v.live = LibRhCommunity.isLive(c);
        v.official = c.flags & RH_COMM_OFFICIAL != 0;
        v.sandbox = LibRhCommunity.isSandbox(c);
        v.founderPaid = c.flags & RH_COMM_FOUNDER_PAID != 0;
        v.gateKind = c.gateKind;
        v.decimals = c.decimals;
        v.gateValue = c.gateValue;
        (, v.gateNeed) = LibRhCommunity.need(c.gateKind, c.token, c.gateValue);
        v.memberCount = c.memberCount;
        v.verifiedCount = c.verifiedCount;
        v.remaining = v.live || c.verifiedCount >= RH_LIVE_THRESHOLD ? 0 : RH_LIVE_THRESHOLD - c.verifiedCount;
        v.xp = c.xp;
        v.level = LibRhPoints.levelOf(c.xp);
        v.xpWeek = c.weekKey == LibRhPoints.week(block.timestamp) ? c.xpWeek : 0;
        v.activity = LibRhCommunity.decay(c.activity, c.activityAt == 0 ? 0 : block.timestamp - c.activityAt);
        v.activityTier = _tier(v.activity);
        v.createdAt = c.createdAt;
        v.wentLiveAt = c.wentLiveAt;
        v.runningVotes = LibRhCommunity.s().liveProposals[cid].length;
    }

    function rhCommunityMember(uint256 cid, uint256 account) external view returns (RhCommunityMemberView memory) {
        LibRhCommunity.community(cid);
        return _member(cid, account);
    }

    /// @notice The roster (K8), a page of at most 200 in joining order with swaps on leave; sort by conviction
    ///         on the reader's side.
    function rhCommunityMembers(uint256 cid, uint256 offset, uint256 limit)
        external
        view
        returns (RhCommunityMemberView[] memory list, uint256 total)
    {
        LibRhCommunity.community(cid);
        uint256[] storage roster = LibRhCommunity.s().roster[cid];
        total = roster.length;
        uint256 n = _page(total, offset, limit);
        list = new RhCommunityMemberView[](n);
        for (uint256 i; i < n; ++i) {
            list[i] = _member(cid, roster[offset + i]);
        }
    }

    /// @notice The communities `account` belongs to (verified or not).
    function rhCommunitiesOf(uint256 account) external view returns (uint256[] memory) {
        return LibRhCommunity.s().communitiesOf[account];
    }

    /// @notice What `account` holds against the community's floor now (the sandbox needs nothing).
    function rhCommunityHolds(uint256 cid, uint256 account)
        external
        view
        returns (bool readable, bool ok, uint256 held, uint256 needed)
    {
        return LibRhCommunity.holdsFloor(LibRhCommunity.community(cid), account);
    }

    /// @notice A week's community board (K5): its top 20 by community XP, then members, then id. `week` is the
    ///         ISO week number of LibRhPoints.week (0 = this week).
    function rhCommunityWeekly(uint256 week) external view returns (uint256 wk, RhBoardRow[] memory rows) {
        wk = week == 0 ? LibRhPoints.week(block.timestamp) : week;
        RhBoardEntry[] storage board = LibRhCommunity.s().communityBoard[wk];
        rows = new RhBoardRow[](board.length);
        for (uint256 i; i < rows.length; ++i) {
            uint256 id = board[i].id;
            rows[i] = RhBoardRow({id: id, xp: board[i].xp, members: LibRhCommunity.s().communities[id].memberCount});
        }
        _sort(rows);
    }

    // ------------------------------------------------------------------
    // proposals
    // ------------------------------------------------------------------

    function rhProposalCount() external view returns (uint256) {
        return LibRhCommunity.s().proposalCount;
    }

    /// @notice A page of a community's proposals, oldest first.
    function rhProposalsOf(uint256 cid, uint256 offset, uint256 limit) external view returns (uint256[] memory ids, uint256 total) {
        uint256[] storage all = LibRhCommunity.s().proposalsOf[cid];
        total = all.length;
        uint256 n = _page(total, offset, limit);
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            ids[i] = all[offset + i];
        }
    }

    /// @notice The community's running votes (open or in round 2, at most five).
    function rhProposalsRunning(uint256 cid) external view returns (uint256[] memory) {
        return LibRhCommunity.s().liveProposals[cid];
    }

    function rhProposal(uint256 pid) external view returns (RhProposalView memory v) {
        RhProposal storage p = LibRhCommunity.proposal(pid);
        v.id = pid;
        v.community = p.community;
        v.author = p.author;
        v.textHash = p.textHash;
        v.status = p.status;
        v.reason = p.reason;
        v.round = p.status == RH_PROP_ROUND2 || p.r2OpenedAt != 0 ? 2 : 1;
        v.electorate = p.electorate;
        v.quorumR1 = p.quorumR1;
        v.quorumR2 = p.quorumR2;
        bool running = p.status == RH_PROP_OPEN || p.status == RH_PROP_ROUND2;
        uint32[3] memory now_ = v.round == 1 ? p.r1 : p.r2;
        if (running) v.ballots = uint256(now_[0]) + now_[1] + now_[2];
        v.r1Shown = p.status != RH_PROP_DRAFT && p.status != RH_PROP_OPEN && p.status != RH_PROP_WITHDRAWN && p.openedAt != 0;
        if (v.r1Shown) v.r1 = [uint256(p.r1[0]), p.r1[1], p.r1[2]];
        v.r2Shown = p.r2OpenedAt != 0 && !running;
        if (v.r2Shown) v.r2 = [uint256(p.r2[0]), p.r2[1], p.r2[2]];
        v.createdAt = p.createdAt;
        v.openedAt = p.openedAt;
        v.endsAt = p.status == RH_PROP_ROUND2 ? p.r2EndsAt : p.r1EndsAt;
        v.resolvedAt = p.resolvedAt;
        v.deadline = p.deadline;
        v.due = p.deadline != 0 && p.deadline <= block.timestamp;
        if (v.due) {
            if (p.status == RH_PROP_DRAFT) (v.dueStatus, v.dueReason) = (RH_PROP_EXPIRED, RH_WHY_DRAFT_NEVER_OPENED);
            else (v.dueStatus, v.dueReason) = LibRhCommunity.outcome(v.round, now_[0], now_[1], now_[2], v.round == 1 ? p.quorumR1 : p.quorumR2);
        }
    }

    /// @notice A ballot (0 none, 1 yes, 2 no, 3 abstain). Public on-chain, whatever the views show.
    function rhProposalBallot(uint256 pid, uint256 round, uint256 account) external view returns (uint8) {
        return LibRhCommunity.s().ballots[pid][round][account];
    }

    /// @notice Whether `account` may vote now, and why not: 0 may, 1 not running, 2 not a member, 3 no verified
    ///         slot, 4 joined in or after the vote's opening second, 5 already voted this round, 6 read-only. A
    ///         round past its clock is judged as the ballot would settle it first (`rhProposal`'s `dueStatus`):
    ///         a round 1 that promotes takes the ballot in round 2.
    function rhProposalCanVote(uint256 pid, uint256 account) external view returns (bool, uint8 why) {
        RhProposal storage p = LibRhCommunity.proposal(pid);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        RhCommunityMember storage m = st.members[p.community][account];
        uint8 status = p.status;
        if (p.deadline != 0 && p.deadline <= block.timestamp) {
            if (status == RH_PROP_OPEN) {
                (status,) = LibRhCommunity.outcome(1, p.r1[0], p.r1[1], p.r1[2], p.quorumR1);
            } else {
                status = 0; // a due draft expires; a due round 2 closes
            }
        }
        uint256 round = status == RH_PROP_ROUND2 ? 2 : 1;
        if (status != RH_PROP_OPEN && status != RH_PROP_ROUND2) why = 1;
        else if (m.slot == 0) why = 2;
        else if (m.vslot == 0) why = 3;
        else if (m.joinedAt >= p.openedAt) why = 4;
        else if (st.ballots[pid][round][account] != 0) why = 5;
        else if (LibRhAccounts.isReadOnly(account)) why = 6;
        return (why == 0, why);
    }

    /// @notice Is `token` listed (`rhTokenSetListed`)? Calls, Sent Its and new communities need it. A quote asset
    ///         never is.
    function rhTokenIsListed(address token) external view returns (bool) {
        return LibRhTokens.isListed(token);
    }

    // ------------------------------------------------------------------
    // titles
    // ------------------------------------------------------------------

    /// @notice convictionTitleFor: Newcomer → Curious (5) → … → Ride-or-Die (99).
    function rhConvictionTitle(uint256 level) external pure returns (string memory) {
        if (level >= 99) return unicode"Ride-or-Die 🪦";
        if (level >= 90) return "True Believer";
        if (level >= 75) return "Zealot";
        if (level >= 60) return "Devotee";
        if (level >= 45) return "Faithful";
        if (level >= 30) return "Regular";
        if (level >= 15) return "Committed";
        if (level >= 5) return "Curious";
        return "Newcomer";
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _member(uint256 cid, uint256 account) private view returns (RhCommunityMemberView memory v) {
        RhCommunityMember storage m = LibRhCommunity.s().members[cid][account];
        v.account = account;
        v.member = m.slot != 0;
        v.verified = m.vslot != 0;
        v.founder = account != 0 && LibRhCommunity.s().communities[cid].founder == account;
        v.joinedAt = m.joinedAt;
        v.checkedAt = m.checkedAt;
        v.convictionXp = m.convictionXp;
        v.convictionLevel = LibRhPoints.levelOf(m.convictionXp);
    }

    function _page(uint256 total, uint256 offset, uint256 limit) private pure returns (uint256 n) {
        if (limit > PAGE_MAX) limit = PAGE_MAX;
        if (offset >= total) return 0;
        n = total - offset < limit ? total - offset : limit;
    }

    /// @dev ACT_TIERS: Dormant 0, Warm 5, Active 25, Hot 75, Blazing 200.
    function _tier(uint256 a) private pure returns (uint8) {
        if (a >= 200e18) return 4;
        if (a >= 75e18) return 3;
        if (a >= 25e18) return 2;
        if (a >= 5e18) return 1;
        return 0;
    }

    /// @dev Insertion sort of at most 20 rows: XP, then members, descending; then id ascending.
    function _sort(RhBoardRow[] memory rows) private pure {
        for (uint256 i = 1; i < rows.length; ++i) {
            RhBoardRow memory r = rows[i];
            uint256 j = i;
            while (j > 0 && _before(r, rows[j - 1])) {
                rows[j] = rows[j - 1];
                --j;
            }
            rows[j] = r;
        }
    }

    function _before(RhBoardRow memory a, RhBoardRow memory b) private pure returns (bool) {
        if (a.xp != b.xp) return a.xp > b.xp;
        if (a.members != b.members) return a.members > b.members;
        return a.id < b.id;
    }
}
