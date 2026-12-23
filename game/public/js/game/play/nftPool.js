// The Pawn Shop: Each shelf is a
// pool for one collection (an NFT Gallery drop, every hero, or every gear piece)
// that holds NFTs and/or ETH and prices them along a curve: every buy steps the
// price up, every sell steps it down. Paper Hands runs the counter.
//   The counter        pick a shelf, buy off it or sell into it, watch the price step
//   Rent a shelf       open a pool (and watch the shop refuse stake positions)
//   Your shelf         the pool owner's levers: stock, fees, pause, reprice, hand over
//   The appraiser      the best shelf for a collection, and where a token sits
//   The back room      the protocol fee and stray NFTs (owner only)
import { C, NET, call, fmtAmount, KIND, kindOf, makeId, parseUnits, timeTravel, TOKEN } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, isOwner, live, pct, refuse } from "../../screens/kit.js";
import { fmtEth } from "../../screens/farms/common.js"; // three more ETH decimals on the testnet
import { ZERO, collectionName, collections, ethAmount, ethShortfall, ethText, isBareHero, isMe, nftName, nftsOf, now, num, seedOf, tryView, who, jsonImage } from "../../screens/farms/common.js";
import { castMint } from "../../screens/kingdom/common.js";
import { burst, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { castPicker, countdown, fmtLeft, grid, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";

const PAPER = 3;
const PEPE = 7;
const MERLINA = 6;
const DAY = 86400;
const E18 = 10n ** 18n;
const TYPE = ["Buys NFTs", "Sells NFTs", "Buys and sells"];
const TYPE_ICON = ["💰", "🏷️", "🔁"];
const CURVE = ["By a fixed amount", "By a percent"];
const PARAM = ["Starting price", "Price change per trade", "Shop's cut"];
const QUOTE_WHY = ["", "the price would go too high", "the price would hit zero", "the shelf lacks the ETH", "the shelf lacks the NFTs"];
const st = { form: null, pool: null, buy: new Set(), sell: new Set(), stock: new Set(), chat: null, newKey: null, type: 2, curve: 0, param: 0, heir: 1 };
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** countdown() for a time still ahead; a plain "ready" chip once it has passed (so a redraw never re-rings it). */
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-nftPool-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const deadline = async () => BigInt((await now()) + 600);
const wei = (input, what, { zero = false } = {}) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v < 0n || (!zero && v === 0n)) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not a valid amount`);
  }
};

/** The NFTs of collection `key` an account holds: drops and heroes from the ledger, gear from the Armoury's list. */
async function bagOf(addr, key) {
  if (kindOf(key) === KIND.GEAR) return ((await tryView("EquipFacet", "equipGearOf", [addr], [])) ?? []).map((g) => BigInt(g.ledgerId));
  return nftsOf(addr, key);
}
/** The selected pool id (ids run from 1): the shelf the world was seeded with while it has stock, else the newest. */
async function pick() {
  const n = await view("NftPoolViewFacet", "nftPoolCount");
  if (!n) return (st.pool = null);
  if (st.pool === null || st.pool > n) {
    st.pool = n;
    const seeded = seedOf("nftPool").poolId ? BigInt(seedOf("nftPool").poolId) : 0n;
    if (seeded && seeded <= n && (await view("NftPoolViewFacet", "nftPoolGet", [seeded])).heldCount > 0n) st.pool = seeded;
  }
  return st.pool;
}
const need = async () => {
  const id = await pick();
  if (id === null) throw refuse("No shelves yet: rent one first (open a pool).");
  return id;
};

/** A token on a shelf or in a bag: its card, its name, a price tag. */
function item(id, { on, tag, bad, onclick, tip }) {
  const name = h("span.pl-nftPool-name", "…");
  nftName(id).then((t) => (name.textContent = t));
  return h(`button.pl-nftPool-item${on ? ".is-on" : ""}${bad ? ".is-bad" : ""}`, { type: "button", "aria-pressed": String(Boolean(on)), "data-tip": tip, onclick }, tokenImg(id, { cls: "pl-nftPool-img", alt: "NFT" }), name, tag ? h("span.pl-nftPool-tag", tag) : null, bad ? h("span.pl-nftPool-bad", bad) : null);
}

/**
 * A token's card image, read with a plain call so it never ticks another
 * building's Codex: a drop shows its own token URI's picture, anything else
 * the diamond's on-chain card (the Card Museum teaches those).
 */
function tokenImg(id, { cls, alt = "Token card" } = {}) {
  const img = h(`img.${cls}`, { alt, loading: "lazy", decoding: "async" });
  (async () => {
    let src = null;
    try {
      if (kindOf(id) === KIND.DROP) {
        const s = jsonImage(await call(G.diamond, "DropViewFacet", "dropTokenURI", [BigInt(id)], me()));
        if (typeof s === "string" && /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/.test(s)) src = s;
      }
    } catch {}
    try {
      src ??= `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(await call(G.diamond, "UriFacet", "uriSvgOf", [BigInt(id)], me()))))}`;
    } catch {}
    if (src) img.src = src;
    else img.replaceWith(h("div.fx-nftph", { "aria-hidden": "true" }, "🎟️"));
  })();
  return img;
}

export default {
  hostWho: PAPER,
  async host() {
    const n = await view("NftPoolViewFacet", "nftPoolCount").catch(() => 0n);
    return n ? "Buy, sell, I don't judge. Every sale pushes the price down a step, every buy pushes it up. I just watch the shelves and sweat." : "Empty shelves! Rent one: put up some NFTs, or ETH to buy with, and pick how fast the price moves.";
  },
  intro: [
    { who: PAPER, text: "W-welcome to the Pawn Shop. Every shelf here is a pool for one collection: an NFT Gallery drop, every hero, or every gear piece." },
    { who: PAPER, text: "Each shelf prices along a curve. Buy one and the price steps up; sell one and it steps down. The owner earns a fee on two-way shelves." },
    { who: PAPER, text: "House rules: heroes come in bare, no gear, idle, no monster stake. And stake positions? Never. They'd lose their rewards on the way through." },
  ],

  async ready() {
    const mine = await view("NftPoolViewFacet", "nftPoolsOf", [me()]);
    for (const id of [...mine].slice(-5)) {
      const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
      if (p.lpFees > 10n ** 14n) return { count: 1, text: `Your shelf #${id} earned ${fmtEth(p.lpFees, 4)} in fees: claim them` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/nftPool.css");
    st.chat = h("div.pl-nftPool-chat", { "aria-live": "polite" });
    st.form = shelfForm();
    root.append(
      grid(
        counter(),
        rent(),
        fold("🧰 Your shelf and the appraiser", "restock, collect fees, pause, reprice, hand over; best prices", "The shelf owner's levers for the shelf picked at the counter, and the best shelf for each collection", yourShelf(), appraiser()),
        fold("👑 Owner's desk", "the protocol's fee, stray NFTs", "Settings only the diamond's owner can change; anyone else is refused", backRoom()),
      ),
    );
  },
};

// --- the counter -------------------------------------------------------------------------------------------
function counter() {
  const shelves = live(async () => {
    const n = await view("NftPoolViewFacet", "nftPoolCount");
    await pick();
    if (!n) return h("p.dim", "No shelves yet. Rent one below.");
    const out = [];
    for (let i = n - 1n; i >= 0n && out.length < 8; i--) {
      const p = await view("NftPoolViewFacet", "nftPoolAt", [i]);
      out.push(tile({ icon: TYPE_ICON[Number(p.poolType)], title: `Shelf #${p.id}`, sub: `${await collectionName(p.collection)} · ${fmtEth(p.spotPrice, 4)}`, rarity: p.paused ? "common" : Number(p.poolType) === 2 ? "epic" : "rare", selected: p.id === st.pool, badge: p.heldCount ? String(p.heldCount) : null, tip: `${TYPE[Number(p.poolType)]}, owned by ${who(p.owner)}: ${p.heldCount} NFTs and ${fmtEth(p.ethBalance, 4)} on it`, onclick: () => ((st.pool = p.id), st.buy.clear(), st.sell.clear(), refreshAll()) }));
    }
    return h("div.loot-grid", out);
  });
  const stairs = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    const buys = [];
    const sells = [];
    let prev = 0n;
    let whyBuy = "";
    let whySell = "";
    for (let k = 1n; k <= 4n; k++) {
      const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, k]);
      if (Number(q.status)) {
        whyBuy = QUOTE_WHY[Number(q.status)];
        break;
      }
      buys.push(q.total - prev);
      prev = q.total;
    }
    const maxSell = await view("NftPoolViewFacet", "nftPoolMaxSellable", [id]);
    prev = 0n;
    for (let k = 1n; k <= 4n && k <= maxSell; k++) {
      const q = await view("NftPoolViewFacet", "nftPoolSellQuote", [id, k]);
      if (Number(q.status)) {
        whySell = QUOTE_WHY[Number(q.status)];
        break;
      }
      sells.push(q.total - prev);
      prev = q.total;
    }
    if (Number(p.poolType) === 0) whyBuy = "it only buys";
    if (Number(p.poolType) === 1) whySell = "it only sells";
    const all = [...buys, ...sells, p.spotPrice];
    const max = all.reduce((a, v) => (v > a ? v : a), 1n);
    const bar = (v, cls, label) => h(`div.pl-nftPool-step${cls}`, { "data-tip": `${label}: ${fmtEth(v, 6)}` }, h("i", { style: { height: `${Math.max(6, (num(v) / num(max)) * 100)}%` } }), h("small", fmtAmount(v, 18, 4)), h("b", label));
    return h(
      "div.stack",
      h(
        "div.pl-nftPool-stairs",
        { role: "img", "aria-label": `Prices along shelf ${id}'s curve: ${sells.length} sell steps, spot ${fmtEth(p.spotPrice, 4)}, ${buys.length} buy steps` },
        [...sells].reverse().map((v, k) => bar(v, ".is-sell", `sell ${sells.length - k}`)),
        bar(p.spotPrice, ".is-spot", "spot"),
        buys.map((v, k) => bar(v, ".is-buy", `buy ${k + 1}`)),
      ),
      h("div.pl-nftPool-legend", h("span.is-sell", `💸 You sell: ${sells.length ? `${fmtEth(sells[0], 5)} for the first` : `no (${whySell || "nothing to pay with"})`}`), h("span.is-buy", `🛒 You buy: ${buys.length ? `${fmtEth(buys[0], 5)} for the first` : `no (${whyBuy || "nothing on the shelf"})`}`)),
      h("small.mute", { "data-tip": "nftPoolGet / nftPoolMaxSellable" }, `The price moves ${Number(p.curve) ? `${((num(p.delta) - 1) * 100).toLocaleString("en-US", { maximumSignificantDigits: 3 })}%` : fmtEth(p.delta, 4)} per trade · shop's cut ${pct(p.feeBps)}, protocol ${pct(p.protocolFeeBps)} · it can buy ${maxSell} more before its price would hit zero${p.paused ? " · ⏸ PAUSED" : ""}.`),
    );
  });
  const shelf = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const [p, held] = await Promise.all([view("NftPoolViewFacet", "nftPoolGet", [id]), view("NftPoolViewFacet", "nftPoolHeldIds", [id])]);
    const ids = [...held].map(BigInt);
    for (const x of [...st.buy]) if (!ids.includes(x)) st.buy.delete(x);
    const q = st.buy.size ? await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, BigInt(st.buy.size)]) : null;
    return h(
      "div.stack",
      h("h4.pl-nftPool-h", `🏷️ On the shelf (${ids.length})`),
      ids.length ? h("div.pl-nftPool-items", ids.slice(0, 16).map((x) => item(x, { on: st.buy.has(x), tag: st.buy.has(x) ? "picked" : null, tip: "Tick it to buy (nftPoolHeldIds)", onclick: () => (st.buy.has(x) ? st.buy.delete(x) : st.buy.add(x), shelf.redraw()) }))) : h("p.dim", Number(p.poolType) === 0 ? "This shelf only buys: it holds ETH, not NFTs." : "Sold out."),
      q ? h("p.pl-nftPool-quote", { "data-tip": "nftPoolBuyQuote: the curve's price plus fees" }, Number(q.status) ? `Can't buy ${st.buy.size}: ${QUOTE_WHY[Number(q.status)]}` : `🛒 ${st.buy.size} picked: ${fmtEth(q.total, 5)} (shop's cut ${fmtEth(q.lpFee, 5)}, protocol ${fmtEth(q.protocolFee, 5)})`) : null,
    );
  });
  const bag = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    const mine = await bagOf(me(), p.collection);
    for (const x of [...st.sell]) if (!mine.includes(x)) st.sell.delete(x);
    const q = st.sell.size ? await view("NftPoolViewFacet", "nftPoolSellQuote", [id, BigInt(st.sell.size)]) : null;
    const tiles = await Promise.all(
      mine.slice(0, 16).map(async (x) => {
        const bad = kindOf(x) === KIND.HERO && !(await isBareHero(subId(x))) ? "not bare" : null;
        return item(x, { on: st.sell.has(x), bad, tag: st.sell.has(x) ? "picked" : null, tip: bad ? "This hero wears gear, is busy or has a monster stake: the shop will refuse it (NftPoolHeroNotBare). Tick it to see." : "Tick it to sell", onclick: () => (st.sell.has(x) ? st.sell.delete(x) : st.sell.add(x), bag.redraw(), bar.redraw()) });
      }),
    );
    return h(
      "div.stack",
      h("h4.pl-nftPool-h", `🎒 Your bag: ${await collectionName(p.collection)}`),
      tiles.length ? h("div.pl-nftPool-items", tiles) : h("p.dim", kindOf(p.collection) === KIND.HERO ? "No heroes. Mint a bare one below." : kindOf(p.collection) === KIND.DROP ? "None of this drop. Mint some at the NFT Gallery." : "No gear pieces. Buy or craft some in the Kingdom."),
      q ? h("p.pl-nftPool-quote", { "data-tip": "nftPoolSellQuote: the curve's price minus fees" }, Number(q.status) ? `Can't sell ${st.sell.size}: ${QUOTE_WHY[Number(q.status)]}` : `💸 ${st.sell.size} picked: you'd get ${fmtEth(q.total, 5)}`) : null,
    );
  });
  // the main action: buy when the shelf can sell to you, sell when it can buy from you, else the next useful thing
  const bar = live(async () => {
    const id = await pick();
    if (id === null) return h("div.station-actions", openShelf(true));
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    const type = Number(p.poolType);
    const [bq, sq] = await Promise.all([view("NftPoolViewFacet", "nftPoolBuyQuote", [id, 1n]), view("NftPoolViewFacet", "nftPoolSellQuote", [id, 1n])]);
    let bare = 0;
    for (const x of await bagOf(me(), p.collection)) if (kindOf(x) !== KIND.HERO || (await isBareHero(subId(x)))) bare++;
    const canBuy = type !== 0 && !p.paused && p.heldCount > 0n && !Number(bq.status);
    const canSell = type !== 1 && !p.paused && bare > 0 && !Number(sq.status);
    const heroes = kindOf(p.collection) === KIND.HERO;
    const needHero = heroes && type !== 1 && !bare;
    const big = canBuy ? buyVerb(true) : canSell ? sellVerb(true) : needHero ? mintHero(true) : openShelf(true);
    return h(
      "div.station-actions",
      big,
      canBuy && (canSell || st.sell.size) ? sellVerb(false) : !canBuy && !canSell && st.sell.size ? sellVerb(false) : null,
      canBuy ? pepeBuys() : null,
      type !== 1 && !p.paused ? paperDumps() : null,
      heroes && !needHero ? mintHero(false) : null,
    );
  });
  return station({
    icon: "🏪",
    title: "The counter",
    desc: "Pick a shelf, tick what you want, and trade. Every NFT bought steps the price up the curve; every NFT sold steps it down.",
    wide: true,
    glow: true,
    children: [shelves, stairs, h("div.pl-nftPool-split", shelf, bag), st.chat, bar],
  });
}

// the counter's verbs, built fresh for whatever the picked shelf can do right now
const buyVerb = (big) =>
  verb("Buy picked", "nftPoolBuy: buys the NFTs you ticked on the shelf (the first one if you ticked none) at the curve's price plus fees, at most the quote; ETH comes from your ledger, any shortfall from your wallet with the call", async () => {
    const id = await need();
    let ids = [...st.buy];
    if (!ids.length) ids = [...(await view("NftPoolViewFacet", "nftPoolHeldIds", [id]))].slice(0, 1).map(BigInt);
    if (!ids.length) throw refuse("Nothing on this shelf to buy.");
    const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, BigInt(ids.length)]);
    if (Number(q.status)) throw refuse(`Can't buy that: ${QUOTE_WHY[Number(q.status)]}.`);
    return sendAs("NftPoolFacet", "nftPoolBuy", [id, ids, q.total, await deadline()], { value: await ethShortfall(q.total), label: `Buy ${ids.length} from shelf #${id}` });
  }, { icon: "🛒", big, kind: big ? "primary" : "ghost", fn: "NftPoolFacet.nftPoolBuy", step: big ? "f-nftpool" : null, xp: 35, quest: "nft-trade", sound: "purchase", done: "Bought off the shelf", after: (r, b) => traded(r, b, "buy", meIdx()) });
const sellVerb = (big) =>
  verb("Sell picked", "nftPoolSell: sells the NFTs you ticked in your bag (the first bare one if you ticked none) at the curve's price minus fees, at least the quote. Heroes must be bare (NftPoolHeroNotBare); stake positions are never taken.", async () => {
    const id = await need();
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    let ids = [...st.sell];
    if (!ids.length) for (const x of await bagOf(me(), p.collection)) if (!ids.length && (kindOf(x) !== KIND.HERO || (await isBareHero(subId(x))))) ids.push(x);
    if (!ids.length) throw refuse("Your bag holds nothing this shelf takes.");
    const q = await view("NftPoolViewFacet", "nftPoolSellQuote", [id, BigInt(ids.length)]);
    return sendAs("NftPoolFacet", "nftPoolSell", [id, ids, Number(q.status) ? 0n : q.total, await deadline()], { label: `Sell ${ids.length} to shelf #${id}` });
  }, { icon: "💸", big, kind: "gold", fn: "NftPoolFacet.nftPoolSell", step: big ? "f-nftpool" : null, xp: 35, quest: "nft-trade", sound: "cashout", done: "Sold to the shelf", after: (r, b) => traded(r, b, "sell", meIdx()) });
const pepeBuys = () =>
  verb("Pepe buys one", "Pepe calls nftPoolBuy for the first NFT on this shelf from his own account", async () => {
    const id = await need();
    const held = [...(await view("NftPoolViewFacet", "nftPoolHeldIds", [id]))].map(BigInt);
    if (!held.length) throw refuse("Nothing on the shelf for Pepe.");
    const q = await view("NftPoolViewFacet", "nftPoolBuyQuote", [id, 1n]);
    return sendAs("NftPoolFacet", "nftPoolBuy", [id, [held[0]], q.total, await deadline()], { from: C.accounts[PEPE], value: await ethShortfall(q.total, C.accounts[PEPE]), label: `${nm(PEPE)} buys from shelf #${id}` });
  }, { icon: "🐸", kind: "ghost", fn: "NftPoolFacet.nftPoolBuy", xp: 10, sound: "purchase", done: "Pepe bought one", after: (r, b) => traded(r, b, "buy", PEPE) });
const paperDumps = () =>
  verb("Paper Hands dumps one", "Paper Hands calls nftPoolSell with one of his NFTs of this shelf's collection (for heroes, he mints a bare one at the Hero Hall first with heroMint if he has none)", async () => {
    const id = await need();
    const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
    const from = C.accounts[PAPER];
    let ids = [];
    for (const x of await bagOf(from, p.collection)) if (kindOf(x) !== KIND.HERO || (await isBareHero(subId(x)))) ids.push(x);
    if (!ids.length && kindOf(p.collection) === KIND.HERO) {
      await castMint(PAPER);
      ids = (await bagOf(from, p.collection)).slice(-1);
    }
    if (!ids.length) throw refuse("Paper Hands holds none of this collection. Have him mint at the NFT Gallery.");
    const q = await view("NftPoolViewFacet", "nftPoolSellQuote", [id, 1n]);
    return sendAs("NftPoolFacet", "nftPoolSell", [id, [ids[0]], Number(q.status) ? 0n : q.total, await deadline()], { from, label: `${nm(PAPER)} dumps one on shelf #${id}` });
  }, { icon: "🧻", kind: "ghost", fn: "NftPoolFacet.nftPoolSell", xp: 10, sound: "cashout", done: "Paper Hands dumped one", after: (r, b) => traded(r, b, "sell", PAPER) });
const mintHero = (big) => verb("Mint a bare hero", "heroMint at the Hero Hall: mints you a fresh hero (idle, no gear), paid in ETH, so you have a bare hero to pawn", async () => (await castMint(meIdx())).r, { icon: "🦸", big, kind: big ? "primary" : "ghost", fn: "HeroFacet.heroMint", step: big ? "f-nftpool" : null, xp: 20, sound: "powerup", fx: "magic", done: "A bare hero joins you" });
const openShelf = (big) =>
  verb("Open a shelf", "nftPoolCreate: opens a pool you own with the settings on \"Rent a shelf\": its collection, kind, starting price, price change per trade and shop's cut, stocked with the NFTs you ticked there and the ETH (from your ledger, any shortfall from your wallet with the call), plus the 0.006 ETH opening fee to the treasury (nftPoolOpeningFee)", () => openRun(), {
    icon: "🏗️", big, kind: big ? "primary" : "ghost", fn: big ? "NftPoolFacet.nftPoolCreate" : null, step: big ? "f-nftpool" : null, xp: 40, quest: "nft-trade", sound: "build-complete", fx: "sparks", done: "Shelf opened",
    after: (r) => {
      const e = eventOf(r, "NftPoolCreated");
      if (e) st.pool = e.poolId;
      st.stock.clear();
      refreshAll();
      chat(PAPER, "New shelf, new stock. I'll dust it twice a day.");
    },
  });
const subId = (id) => BigInt(id) & ((1n << 248n) - 1n);

function traded(r, b, side, i) {
  const e = eventOf(r, side === "buy" ? "NftPoolBought" : "NftPoolSold");
  st.buy.clear();
  st.sell.clear();
  const stairs = document.querySelector(".pl-nftPool-stairs");
  if (e) {
    floatText(b, side === "buy" ? `−${fmtEth(e.cost, 5)}` : `+${fmtEth(e.payout, 5)}`, { kind: side === "buy" ? "loss" : "gain", big: true });
    flyTo(b, stairs ?? b, { icon: side === "buy" ? "Ξ" : "🖼️", count: 6 });
  }
  if (stairs) setTimeout(() => (pulse(stairs, 1.04), burst(stairs, { kind: side === "buy" ? "coins" : "sparks", count: 18 })), 600);
  if (i === PEPE) chat(PEPE, "Bought the dip. Or the top. Same thing if you never sell.");
  else if (i === PAPER) chat(PAPER, "Take it, take it! Price is only going down from here, I can feel it.");
  else chat(PAPER, side === "buy" ? "Sold! The next one costs a step more, that's the curve." : "Bought it off you. The next one I'll pay a step less for.");
}

// --- rent a shelf: open a pool -----------------------------------------------------------------------------
/** The "Rent a shelf" form, shared with the counter's "Open a shelf" button. */
function shelfForm() {
  return {
    spot: h("input", { type: "number", min: 0, step: "any", value: ethText(0.01), "aria-label": "Starting price in ETH", "data-tip": "The first NFT's price, in ETH (above 0)" }),
    delta: h("input", { type: "number", min: 0, step: "any", value: ethText(0.002), "aria-label": "Price change per trade", "data-tip": "How much the price moves with each NFT traded: ETH added or taken (at most 10)" }),
    deltaLabel: h("span", "Price change per trade (ETH)"),
    fee: h("input", { type: "number", min: 0, step: "any", value: "3", "aria-label": "Shop's cut per trade in percent", "data-tip": "Two-way shelves only: your cut of every trade, in percent (at most 90%)" }),
    // a shelf of ETH alone needs at least 0.05 ETH (NftPoolMinDeposit), a lot of testnet ETH: there, stock NFTs instead
    eth: h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "0" : "0.1", "aria-label": "ETH for buying NFTs", "data-tip": "ETH you leave on the shelf to buy NFTs with (at least 0.05, unless you stock one NFT)" }),
  };
}
/** A price change per trade as the contract's delta: ETH (linear), or a percent rise as a 1e18 multiplier (exponential). */
function deltaOf(input, curve) {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`Price change per trade: "${input.value}" is not a number`);
  if (!curve) return wei(input, "Price change per trade", { zero: true });
  if (v <= 0 || v > 100) throw refuse("An exponential shelf's price change is a percent above 0 and at most 100.");
  return E18 + BigInt(Math.round(v * 1e6)) * 10n ** 10n;
}
const pctBps = (input, what) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  return BigInt(Math.round(v * 100));
};
async function openRun() {
  const f = st.form;
  if (st.newKey === null) throw refuse("Pick a collection on \"Rent a shelf\" first.");
  const e = wei(f.eth, "ETH for buying NFTs", { zero: true });
  if (!st.stock.size && e < E18 / 20n) throw refuse("A new shelf needs stock: tick at least one of your NFTs on \"Rent a shelf\", or leave at least 0.05 ETH on it to buy with (NftPoolMinDeposit).");
  const spec = [st.newKey, st.type, st.curve, wei(f.spot, "Starting price"), deltaOf(f.delta, st.curve), st.type === 2 ? pctBps(f.fee, "Shop's cut") : 0n];
  // opening costs a fixed fee to the treasury on top of the deposit (nftPoolOpeningFee; none on a diamond from before it)
  const fee = BigInt((await tryView("NftPoolViewFacet", "nftPoolOpeningFee")) ?? 0n);
  return sendAs("NftPoolFacet", "nftPoolCreate", [spec, [...st.stock], e], { value: await ethShortfall(e + fee), label: "Open a shelf at the Pawn Shop" });
}
function rent() {
  const f = st.form;
  const opts = h("div.stack");
  const feeField = h("label.field", "Shop's cut per trade (%)", f.fee);
  const drawOpts = () => {
    feeField.hidden = st.type !== 2;
    clear(
      opts,
      h("div.row", TYPE.map((l, i) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.type === i), "data-tip": ["Holds ETH and buys NFTs from sellers", "Holds NFTs and sells them to buyers", "Both ways, and you take a cut of every trade"][i], onclick: () => ((st.type = i), drawOpts()) }, `${TYPE_ICON[i]} ${l}`))),
      h("div.row", CURVE.map((l, i) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.curve === i), "data-tip": i ? "The price rises or falls by a percent with each trade" : "The price rises or falls by a fixed amount of ETH with each trade", onclick: () => ((st.curve = i), (f.delta.value = i ? "10" : ethText(0.002)), (f.deltaLabel.textContent = i ? "Price change per trade (%)" : "Price change per trade (ETH)"), (f.delta.dataset.tip = i ? "How much the price moves with each NFT traded, in percent (above 0, at most 100)" : "How much the price moves with each NFT traded: ETH added or taken (at most 10)"), drawOpts()) }, i ? "📈 By a percent" : "📏 By a fixed amount"))),
    );
  };
  drawOpts();
  const picker = live(async () => {
    const cols = await collections({ forPools: true });
    if (!cols.length) return h("p.dim", "No collections yet: launch a drop at the NFT Gallery, or build the Hero Hall.");
    if (st.newKey === null || !cols.some((c) => c.key === st.newKey)) st.newKey = cols[0].key;
    const mine = await bagOf(me(), st.newKey);
    for (const x of [...st.stock]) if (!mine.includes(x)) st.stock.delete(x);
    const tiles = await Promise.all(mine.slice(0, 12).map(async (x) => item(x, { on: st.stock.has(x), bad: kindOf(x) === KIND.HERO && !(await isBareHero(subId(x))) ? "not bare" : null, tag: st.stock.has(x) ? "stock" : null, tip: "Tick it to put it on the new shelf", onclick: () => (st.stock.has(x) ? st.stock.delete(x) : st.stock.add(x), picker.redraw()) })));
    return h(
      "div.stack",
      h("div.row", cols.map((c) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(c.key === st.newKey), "data-tip": `A shelf for ${c.label}`, onclick: () => ((st.newKey = c.key), st.stock.clear(), picker.redraw()) }, c.label))),
      tiles.length ? h("div.pl-nftPool-items", tiles) : h("p.dim", "You hold none of these: the shelf can start with ETH only."),
    );
  });
  return station({
    icon: "🏗️",
    title: "Rent a shelf",
    desc: "Open a pool for one collection: stock it with NFTs to sell, ETH to buy with, or both, and pick how the price moves with each trade. The protocol's fee is fixed when you open it.",
    children: [picker, opts, h("div.pl-nftPool-form", h("label.field", "Starting price (ETH)", f.spot), h("label.field", f.deltaLabel, f.delta), feeField, h("label.field", "ETH for buying NFTs", f.eth)), presets(f.eth, NET.testnet ? [["0", "0"], ["0.05", "0.05"]] : [["0", "0"], ["0.05", "0.05"], ["0.1", "0.1"], ["0.5", "0.5"]])],
    actions: [
      openShelf(false),
      verb("Pawn a stake position", "nftPoolCreate for the stake-position collection: the shop refuses staking positions outright (NftPoolStakeNotPoolable), because one bought and sold back in a single transaction could strip its owner's rewards and boosts", () => sendAs("NftPoolFacet", "nftPoolCreate", [[makeId(KIND.STAKE, 0), 2, 0, ethAmount(0.01), ethAmount(0.002), 300n], [], 0n], { label: "Try to pawn stake positions" }), { icon: "🔒", kind: "danger", expectRevert: true, revertText: "Paper Hands won't take it", xp: 10, after: () => chat(PAPER, "Stake positions? No no no. They'd lose their rewards on my shelf. House rules.") }),
    ],
  });
}

// --- your shelf: the owner's levers ----------------------------------------------------------------------
function yourShelf() {
  const eth = h("input", { type: "number", min: 0, step: "any", value: ethText(0.05), "aria-label": "ETH to move", "data-tip": "ETH to add to the shelf, or take back" });
  const val = h("input", { type: "number", min: 0, step: "any", value: ethText(0.02), "aria-label": "New value", "data-tip": "The new starting price in ETH" });
  const valLabel = h("span", "New starting price (ETH)");
  const heir = castPicker({ value: st.heir, skip: [meIdx()], onPick: (i) => (st.heir = i), label: "Hand the shelf to" });
  const paramRow = h("div.row");
  const drawParam = () => clear(paramRow, PARAM.map((l, i) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.param === i), "data-tip": `Reprice the ${l.toLowerCase()} (24 h timelock)`, onclick: () => ((st.param = i), (val.value = ["0.02", "0.003", "2"][i]), (valLabel.textContent = ["New starting price (ETH)", "New price change per trade (ETH, or % on a percent shelf)", "New shop's cut (%)"][i]), (val.dataset.tip = ["The new starting price in ETH", "The new price change per trade: ETH on a fixed-amount shelf, a percent on a percent shelf", "The new cut of every trade, in percent"][i]), drawParam()) }, l)));
  drawParam();
  const readVal = async () => {
    if (st.param === 2) return pctBps(val, "Shop's cut");
    if (st.param === 1) return deltaOf(val, Number((await view("NftPoolViewFacet", "nftPoolGet", [await need()])).curve));
    return wei(val, "Starting price");
  };
  const body = live(async () => {
    const id = await pick();
    if (id === null) return h("p.dim", "Open a shelf to get the owner's levers.");
    const [p, pend, t, mine, prior] = await Promise.all([view("NftPoolViewFacet", "nftPoolGet", [id]), view("NftPoolViewFacet", "nftPoolPending", [id]), now(), view("NftPoolViewFacet", "nftPoolsOf", [me()]), view("NftPoolViewFacet", "nftPoolPriorOwnerOwed", [id, me()])]);
    const created = await view("NftPoolViewFacet", "nftPoolCreatedBy", [me(), p.collection]);
    const queued = [0, 1, 2].filter((k) => pend.executeAfter[k] > 0n);
    return h(
      "div.stack",
      h("p.dim", isMe(p.owner) ? `Shelf #${id} is yours.` : `Shelf #${id} belongs to ${who(p.owner)}: only they can pull these levers.`),
      h("div.pl-nftPool-purse", stat({ label: "Cut earned", value: fmtEth(p.lpFees, 5), icon: "💰", kind: "gold", tip: "The shelf's cut of trades, waiting for its owner" }), stat({ label: "ETH on the shelf", value: fmtEth(p.ethBalance, 4), icon: "Ξ", kind: "ice" }), stat({ label: "NFTs on it", value: String(p.heldCount), icon: "🖼️" })),
      rewards([
        { icon: "🏪", text: `You own ${mine.length} shel${mine.length === 1 ? "f" : "ves"} (nftPoolsOf)` },
        { icon: "🧮", text: `You opened ${created} for this collection (nftPoolCreatedBy, max 20)` },
        prior ? { icon: "💰", text: `Fees owed to you from before a hand-over: ${fmtEth(prior, 5)}`, kind: "gold" } : null,
      ]),
      Number(p.withdrawReadyAt) > t ? h("span.chip", { "data-tip": "Owners can take stock out 10 minutes after the last trade" }, "Stock unlocks ", clock(p.withdrawReadyAt, t, { prefix: "in", ready: "now" })) : null,
      queued.length ? h("div.row", queued.map((k) => h("span.chip.gold", { "data-tip": "nftPoolPending: a queued reprice, executable after its 24 h timelock" }, `${PARAM[k]} → ${k === 2 ? pct(pend.value[k]) : fmtAmount(pend.value[k], 18, 4)} `, clock(pend.executeAfter[k], t, { prefix: "in", ready: "ready to execute" })))) : null,
      pend.pendingOwner !== ZERO ? h("span.chip.ice", { "data-tip": "A hand-over waits out its 48 h timelock, then the heir accepts" }, `Handing to ${who(pend.pendingOwner)} `, clock(pend.ownerExecuteAfter, t, { prefix: "in", ready: "they can accept" })) : null,
    );
  });
  const ownerTip = (what) => `${what} Only the shelf's owner may; anyone else is refused.`;
  return station({
    icon: "🧰",
    title: "Your shelf",
    desc: "The owner's levers for the shelf picked at the counter: stock it, collect its fees, pause it, reprice it (24 h timelock) or hand it over (48 h timelock).",
    children: [body, h("label.field", "ETH to add or take", eth), paramRow, h("label.field", valLabel, val), heir],
    actions: [
      verb("Restock", ownerTip("nftPoolAddLiquidity: puts the NFTs you ticked in your bag at the counter, and that ETH, on the shelf."), async () => {
        const e = wei(eth, "ETH", { zero: true });
        return sendAs("NftPoolFacet", "nftPoolAddLiquidity", [await need(), [...st.sell], e], { value: await ethShortfall(e), label: "Restock a shelf" });
      }, { icon: "➕", kind: "ghost", fn: "NftPoolFacet.nftPoolAddLiquidity", xp: 20, sound: "coin", done: "Shelf restocked", after: () => st.sell.clear() }),
      verb("Take stock back", ownerTip("nftPoolRemoveLiquidity: takes back the NFTs you ticked on the shelf at the counter, and that ETH (locked 10 minutes after a trade)."), async () => sendAs("NftPoolFacet", "nftPoolRemoveLiquidity", [await need(), [...st.buy], wei(eth, "ETH", { zero: true })], { label: "Take stock off a shelf" }), { icon: "➖", kind: "ghost", fn: "NftPoolFacet.nftPoolRemoveLiquidity", xp: 15, sound: "purse", done: "Stock taken back", after: () => st.buy.clear() }),
      verb("Collect fees", ownerTip("nftPoolClaimLpFees: the shelf's cut of trades, to your ledger."), async () => sendAs("NftPoolManageFacet", "nftPoolClaimLpFees", [await need()], { label: "Collect shelf fees" }), { icon: "💰", kind: "gold", fn: "NftPoolManageFacet.nftPoolClaimLpFees", xp: 15, sound: "cashout", done: "Fees collected", fly: { icon: "Ξ", to: "#hud-send", count: 6 } }),
      verb("Pause / resume", ownerTip("nftPoolSetPoolPaused: halts or resumes this shelf's trades at once."), async () => {
        const id = await need();
        const p = await view("NftPoolViewFacet", "nftPoolGet", [id]);
        return sendAs("NftPoolManageFacet", "nftPoolSetPoolPaused", [id, !p.paused], { label: p.paused ? "Resume a shelf" : "Pause a shelf" });
      }, { icon: "⏸", kind: "ghost", fn: "NftPoolManageFacet.nftPoolSetPoolPaused", xp: 10, done: "Shelf switched" }),
      verb("Propose a reprice", ownerTip("nftPoolPropose: queues the new starting price, price change per trade or shop's cut; it can be executed after 24 h."), async () => sendAs("NftPoolManageFacet", "nftPoolPropose", [await need(), st.param, await readVal()], { label: `Propose a new ${PARAM[st.param].toLowerCase()}` }), { icon: "📝", kind: "ghost", fn: "NftPoolManageFacet.nftPoolPropose", xp: 10, sound: "stamp", done: "Reprice queued" }),
      verb("Execute it", ownerTip("nftPoolExecute: applies the queued change once its 24 h timelock has passed."), async () => sendAs("NftPoolManageFacet", "nftPoolExecute", [await need(), st.param], { label: `Execute the new ${PARAM[st.param].toLowerCase()}` }), { icon: "✅", kind: "ghost", fn: "NftPoolManageFacet.nftPoolExecute", xp: 15, sound: "stamp", done: "Repriced" }),
      verb("Cancel it", ownerTip("nftPoolCancel: drops the queued change."), async () => sendAs("NftPoolManageFacet", "nftPoolCancel", [await need(), st.param], { label: "Cancel a queued reprice" }), { icon: "✖", kind: "ghost", fn: "NftPoolManageFacet.nftPoolCancel", xp: 10, done: "Reprice canceled" }),
      verb("Hand it over", ownerTip("nftPoolProposeOwner: names the character picked as the next owner; they can accept after 48 h."), async () => sendAs("NftPoolManageFacet", "nftPoolProposeOwner", [await need(), C.accounts[st.heir]], { label: "Offer a shelf to a new owner" }), { icon: "🤝", kind: "ghost", fn: "NftPoolManageFacet.nftPoolProposeOwner", xp: 10, done: "Hand-over offered" }),
      verb("Call it off", ownerTip("nftPoolCancelOwner: cancels the pending hand-over."), async () => sendAs("NftPoolManageFacet", "nftPoolCancelOwner", [await need()], { label: "Cancel a shelf hand-over" }), { icon: "✖", kind: "ghost", fn: "NftPoolManageFacet.nftPoolCancelOwner", xp: 10, done: "Hand-over called off" }),
      verb("Heir accepts", "The character picked calls nftPoolAcceptOwner from their own account: after the 48 h timelock they become the shelf's owner (only the named heir may)", async () => sendAs("NftPoolManageFacet", "nftPoolAcceptOwner", [await need()], { from: C.accounts[st.heir], label: `${nm(st.heir)} takes over a shelf` }), { icon: "✍️", kind: "ghost", fn: "NftPoolManageFacet.nftPoolAcceptOwner", xp: 10, done: "New owner in", after: () => chat(st.heir, "My shelf now. Paper Hands, you're still on dusting duty.") }),
      verb("Claim my old fees", "nftPoolClaimPriorOwnerFees: fees the shelf earned while you owned it, set aside for you when it changed hands", async () => sendAs("NftPoolManageFacet", "nftPoolClaimPriorOwnerFees", [await need()], { label: "Claim fees from a shelf I handed over" }), { icon: "🧾", kind: "ghost", fn: "NftPoolManageFacet.nftPoolClaimPriorOwnerFees", xp: 15, sound: "cashout", done: "Old fees claimed" }),
      verb("Wait a day", "Time machine: moves your private chain's clock forward 1 day (one empty block), for the 24 h and 48 h timelocks", () => timeTravel(DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
    ],
  });
}

// --- the appraiser --------------------------------------------------------------------------------------
function appraiser() {
  const body = live(async () => {
    const cols = await collections({ forPools: true });
    if (!cols.length) return h("p.dim", "No collections to appraise yet.");
    const rows = await Promise.all(
      cols.map(async (c) => {
        const [pools, b, s] = await Promise.all([view("NftPoolViewFacet", "nftPoolsOfCollection", [c.key]), view("NftPoolViewFacet", "nftPoolBestBuy", [c.key, 1n, 0n, 50n]), view("NftPoolViewFacet", "nftPoolBestSell", [c.key, 1n, 0n, 50n])]);
        return h("div.pl-nftPool-row", h("b", c.label), h("span", `${pools.length} shel${pools.length === 1 ? "f" : "ves"}`), h("span.is-buy", b.poolId ? `buy ${fmtEth(b.cost, 5)} @ #${b.poolId}` : "nobody sells"), h("span.is-sell", s.poolId ? `sell ${fmtEth(s.payout, 5)} @ #${s.poolId}` : "nobody buys"));
      }),
    );
    const mine = (await nftsOf(me())).slice(0, 3);
    const where = await Promise.all(mine.map(async (x) => [x, await view("NftPoolViewFacet", "nftPoolCollectionOf", [x]), await view("NftPoolViewFacet", "nftPoolOfToken", [x])]));
    return h(
      "div.stack",
      h("div.pl-nftPool-table", { "data-tip": "nftPoolsOfCollection, nftPoolBestBuy and nftPoolBestSell for one item" }, rows),
      where.length ? h("small.mute", { "data-tip": "nftPoolCollectionOf / nftPoolOfToken" }, `Your ${where.map(([x, c, p]) => `${KIND_TXT[kindOf(c)] ?? "token"} 0x…${x.toString(16).slice(-4)} ${p ? `sits on shelf #${p}` : "is on no shelf"}`).join("; ")}.`) : null,
    );
  });
  return station({ icon: "🔎", title: "The appraiser", desc: "For each collection: how many shelves carry it, the cheapest place to buy one and the best place to sell one.", children: [body] });
}
const KIND_TXT = { [KIND.DROP]: "drop", [KIND.HERO]: "hero", [KIND.GEAR]: "gear", [KIND.STAKE]: "stake" };

// --- the back room (owner) -------------------------------------------------------------------------------
function backRoom() {
  const bps = h("input", { type: "number", min: 0, max: 10, step: "any", value: "0.25", "aria-label": "Protocol's fee in percent", "data-tip": "The protocol's fee for shelves opened from now on, in percent (at most 10%)" });
  // an NFT in the escrow that no shelf lists is a stray (shelf stock sits in the same escrow)
  const findStray = async (esc) => {
    for (const x of await nftsOf(esc)) if (!(await view("NftPoolViewFacet", "nftPoolOfToken", [x]))) return x;
    return null;
  };
  const body = live(async () => {
    const [c, held, n] = await Promise.all([view("NftPoolViewFacet", "nftPoolConfig"), view("NftPoolViewFacet", "nftPoolEthHeld"), view("NftPoolViewFacet", "nftPoolCount")]);
    const stray = await findStray(c.escrow);
    return h(
      "div.stack",
      h("div.pl-nftPool-purse", stat({ label: "Protocol fee", value: pct(c.protocolFeeBps), icon: "🏛️", tip: `nftPoolConfig: at most ${pct(c.maxProtocolFeeBps)}` }), stat({ label: "ETH on all shelves", value: fmtEth(held, 4), icon: "Ξ", kind: "ice", tip: `nftPoolEthHeld, across ${n} shelves` })),
      h("small.mute", { "data-tip": "nftPoolConfig" }, `Timelocks: reprice ${fmtLeft(Number(c.parameterTimelock))}, hand-over ${fmtLeft(Number(c.ownerTimelock))}, stock ${fmtLeft(Number(c.withdrawCooldown))} after a trade. At most ${c.maxItemsPerSwap} a trade, ${c.maxPoolsPerCreatorCollection} shelves per creator per collection. Escrow ${who(c.escrow)}; fees to ${who(c.treasury)}.`),
      stray ? h("p.pl-nftPool-hint", "🧹 A stray NFT is in the escrow outside every shelf: sweep it.") : null,
    );
  });
  return station({
    icon: "🗝️",
    title: "The back room",
    desc: "The diamond's owner sets the protocol fee for new shelves and returns NFTs that reached the escrow outside any shelf.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [body, h("label.field", "Protocol's fee per trade (%)", bps)],
    actions: [
      verb("Set the protocol fee", "nftPoolSetProtocolFee: the fee shelves opened from now on keep for life. Only the diamond's owner may.", () => sendAs("NftPoolManageFacet", "nftPoolSetProtocolFee", [pctBps(bps, "Protocol's fee")], { label: "Set the shelves' protocol fee" }), { icon: "🏛️", kind: "ghost", fn: "NftPoolManageFacet.nftPoolSetProtocolFee", xp: 10, done: "Protocol fee set" }),
      verb("Drop an NFT in", "A plain ledger transfer (LedgerFacet.transfer) of your first NFT straight into the shelves' escrow: no shelf counts it, so the owner's sweep can return it. Only the owner may sweep, so only the owner may drop one in here.", async () => {
        if (!isOwner()) throw refuse("Only the diamond's owner can sweep a stray NFT back out of the escrow, so yours would be lost: this is the owner's demonstration.");
        const [x] = (await nftsOf(me())).filter((y) => kindOf(y) !== KIND.STAKE);
        if (!x) throw refuse("You hold no NFT to drop in.");
        return sendAs("LedgerFacet", "transfer", [(await view("NftPoolViewFacet", "nftPoolConfig")).escrow, x, 1n], { label: "Drop an NFT into the shelves' escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "NFT dropped in" }),
      verb("Sweep the stray", "nftPoolSweepStranded: returns an NFT that reached the escrow outside every shelf to you (a shelf's NFTs are never swept). Only the diamond's owner may.", async () => {
        const stray = await findStray((await view("NftPoolViewFacet", "nftPoolConfig")).escrow);
        if (!stray) throw refuse("No stray NFT in the escrow. Drop one in first.");
        return sendAs("NftPoolManageFacet", "nftPoolSweepStranded", [stray, me()], { label: "Sweep a stray NFT home" });
      }, { icon: "🧹", kind: "ghost", fn: "NftPoolManageFacet.nftPoolSweepStranded", xp: 10, done: "Stray swept home" }),
    ],
  });
}
