// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import "./libraries/LibEmotes.sol";

/// @title EmotesViewFacet
/// @notice Emotes as items and a Sendling's six emote slots (contracts/sendlings/EMOTES.md).
contract EmotesViewFacet {
    /// @notice How many emote types there are (1..n) and how many starter sets have been claimed.
    function emotesInfo() external view returns (uint256 types, uint256 claims) {
        return (LibEmotes.s().types, LibEmotes.s().claims);
    }

    /// @notice Emote type `typeId`: its name, whether the starter set has it, its ledger id and how many exist.
    function emoteTypeOf(uint256 typeId) external view returns (string memory name, bool starter, uint256 ledgerId, uint256 supply) {
        LibEmotes.requireType(typeId);
        ledgerId = LibEmotes.idOf(typeId);
        return (LibEmotes.s().name[typeId], LibEmotes.s().starter[typeId], ledgerId, LibLedger.totalSupply(ledgerId));
    }

    /// @notice Sendling `sendlingId`'s six emote slots as they count now (0: empty, or an emote its holder no longer
    ///         holds).
    function emotesOf(uint256 sendlingId) external view returns (uint16[6] memory) {
        return LibEmotes.slotsOf(sendlingId);
    }

    /// @notice How many copies of each emote type Send ID `account` holds (type t at t - 1): its linked wallets and
    ///         its vault.
    function emotesHeldBy(uint256 account) external view returns (uint256[] memory held) {
        uint256 n = LibEmotes.s().types;
        held = new uint256[](n);
        for (uint256 t = 1; t <= n; ++t) held[t - 1] = LibEmotes.heldBy(account, t);
    }

    /// @notice Whether Send ID `account` had its starter set, and the types the game server gave it (a bit per type).
    function emotesAccountOf(uint256 account) external view returns (bool starterClaimed, uint256 given) {
        return (LibEmotes.s().claimed[account], LibEmotes.s().given[account]);
    }
}
