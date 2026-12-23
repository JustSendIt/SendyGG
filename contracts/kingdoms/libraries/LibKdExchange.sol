// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice Heroes are priced in ledger ETH (id 1) or SEND (id 2).
error ExchangeBadCurrency(uint256 currency);
/// @notice A listing needs a price.
error ExchangeZeroPrice();
/// @notice No active listing with this id.
error ExchangeNoSuchListing(uint256 listingId);
/// @notice Only the seller can delist.
error ExchangeNotSeller(uint256 listingId, address caller);

/// @notice Events of the exchange module.
interface IKdExchangeEvents {
    event ExchangeHeroListed(
        uint256 indexed listingId, uint256 indexed heroId, address indexed seller, uint256 currency, uint256 price
    );
    event ExchangeHeroDelisted(uint256 indexed listingId, uint256 indexed heroId, address indexed seller);
    event ExchangeHeroSold(
        uint256 indexed listingId,
        uint256 indexed heroId,
        address indexed buyer,
        address seller,
        uint256 currency,
        uint256 price,
        uint256 fee
    );
}

/**
 * @title LibKdExchange
 * @notice The Kingdoms hero marketplace: listings escrow the hero and are
 *         priced in SEND or ETH.
 * @dev    Omni-Kingdoms' GOLD/token desk (`mintGoldERC20`,
 *         `claimGoldfromERC20`) is not ported: the diamond's only currencies
 *         are SEND and ETH and it never mints either, so there is nothing to
 *         swap GOLD with or for.
 */
library LibKdExchange {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.exchange")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xf4fe66bfc381dc97ea7be26a250f34117212d4ac96e417ec6e2d7b736de7fc00;

    /// @dev Pause key and escrow name of the exchange module.
    bytes32 internal constant MODULE = "kingdoms.exchange";

    /// @dev Marketplace fee: 1% of the price, taken from the seller's side: the Send Marketplace's one fee (the
    ///      owner, 2026-12-04: "reduce all the fees to 1%"; the source's was 5%, ExchangeFacet.sol:321,
    ///      `(price * 105 - price * 100) / 100`).
    uint256 internal constant MARKET_FEE_BPS = 100;
    uint256 internal constant BPS = 10_000;

    struct Listing {
        uint256 id;
        uint256 heroId;
        address seller;
        uint256 currency; // LibLedger.ETH or LibLedger.SEND
        uint256 price;
        uint256 listedAt;
    }

    /// @custom:storage-location erc7201:send.kingdoms.exchange
    struct Storage {
        uint256 listingCount; // listings ever made; ids 1..listingCount
        mapping(uint256 => Listing) listings; // deleted when sold or delisted
        mapping(uint256 => uint256) heroListing; // heroId => active listing id
        uint256[] active; // active listing ids
        mapping(uint256 => uint256) activePos; // listing id => index in `active` + 1
        mapping(address => uint256[]) bySeller; // active listing ids per seller
        mapping(uint256 => uint256) sellerPos; // listing id => index in `bySeller[seller]` + 1
        uint256 sales;
        uint256 ethVolume;
        uint256 sendVolume;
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

    function listing(uint256 listingId) internal view returns (Listing storage l) {
        l = s().listings[listingId];
        if (l.id == 0) revert ExchangeNoSuchListing(listingId);
    }

    function marketFee(uint256 price) internal pure returns (uint256) {
        return price * MARKET_FEE_BPS / BPS;
    }

    function add(Listing memory l) internal {
        Storage storage st = s();
        st.listings[l.id] = l;
        st.heroListing[l.heroId] = l.id;
        st.active.push(l.id);
        st.activePos[l.id] = st.active.length;
        st.bySeller[l.seller].push(l.id);
        st.sellerPos[l.id] = st.bySeller[l.seller].length;
    }

    /// @dev Swap-and-pop out of both index arrays, then forget the listing.
    function remove(Listing storage l) internal {
        Storage storage st = s();
        uint256 id = l.id;
        _pop(st.active, st.activePos, id);
        _pop(st.bySeller[l.seller], st.sellerPos, id);
        delete st.heroListing[l.heroId];
        delete st.listings[id];
    }

    function _pop(uint256[] storage list, mapping(uint256 => uint256) storage pos, uint256 id) private {
        uint256 i = pos[id] - 1;
        uint256 last = list[list.length - 1];
        list[i] = last;
        pos[last] = i + 1;
        list.pop();
        delete pos[id];
    }
}
