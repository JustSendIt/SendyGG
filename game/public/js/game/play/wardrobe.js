// The Fitting Room (Sendling Isle; module wardrobe): the items a Sendling wears, played (contracts/sendlings/WARDROBE.md).
//   Your Sendling       which Sendling you dress (its number; your active one when the sendling module answers)
//   The shop            the catalogue, a page at a time: the slots it fills, tier, Shine, modifiers, copies left; buy
//   Your wardrobe       every type your Send ID has to put on (wallets and vault, borrowed); the vault's withdrawals
//   The mirror          the Sendling's sixteen slots (ten named, six spare): wardrobe copies (a two-handed toy fills
//                       both hands at once) and Season Hall items (head, face, back, trail), put on from what you hold
//                       (the copy goes onto the Sendling and travels with it; what its slots hold comes off first),
//                       taken off
//   Outfit sets         every set, which the Sendling wears complete, and which it has completed once
//   Saved looks         the Sendling's looks: three free, more for the look fee; wear one, rename, delete
//   The lending desk    lend copies to a Send ID until a date (free, or for rent), take, return and reclaim loans
//   The archive         any type, set, loan, look or Sendling's loadout, the escrows' books, the module's numbers
// The owner's desk (the catalogue and its slot masks, prices, art, the look fee, mints, stranded copies, the
// diamond's hooks) is the Loom next door (loom.js), which imports this file's catalogue reads.
// Worn items belong to the Sendling: sold, it keeps its outfit and the new holder controls it. Only the Sendling's
// holder dresses it. Money (buying, look room, lending, rent) is always the wallet's own signature; dressing and
// looks are relayed when signed in.
import { C, NET, iface, onTx, parseUnits, rpc } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { h } from "../../ui.js";
import { fmtSend, now, refuse } from "../../screens/kit.js";
import { burst, floatText, reveal } from "../../engine/juice.js";
import { ownerDesksHere } from "../../engine/meta.js";
import { grid, meter, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhJoined } from "../../sendrh/rh.js";
import { P } from "../../state.js";
import { catalog, hasSeasons, itemInfo, ledgerIdOf, splitId } from "./season.js";
import { live, needJoin, rhBar, rhNow, resolveAccount, sameAddr, short, timeOf } from "./idoffice.js";
import { onArrived } from "../../meta/sendlings/arrived.js";
import { huntOfType, sendmasLine, sendmasProgress, sendmasStatus, unseenYet } from "../../meta/sendmas.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const DAY = 86400;
/** The sixteen slots, in wardrobeWornOf's order: eleven named (the Vehicle wrap's is 9, the feet's 10), five spare for kinds to come. */
export const SLOTS = ["body", "face", "eyes", "head", "left hand", "right hand", "back", "trail", "pet", "vehicle wrap", "feet", "spare 11", "spare 12", "spare 13", "spare 14", "spare 15"];
export const NAMED_SLOTS = 11;
export const SLOT_ICON = ["👕", "😺", "🕶️", "🎩", "🫲", "🫱", "🎒", "✨", "🐾", "🛞", "👟", "➕", "➕", "➕", "➕", "➕"];
/** The slots of a 16-bit mask, in order (bit i = slot i). */
export const maskSlots = (mask) => SLOTS.map((_, i) => i).filter((i) => (n(mask) >> i) & 1);
/** A type's slots in words: "head", "either hand", "both hands", "body + back". */
export const fitText = (t) => {
  if (t.eitherHand) return "either hand";
  const at = maskSlots(t.slots);
  return at.length === 2 && at[0] === 4 && at[1] === 5 ? "both hands" : at.map((i) => SLOTS[i]).join(" + ") || "no slot";
};
const fitIcon = (t) => SLOT_ICON[t.eitherHand ? 5 : maskSlots(t.slots)[0]] ?? "✨";
/** May type `t` be put on at `slot`? An either-hand item in either hand; any other at any slot of its mask. */
export const fitsSlot = (t, slot) => (t.eitherHand ? slot === 4 || slot === 5 : ((n(t.slots) >> slot) & 1) === 1);
/** The slots type `t` fills put on at `slot`: an either-hand item that hand, any other its whole mask. */
export const fillsOf = (t, slot) => (t.eitherHand ? [slot] : maskSlots(t.slots));
export const TIERS = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
const TRAITS = ["Energy", "Grit", "Moxie", "Brains"];
/** Season Hall's slots in the wardrobe's (its idx 0 head, 1 face, 2 back, 3 trail; a crown on the head). */
const SEASON_SLOT = [3, 1, 6, 7];
const KIND_SEASON = 9n;
const KIND_DROP = 6n;
/** A Sendling's ledger id from its number (LibSendlingIds.sendlingId). */
export const sendlingIdOf = (serial) => (KIND_DROP << 248n) | (7_777_777n << 64n) | BigInt(serial);
/** Is a piece a Season Hall item's ledger id (kind 9)? */
export const isSeasonPiece = (piece) => BigInt(piece ?? 0) >> 248n === KIND_SEASON;
/** The Sendling the stations dress: its number, chosen in the "Your Sendling" bar. */
const PICK = { serial: null };
/** The Sendling number the bar above picked (the Loom's hook demo uses it). */
export const pickedSerial = () => PICK.serial;
const LOAN_STATE = ["", "offered", "live", "ended"];
/** What changing a Sendling's own outfit does to its Rally standing (RALLY.md, F of the f4d8199 check), said once. */
export const SHINE_HOLD_HINT = "Changing what a Sendling keeps (its own pieces; a borrowed copy never counts) takes it off this season's Rarity Rally Shine board until the new outfit has stayed a week.";

export const hasWardrobe = () => Boolean(P.world?.modules?.wardrobe);
export const W = "WardrobeViewFacet";

// --- reads ------------------------------------------------------------------------------------------------------
/** The whole catalogue (wardrobeTypes, 100 a page), read once a visit. */
let catalogue = null;
export async function allTypes(fresh = false) {
  if (!catalogue || fresh) {
    catalogue = (async () => {
      const cfg = await view(W, "wardrobeConfig");
      const list = [];
      for (let from = 1; from <= n(cfg.types); from += 100) list.push(...(await view(W, "wardrobeTypes", [BigInt(from), 100n])));
      return list;
    })().catch((e) => {
      catalogue = null;
      throw e;
    });
  }
  return catalogue;
}
let setList = null;
export async function allSets(fresh = false) {
  if (!setList || fresh) {
    setList = (async () => {
      const cfg = await view(W, "wardrobeConfig");
      const list = [];
      for (let from = 1; from <= n(cfg.sets); from += 100) list.push(...(await view(W, "wardrobeSets", [BigInt(from), 100n])));
      return list;
    })().catch((e) => {
      setList = null;
      throw e;
    });
  }
  return setList;
}
const typeById = async (id) => (await allTypes())[n(id) - 1] ?? null;
/** A piece by name: a wardrobe copy's type (its ledger id, or a bare type id), or a Season Hall item's. */
async function typeName(piece) {
  const v = BigInt(piece ?? 0);
  if (!v) return "—";
  if (isSeasonPiece(v)) {
    const itemId = v & ((1n << 248n) - 1n);
    return `${itemInfo(await catalog(splitId(itemId).season), itemId).name} (Season Hall)`;
  }
  const typeId = Number(v & 0xffffn);
  return (await typeById(typeId))?.name ?? `Type #${typeId}`;
}
const typeOfPiece = (piece) => Number(BigInt(piece ?? 0) & 0xffffn);

/** The Season Hall items the Send ID holds (seasonHoldingsOf, the season running now and up to eleven before). */
async function seasonHeldOf(account) {
  if (!hasSeasons()) return [];
  const [s] = await view("SeasonsViewFacet", "seasonNow");
  const cur = n(s);
  const seasons = Array.from({ length: Math.min(cur, 12) }, (_, i) => cur - i).filter((k) => k > 0);
  const rows = (await Promise.all(seasons.map((k) => view("SeasonsViewFacet", "seasonHoldingsOf", [BigInt(account), BigInt(k)])))).flat();
  return Promise.all(rows.filter((r) => BigInt(r.inVault) + BigInt(r.inWallets) > 0n).map(async (r) => {
    const { idx } = splitId(r.itemId);
    const info = itemInfo(await catalog(splitId(r.itemId).season), r.itemId);
    return { piece: ledgerIdOf(r.itemId), name: info.name, slot: idx >= 252 ? 3 : SEASON_SLOT[idx], rarity: info.rarity };
  }));
}

/** The Sendling being dressed: its ledger id and holder, and whether the player's Send ID may dress it. */
async function sendlingNow() {
  if (PICK.serial == null && RH.account) {
    try {
      const active = await view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]);
      if (BigInt(active)) PICK.serial = Number(BigInt(active) & 0xffffffffffffffffn);
    } catch {
      // no sendling module in this world: the player types a Sendling's number
    }
  }
  if (PICK.serial == null) return null;
  const id = sendlingIdOf(PICK.serial);
  const holder = await view("LedgerFacet", "ledgerOwnerOf", [id]);
  let mine = false;
  if (RH.account && holder && BigInt(holder)) {
    const [acct, vault] = await Promise.all([view("RhAccountsViewFacet", "rhAccountOf", [holder]), view(W, "wardrobeVaultOf", [BigInt(RH.account)])]);
    mine = n(acct) === n(RH.account) || sameAddr(holder, vault);
  }
  return { serial: PICK.serial, id, holder, exists: Boolean(holder && BigInt(holder)), mine };
}

/** The bar at the top: which Sendling the stations dress. */
function sendlingBar(redraw) {
  const input = h("input", { type: "number", min: 1, step: 1, value: PICK.serial ?? "", "aria-label": "Sendling number", "data-tip": "The number of the Sendling to dress (#1, #2, …): its holder's Send ID dresses it" });
  const body = live(async () => {
    await rhNow();
    const sl = await sendlingNow();
    if (sl && !input.value) input.value = String(sl.serial);
    const status = !sl ? h("small.dim", "Pick a Sendling by its number.") : !sl.exists ? h("small.dim", `There is no Sendling #${sl.serial}.`) : sl.mine ? h("span.chip.green", { "data-tip": "Your Send ID's wallet or vault holds it: you dress it" }, `🧸 Sendling #${sl.serial} is yours`) : h("span.chip", { "data-tip": `Held by ${short(sl.holder)}: only its holder dresses it; you may look` }, `👀 Sendling #${sl.serial}: someone else's`);
    return h("div.row", status);
  });
  return h(
    "div.pl-wardrobe-bar",
    h("b", "Your Sendling"),
    h("label.field", input),
    h("button.chip.btnlike", { type: "button", "data-tip": "Dress the Sendling with this number", onclick: () => { const v = Math.floor(Number(input.value)); PICK.serial = v > 0 ? v : null; body.redraw(); redraw(); } }, "Dress this one"),
    body,
  );
}
/** Refuses unless a Sendling is picked and the player's Send ID holds it. */
async function needMine() {
  if (!rhJoined()) throw refuse("Join first: a Sendling's wardrobe belongs to its holder's Send ID.");
  const sl = await sendlingNow();
  if (!sl) throw refuse("Pick your Sendling first (its number, in the bar above).");
  if (!sl.exists) throw refuse(`There is no Sendling #${sl.serial}.`);
  if (!sl.mine) throw refuse(`Sendling #${sl.serial} isn't yours: only its holder dresses it.`);
  return sl;
}

/**
 * What the Send ID holds of every type: [{ t, owned, borrowed, inVault }] for those it has any of (inVault: the copies
 * in its wardrobe vault, which "To my wallet" moves out). One wardrobeHoldingsOf read per 500 types (S11 of the 78d93b3
 * audit: one wardrobeHeldOf per catalogue type, twice per 15-second redraw; #19 of the f4d8199 check: then one
 * LedgerFacet.balanceOf per held type for the vault split), shared by every station and kept HELD_MS, or until one of
 * your own moves lands or the game server gives you a piece. `fresh` reads it again now (a verb the player pressed: #20, its read counts in the Codex).
 */
const HELD_MS = 60_000;
const held = { key: null, at: 0, p: null };
onTx((t) => t?.status && (held.p = null));
onArrived(() => (held.p = null)); // (a present, a find, a chest, a gift: the game server gives it, no move of yours)
function holdingsOf(account, { fresh = false } = {}) {
  const key = String(account);
  if (!fresh && held.p && held.key === key && Date.now() - held.at < HELD_MS) return held.p;
  Object.assign(held, { key, at: Date.now() });
  const p = (async () => {
    const types = new Map((await allTypes()).map((t) => [n(t.id), t]));
    const out = [];
    for (let from = 1n, pages = 0; from !== 0n && pages < 64; pages++) {
      const [list, next] = await view(W, "wardrobeHoldingsOf", [BigInt(account), from, 500n]);
      for (const x of list) {
        const t = types.get(n(x.typeId));
        if (t) out.push({ t, owned: BigInt(x.owned), borrowed: BigInt(x.borrowed), inVault: BigInt(x.inVault ?? 0) });
      }
      from = BigInt(next);
    }
    return out;
  })();
  held.p = p;
  p.catch(() => held.p === p && (held.p = null));
  return p;
}

const modsText = (mods) => [...mods].map((m, k) => (n(m) ? `${n(m) > 0 ? "+" : ""}${n(m)} ${TRAITS[k]}` : null)).filter(Boolean).join(", ") || "no modifiers";
const tierChip = (tier) => h(`span.chip.pl-wardrobe-t${n(tier)}`, { "data-tip": `Tier ${n(tier)}: ${TIERS[n(tier)]}` }, TIERS[n(tier)]);

/** A whole number of SEND from a text field. */
export function sendIn(input, what = "amount") {
  try {
    const wei = parseUnits(String(input.value || "0").trim(), 18);
    if (wei < 0n) throw new Error();
    return wei;
  } catch {
    throw refuse(`"${input.value}" is not an ${what}`);
  }
}
export const num = (label, tip, v = "", o = {}) => h("input", { type: "number", min: o.min ?? 0, step: 1, value: v, "aria-label": label, "data-tip": tip });
export const txt = (label, tip, v = "", ph = "") => h("input", { type: "text", value: v, placeholder: ph, autocomplete: "off", "aria-label": label, "data-tip": tip });
export const intOf = (input, what) => {
  const v = Math.floor(Number(String(input.value).trim()));
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: a whole number, please.`);
  return v;
};

export default {
  hostWho: "sendy",
  host: () => (rhJoined() ? "The Fitting Room! Everything here goes onto your Sendling. Dress its slots from what you hold, finish an outfit set for a Prize Ticket, and lend a friend your best pieces." : "Sendlings belong to Send IDs: get one at the ID Office, then dress your Sendling here."),
  intro: [
    { who: "sendy", text: "Welcome to the Fitting Room. Three hundred and two items in six tiers, from common toys to five-of-a-kind cosmic pieces, for a Sendling's sixteen slots: some fill two at once, like a toy guitar in both hands." },
    { who: "sendy", text: "What your Sendling wears is its own: the piece goes onto it, and if you ever sell your Sendling, its outfit goes too. Take a piece off and it comes back to you." },
    { act: "point", text: "Wear every piece of an outfit set and its Shine adds up on top. The first time a Sendling finishes one with its own pieces, you earn XP and a Prize Ticket. Season Hall's items fit its head, face, back and trail too." },
  ],

  async ready() {
    if (!hasWardrobe() || !RH.account) return null;
    // copies you lent come home once a loan has run out: one press each (wardrobeReclaim)
    const [, lent] = await view(W, "wardrobeLoansOf", [BigInt(RH.account)]).catch(() => [[], []]);
    const t = await now();
    const back = [...lent].filter((l) => n(l.state) === 2 && t >= n(l.expiry)).length;
    return back ? { count: back, text: back === 1 ? "A loan ran out: take your copies back" : `${back} loans ran out: take your copies back` } : null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/wardrobe.css");
    const cleanups = [];
    if (!hasWardrobe()) {
      root.append(h("p.dim", "This world's diamond has no Wardrobe module."));
      return;
    }
    const s = {
      shop: shopStation(ctx),
      mine: mineStation(ctx),
      mirror: mirrorStation(ctx),
      sets: setsStation(ctx),
      looks: looksStation(ctx),
      lending: lendStation(ctx),
      archive: archiveStation(),
    };
    root.append(
      rhBar(ctx, cleanups),
      sendlingBar(() => G.refreshers.forEach((fn) => fn())),
      grid(s.mirror, s.shop, s.mine, s.sets, s.looks, s.lending, s.archive),
      // the Loom is an owner's desk: the Playground's alone (engine/meta.js ownerDesksHere)
      ownerDesksHere() ? h("p.dim.pl-wardrobe-loom", "The catalog's owner-only levers (new kinds and the slots they fill, sets, prices, art, mints) are at the Loom next door. ", h("button.chip.btnlike", { type: "button", "data-tip": "The Loom: the owner's desk for this catalog (anyone may look)", onclick: () => ctx.go("loom") }, "🧵 The Loom")) : "",
    );
    const focus = () => {
      const next = rhJoined() ? (root.querySelector(".pl-wardrobe-slot .verb") ? s.mirror : s.shop) : s.mirror;
      for (const st of Object.values(s)) st.classList.toggle("station-glow", st === next);
    };
    const refocus = () => setTimeout(focus, 400);
    G.refreshers.add(refocus);
    cleanups.push(onRh(refocus));
    refocus();
    return () => cleanups.forEach((f) => f());
  },
};

// --- the shop ----------------------------------------------------------------------------------------------------
/** A hunt's prize's card: how far you are (meta/sendmas.js) where a price would be: it is never sold. */
function huntChip(H) {
  const el = h("span.chip", { "data-tip": `Not sold: open all ${H.of} ${H.many} of ${H.hunt} by ${H.ends}, on any days you like, and ${H.it}` }, `${H.icon} Open all ${H.of} ${H.many}`);
  Promise.resolve(sendmasProgress())
    .then((p) => {
      if (!p) return;
      const now = (p.id ?? "sendmas") === H.id; // (the hunt running now; an earlier one's prize was earned in its time)
      if (!now && H.id !== "sendmas") return; // (one still to start: the words above)
      el.textContent = now ? sendmasLine(p) : `${H.icon} ${H.past}`;
      el.setAttribute("data-tip", now ? sendmasStatus(p, Boolean(RH.account)) : `Not sold: it was earned by opening all ${H.of} ${H.many} of ${H.hunt}`);
    })
    .catch(() => {});
  return el;
}
function shopStation(ctx) {
  const pick = { page: 0, saleOnly: true };
  const amt = num("Copies", "How many copies to buy (1 to 100)", "1", { min: 1 });
  const body = live(async () => {
    const types = await allTypes();
    const list = types.filter((t) => (!pick.saleOnly || t.forSale) && !unseenYet(t.id));
    const pages = Math.max(1, Math.ceil(list.length / 12));
    pick.page = Math.min(pick.page, pages - 1);
    const shown = list.slice(pick.page * 12, pick.page * 12 + 12);
    const cards = shown.map((t) =>
      h(
        `div.pl-wardrobe-card.r-${TIERS[n(t.tier)]}`,
        { "data-tip": `${t.name}: ${TIERS[n(t.tier)]} ${fitText(t)} item, ${modsText(t.mods)}, +${int(t.shine)} Shine worn. ${int(t.left)} of ${int(t.maxSupply)} copies left. Ledger id ${t.ledgerId}.` },
        h("span.pl-wardrobe-ico", { "aria-hidden": "true" }, fitIcon(t)),
        h("b", t.name),
        h("small", `${fitText(t)} · ${modsText(t.mods)}`),
        h("div.row", tierChip(t.tier), h("span.chip", { "data-tip": "Copies that may still be minted (wardrobeMintableOf)" }, `${int(t.left)} left`)),
        t.forSale
          ? verb(`Buy · ${fmtSend(t.price, 0)}`, `wardrobeBuy(${t.id}, copies, maxPrice): ${t.name} at ${fmtSend(t.price, 0)} a copy, from your wallet's ledger SEND to the treasury. Mints to the wallet you play as, within its supply cap. Your wallet signs it (money is never relayed).`, async () => {
              if (!rhJoined()) throw refuse("Join first: the Fitting Room sells to Send IDs.");
              const k = BigInt(Math.max(1, intOf(amt, "Copies")));
              const left = await view("WardrobeFacet", "wardrobeMintableOf", [t.id]);
              if (k > BigInt(left)) throw refuse(`Only ${int(left)} copies of ${t.name} are left.`);
              const cost = BigInt(t.price) * k;
              const have = await view("LedgerFacet", "balanceOf", [me(), 2n]);
              if (BigInt(have) < cost) throw refuse(`That's ${fmtSend(cost, 0)}; your ledger holds ${fmtSend(have, 0)}. Deposit SEND at the Ledger Bank first.`);
              return sendAs("WardrobeFacet", "wardrobeBuy", [t.id, k, BigInt(t.price)], { label: `🛍️ ${t.name}` });
            }, {
              icon: "🛍️", kind: "gold", fn: "WardrobeFacet.wardrobeBuy", xp: 10, sound: "coins", done: `${t.name} bought`, fly: { icon: "🪙", to: "#hud-send" },
              after: async () => {
                await reveal({ title: t.name, subtitle: `${TIERS[n(t.tier)]} · ${fitText(t)}`, icon: fitIcon(t), rarity: n(t.tier) >= 4 ? "legendary" : n(t.tier) >= 2 ? "rare" : "common", note: "It's in your wallet. Put it on at the mirror." });
                await allTypes(true);
                body.redraw();
              },
            })
          : huntOfType(t.id)
            ? huntChip(huntOfType(t.id))
            : h("span.chip", { "data-tip": "Not sold for SEND: it comes from the Workshop, Capsule Eggs and the Prize Draw" }, "not for sale"),
      ),
    );
    return h(
      "div.stack",
      h(
        "div.row",
        h("button.chip.btnlike", { type: "button", "aria-pressed": String(pick.saleOnly), "data-tip": "Show only the types sold for SEND, or every type", onclick: () => { pick.saleOnly = !pick.saleOnly; pick.page = 0; body.redraw(); } }, pick.saleOnly ? "🛍️ For sale" : "📚 Every type"),
        h("button.chip.btnlike", { type: "button", "data-tip": "The page before", onclick: () => { pick.page = Math.max(0, pick.page - 1); body.redraw(); } }, "‹"),
        h("small.dim", `page ${pick.page + 1} of ${pages}`),
        h("button.chip.btnlike", { type: "button", "data-tip": "The next page", onclick: () => { pick.page = Math.min(pages - 1, pick.page + 1); body.redraw(); } }, "›"),
        h("label.field", "Copies", amt),
      ),
      h("div.pl-wardrobe-cards", cards),
    );
  });
  return station({
    icon: "🛍️",
    title: "The shop",
    desc: "Every item type, its tier, modifiers and the copies left of its supply. The ones for sale cost their tier's price in SEND, paid to the treasury.",
    wide: true,
    children: [body],
    actions: [
      verb("Read the racks", "wardrobeConfig(), then wardrobeTypes(from, 100) page by page: the whole catalog. Free reads.", async () => (await allTypes(true)).length, { icon: "📚", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeConfig", "WardrobeViewFacet.wardrobeTypes"], done: "Catalog read", float: (k) => `${k} types`, floatKind: "info", after: () => body.redraw() }),
    ],
  });
}

// --- your wardrobe -----------------------------------------------------------------------------------------------
function mineStation(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "A wardrobe");
    const held = await holdingsOf(RH.account);
    const vault = await view(W, "wardrobeVaultOf", [BigInt(RH.account)]);
    if (!held.length) return h("p.dim", "Your Send ID holds no wardrobe items yet. Buy one in the shop, or borrow one from a friend.");
    const wallets = await view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)]);
    return h(
      "div.pl-wardrobe-cards",
      held.map((x) => {
        const v = x.inVault; // from the one cached read (#19): never a balanceOf per held type on a redraw
        return h(
          `div.pl-wardrobe-card.r-${TIERS[n(x.t.tier)]}`,
          { "data-tip": `wardrobeHoldingsOf: ${x.owned} owned (wallets and vault, ${v} of them in the vault), ${x.borrowed} borrowed on live loans` },
          h("span.pl-wardrobe-ico", { "aria-hidden": "true" }, fitIcon(x.t)),
          h("b", x.t.name),
          h("div.row", x.owned ? h("span.chip.green", `👛 ×${x.owned}`) : null, x.borrowed ? h("span.chip.ice", { "data-tip": "On loans to you: they stop counting at the loan's expiry" }, `🤝 ×${x.borrowed}`) : null, v ? h("span.chip.gold", { "data-tip": `In your Send ID's wardrobe vault ${vault}` }, `🔐 ×${v}`) : null),
          v
            ? verb("To my wallet", `wardrobeWithdraw(${x.t.id}, ${v}, wallet): moves them from your Send ID's vault to one of its own linked wallets (only ever its own). Relayed when signed in.`, () => {
                const w = wallets.find((a) => sameAddr(a, me())) ?? wallets[0];
                if (!w) throw refuse("Your Send ID has no wallet yet: link one at the ID Office first.");
                return rhAct("WardrobeFacet", "wardrobeWithdraw", [x.t.id, v, w], { label: `👛 ${x.t.name} to my wallet` });
              }, { icon: "👛", kind: "ghost", fn: "WardrobeFacet.wardrobeWithdraw", xp: 5, done: "In your wallet", after: () => body.redraw() })
            : null,
        );
      }),
    );
  });
  return station({
    icon: "🧺",
    title: "Your wardrobe",
    desc: "Every type your Send ID holds, in any linked wallet or its wardrobe vault (where an email account's prizes land), and what it has borrowed.",
    wide: true,
    children: [body],
    actions: [
      verb("Count my items", "wardrobeHoldingsOf(account, from, 500): every type your Send ID has (owned, borrowed and in its vault), read again now, one read a page, and wardrobeVaultOf(account). Free reads.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        await view(W, "wardrobeVaultOf", [BigInt(RH.account)]);
        return (await holdingsOf(RH.account, { fresh: true })).length;
      }, { icon: "🔎", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeHoldingsOf", "WardrobeViewFacet.wardrobeVaultOf"], done: "Counted", float: (k) => `${k} types held`, floatKind: "info" }),
    ],
  });
}

// --- the mirror: the Sendling's sixteen slots -------------------------------------------------------------------
function mirrorStation(ctx) {
  const body = live(async () => {
    await rhNow();
    const sl = await sendlingNow();
    if (!sl?.exists) return h("p.dim", "Pick your Sendling in the bar above (its number) to dress it.");
    const [lo, bonus, keptBonus, state] = await Promise.all([view(W, "wardrobeLoadoutOf", [sl.id]), view(W, "wardrobeBonusOf", [sl.id]), view(W, "wardrobeKeptBonusOf", [sl.id]), view(W, "wardrobeStateOf", [sl.id])]);
    const [mods, shine] = bonus;
    const keptShine = keptBonus[1];
    const borrowed = n(state.borrowedSlots ?? state[1]);
    const held = sl.mine ? await holdingsOf(RH.account) : [];
    const seasonal = sl.mine ? await seasonHeldOf(RH.account).catch(() => []) : [];
    const types = await allTypes();
    const bookedAll = [...lo.booked].map((b) => BigInt(b));
    // a two-handed toy (one copy) reads in both hands: say so
    const both = (piece) => !isSeasonPiece(piece) && BigInt(piece) && maskSlots(types[typeOfPiece(piece) - 1]?.slots ?? 0).length > 1;
    // the ten named slots always; a spare one only once something fills it
    const shown = SLOTS.map((name, slot) => ({ name, slot })).filter(({ slot }) => slot < NAMED_SLOTS || bookedAll[slot]);
    const slots = await Promise.all(shown.map(async ({ name, slot }) => {
      const worn = BigInt(lo.worn[slot]);
      const booked = bookedAll[slot];
      const loanId = n(lo.loans[slot]);
      const mine = held.filter((x) => fitsSlot(x.t, slot));
      const theirs = seasonal.filter((x) => x.slot === slot);
      const box = h("select", { "aria-label": `Put on in the ${name} slot`, "data-tip": `Pick a piece you have for the ${name}: wardrobe items, and Season Hall items that go there` }, mine.length || theirs.length ? null : h("option", { value: "" }, sl.mine ? "nothing that fits" : "not your Sendling"));
      for (const x of mine) box.append(h("option", { value: String(x.t.ledgerId) }, `${x.t.name} (${TIERS[n(x.t.tier)]}${fitText(x.t) === "both hands" ? ", both hands" : ""}${x.borrowed && !x.owned ? ", borrowed" : ""})`));
      for (const x of theirs) box.append(h("option", { value: String(x.piece) }, `${x.name} (Season Hall, ${x.rarity})`));
      return h(
        "div.pl-wardrobe-slot",
        h("div.pl-wardrobe-slothead", h("span", { "aria-hidden": "true" }, SLOT_ICON[slot]), h("b", name)),
        worn ? h("p", `${await typeName(worn)}${both(worn) ? " (both hands)" : ""}${loanId ? " (borrowed)" : ""}`) : booked ? h("p.dim", { "data-tip": "wardrobeLoadoutOf(...).booked: a borrowed copy whose loan has run out counts for nothing until it ends" }, `${await typeName(booked)} (loan ran out)`) : h("p.dim", "Empty"),
        sl.mine ? h("label.field", box) : null,
        sl.mine
          ? h(
              "div.row",
              verb("Put on", `wardrobeEquip(sendling, ${slot}, ledgerId): one copy of the picked piece goes from your wallets or vault onto Sendling #${sl.serial} (a borrowed one is booked from its loan), filling every slot it takes (a two-handed toy both hands). Putting on never swaps on the chain: whatever those slots hold comes off first, back to you (wardrobeUnequip, one move more). It stays with the Sendling if you sell it. Relayed when signed in.`, async () => {
                await needMine();
                if (!box.value) throw refuse(`You have nothing that fits the ${name}.`);
                const piece = BigInt(box.value);
                const t = isSeasonPiece(piece) ? null : types[typeOfPiece(piece) - 1];
                const now_ = (await view(W, "wardrobeLoadoutOf", [sl.id])).booked.map((b) => BigInt(b));
                const off = new Set();
                for (const f of t ? fillsOf(t, slot) : [slot]) if (now_[f] && now_[f] !== piece && !off.has(String(now_[f]))) {
                  off.add(String(now_[f]));
                  await rhAct("WardrobeFacet", "wardrobeUnequip", [sl.id, f], { label: `🧺 Take off (${SLOTS[f]})` });
                }
                return rhAct("WardrobeFacet", "wardrobeEquip", [sl.id, slot, piece], { label: `👕 Put on (${name})` });
              }, {
                icon: "👕", kind: "primary", fn: "WardrobeFacet.wardrobeEquip", xp: 5, done: "Put on", fx: "sparks",
                after: (r, b) => {
                  if ((r?.logs ?? []).some((l) => l.name === "WardrobeSetCompleted")) {
                    burst(b, { kind: "confetti", count: 40 });
                    floatText(b, "Outfit set complete! +1 Prize Ticket", { kind: "xp", big: true });
                  }
                  body.redraw();
                },
              }),
              booked ? verb("Take off", `wardrobeUnequip(sendling, ${slot}): your own piece comes back to the Sendling's holder (out of every slot it fills); a borrowed one goes back to its loan.`, async () => { await needMine(); return rhAct("WardrobeFacet", "wardrobeUnequip", [sl.id, slot], { label: `🧺 Take off (${name})` }); }, { icon: "🧺", kind: "ghost", fn: "WardrobeFacet.wardrobeUnequip", done: "Taken off", after: () => body.redraw() }) : null,
            )
          : null,
      );
    }));
    return h(
      "div.stack",
      h("div.row", stat({ label: "Wardrobe Shine", value: int(shine), icon: "✨", tip: "wardrobeBonusOf(sendling): the Shine its pieces' tiers (Season Hall items by rarity or crown) and complete sets add" }), stat({ label: "Goes with it", value: int(keptShine), icon: "🧳", tip: "wardrobeKeptBonusOf(sendling): the Shine of its own pieces and Season items only: what a sale, an offer's pin, a rental and the Rally's Shine board count (a borrowed copy goes back to its lender)" }), ...[...mods].map((m, k) => stat({ label: TRAITS[k], value: `${n(m) >= 0 ? "+" : ""}${n(m)}`, tip: `wardrobeBonusOf: what it wears adds to its ${TRAITS[k]} (Season Hall items add none)` }))),
      h("small.dim.pl-wardrobe-hold", { "data-tip": "RALLY.md: one outfit counts toward one Sendling's place at a time" }, `🏁 ${SHINE_HOLD_HINT}`),
      borrowed ? h("small.dim", { "data-tip": "wardrobeStateOf(sendling): its borrowed slots" }, `${borrowed} borrowed cop${borrowed === 1 ? "y shows" : "ies show"} on it but never go${borrowed === 1 ? "es" : ""} with it: a sale, an offer or a rental counts only its own pieces, and it can't be listed for rent while it wears one.`) : null,
      h("div.pl-wardrobe-slots", slots),
    );
  });
  return station({
    icon: "🪞",
    title: "The mirror",
    desc: "Your Sendling's sixteen slots: body, face, eyes, head, both hands, back, trail, pet and the Vehicle wrap (worn by whatever it rides, not on it: the old backdrops are wraps now), and six spare for kinds to come. Put on wardrobe pieces and your Season Hall items (in their own slots); each goes onto the Sendling and stays with it. A two-handed toy fills both hands with one copy; an either-hand item in both hands takes two. Everyday dressing is in one place: 👕 Wardrobe in the Menu (My Sendling).",
    wide: true,
    children: [h("p.row", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "My Sendling → 👕 Wardrobe: every slot in one place, with your colors", onclick: () => import("../../meta/sendlings/index.js").then((m) => m.openSendling("dress")) }, "👕 Open my wardrobe")), body],
    actions: [
      verb("Read its look", "wardrobeLoadoutOf(sendling), wardrobeWornOf(sendling), wardrobeKeptOf(sendling) and wardrobeBonusOf(sendling): each slot's piece (a borrowed copy past its loan reads empty), its holder, what goes with it (a borrowed copy never does), and the bonus. Free reads.", async () => {
        const sl = await sendlingNow();
        if (!sl) throw refuse("Pick a Sendling first.");
        const [lo] = await Promise.all([view(W, "wardrobeLoadoutOf", [sl.id]), view(W, "wardrobeWornOf", [sl.id]), view(W, "wardrobeKeptOf", [sl.id]), view(W, "wardrobeBonusOf", [sl.id])]);
        return lo;
      }, { icon: "🪞", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeLoadoutOf", "WardrobeViewFacet.wardrobeWornOf", "WardrobeViewFacet.wardrobeKeptOf", "WardrobeViewFacet.wardrobeBonusOf", "WardrobeViewFacet.wardrobeKeptBonusOf", "WardrobeViewFacet.wardrobeStateOf"], done: "Look read" }),
      verb("What is a Season item here?", "wardrobeSeasonPiece(ledgerId) for the first Season Hall item you hold: whether Season Hall knows it, the slot it goes in, and its Shine (its rarity tier, or its crown). Free read.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const [first] = await seasonHeldOf(RH.account);
        if (!first) throw refuse("You hold no Season Hall item yet: claim one at Season Hall.");
        return view(W, "wardrobeSeasonPiece", [first.piece]);
      }, { icon: "🏆", kind: "ghost", fn: "WardrobeViewFacet.wardrobeSeasonPiece", done: "Read" }),
    ],
  });
}

// --- outfit sets -------------------------------------------------------------------------------------------------
function setsStation(ctx) {
  const pick = { page: 0 };
  const body = live(async () => {
    await rhNow();
    const sets = await allSets();
    const types = await allTypes();
    const sl = await sendlingNow();
    let worn = new Set();
    let done = new Set();
    let on = new Set();
    if (sl?.exists) {
      const [w, d, lo] = await Promise.all([view(W, "wardrobeSetsWornOf", [sl.id]), view(W, "wardrobeSetsDoneOf", [sl.id]), view(W, "wardrobeWornOf", [sl.id])]);
      worn = new Set([...w].map(n));
      done = new Set([...d].map(n));
      on = new Set([...lo].filter((x) => BigInt(x) && !isSeasonPiece(x)).map(typeOfPiece));
    }
    const pages = Math.max(1, Math.ceil(sets.length / 10));
    pick.page = Math.min(pick.page, pages - 1);
    const rows = sets.slice(pick.page * 10, pick.page * 10 + 10).map((s) => {
      const id = n(s.id);
      return h(
        `div.pl-wardrobe-set${worn.has(id) ? ".is-worn" : ""}`,
        h("b", s.name),
        h("small.dim", `+${int(s.shine)} Shine · ${modsText(s.mods)}`),
        h("div.row", [...s.pieces].map((p) => h(`span.chip${on.has(n(p)) ? ".green" : ""}`, { "data-tip": on.has(n(p)) ? "The Sendling wears it" : "Not on the Sendling" }, types[n(p) - 1]?.name ?? `#${p}`))),
        h("div.row", worn.has(id) ? h("span.chip.gold", { "data-tip": "wardrobeSetsWornOf: complete on the Sendling now; its Shine and modifiers count" }, "✨ Worn") : null, done.has(id) ? h("span.chip.green", { "data-tip": "wardrobeSetsDoneOf: completed once on this Sendling with its own copies (XP and a Prize Ticket paid)" }, "✓ Completed") : null),
      );
    });
    return h(
      "div.stack",
      rewards([
        { icon: "✨", text: `${worn.size} worn now`, kind: worn.size ? "gold" : "" },
        { icon: "🎟️", text: `${done.size} of ${sets.length} completed on this Sendling`, kind: done.size ? "green" : "" },
      ]),
      h("div.row", h("button.chip.btnlike", { type: "button", "data-tip": "The page before", onclick: () => { pick.page = Math.max(0, pick.page - 1); body.redraw(); } }, "‹"), h("small.dim", `page ${pick.page + 1} of ${pages}`), h("button.chip.btnlike", { type: "button", "data-tip": "The next page", onclick: () => { pick.page = Math.min(pages - 1, pick.page + 1); body.redraw(); } }, "›")),
      h("div.pl-wardrobe-sets", rows),
    );
  });
  return station({
    icon: "🎭",
    title: "Outfit sets",
    desc: "Wear every piece of a set on your Sendling and its Shine and modifiers add up on top. The first time a Sendling completes one with its own pieces pays XP and a Prize Ticket, once per Sendling; borrowed pieces count for the look, never the prize.",
    wide: true,
    children: [body],
    actions: [
      verb("Read the sets", "wardrobeSets(from, 100), and for the Sendling wardrobeSetsWornOf(sendling) and wardrobeSetsDoneOf(sendling). Free reads.", async () => {
        const list = await allSets(true);
        const sl = await sendlingNow();
        if (sl) await Promise.all([view(W, "wardrobeSetsWornOf", [sl.id]), view(W, "wardrobeSetsDoneOf", [sl.id])]);
        return list.length;
      }, { icon: "🎭", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeSets", "WardrobeViewFacet.wardrobeSetsWornOf", "WardrobeViewFacet.wardrobeSetsDoneOf"], done: "Sets read", float: (k) => `${k} sets`, floatKind: "info", after: () => body.redraw() }),
    ],
  });
}

// --- saved looks -------------------------------------------------------------------------------------------------
function looksStation(ctx) {
  const name = txt("Look name", "A name for the look (1 to 32 bytes)", "", "Sunday best");
  const body = live(async () => {
    await rhNow();
    const sl = await sendlingNow();
    if (!sl?.exists) return h("p.dim", "Pick your Sendling in the bar above: its looks are its own.");
    const [list, room] = await view(W, "wardrobeLooksOf", [sl.id]);
    const cfg = await view(W, "wardrobeConfig");
    const rows = await Promise.all([...list].map(async (l) => {
      const items = [...l.items].map((t) => BigInt(t));
      // a two-handed toy is named in both hands: list it once
      const names = await Promise.all(items.map(async (t, slot) => (t && items.indexOf(t) === slot ? `${SLOT_ICON[slot]} ${await typeName(t)}` : null)));
      const rename = txt("New name", "The look's new name", l.name);
      return h(
        "div.pl-wardrobe-look",
        h("b", `#${n(l.id)} ${l.name}`),
        h("small.dim", names.filter(Boolean).join(" · ") || "an empty look"),
        sl.mine
          ? h(
              "div.row",
              verb("Wear it", `wardrobeWearLook(sendling, ${n(l.id)}): keeps what the Sendling already wears of it, puts on what you have of the rest (two copies for a pair), and takes everything else off. Relayed when signed in.`, async () => { await needMine(); return rhAct("WardrobeLookFacet", "wardrobeWearLook", [sl.id, l.id], { label: `🪞 Wear ${l.name}` }); }, { icon: "🪞", kind: "primary", fn: "WardrobeLookFacet.wardrobeWearLook", xp: 5, done: "Look on", fx: "sparks", after: () => body.redraw() }),
              h("label.field", rename),
              verb("Rename", `wardrobeRenameLook(sendling, ${n(l.id)}, name). Relayed when signed in.`, async () => { await needMine(); return rhAct("WardrobeLookFacet", "wardrobeRenameLook", [sl.id, l.id, String(rename.value).trim()], { label: "✏️ Rename a look" }); }, { icon: "✏️", kind: "ghost", fn: "WardrobeLookFacet.wardrobeRenameLook", done: "Renamed", after: () => body.redraw() }),
              verb("Delete", `wardrobeDeleteLook(sendling, ${n(l.id)}): frees its id for the next save. Relayed when signed in.`, async () => { await needMine(); return rhAct("WardrobeLookFacet", "wardrobeDeleteLook", [sl.id, l.id], { label: "🗑️ Delete a look" }); }, { icon: "🗑️", kind: "danger", fn: "WardrobeLookFacet.wardrobeDeleteLook", done: "Deleted", after: () => body.redraw() }),
            )
          : null,
      );
    }));
    return h(
      "div.stack",
      meter({ label: "Looks", value: list.length, max: Math.max(1, n(room)), kind: "gold", text: `${list.length} / ${int(room)}`, tip: `Three are free for each Sendling; each more costs ${fmtSend(cfg.lookFee, 0)} (up to ${int(cfg.maxLooks)})` }),
      rows.length ? h("div.stack", rows) : h("p.dim", "No looks saved for this Sendling yet: dress it at the mirror, then save it here."),
    );
  });
  return station({
    icon: "📸",
    title: "Saved looks",
    desc: `Save what your Sendling wears as a look, and put it back on in one go. Looks belong to the Sendling and go with it. Three are free; more room costs the owner's look fee in SEND. ${SHINE_HOLD_HINT}`,
    wide: true,
    children: [body, h("label.field", "Name", name)],
    actions: [
      verb("Save what it wears", "wardrobeSaveLook(sendling, name, items): what its slots hold now (wardrobeLoadoutOf(...).booked), under its lowest free look id. A look is a wish list. Relayed when signed in.", async () => {
        const sl = await needMine();
        const lo = await view(W, "wardrobeLoadoutOf", [sl.id]);
        const nm = String(name.value).trim() || "My look";
        return rhAct("WardrobeLookFacet", "wardrobeSaveLook", [sl.id, nm, [...lo.booked].map(BigInt)], { label: `📸 Save ${nm}` });
      }, { icon: "📸", kind: "gold", fn: "WardrobeLookFacet.wardrobeSaveLook", xp: 8, done: "Look saved", after: () => body.redraw() }),
      verb("Buy room for one more", "wardrobeBuyLookRoom(sendling, maxFee): the owner's look fee in SEND, from your wallet's ledger SEND to the treasury, for one more look of this Sendling (up to 30). Your wallet signs it.", async () => {
        const sl = await needMine();
        const cfg = await view(W, "wardrobeConfig");
        return sendAs("WardrobeLookFacet", "wardrobeBuyLookRoom", [sl.id, cfg.lookFee], { label: "📸 More look room" });
      }, { icon: "🪙", kind: "ghost", fn: "WardrobeLookFacet.wardrobeBuyLookRoom", done: "More room", after: () => body.redraw() }),
      verb("Read its looks", "wardrobeLooksOf(sendling) and wardrobeLook(sendling, 1). Free reads.", async () => {
        const sl = await sendlingNow();
        if (!sl) throw refuse("Pick a Sendling first.");
        await view(W, "wardrobeLook", [sl.id, 1n]);
        return view(W, "wardrobeLooksOf", [sl.id]);
      }, { icon: "📖", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeLooksOf", "WardrobeViewFacet.wardrobeLook"], done: "Looks read" }),
    ],
  });
}

// --- the lending desk --------------------------------------------------------------------------------------------
/**
 * Loans offered to Send ID `account` and not yet taken (#58 of the f4d8199 check): wardrobeLoansOf lists only live
 * loans, so an offer was findable only through the bell. Found from WardrobeLent's indexed borrower in the diamond's
 * own logs (no on-chain list of offers, which a griefer could fill). R33 of the c0b2dc9 check: the offers already taken
 * or closed (WardrobeLoanAccepted, WardrobeLoanEnded) are dropped BEFORE the cap, so thirty lend-and-cancel pairs can't
 * push an open offer out of sight; then the newest OFFERS_SHOWN still open are each read live
 * (wardrobeLoan), and `more` says how many open ones are past the cap. Kept a minute or until your own move lands.
 */
const OFFERS_MS = 60_000;
const OFFERS_SHOWN = 30;
const offers = { key: null, at: 0, p: null };
onTx((t) => t?.status && (offers.p = null));
const topic32 = (v) => "0x" + BigInt(v).toString(16).padStart(64, "0");
function offeredTo(account) {
  const key = String(account);
  if (offers.p && offers.key === key && Date.now() - offers.at < OFFERS_MS) return offers.p;
  Object.assign(offers, { key, at: Date.now() });
  const p = (async () => {
    const lend = iface("WardrobeLendFacet");
    const ev = lend.getEvent("WardrobeLent");
    const topic = topic32(account);
    const from = "0x" + Number(NET.testnet ? C.manifest?.startBlock ?? 0 : 0).toString(16);
    const logs = await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: from, toBlock: "latest", topics: [ev.topicHash, null, null, topic] }]);
    const ids = [...new Set(logs.map((l) => BigInt(l.topics[1])))];
    // only the borrower (taking, turning down, giving back) or the lender (cancelling, reclaiming) closes a loan, and
    // both events index that Send ID second: one read per eight of them (the gate's limit on a topic list)
    const closed = new Set();
    const ends = [lend.getEvent("WardrobeLoanAccepted").topicHash, lend.getEvent("WardrobeLoanEnded").topicHash];
    const closers = [...new Set([topic, ...logs.map((l) => l.topics[2])])];
    for (let at = 0; at < closers.length; at += 8) {
      const by = closers.slice(at, at + 8);
      for (const l of await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: from, toBlock: "latest", topics: [ends, null, by] }])) closed.add(BigInt(l.topics[1]));
    }
    const open = ids.filter((id) => !closed.has(id)).reverse(); // newest first
    const loans = await Promise.all(open.slice(0, OFFERS_SHOWN).map((id) => view(W, "wardrobeLoan", [id])));
    return Object.assign(
      loans.filter((l) => n(l.state) === 1 && BigInt(l.borrower) === BigInt(account)),
      { more: Math.max(0, open.length - OFFERS_SHOWN) },
    );
  })();
  offers.p = p;
  p.catch(() => offers.p === p && (offers.p = null));
  return p;
}

function lendStation(ctx) {
  const typeIn = num("Type id", "The item type to lend (its id in the shop)", "", { min: 1 });
  const amt = num("Copies", "How many copies (1 to 10)", "1", { min: 1 });
  const to = txt("To", "The Send ID or @handle that borrows them", "", "@friend or Send ID");
  const days = num("Days", "How long, in days (at most 90)", "7", { min: 1 });
  const rent = txt("Rent", "SEND the borrower pays you up front to take it (0 = free; they take it from their lending desk)", "0");
  const revocable = h("input", { type: "checkbox", "aria-label": "Revocable", "data-tip": "You may take it back before it ends (a rented loan never is)" });
  // R34 of the c0b2dc9 check: an offer at or past its expiry can't be taken (WardrobeLoanExpired), only turned down; the
  // desk's draw reads the chain's clock first, so loanRow and take() judge every row by it
  let deskNow = 0;
  const lapsed = (l) => n(l.state) === 1 && deskNow > 0 && n(l.expiry) <= deskNow;
  const loanRow = (l, side, redraw) => {
    const st = LOAN_STATE[n(l.state)];
    const ends = n(l.expiry);
    const live_ = l.live;
    return h(
      `div.pl-wardrobe-loan.is-${lapsed(l) ? "ended" : st}`,
      h("b", `#${n(l.id)} · ${int(l.amount)} × type ${n(l.typeId)}`),
      h("small.dim", `${side === "in" ? `from Send ID #${n(l.lender)}` : `to Send ID #${n(l.borrower)}`} · ${live_ ? `live until ${timeOf(ends)}` : lapsed(l) ? `offered for ${fmtSend(l.rent, 0)}, expired ${timeOf(ends)}${side === "in" ? ": turn it down" : ": take it back"}` : st === "offered" ? `offered for ${fmtSend(l.rent, 0)} until ${timeOf(ends)}` : `expired ${timeOf(ends)}`}${l.revocable ? " · revocable" : ""}`),
      h(
        "div.row",
        side === "in"
          ? verb(st === "offered" ? "Turn down" : "Give back", `wardrobeReturn(${n(l.id)}): the copies go back to the lender's wallet, at any time. Relayed when signed in.`, () => rhAct("WardrobeLendFacet", "wardrobeReturn", [l.id], { label: "🤝 Give a loan back" }), { icon: "↩️", kind: "ghost", fn: "WardrobeLendFacet.wardrobeReturn", done: "Given back", after: redraw })
          : verb("Take back", `wardrobeReclaim(${n(l.id)}): an offer nobody took, a loan that has expired, or any time when it is revocable; the copies come back to the wallet that lent them. Relayed when signed in.`, async () => {
              if (st === "live" && !l.revocable && (await now()) < ends) throw refuse(`It runs until ${timeOf(ends)} and isn't revocable.`);
              return rhAct("WardrobeLendFacet", "wardrobeReclaim", [l.id], { label: "🤝 Take a loan back" });
            }, { icon: "📥", kind: "ghost", fn: "WardrobeLendFacet.wardrobeReclaim", done: "Taken back", after: redraw }),
      ),
    );
  };
  const offerIn = num("Loan id", "A loan offered to you (its number: the list above, or your bell)", "", { min: 1 });
  const take = (l, redraw) =>
    lapsed(l)
      ? null
      : BigInt(l.rent)
      ? verb(`Take · ${fmtSend(l.rent, 0)}`, `wardrobeAcceptLoan(${n(l.id)}, maxRent): pays its rent from your wallet's ledger SEND straight to the lender's wallet, and it counts for you until it ends. Your wallet signs it.`, () => sendAs("WardrobeLendFacet", "wardrobeAcceptLoan", [l.id, l.rent], { label: "🤝 Take a rented loan" }), { icon: "🪙", kind: "gold", fn: "WardrobeLendFacet.wardrobeAcceptLoan", done: "Loan taken", after: redraw })
      : verb("Take", `wardrobeTakeFreeLoan(${n(l.id)}): this free loan counts for you until it ends. Relayed when signed in.`, () => rhAct("WardrobeLendFacet", "wardrobeTakeFreeLoan", [l.id], { label: "🤝 Take a free loan" }), { icon: "🤝", kind: "primary", fn: "WardrobeLendFacet.wardrobeTakeFreeLoan", done: "Loan taken", after: redraw });
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "Lending");
    const [[borrowed, lent], offered, t] = await Promise.all([view(W, "wardrobeLoansOf", [BigInt(RH.account)]), offeredTo(RH.account).catch(() => null), now()]);
    deskNow = t;
    const redraw = () => body.redraw();
    return h(
      "div.stack",
      h("b", "Offered to you"),
      offered === null
        ? h("p.dim", "Couldn't read the offers made to you just now: your bell tells you each one's number (type it below).")
        : offered.length
          ? h("div.stack", offered.map((l) => h("div.row", loanRow(l, "in", redraw), take(l, redraw))))
          : h("p.dim", "No loan is waiting for you to take it."),
      offered?.more ? h("p.dim", `${offered.more} more offered to you, older than these: type its number in Offer id below (your bell names each one).`) : null,
      h("b", "Borrowed"),
      borrowed.length ? h("div.stack", [...borrowed].map((l) => loanRow(l, "in", redraw))) : h("p.dim", "Nothing borrowed."),
      h("b", "Lent out"),
      lent.length ? h("div.stack", [...lent].map((l) => loanRow(l, "out", redraw))) : h("p.dim", "Nothing lent out."),
    );
  });
  return station({
    icon: "🤝",
    title: "The lending desk",
    desc: "Lend copies to a friend's Send ID until a date, up to 90 days: every loan is an offer the friend takes from their own lending desk (Offered to you; their bell tells them too), so nobody fills a Send ID's loans unasked. Their Sendlings may wear the copies while the loan runs, and they stop counting by themselves when it ends. The friend gives them back any time; you take them back once it ends, pulled off whatever Sendling wears them. A borrowed copy never goes with a Sendling that is sold or rented out.",
    wide: true,
    children: [body, h("div.pl-wardrobe-form", h("label.field", "Type id", typeIn), h("label.field", "Copies", amt), h("label.field", "To", to), h("label.field", "Days", days), h("label.field", "Rent (SEND)", rent), h("label.field", "Revocable", revocable)), h("div.row", h("label.field", "Offer id", offerIn))],
    actions: [
      verb("Lend", "wardrobeLend(type, copies, toAccount, expiry, revocable, rent): moves 1 to 10 copies from your wallet into the Wardrobe's loan escrow as an offer. Free: it waits for them to take it. With rent: it waits for them to pay you. Your wallet signs it.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const t = BigInt(Math.max(1, intOf(typeIn, "Type id")));
        const who = String(to.value).trim();
        if (!who) throw refuse("Who borrows them? Type a Send ID or @handle.");
        const acct = await resolveAccount(who);
        if (!acct) throw refuse(`No Send ID answers to “${who}”.`);
        if (n(acct) === n(RH.account)) throw refuse("That's your own Send ID.");
        const d = Math.min(90, Math.max(1, intOf(days, "Days")));
        const expiry = BigInt((await now()) + d * DAY);
        const r = sendIn(rent, "amount of rent");
        if (r > 0n && revocable.checked) throw refuse("A rented loan can't be revocable: the borrower gets the whole term they paid for.");
        return sendAs("WardrobeLendFacet", "wardrobeLend", [t, BigInt(Math.max(1, intOf(amt, "Copies"))), BigInt(acct), expiry, revocable.checked, r], { label: "🤝 Lend copies" });
      }, { icon: "🤝", kind: "gold", fn: "WardrobeLendFacet.wardrobeLend", xp: 10, done: "Lent", after: () => body.redraw() }),
      verb("Take a free loan", "wardrobeTakeFreeLoan(loanId): a free loan offered to your Send ID counts for you until it ends. Relayed when signed in.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const id = BigInt(Math.max(1, intOf(offerIn, "Loan id")));
        const l = await view(W, "wardrobeLoan", [id]);
        if (n(l.state) !== 1) throw refuse(`Loan #${id} isn't an open offer.`);
        if (n(l.borrower) !== n(RH.account)) throw refuse(`Loan #${id} is offered to Send ID #${n(l.borrower)}, not you.`);
        if (BigInt(l.rent)) throw refuse(`Loan #${id} asks rent: take it with "Take a rented loan".`);
        return rhAct("WardrobeLendFacet", "wardrobeTakeFreeLoan", [id], { label: "🤝 Take a free loan" });
      }, { icon: "🤝", fn: "WardrobeLendFacet.wardrobeTakeFreeLoan", done: "Loan taken", after: () => body.redraw() }),
      verb("Take a rented loan", "wardrobeAcceptLoan(loanId, maxRent): pays its rent from your wallet's ledger SEND straight to the lender's wallet, and it counts for you until it ends. Your wallet signs it.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const id = BigInt(Math.max(1, intOf(offerIn, "Loan id")));
        const l = await view(W, "wardrobeLoan", [id]);
        if (n(l.state) !== 1) throw refuse(`Loan #${id} isn't an open offer.`);
        if (n(l.borrower) !== n(RH.account)) throw refuse(`Loan #${id} is offered to Send ID #${n(l.borrower)}, not you.`);
        if (!BigInt(l.rent)) throw refuse(`Loan #${id} is free: take it with "Take a free loan".`);
        return sendAs("WardrobeLendFacet", "wardrobeAcceptLoan", [id, l.rent], { label: "🤝 Take a rented loan" });
      }, { icon: "🪙", kind: "ghost", fn: "WardrobeLendFacet.wardrobeAcceptLoan", done: "Loan taken", after: () => body.redraw() }),
      verb("Read my loans", "wardrobeLoansOf(account), wardrobeLentOf(type) for the type above (what the loan escrow holds for loans of it) and wardrobeLoanWornAt(id) for the offer id: which Sendlings wear its copies. Free reads.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const t = BigInt(Math.max(1, n(typeIn.value) || 1));
        const [out] = await Promise.all([view(W, "wardrobeLoansOf", [BigInt(RH.account)]), view(W, "wardrobeLentOf", [t])]);
        if (n(offerIn.value) > 0) await view(W, "wardrobeLoanWornAt", [BigInt(n(offerIn.value))]);
        return out;
      }, { icon: "📒", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeLoansOf", "WardrobeViewFacet.wardrobeLentOf", "WardrobeViewFacet.wardrobeLoanWornAt"], done: "Loans read" }),
    ],
  });
}

// --- the archive -------------------------------------------------------------------------------------------------
function archiveStation() {
  const idIn = num("Id", "A type, set, loan or Sendling number", "1", { min: 1 });
  const out = h("pre.pl-wardrobe-out", "");
  const show = (title, v) => (out.textContent = `${title}\n${JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2)}`);
  const plain = (r) => (r && typeof r.toObject === "function" ? r.toObject(true) : r);
  const id = () => BigInt(Math.max(0, intOf(idIn, "Id")));
  return station({
    icon: "📜",
    title: "The archive",
    desc: "Any type, set or loan by id, any Sendling's loadout, the escrows' books, and the module's own numbers.",
    children: [h("div.row", h("label.field", "Id", idIn)), out],
    actions: [
      verb("Type by id", "wardrobeType(id), wardrobeLedgerId(id) and wardrobeMintableOf(id): the type, the ledger id its copies carry, and how many may still be minted. Free reads.", async () => {
        const [t, lid, left] = await Promise.all([view(W, "wardrobeType", [id()]), view(W, "wardrobeLedgerId", [id()]), view("WardrobeFacet", "wardrobeMintableOf", [id()])]);
        show(t.name, { ...plain(t), ledgerId: lid, mintable: left });
      }, { icon: "🔎", kind: "ghost", fn: ["WardrobeViewFacet.wardrobeType", "WardrobeViewFacet.wardrobeLedgerId", "WardrobeFacet.wardrobeMintableOf"], done: "Read" }),
      verb("Set by id", "wardrobeSet(id). Free read.", async () => show("Set", plain(await view(W, "wardrobeSet", [id()]))), { icon: "🎭", kind: "ghost", fn: "WardrobeViewFacet.wardrobeSet", done: "Read" }),
      verb("My copies of type #id", "wardrobeHeldOf(your Send ID, id): the copies of one type you own (wallets and vault) and have borrowed on live loans. Free read.", async () => {
        if (!rhJoined()) throw refuse("Join first.");
        const [owned, borrowed] = await view(W, "wardrobeHeldOf", [BigInt(RH.account), id()]);
        show(`Type #${id()}`, { owned, borrowed });
      }, { icon: "🧺", kind: "ghost", fn: "WardrobeViewFacet.wardrobeHeldOf", done: "Read" }),
      verb("Loan by id", "wardrobeLoan(id). Free read.", async () => show("Loan", plain(await view(W, "wardrobeLoan", [id()]))), { icon: "🤝", kind: "ghost", fn: "WardrobeViewFacet.wardrobeLoan", done: "Read" }),
      verb("Sendlings' loadouts", "wardrobeLoadoutsOf([Sendling #id, the one you dress]): what each wears now and who holds it, as the 3D world reads it (up to 50 at once). Free read.", async () => {
        const list = await view(W, "wardrobeLoadoutsOf", [[sendlingIdOf(id() || 1n), sendlingIdOf(PICK.serial ?? 1)]]);
        show("Loadouts", [...list].map(plain));
      }, { icon: "👥", kind: "ghost", fn: "WardrobeViewFacet.wardrobeLoadoutsOf", done: "Read" }),
      verb("The escrows' books", "wardrobeEscrowBooks(ledger id of type #id): what the worn escrow and the loan escrow hold of it beside their books (kept apart). Free read.", async () => {
        const lid = await view(W, "wardrobeLedgerId", [id()]);
        show("Escrows", plain(await view(W, "wardrobeEscrowBooks", [lid])));
      }, { icon: "🏦", kind: "ghost", fn: "WardrobeViewFacet.wardrobeEscrowBooks", done: "Read" }),
      verb("The numbers", "wardrobeConfig(): types, sets, loans, tier prices, Shine, supply caps and modifier budgets, the look fee and limits, both escrows, the treasury, the pause. Free read.", async () => show("The Wardrobe", plain(await view(W, "wardrobeConfig"))), { icon: "📐", kind: "ghost", fn: "WardrobeViewFacet.wardrobeConfig", done: "Read" }),
    ],
  });
}
