// Sendlings (the Toy Box Workshop's front room): the player's character on-chain, played (contracts/sendlings/SENDLING.md).
//   Your Toy Box        the free starter box (one per Send ID, ever), the Toy Shop's boxes for SEND, and each box's
//                       journey: open (commit), settle (the next block's hash fixes its seed), the ten choices, adopt
//   Your Sendlings      every box and Sendling your Send ID holds (its wallets and its vault); pick one to play
//   The Sendling        its six traits and tint pack, Shine Score (base Shine with what it wears), Frenship (a point
//                       each day its player plays and earns XP, or a treat), XP and level (to 99), skill points
//                       and respec, name, Kingdoms heroes as jobs, Fuel above its stake, the active switch, the Send-off
//   Stats               the Sendlands' thirteen skills with what it wears raising them, the level it started at, its
//                       base Shine and Frenship; a box's ten start levels; each wardrobe type's skill (sendlingStats)
//   Elements            its element (its box's), its element gear's tier (every 10 levels) and the skill-tree branch
//                       picked at each; a box's ten elements; pick a branch (sendlingElements, ELEMENTS.md)
//   Ride-along XP       the Sendling you play as gains a share of your season XP (all the XP you earn), with
//                       a bonus from its hero jobs; anyone may settle it
//   The play streak     7 days in a row of play earns a Prize Ticket
//   XP drops            the owner's merkle drops: paste a proof, claim once per Sendling
//   The rules           tint packs, the level formula, rarity, batches, names and anyone's Sendling, read live
//   The hooks           what the other Sendlings modules call on the diamond itself (never you, never the relay)
//   👑 Owner's desk     batches (and stake units), the starter batch, grants, the respec fee and ride-along rate,
//                       XP drops, treats
// Buying, staking an adoption, Fuel, unfuel, the Send-off and a paid respec move SEND, so the wallet signs them; every
// other move is the Send ID's and is relayed when signed in. All SEND paid here goes to the treasury.
import { onTx, parseUnits } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { fmtSend, isOwner, now, refuse, eventOf } from "../../screens/kit.js";
import { reveal } from "../../engine/juice.js";
import { countdown, grid, meter, rewards, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhJoined } from "../../sendrh/rh.js";
import { fold, live, needJoin, rhBar, short } from "./idoffice.js";
import { allPages, nameRefusal, onNewAccount, scanCache, sendlingIdOf, serialOf, validSendlingName } from "../../meta/sendlings/data.js";
import { keccak256, toUtf8Bytes } from "/vendor/ethers.min.js";
import { travelsWith } from "./travels.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const TRAITS = ["Energy", "Grit", "Moxie", "Brains", "Eye Shape", "Eye Color"];
const TRAIT_ICON = ["⚡", "🪨", "😎", "🧠", "👁️", "🎨"];
const TINT_ICON = ["🍊", "🍇", "🖤", "🍬", "🫐", "🌿", "🏊", "🌙", "🍓", "☁️", "🍊", "💜", "💗"];
const STATUS = ["—", "Sealed Toy Box", "Opening", "Opened: pick one", "Sendling", "Sent off"];
const SEALED = 1;
const OPENING = 2;
const OPENED = 3;
const ADOPTED = 4;
const RULES = ["even (every value alike)", "tilted toward 50–99"];
const TREATS = { 1: ["🍪", "Small XP Treat", "+100 XP"], 2: ["🎂", "Big XP Treat", "+500 XP"], 3: ["🍬", "Small Frenship Treat", "+2 Frenship"], 4: ["🍭", "Big Frenship Treat", "+5 Frenship"] };
const FREN_TIP = "sendlingFriendshipOf, its Frenship: a point each UTC day its player plays and earns XP with it as theirs (sendlingPlayCredit, sent by the game's keeper); a week without play and it falls 1 every 24 hours, never below 0";
const treatId = (kind) => (4n << 248n) | (2n << 200n) | 0x300n | BigInt(kind);
const ownerTag = { text: "👑 owner only", kind: "gold", tip: "Only the diamond's owner may; anyone may try and see the refusal" };
/** LibSendling.validName in words (#31 of the f4d8199 check): an allow-list, so nothing invisible or lookalike passes. */
const NAME_RULE = "1–25 characters of letters, digits, spaces and plain punctuation (printable ASCII); no quotes or backslash, no space at either end or two in a row, no leading @, no “sendrh” in any case";
/** The key a name is unique (and blocked) by: its bytes with A–Z lowered, hashed (LibSendling.nameKey). */
const nameKeyOf = (name) => keccak256(toUtf8Bytes(String(name).replace(/[A-Z]/g, (c) => c.toLowerCase())));
/**
 * Whether your Send ID may give Sendling `id` the name now, as sendlingName will check it (T16):
 * sendlingNameAvailableFor answers for this Send ID and this Sendling (a name its own moderator wallet cleared, a name
 * held for the Sendling a moderator cleared it from). { ok, why: the refusal in words }
 */
async function nameFor(name, id) {
  const [ok, why] = await view("SendlingRulesViewFacet", "sendlingNameAvailableFor", [name, acct(), BigInt(id || 0)]);
  if (ok) return { ok: true, why: "" };
  // the hold, for the refusals that name it (3 a moderator's block, 4 your moderator wallet's clear, 5 held): V22
  const held = [3, 4, 5].includes(n(why)) ? await view("SendlingRulesViewFacet", "sendlingNameHeldFor", [nameKeyOf(name)]).catch(() => 0n) : 0n;
  return { ok: false, why: n(why) === 1 ? `“${name}” breaks the name rule: ${NAME_RULE}.` : nameRefusal(why, name, held) };
}

/**
 * The "Is a name blocked?" answer for sendlingNameBlockedBy(key) = [blocked, byOwner] and sendlingNameHeldFor(key) = held:
 * [a word for the float, the sentence the station shows] (U26: the float is one line that fades in about a second, so
 * it carries a word; the station's result line carries the sentence, wrapping at any width).
 */
export function nameBlockAnswer(blocked, byOwner, held) {
  const back = BigInt(held ?? 0) ? `Sendling #${serialOf(held)}` : "";
  // the owner's lift frees the name for anyone but a Send ID a moderator's clear barred (owner decision 8): V22
  if (blocked && byOwner) return ["owner's block", "blocked by the owner: only the owner lifts it; then the name is free for anyone but a Send ID whose moderator wallet once cleared it"];
  if (blocked) return ["moderator's block", `blocked by a moderator: the owner or a moderator lifts it${back ? `, and it goes back to ${back}, which alone may take it until the owner releases it` : ""}`];
  if (back) return ["held", `not blocked, but held for ${back}, the Sendling a moderator cleared it from: only it may take the name, until the owner releases it`];
  return ["not blocked", "not blocked and held for no Sendling"];
}

export const hasSendlings = () => Boolean(P.world?.modules?.sendling);
/** The Sendling the player is looking at (its ledger id), shared by the stations. */
const pick = { id: 0n, choice: 0 }; // (choice: which of an opened box's ten)
const acct = () => BigInt(RH.account || 0);
const rarityOf = (shine) => (shine >= 520 ? "legendary" : shine >= 470 ? "epic" : shine >= 420 ? "rare" : "common");
const sendIn = (input, what = "SEND") => {
  let wei;
  try {
    wei = parseUnits(String(input.value || "0").replace(/[, _]/g, "").trim(), 18);
  } catch {
    throw refuse(`"${input.value}" is not an amount of ${what}`);
  }
  if (wei <= 0n) throw refuse(`Put in some ${what}.`);
  return wei;
};
const numIn = (input, what) => {
  const v = String(input.value ?? "").trim();
  if (!/^\d+$/.test(v)) throw refuse(`${what} is a whole number.`);
  return BigInt(v);
};

/** Every box and Sendling a Send ID holds, page by page (sendlingIdsOf scans 1,000 serials at a time) until the last. */
const idsOf = (account) => allPages((from) => view("SendlingViewFacet", "sendlingIdsOf", [BigInt(account), from, 1000n]));
/**
 * The Hatchery's list of what your Send ID holds (#33 of the f4d8199 check): a scan of every serial, so it is read once
 * and kept until your own move lands (or a new Send ID, or ten minutes); a redraw (the 15-second tick, a tile click, the
 * SendRH bar's session refresh, which tells onRh listeners with the same Send ID: R38 of the c0b2dc9 check)
 * re-reads only each known id's sendlingInfo, and draws that ask while a scan runs share it.
 */
const HELD_IDS_MS = 10 * 60_000;
const heldIds = scanCache(HELD_IDS_MS);
onTx((t) => t?.status && heldIds.bump());
onRh(onNewAccount(() => RH.account, () => heldIds.bump())); // a new Send ID, never every session refresh (R38)
const myIds = (account) => heldIds.get(String(account), () => idsOf(account));

export default {
  hostWho: "sendy",
  host: () => (rhJoined() ? "Your Sendling is you, on the chain! Claim your free Toy Box, open it, and pick the one that's yours." : "A Sendling needs a Send ID: get one at the ID Office, then your free Toy Box waits here."),
  intro: [
    { who: "sendy", text: "Every Send ID gets one Toy Box, free, for ever. Inside are ten Sendlings: you pick one, and it's your character on the chain." },
    { who: "sendy", text: "Opening a box commits to the next block. Once that block is in, anyone can settle it: its hash picks the ten, so nobody chooses them, not even me." },
    { act: "point", text: "Play every day and your Sendling earns a Frenship point (a week without play and they start to fall); play anywhere (a share of your season XP rides along into the Sendling you play as), give it Kingdoms heroes as jobs for a bonus, and fuel it with SEND: the Fuel stays with the Sendling, whoever holds it next." },
  ],

  async ready() {
    if (!hasSendlings() || !RH.account) return null;
    const a = await view("SendlingViewFacet", "sendlingAccount", [acct()]).catch(() => null);
    if (!a) return null;
    if (!a.starterClaimed) return { count: 1, text: "Your free Toy Box is waiting" };
    const id = BigInt(a.active);
    if (id) {
      const p = P.world?.modules?.sendlingPlay ? await view("SendlingPlayFacet", "sendlingPlayOf", [id]).catch(() => null) : null;
      if (p?.falling) return { count: 1, text: "Your Sendling misses you: play today to stop its Frenship falling" };
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/sendling.css");
    const cleanups = [];
    if (!hasSendlings()) {
      root.append(h("p.dim", "This world's diamond has no Sendlings module."));
      return;
    }
    const s = {
      box: boxStation(ctx),
      mine: mineStation(ctx),
      one: sendlingStation(ctx),
      xp: xpStation(ctx),
      streak: streakStation(),
      drops: dropStation(),
      rules: rulesStation(),
      look: lookupStation(),
      stats: statsStation(),
      elements: elementsStation(),
    };
    root.append(
      rhBar(ctx, cleanups),
      grid(s.box, s.mine, s.one, s.stats, s.elements, s.xp, s.streak, s.drops, s.rules, s.look),
      fold("🔗 The hooks", "what the other Sendlings modules call on the diamond itself", "Diamond-only hooks: the wardrobe, workshop, rally and rental modules reach them by self-call. Anyone may try; the chain refuses.", hookStation()),
      fold("👑 Owner's desk", isOwner() ? "you hold the crown: batches, grants, fees, XP drops and treats" : "only the diamond's owner may pull these; anyone may look", "The sendling module's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", batchDesk(), grantDesk(), configDesk(), dropDesk(), treatDesk()),
    );
    const focus = () => {
      const big = root.querySelector(".pl-sl-next .verb");
      root.querySelectorAll(".verb-big").forEach((v) => v !== big && v.classList.remove("verb-big"));
      big?.classList.add("verb-big");
      for (const st of Object.values(s)) st.classList.toggle("station-glow", Boolean(big && st.contains(big)));
    };
    const refocus = () => setTimeout(focus, 400);
    G.refreshers.add(refocus);
    cleanups.push(onRh(refocus));
    refocus();
    return () => cleanups.forEach((f) => f());
  },
};

// --- your Toy Box ---------------------------------------------------------------------------------------------
function boxStation(ctx) {
  const body = live(async () => {
    if (!rhJoined()) return needJoin(ctx, "A Toy Box", { big: true });
    const [a, batches] = await Promise.all([view("SendlingViewFacet", "sendlingAccount", [acct()]), view("SendlingRulesViewFacet", "sendlingBatches")]);
    const shops = batches.filter((b) => b.open && BigInt(b.price) > 0n && n(b.left) > 0);
    const claimV = verb("Claim my free Toy Box", "sendlingClaimStarter(): one free Toy Box per Send ID, ever, from the starter batch. It lands in your wallet (relayed: your first linked wallet, or your vault if you have none). Earns XP.", async () => {
      const r = await rhAct("SendlingFacet", "sendlingClaimStarter", [], { label: "🎁 Claim my free Toy Box" });
      const ev = eventOf(r, "SendlingStarterClaimed");
      if (ev) pick.id = BigInt(ev.id);
      await reveal({ title: "A Toy Box!", subtitle: "Sealed, with ten Sendlings inside", icon: "🎁", rarity: "rare", note: "Open it next: the block after the opening picks the ten." });
      return r;
    }, { icon: "🎁", big: true, kind: "primary", fn: "SendlingFacet.sendlingClaimStarter", xp: 20, done: "Toy Box claimed", fx: "confetti", after: () => body.redraw() });
    const buys = shops.map((b) =>
      verb(`Buy a Toy Box · ${fmtSend(b.price, 0)}`, `sendlingBuyBox(${n(b.id)}, 1, ${fmtSend(b.price, 0)}): one Toy Box of batch ${n(b.id)} (${int(b.left)} left, roll ${RULES[n(b.rule)]}), at most this price. Your wallet pays the SEND to the treasury, so it signs (never relayed). Adopting from it stakes ${fmtSend(b.stakeUnit, 0)} × 10, 25, 100 or 1,000 by the Sendling's Shine as its Fuel.`, async () => {
        const r = await sendAs("SendlingFacet", "sendlingBuyBox", [BigInt(b.id), 1n, BigInt(b.price)], { label: `🛒 Buy a Toy Box (batch ${n(b.id)})` });
        const ev = eventOf(r, "SendlingBoxMinted");
        if (ev) pick.id = BigInt(ev.id);
        return r;
      }, { icon: "🛒", kind: "primary", fn: "SendlingFacet.sendlingBuyBox", xp: 10, done: "Toy Box bought", fly: { icon: "🪙", to: "#hud-send" }, after: () => body.redraw() }),
    );
    return h(
      "div.stack",
      a.starterClaimed ? h("p.good", "✅ Your free Toy Box is claimed (one per Send ID, ever).") : h("div.pl-sl-next", claimV),
      shops.length ? h("div.row", a.starterClaimed ? {} : { "data-more": "" }, buys) : h("p.dim", "The Toy Shop has no box on sale right now."),
      h("small.dim", "All SEND paid here goes to the Send treasury."),
    );
  });
  return station({ icon: "🎁", title: "Your Toy Box", desc: "Claim the free one, or buy more from the Toy Shop. Each box holds ten Sendlings: you adopt one.", children: [body] });
}

// --- your Sendlings ------------------------------------------------------------------------------------------
function mineStation(ctx) {
  const body = live(async () => {
    if (!rhJoined()) return needJoin(ctx, "Your Sendlings");
    const [ids, active] = await Promise.all([myIds(RH.account), view("SendlingViewFacet", "sendlingActiveOf", [acct()])]);
    if (!ids.length) return h("p.dim", "You hold no Toy Box or Sendling yet.");
    if (!pick.id || !ids.includes(pick.id)) pick.id = BigInt(active) || ids[0];
    const infos = await Promise.all(ids.map((id) => view("SendlingViewFacet", "sendlingInfo", [id])));
    return h(
      "div.loot-grid",
      infos.map((v) =>
        tile({
          icon: n(v.status) === ADOPTED ? TINT_ICON[n(v.tint)] ?? "🧸" : "🎁",
          title: v.name,
          sub: n(v.status) === ADOPTED ? `Lv ${int(v.level)} · ✨ ${int(v.shine)}` : STATUS[n(v.status)],
          rarity: n(v.status) === ADOPTED ? rarityOf(n(v.shine)) : "common",
          selected: BigInt(v.id) === pick.id,
          badge: BigInt(v.id) === BigInt(active) ? "▶" : null,
          tip: `${v.name}: ${STATUS[n(v.status)]}${BigInt(v.id) === BigInt(active) ? " (the one you play as)" : ""}${v.holder.toLowerCase() !== me().toLowerCase() ? ` · held in ${short(v.holder)}` : ""}`,
          onclick: () => {
            pick.id = BigInt(v.id);
            G.refreshers.forEach((fn) => fn());
          },
        }),
      ),
    );
  });
  return station({ icon: "🧸", title: "Your Sendlings", desc: "Every box and Sendling your Send ID holds, in any of its wallets or its vault (sendlingIdsOf). Pick one.", children: [body] });
}

// --- one Sendling --------------------------------------------------------------------------------------------
function sendlingStation(ctx) {
  const nameIn = h("input", { type: "text", maxlength: 25, placeholder: "A name (1–25 characters)", "aria-label": "Name", "data-tip": NAME_RULE });
  const fuelIn = h("input", { type: "text", inputmode: "decimal", value: "1000", "aria-label": "SEND", "data-tip": "Whole SEND" });
  const heirIn = h("input", { type: "text", placeholder: "the heir's ledger id", "aria-label": "Heir", "data-tip": "Another Sendling your Send ID holds: it gets the XP" });
  const jobsIn = h("input", { type: "text", placeholder: "hero ids, e.g. 3, 17", "aria-label": "Hero jobs", "data-tip": "Up to three Kingdoms hero ids your Send ID holds" });
  const pts = [0, 1, 2, 3].map((i) => h("input", { type: "number", step: 1, value: "0", "aria-label": TRAITS[i], "data-tip": `Points to add to ${TRAITS[i]} (negative takes away; both cost points)` }));
  const body = live(async () => {
    if (!rhJoined() || !pick.id) return h("p.dim", "Pick a box or Sendling above.");
    const v = await view("SendlingViewFacet", "sendlingInfo", [pick.id]);
    const st = n(v.status);
    const t = await now();
    const redraw = () => G.refreshers.forEach((fn) => fn());
    const head = h("div.pl-sl-head", h("span.pl-sl-face", { "aria-hidden": "true" }, st === ADOPTED ? TINT_ICON[n(v.tint)] ?? "🧸" : "🎁"), h("div.stack", h("b.display", v.name), h("small.dim", `${STATUS[st]} · batch ${n(v.batch)} · id ${short("0x" + BigInt(v.id).toString(16))}${v.holderAccount ? "" : " · held outside your Send ID"}`)));
    if (st === SEALED) {
      return h("div.stack", head, h("div.pl-sl-next", verb("Open the box", "sendlingOpen(id): commits to this block. From the block after next, anyone settles it: that block's hash fixes the box's seed and its ten Sendlings. Relayed when signed in. Earns XP.", () => rhAct("SendlingFacet", "sendlingOpen", [pick.id], { label: "📦 Open the Toy Box" }), { icon: "📦", big: true, kind: "primary", fn: "SendlingFacet.sendlingOpen", done: "Opened! See who is inside", fx: "sparks", after: redraw })));
    }
    if (st === OPENING) {
      return h("div.stack", head, h("p", "Your box is open. Ten Sendlings are inside."), h("p.dim", { "data-more": "" }, `Committed at block ${int(v.commitBlock)}. Settling works from block ${int(v.settleFrom)} (the game's keeper does it at once). Past 256 blocks the commit re-arms, and then the box gives one Sendling only: the lowest-Shine of the ten its new seed shows. Letting a roll lapse never pays.`), h("div.pl-sl-next", verb("See my ten Sendlings", "sendlingSettle(id): anyone may, once the block after the commit is in. Its hash fixes the seed; past 256 blocks the commit re-arms at this block (never fails, never rolls from nothing), and a re-armed box settles to one forced choice.", () => rhAct("SendlingFacet", "sendlingSettle", [pick.id], { label: "🎲 Settle the Toy Box" }), { icon: "🎲", big: true, kind: "primary", fn: "SendlingFacet.sendlingSettle", done: "Settled", fx: "magic", after: redraw })));
    }
    if (st === OPENED) {
      const ch = await view("SendlingViewFacet", "sendlingChoices", [pick.id]);
      // a box whose opening lapsed (re-armed) gives one Sendling: the lowest-Shine of the ten (SendlingInfo.forced)
      const forced = n(v.forced ?? 255);
      const offered = ch.filter((c) => forced === 255 || n(c.choice) === forced);
      const mine = offered.find((c) => n(c.choice) === pick.choice) ?? offered[0];
      return h(
        "div.stack",
        head,
        forced === 255 ? h("p", "Ten Sendlings came out. Tap the one you like:") : h("p", { "data-tip": "sendlingInfo.forced: a re-armed opening allows this one choice (the lowest-Shine of the ten its new seed shows), so letting a roll lapse never pays" }, `Its opening lapsed and was re-armed, so the box gives one Sendling: #${forced + 1}, the lowest-Shine of the ten.`),
        h(
          "div.loot-grid.pl-sl-ten",
          offered.map((c) =>
            tile({ icon: TINT_ICON[n(c.tint)] ?? "🧸", title: `#${n(c.choice) + 1}`, sub: `✨ ${int(c.shine)}${BigInt(c.minFuel) ? ` · ⛽ ${fmtSend(c.minFuel, 0)}` : ""}`, rarity: rarityOf(n(c.shine)), tip: c.traits.map((x, i) => `${TRAITS[i]} ${n(x)}`).join(" · "), selected: c === mine, onclick: () => ((pick.choice = n(c.choice)), body.redraw()) }),
          ),
        ),
        BigInt(mine.minFuel) ? h("p", `It keeps ${fmtSend(mine.minFuel, 0)} of yours as its Fuel: you get it back if you ever send it off.`) : null,
        h(
          "div.pl-sl-next",
          BigInt(mine.minFuel)
            ? verb(`Adopt #${n(mine.choice) + 1}`, `sendlingAdopt(id, ${n(mine.choice)}): this one becomes your Sendling (level 1, 0 XP; its rarity is the 1–10 it rolled; Frenship from 0), staking ${fmtSend(mine.minFuel, 0)} from your wallet as its Fuel (the batch's unit × its Shine band; back in full at a Send-off). It moves SEND, so your wallet signs. Earns XP.`, () => sendAs("SendlingFacet", "sendlingAdopt", [pick.id, BigInt(mine.choice)], { label: "💛 Adopt a Sendling (staked)" }), { icon: "💛", big: true, kind: "primary", fn: "SendlingFacet.sendlingAdopt", xp: 25, done: "Adopted!", win: true, after: redraw })
            : verb(`Adopt #${n(mine.choice) + 1}`, `sendlingAdopt(id, ${n(mine.choice)}): this one becomes your Sendling (level 1, 0 XP; its rarity is the 1–10 it rolled; Frenship from 0); your active one if you have none. No stake from this batch. Relayed when signed in. Earns XP.`, () => rhAct("SendlingFacet", "sendlingAdopt", [pick.id, BigInt(mine.choice)], { label: "💛 Adopt a Sendling" }), { icon: "💛", big: true, kind: "primary", fn: "SendlingFacet.sendlingAdopt", xp: 25, done: "Adopted!", win: true, after: redraw }),
        ),
      );
    }
    // adopted
    const play = P.world?.modules?.sendlingPlay ? await view("SendlingPlayFacet", "sendlingPlayOf", [pick.id]).catch(() => null) : null;
    const traits = h("div.pl-sl-traits", TRAITS.map((name, i) => stat({ label: name, value: n(v.shown[i]), icon: TRAIT_ICON[i], tip: `base ${n(v.base[i])}, with its tint pack and skill points ${n(v.traits[i])}${v.active ? ", plus what you wear" : ""}` })));
    const vault = v.holder.toLowerCase() === (await view("SendlingViewFacet", "sendlingAccount", [acct()])).vault.toLowerCase();
    const treatsHeld = Object.fromEntries(await Promise.all(Object.keys(TREATS).map(async (k) => [k, await view("LedgerFacet", "balanceOf", [me(), treatId(k)])])));
    const ws = vault ? await view("RhAccountsViewFacet", "rhAccountWallets", [acct()]) : [];
    return h(
      "div.stack",
      head,
      rewards([
        { icon: "✨", text: `Shine ${int(v.shine)}${n(v.wardrobeShine) ? ` (wardrobe +${int(v.wardrobeShine)})` : ""}`, kind: "gold" },
        { icon: TINT_ICON[n(v.tint)] ?? "🎨", text: v.tintName },
        { icon: "⛽", text: `Fuel ${fmtSend(v.fuel, 0)}${BigInt(v.minFuel) ? ` (stake ${fmtSend(v.minFuel, 0)})` : ""}` },
        n(v.jobBonus) ? { icon: "🦸", text: `Jobs +${int(v.jobBonus)}% ride-along`, kind: "gold" } : null,
        v.active ? { icon: "▶", text: "You play as it", kind: "green" } : null,
        v.rented ? { icon: "🤝", text: `Rented to Send ID #${n(v.renter)}`, kind: "ice" } : null,
      ].filter(Boolean)),
      traits,
      meter({ label: "Frenship", value: n(v.friendship), max: Math.max(30, n(v.friendship)), kind: "hp", text: `${int(v.friendship)}${play ? (play.playedToday ? " · today's play counted ✓" : play.falling ? " · falling: play to stop it" : " · play today for a point") : ""}`, tip: FREN_TIP }),
      n(v.level) >= 99
        ? meter({ label: "Level 99 (the top)", value: 1, max: 1, kind: "xp", text: `${int(v.xp)} XP`, tip: "level = min(99, floor(sqrt(2·XP) / 10) + 1): 99 from 480,200 XP" })
        : meter({ label: `Level ${int(v.level)}`, value: n(v.xp) - n(v.levelXp), max: Math.max(1, n(v.nextLevelXp) - n(v.levelXp)), kind: "xp", text: `${int(v.xp)} / ${int(v.nextLevelXp)} XP (${int(v.xpToNext)} to go)`, tip: "level = min(99, floor(sqrt(2·XP) / 10) + 1)" }),
      h(
        "div.row.pl-sl-next",
        v.active ? h("button.btn.btn-primary.verb.verb-big", { type: "button", "data-tip": "Opens the Fitting Room, where it puts on what you own", onclick: () => ctx.go("wardrobe") }, h("span.verb-icon", { "aria-hidden": "true" }, "👕"), h("span.verb-label", "Dress my Sendling")) : null,
        v.active
          ? verb("Stop playing as it", "sendlingSetActive(0): your Send ID plays as no Sendling. Relayed when signed in.", () => rhAct("SendlingCareFacet", "sendlingSetActive", [0n], { label: "Stop playing as it" }), { icon: "⏹", kind: "ghost", fn: "SendlingCareFacet.sendlingSetActive", done: "Done", after: redraw })
          : verb("Play as this one", "sendlingSetActive(id): your Send ID plays as it (one it holds, or rents). sendlingActiveOf reads 0 again once you no longer hold or rent it. Relayed when signed in.", () => rhAct("SendlingCareFacet", "sendlingSetActive", [pick.id], { label: "▶ Play as this Sendling" }), { icon: "▶", kind: "primary", fn: "SendlingCareFacet.sendlingSetActive", done: "You play as it now", after: redraw }),
      ),
      h("div.row", h("label.field", "Name", nameIn), verb("Name it", `sendlingName(id, name): ${NAME_RULE}; unique in any case; not a name the owner or a moderator cleared while its block stands; a name a moderator cleared, once lifted, only for the Sendling it was cleared from (whoever holds it now), until the owner releases it; and never one a moderator wallet of your Send ID cleared, for any other Sendling. sendlingNameAvailableFor checks first, as the chain will. Renaming frees the old one. The holder only, not while rented out. Relayed when signed in. The first name earns XP.`, async () => {
        const name = nameIn.value.trim();
        if (!validSendlingName(name)) throw refuse(`“${name}” breaks the name rule: ${NAME_RULE}.`);
        const free = await nameFor(name, pick.id);
        if (!free.ok) throw refuse(free.why);
        return rhAct("SendlingCareFacet", "sendlingName", [pick.id, name], { label: "🏷️ Name the Sendling" });
      }, { icon: "🏷️", kind: "ghost", fn: ["SendlingCareFacet.sendlingName", "SendlingRulesViewFacet.sendlingNameAvailableFor"], done: "Named", after: redraw })),
      h(
        "div.stack",
        h("small.dim", `Skill points: ${int(v.skillPoints)} by level, ${int(v.spent)} spent. Respecs so far: ${int(v.respecs)}${n(v.respecs) ? ` (the next costs ${fmtSend(v.respecCost, 0)})` : " (the first is free)"}.`),
        h("div.row", pts.map((p, i) => h("label.field", TRAITS[i], p))),
        h(
          "div.row",
          verb("Spend points", "sendlingSpendPoints(id, [energy, grit, moxie, brains]): the cost is the sum of the sizes; it must fit the free points (floor(level / 3) less those spent). The holder only. Relayed when signed in.", () => rhAct("SendlingCareFacet", "sendlingSpendPoints", [pick.id, pts.map((p) => Math.trunc(Number(p.value) || 0))], { label: "🧮 Spend skill points" }), { icon: "🧮", kind: "ghost", fn: "SendlingCareFacet.sendlingSpendPoints", done: "Points spent", after: redraw }),
          verb("Respec", "sendlingRespec(id): every spent point back. The first is free (relayed); later ones cost the owner's fee in SEND, paid by your wallet to the treasury (your wallet signs).", () => (n(v.respecs) ? sendAs("SendlingCareFacet", "sendlingRespec", [pick.id], { label: "🔄 Respec (paid)" }) : rhAct("SendlingCareFacet", "sendlingRespec", [pick.id], { label: "🔄 Respec (free)" })), { icon: "🔄", kind: "ghost", fn: "SendlingCareFacet.sendlingRespec", done: "Respecced", after: redraw }),
        ),
      ),
      h(
        "div.row",
        h("label.field", "SEND", fuelIn),
        verb("Fuel it", "sendlingFuel(id, amount): your wallet's ledger SEND into the Sendling as Fuel. It stays booked to the Sendling through any sale or loan; only its holder takes it out. Your wallet signs. 1,000 SEND or more earns XP.", () => sendAs("SendlingFuelFacet", "sendlingFuel", [pick.id, sendIn(fuelIn)], { label: "⛽ Fuel the Sendling" }), { icon: "⛽", kind: "primary", fn: "SendlingFuelFacet.sendlingFuel", done: "Fuelled", fx: "coins", after: redraw }),
        verb("Take Fuel out", "sendlingUnfuel(id, amount): Fuel above its stake only, by the holder, never while it sits in another module's escrow or is rented out. To your wallet; open even while the module is paused.", () => sendAs("SendlingFuelFacet", "sendlingUnfuel", [pick.id, sendIn(fuelIn)], { label: "⛽ Take Fuel out" }), { icon: "🪙", kind: "ghost", fn: "SendlingFuelFacet.sendlingUnfuel", done: "Fuel taken out", fly: { icon: "🪙", to: "#hud-send" }, after: redraw }),
      ),
      h(
        "div.row",
        h("label.field", "Hero jobs", jobsIn),
        verb("Set jobs", "sendlingSetJobs(id, heroIds): up to three Kingdoms heroes your Send ID holds, none twice (empty clears). Nothing is locked. Setting jobs settles the ride-along XP so far and starts a new period. The best counting hero adds +2 % ride-along XP per level, at most +50 %. Each job's hero counts at the lower of its level when the period began and its level now, and counts nothing for the period if the Sendling's holder no longer holds it, or holds it in a wallet linked after the period began. So a level-up or a newly linked wallet pays from the next period: anyone's settle (sendlingSettleXp) ends a period and starts the next. Relayed when signed in.", () => {
          const ids = jobsIn.value.split(/[ ,]+/).filter(Boolean).map((x) => {
            if (!/^\d+$/.test(x)) throw refuse(`“${x}” is not a hero id.`);
            return BigInt(x);
          });
          return rhAct("SendlingJobsFacet", "sendlingSetJobs", [pick.id, ids], { label: "🦸 Give it jobs" });
        }, { icon: "🦸", kind: "ghost", fn: "SendlingJobsFacet.sendlingSetJobs", done: "Jobs set", after: redraw }),
        h("small.dim", `Jobs now: ${v.jobs.filter((j) => n(j)).map((j) => `#${n(j)}`).join(", ") || "none"}.`),
      ),
      h(
        "div.row",
        Object.entries(TREATS).map(([k, [icon, name, what]]) =>
          verb(`${icon} ${name}`, `sendlingFeedTreat(id, ${k}): burns one ${name} (${what}) from your wallet (relayed: your vault). By its player; at most 3 treats a day (${int(v.treatsToday)} today). Relayed when signed in.`, () => rhAct("SendlingJobsFacet", "sendlingFeedTreat", [pick.id, Number(k)], { label: `${icon} Feed a ${name}` }), { icon: "🍽️", kind: "ghost", fn: "SendlingJobsFacet.sendlingFeedTreat", done: "Yum!", fx: "hearts", after: redraw, sub: `you hold ${int(treatsHeld[k] ?? 0)}` }),
        ),
      ),
      vault
        ? verb("Move it to my wallet", "sendlingWithdraw(id, wallet): from your Send ID's vault to one of its own linked wallets (link one at the ID Office first). Relayed when signed in.", () => {
            if (!ws.length) throw refuse("Your Send ID has no linked wallet yet: link one at the ID Office first.");
            return rhAct("SendlingFacet", "sendlingWithdraw", [pick.id, ws.find((w) => w.toLowerCase() === me().toLowerCase()) ?? ws[0]], { label: "📤 Move it to my wallet" });
          }, { icon: "📤", kind: "ghost", fn: "SendlingFacet.sendlingWithdraw", done: "Moved to your wallet", after: redraw })
        : null,
      h(
        "details.pl-sl-sendoff",
        h("summary", "🌠 Send it off"),
        h("p.dim", "Burns this Sendling for good: what it wears and all its Fuel (the stake too) come back to your wallet, its XP goes to another Sendling your Send ID holds, its name and jobs are cleared, and you get one Sendy Spark (a workshop material)."),
        h("div.row", h("label.field", "Heir", heirIn), verb("Send off", "sendlingSendOff(id, toId): the holder only, not while rented out. Your wallet signs (Fuel moves). Earns XP.", () => sendAs("SendlingFuelFacet", "sendlingSendOff", [pick.id, numIn(heirIn, "The heir's id")], { label: "🌠 Send off" }), { icon: "🌠", kind: "danger", fn: "SendlingFuelFacet.sendlingSendOff", done: "Sent off: a Sendy Spark is yours", fx: "stars", after: () => { pick.id = 0n; redraw(); } })),
      ),
    );
  });
  return station({ icon: "💛", title: "The Sendling", desc: "Open, settle and adopt a box; then play as it (each day of play earns it Frenship), feed it, name it, give it hero jobs, level it and fuel it.", wide: true, children: [body] });
}

// --- ride-along XP -------------------------------------------------------------------------------------------------
function xpStation(ctx) {
  const body = live(async () => {
    if (!rhJoined()) return needJoin(ctx, "Ride-along XP");
    const id = BigInt(await view("SendlingViewFacet", "sendlingActiveOf", [acct()]));
    if (!id) return h("p.dim", "Play as a Sendling first (the Sendling station): your season XP rides along into the one you play as.");
    const r = await view("SendlingViewFacet", "sendlingRideAlongOf", [id]);
    return h(
      "div.stack",
      rewards([{ icon: "🏆", text: `${int(r.gained)} season XP since your snapshot (season ${int(r.season)})` }, { icon: "🦸", text: `job bonus +${int(r.bonus)}%` }, { icon: "⚡", text: `${int(r.xp)} XP to settle`, kind: n(r.xp) ? "gold" : "" }]),
      h("div.pl-sl-next", verb(`Settle ${int(r.xp)} XP`, "sendlingSettleXp(id): anyone may. Your season XP gained since the snapshot × the ride-along rate (a fifth by default) × (100 + the job bonus) %, whole seasons in between counted (8 a settle), then a new snapshot. Pats, treats, a change of active Sendling and a Send-off settle it too. Relayed when signed in.", () => rhAct("SendlingCareFacet", "sendlingSettleXp", [id], { label: "⚡ Settle ride-along XP" }), { icon: "⚡", kind: n(r.xp) ? "gold" : "ghost", fn: "SendlingCareFacet.sendlingSettleXp", done: "XP settled", fx: "stars", after: () => body.redraw() })),
    );
  });
  return station({ icon: "⚡", title: "Ride-along XP", desc: "The Sendling you play as gains a share of everything you earn in Sendy Universe (Season Hall's season XP, which only grows).", children: [body] });
}

// --- the play streak -------------------------------------------------------------------------------------------
function streakStation() {
  const body = live(async () => {
    if (!RH.account) return h("p.dim", "A play streak is a Send ID's.");
    const a = await view("SendlingViewFacet", "sendlingAccount", [acct()]);
    const days = n(a.streakDays);
    return h("div.stack", meter({ label: "Days in a row of play", value: days % 7 || (days ? 7 : 0), max: 7, kind: "gold", text: `${days} day${days === 1 ? "" : "s"}`, tip: "sendlingAccount(account).streakDays: every 7th day in a row earns a Prize Ticket" }), h("small.dim", `Prize Tickets the streak has earned: ${int(a.tickets)}. Tickets are only ever earned, never sold.`));
  });
  return station({ icon: "🎟️", title: "The play streak", desc: "Play and earn XP with your Sendling on 7 UTC days in a row: a Prize Ticket for the Prize Draw.", children: [body] });
}

// --- XP drops -----------------------------------------------------------------------------------------------------
function dropStation() {
  const dropIn = h("input", { type: "number", min: 1, value: "1", "aria-label": "Drop", "data-tip": "The drop's number" });
  const xpIn = h("input", { type: "number", min: 1, value: "100", "aria-label": "XP", "data-tip": "The XP your leaf carries" });
  const proofIn = h("textarea", { rows: 2, placeholder: '["0x…", "0x…"]', "aria-label": "Proof", "data-tip": "The proof the drop's list gives you, as a JSON array of 0x hashes" });
  const show = h("div");
  const proof = () => {
    try {
      const p = JSON.parse(proofIn.value || "[]");
      if (Array.isArray(p) && p.every((x) => /^0x[0-9a-fA-F]{64}$/.test(x))) return p;
    } catch {}
    throw refuse("The proof is a JSON array of 0x hashes.");
  };
  return station({
    icon: "🪂",
    title: "XP drops",
    desc: "The owner drops XP to Sendlings by merkle list: each Sendling claims once per drop, before its deadline. Anyone may send a claim: the XP always goes to the Sendling the leaf names.",
    children: [h("div.row", h("label.field", "Drop", dropIn), h("label.field", "XP", xpIn)), h("label.field", "Proof", proofIn), show],
    actions: [
      verb("Read the drop", "sendlingXpDrop(drop), sendlingXpDropClaimed(drop, id) and sendlingXpDropLeaf(account, id, xp): its root, caps and deadline, whether your picked Sendling claimed, and your leaf. Free reads.", async () => {
        const d = await view("SendlingRulesViewFacet", "sendlingXpDrop", [numIn(dropIn, "The drop")]);
        const claimed = pick.id ? await view("SendlingRulesViewFacet", "sendlingXpDropClaimed", [numIn(dropIn, "The drop"), pick.id]) : false;
        const leaf = pick.id ? await view("SendlingRulesViewFacet", "sendlingXpDropLeaf", [acct(), pick.id, numIn(xpIn, "XP")]) : "—";
        clear(show, h("p.dim", `Drop ${n(d.id)}: ${d.open ? "open" : "closed"}, ${int(d.paid)} / ${int(d.budget)} XP paid in ${int(d.claims)} claims, at most ${int(d.perClaimMax)} a leaf. ${claimed ? "Your Sendling claimed it." : ""} Your leaf: ${short(leaf)}`));
        return d;
      }, { icon: "🔎", kind: "ghost", fn: ["SendlingRulesViewFacet.sendlingXpDrop", "SendlingRulesViewFacet.sendlingXpDropClaimed", "SendlingRulesViewFacet.sendlingXpDropLeaf"], done: "Read" }),
      verb("Claim", "sendlingClaimXpDrop(drop, account, id, xp, proof): once per Sendling per drop, within the leaf cap and the drop's budget.", () => {
        if (!pick.id) throw refuse("Pick a Sendling first.");
        return sendAs("SendlingCareFacet", "sendlingClaimXpDrop", [numIn(dropIn, "The drop"), acct(), pick.id, numIn(xpIn, "XP"), proof()], { label: "🪂 Claim an XP drop" });
      }, { icon: "🪂", kind: "primary", fn: "SendlingCareFacet.sendlingClaimXpDrop", done: "XP dropped in", fx: "stars" }),
    ],
  });
}

// --- the rules ---------------------------------------------------------------------------------------------------
function rulesStation() {
  const xpIn = h("input", { type: "number", min: 0, value: "4050", "aria-label": "XP", "data-tip": "Any XP" });
  const out = h("div");
  const body = live(async () => {
    const [packs, c, treats] = await Promise.all([view("SendlingRulesViewFacet", "sendlingTintPacks"), view("SendlingRulesViewFacet", "sendlingConfig"), view("SendlingRulesViewFacet", "sendlingTreats")]);
    return h(
      "div.stack",
      h("div.pl-sl-tints", packs.map((p) => h("span.chip", { "data-tip": `${p.name}: ${TRAITS[n(p.trait)]} ${n(p.delta) > 0 ? "+1" : "−1"}` }, `${TINT_ICON[n(p.tint)]} ${p.name} ${TRAITS[n(p.trait)]} ${n(p.delta) > 0 ? "+1" : "−1"}`))),
      h("div.pl-sl-tints", treats.map((t) => h("span.chip", { "data-tip": `sendlingTreats(): ${t.name}, ${int(t.supply)} in Sendy Universe` }, `${TREATS[n(t.kind)]?.[0] ?? "🍪"} ${t.name}: ${n(t.xp) ? `+${int(t.xp)} XP` : `+${int(t.friendship)} Frenship`}`))),
      h("small.dim", `${int(c.minted)} boxes made · ${int(c.batches)} batches (the starter is batch ${int(c.starterBatch)}) · respec fee ${fmtSend(c.respecFee, 0)} · ride-along ${(n(c.rideAlongBps) / 100).toLocaleString("en-US")}% of season XP · Fuel held ${fmtSend(c.fuelTotal, 0)} (escrow ${fmtSend(c.escrowSend, 0)}) · treats ≤ ${int(c.treatsPerDay)} a Sendling a day.`),
    );
  });
  return station({
    icon: "📜",
    title: "The rules",
    desc: "Six traits 0–99 and a tint pack (±1 to one trait). A Sendling starts at a level rolled 1–10 in its box, which sets its base Shine (300 + 30 a level); the Shine Score is that plus what it wears. A batch's stake: its unit × 10 (base Shine under 450), 25 (450–525), 100 (526–580) or 1,000 (581 up). The trait rarity below (n + 1 from 50 up, 100 − n below) is the old Shine of six traits.",
    children: [body, h("div.row", h("label.field", "XP", xpIn)), out],
    actions: [
      verb("Level for this XP", "sendlingLevelForXp(xp) and sendlingXpForLevel(level + 1): min(99, floor(sqrt(2·XP) / 10) + 1), and where the next level starts. Free reads.", async () => {
        const lvl = await view("SendlingRulesViewFacet", "sendlingLevelForXp", [numIn(xpIn, "XP")]);
        const next = await view("SendlingRulesViewFacet", "sendlingXpForLevel", [BigInt(lvl) + 1n]);
        clear(out, h("p", `Level ${int(lvl)}; level ${int(BigInt(lvl) + 1n)} starts at ${int(next)} XP. Skill points: ${int(Number(lvl) / 3 | 0)}.`));
        return lvl;
      }, { icon: "📈", kind: "ghost", fn: ["SendlingRulesViewFacet.sendlingLevelForXp", "SendlingRulesViewFacet.sendlingXpForLevel"], done: "Read" }),
      verb("Rarity of 0, 25, 49, 50, 75, 99", "sendlingRarityOf(traits): the Shine of six traits. Free read.", async () => {
        const r = await view("SendlingRulesViewFacet", "sendlingRarityOf", [[0n, 25n, 49n, 50n, 75n, 99n]]);
        clear(out, h("p", `Shine ${int(r)} (100 + 75 + 51 + 51 + 76 + 100).`));
        return r;
      }, { icon: "✨", kind: "ghost", fn: "SendlingRulesViewFacet.sendlingRarityOf", done: "Read" }),
      verb("Every batch", "sendlingBatches() and sendlingBatch(1): caps, prices, tint packs, rules. Free reads.", async () => {
        const list = await view("SendlingRulesViewFacet", "sendlingBatches");
        const starter = await view("SendlingRulesViewFacet", "sendlingBatch", [1n]);
        clear(out, h("div.stack", list.map((b) => h("small", `Batch ${n(b.id)}${b.starter ? " (starter)" : ""}: ${int(b.sold)} sold or granted of ${int(b.maxSize)}, ${int(b.claimed)} claimed free, ${BigInt(b.price) ? fmtSend(b.price, 0) : "not for sale"}${b.open ? ", on sale" : ""}, roll ${RULES[n(b.rule)]}, stake unit ${fmtSend(b.stakeUnit, 0)}`)), h("small.dim", `Batch 1 is the starter: ${starter.starter ? "yes" : "no"}.`)));
        return list;
      }, { icon: "📦", kind: "ghost", fn: ["SendlingRulesViewFacet.sendlingBatches", "SendlingRulesViewFacet.sendlingBatch"], done: "Read" }),
    ],
  });
}

// --- stats (module sendlingStats, contracts/sendlings/SENDLINGSTATS.md) ------------------------------------------------
const SKILL_ICON = ["⚔️", "🛡️", "✨", "❤️", "⛏️", "🌱", "🎣", "🔨", "⚖️", "🔮", "🗼", "🌉", "🕯️"];
function statsStation() {
  const typeIn = h("input", { type: "number", min: 1, value: "1", "aria-label": "Wardrobe type", "data-tip": "A wardrobe type id (1, 2, …)" });
  const skillIn = h("input", { type: "number", min: 0, max: 12, value: "0", "aria-label": "Skill", "data-tip": "0 Attack … 12 Spirit" });
  const out = h("div");
  const has = () => Boolean(P.world?.modules?.sendlingStats);
  const body = live(async () => {
    if (!has()) return h("p.dim", "This world has no stats module yet (sendlingStats).");
    const [rules, mig] = await Promise.all([view("SendlingStatsViewFacet", "sendlingStatsRules"), view("SendlingStatsViewFacet", "sendlingStatsMigration")]);
    const names = [...rules.names];
    const id = pick.id || null; // a box or a sent-off id reads nothing (sendlingStatsOf refuses it)
    const s = id ? await view("SendlingStatsViewFacet", "sendlingStatsOf", [id]).catch(() => null) : null;
    return h(
      "div.stack",
      s
        ? h(
            "div.stack",
            rewards([
              { icon: "📈", text: `Lv ${int(s.level)} (rarity ★${int(s.baseLevel)})`, kind: "gold" },
              { icon: "🌟", text: `Base Shine ${int(s.baseShine)} · Shine ${int(s.shine)}` },
              { icon: "💛", text: `${int(s.pats)} Frenship${s.falling ? " · falling" : ""}`, kind: s.falling ? "red" : "green" },
            ]),
            h("div.pl-sl-traits", names.map((name, i) => stat({ label: name, value: n(s.skills[i]), icon: SKILL_ICON[i], tip: `${name}: ${n(rules.baseSkill)}, plus ${n(s.boosts[i])} from what it wears` }))),
          )
        : h("p.dim", "Pick a Sendling (Your Sendlings) to see its skills."),
      h("small.dim", `Every Sendling's skills start at ${int(rules.baseSkill)}; a worn piece adds ${[...rules.tierBoost].map(n).join(", ")} to its one skill by tier (common to cosmic). Base Shine ${int(rules.shineFloor)} + ${int(rules.shinePerLevel)} a rarity point (1–${int(rules.startLevels)}); every Sendling starts at level 1 with 0 XP. Frenship: a point a day of play; it holds ${int(n(rules.patGrace) / 86400)} days, then falls a point a day. The move: ${mig.migrated ? `${int(mig.moved)} Sendlings moved, ${int(mig.raised)} raised to their rolled start` : "not run"}; ${int(mig.typesSet)} wardrobe types have their skill set.`),
    );
  });
  return station({
    icon: "📊",
    title: "Stats",
    desc: "The Sendlands' thirteen skills, the same for every Sendling; every wearable raises one, more the rarer it is. A rarity rolled 1–10 sets its base Shine; every Sendling starts at level 1 with 0 XP. Frenship: a point a day of play, a week's grace, then down a point a day.",
    children: [body, h("div.row", h("label.field", "Type", typeIn), h("label.field", "Skill", skillIn)), out],
    actions: [
      verb("Its skills", "sendlingSkillsOf(id): its thirteen skills and what its wearables add. Free read.", async () => {
        if (!pick.id) throw refuse("Pick a Sendling first.");
        const [sk, up] = await view("SendlingStatsViewFacet", "sendlingSkillsOf", [pick.id]);
        clear(out, h("small", [...sk].map((v, i) => `${SKILL_ICON[i]} ${n(v)}${n(up[i]) ? ` (+${n(up[i])})` : ""}`).join(" · ")));
        return sk;
      }, { icon: "📊", kind: "ghost", fn: ["SendlingStatsViewFacet.sendlingSkillsOf", "SendlingStatsViewFacet.sendlingStatsOf", "SendlingStatsViewFacet.sendlingStatsRules", "SendlingStatsViewFacet.sendlingStatsMigration"], done: "Read" }),
      verb("The box's rarity rolls", "sendlingStatsChoicesOf(id): the rarity (1–10) each of an opened box's ten choices rolled, and its base Shine. Free read.", async () => {
        if (!pick.id) throw refuse("Pick an opened box first.");
        const [lv, sh] = await view("SendlingStatsViewFacet", "sendlingStatsChoicesOf", [pick.id]);
        clear(out, h("small", [...lv].map((l, i) => `#${i + 1} Lv ${n(l)} (✨ ${int(sh[i])})`).join(" · ")));
        return lv;
      }, { icon: "🎲", kind: "ghost", fn: "SendlingStatsViewFacet.sendlingStatsChoicesOf", done: "Read" }),
      verb("A type's skill", "wardrobeTypeSkillOf(type) and wardrobeTypeSkillsOf(1, 500): the skill a wardrobe type raises and by how much. Free reads.", async () => {
        const [skill, boost, set] = await view("SendlingStatsViewFacet", "wardrobeTypeSkillOf", [numIn(typeIn, "Type")]);
        const [all] = await view("SendlingStatsViewFacet", "wardrobeTypeSkillsOf", [1n, 500n]);
        clear(out, h("small", `Type ${typeIn.value}: ${SKILL_ICON[n(skill)]} +${n(boost)}${set ? "" : " (its slot's default: not set yet)"} · ${int(all.length)} types in all`));
        return skill;
      }, { icon: "👕", kind: "ghost", fn: ["SendlingStatsViewFacet.wardrobeTypeSkillOf", "SendlingStatsViewFacet.wardrobeTypeSkillsOf"], done: "Read" }),
      verb("Set a type's skill", "sendlingStatsSetTypeSkills([type], [skill]): the owner names the skill a wardrobe type raises, once, for good. Anyone may try; the chain refuses all but the owner.", () => sendAs("SendlingStatsAdminFacet", "sendlingStatsSetTypeSkills", [[numIn(typeIn, "Type")], [Number(numIn(skillIn, "Skill"))]], { label: "👕 Set a wardrobe type's skill" }), { icon: "👑", kind: "ghost", fn: "SendlingStatsAdminFacet.sendlingStatsSetTypeSkills", done: "Set" }),
    ],
  });
}

// --- look anything up -----------------------------------------------------------------------------------------------
// --- elements (module sendlingElements, contracts/sendlings/ELEMENTS.md) ---------------------------------------------
const ELEMENT_ICON = ["🔥", "💧", "🪨", "🌬️", "⚡", "❄️"];
function elementsStation() {
  const tierIn = h("input", { type: "number", min: 1, max: 9, value: "1", "aria-label": "Tier", "data-tip": "A tier, 1 to 9 (level 10 × tier)" });
  const branchIn = h("input", { type: "number", min: 0, max: 1, value: "0", "aria-label": "Branch", "data-tip": "0: the element's first skill, 1: its second" });
  const out = h("div");
  const has = () => Boolean(P.world?.modules?.sendlingElements);
  const body = live(async () => {
    if (!has()) return h("p.dim", "This world has no elements module yet (sendlingElements).");
    const rules = await view("SendlingElementsFacet", "sendlingElementRules");
    const id = pick.id || null;
    const v = id ? await view("SendlingElementsFacet", "sendlingElementOf", [id]).catch(() => null) : null;
    const skill = (k) => `${SKILL_ICON[n(k)]}`;
    return h(
      "div.stack",
      v
        ? h(
            "div.stack",
            rewards([
              { icon: ELEMENT_ICON[n(v.element)], text: `${v.name}: gear tier ${int(v.tier)} of 9`, kind: "gold" },
              { icon: "🌳", text: `${[...v.picked].filter(Boolean).length} picked · ${int(v.toPick)} to pick`, kind: n(v.toPick) ? "green" : undefined },
              { icon: "⏭", text: n(v.nextTierAt) ? `next tier at Lv ${int(v.nextTierAt)}` : "every tier reached" },
            ]),
            h("small", [...v.picked].map((p, i) => `T${i + 1} ${p ? (n(v.branch[i]) ? skill(v.second) : skill(v.first)) : i < n(v.tier) ? "·" : "🔒"}`).join("  ")),
            h("small.dim", `Its gear adds: ${[...v.boosts].map((b, i) => (n(b) ? `${SKILL_ICON[i]} +${n(b)}` : "")).filter(Boolean).join(" ") || "nothing yet (the plain base set)"}`),
          )
        : h("p.dim", "Pick a Sendling (Your Sendlings) to see its element."),
      h("small.dim", `Six elements: ${[...rules.names].map((nm, e) => `${ELEMENT_ICON[e]} ${nm} (${skill(rules.first[e])}/${skill(rules.second[e])})`).join(", ")}. A tier every ${int(rules.levelsPerTier)} levels, ${int(rules.tiers)} in all; a picked tier adds 1 to every skill and its number to its branch's. ${int(rules.picks)} picks made so far.`),
    );
  });
  return station({
    icon: "🌀",
    title: "Elements",
    desc: "Every Sendling's element, from its Toy Box. Its element gear does nothing at first; every 10 levels its holder picks one of two branches of its skill tree, for good: a new look and a special power.",
    children: [body, h("div.row", h("label.field", "Tier", tierIn), h("label.field", "Branch", branchIn)), out],
    actions: [
      verb("Pick a branch", "sendlingElementPick(id, tier, branch): takes that branch of that tier of your Sendling's skill tree, for good (its level must be 10 × the tier). Relayed when signed in.", async () => {
        if (!pick.id) throw refuse("Pick a Sendling first.");
        return rhAct("SendlingElementsFacet", "sendlingElementPick", [pick.id, numIn(tierIn, "Tier"), numIn(branchIn, "Branch")], { label: "✨ Pick a skill-tree branch" });
      }, { icon: "🌳", kind: "primary", fn: "SendlingElementsFacet.sendlingElementPick", done: "Picked", fx: "magic" }),
      verb("The box's elements", "sendlingElementChoicesOf(id): the element each of an opened box's ten choices has. Free read.", async () => {
        if (!pick.id) throw refuse("Pick an opened box first.");
        const els = await view("SendlingElementsFacet", "sendlingElementChoicesOf", [pick.id]);
        clear(out, h("small", [...els].map((e, i) => `#${i + 1} ${ELEMENT_ICON[n(e)]}`).join(" · ")));
        return els;
      }, { icon: "🎲", kind: "ghost", fn: ["SendlingElementsFacet.sendlingElementChoicesOf", "SendlingElementsFacet.sendlingElementOf", "SendlingElementsFacet.sendlingElementRules"], done: "Read" }),
      // the element sets (module sendlingElementSets): a piece for every slot, one set a Sendling, worn only if put on
      verb("Its element set", "sendlingElementSetOf(id), sendlingElementSetsGiven([id]) and sendlingElementSetsInfo(): its element's eleven wardrobe types, whether its holder got them, and how many sets are out. Free reads.", async () => {
        if (!P.world?.modules?.sendlingElementSets) throw refuse("This world has no element sets yet (sendlingElementSets).");
        if (!pick.id) throw refuse("Pick a Sendling first.");
        const v = await view("SendlingElementSetsFacet", "sendlingElementSetOf", [pick.id]);
        const [given] = await view("SendlingElementSetsFacet", "sendlingElementSetsGiven", [[pick.id]]);
        const info = await view("SendlingElementSetsFacet", "sendlingElementSetsInfo");
        clear(out, h("small", `${ELEMENT_ICON[n(v.element)]} types ${[...v.types].map(n).join(", ")}: ${given ? "its holder has the set" : v.ready ? "not given yet" : "its types aren't set yet"} · ${int(info.givenCount ?? info[2])} sets given in all`));
        return v;
      }, { icon: "👕", kind: "ghost", fn: ["SendlingElementSetsFacet.sendlingElementSetOf", "SendlingElementSetsFacet.sendlingElementSetsGiven", "SendlingElementSetsFacet.sendlingElementSetsInfo"], done: "Read" }),
      verb("Give its set", "sendlingElementSetGive(id): its holder gets one copy of each of its element's eleven pieces, once. The game server's (as a Sendling is adopted) or the owner's; anyone may try, the chain refuses everyone else.", async () => {
        if (!pick.id) throw refuse("Pick a Sendling first.");
        return sendAs("SendlingElementSetsFacet", "sendlingElementSetGive", [pick.id], { label: "👕 Give a Sendling its element set" });
      }, { icon: "🎁", kind: "ghost", fn: "SendlingElementSetsFacet.sendlingElementSetGive", done: "Given" }),
      verb("Set an element's types (owner)", "sendlingElementSetsAdminSetTypes(element, types): the eleven catalog pieces of the element in the Tier box (0 Fire … 5 Ice), types 390 + 11 × element + slot. Once an element; the owner only.", async () => {
        const e = Number(numIn(tierIn, "Element"));
        if (e > 5) throw refuse("An element is 0 to 5.");
        return sendAs("SendlingElementSetsFacet", "sendlingElementSetsAdminSetTypes", [e, Array.from({ length: 11 }, (_, k) => 390 + e * 11 + k)], { label: "Set an element set's types" });
      }, { icon: "👑", kind: "ghost", fn: "SendlingElementSetsFacet.sendlingElementSetsAdminSetTypes", done: "Set" }),
    ],
  });
}

function lookupStation() {
  const idIn = h("input", { type: "text", placeholder: "a Sendling's ledger id, or a name", "aria-label": "Sendling", "data-tip": "A ledger id (decimal or 0x), or a Sendling's name" });
  const out = h("div");
  const idOf = async () => {
    const s = idIn.value.trim() || (pick.id ? pick.id.toString() : "");
    if (/^(0x[0-9a-fA-F]+|\d+)$/.test(s)) return BigInt(s);
    const id = await view("SendlingRulesViewFacet", "sendlingIdOfName", [s]);
    if (!BigInt(id)) throw refuse(`No Sendling is called “${s}”.`);
    return BigInt(id);
  };
  return station({
    icon: "🔍",
    title: "Anyone's Sendling",
    desc: "The cross-module views every other Sendlings module reads: who plays it, its traits and Shine with what its player wears, Frenship, level, Fuel.",
    children: [h("label.field", "Sendling", idIn), out],
    actions: [
      verb("Read it", "sendlingAdoptedOf, sendlingPlayerOf, sendlingTraitsOf, sendlingShineOf, sendlingFriendshipOf, sendlingLevelOf, sendlingFuelOf, sendlingFuelEarnedOf (what modules credited: prizes, never top-ups), sendlingSkillPointsOf and sendlingJobsOf. Free reads.", async () => {
        const id = await idOf();
        if (!(await view("SendlingViewFacet", "sendlingAdoptedOf", [id]))) throw refuse("That's a Toy Box (or no Sendling at all): adopt it first.");
        const [player, traits, shine, fr, [xp, lvl], fuel, earned, [total, spent, free]] = await Promise.all([
          view("SendlingViewFacet", "sendlingPlayerOf", [id]),
          view("SendlingViewFacet", "sendlingTraitsOf", [id]),
          view("SendlingViewFacet", "sendlingShineOf", [id]),
          view("SendlingViewFacet", "sendlingFriendshipOf", [id]),
          view("SendlingViewFacet", "sendlingLevelOf", [id]),
          view("SendlingViewFacet", "sendlingFuelOf", [id]),
          view("SendlingViewFacet", "sendlingFuelEarnedOf", [id]),
          view("SendlingViewFacet", "sendlingSkillPointsOf", [id]),
        ]);
        const [heroIds, counting, bonus] = await view("SendlingViewFacet", "sendlingJobsOf", [id]);
        const jobsText = heroIds.map((x, i) => (n(x) ? `hero #${n(x)}${counting[i] ? "" : " (not counting)"}` : null)).filter(Boolean).join(", ") || "no jobs";
        clear(out, h("div.stack", h("small", `Played by Send ID #${n(player)} · Shine ${int(shine)} · Frenship ${int(fr)} · level ${int(lvl)} (${int(xp)} XP) · skill points ${int(total)} (${int(spent)} spent, ${int(free)} free)`), h("small", traits.map((t, i) => `${TRAITS[i]} ${n(t)}`).join(" · ")), h("small", `Fuel ${fmtSend(fuel, 0)} (${fmtSend(earned, 0)} earned from modules all time) · ${jobsText} (+${int(bonus)}%)`)));
        return id;
      }, { icon: "🔍", kind: "ghost", fn: ["SendlingViewFacet.sendlingPlayerOf", "SendlingViewFacet.sendlingTraitsOf", "SendlingViewFacet.sendlingShineOf", "SendlingViewFacet.sendlingFriendshipOf", "SendlingViewFacet.sendlingLevelOf", "SendlingViewFacet.sendlingFuelOf", "SendlingViewFacet.sendlingFuelEarnedOf", "SendlingViewFacet.sendlingSkillPointsOf", "SendlingViewFacet.sendlingJobsOf", "SendlingViewFacet.sendlingAdoptedOf"], done: "Read" }),
      verb("What goes with it", "sendlingStageOf, sendlingTravelHashOf and, for an adopted Sendling, sendlingKeptShineOf: its stage, the one hash of what travels with it (its stage, its own pieces and Season items, and its pocket; a borrowed copy never travels) beside its Fuel (anyone can add Fuel, so it is never in the hash: a pinned NFT loan offer asks a Fuel floor instead, and the lender commits to the hash it was shown), and the Shine of what goes with it to a new holder. Free reads.", async () => {
        const id = await idOf();
        // a box or a sent-off id has no kept Shine (sendlingKeptShineOf refuses it): read that only for a Sendling (#46)
        const [stage, [readable, hash, fuel]] = await Promise.all([view("SendlingViewFacet", "sendlingStageOf", [id]), view("SendlingViewFacet", "sendlingTravelHashOf", [id])]);
        const kept = n(stage) === ADOPTED ? await view("SendlingViewFacet", "sendlingKeptShineOf", [id]) : null;
        const goes = await travelsWith(id).catch(() => null);
        clear(out, h("div.stack", h("small", `${STATUS[n(stage)] ?? `Stage ${n(stage)}`}${kept === null ? "" : ` · Shine of what goes with it ${int(kept)}`} · travel hash ${readable ? String(hash).slice(0, 18) + "…" : "unreadable"}${readable && n(stage) === ADOPTED ? ` · Fuel ${fmtSend(fuel ?? 0n, 0)} (not in the hash)` : ""}`), goes));
        return id;
      }, { icon: "🧳", kind: "ghost", fn: ["SendlingViewFacet.sendlingStageOf", "SendlingViewFacet.sendlingKeptShineOf", "SendlingViewFacet.sendlingTravelHashOf"], done: "Read" }),
      verb("Whose Sendling is active?", "sendlingActiveOf(account) for your Send ID; for the name typed, sendlingNameAvailable(name) (free for anyone: not taken, blocked or held) and sendlingNameAvailableFor(name, your Send ID, the Sendling you picked), which answers as sendlingName will. Free reads.", async () => {
        const name = idIn.value.trim();
        const [active, free, mine] = await Promise.all([view("SendlingViewFacet", "sendlingActiveOf", [acct()]), view("SendlingRulesViewFacet", "sendlingNameAvailable", [name]), nameFor(name, pick.id)]);
        const whose = pick.id ? `Sendling #${serialOf(pick.id)}` : "a Sendling of yours";
        clear(out, h("small", `Your active Sendling: ${BigInt(active) ? BigInt(active).toString() : "none"}. “${name}” is ${free ? "free for anyone" : "not free for anyone"}; ${mine.ok ? `your Send ID may give it to ${whose}` : `for ${whose}: ${mine.why}`}`));
        return active;
      }, { icon: "▶", kind: "ghost", fn: ["SendlingViewFacet.sendlingActiveOf", "SendlingRulesViewFacet.sendlingNameAvailable", "SendlingRulesViewFacet.sendlingNameAvailableFor"], done: "Read" }),
    ],
  });
}

// --- the hooks -----------------------------------------------------------------------------------------------------
function hookStation() {
  const id = () => pick.id || 1n;
  const o = (fn) => ({ icon: "🔗", kind: "danger", fn, expectRevert: true, revertText: "Only the diamond itself may", done: "Refused, as it should be" });
  return station({
    icon: "🔗",
    title: "The hooks",
    desc: "The workshop and the rally grant XP, the rental module sets a renter and splits Fuel, the rally credits prizes as Fuel. Only the diamond itself may call these (another module's self-call); the relay never can. Try them: the chain refuses.",
    actions: [
      verb("Grant myself XP", "sendlingGrantXp(id, 100, reason): diamond only, never relayable; at most 1,000 XP a call and 5,000 a Sendling a day. Watch the refusal.", () => sendAs("SendlingFuelFacet", "sendlingGrantXp", [id(), 100n, "0x" + "0".repeat(64)], { label: "🔗 sendlingGrantXp from outside" }), o("SendlingFuelFacet.sendlingGrantXp")),
      verb("Rent it to myself", "sendlingSetRenter(id, account, until): diamond only, never relayable; while a rental runs the renter is the player. Watch the refusal.", () => sendAs("SendlingFuelFacet", "sendlingSetRenter", [id(), acct() || 1n, BigInt(Math.floor(Date.now() / 1000) + 86400)], { label: "🔗 sendlingSetRenter from outside" }), o("SendlingFuelFacet.sendlingSetRenter")),
      verb("Credit Fuel", "sendlingFuelCredit(id, amount): diamond only, never relayable; only after its module moved the SEND in, so Fuel is always backed. Watch the refusal.", () => sendAs("SendlingFuelFacet", "sendlingFuelCredit", [id(), 1n], { label: "🔗 sendlingFuelCredit from outside" }), o("SendlingFuelFacet.sendlingFuelCredit")),
      verb("Pay its Fuel to me", "sendlingFuelPay(id, to, amount): diamond only, never relayable; never above the Sendling's Fuel. Watch the refusal.", () => sendAs("SendlingFuelFacet", "sendlingFuelPay", [id(), me(), 1n], { label: "🔗 sendlingFuelPay from outside" }), o("SendlingFuelFacet.sendlingFuelPay")),
      verb("Credit a past prize", "sendlingFuelCreditEarned(id, amount, earnedAt): diamond only, never relayable; the Rally's claims say when a prize was earned (its season's end), so a rental that began after it never shares it. Watch the refusal.", () => sendAs("SendlingFuelFacet", "sendlingFuelCreditEarned", [id(), 1n, 0n], { label: "🔗 sendlingFuelCreditEarned from outside" }), o("SendlingFuelFacet.sendlingFuelCreditEarned")),
    ],
  });
}

// --- 👑 owner's desk -----------------------------------------------------------------------------------------------
function batchDesk() {
  const batchIn = h("input", { type: "number", min: 1, value: "2", "aria-label": "Batch", "data-tip": "The batch to change or make the starter" });
  const sizeIn = h("input", { type: "number", min: 0, value: "10000", "aria-label": "Cap", "data-tip": "Boxes it may sell or grant (≤ 1,000,000)" });
  const priceIn = h("input", { type: "text", value: "50000", "aria-label": "Price (SEND)", "data-tip": "SEND a box; 0 = not for sale (≤ 100,000,000)" });
  const tintsIn = h("input", { type: "text", value: "8191", "aria-label": "Tint packs", "data-tip": "A 13-bit mask of the packs it may roll (8191 = all)" });
  const ruleIn = h("select", { "aria-label": "Rule", "data-tip": "How a byte becomes a trait" }, h("option", { value: "0" }, "even"), h("option", { value: "1" }, "tilted toward 50–99"));
  const openIn = h("input", { type: "checkbox", checked: true, "aria-label": "On sale" });
  const blockIn = h("input", { type: "text", maxlength: 64, placeholder: "a cleared name", "aria-label": "Cleared name", "data-tip": "A name the owner or a moderator cleared: look up whose block it is, lift it, or (the owner) release its hold" });
  // the name tools' answers, in full (U26: a floating line can't hold a sentence at phone width; the float says one word)
  const blockOut = h("div.pl-sl-name-out", { role: "status", "aria-live": "polite" });
  const stakeIn = h("input", { type: "text", value: "5000", "aria-label": "Stake unit (SEND)", "data-tip": "A Sendling of it keeps this × 10, 25, 100 or 1,000 by its Shine (≤ 100,000; the starter batch's stays 0)" });
  const args = () => [Number(numIn(sizeIn, "The cap")), parseUnits(String(priceIn.value || "0").trim(), 18), Number(numIn(tintsIn, "The tint mask")), Number(ruleIn.value), openIn.checked, parseUnits(String(stakeIn.value || "0").trim(), 18)];
  return station({
    icon: "📦",
    title: "Batches",
    desc: "A batch's roll rule, tint packs and stake unit are fixed once it has made a box; its cap, price and sale switch change any time. The starter batch never takes a stake.",
    tags: [ownerTag],
    children: [h("div.row", h("label.field", "Batch", batchIn), h("label.field", "Cap", sizeIn), h("label.field", "Price (SEND)", priceIn)), h("div.row", h("label.field", "Tint packs", tintsIn), h("label.field", "Rule", ruleIn), h("label.field", "On sale", openIn), h("label.field", "Stake unit (SEND)", stakeIn)), h("div.row", h("label.field", "Cleared name", blockIn)), blockOut],
    actions: [
      verb("New batch", "sendlingBatchCreate(maxSize, price, tints, rule, open, stakeUnit): owner only, bounded.", () => sendAs("SendlingAdminFacet", "sendlingBatchCreate", args(), { label: "📦 New batch" }), { icon: "📦", kind: "gold", fn: "SendlingAdminFacet.sendlingBatchCreate", done: "Batch made" }),
      verb("Change batch", "sendlingBatchSet(batch, maxSize, price, tints, rule, open, stakeUnit): owner only; the roll and the stake unit are fixed once it made a box.", () => sendAs("SendlingAdminFacet", "sendlingBatchSet", [numIn(batchIn, "The batch"), ...args()], { label: "📦 Change a batch" }), { icon: "✏️", kind: "ghost", fn: "SendlingAdminFacet.sendlingBatchSet", done: "Batch changed" }),
      verb("Make it the starter", "sendlingSetStarterBatch(batch): new free boxes come from it (a batch with no stake unit); a Send ID that claimed keeps its one claim.", () => sendAs("SendlingAdminFacet", "sendlingSetStarterBatch", [numIn(batchIn, "The batch")], { label: "🎁 Set the starter batch" }), { icon: "🎁", kind: "ghost", fn: "SendlingAdminFacet.sendlingSetStarterBatch", done: "Starter batch set" }),
      verb("Clear a name", "sendlingAdminClearName(id): the owner or a moderator, from their own wallet; a Sendling (its serial in the Batch field) whose name imitates a badge, a handle or someone reads \"Sendling #<serial>\" again, and the name stays blocked (nobody may take it, the holder included) until lifted. The owner's block only the owner lifts, and the name is then free for anyone but a Send ID whose moderator wallet once cleared it. A moderator's block the owner or any moderator lifts, and the name then goes back to the Sendling it was cleared from: only that Sendling may take it again (whoever holds it), until the owner releases it. A Send ID whose moderator wallet cleared a name never takes it for any other Sendling.", () => (clear(blockOut), sendAs("SendlingAdminFacet", "sendlingAdminClearName", [sendlingIdOf(numIn(batchIn, "The Sendling's number"))], { label: "🧹 Clear a Sendling's name" })), { icon: "🧹", kind: "ghost", fn: "SendlingAdminFacet.sendlingAdminClearName", done: "Name cleared and blocked" }),
      verb("Is a name blocked?", "sendlingNameBlockedBy(key) and sendlingNameHeldFor(key): whether the name typed below (its key: the name with A–Z lowered, hashed) was cleared and stays blocked, whose block it is (the owner's, which only the owner lifts, or a moderator's), and the Sendling a moderator cleared it from, which alone gets it back. Free reads.", async () => {
        const name = String(blockIn.value).trim();
        if (!name) throw refuse("Type the name to look up.");
        const key = nameKeyOf(name);
        const [[blocked, byOwner], held] = await Promise.all([view("SendlingRulesViewFacet", "sendlingNameBlockedBy", [key]), view("SendlingRulesViewFacet", "sendlingNameHeldFor", [key])]);
        const [word, says] = nameBlockAnswer(blocked, byOwner, held);
        clear(blockOut, h("p", `“${name}”: ${says}`));
        return word;
      }, { icon: "🔎", kind: "ghost", fn: ["SendlingRulesViewFacet.sendlingNameBlockedBy", "SendlingRulesViewFacet.sendlingNameHeldFor"], done: "Read", float: (s) => s, floatKind: "info" }),
      verb("Lift a name block", "sendlingAdminLiftName(key): from their own wallet, the owner lifts any block and a moderator only a moderator's (the chain refuses a moderator the owner's block: SendlingOwnersBlock). The owner's own block, lifted, frees the name typed below for anyone but a Send ID whose moderator wallet once cleared it. A moderator's, lifted, gives it back to the Sendling it was cleared from: only that Sendling may take it again (whoever holds it), until it does, is sent off or the owner releases it. A Send ID whose moderator wallet cleared the name never takes it for any other Sendling. The key is the name with A–Z lowered, hashed, exactly as the chain keys it.", async () => {
        const name = String(blockIn.value).trim();
        if (!name) throw refuse("Type the cleared name whose block to lift.");
        clear(blockOut); // an earlier answer is stale once a block moves
        const [blocked, byOwner] = await view("SendlingRulesViewFacet", "sendlingNameBlockedBy", [nameKeyOf(name)]);
        if (!blocked) throw refuse(`“${name}” is not blocked: there is no block to lift.`);
        if (byOwner && !isOwner()) throw refuse(`The owner blocked “${name}”: only the owner lifts that block (the chain refuses a moderator: SendlingOwnersBlock).`);
        return sendAs("SendlingAdminFacet", "sendlingAdminLiftName", [nameKeyOf(name)], { label: "🔓 Lift a name block" });
      }, { icon: "🔓", kind: "ghost", fn: ["SendlingAdminFacet.sendlingAdminLiftName", "SendlingRulesViewFacet.sendlingNameBlockedBy"], done: "Block lifted" }),
      verb("Release a held name", "sendlingAdminReleaseName(key): the owner only, from the owner's wallet (a moderator can't). A moderator's clear keeps the name typed below for the Sendling it was cleared from (sendlingNameHeldFor); the release ends that hold, so once no block stands anyone may take the name, except a Send ID whose moderator wallet cleared it, which never takes it. A block stays until lifted. The key is the name with A–Z lowered, hashed, exactly as the chain keys it.", async () => {
        const name = String(blockIn.value).trim();
        if (!name) throw refuse("Type the held name to release.");
        clear(blockOut);
        const key = nameKeyOf(name);
        const held = await view("SendlingRulesViewFacet", "sendlingNameHeldFor", [key]);
        if (!BigInt(held)) throw refuse(`“${name}” is held for no Sendling: there is no hold to release.`);
        if (!isOwner()) throw refuse(`Only the owner releases a held name: “${name}” stays held for Sendling #${serialOf(held)} (the chain refuses anyone else: NotContractOwner).`);
        const r = await sendAs("SendlingAdminFacet", "sendlingAdminReleaseName", [key], { label: "🗝️ Release a held name" });
        clear(blockOut, h("p", `“${name}”: released from Sendling #${serialOf(held)}. Once no block stands anyone may take it, except a Send ID whose moderator wallet cleared it.`));
        return r;
      }, { icon: "🗝️", kind: "ghost", fn: ["SendlingAdminFacet.sendlingAdminReleaseName", "SendlingRulesViewFacet.sendlingNameHeldFor"], done: "Hold released" }),
    ],
  });
}
function grantDesk() {
  const batchIn = h("input", { type: "number", min: 1, value: "2", "aria-label": "Batch" });
  const acctIn = h("input", { type: "number", min: 1, value: "1", "aria-label": "Send ID", "data-tip": "The Send ID the boxes go to" });
  const nIn = h("input", { type: "number", min: 1, max: 50, value: "1", "aria-label": "Boxes" });
  return station({
    icon: "🎀",
    title: "Grant boxes",
    desc: "Up to 50 boxes of a batch to a Send ID, inside the batch's cap: its first linked wallet, or its vault.",
    tags: [ownerTag],
    children: [h("div.row", h("label.field", "Batch", batchIn), h("label.field", "Send ID", acctIn), h("label.field", "Boxes", nIn))],
    actions: [verb("Grant", "sendlingGrantBoxes(batch, account, n): owner only, within the batch's cap.", () => sendAs("SendlingAdminFacet", "sendlingGrantBoxes", [numIn(batchIn, "The batch"), numIn(acctIn, "The Send ID"), numIn(nIn, "Boxes")], { label: "🎀 Grant Toy Boxes" }), { icon: "🎀", kind: "gold", fn: "SendlingAdminFacet.sendlingGrantBoxes", done: "Granted" })],
  });
}
function configDesk() {
  const feeIn = h("input", { type: "text", value: "50000", "aria-label": "Respec fee (SEND)", "data-tip": "≤ 10,000,000 SEND" });
  const capIn = h("input", { type: "number", min: 0, max: 10000, value: "2000", "aria-label": "Ride-along (bps)", "data-tip": "The share of its rider's season XP a Sendling gains, in basis points (≤ 10,000)" });
  return station({
    icon: "⚙️",
    title: "Fees and rates",
    desc: "The respec fee (every respec after a Sendling's first) and the ride-along rate.",
    tags: [ownerTag],
    children: [h("div.row", h("label.field", "Respec fee (SEND)", feeIn), h("label.field", "Ride-along (bps)", capIn))],
    actions: [verb("Set", "sendlingSetConfig(respecFee, rideAlongBps): owner only, bounded.", () => sendAs("SendlingAdminFacet", "sendlingSetConfig", [parseUnits(String(feeIn.value || "0").trim(), 18), Number(numIn(capIn, "The rate"))], { label: "⚙️ Set fees and rates" }), { icon: "⚙️", kind: "gold", fn: "SendlingAdminFacet.sendlingSetConfig", done: "Set" })],
  });
}
function treatDesk() {
  const kindIn = h("select", { "aria-label": "Treat" }, Object.entries(TREATS).map(([k, [icon, name]]) => h("option", { value: k }, `${icon} ${name}`)));
  const toIn = h("input", { type: "text", placeholder: "0x… who gets them (empty: you)", "aria-label": "To" });
  const nIn = h("input", { type: "number", min: 1, value: "10", "aria-label": "How many" });
  return station({
    icon: "🍪",
    title: "Treats",
    desc: "Treats are only ever minted here: for players, or for the owner's prize draws. At most 1,000 a day of every kind together.",
    tags: [ownerTag],
    children: [h("div.row", h("label.field", "Treat", kindIn), h("label.field", "To", toIn), h("label.field", "How many", nIn))],
    actions: [verb("Mint treats", "sendlingMintTreats(kind, to, amount): owner only, at most 1,000 a UTC day.", () => {
      const to = toIn.value.trim() || me();
      if (!/^0x[0-9a-fA-F]{40}$/.test(to)) throw refuse("That isn't an address.");
      return sendAs("SendlingAdminFacet", "sendlingMintTreats", [Number(kindIn.value), to, numIn(nIn, "How many")], { label: "🍪 Mint treats" });
    }, { icon: "🍪", kind: "gold", fn: "SendlingAdminFacet.sendlingMintTreats", done: "Minted" })],
  });
}
function dropDesk() {
  const rootIn = h("input", { type: "text", placeholder: "0x… the merkle root", "aria-label": "Root" });
  const perIn = h("input", { type: "number", min: 1, value: "500", "aria-label": "Per leaf", "data-tip": "≤ 10,000 XP a leaf" });
  const budgetIn = h("input", { type: "number", min: 1, value: "100000", "aria-label": "Budget", "data-tip": "≤ 10,000,000 XP in all" });
  const daysIn = h("input", { type: "number", min: 1, max: 365, value: "30", "aria-label": "Days", "data-tip": "Open this many days (≤ 365)" });
  const dropIn = h("input", { type: "number", min: 1, value: "1", "aria-label": "Drop" });
  return station({
    icon: "🪂",
    title: "XP drops",
    desc: "A root over leaves (Send ID, Sendling, XP); each Sendling claims once; bounded per leaf and in all; never overwritten.",
    tags: [ownerTag],
    children: [h("label.field", "Root", rootIn), h("div.row", h("label.field", "Per leaf", perIn), h("label.field", "Budget", budgetIn), h("label.field", "Days", daysIn)), h("label.field", "Drop to close", dropIn)],
    actions: [
      verb("New drop", "sendlingXpDropCreate(root, perClaimMax, budget, deadline): owner only, bounded.", async () => {
        if (!/^0x[0-9a-fA-F]{64}$/.test(rootIn.value.trim())) throw refuse("The root is 0x and 64 hex characters.");
        const dl = BigInt((await now()) + Number(numIn(daysIn, "Days")) * 86400);
        return sendAs("SendlingAdminFacet", "sendlingXpDropCreate", [rootIn.value.trim(), Number(numIn(perIn, "Per leaf")), numIn(budgetIn, "The budget"), dl], { label: "🪂 New XP drop" });
      }, { icon: "🪂", kind: "gold", fn: "SendlingAdminFacet.sendlingXpDropCreate", done: "Drop made" }),
      verb("Close a drop", "sendlingXpDropClose(drop): owner only; no more claims.", () => sendAs("SendlingAdminFacet", "sendlingXpDropClose", [numIn(dropIn, "The drop")], { label: "🪂 Close an XP drop" }), { icon: "⏹", kind: "ghost", fn: "SendlingAdminFacet.sendlingXpDropClose", done: "Closed" }),
    ],
  });
}
