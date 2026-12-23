// The Blacksmith: the anvil and the cauldron. Recipes from three books turn
// gear, SEND, mana, treasures and potions into something better.
//   The recipe book       every recipe, with what you're short (craftRecipes, craftCheck)
//   The anvil             put the inputs on, strike, reveal the result (craftMake, craftPreview)
//   The apprentice bench  one of the cast forges too
//   Owner's desk          (collapsed) the owner opens and closes recipes, and writes new ones
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { C, NET } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { P } from "../../state.js";
import { ensureSend } from "../../screens/farms/common.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, live, refuse } from "../../screens/kit.js";
import { burst, flash, floatText, reveal, shake } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { SFX } from "../../sfx.js";
import { castPicker, grid, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { EFFECTS, GEAR_STATS, SLOTS, active, castFund, castTx, gearEmoji, isOwnerAddr, itemEmoji, n, statusOf, treasureEmoji, tx, v } from "../../screens/kingdom/common.js";
import { sendShort } from "./hero.js";
import { sleep } from "../../helpers.js";

const BOOKS = [
  { name: "Basic", e: "📘", blurb: "Pay SEND to upgrade a piece: a new value, a new name, one rank up." },
  { name: "Mana", e: "🔮", blurb: "Spend your hero's mana: move a piece to another slot, or brew a potion." },
  { name: "Advanced", e: "📕", blurb: "Spend treasures: re-forge a piece's slot, stat and value, or make new gear and greater potions." },
];
const RARITY = ["common", "common", "rare", "epic", "legendary"];
const rarityOf = (rank) => RARITY[Math.min(4, n(rank))] ?? "common";
const statIcon = ["💪", "❤️", "🏃", "✨", "🛡️", "🔮", "🍀"];
const plus = (stat, value) => `+${value} ${statIcon[n(stat)] ?? ""} ${GEAR_STATS[n(stat)] ?? `stat ${stat}`}`;
const whole = (wei) => fmtSend(wei, 0).replace(" SEND", "");
/** The anvil itself, drawn: a steel body, a horn, a glowing work piece on the face. */
const ANVIL = `<svg viewBox="0 0 128 84" width="118" height="78" aria-hidden="true"><defs><linearGradient id="pl-craft-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9b3c4"/><stop offset=".35" stop-color="#5b6577"/><stop offset="1" stop-color="#262c36"/></linearGradient><radialGradient id="pl-craft-hot" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#ffb340"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient></defs><ellipse cx="62" cy="14" rx="30" ry="10" fill="url(#pl-craft-hot)"/><path d="M8 20 H96 C110 20 121 24 126 32 C110 32 101 34 96 39 V45 H80 L73 57 H88 V70 H34 V57 H49 L42 45 H26 C15 45 9 36 8 20 Z" fill="url(#pl-craft-steel)" stroke="#c9d2e0" stroke-width="1.5"/><rect x="40" y="12" width="44" height="7" rx="3" fill="#ffcf70" stroke="#ff8a2a"/><rect x="28" y="70" width="66" height="8" rx="2" fill="#3a2a1a"/></svg>`;
const ownerTag = () =>
  isOwnerAddr()
    ? { text: "👑 You hold the crown", kind: "gold", tip: "You own the diamond, so the ledger answers to you" }
    : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may write recipes. Try anyway: the contract refuses." };

/** "a Sword", "an Armor": a gear name with its article. */
const aGear = (name) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
/** What a recipe makes, as an icon: a potion, a new piece, or the piece it upgrades (in the slot it ends up in). */
const outIcon = (r, itypes, slotByName = new Map()) =>
  n(r.result.kind) === 2 ? itemEmoji(itypes.get(n(r.result.ref))?.item.effect ?? 1) : n(r.result.kind) === 1 ? "🎁" : n(r.book) === 0 ? (slotByName.has(r.gear) ? gearEmoji(slotByName.get(r.gear)) : "⚒️") : gearEmoji(r.result.slot);

/** Everything the book and the anvil need, read once per redraw. The Armoury's and the Treasure Vault's books are read only once they are built. */
async function bench() {
  const built = (m) => Boolean(P.world.modules[m]);
  const [list, { hero }, bag, tlist, items, held, tre, schemas] = await Promise.all([
    v("CraftFacet", "craftRecipes"),
    active(),
    built("equip") ? v("EquipFacet", "equipGearOf", [me()]) : [],
    built("treasure") ? v("TreasureFacet", "treasureSchemas") : [],
    built("equip") ? v("EquipAdminFacet", "equipItems") : [],
    built("equip") ? v("EquipAdminFacet", "equipItemBalancesOf", [me()]) : [],
    built("treasure") ? v("TreasureFacet", "treasureBalancesOf", [me()]) : [],
    built("equip") ? v("EquipAdminFacet", "equipSchemas") : [],
  ]);
  const tnames = new Map([...tlist].map((t) => [n(t.id), t]));
  const itypes = new Map([...items].map((x) => [n(x.item.id), x]));
  const designs = new Map([...schemas].map((s) => [n(s.id), s]));
  const slotByName = new Map([...schemas].map((s) => [s.name, n(s.slot)]));
  const heroId = hero ? BigInt(hero.id) : 0n;
  const recipes = await Promise.all(
    [...list].map(async (r) => {
      const pieces = r.gear ? [...bag].filter((x) => x.gear.name === r.gear) : [];
      const gearId = pieces.length ? (pieces.find((x) => n(x.gear.id) === pick.gear) ?? pieces[0]).gear.id : 0n;
      const chk = await v("CraftFacet", "craftCheck", [r.id, me(), gearId, heroId]);
      return { r, pieces, gearId, chk };
    }),
  );
  return { recipes, hero, heroId, tnames, itypes, designs, slotByName, held, tre };
}

/** Makes a verb the lead (big, bright, the story's target) or a plain one. */
function lead(btn, on, step) {
  btn.classList.toggle("verb-big", on);
  btn.classList.toggle("btn-gold", on);
  btn.classList.toggle("btn-ghost", !on);
  if (on && step) btn.dataset.step = step;
  else delete btn.dataset.step;
}
/** A big "do this first" button that walks somewhere (no transaction); set(null) hides it. */
function nextStep(step) {
  let go = null;
  const icon = h("span.verb-icon", { "aria-hidden": "true" });
  const label = h("span.verb-label");
  const b = h("button.btn.verb.btn-gold.verb-big", { type: "button", hidden: true, "data-tip": "What to do first", onclick: () => (SFX.play("select"), go?.()) }, icon, label);
  b.set = (o) => {
    b.hidden = !o;
    if (!o) return void delete b.dataset.step;
    go = o.go;
    icon.textContent = o.icon ?? "➡️";
    label.textContent = o.label;
    b.dataset.tip = o.tip;
    if (step) b.dataset.step = step;
    b.dataset.first = ""; // (as the page's main action, it is what to do first: engine/front.js)
  };
  return b;
}
/** The owner-only stations, folded into one desk at the bottom. */
function ownerDesk(...stations) {
  return h(
    "details.station.station-wide.pl-craft-desk",
    h(
      "summary",
      { "data-tip": "The owner-only levers of the Blacksmith: open and close recipes, write new ones" },
      h("span.pl-craft-desk-title", "👑 Owner's desk"),
      h("small", isOwnerAddr() ? "You hold the crown: the master's ledger and the recipe writer" : "Only the diamond's owner may use these. Try anyway: the contract refuses."),
    ),
    h("div.play-grid", stations),
  );
}
/** Where a busy hero is, so the smith can send the player there. */
const BUSY_AT = { 1: ["train", "the Training Grounds"], 2: ["quest", "the Adventurers' Gate"], 3: ["train", "the Training Grounds"], 4: ["arena", "the Colosseum"], 5: ["quest", "the Adventurers' Gate"], 99: ["exchange", "the Hero Exchange"] };

// The open book, the recipe on the anvil, and the gear piece picked for it.
const pick = { book: 0, recipe: 0, gear: 0 };
const views = { book: null, anvil: null };
const repaint = () => (views.book?.redraw(), views.anvil?.redraw());

export default {
  hostWho: "sendy",
  host: async () => {
    const total = await v("CraftFacet", "craftTotal").catch(() => 0n);
    return total ? `The forge is hot. ${total} thing${total === 1n ? "" : "s"} have been crafted here so far. Pick a recipe and let's hit something!` : "The forge is hot and nobody has crafted a thing yet. Pick a recipe, put the inputs on the anvil, and strike!";
  },
  intro: [
    { act: "cheer", text: "Welcome to the Blacksmith! Three recipe books live here: Basic, Mana and Advanced." },
    { act: "point", text: "Basic recipes take SEND, which goes into the Kingdom pot. Mana recipes spend your hero's mana. Advanced ones burn treasures from the vault." },
    { act: "grin", text: "Upgrades make a piece one rank rarer. Every recipe is a real craftMake call: what goes in is burned, what comes out is minted." },
  ],

  /**
   * The badge: a recipe you have everything for that uses something you
   * collected (a piece in your bag, or treasures). Recipes that take only SEND
   * or mana are always there, so they don't light it.
   */
  async ready() {
    const [list, bag, { hero }] = await Promise.all([v("CraftFacet", "craftRecipes"), v("EquipFacet", "equipGearOf", [me()]), active()]);
    const heroId = hero ? BigInt(hero.id) : 0n;
    const maybe = [...list]
      .filter((r) => r.active && (r.gear || r.cost.treasureAmount > 0n))
      .map((r) => ({ r, piece: r.gear ? [...bag].find((x) => x.gear.name === r.gear) : null }))
      .filter((x) => !x.r.gear || x.piece);
    const checks = await Promise.all(maybe.map((x) => v("CraftFacet", "craftCheck", [x.r.id, me(), x.piece?.gear.id ?? 0n, heroId])));
    const ok = maybe.filter((_, i) => checks[i].ready);
    return ok.length ? { count: ok.length, text: `You have everything for ${ok[0].r.result.name}${ok.length > 1 ? ` and ${ok.length - 1} more` : ""}` } : null;
  },

  play(root, ctx) {
    useCss("css/play/craft.css");
    const g = grid(anvil(ctx), book(), apprentice(), ownerDesk(masterLedger(), recipeWriter()));
    g.classList.add("pl-craft-grid");
    root.append(g);
  },
};

// --- the recipe book ------------------------------------------------------------------------------
function book() {
  const tabs = h("div.pl-craft-tabs", { role: "tablist", "aria-label": "Recipe books" });
  const body = (views.book = live(async () => {
    const [{ recipes, itypes, slotByName }, total, count] = await Promise.all([bench(), v("CraftFacet", "craftTotal"), v("CraftFacet", "craftCount")]);
    clear(
      tabs,
      BOOKS.map((b, i) => {
        const inBook = recipes.filter((x) => n(x.r.book) === i);
        const ready = inBook.filter((x) => x.chk.ready).length;
        return h("button.chip.btnlike", { type: "button", role: "tab", "aria-pressed": String(pick.book === i), "aria-selected": String(pick.book === i), "data-tip": `${b.name} book: ${b.blurb}`, onclick: () => ((pick.book = i), SFX.play("select"), body.redraw()) }, `${b.e} ${b.name} ${inBook.length}${ready ? ` · ${ready} ready` : ""}`);
      }),
    );
    const list = recipes.filter((x) => n(x.r.book) === pick.book);
    return h(
      "div.stack",
      h("div.pl-craft-stats", stat({ label: "Recipes", value: String(count), icon: "📜", tip: "craftCount: recipes in all three books" }), stat({ label: "Crafted by everyone", value: String(total), icon: "🔨", kind: "gold", tip: "craftTotal: everything ever made here" })),
      h("p.dim", BOOKS[pick.book].blurb),
      list.length
        ? h(
            "div.loot-grid",
            list.map(({ r, chk }) =>
              tile({
                icon: outIcon(r, itypes, slotByName),
                title: r.result.name,
                sub: r.gear ? `${n(r.result.kind) === 0 ? "upgrades" : "uses up"} ${aGear(r.gear)}` : n(r.result.kind) === 2 ? `brews ${r.result.amount}` : "new gear",
                rarity: ["common", "rare", "epic"][n(r.book)] ?? "common",
                badge: !r.active ? "closed" : chk.ready ? "ready" : null,
                selected: pick.recipe === n(r.id),
                tip: `${r.result.name}: recipe #${r.id}, made ${r.crafted} times (craftRecipes). ${chk.ready ? "You have everything." : "Click to see what you're short."}`,
                onclick: (e) => {
                  pick.recipe = n(r.id);
                  pick.gear = 0;
                  SFX.play("select");
                  e.currentTarget.parentElement?.querySelectorAll(".loot").forEach((el) => (el.classList.toggle("selected", el === e.currentTarget), el.setAttribute("aria-pressed", String(el === e.currentTarget))));
                  repaint();
                  document.querySelector(".pl-craft-anvil")?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
                },
              }),
            ),
          )
        : h("p.dim", "This book is empty."),
    );
  }));
  return station({ icon: "📖", title: "The recipe book", desc: "Three books of recipes. A recipe marked ready is one you have every input for: put it on the anvil.", children: [tabs, body] });
}

// --- the anvil: the main thing to do here --------------------------------------------------------------
function anvil(ctx) {
  const strikeRef = { el: null };
  const stage = h("div.pl-craft-anvil", { "aria-live": "polite" });
  let animating = false;
  let cur = null;
  const info = (views.anvil = live(async () => {
    const B = await bench();
    const { recipes, hero, tnames, itypes, slotByName, held, tre } = B;
    if (!recipes.length) {
      cur = null;
      if (!animating) clear(stage, h("p.dim", "The recipe book is empty. The owner writes recipes in the master's ledger."));
      return h("span");
    }
    const x = recipes.find((y) => n(y.r.id) === pick.recipe) ?? recipes.find((y) => y.chk.ready) ?? recipes[0];
    pick.recipe = n(x.r.id);
    const { r, chk, pieces, gearId } = x;
    const c = r.cost;
    // the result, as the chain previews it
    let pv = null;
    if (n(r.result.kind) === 0 && gearId) pv = await v("CraftFacet", "craftPreview", [r.id, gearId]).catch(() => null);
    else if (n(r.result.kind) === 1) pv = await v("CraftFacet", "craftPreview", [r.id, 0n]).catch(() => null);
    const item = n(r.result.kind) === 2 ? itypes.get(n(r.result.ref)) : null;
    const product = pv
      ? { icon: gearEmoji(pv.slot), title: pv.name, sub: `${plus(pv.stat, pv.value)} · ${SLOTS[n(pv.slot)]?.name}`, rarity: rarityOf(pv.rank), rank: pv.rank }
      : item
        ? { icon: itemEmoji(item.item.effect), title: `${r.result.amount} × ${item.item.name}`, sub: n(item.item.effect) ? `${EFFECTS[n(item.item.effect)]} ${item.item.value}` : "material", rarity: Number(item.item.value) >= 20 ? "epic" : "common" }
        : { icon: outIcon(r, itypes, slotByName), title: r.result.name, sub: r.gear ? `needs ${aGear(r.gear)} to preview` : "", rarity: "rare" };
    cur = { r, gearId, product, heroId: B.heroId };
    // the main verb names what it does: strike for gear, brew for potions
    const brew = n(r.result.kind) === 2;
    const lab = strikeRef.el?.querySelector(".verb-label");
    if (lab) lab.textContent = brew ? "Brew it" : "Strike the anvil";
    const ic = strikeRef.el?.querySelector(".verb-icon");
    if (ic) ic.textContent = brew ? "🫕" : "🔨";

    // the inputs, each with whether you have it
    const t = tnames.get(n(c.treasureId));
    const it = itypes.get(n(c.itemId));
    const haveT = tre[n(c.treasureId) - 1] ?? 0n;
    const haveI = held[n(c.itemId) - 1] ?? 0n;
    const ins = [
      r.gear ? { icon: pieces.length ? gearEmoji(pieces[0].gear.slot) : slotByName.has(r.gear) ? gearEmoji(slotByName.get(r.gear)) : "❔", label: r.gear, ok: chk.gearOk, tip: chk.gearOk ? `Your ${r.gear} goes on the anvil` : `You need ${aGear(r.gear)} in your bag (not worn)` } : null,
      c.send > 0n ? { icon: "🪙", label: `${whole(c.send)} SEND`, ok: chk.sendShort === 0n, tip: chk.sendShort ? `${whole(chk.sendShort)} SEND short` : "Paid into the Kingdom pot" } : null,
      c.mana > 0n ? { icon: "🔮", label: `${c.mana} mana`, ok: chk.manaShort === 0n && chk.heroOk, tip: !hero ? "Needs a hero's mana" : !chk.heroOk ? `${hero.name} must be idle` : chk.manaShort ? `${hero.name} is ${chk.manaShort} mana short` : `From ${hero.name}'s mana` } : null,
      c.treasureAmount > 0n ? { icon: treasureEmoji(t?.name), label: `${c.treasureAmount} × ${t?.name ?? `treasure #${c.treasureId}`}`, ok: chk.treasureShort === 0n, tip: `You hold ${haveT}${chk.treasureShort ? `: ${chk.treasureShort} short` : ""}` } : null,
      c.itemAmount > 0n ? { icon: itemEmoji(it?.item.effect), label: `${c.itemAmount} × ${it?.item.name ?? `item #${c.itemId}`}`, ok: chk.itemShort === 0n, tip: `You hold ${haveI}${chk.itemShort ? `: ${chk.itemShort} short` : ""}` } : null,
    ].filter(Boolean);

    if (!animating) {
      clear(
        stage,
        h("div.pl-craft-ins", ins.map((i) => h(`div.pl-craft-in${i.ok ? ".is-ok" : ".is-short"}`, { "data-tip": i.tip }, h("span.pl-craft-in-icon", { "aria-hidden": "true" }, i.icon), h("small", i.label), h("i", { "aria-hidden": "true" }, i.ok ? "✓" : "✗")))),
        h("div.pl-craft-block", { "aria-hidden": "true" }, h("span.pl-craft-hammer", n(r.result.kind) === 2 ? "🥄" : "🔨"), n(r.result.kind) === 2 ? h("span.pl-craft-iron", "🫕") : h("span.pl-craft-svg", { html: ANVIL })),
        h(`div.pl-craft-out.rarity-${product.rarity}`, { "data-tip": "craftPreview: what the chain says comes out" }, h("span", { "aria-hidden": "true" }, product.icon), h("b", product.title), product.sub ? h("small", product.sub) : null),
      );
    }

    const short = [];
    if (!chk.open) short.push(h("span.chip.red", "🔒 recipe closed"));
    if (r.gear && !chk.gearOk) short.push(h("button.chip.btnlike", { type: "button", "data-tip": `Buy ${aGear(r.gear)} at the General Store (or take one off at the Armory)`, onclick: () => ctx.go("shop", null, { pick: r.gear }) }, `🛒 Get ${aGear(r.gear)}`));
    if (c.mana > 0n && !hero) short.push(h("button.chip.btnlike", { type: "button", "data-tip": "Mint a hero at the Hero Hall", onclick: () => ctx.go("hero") }, "🦸 Get a hero"));
    else if (c.mana > 0n && chk.manaShort > 0n) short.push(h("button.chip.btnlike", { type: "button", "data-tip": "Meditate for mana at the Training Grounds", onclick: () => ctx.go("train") }, `🧘 ${chk.manaShort} mana short`));
    if (chk.treasureShort > 0n) short.push(h("button.chip.btnlike", { type: "button", "data-tip": "Treasures live in the Treasure Vault (and come from quests, monsters and drops)", onclick: () => ctx.go("treasure") }, `${treasureEmoji(t?.name)} ${chk.treasureShort} ${t?.name ?? "treasure"} short`));
    if (chk.itemShort > 0n) short.push(h("button.chip.btnlike", { type: "button", "data-tip": "Potions sell at the General Store", onclick: () => ctx.go("shop") }, `🧪 ${chk.itemShort} ${it?.item.name ?? "items"} short`));
    if (chk.sendShort > 0n) short.push(h("span.chip.red", `🪙 ${whole(chk.sendShort)} SEND short`));
    // the lead: strike when everything is on the anvil; else the first thing to fetch
    const fixes = [];
    if (r.gear && !chk.gearOk) fixes.push({ icon: "🛒", label: `Get ${aGear(r.gear)} at the General Store →`, tip: `This recipe takes ${aGear(r.gear)} from your bag (not one your hero wears)`, go: () => ctx.go("shop", null, { pick: r.gear }) });
    if (c.mana > 0n && !hero) fixes.push({ icon: "🦸", label: "Mint a hero at the Hero Hall →", tip: "Mana recipes spend a hero's mana", go: () => ctx.go("hero") });
    else if (c.mana > 0n && !chk.heroOk) {
      const at = BUSY_AT[n(hero.status)];
      fixes.push({ icon: statusOf(hero.status).e, label: `${hero.name} is ${statusOf(hero.status).t.toLowerCase()}: go to ${at?.[1] ?? "the map"} →`, tip: "Mana recipes need an idle hero", go: () => ctx.go(at?.[0] ?? "map") });
    } else if (c.mana > 0n && chk.manaShort > 0n) fixes.push({ icon: "🧘", label: `Meditate for ${chk.manaShort} more mana →`, tip: "Meditation at the Training Grounds fills mana", go: () => ctx.go("train") });
    if (chk.treasureShort > 0n) fixes.push({ icon: treasureEmoji(t?.name), label: `Get ${chk.treasureShort} more ${t?.name ?? "treasure"} at the Treasure Vault →`, tip: "Treasures come from gem quests, treasure monsters and drops; the vault trades them up", go: () => ctx.go("treasure") });
    if (chk.itemShort > 0n) fixes.push({ icon: "🧪", label: `Buy ${chk.itemShort} more ${it?.item.name ?? "items"} at the General Store →`, tip: "Potions sell at the General Store", go: () => ctx.go("shop", null, { pick: it?.item.name }) });
    // SEND alone is never a detour: the strike tops the vault up from your wallet first
    const onlySend0 = !chk.ready && chk.sendShort > 0n && (!r.gear || chk.gearOk) && !chk.manaShort && !chk.treasureShort && !chk.itemShort && (c.mana === 0n || chk.heroOk);
    // (on the testnet a wallet can run dry too: then the faucet is the detour)
    const dry = onlySend0 && NET.testnet && (await sendShort(c.send));
    const onlySend = onlySend0 && !dry;
    if (dry) fixes.unshift({ icon: "🚰", label: `Get test $SEND from the faucet: ${whole(chk.sendShort)} SEND short →`, tip: "Your vault and wallet hold less than this recipe's SEND: the wallet sheet's faucet drips stand-in $SEND once a day (SendFaucet.drip)", go: () => import("../../engine/hud.js").then((m) => m.openSheet("wallet")) });
    const other = recipes.find((y) => y.chk.ready && y.r.id !== r.id);
    if (!fixes.length && other) fixes.push({ icon: "📖", label: `Put ${other.r.result.name} on the anvil: it's ready`, tip: "This recipe can't be made right now; that one has every input", go: () => ((pick.recipe = n(other.r.id)), (pick.gear = 0), repaint()) });
    lead(strikeRef.el, chk.ready || onlySend, "k-craft");
    next.set(chk.ready || onlySend ? null : fixes[0] ?? null);
    const fresh = await v("CraftFacet", "craftRecipe", [r.id]);
    return h(
      "div.stack",
      h("div.row.between", h("b.pl-craft-title", `${BOOKS[n(r.book)]?.e} ${r.result.name}`), h("span.chip", { "data-tip": "craftRecipe: how often this recipe has been made" }, `made ${fresh.crafted}×`)),
      pieces.length > 1
        ? h(
            "div.row",
            h("span.kicker", `Which ${r.gear}`),
            pieces.map((p) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(p.gear.id === gearId), "data-tip": `Use piece #${p.gear.id} (rank ${p.gear.rank})`, onclick: () => ((pick.gear = n(p.gear.id)), SFX.play("select"), info.redraw()) }, `#${p.gear.id} · R${p.gear.rank}`)),
          )
        : null,
      chk.ready ? say(1, `Everything's on the anvil. Strike it and the ${r.gear ? r.gear : "inputs"} become${r.gear ? "s" : ""} ${product.title}!`) : h("div.row", short.length ? short : h("span.chip", "Something is missing")),
    );
  }));

  const strike = verb(
    "Strike the anvil",
    "craftMake(recipeId, gearId, heroId): burns or spends the inputs and delivers the result: an upgraded piece, a new piece, or potions",
    async () => {
      // what the player picked right now (the anvil's drawing may still be catching up)
      const B = await bench();
      const x = B.recipes.find((y) => n(y.r.id) === pick.recipe) ?? (cur && B.recipes.find((y) => y.r.id === cur.r.id));
      if (!x) throw refuse("Pick a recipe from the book first");
      const { r, gearId } = x;
      const heroId = B.heroId;
      const product = cur && cur.r.id === r.id ? cur.product : { icon: outIcon(r, B.itypes, B.slotByName), title: r.result.name, sub: "", rarity: "rare" };
      if (r.gear && !gearId) throw refuse(`This recipe takes ${aGear(r.gear)} from your bag: buy one at the General Store, or take one off at the Armory`);
      if (x.chk.sendShort > 0n) await ensureSend(r.cost.send); // short of SEND: deposit the difference from the wallet first
      const res = await tx("CraftFacet", "craftMake", [r.id, gearId, heroId], { label: `Crafts ${r.result.name}` });
      return { res, r, product, id: eventOf(res, "CraftCrafted")?.resultId };
    },
    {
      icon: "🔨", big: true, kind: "gold", fn: "CraftFacet.craftMake", xp: 35, quest: "item", sound: "cut", done: "Crafted",
      after: async ({ r, product, id }) => {
        animating = true;
        await hammerFx(stage, n(r.result.kind) === 2);
        animating = false;
        let p = product;
        if (n(r.result.kind) !== 2 && id) {
          const g = await v("EquipFacet", "equipGear", [id]).catch(() => null);
          if (g) p = { icon: gearEmoji(g.gear.slot), title: g.gear.name, sub: `${plus(g.gear.stat, g.gear.value)} · ${SLOTS[n(g.gear.slot)]?.name} · rank ${g.gear.rank}`, rarity: rarityOf(g.gear.rank) };
        }
        ctx.host("sendy", n(r.result.kind) === 2 ? `Bubble, bubble! ${p.title} for your potion belt.` : `${p.title}! ${n(r.result.kind) === 0 ? "One rank up" : "Fresh off the anvil"}. Wear it at the Armory.`);
        await reveal({ title: p.title, subtitle: p.sub, icon: p.icon, rarity: p.rarity, note: n(r.result.kind) === 2 ? "On your potion belt now" : "In your bag: wear it at the Armory" });
        views.anvil?.redraw();
      },
    },
  );
  strike.setAttribute("data-step", "k-craft");
  strikeRef.el = strike;
  const next = nextStep("k-craft");
  return station({
    icon: "⚒️",
    title: "The anvil",
    desc: "The recipe you picked, with every input it takes. Green inputs are ready; red ones tell you where to get them. When all are green, strike.",
    wide: true,
    glow: true,
    children: [stage, info],
    actions: [strike, next],
  });
}

/** Inputs slide onto the anvil (or into the pot), three blows (or stirs), a flash: the result is born. */
async function hammerFx(stage, brew = false) {
  const block = stage.querySelector(".pl-craft-block");
  const out = stage.querySelector(".pl-craft-out");
  if (!block) return;
  if (!reducedMotion()) {
    const b = block.getBoundingClientRect();
    await Promise.all(
      [...stage.querySelectorAll(".pl-craft-in")].map((el, i) => {
        const a = el.getBoundingClientRect();
        return el.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(.3)`, opacity: 0 }], { duration: 480 + i * 90, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" }).finished.catch(() => {});
      }),
    );
    const hammer = stage.querySelector(".pl-craft-hammer");
    for (let k = 0; k < 3; k++) {
      await hammer?.animate([{ transform: "rotate(-55deg) translateY(-10px)" }, { transform: "rotate(10deg) translateY(4px)" }], { duration: 170, easing: "cubic-bezier(.6,0,.9,.4)" }).finished.catch(() => {});
      SFX.play(brew ? "tap" : "hit");
      shake(stage, brew ? 3 : 7 + k * 3, 200);
      burst(block, { kind: brew ? "magic" : "sparks", count: 18 + k * 10 });
      floatText(block, (brew ? ["Blub!", "Blub!", "POP!"] : ["CLANG!", "CLANG!", "SHING!"])[k], { kind: k === 2 ? "crit" : "info", big: k === 2 });
      await sleep(120);
    }
  }
  flash("rgba(255,179,64,.35)", 300);
  burst(out ?? block, { kind: "stars", count: 40 });
  out?.classList.add("is-born");
  SFX.play("powerup");
  await sleep(reducedMotion() ? 0 : 350);
}

// --- the apprentice bench: one of the cast forges too -------------------------------------------------------
function apprentice() {
  let who = 1;
  const chatter = h("div", say(1, "Want to see how I do it? Pick a smith and I'll fetch them."));
  const picker = castPicker({ value: who, skip: [0], onPick: (i) => (who = i), label: "Smith" });
  return station({
    icon: "🧑‍🏭",
    title: "The apprentice bench",
    desc: "The cast craft with their own SEND. The smith buys the piece a Basic recipe takes, then strikes the anvil for an upgrade.",
    children: [chatter, picker],
    actions: [
      verb("Show me how", "The smith picks a Basic recipe, buys its gear with shopBuy if they have none, then calls craftMake: their SEND goes into the Kingdom pot", async () => {
        const i = who;
        const a = C.accounts[i];
        const basics = [...(await v("CraftFacet", "craftRecipes"))].filter((r) => n(r.book) === 0 && r.active && r.gear);
        if (!basics.length) throw refuse("The Basic book has no open recipe");
        const r = basics[Math.floor(Math.random() * basics.length)];
        let piece = [...(await v("EquipFacet", "equipGearOf", [a]))].find((x) => x.gear.name === r.gear);
        if (!piece) {
          const offer = [...(await v("ShopFacet", "shopOffers"))].find((o) => n(o.offer.kind) === 0 && o.offer.active && o.name === r.gear);
          if (!offer) throw refuse(`Nobody sells ${aGear(r.gear)}, so ${CAST[i].name()} can't make ${r.result.name}`);
          await castFund(i, offer.offer.price + r.cost.send);
          await castTx(i, "ShopFacet", "shopBuy", [offer.offer.id, 1n, offer.offer.price], { label: `buys ${aGear(r.gear)}` });
          piece = [...(await v("EquipFacet", "equipGearOf", [a]))].find((x) => x.gear.name === r.gear);
        } else await castFund(i, r.cost.send);
        await castTx(i, "CraftFacet", "craftMake", [r.id, piece.gear.id, 0n], { label: `crafts ${r.result.name}` });
        return { i, r };
      }, {
        icon: "🔨", kind: "ghost", fn: "CraftFacet.craftMake", xp: 10, sound: "cut", done: "Your apprentice crafted something",
        after: ({ i, r }, b) => {
          clear(chatter, say(i, `There: one ${r.result.name}, fresh off the anvil. ${whole(r.cost.send)} SEND into the pot.`));
          burst(b, { kind: "sparks", count: 24 });
        },
      }),
    ],
  });
}

// --- the master's ledger: open and close recipes (owner) ----------------------------------------------
function masterLedger() {
  const which = h("select", { "aria-label": "Recipe", "data-tip": "Which recipe to open or close (craftCount, craftAt)" });
  let rs = [];
  const toggle = verb("Close it", "craftSetActive(recipeId, active): closes the picked recipe, or reopens a closed one. Owner only.", () => {
    const r = rs.find((x) => String(x.id) === which.value);
    if (!r) throw refuse("The recipe book is empty");
    return tx("CraftAdminFacet", "craftSetActive", [r.id, !r.active]).then((res) => ({ res, r }));
  }, { icon: "🔒", kind: "ghost", fn: "CraftAdminFacet.craftSetActive", xp: 8, sound: "close", done: "Recipe switched", after: ({ r }, b) => floatText(b, r.active ? `${r.result.name} closed` : `${r.result.name} reopened`, { kind: "info" }) });
  const label = () => {
    const r = rs.find((x) => String(x.id) === which.value);
    toggle.querySelector(".verb-label").textContent = !r ? "Close it" : r.active ? `Close ${r.result.name}` : `Reopen ${r.result.name}`;
    toggle.querySelector(".verb-icon").textContent = r && !r.active ? "🔓" : "🔒";
  };
  which.addEventListener("change", label);
  const body = live(async () => {
    const count = n(await v("CraftFacet", "craftCount"));
    rs = await Promise.all(Array.from({ length: count }, (_, i) => v("CraftFacet", "craftAt", [BigInt(i)])));
    const keepV = which.value;
    clear(which, rs.map((r) => h("option", { value: String(r.id) }, `${BOOKS[n(r.book)]?.e} #${r.id} ${r.result.name}${r.active ? "" : " (closed)"}`)));
    which.value = rs.some((r) => String(r.id) === keepV) ? keepV : String(rs[0]?.id ?? "");
    label();
    return h("p.dim", `${rs.filter((r) => r.active).length} of ${rs.length} recipes are open.`);
  });
  return station({ icon: "🗝️", title: "The master's ledger", desc: "Every recipe in order. Pick one to close it, or open it again.", tags: [ownerTag()], children: [body, h("label.field", "Recipe", which)], actions: [toggle] });
}

// --- the recipe writer: new recipes (owner) ------------------------------------------------------------
const PRESETS = [
  { label: "📘 Basic: Leather Pants → Studded Pants (+3 agility) for 12,000 SEND", book: 0, gear: "Leather Pants", send: 12000, kind: 0, slot: 4, stat: 2, value: 3, name: "Studded Pants" },
  { label: "🔮 Mana: brew a Mana Potion for 3 mana and 1,000 SEND", book: 1, gear: "", send: 1000, mana: 3, kind: 2, itemName: "Mana Potion", amount: 1, name: "Brew Mana Potion" },
  { label: "📕 Advanced: Wizard Hat + 1 Gravity Orb → Archmage Hat (+6 magic)", book: 2, gear: "Wizard Hat", treasureName: "Gravity Orb", tAmt: 1, kind: 0, slot: 0, stat: 3, value: 6, name: "Archmage Hat" },
];
function recipeWriter() {
  const preset = h("select", { "aria-label": "Recipe", "data-tip": "Start from one of these, then adjust it" }, PRESETS.map((p, i) => h("option", { value: String(i) }, p.label)));
  const name = h("input", { type: "text", "aria-label": "Result name", "data-tip": "What the result is called" });
  const gear = h("input", { type: "text", "aria-label": "Takes gear named", "data-tip": "The exact gear name the recipe takes (empty: none)" });
  const send = h("input", { type: "number", min: 0, step: "any", "aria-label": "SEND cost", "data-tip": "SEND it costs, paid into the Kingdom pot" });
  const value = h("input", { type: "number", min: 0, step: 1, "aria-label": "New value", "data-tip": "An upgrade's new value" });
  const fill = () => {
    const p = PRESETS[Number(preset.value)];
    name.value = p.name;
    gear.value = p.gear;
    send.value = String(p.send ?? 0);
    value.value = String(p.value ?? 0);
  };
  preset.addEventListener("change", fill);
  fill();
  return station({
    icon: "📜",
    title: "The recipe writer",
    desc: "Write a new recipe into one of the books. The book decides what it may cost: Basic takes SEND, Mana takes mana, Advanced takes a treasure.",
    tags: [ownerTag()],
    children: [h("label.field", "Start from", preset), h("div.pl-craft-form", h("label.field", "Result name", name), h("label.field", "Takes gear", gear), h("label.field", "SEND", send), h("label.field", "New value", value))],
    actions: [
      verb("Write it in the book", "craftCreate(book, gear, cost, result): adds the recipe. Owner only.", async () => {
        const p = PRESETS[Number(preset.value)];
        const [tlist, items] = await Promise.all([P.world.modules.treasure ? v("TreasureFacet", "treasureSchemas") : [], P.world.modules.equip ? v("EquipAdminFacet", "equipItems") : []]);
        const tId = p.treasureName ? n([...tlist].find((t) => t.name === p.treasureName)?.id) : 0;
        const iId = p.itemName ? n([...items].find((x) => x.item.name === p.itemName)?.item.id) : 0;
        const s = Number(send.value) || 0;
        const cost = { send: BigInt(Math.round(s * 1e6)) * 10n ** 12n, mana: BigInt(p.mana ?? 0), treasureId: BigInt(tId), treasureAmount: BigInt(p.tAmt ?? 0), itemId: 0n, itemAmount: 0n };
        const result = { kind: BigInt(p.kind), ref: BigInt(p.kind === 2 ? iId : 0), amount: BigInt(p.amount ?? 0), slot: BigInt(p.slot ?? 0), stat: BigInt(p.stat ?? 0), value: BigInt(Math.max(0, Math.floor(Number(value.value) || 0))), name: name.value.trim(), uri: "" };
        return tx("CraftAdminFacet", "craftCreate", [BigInt(p.book), gear.value.trim(), cost, result]);
      }, {
        icon: "✍️", kind: "gold", fn: "CraftAdminFacet.craftCreate", xp: 25, sound: "cut", done: "Recipe written",
        after: () => reveal({ title: name.value.trim(), subtitle: `A new ${BOOKS[PRESETS[Number(preset.value)].book].name} recipe`, icon: "📜", rarity: "rare", note: "Find it in the recipe book" }),
      }),
    ],
  });
}
