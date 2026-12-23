// The game's people: real Sendlings (models/meta/sendling.glb, the model every player and the lands' named NPCs are) for
// everyone who used to be a simple figure (a ball head on a cylinder): the stadiums' and the Colosseum's crowds, the
// Sendlands' townsfolk, the patrons, traders and councillors in its rooms, the citadel's wardens. Many at once cost
// little: each is the real model in a pose from its own clips (standing, cheering, waving, mid-stride), merged and
// simplified (lod.js cluster) and drawn in its own three tints, all of a kind in ONE instanced draw. A crowd can bob on
// the GPU, and a person can lift its right arm (baked apart, turning at the shoulder) with something in its hand.
//
//   await warmFolk();                                   the Sendling loaded (folkSoup is ready after this)
//   const f = createFolk({ cap, pose, detail, bob, arm, item });  parent.add(f.group);
//   f.put(i, x, y, z, ry, s, raise);  f.colors(i, folkColors(hex, i));  f.count = n;  f.flush(bounds);  f.tick(t, k)
//   b.raw("toon", folkSoup(colors, { pose, detail }), matrix, WHITE)   one person merged into a Batch (realm/citadel/kit.js)
import * as THREE from "three";
import { boundsOf, fileUrl, getManifest, loadGLB, loadManifest } from "./assets.js";
import { cluster } from "./lod.js";
import { PAL, withRim } from "./mats.js";

export const FOLK_HEIGHT = 1.8;
/** How finely a person is kept: [cell as a share of a part's size, smallest cell, largest cell] (m). */
export const DETAIL = { full: [0.05, 0.008, 0.03], near: [0.15, 0.03, 0.11], crowd: [0.3, 0.03, 0.44], far: [0.5, 0.05, 0.73] };
/** The poses: [clip, time as a share of it] (null: where its hands are highest: a cheer's arms up, a wave's hand). */
export const POSES = { stand: ["Idle", 0], cheer: ["Cheer", null], wave: ["Wave", null], walkA: ["Walk", 0.25], walkB: ["Walk", 0.75] };
const SLOT = { Tint_Primary: 1, Tint_Secondary: 2, Tint_Accent: 3, Sendy_Body: 1, Sendy_Hand: 2, Sendy_Fin: 2, Sendling_MouthInner: 4 };
const SKIP = /Shine|Flame/; // the eyes' glints (a pixel at a crowd's distance) and the jet flame (people standing about)
const SHOULDER = "Sendling_Shoulder_R", HAND = "Attach_Hand_R";
const ACCENTS = ["#ff2bd6", "#2fd8ff", "#ffd23a", "#9eff3d", "#ff7a3a", "#ffffff"];
const WHITE = new THREE.Color(1, 1, 1);

let gltf = null, loading = null;
const bakes = new Map(), soups = new Map();

/** Loads the Sendling once (the players' own: usually in already). Resolves true when people can be made. */
export function warmFolk() {
  return (loading ??= (async () => {
    await loadManifest();
    const file = getManifest().avatar?.file;
    if (!file) return false;
    gltf = await loadGLB(fileUrl(file));
    return Boolean(gltf?.scene);
  })().catch((e) => {
    console.warn("the people couldn't be made (the Sendling didn't load)", e);
    return false;
  }));
}
/** Tests: the Sendling given (a parsed glTF), no loading. */
export function useFolkModel(g) {
  gltf = g;
  loading = Promise.resolve(Boolean(g));
  bakes.clear();
  soups.clear();
}

/** A person in a colour (a coat, a team's shirt, a robe): { primary, secondary, accent }, `i` picking the accent. */
/** A fan in the stands: as folkColors, the boots green, white or black (no pink at the sports: the owner, 2026-12-11). */
const FAN_BOOTS = ["#1f9447", "#f6f9f2", "#141a12", "#c6f000"];
export const fanColors = (hex, i = 0) => ({ ...folkColors(hex, i), accent: FAN_BOOTS[Math.abs(i | 0) % FAN_BOOTS.length] });
export function folkColors(hex, i = 0) {
  const p = new THREE.Color(hex);
  return { primary: `#${p.getHexString()}`, secondary: `#${p.clone().lerp(WHITE, 0.55).getHexString()}`, accent: ACCENTS[Math.abs(i | 0) % ACCENTS.length] };
}

/** The time in `clip` where the hands are highest (a cheer's arms up). */
function peakOf(model, mixer, clip) {
  let best = 0, hi = -Infinity;
  const L = model.getObjectByName("Attach_Hand_L"), R = model.getObjectByName(HAND), v = new THREE.Vector3();
  for (let k = 0; k <= 32; k++) {
    const t = (k / 32) * clip.duration;
    mixer.setTime(t);
    model.updateMatrixWorld(true);
    const y = (R ? R.getWorldPosition(v).y : 0) + (L ? L.getWorldPosition(v).y : 0);
    if (y > hi) (hi = y), (best = t);
  }
  return best;
}

/**
 * The real Sendling, `FOLK_HEIGHT` tall with its feet at the origin and facing +z, in `pose`, simplified to `detail`:
 * { body, arm (the right arm and hand, round the shoulder, when `arm`), shoulder: Vector3, hand: Vector3 (from the
 * shoulder) }, each part { pos, nor, col, slot, index } (plain arrays). Null until warmFolk is done.
 */
export function folkBakeSync(pose = "stand", detail = "crowd", arm = false) {
  if (!gltf) return null;
  const key = `${pose}|${detail}|${arm}`;
  if (bakes.has(key)) return bakes.get(key);
  const model = gltf.scene.clone(true); // the nodes only: the geometry and materials are shared, and only read
  model.position.set(0, 0, 0);
  model.quaternion.identity();
  model.scale.set(1, 1, 1);
  const box = boundsOf(model, /Flame/);
  const k = FOLK_HEIGHT / (box.max.y - box.min.y || 1);
  model.scale.setScalar(k);
  model.position.y = -box.min.y * k;
  const [clipName, share] = POSES[pose] ?? POSES.stand;
  const clip = gltf.animations?.find((a) => a.name === clipName);
  if (clip) {
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).play();
    mixer.setTime(share == null ? peakOf(model, mixer, clip) : share * clip.duration);
  }
  model.updateMatrixWorld(true);
  const sh = arm ? model.getObjectByName(SHOULDER) : null;
  const shoulder = sh ? sh.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0.42, 0.88, 0);
  const handNode = model.getObjectByName(HAND);
  const hand = handNode ? handNode.getWorldPosition(new THREE.Vector3()).sub(shoulder) : new THREE.Vector3(0.1, -0.5, 0);
  const [cellK, minCell, maxCell] = DETAIL[detail] ?? DETAIL.crowd;
  const part = () => ({ pos: [], nor: [], col: [], slot: [], index: [] });
  const out = { body: part(), arm: sh ? part() : null, shoulder, hand };
  const m4 = new THREE.Matrix4(), toShoulder = new THREE.Matrix4().makeTranslation(-shoulder.x, -shoulder.y, -shoulder.z), v = new THREE.Vector3(), c = new THREE.Color();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (SKIP.test(mat?.name ?? "") || SKIP.test(o.name)) return;
    for (let p = o; p; p = p.parent) if (/Flame/.test(p.name)) return;
    let inArm = false;
    for (let p = o; p && sh; p = p.parent) if (p === sh) inArm = true;
    const dst = inArm ? out.arm : out.body;
    const slot = SLOT[mat?.name] ?? 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", o.geometry.attributes.position.clone());
    if (o.geometry.attributes.normal) g.setAttribute("normal", o.geometry.attributes.normal.clone());
    else g.computeVertexNormals();
    if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    m4.copy(o.matrixWorld);
    if (inArm) m4.premultiply(toShoulder);
    g.applyMatrix4(m4);
    g.computeBoundingBox();
    const size = g.boundingBox.getSize(v).length();
    const cl = cluster(g, Math.min(maxCell, Math.max(minCell, size * cellK)));
    if (slot >= 1 && slot <= 3) c.setRGB(1, 1, 1); // (the person's own tint multiplies it)
    else c.copy(mat.color);
    const base = dst.pos.length / 3;
    for (let i = 0; i < cl.pos.length; i += 3) {
      dst.pos.push(cl.pos[i], cl.pos[i + 1], cl.pos[i + 2]);
      dst.nor.push(cl.nor[i], cl.nor[i + 1], cl.nor[i + 2]);
      dst.col.push(c.r, c.g, c.b);
      dst.slot.push(slot);
    }
    for (const i of cl.index) dst.index.push(base + i);
    g.dispose();
  });
  bakes.set(key, out);
  return out;
}
export async function folkBake(pose, detail, arm) {
  return (await warmFolk()) ? folkBakeSync(pose, detail, arm) : null;
}

/**
 * One person as triangles with its colours in (no index): { pos, nrm, col } for realm/citadel/kit.js Batch.raw (in
 * white: its own colours stand). Null until warmFolk is done (the caller draws nothing, or its old shape).
 */
export function folkSoup(colors, { pose = "stand", detail = "near" } = {}) {
  const b = folkBakeSync(pose, detail, false);
  if (!b) return null;
  const key = `${pose}|${detail}|${colors?.primary}|${colors?.secondary}|${colors?.accent}`;
  if (soups.has(key)) return soups.get(key);
  const T = [WHITE, new THREE.Color(colors?.primary ?? "#9ee81f"), new THREE.Color(colors?.secondary ?? "#c6ff5e"), new THREE.Color(colors?.accent ?? "#14170f"), WHITE];
  const P = b.body, n = P.index.length, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let j = 0; j < n; j++) {
    const i = P.index[j], t = T[P.slot[i]] ?? WHITE;
    for (let a = 0; a < 3; a++) {
      pos[j * 3 + a] = P.pos[i * 3 + a];
      nrm[j * 3 + a] = P.nor[i * 3 + a];
    }
    col[j * 3] = P.col[i * 3] * t.r;
    col[j * 3 + 1] = P.col[i * 3 + 1] * t.g;
    col[j * 3 + 2] = P.col[i * 3 + 2] * t.b;
  }
  const s = { pos, nrm, col };
  if (soups.size > 64) soups.clear();
  soups.set(key, s);
  return s;
}

function geometryOf(p) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(p.col, 3));
  g.setAttribute("lodSlot", new THREE.Float32BufferAttribute(p.slot, 1));
  g.setIndex(p.index);
  return g;
}
/** A hand's item (a Batch geometry made round the old figures' arm, hanging down the -y axis with the hand at -0.43), turned to hang from the Sendling's arm. */
function withItem(armGeo, item, hand) {
  if (!item?.attributes?.position) return armGeo;
  const it = item.index ? item.toNonIndexed() : item.clone();
  it.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.43, 0)); // the hand at its origin
  it.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), hand.clone().normalize()));
  it.translate(hand.x, hand.y, hand.z);
  const a = armGeo.index ? armGeo.toNonIndexed() : armGeo;
  const parts = [a, it];
  const n = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), slot = new Float32Array(n);
  let o = 0;
  for (const g of parts) {
    const k = g.attributes.position.count;
    pos.set(g.attributes.position.array.slice(0, k * 3), o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array.slice(0, k * 3), o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array.slice(0, k * 3), o * 3);
    else col.fill(1, o * 3, (o + k) * 3);
    if (g.attributes.lodSlot) slot.set(g.attributes.lodSlot.array.slice(0, k), o);
    o += k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("lodSlot", new THREE.BufferAttribute(slot, 1));
  return g;
}

/** The people's material: vertex colours, the tint slots from each person's own colours, the toy rim, a GPU bob (uK m). */
function folkMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 });
  m.name = "FolkSendling";
  withRim(m, PAL.acid, 0.22, 3);
  const rim = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    rim(shader, renderer);
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uT;\nuniform float uK;\nattribute float lodSlot;\nattribute vec3 lodTintP;\nattribute vec3 lodTintS;\nattribute vec3 lodTintA;\nvarying float vLodRim;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat fph = float(gl_InstanceID) * 1.731;\ntransformed.y += max(0.0, sin(uT * (5.0 + mod(fph, 3.0)) + fph)) * uK;")
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vColor.rgb *= lodSlot < 0.5 ? vec3(1.0) : lodSlot < 1.5 ? lodTintP : lodSlot < 2.5 ? lodTintS : lodSlot < 3.5 ? lodTintA : vec3(1.0);
        vLodRim = lodSlot > 3.5 ? 0.0 : 1.0;`,
      );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLodRim;").replace("totalEmissiveRadiance += rimColor", "totalEmissiveRadiance += vLodRim * rimColor");
  };
  m.customProgramCacheKey = () => "toyRim2|folkSendling1";
  return m;
}

/**
 * Up to `cap` people of one pose in one instanced draw (two with `arm`: the right arms, which lift with put's `raise`,
 * radians forward and up, holding `item`). Until the Sendling is in (`ready`), puts are kept and nothing draws.
 * `bob`: how high they hop (m), each on its own beat; tick(t, k) moves it on (k: a new height).
 */
export function createFolk({ cap, pose = "stand", detail = "crowd", bob = 0, arm = false, item = null, name = "folk", shadow = false, moving = false } = {}) {
  const group = new THREE.Group();
  group.name = name;
  const U = { uT: { value: 0 }, uK: { value: bob } };
  const M = new Float32Array(cap * 16), AM = arm ? new Float32Array(cap * 16) : null;
  const TP = new Float32Array(cap * 3).fill(1), TS = new Float32Array(cap * 3).fill(1), TA = new Float32Array(cap * 3).fill(1);
  const I = new THREE.Matrix4();
  for (let i = 0; i < cap; i++) (I.toArray(M, i * 16), AM && I.toArray(AM, i * 16));
  let body = null, arms = null, kit = null, n = cap, gone = false;
  const mat = folkMaterial(U);
  const m4 = new THREE.Matrix4(), a4 = new THREE.Matrix4(), r4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), p = new THREE.Vector3(), s3 = new THREE.Vector3(), c = new THREE.Color();
  const mk = (geo, arr) => {
    const g = geo;
    for (const [nm, a] of [["lodTintP", TP], ["lodTintS", TS], ["lodTintA", TA]]) g.setAttribute(nm, new THREE.InstancedBufferAttribute(a, 3));
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.instanceMatrix = new THREE.InstancedBufferAttribute(arr, 16);
    if (moving) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = n;
    im.castShadow = shadow;
    im.receiveShadow = false;
    im.frustumCulled = !moving;
    im.name = name;
    group.add(im);
    return im;
  };
  const ready = folkBake(pose, detail, arm).then((b) => {
    if (!b || gone) return false;
    kit = b;
    body = mk(geometryOf(b.body), M);
    if (arm && b.arm) arms = mk(withItem(geometryOf(b.arm), item, b.hand), AM);
    flush(true);
    return true;
  });
  function flush(bounds = false) {
    for (const im of [body, arms]) {
      if (!im) continue;
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      for (const nm of ["lodTintP", "lodTintS", "lodTintA"]) im.geometry.attributes[nm].needsUpdate = true;
      if (bounds && im.frustumCulled) {
        im.computeBoundingSphere();
        if (im.boundingSphere) im.boundingSphere.radius += 1.5;
      }
    }
  }
  return {
    group,
    ready,
    get on() {
      return Boolean(body);
    },
    get meshes() {
      return [body, arms].filter(Boolean);
    },
    /** Person i: feet at (x, y, z), facing ry (+z at 0), size s (1: FOLK_HEIGHT), its right arm lifted `raise` rad. */
    put(i, x, y, z, ry = 0, s = 1, raise = 0, pitch = 0) {
      e.set(pitch, ry, 0);
      m4.compose(p.set(x, y, z), q.setFromEuler(e), s3.set(s, s, s));
      m4.toArray(M, i * 16);
      if (!AM) return;
      const sh = kit?.shoulder ?? p.set(0.42, 0.88, 0);
      a4.makeTranslation(sh.x, sh.y, sh.z).multiply(r4.makeRotationX(-Math.max(0, raise)));
      a4.premultiply(m4).toArray(AM, i * 16);
    },
    /** Person i's colours ({ primary, secondary, accent }: folkColors). */
    colors(i, col) {
      c.set(col?.primary ?? "#9ee81f").toArray(TP, i * 3);
      c.set(col?.secondary ?? "#c6ff5e").toArray(TS, i * 3);
      c.set(col?.accent ?? "#14170f").toArray(TA, i * 3);
    },
    get count() {
      return n;
    },
    set count(v) {
      n = Math.max(0, Math.min(cap, v | 0));
      for (const im of [body, arms]) if (im) im.count = n;
    },
    flush,
    tick(t, k = null) {
      U.uT.value = t;
      if (k != null) U.uK.value = k;
    },
    dispose() {
      gone = true;
      group.removeFromParent();
      for (const im of [body, arms]) if (im) (im.geometry.dispose(), im.dispose());
      mat.dispose();
    },
  };
}
