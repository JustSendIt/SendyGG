// Send Royale's guns as geometry: every gun in the arsenal built from its real-world parts (a receiver with its
// ejection port, a rail, iron sights or an optic with glass, a barrel with its front sight post or brake, a vented
// handguard, a trigger in its guard, a raked pistol grip, a curved box magazine, a drum or a belt box, a revolver's
// cylinder, a pump's fore-end, side-by-side barrels, a bolt handle, a launcher's tube) in Sendy's toy finish: chamfered,
// extruded and turned shapes with creased normals (soft edges, crisp corners), lime accents, the rarity a band round the
// gun. Real-world shapes and proportions, never a maker's or a model's name. Pure geometry (no materials, no DOM):
// guns3d.js dresses it; the tests build every gun in Node.
//
//   gunRecipe(id)   (cached) {
//                     paint      the parts a wrap covers, light tone (receiver/upper, handguard...): positions + normals
//                     paint2     the parts a wrap covers, dark tone (stock, grip, fore-end...), or null
//                     detail     the rest, vertex-colored (barrel, magazine, sights, bolt, trigger, glass, lime accents)
//                     band       the rarity band (guns3d colors it, or lights it for epic and legendary)
//                     stickers   [{ x, y, z, w, h }]: SEND decals, one on each side (at +x and -x)
//                     muzzle     [x, y, z]; barrelEnd: the barrel's (or the bolt's) front z; ahead: m a loaded round
//                                sticks out past the muzzle (a rocket's warhead)
//                     mag        { mid, top, from, to }: its magazine's middle, its top (where it goes in), and which of
//                                detail's points it is (yours comes out by hand in VR: gunhands.js); null: loaded by the round
//                     box, length, tris }
//   wrapUnits(id)   how much bigger the paint is drawn (guns3d shrinks its mesh back), so a wrap's tiles read on a gun
//   GUN_TONES       the paint's own two colors (unwrapped)
//
// Meters; the grip at the origin, the muzzle forward along +z, y up, +x the gun's left (the ejection port, the bolt
// handle and the forward assist on its right, -x).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GUNS } from "./arsenal.js";
import { PAL, paint } from "../mats.js";

/** The two paint tones (a wrap's skin replaces both). */
export const GUN_TONES = { light: "#eef0ea", dark: "#2c3037" };
const C = {
  metal: "#2b2e34", // barrels, magazines, the action
  black: "#16181c", // rails, sights, optics
  steel: "#8d95a1", // bright steel: a revolver's cylinder, bolts, a broadhead
  port: "#08090b", // what's dark inside: ports, vents, bores, chambers
  lens: "#5fd8ff", // glass
  eye: "#1d3a48", // an eyepiece's glass (seen from behind)
  lime: PAL.acid, // the Send accents: triggers, base plates, front posts, turret caps, the bolt's knob
  brass: "#d6a640",
  smoke: "#4d5a64", // a smoked see-through magazine
  panel: "#555c66", // a grip's stippled panels
  string: "#eef0ea",
};

// ---- shapes --------------------------------------------------------------------------------------------------------
const v2 = (pts) => pts.map(([a, b]) => new THREE.Vector2(a, b));

/** Non-indexed, its position only (every part merges alike). */
function flat(g) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== "position") n.deleteAttribute(k);
  n.clearGroups();
  return n;
}

/**
 * Normals that round what was chamfered or turned and keep real corners crisp: each corner takes the faces round it
 * that lie within `angle` of its own face, weighted by their areas (so a thin chamfer bends the light, a big flat face
 * stays flat). Positions are matched to 0.05 mm (three's own toCreasedNormals matches to 1 cm: too coarse for a gun).
 */
function creased(g, angle = 0.87) {
  const p = g.attributes.position.array, nf = p.length / 9, cos = Math.cos(angle);
  const fa = new Float64Array(nf * 3), fu = new Float64Array(nf * 3);
  for (let f = 0; f < nf; f++) {
    const o = f * 9, bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const ux = p[o + 6] - bx, uy = p[o + 7] - by, uz = p[o + 8] - bz, vx = p[o] - bx, vy = p[o + 1] - by, vz = p[o + 2] - bz;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    fa[f * 3] = nx;
    fa[f * 3 + 1] = ny;
    fa[f * 3 + 2] = nz;
    if (L > 1e-14) (fu[f * 3] = nx / L), (fu[f * 3 + 1] = ny / L), (fu[f * 3 + 2] = nz / L);
  }
  const ids = new Map(), round = [], vid = new Int32Array(nf * 3);
  for (let i = 0; i < nf * 3; i++) {
    const k = `${Math.round(p[i * 3] * 2e4)},${Math.round(p[i * 3 + 1] * 2e4)},${Math.round(p[i * 3 + 2] * 2e4)}`;
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = round.length)), round.push([]);
    vid[i] = id;
    round[id].push((i / 3) | 0);
  }
  const out = new Float32Array(nf * 9);
  for (let i = 0; i < nf * 3; i++) {
    const f = (i / 3) | 0;
    let sx = 0, sy = 0, sz = 0;
    for (const h of round[vid[i]]) if (fu[f * 3] * fu[h * 3] + fu[f * 3 + 1] * fu[h * 3 + 1] + fu[f * 3 + 2] * fu[h * 3 + 2] >= cos) (sx += fa[h * 3]), (sy += fa[h * 3 + 1]), (sz += fa[h * 3 + 2]);
    let L = Math.hypot(sx, sy, sz);
    if (L < 1e-14) (sx = fu[f * 3]), (sy = fu[f * 3 + 1]), (sz = fu[f * 3 + 2]), (L = Math.hypot(sx, sy, sz));
    if (L < 1e-9) (sx = 0), (sy = 1), (sz = 0), (L = 1); // (a degenerate sliver: any normal, never NaN)
    out[i * 3] = sx / L;
    out[i * 3 + 1] = sy / L;
    out[i * 3 + 2] = sz / L;
  }
  g.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return g;
}
const fin = (g) => creased(flat(g));

/** A side profile [[z, y], ...] cut out w across x (centered on x), its edges chamfered b; holes cut right through. */
function side(profile, w, { b = 0.002, x = 0, holes = [], seg = 1 } = {}) {
  const s = new THREE.Shape(v2(profile));
  for (const h of holes) s.holes.push(new THREE.Path(v2(h)));
  b = Math.min(b, w * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, w - 2 * b), steps: 1, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 2 });
  g.rotateY(-Math.PI / 2); // (the shape's x runs along z; the cut along -x)
  return g.translate(x + w / 2 - b, 0, 0);
}
/** A section [[x, y], ...] run along z from z0 to z1 (centered at x, y), its ends chamfered b. */
function prism(section, z0, z1, { b = 0.002, x = 0, y = 0, holes = [], seg = 1 } = {}) {
  const s = new THREE.Shape(v2(section));
  for (const h of holes) s.holes.push(new THREE.Path(v2(h)));
  b = Math.min(b, (z1 - z0) * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, z1 - z0 - 2 * b), steps: 1, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 2 });
  return g.translate(x, y, z0 + b);
}
/**
 * Turned: a profile [[r, a], ...] (a along the axis, rising; start and end on the axis to close it) round axis z (at
 * x, y), x (at y, z) or y (at x, z). flat: a facet faces each side and the top (for decals laid on them).
 */
function lathe(prof, { seg = 12, axis = "z", x = 0, y = 0, z = 0, flat: fl = false } = {}) {
  const step = (Math.PI * 2) / seg, phase = fl ? (((Math.PI / 2 - Math.PI / seg) % step) + step) % step : 0;
  const g = new THREE.LatheGeometry(v2(prof.map(([r, a]) => [Math.max(0, r), a])), seg, phase);
  if (axis === "z") return g.rotateX(Math.PI / 2).translate(x, y, 0);
  if (axis === "x") return g.rotateZ(-Math.PI / 2).translate(0, y, z);
  return g.translate(x, 0, z);
}
/** A tube r round along the points [[x, y, z], ...]. */
function bend(pts, r, { radial = 6, n = 10 } = {}) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), n, r, radial, false);
}
/** A rounded rectangle's outline, w by h about (cx, cy), corners of radius r in n steps. */
function rr(w, h, r, n = 2, cx = 0, cy = 0) {
  r = Math.min(r, w / 2, h / 2);
  if (r <= 1e-6 || n < 1) return [[cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2], [cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2]];
  const pts = [], hw = w / 2 - r, hh = h / 2 - r;
  for (const [x, y, a0] of [[hw, hh, 0], [-hw, hh, Math.PI / 2], [-hw, -hh, Math.PI], [hw, -hh, Math.PI * 1.5]]) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      pts.push([cx + x + r * Math.cos(a), cy + y + r * Math.sin(a)]);
    }
  }
  return pts;
}
/** A box w (x) by h (y) by l (z) at x, y, z, its long edges rounded r (and its ends too, unless it's a nub under 1.5 cm). */
const rbox = (w, h, l, x, y, z, r = 0.003) => prism(rr(w, h, r, 1), z - l / 2, z + l / 2, { b: Math.max(w, h, l) < 0.015 ? 0 : Math.min(r, l * 0.25), x, y });
/** A flat decal on a flank, an outline [[z, y], ...] laid at x (facing +x if x > 0, -x if not). */
function decalX(outline, x) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(v2(x > 0 ? outline.map(([z, y]) => [-z, y]) : outline)), 2);
  return g.rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2).translate(x, 0, 0);
}
/** A flat decal on a top face, an outline [[x, z], ...] laid at y, facing up. */
function decalY(outline, y) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(v2(outline.map(([x, z]) => [x, -z]))), 2);
  return g.rotateX(-Math.PI / 2).translate(0, y, 0);
}
/** A disc r at (x, y, z), facing +z (dir 1) or -z (-1). */
function disc(r, x, y, z, dir = 1, seg = 10) {
  const g = new THREE.CircleGeometry(r, seg);
  if (dir < 0) g.rotateY(Math.PI);
  return g.translate(x, y, z);
}
/** The same decal on both flanks (at +x and -x). */
const flanks = (K, outline, x, c) => [1, -1].forEach((s) => K.D(decalX(outline, s * x), c));

// ---- the kit a gun is gathered in ------------------------------------------------------------------------------------
function kit() {
  const P = { A: [], B: [], D: [], band: [] };
  const K = {
    P,
    stickers: [],
    mag: null, // [mid, top, the first and the last of P.D it is]
    muzzle: null,
    barrelEnd: -Infinity,
    ahead: 0,
    /** A part in paint ("A" light, "B" dark: the wrap covers it) or in a detail color. */
    put(tone, g) {
      if (!g) return g;
      if (tone === "A" || tone === "B") P[tone].push(fin(g));
      else P.D.push(paint(fin(g), tone));
      return g;
    },
    D: (g, c) => K.put(c, g),
    /** A barrel's (or a bolt's) part: its front is the gun's barrel end. */
    barrel(g, c = C.metal) {
      g.computeBoundingBox();
      K.barrelEnd = Math.max(K.barrelEnd, g.boundingBox.max.z);
      return K.put(c, g);
    },
    band: (g) => P.band.push(fin(g)),
    /** The SEND sticker at (z, y) on both flanks, x out from the middle. */
    sticker: (x, y, z, w, h) => K.stickers.push({ x, y, z, w, h }),
  };
  return K;
}

// ---- parts ------------------------------------------------------------------------------------------------------------
/** A raked pistol grip about the origin: its top at y top (up into the receiver), h long, d deep, w wide; finger bumps. */
function grip(K, { top = 0.022, h = 0.1, d = 0.034, w = 0.03, rake = 0.33, z = 0, tone = "B", grooves = true } = {}) {
  const t = Math.tan(rake), mid = top - h / 2, bot = top - h;
  const zc = (y) => z + (y - mid) * t;
  const P = [[zc(top) + d / 2, top]];
  if (grooves) for (let i = 1; i <= 3; i++) {
    const y = top - (i * h) / 4.3;
    P.push([zc(y + 0.009) + d / 2 + 0.003, y + 0.009], [zc(y) + d / 2 - 0.001, y]);
  }
  P.push([zc(bot + 0.008) + d / 2 - 0.001, bot + 0.008], [zc(bot) + d / 2 - 0.007, bot], [zc(bot) - d / 2 + 0.005, bot - 0.001], [zc(bot + 0.007) - d / 2 - 0.001, bot + 0.007]);
  P.push([zc(top - 0.025) - d / 2 - 0.003, top - 0.025], [zc(top) - d / 2 + 0.002, top]);
  K.put(tone, side(P, w, { b: 0.0045 }));
  return { bot, back: zc(bot) - d / 2, front: zc(bot) + d / 2 };
}
/** A trigger guard under the receiver (its bottom at y top) from z0 (at the grip) to z1; a lime trigger (two: two). */
function guard(K, z0, z1, top, { drop = 0.026, r = 0.0032, tone = C.metal, two = false } = {}) {
  K.D(bend([[0, top + 0.003, z0], [0, top - drop * 0.7, z0 + 0.003], [0, top - drop, z0 + (z1 - z0) * 0.3], [0, top - drop * 0.94, z1 - 0.01], [0, top - drop * 0.35, z1 - 0.001], [0, top + 0.003, z1]], r, { radial: 5, n: 9 }), tone);
  const tz = z0 + (z1 - z0) * 0.5;
  for (const dz of two ? [-0.009, 0.009] : [0]) K.D(bend([[0, top + 0.003, tz + 0.002 + dz], [0, top - drop * 0.42, tz + 0.004 + dz], [0, top - drop * 0.74, tz - 0.004 + dz]], 0.0027, { radial: 4, n: 5 }), C.lime);
}
/** A rail on a top at y from z0 to z1: its base and its teeth. Returns the teeth's top. */
function rail(K, z0, z1, y, { w = 0.021, pitch = 0.014 } = {}) {
  K.D(rbox(w, 0.0045, z1 - z0, 0, y + 0.002, (z0 + z1) / 2, 0.0015), C.black);
  const n = Math.max(1, Math.floor((z1 - z0) / pitch)), t0 = y + 0.004, t1 = y + 0.0085, P = [[z0, y + 0.002], [z1, y + 0.002], [z1, t0]];
  for (let i = n - 1; i >= 0; i--) {
    const a = z0 + i * pitch + pitch * 0.2, b = a + pitch * 0.58;
    P.push([b, t0], [b, t1], [a, t1], [a, t0]);
  }
  P.push([z0, t0]);
  K.D(side(P, w - 0.003, { b: 0 }), C.black);
  return t1;
}
/** Slots along both flanks (at +-x) from z0 to z1: n of them, each len by h, at height y. */
function vents(K, n, z0, z1, y, len, h, x) {
  const step = (z1 - z0) / n;
  for (let i = 0; i < n; i++) flanks(K, rr(len, h, h / 2, 2, z0 + step * (i + 0.5), y), x + 0.0007, C.port);
}
/** A barrel from z0 to z1 (radius r, tapering to r * taper) at height by. */
const barrel = (K, z0, z1, by, r, { taper = 1, x = 0, seg = 10 } = {}) => K.barrel(lathe([[0, z0], [r, z0], [r, z0 + 0.003], [r * taper, z1], [0, z1]], { seg, x, y: by }));
/** What's on the muzzle from z (the barrel's radius r, at by): sets the muzzle at its front, its bore dark. */
function device(K, kind, z, by, r, { x = 0, bore = r * 0.55 } = {}) {
  let end = z;
  if (kind === "bird") {
    // a birdcage flash hider: eight-sided, slotted round its front
    const R = r * 1.5, L = 0.045;
    end = z + L;
    K.barrel(lathe([[0, z], [R * 0.86, z], [R, z + 0.004], [R, end - 0.002], [R * 0.9, end], [0, end]], { seg: 8, y: by, flat: true }));
    const f = R * Math.cos(Math.PI / 8) + 0.0006;
    flanks(K, rr(0.022, R * 0.42, R * 0.2, 2, z + L * 0.6, by), f, C.port);
    K.D(decalY(rr(R * 0.42, 0.022, R * 0.2, 2, 0, z + L * 0.6), by + f), C.port);
  } else if (kind === "slant") {
    // a slant compensator: its vent up top
    const R = r * 1.4, L = 0.04;
    end = z + L;
    K.barrel(lathe([[0, z], [R, z], [R, end - 0.003], [R * 0.85, end], [0, end]], { seg: 8, y: by, flat: true }));
    K.D(decalY(rr(R * 0.8, 0.016, R * 0.38, 2, 0, z + L * 0.55), by + R * Math.cos(Math.PI / 8) + 0.0006), C.port);
  } else if (kind === "brake" || kind === "bigbrake") {
    // a muzzle brake, flat sided: ports cut through each flank (three, or two big ones on the heavy's)
    const big = kind === "bigbrake", W = big ? 0.064 : r * 2.7, H = big ? 0.04 : r * 2.4, L = big ? 0.085 : 0.05;
    end = z + L;
    K.barrel(prism(rr(W, H, H * 0.3, 2), z, end, { y: by, b: 0.003 }));
    const n = big ? 2 : 3;
    for (let i = 0; i < n; i++) flanks(K, rr(big ? 0.024 : 0.0095, H * 0.62, 0.002, 1, z + 0.008 + (L - 0.016) * ((i + 0.5) / n), by), W / 2 + 0.0006, C.port);
    if (big) K.D(decalY(rr(W * 0.5, 0.014, 0.004, 1, 0, z + L * 0.75), by + H / 2 + 0.0006), C.port);
  } else if (kind === "can") {
    // a suppressor: a fat can, rounded ends, a lime ring near its front
    const R = 0.02, L = 0.15;
    end = z + L;
    K.barrel(lathe([[0, z], [R * 0.7, z], [R, z + 0.012], [R, end - 0.01], [R * 0.82, end], [0, end]], { seg: 14 }).translate(0, by, 0));
    K.D(lathe([[R + 0.0006, end - 0.03], [R + 0.0006, end - 0.022]], { seg: 14, y: by }), C.lime);
  }
  K.muzzle = [x, by, end];
  K.D(disc(bore, x, by, end + 0.0006), C.port);
  return end;
}
/** A front sight: a base on the barrel at z, an A-frame (cut through) up h, a lime post; ears: guards either side. */
function frontPost(K, z, by, h, { ears = false } = {}) {
  K.D(side([[z - 0.016, by - 0.013], [z + 0.016, by - 0.013], [z + 0.013, by + 0.011], [z + 0.005, by + h], [z - 0.005, by + h], [z - 0.011, by + 0.011]], 0.017, { b: 0.001, holes: h > 0.04 ? [[[z - 0.006, by + 0.017], [z + 0.007, by + 0.017], [z + 0.002, by + h - 0.012], [z - 0.002, by + h - 0.012]]] : [] }), C.metal);
  K.D(rbox(0.003, 0.011, 0.003, 0, by + h + 0.005, z, 0.001), C.lime);
  if (ears) for (const s of [-1, 1]) K.D(side([[z - 0.007, by + h - 0.004], [z + 0.007, by + h - 0.004], [z + 0.005, by + h + 0.012], [z - 0.005, by + h + 0.012]], 0.003, { b: 0.0008, x: s * 0.008 }), C.metal);
}
/** A rear peep sight at z on a top at y (a flip-up's aperture). */
function peep(K, z, y) {
  K.D(prism(rr(0.019, 0.017, 0.004, 1), z - 0.003, z + 0.003, { y: y + 0.0085, b: 0.001, holes: [rr(0.006, 0.006, 0.003, 2, 0, 0.002)] }), C.black);
  K.D(rbox(0.02, 0.004, 0.016, 0, y + 0.002, z, 0.0012), C.black);
}
/** A red dot sight on a top at y, centered at z: its mount, the tube, glass both ends, a lime dot, a lime battery cap. */
function redDot(K, z, y, { r = 0.0155, l = 0.05 } = {}) {
  K.D(rbox(0.022, 0.012, 0.032, 0, y + 0.006, z, 0.002), C.black);
  const cy = y + 0.011 + r, a = z - l / 2, b = z + l / 2;
  K.sight = cy; // (the dot's height: guns3d.js lines it up with your eye, aimed)
  K.D(lathe([[0, a], [r * 0.9, a], [r, a + 0.004], [r, b - 0.004], [r * 1.1, b], [r * 0.84, b], [r * 0.84, b - 0.003], [0, b - 0.003]], { seg: 12, y: cy }), C.black);
  K.D(disc(r * 0.82, 0, cy, b - 0.0025), C.lens);
  K.D(disc(r * 0.8, 0, cy, a - 0.0006, -1), C.eye);
  K.D(disc(0.0016, 0, cy, a - 0.0011, -1, 6), C.lime);
  K.D(lathe([[0, r - 0.001], [0.0065, r - 0.001], [0.0065, r + 0.006], [0, r + 0.006]], { axis: "x", y: cy, z, seg: 8 }), C.lime);
}
/** A holographic sight on a top at y, centered at z: a box, a hooded window (glass, a lime ring), its buttons. */
function holo(K, z, y) {
  K.D(rbox(0.03, 0.012, 0.062, 0, y + 0.006, z, 0.003), C.black);
  const cy = y + 0.027;
  K.sight = cy;
  K.D(prism(rr(0.034, 0.03, 0.005, 2), z - 0.012, z + 0.026, { y: cy, b: 0.001, holes: [rr(0.026, 0.021, 0.003, 1)] }), C.black);
  const glass = (gz, dir, c) => K.D(new THREE.CircleGeometry(0.0118, 12).scale(1, 0.82, 1).rotateY(dir < 0 ? Math.PI : 0).translate(0, cy, gz), c);
  glass(z + 0.002, 1, C.lens);
  glass(z + 0.001, -1, C.eye);
  K.D(lathe([[0.0038, z + 0.0004], [0.005, z + 0.0004]], { seg: 10, y: cy }), C.lime);
  for (const dz of [-0.026, -0.018]) K.D(rbox(0.006, 0.004, 0.006, 0, y + 0.0135, z + dz, 0.0015), C.lime);
}
/** A prism sight on a top at y, centered at z: its housing, the objective, a lime fiber on top. */
function prismSight(K, z, y) {
  K.sight = y + 0.022;
  K.D(side([[z - 0.05, y], [z + 0.04, y], [z + 0.046, y + 0.012], [z + 0.046, y + 0.04], [z - 0.03, y + 0.043], [z - 0.05, y + 0.032]], 0.032, { b: 0.004 }), C.black);
  K.D(lathe([[0, z + 0.03], [0.017, z + 0.03], [0.018, z + 0.072], [0.0145, z + 0.075], [0.0145, z + 0.071], [0, z + 0.071]], { seg: 12, y: y + 0.026 }), C.black);
  K.D(disc(0.0142, 0, y + 0.026, z + 0.0715), C.lens);
  K.D(disc(0.011, 0, y + 0.02, z - 0.0506, -1, 10), C.eye);
  K.D(rbox(0.005, 0.0035, 0.05, 0, y + 0.0445, z - 0.004, 0.0012), C.lime);
}
/** A scope from z0 (its eyepiece) to z1 (its objective) on a top at y, its tube h above: turrets with lime caps, glass, rings at `rings`. */
function scope(K, z0, z1, y, { rt = 0.0125, ro = 0.025, re = 0.018, h = 0.03, rings = null } = {}) {
  const cy = y + h, m = (z0 + z1) / 2;
  K.sight = cy;
  K.D(lathe([[0, z0], [re * 0.9, z0], [re, z0 + 0.004], [re, z0 + 0.045], [rt, z0 + 0.075], [rt, m - 0.022], [rt * 1.35, m - 0.018], [rt * 1.35, m + 0.018], [rt, m + 0.022], [rt, z1 - 0.075], [ro, z1 - 0.032], [ro, z1 - 0.002], [ro * 0.9, z1], [ro * 0.86, z1 - 0.004], [0, z1 - 0.004]], { seg: 10, y: cy }), C.black);
  K.D(disc(ro * 0.85, 0, cy, z1 - 0.0034, 1, 12), C.lens);
  K.D(disc(re * 0.82, 0, cy, z0 - 0.0006, -1, 10), C.eye);
  const top = cy + rt * 1.3;
  K.D(lathe([[0, top - 0.004], [0.0085, top - 0.004], [0.0085, top + 0.01], [0, top + 0.01]], { axis: "y", z: m, seg: 6 }), C.black);
  K.D(lathe([[0, top + 0.0099], [0.0078, top + 0.0099], [0.0078, top + 0.0125], [0, top + 0.0125]], { axis: "y", z: m, seg: 6 }), C.lime);
  const rx = -(rt * 1.3);
  K.D(lathe([[0, rx - 0.01], [0.0085, rx - 0.01], [0.0085, rx + 0.004], [0, rx + 0.004]], { axis: "x", y: cy, z: m, seg: 6 }), C.black);
  K.D(lathe([[0, rx - 0.0125], [0.0078, rx - 0.0125], [0.0078, rx - 0.0099], [0, rx - 0.0099]], { axis: "x", y: cy, z: m, seg: 6 }), C.lime);
  for (const rz of rings ?? [z0 + 0.088, z1 - 0.095]) K.D(rbox(0.018, h, 0.014, 0, y + h / 2 - 0.001, rz, 0.003), C.black);
}
/** A box magazine down from its top (z its middle, y top), len long, d deep, w wide, curving forward by `curve` (rad). */
function boxMag(K, { z, top, len, d, w = 0.024, curve = 0.25, tone = C.metal, plate = C.lime, n = 5 }) {
  const first = K.P.D.length;
  const F = [], Bk = [];
  let cz = z, cy = top, a = 0;
  for (let i = 0; i <= n; i++) {
    a = (curve * i) / n;
    F.push([cz + (Math.cos(a) * d) / 2, cy + (Math.sin(a) * d) / 2]);
    Bk.push([cz - (Math.cos(a) * d) / 2, cy - (Math.sin(a) * d) / 2]);
    if (i < n) {
      const am = (curve * (i + 0.5)) / n;
      (cz += Math.sin(am) * (len / n)), (cy -= Math.cos(am) * (len / n));
    }
  }
  K.put(tone, side([...F, ...Bk.reverse()], w, { b: 0.003 }));
  const nz = Math.cos(a), ny = Math.sin(a), dz = Math.sin(a), dy = -Math.cos(a), e = d / 2 + 0.003;
  const q = (s, k) => [cz + nz * s + dz * k, cy + ny * s + dy * k];
  if (plate) K.put(plate, side([q(e, -0.004), q(e, 0.005), q(-e, 0.005), q(-e, -0.004)], w + 0.004, { b: 0.0016 }));
  K.mag = [[0, (top + cy) / 2, (z + cz) / 2], [0, top, z], first, K.P.D.length];
}
/** A drum magazine (its axis across) centered at (y, z): r round, w wide; its hub, a lime winding key. */
function drumMag(K, { y, z, r = 0.068, w = 0.052, tone = C.metal }) {
  const first = K.P.D.length;
  K.D(lathe([[0, -w / 2 - 0.005], [r * 0.4, -w / 2 - 0.005], [r * 0.46, -w / 2], [r * 0.93, -w / 2], [r, -w / 2 + 0.006], [r, w / 2 - 0.006], [r * 0.93, w / 2], [r * 0.46, w / 2], [r * 0.4, w / 2 + 0.005], [0, w / 2 + 0.005]], { axis: "x", y, z, seg: 16 }), tone);
  K.D(rbox(0.006, 0.032, 0.007, w / 2 + 0.008, y, z, 0.002), C.lime);
  K.mag = [[0, y, z], [0, y + r * 0.8, z], first, K.P.D.length];
}
/** An AR-pattern pair of receivers (the upper "A", the lower "B") from z0 to z1 round the bore at by. Returns the upper's top. */
function arReceiver(K, { by, z0 = -0.065, z1 = 0.165, w = 0.03, well = 0.085, wellBot = -0.004, upper = "A", lower = "B" }) {
  const uBot = by - 0.024, uTop = by + 0.02, lb = 0.014;
  K.put(upper, side([[z0, uBot], [z1, uBot], [z1, uTop - 0.004], [z1 - 0.004, uTop], [z0 + 0.012, uTop], [z0, uTop - 0.01]], w, { b: 0.003 }));
  K.put(lower, side([[z0 + 0.004, uBot], [z1 - 0.002, uBot], [z1 - 0.002, wellBot + 0.01], [z1 - 0.01, wellBot], [well, wellBot], [well - 0.012, lb], [z0 + 0.02, lb], [z0 + 0.004, lb + 0.014]], w - 0.002, { b: 0.0025 }));
  // the ejection port (right), the forward assist behind it, the bolt catch (left), the charging handle's lime latch
  K.D(decalX(rr(0.054, 0.016, 0.003, 1, 0.07, by + 0.002), -(w / 2 + 0.0007)), C.port);
  K.D(lathe([[0, z0 + 0.02], [0.006, z0 + 0.02], [0.006, z0 + 0.05], [0.0075, z0 + 0.052], [0, z0 + 0.052]], { seg: 8, x: -(w / 2 + 0.002), y: by + 0.008 }), C.metal);
  K.D(rbox(0.004, 0.014, 0.01, w / 2, uBot - 0.006, well - 0.01, 0.0015), C.metal);
  K.D(rbox(0.024, 0.006, 0.014, 0, uTop - 0.004, z0 - 0.002, 0.002), C.lime);
  return uTop;
}
/** An AR's collapsible stock: the buffer tube back from z0 at y, the stock on it (its butt at zEnd), a rubber pad. */
function arStock(K, { z0, y, zEnd, tone = "B" }) {
  K.D(lathe([[0, zEnd + 0.02], [0.0155, zEnd + 0.02], [0.0155, z0], [0, z0]], { seg: 12, y }), C.metal);
  K.put(tone, side([[zEnd + 0.135, y + 0.017], [zEnd + 0.012, y + 0.024], [zEnd + 0.012, y - 0.078], [zEnd + 0.04, y - 0.08], [zEnd + 0.1, y - 0.036], [zEnd + 0.135, y - 0.024]], 0.04, { b: 0.005 }));
  K.D(rbox(0.042, 0.104, 0.012, 0, y - 0.028, zEnd + 0.006, 0.004), C.black);
}
/** A skeleton stock folded open behind z0 (its butt at zEnd), between the bottom y0 and the top y1. */
function skeletonStock(K, { z0, zEnd, y0, y1, tone = "B" }) {
  const lo = y0 - 0.045, L = z0 - zEnd;
  K.put(tone, side([[z0, y0], [z0, y1], [zEnd + 0.015, y1 - 0.003], [zEnd, y1 - 0.013], [zEnd, lo + 0.007], [zEnd + 0.015, lo], [zEnd + 0.045, lo]], 0.036, {
    b: 0.004,
    holes: [[[z0 - 0.02, y1 - 0.015], [zEnd + 0.017, y1 - 0.018], [zEnd + 0.017, lo + 0.017], [zEnd + 0.05, lo + 0.015], [z0 - 0.025, y0 + 0.012 - (0.045 * 0.025) / (L - 0.045)]]],
  }));
  K.D(rbox(0.038, y1 - lo + 0.004, 0.01, 0, (y1 + lo) / 2, zEnd - 0.004, 0.003), C.black);
}
/** A bipod folded up under the barrel: its clamp at z1, the legs back to z0, at y. */
function bipod(K, z0, z1, y) {
  K.D(rbox(0.03, 0.016, 0.022, 0, y + 0.006, z1, 0.004), C.metal);
  for (const s of [-1, 1]) {
    K.D(lathe([[0, z0], [0.0042, z0], [0.0042, z1], [0, z1]], { seg: 6, x: s * 0.012, y }), C.metal);
    K.D(rbox(0.008, 0.01, 0.016, s * 0.012, y - 0.001, z0 + 0.006, 0.003), C.black);
  }
}
/** A bolt-action's bolt: its shroud out the back at z, the handle out to the right (-x), a lime knob. */
function boltHandle(K, z, by, { r = 0.0095 } = {}) {
  K.D(lathe([[0, z - 0.028], [r * 0.8, z - 0.028], [r, z - 0.022], [r, z + 0.005], [0, z + 0.005]], { seg: 10, y: by }), C.steel);
  K.D(bend([[-0.006, by, z - 0.006], [-0.026, by - 0.003, z - 0.01], [-0.04, by - 0.016, z - 0.018]], 0.0036, { radial: 6, n: 6 }), C.steel);
  K.D(new THREE.SphereGeometry(0.0085, 8, 6).translate(-0.043, by - 0.021, z - 0.02), C.lime);
}
/** The rarity band: a ring of section w by h round the gun (centered at y) from z to z + l. */
const bandBox = (K, w, h, y, z, l = 0.012, r = 0.006) => K.band(prism(rr(w, h, r, 2), z, z + l, { y, b: 0.0012 }));
const bandRing = (K, R, y, z, l = 0.012) => K.band(lathe([[0, z], [R, z], [R, z + l], [0, z + l]], { seg: 14, y }));

// ---- the guns -----------------------------------------------------------------------------------------------------------
/** A pistol's frame (tone), from behind the grip to fz1 under the slide (its bottom at sB): the dust cover, the guard (cut through), the grip, the beavertail. */
function pistolFrame(K, { tone, fz1, sB, gripH = 0.072, w = 0.026, rake = 0.33, beaver = true, plate = true }) {
  const t = Math.tan(rake), gb = -gripH, zf = (y) => 0.014 + (y + 0.002) * t, zb = (y) => -0.03 + (y - 0.012) * (t * 0.82);
  const P = [[fz1, sB], [fz1, 0.021], [fz1 - 0.006, 0.017], [0.077, 0.017], [0.072, 0.005], [0.066, -0.006], [0.058, -0.009], [0.026, -0.009], [0.017, -0.003]];
  for (let i = 1; i <= 2; i++) {
    const y = -0.003 + (gb * i) / 3;
    P.push([zf(y + 0.008) + 0.0025, y + 0.008], [zf(y), y]);
  }
  P.push([zf(gb + 0.005), gb + 0.005], [zf(gb) - 0.004, gb], [zb(gb) + 0.004, gb], [zb(gb + 0.004), gb + 0.004], [zb(0.012), 0.012]);
  if (beaver) P.push([-0.05, 0.026], [-0.052, 0.031]);
  P.push([-0.045, sB]);
  K.put(tone, side(P, w, { b: 0.002, holes: [[[0.066, 0.016], [0.064, 0.002], [0.058, -0.003], [0.028, -0.003], [0.022, 0.002], [0.021, 0.016]]] }));
  // the grip's stippled panels, the trigger, the lime base plate
  flanks(K, [[zf(-0.006) - 0.006, -0.006], [zf(gb + 0.012) - 0.004, gb + 0.012], [zb(gb + 0.012) + 0.005, gb + 0.012], [zb(-0.006) + 0.004, -0.006]], w / 2 + 0.0006, C.panel);
  K.D(bend([[0, 0.016, 0.04], [0, 0.006, 0.0415], [0, -0.0005, 0.0365]], 0.0027, { radial: 4, n: 5 }), C.lime);
  if (plate) K.D(side([[zf(gb) + 0.001, gb + 0.002], [zf(gb) - 0.001, gb - 0.005], [zb(gb) - 0.001, gb - 0.005], [zb(gb) + 0.001, gb + 0.002]], w - 0.001, { b: 0.0015 }), C.lime);
  return { zf, zb, gb };
}
/** A striker pistol: slide (tone) from z0 to z1, frame (tone), its own touches (a compensator, a long magazine, a fold-down grip). */
function pistol(K, { slide = "B", frame = "A", z0 = -0.046, z1 = 0.142, gripH = 0.072, w = 0.026, comp = false, extMag = 0, foregrip = false }) {
  const by = 0.052, sB = 0.036, sT = 0.067;
  K.put(slide, side([[z0, sB], [z1, sB], [z1, sT - 0.006], [z1 - 0.007, sT], [z0 + 0.004, sT], [z0, sT - 0.005]], w, { b: 0.003 }));
  for (let i = 0; i < 5; i++) flanks(K, rr(0.0019, 0.019, 0.0009, 1, z0 + 0.008 + i * 0.0045, (sB + sT) / 2 + 0.001), w / 2 + 0.0006, C.port);
  K.D(decalY(rr(0.012, 0.034, 0.002, 1, -0.003, (z0 + z1) / 2 + 0.025), sT + 0.0006), C.port); // the ejection port
  if (comp) for (let i = 0; i < 3; i++) K.D(decalY(rr(0.008, 0.005, 0.002, 1, 0, z1 - 0.02 - i * 0.008), sT + 0.0006), C.port);
  K.D(rbox(0.02, 0.006, 0.008, 0, sT + 0.003, z0 + 0.01, 0.0015), C.black); // the rear sight
  K.D(rbox(0.0042, 0.0065, 0.006, 0, sT + 0.003, z1 - 0.012, 0.0012), C.lime); // the front post
  K.barrel(lathe([[0, z1 - 0.01], [0.0068, z1 - 0.01], [0.0068, z1 + 0.0015], [0, z1 + 0.0015]], { seg: 10, y: by }), C.steel);
  device(K, "crown", z1 + 0.0015, by, 0.0068, { bore: 0.0045 });
  const fr = pistolFrame(K, { tone: frame, fz1: z1 - 0.012, sB, gripH, w, plate: !extMag });
  if (extMag) {
    // a long magazine out of the grip, raked as it is, its lime base plate
    const { zf, zb, gb } = fr, e = gb - extMag;
    K.D(side([[zf(gb) - 0.003, gb + 0.004], [zf(e) - 0.003, e], [zb(e) + 0.003, e], [zb(gb) + 0.003, gb + 0.004]], w - 0.006, { b: 0.002 }), C.metal);
    K.D(side([[zf(e) - 0.001, e + 0.002], [zf(e - 0.006) - 0.001, e - 0.006], [zb(e - 0.006) + 0.001, e - 0.006], [zb(e) + 0.001, e + 0.002]], w - 0.002, { b: 0.0015 }), C.lime);
  }
  if (foregrip) K.put(slide, side([[0.104, 0.018], [0.084, 0.018], [0.078, -0.034], [0.09, -0.038], [0.1, -0.004]], 0.018, { b: 0.003 }));
  bandBox(K, w + 0.003, sT - sB + 0.003, (sB + sT) / 2, comp ? z1 - 0.052 : z1 - 0.032, 0.01, 0.004);
  K.sticker(w / 2 + 0.0006, (sB + sT) / 2, (z0 + z1) / 2 + 0.012, 0.034, 0.0085);
}

const BUILD = {
  service: (K) => pistol(K, { slide: "B", frame: "A" }),
  compact: (K) => pistol(K, { slide: "A", frame: "B", z0: -0.044, z1: 0.122, gripH: 0.058, w: 0.025 }),
  machinepistol: (K) => {
    pistol(K, { slide: "B", frame: "A", z1: 0.15, comp: true, extMag: 0.058, foregrip: true });
    K.D(lathe([[0, 0.0135], [0.0045, 0.0135], [0.0045, 0.018], [0, 0.018]], { axis: "x", y: 0.03, z: -0.026, seg: 8 }), C.lime); // the fire selector
  },
  revolver(K) {
    const by = 0.06, w = 0.024;
    K.put("A", side([[-0.03, 0.078], [0.084, 0.078], [0.09, 0.073], [0.09, 0.03], [0.084, 0.024], [0.068, 0.022], [0.066, 0.008], [0.058, -0.006], [0.044, -0.011], [0.028, -0.008], [0.018, 0.0], [0.012, 0.014], [-0.03, 0.016], [-0.042, 0.03], [-0.044, 0.05], [-0.04, 0.066]], w, { b: 0.0025, holes: [[[0.058, 0.019], [0.057, 0.006], [0.05, -0.002], [0.036, -0.004], [0.026, 0.0], [0.022, 0.012], [0.024, 0.019]]] }));
    // the fluted cylinder (six chambers, the top one in line with the bore), its latch
    const cy = by - 0.0135, R = 0.0215, S = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, r = i % 4 === 2 ? R - 0.0045 : i % 4 === 0 ? R : R - 0.0008;
      S.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    K.D(prism(S, 0.003, 0.075, { y: cy, b: 0.003 }), C.steel);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      K.D(disc(0.0046, Math.cos(a) * 0.0135, cy + Math.sin(a) * 0.0135, 0.0756, 1, 8), C.port);
    }
    K.D(rbox(0.004, 0.006, 0.009, w / 2 + 0.001, 0.06, -0.012, 0.0015), C.lime);
    // the barrel under a full rib and a full-length underlug (the paint), the lime ramp, the notch, the hammer
    barrel(K, 0.088, 0.242, by, 0.0088);
    device(K, "crown", 0.242, by, 0.0088, { bore: 0.0058 });
    K.put("A", side([[0.088, by - 0.003], [0.238, by - 0.003], [0.238, by - 0.016], [0.232, by - 0.021], [0.1, by - 0.021], [0.088, by - 0.016]], 0.017, { b: 0.0025 }));
    K.put("A", side([[0.084, by + 0.004], [0.238, by + 0.004], [0.238, by + 0.011], [0.09, by + 0.016], [0.084, by + 0.018]], 0.013, { b: 0.002 }));
    K.D(side([[0.214, by + 0.01], [0.234, by + 0.01], [0.232, by + 0.022], [0.228, by + 0.022]], 0.0045, { b: 0.0008 }), C.lime);
    K.D(rbox(0.014, 0.005, 0.01, 0, 0.0805, -0.022, 0.0015), C.black);
    K.D(side([[-0.032, 0.064], [-0.022, 0.066], [-0.03, 0.083], [-0.047, 0.088], [-0.05, 0.082], [-0.037, 0.077]], 0.008, { b: 0.0015 }), C.metal);
    // the grip, rounded and raked, its panels in the dark paint
    K.put("B", side([[0.012, 0.016], [0.006, -0.01], [-0.002, -0.04], [-0.006, -0.062], [-0.015, -0.071], [-0.044, -0.069], [-0.051, -0.058], [-0.048, -0.03], [-0.043, 0.0], [-0.04, 0.02], [-0.03, 0.026]], 0.034, { b: 0.006 }));
    K.D(bend([[0, 0.02, 0.036], [0, 0.008, 0.039], [0, -0.0015, 0.0335]], 0.0028, { radial: 4, n: 5 }), C.lime);
    bandBox(K, 0.021, 0.041, by - 0.002, 0.19, 0.01, 0.005);
    K.sticker(0.0085 + 0.0006, by - 0.012, 0.162, 0.05, 0.011);
  },
  handcannon(K) {
    const by = 0.058, w = 0.032;
    K.put("B", side([[-0.058, 0.04], [0.087, 0.04], [0.087, 0.084], [-0.054, 0.084], [-0.058, 0.079]], w, { b: 0.0035 }));
    for (let i = 0; i < 7; i++) {
      const z = -0.052 + i * 0.0062;
      flanks(K, [[z + 0.0028, 0.046], [z + 0.009, 0.077], [z + 0.006, 0.077], [z, 0.046]], w / 2 + 0.0006, C.port);
    }
    K.D(decalX(rr(0.044, 0.015, 0.003, 1, 0.032, 0.068), -(w / 2 + 0.0006)), C.port);
    K.put("A", side([[0.085, 0.043], [0.215, 0.043], [0.215, 0.072], [0.209, 0.078], [0.085, 0.078]], 0.028, { b: 0.003 }));
    rail(K, 0.096, 0.2, 0.078, { w: 0.015, pitch: 0.013 });
    K.D(rbox(0.004, 0.008, 0.006, 0, 0.09, 0.205, 0.0012), C.lime);
    K.D(rbox(0.022, 0.007, 0.01, 0, 0.0875, -0.047, 0.0015), C.black);
    K.barrel(lathe([[0, 0.2], [0.0085, 0.2], [0.0085, 0.2155], [0, 0.2155]], { seg: 10, y: by }), C.steel);
    device(K, "crown", 0.2155, by, 0.0085, { bore: 0.0062 });
    K.D(side([[-0.058, 0.064], [-0.05, 0.068], [-0.064, 0.082], [-0.07, 0.078]], 0.009, { b: 0.0015 }), C.metal); // the hammer
    pistolFrame(K, { tone: "A", fz1: 0.205, sB: 0.04, gripH: 0.08, w: 0.03 });
    bandBox(K, 0.031, 0.038, 0.0605, 0.158, 0.011, 0.005);
    K.sticker(0.014 + 0.0006, by, 0.128, 0.05, 0.012);
  },
  compactsmg(K) {
    const by = 0.07, w = 0.034;
    K.put("A", side([[-0.072, 0.024], [0.088, 0.024], [0.11, 0.04], [0.168, 0.05], [0.168, 0.088], [0.158, 0.098], [-0.06, 0.1], [-0.072, 0.09]], w, { b: 0.004 }));
    rail(K, -0.055, 0.15, 0.1, { w: 0.02 });
    K.D(decalX(rr(0.048, 0.016, 0.003, 1, 0.03, 0.074), -(w / 2 + 0.0007)), C.port);
    vents(K, 3, 0.115, 0.16, 0.07, 0.01, 0.014, w / 2);
    const gp = grip(K, { top: 0.03, h: 0.094, d: 0.038, w: 0.032, rake: 0.2, grooves: false });
    // the magazine runs up the grip and out its bottom
    boxMag(K, { z: (gp.front + gp.back) / 2 - 0.0, top: gp.bot + 0.012, len: 0.05, d: 0.03, w: 0.024, curve: 0.04 });
    guard(K, 0.017, 0.082, 0.024, { drop: 0.024 });
    K.put("B", side([[0.142, 0.046], [0.118, 0.044], [0.116, -0.026], [0.13, -0.032], [0.142, -0.004]], 0.024, { b: 0.004 })); // the folding grip
    barrel(K, 0.168, 0.214, by, 0.008);
    device(K, "bird", 0.214, by, 0.0075);
    for (const s of [-1, 1]) K.D(lathe([[0, -0.132], [0.004, -0.132], [0.004, -0.072], [0, -0.072]], { seg: 6, x: s * 0.012, y: 0.05 }), C.metal);
    K.put("B", side([[-0.142, 0.022], [-0.13, 0.022], [-0.13, 0.096], [-0.142, 0.096]], 0.042, { b: 0.004 }));
    redDot(K, 0.03, 0.1085, { r: 0.013, l: 0.042 });
    bandBox(K, w + 0.004, 0.052, 0.072, 0.128);
    K.sticker(w / 2 + 0.0006, 0.048, 0.04, 0.05, 0.012);
  },
  tacticalsmg(K) {
    const by = 0.07, w = 0.034;
    K.put("A", side([[-0.085, 0.02], [0.08, 0.02], [0.095, 0.002], [0.15, 0.002], [0.16, 0.03], [0.262, 0.032], [0.272, 0.045], [0.272, 0.09], [0.258, 0.1], [-0.075, 0.1], [-0.085, 0.09]], w, { b: 0.004 }));
    rail(K, -0.07, 0.2, 0.1, { w: 0.02 });
    vents(K, 3, 0.19, 0.258, 0.055, 0.016, 0.012, w / 2);
    K.D(decalX(rr(0.054, 0.016, 0.003, 1, 0.03, 0.078), -(w / 2 + 0.0007)), C.port);
    K.D(lathe([[0, w / 2], [0.006, w / 2], [0.006, w / 2 + 0.014], [0, w / 2 + 0.014]], { axis: "x", y: 0.086, z: 0.214, seg: 8 }), C.lime); // the charging handle
    grip(K, { top: 0.026 });
    guard(K, 0.016, 0.08, 0.02, { drop: 0.024 });
    boxMag(K, { z: 0.1225, top: 0.01, len: 0.15, d: 0.042, w: 0.024, curve: 0.06 });
    barrel(K, 0.272, 0.292, by, 0.009);
    device(K, "can", 0.29, by, 0.009, { bore: 0.0075 });
    skeletonStock(K, { z0: -0.085, zEnd: -0.32, y0: 0.035, y1: 0.096 });
    holo(K, 0.04, 0.1085);
    bandBox(K, w + 0.004, 0.064, 0.064, 0.232);
    K.sticker(w / 2 + 0.0006, 0.058, -0.03, 0.05, 0.012);
  },
  carbine(K) {
    const by = 0.075;
    const top = arReceiver(K, { by });
    const rt = rail(K, -0.06, 0.162, top);
    K.put("A", prism(rr(0.044, 0.05, 0.009, 2), 0.165, 0.43, { y: by, b: 0.003 }));
    vents(K, 5, 0.19, 0.41, by - 0.004, 0.03, 0.0085, 0.022);
    K.D(rbox(0.018, 0.004, 0.05, 0, by + 0.027, 0.398, 0.0015), C.black);
    K.D(prism(rr(0.018, 0.02, 0.004, 1), 0.412, 0.42, { y: by + 0.038, b: 0.001, holes: [rr(0.009, 0.01, 0.002, 1, 0, 0.001)] }), C.black);
    K.D(rbox(0.003, 0.008, 0.003, 0, by + 0.04, 0.416, 0.001), C.lime);
    barrel(K, 0.43, 0.522, by, 0.0085);
    device(K, "bird", 0.522, by, 0.0085);
    boxMag(K, { z: 0.125, top: 0.006, len: 0.16, d: 0.062, w: 0.025, curve: 0.22 });
    grip(K, { top: 0.022 });
    guard(K, 0.017, 0.075, 0.016);
    arStock(K, { z0: -0.065, y: by - 0.003, zEnd: -0.31 });
    redDot(K, 0.07, rt);
    peep(K, -0.045, rt);
    bandBox(K, 0.048, 0.054, by, 0.172, 0.012, 0.01);
    K.sticker(0.0145 + 0.0006, 0.03, 0.12, 0.05, 0.012);
  },
  assault(K) {
    const by = 0.065, w = 0.032;
    K.put("B", side([[-0.09, 0.015], [0.19, 0.015], [0.2, 0.025], [0.215, 0.03], [0.215, 0.07], [-0.09, 0.07]], w, { b: 0.003 }));
    K.put("B", side([[-0.088, 0.068], [0.17, 0.068], [0.17, 0.08], [0.16, 0.086], [-0.07, 0.088], [-0.085, 0.082]], w - 0.002, { b: 0.004 }));
    K.D(side([[0.168, 0.068], [0.215, 0.068], [0.215, 0.083], [0.168, 0.091]], 0.022, { b: 0.002 }), C.metal); // the rear sight block
    K.D(side([[0.172, 0.09], [0.2, 0.084], [0.2, 0.087], [0.174, 0.094]], 0.014, { b: 0.0008 }), C.black);
    K.D(decalX(rr(0.068, 0.014, 0.003, 1, 0.075, 0.059), -(w / 2 + 0.0007)), C.port);
    K.D(rbox(0.003, 0.006, 0.12, -(w / 2 + 0.0015), 0.062, 0.045, 0.0012), C.metal); // the selector lever
    K.D(rbox(0.003, 0.016, 0.01, -(w / 2 + 0.0015), 0.052, -0.016, 0.0012), C.metal);
    K.put("A", side([[0.215, 0.034], [0.26, 0.031], [0.3, 0.036], [0.34, 0.031], [0.385, 0.037], [0.396, 0.048], [0.396, 0.067], [0.215, 0.07]], 0.044, { b: 0.0045 }));
    K.put("A", side([[0.222, 0.073], [0.37, 0.077], [0.382, 0.084], [0.372, 0.098], [0.24, 0.099], [0.222, 0.09]], 0.032, { b: 0.0045 }));
    K.D(lathe([[0, 0.365], [0.0085, 0.365], [0.0085, 0.44], [0, 0.44]], { seg: 10, y: 0.087 }), C.metal);
    K.D(side([[0.43, by - 0.012], [0.456, by - 0.012], [0.456, 0.096], [0.43, 0.096]], 0.02, { b: 0.002 }), C.metal);
    barrel(K, 0.215, 0.5, by, 0.0085);
    frontPost(K, 0.478, by, 0.03, { ears: true });
    device(K, "slant", 0.5, by, 0.0085);
    boxMag(K, { z: 0.135, top: 0.022, len: 0.165, d: 0.056, w: 0.025, curve: 0.6 });
    grip(K, { top: 0.018, h: 0.095, d: 0.03, rake: 0.38, w: 0.028, tone: "A", grooves: false });
    guard(K, 0.016, 0.098, 0.015, { drop: 0.022 });
    K.put("A", side([[-0.09, 0.07], [-0.36, 0.06], [-0.366, 0.054], [-0.366, -0.046], [-0.356, -0.054], [-0.09, 0.014]], 0.036, { b: 0.005 }));
    K.D(rbox(0.038, 0.104, 0.008, 0, 0.004, -0.37, 0.003), C.metal);
    bandBox(K, 0.047, 0.07, 0.066, 0.226);
    K.sticker(w / 2 + 0.0006, 0.034, 0.05, 0.055, 0.013);
  },
  bullpup(K) {
    const by = 0.07;
    K.put("A", side([[0.162, 0.03], [0.03, 0.022], [-0.14, 0.022], [-0.298, -0.035], [-0.305, -0.028], [-0.305, 0.088], [-0.295, 0.096], [0.12, 0.096], [0.155, 0.076], [0.166, 0.05]], 0.05, { b: 0.006 }));
    K.D(rbox(0.052, 0.13, 0.01, 0, 0.028, -0.31, 0.004), C.black);
    K.D(decalX(rr(0.05, 0.016, 0.003, 1, -0.08, 0.076), -0.0257), C.port);
    boxMag(K, { z: -0.1, top: 0.03, len: 0.13, d: 0.058, w: 0.026, curve: 0.15, tone: C.smoke });
    grip(K, { top: 0.026, h: 0.095 });
    K.put("B", bend([[0, 0.026, 0.14], [0, -0.012, 0.15], [0, -0.06, 0.112], [0, -0.074, 0.04], [0, -0.072, 0.004]], 0.0065, { radial: 6, n: 12 }));
    K.D(bend([[0, 0.024, 0.042], [0, 0.012, 0.044], [0, 0.004, 0.039]], 0.0027, { radial: 4, n: 5 }), C.lime);
    // the optic on its carry rail, the folding grip on the barrel, the barrel
    K.put("A", side([[-0.05, 0.094], [0.13, 0.094], [0.12, 0.116], [-0.04, 0.116]], 0.024, { b: 0.003 }));
    K.D(lathe([[0, -0.042], [0.0165, -0.042], [0.0165, 0.09], [0.02, 0.11], [0.02, 0.122], [0.017, 0.122], [0.017, 0.119], [0, 0.119]], { seg: 12, y: 0.133 }), C.black);
    K.D(disc(0.0165, 0, 0.133, 0.1195, 1, 12), C.lens);
    K.D(disc(0.014, 0, 0.133, -0.0426, -1, 10), C.eye);
    K.D(lathe([[0, 0.204], [0.0145, 0.204], [0.0145, 0.232], [0, 0.232]], { seg: 10, y: by }), C.metal);
    K.put("B", side([[0.228, 0.06], [0.208, 0.06], [0.204, -0.028], [0.218, -0.034], [0.23, -0.002]], 0.022, { b: 0.004 }));
    barrel(K, 0.162, 0.398, by, 0.0095);
    device(K, "bird", 0.398, by, 0.0095);
    K.D(lathe([[0, 0.025], [0.006, 0.025], [0.006, 0.037], [0, 0.037]], { axis: "x", y: 0.082, z: 0.11, seg: 8 }), C.lime);
    bandBox(K, 0.054, 0.068, 0.062, 0.126);
    K.sticker(0.025 + 0.0006, 0.035, -0.22, 0.07, 0.017);
  },
  burst(K) {
    const by = 0.07, w = 0.036;
    K.put("A", side([[-0.08, 0.016], [0.07, 0.016], [0.075, -0.004], [0.15, -0.004], [0.155, 0.016], [0.2, 0.03], [0.2, 0.098], [-0.07, 0.098], [-0.08, 0.088]], w, { b: 0.004 }));
    // the carry handle and the optic in it
    K.put("A", side([[-0.065, 0.096], [0.17, 0.096], [0.17, 0.112], [0.16, 0.15], [-0.055, 0.15], [-0.065, 0.14]], 0.03, { b: 0.004, holes: [[[-0.035, 0.106], [0.135, 0.106], [0.13, 0.127], [-0.03, 0.127]]] }));
    K.D(lathe([[0, -0.067], [0.0095, -0.067], [0.0095, 0.166], [0, 0.166]], { seg: 10, y: 0.139 }), C.black);
    K.D(disc(0.0088, 0, 0.139, 0.1666), C.lens);
    K.D(disc(0.0088, 0, 0.139, -0.0676, -1), C.eye);
    K.put("A", side([[0.2, 0.034], [0.37, 0.04], [0.385, 0.05], [0.385, 0.092], [0.37, 0.098], [0.2, 0.098]], 0.04, { b: 0.004 }));
    vents(K, 4, 0.22, 0.36, 0.066, 0.022, 0.01, 0.02);
    K.D(rbox(0.004, 0.012, 0.006, 0, 0.104, 0.372, 0.0012), C.lime);
    K.D(decalX(rr(0.048, 0.015, 0.003, 1, 0.095, 0.078), -(w / 2 + 0.0007)), C.port);
    barrel(K, 0.385, 0.5, by, 0.009);
    device(K, "bird", 0.5, by, 0.009);
    boxMag(K, { z: 0.1125, top: 0.006, len: 0.15, d: 0.064, w: 0.026, curve: 0.2, tone: C.smoke });
    grip(K, { top: 0.022 });
    guard(K, 0.017, 0.068, 0.016);
    K.D(lathe([[0, w / 2], [0.0045, w / 2], [0.0045, w / 2 + 0.004], [0, w / 2 + 0.004]], { axis: "x", y: 0.04, z: -0.012, seg: 8 }), C.lime);
    skeletonStock(K, { z0: -0.08, zEnd: -0.345, y0: 0.025, y1: 0.095 });
    bandBox(K, 0.044, 0.068, 0.066, 0.205);
    K.sticker(w / 2 + 0.0006, 0.058, -0.02, 0.06, 0.014);
  },
  battle(K) {
    const by = 0.078;
    K.put("A", side([[-0.07, 0.052], [0.4, 0.052], [0.415, 0.062], [0.415, 0.094], [0.405, 0.102], [-0.065, 0.102], [-0.07, 0.096]], 0.036, { b: 0.004 }));
    K.put("B", side([[-0.066, 0.052], [0.16, 0.052], [0.16, 0.002], [0.15, -0.006], [0.08, -0.006], [0.068, 0.014], [-0.045, 0.014], [-0.066, 0.03]], 0.033, { b: 0.003 }));
    const rt = rail(K, -0.062, 0.2, 0.102);
    vents(K, 4, 0.24, 0.39, 0.072, 0.026, 0.009, 0.018);
    K.D(decalX(rr(0.054, 0.016, 0.003, 1, 0.07, 0.08), -0.0187), C.port);
    K.D(lathe([[0, 0.018], [0.0065, 0.018], [0.0065, 0.034], [0, 0.034]], { axis: "x", y: 0.086, z: 0.21, seg: 8 }), C.lime);
    K.D(prism(rr(0.018, 0.02, 0.004, 1), 0.392, 0.4, { y: 0.112, b: 0.001, holes: [rr(0.009, 0.01, 0.002, 1, 0, 0.001)] }), C.black);
    K.D(rbox(0.003, 0.008, 0.003, 0, 0.114, 0.396, 0.001), C.lime);
    barrel(K, 0.415, 0.552, by, 0.0095);
    device(K, "brake", 0.552, by, 0.0095);
    boxMag(K, { z: 0.115, top: 0.004, len: 0.12, d: 0.07, w: 0.028, curve: 0.08 });
    grip(K, { top: 0.022 });
    guard(K, 0.017, 0.07, 0.016);
    K.put("B", side([[-0.07, 0.03], [-0.07, 0.1], [-0.2, 0.106], [-0.34, 0.102], [-0.35, 0.092], [-0.35, -0.03], [-0.335, -0.036], [-0.26, -0.012], [-0.1, 0.03]], 0.04, { b: 0.005 }));
    K.D(rbox(0.042, 0.13, 0.012, 0, 0.035, -0.356, 0.004), C.black);
    prismSight(K, 0.05, rt);
    bandBox(K, 0.04, 0.054, 0.077, 0.22);
    K.sticker(0.0165 + 0.0006, 0.026, 0.118, 0.06, 0.013);
  },
  pump(K) {
    const by = 0.07, w = 0.036;
    K.put("A", side([[-0.07, 0.02], [0.155, 0.02], [0.155, 0.094], [-0.06, 0.098], [-0.07, 0.09]], w, { b: 0.004 }));
    K.D(decalX(rr(0.07, 0.024, 0.004, 1, 0.075, 0.064), -(w / 2 + 0.0007)), C.port);
    K.D(rbox(0.004, 0.008, 0.012, w / 2, 0.028, 0.085, 0.0015), C.black);
    barrel(K, 0.155, 0.63, by, 0.0115);
    device(K, "crown", 0.63, by, 0.0115, { bore: 0.0092 });
    K.D(new THREE.SphereGeometry(0.0032, 8, 6).translate(0, by + 0.0135, 0.62), C.lime);
    K.D(lathe([[0, 0.155], [0.0105, 0.155], [0.0105, 0.556], [0.0125, 0.558], [0.0125, 0.576], [0, 0.576]], { seg: 10, y: 0.04 }), C.metal);
    K.D(side([[0.54, 0.03], [0.556, 0.03], [0.556, 0.082], [0.54, 0.082]], 0.016, { b: 0.002 }), C.metal);
    for (const s of [-1, 1]) K.D(lathe([[0, 0.155], [0.003, 0.155], [0.003, 0.3], [0, 0.3]], { seg: 6, x: s * 0.012, y: 0.042 }), C.metal);
    // the pump: grooved round the magazine tube
    K.put("A", lathe([[0, 0.29], [0.017, 0.29], [0.021, 0.297], [0.021, 0.443], [0.017, 0.45], [0, 0.45]], { seg: 12, y: 0.04, flat: true }));
    for (let i = 0; i < 6; i++) flanks(K, rr(0.003, 0.012, 0.0015, 1, 0.31 + i * 0.022, 0.04), 0.021 * Math.cos(Math.PI / 12) + 0.0006, C.port);
    grip(K, { top: 0.024 });
    guard(K, 0.017, 0.072, 0.02);
    K.put("B", side([[-0.07, 0.025], [-0.07, 0.09], [-0.34, 0.07], [-0.345, 0.06], [-0.345, -0.04], [-0.335, -0.046], [-0.1, 0.02]], 0.04, { b: 0.005 }));
    K.D(rbox(0.042, 0.112, 0.012, 0, 0.012, -0.351, 0.004), C.black);
    bandBox(K, w + 0.004, 0.08, 0.058, 0.136);
    K.sticker(w / 2 + 0.0006, 0.038, 0.04, 0.065, 0.015);
  },
  autoshotgun(K) {
    const by = 0.068, w = 0.038;
    K.put("B", side([[-0.085, 0.014], [0.2, 0.014], [0.215, 0.03], [0.215, 0.07], [-0.085, 0.07]], w, { b: 0.003 }));
    K.put("B", side([[-0.083, 0.068], [0.205, 0.068], [0.205, 0.08], [0.195, 0.086], [-0.065, 0.086], [-0.08, 0.08]], w - 0.002, { b: 0.004 }));
    const rt = rail(K, -0.06, 0.18, 0.086);
    K.D(decalX(rr(0.07, 0.016, 0.003, 1, 0.07, 0.056), -(w / 2 + 0.0007)), C.port);
    K.D(rbox(0.003, 0.006, 0.12, -(w / 2 + 0.0015), 0.062, 0.04, 0.0012), C.metal);
    K.put("A", prism(rr(0.048, 0.052, 0.01, 2), 0.215, 0.42, { y: by, b: 0.003 }));
    vents(K, 5, 0.235, 0.405, by - 0.004, 0.024, 0.009, 0.024);
    barrel(K, 0.42, 0.55, by, 0.012);
    device(K, "brake", 0.55, by, 0.012, { bore: 0.0095 });
    boxMag(K, { z: 0.125, top: 0.022, len: 0.14, d: 0.09, w: 0.036, curve: 0.12 });
    grip(K, { top: 0.018, tone: "A" });
    guard(K, 0.016, 0.074, 0.014);
    skeletonStock(K, { z0: -0.085, zEnd: -0.33, y0: 0.02, y1: 0.084, tone: "A" });
    redDot(K, 0.04, rt);
    bandBox(K, 0.052, 0.056, by, 0.222, 0.012, 0.011);
    K.sticker(w / 2 + 0.0006, 0.036, 0.0, 0.06, 0.014);
  },
  doublebarrel(K) {
    const by = 0.07, R = 0.0108, dz = 0.03;
    K.put("B", side([[-0.025 + dz, 0.03], [0.075 + dz, 0.03], [0.085 + dz, 0.04], [0.085 + dz, 0.094], [0.062 + dz, 0.096], [-0.02 + dz, 0.094], [-0.03 + dz, 0.085]], 0.048, { b: 0.006, seg: 2 }));
    for (const s of [-1, 1]) {
      barrel(K, 0.085 + dz, 0.7, by, R, { x: s * 0.0115, taper: 0.9 });
      K.D(disc(R * 0.78, s * 0.0115, by, 0.7006), C.port);
    }
    K.muzzle = [0, by, 0.7];
    K.D(side([[0.085 + dz, by + 0.005], [0.69, by + 0.005], [0.69, by + 0.0105], [0.085 + dz, by + 0.0115]], 0.01, { b: 0.0012 }), C.metal);
    K.D(side([[0.085 + dz, by - 0.012], [0.69, by - 0.011], [0.69, by - 0.005], [0.085 + dz, by - 0.005]], 0.01, { b: 0.0012 }), C.metal);
    K.D(new THREE.SphereGeometry(0.0028, 8, 6).translate(0, by + 0.013, 0.684), C.lime);
    K.put("A", side([[0.085 + dz, 0.046], [0.29, 0.05], [0.31, 0.056], [0.312, 0.062], [0.3, 0.067], [0.085 + dz, 0.067]], 0.042, { b: 0.006 }));
    // the stock: a straight comb, a semi-pistol grip at the wrist, the pad
    K.put("A", side([[-0.02 + dz, 0.094], [-0.37 + dz, 0.08], [-0.385 + dz, 0.072], [-0.385 + dz, -0.05], [-0.372 + dz, -0.058], [-0.11 + dz, -0.012], [-0.088 + dz, -0.05], [-0.06 + dz, -0.056], [-0.038 + dz, -0.05], [-0.012 + dz, 0.0], [0.0 + dz, 0.03]], 0.042, { b: 0.006 }));
    K.D(rbox(0.044, 0.134, 0.012, 0, 0.012, -0.391 + dz, 0.004), C.black);
    guard(K, 0.002 + dz - 0.02, 0.07 + dz - 0.01, 0.03, { two: true, drop: 0.026 });
    K.D(side([[-0.022 + dz, 0.092], [0.006 + dz, 0.094], [0.006 + dz, 0.1], [-0.018 + dz, 0.101]], 0.012, { b: 0.0015 }), C.lime); // the top lever
    bandBox(K, 0.05, 0.028, by, 0.33, 0.012, 0.012);
    K.sticker(0.024 + 0.0006, 0.062, 0.03 + dz, 0.05, 0.012);
  },
  marksman(K) {
    const by = 0.075;
    const top = arReceiver(K, { by, z0: -0.07, z1: 0.17, w: 0.032, well: 0.09 });
    const rt = rail(K, -0.065, 0.166, top);
    K.put("A", prism(rr(0.046, 0.052, 0.01, 2), 0.17, 0.5, { y: by, b: 0.003 }));
    vents(K, 6, 0.2, 0.48, by - 0.004, 0.03, 0.009, 0.023);
    barrel(K, 0.5, 0.668, by, 0.0095, { taper: 0.93 });
    device(K, "brake", 0.668, by, 0.0089);
    scope(K, -0.05, 0.24, rt, { h: 0.03, ro: 0.023 });
    boxMag(K, { z: 0.13, top: 0.006, len: 0.1, d: 0.066, w: 0.026, curve: 0.06 });
    grip(K, { top: 0.022 });
    guard(K, 0.017, 0.075, 0.016);
    K.put("B", side([[-0.07, 0.03], [-0.07, 0.096], [-0.36, 0.096], [-0.375, 0.088], [-0.375, -0.035], [-0.36, -0.04], [-0.33, -0.04], [-0.31, -0.024], [-0.26, -0.024], [-0.24, -0.03], [-0.1, 0.02]], 0.042, { b: 0.005 }));
    K.put("A", side([[-0.32, 0.094], [-0.16, 0.094], [-0.165, 0.112], [-0.315, 0.112]], 0.034, { b: 0.004 }));
    K.D(rbox(0.044, 0.14, 0.012, 0, 0.028, -0.381, 0.004), C.black);
    bipod(K, 0.33, 0.48, by - 0.033);
    bandBox(K, 0.05, 0.056, by, 0.177, 0.012, 0.011);
    K.sticker(0.0155 + 0.0006, 0.03, 0.125, 0.05, 0.012);
  },
  bolt(K) {
    const by = 0.07;
    K.put("B", side([[0.42, 0.06], [0.42, 0.049], [0.4, 0.04], [0.12, 0.03], [0.075, 0.028], [0.01, 0.026], [0.004, 0.0], [-0.006, -0.03], [-0.014, -0.058], [-0.026, -0.066], [-0.05, -0.064], [-0.056, -0.05], [-0.06, -0.02], [-0.09, 0.0], [-0.38, -0.045], [-0.392, -0.04], [-0.392, 0.075], [-0.38, 0.085], [-0.12, 0.09], [-0.08, 0.075], [-0.05, 0.062], [0.0, 0.062], [0.4, 0.063]], 0.04, { b: 0.005 }));
    K.D(rbox(0.042, 0.124, 0.012, 0, 0.018, -0.398, 0.004), C.black);
    K.put("A", lathe([[0, -0.046], [0.012, -0.046], [0.0165, -0.04], [0.0165, 0.14], [0.014, 0.15], [0, 0.15]], { seg: 12, y: by, flat: true }));
    K.D(decalX(rr(0.05, 0.012, 0.003, 1, 0.055, by), -(0.0165 * Math.cos(Math.PI / 12) + 0.0006)), C.port);
    boltHandle(K, -0.042, by);
    barrel(K, 0.15, 0.78, by, 0.0125, { taper: 0.74 });
    device(K, "brake", 0.78, by, 0.0092);
    for (const z of [-0.01, 0.12]) K.D(rbox(0.016, 0.008, 0.02, 0, by + 0.017, z, 0.002), C.black);
    scope(K, -0.065, 0.28, by + 0.02, { h: 0.03, ro: 0.026, rings: [-0.01, 0.12] });
    boxMag(K, { z: 0.11, top: 0.036, len: 0.034, d: 0.06, w: 0.026, curve: 0 });
    guard(K, 0.012, 0.07, 0.027);
    bandBox(K, 0.044, 0.03, 0.047, 0.3, 0.012, 0.008);
    K.sticker(0.02 + 0.0006, 0.035, -0.22, 0.07, 0.016);
  },
  heavysniper(K) {
    const by = 0.085;
    K.put("A", side([[-0.1, 0.058], [0.4, 0.058], [0.43, 0.068], [0.43, 0.108], [0.42, 0.118], [-0.09, 0.118], [-0.1, 0.11]], 0.046, { b: 0.005 }));
    vents(K, 5, 0.19, 0.4, by, 0.028, 0.015, 0.023);
    K.put("B", side([[-0.1, 0.058], [0.17, 0.058], [0.17, 0.0], [0.16, -0.008], [0.07, -0.008], [0.06, 0.012], [-0.07, 0.012], [-0.1, 0.03]], 0.042, { b: 0.004 }));
    const rt = rail(K, -0.085, 0.28, 0.118, { w: 0.024, pitch: 0.016 });
    K.D(decalX(rr(0.07, 0.02, 0.004, 1, 0.04, 0.092), -0.0237), C.port);
    K.D(lathe([[0, -0.04], [0.0075, -0.04], [0.0075, -0.023], [0, -0.023]], { axis: "x", y: 0.078, z: 0.0, seg: 8 }), C.lime);
    barrel(K, 0.43, 0.9, by, 0.0145);
    device(K, "bigbrake", 0.9, by, 0.0145, { bore: 0.009 });
    bipod(K, 0.56, 0.78, by - 0.024);
    scope(K, -0.07, 0.3, rt, { h: 0.034, ro: 0.03, rt: 0.015, re: 0.02 });
    boxMag(K, { z: 0.115, top: 0.004, len: 0.095, d: 0.085, w: 0.042, curve: 0 });
    grip(K, { top: 0.02, w: 0.032 });
    guard(K, 0.017, 0.064, 0.014);
    K.put("B", side([[-0.1, 0.03], [-0.1, 0.11], [-0.4, 0.106], [-0.415, 0.096], [-0.415, -0.045], [-0.4, -0.052], [-0.33, -0.03], [-0.12, 0.03]], 0.044, { b: 0.005 }));
    K.D(rbox(0.046, 0.15, 0.012, 0, 0.03, -0.421, 0.004), C.black);
    K.D(lathe([[0, -0.072], [0.006, -0.072], [0.006, -0.03], [0, -0.03]], { axis: "y", z: -0.37, seg: 8 }), C.metal); // the monopod
    bandBox(K, 0.05, 0.064, 0.088, 0.17);
    K.sticker(0.021 + 0.0006, 0.03, 0.12, 0.07, 0.016);
  },
  magnum(K) {
    const by = 0.072;
    K.put("B", side([[0.32, 0.066], [0.32, 0.042], [0.3, 0.034], [0.14, 0.03], [0.07, 0.028], [0.012, 0.026], [0.006, 0.0], [-0.002, -0.03], [-0.008, -0.056], [-0.02, -0.064], [-0.04, -0.064], [-0.05, -0.058], [-0.12, -0.045], [-0.4, -0.05], [-0.415, -0.042], [-0.415, 0.08], [-0.4, 0.088], [-0.12, 0.088], [-0.08, 0.07], [-0.04, 0.064], [0.32, 0.066]].slice(0, -1), 0.044, { b: 0.005, holes: [[[-0.038, 0.045], [-0.048, -0.04], [-0.11, -0.03], [-0.1, 0.04]]] }));
    K.D(rbox(0.046, 0.136, 0.012, 0, 0.019, -0.421, 0.004), C.black);
    K.put("A", side([[-0.045, 0.058], [0.15, 0.058], [0.15, 0.084], [0.14, 0.092], [-0.035, 0.092], [-0.045, 0.084]], 0.036, { b: 0.004 }));
    K.put("A", side([[-0.33, 0.086], [-0.15, 0.086], [-0.155, 0.104], [-0.32, 0.104]], 0.036, { b: 0.004 }));
    const rt = rail(K, -0.04, 0.14, 0.092);
    K.D(decalX(rr(0.05, 0.014, 0.003, 1, 0.06, 0.076), -0.0187), C.port);
    boltHandle(K, -0.04, by + 0.004);
    barrel(K, 0.15, 0.818, by, 0.012, { taper: 0.8 });
    device(K, "brake", 0.818, by, 0.0098);
    scope(K, -0.065, 0.3, rt, { h: 0.03, ro: 0.028 });
    boxMag(K, { z: 0.11, top: 0.034, len: 0.034, d: 0.066, w: 0.028, curve: 0 });
    guard(K, 0.014, 0.07, 0.027);
    bipod(K, 0.16, 0.29, 0.024);
    bandBox(K, 0.048, 0.038, 0.05, 0.25);
    K.sticker(0.022 + 0.0006, 0.02, -0.25, 0.07, 0.016);
  },
  beltlmg(K) {
    const by = 0.082, w = 0.044;
    K.put("A", side([[-0.1, 0.014], [0.18, 0.014], [0.19, 0.03], [0.19, 0.1], [-0.09, 0.1], [-0.1, 0.09]], w, { b: 0.004 }));
    K.put("A", side([[-0.06, 0.098], [0.16, 0.098], [0.17, 0.106], [0.15, 0.124], [-0.02, 0.13], [-0.055, 0.12]], 0.04, { b: 0.004 }));
    const rt = rail(K, -0.025, 0.14, 0.126, { w: 0.02 });
    peep(K, -0.04, 0.12);
    K.D(decalX(rr(0.06, 0.016, 0.003, 1, 0.06, 0.06), -(w / 2 + 0.0007)), C.port);
    K.D(lathe([[0, -w / 2 - 0.016], [0.0065, -w / 2 - 0.016], [0.0065, -w / 2], [0, -w / 2]], { axis: "x", y: 0.086, z: 0.12, seg: 8 }), C.lime);
    K.D(bend([[0, by + 0.012, 0.19], [0, 0.145, 0.205], [0, 0.152, 0.27], [0, by + 0.018, 0.305]], 0.0055, { radial: 6, n: 10 }), C.black); // the carry handle
    K.put("B", side([[0.19, by + 0.008], [0.38, by + 0.008], [0.38, by + 0.022], [0.19, by + 0.03]], 0.032, { b: 0.003 }));
    K.put("B", side([[0.19, 0.04], [0.37, 0.045], [0.38, 0.055], [0.38, by - 0.004], [0.19, by - 0.004]], 0.046, { b: 0.004 }));
    vents(K, 4, 0.21, 0.37, 0.058, 0.026, 0.009, 0.023);
    barrel(K, 0.19, 0.662, by, 0.011);
    K.D(lathe([[0, 0.38], [0.007, 0.38], [0.007, 0.59], [0, 0.59]], { seg: 8, y: by - 0.02 }), C.metal);
    frontPost(K, 0.6, by, 0.034);
    device(K, "bird", 0.662, by, 0.011);
    bipod(K, 0.4, 0.565, by - 0.034);
    // the belt box under the receiver, the belt up into the feed tray on the left
    K.put("B", rbox(0.075, 0.11, 0.11, 0.008, -0.041, 0.115, 0.008));
    K.D(rbox(0.012, 0.016, 0.006, 0.008, -0.03, 0.172, 0.002), C.lime);
    for (let i = 0; i < 4; i++) K.D(lathe([[0, 0.084], [0.0055, 0.084], [0.0055, 0.12], [0.004, 0.124], [0.0035, 0.13], [0, 0.14]], { seg: 6, x: 0.031, y: 0.032 + i * 0.016 }), C.brass);
    K.D(rbox(0.004, 0.07, 0.03, 0.0265, 0.056, 0.11, 0.0012), C.black);
    grip(K, { top: 0.02 });
    guard(K, 0.015, 0.058, 0.014, { drop: 0.024 });
    K.put("B", side([[-0.1, 0.03], [-0.1, 0.098], [-0.36, 0.09], [-0.37, 0.08], [-0.37, -0.03], [-0.355, -0.036], [-0.12, 0.03]], w, { b: 0.005 }));
    K.D(rbox(0.046, 0.124, 0.012, 0, 0.03, -0.376, 0.004), C.black);
    bandBox(K, 0.05, 0.074, 0.075, 0.198);
    K.sticker(w / 2 + 0.0006, 0.06, -0.04, 0.07, 0.016);
  },
  drumlmg(K) {
    const by = 0.068, w = 0.034;
    K.put("A", side([[-0.095, 0.014], [0.2, 0.014], [0.21, 0.024], [0.225, 0.03], [0.225, 0.072], [-0.095, 0.072]], w, { b: 0.003 }));
    K.put("A", side([[-0.093, 0.07], [0.18, 0.07], [0.18, 0.083], [0.17, 0.09], [-0.075, 0.092], [-0.09, 0.086]], w - 0.002, { b: 0.004 }));
    K.D(side([[0.178, 0.07], [0.225, 0.07], [0.225, 0.085], [0.178, 0.093]], 0.022, { b: 0.002 }), C.metal);
    K.D(decalX(rr(0.068, 0.014, 0.003, 1, 0.075, 0.06), -(w / 2 + 0.0007)), C.port);
    K.D(rbox(0.003, 0.006, 0.12, -(w / 2 + 0.0015), 0.064, 0.045, 0.0012), C.metal);
    K.put("B", side([[0.225, 0.036], [0.4, 0.04], [0.41, 0.05], [0.41, 0.07], [0.225, 0.072]], 0.046, { b: 0.0045 }));
    K.put("B", side([[0.232, 0.075], [0.37, 0.078], [0.382, 0.086], [0.372, 0.1], [0.25, 0.101], [0.232, 0.092]], 0.032, { b: 0.0045 }));
    K.D(lathe([[0, 0.37], [0.0085, 0.37], [0.0085, 0.47], [0, 0.47]], { seg: 10, y: 0.09 }), C.metal);
    K.D(side([[0.462, by - 0.012], [0.49, by - 0.012], [0.49, 0.099], [0.462, 0.099]], 0.02, { b: 0.002 }), C.metal);
    barrel(K, 0.225, 0.662, by, 0.0105);
    frontPost(K, 0.63, by, 0.032, { ears: true });
    device(K, "slant", 0.662, by, 0.0105);
    bipod(K, 0.44, 0.6, by - 0.03);
    K.D(rbox(0.026, 0.03, 0.056, 0, 0.006, 0.135, 0.004), C.metal);
    drumMag(K, { y: -0.052, z: 0.135 });
    grip(K, { top: 0.018, rake: 0.38, d: 0.03 });
    guard(K, 0.015, 0.06, 0.014, { drop: 0.022 });
    K.put("B", side([[-0.095, 0.072], [-0.37, 0.062], [-0.38, 0.054], [-0.38, -0.045], [-0.37, -0.055], [-0.27, -0.058], [-0.245, -0.022], [-0.095, 0.014]], 0.038, { b: 0.005 }));
    K.D(rbox(0.04, 0.104, 0.008, 0, 0.004, -0.384, 0.003), C.metal);
    bandBox(K, 0.049, 0.07, 0.068, 0.236);
    K.sticker(w / 2 + 0.0006, 0.04, 0.0, 0.06, 0.014);
  },
  rocket(K) {
    const by = 0.1;
    K.put("A", lathe([[0, -0.441], [0.026, -0.441], [0.03, -0.45], [0.036, -0.445], [0.036, -0.41], [0.023, -0.37], [0.023, 0.4], [0.027, 0.403], [0.027, 0.425], [0.0215, 0.425], [0.0215, 0.41], [0, 0.41]], { seg: 14, y: by }));
    K.barrelEnd = 0.425; // (the tube's mouth)
    K.D(disc(0.025, 0, by, -0.4405, -1, 12), C.port);
    K.put("B", lathe([[0, -0.15], [0.027, -0.15], [0.031, -0.14], [0.031, 0.11], [0.027, 0.12], [0, 0.12]], { seg: 14, y: by, flat: true }));
    // the trigger group and its grip, the front grip on a clamp
    K.D(side([[-0.035, 0.03], [0.075, 0.03], [0.075, 0.08], [-0.035, 0.08]], 0.024, { b: 0.003 }), C.metal);
    grip(K, { top: 0.034, h: 0.1 });
    guard(K, 0.016, 0.07, 0.03, { drop: 0.024 });
    K.D(lathe([[0, 0.19], [0.026, 0.19], [0.026, 0.215], [0, 0.215]], { seg: 14, y: by }), C.metal);
    K.put("B", side([[0.215, 0.08], [0.19, 0.08], [0.185, -0.01], [0.2, -0.016], [0.215, 0.0]], 0.026, { b: 0.004 }));
    // the optic on its bracket (left), the flip-up irons with lime dots
    K.D(rbox(0.03, 0.012, 0.03, 0.032, by + 0.012, 0.1, 0.003), C.black);
    K.D(lathe([[0, 0.054], [0.012, 0.054], [0.014, 0.06], [0.014, 0.13], [0.016, 0.145], [0.0135, 0.145], [0.0135, 0.141], [0, 0.141]], { seg: 10, x: 0.05, y: by + 0.022 }), C.black);
    K.D(disc(0.0134, 0.05, by + 0.022, 0.1414, 1, 10), C.lens);
    K.D(disc(0.01, 0.05, by + 0.022, 0.0534, -1, 10), C.eye);
    peep(K, 0.13, by + 0.022);
    K.D(side([[0.322, by + 0.02], [0.338, by + 0.02], [0.334, by + 0.044], [0.326, by + 0.044]], 0.012, { b: 0.0015 }), C.black);
    K.D(rbox(0.0035, 0.006, 0.0035, 0, by + 0.047, 0.33, 0.001), C.lime);
    // the loaded warhead: its boom in the tube, the body, a lime nose
    K.D(lathe([[0, 0.4], [0.012, 0.4], [0.012, 0.455], [0.016, 0.46], [0.038, 0.5], [0.042, 0.53], [0.042, 0.585], [0.03, 0.63], [0.02, 0.664], [0, 0.664]], { seg: 14, y: by }), C.metal);
    K.D(lathe([[0, 0.66], [0.0205, 0.66], [0.009, 0.69], [0.004, 0.7], [0, 0.705]], { seg: 14, y: by }), C.lime);
    K.muzzle = [0, by, 0.425];
    K.ahead = 0.705 - 0.425;
    bandRing(K, 0.0255, by, 0.25);
    K.sticker(0.031 * Math.cos(Math.PI / 14) + 0.0006, by, -0.02, 0.07, 0.011);
  },
  grenadelauncher(K) {
    const by = 0.09, cy = by - 0.042, R = 0.062;
    // the six-shot cylinder (flutes between the chambers), its spindle
    const S = [];
    for (let i = 0; i < 24; i++) {
      const a = Math.PI / 2 + (i / 24) * Math.PI * 2, r = i % 4 === 2 ? R - 0.008 : i % 4 === 0 ? R : R - 0.0015;
      S.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    K.put("B", prism(S, 0.072, 0.22, { y: cy, b: 0.004 }));
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      K.D(disc(0.0165, Math.cos(a) * 0.042, cy + Math.sin(a) * 0.042, 0.2206, 1, 10), C.port);
    }
    K.D(lathe([[0, 0.06], [0.009, 0.06], [0.009, 0.235], [0, 0.235]], { seg: 8, y: cy }), C.metal);
    // the frame: its block, the top strap over the cylinder, the front plate
    K.put("A", side([[-0.06, 0.02], [0.072, 0.02], [0.072, 0.124], [-0.05, 0.124], [-0.06, 0.112]], 0.04, { b: 0.004 }));
    K.put("A", side([[0.06, 0.112], [0.25, 0.112], [0.25, 0.124], [0.06, 0.124]], 0.03, { b: 0.003 }));
    K.put("A", side([[0.22, -0.004], [0.248, -0.004], [0.248, 0.124], [0.22, 0.124]], 0.036, { b: 0.004 }));
    barrel(K, 0.248, 0.415, by, 0.027);
    device(K, "crown", 0.415, by, 0.027, { bore: 0.0205 });
    K.D(lathe([[0, 0.31], [0.03, 0.31], [0.03, 0.345], [0, 0.345]], { seg: 12, y: by }), C.metal);
    K.put("B", side([[0.345, by - 0.022], [0.315, by - 0.022], [0.31, -0.03], [0.328, -0.036], [0.345, -0.01]], 0.028, { b: 0.004 }));
    holo(K, 0.13, 0.124);
    arStock(K, { z0: -0.06, y: 0.085, zEnd: -0.3 });
    grip(K, { top: 0.024 });
    guard(K, 0.016, 0.066, 0.02, { drop: 0.024 });
    bandRing(K, 0.0285, by, 0.262);
    K.sticker(0.02 + 0.0006, 0.074, 0.006, 0.055, 0.013);
  },
  crossbow(K) {
    const by = 0.078, bolt = by + 0.0045;
    K.put("B", side([[0.2, 0.06], [0.2, 0.04], [0.18, 0.032], [0.07, 0.026], [0.014, 0.024], [0.008, 0.0], [0.0, -0.03], [-0.008, -0.056], [-0.02, -0.064], [-0.042, -0.064], [-0.05, -0.05], [-0.06, -0.02], [-0.09, 0.0], [-0.33, -0.04], [-0.345, -0.034], [-0.345, 0.075], [-0.33, 0.084], [-0.1, 0.086], [-0.06, 0.07], [-0.03, 0.06]], 0.042, { b: 0.005 }));
    K.D(rbox(0.044, 0.124, 0.01, 0, 0.02, -0.35, 0.004), C.black);
    // the flight rail and its groove, the riser, the limbs (flat, upright), lime cams at their tips, the string drawn back
    K.put("A", side([[-0.04, 0.058], [0.52, 0.058], [0.53, 0.064], [0.53, by], [-0.03, by], [-0.04, 0.072]], 0.03, { b: 0.003 }));
    K.D(decalY(rr(0.006, 0.46, 0.003, 1, 0, 0.3), by + 0.0006), C.port);
    K.put("A", side([[0.47, 0.03], [0.535, 0.03], [0.545, 0.045], [0.545, 0.076], [0.47, 0.076]], 0.056, { b: 0.005 }));
    for (const s of [-1, 1]) {
      K.put("A", bend([[s * 0.026, 0, 0.52], [s * 0.12, 0, 0.53], [s * 0.22, 0, 0.505], [s * 0.3, 0, 0.455]], 0.0085, { radial: 6, n: 10 }).scale(1, 2.2, 1).translate(0, 0.068, 0));
      K.D(lathe([[0, 0.06], [0.02, 0.06], [0.02, 0.076], [0, 0.076]], { axis: "y", x: s * 0.3, z: 0.455, seg: 12 }), C.lime);
      K.D(bend([[s * 0.3, 0.068, 0.455], [s * 0.004, bolt, 0.06]], 0.0016, { radial: 4, n: 1 }), C.string);
    }
    K.D(rbox(0.03, 0.014, 0.03, 0, by + 0.007, 0.05, 0.003), C.metal);
    // the bolt: its shaft on the rail, a steel broadhead, lime vanes
    K.barrel(lathe([[0, 0.06], [0.0042, 0.06], [0.0042, 0.57], [0, 0.57]], { seg: 8, y: bolt }), C.black);
    K.barrel(lathe([[0, 0.565], [0.0055, 0.57], [0.0075, 0.585], [0, 0.61]], { seg: 8, y: bolt }), C.steel);
    for (const a of [Math.PI, Math.PI / 3, -Math.PI / 3]) K.D(side([[0.07, 0.003], [0.13, 0.003], [0.085, 0.016]], 0.0012, { b: 0 }).rotateZ(a).translate(0, bolt, 0), C.lime);
    K.muzzle = [0, bolt, 0.61];
    K.D(bend([[-0.026, 0.05, 0.535], [-0.034, 0.04, 0.58], [0, 0.03, 0.602], [0.034, 0.04, 0.58], [0.026, 0.05, 0.535]], 0.005, { radial: 6, n: 12 }), C.metal);
    scope(K, -0.06, 0.13, by, { h: 0.05, ro: 0.02, rt: 0.011, re: 0.016, rings: [-0.022, 0.03] });
    guard(K, 0.015, 0.07, 0.026, { drop: 0.024 });
    bandBox(K, 0.034, 0.026, 0.068, 0.25, 0.012, 0.006);
    K.sticker(0.021 + 0.0006, 0.03, -0.22, 0.07, 0.016);
  },
};
// a new id in the arsenal is drawn as its class's own
const BY_CLASS = { pistol: "service", smg: "tacticalsmg", rifle: "carbine", lmg: "beltlmg", shotgun: "pump", marksman: "marksman", sniper: "bolt", launcher: "rocket" };

const made = new Map();
/** Gun `id`'s geometry (see the header), built once; null for an id the arsenal doesn't have. */
export function gunRecipe(id) {
  if (made.has(id)) return made.get(id);
  const G = GUNS[id];
  if (!G) return null;
  const K = kit();
  (BUILD[id] ?? BUILD[BY_CLASS[G.cls]] ?? BUILD.carbine)(K);
  const merge = (L) => (L.length ? mergeGeometries(L) : null);
  const R = { paint: merge(K.P.A), paint2: merge(K.P.B), detail: merge(K.P.D), band: merge(K.P.band), stickers: K.stickers, muzzle: K.muzzle ?? [0, 0.06, 0.5], barrelEnd: K.barrelEnd, ahead: K.ahead, sight: K.sight ?? null, mag: null };
  if (K.mag) { const n = (k) => K.P.D.slice(0, k).reduce((t, g) => t + g.attributes.position.count, 0); R.mag = { mid: K.mag[0], top: K.mag[1], from: n(K.mag[2]), to: n(K.mag[3]) }; }
  const box = new THREE.Box3();
  let tris = 0;
  for (const g of [R.paint, R.paint2, R.detail, R.band]) if (g) g.computeBoundingBox(), box.union(g.boundingBox), (tris += g.attributes.position.count / 3);
  R.box = box;
  R.length = box.max.z - box.min.z;
  R.tris = tris + R.stickers.length * 4; // (each sticker: a quad either side)
  made.set(id, R);
  return R;
}

/**
 * How much bigger the paint is drawn for a wrap (guns3d shrinks the mesh back by as much): a wrap's skin is laid in the
 * model's own space at 0.6 to 0.9 tiles a meter (wrapskin.js), under one tile across a gun; drawn this much bigger, its
 * pattern repeats about 1.5 + 1.5 x length times along the gun (a pistol ~1.8, a rifle ~2.9, a heavy sniper ~3.6).
 */
export function wrapUnits(id) {
  const L = gunRecipe(id)?.length ?? 0.9;
  return Math.round(((1.5 + 1.5 * L) / (0.8 * L)) * 4) / 4;
}
