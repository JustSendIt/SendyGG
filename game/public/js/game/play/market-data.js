// The Send Marketplace's data (play/market.js draws it): the seven markets read as one. Everything for sale is an
// "ask" of one shape, whatever market holds it; every bid is an offer (the Bazaar's Offers); every move is one real
// call on the chain, to the market that holds the thing.
//
//   ask   { key, market, ref, tokenId, amount, currency, price, seller, listedAt, endsAt, raw }
//         market: bazaar (fixed price), exchange (the Hero Exchange: a hero with its gear), auction (a Dutch auction's
//         lot: `price` is now's), pool (an NFT pool's shelf: ETH, `price` is the next one's all-in), layaway (a down
//         payment now, the rest in installments: `price` is the whole), position (a veSEND position)
//   item  itemOf (play/bazaar.js) plus { coll, img }: what it is, and its collection (COLLECTIONS)
//
// The fee: every market takes 1% or less of a sale (lib/seeds/market.ts); `fees()` reads what each takes now.
import { KIND, TOKEN, kindOf, makeId, subOf } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { ensureSend, ethShortfall, hasModule, nftsOf, tryView } from "../../screens/farms/common.js";
import { isSendlingId, wardrobeLedgerId } from "../../meta/sendlings/data.js";
import { wardrobeIcon, wardrobeManifest } from "../../meta/sendlings/look.js";
import { refuse } from "../../screens/kit.js";
import { itemOf, waresOf } from "./bazaar.js";
import { sameText as same } from "../../helpers.js";
export { same };

export const SEND = TOKEN.SEND;
export const ETH = TOKEN.ETH;
export const isEth = (cur) => BigInt(cur) === ETH;
const KIND_SEASON = 9;
const nowSec = () => Math.floor(Date.now() / 1000);

/** How each market sells, in the marketplace's words. */
export const MARKETS = {
  bazaar: { label: "Buy now", icon: "🏷️", tip: "A fixed price: it's yours the moment you pay" },
  exchange: { label: "Buy now", icon: "🦸", tip: "A hero at a fixed price, with every piece of gear it wears" },
  auction: { label: "Auction", icon: "🔨", tip: "A Dutch auction: the price falls until someone buys, and every buyer in a lot pays the lowest price it sold at" },
  pool: { label: "Pool", icon: "🏊", tip: "An NFT pool: buy any item it holds at its curve's next price, in ETH" },
  layaway: { label: "Layaway", icon: "🧾", tip: "A down payment now and the rest in installments; miss one and it goes back to the seller" },
  position: { label: "Buy now", icon: "🔒", tip: "A locked veSEND position: its votes are yours at once, and its reward from here on" },
};

/** The collections, in the order the marketplace shows them. */
export const COLLECTIONS = [
  { id: "heroes", name: "Heroes", icon: "🦸", blurb: "Warriors, assassins and mages of the Kingdom, with the gear they wear" },
  { id: "sendlings", name: "Sendlings", icon: "🧸", blurb: "Toy Boxes and Sendlings: their outfit, Fuel and pocket go with them" },
  { id: "gear", name: "Gear", icon: "🗡️", blurb: "Swords, shields, helms and more, forged in the Kingdom" },
  { id: "wardrobe", name: "Wardrobe", icon: "👕", blurb: "Pieces a Sendling wears: hats, shades, jackets, pets and wraps" },
  { id: "season", name: "Season Hall", icon: "🎩", blurb: "Season Pass items: hats, eyewear, back pieces and trails" },
  { id: "drops", name: "Drops", icon: "🖼️", blurb: "Collections launched at the NFT Gallery" },
  { id: "treasures", name: "Treasures", icon: "💎", blurb: "Kyber Shards, Gravity Orbs, Dragon Scales and the rest" },
  { id: "items", name: "Items", icon: "🧪", blurb: "Potions, the Sendlands' loot and other stackable items" },
  { id: "positions", name: "veSEND", icon: "🔒", blurb: "Locked staking positions: votes and rewards, for sale before the lock ends" },
];
export const collById = Object.fromEntries(COLLECTIONS.map((c) => [c.id, c]));

/** Which collection a ledger id is in. */
export function collOf(id) {
  id = BigInt(id);
  if (isSendlingId(id)) return "sendlings";
  const k = kindOf(id);
  if (k === KIND.HERO) return "heroes";
  if (k === KIND.GEAR) return "gear";
  if (k === KIND.DROP) return "drops";
  if (k === KIND.TREASURE) return "treasures";
  if (k === KIND.STAKE) return "positions";
  if (k === KIND_SEASON) return "season";
  if (k === KIND.ITEM && subOf(id) >> 200n === 1n) return "wardrobe";
  return "items";
}
/** A stackable id (sold as a lot of n): items, treasures, season items, wardrobe copies. */
export const isStack = (id) => ["items", "treasures", "season", "wardrobe"].includes(collOf(id));
/** A unique id that a single-item market takes (heroes, gear, drops, Sendlings). */
export const isUnique = (id) => ["heroes", "gear", "drops", "sendlings"].includes(collOf(id));

// --- what a thing is ---------------------------------------------------------------------------------------------
const items = new Map();
/** What an id is: itemOf's { icon, name, sub, rarity, idle } plus { coll, img } (a picture when there is one). */
export async function describe(id) {
  id = BigInt(id);
  const key = String(id);
  if (items.has(key) && collOf(id) !== "heroes") return items.get(key);
  const p = (async () => {
    const coll = collOf(id);
    if (coll === "wardrobe") {
      const man = await wardrobeManifest().catch(() => null), t = String(subOf(id) & ((1n << 200n) - 1n)), it = man?.items?.[t];
      return { icon: "👕", name: it?.name ?? `Wardrobe piece #${t}`, sub: `Wardrobe · ${it?.slot ?? "piece"}${it?.rarity ? ` · ${it.rarity}` : ""}`, rarity: it?.rarity ?? "common", idle: true, coll, img: wardrobeIcon(it) };
    }
    if (coll === "positions") {
      const p = await tryView("StakingViewFacet", "stakePosition", [subOf(id)]);
      return { icon: "🔒", name: `veSEND position #${subOf(id)}`, sub: "Locked staking position", rarity: "rare", idle: true, coll, img: null, position: p };
    }
    const it = await itemOf(id);
    return { ...it, coll, img: it.img ?? null };
  })();
  items.set(key, p);
  p.catch(() => items.delete(key));
  return p;
}

// --- everything for sale ---------------------------------------------------------------------------------------
/** Every ask in every market, read fresh at most every 4 s. */
let askCache = { at: 0, p: null };
export const forgetAsks = () => (askCache = { at: 0, p: null });
export function asks() {
  if (askCache.p && Date.now() - askCache.at < 4000) return askCache.p;
  askCache = { at: Date.now(), p: readAsks() };
  askCache.p.catch(forgetAsks);
  return askCache.p;
}
async function readAsks() {
  const parts = await Promise.all([bazaarAsks(), exchangeAsks(), auctionAsks(), poolAsks(), layawayAsks(), positionAsks()].map((p) => p.catch((e) => (console.warn("market:", e), []))));
  return parts.flat();
}
async function bazaarAsks() {
  if (!hasModule("bazaar")) return [];
  const out = [];
  for (let at = 0n, i = 0; i < 20; i++) {
    const page = [...(await view("BazaarViewFacet", "bazaarOpenListings", [at, 100n]))];
    for (const l of page) out.push({ key: `bazaar:${l.id}`, market: "bazaar", ref: l.id, tokenId: BigInt(l.tokenId), amount: BigInt(l.amount || 1n), currency: BigInt(l.currency), price: BigInt(l.price), seller: l.seller, listedAt: Number(l.listedAt), endsAt: 0, raw: l });
    if (page.length < 100) break;
    at += 100n;
  }
  return out;
}
async function exchangeAsks() {
  if (!hasModule("exchange")) return [];
  return [...(await view("ExchangeFacet", "exchangeListings"))].map((l) => ({ key: `exchange:${l.id}`, market: "exchange", ref: l.id, tokenId: makeId(KIND.HERO, BigInt(l.heroId)), amount: 1n, currency: BigInt(l.currency), price: BigInt(l.price), seller: l.seller, listedAt: Number(l.listedAt), endsAt: 0, raw: l }));
}
async function auctionAsks() {
  if (!hasModule("auction")) return [];
  const t = BigInt(nowSec()), out = [];
  for (const id of await view("AuctionViewFacet", "auctionOpen")) {
    const [a, lot, price] = await Promise.all([view("AuctionViewFacet", "auctionGet", [id]), view("AuctionViewFacet", "auctionLot", [id]), view("AuctionViewFacet", "auctionPriceAt", [id, t]).catch(() => 0n)]);
    for (const it of lot) {
      if (!same(it.buyer, "0x0000000000000000000000000000000000000000")) continue; // (sold)
      out.push({ key: `auction:${id}:${it.id}`, market: "auction", ref: BigInt(id), tokenId: BigInt(it.id), amount: 1n, currency: BigInt(a.currency), price: BigInt(price || a.price), seller: a.seller, listedAt: Number(a.createdAt), endsAt: Number(a.floorAt), raw: a });
    }
  }
  return out;
}
async function poolAsks() {
  if (!hasModule("nftPool")) return [];
  const n = Number(await view("NftPoolViewFacet", "nftPoolCount")), out = [];
  for (let i = 0; i < n; i++) {
    const p = await view("NftPoolViewFacet", "nftPoolAt", [BigInt(i)]);
    // a pool sells (SELL or TRADE: types 1 and 2) what it holds, unless its owner paused it
    if (p.paused || Number(p.poolType) === 0 || BigInt(p.heldCount) === 0n) continue;
    const [held, q] = await Promise.all([view("NftPoolViewFacet", "nftPoolHeldIds", [p.id]), view("NftPoolViewFacet", "nftPoolBuyQuote", [p.id, 1n])]);
    if (Number(q.status)) continue; // (its curve can't sell one now)
    for (const id of held) out.push({ key: `pool:${p.id}:${id}`, market: "pool", ref: BigInt(p.id), tokenId: BigInt(id), amount: 1n, currency: ETH, price: BigInt(q.total), seller: p.owner, listedAt: Number(p.createdAt), endsAt: 0, raw: p, quote: q });
  }
  return out;
}
async function layawayAsks() {
  if (!hasModule("bnpl")) return [];
  const n = Number(await view("BnplViewFacet", "bnplListingCount")), t = nowSec(), out = [];
  for (let id = n; id >= 1 && out.length < 200; id--) {
    const l = await view("BnplViewFacet", "bnplListing", [BigInt(id)]);
    if (!l.active || BigInt(l.planId) !== 0n || Number(l.expiry) <= t) continue;
    out.push({ key: `layaway:${l.id}`, market: "layaway", ref: BigInt(l.id), tokenId: BigInt(l.tokenId), amount: 1n, currency: BigInt(l.currency), price: BigInt(l.price), seller: l.seller, listedAt: Number(l.createdAt), endsAt: Number(l.expiry), raw: l });
  }
  return out;
}
async function positionAsks() {
  if (!hasModule("positionMarket")) return [];
  const out = [];
  for (let at = 0n, i = 0; i < 10; i++) {
    const page = [...(await view("PositionMarketViewFacet", "positionMarketOpenOrders", [at, 100n]))];
    for (const o of page) out.push({ key: `position:${o.id}`, market: "position", ref: BigInt(o.id), tokenId: BigInt(o.position.ledgerId), amount: 1n, currency: BigInt(o.currency), price: BigInt(o.price), seller: o.seller, listedAt: Number(o.listedAt), endsAt: 0, raw: o });
    if (page.length < 100) break;
    at += 100n;
  }
  return out;
}

/** The fee each market takes now, in basis points (what a sale pays; a listing keeps its own or the lower one). */
export async function fees() {
  const read = async (m, f, fn, k = "feeBps") => (hasModule(m) ? Number((await tryView(f, fn, [], null))?.[k] ?? NaN) : NaN);
  const [bazaar, auction, position, layaway, pool] = await Promise.all([read("bazaar", "BazaarViewFacet", "bazaarConfig"), read("auction", "AuctionViewFacet", "auctionConfig"), read("positionMarket", "PositionMarketViewFacet", "positionMarketConfig"), read("bnpl", "BnplViewFacet", "bnplConfig", "saleFeeBps"), read("nftPool", "NftPoolViewFacet", "nftPoolConfig", "protocolFeeBps")]);
  return { bazaar, offers: bazaar, exchange: hasModule("exchange") ? 100 : NaN, auction, position, layaway, pool };
}

// --- bids --------------------------------------------------------------------------------------------------------
/** The open offers on an id (the Bazaar's Offers), best first. */
export async function bidsOn(tokenId) {
  if (!hasModule("offers")) return [];
  const page = [...(await view("OffersViewFacet", "offersOpenOfToken", [BigInt(tokenId), 0n, 200n]))];
  return page.filter((o) => !o.expired).sort((a, b) => (BigInt(b.price) > BigInt(a.price) ? 1 : -1));
}
/** Your Send ID (offers are made by Send IDs), or 0n. */
export const myAccount = async () => BigInt((await tryView("RhAccountsViewFacet", "rhAccountOf", [me()], 0n)) ?? 0n);

// --- what you have ---------------------------------------------------------------------------------------------
/** Everything you hold that the marketplace sells: [{ id, stack, ...describe }], positions and wardrobe pieces too. */
export async function holdings() {
  const out = [];
  for (const w of await waresOf(me()).catch(() => [])) out.push({ ...w, stack: BigInt(w.stack ?? 1n), coll: collOf(w.id) });
  if (hasModule("staking")) for (const id of await nftsOf(me(), makeId(KIND.STAKE, 0)).catch(() => [])) out.push({ id, stack: 1n, ...(await describe(id)) });
  if (hasModule("wardrobe")) {
    const man = await wardrobeManifest().catch(() => null);
    const types = Object.keys(man?.items ?? {}).map(Number);
    const ids = types.map((t) => wardrobeLedgerId(t));
    // one read for every type (the wearables' ERC-1155 balanceOfBatch over the ledger), else one a type, eight at a time
    const batch = hasModule("wearables") ? await tryView("WearablesFacet", "balanceOfBatch", [ids.map(() => me()), ids], null) : null;
    const bals = batch ? [...batch] : [];
    for (let i = 0; !batch && i < ids.length; i += 8) bals.push(...(await Promise.all(ids.slice(i, i + 8).map((id) => tryView("LedgerFacet", "balanceOf", [me(), id], 0n)))));
    for (let k = 0; k < ids.length; k++) if (BigInt(bals[k] ?? 0n) > 0n) out.push({ id: ids[k], stack: BigInt(bals[k]), ...(await describe(ids[k])) });
  }
  return out;
}

/** Your own asks, offers, layaway plans, auctions and pools: what the Profile's tabs list. */
export async function mine() {
  const a = me(), [all, account] = await Promise.all([asks(), myAccount()]);
  const listings = all.filter((x) => same(x.seller, a) && x.market !== "pool");
  const offers = account && hasModule("offers") ? [...(await view("OffersViewFacet", "offersOpenOfBidder", [account]))] : [];
  const plans = hasModule("bnpl") ? await Promise.all([...(await view("BnplViewFacet", "bnplPlansOf", [a]))].map(async (id) => ({ plan: await view("BnplViewFacet", "bnplPlan", [id]), sched: await view("BnplViewFacet", "bnplSchedule", [id]).catch(() => null) }))) : [];
  const sold = hasModule("bnpl") ? (await Promise.all([...(await view("BnplViewFacet", "bnplListingsOf", [a]))].map(async (id) => view("BnplViewFacet", "bnplListing", [id])))).filter((l) => BigInt(l.planId) !== 0n) : [];
  const sellerPlans = await Promise.all(sold.map(async (l) => ({ plan: await view("BnplViewFacet", "bnplPlan", [l.planId]), sched: await view("BnplViewFacet", "bnplSchedule", [l.planId]).catch(() => null) })));
  const auctions = hasModule("auction") ? await Promise.all([...new Set([...(await view("AuctionViewFacet", "auctionsOfSeller", [a])), ...(await view("AuctionViewFacet", "auctionsOfBuyer", [a]))].map(String))].map(async (id) => ({ a: await view("AuctionViewFacet", "auctionGet", [BigInt(id)]), bid: await view("AuctionViewFacet", "auctionBidOf", [BigInt(id), a]) }))) : [];
  const pools = hasModule("nftPool") ? await Promise.all([...(await view("NftPoolViewFacet", "nftPoolsOf", [a]))].map((id) => view("NftPoolViewFacet", "nftPoolGet", [id]))) : [];
  return { listings, offers, plans: [...plans, ...sellerPlans.filter((p) => !plans.some((q) => q.plan.id === p.plan.id))], auctions, pools };
}

/** Recent sales across the markets that keep their history (the Bazaar, the auctions, the position market), newest first. */
export async function activity(limit = 40) {
  const out = [];
  if (hasModule("bazaar")) {
    const n = Number(await view("BazaarViewFacet", "bazaarListingCount"));
    for (let id = n; id >= 1 && id > n - 80; id--) {
      const l = await view("BazaarViewFacet", "bazaarListing", [BigInt(id)]);
      if (Number(l.status) === 2) out.push({ market: "bazaar", tokenId: BigInt(l.tokenId), amount: BigInt(l.amount || 1n), currency: BigInt(l.currency), price: BigInt(l.price), from: l.seller, to: l.buyer, at: Number(l.closedAt) });
      else if (Number(l.status) === 1) out.push({ market: "bazaar", listed: true, tokenId: BigInt(l.tokenId), amount: BigInt(l.amount || 1n), currency: BigInt(l.currency), price: BigInt(l.price), from: l.seller, to: null, at: Number(l.listedAt) });
    }
  }
  if (hasModule("auction")) {
    const n = Number(await view("AuctionViewFacet", "auctionCount"));
    for (let id = n; id >= 1 && id > n - 30; id--) {
      const [a, lot] = await Promise.all([view("AuctionViewFacet", "auctionGet", [BigInt(id)]), view("AuctionViewFacet", "auctionLot", [BigInt(id)])]);
      for (const it of lot) if (!same(it.buyer, "0x0000000000000000000000000000000000000000")) out.push({ market: "auction", tokenId: BigInt(it.id), amount: 1n, currency: BigInt(a.currency), price: BigInt(it.price), from: a.seller, to: it.buyer, at: Number(a.settledAt || a.createdAt) });
    }
  }
  if (hasModule("positionMarket")) {
    const n = Number(await view("PositionMarketViewFacet", "positionMarketOrderCount"));
    for (let id = n; id >= 1 && id > n - 30; id--) {
      const o = await view("PositionMarketViewFacet", "positionMarketOrder", [BigInt(id)]);
      if (Number(o.status) === 2) out.push({ market: "position", tokenId: BigInt(o.position.ledgerId), amount: 1n, currency: BigInt(o.currency), price: BigInt(o.price), from: o.seller, to: o.buyer, at: Number(o.closedAt) });
    }
  }
  return out.sort((x, y) => y.at - x.at).slice(0, limit);
}

// --- moves -------------------------------------------------------------------------------------------------------
/** What a payment of `need` takes with it: SEND topped up in your ledger first; ETH sent with the call where short. */
async function pay(currency, need) {
  if (!isEth(currency)) {
    await ensureSend(need);
    return {};
  }
  return { value: await ethShortfall(need) };
}
const deadline = () => BigInt(nowSec() + 600);

/** Buys an ask at its price now (a layaway ask starts its plan with the down payment). */
export async function buy(x) {
  if (same(x.seller, me())) throw refuse("That one is yours: take it down from your Profile instead.");
  if (x.market === "bazaar") return sendAs("BazaarFacet", "bazaarBuy", [x.ref, x.price], { ...(await pay(x.currency, x.price)), label: `Buy listing #${x.ref}` });
  if (x.market === "exchange") return sendAs("ExchangeFacet", "exchangeBuyHero", [x.ref], { ...(await pay(x.currency, x.price)), label: `Buy hero listing #${x.ref}` });
  if (x.market === "auction") {
    const price = BigInt(await view("AuctionViewFacet", "auctionPriceAt", [x.ref, BigInt(nowSec() + 15)]));
    const now = BigInt(await view("AuctionViewFacet", "auctionPriceAt", [x.ref, BigInt(nowSec())]));
    const most = now > price ? now : price; // (a ceiling: you pay the price when it lands, never above this)
    return sendAs("AuctionFacet", "auctionBuy", [x.ref, x.tokenId, most], { ...(await pay(x.currency, most)), label: `Buy from auction #${x.ref}` });
  }
  if (x.market === "pool") {
    const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [x.ref, 1n]);
    if (Number(q.status)) throw refuse("That pool can't sell one right now: its price curve has run out");
    return sendAs("NftPoolFacet", "nftPoolBuy", [x.ref, [x.tokenId], q.total, deadline()], { value: await ethShortfall(q.total), label: `Buy from pool #${x.ref}` });
  }
  if (x.market === "layaway") return sendAs("BnplFacet", "bnplOpen", [x.ref], { ...(await pay(x.currency, BigInt(x.raw.downPayment))), label: `Start a layaway plan on listing #${x.ref}` });
  if (x.market === "position") return sendAs("PositionMarketFacet", "positionMarketBuy", [x.ref, x.price], { ...(await pay(x.currency, x.price)), label: `Buy veSEND position order #${x.ref}` });
  throw refuse("That market isn't open here");
}
/** Takes your ask down (an auction's lot only before anything sold; the rest any time). */
export function cancel(x) {
  if (x.market === "bazaar") return sendAs("BazaarFacet", "bazaarCancel", [x.ref], { label: `Take down listing #${x.ref}` });
  if (x.market === "exchange") return sendAs("ExchangeFacet", "exchangeDelistHero", [x.ref], { label: `Take down hero listing #${x.ref}` });
  if (x.market === "auction") return sendAs("AuctionFacet", "auctionCancel", [x.ref], { label: `Cancel auction #${x.ref}` });
  if (x.market === "layaway") return sendAs("BnplFacet", "bnplCancel", [x.ref], { label: `Take layaway listing #${x.ref} down` });
  if (x.market === "position") return sendAs("PositionMarketFacet", "positionMarketCancel", [x.ref], { label: `Take position order #${x.ref} down` });
  throw refuse("That one can't be taken down here");
}
/** A new price for your ask (the Bazaar and the position market reprice; elsewhere take it down and list again). */
export function reprice(x, price) {
  if (x.market === "bazaar") return sendAs("BazaarFacet", "bazaarUpdatePrice", [x.ref, price], { label: `Reprice listing #${x.ref}` });
  if (x.market === "position") return sendAs("PositionMarketFacet", "positionMarketUpdatePrice", [x.ref, price], { label: `Reprice position order #${x.ref}` });
  throw refuse("This market keeps its price: take it down and list it again");
}

/**
 * Lists what you hold. `how`: "fixed" (the Bazaar: one, or a lot of `amount`), "exchange" (a hero with its gear),
 * "auction" ({ start, floor, decay, step }), "layaway" ({ downBps, installments, days, openDays }), "position".
 */
export async function list(item, how, { currency = SEND, price, amount = 1n, start, floor, decay = 3600, step = 0, downBps = 2500, installments = 4, days = 28, openDays = 7 } = {}) {
  const id = BigInt(item.id);
  if (how === "fixed") {
    if (isStack(id)) return sendAs("BazaarFacet", "bazaarListLot", [id, BigInt(amount), currency, price], { label: `List ${amount} × ${item.name}` });
    return sendAs("BazaarFacet", "bazaarList", [id, currency, price], { label: `List ${item.name}` });
  }
  if (how === "exchange") return sendAs("ExchangeFacet", "exchangeListHero", [subOf(id), currency, price], { label: `List ${item.name} with its gear` });
  if (how === "auction") return sendAs("AuctionFacet", "auctionCreate", [[id], currency, start, floor, 0n, BigInt(decay), BigInt(step)], { label: `Put ${item.name} up for auction` });
  if (how === "layaway") {
    const down = (price * BigInt(downBps) + 9999n) / 10000n;
    return sendAs("BnplFacet", "bnplList", [id, currency, price, down, BigInt(installments), BigInt(days * 86400), BigInt(nowSec() + openDays * 86400)], { label: `Offer ${item.name} on layaway` });
  }
  if (how === "position") return sendAs("PositionMarketFacet", "positionMarketList", [subOf(id), currency, price], { label: `List ${item.name}` });
  throw refuse("Pick how to sell it");
}
/** The ways an item can be sold here. */
export function waysToSell(item) {
  const c = collOf(item.id), out = [];
  if (c === "positions") return hasModule("positionMarket") ? ["position"] : [];
  if (hasModule("bazaar")) out.push("fixed");
  if (c === "heroes" && hasModule("exchange")) out.push("exchange");
  if (isUnique(item.id) && hasModule("auction") && c !== "sendlings") out.push("auction");
  if (isUnique(item.id) && hasModule("bnpl")) out.push("layaway");
  if (["heroes", "gear", "drops"].includes(c) && hasModule("nftPool")) out.push("pool");
  return out;
}
/** The best pool that buys one of `id`'s collection now: { poolId, payout } or null. */
export async function bestPoolFor(id) {
  if (!hasModule("nftPool")) return null;
  const coll = await tryView("NftPoolViewFacet", "nftPoolCollectionOf", [BigInt(id)], 0n);
  if (!coll) return null;
  const [poolId, payout] = await view("NftPoolViewFacet", "nftPoolBestSell", [coll, 1n, 0n, 50n]);
  return BigInt(poolId) ? { poolId: BigInt(poolId), payout: BigInt(payout) } : null;
}
/** Sells one item into the pool that pays most for it now (ETH, at once). */
export async function sellToPool(item) {
  const best = await bestPoolFor(item.id);
  if (!best) throw refuse("No pool is buying that collection right now");
  return sendAs("NftPoolFacet", "nftPoolSell", [best.poolId, [BigInt(item.id)], best.payout, deadline()], { label: `Sell ${item.name} to pool #${best.poolId}` });
}

/** A bid on an id (an item offer), or on `units` of a stack (each at `price`), good for `days`. */
export async function offer(tokenId, { currency = SEND, price, units = 1n, days = 7 }) {
  tokenId = BigInt(tokenId);
  if (!(await myAccount())) throw refuse("Offers are made by Send IDs: sign in with yours first");
  if (isSendlingId(tokenId)) throw refuse("A bid on a Sendling pins what goes with it: make it at the Offers desk (Desks, below), where you see its outfit and pocket first");
  const expires = BigInt(nowSec() + Math.max(1, days) * 86400);
  if (isStack(tokenId)) return sendAs("OffersFacet", "offersPlaceStack", [tokenId, BigInt(units), currency, price, expires], { ...(await pay(currency, price * BigInt(units))), label: "Make an offer" });
  const none = { minLevel: 0n, minShine: 0n, minFriendship: 0n, gearHash: `0x${"0".repeat(64)}`, outfitHash: `0x${"0".repeat(64)}`, minFuel: 0n, pocketHash: `0x${"0".repeat(64)}` };
  return sendAs("OffersFacet", "offersPlaceItem", [tokenId, currency, price, expires, none, 0], { ...(await pay(currency, price)), label: "Make an offer" });
}
/** Accepts a bid on something you hold (all of an item offer; `units` of a stack offer). */
export function accept(o, units = 1n) {
  if (Number(o.kind) === 1) return sendAs("OffersFacet", "offersAccept", [o.id, o.tokenId, o.currency, o.price], { label: `Accept offer #${o.id}` });
  return sendAs("OffersFacet", "offersAcceptStack", [o.id, BigInt(units), o.price], { label: `Sell ${units} into offer #${o.id}` });
}
export const cancelOffer = (o) => sendAs("OffersFacet", o.expired ? "offersRefund" : "offersCancel", [o.id], { label: `${o.expired ? "Refund" : "Cancel"} offer #${o.id}` });

// layaway plans and auction lots, from the Profile
export const payPlan = async (p, sched) => sendAs("BnplFacet", "bnplPay", [p.id], { ...(await pay(p.currency, BigInt(sched.nextAmount))), label: `Pay an installment on plan #${p.id}` });
export const payOff = async (p, sched) => sendAs("BnplFacet", "bnplPayOff", [p.id], { ...(await pay(p.currency, BigInt(sched.remaining))), label: `Pay off plan #${p.id}` });
export const giveUp = (p) => sendAs("BnplFacet", "bnplGiveUp", [p.id], { label: `Give up plan #${p.id}` });
export const forfeit = (p) => sendAs("BnplFacet", "bnplForfeit", [p.id], { label: `Forfeit plan #${p.id}` });
export const settle = (a) => sendAs("AuctionFacet", "auctionSettle", [a.id], { label: `Settle auction #${a.id}` });
export const rebate = (a) => sendAs("AuctionFacet", "auctionClaimRebate", [a.id], { label: `Claim the rebate on auction #${a.id}` });
export const claimPoolFees = (p) => sendAs("NftPoolManageFacet", "nftPoolClaimLpFees", [p.id], { label: `Collect pool #${p.id}'s fees` });
