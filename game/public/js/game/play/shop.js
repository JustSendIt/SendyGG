// The General Store: Farmer Send's counter. Gear and potions for SEND, and
// every SEND spent here goes into the Kingdom pot that pays quests and monsters.
//   The counter       the shelf of offers, a quote, and the till (shopBuy)
//   The potion belt   drink a potion on your hero (shopUsePotion, shopPotionPreview)
//   Farmer Send's till    the shop's takings and the pot, and customers from the cast
//   Owner's desk      (collapsed) the stockroom: new offers, prices, open and closed
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { NET } from "../../chain.js";
import { me } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, live, refuse } from "../../screens/kit.js";
import { ensureSend } from "../../screens/farms/common.js";
import { burst, countUp, flyTo, floatText, pulse } from "../../engine/juice.js";
import { SFX } from "../../sfx.js";
import { castPicker, grid, meter, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { EFFECTS, GEAR_STATS, SLOTS, active, castFund, castTx, classOf, gearEmoji, isOwnerAddr, itemEmoji, n, tx, v } from "../../screens/kingdom/common.js";
import { sendShort } from "./hero.js";

const openFaucet = () => import("../../engine/hud.js").then((m) => m.openSheet("wallet"));

const GEAR = 0;
const SEND = 10n ** 18n;
const UNLIMITED = 10n ** 30n;
const statIcon = ["💪", "❤️", "🏃", "✨", "🛡️", "🔮", "🍀"];
const isGear = (o) => n(o.offer.kind) === GEAR;
const iconOf = (o) => (isGear(o) ? gearEmoji(o.slot) : itemEmoji(o.effect));
/** What it does, from the chain's numbers. */
const effectOf = (o) => (isGear(o) ? `+${o.value} ${statIcon[n(o.stat)]} ${GEAR_STATS[n(o.stat)]} · ${SLOTS[n(o.slot)]?.name}` : n(o.effect) ? `${EFFECTS[n(o.effect)]} ${o.value}` : "a crafting material");
/** Rarity from the size of its effect: a bigger bonus is a rarer find. */
const rarityOf = (o) => (isGear(o) ? (n(o.value) >= 3 ? "epic" : n(o.value) >= 2 ? "rare" : "common") : n(o.value) >= 20 ? "epic" : "common");
const whole = (wei) => fmtSend(wei, 0).replace(" SEND", "");
const ownerTag = () =>
  isOwnerAddr()
    ? { text: "👑 You hold the crown", kind: "gold", tip: "You own the diamond, so the stockroom answers to you" }
    : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may stock the shelf. Try anyway: the contract refuses." };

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
    "details.station.station-wide.pl-shop-desk",
    h(
      "summary",
      { "data-tip": "The owner-only levers of the General Store: stock, prices, open and closed" },
      h("span.pl-shop-desk-title", "👑 Owner's desk"),
      h("small", isOwnerAddr() ? "You hold the crown: the stockroom" : "Only the diamond's owner may use these. Try anyway: the contract refuses."),
    ),
    h("div.play-grid", stations),
  );
}

// The offer on the counter, and how many.
const sel = { offer: 0, qty: 1 };
let wanted = null; // what a signpost elsewhere sent the player here to buy (by name)

export default {
  hostWho: 5,
  host: async () => {
    const [pot, stats] = await Promise.all([v("ShopFacet", "shopPotBalance").catch(() => 0n), v("ShopFacet", "shopStats").catch(() => [0n, 0n])]);
    return `Howdy! Everything on my shelf is priced in SEND, and every coin goes straight into the Kingdom pot. It holds ${whole(pot)} SEND right now; folks have spent ${whole(stats[0])} here so far.`;
  },
  intro: [
    { who: 5, text: "Farmer Send. I run the General Store: helmets, swords, boots, potions. Honest prices, all in SEND." },
    { who: 5, text: "When you buy, your SEND goes into the Kingdom pot. That's the same pot that pays heroes for quests and monster kills, so shopping keeps the whole of Sendy Universe turning." },
    { act: "point", text: "Gear lands in your bag; put it on at the Armory. Potions go on your belt: drink one here when your hero's hurt." },
  ],

  /** The badge: a hurt hero with a healing potion to drink right now. */
  async ready() {
    const { hero } = await active();
    if (!hero) return null;
    const [items, held] = await Promise.all([v("EquipAdminFacet", "equipItems"), v("EquipAdminFacet", "equipItemBalancesOf", [me()])]);
    const heal = [...items].findIndex((x, i) => n(x.item.effect) === 1 && (held[i] ?? 0n) > 0n);
    if (hero.currentHealth < hero.health && heal >= 0 && n(hero.status) === 0) return { count: 1, text: `${hero.name} is hurt (${hero.currentHealth}/${hero.health}): drink a ${items[heal].item.name}` };
    return null;
  },

  play(root, ctx) {
    wanted = ctx.picked?.() ?? null;
    useCss("css/play/shop.css");
    const g = grid(counter(ctx), belt(ctx), till(), ownerDesk(stockroom()));
    g.classList.add("pl-shop-grid");
    root.append(g);
  },
};

// --- the counter: the shelf, the quote and the buy ---------------------------------------------------
function counter(ctx) {
  const qty = h("input", { type: "number", min: 1, step: 1, value: String(sel.qty), "aria-label": "How many", "data-tip": "How many to buy (gear: at most 20 pieces at once)" });
  const quote = h("div.pl-shop-quote", { "aria-live": "polite" });
  const till = h("div.pl-shop-tillbox", { "aria-hidden": "true" }, "🪙");
  const bagIcon = h("div.pl-shop-bag", { "data-tip": "Your bag: gear pieces and potions you hold" }, h("span", { "aria-hidden": "true" }, "🎒"), h("b.pl-shop-bag-n", "…"));
  const drawBag = async () => {
    try {
      const [bag, held] = await Promise.all([v("EquipFacet", "equipGearOf", [me()]), v("EquipAdminFacet", "equipItemBalancesOf", [me()])]);
      bagIcon.querySelector(".pl-shop-bag-n").textContent = String(bag.length + Number([...held].reduce((a, b) => a + b, 0n)));
    } catch {}
  };
  let asked = 0;
  const requote = async () => {
    if (!sel.offer) {
      lead(buy, false);
      next.set(null);
      return clear(quote);
    }
    const mine0 = ++asked; // only the latest quote is shown
    try {
      const q = BigInt(Math.max(1, Math.floor(Number(qty.value) || 1)));
      const [[cost, ok], mine] = await Promise.all([v("ShopFacet", "shopQuote", [BigInt(sel.offer), q]), v("LedgerFacet", "balanceOf", [me(), 2n])]);
      // on the testnet a wallet can run dry too: then the faucet comes first
      const dry = ok && NET.testnet && mine < cost && (await sendShort(cost));
      if (mine0 !== asked) return;
      // the lead: buy whenever the shelf can sell it; a short vault is topped up from the wallet in the same press
      lead(buy, ok && !dry, "k-shop");
      next.set(dry ? { icon: "🚰", label: "Get test $SEND from the faucet first →", tip: "Your vault and wallet hold less than this costs: the wallet sheet's faucet drips stand-in $SEND once a day (SendFaucet.drip)", go: openFaucet } : null);
      clear(
        quote,
        h("span.pl-shop-total", { "data-tip": "shopQuote(offerId, quantity): the price the shop will charge" }, `${whole(cost)} SEND`),
        h(`span.chip.${!ok || dry ? "red" : mine < cost ? "gold" : "green"}`, !ok ? (q > 20n ? "Too many: gear sells at most 20 at a time" : "Not that many left") : dry ? `Your vault and wallet hold less than ${whole(cost)} SEND` : mine < cost ? `Your vault has ${whole(mine)} SEND: the rest comes in from your wallet` : "You can afford it"),
      );
    } catch {
      clear(quote);
    }
  };
  qty.addEventListener("input", () => ((sel.qty = Math.max(1, Math.floor(Number(qty.value) || 1))), requote()));
  const step = (d) => {
    qty.value = String(Math.max(1, Math.min(99, (Math.floor(Number(qty.value)) || 1) + d)));
    sel.qty = Number(qty.value);
    SFX.play("tap");
    requote();
  };

  const shelf = live(async () => {
    const offers = [...(await v("ShopFacet", "shopOffers"))];
    const open = offers.filter((o) => o.offer.active);
    if (wanted) {
      const w = open.find((o) => o.name === wanted);
      if (w) sel.offer = n(w.offer.id);
      wanted = null;
    }
    if (!open.some((o) => n(o.offer.id) === sel.offer)) sel.offer = n(open[0]?.offer.id ?? 0);
    requote();
    drawBag();
    if (!open.length) return h("p.dim", "The shelf is bare. The owner stocks it in the stockroom.");
    const o = open.find((x) => n(x.offer.id) === sel.offer);
    const soldOut = o && o.available < UNLIMITED && o.available === 0n;
    return h(
      "div.pl-shop-counter",
      h(
        "div.loot-grid.pl-shop-shelf",
        open.map((x) => {
          const t = tile({
            icon: iconOf(x),
            title: x.name,
            sub: `${whole(x.offer.price)} SEND`,
            rarity: rarityOf(x),
            selected: n(x.offer.id) === sel.offer,
            badge: x.available < UNLIMITED && x.available <= 25n ? (x.available === 0n ? "sold out" : `${x.available} left`) : null,
            tip: `${x.name}: ${effectOf(x)}, ${fmtSend(x.offer.price, 0)} each, ${x.offer.sold} sold (shopOffers). Click to put it on the counter.`,
            onclick: (e) => {
              sel.offer = n(x.offer.id);
              SFX.play("select");
              // answer at once: light the tile and quote it; the counter top follows
              e.currentTarget.parentElement?.querySelectorAll(".loot").forEach((el) => (el.classList.toggle("selected", el === e.currentTarget), el.setAttribute("aria-pressed", String(el === e.currentTarget))));
              requote();
              shelf.redraw();
            },
          });
          t.dataset.offer = String(x.offer.id);
          return t;
        }),
      ),
      o
        ? h(
            "div.pl-shop-top",
            h(`div.pl-shop-hero-item.rarity-${rarityOf(o)}`, { "aria-hidden": "true" }, iconOf(o)),
            h(
              "div.pl-shop-detail",
              h("b.pl-shop-name", o.name),
              h("span.pl-shop-effect", effectOf(o)),
              h("div.row", h("span.chip.gold", { "data-tip": "Price per unit, in SEND" }, `🪙 ${whole(o.offer.price)} each`), h("span.chip", { "data-tip": "Sold so far, and what's left (a design's supply caps gear)" }, o.available < UNLIMITED ? `${o.available} left · ${o.offer.sold} sold` : `${o.offer.sold} sold`), soldOut ? h("span.chip.red", "sold out") : null),
              isGear(o) ? h("small.dim", "Gear goes to your bag: put it on at the Armory.") : n(o.effect) ? h("small.dim", "Potions go on your belt: drink one below.") : h("small.dim", "A crafting material for the Blacksmith."),
            ),
          )
        : null,
    );
  });

  const buy = verb(
    "Buy",
    "shopBuy(offerId, quantity, maxCost): pays the SEND into the Kingdom pot, never more than the quote you saw, and hands you the goods (gear pieces mint fresh; items stack). If your vault is short, the difference is deposited from your wallet first (approve + ledgerDepositSend).",
    async () => {
      if (!sel.offer) throw refuse("Pick something on the shelf first");
      const q = BigInt(Math.max(1, Math.floor(Number(qty.value) || 1)));
      const o = await v("ShopFacet", "shopOffer", [BigInt(sel.offer)]);
      const [quoted] = await v("ShopFacet", "shopQuote", [BigInt(sel.offer), q]);
      await ensureSend(quoted);
      const r = await tx("ShopFacet", "shopBuy", [BigInt(sel.offer), q, quoted], { label: `Buys ${q} × ${o.name}` }); // (at most the quote: a price raised since reverts)
      return { r, o, q, cost: eventOf(r, "ShopBought")?.cost ?? o.offer.price * q };
    },
    {
      icon: "🛒", big: true, kind: "gold", fn: "ShopFacet.shopBuy", xp: 25, quest: "item", sound: "coin", done: "Bought",
      after: async ({ o, q, cost }, b) => {
        const hud = document.querySelector("#hud-send");
        floatText(hud ?? b, `−${whole(cost)}`, { kind: "loss" });
        await flyTo(hud ?? b, till, { icon: "🪙", count: 9, ms: 700 });
        burst(till, { kind: "coins", count: 22 });
        const card = document.querySelector(`.pl-shop-shelf [data-offer="${o.offer.id}"]`) ?? b;
        await flyTo(card, bagIcon, { icon: iconOf(o), count: Math.min(5, Number(q)), ms: 650 });
        burst(bagIcon, { kind: "sparks", count: 16 });
        floatText(bagIcon, `+${q} ${o.name}`, { kind: "gain" });
        drawBag();
        const pot = await v("ShopFacet", "shopPotBalance").catch(() => null);
        ctx.host(5, `${q > 1n ? `${q} × ${o.name}` : `A fine ${o.name}`} for ${whole(cost)} SEND. Into the pot it goes${pot != null ? `: the Kingdom pot holds ${whole(pot)} SEND now` : ""}. ${isGear(o) ? "Wear it in good health at the Armoury!" : "Drink up when you need it."}`);
        document.querySelector(".pl-shop-pot")?.redraw?.();
      },
    },
  );
  const next = nextStep("k-shop");
  return station({
    icon: "🛒",
    title: "The counter",
    desc: "Pick something off the shelf, choose how many, and pay. Every SEND you spend here fills the Kingdom pot.",
    wide: true,
    glow: true,
    children: [shelf, h("div.pl-shop-paybar", h("div.pl-shop-stepper", h("button.chip.btnlike", { type: "button", "data-tip": "One fewer", "aria-label": "One fewer", onclick: () => step(-1) }, "−"), h("label.field", "How many", qty), h("button.chip.btnlike", { type: "button", "data-tip": "One more", "aria-label": "One more", onclick: () => step(1) }, "+")), quote, till, bagIcon)],
    actions: [buy, next],
  });
}

// --- the potion belt: drink on your hero -------------------------------------------------------------
function belt(ctx) {
  const meters = h("div.pl-shop-meters");
  const body = live(async () => {
    const { hero } = await active();
    if (!hero) {
      clear(meters);
      return h("div.stack", say(5, "Potions need a hero to drink 'em. The Hero Hall mints one."), h("button.btn.btn-gold", { type: "button", "data-tip": "Walk to the Hero Hall, where heroes are minted", onclick: () => ctx.go("hero") }, "🦸 To the Hero Hall"));
    }
    clear(
      meters,
      h("div.row", h("b", `${classOf(hero).emoji} ${hero.name}`), h("span.dim", `Lv ${hero.level}`)),
      meter({ label: "Health", icon: "❤️", value: hero.currentHealth, max: hero.health, kind: "hp", tip: "Current health of max health" }),
      meter({ label: "Mana", icon: "🔮", value: hero.mana, max: hero.maxMana, kind: "mp", tip: "Mana of max mana" }),
    );
    const [items, held] = await Promise.all([v("EquipAdminFacet", "equipItems"), v("EquipAdminFacet", "equipItemBalancesOf", [me()])]);
    const potions = [...items].map((x, i) => ({ x, have: held[i] ?? 0n })).filter((p) => n(p.x.item.effect) > 0 && p.have > 0n);
    if (!potions.length) return h("p.dim", "Your belt is empty. Health and Mana Potions are on the shelf; the Blacksmith brews greater ones.");
    const previews = await Promise.all(potions.map((p) => v("ShopFacet", "shopPotionPreview", [BigInt(hero.id), p.x.item.id])));
    return h(
      "div.pl-shop-potions",
      potions.map((p, i) => {
        const heal = n(p.x.item.effect) === 1;
        const now = heal ? hero.currentHealth : hero.mana;
        const max = heal ? hero.health : hero.maxMana;
        const to = n(previews[i]);
        return h(
          `div.pl-shop-potion.${heal ? "is-heal" : "is-mana"}`,
          h("span.pl-shop-potion-icon", { "aria-hidden": "true" }, itemEmoji(p.x.item.effect)),
          h("div", h("b", `${p.x.item.name} ×${p.have}`), h("div.dim", { "data-tip": "shopPotionPreview: what drinking one would leave your hero at" }, to === now ? `${heal ? "Health" : "Mana"} is full (${now}/${max}): it would still be used up` : `${heal ? "❤️" : "🔮"} ${now} → ${to} of ${max}`)),
          verb("Drink", `shopUsePotion(heroId, itemId): ${hero.name} drinks one ${p.x.item.name}, restoring up to ${p.x.item.value} ${heal ? "health" : "mana"} (never above the max)`, async () => {
            const r = await tx("ShopFacet", "shopUsePotion", [BigInt(hero.id), p.x.item.id], { label: `${hero.name} drinks ${p.x.item.name}` });
            return { r, to: eventOf(r, "ShopPotionUsed")?.restoredTo ?? to, from: now, heal };
          }, {
            icon: "🧪", kind: heal ? "danger" : "ice", fn: "ShopFacet.shopUsePotion", xp: 15, sound: "powerup", done: `${hero.name} drank it`,
            after: ({ to: t, from, heal: hl }, b) => {
              burst(meters, { kind: hl ? "hearts" : "magic", count: 26 });
              floatText(meters, `+${Number(t) - from} ${hl ? "❤️" : "🔮"}`, { kind: "heal", big: true });
              pulse(b);
            },
          }),
        );
      }),
    );
  });
  return station({ icon: "🧪", title: "The potion belt", desc: "Drink a potion on your active hero, right here at the counter. The hero must be idle.", children: [meters, body] });
}

// --- Farmer Send's till: the takings, the pot, and customers ---------------------------------------------------
function till() {
  let who = 7;
  const chatter = h("div.pl-shop-chatter", say(5, "Slow day. Send me a customer?"));
  let lastPot = null;
  const board = live(async () => {
    const [[paid, drunk], pot, count] = await Promise.all([v("ShopFacet", "shopStats"), v("ShopFacet", "shopPotBalance"), v("ShopFacet", "shopCount")]);
    const potStat = stat({ label: "Kingdom pot", value: whole(pot), unit: "SEND", icon: "🏺", kind: "gold", tip: "shopPotBalance: the pot that pays quest and monster rewards" });
    if (lastPot !== null && pot !== lastPot) {
      const el = potStat.querySelector(".stat-value");
      const t = el.firstChild;
      countUp({ set textContent(s) { t.textContent = s; } }, Number(lastPot / SEND), Number(pot / SEND), { ms: 900 });
      setTimeout(() => pulse(potStat, 1.08), 50);
    }
    lastPot = pot;
    return h("div.pl-shop-stats", potStat, stat({ label: "Spent here", value: whole(paid), unit: "SEND", icon: "🧾", tip: "shopStats: every SEND ever paid at the shop" }), stat({ label: "Potions drunk", value: String(drunk), icon: "🧪", tip: "shopStats: potions used on heroes" }), stat({ label: "Offers", value: String(count), icon: "🏷️", tip: "shopCount: offers ever stocked, open or closed" }));
  });
  board.classList.add("pl-shop-pot");
  const picker = castPicker({ value: who, skip: [0], onPick: (i) => (who = i), label: "Customer" });
  return station({
    icon: "🧾",
    title: "Farmer Send's till",
    desc: "The shop's takings and the pot they feed. Send one of the cast up to the counter and watch the pot grow.",
    children: [board, chatter, picker],
    actions: [
      verb("Serve a customer", "The customer picks something they can use and calls shopBuy with their own SEND (moving some from their wallet into the vault first if they need to)", async () => {
        const i = who;
        const open = [...(await v("ShopFacet", "shopOffers"))].filter((o) => o.offer.active && (o.available >= UNLIMITED || o.available > 0n));
        if (!open.length) throw refuse("The shelf is bare");
        const o = open[Math.floor(Math.random() * open.length)];
        await castFund(i, o.offer.price);
        const r = await castTx(i, "ShopFacet", "shopBuy", [o.offer.id, 1n, o.offer.price], { label: `buys a ${o.name}` });
        return { r, o, i };
      }, {
        icon: "🙋", kind: "ghost", fn: "ShopFacet.shopBuy", xp: 10, sound: "coin", done: "A customer bought something",
        after: ({ o, i }, b) => {
          clear(chatter, say(i, `One ${o.name}, please. Here's ${whole(o.offer.price)} SEND.`));
          burst(b, { kind: "coins", count: 18 });
        },
      }),
    ],
  });
}

// --- the stockroom: the owner's shelf -----------------------------------------------------------------
function stockroom() {
  const kind = h("select", { "aria-label": "Sells", "data-tip": "A gear design (each sale mints a fresh piece) or an item type (stacks)" }, h("option", { value: "0" }, "🗡️ Gear design"), h("option", { value: "1" }, "🧪 Item"));
  const ref = h("select", { "aria-label": "What", "data-tip": "Which design or item type to sell" });
  const price = h("input", { type: "number", min: 0, step: "any", value: "25000", "aria-label": "Price in SEND", "data-tip": "SEND per unit, above 0 (the shop refuses a free offer)" });
  const which = h("select", { "aria-label": "Offer", "data-tip": "Which offer to reprice, open or close (shopOffer loads its price)" });
  const reprice = h("input", { type: "number", min: 0, step: "any", value: "", "aria-label": "New price in SEND", "data-tip": "Its new price per unit, in SEND" });
  const wei = (input, label) => {
    const x = Number(input.value);
    if (!Number.isFinite(x) || x <= 0) throw refuse(`${label}: a price above 0`);
    return BigInt(Math.round(x * 1e6)) * 10n ** 12n;
  };
  const fillRefs = async () => {
    // the catalogue lives in The Armoury's module: until it is built there is nothing to stock
    const list = await (kind.value === "0" ? v("EquipAdminFacet", "equipSchemas").then((xs) => [...xs].map((s) => [s.id, `${gearEmoji(s.slot)} ${s.name}`])) : v("EquipAdminFacet", "equipItems").then((xs) => [...xs].map((x) => [x.item.id, `${itemEmoji(x.item.effect)} ${x.item.name}`]))).catch(() => []);
    const keepV = ref.value;
    clear(ref, list.map(([id, label]) => h("option", { value: String(id) }, label)));
    if (list.some(([id]) => String(id) === keepV)) ref.value = keepV;
  };
  kind.addEventListener("change", fillRefs);
  const loadPrice = async () => {
    if (!which.value) return;
    const o = await v("ShopFacet", "shopOffer", [BigInt(which.value)]).catch(() => null);
    if (o) reprice.value = String(Number(o.offer.price / 10n ** 12n) / 1e6);
  };
  which.addEventListener("change", loadPrice);
  let offers = [];
  const toggle = verb("Close it", "shopUpdateOffer(offerId, price, active): takes the picked offer off the shelf at its price, or puts a closed one back. Owner only.", () => {
    const o = offers.find((x) => String(x.offer.id) === which.value);
    if (!o) throw refuse("Pick an offer first");
    return tx("ShopFacet", "shopUpdateOffer", [o.offer.id, o.offer.price, !o.offer.active]).then((r) => ({ r, o }));
  }, { icon: "🔒", kind: "ghost", fn: "ShopFacet.shopUpdateOffer", xp: 8, sound: "close", done: "Shelf changed", after: ({ o }, b) => floatText(b, o.offer.active ? `${o.name} is off the shelf` : `${o.name} is back`, { kind: "info" }) });
  const label = () => {
    const o = offers.find((x) => String(x.offer.id) === which.value);
    toggle.querySelector(".verb-label").textContent = !o ? "Close it" : o.offer.active ? `Take ${o.name} off the shelf` : `Put ${o.name} back`;
    toggle.querySelector(".verb-icon").textContent = o && !o.offer.active ? "🔓" : "🔒";
  };
  which.addEventListener("change", label);
  const list = live(async () => {
    const count = n(await v("ShopFacet", "shopCount"));
    offers = await Promise.all(Array.from({ length: count }, (_, i) => v("ShopFacet", "shopAt", [BigInt(i)])));
    const keepV = which.value;
    clear(which, offers.map((o) => h("option", { value: String(o.offer.id) }, `#${o.offer.id} ${o.name} · ${whole(o.offer.price)} SEND${o.offer.active ? "" : " (closed)"}`)));
    which.value = offers.some((o) => String(o.offer.id) === keepV) ? keepV : String(offers[0]?.offer.id ?? "");
    if (!reprice.value) loadPrice();
    label();
    fillRefs();
    return h("p.dim", `${offers.filter((o) => o.offer.active).length} of ${offers.length} offers are on the shelf.`);
  });
  const repriceVerb = verb("Reprice", "shopUpdateOffer(offerId, price, active): sets the offer's new price and keeps it open. Owner only.", () => tx("ShopFacet", "shopUpdateOffer", [BigInt(which.value || 0), wei(reprice, "New price"), true]), {
    icon: "🏷️", kind: "ghost", fn: ["ShopFacet.shopUpdateOffer", "ShopFacet.shopOffer"], xp: 12, sound: "success", done: "Repriced",
  });
  return station({
    icon: "📦",
    title: "The stockroom",
    desc: "Behind the counter: every offer ever stocked (shopCount, shopAt). Pick one to reprice it or take it off the shelf, or stock something new.",
    tags: [ownerTag()],
    children: [
      list,
      h("label.field", "Offer", which),
      h("div.station-actions", toggle),
      h("h4.pl-shop-h", "Change its price"),
      h("label.field", "New price (SEND)", reprice),
      h("div.station-actions", repriceVerb),
      h("h4.pl-shop-h", "Stock something new"),
      h("div.row", h("label.field", "Sells", kind), h("label.field", "What", ref), h("label.field", "Price (SEND)", price)),
    ],
    actions: [
      verb("Stock it", "shopCreateOffer(kind, ref, price): puts a gear design or an item on the shelf. Owner only.", () => tx("ShopFacet", "shopCreateOffer", [BigInt(kind.value), BigInt(ref.value || 0), wei(price, "Price")]), {
        icon: "📦", kind: "gold", fn: "ShopFacet.shopCreateOffer", xp: 20, sound: "cut", fx: "sparks", done: "New offer on the shelf",
      }),
    ],
  });
}

