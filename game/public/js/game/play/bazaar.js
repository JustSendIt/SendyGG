// The NFT Bazaar: fixed-price stalls for every item in the ledger: heroes, gear and drop
// NFTs one at a time, and lots of stackable items, treasures and season items. Pepe the
// Hodler runs the market square.
//   The stalls             every open listing, filtered by kind: buy one (a lot goes whole;
//                          the split shows who gets what), or reprice / pack up yours, or
//                          offer it to the cast
//   Your wares             everything you hold that sells here: pick one, choose how many,
//                          price it (SEND by default) and set it out
//   The crossroads sign    who brought you here: your referrer takes a share of the fee
//                          when you buy, and you earn when the friends you brought buy
//   The traders            the cast set out wares and buy; Rugger tries to sell what isn't his
//   The market board       totals, and any listing by number or by item
//   👑 Owner's desk        the platform fee, and strays that land in the escrow
// Every verb is one real call on the private chain.
import { C, KIND, NET, TOKEN, ethAmount, formatUnits, kindOf, makeId, subOf } from "../../chain.js";
import { CAST, castOf, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtCur, fmtSend, isOwner, live, refuse, sym } from "../../screens/kit.js";
import { ensureSend, ethShortfall, nftName, nftsOf, tryView } from "../../screens/farms/common.js";
import { CLASSES, castMint, freeName, gearEmoji } from "../../screens/kingdom/common.js";
import { burst, flash, flyTo, floatText, reveal } from "../../engine/juice.js";
import { grid, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { E18, YEAR, castLock, compact, goVerb } from "./staking.js";
import { KIND_SEASON, bazaarOffer, catalog, hasSeasons, itemInfo, ledgerIdOf, manifestIcon, splitId } from "./season.js";
import { travelsSlot } from "./travels.js";
import { go } from "../../nav.js";
import { sameText as same } from "../../helpers.js";

const RUGGER = 2;
const DAVE = 4;
const MERLINA = 6;
const PEPE = 7;
const SEND = TOKEN.SEND;
const ETH = TOKEN.ETH;
const isEth = (cur) => BigInt(cur) === ETH;
const ZERO = "0x0000000000000000000000000000000000000000";
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const whoIs = (addr) => (same(addr, me()) ? "you" : CAST[castOf(addr)] ? nm(castOf(addr)) : `${String(addr).slice(0, 8)}…`);
/** An amount in its currency: whole SEND; ETH to 4 decimals, or 6 for crumbs under 0.001. */
const price = (wei, cur) => fmtCur(wei, cur, isEth(cur) ? (BigInt(wei) < 10n ** 15n ? 6 : 4) : 0);
const KIND_WORD = { [KIND.HERO]: "Hero", [KIND.GEAR]: "Gear", [KIND.DROP]: "Drop NFT", [KIND.ITEM]: "Item", [KIND.TREASURE]: "Treasure", [KIND_SEASON]: "Season item" };
/** The stalls' filter chips: every kind the bazaar takes. */
const KINDS = [[null, "All", "🎪"], [KIND.HERO, "Heroes", "🦸"], [KIND.GEAR, "Gear", "🗡️"], [KIND.DROP, "Drops", "🖼️"], [KIND.ITEM, "Items", "🧪"], [KIND.TREASURE, "Treasures", "💎"], [KIND_SEASON, "Season items", "🎩"]];
/** Stackable kinds go out as lots with an amount (bazaarListLot); a buy takes the whole lot. */
const isLot = (k) => k === KIND.ITEM || k === KIND.TREASURE || k === KIND_SEASON;
const SLOT_WORD = ["head", "face", "back", "trail"];
const st = { sel: null, cur: SEND, kind: null, handed: null, chat: null, snap: null, snapAt: 0, names: new Map() };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** The ETH ask a new stall starts at: 0.02 ETH; on the testnet a fifth of a game ETH. */
const ETH_ASK = () => (NET.testnet ? ethText(0.2) : "0.02");
/** On the testnet the cast keep their test ETH for gas: they pay ETH only up to a game ETH. */
const castCanPayEth = (l) => !NET.testnet || !isEth(l.currency) || BigInt(l.price) <= ethAmount(1);
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const fold = (title, sub, tip, ...stations) => h("details.pl-bazaar-fold", h("summary", { "data-tip": tip }, h("span.pl-bazaar-fold-t.display", title), h("small", sub)), grid(...stations));
function wei(input, what) {
  const v = String(input.value || "0").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`${what}: "${input.value}" is not an amount`);
  const [w, f = ""] = v.split(".");
  const out = BigInt(w) * E18 + BigInt((f + "0".repeat(18)).slice(0, 18));
  if (out <= 0n) throw refuse(`${what}: type an amount above zero`);
  return out;
}
const whole = (w) => String((Number(w) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 4, useGrouping: false }));

// The Sendlands' items (realm/citadel/SPEC.md): ledger id KIND.ITEM << 248 | 4 << 200 | type id, words from the
// land's catalogue (public/meta/citadel-catalogue.json, ids are positions + 1)
const CITADEL_SUB = 4n << 200n;
const citadelIdOf = (id) => (kindOf(id) === KIND.ITEM && subOf(id) >> 200n === 4n ? Number(subOf(id) & ((1n << 200n) - 1n)) : 0);
let citadelCat = null;
const citadelCatalogue = () => (citadelCat ??= fetch("/meta/citadel-catalogue.json").then((r) => (r.ok ? r.json() : null)).catch(() => null));

/** One item as words and an icon, read from its own module (heroes, gear, drops, items, treasures, season items, the Sendlands'). */
export async function itemOf(id) {
  id = BigInt(id);
  const key = String(id);
  if (st.names.has(key)) return st.names.get(key);
  const k = kindOf(id);
  let out = { icon: "🎟️", name: await nftName(id), sub: KIND_WORD[k] ?? "Item", rarity: "common", idle: true };
  const cid = citadelIdOf(id);
  if (cid) {
    const c = await citadelCatalogue(), it = c?.items?.[cid - 1], tier = c?.tiers?.[(it?.tier ?? 1) - 1];
    out = { icon: it?.emoji ?? "🏰", emoji: it?.emoji, name: it?.name ?? out.name, sub: `The Sendlands · ${tier?.name ?? ""} ${it?.kind ?? "item"} · ✦${it?.value ?? 0}`, rarity: (it?.tier ?? 1) >= 7 ? "epic" : (it?.tier ?? 1) >= 4 ? "rare" : "common", idle: true };
    st.names.set(key, out);
    return out;
  }
  if (k === KIND_SEASON) {
    // the catalogue's name, rarity and drawn icon (public/meta/seasons/<n>.json, models/meta/manifest.json)
    const sid = subOf(id);
    const info = itemInfo(await catalog(splitId(sid).season), sid);
    const img = await manifestIcon(info);
    out = { icon: img ? `<img src="${img}" alt="" width="40" height="40">` : info.emoji, img, emoji: info.emoji, name: info.name, sub: `Season ${splitId(sid).season} · ${SLOT_WORD[info.slot]} · Lv ${info.level} ${info.rarity}`, rarity: info.rarity, idle: true };
  } else if (k === KIND.ITEM || k === KIND.TREASURE) {
    const name = await tryView("LedgerFacet", "name", [id]);
    out = { icon: k === KIND.ITEM ? "🧪" : "💎", name: name || out.name, sub: KIND_WORD[k], rarity: k === KIND.TREASURE ? "rare" : "common", idle: true };
  }
  if (k === KIND.HERO) {
    const hr = await tryView("HeroViewFacet", "heroGet", [subOf(id)]);
    if (hr) out = { icon: CLASSES[Number(hr.heroClass)]?.emoji ?? "🦸", name: hr.name, sub: `Hero · Lv ${hr.level} ${CLASSES[Number(hr.heroClass)]?.name ?? ""}`, rarity: Number(hr.level) >= 5 ? "epic" : Number(hr.level) >= 3 ? "rare" : "common", idle: Number(hr.status) === 0, worn: [...hr.gear].filter((g) => BigInt(g) !== 0n).length };
  } else if (k === KIND.GEAR) {
    const g = await tryView("EquipFacet", "equipGear", [subOf(id)]);
    if (g) out = { icon: gearEmoji(g.gear.slot), name: g.gear.name || `Gear #${subOf(id)}`, sub: `Gear · rank ${g.gear.rank}`, rarity: Number(g.gear.rank) >= 3 ? "epic" : Number(g.gear.rank) >= 2 ? "rare" : "common", idle: true };
  } else if (k === KIND.DROP) out = { ...out, icon: "🖼️", rarity: "rare" };
  if (k !== KIND.HERO) st.names.set(key, out); // a hero's status changes: read it fresh
  return out;
}

/**
 * Everything an account holds that the bazaar takes: heroes, gear and drop NFTs (one each), and stacks of items,
 * treasures and season items (`stack` how many). Not staking positions (the Relic Exchange's) nor LP shares.
 */
export async function waresOf(addr) {
  const ids = [];
  for (const hid of (await tryView("HeroViewFacet", "heroIdsOf", [addr], [])) ?? []) ids.push([makeId(KIND.HERO, BigInt(hid)), 1n]);
  for (const g of (await tryView("EquipFacet", "equipGearOf", [addr], [])) ?? []) ids.push([BigInt(g.ledgerId), 1n]);
  for (const id of await nftsOf(addr).catch(() => [])) if (kindOf(id) === KIND.DROP) ids.push([id, 1n]);
  const [items, itemBals, treasures, treasureBals] = await Promise.all([tryView("EquipAdminFacet", "equipItems", [], []), tryView("EquipAdminFacet", "equipItemBalancesOf", [addr], []), tryView("TreasureFacet", "treasureSchemas", [], []), tryView("TreasureFacet", "treasureBalancesOf", [addr], [])]);
  [...(itemBals ?? [])].forEach((b, i) => b > 0n && items?.[i] && ids.push([BigInt(items[i].ledgerId), BigInt(b)]));
  [...(treasureBals ?? [])].forEach((b, i) => b > 0n && treasures?.[i] && ids.push([BigInt(treasures[i].ledgerId), BigInt(b)]));
  // the Sendlands' items, once its module is cut: what this address holds of each type
  const citadelTypes = Number((await tryView("CitadelViewFacet", "citadelTypeCount", [], 0n)) ?? 0n);
  if (citadelTypes) {
    const cids = Array.from({ length: citadelTypes }, (_, i) => makeId(KIND.ITEM, CITADEL_SUB | BigInt(i + 1)));
    const bals = await Promise.all(cids.map((cid) => tryView("LedgerFacet", "balanceOf", [addr, cid], 0n)));
    bals.forEach((b, i) => BigInt(b ?? 0n) > 0n && ids.push([cids[i], BigInt(b)]));
  }
  if (hasSeasons()) {
    const [cur] = await view("SeasonsViewFacet", "seasonNow");
    for (let k = Number(cur); k >= Math.max(1, Number(cur) - 11); k--) {
      const [sids, amounts] = await view("SeasonsViewFacet", "seasonItemsHeldBy", [addr, BigInt(k)]);
      [...sids].forEach((sid, i) => ids.push([ledgerIdOf(sid), BigInt(amounts[i])]));
    }
  }
  return Promise.all(ids.map(async ([id, stack]) => ({ id, stack, ...(await itemOf(id)) })));
}

/** Up to 60 open stalls: all of them, or one kind's (bazaarOpenListingsOfKind, page by page). */
async function openStalls() {
  if (st.kind === null) return [...(await view("BazaarViewFacet", "bazaarOpenListings", [0n, 60n]))];
  const out = [];
  let at = 0n;
  for (let i = 0; i < 5 && out.length < 60; i++) {
    const [page, next] = await view("BazaarViewFacet", "bazaarOpenListingsOfKind", [st.kind, at, BigInt(60 - out.length)]);
    out.push(...page);
    if (next >= (await view("BazaarViewFacet", "bazaarOpenCount"))) break;
    at = next;
  }
  return out;
}

/** The open stalls and your wares, read once for the stations that draw together. */
async function snapshot() {
  if (st.snap && Date.now() - st.snapAt < 400) return st.snap;
  st.snapAt = Date.now();
  st.snap = (async () => {
    const [open, mine] = await Promise.all([openStalls(), waresOf(me())]);
    const stalls = await Promise.all([...open].map(async (l) => ({ l, item: await itemOf(l.tokenId), q: await view("BazaarViewFacet", "bazaarQuote", [l.id, me()]) })));
    return { stalls, mine, buyable: stalls.filter((s) => !same(s.l.seller, me())) };
  })();
  return st.snap;
}

/** Buys listing `l` as character i (or the player, i = null): SEND topped up from the wallet, ETH sent with the call if short. */
async function buyAs(i, l) {
  const from = i == null ? me() : C.accounts[i];
  if (i != null && !castCanPayEth(l)) throw refuse(`${CAST[i].name()} keeps their test ETH for gas: at ${price(l.price, l.currency)} this one is for a player to buy (or price it in SEND).`);
  let value = 0n;
  if (isEth(l.currency)) value = await ethShortfall(l.price, from);
  else if (i == null) await ensureSend(l.price, from);
  else await ensureSend(l.price, C.accounts[i]); // the friendly "holds only" refusal, and the faucet top-up for the testnet cast
  return sendAs("BazaarFacet", "bazaarBuy", [l.id, l.price], { from, value, label: i == null ? `Buys listing #${l.id}` : `${nm(i)} buys listing #${l.id}` });
}

/** Character i sets out a hero (minting one first if they hold none idle). */
async function castSells(i, cur, ask) {
  const from = C.accounts[i];
  let w = (await waresOf(from)).filter((x) => x.idle && kindOf(x.id) === KIND.HERO);
  if (!w.length) {
    await castMint(i);
    w = (await waresOf(from)).filter((x) => x.idle && kindOf(x.id) === KIND.HERO);
  }
  if (!w.length) throw refuse(`${CAST[i].name()} has nothing to sell`);
  return sendAs("BazaarFacet", "bazaarList", [w[0].id, cur, ask], { from, label: `${nm(i)} sets out ${w[0].name}` });
}

export default {
  hostWho: PEPE,
  host: async () => {
    const n = await view("BazaarViewFacet", "bazaarOpenCount").catch(() => 0n);
    return n ? `${n} stall${n === 1n ? "" : "s"} open. Heroes, gear, art, potions, treasures, season items: if you hold it, you can sell it here. Bring friends: whoever brought you earns when you buy.` : "Empty square, gm anyway. Set out a hero, a sword, a stack of potions or a season hat at your price and I'll find you a buyer.";
  },
  intro: [
    { who: PEPE, text: "Pepe the Hodler, welcome to the Bazaar. Heroes, gear, drop NFTs, potions, treasures and season items, each at the price its seller picks, in SEND or ETH." },
    { who: PEPE, text: "A hero or a sword sells alone; potions, treasures and season items go out as a lot, and a buyer takes the whole lot. It waits in the bazaar's escrow until someone buys it or you pack it up. The seller gets the price less a 1% fee." },
    { act: "point", text: "And the fee is shared: the buyer's referrer, if they hold at least 10,000 veSEND, gets the referral registry's share of it. Bring your friends." },
  ],

  /** A sale pays at once: nothing here waits to be collected. */
  async ready() {
    return null;
  },

  play(root) {
    useCss("css/play/bazaar.css");
    st.chat = h("div.pl-bazaar-chat", { "aria-live": "polite" });
    st.snap = null;
    st.names.clear();
    // Season Hall's "Sell at the Bazaar": that item comes up picked, priced in SEND
    const handed = bazaarOffer.id;
    if (handed) {
      bazaarOffer.id = null;
      st.sel = st.handed = BigInt(handed);
      st.cur = SEND;
    }
    const g = grid(stalls(), wares(), sign(), traders(), board(), fold("👑 Owner's desk", isOwner() ? "you hold the crown: the fee and the strays are yours" : "only the diamond's owner may pull these", "The bazaar's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", desk()));
    g.classList.add("pl-bazaar-grid");
    root.append(g);
    if (handed) setTimeout(() => root.querySelector(".pl-bazaar-wares")?.closest(".station")?.scrollIntoView({ block: "start" }), 600);
  },
};

// --- the stalls ----------------------------------------------------------------------------------------
/** The ware's picture: a season item's drawn icon, else its emoji. */
const wareArt = (item, size = 44) => (item.img ? h("img", { src: item.img, alt: "", width: size, height: size, loading: "lazy", decoding: "async" }) : item.icon);

function stallCard({ l, item, q }, lead) {
  const mine = same(l.seller, me());
  const many = BigInt(l.amount ?? 1n) > 1n || isLot(Number(l.kind));
  const lotName = BigInt(l.amount ?? 1n) > 1n ? `${item.name} ×${l.amount}` : item.name;
  const reprice = h("input", { type: "number", min: 0, step: "any", value: whole((l.price * 9n) / 10n), "aria-label": `New price for listing #${l.id}`, "data-tip": `A new price in ${sym(l.currency)}, whole tokens` });
  return h(
    `article.pl-bazaar-stall.rarity-${item.rarity}${mine ? ".is-mine" : ""}`,
    { "data-listing": String(l.id) },
    h("div.pl-bazaar-awning", { "aria-hidden": "true" }),
    h("div.pl-bazaar-top",
      h("span.pl-bazaar-ware", { "aria-hidden": "true" }, wareArt(item)),
      h("div.pl-bazaar-who", h("b.pl-bazaar-name", lotName), h("small", `${item.sub} · stall #${l.id} · ${whoIs(l.seller)}`)),
      h(`span.pl-bazaar-price${isEth(l.currency) ? ".is-eth" : ""}`, { "data-tip": `bazaarListing: ${price(l.price, l.currency)}${many ? ` for the whole lot of ${l.amount}` : ""}, ${Number(l.feeBps) / 100}% fee out of it` }, price(l.price, l.currency)),
    ),
    item.worn ? h("small.dim", `Wears ${item.worn} piece${item.worn === 1 ? "" : "s"} of gear: it goes with the hero.`) : null,
    travelsSlot(l.tokenId), // a Toy Box or Sendling: what goes with it (borrowed pieces never do; its pocket by token address)
    rewards([
      { icon: "🧑‍🍳", text: `seller ${price(q.sellerGets, l.currency)}`, kind: "green" },
      q.referralCut ? { icon: "🪧", text: `${whoIs(q.referrer)} (your referrer) ${price(q.referralCut, l.currency)}`, kind: "ice" } : null,
      { icon: "🏦", text: `treasury ${price(q.toTreasury, l.currency)}` },
    ]),
    mine
      ? h("div.stack",
          h("div.pl-bazaar-offers", h("span.kicker", "Offer it to"), [PEPE, MERLINA].filter((i) => C.accounts[i] && !same(C.accounts[i], me())).map((i) =>
            verb(CAST[i].name(), `${CAST[i].name()} buys your listing with their own ${sym(l.currency)} (bazaarBuy, sent by them); their referrer, if any, takes a share of the fee`, async () => ({ r: await buyAs(i, l), i }), {
              icon: CAST[i].emoji, kind: "ghost", fn: "BazaarFacet.bazaarBuy", xp: 25, sound: "cashout", done: `${CAST[i].name()} bought ${item.name}`,
              after: ({ r, i: b }, btn) => {
                const e = eventOf(r, "BazaarSold");
                burst(btn, { kind: "coins", count: 24 });
                const hud = document.querySelector(isEth(l.currency) ? "#hud-eth" : "#hud-send");
                if (hud) flyTo(btn, hud, { icon: isEth(l.currency) ? "Ξ" : "🪙", count: 10 });
                if (e) chat(PEPE, `${CAST[b].name()} paid ${price(e.price, l.currency)}. You got ${price(e.price - e.fee, l.currency)}${e.referralCut ? `, and ${whoIs(e.referrer)} earned ${price(e.referralCut, l.currency)} for bringing them` : ""}.`);
              },
            }),
          )),
          h("div.pl-bazaar-reprice", h("label.field", `New price (${sym(l.currency)})`, reprice),
            verb("Reprice", "bazaarUpdatePrice(listingId, newPrice): changes your asking price; a buyer's ceiling protects them from a raise", () => sendAs("BazaarFacet", "bazaarUpdatePrice", [l.id, wei(reprice, "New price")], { label: `Reprices stall #${l.id}` }), { icon: "🏷️", kind: "ghost", fn: "BazaarFacet.bazaarUpdatePrice", xp: 8, sound: "tap", done: "Price changed" })),
          verb("Pack it up", `bazaarCancel(listingId): takes your ${many ? `whole lot (${l.amount})` : "item"} back from the escrow. Works even while the bazaar is paused.`, () => sendAs("BazaarFacet", "bazaarCancel", [l.id], { label: `Packs up stall #${l.id}` }), { icon: "📦", kind: "ghost", fn: "BazaarFacet.bazaarCancel", xp: 10, sound: "close", done: `${lotName} is back with you` }),
        )
      : verb(`Buy ${lotName}`, `bazaarBuy(listingId, maxPrice): pays ${price(l.price, l.currency)}${isEth(l.currency) ? " from your vault ETH, or sent from your wallet" : " from your vault (topped up from your wallet)"}; ${many ? `the whole lot of ${l.amount} is yours at once` : "the item is yours at once"}${Number(l.kind) === KIND_SEASON ? ", and you may wear it at Season Hall" : ""}`, async () => ({ r: await buyAs(null, l) }), {
          icon: "🛍️", big: lead, kind: lead ? "gold" : "primary", fn: "BazaarFacet.bazaarBuy", xp: 35, sound: "cashout", win: true, done: `${lotName} is yours`,
          after: async ({ r }, btn) => {
            const e = eventOf(r, "BazaarSold");
            flash("rgba(255,255,255,.22)", 360);
            burst(btn, { kind: "confetti", count: 30 });
            await reveal({ title: lotName, subtitle: item.sub, icon: item.emoji ?? item.icon, rarity: item.rarity === "uncommon" ? "rare" : item.rarity, note: e?.referralCut ? `Your referrer ${whoIs(e.referrer)} earned ${price(e.referralCut, l.currency)} of the fee.` : Number(l.kind) === KIND_SEASON ? "Bought. Wear it under Your look at Season Hall." : "Bought. Name a referrer at the crossroads sign and they earn from your next buy." });
          },
        }),
  );
}

function stalls() {
  const chips = h("div.row.pl-bazaar-kinds", { role: "radiogroup", "aria-label": "Show stalls of" });
  const drawChips = () => clear(chips, KINDS.map(([k, label, icon]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(st.kind === k), "data-tip": k === null ? "Every open stall (bazaarOpenListings)" : `Only ${label.toLowerCase()} (bazaarOpenListingsOfKind(${k}, …))`, onclick: () => ((st.kind = k), (st.snap = null), drawChips(), body.redraw()) }, `${icon} ${label}`)));
  const body = live(async (el) => {
    const { stalls: list, buyable } = await snapshot();
    queueMicrotask(() => el.closest(".station")?.classList.toggle("station-glow", buyable.length > 0 && st.handed === null));
    if (!list.length) return h("div.pl-bazaar-empty", say(PEPE, st.kind === null ? "Not a single stall open. Call the traders over, or set out one of your wares." : `No ${KINDS.find(([k]) => k === st.kind)[1].toLowerCase()} for sale right now. Set out one of yours, or look at the other stalls.`));
    const first = st.handed === null ? buyable[0] : null; // while Season Hall's item waits to be set out, that is the big move
    return h("div.pl-bazaar-stalls", [...list].reverse().map((s) => stallCard(s, Boolean(first) && s.l.id === first.l.id)));
  });
  drawChips();
  // Bazaar Offers stands next door (module offers): bids on anything sold here, part-buys, several stalls, gifts
  const offers = C.world?.modules?.some((m) => m.id === "offers")
    ? h("div.row", h("button.chip.btnlike", { type: "button", "data-tip": "The Offers desk: bid on anything sold here, even when nobody is selling it; or buy part of a lot, several stalls at once, or a gift for a friend", onclick: () => document.dispatchEvent(new CustomEvent("market:desk", { detail: "offers", cancelable: true })) && go("loc/offers") }, "🏷️ Bid instead, at the Offers desk →"))
    : null;
  return station({ icon: "🎪", title: "The stalls", desc: "Everything for sale, at its seller's price: one hero, sword or drop at a time, or a lot of potions, treasures or season items that a buy takes whole. Each stall shows how its price splits: the seller, your referrer (when you have one who qualifies) and the treasury.", wide: true, children: [chips, offers, st.chat, body].filter(Boolean) });
}

// --- your wares ------------------------------------------------------------------------------------------
function wares() {
  const ask = h("input", { type: "number", min: 0, step: "any", value: "500000", "aria-label": "Asking price", "data-tip": "Your asking price, in whole SEND or ETH: for the whole lot" });
  const many = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "How many", "data-tip": "How many go in the lot (potions, treasures and season items stack; a buyer takes the whole lot)" });
  const curRow = h("div.row", { role: "radiogroup", "aria-label": "Currency" });
  const drawCur = () => clear(curRow, [[SEND, "🪙 SEND"], [ETH, "Ξ ETH"]].map(([c, label]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(st.cur === c), "data-tip": `Ask for ${sym(c)}${c === SEND ? " (the default)" : ""}`, onclick: () => ((st.cur = c), (ask.value = c === ETH ? ETH_ASK() : "500000"), drawCur()) }, label)));
  drawCur();
  const amountOf = (sel) => {
    const v = Math.floor(Number(many.value));
    if (!(v >= 1)) throw refuse("How many: at least 1.");
    if (BigInt(v) > sel.stack) throw refuse(`You hold ${sel.stack} of ${sel.name}.`);
    return BigInt(v);
  };
  const body = live(async (el) => {
    const { mine, buyable } = await snapshot();
    const lead = !buyable.length || (st.handed !== null && st.handed === st.sel); // nothing to buy, or Season Hall sent this one to sell
    queueMicrotask(() => el.closest(".station")?.classList.toggle("station-glow", lead));
    const sellable = mine.filter((w) => w.idle);
    if (!sellable.length) {
      return h("div.stack",
        say(PEPE, mine.length ? "Your heroes are all busy. Bring one home idle, or summon a fresh one to sell." : "Nothing to sell yet. Summon a hero right here, or win gear, potions, treasures and season items around Sendy Universe."),
        h("div.station-actions",
          verb("Summon a hero to sell", "HeroFacet.heroMint: mints a level-1 warrior to you, paying the mint price in ETH from your wallet", async () => {
            const [name, cfg] = await Promise.all([freeName("Stallion"), view("HeroViewFacet", "heroConfig")]);
            return sendAs("HeroFacet", "heroMint", [name, true, 0n, me()], { value: cfg.mintPrice, label: `Summons ${name}` });
          }, { icon: "✨", big: !buyable.length, kind: !buyable.length ? "gold" : "primary", step: !buyable.length ? "fr-bazaar" : null, xp: 15, sound: "magic", fx: "magic", done: "A hero joins you" }),
          goVerb("To Hero Hall →", "Walks to Hero Hall, where heroes are minted and levelled", "hero", { big: false, kind: "ghost" }),
        ),
      );
    }
    if (st.sel === null || !sellable.some((w) => w.id === st.sel)) st.sel = sellable[0].id;
    const sel = sellable.find((w) => w.id === st.sel);
    const lot = isLot(kindOf(sel.id));
    if (!lot) many.value = "1";
    else if (BigInt(Math.floor(Number(many.value)) || 0) > sel.stack) many.value = String(sel.stack);
    // where it stands at the stalls: a unique item's one listing, or the lots of the same item out now
    let standing = null;
    if (!lot) {
      const listedAt = await view("BazaarViewFacet", "bazaarListingOfToken", [sel.id]);
      if (listedAt) standing = h("small.dim", `bazaarListingOfToken: already on stall #${listedAt}`);
    } else {
      const [others] = await view("BazaarViewFacet", "bazaarOpenListingsOfToken", [sel.id, 0n, 20n]);
      if (others.length) {
        const cheapest = [...others].sort((a, b) => (a.price * b.amount < b.price * a.amount ? -1 : 1))[0];
        standing = h("small.dim", { "data-tip": "bazaarOpenListingsOfToken: every open lot of this very item" }, `${others.length} lot${others.length === 1 ? "" : "s"} of ${sel.name} out now; the cheapest is ${price(cheapest.price, cheapest.currency)} for ${cheapest.amount}.`);
      }
    }
    return h("div.stack",
      h("div.loot-grid", mine.map((w) => tile({ icon: w.icon, title: w.stack > 1n ? `${w.name} ×${w.stack}` : w.name, sub: w.idle ? w.sub : `${w.sub} · busy`, rarity: w.rarity, selected: w.id === st.sel, tip: w.idle ? `Pick ${w.name} to sell` : `${w.name} is busy (training, questing or fighting) and cannot be listed until it is idle`, onclick: w.idle ? () => ((st.sel = w.id), body.redraw()) : null }))),
      standing,
      lot ? h("div.row", h("label.field", `How many (of ${sel.stack})`, many), presets(many, [["1", "1"], [`All ${sel.stack}`, String(sel.stack)]])) : null,
      h("div.station-actions",
        verb(`Set out ${sel.name}`, lot ? "bazaarListLot(tokenId, amount, currency, price): that many go into the bazaar's escrow as one lot at your price, until it sells (a buyer takes the whole lot) or you pack it up" : "bazaarList(tokenId, currency, price): your item goes into the bazaar's escrow at your price until it sells or you pack it up", () => (lot ? sendAs("BazaarFacet", "bazaarListLot", [sel.id, amountOf(sel), st.cur, wei(ask, "Asking price")], { label: `Sets out ${many.value} × ${sel.name}` }) : sendAs("BazaarFacet", "bazaarList", [sel.id, st.cur, wei(ask, "Asking price")], { label: `Sets out ${sel.name}` })), {
          icon: "🏷️", big: lead, kind: lead ? "gold" : "primary", fn: ["BazaarFacet.bazaarList", "BazaarFacet.bazaarListLot"], xp: 25, sound: "coins", done: `${sel.name} is on a stall`,
          after: (r, b) => {
            const e = eventOf(r, "BazaarListed");
            flyTo(b, document.querySelector(".pl-bazaar-stalls") ?? b, { icon: sel.emoji ?? (sel.img ? "🎁" : sel.icon), count: 3 });
            if (e) floatText(b, `Stall #${e.listingId}`, { kind: "info" });
            chat(PEPE, `${sel.name} is out. I'll shout about it. Loudly.`);
            st.handed = null;
          },
        }),
      ),
    );
  });
  return station({ icon: "🧺", title: "Your wares", desc: "Everything you hold that sells here: heroes, gear and drop NFTs one at a time; potions, treasures and season items as a lot of as many as you like. Set a price in SEND (or ETH) for the whole lot and set it out. Busy heroes (training, questing, fighting) stay home. Staking positions sell at the Relic Exchange; LP shares don't sell here.", children: [h("div.pl-bazaar-wares", body), h("div.row", h("label.field", "Asking price", ask), curRow), presets(ask, NET.testnet ? [["100,000", "100000"], ["500,000", "500000"], [`${ethText(0.2)} ETH`, ethText(0.2)], [`${ethText(1)} ETH`, ethText(1)]] : [["100,000", "100000"], ["500,000", "500000"], ["0.02 ETH", "0.02"], ["0.1 ETH", "0.1"]])] });
}

// --- the crossroads sign: referrals ----------------------------------------------------------------------
function sign() {
  const body = live(async () => {
    const [mine, cfg, pepe] = await Promise.all([tryView("ReferralFacet", "referralInfo", [me()]), tryView("ReferralFacet", "referralConfig", []), tryView("ReferralFacet", "referralInfo", [C.accounts[PEPE]])]);
    if (!mine || !cfg) return h("p.dim", "The referral registry isn't built in this diamond: every fee goes to the treasury.");
    const ref = mine.referrer;
    const refInfo = ref !== ZERO ? await tryView("ReferralFacet", "referralInfo", [ref]) : null;
    return h("div.stack",
      rewards([
        { icon: "🪧", text: ref === ZERO ? "Nobody brought you yet" : `Brought by ${whoIs(ref)}`, kind: ref === ZERO ? "" : "green" },
        refInfo ? { icon: refInfo.qualified ? "✅" : "⛔", text: refInfo.qualified ? `${whoIs(ref)} qualifies: ${compact(refInfo.votingPower)} veSEND` : `${whoIs(ref)} holds ${compact(refInfo.votingPower)} veSEND, under the ${compact(cfg.minReferralStakePower)} bar`, kind: refInfo.qualified ? "green" : "red" } : null,
        { icon: "✂️", text: `Referrers get ${Number(cfg.referralFeeBps) / 100}% of each fee`, kind: "ice" },
        { icon: "🐸", text: same(pepe?.referrer, me()) ? `You brought Pepe: you earn when he buys (you hold ${compact(mine.votingPower)} veSEND)` : "Pepe hasn't named you yet" },
      ]),
    );
  });
  return station({
    icon: "🪧",
    title: "The crossroads sign",
    desc: "The referral registry decides who earns: when you buy, your referrer gets its share of the fee, if they hold at least 10,000 veSEND and aren't banned. The cut is paid at once, in the sale's currency.",
    children: [body],
    actions: [
      verb("Name Dave your referrer", "ReferralFacet.referralSet: names Diamond Dave as the friend who brought you (once; changing later waits 30 days)", () => sendAs("ReferralFacet", "referralSet", [C.accounts[DAVE]], { label: "Names Diamond Dave as referrer" }), { icon: "💎", kind: "ghost", xp: 10, done: "Diamond Dave brought you" }),
      verb("Dave locks veSEND", `Diamond Dave locks ${compact((NET.testnet ? 2_000_000n : 50_000_000n) * E18)} SEND for 4 years at the Staking Temple, so he clears the 10,000 veSEND bar`, () => castLock(DAVE, (NET.testnet ? 2_000_000n : 50_000_000n) * E18, 4 * YEAR), { icon: "🔒", kind: "ghost", xp: 10, done: "Dave locked up" }),
      verb("Pepe names you", "ReferralFacet.referralSet, sent by Pepe: he names you as the friend who brought him, so you earn a share of the fee whenever he buys (if you hold 10,000 veSEND)", () => sendAs("ReferralFacet", "referralSet", [me()], { from: C.accounts[PEPE], label: `${nm(PEPE)} names you his referrer` }), { icon: "🐸", kind: "ghost", xp: 10, done: "Pepe named you" }),
    ],
  });
}

// --- the traders -----------------------------------------------------------------------------------------
function traders() {
  const faces = live(async () => {
    const counts = await Promise.all([MERLINA, PEPE, RUGGER].map((i) => view("BazaarViewFacet", "bazaarListingsOf", [C.accounts[i]])));
    return h("div.pl-bazaar-faces", [MERLINA, PEPE, RUGGER].map((i, k) => h("span.chip", { "data-tip": `bazaarListingsOf: ${CAST[i].name()}'s open stalls` }, `${CAST[i].emoji} ${CAST[i].name()}: ${counts[k].length} out`)));
  });
  return station({
    icon: "👥",
    title: "The traders",
    desc: "The cast trade from their own accounts: Merlina sells heroes she summons, Pepe buys the cheapest stall (and earns you a cut if he named you), Rugger tries his luck.",
    children: [faces],
    actions: [
      verb("Merlina sets out a hero", "Merlina summons a hero if she has none idle, then lists it for 400,000 SEND (bazaarList, sent by her)", () => castSells(MERLINA, SEND, 400_000n * E18), { icon: "🧙", kind: "ghost", fn: "BazaarFacet.bazaarList", xp: 10, sound: "coins", done: "Merlina set out a hero", after: () => chat(MERLINA, "Trained them myself. Mostly. Four hundred thousand, no haggling.") }),
      verb("Merlina wants ETH", `Merlina summons a hero if she has none idle, then lists it for ${price(NET.testnet ? ethAmount(0.5) : 3n * 10n ** 16n, ETH)} (bazaarList, sent by her)`, () => castSells(MERLINA, ETH, NET.testnet ? ethAmount(0.5) : 3n * 10n ** 16n), { icon: "Ξ", kind: "ghost", fn: "BazaarFacet.bazaarList", xp: 10, sound: "coins", done: "Merlina set out a hero for ETH" }),
      verb("Pepe buys the cheapest", "Pepe buys the cheapest SEND stall that isn't his (bazaarBuy, sent by him); if he named you his referrer and you hold 10,000 veSEND, you earn a share of the fee", async () => {
        const { stalls: list } = await snapshot();
        const pick = list.filter((s) => !same(s.l.seller, C.accounts[PEPE]) && !isEth(s.l.currency)).sort((a, b) => (a.l.price < b.l.price ? -1 : 1))[0];
        if (!pick) throw refuse("No SEND stall for Pepe to buy: have Merlina set one out first.");
        return buyAs(PEPE, pick.l);
      }, {
        icon: "🐸", kind: "ghost", fn: "BazaarFacet.bazaarBuy", xp: 10, sound: "cashout", done: "Pepe bought something",
        after: (r, b) => {
          const e = eventOf(r, "BazaarSold");
          if (e?.referralCut && same(e.referrer, me())) {
            floatText(b, `+${price(e.referralCut, SEND)} referral`, { kind: "gain", big: true });
            flyTo(b, document.querySelector("#hud-send") ?? b, { icon: "🪙", count: 6 });
            chat(PEPE, `You brought me here, so ${price(e.referralCut, SEND)} of that fee is yours. gm, partner.`);
          } else chat(PEPE, "Bought! Name me as your friend at the sign next time and somebody earns from it.");
        },
      }),
      verb("Rugger sells your hero", "Rugger calls bazaarList on your hero (or on an item sitting on a stall), which isn't his. Only an item's holder may list it: the bazaar refuses him (BazaarNotHolder).", async () => {
        const hero = (await waresOf(me())).find((x) => kindOf(x.id) === KIND.HERO);
        const stall = (await snapshot()).stalls.find((x) => !same(x.l.seller, C.accounts[RUGGER]));
        const target = hero?.id ?? stall?.l.tokenId;
        if (!target) throw refuse("Nothing in the square for Rugger to try to sell. Summon a hero first.");
        return sendAs("BazaarFacet", "bazaarList", [target, SEND, 1n * E18], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries to sell what isn't his` });
      }, { icon: "🦹", kind: "ghost", fn: "BazaarFacet.bazaarList", xp: 10, expectRevert: true, revertText: "The bazaar checked the ledger", done: "Rugger's scam" }),
    ],
  });
}

// --- the market board ----------------------------------------------------------------------------------
function board() {
  const no = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Stall number", "data-tip": "A listing number, from 1" });
  const found = h("div.pl-bazaar-found");
  const body = live(async () => {
    const [c, count, open, mine] = await Promise.all([view("BazaarViewFacet", "bazaarConfig"), view("BazaarViewFacet", "bazaarListingCount"), view("BazaarViewFacet", "bazaarOpenCount"), view("BazaarViewFacet", "bazaarListingsOf", [me()])]);
    return h("div.stack",
      h("div.pl-bazaar-stats",
        stat({ label: "Platform fee", value: `${Number(c.feeBps) / 100}%`, icon: "🎟️", kind: "gold", tip: `bazaarConfig: at most ${Number(c.maxFeeBps) / 100}%; a listing keeps the fee it was listed with unless the owner lowers it` }),
        stat({ label: "Sales", value: String(c.sales), icon: "🤝", tip: "bazaarConfig.sales" }),
        stat({ label: "Stalls open", value: String(open), icon: "🎪", tip: "bazaarOpenCount" }),
        stat({ label: "Listings ever", value: String(count), icon: "📜", tip: "bazaarListingCount" }),
      ),
      rewards([
        { icon: "🪙", text: `${fmtSend(c.volumeSend, 0)} traded`, kind: "green" },
        { icon: "Ξ", text: `${price(c.volumeEth, ETH)} traded`, kind: "ice" },
        { icon: "🏦", text: `fees ${fmtSend(c.feesSend, 0)} + ${price(c.feesEth, ETH)}` },
        { icon: "🪧", text: `referrers got ${fmtSend(c.referralSend, 0)} + ${price(c.referralEth, ETH)} of it`, kind: "ice" },
        { icon: "🙋", text: `${mine.length} stall${mine.length === 1 ? "" : "s"} of yours` },
      ]),
    );
  });
  return station({
    icon: "📋",
    title: "The market board",
    desc: "The bazaar's totals, and any listing it ever took, open or closed: a hero alone or a whole lot.",
    children: [body, h("label.field", "Stall #", no), found],
    actions: [
      verb("Read the stall", "bazaarListing(listingId): any listing, open or closed, with how many it holds, who bought it and who earned the referral cut; for a lot, bazaarEscrowed(id): how many of that item the escrow holds for open lots", async () => {
        const l = await view("BazaarViewFacet", "bazaarListing", [BigInt(no.value || 0)]);
        const item = await itemOf(l.tokenId);
        const status = ["—", "🟢 open", "✅ sold", "📦 packed up"][Number(l.status)];
        const held = isLot(Number(l.kind)) ? await view("BazaarViewFacet", "bazaarEscrowed", [l.tokenId]) : null;
        clear(found, tile({ icon: item.icon, title: `Stall #${l.id}: ${status}`, sub: `${l.amount > 1n ? `${l.amount} × ` : ""}${item.name} · ${price(l.price, l.currency)} · ${whoIs(l.seller)}${Number(l.status) === 2 ? ` → ${whoIs(l.buyer)}${l.referralCut ? `, ${whoIs(l.referrer)} earned ${price(l.referralCut, l.currency)}` : ""}` : ""}${held !== null ? ` · ${held} in open lots` : ""}`, rarity: Number(l.status) === 1 ? "rare" : "common" }));
        return true;
      }, { icon: "📜", kind: "ghost", fn: ["BazaarViewFacet.bazaarListing", "BazaarViewFacet.bazaarEscrowed"], done: "Stall read", sound: "magic" }),
    ],
  });
}

// --- the owner's desk ----------------------------------------------------------------------------------
function desk() {
  const fee = h("input", { type: "number", min: 0, max: 5, step: 0.1, value: "1", "aria-label": "Platform fee in percent", "data-tip": "The platform fee for new listings, in percent (at most 5)" });
  const info = live(async () => {
    const c = await view("BazaarViewFacet", "bazaarConfig");
    const strays = await tryView("LedgerFacet", "balanceOf", [c.escrow, SEND], 0n);
    return h("small.mute", { "data-tip": "bazaarConfig" }, `Escrow ${String(c.escrow).slice(0, 10)}… holds only listed items; ${fmtSend(strays, 0)} of stray SEND sits there now. Fees go to the treasury ${whoIs(c.treasury)}.`);
  });
  return station({
    icon: "⚖️",
    title: "The bazaar's levers",
    desc: "The owner sets the fee new listings pay (standing ones keep theirs, or a lower one) and returns anything that landed in the escrow outside a listing. A listed item, or any unit of an open lot, can never be swept.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("label.field", "Fee (%)", fee), presets(fee, [["0%", "0"], ["1%", "1"], ["2.5%", "2.5"], ["5%", "5"]])],
    actions: [
      verb("Set the fee", "bazaarSetFee(bps): the fee new listings pay, at most 5%. Only the diamond's owner may.", () => sendAs("BazaarFacet", "bazaarSetFee", [BigInt(Math.round(Number(fee.value) * 100))], { label: "Sets the bazaar fee" }), { icon: "🎟️", kind: "ghost", fn: "BazaarFacet.bazaarSetFee", xp: 10, done: "Fee set" }),
      verb("Drop 1,000 SEND in the escrow", "A plain ledger transfer (LedgerFacet.transfer) of 1,000 SEND into the bazaar's escrow: no listing counts it, so the sweep beside this can return it", async () => {
        const c = await view("BazaarViewFacet", "bazaarConfig");
        await ensureSend(1_000n * E18);
        return sendAs("LedgerFacet", "transfer", [c.escrow, SEND, 1_000n * E18], { label: "Drops SEND into the bazaar escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "bazaarSweepStranded(id, to): returns SEND (or an item with no listing) that reached the escrow to you. Only the diamond's owner may.", () => sendAs("BazaarFacet", "bazaarSweepStranded", [SEND, me()], { label: "Sweeps the bazaar escrow" }), { icon: "🧹", kind: "ghost", fn: "BazaarFacet.bazaarSweepStranded", xp: 10, sound: "coins", done: "Strays swept home" }),
    ],
  });
}
