// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibRhAccounts, IRhAccountEvents, RhAccount} from "./libraries/LibRhAccounts.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import "./RhAccountsTypes.sol";

/**
 * @title RhAccountsAdminFacet
 * @notice The owner's settings for SendRH accounts: the roles (operators and
 *         moderators), which selectors the relay may call, the invite and
 *         terms gates, the owner's admin invite codes (the site's /admin
 *         codes, S:16523-16536), the buy-out prices, and the second token a
 *         linked wallet may hold for `connect_wallet` ($GWC on mainnet).
 *         And one moderator's door, `rhAdminClearHandles`: a handle taken
 *         away (the game server's operator sends it for a SendRH.com member's
 *         name held by a Send ID that isn't the member's).
 */
contract RhAccountsAdminFacet is Guarded, IRhAccountsModuleEvents {
    bytes32 private constant MODULE = LibRhAccounts.MODULE;

    /// @notice Names or retires an operator (the game server: relays, vouches).
    function rhSetOperator(address operator, bool allowed) external onlyOwner {
        if (operator == address(0) || operator == address(this)) revert LibRhAccounts.RhBadWallet(operator);
        LibRhAccounts.s().operator[operator] = allowed;
        emit IRhAccountEvents.RhOperatorSet(operator, allowed);
    }

    /// @notice Names or retires a moderator (strikes, restrictions).
    function rhSetModerator(address moderator, bool allowed) external onlyOwner {
        if (moderator == address(0) || moderator == address(this)) revert LibRhAccounts.RhBadWallet(moderator);
        LibRhAccounts.s().moderator[moderator] = allowed;
        emit IRhAccountEvents.RhModeratorSet(moderator, allowed);
    }

    /// @notice Marks selectors relayable or not. Mark only functions that
    ///         find their account through `LibRhAccounts.actor()` and move
    ///         no SEND or ETH. A selector must be served by the diamond, and
    ///         `rhRelay` itself never is relayable.
    function rhSetRelayable(bytes4[] calldata selectors, bool allowed) external onlyOwner {
        for (uint256 i; i < selectors.length; ++i) LibRhAccounts.setRelayable(selectors[i], allowed);
    }

    /// @notice Turns the invite gate (the site's beta gate) on or off.
    function rhSetInviteGate(bool on) external onlyOwner {
        LibRhAccounts.s().inviteGate = on;
        emit RhInviteGateSet(on);
    }

    /// @notice Turns the terms step on or off (TOS_GATE) and sets the terms version.
    function rhSetTermsGate(bool on, bytes32 version) external onlyOwner {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        st.termsGate = on;
        st.termsVersion = version;
        emit RhTermsGateSet(on, version);
    }

    /// @notice Adds a batch of the owner's admin codes (key addresses): 1–100
    ///         a batch, 1,000 in all, five batches an hour. A code admits like
    ///         a member's, but nobody is recorded as the inviter.
    function rhInviteAdminBatch(address[] calldata codes) external onlyOwner {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        uint256 room = RH_ADMIN_CODE_MAX - st.adminCodes.length;
        if (room > RH_ADMIN_CODE_BATCH) room = RH_ADMIN_CODE_BATCH;
        if (codes.length == 0 || codes.length > room) revert RhAdminCodeBatch(codes.length, room);
        LibRhAccounts.rateLimit(0, "admin-codes", RH_ADMIN_BATCHES_PER_HOUR, 1 hours);
        for (uint256 i; i < codes.length; ++i) {
            LibRhAccountsRules.addCode(codes[i], 0, true);
            st.adminCodes.push(codes[i]);
        }
    }

    /// @notice The second token whose holding (any amount above 0) also pays
    ///         `connect_wallet` when a wallet is linked, as the site pays for
    ///         $SEND or $GWC (S:14136-14142): $GWC on mainnet, a test coin on
    ///         the game's chains, 0 for none. $SEND always counts.
    function rhSetConnectToken(address token) external onlyOwner {
        if (token != address(0) && token.code.length == 0) revert LibRhAccounts.RhBadWallet(token);
        LibRhAccounts.s().connectToken = token;
        emit RhConnectTokenSet(token);
    }

    /// @notice Sets the buy-out prices in SEND (wei): per day of a timed
    ///         sanction, and for a permanent one. Both above 0 and at most
    ///         the whole $SEND supply. The defaults restate the site's $25 a
    ///         day and $1,000 at the reference price in RhAccountsTypes.
    function rhSetBuyOutPrice(uint256 perDay, uint256 permanent) external onlyOwner {
        if (perDay == 0 || permanent == 0 || perDay > RH_BUYOUT_MAX || permanent > RH_BUYOUT_MAX) {
            revert RhBadBuyOutPrice(perDay, permanent);
        }
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        st.buyOutPerDay = perDay;
        st.buyOutPermanent = permanent;
        emit RhBuyOutPriceSet(perDay, permanent);
    }

    /// @notice A moderator, the diamond's owner or the game's operator: takes Send ID `ids[i]`'s handle away when it
    ///         is still `keys[i]` (its lower-case key, as `RhHandleSet` named it) and frees the name for anyone. The
    ///         Send ID keeps everything else and goes by "Send ID #n" until it picks another handle (`rhSetHandle`),
    ///         like one that joined without a handle. An entry whose handle is no longer `keys[i]` (renamed since the
    ///         caller read it, already cleared, or `keys[i]` 0) is skipped, so a clear never hits a name chosen after
    ///         it was judged; so is a protected account's (a moderator's or the owner's) unless the owner sends it.
    ///         Each clear emits `RhHandleSet(id, 0, 0)`. Never relayable (`LibRhAccounts.diamondOnly` lists it): the
    ///         role is the caller's own address's, and the operator's door is its own address, never a relay's. The
    ///         game server's reconciler sends it as the operator for a SendRH.com member's handle held by a Send ID
    ///         that isn't the member's (game/gate/handle-watch.mjs, game/PUBLIC.md).
    /// @param ids  1 to RH_CLEAR_BATCH_MAX existing Send IDs
    /// @param keys the handle key the caller read for each
    /// @return cleared how many handles were taken away
    function rhAdminClearHandles(uint256[] calldata ids, bytes32[] calldata keys)
        external
        nonReentrant(MODULE)
        returns (uint256 cleared)
    {
        bool byOwner = _requireClearer();
        if (ids.length == 0 || ids.length != keys.length || ids.length > RH_CLEAR_BATCH_MAX) {
            revert RhBadClearBatch(ids.length, keys.length);
        }
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            LibRhAccounts.requireExists(id);
            RhAccount storage a = st.accounts[id];
            bytes32 key = keys[i];
            if (key == 0 || a.handle != key) continue;
            if (!byOwner && LibRhAccounts.isProtected(id)) continue;
            delete st.accountOfHandle[key];
            a.handle = 0;
            delete st.displayHandle[id];
            emit RhHandleSet(id, 0, 0);
            ++cleared;
        }
    }

    /// @dev The diamond's owner (true) or the game's operator may; anyone else must be a moderator.
    function _requireClearer() private view returns (bool byOwner) {
        byOwner = msg.sender == LibDiamond.contractOwner();
        if (byOwner || LibRhAccounts.isOperator(msg.sender)) return byOwner;
        LibRhAccounts.requireModerator();
    }
}
