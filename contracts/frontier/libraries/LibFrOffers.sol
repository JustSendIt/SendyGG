// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "../../kingdoms/libraries/LibKdHero.sol";
import {LibSendlingIds} from "../../sendlings/libraries/LibSendlingIds.sol";
import {ISendlingView, IWardrobeView} from "../../sendlings/interfaces/ISendlings.sol";
import {LibFrBazaar} from "./LibFrBazaar.sol";

/// @notice What an item offer asks of the item when it is accepted (all zero: nothing). A hero's offer may ask a
///         level and the gear it wears; a Sendling's a level, a Shine Score, Friendship, its outfit, its pocket and its
///         Fuel. Nothing else carries one. Exact pins are only for what the holder alone changes (worn gear, the
///         outfit, the pocket); anything that grows (level from XP, Fuel) is a minimum, so nobody can break a sale by
///         adding to it. A Sendling's condition sees only what travels with it to the buyer: its own worn pieces and
///         Season items (`IWardrobeView.wardrobeKeptOf`, never a borrowed copy, which its loan can pull back) and the
///         Shine of those (`ISendlingView.sendlingKeptShineOf`). An offer on a Toy Box or Sendling also pins the stage
///         it was placed at (sealed, opening, opened, adopted): nobody opens a box and sells only the bad rolls.
struct OffersCondition {
    uint256 minLevel; // a hero's or a Sendling's level, at least
    uint256 minShine; // a Sendling's Shine Score of what travels with it (sendlingKeptShineOf), at least
    uint256 minFriendship; // a Sendling's Friendship, at least
    bytes32 gearHash; // a hero's worn gear exactly: keccak256(abi.encode(uint256[7] gear)) (0 = any)
    bytes32 outfitHash; // a Sendling's outfit exactly: keccak256(abi.encode(IWardrobeView.wardrobeKeptOf(id))) (0 = any)
    uint256 minFuel; // a Sendling's Fuel now (its SEND stake, sendlingFuelOf), at least
    bytes32 pocketHash; // a Sendling's pocket exactly: keccak256 of sendlingPocketOf(id)'s answer (0 = any; offersPocketHash)
}

/// @notice One offer as the game shows it.
struct OfferView {
    uint256 id;
    uint8 kind; // OFFER_ITEM or OFFER_STACK
    uint8 status; // OFFER_OPEN, OFFER_FILLED, OFFER_CANCELLED, OFFER_REFUNDED (expired or moot) or OFFER_REPLACED
    uint256 bidder; // the bidder's Send ID
    address wallet; // the bidder's wallet that paid: the item and any refund go there
    uint256 tokenId;
    uint256 currency; // ledger id 1 (ETH) or 2 (SEND)
    uint256 price; // an item offer's whole price; a stack offer's price for each unit
    uint256 amount; // units still wanted (an open item offer: 1)
    uint256 filled; // units bought so far
    uint256 held; // what the escrow holds for it now
    uint256 feeBps; // what an accept pays now: the lower of the Bazaar's fee when placed and today's
    uint64 placedAt;
    uint64 expiresAt;
    uint64 closedAt;
    bool expired;
    OffersCondition condition;
    uint8 stage; // a Toy Box's or Sendling's stage when the offer was placed (0: not a Sendling id); an accept needs it
}

/// @notice How accepting an offer (or a part of a stack offer) would split the money now.
struct OffersQuoteView {
    uint256 currency;
    uint256 price; // what the bidder pays out of the escrow
    uint256 fee; // the Bazaar's platform fee, out of the price
    address referrer; // the bidder's referrer, if it earns a cut now
    uint256 referralCut;
    uint256 toTreasury;
    uint256 sellerGets;
}

/// @notice How a part-buy of a Bazaar lot would go now.
struct OffersPartQuoteView {
    uint256 cost; // what the buyer pays for `amount`
    uint256 unitPrice; // the cost per unit, rounded up (what maxUnitPrice must reach)
    uint256 fee;
    address referrer;
    uint256 referralCut;
    uint256 toTreasury;
    uint256 sellerGets;
    uint256 restAmount; // what stays listed
    uint256 restPrice; // its new total price
}

struct OffersConfigView {
    address escrow;
    uint256 feeBps; // the Bazaar's fee today (offers pay it, as a Bazaar buy does)
    uint256 maxLife; // the longest an offer may stand
    uint256 maxOpenPerBidder;
    uint256 maxBatch; // listings in one offersBuyMany
    uint256 count; // offers ever placed
    uint256 openCount;
    uint256 heldSend; // SEND the escrow holds for open offers
    uint256 heldEth;
    uint256 fills; // accepts, whole and partial
    uint256 volumeSend; // what accepted offers paid
    uint256 volumeEth;
    uint256 feesSend; // the platform fees of accepted offers, referral cuts included
    uint256 feesEth;
    uint256 partBuys; // Bazaar lots bought in part
    uint256 batchBuys; // offersBuyMany calls
    uint256 giftBuys; // offersBuyFor calls
}

uint8 constant OFFER_ITEM = 1;
uint8 constant OFFER_STACK = 2;

uint8 constant OFFER_OPEN = 1;
uint8 constant OFFER_FILLED = 2;
uint8 constant OFFER_CANCELLED = 3;
uint8 constant OFFER_REFUNDED = 4;
uint8 constant OFFER_REPLACED = 5;

error OffersAlreadyInitialized();
error OffersBadCurrency(uint256 currency);
/// @notice An item offer is for one unique item the Bazaar sells (a hero, a gear piece, a drop NFT or a Sendling).
error OffersNotAnItem(uint256 tokenId);
/// @notice A stack offer is for one of the Bazaar's lot kinds (an item, a treasure, a season item).
error OffersNotAStack(uint256 tokenId);
error OffersNoSuchItem(uint256 tokenId);
/// @notice A Send ID doesn't bid on what one of its own wallets holds.
error OffersOwnItem(uint256 tokenId);
error OffersBadAmount();
/// @notice An offer stands for between a minute and a year.
error OffersBadExpiry(uint64 expiresAt);
/// @notice Only heroes (level, gear) and Sendlings (level, Shine, Friendship) carry a condition.
error OffersBadCondition();
/// @notice A Send ID keeps at most this many offers open at once.
error OffersTooManyOpen(uint256 account, uint256 max);
error OffersNoSuchOffer(uint256 id);
error OffersNotOpen(uint256 id);
error OffersExpired(uint256 id, uint64 expiresAt);
/// @notice What the seller restated is not the offer (it was replaced, or the id is wrong).
error OffersTermsChanged(uint256 id);
/// @notice Only a wallet holding the item in its own balance accepts: never one listed, lent, rented or pledged
///         (it sits in that module's escrow).
error OffersNotHolder(uint256 tokenId, address caller);
/// @notice A Send ID doesn't accept its own offer.
error OffersOwnOffer(uint256 id);
/// @notice The item does not meet the offer's condition now.
error OffersConditionNotMet(uint256 id);
/// @notice The condition can't be checked: the Sendlings module is missing or did not answer.
error OffersConditionUnreadable(uint256 id);
/// @notice The Toy Box or Sendling is not at the stage the offer was placed at (it was opened, settled or adopted
///         since): the bid was for what it was then.
error OffersStageChanged(uint256 id, uint8 placed, uint8 now_);
/// @notice The item is not at the stage the bidder was shown (`expected`, what `offersPlaceItem` was given): a Toy Box
///         opened, settled or adopted after the bidder looked (V19 of the 27fd58f check). 0 for an item that is no Toy
///         Box or Sendling.
error OffersStageNotShown(uint256 tokenId, uint8 expected, uint8 now_);
/// @notice A Toy Box being opened (stage 2) takes no offer and is never sold into one: from the block after its
///         commit its seed is known, so its holder would sell only the poor rolls. Bid once it is settled (stage 3:
///         its ten choices show) or before it is opened.
error OffersBoxOpening(uint256 tokenId);
error OffersNotBidder(uint256 id, uint256 account);
/// @notice Anyone refunds an offer once it expired (or its bidder already holds the item); before that only its bidder cancels.
error OffersNotRefundable(uint256 id);
/// @notice A part-buy is of a Bazaar lot (a stackable item listed with an amount).
error OffersNotALot(uint256 listingId);
/// @notice The part left listed would cost nothing: buy the whole lot instead.
error OffersRestTooCheap(uint256 listingId);
/// @notice The cost per unit is above what the buyer agreed to.
error OffersUnitPriceAboveMax(uint256 unitPrice, uint256 maxUnitPrice);
error OffersBatchTooLarge(uint256 size, uint256 max);
error OffersLengthMismatch();
/// @notice A Send ID with no wallet can't be delivered to.
error OffersNoWallet(uint256 account);
error OffersZeroAddress();
error OffersNothingToSweep(uint256 id);

/// @notice Events of Bazaar Offers.
interface IOffersEvents {
    event OffersItemPlaced(
        uint256 indexed offerId,
        uint256 indexed bidder,
        uint256 indexed tokenId,
        uint256 currency,
        uint256 price,
        uint64 expiresAt,
        OffersCondition condition,
        uint256 replaced
    );
    event OffersStackPlaced(
        uint256 indexed offerId,
        uint256 indexed bidder,
        uint256 indexed tokenId,
        uint256 amount,
        uint256 currency,
        uint256 unitPrice,
        uint64 expiresAt
    );
    /// @notice An offer was accepted (an item offer whole, a stack offer for `amount` units, `left` still wanted).
    event OffersAccepted(
        uint256 indexed offerId,
        address indexed seller,
        address indexed buyer,
        uint256 amount,
        uint256 price,
        uint256 fee,
        address referrer,
        uint256 referralCut,
        uint256 left
    );
    /// @notice An offer closed without a sale: `status` OFFER_CANCELLED, OFFER_REFUNDED or OFFER_REPLACED, and
    ///         `refund` went back to the bidder's wallet. `by` is who closed it (the bidder, anyone, or the owner).
    event OffersClosed(uint256 indexed offerId, uint8 status, uint256 refund, address indexed by);
    /// @notice `amount` of Bazaar lot `listingId` bought: what it cost and how that was split, and what stays
    ///         listed at what price (`part.restAmount`, `part.restPrice`).
    event OffersPartBought(
        uint256 indexed listingId, address indexed buyer, address indexed seller, uint256 amount, OffersPartQuoteView part
    );
    /// @notice `payer` bought Bazaar listing `listingId` for Send ID `toAccount`, delivered to its wallet `to`.
    event OffersBoughtFor(uint256 indexed listingId, address indexed payer, uint256 indexed toAccount, address to);
    event OffersSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/**
 * @title LibFrOffers
 * @notice State of Bazaar Offers (`offers`, contracts/frontier/OFFERS.md): bids on the Bazaar's items. An item
 *         offer bids on one unique item (a hero, a gear piece, a drop NFT, a Sendling), a stack offer on units of a
 *         stackable one; the bid waits in this module's escrow until the holder accepts, the bidder cancels, or it
 *         expires (then anyone refunds it, to the bidder). An accept pays exactly what a Bazaar buy of the same
 *         price pays: the Bazaar's platform fee (the lower of its fee when the offer was placed and today's) out
 *         of the price, the bidder's referrer its share of the fee, the treasury the rest, the seller the remainder.
 * @dev    The fee and the referral read are the Bazaar's own (`LibFrBazaar.s().feeBps`, `LibFrBazaar.referralCut`).
 *         The escrow holds exactly `held[currency]` for the open offers and never an item.
 */
library LibFrOffers {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.offers")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd7900971e02b97d2c01aa358652bb74b6f01318f282924e6e2acbba533b27d00;

    /// @dev Pause key, reentrancy lock and escrow of the module.
    bytes32 internal constant MODULE = "frontier.offers";

    uint256 internal constant BPS = 10_000;
    uint256 internal constant MIN_LIFE = 1 minutes;
    uint256 internal constant MAX_LIFE = 365 days;
    uint256 internal constant MAX_OPEN_PER_BIDDER = 50;
    uint256 internal constant MAX_BATCH = 10;
    /// @dev Gas each Sendling condition read may use.
    uint256 internal constant CONDITION_READ_GAS = 500_000;
    /// @dev The Sendlings module's own view of a Sendling's Fuel now (not in ISendlings.sol), read by selector.
    bytes4 internal constant FUEL_OF_SELECTOR = bytes4(keccak256("sendlingFuelOf(uint256)"));
    /// @dev The sendlingPocket module's list of a Sendling's tokens, read by selector (the module is optional).
    bytes4 internal constant POCKET_OF_SELECTOR = bytes4(keccak256("sendlingPocketOf(uint256)"));

    struct Offer {
        // slot 0
        uint64 bidder;
        uint8 kind;
        uint8 status;
        uint16 feeBps;
        uint64 placedAt;
        uint64 expiresAt;
        // slot 1
        address wallet;
        uint64 closedAt;
        uint256 tokenId;
        uint256 currency;
        uint256 price;
        uint256 amount;
        uint256 filled;
        uint256 held;
        OffersCondition condition;
        uint8 stage; // a Sendling id's stage when placed (0: not a Sendling id)
    }

    /// @custom:storage-location erc7201:send.frontier.offers
    struct Storage {
        bool initialized;
        uint256 count;
        mapping(uint256 => Offer) offers;
        mapping(uint256 => mapping(uint256 => uint256)) liveItem; // bidder Send ID => token id => its open item offer
        mapping(uint256 => uint256[]) openOfToken; // token id => open offer ids
        mapping(uint256 => uint256) tokenSlot; // offer id => index in openOfToken + 1
        mapping(uint256 => uint256[]) openOfBidder; // bidder Send ID => open offer ids
        mapping(uint256 => uint256) bidderSlot; // offer id => index in openOfBidder + 1
        mapping(uint256 => uint256) held; // currency => what open offers hold
        uint256 openCount;
        uint256 fills;
        uint256 volumeSend;
        uint256 volumeEth;
        uint256 feesSend;
        uint256 feesEth;
        uint256 partBuys;
        uint256 batchBuys;
        uint256 giftBuys;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function offer(uint256 id) internal view returns (Offer storage o) {
        o = s().offers[id];
        if (o.status == 0) revert OffersNoSuchOffer(id);
    }

    function openOffer(uint256 id) internal view returns (Offer storage o) {
        o = offer(id);
        if (o.status != OFFER_OPEN) revert OffersNotOpen(id);
    }

    function expired(Offer storage o) internal view returns (bool) {
        return block.timestamp >= o.expiresAt;
    }

    /// @notice The fee an accept pays now: the Bazaar's fee when the offer was placed, or today's if lower.
    function feeBpsOf(Offer storage o) internal view returns (uint256) {
        uint256 now_ = LibFrBazaar.s().feeBps;
        return o.feeBps < now_ ? o.feeBps : now_;
    }

    /// @notice The unique items an item offer bids on: the Bazaar's unique kinds (heroes, gear, drop NFTs, which
    ///         include the Sendlings). Never a staking position.
    function isItem(uint256 tokenId) internal pure returns (bool) {
        uint8 k = LibLedger.kindOf(tokenId);
        return k == LibLedger.KIND_HERO || k == LibLedger.KIND_GEAR || k == LibLedger.KIND_DROP;
    }

    /// @notice How an accept of `price` from offer `o` splits it now, exactly as `bazaarBuy` splits a price.
    function quote(Offer storage o, uint256 price) internal view returns (OffersQuoteView memory q) {
        q.currency = o.currency;
        q.price = price;
        q.fee = (price * feeBpsOf(o)) / BPS;
        (q.referrer, q.referralCut) = LibFrBazaar.referralCut(o.wallet, q.fee);
        q.toTreasury = q.fee - q.referralCut;
        q.sellerGets = price - q.fee;
    }

    /// @notice How buying `amount` of open Bazaar lot `l` (listing `listingId`) would go now for `buyer`: the rest
    ///         keeps its exact share of the price rounded down, so the buyer pays the pro-rata cost rounded up.
    function partQuote(uint256 listingId, LibFrBazaar.Listing storage l, uint256 amount, address buyer)
        internal
        view
        returns (OffersPartQuoteView memory q)
    {
        uint256 lot = l.amount;
        if (lot == 0 || !LibFrBazaar.isLotKind(LibLedger.kindOf(l.tokenId))) revert OffersNotALot(listingId);
        if (amount == 0 || amount > lot) revert OffersBadAmount();
        if (amount == lot) {
            q.cost = l.price;
        } else {
            q.restAmount = lot - amount;
            q.restPrice = (l.price * q.restAmount) / lot;
            if (q.restPrice == 0) revert OffersRestTooCheap(listingId);
            q.cost = l.price - q.restPrice;
        }
        q.unitPrice = (q.cost + amount - 1) / amount;
        q.fee = (q.cost * LibFrBazaar.feeBpsOf(l)) / LibFrBazaar.BPS;
        (q.referrer, q.referralCut) = LibFrBazaar.referralCut(buyer, q.fee);
        q.toTreasury = q.fee - q.referralCut;
        q.sellerGets = q.cost - q.fee;
    }

    // ------------------------------------------------------------------
    // conditions
    // ------------------------------------------------------------------

    function isEmpty(OffersCondition memory c) internal pure returns (bool) {
        return c.minLevel == 0 && c.minShine == 0 && c.minFriendship == 0 && c.gearHash == bytes32(0)
            && c.outfitHash == bytes32(0) && c.minFuel == 0 && c.pocketHash == bytes32(0);
    }

    /// @notice Refuses a condition the item's kind can't carry.
    function checkConditionShape(uint256 tokenId, OffersCondition memory c) internal pure {
        if (isEmpty(c)) return;
        if (LibLedger.kindOf(tokenId) == LibLedger.KIND_HERO) {
            if (c.minShine != 0 || c.minFriendship != 0 || c.outfitHash != bytes32(0) || c.minFuel != 0 || c.pocketHash != bytes32(0)) {
                revert OffersBadCondition();
            }
        } else if (LibSendlingIds.isSendling(tokenId)) {
            if (c.gearHash != bytes32(0)) revert OffersBadCondition();
        } else {
            revert OffersBadCondition();
        }
    }

    /// @notice A hero's worn gear as an offer's `gearHash` reads it.
    function gearHashOf(uint256 heroId) internal view returns (bytes32) {
        uint256[7] memory gear = LibKdHero.s().heroes[heroId].gear;
        return keccak256(abi.encode(gear));
    }

    /// @notice A Sendling's outfit as an offer's `outfitHash` reads it: the hash of the sixteen ids the wardrobe
    ///         reports travel with it (`wardrobeKeptOf`: its own pieces and Season items; a borrowed copy's slots are
    ///         0). `readable` is false when the wardrobe is missing or does not answer.
    function outfitHashOf(uint256 sendlingId) internal view returns (bool readable, bytes32 hash) {
        (bool ok, bytes memory ret) = address(this).staticcall{gas: CONDITION_READ_GAS}(
            abi.encodeWithSelector(IWardrobeView.wardrobeKeptOf.selector, sendlingId)
        );
        if (!ok || ret.length != 512) return (false, bytes32(0));
        return (true, keccak256(ret));
    }

    /// @notice A Sendling's pocket as an offer's `pocketHash` reads it: the hash of the sendlingPocket module's
    ///         answer for it (its tokens and amounts, in its order). `readable` false without that module.
    function pocketHashOf(uint256 sendlingId) internal view returns (bool readable, bytes32 hash) {
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: CONDITION_READ_GAS}(abi.encodeWithSelector(POCKET_OF_SELECTOR, sendlingId));
        if (!ok || ret.length < 64) return (false, bytes32(0));
        return (true, keccak256(ret));
    }

    /// @dev ISendlingView.sendlingStageOf's "opening": a box whose seed may already be known.
    uint8 internal constant STAGE_OPENING = 2;

    /// @notice A Toy Box's or Sendling's stage now (ISendlingView.sendlingStageOf); `readable` false without the
    ///         Sendlings module.
    function stageOf(uint256 tokenId) internal view returns (bool readable, uint8 stage) {
        try ISendlingView(address(this)).sendlingStageOf{gas: CONDITION_READ_GAS}(tokenId) returns (uint8 st) {
            return (true, st);
        } catch {
            return (false, 0);
        }
    }

    /// @notice A Sendling's Fuel now, from the Sendlings module's `sendlingFuelOf`; `readable` false without it.
    function fuelOf(uint256 sendlingId) internal view returns (bool readable, uint256 fuel) {
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: CONDITION_READ_GAS}(abi.encodeWithSelector(FUEL_OF_SELECTOR, sendlingId));
        if (!ok || ret.length != 32) return (false, 0);
        return (true, abi.decode(ret, (uint256)));
    }

    /// @notice Does the item meet offer `id`'s condition now? `readable` is false when the Sendlings module (or the
    ///         wardrobe, for an outfit) can't answer: missing, or it reverted.
    function conditionMet(Offer storage o) internal view returns (bool readable, bool met) {
        OffersCondition memory c = o.condition;
        if (isEmpty(c)) return (true, true);
        uint256 tokenId = o.tokenId;
        if (LibLedger.kindOf(tokenId) == LibLedger.KIND_HERO) {
            uint256 heroId = LibLedger.subOf(tokenId);
            if (LibKdHero.s().heroes[heroId].level < c.minLevel) return (true, false);
            if (c.gearHash != bytes32(0) && gearHashOf(heroId) != c.gearHash) return (true, false);
            return (true, true);
        }
        return sendlingMet(tokenId, c);
    }

    function sendlingMet(uint256 tokenId, OffersCondition memory c) private view returns (bool readable, bool met) {
        ISendlingView v = ISendlingView(address(this));
        if (c.minLevel != 0) {
            try v.sendlingLevelOf{gas: CONDITION_READ_GAS}(tokenId) returns (uint256, uint256 level) {
                if (level < c.minLevel) return (true, false);
            } catch {
                return (false, false);
            }
        }
        if (c.minShine != 0) {
            try v.sendlingKeptShineOf{gas: CONDITION_READ_GAS}(tokenId) returns (uint256 shine) {
                if (shine < c.minShine) return (true, false);
            } catch {
                return (false, false);
            }
        }
        if (c.minFriendship != 0) {
            try v.sendlingFriendshipOf{gas: CONDITION_READ_GAS}(tokenId) returns (uint256 friendship) {
                if (friendship < c.minFriendship) return (true, false);
            } catch {
                return (false, false);
            }
        }
        if (c.outfitHash != bytes32(0)) {
            (bool ok, bytes32 hash) = outfitHashOf(tokenId);
            if (!ok) return (false, false);
            if (hash != c.outfitHash) return (true, false);
        }
        if (c.minFuel != 0) {
            (bool ok, uint256 fuel) = fuelOf(tokenId);
            if (!ok) return (false, false);
            if (fuel < c.minFuel) return (true, false);
        }
        if (c.pocketHash != bytes32(0)) {
            (bool ok, bytes32 hash) = pocketHashOf(tokenId);
            if (!ok) return (false, false);
            if (hash != c.pocketHash) return (true, false);
        }
        return (true, true);
    }

    // ------------------------------------------------------------------
    // the open sets
    // ------------------------------------------------------------------

    function addOpen(uint256 id, uint256 tokenId, uint256 bidder) internal {
        Storage storage st = s();
        st.openOfToken[tokenId].push(id);
        st.tokenSlot[id] = st.openOfToken[tokenId].length;
        st.openOfBidder[bidder].push(id);
        st.bidderSlot[id] = st.openOfBidder[bidder].length;
        st.openCount += 1;
    }

    function removeOpen(uint256 id, uint256 tokenId, uint256 bidder) internal {
        Storage storage st = s();
        _remove(st.openOfToken[tokenId], st.tokenSlot, id);
        _remove(st.openOfBidder[bidder], st.bidderSlot, id);
        st.openCount -= 1;
    }

    function _remove(uint256[] storage list, mapping(uint256 => uint256) storage slots, uint256 id) private {
        uint256 slot = slots[id];
        uint256 last = list[list.length - 1];
        list[slot - 1] = last;
        slots[last] = slot;
        list.pop();
        delete slots[id];
    }

    /// @notice Closes open offer `id` (not a sale): `status` is why; what it holds goes back to the bidder's wallet.
    function close(uint256 id, uint8 status, address by) internal returns (uint256 refund) {
        Storage storage st = s();
        Offer storage o = st.offers[id];
        refund = o.held;
        o.status = status;
        o.closedAt = uint64(block.timestamp);
        o.held = 0;
        st.held[o.currency] -= refund;
        if (o.kind == OFFER_ITEM && st.liveItem[o.bidder][o.tokenId] == id) delete st.liveItem[o.bidder][o.tokenId];
        removeOpen(id, o.tokenId, o.bidder);
        if (refund != 0) LibLedger.move(escrow(), o.wallet, o.currency, refund);
        emit IOffersEvents.OffersClosed(id, status, refund, by);
    }

    function info(uint256 id) internal view returns (OfferView memory v) {
        Offer storage o = s().offers[id];
        if (o.status == 0) return v;
        v.id = id;
        v.kind = o.kind;
        v.status = o.status;
        v.bidder = o.bidder;
        v.wallet = o.wallet;
        v.tokenId = o.tokenId;
        v.currency = o.currency;
        v.price = o.price;
        v.amount = o.amount;
        v.filled = o.filled;
        v.held = o.held;
        v.feeBps = feeBpsOf(o);
        v.placedAt = o.placedAt;
        v.expiresAt = o.expiresAt;
        v.closedAt = o.closedAt;
        v.expired = expired(o);
        v.condition = o.condition;
        v.stage = o.stage;
    }
}
