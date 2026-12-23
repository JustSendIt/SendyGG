// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {
    LibRhAccounts,
    RhAccount,
    IRhAccountEvents,
    RH_KIND_WALLET,
    RH_KIND_VOUCHED,
    RH_FLAG_ADULT,
    RH_FLAG_TERMS,
    RH_FLAG_INVITED,
    RH_FLAG_NO_RELAY,
    RhWalletTaken
} from "./libraries/LibRhAccounts.sol";
import {RH_CONNECT_WALLET, RH_CUSTOMIZE} from "./libraries/LibRhPoints.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import "./RhAccountsTypes.sol";

/**
 * @title RhAccountsFacet
 * @notice SendRH accounts: sign-up with a wallet (`rhJoin`), email accounts
 *         the operator vouches for (`rhVouch`), handles, the terms, the
 *         ticket, members' invite codes, and the relay.
 * @dev    The site's rules (JustSendIt server.js) as far as the chain can
 *         hold them; ACCOUNTS.md lists what differs and why.
 *
 *         Joining (createAccount + signupRefusal, S:12204-12236,
 *         S:14793-14802): the handle's format first, then the gate in the
 *         site's order: an invite code (while the gate is on), the terms
 *         (while the terms gate is on), a code not yet spent, the 18+
 *         confirmation; then the wallet and the handle must be free. Send IDs
 *         count up in joining order. Every account may hand out ten codes.
 *
 *         An invite code is never sent to the chain. It is stored as the
 *         address of a key derived from it (the game derives
 *         `keccak256("SendRH invite:" ‖ code)`), and redeemed by that key's
 *         EIP-712 signature of `RhInvite(redeemer)` for the sender: a watcher
 *         who copies the signature can't use it for any other sender.
 *
 *         Relayable (marked by RhAccountsInit): rhSetHandle, rhSetProfile,
 *         rhSetWallStyle, rhAcceptTerms, rhShareTicket, rhInviteAdd. Joining,
 *         vouching and everything about wallets or money is not. A wallet
 *         account is opted in to the relay from `rhJoin` and may turn it off
 *         (`rhSetRelayOptIn`, from its own wallet); an email account always
 *         is, since the game server is its way in.
 *
 *         Pause keys: `sendrh.accounts` stops joins, vouches, the profile and
 *         invites; `sendrh.relay` stops the relay. The owner's settings are
 *         in RhAccountsAdminFacet.
 */
contract RhAccountsFacet is Guarded, IRhAccountsModuleEvents {
    bytes32 private constant MODULE = LibRhAccounts.MODULE;
    bytes32 private constant RELAY = LibRhAccounts.RELAY;

    // ------------------------------------------------------------------
    // joining
    // ------------------------------------------------------------------

    /// @notice Opens a wallet account for the sender: the next Send ID.
    /// @param handle the @handle, or "" to pick one later (the game shows an automatic name meanwhile)
    /// @param flags  RH_FLAG_ADULT (required) and RH_FLAG_TERMS (required while the terms gate is on)
    /// @param invite an invite code's signature of `RhInvite(msg.sender)`, or empty
    ///        (needed while the invite gate is on)
    /// @return id the new Send ID
    function rhJoin(string calldata handle, uint32 flags, bytes calldata invite)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        if (msg.sender == address(this)) revert LibRhAccounts.RhWalletOnly();
        (bytes32 display, bytes32 key) = LibRhAccountsRules.parseHandle(handle);
        if (LibRhAccountsRules.isOwnerName(key) && !LibRhAccountsRules.mayHoldOwnerName(0, msg.sender)) revert RhHandleUnavailable(handle);
        address code = _gate(flags, invite);
        uint256 taken = LibRhAccounts.accountOf(msg.sender);
        if (taken != 0) revert RhWalletTaken(msg.sender, taken);
        _requireHandleFree(key, handle);
        id = LibRhAccounts.create(RH_KIND_WALLET, msg.sender);
        _open(id, flags, code, display, key);
        // a wallet sign-up pays connect_wallet with no holdings or standing check, as on the site (S:12226)
        LibRhAccountsRules.pay(id, RH_CONNECT_WALLET, RH_PTS_CONNECT_WALLET, LibRhAccountsRules.connectRef(msg.sender));
    }

    /// @notice Operator only: opens an email account the game server
    ///         checked (password and two-factor), with no wallet or with a
    ///         wallet that consented by signing `RhLink(0, wallet, nonce, deadline)`.
    /// @param invite an invite code's signature of `RhInvite(operator)`, or empty
    /// @param consent the wallet and its signature; wallet 0 for none
    function rhVouch(string calldata handle, uint32 flags, bytes calldata invite, RhWalletConsent calldata consent)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        LibRhAccounts.requireOperator();
        (bytes32 display, bytes32 key) = LibRhAccountsRules.parseHandle(handle);
        // an email account is never the owner's
        if (LibRhAccountsRules.isOwnerName(key)) revert RhHandleUnavailable(handle);
        address code = _gate(flags, invite);
        address wallet = consent.wallet;
        if (wallet != address(0)) {
            uint256 taken = LibRhAccounts.accountOf(wallet);
            if (taken != 0) revert RhWalletTaken(wallet, taken);
            LibRhAccountsRules.useConsent(0, consent);
        }
        _requireHandleFree(key, handle);
        id = LibRhAccounts.create(RH_KIND_VOUCHED, wallet);
        _open(id, flags, code, display, key);
        if (wallet != address(0)) {
            LibRhAccountsRules.pay(id, RH_CONNECT_WALLET, RH_PTS_CONNECT_WALLET, LibRhAccountsRules.connectRef(wallet));
        }
    }

    // ------------------------------------------------------------------
    // the account's own settings (relayable)
    // ------------------------------------------------------------------

    /// @notice Picks or changes the handle. Refused while read-only. Changing
    ///         only the capitals of the handle one holds is always allowed
    ///         (unless it is one of the site's names). Pays `customize`.
    function rhSetHandle(string calldata handle) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.activeActor();
        (bytes32 display, bytes32 key) = LibRhAccountsRules.parseHandle(handle);
        if (key == 0) revert RhBadHandle(handle);
        if (LibRhAccountsRules.isOwnerName(key) && !LibRhAccountsRules.mayHoldOwnerName(id, address(0))) revert RhHandleUnavailable(handle);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        RhAccount storage a = st.accounts[id];
        if (key != a.handle) {
            _requireHandleFree(key, handle);
            if (a.handle != 0) delete st.accountOfHandle[a.handle];
            st.accountOfHandle[key] = id;
            a.handle = key;
        }
        st.displayHandle[id] = display;
        emit RhHandleSet(id, key, display);
        LibRhAccountsRules.pay(id, RH_CUSTOMIZE, RH_PTS_CUSTOMIZE, LibRhAccountsRules.customizeRef(id));
    }

    /// @notice Accepts the current terms (the site's /api/gate/accept).
    function rhAcceptTerms() external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.actor();
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        st.accounts[id].flags |= RH_FLAG_TERMS;
        st.member[id].termsVersion = st.termsVersion;
        emit RhTermsAccepted(id, st.termsVersion);
    }

    /// @notice Publishes (`true`, 30 times per 10 minutes) or withdraws the
    ///         ticket card. On a public chain the data is readable anyway;
    ///         the flag is the owner's consent, which the game honours.
    function rhShareTicket(bool shared) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.actor();
        LibRhAccounts.Member storage m = LibRhAccounts.s().member[id];
        if (shared) {
            LibRhAccounts.rateLimit(id, "ticket", RH_TICKET_SHARES, RH_TICKET_WINDOW);
            if (m.ticketSharedAt == 0) m.ticketSharedAt = uint64(block.timestamp);
        }
        m.ticketShared = shared;
        emit RhTicketShared(id, shared);
    }

    /// @notice Registers some of the account's ten invite codes, each as the
    ///         address of the key derived from the code. Refused while read-only.
    function rhInviteAdd(address[] calldata codes) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = LibRhAccounts.activeActor();
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        address[] storage mine = st.inviteCodes[id];
        uint256 left = RH_INVITE_GRANT - mine.length;
        if (codes.length == 0 || codes.length > left) revert RhInviteQuota(id, left);
        for (uint256 i; i < codes.length; ++i) {
            LibRhAccountsRules.addCode(codes[i], id, false);
            mine.push(codes[i]);
        }
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    /// @notice Sent by one of the account's own wallets, never relayed: lets the game server relay for this
    ///         wallet account (`on`, the default from `rhJoin`) or stops it. With the relay off, every action is
    ///         the player's own wallet transaction. An email account cannot turn it off: the game server is
    ///         its way in.
    function rhSetRelayOptIn(bool on) external nonReentrant(MODULE) {
        uint256 id = LibRhAccounts.walletActor();
        RhAccount storage a = LibRhAccounts.s().accounts[id];
        if (a.kind != RH_KIND_WALLET) revert RhRelayAlwaysOn(id);
        if (on) a.flags &= ~RH_FLAG_NO_RELAY;
        else a.flags |= RH_FLAG_NO_RELAY;
        emit RhRelayOptIn(id, on);
    }

    /// @notice Operator only: calls this diamond with `call` as account
    ///         `account`. Only selectors the owner marked relayable; no
    ///         value; no nesting; never for a wallet account that turned the
    ///         relay off. A revert in the call is passed on as it is.
    /// @return result what the call returned
    function rhRelay(uint256 account, bytes calldata call)
        external
        nonReentrant(RELAY)
        whenNotPaused(RELAY)
        returns (bytes memory result)
    {
        LibRhAccounts.requireOperator();
        if (LibRhAccounts.relayed() != 0) revert RhRelayNested();
        LibRhAccounts.requireExists(account);
        if (LibRhAccounts.s().accounts[account].flags & RH_FLAG_NO_RELAY != 0) revert RhRelayOptedOut(account);
        bytes4 selector = call.length >= 4 ? bytes4(call[:4]) : bytes4(0);
        if (!LibRhAccounts.s().relayable[selector]) revert RhNotRelayable(selector);
        LibRhAccounts.setRelayed(account);
        bool ok;
        (ok, result) = address(this).call(call);
        LibRhAccounts.setRelayed(0);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(result, 0x20), mload(result))
            }
        }
        emit IRhAccountEvents.RhRelayed(account, msg.sender, selector);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev signupRefusal's order: need_invite, need_tos, code_spent, need_age.
    function _gate(uint32 flags, bytes calldata invite) private view returns (address code) {
        if (flags & ~(RH_FLAG_ADULT | RH_FLAG_TERMS) != 0) revert RhBadFlags(flags);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        if (invite.length != 0) {
            code = LibRhAccounts.recover(LibRhAccounts.inviteDigest(msg.sender), invite);
            if (code == address(0) || !st.codes[code].exists) revert RhNeedInvite();
        } else if (st.inviteGate) {
            revert RhNeedInvite();
        }
        if (st.termsGate && flags & RH_FLAG_TERMS == 0) revert RhNeedTerms(st.termsVersion);
        if (code != address(0) && st.codes[code].usedBy != 0) revert RhCodeSpent(code);
        if (flags & RH_FLAG_ADULT == 0) revert RhNeedAge();
    }

    function _requireHandleFree(bytes32 key, string calldata handle) private view {
        if (key != 0 && LibRhAccounts.accountOfHandle(key) != 0) revert RhHandleTaken(handle);
    }

    /// @dev What every door does once the account exists (claimInvite and the handle).
    function _open(uint256 id, uint32 flags, address code, bytes32 display, bytes32 key) private {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        LibRhAccounts.Member storage m = st.member[id];
        if (code != address(0)) {
            flags |= RH_FLAG_INVITED;
            LibRhAccounts.Code storage c = st.codes[code];
            c.usedBy = uint64(id);
            c.usedAt = uint64(block.timestamp);
            m.inviteCode = code;
            m.invitedBy = c.owner;
            m.adminInvite = c.admin;
            emit RhInviteRedeemed(code, id, c.owner, c.admin);
        }
        st.accounts[id].flags = flags;
        if (flags & RH_FLAG_TERMS != 0) {
            m.termsVersion = st.termsVersion;
            emit RhTermsAccepted(id, st.termsVersion);
        }
        if (key != 0) {
            st.accounts[id].handle = key;
            st.accountOfHandle[key] = id;
            st.displayHandle[id] = display;
            emit RhHandleSet(id, key, display);
        }
    }
}
