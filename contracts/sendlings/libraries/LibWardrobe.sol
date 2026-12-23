// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSeasons} from "../../seasons/libraries/LibSeasons.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {IPrizeDrawHooks, IRallyHooks} from "../interfaces/ISendlings.sol";

// ---------------------------------------------------------------------------------------------------------------
// the shapes the module stores
// ---------------------------------------------------------------------------------------------------------------

/// @notice One wardrobe item type (one slot of storage for everything but its art and name).
struct WardrobeType {
    uint16 slots; // the slots it fills when worn, a bit per slot (0 body .. 15); more than one: it fills them all
    bool eitherHand; // a one-hand item (`slots` the right hand) that may go in either hand, one copy a hand
    uint8 tier; // 0 common .. 5 cosmic
    bool forSale; // wardrobeBuy sells it for SEND
    int8 energy; // the modifiers it adds while worn
    int8 grit;
    int8 moxie;
    int8 brains;
    uint32 maxSupply; // the most copies that may ever be minted
    uint32 minted; // copies minted so far (nothing burns one, and no function sets it: it only rises)
    uint96 price; // SEND wei per copy; 0 = its tier's price
    bytes32 art; // keccak256 of its art in the game's files; pinned once set (0 = not drawn yet)
    string name;
}

/// @notice One outfit set: wear every piece for its shine and modifiers.
struct WardrobeSet {
    uint8 shine;
    int8 energy;
    int8 grit;
    int8 moxie;
    int8 brains;
    uint16[] pieces; // type ids; a type may repeat (a pair in both hands)
    string name;
}

/// @notice A saved look of one Sendling: a name and a piece per slot (0 = empty; packed as `LibWardrobe.pack`).
///         A wish list: nothing is checked against holdings until it is worn.
struct WardrobeLook {
    uint64[16] items;
    string name; // empty = the look id is free
}

/// @notice Copies of one type lent by one Send ID to another, held in the loan escrow until it ends.
struct WardrobeLoan {
    uint64 lender; // Send IDs
    uint64 borrower;
    uint32 typeId;
    uint16 amount;
    uint16 worn; // how many of its copies the borrower's Sendlings wear now
    uint8 state; // LOAN_*
    bool revocable; // the lender may end it before it expires
    uint64 expiry; // it counts for the borrower until then, and stops by itself
    uint64 startedAt; // when it went live (0 while offered)
    uint96 rent; // SEND the borrower pays the lender up front to take it (0 = free: still an offer the borrower takes)
    address lenderWallet; // where the copies came from, and where they go back
}

/// @notice Where a lent copy is worn: on which Sendling, in which slot (the first of the slots it fills).
struct WardrobeWornAt {
    uint256 sendlingId;
    uint8 slot;
}

/// @notice A type to add (wardrobeAdminAddTypes): ids run on from the last one.
struct WardrobeTypeInput {
    uint256 id;
    string name;
    uint16 slots; // a bit per slot it fills; `eitherHand` types name the right hand
    bool eitherHand;
    uint8 tier;
    uint32 maxSupply;
    int8[4] mods; // [energy, grit, moxie, brains]
    bool forSale;
}

/// @notice A set to add (wardrobeAdminAddSets): ids run on from the last one.
struct WardrobeSetInput {
    uint256 id;
    string name;
    uint16[] pieces;
    uint8 shine;
    int8[4] mods;
}

// ---------------------------------------------------------------------------------------------------------------
// errors
// ---------------------------------------------------------------------------------------------------------------

error WardrobeAlreadyInitialized();
error WardrobeNoSuchType(uint256 typeId);
error WardrobeNoSuchSet(uint256 setId);
error WardrobeBadTypeId(uint256 id, uint256 expected);
error WardrobeBadSetId(uint256 id, uint256 expected);
error WardrobeBadName();
/// @notice A type's slots: none, or `eitherHand` with anything but the right hand alone.
error WardrobeBadSlots(uint16 slots, bool eitherHand);
error WardrobeBadTier(uint8 tier);
error WardrobeBadSupply(uint256 maxSupply, uint256 minimum, uint256 maximum);
error WardrobeBadMods(uint256 sumAbs, uint256 budget);
error WardrobeBadPieces();
error WardrobeSetUnwearable(uint256 setId);
error WardrobeTooManySetsOfType(uint256 typeId);
error WardrobeBadShine(uint8 shine, uint8 maximum);
error WardrobeBatchTooLarge(uint256 length, uint256 maximum);
error WardrobeLengthMismatch(uint256 a, uint256 b);
error WardrobeBadPrice(uint256 price, uint256 minimum, uint256 maximum);
error WardrobeBadFee(uint256 fee, uint256 maximum);
error WardrobeArtPinned(uint256 typeId, bytes32 art);
error WardrobeBadArt();
error WardrobeSoldOut(uint256 typeId, uint256 amount, uint256 left);
error WardrobeBadAmount(uint256 amount, uint256 maximum);
error WardrobeNotForSale(uint256 typeId);
error WardrobePriceAbove(uint256 typeId, uint256 price, uint256 maxPrice);
error WardrobeOnlyDiamond(address caller);
error WardrobeHookRelayable(bytes4 selector);
error WardrobeZeroAddress();
error WardrobeNotASendling(uint256 sendlingId);
error WardrobeNotHolder(uint256 sendlingId, uint256 account);
error WardrobeBadSlot(uint256 slot);
error WardrobeSlotEmpty(uint256 sendlingId, uint256 slot);
/// @notice Slot `slot` of the Sendling already wears something: take it off first (putting on never swaps).
error WardrobeSlotTaken(uint256 sendlingId, uint256 slot);
error WardrobeNotAPiece(uint256 ledgerId);
error WardrobeWrongSlot(uint256 ledgerId, uint256 slot);
error WardrobeNotHeld(uint256 ledgerId);
error WardrobeNotYourWallet(address wallet);
error WardrobeNoLook(uint256 sendlingId, uint256 lookId);
error WardrobeNoLookRoom(uint256 sendlingId, uint256 capacity);
error WardrobeLookRoomFull(uint256 sendlingId, uint256 maximum);
error WardrobeFeeAbove(uint256 fee, uint256 maxFee);
error WardrobeNoSuchAccount(uint256 account);
error WardrobeSelfLoan(uint256 account);
error WardrobeBadExpiry(uint256 expiry, uint256 earliest, uint256 latest);
error WardrobeBadRent(uint256 rent, uint256 maximum);
error WardrobeRentNeedsFixedTerm();
error WardrobeTooManyLoans(uint256 account, uint256 maximum);
error WardrobeNoSuchLoan(uint256 loanId);
error WardrobeLoanNotOffered(uint256 loanId);
error WardrobeLoanOver(uint256 loanId);
error WardrobeLoanExpired(uint256 loanId, uint256 expiry);
error WardrobeLoanRunning(uint256 loanId, uint256 expiry);
error WardrobeNotBorrower(uint256 loanId, uint256 account);
error WardrobeNotLender(uint256 loanId, uint256 account);
error WardrobeRentAbove(uint256 loanId, uint256 rent, uint256 maxRent);
/// @notice A free loan is taken with `wardrobeTakeFreeLoan`, a rented one with `wardrobeAcceptLoan`.
error WardrobeLoanNotFree(uint256 loanId);
error WardrobeNothingStranded(uint256 ledgerId);
error WardrobeNeedsGas(uint256 gasLeft, uint256 needed);
error WardrobeBadPage(uint256 count, uint256 maximum);

// ---------------------------------------------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------------------------------------------

interface IWardrobeEvents {
    event WardrobeTypeAdded(uint256 indexed typeId, string name, uint16 slots, bool eitherHand, uint8 tier, uint32 maxSupply, int8[4] mods, bool forSale);
    event WardrobeSetAdded(uint256 indexed setId, string name, uint16[] pieces, uint8 shine, int8[4] mods);
    event WardrobeForSaleSet(uint256 indexed typeId, bool forSale);
    event WardrobeMaxSupplySet(uint256 indexed typeId, uint256 maxSupply);
    event WardrobeTypePriceSet(uint256 indexed typeId, uint256 price);
    event WardrobeTierPriceSet(uint8 indexed tier, uint256 price);
    event WardrobeArtSet(uint256 indexed typeId, bytes32 art);
    event WardrobeLookFeeSet(uint256 fee);
    /// @notice `how`: MINT_BUY, MINT_OWNER or MINT_HOOK.
    event WardrobeMinted(uint256 indexed typeId, address indexed to, uint256 amount, uint8 how);
    event WardrobeBought(uint256 indexed account, address indexed wallet, uint256 indexed typeId, uint256 amount, uint256 paid);
    /// @notice A piece (a wardrobe copy's or a Season Hall item's ledger id) went on a Sendling, filling `slots` (a
    ///         bit per slot; `slot` the first of them): from `from` (a wallet or the vault of its holder), or from
    ///         loan `loanId` (then `from` is 0).
    event WardrobeEquipped(uint256 indexed sendlingId, uint8 slot, uint16 slots, uint256 indexed ledgerId, address from, uint256 loanId);
    /// @notice A piece came off a Sendling, clearing `slots`: to `to` (its holder, or a Send-off's `to`), or back to
    ///         its loan (`to` 0, `loanId` the loan).
    event WardrobeUnequipped(uint256 indexed sendlingId, uint8 slot, uint16 slots, uint256 indexed ledgerId, address to, uint256 loanId);
    event WardrobeSetCompleted(uint256 indexed sendlingId, uint256 indexed setId, uint256 indexed account);
    event WardrobeReleased(uint256 indexed sendlingId, address indexed to, uint256 moved);
    event WardrobeWithdrawn(uint256 indexed account, uint256 indexed typeId, address wallet, uint256 amount);
    event WardrobeLookSaved(uint256 indexed sendlingId, uint256 indexed lookId, string name, uint256[16] items);
    event WardrobeLookRenamed(uint256 indexed sendlingId, uint256 indexed lookId, string name);
    event WardrobeLookDeleted(uint256 indexed sendlingId, uint256 indexed lookId);
    event WardrobeLookWorn(uint256 indexed sendlingId, uint256 indexed lookId, uint256[16] worn);
    event WardrobeLookRoomBought(uint256 indexed sendlingId, uint256 capacity, uint256 fee);
    event WardrobeLent(
        uint256 indexed loanId,
        uint256 indexed lender,
        uint256 indexed borrower,
        uint256 typeId,
        uint256 amount,
        uint64 expiry,
        bool revocable,
        uint256 rent
    );
    event WardrobeLoanAccepted(uint256 indexed loanId, uint256 indexed borrower, uint256 rent);
    /// @notice `how`: END_RETURNED, END_RECLAIMED, END_DECLINED or END_CANCELLED.
    event WardrobeLoanEnded(uint256 indexed loanId, uint256 indexed by, uint8 how);
    /// @notice `fromLoans` false: the worn escrow; true: the loan escrow.
    event WardrobeStrandedSwept(uint256 indexed ledgerId, address indexed to, uint256 amount, bool fromLoans);
}

/**
 * @title LibWardrobe
 * @notice The wardrobe (contracts/sendlings/WARDROBE.md): the items a Sendling wears, their catalogue and supply
 *         caps, what each **Sendling** wears in its sixteen slots (worn items belong to the Sendling and go with it
 *         when it changes hands), outfit sets and the bonus they add, saved looks per Sendling, and copies lent
 *         from one Send ID to another that the borrower's Sendlings may wear until the loan expires. Season Hall's
 *         items (ledger kind 9) go in its head, face, back and trail slots; Season Hall itself is unchanged.
 * @dev    Custody: a worn piece sits in the worn escrow (`escrow()`), booked to its Sendling and slot; a lent copy
 *         sits in the loan escrow (`loanEscrow()`) for the whole loan, and a borrower's Sendling wearing it only
 *         books it. The two escrows are kept apart, and their books (`wornCount`, `lent`) are what the views and
 *         the owner's sweep count, never the escrows' balances. Who may change a Sendling's wardrobe is read from
 *         the ledger at the moment: the Send ID whose linked wallet or vault (Season Hall's `vaultOf`, the one
 *         every Sendlings module uses) holds it. A renter or a listing escrow never can.
 */
library LibWardrobe {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.wardrobe")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xf8faefa2e0ff73a19c9ada07992d8d198c7aff086ee280152a7396515e864c00;

    bytes32 internal constant MODULE = "sendlings.wardrobe";
    /// @dev The loan escrow's key: lent copies are kept apart from worn ones.
    bytes32 internal constant LOANS = "sendlings.wardrobe.loans";

    // The sixteen slots of a Sendling, in wardrobeWornOf's order (ISendlings.sol): eleven named (the feet, 10, since
    // 2026-12-04: LibShoeSlot), five spare for kinds to come. An item fills every slot its type's `slots` names (a
    // two-handed toy both hands); putting on never swaps (a taken slot refuses), and taking off clears every slot the
    // piece fills.
    uint8 internal constant SLOT_BODY = 0;
    uint8 internal constant SLOT_FACE = 1;
    uint8 internal constant SLOT_EYES = 2;
    uint8 internal constant SLOT_HEAD = 3;
    uint8 internal constant SLOT_HAND_LEFT = 4;
    uint8 internal constant SLOT_HAND_RIGHT = 5;
    uint8 internal constant SLOT_BACK = 6;
    uint8 internal constant SLOT_TRAIL = 7;
    uint8 internal constant SLOT_PET = 8;
    uint8 internal constant SLOT_BACKDROP = 9;
    uint8 internal constant SLOT_FEET = 10; // shoes: a type whose mask is this slot alone (LibShoeSlot)
    uint256 internal constant SLOTS = 16;
    uint16 internal constant HANDS = uint16(1 << SLOT_HAND_LEFT) | uint16(1 << SLOT_HAND_RIGHT);

    // Season Hall's items in the wardrobe: asked of its `seasonItem` view by a bounded self-call (a missing or
    // failing Season Hall reads as "no such item"), stored in a slot with this flag over the item id.
    bytes4 internal constant SEASON_ITEM_SELECTOR = bytes4(keccak256("seasonItem(uint256)"));
    uint256 internal constant SEASON_VIEW_GAS = 150_000;
    uint64 internal constant SEASON_FLAG = uint64(1) << 63;

    uint256 internal constant TIERS = 6;

    // Mint paths (WardrobeMinted's `how`).
    uint8 internal constant MINT_BUY = 1;
    uint8 internal constant MINT_OWNER = 2;
    uint8 internal constant MINT_HOOK = 3;

    // Loans.
    uint8 internal constant LOAN_OFFERED = 1; // waiting for the borrower to take it (paying the rent, if any)
    uint8 internal constant LOAN_LIVE = 2; // counts for the borrower until its expiry
    uint8 internal constant LOAN_ENDED = 3; // the copies went back to the lender
    uint8 internal constant END_RETURNED = 1; // the borrower gave it back
    uint8 internal constant END_RECLAIMED = 2; // the lender took it back (expired, or revocable)
    uint8 internal constant END_DECLINED = 3; // the borrower turned down an offer
    uint8 internal constant END_CANCELLED = 4; // the lender withdrew an offer nobody took

    // The owner's levers and their bounds.
    uint256 internal constant MAX_TYPES = type(uint16).max;
    uint256 internal constant MAX_SETS = type(uint16).max;
    uint256 internal constant MAX_BATCH = 50;
    uint256 internal constant MAX_PIECES = 6;
    uint256 internal constant MAX_SETS_PER_TYPE = 16;
    uint8 internal constant MAX_SET_SHINE = 20;
    uint256 internal constant SET_MOD_BUDGET = 8;
    uint256 internal constant NAME_MAX = 32;
    uint256 internal constant MIN_PRICE = 1_000e18;
    uint256 internal constant MAX_PRICE = 100_000_000e18;
    uint256 internal constant DEFAULT_LOOK_FEE = 25_000e18;
    uint256 internal constant MAX_LOOK_FEE = 10_000_000e18;
    uint256 internal constant MAX_MINT = 1_000; // copies per owner mint or hook call
    uint256 internal constant MAX_BUY = 100; // copies per purchase

    // Looks, per Sendling.
    uint256 internal constant FREE_LOOKS = 3;
    uint256 internal constant MAX_LOOKS = 30;

    // Loans.
    uint256 internal constant MIN_LOAN = 1 hours;
    uint256 internal constant MAX_LOAN = 90 days;
    uint256 internal constant MAX_LOAN_AMOUNT = 10; // copies a loan (each may be worn on one Sendling)
    uint256 internal constant MAX_RENT = 1_000_000_000e18;
    uint256 internal constant MAX_LOANS_IN = 16; // live loans one Send ID may borrow at once
    uint256 internal constant MAX_LOANS_OUT = 32; // offered or live loans one Send ID may have out

    // Views.
    uint256 internal constant MAX_PAGE = 100;
    uint256 internal constant MAX_ACCOUNTS = 50;

    // Send Power for equipping is earned at most this many times a day (the kind's own cap is the same); past it
    // the module does not knock on the points module's door at all.
    uint256 internal constant EQUIP_EARNS_A_DAY = 3;

    // The Prize Ticket a set's first completion on a Sendling earns: a soft self-call of the prizeDraw hook.
    uint256 internal constant SET_TICKETS = 1;
    bytes32 internal constant SET_REASON = "wardrobe.set";
    uint256 internal constant PRIZE_GAS = 300_000;
    uint256 internal constant PRIZE_GAS_NEEDED = PRIZE_GAS + PRIZE_GAS / 63 + 10_000;

    /// @custom:storage-location erc7201:send.sendlings.wardrobe
    struct Storage {
        bool initialized;
        uint16 typeCount;
        uint16 setCount;
        uint64 loanCount;
        uint96 lookFee; // SEND wei for each look past a Sendling's free ones
        uint96[6] tierPrice; // SEND wei per copy, by tier
        mapping(uint256 => WardrobeType) types; // 1-based
        mapping(uint256 => WardrobeSet) sets; // 1-based
        mapping(uint256 => uint16[]) setsOfType; // type => the sets it is a piece of (each once)
        mapping(uint256 => uint64[16]) worn; // Sendling => the piece in each slot (packed; a piece in every slot it fills)
        mapping(uint256 => uint64[16]) wornLoan; // Sendling => the loan a slot's copy is borrowed from (0 = its own)
        mapping(uint256 => uint256) wornCount; // ledger id => its own copies the worn escrow holds on Sendlings
        mapping(uint256 => mapping(uint256 => uint256)) setsDone; // Sendling => word => bits: completed once
        mapping(uint256 => mapping(uint256 => WardrobeLook)) looks; // Sendling => look id (1-based) => look
        mapping(uint256 => uint8) lookRoom; // Sendling => look ids bought past the free ones
        mapping(uint256 => uint8) lookCount; // Sendling => looks saved now
        mapping(uint256 => WardrobeLoan) loans; // 1-based
        mapping(uint256 => WardrobeWornAt[]) loanWornAt; // loan => where its worn copies are
        mapping(uint256 => uint256[]) loansIn; // borrower => its live loans (until they end, expired or not)
        mapping(uint256 => uint256[]) loansOut; // lender => its offered and live loans
        mapping(uint256 => uint256) inAt; // loan => its place in loansIn + 1
        mapping(uint256 => uint256) outAt; // loan => its place in loansOut + 1
        mapping(uint256 => uint256) lent; // type => copies the loan escrow holds for loans not ended
        mapping(uint256 => uint256) equipEarns; // account => day << 8 | equips that earned that day
        mapping(uint256 => uint64) changedAt; // Sendling => when what it keeps last changed (its own pieces on or off; never a borrowed copy)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The keyless ledger account worn pieces wait in, booked to their Sendlings.
    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    /// @notice The keyless ledger account lent copies wait in, apart from worn ones.
    function loanEscrow() internal pure returns (address) {
        return LibLedger.escrow(LOANS);
    }

    /// @notice A Send ID's vault: Season Hall's (`LibSeasons.vaultOf`), the keyless account every Sendlings
    ///         module uses for a Send ID's things when it has no wallet to take them.
    function vaultOf(uint256 account) internal pure returns (address) {
        return LibSeasons.vaultOf(account);
    }

    function ledgerId(uint256 typeId) internal pure returns (uint256) {
        return LibSendlingIds.wardrobeId(typeId);
    }

    // ------------------------------------------------------------------
    // tiers
    // ------------------------------------------------------------------

    /// @notice The Shine a worn copy of the tier adds.
    function tierShine(uint256 tier) internal pure returns (uint256) {
        return [uint256(1), 2, 5, 10, 20, 50][tier];
    }

    /// @notice The highest supply cap a type of the tier may have, so the rarer tiers stay rare.
    function tierSupplyCap(uint256 tier) internal pure returns (uint256) {
        return [uint256(100_000), 5_000, 1_000, 500, 100, 10][tier];
    }

    /// @notice The most Σ|modifiers| a type of the tier may carry.
    function tierModBudget(uint256 tier) internal pure returns (uint256) {
        return tier + 2;
    }

    /// @notice The tier prices the module starts with (lib/seeds/wardrobe-catalogue.json "tiers").
    function defaultTierPrice(uint256 tier) internal pure returns (uint256) {
        return [uint256(25_000e18), 50_000e18, 100_000e18, 500_000e18, 2_000_000e18, 10_000_000e18][tier];
    }

    // ------------------------------------------------------------------
    // the catalogue
    // ------------------------------------------------------------------

    function exists(uint256 typeId) internal view returns (bool) {
        return typeId != 0 && typeId <= s().typeCount;
    }

    function typeOf(uint256 typeId) internal view returns (WardrobeType storage t) {
        if (!exists(typeId)) revert WardrobeNoSuchType(typeId);
        t = s().types[typeId];
    }

    function setOf(uint256 setId) internal view returns (WardrobeSet storage set) {
        if (setId == 0 || setId > s().setCount) revert WardrobeNoSuchSet(setId);
        set = s().sets[setId];
    }

    /// @notice SEND wei per copy: the type's own price, else its tier's.
    function priceOf(WardrobeType storage t) internal view returns (uint256) {
        return t.price != 0 ? t.price : s().tierPrice[t.tier];
    }

    function modsOf(WardrobeType storage t) internal view returns (int256[4] memory m) {
        m[0] = t.energy;
        m[1] = t.grit;
        m[2] = t.moxie;
        m[3] = t.brains;
    }

    function setModsOf(WardrobeSet storage set) internal view returns (int256[4] memory m) {
        m[0] = set.energy;
        m[1] = set.grit;
        m[2] = set.moxie;
        m[3] = set.brains;
    }

    /// @notice The bit of slot `slot` in a slot mask.
    function bit(uint256 slot) internal pure returns (uint16) {
        return uint16(1 << slot);
    }

    /// @notice The first (lowest) slot of a non-empty mask: where a piece that fills several is booked and named.
    function firstOf(uint16 mask) internal pure returns (uint8 slot) {
        while (mask & 1 == 0) {
            mask >>= 1;
            ++slot;
        }
    }

    /// @notice How many slots a mask names.
    function count(uint16 mask) internal pure returns (uint256 n) {
        for (; mask != 0; mask &= mask - 1) ++n;
    }

    function checkName(string calldata name) internal pure {
        uint256 len = bytes(name).length;
        if (len == 0 || len > NAME_MAX) revert WardrobeBadName();
    }

    function sumAbs(int8[4] calldata m) internal pure returns (uint256 total) {
        for (uint256 k; k < 4; ++k) total += m[k] < 0 ? uint256(int256(-m[k])) : uint256(int256(m[k]));
    }

    function checkPrice(uint256 price) internal pure {
        if (price < MIN_PRICE || price > MAX_PRICE) revert WardrobeBadPrice(price, MIN_PRICE, MAX_PRICE);
    }

    /// @notice Adds type `t.id` (the next id), checked against every bound, the tier's modifier budget among them.
    ///         Its slots, tier, modifiers and name are fixed for good: a copy someone holds never changes.
    function addType(WardrobeTypeInput calldata t) internal {
        Storage storage st = s();
        uint256 expected = uint256(st.typeCount) + 1;
        if (t.id != expected || expected > MAX_TYPES) revert WardrobeBadTypeId(t.id, expected);
        checkName(t.name);
        if (t.slots == 0 || (t.eitherHand && t.slots != bit(SLOT_HAND_RIGHT))) revert WardrobeBadSlots(t.slots, t.eitherHand);
        if (t.tier >= TIERS) revert WardrobeBadTier(t.tier);
        uint256 cap = tierSupplyCap(t.tier);
        if (t.maxSupply == 0 || t.maxSupply > cap) revert WardrobeBadSupply(t.maxSupply, 1, cap);
        uint256 used = sumAbs(t.mods);
        if (used > tierModBudget(t.tier)) revert WardrobeBadMods(used, tierModBudget(t.tier));
        st.typeCount = uint16(expected);
        WardrobeType storage w = st.types[expected];
        w.slots = t.slots;
        w.eitherHand = t.eitherHand;
        w.tier = t.tier;
        w.forSale = t.forSale;
        w.energy = t.mods[0];
        w.grit = t.mods[1];
        w.moxie = t.mods[2];
        w.brains = t.mods[3];
        w.maxSupply = t.maxSupply;
        w.name = t.name;
        emit IWardrobeEvents.WardrobeTypeAdded(expected, t.name, t.slots, t.eitherHand, t.tier, t.maxSupply, t.mods, t.forSale);
    }

    /// @notice Adds set `x.id` (the next id). Its pieces are types that exist and can all be worn at once (no
    ///         two fill the same slot, at most two hands in all); its definition is fixed for good.
    function addSet(WardrobeSetInput calldata x) internal {
        Storage storage st = s();
        uint256 expected = uint256(st.setCount) + 1;
        if (x.id != expected || expected > MAX_SETS) revert WardrobeBadSetId(x.id, expected);
        checkName(x.name);
        uint256 n = x.pieces.length;
        if (n == 0 || n > MAX_PIECES) revert WardrobeBadPieces();
        if (x.shine > MAX_SET_SHINE) revert WardrobeBadShine(x.shine, MAX_SET_SHINE);
        uint256 used = sumAbs(x.mods);
        if (used > SET_MOD_BUDGET) revert WardrobeBadMods(used, SET_MOD_BUDGET);
        _checkWearable(expected, x.pieces);
        st.setCount = uint16(expected);
        WardrobeSet storage set = st.sets[expected];
        set.shine = x.shine;
        set.energy = x.mods[0];
        set.grit = x.mods[1];
        set.moxie = x.mods[2];
        set.brains = x.mods[3];
        set.pieces = x.pieces;
        set.name = x.name;
        for (uint256 i; i < n; ++i) {
            uint256 p = x.pieces[i];
            bool seen;
            for (uint256 j; j < i && !seen; ++j) seen = x.pieces[j] == p;
            if (seen) continue;
            uint16[] storage list = st.setsOfType[p];
            if (list.length >= MAX_SETS_PER_TYPE) revert WardrobeTooManySetsOfType(p);
            list.push(uint16(expected));
        }
        emit IWardrobeEvents.WardrobeSetAdded(expected, x.name, x.pieces, x.shine, x.mods);
    }

    function _checkWearable(uint256 setId, uint16[] calldata pieces) private view {
        uint16 used; // the slots the pieces that go in one place fill
        uint256 hands;
        for (uint256 i; i < pieces.length; ++i) {
            if (!exists(pieces[i])) revert WardrobeNoSuchType(pieces[i]);
            WardrobeType storage t = s().types[pieces[i]];
            if (t.eitherHand) {
                ++hands;
                continue;
            }
            hands += count(t.slots & HANDS);
            if (used & t.slots != 0) revert WardrobeSetUnwearable(setId);
            used |= t.slots;
        }
        if (hands > 2) revert WardrobeSetUnwearable(setId);
    }

    // ------------------------------------------------------------------
    // minting: every path goes through here, so every cap holds
    // ------------------------------------------------------------------

    /// @notice How many more copies of a type may ever be minted (0 for a type that doesn't exist).
    function mintable(uint256 typeId) internal view returns (uint256) {
        if (!exists(typeId)) return 0;
        WardrobeType storage t = s().types[typeId];
        return uint256(t.maxSupply) - t.minted;
    }

    /// @notice Mints `amount` copies of `typeId` to `to`, within the type's cap. The first copy of a type ever
    ///         minted names its ledger id (symbol WARDROBE).
    function mint(address to, uint256 typeId, uint256 amount, uint8 how) internal {
        if (to == address(0)) revert WardrobeZeroAddress();
        if (amount == 0 || amount > MAX_MINT) revert WardrobeBadAmount(amount, MAX_MINT);
        WardrobeType storage t = typeOf(typeId);
        uint256 left = uint256(t.maxSupply) - t.minted;
        if (amount > left) revert WardrobeSoldOut(typeId, amount, left);
        t.minted += uint32(amount);
        uint256 lid = ledgerId(typeId);
        if (!LibLedger.s().meta[lid].set) LibLedger.setMeta(lid, t.name, "WARDROBE", 0);
        LibLedger.mint(to, lid, amount);
        emit IWardrobeEvents.WardrobeMinted(typeId, to, amount, how);
    }

    // ------------------------------------------------------------------
    // Sendlings and their holders
    // ------------------------------------------------------------------

    /// @notice The address holding Sendling `sendlingId` (reverts for an id that is no Sendling that exists).
    function holderOf(uint256 sendlingId) internal view returns (address holder) {
        if (!LibSendlingIds.isSendling(sendlingId)) revert WardrobeNotASendling(sendlingId);
        holder = LibLedger.ownerOf(sendlingId);
        if (holder == address(0)) revert WardrobeNotASendling(sendlingId);
    }

    /// @notice Is `holder` one of `account`'s places: a wallet linked to it, or its vault?
    function holds(uint256 account, address holder) internal view returns (bool) {
        return account != 0 && (LibRhAccounts.accountOf(holder) == account || holder == vaultOf(account));
    }

    /// @notice The Sendling's holder, refusing unless it is `account`'s (a linked wallet or its vault holds it):
    ///         a renter, a listing escrow or anyone else never changes its wardrobe.
    function requireHolder(uint256 sendlingId, uint256 account) internal view returns (address holder) {
        holder = holderOf(sendlingId);
        if (!holds(account, holder)) revert WardrobeNotHolder(sendlingId, account);
    }

    // ------------------------------------------------------------------
    // pieces: wardrobe copies and Season Hall items
    // ------------------------------------------------------------------

    /// @notice Is `piece` a Season Hall item's ledger id (kind 9)?
    function isSeason(uint256 piece) internal pure returns (bool) {
        return LibLedger.kindOf(piece) == LibLedger.KIND_SEASON;
    }

    /// @notice A piece as a slot stores it: a wardrobe copy as its type id, a Season item as its item id with the
    ///         flag.
    function pack(uint256 piece) internal pure returns (uint64) {
        if (piece == 0) return 0;
        if (isSeason(piece)) return SEASON_FLAG | uint64(LibLedger.subOf(piece));
        return uint64(LibSendlingIds.wardrobeTypeOf(piece));
    }

    /// @notice A stored piece back as its ledger id.
    function unpack(uint64 v) internal pure returns (uint256) {
        if (v == 0) return 0;
        if (v & SEASON_FLAG == 0) return ledgerId(v);
        return LibLedger.makeId(LibLedger.KIND_SEASON, v & ~SEASON_FLAG);
    }

    /// @notice What Season Hall says of a Season piece (`seasonItem`, by self-call): whether it is an item, the
    ///         wardrobe slot of its own slot (head, face, back, trail; a crown on the head), and the Shine it adds:
    ///         its rarity tier (1 common .. 5 legendary → 1, 2, 5, 10, 20), a crown by its kind (gold 50, silver
    ///         20, bronze 10, laurel 5).
    function seasonInfo(uint256 piece) internal view returns (bool ok, uint256 slot, uint256 shine) {
        uint256 itemId = LibLedger.subOf(piece);
        if (!isSeason(piece) || itemId >> 63 != 0) return (false, 0, 0);
        (bool done, bytes memory ret) = address(this).staticcall{gas: SEASON_VIEW_GAS}(abi.encodeWithSelector(SEASON_ITEM_SELECTOR, itemId));
        if (!done || ret.length < 256) return (false, 0, 0);
        (,, uint256 idx,, uint256 rarity, uint256 seasonSlot,,) = abi.decode(ret, (uint256, uint256, uint256, uint256, uint256, uint256, uint256, uint256));
        if (idx >= 252 && idx <= 255) return (true, SLOT_HEAD, [uint256(5), 10, 20, 50][idx - 252]);
        if (seasonSlot > 3 || rarity == 0 || rarity > 5) return (false, 0, 0);
        return (true, [uint256(SLOT_HEAD), SLOT_FACE, SLOT_BACK, SLOT_TRAIL][seasonSlot], tierShine(rarity - 1));
    }

    /// @notice The slots `piece` fills put on at `slot`, refusing it unless it goes there: a Season Hall item in its
    ///         own Season Hall slot; an either-hand item in the hand named; any other wardrobe copy at any of its
    ///         type's slots, filling them all.
    function maskFor(uint256 piece, uint256 slot) internal view returns (uint16) {
        if (isSeason(piece)) {
            (bool ok, uint256 at,) = seasonInfo(piece);
            if (!ok) revert WardrobeNotAPiece(piece);
            // Season Hall's face items are eyewear: on a Sendling they go in the eyes slot, never the face (the owner,
            // 2026-12-02: an eye piece never goes in the face slot; WARDROBE.md "Eyes and face")
            if (at == SLOT_FACE) at = SLOT_EYES;
            if (at != slot) revert WardrobeWrongSlot(piece, slot);
            return bit(slot);
        }
        if (!LibSendlingIds.isWardrobe(piece)) revert WardrobeNotAPiece(piece);
        WardrobeType storage t = typeOf(LibSendlingIds.wardrobeTypeOf(piece));
        if (t.eitherHand) {
            if (slot != SLOT_HAND_LEFT && slot != SLOT_HAND_RIGHT) revert WardrobeWrongSlot(piece, slot);
            return bit(slot);
        }
        if (slot >= SLOTS || t.slots & bit(slot) == 0) revert WardrobeWrongSlot(piece, slot);
        return t.slots;
    }

    /// @notice The slots the piece booked in slot `slot` (packed `v`) fills: its type's (a Season item, or one
    ///         either-hand copy, only its own).
    function wornMask(uint64 v, uint256 slot) internal view returns (uint16) {
        if (v & SEASON_FLAG != 0) return bit(slot);
        WardrobeType storage t = s().types[v];
        return t.eitherHand || t.slots == 0 ? bit(slot) : t.slots;
    }

    /// @notice Refuses unless every slot of `mask` on Sendling `sid` is free (putting on never swaps). A borrowed
    ///         copy whose loan no longer counts (expired) frees its slots on the way (it goes back to its loan).
    function requireFree(uint256 sid, uint16 mask) internal {
        Storage storage st = s();
        uint64[16] storage on = st.worn[sid];
        for (uint256 slot; slot < SLOTS; ++slot) {
            if (mask & bit(slot) == 0 || on[slot] == 0) continue;
            uint256 loanId = st.wornLoan[sid][slot];
            if (loanId == 0 || isLive(st.loans[loanId])) revert WardrobeSlotTaken(sid, slot);
            takeOff(sid, uint8(slot), address(0));
        }
    }

    /// @notice Where `account` keeps a copy of `lid` right now: the calling wallet when it is one of the account's
    ///         and holds one, else its first linked wallet that does, else its vault, else nowhere (0).
    function sourceOf(uint256 account, uint256 lid) internal view returns (address) {
        mapping(address => mapping(uint256 => uint256)) storage bal = LibLedger.s().balanceOf;
        if (msg.sender != address(this) && LibRhAccounts.accountOf(msg.sender) == account && bal[msg.sender][lid] != 0) return msg.sender;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) if (bal[ws[i]][lid] != 0) return ws[i];
        address vault = vaultOf(account);
        return bal[vault][lid] != 0 ? vault : address(0);
    }

    /// @notice A live loan to `account` of `typeId` with a copy no Sendling wears yet (0: none).
    function freeLoanOf(uint256 account, uint256 typeId) internal view returns (uint256) {
        Storage storage st = s();
        uint256[] storage ins = st.loansIn[account];
        for (uint256 i; i < ins.length; ++i) {
            WardrobeLoan storage l = st.loans[ins[i]];
            if (l.typeId == typeId && block.timestamp < l.expiry && l.worn < l.amount) return ins[i];
        }
        return 0;
    }

    /// @notice Copies of `typeId` `account` has to put on: `owned` in its linked wallets and vault, `borrowed` on
    ///         live loans to it that no Sendling wears yet.
    function heldOf(uint256 account, uint256 typeId) internal view returns (uint256 owned, uint256 borrowed) {
        if (!exists(typeId)) return (0, 0);
        uint256 lid = ledgerId(typeId);
        mapping(address => mapping(uint256 => uint256)) storage bal = LibLedger.s().balanceOf;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) owned += bal[ws[i]][lid];
        owned += bal[vaultOf(account)][lid];
        Storage storage st = s();
        uint256[] storage ins = st.loansIn[account];
        for (uint256 i; i < ins.length; ++i) {
            WardrobeLoan storage l = st.loans[ins[i]];
            if (l.typeId == typeId && block.timestamp < l.expiry) borrowed += l.amount - l.worn;
        }
    }

    // ------------------------------------------------------------------
    // putting on and taking off
    // ------------------------------------------------------------------

    /// @notice Puts `piece` on Sendling `sid` at `slot`, filling `mask` (maskFor; every slot of it empty), for
    ///         its holder `account`: the holder's own copy moves into the worn escrow, or (a wardrobe type it doesn't
    ///         own) a copy of a live loan to it is booked there. Returns false, moving nothing, when the holder has
    ///         none to put on or a slot of the mask is taken.
    function putOn(uint256 sid, uint16 mask, uint256 piece, uint256 account) internal returns (bool) {
        Storage storage st = s();
        uint64[16] storage on = st.worn[sid];
        for (uint256 slot; slot < SLOTS; ++slot) if (mask & bit(slot) != 0 && on[slot] != 0) return false;
        uint8 first = firstOf(mask);
        address from = sourceOf(account, piece);
        uint256 loanId;
        if (from != address(0)) {
            st.wornCount[piece] += 1;
            LibLedger.move(from, escrow(), piece, 1);
        } else {
            if (isSeason(piece)) return false;
            loanId = freeLoanOf(account, LibSendlingIds.wardrobeTypeOf(piece));
            if (loanId == 0) return false;
            st.loans[loanId].worn += 1;
            st.loanWornAt[loanId].push(WardrobeWornAt(sid, first));
        }
        uint64 v = pack(piece);
        for (uint256 slot; slot < SLOTS; ++slot) {
            if (mask & bit(slot) == 0) continue;
            on[slot] = v;
            if (loanId != 0) st.wornLoan[sid][slot] = uint64(loanId);
        }
        // only a kept piece changes the outfit (a borrowed copy never travels nor counts on the Shine board)
        if (loanId == 0) keptChanged(sid);
        emit IWardrobeEvents.WardrobeEquipped(sid, first, mask, piece, from, loanId);
        return true;
    }

    /// @notice Takes the piece in slot `slot` of Sendling `sid` off, clearing every slot it fills: its own copy goes
    ///         to `to`, a borrowed one back to its loan (still in the loan escrow). Nothing when the slot is empty.
    ///         Returns whether a copy moved.
    function takeOff(uint256 sid, uint8 slot, address to) internal returns (bool moved) {
        Storage storage st = s();
        uint64 v = st.worn[sid][slot];
        if (v == 0) return false;
        uint256 piece = unpack(v);
        uint256 loanId = st.wornLoan[sid][slot];
        uint16 mask = wornMask(v, slot);
        _clear(sid, mask, loanId == 0);
        uint8 first = firstOf(mask);
        if (loanId != 0) {
            _unbook(loanId, sid, first);
            emit IWardrobeEvents.WardrobeUnequipped(sid, first, mask, piece, address(0), loanId);
            return false;
        }
        st.wornCount[piece] -= 1;
        LibLedger.move(escrow(), to, piece, 1);
        emit IWardrobeEvents.WardrobeUnequipped(sid, first, mask, piece, to, 0);
        return true;
    }

    /// @dev Empties the slots of `mask`; `kept`: the piece there was the Sendling's own (its outfit changed).
    function _clear(uint256 sid, uint16 mask, bool kept) private {
        Storage storage st = s();
        if (kept) keptChanged(sid);
        for (uint256 slot; slot < SLOTS; ++slot) {
            if (mask & bit(slot) == 0) continue;
            delete st.worn[sid][slot];
            delete st.wornLoan[sid][slot];
        }
    }

    /// @notice What Sendling `sid` keeps (its own pieces and Season items) just changed: the stamp the Rarity Rally's
    ///         outfit hold reads (`wardrobeStateOf`), and the Rally told at once (`rallyOutfitChanged`: its Shine place
    ///         in the running season goes), when the rally module is on the diamond. That call must succeed: a
    ///         change of outfit never leaves a place standing on the old one.
    function keptChanged(uint256 sid) internal {
        s().changedAt[sid] = uint64(block.timestamp);
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[IRallyHooks.rallyOutfitChanged.selector].facetAddress != address(0)) {
            IRallyHooks(address(this)).rallyOutfitChanged(sid);
        }
    }

    function _unbook(uint256 loanId, uint256 sid, uint8 slot) private {
        Storage storage st = s();
        st.loans[loanId].worn -= 1;
        WardrobeWornAt[] storage list = st.loanWornAt[loanId];
        for (uint256 i; i < list.length; ++i) {
            if (list[i].sendlingId == sid && list[i].slot == slot) {
                list[i] = list[list.length - 1];
                list.pop();
                return;
            }
        }
    }

    /// @notice Pulls every copy of loan `loanId` off the Sendlings wearing them (they stay in the loan escrow).
    function pullOff(uint256 loanId) internal {
        Storage storage st = s();
        WardrobeWornAt[] storage list = st.loanWornAt[loanId];
        uint256 lid = ledgerId(st.loans[loanId].typeId);
        for (uint256 i = list.length; i > 0; --i) {
            WardrobeWornAt memory at = list[i - 1];
            uint16 mask = wornMask(st.worn[at.sendlingId][at.slot], at.slot);
            _clear(at.sendlingId, mask, false); // a borrowed copy: what the Sendling keeps didn't change
            emit IWardrobeEvents.WardrobeUnequipped(at.sendlingId, at.slot, mask, lid, address(0), loanId);
        }
        delete st.loanWornAt[loanId];
        st.loans[loanId].worn = 0;
    }

    // ------------------------------------------------------------------
    // what a Sendling wears, and what it adds
    // ------------------------------------------------------------------

    /// @notice The pieces Sendling `sid` wears that count now (`counted`, ledger ids, a piece in every slot it fills:
    ///         a borrowed copy stops at its loan's expiry), and `own`: the wardrobe type ids of those worn from its
    ///         own copies, each in the first slot it fills only (for sets' first completions).
    function wornOf(uint256 sid) internal view returns (uint256[16] memory counted, uint256[16] memory own) {
        Storage storage st = s();
        uint64[16] storage w = st.worn[sid];
        uint64[16] storage wl = st.wornLoan[sid];
        for (uint256 slot; slot < SLOTS; ++slot) {
            uint64 v = w[slot];
            if (v == 0) continue;
            uint256 loanId = wl[slot];
            if (loanId != 0 && !isLive(st.loans[loanId])) continue;
            counted[slot] = unpack(v);
            if (loanId == 0 && v & SEASON_FLAG == 0 && firstOf(wornMask(v, slot)) == slot) own[slot] = v;
        }
    }

    /// @notice The wardrobe type ids among `pieces`, each piece once: in the first slot it fills (Season items,
    ///         empty slots and a piece's further slots read 0).
    function typesOf(uint256[16] memory pieces) internal view returns (uint256[16] memory types) {
        for (uint256 slot; slot < SLOTS; ++slot) {
            uint256 p = pieces[slot];
            if (p == 0 || isSeason(p)) continue;
            uint64 v = uint64(LibSendlingIds.wardrobeTypeOf(p));
            if (firstOf(wornMask(v, slot)) == slot) types[slot] = v;
        }
    }

    /// @notice Is every piece of `set` among `types`, as many times as the set lists it?
    function complete(WardrobeSet storage set, uint256[16] memory types) internal view returns (bool) {
        uint16[] storage pieces = set.pieces;
        uint256 n = pieces.length;
        for (uint256 i; i < n; ++i) {
            uint256 p = pieces[i];
            uint256 want;
            for (uint256 j; j < n; ++j) if (pieces[j] == p) ++want;
            uint256 have;
            for (uint256 slot; slot < SLOTS; ++slot) if (types[slot] == p) ++have;
            if (have < want) return false;
        }
        return true;
    }

    /// @notice Every set complete among `types`, each once (found through its first piece, and through one hand
    ///         when both hands hold that piece). Season items are never set pieces.
    function setsAmong(uint256[16] memory types) internal view returns (uint256[] memory ids) {
        Storage storage st = s();
        ids = new uint256[](SLOTS * MAX_SETS_PER_TYPE);
        uint256 k;
        for (uint256 slot; slot < SLOTS; ++slot) {
            uint256 t = types[slot];
            if (t == 0) continue;
            if (slot == SLOT_HAND_RIGHT && types[SLOT_HAND_LEFT] == t) continue;
            uint16[] storage list = st.setsOfType[t];
            for (uint256 i; i < list.length; ++i) {
                WardrobeSet storage set = st.sets[list[i]];
                if (set.pieces[0] != t) continue;
                if (complete(set, types)) ids[k++] = list[i];
            }
        }
        assembly ("memory-safe") {
            mstore(ids, k)
        }
    }

    /// @notice What travels with Sendling `sid` when it changes hands: the pieces worn from its own escrowed copies
    ///         and its Season Hall items, in every slot they fill. A borrowed copy never travels (its loan can end or
    ///         be pulled back at any time), so its slots read 0 here. Sale and loan conditions read only this.
    function keptOf(uint256 sid) internal view returns (uint256[16] memory kept) {
        Storage storage st = s();
        uint64[16] storage w = st.worn[sid];
        uint64[16] storage wl = st.wornLoan[sid];
        for (uint256 slot; slot < SLOTS; ++slot) {
            uint64 v = w[slot];
            if (v != 0 && wl[slot] == 0) kept[slot] = unpack(v);
        }
    }

    /// @notice How many of Sendling `sid`'s slots hold a borrowed copy now (booked, live or not).
    function borrowedSlots(uint256 sid) internal view returns (uint256 n) {
        uint64[16] storage wl = s().wornLoan[sid];
        for (uint256 slot; slot < SLOTS; ++slot) if (wl[slot] != 0) ++n;
    }

    /// @notice What Sendling `sid` wears adds: every counted wardrobe copy's modifiers and tier Shine (once however
    ///         many slots it fills; a pair twice), every Season Hall item's Shine (no modifiers), plus every complete
    ///         set's Shine and modifiers.
    function bonusOf(uint256 sid) internal view returns (int256[4] memory mods, uint256 shine, uint256[] memory sets) {
        (uint256[16] memory counted,) = wornOf(sid);
        return bonusOfPieces(counted);
    }

    /// @notice `bonusOf` over only what travels with the Sendling (`keptOf`: no borrowed copy).
    function keptBonusOf(uint256 sid) internal view returns (int256[4] memory mods, uint256 shine) {
        (mods, shine,) = bonusOfPieces(keptOf(sid));
    }

    /// @notice The bonus of the pieces in sixteen slots (a piece that fills several in each of them).
    function bonusOfPieces(uint256[16] memory counted) internal view returns (int256[4] memory mods, uint256 shine, uint256[] memory sets) {
        Storage storage st = s();
        uint256[16] memory types = typesOf(counted);
        for (uint256 slot; slot < SLOTS; ++slot) {
            uint256 p = counted[slot];
            if (p == 0) continue;
            if (isSeason(p)) {
                (,, uint256 sh) = seasonInfo(p);
                shine += sh;
                continue;
            }
            if (types[slot] == 0) continue; // a further slot of a piece that fills several
            WardrobeType storage w = st.types[types[slot]];
            shine += tierShine(w.tier);
            int256[4] memory m = modsOf(w);
            for (uint256 k; k < 4; ++k) mods[k] += m[k];
        }
        sets = setsAmong(types);
        for (uint256 i; i < sets.length; ++i) {
            WardrobeSet storage set = st.sets[sets[i]];
            shine += set.shine;
            int256[4] memory m = setModsOf(set);
            for (uint256 k; k < 4; ++k) mods[k] += m[k];
        }
    }

    function setDone(uint256 sid, uint256 setId) internal view returns (bool) {
        return s().setsDone[sid][setId >> 8] & (1 << (setId & 0xff)) != 0;
    }

    /// @notice Marks and returns the sets Sendling `sid` now wears complete for the first time with its own copies
    ///         (pieces escrowed on it: borrowed copies count for its bonus, never for this). `onlyType` 0 looks at
    ///         every worn type's sets; otherwise only `onlyType`'s.
    function claimFirstSets(uint256 sid, uint256 onlyType, uint256 account) internal returns (uint256[] memory ids) {
        Storage storage st = s();
        (, uint256[16] memory own) = wornOf(sid);
        if (onlyType == 0) {
            ids = setsAmong(own);
        } else {
            uint16[] storage list = st.setsOfType[onlyType];
            ids = new uint256[](list.length);
            uint256 k;
            for (uint256 i; i < list.length; ++i) if (!setDone(sid, list[i]) && complete(st.sets[list[i]], own)) ids[k++] = list[i];
            assembly ("memory-safe") {
                mstore(ids, k)
            }
        }
        uint256 kept;
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            if (setDone(sid, id)) continue;
            st.setsDone[sid][id >> 8] |= 1 << (id & 0xff);
            ids[kept++] = id;
            emit IWardrobeEvents.WardrobeSetCompleted(sid, id, account);
        }
        assembly ("memory-safe") {
            mstore(ids, kept)
        }
    }

    /// @notice One Prize Ticket for `account`: a bounded self-call of the prizeDraw module's hook whose failure is
    ///         ignored, so a missing or paused prize draw never stops a wardrobe move. Like a Send Power earn, it
    ///         refuses to start without its whole allowance, so a gas estimate always includes it.
    function prizeTicket(uint256 account) internal {
        bytes memory data = abi.encodeCall(IPrizeDrawHooks.prizeDrawEarn, (account, SET_TICKETS, SET_REASON));
        uint256 left = gasleft();
        if (left < PRIZE_GAS_NEEDED) revert WardrobeNeedsGas(left, PRIZE_GAS_NEEDED);
        uint256 gasCap = PRIZE_GAS;
        assembly ("memory-safe") {
            pop(call(gasCap, address(), 0, add(data, 32), mload(data), 0, 0))
        }
    }

    /// @notice Whether an equip by `account` earns Send Power now (at most EQUIP_EARNS_A_DAY a UTC day), counted.
    function equipEarns(uint256 account) internal returns (bool) {
        Storage storage st = s();
        uint256 day = block.timestamp / 1 days;
        uint256 v = st.equipEarns[account];
        uint256 used = v >> 8 == day ? v & 0xff : 0;
        if (used >= EQUIP_EARNS_A_DAY) return false;
        st.equipEarns[account] = (day << 8) | (used + 1);
        return true;
    }

    // ------------------------------------------------------------------
    // loans
    // ------------------------------------------------------------------

    function loanOf(uint256 loanId) internal view returns (WardrobeLoan storage l) {
        if (loanId == 0 || loanId > s().loanCount) revert WardrobeNoSuchLoan(loanId);
        l = s().loans[loanId];
    }

    /// @notice Is the loan counting for its borrower right now?
    function isLive(WardrobeLoan storage l) internal view returns (bool) {
        return l.state == LOAN_LIVE && block.timestamp < l.expiry;
    }

    /// @notice The loan starts counting for its borrower.
    function goLive(uint256 loanId, WardrobeLoan storage l) internal {
        Storage storage st = s();
        uint256[] storage ins = st.loansIn[l.borrower];
        if (ins.length >= MAX_LOANS_IN) revert WardrobeTooManyLoans(l.borrower, MAX_LOANS_IN);
        ins.push(loanId);
        st.inAt[loanId] = ins.length;
        l.state = LOAN_LIVE;
        l.startedAt = uint64(block.timestamp);
    }

    /// @notice Ends a loan: its copies off every Sendling wearing them, off both parties' lists, and back from the
    ///         loan escrow to the wallet they came from.
    function end(uint256 loanId, WardrobeLoan storage l, uint256 by, uint8 how) internal {
        Storage storage st = s();
        if (l.worn != 0) pullOff(loanId);
        if (l.state == LOAN_LIVE) _drop(st.loansIn[l.borrower], st.inAt, loanId);
        _drop(st.loansOut[l.lender], st.outAt, loanId);
        l.state = LOAN_ENDED;
        st.lent[l.typeId] -= l.amount;
        LibLedger.move(loanEscrow(), l.lenderWallet, ledgerId(l.typeId), l.amount);
        emit IWardrobeEvents.WardrobeLoanEnded(loanId, by, how);
    }

    function _drop(uint256[] storage list, mapping(uint256 => uint256) storage at, uint256 loanId) private {
        uint256 i = at[loanId];
        if (i == 0) return;
        uint256 last = list[list.length - 1];
        list[i - 1] = last;
        at[last] = i;
        list.pop();
        delete at[loanId];
    }
}
