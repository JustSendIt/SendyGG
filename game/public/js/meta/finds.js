// Map finds (game/meta/finds.json; contracts/sendlings/WEARABLES.md "Map finds"): thirteen wearables, each found only at
// its own spot, once per Send ID. At each spot a beam of light and the piece's own picture turn above the ground (and a
// find under a tree, the Falling Leaves' maple, keeps that tree shedding leaves); E (or the Act button) picks it up
// there: the server checks you stand at it and gives you the piece. The Holo Moon's is
// found anywhere in its club: pick it up from the 🧭 Map finds list there. The list (Menu → Map finds) shows every
// find's hint and which you have.
//
//   const f = installFinds({ meta });   f.update(dt, t);   f.openList();   f.pickUp(id) (as E does by it);   f.dispose()
import * as THREE from "three";
import { RH, onRh, rhApi, rhSignedIn } from "../sendrh/rh.js";
import { h, toast } from "../ui.js";
import { panel } from "./menu.js";
import { Chip } from "./sounds.js";
import { loadTwins } from "./twins.js";
import { spotIn } from "./worlds.js";
import { VIEW } from "./view.js";
import { dressWith, pieceArrived } from "./sendlings/arrived.js";

const NEAR = 140; // m: a find's card and ring show inside this (× the render distance), its beam from anywhere

const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];
const icon = (typeId) => `/img/wardrobe/${typeId}.png`;

export function installFinds({ meta }) {
  const root = new THREE.Group();
  root.name = "map-finds";
  meta.scene.add(root);
  const loader = new THREE.TextureLoader();
  const beamGeo = new THREE.CylinderGeometry(0.25, 0.8, 40, 12, 1, true).translate(0, 20, 0);
  const beamMat = new THREE.MeshBasicMaterial({ color: "#9ee81f", transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const ringGeo = new THREE.TorusGeometry(0.9, 0.06, 8, 32).rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: "#9ee81f", transparent: true, opacity: 0.8, fog: false });
  const state = { finds: [], module: false };
  const marks = new Map(); // id -> { g, card, off }
  const groundY = (x, z) => Math.max(0, meta.mountainAt?.(x, z) ?? 0);

  function build() {
    for (const f of state.finds) {
      const m = marks.get(f.id);
      if (f.got || f.x === undefined) {
        if (m?.g.parent) root.remove(m.g); // (its pick-up stays, switched off by `enabled`, so the prompt goes with it)
        continue;
      }
      if (m) {
        if (!m.g.parent) root.add(m.g);
        continue;
      }
      const ox = f.tree ? 1.8 : 0; // (a find under a tree stands beside its trunk, not in it)
      const y = f.y ?? groundY(f.x + ox, f.z);
      const g = new THREE.Group();
      g.name = `find-${f.id}`;
      g.position.set(f.x + ox, y, f.z);
      const tex = loader.load(icon(f.typeId));
      tex.colorSpace = THREE.SRGBColorSpace;
      const card = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      card.scale.setScalar(1.6);
      card.position.y = 1.6;
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.05;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      g.add(beam, card, ring);
      root.add(g);
      const off = meta.interact?.add?.({ id: `find:${f.id}`, at: new THREE.Vector3(f.x + ox, y + 1, f.z), radius: 4.5, priority: 3, verb: "Pick up", label: `${f.name} ✨`, enabled: () => !state.finds.find((x) => x.id === f.id)?.got, onInteract: () => pickUp(f.id) });
      marks.set(f.id, { g, beam, card, ring, off, tree: f.tree ? { x: f.x, z: f.z } : null, shakeIn: 0 });
    }
  }
  async function refresh() {
    try {
      const r = await rhApi("meta/wearables");
      state.module = Boolean(r.module);
      const tw = window.meta?.layout?.kind === "spiral" ? await loadTwins() : null; // (the Crystal Palace's world: a hint naming an island names the district instead)
      state.finds = (r.finds ?? []).map((f) => ({ ...spotIn(window.meta?.layout, f), ...(tw?.words?.[`find:${f.id}`] ?? {}) })); // (each at this world's spot: worlds.js)
      build();
    } catch {} // (a chain without Wearables, or the server's old: no finds)
  }
  refresh();
  onRh?.(() => refresh());

  let busy = false;
  async function pickUp(id) {
    if (busy) return;
    const f = state.finds.find((x) => x.id === id);
    if (!rhSignedIn()) return toast("✨ Map finds go to a Send ID: sign up (free) and every find is a wearable for your Sendling.", { ms: 5200 });
    busy = true;
    try {
      const r = await rhApi("meta/wearables/find", { find: id });
      pieceArrived(RH.account, r.typeId);
      const m = marks.get(id);
      if (m) meta.fx?.sparks?.(m.g.position.x, m.g.position.y + 1.6, m.g.position.z, "#9ee81f", 36);
      Chip.play("success");
      if (f) f.got = true;
      build();
      reveal(r, f);
      meta.bus?.emit?.("findPicked", { find: id, typeId: r.typeId });
    } catch (e) {
      toast(`✨ ${e.message}`, { kind: "bad", ms: 4200 });
      if (e.body?.already) refresh();
    } finally {
      busy = false;
    }
  }
  function reveal(r, f) {
    panel({
      id: "find-reveal",
      title: "✨ A map find",
      body: [
        h("div.row", h("img", { src: icon(r.typeId), alt: "", width: 96, height: 96 }), h("div", h("h3", r.name), h("p.muted", f?.where ? `Found at ${f.where}. It's in your wardrobe now: one of a kind to this spot.` : "It's in your wardrobe now."))),
        h("div.row", h("button.btn.btn-primary", { type: "button", "data-tip": "Your Sendling puts it on (what it wears there goes back to your wardrobe)", onclick: () => (document.querySelector('[data-panel="find-reveal"] .meta-x')?.click(), dressWith(r.typeId)) }, "👕 Put it on"), h("button.btn.btn-ghost", { type: "button", "data-tip": "Every map find and its hint", onclick: () => openList() }, "🗺️ Map finds")),
      ],
    });
  }
  /** Every find's hint, and which you have; the Holo Moon's picked up from here while you're in its club. */
  async function openList() {
    await refresh();
    const n = state.finds.filter((f) => f.got).length;
    const rows = state.finds.map((f) =>
      h(
        `li.meta-ward-item${f.got ? ".is-on" : ""}`,
        h("span.meta-ward-ico", h("img", { src: icon(f.typeId), alt: "", width: 44, height: 44, loading: "lazy" })),
        h("span.meta-ward-txt", h("b", f.got ? f.name : "???"), h("small", f.got ? `Found at ${f.where}` : f.hint)),
        f.got ? h("span.meta-ward-wearing", "✓ Found") : f.region ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": `Picks it up if you're at ${f.where} now`, onclick: () => pickUp(f.id).then(() => openList()) }, "Pick up here") : null,
      ),
    );
    panel({
      id: "map-finds",
      title: "🧭 Map finds",
      body: [
        h("p.muted", state.module ? `${n} of ${state.finds.length} found. Each is a wearable found in one place only, once per Send ID: follow a hint, look for the beam of light, and press E (or Act) by it.` : "Map finds come to this world with its next update."),
        h("ul.meta-ward-list", rows),
      ],
    });
  }
  const me = new THREE.Vector3();
  function update(dt, t) {
    const pp = meta.player?.pos;
    const near = (NEAR * VIEW.k) ** 2;
    for (const m of marks.values()) {
      const { card, g } = m;
      // far off a find is its beam of light only (one draw call): the card and the ring come as you near it
      const d2 = pp ? (pp.x - g.position.x) ** 2 + (pp.z - g.position.z) ** 2 : Infinity;
      const shown = !pp || d2 < near;
      // (stood in it, picking it up, its beam would run up out of your head: the ring and the card mark it then)
      if (m.beam) m.beam.visible = d2 > 1.6 * 1.6;
      card.visible = shown;
      if (m.ring) m.ring.visible = shown;
      if (!shown) continue;
      card.position.y = 1.6 + Math.sin(t * 2 + g.position.x) * 0.18;
      card.material.rotation = Math.sin(t * 0.8 + g.position.z) * 0.12;
      // a find under a tree (`tree`: the Falling Leaves' maple) keeps its tree shedding leaves while it waits there,
      // a gentle shake every two seconds or so, its rustle from the tree, while you're near enough to see it
      if (!m.tree || !g.parent || (m.shakeIn -= dt) > 0) continue;
      m.shakeIn = 1.7 + Math.random() * 1.2;
      const far = meta.player?.pos ? me.copy(meta.player.pos).distanceTo(g.position) : Infinity;
      if (far < 60) meta.trees?.poke?.(m.tree.x, m.tree.z, 0.32, far);
    }
  }
  function dispose() {
    for (const m of marks.values()) m.off?.();
    marks.clear();
    meta.scene.remove(root);
  }
  return { update, openList, refresh, pickUp, dispose, state, TIER };
}
