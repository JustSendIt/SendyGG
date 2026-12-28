// Your hero in the Kingdom Realm on the Universe's engine (land mode): coins, the realm level and its XP, the potions and
// the smoke bomb on the land card (the Universe's left column, realm-install.js), and the bag as a Menu sheet: what you
// carry, a potion or a bomb used with a click, your loot banked on-chain, the way to your gear. Health and mana are the
// combat layer's own pill. The save is realm-state.js's (/api/rh/meta/realm/save).
//
// Keys (the Universe keeps its own: digits are emotes, H help, R a clip): B the bag, Z drinks your best potion, N a
// smoke bomb (you vanish for a moment: monsters lose you, other players can't see or hit you).
import { Menu, panelIsOpen } from "../menu.js";
import { h } from "../../ui.js";
import { CONSUMABLES } from "/realm/world3d/shops.js";
import { FARM_ITEMS } from "/realm/world3d/farm.js";
import { COIN, LOOT, fmt } from "./realm-state.js";
import { takes } from "../bindings.js";

const HEAL_ORDER = ["health_potion", "big_potion", "apple"];

export function installPlayer(host) {
  const { meta, realm: R, fight, card } = host;
  const P = meta.player.pos;
  const ctx = () => fight.hook.ctx;
  const phone = matchMedia("(pointer: coarse)").matches;

  // --- the card's row: coins, level and XP, the bag, a potion, a bomb ---
  const row = h("div.realm-me", { role: "group", "aria-label": "Your realm hero" });
  row.innerHTML = `<span class="realm-coins" data-tip="Coins: monsters, crops and what you sell"><span aria-hidden="true">${COIN}</span><b>0</b></span><span class="realm-lv" data-tip="Your realm level: 100 XP a level"><b>Lv 1</b><i class="realm-xp" aria-hidden="true"><s></s></i><small>0/100</small></span>`;
  const btns = h("div.cit-hud-btns.realm-quick");
  btns.innerHTML = `<button type="button" class="cit-hud-btn" data-q="bag" data-tip="Your bag: potions, seeds, crops, blocks and loot (B)" aria-label="Bag (B)"><span aria-hidden="true">🎒</span>${phone ? "" : "<kbd>B</kbd>"}</button><button type="button" class="cit-hud-btn" data-q="potion" data-tip="Drink your best potion (Z)" aria-label="Drink a potion (Z)"><span aria-hidden="true">🧪</span><b>0</b>${phone ? "" : "<kbd>Z</kbd>"}</button><button type="button" class="cit-hud-btn" data-q="smoke" data-tip="A smoke bomb: vanish for a moment (N)" aria-label="Smoke bomb (N)"><span aria-hidden="true">💨</span><b>0</b>${phone ? "" : "<kbd>N</kbd>"}</button>`;
  card.querySelector(".cit-band").after(row, btns);
  const coinsEl = row.querySelector(".realm-coins b"), lvEl = row.querySelector(".realm-lv b"), xpEl = row.querySelector(".realm-xp s"), xpTxt = row.querySelector(".realm-lv small");
  const potEl = btns.querySelector('[data-q="potion"] b'), smokeEl = btns.querySelector('[data-q="smoke"] b');
  let sig = "";
  function draw() {
    const f = R.field, lvl = 1 + Math.floor(f.xp / 100), pots = HEAL_ORDER.reduce((n, k) => n + (f.bag[k] || 0), 0), smokes = f.bag.smoke_bomb || 0;
    const s = `${f.coins}|${f.xp}|${pots}|${smokes}`;
    if (s === sig) return;
    sig = s;
    coinsEl.textContent = fmt(f.coins);
    lvEl.textContent = `Lv ${lvl}`;
    xpEl.style.transform = `scaleX(${(f.xp % 100) / 100})`;
    xpTxt.textContent = `${f.xp % 100}/100`;
    potEl.textContent = String(pots);
    smokeEl.textContent = String(smokes);
    btns.querySelector('[data-q="potion"]').classList.toggle("dim", !pots);
    btns.querySelector('[data-q="smoke"]').classList.toggle("dim", !smokes);
  }
  btns.addEventListener("click", (e) => {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    if (b.dataset.q === "bag") toggleBag();
    else if (b.dataset.q === "potion") drinkBest();
    else useItem("smoke_bomb");
    b.blur();
  });

  // --- using things ---
  function drink(id) {
    const c = CONSUMABLES[id], cx = ctx();
    if (!c || !(R.field.bag[id] > 0) || cx.fainted()) return false;
    const max = cx.stats().hp, hp = cx.hp();
    if (hp >= max) return cx.floatText(P.x, 2, P.z, "Already at full health", "#9ad8ff"), false;
    R.field.bag[id] -= 1;
    const gain = Math.min(c.heal, max - hp);
    cx.setHp(hp + gain);
    cx.floatText(P.x, 1.8, P.z, `+${Math.round(gain)} HP`, "#6aff8a");
    cx.burst(P.x, 1, P.z, "#6aff8a", 10);
    R.save("bag");
    return true;
  }
  function drinkBest() {
    const id = HEAL_ORDER.find((k) => R.field.bag[k] > 0);
    if (id) return drink(id);
    ctx().floatText(P.x, 2, P.z, "No potions: the General Store sells them", "#9ad8ff");
    return false;
  }
  let smokeUntil = 0, puff = 0;
  const smoked = () => performance.now() < smokeUntil;
  fight.hooks.smoked = smoked; // (monsters lose you)
  host.smoked = smoked; // (the Colosseum: nobody can hit you)
  host.presence.setExtra?.(() => (smoked() ? { hid: 1 } : {})); // (the others stop drawing you while it lasts)
  function useItem(id) {
    const c = CONSUMABLES[id];
    if (!c) return false;
    if (!c.smoke) return drink(id);
    if (!(R.field.bag[id] > 0)) return ctx().floatText(P.x, 2, P.z, "No smoke bombs: the General Store sells them", "#9ad8ff"), false;
    if (smoked() || ctx().fainted()) return false;
    R.field.bag[id] -= 1;
    smokeUntil = performance.now() + c.smoke * 1000;
    for (let k = 0; k < 3; k++) ctx().burst(P.x, 0.6 + k * 0.4, P.z, "#9a9aa8", 14);
    ctx().floatText(P.x, 2.2, P.z, "Poof!", "#d0d0e0");
    host.presence.flush();
    R.save("bag");
    return true;
  }
  host.drink = drink;
  host.useItem = useItem;

  // --- the bag (a Menu sheet) ---
  let sheet = null, banking = false;
  function bagBody() {
    const f = R.field;
    const items = Object.entries(f.bag).filter(([id, n]) => n > 0 && (CONSUMABLES[id] || FARM_ITEMS[id] || (!R.SIGNED && LOOT[id])));
    if (R.SIGNED) for (const [id, n] of Object.entries(R.loot)) if (LOOT[id] && n > 0) items.push([id, n]);
    const grid = h("div.realm-bag");
    for (const [id, n] of items) {
      const use = Boolean(CONSUMABLES[id]);
      const el = h(use ? "button.realm-item.use" : "div.realm-item", use ? { type: "button", "data-tip": `${R.infoOf(id)} · click to use`, onclick: () => (useItem(id), render()) } : { "data-tip": R.infoOf(id) });
      el.innerHTML = `<span class="ico" aria-hidden="true">${R.iconOf(id)}</span><span class="nm">${R.nameOf(id)}</span><b>×${n}</b>`;
      grid.append(el);
    }
    const out = [h("p.realm-purse", h("span", { "aria-hidden": "true" }, COIN), h("b", fmt(f.coins)), " coins · ", h("b", `Lv ${1 + Math.floor(f.xp / 100)}`), ` · ${f.xp % 100}/100 XP · ${fmt(f.kills)} monsters`)];
    out.push(items.length ? grid : h("p.realm-dim", "Your bag is empty. Monsters drop materials, the General Store sells potions, the Seed Shop seeds."));
    // loot on-chain: a Send ID banks the server's loot (realmGrant, within today's caps)
    if (!R.SIGNED) out.push(h("p.realm-dim", "Sign in at Sendy Universe to earn monster loot and bank it on-chain."));
    else {
      const any = Object.values(R.loot).some((n) => n > 0);
      const heldList = Object.entries(R.held).filter(([id, n]) => LOOT[id] && n > 0).map(([id, n]) => `${n} ${R.nameOf(id)}`).join(", ");
      out.push(
        h("div.realm-bank", h("button.btn.btn-primary.btn-sm", { type: "button", disabled: !any || banking, "data-tip": "Your loot on-chain, up to today's caps (then it crafts gear at the Realm Gate)", onclick: bank }, banking ? "Banking…" : "⛓ Bank loot on-chain"), h("small.realm-dim", heldList ? `On-chain: ${heldList}` : "Nothing on-chain yet.")),
      );
    }
    out.push(h("div.realm-row-btns", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Dress your hero in the Realm's hall (the Armory)", onclick: () => (R.flush(), host.goTo("kingdomrealm", { view: "armory", back: { path: location.pathname, state: {} } })) }, "⚔ Gear: the Armory")));
    return out;
  }
  async function bank() {
    if (banking) return;
    banking = true;
    render();
    try {
      const got = await R.claim();
      host.toast(got.length ? `Banked ${got.map(([id, n]) => `${n} ${R.nameOf(id)}`).join(", ")} on-chain` : "Today's on-chain caps are full: bank again tomorrow");
    } catch (e) {
      host.toast(e.message);
    }
    banking = false;
    render();
  }
  function render() {
    if (sheet) sheet.body.replaceChildren(...bagBody());
  }
  function toggleBag(open) {
    if (sheet && open !== true) return sheet.close();
    if (sheet) return render();
    sheet = Menu.panel({ id: "realm-bag", title: "🎒 Your bag", body: bagBody(), onClose: () => (sheet = null) });
    sheet.el.classList.add("realm-sheet");
  }
  host.openBag = () => toggleBag(true);
  host.addMenu({ id: "bag", icon: "🎒", label: "Your bag", sub: "Potions, seeds, crops, loot · B", open: () => toggleBag(true) });
  const offSave = R.on(() => (draw(), render()));

  // --- keys ---
  const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));
  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
    if (e.code === "KeyB" && (sheet || (!meta.controls.held && !Menu.isOpen() && !panelIsOpen()))) return e.preventDefault(), toggleBag();
    if (meta.controls.held || Menu.isOpen() || panelIsOpen()) return;
    if (e.code === "KeyZ") return e.preventDefault(), drinkBest();
    if (e.code === "KeyN") return e.preventDefault(), useItem("smoke_bomb");
  }
  addEventListener("keydown", onKey);
  // Z is a ride's roll to the world's controls: in a land it's your best potion (meta/bindings.js "realm")
  const offClaim = meta.controls.claim("realm", takes("realm"));
  draw();

  return {
    update(dt) {
      draw();
      // vanished: a little smoke keeps rising round you while it lasts
      if (smoked() && (puff -= dt) <= 0) (puff = 0.25), ctx().burst(P.x + (Math.random() - 0.5) * 0.8, 0.5 + Math.random(), P.z + (Math.random() - 0.5) * 0.8, "#9a9aa8", 3);
    },
    escape: () => (sheet ? (sheet.close(), true) : false),
    dispose() {
      removeEventListener("keydown", onKey);
      offClaim();
      offSave();
      sheet?.close(true);
      row.remove();
      btns.remove();
    },
  };
}
