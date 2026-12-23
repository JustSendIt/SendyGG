// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibEmotes.sol";

/// @title EmotesFacet
/// @notice Emotes as items and a Sendling's six emote slots (contracts/sendlings/EMOTES.md). The starter set and the
///         slots are a Send ID's own moves (relayable: the game server relays them, they move no SEND or ETH); what a
///         player earns in the game only the operator gives. Pause (key `sendlings.emotes`) stops all three.
contract EmotesFacet is Guarded, IEmotesEvents {
    bytes32 private constant MODULE = LibEmotes.MODULE;

    /// @notice The caller's Send ID takes its free starter set, once: a copy of each starter emote (the six world
    ///         emotes and Grin), to its first linked wallet, else its vault. Relayable.
    function emotesClaimStarter() external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibEmotes.claimStarter(LibRhAccounts.activeActor());
    }

    /// @notice Puts emotes on Sendling `sendlingId`: its six slots become `types` (0: empty), each an emote type the
    ///         caller's Send ID holds a copy of, none twice. Only the Sendling's holder's Send ID. Moves nothing.
    ///         Relayable.
    function emotesSet(uint256 sendlingId, uint16[6] calldata types) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibEmotes.setAll(sendlingId, LibRhAccounts.activeActor(), types);
    }

    /// @notice The operator (the game server) gives Send ID `account` the emotes it earned in the game: a copy of
    ///         each type it was never given (one given before is skipped). Never relayable: the operator's own wallet.
    function emotesGive(uint256 account, uint256[] calldata typeIds) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        LibEmotes.give(account, typeIds);
    }
}
