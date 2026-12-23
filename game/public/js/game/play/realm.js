// The Realm Gate (the Kingdom Realm, contracts/realm/REALM.md): the on-chain counter of the Kingdom's 3D action
// realm. Fighting, coins, bags and crops are played in the realm itself (/kingdomrealm); here is what the diamond keeps.
//   ⚔️ Into the Realm   walk through the gate into the realm's areas (each Kingdom building opens its own one too)
//   Your Realm hero     class, look and name (relayed when signed in), its stats and what it wears
//   The rack            dress the hero: commons are free, anything else must be held by your Send ID's wallets
//   Gear for SEND       buy copies of for-sale gear, all of the SEND to the treasury (your wallet signs)
//   The forge           craft gear from materials and a SEND fee (your wallet signs)
//   The loot bank       materials you earned in the realm; the operator grants them on-chain within each day's cap
//                       (to your wallet, or your realm vault while your Send ID has none)
//   The plots           the Avenues' farm plots, leased for a week and renewed in the last two days
//   👑 Owner's desk     the catalogue, prices, material caps, recipes and the plot count
import { NET } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { h } from "../../ui.js";
import { amount, choice, fmtSend, integer, live, now, refuse, text } from "../../screens/kit.js";
import { burst, floatText } from "../../engine/juice.js";
import { countdown, grid, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { RH, rhAct, rhJoined } from "../../sendrh/rh.js";
import { ownerDesk } from "./staking.js";
import { account, int, n } from "./workshop.js";
import { REALM_HUB, realmAreaPath } from "../../routes.js";

const CLASSES = ["Knight", "Mage", "Ranger", "Rogue"];
const SLOTS = ["Head", "Eyes", "Body", "Right hand", "Left hand", "Feet", "Pet"];
const SLOT_ICONS = ["👑", "👁️", "🛡️", "⚔️", "🛡️", "👟", "🐾"];
const RARITY = ["common", "uncommon", "rare", "legendary"];
const STATS = ["HP", "ATK", "DEF", "MAG", "SPD"];
const HAIR = ["short", "long", "bald"];
/** The realm's areas a Kingdom building opens (each a page: routes.js REALM_AREAS). */
export const REALM_AREAS = [
  ["city", "🏰", "Kingdom City", "The plaza, the Armory, the General Store and Hero Hall"],
  ["fields", "🌾", "Kingdom Fields", "Slimes, shrooms, bats, goblins and the King Slime past the south gate"],
  ["woods", "🌲", "Kingdom Woods", "Deep woods between the city and the docks"],
  ["cave", "⛏️", "Monster Lair", "Three floors down to the Crystal Tunnels and the Hollow, where two giants wait"],
  ["arena", "🏟️", "The Colosseum", "Fight other heroes while the sand throws hazards at you"],
  ["stands", "🍅", "Colosseum Stands", "Watch the fights and lob tomatoes"],
  ["workshop", "⚒️", "The Blacksmith", "Tilda's crafting table and the Fossil Dig under the hatch"],
  ["avenues", "🏡", "Kingdom Avenues", "The six farm plots, the Seed Shop and the Builder's Yard"],
  ["docks", "⛵", "Kingdom Docks", "Boats, fish and the open sea"],
];
/** The link into a realm area (the realm follows the chain this tab plays on: net.js). */
export const realmHref = (area = "city") => realmAreaPath(area);

const meta = async (path, init) => {
  const r = await fetch(`/api/rh/meta/realm${path}${NET.testnet ? "?net=testnet" : ""}`, { credentials: "same-origin", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw refuse(body.error ?? `the realm said ${r.status}`);
  return body;
};
const catalogue = async () => {
  const [items, materials] = await Promise.all([view("RealmViewFacet", "realmItems"), view("RealmViewFacet", "realmMaterials")]);
  return { items, materials };
};
/** The catalogue the seed, the server and the 3D realm share (ids are positions). */
let catCache = null;
const realmCatalogue = () => (catCache ??= fetch("/meta/realm-catalogue.json").then((r) => r.json()));
/** A view verb's answer, floated over its button. */
const say = (r, b) => typeof r === "string" && floatText(b, r, { kind: "info" });
const statLine = (s) => STATS.map((k, i) => (n(s[i]) ? `${k} ${n(s[i]) > 0 ? "+" : ""}${n(s[i])}` : null)).filter(Boolean).join(" · ");

export default {
  hostWho: 1,
  host: "Through the gate lies the Kingdom Realm: real fights, real loot. Your hero and your gear are kept here, on the diamond.",
  intro: [
    { who: 1, text: "Make your hero here or in the realm: a knight, a mage, a ranger or a rogue. Commons are free to wear; better gear is bought for SEND or forged." },
    { act: "point", text: "Monster drops and fossils you find in the realm wait in your loot bank until the operator brings them on-chain, a day's share at a time." },
  ],

  async ready() {
    if (!rhJoined() || !NET.ownerLands) return null;
    const plot = await view("RealmViewFacet", "realmPlotOf", [BigInt(RH.account)]).catch(() => null);
    if (plot && n(plot[0]) && n(plot[1]) - (await now()) < 2 * 86_400) return { count: 1, text: `Your lease on plot ${n(plot[0])} can be renewed now` };
    return null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    // the Kingdom Realm is the Send account's alone on the public game (the owner, 2026-12-15: "Hide it from all other
    // users"): anyone else finds the gate shut, nothing of the realm behind it (the server refuses its moves too)
    if (!NET.ownerLands) return void root.append(station({ icon: "🔒", title: "The gate is shut", desc: "Nothing to do here yet. The rest of Sendy Universe is open: the Menu takes you anywhere.", wide: true }));
    root.append(grid(gate(), hero(), rack(), shop(), forge(), bank(), plots()), ownerDesk(addItem(), sale(), materialsDesk(), recipeDesk(), configDesk()));
  },
};

// --- into the realm ------------------------------------------------------------------------------------------------
function gate() {
  const tiles = REALM_AREAS.map(([id, icon, name, sub]) => h("a.card.flat", { href: realmHref(id), "data-tip": sub }, h("b", `${icon} ${name}`), h("p.dim", sub)));
  return station({
    icon: "⚔️",
    title: "Into the Realm",
    desc: "The realm is played in 3D, with Sendy Universe's controls. Your progress there is saved to your Send ID; a guest plays from this browser.",
    glow: true,
    wide: true,
    children: [h("div.loot-grid", tiles), h("p", h("a.btn", { href: `/${REALM_HUB}`, "data-tip": "Open the hero maker page" }, "🧑‍🎨 The hero maker"))],
  });
}

// --- your hero -----------------------------------------------------------------------------------------------------
function hero() {
  const cls = choice("Class", CLASSES.map((label, i) => ({ value: i, label })), "Knight, Mage, Ranger or Rogue: their base stats differ");
  const skin = integer("Skin (0–4)", "1");
  const hs = choice("Hair", HAIR.map((label, i) => ({ value: i, label })));
  const hc = integer("Hair color (0–5)", "2");
  const name = text("Name", "", "1 to 16 letters", "Your hero's name");
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "A Realm hero belongs to a Send ID: join at the Send ID Office.");
    const a = BigInt(RH.account);
    const hv = await view("RealmViewFacet", "realmHeroOf", [a]);
    if (!hv.joined) return h("p.dim", "No hero yet: pick a class and a name below.");
    const [st, worn, { items }] = await Promise.all([view("RealmViewFacet", "realmStatsOf", [a]), view("RealmViewFacet", "realmLoadoutOf", [a]), catalogue()]);
    return h(
      "div.stack",
      h("b", `${hv.name}, the ${CLASSES[n(hv.cls)]}`),
      h("div.row", STATS.map((k, i) => stat({ label: k, value: int(st[i]), icon: ["❤️", "⚔️", "🛡️", "✨", "💨"][i] }))),
      h("div.loot-grid", SLOTS.map((s, i) => tile({ icon: SLOT_ICONS[i], title: n(worn[i]) ? items[n(worn[i]) - 1].name : "—", sub: s, rarity: n(worn[i]) ? RARITY[n(items[n(worn[i]) - 1].rarity)] : undefined }))),
    );
  });
  const join = verb("Save my hero", "realmJoin(class, skin, hair, color, name): makes or restyles your Send ID's Realm hero (relayed when signed in)", async () => {
    account();
    const nm = name.read();
    if (!nm) throw refuse("Give your hero a name.");
    return rhAct("RealmFacet", "realmJoin", [cls.read(), Number(skin.read()), hs.read(), Number(hc.read()), nm], { label: `Realm hero ${nm}` });
  }, { icon: "🧑‍🎨", kind: "primary", big: true, fn: "RealmFacet.realmJoin", xp: 15, done: "Your hero is ready", after: (r, b) => burst(b, { kind: "confetti", count: 14 }) });
  return station({ icon: "🛡️", title: "Your Realm hero", desc: "One hero per Send ID, kept on the diamond: the realm reads its class, look and stats.", children: [body, h("div.grid.cols-3", cls.el, skin.el, hs.el, hc.el, name.el), join] });
}

// --- the rack ------------------------------------------------------------------------------------------------------
function rack() {
  const picks = [];
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Join with a Send ID to dress a hero.");
    const a = BigInt(RH.account);
    const [{ items }, owned, worn] = await Promise.all([catalogue(), view("RealmViewFacet", "realmOwnedOf", [a]), view("RealmViewFacet", "realmLoadoutOf", [a])]);
    picks.length = 0;
    const rows = SLOTS.map((s, slot) => {
      const fits = items.filter((it) => n(it.slot) === slot || ((slot === 3 || slot === 4) && (n(it.slot) === 3 || n(it.slot) === 4)));
      const can = fits.filter((it) => n(it.rarity) === 0 || n(owned[n(it.id) - 1]) > 0);
      const c = choice(`${SLOT_ICONS[slot]} ${s}`, [{ value: 0, label: "— empty —" }, ...can.map((it) => ({ value: n(it.id), label: `${it.name} (${RARITY[n(it.rarity)]}: ${statLine(it.stats)})` }))]);
      const at = can.findIndex((it) => n(it.id) === n(worn[slot]));
      c.sel.value = String(at + 1);
      picks.push(c);
      return c.el;
    });
    return h("div.grid.cols-3", rows);
  });
  const equip = verb("Dress my hero", "realmEquip(items): what your hero wears, slot by slot (relayed when signed in)", async () => {
    account();
    if (picks.length !== 7) throw refuse("The rack is still loading.");
    return rhAct("RealmFacet", "realmEquip", [picks.map((c) => c.read() ?? 0)], { label: "Dress the Realm hero" });
  }, { icon: "👕", kind: "primary", fn: "RealmFacet.realmEquip", xp: 5, done: "Dressed" });
  const check = verb("How many do I hold?", "realmHeldOf(account, item): copies your Send ID's wallets hold (a common: free)", async () => {
    const a = account();
    const pick = picks.find((c) => n(c.read()));
    if (!pick) throw refuse("Pick a piece first.");
    const k = await view("RealmViewFacet", "realmHeldOf", [a, BigInt(pick.read())]);
    return k > 10n ** 30n ? "A common: free for every hero" : `You hold ${int(k)}`;
  }, { icon: "🔎", kind: "ghost", fn: "RealmViewFacet.realmHeldOf", after: say });
  return station({ icon: "👕", title: "The rack", desc: "Commons are free for every hero. Any other piece must be in one of your Send ID's wallets, as many copies as you wear (two daggers, two copies). Sell one and it stops counting.", children: [body, h("div.row", equip, check)] });
}

// --- gear for SEND -------------------------------------------------------------------------------------------------
function shop() {
  const qty = integer("Copies", "1", "1 to 100");
  const body = live(async () => {
    const { items } = await catalogue();
    const sale = items.filter((it) => it.forSale);
    if (!sale.length) return h("p.dim", "Nothing for sale yet: the owner stocks the catalog.");
    return h(
      "div.loot-grid",
      sale.map((it) =>
        h(
          "div.card.flat",
          h("b", `${SLOT_ICONS[n(it.slot)]} ${it.name}`),
          h("p.dim", `${RARITY[n(it.rarity)]} · ${statLine(it.stats)} · ${int(it.minted)}/${int(it.supply)} made`),
          verb(`Buy for ${fmtSend(it.price, 0)}`, "realmBuy(item, copies, max price): SEND from your wallet to the treasury, copies to your wallet", async () => {
            account();
            const fresh = await view("RealmViewFacet", "realmItem", [it.id]);
            return sendAs("RealmFacet", "realmBuy", [it.id, qty.read(), fresh.price], { label: `Buy ${it.name}` });
          }, { icon: "🛒", kind: "gold", fn: "RealmFacet.realmBuy", xp: 10, fx: "coins", done: "It's yours" }),
        ),
      ),
    );
  });
  const id = verb("Ledger id of a piece", "realmGearId(item): the ERC-6909 id a copy trades under (Bazaar, Auction)", async () => `Ledger id ${String(await view("RealmViewFacet", "realmGearId", [2n])).slice(0, 18)}…`, { icon: "🏷️", kind: "ghost", fn: "RealmViewFacet.realmGearId", after: say });
  return station({ icon: "🛒", title: "Gear for SEND", desc: "Uncommon, rare and legendary pieces are ledger items: trade them at the Bazaar once bought. All of the SEND goes to the treasury.", children: [qty.el, body, id] });
}

// --- the forge -----------------------------------------------------------------------------------------------------
function forge() {
  const body = live(async () => {
    const [{ items, materials }, recipes] = await Promise.all([catalogue(), view("RealmViewFacet", "realmRecipes")]);
    const held = rhJoined() ? await view("RealmViewFacet", "realmMaterialsOf", [BigInt(RH.account)]) : materials.map(() => 0n);
    if (!recipes.length) return h("p.dim", "No recipes yet.");
    return h(
      "div.stack",
      recipes.map((r) => {
        const needs = r.materials.map((m, i) => `${int(r.amounts[i])} ${materials[n(m) - 1].name} (you hold ${int(held[n(m) - 1])})`).join(", ");
        return h(
          "div.card.flat",
          h("b", `⚒️ ${items[n(r.outItem) - 1].name}${r.active ? "" : " (off)"}`),
          h("p.dim", `${needs} + ${fmtSend(r.fee, 0)}`),
          verb("Forge it", "realmCraft(recipe, max fee): burns the materials from your wallet, the fee to the treasury, one copy to your wallet", async () => {
            account();
            const fresh = await view("RealmViewFacet", "realmRecipe", [r.id]);
            return sendAs("RealmFacet", "realmCraft", [r.id, fresh.fee], { label: `Forge ${items[n(r.outItem) - 1].name}` });
          }, { icon: "🔨", kind: "primary", fn: "RealmFacet.realmCraft", xp: 20, fx: "sparks", win: true, done: "Forged!" }),
        );
      }),
    );
  });
  return station({ icon: "⚒️", title: "The forge", desc: "Materials come from the realm's monsters and fossils, through the loot bank. Potions are brewed in the realm itself, off-chain.", children: [body] });
}

// --- the loot bank -------------------------------------------------------------------------------------------------
function bank() {
  const body = live(async () => {
    if (!rhJoined()) return h("p.dim", "Loot belongs to a Send ID: guests play for fun.");
    const [mine, materials, cat] = await Promise.all([meta("").catch(() => null), view("RealmViewFacet", "realmMaterials"), realmCatalogue()]);
    const a = BigInt(RH.account);
    const rows = [];
    for (const m of materials) {
      const waiting = mine?.loot?.[cat.materials[n(m.id) - 1]?.key] ?? 0;
      const [, left] = await view("RealmViewFacet", "realmGrantedToday", [a, m.id]);
      if (waiting || n(left) < n(m.dailyCap)) rows.push(h("p", `${m.name}: ${int(waiting)} waiting · ${int(left)} of ${int(m.dailyCap)} still grantable today`));
    }
    return rows.length ? h("div.stack", rows) : h("p.dim", "Nothing waiting. Fight in the realm, dig fossils at the Blacksmith.");
  });
  const claim = verb("Bank my loot on-chain", "the operator's realmGrant: your waiting materials, at most each one's day, to your first wallet", async () => {
    account();
    const r = await meta("/claim", { method: "POST", body: "{}" });
    const got = Object.entries(r.granted ?? {}).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ");
    return got ? `Banked: ${got}` : "Nothing more can be banked today";
  }, { icon: "🏦", kind: "gold", fn: "RealmFacet.realmGrant", xp: 5, done: "Bank trip", after: say });
  const used = verb("Was a grant batch used?", "realmBatchUsed(batch): each of the operator's grants is taken once", async () => ((await view("RealmViewFacet", "realmBatchUsed", ["0x" + "00".repeat(31) + "01"])) ? "used" : "not used"), { icon: "🧾", kind: "ghost", fn: "RealmViewFacet.realmBatchUsed", after: say });
  const mat = verb("A material's ledger id", "realmMaterial(id), realmMaterialId(id)", async () => {
    const [m, id] = await Promise.all([view("RealmViewFacet", "realmMaterial", [1n]), view("RealmViewFacet", "realmMaterialId", [1n])]);
    return `${m.name}: ${String(id).slice(0, 18)}…`;
  }, { icon: "🏷️", kind: "ghost", fn: ["RealmViewFacet.realmMaterial", "RealmViewFacet.realmMaterialId"], after: say });
  const out = verb("Move vault materials to my wallet", "realmWithdraw(material, amount, wallet): a Send ID with no wallet keeps its loot in its realm vault (realmVaultOf); move it to a wallet of its own (relayed)", async () => {
    const a = account();
    const [vault] = await view("RealmViewFacet", "realmVaultOf", [a]);
    const materials = await view("RealmViewFacet", "realmMaterials");
    for (const m of materials) {
      const k = await view("LedgerFacet", "balanceOf", [vault, m.ledgerId]);
      if (k > 0n) return rhAct("RealmFacet", "realmWithdraw", [m.id, k, me()], { label: `Move ${m.name} to my wallet` });
    }
    throw refuse("Your realm vault is empty: banked loot already went to your wallet.");
  }, { icon: "📤", kind: "ghost", fn: ["RealmFacet.realmWithdraw", "RealmViewFacet.realmVaultOf"], done: "Moved" });
  return station({ icon: "🏦", title: "The loot bank", desc: "Every kill in the realm drops its monster's part, up to each material's day. The operator brings it on-chain, where the diamond caps it again per Send ID per day.", children: [body, h("div.row", claim, out, used, mat)] });
}

// --- the plots -----------------------------------------------------------------------------------------------------
function plots() {
  const body = live(async () => {
    const cfg = await view("RealmViewFacet", "realmConfig");
    const t = await now();
    const mine = rhJoined() ? await view("RealmViewFacet", "realmPlotOf", [BigInt(RH.account)]) : [0n, 0n];
    const rows = [];
    for (let id = 1n; id <= BigInt(cfg.plots); id++) {
      const [holder, until, isLive] = await view("RealmViewFacet", "realmPlot", [id]);
      const yours = isLive && rhJoined() && n(holder) === RH.account;
      rows.push(
        h(
          "div.card.flat",
          h("b", `🏡 Plot ${id}${yours ? " (yours)" : ""}`),
          isLive ? countdown(n(until), { prefix: `Send ID #${n(holder)} until`, ready: "Free" }) : h("p.dim", "For claim"),
          !isLive && !n(mine[0])
            ? verb("Lease it", "realmClaimPlot(plot): a week's lease for your hero (relayed when signed in)", () => (account(), rhAct("RealmFacet", "realmClaimPlot", [id], { label: `Lease plot ${id}` })), { icon: "🔑", kind: "primary", fn: "RealmFacet.realmClaimPlot", xp: 10, done: "Your plot" })
            : null,
          yours
            ? h(
                "div.row",
                verb("Renew", "realmRenewPlot(): another week from now, in the lease's last two days", () => rhAct("RealmFacet", "realmRenewPlot", [], { label: "Renew my plot" }), { icon: "🔁", kind: n(until) - t < 2 * 86_400 ? "gold" : "ghost", fn: "RealmFacet.realmRenewPlot", done: "Renewed" }),
                verb("Give it up", "realmLeavePlot(): the plot and its farm go back", () => rhAct("RealmFacet", "realmLeavePlot", [], { label: "Leave my plot" }), { icon: "🚪", kind: "danger", fn: "RealmFacet.realmLeavePlot", done: "Left" }),
              )
            : null,
        ),
      );
    }
    return h("div.stack", h("p.dim", `${int(cfg.heroes)} heroes · ${fmtSend(cfg.sendPaid, 0)} paid to the treasury · ${int(cfg.crafted)} pieces forged · leases of ${Math.round(n(cfg.leaseSecs) / 86_400)} days`), h("div.loot-grid", rows), h("a.btn", { href: realmHref("avenues"), "data-tip": "Walk to the Kingdom Avenues to see the plots" }, "🏡 Walk to the Avenues"));
  });
  return station({ icon: "🏡", title: "The plots", desc: "Six fenced plots in the Kingdom Avenues, one per hero: plant, build and keep a clubhouse. A lease lasts a week; renew it in its last two days.", children: [body] });
}

// --- the owner's desk ----------------------------------------------------------------------------------------------
function addItem() {
  const slot = choice("Slot", SLOTS.map((label, i) => ({ value: i, label })));
  const rarity = choice("Rarity", RARITY.map((label, i) => ({ value: i, label })));
  const stats = text("Stats", "0,5,0,0,0", "hp, atk, def, mag, spd (each within ±100)");
  const price = amount("Price (SEND)", "100000");
  const supply = integer("Supply", "1000");
  const name = text("Name", "", "1 to 32 letters");
  const go = verb("Add gear", "realmAddItem: a common is free (price 0, supply 0, not for sale)", () => {
    const s = stats.read().split(",").map((x) => Math.trunc(Number(x)));
    if (s.length !== 5 || s.some((x) => !Number.isFinite(x))) throw refuse("Five stats: hp, atk, def, mag, spd.");
    const common = rarity.read() === 0;
    return sendAs("RealmAdminFacet", "realmAddItem", [slot.read(), rarity.read(), s, common ? 0n : price.read(), common ? 0 : Number(supply.read()), !common, name.read()], { label: "Add realm gear" });
  }, { icon: "➕", fn: "RealmAdminFacet.realmAddItem" });
  return station({ icon: "➕", title: "New gear", children: [h("div.grid.cols-3", slot.el, rarity.el, stats.el, price.el, supply.el, name.el), go] });
}
function sale() {
  const id = integer("Item id", "2");
  const price = amount("Price (SEND)", "100000");
  const on = choice("For sale", [{ value: true, label: "yes" }, { value: false, label: "no" }]);
  return station({ icon: "🏷️", title: "Prices", children: [h("div.grid.cols-3", id.el, price.el, on.el), verb("Set", "realmSetItemSale(item, price, for sale)", () => sendAs("RealmAdminFacet", "realmSetItemSale", [id.read(), price.read(), on.read()], { label: "Realm price" }), { icon: "🏷️", fn: "RealmAdminFacet.realmSetItemSale" })] });
}
function materialsDesk() {
  const name = text("Material", "", "1 to 32 letters");
  const cap = integer("Daily cap", "10", "the most the operator may grant one Send ID in a UTC day");
  const id = integer("Material id", "1");
  return station({
    icon: "🧪",
    title: "Materials",
    children: [
      h("div.grid.cols-3", name.el, cap.el, id.el),
      h(
        "div.row",
        verb("Add", "realmAddMaterial(cap, name)", () => sendAs("RealmAdminFacet", "realmAddMaterial", [Number(cap.read()), name.read()], { label: "Add a realm material" }), { icon: "➕", fn: "RealmAdminFacet.realmAddMaterial" }),
        verb("Set its cap", "realmSetMaterialCap(id, cap)", () => sendAs("RealmAdminFacet", "realmSetMaterialCap", [id.read(), Number(cap.read())], { label: "Realm material cap" }), { icon: "📏", fn: "RealmAdminFacet.realmSetMaterialCap" }),
      ),
    ],
  });
}
function recipeDesk() {
  const out = integer("Makes item", "4");
  const fee = amount("Fee (SEND)", "10000");
  const lines = text("Needs", "1:1,3:1", "material:amount, comma separated");
  const id = integer("Recipe id", "1");
  const on = choice("Active", [{ value: true, label: "on" }, { value: false, label: "off" }]);
  return station({
    icon: "📜",
    title: "Recipes",
    children: [
      h("div.grid.cols-3", out.el, fee.el, lines.el, id.el, on.el),
      h(
        "div.row",
        verb("Add", "realmAddRecipe(out, fee, materials, amounts)", () => {
          const l = lines.read().split(",").map((x) => x.split(":").map(Number));
          return sendAs("RealmAdminFacet", "realmAddRecipe", [Number(out.read()), fee.read(), l.map((x) => x[0]), l.map((x) => x[1])], { label: "Add a realm recipe" });
        }, { icon: "➕", fn: "RealmAdminFacet.realmAddRecipe" }),
        verb("Switch", "realmSetRecipeActive(id, on)", () => sendAs("RealmAdminFacet", "realmSetRecipeActive", [id.read(), on.read()], { label: "Realm recipe on/off" }), { icon: "🔀", fn: "RealmAdminFacet.realmSetRecipeActive" }),
      ),
    ],
  });
}
function configDesk() {
  const plotsN = integer("Plots", "6", "1 to 64");
  const days = integer("Lease days", "7", "1 to 90");
  return station({ icon: "🗺️", title: "Plots and leases", children: [h("div.grid.cols-3", plotsN.el, days.el), verb("Set", "realmSetConfig(plots, lease seconds)", () => sendAs("RealmAdminFacet", "realmSetConfig", [Number(plotsN.read()), Number(days.read()) * 86_400], { label: "Realm plots" }), { icon: "🗺️", fn: "RealmAdminFacet.realmSetConfig" })] });
}

