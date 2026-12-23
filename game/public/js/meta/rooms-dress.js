// rooms-dress.js: what each family keeps in its rooms instead of the same shelves, counter and pot plants everywhere
// (interiors v2, the owner 2026-12-08: "intricate design that relate to the functions of each building"). For each of
// the nine families:
//   stock(c, x, sw, sh, i)  against the back wall either side of the centrepiece: x its middle, sw wide, sh tall at most,
//                           i 0 the left one, 1 the right (the vault's deposit boxes, the hall's scroll pigeonholes, the
//                           forge's tool board, ingots and quench trough, the season room's planters, ...)
//   counter(c, k)           dressing a counter wing k = { x, z, wx, dz, face: [fx, fz] }: its front and its top
//   door(c, x, z)           by the door, either side (a safe, a banner, a globe, a barrel, a crate of ore, ...)
// c = { add, lamp, solid, fam, back, Hr }. All of it merged into the room's one lit mesh (no draw calls), every piece
// that stands on the floor solid.
import * as THREE from "three";
import { ACID, COIN, CRYSTAL, DARK, GOLD, IRON, STONE, WHITE, WOOD, at, ball, beam, box, cyl, gem, ring, shade, strip, upStar } from "./rooms-kit.js";

const PINK = "#ff6fb5", INK = "#141a12", PAPER = "#f3ead2", LEAF = "#7ac943", DEEP = "#1f4a2a", STEEL = "#9aa3ad", NIGHT = "#1b2340", SKY = "#9fe0ff", TERRA = "#c9744a", BLUSH = "#f6dbe7";

/** A counter wing's front: its length and where it is; `on` puts geometry made in the front's own frame (x along it,
 *  y up, z out from it) onto it. */
const faceOf = (k) => {
  const [fx, fz] = k.face, f = { len: fx ? k.dz : k.wx, ry: fx ? (fx * Math.PI) / 2 : 0, x: k.x + (fx * k.wx) / 2, z: k.z + (fz * k.dz) / 2 };
  f.on = (geo) => at(geo, f.x, 0, f.z, f.ry);
  // a spot on the counter's top, u along the front from its middle, v back from the front edge
  f.top = (u, v) => (fx ? [k.x + fx * (k.wx / 2 - v), k.z - fx * u] : [k.x + u, k.z + k.dz / 2 - v]);
  return f;
};
const TOP = 1.11;
/** Little scroll, lying along z. */
const scroll = (x, y, z, l = 0.34) => strip(new THREE.CylinderGeometry(0.045, 0.045, l, 8).rotateX(Math.PI / 2).translate(x, y, z));
/** A round shield facing +z: its face, gilt rim and lime star. */
const shield = (c, x, y, z, r = 0.2, ry = 0) => {
  c.add(at(strip(new THREE.CylinderGeometry(r, r, 0.04, 18).rotateX(Math.PI / 2)), x, y, z, ry), DEEP);
  c.add(at(ring(r, 0.018, 0, 0, 0.022, false, 18), x, y, z, ry), GOLD);
  c.lamp(at(upStar(5, r * 0.5, r * 0.22, 0, 0, 0.03), x, y, z, ry), ACID);
};

export const DRESS = {
  vault: {
    // a wall of deposit boxes, each with its gilt knob, a gilt cornice and a crystal over them
    stock(c, x, sw, sh) {
      const z = c.back + 0.32, h = Math.min(sh, 2.3), n = Math.max(2, Math.floor((sw - 0.1) / 0.3)), p = (sw - 0.1) / n, rows = Math.max(3, Math.floor((h - 0.3) / 0.27)), q = (h - 0.3) / rows;
      c.add(box(sw, h, 0.42, x, h / 2, z), "#6f7682");
      for (let i = 0; i < n; i++)
        for (let j = 0; j < rows; j++) {
          const bx = x - sw / 2 + 0.05 + (i + 0.5) * p, by = 0.15 + (j + 0.5) * q;
          c.add(box(p - 0.04, q - 0.04, 0.03, bx, by, z + 0.22), (i + j) % 2 ? "#a8aeb8" : "#9aa1ab");
          c.add(ball(0.02, bx + p * 0.3, by, z + 0.245, 6), GOLD);
        }
      c.add(box(sw + 0.08, 0.08, 0.48, x, h + 0.04, z), GOLD), c.lamp(gem(0.07, x, h + 0.2, z, 1.6), CRYSTAL);
      c.solid(x, z, sw, 0.45, h + 0.1);
    },
    // iron bands riveted across the front, a gilt coin slot in the middle
    counter(c, k) {
      const f = faceOf(k);
      for (const y of [0.22, 0.55, 0.85]) {
        c.add(f.on(box(f.len, 0.06, 0.02, 0, y, 0.01)), IRON);
        for (let u = -f.len / 2 + 0.12; u < f.len / 2 - 0.05; u += 0.24) c.add(f.on(ball(0.018, u, y, 0.025, 6)), GOLD);
      }
      c.add(f.on(box(0.3, 0.16, 0.02, 0, 0.7, 0.02)), GOLD), c.add(f.on(box(0.16, 0.025, 0.01, 0, 0.72, 0.033)), INK);
    },
    // a little safe on a stone base, its gilt dial and handle
    door(c, x, z) {
      c.add(box(0.62, 0.12, 0.62, x, 0.06, z), STONE), c.add(box(0.55, 0.6, 0.55, x, 0.42, z), IRON), c.add(box(0.57, 0.04, 0.57, x, 0.74, z), GOLD);
      c.add(strip(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 16).rotateX(Math.PI / 2).translate(x, 0.45, z + 0.29)), GOLD);
      c.add(box(0.03, 0.14, 0.03, x + 0.18, 0.45, z + 0.29), GOLD), c.lamp(gem(0.05, x, 0.86, z, 1.6), CRYSTAL);
      c.solid(x, z, 0.62, 0.62, 0.8);
    },
  },
  hall: {
    // pigeonholes of rolled scrolls, a gilt cornice, a lime star over them
    stock(c, x, sw, sh) {
      const z = c.back + 0.32, h = Math.min(sh, 2.2), n = Math.max(2, Math.floor(sw / 0.34)), p = sw / n, rows = Math.max(3, Math.floor((h - 0.2) / 0.32)), q = (h - 0.2) / rows;
      c.add(box(sw, h, 0.04, x, h / 2, c.back + 0.12), shade(WOOD, 0.75));
      for (let i = 0; i <= n; i++) c.add(box(0.035, h, 0.4, x - sw / 2 + i * p, h / 2, z), WOOD);
      for (let j = 0; j <= rows; j++) c.add(box(sw, 0.035, 0.4, x, 0.1 + j * q, z), WOOD);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < rows; j++) {
          const sx = x - sw / 2 + (i + 0.5) * p, sy = 0.1 + j * q + 0.065;
          for (let m = 0; m < 1 + ((i + j) % 2); m++) {
            c.add(scroll(sx - 0.05 + m * 0.095, sy + m * 0.01, z + 0.02), PAPER);
            c.add(ring(0.047, 0.012, sx - 0.05 + m * 0.095, sy + m * 0.01, z + 0.12, false, 8), (i + j + m) % 3 ? "#8a2a2a" : c.fam);
          }
        }
      c.add(box(sw + 0.1, 0.1, 0.46, x, h + 0.05, z), GOLD), c.lamp(upStar(5, 0.13, 0.055, x, h + 0.26, z + 0.12), ACID);
      c.solid(x, z, sw, 0.45, h + 0.1);
    },
    // raised panels down the front, a gilt crest in the middle; an ink pot and a quill on the top
    counter(c, k) {
      const f = faceOf(k), n = Math.max(1, Math.floor(f.len / 0.6)), p = f.len / n;
      for (let i = 0; i < n; i++) c.add(f.on(box(p - 0.12, 0.6, 0.02, -f.len / 2 + (i + 0.5) * p, 0.42, 0.012)), shade(WOOD, 1.2));
      c.add(f.on(ring(0.15, 0.02, 0, 0.42, 0.03, false, 20)), GOLD), c.lamp(f.on(upStar(5, 0.1, 0.045, 0, 0.42, 0.035)), ACID);
      const [ix, iz] = f.top(f.len / 2 - 0.25, 0.3);
      c.add(cyl(0.05, 0.04, 0.08, ix, TOP, iz, 10), INK), c.add(beam([ix, TOP + 0.05, iz], [ix + 0.08, TOP + 0.32, iz - 0.04], 0.012), WHITE);
    },
    // a banner on its stand, the family's colour under a gilt star
    door(c, x, z) {
      c.add(cyl(0.2, 0.22, 0.06, x, 0, z, 12), STONE), c.add(cyl(0.025, 0.025, 2.0, x, 0.06, z, 8), GOLD), c.add(box(0.6, 0.03, 0.03, x, 1.95, z), GOLD);
      c.add(box(0.52, 1.0, 0.02, x, 1.42, z), c.fam), c.add(box(0.52, 0.06, 0.025, x, 0.95, z), GOLD), c.lamp(upStar(5, 0.1, 0.045, x, 2.18, z), ACID);
      c.solid(x, z, 0.5, 0.5, 2.0);
    },
  },
  observatory: {
    // a chest of chart drawers, a brass telescope on its tripod on it, a star chart over it
    stock(c, x, sw, sh) {
      const z = c.back + 0.32, ch = 0.95;
      c.add(box(sw, ch, 0.42, x, ch / 2, z), NIGHT);
      for (let j = 0; j < 4; j++) c.add(box(sw - 0.08, 0.18, 0.02, x, 0.15 + j * 0.21, z + 0.215), shade(NIGHT, 1.4)), c.add(box(Math.min(0.3, sw * 0.25), 0.03, 0.03, x, 0.17 + j * 0.21, z + 0.235), GOLD);
      c.add(box(sw + 0.06, 0.04, 0.46, x, ch + 0.02, z), GOLD);
      const tx = x + sw * 0.18, ty = ch + 0.04;
      for (let i = 0; i < 3; i++) c.add(beam([tx + Math.cos(i * 2.09) * 0.16, ty, z + Math.sin(i * 2.09) * 0.12], [tx, ty + 0.5, z], 0.016), WOOD);
      c.add(strip(new THREE.CylinderGeometry(0.04, 0.06, 0.7, 12).rotateZ(0.7).translate(tx - 0.12, ty + 0.68, z)), GOLD);
      const cw2 = Math.min(sw - 0.2, 1.4), cy = Math.min(sh - 0.4, ch + 1.35);
      if (cw2 > 0.5 && cy > ch + 0.9) {
        c.add(box(cw2, 0.72, 0.03, x, cy, c.back + 0.11), NIGHT);
        for (const s of [-1, 1]) c.add(box(cw2 + 0.06, 0.04, 0.04, x, cy + s * 0.37, c.back + 0.12), GOLD), c.add(box(0.04, 0.78, 0.04, x + s * (cw2 / 2 + 0.01), cy, c.back + 0.12), GOLD);
        const pts = [[-0.35, -0.15], [-0.15, 0.12], [0.05, 0.02], [0.22, 0.2], [0.38, -0.08]].map(([u, v]) => [x + u * cw2, cy + v * 1.4, c.back + 0.135]);
        for (let i = 0; i < pts.length; i++) {
          c.lamp(gem(0.025, ...pts[i], 1.2), i % 2 ? ACID : CRYSTAL);
          if (i) c.add(beam(pts[i - 1], pts[i], 0.006), GOLD);
        }
      }
      c.solid(x, z, sw, 0.45, ch + 0.05);
    },
    // a night-blue front with its constellations in crystal; an astrolabe on the top
    counter(c, k) {
      const f = faceOf(k);
      c.add(f.on(box(f.len - 0.12, 0.7, 0.02, 0, 0.45, 0.012)), NIGHT);
      for (let i = 0; i < Math.floor(f.len / 0.22); i++) c.lamp(f.on(gem(0.018, -f.len / 2 + 0.15 + i * 0.22, 0.25 + ((i * 7) % 5) * 0.11, 0.025, 1.2)), i % 3 ? CRYSTAL : ACID);
      const [ax, az] = f.top(-f.len / 2 + 0.35, 0.35);
      c.add(cyl(0.08, 0.06, 0.08, ax, TOP, az, 10), GOLD), c.add(ring(0.16, 0.012, ax, TOP + 0.26, az, false, 24), GOLD), c.add(at(ring(0.12, 0.01, 0, 0, 0, false, 20), ax, TOP + 0.26, az, Math.PI / 2), GOLD);
      c.add(beam([ax, TOP + 0.08, az], [ax, TOP + 0.42, az], 0.012), GOLD), c.lamp(gem(0.03, ax, TOP + 0.26, az, 1.4), CRYSTAL);
    },
    // a globe on its stand, a gilt meridian round it
    door(c, x, z) {
      for (let i = 0; i < 3; i++) c.add(beam([x + Math.cos(i * 2.09) * 0.22, 0, z + Math.sin(i * 2.09) * 0.22], [x, 0.7, z], 0.02), WOOD);
      c.add(ball(0.26, x, 0.98, z, 18), "#2f6fb0"), c.add(ring(0.29, 0.015, x, 0.98, z, false, 24), GOLD), c.add(strip(new THREE.TorusGeometry(0.27, 0.01, 4, 20).rotateX(Math.PI / 2).translate(x, 0.98, z)), GOLD);
      for (let i = 0; i < 5; i++) c.add(ball(0.06, x + Math.cos(i * 1.3) * 0.21, 0.98 + Math.sin(i * 2.1) * 0.15, z + Math.sin(i * 1.3) * 0.21, 6), LEAF);
      c.solid(x, z, 0.55, 0.55, 1.3);
    },
  },
  market: {
    // shelves of goods: sacks at the foot, crates in the middle, baskets of fruit on top
    stock(c, x, sw, sh) {
      const z = c.back + 0.32, h = Math.min(sh, 1.9), n = Math.max(2, Math.floor((sw - 0.15) / 0.38)), p = (sw - 0.15) / n;
      for (const s of [-1, 1]) c.add(box(0.06, h, 0.42, x + s * (sw / 2 - 0.03), h / 2, z), WOOD);
      for (const y of [0.05, h * 0.5, h - 0.03]) c.add(box(sw, 0.05, 0.42, x, y, z), shade(WOOD, 1.1));
      for (let i = 0; i < n; i++) {
        const ix = x - sw / 2 + 0.075 + (i + 0.5) * p;
        c.add(strip(new THREE.SphereGeometry(0.16, 10, 8).scale(1, 1.2, 0.9).translate(ix, 0.26, z)), "#d8c79a"), c.add(ring(0.06, 0.015, ix, 0.44, z, true, 8), "#8a6a48");
        c.add(box(p - 0.06, 0.26, 0.34, ix, h * 0.5 + 0.155, z), "#c9a06a"), c.add(box(p - 0.05, 0.05, 0.345, ix, h * 0.5 + 0.2, z), i % 2 ? c.fam : "#e05a3a");
        c.add(cyl(0.14, 0.17, 0.12, ix, h, z, 12), "#b08a5a");
        for (let m = 0; m < 3; m++) c.add(ball(0.055, ix - 0.06 + m * 0.06, h + 0.15, z + ((m % 2) - 0.5) * 0.06, 8), ["#e05a3a", "#f2c14e", LEAF][(i + m) % 3]);
      }
      c.solid(x, z, sw, 0.45, h + 0.2);
    },
    // a striped valance under its top; a brass balance and a basket of fruit on it
    counter(c, k) {
      const f = faceOf(k), n = Math.max(4, Math.round(f.len / 0.3)), p = f.len / n;
      for (let i = 0; i < n; i++) c.add(f.on(box(p, 0.22, 0.02, -f.len / 2 + (i + 0.5) * p, 0.95, 0.02)), i % 2 ? WHITE : c.fam);
      const [bx, bz] = f.top(f.len / 2 - 0.35, 0.4);
      c.add(cyl(0.08, 0.06, 0.05, bx, TOP, bz, 10), GOLD), c.add(cyl(0.015, 0.015, 0.35, bx, TOP + 0.05, bz, 6), GOLD), c.add(beam([bx - 0.22, TOP + 0.38, bz], [bx + 0.22, TOP + 0.4, bz], 0.012), GOLD);
      for (const s of [-1, 1]) c.add(cyl(0.09, 0.07, 0.025, bx + s * 0.22, TOP + 0.2 + s * 0.01, bz, 12), GOLD), c.add(beam([bx + s * 0.22, TOP + 0.23, bz], [bx + s * 0.22, TOP + 0.39, bz], 0.005), GOLD);
      const [fx, fz] = f.top(-f.len / 2 + 0.35, 0.4);
      c.add(cyl(0.12, 0.15, 0.1, fx, TOP, fz, 12), "#b08a5a");
      for (let m = 0; m < 4; m++) c.add(ball(0.05, fx - 0.06 + (m % 2) * 0.1, TOP + 0.13 + Math.floor(m / 2) * 0.05, fz + ((m % 3) - 1) * 0.04, 8), ["#e05a3a", "#f2c14e", LEAF, PINK][m]);
    },
    // a barrel with apples heaped on it
    door(c, x, z) {
      c.add(cyl(0.26, 0.3, 0.42, x, 0, z, 14), WOOD), c.add(cyl(0.3, 0.26, 0.42, x, 0.42, z, 14), WOOD);
      for (const y of [0.12, 0.42, 0.72]) c.add(ring(0.3 - Math.abs(y - 0.42) * 0.12, 0.015, x, y, z, true, 14), IRON);
      for (let m = 0; m < 7; m++) c.add(ball(0.07, x + Math.cos(m) * (m ? 0.14 : 0), 0.9 + (m ? 0 : 0.07), z + Math.sin(m) * (m ? 0.14 : 0), 8), m % 3 ? "#e05a3a" : LEAF);
      c.solid(x, z, 0.62, 0.62, 0.9);
    },
  },
  workshop: {
    // a pegboard of tools on the wall over ingots stacked on their stand (left) or the quench trough (right)
    stock(c, x, sw, sh, i) {
      const z = c.back + 0.32, ph = Math.min(1.2, sh - 1.1), py = 1.05 + ph / 2, nt = Math.max(2, Math.floor((sw - 0.2) / 0.3));
      if (ph > 0.5) {
        c.add(box(sw - 0.1, ph, 0.03, x, py, c.back + 0.12), "#b89a6a");
        for (let t = 0; t < nt; t++) {
          const tx = x - (sw - 0.2) / 2 + ((t + 0.5) * (sw - 0.2)) / nt, ty = py, tz = c.back + 0.16;
          if (t % 3 === 0) c.add(box(0.04, 0.42, 0.03, tx, ty - 0.06, tz), WOOD), c.add(box(0.17, 0.08, 0.05, tx, ty + 0.17, tz), STEEL);
          else if (t % 3 === 1) c.add(beam([tx, ty - 0.25, tz], [tx, ty + 0.12, tz], 0.03), STEEL), c.add(ring(0.055, 0.018, tx, ty + 0.17, tz, false, 10), STEEL);
          else c.add(beam([tx - 0.08, ty - 0.25, tz], [tx + 0.05, ty + 0.2, tz], 0.02), IRON), c.add(beam([tx + 0.08, ty - 0.25, tz], [tx - 0.05, ty + 0.2, tz], 0.02), IRON);
        }
      }
      const bw = Math.min(1.4, sw * 0.85);
      if (i === 0) {
        c.add(box(bw, 0.55, 0.4, x, 0.275, z), shade(WOOD, 0.8)), c.add(box(bw + 0.04, 0.04, 0.44, x, 0.57, z), IRON);
        const nb = Math.max(2, Math.floor((bw - 0.1) / 0.2));
        for (let l = 0; l < 3; l++)
          for (let b = 0; b < nb - l; b++) c.add(box(0.17, 0.07, 0.32, x - ((nb - l - 1) * 0.2) / 2 + b * 0.2, 0.63 + l * 0.075, z), l === 2 ? STEEL : COIN);
        c.solid(x, z, bw, 0.44, 0.85);
      } else {
        c.add(box(bw, 0.6, 0.42, x, 0.3, z), IRON), c.add(box(bw + 0.05, 0.05, 0.46, x, 0.62, z), shade(IRON, 0.8));
        c.lamp(box(bw - 0.08, 0.01, 0.34, x, 0.6, z), "#3fb7d9");
        c.add(beam([x - bw / 2 + 0.1, 0.66, z - 0.1], [x + 0.2, 0.68, z + 0.12], 0.02), DARK), c.add(beam([x - bw / 2 + 0.1, 0.66, z - 0.06], [x + 0.2, 0.7, z + 0.08], 0.02), DARK);
        c.solid(x, z, bw, 0.46, 0.7);
      }
    },
    // tool drawers down the front; a vice and a hammer on the bench top
    counter(c, k) {
      const f = faceOf(k), n = Math.max(2, Math.floor(f.len / 0.5)), p = f.len / n;
      for (let i = 0; i < n; i++)
        for (const y of [0.35, 0.72]) {
          const u = -f.len / 2 + (i + 0.5) * p;
          c.add(f.on(box(p - 0.08, 0.3, 0.02, u, y, 0.012)), shade(WOOD, 1.15)), c.add(f.on(box(0.16, 0.03, 0.03, u, y + 0.05, 0.03)), STEEL);
        }
      const [vx, vz] = f.top(f.len / 2 - 0.3, 0.25);
      c.add(box(0.22, 0.14, 0.12, vx, TOP + 0.07, vz), IRON), c.add(box(0.22, 0.14, 0.05, vx, TOP + 0.07, vz + 0.12), IRON), c.add(beam([vx - 0.18, TOP + 0.08, vz + 0.2], [vx + 0.18, TOP + 0.08, vz + 0.2], 0.012), STEEL);
      const [hx, hz] = f.top(-f.len / 2 + 0.4, 0.3);
      c.add(box(0.34, 0.035, 0.035, hx, TOP + 0.02, hz), WOOD), c.add(box(0.06, 0.06, 0.15, hx + 0.17, TOP + 0.03, hz), STEEL);
    },
    // a crate of ore, crystals in it
    door(c, x, z) {
      c.add(box(0.6, 0.45, 0.6, x, 0.225, z), WOOD);
      for (const s of [-1, 1]) c.add(box(0.62, 0.05, 0.62, x, 0.225 + s * 0.15, z), shade(WOOD, 0.75));
      for (let m = 0; m < 6; m++) c.add(ball(0.09, x + ((m % 3) - 1) * 0.17, 0.47, z + (Math.floor(m / 3) - 0.5) * 0.2, 6), "#6f6a63");
      for (let m = 0; m < 3; m++) c.lamp(gem(0.06, x - 0.12 + m * 0.12, 0.6, z + (m - 1) * 0.08, 1.8), [CRYSTAL, ACID, CRYSTAL][m]);
      c.solid(x, z, 0.62, 0.62, 0.65);
    },
  },
  arcade: {
    // cabinets against the wall, their screens and marquees lit, their buttons too
    stock(c, x, sw) {
      const n = Math.max(1, Math.floor(sw / 0.75)), p = sw / n, z = c.back + 0.35;
      for (let i = 0; i < n; i++) {
        const cx = x - sw / 2 + (i + 0.5) * p, w = Math.min(0.68, p - 0.06);
        c.add(box(w, 1.7, 0.5, cx, 0.85, z - 0.03), "#2a2440");
        c.lamp(strip(new THREE.BoxGeometry(w - 0.16, 0.34, 0.01).rotateX(-0.25).translate(cx, 1.3, z + 0.235)), [ACID, SKY, PINK][i % 3]);
        c.add(strip(new THREE.BoxGeometry(w, 0.06, 0.24).rotateX(0.3).translate(cx, 0.98, z + 0.3)), "#1b1730");
        for (let b = 0; b < 3; b++) c.lamp(ball(0.03, cx - 0.12 + b * 0.12, 1.04, z + 0.33, 8), [PINK, ACID, SKY][b]);
        c.lamp(box(w, 0.16, 0.05, cx, 1.62, z + 0.23), c.fam);
      }
      c.solid(x, z + 0.07, sw, 0.7, 1.75);
    },
    // neon edges top and foot, coin slots lit along the front; a bowl of tokens on top
    counter(c, k) {
      const f = faceOf(k);
      c.lamp(f.on(box(f.len, 0.035, 0.03, 0, 1.0, 0.02)), c.fam), c.lamp(f.on(box(f.len, 0.035, 0.03, 0, 0.1, 0.02)), SKY);
      for (let u = -f.len / 2 + 0.3; u < f.len / 2 - 0.2; u += 0.45) c.add(f.on(box(0.14, 0.2, 0.03, u, 0.55, 0.02)), "#1b1730"), c.lamp(f.on(box(0.06, 0.02, 0.01, u, 0.6, 0.037)), ACID);
      const [tx, tz] = f.top(f.len / 2 - 0.3, 0.35);
      c.add(cyl(0.1, 0.16, 0.08, tx, TOP, tz, 14), "#2a2440");
      for (let m = 0; m < 7; m++) c.add(strip(new THREE.CylinderGeometry(0.035, 0.035, 0.01, 10).rotateZ(m * 0.4).translate(tx + Math.cos(m) * 0.07, TOP + 0.08 + (m % 2) * 0.01, tz + Math.sin(m) * 0.07)), COIN);
    },
    // a neon totem: a dark column with lit rings and a gem on top
    door(c, x, z) {
      c.add(cyl(0.2, 0.16, 1.6, x, 0, z, 10), "#2a2440");
      for (let i = 0; i < 4; i++) c.lamp(ring(0.18 - i * 0.008, 0.02, x, 0.35 + i * 0.35, z, true, 16), i % 2 ? SKY : c.fam);
      c.lamp(gem(0.1, x, 1.75, z, 1.6), PINK);
      c.solid(x, z, 0.45, 0.45, 1.8);
    },
  },
  greenhouse: {
    // a two-tier stand of planters, one for each season: blossom, summer leaf, autumn, winter frost
    stock(c, x, sw) {
      const z = c.back + 0.32, seasons = [[PINK, WHITE], [LEAF, "#f2c14e"], ["#e08a3a", "#c0392b"], [WHITE, CRYSTAL]];
      c.add(box(sw, 0.45, 0.42, x, 0.225, z), shade(WOOD, 0.85)), c.add(box(sw, 0.45, 0.22, x, 0.675, z - 0.1), shade(WOOD, 0.75));
      const n = Math.max(2, Math.floor(sw / 0.42)), p = sw / n;
      for (const [y, pz, off] of [[0.45, z + 0.1, 0], [0.9, z - 0.1, 2]])
        for (let i = 0; i < n; i++) {
          const px = x - sw / 2 + (i + 0.5) * p, [a, b] = seasons[(i + off) % 4];
          c.add(box(Math.min(0.34, p - 0.06), 0.18, 0.18, px, y + 0.09, pz), TERRA);
          for (let m = 0; m < 3; m++) {
            const lx = px - 0.08 + m * 0.08, ly = y + 0.25 + (m % 2) * 0.08;
            c.add(cyl(0.008, 0.008, ly - y - 0.15, lx, y + 0.17, pz, 4), "#5aa040");
            if ((i + off) % 4 === 3) c.add(strip(new THREE.ConeGeometry(0.05, 0.14, 6).translate(lx, ly + 0.03, pz)), WHITE), c.lamp(gem(0.02, lx, ly + 0.12, pz, 1.4), CRYSTAL);
            else c.add(ball(0.055, lx, ly, pz, 8), m % 2 ? b : a);
          }
        }
      c.solid(x, z, sw, 0.45, 0.95);
    },
    // a trellis of leaves over the front; seedlings in pots on top
    counter(c, k) {
      const f = faceOf(k), n = Math.max(2, Math.round(f.len / 0.35));
      for (let i = 0; i < n; i++) {
        const u0 = -f.len / 2 + (i * f.len) / n, u1 = u0 + f.len / n;
        c.add(f.on(beam([u0, 0.2, 0.02], [u1, 0.85, 0.02], 0.012)), "#8a6a48"), c.add(f.on(beam([u1, 0.2, 0.02], [u0, 0.85, 0.02], 0.012)), "#8a6a48");
        c.add(f.on(ball(0.04, (u0 + u1) / 2, 0.525, 0.03, 6)), i % 3 ? LEAF : PINK);
      }
      for (const u of [-0.35, 0, 0.35]) {
        if (Math.abs(u) > f.len / 2 - 0.2) continue;
        const [px, pz] = f.top(u, 0.25);
        c.add(cyl(0.06, 0.08, 0.1, px, TOP, pz, 10), TERRA), c.add(ball(0.05, px, TOP + 0.16, pz, 8), LEAF), c.add(ball(0.035, px + 0.04, TOP + 0.22, pz, 6), LEAF);
      }
    },
    // a potted bush in flower
    door(c, x, z) {
      c.add(cyl(0.32, 0.26, 0.55, x, 0, z, 12), TERRA), c.add(ring(0.33, 0.025, x, 0.55, z, true, 14), GOLD);
      c.add(strip(new THREE.IcosahedronGeometry(0.5, 0).scale(1, 1.25, 1).translate(x, 1.12, z)), "#4f8a3c");
      for (let m = 0; m < 6; m++) c.add(ball(0.07, x + Math.cos(m * 1.05) * 0.38, 1.0 + (m % 3) * 0.18, z + Math.sin(m * 1.05) * 0.38, 6), m % 2 ? PINK : WHITE);
      c.solid(x, z, 0.7, 0.7, 1.6);
    },
  },
  barracks: {
    // a weapon rack: spears and swords in it, a shield hung over it
    stock(c, x, sw, sh) {
      const z = c.back + 0.3, h = Math.min(sh, 1.9);
      for (const s of [-1, 1]) c.add(box(0.07, h, 0.3, x + s * (sw / 2 - 0.035), h / 2, z), WOOD);
      for (const y of [0.15, 1.25]) c.add(box(sw, 0.06, 0.3, x, y, z), WOOD);
      const n = Math.max(2, Math.floor((sw - 0.2) / 0.22));
      for (let i = 0; i < n; i++) {
        const wx = x - (sw - 0.2) / 2 + ((i + 0.5) * (sw - 0.2)) / n;
        if (i % 2) c.add(box(0.05, 0.8, 0.012, wx, 0.65, z), STEEL), c.add(box(0.18, 0.03, 0.03, wx, 1.07, z), GOLD), c.add(box(0.035, 0.2, 0.035, wx, 1.19, z), "#5a3a22");
        else c.add(cyl(0.018, 0.018, h - 0.15, wx, 0.05, z, 6), WOOD), c.add(strip(new THREE.ConeGeometry(0.04, 0.16, 6).translate(wx, h - 0.02, z)), STEEL);
      }
      if (sh > h + 0.7) shield(c, x, h + 0.35, c.back + 0.1, 0.24);
      c.solid(x, z, sw, 0.35, h);
    },
    // shields along the front, swords crossed behind the middle one; a helmet on the top
    counter(c, k) {
      const f = faceOf(k), n = Math.max(1, Math.floor(f.len / 0.7));
      for (let i = 0; i < n; i++) {
        const u = -f.len / 2 + ((i + 0.5) * f.len) / n;
        if (i === Math.floor(n / 2)) for (const s of [-1, 1]) c.add(f.on(beam([u - s * 0.25, 0.2, 0.02], [u + s * 0.25, 0.85, 0.02], 0.02)), STEEL);
        shield({ add: (geo, col) => c.add(f.on(geo), col), lamp: (geo, col) => c.lamp(f.on(geo), col) }, u, 0.55, 0.04, 0.2);
      }
      const [hx, hz] = f.top(f.len / 2 - 0.3, 0.35);
      c.add(strip(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(hx, TOP, hz)), STEEL), c.add(ring(0.13, 0.015, hx, TOP + 0.01, hz, true, 14), GOLD), c.add(box(0.025, 0.1, 0.2, hx, TOP + 0.16, hz), "#8a2a2a");
    },
    // a shield on its stand, a spear leant by it
    door(c, x, z) {
      c.add(box(0.5, 0.06, 0.3, x, 0.03, z), WOOD), c.add(beam([x - 0.15, 0.06, z], [x, 0.9, z - 0.05], 0.03), WOOD), c.add(beam([x + 0.15, 0.06, z], [x, 0.9, z - 0.05], 0.03), WOOD);
      shield(c, x, 0.7, z + 0.05, 0.26);
      c.add(beam([x + 0.28, 0.02, z - 0.1], [x + 0.18, 1.8, z - 0.12], 0.02), WOOD), c.add(strip(new THREE.ConeGeometry(0.035, 0.15, 6).rotateZ(0.06).translate(x + 0.175, 1.87, z - 0.12)), STEEL);
      c.solid(x, z, 0.6, 0.45, 1.8);
    },
  },
  studio: {
    // a pastel chest of drawers, hat boxes stacked on it and a basket of wool
    stock(c, x, sw, sh) {
      const z = c.back + 0.32, ch = 1.0, n = Math.max(2, Math.floor(sw / 0.45)), p = sw / n;
      c.add(box(sw, ch, 0.42, x, ch / 2, z), BLUSH), c.add(box(sw + 0.06, 0.04, 0.46, x, ch + 0.02, z), GOLD);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < 3; j++) {
          const dx = x - sw / 2 + (i + 0.5) * p, dy = 0.18 + j * 0.3;
          c.add(box(p - 0.06, 0.26, 0.02, dx, dy, z + 0.215), "#fbe9f1"), c.add(ball(0.022, dx, dy, z + 0.235, 6), GOLD);
        }
      const hx = x - sw / 2 + 0.3;
      [[0.2, PINK], [0.16, WHITE], [0.12, ACID]].forEach(([r, col], m) => {
        c.add(cyl(r, r, 0.17, hx, ch + 0.04 + m * 0.18, z, 16), col), c.add(ring(r + 0.004, 0.012, hx, ch + 0.12 + m * 0.18, z, true, 16), m % 2 ? PINK : GOLD);
      });
      if (sw > 1.1) {
        const bx = x + sw / 2 - 0.3;
        c.add(cyl(0.14, 0.18, 0.14, bx, ch + 0.04, z, 12), "#c9a06a");
        for (let m = 0; m < 4; m++) c.add(ball(0.07, bx + ((m % 2) - 0.5) * 0.12, ch + 0.2 + Math.floor(m / 2) * 0.06, z + ((m % 3) - 1) * 0.05, 8), [PINK, SKY, ACID, WHITE][m]);
      }
      c.solid(x, z, sw, 0.45, ch + 0.05);
    },
    // a ribbon swagged along the front, bows at its points; a pin cushion and spools of thread on top
    counter(c, k) {
      const f = faceOf(k), n = Math.max(2, Math.round(f.len / 0.5)), p = f.len / n;
      for (let i = 0; i < n; i++) {
        const u = -f.len / 2 + (i + 0.5) * p;
        c.add(f.on(strip(new THREE.TorusGeometry(p / 2, 0.02, 4, 12, Math.PI).rotateZ(Math.PI).translate(u, 0.95, 0.03))), PINK);
        c.lamp(f.on(ball(0.035, u - p / 2, 0.95, 0.04, 8)), i % 2 ? ACID : WHITE);
      }
      const [px, pz] = f.top(-f.len / 2 + 0.3, 0.3);
      c.add(ball(0.08, px, TOP + 0.06, pz, 12), PINK);
      for (let m = 0; m < 5; m++) c.add(beam([px, TOP + 0.08, pz], [px + Math.cos(m * 1.3) * 0.09, TOP + 0.18, pz + Math.sin(m * 1.3) * 0.09], 0.004), STEEL);
      for (let m = 0; m < 3; m++) {
        const [sx2, sz2] = f.top(f.len / 2 - 0.3 - m * 0.13, 0.3);
        c.add(cyl(0.04, 0.04, 0.12, sx2, TOP, sz2, 10), [SKY, ACID, PINK][m]), c.add(cyl(0.05, 0.05, 0.015, sx2, TOP, sz2, 10), WOOD), c.add(cyl(0.05, 0.05, 0.015, sx2, TOP + 0.115, sz2, 10), WOOD);
      }
    },
    // a hat stand, hats on its hooks
    door(c, x, z) {
      c.add(cyl(0.22, 0.24, 0.05, x, 0, z, 14), GOLD), c.add(cyl(0.03, 0.03, 1.7, x, 0.05, z, 8), WOOD), c.lamp(gem(0.05, x, 1.82, z, 1.6), CRYSTAL);
      [[0, PINK], [2.1, SKY], [4.2, WHITE]].forEach(([a, col], m) => {
        const hx = x + Math.cos(a) * 0.2, hz = z + Math.sin(a) * 0.2, hy = 1.35 + m * 0.1;
        c.add(beam([x, hy - 0.08, z], [hx, hy, hz], 0.012), GOLD);
        c.add(cyl(0.14, 0.14, 0.02, hx, hy - 0.04, hz, 14), col), c.add(cyl(0.08, 0.075, 0.12, hx, hy - 0.03, hz, 14), col), c.add(ring(0.08, 0.01, hx, hy, hz, true, 12), m ? PINK : ACID);
      });
      c.solid(x, z, 0.5, 0.5, 1.8);
    },
  },
};
