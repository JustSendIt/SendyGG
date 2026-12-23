// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdPot} from "./LibKdPot.sol";

/// @notice Events of the arena module, emitted qualified.
interface IKdArenaEvents {
    event ArenaCreated(uint256 indexed kind, uint256 indexed arenaId, uint256 cost, uint256 cooldown, string name);
    event ArenaEntered(uint256 indexed kind, uint256 indexed arenaId, uint256 indexed heroId, address account);
    /// @dev `fee` is the SEND that went to the Kingdom reward pot.
    event ArenaFought(
        uint256 indexed kind,
        uint256 indexed arenaId,
        uint256 indexed winnerId,
        uint256 loserId,
        uint256 challengerAttack,
        uint256 hostAttack,
        uint256 fee
    );
    /// @dev A challenge is a fight's first half: the challenger's wager is
    ///      escrowed and the fight is settled from `challengeBlock`'s hash.
    event ArenaChallenged(
        uint256 indexed kind,
        uint256 indexed arenaId,
        uint256 indexed challengerId,
        uint256 hostId,
        address account,
        uint256 challengeBlock
    );
    /// @dev Nobody settled within 256 blocks: the host won without a fight.
    event ArenaChallengeExpired(uint256 indexed kind, uint256 indexed arenaId, uint256 indexed challengerId);
    event ArenaLeft(uint256 indexed kind, uint256 indexed arenaId, uint256 indexed heroId);
    /// @dev `paid` is what the pot paid (less than the daily reward when it ran low).
    event ArenaDailyRewardClaimed(address indexed account, uint256 indexed heroId, uint256 paid);
    event ArenaFeeSet(uint256 feeBps);
    event ArenaDailyRewardSet(uint256 amount);
}

/**
 * @title LibKdArena
 * @notice Storage of the arena module: basic and hill arenas, their hosts'
 *         SEND stakes (held in this module's escrow), win/loss records, hill
 *         scores, the optional fight fee and the daily SEND claim.
 * @dev    Ported from Omni-Kingdoms ArenaFacet.sol:7-72 (`BasicArena`,
 *         `HillArena`, `ArenaStorage`). The two arena structs were identical
 *         and are one `Arena` here. Omni's `hostAddress` is not kept: stakes
 *         and winnings go to whoever holds the host hero when the fight or
 *         the leave happens. The never-written `mainArena*` and `*AreanaWins`
 *         maps are not kept.
 */
library LibKdArena {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.arena")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xbc99752657d955fda3633cd97a1792a16ca14a0a5bbf33e35f6806aa9badaf00;

    uint256 internal constant BASIC = 0;
    uint256 internal constant HILL = 1;

    /// @dev ArenaFacet.sol:140: the cooldown is half the arena's, or half
    ///      minus agility plus 10 for heroes with less agility than that half.
    uint256 internal constant AGILITY_BONUS = 10;
    /// @dev ArenaFacet.sol:315: attack = strength * (100..198) / 100.
    uint256 internal constant ROLL_BASE = 100;
    uint256 internal constant ROLL_SPAN = 99;
    /// @dev ArenaFacet.sol:374 `freeGold` minted 100 GOLD to anyone, any number
    ///      of times. The port's daily claim pays 100 GOLD = 100,000 SEND
    ///      (owner-adjustable) from the Kingdom reward pot once per 24 hours.
    uint256 internal constant DEFAULT_DAILY_REWARD = 100 * LibKdPot.GOLD;
    uint256 internal constant DAILY_PERIOD = 1 days; // the daily reward opens again at the next multiple: 00:00 UTC
    /// @dev New: a cut of each fight's prize for the reward pot. Omni took no
    ///      fee, so it starts at 0; the owner may set up to 10%.
    uint256 internal constant MAX_FEE_BPS = 1000;
    uint256 internal constant BPS = 10_000;
    /// @dev `blockhash` reaches back 256 blocks; a challenge not settled in
    ///      that window has expired and goes to the host.
    uint256 internal constant SETTLE_WINDOW = 256;

    struct Arena {
        uint256 id;
        uint256 cost; // SEND (wei): the host's stake and each challenger's wager
        uint256 cooldown; // seconds, halved and shortened by agility
        uint256 hostId; // 0 while open
        bool open; // true when nobody hosts
        string name;
        string uri;
    }

    /// @notice A pending challenge: the challenger's wager is in escrow and
    ///         both heroes' fighting numbers are fixed, so nothing done after
    ///         the challenge (a level-up, say) changes the fight.
    struct Challenge {
        uint256 challengerId; // 0 = no challenge pending
        address challenger; // the account that challenged and paid the wager
        uint256 wager; // SEND escrowed from the challenger
        uint256 blockNumber; // block of the challenge; its hash seeds the fight
        uint256 challengerStrength;
        uint256 challengerDefense;
        uint256 challengerHealth;
        uint256 hostStrength;
        uint256 hostDefense;
        uint256 hostHealth;
    }

    /// @custom:storage-location erc7201:send.kingdoms.arena
    struct Storage {
        uint256 basicCount;
        mapping(uint256 => Arena) basics;
        mapping(uint256 => mapping(uint256 => uint256)) basicCooldowns; // arenaId => heroId => last fight
        uint256 hillCount;
        mapping(uint256 => Arena) hills;
        mapping(uint256 => mapping(uint256 => uint256)) hillCooldowns;
        mapping(uint256 => mapping(uint256 => uint256)) hillTime; // arenaId => heroId => took the hill at
        mapping(uint256 => uint256) hillScores; // heroId => seconds held, all hills
        mapping(uint256 => uint256) wins; // heroId => arena wins, both kinds
        mapping(uint256 => uint256) losses;
        uint256 escrowedSend; // host stakes held in this module's escrow
        mapping(address => uint256) lastDailyByAccount;
        mapping(uint256 => uint256) lastDailyByHero;
        uint256 dailyReward; // SEND per daily claim
        uint256 feeBps; // cut of each fight's prize paid into the reward pot
        bool initialized;
        // appended: one pending challenge per arena
        mapping(uint256 => Challenge) basicChallenges; // arenaId => challenge
        mapping(uint256 => Challenge) hillChallenges;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Seconds between a hero's fights in an arena with `cooldown`.
    function wait(uint256 cooldown, uint256 agility) internal pure returns (uint256) {
        uint256 half = cooldown / 2;
        return agility >= half ? half : half - agility + AGILITY_BONUS;
    }

    /// @dev Shared by ArenaFacet and ArenaInit (ArenaFacet.sol:98-126).
    function create(uint256 kind, uint256 cost, uint256 cooldown, string memory name, string memory uri)
        internal
        returns (uint256 arenaId)
    {
        Storage storage st = s();
        arenaId = kind == BASIC ? ++st.basicCount : ++st.hillCount;
        Arena storage a = kind == BASIC ? st.basics[arenaId] : st.hills[arenaId];
        a.id = arenaId;
        a.cost = cost;
        a.cooldown = cooldown;
        a.open = true;
        a.name = name;
        a.uri = uri;
        emit IKdArenaEvents.ArenaCreated(kind, arenaId, cost, cooldown, name);
    }
}
