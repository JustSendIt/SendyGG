// Send Royale's island drawn (royale/map.js's buildings, trees, rocks and the Crystal Palace's touch on every place).
//
// The buildings are the Universe's own models (models/meta/place-*.glb), each baked once to its surface kinds (bake.js
// bakeForInstancing: satin, gloss, glass, neon) and every copy on the island drawn by one BatchedMesh a kind: four
// draws for every building there is, however many. They load nearest first, two at a time; until a model is in, its
// buildings stand as pale blocks of their own size (one instanced mesh). On a headset's own chip a building that's far off
// is drawn from a copy of its model with fewer triangles (far.js). The trees, the rocks and the lawn: wild.js.
//
//   const I = yield* islandSteps({ scene, map, catalogue, stream, plan, light, tier, phone })     in short steps (engine/breath.js)
//   I.update(dt, t, x, z, camera)   every frame
//   I.look(b)               a building's { grp, door } for its walk-in room (rooms-in.js house()): the door swaps in
//                           its whole model while it's open (its leaves slide, bake.js), and grp.visible hides it
//                           (the camera in its room)
//   I.stats()               { loaded, keys, standins, trees, live }
//   I.dispose()
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeForInstancing, bakeInPlace } from "../bake.js";
import { fileUrl, loadGLB } from "../assets.js";
import { paint } from "../mats.js";
import { crystalMaterial } from "../palace.js";
import { flushPools } from "../land/pool.js";
import { grace } from "./grace.js";
import { fuse } from "./placed.js";
import { nearFar } from "./near-far.js";
import { FAR_ROOM, ROOM, at as copyAt, copies, done as copiesDone } from "./far.js";
import { faced, finish, softBox, turned, weathered } from "./solids.js";
import { lampsOf } from "./streets.js";
import { wildSteps } from "./wild.js";
import { standalone } from "../../vr/see.js";

const KINDS = ["satin", "gloss", "glass", "neon"];
const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), c4 = new THREE.Color();

/** A building's four finishes, worn like everything else on the island (solids.js); its lit windows and signs by the hour. */
function finishes({ night = false, low = false } = {}) {
  const made = new Map(), make = (k) => {
    if (k === "neon") return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: new THREE.Color().setScalar(night ? 1 : 0.42), name: "royale-neon" });
    if (k === "glass") return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.5, envMapIntensity: 1.4, name: "royale-glass" });
    return weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: k === "gloss" ? 0.3 : 0.76, name: `royale-${k}` }), k === "gloss" ? "toy" : "mineral", { low, tag: k === "gloss" ? "painted" : "matte" });
  };
  return { of: (k) => made.get(k) ?? made.set(k, make(k)).get(k), all: () => [...made.values()] };
}
/** Before its model is in: a plain house its size, walls, windows and a hipped roof. */
function standIn() {
  const parts = [paint(new THREE.BoxGeometry(1, 0.74, 1).translate(0, 0.37, 0), "#d8cdb9"), paint(new THREE.BoxGeometry(1.02, 0.05, 1.02).translate(0, 0.025, 0), "#8f8a80"), paint(new THREE.CylinderGeometry(0.28, 0.76, 0.26, 4, 1).rotateY(Math.PI / 4).translate(0, 0.87, 0), "#7c5444")];
  for (let s = 0; s < 4; s++) for (const [x, y, w, h] of [[-0.3, 0.24, 0.13, 0.15], [0.3, 0.24, 0.13, 0.15], [-0.3, 0.54, 0.13, 0.14], [0, 0.54, 0.13, 0.14], [0.3, 0.54, 0.13, 0.14], [0, 0.15, 0.15, 0.26]]) parts.push(paint(new THREE.BoxGeometry(w, h, 0.012).translate(x, y, 0.503).rotateY((s * Math.PI) / 2), "#33404a"));
  return mergeGeometries(parts.map((g) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; }));
}
/** A street lamp: a fluted post on its base, an arm, a hood; [the iron, the light under it]. */
function lampParts() {
  const iron = [turned([[0.24, 0], [0.24, 0.12], [0.17, 0.2], [0.15, 0.62], [0.09, 0.78], [0.065, 1], [0.05, 4.2], [0.08, 4.25], [0.08, 4.35], [0, 4.4]], 12)], c = new THREE.CatmullRomCurve3([[0, 4.2, 0], [0.12, 4.62, 0], [0.55, 4.78, 0], [0.92, 4.6, 0]].map((p) => new THREE.Vector3(...p)));
  iron.push(faced(new THREE.TubeGeometry(c, 12, 0.032, 6)), turned([[0.3, 4.32], [0.29, 4.36], [0.2, 4.5], [0.07, 4.56], [0.05, 4.62], [0, 4.62]], 16).translate(0.92, 0, 0), softBox(0.03, 0.03, 0.6, 0.01).translate(0, 3.5, 0));
  const strip = (l) => mergeGeometries(l.map((g) => { for (const k of Object.keys(g.attributes)) if (!["position", "normal", "aFace"].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }));
  return [paint(strip(iron), "#27302c"), turned([[0.24, 4.31], [0.2, 4.24], [0.1, 4.19], [0, 4.18]].reverse(), 14).translate(0.92, 0, 0)];
}


export function* islandSteps({ scene, map, catalogue, stream, plan, light = null, tier = 3, phone = false, lean = standalone() }) {
  const group = new THREE.Group();
  group.name = "royale-island";
  scene.add(group);
  const byKey = new Map(catalogue.map((c) => [c.key, c]));
  const keys = [...new Set(map.buildings.map((b) => b.key))];
  const matrixOf = (b) => m4.compose(p4.set(b.x, b.y + 0.02, b.z), q4.setFromAxisAngle(UP, b.ry), s4.set(1, 1, 1)).clone();

  const night = Boolean(light?.mood?.stars), F = finishes({ night, low: phone || tier < 2 });
  /* ---------- stand-ins: every building as a plain house until its model is in ---------- */
  const stand = new THREE.InstancedMesh(standIn(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, name: "royale-standin" }), map.buildings.length);
  stand.name = "royale-standins";
  stand.castShadow = stand.receiveShadow = true;
  map.buildings.forEach((b, i) => {
    const [bx0, bx1, bz0, bz1] = b.body, cx = (bx0 + bx1) / 2, cz = (bz0 + bz1) / 2, c = Math.cos(b.ry), s = Math.sin(b.ry);
    stand.setMatrixAt(i, m4.compose(p4.set(b.x + cx * c + cz * s, b.y, b.z - cx * s + cz * c), q4.setFromAxisAngle(UP, b.ry), s4.set(bx1 - bx0, Math.min(b.h, 10), bz1 - bz0)));
    stand.setColorAt(i, c4.setHSL(0.09 + ((i * 7) % 5) * 0.012, 0.12, 0.72 + ((i * 13) % 7) * 0.03));
  });
  stand.instanceMatrix.needsUpdate = true;
  group.add(stand);
  const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

  yield;

  /* ---------- the models: one BatchedMesh a surface kind ---------- */
  const batches = {};
  const need = (k) => {
    if (batches[k]) return batches[k];
    const [verts, index] = ROOM[k].map((n, i) => n + (lean ? FAR_ROOM[k][i] : 0)), bm = new THREE.BatchedMesh(map.buildings.length, verts, index, F.of(k));
    bm.name = `royale-buildings-${k}`;
    bm.castShadow = k !== "glass" && k !== "neon";
    bm.receiveShadow = k !== "neon";
    bm.perObjectFrustumCulled = true;
    bm.sortObjects = k === "glass";
    group.add(bm);
    return (batches[k] = { bm, verts, index, usedV: 0, usedI: 0 });
  };
  function addGeometry(k, geo) {
    const B = need(k), v = geo.attributes.position.count, n = geo.index ? geo.index.count : v;
    if (B.usedV + v > B.verts || B.usedI + n > B.index) {
      while (B.usedV + v > B.verts) B.verts *= 2;
      while (B.usedI + n > B.index) B.index *= 2;
      B.bm.setGeometrySize(B.verts, B.index);
    }
    B.usedV += v; B.usedI += n;
    return B.bm.addGeometry(geo);
  }
  const loaded = new Set(), loading = new Set(), gltfs = new Map(), inst = new Map(); // (a building's instances: [[kind, id]…])
  let busy = 0, disposed = false;
  function load(key) {
    loading.add(key);
    busy++;
    loadGLB(fileUrl(byKey.get(key).file)).then((g) => {
      busy--;
      loading.delete(key);
      if (disposed) return;
      if (!g) return void loaded.add(key); // (a model that won't load keeps its stand-in, and never holds up the rest)
      gltfs.set(key, g);
      const geos = bakeForInstancing(g.scene);
      for (const k of KINDS) {
        let geo = geos[k];
        if (!geo) continue;
        for (const name of Object.keys(geo.attributes)) if (!["position", "normal", "color"].includes(name)) geo.deleteAttribute(name);
        if (!geo.attributes.color) paint(geo, "#ffffff");
        faced(geo);
        const gid = addGeometry(k, geo);
        if (lean && k !== "glass") farther(key, k, geo, gid);
        map.buildings.forEach((b) => {
          if (b.key !== key) return;
          const id = batches[k].bm.addInstance(gid);
          batches[k].bm.setMatrixAt(id, matrixOf(b));
          (inst.get(b.id) ?? inst.set(b.id, []).get(b.id)).push([k, id]);
          if (hidden.has(b.id)) batches[k].bm.setVisibleAt(id, false);
        });
      }
      map.buildings.forEach((b, i) => b.key === key && stand.setMatrixAt(i, HIDE));
      stand.instanceMatrix.needsUpdate = true;
      loaded.add(key);
    });
  }
  // ---- a model's copies for afar: [the model's own number, then theirs, finest first] by its kind and key, and which each building's drawn from ----
  const shapes = new Map(), drawn = new Map(), eye = new THREE.Vector3();
  const reach = new Map(map.buildings.map((b) => [b, Math.hypot(Math.max(-b.body[0], b.body[1]), Math.max(-b.body[2], b.body[3]))]));
  function farther(key, k, geo, gid) {
    copies(geo).then((list) => {
      if (disposed || !list) return;
      shapes.set(`${k} ${key}`, [gid, ...list.map((c) => {
        const g = new THREE.BufferGeometry();
        for (const name of ["position", "normal", "color"]) g.setAttribute(name, new THREE.BufferAttribute(c[name], 3));
        return addGeometry(k, faced(g.setIndex(new THREE.BufferAttribute(c.index, 1))));
      })]);
      for (const b of map.buildings) if (b.key === key) drawn.delete(b);
    });
  }
  /** Every building from the copy that's fine enough from here. */
  function shape(camera) {
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (const b of map.buildings) {
      const k = copyAt(Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) - reach.get(b));
      if (drawn.get(b) === k) continue;
      drawn.set(b, k);
      for (const [kind, id] of inst.get(b.id) ?? []) { const S = shapes.get(`${kind} ${b.key}`); if (S) batches[kind].bm.setGeometryIdAt(id, S[k + 1]); }
    }
  }
  /** Which models to fetch next: the nearest buildings' first (all of them come in, the island is seen whole from above). */
  function feed(x, z) {
    if (busy >= (phone ? 2 : 4)) return;
    let best = null, bd = Infinity;
    for (const b of map.buildings) {
      if (loaded.has(b.key) || loading.has(b.key)) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) (bd = d), (best = b.key);
    }
    if (best) load(best);
  }

  /* ---------- the Crystal Palace's touch (grace.js): each place's own, drawn from as far as it reads ---------- */
  const graces = [];
  {
    const kits = new Map(), mats = new Map(), matFor = (k) => mats.get(k) ?? mats.set(k, k === "crystal" ? Object.assign(crystalMaterial(), { transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }) : finish(k, { low: phone || tier < 2 })).get(k);
    const kitOf = (kind) => { const by = new Map(); for (const [k, g] of grace(kind, { phone })) (by.get(k) ?? by.set(k, []).get(k)).push(g); return [...by].map(([k, list]) => [k, fuse(list)]); };
    for (const f of map.features) {
      yield;
      const g = new THREE.Group();
      (g.name = `royale-${f.kind}`), g.position.set(f.x, f.y, f.z), (g.rotation.y = f.ry ?? 0);
      for (const [k, geo] of kits.get(f.kind) ?? kits.set(f.kind, kitOf(f.kind)).get(f.kind)) { const m = new THREE.Mesh(geo, matFor(k)); (m.castShadow = !phone && k !== "crystal" && k !== "glow"), (m.receiveShadow = k !== "crystal"), (m.renderOrder = k === "crystal" ? 2 : 0), g.add(m); }
      group.add(g), graces.push({ g, f, far: { pavilion: 1500, obelisk: 700 }[f.kind] ?? 260 });
    }
  }
  yield;
  /* ---------- the street lamps, and a planted bed round each town's, hamlet's and landmark's stone ---------- */
  {
    const beds = map.features.filter((f) => f.kind !== "pavilion"), R = (f) => (f.kind === "lantern" ? 1.9 : 3.1), edge = [], soil = [];
    for (const f of beds) {
      const r = R(f), y = map.heightAt(f.x, f.z);
      edge.push(faced(turned([[r - 0.02, 0.05], [r - 0.02, 0.2], [r + 0.02, 0.24], [r + 0.2, 0.24], [r + 0.24, 0.2], [r + 0.24, -0.4]].reverse(), phone ? 24 : 48)).translate(f.x, y, f.z)), soil.push(new THREE.RingGeometry(0.4, r, 32, 1).rotateX(-Math.PI / 2).translate(f.x, y + 0.15, f.z));
    }
    const put = (list, color, mat) => { const m = new THREE.Mesh(paint(mergeGeometries(list.map((g) => { for (const k of Object.keys(g.attributes)) if (!["position", "normal", "aFace"].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; })), color), mat); (m.name = "royale-beds"), (m.receiveShadow = true), group.add(m); };
    if (beds.length) put(edge, "#b9b2a4", F.of("satin")), put(soil.map((g) => faced(g)), "#4a3826", F.of("satin"));
  }
  yield;
  let posts = null; // (the lamps' posts, near and far)
  {
    const at = lampsOf(map), [iron, bulb] = lampParts();
    for (const [geo, mat] of [[iron, F.of("gloss")], [bulb, new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe3ad").multiplyScalar(night ? 2.2 : 0.95), toneMapped: false, name: "royale-lamp" })]]) {
      if (!at.length) break;
      const im = new THREE.InstancedMesh(geo, mat, at.length);
      at.forEach(([x, z, a], i) => im.setMatrixAt(i, m4.compose(p4.set(x, map.heightAt(x, z), z), q4.setFromAxisAngle(UP, a), s4.set(1, 1, 1))));
      (im.name = "royale-lamps"), (im.castShadow = !phone && geo === iron), im.computeBoundingSphere(), group.add(im);
      if (lean && geo === iron) (posts = nearFar(im, 0.2)), group.add(posts.far);
    }
  }

  /* ---------- the wild country between: trees, rocks, the lawn and what grows in it (wild.js) ---------- */
  const wild = yield* wildSteps({ group, map, stream, plan, tier, phone, light });

  /* ---------- a walk-in room's building: its whole model while its door is open (rooms-in.js slides the leaves) ---------- */
  const live = new Map(), hidden = new Set(); // b.id → { root, door }; b.id: drawn by neither (the camera in its room)
  const showBatched = (b) => { for (const [k, id] of inst.get(b.id) ?? []) batches[k].bm.setVisibleAt(id, !hidden.has(b.id) && !live.has(b.id)); };
  function swapIn(b) {
    const g = gltfs.get(b.key);
    if (!g) return null; // (its model isn't in yet: the door stays shut, as it's drawn)
    const root = g.scene.clone(true);
    const baked = bakeInPlace(root, { clips: g.animations ?? [], shadows: !phone });
    root.traverse((o) => { if (!o.isMesh) return; const m = o.material; faced(o.geometry), (o.material = F.of(m.isMeshBasicMaterial ? "neon" : m.transparent ? "glass" : m.roughness < 0.3 ? "gloss" : "satin")); }); // (the same finishes, so opening its door changes nothing else)
    if (!baked.door) return null; // (a model with no door to open: the batched one stays)
    root.position.set(b.x, b.y + 0.02, b.z);
    root.rotation.y = b.ry;
    root.visible = !hidden.has(b.id);
    group.add(root);
    const L = { root, door: baked.door };
    live.set(b.id, L);
    showBatched(b);
    return L;
  }
  function swapOut(b) {
    const L = live.get(b.id);
    if (!L) return;
    group.remove(L.root);
    L.root.traverse((o) => o.isMesh && o.geometry.dispose()); // (its baked geometry is its own; the materials are mats.js's)
    live.delete(b.id);
    showBatched(b);
  }
  function look(b) {
    const grp = {
      get visible() { return !hidden.has(b.id); },
      set visible(v) {
        if (v) hidden.delete(b.id); else hidden.add(b.id);
        const L = live.get(b.id);
        if (L) L.root.visible = Boolean(v);
        showBatched(b);
      },
    };
    const door = {
      set(k) {
        const L = live.get(b.id) ?? (k > 0 ? swapIn(b) : null);
        L?.door.set(k);
        if (k <= 0 && L) swapOut(b);
      },
    };
    return { grp, door };
  }

  let slow = 0;
  return {
    group,
    look,
    wild,
    update(dt, t, x, z, camera) {
      wild.update(dt, t, x, z, camera);
      if ((slow -= dt) <= 0) {
        (slow = 0.25), feed(x, z);
        if (lean && camera) shape(camera), posts?.sort(eye.x, eye.y, eye.z);
        for (const { g, f, far } of graces) g.visible = Math.hypot(f.x - x, f.z - z) < far;
      }
      flushPools();
    },
    stats: () => ({ loaded: loaded.size, keys: keys.length, standins: map.buildings.length - map.buildings.filter((b) => loaded.has(b.key)).length, ...wild.stats(), live: live.size }),
    dispose() {
      disposed = true;
      if (lean) copiesDone();
      wild.dispose();
      scene.remove(group);
      for (const B of Object.values(batches)) B.bm.dispose();
      stand.dispose();
    },
  };
}
