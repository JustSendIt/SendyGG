// What goes with a Toy Box or Sendling when it changes hands, as a bidder, buyer or renter should see it before paying
// (S1, S5, S6 and S10 of the 78d93b3 audit): its stage (an offer pins it: a sealed box must still be sealed), its
// Fuel, the pieces it owns (a borrowed copy shows on it, but its loan takes it back: never included), the Shine of what
// goes with it, and every token in its pocket with the token's address (anyone can make a token: check the address,
// and a holder can forfeit one that won't come out). Read-only; used by the Bazaar, Offers and Borrow a Buddy.
import { view as read } from "../../game.js";
import { P } from "../../state.js";
import { h } from "../../ui.js";
import { fmtSend } from "../../screens/kit.js";
import { isSendlingId, stageText } from "../../meta/sendlings/data.js";

const W = "WardrobeViewFacet";
const mods = () => P.world?.modules ?? {};

/**
 * The lines for Sendling-collection id `id`, or null for anything else (or without the sendling module). `o.block`
 * makes every read at that block (chain.js headBlock()): a look that pins what it shows reads it all at one block
 * (T17/T18 of the a00ccec check), so the lines are one state of the chain, the state its pins are read from.
 */
export async function travelsWith(id, o) {
  id = BigInt(id);
  if (!isSendlingId(id) || !mods().sendling) return null;
  const view = (contract, fn, args) => read(contract, fn, args, undefined, o);
  const stage = Number(await view("SendlingViewFacet", "sendlingStageOf", [id]));
  // an opened box whose opening lapsed gives one Sendling only (#45): say which, never "its ten choices"
  const forced = stage === 3 ? Number((await view("SendlingViewFacet", "sendlingInfo", [id])).forced ?? 255) : 255;
  const parts = [h(`span.chip${forced !== 255 ? ".red" : ""}`, { "data-tip": "sendlingStageOf: an offer on it pins this stage, so it is accepted only while it is still what you bid on. A box being opened takes no offer (its seed can be known before it settles); an opened one that lapsed gives only its forced choice (sendlingInfo.forced)." }, `📦 ${stageText(stage, forced)}`)];
  if (stage === 4) {
    const [fuel, kept] = await Promise.all([view("SendlingViewFacet", "sendlingFuelOf", [id]), view("SendlingViewFacet", "sendlingKeptShineOf", [id])]);
    parts.push(h("span.chip.gold", { "data-tip": "sendlingFuelOf: its SEND stake goes with it (an offer can ask a minimum)" }, `⛽ ${fmtSend(fuel)} Fuel`));
    parts.push(h("span.chip", { "data-tip": "sendlingKeptShineOf: the Shine of what goes with it (an offer's minimum Shine reads this)" }, `✨ Shine ${Number(kept)} with what goes with it`));
    if (mods().wardrobe) {
      const [worn, own, state] = await Promise.all([view(W, "wardrobeWornOf", [id]), view(W, "wardrobeKeptOf", [id]), view(W, "wardrobeStateOf", [id])]);
      const shows = [...worn].filter((x) => BigInt(x) !== 0n).length;
      const goes = [...own].filter((x) => BigInt(x) !== 0n).length;
      parts.push(h("span.chip.green", { "data-tip": "wardrobeKeptOf: its own pieces and Season items, the outfit an offer can pin" }, `👕 ${goes} piece${goes === 1 ? "" : "s"} go${goes === 1 ? "es" : ""} with it`));
      const borrowed = Number(state.borrowedSlots ?? state[1] ?? 0);
      if (borrowed || shows > goes) parts.push(h("span.chip.red", { "data-tip": "wardrobeStateOf: a borrowed copy shows on it, but its loan takes it back. It is not included." }, `🤝 ${borrowed || shows - goes} borrowed: not included`));
    }
    if (mods().sendlingPocket) {
      const pocket = [...(await view("SendlingPocketFacet", "sendlingPocketOf", [id]))];
      parts.push(
        pocket.length
          ? h("span.pl-travels-pocket", { "data-tip": "sendlingPocketOf: the tokens go with it. Anyone can make a token: check each address, not its name (an offer can pin the pocket exactly)" }, `👜 Pocket (${pocket.length}): `, pocket.map((x, i) => h("code", `${i ? " · " : ""}${BigInt(x.amount ?? x[1])} of ${x.token ?? x[0]}`)))
          : h("span.chip", { "data-tip": "sendlingPocketOf: nothing in its pocket" }, "👜 Empty pocket"),
      );
    }
  }
  return h("div.row.pl-travels", parts);
}

/** An element that fills itself with travelsWith(id) once read (empty for anything that isn't a Sendling id). */
export function travelsSlot(id) {
  const el = h("div.pl-travels-slot", { "aria-live": "polite" });
  if (!isSendlingId(BigInt(id))) return el;
  el.append(h("small.dim", "Reading what goes with it…"));
  travelsWith(id)
    .then((v) => el.replaceChildren(...(v ? [h("small.dim", "Goes with it:"), v] : [])))
    .catch(() => el.replaceChildren(h("small.dim", "Couldn't read what goes with it right now.")));
  return el;
}
