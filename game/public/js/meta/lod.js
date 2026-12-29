// Distant players at lower detail. Up close a remote player is the full
// Sendling (avatar.js: about 25 draw calls, its clips, its items, its blob
// shadow and the carved mouth, all exactly as they are). Past LOD.far from the
// camera it becomes one instance of a baked stand-in instead: the same
// Sendling in its rest pose, merged into one low-poly mesh (vertex clustering)
// and drawn in that player's three tints (its Sendling's tint pack when it plays
// as one: social/players.js, e.setFarColors). Every far player shares ONE draw
// call for the bodies and one more for the flames. Under LOD.near it is the full
// model again; the gap between the two distances means nobody flickers at the edge.
//
// A far stand-in has no clips and no rig. It leans, bobs, banks, swims and
// burns its flame from the same motion the full model reads (avatar.js's rules,
// minus the clips). Its full model stays in the scene, hidden, and ticks 4 times
// a second, so the flame point (other players' jets) and gestures carry on. Items
// (Season items and a Sendling's wardrobe pieces) and the Eye Shape aren't drawn
// on a far stand-in, and its name plate stays as it is.
//
//   const crowd = createCrowd(scene);                  // bakes once the Sendling GLB is in (crowd.ready)
//   crowd.begin(camera); crowd.put(root, tints, pose); … crowd.end();   every frame
//   lodLevel(was, d)  farPose(state, motion, dt, t, reduced)  bakeSendling(gltf, height)   (pure parts, for tests)
import { seeing } from "../vr/see.js";
import * as THREE from "three";
import { boundsOf, fileUrl, getManifest, loadGLB } from "./assets.js";
import { PAL, withRim } from "./mats.js";
import { clamp } from "../helpers.js";

/** Switch to the stand-in past `far` m from the camera, back to full detail under `near` (s: the hidden model's tick). */
export const LOD = { far: 30, near: 24, tick: 0.25, cap: 64 };

/** The level an entity should be at (0 full, 1 stand-in), given the one it is at now and its distance from the camera. */
export function lodLevel(was, d, far = LOD.far, near = LOD.near) {
  return was === 1 ? (d < near ? 0 : 1) : d > far ? 1 : 0;
}

/**
 * One frame of a far stand-in's pose, eased in `s` ({ lean, roll, phase, bob, thrust, swimK }), from a motion as the
 * full avatar reads it (speed, grounded, vy, turn, fly, float, climb, boost, sink, nitro, swim, swimPitch).
 * The same rules as avatar.js's update, without the clips or the rig.
 */
export function farPose(s, m, dt, t, reduced = false) {
  const airy = m.fly || m.float;
  let lean = m.grounded ? Math.min(0.32, m.speed * 0.03) : -clamp(m.vy * 0.02, -0.25, 0.25);
  let roll = clamp(-m.turn * 0.09, -0.35, 0.35);
  if (m.fly) {
    lean = Math.min(0.55, m.speed * 0.032) + (m.climb > 0 ? -0.08 : m.climb < 0 ? 0.14 : 0);
    roll = clamp(-m.turn * 0.16, -0.6, 0.6);
  } else if (m.float) {
    lean = Math.min(0.22, m.speed * 0.025);
    roll = reduced ? 0 : Math.sin(t * 1.7) * 0.08;
  } else if (m.nitro && m.grounded) lean = Math.min(0.44, m.speed * 0.032);
  s.swimK += ((m.swim ? 1 : 0) - s.swimK) * Math.min(1, dt * 6);
  if (m.swim) {
    lean = m.swim === 1 ? 0.12 + Math.min(0.3, m.speed * 0.15) : m.swim === 2 ? 1.2 : clamp(1.3 + (m.swimPitch ?? 0), 0.55, 2.2);
    roll = 0;
  }
  s.lean += (lean - s.lean) * Math.min(1, dt * (m.fly ? 5 : 8));
  s.roll += (roll - s.roll) * Math.min(1, dt * (m.fly ? 4 : 6));
  s.phase += dt * (m.grounded ? 2 + m.speed * 1.35 : 0);
  let bob = reduced ? 0 : m.grounded && !airy ? Math.abs(Math.sin(s.phase)) * Math.min(0.12, m.speed * 0.016) : 0;
  if (airy && !reduced) bob = Math.sin(t * 2.5) * (m.fly ? 0.1 : 0.06) * Math.max(0.25, 1 - m.speed / 10);
  s.bob = bob;
  const thrustT = m.swim ? (m.swim === 3 ? 0.2 : 0.55) : m.fly ? (m.sink ? 1.4 : 1.8 + Math.max(0, m.climb) * 0.6 + Math.min(1, m.speed / 20) * 0.7 + (m.boost ? 0.5 : 0) - (m.climb < 0 ? 0.5 : 0)) + (m.nitro ? 1.3 : 0) : m.nitro ? 2.6 : m.float ? 1.25 : 1;
  s.thrust += (thrustT - s.thrust) * Math.min(1, dt * 9);
  return s;
}
export const poseState = () => ({ lean: 0, roll: 0, phase: 0, bob: 0, thrust: 1, swimK: 0 });

// --- the bake ---------------------------------------------------------------------------------------------
// tint slots: 0 the vertex's own colour, 1 primary, 2 secondary, 3 accent, 4 own colour without the toy rim (the mouth's dent)
const SLOT = { Tint_Primary: 1, Tint_Secondary: 2, Tint_Accent: 3, Sendy_Body: 1, Sendy_Hand: 2, Sendy_Fin: 2, Sendling_MouthInner: 4 };
const SKIP = /Shine/; // the eyes' glints: a pixel at this distance
const FLAME = /(^|_)Flame$/;

/** An attribute's numbers as they are, and how many to a vertex (a packed one's worked out first). */
const numbers = (a) => {
  if (!a) return [null, 3];
  if (!a.isInterleavedBufferAttribute && !a.normalized) return [a.array, a.itemSize];
  const out = new Float64Array(a.count * 3);
  for (let i = 0; i < a.count; i++) (out[i * 3] = a.getX(i)), (out[i * 3 + 1] = a.getY(i)), (out[i * 3 + 2] = a.getZ(i));
  return [out, 3];
};
/** Which of up to `n` triples of whole numbers is this one, by the order they first came: of(x, y, z) → its number (new ones too: count). */
function triples(n) {
  let size = 32;
  while (size < n * 2) size *= 2;
  const slots = new Int32Array(size), at = new Int32Array(n * 3), mask = size - 1;
  let count = 0;
  return {
    get count() {
      return count;
    },
    of(x, y, z) {
      let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
      for (let s = (h ^ (h >>> 12)) & mask; ; s = (s + 1) & mask) {
        const k = slots[s] - 1, o = k * 3;
        if (k < 0) {
          (at[count * 3] = x), (at[count * 3 + 1] = y), (at[count * 3 + 2] = z);
          slots[s] = ++count;
          return count - 1;
        }
        if (at[o] === x && at[o + 1] === y && at[o + 2] === z) return k;
      }
    },
  };
}
const cellOf = (v) => (v === v ? Math.round(v) : 0x7fffffff); // (a broken corner keeps to itself)

/**
 * Vertex clustering: snaps the vertices of one part to a grid `cell` m wide, merges each cell's vertices into their
 * average (normals averaged too, and colours: col, when the part has its own), and drops the triangles that collapse.
 * Returns { pos, nor, index, col? } (index a plain array, the rest typed ones).
 */
export function cluster(geo, cell) {
  const n = geo.attributes.position.count, [P, ps] = numbers(geo.attributes.position), [N, ns] = numbers(geo.attributes.normal), [C, cs] = numbers(geo.attributes.color);
  const cells = triples(n), remap = new Uint32Array(n), cnt = new Float64Array(n);
  const pos = new Float64Array(n * 3), nor = new Float64Array(n * 3), col = C ? new Float64Array(n * 3) : undefined;
  for (let i = 0; i < n; i++) {
    const x = P[i * ps], y = P[i * ps + 1], z = P[i * ps + 2];
    const v = cells.of(cellOf(x / cell), cellOf(y / cell), cellOf(z / cell)), o = v * 3;
    (pos[o] += x), (pos[o + 1] += y), (pos[o + 2] += z);
    if (N) (nor[o] += N[i * ns]), (nor[o + 1] += N[i * ns + 1]), (nor[o + 2] += N[i * ns + 2]);
    if (C) (col[o] += C[i * cs]), (col[o + 1] += C[i * cs + 1]), (col[o + 2] += C[i * cs + 2]);
    cnt[v]++;
    remap[i] = v;
  }
  const m = cells.count;
  for (let v = 0; v < m; v++) for (let c = 0; c < 3; c++) (pos[v * 3 + c] /= cnt[v]), C && (col[v * 3 + c] /= cnt[v]);
  const src = geo.index ? geo.index.array : null, corners = src ? src.length : n;
  const index = [], seen = triples(Math.ceil(corners / 3));
  for (let i = 0; i + 2 < corners; i += 3) {
    const a = remap[src ? src[i] : i], b = remap[src ? src[i + 1] : i + 1], c = remap[src ? src[i + 2] : i + 2];
    if (a === b || b === c || a === c) continue;
    const was = seen.count; // (one winding, rotated to its lowest index)
    if (a < b && a < c) seen.of(a, b, c);
    else if (b < c) seen.of(b, c, a);
    else seen.of(c, a, b);
    if (seen.count > was) index.push(a, b, c);
  }
  // a normal averaged across a thin part can cancel out: those take the face normals of what's left instead
  let face = null;
  const faces = () => {
    face = new Float32Array(m * 3);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
      const bx = pos[b] - pos[a], by = pos[b + 1] - pos[a + 1], bz = pos[b + 2] - pos[a + 2], dx = pos[c] - pos[a], dy = pos[c + 1] - pos[a + 1], dz = pos[c + 2] - pos[a + 2];
      const x = by * dz - bz * dy, y = bz * dx - bx * dz, z = bx * dy - by * dx;
      (face[a] += x), (face[a + 1] += y), (face[a + 2] += z);
      (face[b] += x), (face[b + 1] += y), (face[b + 2] += z);
      (face[c] += x), (face[c + 1] += y), (face[c + 2] += z);
    }
    return face;
  };
  for (let v = 0; v < m; v++) {
    const o = v * 3;
    let x = nor[o], y = nor[o + 1], z = nor[o + 2];
    if (Math.sqrt(x * x + y * y + z * z) < 0.35 * cnt[v]) (face ?? faces()), (x = face[o]), (y = face[o + 1]), (z = face[o + 2]);
    const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    (nor[o] = x * k), (nor[o + 1] = y * k), (nor[o + 2] = z * k);
  }
  return { pos: pos.subarray(0, m * 3), nor: nor.subarray(0, m * 3), index, col: col?.subarray(0, m * 3) };
}

/**
 * The stand-in's geometry from a loaded Sendling glTF (fit like avatar.js: `height` tall, feet at the origin):
 * { body: BufferGeometry (position, normal, color, lodSlot), flame: BufferGeometry in the flame node's own frame
 *   (position, normal, color: HDR neon), flameAt: Matrix4 (the flame node in the model), tints: { primary, secondary,
 *   accent } (the model's own colours), tris: { full, body, flame } }.
 */
export function bakeSendling(gltf, height = 1.8, { cellK = 0.15, minCell = 0.03, maxCell = 0.11 } = {}) {
  const model = gltf.scene.clone(true); // the nodes only: geometry and materials are shared, and only read
  model.position.set(0, 0, 0);
  model.quaternion.identity();
  model.scale.set(1, 1, 1);
  const box = boundsOf(model, /Flame/);
  const k = height / (box.max.y - box.min.y || 1);
  model.scale.setScalar(k);
  model.position.y = -box.min.y * k;
  model.updateMatrixWorld(true);
  let flameNode = null;
  model.traverse((o) => {
    if (!flameNode && FLAME.test(o.name)) flameNode = o;
  });
  const flameAt = flameNode ? flameNode.matrixWorld.clone() : new THREE.Matrix4().makeTranslation(0, 0.4, -0.2);
  const toFlame = flameAt.clone().invert();
  const body = { pos: [], nor: [], col: [], slot: [], index: [] };
  const flame = { pos: [], nor: [], col: [], slot: [], index: [] };
  const tints = {};
  const tris = { full: 0, body: 0, flame: 0 };
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), c = new THREE.Color();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const name = mat?.name ?? "";
    tris.full += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    if (SKIP.test(name) || SKIP.test(o.name)) return;
    let inFlame = false;
    for (let p = o; p; p = p.parent) if (p === flameNode) inFlame = true;
    const out = inFlame ? flame : body;
    const slot = inFlame ? 0 : SLOT[name] ?? 0;
    if (slot >= 1 && slot <= 3) {
      const key = ["", "primary", "secondary", "accent"][slot];
      tints[key] ??= "#" + mat.color.getHexString();
    }
    // the part in the model's frame (or the flame's), then clustered at a cell sized to the part
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", o.geometry.attributes.position.clone());
    if (o.geometry.attributes.normal) g.setAttribute("normal", o.geometry.attributes.normal.clone());
    if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    m4.copy(o.matrixWorld);
    if (inFlame) m4.premultiply(toFlame);
    g.applyMatrix4(m4);
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(v).length();
    const cl = inFlame ? cluster(g, Math.max(0.004, size * 0.08)) : cluster(g, clamp(size * cellK, minCell, maxCell));
    // its colour: a neon flame's glow (HDR, for the bloom), a tint's white (the instance's tint multiplies it), else its own
    if (inFlame) c.copy(mat.emissive && mat.emissive.getHex() ? mat.emissive : mat.color).multiplyScalar(Math.max(3, mat.emissiveIntensity ?? 1));
    else if (slot >= 1 && slot <= 3) c.setRGB(1, 1, 1);
    else c.copy(mat.color);
    const base = out.pos.length / 3;
    for (let i = 0; i < cl.pos.length; i += 3) {
      out.pos.push(cl.pos[i], cl.pos[i + 1], cl.pos[i + 2]);
      out.nor.push(cl.nor[i], cl.nor[i + 1], cl.nor[i + 2]);
      out.col.push(c.r, c.g, c.b);
      out.slot.push(slot);
    }
    for (const i of cl.index) out.index.push(base + i);
    g.dispose();
  });
  const build = (b, withSlot) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
    if (withSlot) g.setAttribute("lodSlot", new THREE.Float32BufferAttribute(b.slot, 1));
    g.setIndex(b.index);
    g.computeBoundingSphere();
    return g;
  };
  tris.body = body.index.length / 3;
  tris.flame = flame.index.length / 3;
  return { body: build(body, true), flame: build(flame, false), flameAt, tints, tris };
}

// --- the crowd: every far stand-in in two instanced draws -----------------------------------------------------
function bodyMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0 });
  m.name = "LodSendling";
  withRim(m, PAL.acid, 0.28, 3); // the same toy rim as a remote player's full model
  const rim = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    rim(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float lodSlot;\nattribute vec3 lodTintP;\nattribute vec3 lodTintS;\nattribute vec3 lodTintA;\nvarying float vLodRim;")
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vColor.rgb *= lodSlot < 0.5 ? vec3(1.0) : lodSlot < 1.5 ? lodTintP : lodSlot < 2.5 ? lodTintS : lodSlot < 3.5 ? lodTintA : vec3(1.0);
        vLodRim = lodSlot > 3.5 ? 0.0 : 1.0;`,
      );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLodRim;").replace("totalEmissiveRadiance += rimColor", "totalEmissiveRadiance += vLodRim * rimColor");
  };
  m.customProgramCacheKey = () => "toyRim2|lodSendling1";
  return m;
}

/** The far players' stand-ins in `scene`: two InstancedMeshes, refilled every frame with the ones in view (gltf: the Sendling, already loaded; tests). */
export function createCrowd(scene, { cap = LOD.cap, gltf: given = null } = {}) {
  let kit = null, bodies = null, flames = null, tP = null, tS = null, tA = null, n = 0, size = 0, warm = 0;
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const mRoot = new THREE.Matrix4(), mBody = new THREE.Matrix4(), mFlame = new THREE.Matrix4(), mS = new THREE.Matrix4();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const stats = { far: 0, drawn: 0, tris: null };

  function alloc(want) {
    const old = bodies ? { b: bodies, f: flames, p: tP, s: tS, a: tA } : null;
    size = want;
    const geo = kit.body.clone();
    tP = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3);
    tS = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3);
    tA = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3);
    for (const a of [tP, tS, tA]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("lodTintP", tP);
    geo.setAttribute("lodTintS", tS);
    geo.setAttribute("lodTintA", tA);
    bodies = new THREE.InstancedMesh(geo, kit.bodyMat, size);
    flames = new THREE.InstancedMesh(kit.flame, kit.flameMat, size);
    for (const im of [bodies, flames]) {
      im.name = im === bodies ? "lod-crowd" : "lod-crowd-flames";
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; // each stand-in is culled on its own in put(); only those in view are packed
      im.castShadow = im.receiveShadow = false;
      im.count = 0;
      im.matrixAutoUpdate = false;
      scene.add(im);
    }
    warm = 3; // drawn (empty) for a few frames so the shaders compile now, not when the first player walks away
    if (!old) return;
    // grown mid-frame: what was packed so far comes along
    bodies.instanceMatrix.array.set(old.b.instanceMatrix.array);
    flames.instanceMatrix.array.set(old.f.instanceMatrix.array);
    tP.array.set(old.p.array);
    tS.array.set(old.s.array);
    tA.array.set(old.a.array);
    scene.remove(old.b, old.f);
    old.b.geometry.dispose();
    old.b.dispose();
    old.f.dispose();
  }

  const ready = (async () => {
    const man = getManifest();
    const gltf = given ?? (man.avatar?.file ? await loadGLB(fileUrl(man.avatar.file)) : null);
    if (!gltf) return false; // no Sendling (Sendy's stand-in body): every player stays at full detail
    const b = bakeSendling(gltf, man.avatar?.height ?? 1.8);
    kit = { ...b, bodyMat: bodyMaterial(), flameMat: new THREE.MeshBasicMaterial({ vertexColors: true, name: "Neon_LodFlame" }) };
    for (const [slot, hex] of Object.entries(man.avatar?.tintDefaults ?? {})) {
      const key = { Tint_Primary: "primary", Tint_Secondary: "secondary", Tint_Accent: "accent" }[slot];
      if (key) kit.tints[key] = hex;
    }
    stats.tris = b.tris;
    alloc(cap);
    return true;
  })().catch((err) => {
    console.warn("meta: the far players' stand-in could not be baked (everyone stays at full detail)", err);
    return false;
  });

  return {
    ready,
    get on() {
      return Boolean(kit);
    },
    /** The model's own tints (what a player without colours wears). */
    get tints() {
      return kit?.tints ?? null;
    },
    stats,
    /** The two instanced meshes (bodies, flames), for tests and the console. */
    get meshes() {
      return bodies ? { bodies, flames } : null;
    },
    /** Starts a frame: the camera's frustum for the per-stand-in culling. */
    begin(camera) {
      camera = seeing(camera);
      n = 0;
      stats.far = 0;
      if (!kit) return;
      camera.updateMatrixWorld(); // where it looks this frame (the renderer's own update comes later)
      pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
    },
    /**
     * One far player: its root (position and yaw), its tints as linear THREE.Colors { p, s, a }, and its pose
     * (farPose's state). Skipped when out of view.
     */
    put(root, tint, pose) {
      if (!kit) return;
      stats.far++;
      sphere.center.copy(root.position);
      sphere.center.y += 0.9;
      sphere.radius = 1.6;
      if (!frustum.intersectsSphere(sphere)) return;
      if (n >= size) alloc(size * 2);
      q.setFromAxisAngle(up, root.rotation.y);
      mRoot.compose(root.position, q, one);
      // the body: bob, lean and roll (a swimmer turns about his middle, 0.85 m up), as avatar.js's body group
      const c = 0.85 * pose.swimK, cr = Math.cos(pose.roll);
      p.set(pose.swimK > 0.001 ? c * Math.sin(pose.roll) : 0, pose.bob + (pose.swimK > 0.001 ? c - c * cr * Math.cos(pose.lean) : 0), pose.swimK > 0.001 ? -c * cr * Math.sin(pose.lean) : 0);
      e.set(pose.lean, 0, pose.roll);
      mBody.compose(p, q.setFromEuler(e), one).premultiply(mRoot);
      bodies.setMatrixAt(n, mBody);
      const k = pose.thrust;
      mS.makeScale(0.8 + k * 0.2, k, 0.8 + k * 0.2);
      mFlame.multiplyMatrices(mBody, kit.flameAt).multiply(mS);
      flames.setMatrixAt(n, mFlame);
      tP.setXYZ(n, tint.p.r, tint.p.g, tint.p.b);
      tS.setXYZ(n, tint.s.r, tint.s.g, tint.s.b);
      tA.setXYZ(n, tint.a.r, tint.a.g, tint.a.b);
      n++;
    },
    /** Ends the frame: only the stand-ins put this frame are drawn. */
    end() {
      if (!kit) return;
      stats.drawn = n;
      bodies.count = flames.count = n;
      if (warm > 0) warm--;
      bodies.visible = flames.visible = n > 0 || warm > 0;
      if (!n) return;
      for (const im of [bodies, flames]) {
        im.instanceMatrix.clearUpdateRanges();
        im.instanceMatrix.addUpdateRange(0, n * 16);
        im.instanceMatrix.needsUpdate = true;
      }
      for (const a of [tP, tS, tA]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 3);
        a.needsUpdate = true;
      }
    },
    /** Tints as linear colours for put(): { primary, secondary, accent } (any CSS colours), the model's own where missing. */
    tint(colors, out = { p: new THREE.Color(), s: new THREE.Color(), a: new THREE.Color() }) {
      const d = kit?.tints ?? {};
      out.p.set(colors?.primary ?? d.primary ?? "#9ee81f");
      out.s.set(colors?.secondary ?? d.secondary ?? "#c6ff5e");
      out.a.set(colors?.accent ?? d.accent ?? "#14170f");
      return out;
    },
    dispose() {
      if (!bodies) return;
      scene.remove(bodies, flames);
      bodies.geometry.dispose();
      kit.bodyMat.dispose();
      kit.flameMat.dispose();
      kit.flame.dispose();
    },
  };
}
