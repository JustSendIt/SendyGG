/**
 * The Send Marketplace's one fee (the owner, 2026-12-04: "combine all of these market places into one Send Marketplace
 * ... reduce all the fees to 1%"): every market whose fee is the owner's to set takes at most 1% of a sale. The Hero
 * Exchange's is a constant (LibKdExchange.MARKET_FEE_BPS, replaced on a live world by lib/replace.json); the NFT pools'
 * protocol fee (0.25%) and layaway's (none) are under it already, and a pool's own LP fee is its owner's price, as a
 * seller's is.
 *
 * `marketFeeCalls(read)` says what a world still needs from its owner (game/upgrade.mjs runs them with the Present
 * Hunt's): [] once every fee is 1% or less. A listing or lot already open keeps the fee it was made with, or the lower
 * one now (each market pays the lower of the two), except a Dutch auction's lot, which keeps its own.
 */
export const MARKET_FEE_BPS = 100n;

/** [config view's facet, view, setter's facet, setter, what it is] for each market with an owner-set fee. */
const MARKETS: [string, string, string, string, string][] = [
  ["AuctionViewFacet", "auctionConfig", "AuctionFacet", "auctionSetFee", "Dutch auctions"],
  ["BazaarViewFacet", "bazaarConfig", "BazaarFacet", "bazaarSetFee", "the Bazaar (and the offers on it)"],
  ["PositionMarketViewFacet", "positionMarketConfig", "PositionMarketFacet", "positionMarketSetFee", "the veSEND position market"],
];

export async function marketFeeCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>) {
  const out = [];
  for (const [viewFacet, view, facet, fn, name] of MARKETS) {
    const config = await read(viewFacet, view).catch(() => null);
    if (!config) continue; // (that market isn't on this world)
    const fee = BigInt(config.feeBps);
    if (fee <= MARKET_FEE_BPS) continue;
    out.push({ key: `market.fee.${fn}`, label: "Send Marketplace", contract: facet, fn, args: [MARKET_FEE_BPS], what: `${name}' fee to 1% (from ${Number(fee) / 100}%)` });
  }
  return out;
}
