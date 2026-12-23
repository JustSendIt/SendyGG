// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSendNftCollection} from "../farms/libraries/LibSendNftCollection.sol";
import {LibFrBazaar, BazaarBadCurrency, BazaarPriceTooHigh} from "./libraries/LibFrBazaar.sol";
import "./libraries/LibFrOffers.sol";

/**
 * @title OffersFacet
 * @notice Bazaar Offers (contracts/frontier/OFFERS.md): bids on the Bazaar's items, held in escrow until the
 *         holder accepts. An item offer bids a price in SEND or ETH on one unique item (a hero, a gear piece, a
 *         drop NFT, a Sendling), optionally asking a condition of it (a hero's level and gear, a Sendling's level,
 *         Shine and Friendship), checked when accepted. A Send ID keeps one live item offer per item: a new one
 *         replaces it and refunds the old in the same call. A stack offer bids a price per unit for some units of
 *         a stackable item, treasure or season item, and any holder fills part or all of it.
 *
 *         Only a wallet holding the item in its own balance accepts, so an item that is listed, lent, rented or
 *         pledged (in that module's escrow) can't be sold from under it; a hero must be idle. An accept pays what
 *         a Bazaar buy of that price pays: the Bazaar's fee (the lower of its fee when the offer was placed and
 *         today's), the bidder's referrer its share of it, the treasury the rest, the seller the remainder. The
 *         item goes to the wallet that paid the bid, last.
 *
 *         The bidder cancels any time; once an offer has expired (or its bidder already holds the item) anyone
 *         may refund it, always to the bidder's wallet. Money is signed by a wallet (`walletActor`); nothing here
 *         is relayable. Pause (key `frontier.offers`) stops placing and accepting; cancelling and refunding
 *         always work.
 */
contract OffersFacet is Guarded, IOffersEvents {
    bytes32 private constant MODULE = LibFrOffers.MODULE;

    /// @dev A new offer's terms, in memory (one stack slot).
    struct Plan {
        uint256 bidder;
        uint8 kind;
        uint256 tokenId;
        uint256 currency;
        uint256 price; // the whole bid (item) or the price a unit (stack)
        uint256 amount; // 1 for an item
        uint64 expiresAt;
    }

    // ------------------------------------------------------------------
    // bidders
    // ------------------------------------------------------------------

    /// @notice Bids `price` of `currency` (1 = ETH, 2 = SEND) on unique item `tokenId`, open until `expiresAt`
    ///         (a minute to a year away), paid now from the calling wallet's ledger (ETH sent with the call is
    ///         credited first) into the escrow. `condition` (all zero for none) is what the item must meet when
    ///         accepted. Replaces, and refunds, the caller's Send ID's live offer on the same item.
    /// @param  stage The stage the bidder was shown (`sendlingStageOf`: 1 sealed, 3 opened, 4 adopted; 0 for an item
    ///         that is no Toy Box or Sendling, or when the Sendlings module can't say). The bid is refused
    ///         (`OffersStageNotShown`) unless the item is at exactly that stage when it lands, so a box opened or
    ///         adopted between the look and the bid (a top-up's deposit, a wallet pop-up) is never bid on at the
    ///         price the bidder meant for what they saw (V19 of the 27fd58f check). The offer then holds that stage.
    function offersPlaceItem(uint256 tokenId, uint256 currency, uint256 price, uint64 expiresAt, OffersCondition calldata condition, uint8 stage)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        LibLedger.wrapValue();
        uint256 bidder = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(bidder);
        _checkTerms(currency, price, expiresAt);
        if (!LibFrOffers.isItem(tokenId)) revert OffersNotAnItem(tokenId);
        address holder = LibLedger.ownerOf(tokenId);
        if (holder == address(0)) revert OffersNoSuchItem(tokenId);
        if (LibRhAccounts.accountOf(holder) == bidder) revert OffersOwnItem(tokenId);
        LibFrOffers.checkConditionShape(tokenId, condition);
        _requireStage(tokenId, stage); // the item is still at the stage its bidder was shown (V19); the offer holds it
        LibFrOffers.Storage storage st = LibFrOffers.s();
        uint256 replaced = st.liveItem[bidder][tokenId];
        if (replaced != 0) LibFrOffers.close(replaced, OFFER_REPLACED, msg.sender);
        id = _new(Plan(bidder, OFFER_ITEM, tokenId, currency, price, 1, expiresAt));
        st.offers[id].condition = condition;
        if (stage != 0) st.offers[id].stage = stage;
        st.liveItem[bidder][tokenId] = id;
        emit OffersItemPlaced(id, bidder, tokenId, currency, price, expiresAt, condition, replaced);
    }

    /// @notice Bids `unitPrice` of `currency` a unit for `amount` units of stackable `tokenId` (an item, a
    ///         treasure or a season item), open until `expiresAt`; `amount × unitPrice` moves into the escrow now.
    function offersPlaceStack(uint256 tokenId, uint256 amount, uint256 currency, uint256 unitPrice, uint64 expiresAt)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        LibLedger.wrapValue();
        uint256 bidder = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(bidder);
        _checkTerms(currency, unitPrice, expiresAt);
        if (!LibFrBazaar.isLotKind(LibLedger.kindOf(tokenId))) revert OffersNotAStack(tokenId);
        if (amount == 0) revert OffersBadAmount();
        if (amount > LibFrBazaar.MAX_PRICE / unitPrice) revert BazaarPriceTooHigh(type(uint256).max, LibFrBazaar.MAX_PRICE);
        LibFrBazaar.checkPrice(amount * unitPrice);
        id = _new(Plan(bidder, OFFER_STACK, tokenId, currency, unitPrice, amount, expiresAt));
        emit OffersStackPlaced(id, bidder, tokenId, amount, currency, unitPrice, expiresAt);
    }

    /// @notice The bidder takes an open offer back: what it holds returns to the wallet that paid it. Works
    ///         while paused.
    function offersCancel(uint256 id) external nonReentrant(MODULE) returns (uint256 refund) {
        uint256 account = LibRhAccounts.walletActor();
        LibFrOffers.Offer storage o = LibFrOffers.openOffer(id);
        if (account != o.bidder) revert OffersNotBidder(id, account);
        refund = LibFrOffers.close(id, OFFER_CANCELLED, msg.sender);
    }

    /// @notice Anyone refunds an open offer that has expired, or an item offer whose bidder already holds the
    ///         item: always to the bidder's wallet. Works while paused.
    function offersRefund(uint256 id) external nonReentrant(MODULE) returns (uint256 refund) {
        LibFrOffers.Offer storage o = LibFrOffers.openOffer(id);
        bool moot = o.kind == OFFER_ITEM && LibRhAccounts.accountOf(LibLedger.ownerOf(o.tokenId)) == o.bidder;
        if (!LibFrOffers.expired(o) && !moot) revert OffersNotRefundable(id);
        refund = LibFrOffers.close(id, OFFER_REFUNDED, msg.sender);
    }

    // ------------------------------------------------------------------
    // holders
    // ------------------------------------------------------------------

    /// @notice Sells item `tokenId` from the calling wallet's own balance to item offer `id`, restating the
    ///         offer's item, currency and price. Earns Send Power once per offer (`game.offers.accept`).
    function offersAccept(uint256 id, uint256 tokenId, uint256 currency, uint256 price)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
    {
        uint256 seller = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(seller);
        LibFrOffers.Offer storage o = LibFrOffers.openOffer(id);
        if (o.kind != OFFER_ITEM || o.tokenId != tokenId || o.currency != currency || o.price != price) revert OffersTermsChanged(id);
        if (LibFrOffers.expired(o)) revert OffersExpired(id, o.expiresAt);
        if (seller == o.bidder) revert OffersOwnOffer(id);
        if (LibLedger.ownerOf(tokenId) != msg.sender) revert OffersNotHolder(tokenId, msg.sender);
        LibSendNftCollection.enforceIdleIfHero(tokenId);
        if (o.stage != 0) {
            (bool ok, uint8 stage) = LibFrOffers.stageOf(tokenId);
            if (!ok) revert OffersConditionUnreadable(id);
            if (stage != o.stage) revert OffersStageChanged(id, o.stage, stage);
        }
        if (LibSendlingIds.isSendling(tokenId)) {
            // never a box being opened, whatever stage the offer was placed at (its seed may be known by now)
            (bool ok, uint8 stage) = LibFrOffers.stageOf(tokenId);
            if (ok && stage == LibFrOffers.STAGE_OPENING) revert OffersBoxOpening(tokenId);
        }
        (bool readable, bool met) = LibFrOffers.conditionMet(o);
        if (!readable) revert OffersConditionUnreadable(id);
        if (!met) revert OffersConditionNotMet(id);

        OffersQuoteView memory q = LibFrOffers.quote(o, price);
        LibFrOffers.Storage storage st = LibFrOffers.s();
        // the records first: the offer is filled and out of every open list
        o.status = OFFER_FILLED;
        o.closedAt = uint64(block.timestamp);
        o.amount = 0;
        o.filled = 1;
        o.held = 0;
        st.held[currency] -= price;
        delete st.liveItem[o.bidder][tokenId];
        LibFrOffers.removeOpen(id, tokenId, o.bidder);
        _count(currency, price, q.fee);
        // then the money, then the item, last
        _pay(q, msg.sender);
        LibLedger.move(msg.sender, o.wallet, tokenId, 1);
        emit OffersAccepted(id, msg.sender, o.wallet, 1, price, q.fee, q.referrer, q.referralCut, 0);
        LibSendPower.earn(msg.sender, LibSendPower.OFFERS_ACCEPT, LibSendPower.ref1(id));
    }

    /// @notice Sells `amount` units from the calling wallet's own balance to stack offer `id`, restating its unit
    ///         price; the rest of the offer stays open. Earns Send Power once per offer (`game.offers.accept`).
    function offersAcceptStack(uint256 id, uint256 amount, uint256 unitPrice) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        uint256 seller = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(seller);
        LibFrOffers.Offer storage o = LibFrOffers.openOffer(id);
        if (o.kind != OFFER_STACK || o.price != unitPrice) revert OffersTermsChanged(id);
        if (amount == 0 || amount > o.amount) revert OffersBadAmount();
        if (LibFrOffers.expired(o)) revert OffersExpired(id, o.expiresAt);
        if (seller == o.bidder) revert OffersOwnOffer(id);
        uint256 tokenId = o.tokenId;
        if (LibLedger.balanceOf(msg.sender, tokenId) < amount) revert OffersNotHolder(tokenId, msg.sender);

        uint256 cost = amount * unitPrice;
        OffersQuoteView memory q = LibFrOffers.quote(o, cost);
        LibFrOffers.Storage storage st = LibFrOffers.s();
        uint256 left = o.amount - amount;
        o.amount = left;
        o.filled += amount;
        o.held -= cost;
        st.held[o.currency] -= cost;
        if (left == 0) {
            o.status = OFFER_FILLED;
            o.closedAt = uint64(block.timestamp);
            LibFrOffers.removeOpen(id, tokenId, o.bidder);
        }
        _count(o.currency, cost, q.fee);
        _pay(q, msg.sender);
        LibLedger.move(msg.sender, o.wallet, tokenId, amount);
        emit OffersAccepted(id, msg.sender, o.wallet, amount, cost, q.fee, q.referrer, q.referralCut, left);
        LibSendPower.earn(msg.sender, LibSendPower.OFFERS_ACCEPT, LibSendPower.ref1(id));
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev The stage a Toy Box or Sendling is bid on (0: not one, or the Sendlings module can't say: nothing to pin).
    ///      A sealed box stays a sealed box until the accept; a box being opened takes no offer (its seed may be known).
    function _bidStage(uint256 tokenId) private view returns (uint8 stage) {
        if (!LibSendlingIds.isSendling(tokenId)) return 0;
        bool readable;
        (readable, stage) = LibFrOffers.stageOf(tokenId);
        if (!readable) return 0;
        if (stage == LibFrOffers.STAGE_OPENING) revert OffersBoxOpening(tokenId);
    }

    /// @dev V19: the bid lands only at the stage its bidder was shown (`expected`), the stage `_bidStage` reads now.
    function _requireStage(uint256 tokenId, uint8 expected) private view {
        uint8 now_ = _bidStage(tokenId);
        if (now_ != expected) revert OffersStageNotShown(tokenId, expected, now_);
    }

    function _checkTerms(uint256 currency, uint256 price, uint64 expiresAt) private view {
        if (!LibLedger.isCurrency(currency)) revert BazaarBadCurrency(currency);
        LibFrBazaar.checkPrice(price);
        if (expiresAt < block.timestamp + LibFrOffers.MIN_LIFE || expiresAt > block.timestamp + LibFrOffers.MAX_LIFE) {
            revert OffersBadExpiry(expiresAt);
        }
    }

    /// @dev A new open offer, its money (`price × amount`) moved from the calling wallet into the escrow.
    function _new(Plan memory p) private returns (uint256 id) {
        LibFrOffers.Storage storage st = LibFrOffers.s();
        if (st.openOfBidder[p.bidder].length >= LibFrOffers.MAX_OPEN_PER_BIDDER) {
            revert OffersTooManyOpen(p.bidder, LibFrOffers.MAX_OPEN_PER_BIDDER);
        }
        uint256 total = p.price * p.amount;
        id = ++st.count;
        LibFrOffers.Offer storage o = st.offers[id];
        o.bidder = uint64(p.bidder);
        o.kind = p.kind;
        o.status = OFFER_OPEN;
        o.feeBps = LibFrBazaar.s().feeBps;
        o.placedAt = uint64(block.timestamp);
        o.expiresAt = p.expiresAt;
        o.wallet = msg.sender;
        o.tokenId = p.tokenId;
        o.currency = p.currency;
        o.price = p.price;
        o.amount = p.amount;
        o.held = total;
        st.held[p.currency] += total;
        LibFrOffers.addOpen(id, p.tokenId, p.bidder);
        LibLedger.move(msg.sender, LibFrOffers.escrow(), p.currency, total);
    }

    function _count(uint256 currency, uint256 price, uint256 fee) private {
        LibFrOffers.Storage storage st = LibFrOffers.s();
        st.fills += 1;
        if (currency == LibLedger.SEND) {
            st.volumeSend += price;
            st.feesSend += fee;
        } else {
            st.volumeEth += price;
            st.feesEth += fee;
        }
    }

    /// @dev Pays a fill out of the escrow: the referrer's cut, the treasury's part of the fee, the seller the rest.
    function _pay(OffersQuoteView memory q, address seller) private {
        address esc = LibFrOffers.escrow();
        if (q.referralCut != 0) LibLedger.move(esc, q.referrer, q.currency, q.referralCut);
        if (q.toTreasury != 0) LibLedger.move(esc, LibGuard.treasury(), q.currency, q.toTreasury);
        LibLedger.move(esc, seller, q.currency, q.sellerGets);
    }
}
