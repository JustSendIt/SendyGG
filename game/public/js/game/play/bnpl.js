// The Layaway Shop: a seller hangs an NFT on the rack with layaway terms (price,
// down payment, installments, how long the plan runs), in SEND or ETH. A buyer
// puts the down payment on it and the NFT waits in the shop's escrow while they
// pay the installments; the last one hands it over. Three days late on one and
// anyone may forfeit the plan: the seller gets the NFT back and keeps what was
// paid. Paper Hands minds the counter.
//   The shop counter      layaway tickets on the rack; put one on layaway
//   Layaway tickets       every plan with its progress bar, pay / pay off / give up / forfeit
//   The consignment desk  hang your own NFT on layaway; the cast buys it
//   Owner's desk          the sale fee, the smallest down payment, strays
import { C, KIND, NET, TOKEN, call, kindOf, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtCur, live, pct, refuse, sym } from "../../screens/kit.js";
import { ensureSend, ethShortfall, isMe, jsonImage, nftName, nftsOf, now, who } from "../../screens/farms/common.js";
import { castMint, freeName } from "../../screens/kingdom/common.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, meter, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";

const PAPER = 3;
const RUGGER = 2;
const DAVE = 4;
const FARMER = 5;
const PEPE = 7;
const DAY = 86400;
const E18 = 10n ** 18n;
const STATUS = ["", "On layaway", "Paid off", "Forfeited", "Given up"];
const st = { tag: null, pick: null, cur: null, down: 2500n, count: 3n, days: null, chat: null, consignEl: null };
/** Whether `addr` is someone the game can sign for: the player, or a cast member (on the testnet other players are their own wallets). */
const canSignFor = (addr) => isMe(addr) || C.accounts.slice(1).some((a) => a.toLowerCase() === String(addr).toLowerCase());
/** Plan lengths a seller may pick: on the testnet, which runs on real time, the shortest (an installment a day) comes first. */
const PLAN_DAYS = () => (NET.testnet ? [st.count, st.days, 12n, 30n] : [12n, 30n, 90n]);
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const nameOfAddr = (a) => {
  const i = C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
  return CAST[i] ? CAST[i].name() : who(a);
};
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-bnpl-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const amountOf = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** A token's card image, read with a plain call so it never ticks another building's Codex. */
function tokenImg(id, alt = "NFT card") {
  const img = h("img.pl-bnpl-img", { alt, loading: "lazy", decoding: "async" });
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

/** What `addr` can hang on layaway: bare idle heroes and drops, plus unequipped gear (a plain call). */
async function bagOf(addr) {
  const out = await nftsOf(addr, null, { forPools: true });
  try {
    for (const g of await call(G.diamond, "EquipFacet", "equipGearOf", [addr], me())) out.push(BigInt(g.ledgerId));
  } catch {}
  return out;
}

/** Moves `amount` of a plan's currency into `addr`'s ledger before it pays: the ETH to attach, after topping up SEND. */
async function fund(currency, amount, addr) {
  if (BigInt(currency) === TOKEN.SEND) {
    await ensureSend(amount, addr);
    return 0n;
  }
  return ethShortfall(amount, addr);
}

/** Open listings, newest first (at most 8); `others` leaves out the player's own. */
async function openListings({ others = false } = {}) {
  const [n, t] = await Promise.all([view("BnplViewFacet", "bnplListingCount"), now()]);
  const out = [];
  for (let id = n; id >= 1n && out.length < 8; id--) {
    const l = await view("BnplViewFacet", "bnplListing", [id]);
    if (l.active && Number(l.expiry) >= t && !(others && isMe(l.seller))) out.push(l);
  }
  return out;
}

/** A cast member puts one of their NFTs on the rack (minting a hero first if they have nothing to sell). */
async function castList(i, currency) {
  const from = C.accounts[i];
  let bag = await bagOf(from);
  if (!bag.length) {
    await castMint(i);
    bag = await bagOf(from);
  }
  if (!bag.length) throw refuse(`${CAST[i].name()} has nothing to sell.`);
  // on the testnet the cast price in SEND (its smallest ETH price, 0.05 ETH, is out of a faucet player's reach) and plan an installment a day
  if (NET.testnet) currency = TOKEN.SEND;
  const eth = BigInt(currency) === TOKEN.ETH;
  const price = eth ? E18 / 5n : (NET.testnet ? 1_000_000n : 2_000_000n) * E18;
  const down = eth ? price / 4n : price / 5n;
  const n = eth ? 3n : 4n;
  const days = NET.testnet ? Number(n) : eth ? 30 : 28;
  return sendAs("BnplFacet", "bnplList", [bag[bag.length - 1], currency, price, down, n, BigInt(days * DAY), BigInt((await now()) + 7 * DAY)], { from, label: `${nm(i)} hangs an NFT on layaway` });
}

/**
 * A hero for the player. On the testnet the player mints from their own wallet
 * at the Hero Hall's price (castMint is the cast's: there it calls their free
 * drop and keeps them to pocket money); on the practice chain it is castMint as before.
 */
async function mintMine(base) {
  if (!NET.testnet) return (await castMint(P.player ?? 0)).r;
  const [name, cfg] = await Promise.all([freeName(base), view("HeroViewFacet", "heroConfig")]);
  return sendAs("HeroFacet", "heroMint", [name, true, 0n, me()], { value: cfg.mintPrice, label: `Mint ${name}` });
}

export default {
  hostWho: PAPER,
  host: () => "Can't pay it all at once? Me neither. Put a little down, pay the rest on a schedule, and it's yours. Miss a payment by three days and it goes back on the shelf. Sellers keep what you paid, so... don't miss.",
  intro: [
    { who: PAPER, text: "Welcome to the Layaway Shop. Sellers hang an NFT on the rack with their terms: the price, the down payment, how many installments, and how long the plan runs. In SEND or ETH." },
    { who: PAPER, text: "Put the down payment on a ticket and the NFT goes behind my counter with your name on it. Every payment goes straight to the seller; the last one hands you the NFT." },
    { who: PAPER, text: "Three days late on an installment and anyone may forfeit your plan: the seller gets the NFT back and keeps everything paid. You can also walk away yourself, on the same terms." },
  ],

  async ready() {
    const [mine, sales, t] = await Promise.all([view("BnplViewFacet", "bnplPlansOf", [me()]), view("BnplViewFacet", "bnplSalesOf", [me()]), now()]);
    for (const id of [...mine].slice(-6)) {
      const s = await view("BnplViewFacet", "bnplSchedule", [id]);
      if (BigInt(s.nextDueAt) && Number(s.nextDueAt) - t < DAY) return { count: 1, text: `Layaway ticket #${id}: an installment is ${Number(s.nextDueAt) > t ? "due within a day" : "overdue"}` };
    }
    for (const id of [...sales].slice(-6)) {
      if ((await view("BnplViewFacet", "bnplSchedule", [id])).forfeitable) return { count: 1, text: `Layaway ticket #${id} is overdue: forfeit it to get your NFT back` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/bnpl.css");
    st.chat = h("div.pl-bnpl-chat", { "aria-live": "polite" });
    st.cur ??= NET.testnet ? TOKEN.SEND : TOKEN.ETH;
    st.days ??= NET.testnet ? st.count : 30n;
    root.append(grid(counter(), consign(), tickets(), fold("🧾 Your receipts", "everything you listed, bought and sold here", "Your listings, plans and sales at the Layaway Shop", receipts()), fold("👑 Owner's desk", "sale fee, smallest down payment, strays", "Settings only the diamond's owner can change; anyone else is refused", office())));
  },
};

// --- the shop counter: buy on layaway -------------------------------------------------------------------
function terms(l) {
  return `${fmtCur(l.downPayment, l.currency, 4)} down, then ${l.installments} × ~${fmtCur((BigInt(l.price) - BigInt(l.downPayment)) / BigInt(l.installments), l.currency, 4)} every ${fmtLeft(Number(BigInt(l.planDuration) / BigInt(l.installments)))}`;
}
function counter() {
  const body = live(async () => {
    const [rack, t] = await Promise.all([openListings({ others: true }), now()]);
    if (!rack.some((l) => l.id === st.tag)) st.tag = rack[0]?.id ?? null;
    if (!rack.length) return h("div.pl-bnpl-none", h("span", { "aria-hidden": "true" }, "🛍️"), h("p", "The rack is empty. Ask Pepe: he always has a hero to sell."));
    const cards = await Promise.all(
      rack.map(async (l) =>
        h(
          `button.pl-bnpl-tag${l.id === st.tag ? ".is-on" : ""}`,
          { type: "button", "aria-pressed": String(l.id === st.tag), "data-tip": `bnplListing #${l.id}: ${terms(l)}; open for ${fmtLeft(Math.max(0, Number(l.expiry) - t))} more`, onclick: () => ((st.tag = l.id), body.redraw()) },
          tokenImg(l.tokenId),
          h("b", await nftName(l.tokenId)),
          h("span.pl-bnpl-price", fmtCur(l.price, l.currency, 4)),
          h("small", terms(l)),
          h("small.pl-bnpl-who", `from ${nameOfAddr(l.seller)}`),
        ),
      ),
    );
    return h("div.pl-bnpl-rack", cards);
  });
  const pepeList = (big) => verb("Pepe hangs a hero on the rack", NET.testnet ? "Pepe calls bnplList from his own account: an NFT of his (he calls his hero first if he has none) for 1,000,000 SEND, 20% down, then 4 installments a day apart, open for 7 days" : "Pepe calls bnplList from his own account: an NFT of his (he mints a hero first if he has none) for 0.2 ETH, 25% down, then 3 installments over 30 days, open for 7 days", () => castList(PEPE, TOKEN.ETH), { icon: "🐸", big, kind: big ? "primary" : "ghost", fn: "BnplFacet.bnplList", xp: 10, sound: "coin", done: "Pepe listed an NFT", after: () => chat(PEPE, "Fine hero, fine price. A little now, a little later. Very civilised.") });
  const farmerList = verb("Farmer Send lists for SEND", NET.testnet ? "Farmer Send calls bnplList from his own account: an NFT of his (calling his hero first if he has none) for 1,000,000 SEND, 20% down, then 4 installments a day apart" : "Farmer Send calls bnplList from his own account: an NFT of his (minting a hero first if he has none) for 2,000,000 SEND, 20% down, then 4 installments over 28 days", () => castList(FARMER, TOKEN.SEND), { icon: "🧑‍🌾", kind: "ghost", fn: "BnplFacet.bnplList", xp: 10, sound: "coin", done: "Farmer Send listed an NFT", after: () => chat(FARMER, "Priced in SEND, paid by the week. Like a good harvest.") });
  const bar = live(async () => {
    const rack = await openListings({ others: true });
    if (!rack.length && NET.testnet) {
      // the cast hold one hero each on the testnet (called from their free drop), so the sure thing is the player's own listing
      const bag = await bagOf(me());
      const own = bag.length
        ? verb("Hang yours on layaway ↓", "The rack is empty: hang one of your own NFTs at the consignment desk below (bnplList), and a buyer can put a payment on it", async () => (st.consignEl?.scrollIntoView({ block: "center" }), true), { icon: "🪝", big: true, kind: "gold", done: "To the consignment desk" })
        : verb("Mint a hero to sell", "heroMint at the Hero Hall, from your wallet at its price: a fresh, idle, bare hero to hang on layaway", async () => mintMine("Layaway"), { icon: "🦸", big: true, fn: "HeroFacet.heroMint", xp: 20, sound: "powerup", fx: "magic", done: "A hero joins you" });
      return h("div.station-actions", own, pepeList(false), farmerList);
    }
    if (!rack.length) return h("div.station-actions", pepeList(true), farmerList);
    return h(
      "div.station-actions",
      verb("Put it on layaway", "bnplOpen: pays the down payment on the ticket you picked (ETH: any shortfall from your wallet; SEND: topped up from your wallet first). The NFT waits behind the counter until your last installment.", async () => {
        const id = st.tag ?? rack[0].id;
        const l = await view("BnplViewFacet", "bnplListing", [id]);
        return sendAs("BnplFacet", "bnplOpen", [id], { value: await fund(l.currency, l.downPayment, me()), label: `Put ${await nftName(l.tokenId)} on layaway` });
      }, {
        icon: "🎟️", big: true, fn: "BnplFacet.bnplOpen", xp: 35, sound: "coins", done: "On layaway",
        after: (r, b) => {
          const e = eventOf(r, "BnplPlanOpened");
          burst(b, { kind: "sparks", count: 22 });
          if (e) floatText(b, `Ticket #${e.planId}`, { kind: "gain", big: true });
          chat(PAPER, "Your name's on it now. Pay each installment by its date, three days of grace, and it's all yours.");
        },
      }),
      pepeList(false),
      farmerList,
    );
  });
  return station({
    icon: "🛍️",
    title: "The shop counter",
    desc: "Layaway tickets on the rack. Pick one and put the down payment on it: the NFT is held for you while you pay the rest, on a fixed schedule.",
    glow: true,
    children: [body, bar, st.chat],
  });
}

// --- layaway tickets: the plans ----------------------------------------------------------------------------
function pips(p) {
  const n = Number(p.installments);
  return h("div.pl-bnpl-pips", { "aria-hidden": "true" }, h("i.is-paid.is-down"), Array.from({ length: n }, (_, k) => h(`i${k < Number(p.installmentsPaid) ? ".is-paid" : ""}`)));
}
function tickets() {
  const body = live(async () => {
    const [n, mine, sales, t] = await Promise.all([view("BnplViewFacet", "bnplPlanCount"), view("BnplViewFacet", "bnplPlansOf", [me()]), view("BnplViewFacet", "bnplSalesOf", [me()]), now()]);
    if (!n) return h("div.pl-bnpl-none", h("span", { "aria-hidden": "true" }, "🎟️"), h("p", "No tickets yet. Put something on layaway at the counter, or hang your own NFT up."));
    const ids = [...new Set([...[...mine].slice(-4), ...[...sales].slice(-4), ...Array.from({ length: Math.min(4, Number(n)) }, (_, k) => n - BigInt(k))].map(BigInt))].sort((a, b) => (a < b ? 1 : -1)).slice(0, 8);
    const rows = [];
    for (const id of ids) {
      const [p, s] = await Promise.all([view("BnplViewFacet", "bnplPlan", [id]), view("BnplViewFacet", "bnplSchedule", [id])]);
      const live_ = Number(p.status) === 1;
      const buyerMe = isMe(p.buyer);
      const ours = canSignFor(p.buyer); // the testnet's other players sign their own moves
      const paidPct = Number((BigInt(p.paid) * 10000n) / BigInt(p.price)) / 100;
      const due = live_
        ? s.forfeitable
          ? h("span.pl-bnpl-clock.is-dead", { "data-tip": "Three days past the due date: anyone may forfeit the plan" }, "⚠️ OVERDUE")
          : Number(s.nextDueAt) > t
            ? h(`span.pl-bnpl-clock${Number(s.nextDueAt) - t < DAY ? ".is-red" : ""}`, { "data-tip": "bnplSchedule: the next installment's due date, on the chain's clock" }, `⏳ ${fmtCur(s.nextAmount, p.currency, 4)} due in `, clock(s.nextDueAt, t, { prefix: "", ready: "now", onReady: () => refreshAll() }))
            : h("span.pl-bnpl-clock.is-late", { "data-tip": "Past the due date: three days of grace before anyone may forfeit" }, "⏰ Grace ", clock(s.forfeitableAt, t, { prefix: "", ready: "over", onReady: () => refreshAll() }))
        : h(`span.chip${Number(p.status) === 2 ? ".green" : ".red"}`, STATUS[Number(p.status)]);
      rows.push(
        h(
          `div.pl-bnpl-ticket${live_ ? (s.forfeitable ? ".is-dead" : "") : Number(p.status) === 2 ? ".is-done" : ".is-lost"}`,
          h("div.pl-bnpl-stub", tokenImg(p.tokenId), h("b", `#${id}`)),
          h(
            "div.stack",
            h("div.pl-bnpl-rowhead", h("b", await nftName(p.tokenId)), due),
            h("div.pl-bnpl-parties", h("span", `${nameOfAddr(p.buyer)}${buyerMe ? " (you)" : ""}`), h("i", live_ ? "is buying from" : Number(p.status) === 2 ? "bought from" : "lost it back to"), h("span", `${nameOfAddr(p.seller)}${isMe(p.seller) ? " (you)" : ""}`)),
            meter({ label: "Paid", icon: "🧾", value: paidPct, max: 100, kind: Number(p.status) === 2 ? "green" : live_ ? "gold" : "red", text: `${fmtCur(p.paid, p.currency, 4)} of ${fmtCur(p.price, p.currency, 4)}`, tip: "bnplPlan: the down payment plus the installments paid, against the price" }),
            pips(p),
            live_
              ? h(
                  "div.station-actions",
                  !ours ? h("small.mute", "Another player's plan: only they can pay it or give it up.") : null,
                  !ours ? null : verb(buyerMe ? "Pay installment" : `${nameOfAddr(p.buyer)} pays`, `bnplPay, sent by ${who(p.buyer)}: the next installment (${fmtCur(s.nextAmount, p.currency, 4)}) straight to the seller, less any sale fee; the last one hands over the NFT`, async () => {
                    const x = await view("BnplViewFacet", "bnplSchedule", [id]);
                    return sendAs("BnplFacet", "bnplPay", [id], { from: p.buyer, value: await fund(p.currency, x.nextAmount, p.buyer), label: `Pay an installment on ticket #${id}` });
                  }, { icon: "💵", kind: buyerMe ? "gold" : "ghost", fn: "BnplFacet.bnplPay", xp: 20, sound: "coin", done: "Installment paid", win: (r) => buyerMe && Boolean(r?.logs?.some((x) => x.name === "BnplPlanCompleted")), after: (r, b) => paid(r, b, p.currency) }),
                  !ours ? null : verb("Pay it off", `bnplPayOff, sent by ${who(p.buyer)}: everything still owed (${fmtCur(s.remaining, p.currency, 4)}) at once; the NFT goes to the buyer`, async () => {
                    const x = await view("BnplViewFacet", "bnplSchedule", [id]);
                    return sendAs("BnplFacet", "bnplPayOff", [id], { from: p.buyer, value: await fund(p.currency, x.remaining, p.buyer), label: `Pay off ticket #${id}` });
                  }, { icon: "🏁", kind: "ghost", fn: "BnplFacet.bnplPayOff", xp: 25, sound: "cashout", done: "Paid off", win: () => buyerMe, after: (r, b) => paid(r, b, p.currency) }),
                  !ours ? null : verb("Give up", `bnplGiveUp, sent by ${who(p.buyer)} (the buyer): walk away; the NFT goes back to ${nameOfAddr(p.seller)}, who keeps the ${fmtCur(p.paid, p.currency, 4)} paid`, () => sendAs("BnplFacet", "bnplGiveUp", [id], { from: p.buyer, label: `Give up ticket #${id}` }), { icon: "🏳️", kind: "ghost", fn: "BnplFacet.bnplGiveUp", xp: 5, sound: "stamp", done: "Plan given up", after: (r, b) => lost(b, p, false) }),
                  verb("Forfeit it", "bnplForfeit: open to anyone once the next installment is three days past due (earlier the contract refuses: BnplPlanCurrent). The NFT goes back to the seller, who keeps what was paid.", () => sendAs("BnplFacet", "bnplForfeit", [id], { label: `Forfeit ticket #${id}` }), { icon: "⚖️", kind: s.forfeitable ? "danger" : "ghost", fn: "BnplFacet.bnplForfeit", xp: 15, sound: "stamp", done: "Plan forfeited", after: (r, b) => lost(b, p, true) }),
                  s.forfeitable ? null : verb("Rugger tries to forfeit it", "Rugger calls bnplForfeit before the grace has run out, hoping to knock the plan over; the contract refuses (BnplPlanCurrent)", () => sendAs("BnplFacet", "bnplForfeit", [id], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries to forfeit ticket #${id}` }), { icon: "🦹", kind: "ghost", fn: "BnplFacet.bnplForfeit", expectRevert: true, revertText: "Rugger was turned away", xp: 5, done: "Rugger tried" }),
                )
              : null,
          ),
        ),
      );
    }
    return h("div.pl-bnpl-tickets", rows);
  });
  return station({
    icon: "🎟️",
    title: "Layaway tickets",
    desc: NET.testnet ? "Every plan: the bar fills with each payment, one pip per installment. Pay by the due date, on the chain's real clock; three days later anyone may forfeit it back to the seller." : "Every plan: the bar fills with each payment, one pip per installment. Pay by the due date; three days later anyone may forfeit it back to the seller.",
    wide: true,
    children: [body],
    actions: [
      verb("Wait a week", "Time machine: moves your private chain's clock forward 7 days; due dates come closer", () => timeTravel(7 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A week passes", local: true }),
      verb("Skip past a due date", "Time machine: jumps the clock past the nearest active plan's next due date and its three days of grace, so it can be forfeited", async () => {
        const [n, t] = await Promise.all([view("BnplViewFacet", "bnplPlanCount"), now()]);
        let soon = 0;
        for (let id = n; id >= 1n && id > n - 20n; id--) {
          const s = await view("BnplViewFacet", "bnplSchedule", [id]);
          if (BigInt(s.nextDueAt) && !s.forfeitable && (!soon || Number(s.forfeitableAt) < soon)) soon = Number(s.forfeitableAt);
        }
        if (!soon) throw refuse("No active plan is still inside its grace.");
        return timeTravel(Math.max(1, soon - t + 60));
      }, { icon: "⏭️", kind: "danger", xp: 5, quest: "time", sound: "time", done: "A due date passed", local: true, after: () => chat(PAPER, "Somebody's late. Three days of grace are gone: that ticket can be forfeited now.") }),
    ],
  });
}
function paid(r, b, currency) {
  const e = eventOf(r, "BnplPaid");
  if (e) floatText(b, `−${fmtCur(e.amount, currency, 4)}`, { kind: "loss" });
  if (r?.logs?.some((x) => x.name === "BnplPlanCompleted")) {
    flash("rgba(198,240,0,.3)", 320);
    burst(b, { kind: "confetti", count: 40 });
    flyTo(b, "#hud-send", { icon: "🎁", count: 5 });
    chat(PAPER, "Paid in full! The NFT comes out from behind the counter: it's theirs now.");
  } else {
    burst(b, { kind: "coins", count: 16 });
    chat(PAPER, "One more pip filled. Keep going.");
  }
}
function lost(b, p, forfeited) {
  shake(b.closest(".pl-bnpl-ticket") ?? b, 8, 360);
  burst(b, { kind: "smoke", count: 24 });
  floatText(b, forfeited ? "Forfeited" : "Given up", { kind: "crit", big: true });
  chat(PAPER, `Back on the seller's shelf. ${nameOfAddr(p.seller)} keeps what was paid. That's layaway.`);
}

// --- the consignment desk: sell on layaway -----------------------------------------------------------------
function consign() {
  const price = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "1000000" : "0.2", "aria-label": "Price", "data-tip": "The whole price, down payment included (ETH: 0.05 to 1,000; SEND: 500,000 to 10,000,000,000)" });
  const openDays = h("input", { type: "number", min: 1, max: 30, step: 1, value: "7", "aria-label": "Rack days", "data-tip": "How many days buyers may open a plan (1 to 30)" });
  const quote = live(async () => {
    let p = 0n;
    try {
      p = amountOf(price, "Price");
    } catch {
      return null;
    }
    const down = (p * st.down + 9999n) / 10000n;
    const q = await view("BnplViewFacet", "bnplQuote", [p, down, st.count]);
    return h("p.pl-bnpl-quote", { "data-tip": "bnplQuote: equal slices, the last carrying the remainder" }, `🏷️ ${fmtCur(p, st.cur, 4)}: ${fmtCur(down, st.cur, 4)} down, then ${st.count} × ${fmtCur(q.perInstallment, st.cur, 4)}${q.lastInstallment !== q.perInstallment ? ` (last ${fmtCur(q.lastInstallment, st.cur, 4)})` : ""}, one every ${fmtLeft(Number((st.days * BigInt(DAY)) / st.count))}.`);
  });
  const opts = live(async () => {
    const bag = await bagOf(me());
    if (!bag.includes(st.pick)) st.pick = bag[0] ?? null;
    const chip = (on, text, tip, pick) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(on), "data-tip": tip, onclick: () => (pick(), opts.redraw()) }, text);
    quote.redraw();
    return h(
      "div.stack",
      bag.length
        ? h("div.pl-bnpl-picks", await Promise.all(bag.slice(0, 12).map(async (x) => h(`button.pl-bnpl-pick${x === st.pick ? ".is-on" : ""}`, { type: "button", "aria-pressed": String(x === st.pick), "data-tip": "Hang this one on layaway", onclick: () => ((st.pick = x), opts.redraw()) }, tokenImg(x), h("span", await nftName(x))))))
        : h("div.stack", h("p.dim", "You hold nothing to sell: a bare, idle hero, unequipped gear, or a drop NFT."), h("div.station-actions", verb("Mint a hero to sell", "heroMint at the Hero Hall: mints you a fresh, idle, bare hero to hang on layaway", async () => mintMine("Layaway"), { icon: "🦸", kind: "ghost", fn: "HeroFacet.heroMint", xp: 20, sound: "powerup", fx: "magic", done: "A hero joins you" }))),
      h(
        "div.row",
        [TOKEN.ETH, TOKEN.SEND].map((c) => chip(st.cur === c, sym(c), `Price it in ${sym(c)}`, () => ((st.cur = c), (price.value = c === TOKEN.ETH ? (NET.testnet ? "0.05" : "0.2") : NET.testnet ? "1000000" : "2000000")))),
        h("span.pl-bnpl-sep", "·"),
        [2000n, 2500n, 5000n, 8000n].map((b) => chip(st.down === b, `${pct(b)} down`, `A down payment of ${pct(b)} of the price`, () => (st.down = b))),
      ),
      h(
        "div.row",
        [1n, 3n, 6n, 12n].map((c) => chip(st.count === c, `${c} installment${c === 1n ? "" : "s"}`, `The rest in ${c} equal payment${c === 1n ? "" : "s"}`, () => ((st.count = c), NET.testnet && st.days < c && (st.days = c)))),
        h("span.pl-bnpl-sep", "·"),
        [...new Set(PLAN_DAYS())].sort((a, b) => (a < b ? -1 : 1)).map((d) => chip(st.days === d, `over ${d} day${d === 1n ? "" : "s"}`, `The last installment falls due ${d} day${d === 1n ? "" : "s"} after the down payment (installments are at least a day apart)`, () => (st.days = d))),
      ),
    );
  });
  price.addEventListener("input", () => quote.redraw());
  const myOpen = async () => {
    const ids = [...(await view("BnplViewFacet", "bnplListingsOf", [me()]))].reverse();
    for (const id of ids) if ((await view("BnplViewFacet", "bnplListing", [id])).active) return id;
    return null;
  };
  const mineBar = live(async () => {
    const id = await myOpen();
    if (id === null) return null;
    const l = await view("BnplViewFacet", "bnplListing", [id]);
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "bnplListing / bnplOfToken" }, `On the rack: ${await nftName(l.tokenId)} for ${fmtCur(l.price, l.currency, 4)} (tag #${id}${BigInt((await view("BnplViewFacet", "bnplOfToken", [l.tokenId]))[0]) === BigInt(id) ? ", held behind the counter" : ""}).`),
      h(
        "div.station-actions",
        verb("Dave buys yours on layaway", "Diamond Dave calls bnplOpen on your newest listing from his own account, paying its down payment (from his wallet as needed)", async () => {
          const x = await view("BnplViewFacet", "bnplListing", [id]);
          const from = C.accounts[DAVE];
          if (NET.testnet && BigInt(x.currency) === TOKEN.ETH) throw refuse(`${CAST[DAVE].name()} keeps his test ETH for gas: price it in SEND and he'll buy.`);
          return sendAs("BnplFacet", "bnplOpen", [id], { from, value: await fund(x.currency, x.downPayment, from), label: `${nm(DAVE)} buys on layaway` });
        }, { icon: "💎", kind: "ghost", fn: "BnplFacet.bnplOpen", xp: 15, sound: "coins", done: "Dave opened a plan", after: () => chat(DAVE, "I never sell. But I do buy. Slowly.") }),
        verb("Take it back", "bnplCancel: takes your newest open listing off the rack; the NFT comes back to you (only while nobody has opened a plan)", () => sendAs("BnplFacet", "bnplCancel", [id], { label: `Take listing #${id} off the rack` }), { icon: "↩️", kind: "ghost", fn: "BnplFacet.bnplCancel", xp: 10, sound: "purse", done: "Taken back" }),
      ),
    );
  });
  return (st.consignEl = station({
    icon: "🪝",
    title: "The consignment desk",
    desc: "Hang your own NFT on layaway: it waits behind the counter until a buyer puts a payment on it, or until you take it back. You're paid as they pay.",
    children: [opts, h("div.pl-bnpl-form", h("label.field", "Price", price), h("label.field", "Rack days", openDays)), presets(price, NET.testnet ? [["500,000", "500000"], ["1M", "1000000"], ["5M", "5000000"]] : [["0.1", "0.1"], ["0.2", "0.2"], ["1", "1"]]), quote, mineBar],
    actions: [
      verb("Hang it on layaway", "bnplList: puts the NFT you picked in the shop's escrow with these terms (heroes must be bare and idle; staking positions can't be sold here)", async () => {
        const bag = await bagOf(me());
        const id = bag.includes(st.pick) ? st.pick : bag[0];
        if (id === undefined) throw refuse("You hold nothing to sell. Mint a hero at the Hero Hall.");
        const p = amountOf(price, "Price");
        const open = Math.max(1, Math.min(30, Math.floor(Number(openDays.value) || 1)));
        return sendAs("BnplFacet", "bnplList", [id, st.cur, p, (p * st.down + 9999n) / 10000n, st.count, st.days * BigInt(DAY), BigInt((await now()) + open * DAY)], { label: "Hang an NFT on layaway" });
      }, { icon: "🪝", kind: "gold", fn: "BnplFacet.bnplList", xp: 25, sound: "coin", done: "On the rack", after: () => chat(PAPER, "Hung up with your terms. Dave's been eyeing the rack.") }),
    ],
  }));
}

// --- your receipts ----------------------------------------------------------------------------------------
function receipts() {
  const body = live(async () => {
    const [listed, bought, sold] = await Promise.all([view("BnplViewFacet", "bnplListingsOf", [me()]), view("BnplViewFacet", "bnplPlansOf", [me()]), view("BnplViewFacet", "bnplSalesOf", [me()])]);
    const line = async (id) => {
      const p = await view("BnplViewFacet", "bnplPlan", [id]);
      return h("li", `#${id} ${await nftName(p.tokenId)}: ${STATUS[Number(p.status)].toLowerCase()}, ${fmtCur(p.paid, p.currency, 4)} of ${fmtCur(p.price, p.currency, 4)} paid (fees ${fmtCur(p.feesPaid, p.currency, 4)}).`);
    };
    return h(
      "div.stack",
      rewards([
        { icon: "🪝", text: `${listed.length} listed`, kind: "gold" },
        { icon: "🎟️", text: `${bought.length} bought on layaway`, kind: "ice" },
        { icon: "💰", text: `${sold.length} sold on layaway`, kind: "green" },
      ]),
      bought.length ? h("div.stack", h("b", "Bought"), h("ul.pl-bnpl-list", await Promise.all([...bought].slice(-4).reverse().map(line)))) : null,
      sold.length ? h("div.stack", h("b", "Sold"), h("ul.pl-bnpl-list", await Promise.all([...sold].slice(-4).reverse().map(line)))) : null,
    );
  });
  return station({ icon: "🧾", title: "Your receipts", desc: "What you listed, bought and sold at the Layaway Shop (bnplListingsOf, bnplPlansOf, bnplSalesOf).", children: [body] });
}

// --- the owner's desk ----------------------------------------------------------------------------------
function office() {
  const fee = h("input", { type: "number", min: 0, max: 1, step: "any", value: "1", "aria-label": "Sale fee in percent", "data-tip": "The treasury's share of every payment on listings made from now on, in percent (at most 1%)" });
  const minDown = h("input", { type: "number", min: 20, max: 80, step: "any", value: "20", "aria-label": "Smallest down payment in percent", "data-tip": "The smallest down payment a new listing may ask, in percent of the price (20% to 80%)" });
  const body = live(async () => {
    const c = await view("BnplViewFacet", "bnplConfig");
    const stray = BigInt(await call(G.diamond, "LedgerFacet", "balanceOf", [c.escrow, TOKEN.SEND], me()));
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "bnplConfig" }, `Sale fee ${pct(c.saleFeeBps)} (at most ${pct(c.maxSaleFeeBps)}) to ${who(c.treasury)}; down payments ${pct(c.minDownBps)} to ${pct(c.maxDownBps)}; 1 to ${c.maxInstallments} installments at least ${fmtLeft(Number(c.minInterval))} apart, plans up to ${fmtLeft(Number(c.maxPlanDuration))}; ${fmtLeft(Number(c.paymentGrace))} of grace; listings open up to ${fmtLeft(Number(c.maxListingValidity))}. Prices ${fmtCur(c.minPriceEth, TOKEN.ETH, 2)}–${fmtCur(c.maxPriceEth, TOKEN.ETH, 0)} or ${fmtCur(c.minPriceSend, TOKEN.SEND, 0)}–${fmtCur(c.maxPriceSend, TOKEN.SEND, 0)}. ${c.listingCount} listings, ${c.planCount} plans, ${c.nftsHeld} NFTs behind the counter.`),
      stray > 0n ? h("p.pl-bnpl-hint", `🧹 ${fmtCur(stray, TOKEN.SEND, 2)} sits in the shop's escrow, which never holds money: sweep it.`) : null,
    );
  });
  return station({
    icon: "🗝️",
    title: "The back office",
    desc: "The diamond's owner sets the treasury's sale fee and the smallest down payment for new listings, and returns anything that reached the shop's escrow outside a listing or plan.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [body, h("div.pl-bnpl-form", h("label.field", "Sale fee (%)", fee), h("label.field", "Smallest down payment (%)", minDown))],
    actions: [
      verb("Set the sale fee", "bnplSetSaleFee: the treasury's share of every payment on listings made from now on (listings keep the fee they were made with). Only the diamond's owner may.", () => sendAs("BnplFacet", "bnplSetSaleFee", [BigInt(Math.round(Number(fee.value) * 100))], { label: "Set the layaway sale fee" }), { icon: "🧾", kind: "ghost", fn: "BnplFacet.bnplSetSaleFee", xp: 10, done: "Sale fee set" }),
      verb("Set the smallest down payment", "bnplSetMinDown: new listings must ask at least this share of the price down. Only the diamond's owner may.", () => sendAs("BnplFacet", "bnplSetMinDown", [BigInt(Math.round(Number(minDown.value) * 100))], { label: "Set the smallest down payment" }), { icon: "📏", kind: "ghost", fn: "BnplFacet.bnplSetMinDown", xp: 10, done: "Minimum set" }),
      verb("Drop 1,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 1,000 SEND (topped up from your wallet first if needed) into the shop's escrow, which never holds money, so the sweep can return it", async () => {
        const c = await view("BnplViewFacet", "bnplConfig");
        await ensureSend(1000n * E18);
        return sendAs("LedgerFacet", "transfer", [c.escrow, TOKEN.SEND, 1000n * E18], { label: "Drop SEND into the shop's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "bnplSweepStranded(SEND): returns SEND in the shop's escrow to you (it never holds money; NFTs of listings and plans are never strays). Only the diamond's owner may.", () => sendAs("BnplFacet", "bnplSweepStranded", [TOKEN.SEND, me()], { label: "Sweep stray SEND home" }), { icon: "🧹", kind: "ghost", fn: "BnplFacet.bnplSweepStranded", xp: 10, done: "Strays swept" }),
    ],
  });
}
