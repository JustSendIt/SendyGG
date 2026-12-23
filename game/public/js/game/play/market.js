// The Send Marketplace: every market of the world in one (the owner, 2026-12-04: "Combine all of these market places
// into one Send Marketplace that keeps the functionality of every market place, reduced all the fees to 1%"), laid
// out the way the big NFT marketplaces are, in Sendy's own colours. Pepe the Hodler runs it.
//   Explore     the collections, then every item for sale in every market as one grid: filter by how it sells
//               (buy now, auction, pool, layaway), currency, price and collection; sort; search
//   An item     its picture, every way to buy it (each market's price), its offers, and, when it's yours, sell it
//               (a fixed price, the Hero Exchange, a Dutch auction, layaway, into a pool) or accept an offer
//   Profile     what you hold, your listings, the offers you made and the ones on your things, layaway plans,
//               auctions (settle, rebates) and pools (collect fees)
//   Activity    the latest sales and listings
//   Desks       each market's own counter, with every lever it has (the cast traders, a pool's timelocks, the
//               owner's desk): the old buildings' rooms, kept whole
// One fee: every market takes 1% or less of a sale (market-data.js `fees`). Every verb is one real call.
import { me } from "../../game.js";
import { act, fmtCur, span } from "../../screens/kit.js";
import { hasModule, tokenImg, who } from "../../screens/farms/common.js";
import { errorBox } from "../../engine/oops.js";
import { clear, h } from "../../ui.js";
import { SENDRH, loadSendrhMe } from "../../engine/guest.js";
import { myRhPicture, withRhFace } from "../../sendrh/face.js";
import { useCss } from "../../engine/ui-game.js";
import { trapFocus } from "../../engine/focus.js";
import {
  COLLECTIONS, ETH, MARKETS, SEND, accept, activity, asks, bestPoolFor, bidsOn, buy, cancel, cancelOffer, claimPoolFees, collById, collOf, describe, fees, forfeit,
  forgetAsks, giveUp, holdings, isEth, isStack, isUnique, list, mine, offer, payOff, payPlan, rebate, reprice, same, sellToPool, settle, waysToSell,
} from "./market-data.js";
import { bazaarOffer } from "./season.js";

const PEPE = 7;
const DESKS = [
  ["bazaar", "🎪", "The Bazaar's counter", "Stalls by kind, lots, your referral sign, the traders and the owner's levers"],
  ["offers", "📝", "The Offers desk", "Bids with conditions: a Sendling's outfit and pocket pinned, level, Shine, Frenship; part-buys, many at once, buying for a friend"],
  ["auction", "🔨", "The Auction podium", "Lots of up to 20 on one falling price, start delays and steps, rebates"],
  ["nftPool", "🏊", "The Pool counter", "Open a pool on a price curve, restock it, reprice it on a timelock, hand it over"],
  ["exchange", "🦸", "The Hero Exchange floor", "Heroes with their gear, the trading floor and its board"],
  ["positionMarket", "🔒", "The veSEND counter", "Locked positions: what each earns, votes, and when its lock ends"],
  ["bnpl", "🧾", "The Layaway counter", "Plans on layaway: terms, payments, forfeits, the shop's own levers"],
];
const DESK_MODULE = { bazaar: "bazaar", offers: "offers", auction: "auction", nftPool: "nftPool", exchange: "exchange", positionMarket: "positionMarket", bnpl: "bnpl" };
const WAY_WORDS = { fixed: ["🏷️", "Fixed price"], exchange: ["🦸", "Hero Exchange"], auction: ["🔨", "Dutch auction"], layaway: ["🧾", "Layaway"], pool: ["🏊", "Sell to a pool"], position: ["🔒", "Fixed price"] };
const SALE_FILTERS = [["buy", "Buy now"], ["auction", "Auction"], ["pool", "Pool"], ["layaway", "Layaway"]];
const SORTS = [["low", "Price: low to high"], ["high", "Price: high to low"], ["new", "Recently listed"], ["ending", "Ending soon"]];
const st = { tab: "explore", coll: null, sale: new Set(), cur: null, min: "", max: "", sort: "new", q: "", ctx: null, root: null, sheet: null, profileTab: "items" };

/** An amount in its currency: whole SEND; ETH to 4 places (6 for crumbs). */
const money = (wei, cur) => fmtCur(wei, cur, isEth(cur) ? (BigInt(wei) < 10n ** 15n ? 6 : 4) : 0);
const whoIs = (addr) => (same(addr, me()) ? "you" : who(addr));
const nowSec = () => Math.floor(Date.now() / 1000);
/** A decimal amount ("1.5") in wei, or null. */
function toWei(text) {
  const v = String(text ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [w, f = ""] = v.split(".");
  return BigInt(w) * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18));
}
const saleOf = (x) => (x.market === "bazaar" || x.market === "exchange" || x.market === "position" ? "buy" : x.market);
const rarity = (r) => `rar-${String(r ?? "common").toLowerCase()}`;

/** A picture of an item: its own image, the chain's card for unique things, else its emoji. */
function art(id, info, cls = "mk-art") {
  const box = h(`div.${cls}.${rarity(info?.rarity)}`);
  const emoji = () => h("span.mk-emoji", { "aria-hidden": "true" }, info?.emoji ?? (String(info?.icon ?? "").startsWith("<") ? "🎟️" : info?.icon ?? "🎟️"));
  const img = info?.img ? h("img", { src: info.img, alt: "", loading: "lazy", decoding: "async" }) : isUnique(id) || collOf(id) === "positions" ? tokenImg(BigInt(id), { alt: info?.name ?? "Token card", cls: "mk-img" }) : null;
  // a picture that won't load (an image the drop names elsewhere) shows the item's emoji instead
  img?.addEventListener?.("error", () => img.isConnected && img.replaceWith(emoji()), { once: true });
  box.append(img ?? emoji());
  return box;
}

// --- the frame: header, tabs, the sheet --------------------------------------------------------------------------
function frame() {
  const search = h("input.mk-search", { type: "search", placeholder: "Search items, collections and sellers", "aria-label": "Search the marketplace", "data-tip": "Type a name: the lists narrow to items, collections and sellers that match", value: st.q });
  let t = 0;
  search.oninput = () => {
    clearTimeout(t);
    t = setTimeout(() => ((st.q = search.value.trim().toLowerCase()), st.tab !== "explore" && (st.tab = "explore"), draw()), 250);
  };
  const tabs = [["explore", "🧭 Explore"], ["activity", "📈 Activity"], ["profile", "👤 Profile"], ["desks", "🗝️ Desks"]];
  const nav = h("nav.mk-tabs", { role: "tablist", "aria-label": "Send Marketplace" }, tabs.map(([id, label]) => h("button.mk-tab", { type: "button", "data-tip": `Show ${label.replace(/^\S+\s/, "")}`, role: "tab", "aria-selected": String(st.tab === id), onclick: () => ((st.tab = id), draw()) }, label)));
  const feeLine = h("span.mk-fee", { "data-tip": "Every market here takes 1% or less of a sale: the Bazaar and its offers, the Hero Exchange, auctions and the veSEND market 1%, pools 0.25%, layaway none" }, "One fee: 1%");
  fees()
    .then((f) => {
      const top = Math.max(...Object.values(f).filter((x) => Number.isFinite(x)));
      if (Number.isFinite(top) && top > 100) feeLine.textContent = `Fees up to ${top / 100}%`;
    })
    .catch(() => {});
  return h("header.mk-head", h("div.mk-brand", h("span.mk-logo", { "aria-hidden": "true" }, "🛍️"), h("div", h("h2.display.mk-title", "Send Marketplace"), h("small.mk-tag", "Every market in Sendy Universe, in one place"))), search, feeLine, nav);
}
function draw() {
  const root = st.root;
  if (!root) return;
  const body = h("div.mk-body");
  clear(root, frame(), body);
  const views = { explore, activity: activityView, profile, desks };
  (views[st.tab] ?? explore)(body).catch((e) => clear(body, errorBox("The marketplace didn't load", "Try again in a moment.", { detail: e?.message ?? e, retry: () => draw() })));
}
const redraw = () => (forgetAsks(), draw(), st.sheet?.redraw?.());
/** Runs a move with the game's toasts and busy lock, then reads everything again. */
const run = (label, fn, o = {}) => act(label, fn, { sound: "coins", ...o }).then((r) => (r && redraw(), r));

/** A full-height sheet over the page (an item, a desk); Esc or ✕ closes it. */
function sheet(title, fill, { wide = false } = {}) {
  closeSheet();
  const body = h("div.mk-sheet-body");
  const close = h("button.mk-x", { type: "button", "data-tip": "Close this sheet (Esc)", "aria-label": "Close", onclick: () => closeSheet() }, "✕");
  const card = h(`div.mk-sheet-card${wide ? ".is-wide" : ""}`, { role: "dialog", "aria-modal": "true", "aria-label": title }, h("div.mk-sheet-head", h("h3.display", title), close), body);
  const el = h("div.mk-sheet", { onclick: (e) => e.target === el && closeSheet() }, card);
  document.body.append(el); // (over everything: a page's own transformed boxes would hold a fixed sheet inside them)
  const redrawSheet = () => Promise.resolve(fill(body)).catch((e) => clear(body, errorBox("That didn't load", "Try again in a moment.", { detail: e?.message ?? e, retry: () => redrawSheet() })));
  st.sheet = { el, redraw: redrawSheet };
  redrawSheet();
  // modal, by the kit's contract (engine/focus.js): the keyboard goes in, Tab stays inside, Esc closes it, what is
  // behind is inert, and closing puts the keyboard back on what opened it
  st.sheet.release = trapFocus(el, { initial: () => close, onEscape: () => closeSheet() });
}
function closeSheet() {
  if (!st.sheet) return;
  const { release } = st.sheet;
  st.sheet.cleanup?.();
  st.sheet.el.remove();
  st.sheet = null;
  release?.();
}

// --- explore -----------------------------------------------------------------------------------------------------
async function explore(body) {
  body.append(h("p.mk-loading", "Reading every market…"));
  const all = await asks();
  const infos = new Map(await Promise.all(all.map(async (x) => [x.key, await describe(x.tokenId)])));
  clear(body);
  body.append(collectionsRow(all), h("div.mk-explore", filters(all), results(all, infos)));
}
/** The collections strip: each with how many are for sale and its floor (in SEND, and in ETH when some sell for it). */
function collectionsRow(all) {
  const floor = (xs, cur) => xs.filter((x) => BigInt(x.currency) === cur).reduce((m, x) => (m === null || x.price / x.amount < m ? x.price / x.amount : m), null);
  const cards = COLLECTIONS.map((c) => {
    const xs = all.filter((x) => collOf(x.tokenId) === c.id), fs = floor(xs, SEND), fe = floor(xs, ETH), on = st.coll === c.id;
    return h(
      "button.mk-coll",
      { type: "button", "aria-pressed": String(on), "data-tip": c.blurb, onclick: () => ((st.coll = on ? null : c.id), draw()) },
      h("span.mk-coll-icon", { "aria-hidden": "true" }, c.icon),
      h("span.mk-coll-name", c.name),
      h("span.mk-coll-stat", xs.length ? `${xs.length} for sale` : "None for sale"),
      h("span.mk-coll-floor", fs !== null ? `Floor ${money(fs, SEND)}` : fe !== null ? `Floor ${money(fe, ETH)}` : "No floor yet"),
    );
  });
  return h("section.mk-colls", { "aria-label": "Collections" }, cards);
}
function filters(all) {
  const box = h("aside.mk-filters", { "aria-label": "Filters" });
  const chip = (on, label, onclick, tip) => h("button.mk-chip", { type: "button", "aria-pressed": String(on), onclick, ...(tip ? { "data-tip": tip } : {}) }, label);
  const min = h("input.mk-input", { type: "text", inputmode: "decimal", placeholder: "Min", "aria-label": "Lowest price", "data-tip": "Hides listings priced below this", value: st.min });
  const max = h("input.mk-input", { type: "text", inputmode: "decimal", placeholder: "Max", "aria-label": "Highest price", "data-tip": "Hides listings priced above this", value: st.max });
  const apply = h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Apply the price range", onclick: () => ((st.min = min.value.trim()), (st.max = max.value.trim()), draw()) }, "Apply");
  box.append(
    h("details.mk-fold", { open: matchMedia("(min-width: 900px)").matches || null },
      h("summary", "Filters"),
      h("h4.mk-ftitle", "Status"),
      h("div.mk-chips", SALE_FILTERS.map(([id, label]) => chip(st.sale.has(id), label, () => (st.sale.has(id) ? st.sale.delete(id) : st.sale.add(id), draw()), MARKETS[id === "buy" ? "bazaar" : id]?.tip))),
      h("h4.mk-ftitle", "Currency"),
      h("div.mk-chips", [[null, "Any"], [SEND, "SEND"], [ETH, "ETH"]].map(([c, label]) => chip(st.cur === c, label, () => ((st.cur = c), draw())))),
      h("h4.mk-ftitle", `Price${st.cur === null ? " (in the item's currency)" : ""}`),
      h("div.mk-price-row", min, h("span", "to"), max, apply),
      h("h4.mk-ftitle", "Collection"),
      h("div.mk-chips", [chip(st.coll === null, "All", () => ((st.coll = null), draw())), ...COLLECTIONS.map((c) => chip(st.coll === c.id, `${c.icon} ${c.name}`, () => ((st.coll = st.coll === c.id ? null : c.id), draw())))]),
    ),
  );
  return box;
}
function results(all, infos) {
  const lo = toWei(st.min), hi = toWei(st.max);
  let xs = all.filter((x) => {
    const info = infos.get(x.key);
    if (st.coll && collOf(x.tokenId) !== st.coll) return false;
    if (st.sale.size && !st.sale.has(saleOf(x))) return false;
    if (st.cur !== null && BigInt(x.currency) !== st.cur) return false;
    if (lo !== null && x.price < lo) return false;
    if (hi !== null && x.price > hi) return false;
    if (st.q) {
      const hay = `${info?.name ?? ""} ${info?.sub ?? ""} ${collById[collOf(x.tokenId)]?.name ?? ""} ${whoIs(x.seller)} ${MARKETS[x.market]?.label ?? ""}`.toLowerCase();
      if (!hay.includes(st.q)) return false;
    }
    return true;
  });
  const by = { low: (a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0), high: (a, b) => (a.price > b.price ? -1 : a.price < b.price ? 1 : 0), new: (a, b) => b.listedAt - a.listedAt, ending: (a, b) => (a.endsAt || 9e15) - (b.endsAt || 9e15) };
  xs = xs.sort(by[st.sort] ?? by.new);
  const sort = h("select.mk-select", { "aria-label": "Sort by", "data-tip": "Changes the order the listings are shown in", onchange: (e) => ((st.sort = e.target.value), draw()) }, SORTS.map(([id, label]) => h("option", { value: id, selected: st.sort === id || null }, label)));
  const top = h("div.mk-toolbar", h("span.mk-count", `${xs.length} item${xs.length === 1 ? "" : "s"}`), sort);
  if (!xs.length) return h("section.mk-results", top, h("div.mk-empty", h("p", all.length ? "Nothing matches these filters." : "Nothing is for sale yet."), h("button.mk-btn", { type: "button", "data-main": "Sell something of yours", "data-tip": "Go to your profile to list something", onclick: () => ((st.tab = "profile"), draw()) }, "Sell something of yours")));
  return h("section.mk-results", { "aria-label": "Items for sale" }, top, h("div.mk-grid", xs.map((x, i) => itemCard(x, infos.get(x.key), i === 0))));
}
function itemCard(x, info, first = false) {
  const m = MARKETS[x.market], coll = collById[collOf(x.tokenId)];
  const ends = x.market === "auction" && x.endsAt > nowSec() ? `floor in ${span(x.endsAt - nowSec())}` : x.market === "layaway" ? `${money(x.raw.downPayment, x.currency)} down` : null;
  // the page's main thing to do, for the building's header, is to open what is for sale: the first card stands for it
  const lead = first ? { "data-main": "Open anything for sale to buy it" } : {};
  return h(
    "button.mk-card",
    { type: "button", "data-tip": `${info?.name ?? "Item"} · ${m.tip}`, onclick: () => openItem(x.tokenId), ...lead },
    art(x.tokenId, info),
    h("span.mk-card-coll", `${coll?.icon ?? ""} ${coll?.name ?? ""}`),
    h("span.mk-card-name", `${x.amount > 1n ? `${x.amount} × ` : ""}${info?.name ?? "Item"}`),
    h("span.mk-card-sub", info?.sub ?? ""),
    h("span.mk-card-foot", h(`span.mk-price${isEth(x.currency) ? ".is-eth" : ""}`, money(x.price, x.currency)), h("span.mk-badge", { "data-tip": m.tip }, `${m.icon} ${m.label}`)),
    ends ? h("span.mk-card-note", ends) : null,
    same(x.seller, me()) ? h("span.mk-mine", "Yours") : null,
  );
}

// --- one item ----------------------------------------------------------------------------------------------------
function openItem(tokenId) {
  tokenId = BigInt(tokenId);
  sheet("Item", async (body) => {
    body.append(h("p.mk-loading", "Reading…"));
    const [info, all, bids, mineNow] = await Promise.all([describe(tokenId), asks(), bidsOn(tokenId).catch(() => []), holdings().catch(() => [])]);
    const ways = all.filter((x) => x.tokenId === tokenId).sort((a, b) => (a.price < b.price ? -1 : 1));
    const held = mineNow.find((x) => BigInt(x.id) === tokenId);
    const coll = collById[collOf(tokenId)];
    const best = ways.find((x) => !same(x.seller, me()));
    clear(body);
    const left = h("div.mk-item-art", art(tokenId, info, "mk-art.is-big"));
    const priceBox = h("div.mk-pricebox");
    if (best) {
      priceBox.append(
        h("small.mk-dim", best.market === "auction" ? "Price now (falling)" : best.market === "layaway" ? "Price (pay over time)" : best.market === "pool" ? "Next one from the pool" : "Current price"),
        h(`div.mk-bigprice${isEth(best.currency) ? ".is-eth" : ""}`, `${best.amount > 1n ? `${best.amount} for ` : ""}${money(best.price, best.currency)}`),
        h("div.mk-row",
          h("button.mk-btn.is-primary", { type: "button", "data-tip": MARKETS[best.market].tip, onclick: () => run(best.market === "layaway" ? "Started a layaway plan" : "Bought it", () => buy(best), { win: true }).then((r) => r && closeSheet()) }, best.market === "layaway" ? `Start layaway (${money(best.raw.downPayment, best.currency)} down)` : best.market === "auction" ? "Buy at this price" : "Buy now"),
          held && !isStack(tokenId) ? null : offerButton(tokenId, info, best.currency),
        ),
      );
    } else if (ways.length) {
      const own = ways[0];
      priceBox.append(
        h("small.mk-dim", "You're selling it"),
        h(`div.mk-bigprice${isEth(own.currency) ? ".is-eth" : ""}`, `${own.amount > 1n ? `${own.amount} for ` : ""}${money(own.price, own.currency)}`),
        h("div.mk-row", h("button.mk-btn", { type: "button", "data-tip": "Take your listing down and get the item back", onclick: () => run("Taken down", () => cancel(own)) }, "Take down")),
      );
    } else if (held) {
      priceBox.append(h("small.mk-dim", "Yours, and not listed: sell it below"));
    } else {
      priceBox.append(h("small.mk-dim", "Not for sale"), h("div.mk-row", offerButton(tokenId, info, SEND)));
    }
    const right = h(
      "div.mk-item-main",
      h("button.mk-link", { type: "button", "data-tip": "Show everything in this collection", onclick: () => ((st.coll = coll?.id ?? null), (st.tab = "explore"), closeSheet(), draw()) }, `${coll?.icon ?? ""} ${coll?.name ?? "Collection"}`),
      h("h3.display.mk-item-name", info?.name ?? "Item"),
      h("p.mk-dim", info?.sub ?? ""),
      held ? h("p.mk-own", `You hold ${held.stack > 1n ? `${held.stack} of these` : "this"}`) : null,
      priceBox,
      held ? sellPanel(held) : null,
      waysTable(ways),
      offersTable(tokenId, bids, held),
    );
    body.append(h("div.mk-item", left, right));
  }, { wide: true });
}
function offerButton(tokenId, info, cur) {
  if (!hasModule("offers")) return null;
  return h("button.mk-btn", { type: "button", "data-tip": "A bid held in escrow until the holder accepts it, you cancel it or it expires", onclick: () => offerForm(tokenId, info, cur) }, "Make offer");
}
function offerForm(tokenId, info, cur) {
  sheet("Make an offer", (body) => {
    const state = { cur };
    const price = h("input.mk-input", { type: "text", inputmode: "decimal", placeholder: "Price", "aria-label": isStack(tokenId) ? "Price per unit" : "Price", "data-tip": "What you ask, in the coin picked beside it" });
    const units = h("input.mk-input", { type: "number", min: 1, value: "1", "aria-label": "How many", "data-tip": "How many units of the stack" });
    const days = h("select.mk-select", { "aria-label": "Good for", "data-tip": "How long the listing or offer stays open before it lapses" }, [[1, "1 day"], [3, "3 days"], [7, "7 days"], [30, "30 days"]].map(([d, l]) => h("option", { value: d, selected: d === 7 || null }, l)));
    const curRow = h("div.mk-chips");
    const drawCur = () => clear(curRow, [[SEND, "SEND"], [ETH, "ETH"]].map(([c, l]) => h("button.mk-chip", { type: "button", "data-tip": `Pay in ${l}`, "aria-pressed": String(state.cur === c), onclick: () => ((state.cur = c), drawCur()) }, l)));
    drawCur();
    clear(body,
      h("div.mk-form",
        h("div.mk-form-head", art(tokenId, info, "mk-art.is-small"), h("div", h("b", info?.name ?? "Item"), h("small.mk-dim", "Your bid waits in escrow: the holder can accept it any time before it expires, and you can cancel it."))),
        h("label.mk-field", "Pay in", curRow),
        h("label.mk-field", isStack(tokenId) ? "Price per unit" : "Your price", price),
        isStack(tokenId) ? h("label.mk-field", "How many", units) : null,
        h("label.mk-field", "Good for", days),
        h("div.mk-row", h("button.mk-btn.is-primary", { type: "button", "data-tip": "Send your offer to the seller", onclick: () => {
          const p = toWei(price.value);
          if (!p) return price.focus();
          run("Offer made", () => offer(tokenId, { currency: state.cur, price: p, units: BigInt(Math.max(1, Number(units.value) || 1)), days: Number(days.value) })).then((r) => r && openItem(tokenId));
        } }, "Make offer")),
      ),
    );
  });
}
function waysTable(ways) {
  if (!ways.length) return null;
  return h("section.mk-panel",
    h("h4.mk-ptitle", "Every way to buy it"),
    h("div.mk-table", { role: "table" },
      ways.map((x) => {
        const m = MARKETS[x.market];
        return h("div.mk-tr", { role: "row" },
          h("span.mk-td", `${m.icon} ${m.label}${x.market === "pool" ? ` · pool #${x.ref}` : x.market === "auction" ? ` · lot #${x.ref}` : ""}`),
          h(`span.mk-td.mk-price${isEth(x.currency) ? ".is-eth" : ""}`, `${x.amount > 1n ? `${x.amount} for ` : ""}${money(x.price, x.currency)}`),
          h("span.mk-td.mk-dim", whoIs(x.seller)),
          same(x.seller, me())
            ? h("span.mk-td", h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Take your listing down", onclick: () => run("Taken down", () => cancel(x)) }, "Take down"))
            : h("span.mk-td", h("button.mk-btn", { type: "button", "data-tip": m.tip, onclick: () => run("Bought it", () => buy(x), { win: true }) }, x.market === "layaway" ? "Layaway" : "Buy")),
        );
      }),
    ),
  );
}
function offersTable(tokenId, bids, held) {
  if (!hasModule("offers")) return null;
  return h("section.mk-panel",
    h("h4.mk-ptitle", `Offers (${bids.length})`),
    bids.length
      ? h("div.mk-table", { role: "table" },
          bids.map((o) => {
            const stack = Number(o.kind) === 2, left = BigInt(o.amount) - BigInt(o.filled);
            return h("div.mk-tr", { role: "row" },
              h(`span.mk-td.mk-price${isEth(o.currency) ? ".is-eth" : ""}`, `${money(o.price, o.currency)}${stack ? " each" : ""}`),
              h("span.mk-td.mk-dim", stack ? `${left} wanted` : "for it"),
              h("span.mk-td.mk-dim", `Send ID #${o.bidder} · ${span(Number(o.expiresAt) - nowSec())} left`),
              held ? h("span.mk-td", h("button.mk-btn.is-primary", { type: "button", "data-tip": "Sell into this bid: you get its price less the 1% fee", onclick: () => run("Offer accepted", () => accept(o, stack ? (held.stack < left ? held.stack : left) : 1n)) }, "Accept")) : h("span.mk-td"),
            );
          }),
        )
      : h("p.mk-dim", "No offers yet."),
  );
}

// --- selling -----------------------------------------------------------------------------------------------------
function sellPanel(item) {
  const ways = waysToSell(item);
  if (!ways.length) return null;
  const box = h("section.mk-panel.mk-sell");
  const state = { way: ways[0], cur: SEND };
  const drawIt = () => {
    const price = h("input.mk-input", { type: "text", inputmode: "decimal", placeholder: "Price", "aria-label": "Price", "data-tip": "What you ask, in the coin picked beside it" });
    const amount = h("input.mk-input", { type: "number", min: 1, max: String(item.stack), value: String(item.stack), "aria-label": "How many", "data-tip": "How many units of the stack" });
    const floor = h("input.mk-input", { type: "text", inputmode: "decimal", placeholder: "Floor price", "aria-label": "Floor price", "data-tip": "The lowest the price falls to in a falling-price sale" });
    const decay = h("select.mk-select", { "aria-label": "Falls to its floor over", "data-tip": "How long the price takes to fall from the start price to its floor" }, [[600, "10 minutes"], [3600, "1 hour"], [21600, "6 hours"], [86400, "1 day"], [604800, "7 days"]].map(([s, l]) => h("option", { value: s, selected: s === 86400 || null }, l)));
    const plan = h("select.mk-select", { "aria-label": "Installments", "data-tip": "How many payments the buyer makes, and over how long" }, [[2, 14, "2 payments over 2 weeks"], [4, 28, "4 payments over 4 weeks"], [6, 90, "6 payments over 3 months"], [12, 365, "12 payments over a year"]].map(([n, d, l]) => h("option", { value: `${n}:${d}`, selected: n === 4 || null }, l)));
    const down = h("select.mk-select", { "aria-label": "Down payment", "data-tip": "The share of the price the buyer pays at once" }, [[2000, "20% down"], [2500, "25% down"], [5000, "50% down"]].map(([b, l]) => h("option", { value: b, selected: b === 2500 || null }, l)));
    const tabs = h("div.mk-chips", ways.map((w) => h("button.mk-chip", { type: "button", "data-tip": `Choose how to buy: ${WAY_WORDS[w][1]}`, "aria-pressed": String(state.way === w), onclick: () => ((state.way = w), drawIt()) }, `${WAY_WORDS[w][0]} ${WAY_WORDS[w][1]}`)));
    const curRow = state.way === "pool" ? null : h("div.mk-chips", [[SEND, "SEND"], [ETH, "ETH"]].map(([c, l]) => h("button.mk-chip", { type: "button", "data-tip": `Pay in ${l}`, "aria-pressed": String(state.cur === c), onclick: () => ((state.cur = c), drawIt()) }, l)));
    const go = (label, fn) => h("button.mk-btn.is-primary", { type: "button", "data-tip": `Confirm: ${label.toLowerCase()}`, onclick: fn }, label);
    let form;
    if (state.way === "pool") {
      const quote = h("p.mk-dim", "Finding the best pool…");
      bestPoolFor(item.id).then((b) => (quote.textContent = b ? `Pool #${b.poolId} pays ${money(b.payout, ETH)} for it now.` : "No pool is buying this collection right now.")).catch(() => (quote.textContent = "No pool is buying this collection right now."));
      form = h("div.mk-form", quote, h("div.mk-row", go("Sell to the pool", () => run("Sold to a pool", () => sellToPool(item)))), h("small.mk-dim", "To open a pool of your own, use the Pool counter (Desks)."));
    } else if (state.way === "auction") {
      form = h("div.mk-form",
        h("label.mk-field", "Pay in", curRow), h("label.mk-field", "Start price", price), h("label.mk-field", "Floor price", floor), h("label.mk-field", "Falls to its floor over", decay),
        h("div.mk-row", go("Start the auction", () => {
          const s = toWei(price.value), f = toWei(floor.value);
          if (!s || f === null || f > s) return (s ? floor : price).focus();
          run("Auction started", () => list(item, "auction", { currency: state.cur, start: s, floor: f, decay: Number(decay.value) }));
        })),
        h("small.mk-dim", "A lot of several items, a delayed start or a stepped price: the Auction podium (Desks)."));
    } else if (state.way === "layaway") {
      form = h("div.mk-form",
        h("label.mk-field", "Pay in", curRow), h("label.mk-field", "Price", price), h("label.mk-field", "Down payment", down), h("label.mk-field", "Plan", plan),
        h("div.mk-row", go("Offer on layaway", () => {
          const p = toWei(price.value);
          if (!p) return price.focus();
          const [n, d] = plan.value.split(":").map(Number);
          run("On layaway", () => list(item, "layaway", { currency: state.cur, price: p, downBps: Number(down.value), installments: n, days: d }));
        })));
    } else {
      form = h("div.mk-form",
        h("label.mk-field", "Pay in", curRow), h("label.mk-field", isStack(item.id) ? "Price for the lot" : "Price", price),
        isStack(item.id) && item.stack > 1n ? h("label.mk-field", "How many", amount) : null,
        h("div.mk-row", go(state.way === "exchange" ? "List with its gear" : "List it", () => {
          const p = toWei(price.value);
          if (!p) return price.focus();
          const n = BigInt(Math.min(Number(item.stack), Math.max(1, Number(amount.value) || 1)));
          run("Listed", () => list(item, state.way, { currency: state.cur, price: p, amount: n }));
        })),
        h("small.mk-dim", state.way === "exchange" ? "The Hero Exchange sells the hero with every piece of gear it wears." : "The buyer pays your price; you get it less the 1% fee."));
    }
    clear(box, h("h4.mk-ptitle", "Sell it"), tabs, form);
  };
  drawIt();
  return box;
}

// --- profile -----------------------------------------------------------------------------------------------------
async function profile(body) {
  const tabs = [["items", "Items"], ["listings", "Listings"], ["offers", "Offers"], ["plans", "Layaway"], ["auctions", "Auctions"], ["pools", "Pools"]];
  const nav = h("nav.mk-subtabs", { role: "tablist", "aria-label": "Your profile" }, tabs.map(([id, label]) => h("button.mk-chip", { type: "button", "data-tip": `Show your ${label.replace(/^\S+\s/, "").toLowerCase()}`, role: "tab", "aria-selected": String(st.profileTab === id), "aria-pressed": String(st.profileTab === id), onclick: () => ((st.profileTab = id), draw()) }, label)));
  const pane = h("div.mk-pane", h("p.mk-loading", "Reading what's yours…"));
  if (!SENDRH.me) await loadSendrhMe().catch(() => null); // your SendRH.com picture is your profile's (sendrh/face.js)
  body.append(h("div.mk-profile-head", withRhFace(h("span.mk-avatar", { "aria-hidden": "true" }, "🧸"), myRhPicture()), h("div", h("h3.display", "Your profile"), h("small.mk-dim", whoIs(me()) === "you" ? me() : whoIs(me())))), nav, pane);
  const draws = { items: myItems, listings: myListings, offers: myOffers, plans: myPlans, auctions: myAuctions, pools: myPools };
  await (draws[st.profileTab] ?? myItems)(pane);
}
async function myItems(pane) {
  const xs = await holdings();
  clear(pane, xs.length
    ? h("div.mk-grid", xs.map((x) => h("button.mk-card", { type: "button", "data-tip": "Open this item to list it for sale", onclick: () => openItem(x.id) }, art(x.id, x), h("span.mk-card-coll", `${collById[collOf(x.id)]?.icon ?? ""} ${collById[collOf(x.id)]?.name ?? ""}`), h("span.mk-card-name", `${x.stack > 1n ? `${x.stack} × ` : ""}${x.name}`), h("span.mk-card-sub", x.sub ?? ""), h("span.mk-card-foot", h("span.mk-badge", "Sell")))))
    : h("div.mk-empty", h("p", "You hold nothing the marketplace sells yet: mint a hero, open a Toy Box, claim a Season Hall item, or buy something here.")));
}
async function myListings(pane) {
  const { listings } = await mine();
  if (!listings.length) return clear(pane, h("div.mk-empty", h("p", "Nothing listed. Open one of your items to sell it.")));
  const rows = await Promise.all(listings.map(async (x) => {
    const info = await describe(x.tokenId), m = MARKETS[x.market];
    const newPrice = h("input.mk-input.is-small", { type: "text", inputmode: "decimal", placeholder: "New price", "aria-label": "New price", "data-tip": "The listing's new price, in the coin it is listed in" });
    const canReprice = x.market === "bazaar" || x.market === "position";
    return h("div.mk-tr", { role: "row" },
      h("span.mk-td.mk-cell-item", art(x.tokenId, info, "mk-art.is-tiny"), h("button.mk-link", { type: "button", "data-tip": "Open this item", onclick: () => openItem(x.tokenId) }, `${x.amount > 1n ? `${x.amount} × ` : ""}${info.name}`)),
      h("span.mk-td", `${m.icon} ${m.label}`),
      h(`span.mk-td.mk-price${isEth(x.currency) ? ".is-eth" : ""}`, money(x.price, x.currency)),
      h("span.mk-td.mk-row",
        canReprice ? newPrice : null,
        canReprice ? h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Change the price of this listing", onclick: () => { const p = toWei(newPrice.value); if (!p) return newPrice.focus(); run("Repriced", () => reprice(x, p)); } }, "Reprice") : null,
        h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Take your listing down", onclick: () => run("Taken down", () => cancel(x)) }, "Take down")),
    );
  }));
  clear(pane, h("div.mk-table", { role: "table" }, rows));
}
async function myOffers(pane) {
  const [{ offers }, xs] = await Promise.all([mine(), holdings()]);
  const made = await Promise.all(offers.map(async (o) => {
    const info = await describe(o.tokenId);
    return h("div.mk-tr", { role: "row" },
      h("span.mk-td.mk-cell-item", art(o.tokenId, info, "mk-art.is-tiny"), h("button.mk-link", { type: "button", "data-tip": "Open this item", onclick: () => openItem(o.tokenId) }, info.name)),
      h(`span.mk-td.mk-price${isEth(o.currency) ? ".is-eth" : ""}`, `${money(o.price, o.currency)}${Number(o.kind) === 2 ? ` × ${BigInt(o.amount) - BigInt(o.filled)}` : ""}`),
      h("span.mk-td.mk-dim", o.expired ? "Expired" : `${span(Number(o.expiresAt) - nowSec())} left`),
      h("span.mk-td", h("button.mk-btn.is-ghost", { type: "button", "data-tip": o.expired ? "Get your money back from this expired offer" : "Cancel your offer and get your money back", onclick: () => run(o.expired ? "Refunded" : "Offer canceled", () => cancelOffer(o)) }, o.expired ? "Refund" : "Cancel")),
    );
  }));
  // the bids on what you hold (the first 40 things, best bid first)
  const got = [];
  for (const x of xs.slice(0, 40)) for (const o of await bidsOn(x.id).catch(() => [])) got.push({ o, x });
  const received = got.map(({ o, x }) => h("div.mk-tr", { role: "row" },
    h("span.mk-td.mk-cell-item", art(x.id, x, "mk-art.is-tiny"), h("button.mk-link", { type: "button", "data-tip": "Open this item", onclick: () => openItem(x.id) }, x.name)),
    h(`span.mk-td.mk-price${isEth(o.currency) ? ".is-eth" : ""}`, money(o.price, o.currency)),
    h("span.mk-td.mk-dim", `Send ID #${o.bidder}`),
    h("span.mk-td", h("button.mk-btn.is-primary", { type: "button", "data-tip": "Open this item to review the offer", onclick: () => openItem(x.id) }, "Review")),
  ));
  clear(pane,
    h("h4.mk-ptitle", "Offers on your things"), received.length ? h("div.mk-table", { role: "table" }, received) : h("p.mk-dim", "No offers on what you hold."),
    h("h4.mk-ptitle", "Offers you made"), made.length ? h("div.mk-table", { role: "table" }, made) : h("p.mk-dim", "You haven't made any offers."));
}
async function myPlans(pane) {
  const { plans } = await mine();
  if (!plans.length) return clear(pane, h("div.mk-empty", h("p", "No layaway plans. Start one on any item offered on layaway.")));
  const rows = await Promise.all(plans.map(async ({ plan: p, sched: s }) => {
    const info = await describe(p.tokenId), buyer = same(p.buyer, me()), active = Number(p.status) === 1;
    return h("div.mk-tr", { role: "row" },
      h("span.mk-td.mk-cell-item", art(p.tokenId, info, "mk-art.is-tiny"), h("span", info.name)),
      h("span.mk-td", `${buyer ? "Buying" : "Selling"} · ${p.installmentsPaid}/${p.installments} paid`),
      h("span.mk-td.mk-dim", active && s ? `${money(s.remaining, p.currency)} left · next ${money(s.nextAmount, p.currency)} ${Number(s.nextDueAt) > nowSec() ? `in ${span(Number(s.nextDueAt) - nowSec())}` : "due now"}` : ["", "", "Paid off", "Forfeited", "Given up"][Number(p.status)]),
      h("span.mk-td.mk-row",
        active && buyer && s ? h("button.mk-btn.is-primary", { type: "button", "data-tip": "Pay the next installment", onclick: () => run("Installment paid", () => payPlan(p, s)) }, "Pay next") : null,
        active && buyer && s ? h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Pay off the whole balance now", onclick: () => run("Paid off", () => payOff(p, s), { win: true }) }, "Pay off") : null,
        active && buyer ? h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Walk away: it goes back to the seller, who keeps what you paid", onclick: () => run("Given up", () => giveUp(p)) }, "Give up") : null,
        active && !buyer && s?.forfeitable ? h("button.mk-btn.is-ghost", { type: "button", "data-tip": "The buyer is 3 days late: it comes back to you, and you keep what was paid", onclick: () => run("Forfeited", () => forfeit(p)) }, "Take it back") : null,
      ),
    );
  }));
  clear(pane, h("div.mk-table", { role: "table" }, rows));
}
async function myAuctions(pane) {
  const { auctions } = await mine();
  if (!auctions.length) return clear(pane, h("div.mk-empty", h("p", "No auctions. Open one of your items and pick Dutch auction.")));
  const rows = auctions.map(({ a, bid }) => {
    const seller = same(a.seller, me()), open = Number(a.status) === 1;
    return h("div.mk-tr", { role: "row" },
      h("span.mk-td", `🔨 Lot #${a.id} · ${a.lotSize} item${BigInt(a.lotSize) === 1n ? "" : "s"}`),
      h("span.mk-td", seller ? `Selling · ${a.sold}/${a.lotSize} sold` : `Bought ${bid.count}`),
      h(`span.mk-td.mk-price${isEth(a.currency) ? ".is-eth" : ""}`, `${money(a.price, a.currency)} now`),
      h("span.mk-td.mk-row",
        seller && open && BigInt(a.sold) === 0n ? h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Cancel this auction", onclick: () => run("Auction canceled", () => cancel({ market: "auction", ref: a.id })) }, "Cancel") : null,
        seller && open && BigInt(a.sold) > 0n ? h("button.mk-btn.is-primary", { type: "button", "data-tip": "End it: unsold items come back, you're paid the clearing price for each sold, less the fee", onclick: () => run("Settled", () => settle(a)) }, "Settle") : null,
        !seller && BigInt(bid.rebateNow) > 0n ? h("button.mk-btn.is-primary", { type: "button", "data-tip": "What you paid above the clearing price", onclick: () => run("Rebate claimed", () => rebate(a)) }, `Claim ${money(bid.rebateNow, a.currency)}`) : null,
      ),
    );
  });
  clear(pane, h("div.mk-table", { role: "table" }, rows));
}
async function myPools(pane) {
  const { pools } = await mine();
  const desk = h("button.mk-btn", { type: "button", "data-tip": "Go to the Pool counter to open a pool", onclick: () => openDesk("nftPool") }, "Open a pool at the Pool counter");
  if (!pools.length) return clear(pane, h("div.mk-empty", h("p", "No pools. A pool buys and sells a collection on a price curve, in ETH."), desk));
  const rows = pools.map((p) => h("div.mk-tr", { role: "row" },
    h("span.mk-td", `🏊 Pool #${p.id}`),
    h("span.mk-td", `${["Buys", "Sells", "Trades"][Number(p.poolType)]} · holds ${p.heldCount}`),
    h("span.mk-td.mk-price.is-eth", `${money(p.ethBalance, ETH)} · fees ${money(p.lpFees, ETH)}`),
    h("span.mk-td.mk-row", BigInt(p.lpFees) > 0n ? h("button.mk-btn.is-primary", { type: "button", "data-tip": "Collect the fees this pool has earned", onclick: () => run("Fees collected", () => claimPoolFees(p)) }, "Collect fees") : null, h("button.mk-btn.is-ghost", { type: "button", "data-tip": "Open the Pool counter to manage this pool", onclick: () => openDesk("nftPool") }, "Manage")),
  ));
  clear(pane, h("div.mk-table", { role: "table" }, rows), desk);
}

// --- activity ----------------------------------------------------------------------------------------------------
async function activityView(body) {
  body.append(h("p.mk-loading", "Reading the latest sales…"));
  const xs = await activity();
  const rows = await Promise.all(xs.map(async (e) => {
    const info = await describe(e.tokenId);
    return h("div.mk-tr", { role: "row" },
      h("span.mk-td", e.listed ? "🏷️ Listed" : "🤝 Sale"),
      h("span.mk-td.mk-cell-item", art(e.tokenId, info, "mk-art.is-tiny"), h("button.mk-link", { type: "button", "data-tip": "Open this item", onclick: () => openItem(e.tokenId) }, `${e.amount > 1n ? `${e.amount} × ` : ""}${info.name}`)),
      h(`span.mk-td.mk-price${isEth(e.currency) ? ".is-eth" : ""}`, money(e.price, e.currency)),
      h("span.mk-td.mk-dim", e.to ? `${whoIs(e.from)} → ${whoIs(e.to)}` : whoIs(e.from)),
      h("span.mk-td.mk-dim", `${span(nowSec() - e.at)} ago`),
    );
  }));
  clear(body, h("h3.display.mk-h", "Activity"), rows.length ? h("div.mk-table.is-activity", { role: "table" }, rows) : h("div.mk-empty", h("p", "No sales yet.")));
}

// --- desks: each market's own counter, kept whole ----------------------------------------------------------------
async function desks(body) {
  body.append(
    h("h3.display.mk-h", "Desks"),
    h("p.mk-dim", "Each market's own counter, with every lever it has: the characters who trade there, a pool's timelocks and hand-overs, lots of many items, bids with conditions, and the owner's levers."),
    h("div.mk-desks", DESKS.filter(([id]) => hasModule(DESK_MODULE[id])).map(([id, icon, title, blurb]) => h("button.mk-desk", { type: "button", "data-tip": `Open the ${title} desk`, onclick: () => openDesk(id) }, h("span.mk-desk-icon", { "aria-hidden": "true" }, icon), h("b", title), h("small", blurb)))),
  );
}
function openDesk(id) {
  const d = DESKS.find((x) => x[0] === id);
  sheet(d ? `${d[1]} ${d[2]}` : "Desk", async (body) => {
    const mod = (await import(`./${id}.js`)).default;
    clear(body);
    const room = h("div.mk-desk-room");
    body.append(room);
    const done = mod.play(room, st.ctx ?? {});
    if (typeof done === "function" && st.sheet) st.sheet.cleanup = done;
  }, { wide: true });
}

export default {
  hostWho: PEPE,
  host: async () => {
    const n = (await asks().catch(() => [])).length;
    return n ? `${n} thing${n === 1 ? "" : "s"} for sale across every market, all in one place, and one fee: 1%. Have a look around.` : "Gm! Every market in Sendy Universe is in here now: buy it now, auctions, pools, layaway and offers, one fee of 1%. List something of yours and I'll find you a buyer.";
  },
  intro: [
    { who: PEPE, text: "Pepe the Hodler, welcome to the Send Marketplace. Every market in Sendy Universe is under this one roof now." },
    { who: PEPE, text: "Heroes, gear, Sendlings, wardrobe pieces, Season Hall items, drops, treasures and veSEND positions: buy at a fixed price, catch a falling auction, take one from a pool, or pay over time on layaway." },
    { act: "point", text: "And one fee for all of it: 1% of a sale, or less. Make an offer on anything, even what isn't listed." },
  ],
  async ready() {
    return null;
  },
  play(root, ctx) {
    useCss("css/play/market.css");
    st.ctx = ctx ?? null;
    st.root = h("div.mk");
    root.append(st.root);
    draw();
    // a desk's link to another desk (the Bazaar's "Bid instead") opens that one here
    const toDesk = (e) => DESKS.some((d) => d[0] === e.detail) && (e.preventDefault(), openDesk(e.detail));
    document.addEventListener("market:desk", toDesk);
    // Season Hall's "Sell at the Marketplace": that item comes up, ready to sell
    if (bazaarOffer.id) {
      const id = BigInt(bazaarOffer.id);
      bazaarOffer.id = null;
      openItem(id);
    }
    return () => (closeSheet(), document.removeEventListener("market:desk", toDesk), (st.root = null));
  },
};
