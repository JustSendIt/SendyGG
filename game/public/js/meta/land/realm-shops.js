// The Kingdom Realm's shops, its crafting table and the Fossil Dig on the Universe's engine (land mode). The shops are
// the named buildings in the area's `placed` (world3d/shops.js SHOPS: the Armoury, the General Store, the Seed Shop,
// the Builder's Yard, the Fruit Stall): stand at the counter and press E. Buy and sell for coins (a Send ID's monster
// drops are the server's: selling one spends it there, /api/rh/meta/realm/spend); gear is never sold for coins (commons
// are free to wear, rarer pieces are held on-chain: bought or forged for SEND at the Realm Gate, as today). The
// Blacksmith's crafting table brews potions from drops and coins, and lists the diamond's gear recipes. The hatch in its
// floor opens the Fossil Dig (world3d/fossil.js, a DOM overlay, unchanged; a Send ID's finds go to /fossil).
//
//   installShops(host) → hook       (realm-features.js: the overworld and the Blacksmith)
import { h } from "../../ui.js";
import { Menu } from "../menu.js";
import { sfx } from "/realm/world3d/sfx.js";
import { SHOPS, SELL, RECIPES } from "/realm/world3d/shops.js";
import { openFossilDig } from "/realm/world3d/fossil.js";
import { COIN, LOOT, fmt } from "./realm-state.js";

const GATE = "/realm"; // the Realm Gate in the main app: SEND moves (buy, craft)

export async function installShops(host) {
  const { meta, realm: R, grid: g } = host;
  const P = meta.player.pos;
  const ctx = () => host.fight.hook.ctx;
  const cat = await R.catalogue();
  const offs = [];

  // --- where: a shop's counter (in front of its door), the crafting table, the hatch ---
  for (const o of g.placed) {
    if (!o.name || !SHOPS[o.name]) continue;
    const d = o.h / 2 + 0.7, ry = o.ry || 0, x = o.tx + o.w / 2 + Math.sin(ry) * d, z = o.ty + o.h / 2 + Math.cos(ry) * d;
    offs.push(host.addAction({ id: `realm:shop:${o.name}`, at: { x, y: 0, z }, radius: 2.4, priority: 1, verb: "Shop at", label: o.name, onInteract: () => openShop(o.name) }));
  }
  const table = g.placed.find((o) => o.key === "craft_table");
  if (table) offs.push(host.addAction({ id: "realm:craft", at: { x: table.tx + table.w / 2, y: 0, z: table.ty + table.h + 0.6 }, radius: 2.3, priority: 1, verb: "Use", label: "the Crafting Table", onInteract: () => openCraft() }));
  for (const hatch of g.HATCHES) {
    host.tag(hatch.x + 0.5, 1.4, hatch.y + 0.5, `<small>▼ The hatch</small><b>Fossil Dig</b>`, { color: "#ffb03a", far: 16 });
    offs.push(host.addAction({ id: "realm:dig", at: { x: hatch.x + 0.5, y: 0, z: hatch.y + 0.5 }, radius: 1.8, priority: 1, verb: "Climb down to", label: "the Fossil Dig", onInteract: () => openDig() }));
  }

  // --- the sheet: a shop's Buy and Sell, or the crafting table ---
  let sheet = null, modal = null, busy = false;
  const ITEM = R.ITEM;
  const sendPrice = (id) => (cat.item[id]?.price ? `${fmt(cat.item[id].price)} SEND` : "SEND");
  const gateLink = (label) => h("a.btn.btn-ghost.btn-sm", { href: GATE, "data-tip": "SEND moves happen at the Realm Gate" }, `${label} ↗`);
  const gearNote = (id) => (R.isCommon(id) ? "Free in your Armory" : R.canWear(id) ? "In your wallets" : `${sendPrice(id)} at the Realm Gate`);
  const btn = (label, on, o = {}) => h(`button.btn.btn-sm.${o.alt ? "btn-ghost" : "btn-primary"}`, { type: "button", "data-tip": o.disabled ? "Already worn" : label.startsWith("Equip") ? "Wear this item" : label.startsWith("Craft") ? "Craft this item from what you carry" : label.startsWith("All") ? "Sell every one of them" : label.startsWith("Sell") ? "Sell one to the shop" : label, disabled: Boolean(o.disabled || busy), onclick: on }, label);
  function gearButtons(id) {
    if (!R.canWear(id)) return [gateLink("Buy for SEND")];
    const eq = R.wearing(), it = ITEM(id);
    if (R.GAME.fits(it, "lhand") && R.GAME.fits(it, "rhand"))
      return ["rhand", "lhand"].map((hd) => (eq[hd] === id ? btn(hd === "rhand" ? "In R" : "In L", null, { alt: true, disabled: true }) : btn(`Equip ${hd === "rhand" ? "R" : "L"}`, () => act("equip", id, hd), { alt: true })));
    if (Object.values(eq).includes(id)) return [btn("Equipped", null, { alt: true, disabled: true })];
    return [btn("Equip", () => act("equip", id), { alt: true })];
  }
  const row = (id, title, small, buttons, note = null) => {
    const ico = h("span.ico", { "aria-hidden": "true" });
    ico.innerHTML = R.iconOf(id);
    const color = R.rarityColor(id);
    return h("div.realm-row", ico, h("div.txt", h("b", title), h("small", color ? { style: { color } } : {}, small), note ? h("small.realm-dim", note) : null), h("div.btns", ...buttons));
  };
  function body() {
    const f = R.field, out = [];
    if (modal.kind === "shop") {
      const shop = SHOPS[modal.name];
      out.push(h("p.realm-greet", h("b", `${shop.keeper}: `), `“${shop.greeting}”`));
      out.push(h("div.realm-tabs", { role: "tablist" }, ...["buy", "sell"].map((t) => h("button", { type: "button", role: "tab", "data-tip": t === "buy" ? "See what this shop sells" : "Sell your things to this shop", "aria-selected": String(modal.tab === t), onclick: () => ((modal.tab = t), render()) }, t === "buy" ? "Buy" : "Sell"))));
      if (modal.tab === "buy")
        for (const [id, price] of shop.stock) {
          if (ITEM(id)) out.push(row(id, R.nameOf(id), R.infoOf(id), gearButtons(id), gearNote(id)));
          else {
            const have = f.bag[id] ? ` (have ${f.bag[id]})` : "";
            out.push(row(id, R.nameOf(id) + have, R.infoOf(id), [btn(`Buy ${COIN}${price}`, () => act("buy", id, price, 1), { disabled: f.coins < price }), btn(`×5 ${COIN}${price * 5}`, () => act("buy", id, price * 5, 5), { alt: true, disabled: f.coins < price * 5 })]));
          }
        }
      else {
        const have = { ...Object.fromEntries(Object.entries(f.bag).filter(([id]) => !R.isMaterial(id) || !R.SIGNED)), ...(R.SIGNED ? R.loot : {}) };
        const items = Object.entries(have).filter(([id, n]) => n > 0 && SELL[id]);
        if (!items.length) out.push(h("p.realm-dim", "Nothing to sell. Monster drops, crops and potions from your bag can be sold here."));
        for (const [id, n] of items) out.push(row(id, `${R.nameOf(id)} ×${n}`, `${COIN}${SELL[id]} each`, [btn("Sell 1", () => act("sell", id, 1)), btn(`All +${COIN}${SELL[id] * n}`, () => act("sell", id, n), { alt: true })]));
      }
    } else {
      out.push(h("p.realm-greet", "Potions from monster drops and a few coins. Gear is forged on-chain at the Realm Gate."));
      for (const r of RECIPES) {
        const ok = Object.entries(r.needs).every(([id, n]) => R.have(id) >= n) && f.coins >= (r.coins || 0);
        const needs = Object.entries(r.needs).map(([id, n]) => `${R.have(id)}/${n} ${R.nameOf(id)}`).concat(r.coins ? [`${COIN}${r.coins}`] : []).join(", ");
        out.push(row(r.id, `${R.nameOf(r.id)}${r.qty > 1 ? ` ×${r.qty}` : ""}`, R.infoOf(r.id), [btn("Craft", () => act("craft", r.id), { disabled: !ok })], needs));
      }
      // gear recipes are the diamond's (realmCraft): materials held on-chain plus a SEND fee
      for (const r of (cat.recipes || []).filter((x) => ITEM(x.out))) {
        const needs = Object.entries(r.needs).map(([id, n]) => `${R.held[id] || 0}/${n} ${R.nameOf(id)}`).join(", ") + `, ${fmt(r.fee)} SEND · materials on-chain (bank your loot from the bag)`;
        out.push(row(r.out, R.nameOf(r.out), R.infoOf(r.out), R.canWear(r.out) ? gearButtons(r.out) : [gateLink("Craft on-chain")], needs));
      }
    }
    return [h("p.realm-purse", h("span", { "aria-hidden": "true" }, COIN), h("b", fmt(f.coins)), " coins"), ...out];
  }
  function render() {
    if (!sheet || !modal) return;
    const top = sheet.body.scrollTop;
    sheet.body.replaceChildren(...body());
    sheet.body.scrollTop = top;
  }
  function open(m, title) {
    modal = m;
    sheet = Menu.panel({ id: "realm-shop", title, body: body(), wide: false, onClose: () => ((sheet = null), (modal = null)) });
    sheet.el.classList.add("realm-sheet");
  }
  const openShop = (name) => open({ kind: "shop", name, tab: "buy" }, `🛒 ${name}`);
  const openCraft = () => open({ kind: "craft" }, "🔨 Crafting Table");
  const offR = R.on(() => render());

  async function act(kind, id, a, n) {
    const f = R.field, cx = ctx();
    if (kind === "buy") {
      if (ITEM(id) || f.coins < a) return; // (gear is never sold for coins)
      f.coins -= a;
      f.bag[id] = (f.bag[id] || 0) + n;
      cx.floatText(P.x, 2, P.z, `Bought ${n > 1 ? `${n} ` : ""}${R.nameOf(id)}`, "#ffe066");
      sfx("coin");
    } else if (kind === "sell") {
      if (busy || !SELL[id]) return;
      const k = Math.min(a, R.have(id));
      if (!(k > 0)) return;
      if (R.isMaterial(id)) {
        busy = true;
        render();
        try {
          await R.spend({ [id]: k });
        } catch (e) {
          host.toast(e.message);
          busy = false;
          return render();
        }
        busy = false;
      } else f.bag[id] -= k;
      f.coins += SELL[id] * k;
      cx.floatText(P.x, 2, P.z, `+${SELL[id] * k} coins`, "#ffd34a");
      sfx("coin");
    } else if (kind === "craft") {
      const r = RECIPES.find((x) => x.id === id);
      if (busy || !r || f.coins < (r.coins || 0) || !Object.entries(r.needs).every(([k, m]) => R.have(k) >= m)) return;
      busy = true;
      render();
      try {
        await R.spend(r.needs);
      } catch (e) {
        host.toast(e.message);
        busy = false;
        return render();
      }
      busy = false;
      for (const [k, m] of Object.entries(r.needs)) if (!R.isMaterial(k)) f.bag[k] -= m;
      f.coins -= r.coins || 0;
      f.bag[id] = (f.bag[id] || 0) + (r.qty || 1);
      cx.floatText(P.x, 2.2, P.z, `Crafted ${R.nameOf(id)}!`, "#7ae0ff");
      cx.burst(P.x, 1.2, P.z, "#7ae0ff", 14);
      sfx("craft");
    } else if (kind === "equip") {
      if (R.equip(id, a)) cx.floatText(P.x, 2, P.z, `Equipped ${R.nameOf(id)}`, "#c8ff2e");
      return render();
    }
    R.save(kind);
  }

  // --- the Fossil Dig: the overlay holds the keys itself; the world waits ---
  let digging = false;
  function openDig() {
    if (digging) return;
    digging = true;
    meta.controls.hold("fossil");
    let hooks = null;
    if (R.SIGNED && R.ME.online !== false) {
      const coll = {};
      for (const [k, v] of Object.entries(LOOT)) if (v.fossil) coll[k.slice(7)] = (R.loot[k] || 0) + (R.held[k] || 0);
      hooks = { coll, onDig: (found) => R.fossil(found).catch((e) => host.toast(e.message)) };
    }
    openFossilDig(() => {
      digging = false;
      meta.controls.release("fossil");
    }, hooks);
  }
  host.shops = { openShop, openCraft, openDig, act, get open() { return modal; } }; // (tests)

  return {
    escape() {
      // (Esc is the Universe's first: it reaches the dig's overlay through here)
      if (digging) return document.querySelector('#fossilDig [data-a="close"]')?.click(), true;
      if (sheet) return sheet.close(), true;
      return false;
    },
    dispose() {
      for (const off of offs) off();
      offR();
      sheet?.close(true);
      document.getElementById("fossilDig")?.remove();
      if (digging) meta.controls.release("fossil");
    },
  };
}
