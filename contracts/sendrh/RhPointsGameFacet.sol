// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {RhOnlyDiamond} from "./RhAccountsTypes.sol";
import "./libraries/LibRhPoints.sol";

/// @notice One game kind as the game reads it.
struct RhGameKindView {
    bytes32 kind;
    uint256 base; // 0 = switched off
    uint256 dailyCap;
    uint256 count; // the account's awards of it today (UTC)
}

/**
 * @title RhPointsGameFacet
 * @notice Send Power from the whole game: every module of the world earns for
 *         the player's Send ID through `rhAwardGame`, which only the diamond
 *         itself may call (LibSendPower's guarded self-call). Its kinds are
 *         `game.<module>.<action>`, each with a base and a daily count cap,
 *         and they share one day budget per account, so playing adds to Send
 *         Power without swamping what SendRH.com pays (POINTS.md "Send Power
 *         from the game").
 * @dev    Never relayable (it trusts `msg.sender == address(this)`; LibRhAccounts
 *         lists it). Pausing key `sendrh.game` stops every game award and nothing
 *         else: the actions themselves never depend on it.
 */
contract RhPointsGameFacet is Guarded {
    /// @dev The game's own pause key.
    bytes32 internal constant GAME = "sendrh.game";

    /// @notice Pays `kind` (a `game.*` kind) to the Send ID of `wallet` for a module's action: at most the
    ///         kind's registered base, under its daily cap and the game's day budget, once per `ref` for the
    ///         account (0 = no ref). `wallet` is the player; when it is the diamond itself, the account a
    ///         relay is acting for (none outside `rhRelay`). A wallet with no Send ID, or a read-only account,
    ///         earns nothing, silently.
    /// @return amount the Send Power paid
    function rhAwardGame(address wallet, bytes32 kind, uint256 base, bytes32 ref) external returns (uint256 amount) {
        if (msg.sender != address(this)) revert RhOnlyDiamond(msg.sender);
        LibGuard.enforceNotPaused(GAME);
        uint256 account = wallet == address(this) ? LibRhAccounts.relayed() : LibRhAccounts.accountOf(wallet);
        if (account == 0 || LibRhAccounts.isReadOnly(account)) return 0;
        return LibRhPoints.awardGame(account, kind, base, ref);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Registers or re-tunes a game kind: its base (0 switches it off) and daily count cap. It stays
    ///         out of the social budget and the weekly race (`rhSetPointKind` may change that afterwards).
    function rhSetGameKind(bytes32 kind, uint256 base, uint16 dailyCap) external onlyOwner {
        LibRhPoints.setGameKind(kind, base, dailyCap);
    }

    /// @notice The base the whole game may pay one account in a UTC day (0 stops game awards).
    function rhSetGameBudget(uint256 budget) external onlyOwner {
        LibRhPoints.setGameBudget(budget);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Every game kind, with what `account` has used of each today (account 0: none).
    function rhGameKinds(uint256 account) external view returns (RhGameKindView[] memory list) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        bytes32[] storage all = st.kindList;
        uint256 n;
        for (uint256 i; i < all.length; ++i) if (LibRhPoints.isGameKind(all[i])) ++n;
        list = new RhGameKindView[](n);
        uint256 today = LibRhPoints.day(block.timestamp);
        n = 0;
        for (uint256 i; i < all.length; ++i) {
            bytes32 k = all[i];
            if (!LibRhPoints.isGameKind(k)) continue;
            list[n++] = RhGameKindView(k, st.gameBase[k], st.kinds[k].dailyCap, st.dayCount[account][k][today]);
        }
    }

    /// @notice What the game has paid `account` today, in base points, against its day budget.
    function rhGameToday(uint256 account) external view returns (uint256 used, uint256 budget) {
        LibRhPoints.Storage storage st = LibRhPoints.s();
        return (st.gameBaseToday[account][LibRhPoints.day(block.timestamp)], st.gameDayBudget);
    }

    /// @notice The ref a game award of `kind` for `account` and the module's `object` spends (`rhRefSpent`).
    function rhGameRef(bytes32 kind, uint256 account, bytes32 object) external pure returns (bytes32) {
        return LibRhPoints.gameRef(kind, account, object);
    }
}
