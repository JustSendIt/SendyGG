// The Send Sky Circuit's cars (UNIVERSE.md §4 "The Send Sky Circuit"): each of the seventeen (cars.js) drawn from its
// `look` as a real exotic is built — a body lofted from sculpted sections along its length (tucked sills, the waist, a
// shoulder that rises into wings over the wheels and haunches over the rear ones, the bonnet dipping between them; the
// arches cut out, their wells dark), the cabin forward on a mid-engined car and back behind a long bonnet on a
// front-engined one, a tinted greenhouse with its roof in the paint (or a roadster's cockpit, screen, seats and humps),
// 20-inch wheels on low-profile tires with brake discs and callipers, and details laid on the body's own surface: LED
// lights in the car's shape, the grille and corner intakes, side intakes and louvres, gills, side skirts, the doors' shut
// lines; its wing, splitter, diffuser and exhausts, the Send mark on nose and tail and SEND on its doors, a neon underglow
// (neon.js) and two Send rockets set in its tail for nitro (rocket.js). Original designs: no maker's shape or badge.
//
//   const root = carModel(id, paint)        a clone (they share geometry): +z forward, its ground at y 0, the middle
//                                           of the wheelbase's centre of mass at the origin (physics.js's x, z)
//   root.userData.wheels                    [FL, FR, RL, RR]: spin them (rotation.x); the fronts steer (rotation.y of .steer)
//   root.userData.body                      the sprung body: pitch and roll it (rotation.x, .z)
//   root.userData.beam                      the headlights' beam on the road ahead (shown at night)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toy, neon, withRim } from "../mats.js";
import { brandMats, sticker } from "../brand.js";
import { rocketPair } from "../rocket.js";
import { underglow } from "../neon.js";
import { CARS, GLOWS, PAINTS, RIM_COLORS, WHEEL_IDS, carById, cleanMods } from "./cars.js";
import { plateMat } from "../brand.js";
import { buildFront, frontOf } from "./front.js";
import { buildTail, sheet } from "./tail.js";
import { buildCalliper, buildWheel, turn } from "./wheel.js";
import { paintable } from "../wrap.js";
import { normalizeHex } from "../../hex.js";
import { smoothT as smooth, lerp } from "../../helpers.js";

/** A piecewise-smooth curve through [t, v] keys (t ascending). */
function keys(K) {
  return (t) => {
    if (t <= K[0][0]) return K[0][1];
    for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return lerp(K[i - 1][1], K[i][1], smooth((t - K[i - 1][0]) / (K[i][0] - K[i - 1][0])));
    return K[K.length - 1][1];
  };
}

// --- materials --------------------------------------------------------------------------------------------------------
const paints = new Map();
const FINISH = [
  { metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 }, // gloss
  { metalness: 0.6, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }, // metallic
  { metalness: 0.2, roughness: 0.78, clearcoat: 0, clearcoatRoughness: 1 }, // matte
  { metalness: 0.62, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, chrome: true }, // chrome (no sky to mirror: a polished silver with the paint's tint)
  { metalness: 0.5, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04, iridescence: 0.8, iridescenceIOR: 1.6 }, // pearl
];
function paintMat(color, accent, finish = 0) {
  const k = `${color}|${accent}|${finish}`;
  if (paints.has(k)) return paints.get(k);
  const { chrome, ...f } = FINISH[finish] ?? FINISH[0];
  const m = new THREE.MeshPhysicalMaterial({ color: chrome ? new THREE.Color(color).lerp(new THREE.Color("#eef2f8"), 0.62) : new THREE.Color(color), ...f });
  m.name = "CarPaint";
  paintable(m); // (a Vehicle wrap covers it: wrap.js)
  withRim(m, accent, 0.12, 3);
  paints.set(k, m);
  return m;
}
const blackOf = (S) => paintMat("#0d0d12", S.accent, 0);
const tints = new Map();
/** The windows' tint: dark, smoke, mirror, or the car's own neon. */
function glassMat(tint, accent) {
  const k = `${tint}|${accent}`;
  if (tints.has(k)) return tints.get(k);
  const o = [
    { color: "#0a0d18", metalness: 0.3, roughness: 0.04 },
    { color: "#3a4454", metalness: 0.35, roughness: 0.06 },
    { color: "#c9d2e0", metalness: 1, roughness: 0.04 },
    { color: accent, metalness: 0.4, roughness: 0.05, emissive: accent, emissiveIntensity: 0.35 },
  ][tint] ?? { color: "#0a0d18", metalness: 0.3, roughness: 0.04 };
  const m = new THREE.MeshPhysicalMaterial({ ...o, color: new THREE.Color(o.color), emissive: new THREE.Color(o.emissive ?? 0), clearcoat: 1, clearcoatRoughness: 0.02 });
  m.name = "CarGlass";
  tints.set(k, m);
  return m;
}
/** A lick of flame out of a pipe: blue-white at its mouth, orange, gone at its end; a second, longer one inside it. */
function flameGeo(r) {
  const pos = [], col = [], idx = [], hot = [[0.55, 0.75, 1], [1, 0.72, 0.36], [1, 0.36, 0.08], [0.5, 0.08, 0.01], [0, 0, 0]];
  for (const [k, len, w] of [[0, 0.34, 1], [1, 0.52, 0.5]]) {
    const o = pos.length / 3;
    for (let i = 0; i < 5; i++) for (let j = 0; j <= 12; j++) {
      const u = i / 4, a = (j / 12) * Math.PI * 2, R = r * w * (0.72 + 0.75 * Math.sin(u * 2.4)) * (1 - 0.55 * u * u), c = hot[i].map((v) => v * (k ? 0.9 : 0.6) * (0.75 + 0.25 * Math.sin(a * 3 + i)));
      pos.push(Math.cos(a) * R, Math.sin(a) * R, -u * len), col.push(...c);
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 12; j++) { const a = o + i * 13 + j; idx.push(a, a + 13, a + 1, a + 1, a + 13, a + 14); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)), g.setIndex(idx);
  return g;
}
let BEAM = null;
/** What two dipped headlights throw on the road: a lobe from each, brightest a few meters out, cut off sharp at the far end. */
function beamMat() {
  if (BEAM) return BEAM;
  const w = 96, h = 192, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const d = 0.3 + (j / h) * 24, x = ((i + 0.5) / w - 0.5) * 9; // (d m ahead of the nose: the plane's far edge is its v 1)
      let a = 0;
      for (const sx of [-1, 1]) { const wide = 0.16 + d * 0.13, q = (x - sx * (0.62 + d * 0.012)) / wide; a += Math.exp(-q * q) * smooth(Math.min(1, d / 2.4)) * (1 - smooth(Math.max(0, Math.min(1, (d - 11) / 12)))) * (0.5 + 1.2 / (1 + d * 0.22)); }
      a *= 1 - smooth(Math.max(0, Math.min(1, (Math.abs(x) - 3.4) / 1.1)));
      const k = (j * w + i) * 4;
      (data[k] = data[k + 1] = data[k + 2] = 255), (data[k + 3] = Math.min(255, Math.round(a * 150)));
    }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  (t.magFilter = t.minFilter = THREE.LinearFilter), (t.needsUpdate = true);
  BEAM = new THREE.MeshBasicMaterial({ color: "#dfe9ff", map: t, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6 });
  BEAM.name = "CarBeam";
  return BEAM;
}
let MAT = null;
const mats = () =>
  (MAT ??= {
    glass: Object.assign(new THREE.MeshPhysicalMaterial({ color: new THREE.Color("#0a0d18"), metalness: 0.3, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }), { name: "CarGlass" }),
    carbon: toy("#1b1c22", { rough: 0.5, metal: 0.25, rimStrength: 0.05 }),
    trim: toy("#0c0c10", { rough: 0.6, rimStrength: 0 }),
    tire: toy("#141416", { rough: 0.9, rimStrength: 0 }),
    band: toy("#e9ece6", { rough: 0.8, rimStrength: 0 }),
    barrel: toy("#4a4d55", { rough: 0.38, metal: 0.9, rimStrength: 0 }),
    hole: toy("#0b0b0d", { rough: 0.9, rimStrength: 0 }),
    plate: toy("#eef1e9", { rough: 0.5, rimStrength: 0 }),
    hook: toy("#9ee81f", { rough: 0.45, metal: 0.2, rimStrength: 0 }),
    rimSilver: toy("#c9ced8", { rough: 0.22, metal: 0.95, rimStrength: 0.05 }),
    rimDark: toy("#2a2c33", { rough: 0.3, metal: 0.9, rimStrength: 0.05 }),
    rimGold: toy("#d6a24a", { rough: 0.25, metal: 0.95, rimStrength: 0.05 }),
    disc: toy("#8b8f97", { rough: 0.3, metal: 0.95, rimStrength: 0 }),
    exhaust: toy("#8a8f99", { rough: 0.3, metal: 0.95, rimStrength: 0, side: THREE.DoubleSide }),
    screen: Object.assign(new THREE.MeshPhysicalMaterial({ color: new THREE.Color("#0a0d18"), metalness: 0.3, roughness: 0.04, transparent: true, opacity: 0.55, side: THREE.DoubleSide }), { name: "CarScreen" }),
    seat: toy("#141018", { rough: 0.7, rimStrength: 0 }),
    flame: Object.assign(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.6, 2.6), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), { name: "Neon_exhaustFlame" }),
    lamp: neon("#fff6e0", 3.2, { name: "CarLamp" }),
    well: toy("#07070a", { rough: 0.9, rimStrength: 0, side: THREE.DoubleSide }),
    head: neon("#f4f8ff", 4.2, { name: "CarHead" }),
    drl: neon("#dff3ff", 3.4, { name: "CarDrl" }),
    tail: neon("#ff1638", 2.2, { name: "CarTail" }),
  });

// --- the body: rings of a cross-section along the car, joined, the ends capped ---------------------------------------
function loft(rings, closed = true, caps = [true, true]) {
  const M = rings[0].length, pos = [], idx = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  const n = rings.length;
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < (closed ? M : M - 1); j++) {
      const a = i * M + j, b = i * M + ((j + 1) % M), c = (i + 1) * M + j, d = (i + 1) * M + ((j + 1) % M);
      idx.push(a, b, c, b, d, c); // (wound to face out: the rings run up the left side, then down the right)
    }
  if (closed) {
    // the end caps: a fan from each end ring's middle
    for (const [i, flip] of [[0, true], [n - 1, false]].filter((_, k) => caps[k])) {
      const ring = rings[i], cx = ring.reduce((s, p) => s + p[0], 0) / M, cy = ring.reduce((s, p) => s + p[1], 0) / M, cz = ring.reduce((s, p) => s + p[2], 0) / M;
      const c = pos.length / 3;
      pos.push(cx, cy, cz);
      for (let j = 0; j < M; j++) {
        const a = i * M + j, b = i * M + ((j + 1) % M);
        flip ? idx.push(c, a, b) : idx.push(c, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const built = new Map(); // (a car's shape, once for all its paints: { root, paint (the one it was built in) })
/** A car (cars.js id) in a paint (PAINTS index) with its Pit Stop mods (cars.js MODS): a clone of the one built for that, in its paint. */
export function carModel(id, paint = null, mods = null) {
  const S = carById(id) ?? CARS[0];
  const own = normalizeHex(paint); // (the driver's own color, from the Pit Stop's wheel or hex)
  const pi = Number.isInteger(paint) && paint >= 0 && paint < PAINTS.length ? paint : S.paint;
  const md = cleanMods(mods, S), color = own ?? PAINTS[pi].c, paint1 = paintMat(color, S.accent, md.finish);
  // (two-tone: its roof is black whatever its paint, and a car painted that very black is all one)
  const k = `${S.id}|${md.livery === 4 && paint1 === blackOf(S)}|${JSON.stringify(md)}`;
  if (!built.has(k)) built.set(k, { root: build(S, color, md), paint: paint1 });
  const was = built.get(k), root = was.root.clone(true);
  if (was.paint !== paint1) root.traverse((o) => o.material === was.paint && (o.material = paint1));
  const ud = root.userData;
  ud.body = root.getObjectByName("body");
  ud.wheels = ["wFL", "wFR", "wRL", "wRR"].map((n) => root.getObjectByName(n));
  ud.steer = [root.getObjectByName("sFL"), root.getObjectByName("sFR")];
  ud.beam = root.getObjectByName("beam");
  ud.flames = [];
  root.traverse((o) => o.name === "exFlame" && ud.flames.push(o));
  ud.spec = S;
  ud.mods = md;
  ud.color = color;
  return root;
}
/** A car as it's built, before its parts are baked together (tests: its "shell" and its "face" by name). */
export function carSkin(id, paint = null, mods = null) {
  const S = carById(id) ?? CARS[0];
  return build(S, normalizeHex(paint) ?? PAINTS[Number.isInteger(paint) ? paint : S.paint]?.c ?? PAINTS[S.paint].c, cleanMods(mods, S), false);
}

/** Catmull–Rom through 2D points, `per[i]` samples on span i (the last point included): an open curve. */
function spline(P, per, tension = 0) {
  const out = [], c = (1 - tension) / 2; // (c ½: Catmull–Rom; smaller, straighter: an angular car's creases)
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    for (let k = 0; k < per[i]; k++) {
      const t = k / per[i], t2 = t * t, t3 = t2 * t;
      const f = (a, b, cc, d) => b + c * (cc - a) * t + c * (2 * a - 5 * b + 4 * cc - d) * t2 + c * (3 * b - a - 3 * cc + d) * t3;
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push([...P[P.length - 1]]);
  return out;
}
// samples on each span of a half section: the floor, up the sill, the side to the waist, on to the shoulder, over it, to the middle
const PER = [2, 2, 3, 4, 3, 3];
const SH = PER[0] + PER[1] + PER[2] + PER[3]; // (the shoulder's sample: the side below it, the top from it)

/**
 * A car's body as its lines: where along it (t 0 the tail … 1 the nose; z the car's own meters) its top, its sides, its
 * glass and its roof stand. The outside is lofted from them (build), and its cabin sits inside the very same ones (cabin.js).
 */
export function bodyShape(S, md = cleanMods(null, S)) {
  const L = S.look, wide = md.kit === 2 ? 0.055 : 0; // (a widebody's flares)
  const fe = Boolean(L.frontEngine);
  const zF = S.a, zR = -S.b; // the axles (from the centre of mass)
  const zFront = zF + L.fo, zRear = zFront - L.L;
  const tOf = (z) => (z - zRear) / L.L, zOf = (t) => zRear + t * L.L;
  const tF = tOf(zF), tR = tOf(zR);
  const rF = L.rimR[0], rR = L.rimR[1], archF = rF + 0.045, archR = rR + 0.045;
  const H = L.H, half = L.W / 2 + wide;
  const c0 = L.cab - L.cabL / 2, c1 = L.cab + L.cabL / 2; // the greenhouse, rear to front (t)
  // heights: the nose's tip, the cowl at the windscreen's foot, the deck behind the cabin, the tail
  const noseH = L.noseH ?? 0.44, cowlH = L.cowlH ?? (fe ? 0.86 : 0.82), deckH = L.deckH ?? (fe ? 0.9 : H - 0.13), tailH = L.tailH ?? (fe ? 0.9 : 0.96);
  // the middle of the top, tail to nose (under the greenhouse it runs from the deck to the cowl)
  const open = L.roof === "open";
  const FR = frontOf(S.id), FB = FR.body ?? {};
  const topBack = keys([
    [0, tailH - 0.05],
    [0.03, tailH],
    [Math.max(0.1, c0 - 0.03), deckH],
    ...(open ? [[c0 + 0.02, 0.66], [c1 - 0.03, 0.66]] : []), // (a roadster's cockpit: the sides come up round its seats)
    [c1, cowlH],
  ]);
  // the front wings over the wheels (just clear of the tires) running on down to the nose's corners, where the lights sit
  const CROWN = 0.012, wingPk = rF * 2 + 0.075, wingTip = noseH - CROWN;
  const bumpF = (z) => {
    if (z <= zF) return wingPk * (1 - smooth(Math.min(1, (zF - z) / 1.05)));
    return lerp(wingPk, wingTip, Math.pow(Math.min(1, (z - zF) / Math.max(0.3, zFront - zF)), FB.wingRun ?? 1.3));
  };
  // the bonnet, the windscreen's foot to the nose: a wedge (p 1) or domed (p > 1: a long front-engined bonnet), rounded
  // over at its tip (front.js FRONTS body). A normal car's: its line is the upper hull of that and the wings, so it only
  // ever bends down to the nose (no scoop), and the wings are level with it (CROWN under it: no valley between them, no
  // dome)
  const bonP = Math.max(1, FB.p ?? (fe ? 1.35 : 1.1)), tipDrop = FB.tip ?? 0.035;
  const bonnet = (t) => {
    const s = (t - c1) / (1 - c1), k = Math.max(0, (t - 0.965) / 0.035);
    return lerp(cowlH, noseH + tipDrop, Math.pow(s, bonP)) - tipDrop * k * k;
  };
  // (built where the points end up: zAt leans the nose's face back, its middle by this much)
  const zMid = (t, y) => zOf(t) - smooth(Math.max(0, Math.min(1, (t - 0.86) / 0.14))) * FR.rake * Math.max(0, y - 0.14);
  const hull = [[zMid(c1, cowlH), cowlH]];
  for (let i = 1, NB = 240; i <= NB; i++) {
    const t = lerp(c1, 1, i / NB), y = Math.max(bonnet(t), bumpF(zOf(t)) + CROWN), q = [zMid(t, y), y];
    for (let a, b; hull.length >= 2 && (([a, b] = hull.slice(-2)), (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0); ) hull.pop();
    hull.push(q);
  }
  const hullAt = (z) => {
    let lo = 0, hi = hull.length - 1;
    while (hi - lo > 1) (hull[(lo + hi) >> 1][0] <= z ? (lo = (lo + hi) >> 1) : (hi = (lo + hi) >> 1));
    const [a, b] = [hull[lo], hull[hi]];
    return lerp(a[1], b[1], Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0]))));
  };
  const top = (t) => {
    if (t <= c1) return topBack(t);
    let y = hullAt(zOf(t));
    for (let i = 0; i < 8; i++) y = hullAt(zMid(t, y));
    return y;
  };
  // the width at the waist: the rear haunches the widest, the doors a little in, the front wings, the nose and tail drawn in
  const wid = keys([
    [0, half * (L.longtail ? 0.82 : 0.9)],
    [0.05, half * 0.96],
    [tR, half],
    [lerp(tR, tF, 0.5), half * (L.angular ? 0.95 : 0.93)],
    [tF, half * 0.975],
    [0.93, half * (L.angular ? 0.8 : 0.88)],
    [1, half * (L.angular ? 0.6 : 0.72)],
  ]);
  // the shoulder line: the rear wings over the wheels stand above the deck between them (a mid-engined car carries big
  // haunches from its rear wheels forward to its doors); ahead of the windscreen (fore) the front wings level with the
  // bonnet, its corners square
  const bumpR = (z) => {
    const fwd = z > zR ? (fe ? 1.0 : Math.max(1.0, zOf(c0) - zR + 0.4)) : 0.95;
    return (rR * 2 + (fe ? 0.12 : 0.19)) * (1 - smooth(Math.min(1, Math.abs(z - zR) / fwd)));
  };
  const fore = (t) => smooth(Math.max(0, Math.min(1, (t - c1 + 0.05) / 0.05)));
  const shoulder = (t) => {
    const s = Math.max(top(t) - 0.05, bumpF(zOf(t)), bumpR(zOf(t)), open && t > c0 && t < c1 ? 0.78 : 0);
    return Math.max(s, lerp(s, top(t) - CROWN, fore(t)));
  };
  const waistH = (t) => lerp(0.44, 0.52, smooth(1 - t)) + (L.angular ? 0.03 : 0);
  const sillH = (t) => 0.24 + 0.1 * smooth(Math.max(0, (t - 0.9) / 0.1)) + 0.08 * smooth(Math.max(0, (0.06 - t) / 0.06));
  const botH = (t) => 0.11 + 0.05 * smooth(Math.max(0, (t - 0.9) / 0.1)) + 0.12 * smooth(Math.max(0, (0.06 - t) / 0.06)); // (the chin: a fascia deep enough for its intakes)
  const archAt = (z) => {
    let y = -Infinity;
    for (const [za, ra, r] of [[zF, archF, rF], [zR, archR, rR]]) {
      const dz = Math.abs(z - za);
      if (dz < ra) y = Math.max(y, r + Math.sqrt(ra * ra - dz * dz));
    }
    return y;
  };
  const tension = L.angular ? 0.55 : L.smooth ? -0.1 : 0;
  // the nose in plan and profile (front.js FRONTS): its corners drawn back (sweep), its face leaning back up to the bonnet
  // (rake): where every point of the body's last few sections sits along the car
  const duct = FR.bonnet?.duct ? lerp(c1 + 0.01, 0.985, FR.bonnet.duct.f[0]) : null; // (where the bonnet's duct starts)
  const zAt = (t, x, y) => {
    const k = smooth(Math.max(0, Math.min(1, (t - 0.86) / 0.14)));
    return zOf(t) - k * (FR.sweep * (x / half) ** 2 + FR.rake * Math.max(0, y - 0.14));
  };
  // (a smooth min: no crease along the side where one gives way to the other)
  const softMin = (a, b, k = 0.03) => (a + b - Math.sqrt((a - b) ** 2 + k * k)) / 2;
  /** Half a section at t: points (x ≥ 0, y) from the middle of the floor round the side to the middle of the top. */
  function half2(t) {
    const z = zOf(t), w = wid(t), tp = top(t), sh = shoulder(t), fender = Math.max(0, sh - tp), fw = Math.min(1, fender * 6), kf = fore(t);
    // the side rises floor, sill, waist, shoulder: where the nose comes down past the waist line, the sill and the waist
    // come down under its shoulder with it (above it, the side folded back into a trench along each corner: a dent); the
    // top crowned in its middle (ahead of the windscreen flat across to square corners; over the rear wheels the haunches
    // stand above it)
    const b = botH(t), sill = softMin(sillH(t), lerp(b, sh, 0.38)), waist = softMin(waistH(t), lerp(b, sh, 0.72));
    const P = [
      [0, b],
      [w * 0.86, b],
      [w * 0.95, sill],
      [w, waist],
      [w * (0.9 + 0.05 * Math.max(fw, kf)), sh],
      // a wing's top is flat a hand's width in from its peak before it drops to the bonnet (a haunch's to the deck)
      [w * lerp(0.5, 0.74, Math.max(fw, kf)), fw > 0 ? lerp(tp - 0.012, sh - 0.03, fw) : lerp(tp - 0.012, tp - 0.006, kf)],
      [0, tp],
    ];
    const pts = spline(P, PER, tension);
    // ahead of the windscreen the top is a normal bonnet's: flat across, crowned CROWN from its middle out to its square
    // corners (the spline would swing up over them)
    if (kf > 0) for (let i = SH, x0 = pts[SH][0]; i < pts.length; i++) pts[i][1] = lerp(pts[i][1], tp - CROWN * (pts[i][0] / x0) ** 2, kf);
    // the wheel arches: the floor and the side under an arch's line are lifted to it (the opening; its well inside is
    // drawn dark), under the shoulder and the bonnet's middle (lifting those: a ridge across a low bonnet)
    const ay = archAt(z), lid = Math.min(ay, sh - 0.04, tp - 0.02);
    if (ay > -Infinity) for (let i = 0; i < SH; i++) if (pts[i][1] < lid) pts[i][1] = lid;
    return pts;
  }
  /** How far out the side stands at z along the car, y up it (from the sill to the shoulder). */
  const skinAt = (z, y) => {
    const hp = half2(Math.max(0, Math.min(1, tOf(z))));
    for (let i = PER[0]; i < SH; i++) if (y <= hp[i + 1][1]) return lerp(hp[i][0], hp[i + 1][0], Math.max(0, Math.min(1, (y - hp[i][1]) / (hp[i + 1][1] - hp[i][1] || 1))));
    return hp[SH][0];
  };
  const rearU = fe ? 0.46 : 0.36, screenU = L.screen ?? 0.36; // the rear window's and the windscreen's shares of it
  const roofAt = (u) => {
    // the roof's height along the greenhouse (u: 0 its back, 1 its front)
    const base = top(lerp(c0, c1, u));
    if (u > 1 - screenU) return lerp(H, base, Math.pow((u - (1 - screenU)) / screenU, 1.5));
    if (u < rearU) return lerp(base, H, Math.pow(u / rearU, fe ? 0.55 : 0.8));
    return H + 0.012 * Math.sin(((u - rearU) / (1 - screenU - rearU)) * Math.PI);
  };
  const ghW = (t, u) => [wid(t) * 0.74, wid(t) * (L.angular ? 0.5 : 0.56) * (1 - 0.12 * Math.max(0, u - 0.6))]; // its base and roof half-widths
  return { fe, zF, zR, zFront, zRear, tOf, zOf, tF, tR, rF, rR, archF, archR, H, half, c0, c1, noseH, cowlH, tailH, deckH, open, FR, top, wid, shoulder, botH, zAt, half2, skinAt, duct, rearU, screenU, roofAt, ghW, lift: (L.lift ?? 0) - (md.kit >= 1 ? 0.025 : 0) };
}

const WINGS = ["own", "none", "lip", "duck", "gt", "huge"];
function build(S, color, md, baked = true) {
  const L = { ...S.look, wing: md.wing ? WINGS[md.wing] : S.look.wing }, m = mats(), paint = paintMat(color, S.accent, md.finish);
  const glassM = glassMat(md.tint, S.accent), wide = md.kit === 2 ? 0.055 : 0, drop = md.kit >= 1 ? 0.025 : 0; // (a widebody's flares, a street kit's stance)
  const root = new THREE.Group();
  root.name = `car-${S.id}`;
  const body = new THREE.Group();
  body.name = "body";
  root.add(body);
  const { fe, zF, zR, zFront, zRear, tOf, zOf, tF, tR, rF, rR, archF, archR, H, half, c0, c1, tailH, deckH, open, FR, top, wid, shoulder, botH, zAt, half2, skinAt, duct, rearU, screenU, roofAt, ghW } = bodyShape(S, md);
  const NH = PER.reduce((a, b) => a + b, 0) + 1;
  const ringAt = (t) => {
    const hp = half2(t), ring = [];
    for (const [x, y] of hp) ring.push([x, y, zAt(t, x, y)]);
    for (let j = hp.length - 2; j > 0; j--) ring.push([-hp[j][0], hp[j][1], zAt(t, hp[j][0], hp[j][1])]);
    return ring;
  };
  const N = 96, rings = [];
  for (let i = 0; i <= N; i++) rings.push(ringAt(i / N));
  const shell = new THREE.Mesh(loft(rings, true, [false, false]), paint); // (its face: front.js; its back: tail.js)
  shell.name = "shell";
  body.add(shell);

  /** A point on the body's surface: t along it, u round its half section (0 the floor's middle … 1 the top's), side ±1. */
  const surf = (t, u, sx = 1) => {
    const hp = half2(t), f = Math.max(0, Math.min(1, u)) * (NH - 1), i = Math.min(NH - 2, Math.floor(f)), k = f - i;
    const x = lerp(hp[i][0], hp[i + 1][0], k), y = lerp(hp[i][1], hp[i + 1][1], k);
    return [sx * x, y, zAt(t, x, y)];
  };
  /** A patch laid on the surface (t0–t1 along, u0–u1 round), lifted off it along its normal: a light, a vent, a skirt. */
  function decal(t0, t1, u0, u1, mat, { lift = 0.006, nt = 8, nu = 3, sides = [1, -1] } = {}) {
    for (const sx of sides) {
      const pos = [], idx = [];
      for (let i = 0; i <= nt; i++)
        for (let j = 0; j <= nu; j++) {
          const t = lerp(t0, t1, i / nt), u = lerp(u0, u1, j / nu);
          const p = surf(t, u, sx), a = surf(t, Math.min(1, u + 0.01), sx), b = surf(Math.min(1, t + 0.004), u, sx);
          // the normal from the surface's two directions, turned outward
          const ux = a[0] - p[0], uy = a[1] - p[1], uz = a[2] - p[2], vx = b[0] - p[0], vy = b[1] - p[1], vz = b[2] - p[2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const nl = Math.hypot(nx, ny, nz) || 1;
          (nx /= nl), (ny /= nl), (nz /= nl);
          if (nx * sx + ny * (u > 0.75 ? 1 : 0) < 0) (nx = -nx), (ny = -ny), (nz = -nz);
          pos.push(p[0] + nx * lift, p[1] + ny * lift, p[2] + nz * lift);
        }
      for (let i = 0; i < nt; i++)
        for (let j = 0; j < nu; j++) {
          const a = i * (nu + 1) + j, b = a + 1, c = a + nu + 1, d = c + 1;
          sx > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); // (facing out on either side: one is the other's mirror)
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      body.add(new THREE.Mesh(g, mat));
    }
  }

  /** A sticker w × h laid on the car's side round (z0, y0): on the curve under it, a few mm out. */
  const onSide = (mat, w, h, z0, y0, sx, lift = 0.006) => {
    const g = new THREE.PlaneGeometry(w, h, 10, 10), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = z0 - sx * p.getX(i), y = y0 + p.getY(i); p.setXYZ(i, sx * (skinAt(z, y) + lift), y, z); }
    g.computeVertexNormals();
    const q = new THREE.Mesh(g, mat);
    return body.add(q), q;
  };

  // --- the wheel wells: dark, so no daylight shows through the arches --------------------------------------------------------
  for (const [za, ra, r] of [[zF, archF, rF], [zR, archR, rR]]) {
    // one a wheel, from inside its tire out to the side (as wide as the body is at the arch's narrower end: wider, its
    // ends poked out through the wings), closed at its inner end; its top just over the opening's, under the skin (one
    // across the car stood up through a low bonnet)
    const xo = Math.min(wid(tOf(za - ra)), wid(tOf(za)), wid(Math.min(1, tOf(za + ra)))) - 0.06, xi = half - 0.51, t = tOf(za);
    const R = ra - 0.01, sy = Math.min(1, (Math.min(r + ra, shoulder(t) - 0.04, top(t) - 0.02) + 0.012 - r) / R);
    for (const sx of [-1, 1]) {
      const well = new THREE.Mesh(new THREE.CylinderGeometry(R, R, xo - xi, 24, 1, true, Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).scale(1, sy, 1), m.well);
      well.position.set((sx * (xo + xi)) / 2, r, za);
      const end = new THREE.Mesh(new THREE.CircleGeometry(R, 24, 0, Math.PI).rotateY(-sx * (Math.PI / 2)).scale(1, sy, 1), m.well);
      end.position.set(sx * xi, r, za);
      body.add(well, end);
    }
  }

  // --- the greenhouse: tinted glass, the roof in the paint (a roadster: its screen, seats and hoops) ---------------------------
  if (!open) {
    const G = 30, glassR = [], roofR = [];
    for (let i = 0; i <= G; i++) {
      const u = i / G, t = lerp(c0, c1, u), z = zOf(t);
      const base = top(t) - 0.015, y1 = Math.max(base + 0.02, roofAt(u)), [wb, wt] = ghW(t, u);
      const P = [[0, base - 0.02], [wb, base - 0.02], [wb * 0.985, base + (y1 - base) * 0.18], [lerp(wb, wt, 0.78), base + (y1 - base) * 0.82], [wt, y1 - 0.025], [wt * 0.5, y1], [0, y1 + 0.004]];
      const ring = P.map(([x, y]) => [x, y, z]);
      for (let j = P.length - 2; j > 0; j--) ring.push([-P[j][0], P[j][1], z]);
      glassR.push(ring);
      if (u >= rearU - 0.02 && u <= 1 - screenU + 0.02) roofR.push([[wt * 1.012, y1 - 0.03, z], [wt * 1.004, y1 - 0.02, z], [wt * 0.5, y1 + 0.004, z], [0, y1 + 0.006, z], [-wt * 0.5, y1 + 0.004, z], [-wt * 1.004, y1 - 0.02, z], [-wt * 1.012, y1 - 0.03, z]]); // (flush on the glass)
    }
    const glass = new THREE.Mesh(loft(glassR), glassM);
    glass.name = "glass";
    body.add(glass);
    // the pillars in the paint, screen to roof and roof to deck, a dark seal round the glass's foot
    const edge = (u, k) => { const t = lerp(c0, c1, u), base = top(t) - 0.015, y1 = Math.max(base + 0.02, roofAt(u)), [wb, wt] = ghW(t, u), A = [lerp(wb, wt, 0.78), base + (y1 - base) * 0.82], C = [wt, y1 - 0.025], D = [wt * 0.5, y1]; return k < 0 ? [lerp(C[0], A[0], -k), lerp(C[1], A[1], -k), zOf(t)] : [lerp(C[0], D[0], k), lerp(C[1], D[1], k), zOf(t)]; };
    for (const [u0, u1, a0, a1] of [[1 - screenU, 1, 0.12, 0.2], [0, rearU, 0.5, 0.14]])
      for (const sx of [1, -1]) {
        const rows = Array.from({ length: 13 }, (_, i) => { const u = lerp(u0, u1, i / 12), a = lerp(a0, a1, i / 12); return [-1, -0.5, 0, 0.5, 1].map((k) => { const p = edge(u, k * a * (k < 0 ? 1.5 : 0.7)); return [sx * (p[0] + 0.007), p[1] + 0.007, p[2]]; }); });
        body.add(new THREE.Mesh(sheet(rows, sx), md.livery === 4 ? blackOf(S) : paint));
        const seal = Array.from({ length: 25 }, (_, i) => { const u = i / 24, t = lerp(c0, c1, u), y = top(t) - 0.02, w = ghW(t, u)[0]; return [[sx * (w + 0.016), y - 0.004, zOf(t)], [sx * (w + 0.008), y + 0.012, zOf(t)], [sx * (w - 0.004), y + 0.014, zOf(t)]]; });
        if (u0) body.add(new THREE.Mesh(sheet(seal, sx), m.trim));
      }
    const roofM = md.livery === 4 ? blackOf(S) : paint; // (two-tone: a black roof)
    // (a targa's roof is its lift-out panel, in carbon)
    if (roofR.length > 2) body.add(new THREE.Mesh(loft(roofR), L.roof === "targa" ? m.carbon : roofM));
    // an off-roader's light bar across the roof's front edge: a black bar, four lamps in it
    if (L.offroad) {
      const u = 1 - screenU - 0.03, t = lerp(c0, c1, u), wb = ghW(t, u)[1] * 0.92, yb = roofAt(u) + 0.05;
      const barG = new THREE.Mesh(new THREE.BoxGeometry(wb * 2, 0.07, 0.09), m.trim);
      barG.position.set(0, yb, zOf(t));
      body.add(barG);
      for (let i = 0; i < 4; i++) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12).rotateX(Math.PI / 2), m.lamp);
        lamp.position.set(lerp(-wb * 0.75, wb * 0.75, i / 3), yb, zOf(t) + 0.05);
        body.add(lamp);
      }
    }
    // a roof scoop (a mid-engined car's air for its engine)
    if (md.scoop && !fe) {
      const u = (rearU + 1 - screenU) / 2, t = lerp(c0, c1, u - 0.12), sc = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.6), roofM);
      sc.position.set(0, roofAt(u - 0.12) + 0.05, zOf(t));
      sc.rotation.x = 0.08;
      const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.08), m.trim);
      mouth.position.set(0, roofAt(u - 0.12) + 0.06, zOf(t) + 0.305);
      body.add(sc, mouth);
    }
    // the mirrors, on stalks off the doors at the windscreen's foot
    for (const sx of [-1, 1]) {
      const tm = c1 - 0.025, zm = zOf(tm), [xm, ym] = surf(tm, 0.68, sx);
      const mir = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(0.12, 0.055, 0.075), md.livery === 4 ? blackOf(S) : paint);
      mir.position.set(xm + sx * 0.2, ym + 0.1, zm - 0.02);
      const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.022, 0.035), m.carbon);
      stalk.position.set(xm + sx * 0.1, ym + 0.07, zm);
      stalk.rotation.z = sx * 0.3;
      body.add(mir, stalk);
    }
  } else {
    const tw = c1, zw = zOf(tw), ww = wid(tw) * 0.72, yw = top(tw);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(ww * 2, 0.32), m.screen);
    screen.position.set(0, yw + 0.13, zw - 0.1);
    screen.rotation.x = -1.0;
    body.add(screen);
    for (const sx of [-1, 1]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.16), m.seat);
      seat.position.set(sx * 0.36, top(L.cab) + 0.08, zOf(L.cab) - 0.3);
      seat.rotation.x = -0.28;
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 8, 16, Math.PI), m.carbon);
      hoop.position.set(sx * 0.36, top(c0) + 0.05, zOf(c0) + 0.05);
      // a faired hump behind each headrest
      const hump = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.17, 0.16, 0.55), paint);
      hump.position.set(sx * 0.36, top(c0 - 0.02) - 0.02, zOf(c0) - 0.35);
      body.add(seat, hoop, hump);
    }
    const tub = new THREE.Mesh(new THREE.BoxGeometry(ww * 1.85, 0.06, (c1 - c0) * L.L * 0.95), m.seat);
    tub.position.set(0, top(L.cab) - 0.05, zOf(L.cab));
    body.add(tub);
  }

  // --- the face (front.js): headlight clusters, the fascia's intakes, the splitter, the bonnet's creases and vents --------
  buildFront({ body, paint, m, S, L, md, fe, half, c1, accent: S.accent, surf, zAt, half2, wid, botH });

  // --- the tail's lamps and the bar across it ------------------------------------------------------------------------
  const T = buildTail({ body, paint, m, L, fe, half2, SIDE: [PER[0], SH], zRear }), wTail = surf(0, 0.6)[0];
  // the lens band runs on round each corner to a point, a line of light in it
  for (const sx of [1, -1])
    for (const [y0, y1, len, mat, lift] of [[T.band[0], T.band[1], 0.2, toy("#33060b", { rough: 0.1, metal: 0.15, rimStrength: 0 }), 0.003], [lerp(...T.band, 0.42), lerp(...T.band, 0.62), 0.15, m.tail, 0.006]])
      body.add(new THREE.Mesh(sheet(Array.from({ length: 5 }, (_, i) => Array.from({ length: 9 }, (_, j) => { const k = j / 8, z = zRear + 0.004 + k * len, y = lerp(lerp(y0, y1, i / 4), lerp(y0, y1, 0.82), k * k); return [sx * (skinAt(z, y) + lift), y, z]; })), -sx), mat));

  // --- intakes, vents, skirts, the doors' shut lines -------------------------------------------------------------------------
  decal(tR + 0.08, tF - 0.09, 0.2, 0.3, m.carbon, { nt: 10, nu: 2 }); // the side skirts
  if (!fe && !open) decal(tR + 0.07, tR + 0.07 + Math.min(0.1, (c0 - tR) * 0.8), 0.44, 0.56, m.trim, { nt: 6, nu: 3, lift: 0.004 }); // the side intakes to the engine
  if (fe) decal(tF - 0.065, tF - 0.045, 0.5, 0.62, m.trim, { nt: 2, nu: 3 }); // a front-engined car's gills behind its front wheels
  if (md.scoop && fe) {
    // a bonnet scoop over the engine
    const t = lerp(c1, 1, 0.35), [, ys, zs] = surf(t, 1), sc = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.7), paint);
    sc.position.set(0, ys + 0.03, zs);
    sc.rotation.x = Math.atan2(top(t + 0.03) - top(t - 0.03), L.L * 0.06);
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.05), m.trim);
    mouth.position.set(0, ys + 0.045, zs + 0.352);
    body.add(sc, mouth);
  }
  if (!fe && !open)
    for (let k = 0; k < 6; k++) {
      const t = lerp(0.12, c0 - 0.03, k / 6);
      decal(t, t + 0.006, 0.84, 0.98, m.trim, { nt: 1, nu: 4, lift: 0.005 }); // the engine cover's louvres
    }
  if (!open) for (const td of [c1 - 0.012, lerp(c0, c1, 0.12)]) decal(td, td + 0.0025, 0.3, 0.74, m.trim, { nt: 1, nu: 6, lift: 0.003 }); // the doors' shut lines

  // --- the aero: splitter, diffuser, the wing ------------------------------------------------------------------------
  const finS = new THREE.Shape([[0, 0.115], [0.1, 0.1], [0.6, 0.095], [0.6, 0.11], [0, 0.24]].map(([a, b]) => new THREE.Vector2(a, b)));
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finS, { depth: 0.012, bevelEnabled: false }).translate(0, 0, -0.006).rotateY(-Math.PI / 2), m.carbon);
    fin.position.set(i * wid(0.03) * 0.23, 0, zRear + 0.006);
    body.add(fin);
  }
  const dw = wid(0.03) * 0.8, diff = new THREE.Mesh(sheet(Array.from({ length: 9 }, (_, i) => { const k = i / 8, y = lerp(0.24, 0.105, smooth(k) * 0.5 + k * 0.5); return [-1, -0.5, 0, 0.5, 1].map((f) => [f * dw, y, zRear + 0.006 + k * 0.62]); }), 1), m.well); // (the underbody swept up to the tail)
  body.add(diff);
  const wingW = half * 1.7;
  const wing = (y, chord, thick, plates, necks, z = zRear + 0.3) => {
    // an aerofoil, its middle a little higher, its ends drawn in; plates with rounded corners; tapered uprights
    const mat = L.wing === "huge" ? m.carbon : paint, foil = [[1, 0], [0.9, 0.3], [0.7, 0.62], [0.42, 0.86], [0.18, 0.72], [0.04, 0.34], [0, 0], [0.05, -0.22], [0.25, -0.3], [0.6, -0.16], [0.9, -0.04], [1, 0]];
    const rows = Array.from({ length: 17 }, (_, i) => { const f = i / 8 - 1, e = plates ? 1 : 1 - 0.3 * f ** 8, ch = chord * e; return foil.map(([u, v]) => { const q = (0.5 - u) * ch, up = v * thick * (plates ? 1 : 1 - 0.55 * f ** 8); return [(f * wingW) / 2, y + 0.016 * (1 - f * f) + up + (0.5 - u) * ch * -0.12 * 1.6, z - q * -1]; }); });
    body.add(new THREE.Mesh(sheet(rows, 1), mat));
    if (plates) {
      const pw = chord * 1.3, ph = plates, c = Math.min(pw, ph) * 0.28, sh = new THREE.Shape();
      sh.moveTo(-pw / 2 + c, -ph / 2), sh.lineTo(pw / 2 - c * 1.6, -ph / 2), sh.quadraticCurveTo(pw / 2, -ph / 2, pw / 2, -ph / 2 + c * 1.3), sh.lineTo(pw / 2, ph / 2 - c * 0.5), sh.quadraticCurveTo(pw / 2, ph / 2, pw / 2 - c * 0.5, ph / 2), sh.lineTo(-pw / 2 + c * 2.2, ph / 2 - ph * 0.08), sh.quadraticCurveTo(-pw / 2, ph / 2 - ph * 0.12, -pw / 2, ph / 2 - c * 2), sh.lineTo(-pw / 2, -ph / 2 + c), sh.quadraticCurveTo(-pw / 2, -ph / 2, -pw / 2 + c, -ph / 2);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 6 }).translate(0, 0, -0.004).rotateY(-Math.PI / 2);
      for (const sx of [-1, 1]) { const p = new THREE.Mesh(g, m.carbon); p.position.set((sx * wingW) / 2, y - plates * 0.18, z), body.add(p); }
    }
    for (const sx of [-1, 1]) {
      const h = y - tailH + 0.02;
      if (h < 0.03) continue;
      const n = new THREE.Shape(), d = chord * 0.62;
      n.moveTo(-d / 2, 0), n.lineTo(d / 2, 0), n.quadraticCurveTo(d * 0.3, h * 0.5, d * 0.26, h), n.lineTo(-d * 0.26, h), n.quadraticCurveTo(-d * 0.12, h * 0.5, -d / 2, 0);
      const neck = new THREE.Mesh(new THREE.ExtrudeGeometry(n, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 }).translate(0, 0, -0.005).rotateY(-Math.PI / 2), m.carbon);
      neck.position.set(sx * necks, tailH - 0.02, z + 0.03);
      body.add(neck);
    }
  };
  switch (L.wing) {
    case "active": // flush with the tail
      wing(tailH + 0.035, 0.28, 0.03, 0, wingW * 0.3);
      break;
    case "fixed":
      wing(tailH + 0.24, 0.3, 0.035, 0.14, wingW * 0.3);
      break;
    case "gt": // a big wing on two uprights, endplates
      wing(Math.max(tailH + 0.3, H - 0.02), 0.32, 0.04, 0.22, wingW * 0.33, zRear + 0.32);
      break;
    case "huge": // a track car's: as wide as the car, on swan necks
      wing(H + 0.16, 0.44, 0.045, 0.34, 0.28, zRear + 0.42);
      break;
    case "longtail":
    case "duck": {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.04, L.wing === "duck" ? 0.24 : 0.32), paint);
      lip.position.set(0, tailH + 0.03, zRear + 0.17);
      lip.rotation.x = L.wing === "duck" ? -0.42 : -0.3;
      body.add(lip);
      break;
    }
    case "lip": {
      const lip = new THREE.Mesh(new THREE.BoxGeometry(wingW * 0.9, 0.022, 0.11), m.carbon);
      lip.position.set(0, tailH + 0.012, zRear + 0.09);
      lip.rotation.x = -0.3;
      body.add(lip);
      break;
    }
  }
  if (L.fin) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.26, 1.3), paint);
    fin.position.set(0, deckH + 0.1, zOf(c0) - 0.75);
    body.add(fin);
  }

  // --- the exhausts (none on the electric) ---------------------------------------------------------------------------
  const tip = (x, y, z, r = 0.05) => {
    const e = new THREE.Mesh(turn([[r * 0.8, 0.07], [r * 0.84, -0.076], [r * 0.93, -0.084], [r, -0.076], [r * 1.02, -0.02], [r * 0.94, 0.09]].map(([a, b]) => [a, -b]).reverse(), 28).rotateY(Math.PI / 2), m.exhaust);
    e.position.set(x, y, z);
    const dark = new THREE.Mesh(new THREE.CircleGeometry(r * 0.83, 20).rotateY(Math.PI), m.trim);
    dark.position.set(x, y, z + 0.05);
    body.add(e, dark);
    if (md.flames) {
      // a flame out of the tip on every shift (index.js lights it a moment)
      const f = new THREE.Mesh(flameGeo(r), m.flame);
      f.name = "exFlame";
      f.position.set(x, y, z - 0.08);
      f.visible = false;
      root.add(f);
    }
  };
  const ze = zRear + 0.02, ye = 0.3; // (the tips just out of the fascia)
  switch (L.exhaust) {
    case "centre3":
      for (const dx of [-0.09, 0, 0.09]) tip(dx, ye + 0.06, ze, 0.04);
      break;
    case "hex":
      for (const dx of [-0.08, 0, 0.08]) for (const dy of [0, 0.08]) tip(dx, ye + dy, ze, 0.035);
      break;
    case "centre1":
      tip(0, ye, ze, 0.08);
      break;
    case "high2":
      for (const sx of [-1, 1]) tip(sx * 0.12, lerp(...T.band, 0.5), ze - 0.02, 0.05);
      break;
    case "twin":
      for (const sx of [-1, 1]) tip(sx * (half - 0.36), T.foot + 0.085, ze, 0.052);
      break;
    case "quad":
      for (const sx of [-1, 1]) for (const dx of [0, 0.12]) tip(sx * (half - 0.32 - dx), T.foot + 0.085, ze, 0.046);
      break;
  }

  // --- the livery: twin stripes nose to tail, a stripe down each side, race numbers ---------------------------------------
  const liv = toy(S.accent, { rough: 0.28, metal: 0.35, rimStrength: 0.04, name: "CarLivery" });
  const yAt = (t, x) => {
    // the body's top at x across (straight lines, whatever the section's sampling)
    const hp = half2(t);
    for (let i = hp.length - 1; i > 0; i--) if (hp[i - 1][0] >= x && hp[i][0] <= x) return lerp(hp[i][1], hp[i - 1][1], (x - hp[i][0]) / (hp[i - 1][0] - hp[i][0] || 1));
    return top(t);
  };
  /** A sticker laid on the bonnet round t0 (its top toward the windscreen): on the curve under it, a few mm up. */
  const onBonnet = (mesh, t0, lift = 0.007) => {
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i)), t = t0 - pos.getY(i) / L.L, y = yAt(t, x);
      pos.setXYZ(i, pos.getX(i), y + lift, zAt(t, x, y));
    }
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
    return mesh;
  };
  if (md.livery === 1)
    for (const sx of [-1, 1]) {
      const strips = [];
      const run = (t0, t1, yFn, n = 16) => {
        const pts = [];
        for (let i = 0; i <= n; i++) {
          const t = lerp(t0, t1, i / n), ya = yFn(t, 0.075), yb = yFn(t, 0.175);
          pts.push([[sx * 0.075, ya + 0.006, zAt(t, 0.075, ya)], [sx * 0.175, yb + 0.006, zAt(t, 0.175, yb)]]);
        }
        strips.push(pts);
      };
      run(c1 + 0.004, duct ? duct - 0.008 : 0.975, yAt); // (to the bonnet's duct, if it has one)
      if (!open) run(lerp(c0, c1, rearU), lerp(c0, c1, 1 - screenU), (t) => roofAt((t - c0) / (c1 - c0)) + 0.01, 10);
      run(0.03, c0 - 0.01, yAt, 10);
      for (const pts of strips) {
        const g = new THREE.BufferGeometry(), pos = [], idx = [];
        pts.forEach(([a, b]) => pos.push(...a, ...b));
        for (let i = 0; i < pts.length - 1; i++) sx > 0 ? idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3) : idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        body.add(new THREE.Mesh(g, liv));
      }
    }
  if (md.livery === 2) decal(0.06, 0.94, 0.395, 0.43, liv, { nt: 24, nu: 1, lift: 0.004 }); // a stripe down each side at the waist
  if (md.livery === 3) {
    const pm = plateMat(md.number, S.accent);
    if (pm) {
      for (const sx of [-1, 1]) {
        onSide(pm, 0.4, 0.4, zOf(lerp(c0, c1, 0.42)), 0.56, sx);
      }
      body.add(onBonnet(new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4, 8, 8), pm), lerp(c1, 1, 0.5), 0.01));
    }
  }

  // --- the Send badges: the mark on the nose and the tail, SEND on the doors ---------------------------------------------
  const bm = brandMats();
  if (bm) {
    const tn = duct ? duct - 0.03 : 0.93; // (behind the bonnet's duct)
    const mk = sticker(bm.mark, 0.2, 0.2);
    if (mk) {
      mk.geometry.dispose();
      mk.geometry = new THREE.PlaneGeometry(0.2, 0.2, 6, 6);
      mk.name = "bonnetMark";
      body.add(onBonnet(mk, tn));
    }
    const mr = sticker(bm.mark, 0.1, 0.1);
    if (mr) {
      mr.position.set(...T.plate);
      mr.rotation.y = Math.PI;
      body.add(mr);
    }
    for (const sx of [-1, 1]) {
      const td = lerp(c0, c1, 0.55), wd = sticker(bm.word, 0.5, 0.12);
      if (!wd) continue;
      onSide(wd.material, 0.46, 0.11, zOf(md.livery === 3 ? lerp(c0, c1, 0.86) : td), md.livery === 3 ? 0.6 : 0.56, sx);
    }
  }

  // --- the wheels (wheel.js): tire, rim, disc, calliper (the fronts on a steering knuckle) -----------------------------------------
  const tw = half - 0.21; // the track's half (to the tires' middles)
  const rimHex = RIM_COLORS[md.rimColor] ?? S.accent, rimMat = toy(rimHex, { rough: 0.24, metal: md.rimColor === 1 || md.rimColor === 4 ? 0.6 : 0.95, rimStrength: 0.05 });
  const style = WHEEL_IDS[md.wheels] ?? L.rim;
  const wheelMats = { tire: m.tire, band: m.band, rim: rimMat, silver: m.rimSilver, dark: m.rimDark, barrel: m.barrel, cover: rimMat, accent: toy(S.accent, { rough: 0.3, rimStrength: 0 }), disc: m.disc, hole: m.hole };
  // the arches' lips: a rolled edge, or a widebody's flare standing out over the tire
  for (const [za, ra, r] of [[zF, archF, rF], [zR, archR, rR]]) {
    const n = 28, sec = wide ? [[0.115, -0.004], [0.09, 0.016], [0.055, 0.046], [0.02, 0.056], [0.002, 0.052], [-0.006, 0.04], [-0.006, -0.05]] : [[0.03, -0.002], [0.016, 0.008], [0.002, 0.009], [-0.004, 0.004], [-0.004, -0.03]];
    for (const sx of [1, -1]) {
      const rows = [];
      for (let i = 0; i <= n; i++) {
        const a = lerp(-0.16, Math.PI + 0.16, i / n), c = Math.cos(a), s = Math.sin(a), k = 0.45 + 0.55 * smooth(Math.min(1, Math.min(i, n - i) / 7)), xs = skinAt(za + c * (ra + sec[0][0]), r + s * (ra + sec[0][0]));
        rows.push(sec.map(([dr, o]) => { const y = Math.max(0.15, r + s * (ra + dr)); return [sx * (xs + o * (o > 0 ? k : 1)), y, za + c * (ra + dr)]; }));
      }
      body.add(new THREE.Mesh(sheet(rows, -sx), paint));
    }
  }
  for (const [name, z, r, front] of [["FL", zF, rF, true], ["FR", zF, rF, true], ["RL", zR, rR, false], ["RR", zR, rR, false]]) {
    const sx = name.endsWith("L") ? 1 : -1;
    const knuckle = new THREE.Group();
    knuckle.name = `s${name}`;
    knuckle.position.set(sx * tw, r, z);
    const w = buildWheel(r, (front ? 0.27 : 0.33) + wide * 0.8, sx, style, wheelMats);
    w.name = `w${name}`;
    knuckle.add(w);
    // the calliper doesn't turn with the wheel (it's part of the body: one draw call fewer a wheel)
    const cal = buildCalliper(r, (front ? 0.27 : 0.33) + wide * 0.8, sx, toy(S.accent, { rough: 0.35, rimStrength: 0 }));
    cal.position.set(sx * tw, r, z);
    body.add(cal);
    root.add(knuckle);
  }

  // --- neon: underglow and the tail's rockets -------------------------------------------------------------------------
  if (GLOWS[md.glow]) underglow(root, { w: half * 1.9, l: L.wb * 0.82, y: 0.1, z: (zF + zR) / 2, color: GLOWS[md.glow], poolW: L.W * 1.7, poolL: L.L * 1.25 });
  const rk = rocketPair({ x: wTail * 0.62, y: 0.32, z: zRear + 0.05, len: 0.45, r: 0.065, tint: S.accent }); // (set into the tail: their nozzles in its fascia)
  for (const p of rk.children) if (p.isMesh && p.geometry?.type === "BoxGeometry") p.visible = false; // (no pylons: they sit in the tail)
  body.add(rk);
  // the headlights' beam on the road ahead (night only: neon.js's pool material, white)
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(9, 24).rotateX(-Math.PI / 2), beamMat());
  beam.position.set(0, 0.1, zFront + 12);
  beam.name = "beam";
  beam.renderOrder = 2;
  root.add(beam);
  // a few draw calls a car: the body's parts baked into one mesh a material, each wheel's too (the rockets' fire, the
  // stickers and the neon pool stay as they are)
  body.position.y = (L.lift ?? 0) - drop; // (a street kit sits lower on its wheels; an off-roader higher)
  if (!baked) return root;
  bake(body, [paint, glassM]);
  if (root.getObjectByName("neon")) bake(root.getObjectByName("neon"));
  for (const n of ["wFL", "wFR", "wRL", "wRR"]) bake(root.getObjectByName(n), []);
  root.traverse((o) => {
    if (o.isMesh && o.material !== m.glass && !o.material?.transparent) o.castShadow = true;
  });
  return root;
}

/** Its roughness and metal from each corner (aFinish): rubber, chrome and carbon in one draw. */
function finished(m) {
  const was = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    was(sh, r);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aFinish; varying vec2 vFinish;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = aFinish;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vFinish;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;");
  };
  m.customProgramCacheKey = () => "carFinish1";
  return m;
}
let FLAT = null;
const flatMats = () =>
  (FLAT ??= {
    std: finished(toy("#ffffff", { vertexColors: true, rough: 0.42, metal: 0.5, rimStrength: 0.03, name: "CarParts" })),
    both: finished(toy("#ffffff", { vertexColors: true, rough: 0.42, metal: 0.5, rimStrength: 0.03, name: "CarPartsBoth", side: THREE.DoubleSide })), // (open shells: the wheel wells, exhaust tips, rim barrels)
    neon: Object.assign(new THREE.MeshBasicMaterial({ vertexColors: true }), { name: "Neon_carLights" }),
  });
/**
 * Merges a group's meshes (its own frame) into one a material; keeps fire (rocket.js), anything mapped or see-through.
 * With `keep` (the materials kept as they are), everything else is flattened into two: the lit parts in their colours
 * (vertex colours on one standard material, and one drawn from both sides for open shells) and the lights (on one unlit
 * one, HDR).
 */
function bake(group, keep = null) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), mtx = new THREE.Matrix4();
  const byMat = new Map(), drop = [];
  group.traverse((o) => {
    if (!o.isMesh || o.material.map || o.material.transparent) return;
    for (let p = o; p && p !== group; p = p.parent) if (/^fire/.test(p.name)) return;
    mtx.multiplyMatrices(inv, o.matrixWorld);
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : new THREE.BufferGeometry().copy(o.geometry)).applyMatrix4(mtx); // (a plain copy: a cut shape's clone() builds a default one first)
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    let key = o.material;
    if (keep && !keep.includes(o.material)) {
      key = o.material.isMeshBasicMaterial ? flatMats().neon : o.material.side === THREE.DoubleSide ? flatMats().both : flatMats().std;
      const c = o.material.color, n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) (col[i * 3] = c.r), (col[i * 3 + 1] = c.g), (col[i * 3 + 2] = c.b);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      if (!o.material.isMeshBasicMaterial) { const f = new Float32Array(n * 2); for (let i = 0; i < n; i++) (f[i * 2] = o.material.roughness ?? 0.5), (f[i * 2 + 1] = o.material.metalness ?? 0); g.setAttribute("aFinish", new THREE.BufferAttribute(f, 2)); }
    }
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push(g);
    drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  // (groups left empty go too, but not the rockets' fire groups' parents)
  const empty = [];
  group.traverse((o) => o !== group && !o.isMesh && !o.children.length && !/^fire/.test(o.name) && empty.push(o));
  for (const o of empty) o.parent?.remove(o);
  for (const [mat, gs] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(gs, false), mat);
    mesh.name = `baked-${mat.name}`;
    group.add(mesh);
  }
}
