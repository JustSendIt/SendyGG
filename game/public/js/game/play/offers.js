// Bazaar Offers (module offers, Send Frontier): bids on the Bazaar's items, held in escrow until the holder
// accepts, and three ways to buy at the Bazaar's own stalls.
//   Make an offer        bid on one unique item (a hero, gear, a drop NFT, a Sendling), optionally asking a
//                        level, gear, Shine or Frenship of it; or bid a price per unit for a stack
//   Bids for your items  the open offers on an item you hold: what an accept pays to whom, and accept it
//   Your offers          cancel any time; an expired one anyone may refund, always to you
//   Bazaar shortcuts     part of a lot (the rest stays listed at its cut price), several stalls at once, and a
//                        gift bought for another Send ID (the change stays with you)
//   The offers ledger    any offer by number, the totals
//   👑 Owner's desk       take down an offer (its bidder is refunded), strays in the escrow
// Every verb is one real call on the chain.
import { TOKEN, headBlock, parseUnits } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { SIGN_UP, isGuest } from "../../engine/guest.js";
import { eventOf, fmtCur, isOwner, live, refuse, span } from "../../screens/kit.js";
import { ensureSend, now, tryView } from "../../screens/farms/common.js";
import { burst, floatText } from "../../engine/juice.js";
import { grid, presets, rewards, say, stat, station, verb } from "../../engine/ui-game.js";
import { travelsWith } from "./travels.js";
import { isSendlingId } from "../../meta/sendlings/data.js";

const PEPE = 7;
const DAY = 86_400;
const SEND = TOKEN.SEND;
const ETH = TOKEN.ETH;
const STATUS = ["—", "Open", "Filled", "Canceled", "Refunded", "Replaced"];
const ZERO32 = "0x" + "0".repeat(64);
const NONE = { minLevel: 0n, minShine: 0n, minFriendship: 0n, gearHash: ZERO32, outfitHash: ZERO32, minFuel: 0n, pocketHash: ZERO32 };
const st = { chat: null };
const chat = (text) => st.chat && clear(st.chat, say(PEPE, text));
const fold = (title, sub, tip, ...stations) => h("details.pl-bazaar-fold", h("summary", { "data-tip": tip }, h("span.display", title), h("small", sub)), grid(...stations));
const field = (label, input, tip) => h("label.field", { "data-tip": tip }, label, input);
const num = (attrs) => h("input", { type: "number", min: 0, step: 1, ...attrs });
const text = (value, label) => h("input", { type: "text", value, "aria-label": label });
const amount = (input, what) => {
  const v = String(input.value || "0").trim();
  if (!/^\d+(\.\d+)?$/.test(v)) throw refuse(`${what}: "${input.value}" is not an amount`);
  const out = parseUnits(v, 18);
  if (out <= 0n) throw refuse(`${what}: type an amount above zero`);
  return out;
};
const big = (input, what) => {
  const v = String(input.value || "").trim();
  if (!/^\d+$/.test(v)) throw refuse(`${what}: type a number`);
  return BigInt(v);
};
const curOf = (sel) => (sel.value === "eth" ? ETH : SEND);
const myId = async () => BigInt((await tryView("RhAccountsViewFacet", "rhAccountOf", [me()], 0n)) ?? 0n);
const short = (id) => (String(id).length > 14 ? `${String(id).slice(0, 6)}…${String(id).slice(-6)}` : String(id));
/** Pays with ETH sent along when the ledger is short; SEND is topped up from the wallet first. */
async function pay(currency, need) {
  if (BigInt(currency) === SEND) {
    await ensureSend(need);
    return {};
  }
  const have = BigInt((await tryView("LedgerFacet", "balanceOf", [me(), ETH], 0n)) ?? 0n);
  return have >= need ? {} : { value: need - have };
}

export default {
  hostWho: PEPE,
  host: () => "Bazaar Offers! Name your price for anything at the Bazaar, even if nobody's selling it. Your SEND waits in escrow; the holder says yes or it comes back to you.",
  intro: [
    { who: PEPE, text: "Bid on a hero, a piece of gear, a drop NFT or a Sendling, or on a stack of items. The bid sits in escrow until the holder accepts, you cancel, or it expires." },
    { who: PEPE, text: "Only the holder's own wallet can accept: something listed, lent or rented can't be sold from under you. The fee is the Bazaar's own, the same as buying at a stall." },
    { who: PEPE, text: "And at the stalls themselves: buy part of a lot, several stalls at once, or a gift for a friend's Send ID." },
  ],

  /** A badge: an open bid on something the player holds, or an expired bid of theirs to refund. */
  async ready() {
    const id = await myId().catch(() => 0n);
    if (!id) return null;
    const mine = (await tryView("OffersViewFacet", "offersOpenOfBidder", [id], [])) ?? [];
    if (mine.some((o) => o.expired)) return { count: 1, text: "A bid of yours expired: refund it" };
    return null;
  },

  play(root) {
    st.chat = h("div.pl-offers-chat", { "aria-live": "polite" });
    root.append(grid(makeOffer(), bidsForYou(), yours(), shortcuts(), ledgerBook(), fold("👑 Owner's desk", "take-downs and strays", "Levers only the diamond's owner may pull; anyone else is refused", desk())));
  },
};

// --- make an offer ----------------------------------------------------------------------------------------
function makeOffer() {
  const token = text("", "Item id");
  const price = text("1000", "Price");
  const cur = h("select", { "aria-label": "Currency" }, h("option", { value: "send" }, "SEND"), h("option", { value: "eth" }, "ETH"));
  const days = num({ min: 1, max: 365, value: "7", "aria-label": "Days" });
  const minLevel = num({ value: "0", "aria-label": "Minimum level" });
  const minShine = num({ value: "0", "aria-label": "Minimum Shine" });
  const minFriend = num({ value: "0", "aria-label": "Minimum Frenship" });
  const hero = num({ value: "0", "aria-label": "Hero for the gear condition" });
  const minFuel = text("0", "Minimum Fuel");
  const pinOutfit = h("input", { type: "checkbox", "aria-label": "Pin the outfit" });
  const pinPocket = h("input", { type: "checkbox", "aria-label": "Pin the pocket" });
  const goes = h("div.pl-travels-slot", { "aria-live": "polite" });
  const units = num({ min: 1, value: "5", "aria-label": "Units" });
  // #50 of the f4d8199 check: a bid pins what the bidder was SHOWN, never whatever the chain holds when it is sent
  let shown = null; // { id, stage, outfit, pocket, tokens }: the last "What goes with it" read
  token.addEventListener("input", () => ((shown = null), goes.replaceChildren()));
  // R40 of the c0b2dc9 check: a pin ticked for one Sendling (look() ticks them) never carries over to the next item
  token.addEventListener("input", () => ((pinOutfit.checked = false), (pinPocket.checked = false)));
  const hex = (x) => `${String(x).slice(0, 10)}…`;
  // R35: the pins line says what each box pins NOW (it follows the ticks), from what the bidder was shown
  const pinsEl = h("div.pl-offers-pinline");
  const drawPins = () => {
    const s = shown;
    if (!s || s.stage !== 4) return pinsEl.replaceChildren();
    const outfit = !s.outfit ? "unreadable: it can't be pinned" : pinOutfit.checked ? `pinned ${hex(s.outfit)} (${s.pieces} piece${s.pieces === 1 ? "" : "s"})` : s.pieces ? "NOT pinned: the holder may take its pieces off before accepting" : "not pinned (it keeps no pieces now)";
    const pocket = !s.pocket ? "unreadable: it can't be pinned" : pinPocket.checked ? `pinned ${hex(s.pocket)} (${s.tokens} token${s.tokens === 1 ? "" : "s"})` : s.tokens ? "NOT pinned: the holder may empty it before accepting" : "not pinned (it is empty now)";
    pinsEl.replaceChildren(h("small.dim.pl-offers-pins", { "data-tip": "What your bid pins, as the boxes are ticked now: exactly what you see above. If it changes before you bid, the bid is stopped and you look again" }, `Pins as shown: outfit ${outfit} · pocket ${pocket}`));
  };
  pinOutfit.addEventListener("change", drawPins);
  pinPocket.addEventListener("change", drawPins);
  /**
   * Reads what goes with Sendling-collection id `id` and what its pins would be; shows both. T18 of the a00ccec check, as
   * the vault does: every read is made at one block, so what is shown and the hashes a bid pins are one state of the
   * chain (no move lands between them, no cache answers one from another moment), and its stage (U22 of the e099c46
   * check: at every stage) and the hashes are read again at the newest block before they are pinned: a Toy Box or
   * Sendling that changed since asks for another look.
   */
  const look = async (id) => {
    shown = null; // a look that is refused pins nothing, and shows nothing old
    goes.replaceChildren();
    const at = { block: await headBlock() };
    const v = await travelsWith(id, at);
    if (!v) throw refuse("That isn't a Toy Box or Sendling (or this world has no Sendlings).");
    const stageAt = (o) => view("SendlingViewFacet", "sendlingStageOf", [id], undefined, o).then(Number);
    const stage = await stageAt(at);
    const snap = { id, stage, outfit: null, pocket: null, tokens: 0, pieces: 0 };
    const hashes = (o) => Promise.all([view("OffersViewFacet", "offersOutfitHash", [id], undefined, o), view("OffersViewFacet", "offersPocketHash", [id], undefined, o)]);
    const seen = stage === 4 ? await Promise.all([hashes(at), tryView("SendlingPocketFacet", "sendlingPocketOf", [id], [], at), tryView("WardrobeViewFacet", "wardrobeKeptOf", [id], [], at)]) : null;
    // the re-check at the newest block (a read at a block number, never a cached "latest" answer): its stage, whatever it
    // is (a sealed box opened while the bidder looked is no longer what was shown), and a Sendling's two hashes
    const again = { block: await headBlock() };
    const [stageAgain, hashesAgain] = await Promise.all([stageAt(again), seen ? hashes(again) : null]);
    const moved = (a, b) => a[0][0] !== b[0][0] || a[0][1] !== b[0][1] || a[1][0] !== b[1][0] || a[1][1] !== b[1][1];
    if (stageAgain !== stage || (seen && moved(seen[0], hashesAgain))) throw refuse("What goes with it changed while you looked: press “What goes with it” again and check it.");
    if (seen) {
      const [[[oRead, oHash], [pRead, pHash]], list, own] = seen;
      Object.assign(snap, { outfit: oRead ? oHash : null, pocket: pRead ? pHash : null, tokens: [...(list ?? [])].length, pieces: [...(own ?? [])].filter((x) => BigInt(x) !== 0n).length });
      // a Sendling with something in its pocket: pin the pocket unless the bidder unticks it (#50); one that keeps pieces
      // of its own: pin its outfit too (R35 of the c0b2dc9 check), so the default bid gets what it was shown
      if (snap.tokens && snap.pocket) pinPocket.checked = true;
      if (snap.pieces && snap.outfit) pinOutfit.checked = true;
    }
    shown = snap;
    goes.replaceChildren(v, pinsEl);
    drawPins();
    return snap;
  };
  const exp = async () => BigInt((await now()) + Number(big(days, "Days")) * DAY);
  /** The bid's condition; `at` is the block its re-checks read (the newest, never a cached "latest" answer: T18). */
  const condition = async (at) => {
    const c = { ...NONE, minLevel: big(minLevel, "Level"), minShine: big(minShine, "Shine"), minFriendship: big(minFriend, "Frenship") };
    if (big(hero, "Hero") > 0n) c.gearHash = await view("OffersViewFacet", "offersGearHash", [big(hero, "Hero")]);
    if (String(minFuel.value || "0").trim() !== "0") c.minFuel = amount(minFuel, "Minimum Fuel");
    // a pin is what was shown (#50): read again now (at the newest block, never a cached "latest" answer: T18 of the
    // a00ccec check), and stop if it changed since the bidder looked
    const id = big(token, "Item id");
    if ((pinOutfit.checked || pinPocket.checked) && !isSendlingId(id)) throw refuse("Pins are for a Toy Box or Sendling: untick “Pin its outfit” and “Pin its pocket” to bid on this item.");
    if ((pinOutfit.checked || pinPocket.checked) && (!shown || shown.id !== id)) throw refuse("Look first: press “What goes with it”, so your pins are exactly what you saw.");
    const fresh = pinOutfit.checked || pinPocket.checked ? (at ?? { block: await headBlock() }) : undefined;
    if (pinOutfit.checked) {
      const [readable, hash] = await view("OffersViewFacet", "offersOutfitHash", [id], undefined, fresh);
      if (!readable || !shown.outfit) throw refuse("The wardrobe can't say what this Sendling wears, so its outfit can't be pinned");
      if (hash !== shown.outfit) throw refuse("Its outfit changed since you looked: press “What goes with it” again and check it.");
      c.outfitHash = shown.outfit;
    }
    if (pinPocket.checked) {
      const [readable, hash] = await view("OffersViewFacet", "offersPocketHash", [id], undefined, fresh);
      if (!readable || !shown.pocket) throw refuse("This world can't read the Sendling's pocket, so it can't be pinned");
      if (hash !== shown.pocket) throw refuse("Its pocket changed since you looked: press “What goes with it” again and check it.");
      c.pocketHash = shown.pocket;
    }
    return c;
  };
  return station({
    icon: "📝",
    title: "Make an offer",
    desc: "Bid on one item (paste its ledger id), or a price per unit for a stack. One live offer per item per Send ID: a new one replaces your old one and refunds it at once. A condition (a hero's level and gear; a Sendling's level, Shine, Frenship, outfit, pocket and Fuel) is checked when the holder accepts. Its own pieces, its pocket and its Fuel go with a Sendling when it changes hands (a borrowed copy never does): pin the outfit and the pocket you saw, ask a minimum of Fuel. A bid on a Toy Box or Sendling also holds only while it stays at the stage you bid on (a sealed box stays sealed), and a box being opened takes no bid. On a Sendling you see what goes with it first: the pins are exactly what you were shown.",
    wide: true,
    glow: true,
    children: [
      h("div.row", field("Item id", token, "The ledger id of the item (the Bazaar's stall shows it)"), field("Price", price, "Your whole bid for an item, or the price per unit for a stack"), field("Currency", cur, "SEND or ETH"), field("Days open", days, "A minute to a year")),
      presets(days, [["A day", "1"], ["A week", "7"], ["A month", "30"]]),
      h("div.row", field("Min level", minLevel, "A hero's or Sendling's level, at least (0: any)"), field("Min Shine", minShine, "A Sendling's Shine Score (0: any)"), field("Min Frenship", minFriend, "A Sendling's Frenship (0: any)"), field("Gear as hero #", hero, "Ask for exactly the gear this hero wears now (offersGearHash); 0: any")),
      h("div.row", field("Min Fuel (SEND)", minFuel, "A Sendling's Fuel, its SEND stake, at least when accepted (0: any)"), h("label.field", { "data-tip": "Ask for exactly the pieces this Sendling owns now (offersOutfitHash: its own pieces and Season items; a borrowed copy goes back to its lender, so it never counts)" }, "Pin its outfit", pinOutfit), h("label.field", { "data-tip": "Ask for exactly what its pocket holds now (offersPocketHash): the holder can't empty it, or fill it with junk, before accepting" }, "Pin its pocket", pinPocket), field("Units (stack)", units, "How many units a stack offer wants")),
      goes,
      st.chat,
    ],
    actions: [
      verb("Bid on the item", "offersPlaceItem: your bid moves into the offers escrow until it is accepted, you cancel, or it expires. On a Toy Box or Sendling you see what goes with it first, and the stage it holds at and the outfit and pocket you pin are exactly what you were shown (a change since stops the bid, here or on the chain if it lands while you top up).", async () => {
        const c = curOf(cur);
        const p = amount(price, "Price");
        const id = big(token, "Item id");
        let at; // a Sendling's re-checks: its stage and the pins, read at the newest block (T18 of the a00ccec check)
        if (isSendlingId(id)) {
          if (!shown || shown.id !== id) {
            await look(id);
            throw refuse("Here is what goes with it now (above): check it, then bid again. Your pins will be exactly this.");
          }
          at = { block: await headBlock() };
          const stage = Number(await view("SendlingViewFacet", "sendlingStageOf", [id], undefined, at));
          if (stage === 2) throw refuse("A Toy Box being opened takes no offer: its seed can be known before it settles. Bid once it is opened.");
          // U22 of the e099c46 check: the offer pins the stage the chain holds when it lands (OffersFacet._bidStage), so
          // it must still be the stage this bidder was shown: a box opened, or a Sendling adopted, since the look is refused
          if (stage !== shown.stage) throw refuse("It changed since you looked: press “What goes with it” again");
        }
        const cond = await condition(at);
        st.pinned = cond.outfitHash !== ZERO32 || cond.pocketHash !== ZERO32 ? `pinned: outfit ${cond.outfitHash !== ZERO32 ? hex(cond.outfitHash) : "any"}, pocket ${cond.pocketHash !== ZERO32 ? hex(cond.pocketHash) : "any"}` : "";
        // V19 of the 27fd58f check: the bid names the stage this bidder was shown (0 for an item that is no Toy Box or
        // Sendling), and the facet refuses it unless the item is still at exactly that stage when it lands. So a box
        // opened or adopted during the top-up below (an approve and a deposit, a wallet pop-up each on the testnet) is
        // never bid on, however long that takes.
        const stage = isSendlingId(id) ? shown.stage : 0;
        const expires = await exp();
        const extra = await pay(c, p);
        // and read once more after the top-up, so a change during it is said in words here rather than by the chain
        if (isSendlingId(id) && Number(await view("SendlingViewFacet", "sendlingStageOf", [id], undefined, { block: await headBlock() })) !== stage) throw refuse("It changed since you looked: press “What goes with it” again");
        return sendAs("OffersFacet", "offersPlaceItem", [id, c, p, expires, cond, stage], { label: "Place an item offer", ...extra });
      }, { icon: "📝", big: true, fn: ["OffersFacet.offersPlaceItem", "OffersViewFacet.offersGearHash", "OffersViewFacet.offersOutfitHash", "OffersViewFacet.offersPocketHash"], xp: 10, sound: "coin", done: "Offer placed", after: (r, b) => {
        const e = eventOf(r, "OffersItemPlaced");
        if (e) floatText(b, `Offer #${e.offerId}`, { kind: "gain" });
        const pins = st.pinned ? ` It is ${st.pinned}, exactly as you were shown.` : "";
        chat(e && BigInt(e.replaced) ? `Offer #${e.offerId} is up, and your old offer #${e.replaced} came back to you.${pins}` : `Your offer is up. The holder sees it the next time they look at the item.${pins}`);
      } }),
      verb("What goes with it", "For a Toy Box or Sendling: its stage, Fuel, the pieces it owns (a borrowed copy is not included), the Shine of those, and every token in its pocket by address (sendlingStageOf, sendlingFuelOf, sendlingKeptShineOf, wardrobeKeptOf, wardrobeStateOf, sendlingPocketOf), and the outfit and pocket hashes a pin would ask (offersOutfitHash, offersPocketHash), all read at one block, then its stage and the hashes again at the newest block (if anything changed you are asked to look again): your pins, and the stage your bid holds at, are exactly what this shows. A Sendling that keeps pieces of its own gets its outfit pinned, and one with something in its pocket its pocket, unless you untick them; the line under it says what each box pins now. Free reads.", async () => {
        await look(big(token, "Item id"));
        return true;
      }, { icon: "🔍", kind: "ghost", fn: ["SendlingViewFacet.sendlingStageOf", "SendlingViewFacet.sendlingKeptShineOf", "WardrobeViewFacet.wardrobeKeptOf", "WardrobeViewFacet.wardrobeStateOf", "SendlingPocketFacet.sendlingPocketOf", "OffersViewFacet.offersOutfitHash", "OffersViewFacet.offersPocketHash"], xp: 2, done: "Read" }),
      verb("Bid on a stack", "offersPlaceStack: units × price per unit moves into the escrow; any holder may fill part or all of it", async () => {
        const c = curOf(cur);
        const unit = amount(price, "Price per unit");
        const n = big(units, "Units");
        return sendAs("OffersFacet", "offersPlaceStack", [big(token, "Item id"), n, c, unit, await exp()], { label: "Place a stack offer", ...(await pay(c, unit * n)) });
      }, { icon: "📦", kind: "ghost", fn: "OffersFacet.offersPlaceStack", xp: 10, sound: "coin", done: "Stack offer placed" }),
    ],
  });
}

// --- bids for your items -------------------------------------------------------------------------------------
function bidsForYou() {
  const token = text("", "Item id");
  const fill = num({ min: 1, value: "1", "aria-label": "Units to sell" });
  const list = h("div.stack", { "aria-live": "polite" });
  const show = async () => {
    const id = big(token, "Item id");
    const [count, page] = await Promise.all([view("OffersViewFacet", "offersOpenOfTokenCount", [id]), view("OffersViewFacet", "offersOpenOfToken", [id, 0n, 20n])]);
    const rows = [];
    for (const o of page) {
      const item = Number(o.kind) === 1;
      const q = await view("OffersViewFacet", "offersQuoteAccept", [o.id, item ? 0n : big(fill, "Units")]);
      const [readable, met] = await view("OffersViewFacet", "offersConditionMet", [o.id]);
      const sellIt = item
        ? verb(`Sell for ${fmtCur(o.price, o.currency)}`, `offersAccept: sells it from your own wallet to Send ID #${o.bidder}. You get ${fmtCur(q.sellerGets, o.currency)}; the Bazaar's fee is ${fmtCur(q.fee, o.currency)}.${readable && met ? "" : " Its condition isn't met now: the accept would be refused."}`, () => sendAs("OffersFacet", "offersAccept", [o.id, o.tokenId, o.currency, o.price], { label: `Accept offer #${o.id}` }), { icon: "🤝", fn: "OffersFacet.offersAccept", xp: 15, sound: "coin", done: "Sold", fly: { icon: "🪙", to: "#hud-send" }, after: (r, b) => burst(b, { kind: "coins", count: 24 }) })
        : verb(`Sell ${fill.value} for ${fmtCur(q.price, o.currency)}`, `offersAcceptStack: sells that many units from your own wallet to Send ID #${o.bidder}; the rest of the bid stays open. You get ${fmtCur(q.sellerGets, o.currency)}.`, () => sendAs("OffersFacet", "offersAcceptStack", [o.id, big(fill, "Units"), o.price], { label: `Fill offer #${o.id}` }), { icon: "🤝", fn: "OffersFacet.offersAcceptStack", xp: 15, sound: "coin", done: "Sold" });
      rows.push(h("li", h("b", `#${o.id} from Send ID #${o.bidder}`), h("small", `${item ? fmtCur(o.price, o.currency) : `${o.amount} wanted at ${fmtCur(o.price, o.currency)} each`} · ${o.expired ? "expired" : "open"}${readable ? (met ? "" : " · condition not met") : " · condition unreadable"}`), sellIt));
    }
    clear(list, h("small.mute", `${count} open offer${Number(count) === 1 ? "" : "s"} on ${short(id)}`), rows.length ? h("ol", rows) : h("p.mute", "No bids on it."));
    return true;
  };
  return station({
    icon: "💌",
    title: "Bids for your items",
    desc: "Paste the id of something you hold to see every open bid on it, what accepting pays to whom (the Bazaar's fee and the bidder's referrer, as at a stall), and whether its condition is met.",
    children: [h("div.row", field("Item id", token, "A ledger id you hold"), field("Units to sell", fill, "For a stack offer")), list],
    actions: [verb("Show the bids", "offersOpenOfToken + offersQuoteAccept + offersConditionMet: the bids on it and what each would pay", show, { icon: "💌", fn: ["OffersViewFacet.offersOpenOfToken", "OffersViewFacet.offersOpenOfTokenCount", "OffersViewFacet.offersQuoteAccept", "OffersViewFacet.offersConditionMet"], xp: 3, done: "Bids read" })],
  });
}

// --- your offers -------------------------------------------------------------------------------------------
function yours() {
  const body = live(async () => {
    const id = await myId();
    if (!id) return h("p.mute", isGuest() ? `${SIGN_UP} (no wallet) to place offers.` : "Get a Send ID at the ID Office to place offers.");
    const page = await view("OffersViewFacet", "offersOpenOfBidder", [id]);
    const live_ = page.length ? await view("OffersViewFacet", "offersLiveItemOffer", [id, page[0].tokenId]) : 0n;
    const rows = page.map((o) =>
      h(
        "li",
        h("b", `#${o.id}${BigInt(live_) === BigInt(o.id) ? " (live)" : ""} · ${short(o.tokenId)}`),
        h("small", `${Number(o.kind) === 1 ? fmtCur(o.price, o.currency) : `${o.amount} left at ${fmtCur(o.price, o.currency)} each, ${o.filled} bought`} · ${o.expired ? "expired" : `${span(Number(o.expiresAt) - Math.floor(Date.now() / 1000))} left`}`),
        o.expired
          ? verb("Refund it", "offersRefund: an expired bid goes back to the wallet that paid it (anyone may do this)", () => sendAs("OffersFacet", "offersRefund", [o.id], { label: `Refund offer #${o.id}` }), { icon: "↩️", fn: "OffersFacet.offersRefund", xp: 3, done: "Refunded" })
          : verb("Cancel", "offersCancel: takes the bid back to the wallet that paid it (works while paused)", () => sendAs("OffersFacet", "offersCancel", [o.id], { label: `Cancel offer #${o.id}` }), { icon: "✖️", kind: "ghost", fn: "OffersFacet.offersCancel", xp: 3, done: "Canceled" }),
      ),
    );
    return h("div.stack", rows.length ? h("ol", rows) : h("p.mute", "You have no open offers."), h("div.station-actions", verb("Read my offers", "offersOpenOfBidder + offersLiveItemOffer: your open bids, and which is your live one on an item", async () => (await view("OffersViewFacet", "offersOpenOfBidder", [id]), true), { icon: "📒", kind: "ghost", fn: ["OffersViewFacet.offersOpenOfBidder", "OffersViewFacet.offersLiveItemOffer"], xp: 2, done: "Read" })));
  });
  return station({ icon: "📒", title: "Your offers", desc: "Your open bids. Cancel one any time; once one expires, anyone may refund it, and the money always comes back to you.", children: [body] });
}

// --- Bazaar shortcuts -----------------------------------------------------------------------------------------
function shortcuts() {
  const listing = num({ min: 1, value: "1", "aria-label": "Listing" });
  const units = num({ min: 1, value: "1", "aria-label": "Units" });
  const many = text("1,2", "Listings");
  const friend = num({ min: 1, value: "1", "aria-label": "Friend's Send ID" });
  const out = h("div.stack", { "aria-live": "polite" });
  return station({
    icon: "🛍️",
    title: "Bazaar shortcuts",
    desc: "Buy at the Bazaar's own stalls: part of a lot (the rest stays listed, its price cut in proportion), up to ten stalls at once (all or none), or one stall as a gift for another Send ID. Each pays exactly what a buy at the stall pays.",
    children: [h("div.row", field("Listing #", listing, "A Bazaar listing"), field("Units", units, "How many of a lot"), field("Listings", many, "For a batch: listing numbers, commas between"), field("Friend's Send ID", friend, "Who the gift goes to")), out],
    actions: [
      verb("Buy part of the lot", "offersBuyPart: the units for their share of the lot's price (rounded up for you, so the rest is listed at its exact share); the rest stays at the stall", async () => {
        const id = big(listing, "Listing #");
        const n = big(units, "Units");
        const q = await view("OffersViewFacet", "offersQuotePart", [id, n, me()]);
        const l = await view("BazaarViewFacet", "bazaarListing", [id]);
        clear(out, rewards([{ icon: "🧾", text: `${n} for ${fmtCur(q.cost, l.currency)} (${fmtCur(q.unitPrice, l.currency)} each); ${q.restAmount} stay listed at ${fmtCur(q.restPrice, l.currency)}` }]));
        return sendAs("OffersBuyFacet", "offersBuyPart", [id, n, q.unitPrice], { label: `Buy part of listing #${id}`, ...(await pay(l.currency, q.cost)) });
      }, { icon: "✂️", fn: ["OffersBuyFacet.offersBuyPart", "OffersViewFacet.offersQuotePart"], xp: 10, sound: "coin", done: "Bought" }),
      verb("Buy them all", "offersBuyMany: each stall exactly as a buy there, at no more than its price now; if one is gone, none is bought", async () => {
        const ids = String(many.value).split(",").map((s) => s.trim()).filter(Boolean).map((s) => BigInt(s));
        if (!ids.length || ids.length > 10) throw refuse("One to ten listing numbers");
        const ls = await Promise.all(ids.map((i) => view("BazaarViewFacet", "bazaarListing", [i])));
        const sendNeed = ls.filter((l) => BigInt(l.currency) === SEND).reduce((a, l) => a + BigInt(l.price), 0n);
        const ethNeed = ls.filter((l) => BigInt(l.currency) === ETH).reduce((a, l) => a + BigInt(l.price), 0n);
        if (sendNeed) await ensureSend(sendNeed);
        return sendAs("OffersBuyFacet", "offersBuyMany", [ids, ls.map((l) => BigInt(l.price))], { label: `Buy ${ids.length} listings`, ...(ethNeed ? await pay(ETH, ethNeed) : {}) });
      }, { icon: "🧺", kind: "ghost", fn: "OffersBuyFacet.offersBuyMany", xp: 10, sound: "coin", done: "All bought" }),
      verb("Buy it as a gift", "offersBuyFor: you pay, the item goes to your friend's Send ID's wallet, and any change stays with you", async () => {
        const id = big(listing, "Listing #");
        const l = await view("BazaarViewFacet", "bazaarListing", [id]);
        return sendAs("OffersBuyFacet", "offersBuyFor", [id, BigInt(l.price), big(friend, "Friend's Send ID")], { label: `Gift listing #${id}`, ...(await pay(l.currency, BigInt(l.price))) });
      }, { icon: "🎀", kind: "ghost", fn: "OffersBuyFacet.offersBuyFor", xp: 10, sound: "coin", done: "Gift sent", after: (r, b) => (burst(b, { kind: "hearts", count: 20 }), chat("Wrapped and delivered!")) }),
    ],
  });
}

// --- the offers ledger ------------------------------------------------------------------------------------------
function ledgerBook() {
  const oid = num({ min: 1, value: "1", "aria-label": "Offer number" });
  const found = h("div.stack", { "aria-live": "polite" });
  const body = live(async () => {
    const [count, open, c] = await Promise.all([view("OffersViewFacet", "offersCount"), view("OffersViewFacet", "offersOpenCount"), view("OffersViewFacet", "offersConfig")]);
    return h(
      "div.row",
      stat({ label: "Offers ever", value: String(count), icon: "🗂️", tip: "offersCount" }),
      stat({ label: "Open now", value: String(open), icon: "📬", tip: "offersOpenCount" }),
      stat({ label: "In escrow", value: fmtCur(c.heldSend, SEND), icon: "🔒", tip: "offersConfig.heldSend: SEND the open bids hold" }),
      stat({ label: "Accepted", value: String(c.fills), icon: "🤝", tip: "offersConfig.fills: accepts, whole and partial" }),
      stat({ label: "Lots bought in part", value: String(c.partBuys), icon: "✂️", tip: "offersConfig.partBuys" }),
    );
  });
  return station({
    icon: "📚",
    title: "The offers ledger",
    desc: "Any offer by its number, and the totals.",
    children: [body, h("div.row", field("Offer #", oid, "An offer's number")), found],
    actions: [
      verb("Look it up", "offersGet: one offer, every field", async () => {
        const o = await view("OffersViewFacet", "offersGet", [big(oid, "Offer #")]);
        clear(found, Number(o.status) ? h("span.chip", `#${o.id}: ${STATUS[Number(o.status)]}, Send ID #${o.bidder}, ${fmtCur(o.price, o.currency)}${Number(o.kind) === 2 ? " each" : ""}`) : h("span.chip", "No such offer"));
        return true;
      }, { icon: "🔎", kind: "ghost", fn: "OffersViewFacet.offersGet", xp: 3, done: "Found" }),
      verb("Count them", "offersCount + offersOpenCount + offersConfig: the totals", async () => (await view("OffersViewFacet", "offersCount"), await view("OffersViewFacet", "offersOpenCount"), await view("OffersViewFacet", "offersConfig"), true), { icon: "🔢", kind: "ghost", fn: ["OffersViewFacet.offersCount", "OffersViewFacet.offersOpenCount", "OffersViewFacet.offersConfig"], xp: 2, done: "Counted" }),
    ],
  });
}

// --- 👑 owner's desk ------------------------------------------------------------------------------------------------
function desk() {
  const oid = num({ min: 1, value: "1", "aria-label": "Offer to take down" });
  const sweepId = text("2", "Ledger id to sweep");
  const tip = isOwner() ? "" : " Only the diamond's owner may: anyone else is refused.";
  return station({
    icon: "👑",
    title: "The owner's levers",
    desc: "Take down an open offer (its bidder is refunded exactly as their own cancel would), and sweep what reached the escrow outside the open offers. The fee is the Bazaar's own lever.",
    children: [h("div.row", field("Offer #", oid, "An open offer"), field("Sweep id", sweepId, "A ledger id (2 = SEND, 1 = ETH)"))],
    actions: [
      verb("Take the offer down", `offersAdminCancel: refunds the bidder.${tip}`, () => sendAs("OffersAdminFacet", "offersAdminCancel", [big(oid, "Offer #")], { label: "Take down an offer" }), { icon: "🚫", kind: "ghost", fn: "OffersAdminFacet.offersAdminCancel", xp: 3, done: "Taken down" }),
      verb("Sweep a stray", `offersSweepStranded: only what the open offers don't hold, to you.${tip}`, () => sendAs("OffersAdminFacet", "offersSweepStranded", [BigInt(sweepId.value || "0"), me()], { label: "Sweep the offers escrow" }), { icon: "🧹", kind: "ghost", fn: "OffersAdminFacet.offersSweepStranded", xp: 3, done: "Swept" }),
    ],
  });
}
