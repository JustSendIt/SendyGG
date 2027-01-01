// The Sendling athlete's parts (draw.js puts them together, motion.js moves them): the model's own body, face and mittens
// at full detail, and what a sport adds, each built once: limbs that bend (one tube the vertex shader lays along a
// curve), a sports shoe, studs, a skate's blade, a cap's brim, a face cage, and the gear (bat, racket, stick, putter),
// every one of them smooth: turned, swept or lofted, never boxes. Lengths in metres on a 1.8 m Sendling.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { boundsOf } from "../assets.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** What a vertex's colour is: 0 its own, 1–3 the Sendling's tints, 4 its own and matt, 5 an eye (its pupil, lid and glint are the shader's, so they stay on the ball of it). */
const SLOT = { Tint_Primary: 1, Tint_Secondary: 2, Tint_Accent: 3, Sendy_Body: 1, Sendy_Hand: 2, Sendy_Fin: 2, Sendling_MouthInner: 4, Tongue: 4, Eye_White: 5 };

/**
 * From the loaded Sendling glTF, as avatar.js fits it (`height` tall, feet at the origin): { body (position, normal,
 * color, aSlot), shell (the round body alone: kits are cut from it), mitts: [left +x, right −x] (about the hand) , tints }.
 */
export function athleteParts(gltf, height = 1.8) {
  const model = gltf.scene.clone(true);
  model.position.set(0, 0, 0);
  model.quaternion.identity();
  model.scale.set(1, 1, 1);
  const box = boundsOf(model, /Flame/), k = height / (box.max.y - box.min.y || 1);
  model.scale.setScalar(k);
  model.position.y = -box.min.y * k;
  model.updateMatrixWorld(true);
  const body = [], shell = [], mitt = [[], []], tints = {}, m4 = new THREE.Matrix4(), c = new THREE.Color();
  const under = (o, re) => {
    for (let p = o; p; p = p.parent) if (re.test(p.name)) return p;
    return null;
  };
  model.traverse((o) => {
    if (!o.isMesh || under(o, /Flame|_Leg_|Pupil|Shine/)) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material, slot = SLOT[mat?.name] ?? 0;
    if (slot >= 1 && slot <= 3) tints[["primary", "secondary", "accent"][slot - 1]] ??= "#" + mat.color.getHexString();
    const limb = under(o, /_Shoulder_/), hand = limb && /Hand/.test(o.name);
    if (limb && !hand) return; // (the arm: a limb of our own)
    if (slot === 2 && !hand) return; // (the fin goes under the shirt)
    if (slot === 5) return void body.push(eyeball(o));
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", o.geometry.attributes.position.clone());
    g.setAttribute("normal", o.geometry.attributes.normal.clone());
    if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    m4.copy(o.matrixWorld);
    if (hand) m4.premultiply(new THREE.Matrix4().makeTranslation(...new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).negate().toArray()));
    g.applyMatrix4(m4);
    // (the belt goes under the shirt)
    if (slot === 3 && !hand) g = keep(g, (x, y) => y > 1.12);
    if (!g.attributes.position.count) return;
    if (slot === 1 && !hand) shell.push(g.clone());
    slot >= 1 && slot <= 3 ? c.setRGB(1, 1, 1) : c.copy(mat.color);
    g.computeBoundingBox();
    if (/Dark/.test(mat.name) || (!slot && g.boundingBox.max.y < 0.5)) c.set("#10160f"); // (the brows; the jet's nozzle, among the shorts)
    (hand ? mitt[o.matrixWorld.elements[12] > 0 ? 0 : 1] : body).push(tag(g, c, slot));
  });
  return { body: mergeGeometries(body), shell: mergeGeometries(shell), dome: dome(shell), mitts: mitt.map((l) => mergeGeometries(l)), tints };
}
/** The round top of a cap or a helmet: on from the shell's open crown, the way it was going, to a point over the middle. */
function dome(shell) {
  let y0 = -1, r0 = 0, y1 = -1, r1 = 0;
  const each = (f) => shell.forEach((g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) f(p.getY(i), Math.hypot(p.getX(i), p.getZ(i))); });
  each((y, r) => y > y0 && ((y0 = y), (r0 = r)));
  each((y, r) => y < y0 - 0.015 && y > y1 && ((y1 = y), (r1 = r)));
  const lean = Math.max(0.4, (r1 - r0) / (y0 - y1)), h = (0.5 * r0) / lean, pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, u = 1 - t; pts.push(new THREE.Vector2(u * u * r0 + 2 * u * t * r0 * 0.5, y0 + (1 - u * u) * h)); }
  const g = new THREE.LatheGeometry(pts, 40);
  g.deleteAttribute("uv");
  const n = g.attributes.normal;
  if (n.getY(n.count >> 1) < 0) for (let i = 0; i < n.array.length; i++) n.array[i] *= -1;
  return g;
}
/** An eye: the model's own ball of it, rounder; aEye is each point's way out from its middle. */
function eyeball(o) {
  o.geometry.computeBoundingSphere();
  const g = new THREE.SphereGeometry(o.geometry.boundingSphere.radius, 30, 20), way = g.attributes.normal.clone();
  g.applyMatrix4(o.matrixWorld);
  tag(g, new THREE.Color(1, 1, 1), 5);
  g.setAttribute("aEye", way);
  return g;
}
/** A geometry with one colour and slot for all its vertices (indexed or not: the merge wants them alike). */
function tag(g, color, slot) {
  const n = g.attributes.position.count, col = new Float32Array(n * 3), sl = new Float32Array(n).fill(slot);
  for (let i = 0; i < n; i++) color.toArray(col, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSlot", new THREE.BufferAttribute(sl, 1));
  g.setAttribute("aEye", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  for (const a of Object.keys(g.attributes)) if (!["position", "normal", "color", "aSlot", "aEye"].includes(a)) g.deleteAttribute(a);
  if (!g.index) g.setIndex([...Array(n).keys()]);
  return g;
}
/** The triangles whose middle passes `want(x, y, z)`. */
function keep(g, want) {
  const p = g.attributes.position, ix = g.index ? g.index.array : [...Array(p.count).keys()], out = [];
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]], at = (f) => (p[f](a) + p[f](b) + p[f](c)) / 3;
    if (want(at("getX"), at("getY"), at("getZ"))) out.push(a, b, c);
  }
  g.setIndex(out);
  return g;
}

/**
 * A limb: three sleeves of one tube, each with its own radius and colour (what's worn at the top, skin, what's worn at
 * the end), and the hems between. The vertex shader lays it along a curve (draw.js LIMB). position = (cos, along 0…1,
 * sin), aPart = (which sleeve, hem: 0 none, 1 the inside edge of the one above, 2 of the one below).
 */
export function limbGeometry(round = 18, along = [7, 10, 7]) {
  const pos = [], part = [], idx = [];
  const ring = (t, which, hem) => {
    const at = pos.length / 3;
    for (let i = 0; i <= round; i++) {
      const a = (i / round) * Math.PI * 2;
      pos.push(Math.cos(a), t, Math.sin(a));
      part.push(which, hem);
    }
    return at;
  };
  const join = (a, b) => {
    for (let i = 0; i < round; i++) idx.push(a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1);
  };
  along.forEach((n, which) => {
    let last = -1;
    for (let k = 0; k <= n; k++) {
      const r = ring(k / n, which, 0);
      if (last >= 0) join(last, r);
      last = r;
    }
  });
  join(ring(1, 0, 3), ring(1, 0, 1)); // the upper hem's edge, facing down the limb
  join(ring(0, 2, 2), ring(0, 2, 4)); // the lower one's, facing up it
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? 0 : v)), 3));
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(idx);
  return g;
}

/** Sweeps cross-sections (each a list of [x, y] at a z) into a smooth skin, its ends closed. */
function loft(sections) {
  const n = sections[0].pts.length, pos = [], idx = [];
  for (const s of sections) for (const [x, y] of s.pts) pos.push(x, y, s.z);
  for (let k = 0; k + 1 < sections.length; k++)
    for (let i = 0; i < n; i++) {
      const a = k * n + i, b = k * n + ((i + 1) % n), c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  for (const [k, flip] of [[0, false], [sections.length - 1, true]]) {
    const mid = pos.length / 3, s = sections[k];
    pos.push(0, s.pts.reduce((t, p) => t + p[1], 0) / n, s.z);
    for (let i = 0; i < n; i++) flip ? idx.push(mid, k * n + i, k * n + ((i + 1) % n)) : idx.push(mid, k * n + ((i + 1) % n), k * n + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const slotted = (g, slot) => {
  const n = g.attributes.position.count;
  if (!g.index) g.setIndex([...Array(n).keys()]);
  for (const a of Object.keys(g.attributes)) if (!["position", "normal"].includes(a)) g.deleteAttribute(a);
  g.setAttribute("aSlot", new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
  return g;
};
/** How wide a foot is at z (−0.15 the heel … 0.26 the toe). */
const girth = (z) => {
  const u = (z + 0.15) / 0.41;
  return 0.128 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, 0.08 + 0.86 * u)))), 0.42) * (0.86 + 0.2 * u);
};
/** A sports shoe (its sole on y = 0, toe to +z, the ankle over the origin): aSlot 1 the upper, 2 the sole, 3 laces and collar. */
export function shoeGeometry() {
  const sec = (z, y0, h, w, n = 20) => ({ z, pts: [...Array(n).keys()].map((i) => {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 0.72;
    return [w * Math.sign(c) * Math.pow(Math.abs(c), e), y0 + h * (0.5 + 0.5 * Math.sign(s) * Math.pow(Math.abs(s), e))];
  }) });
  const zs = [...Array(16).keys()].map((i) => -0.15 + 0.41 * (0.5 - 0.5 * Math.cos((i / 15) * Math.PI)));
  // the upper: high at the ankle, down the instep to a round toe
  const tall = (z) => { const u = (z + 0.15) / 0.41; return 0.028 + 0.125 * Math.pow(Math.sin(Math.PI * Math.min(0.995, 0.16 + 0.8 * Math.min(1, u))), 0.55) * (u < 0.42 ? 1 : 1 - 0.42 * ((u - 0.42) / 0.58) ** 1.3); };
  const upper = slotted(loft(zs.map((z) => sec(z, 0.024, Math.max(0.02, tall(z) - 0.02), girth(z) * 0.955))), 1);
  // the sole: a cup round it, a little wider, turned up at the toe
  const sole = slotted(loft(zs.map((z) => sec(z * 1.02, 0.004 + 0.012 * Math.max(0, (z - 0.14) / 0.12) ** 2, 0.04, girth(z) * 1.03))), 2);
  const collar = slotted(new THREE.TorusGeometry(0.083, 0.021, 8, 20).rotateX(Math.PI / 2 - 0.12).translate(0, 0.142, -0.022), 3);
  const laces = [0.075, 0.105, 0.135, 0.163].map((z, i) => slotted(new THREE.CapsuleGeometry(0.0065, 0.088 - i * 0.006, 2, 6).rotateZ(Math.PI / 2 + (i % 2 ? 0.16 : -0.16)).translate(0, tall(z) + 0.007, z), 3));
  return mergeGeometries([upper, sole, collar, ...laces]);
}
/** Six moulded studs under a boot. */
export function studsGeometry() {
  return mergeGeometries([[-0.055, -0.09], [0.055, -0.09], [-0.075, 0.08], [0.075, 0.08], [-0.05, 0.17], [0.05, 0.17]].map(([x, z]) => new THREE.CylinderGeometry(0.014, 0.009, 0.026, 10).translate(x, -0.006, z).toNonIndexed()));
}
/** A skate's holder and its blade, turned up at both ends (steel; it stands the boot LIFT higher). */
export const SKATE_LIFT = 0.075;
export function bladeGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.17, 0.03), s.quadraticCurveTo(-0.175, 0, -0.13, 0), s.lineTo(0.17, 0), s.quadraticCurveTo(0.25, 0.002, 0.262, 0.045), s.lineTo(0.235, 0.05), s.quadraticCurveTo(0.21, 0.026, 0.16, 0.026), s.lineTo(-0.13, 0.026), s.closePath();
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -0.004).rotateY(-Math.PI / 2);
  const post = (z) => new THREE.CylinderGeometry(0.017, 0.012, 0.055, 12).scale(0.8, 1, 2.4).translate(0, 0.05, z).toNonIndexed();
  return mergeGeometries([blade, post(-0.09), post(0.13)].map((g) => (g.deleteAttribute("uv"), g)));
}
/** A cap's peak: a curved tongue out over the brow. */
export function brimGeometry() {
  const nu = 24, nv = 8, pos = [], idx = [];
  for (const top of [1, 0])
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = (i / nu - 0.5) * 2.1, k = j / nv, edge = Math.pow(Math.cos((i / nu - 0.5) * Math.PI), 0.45), r = 0.36 + 0.25 * k * edge;
        pos.push(Math.sin(a) * r, 1.375 - 0.06 * k * edge - 0.05 * a * a * (0.4 + 0.6 * k) + (top ? 0.011 : -0.004), Math.cos(a) * r + 0.02);
      }
  const w = nu + 1, h = (nv + 1) * w;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * w + i;
    idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1, h + a, h + a + 1, h + a + w, h + a + 1, h + a + w + 1, h + a + w);
  }
  for (let i = 0; i < nu; i++) { const a = nv * w + i; idx.push(a, h + a, a + 1, a + 1, h + a, h + a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const wire = (pts, r = 0.011, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), 26, r, 8, closed).toNonIndexed();
/** A face cage's bars, round the front of a helmet (steel): three across, one down. */
export function cageGeometry() {
  const arc = (y, r, w, dz = 0) => wire([...Array(9).keys()].map((i) => { const a = (i / 8 - 0.5) * w; return V(Math.sin(a) * r, y + 0.03 * Math.cos(a), Math.cos(a) * r + dz); }));
  return mergeGeometries([arc(0.72, 0.62, 2.3), arc(0.58, 0.6, 2.2), arc(0.86, 0.62, 2.4), wire([V(-0.42, 0.88, 0.45), V(-0.36, 0.72, 0.5), V(-0.33, 0.58, 0.5)]), wire([V(0.42, 0.88, 0.45), V(0.36, 0.72, 0.5), V(0.33, 0.58, 0.5)]), wire([V(-0.6, 1.2, 0.05), V(-0.6, 1.0, 0.2), V(-0.5, 0.86, 0.38)], 0.014), wire([V(0.6, 1.2, 0.05), V(0.6, 1.0, 0.2), V(0.5, 0.86, 0.38)], 0.014)]);
}

// --- the gear: each along +y from its grip's end, its face to +z ------------------------------------------------------
const lathe = (pts, n = 24) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n).toNonIndexed();
const colored = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  g.deleteAttribute("uv");
  return g;
};
/** A fielder's glove, on the end of the forearm (+x), its pocket open to what's coming: padded fingers round a deep, dark pocket, a web, its laces. */
export function gloveGeometry() {
  const R = 40, pts = [[0, -0.05], [0.07, -0.052], [0.125, -0.028], [0.158, 0.012], [0.168, 0.05], [0.158, 0.082], [0.138, 0.092], [0.118, 0.08], [0.095, 0.045], [0.06, 0.018], [0, 0.008]];
  const g = new THREE.LatheGeometry(new THREE.CatmullRomCurve3(pts.map(([r, x]) => V(r, x, 0))).getPoints(34).map((q) => new THREE.Vector2(Math.max(0, q.x), q.y)), R), pos = g.attributes.position, c = new Float32Array(pos.count * 3);
  const hide = new THREE.Color("#a0642c"), dark = new THREE.Color("#4a2b12"), C = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = Math.hypot(x, z), a = Math.atan2(x, z);
    // (four fingers up, the thumb to one side, the web in the gap between them)
    const up = Math.max(0, Math.cos(a)), ridge = Math.abs(Math.sin(a * 3.2)), k = 1 + (r / 0.168) ** 3 * (0.2 * up + 0.07 * ridge - 0.05);
    pos.setXYZ(i, x * k, y * (1 - 0.12 * (1 - ridge) * (r / 0.168)), z * k);
    C.copy(hide).lerp(dark, y > -0.01 && r < 0.125 ? 0.85 * (1 - r / 0.16) + 0.25 : 0.28 * (1 - ridge)).toArray(c, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.deleteAttribute("uv");
  const lace = colored(new THREE.TorusGeometry(0.172, 0.0052, 6, 44).rotateX(Math.PI / 2).scale(1.05, 1, 1.12).translate(0, 0.05, 0.012).toNonIndexed(), "#ead9b0");
  const body = g.toNonIndexed();
  body.computeVertexNormals();
  // (turned on the forearm: its open side along +x, its fingers up)
  const out = mergeGeometries([body, lace]).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2);
  return out.translate(0.075, 0, 0);
}
export function gearGeometry(kind) {
  if (kind === "bat")
    return mergeGeometries([
      colored(lathe([[0, 0], [0.026, 0.002], [0.028, 0.014], [0.02, 0.026], [0.0155, 0.04], [0.0155, 0.27]]), "#141a12"),
      colored(lathe([[0.0145, 0.27], [0.0155, 0.34], [0.021, 0.45], [0.03, 0.58], [0.0345, 0.7], [0.035, 0.8], [0.0325, 0.835], [0.02, 0.85], [0, 0.848]]), "#d8a766"),
      colored(lathe([[0.0352, 0.665], [0.0357, 0.67], [0.0361, 0.7], [0.0357, 0.73], [0.0352, 0.735]]), "#0e7a34"),
    ]);
  if (kind === "putter")
    return mergeGeometries([
      colored(lathe([[0, 0], [0.014, 0.004], [0.015, 0.25], [0.011, 0.27]], 14), "#141a12"),
      colored(lathe([[0.0062, 0.27], [0.0058, 0.86]], 12), "#dfe5ec"),
      colored(new THREE.CapsuleGeometry(0.013, 0.09, 6, 14).rotateX(Math.PI / 2).scale(1, 1.1, 1).translate(0, 0.875, 0.03).toNonIndexed(), "#c9d2dc"),
    ]);
  if (kind === "stick") {
    // the shaft (a rounded rectangle), its taped butt, and a curved blade with its tape
    const sh = new THREE.Shape(), w = 0.0155, d = 0.011, r = 0.005;
    sh.moveTo(-w + r, -d), sh.lineTo(w - r, -d), sh.quadraticCurveTo(w, -d, w, -d + r), sh.lineTo(w, d - r), sh.quadraticCurveTo(w, d, w - r, d), sh.lineTo(-w + r, d), sh.quadraticCurveTo(-w, d, -w, d - r), sh.lineTo(-w, -d + r), sh.quadraticCurveTo(-w, -d, -w + r, -d);
    const bar = (y0, y1, k = 1) => new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 3 }).rotateX(-Math.PI / 2).scale(k, 1, k).translate(0, y0, 0);
    const blade = new THREE.BoxGeometry(0.011, 0.068, 0.3, 1, 3, 14).translate(0, 0, 0.14), p = blade.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = (p.getZ(i) + 0.01) / 0.3; p.setX(i, p.getX(i) - 0.045 * u * u), p.setY(i, p.getY(i) * (1 - 0.35 * u ** 6) + 0.012 * u); }
    blade.computeVertexNormals();
    return mergeGeometries([colored(bar(0, 0.16, 1.25), "#f4f6f0"), colored(bar(0.16, 1.36), "#1c2a1f"), colored(bar(0.55, 0.86, 1.03), "#9ee81f"), colored(blade.rotateX(0.5).translate(0, 1.36, 0).toNonIndexed(), "#141a12")]);
  }
  if (kind === "racket") {
    const oval = [...Array(40).keys()].map((i) => { const a = (i / 40) * Math.PI * 2; return V(Math.sin(a) * 0.128, 0.53 - Math.cos(a) * 0.168, 0); });
    const strings = [];
    for (let k = -7; k <= 7; k++) { const x = k * 0.0158, h = 0.162 * Math.sqrt(Math.max(0, 1 - (x / 0.124) ** 2)); strings.push(new THREE.CylinderGeometry(0.0011, 0.0011, h * 2, 4).translate(x, 0.53, 0.0009).toNonIndexed()); }
    for (let k = -9; k <= 9; k++) { const y = k * 0.0168, w = 0.122 * Math.sqrt(Math.max(0, 1 - (y / 0.164) ** 2)); strings.push(new THREE.CylinderGeometry(0.0011, 0.0011, w * 2, 4).rotateZ(Math.PI / 2).translate(0, 0.53 + y, -0.0009).toNonIndexed()); }
    return mergeGeometries([
      colored(lathe([[0, 0], [0.019, 0.002], [0.0195, 0.012], [0.0165, 0.03], [0.0165, 0.19], [0.0135, 0.2]], 8), "#f4f6f0"),
      colored(wire(oval, 0.0095, true), "#0e7a34"),
      colored(wire([V(0, 0.19, 0), V(-0.012, 0.25, 0), V(-0.052, 0.34, 0), V(-0.082, 0.405, 0)], 0.0085), "#9ee81f"),
      colored(wire([V(0, 0.19, 0), V(0.012, 0.25, 0), V(0.052, 0.34, 0), V(0.082, 0.405, 0)], 0.0085), "#9ee81f"),
      ...strings.map((g) => colored(g, "#f7faf4")),
    ]);
  }
  return null;
}
