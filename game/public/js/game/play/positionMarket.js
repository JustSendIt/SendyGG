// The Relic Exchange: an escrowed order book for locked veSEND staking
// positions ("relics"). Paper Hands keeps the hall.
//   The hall of relics   every open order with its lock, boost, waiting reward and
//                        price: buy one, or reprice / take back your own, or offer it to the cast
//   Your relics          your staking positions: pick one, price it in SEND or ETH, list it
//   The traders          the cast list relics of their own and buy; Rugger tries to steal one back
//   The appraiser        the exchange's totals and any order, by number or by relic
//   👑 Owner's desk      the sale fee, and strays that land in the escrow
// Every verb is one real call on the private chain. Listing drops the seller's
// votes at once; a sale pays the seller the relic's waiting reward and records
// the buyer's votes in the same call.
import { C, NET, TOKEN, ethAmount, formatUnits, timeTravel } from "../../chain.js";
import { CAST, castOf, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtCur, fmtSend, isOwner, live, refuse, sym } from "../../screens/kit.js";
import { ensureSend, ethShortfall, tryView } from "../../screens/farms/common.js";
import { burst, flash, flyTo, floatText, reveal } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { DAY, E18, YEAR, castLock, compact, durLabel, goVerb, relicsOf, x } from "./staking.js";
import { sameText as same } from "../../helpers.js";

const RUGGER = 2;
const PAPER = 3;
const DAVE = 4;
const PEPE = 7;
const SEND = TOKEN.SEND;
const ETH = TOKEN.ETH;
const isEth = (cur) => BigInt(cur) === ETH;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const whoIs = (addr) => (same(addr, me()) ? "you" : CAST[castOf(addr)] ? nm(castOf(addr)) : `${String(addr).slice(0, 8)}…`);
/** An amount in its currency: whole SEND; ETH to 4 decimals, or 6 for crumbs under 0.001. */
const price = (wei, cur) => fmtCur(wei, cur, isEth(cur) ? (BigInt(wei) < 10n ** 15n ? 6 : 4) : 0);
const rarityOf = (bps) => (Number(bps) >= 40000 ? "legendary" : Number(bps) >= 20000 ? "epic" : Number(bps) >= 10000 ? "rare" : "common");
const st = { sel: null, cur: SEND, chat: null, snap: null, snapAt: 0 };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** The ETH ask a new listing starts at: 0.05 ETH, 50 game ETH... on the testnet half a game ETH. */
const ETH_ASK = () => (NET.testnet ? ethText(0.5) : "0.05");
/** SEND the cast lock: their testnet wallets hold 20,000,000, so less there. */
const castSend = (local, testnet) => (NET.testnet ? testnet : local) * E18;
/** On the testnet the cast keep their test ETH for gas: they pay ETH only up to a game ETH. */
const castCanPayEth = (o) => !NET.testnet || !isEth(o.currency) || BigInt(o.price) <= ethAmount(1);
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
/** A collapsed shelf at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-positionMarket-fold", h("summary", { "data-tip": tip }, h("span.pl-positionMarket-fold-t.display", title), h("small", sub)), grid(...stations));
/** Whole tokens in an input → wei, refusing junk. */
function wei(input, what) {
  const v = String(input.value || "0").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`${what}: "${input.value}" is not an amount`);
  const [w, f = ""] = v.split(".");
  const out = BigInt(w) * E18 + BigInt((f + "0".repeat(18)).slice(0, 18));
  if (out <= 0n) throw refuse(`${what}: type an amount above zero`);
  return out;
}
const whole = (w, d = 4) => {
  const s = (Number(w) / 1e18).toLocaleString("en-US", { maximumFractionDigits: d, useGrouping: false });
  return s === "0" ? "0" : s;
};

/** The open book and your relics, read once for every station that draws in the same moment. */
async function snapshot() {
  if (st.snap && Date.now() - st.snapAt < 400) return st.snap;
  st.snapAt = Date.now();
  st.snap = (async () => {
    const [book, mine] = await Promise.all([view("PositionMarketViewFacet", "positionMarketOpenOrders", [0n, 60n]), relicsOf(me())]);
    const orders = [...book];
    return { orders, mine, buyable: orders.filter((o) => !same(o.seller, me())) };
  })();
  return st.snap;
}

/** Pays order `o` as character i (or the player, i = null): SEND topped up from the wallet; ETH from the ledger or sent with the call. */
async function buyAs(i, o) {
  const from = i == null ? me() : C.accounts[i];
  if (i != null && !castCanPayEth(o)) throw refuse(`${CAST[i].name()} keeps their test ETH for gas: at ${price(o.price, o.currency)} this relic is for a player to buy (or price it in SEND).`);
  const label = i == null ? `Buys relic #${o.positionId}` : `${nm(i)} buys relic #${o.positionId}`;
  let value = 0n;
  if (isEth(o.currency)) value = await ethShortfall(o.price, from);
  else if (i == null) await ensureSend(o.price, from);
  else await ensureSend(o.price, C.accounts[i]); // the friendly "holds only" refusal, and the faucet top-up for the testnet cast
  return sendAs("PositionMarketFacet", "positionMarketBuy", [o.id, o.price], { from, value, label });
}

/** Character i lists a relic of theirs (locking one first when they hold none) at `pct` of its SEND, or for ETH. */
async function castList(i, { lock, dur, pct, eth }) {
  const from = C.accounts[i];
  let ps = await relicsOf(from);
  if (!ps.length) {
    await castLock(i, lock, dur);
    ps = await relicsOf(from);
  }
  if (!ps.length) throw refuse(`${CAST[i].name()} has no relic to sell`);
  const p = ps[ps.length - 1];
  const cur = eth ? ETH : SEND;
  const ask = eth ?? (p.amount * BigInt(pct)) / 100n;
  return sendAs("PositionMarketFacet", "positionMarketList", [p.id, cur, ask], { from, label: `${nm(i)} lists relic #${p.id}` });
}

export default {
  hostWho: PAPER,
  host: async () => {
    const n = await view("PositionMarketViewFacet", "positionMarketOpenCount").catch(() => 0n);
    return n
      ? `${n} relic${n === 1n ? "" : "s"} in the hall today. Locked SEND, unlocked: buy one and its votes are yours the moment you pay.`
      : "The hall's empty. Got a relic you can't wait four years for? List it. I won't judge. I sold mine twice.";
  },
  intro: [
    { who: PAPER, text: "Paper Hands. Welcome to the Relic Exchange, where locked SEND finds a way out before its lock ends." },
    { who: PAPER, text: "List a staking position at your price in SEND or ETH. It waits in the exchange's escrow, and your votes with it stop counting the moment you list." },
    { act: "point", text: "When it sells you get the price less a small fee, plus every SEND it earned up to the sale. The buyer gets the lock, the boost and the votes, at once." },
  ],

  /** A sale pays at once and nothing here waits to be collected: the hall never lights the badge. */
  async ready() {
    return null;
  },

  play(root) {
    useCss("css/play/positionMarket.css");
    st.chat = h("div.pl-positionMarket-chat", { "aria-live": "polite" });
    st.snap = null;
    const g = grid(hall(), stall(), traders(), appraiser(), fold("👑 Owner's desk", isOwner() ? "you hold the crown: the fee and the strays are yours" : "only the diamond's owner may pull these", "The exchange's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", desk()));
    g.classList.add("pl-positionMarket-grid");
    root.append(g);
  },
};

// --- the hall of relics: the open book ---------------------------------------------------------------
function relicCard(o, { lead }) {
  const p = o.position;
  const mine = same(o.seller, me());
  const total = Number(p.lockDuration) || 1;
  const left = Number(p.timeLeft);
  const kept = Math.max(0, Math.min(100, 100 - (100 * left) / total));
  const seller = whoIs(o.seller);
  const reprice = h("input", { type: "number", min: 0, step: "any", value: whole((o.price * 9n) / 10n), "aria-label": `New price for relic #${o.positionId}`, "data-tip": `A new price in ${sym(o.currency)}, whole tokens` });
  return h(
    `article.pl-positionMarket-relic.rarity-${rarityOf(p.boostBps)}${mine ? ".is-mine" : ""}`,
    { "data-order": String(o.id) },
    h(
      "div.pl-positionMarket-top",
      h("span.pl-positionMarket-orb", { "aria-hidden": "true" }, p.heroId ? "🦸" : "🔒"),
      h("div.pl-positionMarket-who", h("b.pl-positionMarket-name", `Relic #${o.positionId}`), h("small", `order #${o.id} · listed by ${seller}`)),
      h(`span.pl-positionMarket-price${isEth(o.currency) ? ".is-eth" : ""}`, { "data-tip": `positionMarketOrder: ${price(o.sellerGets, o.currency)} to the seller, ${price(o.fee, o.currency)} (${Number(o.feeBps) / 100}%) to the treasury` }, price(o.price, o.currency)),
    ),
    p.exists
      ? h(
          "div.stack",
          rewards([
            { icon: "🪙", text: `${compact(p.amount)} SEND locked`, kind: "green" },
            { icon: "🔥", text: `${x(p.boostBps)} boost`, kind: "ice" },
            { icon: "🗳️", text: `${compact(p.boostedAmount)} veSEND` },
            p.heroId ? { icon: "🦸", text: `hero #${p.heroId} inside` } : null,
            p.autoMaxLock ? { icon: "♾️", text: "auto-max lock" } : null,
          ]),
          meter({ label: p.expired ? "Lock over: the buyer can withdraw it all" : "Lock served", value: kept, max: 100, kind: p.expired ? "gold" : "ice", icon: p.expired ? "🔓" : "⏳", text: p.expired ? "100%" : `${kept.toFixed(1)}%`, tip: `stakePosition: a ${durLabel(total)} lock` }),
          h("div.row", p.expired ? h("span.chip.gold", { "data-tip": "The lock has run out" }, "🔓 Unlocked") : countdown(Number(p.lockEnd), { prefix: "Unlocks in", ready: "🔓 Unlocked", tip: "When the lock ends, on the chain's clock" }), h("span.chip", { "data-tip": "What the relic has earned and not yet claimed: the sale pays it to the seller" }, `🧺 ${fmtSend(p.pendingReward, 0)} waiting → seller`)),
        )
      : h("p.dim", "This relic no longer exists."),
    mine
      ? h(
          "div.stack",
          h("div.pl-positionMarket-offers", h("span.kicker", "Offer it to"), [DAVE, PEPE].filter((i) => C.accounts[i] && !same(C.accounts[i], me())).map((i) =>
            verb(CAST[i].name(), `${CAST[i].name()} buys your relic with their own ${sym(o.currency)} (positionMarketBuy, sent by them)`, async () => ({ r: await buyAs(i, o), i }), {
              icon: CAST[i].emoji, kind: "ghost", fn: "PositionMarketFacet.positionMarketBuy", xp: 25, sound: "cashout", done: `${CAST[i].name()} bought relic #${o.positionId}`,
              after: ({ r, i: b }, btn) => {
                const e = eventOf(r, "PositionMarketSold");
                const hud = document.querySelector(isEth(o.currency) ? "#hud-eth" : "#hud-send");
                burst(btn, { kind: "coins", count: 26 });
                if (hud) flyTo(btn, hud, { icon: isEth(o.currency) ? "Ξ" : "🪙", count: 10 });
                if (e) chat(PAPER, `${CAST[b].name()} paid ${price(e.price, o.currency)}. You got ${price(e.price - e.fee, o.currency)}, plus ${fmtSend(e.rewardToSeller, 0)} the relic had earned. The votes went with it.`);
              },
            }),
          )),
          h("div.pl-positionMarket-reprice", h("label.field", `New price (${sym(o.currency)})`, reprice),
            verb("Reprice", "positionMarketUpdatePrice(orderId, newPrice): changes your asking price; a buyer's ceiling protects them from a raise", () => sendAs("PositionMarketFacet", "positionMarketUpdatePrice", [o.id, wei(reprice, "New price")], { label: `Reprices relic #${o.positionId}` }), { icon: "🏷️", kind: "ghost", fn: "PositionMarketFacet.positionMarketUpdatePrice", xp: 8, sound: "tap", done: "Price changed" })),
          verb("Take it back", "positionMarketCancel(orderId): the relic comes home with its waiting reward, and your votes count again at once. Works even while the exchange is paused.", () => sendAs("PositionMarketFacet", "positionMarketCancel", [o.id], { label: `Takes relic #${o.positionId} back` }), {
            icon: "↩️", kind: "ghost", fn: "PositionMarketFacet.positionMarketCancel", xp: 10, sound: "close", done: `Relic #${o.positionId} is back with you`,
            after: () => chat(PAPER, "Cold feet? Happens to the best of us. Mostly to me."),
          }),
        )
      : verb(`Buy relic #${o.positionId}`, `positionMarketQuote then positionMarketBuy(orderId, maxPrice): pays ${price(o.price, o.currency)}${isEth(o.currency) ? " from your vault ETH, or sent from your wallet" : " from your vault (topped up from your wallet)"}; the relic, its lock and its votes become yours at once`, async () => {
          const [cur, ask] = await view("PositionMarketViewFacet", "positionMarketQuote", [o.id]);
          return { r: await buyAs(null, { ...o, currency: cur, price: ask, id: o.id, positionId: o.positionId }), o };
        }, {
          icon: "🛒", big: lead, kind: lead ? "gold" : "primary", fn: "PositionMarketFacet.positionMarketBuy", xp: 40, sound: "cashout", win: true, done: `Relic #${o.positionId} is yours`,
          after: async ({ r }, btn) => {
            const e = eventOf(r, "PositionMarketSold");
            flash("rgba(159,224,255,.3)", 380);
            burst(btn, { kind: "gems", count: 30 });
            await reveal({ title: `Relic #${o.positionId}`, subtitle: `${compact(p.amount)} SEND locked · ${x(p.boostBps)}`, icon: "🔒", rarity: rarityOf(p.boostBps), note: e ? `You paid ${price(e.price, o.currency)}. Its ${compact(p.boostedAmount)} veSEND count for you from now on.` : "Its votes count for you from now on." });
            chat(PAPER, "Sold! Its votes are yours from this block on. Any snapshot taken before now stays with the seller.");
          },
        }),
  );
}

function hall() {
  const body = live(async (el) => {
    const { orders, buyable } = await snapshot();
    queueMicrotask(() => el.closest(".station")?.classList.toggle("station-glow", buyable.length > 0));
    if (!orders.length) return h("div.pl-positionMarket-empty", say(PAPER, "Not one relic in the hall. Call the traders, or list one of yours at your stall."));
    const first = buyable[0];
    return h("div.pl-positionMarket-relics", [...orders].reverse().map((o) => relicCard(o, { lead: Boolean(first) && o.id === first.id })));
  });
  return station({
    icon: "🏛️",
    title: "The hall of relics",
    desc: "Every relic for sale: how much SEND it locks, its boost and votes, how long its lock still runs and the reward it has gathered (that reward goes to its seller at the sale).",
    wide: true,
    children: [st.chat, body],
  });
}

// --- your relics: pick one and list it ----------------------------------------------------------------
function stall() {
  const ask = h("input", { type: "number", min: 0, step: "any", value: "900000", "aria-label": "Asking price", "data-tip": "Your asking price, in whole SEND or ETH" });
  const curRow = h("div.row", { role: "radiogroup", "aria-label": "Currency" });
  const drawCur = () => clear(curRow, [[SEND, "🪙 SEND"], [ETH, "Ξ ETH"]].map(([c, l]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(st.cur === c), "data-tip": `Ask for ${sym(c)}`, onclick: () => ((st.cur = c), (ask.value = c === ETH ? ETH_ASK() : ask.value === ETH_ASK() ? "900000" : ask.value), drawCur()) }, l)));
  drawCur();
  const body = live(async (el) => {
    const { mine, buyable } = await snapshot();
    queueMicrotask(() => el.closest(".station")?.classList.toggle("station-glow", !buyable.length));
    if (!mine.length) {
      return h(
        "div.stack",
        say(PAPER, "No relics on you. Lock some SEND at the Staking Temple, or forge one right here, then come back and sell it."),
        h("div.station-actions",
          verb(`Forge a relic: lock 1,000,000 SEND for ${NET.testnet ? "a week" : "a year"}`, `StakingFacet.stakeLock(1,000,000 SEND, ${NET.testnet ? "7 days, the Temple's shortest lock" : "1 year"}): opens a staking position you can list here (your vault is topped up from your wallet if short)`, async () => {
            await ensureSend(1_000_000n * E18);
            return sendAs("StakingFacet", "stakeLock", [1_000_000n * E18, BigInt(NET.testnet ? 7 * DAY : YEAR)], { label: NET.testnet ? "Locks SEND for a week" : "Locks SEND for a year" });
          }, { icon: "🔨", big: !buyable.length, kind: !buyable.length ? "gold" : "primary", xp: 20, sound: "powerup", fx: "magic", done: "A new relic" }),
          goVerb("To the Staking Temple →", "Walks to the Staking Temple, where every kind of lock is made", "staking", { big: false, kind: "ghost" }),
        ),
      );
    }
    if (st.sel === null || !mine.some((p) => p.id === st.sel)) st.sel = mine[0].id;
    const sel = mine.find((p) => p.id === st.sel);
    return h(
      "div.stack",
      h("div.loot-grid", mine.map((p) => tile({ icon: p.heroId ? "🦸" : "🔒", title: `Relic #${p.id}`, sub: `${compact(p.amount)} SEND · ${x(p.boostBps)} · ${p.expired ? "unlocked" : `${durLabel(Number(p.timeLeft))} left`}`, rarity: rarityOf(p.boostBps), selected: p.id === st.sel, tip: `Pick relic #${p.id} to sell (${compact(p.boostedAmount)} veSEND, ${fmtSend(p.pendingReward, 0)} waiting)`, onclick: () => ((st.sel = p.id), body.redraw()) }))),
      rewards([
        { icon: "🪙", text: `${fmtSend(sel.amount, 0)} locked`, kind: "green" },
        { icon: "🧺", text: `${fmtSend(sel.pendingReward, 0)} waiting: yours at the sale`, kind: "ice" },
        { icon: "🗳️", text: `${compact(sel.votingPower)} veSEND: they stop counting for you when you list` },
      ]),
      h("div.station-actions",
        verb(`List relic #${sel.id}`, "positionMarketList(positionId, currency, price): your relic goes into the exchange's escrow at your price; your votes from it stop at once and come back if you take it back", () => sendAs("PositionMarketFacet", "positionMarketList", [sel.id, st.cur, wei(ask, "Asking price")], { label: `Lists relic #${sel.id}` }), {
          icon: "🏷️", big: !buyable.length, kind: !buyable.length ? "gold" : "primary", fn: "PositionMarketFacet.positionMarketList", xp: 30, sound: "coins", done: `Relic #${sel.id} is in the hall`,
          after: (r, b) => {
            const e = eventOf(r, "PositionMarketListed");
            flyTo(b, document.querySelector(".pl-positionMarket-relics") ?? b, { icon: "🔒", count: 4 });
            if (e) floatText(b, `Order #${e.orderId}`, { kind: "info" });
            chat(PAPER, "On the shelf. Your votes from it are off until it sells or you take it back. Now we wait for a buyer. I hate waiting.");
          },
        }),
      ),
    );
  });
  return station({
    icon: "🎒",
    title: "Your relics",
    desc: "Your staking positions. Pick one, set a price in SEND or ETH, and list it. A 1% fee (the owner may lower it) comes out of the price when it sells.",
    children: [body, h("div.row", h("label.field", "Asking price", ask), curRow), presets(ask, NET.testnet ? [["100,000", "100000"], ["900,000", "900000"], [`${ethText(0.5)} ETH`, ethText(0.5)], [`${ethText(5)} ETH`, ethText(5)]] : [["100,000", "100000"], ["900,000", "900000"], ["0.05 ETH", "0.05"], ["1 ETH", "1"]])],
    actions: [verb("Wait a week", "Time machine: moves your private chain's clock forward 7 days, so relics gather reward and locks run down", () => timeTravel(7 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A week passes", local: true })],
  });
}

// --- the traders: the cast buy and sell -------------------------------------------------------------
function traders() {
  const faces = live(async () => {
    const ids = await Promise.all([PAPER, PEPE, DAVE, RUGGER].map((i) => view("PositionMarketViewFacet", "positionMarketOrdersOf", [C.accounts[i]])));
    return h("div.pl-positionMarket-faces", [PAPER, PEPE, DAVE, RUGGER].map((i, k) => h("span.chip", { "data-tip": `positionMarketOrdersOf: ${CAST[i].name()}'s open orders` }, `${CAST[i].emoji} ${CAST[i].name()}: ${ids[k].length} listed`)));
  });
  return station({
    icon: "👥",
    title: "The traders",
    desc: "The cast trade relics from their own accounts: Paper Hands sells too early, Pepe wants ETH, Diamond Dave buys the cheapest relic in the hall. Rugger has other ideas.",
    children: [faces],
    actions: [
      verb("Paper Hands panics", `Paper Hands locks ${compact(castSend(2_000_000n, 1_000_000n))} SEND for a year if he holds no relic, then lists it at 80% of its SEND (positionMarketList, sent by him)`, () => castList(PAPER, { lock: castSend(2_000_000n, 1_000_000n), dur: YEAR, pct: 80 }), {
        icon: "🧻", kind: "ghost", fn: "PositionMarketFacet.positionMarketList", xp: 10, sound: "coins", done: "Paper Hands listed a relic", after: () => chat(PAPER, "Four years? FOUR YEARS? Take it. Twenty percent off. Don't look at me."),
      }),
      verb("Pepe lists for ETH", `Pepe locks ${compact(castSend(5_000_000n, 1_000_000n))} SEND for two years if he holds no relic, then lists it for ${price(NET.testnet ? ethAmount(0.25) : 25n * 10n ** 16n, ETH)} (positionMarketList, sent by him)`, () => castList(PEPE, { lock: castSend(5_000_000n, 1_000_000n), dur: 2 * YEAR, eth: NET.testnet ? ethAmount(0.25) : 25n * 10n ** 16n }), {
        icon: "🐸", kind: "ghost", fn: "PositionMarketFacet.positionMarketList", xp: 10, sound: "coins", done: "Pepe listed a relic for ETH", after: () => chat(PEPE, "ETH only. I need gas money for the next launch."),
      }),
      verb("Dave buys the cheapest", "Diamond Dave buys the cheapest SEND-priced relic in the hall that isn't his (positionMarketBuy, sent by him). He never sells.", async () => {
        const { orders } = await snapshot();
        const pick = orders.filter((o) => !same(o.seller, C.accounts[DAVE]) && !isEth(o.currency)).sort((a, b) => (a.price < b.price ? -1 : 1))[0];
        if (!pick) throw refuse("No SEND-priced relic for Dave to buy: list one, or let Paper Hands panic first.");
        return buyAs(DAVE, pick);
      }, { icon: "💎", kind: "ghost", fn: "PositionMarketFacet.positionMarketBuy", xp: 10, sound: "cashout", done: "Diamond Dave bought a relic", after: () => chat(DAVE, "Bought. Locked. Forgotten. That's the whole strategy.") }),
      verb("Rugger grabs a relic back", "Rugger calls positionMarketCancel on someone else's order. Only an order's seller may: the exchange refuses him (PositionMarketNotSeller).", async () => {
        const { orders } = await snapshot();
        const o = orders.find((x) => !same(x.seller, C.accounts[RUGGER]));
        if (!o) throw refuse("No relic in the hall for Rugger to grab. List one first.");
        return sendAs("PositionMarketFacet", "positionMarketCancel", [o.id], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries to take relic #${o.positionId}` });
      }, {
        icon: "🦹", kind: "ghost", fn: "PositionMarketFacet.positionMarketCancel", xp: 10, expectRevert: true, revertText: "The escrow held", done: "Rugger's grab",
      }),
    ],
  });
}

// --- the appraiser: totals and any order ---------------------------------------------------------------
function appraiser() {
  const orderNo = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Order number", "data-tip": "An order number, from 1" });
  const relicNo = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Relic number", "data-tip": "A staking position's number" });
  const found = h("div.pl-positionMarket-found");
  const board = live(async () => {
    const [c, count, open, mine] = await Promise.all([view("PositionMarketViewFacet", "positionMarketConfig"), view("PositionMarketViewFacet", "positionMarketOrderCount"), view("PositionMarketViewFacet", "positionMarketOpenCount"), view("PositionMarketViewFacet", "positionMarketOrdersOf", [me()])]);
    return h(
      "div.stack",
      h("div.pl-positionMarket-stats",
        stat({ label: "Sale fee", value: `${Number(c.feeBps) / 100}%`, icon: "🎟️", kind: "gold", tip: `positionMarketConfig: at most ${Number(c.maxFeeBps) / 100}%; each order keeps the fee it was listed with unless the owner lowers it` }),
        stat({ label: "Relics sold", value: String(c.sales), icon: "🤝", tip: "positionMarketConfig.sales" }),
        stat({ label: "In the hall", value: String(open), icon: "🏛️", tip: "positionMarketOpenCount" }),
        stat({ label: "Orders ever", value: String(count), icon: "📜", tip: "positionMarketOrderCount" }),
      ),
      rewards([
        { icon: "🪙", text: `${fmtSend(c.volumeSend, 0)} traded`, kind: "green" },
        { icon: "Ξ", text: `${price(c.volumeEth, ETH)} traded`, kind: "ice" },
        { icon: "🏦", text: `fees ${fmtSend(c.feesSend, 0)} + ${price(c.feesEth, ETH)}` },
        { icon: "🧺", text: `${fmtSend(c.rewardsToSellers, 0)} of relic rewards paid to sellers` },
        { icon: "🙋", text: `${mine.length} of yours listed` },
      ]),
    );
  });
  const showOrder = async (id) => {
    const o = await view("PositionMarketViewFacet", "positionMarketOrder", [id]);
    const status = ["—", "🟢 open", "✅ sold", "↩️ taken back"][Number(o.status)];
    clear(found, tile({ icon: "📜", title: `Order #${o.id}: ${status}`, sub: `relic #${o.positionId} · ${price(o.price, o.currency)} · by ${whoIs(o.seller)}${Number(o.status) === 2 ? ` → ${whoIs(o.buyer)}` : ""}`, rarity: Number(o.status) === 1 ? "rare" : "common" }));
    return true;
  };
  return station({
    icon: "🔎",
    title: "The appraiser",
    desc: "The exchange's totals, and any order it ever took, open or closed, by its number or by the relic it holds.",
    children: [board, h("div.row", h("label.field", "Order #", orderNo), h("label.field", "Relic #", relicNo)), found],
    actions: [
      verb("Read the order", "positionMarketOrder(orderId): any order, with its relic read live", () => showOrder(BigInt(orderNo.value || 0)), { icon: "📜", kind: "ghost", fn: "PositionMarketViewFacet.positionMarketOrder", done: "Order read", sound: "magic" }),
      verb("Find by relic", "positionMarketOrderOfPosition(positionId): the open order escrowing a relic (0 if none)", async () => {
        const id = await view("PositionMarketViewFacet", "positionMarketOrderOfPosition", [BigInt(relicNo.value || 0)]);
        if (!id) return clear(found, h("p.dim", `Relic #${relicNo.value} is not in the hall.`)), true;
        return showOrder(id);
      }, { icon: "🔒", kind: "ghost", fn: "PositionMarketViewFacet.positionMarketOrderOfPosition", done: "Looked up", sound: "magic" }),
    ],
  });
}

// --- the owner's desk ----------------------------------------------------------------------------------
function desk() {
  const fee = h("input", { type: "number", min: 0, max: 2.5, step: 0.05, value: "1", "aria-label": "Sale fee in percent", "data-tip": "The sale fee for new listings, in percent (at most 2.5)" });
  const info = live(async () => {
    const c = await view("PositionMarketViewFacet", "positionMarketConfig");
    const strays = await tryView("LedgerFacet", "balanceOf", [c.escrow, SEND], 0n);
    return h("small.mute", { "data-tip": "positionMarketConfig" }, `Escrow ${String(c.escrow).slice(0, 10)}… holds only listed relics; ${fmtSend(strays, 0)} of stray SEND sits there now. Fees go to the treasury ${whoIs(c.treasury)}. Highest price: ${compact(c.maxPrice)}.`);
  });
  return station({
    icon: "⚖️",
    title: "The exchange's levers",
    desc: "The owner sets the fee new listings pay (standing ones keep theirs, or a lower one) and returns anything that landed in the escrow outside an order. A listed relic can never be swept.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("label.field", "Fee (%)", fee), presets(fee, [["0%", "0"], ["0.5%", "0.5"], ["1%", "1"], ["2.5%", "2.5"]])],
    actions: [
      verb("Set the fee", "positionMarketSetFee(bps): the fee new listings pay, at most 2.5%. Only the diamond's owner may.", () => sendAs("PositionMarketFacet", "positionMarketSetFee", [BigInt(Math.round(Number(fee.value) * 100))], { label: "Sets the relic sale fee" }), { icon: "🎟️", kind: "ghost", fn: "PositionMarketFacet.positionMarketSetFee", xp: 10, done: "Fee set" }),
      verb("Drop 1,000 SEND in the escrow", "A plain ledger transfer (LedgerFacet.transfer) of 1,000 SEND into the exchange's escrow: no order counts it, so the sweep beside this can return it", async () => {
        const c = await view("PositionMarketViewFacet", "positionMarketConfig");
        await ensureSend(1_000n * E18);
        return sendAs("LedgerFacet", "transfer", [c.escrow, SEND, 1_000n * E18], { label: "Drops SEND into the relic escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "positionMarketSweepStranded(id, to): returns SEND that reached the escrow outside an order to you (a relic that came in without an order would come back the same way). Only the diamond's owner may.", () => sendAs("PositionMarketFacet", "positionMarketSweepStranded", [SEND, me()], { label: "Sweeps the relic escrow" }), { icon: "🧹", kind: "ghost", fn: "PositionMarketFacet.positionMarketSweepStranded", xp: 10, sound: "coins", done: "Strays swept home" }),
    ],
  });
}
