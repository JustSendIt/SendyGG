// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts, RH_MAX_WALLETS} from "./LibRhAccounts.sol";
import {LibRhPoints, RH_COMMUNITY_FOUNDER, RH_COMMXP, RH_CONVXP, RH_COMMACT, RH_SQUADXP} from "./LibRhPoints.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibRhSocial, RH_POST_ANNOUNCE} from "./LibRhSocial.sol";

// ----------------------------------------------------------------------
// spaces: (kind << 248) | id, the ids rhSocial posts into (IRhSpaces)
// ----------------------------------------------------------------------

// A community's public wall.
uint8 constant RH_SPACE_COMMUNITY = 1;
// A Send Squad's wall (private: its verified members only).
uint8 constant RH_SPACE_SQUAD = 2;
// A community's holders-only wall (private: its verified holders only; the sandbox has none).
uint8 constant RH_SPACE_HOLDERS = 3;

// ----------------------------------------------------------------------
// holding gates (communities and squads)
// ----------------------------------------------------------------------

// No gate: an open squad (or the sandbox community).
uint8 constant RH_GATE_NONE = 0;
// Hold at least `gateValue` base units of the token across the account's wallets.
uint8 constant RH_GATE_TOKENS = 1;
// Hold at least `gateValue` / 1,000,000 of the token's live totalSupply() (four decimals of a percent).
uint8 constant RH_GATE_PCT = 2;
// 100 % of the supply, in gate units (round(pct × 1e4), as the site stores it).
uint256 constant RH_PCT_SCALE = 1_000_000;
// SQUAD_GATE_PCT_MIN = 0.01 %.
uint256 constant RH_PCT_MIN = 100;
// SQUAD_GATE_PCT_MAX = 100 %.
uint256 constant RH_PCT_MAX = 1_000_000;
// A token gate is at most 1e18 whole tokens (the site's `amount <= 1e18`).
uint256 constant RH_TOKENS_MAX_WHOLE = 1e18;
// The site's toWei works up to 36 decimals.
uint8 constant RH_MAX_DECIMALS = 36;
// Gas each token read may use (a token is untrusted code; a failed read is "unreadable", never "holds nothing").
uint256 constant RH_READ_GAS = 60_000;

// ----------------------------------------------------------------------
// communities (K1-K12)
// ----------------------------------------------------------------------

uint32 constant RH_COMM_LIVE = 1;
uint32 constant RH_COMM_OFFICIAL = 2;
uint32 constant RH_COMM_SANDBOX = 4;
uint32 constant RH_COMM_FOUNDER_PAID = 8;

// LIVE_THRESHOLD: verified slots that take a community live.
uint256 constant RH_LIVE_THRESHOLD = 10;
// FOUNDER_BONUS: the one-time base paid through award (ref commfound:u<account>).
uint256 constant RH_FOUNDER_BONUS = 15_000;
// Communities one account may start per UTC day (commnew).
uint256 constant RH_STARTS_PER_DAY = 3;
// Joins and leaves share 30 per 10 minutes (commjoin); squads the same (sqjoin).
uint256 constant RH_JOINS_PER_WINDOW = 30;
uint256 constant RH_JOIN_WINDOW = 10 minutes;
// A pending community holds at most this many verified slots (only reachable when reads keep failing);
// it bounds the re-read the tipping join does.
uint256 constant RH_PENDING_VERIFIED_MAX = 30;

// Invite posts: real wall posts through rhSocial (RH_POST_ANNOUNCE, as the founder, on the community's wall),
// once when a community is started and once when it goes live, as the site's communityInvitePost.
uint8 constant RH_INVITE_STARTED = 1;
uint8 constant RH_INVITE_LIVE = 2;

// Wall actions credited through rhSpaceCredit.
uint8 constant RH_ACT_POST = 1; // a post on a community wall
uint8 constant RH_ACT_COMMENT = 2; // a comment on a community post
uint8 constant RH_ACT_REACT = 3; // a new reaction on a community post (the author's community XP, the reactor's conviction)
uint8 constant RH_ACT_CALL = 4; // a Send Call on the community's token by a verified member
uint8 constant RH_ACT_PROP_VOTE = 5; // a proposal ballot (this module's own)
uint8 constant RH_ACT_PROP_OPEN = 6; // a proposal opened (this module's own)

// Community XP kinds (the ref families of the site's COMM_XP).
uint8 constant RH_XP_JOIN = 0;
uint8 constant RH_XP_WALL_POST = 1;
uint8 constant RH_XP_WALL_REACT_GET = 2;
uint8 constant RH_XP_WALL_COMMENT = 3;
uint8 constant RH_XP_SEND_CALL = 4;
uint8 constant RH_XP_PROP_VOTE = 5; // capped by wall_react_get's count, never counted in it (server.js:19905)

// COMM_XP
uint256 constant RH_CXP_JOIN = 200;
uint256 constant RH_CXP_WALL_POST = 30;
uint256 constant RH_CXP_WALL_REACT_GET = 4;
uint256 constant RH_CXP_WALL_COMMENT = 10;
uint256 constant RH_CXP_SEND_CALL = 40;
// COMM_XP_DAILY_CAP: scoring events per community per day
uint256 constant RH_CXP_CAP_WALL_POST = 400;
uint256 constant RH_CXP_CAP_WALL_REACT_GET = 300;
uint256 constant RH_CXP_CAP_WALL_COMMENT = 200;
uint256 constant RH_CXP_CAP_SEND_CALL = 200;
// COMM_XP_PER_USER_DAY
uint256 constant RH_CXP_PER_USER_DAY = 250;
// CONV_XP
uint256 constant RH_CONV_JOIN = 40;
uint256 constant RH_CONV_WALL_POST = 20;
uint256 constant RH_CONV_WALL_COMMENT = 6;
uint256 constant RH_CONV_WALL_REACT_GIVE = 2;
uint256 constant RH_CONV_SEND_CALL = 30;
// CONV_DAILY_CAP
uint256 constant RH_CONV_DAILY_CAP = 150;

// Activity (grid sort): COMM_HALFLIFE and the weights; 1e18 = one unit.
uint256 constant RH_ACT_HALF_LIFE = 12 hours;
uint256 constant RH_W_JOIN = 5;
uint256 constant RH_W_POST = 3;
uint256 constant RH_W_REACT = 1;
uint256 constant RH_W_PROP = 4;

// The weekly boards keep the top 20 of each ISO week; a squad board also shows last week's top 3.
uint256 constant RH_BOARD_TOP = 20;
uint256 constant RH_BOARD_LAST_TOP = 3;

// ----------------------------------------------------------------------
// proposals (P1)
// ----------------------------------------------------------------------

uint8 constant RH_PROP_DRAFT = 1;
uint8 constant RH_PROP_OPEN = 2;
uint8 constant RH_PROP_ROUND2 = 3;
uint8 constant RH_PROP_PASSED = 4;
uint8 constant RH_PROP_REJECTED = 5;
uint8 constant RH_PROP_EXPIRED = 6;
uint8 constant RH_PROP_WITHDRAWN = 7;

uint8 constant RH_WHY_NONE = 0;
uint8 constant RH_WHY_DRAFT_NEVER_OPENED = 1;
uint8 constant RH_WHY_R1_NO_QUORUM = 2;
uint8 constant RH_WHY_R2_NO_QUORUM = 3;
uint8 constant RH_WHY_R1_NO_DECISIVE = 4;
uint8 constant RH_WHY_R2_NO_DECISIVE = 5;
uint8 constant RH_WHY_R1_BELOW_50 = 6;
uint8 constant RH_WHY_R2_BELOW_75 = 7;
uint8 constant RH_WHY_PASSED = 8;

uint8 constant RH_YES = 1;
uint8 constant RH_NO = 2;
uint8 constant RH_ABSTAIN = 3;

uint256 constant RH_PROP_DRAFT_TTL = 1 days;
uint256 constant RH_PROP_R1 = 3 days;
uint256 constant RH_PROP_R2 = 2 days;
uint256 constant RH_Q1_BPS = 2_000; // frac 0.20
uint256 constant RH_Q1_MIN = 5;
uint256 constant RH_Q1_MAX = 50;
uint256 constant RH_Q2_BPS = 3_000; // frac 0.30
uint256 constant RH_Q2_MIN = 6;
uint256 constant RH_Q2_MAX = 60;
uint256 constant RH_PROP_OPEN_PER_USER = 1;
uint256 constant RH_PROP_OPEN_PER_COMM = 5;
uint256 constant RH_PROP_DRAFTS_PER_DAY = 5;
// Ballots: 30 per 10 minutes (propvote).
uint256 constant RH_PROP_VOTES_PER_WINDOW = 30;

// ----------------------------------------------------------------------
// squads (Q1-Q7)
// ----------------------------------------------------------------------

uint32 constant RH_SQUAD_OFFICIAL = 1;
uint8 constant RH_ROLE_MEMBER = 1;
uint8 constant RH_ROLE_OWNER = 2;
uint256 constant RH_SQUAD_MAX_MEMBERS = 500;
uint256 constant RH_SQUADS_PER_DAY = 3;
uint256 constant RH_SQUADS_PER_PERSON = 10;
uint256 constant RH_SQUAD_NAME_MIN = 3;
uint256 constant RH_SQUAD_NAME_MAX = 40;
// Squad settings: 20 changes per hour (sqedit).
uint256 constant RH_SQUAD_EDITS_PER_HOUR = 20;

// ----------------------------------------------------------------------
// records
// ----------------------------------------------------------------------

struct RhCommunity {
    address token;
    uint64 createdAt;
    uint32 flags; // RH_COMM_*
    uint64 founder; // account id; 0 = the site itself (official communities, the sandbox)
    uint64 wentLiveAt;
    uint32 memberCount;
    uint32 verifiedCount;
    uint8 gateKind;
    uint8 decimals;
    uint256 gateValue;
    uint128 xp;
    uint128 xpWeek;
    uint64 weekKey; // the ISO week xpWeek belongs to
    uint64 activityAt;
    uint128 activity; // 1e18 = one unit, decayed lazily
}

struct RhCommunityMember {
    uint64 joinedAt;
    uint64 checkedAt;
    uint32 slot; // 1-based place in the roster (0 = not a member)
    uint32 vslot; // 1-based place in the verified list (0 = no verified slot)
    uint32 aslot; // 1-based place in the account's community list
    uint128 convictionXp;
}

struct RhSquad {
    uint64 owner; // account id; 0 = the site itself (official squads)
    uint64 createdAt;
    uint32 memberCount; // verified members
    uint32 flags; // RH_SQUAD_*
    uint8 gateKind;
    uint8 decimals;
    address gateToken;
    uint256 gateValue;
    bytes32 nameKey; // keccak256 of the lower-case name (one name per owner)
    bytes32 bio; // salted hash; the words are the game server's
    bytes32 avatar; // content hashes in the game server's store
    bytes32 banner;
    uint128 xp;
    uint128 xpWeek;
    uint128 xpLast;
    uint64 weekKey;
    uint64 lastWeekKey;
    string name;
}

struct RhSquadMember {
    uint64 joinedAt;
    uint64 checkedAt;
    uint32 slot; // 1-based place in the squad roster (0 = not a member)
    uint32 aslot; // 1-based place in the account's squad list
    bool verified; // false = paused
    uint8 role; // RH_ROLE_*
}

struct RhProposal {
    uint64 community;
    uint64 author;
    uint8 status; // RH_PROP_*
    uint8 reason; // RH_WHY_*
    uint32 electorate;
    uint32 quorumR1;
    uint32 quorumR2;
    uint64 createdAt;
    uint64 deadline; // 0 once resolved
    uint64 openedAt;
    uint64 r1EndsAt;
    uint64 r2OpenedAt;
    uint64 r2EndsAt;
    uint64 resolvedAt;
    bytes32 textHash; // salted hash of title and body; the words are the game server's
    uint32[3] r1; // yes, no, abstain: ballots of members still verified who joined by the open
    uint32[3] r2;
}

struct RhBoardEntry {
    uint64 id;
    uint192 xp;
}

// ----------------------------------------------------------------------
// errors
// ----------------------------------------------------------------------

error RhCommunityUnknown(uint256 community);
error RhCommunityExists(address token, uint256 community);
error RhNotAToken(address token);
error RhBadGate(uint8 kind, uint256 value);
error RhUnreadable(address token);
error RhHoldingTooLow(address token, uint256 held, uint256 need);
error RhNotLive(uint256 community);
error RhPendingFull(uint256 community);
error RhNotMember(uint256 space, uint256 account);
error RhNotVerified(uint256 space, uint256 account);
error RhNotSelfCall(address caller);
error RhSquadUnknown(uint256 squad);
error RhSquadFull(uint256 squad);
error RhSquadBadName();
error RhSquadNameTaken(uint256 owner);
error RhSquadLimit(uint256 account);
error RhSquadOwnerCannotLeave(uint256 squad);
error RhNotSquadOwner(uint256 squad, uint256 account);
error RhSamePicture();
error RhProposalUnknown(uint256 proposal);
error RhEmptyHash();
error RhProposalRunning(uint256 community, uint256 account, uint256 proposal);
error RhCommunityVotesFull(uint256 community);
error RhNotAuthor(uint256 proposal, uint256 account);
error RhNotDraft(uint256 proposal, uint8 status);
error RhVotingClosed(uint256 proposal, uint8 status);
error RhJoinedAfterOpen(uint256 proposal, uint256 account);
error RhAlreadyVoted(uint256 proposal, uint256 round, uint256 account);
error RhBadChoice(uint8 choice);
error RhCommunityAlreadyInitialized();

/// @notice Everything SendRH's communities, squads and proposals log. Words
///         never appear: posts, bios and proposals are salted hashes.
interface IRhCommunityEvents {
    event RhCommunityStarted(
        uint256 indexed community, address indexed token, uint256 indexed founder, uint8 gateKind, uint256 gateValue, uint32 flags
    );
    /// @notice The site's invite post (posted as the founder on the community's wall, earning nothing): 1 started,
    ///         2 live. The post itself is rhSocial's RhPostCreated (kind RH_POST_ANNOUNCE, link = the community).
    event RhCommunityInvite(uint256 indexed community, uint256 indexed founder, uint8 kind);
    /// @notice The owner gave a community a new holding floor (a squatted or misconfigured one).
    event RhCommunityGateReset(uint256 indexed community, uint8 oldKind, uint256 oldValue, uint8 gateKind, uint256 gateValue);
    event RhCommunityJoined(uint256 indexed community, uint256 indexed account, bool verified, bool requalified);
    event RhCommunityLeft(uint256 indexed community, uint256 indexed account, bool hadSlot);
    event RhCommunityLive(uint256 indexed community, uint256 verifiedSlots);
    /// @notice A verified slot ended because the holding fell below the floor (`held` < `need`).
    event RhCommunitySlotLost(uint256 indexed community, uint256 indexed account, uint256 held, uint256 need);
    event RhFounderBonus(uint256 indexed community, uint256 indexed founder, uint256 paid);
    event RhCommunityXp(uint256 indexed community, uint256 indexed account, uint8 kind, uint256 amount, uint256 xp);
    event RhConviction(uint256 indexed community, uint256 indexed account, uint256 amount, uint256 total);
    event RhCommunityOfficialSet(uint256 indexed community, bool official);

    event RhSquadCreated(uint256 indexed squad, uint256 indexed owner, address indexed gateToken, uint8 gateKind, uint256 gateValue);
    event RhSquadProfileSet(uint256 indexed squad, string name, bytes32 bio, bytes32 avatar, bytes32 banner);
    event RhSquadJoined(uint256 indexed squad, uint256 indexed account, bool requalified);
    event RhSquadLeft(uint256 indexed squad, uint256 indexed account);
    /// @notice A gated membership paused: the holding fell below the gate (re-join to re-verify).
    event RhSquadPaused(uint256 indexed squad, uint256 indexed account, uint256 held, uint256 need);
    event RhSquadXp(uint256 indexed squad, uint256 indexed account, bytes32 indexed ref, uint256 amount, uint256 xp);
    event RhSquadOfficialSet(uint256 indexed squad, bool official);

    event RhProposalCreated(uint256 indexed proposal, uint256 indexed community, uint256 indexed author, bytes32 textHash);
    event RhProposalWithdrawn(uint256 indexed proposal);
    event RhProposalOpened(uint256 indexed proposal, uint256 electorate, uint256 quorumR1, uint256 quorumR2, uint256 endsAt);
    event RhProposalVoted(uint256 indexed proposal, uint256 indexed account, uint256 round, uint8 choice);
    event RhProposalResolved(
        uint256 indexed proposal, uint256 round, uint8 status, uint8 reason, uint256 yes, uint256 no, uint256 abstain
    );
}

/// @dev The proposal facet's resolver, reached by self-call so its code lives in one facet.
interface IRhProposalResolver {
    function rhProposalResolveDue(uint256 community) external;
}

/// @dev rhSocial's door for other modules' posts (a self-call): the community invite posts go through it.
interface IRhCommunitySocialHooks {
    function rhSocialModulePost(uint256 author, uint8 kind, uint256 link, uint256 space, bytes32 contentHash, uint256 len)
        external
        returns (uint256 id);
}

/**
 * @title LibRhCommunity
 * @notice SendRH.com's communities, Send Squads and proposals as one module
 *         of the Send diamond. The site's rules are kept wherever the chain
 *         can hold them (COMMUNITY.md lists the rest):
 *         - holdings are read on-chain: Σ `balanceOf` over the account's
 *           linked wallets (at most five), plus the account's SEND in the
 *           diamond's ledger for $SEND; a failed read is "unreadable" and
 *           decides nothing, never "holds nothing";
 *         - the site's $100 floors become a token amount or a % of
 *           `totalSupply()`, fixed by the creator within the site's bounds;
 *         - re-verification is lazy: every action that relies on a slot
 *           re-reads it, and anyone may call `rhRecheck`.
 * @dev    Community XP, conviction, activity and squad XP are counters of
 *         this module, never Send Power (the site keeps them out of every
 *         personal sum too). Only the founder bonus pays Send Power, through
 *         `LibRhPoints.award`. Days are UTC days and weeks ISO weeks from
 *         LibRhPoints, in place of the site's rolling 24 hours.
 */
library LibRhCommunity {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.community")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x189d2e793413e2c75a7b2637685dbb39fb128cd2edf79f0bedca898d699e4300;

    bytes32 internal constant MODULE = "sendrh.community";

    /// @custom:storage-location erc7201:send.sendrh.community
    struct Storage {
        bool initialized;
        // communities
        uint256 communityCount;
        mapping(uint256 => RhCommunity) communities;
        mapping(address => uint256) communityOfToken; // one community per token
        mapping(uint256 => mapping(uint256 => RhCommunityMember)) members; // community => account
        mapping(uint256 => uint256[]) roster; // community => accounts
        mapping(uint256 => uint256[]) verified; // community => accounts holding a verified slot
        mapping(uint256 => uint256[]) communitiesOf; // account => communities
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) kindEvents; // community => kind => day => events
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) xpPushed; // community => account => day => XP
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) convEarned; // community => account => day => conviction
        mapping(uint256 => RhBoardEntry[]) communityBoard; // ISO week => top 20
        // squads
        uint256 squadCount;
        mapping(uint256 => RhSquad) squads;
        mapping(uint256 => mapping(uint256 => RhSquadMember)) squadMembers; // squad => account
        mapping(uint256 => uint256[]) squadRoster; // squad => accounts
        mapping(uint256 => uint256[]) squadsOf; // account => squads
        mapping(uint256 => uint256) squadsStarted; // account => squads started, ever
        mapping(uint256 => mapping(bytes32 => uint256)) squadByName; // owner => lower-case name key => squad
        mapping(uint256 => RhBoardEntry[]) squadBoard; // ISO week => top 20
        // proposals
        uint256 proposalCount;
        mapping(uint256 => RhProposal) proposals;
        mapping(uint256 => uint256[]) proposalsOf; // community => every proposal
        mapping(uint256 => uint256[]) liveProposals; // community => open or in round 2 (at most five)
        mapping(uint256 => mapping(uint256 => uint256)) unresolvedOf; // community => account => its running proposal
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint8))) ballots; // proposal => round => account => choice
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // spaces
    // ------------------------------------------------------------------

    function spaceId(uint8 kind, uint256 id) internal pure returns (uint256) {
        return (uint256(kind) << 248) | id;
    }

    function splitSpace(uint256 space) internal pure returns (uint8 kind, uint256 id) {
        kind = uint8(space >> 248);
        id = space & ((uint256(1) << 248) - 1);
    }

    /// @notice Refuses a call that is not the diamond calling itself (another SendRH module's hook).
    function requireSelfCall() internal view {
        if (msg.sender != address(this)) revert RhNotSelfCall(msg.sender);
    }

    // ------------------------------------------------------------------
    // reading tokens (untrusted code: bounded gas, 32 bytes of return data)
    // ------------------------------------------------------------------

    function _read(address token, bytes memory data) private view returns (bool ok, uint256 v) {
        if (token.code.length == 0) return (false, 0);
        uint256 gasCap = RH_READ_GAS;
        assembly ("memory-safe") {
            ok := staticcall(gasCap, token, add(data, 32), mload(data), 0, 32)
            if lt(returndatasize(), 32) { ok := 0 }
            v := mul(mload(0), ok)
        }
    }

    function balanceOf(address token, address who) internal view returns (bool ok, uint256 v) {
        return _read(token, abi.encodeWithSelector(0x70a08231, who));
    }

    function totalSupply(address token) internal view returns (bool ok, uint256 v) {
        return _read(token, abi.encodeWithSelector(0x18160ddd));
    }

    function decimals(address token) internal view returns (bool ok, uint8 d) {
        uint256 v;
        (ok, v) = _read(token, abi.encodeWithSelector(0x313ce567));
        if (!ok || v > type(uint8).max) return (false, 0);
        d = uint8(v);
    }

    /// @notice `owner()` of a token, when it answers one (the site's isTokenDev, without the deployer).
    function tokenOwner(address token) internal view returns (address o) {
        (bool ok, uint256 v) = _read(token, abi.encodeWithSelector(0x8da5cb5b));
        if (ok && v <= type(uint160).max) o = address(uint160(v));
    }

    /// @notice What `account` holds of `token`: Σ balanceOf over its linked wallets (at most five), plus, for
    ///         $SEND, each wallet's SEND in the diamond's ledger. `ok` is false when any read failed.
    function holding(uint256 account, address token) internal view returns (bool ok, uint256 held) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        uint256 n = ws.length;
        if (n > RH_MAX_WALLETS) n = RH_MAX_WALLETS;
        bool isSend = token == LibLedger.s().sendToken;
        for (uint256 i; i < n; ++i) {
            address w = ws[i];
            (bool r, uint256 b) = balanceOf(token, w);
            if (!r) return (false, 0);
            held += b;
            if (isSend) held += LibLedger.balanceOf(w, LibLedger.SEND);
        }
        return (true, held);
    }

    /// @notice What a gate needs right now: the amount itself, or that share of the live totalSupply().
    function need(uint8 kind, address token, uint256 value) internal view returns (bool ok, uint256 n) {
        if (kind == RH_GATE_TOKENS) return (true, value);
        if (kind != RH_GATE_PCT) return (true, 0);
        uint256 supply;
        (ok, supply) = totalSupply(token);
        if (!ok) return (false, 0);
        // floor(supply × value / 1e6) without overflowing: (q·S + r)·v / S = q·v + r·v / S
        uint256 q = supply / RH_PCT_SCALE;
        if (value != 0 && q > type(uint256).max / value) return (true, type(uint256).max);
        n = q * value + ((supply % RH_PCT_SCALE) * value) / RH_PCT_SCALE;
    }

    /// @notice Does `account` pass a gate now? An open gate always passes; a need of zero never does (the site's
    ///         `needWei > 0n`). `readable` false: nothing can be decided.
    function passes(uint256 account, uint8 kind, address token, uint256 value)
        internal
        view
        returns (bool readable, bool ok, uint256 held, uint256 needed)
    {
        if (kind == RH_GATE_NONE) return (true, true, 0, 0);
        (readable, needed) = need(kind, token, value);
        if (!readable) return (false, false, 0, 0);
        (readable, held) = holding(account, token);
        if (!readable) return (false, false, 0, needed);
        ok = needed > 0 && held >= needed;
    }

    /// @notice Checks a token gate against the site's bounds and returns the token's decimals.
    function validateGate(address token, uint8 kind, uint256 value) internal view returns (uint8 dec) {
        bool ok;
        (ok, dec) = decimals(token);
        if (!ok || dec > RH_MAX_DECIMALS) revert RhNotAToken(token);
        if (kind == RH_GATE_TOKENS) {
            if (value == 0 || value > RH_TOKENS_MAX_WHOLE * (10 ** dec)) revert RhBadGate(kind, value);
        } else if (kind == RH_GATE_PCT) {
            if (value < RH_PCT_MIN || value > RH_PCT_MAX) revert RhBadGate(kind, value);
        } else {
            revert RhBadGate(kind, value);
        }
        (bool sOk, uint256 supply) = totalSupply(token);
        if (!sOk || supply == 0) revert RhNotAToken(token);
    }

    /// @notice A gate read that must answer: reverts when unreadable or not passed.
    function requirePasses(uint256 account, uint8 kind, address token, uint256 value) internal view {
        (bool readable, bool ok, uint256 held, uint256 needed) = passes(account, kind, token, value);
        if (!readable) revert RhUnreadable(token);
        if (!ok) revert RhHoldingTooLow(token, held, needed);
    }

    // ------------------------------------------------------------------
    // decay, boards, quorums
    // ------------------------------------------------------------------

    /// @notice a × 0.5^(dt / 12 h), in the activity's 1e18 units (exp series to ~1e-12).
    function decay(uint256 a, uint256 dt) internal pure returns (uint256) {
        uint256 halves = dt / RH_ACT_HALF_LIFE;
        if (halves >= 128) return 0;
        a >>= halves;
        uint256 r = dt % RH_ACT_HALF_LIFE;
        if (r == 0 || a == 0) return a;
        uint256 x = (r * 693_147_180_559_945_309) / RH_ACT_HALF_LIFE; // r/h × ln 2, 1e18
        uint256 term = 1e18;
        uint256 pos = 1e18;
        uint256 neg;
        for (uint256 k = 1; k <= 12; ++k) {
            term = (term * x) / 1e18 / k;
            if (k % 2 == 1) neg += term;
            else pos += term;
        }
        return (a * (pos - neg)) / 1e18;
    }

    /// @notice Keeps `board` the week's top 20 by XP after `id` reached `xp` (ties keep the one there first).
    function boardBump(RhBoardEntry[] storage board, uint256 id, uint256 xp) internal {
        uint256 n = board.length;
        uint256 minAt = type(uint256).max;
        uint256 minXp = type(uint256).max;
        for (uint256 i; i < n; ++i) {
            RhBoardEntry storage e = board[i];
            if (e.id == id) {
                e.xp = uint192(xp);
                return;
            }
            if (e.xp < minXp) {
                minXp = e.xp;
                minAt = i;
            }
        }
        if (n < RH_BOARD_TOP) board.push(RhBoardEntry({id: uint64(id), xp: uint192(xp)}));
        else if (xp > minXp) board[minAt] = RhBoardEntry({id: uint64(id), xp: uint192(xp)});
    }

    /// @notice quorumFor(n, q) = max(1, min(n || 1, min(q.max, max(q.min, ceil(n × q.frac))))).
    function quorumFor(uint256 n, uint256 fracBps, uint256 qMin, uint256 qMax) internal pure returns (uint256 q) {
        q = (n * fracBps + 9_999) / 10_000;
        if (q < qMin) q = qMin;
        if (q > qMax) q = qMax;
        uint256 cap = n == 0 ? 1 : n;
        if (q > cap) q = cap;
        if (q < 1) q = 1;
    }

    /// @notice How a round ends (resolveProposal): no quorum → expired; no decisive ballot → rejected; round 1
    ///         promotes at yes × 2 ≥ decisive, round 2 passes at yes × 4 ≥ decisive × 3.
    function outcome(uint256 round, uint256 yes, uint256 no, uint256 abstain, uint256 quorum)
        internal
        pure
        returns (uint8 status, uint8 reason)
    {
        uint256 decisive = yes + no;
        bool one = round == 1;
        if (decisive + abstain < quorum) return (RH_PROP_EXPIRED, one ? RH_WHY_R1_NO_QUORUM : RH_WHY_R2_NO_QUORUM);
        if (decisive == 0) return (RH_PROP_REJECTED, one ? RH_WHY_R1_NO_DECISIVE : RH_WHY_R2_NO_DECISIVE);
        if (one ? yes * 2 >= decisive : yes * 4 >= decisive * 3) {
            return one ? (RH_PROP_ROUND2, RH_WHY_NONE) : (RH_PROP_PASSED, RH_WHY_PASSED);
        }
        return (RH_PROP_REJECTED, one ? RH_WHY_R1_BELOW_50 : RH_WHY_R2_BELOW_75);
    }

    // ------------------------------------------------------------------
    // communities: lookups
    // ------------------------------------------------------------------

    function community(uint256 cid) internal view returns (RhCommunity storage c) {
        if (cid == 0 || cid > s().communityCount) revert RhCommunityUnknown(cid);
        c = s().communities[cid];
    }

    function isLive(RhCommunity storage c) internal view returns (bool) {
        return c.flags & RH_COMM_LIVE != 0;
    }

    function isSandbox(RhCommunity storage c) internal view returns (bool) {
        return c.flags & RH_COMM_SANDBOX != 0;
    }

    /// @notice Does `account` hold the community's floor now? The sandbox needs nothing.
    function holdsFloor(RhCommunity storage c, uint256 account)
        internal
        view
        returns (bool readable, bool ok, uint256 held, uint256 needed)
    {
        if (isSandbox(c)) return (true, true, 0, 0);
        return passes(account, c.gateKind, c.token, c.gateValue);
    }

    /// @notice A verified slot that also holds the floor now (a failed read leaves the stored slot standing out
    ///         of views only when `trustUnreadable`).
    function slotHoldsNow(uint256 cid, uint256 account, bool trustUnreadable) internal view returns (bool) {
        if (cid == 0 || cid > s().communityCount) return false;
        RhCommunity storage c = s().communities[cid];
        if (s().members[cid][account].vslot == 0) return false;
        (bool readable, bool ok,,) = holdsFloor(c, account);
        return readable ? ok : trustUnreadable;
    }

    /// @notice The founder bonus's ref, the site's `commfound:u<account>`: one bonus per account, ever.
    function founderRef(uint256 founder) internal pure returns (bytes32) {
        return LibRhPoints.ref("commfound:u", founder, 0);
    }

    // ------------------------------------------------------------------
    // communities: starting, joining, leaving
    // ------------------------------------------------------------------

    /// @notice Registers a community (one per token) and returns its id. `founder` 0 = the site itself.
    function open(address token, uint256 founder, uint8 gateKind, uint256 gateValue, uint8 dec, uint32 flags)
        internal
        returns (uint256 cid)
    {
        Storage storage st = s();
        uint256 existing = st.communityOfToken[token];
        if (existing != 0) revert RhCommunityExists(token, existing);
        cid = ++st.communityCount;
        RhCommunity storage c = st.communities[cid];
        c.token = token;
        c.createdAt = uint64(block.timestamp);
        c.flags = flags;
        c.founder = uint64(founder);
        c.gateKind = gateKind;
        c.decimals = dec;
        c.gateValue = gateValue;
        if (flags & RH_COMM_LIVE != 0) c.wentLiveAt = uint64(block.timestamp);
        st.communityOfToken[token] = cid;
        emit IRhCommunityEvents.RhCommunityStarted(cid, token, founder, gateKind, gateValue, flags);
    }

    /// @notice The site's joinCommunity: a new or re-qualifying membership, the tipping re-read, going live,
    ///         community XP and conviction for the join, the first-join activity, and the founder bonus.
    /// @param qual whether this membership takes a verified slot (the caller read the holding)
    /// @return joined false when the account already held a verified slot (nothing changes)
    function join(uint256 cid, uint256 account, bool qual) internal returns (bool joined) {
        RhCommunityMember storage m = s().members[cid][account];
        bool isNew = m.slot == 0;
        if (!isNew && (m.vslot != 0 || !qual)) return false;
        _admit(cid, account, qual, isNew);
        _joinRewards(cid, account, qual);
        payFounder(cid);
        return true;
    }

    function _admit(uint256 cid, uint256 account, bool qual, bool isNew) private {
        RhCommunity storage c = s().communities[cid];
        bool wasLive = isLive(c);
        uint256 counted = c.verifiedCount;
        if (!wasLive && qual) {
            if (counted >= RH_PENDING_VERIFIED_MAX) revert RhPendingFull(cid);
            if (counted + 1 >= RH_LIVE_THRESHOLD) counted = confirmVerified(cid);
        }
        if (isNew) _addMember(cid, account);
        if (qual) {
            addSlot(cid, account);
            if (wasLive && !isSandbox(c)) LibRhPoints.addLiveCommunity(account, true);
            if (!isNew) retally(cid, account, true);
        }
        emit IRhCommunityEvents.RhCommunityJoined(cid, account, qual, !isNew);
        if (!wasLive && counted + (qual ? 1 : 0) >= RH_LIVE_THRESHOLD) {
            goLive(cid);
            invite(cid, RH_INVITE_LIVE);
        }
    }

    function _addMember(uint256 cid, uint256 account) private {
        Storage storage st = s();
        RhCommunityMember storage m = st.members[cid][account];
        m.joinedAt = uint64(block.timestamp);
        st.roster[cid].push(account);
        m.slot = uint32(st.roster[cid].length);
        st.communitiesOf[account].push(cid);
        m.aslot = uint32(st.communitiesOf[account].length);
        st.communities[cid].memberCount++;
    }

    /// @dev The join's community XP (live only), conviction (verified only) and first-ever-join activity.
    function _joinRewards(uint256 cid, uint256 account, bool qual) private {
        bytes32 ref = bytes32(account);
        commXp(cid, account, RH_XP_JOIN, RH_XP_JOIN, RH_CXP_JOIN, _ref("c", cid, 0, ref));
        if (qual) conviction(cid, account, RH_CONV_JOIN, _ref("v", cid, 0, ref));
        // the first-ever join only: leave and re-join cannot farm the grid (the marker survives a leave)
        if (LibRhPoints.award(account, RH_COMMACT, RH_W_JOIN, _ref("a", cid, 0, ref)) != 0) bump(cid, RH_W_JOIN);
    }

    /// @notice The tipping join's re-read of every other verified slot (at most 30 while pending): a member who
    ///         no longer holds loses the slot; an unreadable one keeps it but is not counted this time.
    function confirmVerified(uint256 cid) internal returns (uint256 confirmed) {
        Storage storage st = s();
        RhCommunity storage c = st.communities[cid];
        uint256[] storage list = st.verified[cid];
        for (uint256 i = list.length; i > 0; --i) {
            uint256 acc = list[i - 1];
            (bool readable, bool ok, uint256 held, uint256 needed) = passes(acc, c.gateKind, c.token, c.gateValue);
            if (!readable) continue;
            if (ok) {
                confirmed++;
                st.members[cid][acc].checkedAt = uint64(block.timestamp);
            } else {
                dropSlot(cid, acc, held, needed);
            }
        }
    }

    function addSlot(uint256 cid, uint256 account) internal {
        Storage storage st = s();
        RhCommunityMember storage m = st.members[cid][account];
        st.verified[cid].push(account);
        m.vslot = uint32(st.verified[cid].length);
        m.checkedAt = uint64(block.timestamp);
        st.communities[cid].verifiedCount++;
    }

    /// @notice Ends a verified slot: the count, the live-community boost and the member's ballots in running votes.
    function dropSlot(uint256 cid, uint256 account, uint256 held, uint256 needed) internal {
        Storage storage st = s();
        RhCommunity storage c = st.communities[cid];
        retally(cid, account, false);
        removeVerified(cid, account);
        st.members[cid][account].checkedAt = uint64(block.timestamp);
        if (isLive(c) && !isSandbox(c)) LibRhPoints.addLiveCommunity(account, false);
        emit IRhCommunityEvents.RhCommunitySlotLost(cid, account, held, needed);
    }

    function removeVerified(uint256 cid, uint256 account) internal {
        Storage storage st = s();
        RhCommunityMember storage m = st.members[cid][account];
        uint256[] storage list = st.verified[cid];
        uint256 at = m.vslot - 1;
        uint256 last = list[list.length - 1];
        list[at] = last;
        st.members[cid][last].vslot = uint32(at + 1);
        list.pop();
        m.vslot = 0;
        st.communities[cid].verifiedCount--;
    }

    function goLive(uint256 cid) internal {
        Storage storage st = s();
        RhCommunity storage c = st.communities[cid];
        c.flags |= RH_COMM_LIVE;
        c.wentLiveAt = uint64(block.timestamp);
        if (!isSandbox(c)) {
            uint256[] storage list = st.verified[cid];
            uint256 n = list.length; // at most RH_PENDING_VERIFIED_MAX: only a pending community gets here
            for (uint256 i; i < n; ++i) {
                LibRhPoints.addLiveCommunity(list[i], true);
            }
        }
        emit IRhCommunityEvents.RhCommunityLive(cid, c.verifiedCount);
    }

    /// @notice Pays the founder bonus once per community, the first time a join finds it live (and the award's ref
    ///         keeps it to once per founder account, ever).
    function payFounder(uint256 cid) internal {
        RhCommunity storage c = s().communities[cid];
        if (!isLive(c) || c.flags & RH_COMM_FOUNDER_PAID != 0) return;
        c.flags |= RH_COMM_FOUNDER_PAID;
        uint256 founder = c.founder;
        if (founder == 0) return;
        uint256 paid = LibRhPoints.award(founder, RH_COMMUNITY_FOUNDER, RH_FOUNDER_BONUS, founderRef(founder));
        emit IRhCommunityEvents.RhFounderBonus(cid, founder, paid);
    }

    /// @notice The template hash of an invite post: the site's ref `cinvite:<community>:<kind>`. The words are
    ///         the site's fixed sentence (the game server renders it from the community's token), so the post
    ///         declares no length.
    function inviteHash(uint256 cid, uint8 kind) internal pure returns (bytes32) {
        return keccak256(abi.encode(bytes32("cinvite"), cid, kind));
    }

    /// @notice The site's communityInvitePost: a real post on the community's public wall, as its founder,
    ///         through rhSocial (RH_POST_ANNOUNCE, link = the community), plus `RhCommunityInvite`. Like the
    ///         site's try/catch, it never blocks the start or the join: with rhSocial not cut in, paused, or a
    ///         community the site runs itself (no founder), only the event is left.
    /// @return postId the post (0 when none was written)
    function invite(uint256 cid, uint8 kind) internal returns (uint256 postId) {
        uint256 founder = s().communities[cid].founder;
        if (founder != 0 && socialOpen()) {
            postId = IRhCommunitySocialHooks(address(this)).rhSocialModulePost(
                founder, RH_POST_ANNOUNCE, cid, spaceId(RH_SPACE_COMMUNITY, cid), inviteHash(cid, kind), 0
            );
        }
        emit IRhCommunityEvents.RhCommunityInvite(cid, founder, kind);
    }

    /// @notice Does the diamond serve rhSocial's module post, unpaused?
    function socialOpen() internal view returns (bool) {
        bytes4 sel = IRhCommunitySocialHooks.rhSocialModulePost.selector;
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[sel].facetAddress == address(0)) return false;
        return !LibGuard.s().paused[LibRhSocial.MODULE];
    }

    /// @notice Leaves a community: the row goes (with its conviction), counts drop, a verified slot's boost and
    ///         running ballots go with it. Never un-goes-live, never claws back the founder bonus.
    function leave(uint256 cid, uint256 account) internal returns (bool left) {
        Storage storage st = s();
        RhCommunity storage c = st.communities[cid];
        RhCommunityMember storage m = st.members[cid][account];
        if (m.slot == 0) return false;
        bool hadSlot = m.vslot != 0;
        if (hadSlot) {
            retally(cid, account, false);
            removeVerified(cid, account);
            if (isLive(c) && !isSandbox(c)) LibRhPoints.addLiveCommunity(account, false);
        }
        // the roster
        uint256[] storage roster = st.roster[cid];
        uint256 at = m.slot - 1;
        uint256 last = roster[roster.length - 1];
        roster[at] = last;
        st.members[cid][last].slot = uint32(at + 1);
        roster.pop();
        // the account's list
        uint256[] storage mine = st.communitiesOf[account];
        uint256 aat = m.aslot - 1;
        uint256 alast = mine[mine.length - 1];
        mine[aat] = alast;
        st.members[alast][account].aslot = uint32(aat + 1);
        mine.pop();
        c.memberCount--;
        delete st.members[cid][account];
        emit IRhCommunityEvents.RhCommunityLeft(cid, account, hadSlot);
        return true;
    }

    /// @notice Re-reads one verified slot. Returns whether it still stands: a read that fails decides nothing.
    function recheckCommunity(uint256 cid, uint256 account) internal returns (bool) {
        Storage storage st = s();
        if (cid == 0 || cid > st.communityCount) return false;
        RhCommunity storage c = st.communities[cid];
        RhCommunityMember storage m = st.members[cid][account];
        if (m.vslot == 0) return false;
        (bool readable, bool ok, uint256 held, uint256 needed) = holdsFloor(c, account);
        if (!readable) return true;
        if (ok) {
            m.checkedAt = uint64(block.timestamp);
            return true;
        }
        dropSlot(cid, account, held, needed);
        return false;
    }

    /// @notice Adds (`add`) or takes back a member's ballots in the community's running votes, current round
    ///         only, as the site's tally counts ballots of members still verified who joined before the open. Due
    ///         votes are resolved first, so a change after a round's deadline never reaches its frozen tally.
    function retally(uint256 cid, uint256 account, bool add) internal {
        Storage storage st = s();
        uint256[] storage live = st.liveProposals[cid];
        if (live.length == 0) return;
        IRhProposalResolver(address(this)).rhProposalResolveDue(cid);
        uint256 joinedAt = st.members[cid][account].joinedAt;
        uint256 n = live.length; // at most RH_PROP_OPEN_PER_COMM
        for (uint256 i; i < n; ++i) {
            uint256 pid = live[i];
            RhProposal storage p = st.proposals[pid];
            // the record date is strict: a membership that began in the vote's opening second never counts,
            // so a same-second leave and re-join can neither add a ballot nor take one out twice
            if (joinedAt >= p.openedAt) continue;
            uint256 round = p.status == RH_PROP_ROUND2 ? 2 : 1;
            uint8 choice = st.ballots[pid][round][account];
            if (choice == 0) continue;
            uint32[3] storage t = round == 1 ? p.r1 : p.r2;
            if (add) t[choice - 1]++;
            else t[choice - 1]--;
        }
    }

    // ------------------------------------------------------------------
    // communities: XP, conviction, activity
    // ------------------------------------------------------------------

    function xpCap(uint8 kind) internal pure returns (uint256) {
        if (kind == RH_XP_WALL_POST) return RH_CXP_CAP_WALL_POST;
        if (kind == RH_XP_WALL_REACT_GET) return RH_CXP_CAP_WALL_REACT_GET;
        if (kind == RH_XP_WALL_COMMENT) return RH_CXP_CAP_WALL_COMMENT;
        if (kind == RH_XP_SEND_CALL) return RH_CXP_CAP_SEND_CALL;
        return 0;
    }

    /// @notice awardCommunityXp: only while live, once per ref, under the kind's daily event cap (counted in
    ///         the `family` of the ref), and at most 250 a day from one member into one community. The ref is
    ///         spent through `award` as a ledger-only `commxp` record (never Send Power).
    function commXp(uint256 cid, uint256 account, uint8 family, uint8 capKind, uint256 base, bytes32 ref)
        internal
        returns (uint256 amount)
    {
        Storage storage st = s();
        RhCommunity storage c = st.communities[cid];
        if (!isLive(c)) return 0;
        uint256 today = LibRhPoints.day(block.timestamp);
        uint256 cap = xpCap(capKind);
        if (cap != 0 && st.kindEvents[cid][capKind][today] >= cap) return 0;
        uint256 mine = st.xpPushed[cid][account][today];
        if (mine >= RH_CXP_PER_USER_DAY) return 0;
        amount = LibRhPoints.award(account, RH_COMMXP, base < RH_CXP_PER_USER_DAY - mine ? base : RH_CXP_PER_USER_DAY - mine, ref);
        if (amount == 0) return 0;
        st.kindEvents[cid][family][today]++;
        st.xpPushed[cid][account][today] = mine + amount;
        c.xp += uint128(amount);
        uint256 wk = LibRhPoints.week(block.timestamp);
        if (c.weekKey != wk) {
            c.weekKey = uint64(wk);
            c.xpWeek = 0;
        }
        c.xpWeek += uint128(amount);
        boardBump(st.communityBoard[wk], cid, c.xpWeek);
        emit IRhCommunityEvents.RhCommunityXp(cid, account, family, amount, c.xp);
    }

    /// @notice awardConviction: verified members only, once per ref (a ledger-only `convxp` record), at most
    ///         150 a day per community.
    function conviction(uint256 cid, uint256 account, uint256 base, bytes32 ref) internal returns (uint256 amount) {
        Storage storage st = s();
        RhCommunityMember storage m = st.members[cid][account];
        if (m.vslot == 0) return 0;
        uint256 today = LibRhPoints.day(block.timestamp);
        uint256 earned = st.convEarned[cid][account][today];
        if (earned >= RH_CONV_DAILY_CAP) return 0;
        amount = LibRhPoints.award(account, RH_CONVXP, base < RH_CONV_DAILY_CAP - earned ? base : RH_CONV_DAILY_CAP - earned, ref);
        if (amount == 0) return 0;
        st.convEarned[cid][account][today] = earned + amount;
        m.convictionXp += uint128(amount);
        emit IRhCommunityEvents.RhConviction(cid, account, amount, m.convictionXp);
    }

    /// @notice bumpActivity: live communities only; the old value decays with a 12-hour half-life.
    function bump(uint256 cid, uint256 weight) internal {
        RhCommunity storage c = s().communities[cid];
        if (!isLive(c)) return;
        uint256 dt = c.activityAt == 0 ? 0 : block.timestamp - c.activityAt;
        c.activity = uint128(decay(c.activity, dt) + weight * 1e18);
        c.activityAt = uint64(block.timestamp);
    }

    /// @notice What one wall action earns a community and its members (the site's calls at server.js:17752-17762,
    ///         17826-17830, 18039-18043, 19884, 19903-19906, 20018-20020). A squad space earns nothing.
    function credit(uint256 space, uint8 action, uint256 actor, uint256 author, bytes32 ref) internal {
        (uint8 kind, uint256 cid) = splitSpace(space);
        if (kind != RH_SPACE_COMMUNITY && kind != RH_SPACE_HOLDERS) return;
        if (cid == 0 || cid > s().communityCount) return;
        if (action == RH_ACT_POST) {
            commXp(cid, actor, RH_XP_WALL_POST, RH_XP_WALL_POST, RH_CXP_WALL_POST, _ref("c", cid, action, ref));
            conviction(cid, actor, RH_CONV_WALL_POST, _ref("v", cid, action, ref));
            bump(cid, RH_W_POST);
        } else if (action == RH_ACT_COMMENT) {
            commXp(cid, actor, RH_XP_WALL_COMMENT, RH_XP_WALL_COMMENT, RH_CXP_WALL_COMMENT, _ref("c", cid, action, ref));
            conviction(cid, actor, RH_CONV_WALL_COMMENT, _ref("v", cid, action, ref));
            bump(cid, RH_W_REACT);
        } else if (action == RH_ACT_REACT) {
            commXp(cid, author, RH_XP_WALL_REACT_GET, RH_XP_WALL_REACT_GET, RH_CXP_WALL_REACT_GET, _ref("c", cid, action, ref));
            conviction(cid, actor, RH_CONV_WALL_REACT_GIVE, _ref("v", cid, action, ref));
            // toggling a reaction off and on cannot pump the grid: the marker is spent once
            if (LibRhPoints.award(actor, RH_COMMACT, RH_W_REACT, _ref("a", cid, action, ref)) != 0) bump(cid, RH_W_REACT);
        } else if (action == RH_ACT_CALL) {
            // a call scores for the community only from a verified member of a live one
            if (!isLive(s().communities[cid]) || s().members[cid][actor].vslot == 0) return;
            commXp(cid, actor, RH_XP_SEND_CALL, RH_XP_SEND_CALL, RH_CXP_SEND_CALL, _ref("c", cid, action, ref));
            conviction(cid, actor, RH_CONV_SEND_CALL, _ref("v", cid, action, ref));
        } else if (action == RH_ACT_PROP_VOTE) {
            // proposal ballots reuse wall_react_get / wall_react_give and their caps (server.js:19905-19906)
            commXp(cid, actor, RH_XP_PROP_VOTE, RH_XP_WALL_REACT_GET, RH_CXP_WALL_REACT_GET, _ref("c", cid, action, ref));
            conviction(cid, actor, RH_CONV_WALL_REACT_GIVE, _ref("v", cid, action, ref));
        } else if (action == RH_ACT_PROP_OPEN) {
            bump(cid, RH_W_PROP);
        }
    }

    function _ref(bytes1 tag, uint256 cid, uint8 action, bytes32 ref) private pure returns (bytes32) {
        return keccak256(abi.encode(tag, cid, action, ref));
    }

    // ------------------------------------------------------------------
    // squads
    // ------------------------------------------------------------------

    function squad(uint256 sid) internal view returns (RhSquad storage q) {
        if (sid == 0 || sid > s().squadCount) revert RhSquadUnknown(sid);
        q = s().squads[sid];
    }

    function squadPasses(RhSquad storage q, uint256 account)
        internal
        view
        returns (bool readable, bool ok, uint256 held, uint256 needed)
    {
        return passes(account, q.gateKind, q.gateToken, q.gateValue);
    }

    /// @notice A verified squad member whose gate holds now (a failed read counts as not holding).
    function squadMemberNow(uint256 sid, uint256 account) internal view returns (bool) {
        if (sid == 0 || sid > s().squadCount) return false;
        if (!s().squadMembers[sid][account].verified) return false;
        (bool readable, bool ok,,) = squadPasses(s().squads[sid], account);
        return readable && ok;
    }

    /// @notice SQUAD_NAME_RE `^[\w .\-'$&!?]{3,40}$` on an already trimmed and collapsed name; returns the
    ///         lower-case key that keeps one name per owner. `strict` false (the site's own seeded squads, such
    ///         as "$GWC 2% Squad") checks the length only.
    function nameKey(string memory name, bool strict) internal pure returns (bytes32) {
        bytes memory b = bytes(name);
        uint256 n = b.length;
        if (n < RH_SQUAD_NAME_MIN || n > RH_SQUAD_NAME_MAX) revert RhSquadBadName();
        bytes memory low = new bytes(n);
        for (uint256 i; i < n; ++i) {
            bytes1 ch = b[i];
            if (ch >= "A" && ch <= "Z") {
                low[i] = bytes1(uint8(ch) + 32);
                continue;
            }
            low[i] = ch;
            if (!strict || (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch == "_") continue;
            if (ch == " ") {
                if (i == 0 || i == n - 1 || b[i - 1] == " ") revert RhSquadBadName();
                continue;
            }
            if (ch == "." || ch == "-" || ch == "'" || ch == "$" || ch == "&" || ch == "!" || ch == "?") continue;
            revert RhSquadBadName();
        }
        return keccak256(low);
    }

    function addSquadMember(uint256 sid, uint256 account, uint8 role) internal {
        Storage storage st = s();
        RhSquadMember storage m = st.squadMembers[sid][account];
        m.joinedAt = uint64(block.timestamp);
        m.checkedAt = uint64(block.timestamp);
        m.role = role;
        m.verified = true;
        st.squadRoster[sid].push(account);
        m.slot = uint32(st.squadRoster[sid].length);
        st.squadsOf[account].push(sid);
        m.aslot = uint32(st.squadsOf[account].length);
        st.squads[sid].memberCount++;
    }

    /// @notice Re-reads one gated membership; below the gate it pauses (the row stays, re-joining re-verifies).
    function recheckSquad(uint256 sid, uint256 account) internal returns (bool) {
        Storage storage st = s();
        if (sid == 0 || sid > st.squadCount) return false;
        RhSquad storage q = st.squads[sid];
        RhSquadMember storage m = st.squadMembers[sid][account];
        if (!m.verified) return false;
        (bool readable, bool ok, uint256 held, uint256 needed) = squadPasses(q, account);
        if (!readable) return true;
        m.checkedAt = uint64(block.timestamp);
        if (ok) return true;
        m.verified = false;
        q.memberCount--;
        emit IRhCommunityEvents.RhSquadPaused(sid, account, held, needed);
        return false;
    }

    /// @notice awardSquadXp: once per ref (a ledger-only `squadxp` record; 0 = no dedupe); the week rolls over
    ///         lazily on the first credit of a new ISO week, keeping the old week's total as last week's.
    function squadXp(uint256 sid, uint256 account, uint256 amount, bytes32 ref) internal returns (uint256) {
        Storage storage st = s();
        if (sid == 0 || sid > st.squadCount) return 0;
        amount = LibRhPoints.award(account, RH_SQUADXP, amount, ref);
        if (amount == 0) return 0;
        RhSquad storage q = st.squads[sid];
        uint256 wk = LibRhPoints.week(block.timestamp);
        if (q.weekKey != wk) {
            q.xpLast = q.xpWeek;
            q.lastWeekKey = q.weekKey;
            q.xpWeek = 0;
            q.weekKey = uint64(wk);
        }
        q.xp += uint128(amount);
        q.xpWeek += uint128(amount);
        boardBump(st.squadBoard[wk], sid, q.xpWeek);
        emit IRhCommunityEvents.RhSquadXp(sid, account, ref, amount, q.xp);
        return amount;
    }

    /// @notice squadWeekNums: this week's XP, and last week's (the bucket itself if it never rolled over).
    function squadWeekNums(RhSquad storage q) internal view returns (uint256 xpWeek, uint256 xpLast) {
        uint256 wk = LibRhPoints.week(block.timestamp);
        xpWeek = q.weekKey == wk ? q.xpWeek : 0;
        if (q.weekKey == wk - 1) xpLast = q.xpWeek;
        else if (q.lastWeekKey == wk - 1) xpLast = q.xpLast;
    }

    // ------------------------------------------------------------------
    // proposals
    // ------------------------------------------------------------------

    function proposal(uint256 pid) internal view returns (RhProposal storage p) {
        if (pid == 0 || pid > s().proposalCount) revert RhProposalUnknown(pid);
        p = s().proposals[pid];
    }

    function removeLive(uint256 cid, uint256 pid) internal {
        uint256[] storage live = s().liveProposals[cid];
        uint256 n = live.length;
        for (uint256 i; i < n; ++i) {
            if (live[i] == pid) {
                live[i] = live[n - 1];
                live.pop();
                return;
            }
        }
    }

    function finish(RhProposal storage p, uint256 pid) internal {
        p.deadline = 0;
        p.resolvedAt = uint64(block.timestamp);
        Storage storage st = s();
        if (st.unresolvedOf[p.community][p.author] == pid) st.unresolvedOf[p.community][p.author] = 0;
    }

    /// @notice resolveProposal: a due draft expires; a due round closes with its tally frozen. Round 2 starts
    ///         at the resolution, as on the site. Returns whether anything changed.
    function resolve(uint256 pid) internal returns (bool) {
        RhProposal storage p = s().proposals[pid];
        if (p.deadline == 0 || p.deadline > block.timestamp) return false;
        if (p.status == RH_PROP_DRAFT) {
            p.status = RH_PROP_EXPIRED;
            p.reason = RH_WHY_DRAFT_NEVER_OPENED;
            finish(p, pid);
            emit IRhCommunityEvents.RhProposalResolved(pid, 0, RH_PROP_EXPIRED, RH_WHY_DRAFT_NEVER_OPENED, 0, 0, 0);
            return true;
        }
        uint256 round = p.status == RH_PROP_ROUND2 ? 2 : 1;
        uint32[3] memory t = round == 1 ? p.r1 : p.r2;
        (uint8 status, uint8 reason) = outcome(round, t[0], t[1], t[2], round == 1 ? p.quorumR1 : p.quorumR2);
        emit IRhCommunityEvents.RhProposalResolved(pid, round, status, reason, t[0], t[1], t[2]);
        if (status == RH_PROP_ROUND2) {
            p.status = RH_PROP_ROUND2;
            p.r2OpenedAt = uint64(block.timestamp);
            p.r2EndsAt = uint64(block.timestamp + RH_PROP_R2);
            p.deadline = p.r2EndsAt;
            return true;
        }
        p.status = status;
        p.reason = reason;
        finish(p, pid);
        removeLive(p.community, pid);
        return true;
    }

    /// @notice Resolves every due vote of a community (at most five run at once).
    function resolveDue(uint256 cid) internal {
        uint256[] storage live = s().liveProposals[cid];
        for (uint256 i = live.length; i > 0; --i) {
            if (i <= live.length) resolve(live[i - 1]);
        }
    }
}
