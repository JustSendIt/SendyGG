// The Auction House: Merlina's podium, where prices only go down. A seller
// puts up a lot of heroes, gear or drop NFTs; its price falls from a start
// price to a floor, smoothly or in steps, until somebody buys. In a lot of
// several items every buyer ends up paying the clearing price (the lowest
// sale) and claims back the difference at the rebate window.
//   The podium            the featured lot, its price ticking down live, its curve, the bidders (auctionBuy)
//   Your consignment      pick items, set the curve and put the lot up; cancel or settle yours
//   The rebate window     what you paid above the clearing price, claimable now
//   The catalogue         every lot so far and how it ended
//   👑 Owner's desk        the house fee, the strongroom's books, strays
import { C, KIND, NET, TOKEN, ethAmount, formatUnits, kindOf, makeId, parseUnits, subOf, timeTravel } from "../../chain.js";
import { CAST, castOf, me, refreshAll, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtCur, live, pct, refuse, sym } from "../../screens/kit.js";
import { ensureEth, ensureSend, isMe, nftName, nftsOf, now, tryView, who } from "../../screens/farms/common.js";
import { castMint, classOf, gearEmoji, heroById, heroesOf, n } from "../../screens/kingdom/common.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";
import { sameText as same } from "../../helpers.js";

const MERLINA = 6;
const PAPER = 3;
const DAVE = 4;
const PEPE = 7;
const BIDDERS = [PAPER, DAVE, PEPE];
const E18 = 10n ** 18n;
const STATUS = ["—", "Live", "Sold", "Canceled"];
const DECAYS = [[600, "10 min"], [3600, "1 hour"], [6 * 3600, "6 hours"], [86400, "1 day"]];
const STEPS = [[0, "Smooth"], [60, "Every minute"], [300, "Every 5 min"], [900, "Every 15 min"]];
const st = { featured: null, pick: new Set(), cur: TOKEN.SEND, decay: null, step: 0, delay: 0, chat: null, ticker: null, lastCur: TOKEN.SEND };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** On the testnet the cast keep their test ETH for gas: they bid ETH only up to a game ETH. */
const castCanPay = (cur, price) => !NET.testnet || !isEth(cur) || BigInt(price) <= ethAmount(1);
const isEth = (c) => BigInt(c) === TOKEN.ETH;
const money = (wei, c) => fmtCur(wei, c, isEth(c) ? 4 : 0);
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const chat = (i, text) => st.chat && clear(st.chat, say(i, text));
const rarityOf = (lv) => (lv >= 8 ? "legendary" : lv >= 5 ? "epic" : lv >= 3 ? "rare" : "common");
const fold = (title, sub, tip, ...stations) => h("details.pl-auction-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const chipRow = (list, cur, onPick, tipFor) =>
  h("div.row", list.map(([v, label]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(v === cur), "data-tip": tipFor(label), onclick: () => onPick(v) }, label)));
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v < 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount`);
  }
};

// --- what an item is ---------------------------------------------------------------------
const infoCache = new Map();
/** A ledger NFT as a tile: icon, name, a line about it and a rarity. */
async function itemInfo(id) {
  const k = String(id);
  if (infoCache.has(k)) return infoCache.get(k);
  let info;
  const kind = kindOf(id);
  try {
    if (kind === KIND.HERO) {
      const hero = await heroById(subOf(id));
      const cls = classOf(hero);
      info = { icon: cls.emoji, title: hero.name, sub: `Lv ${hero.level} ${cls.name}`, rarity: rarityOf(hero.level) };
    } else if (kind === KIND.GEAR) {
      const g = (await view("EquipFacet", "equipGear", [subOf(id)])).gear;
      info = { icon: gearEmoji(g.slot), title: g.name || `Gear #${subOf(id)}`, sub: `Rank ${g.rank} gear`, rarity: n(g.rank) >= 3 ? "epic" : "rare" };
    } else {
      info = { icon: "🖼️", title: await nftName(id), sub: "Drop NFT", rarity: "rare" };
    }
  } catch {
    info = { icon: "🎟️", title: `#${subOf(id)}`, sub: "NFT", rarity: "common" };
  }
  infoCache.set(k, info);
  return info;
}

/** What the player can put up: idle heroes, loose gear and drop NFTs. */
async function inventory(addr = me()) {
  const out = [];
  const heroes = await heroesOf(addr).catch(() => []);
  for (const x of heroes) if (n(x.status) === 0) out.push(makeId(KIND.HERO, x.id));
  const gear = await tryView("EquipFacet", "equipGearOf", [addr], []);
  for (const g of gear ?? []) out.push(BigInt(g.ledgerId));
  for (const id of await nftsOf(addr).catch(() => [])) if (kindOf(id) === KIND.DROP) out.push(id);
  return out;
}

// --- reading the house -------------------------------------------------------------------
const lotOf = (id) => view("AuctionViewFacet", "auctionLot", [id]);
const getA = (id) => view("AuctionViewFacet", "auctionGet", [id]);
/** The lot on the podium: the one picked, else the newest live lot someone else put up, else the newest live one. */
async function featured() {
  const open = [...(await view("AuctionViewFacet", "auctionOpen"))];
  if (!open.length) return { open, a: null };
  if (st.featured && open.some((x) => x === st.featured)) return { open, a: await getA(st.featured) };
  const all = await Promise.all(open.map(getA));
  const pick = [...all].reverse().find((a) => !isMe(a.seller)) ?? all[all.length - 1];
  st.featured = pick.id;
  return { open, a: pick };
}
const curveCache = new Map();
/** The price curve from the chain: auctionPriceAt at 33 moments from the start to a little past the floor. */
async function curveOf(a) {
  const k = String(a.id);
  if (curveCache.has(k)) return curveCache.get(k);
  const t0 = Number(a.startAt);
  const span = Number(a.decay) * 1.15;
  const ts = Array.from({ length: 33 }, (_, i) => Math.round(t0 + (span * i) / 32));
  const ps = await Promise.all(ts.map((t) => view("AuctionViewFacet", "auctionPriceAt", [a.id, BigInt(t)])));
  const pts = ts.map((t, i) => ({ t, p: ps[i] }));
  curveCache.set(k, pts);
  return pts;
}

/** The chart: the falling curve, the clearing price so far and a dot at now. */
function chart(a, pts, t) {
  const W = 320;
  const H = 120;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  const hi = Number(a.startPrice);
  const x = (tt) => 8 + ((W - 16) * (Math.min(Math.max(tt, t0), t1) - t0)) / Math.max(1, t1 - t0);
  const y = (p) => 10 + (H - 24) * (1 - Number(p) / hi);
  const line = pts.map((q) => `${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}`).join(" ");
  const nowP = pts.reduce((best, q) => (q.t <= t ? q : best), pts[0]).p;
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Price falling from ${money(a.startPrice, a.currency)} to ${money(a.endPrice, a.currency)}">
    <defs><linearGradient id="pl-auction-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb340" stop-opacity=".45"/><stop offset="1" stop-color="#ffb340" stop-opacity="0"/></linearGradient></defs>
    <polygon points="8,${H - 14} ${line} ${W - 8},${H - 14}" fill="url(#pl-auction-g)"/>
    <polyline points="${line}" fill="none" stroke="#ffd56b" stroke-width="3" stroke-linejoin="round"/>
    ${a.sold > 0n ? `<line x1="8" x2="${W - 8}" y1="${y(a.lastPrice).toFixed(1)}" y2="${y(a.lastPrice).toFixed(1)}" stroke="#c6f000" stroke-dasharray="5 4" stroke-width="2"/>` : ""}
    <line x1="${x(Number(a.floorAt)).toFixed(1)}" x2="${x(Number(a.floorAt)).toFixed(1)}" y1="6" y2="${H - 14}" stroke="#9fe0ff" stroke-opacity=".5" stroke-dasharray="2 4"/>
    <circle class="pl-auction-dot" cx="${x(t).toFixed(1)}" cy="${y(nowP).toFixed(1)}" r="6" fill="#141a12" stroke="#f4f6f0" stroke-width="3"/>
  </svg>`;
  return h(
    "div.pl-auction-chart",
    { "data-tip": `auctionPriceAt, read at 33 moments: ${money(a.startPrice, a.currency)} falling to the floor of ${money(a.endPrice, a.currency)}${a.step > 0n ? ` in steps of ${fmtLeft(Number(a.step))}` : " every second"}${a.sold > 0n ? `; the dashed line is the clearing price so far, ${money(a.lastPrice, a.currency)}` : ""}` },
    h("div", { html: svg }),
    h("div.pl-auction-axis", h("small", "start"), h("small", "floor"), h("small", "rests")),
  );
}

export default {
  hostWho: MERLINA,
  host: async () => {
    const open = await view("AuctionViewFacet", "auctionOpen").catch(() => []);
    return open.length
      ? `${open.length} lot${open.length === 1 ? " is" : "s are"} on the block, and every second the price drops. Nerve, darling: wait too long and someone else takes it.`
      : "The podium's empty. Put a lot up, or I'll find something from my own collection to sell.";
  },
  intro: [
    { who: MERLINA, text: "Welcome to the Auction House. We sell the other way round here: the price starts high and only ever falls." },
    { who: MERLINA, text: "A lot falls from its start price to its floor, every second or in steps. The first to buy an item pays the price of that moment." },
    { who: MERLINA, text: "In a lot of several items, everyone ends up paying the lowest sale: early birds claim the difference back at the rebate window." },
  ],

  async ready() {
    const ids = [...(await view("AuctionViewFacet", "auctionsOfBuyer", [me()]))];
    let owed = 0;
    for (const id of ids) if ((await view("AuctionViewFacet", "auctionBidOf", [id, me()])).rebateNow > 0n) owed++;
    return owed ? { count: owed, text: `Auction rebates to claim in ${owed} lot${owed === 1 ? "" : "s"}` } : null;
  },

  play(root) {
    useCss("css/play/auction.css");
    st.chat = h("div.pl-auction-chat", { "aria-live": "polite" });
    // the testnet runs on real time: a new lot's price falls over the contract's shortest curve (10 minutes)
    st.decay ??= NET.testnet ? 600 : 3600;
    root.append(grid(podium(), consign(), rebates(), catalogue(), fold("👑 Owner's desk", "the house fee, the books, strays", "Settings only the diamond's owner can change; anyone else is refused", desk())));
    // the price board ticks once a second, each tick a read of auctionPriceAt at the chain's clock
    let busy = false;
    const timer = setInterval(async () => {
      const tk = st.ticker;
      if (busy || !tk?.isConnected || !tk.dataset.id) return;
      busy = true;
      try {
        const t = await now();
        const p = await view("AuctionViewFacet", "auctionPriceAt", [BigInt(tk.dataset.id), BigInt(t)]);
        tk.querySelector("b").textContent = money(p, tk.dataset.cur);
        tk.dataset.price = String(p);
        tk.classList.remove("is-tick");
        void tk.offsetWidth;
        tk.classList.add("is-tick");
      } catch {}
      busy = false;
    }, 1000);
    return () => clearInterval(timer);
  },
};

// --- buying ----------------------------------------------------------------------------------
/** A purchase by the player (i = null) or a cast member, at most the price read just now. */
async function buyAs(i, a, itemId) {
  const from = i == null ? me() : C.accounts[i];
  const t = await now();
  const price = await view("AuctionViewFacet", "auctionPriceAt", [a.id, BigInt(t)]);
  if (i != null && !castCanPay(a.currency, price)) throw refuse(`${CAST[i].name()} keeps their test ETH for gas: at ${money(price, a.currency)} this one is for a player to buy.`);
  let value = 0n;
  if (isEth(a.currency)) {
    if (i != null) await ensureEth(price, from);
    else if ((await view("LedgerFacet", "balanceOf", [from, TOKEN.ETH])) < price) value = price;
  } else await ensureSend(price, from);
  const label = i == null ? `Buy at the Auction House` : `${nm(i)} bids at the Auction House`;
  st.lastCur = a.currency;
  return sendAs("AuctionFacet", "auctionBuy", [a.id, itemId, price], { from, value, label });
}
function gavel(r, b, cur = st.lastCur) {
  const e = eventOf(r, "AuctionBought");
  const pod = document.querySelector(".pl-auction-podium");
  pod?.classList.remove("is-sold");
  void pod?.offsetWidth;
  pod?.classList.add("is-sold");
  shake(pod ?? b, 6, 260);
  burst(pod?.querySelector(".pl-auction-gavel") ?? b, { kind: "sparks", count: 30 });
  flash("rgba(255,179,64,.3)", 320);
  if (e) floatText(b, `Sold for ${money(e.price, cur)}`, { kind: "gain", big: true });
  if (eventOf(r, "AuctionSettled")) setTimeout(() => chat(MERLINA, "That's the whole lot! Sold out and settled: the seller's paid, the house takes its cut."), 400);
}

// --- the podium: the featured lot ------------------------------------------------------------
function podium() {
  const body = live(async () => {
    const [{ open, a }, t] = await Promise.all([featured(), now()]);
    st.ticker = null;
    if (!a) {
      return h(
        "div.pl-auction-podium.is-empty",
        h("div.pl-auction-stand", h("span.pl-auction-gavel", { "aria-hidden": "true" }, "🔨"), h("div.pl-auction-board", h("small", "No lot on the block"), h("b", "—"))),
        say(MERLINA, "Nothing for sale. I can put up a hero of mine, or Dave can sell three at once. Or you can consign your own below."),
      );
    }
    const [lot, pts] = await Promise.all([lotOf(a.id), curveOf(a)]);
    const mine = isMe(a.seller);
    const sellerI = castOf(a.seller);
    const fallen = a.startPrice > a.endPrice ? Number(((a.startPrice - a.price) * 1000n) / (a.startPrice - a.endPrice)) / 10 : 100;
    const ticker = h("div.pl-auction-board", { "data-id": String(a.id), "data-cur": String(a.currency), "data-price": String(a.price), "data-tip": "auctionPriceAt at the chain's clock, read every second: what one item costs right now" }, h("small", a.started ? "Price now" : "Opens at"), h("b", money(a.price, a.currency)));
    st.ticker = ticker;
    const firstOpen = lot.find((x) => x.buyer === "0x0000000000000000000000000000000000000000")?.id;
    const tiles = await Promise.all(
      lot.map(async (it) => {
        const info = await itemInfo(it.id);
        const sold = it.buyer !== "0x0000000000000000000000000000000000000000";
        const waiting = sold ? 0n : await view("AuctionViewFacet", "auctionOfItem", [it.id]);
        return h(
          `div.pl-auction-item${sold ? ".is-sold" : ""}`,
          tile({ icon: info.icon, title: info.title, sub: sold ? `Sold to ${who(it.buyer)} for ${money(it.price, a.currency)}` : info.sub, rarity: info.rarity, badge: sold ? "SOLD" : null, tip: sold ? `${info.title}: bought by ${who(it.buyer)} for ${money(it.price, a.currency)}` : `${info.title} (${info.sub}): waits in lot #${waiting} (auctionOfItem)` }),
          !sold && !mine && a.started
            ? verb(`Buy`, `auctionBuy: buys ${info.title} at the price of this moment, at most what the board shows now (it only falls). ${isEth(a.currency) ? "ETH from your vault, or sent with the call." : "SEND from your vault, topped up from your wallet."}`, async () => {
                const r = await buyAs(null, a, it.id);
                return r;
              }, { icon: "🛎️", kind: "gold", big: it.id === firstOpen, step: it.id === firstOpen ? "fr-auction" : null, fn: "AuctionFacet.auctionBuy", xp: 30, sound: "cashout", done: `You bought ${info.title}`, win: true, after: (r, b) => (gavel(r, b), chat(MERLINA, `Sold, to the player at the front! ${info.title} is yours.`)) })
            : null,
        );
      }),
    );
    const left = lot.length - Number(a.sold);
    return h(
      "div.stack",
      open.length > 1 ? h("div.row", open.map((id) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(id === a.id), "data-tip": `Bring lot #${id} to the podium`, onclick: () => ((st.featured = id), refreshAll()) }, `🛎️ Lot #${id}`))) : null,
      h(
        "div.pl-auction-podium",
        h(
          "div.pl-auction-stand",
          h("span.pl-auction-gavel", { "aria-hidden": "true" }, "🔨"),
          ticker,
          h("div.pl-auction-fall", { "data-tip": `How far the price has fallen from start to floor (auctionGet.price)` }, h("i", { style: { width: `${Math.min(100, Math.max(0, fallen))}%` } })),
          h(
            "div.row",
            h("span.chip.gold", { "data-tip": "Who is selling this lot" }, `Lot #${a.id} · ${mine ? "yours" : CAST[sellerI] ? nm(sellerI) : who(a.seller)}`),
            h("span.chip", { "data-tip": "Items in the lot, and how many sold" }, `${left} of ${lot.length} left`),
            a.started ? (Number(a.floorAt) > t ? countdown(Number(a.floorAt), { prefix: "Floor in", ready: "At the floor", tip: "When the price stops falling and rests at the floor" }) : h("span.chip.is-ready", { "data-tip": "The price rests at the floor until the lot sells or its seller ends it" }, "At the floor")) : countdown(Number(a.startAt), { prefix: "Opens in", ready: "Open!", tip: "Nobody can buy before the lot opens", onReady: () => chat(MERLINA, "The lot is open! The price starts falling now.") }),
          ),
        ),
        chart(a, pts, t),
      ),
      rewards([
        { icon: "🏁", text: `Start ${money(a.startPrice, a.currency)}` },
        { icon: "🪨", text: `Floor ${money(a.endPrice, a.currency)}`, kind: "ice" },
        a.sold > 0n ? { icon: "⚖️", text: `Clearing price ${money(a.lastPrice, a.currency)}`, kind: "green" } : null,
        { icon: "🏛️", text: `House fee ${pct(a.feeBps)}` },
      ]),
      h("div.pl-auction-lot", tiles),
      mine ? h("small.mute", "This is your lot: you can't bid on it. Call a bidder below, or end it from your consignment table.") : null,
    );
  });
  const castBid = (i) => async () => {
    const { a } = await featured();
    if (!a) throw refuse("No lot is on the block: put one up first.");
    if (same(a.seller, C.accounts[i])) throw refuse(`${CAST[i].name()} is selling this lot and can't bid on it.`);
    const lot = await lotOf(a.id);
    const it = lot.find((x) => x.buyer === "0x0000000000000000000000000000000000000000");
    if (!it) throw refuse("Everything in this lot is sold.");
    return buyAs(i, a, it.id);
  };
  const LINES = { [PAPER]: "I'll take it, I'll take it! Before it gets any cheaper. Wait…", [DAVE]: "I don't haggle. I buy.", [PEPE]: "Pepe buys every launch. And every auction." };
  const bar = live(async () => {
    const { a } = await featured();
    if (!a) {
      // the cast hold one hero each on the testnet (called from their free drop), so the sure thing there is the player's own lot
      const own = NET.testnet ? ((await inventory()).length ? verb("Put up a lot of yours ↓", "The podium is empty: pick items at your consignment table below and put them up (auctionCreate)", async () => (document.querySelector(".pl-auction-form")?.scrollIntoView({ block: "center" }), true), { icon: "📦", big: true, kind: "gold", done: "To the consignment table" }) : verb("Mint a hero at the Hero Hall →", "You hold nothing to sell yet: heroes are minted at the Hero Hall (gear comes from the General Store, drop NFTs from the NFT Gallery)", async () => ((go("loc/hero")), true), { icon: "🦸", big: true, kind: "gold", done: "To the Hero Hall" })) : null;
      return h(
        "div.station-actions",
        own,
        verb("Merlina puts up a hero", "Merlina calls auctionCreate from her own account: one of her heroes (she mints one if she has none) for SEND, from 3,000,000 down to 300,000 over an hour, falling every 5 minutes", consignorLot(MERLINA), { icon: "🧙", big: !NET.testnet, kind: NET.testnet ? "ghost" : "primary", fn: "AuctionFacet.auctionCreate", xp: 15, sound: "hammer", done: "Merlina's lot is on the block", after: () => chat(MERLINA, "One of mine. Lovely hero. Watch the price fall, and pounce.") }),
        NET.testnet
          ? verb("Dave sells his hero for ETH", `Diamond Dave calls auctionCreate: his hero (called from the cast's drop if he has none) for ${ethText(3)} ETH falling to ${ethText(0.3)} ETH over two hours. Players bid ETH; the cast keep theirs for gas.`, consignorLot(DAVE, 1, true), { icon: "💎", kind: "ghost", fn: "AuctionFacet.auctionCreate", xp: 15, sound: "hammer", done: "Dave's lot is up", after: () => chat(DAVE, "One hero, falling by the minute. Pounce when the price is right.") })
          : verb("Dave sells three for ETH", "Diamond Dave calls auctionCreate: three of his heroes (minted if needed) in one lot, 0.3 ETH falling to 0.03 ETH over two hours. Every buyer ends up paying the lowest sale.", consignorLot(DAVE, 3), { icon: "💎", kind: "ghost", fn: "AuctionFacet.auctionCreate", xp: 15, sound: "hammer", done: "Dave's lot of three is up", after: () => chat(DAVE, "Three heroes, one clearing price. Early birds get their change back.") }),
      );
    }
    const mine = isMe(a.seller);
    return h(
      "div.station-actions",
      BIDDERS.filter((i) => C.accounts[i] && !same(C.accounts[i], me()) && !same(C.accounts[i], a.seller)).map((i) =>
        verb(`${CAST[i].name()} bids`, `${CAST[i].name()} calls auctionBuy from their own account on the first unsold item, at the price of this moment`, castBid(i), { icon: CAST[i].emoji, kind: mine ? "gold" : "ghost", big: mine && i === DAVE, fn: "AuctionFacet.auctionBuy", xp: 10, sound: "cashout", done: `${CAST[i].name()} won an item`, after: (r, b) => (gavel(r, b), chat(i, LINES[i])) }),
      ),
      verb("Let 10 minutes pass", "Time machine: moves your private chain's clock forward 10 minutes, and the price falls with it", () => timeTravel(600), { icon: "⏩", kind: a.started ? "ghost" : "gold", big: !a.started, xp: 5, quest: "time", sound: "time", done: "10 minutes pass", local: true }),
      NET.testnet && !a.started ? verb("Pick items to consign ↓", "The lot opens on the chain's real clock (see its countdown). Meanwhile, put up a lot of your own at the consignment table below", async () => (document.querySelector(".pl-auction-form")?.scrollIntoView({ block: "center" }), true), { icon: "📦", big: true, kind: "gold", done: "To the consignment table" }) : null,
    );
  });
  return station({
    icon: "🛎️",
    title: "The podium",
    desc: "The lot on the block. Its price falls every second (or every step) until it reaches the floor; whoever buys pays the price of that moment.",
    wide: true,
    glow: true,
    children: [body, st.chat, bar],
  });
}

/** A cast member puts up a lot of `count` of their own idle heroes (minting what they lack). */
function consignorLot(i, count = 1, ethLot = false) {
  return async () => {
    const from = C.accounts[i];
    let idle = (await heroesOf(from)).filter((x) => n(x.status) === 0);
    while (idle.length < count) {
      await castMint(i);
      idle = (await heroesOf(from)).filter((x) => n(x.status) === 0);
    }
    const ids = idle.slice(0, count).map((x) => makeId(KIND.HERO, x.id));
    const terms = ethLot ? [TOKEN.ETH, ethAmount(3), ethAmount(0.3), 0n, 7200n, 0n] : count === 1 ? [TOKEN.SEND, 3_000_000n * E18, 300_000n * E18, 0n, 3600n, 300n] : [TOKEN.ETH, (3n * E18) / 10n, (3n * E18) / 100n, 0n, 7200n, 0n];
    const r = await sendAs("AuctionFacet", "auctionCreate", [ids, ...terms], { from, label: `${nm(i)} puts up a lot` });
    st.featured = eventOf(r, "AuctionCreated")?.auctionId ?? null;
    return r;
  };
}

// --- your consignment table --------------------------------------------------------------
function consign() {
  const start = h("input", { type: "number", min: 0, step: "any", value: "5000000", "aria-label": "Start price", "data-tip": "What one item costs when the lot opens" });
  const floor = h("input", { type: "number", min: 0, step: "any", value: "500000", "aria-label": "Floor price", "data-tip": "The lowest the price falls: it rests here until the lot sells or you end it" });
  const opts = h("div.stack");
  const drawOpts = () =>
    clear(
      opts,
      chipRow([[TOKEN.SEND, "SEND"], [TOKEN.ETH, "ETH"]], st.cur, (v) => {
        st.cur = v;
        start.value = isEth(v) ? (NET.testnet ? ethText(5) : "0.5") : "5000000";
        floor.value = isEth(v) ? (NET.testnet ? ethText(0.5) : "0.05") : "500000";
        drawOpts();
      }, (l) => `Sell for ${l}`),
      chipRow(DECAYS, st.decay, (v) => ((st.decay = v), drawOpts()), (l) => `The price falls from start to floor over ${l}`),
      chipRow(STEPS, st.step, (v) => ((st.step = v), drawOpts()), (l) => (l === "Smooth" ? "The price falls a little every second" : `The price drops ${l.toLowerCase()}`)),
      chipRow([[0, "Open now"], [600, "Open in 10 min"]], st.delay, (v) => ((st.delay = v), drawOpts()), (l) => `${l}: nobody can buy before it opens`),
    );
  drawOpts();
  const shelf = live(async () => {
    const items = await inventory();
    for (const id of [...st.pick]) if (!items.some((x) => x === id)) st.pick.delete(id);
    if (!items.length) return h("div.pl-auction-none", h("span", { "aria-hidden": "true" }, "🧺"), h("p", "Nothing to sell: you hold no idle hero, loose gear or drop NFT."));
    const tiles = await Promise.all(
      items.map(async (id) => {
        const info = await itemInfo(id);
        const on = st.pick.has(id);
        return tile({ icon: info.icon, title: info.title, sub: info.sub, rarity: info.rarity, selected: on, badge: on ? "✓" : null, tip: on ? `${info.title} is in your lot: click to take it out` : `Add ${info.title} to your lot (up to 20 items)`, onclick: () => (on ? st.pick.delete(id) : st.pick.size < 20 && st.pick.add(id), shelf.redraw()) });
      }),
    );
    return h("div.stack", h("small.mute", `${st.pick.size} picked · the lot sells item by item, at one falling price`), h("div.loot-grid", tiles));
  });
  const bar = live(async () => {
    const items = await inventory();
    if (!items.length) return h("div.station-actions", verb("Mint a hero at the Hero Hall →", "You have nothing to sell yet: heroes are minted at the Hero Hall (gear comes from the General Store, drop NFTs from the NFT Gallery)", () => (go("loc/hero")), { icon: "🦸", kind: "ghost", step: "fr-auction" }));
    return h(
      "div.station-actions",
      verb("Put the lot up", "auctionCreate: moves the picked items into the house's escrow and opens a Dutch auction on the curve set here. You can cancel before the first sale.", async () => {
        if (!st.pick.size) throw refuse("Pick at least one item for the lot.");
        const s = wei(start, "Start price");
        const f = wei(floor, "Floor price");
        const t = await now();
        return sendAs("AuctionFacet", "auctionCreate", [[...st.pick], st.cur, s, f, st.delay ? BigInt(t + st.delay) : 0n, BigInt(st.decay), BigInt(st.step)], { label: `Put a lot of ${st.pick.size} up for auction` });
      }, {
        icon: "🔨", kind: "primary", fn: "AuctionFacet.auctionCreate", step: "fr-auction", xp: 30, sound: "hammer", done: "Your lot is on the block",
        after: (r, b) => {
          const e = eventOf(r, "AuctionCreated");
          if (e) st.featured = e.auctionId;
          st.pick.clear();
          flyTo(b, document.querySelector(".pl-auction-podium") ?? b, { icon: "📦", count: 5 });
          chat(MERLINA, "Your lot is on the block. Now we watch the price fall, and see who blinks first.");
        },
      }),
    );
  });
  const yours = live(async () => {
    const ids = [...(await view("AuctionViewFacet", "auctionsOfSeller", [me()]))].reverse().slice(0, 8);
    if (!ids.length) return null;
    const rows = await Promise.all(
      ids.map(async (id) => {
        const a = await getA(id);
        const liveLot = Number(a.status) === 1;
        return h(
          "div.pl-auction-row",
          h("b", `Lot #${a.id}`),
          h("small.mute", `${STATUS[Number(a.status)]} · ${a.sold} of ${a.lotSize} sold${a.sold > 0n ? ` · clearing ${money(a.lastPrice, a.currency)}` : ""}${Number(a.status) === 2 ? ` · you got ${money(a.proceeds, a.currency)}` : ""}`),
          liveLot && a.sold === 0n ? verb("Cancel", "auctionCancel: takes the lot down before anything has sold; every item comes back to you", () => sendAs("AuctionFacet", "auctionCancel", [a.id], { label: `Cancel lot #${a.id}` }), { icon: "↩️", kind: "ghost", fn: "AuctionFacet.auctionCancel", xp: 10, sound: "close", done: "Lot taken down" }) : null,
          liveLot && a.sold > 0n
            ? verb("Settle now", `auctionSettle: ends the lot. Unsold items come back to you; you're paid the clearing price (${money(a.lastPrice, a.currency)}) for each of the ${a.sold} sold, less the house fee`, () => sendAs("AuctionFacet", "auctionSettle", [a.id], { label: `Settle lot #${a.id}` }), { icon: "💰", kind: "gold", fn: "AuctionFacet.auctionSettle", xp: 25, sound: "cashout", done: "Lot settled", fly: { icon: "🪙", to: isEth(a.currency) ? "#hud-eth" : "#hud-send", count: 10 } })
            : null,
        );
      }),
    );
    return h("div.stack", h("h4.pl-auction-sub", "Your lots"), rows);
  });
  return station({
    icon: "📦",
    title: "Your consignment table",
    desc: "Pick heroes, gear or drop NFTs, set the curve, and put them up as one lot. Every item sells at the price of its moment; with several items, every buyer ends up paying the lowest sale.",
    wide: true,
    children: [shelf, h("div.pl-auction-form", h("label.field", "Start price", start), h("label.field", "Floor", floor), opts), presets(start, NET.testnet ? [["SEND 1M", "1000000"], ["SEND 10M", "10000000"], [`ETH ${ethText(1)}`, ethText(1)], [`ETH ${ethText(10)}`, ethText(10)]] : [["SEND 1M", "1000000"], ["SEND 10M", "10000000"], ["ETH 0.1", "0.1"], ["ETH 1", "1"]]), bar, yours],
  });
}

// --- the rebate window -------------------------------------------------------------------
function rebates() {
  const body = live(async () => {
    const ids = [...(await view("AuctionViewFacet", "auctionsOfBuyer", [me()]))].reverse().slice(0, 10);
    if (!ids.length) return h("div.pl-auction-none", h("span", { "aria-hidden": "true" }, "🧾"), h("p", "You haven't bought anything here yet. Rebates appear when a lot you bought in sells lower later."));
    const rows = await Promise.all(
      ids.map(async (id) => {
        const [a, b] = await Promise.all([getA(id), view("AuctionViewFacet", "auctionBidOf", [id, me()])]);
        return h(
          `div.pl-auction-row${b.rebateNow > 0n ? ".is-owed" : ""}`,
          h("b", `Lot #${id}`),
          h("small.mute", `${b.count} bought, paid ${money(b.paid, a.currency)} · clearing ${money(a.lastPrice, a.currency)} · back so far ${money(b.rebated, a.currency)}`),
          b.rebateNow > 0n
            ? verb(`Claim ${money(b.rebateNow, a.currency)}`, "auctionClaimRebate: pays you what you paid above the clearing price so far. The clearing price only falls, so a rebate is never taken back.", () => sendAs("AuctionFacet", "auctionClaimRebate", [id], { label: `Claim the rebate of lot #${id}` }), {
                icon: "🧾", kind: "gold", fn: "AuctionFacet.auctionClaimRebate", xp: 20, sound: "cashout", done: "Rebate claimed", fly: { icon: "🪙", to: isEth(a.currency) ? "#hud-eth" : "#hud-send", count: 8 },
                after: (r, btn) => {
                  const e = eventOf(r, "AuctionRebated");
                  if (e) floatText(btn, `+${money(e.amount, a.currency)}`, { kind: "gain", big: true });
                },
              })
            : h("span.chip", { "data-tip": "auctionBidOf: nothing above the clearing price to claim now" }, "Nothing owed"),
        );
      }),
    );
    return h("div.stack", rows);
  });
  return station({ icon: "🧾", title: "The rebate window", desc: "Bought early in a lot that later sold lower? Everyone pays the lowest sale: claim the difference here, any time.", children: [body] });
}

// --- the catalogue ------------------------------------------------------------------------
function catalogue() {
  const body = live(async () => {
    const count = Number(await view("AuctionViewFacet", "auctionCount"));
    if (!count) return h("p.dim", "No lot has ever been put up.");
    const ids = Array.from({ length: Math.min(8, count) }, (_, k) => BigInt(count - k));
    const as = await Promise.all(ids.map(getA));
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "auctionCount" }, `${count} lot${count === 1 ? "" : "s"} put up so far. The latest:`),
      as.map((a) =>
        h(
          "div.pl-auction-row",
          h("span", { "aria-hidden": "true" }, ["", "🛎️", "✅", "↩️"][Number(a.status)]),
          h("b", `#${a.id}`),
          h("small.mute", `${who(a.seller)} · ${a.lotSize} item${a.lotSize === 1n ? "" : "s"} for ${sym(a.currency)} · ${STATUS[Number(a.status)]}${a.sold > 0n ? ` · ${a.sold} at ${money(a.lastPrice, a.currency)}` : ""}${a.fee > 0n ? ` · house took ${money(a.fee, a.currency)}` : ""}`),
          Number(a.status) === 1 ? h("button.chip.btnlike", { type: "button", "data-tip": `Bring lot #${a.id} to the podium`, onclick: () => ((st.featured = a.id), refreshAll(), document.querySelector(".pl-auction-podium")?.scrollIntoView({ block: "center" })) }, "Watch") : null,
        ),
      ),
    );
  });
  return station({ icon: "📚", title: "The catalog", desc: "Every lot the house has taken, newest first, and how it ended.", children: [body] });
}

// --- the owner's desk ---------------------------------------------------------------------
function desk() {
  const fee = h("input", { type: "number", min: 0, step: 1, value: "250", "aria-label": "House fee in bps", "data-tip": "The house fee in basis points (100 = 1%), at most 1,000" });
  const books = live(async () => {
    const [cfg, s, e] = await Promise.all([view("AuctionViewFacet", "auctionConfig"), view("AuctionViewFacet", "auctionHeld", [TOKEN.SEND]), view("AuctionViewFacet", "auctionHeld", [TOKEN.ETH])]);
    return h(
      "div.stack",
      h("div.pl-auction-stats", stat({ label: "House fee", value: pct(cfg.feeBps), icon: "🏛️", kind: "gold", tip: `auctionConfig: on settled proceeds, at most ${pct(cfg.maxFeeBps)}; a live lot keeps the fee it was put up with` }), stat({ label: "SEND owed / held", value: `${money(s.owed, TOKEN.SEND)} / ${money(s.escrowBalance, TOKEN.SEND)}`, icon: "🔐", tip: "auctionHeld(SEND): payments not yet settled or rebated, next to what the escrow holds" }), stat({ label: "ETH owed / held", value: `${money(e.owed, TOKEN.ETH)} / ${money(e.escrowBalance, TOKEN.ETH)}`, icon: "🔐", tip: "auctionHeld(ETH)" })),
      h("small.mute", { "data-tip": "auctionConfig" }, `Lots of 1 to ${cfg.maxLot} items; a curve of ${fmtLeft(Number(cfg.minDecay))} to ${fmtLeft(Number(cfg.maxDecay))}, opening within ${fmtLeft(Number(cfg.maxStartDelay))}. Start prices ${money(cfg.minStartPriceSend, TOKEN.SEND)} to ${money(cfg.maxStartPriceSend, TOKEN.SEND)}, or ${money(cfg.minStartPriceEth, TOKEN.ETH)} to ${money(cfg.maxStartPriceEth, TOKEN.ETH)}. Escrow ${who(cfg.escrow)}.`),
    );
  });
  return station({
    icon: "🏛️",
    title: "The strongroom",
    desc: "The diamond's owner sets the house fee and returns SEND or ETH that washed into the escrow outside any lot. What buyers and sellers are owed is never touched.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [books, h("label.field", "House fee (bps)", fee), presets(fee, [["0%", "0"], ["2.5%", "250"], ["10%", "1000"], ["11% (too high)", "1100"]])],
    actions: [
      verb("Set the fee", "auctionSetFee: the house fee on lots put up from now on, at most 10%. Only the diamond's owner may.", () => sendAs("AuctionFacet", "auctionSetFee", [BigInt(Math.max(0, Math.floor(Number(fee.value) || 0)))], { label: "Set the auction fee" }), { icon: "📜", kind: "ghost", fn: "AuctionFacet.auctionSetFee", xp: 10, done: "Fee set" }),
      verb("Wash 10,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 10,000 SEND into the house's escrow: no lot counts it, so the sweep beside this can return it", async () => {
        await ensureSend(10_000n * E18);
        return sendAs("LedgerFacet", "transfer", [(await view("AuctionViewFacet", "auctionConfig")).escrow, TOKEN.SEND, 10_000n * E18], { label: "Drop SEND into the auction escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND washed in" }),
      verb("Sweep SEND strays", "auctionSweepStranded(SEND): returns SEND the escrow holds beyond what lots owe, to you. Only the diamond's owner may.", () => sendAs("AuctionFacet", "auctionSweepStranded", [TOKEN.SEND, me()], { label: "Sweep stray SEND from the auction escrow" }), { icon: "🧹", kind: "ghost", fn: "AuctionFacet.auctionSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
      verb("Sweep ETH strays", "auctionSweepStranded(ETH): the same for ETH. Only the diamond's owner may.", () => sendAs("AuctionFacet", "auctionSweepStranded", [TOKEN.ETH, me()], { label: "Sweep stray ETH from the auction escrow" }), { icon: "🧹", kind: "ghost", fn: "AuctionFacet.auctionSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
    ],
  });
}
