// Sendling Day Care (Sendling Isle; module dayCare), played (contracts/sendlings/DAYCARE.md).
//   Your Sendling's stay   the Sendling you play as (or any you hold): checked in or not, the paid time left, the care
//                          visits given and the next one, its Frenship now; a tend gives the visits due (the server's keeper
//                          does it for every guest anyway)
//   Check in               pick a stay off the owner's price list (12 hours to 30 days: a longer stay costs more), see
//                          its price and when it would end, and pay from your wallet's ledger SEND; staying already,
//                          the hours are added to its paid time (never more than 30 days ahead)
//   Check out early        the stay ends now; the refund is only what the owner allows (none by default)
//   The guests             every Sendling staying now, and the Day Care's totals
//   👑 Owner's desk        the price list and the refund share
// The XP rule: a day-care visit only holds the play clock (its Frenship doesn't fall while it stays). A Sendling earns XP
// and Frenship from playing, never here (no XP, no XP for you, no Frenship, no play streak). Checking in and out are your wallet's own signature, never relayed: they move SEND.
import { G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { h } from "../../ui.js";
import { bal, fmtSend, now, refuse } from "../../screens/kit.js";
import { countdown, grid, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhJoined } from "../../sendrh/rh.js";
import { fold, live, needJoin, rhBar, timeOf } from "./idoffice.js";
import { mustConfirm } from "../../screens/forge.js";
import { num as n } from "../../helpers.js";

const DC = "SendlingDayCareFacet";
const DV = "SendlingDayCareViewFacet";
const DA = "SendlingDayCareAdminFacet";
const SEND_ID = 2n; // LibLedger.SEND
const hasDayCare = () => Boolean(P.world?.modules?.dayCare);
const serialOf = (id) => Number(BigInt(id ?? 0) & 0xffffffffffffffffn);
const sendlingIdOf = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial);
const ownerTag = { text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" };
const pick = { serial: null, hours: null };

/** "12 hours", "1 day", "3 days", "1 day 6 hours". */
export function stayName(hours) {
  const hrs = n(hours);
  const d = Math.floor(hrs / 24), r = hrs % 24;
  const part = (k, w) => (k ? `${k} ${w}${k === 1 ? "" : "s"}` : "");
  return [part(d, "day"), part(r, "hour")].filter(Boolean).join(" ") || "0 hours";
}
/** "2 d 4 h", "5 h 12 m", "40 m": a span of seconds, short. */
export function spanShort(sec) {
  const s = Math.max(0, Math.floor(n(sec)));
  const d = Math.floor(s / 86400), hr = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d ${hr} h`;
  if (hr) return `${hr} h ${m} m`;
  return `${m} m`;
}
/** The price list as [{ hours, price }] (from dayCarePrices). */
export const listOf = (p) => [...(p.hours_ ?? p[0] ?? [])].map((hrs, i) => ({ hours: n(hrs), price: BigInt((p.prices ?? p[1])[i]) }));

/** The Sendling picked: the number typed, else the one you play as. */
async function sendlingNow() {
  if (pick.serial == null && RH.account) {
    const active = await view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).catch(() => 0n);
    if (BigInt(active)) pick.serial = serialOf(active);
  }
  if (pick.serial == null) return null;
  return { serial: pick.serial, id: sendlingIdOf(pick.serial) };
}

export default {
  hostWho: "sendy",
  host: () => (rhJoined() ? "Welcome to the Day Care! Off on an adventure? Leave your Sendling with us and we look in every 12 hours, so its Frenship doesn't fall while you're away." : "The Day Care looks after Sendlings: get a Send ID at the ID Office and a Sendling at the Hatchery first."),
  intro: [
    { who: "sendy", text: "Pick how long, pay in SEND, and we look in every 12 hours: its Frenship holds (it only grows when you play together)." },
    { act: "point", text: "One rule: no XP here. A Sendling only earns XP from you playing, so care keeps it happy, not stronger." },
  ],

  async ready() {
    if (!hasDayCare() || !RH.account) return null;
    const active = await view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).catch(() => 0n);
    if (!BigInt(active)) return null;
    const v = await view(DV, "dayCareOf", [active]).catch(() => null);
    return v?.staying ? { count: 0, text: `Your Sendling is at the Day Care: ${spanShort(n(v.until) - (await now()))} left` } : null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/daycare.css");
    const cleanups = [];
    if (!hasDayCare()) {
      root.append(h("p.dim", "This world's diamond has no Day Care module (dayCare)."));
      return;
    }
    const serialIn = h("input", { type: "number", min: 1, step: 1, "aria-label": "Sendling number", "data-tip": "The number of the Sendling to look after (yours: the one you play as)" });
    const needMine = async () => {
      if (!rhJoined()) throw refuse("Join first: a Sendling's stay is its holder's to book.");
      const sl = await sendlingNow();
      if (!sl) throw refuse("You play as no Sendling yet: adopt one at the Hatchery, or type a Sendling's number above.");
      const holder = BigInt(await view("SendlingViewFacet", "sendlingPlayerOf", [sl.id]).catch(() => 0n));
      if (holder !== BigInt(RH.account)) throw refuse(`Sendling #${sl.serial} isn't yours to book right now (someone else's, listed or rented out).`);
      return sl;
    };

    // --- the stay -------------------------------------------------------------------------------------------
    const board = live(async () => {
      if (!rhJoined()) return needJoin(ctx, "A Sendling's stay");
      const sl = await sendlingNow();
      if (sl && !serialIn.value) serialIn.value = String(sl.serial);
      if (!sl) return h("p.dim", "You play as no Sendling yet: adopt one at the Hatchery first (or type a Sendling's number).");
      const [v, t] = await Promise.all([view(DV, "dayCareOf", [sl.id]), now()]);
      if (!n(v.until)) return h("div.stack.pl-dc-stay", rewards([{ icon: "🧸", text: `Sendling #${sl.serial}` }, { icon: "🏠", text: "Not staying: at home with you" }]), h("p.dim", "Check it in below and it's looked after every 12 hours while it stays: its Frenship doesn't fall."));
      const left = n(v.until) - t;
      return h(
        "div.stack.pl-dc-stay",
        rewards(
          [
            { icon: "🧸", text: `Sendling #${sl.serial}`, kind: "green" },
            v.staying ? { icon: "🏡", text: "Staying", kind: "gold" } : { icon: "🔔", text: "Its paid time is over: the next tend closes it" },
            { icon: "🤗", text: `${n(v.pats)} visit${n(v.pats) === 1 ? "" : "s"} so far` },
            { icon: "💛", text: `Frenship ${n(v.friendship)}` },
          ].filter(Boolean),
        ),
        v.staying ? h("p.pl-dc-left", h("b", spanShort(left)), " left · until ", timeOf(v.until)) : null,
        v.staying ? h("div.row", countdown(n(v.until), { prefix: "Paid time left", ready: "Stay over", tip: "When its paid time ends (on the chain's clock)" }), n(v.owed) ? h("span.chip", "🤗 a visit is due now") : countdown(n(v.nextPat), { prefix: "Next pat in", ready: "Pat due", tip: "Every 12 hours while it stays" })) : null,
        h("small.dim", `Booked for ${stayName(v.hours_)} in all, ${fmtSend(v.paid)} paid. No XP here: XP comes from playing.`),
      );
    });

    const staySt = station({
      icon: "🏡",
      title: "Your Sendling's stay",
      desc: "While it stays, we look in on your Sendling every 12 hours: its Frenship doesn't fall (care adds none: Frenship comes from playing together). Visits come at their own times even if nobody looks in; the game server tends every guest.",
      wide: true,
      children: [h("div.row", h("label.field", "Sendling #", serialIn), h("button.chip.btnlike", { type: "button", "data-tip": "Look at this Sendling's stay", onclick: () => ((pick.serial = Math.floor(n(serialIn.value)) || null), redraw()) }, "Look")), board],
      actions: [
        verb(
          "Give the visits due",
          "dayCareTend(id): gives the care visits due by now, each at the time it was due, and closes a stay whose paid time is over. Anyone may; it pays nobody anything.",
          async () => {
            const sl = await sendlingNow();
            if (!sl) throw refuse("Pick a Sendling first.");
            const v = await view(DV, "dayCareOf", [sl.id]);
            if (!n(v.until)) throw refuse(`Sendling #${sl.serial} isn't staying at the Day Care.`);
            if (!n(v.owed) && !v.ended) throw refuse(`No visit is due yet: the next one comes ${timeOf(v.nextPat)}.`);
            return sendAs(DC, "dayCareTend", [sl.id], { label: `🤗 Day Care visits for Sendling #${sl.serial}` });
          },
          { icon: "🤗", kind: "ghost", fn: "SendlingDayCareFacet.dayCareTend", fx: "hearts", done: "Looked after", after: () => redraw() },
        ),
        verb(
          "Read the stay",
          "dayCareOf(id): staying or not, the paid time, the visits given and due, its Frenship once they're given, and what checking out now would refund. Free read.",
          async () => {
            const sl = await sendlingNow();
            if (!sl) throw refuse("Pick a Sendling first.");
            const v = await view(DV, "dayCareOf", [sl.id]);
            return v.staying ? `${spanShort(n(v.until) - (await now()))} left` : "not staying";
          },
          { icon: "🔎", kind: "ghost", fn: "SendlingDayCareViewFacet.dayCareOf", done: "Read", float: (s) => s, floatKind: "info", after: () => redraw() },
        ),
      ],
    });

    // --- check in -------------------------------------------------------------------------------------------
    const quoteEl = h("p.pl-dc-quote", "Pick a stay.");
    const chips = h("div.row.wrap.pl-dc-stays", { role: "radiogroup", "aria-label": "How long" });
    const drawQuote = async () => {
      const sl = await sendlingNow();
      if (!pick.hours) return quoteEl.replaceChildren("Pick a stay.");
      try {
        const [price, until] = await view(DV, "dayCareQuote", [sl?.id ?? 0n, pick.hours]);
        quoteEl.replaceChildren(h("b", fmtSend(price)), ` for ${stayName(pick.hours)}: its paid time would end `, h("b", timeOf(until)), ".");
      } catch (e) {
        quoteEl.replaceChildren(/TooLong/.test(String(e?.message)) ? "That would book it more than 30 days ahead: pick a shorter stay." : "That stay isn't on the price list now.");
      }
    };
    const prices = live(async () => {
      const p = await view(DV, "dayCarePrices");
      const list = listOf(p);
      if (pick.hours && !list.some((x) => x.hours === pick.hours)) pick.hours = null;
      pick.hours ??= list.find((x) => x.hours === 24)?.hours ?? list[0]?.hours ?? null;
      chips.replaceChildren(
        ...list.map((x) =>
          h(
            `button.chip.btnlike.pl-dc-stay-chip${x.hours === pick.hours ? ".is-on" : ""}`,
            { type: "button", role: "radio", "aria-checked": String(x.hours === pick.hours), "data-tip": `${stayName(x.hours)}: ${fmtSend(x.price)}`, onclick: () => ((pick.hours = x.hours), prices.redraw()) },
            h("b", stayName(x.hours)),
            h("small", fmtSend(x.price, 0)),
          ),
        ),
      );
      drawQuote();
      return h(
        "div.stack",
        chips,
        quoteEl,
        p.paused ? h("p.pl-dc-paused", "⏸️ Check-ins are paused right now (checking out still works).") : null,
        h("small.dim", n(p.refundBps) ? `Checking out early hands back ${n(p.refundBps) / 100}% of what you paid for the time left.` : "No refunds: checking out early ends the stay, and the SEND has gone to the treasury."),
      );
    });

    const checkInSt = station({
      icon: "🕒",
      title: "Check in",
      desc: "Choose how long, see the price, and pay from your wallet's ledger SEND (deposit some at the Ledger Bank first). The SEND goes to the treasury, like every Sendling purchase. Already staying? The hours are added to its paid time, up to 30 days ahead.",
      wide: true,
      glow: true,
      children: [prices],
      actions: [
        verb(
          "Check in and pay",
          "dayCareCheckIn(id, hours, maxPrice): your wallet signs it (never relayed). Pays the stay's price from your ledger SEND, at most the price shown; the first visit comes at once when one is due.",
          async () => {
            const sl = await needMine();
            if (!pick.hours) throw refuse("Pick how long it stays.");
            const [price, until] = await view(DV, "dayCareQuote", [sl.id, pick.hours]).catch((e) => {
              throw refuse(/TooLong/.test(String(e?.message)) ? "That would book it more than 30 days ahead: pick a shorter stay." : "That stay isn't on the price list now: pick another.");
            });
            const have = BigInt(await bal(SEND_ID));
            if (have < BigInt(price)) throw refuse(`It costs ${fmtSend(price)} and your wallet's ledger holds ${fmtSend(have)}: deposit SEND at the Ledger Bank first.`);
            await mustConfirm({ title: `Check Sendling #${sl.serial} in for ${stayName(pick.hours)}?`, lines: [`${fmtSend(price)} from your wallet's ledger SEND, to the treasury.`, `Looked after every 12 hours until ${timeOf(until)}: its Frenship holds. No XP or Frenship comes from the Day Care: they're for playing.`], ok: `Pay ${fmtSend(price, 0)}`, kind: "primary" });
            return sendAs(DC, "dayCareCheckIn", [sl.id, pick.hours, price], { label: `🏡 Sendling #${sl.serial} to the Day Care for ${stayName(pick.hours)}` });
          },
          { icon: "🏡", kind: "gold", big: true, fn: "SendlingDayCareFacet.dayCareCheckIn", fx: "hearts", fly: { icon: "🪙", to: "#hud-send" }, done: "Checked in", after: () => (redraw(), window.metaSendlings?.refresh?.()) },
        ),
        verb(
          "The price list",
          "dayCarePrices(): the stays on offer and their prices (a longer stay always costs more), the refund share, the longest stay and whether check-ins are paused. Free read.",
          async () => `${listOf(await view(DV, "dayCarePrices")).length} stays`,
          { icon: "📋", kind: "ghost", fn: "SendlingDayCareViewFacet.dayCarePrices", done: "Read", float: (s) => s, floatKind: "info", after: () => prices.redraw() },
        ),
        verb(
          "Quote",
          "dayCareQuote(id, hours): what this stay costs now and when its paid time would end. Free read.",
          async () => {
            const sl = await sendlingNow();
            if (!pick.hours) throw refuse("Pick how long first.");
            const [price] = await view(DV, "dayCareQuote", [sl?.id ?? 0n, pick.hours]);
            return fmtSend(price);
          },
          { icon: "🏷️", kind: "ghost", fn: "SendlingDayCareViewFacet.dayCareQuote", done: "Quoted", float: (s) => s, floatKind: "info" },
        ),
      ],
    });

    // --- check out ------------------------------------------------------------------------------------------
    const checkOutSt = station({
      icon: "🚪",
      title: "Check out early",
      desc: "Bring it home before its paid time ends: the visits due so far are given first, then the stay ends. A refund is only what the owner allows (none by default).",
      actions: [
        verb(
          "Check out",
          "dayCareCheckOut(id): your wallet signs it (never relayed). Ends the stay now; open even while the Day Care is paused.",
          async () => {
            const sl = await needMine();
            const v = await view(DV, "dayCareOf", [sl.id]);
            if (!v.staying) throw refuse(`Sendling #${sl.serial} isn't staying at the Day Care.`);
            const refund = BigInt(v.refundNow ?? 0n);
            await mustConfirm({ title: `Check Sendling #${sl.serial} out now?`, lines: [refund ? `${fmtSend(refund)} comes back to your wallet for the time left.` : `${spanShort(n(v.until) - (await now()))} of paid time is left, and nothing is refunded.`], ok: "Check out", kind: "primary" });
            return sendAs(DC, "dayCareCheckOut", [sl.id], { label: `🚪 Sendling #${sl.serial} home from the Day Care` });
          },
          { icon: "🚪", kind: "primary", fn: "SendlingDayCareFacet.dayCareCheckOut", done: "Checked out", after: () => (redraw(), window.metaSendlings?.refresh?.()) },
        ),
      ],
    });

    // --- the guests -----------------------------------------------------------------------------------------
    const guests = live(async () => {
      const [[ids, total], totals] = await Promise.all([view(DV, "dayCareGuests", [0, 24]), view(DV, "dayCareTotals")]);
      return h(
        "div.stack",
        rewards([
          { icon: "🏡", text: `${n(total)} staying now` },
          { icon: "🤗", text: `${n(totals.pats ?? totals[1])} visit${n(totals.pats ?? totals[1]) === 1 ? "" : "s"} given` },
          { icon: "🪙", text: `${fmtSend(totals.paid ?? totals[2], 0)} paid in all` },
        ]),
        [...ids].length ? h("p.pl-dc-guests", [...ids].map((id) => h("span.chip", `#${serialOf(id)}`))) : h("p.dim", "Nobody's staying right now."),
      );
    });
    const guestsSt = station({
      icon: "🧸",
      title: "The guests",
      desc: "Every Sendling staying now (or whose stay is over and waits for its last tend), and the Day Care's totals.",
      children: [guests],
      actions: [
        verb("Read the guests", "dayCareGuests(start, limit): a page of the guests. Free read.", async () => `${n((await view(DV, "dayCareGuests", [0, 24]))[1])} guests`, { icon: "🧸", kind: "ghost", fn: "SendlingDayCareViewFacet.dayCareGuests", done: "Read", float: (s) => s, floatKind: "info", after: () => guests.redraw() }),
        verb("Read the totals", "dayCareTotals(): check-ins, care visits and SEND paid, all time; the guests now and the refundable SEND held. Free read.", async () => `${n((await view(DV, "dayCareTotals"))[0])} check-ins`, { icon: "📊", kind: "ghost", fn: "SendlingDayCareViewFacet.dayCareTotals", done: "Read", float: (s) => s, floatKind: "info" }),
      ],
    });

    // --- the owner's desk -----------------------------------------------------------------------------------
    const listIn = h("input", { type: "text", value: "12:2500, 24:4000, 72:10000, 168:20000, 336:35000, 720:60000", autocomplete: "off", spellcheck: "false", "aria-label": "Price list", "data-tip": "hours:SEND pairs, comma separated: hours and prices both rising, 1 to 8 stays, 720 hours (30 days) at most, 10,000,000 SEND at most" });
    const refundIn = h("input", { type: "number", min: 0, max: 10000, step: 100, value: "0", "aria-label": "Refund share (basis points)", "data-tip": "0 to 10,000 basis points of each new payment held back for an early check-out's refund (0: none)" });
    const parseList = () => {
      const pairs = String(listIn.value).split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.split(":").map((y) => y.trim().replace(/[_ ]/g, "")));
      if (!pairs.length || pairs.some((p) => p.length !== 2 || !/^\d+$/.test(p[0]) || !/^\d+$/.test(p[1]))) throw refuse("Write the list as hours:SEND pairs, like 12:2500, 24:4000.");
      return [pairs.map((p) => Number(p[0])), pairs.map((p) => BigInt(p[1]) * 10n ** 18n)];
    };
    const ownerSt = station({
      icon: "📋",
      title: "Prices and refunds",
      desc: "The stays on offer (hours and SEND, both strictly rising: a longer stay always costs more; at most 8 stays, 30 days and 10,000,000 SEND each), and the share of each new payment held for an early check-out's refund. Stays already paid for keep their terms.",
      tags: [ownerTag],
      children: [h("label.field", "Price list (hours:SEND)", listIn), h("label.field", "Refund share (bps)", refundIn)],
      actions: [
        verb("Set the price list", "dayCareAdminSetPrices(hours[], prices[]): only the diamond's owner.", () => sendAs(DA, "dayCareAdminSetPrices", parseList(), { label: "📋 The Day Care's price list" }), { icon: "📋", kind: "ghost", fn: "SendlingDayCareAdminFacet.dayCareAdminSetPrices", done: "Prices set", after: () => prices.redraw() }),
        verb("Set the refund share", "dayCareAdminSetRefund(bps): only the diamond's owner. 0 means no refunds.", () => sendAs(DA, "dayCareAdminSetRefund", [Math.max(0, Math.min(10000, Math.floor(n(refundIn.value))))], { label: "↩️ The Day Care's refund share" }), { icon: "↩️", kind: "ghost", fn: "SendlingDayCareAdminFacet.dayCareAdminSetRefund", done: "Refund share set", after: () => prices.redraw() }),
      ],
    });

    root.append(rhBar(ctx, cleanups), grid(staySt, checkInSt, checkOutSt, guestsSt), fold("👑 Owner's desk", "the price list and refunds", "Only the diamond's owner may; anyone may try and see the refusal.", ownerSt));
    const redraw = () => (board.redraw(), prices.redraw(), guests.redraw());
    cleanups.push(onRh(redraw));
    G.refreshers.add(redraw);
    return () => cleanups.forEach((f) => f());
  },
};
