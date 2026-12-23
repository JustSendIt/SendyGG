// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhCommunity.sol";

/**
 * @title RhSquadFacet
 * @notice Send Squads (Q1-Q7): token-gated groups whose calls score for the
 *         squad, not the person. The gate is fixed forever at creation (none,
 *         an amount of a token, or a share of its supply) and read on-chain
 *         over the account's linked wallets; the creator must pass it.
 * @dev    A squad's wall is private: the chain lists its members and flags
 *         the space private (`rhSpaceIsPrivate`), and the game server shows
 *         the words only to them. The bio and pictures are hashes in the game
 *         server's store. Squad points (`squadxp`) come from rhCalls through
 *         `rhSquadCredit` and are never Send Power.
 */
contract RhSquadFacet is Guarded {
    bytes32 private constant MODULE = LibRhCommunity.MODULE;

    // ------------------------------------------------------------------
    // members
    // ------------------------------------------------------------------

    /// @notice Starts a squad (Q1). `name` is already trimmed with its whitespace collapsed: 3-40 of letters,
    ///         digits, `_`, spaces and `. - ' $ & ! ?`, one name per owner (any case). Ten squads per person in
    ///         all, three per UTC day.
    /// @param bio    salted hash of the bio (0 = none); its words (≤ 280 characters) are the game server's
    /// @param avatar the picture's content hash (0 = none); never the same upload as `banner`
    /// @param gateKind RH_GATE_NONE, RH_GATE_TOKENS (base units, > 0 and ≤ 1e18 whole tokens) or RH_GATE_PCT
    ///                 (100 = 0.01 % to 1,000,000 = 100 % of totalSupply); the token must answer decimals()
    function rhSquadCreate(
        string calldata name,
        bytes32 bio,
        bytes32 avatar,
        bytes32 banner,
        address gateToken,
        uint8 gateKind,
        uint256 gateValue
    ) external whenNotPaused(MODULE) returns (uint256 sid) {
        uint256 account = LibRhAccounts.activeActor();
        bytes32 key = LibRhCommunity.nameKey(name, true);
        uint8 dec = _gate(gateToken, gateKind, gateValue);
        if (gateKind != RH_GATE_NONE) LibRhCommunity.requirePasses(account, gateKind, gateToken, gateValue);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        if (st.squadByName[account][key] != 0) revert RhSquadNameTaken(account);
        if (st.squadsStarted[account] >= RH_SQUADS_PER_PERSON) revert RhSquadLimit(account);
        if (avatar != bytes32(0) && avatar == banner) revert RhSamePicture();
        LibRhAccounts.rateLimit(account, "sqcreate", RH_SQUADS_PER_DAY, 1 days);
        st.squadsStarted[account]++;
        sid = _store(account, key, gateToken, gateKind, gateValue, dec, 0);
        _profile(sid, name, bio, avatar, banner);
        LibRhCommunity.addSquadMember(sid, account, RH_ROLE_OWNER);
    }

    /// @notice The owner's settings: name, bio and pictures, nothing else (the gate never changes).
    function rhSquadSetProfile(uint256 sid, string calldata name, bytes32 bio, bytes32 avatar, bytes32 banner)
        external
        whenNotPaused(MODULE)
    {
        uint256 account = LibRhAccounts.activeActor();
        RhSquad storage q = LibRhCommunity.squad(sid);
        if (q.owner != account) revert RhNotSquadOwner(sid, account);
        LibRhAccounts.rateLimit(account, "sqedit", RH_SQUAD_EDITS_PER_HOUR, 1 hours);
        bytes32 key = LibRhCommunity.nameKey(name, true);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        if (key != q.nameKey) {
            if (st.squadByName[account][key] != 0) revert RhSquadNameTaken(account);
            delete st.squadByName[account][q.nameKey];
            st.squadByName[account][key] = sid;
            q.nameKey = key;
        }
        if (avatar != bytes32(0) && avatar == banner) revert RhSamePicture();
        _profile(sid, name, bio, avatar, banner);
    }

    /// @notice Joins a squad, or re-verifies a paused membership (Q2): the gate is read fresh; at 500 verified
    ///         members only paused members may come back.
    /// @return joined false when already a verified member
    function rhSquadJoin(uint256 sid) external whenNotPaused(MODULE) returns (bool joined) {
        uint256 account = LibRhAccounts.activeActor();
        RhSquad storage q = LibRhCommunity.squad(sid);
        LibRhAccounts.rateLimit(account, "sqjoin", RH_JOINS_PER_WINDOW, RH_JOIN_WINDOW);
        RhSquadMember storage m = LibRhCommunity.s().squadMembers[sid][account];
        if (m.verified) return false;
        bool isNew = m.slot == 0;
        if (isNew && q.memberCount >= RH_SQUAD_MAX_MEMBERS) revert RhSquadFull(sid);
        LibRhCommunity.requirePasses(account, q.gateKind, q.gateToken, q.gateValue);
        if (isNew) {
            LibRhCommunity.addSquadMember(sid, account, RH_ROLE_MEMBER);
        } else {
            m.verified = true;
            m.checkedAt = uint64(block.timestamp);
            q.memberCount++;
        }
        emit IRhCommunityEvents.RhSquadJoined(sid, account, !isNew);
        return true;
    }

    /// @notice Leaves a squad. The owner cannot leave their own squad.
    /// @return left false when the account was not a member
    function rhSquadLeave(uint256 sid) external returns (bool left) {
        uint256 account = LibRhAccounts.actor();
        RhSquad storage q = LibRhCommunity.squad(sid);
        LibRhAccounts.rateLimit(account, "sqjoin", RH_JOINS_PER_WINDOW, RH_JOIN_WINDOW);
        if (q.owner == account) revert RhSquadOwnerCannotLeave(sid);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        RhSquadMember storage m = st.squadMembers[sid][account];
        if (m.slot == 0) return false;
        if (m.verified) q.memberCount--;
        uint256[] storage roster = st.squadRoster[sid];
        uint256 at = m.slot - 1;
        uint256 last = roster[roster.length - 1];
        roster[at] = last;
        st.squadMembers[sid][last].slot = uint32(at + 1);
        roster.pop();
        uint256[] storage mine = st.squadsOf[account];
        uint256 aat = m.aslot - 1;
        uint256 alast = mine[mine.length - 1];
        mine[aat] = alast;
        st.squadMembers[alast][account].aslot = uint32(aat + 1);
        mine.pop();
        delete st.squadMembers[sid][account];
        emit IRhCommunityEvents.RhSquadLeft(sid, account);
        return true;
    }

    // ------------------------------------------------------------------
    // the hook rhCalls calls (self-call)
    // ------------------------------------------------------------------

    /// @notice Credits squad points (the site's awardSquadXp): a squad call's opening award, its X ladder, its
    ///         hold bonus and members' Sent It awards, as rhCalls computes them. Once per `ref` (0 = no dedupe).
    ///         Only the diamond may call it; while the module is paused it credits nothing.
    /// @return credited what was added (0 for a spent ref)
    function rhSquadCredit(uint256 sid, uint256 account, uint256 amount, bytes32 ref) external returns (uint256 credited) {
        LibRhCommunity.requireSelfCall();
        if (LibGuard.s().paused[MODULE]) return 0;
        return LibRhCommunity.squadXp(sid, account, amount, ref);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Opens a squad run by the site itself (the house squad): official, with no owner account. Its
    ///         name may use any characters (the site seeds "$GWC 2% Squad"), 3-40 bytes.
    function rhSquadOwnerOpen(
        string calldata name,
        bytes32 bio,
        bytes32 avatar,
        bytes32 banner,
        address gateToken,
        uint8 gateKind,
        uint256 gateValue
    ) external onlyOwner returns (uint256 sid) {
        bytes32 key = LibRhCommunity.nameKey(name, false);
        uint8 dec = _gate(gateToken, gateKind, gateValue);
        if (LibRhCommunity.s().squadByName[0][key] != 0) revert RhSquadNameTaken(0);
        if (avatar != bytes32(0) && avatar == banner) revert RhSamePicture();
        sid = _store(0, key, gateToken, gateKind, gateValue, dec, RH_SQUAD_OFFICIAL);
        _profile(sid, name, bio, avatar, banner);
    }

    /// @notice Flags a squad official (listed first) or clears the flag.
    function rhSquadSetOfficial(uint256 sid, bool official) external onlyOwner {
        RhSquad storage q = LibRhCommunity.squad(sid);
        if (official) q.flags |= RH_SQUAD_OFFICIAL;
        else q.flags &= ~RH_SQUAD_OFFICIAL;
        emit IRhCommunityEvents.RhSquadOfficialSet(sid, official);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _gate(address token, uint8 kind, uint256 value) private view returns (uint8) {
        if (kind == RH_GATE_NONE) {
            if (token != address(0) || value != 0) revert RhBadGate(kind, value);
            return 0;
        }
        return LibRhCommunity.validateGate(token, kind, value);
    }

    function _store(uint256 owner, bytes32 key, address token, uint8 kind, uint256 value, uint8 dec, uint32 flags)
        private
        returns (uint256 sid)
    {
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        sid = ++st.squadCount;
        RhSquad storage q = st.squads[sid];
        q.owner = uint64(owner);
        q.createdAt = uint64(block.timestamp);
        q.flags = flags;
        q.gateKind = kind;
        q.decimals = dec;
        q.gateToken = token;
        q.gateValue = value;
        q.nameKey = key;
        st.squadByName[owner][key] = sid;
        emit IRhCommunityEvents.RhSquadCreated(sid, owner, token, kind, value);
    }

    function _profile(uint256 sid, string calldata name, bytes32 bio, bytes32 avatar, bytes32 banner) private {
        RhSquad storage q = LibRhCommunity.s().squads[sid];
        q.name = name;
        q.bio = bio;
        q.avatar = avatar;
        q.banner = banner;
        emit IRhCommunityEvents.RhSquadProfileSet(sid, name, bio, avatar, banner);
    }
}
