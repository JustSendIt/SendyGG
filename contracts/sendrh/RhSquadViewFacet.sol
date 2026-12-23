// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints} from "./libraries/LibRhPoints.sol";
import "./libraries/LibRhCommunity.sol";

/// @notice One squad, as its card and page show it.
struct RhSquadView {
    uint256 id;
    uint256 owner; // 0 = the site itself
    string name;
    bytes32 bio;
    bytes32 avatar;
    bytes32 banner;
    bool official;
    address gateToken;
    uint8 gateKind;
    uint8 decimals;
    uint256 gateValue;
    uint256 gateNeed; // the gate in base units right now (a % gate: of the live supply; 0 if unreadable)
    uint256 memberCount; // verified members
    uint256 rosterCount; // members, paused ones included
    uint256 xp;
    uint256 level;
    uint256 xpWeek;
    uint256 xpLast;
    uint64 createdAt;
}

/// @notice One squad member.
struct RhSquadMemberView {
    uint256 account;
    bool member;
    bool verified; // false = paused
    uint8 role; // 1 member, 2 owner
    uint64 joinedAt;
    uint64 checkedAt;
}

/// @notice One row of the squads' weekly board.
struct RhSquadBoardRow {
    uint256 id;
    uint256 xp;
    uint256 members;
}

/**
 * @title RhSquadViewFacet
 * @notice Read side of Send Squads: cards, members, the gate read now, the
 *         weekly board with last week's top three, and what rhCalls asks
 *         before it accepts a squad call. The chain lists members openly
 *         (decision 1); the squad's words stay with the game server.
 */
contract RhSquadViewFacet {
    uint256 private constant PAGE_MAX = 200;

    function rhSquadCount() external view returns (uint256) {
        return LibRhCommunity.s().squadCount;
    }

    function rhSquad(uint256 sid) external view returns (RhSquadView memory v) {
        RhSquad storage q = LibRhCommunity.squad(sid);
        v.id = sid;
        v.owner = q.owner;
        v.name = q.name;
        v.bio = q.bio;
        v.avatar = q.avatar;
        v.banner = q.banner;
        v.official = q.flags & RH_SQUAD_OFFICIAL != 0;
        v.gateToken = q.gateToken;
        v.gateKind = q.gateKind;
        v.decimals = q.decimals;
        v.gateValue = q.gateValue;
        (, v.gateNeed) = LibRhCommunity.need(q.gateKind, q.gateToken, q.gateValue);
        v.memberCount = q.memberCount;
        v.rosterCount = LibRhCommunity.s().squadRoster[sid].length;
        v.xp = q.xp;
        v.level = LibRhPoints.levelOf(q.xp);
        (v.xpWeek, v.xpLast) = LibRhCommunity.squadWeekNums(q);
        v.createdAt = q.createdAt;
    }

    /// @notice The squad `owner` runs under `name` (any case), 0 for none.
    function rhSquadOfName(uint256 owner, string calldata name) external view returns (uint256) {
        return LibRhCommunity.s().squadByName[owner][LibRhCommunity.nameKey(name, false)];
    }

    function rhSquadMember(uint256 sid, uint256 account) external view returns (RhSquadMemberView memory) {
        LibRhCommunity.squad(sid);
        return _member(sid, account);
    }

    /// @notice A page of the members (at most 200), paused ones included.
    function rhSquadMembers(uint256 sid, uint256 offset, uint256 limit)
        external
        view
        returns (RhSquadMemberView[] memory list, uint256 total)
    {
        LibRhCommunity.squad(sid);
        uint256[] storage roster = LibRhCommunity.s().squadRoster[sid];
        total = roster.length;
        uint256 n;
        if (limit > PAGE_MAX) limit = PAGE_MAX;
        if (offset < total) n = total - offset < limit ? total - offset : limit;
        list = new RhSquadMemberView[](n);
        for (uint256 i; i < n; ++i) {
            list[i] = _member(sid, roster[offset + i]);
        }
    }

    /// @notice Every squad `account` belongs to, paused memberships included (rhCalls' squad picker).
    function rhSquadMemberOf(uint256 account) external view returns (uint256[] memory) {
        return LibRhCommunity.s().squadsOf[account];
    }

    /// @notice May `account` send a call to squad `sid` now? A verified member who passes the gate now and is
    ///         not read-only (rhCalls asks this; a failed read answers false).
    function rhSquadCanCall(uint256 sid, uint256 account) external view returns (bool) {
        if (LibRhAccounts.isReadOnly(account)) return false;
        return LibRhCommunity.squadMemberNow(sid, account);
    }

    /// @notice What `account` holds against the squad's gate now.
    function rhSquadHolds(uint256 sid, uint256 account)
        external
        view
        returns (bool readable, bool ok, uint256 held, uint256 needed)
    {
        return LibRhCommunity.squadPasses(LibRhCommunity.squad(sid), account);
    }

    /// @notice The weekly board (Q6): this week's top 20 by squad XP, then members, then id; and last week's
    ///         top 3 by its XP, then members.
    function rhSquadWeekly()
        external
        view
        returns (uint256 week, RhSquadBoardRow[] memory board, RhSquadBoardRow[] memory last)
    {
        week = LibRhPoints.week(block.timestamp);
        board = _rows(week);
        RhSquadBoardRow[] memory prev = _rows(week - 1);
        uint256 n = prev.length < RH_BOARD_LAST_TOP ? prev.length : RH_BOARD_LAST_TOP;
        last = new RhSquadBoardRow[](n);
        for (uint256 i; i < n; ++i) {
            last[i] = prev[i];
        }
    }

    function _rows(uint256 wk) private view returns (RhSquadBoardRow[] memory rows) {
        RhBoardEntry[] storage b = LibRhCommunity.s().squadBoard[wk];
        rows = new RhSquadBoardRow[](b.length);
        for (uint256 i; i < rows.length; ++i) {
            uint256 id = b[i].id;
            rows[i] = RhSquadBoardRow({id: id, xp: b[i].xp, members: LibRhCommunity.s().squads[id].memberCount});
        }
        for (uint256 i = 1; i < rows.length; ++i) {
            RhSquadBoardRow memory r = rows[i];
            uint256 j = i;
            while (j > 0 && _before(r, rows[j - 1])) {
                rows[j] = rows[j - 1];
                --j;
            }
            rows[j] = r;
        }
    }

    function _before(RhSquadBoardRow memory a, RhSquadBoardRow memory b) private pure returns (bool) {
        if (a.xp != b.xp) return a.xp > b.xp;
        if (a.members != b.members) return a.members > b.members;
        return a.id < b.id;
    }

    function _member(uint256 sid, uint256 account) private view returns (RhSquadMemberView memory v) {
        RhSquadMember storage m = LibRhCommunity.s().squadMembers[sid][account];
        v.account = account;
        v.member = m.slot != 0;
        v.verified = m.verified;
        v.role = m.role;
        v.joinedAt = m.joinedAt;
        v.checkedAt = m.checkedAt;
    }
}
