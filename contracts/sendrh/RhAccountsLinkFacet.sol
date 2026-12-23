// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {
    LibRhAccounts,
    RhAccount,
    IRhAccountEvents,
    RH_KIND_WALLET,
    RH_KIND_VOUCHED,
    RH_MAX_WALLETS,
    RhWalletTaken,
    RhTooManyWallets
} from "./libraries/LibRhAccounts.sol";
import {RH_CONNECT_WALLET} from "./libraries/LibRhPoints.sol";
import {LibRhAccountsRules} from "./RhAccountsRules.sol";
import "./RhAccountsTypes.sol";

/**
 * @title RhAccountsLinkFacet
 * @notice An account's wallets: up to five, each joining with its own
 *         consent and the account's (linkWalletTo, unlink, S:14121-14156,
 *         S:17011-17067).
 * @dev    Two ways to link, both needing both sides:
 *         - the new wallet signs EIP-712 `RhLink(account, wallet, nonce,
 *           deadline)` and the account sends `rhLinkWallet` with it; or
 *         - the account offers (`rhLinkOffer`, standing ten minutes) and the
 *           new wallet sends `rhLinkAccept(account)` itself (for a wallet
 *           that can't sign typed data).
 *         The account's side is one of its wallets that may vouch for a
 *         security change: its founding wallet, or one linked a day ago or
 *         more (walletTooNew, S:14106-14114). For an email account the
 *         operator stands in (`rhVouch*`): the game server has checked the
 *         password and two-factor, as the site's "confirm it's you" does.
 *
 *         Linking pays `connect_wallet` 150 once per wallet ever, only if the
 *         wallet holds $SEND (ledger or ERC-20) or any of the owner's second
 *         token (`rhSetConnectToken`, $GWC on mainnet), and the account is not
 *         read-only (S:14136-14142). Linked during probation, the wallet's
 *         $SEND is added to the floor (S:14146-14149).
 *
 *         Unlinking: never the last wallet of a wallet account (its only way
 *         in), never the primary wallet (the site's two-factor wallet: choose
 *         another first, with `rhSetPrimary` from the primary). The operator
 *         may unlink any wallet of an email account. Unlinking during
 *         probation settles it at once with what is left. Unlinking and
 *         choosing the primary work even while the module is paused.
 *
 *         None of this is relayable: every function here either is sent by a
 *         wallet (`walletActor`) or is the operator's own.
 */
contract RhAccountsLinkFacet is Guarded, IRhAccountsModuleEvents {
    bytes32 private constant MODULE = LibRhAccounts.MODULE;

    // ------------------------------------------------------------------
    // wallet accounts (sent by one of the account's wallets)
    // ------------------------------------------------------------------

    /// @notice Links `consent.wallet` to the sender's account with that wallet's signature.
    function rhLinkWallet(RhWalletConsent calldata consent) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 id = _vouchingActor();
        _requireLinkable(id, consent.wallet);
        LibRhAccountsRules.useConsent(id, consent);
        _linked(id, consent.wallet);
    }

    /// @notice Offers to link `wallet` to the sender's account; it accepts with `rhLinkAccept`.
    function rhLinkOffer(address wallet) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        _offer(_vouchingActor(), wallet);
    }

    /// @notice Sent by the offered wallet: joins `account` while the offer stands.
    function rhLinkAccept(uint256 account) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        if (msg.sender == address(this)) revert LibRhAccounts.RhWalletOnly();
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        LibRhAccounts.Offer memory o = st.offers[msg.sender];
        if (account == 0 || o.account != account) revert RhNoLinkOffer(msg.sender, account);
        if (block.timestamp > o.expiresAt) revert RhLinkOfferExpired(o.expiresAt);
        delete st.offers[msg.sender];
        _linked(account, msg.sender);
    }

    /// @notice Unlinks `wallet` from the sender's account.
    function rhUnlinkWallet(address wallet) external nonReentrant(MODULE) {
        _unlink(_vouchingActor(), wallet, false);
    }

    /// @notice Sent by the primary wallet: makes another of the account's wallets primary.
    function rhSetPrimary(address wallet) external nonReentrant(MODULE) {
        uint256 id = LibRhAccounts.walletActor();
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        RhAccount storage a = st.accounts[id];
        if (msg.sender != a.primary) revert RhNotPrimary(msg.sender);
        if (st.accountOf[wallet] != id) revert RhNotLinked(wallet, id);
        a.primary = wallet;
        emit IRhAccountEvents.RhPrimarySet(id, wallet);
    }

    /// @notice Voids every consent the sender has signed and not yet seen used.
    function rhCancelConsents() external {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        uint256 next = ++st.nonces[msg.sender];
        emit RhConsentsCancelled(msg.sender, next);
    }

    // ------------------------------------------------------------------
    // email accounts (the operator)
    // ------------------------------------------------------------------

    /// @notice Operator only: links a wallet to an email account with the wallet's signature.
    function rhVouchLink(uint256 account, RhWalletConsent calldata consent) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        _requireVouched(account);
        _requireLinkable(account, consent.wallet);
        LibRhAccountsRules.useConsent(account, consent);
        _linked(account, consent.wallet);
    }

    /// @notice Operator only: offers a wallet to an email account; it accepts with `rhLinkAccept`.
    function rhVouchOffer(uint256 account, address wallet) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        _requireVouched(account);
        _offer(account, wallet);
    }

    /// @notice Operator only: unlinks any wallet of an email account (the
    ///         password stays its way in); the oldest remaining wallet then
    ///         becomes primary.
    function rhVouchUnlink(uint256 account, address wallet) external nonReentrant(MODULE) {
        _requireVouched(account);
        _unlink(account, wallet, true);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev The sender's account, if the sender may vouch for it.
    function _vouchingActor() private view returns (uint256 id) {
        id = LibRhAccounts.walletActor();
        if (!LibRhAccounts.canVouch(id, msg.sender)) {
            revert RhWalletTooNew(msg.sender, uint256(LibRhAccounts.s().linkedAt[msg.sender]) + LibRhAccounts.VOUCH_AGE);
        }
    }

    function _requireVouched(uint256 account) private view {
        LibRhAccounts.requireOperator();
        LibRhAccounts.requireExists(account);
        if (LibRhAccounts.s().accounts[account].kind != RH_KIND_VOUCHED) revert RhNotVouched(account);
    }

    function _requireLinkable(uint256 id, address wallet) private view {
        if (wallet == address(0) || wallet == address(this)) revert LibRhAccounts.RhBadWallet(wallet);
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        uint256 owner = st.accountOf[wallet];
        if (owner != 0) revert RhWalletTaken(wallet, owner);
        if (st.accounts[id].walletCount >= RH_MAX_WALLETS) revert RhTooManyWallets(id);
    }

    function _offer(uint256 id, address wallet) private {
        _requireLinkable(id, wallet);
        uint64 expiresAt = uint64(block.timestamp + RH_LINK_OFFER_TTL);
        LibRhAccounts.s().offers[wallet] = LibRhAccounts.Offer({account: uint64(id), expiresAt: expiresAt});
        emit RhLinkOffered(id, wallet, expiresAt);
    }

    /// @dev The link and what follows it on the site.
    function _linked(uint256 id, address wallet) private {
        LibRhAccounts.linkWallet(id, wallet);
        (bool read, uint256 held) = LibRhAccounts.sendHeldBy(wallet);
        if (!read) held = 0; // an unread balance pays nothing and adds nothing (the site's try/catch)
        if ((held != 0 || _holdsConnectToken(wallet)) && !LibRhAccounts.isReadOnly(id)) {
            LibRhAccountsRules.pay(id, RH_CONNECT_WALLET, RH_PTS_CONNECT_WALLET, LibRhAccountsRules.connectRef(wallet));
        }
        LibRhAccounts.Standing storage x = LibRhAccounts.s().standing[id];
        if (held != 0 && x.holdUntil != 0) {
            x.floor += held;
            emit RhProbationFloorRaised(id, wallet, held);
        }
    }

    /// @dev Does `wallet` hold any of the owner's second token ($GWC)? A gas-capped read; a failed one is no.
    function _holdsConnectToken(address wallet) private view returns (bool) {
        address token = LibRhAccounts.s().connectToken;
        if (token == address(0)) return false;
        (bool ok, bytes memory ret) = token.staticcall{gas: 60_000}(abi.encodeWithSelector(0x70a08231, wallet));
        return ok && ret.length >= 32 && abi.decode(ret, (uint256)) > 0;
    }

    function _unlink(uint256 id, address wallet, bool byOperator) private {
        LibRhAccounts.Storage storage st = LibRhAccounts.s();
        if (st.accountOf[wallet] != id) revert RhNotLinked(wallet, id);
        RhAccount storage a = st.accounts[id];
        if (a.kind == RH_KIND_WALLET && a.walletCount == 1) revert RhLastWallet(wallet);
        if (!byOperator && wallet == a.primary) revert RhPrimaryWallet(wallet);
        LibRhAccounts.unlinkWallet(id, wallet);
        LibRhAccountsRules.settleProbation(id, false);
    }
}
