// The Sunken Treasure (UNIVERSE.md §4 "The sea"; contracts/sendlings/SUNKEN.md; the server half game/meta/sunken.mjs):
// treasure chests on the deep sea floor, each holding a water, ocean, pirate or gold wearable for your Sendling. Swim
// down to one (your scuba gear goes on by itself) and E opens it: the game server checks you're right by it and mints
// the piece to your Send ID. A chest you opened stands open, its gold showing; one you haven't glows and sends a faint
// gold shaft up through the dark, the hunt's only clue besides the treasure map (the Menu's 🌊 The Sea → 🗺️).
//
//   const t = createTreasure({ scene, interact, bus, ocean });   t.update(dt, t, { under, me }); t.openMap()
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RH, onRh, rhApi, rhSignedIn } from "../../sendrh/rh.js";
import { h, toast } from "../../ui.js";
import { panel } from "../menu.js";
import { Chip } from "../sounds.js";
import { celebrate } from "../../engine/celebrate.js";
import { PAL, paint, withRim } from "../mats.js";
import { WRECKS, WRECK_BY_ID } from "./wreckspec.js";
import { loadTwins } from "../twins.js";
import { spotIn } from "../worlds.js";
import { dressWith, pieceArrived } from "../sendlings/arrived.js";
import { plainGeo as bare } from "../../helpers.js";

const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];
const part = (g, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => paint(bare(g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)), hex);

/** The chest's body (planks, bands, corner brackets, the lock plate) and its lid, hinged along the back (z −0.32). */
function chestGeos() {
  const W = 1.1, D = 0.66, H = 0.56, wood = ["#6b3f22", "#7a4a29", "#5e361d"], gold = "#e8b33a", iron = "#3a3340";
  const body = [];
  for (let i = 0; i < 4; i++) body.push(part(new THREE.BoxGeometry(W, H / 4 - 0.01, D), wood[i % 3], 0, H / 8 + (i * H) / 4, 0)); // the planks
  for (const x of [-W / 2 + 0.12, 0, W / 2 - 0.12]) body.push(part(new THREE.BoxGeometry(0.07, H + 0.01, D + 0.03), x ? iron : gold, x, H / 2, 0)); // the bands
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(part(new THREE.BoxGeometry(0.1, H * 0.98, 0.1), gold, sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02)));
  body.push(part(new THREE.BoxGeometry(0.16, 0.2, 0.04), gold, 0, H - 0.08, D / 2 + 0.02)); // the lock plate
  body.push(part(new THREE.TorusGeometry(0.035, 0.012, 6, 12), iron, 0, H - 0.1, D / 2 + 0.05));
  // the lid: a half barrel, planks and bands, hinged at the back edge
  const lid = [];
  const half = new THREE.CylinderGeometry(D / 2, D / 2, W, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2);
  lid.push(paint(bare(half.translate(0, 0, D / 2)), "#704325"));
  for (const x of [-W / 2 + 0.12, 0, W / 2 - 0.12]) lid.push(paint(bare(new THREE.CylinderGeometry(D / 2 + 0.015, D / 2 + 0.015, 0.075, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, 0, D / 2)), x ? iron : gold));
  lid.push(part(new THREE.BoxGeometry(0.14, 0.14, 0.04), gold, 0, 0.0, D + 0.01));
  // (the lid's frame: y up from the body's top, z from the hinge)
  return { body: mergeGeometries(body, false), lid: mergeGeometries(lid, false), W, D, H };
}
/** Gold inside an open chest, and coins and gems spilled round it. */
function hoardGeo(rnd) {
  const g = [];
  g.push(part(new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 0.58), "#ffcf4a", 0, 0.5, 0)); // a heap of gold in it
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 0.7 + rnd() * 0.7;
    g.push(part(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 10), "#f2c14e", Math.cos(a) * r, 0.01 + rnd() * 0.02, Math.sin(a) * r, (rnd() - 0.5) * 0.6, 0, (rnd() - 0.5) * 0.6));
  }
  for (const [c, n] of [[PAL.magenta, 3], [PAL.cyan, 3], ["#3ee87a", 2], ["#ff3b5c", 2]])
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = 0.55 + rnd() * 0.6;
      g.push(part(new THREE.OctahedronGeometry(0.06, 0), c, Math.cos(a) * r, 0.05, Math.sin(a) * r, rnd(), rnd(), 0));
    }
  return mergeGeometries(g, false);
}

/**
 * @param o.ocean  ocean.js's api (surfaceAt, bubbles, WATER_Y)
 */
export function createTreasure({ scene, interact, bus, ocean }) {
  const root = new THREE.Group();
  root.name = "sunken-treasure";
  scene.add(root);
  const geos = chestGeos();
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const hoard = hoardGeo(rnd);
  const wood = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 }), PAL.gold, 0.35);
  wood.name = "Toy_treasureChest";
  const goldM = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.85, emissive: new THREE.Color("#b07a10"), emissiveIntensity: 0.55 }), PAL.gold, 0.5);
  goldM.name = "Toy_treasureGold";
  const beamMat = new THREE.MeshBasicMaterial({ color: "#ffd35a", transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const beamGeo = new THREE.CylinderGeometry(0.2, 0.7, 60, 12, 1, true).translate(0, 30.6, 0);
  const glowMat = new THREE.MeshBasicMaterial({ color: "#ffcf4a", transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const glowGeo = new THREE.SphereGeometry(0.56, 16, 6);

  const state = { module: false, chests: [], mine: null, pieces: {}, loaded: false };
  const chests = new Map(); // chest -> { g, lid, glow, beam, off, spot, open }
  const isOpen = (c) => Boolean(state.mine && Math.floor(state.mine.mask / 2 ** c) % 2);
  function build() {
    for (const sp of state.chests) {
      if (chests.has(sp.chest)) continue;
      const g = new THREE.Group();
      g.position.set(sp.x, sp.y - 0.05, sp.z);
      g.rotation.y = (sp.chest * 2.399) % (Math.PI * 2);
      g.rotation.z = ((sp.chest % 3) - 1) * 0.06; // half sunk, a little askew
      const body = new THREE.Mesh(geos.body, wood);
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, geos.H, -geos.D / 2);
      lidPivot.add(new THREE.Mesh(geos.lid, wood));
      const gold = new THREE.Mesh(hoard, goldM);
      // (a closed chest's gold glints through the seam under its lid)
      const glow = new THREE.Mesh(glowGeo, glowMat.clone());
      glow.position.set(0, geos.H + 0.01, 0.05);
      glow.scale.set(1, 0.06, 0.62);
      const beam = new THREE.Mesh(beamGeo, beamMat.clone());
      g.add(body, lidPivot, gold, glow, beam);
      root.add(g);
      const at = new THREE.Vector3(sp.x, sp.y + 0.6, sp.z);
      const off = interact.add({ id: `sunken:${sp.chest}`, at, radius: 4.5, priority: 3, verb: "Open", label: "a treasure chest 🏴‍☠️", onInteract: () => openIt(sp.chest) });
      chests.set(sp.chest, { g, lid: lidPivot, gold, glow, beam, off, spot: sp, open: null });
    }
    for (const [c, ch] of chests) show(c, ch);
  }
  function show(c, ch) {
    const open = isOpen(c);
    if (open === ch.open) return;
    ch.open = open;
    ch.lid.rotation.x = open ? -1.9 : 0;
    ch.beam.visible = !open;
    ch.glow.visible = !open;
  }
  async function refresh() {
    try {
      const r = await rhApi("meta/sunken");
      const L = window.meta?.layout, tw = L?.kind === "spiral" ? await loadTwins() : null; // (Sendy Universe: each chest on its own floor, its depth in its words)
      const chests = (r.chests ?? []).map((sp) => ({ ...spotIn(L, sp), ...(tw?.words?.[`sunken:${sp.chest}`] ?? {}) }));
      Object.assign(state, { module: r.module, chests, mine: r.mine ?? null, pieces: r.pieces ?? {}, loaded: true });
      build();
    } catch {
      state.loaded = true; // (a chain without the module, or the server's old: no chests)
    }
  }
  refresh();
  onRh?.(() => refresh());

  let busy = false;
  async function openIt(c) {
    if (busy) return;
    if (!rhSignedIn()) return toast("🏴‍☠️ Treasure opens for a Send ID: sign up (free) and every chest holds an ocean, pirate or gold wearable for your Sendling", { ms: 5200 });
    busy = true;
    try {
      const r = await rhApi("meta/sunken/open", { chest: c });
      pieceArrived(RH.account, r.typeId);
      const ch = chests.get(c);
      if (ch) {
        const p = ch.g.position;
        window.meta?.fx?.sparks?.(p.x, p.y + 0.8, p.z, "#ffd35a", 36);
        ocean.bubbles?.(p.x, p.y + 0.6, p.z, 16, 0.9);
      }
      Chip.play("treasure");
      const got = [...(state.mine?.got ?? [])];
      got[c] = r.typeId;
      state.mine = { mask: (state.mine?.mask ?? 0) + (isOpen(c) ? 0 : 2 ** c), got };
      state.pieces[r.typeId] = { ...(state.pieces[r.typeId] ?? {}), name: r.name, tier: r.tier };
      build();
      celebrate({ kind: "find", tier: "small", title: "Sunken treasure!", sub: r.name }); // (Sendy cheers; the card below shows the piece)
      reveal(r);
      bus.emit("treasureOpened", { chest: c, typeId: r.typeId });
    } catch (e) {
      toast(`🏴‍☠️ ${e.message}`, { kind: "bad", ms: 4200 });
      if (e.body?.already) refresh();
    } finally {
      busy = false;
    }
  }
  Chip.define("treasure", (cx, o) => {
    [523, 659, 784, 1047].forEach((f, i) => Chip.voice(cx, o, { type: "triangle", f0: f, at: i * 0.07, d: 0.16, g: 0.035 }));
    Chip.noise(cx, o, { at: 0.05, d: 0.35, g: 0.012, hp: 3000 });
  });
  function reveal(r) {
    panel({
      id: "sunken-reveal",
      title: "🏴‍☠️ Sunken treasure!",
      body: [
        h("div.sunken-reveal", h("img", { src: `img/wardrobe/${r.typeId}.png`, alt: "", width: 160, height: 160, onerror: (e) => (e.target.style.display = "none") }), h("p.lead", `You found: ${r.name}!`), h("p.muted", `${TIER[r.tier] ?? ""} · ${state.pieces[r.typeId]?.wreck ? `from ${WRECK_BY_ID[state.pieces[r.typeId].wreck]?.name ?? "a wreck"}, sunk ${WRECK_BY_ID[state.pieces[r.typeId].wreck]?.era ?? "long ago"}` : "a piece of the Sunken Treasure"}, for your Sendling. It's in your wardrobe now: dress your Sendling from My Sendling or at the Fitting Room in Sendling Gardens.`)),
        h("div.row", h("button.btn.btn-primary", { type: "button", "data-tip": "Open your Sendling's wardrobe", onclick: () => (document.querySelector('[data-panel="sunken-reveal"] .meta-x')?.click(), dressWith(r.typeId)) }, "👗 Dress my Sendling"), h("button.btn.btn-ghost", { type: "button", "data-tip": "Every chest and its clue", onclick: () => openMap() }, "🗺️ Treasure map")),
      ],
    });
  }
  /** The treasure map: every chest's clue, what you found, what a chest may hold. */
  function openMap() {
    const rows = [];
    if (!state.module) rows.push(h("p.muted", "The Sunken Treasure comes to this world with its next update: chests on the deep sea floor, each an ocean, pirate or gold wearable for your Sendling."));
    else {
      const found = state.chests.filter((sp) => isOpen(sp.chest)).length;
      rows.push(h("p.lead", `${state.chests.length} treasure chests lie deep down, past the shelf where the floor drops away to over 110 m: on the sand, and on and beside the shipwrecks. Each holds a wearable for your Sendling; a wreck's are its ship's and its time's. Look for the faint gold shaft rising from the dark, and take your 🔦 dive light.`));
      rows.push(state.mine ? h("p", `🏴‍☠️ You've opened ${found} of ${state.chests.length}.`) : h("p.muted", "Sign up (free) to open them: each is a wearable for your Sendling."));
      const item = (sp) => {
        const got = state.mine?.got?.[sp.chest];
        return h(`li${got ? ".done" : ".open"}`, h("b", `Chest ${sp.chest + 1}`), " ", got ? `✅ ${state.pieces[got]?.name ?? "a treasure piece"}` : `🔎 ${sp.hint}`);
      };
      const piecesOf = (wreck) => {
        const list = Object.entries(state.pieces).filter(([, p]) => (p.wreck ?? null) === wreck);
        return list.length ? h("div.sunken-pieces", list.map(([id, p]) => h("span.sunken-piece", h("img", { src: `img/wardrobe/${id}.png`, alt: "", width: 48, height: 48, loading: "lazy" }), h("small", `${p.name} · ${TIER[p.tier] ?? ""}`)))) : null;
      };
      rows.push(h("h3.meta-sea-h", "On the deep floor", h("small", " · water, ocean, pirate and gold")));
      rows.push(h("ol.sunken-list", state.chests.filter((sp) => !sp.wreck).map(item)), piecesOf(null));
      for (const w of WRECKS) {
        const mine = state.chests.filter((sp) => sp.wreck === w.id);
        if (!mine.length) continue;
        rows.push(h("h3.meta-sea-h", `⚓ ${w.name[0].toUpperCase()}${w.name.slice(1)}`, h("small", ` · sunk ${w.era}`)));
        rows.push(h("ol.sunken-list", mine.map(item)), piecesOf(w.id));
      }
    }
    panel({ id: "sunken-map", title: "🗺️ The Sunken Treasure", body: rows, wide: true });
  }

  return {
    state,
    openMap,
    refresh,
    /** o: { under (the camera), me (your body's centre) } */
    update(dt, t, { under, me }) {
      root.visible = under || me.y < ocean.WATER_Y - 4;
      if (!root.visible) return;
      for (const ch of chests.values()) {
        const d2 = ch.g.position.distanceToSquared(me);
        ch.g.visible = d2 < 220 * 220;
        if (!ch.g.visible || ch.open) continue;
        // the glow breathes; the shaft is faint up close and stronger from afar (the clue)
        const k = 0.5 + 0.5 * Math.sin(t * 1.6 + ch.spot.chest);
        ch.glow.material.opacity = 0.35 + 0.35 * k;
        const d = Math.sqrt(d2);
        ch.beam.visible = d > 20; // (a beacon from afar; gone by the chest)
        ch.beam.material.opacity = 0.09 * Math.min(1, (d - 20) / 40);
        if (d2 < 100 && Math.random() < dt * 0.8) ocean.bubbles?.(ch.g.position.x, ch.g.position.y + 0.7, ch.g.position.z, 2, 0.3);
      }
    },
  };
}
