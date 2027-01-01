// The Send brand on the vehicles (UNIVERSE.md §4): the Send mark (img/logo-mark-sm.png: the lime S with its rocket),
// SEND (the wordmark, white with an ink edge) and a race plate (the mark on a white board with a number under it), as
// stickers: flat planes laid on a part, a little in front of it (polygonOffset), seen from either side. A browser only:
// in Node (the tests) there are no pictures, so every one is null and nothing is stuck on.
//
//   const m = brandMats();                 { mark, word, badge } materials, or null (badge: the mark on an ink disc,
//                                          for a part in the mark's own lime)
//   sticker(m.mark, w, h)                  a w × h plane wearing it (a Mesh), or null
//   plateMat(n, colour)                    a race plate's material (number n, its border in colour), or null
import * as THREE from "three";
import { PAL } from "./mats.js";

const OPTS = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, forceSinglePass: true }; // (flat: three.js needn't draw the far side first, there's none)
const MARK = "img/logo-mark-sm.png";
let mats = null, markImg = null;
const plates = new Map();

/** The Send mark as an image, loaded once (a callback for each canvas waiting on it). */
function withMark(fn) {
  if (!markImg) {
    markImg = new Image();
    markImg.waiting = [];
    markImg.onload = () => markImg.waiting.splice(0).forEach((f) => f(markImg));
    markImg.src = MARK;
  }
  if (markImg.complete && markImg.naturalWidth) fn(markImg);
  else markImg.waiting.push(fn);
}
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  draw(g, () => (tex.needsUpdate = true));
  return tex;
}
function word(g, text, x, y, px) {
  g.font = `italic 900 ${px}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = px * 0.13;
  g.strokeStyle = PAL.ink;
  g.strokeText(text, x, y);
  g.fillStyle = "#ffffff";
  g.fillText(text, x, y);
}

export function brandMats() {
  if (typeof document === "undefined") return null;
  if (mats) return mats;
  const mark = new THREE.TextureLoader().load(MARK);
  mark.colorSpace = THREE.SRGBColorSpace;
  mark.anisotropy = 4;
  const wordTex = canvasTex(512, 128, (g) => word(g, "SEND", 256, 68, 92));
  const badgeTex = canvasTex(256, 256, (g, done) => {
    const paint = (img) => {
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(128, 128, 124, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = PAL.ink;
      g.beginPath();
      g.arc(128, 128, 112, 0, Math.PI * 2);
      g.fill();
      if (img) g.drawImage(img, 40, 40, 176, 176);
      done();
    };
    paint(null);
    withMark(paint);
  });
  mats = { mark: new THREE.MeshBasicMaterial({ map: mark, ...OPTS }), word: new THREE.MeshBasicMaterial({ map: wordTex, ...OPTS }), badge: new THREE.MeshBasicMaterial({ map: badgeTex, ...OPTS }) };
  return mats;
}

/** A w × h sticker wearing material m (null in Node, or with no material). */
export function sticker(m, w, h) {
  if (!m) return null;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.renderOrder = 2;
  return mesh;
}

/** A race plate: a white board with a rounded border in `colour`, the Send mark and the rider's number under it. */
export function plateMat(n, colour = PAL.acid) {
  if (typeof document === "undefined") return null;
  const key = `${n}|${colour}`;
  if (plates.has(key)) return plates.get(key);
  const tex = canvasTex(256, 256, (g, done) => {
    const paint = (img) => {
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = colour;
      g.beginPath();
      g.roundRect(4, 4, 248, 248, 46);
      g.fill();
      g.fillStyle = "#f7f8fb";
      g.beginPath();
      g.roundRect(18, 18, 220, 220, 36);
      g.fill();
      if (img) g.drawImage(img, 78, 26, 100, 100);
      g.font = "italic 900 104px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = PAL.ink;
      g.fillText(String(n), 128, 182);
      done();
    };
    paint(null);
    withMark(paint);
  });
  const m = new THREE.MeshBasicMaterial({ map: tex, ...OPTS, transparent: true });
  plates.set(key, m);
  return m;
}
