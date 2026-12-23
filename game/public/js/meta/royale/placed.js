// A layout raised (arenas/kit.js: boxes, posts and marks; royale/pois.js's places and Send Royale Arenas' maps are both
// written in it): its walls and floors as made, worn things (solids.js) in the photo surfaces (arena-tex.js), whatever a
// wall, a stair or a car wears (trim.js), and what a dresser (poi-dress.js, arena-dress.js) drew for it, a mesh a finish.
//
//   const S = surfaces({ low })                                 its materials, one each
//   const movers = yield* raise({ def, D, S, g, phone })        built into g a step at a time (each yield: a frame may pass)
//   turnAll(movers, t)                                          every frame: what turns on it
import * as THREE from "three";
import { fairDice, NOISE } from "../../engine/land.js";
import { canvasTex } from "../../racing/build.js";
import { loadGLB } from "../assets.js";
import { crystalMaterial } from "../palace.js";
import { MATS } from "./arenas/kit.js";
import { matOf } from "./arena-tex.js";
import { LAVA } from "./poi-dress.js";
import { finish, kindOf, postParts, solidParts, weathered } from "./solids.js";
import { bag, trimOf } from "./trim.js";

/** Many geometries in one: positions, normals, uvs, aFace and colors (white where there are none), corners shared as they were. */
export function fuse(list) {
  let nv = 0, ni = 0;
  for (const g of list) (nv += g.attributes.position.count), (ni += g.index ? g.index.count : g.attributes.position.count);
  const out = new THREE.BufferGeometry(), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), at = { position: 3, normal: 3, uv: 2, aFace: 3, color: 3 }, A = {};
  for (const k of Object.keys(at)) A[k] = new Float32Array(nv * at[k]);
  let v = 0, i = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    for (const k of Object.keys(at)) { const s = g.attributes[k]; if (s) A[k].set(s.array.length === n * at[k] ? s.array : s.array.subarray(0, n * at[k]), v * at[k]); else if (k === "color") A[k].fill(1, v * 3, (v + n) * 3); }
    if (g.index) { const q = g.index.array; for (let k = 0; k < q.length; k++) I[i + k] = q[k] + v; i += q.length; }
    else { for (let k = 0; k < n; k++) I[i + k] = k + v; i += n; }
    v += n;
  }
  for (const k of Object.keys(at)) out.setAttribute(k, new THREE.BufferAttribute(A[k], at[k]));
  out.setIndex(new THREE.BufferAttribute(I, 1)), out.computeBoundingSphere();
  return out;
}
/** Leaves in sprays, or a net with rags in it: what isn't there is cut out of it. */
function cutout(kind) {
  const map = kind === "leaf"
    ? canvasTex(256, 256, (g, w) => { g.clearRect(0, 0, w, w); for (let i = 0; i < 64; i++) { const a = i * 2.4, d = Math.sqrt(i / 64) * w * 0.4, x = w / 2 + Math.cos(a) * d, y = w / 2 + Math.sin(a) * d, l = 205 + ((i * 53) % 50); g.save(), g.translate(x, y), g.rotate(a + ((i * 7) % 5) * 0.3), (g.fillStyle = `rgb(${l - 14},${l},${l - 26})`), g.beginPath(), g.moveTo(-w * 0.075, 0), g.quadraticCurveTo(0, -w * 0.05, w * 0.085, 0), g.quadraticCurveTo(0, w * 0.05, -w * 0.075, 0), g.fill(), (g.strokeStyle = "rgba(60,80,30,.35)"), (g.lineWidth = 1.2), g.beginPath(), g.moveTo(-w * 0.07, 0), g.lineTo(w * 0.08, 0), g.stroke(), g.restore(); } }, { repeat: false })
    : canvasTex(512, 512, (g, w) => { g.clearRect(0, 0, w, w), (g.strokeStyle = "#fff"), (g.lineWidth = 3.5); for (let i = -16; i < 32; i++) { g.beginPath(), g.moveTo(i * 32, 0), g.lineTo(i * 32 + w, w), g.stroke(), g.beginPath(), g.moveTo(i * 32, w), g.lineTo(i * 32 + w, 0), g.stroke(); } for (let i = 0; i < 150; i++) { const x = (i * 197) % w, y = (i * 331) % w, l = 150 + ((i * 47) % 100); (g.fillStyle = `rgb(${l},${l},${l - 20})`), g.beginPath(), g.ellipse(x, y, 13 + (i % 9), 6 + (i % 5), i, 0, 7), g.fill(); } }, { repeat: false });
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.88, name: `poi-${kind}` });
  if (kind === "leaf") m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal); // (a crown is lit as one round thing, whichever way a spray faces)"); };
  return m;
}
/** Lava: a black crust adrift on what glows under it. */
function lavaMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: "#120c0a", roughness: 0.9, name: "poi-lava" });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LAVA);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAt; uniform float uT;\n${fairDice(NOISE)}`).replace("#include <emissivemap_fragment>", `
      vec3 q = vAt * vec3(0.9, 0.5, 0.9) + vec3(0.0, uT * 0.16, 0.0); q += 1.3 * vec3(n31(q * 0.7 + uT * 0.05), 0.0, n31(q * 0.7 + 9.0 - uT * 0.04));
      float a = abs(2.0 * n31(q) - 1.0), b = abs(2.0 * n31(q * 2.3 + 5.0) - 1.0), hot = smoothstep(0.34, 0.0, a) + 0.5 * smoothstep(0.24, 0.0, b), pool = smoothstep(0.45, 0.8, n31(q * 0.45 + 20.0 + uT * 0.03));
      hot = clamp(hot + pool, 0.0, 1.0); totalEmissiveRadiance += mix(vec3(0.5, 0.035, 0.0), mix(vec3(1.9, 0.26, 0.02), vec3(2.6, 0.95, 0.14), smoothstep(0.6, 1.0, hot)), smoothstep(0.05, 0.6, hot)) * (0.06 + hot);`);
  };
  return m;
}

/** The materials, made as they're asked for: matFor(i) a kit material (worn), finFor(k) a drawn finish ("mat:brick": a kit one, on a shape of its own). */
/** wear: how much rain and dirt has got at them (1: out of doors; less in a place that is cleaned). A fin ending in "~" casts no shadow (what hangs from a ceiling). */
export function surfaces({ low = false, wear = 1 } = {}) {
  const mats = new Map(), fins = new Map();
  const crystal = () => Object.assign(crystalMaterial(), { transparent: true, opacity: 0.8, name: "poi-crystal" });
  const finFor = (k) => k.endsWith("~") ? finFor(k.slice(0, -1)) : k.includes("@") ? fins.get(k) ?? fins.set(k, toned(k)).get(k) : k.startsWith("mat:") ? matFor(MATS.indexOf(k.slice(4))) : fins.get(k) ?? fins.set(k, k === "lava" ? lavaMaterial() : k === "crystal" ? crystal() : k === "sheet" || k === "foil" ? Object.assign(finish(k === "foil" ? "gold" : "painted", { low, wear }), { side: THREE.DoubleSide, name: `poi-${k}` }) : k === "leaf" || k === "net" ? cutout(k) : finish(k, { low, wear })).get(k);
  /** "mat:terracotta@#9aa4ae": a kit material in a tone of its own (an older roof, a copper gone green). */
  const toned = (k) => { const [name, c] = k.slice(4).split("@"), m = weathered(matOf(name, c), kindOf(name), { low, wear }); if (!m.map) (m.metalness *= 0.35), (m.roughness = 0.6); return m; };
  const matFor = (i) => { const name = MATS[i]; return mats.get(name) ?? mats.set(name, name === "crystal" ? finFor("crystal") : name === "glass" ? matOf(name) : weathered(matOf(name), kindOf(name), { low, wear })).get(name); };
  return { matFor, finFor, dispose: () => { for (const m of [...mats.values(), ...fins.values()]) m.dispose(); } };
}
/** add(geometry, material, { cast, receive }) → a still mesh in g. */
export const adderTo = (g, { phone = false } = {}) => (geom, mat, { cast = true, receive = true } = {}) => {
  const m = new THREE.Mesh(geom, mat), basic = mat.isMeshBasicMaterial;
  m.castShadow = cast && !phone && !mat.transparent && !basic;
  m.receiveShadow = receive && !mat.transparent && !basic;
  if (mat.transparent) m.renderOrder = 2;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  g.add(m);
  return m;
};
const E3 = new THREE.Euler();
/** lid: boxes from this height up cast no shadow (a ceiling: the light in there is its own). shaped, finOf: a layout's marks.shapes drawn. */
export function* raise({ def, D, S, g, phone = false, lid = 1e9, shaped = () => null, finOf = () => "solid", alive = () => true }) {
  const add = adderTo(g, { phone });
  const T = trimOf(def, { phone, hidden: D.hidden.box });
  yield;
  const off = (b, i) => T.skip(b, i) || D.hidden.box(b), solid = solidParts(def.boxes, { skip: (b, i) => off(b, i) || b[4] >= lid });
  yield;
  for (const [m, list] of postParts(def.posts, { phone, skip: D.hidden.post })) solid.set(m, solid.has(m) ? fuse([solid.get(m), ...list]) : fuse(list));
  for (const [m, x] of solid) add(x, S.matFor(m));
  if (lid < 1e9) for (const [m, x] of solidParts(def.boxes, { skip: (b, i) => off(b, i) || b[4] < lid })) add(x, S.matFor(m), { cast: false });
  yield;
  const turning = [], bins = new Map(), bin = (fin, x) => (bins.get(fin) ?? bins.set(fin, []).get(fin)).push(x);
  for (const [fin, x] of [...T.parts, ...D.parts]) bin(fin, x);
  for (const s of def.marks.shapes ?? []) {
    if (D.hidden.shape(s)) continue;
    const geom = shaped(s), fin = { solid: "gloss", coin: "gold" }[finOf(s)] ?? finOf(s);
    if (!geom) continue;
    geom.attributes.aFace ?? geom.setAttribute("aFace", new THREE.BufferAttribute(new Float32Array(geom.attributes.position.count * 3).fill(9), 3));
    { const F = geom.attributes.aFace.array; for (let i = 0; i < F.length; i += 3) F[i] = 0; }
    if (s.spin) turning.push([s, fin, geom]); else bin(fin, geom.translate(s.x, s.y, s.z));
  }
  for (const [fin, list] of bins) { add(fuse(list), S.finFor(fin), { cast: !fin.endsWith("~") }); yield; }
  if (T.bags.length) {
    const b = new THREE.InstancedMesh(bag(), S.finFor("cloth"), T.bags.length);
    T.bags.forEach((m, i) => b.setMatrixAt(i, m)), (b.castShadow = !phone), (b.receiveShadow = true), (b.matrixAutoUpdate = false), b.computeBoundingSphere(), g.add(b);
  }
  const movers = [], pivotOf = (at, parts) => { const pivot = new THREE.Group(), by = new Map(); pivot.position.set(...at); for (const [fin, x] of parts) (by.get(fin) ?? by.set(fin, []).get(fin)).push(x); for (const [fin, l] of by) { const m = new THREE.Mesh(fuse(l), S.finFor(fin)); (m.castShadow = !phone && !m.material.transparent && !m.material.isMeshBasicMaterial), (m.receiveShadow = !m.material.isMeshBasicMaterial); pivot.add(m); } g.add(pivot); return pivot; };
  for (const [s, fin, geom] of turning) movers.push({ pivot: pivotOf([s.x, s.y, s.z], [[fin, geom]]), axis: s.axis ?? "y", w: s.spin });
  for (const M of D.movers) movers.push({ pivot: pivotOf(M.orbit?.at ?? M.at, M.parts), axis: M.axis, w: M.speed, orbit: M.orbit });
  yield;
  for (const N of D.signs) {
    const [w, h] = N.size, k = N.px / Math.max(w, h), tex = canvasTex(Math.round(w * k), Math.round(h * k), N.draw, { repeat: false }), o = { map: tex, transparent: true, alphaTest: 0.02, side: N.both ? THREE.DoubleSide : THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const m = N.glow ? new THREE.MeshBasicMaterial({ ...o, toneMapped: false, color: new THREE.Color().setScalar(N.glow) }) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.6 });
    const x = add(new THREE.PlaneGeometry(w, h).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(E3.set(...N.rot))).translate(...N.at), m, { cast: false });
    x.receiveShadow = !N.glow, x.userData.own = true;
  }
  for (const L of D.late) loadGLB(`/models/${L.file}`).then((gltf) => { // a model, fused to one mesh in its own colors
    if (!gltf || !alive()) return;
    const src = gltf.scene.clone(true), list = [], box = new THREE.Box3();
    src.rotation.y += L.fit.turn ?? 0, src.updateMatrixWorld(true);
    src.traverse((o) => { if (!o.isMesh) return; const q = o.geometry.clone().applyMatrix4(o.matrixWorld), c = o.material.color ?? new THREE.Color("#fff"), a = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) c.toArray(a, i); for (const n of Object.keys(q.attributes)) if (!["position", "normal"].includes(n)) q.deleteAttribute(n); q.setAttribute("color", new THREE.BufferAttribute(a, 3)); if (/flame/i.test(o.name)) return; list.push(q); });
    const f = fuse(list), F = f.attributes.aFace.array, { y0, y1, x, z, half } = L.fit;
    f.computeBoundingBox(), box.copy(f.boundingBox);
    const s = Math.min((y1 - y0) / (box.max.y - box.min.y), half ? (half * 2) / Math.max(box.max.x - box.min.x, 0.01) : 1e9);
    f.applyMatrix4(new THREE.Matrix4().makeScale(s, s, s)).translate(x - ((box.min.x + box.max.x) / 2) * s, y0 - box.min.y * s, z - ((box.min.z + box.max.z) / 2) * s);
    for (let i = 0; i < F.length; i += 3) (F[i + 1] = 9), (F[i + 2] = 9);
    add(f, S.finFor("gloss"));
  });
  return movers;
}
/** What turns, turned. */
export function turnAll(movers, t) {
  LAVA.uT.value = t;
  for (const M of movers) {
    if (M.orbit) { const { at, R, a, speed } = M.orbit, k = a + t * speed; M.pivot.position.set(at[0] + Math.cos(k) * R, at[1] + Math.sin(k) * R, at[2]), (M.pivot.rotation.z = 0.05 * Math.sin(t * 0.9 + a * 5)); }
    else M.pivot.rotation[M.axis] = t * M.w;
  }
}
