// The islands' trees and bushes (UNIVERSE.md §4 "Plants and the wind"): nine species built here from bark and
// leaf cards (no factory model), a few per region so no two stands look stamped out, in Sendy's rich toy colours.
//
//   Kingdom   oak (a full round crown of lobes), birch (white bark, a slim crown of small leaves), pine (whorls of
//             drooping needle sprays), shrubs and flowering azaleas
//   Valley    apple (a low round crown hung with red fruit), maple (broad and tall), cherry (pink blossom), shrubs
//             and azaleas
//   Town      clipped boxwood balls
//
// A crown is lobes filled with leaf cards: alpha-cut clusters from a leaf atlas drawn here (broad leaves, needles,
// small round leaves, blossom; and single leaves for the ones that fall), their normals bent out from the lobe so the
// crown shades as one soft volume, darker inside and underneath, with light through the leaves when you look toward
// the sun and a faint rim. Bark is drawn in the shader (ridged and cracked, or a birch's white with dark marks) with a
// little bump. Two levels of detail per species (near: every card and limb; far: fewer, larger cards), each one
// instanced mesh per 48 m cell; the far one takes over past ~60 m (less on a phone, a low tier sooner).
//
// Everything that moves is in the vertex shader: the trunk bends with the same breeze and gusts as the grass and the
// flowers (wind.js through flora.js's shared uniforms, plus the grass's push field under the bushes), rocking at its
// own pace; the leaves flutter, more in a gust; and a bump, a brush or a flight through a crown sets a shake going
// (an instance attribute: its direction, strength and start) with a rustle and a few leaves spinning down (one more
// instanced draw, animated on the GPU from where and when they let go). Placement, scale and turn are exactly the old
// props' (the same draws from the same stream), so every player's woods, the colliders and the quirks' plan are as
// they were.
import * as THREE from "three";
import { reducedMotion } from "../engine/loop.js";
import { bus } from "./bus.js";
import { PLANT_GLSL } from "./grass.js";
import { VIEW } from "./view.js";
import { hash01, rng } from "./layout.js";
import { biomeOf } from "./biomes.js";
import { Chip } from "./sounds.js";
import { smooth, mix3 as lerp3 } from "../helpers.js";
import { lightChip } from "../vr/see.js";
import { atOnce, inSteps } from "../engine/breath.js";

const TAU = Math.PI * 2;
const CELL = 48; // m: one instanced mesh per species per cell
const LEAVES = 96; // falling leaves in flight at most

// the rustle: a soft hiss of leaves, a brighter flick on top
Chip.define("rustle", (c, o, { k = 0.5, gain = 1 } = {}) => {
  Chip.noise(c, o, { d: 0.16 + k * 0.22, g: (0.01 + k * 0.026) * gain, hp: 2100 });
  Chip.noise(c, o, { at: 0.04, d: 0.1 + k * 0.12, g: (0.006 + k * 0.014) * gain, hp: 4200 });
});

// --- the leaf atlas ---------------------------------------------------------------------------------------------------------
// laid out as 512 × 640: four 256² clusters (broad, needles, small round, blossom) over a strip of four 128² single leaves.
export const CELLS = {
  broad: [0, 0, 256, 256],
  needle: [256, 0, 256, 256],
  round: [0, 256, 256, 256],
  blossom: [256, 256, 256, 256],
  oneBroad: [0, 512, 128, 128],
  oneRound: [128, 512, 128, 128],
  onePetal: [256, 512, 128, 128],
  oneGold: [384, 512, 128, 128],
};
const AW = 512, AH = 640;
const uvOf = (cell, u, v) => [(cell[0] + u * cell[2]) / AW, (cell[1] + v * cell[3]) / AH];

let atlas = null, painting = null;
/** The leaf atlas (made once): colour in rgb, the cut-out in alpha (colours bled under the cut so edges never fringe). */
export function leafAtlas() {
  while (!atlas) (painting ??= paintLeaves()).next();
  return atlas;
}
/** The same a few leaves at a time (engine/breath.js inSteps()): awaited before whoever needs it at once. */
export function* leafSteps() {
  while (!atlas) (painting ??= paintLeaves()).next(), yield;
}
/** Each dot of `out`: the color of one picture, and for its alpha the other one's red. */
function joined(out, color, cut) {
  const c = new Uint32Array(color.buffer), m = new Uint32Array(cut.buffer);
  for (let i = 0; i < out.length; i++) out[i] = (c[i] & 0xffffff) | (m[i] << 24);
}
/** (whoever needs it meanwhile finishes it: leafAtlas()) */
function* paintLeaves() {
  const col = document.createElement("canvas"), msk = document.createElement("canvas");
  // (drawn three times as fine as it's laid out, twice on a phone: each leaf keeps its veins and its edge close up)
  const SS = lightChip() ? 2 : 3, PW = AW * SS, PH = AH * SS;
  col.width = msk.width = PW;
  col.height = msk.height = PH;
  const C = col.getContext("2d", { willReadFrequently: true }), M = msk.getContext("2d", { willReadFrequently: true });
  // (a browser only notes down what's drawn and paints it as somebody looks: all of it at the first look, 0.2 s in one go)
  const dry = () => (C.getImageData(0, 0, 1, 1), M.getImageData(0, 0, 1, 1), undefined);
  C.scale(SS, SS), M.scale(SS, SS);
  M.fillStyle = "#000";
  M.fillRect(0, 0, AW, AH);
  const r = rng(90210);
  const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
  // a leaf: a pointed oval from its stalk at (x, y) along angle a
  const leaf = (x, y, a, len, wid, fill, vein, round = 0.55) => {
    for (const [g, isMask] of [[C, false], [M, true]]) {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(len * 0.25, -wid * round * 1.1, len * 0.7, -wid * 0.55, len, 0);
      g.bezierCurveTo(len * 0.7, wid * 0.55, len * 0.25, wid * round * 1.1, 0, 0);
      g.closePath();
      g.fillStyle = isMask ? "#fff" : fill;
      // (each lies over the last: a soft shade under it)
      if (!isMask) (g.shadowColor = "rgba(8,26,6,0.55)"), (g.shadowBlur = 5 * SS);
      g.fill();
      g.shadowColor = "rgba(0,0,0,0)";
      if (!isMask) {
        // folded along its rib: one half turned to the light, its tip and its stalk a little darker
        g.save(), g.clip();
        (g.fillStyle = "rgba(235,255,170,0.17)"), g.fillRect(0, -wid, len, wid);
        const sh = g.createLinearGradient(0, 0, len, 0);
        sh.addColorStop(0, "rgba(10,34,8,0.42)"), sh.addColorStop(0.35, "rgba(10,34,8,0)"), sh.addColorStop(0.85, "rgba(10,34,8,0)"), sh.addColorStop(1, "rgba(60,48,6,0.28)");
        (g.fillStyle = sh), g.fillRect(0, -wid, len, wid * 2), g.restore();
      }
      if (!isMask && vein) {
        g.strokeStyle = vein;
        g.globalAlpha = 0.55;
        g.lineWidth = Math.max(0.4, wid * 0.05);
        g.beginPath();
        g.moveTo(len * 0.04, 0);
        g.lineTo(len * 0.85, 0);
        g.stroke();
        g.lineWidth = Math.max(0.22, wid * 0.024);
        for (let k = 1; k < 7; k++) {
          const t = k * 0.12;
          g.beginPath();
          g.moveTo(len * t, 0);
          g.lineTo(len * (t + 0.14), -wid * 0.28);
          g.moveTo(len * t, 0);
          g.lineTo(len * (t + 0.14), wid * 0.28);
          g.stroke();
        }
      }
      g.restore();
    }
  };
  const twig = (pts, w, fill) => {
    for (const [g, isMask] of [[C, false], [M, true]]) {
      g.strokeStyle = isMask ? "#fff" : fill;
      g.lineWidth = w;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
      g.stroke();
    }
  };
  const bg = (cell, fill) => {
    C.fillStyle = fill;
    C.fillRect(cell[0], cell[1], cell[2], cell[3]);
  };
  // broad leaves round a twig, a full cluster
  {
    const [x0, y0] = CELLS.broad;
    bg(CELLS.broad, hsl(96, 44, 30));
    twig([[x0 + 128, y0 + 250], [x0 + 124, y0 + 160], [x0 + 132, y0 + 70]], 5, "#5a4028");
    // (its side twigs, and leaves all along them: the ones at the back first, darker)
    for (const [ty, side] of [[205, -1], [180, 1], [150, -1], [122, 1], [92, -1], [70, 1]]) twig([[x0 + 128, y0 + ty], [x0 + 128 + side * 46, y0 + ty - 26], [x0 + 128 + side * 82, y0 + ty - 40]], 2, "#5a4028");
    for (let i = 0; i < 150; i++) {
      const t = i / 150, a = r() * TAU, d = Math.sqrt(r()) * 96, cx = x0 + 128 + Math.cos(a) * d, cy = y0 + 132 + Math.sin(a) * d;
      const way = Math.atan2(cy - y0 - 190, cx - x0 - 128) + (r() - 0.5) * 1.5, len = 26 + r() * 15;
      leaf(cx, cy, way, len, len * (0.46 + r() * 0.12), hsl(82 + r() * 26, 42 + r() * 20, 25 + t * 14 + r() * 14), hsl(76, 36, 58));
      if (i % 8 === 7) yield dry();
    }
  }
  // needles: a sprig of twigs, each thick with needles
  {
    const [x0, y0] = CELLS.needle;
    bg(CELLS.needle, hsl(118, 30, 22));
    const sprig = (sx, sy, a, len, nn) => {
      const ex = sx + Math.cos(a) * len, ey = sy + Math.sin(a) * len;
      twig([[sx, sy], [ex, ey]], 2.2, "#4a3a28");
      nn *= 3;
      for (let i = 0; i < nn; i++) {
        const t = 0.03 + (i / nn) * 0.97, px = sx + (ex - sx) * t, py = sy + (ey - sy) * t;
        for (const side of [-1, 1]) {
          const na = a + side * (0.55 + r() * 0.45), nl = (19 + r() * 10) * (1 - t * 0.35);
          for (const [g, isMask] of [[C, false], [M, true]]) {
            g.strokeStyle = isMask ? "#fff" : hsl(98 + r() * 32, 27 + r() * 20, 21 + r() * 24);
            g.lineWidth = isMask ? 1.5 : 1.25;
            g.lineCap = "round";
            g.beginPath();
            g.moveTo(px, py);
            g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl);
            g.stroke();
          }
        }
      }
    };
    sprig(x0 + 128, y0 + 252, -Math.PI / 2, 236, 44);
    yield dry();
    for (const [y, a, len] of [[215, -0.8, 120], [200, 0.8, 120], [170, -0.75, 115], [150, 0.75, 115], [120, -0.7, 100], [100, 0.7, 100], [72, -0.65, 80], [55, 0.65, 72]]) sprig(x0 + 128, y0 + y, -Math.PI / 2 + a, len, Math.round(len / 6)), yield dry();
  }
  // small round leaves (birch, boxwood): a dense spray
  {
    const [x0, y0] = CELLS.round;
    bg(CELLS.round, hsl(88, 50, 40));
    twig([[x0 + 128, y0 + 250], [x0 + 128, y0 + 40]], 3, "#6a5038");
    for (let i = 0; i < 260; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 112;
      const cx = x0 + 128 + Math.cos(a) * d, cy = y0 + 130 + Math.sin(a) * d * 1.05;
      leaf(cx, cy, r() * TAU, 16 + r() * 10, 11.5 + r() * 6, hsl(74 + r() * 26, 40 + r() * 22, 25 + (i / 260) * 14 + r() * 14), hsl(68, 36, 60), 0.85);
      if (i % 8 === 7) yield dry();
    }
  }
  // blossom: leaves under five-petalled flowers
  {
    const [x0, y0] = CELLS.blossom;
    bg(CELLS.blossom, hsl(330, 60, 74));
    twig([[x0 + 128, y0 + 252], [x0 + 124, y0 + 140], [x0 + 134, y0 + 50]], 4, "#5a3a32");
    for (let i = 0; i < 12; i++) leaf(x0 + 50 + r() * 156, y0 + 50 + r() * 170, r() * TAU, 44 + r() * 20, 22 + r() * 8, hsl(100 + r() * 16, 44, 32 + r() * 12), hsl(80, 40, 50));
    for (let i = 0; i < 26; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 100;
      const fx = x0 + 128 + Math.cos(a) * d, fy = y0 + 128 + Math.sin(a) * d;
      const pr = 13 + r() * 9, tw = r() * TAU, pink = r();
      for (let k = 0; k < 5; k++) leaf(fx, fy, tw + (k / 5) * TAU, pr * 1.25, pr * 1.05, hsl(332 + pink * 10, 62 + pink * 26, 90 - pink * 14), null, 0.95);
      for (const [g, isMask] of [[C, false], [M, true]]) {
        g.fillStyle = isMask ? "#fff" : "#ffd84a";
        g.beginPath();
        g.arc(fx, fy, pr * 0.26, 0, TAU);
        g.fill();
      }
      if (i % 4 === 3) yield dry();
    }
  }
  // the falling ones: a broad leaf, a small round one, a petal, a golden one
  bg(CELLS.oneBroad, hsl(100, 50, 36));
  leaf(CELLS.oneBroad[0] + 14, CELLS.oneBroad[1] + 64, 0, 100, 52, hsl(100, 52, 36), hsl(80, 40, 54));
  bg(CELLS.oneRound, hsl(86, 52, 44));
  leaf(CELLS.oneRound[0] + 20, CELLS.oneRound[1] + 64, 0, 88, 62, hsl(86, 52, 44), hsl(70, 40, 60), 0.9);
  bg(CELLS.onePetal, hsl(330, 80, 80));
  leaf(CELLS.onePetal[0] + 18, CELLS.onePetal[1] + 64, 0, 92, 70, hsl(330, 80, 82), null, 0.95);
  bg(CELLS.oneGold, hsl(42, 80, 52));
  leaf(CELLS.oneGold[0] + 14, CELLS.oneGold[1] + 64, 0, 100, 56, hsl(40, 85, 54), hsl(30, 70, 40));
  yield dry();
  // colour + cut-out → one texture, a band at a time
  const data = new Uint8Array(PW * PH * 4), BAND = 64;
  for (let y = 0; y < PH; y += BAND) {
    const tall = Math.min(BAND, PH - y);
    joined(new Uint32Array(data.buffer, y * PW * 4, PW * tall), C.getImageData(0, y, PW, tall).data, M.getImageData(0, y, PW, tall).data);
    yield;
  }
  const tex = new THREE.DataTexture(data, PW, PH, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.name = "leafAtlas";
  tex.needsUpdate = true;
  (atlas = tex), (painting = null);
}

// --- building a plant -----------------------------------------------------------------------------------------------------
/**
 * A builder for one plant's geometry: position, normal, uv, color (shade × bark colour), aWind (bend weight, flutter,
 * seed, lobe phase), aLeaf (leafness, glow). Bark's uv is (around + 10 × bark type, metres up): the shader draws it.
 */
export function builder() {
  const P = [], N = [], UV = [], CO = [], W = [], LF = [], IDX = [];
  let n = 0;
  const v = (p, nn, uv, c, w, lf) => {
    P.push(p[0], p[1], p[2]);
    N.push(nn[0], nn[1], nn[2]);
    UV.push(uv[0], uv[1]);
    CO.push(c[0], c[1], c[2]);
    W.push(w[0], w[1], w[2], w[3]);
    LF.push(lf[0], lf[1]);
    return n++;
  };
  return {
    v,
    tri: (a, b, c) => IDX.push(a, b, c),
    get n() {
      return n;
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(CO, 3));
      g.setAttribute("aWind", new THREE.Float32BufferAttribute(W, 4));
      g.setAttribute("aLeaf", new THREE.Float32BufferAttribute(LF, 2));
      g.setIndex(IDX);
      g.computeBoundingSphere();
      return g;
    },
  };
}
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A tapered tube through spine points [{ p, r }] (bark), `sides` round; bend(y) its bend weight; type its bark. */
export function tube(B, spine, sides, colour, bend, type, seed) {
  const rings = [];
  let len = 0;
  for (let i = 0; i < spine.length; i++) {
    if (i) len += Math.hypot(spine[i].p[0] - spine[i - 1].p[0], spine[i].p[1] - spine[i - 1].p[1], spine[i].p[2] - spine[i - 1].p[2]);
    const a = spine[Math.max(0, i - 1)].p, b = spine[Math.min(spine.length - 1, i + 1)].p;
    const t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const side = Math.abs(t[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    const u = norm(cross(t, side)), w = cross(t, u);
    const ring = [];
    for (let k = 0; k <= sides; k++) {
      const ang = (k / sides) * TAU;
      const nn = [u[0] * Math.cos(ang) + w[0] * Math.sin(ang), u[1] * Math.cos(ang) + w[1] * Math.sin(ang), u[2] * Math.cos(ang) + w[2] * Math.sin(ang)];
      const rr = spine[i].r;
      const p = [spine[i].p[0] + nn[0] * rr, spine[i].p[1] + nn[1] * rr, spine[i].p[2] + nn[2] * rr];
      const shade = 0.7 + 0.3 * Math.min(1, p[1] / 2);
      ring.push(B.v(p, nn, [k / sides + type * 10, len * 0.9], [colour[0] * shade, colour[1] * shade, colour[2] * shade], [bend(p[1]), 0, seed, 0], [0, 0]));
    }
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) {
      const a = rings[i][k], b = rings[i][k + 1], c = rings[i + 1][k], d = rings[i + 1][k + 1];
      B.tri(a, c, b);
      B.tri(b, c, d);
    }
}

/**
 * One leaf card at p facing `face` (outward from its lobe, `out`), size s, turned `turn` in its plane, from atlas `cell`:
 * its normal bent toward the lobe's outward direction (the crown shades as one volume); `shade` darkens it inside.
 */
function card(B, p, face, out, s, turn, cell, shade, bend, flutter, phase, glow, stretch = 1, flip = false) {
  const f = norm(face);
  const ref = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let a = norm(cross(f, ref)), b = cross(f, a);
  const c = Math.cos(turn), s2 = Math.sin(turn);
  const a2 = [a[0] * c + b[0] * s2, a[1] * c + b[1] * s2, a[2] * c + b[2] * s2];
  b = [b[0] * c - a[0] * s2, b[1] * c - a[1] * s2, b[2] * c - a[2] * s2];
  a = a2;
  const hw = s * 0.5, hh = s * 0.5 * stretch;
  const seed = Math.abs(Math.sin(p[0] * 12.9898 + p[1] * 78.233 + p[2] * 37.719)) % 1;
  const ids = [];
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const q = [p[0] + a[0] * (u - 0.5) * 2 * hw + b[0] * (v - 0.5) * 2 * hh, p[1] + a[1] * (u - 0.5) * 2 * hw + b[1] * (v - 0.5) * 2 * hh, p[2] + a[2] * (u - 0.5) * 2 * hw + b[2] * (v - 0.5) * 2 * hh];
    const nn = norm(lerp3(f, norm([out[0] + (q[0] - p[0]) * 0.35, out[1] + (q[1] - p[1]) * 0.35, out[2] + (q[2] - p[2]) * 0.35]), 0.72));
    ids.push(B.v(q, nn, uvOf(cell, flip ? 1 - u : u, v), [shade, shade, shade], [bend(q[1]), flutter, seed, phase], [1, glow]));
  }
  B.tri(ids[0], ids[1], ids[2]);
  B.tri(ids[0], ids[2], ids[3]);
}

/**
 * A crown of lobes [{ c: [x, y, z], r, sy }] filled with cards. o: { cell, mix ([cell 2, share]), density (cards a square
 * metre of lobe), card (m), shade0 (the deepest shade), tilt (how far a card turns off the lobe's outward face), up (how
 * much the cards crowd its top), deepEvery (one card in this many sits deep inside) }.
 */
function crown(B, r, lobes, o, bend) {
  const centre = lobes.reduce((s, L) => [s[0] + L.c[0] / lobes.length, s[1] + L.c[1] / lobes.length, s[2] + L.c[2] / lobes.length], [0, 0, 0]);
  lobes.forEach((L, li) => {
    const n = Math.max(4, Math.round(L.r * L.r * o.density));
    const phase = r();
    for (let k = 0; k < n; k++) {
      // a point in the lobe's outer shell (a few deeper ones fill the gaps), more of them up and out
      // (a tree's crown is fuller up top, where the light is; a bush and a clipped ball are leafy all round)
      const up = o.up ?? 0.35;
      let d = [r() * 2 - 1, r() * 2 - 1 + up, r() * 2 - 1];
      for (let tries = 0; tries < 6 && (Math.hypot(...d) > 1 + up || Math.hypot(...d) < 0.2); tries++) d = [r() * 2 - 1, r() * 2 - 1 + up, r() * 2 - 1];
      d = norm(d);
      const deep = k % (o.deepEvery ?? 6) === 1 ? 0.35 + r() * 0.3 : 0.68 + r() * 0.34;
      const p = [L.c[0] + d[0] * L.r * deep, L.c[1] + d[1] * L.r * deep * (L.sy ?? 1), L.c[2] + d[2] * L.r * deep];
      // outward from the whole crown's middle, blended with the lobe's own (soft, one volume)
      const outC = norm([p[0] - centre[0], (p[1] - centre[1]) * 0.8, p[2] - centre[2]]);
      const out = norm(lerp3(d, outC, 0.45));
      const tl = o.tilt ?? 1.1;
      const face = norm([out[0] + (r() - 0.5) * tl, out[1] + (r() - 0.5) * tl + 0.15, out[2] + (r() - 0.5) * tl]);
      const low = smooth(0, 1, (p[1] - (centre[1] - 1.8)) / 3.2);
      const shade = Math.min(1, (o.shade0 ?? 0.5) + (1 - (o.shade0 ?? 0.5)) * (0.4 * deep + 0.6 * low) * (0.85 + 0.15 * r()));
      const useMix = o.mix && r() < o.mix[1];
      const cell = useMix ? CELLS[o.mix[0]] : CELLS[o.cell];
      const glow = useMix && o.mix[0] === "blossom" ? 0.8 : o.cell === "blossom" ? 0.8 : 0;
      card(B, p, face, out, o.card * (0.8 + r() * 0.45), r() * TAU, cell, shade, bend, 1, (li * 0.37 + phase) % 1, glow, 1, r() < 0.5);
    }
  });
}

/** A solid core inside each lobe (bush ones): no see-through gaps in a dense shrub. Its faces carry the leaf art's own leaves (bark type 4), in the shade of the ones outside it. */
const FACE = [[0.06, 0.1], [0.94, 0.1], [0.5, 0.9]]; // (a face's corners in the leaf art)
function core(B, lobes, colour, bend, k = 0.78, detail = 1) {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  const pos = ico.attributes.position;
  for (const L of lobes) {
    const ids = [];
    for (let i = 0; i < pos.count; i++) {
      const n = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const q = [L.c[0] + n[0] * L.r * k, L.c[1] + n[1] * L.r * k * (L.sy ?? 1), L.c[2] + n[2] * L.r * k];
      const sh = 0.62 + 0.4 * Math.max(0, n[1] * 0.5 + 0.5); // (the shade inside the leaves)
      ids.push(B.v(q, n, [40 + FACE[(i + Math.floor(i / 3)) % 3][0], FACE[(i + Math.floor(i / 3)) % 3][1]], [colour[0] * sh, colour[1] * sh, colour[2] * sh], [bend(q[1]), 0.3, 0, 0], [0, 0]));
    }
    for (let i = 0; i < ids.length; i += 3) B.tri(ids[i], ids[i + 1], ids[i + 2]);
  }
}

/** Small round fruit (an octahedron each) on the lobes' surfaces: bark type 2 (a flat colour). */
function fruit(B, r, lobes, n, colour, bend) {
  for (let i = 0; i < n; i++) {
    const L = lobes[Math.floor(r() * lobes.length)];
    const d = norm([r() - 0.5, r() - 0.35, r() - 0.5]);
    const c = [L.c[0] + d[0] * L.r * 0.93, L.c[1] + d[1] * L.r * 0.93, L.c[2] + d[2] * L.r * 0.93];
    const s = 0.1 + r() * 0.04;
    const pts = [[s, 0, 0], [-s, 0, 0], [0, s, 0], [0, -s, 0], [0, 0, s], [0, 0, -s]];
    const faces = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
    for (const f of faces) {
      const ids = f.map((j) => {
        const q = [c[0] + pts[j][0], c[1] + pts[j][1], c[2] + pts[j][2]];
        return B.v(q, norm(pts[j]), [20, 0], colour, [bend(q[1]), 0.4, r(), 0], [0, 0.35]);
      });
      B.tri(ids[0], ids[1], ids[2]);
    }
  }
}

// --- the species ---------------------------------------------------------------------------------------------------------------
const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
/**
 * Each species: H (its height, m: the collider's top), stiff (how far it bends), sway (its rocking pace), shake (how hard a
 * bump shakes it), fall (the leaf that falls from it), tints (its colours, picked per tree), and build(detail, r).
 */
export const SPECIES = {
  oak: {
    H: 6.4,
    stiff: 0.9,
    sway: 1.1,
    shake: 0.55,
    fall: "oneBroad",
    tints: ["#ffffff", "#e8f6d8", "#fff4d6", "#dcefd0"],
    build(d, r) {
      const B = builder(), bark = hex("#7a5638");
      const bend = (y) => Math.pow(Math.max(0, y) / 6.4, 1.7);
      const lean = [(r() - 0.5) * 0.4, (r() - 0.5) * 0.4];
      const spine = [{ p: [0, 0, 0], r: 0.42 }, { p: [0, 0.35, 0], r: 0.31 }, { p: [lean[0] * 0.5, 1.5, lean[1] * 0.5], r: 0.27 }, { p: [lean[0], 2.9, lean[1]], r: 0.22 }];
      tube(B, spine, d > 1 ? 16 : 5, bark, bend, 0, r());
      const lobes = [{ c: [lean[0], 4.35, lean[1]], r: 1.9, sy: 0.92 }];
      const nl = d > 1 ? 6 : 5;
      for (let i = 0; i < nl; i++) {
        const a = (i / nl) * TAU + r() * 0.6, dd = 1.35 + r() * 0.5;
        lobes.push({ c: [lean[0] + Math.cos(a) * dd, 3.4 + r() * 1.5, lean[1] + Math.sin(a) * dd], r: 1.15 + r() * 0.45, sy: 0.9 });
      }
      if (d > 1)
        for (const L of lobes.slice(1)) {
          const st = [lean[0] * 0.9, 2.6, lean[1] * 0.9];
          tube(B, [{ p: st, r: 0.16 }, { p: lerp3(st, L.c, 0.55), r: 0.1 }, { p: lerp3(st, L.c, 0.85), r: 0.05 }], 9, bark, bend, 0, r());
        }
      crown(B, r, lobes, { cell: "broad", density: d > 1 ? 16 : 4.4, card: d > 1 ? 1.15 : 2.2, shade0: 0.52 }, bend);
      return B.geometry();
    },
  },
  birch: {
    H: 7.4,
    stiff: 1.35,
    sway: 1.4,
    shake: 0.75,
    fall: "oneRound",
    tints: ["#ffffff", "#f4ffd8", "#fff6c8", "#e6f8d0"],
    build(d, r) {
      const B = builder(), bark = hex("#f2efe6");
      const bend = (y) => Math.pow(Math.max(0, y) / 7.4, 1.5);
      const lx = (r() - 0.5) * 0.5, lz = (r() - 0.5) * 0.5;
      const spine = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        spine.push({ p: [lx * t * t + Math.sin(t * 5) * 0.05, t * 6.8, lz * t * t], r: 0.2 * (1 - t * 0.7) + (i === 0 ? 0.06 : 0) });
      }
      tube(B, spine, d > 1 ? 16 : 4, bark, bend, 1, r());
      const lobes = [];
      const nl = d > 1 ? 6 : 4;
      for (let i = 0; i < nl; i++) {
        const t = i / (nl - 1), y = 3.3 + t * 3.6, a = r() * TAU, dd = (1 - t) * 0.55 + 0.15;
        lobes.push({ c: [lx * (y / 6.8) ** 2 + Math.cos(a) * dd, y, lz * (y / 6.8) ** 2 + Math.sin(a) * dd], r: 1.25 - t * 0.5 + r() * 0.2, sy: 1.15 });
      }
      crown(B, r, lobes, { cell: "round", density: d > 1 ? 17 : 4.5, card: d > 1 ? 0.9 : 1.8, shade0: 0.58 }, bend);
      return B.geometry();
    },
  },
  pine: {
    H: 6.9,
    stiff: 0.6,
    sway: 0.9,
    shake: 0.45,
    fall: "oneBroad",
    tints: ["#ffffff", "#e4f2ff", "#f0ffe8", "#dceee0"],
    build(d, r) {
      const B = builder(), bark = hex("#6a4632");
      const bend = (y) => Math.pow(Math.max(0, y) / 6.9, 1.6);
      tube(B, [{ p: [0, 0, 0], r: 0.33 }, { p: [0, 0.3, 0], r: 0.25 }, { p: [0, 3.5, 0], r: 0.17 }, { p: [0, 6.9, 0], r: 0.03 }], d > 1 ? 16 : 4, bark, bend, 0, r());
      const tiers = d > 1 ? 11 : 6;
      for (let i = 0; i < tiers; i++) {
        const t = i / (tiers - 1), y = 1.1 + t * 5.35, R = 2.35 * Math.pow(1 - t, 0.9) + 0.35;
        const n = Math.max(4, Math.round((d > 1 ? 10 : 6) * (1 - t * 0.5)));
        const ph = r() * TAU;
        for (let j = 0; j < n; j++) {
          const a = ph + (j / n) * TAU + (r() - 0.5) * 0.35, droop = 0.3 + r() * 0.25 + (1 - t) * 0.2;
          const dir = [Math.cos(a), 0, Math.sin(a)];
          const segs = d > 1 && R > 1.1 ? 2 : 1;
          for (let k = 0; k < segs; k++) {
            const f0 = (k + 0.55) / segs, dist = R * f0;
            const p = [dir[0] * dist, y - Math.sin(droop) * dist * 0.75 + 0.15, dir[2] * dist];
            const out = norm([dir[0], 0.5, dir[2]]);
            // the spray tilts out and down from the trunk, so it shows from the side as well as from above
            const face = norm([dir[0] * 0.8 + (r() - 0.5) * 0.25, 0.75 + (r() - 0.5) * 0.2, dir[2] * 0.8 + (r() - 0.5) * 0.25]);
            const shade = 0.42 + 0.42 * f0 + 0.16 * t;
            const s = (R / segs) * 1.5 + 0.45;
            card(B, p, face, out, s, a + Math.PI / 2 + (r() - 0.5) * 0.3, CELLS.needle, shade, bend, 0.6, (i * 0.13 + j * 0.07) % 1, 0, 0.85);
          }
        }
      }
      // the leader at the top: two crossed upright cards
      for (const a of [0, Math.PI / 2]) card(B, [0, 6.75, 0], [Math.cos(a), 0, Math.sin(a)], [0, 1, 0], 1.0, 0, CELLS.needle, 0.95, bend, 0.5, 0.5, 0, 1.3);
      return B.geometry();
    },
  },
  apple: {
    H: 5.0,
    stiff: 0.8,
    sway: 1.15,
    shake: 0.6,
    fall: "oneBroad",
    tints: ["#ffffff", "#f0ffd8", "#fffbe0", "#e2f4d4"],
    build(d, r) {
      const B = builder(), bark = hex("#6e4e3a");
      const bend = (y) => Math.pow(Math.max(0, y) / 5, 1.6);
      tube(B, [{ p: [0, 0, 0], r: 0.36 }, { p: [0, 0.3, 0], r: 0.26 }, { p: [0.12, 1.1, -0.05], r: 0.23 }, { p: [0, 1.9, 0.08], r: 0.2 }], d > 1 ? 16 : 5, bark, bend, 0, r());
      const lobes = [{ c: [0, 3.35, 0], r: 1.75, sy: 0.82 }];
      const nl = d > 1 ? 6 : 4;
      for (let i = 0; i < nl; i++) {
        const a = (i / nl) * TAU + r() * 0.5, dd = 1.5 + r() * 0.4;
        lobes.push({ c: [Math.cos(a) * dd, 2.75 + r() * 0.8, Math.sin(a) * dd], r: 1.05 + r() * 0.35, sy: 0.85 });
      }
      if (d > 1)
        for (const L of lobes.slice(1)) tube(B, [{ p: [0, 1.85, 0.05], r: 0.14 }, { p: lerp3([0, 1.85, 0], L.c, 0.6), r: 0.08 }, { p: lerp3([0, 1.85, 0], L.c, 0.9), r: 0.04 }], 9, bark, bend, 0, r());
      crown(B, r, lobes, { cell: "broad", density: d > 1 ? 15 : 4.2, card: d > 1 ? 1.0 : 2.0, shade0: 0.5 }, bend);
      if (d > 1) fruit(B, r, lobes, 16, hex("#e8322a"), bend);
      return B.geometry();
    },
  },
  maple: {
    H: 6.8,
    stiff: 1.0,
    sway: 1.05,
    shake: 0.55,
    fall: "oneGold",
    tints: ["#ffffff", "#fff0c8", "#f2ffd0", "#ffe2b0"],
    build(d, r) {
      const B = builder(), bark = hex("#806048");
      const bend = (y) => Math.pow(Math.max(0, y) / 6.8, 1.7);
      tube(B, [{ p: [0, 0, 0], r: 0.4 }, { p: [0, 0.35, 0], r: 0.3 }, { p: [0, 2.0, 0], r: 0.25 }, { p: [0.05, 3.2, 0], r: 0.2 }], d > 1 ? 16 : 5, bark, bend, 0, r());
      const lobes = [{ c: [0, 4.8, 0], r: 2.0, sy: 0.85 }];
      const nl = d > 1 ? 7 : 5;
      for (let i = 0; i < nl; i++) {
        const a = (i / nl) * TAU + r() * 0.5, dd = 1.9 + r() * 0.5;
        lobes.push({ c: [Math.cos(a) * dd, 3.8 + r() * 1.4, Math.sin(a) * dd], r: 1.25 + r() * 0.45, sy: 0.85 });
      }
      if (d > 1)
        for (const L of lobes.slice(1)) tube(B, [{ p: [0, 2.9, 0], r: 0.17 }, { p: lerp3([0, 2.9, 0], L.c, 0.55), r: 0.1 }, { p: lerp3([0, 2.9, 0], L.c, 0.85), r: 0.05 }], 9, bark, bend, 0, r());
      crown(B, r, lobes, { cell: "broad", density: d > 1 ? 14 : 4, card: d > 1 ? 1.2 : 2.3, shade0: 0.5 }, bend);
      return B.geometry();
    },
  },
  cherry: {
    H: 5.2,
    stiff: 0.95,
    sway: 1.2,
    shake: 0.65,
    fall: "onePetal",
    tints: ["#ffffff", "#fff0f8", "#ffe4f0", "#f8f0ff"],
    build(d, r) {
      const B = builder(), bark = hex("#5a3634");
      const bend = (y) => Math.pow(Math.max(0, y) / 5.2, 1.6);
      tube(B, [{ p: [0, 0, 0], r: 0.33 }, { p: [0, 0.3, 0], r: 0.24 }, { p: [-0.1, 1.2, 0.08], r: 0.21 }, { p: [0.06, 2.1, 0], r: 0.17 }], d > 1 ? 16 : 5, bark, bend, 3, r());
      const lobes = [{ c: [0, 3.55, 0], r: 1.65, sy: 0.75 }];
      const nl = d > 1 ? 6 : 4;
      for (let i = 0; i < nl; i++) {
        const a = (i / nl) * TAU + r() * 0.5, dd = 1.7 + r() * 0.5;
        lobes.push({ c: [Math.cos(a) * dd, 3.0 + r() * 0.9, Math.sin(a) * dd], r: 1.05 + r() * 0.35, sy: 0.72 });
      }
      if (d > 1)
        for (const L of lobes.slice(1)) tube(B, [{ p: [0.05, 2.05, 0], r: 0.13 }, { p: lerp3([0, 2.05, 0], L.c, 0.6), r: 0.07 }, { p: lerp3([0, 2.05, 0], L.c, 0.92), r: 0.035 }], 9, bark, bend, 3, r());
      crown(B, r, lobes, { cell: "blossom", mix: ["broad", 0.18], density: d > 1 ? 15 : 4.2, card: d > 1 ? 1.0 : 2.0, shade0: 0.62 }, bend);
      return B.geometry();
    },
  },
  shrub: {
    H: 1.3,
    stiff: 1.1,
    sway: 1.6,
    shake: 1.0,
    bush: true,
    fall: "oneBroad",
    tints: ["#ffffff", "#ecffd8", "#fff8dc", "#dff2d8"],
    build(d, r) {
      const B = builder();
      const bend = (y) => Math.pow(Math.max(0, y) / 1.3, 1.3);
      const lobes = [{ c: [0, 0.62, 0], r: 0.78, sy: 0.85 }];
      for (let i = 0; i < (d > 1 ? 4 : 3); i++) {
        const a = (i / 4) * TAU + r() * 0.8, dd = 0.55 + r() * 0.25;
        lobes.push({ c: [Math.cos(a) * dd, 0.42 + r() * 0.3, Math.sin(a) * dd], r: 0.5 + r() * 0.2, sy: 0.85 });
      }
      crown(B, r, lobes, { cell: "broad", density: d > 1 ? 56 : 8, card: d > 1 ? 0.44 : 1.15, shade0: 0.44, tilt: 0.8, up: 0.1, deepEvery: 3 }, bend);
      return B.geometry();
    },
  },
  azalea: {
    H: 1.25,
    stiff: 1.1,
    sway: 1.6,
    shake: 1.0,
    bush: true,
    fall: "onePetal",
    tints: ["#ffffff", "#ffe6f6", "#f4e8ff", "#ffeef0"],
    build(d, r) {
      const B = builder();
      const bend = (y) => Math.pow(Math.max(0, y) / 1.25, 1.3);
      const lobes = [{ c: [0, 0.6, 0], r: 0.72, sy: 0.82 }];
      for (let i = 0; i < (d > 1 ? 4 : 3); i++) {
        const a = (i / 4) * TAU + r() * 0.8, dd = 0.5 + r() * 0.25;
        lobes.push({ c: [Math.cos(a) * dd, 0.42 + r() * 0.25, Math.sin(a) * dd], r: 0.48 + r() * 0.18, sy: 0.85 });
      }
      crown(B, r, lobes, { cell: "broad", mix: ["blossom", 0.45], density: d > 1 ? 56 : 8, card: d > 1 ? 0.42 : 1.1, shade0: 0.46, tilt: 0.8, up: 0.1, deepEvery: 3 }, bend);
      return B.geometry();
    },
  },
  // a big, dense bush to hide in: a solid leafy core (no see-through gaps) taller than a Sendling and as wide as two,
  // its leaf cards thick all round it; walk in and you're hidden (HIDE)
  hideout: {
    H: 2.4,
    stiff: 1.0,
    sway: 1.4,
    shake: 0.9,
    bush: true,
    hide: true,
    fall: "oneBroad",
    tints: ["#ffffff", "#e6f8d4", "#f2f8dc", "#dcefd2"],
    build(d, r) {
      const B = builder();
      const bend = (y) => Math.pow(Math.max(0, y) / 2.4, 1.3);
      const lobes = [{ c: [0, 1.26, 0], r: 1.28, sy: 0.86 }];
      // (its skirt of lobes comes down into the grass all round: no gap under it to see feet through)
      const n = d > 1 ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r() * 0.6, dd = 0.72 + r() * 0.2;
        lobes.push({ c: [Math.cos(a) * dd, 0.5 + r() * 0.35, Math.sin(a) * dd], r: 0.85 + r() * 0.2, sy: 0.9 });
      }
      core(B, lobes, hex("#3f7a34"), bend, 0.86, d > 1 ? 1 : 0);
      crown(B, r, lobes, { cell: "broad", density: d > 1 ? 31 : 6, card: d > 1 ? 0.56 : 1.4, shade0: 0.44, tilt: 0.8, up: 0.1, deepEvery: 3 }, bend);
      return B.geometry();
    },
  },
  boxwood: {
    H: 1.3,
    stiff: 0.55,
    sway: 1.8,
    shake: 0.8,
    bush: true,
    fall: "oneRound",
    tints: ["#ffffff", "#eaf6e0", "#f4fbe4"],
    build(d, r) {
      const B = builder();
      const bend = (y) => Math.pow(Math.max(0, y) / 1.3, 1.2);
      // a clipped ball: a solid core, its leaf cards lying close to the surface
      const lobes = [{ c: [0, 0.74, 0], r: 0.74, sy: 0.95 }];
      core(B, lobes, hex("#3f7a34"), bend, 0.84, d > 1 ? 2 : 0);
      crown(B, r, lobes, { cell: "round", density: d > 1 ? 190 : 20, card: d > 1 ? 0.4 : 0.8, shade0: 0.6, tilt: 0.3, up: 0, deepEvery: 12 }, bend);
      return B.geometry();
    },
  },
};
// hiding in a big bush: how far its core reaches (× its scale), how far in from that edge a body must stand, the core's
// top (× its height scale), a body's height, and how much further out you are before you've left it
export const HIDE = { r: 1.05, edge: 0.4, top: 2.05, body: 1.8, out: 0.3 };
/** Does hiding bush t (a planted one: x, z, sx, sy) hide a body standing at (x, y, z) (its feet)? */
export function hides(t, x, y, z, slack = 0) {
  return Math.hypot(t.x - x, t.z - z) <= HIDE.r * t.sx - HIDE.edge + slack && y >= -1.5 && y + HIDE.body <= HIDE.top * t.sy + slack;
}
/** Species sp's two geometries, [far, near], each from its own seed (every player builds the same plant). */
export function speciesGeometry(sp) {
  return [SPECIES[sp].build(1, rng(Math.floor(hash01(sp, 6) * 1e9))), SPECIES[sp].build(2, rng(Math.floor(hash01(sp, 5) * 1e9)))];
}
/**
 * Trees a map find keeps (game/meta/finds.json `tree`): each stands on its find's spot as its species, whatever the
 * scatter drew there (a scattered tree's spot, and so its species, moves whenever anything placed before it does). A
 * scattered tree within KEEP_ROOM of one gives way.
 */
// (u: the same tree in the Crystal Palace's world, on its find's twin: universe-twins.json trees, checked by universe.test.mjs)
export const KEPT = [{ kind: "tree", region: "valley", sp: "maple", x: 100.3, z: 52, find: "leaves", u: { region: "quarter", x: -32.51, z: 137.63 } }]; // the Falling Leaves' maple
const KEEP_ROOM = 3;

/** Which species a tree of `kind` in region r becomes (by its spot, the same for every player). */
const PICK = {
  "tree:kingdom": [["oak", 0.62], ["birch", 0.38]],
  "pine:kingdom": [["pine", 1]],
  "bush:kingdom": [["shrub", 0.5], ["azalea", 0.25], ["hideout", 0.25]],
  "tree:valley": [["apple", 0.4], ["maple", 0.35], ["cherry", 0.25]],
  "bush:valley": [["shrub", 0.4], ["azalea", 0.35], ["hideout", 0.25]],
  "bush:town": [["boxwood", 1]],
  "bush:sendlings": [["azalea", 0.45], ["boxwood", 0.3], ["hideout", 0.25]],
};
export function speciesFor(kind, region, x, z) {
  const list = PICK[`${kind}:${region}`] ?? biomeOf(region)?.trees?.[kind] ?? PICK[`${kind}:kingdom`] ?? [["shrub", 1]];
  let h = hash01(`${region}:${x.toFixed(2)}:${z.toFixed(2)}`, 31);
  for (const [sp, w] of list) if ((h -= w) < 0) return sp;
  return list.at(-1)[0];
}

// --- the shaders ------------------------------------------------------------------------------------------------------------
const VERT_HEAD = /* glsl */ `
attribute vec4 aWind;
attribute vec2 aLeaf;
attribute vec3 aTint;
attribute vec4 aShake;
attribute vec4 aVar;
uniform float uTreeT;
uniform vec4 uSway; // wind response, rocking pace, shake response, push response
varying vec2 vLeaf;
varying vec3 vTint;
varying float vGhost;
${PLANT_GLSL}
`;
// the bend: the wind (and, for bushes, the grass's push field) at the root, its own lean and rocking, a shake that dies away,
// the leaves' flutter; added in world metres after the instance's transform (tDisp)
const VERT_BEND = /* glsl */ `
vec3 tRoot = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
float tSc = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
vec2 tw = windAt(tRoot.xz) * uSway.x;
#ifdef TREE_PUSH
tw += pushAt(tRoot.xz) * uSway.w;
#endif
float tg = length(tw);
vec2 tdir = tg > 1e-4 ? tw / tg : vec2(1.0, 0.0);
float tph = tRoot.x * 0.31 + tRoot.z * 0.23 + aVar.w * 6.2831;
float tosc = sin(uWT * uSway.y + tph) * 0.6 + sin(uWT * uSway.y * 2.13 + tph * 1.7) * 0.25;
vec2 tbend = tdir * tg * (0.72 + 0.4 * tosc) + vec2(-tdir.y, tdir.x) * tg * 0.16 * sin(uWT * uSway.y * 1.37 + tph);
tbend += aVar.xy;
float tage = uTreeT - aShake.w;
float tshk = (tage >= 0.0 && tage < 4.0) ? aShake.z * exp(-tage * 2.4) : 0.0;
tbend += aShake.xy * tshk * sin(tage * 13.0) * uSway.z;
// each lobe rocks on its own a little
tbend += tdir * (tg * 0.1 + tshk * 0.12) * sin(uWT * uSway.y * 2.7 + aWind.w * 6.2831 + tph) * aWind.y;
vec3 tDisp = vec3(tbend.x, -dot(tbend, tbend) * 0.3, tbend.y) * aWind.x * tSc;
vec3 tN = normalize(mat3(instanceMatrix) * normal);
float tfl = aWind.y * (0.012 + 0.045 * min(tg, 1.3) + 0.11 * tshk);
tDisp += tN * tfl * sin(uWT * 10.0 + aWind.z * 6.2831 + tph) * tSc;
vLeaf = aLeaf;
vTint = aTint;
vGhost = aVar.z;
`;
const PROJECT = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition.xyz += tDisp;
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;
const WORLDPOS = /* glsl */ `
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
  vec4 worldPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    worldPosition = instanceMatrix * worldPosition;
  #endif
  worldPosition.xyz += tDisp;
  worldPosition = modelMatrix * worldPosition;
#endif
`;
// the map: leaves sample the atlas; bark doesn't (its uv is the bark's own frame)
const MAP = /* glsl */ `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = vLeaf.x > 0.5 ? texture2D( map, vMapUv ) : vec4( 1.0 );
  if (vLeaf.x > 0.5) {
    // (smaller in the picture, a leaf's cut-out blurs into its gaps: what's left of it counts for more, so a crown is as full far off as near)
    vec2 tpx = vMapUv * vec2(textureSize(map, 0));
    vec2 tdx = dFdx(tpx), tdy = dFdy(tpx);
    sampledDiffuseColor.a *= 1.0 + 0.24 * max(0.0, 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy))));
  }
  diffuseColor *= sampledDiffuseColor;
#endif
`;
// bark: ridges that wander up the trunk, broken by cracks (rough bark); a birch's white with dark marks; a flat colour
// for fruit; a cherry's dark bark ringed with pale lenticels. Its pattern darkens the grooves and bumps the normal.
const BARK = /* glsl */ `
float tBarkH = 0.0;
if (vLeaf.x < 0.5) {
  float bt = floor(vMapUv.x / 10.0 + 0.001);
  float bu = vMapUv.x - bt * 10.0, bv = vMapUv.y;
  if (bt < 0.5) {
    float wob = sin(bv * 2.3 + bu * 17.0) * 0.6 + sin(bv * 5.1 - bu * 9.0) * 0.3;
    float rdg = 0.5 + 0.5 * sin(bu * 6.2831 * 6.0 + wob * 2.2);
    // (small plates over the big ridges, each its own shade)
    float fine = 0.5 + 0.5 * sin(bu * 6.2831 * 17.0 + wob * 6.0 + sin(bv * 11.0) * 1.3), plate = fract(sin(floor(bu * 17.0 + wob) * 12.9 + floor(bv * 6.0 + fine * 0.7) * 78.2) * 43758.5);
    rdg = mix(rdg, fine, 0.42);
    float crk = smoothstep(0.82, 0.98, sin(bv * 7.0 + floor(bu * 12.0) * 2.3) * 0.5 + 0.5) * (1.0 - rdg);
    tBarkH = rdg * (1.0 - crk);
    diffuseColor.rgb *= mix(0.42, 1.12, tBarkH) * (0.86 + 0.26 * plate);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))) * vec3(1.05, 1.0, 0.92), 0.38); // (weathered: greyer than the wood under it)
  } else if (bt < 1.5) {
    // paper bark: short dark dashes round the trunk, chevrons under old boughs, curls of peeling skin, black and split at the foot
    vec2 bc = vec2(bu * 7.0, bv * 9.0), bi = floor(bc), bf = fract(bc) - 0.5; float br = fract(sin(dot(bi, vec2(12.9898, 78.233))) * 43758.5), bs = fract(br * 57.3);
    float dash = step(0.45, br) * smoothstep(0.1 + 0.06 * bs, 0.03, abs(bf.y + (bs - 0.5) * 0.5 + 0.05 * sin(bf.x * 9.0 + br * 6.0))) * smoothstep(0.16 + 0.3 * bs, 0.08 + 0.26 * bs, abs(bf.x));
    vec2 vc = vec2(bu * 2.0 + floor(bv * 0.8) * 0.37, bv * 0.8), vf = fract(vc) - 0.5; float cw = 0.05 * smoothstep(0.26, 0.0, abs(vf.x)), chev = smoothstep(cw, cw * 0.4, abs(vf.y + abs(vf.x) * 0.5 - 0.1)) * step(0.01, cw);
    float fr = sin(bu * 6.2831 * 5.0 + sin(bv * 6.0) * 1.4) * 0.5 + 0.5, foot = smoothstep(1.1, 0.1, bv + 0.45 * fr), curl = 0.5 + 0.5 * sin(bv * 23.0 + sin(bu * 6.2831 * 2.0) * 2.0 + sin(bv * 3.1) * 4.0);
    float dark = clamp(max(dash * 0.85, chev * 0.9) * smoothstep(0.2, 0.9, bv) + foot * (0.45 + 0.5 * fr), 0.0, 1.0);
    tBarkH = (1.0 - 0.5 * dark) * (0.94 + 0.06 * curl);
    diffuseColor.rgb = vec3(0.71, 0.69, 0.64) * (0.88 + 0.12 * curl) * (0.86 + 0.22 * fract(br * 7.0 + 0.3 * bs)) * mix(vec3(1.0), vec3(1.05, 0.86, 0.72), 0.5 * smoothstep(0.6, 1.0, curl * fract(br * 13.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.066, 0.06), dark);
  } else if (bt < 2.5) {
    tBarkH = 0.5;
  } else if (bt > 3.5) {
    // the leaf art itself, its gaps filled with leaf shade: a wall of leaves, not a painted ball
    vec4 lf = texture2D(map, (vec2(bu, bv) * 252.0 + 2.0) / vec2(512.0, 640.0));
    tBarkH = lf.g;
    diffuseColor.rgb *= lf.rgb * mix(0.8, 4.4, lf.a);
  } else {
    float row = floor(bv * 14.0), lent = smoothstep(0.32, 0.1, abs(fract(bv * 14.0) - 0.5)) * smoothstep(0.1, 0.3, 0.5 * sin(bu * 6.2831 * 2.0 + row * 2.4) - 0.1 * fract(row * 0.37));
    float rdg = 0.5 + 0.5 * sin(bu * 6.2831 * 3.0 + sin(bv * 3.0) * 0.8);
    tBarkH = rdg * 0.4 + lent * 0.6;
    diffuseColor.rgb *= mix(0.72, 1.05, rdg);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.38, 0.33), lent * 0.42);
  }
}
`;

/** The plants' material: a matte finish over the leaf atlas, bent in the vertex shader, bark drawn, light through leaves. */
function treeMaterial(shared, own, { push = false, snow = false, clumps = false } = {}) {
  // (Lambert: leaves and bark have no shine to speak of, and a crown is many layers deep, so each fragment stays cheap)
  const m = new THREE.MeshLambertMaterial({ map: leafAtlas(), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 });
  m.alphaToCoverage = true;
  m.name = push ? "PlantBush" : snow ? "PlantTreeSnow" : "PlantTree";
  if (push) m.defines = { TREE_PUSH: "" };
  if (snow) m.defines = { TREE_SNOW: "" }; // (the ski mountains' pines: snow lying on whatever faces up, uSnow of it)
  if (clumps) m.defines.SNOW_CLUMPS = ""; // (in heaps on the boughs, the green between them)
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BEND}`)
      .replace("#include <project_vertex>", PROJECT)
      .replace("#include <worldpos_vertex>", WORLDPOS);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunDir;\nuniform vec3 uSunCol;\nuniform float uNightGlow;\nvarying vec2 vLeaf;\nvarying vec3 vTint;\nvarying float vGhost;\n#ifdef TREE_SNOW\nuniform float uSnow;\n#endif")
      // (the bush you're hidden in: a stipple, so you still see yourself in it; no one else's view changes)
      .replace("#include <map_fragment>", `${MAP}\nif (vGhost > 0.01 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5) < vGhost * 0.8) discard;`)
      .replace("#include <color_fragment>", `#include <color_fragment>\nif (vLeaf.x > 0.5) diffuseColor.rgb *= vTint; // (the leaves' color, never the bark's)\n${BARK}`)
      // leaves: soft normals that never flip (the crown is one volume); bark: its grooves bump the normal
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        normal = normalize(vNormal);
        if (vLeaf.x < 0.5) {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dbx = dFdx(tBarkH), dby = dFdy(tBarkH);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dbx * r1 + dby * r2);
          normal = normalize(abs(det) * normal - grad * 0.35);
        }
        nonPerturbedNormal = normal;
        #ifdef TREE_SNOW
        {
          float upF = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
          #ifdef SNOW_CLUMPS
          vec3 wq = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
          float heap = 0.5 + 0.28 * sin(wq.x * 2.3 + 1.6 * sin(wq.y * 2.9)) * sin(wq.z * 2.1 + wq.y * 1.9) + 0.22 * sin(wq.x * 5.3 + wq.y * 4.1) * sin(wq.z * 5.9 - wq.y * 3.3);
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.8, vec3(0.92, 0.95, 1.0), smoothstep(0.42, 0.6, upF * 0.5 + heap * 0.42 + (uSnow - 0.5) * 0.7) * 0.94);
          #else
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 1.0), uSnow * smoothstep(0.05, 0.55, upF) * (0.5 + 0.5 * vLeaf.x));
          #endif
        }
        #endif`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          vec3 tL = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          vec3 tV = normalize(vViewPosition);
          float back = pow(clamp(dot(-tV, tL), 0.0, 1.0), 3.0);
          float through = clamp(-dot(normal, tL), 0.0, 1.0);
          totalEmissiveRadiance += diffuseColor.rgb * uSunCol * vLeaf.x * (back * 0.42 + through * 0.16);
          float rimF = pow(1.0 - abs(dot(normal, tV)), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * vLeaf.x * rimF * 0.12;
          totalEmissiveRadiance += diffuseColor.rgb * vLeaf.y * uNightGlow;
        }`,
      );
  };
  m.customProgramCacheKey = () => (push ? "sendTreeBush2" : snow ? `sendTreeSnow2${clumps ? "c" : ""}` : "sendTree2");
  return m;
}
/** Its shadow: the same bend, cut out by the same leaves. */
function treeDepth(shared, own, { push = false } = {}) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafAtlas(), alphaTest: 0.5, side: THREE.DoubleSide });
  m.name = "PlantTreeDepth";
  if (push) m.defines = { TREE_PUSH: "" };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BEND}`)
      .replace("#include <project_vertex>", PROJECT);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vLeaf;\nvarying vec3 vTint;").replace("#include <map_fragment>", MAP);
  };
  m.customProgramCacheKey = () => (push ? "sendTreeBushDepth1" : "sendTreeDepth1");
  return m;
}

// --- the falling leaves: animated on the GPU from where and when they let go ------------------------------------------------
const LEAF_VERT = /* glsl */ `
attribute vec4 aStart;  // x, y, z, the moment it let go
attribute vec4 aDrift;  // its push (x, z), its seed, which leaf (0 broad, 1 round, 2 petal, 3 gold)
attribute vec3 aCol;
uniform float uTreeT;
uniform vec4 uCells[4];
varying vec2 vUv;
varying vec3 vCol;
varying float vFade;
varying vec3 vNrm;
#include <fog_pars_vertex>
void main() {
  float age = uTreeT - aStart.w;
  float fallV = 0.75 + aDrift.z * 0.6;
  float land = max(0.0, (aStart.y - 0.03) / fallV);
  float a = min(age, land);
  float life = land + 2.5;
  vFade = (age < 0.0 || age > life) ? 0.0 : 1.0 - smoothstep(life - 1.2, life, age);
  float s = 0.24 * step(0.0, age) * step(age, life);
  vec3 p = vec3(aStart.x, aStart.y - fallV * a, aStart.z);
  p.xz += aDrift.xy * (1.0 - exp(-a * 1.4));
  // it flutters side to side and tumbles on the way down, then lies flat
  float sw = sin(a * (2.0 + aDrift.z * 1.5) + aDrift.z * 20.0);
  p.x += sw * 0.35 * min(a, 1.0);
  p.z += cos(a * (1.7 + aDrift.z) + aDrift.z * 13.0) * 0.3 * min(a, 1.0);
  float landed = step(land, age);
  float ang = a * (3.0 + aDrift.z * 4.0) + aDrift.z * 6.2831;
  vec3 ax = normalize(vec3(cos(ang), sin(ang * 0.7) * 0.6, sin(ang)));
  vec3 ay = normalize(cross(ax, vec3(0.3, 1.0, 0.2)));
  ax = mix(ax, vec3(1.0, 0.0, 0.0), landed);
  ay = mix(ay, vec3(0.0, 0.0, 1.0), landed);
  vNrm = normalize(mix(cross(ax, ay), vec3(0.0, 1.0, 0.0), landed));
  vec3 w = p + (ax * position.x + ay * position.y) * s;
  vec4 c = uCells[int(aDrift.w)];
  vUv = c.xy + (position.xy * 0.5 + 0.5) * c.zw;
  vCol = aCol;
  vec4 mvPosition = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const LEAF_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uSunDir, uSunCol, uAmb;
varying vec2 vUv;
varying vec3 vCol;
varying float vFade;
varying vec3 vNrm;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.5 || vFade < 0.01) discard;
  vec3 col = t.rgb * vCol * (uAmb + uSunCol * (0.35 + 0.65 * abs(dot(vNrm, uSunDir))));
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
  if (vFade < 0.999 && fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) > vFade) discard;
}`;

/**
 * The trees and bushes. createTrees({ root, flora, colliders }) in buildProps; plant(kind, region, pts, rnd) as each
 * region is scattered (it draws exactly what the old props drew and adds the trunks' colliders); finish(); update(t) every
 * frame; cull(cam, far) four times a second.
 */
export function createTrees({ root, flora, colliders }) {
  const group = new THREE.Group();
  group.name = "trees";
  group.matrixAutoUpdate = false;
  root.add(group);
  const list = []; // { kind, sp, region, x, z, yaw, sx, sy, sz, cy, cr, mesh: { attr, i, near, far } }
  const own = {
    uTreeT: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uNightGlow: { value: 0 },
  };
  let ownNight = null; // (set by sun(): a land with no day clock)
  const geos = {}; // species → [far, near]
  const mats = {};
  const chunks = []; // { near, far, x, z, r, sp }
  const stat = { trees: 0, near: 0, far: 0, calls: 0, shakes: 0, leaves: 0 };

  /**
   * Plants `pts` ([x, z] each, or [x, z, y] on ground that isn't level: Send Golf's course) of `kind` (tree, pine or bush) in region r, drawing from `rnd` exactly as the old props did
   * (a bush: its scale and turn; a tree or pine: its scale, turn and height), so everything placed after keeps its spot.
   */
  function plant(kind, region, pts, rnd) {
    const keeps = KEPT.flatMap((k) => [k, k.u && { ...k, ...k.u }]).filter((k) => k && k.kind === kind && k.region === region); // (either world's: their regions differ)
    for (const [x, z, y = 0] of pts) {
      let sc, yaw, sy;
      if (kind === "bush") {
        sc = 0.8 + rnd() * 0.45;
        yaw = rnd() * TAU;
        sy = sc;
      } else {
        sc = 0.8 + rnd() * 0.5;
        yaw = rnd() * TAU;
        sy = sc * (0.9 + rnd() * 0.25);
      }
      if (keeps.some((k) => Math.hypot(x - k.x, z - k.z) < KEEP_ROOM)) continue; // (a kept tree's room: its draws are taken all the same)
      add(kind, speciesFor(kind, region, x, z), region, x, y, z, yaw, sc, sy);
    }
    for (const k of keeps) if (!list.some((t) => t.kept === k)) add(kind, k.sp, region, k.x, 0, k.z, hash01(k.find, 3) * TAU, 1.2, 1.3, k);
  }
  function add(kind, sp, region, x, y, z, yaw, sc, sy, kept = null) {
    const S = SPECIES[sp];
    if (S.hide) (sc = Math.max(1, sc) * 1.05), (sy = sc); // (big enough to hide in, whatever the stream drew)
    if (kind !== "bush") colliders.circle({ x, z, r: (kind === "pine" ? 0.3 : 0.35) * sc, y0: 0, y1: S.H * sy * 0.97, wall: true, walk: false, tag: kind });
    // its crown, for brushes and bumps: a sphere round the leaves
    const cy = S.hide ? 1.12 * sy : S.bush ? 0.62 * sy : (S.H - (sp === "pine" ? 3.2 : 2.1)) * sy, cr = S.hide ? 1.3 * sc : S.bush ? 0.85 * sc : (sp === "pine" ? 2.0 : sp === "birch" ? 1.6 : 2.4) * sc;
    list.push({ kind, sp, region, x, y, z, yaw, sx: sc, sy, sz: sc, cy, cr, mesh: null, inside: 0, at: -9, ghost: 0, kept });
  }

  /** finish() a step at a time (engine/breath.js inSteps()). */
  function* growing() {
    const shared = flora?.shared ?? {};
    yield* leafSteps();
    leafU.uMap.value = leafAtlas();
    for (const sp of Object.keys(SPECIES)) {
      if (!list.some((t) => t.sp === sp)) continue;
      yield;
      geos[sp] = speciesGeometry(sp);
      const push = Boolean(SPECIES[sp].bush);
      const key = push ? "bush" : "tree";
      // each family sways its own way (wind response, rocking pace, shake response, push response)
      const fam = { ...own, uSway: { value: push ? new THREE.Vector4(0.16, 1.7, 0.75, 0.55) : new THREE.Vector4(0.22, 1.1, 0.5, 0) } };
      mats[key] ??= { mat: treeMaterial(shared, fam, { push }), depth: treeDepth(shared, fam, { push }) };
    }
    // one mesh per species per cell (the near and the far share the instances)
    const cells = new Map();
    for (const t of list) {
      const k = `${t.region}|${t.sp}|${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(t);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    for (const [k, ts] of cells) {
      yield;
      const [region, sp] = k.split("|");
      const S = SPECIES[sp];
      const n = ts.length;
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const shake = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const vary = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      const im = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
      ts.forEach((t, i) => {
        e.set(0, t.yaw, 0);
        q.setFromEuler(e);
        m4.compose(p.set(t.x, t.y ?? 0, t.z), q, s.set(t.sx, t.sy, t.sz));
        m4.toArray(im.array, i * 16);
        // its own colour (a little lighter, darker, warmer or cooler) and lean
        const h = (salt) => hash01(`${t.x.toFixed(2)},${t.z.toFixed(2)}`, salt);
        col.set(S.tints[Math.floor(h(1) * S.tints.length)]).multiplyScalar(0.88 + h(2) * 0.2);
        tint.setXYZ(i, col.r, col.g, col.b);
        const la = h(3) * TAU, lm = S.bush ? 0 : h(4) * 0.18;
        vary.setXYZW(i, Math.cos(la) * lm, Math.sin(la) * lm, 0, h(5));
        shake.setXYZW(i, 0, 0, 0, -99);
        t.mesh = { shake, vary, i };
      });
      const lod = geos[sp].map((g, d) => {
        const geo = new THREE.BufferGeometry();
        geo.index = g.index;
        for (const a of ["position", "normal", "uv", "color", "aWind", "aLeaf"]) geo.setAttribute(a, g.attributes[a]);
        geo.setAttribute("aTint", tint);
        geo.setAttribute("aShake", shake);
        geo.setAttribute("aVar", vary);
        const M = mats[S.bush ? "bush" : "tree"];
        const mesh = new THREE.InstancedMesh(geo, M.mat, n);
        mesh.instanceMatrix = im;
        mesh.name = `${ts[0].kind}-${region}-${sp}${d ? "" : "-far"}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = M.depth;
        mesh.matrixAutoUpdate = false;
        mesh.computeBoundingSphere();
        mesh.boundingSphere.radius += 2;
        mesh.visible = d === 1; // (the near ones show until the first cull: renderer.compile() builds their programs up front)
        group.add(mesh);
        return mesh;
      });
      const bs = lod[1].boundingSphere;
      chunks.push({ far: lod[0], near: lod[1], x: bs.center.x, z: bs.center.z, r: bs.radius, sp });
      for (const t of ts) (t.mesh.near = lod[1]), (t.mesh.far = lod[0]);
    }
    stat.trees = list.length;
    buildGrid();
  }

  // --- who's touching what: a grid of 8 m cells over the trees --------------------------------------------------------------
  const grid = new Map();
  const gk = (i, j) => (i + 2048) * 4096 + (j + 2048);
  function buildGrid() {
    list.forEach((t, idx) => {
      const r = t.cr + 1;
      for (let i = Math.floor((t.x - r) / 8); i <= Math.floor((t.x + r) / 8); i++)
        for (let j = Math.floor((t.z - r) / 8); j <= Math.floor((t.z + r) / 8); j++) {
          const k = gk(i, j);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(idx);
        }
    });
  }
  /** Is this tree mown away (a quirk stands where a bush was: its matrix is zero)? */
  const mown = (t) => t.mesh.near.instanceMatrix.array[t.mesh.i * 16] === 0;

  // --- falling leaves ----------------------------------------------------------------------------------------------------
  const leafGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  leafGeo.index = quad.index;
  leafGeo.setAttribute("position", quad.attributes.position);
  const lStart = new THREE.InstancedBufferAttribute(new Float32Array(LEAVES * 4).fill(-1e6), 4).setUsage(THREE.DynamicDrawUsage);
  const lDrift = new THREE.InstancedBufferAttribute(new Float32Array(LEAVES * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const lCol = new THREE.InstancedBufferAttribute(new Float32Array(LEAVES * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  leafGeo.setAttribute("aStart", lStart);
  leafGeo.setAttribute("aDrift", lDrift);
  leafGeo.setAttribute("aCol", lCol);
  leafGeo.instanceCount = LEAVES;
  leafGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const cellVec = (c) => new THREE.Vector4(c[0] / AW, c[1] / AH, c[2] / AW, c[3] / AH);
  const leafU = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: null }, uCells: { value: [] }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.4, 0.4, 0.45) } }]);
  leafU.uCells.value = [cellVec(CELLS.oneBroad), cellVec(CELLS.oneRound), cellVec(CELLS.onePetal), cellVec(CELLS.oneGold)];
  leafU.uTreeT = own.uTreeT;
  const leafMat = new THREE.ShaderMaterial({ uniforms: leafU, vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, side: THREE.DoubleSide, fog: true });
  leafMat.name = "fallingLeaves";
  const leaves = new THREE.Mesh(leafGeo, leafMat);
  leaves.name = "falling-leaves";
  leaves.frustumCulled = false;
  group.add(leaves); // (shown until the first frame, so its program is built up front; then only while leaves fall)
  let nextLeaf = 0, leavesUntil = 0;
  const FALL = { oneBroad: 0, oneRound: 1, onePetal: 2, oneGold: 3 };
  function drop(t, n, dx, dz, now) {
    const S = SPECIES[t.sp];
    for (let i = 0; i < n; i++) {
      const k = nextLeaf;
      nextLeaf = (nextLeaf + 1) % LEAVES;
      const a = Math.random() * TAU, rr = Math.sqrt(Math.random()) * t.cr * 0.8;
      const y = t.cy + (Math.random() - 0.3) * t.cr * 0.8;
      lStart.setXYZW(k, t.x + Math.cos(a) * rr, Math.max(0.3, y), t.z + Math.sin(a) * rr, now + Math.random() * 0.25);
      let cell = FALL[S.fall];
      if (S.fall === "onePetal" && Math.random() < 0.3) cell = 0; // a leaf among the petals
      if (S.fall === "oneBroad" && t.sp === "maple" && Math.random() < 0.5) cell = 3;
      lDrift.setXYZW(k, dx * (0.6 + Math.random()) + (Math.random() - 0.5) * 0.8, dz * (0.6 + Math.random()) + (Math.random() - 0.5) * 0.8, Math.random(), cell);
      const v = 0.85 + Math.random() * 0.25;
      lCol.setXYZ(k, v, v, v);
      leavesUntil = Math.max(leavesUntil, now + 0.25 + (y + 0.5) / 0.75 + 2.6);
    }
    for (const a of [lStart, lDrift, lCol]) a.needsUpdate = true;
    leaves.visible = true;
    stat.leaves += n;
  }

  // --- shaking: you, and the others near you -----------------------------------------------------------------------------------
  let world = null, last = 0;
  const others = new Map(); // entity → { x, y, z, vx, vy, vz, id }
  let nextId = 1;
  const off = bus.on("ready", ({ world: w }) => {
    world = w;
    w.trees = api;
  });
  leafGeo.addEventListener("dispose", off); // (a game's own page has no world to wait for: a place you leave is let go)
  const phone = lightChip();
  /** Sets tree t shaking: from direction (dx, dz), strength k (0..1). */
  function shake(t, dx, dz, k, now, mine, dist) {
    const S = SPECIES[t.sp];
    const l = Math.hypot(dx, dz);
    const ux = l > 1e-3 ? dx / l : 1, uz = l > 1e-3 ? dz / l : 0;
    const A = t.mesh.shake;
    A.setXYZW(t.mesh.i, ux, uz, Math.min(1.2, k) * S.shake * (t.kind === "bush" ? 0.55 : 1), now);
    A.needsUpdate = true;
    t.at = now;
    stat.shakes++;
    if (!reducedMotion()) drop(t, Math.max(1, Math.round((t.kind === "bush" ? 1 : 2) + k * (t.kind === "bush" ? 3 : 6) * (phone ? 0.6 : 1))), ux * k, uz * k, now);
    // yours centred; another's from the tree it shakes (3D sound), out to 30 m
    if (mine) Chip.play("rustle", { k: Math.min(1, k), gain: 1 });
    else if (dist < 30) Chip.play("rustle", { k: Math.min(1, k), gain: 1, at: { x: t.x, y: t.cy, z: t.z }, ref: 3, range: 30, id: "tree", tap: false });
  }
  /** A body at (x, y, z) moving at (vx, vy, vz): the trees whose crown or trunk it touches shake. */
  function touch(x, y, z, vx, vy, vz, now, mine, me) {
    const by = y + 0.9;
    const sp = Math.hypot(vx, vy, vz);
    const cell = grid.get(gk(Math.floor(x / 8), Math.floor(z / 8)));
    if (!cell) return;
    for (const idx of cell) {
      const t = list[idx];
      const dx = t.x - x, dz = t.z - z;
      const dh = Math.hypot(dx, dz);
      if (dh > t.cr + 1.2) continue;
      // in its crown (a sphere round the leaves), or against its trunk
      const dcy = (by - t.cy) / (t.kind === "bush" ? 0.8 : 1);
      const inCrown = Math.hypot(dh, dcy) < t.cr + 0.45;
      const atTrunk = t.kind !== "bush" && dh < 0.35 * t.sx + 0.75 && y < t.cy;
      const was = t.inside === me;
      if (!inCrown && !atTrunk) {
        if (was) t.inside = 0;
        continue;
      }
      if (mown(t)) continue;
      // a shake as it goes in, and again every half second while it pushes through
      const fresh = !was || (sp > 1.4 && now - t.at > 0.45);
      t.inside = me;
      if (!fresh) continue;
      const k = atTrunk && !inCrown ? 0.35 + Math.min(0.4, sp / 20) : 0.3 + Math.min(0.9, sp / 9);
      shake(t, vx || -dx, vz || -dz, k, now, mine, Math.hypot(t.x - world.player.pos.x, t.z - world.player.pos.z));
    }
  }
  function feel(now, dt) {
    const pl = world.player, p = pl.pos;
    if (pl.state.swim) return;
    touch(p.x, p.y, p.z, pl.vel.x, pl.vel.y, pl.vel.z, now, true, 1);
    world.entities?.each((e) => {
      const q = e.root.position;
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 > 50 * 50) return;
      let s = others.get(e);
      if (!s) others.set(e, (s = { x: q.x, y: q.y, z: q.z, vx: 0, vy: 0, vz: 0, id: (nextId = (nextId % 1e6) + 1) + 1 }));
      const k = Math.min(1, dt * 10), idt = 1 / Math.max(dt, 1e-3);
      s.vx += ((q.x - s.x) * idt - s.vx) * k;
      s.vy += ((q.y - s.y) * idt - s.vy) * k;
      s.vz += ((q.z - s.z) * idt - s.vz) * k;
      s.x = q.x;
      s.y = q.y;
      s.z = q.z;
      touch(q.x, q.y, q.z, s.vx, s.vy, s.vz, now, false, s.id);
    });
    if (others.size > 64) for (const e of others.keys()) if (!e.root.parent) others.delete(e);
  }

  // --- hiding in a big bush (SPECIES.hideout): its solid core holds a Sendling whole, head and all. HIDE: how far its core
  // reaches (× its scale), how far in from that edge a body must stand, the core's top (× its height scale) and a body's
  // height. In one, you're hidden: the leaves close round you, your name goes from everyone's view (entities.js), and the
  // bush you're in goes see-through for you alone (a stipple: aVar.z), so you still see yourself in it
  /** The hiding bush a body standing at (x, y, z) (its feet) is hidden in, or null (`slack` m more to leave it). */
  function hideAt(x, y, z, slack = 0) {
    const cell = grid.get(gk(Math.floor(x / 8), Math.floor(z / 8)));
    if (!cell) return null;
    for (const idx of cell) {
      const t = list[idx];
      if (!SPECIES[t.sp].hide || (mown(t) && !aside.has(idx))) continue;
      if (hides(t, x, y, z, slack)) return t;
    }
    return null;
  }
  let hiddenIn = null;
  const ghosts = new Set();
  function hideStep(dt) {
    const pl = world.player, p = pl.pos;
    const t = pl.state.swim || pl.state.flying || pl.state.ski ? null : hideAt(p.x, p.y, p.z, hiddenIn ? HIDE.out : 0);
    if (t !== hiddenIn) {
      if (Boolean(t) !== Boolean(hiddenIn)) bus.emit("hidden", { on: Boolean(t), p });
      hiddenIn = t;
      if (t) ghosts.add(t);
    }
    // the stipple eases in on the bush you're in, out on any you've left
    for (const g of ghosts) {
      const want = g === hiddenIn ? 1 : 0, k = reducedMotion() ? 1 : Math.min(1, dt * 6);
      g.ghost += (want - g.ghost) * k;
      if (want === 0 && g.ghost < 0.01) (g.ghost = 0), ghosts.delete(g);
      const A = g.mesh.vary;
      A.setZ(g.mesh.i, g.ghost);
      A.needsUpdate = true;
    }
  }

  // --- the camera in a crown (a warp's arrival spot backed onto a tree, a phone's camera further back): that tree steps
  // aside, its matrix zeroed as a mown bush's is, until the camera is out again, so the view is never a wall of leaves
  const aside = new Map(); // tree index -> its matrix, while the camera is inside it
  function clearView(c) {
    const ins = new Set();
    const cell = grid.get(gk(Math.floor(c.x / 8), Math.floor(c.z / 8)));
    if (cell)
      for (const idx of cell) {
        const t = list[idx];
        const dh = Math.hypot(t.x - c.x, t.z - c.z);
        if (dh > t.cr + 1.4) continue;
        const dcy = (c.y - t.cy) / (t.kind === "bush" ? 0.8 : 1);
        if (Math.hypot(dh, dcy) < t.cr + 0.9 || (t.kind !== "bush" && dh < 0.35 * t.sx + 0.7 && c.y < t.cy)) ins.add(idx);
      }
    const dirty = new Set();
    for (const [idx, m] of aside) {
      if (ins.has(idx)) continue;
      const t = list[idx];
      t.mesh.near.instanceMatrix.array.set(m, t.mesh.i * 16);
      dirty.add(t.mesh.near.instanceMatrix);
      aside.delete(idx);
    }
    for (const idx of ins) {
      if (aside.has(idx)) continue;
      const t = list[idx];
      if (mown(t)) continue;
      const a = t.mesh.near.instanceMatrix.array, o = t.mesh.i * 16;
      aside.set(idx, a.slice(o, o + 16));
      a.fill(0, o, o + 16);
      dirty.add(t.mesh.near.instanceMatrix);
    }
    for (const im of dirty) im.needsUpdate = true;
    stat.aside = aside.size;
  }

  // --- each frame and four times a second -----------------------------------------------------------------------------------
  const tmpC = new THREE.Color();
  function update(t) {
    const now = performance.now();
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    own.uTreeT.value = t;
    if (ownNight != null) own.uNightGlow.value = ownNight;
    if (!world || !list.length) return;
    if (world.camera && grid.size) clearView(world.camera.position);
    feel(t, dt);
    hideStep(dt);
    if (leaves.visible && t > leavesUntil) leaves.visible = false;
    // the light through the leaves: the sun by day, the moon (dimmer, bluer) by night
    const st = world.daynight?.state;
    if (st) {
      own.uSunDir.value.copy(st.keyDir);
      tmpC.copy(st.keyCol);
      own.uSunCol.value.copy(tmpC).multiplyScalar(0.35);
      own.uNightGlow.value = 0.04 + 0.5 * st.night;
      leafU.uSunDir.value.copy(st.keyDir);
      leafU.uSunCol.value.copy(st.keyCol).multiplyScalar(0.3);
      leafU.uAmb.value.copy(st.skyAmb).multiplyScalar(0.35);
    } else own.uNightGlow.value = 0.5;
  }
  /** Shows the cells in reach: the detailed trees near, the light ones further out, nothing past `far`. */
  function cull(cam, far) {
    const tier = world?.engine?.tier ?? 3;
    const nearR = (tier >= 3 ? 64 : tier === 2 ? 44 : 26) * (phone ? 0.85 : 1) * Math.min(VIEW.k, 1.25); // (the render distance: view.js)
    stat.near = stat.far = stat.calls = 0;
    for (const c of chunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r;
      const nearOn = d < nearR, farOn = !nearOn && d < far;
      c.near.visible = nearOn;
      c.far.visible = farOn;
      // a low tier keeps the far trees' shadows off (there's no shadow map there anyway); the near ones always cast
      c.far.castShadow = tier >= 3;
      if (nearOn) stat.near += c.near.count;
      if (farOn) stat.far += c.far.count;
      if (nearOn || farOn) stat.calls++;
    }
  }

  const api = {
    group,
    plant,
    finish: () => atOnce(growing()),
    growing,
    grow: () => inSteps(growing()),
    update,
    cull,
    /** The hiding bush a body standing at (x, y, z) is in, or null (entities.js: another player's name hides with them). */
    hideAt,
    /** Are you hidden in a bush now? */
    get hidden() {
      return Boolean(hiddenIn);
    },
    list,
    /** Shakes the tree nearest (x, z) as a bump would (tests and photos; a map find's tree shedding its leaves). With
     *  `heard` (metres from the listener), its rustle comes from the tree, as another player's bump's does. */
    poke(x, z, k = 1, heard = null) {
      let best = null, bd = Infinity;
      for (const t of list) {
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < bd && !mown(t)) (bd = d), (best = t);
      }
      if (best) shake(best, 1, 0.3, k, own.uTreeT.value, heard == null, heard ?? 0);
      return best ? { x: best.x, z: best.z, sp: best.sp, kind: best.kind } : null;
    },
    /** A land with a light of its own (engine/cinema.js, no day clock): the sun through the leaves, the glow by night. */
    sun(dir, color, night = 0) {
      own.uSunDir.value.copy(dir), own.uSunCol.value.copy(color), (ownNight = 0.04 + 0.5 * night);
    },
    /**
     * The trees' material and its shadow for a stand planted elsewhere (ski/forest.js: the ski mountains' pines), the
     * same sway, light and time as these; `snow` (0..1) whitens what faces up (clumps: heaped on the boughs, green between).
     */
    materials(snow = 0, clumps = false) {
      const shared = flora?.shared ?? {};
      const fam = { ...own, uSway: { value: new THREE.Vector4(0.22, 1.1, 0.5, 0) }, uSnow: { value: snow } };
      return { mat: treeMaterial(shared, fam, { snow: snow > 0, clumps: clumps && snow > 0 }), depth: treeDepth(shared, fam) };
    },
    /**
     * A layer every tree of species sp wears near the camera (xmasdeco.js: Christmas lights and baubles): `geo` in the
     * species' own metres, its aWind like the crown's beside it so it bends as the tree does, drawn with `mat` (made here
     * to bend with the same wind, lean and shake as the trees). One instanced mesh: the nearest `n` trees within `reach`
     * m, their transforms, leans and shakes copied in as you go (a mown one, or one you're looking out of, left bare).
     * → { mesh, update(at) → how many it's on } (null where none of sp grows)
     */
    wear(sp, geo, mat, { n = 48, reach = 85 } = {}) {
      const mine = list.filter((t) => t.sp === sp && t.mesh);
      if (!mine.length || !geo) return null;
      n = Math.min(n, mine.length);
      const push = Boolean(SPECIES[sp].bush), fam = { ...own, uSway: { value: push ? new THREE.Vector4(0.16, 1.7, 0.75, 0.55) : new THREE.Vector4(0.22, 1.1, 0.5, 0) } };
      const shared = flora?.shared ?? {}, base = mat.onBeforeCompile, key = mat.customProgramCacheKey?.bind(mat);
      if (push) mat.defines = { ...(mat.defines ?? {}), TREE_PUSH: "" };
      mat.onBeforeCompile = (shader, r) => {
        base?.call(mat, shader, r);
        Object.assign(shader.uniforms, shared, fam);
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>\n${VERT_HEAD}`)
          .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BEND}`)
          .replace("#include <project_vertex>", PROJECT)
          .replace("#include <worldpos_vertex>", WORLDPOS);
      };
      mat.customProgramCacheKey = () => `${key ? key() : ""}|treeBend${push ? "Bush" : ""}`;
      const g = new THREE.BufferGeometry();
      g.index = geo.index;
      for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
      const dyn = (w) => new THREE.InstancedBufferAttribute(new Float32Array(n * w), w).setUsage(THREE.DynamicDrawUsage);
      const im = dyn(16), shake = dyn(4), vary = dyn(4);
      g.setAttribute("aShake", shake);
      g.setAttribute("aVar", vary);
      g.setAttribute("aTint", new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3));
      const mesh = new THREE.InstancedMesh(g, mat, n);
      mesh.instanceMatrix = im;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.count = 0;
      // nearest first: each tree's distance (1/16 m) and index in one number, sorted as numbers (nothing allocated)
      const keys = new Float64Array(mine.length), picked = new Int32Array(n);
      let count = 0, lx = Infinity, lz = Infinity, lt = -1e9;
      return {
        mesh,
        update(at) {
          const now = performance.now();
          if ((at.x - lx) ** 2 + (at.z - lz) ** 2 > 9 || now - lt > 700) {
            for (let i = 0; i < mine.length; i++) keys[i] = Math.floor(Math.hypot(mine[i].x - at.x, mine[i].z - at.z) * 16) * 65536 + i;
            keys.sort();
            count = 0;
            for (let k = 0; k < mine.length && count < n; k++) {
              const i = keys[k] % 65536;
              if ((keys[k] - i) / 65536 / 16 > reach) break;
              if (!mown(mine[i])) picked[count++] = i;
            }
            (lx = at.x), (lz = at.z), (lt = now);
          }
          for (let k = 0; k < count; k++) {
            const t = mine[picked[k]], o = t.mesh.i, M = t.mesh.near.instanceMatrix.array, S = t.mesh.shake.array, V = t.mesh.vary.array;
            for (let j = 0; j < 16; j++) im.array[k * 16 + j] = M[o * 16 + j];
            for (let j = 0; j < 4; j++) (shake.array[k * 4 + j] = S[o * 4 + j]), (vary.array[k * 4 + j] = V[o * 4 + j]);
          }
          mesh.count = count;
          for (const [a, w] of [[im, 16], [shake, 4], [vary, 4]]) {
            a.clearUpdateRanges();
            a.addUpdateRange(0, count * w);
            a.needsUpdate = true;
          }
          return count;
        },
      };
    },
    /** Species sp's geometry ([far, near]) as drawn (tests: the quirks' zipline check against the real shape). */
    geometry: (sp) => geos[sp] ?? null,
    /** The trees of a species near (x, z) (tests and photo spots): [{ x, z, sp, kind, d }] nearest first. */
    near(x, z, sp = null, n = 5) {
      return list
        .filter((t) => (!sp || t.sp === sp) && !mown(t))
        .map((t) => ({ x: t.x, z: t.z, sp: t.sp, kind: t.kind, cy: t.cy, cr: t.cr, d: Math.hypot(t.x - x, t.z - z) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, n);
    },
    stats() {
      const bySp = {};
      for (const t of list) bySp[t.sp] = (bySp[t.sp] ?? 0) + 1;
      const tri = {};
      for (const [sp, g] of Object.entries(geos)) tri[sp] = g.map((x) => x.index.count / 3);
      return { ...stat, species: bySp, triangles: tri, chunks: chunks.length, leavesOn: leaves.visible };
    },
  };
  if (typeof window !== "undefined") window.metaTrees = api;
  return api;
}
