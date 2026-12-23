// rooms-lodge.js: the ski lodges' and gear huts' insides (ski/houses.js), in the house style every other building's
// room has (rooms-in.js: plaster over a wainscot, the kit's panels, dentils, lantern and pendants, a frieze of the
// family's own, the counter where E opens the place, a centrepiece on the line from the door). The owner, 2026-12-11:
// "make sure all buildings have interiors that are similar in branding and style to the rest of the interiors".
//   LODGE_CENTRE   "ski-lodge": the great stone fireplace, its fire alive, skis crossed over a lime star
//                  "gear-hut":  the demo stand, a pair of skis turning on its plinth under a crystal
//   LODGE_FAMILY   the frieze: lime snowflakes between gilt peaks
//   LODGE_DRESS    ski racks and boot shelves by the back wall, a counter with cocoa on it, poles in a tub by the door
//   lodgeFurniture settles under coat pegs down both walls, tables by the fire where there's room for them
// The pieces and the rules (one merged mesh per room, a mesh per moving part, nothing raised underfoot) are
// rooms-kit.js's and rooms-in.js's.
import * as THREE from "three";
import { ACID, CRYSTAL, DARK, GOLD, IRON, STONE, WHITE, WOOD, at, ball, beam, box, cyl, frieze, gem, plinth, ring, shade, star, strip, upStar } from "./rooms-kit.js";

const INK = "#141a12", DEEP = "#1f4a2a", GREEN = "#2a5c34", PINE = "#a47c54", EMBER = "#ff8a1f", AMBER = "#ffb340", COCOA = "#5a3a28", PAPER = "#f3ead2";
const COATS = [ACID, WHITE, DEEP, "#9fe0ff", "#9ee81f", PAPER];
const SKIS = [ACID, WHITE, "#9ee81f", "#9fe0ff", AMBER, DEEP];

/** A pair of skis stood up at the origin, tips up and turned a little forward, facing +z (h tall). */
const skiPair = (h, col, trim = INK) => {
  const out = [];
  for (const s of [-1, 1]) {
    out.push([box(0.085, h - 0.14, 0.022, s * 0.055, (h - 0.14) / 2, 0), col]);
    out.push([strip(new THREE.BoxGeometry(0.075, 0.18, 0.02).rotateX(0.35).translate(s * 0.055, h - 0.07, 0.026)), col]);
    out.push([box(0.09, 0.1, 0.024, s * 0.055, h * 0.72, 0.001), trim]);
    out.push([box(0.07, 0.16, 0.05, s * 0.055, h * 0.42, 0.03), INK]); // (its binding)
  }
  return out;
};
/** A snowboard stood up at the origin, facing +z. */
const board = (h, col, trim) => [
  [box(0.27, h - 0.27, 0.022, 0, h / 2, 0), col],
  ...[-1, 1].map((s) => [strip(new THREE.CylinderGeometry(0.135, 0.135, 0.022, 18).rotateX(Math.PI / 2).translate(0, h / 2 + (s * (h - 0.27)) / 2, 0)), col]),
  [box(0.275, 0.09, 0.024, 0, h * 0.5, 0.001), trim],
  ...[-1, 1].map((s) => [box(0.22, 0.05, 0.05, 0, h / 2 + s * 0.26, 0.03), INK]),
];
/** A ski boot standing at x, y, z, its toe to +z. */
const boot = (c, x, y, z, col, ry = 0) => {
  c.add(at(box(0.11, 0.1, 0.28, 0, 0.05, 0.03), x, y, z, ry), col), c.add(at(strip(new THREE.BoxGeometry(0.12, 0.24, 0.14).rotateX(0.12).translate(0, 0.2, -0.05)), x, y, z, ry), col);
  c.add(at(box(0.115, 0.03, 0.285, 0, 0.015, 0.03), x, y, z, ry), INK), c.add(at(box(0.125, 0.02, 0.15, 0, 0.24, -0.04), x, y, z, ry), WHITE);
};
/** A helmet resting at x, y, z, looking to +z: its shell and its goggles. */
const helmet = (c, x, y, z, col, ry = 0, k = 1) => {
  c.add(at(strip(new THREE.SphereGeometry(0.13 * k, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62).translate(0, 0.07 * k, 0)), x, y, z, ry), col);
  c.add(at(box(0.2 * k, 0.07 * k, 0.04 * k, 0, 0.07 * k, 0.11 * k), x, y, z, ry), INK), c.lamp(at(box(0.16 * k, 0.04 * k, 0.012 * k, 0, 0.07 * k, 0.133 * k), x, y, z, ry), CRYSTAL);
};
const mug = (c, x, y, z, col = WHITE) => (c.add(cyl(0.04, 0.045, 0.09, x, y, z, 10), col), c.add(cyl(0.038, 0.038, 0.004, x, y + 0.088, z, 10), COCOA), c.add(ring(0.028, 0.008, x + 0.055, y + 0.045, z, false, 8), col));

export const LODGE_FAMILY = {
  lodge(c) {
    frieze(c, (x, y, z, ry) => {
      c.lamp(at(upStar(6, 0.16, 0.045, 0, 0, 0.006), x, y, z, ry), ACID);
      c.lamp(at(upStar(6, 0.07, 0.03, 0, 0, 0.009), x, y, z, ry), WHITE);
      for (const s of [-1, 1]) {
        const peak = (w, h, dx) => strip(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(dx - w, -0.12), new THREE.Vector2(dx + w, -0.12), new THREE.Vector2(dx, -0.12 + h)])).translate(s * 0.42, 0, 0.012));
        c.add(at(peak(0.14, 0.24, 0), x, y, z, ry), GOLD), c.add(at(peak(0.09, 0.15, s * 0.13).translate(0, 0, 0.002), x, y, z, ry), shade(GOLD, 0.8));
      }
    });
  },
};

export const LODGE_CENTRE = {
  // The great fireplace: a stone breast from the hearth up to the ceiling, a timber mantel with its lit lime line, logs
  // burning (tongues of flame that lick and lean, sparks going up), skis crossed over a gilt ring and a lime star
  "ski-lodge"(c) {
    const { x, z } = c.Z, w = Math.max(1.5, Math.min(2.4, c.Z.w)), H = Math.max(2.4, Math.min(3.4, c.Hr - 0.35)), bz = c.back + 0.06, fz = z + 0.2, d = fz - bz, ow = w * 0.54, oh = 0.92, mz = bz + d / 2;
    const jamb = (w - ow) / 2;
    c.add(box(w + 0.3, 0.07, 0.5, x, 0.035, fz + 0.2), shade(STONE, 0.75)); // the hearth
    for (const s of [-1, 1]) c.add(box(jamb, oh, d, x + s * (ow + jamb) * 0.5, oh / 2, mz), shade(STONE, 0.72));
    c.add(box(w, H - oh, d, x, oh + (H - oh) / 2, mz), shade(STONE, 0.72));
    c.add(box(ow, oh, 0.05, x, oh / 2, bz + 0.12), "#1b1714"), c.add(box(ow, 0.03, d - 0.1, x, 0.04, mz), "#2a2320");
    // (its front: courses of cut stone, each its own shade, round the fire's mouth)
    let n = 0;
    for (let y = 0.02, r = 0; y < H - 0.06; y += 0.23, r++)
      for (let u = -w / 2 + (r % 2 ? -0.17 : 0); u < w / 2 - 0.02; u += 0.36) {
        const a = Math.max(-w / 2, u) + 0.012, b = Math.min(w / 2, u + 0.36) - 0.012, sh = Math.min(0.21, H - y);
        if (b - a < 0.05) continue;
        for (const [p, q] of y < oh ? [[a, Math.min(b, -ow / 2)], [Math.max(a, ow / 2), b]] : [[a, b]]) if (q - p > 0.04) c.add(box(q - p, sh, 0.06, x + (p + q) / 2, y + sh / 2, fz + 0.01 + ((n * 7) % 3) * 0.008), shade(STONE, 0.84 + ((n++ * 5) % 7) * 0.035));
      }
    c.add(box(ow + 0.24, 0.16, 0.1, x, oh + 0.07, fz + 0.06), STONE), c.add(strip(new THREE.BoxGeometry(0.16, 0.24, 0.12).translate(x, oh + 0.09, fz + 0.07)), GOLD); // (the lintel and its keystone)
    const my = oh + 0.42;
    c.add(box(w + 0.24, 0.12, 0.34, x, my, fz + 0.1), WOOD), c.add(box(w + 0.3, 0.03, 0.4, x, my + 0.075, fz + 0.1), shade(WOOD, 1.2)), c.lamp(box(w + 0.1, 0.025, 0.02, x, my - 0.03, fz + 0.28), ACID);
    // (on the mantel: a cup and a helmet either end, a crystal each)
    c.add(cyl(0.06, 0.08, 0.04, x - w / 2 + 0.2, my + 0.09, fz + 0.1, 12), DARK), c.add(cyl(0.015, 0.015, 0.1, x - w / 2 + 0.2, my + 0.13, fz + 0.1, 8), GOLD), c.add(cyl(0.04, 0.09, 0.14, x - w / 2 + 0.2, my + 0.22, fz + 0.1, 14), GOLD);
    helmet(c, x + w / 2 - 0.22, my + 0.09, fz + 0.1, WHITE);
    for (const s of [-1, 1]) c.lamp(gem(0.05, x + s * (w / 2 - 0.5), my + 0.18, fz + 0.1, 1.7), CRYSTAL);
    // (over it: the skis crossed behind the star)
    const sy = my + 0.12 + (H - my - 0.12) / 2, sl = Math.min(1.5, (H - my) * 1.35);
    for (const s of [-1, 1]) c.add(strip(new THREE.BoxGeometry(0.09, sl, 0.025).rotateZ(s * 0.95).translate(x, sy, fz + 0.08 + (s > 0 ? 0.03 : 0))), s > 0 ? WHITE : "#9ee81f");
    const R = Math.min(0.26, (H - my - 0.15) * 0.36);
    c.add(strip(new THREE.CylinderGeometry(R, R, 0.04, 28).rotateX(Math.PI / 2).translate(x, sy, fz + 0.14)), DEEP), c.add(ring(R, 0.025, x, sy, fz + 0.16, false, 28), GOLD), c.lamp(upStar(5, R * 0.62, R * 0.27, x, sy, fz + 0.165), ACID);
    // (the logs and their bed, the fire-dogs)
    c.lamp(box(ow * 0.7, 0.04, 0.22, x, 0.08, fz - 0.16), EMBER);
    for (const [dx, dy, a] of [[-0.02, 0.15, 0.12], [0.04, 0.15, -0.14], [0, 0.27, 0.04]]) c.add(strip(new THREE.CylinderGeometry(0.06, 0.065, ow * 0.74, 9).rotateZ(Math.PI / 2).rotateY(a).translate(x + dx, dy, fz - 0.16 + (dy > 0.2 ? 0 : a * 0.6))), COCOA);
    for (const s of [-1, 1]) c.add(cyl(0.018, 0.018, 0.34, x + s * ow * 0.36, 0.05, fz - 0.02, 8), IRON), c.add(ball(0.035, x + s * ow * 0.36, 0.41, fz - 0.02, 8), GOLD);
    // the fire: tongues of flame, each with a paler heart, and sparks
    for (let i = 0; i < 5; i++) {
      const u = (i - 2) * ow * 0.14, h = 0.34 + (i === 2 ? 0.2 : i % 2 ? 0.1 : 0), r = 0.085;
      const tongue = [[strip(new THREE.ConeGeometry(r, h, 7).translate(0, h / 2, 0)), i % 2 ? EMBER : AMBER], [strip(new THREE.ConeGeometry(r * 0.5, h * 0.62, 6).translate(0, h * 0.31, r * 0.62)), i === 2 ? ACID : "#ffe9a8"]];
      c.part(tongue, (m, t) => {
        m.scale.set(1 + 0.12 * Math.sin(t * 5.1 + i), 0.82 + 0.2 * Math.sin(t * 6.3 + i * 1.9) + 0.1 * Math.sin(t * 11 + i), 1);
        m.rotation.z = 0.1 * Math.sin(t * 3.7 + i * 2.3);
      }, { glow: true }).position.set(x + u, 0.22, fz - 0.16 - (i % 2) * 0.05);
    }
    const sparks = [0, 1, 2, 3].map((i) => [strip(new THREE.OctahedronGeometry(0.012, 0).translate((i - 1.5) * 0.1, (i % 2) * 0.16, 0)), AMBER]);
    c.part(sparks, (m, t) => ((m.position.y = 0.4 + ((t * 0.35) % 1) * 0.38), (m.position.x = x + Math.sin(t * 2) * 0.03)), { glow: true }).position.set(x, 0.4, fz - 0.12);
    c.solid(x, mz + 0.05, w + 0.1, d + 0.2, H);
    // (the breast goes on up to the ceiling: part of the room, not of the piece you look at)
    c.room.add(box(w * 0.82 * c.room.s, c.room.Hr, 0.5, x, c.room.Hr / 2, c.room.back + 0.3), shade(STONE, 0.8));
  },
  // The demo stand: this season's skis turning on a gilt-edged plinth under a crystal, a board and a race pair on the
  // posts either side of them
  "gear-hut"(c) {
    const { x, z } = c.Z, w = Math.max(1.5, c.Z.w), H = Math.min(2.4, c.Z.h), ph = 0.5;
    plinth(c, 0.72, 0.6, ph, DEEP);
    c.lamp(at(upStar(5, 0.13, 0.058, 0, 0, 0), x, ph * 0.52, z + 0.31), ACID);
    const h = Math.min(1.62, H - ph - 0.3);
    c.part([...skiPair(h, ACID, WHITE), ...skiPair(h, ACID, WHITE).map(([g, k]) => [g.rotateY(Math.PI), k]), [cyl(0.2, 0.22, 0.04, 0, -0.03, 0, 20), GOLD]], (m, t) => (m.rotation.y = t * 0.5)).position.set(x, ph + 0.07, z);
    c.part([[gem(0.1, 0, 0, 0, 1.6), CRYSTAL]], (m, t) => ((m.rotation.y = -t * 0.8), (m.position.y = H + 0.02 + Math.sin(t * 1.2) * 0.03)), { glow: true }).position.set(x, H, z);
    for (const s of [-1, 1]) {
      const px = x + s * (w / 2 - 0.2);
      c.add(box(0.4, 0.06, 0.4, px, 0.03, z), DARK), c.add(box(0.07, H - 0.35, 0.07, px, (H - 0.35) / 2, z - 0.06), WOOD), c.add(box(0.34, 0.05, 0.1, px, H - 0.5, z - 0.04), GOLD);
      for (const [g, k] of s < 0 ? board(1.5, WHITE, ACID) : skiPair(1.6, WHITE, "#9ee81f")) c.add(at(g, px, 0.08, z + 0.03), k);
      c.solid(px, z, 0.4, 0.4, H - 0.35);
    }
    c.add(beam([x - w / 2 + 0.2, H - 0.36, z - 0.06], [x + w / 2 - 0.2, H - 0.36, z - 0.06], 0.06), WOOD);
  },
};

export const LODGE_DRESS = {
  lodge: {
    // one side a rack of skis and boards stood against the wall, the other shelves of boots under a row of helmets
    stock(c, x, sw, sh, i) {
      const z = c.back + 0.3, h = Math.min(sh, 2.2);
      if (i === 0) {
        c.add(box(sw, 0.1, 0.4, x, 0.05, z), shade(WOOD, 0.8)), c.add(box(sw, 0.09, 0.07, x, 1.25, z + 0.05), WOOD), c.add(box(sw + 0.04, h, 0.04, x, h / 2, c.back + 0.11), shade(WOOD, 0.75));
        const n = Math.max(2, Math.floor((sw - 0.1) / 0.3)), p = (sw - 0.1) / n;
        for (let k = 0; k < n; k++) for (const [g, col] of k % 3 === 2 ? board(1.5, SKIS[(k + 1) % 6], SKIS[(k + 3) % 6]) : skiPair(1.68 + (k % 2) * 0.1, SKIS[k % 6], SKIS[(k + 2) % 6])) c.add(at(g, x - sw / 2 + 0.05 + (k + 0.5) * p, 0.1, z + 0.02), col);
      } else {
        const rows = 4, q = (h - 0.35) / rows, n = Math.max(2, Math.floor((sw - 0.1) / 0.3)), p = (sw - 0.1) / n;
        c.add(box(sw, h, 0.04, x, h / 2, c.back + 0.11), shade(WOOD, 0.75));
        for (const s of [-1, 1]) c.add(box(0.05, h, 0.4, x + s * (sw / 2 - 0.025), h / 2, z), WOOD);
        for (let j = 0; j <= rows; j++) c.add(box(sw, 0.035, 0.4, x, 0.12 + j * q, z), WOOD);
        for (let j = 0; j < rows; j++) for (let k = 0; k < n; k++) {
          const bx = x - sw / 2 + 0.05 + (k + 0.5) * p, by = 0.14 + j * q, col = SKIS[(j * 2 + k) % 6];
          if (j === rows - 1) helmet(c, bx, by, z + 0.03, col, 0, 0.9);
          else for (const s of [-1, 1]) boot(c, bx + s * 0.065, by, z, col);
        }
      }
      c.add(box(sw + 0.1, 0.07, 0.46, x, h + 0.035, z), GOLD), c.lamp(upStar(6, 0.13, 0.04, x, h + 0.22, z + 0.1), WHITE);
      c.solid(x, z, sw, 0.45, h + 0.05);
    },
    // boards down the front under a gilt rail, a lime star in the middle; mugs of cocoa and a bell on the top
    counter(c, k) {
      const [fx, fz] = k.face, len = fx ? k.dz : k.wx, ry = fx ? (fx * Math.PI) / 2 : 0, X = k.x + (fx * k.wx) / 2, Z = k.z + (fz * k.dz) / 2, on = (g) => at(g, X, 0, Z, ry);
      const n = Math.max(3, Math.round(len / 0.16)), p = len / n;
      for (let i = 0; i < n; i++) c.add(on(box(p - 0.012, 0.82, 0.02, -len / 2 + (i + 0.5) * p, 0.46, 0.012)), shade(PINE, 0.92 + (i % 3) * 0.07));
      c.add(on(box(len, 0.035, 0.03, 0, 0.9, 0.02)), GOLD), c.add(on(ring(0.16, 0.02, 0, 0.5, 0.03, false, 20)), GOLD), c.lamp(on(upStar(5, 0.11, 0.05, 0, 0.5, 0.035)), ACID);
      const top = (u, v) => (fx ? [k.x + fx * (k.wx / 2 - v), k.z - fx * u] : [k.x + u, k.z + k.dz / 2 - v]);
      const [tx, tz] = top(-len / 2 + 0.36, 0.45);
      c.add(box(fx ? 0.3 : 0.5, 0.02, fx ? 0.5 : 0.3, tx, 1.12, tz), DARK);
      for (let i = 0; i < 3; i++) { const [mx, mz] = top(-len / 2 + 0.2 + i * 0.16, 0.45 + (i % 2) * 0.06); mug(c, mx, 1.13, mz, [WHITE, ACID, WHITE][i]); }
      const [bx, bz] = top(len / 2 - 0.22, 0.28);
      c.add(cyl(0.07, 0.07, 0.015, bx, 1.11, bz, 14), INK), c.add(strip(new THREE.SphereGeometry(0.06, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(bx, 1.125, bz)), GOLD), c.add(ball(0.012, bx, 1.19, bz, 6), GOLD);
    },
    // a hooped tub of ski poles
    door(c, x, z) {
      c.add(cyl(0.2, 0.25, 0.55, x, 0, z, 14), WOOD);
      for (const y of [0.1, 0.42]) c.add(ring(0.2 + y * 0.1, 0.016, x, y, z, true, 18), GOLD);
      c.add(cyl(0.22, 0.22, 0.01, x, 0.54, z, 14), DARK);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05, bx = x + Math.cos(a) * 0.08, bz = z + Math.sin(a) * 0.08, tx = x + Math.cos(a) * 0.2, tz = z + Math.sin(a) * 0.2;
        c.add(beam([bx, 0.3, bz], [tx, 1.18, tz], 0.016), i % 2 ? WHITE : ACID), c.add(beam([tx, 1.14, tz], [x + Math.cos(a) * 0.225, 1.32, z + Math.sin(a) * 0.225], 0.032), INK);
      }
      c.solid(x, z, 0.52, 0.52, 1.3);
    },
  },
};

/** Down both sides: a settle against the wall with a cushion and boots under it, coats and scarves on their pegs over it
 *  and helmets on the shelf above; and where a side is wide enough, a round table with mugs and two stools by it. */
export function lodgeFurniture({ W, z0, z1 }, { add, lamp, solid, along }) {
  const c = { add, lamp, solid }, wall = (sx) => sx * (W / 2 - 0.05);
  along(2.5, 0.62, (x, z, w, sx) => {
    const len = 2.05, face = sx > 0 ? -Math.PI / 2 : Math.PI / 2, wx = wall(sx);
    add(box(0.5, 0.06, len, x, 0.43, z), WOOD), add(box(0.44, 0.07, len - 0.1, x, 0.49, z), sx > 0 ? ACID : WHITE), add(box(0.05, 0.5, len, x + sx * 0.25, 0.75, z), shade(WOOD, 1.1));
    for (const s of [-1, 1]) add(box(0.5, 0.64, 0.06, x, 0.32, z + s * (len / 2 - 0.03)), shade(WOOD, 0.85));
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) boot(c, x - sx * 0.02, 0.012, z - 0.6 + i * 0.6 + s * 0.07, SKIS[(i * 2 + (sx > 0 ? 1 : 0)) % 6], face);
    solid(x, z, 0.56, len, 1.0);
    // (the peg rail and what hangs from it, the shelf of helmets: clear over your head on the settle)
    add(box(0.04, 0.12, len, wx - sx * 0.1, 1.98, z), WOOD), add(box(0.26, 0.04, len, wx - sx * 0.2, 2.1, z), WOOD);
    for (let i = 0; i < 4; i++) {
      const pz = z - 0.75 + i * 0.5, col = COATS[(i + (sx > 0 ? 3 : 0)) % 6];
      add(ball(0.024, wx - sx * 0.16, 1.98, pz, 8), GOLD);
      if (i % 2 === 0) {
        add(box(0.13, 0.56, 0.36, wx - sx * 0.17, 1.64, pz), col), add(box(0.135, 0.05, 0.365, wx - sx * 0.17, 1.6, pz), shade(col, 0.7)), add(box(0.14, 0.56, 0.025, wx - sx * 0.17, 1.64, pz), INK);
        for (const s of [-1, 1]) add(strip(new THREE.BoxGeometry(0.1, 0.46, 0.1).rotateX(s * -0.14).translate(wx - sx * 0.17, 1.66, pz + s * 0.22)), shade(col, 0.9));
      } else for (const s of [0, 1]) add(box(0.03, 0.5 + s * 0.1, 0.09, wx - sx * (0.15 + s * 0.03), 1.7 - s * 0.05, pz + s * 0.05), s ? shade(GREEN, 1.4) : WHITE);
      if (i % 2) helmet(c, wx - sx * 0.2, 2.12, pz, SKIS[(i + 1) % 6], face, 0.95);
    }
    if (w < 2.9) return;
    const tx = x - sx * 1.35, tz = z;
    add(cyl(0.24, 0.2, 0.04, tx, 0.01, tz, 16), DARK), add(cyl(0.05, 0.05, 0.62, tx, 0.04, tz, 10), DARK), add(cyl(0.42, 0.42, 0.05, tx, 0.66, tz, 24), WOOD), add(ring(0.42, 0.018, tx, 0.69, tz, true, 28), GOLD);
    lamp(star(6, 0.16, 0.045, tx, 0.714, tz), WHITE);
    mug(c, tx - 0.22, 0.711, tz + 0.14), mug(c, tx + 0.2, 0.711, tz - 0.16, ACID);
    solid(tx, tz, 0.84, 0.84, 0.75);
    for (const s of [-1, 1]) {
      add(cyl(0.18, 0.18, 0.06, tx, 0.42, tz + s * 0.72, 16), s > 0 ? ACID : WHITE), add(cyl(0.17, 0.05, 0.41, tx, 0.01, tz + s * 0.72, 10), WOOD);
      solid(tx, tz + s * 0.72, 0.36, 0.36, 0.48);
    }
  });
}
