// Send Royale's loot, drawn: the chests (gear3d.js: white panels in gilt corners under a crystal barrel lid, a touch of
// the Crystal Palace; a soft light stands over them while they're shut, pearl, or gold under the city pavilions; the lid
// swings up as one's opened) and what's on the floor (each spot's best thing turning over a ring of its rarity's color). Only what's near is drawn (a pool of floor spots, the chests all
// instanced). The nearest within reach is what E takes (loot.near(), through the world's interact list).
//
//   const L = createLoot3d({ scene, map, guns3d, low = false, lean });   lean: a headset's own chip (near-far.js)
//   L.set(drops, chests)  L.drop(d)  L.gone(id)  L.opened(i)   L.update(dt, t, me)   L.near(me) → { kind, id|i, label } | null
import * as THREE from "three";
import { AMMO, GUNS, ITEMS, RARITY, RARITY_COLOR } from "./arsenal.js";
import { neon } from "../mats.js";
import { crystalMaterial } from "../palace.js";
import { chestParts, gearModel } from "./gear3d.js";
import { nearFar } from "./near-far.js";
import { standalone } from "../../vr/see.js";
import { OUT, roundHull } from "./rides.js";
import { finish } from "./solids.js";

const PICK_R = 2.8, OPEN_R = 3.0, FLOOR_SLOTS = 56, DRAW_R = 70;
const ITEM_COLOR = { bandage: "#efe6d2", medkit: "#f4f6f2", shieldcell: "#7fd4ff", shieldjar: "#4fb6ff", crystalbrew: "#f1ecff", jetpack: "#e2b65a" };
const AMMO_COLOR = { light: "#e9d38a", medium: "#9fd27a", heavy: "#5aa0e8", shells: "#e87a5a", rockets: "#c9c9c9", bolts: "#b89a6a" };

export const itemName = (it) => (it.kind === "gun" ? `${GUNS[it.id]?.name ?? it.id} (${RARITY[it.rarity ?? 0]})` : it.kind === "ammo" ? `${AMMO[it.id]?.name ?? it.id} ×${it.n}` : `${ITEMS[it.id]?.name ?? it.id}${it.n > 1 ? ` ×${it.n}` : ""}`);
/** A spot's best thing (what it shows): a gun first, by rarity; then gear; then ammo. */
const best = (items) => [...items].sort((a, b) => (b.kind === "gun") - (a.kind === "gun") || (b.rarity ?? 0) - (a.rarity ?? 0) || (b.kind === "item") - (a.kind === "item"))[0];

/** The light over a shut chest: brightest at its foot, gone at its top and its edges. */
function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: "varying vec3 vC, vN, vV; varying float vH; void main() { vC = instanceColor; vH = (position.y - 0.4) / 2.6; vec4 w = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalMatrix * mat3(instanceMatrix) * normal; vV = -w.xyz; gl_Position = projectionMatrix * w; }",
    fragmentShader: "varying vec3 vC, vN, vV; varying float vH; void main() { vec3 n = vN * inversesqrt(max(dot(vN, vN), 1e-8)), v = vV * inversesqrt(max(dot(vV, vV), 1e-8)); float a = clamp(1.0 - vH, 0.0, 1.0); gl_FragColor = vec4(vC * 1.3, a * a * smoothstep(0.0, 0.8, abs(dot(n, v))) * 0.34); }",
  });
}

export function createLoot3d({ scene, map, guns3d, low = false, lean = standalone() }) {
  const group = new THREE.Group();
  group.name = "royale-loot";
  scene.add(group);

  // ---- the chests, instanced: body, lid (crystal), gilt edges, a glow ----
  const N = map.chests.length;
  const G = chestParts(), gilt = finish("gold", { low }), pane = Object.assign(crystalMaterial(), { transparent: true, opacity: 0.86 });
  const body = new THREE.InstancedMesh(G.body, finish("gloss", { low }), N), trim = new THREE.InstancedMesh(G.trim, gilt, N);
  const lid = new THREE.InstancedMesh(G.lid, pane, N), ribs = new THREE.InstancedMesh(G.ribs, gilt, N);
  const glow = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.46, 2.6, 24, 1, true).translate(0, 1.7, 0), beamMaterial(), N);
  for (const m of [body, trim, ribs]) (m.castShadow = !low), (m.receiveShadow = true);
  lid.renderOrder = 2, glow.renderOrder = 3;
  glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S1 = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), C = new THREE.Color();
  const L4 = new THREE.Matrix4(), LQ = new THREE.Quaternion(), HINGE = new THREE.Vector3(0, 0.55, -0.36), X = new THREE.Vector3(1, 0, 0);
  const open = new Uint8Array(N), swing = new Float32Array(N), swinging = new Map(); // (chest → seconds since it was opened)
  let gilding = null; // (a chest's edges and ribs, near and far)
  function placeChest(i) {
    const c = map.chests[i];
    E.set(0, c.ry ?? 0, 0);
    Q.setFromEuler(E);
    P.set(c.x, c.y, c.z);
    M4.compose(P, Q, S1);
    body.setMatrixAt(i, M4);
    gilding ? gilding[0].set(i, M4) : trim.setMatrixAt(i, M4);
    // the lid: shut, or swung back on its hinge (swing: how far, 0 … 1)
    M4.multiply(L4.compose(HINGE, LQ.setFromAxisAngle(X, -1.95 * swing[i]), S1));
    lid.setMatrixAt(i, M4), gilding ? gilding[1].set(i, M4) : ribs.setMatrixAt(i, M4);
    M4.compose(P, Q, S1);
    glow.setMatrixAt(i, open[i] ? new THREE.Matrix4().makeScale(0, 0, 0) : M4);
    C.set(c.hub ? "#ffd27a" : "#f1ecff");
    glow.setColorAt(i, C);
  }
  for (let i = 0; i < N; i++) placeChest(i);
  for (const m of [body, trim, lid, ribs, glow]) (m.instanceMatrix.needsUpdate = true), group.add(m);
  if (lean && N) (gilding = [trim, ribs].map((m) => nearFar(m, 0.08))), group.add(...gilding.map((T) => T.far));
  glow.instanceColor.needsUpdate = true;

  // ---- the floor: a pool of spots near you ----
  const drops = new Map(); // id → { id, x, y, z, items }
  // (their rings go over in one draw, whatever their colors: first of all you see through, and what's behind them stays behind)
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.45, 0.022, 8, 48).rotateX(Math.PI / 2), neon("#ffffff", 1, { transparent: true, opacity: 0.85, depthWrite: true }), FLOOR_SLOTS);
  (rings.name = "loot-rings"), (rings.renderOrder = -1), (rings.count = 0);
  rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FLOOR_SLOTS * 3), 3);
  group.add(rings);
  let moved = false; // (a spot came or went: they're laid anew)
  function layRings() {
    let n = 0;
    for (const S of slots) if (S.g.visible) rings.setMatrixAt(n, M4.makeTranslation(S.g.position.x, S.g.position.y + 0.06, S.g.position.z)), rings.setColorAt(n++, S.tint);
    (rings.count = n), (rings.instanceMatrix.needsUpdate = rings.instanceColor.needsUpdate = true), (moved = false);
    if (n) rings.computeBoundingSphere();
  }
  const slots = Array.from({ length: FLOOR_SLOTS }, () => {
    const g = new THREE.Group();
    const holder = new THREE.Group();
    holder.position.y = 0.55;
    g.add(holder);
    g.visible = false;
    group.add(g);
    return { g, holder, tint: new THREE.Color(), id: null, key: "" };
  });
  function show(S, d) {
    S.id = d.id;
    S.g.position.set(d.x, d.y, d.z);
    S.g.visible = moved = true;
    const it = best(d.items), key = it ? `${it.kind}|${it.id}|${it.rarity ?? 0}` : "";
    if (key === S.key) return;
    S.key = key;
    S.holder.clear();
    if (!it) return;
    S.tint.set(it.kind === "gun" ? RARITY_COLOR[it.rarity ?? 0] : it.kind === "ammo" ? AMMO_COLOR[it.id] ?? "#ffffff" : ITEM_COLOR[it.id] ?? "#ffffff").multiplyScalar(1.6);
    if (it.kind === "gun") {
      const m = guns3d.model(it.id, it.rarity ?? 0);
      m.rotation.z = Math.PI / 2;
      m.scale.setScalar(1.3);
      S.holder.add(m);
    } else {
      const m = gearModel(it.kind, it.id, { low });
      m.scale.setScalar(it.id === "jetpack" ? 1.15 : 1.5), (m.position.y = -0.2);
      S.holder.add(m);
    }
  }
  let relook = 0;
  function pickSlots(me) {
    const near = [];
    for (const d of drops.values()) {
      const dd = (d.x - me.x) ** 2 + (d.z - me.z) ** 2;
      if (dd < DRAW_R * DRAW_R) near.push([dd, d]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const want = new Set(near.slice(0, FLOOR_SLOTS).map(([, d]) => d.id));
    const free = [];
    for (const S of slots) if (!S.id || !want.has(S.id)) (moved ||= S.g.visible), (S.id = null), (S.g.visible = false), free.push(S);
    const shown = new Set(slots.filter((S) => S.id).map((S) => S.id));
    for (const id of want) if (!shown.has(id)) { const S = free.pop(); if (S) show(S, drops.get(id)); }
  }

  return {
    set(dropList, openedIdx = []) {
      drops.clear();
      for (const d of dropList) drops.set(d.id, { ...d });
      open.fill(0);
      for (const i of openedIdx) open[i] = 1;
      swinging.clear();
      for (let i = 0; i < N; i++) swing[i] = open[i];
      for (let i = 0; i < N; i++) placeChest(i);
      for (const m of [body, trim, lid, ribs, glow]) m.instanceMatrix.needsUpdate = true;
      relook = 0;
    },
    drop(d) {
      drops.set(d.id, { id: d.id, x: d.x, y: d.y, z: d.z, items: d.items });
      const S = slots.find((s) => s.id === d.id);
      if (S) (S.key = ""), show(S, drops.get(d.id));
      relook = 0;
    },
    gone(id) {
      drops.delete(id);
      const S = slots.find((s) => s.id === id);
      if (S) (S.id = null), (S.g.visible = false), (moved = true);
    },
    opened(i) {
      if (open[i]) return;
      open[i] = 1;
      swinging.set(i, 0);
      placeChest(i);
      glow.instanceMatrix.needsUpdate = true;
    },
    has: (id) => drops.has(id),
    update(dt, t, me) {
      for (const [i, at] of swinging) { // (up fast, a little past, and to rest)
        const k = Math.min(1, (at + dt) / 0.55);
        swing[i] = k < 1 ? 1 + 1.9 * (k - 1) ** 3 + 0.9 * (k - 1) ** 2 : 1;
        placeChest(i), (lid.instanceMatrix.needsUpdate = ribs.instanceMatrix.needsUpdate = true);
        k < 1 ? swinging.set(i, at + dt) : swinging.delete(i);
      }
      if ((relook -= dt) <= 0) (relook = 0.4), pickSlots(me), gilding?.forEach((T) => T.sort(me.x, me.y, me.z));
      if (moved) layRings();
      for (const S of slots) if (S.g.visible) (S.holder.rotation.y = t * 1.3 + S.g.position.x), (S.holder.position.y = 0.55 + 0.06 * Math.sin(t * 2 + S.g.position.z));
    },
    /** On foot, round every chest, open or shut (me: your feet, moved; shut(x, z): a wall's there). */
    walkRound(dt, me, shut) {
      for (let i = 0; i < N; i++) { const c = map.chests[i]; if (Math.abs(c.x - me.x) < 2 && Math.abs(c.z - me.z) < 2) roundHull(me, { x: c.x, y: c.y, z: c.z, yaw: c.ry ?? 0 }, "chest", OUT * dt, shut); }
    },
    /** What E would take: the nearest chest shut, or floor spot, within reach, and where it lies. */
    near(me) {
      let bestK = null, bd = Infinity;
      for (let i = 0; i < N; i++) {
        if (open[i]) continue;
        const c = map.chests[i], d = Math.hypot(c.x - me.x, c.z - me.z);
        if (d < OPEN_R && d < bd && Math.abs(c.y - me.y) < 2.5) (bd = d), (bestK = { kind: "chest", i, at: { x: c.x, y: c.y, z: c.z }, label: c.hub ? "Open the pavilion chest" : "Open the chest" });
      }
      for (const d of drops.values()) {
        const dd = Math.hypot(d.x - me.x, d.z - me.z);
        if (dd < PICK_R && dd < bd + 0.6 && Math.abs(d.y - me.y) < 2.5) {
          const it = best(d.items);
          if (it) (bd = dd), (bestK = { kind: "drop", id: d.id, items: d.items, at: { x: d.x, y: d.y, z: d.z }, label: `Pick up ${itemName(it)}${d.items.length > 1 ? ` and ${d.items.length - 1} more` : ""}` });
        }
      }
      return bestK;
    },
    dispose() {
      scene.remove(group);
    },
  };
}
