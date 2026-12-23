// The Kingdom Realm's own state on the Universe's engine (land mode): your realm save (XP, kills, coins, the bag, your
// plot's farm), your loot on the server and on-chain, your hero's gear, and the realm's server calls and on-chain moves
// (game/meta/realm.mjs; the relay for realmEquip and the plots' leases). One per page (realm-install.js makes it before
// the fight and the features, which all read and write the same save).
//
// The same rules and the same storage as the old engine (world3d/main.js), so the sea's page (realm/sea3d), the hub and
// an old tab all agree: this device keeps a copy (localStorage realm_<account>_field / _farm / _character), and a
// signed-in player's newest is the server's unless this device played in the last ten minutes. A guest plays from this
// device and earns no loot. Materials (monster drops, fossils) are the server's for a signed-in player (its loot), so
// the bag holds them only for a guest.
//
//   const R = await createRealmState({ ME, spec, P })
//   R.field { xp, kills, coins, bag }, R.loot, R.held, R.farm (the farm module's), R.save(), R.flush(), R.on(fn) → off
//   R.have(id), R.nameOf(id), R.iconOf(id) (html), R.infoOf(id), R.spend(mats), R.fossil(found), R.claim(), R.plots()
//   R.relay(fn, args), R.catalogue(), R.character(), R.wearing(), R.statsNow(), R.equip(id, slot), R.loadout()
import { NET } from "../../net.js";
import { CONSUMABLES } from "/realm/world3d/shops.js";
import { FARM_ITEMS } from "/realm/world3d/farm.js";
import { BLOCKS, BLOCK_IDS } from "/realm/world3d/blocks.js";
import { iconOf as pieceIcon } from "/realm/lib/sendy3d.js";
import { escCode as esc } from "../../helpers.js";
export { esc };

// the monster drops and the dig's fossils (world3d/main.js LOOT): materials, kept by the server for a Send ID
export const LOOT = {
  slime_gel: { name: "Slime Gel", color: "#6aff8a", emoji: "🟢" },
  spore_cap: { name: "Spore Cap", color: "#ff4a6a", emoji: "🍄" },
  bat_fang: { name: "Bat Fang", color: "#f4f0ff", emoji: "🦇" },
  goblin_ear: { name: "Goblin Ear", color: "#8ad43a", emoji: "👂" },
  royal_jelly: { name: "Royal Jelly", color: "#c06aff", emoji: "🍯" },
  laurel: { name: "Laurel Wreath", color: "#e0d060", emoji: "🌿" },
  golem_core: { name: "Golem Core", color: "#7ae0ff", emoji: "💎" },
  queen_silk: { name: "Queen's Silk", color: "#ff6a6a", emoji: "🕸️" },
  fossil_amber: { name: "Old Amber", color: "#ffb03a", emoji: "🟠", fossil: true },
  fossil_fern: { name: "Fern Fossil", color: "#8ad43a", emoji: "🍃", fossil: true },
  fossil_egg: { name: "Dino Egg", color: "#f4f0ff", emoji: "🥚", fossil: true },
  fossil_shell: { name: "Spiral Shell", color: "#ffd0e0", emoji: "🐚", fossil: true },
  fossil_bones: { name: "Fish Bones", color: "#e0e0e0", emoji: "🦴", fossil: true },
  fossil_tooth: { name: "Giant Tooth", color: "#fff0d0", emoji: "🦷", fossil: true },
};
for (const id of BLOCK_IDS) FARM_ITEMS[`block_${id}`] ??= { name: BLOCKS[id].name, emoji: BLOCKS[id].emoji, info: "Building block · place it on your plot in build mode (G)" };
export const COIN = "🪙";
export const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const FRESH_MS = 600000; // this device's copy wins for ten minutes after it played
const DEFAULT_CHAR = { skin: 1, hc: 0, hs: "short", equipment: {} };

// realm/items.js (the gear's names, slots, rarities and stats) is a classic script: window.GAME
let gameP = null;
export function loadGame() {
  if (window.GAME) return Promise.resolve(window.GAME);
  return (gameP ??= new Promise((res) => {
    const s = Object.assign(document.createElement("script"), { src: "/realm/items.js" });
    s.onload = () => res(window.GAME ?? null);
    s.onerror = () => ((gameP = null), res(null));
    document.head.append(s);
  }));
}
// ethers (an ES module the main app imports) only when an on-chain move is made
let ethersP = null;
const loadEthers = () =>
  (ethersP ??= import("/vendor/ethers.min.js").catch(() => {
    ethersP = null;
    throw new Error("Could not load the encoder, try again");
  }));
const ABI = ["function realmJoin(uint8 cls, uint8 skin, uint8 hairStyle, uint8 hairColor, string name)", "function realmEquip(uint16[7] items)", "function realmClaimPlot(uint256 plot)", "function realmRenewPlot()", "function realmLeavePlot()"];

export async function createRealmState({ ME, spec, P }) {
  const SIGNED = Number(ME?.account) > 0;
  const NETQ = NET.testnet ? "?net=testnet" : "";
  const API = "/api/rh/meta/realm";
  const GAME = await loadGame();
  const key = (k) => (SIGNED ? `realm_${ME.account}_${k}` : `realm_${k}`);
  const load = (k) => {
    try {
      return JSON.parse(localStorage.getItem(key(k)));
    } catch {
      return null;
    }
  };
  const store = (k, v) => {
    try {
      if (v == null) localStorage.removeItem(key(k));
      else localStorage.setItem(key(k), JSON.stringify(v));
    } catch {}
  };
  async function call(path, body) {
    const res = await fetch(API + path + NETQ, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || `The server said ${res.status}`), { status: res.status, body: j });
    return j;
  }

  // --- the field: XP, kills, coins and the bag ---
  let field = load("field");
  if (SIGNED && ME.save && !(field?.at && Date.now() - field.at < FRESH_MS)) {
    const sv = ME.save;
    field = { xp: sv.field?.xp || 0, kills: sv.field?.kills || 0, coins: sv.field?.coins || 0, bag: sv.bag || {} };
  }
  field = Object.assign({ xp: 0, kills: 0, coins: 0 }, field);
  if (field.gold !== undefined) (field.coins = (field.coins || 0) + (field.gold | 0)), delete field.gold;
  if (!field.bag || typeof field.bag !== "object") field.bag = {};
  const isMaterial = (id) => Boolean(LOOT[id]);
  if (SIGNED) for (const k of Object.keys(field.bag)) if (isMaterial(k)) delete field.bag[k];
  const loot = SIGNED ? { ...(ME.loot ?? {}) } : {};
  const held = { ...(ME.held ?? {}) };

  const listeners = new Set();
  const emit = (what = "save") => {
    for (const fn of listeners) {
      try {
        fn(what);
      } catch (e) {
        console.error(e);
      }
    }
  };

  // --- your plot's farm, in every area (the save carries it wherever you play): this device's copy while it's fresh,
  // else the save's; with neither, the server's own (/plots: realm-farm.js takes it, farmKnown false until then) ---
  const msOf = (t) => (t > 1e12 ? t : t * 1000);
  const lease = SIGNED && ME.plot && msOf(ME.plot.until) > Date.now() ? ME.plot : null;
  let farm = null, farmKnown = false;
  if (lease) {
    const local = load("farm");
    const fresh = local && local.id === lease.id && local.at && Date.now() - local.at < FRESH_MS;
    const saved = fresh ? local : ME.save?.farm && (ME.save.farm.id == null || ME.save.farm.id === lease.id) ? ME.save.farm : null;
    farm = Object.assign({ crops: {}, builds: [], boost: [0, 0], members: [], claimed: Date.now() }, saved, { id: lease.id, owner: ME.name || "You" });
    delete farm.at;
    farmKnown = Boolean(fresh); // (the save's copy shows until /plots confirms it: a save never writes a farm it doesn't know)
  }

  // --- the save the server keeps: v1 { area, x, z, field, bag, farm, prefs } ---
  const R = {
    SIGNED,
    ME,
    GAME,
    field,
    loot,
    held,
    farm, // your leased plot's farm (realm-farm.js keeps it)
    farmKnown, // (false: the farm above is the save's or a blank one until /plots brings the server's; saves leave it out)
    LOOT,
    isMaterial,
    load,
    store,
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit,
  };
  let timer = 0, pending = null;
  const buildSave = () => ({
    v: 1,
    area: spec.area,
    x: +P.x.toFixed(1),
    z: +P.z.toFixed(1),
    field: { xp: field.xp, kills: field.kills, coins: field.coins },
    bag: Object.fromEntries(Object.entries(field.bag).filter(([k, n]) => n > 0 && !isMaterial(k))),
    ...(R.farmKnown ? { farm: R.farm } : {}), // (no farm key: the server keeps the one it has)
    prefs: ME.save?.prefs ?? {},
  });
  R.flush = () => {
    clearTimeout(timer);
    if (!pending) return;
    const body = JSON.stringify({ save: pending() });
    pending = null;
    if (body.length > 64000) return; // (over the server's 64 KB: the last one that fitted stays)
    fetch(API + "/save" + NETQ, { method: "POST", headers: { "content-type": "application/json" }, body, credentials: "same-origin", keepalive: true }).catch(() => {});
  };
  /** Keeps the field (and the farm) on this device now and on the server a moment later; tells the HUD. */
  R.save = (what = "save") => {
    field.at = Date.now();
    store("field", field);
    store("farm", R.farm ? { ...R.farm, at: Date.now() } : null);
    if (SIGNED && ME.online !== false) {
      pending = buildSave;
      clearTimeout(timer);
      timer = setTimeout(R.flush, 2500);
    }
    emit(what);
  };
  addEventListener("pagehide", R.flush);

  // --- what you have ---
  R.have = (id) => (isMaterial(id) && SIGNED ? loot[id] || 0 : field.bag[id] || 0);
  R.setLoot = (next) => {
    for (const k of Object.keys(loot)) delete loot[k];
    Object.assign(loot, next ?? {});
    emit("loot");
  };
  addEventListener("realm:kill", (e) => e.detail?.result?.loot && R.setLoot(e.detail.result.loot)); // (a kill's drop: realm-foes.js)

  // --- names and pictures ---
  const ITEM = (id) => GAME?.ITEMS?.[id] ?? null;
  R.ITEM = ITEM;
  R.nameOf = (id) => (ITEM(id) || CONSUMABLES[id] || LOOT[id] || FARM_ITEMS[id] || { name: String(id).replace(/_/g, " ") }).name;
  R.iconOf = (id) => {
    if (CONSUMABLES[id]) return esc(CONSUMABLES[id].emoji);
    if (FARM_ITEMS[id]) return esc(FARM_ITEMS[id].emoji);
    if (LOOT[id]) return esc(LOOT[id].emoji);
    const src = ITEM(id) && pieceIcon(id);
    return src ? `<img src="${esc(src)}" alt="">` : "❓";
  };
  R.infoOf = (id) => {
    const it = ITEM(id);
    if (it) {
      const r = GAME.RARITIES[it.rarity];
      return `${r.label} ${GAME.SLOT_LABELS[it.slot]} · ${Object.entries(it.stats).filter(([, v]) => v).map(([k, v]) => `${v > 0 ? "+" : ""}${v} ${GAME.STAT_LABELS[k]}`).join(" ")}`;
    }
    if (CONSUMABLES[id]) return CONSUMABLES[id].smoke ? `Vanish for ${CONSUMABLES[id].smoke} s (N)` : `Restores ${CONSUMABLES[id].heal} HP`;
    if (FARM_ITEMS[id]) return FARM_ITEMS[id].info;
    return LOOT[id]?.fossil ? "Fossil" : "Monster drop";
  };
  R.rarityColor = (id) => (ITEM(id) ? GAME.RARITIES[ITEM(id).rarity].color : null);

  // --- the server's calls ---
  /** Materials spent (sold, or used in a potion): a Send ID's on the server, a guest's from the bag. */
  R.spend = async (use) => {
    const mats = Object.fromEntries(Object.entries(use).filter(([id, n]) => isMaterial(id) && n > 0));
    if (!Object.keys(mats).length) return true;
    if (!SIGNED) {
      for (const [id, n] of Object.entries(mats)) field.bag[id] = Math.max(0, (field.bag[id] || 0) - n);
      return true;
    }
    const r = await call("/spend", { use: mats });
    R.setLoot(r.loot);
    return true;
  };
  R.fossil = async (found) => {
    const r = await call("/fossil", { found });
    if (r?.loot) R.setLoot(r.loot);
    return r;
  };
  /** Your loot on-chain (the operator's realmGrant, within today's caps). */
  R.claim = async () => {
    const r = await call("/claim", {});
    const got = Object.entries(r.granted || {}).filter(([, n]) => n > 0);
    for (const [id, n] of got) (loot[id] = Math.max(0, (loot[id] || 0) - n)), (held[id] = (held[id] || 0) + n);
    emit("loot");
    return got;
  };
  R.plots = () => call("/plots");
  /** An on-chain move through the game server's relay (no wallet pop-up). */
  R.relay = async (fn, args = []) => {
    const ethers = await loadEthers();
    const Iface = ethers.Interface || ethers.utils?.Interface;
    const data = new Iface(ABI).encodeFunctionData(fn, args);
    const res = await fetch("/api/rh/relay" + NETQ, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data }), credentials: "same-origin" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) throw Object.assign(new Error(j.error || `The relay said ${res.status}`), { status: res.status, body: j });
    return j;
  };
  let catP = null;
  R.catalogue = () =>
    (catP ??= fetch("/meta/realm-catalogue.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((c) => {
        if (!c) return { items: [], materials: [], recipes: [], ids: {}, item: {} };
        c.ids = {};
        c.item = {};
        c.items.forEach((it, i) => ((c.ids[it.key] = i + 1), (c.item[it.key] = it)));
        return c;
      }));

  // --- your hero's gear: commons free for every hero, anything rarer once you hold it ---
  const chainHero = () => Boolean(SIGNED && ME.module && ME.hero);
  R.chainHero = chainHero;
  R.isCommon = (id) => ITEM(id)?.rarity === "common";
  R.canWear = (id) => R.isCommon(id) || (ME.owned?.[id] ?? 0) > 0;
  /** The character this page plays: the on-chain hero (an outfit changed here a moment ago, until it's mined), else this device's. */
  R.character = () => {
    const local = load("character");
    if (chainHero()) {
      const eq0 = {};
      for (const [s, id] of Object.entries(ME.loadout || {})) if (id) eq0[s] = id;
      const eq = local?.at && Date.now() - local.at < 120000 && local.equipment ? local.equipment : eq0;
      const worn = {};
      for (const [s, id] of Object.entries(eq || {})) if (id && R.canWear(id)) worn[s] = id;
      return { name: ME.hero.name || ME.name || "Hero", cls: ME.hero.cls, skin: ME.hero.skin | 0, hs: ME.hero.hs, hc: ME.hero.hc | 0, equipment: worn };
    }
    return local;
  };
  R.wearing = () => ({ ...(R.character() ?? DEFAULT_CHAR).equipment });
  const sameOutfit = (a, b) => (GAME?.SLOTS ?? []).every((k) => (a?.[k] || null) === (b?.[k] || null));
  /** HP / ATK / DEF / MAG: an on-chain hero's are the diamond's while it wears what the chain says; else class and gear. */
  R.statsNow = () => {
    const c = R.character(), eq = { ...(c ?? DEFAULT_CHAR).equipment };
    if (chainHero() && ME.stats?.hp > 0 && sameOutfit(eq, ME.loadout)) return { hp: ME.stats.hp | 0, atk: ME.stats.atk | 0, def: ME.stats.def | 0, mag: ME.stats.mag | 0 };
    if (c && GAME?.BASE?.[c.cls]) {
      const s = GAME.computeStats(c.cls, GAME.migrateEquipment(eq));
      return { hp: s.hp, atk: s.atk, def: s.def, mag: s.mag };
    }
    if (ME.stats?.hp > 0) return { hp: ME.stats.hp | 0, atk: ME.stats.atk | 0, def: ME.stats.def | 0, mag: ME.stats.mag | 0 };
    const s = { hp: 100, atk: 10, def: 4, mag: 2 };
    for (const id of Object.values(eq)) for (const k in s) s[k] += ITEM(id)?.stats?.[k] || 0;
    return s;
  };
  /** The weapons in your Sendling's hands. */
  R.loadout = () => {
    const eq = R.wearing();
    return { rhand: eq.rhand || "iron_sword", ...(eq.lhand ? { lhand: eq.lhand } : {}) };
  };
  let equipTimer = 0, equipLast = "";
  /** Wears a piece (a hand item in the hand asked for): kept here, and on-chain for a chain hero (realmEquip, debounced). */
  R.equip = (id, slot) => {
    const it = ITEM(id);
    if (!it || !R.canWear(id)) return false;
    slot = GAME.fits(it, slot) ? slot : it.slot;
    const ch = R.character() ?? JSON.parse(JSON.stringify(DEFAULT_CHAR));
    const eq = { ...ch.equipment };
    for (const h of ["rhand", "lhand"]) if (h !== slot && eq[h] === id) delete eq[h]; // (one item, one hand)
    eq[slot] = id;
    store("character", { ...ch, equipment: eq, at: Date.now() });
    if (chainHero()) {
      clearTimeout(equipTimer);
      equipTimer = setTimeout(async () => {
        try {
          const c = await R.catalogue();
          const ids = ["head", "eyes", "body", "rhand", "lhand", "feet", "pet"].map((s) => c.ids[eq[s]] || 0);
          if (ids.join() === equipLast) return;
          await R.relay("realmEquip", [ids]);
          equipLast = ids.join();
        } catch (e) {
          emit({ error: e.message });
        }
      }, 1500);
    }
    emit("equip");
    return true;
  };
  return R;
}
