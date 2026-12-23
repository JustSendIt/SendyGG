// The Hero Exchange: Paper Hands' auction house. Heroes change hands here,
// with the gear they wear, for SEND or ETH; 5% of every sale goes to the treasury.
//   The trading floor   every listing as a hero card: buy one, or delist yours (exchangeBuyHero, exchangeDelistHero)
//   Your stall          list one of your idle heroes at your price (exchangeListHero)
//   The traders         the cast list heroes of their own, and buy yours
//   The market board    the exchange's numbers and its escrow
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { C, NET, TOKEN, ethAmount, ethBalance, formatUnits, nameAddress, nameOf, parseUnits, timeTravel } from "../../chain.js";
import { CAST, castOf, me, walletSend } from "../../game.js";
import { ensureSend } from "../../screens/farms/common.js";
import { clear, h } from "../../ui.js";
import { bal, eventOf, fmtCur, fmtEth, fmtSend, live, refuse, sym } from "../../screens/kit.js";
import { burst, flyTo, floatText, pulse, reveal } from "../../engine/juice.js";
import { SFX } from "../../sfx.js";
import { countdown, grid, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { SLOTS, agoText, castCanPay, castFund, castSpare, chainNow, castTx, classOf, gearEmoji, heroById, heroesOf, n, setActive, statusOf, tx, v } from "../../screens/kingdom/common.js";
import { sameText as same, sleep } from "../../helpers.js";

const isEth = (cur) => BigInt(cur) === TOKEN.ETH;
const price = (wei, cur) => (isEth(cur) ? fmtEth(wei, 4) : fmtSend(wei, 0));
/** A hero card's rarity from its level. */
const rarityOf = (hero) => (hero.level >= 8 ? "legendary" : hero.level >= 5 ? "epic" : hero.level >= 3 ? "rare" : "common");
// Who buys your listings, and who lists heroes of their own, with their asking prices.
const BUYERS = [3, 4, 6];
const TRADERS = [
  { i: 3, cur: TOKEN.SEND, price: 300_000n * 10n ** 18n, line: "Fine, fine, take it before I change my mind!" },
  { i: 6, cur: TOKEN.SEND, price: 750_000n * 10n ** 18n, line: "A battle-tested hero, priced for a champion." },
  { i: 4, cur: TOKEN.ETH, eth: 0.048, line: "I never sell. Except today. In ETH." }, // 3× the mint price, in game ETH (a thousandth on the testnet)
  { i: 2, cur: TOKEN.SEND, price: 5_000_000n * 10n ** 18n, line: "Rare hero, very rare, trust me. Five million. No refunds." },
];

/** Every listing with its hero and quote. */
async function floor() {
  const all = [...(await v("ExchangeFacet", "exchangeListings"))];
  return Promise.all(
    all.map(async (l) => {
      const [hero, q] = await Promise.all([heroById(l.heroId), v("ExchangeFacet", "exchangeQuoteHero", [l.id])]);
      return { l, hero, q, mine: same(l.seller, me()) };
    }),
  );
}

/** A buy sent by character i (or the player, i = null): SEND from the ledger, ETH from the ledger or sent with the call. */
async function buyAs(i, l) {
  const from = i == null ? me() : C.accounts[i];
  let value = 0n;
  if (isEth(l.currency)) {
    if (i != null) castCanPay(i, l.price, "that listing");
    if ((await bal(TOKEN.ETH, from)) < l.price) value = l.price;
  } else if (i != null) await castFund(i, l.price);
  else await ensureSend(l.price); // a short vault is topped up from your wallet first
  return i == null ? tx("ExchangeFacet", "exchangeBuyHero", [l.id], { value, label: `Buys hero #${l.heroId}` }) : castTx(i, "ExchangeFacet", "exchangeBuyHero", [l.id], { value, label: `buys hero #${l.heroId}` });
}

/** Character i lists an idle hero they can spare (minting one first on the practice chain; on the testnet they keep their last). */
async function traderLists(t) {
  const x = await castSpare(t.i);
  const p = t.price ?? ethAmount(t.eth);
  return castTx(t.i, "ExchangeFacet", "exchangeListHero", [BigInt(x.id), t.cur, p], { label: `lists ${x.name}` });
}
/** Whether character i has a hero to put on the floor (always on the practice chain, where they mint one). */
async function canTrade(i) {
  if (!NET.testnet) return true;
  const mine = await heroesOf(C.accounts[i]);
  return mine.length >= 2 && mine.some((x) => n(x.status) === 0);
}

const views = { floor: null, stall: null, call: null, list: null, next: null };
let hostSay = null;

/** Makes a verb the lead (big, bright, the story's target) or a plain one. */
function lead(btn, on, step) {
  if (!btn) return;
  btn.classList.toggle("verb-big", on);
  btn.classList.toggle("btn-gold", on);
  btn.classList.toggle("btn-ghost", !on);
  if (on && step) btn.dataset.step = step;
  else delete btn.dataset.step;
}
/** A big "do this first" button that walks somewhere (no transaction); set(null) hides it. */
function nextStep(step) {
  let go = null;
  const icon = h("span.verb-icon", { "aria-hidden": "true" });
  const label = h("span.verb-label");
  const b = h("button.btn.verb.btn-gold.verb-big", { type: "button", hidden: true, "data-tip": "What to do first", onclick: () => (SFX.play("select"), go?.()) }, icon, label);
  b.set = (o) => {
    b.hidden = !o;
    if (!o) return void delete b.dataset.step;
    go = o.go;
    icon.textContent = o.icon ?? "➡️";
    label.textContent = o.label;
    b.dataset.tip = o.tip;
    if (step) b.dataset.step = step;
    b.dataset.first = ""; // (as the page's main action, it is what to do first: engine/front.js)
  };
  return b;
}
/** Where a busy hero is, so the Exchange can send the player there. */
const BUSY_AT = { 1: ["train", "the Training Grounds"], 2: ["quest", "the Adventurers' Gate"], 3: ["train", "the Training Grounds"], 4: ["arena", "the Colosseum"], 5: ["quest", "the Adventurers' Gate"] };
/**
 * One glowing station and one lead verb, from what the chain says: an empty
 * floor glows with "Call the traders"; an idle hero of yours makes the stall
 * glow with "List"; otherwise the floor glows with the heroes you can buy.
 */
const state = { empty: false, idle: false, ready: false, traders: true };
function applyLeads() {
  if (!state.ready) return;
  // an empty floor glows only when the traders can stock it (on the testnet they keep their last hero)
  const floorLead = state.empty ? state.traders : !state.idle;
  views.floor?.closest(".station")?.classList.toggle("station-glow", floorLead);
  views.stall?.closest(".station")?.classList.toggle("station-glow", !floorLead);
  if (views.call) views.call.hidden = !(state.empty && state.traders);
  lead(views.call, state.empty && state.traders, state.idle ? null : "k-market");
  lead(views.list, state.idle, "k-market");
  if (views.list) views.list.hidden = !state.idle;
}

export default {
  hostWho: 3,
  host: async (ctx) => {
    hostSay = (text) => ctx.host(3, text);
    const count = await v("ExchangeFacet", "exchangeCount").catch(() => 0n);
    return count ? `Psst. ${count} hero${count === 1n ? "" : "es"} on the floor today. Buy low, sell… well, I always sell too early.` : "The floor's quiet. Too quiet. Somebody list something before I panic-sell my own boots.";
  },
  intro: [
    { who: 3, text: "Paper Hands. I run the Exchange. Heroes are bought and sold here for SEND or ETH, gear and all." },
    { who: 3, text: "List a hero and it waits in the exchange's escrow until someone buys it or you take it back. A sale pays you the price less 5% for the treasury." },
    { act: "point", text: "One rule from the Kingdom: a hero that changes hands settles in for a day before it earns pot SEND again. No flipping heroes for quest money." },
  ],

  /** The badge: nothing here waits to be collected (a sale pays at once), so the Exchange never lights it. */
  async ready() {
    return null;
  },

  play(root, ctx) {
    useCss("css/play/exchange.css");
    state.ready = false;
    const g = grid(tradingFloor(ctx), stall(ctx), traders(), board());
    g.classList.add("pl-exchange-grid");
    root.append(g);
  },
};

// --- the trading floor: the main thing to do here ---------------------------------------------------------
function tradingFloor(ctx) {
  const body = (views.floor = live(async () => {
    const [list, mySend, myEth, walletEth, wallet$, myHeroes, traders] = await Promise.all([floor().then((x) => x.reverse()), bal(TOKEN.SEND), bal(TOKEN.ETH), ethBalance(me()).catch(() => 0n), walletSend(me()).catch(() => 0n), heroesOf(me()), Promise.all(TRADERS.slice(0, 2).map((t) => canTrade(t.i))).then((x) => x.some(Boolean))]);
    state.empty = !list.length;
    state.traders = traders;
    state.idle = myHeroes.some((x) => n(x.status) === 0);
    state.ready = true;
    applyLeads();
    if (!list.length) return h("div.pl-exchange-empty", say(3, traders ? "Nothing on the floor. Call the traders and they'll put heroes up, or list one of yours at your stall." : "Nothing on the floor, and the cast keep their one hero each on the testnet. List one of yours at your stall: we'll buy it with SEND."));
    // can you pay for it right now? SEND from the vault (topped up from your wallet, less the token's 1% fee); ETH from the vault or sent from your wallet
    const canPay = (q) => (isEth(q.currency) ? myEth >= q.price || walletEth > q.price : mySend + (wallet$ * 99n) / 100n >= q.price);
    const firstBuy = list.find((x) => !x.mine && canPay(x.q));
    return h(
      "div.pl-exchange-cards",
      list.map(({ l, hero, q, mine }) => {
        const afford = canPay(q);
        const cls = classOf(hero);
        const worn = hero.gear.filter(Boolean).length;
        const seller = castOf(l.seller);
        return h(
          `article.pl-exchange-card.rarity-${rarityOf(hero)}${mine ? ".is-mine" : ""}`,
          { "data-listing": String(l.id) },
          h(
            "div.pl-exchange-top",
            h("span.pl-exchange-face", { "aria-hidden": "true" }, cls.emoji),
            h("div.pl-exchange-who", h("b.pl-exchange-name", hero.name), h("small", `Lv ${hero.level} ${cls.name} · #${hero.id}`)),
            h(`span.pl-exchange-price${isEth(q.currency) ? ".is-eth" : ""}`, { "data-tip": `exchangeQuoteHero: ${price(q.toSeller, q.currency)} to the seller, ${price(q.fee, q.currency)} fee to the treasury` }, price(q.price, q.currency)),
          ),
          h("div.pl-exchange-stats", [["💪", hero.strength, "Strength"], ["✨", hero.magic, "Magic"], ["🏃", hero.agility, "Agility"], ["🛡️", hero.defense, "Defense"], ["❤️", hero.health, "Max health"]].map(([e, val, k]) => h("span", { "data-tip": k }, `${e} ${val}`))),
          h("div.pl-exchange-gear", { "data-tip": worn ? `Wears ${worn} piece${worn === 1 ? "" : "s"}: they go with the hero` : "Wears nothing" }, SLOTS.map((s, i) => h(`span${hero.gear[i] ? ".on" : ""}`, { "aria-hidden": "true" }, hero.gear[i] ? gearEmoji(i) : s.e))),
          h("small.dim", `Listed by ${mine ? "you" : seller >= 0 ? `${CAST[seller].emoji} ${CAST[seller].name()}` : nameOf(l.seller)} · ${agoText(l.listedAt)}`),
          mine
            ? h(
                "div.stack",
                h(
                  "div.pl-exchange-offers",
                  h("span.kicker", "Offer it to"),
                  BUYERS.filter((i) => C.accounts[i] && !same(C.accounts[i], me())).map((i) =>
                    verb(`${CAST[i].name()}`, `${CAST[i].name()} buys your listing with their own ${sym(l.currency)} (exchangeBuyHero, sent by them)`, () => buyAs(i, l).then((r) => ({ r, i, hero, q })), {
                      icon: CAST[i].emoji, kind: "ghost", fn: "ExchangeFacet.exchangeBuyHero", xp: 25, sound: "cashout", done: `${CAST[i].name()} bought ${hero.name}`,
                      after: async ({ i: b, q: qq }, btn) => {
                        const hud = document.querySelector(isEth(qq.currency) ? "#hud-eth" : "#hud-send");
                        burst(btn, { kind: "coins", count: 26 });
                        if (hud) await flyTo(btn, hud, { icon: isEth(qq.currency) ? "Ξ" : "🪙", count: 10 });
                        floatText(hud ?? btn, `+${price(qq.toSeller, qq.currency)}`, { kind: "gain", big: true });
                        hostSay?.(`${CAST[b].name()} took ${hero.name} for ${price(qq.price, qq.currency)}. You got ${price(qq.toSeller, qq.currency)}; the treasury got its 5%.`);
                      },
                    }),
                  ),
                ),
                verb("Delist", "exchangeDelistHero(listingId): takes your hero back from escrow. Like any hero that changes hands, it settles in for a day before it earns pot SEND.", () => tx("ExchangeFacet", "exchangeDelistHero", [l.id], { label: `Delists ${hero.name}` }), {
                  icon: "↩️", kind: "ghost", fn: "ExchangeFacet.exchangeDelistHero", xp: 10, sound: "close", done: `${hero.name} is back with you`,
                }),
              )
            : verb(`Buy ${hero.name}`, `exchangeBuyHero(listingId): pays ${price(q.price, q.currency)}${isEth(q.currency) ? " (from your vault ETH, or sent with the call)" : " from your vault (topped up from your wallet first if it is short)"}; ${hero.name} and its gear become yours`, async () => {
                const fresh = await v("ExchangeFacet", "exchangeListing", [l.id]);
                const r = await buyAs(null, fresh);
                return { r, hero, q, e: eventOf(r, "ExchangeHeroSold") };
              }, {
                icon: "🤝", kind: afford ? "gold" : "ghost", sub: afford ? null : `You have ${isEth(q.currency) ? price(myEth > walletEth ? myEth : walletEth, q.currency) : price(mySend + wallet$, q.currency)}${isEth(q.currency) ? "" : NET.testnet ? ": the wallet sheet's faucet drips more" : " in your vault and wallet"}`, step: !state.idle && firstBuy?.l.id === l.id ? "k-market" : null, fn: "ExchangeFacet.exchangeBuyHero", xp: 40, sound: "cashout", done: `${hero.name} is yours`,
                after: async ({ hero: hh, q: qq }, btn) => {
                  const hud = document.querySelector(isEth(qq.currency) ? "#hud-eth" : "#hud-send");
                  floatText(hud ?? btn, `−${price(qq.price, qq.currency)}`, { kind: "loss" });
                  if (hud) await flyTo(hud, btn, { icon: isEth(qq.currency) ? "Ξ" : "🪙", count: 10 });
                  burst(btn, { kind: "coins", count: 30 });
                  await reveal({ title: hh.name, subtitle: `Lv ${hh.level} ${classOf(hh).name} joins your party`, icon: classOf(hh).emoji, rarity: rarityOf(hh), note: "It settles in for a day before it earns pot SEND" });
                  setActive(hh.id);
                  hostSay?.(`${hh.name} is yours, with every piece of gear it wore. Pleasure doing business.`);
                },
              }),
        );
      }),
    );
  }));
  const call = (views.call = verb("Call the traders", NET.testnet ? "Paper Hands and Merlina each list an idle hero they can spare (exchangeListHero, sent by them)" : "Paper Hands and Merlina each list an idle hero of theirs (exchangeListHero, sent by them), minting one first if they have none", async () => {
    let listed = 0;
    for (const t of TRADERS.slice(0, 2)) if (t.i !== castOf(me()) && (await canTrade(t.i))) (await traderLists(t), listed++);
    if (!listed) throw refuse("Neither trader has a hero to spare right now");
    return true;
  }, { icon: "🧺", big: true, kind: "gold", fn: "ExchangeFacet.exchangeListHero", xp: 10, sound: "coin", done: "The traders set up their stalls", after: () => hostSay?.("Look, stock! Merlina and I just put heroes on the floor. Buy, or list one of yours next to them.") }));
  call.hidden = true;
  return station({
    icon: "🏛️",
    title: "The trading floor",
    desc: "Every hero for sale, with its stats and the gear it wears. Buy one with SEND or ETH, or offer your own listing to a buyer.",
    wide: true,
    children: [body],
    actions: [call],
  });
}

// --- your stall: list a hero ------------------------------------------------------------------------------
function stall(ctx) {
  let cur = TOKEN.SEND;
  let pickId = 0;
  const amount = h("input", { type: "number", min: 0, step: "any", value: "500000", "aria-label": "Asking price", "data-tip": "What a buyer pays, in whole SEND or ETH" });
  const curRow = h("div.row");
  const presetRow = h("div.presets");
  const split = h("p.pl-exchange-split", { "aria-live": "polite" });
  const mint = { p: 0n };
  v("HeroViewFacet", "heroConfig").then((c) => ((mint.p = c.mintPrice), drawPresets())).catch(() => {});
  const wei = () => {
    try {
      const w = parseUnits(String(amount.value || "0").trim(), 18);
      if (w <= 0n) throw new Error();
      return w;
    } catch {
      throw refuse("Asking price: an amount above 0");
    }
  };
  const drawSplit = () => {
    try {
      const w = wei();
      const fee = (w * 5n) / 100n;
      clear(split, `A buyer pays ${price(w, cur)}: you get ${price(w - fee, cur)}, the treasury ${price(fee, cur)} (5%).`);
    } catch {
      clear(split);
    }
  };
  amount.addEventListener("input", drawSplit);
  const setAmt = (x) => ((amount.value = x), drawSplit(), SFX.play("tap"));
  const ethPresets = () => (NET.testnet ? [0.25, 0.5, 1, 16].map((x) => [fmtEth(ethAmount(x), 6), formatUnits(ethAmount(x), 18)]) : [1n, 2n, 3n, 5n].map((k) => [`${k}× mint`, fmtEth(mint.p * k, 6).replace(" ETH", "").replace(/,/g, "")]));
  const ethDefault = () => (NET.testnet ? formatUnits(ethAmount(1), 18) : fmtEth(mint.p * 3n, 6).replace(" ETH", "").replace(/,/g, ""));
  const drawPresets = () => {
    const list = isEth(cur)
      ? ethPresets()
      : [["250k", "250000"], ["500k", "500000"], ["1M", "1000000"], ["2.5M", "2500000"]];
    clear(presetRow, list.map(([label, val]) => h("button.chip.btnlike", { type: "button", "data-tip": `Ask ${val} ${sym(cur)}`, onclick: () => setAmt(val) }, label)));
  };
  const drawCur = () =>
    clear(
      curRow,
      [TOKEN.SEND, TOKEN.ETH].map((c) =>
        h("button.chip.btnlike", { type: "button", "aria-pressed": String(c === cur), "data-tip": `Price it in ${sym(c)}`, onclick: () => {
          cur = c;
          amount.value = isEth(c) ? ethDefault() : "500000";
          drawCur();
          drawPresets();
          drawSplit();
          SFX.play("select");
        } }, c === TOKEN.SEND ? "🪙 SEND" : "Ξ ETH"),
      ),
    );
  drawCur();
  drawPresets();
  drawSplit();

  const heroes = (views.stall = live(async () => {
    const [mine, myListings, now] = await Promise.all([heroesOf(me()), v("ExchangeFacet", "exchangeListingsOf", [me()]), chainNow()]);
    // a hero that changed hands earns no pot SEND for a day (heroSettledAt): show it settling in, on the chain's clock
    const settles = await Promise.all(mine.map((x) => v("HeroViewFacet", "heroSettledAt", [BigInt(x.id)]).catch(() => 0n)));
    const idle = mine.filter((x) => n(x.status) === 0);
    state.idle = idle.length > 0;
    applyLeads();
    const busy = mine[0];
    const at = busy ? BUSY_AT[n(busy.status)] : null;
    views.next?.set(
      idle.length
        ? null
        : !mine.length
          ? { icon: "🦸", label: "Mint a hero at the Hero Hall →", tip: "You need a hero to sell: mint one at the Hero Hall, or buy one on the floor", go: () => ctx.go("hero") }
          : at
            ? { icon: statusOf(busy.status).e, label: `${busy.name} is ${statusOf(busy.status).t.toLowerCase()}: go to ${at[1]} →`, tip: "Only an idle hero can be listed", go: () => ctx.go(at[0]) }
            : null,
    );
    if (!idle.some((x) => x.id === pickId)) pickId = idle[0]?.id ?? 0;
    const picked = idle.find((x) => x.id === pickId);
    const listing = picked ? await v("ExchangeFacet", "exchangeListingOfHero", [BigInt(picked.id)]) : null;
    return h(
      "div.stack",
      mine.length
        ? h(
            "div.pl-exchange-mine",
            mine.map((x, k) => {
              const ok = n(x.status) === 0;
              const settling = Number(settles[k]) > now;
              return h(
                `button.pl-exchange-pick.rarity-${rarityOf(x)}`,
                { type: "button", "aria-pressed": String(x.id === pickId), disabled: !ok || null, title: ok ? null : `${x.name} is ${statusOf(x.status).t.toLowerCase()}: only an idle hero can be listed`, "data-tip": ok ? `Put ${x.name} on your stall` : `${x.name} is ${statusOf(x.status).t.toLowerCase()}: only an idle hero can be listed`, onclick: () => ((pickId = x.id), SFX.play("select"), heroes.redraw()) },
                h("span", { "aria-hidden": "true" }, classOf(x).emoji),
                h("b", x.name),
                h("small", ok ? `Lv ${x.level}` : statusOf(x.status).t),
                settling ? countdown(Number(settles[k]), { prefix: "🧳", ready: "✓ settled", tip: `${x.name} changed hands recently: it earns no pot SEND from quests, monsters or the arena until it settles in (heroSettledAt). It can still be listed.`, onReady: () => SFX.play("success") }) : null,
              );
            }),
          )
        : h("p.dim", "You have no hero to sell. Mint one at the Hero Hall, or buy one on the floor."),
      listing && n(listing.id) ? h("p.dim", `${picked.name} is already listing #${listing.id}.`) : null,
      settles.some((t) => Number(t) > now)
        ? h(
            "div.row",
            h("span.dim", "🧳 A hero that just changed hands settles in for a day before it earns pot SEND."),
            verb("Wait a day", "Time machine: moves your private chain's clock forward 1 day (one empty block), so traded heroes settle in", () => timeTravel(86400), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
          )
        : null,
      myListings.length ? h("p.dim", { "data-tip": "exchangeListingsOf(you)" }, `You have ${myListings.length} on the floor: ${[...myListings].map((x) => `#${x.id} at ${price(x.price, x.currency)}`).join(", ")}.`) : null,
    );
  }));
  const list = verb(
    "List on the floor",
    "exchangeListHero(heroId, currency, price): your idle hero (and its gear) moves into the exchange's escrow until someone buys it or you delist it",
    async () => {
      const hero = (await heroesOf(me())).find((x) => x.id === pickId);
      if (!hero) throw refuse("Pick an idle hero of yours first");
      const p = wei();
      const r = await tx("ExchangeFacet", "exchangeListHero", [BigInt(hero.id), cur, p], { label: `Lists ${hero.name}` });
      return { r, hero, p, c: cur };
    },
    {
      icon: "🏷️", big: true, kind: "gold", fn: "ExchangeFacet.exchangeListHero", xp: 25, sound: "coin", done: "Listed",
      after: async ({ hero, p, c }, b) => {
        await sleep(300);
        const card = document.querySelector(".pl-exchange-card.is-mine");
        if (card) {
          await flyTo(b, card, { icon: classOf(hero).emoji, count: 1, ms: 700 });
          pulse(card, 1.06);
          card.scrollIntoView?.({ block: "nearest" });
        }
        hostSay?.(`${hero.name} is on the floor at ${price(p, c)}. Want me to find you a buyer? Try the "Offer it to" buttons.`);
      },
    },
  );
  views.list = list;
  views.next = nextStep(null);
  return station({
    icon: "🏷️",
    title: "Your stall",
    desc: "Pick an idle hero, choose SEND or ETH, set your price, and list. The gear it wears goes with it.",
    children: [heroes, curRow, h("label.field", "Asking price", amount), presetRow, split],
    actions: [list, views.next],
  });
}

// --- the traders: the cast list heroes of their own ---------------------------------------------------------
function traders() {
  const chatter = h("div", say(3, "Want stock? I'll round up the usual suspects."));
  return station({
    icon: "🧺",
    title: "The traders",
    desc: "Ask one of the cast to put a hero up for sale. Each sets their own price, and mints a hero first if they have none to sell.",
    children: [
      chatter,
      h(
        "div.pl-exchange-traders",
        TRADERS.filter((t) => C.accounts[t.i] && !same(C.accounts[t.i], me())).map((t) =>
          verb(
            `${CAST[t.i].name()} lists`,
            `${CAST[t.i].name()} calls exchangeListHero with an idle hero of theirs${NET.testnet ? " they can spare (on the testnet the cast keep their last hero)" : ""}, priced in ${sym(t.cur)}${t.i === 2 ? ". Rugger's prices are… ambitious." : ""}`,
            async () => ({ r: await traderLists(t), t }),
            {
              icon: CAST[t.i].emoji, kind: "ghost", fn: "ExchangeFacet.exchangeListHero", xp: 10, sound: "coin", done: `${CAST[t.i].name()} listed a hero`, sub: t.price ? fmtSend(t.price, 0) : fmtEth(ethAmount(t.eth), 6),
              after: ({ t: tt }) => clear(chatter, say(tt.i, tt.line)),
            },
          ),
        ),
      ),
    ],
  });
}

// --- the market board: the numbers --------------------------------------------------------------------------
function board() {
  const body = live(async () => {
    const [[made, sales, ethVol, sendVol], count, esc, all] = await Promise.all([v("ExchangeFacet", "exchangeMarketStats"), v("ExchangeFacet", "exchangeCount"), v("ExchangeFacet", "exchangeEscrow"), v("ExchangeFacet", "exchangeListings")]);
    nameAddress(esc, "🏛️ the exchange's escrow");
    const listings = await Promise.all(Array.from({ length: Math.min(n(count), 5) }, (_, i) => v("ExchangeFacet", "exchangeAt", [BigInt(i)])));
    const named = await Promise.all(listings.map((l) => heroById(l.heroId).catch(() => null)));
    const cheapest = (c) => [...all].filter((l) => BigInt(l.currency) === c).reduce((m, l) => (m === null || l.price < m ? l.price : m), null);
    const cs = cheapest(TOKEN.SEND);
    const ce = cheapest(TOKEN.ETH);
    return h(
      "div.stack",
      h(
        "div.pl-exchange-stats-grid",
        stat({ label: "On the floor", value: String(count), icon: "🏛️", tip: "exchangeCount: listings live right now" }),
        stat({ label: "Sales", value: String(sales), icon: "🤝", kind: sales ? "green" : "", tip: `exchangeMarketStats: ${made} listings made in all` }),
        stat({ label: "SEND volume", value: fmtSend(sendVol, 0).replace(" SEND", ""), unit: "SEND", icon: "🪙", kind: "gold", tip: "exchangeMarketStats: SEND paid for heroes, all time" }),
        stat({ label: "ETH volume", value: fmtEth(ethVol, 4).replace(" ETH", ""), unit: "ETH", icon: "Ξ", kind: "ice", tip: "exchangeMarketStats: ETH paid for heroes, all time" }),
      ),
      cs !== null || ce !== null ? h("p.dim", `Cheapest: ${[cs !== null ? fmtSend(cs, 0) : null, ce !== null ? fmtEth(ce, 4) : null].filter(Boolean).join(" · ")}`) : null,
      listings.length ? h("div.pl-exchange-tape", listings.map((l, i) => h("span.chip", { "data-tip": `Listing #${l.id}, hero #${l.heroId} (exchangeAt)` }, `#${l.id} · ${named[i] ? `${classOf(named[i]).emoji} ${named[i].name}` : `hero #${l.heroId}`} · ${fmtCur(l.price, l.currency, isEth(l.currency) ? 4 : 0)}`))) : null,
      h("small.mute", { "data-tip": "exchangeEscrow: where listed heroes wait" }, `Listed heroes wait in the exchange's escrow, ${nameOf(esc)}.`),
    );
  });
  return station({ icon: "📈", title: "The market board", desc: "The exchange's own numbers: what's live, what's sold, and the volume in each currency.", children: [body] });
}

