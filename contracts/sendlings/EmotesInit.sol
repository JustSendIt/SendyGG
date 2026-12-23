// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {EmotesFacet} from "./EmotesFacet.sol";
import "./libraries/LibEmotes.sol";

/// @title EmotesInit
/// @notice Run once, with delegatecall, in the cut that adds the emotes module: today's sixteen emotes become types 1–16
///         in the game's order (game/public/js/meta/social/emote-list.js ALL_EMOTES), the six world emotes and Grin in
///         the free starter set (everyone has them today); a Send ID's own moves go in relayable.
contract EmotesInit {
    address private immutable SELF = address(this);

    function initEmotes() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        if (LibEmotes.s().types != 0) return;
        string[16] memory names = ["Wave", "Dance", "Cheer", "gm", "WAGMI", "Sit", "Grin", "Wink", "Point", "Peace", "Twirl", "Send it", "Giggle", "Hug", "Bliss", "Peek"];
        for (uint256 i; i < 16; ++i) LibEmotes.addType(names[i], i < 7);
        LibRhAccounts.setRelayable(EmotesFacet.emotesClaimStarter.selector, true);
        LibRhAccounts.setRelayable(EmotesFacet.emotesSet.selector, true);
    }
}
