// Send Royale Arenas' surfaces (arena3d.js): every material of the maps' kit (arenas/kit.js MATS) as a physically based
// material with a texture drawn in code: its colour, its pattern at its real size (a brick 0.24 m by 0.07, a plank
// 0.2 m wide, a floor tile 0.6 m), grain and wear, and the same picture as its bump so mortar and seams sit in. `m` is
// how many metres one picture covers (arena3d.js lays UVs in world metres). Drawn once each, on first use.
//
// Photo surfaces (owner's OK 2026-12-22): most materials also have a CC0 scan from ambientCG (img/arena/<id>_{c,n,r}.jpg:
// colour, normal (GL), roughness, 512 px; SOURCES.md lists them). The drawn picture shows at once; the photo replaces it
// when it has loaded. `photo.m` is the meters the scan covers (it sets the UVs), `tint` multiplies its color (`k`: by how much, red, green and blue, for a scan that is darker than the thing), `detail`
// keeps the material's own flat colour and takes only the scan's normal and roughness.
import * as THREE from "three";
import { lightChip } from "../../vr/see.js";

const PHOTO = {
  concrete: { id: "Concrete034", m: 3 },
  plaster: { id: "Plaster002", m: 2.5, tint: "#f2e8d8" },
  ochre: { id: "Plaster002", m: 2.5, tint: "#dcaa66" },
  white: { id: "Plaster002", m: 2.5 },
  sandstone: { id: "Bricks084", m: 2.4 },
  brick: { id: "Bricks105", m: 1.6 },
  stone: { id: "Bricks112B", m: 2.4, k: [1.1, 1.65, 3.6] },
  cobble: { id: "PavingStones150", m: 2 },
  tile: { id: "Tiles107", m: 1.5, tint: "#cfcbc3" },
  asphalt: { id: "Asphalt031", m: 3 },
  sand: { id: "Ground093C", m: 3 },
  dirt: { id: "Ground054", m: 3 },
  grass: { id: "Grass004", m: 2.5 },
  snow: { id: "Snow014", m: 3 },
  planks: { id: "WoodFloor064", m: 2, k: [2.2, 3.5, 11] },
  crate: { id: "Planks037A", m: 1.2, k: [4.2, 5, 5.4] },
  wood: { id: "Wood099", m: 1.5, k: [1.35, 1.5, 1.7] },
  darkwood: { id: "Wood099", m: 1.5, k: [0.64, 0.68, 0.74] },
  steel: { id: "MetalPlates008", m: 4.5, k: [1.75, 1.75, 1.72] },
  rust: { id: "Metal053B", m: 2, tint: "#d29368" },
  gravel: { id: "Gravel043", m: 2 },
  moss: { id: "Rock064", m: 2.5 },
  marble: { id: "Marble012", m: 2.5 },
  carpet: { id: "Carpet016", m: 2, tint: "#b9b2ab" },
  office: { id: "OfficeCeiling001", m: 2.4, tint: "#d6d4ce" },
  terracotta: { id: "RoofingTiles013A", m: 2, detail: true },
  paint: { id: "Metal027", m: 2, detail: true },
  black: { id: "Metal027", m: 2, detail: true },
};
const PHOTOS_ON = !/[?&]tex=code\b/.test(globalThis.location?.search ?? ""); // (?tex=code: the drawn ones only)

// kind: the pattern; c: colour; m: metres a picture; r: roughness; mt: metalness; b: bump strength
export const TEX = {
  concrete: { kind: "speckle", c: "#a9a7a1", m: 3, r: 0.92, b: 0.6 },
  plaster: { kind: "plaster", c: "#e4d8c4", m: 3, r: 0.95, b: 0.5 },
  sandstone: { kind: "blocks", c: "#d8b98a", m: 3, r: 0.9, b: 1, bw: 0.9, bh: 0.45 },
  ochre: { kind: "plaster", c: "#d4a35e", m: 3, r: 0.95, b: 0.5 },
  terracotta: { kind: "tiles", c: "#b8643f", m: 1.2, r: 0.85, b: 0.8, n: 4 },
  brick: { kind: "brick", c: "#9a4b35", m: 1.2, r: 0.9, b: 1 },
  stone: { kind: "blocks", c: "#a39d92", m: 3, r: 0.9, b: 1, bw: 0.75, bh: 0.5 },
  cobble: { kind: "cobble", c: "#8d877c", m: 2, r: 0.88, b: 1.2 },
  tile: { kind: "tiles", c: "#d9d6cf", m: 1.2, r: 0.5, b: 0.6, n: 2 },
  asphalt: { kind: "speckle", c: "#4b4c4f", m: 4, r: 0.95, b: 0.5, dots: 0.5 },
  sand: { kind: "speckle", c: "#d9c193", m: 4, r: 1, b: 0.7, dots: 0.9 },
  dirt: { kind: "speckle", c: "#8a6c4c", m: 4, r: 1, b: 0.8 },
  grass: { kind: "grass", c: "#5e7f3a", m: 3, r: 1, b: 0.6 },
  snow: { kind: "speckle", c: "#eef1f5", m: 4, r: 0.8, b: 0.4, dots: 0.3 },
  wood: { kind: "planks", c: "#8a6646", m: 2, r: 0.85, b: 0.7, n: 8 },
  planks: { kind: "planks", c: "#9b7a52", m: 2, r: 0.85, b: 0.8, n: 10 },
  crate: { kind: "crate", c: "#a88555", m: 1.2, r: 0.85, b: 0.9 },
  steel: { kind: "ribs", c: "#8d9399", m: 1.5, r: 0.45, mt: 0.85, b: 0.6 },
  red: { kind: "ribs", c: "#9c3328", m: 1.5, r: 0.6, mt: 0.4, b: 0.8 },
  blue: { kind: "ribs", c: "#2f5f8c", m: 1.5, r: 0.6, mt: 0.4, b: 0.8 },
  green: { kind: "ribs", c: "#3f6e44", m: 1.5, r: 0.6, mt: 0.4, b: 0.8 },
  yellow: { kind: "ribs", c: "#c99a2c", m: 1.5, r: 0.6, mt: 0.4, b: 0.8 },
  rust: { kind: "ribs", c: "#8a4d2b", m: 1.5, r: 0.8, mt: 0.3, b: 0.9 },
  glass: { kind: "flat", c: "#bcd6e6", m: 2, r: 0.06, mt: 0.2, b: 0, alpha: 0.38 },
  sandbag: { kind: "bags", c: "#a89671", m: 1.4, r: 1, b: 1.2 },
  marble: { kind: "marble", c: "#ece8e1", m: 2.4, r: 0.3, b: 0.3 },
  crystal: { kind: "flat", c: "#eef2ff", m: 2, r: 0.16, b: 0 },
  gold: { kind: "flat", c: "#d9b65a", m: 2, r: 0.32, mt: 1, b: 0 },
  carpet: { kind: "speckle", c: "#6b2f3a", m: 2, r: 1, b: 0.4, dots: 0.4 },
  office: { kind: "tiles", c: "#c9c6bf", m: 1.2, r: 0.75, b: 0.4, n: 2 },
  rubber: { kind: "speckle", c: "#2c2d30", m: 2, r: 1, b: 0.3 },
  white: { kind: "plaster", c: "#f1f0ec", m: 3, r: 0.85, b: 0.3 },
  paint: { kind: "flat", c: "#7d8e9c", m: 2, r: 0.35, mt: 0.5, b: 0 },
  ice: { kind: "speckle", c: "#cfe6f2", m: 3, r: 0.15, b: 0.2, dots: 0.2 },
  gravel: { kind: "cobble", c: "#8e8a82", m: 1, r: 1, b: 1.2, small: true },
  moss: { kind: "grass", c: "#4b6533", m: 2, r: 1, b: 0.8 },
  darkwood: { kind: "planks", c: "#5a412c", m: 2, r: 0.8, b: 0.7, n: 8 },
  copper: { kind: "flat", c: "#b2704a", m: 2, r: 0.4, mt: 0.9, b: 0 },
  black: { kind: "flat", c: "#22252a", m: 2, r: 0.55, mt: 0.6, b: 0 },
  orange: { kind: "ribs", c: "#c46a2a", m: 1.5, r: 0.6, mt: 0.4, b: 0.8 },
};

// (a photo's size sets the UVs: arena3d.js reads TEX[name].m)
if (PHOTOS_ON) for (const [k, p] of Object.entries(PHOTO)) if (TEX[k]) TEX[k].m = p.m;
const PX = lightChip() ? 256 : 512;
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const hashName = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return `#${c.getHexString()}`; };

/** The picture for one material (its colour pattern; the bump reads the same picture's light and dark). */
function draw(name, T) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = PX;
  const g = cv.getContext("2d"), r = rng(hashName(name)), S = PX, px = S / T.m; // px: pixels a metre
  g.fillStyle = T.c;
  g.fillRect(0, 0, S, S);
  const grain = (n, a, sz = 1) => { for (let i = 0; i < n; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a * r()})` : `rgba(255,255,255,${a * r()})`; g.fillRect(r() * S, r() * S, sz, sz); } };
  const mottle = (n, a) => { for (let i = 0; i < n; i++) { const x = r() * S, y = r() * S, rr = (0.1 + r() * 0.5) * px; const gr = g.createRadialGradient(x, y, 0, x, y, rr); const d = r() < 0.5; gr.addColorStop(0, d ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); } };
  switch (T.kind) {
    case "speckle": mottle(40, 0.06); grain(S * S * 0.06 * (T.dots ?? 1), 0.22, Math.max(1, S / 512)); break;
    case "plaster": mottle(60, 0.07); grain(S * S * 0.03, 0.12); for (let i = 0; i < 6; i++) { g.strokeStyle = "rgba(60,40,20,0.08)"; g.lineWidth = 1; g.beginPath(); let x = r() * S, y = r() * S; g.moveTo(x, y); for (let k = 0; k < 6; k++) g.lineTo((x += (r() - 0.5) * 30), (y += r() * 20)); g.stroke(); } break;
    case "blocks": case "brick": {
      const bw = (T.kind === "brick" ? 0.24 : T.bw) * px, bh = (T.kind === "brick" ? 0.075 : T.bh) * px, mortar = Math.max(1, (T.kind === "brick" ? 0.012 : 0.015) * px);
      for (let row = 0, y = 0; y < S; row++, y += bh) for (let x = -(row % 2) * bw * 0.5; x < S; x += bw) {
        g.fillStyle = shade(T.c, 0.86 + r() * 0.24);
        g.fillRect(x + mortar / 2, y + mortar / 2, bw - mortar, bh - mortar);
      }
      g.globalCompositeOperation = "destination-over";
      g.fillStyle = shade(T.c, T.kind === "brick" ? 1.35 : 0.7);
      g.fillRect(0, 0, S, S);
      g.globalCompositeOperation = "source-over";
      grain(S * S * 0.03, 0.15);
      break;
    }
    case "tiles": {
      const n = (T.m / (T.n ? T.m / T.n : 0.6)) | 0, t = S / Math.max(1, n), gap = Math.max(1, S / 256);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { g.fillStyle = shade(T.c, 0.93 + r() * 0.12); g.fillRect(i * t + gap, j * t + gap, t - gap * 2, t - gap * 2); }
      grain(S * S * 0.01, 0.1);
      break;
    }
    case "cobble": {
      const step = (T.small ? 0.05 : 0.16) * px;
      for (let y = 0; y < S + step; y += step * 0.86) for (let x = 0; x < S + step; x += step) {
        g.fillStyle = shade(T.c, 0.75 + r() * 0.4);
        g.beginPath();
        g.ellipse(x + (r() - 0.5) * step * 0.3, y + (r() - 0.5) * step * 0.3, step * 0.46, step * 0.4, r() * 3, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "grass": mottle(50, 0.08); for (let i = 0; i < S * S * 0.02; i++) { g.strokeStyle = r() < 0.5 ? "rgba(20,40,10,0.35)" : "rgba(180,210,120,0.25)"; g.beginPath(); const x = r() * S, y = r() * S; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 4); g.stroke(); } break;
    case "planks": case "crate": {
      const n = T.kind === "crate" ? 6 : T.n, w = S / n;
      for (let i = 0; i < n; i++) {
        g.fillStyle = shade(T.c, 0.85 + r() * 0.25);
        g.fillRect(i * w + 1, 0, w - 2, S);
        for (let k = 0; k < 14; k++) { g.strokeStyle = "rgba(40,25,10,0.12)"; g.beginPath(); const x = i * w + r() * w; g.moveTo(x, 0); g.bezierCurveTo(x + 3, S * 0.3, x - 3, S * 0.6, x + 1, S); g.stroke(); }
        if (T.kind === "planks") { const y = r() * S; g.fillStyle = "rgba(30,18,8,0.5)"; g.fillRect(i * w, y, w, 2); }
      }
      if (T.kind === "crate") { g.strokeStyle = shade(T.c, 0.6); g.lineWidth = S / 14; g.strokeRect(S / 28, S / 28, S - S / 14, S - S / 14); g.beginPath(); g.moveTo(S / 14, S / 14); g.lineTo(S - S / 14, S - S / 14); g.stroke(); }
      break;
    }
    case "ribs": {
      const rib = 0.15 * px;
      for (let x = 0; x < S; x += rib) { const gr = g.createLinearGradient(x, 0, x + rib, 0); gr.addColorStop(0, shade(T.c, 0.78)); gr.addColorStop(0.5, shade(T.c, 1.12)); gr.addColorStop(1, shade(T.c, 0.78)); g.fillStyle = gr; g.fillRect(x, 0, rib, S); }
      mottle(18, 0.08);
      for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(110,60,25,${0.1 + r() * 0.15})`; g.fillRect(r() * S, r() * S, 2 + r() * 10, 6 + r() * 40); } // (rust runs)
      break;
    }
    case "bags": {
      const bw = 0.6 * px, bh = 0.18 * px;
      for (let row = 0, y = 0; y < S; row++, y += bh) for (let x = -(row % 2) * bw * 0.5; x < S; x += bw) { g.fillStyle = shade(T.c, 0.85 + r() * 0.2); g.beginPath(); g.ellipse(x + bw / 2, y + bh / 2, bw * 0.48, bh * 0.46, 0, 0, Math.PI * 2); g.fill(); }
      grain(S * S * 0.03, 0.18);
      break;
    }
    case "marble": mottle(30, 0.05); for (let i = 0; i < 14; i++) { g.strokeStyle = `rgba(120,110,100,${0.08 + r() * 0.12})`; g.lineWidth = 1 + r() * 2; g.beginPath(); let x = r() * S, y = 0; g.moveTo(x, y); while (y < S) g.lineTo((x += (r() - 0.5) * 40), (y += 10 + r() * 30)); g.stroke(); } break;
    default: mottle(10, 0.03);
  }
  return cv;
}

/** The material for a kit material's name (a new one: arena3d.js keeps one each). tone: a color it is seen through (an older roof, slate for clay), kept when its photo comes in. */
export function matOf(name, tone = null) {
  const T = TEX[name] ?? TEX.concrete;
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: T.r, metalness: T.mt ?? 0, name: `arena-${name}` });
  if (T.kind === "flat") m.color.set(T.c);
  else {
    const cv = draw(name, T);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    m.map = tex;
    if (T.b) {
      const bump = new THREE.CanvasTexture(cv);
      bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
      m.bumpMap = bump;
      m.bumpScale = T.b * 1.2;
    }
  }
  const through = () => { if (!tone) return; if (m.map) m.color.multiply(new THREE.Color(tone)); else m.color.set(tone); };
  through();
  if (T.alpha) (m.transparent = true), (m.opacity = T.alpha), (m.depthWrite = false);
  if (PHOTOS_ON && PHOTO[name]) usePhoto(m, PHOTO[name], T, through);
  return m;
}

const loader = new THREE.TextureLoader();
const scans = new Map(); // "<id>_<c|n|r>" → a promise of the texture (each file loads once, whichever materials share it)
function scan(id, k) {
  const key = `${id}_${k}`;
  if (!scans.has(key))
    scans.set(key, loader.loadAsync(`/img/arena/${key}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (k === "c") t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }));
  return scans.get(key);
}
/** Swap the drawn picture for the scan once its files are in (a file that fails leaves the drawn one). */
function usePhoto(m, P, T, through) {
  Promise.all([P.detail ? null : scan(P.id, "c"), scan(P.id, "n"), scan(P.id, "r")]).then(([c, n, r]) => {
    const old = m.map;
    if (c) (m.map = c), P.k ? m.color.setRGB(...P.k) : m.color.set(P.tint ?? "#ffffff");
    else if (old) (m.map = null), m.color.set(T.c);
    through();
    if (m.bumpMap) m.bumpMap.dispose();
    m.bumpMap = null;
    m.normalMap = n;
    m.normalScale.set(1, 1);
    m.roughnessMap = r;
    m.roughness = 1;
    m.needsUpdate = true;
    if (old && old !== m.map) old.dispose();
  }, () => {});
}
