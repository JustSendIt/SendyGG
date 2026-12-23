// The Loom (Sendling Isle; module wardrobe): the owner's desk for the Fitting Room's catalogue
// (contracts/sendlings/WARDROBE.md, "Owner"). Anyone may look and try; the contract refuses everyone but the
// diamond's owner.
//   Weave a kind        one new wardrobe type: its name, the slots it fills (a bit per slot of the sixteen: a toy
//                       guitar both hands, a scarf face + back), or an either-hand item, its tier, supply, modifiers
//   The catalogue       types in bulk (JSON) and outfit sets, on and off sale, a supply cap, pinned art
//   Prices              a tier's price, one type's own, the look fee (every SEND paid goes to the treasury)
//   Mints and escrow    copies within a type's cap to a wallet or a Send ID's vault; stranded copies swept
//   The diamond's hooks wardrobeMintFor and wardrobeReleaseAll, which only the diamond itself may call
// A kind's slots, once added, are fixed: what it fills is what every copy fills.
import { NET, getAddress } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { btn, h } from "../../ui.js";
import { go } from "../../nav.js";
import { fmtSend, isOwner, refuse } from "../../screens/kit.js";
import { grid, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { ownerDesksHere } from "../../engine/meta.js";
import { isAddr, live, resolveAccount } from "./idoffice.js";
import { NAMED_SLOTS, SLOTS, SLOT_ICON, TIERS, W, allSets, allTypes, fitText, hasWardrobe, intOf, num, pickedSerial, sendIn, sendlingIdOf, txt } from "./wardrobe.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const TRAITS = ["Energy", "Grit", "Moxie", "Brains"];
const RIGHT_HAND = 1 << 5;

export default {
  hostWho: "sendy",
  host: () =>
    !ownerDesksHere()
      ? NET.playground
        ? "This is the Loom, the owner's desk for the Fitting Room's catalog. Sendy Universe has no owner's desks: the Loom weaves in the Playground."
        : "This is the Loom, where the Fitting Room's catalog is woven: its owner keeps it." // (the Playground: @send's alone)
      : isOwner()
        ? "The Loom! Weave a new kind for the Fitting Room: name it, pick the slots it fills, and it joins the catalog for good."
        : "This is the Loom, the owner's desk for the Fitting Room's catalog. Look around: only the diamond's owner may weave.",
  // (none past the Playground, where the Loom doesn't weave: engine/meta.js ownerDesksHere)
  get intro() {
    if (!ownerDesksHere()) return null;
    return [
      { who: "sendy", text: "Every wardrobe kind fills some of a Sendling's sixteen slots: a hat the head, a toy guitar both hands at once, a hand item either hand." },
      { act: "point", text: "Weave one here: its name, its slots, its tier and supply. Once added, a kind's slots never change." },
    ];
  },

  play(root) {
    useCss("css/play/idoffice.css");
    useCss("css/play/wardrobe.css");
    // the whole Loom is an owner's desk: the Playground's alone (the owner, 2026-12-06; engine/meta.js ownerDesksHere)
    // (no desk for a visitor: what the Loom has woven so far, read from the chain, and the way to where it is worn)
    if (!ownerDesksHere()) {
      root.append(
        NET.playground
          ? grid(wovenStation("The weaving itself is an owner's desk, and the owner's desks are in the Playground.")) // (no way there from here: the owner, 2026-12-07, no portals to the Playground from Sendy Universe)
          : grid(wovenStation("Its owner weaves; you wear.")), // (the Playground: @send's alone)
      );
      return;
    }
    if (!hasWardrobe()) {
      root.append(h("p.dim", "This world's diamond has no Wardrobe module."));
      return;
    }
    root.append(grid(weaveStation(), catalogueDesk(), priceDesk(), mintDesk(), mintHook()));
  },
};

// --- a visitor's Loom: what has been woven, and where it is worn -----------------------------------------------------
function wovenStation(whoWeaves) {
  const body = hasWardrobe()
    ? live(async () => {
        const cfg = await view(W, "wardrobeConfig");
        return h(
          "div.pl-loom-woven",
          h("div.stats", stat({ icon: "🧵", label: "Kinds woven", value: int(cfg.types), tip: "Wardrobe types in the Fitting Room's catalog: a kind's name, slots, tier and modifiers are fixed once woven" }), stat({ icon: "🎭", label: "Outfit sets", value: int(cfg.sets), tip: "Sets of kinds that give a bonus when worn together" }), stat({ icon: "📸", label: "Look fee", value: fmtSend(cfg.lookFee, 0), unit: "SEND", tip: "What a saved look costs past the free three" })),
          h("p.dim", "A copy's price by tier: ", [...cfg.tierPrice].map((p, i) => `${TIERS[i]} ${fmtSend(p, 0)} SEND`).join(" · "), "."),
        );
      })
    : h("p.dim", "This world's diamond has no Wardrobe module.");
  return station({
    icon: "🧵",
    title: "What the Loom has woven",
    desc: `Every piece in the Fitting Room started here: its name, the slots it fills, its tier and how many copies can ever exist. ${whoWeaves}`,
    wide: true,
    glow: true,
    children: [body],
    actions: [btn("👕 Open the Fitting Room", "Goes to the Fitting Room, where every woven kind is bought and worn", () => go("loc/wardrobe/play"), { kind: "ghost", sm: false })],
  });
}

// --- weave a kind: one type, its slots picked on a grid --------------------------------------------------------------
function weaveStation() {
  const pick = { mask: 1 << 3, either: false };
  const name = txt("Name", "1 to 32 bytes, no quotes or backslashes", "", "Toy Kite");
  const tier = h("select", { "aria-label": "Tier", "data-tip": "0 common … 5 cosmic: its Shine, price and supply cap" }, TIERS.map((t, i) => h("option", { value: String(i) }, t)));
  const supply = num("Supply cap", "Copies that may ever be minted (within the tier's cap)", "100", { min: 1 });
  const mods = TRAITS.map((t) => num(t, `What a worn copy adds to ${t} (the tier's budget bounds them all)`, "0", { min: -99 }));
  const forSale = h("input", { type: "checkbox", "aria-label": "For sale", "data-tip": "Sold for SEND at the Fitting Room's shop from the start" });
  const either = h("input", { type: "checkbox", "aria-label": "Either hand", "data-tip": "A one-hand item that goes in either hand (its slot is then the right hand)" });
  const out = h("small.dim");
  const boxes = SLOTS.map((s, i) =>
    h("input", { type: "checkbox", "aria-label": s, "data-tip": `Bit ${i}: ${s}`, checked: Boolean(pick.mask & (1 << i)), onchange: (e) => ((pick.mask = e.target.checked ? pick.mask | (1 << i) : pick.mask & ~(1 << i)), show()) }),
  );
  const show = () => {
    if (pick.either) for (const [i, b] of boxes.entries()) (b.checked = i === 5), (b.disabled = true);
    else for (const b of boxes) b.disabled = false;
    const mask = pick.either ? RIGHT_HAND : pick.mask;
    out.textContent = `Fills: ${fitText({ slots: mask, eitherHand: pick.either })} · mask ${mask} (0x${mask.toString(16).padStart(4, "0")})`;
  };
  either.onchange = () => ((pick.either = either.checked), show());
  show();
  const grid16 = h(
    "div.pl-loom-slots",
    SLOTS.map((s, i) => h(`label.pl-loom-slot${i >= NAMED_SLOTS ? ".is-spare" : ""}`, boxes[i], h("span", { "aria-hidden": "true" }, SLOT_ICON[i]), h("small", s))),
  );
  const body = live(async () => {
    const cfg = await view(W, "wardrobeConfig");
    return h("p.dim", `It will be type #${int(n(cfg.types) + 1)} of ${int(cfg.types)} so far.`);
  });
  return station({
    icon: "🧵",
    title: "Weave a kind",
    desc: "One new wardrobe type for the Fitting Room. Pick the slots every copy fills (one, or several at once, like both hands), or make it an either-hand item; then its tier, supply cap and modifiers. Its slots, tier, modifiers and name are fixed once woven.",
    tags: [ownerTag],
    wide: true,
    children: [body, h("label.field", "Name", name), grid16, h("label.field", "Either hand", either), out, h("div.row", h("label.field", "Tier", tier), h("label.field", "Supply cap", supply), h("label.field", "For sale", forSale)), h("div.row", ...mods.map((m, k) => h("label.field", TRAITS[k], m)))],
    actions: [
      verb(
        "Weave it",
        "wardrobeAdminAddTypes([[id, name, slots, eitherHand, tier, maxSupply, mods, forSale]]): only the diamond's owner; the id runs on from the last type, every bound checked.",
        async () => {
          if (!(await isOwner())) throw refuse("Only the diamond's owner weaves new kinds.");
          const nm = String(name.value).trim();
          if (!nm) throw refuse("Name it first.");
          const mask = pick.either ? RIGHT_HAND : pick.mask;
          if (!mask) throw refuse("Pick at least one slot it fills.");
          const cfg = await view(W, "wardrobeConfig");
          const t = [BigInt(n(cfg.types) + 1), nm, mask, pick.either, Number(tier.value), BigInt(Math.max(1, intOf(supply, "Supply cap"))), mods.map((m) => BigInt(Math.trunc(Number(m.value) || 0))), forSale.checked];
          return sendAs("WardrobeAdminFacet", "wardrobeAdminAddTypes", [[t]], { label: `🧵 Weave ${nm}` });
        },
        { icon: "🧵", kind: "gold", fn: "WardrobeAdminFacet.wardrobeAdminAddTypes", xp: 8, done: "Woven", after: () => allTypes(true) },
      ),
    ],
  });
}

const ownerTag = { text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" };

function catalogueDesk() {
  const typesTa = h("textarea.pl-wardrobe-ta", { rows: 4, spellcheck: "false", "aria-label": "Types (JSON)", "data-tip": "[[id, name, slots mask (a bit per slot, 0 body … 15), eitherHand, tier 0-5, maxSupply, [energy, grit, moxie, brains], forSale], …]: ids run on from the last type; an either-hand item's mask is the right hand (32)" });
  const setsTa = h("textarea.pl-wardrobe-ta", { rows: 3, spellcheck: "false", "aria-label": "Sets (JSON)", "data-tip": "[[id, name, [type ids], shine, [energy, grit, moxie, brains]], …]: ids run on from the last set" });
  const parse = (ta) => {
    try {
      const v = JSON.parse(ta.value || "[]");
      if (!Array.isArray(v)) throw new Error();
      return v;
    } catch {
      throw refuse("That isn't a JSON list.");
    }
  };
  const body = live(async () => {
    const cfg = await view(W, "wardrobeConfig");
    if (!typesTa.value) typesTa.value = JSON.stringify([[n(cfg.types) + 1, "Owner's Hat", 8, false, 0, 100, [0, 1, 0, 0], false]]);
    if (!setsTa.value) setsTa.value = JSON.stringify([[n(cfg.sets) + 1, "Owner's Outfit", [1, 2], 1, [0, 1, 0, 0]]]);
    return h("p.dim", `${int(cfg.types)} types and ${int(cfg.sets)} sets. A type's slots, tier, modifiers and name, and a set's whole definition, are fixed once added.`);
  });
  const idsIn = txt("Type ids", "Comma-separated type ids", "1");
  const supplyIn = num("Supply cap", "A type's new supply cap: at least what is minted, at most its tier's cap", "");
  const artIn = txt("Art hash", "keccak256 of the type's model or picture (0x + 64 hex), pinned once", "");
  const ids = () => String(idsIn.value).split(",").map((x) => x.trim()).filter(Boolean).map((x) => BigInt(x));
  return station({
    icon: "📚",
    title: "The catalog",
    desc: "Add types in bulk and sets (up to 50 a call), put types on sale, set a supply cap, pin art. lib/seeds/wardrobe.ts seeded the 302 types and 166 sets of the catalog.",
    tags: [ownerTag],
    children: [body, h("label.field", "Types", typesTa), h("label.field", "Sets", setsTa), h("div.row", h("label.field", "Type ids", idsIn), h("label.field", "Supply cap", supplyIn), h("label.field", "Art hash", artIn))],
    actions: [
      verb("Add types", "wardrobeAdminAddTypes(list): only the diamond's owner; ids in order, every bound checked (name, slots, tier, supply within the tier's cap, modifiers within its budget).", () => sendAs("WardrobeAdminFacet", "wardrobeAdminAddTypes", [parse(typesTa)], { label: "📚 Add wardrobe types" }), { icon: "➕", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminAddTypes", xp: 8, done: "Types added", after: () => allTypes(true) }),
      verb("Add sets", "wardrobeAdminAddSets(list): only the diamond's owner; ids in order, pieces that exist and can be worn at once.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminAddSets", [parse(setsTa)], { label: "🎭 Add outfit sets" }), { icon: "🎭", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminAddSets", xp: 8, done: "Sets added", after: () => allSets(true) }),
      verb("Put on sale", "wardrobeAdminSetForSale(ids, true): only the diamond's owner.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminSetForSale", [ids(), true], { label: "🛍️ Put types on sale" }), { icon: "🛍️", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetForSale", done: "On sale", after: () => allTypes(true) }),
      verb("Take off sale", "wardrobeAdminSetForSale(ids, false): only the diamond's owner.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminSetForSale", [ids(), false], { label: "🚫 Take types off sale" }), { icon: "🚫", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetForSale", done: "Off sale", after: () => allTypes(true) }),
      verb("Set the cap", "wardrobeAdminSetMaxSupply(id, cap): only the diamond's owner; never below what is minted, never above the tier's cap. When the type is a Capsule Egg prize the workshop took out of its pool as sold out, the Loom then reads workshopType(id) and puts it back with workshopRestock(id), so eggs can hatch it again (#59 of the f4d8199 check).", async () => {
        const id = ids()[0] ?? 1n;
        const r = await sendAs("WardrobeAdminFacet", "wardrobeAdminSetMaxSupply", [id, BigInt(intOf(supplyIn, "Supply cap"))], { label: "📦 Set a supply cap" });
        await restockIfSoldOut(id);
        return r;
      }, { icon: "📦", kind: "ghost", fn: ["WardrobeAdminFacet.wardrobeAdminSetMaxSupply", "WorkshopViewFacet.workshopType", "WorkshopEggFacet.workshopRestock"], done: "Cap set", after: () => allTypes(true) }),
      verb("Pin the art", "wardrobeAdminSetArt(ids, hashes): only the diamond's owner; once pinned, a type's art hash never changes.", () => {
        const hash = String(artIn.value).trim();
        if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw refuse("A 32-byte hash: 0x and 64 hex digits.");
        return sendAs("WardrobeAdminFacet", "wardrobeAdminSetArt", [ids(), ids().map(() => hash)], { label: "🎨 Pin art" });
      }, { icon: "🎨", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetArt", done: "Art pinned" }),
    ],
  });
}

/**
 * After a cap change (#59 of the f4d8199 check): a Capsule Egg prize the workshop marked sold out is skipped by new
 * cracks' picks until it is restocked (a settle restocks it only for a crack whose tier has nothing else in stock), so
 * the Loom puts it back with workshopRestock at once when the raise makes it mintable again.
 */
async function restockIfSoldOut(typeId) {
  if (!P.world?.modules?.workshop) return;
  const t = await view("WorkshopViewFacet", "workshopType", [typeId]).catch(() => null);
  if (!t?.set || !t.eggPrize || !t.soldOut) return;
  try {
    await sendAs("WorkshopEggFacet", "workshopRestock", [typeId], { label: `♻️ Put prize type #${typeId} back in its egg pool` });
  } catch (e) {
    throw refuse(`The cap is set, but the prize couldn't go back in its egg pool yet (${e?.decoded?.text ?? e?.message ?? e}): press "Restock a prize" at the Toy Workshop once it can.`);
  }
}

function priceDesk() {
  const tierIn = num("Tier", "0 common … 5 cosmic", "0");
  const typeIn = num("Type id", "A type whose own price to set (0 SEND hands it back to its tier's)", "1", { min: 1 });
  const priceIn = txt("Price", "SEND a copy (1,000 to 100,000,000)", "25000");
  const feeIn = txt("Look fee", "SEND for each look past the free three (0 to 10,000,000)", "25000");
  const body = live(async () => {
    const cfg = await view(W, "wardrobeConfig");
    return h("p.dim", `Tier prices: ${[...cfg.tierPrice].map((p, i) => `${TIERS[i]} ${fmtSend(p, 0)}`).join(", ")}. Look fee ${fmtSend(cfg.lookFee, 0)}.`);
  });
  return station({
    icon: "🏷️",
    title: "Prices",
    desc: "A tier's price, one type's own price, and the look fee. Every SEND paid goes to the treasury.",
    tags: [ownerTag],
    children: [body, h("div.row", h("label.field", "Tier", tierIn), h("label.field", "Type id", typeIn), h("label.field", "Price (SEND)", priceIn), h("label.field", "Look fee (SEND)", feeIn))],
    actions: [
      verb("Set the tier's price", "wardrobeAdminSetTierPrice(tier, price): only the diamond's owner; 1,000 to 100,000,000 SEND a copy.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminSetTierPrice", [intOf(tierIn, "Tier"), sendIn(priceIn, "price")], { label: "🏷️ Set a tier price" }), { icon: "🏷️", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetTierPrice", done: "Tier price set", after: () => allTypes(true) }),
      verb("Set the type's price", "wardrobeAdminSetTypePrice(id, price): only the diamond's owner; 0 hands it back to its tier's price.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminSetTypePrice", [BigInt(Math.max(1, intOf(typeIn, "Type id"))), sendIn(priceIn, "price")], { label: "🏷️ Set a type price" }), { icon: "🔖", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetTypePrice", done: "Type price set", after: () => allTypes(true) }),
      verb("Set the look fee", "wardrobeAdminSetLookFee(fee): only the diamond's owner; at most 10,000,000 SEND.", () => sendAs("WardrobeAdminFacet", "wardrobeAdminSetLookFee", [sendIn(feeIn, "fee")], { label: "📸 Set the look fee" }), { icon: "📸", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSetLookFee", done: "Look fee set" }),
    ],
  });
}

function mintDesk() {
  const typeIn = num("Type id", "The type to mint or sweep", "1", { min: 1 });
  const amt = num("Copies", "1 to 1,000", "1", { min: 1 });
  const toIn = txt("To", "A wallet address, or a Send ID / @handle (its wardrobe vault)", "", "0x… or @friend");
  const where = async () => {
    const s = String(toIn.value).trim();
    if (!s) return me();
    if (isAddr(s)) return getAddress(s);
    const acct = await resolveAccount(s);
    if (!acct) throw refuse(`No Send ID answers to “${s}”.`);
    return view(W, "wardrobeVaultOf", [BigInt(acct)]);
  };
  return station({
    icon: "🎁",
    title: "Mints and the escrow",
    desc: "Mint copies of any type within its cap (prizes, events, another module's escrow, a Send ID's vault), and send on copies that reached the escrow outside any loan. Neither touches a player's copies.",
    tags: [ownerTag],
    children: [h("div.row", h("label.field", "Type id", typeIn), h("label.field", "Copies", amt), h("label.field", "To", toIn))],
    actions: [
      verb("Mint", "wardrobeAdminMint(to, type, copies): only the diamond's owner, within the type's supply cap; a Send ID gets them in its wardrobe vault. Paused like every mint.", async () => sendAs("WardrobeAdminFacet", "wardrobeAdminMint", [await where(), BigInt(Math.max(1, intOf(typeIn, "Type id"))), BigInt(Math.max(1, intOf(amt, "Copies")))], { label: "🎁 Mint wardrobe copies" }), { icon: "🎁", kind: "gold", fn: "WardrobeAdminFacet.wardrobeAdminMint", xp: 8, done: "Minted", after: () => allTypes(true) }),
      verb("Sweep stranded copies", "wardrobeAdminSweepStranded(ledgerId, to): only the diamond's owner; sends on what the worn and loan escrows hold of the type beyond their books (pieces on Sendlings and loans are never touched).", async () => sendAs("WardrobeAdminFacet", "wardrobeAdminSweepStranded", [await view(W, "wardrobeLedgerId", [BigInt(Math.max(1, intOf(typeIn, "Type id")))]), await where()], { label: "🧹 Sweep stranded copies" }), { icon: "🧹", kind: "ghost", fn: "WardrobeAdminFacet.wardrobeAdminSweepStranded", done: "Swept" }),
    ],
  });
}

/** The diamond's own hooks: shown so anyone can see they can't be called from outside. */
function mintHook() {
  return station({
    icon: "🔗",
    title: "The diamond's hooks",
    desc: "wardrobeMintFor is how the Toy Workshop's builds and Capsule Eggs mint copies, within each type's cap; wardrobeReleaseAll is how a Send-off hands a Sendling's pieces back. Only the diamond itself may call them, and the relay never carries them.",
    children: [h("p.dim", "Try them: the chain refuses (WardrobeOnlyDiamond), because only another module of the diamond may.")],
    actions: [
      verb("Mint myself a Toy Cap", "wardrobeMintFor(you, 1, 1): only the diamond itself may call it. Watch the refusal.", () => sendAs("WardrobeFacet", "wardrobeMintFor", [me(), 1n, 1n], { label: "🔗 wardrobeMintFor from outside" }), { icon: "🔗", kind: "danger", fn: "WardrobeFacet.wardrobeMintFor", expectRevert: true, revertText: "Only the diamond mints through the hook", done: "Refused, as it should be" }),
      verb("Strip a Sendling", "wardrobeReleaseAll(sendling, you): only the diamond itself (the sendling module's Send-off) may call it. Watch the refusal.", () => sendAs("WardrobeFacet", "wardrobeReleaseAll", [sendlingIdOf(pickedSerial() ?? 1), me()], { label: "🔗 wardrobeReleaseAll from outside" }), { icon: "🧲", kind: "danger", fn: "WardrobeFacet.wardrobeReleaseAll", expectRevert: true, revertText: "Only the diamond releases a Sendling's pieces", done: "Refused, as it should be" }),
    ],
  });
}
