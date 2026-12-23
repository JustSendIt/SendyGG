// A Kingdom Realm area's install in land mode (world.js calls it once the sky is up, or straight away under the ground
// and indoors): its light (the Mine's dark and your lantern, the Blacksmith's warm room; outdoors the Universe's own day
// and night), its art (realm/areas/art.js), the minimap and the Menu's map, the doors between areas (walk onto one, or
// E: the Lair's mouth, the Blacksmith, the Colosseum's gates, the Mine's ladders, the way out of a room, the docks'
// sloop to the sea), the townsfolk, the names over the buildings, your players' room on the realm socket, the fight
// (realm-foes.js) and the area's features (realm-features.js). Returns the land hook world.js runs each frame.
import * as THREE from "three";
import { NET } from "../../net.js";
import { toast } from "../../ui.js";
import { handOff } from "../../nav.js";
import { REALM_AREAS } from "../../routes.js";
import { Menu } from "../menu.js";
import { buildRealmArt, smallCastNoShadow } from "/realm/areas/art.js";
import { makeSendyNpc, makeSendlingHero } from "/realm/lib/sendy3d.js";
import { streamObject } from "../stream.js";
import { installLandMap } from "./map.js";
import { createPresence } from "./presence.js";
import { realmFight } from "./realm-foes.js";
import { FEATURES, featureKey } from "./realm-features.js";
import { createRealmState } from "./realm-state.js";
import { installPlayer } from "./realm-player.js";
import { OVERWORLD } from "./realm.js";
import { escCode as esc } from "../../helpers.js";

// the townsfolk are Sendy's NPCs, by name (world3d/main.js TOWNSFOLK); anyone else a Sendling in their kit
const TOWNSFOLK = { "Ser Knight": "bull", Mira: "shibe", "Old Fenn": "wizard", Pip: "raccoon", Wren: "ribbit", Tilda: "upbot", "Farmer Bo": "rooster", Kit: "sendy" };

/** An old realm link (/realm/world3d/?area=cave&from=fields, /realm/sea3d/?from=docks, /world) → { path, state }. */
export function realmHref(href) {
  const u = new URL(href, "https://sendy.gg");
  const q = u.searchParams, state = {};
  for (const k of ["from", "plot"]) if (q.has(k)) state[k] = q.get(k);
  if (/^\/realm\/world3d\/?/.test(u.pathname)) return { path: `/${REALM_AREAS[q.get("area")] ?? REALM_AREAS.fields}`, state };
  if (/^\/realm\/sea3d\/?/.test(u.pathname)) return { path: "/kingdomsea", state };
  return { path: u.pathname, state };
}

export async function install({ meta, hud, layer, lights, sky, spec }) {
  const { scene, camera, engine: eng, player, interact, labels } = meta;
  const g = spec.grid, A = g.A, F = g.flags, P = player.pos;
  const step = (text, pct) => window.SendyLoading?.isOpen && window.SendyLoading.step(text, pct);

  // --- light: under the ground and indoors the old engine's (no sky), outdoors the Universe's day and night ---
  let lantern = null;
  if (sky) for (const k of ["sea", "mountains"]) if (sky[k]) sky[k].visible = false; // (the realm has its own sea and ranges)
  if (!spec.sky) {
    if (sky?.sky) sky.sky.visible = false;
    scene.background = new THREE.Color(F.INDOOR ? "#1c130c" : "#07040e");
    scene.fog = F.INDOOR ? new THREE.Fog("#1c130c", 40, 90) : new THREE.Fog("#07040e", 8, 30);
    lights.hemi.color.set(F.INDOOR ? "#ffe8c8" : "#9a8ac8");
    lights.hemi.groundColor.set(F.INDOOR ? "#3a2818" : "#1a1028");
    lights.hemi.intensity = F.INDOOR ? 1.0 : 0.5;
    lights.key.color.set("#fff2dc");
    lights.key.intensity = F.INDOOR ? 0.9 : 0.35;
    lights.fill.intensity = F.INDOOR ? 0.2 : 0.1;
    lights.sunBack.intensity = 0;
    meta.lamplit = Boolean(F.INDOOR); // (its lamps are lit: no aura in here, world.js)
    // underground you carry a warm lantern
    if (F.UNDER) scene.add((lantern = new THREE.PointLight("#ffc890", 14, 10, 1.4)));
  }

  // --- the art ---
  step("Painting the ground", 90);
  const art = await buildRealmArt({ scene, renderer: eng.renderer, stream: meta.stream, g, P, progress: () => new Promise((r) => setTimeout(r, 0)) });
  meta.landArt = art;
  requestAnimationFrame(() => setTimeout(() => art.saveGround(), 2000));
  const map = installLandMap({ hud, art, size: [g.W, g.H], portals: meta.layout.portals });
  const tags = [];
  const tag = (x, y, z, html, o = {}) => {
    const el = document.createElement("div");
    el.className = "meta-ringsign";
    el.style.setProperty("--fam", o.color ?? "#ffd23a");
    el.innerHTML = html;
    tags.push(labels.add({ anchor: new THREE.Vector3(x, y, z), el, near: o.near ?? 0, far: o.far ?? 34, priority: o.priority ?? 0.5 }));
  };
  for (const s of art.signs) tag(s.x, s.y, s.z, `<b>${esc(s.name)}</b>`, { far: 40 });

  // --- where you are: the door you came by, else your spot here, else the word's own district ---
  const arr = meta.layout.arrival;
  const inBox = (b) => P.x >= b[0] && P.z >= b[1] && P.x < b[2] && P.z < b[3];
  if (arr.door || (arr.box && !inBox(arr.box))) {
    meta.snapTo([arr.x, 0.6, arr.z], arr.ry);
    meta.cam.snap(player);
  }
  {
    // (the door is spent: a reload keeps your spot here)
    const st = { ...(history.state ?? {}) };
    delete st.from;
    const q = new URLSearchParams(location.search);
    q.delete("from");
    q.delete("plot");
    try {
      history.replaceState(st, "", location.pathname + (q.toString() ? `?${q}` : ""));
    } catch {}
  }
  const armedAt = { x: P.x, z: P.z }; // a door never fires until you've stepped off where you came in

  // --- going: through a door, a gate, a ladder (the page reloads into that area's land) ---
  let leaving = false;
  function goTo(path, state = {}) {
    if (leaving) return;
    leaving = true;
    handOff(path, state);
    setTimeout(() => (leaving = false), 4000); // (back by the browser's own button: walk again)
    location.assign(path);
  }
  const offs = [];
  const act = (e) => {
    const off = interact.add(e);
    offs.push(off);
    return off;
  };
  // doors: a tile you walk onto (the Lair's mouth, the Blacksmith's door, the Colosseum's gates)
  const doors = (A.doors ?? []).map((d) => ({ ...d, to: realmHref(d.href) }));
  doors.forEach((d, i) => {
    const x = d.x + d.w / 2, z = d.y + d.h / 2;
    // doors side by side (the Colosseum's two gates) stack their signs, one above the other, so neither hides the other
    const below = doors.slice(0, i).filter((o) => Math.hypot(o.x + o.w / 2 - x, o.y + o.h / 2 - z) < 8).length;
    tag(x, 2.6 + below * 1.5, d.y, `<small>Door to</small><b>${esc(d.name)}</b>`, { color: "#c8ff2e", far: 30, priority: 1 });
    act({ id: `realm:door:${d.name}`, at: { x, y: 0, z }, radius: 2.2, verb: "Go in to", label: d.name, priority: 1, onInteract: () => goTo(d.to.path, d.to.state) });
  });
  // the edges' openings: the Lair's way out, a room's door, the pit's gates
  const exits = (A.exits ?? []).map((e) => ({ ...e, to: realmHref(e.href) }));
  for (const e of exits) {
    const mid = (e.range[0] + e.range[1] + 1) / 2;
    const [x, z] = e.edge === "n" ? [mid, 0.8] : e.edge === "s" ? [mid, g.H - 0.8] : e.edge === "w" ? [0.8, mid] : [g.W - 0.8, mid];
    tag(x, F.INDOOR ? 2.2 : 3.6, z, `<small>Way out to</small><b>${esc(e.name)}</b>`, { color: "#c8ff2e", near: 4, far: 30, priority: 1 });
    act({ id: `realm:exit:${e.edge}`, at: { x, y: 0, z }, radius: 1.4, verb: "Go to", label: e.name, priority: 1, onInteract: () => goTo(e.to.path, e.to.state) });
  }
  // the Mine's ladders (E: climb), a floor's badge
  for (const l of g.LADDERS) {
    const x = l.x + 0.5, z = l.y + 0.5, down = l.dir === "down";
    tag(x, down ? 1.6 : 3.2, z, `<small>${down ? "▼ Down to" : "▲ Up to"}</small><b>${l.floor.code} ${esc(l.floor.name)}</b>`, { color: "#ffb03a", far: 26, priority: 1 });
    act({ id: `realm:ladder:${l.to}`, at: { x, y: 0, z }, radius: 1.9, verb: down ? "Climb down to" : "Climb up to", label: `${l.floor.code} ${l.floor.name}`, priority: 1, onInteract: () => goTo(`/${REALM_AREAS[l.to]}`, { from: spec.area }) });
  }
  // the docks: your own sloop, moored at the end of the west pier, sails to the sea
  if (A.sailing && A.harbour) {
    const [hx, hz] = A.harbour, x = 20.5 + hx, z = 31.4 + hz;
    tag(x, 2.6, z + 1.5, `<small>Set sail</small><b>The Kingdom Sea</b>`, { color: "#4fd8ff", far: 30 });
    act({ id: "realm:sail", at: { x, y: 0, z }, radius: 2.2, verb: "Set sail to", label: "the Kingdom Sea", onInteract: () => goTo("/kingdomsea", { from: "docks" }) });
  }
  function stepOn() {
    if (leaving || P.y > 2 || player.flying) return;
    if (Math.hypot(P.x - armedAt.x, P.z - armedAt.z) < 1.5) return;
    armedAt.x = 1e9; // (armed: from here on a door takes you)
    const gx = Math.floor(P.x), gz = Math.floor(P.z);
    const d = doors.find((d) => gx >= d.x && gx < d.x + d.w && gz >= d.y && gz < d.y + d.h);
    if (d) return goTo(d.to.path, d.to.state);
    const e = exits.find(({ edge, range: [a, b] }) =>
      edge === "n" ? P.z <= 1.0 && gx >= a && gx <= b : edge === "s" ? P.z >= g.H - 1.0 && gx >= a && gx <= b : (edge === "w" ? P.x <= 1.0 : P.x >= g.W - 1.0) && gz >= a && gz <= b);
    if (e) goTo(e.to.path, e.to.state);
  }

  // --- the townsfolk: Sendy's NPCs where the old realm stood them; E to hear them out ---
  const npcs = [];
  for (const [name, sub, x, z, look, line] of A.npcs ?? []) {
    const h = TOWNSFOLK[name] ? makeSendyNpc(TOWNSFOLK[name]) : makeSendlingHero(look);
    h.root.position.set(x, 0, z);
    scene.add(h.root);
    h.ready?.then(() => smallCastNoShadow(h.root, 0.35));
    tag(x, 2.25, z, `<b>${esc(name)}</b><small>${esc(sub)}</small>`, { color: "#ff6ad5", far: 18 });
    // (a model of its own: full near you, one merged stand-in further out)
    const n = { name, line, x, z, h, near: false, e: meta.stream ? streamObject(meta.stream, h.root, { id: `realm:npc:${name}`, at: [x, z], r: 1, near: 24, far: Infinity, cell: 0.08 }) : null };
    npcs.push(n);
    act({ id: `realm:npc:${name}`, at: { x, y: 0, z }, radius: 2.4, verb: "Talk to", label: name, onInteract: () => presence.chatLine(name, line) });
  }

  // --- who you are: the realm hero's on-chain stats and weapons (and the gear you wear), your Sendling's look; your
  // realm save (realm-state.js: XP, coins, the bag, your farm) ---
  const NETQ = NET.testnet ? "?net=testnet" : "";
  const ME = (await fetch(`/api/rh/meta/realm${NETQ}`, { credentials: "same-origin", headers: { accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) ?? { account: 0 };
  const realm = await createRealmState({ ME, spec, P });
  const base = realm.statsNow();
  const loadout = realm.loadout();

  // --- your players: the area's room on the realm socket ---
  let F_ = null;
  const regionName = () => meta.layout.regions[meta.layout.regionAt(P.x, P.z)]?.name ?? spec.name;
  const presence = createPresence({ meta, layer, room: spec.room, place: regionName, hp: () => (F_ ? [F_.hook.ctx.hp(), F_.hook.ctx.stats().hp] : null) });

  // --- the card: where you are, the way home ---
  if (!document.querySelector('link[href$="/realm/citadel/ui.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/realm/citadel/ui.css" }));
  const card = document.createElement("div");
  card.className = "cit-hud realm-hud";
  card.id = "realmHud";
  card.innerHTML = `<div class="cit-band"><span class="where"></span><span class="st" hidden>Safe camp</span></div><div class="cit-hud-btns"><button type="button" class="cit-hud-btn" data-go="hub" data-tip="The Kingdom Realm's hall: your hero, its class and gear" aria-label="The Kingdom Realm hall"><span aria-hidden="true">🏰</span><b>Realm</b></button><button type="button" class="cit-hud-btn home" data-go="world" data-tip="Back to Sendy Universe" aria-label="Back to Sendy Universe"><span aria-hidden="true">⟵</span><b>Universe</b></button></div>`;
  presence.chat.els.column.prepend(card);
  const where = card.querySelector(".where"), safeChip = card.querySelector(".st");
  card.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b) goTo(b.dataset.go === "hub" ? "/kingdomrealm" : "/world");
  });
  const landMenu = {
    id: "kingdomrealm",
    name: "The Kingdom Realm",
    icon: "🏰",
    accent: "#9fe0ff",
    entries: [
      { id: "hub", icon: "🏰", label: "The Realm's hall", sub: "Your hero, its class and gear", open: () => goTo("/kingdomrealm") },
      ...(spec.area === "fields" || OVERWORLD.includes(spec.area) ? [] : [{ id: "town", icon: "🏘️", label: "Kingdom City", sub: "Back to the town square", open: () => goTo("/kingdomcity", { from: "respawn" }) }]),
      { id: "leave", icon: "⟵", label: "Sendy Universe", sub: "Leave the Kingdom Realm", open: () => goTo("/world") },
    ],
    map: () => map.full(),
  };
  Menu.setLand(landMenu);
  // a line under the band: what's here when there's nothing to press (a plot's owner, a crop's time left …)
  const tipEl = document.createElement("p");
  tipEl.className = "realm-tip";
  tipEl.hidden = true;
  tipEl.setAttribute("aria-live", "polite");
  card.append(tipEl);
  const tips = new Map();
  function tip(key, text) {
    if (text) tips.set(key, text);
    else tips.delete(key);
    const t = tips.size ? [...tips.values()][tips.size - 1] : "";
    if (tipEl.textContent !== t) tipEl.textContent = t;
    tipEl.hidden = !t;
  }
  // one E entry whose words change as you move (the old engine's currentAction): re-added when its words do
  function action(id, priority = 3) {
    let cur = null, words = null, off = () => {};
    return {
      set(a) {
        cur = a;
        const w = a ? `${a.verb}|${a.label ?? ""}` : null;
        if (w === words) return;
        words = w;
        off();
        off = a ? interact.add({ id, at: () => P, radius: 1, priority, verb: a.verb, label: a.label ?? "", onInteract: () => cur?.run?.() }) : () => {};
      },
      get current() {
        return cur;
      },
      dispose: () => off(),
    };
  }
  if (!document.querySelector('link[href="/css/meta-realm.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-realm.css" }));

  // --- the fight ---
  const fight = (F_ = await realmFight({ meta, hud, layer, spec, ME, base, loadout, realm }));
  // the gear you put on: in your Sendling's hands, and in your numbers
  const offEquip = realm.on((what) => {
    if (what === "equip") fight.hook.wield(realm.loadout()), fight.hook.combat.setStats(realm.statsNow());
    else if (what?.error) toast(what.error);
  });
  meta.realm = { spec, grid: g, art, fight, presence, npcs, doors, exits, goTo, state: realm }; // (tests and the console)

  let lastRegion = null, whereName = null; // (the card's place: the region's name, or a feature's: a clubhouse's owner)
  // --- the area's features (the economy's seam: realm-features.js) ---
  const host = {
    meta, hud, layer, spec, grid: g, art, fight, presence, realm, card, tag, tip, action,
    toast: (m) => toast(m),
    floatText: (...a) => fight.hook.ctx.floatText(...a),
    goTo: (word, state) => goTo(`/${word}`, state),
    addAction: act,
    /** An entry in the Menu's land section (above the way home). */
    addMenu(e) {
      const i = landMenu.entries.findIndex((x) => x.id === "leave");
      landMenu.entries.splice(i < 0 ? landMenu.entries.length : i, 0, e);
    },
    /** The area's name on the card (a clubhouse's owner). */
    setWhere(name) {
      whereName = name;
      lastRegion = null;
    },
  };
  meta.realm.host = host;
  const features = [];
  try {
    features.push(installPlayer(host));
  } catch (e) {
    console.error(`${spec.name}: your hero's HUD could not start`, e);
  }
  for (const f of FEATURES[featureKey(spec.area)] ?? []) {
    try {
      const h = await f(host);
      if (h) features.push(h);
    } catch (e) {
      console.error(`${spec.name}: a feature could not start`, e);
    }
  }

  // --- each frame ---
  function region() {
    const r = meta.layout.regionAt(P.x, P.z);
    if (r === lastRegion) return;
    lastRegion = r;
    where.textContent = whereName ?? regionName();
    // the overworld's address follows its district (a reload comes back where you are)
    const area = Object.entries({ fields: "fields", city: "city", woods: "woods", docks: "docks", avenues: "avenues" }).find(([, id]) => id === r)?.[0];
    if (area && OVERWORLD.includes(spec.area) && location.pathname !== `/${REALM_AREAS[area]}`)
      try {
        history.replaceState(history.state, "", `/${REALM_AREAS[area]}${location.search}`);
      } catch {}
  }
  const v = new THREE.Vector3();
  return {
    afterPlayer(dt, t, reduced) {
      for (const f of features) f.beforeFight?.(dt, t); // (a feature's own use of a click: a block placed, a tomato thrown)
      fight.update(dt, t, reduced);
      for (const f of features) f.afterPlayer?.(dt, t);
    },
    update(dt, t) {
      art.update(dt, t, camera);
      if (lantern) lantern.position.set(P.x, P.y + 1.8, P.z);
      region();
      safeChip.hidden = !art.inSafe(P.x, P.z);
      stepOn();
      for (const n of npcs) {
        const d = Math.hypot(P.x - n.x, P.z - n.z);
        n.near = d < 3.2;
        if (n.near) n.h.root.rotation.y += Math.atan2(Math.sin(Math.atan2(P.x - n.x, P.z - n.z) - n.h.root.rotation.y), Math.cos(Math.atan2(P.x - n.x, P.z - n.z) - n.h.root.rotation.y)) * Math.min(1, dt * 4);
        if (d < 40 && (!n.e || n.e.full)) n.h.update(dt, { lookAt: n.near ? v.set(P.x, 1.4, P.z) : null });
      }
      presence.update(dt, t);
      for (const f of features) f.update?.(dt, t);
    },
    escape() {
      for (const f of features) if (f.escape?.()) return true;
      return false;
    },
    dispose() {
      for (const f of features) f.dispose?.();
      offEquip();
      realm.flush();
      for (const off of offs) off();
      for (const t of tags) t.remove();
      for (const n of npcs) n.e?.remove?.();
      Menu.setLand(null);
      fight.dispose();
      presence.dispose();
      map.dispose();
      art.dispose();
      card.remove();
    },
  };
}
