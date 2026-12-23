// The Armoury: Sendy's dressing room for heroes. Seven gear slots on every
// hero, a bag of pieces, and the armourer's catalogue.
//   The dressing room    a paper doll: put gear on and take it off (equipPutOn, equipTakeOff)
//   Your bag             gear you hold, and the potions and materials in your satchel
//   The sparring yard    a rival gears up too, sent by the cast
//   The armoury ledger   every design, item and forged piece (the catalogue views)
//   Owner's desk         (collapsed) the owner's gear designs and item types
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { C, nameAddress, nameOf } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { clear, h } from "../../ui.js";
import { live, refuse } from "../../screens/kit.js";
import { burst, flyTo, floatText, pulse, reveal, shake } from "../../engine/juice.js";
import { SFX } from "../../sfx.js";
import { castPicker, grid, meter, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { EFFECTS, GEAR_STATS, SLOTS, active, castFund, castMint, castTx, classOf, gearEmoji, heroName, heroesOf, isOwnerAddr, itemEmoji, n, setActive, statusOf, tx, v } from "../../screens/kingdom/common.js";
import { sleep } from "../../helpers.js";

const RARITY = ["common", "common", "rare", "epic", "legendary"];
const rarityOf = (rank) => RARITY[Math.min(4, n(rank))] ?? "common";
/** Gear stat code → the hero field it raises, and its icon. */
const STAT = [
  { f: "strength", e: "💪", k: "Strength" },
  { f: "health", e: "❤️", k: "Max health" },
  { f: "agility", e: "🏃", k: "Agility" },
  { f: "magic", e: "✨", k: "Magic" },
  { f: "defense", e: "🛡️", k: "Defense" },
  { f: "maxMana", e: "🔮", k: "Max mana" },
  { f: "luck", e: "🍀", k: "Luck" },
];
const plus = (stat, value) => `+${value} ${STAT[n(stat)]?.e ?? ""} ${GEAR_STATS[n(stat)] ?? `stat ${stat}`}`;
const slotName = (s) => SLOTS[n(s)]?.name ?? `slot ${s}`;
const int = (input, label, min = 0) => {
  const x = Number(input.value);
  if (!Number.isFinite(x) || x < min || Math.floor(x) !== x) throw refuse(`${label}: a whole number of at least ${min}`);
  return BigInt(x);
};
const ownerTag = () =>
  isOwnerAddr()
    ? { text: "👑 You hold the crown", kind: "gold", tip: "You own the diamond, so the desk answers to you" }
    : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may change the catalog. Try anyway: the contract refuses." };

/** Makes a verb the lead (big, bright, the story's target) or a plain one. */
function lead(btn, on, step) {
  btn.classList.toggle("verb-big", on);
  btn.classList.toggle("btn-primary", on);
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
    "details.station.station-wide.pl-equip-desk",
    h(
      "summary",
      { "data-tip": "The owner-only levers of the Armory: gear designs and item types" },
      h("span.pl-equip-desk-title", "👑 Owner's desk"),
      h("small", isOwnerAddr() ? "You hold the crown: gear designs and item types" : "Only the diamond's owner may use these. Try anyway: the contract refuses."),
    ),
    h("div.play-grid", stations),
  );
}
/** Where a busy hero is, so the Armoury can send the player there. */
const BUSY_AT = { 1: ["train", "the Training Grounds"], 2: ["quest", "the Adventurers' Gate"], 3: ["train", "the Training Grounds"], 4: ["arena", "the Colosseum"], 5: ["quest", "the Adventurers' Gate"], 99: ["exchange", "the Hero Exchange"] };

// What the player has picked: a piece in the bag (to put on) or a worn piece (to take off).
const pick = { bag: 0, slot: -1 };
// The two live views that redraw each other when a pick changes.
const views = { doll: null, bag: null };
const repaint = () => (views.doll?.redraw(), views.bag?.redraw());

export default {
  hostWho: "sendy",
  host: async () => {
    const { hero } = await active().catch(() => ({}));
    if (!hero) return "No hero, no armor. Mint one at the Hero Hall and bring them here to suit up.";
    const worn = hero.gear.filter(Boolean).length;
    return worn === 7 ? `${hero.name} is wearing all seven slots. Looking sharp!` : `${hero.name} has ${7 - worn} empty slot${worn === 6 ? "" : "s"}. Pick a piece from the bag and click it on.`;
  },
  intro: [
    { act: "wave", text: "Welcome to the Armory! Every hero has seven slots: head, body, both hands, pants, feet and neck." },
    { act: "point", text: "Gear in your bag is a token in the ledger. Put it on with equipPutOn and it moves into the armory's escrow and adds its stat to your hero. Take it off and it comes back." },
    { act: "grin", text: "Health and mana gear raise the maximum only; rest or a potion fills it. And a hero must be idle to change." },
  ],

  /** The badge: a piece in the bag fits an empty slot on an idle hero. */
  async ready() {
    const [{ hero }, bag] = await Promise.all([active(), v("EquipFacet", "equipGearOf", [me()])]);
    if (!hero || n(hero.status) !== 0 || !bag.length) return null;
    const fits = [...bag].filter((x) => !hero.gear[n(x.gear.slot)]);
    return fits.length ? { count: fits.length, text: `${fits[0].gear.name} fits ${hero.name}'s empty ${slotName(fits[0].gear.slot).toLowerCase()} slot` } : null;
  },

  play(root, ctx) {
    useCss("css/play/equip.css");
    v("EquipFacet", "equipEscrow").then((a) => nameAddress(a, "🛡️ the armory's escrow")).catch(() => {});
    const g = grid(dressingRoom(ctx), bag(ctx), sparring(), ledger(), ownerDesk(desk(), register()));
    g.classList.add("pl-equip-grid");
    root.append(g);
  },
};

// --- the dressing room: the paper doll and the main verbs ------------------------------------------
function dressingRoom(ctx) {
  const heroRow = live(async () => {
    const { heroes, hero } = await active();
    if (!hero) return h("span");
    return heroes.length > 1
      ? h(
          "div.pl-equip-heroes",
          heroes.map((x) =>
            h("button.chip.btnlike", { type: "button", "aria-pressed": String(x.id === hero.id), "data-tip": `Dress ${x.name} (your active hero in every Kingdom building)`, onclick: () => ((pick.bag = 0), (pick.slot = -1), setActive(x.id), SFX.play("select")) }, `${classOf(x).emoji} ${x.name}`),
          ),
        )
      : h("span");
  });
  const preview = h("div.pl-equip-preview", { "aria-live": "polite" });
  // what the doll last drew, so a pick answers at once (the chain redraw follows)
  const last = { hero: null, bag: [], worn: null };
  const paintPreview = () => {
    const { hero, bag, worn } = last;
    if (!hero || !worn) return clear(preview);
    const sel = bag.find((x) => n(x.gear.id) === pick.bag);
    if (sel) {
      const target = n(sel.gear.slot);
      const st = STAT[n(sel.gear.stat)];
      const was = worn[target].gear;
      const now = Number(hero[st.f] ?? 0);
      const after = now + Number(sel.gear.value) - (n(was.id) && n(was.stat) === n(sel.gear.stat) ? Number(was.value) : 0);
      clear(preview, h("span.pl-equip-pv-icon", { "aria-hidden": "true" }, gearEmoji(sel.gear.slot)), h("div", h("b", `${sel.gear.name} → ${slotName(target)}`), h("div.dim", n(was.id) ? `Swaps out ${was.name}. ${st.k} ${now} → ${after}` : `${st.k} ${now} → ${after}`)));
    } else if (pick.slot >= 0 && n(worn[pick.slot].gear.id)) {
      const g = worn[pick.slot].gear;
      const st = STAT[n(g.stat)];
      clear(preview, h("span.pl-equip-pv-icon", { "aria-hidden": "true" }, gearEmoji(pick.slot)), h("div", h("b", `Take off ${g.name}`), h("div.dim", `${st.k} ${hero[st.f]} → ${Number(hero[st.f]) - Number(g.value)}; it goes back to your bag`)));
    } else clear(preview, h("p.dim", bag.length ? "Pick a piece in your bag, or a worn piece to take off." : "Your bag is empty. The General Store sells gear, and the Blacksmith makes more."));
  };
  const markPick = () => {
    const sel = last.bag.find((x) => n(x.gear.id) === pick.bag);
    const target = sel ? n(sel.gear.slot) : -1;
    views.doll?.querySelectorAll(".pl-equip-socket").forEach((el) => {
      const i = Number(el.dataset.slot);
      el.classList.toggle("is-target", i === target);
      el.classList.toggle("is-picked", i === pick.slot);
      el.setAttribute("aria-pressed", String(i === pick.slot));
    });
    views.bag?.querySelectorAll(".loot[data-gear]").forEach((el) => {
      const on = Number(el.dataset.gear) === pick.bag;
      el.classList.toggle("selected", on);
      el.setAttribute("aria-pressed", String(on));
    });
  };
  views.pickNow = () => (paintPreview(), markPick());
  const doll = (views.doll = live(async () => {
    const [{ hero }, bagList] = await Promise.all([active(), v("EquipFacet", "equipGearOf", [me()])]);
    if (!hero) {
      clear(preview);
      lead(putOn, false);
      takeOff.hidden = true;
      next.set({ icon: "🦸", label: "Mint a hero at the Hero Hall →", tip: "Gear needs a hero to wear it: heroes are minted at the Hero Hall", go: () => ctx.go("hero") });
      return h(
        "div.pl-equip-nohero",
        say(1, "You'll need a hero first. Mint one at the Hero Hall (heroMint), then come back to suit them up."),
        h("button.btn.btn-gold", { type: "button", "data-tip": "Walk to the Hero Hall, where heroes are minted", onclick: () => ctx.go("hero") }, "🦸 To the Hero Hall"),
      );
    }
    const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
    const bag = [...bagList];
    // keep the picks honest: a piece that left the bag, or a slot that emptied, is unpicked
    if (pick.bag && !bag.some((x) => n(x.gear.id) === pick.bag)) pick.bag = 0;
    if (pick.slot >= 0 && !n(worn[pick.slot].gear.id)) pick.slot = -1;
    if (!pick.bag && pick.slot < 0) {
      pick.bag = n((bag.find((x) => !n(worn[n(x.gear.slot)].gear.id)) ?? bag[0])?.gear.id ?? 0);
      if (pick.bag) setTimeout(markPick, 0); // the bag shows the default pick too
    }
    const sel = bag.find((x) => n(x.gear.id) === pick.bag);
    const target = sel ? n(sel.gear.slot) : -1;
    const idle = n(hero.status) === 0;
    const cls = classOf(hero);

    last.hero = hero;
    last.bag = bag;
    last.worn = worn;
    paintPreview();
    // the lead: put it on when that can work; else what to do first
    const away = BUSY_AT[n(hero.status)];
    takeOff.hidden = !hero.gear.some(Boolean);
    putOn.hidden = !bag.length;
    lead(putOn, idle && bag.length > 0, "k-equip");
    next.set(
      !idle
        ? { icon: statusOf(hero.status).e, label: `${hero.name} is ${statusOf(hero.status).t.toLowerCase()}: go to ${away?.[1] ?? "the map"} →`, tip: "Gear changes only while the hero is idle", go: () => ctx.go(away?.[0] ?? "map") }
        : !bag.length
          ? { icon: "🛒", label: "Shop for gear →", tip: "Your bag is empty: the General Store sells helmets, swords, boots and more for SEND", go: () => ctx.go("shop") }
          : null,
    );

    const socket = (i) => {
      const g = n(worn[i].gear.id) ? worn[i].gear : null;
      const s = SLOTS[i];
      return h(
        `button.pl-equip-socket.rarity-${g ? rarityOf(g.rank) : "none"}${g ? ".is-filled" : ""}${i === target ? ".is-target" : ""}${i === pick.slot ? ".is-picked" : ""}`,
        {
          type: "button",
          style: { gridArea: `s${i}` },
          "data-slot": String(i),
          "aria-pressed": String(i === pick.slot),
          "data-tip": g ? `${s.name}: ${g.name}, ${plus(g.stat, g.value)}, rank ${g.rank}. Click to pick it for taking off (equipGearOn).` : `${s.name}: empty${i === target ? `. ${sel.gear.name} goes here.` : ""}`,
          onclick: () => {
            if (g) {
              pick.slot = i;
              pick.bag = 0;
            } else {
              const fit = bag.find((x) => n(x.gear.slot) === i);
              if (fit) pick.bag = n(fit.gear.id);
              pick.slot = -1;
            }
            SFX.play("select");
            views.pickNow?.();
            repaint();
          },
        },
        h("span.pl-equip-socket-icon", { "aria-hidden": "true" }, g ? gearEmoji(i) : s.e),
        h("b.pl-equip-socket-name", g ? g.name : s.name),
        h("small.pl-equip-socket-sub", g ? plus(g.stat, g.value) : "empty"),
      );
    };
    return h(
      "div.pl-equip-room",
      h(
        "div.pl-equip-doll",
        SLOTS.map((_, i) => socket(i)),
        h(
          `div.pl-equip-hero.pl-equip-c${n(hero.heroClass)}`,
          { style: { gridArea: "hero" } },
          h("span.pl-equip-hero-face", { "aria-hidden": "true" }, cls.emoji),
          h("b.pl-equip-hero-name", hero.name),
          h("small", `Lv ${hero.level} ${cls.name}`),
          h(`span.chip.${idle ? "green" : "gold"}`, { "data-tip": "Gear changes only while the hero is idle" }, `${statusOf(hero.status).e} ${statusOf(hero.status).t}`),
        ),
      ),
      h(
        "div.pl-equip-sheet",
        meter({ label: "Health", icon: "❤️", value: hero.currentHealth, max: hero.health, kind: "hp", tip: "Current health of max health. Health gear raises the max; rest or a potion fills it." }),
        meter({ label: "Mana", icon: "🔮", value: hero.mana, max: hero.maxMana, kind: "mp", tip: "Mana of max mana. Mana gear raises the max." }),
        h(
          "div.pl-equip-stats",
          STAT.filter((s) => s.f !== "health" && s.f !== "maxMana").map((s) => {
            const bonus = SLOTS.reduce((a, _, i) => a + (n(worn[i].gear.id) && STAT[n(worn[i].gear.stat)].f === s.f ? Number(worn[i].gear.value) : 0), 0);
            return h("div.pl-equip-stat", { "data-stat": s.f, "data-tip": `${s.k}: ${hero[s.f]}${bonus ? `, of which gear gives +${bonus}` : ""}` }, h("span", { "aria-hidden": "true" }, s.e), h("small", s.k), h("b", String(hero[s.f])), bonus ? h("i.pl-equip-bonus", `+${bonus}`) : null);
          }),
        ),
        h("p.dim", `${hero.gear.filter(Boolean).length} of 7 slots filled${idle ? "" : ` · ${hero.name} is ${statusOf(hero.status).t.toLowerCase()}: gear can't change until idle`}`),
      ),
    );
  }));

  const putOn = verb(
    "Put it on",
    "equipPutOn(heroId, gearId): moves the piece from your bag into the armory's escrow and adds its stat to the hero. If the slot is taken, equipTakeOff runs first to swap it.",
    async () => {
      const { hero } = await active();
      if (!hero) throw refuse("You need a hero first: mint one at the Hero Hall");
      const bagList = [...(await v("EquipFacet", "equipGearOf", [me()]))];
      const piece = bagList.find((x) => n(x.gear.id) === pick.bag) ?? null;
      if (!piece) throw refuse(bagList.length ? "Pick a piece in your bag first" : "Your bag is empty: buy gear at the General Store");
      const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
      const was = worn[n(piece.gear.slot)].gear;
      if (n(was.id)) await tx("EquipFacet", "equipTakeOff", [BigInt(hero.id), was.id], { label: `Takes ${was.name} off ${hero.name}` });
      const r = await tx("EquipFacet", "equipPutOn", [BigInt(hero.id), piece.gear.id], { label: `Puts ${piece.gear.name} on ${hero.name}` });
      return { r, piece, hero, swapped: n(was.id) ? was : null };
    },
    {
      icon: "🧷", big: true, fn: "EquipFacet.equipPutOn", xp: 20, sound: "shield", done: "Equipped",
      after: async ({ piece, swapped, hero }, b) => {
        ctx.host("sendy", `Clank! ${piece.gear.name} fits ${hero.name} like it was made for them: ${plus(piece.gear.stat, piece.gear.value)}.${swapped ? ` ${swapped.name} went back in the bag.` : ""}`);
        pick.bag = 0;
        pick.slot = -1;
        await sleep(250);
        const slot = n(piece.gear.slot);
        const sock = document.querySelector(`.pl-equip-socket[data-slot="${slot}"]`);
        if (sock) await flyTo(b, sock, { icon: gearEmoji(slot), count: 1, ms: 650 });
        const s = document.querySelector(`.pl-equip-socket[data-slot="${slot}"]`);
        clank(s);
        const st = STAT[n(piece.gear.stat)];
        const statEl = document.querySelector(`.pl-equip-stat[data-stat="${st.f}"]`) ?? s;
        floatText(statEl, `+${piece.gear.value} ${st.e}`, { kind: "gain", big: true });
        if (swapped) floatText(b, `${swapped.name} → bag`, { kind: "info" });
      },
    },
  );
  const next = nextStep("k-equip");
  const takeOff = verb(
    "Take it off",
    "equipTakeOff(heroId, gearId): the piece leaves the hero, its stat comes off (health and mana are trimmed to the new max), and it returns to your bag",
    async () => {
      const { hero } = await active();
      if (!hero) throw refuse("You need a hero first");
      const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
      const i = pick.slot >= 0 ? pick.slot : worn.findIndex((x) => n(x.gear.id));
      if (i < 0 || !n(worn[i].gear.id)) throw refuse(`${hero.name} isn't wearing anything to take off`);
      const g = worn[i].gear;
      const r = await tx("EquipFacet", "equipTakeOff", [BigInt(hero.id), g.id], { label: `Takes ${g.name} off ${hero.name}` });
      return { r, g, slot: i, hero };
    },
    {
      icon: "🪝", kind: "ghost", fn: "EquipFacet.equipTakeOff", xp: 10, sound: "close", done: "Taken off",
      after: async ({ g, slot, hero }) => {
        ctx.host("sendy", `${g.name} is off and back in your bag. ${hero.name} loses ${plus(g.stat, g.value).replace("+", "")}.`);
        pick.slot = -1;
        const sock = document.querySelector(`.pl-equip-socket[data-slot="${slot}"]`);
        burst(sock, { kind: "smoke", count: 14 });
        floatText(sock, `−${g.value} ${STAT[n(g.stat)].e}`, { kind: "loss" });
        await sleep(300);
        const bagIcon = views.bag?.closest(".station")?.querySelector(".station-icon");
        if (bagIcon) flyTo(sock ?? document.body, bagIcon, { icon: gearEmoji(slot), count: 1, ms: 600 });
      },
    },
  );
  return station({
    icon: "🛡️",
    title: "The dressing room",
    desc: "Your hero in the middle, seven slots around. Pick a piece from the bag (its slot lights up) and put it on, or pick a worn piece to take it off.",
    wide: true,
    glow: true,
    children: [heroRow, doll, preview],
    actions: [putOn, next, takeOff],
  });
}

/** The clank: the socket bounces, sparks fly, the doll shakes. */
function clank(sock) {
  if (!sock) return;
  pulse(sock, 1.22);
  burst(sock, { kind: "sparks", count: 30 });
  shake(sock.closest(".pl-equip-doll") ?? sock, 6, 260);
  SFX.play("hit");
}

// --- the bag: gear you hold, and the satchel ---------------------------------------------------------------
function bag(ctx) {
  const bagEl = (views.bag = live(async () => {
    const [list, items, held] = await Promise.all([v("EquipFacet", "equipGearOf", [me()]), v("EquipAdminFacet", "equipItems"), v("EquipAdminFacet", "equipItemBalancesOf", [me()])]);
    const gear = [...list];
    const satchel = [...items].map((x, i) => ({ x, have: held[i] ?? 0n })).filter((r) => r.have > 0n);
    return h(
      "div.stack",
      gear.length
        ? h(
            "div.loot-grid",
            gear.map((x) => {
              const t = tile({
                icon: gearEmoji(x.gear.slot),
                title: x.gear.name,
                sub: `${plus(x.gear.stat, x.gear.value)} · ${slotName(x.gear.slot)}`,
                rarity: rarityOf(x.gear.rank),
                badge: n(x.gear.rank) > 1 ? `R${x.gear.rank}` : null,
                selected: pick.bag === n(x.gear.id),
                tip: `${x.gear.name}, piece #${x.gear.id}: ${plus(x.gear.stat, x.gear.value)} on the ${slotName(x.gear.slot).toLowerCase()}, rank ${x.gear.rank} (equipGearOf). Click to pick it.`,
                onclick: () => {
                  pick.bag = n(x.gear.id);
                  pick.slot = -1;
                  SFX.play("select");
                  views.pickNow?.();
                  repaint();
                },
              });
              t.dataset.gear = String(x.gear.id);
              return t;
            }),
          )
        : h("div.stack", say(5, "Bag's empty, friend. My General Store has helmets, swords and the rest, all for SEND."), h("button.btn.btn-gold", { type: "button", "data-tip": "Walk to the General Store, where gear sells for SEND", onclick: () => ctx.go("shop") }, "🛒 To the General Store")),
      h("h4.pl-equip-h", "🧪 Satchel"),
      satchel.length
        ? h(
            "div.pl-equip-satchel",
            satchel.map(({ x, have }) =>
              h("span.chip", { "data-tip": `${x.item.name}: ${n(x.item.effect) ? `${EFFECTS[n(x.item.effect)]} ${x.item.value}` : "a crafting material"} (equipItemBalancesOf). Drink potions at the General Store.` }, `${itemEmoji(x.item.effect)} ${x.item.name} ×${have}`),
            ),
          )
        : h("p.dim", "No potions or materials."),
    );
  }));
  return station({ icon: "🎒", title: "Your bag", desc: "Gear you hold but aren't wearing, and the potions in your satchel. Click a piece to pick it for the dressing room.", children: [bagEl] });
}

// --- the sparring yard: a rival gears up -----------------------------------------------------------
function sparring() {
  let who = 6;
  const view = live(async () => {
    const a = C.accounts[who];
    const heroes = await heroesOf(a);
    const hero = heroes.find((x) => n(x.status) === 0) ?? heroes[0];
    if (!hero) return h("p.dim", `${CAST[who].name()} has no hero yet. "Gear them up" mints one first (heroMint, paid from their wallet).`);
    const [worn, theirBag] = await Promise.all([v("EquipFacet", "equipGearOn", [BigInt(hero.id)]), v("EquipFacet", "equipGearOf", [a])]);
    return h(
      "div.stack",
      h("div.row", h("b", `${classOf(hero).emoji} ${hero.name}`), h("span.chip", `Lv ${hero.level}`), h("span.dim", `${theirBag.length} piece${theirBag.length === 1 ? "" : "s"} in their bag`)),
      h(
        "div.pl-equip-mini",
        SLOTS.map((s, i) => {
          const g = n(worn[i].gear.id) ? worn[i].gear : null;
          return h(`span.pl-equip-mini-slot.rarity-${g ? rarityOf(g.rank) : "none"}`, { "data-tip": g ? `${s.name}: ${g.name}, ${plus(g.stat, g.value)}` : `${s.name}: empty` }, g ? gearEmoji(i) : h("i", s.e));
        }),
      ),
    );
  });
  const picker = castPicker({ value: who, skip: [0], onPick: (i) => ((who = i), view.redraw()), label: "Rival" });
  return station({
    icon: "🤺",
    title: "The sparring yard",
    desc: "The cast dress their heroes here too. Pick a rival and watch them gear up with their own SEND.",
    children: [picker, view],
    actions: [
      verb("Gear them up", "The rival (minting a hero first if they have none, and buying a piece at the shop with shopBuy if their bag is empty) calls equipPutOn on an empty slot", async () => {
        const i = who;
        const a = C.accounts[i];
        let hero = (await heroesOf(a)).find((x) => n(x.status) === 0);
        if (!hero) {
          await castMint(i);
          hero = (await heroesOf(a)).find((x) => n(x.status) === 0);
        }
        if (!hero) throw refuse(`${CAST[i].name()}'s heroes are all busy`);
        const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
        let fits = [...(await v("EquipFacet", "equipGearOf", [a]))].filter((x) => !n(worn[n(x.gear.slot)].gear.id));
        if (!fits.length) {
          const offers = [...(await v("ShopFacet", "shopOffers"))].filter((o) => n(o.offer.kind) === 0 && o.offer.active && !n(worn[n(o.slot)].gear.id));
          if (!offers.length) throw refuse(`${hero.name} has every slot filled already`);
          const o = offers[Math.floor(Math.random() * offers.length)];
          await castFund(i, o.offer.price);
          await castTx(i, "ShopFacet", "shopBuy", [o.offer.id, 1n, o.offer.price], { label: `buys a ${o.name}` });
          fits = [...(await v("EquipFacet", "equipGearOf", [a]))].filter((x) => !n(worn[n(x.gear.slot)].gear.id));
        }
        const g = fits[0].gear;
        await castTx(i, "EquipFacet", "equipPutOn", [BigInt(hero.id), g.id], { label: `puts ${g.name} on ${hero.name}` });
        return { g, hero };
      }, { icon: "🧷", kind: "ghost", fn: "EquipFacet.equipPutOn", xp: 10, sound: "shield", done: "Your rival geared up", after: ({ g, hero }, b) => (burst(b, { kind: "sparks", count: 20 }), floatText(b, `${hero.name}: ${plus(g.stat, g.value)}`, { kind: "info" })) }),
      verb("Strip a piece", "The rival calls equipTakeOff on their hero's first worn piece; it goes back to their bag", async () => {
        const i = who;
        const hero = (await heroesOf(C.accounts[i])).find((x) => n(x.status) === 0);
        if (!hero) throw refuse(`${CAST[i].name()} has no idle hero`);
        const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
        const w = worn.find((x) => n(x.gear.id));
        if (!w) throw refuse(`${hero.name} isn't wearing anything`);
        return castTx(i, "EquipFacet", "equipTakeOff", [BigInt(hero.id), w.gear.id], { label: `takes ${w.gear.name} off ${hero.name}` });
      }, { icon: "🪝", kind: "ghost", fn: "EquipFacet.equipTakeOff", xp: 5, sound: "close", done: "Your rival took a piece off" }),
    ],
  });
}

// --- the armoury ledger: the catalogue views -------------------------------------------------------------
function ledger() {
  const pieceNo = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Piece number", "data-tip": "A gear piece's number (equipGear)" });
  const itemNo = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Item number", "data-tip": "An item type's number (equipItem)" });
  const found = h("div.pl-equip-found", { "aria-live": "polite" });
  const body = live(async () => {
    const [sc, ic, count, esc] = await Promise.all([v("EquipAdminFacet", "equipSchemaCount"), v("EquipAdminFacet", "equipItemCount"), v("EquipFacet", "equipCount"), v("EquipFacet", "equipEscrow")]);
    const [designs, items, latest] = await Promise.all([
      Promise.all(Array.from({ length: n(sc) }, (_, i) => v("EquipAdminFacet", "equipSchemaAt", [BigInt(i)]))),
      Promise.all(Array.from({ length: n(ic) }, (_, i) => v("EquipAdminFacet", "equipItemAt", [BigInt(i)]))),
      Promise.all(Array.from({ length: Math.min(n(count), 6) }, (_, i) => v("EquipFacet", "equipAt", [BigInt(n(count) - 1 - i)]))),
    ]);
    return h(
      "div.stack",
      h("div.pl-equip-statrow", stat({ label: "Designs", value: String(sc), icon: "📐", tip: "equipSchemaCount" }), stat({ label: "Item types", value: String(ic), icon: "🧪", tip: "equipItemCount" }), stat({ label: "Pieces forged", value: String(count), icon: "⚒️", tip: "equipCount: every gear piece ever minted" })),
      h("h4.pl-equip-h", "Designs"),
      h(
        "div.pl-equip-designs",
        designs.map((s) =>
          h(
            "div.pl-equip-design",
            { "data-tip": `Design #${s.id}: ${s.name}, ${plus(s.stat, s.value)} on the ${slotName(s.slot).toLowerCase()} (equipSchemaAt)` },
            h("span.pl-equip-design-icon", { "aria-hidden": "true" }, gearEmoji(s.slot)),
            meter({ label: s.name, value: Number(s.minted), max: Number(s.supply) || Math.max(1, Number(s.minted)), kind: "gold", text: n(s.supply) ? `${s.minted} / ${s.supply}` : `${s.minted} made`, tip: `${plus(s.stat, s.value)} · minted of supply` }),
          ),
        ),
      ),
      h("h4.pl-equip-h", "Items"),
      h("div.pl-equip-satchel", items.map((x) => h("span.chip", { "data-tip": `Item #${x.item.id} (equipItemAt)` }, `${itemEmoji(x.item.effect)} ${x.item.name}: ${n(x.item.effect) ? `${EFFECTS[n(x.item.effect)]} ${x.item.value}` : "material"}`))),
      latest.length
        ? h(
            "div.stack",
            h("h4.pl-equip-h", "Fresh off the anvil"),
            latest.map((x) => h("div.pl-equip-row", { "data-tip": `Piece #${x.gear.id} (equipAt)` }, h("span", { "aria-hidden": "true" }, gearEmoji(x.gear.slot)), h("b", x.gear.name), h("span.dim", `#${x.gear.id} · ${n(x.gear.heroId) ? `worn by ${heroName(x.gear.heroId)}` : `held by ${String(x.holder).toLowerCase() === me().toLowerCase() ? "you" : nameOf(x.holder)}`}`))),
          )
        : null,
      h("small.mute", { "data-tip": "equipEscrow: the account worn gear sits in" }, `Worn gear rests in the armory's escrow, ${nameOf(esc)}.`),
    );
  });
  return station({
    icon: "📚",
    title: "The armory ledger",
    desc: "Every gear design with how many have been made, every item type, and the newest pieces. Look any piece or item up by number.",
    children: [body, h("div.row", h("label.field", "Piece #", pieceNo), h("label.field", "Item #", itemNo)), found],
    actions: [
      verb("Inspect piece", "equipGear(gearId): one gear piece, who holds it and who wears it", async () => {
        const x = await v("EquipFacet", "equipGear", [int(pieceNo, "Piece #", 1)]);
        clear(found, tile({ icon: gearEmoji(x.gear.slot), title: x.gear.name, sub: `${plus(x.gear.stat, x.gear.value)} · rank ${x.gear.rank}`, rarity: rarityOf(x.gear.rank), tip: `Piece #${x.gear.id}` }), h("p.dim", `${slotName(x.gear.slot)} · ${n(x.gear.heroId) ? `worn by ${heroName(x.gear.heroId)} (it rests in ${nameOf(x.holder)})` : `held by ${String(x.holder).toLowerCase() === me().toLowerCase() ? "you" : nameOf(x.holder)}`}`));
        return true;
      }, { icon: "🔎", kind: "ghost", fn: "EquipFacet.equipGear", sound: "select", done: "Inspected" }),
      verb("Inspect item", "equipItem(itemId): one item type and what it does", async () => {
        const x = await v("EquipAdminFacet", "equipItem", [int(itemNo, "Item #", 1)]);
        clear(found, tile({ icon: itemEmoji(x.item.effect), title: x.item.name, sub: n(x.item.effect) ? `${EFFECTS[n(x.item.effect)]} ${x.item.value}` : "a crafting material", rarity: Number(x.item.value) >= 20 ? "rare" : "common", tip: `Item #${x.item.id}` }));
        return true;
      }, { icon: "🔎", kind: "ghost", fn: "EquipAdminFacet.equipItem", sound: "select", done: "Inspected" }),
    ],
  });
}

// --- the armourer's desk: gear designs (owner) ---------------------------------------------------------
function desk() {
  const which = h("select", { "aria-label": "Design", "data-tip": "New design, or one to edit (equipSchemas)" });
  const name = h("input", { type: "text", value: "Iron Boots", "aria-label": "Design name", "data-tip": "Its name (crafting recipes match on it)" });
  const slot = h("select", { "aria-label": "Slot", "data-tip": "Where it is worn" }, SLOTS.map((s, i) => h("option", { value: String(i) }, `${s.e} ${s.name}`)));
  const st = h("select", { "aria-label": "Stat", "data-tip": "Which stat it raises" }, STAT.map((s, i) => h("option", { value: String(i) }, `${s.e} ${s.k}`)));
  const val = h("input", { type: "number", min: 1, step: 1, value: "2", "aria-label": "Value", "data-tip": "How much it adds" });
  const sup = h("input", { type: "number", min: 0, step: 1, value: "500", "aria-label": "Supply", "data-tip": "Most pieces that may ever be minted (0 = unlimited)" });
  slot.value = "5";
  st.value = "2";
  const fillList = live(async () => {
    const list = await v("EquipAdminFacet", "equipSchemas");
    const keepV = which.value;
    clear(which, h("option", { value: "0" }, "✨ A new design"), [...list].map((s) => h("option", { value: String(s.id) }, `#${s.id} ${s.name}`)));
    which.value = [...list].some((s) => String(s.id) === keepV) ? keepV : "0";
    return h("span");
  });
  fillList.hidden = true;
  which.addEventListener("change", async () => {
    if (which.value === "0") return;
    const s = await v("EquipAdminFacet", "equipSchema", [BigInt(which.value)]).catch(() => null);
    if (!s) return;
    name.value = s.name;
    slot.value = String(s.slot);
    st.value = String(s.stat);
    val.value = String(s.value);
    sup.value = String(s.supply);
    SFX.play("tap");
  });
  return station({
    icon: "📐",
    title: "The armorer's desk",
    desc: "Draw a new gear design, or pick one to load it (equipSchema) and rework it. Pieces already made keep their stats.",
    tags: [ownerTag()],
    children: [fillList, h("label.field", "Design", which), h("div.pl-equip-form", h("label.field", "Name", name), h("label.field", "Slot", slot), h("label.field", "Stat", st), h("label.field", "Value", val), h("label.field", "Supply", sup))],
    actions: [
      verb("Draw new design", "equipCreateSchema(slot, stat, value, supply, name, uri): a new gear design the shop and crafting can use. Owner only.", () => tx("EquipAdminFacet", "equipCreateSchema", [BigInt(slot.value), BigInt(st.value), int(val, "Value", 1), int(sup, "Supply"), name.value.trim(), ""]), {
        icon: "✏️", kind: "gold", fn: "EquipAdminFacet.equipCreateSchema", xp: 20, sound: "cut", done: "New design drawn",
        after: () => reveal({ title: name.value.trim(), subtitle: `A new design for the ${slotName(slot.value).toLowerCase()}`, icon: gearEmoji(slot.value), rarity: "rare", note: plus(st.value, val.value) }),
      }),
      verb("Save changes", "equipUpdateSchema(schemaId, slot, stat, value, supply, name, uri): reworks the design picked above. Owner only.", () => {
        if (which.value === "0") throw refuse("Pick a design to rework first");
        return tx("EquipAdminFacet", "equipUpdateSchema", [BigInt(which.value), BigInt(slot.value), BigInt(st.value), int(val, "Value", 1), int(sup, "Supply"), name.value.trim(), ""]);
      }, { icon: "💾", kind: "ghost", fn: ["EquipAdminFacet.equipUpdateSchema", "EquipAdminFacet.equipSchema"], xp: 15, sound: "success", done: "Design saved" }),
    ],
  });
}

// --- the item register: potions and materials (owner) ---------------------------------------------------
function register() {
  const name = h("input", { type: "text", value: "Elixir", "aria-label": "Item name", "data-tip": "The item's name" });
  const eff = h("select", { "aria-label": "Effect", "data-tip": "What it does when drunk (a material does nothing)" }, EFFECTS.map((e, i) => h("option", { value: String(i) }, `${itemEmoji(i)} ${e}`)));
  eff.value = "1";
  const val = h("input", { type: "number", min: 0, step: 1, value: "10", "aria-label": "Value", "data-tip": "Health or mana it restores" });
  return station({
    icon: "🧪",
    title: "The item register",
    desc: "Potions and crafting materials are item types. Register a new one; the shop can then sell it and recipes can brew it.",
    tags: [ownerTag()],
    children: [h("div.pl-equip-form", h("label.field", "Name", name), h("label.field", "Effect", eff), h("label.field", "Value", val))],
    actions: [
      verb("Register item", "equipCreateItem(effect, value, name, uri): a new item type. Owner only.", () => tx("EquipAdminFacet", "equipCreateItem", [BigInt(eff.value), int(val, "Value"), name.value.trim(), ""]), {
        icon: "🧪", kind: "gold", fn: "EquipAdminFacet.equipCreateItem", xp: 20, sound: "powerup", fx: "magic", done: "Item registered",
      }),
    ],
  });
}
