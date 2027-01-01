// Sendy Universe's sports stadiums, drawn (sports/arenas.js what each one is, layout-spiral.js where it stands): each in
// the Send Colosseum's manner (sports/scene.js romanFacade): storeys of arches round the back of its stands, a
// half-column at every bay's edge, a marble ledge round each storey, an attic with a brazier every few bays, its stands
// stepping down to its field; each its own shape and stone, its seats in its sport's colours, its field painted for its
// sport with the sport's own furniture on it; and the Crystal Palace's touch: gilt keystones, cornice and gate, a gem of
// its sport's colour in every bay of the attic (lit at night), and a crown of the palace's crystal of its own (crystal
// masts under an awning, light pylons, light towers, a glass dome with gilt ribs or a ring of icicles, corner spires, a
// sunburst of rays, a crystal vault, an obelisk). Every stadium in one set of merged meshes (stone, gilt, crystal,
// glass, the glow, the fields' one atlas): six draws for them all. Its walls and stands are colliders (walk in through
// the main gate, climb the stands, stand on the attic); a ring of light on its field, a crystal over it, is a portal to
// the sport's own page that asks first (world.js adds A.rings to its portals; on the field, not in the gate, so walking
// in to look round never asks).
//
//   const A = buildArenas(root, layout, colliders);   A.rings   A.group
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, paint, toy } from "../mats.js";
import { BUILDING_GLOW, linearOf, luminance } from "../building-neon.js";
import { nightLit } from "../neon.js";
import { crystalMaterial } from "../palace.js";
import { paintDiamond } from "./diamond-draw.js";
import { BAGS, FT, HOME, MOUND, chalk } from "./rules/diamond.js";
import { ARENA, GATE_H, GATE_W, footDist, inGate, outline, standsTop, toWorld, wallTop } from "./arenas.js";
import { clampAbs } from "../../helpers.js";
import { atOnce } from "../../engine/breath.js";

const GOLD = "#e2b65a", PEARL = "#f4f0ff", WARM = "#ffb340", WHITE = "#ffffff";
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
const strip = (geo, keep = []) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && !keep.includes(k)) g.deleteAttribute(k);
  return g;
};
/** A neon colour at the buildings' one glow level, as a vertex colour on the white neon material (as palace.js's). */
const glowPaint = (geo, hex) => paint(geo, hex, 1 / luminance(...linearOf(hex)));
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const prism = (r0, r1, y0, y1, sides = 6, x = 0, z = 0) => new THREE.CylinderGeometry(r1, r0, y1 - y0, sides).translate(x, (y0 + y1) / 2, z);
const cone = (r, h, x, y, z, sides = 6) => new THREE.ConeGeometry(r, h, sides).translate(x, y + h / 2, z);
const gem = (r, x, y, z) => new THREE.OctahedronGeometry(r).translate(x, y, z);
/** A beam from a to b ([x, y, z]), w across and h deep. */
function beam(a, b, w, h) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
  return new THREE.BoxGeometry(len, h, w).rotateZ(Math.atan2(dy, flat)).rotateY(Math.atan2(-dz, dx)).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}
/** A flat polygon's part on the side s·x ≥ GATE_W (Sutherland–Hodgman; points [x, y, z]). */
function clipSide(poly, s) {
  const out = [], f = (p) => s * p[0] - GATE_W;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if (fp >= 0 !== fq >= 0) {
      const t = fp / (fp - fq);
      out.push(p.map((v, k) => v + (q[k] - v) * t));
    }
  }
  return out;
}
/** A flat polygon less the main gate's way (|x| < GATE_W on the +z side): itself, or its parts either side. */
const outsideGate = (poly) => (poly.some(([x, , z]) => z > 0 && Math.abs(x) < GATE_W - 1e-6) ? [-1, 1].map((s) => clipSide(poly, s)).filter((p) => p.length >= 3) : [poly]);
/** Flat polygons into one geometry (vertex colours, flat normals). */
function quads() {
  const pos = [], col = [];
  const poly = (pts, hex) => {
    const k = new THREE.Color(hex);
    // (a fan; a triangle with no area is left out: a corner gone sharp, a dome's tip)
    for (let m = 1; m + 1 < pts.length; m++) {
      const p = pts[0], q = pts[m], r = pts[m + 1];
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-6) continue;
      for (const s of [p, q, r]) pos.push(s[0], s[1], s[2]), col.push(k.r, k.g, k.b);
    }
  };
  return {
    poly,
    quad: (a, b, c, d, hex) => poly([a, b, c, d], hex),
    /** a quad less the main gate's way */
    cut: (pts, hex) => outsideGate(pts).forEach((p) => poly(p, hex)),
    geo() {
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    },
  };
}

// --- its lines -------------------------------------------------------------------------------------------------------
/** The footprint's line and the same points `d` m in (each sample moved in along its normal, held inside the smaller
 *  footprint: its corners go sharp once d passes their radius), all with the same samples so bands match up. */
function loopsOf(S, per = 0.6) {
  const base = outline(S, 0, per);
  return { base, at: (d) => base.map(([x, z, nx, nz]) => [clampAbs(x - nx * d, S.ax - d), clampAbs(z - nz * d, S.az - d)]) };
}
/** Where a line `inset` m in crosses x on the +z side (the gate's way: bisection on the footprint). */
function zAt(S, x, inset) {
  let lo = 0, hi = S.az + 1;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (footDist(S, x, m, inset) < 0) lo = m;
    else hi = m;
  }
  return lo;
}
/** The point `inset` m in on the bearing a (from +z toward +x). */
function rayPt(S, a, inset) {
  const sx = Math.sin(a), sz = Math.cos(a);
  let lo = 0, hi = Math.max(S.ax, S.az) + 1;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (footDist(S, sx * m, sz * m, inset) < 0) lo = m;
    else hi = m;
  }
  return [sx * lo, sz * lo];
}
/** The arcade's bays round the footprint's face by arc length: the main gate's (its arch 2 × GATE_W) at +z's middle,
 *  the rest equal, about 3 m. Each: its ends a and c, its middle m (on the chord), width w, outward yaw. */
function baysOf(S) {
  const pts = outline(S, 0, 0.2), n = pts.length, len = [0];
  for (let i = 1; i <= n; i++) len.push(len[i - 1] + Math.hypot(pts[i % n][0] - pts[i - 1][0], pts[i % n][1] - pts[i - 1][1]));
  const total = len[n];
  const pick = (u) => {
    u = ((u % total) + total) % total;
    let i = 0;
    while (i < n - 1 && len[i + 1] < u) i++;
    const k = (u - len[i]) / Math.max(1e-6, len[i + 1] - len[i]), a = pts[i], c = pts[(i + 1) % n];
    return [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k];
  };
  const gw = GATE_W + 0.45, rest = total - 2 * gw, N = Math.max(8, Math.round(rest / 3)), w = rest / N;
  const starts = [-gw, ...Array.from({ length: N }, (_, k) => gw + k * w)], out = [];
  for (let i = 0; i <= N; i++) {
    const u0 = starts[i], u1 = i < N ? starts[i + 1] : total - gw, a = pick(u0), c = pick(u1);
    const tx = c[0] - a[0], tz = c[1] - a[1], k = Math.hypot(tx, tz) || 1, m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    let nx = tz / k, nz = -tx / k;
    if (nx * m[0] + nz * m[1] < 0) (nx = -nx), (nz = -nz);
    out.push({ i, a, c, m, w: k, n: [nx, nz], yaw: Math.atan2(nx, nz), gate: i === 0 });
  }
  return out;
}
/** A bay's arches (as romanFacade's): w wide, h high, its opening archW wide springing at `spring`; its face at z 0. */
function archGeo(w, h, archW, spring) {
  const s = new THREE.Shape(), hw = w / 2, r = archW / 2;
  s.moveTo(-hw, 0);
  s.lineTo(-r, 0);
  s.lineTo(-r, spring);
  s.absarc(0, spring, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(hw, 0);
  s.lineTo(hw, h);
  s.lineTo(-hw, h);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.6, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.6);
}
const inBay = (geo, b, y = 0) => geo.rotateY(b.yaw).translate(b.m[0], y, b.m[1]);

// --- the fields ------------------------------------------------------------------------------------------------------
/**
 * Baseball's diamond in a field W × L (m): the real one (rules/diamond.js) at the scale `k` that fits, home on the far side
 * from the gate (-z), first base on its right (-x). at(x, z): a spot of the real field, here.
 */
export function diamondOf(W, L) {
  const s = Math.min(W, L) * 0.34, k = s / (90 * FT), z0 = -L * 0.3 - HOME[1] * k, at = (x, z) => [x * k, z0 + z * k];
  return { s, k, z0, at, home: at(...HOME), first: at(...BAGS[1]), second: at(...BAGS[2]), third: at(...BAGS[3]), mound: at(...MOUND) };
}
/** Its chalk as far as the stands' round wall, r from the middle: { id, a: [x, z], b: [x, z] }. */
const chalkOf = (D, r) => chalk().map(({ id, a, b }) => {
  const p = D.at(...a), q = D.at(...b), dx = q[0] - p[0], dz = q[1] - p[1], A = dx * dx + dz * dz, B = p[0] * dx + p[1] * dz;
  const t = Math.min(1, (-B + Math.sqrt(Math.max(0, B * B - A * (p[0] ** 2 + p[1] ** 2 - r * r)))) / A);
  return { id, a: p, b: [p[0] + dx * t, p[1] + dz * t] };
});
/** Where on its field the portal to its sport's page stands (its own frame): the centre spot, the pitcher's mound, or
 *  on a court with a net across its middle, the far court's middle (home from the page is 4.5 m on toward the gate). */
export function playSpot(S) {
  const F = S.wall + S.tiers.depth, W = 2 * (S.ax - F), L = 2 * (S.az - F);
  if (S.field === "baseball") return diamondOf(W, L).mound;
  if (S.field === "tennis" || S.field === "volleyball") return [0, -L / 4];
  return [0, 0];
}
/** Bowling's lanes across a hall W wide: their middles. */
export const lanesOf = (W) => [-0.375, -0.125, 0.125, 0.375].map((k) => k * W);
const CHALK_W = 0.032, CHALK_Y = 0.047; // m: the small ball park's chalk: how wide, how high it's drawn
const ln = (c, w = 0.08, col = "#f6f2ff") => ((c.strokeStyle = col), (c.lineWidth = w));
const rect = (c, x, z, w, l) => c.strokeRect(x, z, w, l);
const circ = (c, x, z, r, fill = null) => {
  c.beginPath();
  c.arc(x, z, r, 0, Math.PI * 2);
  if (fill) (c.fillStyle = fill), c.fill();
  else c.stroke();
};
/** Each field's paint (metres, its middle at 0, +z toward the gate, down the canvas), its ground colour first. */
const PAINT = {
  soccer: { base: "#2a8a3e", draw(c, W, L) {
    for (let k = 0; k < 10; k++) ((c.fillStyle = k % 2 ? "#2f9645" : "#2a8a3e"), c.fillRect(-W / 2, -L / 2 + (k * L) / 10, W, L / 10));
    const m = 0.45, w = W - 2 * m, l = L - 2 * m;
    ln(c);
    rect(c, -w / 2, -l / 2, w, l);
    c.beginPath(), c.moveTo(-w / 2, 0), c.lineTo(w / 2, 0), c.stroke();
    circ(c, 0, 0, W * 0.14);
    circ(c, 0, 0, 0.1, "#f6f2ff");
    for (const s of [-1, 1]) {
      const z0 = s * l / 2, bw = w * 0.56, bd = l * 0.16, gw = w * 0.26, gd = l * 0.06;
      rect(c, -bw / 2, s > 0 ? z0 - bd : z0, bw, bd);
      rect(c, -gw / 2, s > 0 ? z0 - gd : z0, gw, gd);
      circ(c, 0, z0 - s * bd * 0.7, 0.08, "#f6f2ff");
    }
  } },
  football: { base: "#24813a", draw(c, W, L, S) {
    const m = 0.35, w = W - 2 * m, l = L - 2 * m, ez = l * 0.09, play = l - 2 * ez;
    for (let k = 0; k < 10; k++) ((c.fillStyle = k % 2 ? "#2b9444" : "#27893e"), c.fillRect(-w / 2, -l / 2 + ez + (k * play) / 10, w, play / 10));
    for (const s of [-1, 1]) ((c.fillStyle = s > 0 ? S.seats[0] : S.seats[1]), c.fillRect(-w / 2, s > 0 ? l / 2 - ez : -l / 2, w, ez));
    ln(c);
    rect(c, -w / 2, -l / 2, w, l);
    for (let k = 0; k <= 10; k++) {
      const z = -l / 2 + ez + (k * play) / 10;
      c.beginPath(), c.moveTo(-w / 2, z), c.lineTo(w / 2, z), c.stroke();
      for (const hx of [-w * 0.18, w * 0.18]) for (let j = 1; j < 5 && k < 10; j++) c.beginPath(), c.moveTo(hx - 0.12, z + (j * play) / 50), c.lineTo(hx + 0.12, z + (j * play) / 50), c.stroke();
    }
    circ(c, 0, 0, w * 0.12, S.gem);
  } },
  baseball: { base: "#2f8f3a", draw(c, W, L) {
    const D = diamondOf(W, L);
    c.save();
    c.translate(0, D.z0), c.scale(D.k, D.k), paintDiamond(c, 180, 180, { wide: CHALK_W / D.k });
    c.restore();
    c.strokeStyle = "#a8743c"; // (the warning track, at the foot of these stands)
    c.lineWidth = 0.5;
    c.beginPath(), c.arc(0, 0, W / 2 - 0.2, 0, Math.PI * 2), c.stroke();
  } },
  basketball: { base: "#c98a4b", draw(c, W, L, S) {
    for (let k = 0; k < 24; k++) ((c.fillStyle = k % 2 ? "#cf9152" : "#c4854a"), c.fillRect(-W / 2 + (k * W) / 24, -L / 2, W / 24, L));
    const m = 0.4, w = W - 2 * m, l = L - 2 * m;
    ln(c);
    rect(c, -w / 2, -l / 2, w, l);
    c.beginPath(), c.moveTo(-w / 2, 0), c.lineTo(w / 2, 0), c.stroke();
    circ(c, 0, 0, w * 0.13, S.gem);
    circ(c, 0, 0, w * 0.13);
    for (const s of [-1, 1]) {
      const z0 = s * l / 2, kw = w * 0.3, kd = l * 0.22;
      c.fillStyle = S.gem;
      c.fillRect(-kw / 2, s > 0 ? z0 - kd : z0, kw, kd);
      rect(c, -kw / 2, s > 0 ? z0 - kd : z0, kw, kd);
      c.beginPath(), c.arc(0, z0 - s * l * 0.05, w * 0.42, s > 0 ? Math.PI : 0, s > 0 ? Math.PI * 2 : Math.PI), c.stroke();
    }
  } },
  hockey: { base: "#eef6fb", draw(c, W, L) {
    const m = 0.2, w = W - 2 * m, l = L - 2 * m;
    c.fillStyle = "#f6fbfe";
    c.fillRect(-w / 2, -l / 2, w, l);
    ln(c, 0.12, "#d0312d");
    c.beginPath(), c.moveTo(-w / 2, 0), c.lineTo(w / 2, 0), c.stroke();
    for (const s of [-1, 1]) {
      ln(c, 0.12, "#1d5fbf");
      c.beginPath(), c.moveTo(-w / 2, s * l / 6), c.lineTo(w / 2, s * l / 6), c.stroke();
      ln(c, 0.05, "#d0312d");
      c.beginPath(), c.moveTo(-w / 2, s * l * 0.4), c.lineTo(w / 2, s * l * 0.4), c.stroke();
      for (const x of [-w * 0.25, w * 0.25]) circ(c, x, s * l * 0.3, w * 0.13);
      c.fillStyle = "#7fb3ea";
      c.beginPath(), c.arc(0, s * l * 0.4, w * 0.08, s > 0 ? Math.PI : 0, s > 0 ? Math.PI * 2 : Math.PI), c.fill();
    }
    ln(c, 0.05, "#1d5fbf");
    circ(c, 0, 0, w * 0.13);
  } },
  tennis: { base: "#2f8f4e", draw(c, W, L, S) {
    const cw = W * 0.6, cl = L * 0.8, sw = cw * 0.75;
    c.fillStyle = "#3b6fd8";
    c.fillRect(-cw / 2 - 0.4, -cl / 2 - 0.6, cw + 0.8, cl + 1.2);
    ln(c, 0.06);
    rect(c, -cw / 2, -cl / 2, cw, cl);
    rect(c, -sw / 2, -cl / 2, sw, cl);
    for (const s of [-1, 1]) c.beginPath(), c.moveTo(-sw / 2, s * cl * 0.27), c.lineTo(sw / 2, s * cl * 0.27), c.stroke();
    c.beginPath(), c.moveTo(0, -cl * 0.27), c.lineTo(0, cl * 0.27), c.stroke();
    c.fillStyle = S.gem;
    for (const s of [-1, 1]) c.fillRect(-0.06, s * cl / 2 - (s > 0 ? 0.25 : 0), 0.12, 0.25);
  } },
  volleyball: { base: "#e9cf98", draw(c, W, L, S) {
    for (let k = 0; k < 900; k++) {
      const x = Math.sin(k * 12.9898) * 43758.5453, z = Math.sin(k * 78.233) * 12345.678;
      c.fillStyle = k % 2 ? "#e2c48a" : "#f0d9a8";
      c.fillRect((x - Math.floor(x) - 0.5) * W, (z - Math.floor(z) - 0.5) * L, 0.12, 0.12);
    }
    const cw = W * 0.62, cl = L * 0.78;
    ln(c, 0.1, S.seats[0]);
    rect(c, -cw / 2, -cl / 2, cw, cl);
    c.beginPath(), c.moveTo(-cw / 2, 0), c.lineTo(cw / 2, 0), c.stroke();
    for (const s of [-1, 1]) c.beginPath(), c.moveTo(-cw / 2, s * cl / 6), c.lineTo(cw / 2, s * cl / 6), c.stroke();
  } },
  bowling: { base: "#3a3046", draw(c, W, L, S) {
    const lw = W * 0.19;
    for (const x of lanesOf(W)) {
      c.fillStyle = "#e2b77c";
      c.fillRect(x - lw / 2, -L / 2, lw, L);
      for (let k = 1; k < 8; k++) ((c.fillStyle = k % 2 ? "rgba(120,70,20,0.10)" : "rgba(255,255,255,0.08)"), c.fillRect(x - lw / 2 + (k * lw) / 8, -L / 2, 0.02, L));
      c.fillStyle = "#241d2c";
      c.fillRect(x - lw / 2 - 0.12, -L / 2, 0.12, L), c.fillRect(x + lw / 2, -L / 2, 0.12, L);
      c.fillStyle = S.gem;
      for (let k = -2; k <= 2; k++) (c.beginPath(), c.moveTo(x + k * lw * 0.17, L * 0.12), c.lineTo(x + k * lw * 0.17 - 0.06, L * 0.12 + 0.3), c.lineTo(x + k * lw * 0.17 + 0.06, L * 0.12 + 0.3), c.fill());
    }
    ln(c, 0.06, S.gem);
    c.beginPath(), c.moveTo(-W / 2, L * 0.3), c.lineTo(W / 2, L * 0.3), c.stroke();
    c.fillStyle = "#d9c3a0";
    c.fillRect(-W / 2, L * 0.3 + 0.03, W, L * 0.2);
  } },
  golf: { base: "#2f7d3f", draw(c, W, L) {
    c.fillStyle = "#3a9a4f";
    c.beginPath(), c.ellipse(0, 0, W * 0.44, L * 0.44, 0, 0, Math.PI * 2), c.fill();
    for (let k = 0; k < 9; k++) {
      c.fillStyle = k % 2 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.04)";
      c.beginPath(), c.ellipse(0, 0, W * 0.4 * (1 - k / 10), L * 0.4 * (1 - k / 10), 0, 0, Math.PI * 2), c.fill();
    }
    c.fillStyle = "#ead9a8";
    c.beginPath(), c.ellipse(-W * 0.3, L * 0.28, W * 0.12, L * 0.06, -0.5, 0, Math.PI * 2), c.fill();
    circ(c, W * 0.15, L * 0.1, 0.12, "#10140e");
  } },
};
/** The fields' one atlas: a tile each, filled with its ground colour (no seams in the mipmaps), painted in metres. */
function fieldAtlas(list) {
  const TS = 640, cols = Math.ceil(Math.sqrt(list.length)), rows = Math.ceil(list.length / cols), cv = document.createElement("canvas");
  cv.width = cols * TS;
  cv.height = rows * TS;
  const c = cv.getContext("2d"), tiles = [];
  list.forEach(({ S, W, L }, i) => {
    const x0 = (i % cols) * TS, y0 = Math.floor(i / cols) * TS, ppm = (TS - 24) / Math.max(W, L), P = PAINT[S.field];
    c.save();
    c.fillStyle = P.base;
    c.fillRect(x0, y0, TS, TS);
    c.beginPath();
    c.rect(x0, y0, TS, TS);
    c.clip();
    c.setTransform(ppm, 0, 0, ppm, x0 + TS / 2, y0 + TS / 2);
    P.draw(c, W, L, S);
    c.restore();
    tiles.push({ u: (lx) => (x0 + TS / 2 + lx * ppm) / cv.width, v: (lz) => 1 - (y0 + TS / 2 + lz * ppm) / cv.height });
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, tiles };
}

// --- the stadiums ----------------------------------------------------------------------------------------------------
export const buildArenas = (...a) => atOnce(arenasInSteps(...a));
/** The same a stadium at a time (engine/breath.js inSteps()). */
export function* arenasInSteps(root, layout, colliders) {
  const list = (layout.arenas ?? []).filter((a) => ARENA[a.sport]);
  const group = new THREE.Group();
  group.name = "sports-arenas";
  root.add(group);
  if (!list.length) return { group, rings: [] };
  const B = { stone: [], gold: [], crystal: [], glass: [], glow: [], field: [] };
  const fieldOf = (S) => {
    const F = S.wall + S.tiers.depth;
    return { F, W: 2 * (S.ax - F), L: 2 * (S.az - F) };
  };
  const atlas = fieldAtlas(list.map((a) => ({ S: ARENA[a.sport], ...fieldOf(ARENA[a.sport]) })));
  const rings = [];
  for (const [i, a] of list.entries()) {
    yield;
    const S = ARENA[a.sport], M = new THREE.Matrix4().makeRotationY(a.ry).setPosition(a.x, 0, a.z);
    const put = (bucket, glow = false) => (geo, hex) => {
      const g = strip(geo);
      (glow ? glowPaint : paint)(g, hex);
      B[bucket].push(g.applyMatrix4(M));
    };
    const P = { stone: put("stone"), gold: (g) => put("gold")(g, GOLD), crystal: (g, hex = PEARL) => put("crystal")(g, hex), glass: put("glass"), glow: put("glow", true), quads: (q) => q && B.stone.push(q.applyMatrix4(M)), field: (g) => B.field.push(g.applyMatrix4(M)) };
    arena(a, S, P, atlas.tiles[i], fieldOf(S));
    collide(a, S, colliders);
    // its field's spot: a portal to the sport's page, asking first (world.js), a crowd heard round it
    const [gx, gz] = toWorld(a, ...playSpot(S)), anchor = new THREE.Object3D();
    anchor.position.set(gx, 0, gz);
    group.add(anchor);
    rings.push({ x: gx, y: 0, z: gz, ry: a.ry, to: `arena-${a.sport}`, href: `/${a.sport}`, label: `${S.emoji} ${S.label}`, sub: S.name, color: S.gem, mesh: anchor, bed: "crowd", arena: a.sport });
  }
  yield;
  const mk = (geos, mat, name, shadow) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.name = name;
    m.castShadow = m.receiveShadow = shadow;
    group.add(m);
    return m;
  };
  mk(B.stone, toy("#ffffff", { vertexColors: true, rough: 0.66, rim: PAL.white, rimStrength: 0.16, side: THREE.DoubleSide, name: "Arena_stone" }), "arenas-stone", true);
  mk(B.gold, toy("#ffffff", { vertexColors: true, rough: 0.3, metal: 0.35, emissive: "#3b2a06", rim: "#fff2c8", rimStrength: 0.45, rimPower: 2.4, name: "Arena_gold" }), "arenas-gold", true);
  mk(B.crystal, crystalMaterial(), "arenas-crystal", true);
  mk(B.glow, nightLit(neon("#ffffff", BUILDING_GLOW, { vertexColors: true, name: "arenas" })), "arenas-neon", false);
  const glass = mk(B.glass, toy("#ffffff", { vertexColors: true, transparent: true, opacity: 0.26, rough: 0.05, rim: PAL.white, rimStrength: 0.6, rimPower: 1.6, side: THREE.DoubleSide, name: "Arena_glass" }), "arenas-glass", false);
  if (glass) (glass.renderOrder = 2), (glass.material.depthWrite = false);
  mk(B.field, new THREE.MeshStandardMaterial({ map: atlas.tex, roughness: 0.82, metalness: 0 }), "arenas-fields", false)?.traverse((o) => (o.receiveShadow = true));
  return { group, rings };
}

/** One stadium's parts into the buckets, in its own frame. */
function arena(a, S, P, tile, { F, W, L }) {
  const H = wallTop(S), top = standsTop(S), t = S.tiers, nT = Math.ceil(t.depth / t.step), AY = H - S.attic, gateH = Math.min(GATE_H, S.storeys[0] - 0.45);
  const dark = shade(S.stone, 0.34), riser = shade(S.stone, 0.72), cap = shade(S.marble, 0.96);
  const { base, at } = loopsOf(S), n = base.length, Q = quads();
  // the arcade's back (dark behind the arches) and the stands' back wall over them, both open below the gate's arch;
  // the wall's cap (the attic's walk)
  const back = at(0.6), inner = at(S.wall);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, p = back[i], q = back[j], r = inner[i], s = inner[j];
    Q.cut([[p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], gateH, q[1]], [p[0], gateH, p[1]]], dark);
    Q.quad([p[0], gateH, p[1]], [q[0], gateH, q[1]], [q[0], H, q[1]], [p[0], H, p[1]], dark);
    // (its face over the stands: plain to the first storey's top and across the attic; arches between, below)
    Q.cut([[s[0], top, s[1]], [r[0], top, r[1]], [r[0], gateH, r[1]], [s[0], gateH, s[1]]], S.stone);
    Q.quad([s[0], gateH, s[1]], [r[0], gateH, r[1]], [r[0], S.storeys[0], r[1]], [s[0], S.storeys[0], s[1]], S.stone);
    Q.quad([s[0], AY, s[1]], [r[0], AY, r[1]], [r[0], H, r[1]], [s[0], H, s[1]], S.stone);
    Q.quad([p[0], H, p[1]], [r[0], H, r[1]], [s[0], H, s[1]], [q[0], H, q[1]], cap);
  }
  // the gate's way: its walls and ceiling through the arcade, a marble floor from the face to the field
  for (const sx of [-1, 1]) {
    const x = sx * GATE_W, zb = zAt(S, x, 0.6), zi = zAt(S, x, S.wall);
    Q.quad([x, 0, zi], [x, 0, zb], [x, gateH, zb], [x, gateH, zi], dark);
  }
  {
    const zb = zAt(S, GATE_W, 0.6), zi = zAt(S, GATE_W, S.wall), z0 = zAt(S, GATE_W, 0), zf = zAt(S, GATE_W, F);
    Q.quad([-GATE_W, gateH, zi], [GATE_W, gateH, zi], [GATE_W, gateH, zb], [-GATE_W, gateH, zb], dark);
    Q.quad([-GATE_W, 0.03, z0], [GATE_W, 0.03, z0], [GATE_W, 0.03, zf], [-GATE_W, 0.03, zf], S.marble);
  }
  // the stands: tier by tier down to the field, the rows in the sport's two colours, the gate's way cut clean through
  // them (each tier's end closed either side)
  for (let k = 0; k < nT; k++) {
    const d0 = S.wall + k * t.step, d1 = Math.min(F, S.wall + (k + 1) * t.step), h = (nT - k) * t.rise, L0 = at(d0), L1 = at(d1), seat = S.seats[k % 2];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p0 = L0[i], p1 = L0[j], q0 = L1[i], q1 = L1[j];
      Q.cut([[p0[0], h, p0[1]], [p1[0], h, p1[1]], [q1[0], h, q1[1]], [q0[0], h, q0[1]]], seat);
      Q.cut([[q0[0], h - t.rise, q0[1]], [q1[0], h - t.rise, q1[1]], [q1[0], h, q1[1]], [q0[0], h, q0[1]]], riser);
    }
    for (const sx of [-1, 1]) {
      const x = sx * GATE_W, z0 = zAt(S, x, d0), z1 = zAt(S, x, d1);
      Q.quad([x, 0, z0], [x, 0, z1], [x, h, z1], [x, h, z0], riser);
    }
  }
  // the field: its line F m in, painted from the atlas
  {
    const pts = [];
    for (const p of at(F)) if (!pts.length || Math.hypot(p[0] - pts.at(-1)[0], p[1] - pts.at(-1)[1]) > 0.02) pts.push(p);
    const shape = new THREE.Shape();
    pts.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    const g = strip(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, 0.04, 0), ["uv"]);
    const uv = g.attributes.uv, pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, tile.u(pos.getX(i)), tile.v(pos.getZ(i)));
    P.field(g);
  }
  // the arcade: a storey of arches a bay (the gate's own grand arch), keystones in gilt, a marble ledge round each
  // storey, half-columns at the bays' edges (gilt either side of the gate), the attic with a gem in every bay, a gilt
  // cornice over it, a brazier every fourth bay
  const bays = baysOf(S);
  let y0 = 0;
  for (const [k, sh] of S.storeys.entries()) {
    const h = sh - 0.32;
    for (const b of bays) {
      const grand = b.gate && k === 0, aw = grand ? 2 * GATE_W : b.w * (k ? 0.56 : 0.6), spring = grand ? gateH - GATE_W : h * (k ? 0.5 : 0.55);
      P.stone(inBay(archGeo(b.w, h, aw, spring), b, y0), S.stone);
      P.gold(inBay(box(0.34, 0.46, 0.7, 0, spring + aw / 2 + 0.06, -0.32), b, y0));
      P.stone(inBay(box(b.w + 0.02, 0.3, 0.85, 0, h + 0.15, -0.3), b, y0), S.marble);
      if (grand) {
        P.gold(inBay(new THREE.TorusGeometry(GATE_W + 0.12, 0.11, 6, 18, Math.PI).translate(0, spring, 0.06), b, y0));
        P.crystal(inBay(prism(0.3, 0.2, 0, 0.9, 6, 0, 0.12).translate(0, gateH + 0.05, 0), b, y0));
      }
      // its edge's half-column (the gate's: gilt, and its other edge too)
      for (const e of grand ? [b.a, b.c] : [b.a]) {
        const g = prism(grand ? 0.3 : 0.22, grand ? 0.27 : 0.2, 0, h, 10, e[0] + b.n[0] * 0.12, e[1] + b.n[1] * 0.12).translate(0, y0, 0);
        grand ? P.gold(g) : P.stone(g, S.marble);
      }
    }
    y0 += sh;
  }
  // its inside, as the Colosseum's: over the stands, a storey of arches a bay into the dark way round behind them (from
  // the first storey's top to the attic), a marble ledge along each storey's foot, gilt keystones
  {
    const d = S.wall, cx = S.ax - S.rc, cz = S.az - S.rc;
    const inward = ([x, z]) => {
      const qx = Math.abs(x) - cx, qz = Math.abs(z) - cz;
      let nx = 0, nz = 0;
      if (qx > 0 && qz > 0) {
        const l = Math.hypot(qx, qz);
        (nx = (Math.sign(x) * qx) / l), (nz = (Math.sign(z) * qz) / l);
      } else if (qx > qz) nx = Math.sign(x);
      else nz = Math.sign(z);
      return [clampAbs(x - nx * d, S.ax - d), clampAbs(z - nz * d, S.az - d)];
    };
    const inner = bays.map((b) => {
      const a = inward(b.a), c = inward(b.c), w = Math.hypot(c[0] - a[0], c[1] - a[1]), m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      return { ...b, a, c, m, w, yaw: b.yaw + Math.PI };
    });
    let y = S.storeys[0];
    for (const sh of S.storeys.slice(1)) {
      const h = sh - 0.32;
      for (const b of inner) {
        if (b.w < 1.2) continue;
        const aw = b.w * 0.56, spring = h * 0.5;
        P.stone(inBay(archGeo(b.w, h, aw, spring), b, y), S.stone);
        P.gold(inBay(box(0.3, 0.4, 0.7, 0, spring + aw / 2 + 0.05, -0.32), b, y));
        P.stone(inBay(box(b.w + 0.02, 0.3, 0.8, 0, h + 0.15, -0.3), b, y), S.marble);
      }
      y += sh;
    }
    for (const b of inner) if (b.w >= 1.2) P.stone(inBay(box(b.w + 0.02, 0.26, 0.5, 0, S.storeys[0] - 0.13, -0.15), b), S.marble);
  }
  for (const b of bays) {
    P.stone(inBay(box(b.w, S.attic, 0.6, 0, AY + S.attic / 2, -0.3), b), S.stone);
    P.gold(inBay(box(b.w + 0.02, 0.22, 0.95, 0, H + 0.11, -0.3), b));
    P.glow(inBay(gem(b.gate ? 0.42 : 0.26, 0, 0, 0).scale(0.8, Math.min(1.3, (S.attic * 0.42) / (b.gate ? 0.42 : 0.26)), 0.45).translate(0, AY + S.attic / 2, 0.03), b), S.gem);
    if (b.i % 4 === 1 && !b.gate) {
      P.gold(inBay(new THREE.CylinderGeometry(0.34, 0.16, 0.32, 8).translate(0, H + 0.38, -0.32), b));
      P.glow(inBay(cone(0.2, 0.55, 0, H + 0.5, -0.32), b), WARM);
    }
  }
  crown(S, P, Q, bays, { H, F, W, L, n, base, at });
  props(S, P, { F, W, L });
  // the portal on its field: two rings of light in its sport's colour on a gilt disc, a crystal over them
  {
    const [px, pz] = playSpot(S);
    P.glow(new THREE.TorusGeometry(0.95, 0.06, 6, 32).rotateX(Math.PI / 2).translate(px, 0.08, pz), S.gem);
    P.glow(new THREE.TorusGeometry(0.6, 0.035, 6, 24).rotateX(Math.PI / 2).translate(px, 0.08, pz), S.gem);
    P.crystal(gem(0.34, px, 2.3, pz).scale(1, 1.6, 1).translate(0, -2.3 * 0.6, 0));
    P.gold(new THREE.CylinderGeometry(0.42, 0.5, 0.08, 16).translate(px, 0.04, pz));
  }
  P.quads(Q.geo());
}

/** The Crystal Palace's touch on its top, its own for each sport. */
function crown(S, P, Q, bays, { H, F, W, L, n, base, at }) {
  const T = H + 0.22; // (the cornice's top)
  const collar = (x, y, z, r = 0.5) => P.gold(new THREE.CylinderGeometry(r, r, 0.18, 8).translate(x, y, z));
  const spire = (x, z, r0, r1, y0, y1, tip = 1.6) => {
    P.crystal(prism(r0, r1, y0, y1, 6, x, z));
    P.crystal(cone(r1 * 1.05, tip, x, y1, z));
    P.glow(gem(r1 * 0.55, x, y1 + tip + 0.25, z), S.gem);
    collar(x, y0 + 0.1, z, r0 + 0.1);
  };
  const lamp = (x, y, z) => {
    const yaw = Math.atan2(-x, -z); // (facing the field)
    P.gold(box(1.8, 1.0, 0.16).rotateY(yaw).translate(x, y, z));
    P.glow(box(1.5, 0.7, 0.1).translate(0, 0, 0.1).rotateY(yaw).translate(x, y, z), WHITE);
  };
  // a dome over it, from the stands' back wall: its line drawn in toward the middle ring by ring (any footprint's)
  const dome = (h, tint) => {
    const R0 = at(S.wall - 0.25), J = 7, rings = [];
    for (let j = 0; j <= J; j++) {
      const f = (j / J) * (Math.PI / 2), k = Math.cos(f) * 0.98 + (j === J ? 0 : 0.02);
      rings.push(R0.map(([x, z]) => [x * k, H + 0.2 + Math.sin(f) * h, z * k]));
    }
    const G = quads();
    for (let j = 0; j < J; j++)
      for (let i = 0; i < n; i++) {
        const a = rings[j][i], b = rings[j][(i + 1) % n], c = rings[j + 1][(i + 1) % n], d = rings[j + 1][i];
        G.quad(a, b, c, d, tint);
      }
    const g = G.geo();
    if (g) P.glass(strip(g), tint);
    // gilt ribs up it, a ring round its foot, a crystal lantern on top
    for (let r = 0; r < 12; r++) {
      const i = Math.floor((r / 12) * n);
      for (let j = 0; j < J; j++) P.gold(beam(rings[j][i], rings[j + 1][i], 0.16, 0.16));
    }
    for (let i = 0; i < n; i += 2) P.gold(beam(rings[0][i], rings[0][(i + 2) % n], 0.22, 0.22));
    const top = H + 0.2 + h;
    P.crystal(prism(0.6, 0.48, top - 0.2, top + 1.2, 8));
    P.crystal(cone(0.62, 1.1, 0, top + 1.2, 0, 8));
    collar(0, top - 0.1, 0, 0.72);
    P.glow(gem(0.32, 0, top + 2.6, 0), S.gem);
    return { rings, top };
  };
  switch (S.crown) {
    case "masts": {
      // the Colosseum's velarium, its masts crystal: an awning in the sport's colour and white from them in over the stands
      const masts = bays.filter((b) => b.i % 2 === 0 && !b.gate).map((b) => {
        const x = b.m[0] - b.n[0] * 0.3, z = b.m[1] - b.n[1] * 0.3;
        P.crystal(prism(0.14, 0.09, T, T + 3.6, 6, x, z));
        P.glow(gem(0.17, x, T + 3.85, z), S.gem);
        collar(x, T + 0.1, z, 0.2);
        const [ix, iz] = [x * 0.7, z * 0.7];
        return { top: [x, T + 3.4, z], in: [ix, T + 2.0, iz] };
      });
      masts.forEach((m, k) => {
        const o = masts[(k + 1) % masts.length];
        if (Math.hypot(o.top[0] - m.top[0], o.top[2] - m.top[2]) > 8) return; // (none across the gate)
        Q.quad(m.top, o.top, o.in, m.in, k % 2 ? "#f4f0e6" : S.seats[0]);
        P.gold(beam(m.top, m.in, 0.06, 0.06));
      });
      break;
    }
    case "pylons":
      for (const b of [0.7, -0.7, Math.PI - 0.7, Math.PI + 0.7]) {
        const [x, z] = rayPt(S, b, 0.75);
        spire(x, z, 0.42, 0.26, T, T + 7.5, 0.9);
        for (const y of [T + 2.5, T + 5]) collar(x, y, z, 0.44);
        lamp(x * 0.94, T + 7.2, z * 0.94);
      }
      break;
    case "towers": {
      for (const b of [0.75, -0.75]) {
        const [x, z] = rayPt(S, b, 0.75);
        spire(x, z, 0.55, 0.36, T, T + 9, 1.2);
        lamp(x * 0.92, T + 8.4, z * 0.92);
        lamp(x * 0.92, T + 7.2, z * 0.92);
      }
      // gilt pennants on every third bay, in the sport's colour
      for (const b of bays) {
        if (b.gate || b.i % 3) continue;
        const x = b.m[0] - b.n[0] * 0.3, z = b.m[1] - b.n[1] * 0.3;
        P.gold(prism(0.04, 0.04, T, T + 1.8, 6, x, z));
        P.stone(box(0.04, 0.42, 0.7, 0, 0, 0.35).rotateY(b.yaw + Math.PI / 2).translate(x, T + 1.55, z), S.seats[0]);
      }
      break;
    }
    case "ribs":
      dome(4.2, "#f3eefe");
      break;
    case "icicles": {
      dome(4.6, "#e3f6ff");
      // a ring of crystal icicles round the dome's foot, rising
      for (const b of bays) {
        if (b.gate) continue;
        for (const s of [-0.25, 0.25]) {
          const x = b.m[0] - b.n[0] * 0.3 + Math.cos(b.yaw) * s * b.w, z = b.m[1] - b.n[1] * 0.3 - Math.sin(b.yaw) * s * b.w, h = 0.9 + ((b.i * 7 + (s > 0 ? 3 : 0)) % 5) * 0.3;
          P.crystal(cone(0.2, h, x, T, z, 5), "#e8f8ff");
        }
      }
      break;
    }
    case "pinnacles": {
      const cx = S.ax - S.rc, cz = S.az - S.rc;
      for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        const [x, z] = rayPt(S, Math.atan2(sx * (cx + S.rc * 0.7), sz * (cz + S.rc * 0.7)), 0.75);
        P.gold(new THREE.SphereGeometry(0.62, 10, 6).translate(x, T + 0.5, z));
        spire(x, z, 0.5, 0.34, T + 0.9, T + 5.6, 2.0);
      }
      // a gilt balustrade round the top
      const rail = at(0.32);
      for (let i = 0; i < n; i += 2) {
        const p = rail[i], q = rail[(i + 2) % n];
        P.gold(beam([p[0], T + 0.95, p[1]], [q[0], T + 0.95, q[1]], 0.1, 0.1));
      }
      for (const b of bays) P.gold(box(0.12, 0.95, 0.12, b.m[0] - b.n[0] * 0.32, T + 0.475, b.m[1] - b.n[1] * 0.32));
      break;
    }
    case "rays":
      // a sunburst: a crystal blade from every bay, leaning out, long and short by turns, a gem at each tip
      for (const b of bays) {
        if (b.gate) continue;
        const len = b.i % 2 ? 1.7 : 2.8, tilt = 0.42;
        P.crystal(inBay(box(0.14, len, 0.5, 0, len / 2, 0).rotateX(tilt).translate(0, T, -0.3), b));
        P.glow(inBay(gem(0.16, 0, T + Math.cos(tilt) * len + 0.12, -0.3 + Math.sin(tilt) * len), b), S.gem);
      }
      break;
    case "finials":
      for (const b of bays) {
        if (b.gate) continue;
        const x = b.m[0] - b.n[0] * 0.3, z = b.m[1] - b.n[1] * 0.3;
        P.crystal(prism(0.16, 0.1, T, T + 1.0, 6, x, z));
        P.crystal(cone(0.17, 0.6, x, T + 1.0, z));
        P.glow(gem(0.1, x, T + 1.72, z), S.gem);
      }
      break;
    case "obelisk":
      for (const b of bays) {
        if (b.gate || b.i % 2) continue;
        const x = b.m[0] - b.n[0] * 0.3, z = b.m[1] - b.n[1] * 0.3;
        P.crystal(prism(0.18, 0.12, T, T + 1.2, 6, x, z));
        P.crystal(cone(0.19, 0.7, x, T + 1.2, z));
        P.glow(gem(0.11, x, T + 2.0, z), S.gem);
      }
      break;
  }
  // a crystal vault over it, along it: a half ellipse a few ribs of gilt hold, its ends glazed, finials along the ridge
  if (S.roof === "vault") {
    const rx = S.ax - S.wall + 0.3, hz = S.az - S.wall + 0.3, h = 3.4, K = 14, G = quads();
    const arc = (k, z) => {
      const f = (k / K) * Math.PI;
      return [-Math.cos(f) * rx, H + 0.2 + Math.sin(f) * h, z];
    };
    for (let k = 0; k < K; k++) {
      G.quad(arc(k, -hz), arc(k + 1, -hz), arc(k + 1, hz), arc(k, hz), "#efe6ff");
      for (const z of [-hz, hz]) G.quad(arc(k, z), arc(k + 1, z), [0, H + 0.2, z], [0, H + 0.2, z], "#efe6ff");
    }
    P.glass(strip(G.geo()), "#efe6ff");
    for (let z = -hz; z <= hz + 0.01; z += (2 * hz) / 5) for (let k = 0; k < K; k++) P.gold(beam(arc(k, z), arc(k + 1, z), 0.16, 0.16));
    P.gold(beam([0, H + 0.2 + h, -hz], [0, H + 0.2 + h, hz], 0.2, 0.2));
    for (let z = -hz; z <= hz + 0.01; z += (2 * hz) / 5) {
      P.crystal(prism(0.2, 0.12, H + 0.2 + h, H + h + 1.3, 6, 0, z));
      P.glow(gem(0.13, 0, H + h + 1.5, z), S.gem);
    }
  }
}

/** Each sport's own furniture on its field (field metres: W × L, its middle at 0). */
function props(S, P, { W, L }) {
  const fz = L / 2;
  switch (S.field) {
    case "soccer":
      for (const s of [-1, 1]) {
        const z = s * (fz - 0.2), gw = W * 0.14;
        for (const x of [-gw, gw]) P.stone(box(0.12, 1.2, 0.12, x, 0.6, z), WHITE);
        P.stone(box(2 * gw + 0.12, 0.12, 0.12, 0, 1.2, z), WHITE);
        P.stone(box(2 * gw, 1.1, 0.03, 0, 0.6, z + s * 0.6), "#d9dde3");
      }
      break;
    case "football":
      for (const s of [-1, 1]) {
        const z = s * (fz - 0.1);
        P.gold(prism(0.08, 0.08, 0, 1.3, 8, 0, z));
        P.gold(box(1.9, 0.1, 0.1, 0, 1.3, z));
        for (const x of [-0.9, 0.9]) P.gold(prism(0.06, 0.06, 1.3, 3.0, 8, x, z));
      }
      break;
    case "baseball": {
      const D = diamondOf(W, L);
      // (the bags and the plate a little over their size, to be seen; every line of chalk once more, crisp from up close)
      for (const b of [D.first, D.second, D.third]) P.stone(new THREE.BoxGeometry(0.15, 0.05, 0.15).rotateY(Math.PI / 4).translate(b[0], 0.065, b[1]), WHITE);
      for (const { a, b } of chalkOf(D, W / 2 - 0.45)) P.stone(new THREE.PlaneGeometry(CHALK_W, Math.hypot(b[0] - a[0], b[1] - a[1])).rotateX(-Math.PI / 2).rotateY(Math.atan2(b[0] - a[0], b[1] - a[1])).translate((a[0] + b[0]) / 2, CHALK_Y, (a[1] + b[1]) / 2), WHITE);
      for (const { id, b } of chalkOf(D, W / 2 - 0.3)) if (id.startsWith("line")) P.gold(prism(0.045, 0.045, 0, 2.4, 8, ...b)); // (the foul poles)
      P.stone(new THREE.CylinderGeometry(D.s * 0.13, D.s * 0.15, 0.16, 14).translate(D.mound[0], 0.1, D.mound[1]), "#b9825a");
      break;
    }
    case "basketball":
      for (const s of [-1, 1]) {
        const z = s * (fz - 0.25);
        P.gold(prism(0.07, 0.07, 0, 2.6, 8, 0, z));
        P.stone(box(1.3, 0.85, 0.06, 0, 2.45, z - s * 0.3), WHITE);
        P.stone(new THREE.TorusGeometry(0.23, 0.03, 6, 14).rotateX(Math.PI / 2).translate(0, 2.1, z - s * 0.6), "#ff6a1a");
      }
      break;
    case "hockey": {
      // the boards round the rink, a lit rail along their top
      const w = W / 2 - 0.15, l = fz - 0.15, Q = quads();
      for (const [ax, az, bx, bz] of [[-w, -l, w, -l], [w, -l, w, l], [w, l, -w, l], [-w, l, -w, -l]]) {
        Q.quad([ax, 0, az], [bx, 0, bz], [bx, 0.55, bz], [ax, 0.55, az], "#f4f8fb");
        P.glow(beam([ax, 0.57, az], [bx, 0.57, bz], 0.06, 0.04), S.gem);
      }
      P.stone(strip(Q.geo()), "#f4f8fb");
      for (const s of [-1, 1]) {
        const z = s * (fz - 1.0);
        for (const x of [-0.55, 0.55]) P.stone(box(0.06, 0.6, 0.06, x, 0.3, z), "#d0312d");
        P.stone(box(1.16, 0.06, 0.06, 0, 0.6, z), "#d0312d");
        P.stone(box(1.1, 0.55, 0.03, 0, 0.3, z + s * 0.45), "#eef2f6");
      }
      break;
    }
    case "tennis": {
      const cw = W * 0.6;
      for (const x of [-(cw / 2 + 0.35), cw / 2 + 0.35]) P.gold(prism(0.05, 0.05, 0, 0.95, 8, x, 0));
      P.stone(box(cw + 0.7, 0.78, 0.03, 0, 0.5, 0), "#2b2f36");
      P.stone(box(cw + 0.7, 0.07, 0.05, 0, 0.92, 0), WHITE);
      break;
    }
    case "volleyball": {
      const half = W / 2 - 0.4;
      for (const x of [-half, half]) P.gold(prism(0.06, 0.06, 0, 2.35, 8, x, 0));
      P.stone(box(2 * half, 0.9, 0.03, 0, 1.85, 0), "#2b2f36");
      P.stone(box(2 * half, 0.08, 0.05, 0, 2.32, 0), WHITE);
      for (const x of [-half * 0.82, half * 0.82]) P.stone(prism(0.02, 0.02, 1.4, 3.0, 6, x, 0), WHITE);
      break;
    }
    case "bowling":
      // ten pins at the far end of each lane
      for (const x of lanesOf(W))
        for (let r = 0; r < 4; r++) for (let k = 0; k <= r; k++) P.stone(prism(0.05, 0.07, 0, 0.34, 6, x + (k - r / 2) * 0.2, -(fz - 0.7) - r * 0.18), WHITE);
      break;
    case "golf": {
      const cx = W * 0.15, cz = L * 0.1;
      P.stone(prism(0.025, 0.025, 0, 1.7, 6, cx, cz), WHITE);
      P.gold(box(0.5, 0.32, 0.02, cx + 0.26, 1.52, cz));
      // a crystal obelisk at the green's head, on a gilt plinth
      const oz = -fz * 0.62;
      P.gold(box(1.6, 0.6, 1.6, 0, 0.3, oz));
      P.crystal(prism(0.55, 0.38, 0.6, 7.4, 4, 0, oz).rotateY(0));
      P.gold(cone(0.44, 0.95, 0, 7.4, oz, 4));
      P.glow(gem(0.2, 0, 8.65, oz), S.gem);
      break;
    }
  }
}

/** Its walls, stands and crown are colliders: the arcade solid but for the gate's way (stand on its attic), the stands
 *  tier by tier (climb them), a dome's top in steps, the crystal spires. */
export function collide(a, S, colliders) {
  const H = wallTop(S), t = S.tiers, nT = Math.ceil(t.depth / t.step), gateH = Math.min(GATE_H, S.storeys[0] - 0.45), tag = `arena:${a.sport}`;
  const { at: atC } = loopsOf(S, 1.2);
  // each line split where it meets the gate's way's sides, so a stretch is wholly in it or wholly out
  const at = (d) => {
    const L = atC(d), out = [];
    L.forEach((p, i) => {
      const q = L[(i + 1) % L.length];
      out.push(p);
      for (const X of [-GATE_W, GATE_W]) if (p[1] > 0 && q[1] > 0 && (p[0] - X) * (q[0] - X) < 0) out.push([X, p[1] + ((q[1] - p[1]) * (X - p[0])) / (q[0] - p[0])]);
    });
    return out;
  };
  const band = (d, thick, y1, gateY0 = null) => {
    const Lp = at(d);
    for (let i = 0; i < Lp.length; i++) {
      const p = Lp[i], q = Lp[(i + 1) % Lp.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.05) continue;
      const gate = inGate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      if (gate && gateY0 == null) continue;
      // a stretch beside the gate's way ends short of it by what its slant would put into it (its box's corner)
      const side = (o) => !gate && o[1] > 0 && Math.abs(Math.abs(o[0]) - GATE_W) < 1e-9, dx = q[0] - p[0], dz = q[1] - p[1];
      const trim = Math.min(len / 2, ((thick / 2) * Math.abs(dz)) / Math.max(1e-6, Math.abs(dx)));
      const s0 = side(p) ? trim : -0.06, s1 = side(q) ? len - trim : len + 0.06, m = (s0 + s1) / 2;
      const [x, z] = toWorld(a, p[0] + (dx * m) / len, p[1] + (dz * m) / len);
      colliders.box({ x, z, ry: a.ry + Math.atan2(-dz, dx), hw: (s1 - s0) / 2, hd: thick / 2, y0: gate ? gateY0 : 0, y1, walk: true, tag });
    }
  };
  band(S.wall / 2, S.wall, H, gateH);
  for (let k = 0; k < nT; k++) band(S.wall + (k + 0.5) * t.step, t.step, (nT - k) * t.rise);
  const [cx, cz] = [a.x, a.z], r = Math.min(S.ax, S.az) - S.wall;
  if (S.roof === "dome") for (const f of [0.35, 0.6, 0.85]) colliders.disc({ x: cx, z: cz, r: r * Math.cos(f * (Math.PI / 2)), y: H + 0.2 + Math.sin(f * (Math.PI / 2)) * (S.crown === "icicles" ? 4.6 : 4.2), tag });
  if (S.roof === "vault") colliders.box({ x: cx, z: cz, ry: a.ry, hw: (S.ax - S.wall) * 0.55, hd: S.az - S.wall, y0: H, y1: H + 3.0, walk: true, tag });
  const spires = { pylons: [0.7, -0.7, Math.PI - 0.7, Math.PI + 0.7], towers: [0.75, -0.75] }[S.crown] ?? [];
  for (const b of spires) {
    const [lx, lz] = rayPt(S, b, 0.75), [x, z] = toWorld(a, lx, lz);
    colliders.circle({ x, z, r: 0.55, y0: H, y1: H + 9, tag });
  }
  if (S.field === "golf") {
    const [x, z] = toWorld(a, 0, -(S.az - S.wall - S.tiers.depth) * 0.62);
    colliders.circle({ x, z, r: 0.9, y0: 0, y1: 8.6, tag });
  }
}
