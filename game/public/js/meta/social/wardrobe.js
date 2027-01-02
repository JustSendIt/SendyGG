// Your Sendling's look, in the Menu's "My Send ID": a 3D
// turntable of you wearing what you have on, the three colours (a live preview
// on the turntable and on you in the world, saved with POST /api/rh/meta/colors),
// and the season items your Send ID holds, worn or taken off with seasonEquip
// (relayed by the game server when you're signed in, as Season Hall does it).
//
// Season items are ledger tokens (kind 9): what you own is what your vault and
// linked wallets hold now (seasonHoldingsOf, as Season Hall's "Your look" reads
// it), claimed or bought; seasonItemsOf only says what was claimed. A new look
// goes to everyone in your region with {t:"look"}.
import * as THREE from "three";
import { NET } from "../../chain.js";
import { act, view } from "../../game.js";
import { P, save } from "../../state.js";
import { h } from "../../ui.js";
import { colorInput } from "../../colorpick.js";
import { rhAct } from "../../sendrh/rh.js";
import { createAvatar } from "../avatar.js";
import { createTrails } from "./trails.js";
import { SLOTS, defaultColors, itemOf, wear as wearLook } from "./looks.js";
import { dressAvatar } from "../sendlings/dress.js";
import { sizeOf } from "../../onpage.js";
import { ratio } from "../../crisp.js";

const SLOT_ICON = { head: "🎩", face: "🕶️", back: "🎒", trail: "✨" };
const SLOT_NAME = { head: "Head", face: "Eyes", back: "Back", trail: "Trail" }; // (Season Hall's face items are eyewear: a Sendling wears them in its eyes slot)
// (Send's own green, black and white first; pink is one accent among the others, never the theme)
export const PRESETS = [
  ["Send Lime", "#9ee81f", "#111410", "#f4f6f0"],
  ["Black & White", "#111410", "#f4f6f0", "#9ee81f"],
  ["Snow", "#f4f6f0", "#111410", "#c6f000"],
  ["Robin Green", "#00c805", "#f4f6f0", "#111410"],
  ["Cyber Cyan", "#00e5ff", "#111410", "#ffb340"],
  ["Gold Rush", "#ffb340", "#111410", "#fff1a8"],
  ["Diamond", "#9fe0ff", "#f4f6f0", "#c6f000"],
  ["Sunset", "#ff7a3d", "#ffd36b", "#111410"],
  ["Violet", "#7b5cff", "#f4f6f0", "#c6f000"],
  ["Neon Magenta", "#ff2bd6", "#111410", "#9ee81f"],
];

// --- the turntable ---------------------------------------------------------------------------------------
/**
 * A small 3D stage of your Sendling: drag to turn it. Returns { el, setColors, wear, setTrail, dispose }. `fill` (0..1):
 * the Sendling, everything it wears included, fills that share of the box (its height or its width, whichever binds
 * first, at any turn), centred; else the camera keeps its own framing and only backs off for what it wears.
 */
export function turntable({ colors, size = [300, 340], fill = 0 } = {}) {
  const canvas = h("canvas.meta-turn-canvas", { "aria-label": "Your Sendling, turning slowly: drag to turn it", role: "img" });
  // (the hint under the stage, never over the Sendling: one small line in the body font, whatever the page's own)
  const wrap = h("div.meta-turn", canvas, h("small.meta-turn-hint", { "aria-hidden": "true" }, "drag to turn"));
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  } catch {
    wrap.replaceChildren(h("p.dim", "This browser can't draw the turntable."));
    return { el: wrap, setColors() {}, wear() {}, dress() {}, setTrail() {}, dispose() {}, avatar: null };
  }
  renderer.setPixelRatio(ratio());
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, size[0] / size[1], 0.1, 50);
  const AIM = new THREE.Vector3(0, 1.05, 0), NEAR = 6.2;
  let camD = NEAR, wantD = NEAR, aimY = AIM.y, wantY = AIM.y;
  cam.position.set(0, AIM.y + 0.5, NEAR);
  cam.lookAt(AIM);
  scene.add(new THREE.HemisphereLight("#e6f0dc", "#1d2719", 1.2));
  const key = new THREE.DirectionalLight("#fff0dd", 2.2);
  key.position.set(2.5, 4, 3.5);
  const rim = new THREE.DirectionalLight("#c6f000", 1.6);
  rim.position.set(-3, 2.5, -2.5);
  const rim2 = new THREE.DirectionalLight("#f4f6f0", 1.1);
  rim2.position.set(3, 1.5, -3);
  scene.add(key, rim, rim2);
  // a neon pedestal
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.16, 48), new THREE.MeshStandardMaterial({ color: "#141a12", roughness: 0.35 }));
  ped.position.y = -0.08;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.03, 8, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color("#c6f000").multiplyScalar(1.6) }));
  ring.position.y = 0.0;
  scene.add(ped, ring);
  const spin = new THREE.Group();
  scene.add(spin);
  const av = createAvatar({ colors, shadows: false });
  spin.add(av.root);
  av.ready.then(() => av.gesture("Wave", 1.6));
  const trails = createTrails(scene, { max: 400, name: "turntable-trail", scale: 0.6 });
  const orbit = new THREE.Object3D(); // a point circling the pedestal: the trail streams round you
  scene.add(orbit);
  let orbitA = 0;
  trails.follow("t", orbit, () => orbitA + Math.PI / 2);

  let yaw = 0.5, vel = 0.45, drag = null, raf = 0, last = 0, alive = true, held = false;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX };
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    drag.x = e.clientX;
    yaw += dx * 0.012;
    vel = dx * 0.6;
  });
  const up = () => (drag = null);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);

  // what shows of it: the model and every piece hung on it (never its hidden kit, a ski rig, or the shadow under it),
  // and its pet, standing by it on show (pets/companion.js: on the avatar's root beside the model, not on the model)
  function shows(fn) {
    av.model?.traverseVisible(fn);
    for (const o of av.root.children) if (o.name === "pet" && o.visible) o.traverseVisible(fn);
  }
  // everything it wears on the card (a pet beside it, a long staff, wings, a tall hat), whichever way it turns: the camera
  // backs off as far as that needs, never nearer than its own framing. `keep`: what it swept since it was dressed stays.
  const span = new THREE.Box3(), part = new THREE.Box3();
  function reframe(keep = false) {
    av.root.updateWorldMatrix(true, true);
    if (fill > 0) return fillFrame(keep);
    span.makeEmpty();
    shows((o) => {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      span.union(part.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    if (span.isEmpty()) return;
    let r = 0;
    for (const x of [span.min.x, span.max.x]) for (const z of [span.min.z, span.max.z]) r = Math.max(r, Math.hypot(x, z));
    const half = Math.max(AIM.y - span.min.y, span.max.y - AIM.y), vt = Math.tan((cam.fov * Math.PI) / 360), ht = vt * cam.aspect;
    wantD = Math.max(NEAR, (half * 1.12) / vt + r, (r * 1.12) / ht + r);
  }
  // (after a dress the outline is taken again a few times as it moves, and kept: sparks and flames drift, a pet hops;
  // the frame holds all of it, not the one moment it was dressed in)
  let settling = [];
  function settle() {
    for (const t of settling) clearTimeout(t);
    settling = [300, 700, 1200, 1800].map((ms) => setTimeout(() => alive && reframe(true), ms));
  }

  // `fill` (the launch pad: the owner, 2026-12-06, "make the sendling preview picture in the launch pad fill 90% of the
  // box that it's in"): the outline it sweeps as it turns (at each height step, its farthest reach from the turning
  // axis, from every vertex of the model, what it wears and its pet as drawn, a skinned one as its bones pose it),
  // through a camera like this one at the same slight look down: the distance where that outline fills `fill` of the
  // box, and the aim that centres it, found by halving and three passes
  const PITCH = Math.atan2(0.5, NEAR), STEP = 0.04, ROUND = 24;
  const reachAt = new Map(); // height step (y / STEP in the turntable's frame) -> its farthest reach from the axis there
  const probe = new THREE.PerspectiveCamera(), pt = new THREE.Vector3(), toSpin = new THREE.Matrix4(), corner = new THREE.Vector3(), toMesh = new THREE.Matrix4(), toCopy = new THREE.Matrix4(), copyAt = new THREE.Matrix4();
  function fillFrame(keep) {
    if (!keep) reachAt.clear();
    toSpin.copy(spin.matrixWorld).invert();
    shows((o) => {
      const pos = o.isMesh && o.geometry.attributes.position;
      if (!pos) return;
      toMesh.multiplyMatrices(toSpin, o.matrixWorld);
      // (an instanced mesh, an element piece's flames, sparks and shards, is drawn once per copy, each where its own
      // matrix puts it: its bare geometry is a unit shape no copy is drawn as, a flame a metre tall. A piece just put
      // on hasn't been drawn yet, every copy still that unit shape: its copies are placed first, as drawing places them.)
      if (o.isInstancedMesh) o.onBeforeRender(renderer, scene, cam, o.geometry, o.material, null);
      for (let c = 0, n = o.isInstancedMesh ? o.count : 1; c < n; c++) {
        if (o.isInstancedMesh) toCopy.multiplyMatrices(toMesh, (o.getMatrixAt(c, copyAt), copyAt));
        for (let i = 0; i < pos.count; i++) {
          o.getVertexPosition(i, corner).applyMatrix4(o.isInstancedMesh ? toCopy : toMesh);
          const b = Math.floor(corner.y / STEP), r = Math.hypot(corner.x, corner.z);
          if (!(reachAt.get(b) >= r)) reachAt.set(b, r);
        }
      }
    });
    if (!reachAt.size) return;
    let lo = Infinity, hi = -Infinity;
    const pts = [];
    for (const [b, r] of reachAt) {
      (lo = Math.min(lo, b * STEP)), (hi = Math.max(hi, (b + 1) * STEP));
      for (const y of [b * STEP, (b + 1) * STEP])
        for (let k = 0; k < ROUND; k++) {
          const a = (k / ROUND) * Math.PI * 2;
          pts.push(new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)));
        }
    }
    Object.assign(probe, { fov: cam.fov, aspect: cam.aspect, near: 0.01, far: 200 });
    probe.updateProjectionMatrix();
    const ext = (d, y) => {
      probe.position.set(0, y + d * Math.sin(PITCH), d * Math.cos(PITCH));
      probe.lookAt(0, y, 0);
      probe.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        pt.copy(p).project(probe);
        if (pt.x < x0) x0 = pt.x;
        if (pt.x > x1) x1 = pt.x;
        if (pt.y < y0) y0 = pt.y;
        if (pt.y > y1) y1 = pt.y;
      }
      return [x0, x1, y0, y1];
    };
    let y = (lo + hi) / 2, d = NEAR;
    for (let pass = 0; pass < 3; pass++) {
      let near = 0.05;
      for (const p of pts) near = Math.max(near, Math.hypot(p.x, p.y - y, p.z) + 0.05); // (all of it in front of the lens)
      let far = 80;
      for (let i = 0; i < 20; i++) {
        const mid = (near + far) / 2, [x0, x1, y0, y1] = ext(mid, y);
        if (Math.max(x1 - x0, y1 - y0) / 2 > fill) near = mid;
        else far = mid;
      }
      d = far;
      const [, , y0, y1] = ext(d, y);
      y += ((y0 + y1) / 2) * d * Math.tan((cam.fov * Math.PI) / 360);
    }
    wantD = d;
    wantY = y;
  }
  function fit() {
    const at = sizeOf(canvas), w = at.w || size[0], hh = at.h || size[1];
    if (renderer.getPixelRatio() !== ratio()) renderer.setPixelRatio(ratio());
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(hh * renderer.getPixelRatio())) {
      renderer.setSize(w, hh, false);
      cam.aspect = w / hh;
      cam.updateProjectionMatrix();
      reframe(true);
    }
  }
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (!canvas.isConnected || !sizeOf(canvas).w) return; // (not on the page, or not shown: the launch pad on a small phone)
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!drag && !held) {
      vel += (0.45 - vel) * Math.min(1, dt * 1.5);
      yaw += vel * dt;
    }
    spin.rotation.y = yaw;
    av.update(dt, now / 1000);
    if (Math.abs(wantD - camD) > 0.001 || Math.abs(wantY - aimY) > 0.001) {
      camD += (wantD - camD) * Math.min(1, dt * 5);
      aimY += (wantY - aimY) * Math.min(1, dt * 5);
      if (fill > 0) {
        cam.position.set(0, aimY + camD * Math.sin(PITCH), camD * Math.cos(PITCH));
        cam.lookAt(0, aimY, 0);
      } else {
        cam.position.set(0, AIM.y + (0.5 * camD) / NEAR, camD);
        cam.lookAt(AIM);
      }
    }
    orbitA += dt * 3.2;
    orbit.position.set(Math.sin(orbitA) * 1.1, 0.05, Math.cos(orbitA) * 1.1);
    fit();
    trails.update(dt, now / 1000, cam, sizeOf(canvas).h / (2 * Math.tan((cam.fov * Math.PI) / 360)));
    renderer.render(scene, cam);
  }
  raf = requestAnimationFrame(frame);
  const token = {};
  const api = {
    el: wrap,
    avatar: av,
    camera: cam,
    setColors: (c) => av.setTints(c),
    async wear(loadout) {
      trails.set("t", await wearLook(av, loadout, token));
      reframe();
      settle();
    },
    /** A whole look on the turntable: { loadout, colors, sendling } (sendlings/dress.js). */
    async dress(look) {
      trails.set("t", await dressAvatar(av, look ?? {}, token));
      reframe();
      settle();
    },
    setTrail: (tr) => trails.set("t", tr),
    /** Stops it turned to `y` (radians; null: turning again), for a photo or a test. */
    hold(y = null) {
      held = y != null;
      if (held) (yaw = y), (vel = 0);
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      for (const t of settling) clearTimeout(t);
      trails.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
  wrap.metaTurntable = api; // (for tests: tools/pad-card-steps.js dresses it in any look)
  return api;
}

// --- what you own ------------------------------------------------------------------------------------
/**
 * Your Send ID's season items: { live, loadout: { head, face, back, trail }, owned: [item…] } (live: false
 * without the season module). As Season Hall's "Your look" reads them.
 */
export async function wardrobe(account) {
  if (!P.world?.modules?.season || !account) return { live: Boolean(P.world?.modules?.season), loadout: {}, owned: [] };
  const id = BigInt(account);
  const [s] = await view("SeasonsViewFacet", "seasonNow");
  const cur = Number(s);
  const lo = await view("SeasonsViewFacet", "seasonLoadout", [id]);
  const loadout = { head: Number(lo.head ?? lo[0] ?? 0), face: Number(lo.face ?? lo[1] ?? 0), back: Number(lo.back ?? lo[2] ?? 0), trail: Number(lo.trail ?? lo[3] ?? 0) };
  const seasons = Array.from({ length: Math.min(cur, 12) }, (_, i) => cur - i).filter((k) => k > 0);
  // what the Send ID holds now, claimed or bought (seasonHoldingsOf: its vault and its linked wallets), as Season
  // Hall's "Your look" reads it; only a world from before season items were ledger tokens falls back to its claims
  let held;
  try {
    const rows = (await Promise.all(seasons.map((k) => view("SeasonsViewFacet", "seasonHoldingsOf", [id, BigInt(k)])))).flat();
    held = rows.filter((r) => BigInt(r.inVault) + BigInt(r.inWallets) > 0n).map((r) => ({ id: Number(r.itemId), claimed: Boolean(r.claimed) }));
  } catch {
    const ids = (await Promise.all(seasons.map((k) => view("SeasonsViewFacet", "seasonItemsOf", [id, BigInt(k)]).catch(() => [])))).flatMap((x) => [...x].map(Number));
    held = ids.map((x) => ({ id: x, claimed: true }));
  }
  const byId = new Map(held.map((x) => [x.id, x]));
  const owned = (await Promise.all([...byId.keys()].map((x) => itemOf(x)))).filter(Boolean).map((it) => ({ ...it, bought: !byId.get(it.id).claimed }));
  owned.sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || b.season - a.season || b.week - a.week);
  return { live: true, season: cur, loadout, owned };
}

/** Wears an item (or empties its slot: id 0) through the relayed path, then reads the look back. */
export async function equip(slot, id, label) {
  const slotIx = SLOTS.indexOf(slot);
  const r = await act(label, () => rhAct("SeasonsFacet", "seasonEquip", [slotIx, BigInt(id)], { label }), { sound: "success" });
  return r;
}

// --- colours -------------------------------------------------------------------------------------------
/** Saves your colours: on the server for a Send ID (everyone in your region sees them at once), always on this device. */
export async function saveColors(c, { account }) {
  P.meta3d = { ...(P.meta3d ?? {}), colors: c };
  save();
  if (!account) return { saved: "device" };
  const r = await fetch(`/api/rh/meta/colors${NET.q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(c), credentials: "same-origin" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return { saved: "server", colors: j.colors };
}

/** The colour picker: for each of the three colours a wheel and a hex field (colorpick.js) with a live preview, and
 *  ten presets (a preset saves at once). */
export function colorPicker({ start, onPreview, onSave, canSave, saveNote }) {
  let cur = { ...defaultColors(), ...(start ?? {}) };
  const inputs = {};
  const status = h("small.meta-colors-status", { "aria-live": "polite" });
  const NAMES = { primary: "Body", secondary: "Hands", accent: "Accent" };
  const row = h(
    "div.meta-colors-row",
    ["primary", "secondary", "accent"].map((k) => {
      const inp = colorInput({ value: cur[k], label: `${NAMES[k]} color`, tip: `Your Sendling's ${NAMES[k].toLowerCase()} color: the wheel or a hex code, see it on you, then Save`, className: "meta-color-in" });
      inp.addEventListener("input", () => {
        cur = { ...cur, [k]: inp.value };
        onPreview(cur);
        status.textContent = "Not saved yet";
      });
      inputs[k] = inp;
      return h("div.meta-color", h("span", NAMES[k]), inp);
    }),
  );
  const set = (c) => {
    cur = { ...c };
    for (const k of Object.keys(inputs)) inputs[k].value = cur[k];
    onPreview(cur);
  };
  const doSave = async () => {
    status.textContent = "Saving…";
    try {
      const r = await onSave(cur);
      status.textContent = r.saved === "server" ? "Saved: everyone around you sees it now." : saveNote;
    } catch (e) {
      status.textContent = `Not saved: ${e.message}`;
    }
  };
  const presets = h(
    "div.meta-presets",
    PRESETS.map(([name, a, b, c]) =>
      h(
        "button.meta-preset",
        { type: "button", "data-tip": `${name}: wear it and save it`, "aria-label": `${name} colors`, onclick: () => (set({ primary: a, secondary: b, accent: c }), doSave()) },
        h("span.meta-preset-sw", { style: { "--a": a, "--b": b, "--c": c }, "aria-hidden": "true" }),
        h("small", name),
      ),
    ),
  );
  const saveBtn = h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": canSave ? "Save these colors: everyone around you sees them" : "Save on this device (a Send ID shows them to everyone)", onclick: doSave }, "💾 Save colors");
  return h("div.meta-colors", row, presets, h("div.row.meta-colors-actions", saveBtn, status));
}

export { SLOTS, SLOT_ICON, SLOT_NAME };
