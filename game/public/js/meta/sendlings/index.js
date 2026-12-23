// Sendlings in Sendy's Universe (contracts/sendlings/SENDLINGS.md): your avatar is the Sendling your Send ID plays as.
//
//   import { installSendlings } from "./meta/sendlings/index.js";  installSendlings();   (once, at boot)
//
// This file is light (no three.js until a look is drawn): it reads the Sendling you play as from the chain
// (sendlingAccount, sendlingInfo, wardrobeWornOf), hands it to the social layer (players.setMine), which draws it on
// you (sendlings/dress.js: its tint pack, eyes and everything it wears), and tells the world when it changed so
// everyone around sees it ({t:"look"}: the server re-reads the chain and sends the card's `sendling`). The HUD's 🧸
// pill sits with the shards and stars: your free Toy Box while it waits (a gentle prompt, once), then your
// Sendling's name, level and Frenship. The sheet (Menu → 🧸 My Sendling) is panel.js.
// `window.metaSendlings` is the API for tests and the console.
import { onTx } from "../../chain.js";
import { h } from "../../ui.js";
import { RH, onRh } from "../../sendrh/rh.js";
import { isGuest } from "../../engine/guest.js";
import { bus } from "../bus.js";
import { Menu, openPlace, panelIsOpen } from "../menu.js";
import { isSendlingId, lookKey, onNewAccount, pieceOf, scanCache } from "./data.js";

/** A ledger id whose move can change a look: a Sendling, a wardrobe copy or a Season Hall item. */
const looksMoved = (id) => isSendlingId(id) || Boolean(pieceOf(id));

const S = { installed: false, world: null, pill: null, mine: null, key: "none", reading: null, again: false, prompted: false, timer: 0, pending: [], chainNow: null };
const lazy = () => import("./chain.js");

/** Opens the 🧸 My Sendling sheet (focus: "box" | "mine" | "dress" | "care" | "more"; "dress" is the one wardrobe,
 *  `slot` the slot it shows what fits). */
export function openSendling(focus = null, slot = null) {
  return import("./panel.js").then((m) => m.openSendlingSheet({ focus, slot }));
}

/** Wires the Sendlings into the game (idempotent). */
export function installSendlings() {
  if (S.installed) return;
  S.installed = true;
  if (!document.querySelector('link[href="/css/meta-sendlings.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-sendlings.css" }));
  // a new Send ID: its own box list and Sendling (never every session refresh rh.js reports: R38 of the c0b2dc9 check)
  onRh(onNewAccount(() => RH.account, () => (boxIds.bump(), refresh())));
  // your own moves: a Sendling or wardrobe event, or a ledger item moving, may change how you look
  onTx((t) => {
    if (!t?.status) return;
    if ((t.logs ?? []).some((l) => /^(Sendling|Wardrobe|Season|Rental|DayCare)/.test(l?.name ?? "") || (l?.name === "Transfer" && l.args?.length >= 5 && looksMoved(l.args[3] ?? l.args.id)))) {
      boxIds.bump(); // a box may have come or gone: the pill's list is read again (a scan already running is dropped)
      refresh();
    }
  });
  const w = window.meta;
  if (w?.engine && w.host?.isConnected) attach(w);
  bus.on("ready", ({ world }) => attach(world));
  window.metaSendlings = api;
}

function attach(world) {
  if (S.world === world) return;
  S.world = world;
  addPill(world);
  refresh();
  clearInterval(S.timer);
  // ride-along XP levels it up and Frenship grows while you play: a light re-read every minute while the world shows
  S.timer = setInterval(() => !document.hidden && world.flags?.visible !== false && refresh(), 60_000);
}

// --- reading the chain ----------------------------------------------------------------------------------------
/** Re-reads the Sendling you play as and puts it on you (coalesced: one read at a time, one more if asked meanwhile). */
export function refresh() {
  if (S.reading) {
    S.again = true;
    return S.reading.then(() => S.reading ?? S.mine); // (the read after this one: what the caller asked for)
  }
  S.reading = (async () => {
    try {
      const c = await lazy();
      if (!c.hasSendlings() || !(RH.account > 0) || isGuest()) S.mine = null;
      else {
        S.mine = await c.readMine();
        if (S.mine && !S.mine.active) S.mine.boxes = await boxStates(c).catch(() => null);
      }
      const kit = await import("../../screens/kit.js");
      S.chainNow = { t: await kit.now(), at: Date.now() }; // the chain's clock (the Day Care's stay runs on it, not this device's)
      await wearMine();
      // its emote slots (emotes are items now: social/emote-picks.js), and the starter set and earned ones in
      import("../social/emote-picks.js").then((m) => m.syncEmotes(S.mine?.active ?? null)).catch(() => {});
      drawPill();
      maybePrompt();
    } catch (e) {
      console.warn("Sendlings: couldn't read your Sendling", e?.message ?? e);
    } finally {
      S.reading = null;
      if (S.again) {
        S.again = false;
        refresh();
      }
    }
    return S.mine;
  })();
  return S.reading;
}

/**
 * Without a Sendling to play as: what waits in the boxes the Send ID holds (for the pill's words). The list of ids is a
 * scan of every serial (sendlingIdsOf), so it is read once, then again only after your own Sendling or ledger moves, a
 * new Send ID, or BOX_IDS_MS (S22 of the 78d93b3 audit: it was re-scanned on every minute's refresh); the minute's
 * refresh re-reads only those boxes.
 */
const BOX_IDS_MS = 10 * 60_000;
const boxIds = scanCache(BOX_IDS_MS);
async function boxStates(c) {
  const ids = await boxIds.get(String(RH.account), () => c.idsOf());
  const infos = await Promise.all(ids.slice(0, 12).map((id) => c.infoOf(id)));
  const st = infos.map((v) => Number(v.status));
  return { sealed: st.filter((s) => s === 1).length, opening: st.filter((s) => s === 2).length, opened: st.filter((s) => s === 3).length, adopted: st.filter((s) => s === 4).length };
}

/** Hands your Sendling to the social layer (which draws it on you); tells the world when it changed. */
async function wearMine() {
  const look = S.mine?.look ?? null;
  const key = lookKey(look);
  const changed = key !== S.key;
  S.key = key;
  // a world with no social layer yet (a World Kit world never has one; a land brings its own a moment later): your
  // Sendling goes on you straight away all the same, never Sendy's own look in its place (chosen.js)
  if (!window.metaSocial?.players && (look || S.direct)) await wearDirect(look);
  const social = await socialReady();
  if (!social) return;
  await social.players.setMine({ sendling: look, chain: true });
  if (changed) social.sendLook?.();
}
const direct = {}; // dressAvatar's token for you when no social layer dresses you
async function wearDirect(look) {
  const av = S.world?.avatar;
  if (!av) return;
  S.direct = Boolean(look);
  const [{ dressAvatar }, wrap] = await Promise.all([import("./dress.js"), import("../wrap.js")]);
  await av.ready;
  await dressAvatar(av, { sendling: look }, direct);
  wrap.setMyWrap(await wrap.wrapOfLook(look)); // (its Vehicle wrap on whatever you ride, as players.setMine does)
}
async function socialReady() {
  for (let i = 0; i < 40; i++) {
    if (window.metaSocial?.players) return window.metaSocial;
    if (!S.world) return null;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

// --- the pill ---------------------------------------------------------------------------------------------------
function addPill(world) {
  const layer = world.host.querySelector(".meta-layer");
  if (!layer) return;
  S.pill?.remove();
  S.pill = h(
    "button.fun-pill.sl-pill",
    { type: "button", hidden: true, "data-tip": "Your Sendling: the character you play as", "aria-label": "My Sendling", onclick: () => pillClick() },
    h("span.fun-pill-icon", { "aria-hidden": "true" }, "🧸"),
    h("b.sl-pill-n"),
    h("small.sl-pill-sub"),
  );
  const put = (tries = 0) => {
    const col = layer.querySelector(".fun-hud");
    if (col) col.prepend(S.pill);
    else if (tries < 40) setTimeout(() => put(tries + 1), 250);
    else layer.append(h("div.fun-hud.sl-hud", S.pill));
  };
  put();
}

const chainT = () => (S.chainNow ? S.chainNow.t + (Date.now() - S.chainNow.at) / 1000 : Date.now() / 1000);
/** A stay's time left, short: "2 d 4 h", "5 h 12 m", "40 m". */
const stayLeft = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400), hr = Math.floor((s % 86400) / 3600), mi = Math.floor((s % 3600) / 60);
  return d ? `${d} d ${hr} h` : hr ? `${hr} h ${mi} m` : `${Math.max(1, mi)} m`;
};
/** At the Day Care now: its stay ({ until, ... }) while the paid time runs, else null. */
const atDayCare = () => {
  const c = S.mine?.care;
  return c && c.until > chainT() ? c : null;
};
function drawPill() {
  const p = S.pill;
  if (!p) return;
  const m = S.mine;
  p.hidden = !m;
  if (!m) return;
  const set = (icon, name, sub, tip, cls = "") => {
    p.querySelector(".fun-pill-icon").textContent = icon;
    p.querySelector(".sl-pill-n").textContent = name;
    p.querySelector(".sl-pill-sub").textContent = sub;
    p.dataset.tip = tip;
    p.setAttribute("aria-label", tip);
    p.className = `fun-pill sl-pill ${cls}`.trim();
  };
  if (!m.account.starterClaimed) return set("🎁", "Free Toy Box", "", "Every Send ID gets one free Toy Box: ten Sendlings inside, you pick the one you play as", "is-new");
  if (!m.active) {
    const b = m.boxes ?? {};
    if (b.opened) return set("💛", "Pick your Sendling", "10 inside", "Your Toy Box is open: pick the Sendling you'll play as", "is-new");
    if (b.opening) return set("🎲", "Toy Box", "settling…", "Your Toy Box is opening: the next block picks the ten inside");
    if (b.sealed) return set("📦", "Open your Toy Box", "", "You have a sealed Toy Box: open it to see the ten Sendlings inside", "is-new");
    if (b.adopted) return set("🧸", "Play as one", "", "You have Sendlings but play as none: pick one to play as");
    return set("🧸", "Sendlings", "", "Your Sendlings: Toy Boxes, dressing, Frenship");
  }
  const lv = `Lv ${Number(m.info.level)}`;
  const care = atDayCare();
  if (care) {
    const left = stayLeft(care.until - chainT());
    return set("🏡", `${m.look.name} · Day Care`, `${left} left`, `${m.look.name} is at the Sendling Day Care until its paid time ends (${left} left): its Frenship doesn't fall while it stays. Frenship and XP still only come from playing.`, "is-care");
  }
  const fren = Number(m.info.friendship);
  set("🧸", m.look.name, lv, `${m.look.name}, the Sendling you play as (level ${Number(m.info.level)}, ${fren} Frenship: a point each day you play and earn XP): dress it, feed it, pick another`);
}

async function pillClick() {
  const m = S.mine;
  if (m?.active && atDayCare()) return void openPlace("daycare");
  openSendling(!m?.account?.starterClaimed || !m?.active ? "box" : "care");
}

/** The gentle prompt for a player whose free Toy Box still waits: Sendy says it once, a little after arriving. */
function maybePrompt() {
  if (S.prompted || !S.mine || S.mine.account.starterClaimed) return;
  S.prompted = true;
  setTimeout(() => {
    if (Menu.isOpen() || panelIsOpen() || !S.mine || S.mine.account.starterClaimed) return;
    window.metaFun?.hud?.say?.("Psst: every Send ID gets a free Toy Box! Ten Sendlings inside, and the one you pick is you, on the chain.", { actions: [["🎁 See my Toy Box", () => openSendling("box"), "Open My Sendling: claim your free Toy Box"]], ms: 12000 });
  }, 9000);
}

// --- a little show on your avatar --------------------------------------------------------------------------------
/**
 * A pat (hearts and a happy squish) or a treat (a munch and sparkles) on your avatar in the world. While a sheet
 * covers the world it waits, and plays as you come back to it.
 */
export function celebrate(kind = "pat") {
  S.pending.push(kind);
  if (S.pending.length > 1) return;
  const run = () => {
    const w = S.world;
    if (!w) return void (S.pending.length = 0);
    if (Menu.isOpen() || panelIsOpen() || w.flags?.under || w.flags?.visible === false) return void setTimeout(run, 250);
    const k = S.pending.shift();
    show(w, k);
    if (S.pending.length) setTimeout(run, 900);
  };
  run();
}
function show(w, kind) {
  const av = w.avatar, p = w.player?.pos;
  if (!av || !p) return;
  av.gesture(kind === "pat" ? "Cheer" : "Talk", 1.4);
  av.squash(kind === "pat" ? -0.5 : 0.35);
  w.fx?.sparks?.(p.x, p.y + 1.7, p.z, kind === "pat" ? "#ff7ac0" : "#ffbf3a", 18);
  const pop = h("div.meta-emote-pop.sl-pop", h("span", h("i", kind === "pat" ? "💛" : "😋"), h("b", kind === "pat" ? "+Pat" : "Yum!")));
  const tag = w.labels.add({ anchor: av.root, el: pop, y: 2.9, far: 80, priority: 4 });
  tag.force = true;
  setTimeout(() => tag.remove(), 1800);
}

const api = {
  refresh,
  open: openSendling,
  celebrate,
  /** No free-Toy-Box prompt this session (the first-Sendling present is showing it: arrive.js). */
  hush: () => void (S.prompted = true),
  get mine() {
    return S.mine;
  },
  get pill() {
    return S.pill;
  },
};
