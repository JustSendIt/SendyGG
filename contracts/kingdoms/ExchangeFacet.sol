// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {
    LibKdExchange,
    IKdExchangeEvents,
    ExchangeBadCurrency,
    ExchangeZeroPrice,
    ExchangeNotSeller
} from "./libraries/LibKdExchange.sol";

/**
 * @title ExchangeFacet
 * @notice The hero marketplace: list an idle hero for a SEND or ETH price,
 *         buy a listed hero, or take your listing down. 5% of each sale goes
 *         to the treasury.
 * @dev    Ported from Omni-Kingdoms ExchangeFacet.sol:179-262 and 297-349.
 *         The hero is escrowed while listed (status `LibKdHero.LISTED`, 99
 *         as in the source), so it cannot be sold elsewhere or put to work,
 *         and the source's "sold elsewhere" check (ExchangeFacet.sol:220)
 *         is no longer needed. Gear the hero wears goes with it. Payment is
 *         ledger ETH (`msg.value` is wrapped first, any excess stays in the
 *         buyer's ledger balance) or SEND; nothing leaves the diamond, so the
 *         source's two ETH `call`s and its ReentrancyGuard are gone. Listings
 *         get their own ids so a buyer always pays the price they saw: a
 *         delist and relist makes a new id. The fee account is
 *         `LibGuard.treasury()` instead of a hard-coded address. Equipment
 *         listings were half-built in the source (`_createEquipmentListing`
 *         wrote into the player arrays and was never exposed) and are not
 *         ported; gear and treasures trade as plain ledger tokens.
 *         Omni-Kingdoms' GOLD/token desk (`mintGoldERC20`,
 *         `claimGoldfromERC20`, ExchangeFacet.sol:147-175, 306-312) is
 *         removed with GOLD itself: the diamond's only currencies are SEND
 *         and ETH, and it never mints either. That also removes the
 *         source's exploit, a `claimGoldfromERC20` that trusted any
 *         caller-chosen token contract and so minted unlimited GOLD. Pause
 *         blocks listing and buying, never delisting.
 */
contract ExchangeFacet is Guarded, IKdExchangeEvents {
    /// @notice Lists the caller's idle hero for `price` of `currency`
    ///         (ledger id 1 = ETH, 2 = SEND) and escrows it.
    /// @dev Ported from ExchangeFacet.sol:179-194 (`_createPlayerListing`).
    function exchangeListHero(uint256 heroId, uint256 currency, uint256 price)
        external
        whenNotPaused(LibKdExchange.MODULE)
        returns (uint256 listingId)
    {
        if (!LibLedger.isCurrency(currency)) revert ExchangeBadCurrency(currency);
        if (price == 0) revert ExchangeZeroPrice();
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        h.status = LibKdHero.LISTED;
        LibLedger.move(msg.sender, LibKdExchange.escrow(), LibKdHero.ledgerId(heroId), 1);
        listingId = ++LibKdExchange.s().listingCount;
        LibKdExchange.add(LibKdExchange.Listing(listingId, heroId, msg.sender, currency, price, block.timestamp));
        emit ExchangeHeroListed(listingId, heroId, msg.sender, currency, price);
    }

    /// @notice Buys a listed hero: the price is paid in the listing's
    ///         currency, 99% to the seller and 1% to the treasury (the Send
    ///         Marketplace's one fee: LibKdExchange.MARKET_FEE_BPS).
    /// @dev Ported from ExchangeFacet.sol:314-328 (`purchasePlayer`, whose
    ///      royalty was 5%): seller gets `price - fee`.
    function exchangeBuyHero(uint256 listingId) external payable whenNotPaused(LibKdExchange.MODULE) {
        LibLedger.wrapValue();
        LibKdExchange.Listing storage l = LibKdExchange.listing(listingId);
        uint256 heroId = l.heroId;
        address seller = l.seller;
        uint256 currency = l.currency;
        uint256 price = l.price;
        uint256 fee = LibKdExchange.marketFee(price);

        LibLedger.move(msg.sender, LibGuard.treasury(), currency, fee);
        LibLedger.move(msg.sender, seller, currency, price - fee);
        LibKdHero.hero(heroId).status = LibKdHero.IDLE;
        LibLedger.move(LibKdExchange.escrow(), msg.sender, LibKdHero.ledgerId(heroId), 1);
        LibKdExchange.remove(l);

        LibKdExchange.Storage storage st = LibKdExchange.s();
        st.sales++;
        if (currency == LibLedger.ETH) st.ethVolume += price;
        else st.sendVolume += price;
        emit ExchangeHeroSold(listingId, heroId, msg.sender, seller, currency, price, fee);
        if (msg.sender != seller) LibSendPower.earn(msg.sender, LibSendPower.EXCHANGE_BUY, LibSendPower.ref1(listingId));
    }

    /// @notice Takes the caller's listing down and returns the hero, idle.
    ///         Open while paused.
    /// @dev Ported from ExchangeFacet.sol:240-262 (`_deListPlayer`).
    function exchangeDelistHero(uint256 listingId) external {
        LibKdExchange.Listing storage l = LibKdExchange.listing(listingId);
        if (l.seller != msg.sender) revert ExchangeNotSeller(listingId, msg.sender);
        uint256 heroId = l.heroId;
        LibKdHero.hero(heroId).status = LibKdHero.IDLE;
        LibLedger.move(LibKdExchange.escrow(), msg.sender, LibKdHero.ledgerId(heroId), 1);
        LibKdExchange.remove(l);
        emit ExchangeHeroDelisted(listingId, heroId, msg.sender);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Number of active listings.
    function exchangeCount() external view returns (uint256) {
        return LibKdExchange.s().active.length;
    }

    /// @notice Active listing number `index` (0-based, in no fixed order).
    function exchangeAt(uint256 index) external view returns (LibKdExchange.Listing memory) {
        return LibKdExchange.s().listings[LibKdExchange.s().active[index]];
    }

    /// @notice An active listing by id.
    function exchangeListing(uint256 listingId) external view returns (LibKdExchange.Listing memory) {
        return LibKdExchange.listing(listingId);
    }

    /// @notice The hero's active listing (id 0 when it is not listed).
    function exchangeListingOfHero(uint256 heroId) external view returns (LibKdExchange.Listing memory) {
        LibKdExchange.Storage storage st = LibKdExchange.s();
        return st.listings[st.heroListing[heroId]];
    }

    /// @notice Every active listing.
    /// @dev Ported from ExchangeFacet.sol:343-345 (`getAllPlayerListings`).
    function exchangeListings() external view returns (LibKdExchange.Listing[] memory list) {
        LibKdExchange.Storage storage st = LibKdExchange.s();
        list = new LibKdExchange.Listing[](st.active.length);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.listings[st.active[i]];
        }
    }

    /// @notice The active listings of `seller`.
    /// @dev Ported from ExchangeFacet.sol:339-341 (`getPlayerListingsByAddress`).
    function exchangeListingsOf(address seller) external view returns (LibKdExchange.Listing[] memory list) {
        LibKdExchange.Storage storage st = LibKdExchange.s();
        uint256[] storage ids = st.bySeller[seller];
        list = new LibKdExchange.Listing[](ids.length);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.listings[ids[i]];
        }
    }

    /// @notice What buying the listing costs and how it splits.
    function exchangeQuoteHero(uint256 listingId)
        external
        view
        returns (uint256 currency, uint256 price, uint256 fee, uint256 toSeller)
    {
        LibKdExchange.Listing storage l = LibKdExchange.listing(listingId);
        currency = l.currency;
        price = l.price;
        fee = LibKdExchange.marketFee(price);
        toSeller = price - fee;
    }

    /// @notice Listings ever made, heroes sold, and sale volume per currency.
    function exchangeMarketStats()
        external
        view
        returns (uint256 listingsMade, uint256 sales, uint256 ethVolume, uint256 sendVolume)
    {
        LibKdExchange.Storage storage st = LibKdExchange.s();
        return (st.listingCount, st.sales, st.ethVolume, st.sendVolume);
    }

    /// @notice The keyless account listed heroes sit in.
    function exchangeEscrow() external pure returns (address) {
        return LibKdExchange.escrow();
    }
}
