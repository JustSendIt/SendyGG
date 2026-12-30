// Baking a GLB into a few draw calls. The asset factory models every surface
// as its own flat PBR material (one primitive each: 20+ draw calls for a
// landmark). Here the primitives that move together (under the same animated
// node) are merged by surface kind into one mesh each, their colours carried
// per vertex: solid (glossy or satin), glass, and neon (`Neon_*`, lifted into
// HDR for the bloom). A landmark becomes 3–8 draw calls; a prop 1–2, and its
// geometry can be instanced. Node names, empties (Door, Emblem, Attach_*) and
// animated nodes stay where they were, so clips still play.
//
// A landmark's ambient occlusion (the factory's `_AO` per vertex) darkens its
// colours here. Its `_Fx<Kind>` nodes (a flag, a fan, a crystal, a window's
// pane) merge with the rest and carry an `fx` attribute instead: neon.js's
// shader moves them (and draws a room behind each pane). Its door leaves (the
// DoorOpen clip's nodes) merge too: `door.set(k)` slides them, 0 shut … 1 open.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, toy } from "./mats.js";
import { fxify, nightLit } from "./neon.js";

/** The kinds an `_Fx<Kind>` node can be (the fx attribute's w). A spin about the node's up: 1 if that's up, 2 if it's the front. */
export const FX_KIND = { Spin: 1, SpinZ: 2, Bob: 3, Wave: 4, Pulse: 5, Win: 9 };
const FX_NAME = /_Fx([A-Za-z]+?)\d*$/;

const glassMats = new Map();
function glass(rim) {
  if (!glassMats.has(rim)) {
    const m = toy(undefined, { vertexColors: true, rough: 0.1, rim, rimStrength: 0.25, transparent: true, opacity: 0.42, name: `Glass_${rim}` });
    m.depthWrite = false;
    glassMats.set(rim, m);
  }
  return glassMats.get(rim);
}

/** Which bucket a material goes in, and the colour its vertices get (linear). */
function classify(m) {
  const name = m.name ?? "";
  if (/^Neon_/i.test(name)) {
    const c = new THREE.Color();
    if (m.emissive && m.emissive.getHex() !== 0) c.copy(m.emissive).multiplyScalar(Math.max(1, m.emissiveIntensity ?? 1));
    else c.copy(m.color ?? new THREE.Color(1, 1, 1));
    return { kind: "neon", color: c };
  }
  if (m.transparent || (m.opacity ?? 1) < 0.99) return { kind: "glass", color: (m.color ?? new THREE.Color(1, 1, 1)).clone() };
  const rough = m.roughness ?? 0.5;
  return { kind: rough < 0.2 ? "gloss" : "satin", color: (m.color ?? new THREE.Color(1, 1, 1)).clone() };
}

function prepare(geo, matrix, color, { ao = false, fx = null } = {}) {
  let g = geo.clone();
  const occ = ao ? g.attributes._ao : null, tint = g.attributes.color ?? null; // (a model painted vertex by vertex: the palm's)
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  g.morphAttributes = {};
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  if (!g.index) {
    const idx = new Uint32Array(g.attributes.position.count);
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = occ ? occ.getX(i) : 1;
    (col[i * 3] = color.r * a), (col[i * 3 + 1] = color.g * a), (col[i * 3 + 2] = color.b * a);
    if (tint) (col[i * 3] *= tint.getX(i)), (col[i * 3 + 1] *= tint.getY(i)), (col[i * 3 + 2] *= tint.getZ(i));
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  if (fx) g.setAttribute("fx", fxAttr(n, fx));
  return g;
}

/** The Send tile's ground neon (its rim light, the glow lines across its top, the path from the door), flat on the
 *  ground since the tile went flush (exteriors 89e750ca), at this share of its glow. At full strength, at night under
 *  bloom, it lit the lawn round every building as a blinding grid in the building's colour (2026-12-09). */
export const GROUND_NEON = 0.4;
/** m (the model's own): neon wholly under this is on the ground */
export const GROUND_Y = 0.1;

/** A neon piece's ground-level parts to GROUND_NEON: every vertex under GROUND_Y whose triangles all lie under it
 *  (a strip standing up from the ground keeps its glow, so no fade up its foot). In place; returns how many. */
export function dimGround(g, f = GROUND_NEON) {
  const p = g.attributes.position, c = g.attributes.color, ix = g.index?.array;
  if (!p || !c || !ix) return 0;
  const tall = new Uint8Array(p.count);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], d = ix[t + 2];
    if (Math.max(p.getY(a), p.getY(b), p.getY(d)) >= GROUND_Y) tall[a] = tall[b] = tall[d] = 1;
  }
  let n = 0;
  for (let i = 0; i < p.count; i++)
    if (!tall[i] && p.getY(i) < GROUND_Y) {
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
      n++;
    }
  return n;
}

/** Broad neon facing the sky (a roof, a terrace, a pool's face: not a line, a window or a sign), at this share of its
 *  glow: under bloom at night a whole roof of it went white (the Diamond Forge's, 2026-12-09). It still glows its
 *  colour, short of the bloom's threshold. */
export const BROAD_NEON = 0.55;
/** m (the model's own): a triangle at least this wide (twice its area over its longest edge) is a surface, not a line */
export const BROAD = 0.3;

/** A neon piece's broad, sky-facing parts over the ground to BROAD_NEON (the ground's own are dimGround's). In place;
 *  returns how many vertices. */
export function dimBroad(g, f = BROAD_NEON) {
  const p = g.attributes.position, c = g.attributes.color, ix = g.index?.array;
  if (!p || !c || !ix) return 0;
  const hit = new Uint8Array(p.count), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < ix.length; t += 3) {
    a.fromBufferAttribute(p, ix[t]), b.fromBufferAttribute(p, ix[t + 1]), d.fromBufferAttribute(p, ix[t + 2]);
    const ab = b.distanceTo(a), bd = d.distanceTo(b), da = a.distanceTo(d);
    n.crossVectors(b.clone().sub(a), d.clone().sub(a));
    const area2 = n.length();
    if (!(area2 > 0) || n.y / area2 < 0.7 || area2 / Math.max(ab, bd, da) < BROAD) continue;
    hit[ix[t]] = hit[ix[t + 1]] = hit[ix[t + 2]] = 1;
  }
  let k = 0;
  for (let i = 0; i < p.count; i++)
    if (hit[i] && p.getY(i) >= GROUND_Y) {
      c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
      k++;
    }
  return k;
}

/** The fx attribute: (pivot x, y, z in cm, kind) per vertex, the pivot in the merged mesh's frame. */
function fxAttr(n, fx) {
  const a = new Int16Array(n * 4);
  if (fx.kind)
    for (let i = 0; i < n; i++) (a[i * 4] = Math.round(fx.at.x * 100)), (a[i * 4 + 1] = Math.round(fx.at.y * 100)), (a[i * 4 + 2] = Math.round(fx.at.z * 100)), (a[i * 4 + 3] = fx.kind);
  return new THREE.BufferAttribute(a, 4);
}

/** The `_Fx` node over o (below the anchor), as { kind, at (its origin in the anchor's frame) }, or null. */
function fxOf(o, anchor, inv) {
  for (let p = o.parent; p && p !== anchor; p = p.parent) {
    const m = FX_NAME.exec(p.name ?? "");
    if (!m || !(m[1] in FX_KIND)) continue;
    const e = new THREE.Matrix4().multiplyMatrices(inv, p.matrixWorld).elements;
    let kind = FX_KIND[m[1]];
    if (kind === 1 && Math.abs(e[6]) > Math.abs(e[5])) kind = 2; // (its up is the front: a fan facing out)
    return { kind, at: new THREE.Vector3(e[12], e[13], e[14]) };
  }
  return null;
}

/** The names of nodes an animation moves. */
export function animatedNames(clips = []) {
  const s = new Set();
  for (const c of clips) for (const t of c.tracks) s.add(t.name.split(".")[0]);
  return s;
}

/**
 * Bakes `root` (a fresh clone of a glTF scene) in place: its meshes are replaced by merged ones.
 * opts.rim: the toy rim colour; opts.clips: the glTF's animations (their nodes keep their own meshes);
 * opts.shadows: cast and receive shadows. Returns { calls, triangles }.
 */
export function bakeInPlace(root, { rim = PAL.acid, clips = [], shadows = true, neonGain = 1.35 } = {}) {
  root.updateMatrixWorld(true);
  const doorClip = clips.find((c) => c.name === "DoorOpen") ?? null;
  const moving = animatedNames(clips.filter((c) => c !== doorClip));
  const leafNames = animatedNames(doorClip ? [doorClip] : []);
  const leafOf = (o) => {
    for (let p = o; p && p !== root; p = p.parent) if (leafNames.has(p.name)) return p;
    return null;
  };
  const anchorOf = (o) => {
    for (let p = o; p; p = p.parent) if (p === root || moving.has(p.name)) return p;
    return root;
  };
  const buckets = new Map(); // anchor → kind → [geo]
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    meshes.push(o);
  });
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
  const leaves = []; // { leaf, anchor, kind, geo } for the door
  for (const o of meshes) {
    const anchor = anchorOf(o);
    inv.copy(anchor.matrixWorld).invert();
    rel.multiplyMatrices(inv, o.matrixWorld);
    const fx = fxOf(o, anchor, inv);
    const leaf = leafOf(o);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = Array.isArray(o.material) && o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0];
      if (!m) continue;
      const { kind, color } = classify(m);
      let geo = o.geometry;
      if (groups.length > 1) {
        geo = geo.clone();
        geo.clearGroups();
        if (geo.index) geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(gr.start, gr.start + Math.min(gr.count, geo.index.count - gr.start)), 1));
      }
      const g = prepare(geo, rel, kind === "neon" ? color.multiplyScalar(neonGain) : color, { ao: kind !== "neon" && kind !== "glass", fx: kind === "glass" ? null : fx });
      if (kind === "neon" && anchor === root && !leaf) dimGround(g), dimBroad(g); // (in the model's own frame: the root's)
      if (!buckets.has(anchor)) buckets.set(anchor, new Map());
      const b = buckets.get(anchor);
      if (!b.has(kind)) b.set(kind, []);
      b.get(kind).push(g);
      if (leaf) leaves.push({ leaf, anchor, kind, geo: g });
    }
  }
  for (const o of meshes) o.parent?.remove(o);
  let calls = 0, triangles = 0;
  const placed = new Map(); // a leaf's geometry → { mesh, offset }
  for (const [anchor, kinds] of buckets) {
    for (const [kind, geos] of kinds) {
      // a bucket with moving parts carries fx on every vertex (0: still), so it merges and draws with neon.js's shader
      const fx = geos.some((g) => g.attributes.fx);
      if (fx) for (const g of geos) if (!g.attributes.fx) g.setAttribute("fx", fxAttr(g.attributes.position.count, { kind: 0 }));
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) continue;
      // (the neon, windows and lamps included, burns brighter at night: neon.js nightLit)
      const mat =
        kind === "neon"
          ? nightLit(fx ? fxify(neon("#ffffff", 1, { vertexColors: true, name: "bakedFx" })) : neon("#ffffff", 1, { vertexColors: true, name: "baked" }))
          : kind === "glass"
            ? glass(rim)
            : (fx ? fxify : (m) => m)(toy(undefined, { vertexColors: true, rough: kind === "gloss" ? 0.16 : 0.55, rim, rimStrength: 0.3, ...(fx ? { fx: true } : {}) }));
      const mesh = new THREE.Mesh(merged, mat);
      let offset = 0;
      for (const g of geos) {
        placed.set(g, { mesh, offset });
        offset += g.attributes.position.count;
      }
      mesh.name = `${anchor.name || "root"}_${kind}`;
      mesh.castShadow = shadows && kind !== "neon" && kind !== "glass";
      mesh.receiveShadow = shadows && kind !== "glass";
      if (kind === "glass") mesh.renderOrder = 2;
      anchor.add(mesh);
      calls++;
      triangles += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
    }
  }
  return { calls, triangles, door: doorClip && leaves.length ? doorOf(doorClip, leaves, placed) : null };
}

/**
 * The door's leaves, merged into their anchor's meshes, slid by hand from the DoorOpen clip (no mixer, no draw call
 * of their own): `set(k)` puts them where the clip has them at k of its length (0 shut … 1 open) and rewrites only
 * their vertices; `k` is where they are.
 */
function doorOf(clip, leaves, placed) {
  const parts = [];
  for (const { leaf, anchor, geo } of leaves) {
    const at = placed.get(geo);
    if (!at) continue;
    const pos = at.mesh.geometry.attributes.position, nrm = at.mesh.geometry.attributes.normal;
    const n = geo.attributes.position.count;
    parts.push({ leaf, anchor, pos, nrm, offset: at.offset, n, p0: pos.array.slice(at.offset * 3, (at.offset + n) * 3), n0: nrm.array.slice(at.offset * 3, (at.offset + n) * 3) });
  }
  const byLeaf = new Map(); // leaf → { tracks, rest, q (anchor ← leaf's parent) }
  for (const p of parts) {
    if (byLeaf.has(p.leaf)) continue;
    const tracks = clip.tracks.filter((t) => t.name.split(".")[0] === p.leaf.name).map((t) => ({ path: t.name.split(".").pop(), at: t.createInterpolant() }));
    p.leaf.updateMatrix();
    const q = new THREE.Matrix4().copy(p.anchor.matrixWorld).invert().multiply(p.leaf.parent.matrixWorld);
    byLeaf.set(p.leaf, { tracks, restInv: p.leaf.matrix.clone().invert(), q, qInv: q.clone().invert() });
  }
  const D = new THREE.Matrix4(), M = new THREE.Matrix4(), N = new THREE.Matrix3();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), v = new THREE.Vector3();
  const door = {
    k: 0,
    duration: clip.duration,
    set(k) {
      k = Math.max(0, Math.min(1, Number(k) || 0));
      if (Math.abs(k - door.k) < 1e-4) return;
      door.k = k;
      const time = k * clip.duration;
      const moved = new Map();
      for (const [leaf, L] of byLeaf) {
        P.copy(leaf.position), Q.copy(leaf.quaternion), S.copy(leaf.scale);
        for (const t of L.tracks) {
          const r = t.at.evaluate(time);
          if (t.path === "position") P.fromArray(r);
          else if (t.path === "quaternion") Q.fromArray(r);
          else if (t.path === "scale") S.fromArray(r);
        }
        // anchor-space move: q · leaf(t) · leaf(rest)⁻¹ · q⁻¹
        M.compose(P, Q, S);
        moved.set(leaf, D.copy(L.q).multiply(M).multiply(L.restInv).multiply(L.qInv).clone());
      }
      for (const p of parts) {
        const m = moved.get(p.leaf);
        N.getNormalMatrix(m);
        const a = p.pos.array, b = p.nrm.array, o = p.offset * 3;
        for (let i = 0; i < p.n * 3; i += 3) {
          v.set(p.p0[i], p.p0[i + 1], p.p0[i + 2]).applyMatrix4(m);
          (a[o + i] = v.x), (a[o + i + 1] = v.y), (a[o + i + 2] = v.z);
          v.set(p.n0[i], p.n0[i + 1], p.n0[i + 2]).applyMatrix3(N).normalize();
          (b[o + i] = v.x), (b[o + i + 1] = v.y), (b[o + i + 2] = v.z);
        }
        p.pos.addUpdateRange(o, p.n * 3);
        p.nrm.addUpdateRange(o, p.n * 3);
        p.pos.needsUpdate = p.nrm.needsUpdate = true;
      }
    },
  };
  return door;
}

/** One geometry per surface kind for a prop (all its nodes flattened), to instance. */
export function bakeForInstancing(scene, { neonGain = 1.35 } = {}) {
  const root = scene.clone();
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  const kinds = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const { kind, color } = classify(mats[0]);
    const g = prepare(o.geometry, o.matrixWorld, kind === "neon" ? color.multiplyScalar(neonGain) : color);
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(g);
  });
  const out = {};
  for (const [kind, geos] of kinds) out[kind] = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  return out;
}

/**
 * A procedural model's static parts merged: the unnamed, opaque meshes under each named node (or the root) that share a
 * material become one mesh in that node's frame (a vehicle of 20-odd parts becomes a handful of draws). Named nodes are
 * what code finds by name (the wheels, the bars, the rocket's fire, a plate): they keep their own meshes and move as
 * before. A mirrored part, a hidden one, a see-through one, one with several materials stays as it is. Returns root.
 */
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map(); // anchor → key → { mat, list }
  root.traverse((o) => {
    if (!o.isMesh || o.name || o.isInstancedMesh || o.isSkinnedMesh || o.morphTargetInfluences || Array.isArray(o.material)) return;
    if (o.material.transparent || !o.geometry?.attributes?.position) return;
    let anchor = root, shown = o.visible;
    for (let p = o.parent; p; p = p.parent) {
      if (p === root || p.name) {
        anchor = p;
        break;
      }
      shown &&= p.visible;
    }
    if (!shown) return;
    const g = o.geometry;
    const key = [o.material.uuid, Object.keys(g.attributes).sort().join(","), g.index ? 1 : 0, o.castShadow, o.receiveShadow, o.renderOrder, o.frustumCulled].join("|");
    if (!groups.has(anchor)) groups.set(anchor, new Map());
    const by = groups.get(anchor);
    if (!by.has(key)) by.set(key, { mat: o.material, list: [] });
    by.get(key).list.push(o);
  });
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
  for (const [anchor, by] of groups) {
    inv.copy(anchor.matrixWorld).invert();
    for (const { mat, list } of by.values()) {
      const parts = list.filter((o) => rel.multiplyMatrices(inv, o.matrixWorld).determinant() > 0);
      if (parts.length < 2) continue;
      // (a plain copy: a tube's or a cut shape's own clone() first builds one of a default shape, and throws it away)
      const geos = parts.map((o) => new THREE.BufferGeometry().copy(o.geometry).applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld)));
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = parts[0].castShadow;
      m.receiveShadow = parts[0].receiveShadow;
      m.renderOrder = parts[0].renderOrder;
      m.frustumCulled = parts[0].frustumCulled;
      for (const o of parts) o.parent.remove(o);
      anchor.add(m);
    }
  }
  return root;
}
