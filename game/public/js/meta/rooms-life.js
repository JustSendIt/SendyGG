// rooms-life.js: the growing, training and Sendling families' insides (interiors batch 4). The greenhouse family
// (farming, earning, seasons), the barracks family (training, fighting, gear) and the studio family (the Sendlings:
// hatching, dressing, toys, buddies) each get a frieze of their own round the walls, and each of their buildings a
// centrepiece behind its counter with two or three slow moving parts tied to what it does. The pieces and the rules
// (one merged mesh per room, a mesh per moving part, reduced motion) are rooms-kit.js's.
//   import { LIFE_FAMILY, LIFE_CENTRE } from "./rooms-life.js";   (rooms-in.js merges them with the kit's)
import * as THREE from "three";
import {
  ACID, COIN, CRYSTAL, DARK, GOLD, IRON, STONE, WHITE, WOOD,
  at, ball, beam, bellPieces, box, coinGeo, cycle, cyl, diamond, frieze, gem, pennantGeo, plinth, ring, shade, star, strip, swing, upStar,
} from "./rooms-kit.js";

const GREEN = "#2a5c34", DEEP = "#1f4a2a", INK = "#141a12", PINK = "#ff6fb5", WATER = "#3fb7d9", MINT = "#7fe0c8", LEAF = "#7ac943", PAPER = "#f3ead2", BRONZE = "#b8925a";

// a stand: a post on a round foot (solid), its top at h
const post = (c, x, z, h, col = DARK) => {
  c.add(cyl(0.05, 0.045, h, x, 0, z, 8), col), c.add(cyl(0.18, 0.2, 0.05, x, 0, z, 12), STONE), c.solid(x, z, 0.4, 0.4, h);
};
// a leaf (a flattened ball), turned to a, at x, y, z
const leaf = (x, y, z, a = 0, s = 1) => strip(new THREE.SphereGeometry(0.06 * s, 8, 6).scale(1.6, 0.3, 0.8).rotateY(a).translate(x, y, z));

export const LIFE_FAMILY = {
  // a frieze of a gilt vine with leaves along it and a lime bud at every turn
  greenhouse(c) {
    frieze(c, (x, y, z, ry) => {
      c.add(at(box(0.9, 0.018, 0.02, 0, 0, 0), x, y, z, ry), GOLD);
      for (let i = 0; i < 4; i++) c.add(at(leaf(-0.33 + i * 0.22, (i % 2 ? -1 : 1) * 0.05, 0.02, 0, 1.1).rotateX(Math.PI / 2), x, y, z, ry), LEAF);
      c.lamp(at(gem(0.045, 0, 0, 0.02, 1.2), x, y, z, ry), ACID);
    });
  },
  // a frieze of shields, each with a gilt rim and a lime star
  barracks(c) {
    frieze(c, (x, y, z, ry) => {
      c.add(at(strip(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 18).rotateX(Math.PI / 2)), x, y, z, ry), DEEP);
      c.add(at(ring(0.13, 0.016, 0, 0, 0.016, false, 18), x, y, z, ry), GOLD);
      c.lamp(at(upStar(5, 0.07, 0.03, 0, 0, 0.034), x, y, z, ry), ACID);
      for (const s of [-1, 1]) c.add(at(beam([s * 0.18, -0.16, 0], [s * -0.04 + s * 0.26, 0.17, 0], 0.02), x, y, z, ry), "#9aa3ad");
    });
  },
  // a frieze of crystal hearts between little lime stars
  studio(c) {
    frieze(c, (x, y, z, ry) => {
      const h = [ball(0.05, -0.035, 0.02, 0, 8), ball(0.05, 0.035, 0.02, 0, 8), strip(new THREE.ConeGeometry(0.07, 0.1, 10).rotateX(Math.PI).translate(0, -0.05, 0))];
      for (const g of h) c.lamp(at(g.scale(1, 1, 0.4), x, y, z, ry), CRYSTAL);
      for (const s of [-1, 1]) c.lamp(at(upStar(5, 0.045, 0.02, s * 0.26, 0, 0.005), x, y, z, ry), ACID);
    });
  },
};

export const LIFE_CENTRE = {
  // --- studio ------------------------------------------------------------------------------------------------------
  // The Hatchery: an egg in its nest under a crystal incubator, wobbling now and then; a mobile of stars turning over it
  sendling(c) {
    const { x, z } = c.Z, nb = 0.95;
    plinth(c, 0.85, 0.8, nb, WHITE);
    c.add(strip(new THREE.TorusGeometry(0.24, 0.07, 8, 20).rotateX(Math.PI / 2).translate(x, nb + 0.07, z)), "#8a6a48");
    for (let i = 0; i < 10; i++) c.add(beam([x + Math.cos(i) * 0.3, nb + 0.04, z + Math.sin(i) * 0.3], [x + Math.cos(i + 2) * 0.3, nb + 0.1, z + Math.sin(i + 2) * 0.3], 0.015), "#6b4a2e");
    c.add(ring(0.36, 0.025, x, nb + 0.05, z, true, 24), GOLD);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      c.lamp(strip(new THREE.TorusGeometry(0.36, 0.01, 4, 20, Math.PI).rotateY(a).translate(x, nb + 0.05, z)), CRYSTAL);
    }
    c.lamp(gem(0.05, x, nb + 0.45, z, 1.6), ACID);
    const egg = [[strip(new THREE.SphereGeometry(0.13, 16, 12).scale(1, 1.3, 1).translate(0, 0.17, 0)), WHITE]];
    for (let i = 0; i < 5; i++) egg.push([ball(0.025, Math.cos(i * 1.3) * 0.12, 0.1 + i * 0.04, Math.sin(i * 1.3) * 0.12, 6), i % 2 ? ACID : MINT]);
    c.part(egg, (m, t) => (m.rotation.z = 0.14 * Math.sin(t * 2.2) * Math.max(0, Math.sin(t * 0.45)) ** 2)).position.set(x, nb + 0.06, z);
    const my = Math.min(c.Hr - 0.5, nb + 1.5);
    c.add(cyl(0.008, 0.008, c.Hr - my, x, my, z, 4), GOLD);
    const mob = [[ring(0.3, 0.012, 0, 0, 0, true, 20), GOLD], [box(0.62, 0.012, 0.012, 0, 0, 0), GOLD], [box(0.012, 0.012, 0.62, 0, 0, 0), GOLD]];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, px = Math.cos(a) * 0.3, pz = Math.sin(a) * 0.3, d = 0.18 + (i % 2) * 0.1;
      mob.push([cyl(0.004, 0.004, d, px, -d, pz, 3), GOLD], [i % 2 ? gem(0.05, px, -d - 0.05, pz, 1.4) : upStar(5, 0.07, 0.03, px, -d - 0.06, pz), i % 2 ? CRYSTAL : ACID]);
    }
    c.part(mob, (m, t) => (m.rotation.y = t * 0.3), { glow: true }).position.set(x, my, z);
  },
  // The Fitting Room: a mannequin turning on its turntable between two tall mirrors; hangers stirring on the rail
  wardrobe(c) {
    const { x, z } = c.Z, H = Math.min(2.3, c.Z.h);
    const man = [[cyl(0.38, 0.38, 0.08, 0, 0, 0, 28), WOOD], [ring(0.38, 0.015, 0, 0.08, 0, true, 28), GOLD], [cyl(0.025, 0.025, 0.75, 0, 0.08, 0, 6), GOLD], [cyl(0.14, 0.2, 0.55, 0, 0.83, 0, 14), "#e9e2d0"], [cyl(0.12, 0.14, 0.12, 0, 0.71, 0, 14), "#e9e2d0"], [cyl(0.04, 0.04, 0.1, 0, 1.38, 0, 8), "#e9e2d0"], [strip(new THREE.SphereGeometry(0.1, 12, 10).scale(1, 1.2, 1).translate(0, 1.58, 0)), "#e9e2d0"]];
    man.push([strip(new THREE.TorusGeometry(0.17, 0.025, 6, 16).rotateX(Math.PI / 2).translate(0, 1.1, 0)), ACID]);
    c.part(man, (m, t) => (m.rotation.y = t * 0.3)).position.set(x, 0, z);
    c.solid(x, z, 0.8, 0.8, 1.7);
    const mwid = Math.max(0.3, Math.min(0.6, (c.Z.w / 2 - 0.45) / 0.9));
    for (const s of [-1, 1]) {
      const mx = x + s * (0.45 + mwid * 0.45);
      c.add(strip(new THREE.BoxGeometry(mwid, H, 0.06).rotateY(-s * 0.45).translate(mx, H / 2, z - 0.1)), GOLD);
      c.lamp(strip(new THREE.BoxGeometry(mwid - 0.1, H - 0.12, 0.02).rotateY(-s * 0.45).translate(mx + s * 0.018, H / 2, z - 0.1 + 0.035)), "#dfe8f2");
      c.lamp(gem(0.05, mx, H + 0.07, z - 0.1, 1.6), CRYSTAL);
      c.solid(mx, z - 0.1, mwid * 0.9 + 0.1, 0.4, H);
    }
    const ry = Math.min(H + 0.1, 2.2), rz = z - 0.38;
    const nh = Math.max(3, Math.min(5, Math.floor((c.Z.w - 0.5) / 0.22)));
    c.add(box(nh * 0.22 + 0.15, 0.025, 0.025, x, ry, rz), GOLD);
    const hang = [];
    for (let i = 0; i < nh; i++) {
      const hx = (i - (nh - 1) / 2) * 0.22;
      hang.push([ring(0.025, 0.006, hx, -0.02, 0, false, 8), GOLD], [beam([hx - 0.12, -0.12, 0], [hx, -0.05, 0], 0.012), GOLD], [beam([hx + 0.12, -0.12, 0], [hx, -0.05, 0], 0.012), GOLD], [box(0.2, 0.3, 0.03, hx, -0.28, 0), [ACID, WHITE, MINT, CRYSTAL, ACID][i]]);
    }
    c.part(hang, (m, t) => (m.rotation.x = Math.sin(t * 0.9) * 0.08)).position.set(x, ry, rz);
  },
  // Toy Workshop: the recycling machine, its gears turning, a toy bobbing out of its chute; scraps in its hopper
  workshop(c) {
    const { x, z } = c.Z, mw = Math.max(0.6, Math.min(1.0, c.Z.w - 0.75)), mx = x - 0.36, mh = 1.4;
    c.add(box(mw, mh, 0.6, mx, mh / 2, z - 0.1), "#4f6b5a"), c.add(box(mw + 0.06, 0.05, 0.66, mx, mh, z - 0.1), GOLD), c.add(box(mw + 0.06, 0.08, 0.66, mx, 0.04, z - 0.1), IRON);
    c.add(strip(new THREE.CylinderGeometry(0.4, 0.15, 0.45, 4).rotateY(Math.PI / 4).translate(mx, mh + 0.25, z - 0.1)), IRON);
    for (let i = 0; i < 5; i++) c.add(box(0.1, 0.08, 0.1, mx - 0.15 + (i % 3) * 0.13, mh + 0.43 + (i % 2) * 0.04, z - 0.1 + (i % 2) * 0.08 - 0.04, i), [ACID, WHITE, PINK, MINT, COIN][i]);
    const gear = (r, n) => {
      const g = [[ring(r, 0.03, 0, 0, 0, false, 18), GOLD], [strip(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 10).rotateX(Math.PI / 2)), IRON]];
      for (let i = 0; i < n; i++) g.push([box(0.05, 0.07, 0.04, 0, r + 0.03, 0).rotateZ((i * Math.PI * 2) / n), GOLD]);
      for (let i = 0; i < 3; i++) g.push([box(0.02, r * 2, 0.02, 0, 0, 0).rotateZ((i * Math.PI) / 3), GOLD]);
      return g;
    };
    c.part(gear(0.2, 10), (m, t) => (m.rotation.z = t * 0.5)).position.set(mx - 0.18, 0.95, z + 0.22);
    c.part(gear(0.13, 7), (m, t) => (m.rotation.z = -t * 0.5 * (0.2 / 0.13) + 0.2)).position.set(mx + 0.18, 1.12, z + 0.22);
    c.lamp(box(0.3, 0.06, 0.02, mx, 0.4, z + 0.21), ACID);
    const ch = [mx + mw / 2, 0.55, z - 0.1], ce = [mx + mw / 2 + 0.4, 0.3, z - 0.1];
    c.add(beam(ch, ce, 0.16), "#7b8794"), c.add(box(0.4, 0.3, 0.4, ce[0] + 0.12, 0.15, z - 0.1), WOOD);
    const toy = [[ball(0.08, 0, 0, 0, 10), "#c9874a"], [ball(0.035, -0.06, 0.07, 0, 8), "#c9874a"], [ball(0.035, 0.06, 0.07, 0, 8), "#c9874a"], [ball(0.012, -0.025, 0.02, 0.07, 6), INK], [ball(0.012, 0.025, 0.02, 0.07, 6), INK]];
    c.part(toy, (m, t) => {
      const u = swing(t, 5);
      m.position.set(ce[0] - 0.25 + u * 0.35, 0.45 - u * 0.04 + Math.abs(Math.sin(t * 3)) * 0.03 * u, z - 0.1);
    }).position.set(ce[0], 0.45, z - 0.1);
    c.solid(mx + 0.36, z - 0.1, mw + 0.72, 0.7, mh + 0.5);
  },
  // Buddy Board: the board of buddies' tags swinging on their hooks; the bell on its bracket rocking
  rental(c) {
    const { x, z } = c.Z, w = Math.min(1.8, c.Z.w - 0.9), bz = z - 0.2, y0 = 0.9, y1 = 2.2;
    for (const s of [-1, 1]) c.add(box(0.08, y1 + 0.1, 0.08, x + s * (w / 2 + 0.04), (y1 + 0.1) / 2, bz), WOOD);
    c.add(box(w, y1 - y0, 0.04, x, (y0 + y1) / 2, bz - 0.02), "#26302a"), c.add(box(w + 0.16, 0.06, 0.1, x, y1 + 0.05, bz), GOLD);
    const rows = 2, cols = Math.max(3, Math.floor(w / 0.32));
    for (let r = 0; r < rows; r++) {
      const ty = y1 - 0.25 - r * 0.55, tags = [];
      for (let k = 0; k < cols; k++) {
        const tx = -w / 2 + (w * (k + 0.5)) / cols;
        c.add(strip(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6).rotateX(Math.PI / 2).translate(x + tx, ty, bz + 0.025)), GOLD);
        tags.push([beam([tx, 0, 0.03], [tx, -0.08, 0.03], 0.008), GOLD], [box(0.18, 0.24, 0.012, tx, -0.2, 0.03), [WHITE, MINT, ACID, CRYSTAL][(k + r) % 4]], [ball(0.035, tx, -0.17, 0.04, 8), (k + r) % 5 === 2 ? PINK : DEEP]);
      }
      c.part(tags, (m, t) => (m.rotation.x = 0.1 * Math.sin(t * 1.1 + r * 1.7))).position.set(x, ty, bz);
    }
    const bx = x + w / 2 + 0.04;
    c.add(box(0.36, 0.05, 0.05, bx + 0.16, y1 - 0.15, bz + 0.03), IRON);
    c.part(bellPieces(0.12, GOLD), (m, t) => (m.rotation.z = Math.sin(t * 1.3) * 0.25 * Math.max(0, Math.sin(t * 0.4)))).position.set(bx + 0.3, y1 - 0.17, bz + 0.03);
    c.solid(x, bz, w + 0.2, 0.25, y1 + 0.15);
  },

  // --- greenhouse --------------------------------------------------------------------------------------------------
  // The Fields: crops in waist-high planters, swaying; a seed sower rolling along its rail between them
  farm(c) {
    const { x, z } = c.Z, pw = Math.min(0.9, c.Z.w / 2 - 0.25), ph = 1.0;
    for (const s of [-1, 1]) {
      const px = x + s * (pw / 2 + 0.12);
      c.add(box(pw, ph, 0.6, px, ph / 2, z - 0.05), WOOD), c.add(box(pw + 0.06, 0.05, 0.66, px, ph, z - 0.05), GOLD), c.add(box(pw - 0.08, 0.02, 0.5, px, ph + 0.01, z - 0.05), "#4a3424");
      const crops = [];
      for (let i = 0; i < 6; i++) {
        const cx = -pw / 2 + 0.12 + (i % 3) * ((pw - 0.24) / 2), cz = (Math.floor(i / 3) - 0.5) * 0.25;
        crops.push([cyl(0.012, 0.01, 0.42, cx, 0, cz, 5), "#5aa040"], [leaf(cx, 0.18, cz, i), LEAF], [leaf(cx, 0.28, cz, i + 1.5), LEAF], [strip(new THREE.ConeGeometry(0.045, 0.14, 8).translate(cx, 0.48, cz)), s < 0 ? ACID : COIN]);
      }
      c.part(crops, (m, t) => (m.rotation.z = Math.sin(t * 0.8 + s) * 0.05)).position.set(px, ph + 0.02, z - 0.05);
      c.solid(px, z - 0.05, pw + 0.06, 0.66, ph + 0.1);
    }
    c.add(box(2 * pw + 0.3, 0.03, 0.04, x, ph + 0.62, z + 0.3), GOLD);
    for (const s of [-1, 1]) c.add(cyl(0.02, 0.02, ph + 0.62, x + s * (pw + 0.15), 0, z + 0.3, 6), GOLD);
    const sower = [[box(0.22, 0.18, 0.16, 0, -0.18, 0), "#c9874a"], [strip(new THREE.ConeGeometry(0.1, 0.12, 4).rotateX(Math.PI).rotateY(Math.PI / 4).translate(0, -0.33, 0)), IRON], [box(0.05, 0.08, 0.05, 0, -0.05, 0), IRON], [ring(0.05, 0.012, -0.1, -0.02, 0, false, 10), DARK], [ring(0.05, 0.012, 0.1, -0.02, 0, false, 10), DARK]];
    c.part(sower, (m, t) => (m.position.x = x - pw + 0.1 + (2 * pw - 0.2) * swing(t, 9))).position.set(x, ph + 0.62, z + 0.3);
  },
  // Harvest Silo: the silo with its roof and bands, grain pouring from its spout into a sack on the weighing scale, the
  // scale's needle settling
  harvest(c) {
    const { x, z } = c.Z, sx = x - c.Z.w / 4, H = Math.min(2.5, c.Z.h), wx = x + c.Z.w / 4;
    c.add(cyl(0.42, 0.42, H - 0.45, sx, 0.4, z - 0.05, 20), "#c9c2b2"), c.add(strip(new THREE.ConeGeometry(0.47, 0.4, 20).translate(sx, H + 0.15, z - 0.05)), DEEP);
    for (const y of [0.9, 1.5, 2.0]) if (y < H - 0.1) c.add(ring(0.425, 0.02, sx, y, z - 0.05, true, 20), IRON);
    for (const s of [-1, 1]) for (const q of [-1, 1]) c.add(box(0.06, 0.42, 0.06, sx + s * 0.3, 0.21, z - 0.05 + q * 0.3), IRON);
    c.add(strip(new THREE.ConeGeometry(0.42, 0.3, 20).rotateX(Math.PI).translate(sx, 0.4, z - 0.05)), "#c9c2b2");
    c.lamp(gem(0.07, sx, H + 0.43, z - 0.05, 1.8), ACID);
    const sp = [sx + 0.3, 0.7, z - 0.05];
    c.add(beam([sx + 0.2, 0.55, z - 0.05], sp, 0.08), IRON);
    c.add(box(0.5, 0.06, 0.45, wx, 0.06, z), IRON), c.add(box(0.44, 0.03, 0.4, wx, 0.13, z), "#9aa3ad");
    c.add(strip(new THREE.SphereGeometry(0.16, 12, 10).scale(1, 1.3, 1).translate(wx, 0.33, z)), "#d8c79a"), c.add(ring(0.08, 0.02, wx, 0.53, z, true, 10), "#8a6a48");
    c.part([[cyl(0.03, 0.03, 1, 0, -1, 0, 8), COIN]], (m, t) => (m.scale.y = cycle(t, 7) < 0.55 ? sp[1] - 0.55 : 0.001), { glow: true }).position.set(wx - 0.02, sp[1], z);
    c.add(beam(sp, [wx - 0.02, sp[1] + 0.02, z], 0.05), IRON);
    const gx = wx + 0.32;
    c.add(cyl(0.03, 0.03, 0.85, gx, 0, z, 6), IRON), c.lamp(strip(new THREE.CircleGeometry(0.15, 20).translate(gx, 0.95, z + 0.03)), CRYSTAL), c.add(ring(0.16, 0.015, gx, 0.95, z + 0.035, false, 20), GOLD);
    c.part([[box(0.015, 0.12, 0.008, 0, 0.05, 0), INK]], (m, t) => {
      const u = cycle(t, 7), full = u < 0.55 ? u / 0.55 : u < 0.85 ? 1 : 1 - (u - 0.85) / 0.15;
      m.rotation.z = 0.9 - 1.4 * full + (u > 0.55 && u < 0.85 ? 0.08 * Math.exp(-(u - 0.55) * 20) * Math.sin((u - 0.55) * 60) : 0);
    }).position.set(gx, 0.95, z + 0.04);
    c.solid(sx, z - 0.05, 0.9, 0.9, H + 0.35), c.solid(wx + 0.1, z, 0.75, 0.5, 1.1);
  },
  // Compounding Shrine: a fountain's water spiralling up round the relic's pillar, the relic turning on top
  restaking(c) {
    const { x, z } = c.Z, br = Math.min(0.55, c.Z.w / 2 - 0.3, 0.6), bh = 0.95;
    c.add(cyl(0.22, 0.3, bh - 0.3, x, 0, z, 16), STONE), c.add(cyl(br - 0.1, br + 0.04, 0.3, x, bh - 0.3, z, 24), STONE), c.add(ring(br, 0.035, x, bh, z, true, 24), GOLD), c.lamp(strip(new THREE.CircleGeometry(br - 0.04, 24).rotateX(-Math.PI / 2).translate(x, bh - 0.02, z)), WATER);
    c.add(cyl(0.08, 0.07, 1.1, x, bh - 0.02, z, 10), WHITE), c.add(cyl(0.16, 0.12, 0.08, x, bh + 1.08, z, 14), GOLD);
    const sp = [];
    for (let i = 0; i < 16; i++) {
      const a = i * 0.7, y = i * 0.065;
      sp.push([ball(0.04 - i * 0.0012, Math.cos(a) * 0.2, y, Math.sin(a) * 0.2, 8), i % 3 ? WATER : CRYSTAL]);
    }
    c.part(sp, (m, t) => (m.rotation.y = -t * 0.9), { glow: true }).position.set(x, bh + 0.03, z);
    c.part([[diamond(0.16, 0, 0, 0), CRYSTAL], [gem(0.04, 0, -0.24, 0, 1.4), ACID], [ring(0.2, 0.012, 0, -0.05, 0, true, 20), GOLD]], (m, t) => {
      m.rotation.y = t * 0.5;
      m.position.y = bh + 1.38 + Math.sin(t * 0.9) * 0.03;
    }, { glow: true }).position.set(x, bh + 1.38, z);
    c.solid(x, z, 2 * br + 0.1, 2 * br + 0.1, bh + 0.05);
  },
  // Revenue Stream: a water wheel lifting the stream into its raised channel, the revenue's coins floating along the
  // current on their way
  stream(c) {
    const { x, z } = c.Z, wr = 0.42, wc = 1.25, wx = x - c.Z.w / 2 + wr + 0.05, t0 = wx, Lt = Math.min(2.6, x + c.Z.w / 2 - 0.1 - t0), t1 = t0 + Lt, cx = (t0 + t1) / 2, cz = z + 0.1, ty = 1.18;
    c.add(box(Lt, 0.04, 0.38, cx, ty, cz), STONE);
    for (const q of [-1, 1]) c.add(box(Lt, 0.16, 0.04, cx, ty + 0.08, cz + q * 0.17), STONE), c.add(box(Lt + 0.02, 0.025, 0.06, cx, ty + 0.17, cz + q * 0.17), GOLD);
    c.add(box(0.04, 0.16, 0.38, t1, ty + 0.08, cz), STONE);
    c.lamp(strip(new THREE.PlaneGeometry(Lt, 0.3).rotateX(-Math.PI / 2).translate(cx, ty + 0.12, cz)), WATER);
    const np = Math.max(2, Math.round(Lt / 1.0) + 1);
    for (let i = 0; i < np; i++) {
      const px = t0 + 0.15 + (i * (Lt - 0.3)) / (np - 1);
      c.add(box(0.16, ty - 0.02, 0.3, px, (ty - 0.02) / 2, cz), shade(STONE, 0.9)), c.add(box(0.22, 0.05, 0.34, px, 0.025, cz), shade(STONE, 0.8));
    }
    c.solid(cx, cz, Lt + 0.04, 0.4, ty + 0.2);
    const sp = 0.3, coins = [];
    for (let k = 0; k * sp < Lt - 0.2; k++) coins.push([strip(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 12).translate(t0 + 0.1 + k * sp - cx, 0, ((k * 7) % 3 - 1) * 0.06)), COIN]);
    c.part(coins, (m, t) => (m.position.x = cx + cycle(t, 3.5) * sp), { glow: true }).position.set(cx, ty + 0.13, cz);
    const wh = [[ring(wr, 0.025, 0, 0, 0, false, 24), WOOD], [ring(wr * 0.3, 0.02, 0, 0, 0, false, 12), IRON], [gem(0.05, 0, 0, 0.05, 1.4), CRYSTAL]];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      wh.push([beam([0, 0, 0], [Math.cos(a) * wr, Math.sin(a) * wr, 0], 0.025), WOOD], [strip(new THREE.BoxGeometry(0.02, 0.12, 0.2).translate(wr, 0, 0).rotateZ(a)), WOOD], [strip(new THREE.BoxGeometry(0.06, 0.05, 0.12).translate(wr - 0.06, 0.04, 0).rotateZ(a)), WATER]);
    }
    c.part(wh, (m, t) => (m.rotation.z = -t * 0.5)).position.set(wx, wc, z - 0.22);
    c.add(box(0.08, wc, 0.08, wx, wc / 2, z - 0.4), WOOD), c.add(box(0.04, 0.04, 0.2, wx, wc, z - 0.32), IRON), c.solid(wx, z - 0.3, 2 * wr + 0.05, 0.35, wc + wr);
  },
  // Revenue Well: the stone well with its little roof and winch, the bucket going down and coming up; the coins at its
  // mouth glinting
  revenue(c) {
    const { x, z } = c.Z, r = 0.42, wh = 0.75, top = 1.85;
    c.add(cyl(r, r + 0.03, wh, x, 0, z, 20), STONE), c.add(ring(r, 0.04, x, wh, z, true, 20), shade(STONE, 0.8)), c.add(strip(new THREE.CircleGeometry(r - 0.06, 20).rotateX(-Math.PI / 2).translate(x, wh - 0.05, z)), "#0d1a1f");
    for (let i = 0; i < 6; i++) c.add(coinGeo(x + Math.cos(i * 1.7) * 0.2, wh - 0.03 + (i % 2) * 0.01, z + Math.sin(i * 1.7) * 0.2), COIN);
    for (const s of [-1, 1]) c.add(box(0.07, top - wh + 0.45, 0.07, x + s * (r + 0.02), wh + (top - wh + 0.45) / 2, z), WOOD);
    for (const s of [-1, 1]) c.add(strip(new THREE.BoxGeometry(1.05, 0.03, 0.55).rotateX(s * 0.5).translate(x, top + 0.35, z + s * 0.24)), DEEP);
    c.add(box(1.07, 0.04, 0.04, x, top + 0.48, z), GOLD);
    c.add(strip(new THREE.CylinderGeometry(0.06, 0.06, 2 * r + 0.1, 10).rotateZ(Math.PI / 2).translate(x, top, z)), WOOD), c.add(beam([x + r + 0.05, top, z], [x + r + 0.2, top - 0.15, z], 0.025), IRON);
    const by = (t) => wh - 0.25 + (top - wh - 0.1) * (1 - swing(t, 8));
    c.part([[cyl(0.012, 0.012, 1, 0, -1, 0, 4), "#c9b48a"]], (m, t) => (m.scale.y = Math.max(0.01, top - 0.06 - by(t) - 0.26))).position.set(x, top - 0.06, z);
    c.part([[cyl(0.1, 0.12, 0.16, 0, -0.16, 0, 12), WOOD], [ring(0.11, 0.012, 0, -0.04, 0, true, 12), IRON], [strip(new THREE.TorusGeometry(0.1, 0.008, 4, 10, Math.PI).translate(0, 0, 0)), IRON], [coinGeo(0, -0.02, 0, 0.05), COIN]], (m, t) => (m.position.y = by(t) + 0.16)).position.set(x, top - 0.3, z);
    c.part([[star(4, 0.07, 0.015, 0, 0, 0).rotateX(Math.PI / 2), WHITE]], (m, t) => m.scale.setScalar(0.01 + Math.max(0, Math.sin(t * 0.8)) ** 3), { glow: true }).position.set(x + 0.12, wh + 0.06, z + 0.25);
    c.solid(x, z, 2 * r + 0.15, 2 * r + 0.15, top + 0.5);
  },
  // Airdrop Tower: a crate on its parachute drifting down to the drop pad (inlaid, flush) and back up; a windsock
  // turning on its pole
  airdrop(c) {
    const { x, z } = c.Z, y = c.floorTop + c.rug + 0.003, dx = x - 0.3, H = Math.min(2.5, c.Z.h), wide = c.Z.w >= 2.4;
    c.add(strip(new THREE.RingGeometry(0.34, 0.4, 32).rotateX(-Math.PI / 2).translate(dx, y, z)), GOLD), c.lamp(strip(new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2).translate(dx, y - 0.001, z)), DEEP);
    for (const a of [Math.PI / 4, -Math.PI / 4]) c.lamp(strip(new THREE.PlaneGeometry(0.5, 0.06).rotateX(-Math.PI / 2).rotateY(a).translate(dx, y + 0.001, z)), ACID);
    const chute = [[box(0.3, 0.26, 0.3, 0, 0, 0), WOOD], [box(0.32, 0.04, 0.32, 0, 0.08, 0), "#5a3a22"], [box(0.04, 0.27, 0.31, 0, 0, 0), GOLD]];
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) chute.push([beam([sx * 0.14, 0.13, sz * 0.14], [sx * 0.32, 0.7, sz * 0.32], 0.01), WHITE]);
    for (let i = 0; i < 8; i++) chute.push([strip(new THREE.SphereGeometry(0.48, 4, 5, (i * Math.PI) / 4, Math.PI / 4, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.66, 0)), i % 2 ? ACID : WHITE]);
    c.part(chute, (m, t) => {
      const u = swing(t, 12);
      m.position.y = y + 0.15 + (H - 1.15 - y) * (1 - u);
      m.rotation.z = Math.sin(t * 0.9) * 0.06 * (1 - u);
    }).position.set(dx, 0.15, z);
    const px = x + c.Z.w / 2 - 0.3;
    post(c, px, z - 0.1, H, IRON);
    if (wide) c.lamp(gem(0.05, px, H + 0.06, z - 0.1, 1.6), CRYSTAL);
    if (wide) {
      const sock = [];
      for (let i = 0; i < 4; i++) sock.push([strip(new THREE.CylinderGeometry(0.1 - (i + 1) * 0.018, 0.1 - i * 0.018, 0.14, 12, 1, true).rotateZ(Math.PI / 2).translate(-0.07 - i * 0.14, 0, 0)), i % 2 ? WHITE : ACID]);
      sock.push([ring(0.1, 0.012, 0, 0, 0, false, 12).rotateY(Math.PI / 2), GOLD]);
      c.part(sock, (m, t) => {
        m.rotation.y = -0.5 + Math.sin(t * 0.35) * 0.4;
        m.rotation.z = 0.15 + 0.1 * Math.sin(t * 0.6);
      }).position.set(px, H - 0.15, z - 0.1);
    } else c.part([[cyl(0.1, 0.07, 0.06, 0, 0, 0, 12), GOLD], [box(0.24, 0.05, 0.05, 0.08, 0.09, 0), ACID], [gem(0.035, 0.2, 0.09, 0, 1.4), WHITE]], (m, t) => (m.rotation.y = t * 0.8), { glow: true }).position.set(px, H + 0.12, z - 0.1);
  },
  // Adventurers' Gate: the quest board with its map and notices, a lantern swaying on its bracket; a compass on its stand
  // swinging
  quest(c) {
    const { x, z } = c.Z, w = Math.min(1.7, c.Z.w - 0.9), bz = z - 0.2, bx = x - 0.2, y0 = 0.9, y1 = 2.2;
    for (const s of [-1, 1]) c.add(box(0.09, y1 + 0.15, 0.09, bx + s * (w / 2 + 0.05), (y1 + 0.15) / 2, bz), WOOD);
    c.add(box(w, y1 - y0, 0.05, bx, (y0 + y1) / 2, bz - 0.02), "#6b4a2e"), c.add(box(w + 0.3, 0.1, 0.2, bx, y1 + 0.15, bz), DARK);
    const mw = Math.min(0.8, w * 0.55);
    c.add(box(mw, 0.6, 0.012, bx - w / 2 + mw / 2 + 0.08, 1.65, bz + 0.01), PAPER);
    for (const [a, b] of [[[-0.3, -0.1], [-0.1, 0.1]], [[-0.1, 0.1], [0.12, 0.02]], [[0.12, 0.02], [0.28, 0.2]]]) c.add(beam([bx - w / 2 + mw / 2 + 0.08 + a[0] * (mw / 0.8), 1.65 + a[1], bz + 0.018], [bx - w / 2 + mw / 2 + 0.08 + b[0] * (mw / 0.8), 1.65 + b[1], bz + 0.018], 0.012), "#8a4a3a");
    c.lamp(upStar(4, 0.05, 0.015, bx - w / 2 + mw / 2 + 0.08 + 0.28 * (mw / 0.8), 1.85, bz + 0.02), ACID);
    for (let i = 0; i < 3; i++) c.add(box(0.2, 0.26, 0.01, bx + w / 2 - 0.2 - (i % 2) * 0.22, 1.25 + i * 0.3, bz + 0.012, (i - 1) * 0.05), [WHITE, PAPER, MINT][i]);
    c.add(box(0.05, 0.05, 0.3, bx + w / 2 - 0.1, y1, bz + 0.15), IRON);
    c.part([[box(0.02, 0.14, 0.02, 0, -0.07, 0), IRON], [cyl(0.08, 0.07, 0.04, 0, -0.18, 0, 10), GOLD], [cyl(0.065, 0.065, 0.16, 0, -0.34, 0, 10), "#ffd36a"], [cyl(0.07, 0.09, 0.04, 0, -0.38, 0, 10), GOLD]], (m, t) => (m.rotation.x = Math.sin(t * 0.9) * 0.12), { glow: true }).position.set(bx + w / 2 - 0.1, y1 - 0.02, bz + 0.28);
    const kx = x + c.Z.w / 2 - 0.3;
    post(c, kx, z, 1.0), c.add(cyl(0.17, 0.17, 0.04, kx, 1.0, z, 20), GOLD), c.add(star(8, 0.14, 0.045, kx, 1.042, z), WHITE);
    c.part([[strip(new THREE.ConeGeometry(0.02, 0.13, 6).rotateX(Math.PI / 2).translate(0, 0, -0.065)), ACID], [strip(new THREE.ConeGeometry(0.02, 0.13, 6).rotateX(-Math.PI / 2).translate(0, 0, 0.065)), WHITE], [ball(0.016, 0, 0, 0, 8), GOLD]], (m, t) => (m.rotation.y = 0.5 * Math.sin(t * 0.45) + 0.2 * Math.sin(t * 1.2))).position.set(kx, 1.065, z);
    c.solid(bx, bz, w + 0.25, 0.3, y1 + 0.2);
  },
  // Sky Dock: an airship model bobbing over its crates, its propeller turning; its mooring mast
  treasureDrop(c) {
    const { x, z } = c.Z, ay = Math.min(1.9, c.Z.h - 0.35), mx = x + c.Z.w / 2 - 0.3, hl = Math.min(0.53, (c.Z.w - 0.6) / 2), sl = hl / 0.22, sx = mx - 0.12 - hl;
    const crates = [[-0.35, 0, 0.4], [0.15, 0, 0.45], [-0.1, 0.4, 0.35]];
    for (const [cx, cy, s] of crates) {
      c.add(box(s, s, s, x + cx, cy + s / 2, z + 0.08), WOOD);
      for (const q of [-1, 1]) c.add(box(s + 0.01, 0.04, s + 0.01, x + cx, cy + s / 2 + q * s * 0.3, z + 0.08), IRON);
    }
    c.solid(x - 0.1, z + 0.08, 1.0, 0.5, 0.8);
    const bob = (t) => ay + Math.sin(t * 0.7) * 0.06;
    const ship = [[strip(new THREE.SphereGeometry(0.22, 16, 12).scale(sl, 1, 1)), WHITE], [strip(new THREE.CylinderGeometry(0.225, 0.225, 0.08, 16).rotateZ(Math.PI / 2)), ACID], [box(0.36, 0.1, 0.14, 0, -0.27, 0), WOOD], [box(0.03, 0.1, 0.03, -0.12, -0.2, 0), GOLD], [box(0.03, 0.1, 0.03, 0.12, -0.2, 0), GOLD], [gem(0.03, hl + 0.01, 0, 0, 1.2), CRYSTAL]];
    ship.push([strip(new THREE.BoxGeometry(0.16, 0.18, 0.02).translate(-hl + 0.05, 0.1, 0)), DEEP], [strip(new THREE.BoxGeometry(0.16, 0.02, 0.2).translate(-hl + 0.05, 0, 0)), DEEP]);
    c.part(ship, (m, t) => {
      m.position.y = bob(t);
      m.rotation.z = Math.sin(t * 0.5) * 0.04;
    }).position.set(sx, ay, z);
    c.part([[box(0.02, 0.24, 0.04, 0, 0, 0), GOLD], [box(0.02, 0.04, 0.24, 0, 0, 0), GOLD], [ball(0.025, 0, 0, 0, 8), IRON]], (m, t) => {
      m.position.y = bob(t);
      m.rotation.x = t * 3;
    }).position.set(sx - hl - 0.08, ay, z);
    post(c, mx, z - 0.35, ay + 0.1, IRON), c.lamp(gem(0.05, mx, ay + 0.17, z - 0.35, 1.6), ACID);
    c.add(beam([mx, ay + 0.05, z - 0.35], [sx + hl, ay, z], 0.012), GOLD);
  },
  // Season Hall: a carousel of the four seasons turning under its canopy, snow drifting down on it
  season(c) {
    const { x, z } = c.Z, R = Math.min(0.62, c.Z.w / 2 - 0.2), cb = 0.85, ch = Math.min(2.4, c.Z.h);
    c.add(cyl(R + 0.05, R + 0.08, cb, x, 0, z, 24), STONE), c.add(ring(R + 0.05, 0.03, x, cb, z, true, 24), GOLD);
    const car = [[cyl(R, R, 0.05, 0, 0, 0, 28), WHITE], [cyl(0.04, 0.04, ch - cb - 0.3, 0, 0.05, 0, 8), GOLD]];
    const seasons = [[PINK, LEAF], [LEAF, "#5aa040"], ["#e08a3a", "#c9874a"], [WHITE, CRYSTAL]];
    seasons.forEach(([top, mid], i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4, tx = Math.cos(a) * R * 0.62, tz = Math.sin(a) * R * 0.62;
      car.push([cyl(0.025, 0.02, 0.22, tx, 0.05, tz, 6), "#6b4a2e"], [ball(0.11, tx, 0.36, tz, 10), mid], [ball(0.07, tx + 0.04, 0.45, tz, 8), top]);
      car.push([box(0.02, 0.32, 0.2, Math.cos(a + Math.PI / 4) * R * 0.9, 0.2, Math.sin(a + Math.PI / 4) * R * 0.9).rotateY(0), GOLD]);
    });
    c.part(car, (m, t) => (m.rotation.y = t * 0.2)).position.set(x, cb, z);
    const cy = ch - 0.25;
    c.add(strip(new THREE.ConeGeometry(R + 0.12, 0.4, 24).translate(x, cy + 0.2, z)), DEEP), c.add(ring(R + 0.12, 0.03, x, cy, z, true, 24), GOLD), c.lamp(gem(0.08, x, cy + 0.48, z, 1.8), CRYSTAL);
    for (let i = 0; i < 12; i++) c.lamp(ball(0.025, x + Math.cos((i / 12) * Math.PI * 2) * (R + 0.12), cy - 0.04, z + Math.sin((i / 12) * Math.PI * 2) * (R + 0.12), 6), i % 2 ? ACID : CRYSTAL);
    const fall = cy - 0.05 - (cb + 0.06), snow = [];
    for (let i = 0; i < 16; i++) snow.push([ball(0.018, Math.cos(i * 2.4) * R * (0.3 + (i % 4) * 0.18), -(i % 8) * (fall / 8), Math.sin(i * 2.4) * R * (0.3 + (i % 4) * 0.18), 5), WHITE]);
    c.part(snow, (m, t) => (m.position.y = cy - 0.05 - cycle(t, 5) * (fall / 8)), { glow: true }).position.set(x, cy - 0.05, z);
    c.solid(x, z, 2 * R + 0.2, 2 * R + 0.2, ch);
  },
  // Send Power Tower: the crystal power core breathing in its iron frame, level rings rising up it
  power(c) {
    const { x, z } = c.Z, H = Math.min(2.6, c.Z.h), base = 0.5, p = 0.36, top = H - 0.3;
    c.add(cyl(0.38, 0.42, base, x, 0, z, 8), IRON), c.add(ring(0.39, 0.025, x, base, z, true, 8), GOLD);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      c.add(beam([x + Math.cos(a) * 0.36, base, z + Math.sin(a) * 0.36], [x + Math.cos(a) * 0.22, top, z + Math.sin(a) * 0.22], 0.04), IRON);
    }
    c.add(cyl(0.3, 0.3, p, x, base, z, 16), IRON), c.add(cyl(0.3, 0.3, p, x, top - p, z, 16), IRON), c.add(cyl(0.32, 0.26, 0.08, x, top, z, 16), GOLD);
    c.lamp(gem(0.08, x, top + 0.2, z, 1.8), ACID);
    const ch = top - base - 2 * p;
    c.part([[gem(0.16, 0, 0, 0, (ch / 2 + p * 0.6) / 0.16), CRYSTAL]], (m, t) => {
      const k = 1 + 0.05 * Math.sin(t * 1.2);
      m.scale.set(k, 1, k);
      m.rotation.y = t * 0.2;
    }, { glow: true }).position.set(x, base + p + ch / 2, z);
    const n = Math.max(2, Math.round(ch / p)), rings = [];
    for (let i = 1; i <= n + 1; i++) rings.push([ring(0.24, 0.018, 0, (i - 0.5) * (ch / n) - ch / n, 0, true, 20), i % 2 ? ACID : CRYSTAL]);
    c.part(rings, (m, t) => (m.position.y = base + p + cycle(t, 3) * (ch / n)), { glow: true }).position.set(x, base + p, z);
    c.solid(x, z, 0.9, 0.9, H);
  },

  // --- barracks ----------------------------------------------------------------------------------------------------
  // Training Grounds: the archery target turning on its stand; a training dummy rocking on its spring beside a mat laid
  // flush
  train(c) {
    const { x, z } = c.Z, tx = x - c.Z.w / 4, dx = x + c.Z.w / 4;
    c.add(strip(new THREE.PlaneGeometry(Math.min(1.4, c.Z.w - 0.3), 0.7).rotateX(-Math.PI / 2).translate(x, c.floorTop + c.rug + 0.003, z)), "#3d5a3e");
    for (const s of [-1, 1]) c.add(beam([tx + s * 0.25, 0, z + 0.15], [tx, 1.6, z - 0.05], 0.05), WOOD);
    c.add(beam([tx, 0, z - 0.3], [tx, 1.6, z - 0.05], 0.05), WOOD);
    const tg = [];
    [[0.36, WHITE], [0.29, INK], [0.22, MINT], [0.15, ACID], [0.07, COIN]].forEach(([r, col], i) => tg.push([strip(new THREE.CylinderGeometry(r, r, 0.06 + i * 0.006, 24).rotateX(Math.PI / 2)), col]));
    tg.push([ring(0.37, 0.02, 0, 0, 0, false, 28), GOLD], [beam([0.05, 0.1, 0.03], [0.05, 0.1, 0.3], 0.012), WOOD]);
    c.part(tg, (m, t) => (m.rotation.y = Math.sin(t * 0.35) * 0.4)).position.set(tx, 1.25, z + 0.06);
    c.solid(tx, z, 0.7, 0.6, 1.65);
    c.add(cyl(0.2, 0.22, 0.08, dx, 0, z, 14), IRON);
    const dm = [[cyl(0.03, 0.03, 0.3, 0, 0, 0, 6), "#9aa3ad"], [cyl(0.16, 0.18, 0.75, 0, 0.3, 0, 12), "#c9b48a"], [ball(0.13, 0, 1.18, 0, 12), "#c9b48a"], [box(0.6, 0.08, 0.08, 0, 0.9, 0), "#c9b48a"], [ring(0.17, 0.02, 0, 0.62, 0, true, 14), "#8a4a3a"], [upStar(5, 0.08, 0.035, 0, 0.8, 0.17), ACID]];
    c.part(dm, (m, t) => (m.rotation.z = Math.sin(t * 1.1) * 0.1 * Math.max(0.2, Math.sin(t * 0.3) ** 2))).position.set(dx, 0.08, z);
    c.solid(dx, z, 0.6, 0.45, 1.4);
  },
  // Monster Lair: a friendly monster breathing in its cage (its gate open), the cage's chains swaying
  monster(c) {
    const { x, z } = c.Z, r = 0.5, H = Math.min(2.1, c.Z.h);
    c.add(cyl(r + 0.05, r + 0.05, 0.1, x, 0, z, 20), IRON), c.add(cyl(r + 0.05, r + 0.02, 0.08, x, H, z, 20), IRON), c.add(strip(new THREE.ConeGeometry(r + 0.05, 0.3, 20).translate(x, H + 0.23, z)), IRON), c.lamp(gem(0.07, x, H + 0.46, z, 1.8), ACID);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      if (Math.sin(a) > 0.75) continue;
      c.add(cyl(0.015, 0.015, H - 0.1, x + Math.cos(a) * r, 0.1, z + Math.sin(a) * r, 6), GOLD);
    }
    for (const y of [0.7, 1.4]) c.add(ring(r, 0.015, x, y, z, true, 24), GOLD);
    const mon = [[strip(new THREE.SphereGeometry(0.3, 16, 12).scale(1, 0.9, 0.85).translate(0, 0.3, 0)), MINT], [strip(new THREE.SphereGeometry(0.22, 12, 10).scale(1, 0.7, 0.5).translate(0, 0.25, 0.13)), "#c8f5e6"]];
    for (const s of [-1, 1]) mon.push([strip(new THREE.ConeGeometry(0.05, 0.16, 8).rotateZ(-s * 0.4).translate(s * 0.15, 0.6, 0)), ACID], [ball(0.07, s * 0.1, 0.42, 0.22, 10), WHITE], [ball(0.03, s * 0.1, 0.42, 0.285, 8), INK], [ball(0.07, s * 0.3, 0.2, 0.05, 8), MINT], [ball(0.07, s * 0.14, 0.02, 0.05, 8), MINT]);
    mon.push([strip(new THREE.TorusGeometry(0.06, 0.012, 4, 10, Math.PI).rotateZ(Math.PI).translate(0, 0.3, 0.27)), INK]);
    c.part(mon, (m, t) => {
      const b = Math.sin(t * 1.2);
      m.scale.set(1 + 0.03 * b, 1 + 0.05 * b, 1 + 0.03 * b);
    }).position.set(x, 0.1, z);
    for (const s of [-1, 1]) {
      const ch = [];
      for (let i = 0; i < 7; i++) ch.push([ring(0.03, 0.008, 0, -0.04 - i * 0.055, 0, false, 8).rotateY(i % 2 ? Math.PI / 2 : 0), "#9aa3ad"]);
      c.part(ch, (m, t) => (m.rotation.z = Math.sin(t * 0.9 + s) * 0.1)).position.set(x + s * (r + 0.12), H - 0.05, z + 0.15);
      c.add(box(0.2, 0.03, 0.03, x + s * (r + 0.05), H - 0.04, z + 0.15), IRON);
    }
    c.solid(x, z, 2 * r + 0.15, 2 * r + 0.15, H + 0.3);
  },
  // The Colosseum: a model of the arena on its table, two little heroes circling each other on its sand; banners
  // stirring on its walls
  arena(c) {
    const { x, z } = c.Z, R = Math.min(0.6, c.Z.w / 2 - 0.25), ty = 0.95;
    for (const s of [-1, 1]) for (const q of [-1, 1]) c.add(box(0.07, ty, 0.07, x + s * (R - 0.05), ty / 2, z + q * (R * 0.7 - 0.05)), DARK);
    c.add(box(2 * R + 0.1, 0.05, 1.4 * R + 0.1, x, ty, z), WOOD);
    c.add(strip(new THREE.CylinderGeometry(R * 0.9, R * 0.9, 0.02, 28).scale(1, 1, 0.75).translate(x, ty + 0.035, z)), "#e0cc9a");
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      c.add(box(0.04, 0.2, 0.04, x + Math.cos(a) * R * 0.9, ty + 0.125, z + Math.sin(a) * R * 0.68), STONE);
    }
    c.add(strip(new THREE.TorusGeometry(R * 0.9, 0.025, 4, 28).rotateX(Math.PI / 2).scale(1, 1, 0.75).translate(x, ty + 0.235, z)), GOLD);
    const hero = (hx, col) => [[cyl(0.03, 0.035, 0.12, hx, 0, 0, 8), col], [ball(0.03, hx, 0.15, 0, 8), BRONZE], [beam([hx + 0.03, 0.1, 0], [hx + 0.05, 0.2, 0], 0.012), CRYSTAL]];
    c.part([...hero(-0.15, ACID), ...hero(0.15, WHITE)], (m, t) => (m.rotation.y = t * 0.6)).position.set(x, ty + 0.045, z);
    for (const s of [-1, 1]) {
      const bx = x + s * R * 0.8, bz = z - R * 0.45;
      c.add(cyl(0.01, 0.01, 0.4, bx, ty + 0.2, bz, 4), GOLD), c.add(box(0.14, 0.012, 0.012, bx, ty + 0.58, bz + 0.012), GOLD);
      c.part([[pennantGeo(0.12, 0.22).translate(0, 0, 0.02), s < 0 ? ACID : WHITE]], (m, t) => (m.rotation.x = Math.sin(t * 1.1 + s) * 0.15)).position.set(bx, ty + 0.575, bz);
    }
    c.solid(x, z, 2 * R + 0.15, 1.4 * R + 0.15, ty + 0.3);
  },
  // The Armoury: the armour stand with its seven pegs (helm, chest, gloves, boots, amulet, sword, shield), the shield
  // turning on its peg; the whetstone spinning on its frame
  equip(c) {
    const { x, z } = c.Z, ax = x - c.Z.w / 4, wx = x + c.Z.w / 4 + 0.05, H = Math.min(2.2, c.Z.h);
    c.add(box(0.08, H, 0.08, ax, H / 2, z - 0.1), WOOD), c.add(box(0.9, 0.06, 0.4, ax, 0.03, z - 0.1), WOOD), c.add(box(0.7, 0.06, 0.06, ax, H - 0.5, z - 0.1), WOOD);
    c.add(ball(0.13, ax, H - 0.12, z - 0.1, 12), "#9aa3ad"), c.add(cyl(0.14, 0.14, 0.05, ax, H - 0.2, z - 0.1, 12), GOLD), c.lamp(gem(0.04, ax, H + 0.04, z - 0.1, 2), ACID);
    c.add(cyl(0.2, 0.17, 0.45, ax, H - 0.95, z - 0.1, 14), "#9aa3ad"), c.add(ring(0.18, 0.02, ax, H - 0.72, z - 0.1, true, 14), GOLD);
    for (const s of [-1, 1]) c.add(ball(0.06, ax + s * 0.33, H - 0.55, z - 0.1, 8), "#7b8794"), c.add(box(0.1, 0.1, 0.16, ax + s * 0.1, 0.11, z), "#5a3a22");
    c.add(ring(0.06, 0.01, ax, H - 0.7, z + 0.12, false, 10), GOLD), c.lamp(gem(0.025, ax, H - 0.77, z + 0.12, 1.4), CRYSTAL);
    c.add(beam([ax - 0.42, 0.15, z - 0.05], [ax - 0.42, 1.2, z - 0.05], 0.03), CRYSTAL), c.add(box(0.16, 0.03, 0.05, ax - 0.42, 0.35, z - 0.05), GOLD);
    c.solid(ax, z - 0.1, 0.95, 0.45, H);
    const sh = [[strip(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 20).rotateX(Math.PI / 2)), DEEP], [ring(0.22, 0.02, 0, 0, 0.022, false, 20), GOLD], [upStar(5, 0.1, 0.045, 0, 0, 0.026), ACID]];
    c.part(sh, (m, t) => (m.rotation.y = t * 0.4)).position.set(ax + 0.42, 1.15, z - 0.05);
    for (const s of [-1, 1]) c.add(beam([wx + s * 0.25, 0, z], [wx + s * 0.12, 0.75, z], 0.04), WOOD);
    c.add(strip(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6).rotateZ(Math.PI / 2).translate(wx, 0.75, z)), IRON);
    c.part([[strip(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 20).rotateZ(Math.PI / 2)), "#a8a29a"], [strip(new THREE.TorusGeometry(0.15, 0.008, 4, 16).rotateY(Math.PI / 2).translate(0.041, 0, 0)), shade(STONE, 0.7)]], (m, t) => (m.rotation.x = t * 1.5)).position.set(wx, 0.75, z);
    c.add(box(0.08, 0.04, 0.2, wx + 0.28, 0.5, z + 0.1), WOOD);
    c.solid(wx, z, 0.6, 0.5, 1.0);
  },
};
