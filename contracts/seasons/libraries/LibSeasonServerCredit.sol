// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice One row the game server posts: season XP for `account`, deduplicated by `ref`.
struct SeasonServerCreditIn {
    uint256 account;
    uint256 amount;
    bytes32 ref;
}

/// @notice The server sends no ref (the ref is how the chain counts each row once).
error SeasonServerCreditNoRef();
/// @notice A batch holds at most `max` rows.
error SeasonServerCreditBatchTooLong(uint256 length, uint256 max);
/// @notice A day's cap is 1..`max`.
error SeasonServerCreditBadCap(uint256 cap, uint256 max);
/// @notice The module's init ran already.
error SeasonServerCreditAlreadyInitialized();

interface ISeasonServerCreditEvents {
    /// @notice The game server posted `asked` season XP for `account` under `ref`; `paid` of it counted in `season`
    ///         (less when the account's day cap was reached; 0 for a house account, which holds no place).
    event SeasonServerCredited(uint256 indexed season, uint256 indexed account, bytes32 indexed ref, uint256 asked, uint256 paid);
    /// @notice The owner set the most season XP the game server may post for one Send ID in one UTC day.
    event SeasonServerCreditCapSet(uint256 cap);
}

/**
 * @title  LibSeasonServerCredit
 * @notice Season XP from the game server (owner, 2026-12-14: Season XP and the Starter Pass move with the account's
 *         overall XP). The chain already counts its own awards as season XP (LibRhPoints' hook) and Season Hall's
 *         challenges; the game server posts the rest of what a Send ID earns towards its overall level from the day this
 *         module is cut in: the scores the server judges (game/meta/xp.mjs SCORE_XP, each under its own daily cap) and
 *         what the player earned through their Sendlings (treats fed, XP drops, workshop builds), never ride-along XP
 *         (it is itself paid from season XP: counting it again would compound). Only the operator posts, each ref once,
 *         at most `dayCap` per Send ID per UTC day; a house account (flag 16) gets nothing. Module `seasonServerCredit`,
 *         storage `send.seasons.serverCredit` (contracts/seasons/SEASONS.md "Season XP from the game server").
 */
library LibSeasonServerCredit {
    /// @dev The module's pause key.
    bytes32 internal constant MODULE = "seasons.serverCredit";
    /// @dev Rows per call.
    uint256 internal constant MAX_BATCH = 100;
    /// @dev The default day cap per Send ID: the server's scores pay at most 3,494 XP a UTC day (SCORE_XP's caps),
    ///      and treats, drops and builds the rest.
    uint256 internal constant DEFAULT_DAY_CAP = 6_000;
    /// @dev The highest day cap the owner may set: one award's own clamp (LibRhPoints).
    uint256 internal constant MAX_DAY_CAP = 73_762;

    /// @dev keccak256(abi.encode(uint256(keccak256("send.seasons.serverCredit")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x32e3cf6b45d4c02eda0cc3e2f8a303173f45f7c8de86a6d4870bd2b6d716c700;

    /// @custom:storage-location erc7201:send.seasons.serverCredit
    struct Storage {
        bool initialized;
        uint256 dayCap;
        mapping(bytes32 => bool) refSeen;
        mapping(uint256 => mapping(uint256 => uint256)) paid; // account => UTC day => season XP posted
        uint256 total;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly {
            st.slot := position
        }
    }

    function day(uint256 t) internal pure returns (uint256) {
        return t / 1 days;
    }
}
