// rooms-civic.js: the civic families' insides (interiors batch 2). The hall family (gatherings, councils, offices) and
// the observatory family (watching, charting, reading) each get a frieze of their own round the walls, and each of their
// buildings a centrepiece behind its counter with two or three slow moving parts tied to what it does. The pieces and
// the rules (one merged mesh per room, a mesh per moving part, reduced motion) are rooms-kit.js's.
//   import { CIVIC_FAMILY, CIVIC_CENTRE } from "./rooms-civic.js";   (rooms-in.js merges them with the kit's)
import * as THREE from "three";
import {
  ACID, COIN, CRYSTAL, DARK, GLASS, GOLD, IRON, STONE, WHITE, WOOD,
  arrowGeo, at, ball, beam, bellPieces, box, coinGeo, cycle, cyl, feed, flagGeo, frieze, gem, pennantGeo, plinth, ring, shade,
  star, strip, swing, ticker, upStar,
} from "./rooms-kit.js";

const GREEN = "#2a5c34", DEEP = "#1f4a2a", INK = "#141a12", PAPER = "#f3ead2", PINK = "#ff6fb5", SKY = "#bfe9ff";

export const CIVIC_FAMILY = {
  // a frieze of gilt roundels round the walls, a lime star in each, a sprig either side
  hall(c) {
    frieze(c, (x, y, z, ry) => {
      c.add(at(ring(0.15, 0.016, 0, 0, 0, false, 20), x, y, z, ry), GOLD);
      c.lamp(at(upStar(5, 0.09, 0.04, 0, 0, 0.006), x, y, z, ry), ACID);
      for (const s of [-1, 1]) c.add(at(box(0.2, 0.026, 0.012, s * 0.28, 0, 0, 0), x, y, z, ry), GOLD);
    });
  },
  // a frieze of little armillary spheres, and a field of crystal stars on the ceiling turning very slowly round the
  // lantern (the sky going over)
  observatory(c) {
    frieze(c, (x, y, z, ry) => {
      c.add(at(ring(0.14, 0.012, 0, 0, 0, false, 20), x, y, z, ry), GOLD);
      c.add(at(ring(0.14, 0.01, 0, 0, 0, false, 20).rotateY(1.1), x, y, z, ry), GOLD);
      c.lamp(at(gem(0.05, 0, 0, 0.01, 1.2), x, y, z, ry), CRYSTAL);
    });
    const R0 = Math.max(0.55, Math.min(1.5, Math.min(c.W, c.D) * 0.2)) + 0.5, R1 = Math.min(c.W, c.D) / 2 - 0.4;
    if (R1 < R0 + 0.4) return;
    const sky = [];
    for (let i = 0; i < 40; i++) {
      const a = i * 2.39996, rr = R0 + ((i * 0.618034) % 1) * (R1 - R0);
      sky.push([star(4, 0.06 + (i % 3) * 0.03, 0.022, Math.cos(a) * rr, 0, Math.sin(a) * rr).rotateX(Math.PI), i % 5 ? CRYSTAL : ACID]);
    }
    c.part(sky, (m, t) => (m.rotation.y = t * 0.02), { glow: true }).position.set(0, c.Hr - 0.035, 0);
  },
};

export const CIVIC_CENTRE = {
  // --- hall --------------------------------------------------------------------------------------------------------
  // Crown Hall: the crown on its cushion under a gilt canopy, turning slowly; pennants stirring at the canopy's front
  crown(c) {
    const { x, z } = c.Z, H = Math.min(2.5, c.Z.h), pw = 0.55, pd = 0.3;
    plinth(c, 0.7, 0.5, 0.95, DEEP);
    c.add(box(0.5, 0.12, 0.44, x, 1.05, z), GREEN);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.add(ball(0.035, x + sx * 0.25, 1.05, z + sz * 0.22, 8), GOLD);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(cyl(0.035, 0.03, H, x + sx * pw, 0, z + sz * pd, 8), GOLD);
    c.add(box(2 * pw + 0.16, 0.08, 2 * pd + 0.16, x, H, z), GOLD);
    c.add(box(2 * pw + 0.12, 0.2, 0.03, x, H - 0.13, z + pd + 0.07), GREEN);
    for (let i = 0; i < 7; i++) c.add(ball(0.03, x - pw + (i * 2 * pw) / 6, H - 0.25, z + pd + 0.08, 6), GOLD);
    c.lamp(gem(0.09, x, H + 0.18, z, 1.8), CRYSTAL);
    const cr = [[ring(0.17, 0.025, 0, 0, 0, true, 24), GOLD], [ring(0.17, 0.02, 0, 0.13, 0, true, 24), GOLD], [cyl(0.15, 0.12, 0.12, 0, 0, 0, 16), "#3d7a46"], [gem(0.05, 0, 0.3, 0, 1.6), CRYSTAL]];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      cr.push([gem(0.035, Math.cos(a) * 0.17, 0.2, Math.sin(a) * 0.17, 2.2), GOLD], [ball(0.022, Math.cos(a + 0.4) * 0.175, 0.06, Math.sin(a + 0.4) * 0.175, 6), i % 4 ? ACID : PINK]);
    }
    c.part(cr, (m, t) => (m.rotation.y = t * 0.3)).position.set(x, 1.13, z);
    for (const sx of [-1, 1]) c.part([[pennantGeo(0.3, 0.46), sx < 0 ? ACID : WHITE]], (m, t) => (m.rotation.x = Math.sin(t * 0.9 + sx) * 0.12)).position.set(x + sx * pw, H - 0.3, z + pd + 0.08);
    c.solid(x, z, 2 * pw + 0.2, 2 * pd + 0.2, H);
  },
  // The Send Wall: a board of posts going up like a feed; a heart floating up beside it
  wall(c) {
    const { x, z } = c.Z, w = Math.min(2.4, c.Z.w - 0.6), cols = w > 1.8 ? 3 : 2, p = 0.4, y0 = 0.95, bz = z - 0.2, top = y0 + 4 * p;
    for (const s of [-1, 1]) c.add(box(0.1, top + 0.05, 0.12, x + s * (w / 2 + 0.12), (top + 0.05) / 2, bz), GOLD);
    feed(c, { x, y0, z: bz, w, rows: 4, pitch: p, cols, colours: [WHITE, "#e9f7d6", CRYSTAL], period: 5 });
    c.lamp(upStar(5, 0.13, 0.055, x, top - p / 2, bz + 0.07), ACID);
    const heart = [[ball(0.06, -0.045, 0.02, 0, 10), PINK], [ball(0.06, 0.045, 0.02, 0, 10), PINK], [strip(new THREE.ConeGeometry(0.085, 0.13, 12).rotateX(Math.PI).translate(0, -0.06, 0)), PINK]];
    c.part(heart, (m, t) => {
      const u = cycle(t, 6);
      m.position.y = 1.3 + u * 1.0;
      m.scale.setScalar(u < 0.85 ? 1 : Math.max(0.01, (1 - u) / 0.15));
    }, { glow: true }).position.set(x + w / 2 + 0.34, 1.3, bz + 0.15);
    c.solid(x, bz, w + 0.4, 0.3, top + 0.05);
  },
  // Community Halls: a round table with a candle breathing on it, a crystal lantern turning over it
  halls(c) {
    const { x, z } = c.Z, r = Math.min(0.5, c.Z.d / 2 + 0.03), ly = Math.min(c.Hr - 1.0, 2.6);
    c.add(cyl(0.22, 0.12, 0.72, x, 0, z, 12), DARK), c.add(cyl(r, r, 0.06, x, 0.72, z, 28), WOOD), c.add(ring(r, 0.02, x, 0.78, z, true, 28), GOLD);
    c.lamp(star(6, r * 0.55, r * 0.25, x, 0.781, z), ACID);
    c.add(cyl(0.035, 0.035, 0.16, x, 0.78, z, 10), WHITE);
    c.part([[strip(new THREE.ConeGeometry(0.03, 0.09, 8).translate(0, 0.045, 0)), "#ffd36a"]], (m, t) => (m.scale.y = 1 + 0.15 * Math.sin(t * 2.1) * Math.sin(t * 1.3)), { glow: true }).position.set(x, 0.95, z);
    c.add(cyl(0.012, 0.012, c.Hr - ly - 0.3, x, ly + 0.3, z, 6), GOLD);
    const L = [[ring(0.22, 0.02, 0, 0.3, 0, true, 16), IRON], [ring(0.22, 0.02, 0, 0, 0, true, 16), IRON], [cyl(0.2, 0.2, 0.28, 0, 0.01, 0, 8), CRYSTAL], [gem(0.06, 0, -0.1, 0, 1.6), ACID]];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      L.push([beam([Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22], [Math.cos(a) * 0.22, 0.3, Math.sin(a) * 0.22], 0.025), IRON]);
    }
    c.part(L, (m, t) => (m.rotation.y = t * 0.25), { glow: true }).position.set(x, ly, z);
    c.solid(x, z, 2 * r, 2 * r, 0.8);
  },
  // Squad HQ: a strategy table with the crest map turning on it; the squads' flags stirring on their poles behind (a
  // star on both faces of each flag: the right one turns its back to you)
  squads(c) {
    const { x, z } = c.Z, tw = Math.min(1.5, c.Z.w - 0.9), td = 0.7, tz = z + 0.08;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(box(0.07, 0.78, 0.07, x + sx * (tw / 2 - 0.06), 0.39, tz + sz * (td / 2 - 0.06)), DARK);
    c.add(box(tw, 0.06, td, x, 0.8, tz), WOOD), c.add(box(tw - 0.1, 0.012, td - 0.1, x, 0.836, tz), DEEP);
    const M = [[cyl(0.3, 0.3, 0.025, 0, 0, 0, 32), "#16301c"], [ring(0.3, 0.015, 0, 0.025, 0, true, 32), GOLD], [star(5, 0.16, 0.07, 0, 0.027, 0), ACID]];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      M.push([cyl(0.03, 0.012, 0.09, Math.cos(a) * 0.23, 0.025, Math.sin(a) * 0.23, 8), [WHITE, GOLD, ACID][i % 3]]);
    }
    c.part(M, (m, t) => (m.rotation.y = t * 0.15)).position.set(x, 0.842, tz);
    for (const sx of [-1, 1]) {
      const px = x + sx * (tw / 2 + 0.2), ph = 2.05 + (sx > 0 ? 0.15 : 0);
      c.add(cyl(0.03, 0.025, ph, px, 0, z - 0.25, 8), GOLD), c.add(cyl(0.12, 0.12, 0.05, px, 0, z - 0.25, 12), IRON), c.lamp(gem(0.05, px, ph + 0.05, z - 0.25, 1.6), CRYSTAL);
      c.part([[flagGeo(0.55, 0.32), sx < 0 ? ACID : WHITE], [upStar(5, 0.07, 0.03, 0.2, -0.16, 0.008), sx < 0 ? DEEP : GOLD], [upStar(5, 0.07, 0.03, 0, 0, 0).rotateY(Math.PI).translate(0.2, -0.16, -0.008), sx < 0 ? DEEP : GOLD]], (m, t) => (m.rotation.y = (sx > 0 ? Math.PI : 0) + Math.sin(t * 0.8 + sx * 2) * 0.35)).position.set(px, ph - 0.05, z - 0.25);
      c.solid(px, z - 0.25, 0.26, 0.26, ph);
    }
    c.solid(x, tz, tw + 0.1, td + 0.1, 0.9);
  },
  // Moderators' Lodge: a stone fireplace, its fire breathing softly; a gavel tapping on the mantel, the badge board
  // over it
  lodge(c) {
    const { x } = c.Z, fz = c.back + 0.32, fw = Math.min(1.8, c.Z.w - 0.3), ow = 0.86, oh = 0.7, mh = 1.15;
    for (const s of [-1, 1]) c.add(box((fw - ow) / 2, mh, 0.5, x + (s * (fw + ow)) / 4, mh / 2, fz), STONE);
    c.add(box(ow, mh - oh, 0.5, x, oh + (mh - oh) / 2, fz), STONE);
    c.add(box(ow, oh, 0.04, x, oh / 2, fz - 0.23), "#141210");
    for (const s of [-1, 1]) c.add(box(0.06, oh + 0.04, 0.06, x + s * (ow / 2 + 0.03), (oh + 0.04) / 2, fz + 0.25), GOLD);
    c.add(box(ow + 0.12, 0.06, 0.06, x, oh + 0.04, fz + 0.25), GOLD);
    c.add(box(fw + 0.3, 0.1, 0.62, x, mh + 0.05, fz + 0.04), WOOD);
    c.add(box(Math.max(0.8, fw - 0.5), c.Hr - mh - 0.1, 0.4, x, mh + 0.1 + (c.Hr - mh - 0.1) / 2, fz - 0.05), STONE);
    c.add(beam([x - 0.3, 0.1, fz + 0.02], [x + 0.3, 0.14, fz + 0.06], 0.09), "#5a3a22"), c.add(beam([x - 0.25, 0.14, fz + 0.1], [x + 0.28, 0.08, fz - 0.02], 0.08), "#4a2e1a");
    const fl = [];
    for (const [dx, h, col] of [[-0.15, 0.28, "#ffb347"], [0.02, 0.4, "#ffd36a"], [0.17, 0.24, "#ffb347"], [0.06, 0.2, "#fff2b0"]]) fl.push([strip(new THREE.ConeGeometry(0.09, h, 8).translate(dx, h / 2, 0)), col]);
    c.part(fl, (m, t) => {
      m.scale.y = 1 + 0.1 * Math.sin(t * 2.3) + 0.06 * Math.sin(t * 3.7);
      m.scale.x = 1 - 0.04 * Math.sin(t * 2.9);
    }, { glow: true }).position.set(x, 0.16, fz + 0.04);
    c.add(box(0.9, 0.55, 0.04, x, mh + 0.62, fz + 0.17), DARK), c.add(box(0.96, 0.04, 0.05, x, mh + 0.91, fz + 0.18), GOLD), c.add(box(0.96, 0.04, 0.05, x, mh + 0.33, fz + 0.18), GOLD);
    for (let i = 0; i < 6; i++) c.add(upStar(5, 0.07, 0.03, x - 0.3 + (i % 3) * 0.3, mh + 0.5 + Math.floor(i / 3) * 0.24, fz + 0.195), i % 2 ? GOLD : WHITE);
    const gx = x + fw / 2 - 0.12, gy = mh + 0.1;
    c.add(cyl(0.07, 0.07, 0.04, gx - 0.27, gy, fz + 0.18, 14), DARK);
    c.part([[box(0.26, 0.025, 0.025, -0.13, 0, 0), WOOD], [strip(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 10).rotateX(Math.PI / 2).translate(-0.27, 0, 0)), DARK], [ring(0.046, 0.008, -0.27, 0, 0.05, false, 10), GOLD], [ring(0.046, 0.008, -0.27, 0, -0.05, false, 10), GOLD]], (m, t) => (m.rotation.z = -0.6 * Math.max(0, Math.sin(t * 1.3)) ** 6)).position.set(gx, gy + 0.085, fz + 0.18);
    c.solid(x, fz + 0.04, fw + 0.3, 0.62, mh + 0.15);
  },
  // Crossroads Inn: a signpost of arrows turning to the ways in; a kettle steaming on its stove
  referral(c) {
    const { x, z } = c.Z, px = x - c.Z.w / 4, sx2 = x + c.Z.w / 4;
    c.add(cyl(0.07, 0.06, 2.45, px, 0, z, 10), WOOD), c.add(cyl(0.2, 0.22, 0.08, px, 0, z, 12), STONE), c.lamp(gem(0.07, px, 2.53, z, 1.8), CRYSTAL);
    const arms = [[1.75, 0.5, ACID], [2.0, -2.4, WHITE], [2.25, 2.7, GOLD]].map(([y, a, col]) => [arrowGeo(0.5, 0.14).rotateY(a).translate(0, y, 0), col]);
    c.part(arms, (m, t) => (m.rotation.y = Math.sin(t * 0.35) * 0.5)).position.set(px, 0, z);
    c.add(box(0.5, 0.85, 0.45, sx2, 0.425, z), IRON), c.add(box(0.54, 0.04, 0.49, sx2, 0.87, z), GOLD), c.lamp(box(0.3, 0.16, 0.02, sx2, 0.42, z + 0.23), "#ffb347");
    c.add(strip(new THREE.SphereGeometry(0.15, 14, 10).scale(1, 0.75, 1).translate(sx2, 1.0, z)), "#c9874a");
    c.add(beam([sx2 + 0.1, 0.98, z], [sx2 + 0.24, 1.1, z], 0.03), "#c9874a"), c.add(ball(0.03, sx2, 1.13, z, 8), GOLD), c.add(ring(0.1, 0.012, sx2, 1.14, z, false, 14), GOLD);
    c.part([[ball(0.03, 0, 0, 0, 8), WHITE], [ball(0.04, 0.03, 0.08, 0, 8), WHITE], [ball(0.05, -0.02, 0.17, 0, 8), WHITE]], (m, t) => {
      const u = cycle(t, 2.8);
      m.position.y = 1.13 + u * 0.4;
      m.scale.setScalar(0.01 + Math.sin(u * Math.PI));
    }, { glow: true }).position.set(sx2 + 0.26, 1.13, z);
    c.solid(px, z, 0.45, 0.45, 2.5), c.solid(sx2, z, 0.55, 0.5, 1.15);
  },
  // Bounty Billboard: wanted posters on a board under its little roof, two lifting at the corner; a lantern swaying;
  // the reward chest open in front
  bounty(c) {
    const { x, z } = c.Z, w = Math.min(2.0, c.Z.w - 0.6), bz = z - 0.2, y0 = 0.8, y1 = 2.3, n = Math.max(2, Math.floor(w / 0.5));
    for (const s of [-1, 1]) c.add(box(0.09, y1 + 0.1, 0.09, x + s * (w / 2 + 0.05), (y1 + 0.1) / 2, bz), WOOD);
    c.add(box(w, y1 - y0, 0.05, x, (y0 + y1) / 2, bz - 0.02), "#6b4a2e"), c.add(box(w + 0.3, 0.1, 0.2, x, y1 + 0.12, bz), DARK);
    const poster = (px, py, z0) => [[box(0.36, 0.48, 0.01, px, py - 0.24, z0), PAPER], [box(0.18, 0.18, 0.012, px, py - 0.17, z0), INK], [box(0.26, 0.05, 0.012, px, py - 0.38, z0), ACID]];
    let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
      const px = x - w / 2 + (w * (i + 0.5)) / n, py = y0 + 0.62 + j * 0.72;
      if ((i + j) % 3 === 1 && k < 2) {
        const ph = k++;
        c.part(poster(0, 0, 0), (m, t) => (m.rotation.x = -0.14 * (0.5 + 0.5 * Math.sin(t * 1.6 + ph * 2)))).position.set(px, py, bz + 0.012);
      } else for (const [g, col] of poster(px, py, bz + 0.012)) c.add(g, col);
    }
    c.part([[box(0.02, 0.16, 0.02, 0, -0.08, 0), IRON], [cyl(0.09, 0.07, 0.04, 0, -0.2, 0, 10), GOLD], [cyl(0.075, 0.075, 0.16, 0, -0.36, 0, 10), "#ffd36a"], [cyl(0.07, 0.09, 0.04, 0, -0.4, 0, 10), GOLD]], (m, t) => (m.rotation.z = Math.sin(t * 0.9) * 0.14), { glow: true }).position.set(x + w / 2 - 0.1, y1 + 0.06, bz + 0.2);
    const cx = x - w / 4;
    c.add(box(0.6, 0.32, 0.38, cx, 0.16, z + 0.2), "#7a4a2a");
    for (const b of [-0.2, 0.2]) c.add(box(0.05, 0.34, 0.4, cx + b, 0.17, z + 0.2), GOLD);
    for (let i = 0; i < 6; i++) c.add(coinGeo(cx - 0.2 + i * 0.08, 0.33 + (i % 2) * 0.015, z + 0.2 + (i % 3) * 0.06 - 0.06), COIN);
    c.add(strip(new THREE.BoxGeometry(0.6, 0.04, 0.38).rotateX(-1.1).translate(cx, 0.48, z + 0.02)), "#7a4a2a");
    c.solid(x, bz, w + 0.2, 0.25, y1 + 0.2), c.solid(cx, z + 0.2, 0.66, 0.44, 0.5);
  },
  // Town Crier: the crier's bell swinging in its frame; the news scroll unrolling on its stand
  crier(c) {
    const { x, z } = c.Z, bx = x - c.Z.w / 4, sx2 = x + c.Z.w / 4, H = Math.min(2.5, c.Z.h);
    for (const s of [-1, 1]) c.add(box(0.08, H, 0.08, bx + s * 0.4, H / 2, z), DARK);
    c.add(box(0.94, 0.1, 0.12, bx, H, z), DARK), c.lamp(gem(0.07, bx, H + 0.15, z, 1.8), CRYSTAL);
    c.part(bellPieces(0.22, GOLD), (m, t) => (m.rotation.z = Math.sin(t * 1.1) * 0.22)).position.set(bx, H - 0.05, z);
    c.add(cyl(0.05, 0.05, 1.95, sx2, 0, z - 0.06, 8), WOOD), c.add(cyl(0.18, 0.2, 0.05, sx2, 0, z - 0.06, 12), STONE);
    c.add(strip(new THREE.CylinderGeometry(0.035, 0.035, 0.62, 10).rotateZ(Math.PI / 2).translate(sx2, 1.9, z + 0.03)), GOLD);
    const len = (t) => 0.35 + 0.55 * swing(t, 10);
    const lines = [[box(0.5, 1, 0.006, 0, -0.5, 0), PAPER]];
    for (let i = 1; i < 6; i++) lines.push([box(0.34, 0.02, 0.008, -0.02, -i * 0.16, 0.002), INK]);
    c.part(lines, (m, t) => (m.scale.y = len(t))).position.set(sx2, 1.88, z + 0.03);
    c.part([[strip(new THREE.CylinderGeometry(0.03, 0.03, 0.58, 10).rotateZ(Math.PI / 2)), GOLD]], (m, t) => (m.position.y = 1.88 - len(t))).position.set(sx2, 1.5, z + 0.03);
    c.solid(bx, z, 0.95, 0.3, H), c.solid(sx2, z, 0.66, 0.3, 1.95);
  },
  // Town Hall: the gauge wall, its needles moving as the votes go; ballots dropping into the glass ballot box
  gauge(c) {
    const { x, z } = c.Z, w = Math.min(2.2, c.Z.w - 1.0), gz = z - 0.25, n = w > 1.6 ? 3 : 2;
    for (const s of [-1, 1]) c.add(box(0.08, 2.36, 0.1, x + s * (w / 2 + 0.02), 1.18, gz), GOLD);
    c.add(box(w, 1.1, 0.08, x, 1.75, gz), INK), c.add(box(w + 0.12, 0.06, 0.12, x, 2.33, gz), GOLD), c.add(box(w + 0.12, 0.06, 0.12, x, 1.17, gz), GOLD);
    for (let i = 0; i < n; i++) {
      const dx = x - w / 2 + (w * (i + 0.5)) / n;
      c.lamp(strip(new THREE.CircleGeometry(0.26, 28).translate(dx, 1.75, gz + 0.045)), CRYSTAL);
      c.add(ring(0.27, 0.025, dx, 1.75, gz + 0.05, false, 28), GOLD);
      for (let k = 0; k <= 6; k++) {
        const a = Math.PI * (0.15 + (k / 6) * 0.7);
        c.add(beam([dx + Math.cos(a) * 0.18, 1.75 + Math.sin(a) * 0.18, gz + 0.05], [dx + Math.cos(a) * 0.23, 1.75 + Math.sin(a) * 0.23, gz + 0.05], 0.014), INK);
      }
      c.part([[box(0.022, 0.2, 0.01, 0, 0.09, 0), INK], [ball(0.025, 0, 0, 0.005, 8), GOLD]], (m, t) => (m.rotation.z = 0.9 - 1.8 * swing(t, 9 + i * 2, i * 0.3))).position.set(dx, 1.75, gz + 0.06);
    }
    const bx = x - w / 2 - 0.3;
    c.add(box(0.36, 0.75, 0.36, bx, 0.375, z), DARK), c.lamp(box(0.42, 0.42, 0.38, bx, 0.96, z), "#d8f4ff");
    c.add(box(0.46, 0.04, 0.42, bx, 1.19, z), GOLD), c.add(box(0.2, 0.012, 0.03, bx, 1.212, z), INK);
    c.part([[box(0.16, 0.1, 0.006, 0, 0, 0), WHITE], [box(0.05, 0.015, 0.008, 0.02, 0.01, 0), ACID]], (m, t) => {
      const u = cycle(t, 4);
      m.position.y = 1.58 - Math.min(1, u * 2.5) * 0.38;
      m.visible = u < 0.4;
    }).position.set(bx, 1.58, z);
    c.solid(x, gz, w + 0.2, 0.2, 2.4), c.solid(bx, z, 0.48, 0.44, 1.25);
  },
  // Bribe Tavern: a ceiling fan turning slowly; an envelope sliding across the back table; barrels either side
  bribe(c) {
    const { x, z } = c.Z, tw = Math.min(1.3, c.Z.w - 1.2), fy = c.Hr - 0.45;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.add(box(0.06, 0.76, 0.06, x + sx * (tw / 2 - 0.06), 0.38, z + sz * 0.24), DARK);
    c.add(box(tw, 0.05, 0.6, x, 0.785, z), WOOD);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 4 - i; k++) c.add(box(0.22, 0.012, 0.14, x - tw / 2 + 0.2 + i * 0.3, 0.818 + k * 0.014, z - 0.12), k % 2 ? PAPER : WHITE);
    c.part([[box(0.22, 0.012, 0.14, 0, 0, 0), PAPER], [cyl(0.025, 0.025, 0.006, 0, 0.006, 0, 10), ACID]], (m, t) => (m.position.x = x - tw / 2 + 0.2 + (tw - 0.4) * swing(t, 7))).position.set(x, 0.818, z + 0.14);
    for (const s of [-1, 1]) {
      const bx = x + s * (tw / 2 + 0.35);
      c.add(cyl(0.24, 0.24, 0.72, bx, 0, z, 14), WOOD), c.add(ring(0.245, 0.018, bx, 0.15, z, true, 18), IRON), c.add(ring(0.245, 0.018, bx, 0.57, z, true, 18), IRON), c.add(box(0.05, 0.05, 0.1, bx, 0.25, z + 0.26), GOLD);
      c.solid(bx, z, 0.52, 0.52, 0.75);
    }
    c.add(cyl(0.015, 0.015, c.Hr - fy, x, fy, z, 6), GOLD);
    const fan = [[cyl(0.08, 0.06, 0.1, 0, -0.1, 0, 12), GOLD], [gem(0.04, 0, -0.14, 0, 1.4), CRYSTAL]];
    for (let i = 0; i < 4; i++) fan.push([box(0.62, 0.015, 0.13, 0.38, -0.06, 0, 0).rotateY((i * Math.PI) / 2), WOOD]);
    c.part(fan, (m, t) => (m.rotation.y = t * 0.9)).position.set(x, fy, z);
    c.solid(x, z, tw + 0.1, 0.7, 0.85);
  },
  // Grants Council: the half-round council table, a seedling growing in its pot on it, a quill writing; the council's
  // high-backed chairs behind
  grant(c) {
    const { x, z } = c.Z, r = Math.min(0.7, c.Z.w / 2 - 0.2), tz = z - 0.3;
    c.add(strip(new THREE.CylinderGeometry(r, r, 0.06, 28, 1, false, -Math.PI / 2, Math.PI).translate(x, 0.78, tz)), WOOD);
    c.add(box(2 * r, 0.06, 0.04, x, 0.78, tz), WOOD), c.add(strip(new THREE.TorusGeometry(r, 0.018, 6, 28, Math.PI).rotateX(Math.PI / 2).translate(x, 0.81, tz)), GOLD);
    for (const a of [-1, 0, 1]) c.add(cyl(0.06, 0.05, 0.75, x + Math.sin(a * 0.9) * r * 0.6, 0, tz + Math.cos(a * 0.9) * r * 0.6, 8), DARK);
    const px = x, pz = tz + r * 0.5;
    c.add(cyl(0.08, 0.11, 0.14, px, 0.81, pz, 12), "#b0603a"), c.add(cyl(0.1, 0.1, 0.01, px, 0.94, pz, 12), "#4a3424");
    const leaf = (sx, y) => [strip(new THREE.SphereGeometry(0.06, 8, 6).scale(1.6, 0.3, 0.8).translate(sx * 0.08, y, 0)), "#7ac943"];
    c.part([[cyl(0.012, 0.01, 0.3, 0, 0, 0, 6), "#5aa040"], leaf(-1, 0.14), leaf(1, 0.22), [gem(0.03, 0, 0.31, 0, 1.4), ACID]], (m, t) => {
      const g = swing(t, 24);
      m.scale.set(0.5 + 0.5 * g, 0.3 + 0.7 * g, 0.5 + 0.5 * g);
    }).position.set(px, 0.95, pz);
    const qx = x + r * 0.45, qz = tz + r * 0.35;
    c.add(box(0.3, 0.004, 0.22, qx, 0.812, qz), PAPER), c.add(cyl(0.03, 0.035, 0.05, qx + 0.2, 0.81, qz - 0.05, 8), INK);
    c.part([[strip(new THREE.ConeGeometry(0.03, 0.3, 6).rotateZ(-0.5).translate(0.07, 0.13, 0)), WHITE], [cyl(0.004, 0.004, 0.05, 0, 0, 0, 4), GOLD]], (m, t) => {
      m.position.x = qx - 0.09 + 0.16 * cycle(t, 3);
      m.position.y = 0.816 + Math.abs(Math.sin(t * 5)) * 0.008;
    }).position.set(qx, 0.816, qz);
    for (const s of [-1, 0, 1]) {
      const cx = x + s * Math.min(0.55, r * 0.75), cz = z - 0.62;
      c.add(box(0.42, 0.06, 0.38, cx, 0.45, cz), GREEN), c.add(box(0.42, 0.95, 0.05, cx, 0.9, cz - 0.18), GREEN);
      for (const q of [-1, 1]) c.add(cyl(0.025, 0.025, 1.4, cx + q * 0.2, 0, cz - 0.18, 6), DARK), c.add(ball(0.035, cx + q * 0.2, 1.42, cz - 0.18, 8), GOLD);
    }
    c.solid(x, tz + r / 2, 2 * r, r + 0.1, 0.85), c.solid(x, z - 0.66, 2 * Math.min(0.55, r * 0.75) + 0.5, 0.42, 1.45);
  },
  // Send ID Office: the badge press stamping a badge; the queue board flipping its number
  idoffice(c) {
    const { x, z } = c.Z, px = x - c.Z.w / 4, qx = x + c.Z.w / 4;
    c.add(box(0.7, 0.8, 0.55, px, 0.4, z), DARK), c.add(box(0.74, 0.04, 0.59, px, 0.82, z), GOLD);
    for (const s of [-1, 1]) c.add(box(0.08, 0.95, 0.1, px + s * 0.26, 1.3, z), IRON);
    c.add(box(0.62, 0.14, 0.16, px, 1.82, z), IRON), c.add(box(0.3, 0.06, 0.3, px, 0.87, z), IRON);
    c.add(cyl(0.11, 0.11, 0.012, px, 0.9, z, 20), GOLD), c.lamp(star(5, 0.07, 0.03, px, 0.913, z), ACID);
    c.part([[cyl(0.035, 0.035, 0.5, 0, 0, 0, 10), "#9aa3ad"], [cyl(0.13, 0.13, 0.08, 0, -0.08, 0, 16), IRON]], (m, t) => {
      const u = cycle(t, 3.5);
      m.position.y = 0.995 + 0.25 * (u < 0.15 ? 1 - u / 0.15 : u < 0.3 ? (u - 0.15) / 0.15 : 1);
    }).position.set(px, 1.25, z);
    c.add(cyl(0.04, 0.035, 1.78, qx, 0, z, 8), DARK), c.add(cyl(0.16, 0.18, 0.05, qx, 0, z, 12), STONE);
    c.add(box(0.7, 0.45, 0.05, qx, 2.0, z), INK), c.add(box(0.76, 0.04, 0.07, qx, 2.24, z), GOLD), c.add(box(0.76, 0.04, 0.07, qx, 1.76, z), GOLD);
    const tiles = [];
    for (let i = 0; i < 3; i++) tiles.push([box(0.16, 0.24, 0.02, -0.2 + i * 0.2, 0, 0), ACID], [box(0.08, 0.025, 0.024, -0.2 + i * 0.2, 0.04 * (i - 1), 0), INK]);
    c.part(tiles, (m, t) => {
      const u = cycle(t, 4);
      m.rotation.x = u > 0.88 ? ((u - 0.88) / 0.12) * Math.PI : 0;
    }).position.set(qx, 2.0, z + 0.04);
    c.solid(px, z, 0.78, 0.6, 1.9), c.solid(qx, z, 0.4, 0.4, 2.25);
  },

  // --- observatory -------------------------------------------------------------------------------------------------
  // The Watchtower: the alarm bell under its iron A-frame and little roof, swaying; a spyglass on its tripod sweeping
  // the room
  watchtower(c) {
    const { x, z } = c.Z, H = Math.min(2.6, c.Z.h), bx = x - c.Z.w / 4 - 0.05, sx2 = x + c.Z.w / 4 + 0.1;
    for (const s of [-1, 1]) for (const sz of [-1, 1]) c.add(beam([bx + s * 0.62, 0, z + sz * 0.3], [bx + s * 0.4, H, z + sz * 0.12], 0.06), IRON);
    c.add(box(0.9, 0.06, 0.32, bx, H, z), IRON);
    for (const s of [-1, 1]) c.add(strip(new THREE.BoxGeometry(0.56, 0.03, 0.5).rotateZ(s * -0.5).translate(bx + s * 0.24, H + 0.15, z)), DEEP);
    c.lamp(gem(0.07, bx, H + 0.36, z, 1.8), ACID);
    c.part(bellPieces(0.3, GOLD), (m, t) => (m.rotation.z = Math.sin(t * 0.7) * 0.12)).position.set(bx, H - 0.03, z);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      c.add(beam([sx2 + Math.cos(a) * 0.22, 0, z + Math.sin(a) * 0.2], [sx2, 1.3, z], 0.03), WOOD);
    }
    const glass = c.part([[strip(new THREE.CylinderGeometry(0.035, 0.06, 0.7, 12).rotateX(Math.PI / 2).translate(0, 0, 0.12)), GOLD], [ring(0.062, 0.012, 0, 0, 0.47, false, 12), IRON], [ring(0.04, 0.01, 0, 0, -0.18, false, 10), IRON]], (m, t) => {
      m.rotation.y = Math.sin(t * 0.3) * 0.7;
      m.rotation.x = -0.12;
    });
    glass.rotation.order = "YXZ", glass.position.set(sx2, 1.33, z);
    c.solid(bx, z, 1.3, 0.7, H), c.solid(sx2, z, 0.5, 0.45, 1.4);
  },
  // The Codex Library: a bookcase across the back with its ladder sliding along the rail; the codex hovering open over
  // its reading stand
  codex(c) {
    const { x, z } = c.Z, w = Math.min(2.4, c.Z.w - 0.3), bz = z - 0.28, H = Math.min(2.6, c.Z.h), lz = z + 0.25;
    c.add(box(w, H, 0.05, x, H / 2, bz - 0.13), shade(WOOD, 0.8));
    for (const s of [-1, 1]) c.add(box(0.06, H, 0.3, x + s * (w / 2 - 0.03), H / 2, bz), WOOD);
    for (let y = 0.25, j = 0; y < H - 0.3; y += 0.5, j++) {
      c.add(box(w - 0.1, 0.035, 0.3, x, y, bz), shade(WOOD, 1.1));
      for (let bxk = x - w / 2 + 0.1, k = 0; bxk < x + w / 2 - 0.16; k++) {
        const bw = 0.05 + ((k * 7 + j * 3) % 4) * 0.015, bh = 0.3 + ((k * 5 + j) % 3) * 0.05;
        c.add(box(bw, bh, 0.22, bxk + bw / 2, y + 0.018 + bh / 2, bz), [DEEP, "#e8e2cc", GOLD, "#3d5a7a", WHITE][(k + j) % 5]);
        bxk += bw + 0.012;
      }
    }
    c.add(box(w, 0.03, 0.03, x, H - 0.15, bz + 0.2), GOLD);
    const lad = [[beam([-0.18, 0, 0.13], [-0.18, H - 0.15, 0], 0.035), WOOD], [beam([0.18, 0, 0.13], [0.18, H - 0.15, 0], 0.035), WOOD]];
    for (let i = 1; i < 7; i++) {
      const y = (i * (H - 0.15)) / 7;
      lad.push([box(0.36, 0.03, 0.04, 0, y, 0.13 * (1 - y / (H - 0.15))), WOOD]);
    }
    c.part(lad, (m, t) => (m.position.x = x - w / 2 + 0.35 + (w - 0.7) * swing(t, 18))).position.set(x, 0, bz + 0.2);
    c.add(cyl(0.05, 0.05, 1.05, x, 0, lz, 8), DARK), c.add(cyl(0.18, 0.2, 0.05, x, 0, lz, 12), STONE);
    c.add(strip(new THREE.BoxGeometry(0.5, 0.04, 0.3).rotateX(0.4).translate(x, 1.1, lz)), WOOD);
    const book = [[box(0.62, 0.02, 0.42, 0, -0.012, 0), DEEP], [gem(0.035, 0, 0.02, 0, 1.4), CRYSTAL]];
    for (const s of [-1, 1]) book.push([strip(new THREE.BoxGeometry(0.29, 0.012, 0.38).rotateZ(s * -0.12).translate(s * 0.15, 0.012, 0)), WHITE]);
    const cb = c.part(book, (m, t) => {
      m.position.y = 1.55 + Math.sin(t * 0.9) * 0.05;
      m.rotation.y = Math.sin(t * 0.4) * 0.5;
    }, { glow: true });
    cb.position.set(x, 1.55, lz), cb.rotation.order = "YXZ", (cb.rotation.x = 0.5);
    c.solid(x, bz + 0.1, w, 0.5, H), c.solid(x, lz, 0.5, 0.36, 1.2);
  },
  // Sequencer Beacon: a stack of crystal blocks that shuffle out of order and back; the beacon's ring turning on top
  sequencer(c) {
    const { x, z } = c.Z, s = Math.max(0.1, Math.min(0.24, (c.Z.h - 1.3) / 6.6)), base = 1.0 + s / 2;
    plinth(c, 0.7, 0.6, 0.9, IRON);
    const blocks = (off) => {
      const p = [];
      for (let i = 0; i < 6; i++) if (i % 2 === off) p.push([box(s, s * 0.85, s, 0, i * s, 0), i % 3 ? CRYSTAL : ACID]);
      return p;
    };
    for (const off of [0, 1]) c.part(blocks(off), (m, t) => {
      const u = swing(t, 8, 0.2);
      m.position.x = x + (off ? -1 : 1) * 0.2 * u;
      m.rotation.y = (off ? -1 : 1) * 0.5 * u;
    }, { glow: true }).position.set(x, base, z);
    const top = base + 6 * s + 0.1, R = [[ring(0.3, 0.02, 0, 0, 0, true, 28), GOLD]];
    for (let i = 0; i < 6; i++) R.push([gem(0.05, Math.cos((i * Math.PI) / 3) * 0.3, 0, Math.sin((i * Math.PI) / 3) * 0.3, 1.6), i % 2 ? CRYSTAL : ACID]);
    c.part(R, (m, t) => (m.rotation.y = t * 0.4), { glow: true }).position.set(x, top, z);
  },
  // Stats Hall: a crystal bar chart on its plinth, its bars rising and falling; a ticker running over it
  stats(c) {
    const { x, z } = c.Z, w = Math.min(1.6, c.Z.w - 0.6), hts = [0.55, 0.8, 0.65, 1.0, 0.75, 0.9];
    plinth(c, w, 0.5, 0.75, DARK);
    const bars = (off) => {
      const p = [];
      for (let i = 0; i < 6; i++) if (i % 2 === off) p.push([box(w / 8, hts[i], 0.22, -w / 2 + (w * (i + 0.5)) / 6, hts[i] / 2, 0), i % 2 ? CRYSTAL : ACID]);
      return p;
    };
    for (const off of [0, 1]) c.part(bars(off), (m, t) => (m.scale.y = 0.4 + 0.6 * swing(t, 11, off * 0.5)), { glow: true }).position.set(x, 0.79, z);
    c.add(box(0.025, 1.1, 0.025, x - w / 2 - 0.03, 0.79 + 0.55, z + 0.15), GOLD), c.add(box(w + 0.06, 0.025, 0.025, x, 0.8, z + 0.15), GOLD);
    ticker(c, x, Math.min(c.Hr - 1.0, 2.5), z - 0.38, w + 0.4, 8);
  },
  // Calls Exchange: a long desk of phones, their receivers jumping; the calls ticker running over it
  calls(c) {
    const { x, z } = c.Z, w = Math.min(2.0, c.Z.w - 0.5), n = Math.max(3, Math.floor(w / 0.45)), hop = [];
    c.add(box(w, 0.75, 0.55, x, 0.375, z + 0.05), DARK), c.add(box(w + 0.06, 0.04, 0.6, x, 0.77, z + 0.05), GOLD);
    for (let i = 0; i < n; i++) {
      const px = -w / 2 + (w * (i + 0.5)) / n, handset = strip(new THREE.CapsuleGeometry(0.025, 0.16, 4, 8).rotateZ(Math.PI / 2));
      c.add(box(0.2, 0.08, 0.16, x + px, 0.83, z + 0.05), i % 2 ? IRON : DEEP), c.lamp(box(0.12, 0.004, 0.06, x + px, 0.872, z + 0.1), ACID);
      if (i % 2) hop.push([handset.translate(px, 0, 0), WHITE]);
      else c.add(handset.translate(x + px, 0.9, z + 0.02), WHITE);
    }
    c.part(hop, (m, t) => {
      m.position.y = 0.9 + 0.04 * Math.max(0, Math.sin(t * 2.2)) ** 4;
      m.rotation.z = 0.05 * Math.sin(t * 2.2);
    }).position.set(x, 0.9, z + 0.02);
    ticker(c, x, Math.min(c.Hr - 1.0, 2.4), z - 0.3, w, 7);
    c.solid(x, z + 0.05, w + 0.1, 0.65, 0.85);
  },
  // The Trading Desk: a desk of screens, each with its candles rising and falling; the Fear & Greed dial over it, its
  // needle hunting; a ticker running above
  trading(c) {
    const { x, z } = c.Z, w = Math.min(2.2, c.Z.w - 0.5), n = Math.max(2, Math.floor(w / 0.62)), top = Math.min(c.Hr - 1.0, 2.6);
    c.add(box(w, 0.74, 0.56, x, 0.37, z + 0.06), DARK), c.add(box(w + 0.06, 0.04, 0.62, x, 0.76, z + 0.06), GOLD);
    const green = [], pink = [];
    for (let i = 0; i < n; i++) {
      const px = -w / 2 + (w * (i + 0.5)) / n, sw = w / n - 0.12;
      c.add(box(sw, 0.42, 0.05, x + px, 1.08, z - 0.06), IRON), c.add(box(sw - 0.06, 0.36, 0.02, x + px, 1.08, z - 0.03), INK), c.add(box(0.06, 0.12, 0.06, x + px, 0.83, z - 0.06), IRON);
      for (let k = 0; k < 4; k++) (((i + k) % 3 ? green : pink)).push([box(0.035, 0.1 + ((i * 3 + k * 5) % 4) * 0.035, 0.012, px - sw / 2 + ((sw * (k + 0.5)) / 4) , ((i + k * 2) % 3) * 0.04 - 0.04, 0), (i + k) % 3 ? ACID : PINK]);
    }
    c.part(green, (m, t) => (m.position.y = 1.08 + 0.03 * Math.sin(t * 0.9)), { glow: true }).position.set(x, 1.08, z - 0.01);
    c.part(pink, (m, t) => (m.position.y = 1.08 - 0.03 * Math.sin(t * 0.9 + 0.8)), { glow: true }).position.set(x, 1.08, z - 0.01);
    if (top > 1.95) {
      c.add(ring(0.36, 0.03, x, 1.72, z - 0.2, false, 28), GOLD), c.add(box(0.05, 0.4, 0.05, x, 1.42, z - 0.24), IRON);
      for (const [i, col] of [[0, PINK], [1, COIN], [2, ACID]]) c.lamp(at(strip(new THREE.RingGeometry(0.2, 0.31, 12, 1, Math.PI - ((i + 1) * Math.PI) / 3 + 0.04, Math.PI / 3 - 0.08)), x, 1.72, z - 0.19), col);
      c.part([[box(0.022, 0.26, 0.012, 0, 0.13, 0), WHITE], [ball(0.04, 0, 0, 0, 8), GOLD]], (m, t) => (m.rotation.z = 0.7 + 0.35 * Math.sin(t * 0.5)), {}).position.set(x, 1.7, z - 0.17);
      ticker(c, x, Math.max(2.25, top), z - 0.3, w, 7);
    }
    c.solid(x, z + 0.06, w + 0.1, 0.66, 1.3);
  },
  // Oracle Tower: a crystal ball on its gilt tripod, swirling; an hourglass on its stand turning over
  twap(c) {
    const { x, z } = c.Z, ox = x - c.Z.w / 4 + 0.05, hx = x + c.Z.w / 4;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      c.add(beam([ox + Math.cos(a) * 0.32, 0, z + Math.sin(a) * 0.3], [ox, 1.15, z], 0.04), GOLD);
    }
    c.add(ring(0.16, 0.03, ox, 1.17, z, true, 20), GOLD);
    c.part([[strip(new THREE.SphereGeometry(0.26, 20, 14, 0, Math.PI)), SKY], [strip(new THREE.SphereGeometry(0.26, 20, 14, Math.PI, Math.PI)), "#e6fff0"], [ring(0.262, 0.012, 0, 0, 0, false, 28), ACID]], (m, t) => {
      m.rotation.y = t * 0.5;
      m.rotation.x = Math.sin(t * 0.3) * 0.2;
    }, { glow: true }).position.set(ox, 1.43, z);
    c.add(cyl(0.06, 0.05, 0.8, hx, 0, z, 8), DARK), c.add(cyl(0.25, 0.25, 0.04, hx, 0.8, z, 20), WOOD), c.add(cyl(0.18, 0.2, 0.05, hx, 0, z, 12), STONE);
    const hg = [[cyl(0.1, 0.1, 0.02, 0, -0.18, 0, 12), GOLD], [cyl(0.1, 0.1, 0.02, 0, 0.16, 0, 12), GOLD], [strip(new THREE.ConeGeometry(0.08, 0.16, 12).translate(0, -0.08, 0).rotateX(Math.PI)), GLASS], [strip(new THREE.ConeGeometry(0.08, 0.16, 12).translate(0, -0.08, 0)), GLASS], [strip(new THREE.ConeGeometry(0.05, 0.06, 10).translate(0, -0.13, 0)), COIN]];
    for (const s of [-1, 1]) hg.push([cyl(0.008, 0.008, 0.34, s * 0.09, -0.17, 0, 4), GOLD]);
    c.part(hg, (m, t) => (m.rotation.z = Math.PI * Math.min(1, Math.max(0, (cycle(t, 9) - 0.85) / 0.15)))).position.set(hx, 1.03, z);
    c.solid(ox, z, 0.7, 0.66, 1.7), c.solid(hx, z, 0.55, 0.55, 0.85);
  },
  // Card Museum: a card in its gilt case, turning; the light under it breathing
  uri(c) {
    const { x, z } = c.Z, cb = 0.95, ch = 0.8;
    plinth(c, 0.7, 0.55, cb, WHITE);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) c.add(box(0.03, ch, 0.03, x + sx * 0.33, cb + ch / 2, z + sz * 0.25), GOLD);
    c.add(box(0.72, 0.05, 0.56, x, cb + ch, z), GOLD), c.add(box(0.66, ch, 0.02, x, cb + ch / 2, z - 0.25), DEEP), c.lamp(gem(0.08, x, cb + ch + 0.14, z, 1.8), CRYSTAL);
    c.part([[box(0.3, 0.42, 0.012, 0, 0, 0), WHITE], [box(0.24, 0.2, 0.016, 0, 0.06, 0), "#7fe0c8"], [box(0.24, 0.08, 0.016, 0, -0.13, 0), DEEP], [upStar(5, 0.06, 0.025, 0, 0.06, 0.01), ACID]], (m, t) => (m.rotation.y = t * 0.5), { glow: true }).position.set(x, cb + 0.42, z);
    c.part([[strip(new THREE.RingGeometry(0.12, 0.2, 28).rotateX(-Math.PI / 2)), "#fffbe0"]], (m, t) => m.scale.setScalar(1 + 0.1 * Math.sin(t * 0.8)), { glow: true }).position.set(x, cb + 0.046, z);
  },
  // SendRH.com Kiosk: the info pillar, its screen's lines scrolling up; the globe on top turning
  kiosk(c) {
    const { x, z } = c.Z;
    c.add(cyl(0.3, 0.26, 1.7, x, 0, z, 16), DARK), c.add(ring(0.3, 0.03, x, 0.05, z, true), GOLD), c.add(ring(0.27, 0.03, x, 1.7, z, true), GOLD);
    feed(c, { x, y0: 1.0, z: z + 0.3, w: 0.34, rows: 5, pitch: 0.09, colours: [ACID, WHITE, CRYSTAL], period: 2.5, plate: IRON, line: null });
    c.add(ring(0.29, 0.012, x, 1.98, z, false, 28), GOLD), c.add(cyl(0.05, 0.08, 0.06, x, 1.7, z, 10), GOLD);
    const globe = [[ball(0.24, 0, 0, 0, 18), "#2f6f7a"], [ring(0.245, 0.007, 0, 0, 0, true, 24), GOLD], [ring(0.245, 0.007, 0, 0, 0, false, 24), GOLD]];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.3, h = ((i * 0.37) % 1) * 0.3 - 0.15;
      globe.push([ball(0.08, Math.cos(a) * 0.19, h, Math.sin(a) * 0.19, 8), ACID]);
    }
    c.part(globe, (m, t) => (m.rotation.y = t * 0.35)).position.set(x, 1.98, z);
    c.solid(x, z, 0.66, 0.66, 2.25);
  },
};
