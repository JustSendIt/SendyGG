// The big trees a game's land wears where one kind makes the place (UNIVERSE.md §4 "One look for every core game"): a
// rainforest's giants on their root fins with lianas hanging, the trees under them that lean over a road, the broad-leaved
// plants at its edge; a coast's umbrella pines and cypresses. Every crown is boughs of painted sprigs, each lit as part of
// the bough it grows on, the sun coming through it from behind, the wind in it. Near ones are drawn whole, far ones light.
//   const B = createBigTrees(root, { tier, light });
//   B.plant("kapok" | "canopy" | "banana" | "umbrella" | "cypress" | "climber" | "windowbox", [{ x, y, z, s, ry }], { cell, near, far, shadow })
//   B.cull(eye)   (a few times a second)   B.update(t)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { NOISE } from "./land.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), C = (h) => new THREE.Color(h);
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- the sprigs: one picture per kind of leaf, drawn once --------------------------------------------------------------------
const pictures = new Map();
function sprig(kind) {
  if (pictures.has(kind)) return pictures.get(kind);
  const N = 512, cv = document.createElement("canvas"), g = cv.getContext("2d"), rnd = dice(kind === "broad" ? 11 : 29);
  cv.width = cv.height = N;
  // (the see-through part is green too, so no dark rim shows where the picture is drawn small)
  (g.fillStyle = "rgba(120,140,96,0.004)"), g.fillRect(0, 0, N, N);
  const shade = (k) => { const v = Math.round(120 + 118 * k), w = Math.round(v * (0.96 + rnd() * 0.08)); return `rgb(${Math.round(v * (0.8 + rnd() * 0.14))},${w},${Math.round(v * (0.6 + rnd() * 0.12))})`; };
  if (kind === "broad") {
    const leaf = (x, y, a, l, k) => {
      g.save(), g.translate(x, y), g.rotate(a);
      const w = l * 0.24;
      g.beginPath(), g.moveTo(0, 0), g.bezierCurveTo(l * 0.25, -w * 1.25, l * 0.75, -w, l, 0), g.bezierCurveTo(l * 0.75, w, l * 0.25, w * 1.25, 0, 0);
      const p = g.createLinearGradient(0, -w, 0, w);
      p.addColorStop(0, shade(k)), p.addColorStop(0.49, shade(k * 0.86)), p.addColorStop(0.52, shade(Math.min(1, k * 1.12))), p.addColorStop(1, shade(k * 0.78));
      (g.fillStyle = p), g.fill();
      (g.strokeStyle = shade(Math.min(1, k * 1.3))), (g.lineWidth = 1.4), g.beginPath(), g.moveTo(2, 0), g.lineTo(l * 0.94, 0), g.stroke();
      g.restore();
    };
    // from the back of the bough to its face: dark leaves first, the lit ones over them
    for (let q = 0; q < 150; q++) {
      const u = q / 150, a = rnd() * Math.PI * 2, r = N * 0.38 * Math.sqrt(rnd()), x = N / 2 + Math.cos(a) * r, y = N / 2 + Math.sin(a) * r;
      leaf(x, y, a + (rnd() - 0.5) * 1.5, 44 + rnd() * 34, 0.24 + 0.66 * u + rnd() * 0.1);
    }
  } else {
    for (let q = 0; q < 46; q++) {
      const u = q / 46, a = rnd() * Math.PI * 2, r = N * 0.3 * Math.sqrt(rnd()), x = N / 2 + Math.cos(a) * r, y = N / 2 + Math.sin(a) * r, k = 0.22 + 0.68 * u;
      for (let j = 0; j < 46; j++) {
        const b = a + (rnd() - 0.5) * 3.2, l = 46 + rnd() * 58;
        (g.strokeStyle = shade(k * (0.8 + rnd() * 0.35))), (g.lineWidth = 3 + rnd() * 3), (g.lineCap = "round");
        g.beginPath(), g.moveTo(x, y), g.quadraticCurveTo(x + Math.cos(b) * l * 0.55, y + Math.sin(b) * l * 0.55 - 4, x + Math.cos(b + 0.12) * l, y + Math.sin(b + 0.12) * l), g.stroke();
      }
    }
  }
  // (a white corner: bark is drawn with the leaves, in one go, its uv held there)
  (g.fillStyle = "#fff"), g.fillRect(0, 0, 20, 20);
  const t = new THREE.CanvasTexture(cv);
  (t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 4);
  pictures.set(kind, t);
  return t;
}

// --- the parts --------------------------------------------------------------------------------------------------------------
/** What's gathered for one drawn piece: position, normal, color, uv, sway (0 at the root … 1 at a crown's edge). */
const bag = () => ({ p: [], n: [], c: [], u: [], w: [], b: [], i: [] });
const put = (B, p, n, c, u, v, w, bark = 0) => (B.b.push(bark), B.p.push(p.x, p.y, p.z), B.n.push(n.x, n.y, n.z), B.c.push(c.r, c.g, c.b), B.u.push(u, v), B.w.push(w), B.p.length / 3 - 1);
function geometry(B) {
  const g = new THREE.BufferGeometry();
  for (const [k, a, n] of [["position", B.p, 3], ["normal", B.n, 3], ["color", B.c, 3], ["uv", B.u, 2], ["aSway", B.w, 1], ["aBark", B.b, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  g.setIndex(B.i);
  return g;
}
/** A limb along points, r(t) thick, `fins` (n, how deep, how high) flaring at its foot. */
function limb(B, pts, r, sides, steps, c0, c1, { fins = null, sway = 0 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts), F = curve.computeFrenetFrames(steps, false), c = new THREE.Color(), n = V(), p = V();
  let was = null;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, at = curve.getPointAt(t), R = r(t), now = [];
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      n.copy(F.normals[k]).multiplyScalar(Math.cos(a)).addScaledVector(F.binormals[k], Math.sin(a));
      let e = R;
      if (fins) { const h = Math.max(0, 1 - at.y / fins[2]); e += fins[1] * h ** 2.4 * Math.max(0, Math.cos(a * fins[0] + at.y * 0.3)) ** 3; }
      p.copy(at).addScaledVector(n, e);
      c.lerpColors(c0, c1, Math.min(1, t * 1.1)).multiplyScalar(0.82 + 0.3 * Math.abs(Math.sin(a * 5 + at.y * 1.7)) * (0.6 + 0.4 * Math.sin(at.y * 3.1 + a * 2)));
      now.push(put(B, p, n, c, 0.016, 0.984, sway * t * t, 1 + (j / sides) * Math.max(2, R * 14)));
    }
    if (was) for (let j = 0; j < sides; j++) B.i.push(was[j], was[j + 1], now[j], was[j + 1], now[j + 1], now[j]);
    was = now;
  }
}
/** A bough of leaves: `n` sprigs over an ellipsoid at `at` (rx, ry, rz), lit as one round thing, darker under and within. */
function bough(B, at, rx, ry, rz, n, size, lit, dark, rnd, { flat = 0.45, crown = null } = {}) {
  const c = new THREE.Color(), q = V(), nrm = V(), a = V(), b = V(), e = V(), whole = V();
  for (let k = 0; k < n; k++) {
    const u = 1 - (2 * (k + 0.5)) / n, f = k * 2.39996 + rnd() * 0.5, s = Math.sqrt(1 - u * u), y = u > -flat ? u : -flat * rnd();
    q.set(Math.cos(f) * s, y, Math.sin(f) * s);
    const deep = 0.7 + 0.34 * rnd();
    e.set(at.x + q.x * rx * deep, at.y + q.y * ry * deep, at.z + q.z * rz * deep);
    // its light: mostly out of its own bough, partly out of the whole crown
    nrm.set(q.x / rx, q.y / ry + 0.12 / ry, q.z / rz).normalize();
    if (crown) whole.copy(e).sub(crown).normalize(), nrm.lerp(whole, 0.4).normalize();
    // the card stands across its way out, tipped at random
    a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).addScaledVector(q, 0).cross(nrm).normalize();
    b.crossVectors(nrm, a).addScaledVector(nrm, (rnd() - 0.5) * 0.9).normalize();
    a.addScaledVector(nrm, (rnd() - 0.5) * 0.9).normalize();
    const z = size * (0.75 + rnd() * 0.5), k0 = Math.min(1, Math.max(0, 0.5 + 0.5 * q.y)) * (0.65 + 0.35 * deep), v = [];
    c.lerpColors(dark, lit, k0 * (0.8 + 0.35 * rnd()));
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push(put(B, V(e.x + (a.x * i + b.x * j) * z, e.y + (a.y * i + b.y * j) * z, e.z + (a.z * i + b.z * j) * z), nrm, c, (i + 1) / 2, (j + 1) / 2, 0.55 + 0.45 * (j + 1) / 2));
    B.i.push(v[0], v[1], v[2], v[0], v[2], v[3]);
  }
}

// --- the kinds: each → { wood, leaf, leafKind } at `far` or whole, its own height in meters at scale 1 --------------------------
const KIND = {
  // a rainforest's giant: fins at the root, a bare grey column, a wide flat crown in tiers, lianas hanging out of it
  kapok(far, seed) {
    const W = bag(), F = bag(), rnd = dice(900 + seed), H = 21 + 5 * rnd(), bark0 = C("#7f7a68"), bark1 = C("#a09a86"), lit = C(["#86b548", "#73a845", "#98b84a"][seed % 3]), dark = C("#28502a"), top = V((rnd() - 0.5) * 2, H * 0.72, (rnd() - 0.5) * 2);
    limb(W, [V(0, -1, 0), V(0.1, H * 0.2, 0), V(-0.15, H * 0.45, 0.2), top], (t) => 0.95 - 0.5 * t, far ? 7 : 22, far ? 4 : 18, bark0, bark1, { fins: [5, 2.1, H * 0.24], sway: 0.1 });
    const n = far ? 5 : 8, crown = V(0, H * 0.7, 0);
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + rnd() * 0.6, r = k ? 3.4 + rnd() * 3.6 : 0, y = H * (0.8 + 0.17 * rnd()) + (k ? 0 : 1.6), at = V(top.x + Math.cos(a) * r, y, top.z + Math.sin(a) * r), w = 3 + rnd() * 1.5;
      if (k && !far) limb(W, [top.clone().add(V(0, -1.4 * rnd(), 0)), top.clone().lerp(at, 0.5).add(V(0, 0.5, 0)), at.clone().add(V(0, -0.5, 0))], (t) => 0.3 * (1 - 0.75 * t), 7, 6, bark1, bark1, { sway: 0.2 });
      bough(F, at, w * 1.25, w * 0.52, w * 1.25, far ? 11 : 34, far ? 2.3 : 1.45, lit, dark, rnd, { crown });
    }
    if (!far) for (let k = 0; k < 9; k++) { const a = rnd() * 6.28, r = 1 + rnd() * 6, y = H * 0.8, l = 5 + rnd() * 9, x = top.x + Math.cos(a) * r, z = top.z + Math.sin(a) * r; limb(W, [V(x, y, z), V(x + 0.3, y - l * 0.5, z + 0.2), V(x + 0.1, y - l, z)], () => 0.045, 4, 5, C("#4d5a30"), C("#5d7436"), { sway: 0.8 }); }
    return { W, F, leaf: "broad" };
  },
  // the trees under the giants: a leaning, forked trunk, its crown heavy and reaching out over whatever is open (+z)
  canopy(far, seed) {
    const W = bag(), F = bag(), rnd = dice(1700 + seed), H = 9.5 + 3 * rnd(), bark0 = C("#4d3d2c"), bark1 = C("#6e5a42"), lit = C(["#7ab344", "#64a146", "#8fbd4a", "#579648"][seed % 4]), dark = C("#23491f"), fork = V(0.3 * (rnd() - 0.5), H * 0.42, 0.8);
    limb(W, [V(0, -0.8, 0), V(0.1, H * 0.16, 0.1), fork], (t) => 0.42 - 0.14 * t, far ? 6 : 14, far ? 3 : 10, bark0, bark1, { fins: [4, 0.5, 1.6], sway: 0.05 });
    const n = far ? 5 : 9, crown = V(0, H * 0.62, 1);
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + rnd() * 0.7, r = k ? 1.7 + rnd() * 2.2 : 0.3, at = V(fork.x + Math.cos(a) * r, H * (0.66 + 0.3 * rnd()), fork.z + 0.7 + Math.sin(a) * r * 1.25), w = 1.7 + rnd() * 0.9;
      if (!far) limb(W, [fork.clone(), fork.clone().lerp(at, 0.55).add(V(0, 0.4, 0)), at.clone()], (t) => 0.2 * (1 - 0.75 * t), 6, 5, bark1, bark1, { sway: 0.25 });
      bough(F, at, w * 1.15, w * 0.74, w * 1.15, far ? 9 : 27, far ? 1.5 : 0.95, lit, dark, rnd, { crown });
    }
    if (!far) for (let k = 0; k < 6; k++) { const a = rnd() * 6.28, r = 0.8 + rnd() * 2.6, y = H * 0.7, l = 2 + rnd() * 4, x = Math.cos(a) * r, z = 1.4 + Math.sin(a) * r; limb(W, [V(x, y, z), V(x + 0.2, y - l * 0.5, z + 0.1), V(x, y - l, z)], () => 0.028, 4, 4, C("#48602c"), C("#5f8038"), { sway: 0.9 }); }
    return { W, F, leaf: "broad" };
  },
  // the floor's big leaves: long paddles arching out of one foot, split where the wind tore them
  banana(far, seed) {
    const W = bag(), rnd = dice(2600 + seed), n = far ? 6 : 10, c = new THREE.Color(), light = C(["#7fb842", "#5fa03a", "#8fbf4e"][seed % 3]), deep = C("#24581f"), nrm = V(), p = V(), side = V();
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + rnd() * 0.5, L = 1.7 + rnd() * 1.3, up = 1.05 - 0.45 * (k / n) + rnd() * 0.15, S = far ? 4 : 9, out = V(Math.cos(a), 0, Math.sin(a)), at = V(0, 0, 0);
      side.set(-out.z, 0, out.x);
      let was = null;
      for (let j = 0; j <= S; j++) {
        const t = j / S, lift = up - 1.75 * t ** 1.5, w = t < 0.22 ? 0.03 : 0.42 * Math.sin(Math.min(1, (t - 0.2) / 0.8) ** 0.7 * Math.PI) ** 0.8 * (0.9 + 0.2 * rnd());
        if (j) at.addScaledVector(out, (Math.cos(lift) * L) / S), (at.y += (Math.sin(lift) * L) / S);
        nrm.copy(out).multiplyScalar(-Math.sin(lift)).setY(Math.cos(lift)).normalize();
        const row = [-1, 0, 1].map((i) => { p.copy(at).addScaledVector(side, i * w).addScaledVector(nrm, Math.abs(i) * w * 0.32); c.lerpColors(deep, light, (0.35 + 0.65 * t) * (i ? 0.8 + 0.2 * rnd() : 1.1)); return put(W, p, V().copy(nrm).addScaledVector(side, -i * 0.35).normalize(), c, 0, 0, t * 0.8); });
        if (was) for (const i of [0, 1]) W.i.push(was[i], row[i], was[i + 1], was[i + 1], row[i], row[i + 1]);
        was = row;
      }
    }
    return { W, F: null, both: true };
  },
  // a coast's umbrella pine: a bare leaning trunk that forks high, flat clouds of needles on top
  umbrella(far, seed) {
    const W = bag(), F = bag(), rnd = dice(3300 + seed), H = 9 + 2.5 * rnd(), bark0 = C("#6b4632"), bark1 = C("#a3694a"), lit = C(["#83aa4a", "#93b04e"][seed % 2]), dark = C("#2b4d2a"), lean = (rnd() - 0.5) * 1.6, fork = V(lean, H * 0.6, lean * 0.4);
    limb(W, [V(0, -0.6, 0), V(lean * 0.2, H * 0.25, 0), fork], (t) => 0.34 - 0.12 * t, far ? 6 : 12, far ? 3 : 9, bark0, bark1, { sway: 0.05 });
    const n = far ? 5 : 9, crown = V(fork.x, H * 0.62, fork.z);
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + rnd() * 0.5, r = k ? 1.6 + rnd() * 2.4 : 0, at = V(fork.x + Math.cos(a) * r, H * (0.9 + 0.08 * rnd()) - r * 0.11, fork.z + Math.sin(a) * r), w = 1.55 + rnd() * 0.6;
      if (!far || k < 3) limb(W, [fork.clone(), fork.clone().lerp(at, 0.6).add(V(0, -0.15, 0)), at.clone()], (t) => 0.15 * (1 - 0.7 * t), far ? 4 : 6, far ? 2 : 5, bark1, bark1, { sway: 0.15 });
      bough(F, at, w * 1.2, w * 0.42, w * 1.2, far ? 12 : 36, far ? 1.05 : 0.6, lit, dark, rnd, { flat: 0.3, crown });
    }
    return { W, F, leaf: "needle" };
  },
  // a cypress: a dark flame, close and straight
  cypress(far, seed) {
    const W = bag(), F = bag(), rnd = dice(4100 + seed), H = 9 + 3 * rnd(), lit = C(["#5c8744", "#688c46"][seed % 2]), dark = C("#1f3f22"), crown = V(0, H * 0.4, 0), n = far ? 5 : 11;
    limb(W, [V(0, -0.5, 0), V(0, H * 0.3, 0), V(0, H * 0.7, 0)], (t) => 0.2 - 0.12 * t, 6, 3, C("#5b4634"), C("#5b4634"));
    for (let k = 0; k < n; k++) { const t = (k + 0.4) / n, w = 0.95 * Math.sin(Math.min(1, t * 1.02 + 0.12) * Math.PI) ** 0.6 * (1 - 0.35 * t); bough(F, V((rnd() - 0.5) * 0.12, 0.6 + t * (H - 1), (rnd() - 0.5) * 0.12), w, (H / n) * 1.05, w, far ? 7 : 15, far ? 0.85 : 0.52, lit, dark, rnd, { flat: 0.95, crown }); }
    return { W, F, leaf: "needle" };
  },
  // up a house's corner and over its cornice: a woody stem, a fall of blossom (at its foot, facing +z, 5 m high)
  climber(far, seed) {
    const W = bag(), F = bag(), rnd = dice(5200 + seed), leaf = C("#5f9440"), petal = [["#d23c7c", "#c42a68"], ["#e8703c", "#d95a34"], ["#f6f1ea", "#e8dfd2"]][seed % 3].map(C), c = new THREE.Color(), n = V(), a = V(), b = V(), dark = C("#6b2140");
    for (let k = 0; k < 3; k++) { const x = (k - 1) * 0.12; limb(W, [V(x, 0, 0.05), V(x + 0.1 * Math.sin(k * 2), 1.4, 0.08), V(x * 3, 3, 0.07), V(x * 6, 4.4, 0.1)], (t) => 0.045 * (1 - 0.6 * t), 5, far ? 3 : 8, C("#5b4836"), C("#6e5a44")); }
    for (let k = 0; k < (far ? 60 : 210); k++) {
      const t = rnd() ** 0.62, y = 0.9 + 4.35 * t, side = (rnd() + rnd() - 1) * (0.35 + 1.15 * t ** 1.4), z = 0.08 + rnd() * (0.12 + 0.36 * t), s = (far ? 0.4 : 0.23) * (0.75 + rnd() * 0.6), bloom = rnd() < 0.3 + 0.42 * t;
      n.set(side * 0.25 + (rnd() - 0.5) * 0.9, 0.35 + (rnd() - 0.5) * 0.6, 1).normalize();
      a.set(1, (rnd() - 0.5) * 1.6, 0).cross(n).normalize(), b.crossVectors(n, a);
      bloom ? c.copy(petal[k % 2]).multiplyScalar(1.05 + 0.4 * rnd()) : c.copy(leaf).multiplyScalar(0.7 + 0.5 * rnd());
      if (z < 0.16) c.multiplyScalar(0.72);
      const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => put(F, V(side + (a.x * i + b.x * j) * s, y + (a.y * i + b.y * j) * s, z + (a.z * i + b.z * j) * s), n, c, (i + 1) / 2, (j + 1) / 2, 0.12));
      F.i.push(v[0], v[1], v[2], v[0], v[2], v[3]);
    }
    return { W, F, leaf: "broad" };
  },
  // a metre of window box: geraniums over their leaves, some trailing over the edge
  windowbox(far, seed) {
    const W = bag(), F = bag(), rnd = dice(6100 + seed), c = new THREE.Color(), n = V(), a = V(), b = V(), hue = [["#e03a48", "#f2ede6"], ["#ef6a32", "#f3c14a"], ["#f4f0ea", "#e03a48"]][seed % 3].map(C), leaf = C("#5a9040");
    limb(W, [V(-0.4, 0, 0), V(0, 0.02, 0), V(0.4, 0, 0)], () => 0.02, 3, 2, leaf, leaf);
    for (let k = 0; k < (far ? 12 : 44); k++) {
      const x = (rnd() - 0.5) * 0.95, hang = rnd() < 0.25, y = hang ? -0.05 - 0.2 * rnd() : 0.04 + rnd() * 0.24, z = hang ? 0.14 + rnd() * 0.05 : (rnd() - 0.5) * 0.22, s = (far ? 0.17 : 0.09) * (0.8 + rnd() * 0.5), bloom = y > 0.12 && rnd() < 0.75;
      n.set((rnd() - 0.5) * 0.9, 0.7, 0.6 + z * 2).normalize(), a.set(1, 0, (rnd() - 0.5) * 2).cross(n).normalize(), b.crossVectors(n, a);
      bloom ? c.copy(hue[k % 2]).multiplyScalar(1.2) : c.copy(leaf).multiplyScalar(0.75 + 0.5 * rnd());
      const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => put(F, V(x + (a.x * i + b.x * j) * s, y + (a.y * i + b.y * j) * s, z + (a.z * i + b.z * j) * s), n, c, (i + 1) / 2, (j + 1) / 2, 0.05));
      F.i.push(v[0], v[1], v[2], v[0], v[2], v[3]);
    }
    return { W, F, leaf: "broad" };
  },
};
const SORTS = { climber: 3, windowbox: 3,  kapok: 3, canopy: 4, banana: 3, umbrella: 3, cypress: 2 }; // (shapes of each)

export function createBigTrees(root, { tier = 3, light = null } = {}) {
  const U = { uT: { value: 0 }, uDir: { value: V(0.4, 0.7, 0.3) }, uThru: { value: new THREE.Color("#fff") } }, mats = {}, cells = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), p = V(), tint = new THREE.Color(), made = new Map();
  if (light) U.uDir.value.copy(light.dir), U.uThru.value.set(light.mood.sun[2]).multiplyScalar(Math.min(1.1, light.mood.sun[3] * 0.24));
  const material = (kind) => (mats[kind] ??= (() => {
    const leaf = kind === "broad" || kind === "needle", mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0, side: THREE.DoubleSide, ...(leaf ? { map: sprig(kind), alphaTest: 0.42 } : {}) });
    mat.name = `BigTree ${kind}`;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSway, aBark; uniform float uT; varying vec3 vO; varying float vBark;").replace("#include <begin_vertex>", `#include <begin_vertex>
        { vec3 w0 = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float g = sin(uT * 0.7 + w0.x * 0.05 + w0.z * 0.04), f = uT * 2.3 + position.x * 1.7 + position.z * 1.3 + w0.x;
          vO = position + w0; vBark = aBark;
          transformed += aSway * vec3(0.16 * g + 0.045 * sin(f), 0.03 * sin(f * 1.3), 0.11 * g + 0.045 * cos(f * 0.9)); }`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nuniform vec3 uDir, uThru; varying vec3 vO; varying float vBark; ${NOISE}`);
      // a leaf is lit from either side alike (its bough's roundness is in the normal), and lets the sun through
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>
          float bark = 0.0, bH = 0.0;
          #ifdef USE_MAP
          // bark: plates and furrows running up the trunk, lichen on the shady side
          if (vBark > 0.99) {
            bark = 1.0; float bx = vBark + floor(vO.x * 0.02) * 7.0, px = length(fwidth(vO));
            float fur = abs(n21(vec2(bx * 1.7, vO.y * 0.8)) + 0.5 * n21(vec2(bx * 4.3, vO.y * 2.6 + 4.0)) - 0.75) * 1.6, near = smoothstep(0.12, 0.01, px);
            bH = min(1.0, fur * 1.7); diffuseColor.rgb *= mix(1.0, 0.42 + 0.86 * bH, near) * (0.84 + 0.32 * n21(vec2(bx * 0.7, vO.y * 0.31)));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.25, 0.13), 0.4 * smoothstep(0.58, 0.8, n21(vec2(bx * 0.9 + 7.0, vO.y * 0.6))));
          }
          #endif`)
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal); if (bark > 0.5) normal = bumped(normal, -vViewPosition, bH * 0.03); nonPerturbedNormal = normal;")
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          { vec3 L = normalize((viewMatrix * vec4(uDir, 0.0)).xyz); float back = pow(max(0.0, dot(-geometryViewDir, L)), 3.0), wrap = max(0.0, 0.35 - dot(normal, L)) * 0.32;
            reflectedLight.directDiffuse += diffuseColor.rgb * uThru * vec3(0.9, 1.0, 0.45) * (back * 0.5 + wrap * 0.22) * (1.0 - bark); }`);
    };
    mat.customProgramCacheKey = () => `bigtree2 ${kind}`;
    return mat;
  })());
  const shape = (kind, far, k) => {
    const id = `${kind}${far}${k}`;
    if (!made.has(id)) {
      const G = KIND[kind](far, k);
      made.set(id, [[G.F ? mergeGeometries([geometry(G.W), geometry(G.F)]) : geometry(G.W), material(G.both ? "blade" : G.leaf)]]);
    }
    return made.get(id);
  };
  return {
    material,
    plant(kind, list, { cell = 90, near = tier >= 3 ? 70 : 40, far = 900, shadow = true, vary = 0.16 } = {}) {
      const by = new Map(), n = SORTS[kind];
      list.forEach((o, i) => { const k = `${Math.floor(o.x / cell)},${Math.floor(o.z / cell)},${i % n}`; (by.get(k) ?? by.set(k, []).get(k)).push(o); });
      for (const [k, l] of by) {
        const sort = Number(k.split(",")[2]), mtx = new THREE.InstancedBufferAttribute(new Float32Array(l.length * 16), 16), col = new THREE.InstancedBufferAttribute(new Float32Array(l.length * 3), 3);
        l.forEach((o, i) => {
          m.compose(p.set(o.x, o.y, o.z), q.setFromAxisAngle(UP, o.ry ?? 0), s.set(o.s ?? 1, (o.s ?? 1) * (o.sy ?? 1), o.s ?? 1)).toArray(mtx.array, i * 16);
          const h = Math.abs(Math.sin(o.x * 12.9 + o.z * 78.2)) * 2 - 1;
          tint.setRGB(1 + h * vary, 1 + h * vary * 0.4, 1 - h * vary * 0.5).toArray(col.array, i * 3);
        });
        const set = (isFar) => shape(kind, isFar, sort).map(([g, mat]) => {
          const M = new THREE.InstancedMesh(g, mat, l.length);
          (M.instanceMatrix = mtx), (M.instanceColor = col), (M.matrixAutoUpdate = false);
          (M.castShadow = shadow && (tier >= 3 || !isFar)), (M.receiveShadow = true), (M.name = `big-${kind}`);
          M.computeBoundingSphere();
          return root.add(M), M;
        });
        const F = set(true), N = tier > 1 ? set(false) : F;
        cells.push({ N, F, at: F.at(-1).boundingSphere, near, far });
      }
    },
    cull(eye) {
      for (const c of cells) {
        const d = c.at.center.distanceTo(eye) - c.at.radius, near = c.N !== c.F && d < c.near, far = !near && d < c.far;
        for (const x of c.F) x.visible = far;
        if (c.N !== c.F) for (const x of c.N) x.visible = near;
      }
    },
    update: (t) => (U.uT.value = t),
  };
}
