// The Toy Workshop (Sendlings): recycle wardrobe copies into materials, build copies from them over time, rush a
// build, and crack Capsule Eggs (contracts/sendlings/WORKSHOP.md).
//   The recycling bin   a wardrobe copy you hold goes into the workshop's stock: Toy Pellets, its Blueprint, a
//                       Spring Core and Capsule Egg progress come back
//   The workbench       what a build of a type takes, what you hold of it, and how long it will take you
//   The build queue     your builds: a countdown each, claim when ready (relayed when signed in), rush with SEND
//   Capsule Eggs        crack an egg (commit), then settle it from the next block's hash (anyone may)
//   Tinkering           your Send ID's skill: level, the time discount, the egg progress of each tier
//   The workshop ledger the tables, the stock and the books, any type or crack by id
//   👑 Owner's desk     the types, the cut, the egg yields and tables, build times, rush rate, stray items
// Recycling, building, rushing and cracking take your wallet's own items or SEND, so your wallet signs them.
import { C, NET, iface, makeId, onTx, rpc } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { h } from "../../ui.js";
import { eventOf, fmtSend, integer, isOwner, live, refuse } from "../../screens/kit.js";
import { burst, floatText, reveal } from "../../engine/juice.js";
import { countdown, grid, meter, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, rhAct, rhJoined } from "../../sendrh/rh.js";
import { ownerDesk, pct } from "./staking.js";
import { fmtN as int } from "../../engine/fmt.js";
export { int };
import { num as n } from "../../helpers.js";
export { n };

// --- the Sendlings ids (contracts/sendlings/libraries/LibSendlingIds.sol) ------------------------------------
const KIND_ITEM = 4;
const KIND_DROP = 6;
export const TIERS = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
export const TIER_ICON = ["⚪", "🟢", "🔵", "🟣", "🟡", "🌌"];
export const SLOTS = ["head", "eyes", "face", "body", "hand", "left hand", "pet", "vehicle wrap"];
export const wardrobeId = (typeId) => makeId(KIND_ITEM, (1n << 200n) | BigInt(typeId));
export const workshopId = (material) => makeId(KIND_ITEM, (2n << 200n) | BigInt(material));
export const PELLETS = workshopId(1);
export const SPARK = workshopId(2);
export const eggId = (tier) => workshopId(0x200 | Number(tier));
/** A Spring Core (LibSendlingIds.coreId: CORE_BASE | slot << 4 | tier) and a Blueprint (BLUEPRINT_BASE | type). */
export const coreId = (slot, tier) => workshopId(0x100 | (Number(slot) << 4) | Number(tier));
export const blueprintId = (typeId) => workshopId(0x10000 | Number(typeId));
/** The slots with a Spring Core of their own (the left hand shares the hand's: LibWorkshop.coreSlot). */
export const CORE_SLOTS = [0, 1, 2, 3, 4, 6, 7];
export const sendlingId = (serial) => makeId(KIND_DROP, (7_777_777n << 64n) | BigInt(serial));
export const serialOf = (id) => BigInt(id) & ((1n << 64n) - 1n);
export const dur = (s) => {
  const v = n(s);
  if (v >= 86_400) return `${(v / 86_400).toLocaleString("en-US", { maximumFractionDigits: 1 })} days`;
  if (v >= 3_600) return `${(v / 3_600).toLocaleString("en-US", { maximumFractionDigits: 1 })} h`;
  return `${Math.ceil(v / 60)} min`;
};
/** The player's Send ID, or a refusal that says how to get one. */
export function account() {
  if (!rhJoined()) throw refuse("Join with a Send ID first (at the Send ID Office): the Sendlings' buildings work by Send ID.");
  return BigInt(RH.account);
}
const bal = (id, who = me()) => view("LedgerFacet", "balanceOf", [who, BigInt(id)]);
/** A wardrobe copy's name as the ledger has it, or "Item #type". */
async function itemName(typeId) {
  const name = await view("LedgerFacet", "name", [wardrobeId(typeId)]).catch(() => "");
  return name || `Item #${typeId}`;
}

const st = { type: 1n, tier: 0, crack: 0n, cracks: new Set() };

export default {
  hostWho: "sendy",
  host: "The Toy Workshop! Old toys go in the bin, new ones come off the bench. Mind the springs.",
  intro: [
    { who: "sendy", text: "Recycle a wardrobe copy and it joins the workshop's stock. You get Toy Pellets, its Blueprint, a Spring Core and a little progress toward a Capsule Egg." },
    { who: "sendy", text: "Build from Pellets, a Core and a Blueprint (and a Sendy Spark for pets and the top two tiers). It takes time; Tinkering makes it quicker, SEND makes it now." },
    { act: "point", text: "A Capsule Egg cracks in two steps: crack it, then settle it a block later from a hash nobody knew. Sold out? It pays its tier's recycle Pellets." },
  ],

  async ready() {
    if (!rhJoined()) return null;
    const builds = await view("WorkshopViewFacet", "workshopBuildsOf", [BigInt(RH.account)]).catch(() => []);
    const done = builds.filter((b) => b.ready).length;
    return done ? { count: done, text: `${done} build${done === 1 ? "" : "s"} ready at the Toy Workshop: claim ${done === 1 ? "it" : "them"}` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    root.append(grid(bin(), bench(), queue(), eggs(), tinkering(), ledgerStation()), ownerDesk(typesDesk(), tablesDesk(), strayDesk()));
  },
};

// --- the recycling bin ------------------------------------------------------------------------------------------
function typeField() {
  const f = integer("Item number", String(st.type), "A wardrobe item type id (the catalog's ids, 1 to 302)");
  f.input.addEventListener("change", () => (st.type = BigInt(Math.max(1, Number(f.input.value || 1)))));
  return f;
}

function bin() {
  const type = typeField();
  const count = integer("How many", "1", "Copies to recycle (1 to 25)");
  const body = live(async () => {
    const [t, cfg] = await Promise.all([view("WorkshopViewFacet", "workshopType", [st.type]), view("WorkshopViewFacet", "workshopConfig")]);
    if (!t.set) return h("p.dim", `Type #${st.type} isn't on the workshop's list.`);
    const held = await bal(wardrobeId(st.type));
    return h(
      "div.stack",
      h("p", `${TIER_ICON[n(t.tier)]} ${await itemName(st.type)}: ${TIERS[n(t.tier)]} ${SLOTS[n(t.slot)]}. You hold ${int(held)}; the workshop's stock has ${int(t.stock)}.`),
      h(
        "div.row",
        stat({ label: "Material you get", value: int(cfg.pelletYield[n(t.tier)]), icon: "🧶", tip: `workshopConfig: the tier's build cost (${int(cfg.pelletCost[n(t.tier)])}) minus the owner's cut (${pct(cfg.cutBps)})` }),
        stat({ label: "Egg progress", value: pct(cfg.eggBps[n(t.tier)]), icon: "🥚", tip: "workshopConfig.eggBps: every copy recycled earns it, whoever recycles it and wherever it came from; every 100 % hatches one Capsule Egg of the tier. It is always worth less than the Pellets the cut keeps, so recycling and rebuilding a copy never pays in eggs. None is earned while the lowest prize tier of the tier's eggs is sold out (until a restock): an egg then could only roll down to a cheaper tier (or pay Pellets) on that roll, and a lapse of it would wait" }),
      ),
    );
  });
  return station({
    icon: "♻️",
    title: "The recycling bin",
    desc: "In goes a wardrobe copy you hold; it becomes the workshop's stock. Out come Toy Pellets, its Blueprint, a Spring Core for its slot and tier, and Capsule Egg progress.",
    glow: true,
    children: [h("div.row", type.el, count.el), body],
    actions: [
      verb("Recycle", "workshopRecycle(type, amount): your wallet's copies go into the workshop's stock; Pellets, Blueprints, Spring Cores (and any egg the progress completes) come back, with Tinkering XP", async () => {
        account();
        const amount = count.read();
        if (amount < 1n || amount > 25n) throw refuse("Recycle 1 to 25 copies at a time.");
        if ((await bal(wardrobeId(st.type))) < amount) throw refuse("You don't hold that many copies of this type.");
        return sendAs("WorkshopFacet", "workshopRecycle", [st.type, amount], { label: `Recycle ${amount} × type ${st.type}` });
      }, {
        icon: "♻️",
        big: true,
        kind: "primary",
        fn: "WorkshopFacet.workshopRecycle",
        xp: 15,
        sound: "craft",
        done: "Recycled",
        after: (r, b) => {
          const e = eventOf(r, "WorkshopRecycled");
          burst(b, { kind: "sparks", count: 18 });
          if (e) floatText(b, `+${int(e.pellets)} Pellets${n(e.eggs) ? ` · +${int(e.eggs)} egg` : ""}`, { kind: "gain", big: true });
        },
      }),
    ],
  });
}

// --- the workbench ----------------------------------------------------------------------------------------------
function bench() {
  const type = typeField();
  const body = live(async () => {
    const t = await view("WorkshopViewFacet", "workshopType", [st.type]);
    if (!t.set) return h("p.dim", `Type #${st.type} isn't on the workshop's list.`);
    const ids = await view("WorkshopViewFacet", "workshopIdsOf", [st.type]);
    const [p, core, bp, spark] = await Promise.all([bal(ids.pellets), bal(ids.core), bal(ids.blueprint), bal(ids.spark)]);
    const secs = rhJoined() ? await view("WorkshopViewFacet", "workshopBuildTimeOf", [BigInt(RH.account), st.type]) : 0n;
    const line = (icon, label, have, need) => meter({ label, value: Math.min(n(have), n(need)), max: Math.max(1, n(need)), kind: n(have) >= n(need) ? "green" : "red", icon, text: `${int(have)} / ${int(need)}` });
    return h(
      "div.stack",
      h("p", `${TIER_ICON[n(t.tier)]} ${await itemName(st.type)}${secs ? `: ${dur(secs)} on your bench` : ""}.`),
      line("🧶", "Toy Pellets", p, t.pellets),
      line("🌀", "Spring Core", core, 1n),
      line("📜", "Blueprint", bp, 1n),
      t.spark ? line("✨", "Sendy Spark", spark, 1n) : null,
    );
  });
  return station({
    icon: "🛠️",
    title: "The workbench",
    desc: "A build takes the tier's Toy Pellets, the slot's Spring Core and the type's Blueprint (and a Sendy Spark for a pet or a legendary or cosmic item). It waits in the queue for the tier's time, less your Tinkering discount.",
    children: [type.el, body],
    actions: [
      verb("Build", "workshopBuild(type): your Pellets, Core and Blueprint (and Spark) go into the workshop; the build is ready after the tier's time less your Tinkering discount (at most 8 in the queue)", async () => {
        account();
        return sendAs("WorkshopFacet", "workshopBuild", [st.type], { label: `Build type ${st.type}` });
      }, {
        icon: "🔨",
        kind: "primary",
        fn: "WorkshopFacet.workshopBuild",
        xp: 20,
        sound: "craft",
        done: "On the bench",
        after: (r, b) => {
          const e = eventOf(r, "WorkshopBuildQueued");
          if (e) floatText(b, `Build #${e.buildId} queued`, { kind: "info" });
        },
      }),
    ],
  });
}

// --- the build queue --------------------------------------------------------------------------------------------
function queue() {
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Join with a Send ID to queue builds.");
    const builds = await view("WorkshopViewFacet", "workshopBuildsOf", [BigInt(RH.account)]);
    if (!builds.length) return h("p.dim", "Nothing on the bench. Build something at the workbench.");
    const rows = [];
    for (const b of builds) {
      const quote = await view("WorkshopViewFacet", "workshopRushQuote", [b.id]);
      rows.push(
        h(
          "div.card.flat",
          h("b", `#${b.id} ${TIER_ICON[n(b.tier)]} ${await itemName(b.typeId)}`),
          b.ready ? h("p", "Ready: claim it.") : countdown(n(b.readyAt), { prefix: "Ready in", ready: "Ready!", tip: "The build's time, less your Tinkering discount and any rush" }),
          h(
            "div.row",
            verb("Claim", "workshopClaim(build): a copy from the workshop's stock, or minted by the wardrobe within the type's cap; if neither can be had, every material comes back (relayed by the game server when you're signed in)", async () => {
              account();
              return rhAct("WorkshopFacet", "workshopClaim", [b.id], { label: `Claim build #${b.id}` });
            }, {
              icon: "📦",
              kind: b.ready ? "gold" : "ghost",
              fn: "WorkshopFacet.workshopClaim",
              xp: 25,
              sound: "cashout",
              done: "Claimed",
              after: async (r) => {
                const got = eventOf(r, "WorkshopBuildDelivered");
                if (got) await reveal({ title: await itemName(got.typeId), subtitle: got.fromStock ? "From the workshop's stock" : "Freshly made within its cap", icon: "🎁", rarity: TIERS[n(b.tier)] });
                else floatText(document.body, "Nothing to deliver: every material is back", { kind: "info" });
              },
            }),
            b.ready ? null : verb(`Rush (${fmtSend(quote.cost, 0)})`, `workshopRush(build, maxSend): ${fmtSend(quote.rate, 3)} a second skipped, to the treasury; pays at most what is shown`, async () => {
              account();
              const q = await view("WorkshopViewFacet", "workshopRushQuote", [b.id]);
              if (!q.cost) throw refuse("Nothing left to rush.");
              return sendAs("WorkshopFacet", "workshopRush", [b.id, q.cost], { label: `Rush build #${b.id}` });
            }, { icon: "⏩", kind: "ghost", fn: "WorkshopFacet.workshopRush", xp: 5, sound: "time", done: "Rushed" }),
          ),
        ),
      );
    }
    return h("div.stack", rows);
  });
  return station({ icon: "⏳", title: "The build queue", desc: "Your builds, each with its countdown. Claim when it's ready, or rush it with SEND.", children: [body] });
}

// --- Capsule Eggs ------------------------------------------------------------------------------------------------
/** What a returned crack's `returnReason` says (LibWorkshop RETURN_*: only a wardrobe that can't mint gives an egg back). */
const RETURNED_WHY = { 2: "the wardrobe couldn't mint it" };

/**
 * U27: what the holder's own Settle of crack `c` would meet. Only a lapsed crack can be refused (its seed block gone,
 * or re-armed and its pick finding no stock): only the game's operator (its keeper) or the owner re-arms a waiting
 * crack (WorkshopCrackWaiting). So a dry run of the settle from the player's wallet asks the chain itself: the name of
 * the error it answers, or null when it would go through, isn't lapsed, or the read never ran.
 */
async function settleRefusal(c) {
  if (n(c.state) !== 1 || !(c.rearmDue || (c.lapsed && c.settleable))) return null;
  try {
    await view("WorkshopEggFacet", "workshopCrackSettle", [c.id]);
    return null;
  } catch (e) {
    return e?.revert === false ? null : e?.decoded?.name ?? null;
  }
}

/**
 * U27: how a pending crack's Settle shows, from `refusal` (settleRefusal's answer). A crack waiting on the keeper gets
 * a status chip and a ghost button (a press would only be refused); otherwise gold while a settle is due.
 */
export function crackSettleLook(c, refusal) {
  if (refusal === "WorkshopCrackWaiting")
    return {
      kind: "ghost",
      chip: n(c.rearms) && c.rearmDue ? "⏳ its fresh block lapsed too: the game's keeper re-arms it again" : "⏳ waiting for a restock: the game's keeper re-arms it",
    };
  if (refusal) return { kind: "ghost", chip: null };
  return { kind: c.settleable || c.rearmDue ? "gold" : "ghost", chip: null };
}

async function myCracks() {
  if (!rhJoined()) return [];
  const [, , , count] = await view("WorkshopViewFacet", "workshopTotals");
  const out = [];
  for (let id = n(count); id > 0 && id > n(count) - 30; id--) {
    const c = await view("WorkshopViewFacet", "workshopCrackOf", [BigInt(id)]);
    if (BigInt(c.account) === BigInt(RH.account) || st.cracks.has(String(id))) out.push(c);
  }
  return out;
}

function eggs() {
  const tier = integer("Egg tier", "0", "0 common .. 5 cosmic");
  const restockIn = integer("Prize type to restock", "1", "A wardrobe type id: a sold-out egg prize whose supply the owner raised");
  const body = live(async () => {
    const held = await Promise.all(TIERS.map((_, t) => bal(eggId(t))));
    const cracks = await myCracks();
    const looks = await Promise.all(cracks.map(async (c) => crackSettleLook(c, await settleRefusal(c))));
    return h(
      "div.stack",
      h("div.row", held.map((v, t) => stat({ label: TIERS[t], value: int(v), icon: TIER_ICON[t], tip: `Capsule Eggs (${TIERS[t]}) you hold` }))),
      cracks.length
        ? h(
            "div.stack",
            cracks.map((c, i) =>
              h(
                "div.row",
                h("span", `Crack #${c.id} (${TIERS[n(c.eggTier)]} egg): ${["", "waiting", "hatched", `came back (${RETURNED_WHY[n(c.returnReason)] ?? "the wardrobe couldn't mint it"})`, `paid ${int(c.pellets)} Pellets (nothing at or below its rolled tier could be minted)`][n(c.state)] ?? ""}${n(c.state) === 1 && n(c.rearms) ? ` · re-armed after waiting for a restock: it hatches its row's lowest tier, the item from the next block's hash` : c.lapsed && n(c.state) === 2 ? " · its block lapsed: it hatched its row's lowest tier" : n(c.state) === 1 && (c.rearmDue || c.lapsed) ? " · its block lapsed: it hatches its row's lowest tier, or waits while that tier has no stock (then the game's keeper re-arms it from a fresh block)" : ""}`),
                looks[i]?.chip ? h("span.chip", { style: { whiteSpace: "normal", maxWidth: "100%" }, "data-tip": "Only the game's keeper (its operator) or the owner re-arms a waiting crack, from a block nobody who gains from the pick chooses. It retries every 10 minutes." }, looks[i].chip) : null,
                n(c.state) === 1
                  ? verb("Settle", "workshopCrackSettle(crack): anyone may, from the block after next (the game's keeper does it at once). A roll whose tier and every tier below are sold out pays that tier's recycle Pellets (never the egg back); a tier sold out only by a stale mark (a raised cap) is restocked first and the same roll picks in it, before ever rolling down. Past 256 blocks the hash is gone: it then hatches its row's lowest tier (never a re-roll, never a dearer tier, never the egg back), or waits, still cracked, while that tier has no stock; once it has, the game's keeper (or the owner) restocks it and re-arms the crack, and the next block's hash picks the item. Your own settle never re-arms a waiting crack", async () => sendAs("WorkshopEggFacet", "workshopCrackSettle", [c.id], { label: `Settle crack #${c.id}` }), {
                      icon: "🎲",
                      kind: looks[i]?.kind ?? (c.settleable || c.rearmDue ? "gold" : "ghost"),
                      fn: "WorkshopEggFacet.workshopCrackSettle",
                      xp: 10,
                      done: "Settled",
                      after: async (r) => {
                        const won = eventOf(r, "WorkshopCrackWon");
                        if (won) await reveal({ title: await itemName(won.typeId), subtitle: `Hatched from a ${TIERS[n(won.eggTier)]} Capsule Egg`, icon: "🐣", rarity: TIERS[n(won.prizeTier)] });
                      },
                    })
                  : null,
              ),
            ),
          )
        : h("p.dim", "No cracks of yours lately."),
    );
  });
  return station({
    icon: "🥚",
    title: "Capsule Eggs",
    desc: "Crack an egg now; a block later anyone settles it from that block's hash (the game's keeper does it at once). The tier table rolls the prize tier (sold-out tiers roll down), a separate hash picks the item, and the wardrobe mints it within its cap. If nothing at or below the rolled tier can be minted, the egg pays that tier's recycle Pellets; it comes back only when the wardrobe can't mint. A crack left past 256 blocks never comes back: it hatches its row's lowest tier (never a second roll, never a dearer tier), or waits, still cracked, until that tier has stock and the game's keeper re-arms it. A sold-out prize hatches again once its supply is raised: for eggs cracked after someone restocks it, and for a crack whose tier has nothing else in stock for it (the settle restocks it and the same roll picks it, before ever rolling down).",
    children: [tier.el, restockIn.el, body],
    actions: [
      verb("Crack an egg", "workshopCrack(tier): one Capsule Egg of the tier from your wallet goes in; it settles from the next block's hash", async () => {
        account();
        const t = Number(tier.read());
        if (t > 5) throw refuse("Egg tiers run 0 (common) to 5 (cosmic).");
        if (!(await bal(eggId(t)))) throw refuse(`You hold no ${TIERS[t]} Capsule Egg.`);
        return sendAs("WorkshopEggFacet", "workshopCrack", [BigInt(t)], { label: `Crack a ${TIERS[t]} egg` });
      }, {
        icon: "🥚",
        kind: "primary",
        fn: "WorkshopEggFacet.workshopCrack",
        xp: 15,
        done: "Cracked",
        after: (r) => {
          const e = eventOf(r, "WorkshopCrackCommitted");
          if (e) st.cracks.add(String(e.crackId));
        },
      }),
      verb("Restock a prize", "workshopRestock(type): a sold-out egg prize the wardrobe can mint again (the owner raised its supply) may hatch again, for eggs cracked from now on (an egg already cracked keeps the pool it was cracked with, unless its tier has nothing else in stock for it: then its settle restocks the prize itself and the same roll picks it). Anyone may; it moves nothing.", async () => {
        const t = await view("WorkshopViewFacet", "workshopType", [restockIn.read()]);
        if (!t.set || !t.eggPrize) throw refuse("That type isn't a Capsule Egg prize.");
        if (!t.soldOut) throw refuse("That prize isn't sold out.");
        return sendAs("WorkshopEggFacet", "workshopRestock", [restockIn.read()], { label: `Restock prize type #${restockIn.read()}` });
      }, { icon: "♻️", kind: "ghost", fn: "WorkshopEggFacet.workshopRestock", xp: 3, done: "It hatches again" }),
    ],
  });
}

// --- Tinkering ---------------------------------------------------------------------------------------------------
function tinkering() {
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Tinkering belongs to a Send ID.");
    const tv = await view("WorkshopViewFacet", "workshopTinkerOf", [BigInt(RH.account)]);
    return h(
      "div.stack",
      h("div.row", stat({ label: "Level", value: int(tv.level), icon: "🔧", tip: "workshopTinkerOf: 30 levels" }), stat({ label: "Build time", value: `${(n(tv.timeMul1000) / 10).toFixed(1)}%`, icon: "⏱️", tip: "Of the tier's base time" })),
      meter({ label: "Tinkering XP", value: n(tv.xp), max: Math.max(1, n(tv.nextLevelXp)), kind: "xp", text: n(tv.nextLevelXp) ? `${int(tv.xp)} / ${int(tv.nextLevelXp)}` : `${int(tv.xp)} (top level)` }),
      ...TIERS.map((t, i) => meter({ label: `${TIER_ICON[i]} ${t} egg`, value: n(tv.eggProgress[i]), max: 10_000, kind: "gold", text: pct(tv.eggProgress[i]) })),
    );
  });
  return station({ icon: "🔧", title: "Tinkering", desc: "Your Send ID's skill: recycles and delivered builds raise it, and each level takes about 3 % off a build's time (level 30: 41 % of the base). Every copy recycled earns its tier's egg progress, whoever recycles it; the workshop's dials keep that worth less than the Pellets the cut keeps, so recycling and rebuilding the same copy never pays.", children: [body, vaultBox()] });
}

/**
 * The workshop items a Send ID's vault may hold (S18 of the 78d93b3 audit, #28 of the f4d8199 check): what a
 * delivery or a refund left there when it had no wallet. Toy Pellets, a Sendy Spark and Capsule Eggs always; and the
 * Spring Core and Blueprint of every build refunded to the vault (WorkshopBuildRefunded to it, from the diamond's
 * logs; without logs, every Spring Core it holds, read once). [[id, name]], kept until your own move.
 */
const vaultIds = { key: null, p: null };
onTx((t) => t?.status && (vaultIds.p = null));
function vaultCandidates(account, vault) {
  const key = `${account}:${vault}`;
  if (vaultIds.p && vaultIds.key === key) return vaultIds.p;
  vaultIds.key = key;
  const p = (async () => {
    const ids = [[PELLETS, "Toy Pellets"], [SPARK, "Sendy Spark"], ...TIERS.map((t, i) => [eggId(i), `Capsule Egg (${t})`])];
    const named = async (id) => (await view("LedgerFacet", "name", [id]).catch(() => "")) || `Workshop item ${id}`;
    let extra;
    try {
      const ev = iface("WorkshopFacet").getEvent("WorkshopBuildRefunded");
      const from = "0x" + Number(NET.testnet ? C.manifest?.startBlock ?? 0 : 0).toString(16);
      const logs = await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: from, toBlock: "latest", topics: [ev.topicHash, null, "0x" + BigInt(account).toString(16).padStart(64, "0"), "0x" + String(vault).slice(2).toLowerCase().padStart(64, "0")] }]);
      const types = [...new Set(logs.map((l) => BigInt(iface("WorkshopFacet").parseLog(l).args.typeId)))];
      extra = (await Promise.all(types.map(async (t) => {
        const r = await view("WorkshopViewFacet", "workshopIdsOf", [t]);
        return [BigInt(r.core ?? r[2]), BigInt(r.blueprint ?? r[4])];
      }))).flat();
    } catch {
      // no logs here: every Spring Core, read once (a Blueprint needs its type, which only the logs name)
      const cores = CORE_SLOTS.flatMap((slot) => TIERS.map((_, tier) => coreId(slot, tier)));
      const have = await Promise.all(cores.map((id) => bal(id, vault)));
      extra = cores.filter((_, i) => BigInt(have[i]) > 0n);
    }
    for (const id of [...new Set(extra.map(String))].map(BigInt)) ids.push([id, await named(id)]);
    return ids;
  })();
  vaultIds.p = p;
  p.catch(() => vaultIds.p === p && (vaultIds.p = null));
  return p;
}

/** What the Send ID's vault holds of them, each moved out to one of its own wallets by workshopWithdraw (relayed when signed in). */
function vaultBox() {
  const body = live(async () => {
    if (!rhJoined()) return h("span");
    const vault = await view("WardrobeViewFacet", "wardrobeVaultOf", [BigInt(RH.account)]).catch(() => null);
    if (!vault) return h("span");
    const ids = await vaultCandidates(RH.account, vault);
    const held = await Promise.all(ids.map(([id]) => bal(id, vault)));
    const rows = ids.map(([id, name], i) => [id, name, BigInt(held[i])]).filter(([, , v]) => v > 0n);
    if (!rows.length) return h("small.dim", "Your Send ID's vault holds none of the workshop's items.");
    const wallets = await view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)]);
    return h(
      "div.stack",
      h("b", "In your Send ID's vault"),
      rows.map(([id, name, v]) =>
        h(
          "div.row",
          h("span", `${name} ×${int(v)}`),
          verb("To my wallet", `workshopWithdraw(id, ${v}, wallet): from your Send ID's vault to one of its own linked wallets (only ever its own). Relayed when signed in.`, () => {
            const w = [...wallets].find((a) => String(a).toLowerCase() === String(me()).toLowerCase()) ?? wallets[0];
            if (!w) throw refuse("Your Send ID has no wallet yet: link one at the ID Office first.");
            return rhAct("WorkshopFacet", "workshopWithdraw", [id, v, w], { label: `👛 ${name} to my wallet` });
          }, { icon: "👛", kind: "ghost", fn: "WorkshopFacet.workshopWithdraw", xp: 3, done: "In your wallet", after: () => body.redraw() }),
        ),
      ),
    );
  });
  return body;
}

// --- the workshop ledger -----------------------------------------------------------------------------------------
function ledgerStation() {
  const id = integer("Look up a crack or a pool tier", "1", "A crack id for workshopCrackOf, and 0..5 for workshopPool");
  const body = live(async () => {
    const [cfg, totals, booked, types, pool, c] = await Promise.all([
      view("WorkshopViewFacet", "workshopConfig"),
      view("WorkshopViewFacet", "workshopTotals"),
      view("WorkshopViewFacet", "workshopBooked", [PELLETS]),
      view("WorkshopViewFacet", "workshopTypes", [[1n, 2n, 3n, 4n, 5n, 6n]]),
      view("WorkshopViewFacet", "workshopPool", [BigInt(Math.min(5, n(id.read())))]),
      view("WorkshopViewFacet", "workshopCrackOf", [id.read()]),
    ]);
    const b = await view("WorkshopViewFacet", "workshopBuildOf", [id.read()]);
    return h(
      "div.stack",
      h("p", `Recycled ${int(totals.recycled)} · builds ${int(totals.builds)} (${int(totals.delivered)} delivered) · eggs cracked ${int(totals.cracks)} (${int(totals.hatched)} hatched) · rushes paid ${fmtSend(totals.rushPaid, 0)} to the treasury.`),
      h("p", `The cut: ${pct(cfg.cutBps)} of a recycle's Pellets. Rush: ${fmtSend(cfg.rushRate, 3)} a second. Types known: ${int(cfg.typeCount)}. Egg pools: ${cfg.poolSize.map((v, i) => `${TIER_ICON[i]} ${int(v)}`).join(" ")}.`),
      h("p", `Toy Pellets in the escrow: ${int(booked.held)} (the books: ${int(booked.booked)}). Types 1–6: ${types.map((t) => (t.set ? `${TIER_ICON[n(t.tier)]}${int(t.stock)}` : "—")).join(" ")}. Pool ${Math.min(5, n(id.read()))}: ${pool.length} types.`),
      h("p.dim", c.id ? `Crack #${c.id}: ${TIERS[n(c.eggTier)]} egg, state ${n(c.state)}, committed at block ${int(c.commitBlock)}.` : "No crack with that id."),
      h("p.dim", b.id ? `Build #${b.id}: type ${b.typeId}, state ${n(b.state)}, ready ${new Date(n(b.readyAt) * 1000).toLocaleString("en-US")}.` : "No build with that id."),
    );
  });
  return station({ icon: "📒", title: "The workshop ledger", desc: "The workshop's tables and books, read from the chain.", children: [id.el, body] });
}

// --- 👑 the owner's desk ----------------------------------------------------------------------------------------
const ownerTip = (t) => `${t} Only the diamond's owner may: anyone else's try is refused by the contract.`;

function typesDesk() {
  const id = integer("Type id", "1");
  const slot = integer("Slot (0 head .. 7 vehicle wrap)", "0");
  const tier = integer("Tier (0..5)", "0");
  const prize = h("input", { type: "checkbox", checked: true, "aria-label": "A Capsule Egg may hatch it", "data-tip": "A Capsule Egg may hatch it" });
  return station({
    icon: "📋",
    title: "The type list",
    desc: "The wardrobe types the workshop works with (the seed loads the whole catalog). Each is set once.",
    children: [h("div.row", id.el, slot.el, tier.el, h("label.field", "Egg prize", prize))],
    actions: [
      verb("Add the type", ownerTip("workshopSetTypes(ids, slots, tiers, eggPrize): a type's slot and tier, set once and never changed."), () => sendAs("WorkshopAdminFacet", "workshopSetTypes", [[id.read()], [Number(slot.read())], [Number(tier.read())], [prize.checked]], { label: "Add a workshop type" }), { icon: "📋", kind: "ghost", fn: "WorkshopAdminFacet.workshopSetTypes", expectRevert: !isOwner() }),
    ],
  });
}

function tablesDesk() {
  const cut = integer("Cut (bps, 500..5,000)", "1000");
  const tier = integer("Tier (0..5)", "0");
  const eggBps = integer("Egg progress a copy (bps, below the tier's limit)", "600");
  const row = h("input", { value: "7857,2143,0,0,0,0", "aria-label": "Tier table row", "data-tip": "Six basis-point weights summing to 10,000, none above the egg tier + 1" });
  const times = h("input", { value: "65844,197530,592592,1777778,5333334,16000000", "aria-label": "Build times", "data-tip": "Six base times in seconds (10 minutes to 400 days)" });
  const rate = integer("Rush (SEND wei a second)", "100000000000000000");
  const nums = (input, len) => {
    const v = input.value.split(",").map((x) => BigInt(x.trim() || "0"));
    if (v.length !== len) throw refuse(`Give ${len} numbers, comma separated.`);
    return v;
  };
  const go = ({ label, fn, args, tip }) => verb(label, ownerTip(tip), () => sendAs("WorkshopAdminFacet", fn.split(".")[1], args(), { label }), { icon: "🎚️", kind: "ghost", fn, expectRevert: !isOwner() });
  return station({
    icon: "🎚️",
    title: "The workshop's dials",
    desc: "Each bounded by the contract, none able to touch a build or an egg already made.",
    children: [h("div.row", cut.el, tier.el, eggBps.el), h("label.field", "Tier table row", row), h("label.field", "Build times", times), rate.el],
    actions: [
      go({ label: "Set the cut", fn: "WorkshopAdminFacet.workshopSetCut", args: () => [cut.read()], tip: "workshopSetCut(bps): the share of a recycle's Pellets never minted (5 % to 50 %). Refused when the egg yields set would then let recycling and rebuilding pay in eggs: lower them first (workshopConfig.eggBpsLimit)." }),
      go({ label: "Set egg progress", fn: "WorkshopAdminFacet.workshopSetEggYield", args: () => [Number(tier.read()), eggBps.read()], tip: "workshopSetEggYield(tier, bps): egg progress per copy recycled, below the tier's limit (workshopConfig.eggBpsLimit: the cut's Pellets over what an egg of the tier is worth), so recycle → build → recycle never pays." }),
      go({ label: "Set a tier table", fn: "WorkshopAdminFacet.workshopSetEggTable", args: () => [Number(tier.read()), nums(row, 6)], tip: "workshopSetEggTable(eggTier, row): sums to 10,000, nothing above the next tier, and no richer than the tier's egg yield allows (the loop rule); cracks keep the row they were cracked with." }),
      go({ label: "Set build times", fn: "WorkshopAdminFacet.workshopSetBuildTimes", args: () => [nums(times, 6)], tip: "workshopSetBuildTimes(secs): 10 minutes to 400 days each; queued builds keep their time." }),
      go({ label: "Set the rush rate", fn: "WorkshopAdminFacet.workshopSetRushRate", args: () => [rate.read()], tip: "workshopSetRushRate(sendPerSecond): 0.001 to 1,000 SEND a second." }),
    ],
  });
}

function strayDesk() {
  const lid = h("input", { value: String(PELLETS), "aria-label": "Ledger id", "data-tip": "Any ledger id" });
  return station({
    icon: "🧹",
    title: "Strays",
    desc: "What reached the workshop's escrow outside its books (a plain transfer) goes to the treasury. The stock, builds' materials and cracking eggs are never touched.",
    children: [h("label.field", "Ledger id", lid)],
    actions: [verb("Sweep strays", ownerTip("workshopSweepStranded(id): only what is above the books."), () => sendAs("WorkshopAdminFacet", "workshopSweepStranded", [BigInt(lid.value)], { label: "Sweep the workshop's strays" }), { icon: "🧹", kind: "ghost", fn: "WorkshopAdminFacet.workshopSweepStranded", expectRevert: !isOwner() })],
  });
}
