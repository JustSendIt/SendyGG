// The ski gear on a Sendling (UNIVERSE.md §4 "The mountains and the ski resort"): skis and poles or a snowboard, built
// here from the gear's styles, sizes and colours (resort.js GEAR; original toy shapes, a few draw calls each), and the
// ski wear (the suit, the hat or helmet, goggles, sleeves, pants, boots and mittens), made from the Sendling's own body in
// wear.js so it fits. While you ski your clothes and hats are off (back on after) and a helmet tucks the crest under it.
// On a chairlift the suit's seated legs (thighs along the seat, shins hanging from the knee, boots) carry the skis, or
// the board hangs from the front foot. On nitro a rocket pack rides on your back, its two Send rockets lit (rocket.js).
// Your own and every other skier's look.
//
//   const g = createGearRig(avatar); g.wear(gear); g.show(on); g.pose(avatar.motion, t, reduced); g.dispose()
import * as THREE from "three";
import { cleanGear } from "./resort.js";
import { CABIN } from "./cabin.js";
import { SUITS, dressUp, dressing, measureBody, ownPart, tuckCrest } from "./wear.js";
import { burn, rocketPair } from "../rocket.js";
import { brandMats, sticker } from "../brand.js";
import { PAL } from "../mats.js";
import { clamp01 } from "../../helpers.js";

const mats = new Map(); // one material per colour and kind, shared by every skier
function mat(hex, kind = "solid") {
  const key = `${kind}:${hex}`;
  let m = mats.get(key);
  if (!m) {
    const c = new THREE.Color(hex);
    m =
      kind === "lens"
        ? new THREE.MeshStandardMaterial({ color: c, metalness: 0.9, roughness: 0.12, emissive: c.clone().multiplyScalar(0.35) })
        : kind === "neon"
          ? new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.6, roughness: 0.4 })
          : kind === "gloss"
            ? new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.15 })
            : new THREE.MeshStandardMaterial({ color: c, roughness: 0.62 });
    mats.set(key, m);
  }
  return m;
}
// the skis' top sheets: a small canvas per pattern and pair of colours (shared)
const tops = new Map();
function topSheet(pattern, a, b) {
  const key = `${pattern}:${a}:${b}`;
  if (tops.has(key)) return tops.get(key);
  const cv = document.createElement("canvas");
  cv.width = 32;
  cv.height = 256;
  const g = cv.getContext("2d");
  g.fillStyle = a;
  g.fillRect(0, 0, 32, 256);
  g.fillStyle = b;
  if (pattern === "stripe") g.fillRect(12, 0, 8, 256);
  else if (pattern === "split") g.fillRect(16, 0, 16, 256);
  else if (pattern === "fade") {
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 256);
  } else if (pattern === "flame")
    for (let y = 150; y < 256; y += 18) {
      g.beginPath();
      g.moveTo(0, y + 18);
      g.lineTo(8, y);
      g.lineTo(16, y + 12);
      g.lineTo(24, y - 4);
      g.lineTo(32, y + 18);
      g.fill();
    }
  else if (pattern === "checker") for (let y = 0; y < 256; y += 16) for (let x = (y / 16) % 2 ? 16 : 0; x < 32; x += 32) g.fillRect(x, y, 16, 16);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 });
  tops.set(key, m);
  return m;
}

// shared geometries (unit sizes, scaled per piece)
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  dome: new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  ball: new THREE.SphereGeometry(1, 14, 10),
  ring: new THREE.TorusGeometry(1, 0.08, 8, 28),
  thin: new THREE.TorusGeometry(1, 0.035, 6, 28),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  cone: new THREE.ConeGeometry(1, 1, 10),
  lens: new THREE.SphereGeometry(1, 20, 8, Math.PI / 2 - 0.75, 1.5, Math.PI / 2 - 0.32, 0.64), // a band round the front (+z)
  disc: new THREE.CylinderGeometry(1, 1, 0.08, 16),
};
const piece = (geo, m, [sx, sy, sz], [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) => {
  const o = new THREE.Mesh(geo, m);
  o.scale.set(sx, sy, sz);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  return o;
};

// --- high-tech skis: a shaped ski body, a layered top sheet, steel edges, a real binding; all of it cached --------------
/** How far a skier stands up off the snow on skis or a board: the ski, its plate and the binding (avatar.js lifts you by it). */
export const SKI_STACK = 0.065;
// each style's shape: its tip and tail as wide as the waist times these, the rocker up into them (m), camber and thickness
const SHAPES = {
  allmtn: { tip: 1.22, tail: 1.13, rockTip: 0.11, rockTail: 0.03, thick: 0.03, tailRound: 0.5 },
  race: { tip: 1.32, tail: 1.22, rockTip: 0.07, rockTail: 0.012, thick: 0.034, tailRound: 0.3 },
  twin: { tip: 1.18, tail: 1.18, rockTip: 0.1, rockTail: 0.1, thick: 0.03, tailRound: 1 },
  powder: { tip: 1.15, tail: 1.08, rockTip: 0.17, rockTail: 0.06, thick: 0.032, tailRound: 0.8 },
  retro: { tip: 1.08, tail: 1.04, rockTip: 0.09, rockTail: 0.01, thick: 0.03, tailRound: 0.25 },
};
const skiGeos = new Map(), bindGeos = new Map(), skiMats = new Map();
/**
 * A ski's body, its tip toward +z and its base at y 0 under the foot: the planform with its sidecut (narrow at the waist,
 * wider at the shovel and the tail), rocker rising into the tip (and the tail, on a twin or a powder ski), thinner to its
 * ends, a domed top over bevelled sidewalls. Groups: 0 the top sheet (uv: across, along), 1 the sidewalls, 2 the base.
 */
export function skiGeometry(style, len, waist) {
  const key = `${style}|${len.toFixed(3)}|${waist.toFixed(3)}`;
  if (skiGeos.has(key)) return skiGeos.get(key);
  const S = SHAPES[style] ?? SHAPES.allmtn, n = 56, tipS = 0.86, tailS = style === "twin" ? 0.14 : 0.08;
  const halfW = (s) => {
    if (s >= tipS) return (waist / 2) * S.tip * Math.pow(Math.max(0, 1 - ((s - tipS) / (1 - tipS)) ** 2.2), 0.5);
    if (s <= tailS) return (waist / 2) * S.tail * Math.pow(Math.max(0, 1 - ((tailS - s) / tailS) ** (2 + 6 * (1 - S.tailRound))), 0.5);
    const u = s > 0.5 ? (s - 0.5) / (tipS - 0.5) : (0.5 - s) / (0.5 - tailS);
    return (waist / 2) * (1 + ((s > 0.5 ? S.tip : S.tail) - 1) * u * u);
  };
  const baseY = (s) => (s > 0.78 ? S.rockTip * ((s - 0.78) / 0.22) ** 2.2 : s < 0.22 ? S.rockTail * ((0.22 - s) / 0.22) ** 2.2 : 0);
  const thick = (s) => S.thick * (0.32 + 0.68 * Math.pow(Math.sin(Math.PI * clamp01(s)), 0.55));
  const pos = [], uv = [], groups = [[], [], []];
  const strip = (group, ptsAt, uvU) => {
    // a strip of quads along the ski through the given cross-section points
    const m = ptsAt(0).length, start = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const s = i / n, z = (s - 0.5) * len;
      ptsAt(s).forEach(([x, y], j) => (pos.push(x, y, z), uv.push(uvU ? uvU[j] : j / (m - 1), s)));
    }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m - 1; j++) {
        const a = start + i * m + j, b = a + 1, c = a + m, d = c + 1;
        groups[group].push(a, b, c, b, d, c);
      }
  };
  const sec = (s) => {
    const w = Math.max(halfW(s), 0.0005), y = baseY(s), t = thick(s);
    return { w, y, t };
  };
  // the top sheet: bevel to bevel over the dome (its uv across from the left bevel to the right)
  strip(0, (s) => {
    const { w, y, t } = sec(s);
    return [[w * 0.84, y + t * 0.9], [w * 0.42, y + t * 1.02], [0, y + t * 1.06], [-w * 0.42, y + t * 1.02], [-w * 0.84, y + t * 0.9]];
  }, [0, 0.25, 0.5, 0.75, 1]);
  // the sidewalls: base edge, up the wall, the bevel
  for (const sx of [1, -1])
    strip(1, (s) => {
      const { w, y, t } = sec(s);
      const pts = [[w * sx, y], [w * 0.98 * sx, y + t * 0.62], [w * 0.84 * sx, y + t * 0.9]];
      return sx > 0 ? pts : pts.reverse(); // (wound to face out)
    });
  // the base, edge to edge
  strip(2, (s) => {
    const { w, y } = sec(s);
    return [[-w, y], [w, y]];
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const index = [];
  groups.forEach((ix, gi) => (g.addGroup(index.length, ix.length, gi), index.push(...ix)));
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.thick = thick(0.5) * 1.06;
  skiGeos.set(key, g);
  return g;
}
/**
 * The top sheet (one per style, pattern and pair of colours): carbon weave (wood on a retro ski) under the graphic in
 * your colours, steel-bright pinstripes and a chevron as neon inlays (the emissive map), SEND down the tail.
 */
function skiTop(style, pattern, a, b) {
  const key = `${style}|${pattern}|${a}|${b}`;
  if (skiMats.has(key)) return skiMats.get(key);
  const W = 128, H = 1024;
  const cv = document.createElement("canvas"), ev = document.createElement("canvas");
  cv.width = ev.width = W;
  cv.height = ev.height = H;
  const g = cv.getContext("2d"), e = ev.getContext("2d");
  // (the canvas runs tail at the bottom (v 0) to tip at the top: y = H (1 - s))
  if (style === "retro") {
    g.fillStyle = "#b9773c";
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(90, 45, 15, ${0.15 + (i % 5) * 0.05})`;
      g.beginPath();
      const x = (i * 37) % W;
      g.moveTo(x, 0);
      for (let y = 0; y <= H; y += 64) g.lineTo(x + Math.sin(y / 90 + i) * 6, y);
      g.stroke();
    }
  } else {
    // a 2x2 twill: tiles shaded across or along, alternating
    for (let y = 0; y < H; y += 8)
      for (let x = 0; x < W; x += 8) {
        const along = ((x + y) / 8) % 2 === 0, gr = g.createLinearGradient(x, y, along ? x : x + 8, along ? y + 8 : y);
        gr.addColorStop(0, "#15161b");
        gr.addColorStop(0.5, along ? "#34363f" : "#2a2c34");
        gr.addColorStop(1, "#15161b");
        g.fillStyle = gr;
        g.fillRect(x, y, 8, 8);
      }
  }
  // the graphic: your colours over the middle of the ski, the carbon showing at the tip and the tail
  const mid = [H * 0.16, H * 0.8];
  g.fillStyle = a;
  if (pattern === "split") (g.fillRect(0, mid[0], W / 2, mid[1] - mid[0]), (g.fillStyle = b), g.fillRect(W / 2, mid[0], W / 2, mid[1] - mid[0]));
  else if (pattern === "fade") {
    const gr = g.createLinearGradient(0, mid[1], 0, mid[0]);
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    g.fillStyle = gr;
    g.fillRect(0, mid[0], W, mid[1] - mid[0]);
  } else if (pattern === "checker") {
    g.fillRect(0, mid[0], W, mid[1] - mid[0]);
    g.fillStyle = b;
    for (let y = mid[0]; y < mid[0] + 160; y += 32) for (let x = ((y - mid[0]) / 32) % 2 ? 32 : 0; x < W; x += 64) g.fillRect(x, y, 32, 32);
  } else if (pattern === "flame") {
    g.fillRect(0, H * 0.45, W, mid[1] - H * 0.45);
    g.fillStyle = b;
    for (let x = 0; x < W; x += 32) {
      g.beginPath();
      g.moveTo(x, mid[1]);
      g.quadraticCurveTo(x + 4, H * 0.55, x + 16, H * 0.4 - (x % 64) * 2);
      g.quadraticCurveTo(x + 22, H * 0.55, x + 32, mid[1]);
      g.fill();
    }
  } else if (pattern !== "solid") {
    // stripe: side panels in your colour, the second colour down the middle
    g.fillRect(0, mid[0], W, mid[1] - mid[0]);
    g.fillStyle = b;
    g.fillRect(W * 0.36, mid[0] - 40, W * 0.28, mid[1] - mid[0] + 80);
  } else g.fillRect(0, mid[0], W, mid[1] - mid[0]);
  // a chevron cut into it at the shovel, and SEND down the tail
  g.fillStyle = "rgba(10, 10, 14, 0.85)";
  g.beginPath();
  g.moveTo(0, mid[0] + 10);
  g.lineTo(W / 2, mid[0] + 70);
  g.lineTo(W, mid[0] + 10);
  g.lineTo(W, mid[0] + 40);
  g.lineTo(W / 2, mid[0] + 100);
  g.lineTo(0, mid[0] + 40);
  g.fill();
  g.save();
  g.translate(W / 2, H * 0.72);
  g.rotate(-Math.PI / 2);
  g.font = "italic 900 54px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(255, 255, 255, 0.92)";
  g.fillText("SEND", 0, 2);
  g.restore();
  // the neon inlays: a pinstripe down each edge and a chevron near the tip, in your second colour (they glow)
  e.fillStyle = "#000";
  e.fillRect(0, 0, W, H);
  for (const c of [g, e]) {
    c.strokeStyle = b;
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(7, H * 0.05);
    c.lineTo(7, H * 0.93);
    c.moveTo(W - 7, H * 0.05);
    c.lineTo(W - 7, H * 0.93);
    c.moveTo(10, H * 0.1 + 18);
    c.lineTo(W / 2, H * 0.1 + 62);
    c.lineTo(W - 10, H * 0.1 + 18);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(cv), glow = new THREE.CanvasTexture(ev);
  tex.colorSpace = glow.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = glow.anisotropy = 4;
  const m = new THREE.MeshPhysicalMaterial({
    map: tex,
    emissiveMap: glow,
    emissive: 0xffffff,
    emissiveIntensity: 0.85,
    roughness: style === "retro" ? 0.5 : 0.32,
    metalness: style === "retro" ? 0 : 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
  });
  m.name = "Ski_Top";
  skiMats.set(key, m);
  return m;
}
const SIDEWALL = new THREE.MeshStandardMaterial({ color: 0xc3c9d4, metalness: 0.92, roughness: 0.22, name: "Ski_Edge" }); // titanal and steel: the edges glint
const WOODWALL = new THREE.MeshStandardMaterial({ color: 0x8a5528, roughness: 0.5, name: "Ski_Wood" });
const BASE = new THREE.MeshStandardMaterial({ color: 0x121216, metalness: 0.2, roughness: 0.42, name: "Ski_Base" });
/** Boxes merged into one geometry (each [sx, sy, sz, x, y, z, rx, ry, rz]): a binding's parts in one draw. */
function boxes(list) {
  const pos = [], nor = [], q = new THREE.Matrix4(), e = new THREE.Euler();
  for (const [sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0] of list) {
    const b = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    b.applyMatrix4(q.makeRotationFromEuler(e.set(rx, ry, rz)).setPosition(x, y, z));
    pos.push(...b.attributes.position.array);
    nor.push(...b.attributes.normal.array);
    b.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/**
 * An alpine binding on a ski for a boot of this size (in the ski's frame: the boot's middle at z 0, its sole at y
 * `sole`): a plate under the boot, the toe piece with its wings round the toe lug, the heel piece with its lever over
 * the heel lug and its step-in pedal, and the brake's arms either side. [body (your colour), dark parts].
 */
function bindingGeometry(waist, toe, heel, sole) {
  const key = [waist, toe, heel, sole].map((v) => v.toFixed(3)).join("|");
  if (bindGeos.has(key)) return bindGeos.get(key);
  const w = Math.min(waist * 0.62, 0.16), plate = sole - 0.004;
  const body = boxes([
    [w * 0.9, 0.05, 0.1, 0, plate + 0.03, toe + 0.035], // the toe housing
    [w * 0.25, 0.028, 0.05, w * 0.36, plate + 0.034, toe - 0.005, 0, -0.35], // its wings over the lug
    [w * 0.25, 0.028, 0.05, -w * 0.36, plate + 0.034, toe - 0.005, 0, 0.35],
    [w * 0.95, 0.07, 0.14, 0, plate + 0.04, heel - 0.06], // the heel housing
    [w * 0.55, 0.022, 0.13, 0, plate + 0.085, heel - 0.035, 0.42], // the lever, up and back
  ]);
  const dark = boxes([
    [w, 0.016, toe - heel + 0.06, 0, plate - 0.008, (toe + heel) / 2], // the plate
    [w * 0.5, 0.012, 0.07, 0, plate + 0.004, toe - 0.06], // the toe's glide pad
    [w * 0.7, 0.02, 0.06, 0, plate + 0.006, heel + 0.03], // the step-in pedal
    [0.012, 0.012, 0.16, w * 0.62, plate - 0.002, heel + 0.04, 0.25, 0.3], // the brake's arms
    [0.012, 0.012, 0.16, -w * 0.62, plate - 0.002, heel + 0.04, 0.25, -0.3],
  ]);
  const out = [body, dark];
  bindGeos.set(key, out);
  return out;
}
/**
 * One ski (its tip toward +z), length and waist in metres, with its binding set for `boot`: { toe, heel } (the lugs' z
 * from the boot's middle) and `sole` (the boot's sole over the ski's base, m). A few draw calls; every part shared.
 */
function buildSki(gear, len, wid, boot = { toe: 0.24, heel: -0.24 }) {
  const s = gear.skis;
  const g = new THREE.Group();
  const geo = skiGeometry(s.style, len, wid);
  const ski = new THREE.Mesh(geo, [skiTop(s.style, s.pattern, s.color, s.color2), s.style === "retro" ? WOODWALL : SIDEWALL, BASE]);
  ski.castShadow = true;
  g.add(ski);
  const sole = geo.userData.thick + 0.016;
  const [body, dark] = bindingGeometry(wid, boot.toe, boot.heel, sole);
  const bm = mat(s.color2, "gloss"), dm = mat("#1d1b22", "gloss");
  g.add(new THREE.Mesh(body, bm), new THREE.Mesh(dark, dm));
  for (const c of g.children) c.castShadow = true;
  g.userData.sole = sole; // how far over the ski's base the boot's sole sits
  return g;
}
/**
 * A snowboard (its nose toward +z, its top at y 0.03): the deck and its rounded nose and tail (a twin's alike, a
 * directional's tail shorter, a swallowtail's split), the top sheet's pattern, and two bindings set duck (15° out each)
 * `half` m either side of its middle; `toe` is the side the rider's toes point (+1 or −1 across, x).
 */
function buildBoard(gear, len, wid, half, toe) {
  const b = gear.board;
  const g = new THREE.Group();
  const top = topSheet(b.pattern, b.color, b.color2), base = mat(b.style === "retro" ? "#7a4a22" : "#1a1424");
  const t = 0.03, mid = len * 0.78;
  g.add(piece(G.box, top, [wid, t, mid], [0, t / 2, 0]));
  g.add(piece(G.box, base, [wid * 1.02, t * 0.4, mid], [0, 0.003, 0]));
  const nose = b.style === "powder" ? 1.3 : 1, tailK = b.shape === "directional" ? 0.7 : 1;
  g.add(piece(G.disc, top, [wid / 2, t / 0.08, (len * 0.13 * nose) / 0.5], [0, t / 2 + 0.03 * nose, mid / 2 + len * 0.05 * nose], [-0.32 * nose, 0, 0]));
  if (b.shape === "swallow") for (const sx of [-1, 1]) g.add(piece(G.box, top, [wid * 0.42, t, len * 0.1], [sx * wid * 0.27, t / 2 + 0.02, -mid / 2 - len * 0.04], [0.28, sx * 0.25, 0]));
  else g.add(piece(G.disc, top, [wid / 2, t / 0.08, (len * 0.13 * tailK) / 0.5], [0, t / 2 + 0.03 * tailK, -mid / 2 - len * 0.05 * tailK], [0.32 * tailK, 0, 0]));
  // the bindings: a base plate, the highback on the heel side, two straps (or a rear-entry's one wide one) over the toes
  const bm = mat(b.bindColor, "gloss"), dark = mat("#1a1424");
  for (const [z, ang] of [[half, 0.26], [-half, -0.26]]) {
    const bg = new THREE.Group();
    bg.add(piece(G.box, dark, [wid * 0.8, 0.035, 0.22], [0, t + 0.02, 0]));
    bg.add(piece(G.box, bm, [0.03, b.bindings === "rear" ? 0.26 : 0.2, 0.2], [-toe * wid * 0.36, t + 0.14, 0], [0, 0, toe * 0.18]));
    if (b.bindings === "rear") bg.add(piece(G.box, bm, [wid * 0.62, 0.07, 0.17], [toe * wid * 0.06, t + 0.12, 0]));
    else for (const dz of [-0.06, 0.07]) bg.add(piece(G.box, bm, [wid * 0.66, 0.045, 0.05], [toe * wid * 0.04, t + 0.11, dz]));
    bg.position.z = z;
    bg.rotation.y = ang * toe;
    g.add(bg);
  }
  return g;
}
// how far under a Sky Gondola's bench (where you sit) its floor's top is (ski/cabin.js)
const CABIN_DROP = CABIN.bench.up;
const HANG = -1.25; // a board hanging from its front binding: its tail down under the foot, tipped a little forward
/** A pole (in a mitten), its basket at the bottom. */
function buildPole(gear, h) {
  const p = gear.poles;
  const m = mat(p.color, p.style === "neon" ? "neon" : "gloss");
  const g = new THREE.Group();
  if (p.style === "bent") {
    g.add(piece(G.cyl, m, [0.014, h * 0.45, 0.014], [0, -h * 0.22, 0]));
    g.add(piece(G.cyl, m, [0.014, h * 0.58, 0.014], [0, -h * 0.68, 0.05], [0.15, 0, 0]));
  } else g.add(piece(G.cyl, m, [0.014, h, 0.014], [0, -h / 2, 0]));
  g.add(piece(G.cyl, mat("#1a1424"), [0.03, 0.12, 0.03], [0, -0.02, 0]));
  g.add(piece(G.disc, mat(p.color), [0.06, 1, 0.06], [0, -h + 0.08, p.style === "bent" ? 0.12 : 0]));
  return g;
}

/**
 * Nitro's rocket pack (in the back attachment's frame: -z the back, y up; sized to the body's height H): a plate with the
 * Send mark on it, and two small Send rockets up the back either side of it, their nozzles down behind you.
 */
function rocketPack(H) {
  const g = new THREE.Group();
  g.name = "rocketPack";
  const r = 0.032 * H, len = 0.24 * H, tilt = 0.25; // (leant in at the top, as the back is)
  const pair = rocketPair({ x: 0.075 * H, y: 0, z: 0, len, r, tint: PAL.acid });
  pair.rotation.x = tilt - Math.PI / 2; // (its noses up the back; its pylons into it)
  pair.position.set(0, -0.13 * H, -r - 0.02 * H);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1 * H, 0.2 * H, 0.025 * H), mat("#1a1424", "gloss"));
  plate.position.set(0, -0.02 * H, -0.04 * H);
  plate.rotation.x = tilt;
  const badge = sticker(brandMats()?.badge, 0.085 * H, 0.085 * H);
  if (badge) badge.position.set(0, 0.02 * H, -0.014 * H), (badge.rotation.y = Math.PI), plate.add(badge);
  g.add(pair, plate);
  return g;
}

/**
 * The gear on one avatar (avatar.js): its pieces built from a gear, shown while it skis.
 * The body's size is measured once from the model, so the helmet and the suit fit any Sendling.
 */
export function createGearRig(avatar) {
  const root = avatar.root;
  const rig = { skis: avatar.skiRig, head: new THREE.Group(), body: new THREE.Group(), hands: [new THREE.Group(), new THREE.Group()], board: new THREE.Group(), seat: new THREE.Group(), cabin: new THREE.Group() };
  rig.head.name = "skiHead";
  rig.body.name = "skiBody";
  // the board under the feet and the seated legs: at the feet, turned with you (the body turns sideways on a board)
  rig.board.name = "snowboard";
  rig.seat.name = "skiSeated";
  rig.cabin.name = "skiSeatedCabin";
  rig.board.visible = rig.seat.visible = rig.cabin.visible = false;
  root.add(rig.board, rig.seat, rig.cabin);
  let seatSkis = [], seatBoots = [], hangBoard = null;
  let feet = []; // { ankle, leg, side, C, ski }: each boot's foot and its ski, flexing at the ankle (bindFeet, poseFeet)
  let pack = null, packLit = false; // nitro's rocket pack (rocketPack), made the first time it's lit
  let fit = null; // { H, R, headY, headR, faceZ } in the avatar's root frame (metres)
  let body = null, worn = null; // the body measured for the ski wear (wear.js measureBody), and what's worn now (dressUp)
  const hidden = new Set(); // what the ski wear has put out of sight (a fin, your clothes), to show again after
  function unwear() {
    for (const F of feet) F.ankle.removeFromParent();
    feet = [];
    if (!worn) return;
    setWorn(false);
    for (const [o] of worn.meshes) o.removeFromParent();
    worn.deco.removeFromParent();
    worn.dispose();
    worn = null;
  }
  /** The ski wear on or off: its pieces, the crest tucked under a helmet, your fin and clothes out of sight. */
  function setWorn(on) {
    if (!worn) return;
    for (const [o] of worn.meshes) o.visible = on;
    worn.deco.visible = on;
    tuckCrest(body, on && worn.crestDown && wanted?.helmet?.style !== "none");
    if (on) {
      const off = [...worn.hide];
      for (const o of Object.values(avatar.hung ?? {})) {
        let p = o, keep = false;
        for (; p; p = p.parent) if (/Attach_(Pet|Backdrop)/.test(p.name)) keep = true;
        if (!keep) off.push(o);
      }
      // (a garment's sleeves and trouser legs ride the limbs: sendlings' own parts are named Sendling_…)
      avatar.model?.traverse((o) => /_(Leg|Arm)_[LR]$/.test(o.name) && !/^(Sendling|Sendy)_/.test(o.name) && !o.userData.skiWear && off.push(o));
      for (const o of off) if (o.visible) (hidden.add(o), (o.visible = false));
    } else {
      for (const o of hidden) o.visible = true;
      hidden.clear();
    }
  }
  // a piece put on while you ski (your look loading in, a new Sendling) goes out of sight too: each frame, anything
  // new hung on the avatar since the last look (a hat, a cape, something held) is hidden as the ski wear went on
  const seenHung = new WeakSet();
  function hideLate() {
    let fresh = false;
    for (const o of Object.values(avatar.hung ?? {})) if (o && !seenHung.has(o)) (seenHung.add(o), (fresh = true));
    if (!fresh) return;
    if (worn) setWorn(true);
    for (const slot of ["head", "face"]) {
      const node = avatar.attach?.[slot];
      if (node) for (const c of node.children) if (c !== rig.head && c.visible) (c.userData.skiWas = true), (c.visible = false);
    }
  }
  let gearKey = "", shown = false, saved = null;
  const tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), rootS = new THREE.Vector3();

  function measure() {
    const model = avatar.model;
    if (!model) return null;
    root.updateMatrixWorld(true);
    // (the creature's own parts only: a backdrop, a floating pet or a tall hat would make the poles and seat legs long)
    const box = new THREE.Box3(), b = new THREE.Box3();
    model.traverse((o) => {
      if (!o.isMesh || !ownPart(model, o)) return;
      o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
      box.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    if (box.isEmpty()) box.setFromObject(model);
    const inv = root.matrixWorld.clone().invert();
    box.applyMatrix4(inv);
    const H = box.max.y - box.min.y;
    const R = Math.min(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5;
    const yOf = (node, def) => {
      if (!node) return def;
      node.getWorldPosition(tmpV);
      root.worldToLocal(tmpV);
      return tmpV.y;
    };
    const headY = yOf(avatar.attach.head, H * 0.9), bodyY = yOf(avatar.attach.body ?? avatar.attach.back, H * 0.5);
    return { H, R, headY: Math.min(headY, H), bodyY, headR: Math.max(0.22, R * 0.8), faceZ: R * 0.95 };
  }
  // the groups hang on the avatar's empties, in metres (their scale undone)
  function hangOn(node, g) {
    if (!node) return false;
    if (g.parent !== node) node.add(g);
    node.getWorldScale(tmpS);
    root.getWorldScale(rootS);
    g.scale.setScalar(rootS.x / (tmpS.x || 1));
    return true;
  }

  function build(gear, made = null) {
    for (const g of [rig.head, rig.body, ...rig.hands, rig.board, rig.seat, rig.cabin]) g.clear();
    if (rig.skis) for (const c of [...rig.skis.children]) rig.skis.remove(c);
    const F = fit, onBoard = gear.ride === "board", standSkis = [];
    // the ski wear first, made from this Sendling's own body (wear.js), boots and all; without a body to fit, the old
    // way: the suit's colours on its tints
    unwear();
    body ??= measureBody(avatar);
    if (body) {
      worn = made ?? dressUp(body, gear);
      for (const [o, parent] of worn.meshes) parent.add(o);
      body.node.add(worn.deco);
      setWorn(shown);
    }
    // each boot in the frame the skis hang in (the avatar's body), left foot first: its sole's middle, its lugs' reach
    const frame = rig.skis?.parent ?? root;
    frame.updateMatrixWorld(true);
    const toFrame = frame.matrixWorld.clone().invert();
    const boots = (worn?.boots ?? [])
      .map((b) => {
        const leg = b.parts[0]?.parent;
        if (!leg) return null;
        const p = new THREE.Vector3(b.x, b.soleY, b.z).applyMatrix4(leg.matrixWorld).applyMatrix4(toFrame);
        return { ...b, src: b, at: p, toe: b.toeZ - b.z, heel: b.heelZ - b.z };
      })
      .filter(Boolean)
      .sort((a, b) => a.at.x - b.at.x);
    // skis: the length in cm, a toy's skis a little shorter than the real ones; the width in mm, wider to read (and
    // never much narrower than the boot on it)
    const len = (gear.skis.len / 100) * 0.92, wid = Math.max((gear.skis.width / 1000) * 1.9, (boots[0]?.width ?? 0) * 0.6);
    // a snowboard: its length and waist the same way; regular stance has the left foot (+x when you face +z) first
    const regular = gear.board.stance !== "goofy", bLen = (gear.board.len / 100) * 0.92, bWid = (gear.board.width / 1000) * 1.25;
    const half = Math.min(bLen * 0.2, Math.max(0.16, F.R * 0.55));
    if (onBoard) {
      const b = buildBoard(gear, bLen, bWid, half, regular ? -1 : 1);
      b.position.y = 0.07; // its base on the snow, not in it (the snow's triangles run a few cm either side of the maths)
      rig.board.add(b);
    } else {
      // each ski under its boot, the binding's toe and heel pieces on the boot's lugs, its base on the snow (avatar.js
      // stands you SKI_STACK up on them); bindFeet then clicks each into its boot, on its own foot
      for (const [i, side] of [-1, 1].entries()) {
        const b = boots[i], ski = buildSki(gear, len, wid, b ?? undefined);
        if (b) ski.position.set(b.at.x, b.at.y - ski.userData.sole, b.at.z);
        else ski.position.set(side * Math.max(0.16, F.R * 0.42), -SKI_STACK, 0.05);
        rig.skis.add(ski);
        if (b) standSkis.push([b.src, ski]);
      }
      // poles in the mittens
      rig.hands.forEach((g) => g.add(buildPole(gear, Math.max(0.9, F.H * 0.62))));
    }
    // seated on a chairlift (your feet's point on the seat's top, facing +z): thighs along the seat, a bend at the knee
    // over its front edge, shins hanging, your own boots on them (the same ones you ski in) with the skis clicked in and
    // resting on the footrest, or the board from the front foot (a board rider rides up with the back foot out); in a
    // Sky Gondola's cabin (rig.cabin) the same legs with the boots on its floor, the skis or board in the rack outside
    const lk = Math.max(0.6, Math.min(1.25, F.H / 1.5)), w = Math.max(0.11, F.R * 0.38), lr = 0.075 * lk;
    const su = { ...gear.suit, ...(SUITS[gear.suit.style]?.force ?? {}) };
    const pants = mat(SUITS[gear.suit.style]?.pants === "color2" ? su.color2 : su.color), boot = mat("#262033", "gloss");
    const knee = [0.07, 0.3], ankle = [-0.36 * lk, 0.3 + 0.14 * lk];
    seatSkis = [];
    seatBoots = [];
    hangBoard = null;
    seatLegs(rig.seat, false);
    seatLegs(rig.cabin, true);
    bindFeet(standSkis);

    function seatLegs(group, cabin) {
      // (in a cabin: the sole on its floor, CABIN_DROP under the bench, the shin no longer than it hangs on a chair)
      const anklesAt = (B) => (cabin ? [Math.max(ankle[0], -CABIN_DROP + (B ? B.ankle.y - B.soleY : lr * 1.6)), knee[1] + 0.06] : ankle);
      for (const [i, side] of [-1, 1].entries()) {
        const sx = side * w, B = boots[i], ankle = anklesAt(B);
        const thigh = knee[1] + 0.03;
        group.add(piece(G.cyl, pants, [lr, thigh, lr], [sx, 0.08, thigh / 2 - 0.03], [Math.PI / 2, 0, 0]));
        group.add(piece(G.ball, pants, [lr * 1.05, lr * 1.05, lr * 1.05], [sx, knee[0], knee[1]]));
        const dy = ankle[0] - knee[0], dz = ankle[1] - knee[1], shin = Math.hypot(dy, dz);
        group.add(piece(G.cyl, pants, [lr * 0.92, shin, lr * 0.92], [sx, (knee[0] + ankle[0]) / 2, (knee[1] + ankle[1]) / 2], [Math.atan2(dz, dy), 0, 0]));
        // the boot: its ankle at the shin's end, swinging a little from it (on a chair)
        const holder = new THREE.Group();
        holder.position.set(sx, ankle[0], ankle[1]);
        group.add(holder);
        if (!cabin) seatBoots.push(holder);
        let soleAt = [sx, ankle[0] - lr * 1.6, ankle[1] + lr * 0.5];
        if (B) {
          const inner = new THREE.Group();
          inner.position.copy(B.ankle).negate();
          // (the same geometry and materials as the boots you ski in; shown with the seat, whatever the standing ones are)
          for (const o of B.parts) inner.add(Object.assign(o.clone(), { visible: true }));
          holder.add(inner);
          soleAt = [sx + B.x - B.ankle.x, ankle[0] + B.soleY - B.ankle.y, ankle[1] + B.z - B.ankle.z];
          if (!onBoard && !cabin) {
            const ski = buildSki(gear, len, wid, B);
            ski.position.set(B.x, B.soleY - ski.userData.sole, B.z);
            inner.add(ski);
            seatSkis.push(ski);
          }
        } else {
          holder.add(piece(G.box, boot, [lr * 2.2, lr * 2, lr * 3.6], [0, -lr * 0.6, lr * 0.5]));
          if (!onBoard && !cabin) {
            const ski = buildSki(gear, len, wid);
            ski.position.set(0, -lr * 1.6 - ski.userData.sole, lr * 0.5);
            holder.add(ski);
            seatSkis.push(ski);
          }
        }
        if (onBoard && !cabin && (side > 0) === regular) {
          // the front foot: its binding on it, the rest of the board hanging below it (tail down), a little out from the chair
          const h = new THREE.Group();
          h.position.set(...soleAt);
          const b = buildBoard(gear, bLen, bWid, half, regular ? -1 : 1);
          b.position.set(0, 0, -half); // the front binding at the foot
          h.add(b);
          h.rotation.set(HANG, 0, side * 0.12);
          group.add(h);
          hangBoard = h;
        }
      }
    }
  }

  /**
   * Each boot's foot (its shell and what's on it) and the ski clicked into it go onto an ankle on its own leg, the cuff
   * left on the shin, as a real boot's shell and cuff are hinged: the ski goes wherever its own foot goes (a carve, a
   * snowplough, a skating step: avatar.js skiLegs), and poseFeet turns each ankle every frame so its ski lies as the skis'
   * frame says (flat along the slope, on edge in a carve, turning with a flip) plus what that foot does (skiFeet). With
   * no legs (Sendy) or no body to fit, the skis stay in the frame at the feet. `pairs`: [[boot, its standing ski]].
   */
  function bindFeet(pairs) {
    const frame = rig.skis?.parent, legs = avatar.legs ?? [];
    if (!frame || !worn) return;
    frame.updateMatrixWorld(true);
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), sa = new THREE.Vector3(), sb = new THREE.Vector3();
    for (const B of worn.boots) {
      // (the boot is in the frame of its foot's parent: the leg, or a node under it)
      const leg = B.parts[0]?.parent, L = legs.find((l) => { for (let p = leg; p; p = p.parent) if (p === l.node) return true; return false; });
      if (!L) continue;
      const ankle = new THREE.Group();
      ankle.name = "skiAnkle";
      ankle.position.copy(B.ankle);
      leg.add(ankle);
      ankle.updateMatrixWorld(true);
      for (const o of B.parts) if (o.userData.bootFoot) ankle.attach(o);
      // the foot's turn from the skis' frame (the body's) with its leg as it stands at rest: the ski sits in it as it was
      // built under the boot, and poseFeet keeps it so
      const below = new THREE.Quaternion();
      for (let p = leg; p !== L.node; p = p.parent) below.premultiply(p.quaternion);
      const C = frame.getWorldQuaternion(qa).invert().multiply(L.node.parent.getWorldQuaternion(qb)).multiply(L.rest).multiply(below).clone();
      const foot = { ankle, leg, side: L.side, C, ski: null };
      const ski = pairs.find(([b]) => b === B)?.[1];
      if (ski) {
        const k = frame.getWorldScale(sa).x / (ankle.getWorldScale(sb).x || 1); // (metres into the leg's units)
        ski.quaternion.copy(C).invert();
        ski.scale.setScalar(k);
        ski.position.set(B.x, B.soleY, B.z).sub(B.ankle).sub(sa.set(0, ski.userData.sole * k, 0).applyQuaternion(ski.quaternion));
        ankle.add(ski);
        foot.ski = ski;
      }
      feet.push(foot);
    }
  }
  // every frame, once avatar.js has posed the limbs: each ankle turned so its ski lies as the skis' frame lies, turned by
  // what its foot does (toe in or out, an edge, the tip up), the ski seen while the gear is on and the skis are (avatar.js)
  const PF = { qL: new THREE.Quaternion(), qR: new THREE.Quaternion(), qE: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, "YXZ") };
  function poseFeet(m = {}) {
    poles(m);
    if (!feet.length || !rig.skis) return;
    rig.skis.getWorldQuaternion(PF.qR);
    const ex = avatar.skiFeet;
    for (const F of feet) {
      const e = ex?.[F.side < 0 ? "L" : "R"];
      PF.qE.setFromEuler(PF.e.set(e?.pitch ?? 0, e?.yaw ?? 0, e?.roll ?? 0));
      F.ankle.quaternion.copy(F.leg.getWorldQuaternion(PF.qL).invert()).multiply(PF.qR).multiply(PF.qE).multiply(F.C);
      if (F.ski) F.ski.visible = shown && rig.skis.visible; // (surfing sets the ski codes too, its board on, no skis)
    }
  }
  // the poles in your hands: as they hang (skiing); carried across your lap on a chairlift, each from its hand toward the
  // other side and a little forward, so nothing hangs down through the footrest; stowed with the skis in a cabin's rack
  const PL = { q: new THREE.Quaternion(), qh: new THREE.Quaternion(), d: new THREE.Vector3(), v: new THREE.Vector3(), down: new THREE.Vector3(0, -1, 0) };
  function poles(m) {
    const lift = m.ski === 4;
    for (const h of rig.hands) {
      const pole = h.children[0];
      if (!pole) continue;
      pole.visible = !(lift && (m.cabin || m.bikeLift));
      if (!lift && !m.skiPoles) {
        pole.quaternion.identity();
        continue;
      }
      const sx = Math.sign(root.worldToLocal(h.getWorldPosition(PL.v)).x) || 1;
      if (lift) PL.d.set(-sx, -0.08, 0.3).normalize();
      else PL.d.copy(sx > 0 ? m.skiPoles.R : m.skiPoles.L); // (a racer's: planted, trailing or swung, Send Skiing)
      root.getWorldQuaternion(PL.q).multiply(PL.qh.setFromUnitVectors(PL.down, PL.d));
      pole.quaternion.copy(h.getWorldQuaternion(PL.qh).invert().multiply(PL.q));
    }
  }
  const offPosed = avatar.onPosed?.(poseFeet);

  // the suit's colours on the Sendling's own tint materials while it skis (each avatar has its own copies)
  function tintMats() {
    const out = [];
    avatar.model?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) if (/^(Tint_Primary|Tint_Secondary|Tint_Accent|Sendy_Body|Sendy_Hand|Sendy_Fin)$/.test(m.name)) out.push(m);
    });
    return out;
  }
  function suitOn(gear) {
    if (body) return setWorn(true);
    const list = tintMats();
    if (!saved) saved = list.map((m) => [m, m.color.clone()]);
    const by = { Tint_Primary: gear.suit.color, Sendy_Body: gear.suit.color, Tint_Secondary: gear.suit.color2, Sendy_Hand: gear.suit.color2, Sendy_Fin: gear.suit.color2, Tint_Accent: gear.suit.trim };
    for (const m of list) if (by[m.name]) m.color.set(by[m.name]);
  }
  function suitOff() {
    if (body) return setWorn(false);
    if (!saved) return;
    for (const [m, c] of saved) m.color.copy(c);
    saved = null;
  }

  let wanted = null, due = false;
  return {
    /** Your gear from now on: made a piece at a time by fitting(), or by show() at the latest (nobody sees it till then). */
    keep(gear) {
      if (shown) return this.wear(gear);
      wanted = cleanGear(gear ?? {}) ?? cleanGear({});
      due = true;
      if (avatar.model) (fit ??= measure()), (body ??= measureBody(avatar)); // (measured standing still, whatever you do meanwhile)
    },
    /** What was kept is made (yields between the pieces). */
    *fitting() {
      if (!due || !fit) return;
      const gear = wanted, steps = body && dressing(body, gear);
      let step = steps?.next();
      for (; step && !step.done; step = steps.next()) {
        yield;
        if (!due || wanted !== gear) return; // (needed at once, or another's wanted since)
      }
      this.wear(gear, step?.value);
    },
    /** Puts this gear on (built once per change); null takes the defaults in the avatar's colours. made: what dressing() made of it. */
    wear(gear, made = null) {
      wanted = cleanGear(gear ?? {}) ?? cleanGear({});
      due = false;
      const key = JSON.stringify(wanted);
      if (!avatar.model) return;
      fit ??= measure();
      if (!fit) return;
      if (key !== gearKey) {
        gearKey = key;
        build(wanted, made);
        if (shown) (suitOff(), suitOn(wanted));
      }
    },
    /** On skis or off them: the pieces show, the suit's colours go on (or come back off). */
    show(on) {
      if (wanted && (due ? on : !gearKey)) this.wear(wanted);
      if (!gearKey) return;
      if (on === shown) {
        // a look change while skiing (a new Sendling, colours) put the tints back: put the suit on again
        if (on && !body && saved && saved.some(([m]) => m.color.getHex() !== new THREE.Color(this.colorFor(m.name)).getHex())) (saved = null), suitOn(wanted);
        return;
      }
      shown = on;
      hangOn(avatar.attach.head, rig.head);
      hangOn(avatar.attach.body ?? avatar.attach.back, rig.body);
      hangOn(avatar.attach.hand, rig.hands[0]);
      hangOn(avatar.attach.handL ?? avatar.attach.hand, rig.hands[1]);
      for (const g of [rig.head, rig.body, ...rig.hands]) g.visible = on;
      if (rig.skis) rig.skis.userData.show = on;
      if (!on) rig.board.visible = rig.seat.visible = rig.cabin.visible = false;
      if (!on && pack) (pack.visible = false), (packLit = false);
      // a hat or face piece hides under the helmet and goggles while skiing (and comes back after)
      for (const slot of ["head", "face"]) {
        const node = avatar.attach[slot];
        if (!node) continue;
        for (const c of node.children) if (c !== rig.head) c.visible = on ? (c.userData.skiWas = c.visible, false) : c.userData.skiWas ?? c.visible;
      }
      if (on) suitOn(wanted);
      else suitOff();
    },
    /**
     * Every frame: the board under you (along the slope, on its edge in a carve, turning with a flip in the air) and,
     * on a chairlift, the seated legs, their skis swaying a little with the chair (not with reduced motion).
     */
    pose(m, t = 0, reduced = false) {
      if (!shown || !wanted) return;
      hideLate();
      if (worn?.spin && !reduced) worn.spin.rotation.y = t * 14; // a propeller hat spins
      if (worn?.sparkle && !reduced) worn.sparkle.rotation.y = t * 1.1; // the cosmic stars orbit the feet
      const lift = m.ski === 4, onBoard = wanted.ride === "board", cabin = lift && Boolean(m.cabin);
      rig.seat.visible = lift && !cabin;
      rig.cabin.visible = cabin; // (a Sky Gondola's cabin: feet on its floor, the skis or board in the rack outside)
      rig.board.visible = onBoard && !lift;
      if (rig.board.visible) {
        rig.board.rotation.x = (m.ski === 1 ? -(m.skiPitch ?? 0) : 0) + (m.ski === 2 ? m.skiFlip ?? 0 : 0);
        rig.board.rotation.z = m.ski === 1 ? -(m.skiEdge ?? 0) * 0.3 : 0;
        if (m.ski === 1 && m.skiFrame) rig.board.quaternion.copy(m.skiFrame);
        else rig.board.rotation.y = 0;
      }
      // nitro: the rocket pack on your back, lit (on the snow or in the air)
      const k = m.ski === 1 || m.ski === 2 ? m.skiNitro ?? 0 : 0;
      if ((k > 0 || packLit) && (pack || fit)) {
        pack ??= rocketPack(fit.H);
        if (hangOn(avatar.attach.back ?? avatar.attach.body, pack)) (pack.visible = k > 0), burn(pack, k, t, reduced);
        packLit = k > 0;
      }
      if (lift && !cabin) {
        // up a summer mountain (m.bikeLift) there are no skis (your bike's on the chair's hook): just your boots
        const bare = Boolean(m.bikeLift);
        for (const s of seatSkis) s.visible = !bare;
        if (hangBoard) hangBoard.visible = !bare;
        // the boots (and the skis clicked into them) hang from the shins, tips a little down, swaying with the chair
        const sway = reduced ? 0 : Math.sin(t * 1.6) * 0.06;
        seatBoots.forEach((b, i) => (b.rotation.x = 0.14 + sway * (i ? 1 : 0.8)));
        if (hangBoard) hangBoard.rotation.x = HANG + sway;
      }
    },
    colorFor(name) {
      const su = wanted?.suit;
      return name === "Tint_Primary" || name === "Sendy_Body" ? su.color : name === "Tint_Accent" ? su.trim : su.color2;
    },
    get shown() {
      return shown;
    },
    dispose() {
      if (shown) this.show(false);
      offPosed?.();
      unwear();
      for (const g of [rig.head, rig.body, ...rig.hands, rig.board, rig.seat, rig.cabin]) g.removeFromParent();
      pack?.removeFromParent();
      if (rig.skis) rig.skis.clear();
    },
  };
}
