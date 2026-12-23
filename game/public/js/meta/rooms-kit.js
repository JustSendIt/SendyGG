// The rooms' kit (rooms-in.js builds a room as you come near its doorway; this dresses it). The owner, 2026-12-08:
// "upgrade every inside of every building with intricate design that relate to the functions of each building visually
// with a touch of crystal palace design, and add in a few subtle animations inside each building that are fun for the
// users". Shared parts made once, combined per family and dressed per building (the table: sendy-audit-2026-12-08
// interiors.md), never 68 one-offs:
//   dressShell   every room: raised panels in the wainscot, dentils under the cornice, ribs across the ceiling, a
//                border and a medallion inlaid in the floor (flush), and the touch of the Crystal Palace: a glazed
//                lantern hung from the ceiling (iron ribs, crystal panes, a crystal finial), crystal pendants for lights
//   FAMILY       a family's own dressing (a vault's teller grille on its counter, ...)
//   CENTRE       a building's centrepiece and its two or three moving parts, behind its counter on the line you see
//                from the door (never in the aisle, never over the counter's E), solid, in the room's own frame
// Everything still is merged into the room's two meshes (lit, glowing); a moving part is one mesh of its own (its
// parts merged), stepped only while its room is built (you're near or inside it), slowly under reduced motion.
// Palette: white and lime/acid green on dark, gold the detailing; pink a small accent only.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { neon, paint, toy } from "./mats.js";
import { BUILDING_GLOW } from "./building-neon.js";
import { plainGeo as strip } from "../helpers.js";
export { strip };

export const box = (w, h, d, x, y, z, ry = 0) => strip(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z));
/** A cylinder standing on y (r0 at its foot, r1 at its top). */
export const cyl = (r0, r1, h, x, y, z, n = 16) => strip(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z));
export const ball = (r, x, y, z, n = 12) => strip(new THREE.SphereGeometry(r, n, Math.max(6, Math.round(n * 0.6))).translate(x, y, z));
/** A faceted crystal: an octahedron drawn out tall (k), its middle at y. */
export const gem = (r, x, y, z, k = 1.6) => strip(new THREE.OctahedronGeometry(r, 0).scale(1, k, 1).translate(x, y, z));
/** A cut diamond: its table up, its point down, its girdle at y. */
export const diamond = (r, x, y, z) => strip(mergeGeometries([strip(new THREE.CylinderGeometry(r * 0.62, r, r * 0.32, 8).translate(x, y + r * 0.16, z)), strip(new THREE.ConeGeometry(r, r * 0.95, 8).rotateX(Math.PI).translate(x, y - r * 0.475, z))]));
/** A ring lying flat (its middle at y), or standing up facing z (up = false). */
export const ring = (r, t, x, y, z, flat = true, n = 24) => strip(new THREE.TorusGeometry(r, t, 6, n).rotateX(flat ? Math.PI / 2 : 0).translate(x, y, z));
/** A bar from a to b ([x, y, z]), t thick. */
export function beam(a, b, t = 0.04) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.BoxGeometry(t, len, t).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return strip(g.translate(A.x, A.y, A.z));
}
/** A flat star (points, outer r, inner ri) lying on y, facing up. */
export function star(points, r, ri, x, y, z) {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points, rr = i % 2 ? ri : r;
    i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  return strip(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(x, y, z));
}
export const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

export const GOLD = "#d9b65a", IRON = "#2f3640", CRYSTAL = "#eafff2", ACID = "#c6f000", WHITE = "#f6f8f2", WOOD = "#8a6646", DARK = "#4a3a2e", STONE = "#bdb7ad", COIN = "#ffcc33", GLASS = "#dff6ff";
/** The floor's border and medallion, inlaid flush (their colour per family). */
export const INLAY = { hall: GOLD, market: "#b89b74", vault: GOLD, workshop: ACID, arcade: "#9fe0ff", greenhouse: "#6f9a4a", observatory: GOLD, barracks: "#8a4a3a", studio: "#f2a8cf", lodge: GOLD };

/** Whether a room's moving parts should be still (reduced motion: the page's setting or the system's). */
export const calm = () => Boolean(globalThis.document?.documentElement?.classList?.contains("motion-off") || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
/** 0 → 1 → 0 over `period` s, eased, held at each end a while (for something that opens and shuts, rises and falls). */
export const swing = (t, period, phase = 0) => {
  const f = (((t + phase) / period) % 1 + 1) % 1, u = f < 0.5 ? f * 2 : 2 - f * 2;
  return u < 0.15 ? 0 : u > 0.85 ? 1 : (1 - Math.cos(((u - 0.15) / 0.7) * Math.PI)) / 2;
};
/** 0 → 1 over `period` s, then again (a fall, a page turning over). */
export const cycle = (t, period, phase = 0) => (((t + phase) / period) % 1 + 1) % 1;

/**
 * Every room's shell, the kit's way: raised panels, dentils, ribs, the inlaid border and medallion, the lantern and
 * the crystal pendants (in place of flat light panels; `lamps` their [x, z]).
 * Room frame: x across, z from the back wall (-D/2) to the door (+D/2), y up from the floor (its top: floorTop).
 */
export function dressShell({ add, lamp }, { W, D, Hr, F, kind, ax, ow, lamps, floorTop, rug }) {
  const mould = shade(F.wains, 1.16), trim = F.trim, inlay = INLAY[kind] ?? GOLD;
  // raised panels in the wainscot (a moulded frame every ~1.25 m) and dentils under the cornice, on every wall run
  const runs = [
    { x0: -W / 2, x1: W / 2, z: -D / 2, f: 1 },
    { x0: -W / 2, x1: ax - ow / 2, z: D / 2, f: -1 },
    { x0: ax + ow / 2, x1: W / 2, z: D / 2, f: -1 },
  ];
  for (const { x0, x1, z, f } of runs) {
    const len = x1 - x0;
    if (len < 0.6) continue;
    const n = Math.max(1, Math.round(len / 1.25)), pw = len / n, zf = z + f * 0.095;
    for (let i = 0; i < n; i++) {
      const cx = x0 + pw * (i + 0.5), w = pw - 0.24;
      if (w < 0.25) continue;
      add(box(w, 0.04, 0.03, cx, 0.95, zf), mould), add(box(w, 0.04, 0.03, cx, 0.22, zf), mould);
      for (const s of [-1, 1]) add(box(0.04, 0.73, 0.03, cx + (s * w) / 2, 0.585, zf), mould);
    }
    for (let x = x0 + 0.14; x < x1 - 0.1; x += 0.24) add(box(0.09, 0.07, 0.07, x, Hr - 0.235, z + f * 0.12), trim);
  }
  for (const sx of [-1, 1]) {
    const n = Math.max(1, Math.round(D / 1.25)), pd = D / n, xf = sx * (W / 2 - 0.095);
    for (let i = 0; i < n; i++) {
      const cz = -D / 2 + pd * (i + 0.5), d = pd - 0.24;
      if (d < 0.25) continue;
      add(box(0.03, 0.04, d, xf, 0.95, cz), mould), add(box(0.03, 0.04, d, xf, 0.22, cz), mould);
      for (const s of [-1, 1]) add(box(0.03, 0.73, 0.04, xf, 0.585, cz + (s * d) / 2), mould);
    }
    for (let z = -D / 2 + 0.14; z < D / 2 - 0.1; z += 0.24) add(box(0.07, 0.07, 0.09, sx * (W / 2 - 0.12), Hr - 0.235, z), trim);
  }
  // ribs across the ceiling from pilaster to pilaster, a gilt fillet under each
  for (let z = -D / 2 + 2.5; z < D / 2 - 1.5; z += 3) {
    add(box(W - 0.3, 0.14, 0.12, 0, Hr - 0.07, z), trim);
    add(box(W - 0.3, 0.02, 0.04, 0, Hr - 0.15, z), GOLD);
  }
  // the floor: a border inlaid half a metre in from the walls, a medallion under the lantern (flush: millimetres)
  const bt = floorTop + 0.001;
  for (const s of [-1, 1]) {
    add(box(W - 1.0, 0.002, 0.1, 0, bt, s * (D / 2 - 0.5)), inlay);
    add(box(0.1, 0.002, D - 1.0, s * (W / 2 - 0.5), bt, 0), inlay);
  }
  const R = Math.max(0.55, Math.min(1.5, Math.min(W, D) * 0.2));
  const mt = floorTop + rug + 0.002;
  add(star(8, Math.min(R * 0.95, W * 0.16, D * 0.16), Math.min(R * 0.95, W * 0.16, D * 0.16) * 0.45, 0, mt, 0), inlay);
  add(strip(new THREE.RingGeometry(Math.min(R, W * 0.17, D * 0.17), Math.min(R, W * 0.17, D * 0.17) + 0.06, 40).rotateX(-Math.PI / 2).translate(0, mt, 0)), shade(inlay, 0.8));
  // the lantern: an iron ring at the ceiling, crystal panes down to a smaller ring, ribs between them, a finial
  const drop = Math.max(0.3, Math.min(0.9, Hr - 2.6)), h = drop * 0.65, top = Hr - 0.05, r2 = R * 0.4;
  lamp(strip(new THREE.CircleGeometry(R * 0.95, 8).rotateX(Math.PI / 2).translate(0, Hr - 0.015, 0)), "#f4fff0");
  add(ring(R, 0.05, 0, top, 0, true, 16), IRON), add(ring(R + 0.06, 0.025, 0, top - 0.03, 0, true, 16), GOLD);
  lamp(strip(new THREE.CylinderGeometry(R * 0.97, r2, h, 8, 1, true).translate(0, top - h / 2, 0)), "#e8ffd8");
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add(beam([R * Math.cos(a), top, R * Math.sin(a)], [r2 * Math.cos(a), top - h, r2 * Math.sin(a)], 0.045), IRON);
  }
  add(ring(r2, 0.035, 0, top - h, 0, true, 12), GOLD);
  lamp(gem(0.13, 0, top - h - 0.2, 0, 1.9), CRYSTAL);
  lamp(gem(0.05, 0, top - h - 0.45, 0, 1.6), ACID);
  // crystal pendants where the lights are (none where the lantern hangs)
  const rod = Math.max(0.15, Math.min(0.5, Hr - 2.8));
  for (const [x, z] of lamps) {
    if (Math.hypot(x, z) < R + 0.4) continue;
    add(cyl(0.012, 0.012, rod, x, Hr - rod, z, 6), GOLD);
    add(cyl(0.08, 0.05, 0.05, x, Hr - 0.05, z, 8), GOLD);
    lamp(gem(0.11, x, Hr - rod - 0.15, z, 1.5), CRYSTAL);
  }
}

/**
 * A room's moving part, its pieces merged into one mesh (one draw): `pieces` [[geometry, colour], ...] round its
 * pivot (0, 0, 0); `step(mesh, t)` moves it. glow: its pieces light up (neon), else the toy finish.
 */
export function makePart(pieces, { glow = false, color = null } = {}) {
  const geo = mergeGeometries(pieces.map(([g, c]) => paint(g, c)));
  // (color: one colour of its own, to change as it moves: a ripening fruit)
  const mat = glow ? neon("#ffffff", BUILDING_GLOW, { vertexColors: true, name: "room_part" }) : color ? toy(color, { rough: 0.45 }).clone() : toy("#ffffff", { vertexColors: true, rough: 0.5 }).clone();
  if (!glow) mat.userData.own = true;
  return new THREE.Mesh(geo, mat);
}

// --- the families' own dressing --------------------------------------------------------------------------------------
/** Each family's dressing beyond its furniture: ctx = { add, lamp, solid, W, D, Hr, ax, kx, cw, back, fam }. */
// The vault family's great round door on the back wall: an iron frame with its hinges, and the door in it turning
// slowly (its spokes, bolts and gilt rings going round), a crystal at its hub.
export function vaultDoor(c, x, y, z, r) {
  c.add(strip(new THREE.TorusGeometry(r + 0.06, 0.12, 8, 40).translate(x, y, z - 0.08)), IRON);
  c.add(strip(new THREE.TorusGeometry(r + 0.2, 0.03, 6, 40).translate(x, y, z - 0.1)), GOLD);
  for (const dy of [-0.45, 0.45]) c.add(box(0.34, 0.22, 0.2, x + r + 0.12, y + dy * r, z - 0.05), IRON), c.add(cyl(0.05, 0.05, 0.3, x + r + 0.12, y + dy * r - 0.15, z + 0.05, 8), GOLD);
  const disc = (rr, d, zz) => strip(new THREE.CylinderGeometry(rr, rr, d, 36).rotateX(Math.PI / 2).translate(0, 0, zz));
  const pieces = [[disc(r, 0.26, 0), "#8d96a3"], [disc(r * 0.82, 0.04, 0.14), "#9fa8b4"], [strip(new THREE.TorusGeometry(r * 0.82, 0.03, 6, 36).translate(0, 0, 0.16)), GOLD], [strip(new THREE.TorusGeometry(r * 0.4, 0.025, 6, 28).translate(0, 0, 0.17)), GOLD]];
  for (let i = 0; i < 6; i++) pieces.push([strip(new THREE.BoxGeometry(0.07, r * 0.66, 0.05).translate(0, r * 0.43, 0.18).rotateZ((i * Math.PI) / 3)), "#5d6672"]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    pieces.push([ball(0.045, Math.cos(a) * r * 0.91, Math.sin(a) * r * 0.91, 0.14, 8), GOLD]);
  }
  pieces.push([disc(0.16, 0.08, 0.2), GOLD]);
  c.part(pieces, (m, t) => (m.rotation.z = t * 0.12)).position.set(x, y, z);
  c.lamp(gem(0.1, x, y, z + 0.3, 1.4), CRYSTAL);
}

// --- shared pieces for the families' dressing and the centrepieces ---------------------------------------------------
/** A piece made at the origin facing +z, turned (ry) and set at x, y, z. */
export const at = (g, x, y, z, ry = 0) => g.rotateY(ry).translate(x, y, z);
/** A flat star stood up, facing the room (+z). */
export const upStar = (n, r, ri, x, y, z) => star(n, r, ri, 0, 0, 0).rotateX(Math.PI / 2).translate(x, y, z);
const slab = (pts, depth = 0.012) => {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  return strip(new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2));
};
/** A flag flying from its pole (the pole at the origin), pointing +x: seen from either side. */
export const flagGeo = (w, h) => slab([[0, 0], [w, -h / 2], [0, -h]]);
/** A pennant hanging from its top edge (the origin), pointing down. */
export const pennantGeo = (w, h) => slab([[-w / 2, 0], [w / 2, 0], [0, -h]]);
/** An arrow board from its post (the origin) out along +x. */
export const arrowGeo = (len, h) => slab([[0.06, h / 2], [len - h * 0.6, h / 2], [len, 0], [len - h * 0.6, -h / 2], [0.06, -h / 2]], 0.03);
/** A bell hung from the origin (pieces, for a part that swings it). */
export const bellPieces = (r, col = GOLD) => [
  [ring(0.05, 0.015, 0, -0.03, 0, false, 10), col],
  [cyl(r * 0.5, r * 0.45, 0.06, 0, -0.1, 0, 14), col],
  [cyl(r, r * 0.45, r * 1.1, 0, -0.1 - r * 1.1, 0, 18), col],
  [ring(r * 1.02, 0.025, 0, -0.1 - r * 1.1, 0, true, 20), shade(col, 0.85)],
  [ball(r * 0.18, 0, -0.12 - r * 1.15, 0, 8), IRON],
];

/** A frieze round the walls above the wainscot (back and sides): gilt fillets over and under, `motif(x, y, z, ry)`
 *  every 1.4 m or so. */
export function frieze(c, motif) {
  const y = Math.max(2.45, c.Hr - 1.15);
  if (y > c.Hr - 0.5) return;
  const walls = [
    { len: c.W, at: (u) => [u, c.back + 0.03], ry: 0 },
    { len: c.D, at: (u) => [-c.W / 2 + 0.03, u], ry: Math.PI / 2 },
    { len: c.D, at: (u) => [c.W / 2 - 0.03, u], ry: -Math.PI / 2 },
  ];
  for (const w of walls) {
    const [cx, cz] = w.at(0);
    for (const dy of [-0.21, 0.21]) c.add(box(w.len - 0.1, 0.035, 0.03, cx, y + dy, cz, w.ry), GOLD);
    const n = Math.max(1, Math.round(w.len / 1.4));
    for (let i = 0; i < n; i++) {
      const [x, z] = w.at(-w.len / 2 + ((i + 0.5) * w.len) / n);
      motif(x, y, z, w.ry);
    }
  }
}

/** Cards (or lines) going up a board like a feed: `rows` a `pitch` apart, up one pitch a `period`; the header and the
 *  sill (plates over and under the window) hide where they come and go. The window: y0 to y0 + (rows - 1) pitch. */
export function feed(c, { x, y0, z, w, rows, pitch, cols = 1, colours, period, plate = GOLD, line = ACID }) {
  const pieces = [], cw = (w - 0.08 * (cols + 1)) / cols;
  for (let r = 1; r <= rows; r++) for (let k = 0; k < cols; k++) {
    const cx = -w / 2 + 0.08 + cw / 2 + k * (cw + 0.08), cy = (r - 0.5) * pitch;
    pieces.push([box(cw, pitch * 0.78, 0.012, cx, cy, 0), colours[(r + k) % colours.length]]);
    if (line) pieces.push([box(cw * 0.7, Math.min(0.025, pitch * 0.12), 0.014, cx - cw * 0.1, cy + pitch * 0.22, 0.001), line]);
  }
  c.part(pieces, (m, t) => (m.position.y = y0 + (cycle(t, period) - 1) * pitch), { glow: true }).position.set(x, y0, z);
  c.add(box(w + 0.1, (rows + 1) * pitch + 0.08, 0.04, x, y0 + ((rows - 1) * pitch) / 2, z - 0.035), "#141a12");
  for (const y of [y0 - pitch / 2, y0 + (rows - 0.5) * pitch]) c.add(box(w + 0.2, pitch + 0.04, 0.05, x, y, z + 0.04), plate);
}

/** A ticker: tiles going along a strip right to left, its gilt end caps hiding where they come and go; hung from the
 *  ceiling on two rods unless `stand`. */
export function ticker(c, x, y, z, w, period = 8, colours = [ACID, WHITE, ACID, CRYSTAL]) {
  const n = Math.max(2, Math.round(w / 0.36)), p = w / n, pieces = [];
  for (let i = 1; i <= n; i++) pieces.push([box(p * 0.8, 0.15, 0.012, -w / 2 - p / 2 + i * p, 0, 0), colours[i % colours.length]]);
  c.add(box(w + 0.1, 0.28, 0.04, x, y, z - 0.035), "#141a12");
  c.part(pieces, (m, t) => (m.position.x = x - cycle(t, period) * p), { glow: true }).position.set(x, y, z);
  for (const s of [-1, 1]) {
    c.add(box(p + 0.08, 0.32, 0.06, x + s * (w / 2 + p / 2), y, z + 0.02), GOLD);
    c.add(cyl(0.012, 0.012, c.Hr - y - 0.16, x + s * (w / 2 + p / 2), y + 0.16, z, 6), GOLD);
  }
}

export const FAMILY = {
  vault(c) {
    // a teller's grille of brass bars along the counter, open over the middle where you're served, crystal finials
    // (on each counter wing facing the door; open over the middle of the one you're served at)
    for (const k of c.wings ?? []) {
      if (k.face[0]) continue;
      const y = 1.11, x0 = k.x - k.wx / 2 + 0.1, x1 = k.x + k.wx / 2 - 0.1, open = k.x === c.kx ? Math.min(0.5, k.wx / 4) : 0, mid = k.x, z = k.z + 0.3;
      for (let x = x0; x <= x1 + 1e-6; x += 0.12) if (Math.abs(x - mid) > open) c.add(cyl(0.014, 0.014, 0.36, x, y, z, 6), GOLD);
      for (const [a, b] of open ? [[x0, mid - open], [mid + open, x1]] : [[x0, x1]]) {
        if (b - a < 0.1) continue;
        c.add(box(b - a, 0.04, 0.05, (a + b) / 2, y + 0.36, z), GOLD);
        c.lamp(gem(0.06, a, y + 0.48, z, 1.6), CRYSTAL), c.lamp(gem(0.06, b, y + 0.48, z, 1.6), CRYSTAL);
      }
    }
  },
};

// --- the centrepieces -------------------------------------------------------------------------------------------------
// Each: (c) => void, c = { add, lamp, solid, part, Z: { x, z, w, d, h } (the space behind the counter: its middle,
// width, depth, height), fam, Hr, W, D, back, ax, kx, cw, floorTop, rug }; `part(pieces, step, opts)` adds a moving
// part (returns its mesh, to place). `door: true` on one tells the vault family to leave out its own vault door.
export const plinth = (c, w, d, h, col = STONE, x = c.Z.x, z = c.Z.z) => {
  c.add(box(w, h, d, x, h / 2, z), col);
  c.add(box(w + 0.06, 0.04, d + 0.06, x, h + 0.02, z), GOLD);
  c.add(box(w + 0.08, 0.08, d + 0.08, x, 0.04, z), shade(col, 0.8));
  c.solid(x, z, w + 0.1, d + 0.1, h + 0.05);
};
export const coinGeo = (x, y, z, r = 0.07) => strip(new THREE.CylinderGeometry(r, r, 0.018, 14).translate(x, y, z));

export const CENTRE = {
  // The Ledger Bank: the great ledger open on its tall lectern, tilted to the room, its pages turning; coins settling
  // in the tray on its stand beside it
  ledger(c) {
    const { x, z } = c.Z, lx = x - 0.25, ly = 1.66, tilt = -0.6;
    c.add(box(0.5, 1.45, 0.4, lx, 0.725, z), DARK), c.add(box(0.7, 0.08, 0.55, lx, 0.04, z), shade(DARK, 0.8)), c.add(box(0.56, 0.05, 0.46, lx, 1.45, z), GOLD);
    c.add(strip(new THREE.BoxGeometry(1.15, 0.06, 0.8).rotateX(tilt).translate(lx, ly - 0.06, z)), "#5a2a2a"); // (its cover)
    for (const s2 of [-1, 1]) c.add(strip(new THREE.BoxGeometry(0.54, 0.06, 0.72).rotateZ(s2 * -0.07).rotateX(tilt).translate(lx + s2 * 0.275, ly, z)), "#fbf6e8");
    for (let i = 0; i < 5; i++) c.add(strip(new THREE.BoxGeometry(0.4, 0.004, 0.02).rotateX(tilt).translate(lx - 0.28, ly + 0.035 - i * 0.05 * Math.sin(-tilt), z - 0.2 + i * 0.1 * Math.cos(tilt))), "#7a6a5a");
    c.add(gem(0.06, lx, ly + 0.05, z + 0.42, 1.3), GOLD); // (its clasp)
    const page = c.part([[box(0.52, 0.006, 0.68, 0.26, 0, 0), "#fffaf0"]], (m, t) => {
      const u = cycle(t, 6);
      m.rotation.z = Math.PI * (u < 0.7 ? 0 : Math.min(1, (u - 0.7) / 0.25)) ** 1.5;
    });
    page.position.set(lx, ly + 0.035, z), page.rotation.x = tilt;
    const tx = x + 0.75;
    c.add(cyl(0.05, 0.05, 1.3, tx, 0, z, 10), GOLD), c.add(cyl(0.2, 0.2, 0.05, tx, 0, z, 16), GOLD), c.add(cyl(0.2, 0.3, 0.06, tx, 1.3, z, 20), GOLD);
    for (let i = 0; i < 7; i++) c.add(coinGeo(tx + Math.cos(i * 1.1) * 0.13, 1.37 + (i % 2) * 0.018, z + Math.sin(i * 1.1) * 0.1), COIN);
    c.part([[coinGeo(0, 0, 0, 0.08), COIN]], (m, t) => {
      const u = cycle(t, 3.2);
      m.position.y = 1.4 + Math.max(0, 1 - u * 2.2) * 0.9;
      m.rotation.x = u < 0.45 ? u * 9 : 0;
    }).position.set(tx + 0.02, 0, z + 0.02);
    c.lamp(gem(0.12, tx, 2.5, z, 1.8), CRYSTAL), c.add(cyl(0.012, 0.012, 0.6, tx, 1.75, z, 6), GOLD);
    c.solid(lx, z, 0.75, 0.6, 1.75), c.solid(tx, z, 0.65, 0.65, 1.45);
  },
  // The Chronicle: a tall clock of the chain's time, a crystal face, its pendulum swinging, its hands going round
  chronicle(c) {
    const { x, z } = c.Z, H = Math.min(c.Z.h, 2.5), fy = H - 0.42;
    c.add(box(0.8, H, 0.42, x, H / 2, z), DARK);
    c.add(box(0.9, 0.1, 0.5, x, H + 0.05, z), GOLD), c.add(box(0.92, 0.12, 0.5, x, 0.06, z), shade(DARK, 0.8));
    c.lamp(box(0.5, H - 1.3, 0.02, x, (H - 1.3) / 2 + 0.25, z + 0.215), "#cfe8ff"); // (the case's glass, lit within)
    c.lamp(strip(new THREE.CircleGeometry(0.3, 24).translate(x, fy, z + 0.22)), CRYSTAL);
    c.add(ring(0.31, 0.025, x, fy, z + 0.225, false, 24), GOLD);
    for (let i = 0; i < 12; i++) c.add(box(0.02, 0.05, 0.01, x + Math.sin((i * Math.PI) / 6) * 0.25, fy + Math.cos((i * Math.PI) / 6) * 0.25, z + 0.232), IRON);
    c.part([[box(0.025, 0.24, 0.01, 0, 0.1, 0), IRON], [box(0.018, 0.16, 0.01, 0, 0.07, 0.008), GOLD]], (m, t) => (m.rotation.z = -t * 0.35)).position.set(x, fy, z + 0.235);
    c.part([[box(0.02, H - 1.55, 0.02, 0, -(H - 1.55) / 2, 0), GOLD], [strip(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 20).rotateX(Math.PI / 2).translate(0, -(H - 1.5), 0)), GOLD]], (m, t) => (m.rotation.z = Math.sin(t * 2.1) * 0.22)).position.set(x, H - 0.75, z + 0.12);
    c.lamp(gem(0.1, x, H + 0.28, z, 1.8), CRYSTAL);
    c.solid(x, z, 0.95, 0.55, H);
  },
  // The Staking Temple: an altar, a great crystal floating over it, the staked coins going round it
  staking(c) {
    const { x, z } = c.Z;
    plinth(c, 1.3, 0.7, 1.05, WHITE);
    for (const s2 of [-1, 1]) c.add(cyl(0.07, 0.06, 1.0, x + s2 * 0.5, 0.02, z + 0.3, 10), GOLD);
    c.add(box(1.0, 0.12, 0.5, x, 1.13, z), GOLD);
    c.lamp(star(8, 0.3, 0.13, x, 1.195, z), ACID);
    c.part([[gem(0.3, 0, 0, 0, 1.8), CRYSTAL], [gem(0.09, 0, -0.68, 0, 1.4), ACID], [gem(0.07, 0, 0.66, 0, 1.4), CRYSTAL]], (m, t) => {
      m.position.y = 2.0 + Math.sin(t * 1.3) * 0.06;
      m.rotation.y = t * 0.4;
    }, { glow: true }).position.set(x, 2.0, z);
    const coins = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      coins.push([strip(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 14).rotateX(Math.PI / 2).rotateY(-a).translate(Math.cos(a) * 0.62, Math.sin(i * 2.3) * 0.08, Math.sin(a) * 0.36)), COIN]);
    }
    c.part(coins, (m, t) => (m.rotation.y = t * 0.6)).position.set(x, 1.95, z);
  },
  // The POL Reservoir: a tank of the protocol's own water rising and falling in its iron frame, its gauge, its valve
  pol(c) {
    const { x, z } = c.Z, w = Math.min(1.7, c.Z.w - 0.7), H = Math.min(2.3, c.Z.h), tx = x - 0.3;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(box(0.07, H, 0.07, tx + (sx * w) / 2, H / 2, z + sz * 0.3), IRON);
    for (const y of [0.06, H / 2, H]) c.add(box(w + 0.1, 0.06, 0.68, tx, y, z), IRON);
    c.add(box(w, H - 0.1, 0.02, tx, H / 2, z - 0.32), "#18323d"); // (its back plate, dark behind the water)
    c.part([[box(w - 0.06, 1, 0.56, 0, 0.5, 0), "#3fb7d9"], [box(w - 0.06, 0.02, 0.56, 0, 1.0, 0), "#d6f8ff"]], (m, t) => (m.scale.y = (H - 0.3) * (0.4 + 0.45 * swing(t, 14))), { glow: true }).position.set(tx, 0.1, z);
    const gx = x + w / 2 + 0.1;
    c.add(cyl(0.07, 0.07, 1.6, gx, 0, z, 10), IRON);
    c.lamp(strip(new THREE.CircleGeometry(0.24, 24).translate(gx, 1.85, z + 0.05)), CRYSTAL);
    c.add(ring(0.25, 0.03, gx, 1.85, z + 0.055, false), GOLD);
    c.part([[box(0.025, 0.2, 0.01, 0, 0.09, 0), "#c43c3c"]], (m, t) => (m.rotation.z = 1.2 - 2.4 * (0.4 + 0.45 * swing(t, 14)))).position.set(gx, 1.85, z + 0.07);
    c.add(beam([tx + w / 2, 0.7, z], [gx, 0.7, z], 0.09), IRON);
    c.part([[ring(0.18, 0.025, 0, 0, 0, false, 18), "#c43c3c"], [box(0.34, 0.03, 0.03, 0, 0, 0), "#c43c3c"], [box(0.03, 0.34, 0.03, 0, 0, 0), "#c43c3c"]], (m, t) => (m.rotation.z = t * 0.5)).position.set(gx, 1.25, z + 0.12);
    c.lamp(gem(0.1, tx, H + 0.25, z, 1.8), CRYSTAL);
    c.solid(x, z, c.Z.w - 0.1, 0.75, H + 0.1);
  },
  // The Premium Club: the members' door, a velvet-curtained arch behind a velvet rope, a crystal chandelier swaying
  // over it, a record turning on its stand
  premium(c) {
    const { x, z } = c.Z, w = Math.min(1.5, c.Z.w - 0.9), H = Math.min(2.5, c.Z.h), az = z - 0.25;
    for (const s2 of [-1, 1]) c.add(box(0.18, H, 0.2, x + s2 * (w / 2 + 0.09), H / 2, az), GOLD);
    c.add(strip(new THREE.TorusGeometry(w / 2 + 0.09, 0.09, 8, 20, Math.PI).translate(x, H, az)), GOLD);
    c.add(box(w, H, 0.04, x, H / 2, az - 0.08), "#1a2216");
    c.add(strip(new THREE.CircleGeometry(w / 2, 20, 0, Math.PI).translate(x, H, az - 0.06)), "#1a2216");
    c.lamp(star(5, 0.16, 0.07, 0, 0, 0).rotateX(Math.PI / 2).translate(x, H + 0.2, az - 0.03), ACID);
    for (const s2 of [-1, 1]) {
      const folds = [];
      for (let i = 0; i < 4; i++) folds.push([strip(new THREE.CylinderGeometry(0.07, 0.09, H - 0.1, 8).translate(s2 * (0.08 + i * 0.12), (H - 0.1) / 2, 0)), i % 2 ? "#1f4a2a" : "#2a5c34"]);
      c.part(folds, (m, t) => (m.rotation.z = s2 * Math.sin(t * 0.8 + s2) * 0.015)).position.set(x + s2 * (w / 2 - 0.5), 0, az - 0.02);
    }
    for (const s2 of [-1, 1]) c.add(cyl(0.045, 0.035, 0.95, x + s2 * (w / 2 + 0.25), 0, z + 0.3, 10), GOLD), c.add(ball(0.07, x + s2 * (w / 2 + 0.25), 0.98, z + 0.3), GOLD);
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      c.add(ball(0.035, x - w / 2 - 0.25 + u * (w + 0.5), 0.88 - Math.sin(u * Math.PI) * 0.14, z + 0.3, 6), "#a0285a");
    }
    const rx = x + w / 2 + 0.55;
    if (rx + 0.25 < x + c.Z.w / 2 + 0.15) {
      c.add(box(0.42, 1.2, 0.42, rx, 0.6, z), DARK), c.add(box(0.46, 0.03, 0.46, rx, 1.215, z), GOLD);
      c.part([[cyl(0.17, 0.17, 0.012, 0, 0, 0, 24), "#111111"], [cyl(0.05, 0.05, 0.014, 0, 0, 0, 12), ACID]], (m, t) => (m.rotation.y = t * 3.5)).position.set(rx, 1.235, z);
      c.solid(rx, z, 0.5, 0.5, 1.25);
    }
    const cy = c.Hr - 0.25, cr = Math.min(0.5, c.Z.w * 0.2);
    c.add(cyl(0.015, 0.015, 0.25, x, cy, z, 6), GOLD);
    const drops = [[ring(cr, 0.022, 0, 0, 0, true, 20), GOLD], [ring(cr * 0.6, 0.018, 0, -0.16, 0, true, 16), GOLD]];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      drops.push([gem(0.05, Math.cos(a) * cr, -0.13 - (i % 2) * 0.07, Math.sin(a) * cr, 1.8), CRYSTAL]);
    }
    drops.push([gem(0.12, 0, -0.36, 0, 1.8), CRYSTAL]);
    c.part(drops, (m, t) => {
      m.rotation.z = Math.sin(t * 0.9) * 0.04;
      m.rotation.y = t * 0.15;
    }, { glow: true }).position.set(x, cy, z);
    c.solid(x, az, w + 0.4, 0.3, H);
  },
  // The Vesting Orchard: a tree in a pot, its fruit ripening green to gold and back, its leaves stirring
  vesting(c) {
    const { x, z } = c.Z;
    c.add(cyl(0.3, 0.38, 0.5, x, 0, z, 16), "#b56b45"), c.add(ring(0.38, 0.03, x, 0.5, z, true), GOLD);
    c.add(cyl(0.07, 0.05, 1.0, x, 0.5, z, 8), "#6b4a32");
    const crown = [];
    for (const [dx, dy, dz, r] of [[0, 1.7, 0, 0.45], [-0.3, 1.5, 0.1, 0.32], [0.32, 1.55, -0.05, 0.34], [0.05, 1.95, -0.1, 0.3]])
      crown.push([strip(new THREE.IcosahedronGeometry(r, 0).translate(dx, dy - 1.5, dz)), dy > 1.8 ? "#7fc04a" : "#5f9a3c"]);
    c.part(crown, (m, t) => (m.rotation.z = Math.sin(t * 0.7) * 0.03), {}).position.set(x, 1.5, z);
    const fruit = [];
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      fruit.push(strip(new THREE.SphereGeometry(0.06, 10, 6).translate(Math.cos(a) * 0.4, 1.4 + (i % 3) * 0.18 - 1.5, Math.sin(a) * 0.3 + 0.12)));
    }
    const green = new THREE.Color("#8fd14f"), gold = new THREE.Color(COIN);
    c.part([[mergeGeometries(fruit), "#ffffff"]], (m, t) => m.material.color.lerpColors(green, gold, swing(t, 16)), { color: "#8fd14f" }).position.set(x, 1.5, z);
    c.lamp(gem(0.08, x, 2.55, z, 1.8), CRYSTAL);
    c.solid(x, z, 0.8, 0.8, 2.0);
  },
  // The Lighthouse: its lens turning on a stand of rungs (a lock's rungs, 7 days to 4 years), a beam going round, a
  // brass marker climbing the rungs
  ladder(c) {
    const { x, z } = c.Z, H = Math.min(1.9, c.Z.h - 0.5);
    for (const s of [-1, 1]) c.add(box(0.06, H, 0.06, x + s * 0.3, H / 2, z), WHITE);
    for (let y = 0.3; y < H - 0.1; y += 0.32) c.add(box(0.6, 0.05, 0.08, x, y, z), "#c43c3c");
    c.add(cyl(0.32, 0.28, 0.12, x, H, z, 16), WHITE);
    c.part([[cyl(0.18, 0.18, 0.42, 0, 0, 0, 8), CRYSTAL], [strip(new THREE.ConeGeometry(0.14, 0.75, 10, 1, true).rotateZ(Math.PI / 2).translate(0.55, 0.21, 0)), "#fff6c8"]], (m, t) => (m.rotation.y = t * 0.8), { glow: true }).position.set(x, H + 0.12, z);
    c.add(cyl(0.24, 0.05, 0.28, x, H + 0.56, z, 16), "#c43c3c");
    c.part([[box(0.12, 0.06, 0.12, 0, 0, 0), GOLD], [gem(0.04, 0, 0.08, 0, 1.4), ACID]], (m, t) => (m.position.y = 0.32 + (H - 0.6) * swing(t, 12))).position.set(x + 0.36, 0.32, z + 0.05);
    c.solid(x, z, 0.9, 0.6, H + 0.8);
  },
  // The Lock Vault: the round vault door itself, its wheel turning back and forth, its dial spinning, its bolts sliding
  lockVault: Object.assign((c) => {
    const { x, z } = c.Z, R = Math.min(0.95, c.Z.h / 2 - 0.1, c.Z.w / 2 - 0.1), cy = R + 0.12, fz = z - 0.1;
    c.add(box(2 * R + 0.4, 2 * R + 0.3, 0.3, x, cy, fz - 0.15), "#8d939c");
    c.add(strip(new THREE.CylinderGeometry(R, R, 0.22, 40).rotateX(Math.PI / 2).translate(x, cy, fz + 0.05)), "#a9b0ba");
    c.add(ring(R - 0.08, 0.035, x, cy, fz + 0.16, false, 40), GOLD), c.add(ring(R * 0.55, 0.025, x, cy, fz + 0.16, false, 32), GOLD);
    c.part([[ring(0.32, 0.03, 0, 0, 0, false, 24), GOLD], ...[0, 1, 2].map((i) => [box(0.66, 0.035, 0.035, 0, 0, 0).rotateZ((i * Math.PI) / 3), GOLD])], (m, t) => (m.rotation.z = Math.sin(t * 0.6) * 1.2)).position.set(x, cy, fz + 0.22);
    c.part([[strip(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 24).rotateX(Math.PI / 2)), "#2b2f36"], [box(0.02, 0.09, 0.02, 0, 0.05, 0.03), ACID]], (m, t) => (m.rotation.z = Math.floor(t * 1.5) * 0.7 + Math.sin(t * 3) * 0.05)).position.set(x + R * 0.62, cy + R * 0.42, fz + 0.2);
    const bolts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      bolts.push([strip(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 10).rotateZ(Math.PI / 2 - a).translate(Math.cos(a) * (R - 0.02), Math.sin(a) * (R - 0.02), 0)), "#d9dde3"]);
    }
    c.part(bolts, (m, t) => m.scale.setScalar(1 + 0.06 * swing(t, 9))).position.set(x, cy, fz + 0.05);
    c.lamp(gem(0.08, x, cy + R + 0.32, fz - 0.15, 1.8), CRYSTAL);
    c.solid(x, z, 2 * R + 0.45, 0.6, 2 * R + 0.3);
  }, { door: true }),
  // The Fee Locker: a wall of lockers, one door opening on its fees and shutting, coins dropping down its chute
  feeLocker(c) {
    const { x, z } = c.Z, cols = Math.max(2, Math.min(4, Math.floor((c.Z.w - 0.5) / 0.42))), rows = Math.max(3, Math.min(5, Math.floor((c.Z.h - 0.2) / 0.42)));
    const w = cols * 0.42, x0 = x - w / 2 - 0.15, zf = z + 0.05;
    c.add(box(w + 0.08, rows * 0.42 + 0.08, 0.5, x0 + w / 2, (rows * 0.42) / 2 + 0.04, z - 0.2), "#7b8794");
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        if (i === cols - 1 && j === 1) continue;
        const cx = x0 + 0.21 + i * 0.42, cy = 0.25 + j * 0.42;
        c.add(box(0.38, 0.38, 0.03, cx, cy, zf), (i + j) % 2 ? "#9aa6b4" : "#a9b4c1");
        c.add(box(0.03, 0.1, 0.02, cx + 0.13, cy, zf + 0.025), GOLD), c.add(box(0.2, 0.02, 0.02, cx - 0.03, cy + 0.12, zf + 0.025), "#2f3640");
      }
    const hx = x0 + 0.21 + (cols - 1) * 0.42, hy = 0.25 + 0.42;
    c.lamp(box(0.36, 0.36, 0.004, hx, hy, zf - 0.012), "#fff2c0"); // (inside it, its fees glowing)
    c.add(box(0.36, 0.02, 0.1, hx, hy - 0.17, zf + 0.04), "#7b8794");
    for (let i = 0; i < 4; i++) c.add(coinGeo(hx - 0.09 + i * 0.06, hy - 0.15 + (i % 2) * 0.018, zf + 0.04, 0.035), COIN);
    c.part([[box(0.38, 0.38, 0.03, 0.19, 0, 0), "#a9b4c1"], [box(0.03, 0.1, 0.02, 0.32, 0, 0.025), GOLD]], (m, t) => (m.rotation.y = -1.25 * swing(t, 8))).position.set(hx - 0.19, hy, zf);
    const cx = x0 + w + 0.4;
    c.add(strip(new THREE.CylinderGeometry(0.18, 0.06, 0.3, 12, 1, true).translate(cx, 1.7, z)), GOLD);
    c.add(cyl(0.06, 0.06, 1.55, cx, 0, z, 10), IRON), c.add(box(0.36, 0.25, 0.36, cx, 0.125, z), "#7b8794");
    c.part([[coinGeo(0, 0, 0, 0.06), COIN]], (m, t) => {
      const u = cycle(t, 2.6);
      m.position.y = 2.0 - Math.min(1, u * 1.6) * 0.3;
      m.visible = u < 0.62;
    }).position.set(cx, 2.0, z);
    c.solid(x - 0.1, z - 0.05, c.Z.w - 0.1, 0.7, rows * 0.42 + 0.1);
  },
  // The Valley Bank: the NFTs held as collateral, framed on tall easels, a glint going over one; a balance weighing a
  // loan against them
  nftLoan(c) {
    const { x, z } = c.Z, n = c.Z.w > 2.6 ? 3 : 2, w = c.Z.w - 1.0;
    for (let i = 0; i < n; i++) {
      const fx = x - 0.3 - w / 2 + (w * (i + 0.5)) / n, fy = 1.75 + (i % 2) * 0.12;
      c.add(beam([fx - 0.28, 0, z + 0.2], [fx, fy + 0.55, z - 0.05], 0.04), DARK), c.add(beam([fx + 0.28, 0, z + 0.2], [fx, fy + 0.55, z - 0.05], 0.04), DARK);
      c.add(beam([fx, 0, z - 0.3], [fx, fy + 0.5, z - 0.06], 0.04), DARK);
      c.add(box(0.7, 0.05, 0.12, fx, fy - 0.38, z + 0.02), DARK);
      c.add(box(0.66, 0.66, 0.05, fx, fy, z), GOLD);
      c.lamp(box(0.54, 0.54, 0.01, fx, fy, z + 0.03), ["#7fe0c8", "#c6f000", "#9fe0ff"][i % 3]);
      c.lamp(star(5, 0.14, 0.06, 0, 0, 0).rotateX(Math.PI / 2).translate(fx, fy, z + 0.04), WHITE);
    }
    c.part([[box(0.06, 0.56, 0.01, 0, 0, 0), "#ffffff"]], (m, t) => {
      const u = cycle(t, 7);
      m.position.x = x - 0.3 - w / 2 + w / (2 * n) - 0.26 + u * 0.52;
      m.visible = u < 0.95;
    }, { glow: true }).position.set(x, 1.75, z + 0.045);
    const bx = x + c.Z.w / 2 - 0.35;
    c.add(cyl(0.14, 0.1, 0.06, bx, 0, z, 12), GOLD), c.add(cyl(0.03, 0.03, 1.75, bx, 0.06, z, 8), GOLD);
    c.part([[box(0.7, 0.035, 0.035, 0, 0, 0), GOLD], [gem(0.05, 0, 0.08, 0, 1.4), CRYSTAL], ...[-1, 1].flatMap((s2) => [[beam([s2 * 0.33, 0, 0], [s2 * 0.33, -0.34, 0], 0.012), GOLD], [cyl(0.12, 0.14, 0.035, s2 * 0.33, -0.36, 0, 14), GOLD]])], (m, t) => (m.rotation.z = Math.sin(t * 0.8) * 0.12)).position.set(bx, 1.82, z);
    c.solid(x, z, c.Z.w - 0.1, 0.65, 2.4);
  },
  // The Credit Union: a great coin jar on its stand and the coins dropping into it, an abacus's beads sliding
  lending(c) {
    const { x, z } = c.Z, jx = x - c.Z.w / 2 + 0.55;
    plinth(c, 0.8, 0.6, 1.0, DARK, jx, z);
    c.lamp(strip(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 20, 1, true).translate(jx, 1.5, z)), "#d6f5ff");
    c.add(ring(0.32, 0.03, jx, 1.95, z, true), GOLD), c.add(ring(0.32, 0.03, jx, 1.06, z, true), GOLD);
    for (let i = 0; i < 22; i++) c.add(coinGeo(jx + Math.cos(i * 2.4) * 0.17, 1.08 + i * 0.018, z + Math.sin(i * 2.4) * 0.15, 0.08), COIN);
    c.part([[coinGeo(0, 0, 0, 0.08), COIN]], (m, t) => {
      const u = cycle(t, 3.6);
      m.position.y = 2.4 - Math.min(1, u * 1.8) * 0.9;
      m.rotation.x = u * 6;
      m.visible = u < 0.56;
    }).position.set(jx, 2.4, z);
    const ax = Math.min(x + c.Z.w / 2 - 0.65, jx + 1.25), rows = [1.35, 1.52, 1.69, 1.86];
    c.add(box(0.95, 1.15, 0.35, ax, 0.575, z), DARK), c.add(box(1.0, 0.05, 0.4, ax, 1.175, z), GOLD);
    for (const s2 of [-1, 1]) c.add(box(0.05, 0.85, 0.05, ax + s2 * 0.45, 1.6, z), DARK);
    c.add(box(0.95, 0.05, 0.05, ax, 2.03, z), DARK);
    for (const y of rows) c.add(box(0.86, 0.012, 0.012, ax, y, z), GOLD);
    const beads = [];
    rows.forEach((y, j) => {
      for (let i = 0; i < 5; i++) beads.push([ball(0.038, -0.34 + i * 0.08, y - 1.6, 0, 8), j % 2 ? ACID : WHITE]);
    });
    c.part(beads, (m, t) => (m.position.x = ax + 0.26 * swing(t, 6))).position.set(ax, 1.6, z);
    c.solid(ax, z, 1.05, 0.45, 2.1);
  },
  // The Pooled Vault: ETH pooled to lend, a crystal of it over its pedestal; the pool itself inlaid in the floor in the
  // middle of the room (flush: you walk over it), its coins swirling, ripples going out
  lendVault(c) {
    const { x, z } = c.Z;
    plinth(c, 0.7, 0.55, 1.15, WHITE);
    for (const s2 of [-1, 1]) c.add(beam([x + s2 * 0.32, 1.17, z], [x + s2 * 0.12, 1.75, z], 0.03), GOLD);
    c.part([[diamond(0.28, 0, 0, 0), "#bfe9ff"], [gem(0.07, 0, -0.5, 0, 1.4), ACID]], (m, t) => {
      m.position.y = 1.95 + Math.sin(t) * 0.06;
      m.rotation.y = t * 0.5;
    }, { glow: true }).position.set(x, 1.95, z);
    const R = Math.min(1.2, c.W * 0.17, c.D * 0.17), y = c.floorTop + c.rug + 0.004;
    const rm = c.room ?? c, Y = (c.room ? 0.019 : y);
    rm.add(strip(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2).translate(0, Y - 0.001, 0)), "#24506a");
    const coins = [];
    for (let i = 0; i < 16; i++) {
      const a = i * 0.9, rr = R * (0.2 + (i % 5) * 0.15);
      coins.push([strip(new THREE.CircleGeometry(0.07, 12).rotateX(-Math.PI / 2).translate(Math.cos(a) * rr, 0, Math.sin(a) * rr)), COIN]);
    }
    rm.part(coins, (m, t) => (m.rotation.y = t * 0.25), { glow: true }).position.set(0, Y + 0.001, 0);
    rm.part([[strip(new THREE.RingGeometry(0.96, 1, 40).rotateX(-Math.PI / 2)), "#9fe0ff"]], (m, t) => m.scale.setScalar(0.05 + R * cycle(t, 4)), { glow: true }).position.set(0, Y + 0.002, 0);
  },
  // The Launch Escrow: a launch's rocket sealed in a glass case on a strongbox, the time lock on its front turning,
  // its timer flipping the seconds
  rugEscrow(c) {
    const { x, z } = c.Z, H = Math.min(2.4, c.Z.h), b = 1.0;
    plinth(c, 0.95, 0.7, b, "#7b8794");
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.add(box(0.04, H - b, 0.04, x + sx * 0.44, b + (H - b) / 2, z + sz * 0.32), GOLD);
    c.add(box(0.95, 0.05, 0.72, x, H, z), GOLD);
    c.add(cyl(0.1, 0.1, 0.65, x, b + 0.05, z, 12), WHITE), c.add(strip(new THREE.ConeGeometry(0.1, 0.26, 12).translate(x, b + 0.83, z)), "#c43c3c");
    for (let i = 0; i < 3; i++) c.add(box(0.03, 0.16, 0.16, x + Math.cos((i * 2 * Math.PI) / 3) * 0.11, b + 0.13, z + Math.sin((i * 2 * Math.PI) / 3) * 0.11, (i * 2 * Math.PI) / 3), "#c43c3c");
    c.lamp(cyl(0.05, 0.05, 0.3, x, b + 0.4, z + 0.09, 8), ACID);
    for (const [ax2, az2] of [[0.45, 0], [-0.45, 0]]) c.add(box(0.012, H - b - 0.05, 0.6, x + ax2, b + (H - b) / 2, z + az2), "#cfeefc");
    c.part([[ring(0.12, 0.022, 0, 0, 0, false, 20), GOLD], [box(0.02, 0.11, 0.02, 0, 0.055, 0), ACID]], (m, t) => (m.rotation.z = -t * 0.5)).position.set(x - 0.22, b * 0.55, z + 0.4);
    c.add(box(0.32, 0.18, 0.02, x + 0.2, b * 0.55, z + 0.39), "#141a12");
    c.part([[box(0.12, 0.12, 0.02, 0, 0, 0), ACID]], (m, t) => (m.rotation.x = Math.min(1, (t % 1) * 6) * Math.PI), { glow: true }).position.set(x + 0.2, b * 0.55, z + 0.41);
  },
  // The Treasure Vault: its fusion altar, a crystal turning over it, a chest either side on its stand, one lid
  // breathing open on its gold
  treasure(c) {
    const { x, z } = c.Z, cb = 0.85;
    c.add(cyl(0.48, 0.42, 1.1, x, 0, z, 16), STONE), c.add(ring(0.44, 0.04, x, 1.1, z, true), GOLD), c.add(ring(0.5, 0.05, x, 0.05, z, true), GOLD);
    c.lamp(star(6, 0.34, 0.15, x, 1.105, z), ACID);
    c.part([[diamond(0.26, 0, 0, 0), CRYSTAL], [gem(0.06, 0.38, 0.12, 0, 1.5), "#ff9ad8"], [gem(0.06, -0.38, -0.12, 0, 1.5), ACID]], (m, t) => {
      m.rotation.y = t * 0.6;
      m.position.y = 1.8 + Math.sin(t * 1.1) * 0.05;
    }, { glow: true }).position.set(x, 1.8, z);
    c.solid(x, z, 1.0, 1.0, 1.15);
    for (const s2 of [-1, 1]) {
      const cx = x + s2 * Math.min(1.05, c.Z.w / 2 - 0.4);
      c.add(box(0.7, cb, 0.5, cx, cb / 2, z), shade(STONE, 0.85)), c.add(box(0.74, 0.04, 0.54, cx, cb, z), GOLD);
      c.add(box(0.62, 0.38, 0.4, cx, cb + 0.21, z), "#7a4a2a");
      for (const b2 of [-0.2, 0.2]) c.add(box(0.05, 0.4, 0.42, cx + b2, cb + 0.22, z), GOLD);
      c.add(box(0.08, 0.1, 0.03, cx, cb + 0.32, z + 0.21), GOLD);
      const ly = cb + 0.4;
      if (s2 < 0) c.add(strip(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(cx, ly, z)), "#7a4a2a");
      else {
        for (let i = 0; i < 5; i++) c.add(coinGeo(cx - 0.18 + i * 0.09, ly + 0.01, z + (i % 2) * 0.06 - 0.03), COIN);
        c.lamp(box(0.5, 0.01, 0.3, cx, ly + 0.005, z), "#ffe9a0");
        c.part([[strip(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, 0, 0.2)), "#7a4a2a"], [box(0.05, 0.02, 0.42, -0.2, 0.2, 0.2), GOLD], [box(0.05, 0.02, 0.42, 0.2, 0.2, 0.2), GOLD]], (m, t) => (m.rotation.x = -0.55 * swing(t, 7))).position.set(cx, ly, z - 0.2);
      }
      c.solid(cx, z, 0.78, 0.58, cb + 0.65);
    }
  },
};
