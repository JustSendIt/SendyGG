// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {ISendlingView, ISendlingHooks} from "../interfaces/ISendlings.sol";

/// @notice The terms of a Borrow a Buddy listing. The renter restates every one of them when taking it.
struct RentalTerms {
    uint256 upfront; // SEND the renter pays the lister when taking it (0 allowed)
    uint32 period; // how long the rental runs: 1 hour to 30 days
    uint8[3] split; // the Fuel the Sendling earns during the rental, in percent: [lister, renter, partner], sum 100
    uint256 partner; // a partner Send ID that gets split[2] (0 = none, and then split[2] is 0)
    uint256 payout; // the Send ID that gets the lister's share (0 = the lister)
    uint256 reservedFor; // only this Send ID may take it (0 = anyone)
    uint256 reservedSquad; // only verified members of this Send Squad may take it (0 = anyone)
    bool autoRelist; // at its end (after a full period) it is listed again on the same terms instead of going back (never when reserved)
}

/// @notice One listing and, once taken, its rental, as the game shows it.
struct RentalView {
    uint256 id;
    uint8 status; // RENTAL_OPEN, RENTAL_RUNNING, RENTAL_ENDED or RENTAL_CANCELLED
    uint256 sendlingId;
    uint256 lister; // the lister's Send ID
    address holder; // the wallet the Sendling came from and goes back to
    uint256 renter; // the renter's Send ID (0 until taken)
    RentalTerms terms;
    uint64 listedAt;
    uint64 startedAt;
    uint64 until; // the renter plays it until then (0 until taken)
    uint64 endableBy; // from then on anyone may end it (until + the grace; 0 until taken)
    uint64 endedAt;
    uint256 fuelStart; // the Sendling's all-time Fuel when taken
    uint256 fuelSettled; // the all-time Fuel up to which the shares were paid
    uint256 fuelPending; // Fuel earned since then and not yet paid (0 when the Sendlings module can't say)
    uint256 toLister; // shares paid so far
    uint256 toRenter;
    uint256 toPartner;
    uint32 extPeriod; // the lister's open offer to extend (0 = none)
    uint256 extPrice;
    uint64 extExpiresAt;
    uint256 previous; // the rental this listing relists (0 = a fresh listing)
    uint256 next; // the listing it became at its end (auto-relist), 0 = none
}

struct RentalConfigView {
    uint16 maxLive; // the most rentals one Send ID may run as renter at once
    uint16 maxLiveCap;
    uint32 grace; // how long after the period only the renter and the lister may end it
    uint32 minGrace;
    uint32 maxGrace;
    uint32 minPeriod;
    uint32 maxPeriod;
    uint256 maxUpfront;
    address escrow;
    bool sendlingsLive; // the Sendlings module serves the hooks a rental needs
    uint256 count; // listings ever made
    uint256 activeCount; // open and running now
    uint256 owedTotal; // SEND the escrow holds for Send IDs that had no wallet when paid
    uint256 taken; // rentals ever taken
    uint256 upfrontPaid; // SEND paid upfront, all time
    uint256 fuelSplit; // Fuel shared out, all time
}

uint8 constant RENTAL_OPEN = 1;
uint8 constant RENTAL_RUNNING = 2;
uint8 constant RENTAL_ENDED = 3;
uint8 constant RENTAL_CANCELLED = 4;

error RentalAlreadyInitialized();
/// @notice Only a Sendling (LibSendlingIds) is rented here.
error RentalNotASendling(uint256 id);
/// @notice Only the wallet holding the Sendling lists it.
error RentalNotHolder(uint256 id, address caller);
/// @notice The Sendlings module is not on the diamond (or not all of its rental hooks are): a rental can't start.
error RentalNoSendlingModule();
/// @notice Only an adopted Sendling is rented: a sealed or opening Toy Box is not.
error RentalNotAdopted(uint256 id);
/// @notice The Sendlings module did not say whether it is adopted (missing, reverting or answering short).
error RentalAdoptionUnreadable(uint256 id);
error RentalBadPeriod(uint256 period, uint256 min, uint256 max);
/// @notice The Fuel split is [lister, renter, partner] in percent, summing to 100, with no partner share without a partner.
error RentalBadSplit();
error RentalUpfrontTooHigh(uint256 upfront, uint256 max);
/// @notice A reservation names one Send ID or one Send Squad, not both, and never the lister.
error RentalBadReservation();
/// @notice The Send Squad of a reservation could not be read (no such squad, or the squads module is missing).
error RentalSquadUnreadable(uint256 squad);
error RentalNoSuchRental(uint256 id);
error RentalNotOpen(uint256 id);
error RentalNotRunning(uint256 id);
error RentalNotLister(uint256 id, uint256 account);
/// @notice A lister doesn't rent their own Sendling.
error RentalOwnListing(uint256 id);
/// @notice The terms changed since the renter read them (the lister cancelled and relisted, or the id is wrong).
error RentalTermsChanged(uint256 id);
/// @notice The listing is reserved for another Send ID or for a Send Squad the renter is not a verified member of.
error RentalReserved(uint256 id, uint256 account);
/// @notice A Send ID runs at most `max` rentals at once.
error RentalTooMany(uint256 account, uint256 max);
/// @notice Only the lister, the renter, the partner or the payout Send ID claims.
error RentalNotParty(uint256 id, uint256 account);
/// @notice The renter ends it any time; the lister once the period is over; anyone once the grace is over too.
error RentalNotEndable(uint256 id, uint64 until, uint64 endableBy);
/// @notice No offer to extend matches (none open, it expired, or its terms differ from what the renter restated).
error RentalNoExtension(uint256 id);
error RentalBadExtension();
error RentalNotRenter(uint256 id, uint256 account);
error RentalNothingOwed(uint256 account);
error RentalBadConfig();
error RentalZeroAddress();
/// @notice The escrow holds nothing of this id outside rentals and what Send IDs are owed.
error RentalNothingToSweep(uint256 id);
/// @notice A Sendling wearing a borrowed copy isn't listed: the loan could pull it off a rented Sendling (take it
///         off, or return the loan, first).
error RentalWearsBorrowed(uint256 sendlingId, uint256 slots);
/// @notice The renter of a rental doesn't take the listing that rental's end put up again (so one renter can't keep
///         it for ever). Auto-relist keeps the Sendling in escrow between renters; the lister stops it with
///         `rentalSetAutoRelist(id, false)`.
error RentalRetake(uint256 id, uint256 account);

/// @notice Events of Borrow a Buddy.
interface IRentalEvents {
    event RentalListed(
        uint256 indexed rentalId, uint256 indexed sendlingId, uint256 indexed lister, address holder, RentalTerms terms, uint256 previous
    );
    event RentalCancelled(uint256 indexed rentalId, uint256 indexed by, bool byOwner);
    event RentalTaken(
        uint256 indexed rentalId, uint256 indexed sendlingId, uint256 indexed renter, uint256 upfront, uint64 until, uint256 fuelStart
    );
    /// @notice `earned` Fuel of the rental was shared out: what each party got.
    event RentalClaimed(uint256 indexed rentalId, uint256 earned, uint256 toLister, uint256 toRenter, uint256 toPartner);
    /// @notice A share went to the escrow for a Send ID with no wallet; `rentalCollect` pays it out later.
    event RentalOwed(uint256 indexed account, uint256 indexed rentalId, uint256 amount);
    event RentalCollected(uint256 indexed account, address indexed wallet, uint256 amount);
    /// @notice `by` is the Send ID that ended it (0 = someone with none). `fuelSettled` is false only when the
    ///         Sendlings module was missing, so nothing could be shared out. `relistedAs` is its relisting (0 = none).
    event RentalEnded(uint256 indexed rentalId, uint256 indexed by, bool fuelSettled, uint256 relistedAs);
    /// @notice The lister offers `extraPeriod` more for `price` SEND until `expiresAt` (extraPeriod 0: offer withdrawn).
    event RentalExtendOffered(uint256 indexed rentalId, uint32 extraPeriod, uint256 price, uint64 expiresAt);
    event RentalExtended(uint256 indexed rentalId, uint32 extraPeriod, uint256 price, uint64 until);
    /// @notice The lister turned auto-relist on or off for an open listing or a running rental.
    event RentalAutoRelistSet(uint256 indexed rentalId, bool on);
    event RentalConfigSet(uint16 maxLive, uint32 grace);
    event RentalSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/**
 * @title LibRental
 * @notice State of Borrow a Buddy (`rental`, contracts/sendlings/RENTAL.md): a Sendling's holder lists its PLAY for
 *         rent, never its ownership. The Sendling waits in the module's ledger escrow from listing to the end, so
 *         while it is listed or rented it can't be sold, offered, pledged or pooled. A renter (a Send ID) restates
 *         the terms, pays the upfront SEND straight to the lister, and the Sendlings module is told who plays it and
 *         until when (`sendlingSetRenter`). The Fuel the Sendling earns during the rental (and only that: its
 *         all-time Fuel is read when taken, `sendlingFuelEarnedOf`) is shared [lister, renter, partner] through
 *         `sendlingFuelPay`.
 * @dev    The Sendlings module is reached only through ISendlings.sol self-calls. It is required for listing,
 *         taking, claiming and extending (they revert clearly without it); ending never needs it: when its hooks
 *         are missing from the diamond, the Sendling still goes back and the end says nothing was shared out.
 *         The escrow holds the listed and rented Sendlings and `owedTotal` SEND (shares paid for Send IDs that had
 *         no wallet at the time).
 */
library LibRental {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.rental")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xa75bc47be67058c3b604e6c69b99b29ca237fdf8f4b5c6f69982915e9fa23d00;

    /// @dev Pause key, reentrancy lock and escrow of the module.
    bytes32 internal constant MODULE = "sendlings.rental";

    uint32 internal constant MIN_PERIOD = 1 hours;
    uint32 internal constant MAX_PERIOD = 30 days;
    uint16 internal constant DEFAULT_MAX_LIVE = 3;
    uint16 internal constant MAX_LIVE_CAP = 25;
    uint32 internal constant DEFAULT_GRACE = 1 days;
    uint32 internal constant MIN_GRACE = 1 hours;
    uint32 internal constant MAX_GRACE = 7 days;
    /// @dev The whole $SEND supply in units: an upfront or extension price above it is a typo.
    uint256 internal constant MAX_UPFRONT = 10_000_000_000e18;
    /// @dev Gas the reservation's squad read (and the adoption read) may use.
    uint256 internal constant SQUAD_READ_GAS = 300_000;

    /// @dev rhSquadMember(uint256,uint256) of rhCommunity's RhSquadViewFacet: (account, member, verified, role,
    ///      joinedAt, checkedAt), six static words.
    bytes4 internal constant SQUAD_MEMBER_SELECTOR = bytes4(keccak256("rhSquadMember(uint256,uint256)"));
    /// @dev rhSquadCanCall(uint256,uint256): a verified member who passes the squad's gate NOW (not a stored bit).
    bytes4 internal constant SQUAD_NOW_SELECTOR = bytes4(keccak256("rhSquadCanCall(uint256,uint256)"));
    /// @dev The live gate read: up to six bounded token reads of 60k each (totalSupply + five wallets) and the books.
    uint256 internal constant SQUAD_NOW_GAS = 500_000;
    /// @dev The wardrobe's wardrobeStateOf (its borrowed slots), read before a Sendling is listed.
    bytes4 internal constant WARDROBE_STATE_SELECTOR = bytes4(keccak256("wardrobeStateOf(uint256)"));

    struct Rental {
        // slot 0
        uint64 lister;
        uint64 renter;
        uint64 listedAt;
        uint8 status;
        // slot 1
        address holder;
        uint64 startedAt;
        // slot 2
        uint64 until;
        uint64 endedAt;
        uint64 extExpiresAt;
        uint32 extPeriod;
        uint256 sendlingId;
        uint256 previous;
        uint256 next;
        uint256 fuelStart;
        uint256 fuelSettled;
        uint256 extPrice;
        uint256 toLister;
        uint256 toRenter;
        uint256 toPartner;
        RentalTerms terms;
    }

    /// @custom:storage-location erc7201:send.sendlings.rental
    struct Storage {
        bool initialized;
        uint16 maxLive;
        uint32 grace;
        uint256 count;
        mapping(uint256 => Rental) rentals;
        mapping(uint256 => uint256) ofSendling; // Sendling id => its open or running rental (0 = none)
        mapping(uint256 => uint256) live; // renter Send ID => rentals it runs now
        uint256[] active; // open and running rental ids
        mapping(uint256 => uint256) activeSlot; // rental id => index in `active` + 1
        mapping(uint256 => uint256) owed; // Send ID => SEND held for it (it had no wallet when paid)
        uint256 owedTotal;
        uint256 taken;
        uint256 upfrontPaid;
        uint256 fuelSplit;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The keyless ledger account that holds listed and rented Sendlings (and owed SEND).
    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function rental(uint256 id) internal view returns (Rental storage r) {
        r = s().rentals[id];
        if (r.status == 0) revert RentalNoSuchRental(id);
    }

    function maxLive() internal view returns (uint256 v) {
        v = s().maxLive;
        if (v == 0) v = DEFAULT_MAX_LIVE;
    }

    function grace() internal view returns (uint32 v) {
        v = s().grace;
        if (v == 0) v = DEFAULT_GRACE;
    }

    /// @notice From when anyone may end a running rental: its end plus the grace.
    function endableBy(Rental storage r) internal view returns (uint64) {
        return r.until + grace();
    }

    /// @notice The Send ID that gets the lister's share.
    function payoutOf(Rental storage r) internal view returns (uint256) {
        return r.terms.payout == 0 ? r.lister : r.terms.payout;
    }

    /// @notice A Send ID's primary wallet (0 when it has none: its shares wait in the escrow).
    function walletOf(uint256 account) internal view returns (address) {
        return LibRhAccounts.s().accounts[account].primary;
    }

    function hashTerms(RentalTerms memory t) internal pure returns (bytes32) {
        return keccak256(abi.encode(t));
    }

    // ------------------------------------------------------------------
    // the Sendlings module (ISendlings.sol, self-calls)
    // ------------------------------------------------------------------

    function served(bytes4 selector) internal view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress != address(0);
    }

    /// @notice Does the diamond serve every Sendlings hook a rental needs?
    function sendlingsLive() internal view returns (bool) {
        return served(ISendlingView.sendlingFuelEarnedOf.selector) && served(ISendlingHooks.sendlingSetRenter.selector)
            && served(ISendlingHooks.sendlingFuelPay.selector);
    }

    function requireSendlings() internal view {
        if (!sendlingsLive()) revert RentalNoSendlingModule();
    }

    /// @notice Refuses anything but an adopted Sendling, asked of the Sendlings module (`sendlingAdoptedOf`, by a
    ///         bounded staticcall): an answer that is missing, reverting or not a strict bool refuses too.
    function requireAdopted(uint256 sendlingId) internal view {
        (bool ok, bytes memory ret) = address(this).staticcall{gas: SQUAD_READ_GAS}(
            abi.encodeWithSelector(ISendlingView.sendlingAdoptedOf.selector, sendlingId)
        );
        if (!ok || ret.length != 32) revert RentalAdoptionUnreadable(sendlingId);
        uint256 word = abi.decode(ret, (uint256));
        if (word > 1) revert RentalAdoptionUnreadable(sendlingId);
        if (word == 0) revert RentalNotAdopted(sendlingId);
    }

    function fuelEarned(uint256 sendlingId) internal view returns (uint256) {
        return ISendlingView(address(this)).sendlingFuelEarnedOf(sendlingId);
    }

    /// @notice Fuel earned since the last settlement, for the views: 0 when the module can't say.
    function pending(Rental storage r) internal view returns (uint256) {
        if (r.status != RENTAL_RUNNING || !sendlingsLive()) return 0;
        try ISendlingView(address(this)).sendlingFuelEarnedOf(r.sendlingId) returns (uint256 total) {
            return total > r.fuelSettled ? total - r.fuelSettled : 0;
        } catch {
            return 0;
        }
    }

    // ------------------------------------------------------------------
    // reservations
    // ------------------------------------------------------------------

    /// @notice Is `account` a verified member of Send Squad `squad`? `ok` is false when the squad can't be read.
    function squadMember(uint256 squad, uint256 account) internal view returns (bool ok, bool member) {
        (bool success, bytes memory ret) =
            address(this).staticcall{gas: SQUAD_READ_GAS}(abi.encodeWithSelector(SQUAD_MEMBER_SELECTOR, squad, account));
        if (!success || ret.length < 192) return (false, false);
        (, bool isMember, bool verified,,,) = abi.decode(ret, (uint256, bool, bool, uint8, uint64, uint64));
        return (true, isMember && verified);
    }

    /// @notice Is `account` a member of `squad` who passes its gate now (rhSquadCanCall: re-checked live, never a
    ///         stored "verified" bit, which stays set until someone rechecks)? `ok` false when the read fails.
    function squadMemberNow(uint256 squad, uint256 account) internal view returns (bool ok, bool member) {
        (bool success, bytes memory ret) =
            address(this).staticcall{gas: SQUAD_NOW_GAS}(abi.encodeWithSelector(SQUAD_NOW_SELECTOR, squad, account));
        if (!success || ret.length != 32) return (false, false);
        return (true, abi.decode(ret, (bool)));
    }

    /// @notice May `account` take listing `r` under its reservation?
    function mayTake(Rental storage r, uint256 account) internal view returns (bool) {
        if (r.terms.reservedFor != 0) return account == r.terms.reservedFor;
        if (r.terms.reservedSquad != 0) {
            (bool ok, bool member) = squadMemberNow(r.terms.reservedSquad, account);
            if (!ok) revert RentalSquadUnreadable(r.terms.reservedSquad);
            return member;
        }
        return true;
    }

    /// @notice How many of the Sendling's slots hold a borrowed copy (the wardrobe's `wardrobeStateOf`; 0 without a
    ///         wardrobe, every slot when one is in but doesn't answer).
    function borrowedSlots(uint256 sendlingId) internal view returns (uint256) {
        if (!served(WARDROBE_STATE_SELECTOR)) return 0;
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: SQUAD_READ_GAS}(abi.encodeWithSelector(WARDROBE_STATE_SELECTOR, sendlingId));
        if (!ok || ret.length != 64) return type(uint256).max;
        (, uint256 n) = abi.decode(ret, (uint64, uint256));
        return n;
    }

    // ------------------------------------------------------------------
    // the active set
    // ------------------------------------------------------------------

    function addActive(uint256 id) internal {
        Storage storage st = s();
        st.active.push(id);
        st.activeSlot[id] = st.active.length;
    }

    function removeActive(uint256 id) internal {
        Storage storage st = s();
        uint256 slot = st.activeSlot[id];
        uint256 last = st.active[st.active.length - 1];
        st.active[slot - 1] = last;
        st.activeSlot[last] = slot;
        st.active.pop();
        delete st.activeSlot[id];
    }

    /// @notice Closes open listing `id` as cancelled (by its lister, or the owner) and gives the Sendling back to
    ///         the wallet it came from, last.
    function cancel(uint256 id, Rental storage r, uint256 by, bool byOwner) internal {
        r.status = RENTAL_CANCELLED;
        r.endedAt = uint64(block.timestamp);
        delete s().ofSendling[r.sendlingId];
        removeActive(id);
        LibLedger.move(escrow(), r.holder, r.sendlingId, 1);
        emit IRentalEvents.RentalCancelled(id, by, byOwner);
    }

    function info(uint256 id) internal view returns (RentalView memory v) {
        Rental storage r = s().rentals[id];
        if (r.status == 0) return v;
        v.id = id;
        v.status = r.status;
        v.sendlingId = r.sendlingId;
        v.lister = r.lister;
        v.holder = r.holder;
        v.renter = r.renter;
        v.terms = r.terms;
        v.listedAt = r.listedAt;
        v.startedAt = r.startedAt;
        v.until = r.until;
        if (r.until != 0) v.endableBy = endableBy(r);
        v.endedAt = r.endedAt;
        v.fuelStart = r.fuelStart;
        v.fuelSettled = r.fuelSettled;
        v.fuelPending = pending(r);
        v.toLister = r.toLister;
        v.toRenter = r.toRenter;
        v.toPartner = r.toPartner;
        v.extPeriod = r.extPeriod;
        v.extPrice = r.extPrice;
        v.extExpiresAt = r.extExpiresAt;
        v.previous = r.previous;
        v.next = r.next;
    }
}
