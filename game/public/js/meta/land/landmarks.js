// The Sendlands' landmarks and sites out in the land (land mode, from scenery.js): a ruin and a watchtower in every region
// (geo.js SITES.ruins and SITES.towers), every region's lair, the camp its boss walks from (geo.js LAIRS), and every
// waystone, shrine, beacon, camp, trading post, trader's wagon and gathering spot. Their shapes: wild-kits.js, lairs.js.
//
// Every shape is instanced: one InstancedMesh a part (its material and its tint) holds every one of that shape within
// reach, so the draw calls stay a handful however many there are. Two levels of detail: the whole build near you, a
// plain silhouette further out (a watchtower shows from far off; a shrine less far). A ruin's, a tower's and a lair's
// solid pieces are colliders only while you're near it (the sites' are art.js's). Nothing is allocated per frame: the
// instances are put again only when one comes or goes (looked at twice a second), and only for the shapes that changed.
//
//   const L = createLandmarks({ group, colliders, phone, kits, mats, MATS, camps, fire })
//   L.update(dt, x, z)   every frame (the bookkeeping twice a second)
//   L.stats()            { calls, instances, near, far, solids }
//   L.dispose()
import * as THREE from "three";
import * as G from "/realm/citadel/geo.js";
import { heightAt } from "/realm/citadel/terrain.js";
import { fires } from "../colosseum/surfaces.js";
import { lairBuilds, lairSolids } from "./lairs.js";

const TAU = Math.PI * 2;
const [CX, CY] = G.LAND.center;
/** Each region's stone (a ruin's, a tower's) and its colour (banners, roofs, a relic's glow). */
const STONE = {
  whisperwood: "#c9d0ba", lakes: "#d3dbdd", meadows: "#f6eedb", hashrock: "#cfcbd2", gorge: "#e6b592", ruins: "#d9d0c2",
  dunes: "#f3d9ac", spires: "#d2dcda", peaks: "#a8a2a2", mire: "#bfc0a2", reef: "#f3ead6", void: "#9d95a6",
};
const CLOTH = {
  whisperwood: "#3c7a4c", lakes: "#3a78a4", meadows: "#cf8f34", hashrock: "#6a62a6", gorge: "#b4502f", ruins: "#8a5f9c",
  dunes: "#c9683c", spires: "#3a9aa2", peaks: "#a8323a", mire: "#6d8a42", reef: "#3a9d8c", void: "#7f4aa0",
};
/** How far each kind shows (m): its whole build within `near`, its silhouette out to `far`; colliders within `solid`. */
const REACH = { tower: { near: 320, far: 1700, solid: 120 }, ruin: { near: 300, far: 1000, solid: 120 }, lair: { near: 300, far: 900, solid: 120 }, site: { near: 170, far: 700 }, small: { near: 240, far: 0 } };
const PHONE_REACH = { tower: { near: 200, far: 1000, solid: 90 }, ruin: { near: 180, far: 600, solid: 90 }, lair: { near: 180, far: 560, solid: 90 }, site: { near: 90, far: 420 }, small: { near: 120, far: 0 } };

const TOWER_SOLIDS = [{ circle: [0, 0, 3.4, 18] }];

const RUIN_HALL_SOLIDS = [
  { box: [-6.2, -6, 6.6, 1.1, 0, 5.4] }, { box: [1.2, -6, 4.8, 1.1, 0, 2.6] }, { box: [6.6, -6, 5.6, 1.1, 0, 4.1] },
  { box: [-9.2, -2.4, 1.1, 6.2, 0, 4.6] }, { box: [-9.2, 3.8, 1.1, 4.2, 0, 1.6] }, { box: [9.2, -3.6, 1.1, 4.6, 0, 3.3] }, { box: [9.2, 2.6, 1.1, 2.8, 0, 5.8] },
  { box: [-6.4, 6, 5.4, 1.1, 0, 3.8] }, { box: [6.8, 6, 4.6, 1.1, 0, 2.2] }, { circle: [-2.4, 6, 0.9, 5.8] }, { circle: [2.4, 6, 0.9, 5.8] },
  { circle: [-5.4, -1.6, 0.6, 5.2] }, { circle: [-1.8, -1.6, 0.6, 2.2] }, { circle: [1.8, -1.6, 0.6, 3.8] }, { box: [0, -4.2, 2.4, 1.4, 0, 1.2] },
];
const RUIN_RING_SOLIDS = [...Array.from({ length: 12 }, (_, k) => ({ circle: [Math.sin((k / 12) * TAU) * 8.6, Math.cos((k / 12) * TAU) * 8.6, 0.8, 7] })), { circle: [0, 0, 3.8, 2.6] }];
const RUIN_KIND = { whisperwood: "ruinHall", lakes: "ruinRing", meadows: "ruinHall", hashrock: "ruinRing", gorge: "ruinHall", ruins: "ruinRing", dunes: "ruinRing", spires: "ruinHall", peaks: "ruinRing", mire: "ruinHall", reef: "ruinHall", void: "ruinRing" };

export function createLandmarks({ group, colliders, phone = false, kits, mats, MATS, camps = [] }) {
  const root = new THREE.Group();
  root.name = "land-landmarks";
  group.add(root);
  const reach = phone ? PHONE_REACH : REACH;
  const LAIRS = lairBuilds(kits.tools);
  // every one: { kind ('tower' | 'ruin' | 'lair' | 'site' | 'small'), shape (its kit's name), x, z, ry, y, stone, cloth, state, solids }
  const all = [];
  const face = (x, z) => Math.atan2(CX - x, CY - z); // (its front, +z, toward the Citadel)
  for (const s of G.SITES.towers ?? []) all.push({ kind: "tower", shape: "tower", x: s.x, z: s.y, ry: face(s.x, s.y) + 0.5, region: s.region });
  for (const s of G.SITES.ruins ?? []) all.push({ kind: "ruin", shape: RUIN_KIND[s.region] ?? "ruinHall", x: s.x, z: s.y, ry: face(s.x, s.y) + G.hash(s.x, s.y, 5) - 0.5, region: s.region });
  for (const [region, id] of Object.entries(G.LAIRS)) {
    const c = id && G.SITE_BY_ID.get(id);
    if (c && LAIRS[region]) all.push({ kind: "lair", shape: `lair:${region}`, x: c.x, z: c.y, ry: face(c.x, c.y), region });
  }
  for (const [list, shape] of [["waystones", "waystone"], ["shrines", "shrine"], ["beacons", "beacon"], ["posts", "post"], ["merchants", "merchant"]])
    for (const s of G.SITES[list] ?? []) if (s.region !== "citadel") all.push({ kind: "site", shape, x: s.x, z: s.y, ry: face(s.x, s.y), region: s.region });
  const bosses = new Set(Object.values(G.LAIRS)); // (a boss stands where its camp's fire would be)
  for (const c of camps) { if (!bosses.has(c.id)) all.push({ kind: "small", shape: "fire", x: c.x, z: c.y, ry: G.hash(c.x, c.y, 3) * 6, region: c.region }); for (const t of c.props) all.push({ kind: "site", shape: "tent", x: t.x, z: t.y, ry: t.r, region: c.region }); }
  for (const n of G.SITES.nodes) all.push({ kind: "small", shape: `node:${n.skill}`, x: n.x, z: n.y, ry: G.hash(n.x, n.y, 3) * 6, region: n.region });
  all.push({ kind: "site", shape: "ascendant", x: G.ASCENDANT.at[0], z: G.ASCENDANT.at[1], ry: 0, region: "void" });
  for (const L of all) { L.y = heightAt(L.x, L.z); L.state = null; L.solids = null; L.stone = new THREE.Color(STONE[L.region] ?? "#c8c0d8"); L.cloth = new THREE.Color(CLOTH[L.region] ?? "#c8ff2e"); }
  const SOLIDS = { tower: TOWER_SOLIDS, ruinHall: RUIN_HALL_SOLIDS, ruinRing: RUIN_RING_SOLIDS }, BUILDS = {};
  for (const [k, [near, far]] of Object.entries(kits.BUILDS)) BUILDS[k] = [near, far ?? null, SOLIDS[k] ?? []];
  for (const r of Object.keys(LAIRS)) BUILDS[`lair:${r}`] = [LAIRS[r], null, lairSolids(r)];
  // a shape's pools, made when first wanted: { near: [{ mesh, tint }], far: [...], members: { near: [], far: [] } }
  const shapes = new Map();
  const WHITE = new THREE.Color("#ffffff");
  // a lair is built for its own spot (one of each): every piece on its own ground, none over a rift or in water
  const worldOf = (L, lx, lz) => { const c = Math.cos(L.ry), s = Math.sin(L.ry); return [L.x + lx * c + lz * s, L.z - lx * s + lz * c]; };
  const groundOff = (L, lx, lz) => { const [x, z] = worldOf(L, lx, lz); return G.waterAt(x, z) || G.blockedAt(x, z) ? null : heightAt(x, z) - L.y; };
  function shapeOf(name) {
    let S = shapes.get(name);
    if (S) return S;
    const [near0, far0] = BUILDS[name], cap = all.filter((L) => L.shape === name).length, one = name.startsWith("lair:") ? all.find((L) => L.shape === name) : null;
    const pools = (build) => (build ? kits.kit(build, one ? (x, z) => groundOff(one, x, z) : null) : []).map(({ tint, name: part, geo }) => {
      const m = new THREE.InstancedMesh(geo, mats.MAT[part] ?? MATS[part], cap), lit = part === "glow" || part === "lamp";
      m.name = `land-landmark-${name}`;
      m.count = 0;
      m.castShadow = !lit && !m.material.transparent;
      m.receiveShadow = !lit;
      for (let i = 0; i < cap; i++) m.setColorAt(i, WHITE);
      m.visible = false;
      root.add(m);
      return { mesh: m, tint };
    });
    S = { near: pools(near0), far: pools(far0), members: { near: [], far: [] }, dirty: false };
    shapes.set(name, S);
    return S;
  }
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  function refill(S) {
    for (const lod of ["near", "far"]) {
      const list = S.members[lod];
      for (const { mesh, tint } of S[lod]) {
        list.forEach((L, i) => {
          m4.compose(p4.set(L.x, L.y, L.z), q4.setFromAxisAngle(UP, L.ry), s4);
          mesh.setMatrixAt(i, m4);
          mesh.setColorAt(i, tint === "stone" ? L.stone : tint === "cloth" ? L.cloth : WHITE);
        });
        mesh.count = list.length;
        mesh.visible = list.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (list.length) mesh.computeBoundingSphere();
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    S.dirty = false;
  }
  function addSolids(L) {
    const lair = L.kind === "lair";
    L.solids = [];
    for (const o of BUILDS[L.shape][2]) {
      const [lx, lz] = o.circle ?? o.box, off = lair ? groundOff(L, lx, lz) : 0, [x, z] = worldOf(L, lx, lz), y = L.y + (off ?? 0);
      if (off == null) continue; // (a lair's piece that isn't there: over a rift or in water)
      if (o.circle) L.solids.push(colliders.circle({ x, z, r: o.circle[2], y0: y - 1, y1: y + o.circle[3], walk: true, wall: true, tag: `land:${L.kind}` }));
      else { const [, , w, d, ry, h] = o.box; L.solids.push(colliders.box({ x, z, ry: L.ry + ry, hw: w / 2, hd: d / 2, y0: y - 1, y1: y + h, walk: true, wall: true, tag: `land:${L.kind}` })); }
    }
  }
  function dropSolids(L) { for (const c of L.solids ?? []) colliders.remove(c); L.solids = null; }

  const burning = new THREE.Mesh(); // the camps' fires, one draw
  { const f = fires(all.filter((L) => L.shape === "fire").map((L) => [L.x, L.y + 0.08, L.z, 1.15])); burning.geometry = f.geometry, burning.material = f.material, (burning.frustumCulled = false), (burning.name = "land-fires"), root.add(burning); }
  let slow = 0;
  function update(dt, x, z) {
    if ((slow -= dt) > 0) return;
    slow = 0.5;
    for (const L of all) {
      const R = reach[L.kind], d = Math.hypot(L.x - x, L.z - z), want = d < R.near ? "near" : d < R.far && BUILDS[L.shape][1] ? "far" : null;
      if (want !== L.state) {
        const S = shapeOf(L.shape);
        if (L.state) S.members[L.state].splice(S.members[L.state].indexOf(L), 1);
        if (want) S.members[want].push(L);
        L.state = want;
        S.dirty = true;
      }
      if (!R.solid) continue;
      if (d < R.solid && !L.solids) addSolids(L);
      else if (d > R.solid * 1.3 && L.solids) dropSolids(L);
    }
    for (const S of shapes.values()) if (S.dirty) refill(S);
  }
  return {
    update,
    /** What it draws: draw calls (pools with instances), instances, near and far, colliders standing. */
    stats() {
      let calls = 0, instances = 0, near = 0, far = 0, solids = 0;
      for (const S of shapes.values()) for (const lod of ["near", "far"]) for (const { mesh } of S[lod]) if (mesh.count) (calls++, (instances += mesh.count));
      for (const L of all) { if (L.state === "near") near++; else if (L.state === "far") far++; if (L.solids) solids += L.solids.length; }
      return { calls, instances, near, far, solids, landmarks: all.length };
    },
    dispose() {
      for (const L of all) dropSolids(L);
      for (const S of shapes.values()) for (const lod of ["near", "far"]) for (const { mesh } of S[lod]) mesh.geometry.dispose(), mesh.dispose(); // (the mesh too: its instance buffers)
      burning.geometry.dispose(), burning.material.dispose();
      group.remove(root);
    },
  };
}
