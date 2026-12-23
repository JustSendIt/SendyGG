// rooms-trade.js: the making-and-trading families' insides (interiors batch 3). The market family (stalls, swaps,
// routes, fees), the workshop family (forges, labs, heroes) and the arcade family (games) each get a frieze of their own
// round the walls, and each of their buildings a centrepiece behind its counter with two or three slow moving parts
// tied to what it does. The pieces and the rules (one merged mesh per room, a mesh per moving part, reduced motion) are
// rooms-kit.js's.
//   import { TRADE_FAMILY, TRADE_CENTRE } from "./rooms-trade.js";   (rooms-in.js merges them with the kit's)
import * as THREE from "three";
import {
  ACID, COIN, CRYSTAL, DARK, GLASS, GOLD, IRON, STONE, WHITE, WOOD,
  at, ball, beam, box, coinGeo, cycle, cyl, diamond, frieze, gem, pennantGeo, plinth, ring, shade, star, strip, swing, upStar,
} from "./rooms-kit.js";

const GREEN = "#2a5c34", DEEP = "#1f4a2a", INK = "#141a12", PINK = "#ff6fb5", WATER = "#3fb7d9", MINT = "#7fe0c8", HOT = "#ffb347", BRONZE = "#b8925a";

// an anvil (its foot, its waist, its face and horn), solid
const anvil = (c, x, z) => {
  c.add(box(0.5, 0.06, 0.4, x, 0.03, z), IRON), c.add(box(0.3, 0.46, 0.26, x, 0.29, z), IRON);
  c.add(box(0.62, 0.16, 0.26, x, 0.58, z), "#3b434f"), c.add(strip(new THREE.ConeGeometry(0.09, 0.3, 10).rotateZ(Math.PI / 2).translate(x - 0.45, 0.6, z)), "#3b434f");
  c.solid(x - 0.1, z, 0.95, 0.45, 0.68);
};
// a barrel with its iron hoops and tap, solid
const barrel = (c, x, z, h = 0.72) => {
  c.add(cyl(0.24, 0.24, h, x, 0, z, 14), WOOD), c.add(ring(0.245, 0.018, x, h * 0.2, z, true, 18), IRON), c.add(ring(0.245, 0.018, x, h * 0.8, z, true, 18), IRON);
  c.add(box(0.05, 0.05, 0.1, x, h * 0.35, z + 0.26), GOLD), c.solid(x, z, 0.52, 0.52, h + 0.03);
};
// flip tiles (a board's numbers), turning over once every `period` seconds
const flipTiles = (c, x, y, z, n, period, col = ACID) => {
  const tiles = [];
  for (let i = 0; i < n; i++) tiles.push([box(0.16, 0.24, 0.02, (i - (n - 1) / 2) * 0.2, 0, 0), col], [box(0.08, 0.025, 0.024, (i - (n - 1) / 2) * 0.2, 0.04 * (i - 1), 0), INK]);
  c.part(tiles, (m, t) => {
    const u = cycle(t, period);
    m.rotation.x = u > 0.85 ? ((u - 0.85) / 0.15) * Math.PI : 0;
  }).position.set(x, y, z);
};
// puffs going up and fading (steam, bubbles)
const puffs = (c, x, y, z, col, period, rise = 0.4, r = 0.04) => c.part([[ball(r * 0.75, 0, 0, 0, 8), col], [ball(r, r * 0.8, r * 2, 0, 8), col], [ball(r * 1.2, -r * 0.5, r * 4.2, 0, 8), col]], (m, t) => {
  const u = cycle(t, period);
  m.position.y = y + u * rise;
  m.scale.setScalar(0.01 + Math.sin(u * Math.PI));
}, { glow: true }).position.set(x, y, z);

export const TRADE_FAMILY = {
  // a frieze of gilt coin roundels, a lime star struck on each
  market(c) {
    frieze(c, (x, y, z, ry) => {
      c.add(at(ring(0.13, 0.016, 0, 0, 0, false, 20), x, y, z, ry), GOLD);
      c.add(at(strip(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 20).rotateX(Math.PI / 2)), x, y, z, ry), COIN);
      c.lamp(at(upStar(5, 0.05, 0.022, 0, 0, 0.012), x, y, z, ry), ACID);
    });
  },
  // a frieze of cogs, iron and gilt by turns, a lime light at each hub
  workshop(c) {
    let k = 0;
    frieze(c, (x, y, z, ry) => {
      const col = k++ % 2 ? GOLD : "#5d6672";
      c.add(at(ring(0.11, 0.03, 0, 0, 0, false, 16), x, y, z, ry), col);
      for (let i = 0; i < 8; i++) c.add(at(box(0.05, 0.06, 0.03, 0, 0.14, 0).rotateZ((i * Math.PI) / 4), x, y, z, ry), col);
      c.lamp(at(gem(0.035, 0, 0, 0.02, 1), x, y, z, ry), ACID);
    });
  },
  // a frieze of neon: a lime jewel between two crystal lights, all round
  arcade(c) {
    frieze(c, (x, y, z, ry) => {
      c.lamp(at(gem(0.07, 0, 0, 0.01, 1.4), x, y, z, ry), ACID);
      for (const s of [-1, 1]) c.lamp(at(ball(0.03, s * 0.2, 0, 0.01, 8), x, y, z, ry), CRYSTAL);
    });
  },
};

export const TRADE_CENTRE = {
  // --- workshop ----------------------------------------------------------------------------------------------------
  // The Diamond Forge: a great faceted diamond turning in its crystal frame over the anvil, embers drifting up from the
  // bar glowing on it, the bellows breathing beside it
  forge(c) {
    const { x, z } = c.Z, H = Math.min(2.6, c.Z.h), roomy = c.Z.w >= 1.9, ax = roomy ? x - c.Z.w / 2 + 0.75 : x;
    anvil(c, ax, z);
    c.lamp(box(0.3, 0.03, 0.08, ax + 0.05, 0.675, z), HOT);
    for (const s of [-1, 1]) for (const q of [-1, 1]) c.lamp(cyl(0.03, 0.02, H, ax + s * 0.55, 0, z + q * 0.3, 6), CRYSTAL);
    for (const q of [-1, 1]) c.add(box(1.16, 0.04, 0.04, ax, H, z + q * 0.3), GOLD);
    for (const s of [-1, 1]) c.add(box(0.04, 0.04, 0.64, ax + s * 0.55, H, z), GOLD);
    const dy = Math.min(H - 0.45, 1.85);
    c.part([[diamond(0.3, 0, 0, 0), CRYSTAL], [gem(0.06, 0, -0.42, 0, 1.4), ACID]], (m, t) => {
      m.rotation.y = t * 0.35;
      m.position.y = dy + Math.sin(t * 0.8) * 0.04;
    }, { glow: true }).position.set(ax, dy, z);
    const em = [];
    for (let i = 0; i < 6; i++) em.push([ball(0.018, Math.cos(i * 2.1) * 0.12, i * 0.09, Math.sin(i * 2.1) * 0.08, 6), i % 2 ? HOT : "#ffd36a"]);
    c.part(em, (m, t) => {
      const u = cycle(t, 3);
      m.position.y = 0.72 + u * 0.4;
      m.scale.setScalar(0.01 + Math.sin(u * Math.PI));
    }, { glow: true }).position.set(ax + 0.05, 0.72, z);
    c.solid(ax, z, 1.2, 0.7, H);
    if (!roomy) return;
    const bx = x + c.Z.w / 2 - 0.3;
    c.add(box(0.4, 0.55, 0.4, bx, 0.275, z), DARK), c.add(box(0.5, 0.03, 0.34, bx, 0.575, z), WOOD);
    c.part([[box(0.5, 0.03, 0.34, 0, 0.135, 0), WOOD], [box(0.44, 0.12, 0.3, 0, 0.06, 0), "#6b4a2e"], [box(0.08, 0.02, 0.06, 0.28, 0.135, 0), GOLD]], (m, t) => (m.scale.y = 0.45 + 0.55 * swing(t, 4))).position.set(bx, 0.59, z);
    c.add(beam([bx - 0.25, 0.62, z], [ax + 0.35, 0.56, z], 0.035), IRON);
    c.solid(bx, z, 0.55, 0.45, 0.8);
  },
  // The Cutting Lab: the cutting wheel turning on its bench, a diamond in the clamp turning facet to facet against it,
  // the lens lamp over it
  lab(c) {
    const { x, z } = c.Z, bw = Math.min(1.6, c.Z.w - 0.2), wx = x - 0.35;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(box(0.06, 0.82, 0.06, x + sx * (bw / 2 - 0.06), 0.41, z + sz * 0.24), DARK);
    c.add(box(bw, 0.08, 0.6, x, 0.86, z), WOOD), c.add(box(bw - 0.1, 0.03, 0.5, x, 0.2, z), shade(WOOD, 0.85));
    c.add(box(0.36, 0.3, 0.3, wx, 1.05, z - 0.12), IRON);
    const wheel = [[strip(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 32).rotateX(Math.PI / 2)), "#8d96a3"], [ring(0.34, 0.02, 0, 0, 0.03, false, 32), GOLD], [ring(0.12, 0.015, 0, 0, 0.03, false, 16), IRON]];
    for (let i = 0; i < 6; i++) wheel.push([box(0.025, 0.2, 0.012, 0, 0.22, 0.03).rotateZ((i * Math.PI) / 3), IRON]);
    c.part(wheel, (m, t) => (m.rotation.z = t * 2.5)).position.set(wx, 1.42, z + 0.06);
    const cx = wx + 0.75;
    c.add(cyl(0.035, 0.035, 0.55, cx, 0.9, z + 0.06, 8), IRON), c.add(beam([cx, 1.42, z + 0.06], [wx + 0.48, 1.42, z + 0.06], 0.04), IRON);
    c.part([[diamond(0.09, 0, 0, 0), CRYSTAL], [gem(0.02, 0, 0.06, 0, 1), ACID]], (m, t) => (m.rotation.x = (Math.floor(t / 3) + Math.min(1, (t % 3) / 0.6)) * (Math.PI / 4)), { glow: true }).position.set(wx + 0.43, 1.42, z + 0.06);
    c.add(cyl(0.02, 0.02, 0.9, x + bw / 2 - 0.12, 0.9, z - 0.2, 6), GOLD), c.add(beam([x + bw / 2 - 0.12, 1.8, z - 0.2], [wx + 0.43, 1.78, z + 0.06], 0.02), GOLD);
    c.add(ring(0.09, 0.012, wx + 0.43, 1.76, z + 0.06, true, 16), GOLD), c.lamp(strip(new THREE.CircleGeometry(0.085, 16).rotateX(Math.PI / 2).translate(wx + 0.43, 1.755, z + 0.06)), CRYSTAL);
    c.solid(x, z, bw + 0.1, 0.65, 1.85);
  },
  // Hero Hall: the hero's statue turning slowly on its plinth, sword raised; banners stirring either side
  hero(c) {
    const { x, z } = c.Z, k = Math.min(1, (c.Hr - 1.0) / 2.05);
    c.add(cyl(0.45, 0.4, 0.5, x, 0, z, 24), STONE), c.add(ring(0.42, 0.03, x, 0.5, z, true, 24), GOLD);
    const B = BRONZE, fig = [[cyl(0.36, 0.36, 0.08, 0, 0, 0, 24), "#7b8794"], [star(8, 0.3, 0.14, 0, 0.081, 0), ACID]];
    fig.push([cyl(0.06, 0.055, 0.5, -0.09, 0.08, 0, 8), B], [cyl(0.06, 0.055, 0.5, 0.09, 0.08, 0, 8), B], [cyl(0.17, 0.21, 0.5, 0, 0.55, 0, 12), B], [ring(0.18, 0.025, 0, 0.66, 0, true, 16), GOLD]);
    fig.push([ball(0.11, 0, 1.17, 0, 12), B], [cyl(0.12, 0.08, 0.1, 0, 1.22, 0, 12), B], [gem(0.03, 0, 1.36, 0, 2.5), ACID]);
    fig.push([beam([-0.2, 1.0, 0], [-0.26, 0.62, 0.04], 0.06), B], [beam([0.2, 1.0, 0], [0.3, 1.4, 0.02], 0.06), B], [beam([0.3, 1.35, 0.02], [0.36, 2.0, 0.02], 0.035), CRYSTAL], [box(0.16, 0.03, 0.05, 0.31, 1.38, 0.02), GOLD]);
    fig.push([strip(new THREE.BoxGeometry(0.36, 0.75, 0.02).rotateX(0.15).translate(0, 0.72, -0.17)), GREEN]);
    const st = c.part(fig, (m, t) => (m.rotation.y = t * 0.25));
    st.position.set(x, 0.5, z), st.scale.setScalar(k);
    c.solid(x, z, 0.95, 0.9, 0.5 + 2 * k);
    for (const s of [-1, 1]) {
      const px = x + s * (c.Z.w / 2 - 0.2), ph = Math.min(2.5, c.Hr - 0.6);
      c.add(cyl(0.03, 0.025, ph, px, 0, z - 0.2, 8), GOLD), c.add(cyl(0.12, 0.12, 0.05, px, 0, z - 0.2, 12), IRON), c.add(box(0.5, 0.03, 0.03, px + s * 0.2, ph - 0.05, z - 0.2), GOLD);
      c.part([[pennantGeo(0.38, 0.9), s < 0 ? ACID : WHITE], [upStar(5, 0.08, 0.035, 0, -0.25, 0.008), s < 0 ? DEEP : GOLD]], (m, t) => (m.rotation.x = Math.sin(t * 0.8 + s) * 0.1)).position.set(px + s * 0.25, ph - 0.07, z - 0.2);
      c.solid(px, z - 0.2, 0.26, 0.26, ph);
    }
  },
  // Summoning Circle: a circle inlaid in the floor (flush: you can walk over it), its runes lit in turn by a light going
  // round; a crystal hovering over it between two obelisks
  heroDrop(c) {
    const { x, z } = c.Z, y = c.floorTop + c.rug + 0.003, R = 0.45;
    c.add(strip(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2).translate(x, y - 0.001, z)), DEEP);
    c.add(strip(new THREE.RingGeometry(R - 0.035, R, 48).rotateX(-Math.PI / 2).translate(x, y, z)), GOLD);
    c.lamp(star(6, R * 0.7, R * 0.35, x, y + 0.001, z), ACID);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.lamp(strip(new THREE.PlaneGeometry(0.07, 0.07).rotateX(-Math.PI / 2).rotateY(a).translate(x + Math.cos(a) * R * 0.85, y + 0.001, z + Math.sin(a) * R * 0.85)), CRYSTAL);
    }
    c.part([[strip(new THREE.RingGeometry(R * 0.76, R * 0.95, 12, 1, 0, Math.PI / 3).rotateX(-Math.PI / 2)), WHITE]], (m, t) => (m.rotation.y = t * 0.6), { glow: true }).position.set(x, y + 0.002, z);
    c.part([[gem(0.2, 0, 0, 0, 2.0), CRYSTAL], [gem(0.05, 0.3, 0, 0, 1.4), ACID], [gem(0.05, -0.3, 0, 0, 1.4), ACID]], (m, t) => {
      m.position.y = 1.6 + Math.sin(t * 0.9) * 0.08;
      m.rotation.y = t * 0.4;
    }, { glow: true }).position.set(x, 1.6, z);
    for (const s of [-1, 1]) {
      const ox = x + s * (R + 0.35);
      c.add(cyl(0.14, 0.06, 1.7, ox, 0, z, 4), STONE), c.add(ring(0.13, 0.02, ox, 0.2, z, true, 4), GOLD), c.lamp(gem(0.07, ox, 1.82, z, 1.8), CRYSTAL);
      c.solid(ox, z, 0.32, 0.32, 1.85);
    }
  },
  // The Blacksmith: the anvil with a hammer tapping the bar glowing on it, the recipe book open on its stand, the quench
  // tub steaming
  craft(c) {
    const { x, z } = c.Z, ax = x - c.Z.w / 4, qx = x + c.Z.w / 2 - 0.35;
    anvil(c, ax, z + 0.05);
    c.lamp(box(0.28, 0.03, 0.07, ax + 0.05, 0.675, z + 0.05), HOT);
    // the hearth behind the anvil: its coals aglow, its hood and chimney going up to the cornice
    const hz = z - 0.38, H = Math.min(2.7, c.Z.h);
    c.add(box(0.8, 0.7, 0.34, ax, 0.35, hz), "#8a5a44"), c.add(box(0.84, 0.05, 0.38, ax, 0.71, hz), STONE), c.lamp(box(0.6, 0.04, 0.24, ax, 0.74, hz), HOT);
    c.add(strip(new THREE.CylinderGeometry(0.16, 0.52, 0.6, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.55).translate(ax, 1.5, hz)), IRON);
    c.add(box(0.28, H - 1.78, 0.2, ax, 1.78 + (H - 1.78) / 2, hz), "#8a5a44"), c.add(box(0.34, 0.07, 0.26, ax, H, hz), GOLD), c.lamp(gem(0.06, ax, H + 0.12, hz, 1.6), ACID);
    for (const y of [1.0, 1.25]) c.add(box(0.86, 0.04, 0.02, ax, y, hz + 0.18), IRON);
    c.solid(ax, hz, 0.84, 0.38, 0.8);
    c.part([[box(0.42, 0.03, 0.03, -0.21, 0, 0), WOOD], [box(0.08, 0.16, 0.1, -0.42, 0, 0), IRON]], (m, t) => (m.rotation.z = -0.7 * Math.max(0, Math.sin(t * 1.6)) ** 4)).position.set(ax + 0.47, 0.77, z + 0.05);
    c.add(cyl(0.3, 0.32, 0.55, qx, 0, z, 16), WOOD), c.add(ring(0.31, 0.018, qx, 0.12, z, true, 18), IRON), c.add(ring(0.32, 0.018, qx, 0.45, z, true, 18), IRON);
    c.lamp(strip(new THREE.CircleGeometry(0.28, 20).rotateX(-Math.PI / 2).translate(qx, 0.53, z)), WATER);
    c.add(beam([qx - 0.2, 0, z + 0.3], [qx - 0.12, 0.85, z + 0.05], 0.025), IRON), c.add(beam([qx - 0.14, 0, z + 0.32], [qx - 0.08, 0.85, z + 0.06], 0.025), IRON);
    puffs(c, qx + 0.05, 0.6, z, WHITE, 3.2, 0.5, 0.05);
    c.solid(qx, z, 0.66, 0.66, 0.6);
    if (c.Z.w < 2.2) return;
    const bx = (ax + 0.45 + qx - 0.35) / 2, bz = z - 0.2;
    c.add(cyl(0.05, 0.05, 1.05, bx, 0, bz, 8), DARK), c.add(cyl(0.18, 0.2, 0.05, bx, 0, bz, 12), STONE);
    c.add(strip(new THREE.BoxGeometry(0.5, 0.04, 0.32).rotateX(0.45).translate(bx, 1.1, bz)), WOOD);
    for (const s of [-1, 1]) c.add(strip(new THREE.BoxGeometry(0.22, 0.02, 0.28).rotateZ(s * -0.1).rotateX(0.45).translate(bx + s * 0.12, 1.14, bz)), "#f3ead2");
    c.add(strip(new THREE.BoxGeometry(0.1, 0.004, 0.1).rotateX(0.45).translate(bx - 0.12, 1.16, bz)), ACID);
    c.solid(bx, bz, 0.5, 0.4, 1.2);
  },

  // --- arcade ------------------------------------------------------------------------------------------------------
  // Just Spin It Arcade: a giant slot machine, its crystal reels spinning and stopping, coins dropping into its tray
  arcade(c) {
    const { x, z } = c.Z, w = 1.1, H = Math.min(2.5, c.Z.h), sz = z - 0.1, ry = Math.min(1.55, H - 0.75);
    c.add(box(w, H - 0.3, 0.6, x, (H - 0.3) / 2, sz), DARK);
    for (const s of [-1, 1]) c.add(box(0.05, H - 0.3, 0.62, x + (s * w) / 2, (H - 0.3) / 2, sz), GOLD);
    c.add(strip(new THREE.CylinderGeometry(w / 2, w / 2, 0.5, 20, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, H - 0.3, sz)), DARK);
    c.add(strip(new THREE.TorusGeometry(w / 2, 0.025, 6, 20, Math.PI).translate(x, H - 0.3, sz + 0.26)), GOLD), c.lamp(upStar(5, 0.16, 0.07, x, H - 0.08, sz + 0.27), ACID);
    c.add(box(w - 0.16, 0.48, 0.03, x, ry, sz + 0.3), GOLD), c.add(box(w - 0.26, 0.38, 0.03, x, ry, sz + 0.305), INK);
    for (let i = 0; i < 10; i++) c.lamp(ball(0.025, x - w / 2 + 0.11 + (i * (w - 0.22)) / 9, ry + 0.3, sz + 0.31, 6), i % 2 ? ACID : CRYSTAL);
    const reel = (dx) => {
      const p = [[strip(new THREE.CylinderGeometry(0.15, 0.15, 0.24, 16).rotateZ(Math.PI / 2).translate(dx, 0, 0)), WHITE]];
      for (let k = 0; k < 6; k++) p.push([strip(new THREE.BoxGeometry(0.12, 0.09, 0.012).translate(0, 0, 0.155).rotateX((-k * Math.PI) / 3).translate(dx, 0, 0)), [ACID, COIN, CRYSTAL, MINT, ACID, PINK][k]]);
      return p;
    };
    const spin = (steps) => (m, t) => (m.rotation.x = (Math.floor(t / 6) * steps + Math.min(1, cycle(t, 6) / 0.3) ** 0.5 * steps) * (Math.PI / 3));
    c.part([...reel(-0.28), ...reel(0.28)], spin(4)).position.set(x, ry, sz + 0.24);
    c.part(reel(0), spin(5)).position.set(x, ry, sz + 0.24);
    c.add(box(w - 0.3, 0.06, 0.25, x, 0.75, sz + 0.38), GOLD), c.add(box(0.3, 0.12, 0.04, x, 0.92, sz + 0.31), INK);
    for (let i = 0; i < 7; i++) c.add(coinGeo(x - 0.24 + i * 0.08, 0.79 + (i % 2) * 0.015, sz + 0.38 + (i % 3) * 0.04 - 0.04), COIN);
    c.part([[strip(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 14).rotateX(Math.PI / 2)), COIN]], (m, t) => {
      const u = cycle(t, 2.2);
      m.position.y = 0.92 - Math.min(1, u * 2.5) * 0.12;
      m.visible = u < 0.4;
    }).position.set(x, 0.92, sz + 0.36);
    c.add(beam([x + w / 2 + 0.03, 1.1, sz], [x + w / 2 + 0.12, 1.65, sz], 0.035), GOLD), c.lamp(ball(0.06, x + w / 2 + 0.12, 1.68, sz, 10), ACID);
    c.solid(x, sz, w + 0.3, 0.75, H);
  },
  // Ghost Gallery: three portraits on a panelled screen, a ghost slipping out from behind the middle one and back; a
  // velvet curtain stirring at its side
  ghosts(c) {
    const { x, z } = c.Z, w = Math.min(2.2, c.Z.w - 0.6), fz = z - 0.32, n = 3;
    c.add(box(w, 2.3, 0.06, x, 1.15, fz - 0.06), "#26302a"), c.add(box(w + 0.08, 0.06, 0.1, x, 2.3, fz - 0.06), GOLD);
    let mid = null;
    for (let i = 0; i < n; i++) {
      const px = x - w / 2 + (w * (i + 0.5)) / n, py = 1.55 + (i === 1 ? 0.12 : 0);
      c.add(box(0.5, 0.66, 0.05, px, py, fz + 0.12), GOLD), c.add(box(0.4, 0.56, 0.012, px, py, fz + 0.15), ["#2f3b4a", DEEP, "#3a3346"][i]);
      c.add(strip(new THREE.CircleGeometry(0.09, 16).scale(0.8, 1, 1).translate(px, py + 0.08, fz + 0.158)), "#d9d3c2"), c.add(box(0.26, 0.14, 0.01, px, py - 0.16, fz + 0.158), ["#46566a", GREEN, "#5a4f6a"][i]);
      for (const s of [-1, 1]) c.add(box(0.03, 0.03, 0.12, px + s * 0.2, py, fz + 0.06), GOLD);
      if (i === 1) mid = [px, py];
    }
    const gh = [[strip(new THREE.SphereGeometry(0.15, 14, 10).scale(1, 1, 0.4).translate(0, 0.1, 0)), WHITE], [strip(new THREE.ConeGeometry(0.16, 0.32, 14).scale(1, 1, 0.4).translate(0, -0.08, 0)), WHITE], [ball(0.025, -0.05, 0.13, 0.065, 6), INK], [ball(0.025, 0.05, 0.13, 0.065, 6), INK]];
    c.part(gh, (m, t) => {
      m.position.x = mid[0] + 0.36 * swing(t, 8);
      m.position.y = mid[1] + 0.04 * Math.sin(t * 1.4);
    }, { glow: true }).position.set(mid[0], mid[1], fz + 0.03);
    const folds = [];
    for (let i = 0; i < 4; i++) folds.push([cyl(0.07, 0.09, 2.2, i * 0.12, 0, 0, 8), i % 2 ? DEEP : GREEN]);
    c.part(folds, (m, t) => (m.rotation.z = Math.sin(t * 0.7) * 0.015)).position.set(x - w / 2 - 0.05, 0, fz + 0.05);
    c.add(box(0.6, 0.04, 0.06, x - w / 2 + 0.12, 2.22, fz + 0.05), GOLD);
    c.solid(x - 0.1, fz + 0.02, w + 0.3, 0.4, 2.35);
  },

  // --- market ------------------------------------------------------------------------------------------------------
  // Send Marketplace: the market clock on its tall post, its minute hand going round; a stall under its striped
  // awning, the awning stirring, its price board flipping
  market(c) {
    const { x, z } = c.Z, cx = x - c.Z.w / 4 - 0.05, H = Math.min(2.6, c.Z.h), cy = H - 0.25;
    c.add(cyl(0.06, 0.05, cy - 0.3, cx, 0, z, 10), IRON), c.add(cyl(0.2, 0.22, 0.06, cx, 0, z, 14), GOLD);
    c.add(strip(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 32).rotateX(Math.PI / 2).translate(cx, cy, z)), GOLD);
    c.lamp(strip(new THREE.CircleGeometry(0.29, 32).translate(cx, cy, z + 0.055)), CRYSTAL);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      c.add(beam([cx + Math.cos(a) * 0.22, cy + Math.sin(a) * 0.22, z + 0.06], [cx + Math.cos(a) * 0.27, cy + Math.sin(a) * 0.27, z + 0.06], k % 3 ? 0.012 : 0.022), INK);
    }
    c.add(beam([cx, cy, z + 0.065], [cx + 0.09, cy + 0.11, z + 0.065], 0.025), INK), c.lamp(gem(0.08, cx, cy + 0.44, z, 1.8), CRYSTAL);
    c.part([[box(0.018, 0.24, 0.01, 0, 0.11, 0), INK], [ball(0.022, 0, 0, 0, 8), GOLD]], (m, t) => (m.rotation.z = -t * 0.1)).position.set(cx, cy, z + 0.072);
    const sw = Math.min(1.1, c.Z.w / 2 - 0.15), sx = x + c.Z.w / 2 - sw / 2 - 0.05;
    c.add(box(sw, 0.85, 0.45, sx, 0.425, z + 0.12), WOOD), c.add(box(sw + 0.06, 0.04, 0.5, sx, 0.87, z + 0.12), GOLD);
    for (let i = 0; i < 3; i++) c.add(box(0.22, 0.16, 0.2, sx - sw / 2 + 0.2 + i * ((sw - 0.4) / 2), 0.97, z + 0.12), [ACID, WHITE, COIN][i]);
    for (const s of [-1, 1]) c.add(cyl(0.025, 0.025, 1.25, sx + s * (sw / 2 - 0.03), 0.89, z - 0.06, 6), WOOD);
    c.add(box(sw, 0.36, 0.04, sx, 1.55, z - 0.06), INK);
    flipTiles(c, sx, 1.55, z - 0.03, Math.max(2, Math.min(4, Math.floor(sw / 0.22))), 5);
    const aw = [];
    for (let i = 0; i < 6; i++) aw.push([strip(new THREE.BoxGeometry(sw / 6, 0.02, 0.5).translate(-sw / 2 + (sw * (i + 0.5)) / 6, 0, 0.25).rotateX(0.35)), i % 2 ? WHITE : ACID]);
    for (let i = 0; i < 6; i++) aw.push([ball(0.035, -sw / 2 + (sw * (i + 0.5)) / 6, -0.17, 0.48, 6), i % 2 ? ACID : WHITE]);
    c.part(aw, (m, t) => (m.rotation.x = 0.04 * Math.sin(t * 1.7))).position.set(sx, 2.12, z - 0.08);
    c.solid(cx, z, 0.5, 0.45, cy), c.solid(sx, z + 0.06, sw + 0.1, 0.6, 2.15);
  },
  // Riverside Market: two pools inlaid in the floor (flush), the balance over them tipping back and forth; the water
  // wheel turning in one
  amm(c) {
    const { x, z } = c.Z, y = c.floorTop + c.rug + 0.003, px = c.Z.w / 4, pr = Math.min(0.4, px - 0.08);
    for (const s of [-1, 1]) {
      c.lamp(strip(new THREE.CircleGeometry(pr, 28).rotateX(-Math.PI / 2).translate(x + s * px, y, z)), s < 0 ? WATER : MINT);
      c.add(strip(new THREE.RingGeometry(pr, pr + 0.05, 28).rotateX(-Math.PI / 2).translate(x + s * px, y, z)), STONE);
    }
    c.add(cyl(0.05, 0.04, 1.9, x, 0, z - 0.3, 10), GOLD), c.add(cyl(0.16, 0.18, 0.05, x, 0, z - 0.3, 12), STONE), c.lamp(gem(0.06, x, 2.0, z - 0.3, 1.6), CRYSTAL);
    const bal = [[box(2 * px, 0.04, 0.04, 0, 0, 0), GOLD]];
    for (const s of [-1, 1]) {
      for (const q of [-1, 1]) bal.push([beam([s * px, 0, 0], [s * px + q * 0.14, -0.5, 0], 0.01), GOLD]);
      bal.push([cyl(0.18, 0.2, 0.035, s * px, -0.52, 0, 16), GOLD], [coinGeo(s * px - 0.04, -0.47, 0, 0.06), COIN]);
    }
    c.part(bal, (m, t) => (m.rotation.z = Math.sin(t * 0.6) * 0.1)).position.set(x, 1.9, z - 0.3);
    const wr = Math.min(0.4, pr), wh = [[ring(wr, 0.025, 0, 0, 0, false, 24).rotateY(Math.PI / 2), WOOD], [ring(wr * 0.3, 0.02, 0, 0, 0, false, 12).rotateY(Math.PI / 2), IRON]];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      wh.push([beam([0, 0, 0], [0, Math.sin(a) * wr, Math.cos(a) * wr], 0.025), WOOD], [strip(new THREE.BoxGeometry(0.2, 0.02, 0.12).translate(0, 0, wr).rotateX(-a)), WOOD]);
    }
    c.part(wh, (m, t) => (m.rotation.x = t * 0.5)).position.set(x + px, wr * 0.65, z);
    for (const q of [-1, 1]) c.add(beam([x + px + q * 0.14, 0, z - 0.1], [x + px + q * 0.14, wr * 0.65, z], 0.04), WOOD);
    c.solid(x, z - 0.3, 0.3, 0.3, 2.0), c.solid(x + px, z, 0.4, 2 * wr, wr * 1.65);
  },
  // Route Finder: the route map on its slanted stand, a light tracing the best route across it; the compass beside it
  // swinging
  aggregator(c) {
    const { x, z } = c.Z, mw = Math.min(1.5, c.Z.w - 0.9), md = 0.8, th = 0.9, C = [x - 0.2, 1.35, z - 0.05];
    const P = (lx, lz, up = 0) => [C[0] + lx, C[1] - lz * Math.sin(th) + up * Math.cos(th), C[2] + lz * Math.cos(th) + up * Math.sin(th)];
    const flat = (g) => g.rotateX(th).translate(...C);
    for (const s of [-1, 1]) c.add(beam([C[0] + s * (mw / 2 - 0.1), 0, z - 0.2], [C[0] + s * (mw / 2 - 0.1), 1.3, z - 0.05], 0.05), DARK);
    c.add(flat(box(mw + 0.1, 0.05, md + 0.1, 0, -0.03, 0)), GOLD), c.add(flat(box(mw, 0.02, md, 0, 0, 0)), DEEP);
    const routes = [
      [[-0.6, 0.3], [-0.3, 0.1], [0, 0.15], [0.3, -0.1], [0.6, -0.3]],
      [[-0.6, 0.3], [-0.35, 0.3], [-0.1, 0.05], [0.2, 0.2], [0.6, -0.3]],
      [[-0.6, 0.3], [-0.4, -0.05], [0.0, -0.25], [0.35, -0.2], [0.6, -0.3]],
    ].map((r) => r.map(([a, b]) => [(a * mw) / 1.4, (b * md) / 0.8]));
    routes.forEach((r, j) => {
      for (let i = 0; i < r.length - 1; i++) {
        const [a, b] = [r[i], r[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        c.add(flat(box(len, 0.008, 0.025, (a[0] + b[0]) / 2, 0.012, (a[1] + b[1]) / 2, -Math.atan2(b[1] - a[1], b[0] - a[0]))), [ACID, WHITE, GOLD][j]);
      }
      for (const p of r.slice(1, -1)) c.lamp(flat(cyl(0.03, 0.03, 0.02, p[0], 0.01, p[1], 10)), CRYSTAL);
    });
    for (const p of [routes[0][0], routes[0][routes[0].length - 1]]) c.lamp(flat(cyl(0.05, 0.05, 0.025, p[0], 0.01, p[1], 12)), ACID);
    const best = routes[0];
    c.part([[ball(0.04, 0, 0, 0, 10), ACID]], (m, t) => {
      const u = cycle(t, 6) * (best.length - 1), i = Math.min(best.length - 2, Math.floor(u)), f = u - i;
      m.position.set(...P(best[i][0] + (best[i + 1][0] - best[i][0]) * f, best[i][1] + (best[i + 1][1] - best[i][1]) * f, 0.04));
    }, { glow: true }).position.set(...P(0, 0, 0.04));
    const kx = x + c.Z.w / 2 - 0.35;
    c.add(cyl(0.06, 0.05, 1.0, kx, 0, z, 8), DARK), c.add(cyl(0.18, 0.2, 0.05, kx, 0, z, 12), STONE), c.add(cyl(0.2, 0.2, 0.04, kx, 1.0, z, 20), GOLD);
    c.add(star(8, 0.16, 0.05, kx, 1.042, z), WHITE), c.add(ring(0.19, 0.012, kx, 1.045, z, true, 24), INK);
    c.part([[strip(new THREE.ConeGeometry(0.025, 0.15, 6).rotateX(Math.PI / 2).translate(0, 0, -0.075)), ACID], [strip(new THREE.ConeGeometry(0.025, 0.15, 6).rotateX(-Math.PI / 2).translate(0, 0, 0.075)), WHITE], [ball(0.018, 0, 0, 0, 8), GOLD]], (m, t) => (m.rotation.y = 0.4 * Math.sin(t * 0.5) + 0.15 * Math.sin(t * 1.3))).position.set(kx, 1.07, z);
    c.solid(C[0], z - 0.1, mw + 0.15, 0.7, 1.75), c.solid(kx, z, 0.45, 0.45, 1.1);
  },
  // The Fee Mill: the millstone turning on its base under the hopper of fees, coins trickling down the chutes into the
  // bins either side
  feeRouter(c) {
    const { x, z } = c.Z, r = Math.max(0.25, Math.min(0.45, c.Z.w / 2 - 0.55)), my = 0.85, bxo = c.Z.w / 2 - 0.22;
    c.add(cyl(r + 0.04, r, my - 0.2, x, 0, z, 20), STONE), c.add(ring(r + 0.02, 0.03, x, my - 0.2, z, true, 24), GOLD);
    const ms = [[cyl(r, r, 0.2, 0, 0, 0, 24), "#a8a29a"], [ring(0.06, 0.02, 0, 0.2, 0, true, 10), IRON]];
    for (let i = 0; i < 8; i++) ms.push([box(r * 0.8, 0.008, 0.02, r * 0.5, 0.201, 0).rotateY((i * Math.PI) / 4), "#6f6a62"]);
    c.part(ms, (m, t) => (m.rotation.y = t * 0.4)).position.set(x, my - 0.2, z);
    for (const s of [-1, 1]) c.add(box(0.07, my + 0.6, 0.07, x + s * (r + 0.1), (my + 0.6) / 2, z - 0.15), WOOD);
    c.add(box(2 * r + 0.27, 0.07, 0.07, x, my + 0.6, z - 0.15), WOOD), c.add(box(0.07, 0.07, 0.2, x, my + 0.6, z - 0.06), WOOD);
    c.add(strip(new THREE.ConeGeometry(0.28, 0.35, 12).rotateX(Math.PI).translate(x, my + 0.75, z)), WOOD), c.add(ring(0.28, 0.02, x, my + 0.92, z, true, 16), GOLD);
    for (let i = 0; i < 6; i++) c.add(coinGeo(x + Math.cos(i * 2.2) * 0.14, my + 0.92 + (i % 2) * 0.015, z + Math.sin(i * 2.2) * 0.12), COIN);
    for (const s of [-1, 1]) {
      const a = [x + s * r, 0.55, z], b = [x + s * bxo, 0.32, z];
      c.add(beam(a, b, 0.07), "#7b8794");
      c.add(box(0.36, 0.3, 0.36, b[0], 0.15, z), WOOD), c.add(box(0.38, 0.03, 0.38, b[0], 0.3, z), [ACID, WHITE][s > 0 ? 1 : 0]);
      for (let i = 0; i < 4; i++) c.add(coinGeo(b[0] - 0.08 + i * 0.05, 0.33 + (i % 2) * 0.012, z), COIN);
      c.part([[strip(new THREE.CylinderGeometry(0.05, 0.05, 0.015, 12)), COIN]], (m, t) => {
        const u = cycle(t, 2.6 + s * 0.3);
        m.position.set(a[0] + (b[0] - a[0]) * u, a[1] + 0.05 + (b[1] - a[1]) * u, z);
        m.visible = u < 0.95;
      }).position.set(...a);
      c.solid(b[0], z, 0.4, 0.4, 0.35);
    }
    c.lamp(box(0.3, 0.06, 0.02, x, my - 0.45, z + r + 0.045), ACID);
    c.solid(x, z, 2 * r + 0.1, 2 * r + 0.1, my + 1.0);
  },
  // Meme Market: the sticker press stamping a sticker; framed memes on their board, two of them tilting
  memes(c) {
    const { x, z } = c.Z, px = x - c.Z.w / 4, fx = x + c.Z.w / 4;
    c.add(box(0.7, 0.8, 0.55, px, 0.4, z), DARK), c.add(box(0.74, 0.04, 0.59, px, 0.82, z), GOLD);
    for (const s of [-1, 1]) c.add(box(0.08, 0.95, 0.1, px + s * 0.26, 1.3, z), IRON);
    c.add(box(0.62, 0.14, 0.16, px, 1.82, z), IRON), c.add(box(0.3, 0.04, 0.3, px, 0.86, z), WHITE);
    c.add(cyl(0.1, 0.1, 0.006, px, 0.88, z, 20), ACID), c.add(ball(0.015, px - 0.03, 0.9, z + 0.02, 6), INK), c.add(ball(0.015, px + 0.03, 0.9, z + 0.02, 6), INK);
    c.part([[cyl(0.035, 0.035, 0.5, 0, 0, 0, 10), "#9aa3ad"], [box(0.26, 0.08, 0.26, 0, -0.04, 0), IRON], [beam([0, 0.4, 0], [0.3, 0.55, 0], 0.03), GOLD], [ball(0.04, 0.3, 0.55, 0, 8), ACID]], (m, t) => {
      const u = cycle(t, 3.2);
      m.position.y = 0.97 + 0.25 * (u < 0.15 ? 1 - u / 0.15 : u < 0.3 ? (u - 0.15) / 0.15 : 1);
    }).position.set(px, 1.22, z);
    const bz = z - 0.2, bw = Math.min(1.0, c.Z.w / 2 - 0.1);
    for (const s of [-1, 1]) c.add(box(0.06, 2.2, 0.06, fx + s * (bw / 2 - 0.03), 1.1, bz), WOOD);
    c.add(box(bw, 1.2, 0.04, fx, 1.5, bz - 0.02), "#26302a");
    const art = (i) => {
      const a = [[box(0.34, 0.34, 0.04, 0, 0, 0), GOLD], [box(0.28, 0.28, 0.012, 0, 0, 0.022), [DEEP, INK, "#2f3b4a"][i]]];
      if (i === 0) a.push([strip(new THREE.CircleGeometry(0.09, 16).translate(0, 0.01, 0.03)), ACID], [ball(0.012, -0.03, 0.03, 0.032, 6), INK], [ball(0.012, 0.03, 0.03, 0.032, 6), INK], [strip(new THREE.TorusGeometry(0.04, 0.008, 4, 10, Math.PI).rotateZ(Math.PI).translate(0, -0.01, 0.032)), INK]);
      if (i === 1) a.push([strip(new THREE.ConeGeometry(0.04, 0.1, 10).translate(0, 0.06, 0.03)), ACID], [cyl(0.04, 0.04, 0.1, 0, -0.06, 0.03, 10), WHITE]);
      if (i === 2) a.push([diamond(0.08, 0, 0.02, 0.03), CRYSTAL]);
      return a;
    };
    const spots = [[-bw / 4 - 0.02, 1.85], [bw / 4 + 0.02, 1.7], [0, 1.25]];
    spots.forEach(([dx, dy], i) => {
      if (i === 2) for (const [g, col] of art(i)) c.add(g.translate(fx + dx, dy, bz + 0.02), col);
      else c.part(art(i), (m, t) => (m.rotation.z = Math.sin(t * 0.7 + i * 2) * 0.08)).position.set(fx + dx, dy, bz + 0.02);
    });
    c.solid(px, z, 0.78, 0.6, 1.9), c.solid(fx, bz, bw + 0.1, 0.2, 2.2);
  },
  // NFT Gallery: a pack hovering and turning over its pedestal; a spotlight sweeping, its pool of light going over
  // the floor in front
  drop(c) {
    const { x, z } = c.Z, y = c.floorTop + c.rug + 0.004, lx = x - c.Z.w / 2 + 0.25;
    plinth(c, 0.6, 0.5, 1.0, WHITE);
    c.part([[box(0.34, 0.48, 0.08, 0, 0, 0), WHITE], [box(0.35, 0.1, 0.085, 0, -0.1, 0), ACID], [upStar(5, 0.08, 0.035, 0, 0.08, 0.043), GOLD], [gem(0.03, 0.17, 0.24, 0, 1.4), CRYSTAL], [gem(0.03, -0.17, 0.24, 0, 1.4), CRYSTAL]], (m, t) => {
      m.position.y = 1.55 + Math.sin(t) * 0.05;
      m.rotation.y = t * 0.6;
    }, { glow: true }).position.set(x, 1.55, z);
    c.add(cyl(0.03, 0.025, 2.2, lx, 0, z - 0.25, 8), IRON), c.add(cyl(0.14, 0.14, 0.05, lx, 0, z - 0.25, 12), IRON);
    const sweep = (t) => Math.sin(t * 0.45);
    const head = c.part([[strip(new THREE.CylinderGeometry(0.07, 0.11, 0.22, 14).rotateX(Math.PI / 2).translate(0, 0, 0.1)), "#2f3640"], [strip(new THREE.CircleGeometry(0.1, 14).translate(0, 0, 0.212)), "#fffbe0"], [ring(0.11, 0.012, 0, 0, 0.21, false, 14), GOLD]], (m, t) => {
      m.rotation.y = 0.65 + 0.35 * sweep(t);
      m.rotation.x = 0.85;
    });
    head.rotation.order = "YXZ", head.position.set(lx, 2.22, z - 0.25);
    c.part([[strip(new THREE.CircleGeometry(0.27, 24).rotateX(-Math.PI / 2)), "#fffbe0"]], (m, t) => (m.position.x = x + 0.35 * sweep(t)), { glow: true }).position.set(x, y, z + 0.33);
    c.solid(lx, z - 0.25, 0.3, 0.3, 2.25);
  },
  // Rocket Pad: a rocket climbing its curve (price up as it's bought) and sliding back; the gauge's needle following
  curve(c) {
    const { x, z } = c.Z, w = Math.min(1.9, c.Z.w - 0.7), x0 = x - 0.2 - w / 2, y0 = 1.0, rise = Math.max(0.5, Math.min(1.2, c.Z.h - 1.25)), cz = z - 0.12;
    const f = (u) => [x0 + u * w, y0 + rise * u * u];
    c.add(box(w + 0.2, rise + 0.45, 0.04, x0 + w / 2, y0 + rise / 2, cz - 0.1), INK);
    for (let i = 1; i < 4; i++) c.add(box(w + 0.1, 0.008, 0.01, x0 + w / 2, y0 - 0.1 + (i * (rise + 0.3)) / 4, cz - 0.075), DEEP), c.add(box(0.008, rise + 0.35, 0.01, x0 + (i * w) / 4, y0 + rise / 2, cz - 0.075), DEEP);
    for (let i = 0; i < 16; i++) c.add(beam([...f(i / 16), cz], [...f((i + 1) / 16), cz], 0.04), GOLD);
    for (const u of [0, 0.5, 1]) c.add(beam([f(u)[0], 0, cz], [f(u)[0], f(u)[1], cz], 0.05), IRON);
    const ro = [[cyl(0.06, 0.06, 0.24, 0, -0.12, 0, 12), WHITE], [strip(new THREE.ConeGeometry(0.06, 0.12, 12).translate(0, 0.18, 0)), ACID], [box(0.16, 0.06, 0.012, 0, -0.1, 0), DEEP], [box(0.012, 0.06, 0.16, 0, -0.1, 0), DEEP]];
    const climb = (t) => 0.12 + 0.82 * swing(t, 9);
    c.part(ro.map(([g, col]) => [g.rotateZ(-Math.PI / 2), col]), (m, t) => {
      const u = climb(t), [px, py] = f(u);
      m.position.set(px, py + 0.09, cz + 0.02);
      m.rotation.z = Math.atan2(2 * rise * u, w);
    }).position.set(...f(0.12), cz + 0.02);
    const gx = x + c.Z.w / 2 - 0.3, gy = 1.5;
    c.add(cyl(0.05, 0.04, gy - 0.25, gx, 0, z, 8), DARK), c.add(cyl(0.16, 0.18, 0.05, gx, 0, z, 12), STONE);
    c.lamp(strip(new THREE.CircleGeometry(0.22, 24).translate(gx, gy, z + 0.03)), CRYSTAL), c.add(ring(0.23, 0.02, gx, gy, z + 0.035, false, 24), GOLD);
    c.add(strip(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 24).rotateX(Math.PI / 2).translate(gx, gy, z)), IRON);
    c.part([[box(0.018, 0.17, 0.01, 0, 0.075, 0), INK], [ball(0.02, 0, 0, 0.005, 8), GOLD]], (m, t) => (m.rotation.z = 1.0 - 2.0 * climb(t))).position.set(gx, gy, z + 0.045);
    c.solid(x0 + w / 2, cz - 0.05, w + 0.25, 0.25, y0 + rise + 0.25), c.solid(gx, z, 0.5, 0.4, gy + 0.25);
  },
  // General Store: potion shelves across the back, a big flask bubbling at the front; the till's drawer sliding out and
  // back; a barrel by it
  shop(c) {
    const { x, z } = c.Z, w = Math.min(2.2, c.Z.w - 0.4), sz = z - 0.28, H = Math.min(2.4, c.Z.h), tx = x + w / 2 - 0.3;
    c.add(box(w, H, 0.04, x, H / 2, sz - 0.13), shade(WOOD, 0.85));
    for (const s of [-1, 1]) c.add(box(0.06, H, 0.3, x + s * (w / 2 - 0.03), H / 2, sz), WOOD);
    const cols = [ACID, CRYSTAL, MINT, WHITE, ACID, "#9fe0ff", CRYSTAL];
    for (let j = 0, y = 0.9; y < H - 0.25; y += 0.48, j++) {
      c.add(box(w - 0.1, 0.035, 0.3, x, y, sz), shade(WOOD, 1.1));
      for (let k = 0, bx = x - w / 2 + 0.14; bx < x + w / 2 - 0.12; k++, bx += 0.15) {
        const h = 0.12 + ((k + j) % 3) * 0.04, col = (k * 3 + j) % 11 === 5 ? PINK : cols[(k + j * 2) % cols.length];
        c.add(cyl(0.045, 0.045, h, bx, y + 0.018, sz, 8), col), c.add(ball(0.04, bx, y + 0.018 + h, sz, 8), col), c.add(cyl(0.015, 0.015, 0.05, bx, y + 0.05 + h, sz, 6), WOOD);
      }
    }
    const fx = x - w / 2 + 0.35;
    c.add(box(0.4, 0.8, 0.4, fx, 0.4, z + 0.15), DARK), c.add(box(0.44, 0.03, 0.44, fx, 0.815, z + 0.15), GOLD);
    c.lamp(ball(0.17, fx, 1.0, z + 0.15, 14), "#9ff07a"), c.add(cyl(0.05, 0.05, 0.16, fx, 1.13, z + 0.15, 10), GLASS), c.add(ring(0.055, 0.012, fx, 1.29, z + 0.15, true, 10), GOLD);
    puffs(c, fx, 1.3, z + 0.15, ACID, 2.6, 0.35, 0.03);
    c.add(box(0.36, 0.75, 0.34, tx, 0.375, z + 0.2), WOOD);
    c.add(box(0.4, 0.26, 0.3, tx, 0.88, z + 0.15), DARK), c.add(strip(new THREE.BoxGeometry(0.4, 0.04, 0.2).rotateX(0.5).translate(tx, 1.03, z + 0.2)), IRON);
    for (let i = 0; i < 6; i++) c.add(box(0.05, 0.02, 0.05, tx - 0.12 + (i % 3) * 0.12, 1.06 + Math.floor(i / 3) * 0.04, z + 0.2 - Math.floor(i / 3) * 0.05), WHITE);
    c.lamp(box(0.2, 0.08, 0.02, tx, 1.18, z + 0.08), ACID);
    c.part([[box(0.36, 0.08, 0.26, 0, 0, 0), WOOD], [box(0.1, 0.02, 0.02, 0, 0, 0.135), GOLD], [coinGeo(-0.08, 0.045, 0), COIN], [coinGeo(0.06, 0.045, 0.04), COIN]], (m, t) => (m.position.z = z + 0.2 + 0.12 * swing(t, 7))).position.set(tx, 0.7, z + 0.2);
    if (tx - fx > 1.1) barrel(c, (fx + tx) / 2, z + 0.12);
    c.solid(x, sz, w, 0.35, H), c.solid(tx, z + 0.2, 0.5, 0.45, 1.25), c.solid(fx, z + 0.15, 0.45, 0.45, 1.3);
  },
};
