// The Sendlands' systems on the Universe's engine (land mode): the host adapter. realm/citadel/index.js and its parts
// (ui.js, vault.js, world.js, spirit.js, gather.js, legends.js) were written against the realm engine's page; this
// builds the same `ctx` (SPEC.md "The client hook") from the Universe's own parts and starts them on it:
//
//   P                 meta.player.pos (x and z in metres; its y is the world's own)
//   toScreen, floatText, burst   heights over the ground at (x, z) (the realm's ground was flat at 0)
//   toast, floatText  the Universe's toasts (js/ui.js) and words floating over the world (its labels layer)
//   chatLine, mp      the chat dock and the realm socket's room `citadel` (presence.js)
//   setModal, modalOpen, chatOpen   a land sheet, dialogue or mini-game holds the controls (controls.hold); the
//                     Universe's Menu and panels count as modal too
//   action()          what E does here: one entry in meta.interact, its words on the Universe's prompt
//   hp, mana, stats   the Universe's combat layer's (js/meta/combat/: its fighter, its HUD at the bottom)
//   combat            combat.js: that layer on the land (its space, foes, falls and the rim's PvP)
// and gives the land's sheets their places in the Universe: the Menu's land section (menu.js setLand), the land card's
// buttons, K J B G, and Esc closing the land's own layer first (world.js asks escape()).
import { seeing } from "../../vr/see.js";
import * as THREE from "three";
import { NET } from "../../net.js";
import { toast } from "../../ui.js";
import { Menu, panelIsOpen } from "../menu.js";
import { sfx } from "/realm/world3d/sfx.js";
import { landCombat } from "./combat.js";
import { createPresence } from "./presence.js";
import { createGuide } from "./guide.js";


export async function startHost({ meta, hud, layer, A, art, artHooks, cat, map, placeFromSave = true, ground = null }) {
  const { player, controls, interact, camera, engine: eng } = meta;
  const phone = matchMedia("(pointer: coarse)").matches;
  const labelsEl = meta.host.querySelector(".meta-labels");
  const v = new THREE.Vector3();
  // the land's systems were written for the realm's flat ground: every height they give is over the ground under it
  const groundY = (x, z) => (ground ? ground.room?.floor ?? ground.groundAt(x, z) : 0); // (in a room: its floor)
  /** World → the labels layer's pixels ([x, y]), or null behind you; y over the ground at (x, z). */
  const toScreen = (x, y, z) => {
    v.set(x, y + groundY(x, z), z).project(seeing(camera));
    if (v.z > 1) return null;
    return [((v.x + 1) / 2) * eng.canvas.clientWidth, ((1 - v.y) / 2) * eng.canvas.clientHeight];
  };

  // --- who you are (the realm hero's on-chain stats still count) and the chain the realm calls go to ---
  const NETQ = NET.testnet ? "?net=testnet" : "";
  window.REALM ??= { NETQ, go: (href) => location.assign(href) }; // (realm/citadel/net.js reads its NETQ)
  const ME = (await fetch(`/api/rh/meta/realm${NETQ}`, { credentials: "same-origin", headers: { accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) ?? { account: 0 };
  const st = ME.stats;
  const base = st && st.hp > 0 ? { hp: st.hp | 0, atk: st.atk | 0, def: st.def | 0, mag: st.mag | 0 } : { hp: 100, atk: 10, def: 4, mag: 2 };

  let F = null; // the fight (combat.js), once it's up: its health, mana and stats are yours
  const presence = createPresence({ meta, layer, place: () => "The Sendlands", hp: () => (F ? [F.ctx.hp(), F.ctx.stats().hp] : null) });

  if (!document.querySelector('link[href$="/realm/citadel/ui.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/realm/citadel/ui.css" }));
  // --- the land card: the region's row (ui.js's band), the Pack and the way home, the tracked quest (your health and
  // mana are the combat layer's pill) ---
  const card = document.createElement("div");
  card.className = "cit-hud";
  card.id = "citHud";
  presence.chat.els.column.prepend(card); // (the Universe's left column, over its guest banner and the chat dock: they never meet)
  const btns = document.createElement("div");
  btns.className = "cit-hud-btns";
  btns.innerHTML = `<button type="button" class="cit-hud-btn" data-go="bag" data-tip="Your pack and the Vault (B)" aria-label="Pack and Vault (B)"><span aria-hidden="true">🎒</span><b>Pack</b></button><button type="button" class="cit-hud-btn home" data-go="leave" data-tip="Back to Sendy Universe" aria-label="Back to Sendy Universe"><span aria-hidden="true">⟵</span><b>Universe</b></button>`;
  // --- words over the world, sparks ---
  function floatText(x, y, z, text, color = "#fff8ee") {
    const pt = toScreen(x, y, z);
    if (!pt) return;
    const el = document.createElement("span");
    el.className = "cit-float";
    el.textContent = text;
    el.style.setProperty("--c", color);
    el.style.left = `${pt[0]}px`;
    el.style.top = `${pt[1]}px`;
    labelsEl.append(el);
    setTimeout(() => el.remove(), 1500);
  }
  const burst = (x, y, z, color, n = 12) => meta.fx?.sparks?.(x, y + groundY(x, z), z, color, n);

  // --- moving you: a waystone, a fall, the land's own save; never into a portal (it would send you straight home) ---
  const portals = meta.layout.portals ?? [];
  function tp(x, z) {
    const ring = portals.find((r) => (x - r.x) ** 2 + (z - r.z) ** 2 < 9);
    if (ring) [x, z] = [ring.x + Math.sin(ring.ry ?? 0) * 4.5, ring.z + Math.cos(ring.ry ?? 0) * 4.5];
    meta.snapTo([x, groundY(x, z) + 0.6, z], player.yaw);
    meta.cam.snap(player);
    presence.flush();
  }

  const ctx = {
    THREE,
    scene: meta.scene,
    camera,
    A,
    ME,
    SIGNED: Number(ME.account) > 0,
    P: player.pos,
    PHONE: phone,
    mp: { channel: presence.channel },
    art: artHooks,
    landArt: art,
    labelsEl,
    hudEl: card,
    bagSheet: true,
    placeFromSave,
    toScreen,
    floatText,
    burst,
    toast: (m) => toast(m),
    chatLine: (name, msg, sys) => presence.chatLine(name, msg, sys),
    sfx: (name, power) => sfx(name, power),
    setModal: (on) => (document.body.classList.toggle("cit-held", Boolean(on)), on ? controls.hold("cit") : controls.release("cit")), // (cit-held: ui.css hides what floats)
    modalOpen: () => controls.held || Menu.isOpen() || panelIsOpen(),
    chatOpen: () => presence.chat.isOpen,
    tp,
    leave: () => location.assign("/world"), // (pagehide keeps where you were here: world.js rememberPos)
    room: () => meta.landRooms?.inside() ?? null, // the room you're in (rooms-3d.js): its id, or null
  };
  // --- the fight: the Universe's combat layer on the land (its foes, falls, the rim's PvP) ---
  const realmLook = Object.fromEntries(Object.entries(ME.loadout ?? {}).filter(([k, v]) => v && (k === "rhand" || k === "lhand")));
  const fight = (F = await landCombat({ meta, hud, layer, cat, base, loadout: realmLook, ME, presence }));
  const fc = fight.ctx;
  Object.assign(ctx, {
    combat: fight.combat,
    hp: fc.hp,
    setHp: fc.setHp,
    mana: fc.mana,
    setMana: fc.setMana,
    stats: fc.stats,
    fainted: fc.fainted,
    monsters: fc.monsters,
    MONSTERS: fc.MONSTERS,
    spawnMonster: fc.spawnMonster,
    spawnAt: (key, x, z) => fight.land.foes?.spawn?.(key, x, z, { wave: true }), // (a beacon's hold wave: world.js)
    groundAt: fc.groundAt,
    free: fc.free,
    lootKey: "E",
  });

  // --- the systems ---
  const SYS = await (await import("/realm/citadel/index.js")).start(ctx);
  fight.attach(SYS);
  const guide = (ctx.guide = createGuide({ meta, ctx, S: SYS.state() })); // (always one next step, and the way to it)
  card.querySelector("#citBand")?.after(btns);
  btns.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    if (b.dataset.go === "bag" && SYS.ui.sheetOpen("bag")) return SYS.ui.closeSheet();
    SYS.open(b.dataset.go);
  });
  // E: the land's anchors, sites, givers and graves (index.js action()), on the Universe's prompt
  let act = null;
  const verbOf = (a) => {
    const t = String(a?.text ?? "").replace(/^Press E to /, "").replace(/^Press E at /, "Use ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  // (interact.js copies an entry's fields when it's added: a new verb is a new entry)
  let offAct = () => {}, actVerb = null;
  function setAct(a) {
    act = a;
    const verb = a ? verbOf(a) : null;
    if (verb === actVerb) return;
    actVerb = verb;
    offAct();
    offAct = verb == null ? () => {} : interact.add({ id: "land:act", at: () => player.pos, radius: 1, priority: 3, verb, label: "", onInteract: () => act?.run?.() });
  }

  // --- the Menu: the land's sheets, its map ---
  const open = (what) => () => SYS.open(what);
  Menu.setLand({
    id: "citadel",
    name: "The Sendlands",
    icon: "⚔️",
    accent: "#ffb340",
    entries: [
      { id: "skills", icon: "📈", label: "Skills", sub: "Levels and talents · K", open: open("skills") },
      { id: "quests", icon: "📜", label: "Quests", sub: "The Path of the Flame, and the rest · J", open: open("quests") },
      { id: "bag", icon: "🎒", label: "Pack and Vault", sub: "What you carry, what's safe · B", open: open("bag") },
      { id: "vault", icon: "🏦", label: "The Vault", sub: "Bank, withdraw, wear your gear", open: open("vault") },
      { id: "barter", icon: "🛒", label: "Barter Row", sub: "Sparks for Sparks at the four stalls", open: open("barter") },
      { id: "exchange", icon: "⚖️", label: "The Exchange", sub: "Citadel items for SEND", open: open("exchange") },
      { id: "legends", icon: "🏆", label: "Hall of Legends", sub: "The land's top heroes", open: open("legends") },
      { id: "practice", icon: "🕯️", label: "Daily practices", sub: "The Sage keeps them", open: open("practice") },
      { id: "build", icon: "🛠️", label: "Build", sub: "Campfire, shrine, bridge, sign · G", open: open("build") },
      { id: "leave", icon: "⟵", label: "Sendy Universe", sub: "Leave the Sendlands", open: open("leave") },
    ],
    map: () => map.full(),
  });

  // M is the Universe's (its Menu, on the land's map): with a dialogue up the world's controls leave it be, and the 2D
  // game's own M (engine/input.js: "back to the front door") would take you out of the land, so it stops here
  const keepM = (e) => {
    if (e.code !== "KeyM" || e.metaKey || e.ctrlKey || e.altKey || e.target?.closest?.("input, textarea, select, [contenteditable]")) return;
    e.stopImmediatePropagation();
  };
  addEventListener("keydown", keepM, true);
  // K and J are the land's skills and quests (as on the realm's land): the combat layer reads them as a cast and a swing
  // (controls.js), so here they're taken back off its queue before it sees them; a click still swings, a right-click
  // casts, the touch kit's and a gamepad's buttons too. (With a land sheet open the controls are held: index.js's own
  // K and J close it.)
  function landKeys() {
    const q = controls.state.fight?.queue;
    if (!q?.length) return;
    for (let i = q.length - 1; i >= 0; i--) {
      const e = q[i];
      if (e.src !== "key" || !["swingDown", "swingUp", "swingCancel", "cast"].includes(e.act)) continue;
      q.splice(i, 1);
      if (e.act === "swingDown") SYS.open("quests");
      if (e.act === "cast") SYS.open("skills");
    }
  }

  return {
    ctx,
    sys: SYS,
    fight,
    presence,
    /** Right after you move (world.js's land hook): the fight, then J and K for the land's sheets. */
    afterPlayer(dt, t, reduced) {
      landKeys();
      fight.update(dt, t, reduced);
    },
    update(dt, t) {
      setAct(fight.hook.fainted ? null : meta.landRooms?.action() ?? SYS.action()); // (a room's door, way out or station first)
      guide.update(dt, performance.now());
      fight.land.foes?.want?.(guide.goal()?.foe ?? null);
      SYS.update(dt, performance.now());
      presence.update(dt, t);
    },
    /** Esc: the land's own top layer first (a mini-game, a card, a dialogue, a sheet); false leaves Esc to the Universe. */
    escape() {
      if (SYS.games.active()) return SYS.games.cancel(), true;
      if (SYS.ui.holding()) return SYS.ui.closeTop(), true;
      return false;
    },
    dispose() {
      removeEventListener("keydown", keepM, true);
      offAct();
      Menu.setLand(null);
      guide.dispose();
      fight.dispose();
      presence.dispose();
      card.remove();
    },
  };
}
