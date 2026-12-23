// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice One SendRH account: a Send ID, its wallets and its standing.
struct RhAccount {
    uint64 createdAt;
    uint8 kind; // RH_KIND_WALLET or RH_KIND_VOUCHED
    uint8 walletCount;
    uint8 strikes;
    uint32 flags; // RH_FLAG_* bits
    uint64 readOnlyUntil; // a read-only sanction ends then (RH_PERMANENT: never); 0 = none
    bytes32 handle; // lower-case username, 0 = none yet
    address primary; // the first wallet (0 for an email account that has none yet)
}

// An account that signed up with a wallet (self-sovereign).
uint8 constant RH_KIND_WALLET = 1;
// An account the operator vouched for (email + password, checked by the game server).
uint8 constant RH_KIND_VOUCHED = 2;

// The account confirmed it is 18 or older (the site's age gate).
uint32 constant RH_FLAG_ADULT = 1;
// The account accepted the terms (the site's invite gate).
uint32 constant RH_FLAG_TERMS = 2;
// The account came in through an invite or admin code (the site's beta gate).
uint32 constant RH_FLAG_INVITED = 4;
// A wallet account turned the relay off (`rhSetRelayOptIn(false)`): the game server may not act for it.
// Wallet accounts are opted in from `rhJoin`; an email account is always opted in (the server is its way in).
uint32 constant RH_FLAG_NO_RELAY = 8;

// The site's "permanent" sentinel, year 3000 (PERM_UNTIL).
uint64 constant RH_PERMANENT = 32_503_680_000;
// At most five wallets per account (MAX_LINKED_WALLETS).
uint256 constant RH_MAX_WALLETS = 5;

/// @notice The caller is not a wallet of any SendRH account (and is not relaying for one).
error RhNoAccount(address caller);
/// @notice The account is under a read-only sanction until `until`.
error RhReadOnly(uint256 account, uint64 until);
/// @notice Only an operator the owner named may do this.
error RhNotOperator(address caller);
/// @notice Only a moderator the owner named may do this.
error RhNotModerator(address caller);
/// @notice No account has that Send ID.
error RhUnknownAccount(uint256 account);
/// @notice That wallet already belongs to an account.
error RhWalletTaken(address wallet, uint256 account);
/// @notice An account holds at most five wallets.
error RhTooManyWallets(uint256 account);

/// @notice Events shared by every SendRH module that touches accounts.
interface IRhAccountEvents {
    event RhAccountCreated(uint256 indexed account, uint8 kind, address indexed wallet, address indexed by);
    event RhWalletLinked(uint256 indexed account, address indexed wallet);
    event RhWalletUnlinked(uint256 indexed account, address indexed wallet);
    event RhOperatorSet(address indexed operator, bool allowed);
    event RhModeratorSet(address indexed moderator, bool allowed);
    event RhRelayableSet(bytes4 indexed selector, bool allowed);
    event RhRelayed(uint256 indexed account, address indexed operator, bytes4 indexed selector);
    /// @notice The account's primary wallet changed (the old one was unlinked, or the primary chose another).
    event RhPrimarySet(uint256 indexed account, address indexed wallet);
}

/**
 * @title LibRhAccounts
 * @notice SendRH's accounts: who is acting, in which account, and whether it
 *         may act. Every SendRH module asks `actor()` instead of reading
 *         `msg.sender`, so an action is the account's, whichever of its
 *         wallets sent it, or the game server relayed it for the account.
 * @dev    The relay: an operator calls `rhRelay(account, call)`, which notes
 *         the account for one self-call of the diamond and clears it after
 *         (set and cleared in the same transaction, so the slot costs little
 *         and is empty between transactions). Inside that self-call `msg.sender`
 *         is the diamond itself, and `actor()` reads the account from the
 *         slot. Only selectors the owner marked relayable may be relayed, and
 *         none of them moves SEND or ETH: money is always signed by the
 *         player's own wallet, and functions that move it (or change which
 *         wallets an account has) resolve the account with `walletActor()`,
 *         which never answers for a relay or any other self-call. Outside a
 *         relay the slot is empty, so a self-call from another module never
 *         acts for anyone.
 *
 *         Shared helpers for every SendRH module: the account lookups, the
 *         SEND an account holds (`sendOf`), fixed-window rate limits
 *         (`rateLimit`), and the module's EIP-712 domain (`hashTypedData`,
 *         `isValidSignature`) so no module needs a second one.
 */
library LibRhAccounts {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.accounts")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x213d72421f385ff5a10b19c542e372ae15c0360b1539374b1fa16ab0f5bf8b00;

    bytes32 internal constant MODULE = "sendrh.accounts";
    /// @dev The relay's own reentrancy lock and pause key, apart from the
    ///      module's, so a relayed rhAccounts function can take the module lock.
    bytes32 internal constant RELAY = "sendrh.relay";

    /// @dev `rhRelay(uint256,bytes)`: never relayable (no nesting).
    bytes4 internal constant RELAY_SELECTOR = 0x08785bd7;

    // The diamond-only hooks: functions that trust `msg.sender == address(this)` (another module's self-call).
    // Inside a relay `msg.sender` is the diamond, so marking one relayable would hand the operator the module's
    // own authority. `setRelayable` refuses them (RhAccountsRelay tests pin each to the facet serving it).
    bytes4 internal constant FLAG_ACCOUNT_SELECTOR = bytes4(keccak256("rhFlagAccount(uint256,bytes32)"));
    bytes4 internal constant MODULE_POST_SELECTOR = bytes4(keccak256("rhSocialModulePost(uint256,uint8,uint256,uint256,bytes32,uint256)"));
    bytes4 internal constant SPACE_ON_WALL_SELECTOR = bytes4(keccak256("rhSpaceOnWall(uint256,uint8,uint256,uint256,uint256,uint256)"));
    bytes4 internal constant COMMUNITY_ON_CALL_SELECTOR = bytes4(keccak256("rhCommunityOnCall(address,uint256,uint256)"));
    bytes4 internal constant SPACE_CREDIT_SELECTOR = bytes4(keccak256("rhSpaceCredit(uint256,uint8,uint256,uint256,bytes32)"));
    bytes4 internal constant SQUAD_CREDIT_SELECTOR = bytes4(keccak256("rhSquadCredit(uint256,uint256,uint256,bytes32)"));
    // Season Hall's credit of season XP (contracts/seasons/SeasonsFacet.sol), which LibRhPoints.award self-calls.
    bytes4 internal constant SEASON_CREDIT_SELECTOR = bytes4(keccak256("seasonCredit(uint256,uint256)"));
    // rhPoints' door for the game's modules: relayed, it would let the operator name any account's wallet.
    bytes4 internal constant AWARD_GAME_SELECTOR = bytes4(keccak256("rhAwardGame(address,bytes32,uint256,bytes32)"));
    // The Sendlings group's hooks (contracts/sendlings/interfaces/ISendlings.sol, "Diamond only, never relayable"):
    // the sendling module's XP, renter and Fuel doors, the wardrobe's mint and release, the Rally's outfit and
    // Send-off drops, and the prize draw's tickets for play. Each also refuses every call while its selector is
    // marked (a relayed call's sender is the diamond too); refusing the mark here keeps the relay from ever reaching
    // one, and the owner from stopping the diamond's own self-calls by a mistaken mark.
    bytes4 internal constant SENDLING_GRANT_XP_SELECTOR = bytes4(keccak256("sendlingGrantXp(uint256,uint256,bytes32)"));
    bytes4 internal constant SENDLING_SET_RENTER_SELECTOR = bytes4(keccak256("sendlingSetRenter(uint256,uint256,uint64)"));
    bytes4 internal constant SENDLING_FUEL_CREDIT_SELECTOR = bytes4(keccak256("sendlingFuelCredit(uint256,uint256)"));
    bytes4 internal constant SENDLING_FUEL_CREDIT_EARNED_SELECTOR = bytes4(keccak256("sendlingFuelCreditEarned(uint256,uint256,uint256)"));
    bytes4 internal constant SENDLING_FUEL_PAY_SELECTOR = bytes4(keccak256("sendlingFuelPay(uint256,address,uint256)"));
    bytes4 internal constant WARDROBE_MINT_FOR_SELECTOR = bytes4(keccak256("wardrobeMintFor(address,uint256,uint256)"));
    bytes4 internal constant WARDROBE_RELEASE_ALL_SELECTOR = bytes4(keccak256("wardrobeReleaseAll(uint256,address)"));
    bytes4 internal constant RALLY_OUTFIT_CHANGED_SELECTOR = bytes4(keccak256("rallyOutfitChanged(uint256)"));
    bytes4 internal constant RALLY_SENT_OFF_SELECTOR = bytes4(keccak256("rallySentOff(uint256)"));
    bytes4 internal constant PRIZE_DRAW_EARN_SELECTOR = bytes4(keccak256("prizeDrawEarn(uint256,uint256,bytes32)"));
    // The name clear (RhAccountsAdminFacet.rhAdminClearHandles): not a hook, but a role read from the caller's own
    // address (a moderator, the owner, the operator). Inside a relay that address is the diamond, which holds none of
    // them, so a relayed clear always reverts; refusing the mark keeps it that way on purpose, not by accident.
    bytes4 internal constant ADMIN_CLEAR_HANDLES_SELECTOR = bytes4(keccak256("rhAdminClearHandles(uint256[],bytes32[])"));

    // EIP-712: the domain is {name "SendRH", version "1", chainId, the diamond}.
    bytes32 internal constant LINK_TYPEHASH = keccak256("RhLink(uint256 account,address wallet,uint256 nonce,uint256 deadline)");
    bytes32 internal constant INVITE_TYPEHASH = keccak256("RhInvite(address redeemer)");

    /// @dev secp256k1n / 2: a signature with a larger `s` is the malleable twin.
    uint256 private constant HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    /// @dev A founding wallet was linked within this long of the account's creation (walletTooNew).
    uint256 internal constant FOUNDING_WINDOW = 60;
    /// @dev Any other wallet vouches for security changes once it has been linked this long.
    uint256 internal constant VOUCH_AGE = 1 days;

    // ------------------------------------------------------------------
    // the module's own records (rhAccounts writes them; others may read)
    // ------------------------------------------------------------------

    /// @notice The read-only ladder, the buy-out and probation (the site's restrict_* and redeem_* columns).
    struct Standing {
        uint8 level; // 1 (24 h, or a moderator's days), 2 (a week), 3 (permanent); 0 after a moderator's lift
        uint8 mult; // the buy-out multiplier: 2 for a sybil ring, else 1 (0 reads as 1)
        uint64 flaggedAt; // the last strike
        uint64 dur; // the sanction's length in seconds (redeem_dur; 0 for a strike-made permanent)
        uint64 holdUntil; // probation ends (redeem_hold_until; 0 = none)
        bytes32 reason; // hash of the reason's words (decision 1), or a fixed tag
        uint256 floor; // SEND to keep through probation (redeem_floor)
    }

    /// @notice How the account came in, and its ticket.
    struct Member {
        uint64 invitedBy; // the account whose code let this one in (0: none, or one of the owner's codes)
        uint64 ticketSharedAt; // the first time the ticket was shared (ticket_shared_at)
        bool ticketShared; // ticket_public
        bool adminInvite; // came in on one of the owner's admin codes
        address inviteCode; // the code key it came in with (0: none)
        bytes32 termsVersion; // the terms it accepted (tos_version)
    }

    /// @notice The profile's words and pictures, as content hashes `keccak256(salt ‖ text)` (decision 1).
    struct Profile {
        bytes32 avatar; // the avatar emoji (≤ 8 UTF-16 units on the site)
        bytes32 bio; // ≤ 200 characters
        bytes32 twitter; // an X handle, /^[A-Za-z0-9_.]{1,30}$/
        bytes32 instagram; // an Instagram handle, same rule
        bytes32 avatarImg; // the picture's URI
        bytes32 headerImg; // the banner's URI
        bytes32 bgImg; // the wall background's URI
    }

    /// @notice Wall Style colours, plain: 0 = none, else RH_COLOUR_SET | 0xRRGGBB.
    struct WallStyle {
        uint32 accent;
        uint32 wallBg;
    }

    /// @notice An invite code, stored as the address of the key derived from it.
    struct Code {
        uint64 owner; // the member it was given to (0 for the owner's admin codes)
        uint64 usedBy; // the account it let in (0 = unused)
        uint64 usedAt;
        uint64 createdAt;
        bool admin;
        bool exists;
    }

    /// @notice An account's offer to link a wallet, which the wallet accepts by sending `rhLinkAccept`.
    struct Offer {
        uint64 account;
        uint64 expiresAt;
    }

    /// @custom:storage-location erc7201:send.sendrh.accounts
    struct Storage {
        uint256 lastId; // Send IDs are 1, 2, 3, … in order of joining
        mapping(uint256 => RhAccount) accounts;
        mapping(address => uint256) accountOf; // wallet => Send ID
        mapping(uint256 => address[]) wallets;
        mapping(bytes32 => uint256) accountOfHandle;
        mapping(address => bool) operator;
        mapping(address => bool) moderator;
        mapping(bytes4 => bool) relayable;
        mapping(address => uint256) nonces; // EIP-712 consents (wallet links vouched by the operator)
        uint256 relayActor; // the account a relay acts for, only while rhRelay runs
        bool initialized;
        // ---- appended by the rhAccounts module ----
        mapping(uint256 => bytes32) displayHandle; // the handle with its capitals
        mapping(address => uint64) linkedAt; // when each wallet joined its account
        mapping(uint256 => Standing) standing;
        mapping(uint256 => Member) member;
        mapping(uint256 => Profile) profile;
        mapping(uint256 => WallStyle) wallStyle;
        mapping(address => Code) codes; // code key => record
        mapping(uint256 => address[]) inviteCodes; // an account's own codes (≤ 10)
        address[] adminCodes; // the owner's codes (≤ 1,000)
        mapping(address => Offer) offers; // wallet => the offer standing for it
        mapping(uint256 => mapping(bytes32 => mapping(uint256 => uint256))) rate; // account => key => window => uses
        bool inviteGate; // joining needs an invite code (the site's beta gate; on by default)
        bool termsGate; // joining needs the terms accepted (TOS_GATE; off by default)
        bytes32 termsVersion; // TOS_VERSION
        uint256 buyOutPerDay; // SEND per day of a timed sanction (REDEEM_RATE_USD, restated)
        uint256 buyOutPermanent; // SEND to buy out a permanent one (PERM_REDEEM_USD, restated)
        address connectToken; // the second token a linked wallet may hold for connect_wallet ($GWC on mainnet; 0 = none)
    }

    /// @notice A function that acts with a wallet's own authority was reached through a relay or a self-call.
    error RhWalletOnly();
    /// @notice address(0) and the diamond itself can never be an account's wallet (or an operator).
    error RhBadWallet(address wallet);
    /// @notice The selector is not one the diamond serves, or is the relay itself.
    error RhBadRelayable(bytes4 selector);
    /// @notice Too many of these in one window: try again at `retryAt`.
    error RhRateLimited(uint256 account, bytes32 key, uint256 retryAt);
    /// @notice A wallet's $SEND balance could not be read (never read as 0).
    error RhSendUnreadable(address wallet);

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // who is acting
    // ------------------------------------------------------------------

    /// @notice The account doing this: the relayed one inside a relay, else the sender's.
    function actor() internal view returns (uint256 id) {
        if (msg.sender == address(this)) {
            id = relayed();
            if (id != 0) return id;
        }
        id = s().accountOf[msg.sender];
        if (id == 0) revert RhNoAccount(msg.sender);
    }

    /// @notice `actor()`, refused while the account is under a read-only sanction.
    function activeActor() internal view returns (uint256 id) {
        id = actor();
        requireActive(id);
    }

    /// @notice The account of the wallet that sent this call, never a relay
    ///         or another self-call: for anything that moves SEND or ETH, or
    ///         changes which wallets an account has.
    function walletActor() internal view returns (uint256 id) {
        if (msg.sender == address(this)) revert RhWalletOnly();
        id = s().accountOf[msg.sender];
        if (id == 0) revert RhNoAccount(msg.sender);
    }

    /// @notice The account a relay is acting for right now (0 outside a relay).
    function relayed() internal view returns (uint256) {
        return s().relayActor;
    }

    function setRelayed(uint256 id) internal {
        s().relayActor = id;
    }

    // ------------------------------------------------------------------
    // standing
    // ------------------------------------------------------------------

    function exists(uint256 id) internal view returns (bool) {
        return id != 0 && id <= s().lastId;
    }

    function requireExists(uint256 id) internal view {
        if (!exists(id)) revert RhUnknownAccount(id);
    }

    /// @notice Refuses an account under a read-only sanction.
    function requireActive(uint256 id) internal view {
        uint64 until = s().accounts[id].readOnlyUntil;
        if (until > block.timestamp) revert RhReadOnly(id, until);
    }

    /// @notice Is the account under a read-only sanction right now?
    function isReadOnly(uint256 id) internal view returns (bool) {
        return s().accounts[id].readOnlyUntil > block.timestamp;
    }

    function isOperator(address who) internal view returns (bool) {
        return s().operator[who];
    }

    function isModerator(address who) internal view returns (bool) {
        return s().moderator[who];
    }

    /// @notice A protected account: one of its wallets is the owner's or a moderator's ("not on an admin",
    ///         server.js:16677). Moderators and the modules' automatic flags never sanction it.
    function isProtected(uint256 id) internal view returns (bool) {
        address[] storage list = s().wallets[id];
        address owner = LibDiamond.contractOwner();
        Storage storage st = s();
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == owner || st.moderator[list[i]]) return true;
        }
        return false;
    }

    function requireOperator() internal view {
        if (!s().operator[msg.sender]) revert RhNotOperator(msg.sender);
    }

    function requireModerator() internal view {
        if (!s().moderator[msg.sender]) revert RhNotModerator(msg.sender);
    }

    // ------------------------------------------------------------------
    // accounts and wallets
    // ------------------------------------------------------------------

    /// @notice Opens the next Send ID. `wallet` may be 0 for a vouched account without one yet.
    function create(uint8 kind, address wallet) internal returns (uint256 id) {
        Storage storage st = s();
        id = ++st.lastId;
        RhAccount storage a = st.accounts[id];
        a.createdAt = uint64(block.timestamp);
        a.kind = kind;
        if (wallet != address(0)) linkWallet(id, wallet);
        emit IRhAccountEvents.RhAccountCreated(id, kind, wallet, msg.sender);
    }

    function linkWallet(uint256 id, address wallet) internal {
        if (wallet == address(0) || wallet == address(this)) revert RhBadWallet(wallet);
        Storage storage st = s();
        uint256 owner = st.accountOf[wallet];
        if (owner != 0) revert RhWalletTaken(wallet, owner);
        RhAccount storage a = st.accounts[id];
        if (a.walletCount >= RH_MAX_WALLETS) revert RhTooManyWallets(id);
        st.accountOf[wallet] = id;
        st.wallets[id].push(wallet);
        st.linkedAt[wallet] = uint64(block.timestamp);
        a.walletCount++;
        if (a.primary == address(0)) a.primary = wallet;
        emit IRhAccountEvents.RhWalletLinked(id, wallet);
    }

    /// @notice Removes a wallet from its account, keeping the others in the
    ///         order they were linked. If it was the primary, the oldest
    ///         remaining wallet becomes primary (0 if none is left). The
    ///         caller has already checked that it may.
    function unlinkWallet(uint256 id, address wallet) internal {
        Storage storage st = s();
        address[] storage list = st.wallets[id];
        uint256 n = list.length;
        uint256 i;
        while (i < n && list[i] != wallet) ++i;
        if (i == n) return;
        for (; i + 1 < n; ++i) list[i] = list[i + 1];
        list.pop();
        delete st.accountOf[wallet];
        delete st.linkedAt[wallet];
        RhAccount storage a = st.accounts[id];
        a.walletCount--;
        emit IRhAccountEvents.RhWalletUnlinked(id, wallet);
        if (a.primary == wallet) {
            address next = list.length == 0 ? address(0) : list[0];
            a.primary = next;
            emit IRhAccountEvents.RhPrimarySet(id, next);
        }
    }

    /// @notice The wallets of an account (at most five).
    function walletsOf(uint256 id) internal view returns (address[] storage) {
        return s().wallets[id];
    }

    /// @notice The account a wallet belongs to (0 = none).
    function accountOf(address wallet) internal view returns (uint256) {
        return s().accountOf[wallet];
    }

    /// @notice The account holding a handle, by its lower-case key (0 = none).
    function accountOfHandle(bytes32 key) internal view returns (uint256) {
        return s().accountOfHandle[key];
    }

    /// @notice May `wallet` authorise a security change of account `id`?
    ///         Its founding wallet always may; any other once it has been
    ///         linked for a day (walletTooNew, JustSendIt server.js:14106-14114).
    function canVouch(uint256 id, address wallet) internal view returns (bool) {
        Storage storage st = s();
        uint256 at = st.linkedAt[wallet];
        if (st.accountOf[wallet] != id || at == 0) return false;
        return at <= uint256(st.accounts[id].createdAt) + FOUNDING_WINDOW || block.timestamp >= at + VOUCH_AGE;
    }

    // ------------------------------------------------------------------
    // relaying
    // ------------------------------------------------------------------

    /// @notice Is `selector` one of the diamond-only hooks (or the relay itself, or the role-gated name clear)?
    function diamondOnly(bytes4 selector) internal pure returns (bool) {
        return selector == RELAY_SELECTOR || selector == FLAG_ACCOUNT_SELECTOR || selector == MODULE_POST_SELECTOR
            || selector == SPACE_ON_WALL_SELECTOR || selector == COMMUNITY_ON_CALL_SELECTOR
            || selector == SPACE_CREDIT_SELECTOR || selector == SQUAD_CREDIT_SELECTOR || selector == SEASON_CREDIT_SELECTOR
            || selector == AWARD_GAME_SELECTOR || selector == ADMIN_CLEAR_HANDLES_SELECTOR || sendlingsHook(selector);
    }

    /// @notice Is `selector` one of the Sendlings group's diamond-only hooks (ISendlings.sol)?
    function sendlingsHook(bytes4 selector) internal pure returns (bool) {
        return selector == SENDLING_GRANT_XP_SELECTOR || selector == SENDLING_SET_RENTER_SELECTOR
            || selector == SENDLING_FUEL_CREDIT_SELECTOR || selector == SENDLING_FUEL_CREDIT_EARNED_SELECTOR
            || selector == SENDLING_FUEL_PAY_SELECTOR || selector == WARDROBE_MINT_FOR_SELECTOR
            || selector == WARDROBE_RELEASE_ALL_SELECTOR || selector == RALLY_OUTFIT_CHANGED_SELECTOR
            || selector == RALLY_SENT_OFF_SELECTOR || selector == PRIZE_DRAW_EARN_SELECTOR;
    }

    /// @notice Marks `selector` relayable or not. Each SendRH module's
    ///         initialiser marks its own relay-safe selectors (functions that
    ///         resolve the account through `actor()`, move no SEND or ETH and
    ///         change no wallet). A selector must already be served by the
    ///         diamond. The relay itself and the diamond-only hooks (which trust
    ///         `msg.sender == address(this)`) never are relayable.
    function setRelayable(bytes4 selector, bool allowed) internal {
        if (selector == RELAY_SELECTOR) revert RhBadRelayable(selector);
        if (allowed && diamondOnly(selector)) revert RhBadRelayable(selector);
        if (allowed && LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress == address(0)) {
            revert RhBadRelayable(selector);
        }
        s().relayable[selector] = allowed;
        emit IRhAccountEvents.RhRelayableSet(selector, allowed);
    }

    // ------------------------------------------------------------------
    // rate limits
    // ------------------------------------------------------------------

    /// @notice One use of `key` by `account`, at most `max` per fixed window
    ///         of `window` seconds (the site's rolling windows, as fixed
    ///         buckets: up to twice `max` can land across a window's edge).
    function rateLimit(uint256 account, bytes32 key, uint256 max, uint256 window) internal {
        spendRate(account, key, max, window, 1);
    }

    /// @notice `rateLimit` for `uses` uses at once.
    function spendRate(uint256 account, bytes32 key, uint256 max, uint256 window, uint256 uses) internal {
        uint256 bucket = block.timestamp / window;
        mapping(uint256 => uint256) storage r = s().rate[account][key];
        uint256 used = r[bucket] + uses;
        if (used > max) revert RhRateLimited(account, key, (bucket + 1) * window);
        r[bucket] = used;
    }

    // ------------------------------------------------------------------
    // the SEND an account holds
    // ------------------------------------------------------------------

    /// @notice A wallet's $SEND: its ledger SEND in the diamond plus the real
    ///         $SEND ERC-20 in the wallet. `ok` is false when the token's
    ///         balance could not be read (then `amount` is only the ledger's).
    function sendHeldBy(address wallet) internal view returns (bool ok, uint256 amount) {
        amount = LibLedger.balanceOf(wallet, LibLedger.SEND);
        address token = LibLedger.s().sendToken;
        if (token == address(0)) return (true, amount);
        (bool success, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, wallet));
        if (!success || ret.length < 32) return (false, amount);
        return (true, amount + abi.decode(ret, (uint256)));
    }

    /// @notice The $SEND an account holds across its wallets (ledger SEND
    ///         plus the ERC-20), as the site sums them (holdsToken). Reverts
    ///         if a balance cannot be read: an unread balance is never 0.
    function sendOf(uint256 id) internal view returns (uint256 total) {
        address[] storage list = s().wallets[id];
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            (bool ok, uint256 amount) = sendHeldBy(list[i]);
            if (!ok) revert RhSendUnreadable(list[i]);
            total += amount;
        }
    }

    // ------------------------------------------------------------------
    // EIP-712 and signatures
    // ------------------------------------------------------------------

    /// @notice The SendRH typed-data domain: name "SendRH", version "1", this chain, the diamond.
    function domainSeparator() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("SendRH"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
    }

    /// @notice The EIP-712 digest of a struct hash under the SendRH domain.
    function hashTypedData(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    /// @notice The address that signed `digest` with a 65-byte (r, s, v)
    ///         signature, or 0 if it is malformed or malleable.
    function recover(bytes32 digest, bytes memory sig) internal pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r;
        bytes32 sv;
        uint8 v;
        assembly ("memory-safe") {
            r := mload(add(sig, 0x20))
            sv := mload(add(sig, 0x40))
            v := byte(0, mload(add(sig, 0x60)))
        }
        if (uint256(sv) > HALF_N || (v != 27 && v != 28)) return address(0);
        return ecrecover(digest, v, r, sv);
    }

    /// @notice Did `signer` sign `digest`? An EOA (or an EIP-7702 account)
    ///         by its key, or a contract wallet by ERC-1271 `isValidSignature`
    ///         (a static call, so it can change nothing).
    function isValidSignature(address signer, bytes32 digest, bytes memory sig) internal view returns (bool) {
        if (signer == address(0)) return false;
        if (recover(digest, sig) == signer) return true;
        if (signer.code.length == 0) return false;
        (bool ok, bytes memory ret) = signer.staticcall(abi.encodeWithSelector(0x1626ba7e, digest, sig));
        return ok && ret.length >= 32 && abi.decode(ret, (bytes32)) == bytes32(bytes4(0x1626ba7e));
    }

    /// @notice The digest a wallet signs to join account `account` (0: a new
    ///         account the operator opens for it), with its current nonce.
    function linkDigest(uint256 account, address wallet, uint256 nonce, uint256 deadline) internal view returns (bytes32) {
        return hashTypedData(keccak256(abi.encode(LINK_TYPEHASH, account, wallet, nonce, deadline)));
    }

    /// @notice The digest an invite code's key signs for `redeemer`.
    function inviteDigest(address redeemer) internal view returns (bytes32) {
        return hashTypedData(keccak256(abi.encode(INVITE_TYPEHASH, redeemer)));
    }
}
