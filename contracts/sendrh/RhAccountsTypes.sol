// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";

// ----------------------------------------------------------------------
// the site's numbers (JustSendIt server.js, cited per constant)
// ----------------------------------------------------------------------

// A handle is 3–24 characters of a–z A–Z 0–9 _ . - (USERNAME_RE, S:1872).
uint256 constant RH_HANDLE_MIN = 3;
uint256 constant RH_HANDLE_MAX = 24;
// Codes each member gets to hand out (INVITE_GRANT, S:14633).
uint256 constant RH_INVITE_GRANT = 10;
// The owner's codes: at most 100 a batch, 1,000 in all, 5 batches an hour (S:14634-14635, S:16531).
uint256 constant RH_ADMIN_CODE_BATCH = 100;
uint256 constant RH_ADMIN_CODE_MAX = 1_000;
uint256 constant RH_ADMIN_BATCHES_PER_HOUR = 5;
// A link offer stands as long as the site's link challenge (Expiration Time = +10 min, S:2145-2155).
uint256 constant RH_LINK_OFFER_TTL = 10 minutes;
// The ticket may be shared 30 times per 10 minutes (S:15889); pictures change 20 times an hour (S:17491).
uint256 constant RH_TICKET_SHARES = 30;
uint256 constant RH_TICKET_WINDOW = 10 minutes;
uint256 constant RH_PICTURES = 20;
uint256 constant RH_PICTURE_WINDOW = 1 hours;
// Points this area pays (PTS, S:2306).
uint256 constant RH_PTS_CONNECT_WALLET = 150;
uint256 constant RH_PTS_CUSTOMIZE = 30;
// The terms version on the site today (TOS_VERSION, S:14629).
bytes32 constant RH_TOS_VERSION = "2026-10-23";

// The read-only ladder (flagUser, S:14900-14916): 1st strike 24 h, 2nd a week, 3rd and later permanent.
uint64 constant RH_STRIKE1 = 1 days;
uint64 constant RH_STRIKE2 = 7 days;
// A moderator restricts for 1–365 days, or (0) permanently (S:16678).
uint256 constant RH_RESTRICT_MAX_DAYS = 365;
// A sybil ring pays double to buy its way back (SYBIL_REDEEM_MULT, S:14489).
uint8 constant RH_SYBIL_MULT = 2;
// A permanent buy-out is held 40 days (PERM_HOLD_MS = $1,000 / $25 a day, S:14488).
uint64 constant RH_PERM_HOLD = 40 days;
// Probation breaks below 98% of the floor (checkProbation, S:14926).
uint256 constant RH_FLOOR_BPS = 9_800;
/// @dev The buy-out prices are restated from the site's dollars at a reference
///      price: 13.2M SEND per ETH (the diamond README, 2026-10-24) and ETH at
///      $2,700, so 1 SEND ≈ $0.000205 and $1 ≈ 4,889 SEND. $25 a day
///      (REDEEM_RATE_USD) ≈ 122,000 SEND; $1,000 (PERM_REDEEM_USD) = 40 days of
///      it = 4,880,000 SEND. The owner sets both in SEND (`rhSetBuyOutPrice`);
///      no price is read on-chain (decision 2).
uint256 constant RH_BUYOUT_PER_DAY = 122_000 ether;
uint256 constant RH_BUYOUT_PERMANENT = 4_880_000 ether;
// No buy-out price is above the whole $SEND supply.
uint256 constant RH_BUYOUT_MAX = 10_000_000_000 ether;
// The reason recorded when probation breaks (the site's fixed sentence, S:14928-14935).
bytes32 constant RH_REASON_PROBATION = "probation-broken";

// A colour: RH_COLOUR_SET | 0xRRGGBB (0 = none).
uint32 constant RH_COLOUR_SET = 1 << 24;

// rhHandleStatus answers.
uint8 constant RH_HANDLE_AVAILABLE = 0;
uint8 constant RH_HANDLE_INVALID = 1;
uint8 constant RH_HANDLE_RESERVED = 2;
uint8 constant RH_HANDLE_TAKEN = 3;

// At most this many Send IDs one name clear takes (rhAdminClearHandles: the game server's batch, a moderator's one).
uint256 constant RH_CLEAR_BATCH_MAX = 32;

// Why a module's automatic flag (rhFlagAccount) only asked for a moderator's review.
uint8 constant RH_REVIEW_RELAYED = 1; // it ran inside a relay: the operator acted, so nobody is struck
uint8 constant RH_REVIEW_PROTECTED = 2; // the owner's or a moderator's account

// rhProbationCheck answers.
uint8 constant RH_PROBATION_NONE = 0;
uint8 constant RH_PROBATION_HOLDING = 1;
uint8 constant RH_PROBATION_CLEARED = 2;
uint8 constant RH_PROBATION_BROKEN = 3;

/// @notice A wallet's EIP-712 consent to join an account: it signed
///         `RhLink(account, wallet, nonce, deadline)` with its current nonce.
struct RhWalletConsent {
    address wallet;
    uint256 deadline;
    bytes signature;
}

// ----------------------------------------------------------------------
// views
// ----------------------------------------------------------------------

struct RhAccountView {
    uint256 id; // the Send ID
    uint8 kind;
    uint64 createdAt;
    uint32 flags;
    string handle; // with its capitals; "" while the account has not picked one (auto-named)
    address primary;
    address[] wallets; // in the order they were linked
    uint64[] linkedAt;
    uint256 invitedBy; // 0: none, or one of the owner's codes (`adminInvite`)
    bool adminInvite;
    address inviteCode;
    bytes32 termsVersion;
    uint8 strikes;
    uint64 readOnlyUntil;
    bool readOnly;
    bool relayOptIn; // the game server may relay for it (an email account always; a wallet account until it opts out)
}

/// @notice The site's `restrictionOf` + `probationOf`, with the buy-out restated in SEND.
struct RhStandingView {
    bool readOnly;
    bool permanent;
    uint64 until;
    uint8 level;
    uint8 strikes;
    uint8 mult;
    bytes32 reason;
    uint64 flaggedAt;
    uint256 buyOutCost; // SEND to lift it now (meaningful while read-only)
    uint256 holdSeconds; // how long to hold afterwards
    bool probation;
    uint64 holdUntil;
    uint256 floor;
}

struct RhCodeView {
    address code; // the code's key address
    uint256 owner; // the member it was given to (0 for the owner's codes)
    bool admin;
    bool exists;
    uint64 createdAt;
    uint256 usedBy; // the account it let in (0 = unused)
    uint64 usedAt;
}

/// @notice The ticket (ticketFor, S:14727-14757): the Send ID, the name,
///         when it joined, who invited it and the codes it hands out.
struct RhTicketView {
    uint256 sendId;
    string handle;
    bytes32 avatar;
    bytes32 avatarImg;
    uint64 joinedAt;
    uint256 invitedBy;
    string invitedByHandle;
    bool adminInvite;
    bool shared; // the owner pressed Share (the game shows /t/<Send ID> only then)
    uint64 sharedAt;
    RhCodeView[] codes;
    uint256 codesLeft; // registered and unused
    uint256 codesTotal; // registered
    uint256 slotsLeft; // not registered yet, of the ten
    bytes32 termsVersion;
}

struct RhAccountsConfigView {
    uint256 accounts; // Send IDs issued
    bool inviteGate;
    bool termsGate;
    bytes32 termsVersion;
    uint256 buyOutPerDay;
    uint256 buyOutPermanent;
    uint256 permanentHold;
    uint256 inviteGrant;
    uint256 adminCodes;
    uint256 adminCodeBatch;
    uint256 adminCodeMax;
    uint256 maxWallets;
    uint256 linkOfferTtl;
    bytes32 domainSeparator;
    address connectToken; // the second token a linked wallet may hold for connect_wallet ($GWC on mainnet; 0 = none)
}

// ----------------------------------------------------------------------
// errors
// ----------------------------------------------------------------------

error RhAccountsAlreadyInitialized();
/// @notice Only the diamond itself (a module's self-call) may do this.
error RhOnlyDiamond(address caller);
/// @notice A handle is 3–24 characters of letters, digits, _ . and -.
error RhBadHandle(string handle);
/// @notice One of the site's own names, in any capitals, separators or lookalikes.
error RhHandleUnavailable(string handle);
/// @notice Another account holds that handle (in some capitals), or it is a tombstone name.
error RhHandleTaken(string handle);
/// @notice Only the age and terms flags may be given.
error RhBadFlags(uint32 flags);
/// @notice Joining needs an invite code (or the one given is not a code).
error RhNeedInvite();
/// @notice Joining needs the terms of `version` accepted.
error RhNeedTerms(bytes32 version);
/// @notice That code already let someone in.
error RhCodeSpent(address code);
/// @notice Joining needs the 18+ confirmation.
error RhNeedAge();
error RhBadCode(address code);
error RhCodeExists(address code);
/// @notice A member hands out at most ten codes.
error RhInviteQuota(uint256 account, uint256 left);
/// @notice The owner's codes come in batches of 1–100, 1,000 in all.
error RhAdminCodeBatch(uint256 size, uint256 room);
/// @notice The wallet's consent ran out at `deadline`.
error RhConsentExpired(uint256 deadline);
/// @notice The signature is not the wallet's consent (wrong signer, used nonce, other account).
error RhBadConsent(address wallet);
/// @notice A wallet linked less than a day ago (and not at the account's founding) can't authorise this yet.
error RhWalletTooNew(address wallet, uint256 vouchesAt);
error RhNotLinked(address wallet, uint256 account);
/// @notice The last wallet of a wallet account is its only way in.
error RhLastWallet(address wallet);
/// @notice The primary wallet goes only once another wallet is primary.
error RhPrimaryWallet(address wallet);
/// @notice Only the primary wallet may choose another primary.
error RhNotPrimary(address caller);
error RhNoLinkOffer(address wallet, uint256 account);
error RhLinkOfferExpired(uint64 expiredAt);
/// @notice Only an account the operator vouched for (an email account).
error RhNotVouched(uint256 account);
error RhNotRelayable(bytes4 selector);
error RhRelayNested();
/// @notice A colour is RH_COLOUR_SET | 0xRRGGBB, or 0.
error RhBadColour(uint32 colour);
/// @notice That background is too light for the wall's text (7:1 and 4.5:1).
error RhWallTooLight(uint32 wallBg);
/// @notice That accent is too dark to read on the wall (4.49:1 on every surface).
error RhAccentTooDark(uint32 accent);
/// @notice No new strike while a sanction runs.
error RhAlreadyReadOnly(uint256 account, uint64 until);
error RhNotReadOnly(uint256 account);
/// @notice A moderator restricts for 0 (permanently) to 365 days.
error RhDaysOutOfRange(uint256 days_);
/// @notice Never on a moderator's or the owner's account.
error RhProtectedAccount(uint256 account);
/// @notice The buy-out costs more than the caller allowed.
error RhBuyOutAboveMax(uint256 cost, uint256 maxCost);
error RhBadBuyOutPrice(uint256 perDay, uint256 permanent);
/// @notice The account turned the relay off (`rhSetRelayOptIn(false)`): only its own wallets act for it.
error RhRelayOptedOut(uint256 account);
/// @notice An email account is always relayed (the game server is its way in).
error RhRelayAlwaysOn(uint256 account);
/// @notice rhAdminClearHandles takes 1 to RH_CLEAR_BATCH_MAX Send IDs, each with the handle key it expects.
error RhBadClearBatch(uint256 ids, uint256 keys);

// ----------------------------------------------------------------------
// events
// ----------------------------------------------------------------------

interface IRhAccountsModuleEvents {
    /// @notice The account's handle is now `key` (lower case) shown as `display`; both 0 when a moderator, the owner
    ///         or the game's operator took it away (rhAdminClearHandles): it has none until it picks another.
    event RhHandleSet(uint256 indexed account, bytes32 indexed key, bytes32 display);
    event RhInviteRedeemed(address indexed code, uint256 indexed account, uint256 indexed invitedBy, bool admin);
    event RhInviteCodeAdded(address indexed code, uint256 indexed owner, bool admin);
    event RhTermsAccepted(uint256 indexed account, bytes32 version);
    event RhTicketShared(uint256 indexed account, bool shared);
    event RhProfileSet(uint256 indexed account, LibRhAccounts.Profile profile);
    event RhWallStyleSet(uint256 indexed account, uint32 accent, uint32 wallBg);
    event RhLinkOffered(uint256 indexed account, address indexed wallet, uint64 expiresAt);
    event RhConsentUsed(address indexed wallet, uint256 nonce);
    event RhConsentsCancelled(address indexed wallet, uint256 nextNonce);
    event RhInviteGateSet(bool on);
    event RhTermsGateSet(bool on, bytes32 version);
    event RhStruck(uint256 indexed account, uint8 strikes, uint8 level, uint64 until, bytes32 reason, bool sybil, address indexed by);
    event RhRestricted(uint256 indexed account, uint256 days_, uint64 until, bytes32 reason, address indexed by);
    event RhUnrestricted(uint256 indexed account, address indexed by);
    event RhBoughtOut(uint256 indexed account, address indexed payer, uint256 cost, uint64 holdUntil, uint256 floor);
    event RhProbationCleared(uint256 indexed account);
    event RhProbationBroken(uint256 indexed account, uint64 until, uint256 held, uint256 floor);
    event RhProbationFloorRaised(uint256 indexed account, address indexed wallet, uint256 added);
    event RhBuyOutPriceSet(uint256 perDay, uint256 permanent);
    /// @notice A module's automatic flag that struck nobody: a moderator should look (`why`: RH_REVIEW_*).
    event RhFlagForReview(uint256 indexed account, bytes32 reason, uint8 why);
    /// @notice A wallet account turned the relay on or off.
    event RhRelayOptIn(uint256 indexed account, bool on);
    event RhConnectTokenSet(address indexed token);
}
