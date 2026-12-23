// The Sky Gondolas' cabin (scene.js draws one instanced per cabin on the lines, and one round every rider): a Sendy
// Universe pod of its own. A rounded body like a pebble (a superellipse in plan, a full skirt, a barrel of curved glass,
// a domed roof), a stripe in its line's colour round the skirt, double sliding doors on its right, a ski rack on its
// left, two facing benches inside; on the roof, a ring of little turned balusters and two crystal finials (a touch of
// the Crystal Palace's balustrade), and a gilt-scrolled hanger arm down from the grip on the cable.
//
// Its size is the Sendling's (the owner, 2026-12-06: "so the sendling fits all the way inside"): measured seated, in
// every wardrobe piece and the ski kit (tools/cabin-fit-steps.js), with room to spare; CABIN holds it all.
//
// Frame of reference: the origin is the grip on the cable, +y up, +z the way the cabin goes, +x its right (its doors).
// Three geometries, so three draws for every cabin in the world: the frame (opaque, painted with vertex colours), the
// glass (see-through), the stripe (lit, in the line's colour: scene.js gives each instance its colour).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SKY_PORT } from "./resort.js";

/**
 * The cabin's measures (m, from the grip): `floor` down to the top of its floor, `h` floor to ceiling, `w` and `d` its
 * outer half-width and half-depth at the windows, `sill` and `header` the windows' bottom and top over the floor; the
 * rider's seat (`seat`: where the Sendling's root sits, on the back bench, facing +z: over to the right of the middle,
 * so it and a pet at its left side sit centred); `eye` (first person, sat in it); `mid` (its middle, the view from
 * outside it looks at); `top` its roof's highest point (the finials).
 */
export const CABIN = (() => {
  const { floor, seat, cabin } = SKY_PORT, { w, d, h } = cabin, sill = 0.55, header = h - 0.24, seatUp = floor - seat;
  // (the rider's root a little right and back of the middle: seated in every piece it wears it reaches 1.51 m to its
  // left with a pet, 1.13 m to its right with a flag, 1.19 m back with a space suit's pack, 0.76 m forward to its boots,
  // 0.65 m under the seat and 1.75 m over it in a tree-topper hat: tools/cabin-fit-steps.js)
  return {
    floor,
    h,
    w,
    d,
    sill,
    header,
    seat: { x: 0.19, y: -seat, z: -0.55 },
    bench: { up: seatUp, depth: 0.86, back: -1.32, front: 1.36 },
    eye: { x: 0.19, y: -seat + 0.85, z: -0.25 },
    mid: -floor + h / 2,
    roof: -floor + h,
    top: -floor + h + 0.62,
  };
})();

const PEARL = "#f6f3ec", IVORY = "#ece5d6", GOLD = "#f0cf7c", STEEL = "#8d939c", FLOOR = "#3a3440", CUSHION = "#e9e2ee", GREEN = "#9ee81f", CRYSTAL = "#dff2ff", SEAM = "#cfc6b6";
const SEG = 40; // round the body
const N = 4; // its plan's roundness (a superellipse: 2 an ellipse, higher squarer)

/** A point round the body's plan at angle a (0 = +z, the way it goes; π/2 = +x, its doors), at scale k. */
function plan(a, k, out = [0, 0]) {
  const c = Math.cos(a), s = Math.sin(a);
  out[0] = CABIN.w * k * Math.sign(s) * Math.abs(s) ** (2 / N);
  out[1] = CABIN.d * k * Math.sign(c) * Math.abs(c) ** (2 / N);
  return out;
}
/** The body's outline up its side: [height over the floor, scale]. */
const SKIRT = [[-0.2, 0.6], [-0.15, 0.8], [-0.07, 0.92], [0.06, 0.97], [0.22, 0.995], [CABIN.sill, 1.0]];
const ROOF = [[CABIN.header, 1.0], [CABIN.h - 0.06, 0.99], [CABIN.h + 0.02, 0.965], [CABIN.h + 0.12, 0.9], [CABIN.h + 0.22, 0.76], [CABIN.h + 0.3, 0.55], [CABIN.h + 0.34, 0.3], [CABIN.h + 0.355, 0]];
const GLASS = [[CABIN.sill + 0.02, 0.985], [CABIN.sill + 0.5, 1.015], [(CABIN.sill + CABIN.header) / 2 + 0.3, 1.025], [CABIN.header - 0.25, 1.015], [CABIN.header - 0.02, 0.985]];

const col = new THREE.Color();
/** Paints every vertex of g one colour (a vertex colour attribute), returns g. */
function paint(g, hex) {
  col.set(hex);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) (a[i * 3] = col.r), (a[i * 3 + 1] = col.g), (a[i * 3 + 2] = col.b);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}
/** A band of the body between rings (profile: [over the floor, scale]), facing out (or in), painted one colour per
 *  span (colors[i] for the span from ring i to i+1, or one colour); its normals smooth round it. */
function band(profile, colors, { inward = false, inset = 0 } = {}) {
  const pos = [], idx = [], cols = [];
  const p = [0, 0];
  for (let r = 0; r < profile.length; r++) {
    const [y, k] = profile[r];
    for (let s = 0; s <= SEG; s++) {
      plan((s / SEG) * Math.PI * 2, k, p);
      const shrink = inset ? Math.max(0, 1 - inset / Math.max(0.01, Math.hypot(p[0], p[1]))) : 1;
      pos.push(p[0] * shrink, -CABIN.floor + y, p[1] * shrink);
    }
  }
  const row = SEG + 1;
  for (let r = 0; r < profile.length - 1; r++)
    for (let s = 0; s < SEG; s++) {
      const a = r * row + s, b = a + 1, c = a + row, d = c + 1;
      if (inward) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // (painted by span: split per span so each has its own colour without blending across the ring)
  if (Array.isArray(colors)) {
    const parts = [];
    for (let r = 0; r < profile.length - 1; r++) parts.push(paint(band([profile[r], profile[r + 1]], colors[r], { inward, inset }), colors[r]));
    return mergeGeometries(parts);
  }
  return paint(g, colors);
}
/** A flat disc closing the body's plan at height y over the floor (scale k), facing up or down. */
function disc(y, k, hex, up = true) {
  const pos = [0, -CABIN.floor + y, 0], idx = [], p = [0, 0];
  for (let s = 0; s <= SEG; s++) plan((s / SEG) * Math.PI * 2, k, p), pos.push(p[0], -CABIN.floor + y, p[1]);
  for (let s = 1; s <= SEG; s++) up ? idx.push(0, s, s + 1) : idx.push(0, s + 1, s);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, hex);
}
const boxAt = (hex, w, h, d, x, y, z, ry = 0) => paint(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), hex);
const cylAt = (hex, r0, r1, h, x, y, z, seg = 8) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), hex);
/** A strip standing on the body's side at angle a (a mullion, a door's edge), from y0 to y1 over the floor. */
function post(a, y0, y1, hex, width = 0.07, proud = 0.03) {
  const p = plan(a, 1.0), nx = Math.sin(a), nz = Math.cos(a), k = 1 + proud / Math.hypot(p[0], p[1]);
  return paint(new THREE.BoxGeometry(width, y1 - y0, 0.06).rotateY(Math.atan2(nx, nz)).translate(p[0] * k, -CABIN.floor + (y0 + y1) / 2, p[1] * k), hex);
}
/** The angle round the plan where it meets the side at x (on the right, z = 0 at π/2) offset along z by dz. */
const sideAngle = (dz, right = true) => {
  // (the side is near flat there: find the angle whose point is at z = dz)
  let lo = right ? 0 : Math.PI, hi = right ? Math.PI : 2 * Math.PI;
  const p = [0, 0];
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    plan(m, 1, p);
    if (right ? p[1] > dz : p[1] < dz) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
};

/** A turned baluster (the palace's, small): its outline turned round, from y0 up `h` m. */
function baluster(x, y0, z, h) {
  const pts = [[0.022, 0], [0.034, 0.08], [0.02, 0.2], [0.028, 0.45], [0.042, 0.62], [0.02, 0.85], [0.03, 0.92], [0.03, 1]].map(([r, t]) => new THREE.Vector2(r * (h / 0.2), t * h));
  return paint(new THREE.LatheGeometry(pts, 6).translate(x, y0, z), PEARL);
}

/** The cabin's three geometries: { frame, glass, stripe }. */
export function cabinGeometries() {
  const C = CABIN, fl = -C.floor, F = [];
  // the body: skirt (outside and in), the floor, the roof and its dome, the ceiling inside, the windows' frames
  F.push(band(SKIRT, PEARL));
  F.push(band([[0, 0.985], [C.sill, 0.985]], IVORY, { inward: true, inset: 0.06 }));
  F.push(disc(0, 0.94, FLOOR, true), disc(-0.2, 0.6, PEARL, false));
  F.push(band(ROOF.slice(0, 3), [PEARL, GREEN]), band(ROOF.slice(2), PEARL));
  F.push(disc(C.header - 0.02, 0.97, IVORY, false), band([[C.header - 0.02, 0.97], [C.header + 0.02, 0.97]], IVORY, { inward: true }));
  F.push(band([[C.sill - 0.02, 1.012], [C.sill + 0.05, 1.012]], GOLD), band([[C.header - 0.05, 1.012], [C.header + 0.02, 1.012]], GOLD)); // gilt sill and header
  // corner posts and mullions round the glass (the doors' edges on the right, z ±0.62)
  for (const a of [0.7, Math.PI - 0.7, Math.PI + 0.7, 2 * Math.PI - 0.7, 0, Math.PI]) F.push(post(a, C.sill, C.header, PEARL, 0.09));
  const L = [sideAngle(0.62), sideAngle(0), sideAngle(-0.62)];
  for (const a of L) F.push(post(a, -0.05, C.header, a === L[1] ? SEAM : PEARL, a === L[1] ? 0.03 : 0.09));
  F.push(post(sideAngle(-0.2, false), C.sill, C.header, PEARL, 0.07), post(sideAngle(0.2, false), C.sill, C.header, PEARL, 0.07));
  // the doors' handles (gilt, a bar each side of the seam) and the step under them
  const pr = plan(Math.PI / 2, 1.0);
  for (const z of [-0.14, 0.14]) F.push(boxAt(GOLD, 0.05, 0.32, 0.04, pr[0] + 0.05, fl + C.sill + 0.25, z));
  F.push(boxAt(PEARL, 0.18, 0.05, 1.3, pr[0] * 0.96, fl - 0.2, 0));
  // the ski rack on the left: two gilt rails on brackets
  const pl = plan(-Math.PI / 2, 1.0);
  for (const y of [0.2, C.sill + 0.05]) {
    F.push(boxAt(GOLD, 0.05, 0.05, 1.5, pl[0] - 0.12, fl + y, 0));
    for (const z of [-0.6, 0.6]) F.push(boxAt(STEEL, 0.14, 0.04, 0.04, pl[0] - 0.06, fl + y, z));
  }
  // inside: the back bench (yours, facing the way it goes) and the front one facing it, cushioned, on pearl plinths
  const B = C.bench;
  for (const [z0, dir] of [[B.back, 1], [B.front, -1]]) {
    const zc = z0 + (dir * B.depth) / 2, bw = 2 * (insideAt(z0 - dir * 0.08) - 0.04);
    F.push(boxAt(PEARL, bw, B.up - 0.1, B.depth - 0.04, 0, fl + (B.up - 0.1) / 2, zc));
    F.push(boxAt(CUSHION, bw, 0.1, B.depth, 0, fl + B.up - 0.05, zc));
    F.push(boxAt(CUSHION, bw, 0.62, 0.1, 0, fl + B.up + 0.31, z0 - dir * 0.02));
  }
  // the roof: a ring of little turned balusters round its shoulder, a gilt rail on them, two crystal finials
  const rh = 0.2, ry = fl + C.h + 0.21, p = [0, 0];
  for (let s = 0; s < 16; s++) {
    plan((s / 16) * Math.PI * 2 + Math.PI / 16, 0.78, p);
    F.push(baluster(p[0], ry, p[1], rh));
  }
  {
    const pts = [];
    for (let s = 0; s <= 48; s++) plan((s / 48) * Math.PI * 2, 0.78, p), pts.push(new THREE.Vector3(p[0], ry + rh + 0.01, p[1]));
    F.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, 0.022, 5, true), GOLD));
  }
  for (const z of [-C.d * 0.6, C.d * 0.6]) {
    const fy = fl + C.h + 0.27;
    F.push(cylAt(GOLD, 0.05, 0.08, 0.12, 0, fy + 0.06, z, 8));
    F.push(paint(new THREE.OctahedronGeometry(0.12, 0).scale(0.8, 2.2, 0.8).translate(0, fy + 0.37, z), CRYSTAL));
  }
  // the hanger: the grip on the cable (rollers on it), an arm swept down and round in a gilt scroll, the yoke on the roof
  F.push(boxAt(STEEL, 0.26, 0.3, 0.62, 0, -0.12, 0));
  for (const z of [-0.2, 0.2]) F.push(paint(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12).rotateZ(Math.PI / 2).translate(0, 0.06, z), GOLD));
  const top = fl + C.h + 0.4;
  const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.26, 0), new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0.22, (-0.6 + top) / 2, 0), new THREE.Vector3(0.05, top + 0.12, 0), new THREE.Vector3(0, top, 0)]);
  F.push(paint(new THREE.TubeGeometry(arm, 20, 0.06, 7, false), STEEL));
  F.push(paint(new THREE.TorusGeometry(0.12, 0.022, 5, 14, Math.PI * 1.4).rotateY(Math.PI / 2).translate(0, -0.72, 0.13), GOLD), paint(new THREE.TorusGeometry(0.12, 0.022, 5, 14, Math.PI * 1.4).rotateY(-Math.PI / 2).rotateX(Math.PI).translate(0, -0.72, -0.13), GOLD));
  F.push(boxAt(STEEL, 0.14, 0.07, C.d * 0.7, 0, top - 0.04, 0), cylAt(GOLD, 0.1, 0.14, 0.1, 0, top - 0.06, 0, 10));
  const frame = mergeGeometries(F.map(clean));

  // the glass: one barrel of curved panes round the body between the sill and the header (the doors' too)
  const glass = band(GLASS, "#ffffff");
  glass.deleteAttribute("color");
  // the stripe: a band in the line's colour round the skirt, just proud of it
  const stripe = band([[0.16, 1.006], [0.36, 1.008]], "#ffffff");
  stripe.deleteAttribute("color");
  return { frame, glass, stripe };
}
/** g as mergeGeometries wants every part: position, normal and colour only, and an index. */
function clean(g) {
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
  if (!g.index) {
    const n = g.attributes.position.count, idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  return g;
}
/** How far across the inside of the body reaches at z (m from its middle), `inset` in from its outer skin. */
export function insideAt(z, inset = 0.08) {
  const W = CABIN.w * 0.985 - inset, D = CABIN.d * 0.985 - inset, t = Math.min(1, Math.abs(z) / D);
  return W * (1 - t ** N) ** (1 / N);
}
