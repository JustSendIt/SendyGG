# Bazaar Offers (`offers`)

Bids on the Bazaar's items, and buying conveniences on the Bazaar's own listings, with **no change to any Bazaar
facet**. Group "Send Frontier", optional in `lib/world.json`. Storage `send.frontier.offers` (`LibFrOffers`), pause
key, reentrancy lock and ledger escrow `frontier.offers`. Facets `OffersFacet` (bids), `OffersBuyFacet` (the Bazaar
conveniences), `OffersViewFacet`, `OffersAdminFacet`; init `OffersInit`; play layer
`game/public/js/game/play/offers.js`; tests `test/frontier/Offers.t.sol`, `test/frontier/OffersBuy.t.sol`
(`OffersFixture.sol`). Nothing is relayable: every move is signed by a Send ID's wallet (`walletActor`), so the
module has no seed.

## Offers

- **Item offer.** `offersPlaceItem(tokenId, currency, price, expiresAt, condition, stage)`: a bid in SEND or ETH on one
  unique item the Bazaar sells (a hero, a gear piece, a drop NFT, a Sendling), open for a minute to a year, paid now
  from the bidder's ledger into the escrow (ETH sent with the call is credited first). One live offer per (Send ID,
  item): a new one closes the old as `OFFER_REPLACED` and refunds it in the same call, expired or not. A Send ID
  does not bid on what one of its own wallets holds. An optional `OffersCondition` is checked when accepted: a
  hero's level and its worn gear (`gearHash`, `offersGearHash(heroId)`); a Sendling's level, Shine and Friendship
  (through `ISendlingView`), its outfit (`outfitHash`: the hash of `IWardrobeView.wardrobeKeptOf(id)`, the sixteen ids
  of what travels with it, `offersOutfitHash(id)`), its pocket (`pocketHash`: the hash of the sendlingPocket module's
  `sendlingPocketOf(id)`, `offersPocketHash(id)`) and a minimum of its Fuel now (`minFuel`, read by selector from the
  Sendlings module's `sendlingFuelOf`). Exact pins are only for what the holder alone changes (worn gear, the outfit,
  the pocket); what only grows or what anyone may add to (level from XP, Fuel) is a minimum, so nobody can break a
  sale by settling XP or adding Fuel first. A condition whose module can't answer (missing, reverting, answering
  short) is unreadable, and such an offer can't be accepted then.
- **What travels** (audit of 78d93b3: S1, S6, S10). A Sendling's condition sees only what goes with it to the buyer: a
  borrowed wardrobe copy shows on it, but its loan takes it back, so the outfit pin (`wardrobeKeptOf`) and the
  minimum Shine (`sendlingKeptShineOf`) leave it out; the pocket pin stops a seller emptying the pocket (or filling it
  with junk) between the bid and the accept. An item offer on a Toy Box or Sendling also records its **stage** when
  placed (`sendlingStageOf`: sealed, opening, opened, adopted; `OfferView.stage`), and an accept needs the same stage
  (`OffersStageChanged`), so nobody opens a box, sees its ten choices and sells only the poor rolls into bids made
  for a sealed box. The game's screens show what goes with a Sendling (its stage, Fuel, own pieces, the borrowed ones
  "not included", and every pocket token by address) wherever it is bid on, sold or rented. Make an offer (and the
  Valley Bank's pinned loan offer) reads all of it and the hashes it pins at one block, then the hashes again at the
  newest block: a Sendling that changed meanwhile asks for another look, so a pin is always the hash of what was shown.
  Make an offer reads the stage again too, at every stage, and refuses a bid whose stage at the newest block isn't
  the one its look showed ("It changed since you looked", U22 of the e099c46 check). And the bid names that stage
  (`offersPlaceItem`'s last argument, `stage`: 1 sealed, 3 opened, 4 adopted, 0 for an item that is no Toy Box or
  Sendling): the facet refuses it (`OffersStageNotShown`) unless the item is at exactly that stage when it lands, so
  a box opened or adopted while the bidder topped up their ledger (an approve and a deposit, each a wallet pop-up on
  the testnet) or confirmed the bid is never bid on at the price meant for what was shown (V19 of the 27fd58f check).
  The page reads the stage once more after the top-up, to say so in words before the chain does.
- **Stack offer.** `offersPlaceStack(tokenId, amount, currency, unitPrice, expiresAt)` for the Bazaar's lot kinds
  (items, treasures, season items); any holder fills part or all of it (`offersAcceptStack`), the rest stays open.
- **Accept.** `offersAccept(id, tokenId, currency, price)` (the seller restates the offer): only a wallet holding
  the item **in its own balance** accepts, so an item listed at the Bazaar, lent, rented or pledged (in that module's
  escrow) can't be sold from under it; a hero must be idle; the bidder's own Send ID can't accept. The money is split
  exactly as `bazaarBuy` splits a price: the Bazaar's fee (the lower of its fee when the offer was placed and
  today's, as a listing keeps its snapshot), the bidder's referrer its cut of the fee per the referral registry, the
  treasury the rest, the seller the remainder. The records close first; the item moves last, to the wallet that paid
  the bid. Send Power `game.offers.accept` to the seller, once per offer.
- **Cancel and refund.** The bidder cancels any time (`offersCancel`). Anyone refunds an offer once it expired, or
  an item offer whose bidder already holds the item (`offersRefund`); a refund always goes to the bidder's wallet.

## The Bazaar conveniences

They write the Bazaar's listing records through `LibFrBazaar` inside the Bazaar's own lock key (as restaking and the
relic exchange do with staking's) and respect both pauses, this module's and the Bazaar's. Each pays and books what
`bazaarBuy` pays and books (fee, referral, the Bazaar's sales and volume totals). Send Power `game.offers.buy`.

- `offersBuyPart(listingId, amount, maxUnitPrice)`: part of a lot. The rest keeps its exact share of the price
  rounded down, so the buyer pays the pro-rata cost rounded up (the parts always add up to the lot's price) and
  `maxUnitPrice` bounds that cost per unit. The listing stays open with its `amount`, `price` and the Bazaar's
  `escrowed` count cut together (`BazaarPriceUpdated` is emitted), so the Bazaar's own buy, cancel, reprice, sweep
  and views go on with the rest. A part that would leave the rest at no price is refused; buying the whole lot
  closes it as a Bazaar sale.
- `offersBuyMany(listingIds, maxPrices)`: up to ten listings, each exactly a `bazaarBuy`, all or none.
- `offersBuyFor(listingId, maxPrice, toAccount)`: delivered to that Send ID's primary wallet; the payer is the
  Bazaar's buyer (its referrer, its Send Power), and any change stays in the payer's ledger.

A listing closed this way is `Sold` to the payer with the referral fields set, exactly as `bazaarBuy` leaves it, and
`BazaarSold` is emitted. When a buy delivers a unique item to a Send ID that had a live item offer on it, that offer
is refunded in the same call.

## Owner levers

`offersAdminCancel(id)` refunds the bidder exactly as the bidder's own cancel does. `offersSweepStranded(id, to)`
moves only what the open offers don't hold. The fee is the Bazaar's (`bazaarSetFee`); the pause is
`adminSetPaused("frontier.offers")`: it stops placing, accepting and the conveniences; cancelling and refunding
always work.

## The upstream findings this closes

- Accepting a bid on an item that is listed or rented (escrow handed back, a rental left alive under the old
  owner): only the holder's own balance sells.
- Expired bids locking their money, and a new bid overwriting an expired one without a refund: refundable by anyone
  to the bidder, and replaced with a refund.
- A buy-order fee path that skipped royalties and affiliates: there is one split, the Bazaar's, on every path.
- Swap-and-buy naming the diamond as buyer and giving the change to the recipient: the payer is the buyer and keeps
  the change; no swap is involved.
