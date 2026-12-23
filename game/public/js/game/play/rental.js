// Borrow a Buddy (module rental, group Sendlings): rent out the PLAY of a Sendling, never its ownership.
// The Sendling waits in the rental escrow from listing to the end; the renter plays it for the period, and the
// Fuel it earns meanwhile (and only that) is shared between the lister, the renter and a partner.
//   The buddy board     open listings and running rentals: take one (its terms restated), or see who plays what
//   Lend your buddy     a Sendling you hold, listed with an upfront price, a period, the Fuel split and who may rent
//   Your rentals        yours as lister or renter: claim the Fuel shares, end it, offer or accept an extension, cancel
//   The share box       shares paid while your Send ID had no wallet: collect them
//   The rental office   any listing by number, a Sendling's rental, the limits and the totals
//   👑 Owner's desk      the cap, the grace, taking down an open listing, strays in the escrow
// Every verb is one real call on the chain. Without the Sendlings module in this world nothing can be listed yet:
// the stations say so instead of pretending.
import { parseUnits } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { SIGN_UP, isGuest } from "../../engine/guest.js";
import { eventOf, fmtSend, isOwner, live, refuse, span } from "../../screens/kit.js";
import { ensureSend, hasModule, now, tryView } from "../../screens/farms/common.js";
import { burst, floatText } from "../../engine/juice.js";
import { grid, presets, rewards, say, stat, station, verb } from "../../engine/ui-game.js";
import { RH, rhJoined } from "../../sendrh/rh.js";
import { travelsSlot } from "./travels.js";

const SENDY = 1;
const DAY = 86_400;
const STATUS = ["—", "Open", "Running", "Ended", "Canceled"];
const WHY = ["You may take it", "It isn't open", "It's your own", "It's reserved for someone else", "You run as many rentals as the cap allows", "This world has no Sendlings module yet", "Your Send ID is read-only for now", "Borrow a Buddy is paused", "You need a Send ID", "You rented it last time: a relisted Sendling waits in rental escrow for a different renter (its lister stops relisting any time)"];
/** What auto-relist does (#51 of the f4d8199 check): it never brings the Sendling home between renters. */
const RELIST_TIP = "After a full period it is listed again on the same terms and stays in the rental escrow: it comes home only when you stop relisting (Stop relisting, rentalSetAutoRelist) or cancel the open listing. A listing reserved for one Send ID or a squad is never relisted: it comes back to you.";
const isReserved = (t) => Boolean(BigInt(t.reservedFor ?? 0) || BigInt(t.reservedSquad ?? 0));
const SENDLING_COLLECTION = 7_777_777n;
const st = { chat: null };
const chat = (text) => st.chat && clear(st.chat, say(SENDY, text));
const fold = (title, sub, tip, ...stations) => h("details.pl-bazaar-fold", h("summary", { "data-tip": tip }, h("span.display", title), h("small", sub)), grid(...stations));

/** Sendling #serial's ledger id (LibSendlingIds.sendlingId: a drop id in the reserved collection 7,777,777). */
export const sendlingId = (serial) => (6n << 248n) | (SENDLING_COLLECTION << 64n) | BigInt(serial);
const serialOf = (id) => BigInt(id) & ((1n << 64n) - 1n);
const nameOf = (id) => `Sendling #${serialOf(id)}`;
const send = (input, what) => {
  const v = String(input.value || "0").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`${what}: "${input.value}" is not an amount`);
  return parseUnits(v, 18);
};
const whole = (input, what, min = 0n) => {
  const v = String(input.value || "").trim();
  if (!/^\d+$/.test(v) || BigInt(v) < min) throw refuse(`${what}: type a whole number${min ? ` from ${min}` : ""}`);
  return BigInt(v);
};
const field = (label, input, tip) => h("label.field", { "data-tip": tip }, label, input);
const num = (attrs) => h("input", { type: "number", min: 0, step: 1, ...attrs });

/** The player's Send ID (0 for none). */
const myId = async () => BigInt((await tryView("RhAccountsViewFacet", "rhAccountOf", [me()], 0n)) ?? 0n);

/** A listing's terms as rentalTake must restate them. */
const termsOf = (v) => ({
  upfront: BigInt(v.terms.upfront),
  period: Number(v.terms.period),
  split: [...v.terms.split].map(Number),
  partner: BigInt(v.terms.partner),
  payout: BigInt(v.terms.payout),
  reservedFor: BigInt(v.terms.reservedFor),
  reservedSquad: BigInt(v.terms.reservedSquad),
  autoRelist: Boolean(v.terms.autoRelist),
});
const splitText = (t) => `Fuel ${t.split[0]}% lister · ${t.split[1]}% renter${Number(t.split[2]) ? ` · ${t.split[2]}% partner #${t.partner}` : ""}`;
const reservedText = (t) => (BigInt(t.reservedFor) ? `only Send ID #${t.reservedFor}` : BigInt(t.reservedSquad) ? `only members of Send Squad #${t.reservedSquad}` : "open to anyone");

export default {
  hostWho: "sendy",
  host: () => (hasModule("sendling") ? "Borrow a Buddy! Lend your Sendling's play for a while, or borrow someone else's. Nobody hands over ownership: it waits in the rental escrow and comes back at the end." : "Borrow a Buddy is open, but this world has no Sendlings yet. Once the Sendlings module is cut in, every Sendling can be lent here."),
  intro: [
    { who: "sendy", text: "Here you rent out the PLAY of a Sendling, never the Sendling itself. It waits in the rental escrow from the moment you list it until the rental ends." },
    { who: "sendy", text: "The renter pays your upfront price straight to you, no fee, and plays it for the period. The Fuel it earns meanwhile is shared the way you set: you, the renter, and a partner if you name one." },
    { who: "sendy", text: "Only Fuel earned DURING the rental is shared. What your Sendling had before stays yours." },
    { who: "sendy", text: "Its outfit stays as you left it: what a Sendling wears goes with it, and the wardrobe never lets a renter change a rented Sendling's clothes." },
  ],

  /** A badge: Fuel waiting to be shared out in a rental of yours, or shares waiting in the share box. */
  async ready() {
    const id = await myId().catch(() => 0n);
    if (!id) return null;
    const owed = BigInt((await tryView("RentalViewFacet", "rentalOwedOf", [id], 0n)) ?? 0n);
    if (owed > 0n) return { count: 1, text: `${fmtSend(owed)} of Fuel shares wait in the share box` };
    const [ids] = (await tryView("RentalViewFacet", "rentalsOf", [id, 0n], [[], 0n])) ?? [[]];
    for (const rid of ids) {
      const [earned] = (await tryView("RentalViewFacet", "rentalPending", [rid], [0n])) ?? [0n];
      if (BigInt(earned) > 0n) return { count: 1, text: "Fuel earned in a rental of yours: claim the shares" };
    }
    return null;
  },

  play(root) {
    st.chat = h("div.pl-rental-chat", { "aria-live": "polite" });
    root.append(grid(board(), lend(), mine(), shareBox(), office(), fold("👑 Owner's desk", "the cap, the grace, take-downs, strays", "Levers only the diamond's owner may pull; anyone else is refused", desk())));
  },
};

// --- the buddy board: every open listing and running rental -----------------------------------------
function board() {
  const body = live(async () => {
    const [cfg, page, id] = await Promise.all([view("RentalViewFacet", "rentalConfig"), view("RentalViewFacet", "rentalActive", [0n, 30n]), myId()]);
    const t = await now();
    const rows = [];
    for (const v of page) {
      const terms = v.terms;
      const open = Number(v.status) === 1;
      let take = null;
      if (open) {
        const [ok, why] = id ? await view("RentalViewFacet", "rentalCanTake", [v.id, id]) : [false, 8];
        take = verb(
          `Borrow for ${fmtSend(terms.upfront)}`,
          `rentalTake: restates every term of listing #${v.id} and pays ${fmtSend(terms.upfront)} straight to the lister's wallet; you play ${nameOf(v.sendlingId)} for ${span(Number(terms.period))}.${ok ? "" : ` Right now: ${WHY[Number(why)]}.`}`,
          async () => {
            await ensureSend(BigInt(terms.upfront));
            return sendAs("RentalFacet", "rentalTake", [v.id, termsOf(v)], { label: `Borrow ${nameOf(v.sendlingId)}` });
          },
          { icon: "🤝", fn: "RentalFacet.rentalTake", xp: 20, sound: "coin", done: "Borrowed!", after: (r, b) => (burst(b, { kind: "hearts", count: 20 }), chat(`${nameOf(v.sendlingId)} is yours to play until the period ends. Have fun, and look after it.`)), kind: ok ? "primary" : "ghost" },
        );
      }
      rows.push(
        h(
          "li.pl-rental-row",
          h("b", `#${v.id} · ${nameOf(v.sendlingId)}`),
          h("span.chip", STATUS[Number(v.status)]),
          h("small", open ? `${fmtSend(terms.upfront)} upfront · ${span(Number(terms.period))} · ${splitText(terms)} · ${reservedText(terms)}${terms.autoRelist && !isReserved(terms) ? " · relists itself after a full period (stays in escrow)" : ""}` : `played by Send ID #${v.renter} · ${Number(v.until) > t ? `${span(Number(v.until) - t)} left` : "period over"}`),
          open ? travelsSlot(v.sendlingId) : null,
          take,
        ),
      );
    }
    return h(
      "div.stack",
      h("div.row", stat({ label: "Listed and running", value: String(cfg.activeCount), icon: "🧸", tip: "rentalActiveCount: open listings and running rentals now" }), stat({ label: "Rentals taken", value: String(cfg.taken), icon: "🤝", tip: "rentalConfig: rentals ever taken" }), stat({ label: "Fuel shared", value: fmtSend(cfg.fuelSplit), icon: "⛽", tip: "rentalConfig: Fuel shared out by rentals, all time" })),
      cfg.sendlingsLive ? null : h("p.mute", "No Sendlings module serves this world yet, so nothing can be listed or taken (rentalConfig.sendlingsLive)."),
      rows.length ? h("ol.pl-rental-list", rows) : h("p.mute", "No Sendling is up for rent right now."),
      h("div.station-actions", verb("Count them", "rentalActiveCount: how many listings are open or running", async () => (await view("RentalViewFacet", "rentalActiveCount"), true), { icon: "🔢", kind: "ghost", fn: "RentalViewFacet.rentalActiveCount", xp: 2, done: "Counted" }), verb("Read the board", "rentalActive: the open and running rentals, a page at a time", async () => (await view("RentalViewFacet", "rentalActive", [0n, 30n]), true), { icon: "📋", kind: "ghost", fn: "RentalViewFacet.rentalActive", xp: 2, done: "Board read" })),
    );
  });
  return station({ icon: "🧸", title: "The buddy board", desc: "Sendlings up for rent, and the ones being played by someone else right now. Taking one means restating its terms exactly, so a lister can't swap them under you.", wide: true, glow: true, children: [body, st.chat] });
}

// --- lend your buddy ----------------------------------------------------------------------------------
function lend() {
  const serial = num({ min: 1, value: "1", "aria-label": "Sendling number" });
  // (it starts on the one you play as)
  if (rhJoined()) view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).then((id) => BigInt(id) && serial.value === "1" && (serial.value = String(serialOf(id)))).catch(() => {});
  const upfront = h("input", { type: "text", inputmode: "decimal", value: "1000", "aria-label": "Upfront SEND" });
  const days = num({ min: 1, max: 30, value: "7", "aria-label": "Days" });
  const sl = num({ max: 100, value: "70", "aria-label": "Lister's share" });
  const sr = num({ max: 100, value: "30", "aria-label": "Renter's share" });
  const sp = num({ max: 100, value: "0", "aria-label": "Partner's share" });
  const partner = num({ value: "0", "aria-label": "Partner Send ID" });
  const payout = num({ value: "0", "aria-label": "Payout Send ID" });
  const reservedFor = num({ value: "0", "aria-label": "Reserved for Send ID" });
  const reservedSquad = num({ value: "0", "aria-label": "Reserved for Send Squad" });
  const relist = h("input", { type: "checkbox", "aria-label": "Relist at the end" });
  const terms = () => {
    const d = whole(days, "Days", 1n);
    if (d > 30n) throw refuse("A rental runs at most 30 days");
    const split = [whole(sl, "Your share"), whole(sr, "The renter's share"), whole(sp, "The partner's share")].map(Number);
    if (split[0] + split[1] + split[2] !== 100) throw refuse("The three shares add up to 100");
    return { upfront: send(upfront, "Upfront"), period: Number(d) * DAY, split, partner: whole(partner, "Partner"), payout: whole(payout, "Payout"), reservedFor: whole(reservedFor, "Reserved Send ID"), reservedSquad: whole(reservedSquad, "Reserved squad"), autoRelist: relist.checked };
  };
  return station({
    icon: "🎁",
    title: "Lend your buddy",
    desc: "List an adopted Sendling you hold (not a sealed Toy Box): it moves into the rental escrow, wearing its outfit, until you cancel or the rental ends. The renter can never change what it wears (the wardrobe refuses). Split the Fuel it earns during the rental between you, the renter and a partner (the shares add up to 100).",
    children: [
      h("div.row", field("Sendling #", serial, "Which of your Sendlings (its number)"), field("Upfront SEND", upfront, "Paid by the renter straight to your wallet when they take it; 0 is fine"), field("Days", days, "How long the rental runs: 1 to 30 days")),
      presets(days, [["1 day", "1"], ["3 days", "3"], ["A week", "7"], ["30 days", "30"]]),
      h("div.row", field("Your %", sl, "Your share of the Fuel it earns during the rental"), field("Renter %", sr, "The renter's share"), field("Partner %", sp, "A partner's share (needs a partner Send ID)")),
      h("div.row", field("Partner Send ID", partner, "Who gets the partner share (0: nobody)"), field("Payout Send ID", payout, "Where your share goes (0: your own Send ID)")),
      h("div.row", field("Only Send ID", reservedFor, "Reserve it for one Send ID (0: anyone)"), field("Only Squad", reservedSquad, "Or for the verified members of one Send Squad (0: anyone)"), h("label.field", { "data-tip": RELIST_TIP }, "Relist at the end", relist)),
    ],
    actions: [
      verb("List it for rent", "rentalList: moves your Sendling into the rental escrow on these terms. It earns XP once per Sendling (game.rental.list).", () => {
        const t = terms();
        if (t.autoRelist && isReserved(t)) throw refuse("A listing reserved for a Send ID or a squad is never relisted (it comes back to you at the end): untick “Relist at the end”.");
        return sendAs("RentalFacet", "rentalList", [sendlingId(whole(serial, "Sendling #", 1n)), t], { label: "List a Sendling for rent" });
      }, {
        icon: "🎁", big: true, fn: "RentalFacet.rentalList", xp: 15, sound: "coin", done: "Listed",
        after: (r, b) => {
          const e = eventOf(r, "RentalListed");
          if (e) floatText(b, `Listing #${e.rentalId}`, { kind: "gain" });
          chat("Listed! It waits in the rental escrow. Nobody can sell it or take it while it's there.");
        },
      }),
    ],
  });
}

// --- your rentals --------------------------------------------------------------------------------------
function mine() {
  const extDays = num({ min: 1, max: 30, value: "3", "aria-label": "Extra days" });
  const extPrice = h("input", { type: "text", inputmode: "decimal", value: "0", "aria-label": "Extension price" });
  const body = live(async () => {
    const id = await myId();
    if (!id) return h("p.mute", isGuest() ? `${SIGN_UP} (no wallet) to list or borrow a Sendling.` : "Get a Send ID at the ID Office to list or borrow a Sendling.");
    const [ids] = await view("RentalViewFacet", "rentalsOf", [id, 0n]);
    const live_ = await view("RentalViewFacet", "rentalLiveOf", [id]);
    const t = await now();
    const cards = [];
    for (const rid of ids) {
      const v = await view("RentalViewFacet", "rentalGet", [rid]);
      const lister = BigInt(v.lister) === id;
      const renter = BigInt(v.renter) === id;
      const running = Number(v.status) === 2;
      const acts = [];
      if (!running && lister)
        acts.push(verb("Take it back", "rentalCancel: cancels the open listing; the Sendling goes back to the wallet it came from (works while paused)", () => sendAs("RentalFacet", "rentalCancel", [rid], { label: `Cancel listing #${rid}` }), { icon: "↩️", kind: "ghost", fn: "RentalFacet.rentalCancel", xp: 3, done: "Back home" }));
      if (lister && (running || Number(v.status) === 1)) {
        const on = !!v.terms.autoRelist;
        if (!isReserved(v.terms)) acts.push(verb(on ? "Stop relisting" : "Relist after each rental", `rentalSetAutoRelist(${rid}, ${!on}): ${on ? "when this rental ends, the Sendling comes home" : "after a full period ends (never an early end, and never your own end), it lists itself again on the same terms and stays in the rental escrow until you stop relisting; that renter can't take the relisting"}. Also while it runs.`, () => sendAs("RentalFacet", "rentalSetAutoRelist", [rid, !on], { label: `${on ? "Stop" : "Start"} relisting #${rid}` }), { icon: on ? "⏹️" : "🔁", kind: "ghost", fn: "RentalFacet.rentalSetAutoRelist", xp: 2, done: on ? "It comes home after this one" : "It relists itself" }));
      }
      if (running) {
        const [earned, toL, toR, toP] = await view("RentalViewFacet", "rentalPending", [rid]);
        acts.push(verb(`Share out ${fmtSend(earned)}`, `rentalClaim: shares the Fuel earned since the last claim: ${fmtSend(toL)} to the lister's payout, ${fmtSend(toR)} to the renter, ${fmtSend(toP)} to the partner`, () => sendAs("RentalFacet", "rentalClaim", [rid], { label: `Claim rental #${rid}` }), { icon: "⛽", fn: "RentalFacet.rentalClaim", xp: 5, sound: "coin", done: "Shared out", fly: { icon: "⛽", to: "#hud-send" } }));
        const canEnd = renter || (lister && t >= Number(v.until)) || t >= Number(v.endableBy);
        acts.push(verb(renter ? "End it now" : "End it", `rentalEnd: the renter ends it any time (no refund), the lister once the period is over, anyone once the grace is over. Shares out what's left and brings the Sendling home${v.terms.autoRelist && !isReserved(v.terms) ? " (after a full period ended by the renter or anyone, it lists itself again and stays in escrow; never after an early end or your own)" : ""}.${canEnd ? "" : ` Not yet: ${span(Number(lister ? v.until : v.endableBy) - t)} to go.`}`, () => sendAs("RentalFacet", "rentalEnd", [rid], { label: `End rental #${rid}` }), { icon: "🏁", kind: canEnd ? "primary" : "ghost", fn: "RentalFacet.rentalEnd", xp: 5, done: "Ended" }));
        if (lister)
          acts.push(verb("Offer more time", `rentalExtendOffer: offers the renter the extra days for the price below, open for a day; 0 days withdraws an offer`, () => sendAs("RentalFacet", "rentalExtendOffer", [rid, Number(whole(extDays, "Extra days")) * DAY, send(extPrice, "Price"), BigInt(t + DAY)], { label: `Offer to extend #${rid}` }), { icon: "⏳", kind: "ghost", fn: "RentalFacet.rentalExtendOffer", xp: 3, done: "Offer made" }));
        if (renter && Number(v.extPeriod))
          acts.push(verb(`Accept ${span(Number(v.extPeriod))} more for ${fmtSend(v.extPrice)}`, "rentalExtendAccept: restates the lister's offer and pays its price to the lister's wallet; the rental runs longer", async () => {
            await ensureSend(BigInt(v.extPrice));
            return sendAs("RentalFacet", "rentalExtendAccept", [rid, Number(v.extPeriod), BigInt(v.extPrice)], { label: `Extend rental #${rid}` });
          }, { icon: "✅", fn: "RentalFacet.rentalExtendAccept", xp: 5, done: "Extended" }));
      }
      cards.push(
        h(
          "div.card",
          h("b", `#${rid} · ${nameOf(v.sendlingId)} · ${STATUS[Number(v.status)]}`),
          h("small", `${lister ? "You lend it" : "You borrow it"} · ${splitText(v.terms)}${running ? ` · ${Number(v.until) > t ? `${span(Number(v.until) - t)} left` : "period over"}` : ""}`),
          rewards([{ icon: "⛽", text: `shared so far: ${fmtSend(v.toLister)} lister · ${fmtSend(v.toRenter)} renter · ${fmtSend(v.toPartner)} partner` }]),
          h("div.station-actions", acts),
        ),
      );
    }
    return h("div.stack", h("small.mute", `You run ${live_} rental${Number(live_) === 1 ? "" : "s"} as renter (rentalLiveOf).`), cards.length ? cards : h("p.mute", "No listing or rental of yours is open."));
  });
  return station({ icon: "🎒", title: "Your rentals", desc: "Every listing and rental of your Send ID: share out the Fuel any time, end it, take back a listing nobody took, and agree more time.", children: [h("div.row", field("Extra days", extDays, "For an offer to extend"), field("Price SEND", extPrice, "What the renter pays for the extra days (0 is fine)")), body] });
}

// --- the share box ---------------------------------------------------------------------------------------
function shareBox() {
  const body = live(async () => {
    const id = await myId();
    const owed = id ? await view("RentalViewFacet", "rentalOwedOf", [id]) : 0n;
    return h(
      "div.stack",
      stat({ label: "Waiting for you", value: fmtSend(owed), icon: "📦", tip: "rentalOwedOf: Fuel shares paid while your Send ID had no wallet; they wait in the escrow" }),
      h("div.station-actions", verb("Collect", "rentalCollect: pays your waiting shares to the wallet you sign with (it must be linked to your Send ID)", () => sendAs("RentalFacet", "rentalCollect", [], { label: "Collect rental shares" }), { icon: "📦", fn: "RentalFacet.rentalCollect", xp: 5, sound: "coin", done: "Collected", fly: { icon: "🪙", to: "#hud-send" }, kind: BigInt(owed) > 0n ? "primary" : "ghost" })),
    );
  });
  return station({ icon: "📦", title: "The share box", desc: "A Send ID with no wallet (an email account) still gets its Fuel shares: they wait here until it links one and collects.", children: [body] });
}

// --- the rental office ------------------------------------------------------------------------------------
function office() {
  const rid = num({ min: 1, value: "1", "aria-label": "Listing number" });
  const serial = num({ min: 1, value: "1", "aria-label": "Sendling number" });
  const found = h("div.stack", { "aria-live": "polite" });
  const body = live(async () => {
    const [count, cfg] = await Promise.all([view("RentalViewFacet", "rentalCount"), view("RentalViewFacet", "rentalConfig")]);
    return h(
      "div.row",
      stat({ label: "Listings ever", value: String(count), icon: "🗂️", tip: "rentalCount" }),
      stat({ label: "Cap per Send ID", value: String(cfg.maxLive), icon: "🧮", tip: "rentalConfig.maxLive: the most rentals one Send ID runs at once" }),
      stat({ label: "Grace", value: span(Number(cfg.grace)), icon: "⏱️", tip: "rentalConfig.grace: after a period, only the renter and lister may end it for this long" }),
      stat({ label: "Upfront paid", value: fmtSend(cfg.upfrontPaid), icon: "💸", tip: "rentalConfig.upfrontPaid: all time, straight to listers" }),
    );
  });
  return station({
    icon: "🏢",
    title: "The rental office",
    desc: "Look up any listing by its number, or which rental a Sendling is in, and whether you may take it.",
    children: [body, h("div.row", field("Listing #", rid, "A listing's number"), field("Sendling #", serial, "A Sendling's number")), found],
    actions: [
      verb("Look it up", "rentalGet: one listing or rental, every field", async () => {
        const v = await view("RentalViewFacet", "rentalGet", [whole(rid, "Listing #", 1n)]);
        clear(found, Number(v.status) ? h("span.chip", `#${v.id}: ${nameOf(v.sendlingId)}, ${STATUS[Number(v.status)]}, lister #${v.lister}${Number(v.renter) ? `, renter #${v.renter}` : ""}`) : h("span.chip", "No such listing"));
        return true;
      }, { icon: "🔎", kind: "ghost", fn: "RentalViewFacet.rentalGet", xp: 3, done: "Found" }),
      verb("Which rental is it in?", "rentalOfSendling: the open or running rental a Sendling is in (0: none)", async () => {
        const r = await view("RentalViewFacet", "rentalOfSendling", [sendlingId(whole(serial, "Sendling #", 1n))]);
        clear(found, h("span.chip", BigInt(r) ? `Sendling #${serial.value} is in listing #${r}` : `Sendling #${serial.value} is in no rental`));
        return true;
      }, { icon: "🧸", kind: "ghost", fn: "RentalViewFacet.rentalOfSendling", xp: 3, done: "Checked" }),
      verb("May I take it?", "rentalCanTake: whether your Send ID may take the listing now, and why not", async () => {
        const [ok, why] = await view("RentalViewFacet", "rentalCanTake", [whole(rid, "Listing #", 1n), await myId()]);
        clear(found, h("span.chip", ok ? "Yes: take it at the buddy board" : WHY[Number(why)]));
        return true;
      }, { icon: "❓", kind: "ghost", fn: "RentalViewFacet.rentalCanTake", xp: 3, done: "Answered" }),
      verb("Read the rules", "rentalConfig: the limits and the totals", async () => (await view("RentalViewFacet", "rentalConfig"), true), { icon: "📜", kind: "ghost", fn: "RentalViewFacet.rentalConfig", xp: 2, done: "Read" }),
      verb("My rentals, listed", "rentalsOf + rentalLiveOf + rentalOwedOf + rentalPending: what your Send ID lends, borrows and is owed", async () => {
        const id = await myId();
        const [ids] = await view("RentalViewFacet", "rentalsOf", [id, 0n]);
        await view("RentalViewFacet", "rentalLiveOf", [id]);
        await view("RentalViewFacet", "rentalOwedOf", [id]);
        if (ids.length) await view("RentalViewFacet", "rentalPending", [ids[0]]);
        return true;
      }, { icon: "🎒", kind: "ghost", fn: ["RentalViewFacet.rentalsOf", "RentalViewFacet.rentalLiveOf", "RentalViewFacet.rentalOwedOf", "RentalViewFacet.rentalPending"], xp: 2, done: "Read" }),
      verb("Count every listing", "rentalCount: listings ever made", async () => (await view("RentalViewFacet", "rentalCount"), true), { icon: "🗂️", kind: "ghost", fn: "RentalViewFacet.rentalCount", xp: 2, done: "Counted" }),
    ],
  });
}

// --- 👑 the owner's desk ------------------------------------------------------------------------------------
function desk() {
  const cap = num({ min: 1, max: 25, value: "3", "aria-label": "Rentals at once" });
  const grace = num({ min: 1, max: 168, value: "24", "aria-label": "Grace in hours" });
  const rid = num({ min: 1, value: "1", "aria-label": "Listing to take down" });
  const sweepId = h("input", { type: "text", value: "2", "aria-label": "Ledger id to sweep" });
  const tip = isOwner() ? "" : " Only the diamond's owner may: anyone else is refused.";
  return station({
    icon: "👑",
    title: "The owner's levers",
    desc: "The cap of rentals one Send ID runs at once (1 to 25), the grace after a period (1 hour to 7 days), taking down an open listing (its Sendling goes home, exactly as the lister's cancel), and strays in the escrow. A running rental and the share box are never touched.",
    children: [h("div.row", field("Rentals at once", cap, "1 to 25"), field("Grace (hours)", grace, "1 to 168"), field("Listing #", rid, "An open listing"), field("Sweep id", sweepId, "A ledger id (2 = SEND)"))],
    actions: [
      verb("Set the limits", `rentalSetConfig: the cap and the grace.${tip}`, () => sendAs("RentalAdminFacet", "rentalSetConfig", [Number(whole(cap, "Cap", 1n)), Number(whole(grace, "Grace", 1n)) * 3600], { label: "Set rental limits" }), { icon: "🧮", kind: "ghost", fn: "RentalAdminFacet.rentalSetConfig", xp: 3, done: "Set" }),
      verb("Take the listing down", `rentalAdminCancel: an open listing only; its Sendling goes back to its holder.${tip}`, () => sendAs("RentalAdminFacet", "rentalAdminCancel", [whole(rid, "Listing #", 1n)], { label: "Take down a listing" }), { icon: "🚫", kind: "ghost", fn: "RentalAdminFacet.rentalAdminCancel", xp: 3, done: "Taken down" }),
      verb("Sweep a stray", `rentalSweepStranded: what reached the escrow outside the rentals, to you (never a rented Sendling or owed SEND).${tip}`, () => sendAs("RentalAdminFacet", "rentalSweepStranded", [BigInt(sweepId.value || "0"), me()], { label: "Sweep the rental escrow" }), { icon: "🧹", kind: "ghost", fn: "RentalAdminFacet.rentalSweepStranded", xp: 3, done: "Swept" }),
    ],
  });
}
