// The Send Skate Park's install (land mode: land/skate.js): draws the park (skate/scene.js) in its place
// (skate/setting.js: its light, its lawns, its stands and the city), puts you on your board at
// the plaza (skate/rider.js), and runs the rest: the drop-in spots (N, or the Spots button: the top of the Mega Ramp,
// the vert deck, the bowl's lip…), the board shop (B), the solo Score Attack (two minutes, your best kept in this
// browser), the park session with other skaters (skate/net.js: the skate server, game/meta/skate.mjs), the minimap
// and the Menu's park section. world.js calls update/afterPlayer each frame.
import { handOff } from "../../nav.js";
import { toast } from "../../ui.js";
import { Menu } from "../menu.js";
import { LAND_SIZE, slabOver } from "./park.js";
import { parkInSteps } from "./scene.js";
import { createSetting } from "./setting.js";
import { createRider } from "./rider.js";
import { createSkaters } from "./others.js";
import { createBoardShop } from "./custom.js";
import { createSessionPanel } from "./session.js";
import { createParkCard, createSpots, rideButton } from "./card.js";
import { arrivalOf } from "../land/skate.js";
import { flag } from "../../onpage.js";
import { breath, inSteps } from "../../engine/breath.js";

const ATTACK_SECS = 120;
const BEST_KEY = "send.skate.best";

const KIND_COLOR = { quarter: "#c9cdd4", kicker: "#d6dae0", bank: "#c2c6cc", box: "#9a9ea6", stairs: "#8d9199", rail: "#ffb340", profile: "#e6e9ee", bowl: "#7f8a96" };

const SLAB = [185, 188, 194, 255], LAWN = [92, 138, 62, 255], ROUGH = [70, 104, 52, 255];
/** The ground on the minimap: the lawns, the concrete you ride and the fence round it all. */
function* slabPicture(park, n = 300) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), [w, d] = LAND_SIZE, F = park.fence;
  (c.width = n), (c.height = Math.round((n * d) / w));
  const I = g.createImageData(c.width, c.height);
  yield* slabOver(park, c.width, c.height, 0, (i, j, on) => {
    const x = ((i + 0.5) / c.width) * w, z = ((j + 0.5) / c.height) * d, inside = x > F[0] && x < F[2] && z > F[1] && z < F[3];
    I.data.set(on > 0 ? SLAB : inside ? LAWN : ROUGH, (j * c.width + i) * 4);
  });
  g.putImageData(I, 0, 0);
  g.strokeStyle = "#1f2b17", g.lineWidth = 2;
  g.strokeRect((F[0] / w) * c.width, (F[1] / d) * c.height, ((F[2] - F[0]) / w) * c.width, ((F[3] - F[1]) / d) * c.height);
  return c;
}

export async function install({ meta, hud, sky, spec, lights }) {
  const { scene, player, controls } = meta;
  const park = spec.park;
  const step = (text, pct) => window.SendyLoading?.isOpen && window.SendyLoading.step(text, pct);

  // --- the park ---
  step("Pouring the concrete", 88);
  const place3d = await createSetting({ meta, park, sky, lights });
  const meshes = await inSteps(parkInSteps(park, { size: LAND_SIZE, look: place3d.look }));
  scene.add(meshes);
  await breath();

  // --- you, on your board ---
  let attack = null; // the solo Score Attack: { left, total, best }
  let net = null; // the park session with others (skate/net.js), once it's open
  const rider = createRider({
    meta,
    hud,
    park,
    light: place3d.lit,
    onBanked: (r) => {
      if (attack) attack.total += r.total;
      net?.banked(r);
      place3d.cheer(Math.min(1, 0.5 + r.total / 6000)); // (the stands like it)
    },
    onEvent: (e) => net?.event?.(e),
  });
  const place = (x, y, z, ry) => (meta.snapTo([x, y + 0.6, z], ry), meta.cam.snap(player));
  function dropIn(sp) {
    place(sp.x, sp.y, sp.z, sp.ry);
    rider.mount(sp.x, sp.z, sp.ry, sp.y);
    meta.cam.snap(player);
    net?.flush?.();
  }
  const arr = arrivalOf(park);
  dropIn(arr);
  await breath();

  // --- the board shop ---
  const shop = createBoardShop({ look: rider.look, onChange: (l) => rider.setLook(l), onSave: (l) => (rider.setLook(l), net?.look(l), toast("Board saved")) });

  await breath();

  // --- the drop-in spots ---
  const spots = createSpots({ spots: park.spots, label: "Drop in somewhere", onPick: (sp) => dropIn(sp) });
  const openSpots = () => spots.open();

  // --- the solo Score Attack ---
  const bestNow = () => Number(localStorage.getItem(BEST_KEY) || 0) || 0;
  function startAttack() {
    rider.combo.reset?.();
    attack = { left: ATTACK_SECS, total: 0, best: bestNow() };
    toast(`Score Attack: ${ATTACK_SECS / 60} minutes. Land your best lines!`);
  }
  function endAttack() {
    const a = attack;
    attack = null;
    if (!a) return;
    const best = Math.max(a.best, a.total);
    try {
      localStorage.setItem(BEST_KEY, String(best));
    } catch {}
    toast(a.total > a.best ? `New best: ${a.total.toLocaleString("en-US")} points!` : `Score Attack: ${a.total.toLocaleString("en-US")} points (your best: ${best.toLocaleString("en-US")})`);
  }

  // --- the card: where you are and the park's buttons (skate/card.js) ---
  let leaving = false;
  function goTo(path) {
    if (leaving) return;
    leaving = true;
    handOff(path, {});
    setTimeout(() => (leaving = false), 4000);
    location.assign(path);
  }
  const panel = createSessionPanel({ getNet: () => net, toast });
  const openParty = () => panel.open();
  const card = createParkCard({
    where: "Send Skate Park",
    fold: "🛹 Park",
    buttons: [
      { go: "spots", icon: "📍", label: "Spots", tip: "Drop in somewhere (N)" },
      { go: "ride", icon: "🛹", label: "Skateboard", tip: "Switch ride: skateboard, BMX or scooter" },
      { go: "board", icon: "🎨", label: "Board", tip: "Customize your board (B)" },
      { go: "attack", icon: "⏱", label: "Score Attack", tip: "Score as much as you can in two minutes" },
      { go: "party", icon: "👥", label: "Frens", tip: "Skate with Frens by party code" },
      { go: "world", icon: "⟵", label: "Universe", tip: "Back to Sendy Universe" },
    ],
    extra: `<div class="sk-attack" aria-live="polite"></div>`,
    onGo: (b) => {
      if (b === "spots") openSpots();
      else if (b === "ride") rides.next();
      else if (b === "board") shop.open();
      else if (b === "attack") (attack ? endAttack() : startAttack());
      else if (b === "party") openParty();
      else if (b === "world") goTo("/world");
    },
  });
  const attackEl = card.el.querySelector(".sk-attack");
  const rides = rideButton(card, rider);

  // N: the spots, B: the board shop (keys nobody else in the world uses)
  const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));
  const onKey = (e) => {
    if (e.repeat || typing(e.target) || Menu.isOpen?.() || shop.isOpen || spots.isOpen || panel.isOpen) return;
    if (e.code === "KeyN") e.preventDefault(), openSpots();
    else if (e.code === "KeyB") e.preventDefault(), shop.open();
  };
  addEventListener("keydown", onKey);

  // --- the minimap: the floor and every piece's footprint ---
  const slab = await inSteps(slabPicture(park));
  const drawMap = (g, v) => {
    g.drawImage(slab, v.x(0), v.y(0), LAND_SIZE[0] * v.ppm, LAND_SIZE[1] * v.ppm);
    for (const q of park.pieces) {
      if (q.p.hide) continue;
      const [x0, z0, x1, z1] = q.box;
      g.fillStyle = q.cut ? "#6f7a86" : KIND_COLOR[q.p.kind] ?? "#d0d4da";
      g.fillRect(v.x(x0), v.y(z0), Math.max(1, (x1 - x0) * v.ppm), Math.max(1, (z1 - z0) * v.ppm));
    }
    g.fillStyle = "#9ee81f";
    for (const s of park.spots) g.fillRect(v.x(s.x) - 2, v.y(s.z) - 2, 4, 4);
  };
  const offMap = hud?.layers?.add({ ground: drawMap }) ?? (() => {});

  // the Menu: no tab of its own, the park sits in 🎮 Games under Send Sports, with these under its tile (menu.js gamesView)
  Menu.setLand({
    id: "skate",
    name: "Send Skate Park",
    icon: "🛹",
    accent: "#9ee81f",
    under: "sports",
    entries: [
      { id: "spots", icon: "📍", label: "Drop in", sub: "The Mega Ramp, the vert ramp, the bowl…", open: () => openSpots() },
      { id: "board", icon: "🛹", label: "Your board", sub: "Graphics and colors", open: () => shop.open() },
      { id: "attack", icon: "⏱", label: "Score Attack", sub: "Two minutes, your best lines", open: () => startAttack() },
      { id: "party", icon: "👥", label: "Skate with Frens", sub: "Host or join by party code", open: () => openParty() },
    ],
  });


  // --- the session with others (the skate server) ---
  import("./net.js")
    .then((m) => {
      if (gone) return;
      net = m.createSkateNet({ meta, rider, where: "park", onRoom: () => panel.update(), onNews: (t) => toast(t), onEnd: (r) => panel.ended(r), onBoard: (rows) => panel.board(rows), onScore: (ok) => ok.best && ok.total >= 1000 && toast(`Your best line yet: ${ok.total.toLocaleString("en-US")}`) });
    })
    .catch(() => {}); // (on your own if it can't open: solo skating needs nothing from the server)
  let gone = false;
  if (meta.entities) meta.entities.skaters = createSkaters({ park, kickup: rider.kickup, shadows: meta.engine.tier >= 2, lookOf: (e) => net?.lookOf(e) ?? null }); // the others, on what they ride

  return {
    rider,
    afterPlayer(dt, t, reduced) {
      rider.update(dt, t, reduced);
    },
    update(dt, t, reduced) {
      net?.update(dt, t, reduced);
      place3d.update(dt, t, player.pos);
      if (attack) {
        attack.left -= dt;
        flag(attackEl, "on", true);
        const says = `⏱ <b>${Math.max(0, Math.ceil(attack.left))}s</b> · ${attack.total.toLocaleString("en-US")} pts`;
        if (says !== attack.says) attackEl.innerHTML = attack.says = says;
        if (attack.left <= 0) endAttack();
      } else flag(attackEl, "on", false);
      // fell off the world somehow: back to the plaza on your board
      if (player.pos.y < -30) dropIn(arr);
    },
    escape: () => {
      if (card.isOpen) return card.fold(false), true;
      if (shop.isOpen) return shop.close(), true;
      if (spots.isOpen) return spots.close(), true;
      if (panel.isOpen) return panel.close(), true;
      return false;
    },
    dispose() {
      gone = true;
      if (meta.entities) meta.entities.skaters = null;
      removeEventListener("keydown", onKey);
      net?.dispose();
      panel.dispose();
      rider.dispose();
      shop.dispose();
      Menu.setLand(null);
      offMap();
      scene.remove(meshes);
      meshes.dispose?.();
      place3d.dispose();
      card.dispose();
      spots.dispose();
    },
  };
}
