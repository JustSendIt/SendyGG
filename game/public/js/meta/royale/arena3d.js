// Send Royale Arenas' map in the page (arena-install.js): the map's boxes and posts (arena-map.js, the same ones the
// match server traces shots against) raised as made, worn things (placed.js, the kit Send Royale's places are raised
// with), what makes each map that place (arena-dress.js: façades, stalls, a train, a plane, each kept to the size of the
// box that stops you), its ground out to the haze (arena-ground.js), what stands past its walls (arena-beyond.js), the
// posters and tags on them (arena-grit.js), its lamps, and its touch of the Crystal Palace. Built once.
import * as THREE from "three";
import { glows } from "../../engine/land.js";
import { ARENA_DRESS, dressed } from "./arena-dress.js";
import { beyondSteps } from "./arena-beyond.js";
import { createGrit } from "./arena-grit.js";
import { groundInSteps } from "./arena-ground.js";
import { arenaKit } from "./arena-parts.js";
import { raise, surfaces, turnAll } from "./placed.js";

/** An arena's map, a step at a time (engine/breath.js inSteps(), or atOnce()). */
export function* arenaSteps({ scene, map, phone = false, tier = 3, light = null }) {
  const root = new THREE.Group(), [W, D] = map.size, look = map.look ?? {}, low = phone || tier < 2, night = light?.night ?? 0;
  root.name = `arena-${map.id}`;
  scene.add(root);
  // the layout's own frame: (0, 0) the map's middle
  const mid = new THREE.Group();
  mid.position.set(W / 2, 0, D / 2), root.add(mid), mid.updateMatrixWorld(true);
  const S = surfaces({ low, wear: look.indoor ? 0.22 : 1 }), def = dressed(map.def), K = arenaKit(def, { phone });
  yield;
  if (ARENA_DRESS[map.id]) yield* ARENA_DRESS[map.id](K, { night, low, tier });
  yield;
  const lit = !low && light?.wet ? glows(10, 90) : null; // (lamps seen again in the wet)
  lit?.add(map.lights.map((l) => ({ x: l.x, y: l.y, z: l.z, w: 0.5, h: 0.5, color: l.color ?? "#ffd9a0", k: 5 })));
  const ground = yield* groundInSteps({ root, map, low, lit });
  yield;
  const movers = yield* raise({ def, D: K, S, g: mid, phone, lid: look.indoor ?? 1e9, alive: () => Boolean(root.parent) });
  yield;
  const beyond = yield* beyondSteps({ root, map, ground, plants: K.plants, low, tier, night, light });
  yield;
  const grit = map.floorAt ? createGrit({ root, map, phone }) : null;

  yield;
  // ---- the lamps: real light only after dark, and only from the few nearest you; each one's pool on the ground is drawn ----
  const pools = night > 0.3 ? map.lights.filter((l) => !look.indoor) : [], lamps = [];
  if (pools.length) {
    const c = document.createElement("canvas"), n = 128, g = c.getContext("2d"), q = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    c.width = c.height = n;
    for (let k = 0; k <= 10; k++) { const u = k / 10; q.addColorStop(u, `rgba(255,255,255,${(0.6 / (1 + 14 * u * u) ** 1.25) * (1 - u) ** 0.6})`); }
    (g.fillStyle = q), g.fillRect(0, 0, n, n);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color("#ffc98a").multiplyScalar(0.55 * night), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, name: "arena-pools" });
    const I = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, pools.length), M = new THREE.Matrix4();
    pools.forEach((l, i) => I.setMatrixAt(i, M.makeScale(l.y * 3.4, 1, l.y * 3.4).setPosition(l.x, 0.03, l.z)));
    I.computeBoundingSphere(), (I.renderOrder = 1), root.add(I);
    for (let i = 0; i < (phone ? 0 : low ? 2 : 5); i++) { const p = new THREE.PointLight("#ffc98a", 0, 19, 1.8); root.add(p), lamps.push({ p, at: null }); }
  }
  let look2 = 0;
  /** The few real lights go to the lamps nearest you (each fades in where it moves to). */
  function nearest(eye, dt) {
    if ((look2 -= dt) <= 0) {
      look2 = 0.4;
      const near = [...pools].sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z)).slice(0, lamps.length);
      for (const L of lamps) if (L.at && !near.includes(L.at)) L.at = null;
      for (const l of near) if (!lamps.some((L) => L.at === l)) { const L = lamps.find((o) => !o.at); if (L) (L.at = l), L.p.position.set(l.x, l.y - 0.25, l.z), L.p.color.set(l.color ?? "#ffc98a"), (L.p.intensity = 0); }
    }
    for (const L of lamps) L.p.intensity += ((L.at ? 70 * night : 0) - L.p.intensity) * Math.min(1, dt * 4);
  }
  root.updateMatrixWorld(true);

  return {
    root, look, map, dresser: K,
    update(dt, t, eye) {
      turnAll(movers, t), beyond.update(dt, t, eye);
      if (eye) lamps.length && nearest(eye, dt), lit?.near(eye);
    },
    stats() {
      let meshes = 0, tris = 0;
      root.traverse((o) => { if (!o.isMesh) return; meshes++; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; tris += n * (o.isInstancedMesh ? o.count : 1); });
      return { grit: grit?.stats(), meshes, tris: Math.round(tris) };
    },
    dispose() {
      grit?.dispose(), beyond.dispose(), ground.dispose();
      scene.remove(root);
      root.traverse((o) => { o.geometry?.dispose?.(); if (o.userData.own || o.isInstancedMesh) o.material.map?.dispose(), o.material.dispose(); });
      S.dispose();
    },
  };
}
