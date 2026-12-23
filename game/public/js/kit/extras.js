// The game's own quirks, vehicles and nature, as World Kit pieces (catalogue.js QUIRKS, VEHICLES, NATURE): the real
// models, never stand-ins. A quirk (meta/fun/quirk-models.js) and a vehicle (bike/, moto/, atv/, jetski/, sled/,
// circuit/) stand as one piece each, parked and still (their tricks and rides are Sendy Universe's for now). Nature is
// drawn the game's own way and instanced, so a world can have hundreds: its trees through the game's tree system
// (meta/trees.js: the same species, swaying in the same wind, one draw per species near and far), its flowers and lily
// pads as one instanced mesh per kind. A nature piece's own group is empty but for what the editor needs (a name, a pick
// by its footprint); install.js hands the set of them to nature() each time it changes.
//
//   extraModel(kind, ref, tint) → Promise<Object3D>      createNature({ root, colliders }) → { set(list), update(t), cull(cam), dispose() }
import * as THREE from "three";

/** One piece's model: a quirk's or a vehicle's (the game's builders, loaded when first wanted). */
export async function extraModel(kind, ref, tint = 0) {
  if (kind === "quirk") {
    const M = await import("../meta/fun/quirk-models.js");
    const make = { zip: M.zipTower, ball: () => M.ball(1.1) }[ref] ?? M[ref];
    const m = make?.();
    return m?.root ?? m ?? new THREE.Group();
  }
  if (kind === "vehicle") {
    if (ref.startsWith("car:")) {
      const { carModel } = await import("../meta/circuit/model.js");
      return carModel(ref.slice(4));
    }
    const at = { bike: ["../meta/bike/model.js", "bikeModel"], moto: ["../meta/moto/model.js", "motoModel"], atv: ["../meta/atv/model.js", "atvModel"], jetski: ["../meta/jetski/model.js", "jetskiModel"], sled: ["../meta/sled/model.js", "sledModel"] }[ref];
    if (!at) return new THREE.Group();
    const mod = await import(at[0]);
    return mod[at[1]](tint);
  }
  return new THREE.Group();
}

const h01 = (x, z, salt) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * A world's placed nature, instanced: `set(list)` (every nature piece: { id, ref, x, y, z, ry, s }) draws them all again,
 * one mesh per kind: trees and bushes the game's own (meta/trees.js geometry and material, swaying with the islands'),
 * palms, crystal trees and rocks the islands' own prop models, lily pads meta/sea/lilies.js's pad. Colliders go through
 * `colliders` (a recorder: cleared with each set).
 */
export function createNature({ root, trees, props = {}, rec }) {
  const group = new THREE.Group();
  group.name = "kit-nature";
  root.add(group);
  let made = [], owned = []; // (the meshes drawn, the materials made for them)
  let pad = null, padMat = null;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  const matrixOf = (o, k = 1) => m4.compose(p.set(o.x, o.y ?? 0, o.z), q.setFromEuler(e.set(0, ((o.ry ?? 0) * Math.PI) / 180, 0)), sc.setScalar((o.s ?? 1) * k));
  async function set(list) {
    for (const m of made) (group.remove(m), m.dispose?.());
    for (const m of owned) m.dispose();
    made = [];
    owned = [];
    rec.clear();
    if (!list.length) return;
    const { SPECIES, speciesGeometry } = await import("../meta/trees.js");
    const byRef = new Map();
    for (const o of list) (byRef.has(o.ref) ? byRef.get(o.ref) : byRef.set(o.ref, []).get(o.ref)).push(o);
    for (const [ref, os] of byRef) {
      const n = os.length;
      if (SPECIES[ref] && trees?.materials) {
        // the game's own tree: its detailed build, its material (sway, light), its tint per tree
        const S = SPECIES[ref], [, near] = speciesGeometry(ref), { mat, depth } = trees.materials(0);
        owned.push(mat, depth);
        const im = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
        const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        const shake = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        const vary = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        os.forEach((o, i) => {
          matrixOf(o).toArray(im.array, i * 16);
          col.set(S.tints[Math.floor(h01(o.x, o.z, 1) * S.tints.length)]).multiplyScalar(0.86 + h01(o.x, o.z, 2) * 0.18);
          tint.setXYZ(i, col.r, col.g, col.b);
          const la = h01(o.x, o.z, 3) * Math.PI * 2, lm = h01(o.x, o.z, 5) * 0.12;
          vary.setXYZW(i, Math.cos(la) * lm, Math.sin(la) * lm, 0, h01(o.x, o.z, 6));
          shake.setXYZW(i, 0, 0, 0, -99);
          if (!S.bush) rec.c.circle({ x: o.x, z: o.z, r: 0.35 * (o.s ?? 1), y0: o.y ?? 0, y1: (o.y ?? 0) + S.H * (o.s ?? 1) * 0.95, wall: true, walk: false, tag: "tree" });
        });
        const geo = new THREE.BufferGeometry();
        geo.index = near.index;
        for (const a of ["position", "normal", "uv", "color", "aWind", "aLeaf"]) geo.setAttribute(a, near.attributes[a]);
        geo.setAttribute("aTint", tint);
        geo.setAttribute("aShake", shake);
        geo.setAttribute("aVar", vary);
        const mesh = new THREE.InstancedMesh(geo, mat, n);
        mesh.instanceMatrix = im;
        mesh.customDepthMaterial = depth;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += 4;
        mesh.name = `kit-nature-${ref}`;
        group.add(mesh);
        made.push(mesh);
      } else if (ref === "lilypad") {
        const { padGeo } = await import("../meta/sea/lilies.js");
        pad ??= padGeo();
        padMat ??= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
        const mesh = new THREE.InstancedMesh(pad, padMat, n);
        os.forEach((o, i) => mesh.setMatrixAt(i, matrixOf(o, 1.4)));
        mesh.name = "kit-nature-lilypad";
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
        made.push(mesh);
      } else if (ref === "rock") {
        // rocks as real as the trees (meta/nature.js): a form for each spot, its own collider
        const { plantNature } = await import("../meta/nature.js");
        const mesh = plantNature("rock", "kit", os.map((o) => ({ x: o.x, y: o.y ?? 0, z: o.z, s: o.s ?? 1, ry: ((o.ry ?? 0) * Math.PI) / 180 })), { colliders: rec.c });
        mesh.name = "kit-nature-rock";
        group.add(mesh);
        made.push(mesh);
      } else if (props[ref]?.geos) {
        // the islands' own prop models (palms, crystal trees, rocks): one instanced mesh per surface, as props.js draws them
        const { neon, toy } = await import("../meta/mats.js");
        for (const [k, geo] of Object.entries(props[ref].geos)) {
          const mt = k === "neon" ? neon("#ffffff", 1, { vertexColors: true, name: "prop" }) : toy(undefined, { vertexColors: true, rough: k === "gloss" ? 0.16 : 0.55, rimStrength: k === "gloss" ? 0.6 : 0.25, transparent: k === "glass", opacity: k === "glass" ? 0.55 : 1 });
          owned.push(mt);
          const mesh = new THREE.InstancedMesh(geo, mt, n);
          os.forEach((o, i) => mesh.setMatrixAt(i, matrixOf(o)));
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.computeBoundingSphere();
          mesh.name = `kit-nature-${ref}`;
          group.add(mesh);
          made.push(mesh);
        }
        for (const o of os) rec.c.circle({ x: o.x, z: o.z, r: (ref === "rock" ? 0.6 : 0.5) * (o.s ?? 1), y0: o.y ?? 0, y1: (o.y ?? 0) + (props[ref].height ?? 2) * (o.s ?? 1), wall: true, walk: ref === "rock", tag: ref });
      }
    }
  }
  return {
    group,
    set,
    dispose() {
      for (const m of made) m.dispose?.();
      for (const m of owned) m.dispose();
      rec.clear();
      root.remove(group);
    },
  };
}

const NO_REC = { c: { box() {}, circle() {}, disc() {} }, clear() {} };
/** One nature piece on its own (the editor's ghost, the palette's picture): the same instanced drawing, one of it. */
export async function natureModel(ref, { trees, props }) {
  const holder = new THREE.Group();
  const one = createNature({ root: holder, trees, props, rec: NO_REC });
  await one.set([{ id: "one", ref, x: 0, y: 0, z: 0, ry: 0, s: 1 }]);
  return holder;
}

/**
 * A world's sea life (catalogue.js "sea:<species>"), its own way: each piece a school of the game's own creatures
 * (meta/sea/creatures.js shapeOf) swimming a loop round where it was put, just under the water (`seaY`), dolphins
 * leaping; one instanced mesh per species. `set(list)`, then `update(t)` every frame.
 */
const SCHOOL = { dolphin: [4, 6, 1.2], orca: [3, 9, 2], turtle: [2, 3.5, 0.8], jelly: [6, 2.5, 1.4], manta: [2, 5, 1.6], puffer: [4, 2, 0.9], clownfish: [8, 1.6, 0.7], stingray: [3, 3.5, 1.8], octopus: [1, 1, 1.6] }; // [how many, loop radius m, depth m]
export function createSea({ root, seaY = -2.2 }) {
  const group = new THREE.Group();
  group.name = "kit-sea";
  root.add(group);
  let schools = []; // { mesh, glow, list: [{ x, z, r, d, ph, sp, s }] }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  async function set(list) {
    for (const s of schools) for (const m of [s.mesh, s.glow]) if (m) (group.remove(m), m.material.dispose());
    schools = [];
    if (!list.length) return;
    const { shapeOf } = await import("../meta/sea/creatures.js");
    const { toy, neon } = await import("../meta/mats.js");
    const bySp = new Map();
    for (const o of list) {
      const sp = o.ref.slice(4);
      if (!bySp.has(sp)) bySp.set(sp, []);
      const [n, r, d] = SCHOOL[sp] ?? [3, 3, 1];
      for (let i = 0; i < n; i++) bySp.get(sp).push({ x: o.x, z: o.z, r: r * (o.s ?? 1) * (0.7 + 0.3 * ((i * 0.618) % 1)), d: d * (0.8 + 0.4 * ((i * 0.37) % 1)), ph: (i / n) * Math.PI * 2 + o.x * 0.1, sp, s: o.s ?? 1, dir: i % 2 ? 1 : -1 });
    }
    for (const [sp, fish] of bySp) {
      const shape = shapeOf(sp);
      if (!shape) continue;
      const mesh = new THREE.InstancedMesh(shape.geo, toy(undefined, { vertexColors: true, rough: 0.5, rim: shape.mat?.rim, rimStrength: shape.mat?.rimStrength ?? 0.2 }), fish.length);
      mesh.name = `kit-sea-${sp}`;
      mesh.frustumCulled = false;
      group.add(mesh);
      const glow = shape.glow ? new THREE.InstancedMesh(shape.glow, neon(shape.glowColor ?? "#ffffff", 2, { name: "Neon_kitsea" }), fish.length) : null;
      if (glow) ((glow.frustumCulled = false), group.add(glow));
      schools.push({ mesh, glow, fish, leaps: sp === "dolphin" || sp === "orca" });
    }
    update(0);
  }
  function update(t) {
    for (const s of schools)
      s.fish.forEach((f, i) => {
        const a = f.ph + t * (0.35 / Math.max(1, f.r * 0.25)) * f.dir;
        const x = f.x + Math.cos(a) * f.r, z = f.z + Math.sin(a) * f.r;
        // (a dolphin's leap: up out of the water and back, now and then)
        const hop = s.leaps ? Math.max(0, Math.sin(t * 0.9 + f.ph * 3)) ** 6 * (f.d + 1.6) : 0;
        p.set(x, seaY - f.d + hop, z);
        q.setFromEuler(e.set(s.leaps ? -Math.cos(t * 0.9 + f.ph * 3) * hop * 0.25 : 0, Math.atan2(-Math.sin(a) * f.dir, Math.cos(a) * f.dir) + Math.PI / 2, 0, "YXZ"));
        m4.compose(p, q, sc.setScalar(f.s));
        s.mesh.setMatrixAt(i, m4);
        s.glow?.setMatrixAt(i, m4);
      });
    for (const s of schools) {
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.glow) s.glow.instanceMatrix.needsUpdate = true;
    }
  }
  return {
    group,
    set,
    update,
    dispose() {
      for (const s of schools) for (const m of [s.mesh, s.glow]) if (m) m.material.dispose();
      root.remove(group);
    },
  };
}
/** One sea creature on its own (the palette's picture, the ghost). */
export async function seaModel(ref) {
  const { shapeOf } = await import("../meta/sea/creatures.js");
  const { toy } = await import("../meta/mats.js");
  const shape = shapeOf(ref.slice(4));
  const g = new THREE.Group();
  if (shape) g.add(new THREE.Mesh(shape.geo, toy(undefined, { vertexColors: true, rough: 0.5 })));
  return g;
}
