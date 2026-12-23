// Strike Lanes' bowling alley, drawn (UNIVERSE.md §4 "Send Sports"): a row of twelve lanes (the hall's four in play in
// the middle, four more each side), each a real one: 39 polished boards from the foul line to the pin deck (maple
// heads and deck, pine between), its 7-ft dots, its arrows (16 ft at the middle, a foot nearer each five boards out),
// its range finders and the pins' spots; the approach behind the line with its 12- and 15-ft dots, the gutters' half
// pipes and the capping between the lanes, the kickbacks at the deck, the pit and its curtain; a masking unit over the
// pins in the Send look (the lane numbers, the wordmark, Sendy, rockets: our own art) with the pinsetters behind it,
// the pin lights under it; a ball return between each pair with balls on its rack, the settees and the consoles behind,
// a low ceiling over the bowlers with its downlights, light bars over the lanes, and an overhead screen over each lane
// that shows its game's scorecard. Everything solid is one merged draw (vertex colours), the glows another; the lanes
// share one texture and the approach one more; the racks of pins and the balls are instanced: a phone draws it.
//
//   const g = alleyOf(st)   (st: the bowling hall's STADIUMS row)   g.userData.alley.card(n, rows)   .env(tex)   .rack(n, on)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { neon, paint, PAL } from "../mats.js";
import { LANE, PINS } from "./rules/bowling.js";

const FT = 0.3048;
/** The lane's top over the hall floor (the lanes and the approach sit on their bed; the settees a step down). */
export const DECK_Y = 0.16;
/** Lanes beyond the hall's four in play, each side. */
export const SIDE_LANES = 4;
const COL = { bed: "#101a12", cap: "#1b2a1d", kick: "#142016", cab: "#0c120d", pit: "#050705", hood: "#1f3a26", seat: "#0e7a34", frame: "#12251a", rail: "#c9d0c6", bezel: "#0a0f0b", console: "#132018" };

export function alleyOf(st) {
  const f0 = st.fields[0], pitch = st.fields[1][0] - f0[0], FZ = f0[1];
  const n = st.fields.length + SIDE_LANES * 2;
  const xs = Array.from({ length: n }, (_, L) => f0[0] + (L - SIDE_LANES) * pitch);
  const ZF = FZ + LANE.foul, ZH = FZ + LANE.head, ZP = FZ + LANE.pit, A0 = ZF - 4.6;
  const X0 = xs[0] - pitch / 2, X1 = xs[n - 1] + pitch / 2, W = X1 - X0, XC = (X0 + X1) / 2;
  const g = new THREE.Group();
  g.name = "alley";
  const solid = [], glow = [];
  const box = (w, h, d, x, y, z, c) => solid.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c));
  const lit = (w, h, d, x, y, z, c, k = 1) => glow.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, k));

  // --- the lanes and the approach: polished wood (an environment map's reflections when the page has one) ------------
  const woodOf = (tex) => {
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.14, metalness: 0, envMapIntensity: 0.9 });
    m.name = "alley-wood";
    return m;
  };
  const laneLen = ZP - ZF, laneGeo = [];
  for (const x of xs) laneGeo.push(new THREE.PlaneGeometry(LANE.half * 2, laneLen).rotateX(-Math.PI / 2).translate(x, DECK_Y, (ZF + ZP) / 2));
  const lanes = new THREE.Mesh(mergeGeometries(laneGeo), woodOf(laneTexture()));
  lanes.receiveShadow = true;
  lanes.name = "alley-lanes";
  const approach = new THREE.Mesh(new THREE.PlaneGeometry(W, ZF - A0).rotateX(-Math.PI / 2).translate(XC, DECK_Y, (A0 + ZF) / 2), woodOf(approachTexture(xs, X0, W, ZF - A0)));
  approach.receiveShadow = true;
  g.add(lanes, approach);
  // the bed under them: the approach's slab (a step down to the settees), the lanes' sides
  box(W, DECK_Y - 0.045, ZF - A0, XC, (DECK_Y + 0.035) / 2, (A0 + ZF) / 2, COL.bed);
  box(0.3, DECK_Y + 0.04, ZP + 1 - ZF, X0 - 0.15, DECK_Y / 2 + 0.02, (ZF + ZP + 1) / 2, COL.cap);
  box(0.3, DECK_Y + 0.04, ZP + 1 - ZF, X1 + 0.15, DECK_Y / 2 + 0.02, (ZF + ZP + 1) / 2, COL.cap);

  // --- the gutters (half pipes, their rims flush with the lane) and the capping between the lanes ---------------------
  const gw = LANE.gutter - LANE.half, gr = gw / 2, gutters = [];
  for (const x of xs)
    for (const s of [-1, 1]) gutters.push(new THREE.CylinderGeometry(gr, gr, ZP + 0.6 - ZF, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x + s * (LANE.half + gr), DECK_Y, (ZF + ZP + 0.6) / 2));
  const gut = new THREE.Mesh(mergeGeometries(gutters), new THREE.MeshStandardMaterial({ color: "#1f2c22", roughness: 0.35, metalness: 0.25, side: THREE.DoubleSide }));
  gut.receiveShadow = true;
  g.add(gut);
  const capW = pitch - LANE.gutter * 2;
  for (let L = 0; L < n - 1; L++) {
    const x = (xs[L] + xs[L + 1]) / 2;
    box(capW, DECK_Y + 0.025, ZH - 0.5 - ZF, x, (DECK_Y + 0.025) / 2 + 0.02, (ZF + ZH - 0.5) / 2, COL.cap);
    lit(0.02, 0.006, ZH - 0.5 - ZF, x, DECK_Y + 0.05, (ZF + ZH - 0.5) / 2, PAL.lime, 0.8);
    // the foul-line eyes on the capping, a red lamp each
    box(capW * 0.7, 0.1, 0.08, x, DECK_Y + 0.09, ZF, COL.bezel);
    lit(capW * 0.3, 0.03, 0.01, x, DECK_Y + 0.1, ZF - 0.045, PAL.lime, 1.6);
  }
  // the kickbacks either side of each pin deck, the pit behind it and its curtain
  for (let L = 0; L <= n; L++) {
    const x = L === 0 ? X0 : L === n ? X1 : (xs[L - 1] + xs[L]) / 2;
    box(L === 0 || L === n ? 0.3 : capW, 1.0, ZP + 1.0 - (ZH - 0.5), x, 0.54, (ZH - 0.5 + ZP + 1.0) / 2, COL.kick);
  }
  box(W, 0.02, 1.0, XC, 0.05, ZP + 0.5, COL.pit);
  box(W + 0.6, 1.0, 0.05, XC, 0.54, ZP + 1.05, COL.pit);

  // --- the masking unit over the pins (its art: masking()), the pinsetters behind it, the pin lights under it ---------
  const mask = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.6, 1.15).rotateY(Math.PI).translate(XC, 1.575, ZH - 0.78), new THREE.MeshBasicMaterial({ map: maskingTexture(st, xs, X0 - 0.3, W + 0.6), toneMapped: false }));
  mask.name = "alley-masking";
  g.add(mask);
  box(W + 0.6, 1.7, ZP + 1.3 - (ZH - 0.76), XC, 1.85, (ZH - 0.76 + ZP + 1.3) / 2, COL.cab);
  lit(W + 0.6, 0.03, 0.14, XC, 0.985, ZH - 0.7, "#fff4dc", 2.2);

  // --- ball returns between each pair, the settees and consoles behind (a step down from the approach) ---------------
  const balls = [];
  for (let p = 0; p < n / 2; p++) {
    const x = (xs[2 * p] + xs[2 * p + 1]) / 2;
    box(0.52, 0.5, 0.78, x, 0.29, A0 - 0.48, COL.hood);
    solid.push(paint(new THREE.CylinderGeometry(0.26, 0.26, 0.78, 12, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(x, 0.54, A0 - 0.48), COL.hood)); // (its domed top)
    lit(0.53, 0.025, 0.79, x, 0.33, A0 - 0.48, PAL.lime, 1.3);
    for (const s of [-1, 1]) solid.push(paint(new THREE.CylinderGeometry(0.022, 0.022, 1.05, 6).rotateX(Math.PI / 2).translate(x + s * 0.085, 0.47, A0 - 1.38), COL.rail));
    box(0.3, 0.42, 0.06, x, 0.25, A0 - 1.9, COL.rail);
    for (let k = 0; k < 3; k++) balls.push([x, 0.47 + LANE.ballR * 0.9, A0 - 1.0 - k * 0.3]);
    // the settee, facing the lanes, and the scoring console at its end
    const zs = ZF - 8.05;
    box(2.6, 0.42, 0.6, x, 0.25, zs, COL.seat);
    box(2.6, 0.75, 0.16, x, 0.42, zs - 0.38, COL.frame);
    for (const s of [-1, 1]) box(0.14, 0.6, 0.66, x + s * 1.37, 0.34, zs - 0.03, COL.frame);
    box(0.36, 0.95, 0.36, x + 1.65, 0.52, zs + 0.85, COL.console);
    lit(0.3, 0.2, 0.02, x + 1.65, 0.92, zs + 0.66, "#9fe0ff", 1.1);
  }

  // --- the low ceiling over the bowlers (downlights), the light bars over the lanes ------------------------------------
  const ceil0 = A0 - 4.6, ceil1 = ZF + 1.3;
  box(W + 2, 0.22, ceil1 - ceil0, XC, 4.05, (ceil0 + ceil1) / 2, COL.cab);
  for (let z = ceil0 + 1.1; z < ceil1 - 0.4; z += 1.9) for (const x of xs) glow.push(paint(new THREE.CircleGeometry(0.11, 10).rotateX(Math.PI / 2).translate(x, 3.93, z), "#fff4dc", 2.4));
  lit(W + 2, 0.06, 0.06, XC, 3.95, ceil1 + 0.01, PAL.lime, 1.4);
  for (const z of [ZF + 5.5, ZF + 11, ZH - 2.2]) {
    lit(W, 0.07, 0.16, XC, 5.4, z, "#fff4dc", 2.6);
    box(W, 0.06, 0.24, XC, 5.47, z, COL.cab);
  }

  // --- the overhead screens, one over each lane at the foul line, facing the bowler -----------------------------------
  const MW = Math.min(1.5, pitch - 0.14), MH = MW * 0.56, MY = 3.05, MZ = ZF + 0.45;
  const attract = new THREE.MeshBasicMaterial({ map: attractTexture(st), toneMapped: false });
  const decor = [], screens = new Map();
  xs.forEach((x, L) => {
    box(MW + 0.08, MH + 0.08, 0.07, x, MY, MZ + 0.04, COL.bezel);
    for (const s of [-1, 1]) box(0.025, 4.0 - MY - MH / 2, 0.025, x + s * MW * 0.35, (4.0 + MY + MH / 2) / 2, MZ + 0.05, COL.rail);
    const geo = new THREE.PlaneGeometry(MW, MH).rotateY(Math.PI).translate(x, MY, MZ);
    const lane = L - SIDE_LANES;
    if (lane >= 0 && lane < st.fields.length) {
      const m = new THREE.Mesh(geo, attract);
      m.name = `alley-screen-${lane}`;
      screens.set(lane, m);
      g.add(m);
    } else decor.push(geo);
  });
  g.add(new THREE.Mesh(mergeGeometries(decor), attract));

  // --- the racks of pins (instanced; the page hides the one its match draws) and the balls on the returns --------------
  const racks = new THREE.InstancedMesh(pinGeometry(10), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25 }), n * 10);
  racks.name = "alley-racks";
  const M = new THREE.Matrix4(), ON = (L, on) => {
    for (let k = 0; k < 10; k++) {
      if (on) M.makeTranslation(xs[L] + PINS[k][0], DECK_Y, FZ + PINS[k][1]);
      else M.makeScale(0, 0, 0);
      racks.setMatrixAt(L * 10 + k, M);
    }
    racks.instanceMatrix.needsUpdate = true;
  };
  for (let L = 0; L < n; L++) ON(L, true);
  racks.castShadow = true;
  g.add(racks);
  const ballMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(LANE.ballR, 16, 12), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.12, metalness: 0.1 }), balls.length);
  const tints = ["#1f9447", "#ffffff", "#9ee81f", "#141a12", "#c6f000", "#f6f2ff"];
  balls.forEach(([x, y, z], i) => {
    M.makeRotationY(i * 1.7).setPosition(x, y, z);
    ballMesh.setMatrixAt(i, M);
    ballMesh.setColorAt(i, new THREE.Color(tints[i % tints.length]));
  });
  g.add(ballMesh);

  const s = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
  s.receiveShadow = true;
  g.add(s);
  g.add(new THREE.Mesh(mergeGeometries(glow), neon("#ffffff", 1, { vertexColors: true })));

  const cards = new Map();
  g.userData.alley = {
    xs,
    /** Lane `lane` (0..3, the hall's fields) shows its game's card: rows [{ name, side, card: scorecard(), up }]. */
    card(lane, rows, info = {}) {
      const m = screens.get(lane);
      if (!m) return;
      let c = cards.get(lane);
      if (!rows) return void ((m.material = attract), cards.delete(lane));
      if (!c) {
        const cv = document.createElement("canvas");
        cv.width = 1024;
        cv.height = 576;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        c = { cv, tex, mat: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) };
        cards.set(lane, c);
      }
      drawCard(c.cv.getContext("2d"), 1024, 576, rows, { lane: lane + SIDE_LANES + 1, ...info });
      c.tex.needsUpdate = true;
      m.material = c.mat;
    },
    /** The lanes' and the approach's reflections (an environment map the page makes). */
    env(tex) {
      for (const m of [lanes.material, approach.material]) (m.envMap = tex), (m.needsUpdate = true);
    },
    /** A lane's static rack shown or not (the field in play draws its own pins). */
    rack(lane, on) {
      ON(lane + SIDE_LANES, on);
    },
  };
  return g;
}

/** A ten-pin: its real turned profile (15 in tall, 4.766 in at the belly), white with its two red neck stripes. */
export function pinGeometry(segs = 16) {
  const prof = [[0, 0], [0.0258, 0], [0.034, 0.012], [0.046, 0.04], [0.056, 0.08], [0.0605, 0.114], [0.058, 0.15], [0.048, 0.19], [0.034, 0.225], [0.0245, 0.254], [0.0232, 0.275], [0.0265, 0.305], [0.0318, 0.335], [0.032, 0.35], [0.027, 0.368], [0.015, 0.378], [0, 0.381]];
  const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), segs), col = [], p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), red = (y > 0.248 && y < 0.262) || (y > 0.278 && y < 0.292);
    col.push(...(red ? [0.86, 0.08, 0.14] : [0.96, 0.95, 0.92]));
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// --- the textures ---------------------------------------------------------------------------------------------------
function canvasOf(w, h) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return { cv, c: cv.getContext("2d") };
}
function texOf(cv, aniso = 8) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
/** 39 boards along, a little grain each; `tone(z)` the wood at z m down the lane. */
function boards(c, x0, w, h, ppmZ, tone, seed = 1, count = 39) {
  const bw = w / count;
  let s = seed * 977;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < count; b++) {
    const j = (rnd() - 0.5) * 14;
    for (let y = 0; y < h; y += 64) {
      const [r, g, bl] = tone(y / ppmZ);
      c.fillStyle = `rgb(${r + j},${g + j * 0.8},${bl + j * 0.6})`;
      c.fillRect(x0 + b * bw, y, bw + 0.5, 65);
    }
    c.fillStyle = "rgba(60,30,10,0.18)";
    c.fillRect(x0 + b * bw, 0, Math.max(1, bw * 0.08), h);
  }
}
const MAPLE = [232, 196, 146], PINE = [214, 162, 104];
/** The lane from the foul line (the canvas's top) to the pit: 1.054 m × 19.45 m. */
function laneTexture() {
  const Wpx = 256, len = LANE.pit - LANE.foul, Hpx = 2048, ppmX = Wpx / (LANE.half * 2), ppmZ = Hpx / len, { cv, c } = canvasOf(Wpx, Hpx);
  const heads = 16 * FT, deck = LANE.head - LANE.foul - 0.3;
  boards(c, 0, Wpx, Hpx, ppmZ, (z) => (z < heads || z > deck ? MAPLE : z < heads + 0.6 ? MAPLE.map((v, i) => v + (PINE[i] - v) * ((z - heads) / 0.6)) : PINE), 3);
  // a board's centre counted from either edge (board 20 is the middle)
  const bx = (b) => (b - 0.5) * (Wpx / 39);
  const both = (b, f) => (f(bx(b)), b !== 20 && f(Wpx - bx(b)));
  c.fillStyle = "#3a1d0c";
  // the foul line
  c.fillRect(0, 0, Wpx, 0.02 * ppmZ);
  // the dots at 7 ft
  for (const b of [3, 5, 8, 11, 14]) both(b, (x) => (c.beginPath(), c.arc(x, 7 * FT * ppmZ, 0.012 * ppmX, 0, Math.PI * 2), c.fill()));
  // the arrows: 16 ft at board 20, a foot nearer each five boards out, pointing at the pins
  for (const [b, ft] of [[20, 16], [15, 15], [10, 14], [5, 13]])
    both(b, (x) => {
      const tip = ft * FT * ppmZ, L = 0.26 * ppmZ, hw = 0.022 * ppmX;
      c.beginPath(), c.moveTo(x, tip), c.lineTo(x + hw, tip - L), c.lineTo(x, tip - L * 0.78), c.lineTo(x - hw, tip - L), c.closePath(), c.fill();
    });
  // the range finders on boards 10 and 30, 34 to 40 ft
  for (const b of [10]) both(b, (x) => c.fillRect(x - 1, 34 * FT * ppmZ, 2, 6 * FT * ppmZ));
  // the pins' spots on the deck
  c.fillStyle = "rgba(70,40,18,0.55)";
  for (const [x, z] of PINS) c.beginPath(), c.arc((x + LANE.half) * ppmX, (z - LANE.foul) * ppmZ, 0.03 * ppmX, 0, Math.PI * 2), c.fill();
  // the deck's edge, and a sheen down the oiled part
  c.fillStyle = "rgba(255,255,255,0.08)";
  c.fillRect(0, deck * ppmZ, Wpx, 2);
  const sheen = c.createLinearGradient(0, 0, 0, LANE.oil * ppmZ);
  sheen.addColorStop(0, "rgba(255,248,230,0.10)");
  sheen.addColorStop(1, "rgba(255,248,230,0)");
  c.fillStyle = sheen;
  c.fillRect(Wpx * 0.12, 0, Wpx * 0.76, LANE.oil * ppmZ);
  return texOf(cv);
}
/** The approach behind the line, across every lane: its boards, its 12- and 15-ft dots, the foul line at the far edge. */
function approachTexture(xs, X0, W, depth) {
  const ppm = 96, Wpx = Math.round(W * ppm), Hpx = Math.round(depth * ppm), { cv, c } = canvasOf(Wpx, Hpx);
  c.fillStyle = "#b98a57";
  c.fillRect(0, 0, Wpx, Hpx);
  xs.forEach((x, L) => {
    // the lane's own 39 boards carry on back up the approach, wider by the gutters' width each side
    const bw = (LANE.half * 2) / 39, extra = Math.round((LANE.gutter - LANE.half) / bw), x0 = (x - LANE.half - extra * bw - X0) * ppm;
    boards(c, x0, (39 + extra * 2) * bw * ppm, Hpx, ppm, () => MAPLE, L + 7, 39 + extra * 2);
    c.fillStyle = "#3a1d0c";
    const bx = (b) => (x - LANE.half - X0 + (b - 0.5) * bw) * ppm;
    for (const ft of [12, 15]) for (const b of [3, 5, 8, 11, 14, 20, 26, 29, 32, 35, 37]) c.beginPath(), c.arc(bx(b), Hpx - ft * FT * ppm, 0.014 * ppm, 0, Math.PI * 2), c.fill();
  });
  c.fillStyle = "#1a0d06";
  c.fillRect(0, Hpx - 0.025 * ppm, Wpx, 0.025 * ppm);
  return texOf(cv);
}
/** Sendy, our lime mascot: a round body, two big eyes, a grin. */
function sendy(c, x, y, r) {
  c.fillStyle = PAL.lime;
  c.beginPath(), c.ellipse(x, y + r * 0.1, r * 0.86, r, 0, 0, Math.PI * 2), c.fill();
  for (const s of [-1, 1]) {
    c.fillStyle = "#ffffff";
    c.beginPath(), c.ellipse(x + s * r * 0.34, y - r * 0.12, r * 0.24, r * 0.3, 0, 0, Math.PI * 2), c.fill();
    c.fillStyle = "#101a06";
    c.beginPath(), c.arc(x + s * r * 0.3, y - r * 0.08, r * 0.12, 0, Math.PI * 2), c.fill();
  }
  c.strokeStyle = "#101a06";
  c.lineWidth = r * 0.09;
  c.lineCap = "round";
  c.beginPath(), c.arc(x, y + r * 0.3, r * 0.36, 0.15 * Math.PI, 0.85 * Math.PI), c.stroke();
}
function rocket(c, x, y, s, ang = -0.5) {
  c.save();
  c.translate(x, y);
  c.rotate(ang);
  c.fillStyle = "#f6f2ff";
  c.beginPath(), c.ellipse(0, 0, s * 0.28, s, 0, 0, Math.PI * 2), c.fill();
  c.fillStyle = "#1f9447";
  c.beginPath(), c.moveTo(-s * 0.28, s * 0.4), c.lineTo(-s * 0.55, s * 0.9), c.lineTo(-s * 0.2, s * 0.75), c.fill();
  c.beginPath(), c.moveTo(s * 0.28, s * 0.4), c.lineTo(s * 0.55, s * 0.9), c.lineTo(s * 0.2, s * 0.75), c.fill();
  c.fillStyle = PAL.lime;
  c.beginPath(), c.arc(0, -s * 0.25, s * 0.13, 0, Math.PI * 2), c.fill();
  c.fillStyle = "#ffb340";
  c.beginPath(), c.moveTo(-s * 0.16, s * 0.95), c.lineTo(0, s * 1.6), c.lineTo(s * 0.16, s * 0.95), c.fill();
  c.restore();
}
/** The masking unit's art across every lane: a pair at a time, each lane's number over it. */
function maskingTexture(st, xs, X0, W) {
  const ppm = 200, Wpx = Math.round(W * ppm), Hpx = 230, { cv, c } = canvasOf(Wpx, Hpx);
  const bg = c.createLinearGradient(0, 0, 0, Hpx);
  bg.addColorStop(0, "#0c2415");
  bg.addColorStop(1, "#0e5a2a");
  c.fillStyle = bg;
  c.fillRect(0, 0, Wpx, Hpx);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < Wpx / 9; k++) (c.fillStyle = `rgba(246,242,255,${0.25 + rnd() * 0.5})`), c.fillRect(rnd() * Wpx, rnd() * Hpx, 2, 2);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const words = ["SEND IT", null, st.name.toUpperCase(), "rocket", "SENDY UNIVERSE", null];
  for (let p = 0; p < xs.length / 2; p++) {
    const x = ((xs[2 * p] + xs[2 * p + 1]) / 2 - X0) * ppm, y = Hpx * 0.56, w = words[p % words.length];
    if (w === null) sendy(c, x, y, 62), rocket(c, x - 210, y, 40, -0.6), rocket(c, x + 210, y, 40, 0.6);
    else if (w === "rocket") rocket(c, x, y + 8, 58, -0.9), (c.fillStyle = PAL.acid), (c.font = "900 64px system-ui, sans-serif"), c.fillText("STRIKE!", x - 230, y), c.fillText("SPARE!", x + 230, y);
    else (c.font = `900 ${w.length > 10 ? 70 : 96}px system-ui, sans-serif`), (c.fillStyle = "#f6f2ff"), c.fillText(w, x, y + 4), (c.fillStyle = PAL.lime), c.fillRect(x - 260, y + 58, 520, 6);
  }
  xs.forEach((x, L) => {
    const px = (x - X0) * ppm;
    c.fillStyle = "#f6f2ff";
    c.beginPath(), c.arc(px, 34, 26, 0, Math.PI * 2), c.fill();
    c.fillStyle = "#0c2415";
    c.font = "900 32px system-ui, sans-serif";
    c.fillText(String(L + 1), px, 36);
  });
  c.fillStyle = PAL.lime;
  c.fillRect(0, Hpx - 8, Wpx, 8);
  return texOf(cv, 4);
}
/** The overhead screens when no game is on: the hall's name, Sendy, "send it". */
function attractTexture(st) {
  const { cv, c } = canvasOf(512, 288);
  const bg = c.createLinearGradient(0, 0, 512, 288);
  bg.addColorStop(0, "#0c2415");
  bg.addColorStop(1, "#0e3a20");
  c.fillStyle = bg;
  c.fillRect(0, 0, 512, 288);
  sendy(c, 110, 150, 62);
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#f6f2ff";
  c.font = "900 46px system-ui, sans-serif";
  c.fillText(`${st.emoji} ${st.name}`.slice(0, 16), 190, 112);
  c.fillStyle = PAL.lime;
  c.font = "800 34px system-ui, sans-serif";
  c.fillText("Bowl a game: send it!", 190, 176);
  c.fillStyle = PAL.lime;
  c.fillRect(0, 276, 512, 12);
  return texOf(cv, 4);
}
/** A bowling ball's skin: a swirl, three finger holes (the instance's colour tints it). */
export function ballTexture() {
  const { cv, c } = canvasOf(256, 128);
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 256, 128);
  for (let k = 0; k < 7; k++) {
    c.strokeStyle = k % 2 ? "rgba(40,20,80,0.35)" : "rgba(255,255,255,0.9)";
    c.lineWidth = 6 + k * 2;
    c.beginPath();
    for (let x = 0; x <= 256; x += 8) c.lineTo(x, 64 + Math.sin(x / 26 + k) * (18 + k * 5));
    c.stroke();
  }
  c.fillStyle = "#0a0f0b";
  for (const [x, y, r] of [[118, 40, 7], [140, 40, 7], [129, 70, 8]]) c.beginPath(), c.arc(x, y, r, 0, Math.PI * 2), c.fill();
  return texOf(cv, 2);
}

// --- the scorecard on a screen --------------------------------------------------------------------------------------
const SIDE = ["#9ee81f", "#ffffff"];
/**
 * A scorecard drawn on a w × h canvas: the lane, the frames 1–10, each bowler's row (two boxes a frame, three in the
 * tenth, the running total under them, a split's count ringed), the one bowling now lit.
 */
export function drawCard(c, w, h, rows, { lane = 1, frame = 0, title = "Send Bowling" } = {}) {
  c.fillStyle = "#0a0f0b";
  c.fillRect(0, 0, w, h);
  const head = Math.round(h * 0.11), nameW = Math.round(w * 0.17), totW = Math.round(w * 0.09), fw = (w - nameW - totW - 8) / 10.5;
  const rh = Math.min((h - head - 6) / Math.max(1, rows.length), h * 0.22);
  c.fillStyle = "#0c2415";
  c.fillRect(0, 0, w, head);
  c.textBaseline = "middle";
  c.textAlign = "left";
  c.fillStyle = "#f6f2ff";
  c.font = `800 ${Math.round(head * 0.5)}px system-ui, sans-serif`;
  c.fillText(`Lane ${lane} · ${title}`, 10, head / 2);
  c.textAlign = "center";
  for (let f = 0; f < 10; f++) {
    const x = nameW + 4 + f * fw + (f === 9 ? fw * 0.75 : fw / 2);
    c.fillStyle = f === frame ? PAL.acid : "#f6f2ff";
    c.fillText(String(f + 1), x, head / 2);
  }
  c.fillStyle = "#c9d6c2";
  c.fillText("Total", w - totW / 2 - 4, head / 2);
  rows.forEach((r, i) => {
    const y = head + 4 + i * rh, card = r.card;
    c.fillStyle = r.up ? "rgba(198,240,0,0.16)" : i % 2 ? "#121c14" : "#0e1610";
    c.fillRect(0, y, w, rh - 2);
    c.fillStyle = SIDE[r.side] ?? "#f6f2ff";
    c.fillRect(0, y, 8, rh - 2);
    c.textAlign = "left";
    c.fillStyle = "#f6f2ff";
    c.font = `${r.up ? 800 : 600} ${Math.round(rh * 0.36)}px system-ui, sans-serif`;
    c.fillText(String(r.name ?? "").slice(0, 12), 14, y + rh / 2);
    c.textAlign = "center";
    card.frames.forEach((fr, f) => {
      const x0 = nameW + 4 + f * fw, fW = f === 9 ? fw * 1.5 : fw, bW = f === 9 ? fW / 3 : fW * 0.32;
      c.strokeStyle = "rgba(246,242,255,0.35)";
      c.lineWidth = 1.5;
      c.strokeRect(x0 + 1, y + 1, fW - 2, rh - 4);
      fr.box.forEach((b, k) => {
        const bx = f === 9 ? x0 + k * bW : x0 + fW - (fr.box.length - k) * bW, bh = rh * 0.46;
        c.strokeRect(bx + 1, y + 1, bW - 2, bh);
        if (!b.t) return;
        const cx = bx + bW / 2, cy = y + 1 + bh / 2;
        c.font = `800 ${Math.round(bh * 0.72)}px system-ui, sans-serif`;
        c.fillStyle = b.t === "X" ? PAL.acid : b.t === "/" ? PAL.lime : b.t === "F" ? "#ff5b5b" : "#f6f2ff";
        c.fillText(b.t, cx, cy + 1);
        if (b.split) (c.strokeStyle = "#ff5b5b"), c.beginPath(), c.arc(cx, cy, bh * 0.42, 0, Math.PI * 2), c.stroke(), (c.strokeStyle = "rgba(246,242,255,0.35)");
      });
      if (fr.total != null) (c.fillStyle = "#f6f2ff"), (c.font = `700 ${Math.round(rh * 0.3)}px system-ui, sans-serif`), c.fillText(String(fr.total), x0 + fW / 2, y + rh * 0.74);
    });
    c.font = `900 ${Math.round(rh * 0.42)}px system-ui, sans-serif`;
    c.fillStyle = r.up ? PAL.acid : "#f6f2ff";
    c.fillText(String(card.total), w - totW / 2 - 4, y + rh / 2);
  });
}
