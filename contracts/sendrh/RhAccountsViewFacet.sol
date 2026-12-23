// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibRhAccounts,
    RhAccount,
    RH_PERMANENT,
    RH_MAX_WALLETS,
    RH_KIND_WALLET,
    RH_FLAG_NO_RELAY
} from "./libraries/LibRhAccounts.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import "./RhAccountsTypes.sol";

/**
 * @title RhAccountsViewFacet
 * @notice Read side of SendRH accounts: an account by Send ID, by wallet or
 *         by handle; its wallets, standing, profile and ticket; invite codes;
 *         the handle check; roles; and the typed-data digests a wallet signs.
 */
contract RhAccountsViewFacet {
    /// @notice How many Send IDs exist (the newest one).
    function rhAccountCount() external view returns (uint256) {
        return LibRhAccounts.s().lastId;
    }

    /// @notice The account with Send ID `id`.
    function rhAccount(uint256 id) external view returns (RhAccountView memory v) {
        LibRhAccounts.requireExists(id);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        RhAccount storage a = st.accounts[id];
        LibRhAccounts.Member storage m = st.member[id];
        v.id = id;
        v.kind = a.kind;
        v.createdAt = a.createdAt;
        v.flags = a.flags;
        v.handle = LibRhAccountsRules.toString(st.displayHandle[id]);
        v.primary = a.primary;
        v.wallets = st.wallets[id];
        v.linkedAt = new uint64[](v.wallets.length);
        for (uint256 i; i < v.wallets.length; ++i) v.linkedAt[i] = st.linkedAt[v.wallets[i]];
        v.invitedBy = m.invitedBy;
        v.adminInvite = m.adminInvite;
        v.inviteCode = m.inviteCode;
        v.termsVersion = m.termsVersion;
        v.strikes = a.strikes;
        v.readOnlyUntil = a.readOnlyUntil;
        v.readOnly = a.readOnlyUntil > block.timestamp;
        v.relayOptIn = a.kind != RH_KIND_WALLET || a.flags & RH_FLAG_NO_RELAY == 0;
    }

    /// @notice The Send ID a wallet belongs to (0 = none).
    function rhAccountOf(address wallet) external view returns (uint256) {
        return LibRhAccounts.accountOf(wallet);
    }

    /// @notice The Send ID holding `handle`, in any capitals (0 = none or not a handle).
    function rhAccountByHandle(string calldata handle) external view returns (uint256) {
        (bool ok,, bytes32 key) = LibRhAccountsRules.tryHandle(handle);
        return ok && key != 0 ? LibRhAccounts.accountOfHandle(key) : 0;
    }

    /// @notice The site's username check: RH_HANDLE_AVAILABLE, _INVALID,
    ///         _RESERVED or _TAKEN, as `asAccount` would see it (its own
    ///         handle, in any capitals, is available to it).
    function rhHandleStatus(string calldata handle, uint256 asAccount) external view returns (uint8) {
        return LibRhAccountsRules.handleStatus(handle, asAccount);
    }

    /// @notice An account's wallets, in the order they were linked.
    function rhAccountWallets(uint256 id) external view returns (address[] memory) {
        return LibRhAccounts.walletsOf(id);
    }

    /// @notice May this wallet authorise its account's security changes yet?
    function rhCanVouch(address wallet) external view returns (bool) {
        return LibRhAccounts.canVouch(LibRhAccounts.accountOf(wallet), wallet);
    }

    /// @notice Is the account free to act (not read-only)?
    function rhIsActive(uint256 id) external view returns (bool) {
        return LibRhAccounts.exists(id) && !LibRhAccounts.isReadOnly(id);
    }

    /// @notice The account's sanction, buy-out and probation (restrictionOf + probationOf).
    function rhAccountStanding(uint256 id) external view returns (RhStandingView memory v) {
        LibRhAccounts.requireExists(id);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        RhAccount storage a = st.accounts[id];
        LibRhAccounts.Standing storage x = st.standing[id];
        v.until = a.readOnlyUntil;
        v.readOnly = a.readOnlyUntil > block.timestamp;
        v.permanent = v.readOnly && a.readOnlyUntil == RH_PERMANENT;
        // a lift clears the level; a probation broken after it brings the sanction back at level 0: it reads 1
        v.level = v.readOnly && x.level == 0 ? 1 : x.level;
        v.strikes = a.strikes;
        v.mult = x.mult > 1 ? x.mult : 1;
        v.reason = x.reason;
        v.flaggedAt = x.flaggedAt;
        v.buyOutCost = LibRhAccountsRules.buyOutCost(id);
        v.holdSeconds = LibRhAccountsRules.holdFor(id);
        v.holdUntil = x.holdUntil;
        v.probation = x.holdUntil > block.timestamp;
        v.floor = x.floor;
    }

    /// @notice The SEND the account holds across its wallets (ledger plus
    ///         ERC-20), the figure probation is judged on.
    function rhSendHeld(uint256 id) external view returns (uint256) {
        return LibRhAccounts.sendOf(id);
    }

    /// @notice The profile's content hashes and the Wall Style colours.
    function rhAccountProfile(uint256 id)
        external
        view
        returns (LibRhAccounts.Profile memory profile, LibRhAccounts.WallStyle memory style)
    {
        LibRhAccounts.requireExists(id);
        profile = LibRhAccounts.s().profile[id];
        style = LibRhAccounts.s().wallStyle[id];
    }

    /// @notice The ticket: Send ID, name, join date, inviter and the codes it hands out.
    function rhAccountTicket(uint256 id) external view returns (RhTicketView memory t) {
        LibRhAccounts.requireExists(id);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        LibRhAccounts.Member storage m = st.member[id];
        t.sendId = id;
        t.handle = LibRhAccountsRules.toString(st.displayHandle[id]);
        t.avatar = st.profile[id].avatar;
        t.avatarImg = st.profile[id].avatarImg;
        t.joinedAt = st.accounts[id].createdAt;
        t.invitedBy = m.invitedBy;
        if (m.invitedBy != 0) t.invitedByHandle = LibRhAccountsRules.toString(st.displayHandle[m.invitedBy]);
        t.adminInvite = m.adminInvite;
        t.shared = m.ticketShared;
        t.sharedAt = m.ticketSharedAt;
        address[] storage codes = st.inviteCodes[id];
        t.codes = new RhCodeView[](codes.length);
        for (uint256 i; i < codes.length; ++i) {
            t.codes[i] = _code(codes[i]);
            if (t.codes[i].usedBy == 0) t.codesLeft++;
        }
        t.codesTotal = codes.length;
        t.slotsLeft = RH_INVITE_GRANT - codes.length;
        t.termsVersion = m.termsVersion;
    }

    /// @notice One invite code by its key address.
    function rhInviteCode(address code) external view returns (RhCodeView memory) {
        return _code(code);
    }

    /// @notice The owner's admin codes, `limit` (at most 100) from `offset`.
    function rhAdminCodes(uint256 offset, uint256 limit) external view returns (RhCodeView[] memory list, uint256 total) {
        address[] storage codes = LibRhAccounts.s().adminCodes;
        total = codes.length;
        if (limit > RH_ADMIN_CODE_BATCH) limit = RH_ADMIN_CODE_BATCH;
        uint256 n = offset >= total ? 0 : total - offset;
        if (n > limit) n = limit;
        list = new RhCodeView[](n);
        for (uint256 i; i < n; ++i) list[i] = _code(codes[offset + i]);
    }

    /// @notice A standing link offer for `wallet` (account 0 = none).
    function rhLinkOfferOf(address wallet) external view returns (uint256 account, uint64 expiresAt) {
        LibRhAccounts.Offer memory o = LibRhAccounts.s().offers[wallet];
        return (o.account, o.expiresAt);
    }

    function rhIsOperator(address who) external view returns (bool) {
        return LibRhAccounts.isOperator(who);
    }

    function rhIsModerator(address who) external view returns (bool) {
        return LibRhAccounts.isModerator(who);
    }

    function rhIsRelayable(bytes4 selector) external view returns (bool) {
        return LibRhAccounts.s().relayable[selector];
    }

    /// @notice The wallet's next consent nonce.
    function rhConsentNonce(address wallet) external view returns (uint256) {
        return LibRhAccounts.s().nonces[wallet];
    }

    /// @notice The SendRH EIP-712 domain separator.
    function rhDomainSeparator() external view returns (bytes32) {
        return LibRhAccounts.domainSeparator();
    }

    /// @notice What `wallet` signs to join `account` (0: a new email account) with `nonce`.
    function rhLinkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) external view returns (bytes32) {
        return LibRhAccounts.linkDigest(account, wallet, nonce, deadline);
    }

    /// @notice What an invite code's key signs for `redeemer`.
    function rhInviteDigest(address redeemer) external view returns (bytes32) {
        return LibRhAccounts.inviteDigest(redeemer);
    }

    function rhAccountsConfig() external view returns (RhAccountsConfigView memory c) {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        c.accounts = st.lastId;
        c.inviteGate = st.inviteGate;
        c.termsGate = st.termsGate;
        c.termsVersion = st.termsVersion;
        c.buyOutPerDay = st.buyOutPerDay;
        c.buyOutPermanent = st.buyOutPermanent;
        c.permanentHold = RH_PERM_HOLD;
        c.inviteGrant = RH_INVITE_GRANT;
        c.adminCodes = st.adminCodes.length;
        c.adminCodeBatch = RH_ADMIN_CODE_BATCH;
        c.adminCodeMax = RH_ADMIN_CODE_MAX;
        c.maxWallets = RH_MAX_WALLETS;
        c.linkOfferTtl = RH_LINK_OFFER_TTL;
        c.domainSeparator = LibRhAccounts.domainSeparator();
        c.connectToken = st.connectToken;
    }

    function _code(address code) private view returns (RhCodeView memory v) {
        LibRhAccounts.Code storage c = LibRhAccounts.s().codes[code];
        v.code = code;
        v.owner = c.owner;
        v.admin = c.admin;
        v.exists = c.exists;
        v.createdAt = c.createdAt;
        v.usedBy = c.usedBy;
        v.usedAt = c.usedAt;
    }
}
