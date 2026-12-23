// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../libraries/LibRhAccounts.sol";
import "../libraries/LibRhPoints.sol";
import {RhPointsFacet} from "../RhPointsFacet.sol";
import {LibRhSite} from "../RhPointsSiteFacet.sol";

/// @title RhPointsInit
/// @notice Run once, with delegatecall, in the cut that adds Send Power.
///         Configures every kind the site pays (PTS / DAILY_CAP / SOCIAL_KINDS,
///         JustSendIt server.js:2306-2326), including the kinds other SendRH
///         modules pay, opens the first Biggest Sender week, and marks the
///         check-in and egg claims relayable. Then the two newer ways in:
///         every game kind of LibSendPower's table with the game's day budget
///         (POINTS.md "Send Power from the game"), and the kinds SendRH.com's
///         operator may post with the site's day budget (SENDPOWER-BRIDGE.md).
/// @dev    Not configured, so nothing can pay them: `swap` (the swap reward
///         needs a USD price) and `track_wallet` (the wallet tracker is
///         SendRH.com's). See contracts/sendrh/POINTS.md.
contract RhPointsInit {
    address private immutable SELF = address(this);

    function initRhPoints() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibRhPoints.Storage storage st = LibRhPoints.s();
        if (st.initialized) revert RhPointsAlreadyInitialized();
        st.initialized = true;
        st.firstWeek = LibRhPoints.week(block.timestamp);

        // social (the shared 73,762 day budget), counted in the race, with the site's daily caps
        LibRhPoints.setKind(RH_POST, true, true, 40);
        LibRhPoints.setKind(RH_EGG, true, true, 25);
        LibRhPoints.setKind(RH_FIRST_POST, true, true, 1);
        LibRhPoints.setKind(RH_COMMENT, true, true, 20);
        LibRhPoints.setKind(RH_REACT_GIVE, true, true, 40);
        LibRhPoints.setKind(RH_REACT_GET, true, true, 20);
        LibRhPoints.setKind(RH_VOTE_GIVE, true, true, 60);
        LibRhPoints.setKind(RH_VOTE_GET, true, true, 30);
        LibRhPoints.setKind(RH_FOLLOW, true, true, 10);
        LibRhPoints.setKind(RH_BE_FOLLOWED, true, true, 10);
        LibRhPoints.setKind(RH_WATCH_TOKEN, true, true, 5);
        LibRhPoints.setKind(RH_CONNECT_WALLET, true, true, 1);
        LibRhPoints.setKind(RH_CUSTOMIZE, true, true, 1);
        LibRhPoints.setKind(RH_SEND_CALL, true, true, 20);
        LibRhPoints.setKind(RH_HOP_ON, true, true, 30);
        LibRhPoints.setKind(RH_COMMUNITY_FOUNDER, true, true, 1);
        // the check-in: social, no count cap (its route allows one per 24 hours)
        LibRhPoints.setKind(RH_DAILY, true, true, 0);
        // Send Call performance: uncapped, outside the social budget, counted in the race
        LibRhPoints.setKind(RH_CALL_X, false, true, 0);
        LibRhPoints.setKind(RH_CALL_HOLD, false, true, 0);
        LibRhPoints.setKind(RH_HOP_HOLD, false, true, 0);
        // not Send Power, and never in the race
        LibRhPoints.setKind(RH_COMMXP, false, false, 0, true);
        LibRhPoints.setKind(RH_CONVXP, false, false, 0, true);
        LibRhPoints.setKind(RH_COMMACT, false, false, 0, true);
        LibRhPoints.setKind(RH_SQUADXP, false, false, 0, true);
        LibRhPoints.setKind(RH_DECAY, false, false, 0, true);

        // Send Power from the game (game.<module>.<action>, outside the social budget and the race)
        LibRhPoints.setUpGame();
        // what SendRH.com's operator may post (the bridge)
        LibRhSite.setUp();

        // what the game server may tap for a player (no SEND or ETH moves through any of them)
        LibRhAccounts.setRelayable(RhPointsFacet.rhCheckIn.selector, true);
        LibRhAccounts.setRelayable(RhPointsFacet.rhEggCommit.selector, true);
        LibRhAccounts.setRelayable(RhPointsFacet.rhEggReveal.selector, true);
        LibRhAccounts.setRelayable(RhPointsFacet.rhEggPayUnpaid.selector, true);
    }
}
