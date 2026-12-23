// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {
    LibRhPoints,
    RH_FOLLOW,
    RH_BE_FOLLOWED,
    RH_WATCH_TOKEN,
    RH_BASE_FOLLOW,
    RH_BASE_BE_FOLLOWED,
    RH_BASE_WATCH_TOKEN
} from "./libraries/LibRhPoints.sol";
import "./libraries/LibRhSocial.sol";

/**
 * @title RhGraphFacet
 * @notice SendRH's social graph and showcases (module `rhSocial`): follows,
 *         Conviction Plays (tokens pinned to a wall, with the price they were
 *         convicted at) and the watchlist. The rules are the site's
 *         (JustSendIt server.js).
 * @dev    A Conviction Play's baseline is read from the token's pair on this
 *         chain: the configured Robinhood Chain v2 factory's pair with a quote
 *         token the owner names (WETH, USDG). The site's baseline is a USD
 *         price and market cap; on-chain it is the pair's reserves and
 *         cumulative price at that moment, in the quote token (no USD, owner
 *         decision 2).
 *
 *         The watchlist is private on the site; here it is a public list.
 *
 *         Pause (key `sendrh.social`) stops follows, pins and watchlist adds;
 *         taking a pin or a watchlist entry off keeps working.
 */
contract RhGraphFacet is Guarded {
    bytes32 private constant MODULE = LibRhSocial.MODULE;

    // ------------------------------------------------------------------
    // follows (G1)
    // ------------------------------------------------------------------

    /// @notice Follows `account`, or unfollows it if you already do.
    /// @dev    The site's `POST /api/users/:name/follow` (server.js:17858-17879): read-only
    ///         refused, 30 per minute, never yourself. A new follow pays `follow` 18
    ///         (ref `follow:<a>:<b>`, once per followee ever) and the followee
    ///         `be_followed` 15 (ref `befollowed:<a>:<b>`).
    /// @return following whether you follow it now
    function rhSocialFollow(uint256 account) external whenNotPaused(MODULE) returns (bool following) {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_FOLLOW);
        LibRhAccounts.requireExists(account);
        if (account == me) revert RhSocialSelfFollow(me);
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhSocialProfile storage them = st.profiles[account];
        following = st.follows[me][account] == 0;
        if (following) {
            st.follows[me][account] = uint64(block.timestamp);
            st.profiles[me].following++;
            them.followers++;
        } else {
            delete st.follows[me][account];
            st.profiles[me].following--;
            them.followers--;
        }
        emit IRhSocialEvents.RhFollowed(me, account, following, them.followers);
        if (!following) return false;
        LibRhPoints.award(me, RH_FOLLOW, RH_BASE_FOLLOW, LibRhPoints.ref("follow", me, account));
        LibRhPoints.award(account, RH_BE_FOLLOWED, RH_BASE_BE_FOLLOWED, LibRhPoints.ref("befollowed", me, account));
    }

    // ------------------------------------------------------------------
    // Conviction Plays (X1)
    // ------------------------------------------------------------------

    /// @notice Pins `token` to your wall as a Conviction Play. With a `quote` (a quote
    ///         token the owner named), its pair's price now becomes the baseline;
    ///         with `quote` 0 it is pinned without one, to be filled in later.
    /// @dev    The site's `POST /api/pins` (server.js:19218-19264): read-only refused, 60
    ///         per minute, at most 12. The first pin fixes the date; a re-pin never
    ///         moves it and never overwrites a baseline, only fills in a missing one.
    ///         No points (the site pays none).
    /// @return changed false when the pin was already there with its baseline
    function rhSocialPin(address token, address quote) external whenNotPaused(MODULE) returns (bool changed) {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_PIN);
        if (token == address(0) || token.code.length == 0) revert RhSocialBadToken(token);
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhPin storage p = st.pins[me][token];
        bool already = p.pinnedAt != 0;
        if (!already && st.pinList[me].length >= LibRhSocial.MAX_PINS) revert RhSocialTooManyPins(LibRhSocial.MAX_PINS);
        if (already && (p.baselineAt != 0 || quote == address(0))) return false;
        if (quote != address(0)) {
            (p.pair, p.reserveToken, p.reserveQuote, p.priceCumulative) = LibRhSocial.readBaseline(token, quote);
            p.quote = quote;
            p.baselineAt = uint64(block.timestamp);
        }
        if (!already) {
            st.pinList[me].push(token);
            p.slot = uint32(st.pinList[me].length);
            p.pinnedAt = uint64(block.timestamp);
        }
        emit IRhSocialEvents.RhPinned(me, token, p.pair, p.quote, p.reserveToken, p.reserveQuote, p.pinnedAt, already);
        return true;
    }

    /// @notice Takes a Conviction Play off your wall, with its date and baseline.
    ///         `confirm` must be "REMOVE": only the profile's confirmed Remove sends it.
    /// @dev    The site's `DELETE /api/pins` (server.js:19272-19279): sign-in only (a
    ///         read-only account may remove), and the explicit confirm since the
    ///         2026-10-17 incident, so no other button can take one off. The event
    ///         keeps what was removed.
    /// @return removed false when the token was not pinned
    function rhSocialUnpin(address token, bytes32 confirm) external returns (bool removed) {
        uint256 me = LibRhAccounts.actor();
        if (confirm != RH_CONFIRM_REMOVE) revert RhSocialConfirmRemove();
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhPin storage p = st.pins[me][token];
        uint256 slot = p.slot;
        if (slot == 0) return false;
        emit IRhSocialEvents.RhUnpinned(me, token, p.pair, p.quote, p.reserveToken, p.reserveQuote, p.pinnedAt);
        address[] storage list = st.pinList[me];
        uint256 last = list.length;
        if (slot != last) {
            address moved = list[last - 1];
            list[slot - 1] = moved;
            st.pins[me][moved].slot = uint32(slot);
        }
        list.pop();
        delete st.pins[me][token];
        return true;
    }

    // ------------------------------------------------------------------
    // the watchlist (X3)
    // ------------------------------------------------------------------

    /// @notice Saves a pair (and its token) to your watchlist. Public on-chain.
    /// @dev    The site's `POST /api/watchlist` (server.js:19159-19180): no read-only gate,
    ///         60 per minute, at most 500 (the full check comes first, as there). A new
    ///         pair pays `watch_token` 15 (ref `watch:<uid>:<pair>`, once per pair ever).
    /// @return added false when the pair was already there
    function rhSocialWatch(address pair, address token) external whenNotPaused(MODULE) returns (bool added) {
        uint256 me = LibRhAccounts.actor();
        LibRhSocial.spend(me, RH_RATE_WATCH);
        if (pair == address(0) || token == address(0)) revert RhSocialZeroAddress();
        LibRhSocial.Storage storage st = LibRhSocial.s();
        address[] storage list = st.watchList[me];
        if (list.length >= LibRhSocial.MAX_WATCH) revert RhSocialWatchlistFull(LibRhSocial.MAX_WATCH);
        RhWatch storage w = st.watches[me][pair];
        if (w.slot != 0) return false;
        list.push(pair);
        w.slot = uint32(list.length);
        w.addedAt = uint64(block.timestamp);
        w.token = token;
        emit IRhSocialEvents.RhWatched(me, pair, token, true);
        LibRhPoints.award(me, RH_WATCH_TOKEN, RH_BASE_WATCH_TOKEN, LibRhPoints.ref("watch", me, uint160(pair)));
        return true;
    }

    /// @notice Takes a pair off your watchlist (no gate, as on the site).
    /// @return removed false when it was not there
    function rhSocialUnwatch(address pair) external returns (bool removed) {
        uint256 me = LibRhAccounts.actor();
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhWatch storage w = st.watches[me][pair];
        uint256 slot = w.slot;
        if (slot == 0) return false;
        emit IRhSocialEvents.RhWatched(me, pair, w.token, false);
        address[] storage list = st.watchList[me];
        uint256 last = list.length;
        if (slot != last) {
            address moved = list[last - 1];
            list[slot - 1] = moved;
            st.watches[me][moved].slot = uint32(slot);
        }
        list.pop();
        delete st.watches[me][pair];
        return true;
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice The Robinhood Chain v2 factory Conviction Play baselines are read from.
    function rhSocialSetPairSource(address factory) external onlyOwner {
        if (factory == address(0) || factory.code.length == 0) revert RhSocialZeroAddress();
        LibRhSocial.s().pairFactory = factory;
        emit IRhSocialEvents.RhSocialPairSourceSet(factory);
    }

    /// @notice Names (or retires) a quote token a baseline may be priced in (WETH, USDG).
    function rhSocialSetQuote(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert RhSocialZeroAddress();
        LibRhSocial.s().quotes[token] = allowed;
        emit IRhSocialEvents.RhSocialQuoteSet(token, allowed);
    }
}
