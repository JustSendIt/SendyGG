// What hangs and stands in stone's company (colosseum/stadium.js, land/citadel-town.js): a cloth's or a sign's picture, the
// woven Send banner, letters to cut in stone, a Sendling as a statue.
import * as THREE from "three";

const TAU = Math.PI * 2;

/** A cloth or a sign's picture. */
export function picture(w, h, draw) {
  const cv = document.createElement("canvas"), g = cv.getContext("2d"), tex = new THREE.CanvasTexture(cv);
  (cv.width = w), (cv.height = h), (tex.colorSpace = THREE.SRGBColorSpace), (tex.anisotropy = 8);
  draw(g, () => (tex.needsUpdate = true)), (tex.needsUpdate = true);
  return tex;
}
export const withMark = (fn) => { const img = new Image(); (img.onload = () => fn(img)), (img.src = "/img/logo-mark-sm.png"); };
/** A banner: woven cloth, a gold border, laurel round the Send mark, SEND, a swallowtail hem with its fringe. */
export function bannerPicture(cloth, ink) {
  return picture(384, 768, (g, done) => {
    const paint = (img) => {
      const shape = () => { g.beginPath(), g.moveTo(0, 0), g.lineTo(384, 0), g.lineTo(384, 740), g.lineTo(192, 650), g.lineTo(0, 740), g.closePath(); };
      g.clearRect(0, 0, 384, 768), shape(), (g.fillStyle = cloth), g.fill(), g.save(), g.clip();
      for (let y = 0; y < 768; y += 3) (g.fillStyle = `rgba(0,0,0,${y % 6 ? 0.035 : 0})`), g.fillRect(0, y, 384, 1.5);
      g.restore(), (g.lineJoin = "miter");
      for (const [w, c, k] of [[34, "#c99b34", 0], [22, "#f0d48a", 0], [6, ink, 44]]) { g.save(), g.translate(192, 370), g.scale(1 - k / 384, 1 - k / 768), g.translate(-192, -370), shape(), (g.lineWidth = w), (g.strokeStyle = c), g.stroke(), g.restore(); }
      for (let x = 6; x < 384; x += 9) { const y = 740 - 90 * (1 - Math.abs(x - 192) / 192); (g.strokeStyle = "#d9ab45"), (g.lineWidth = 4), g.beginPath(), g.moveTo(x, y - 6), g.lineTo(x, y + 24), g.stroke(); }
      g.save(), g.translate(192, 262);
      for (let i = 0; i < 38; i++) { const s = i % 2 ? 1 : -1, a = Math.PI / 2 + s * (0.2 + ((i >> 1) / 19) * 2.6), r = 134 + (i % 4 < 2 ? 8 : -8); g.save(), g.rotate(a), g.translate(r, 0), g.rotate(s * (Math.PI / 2 - (i % 4 < 2 ? 0.5 : -0.5))), (g.fillStyle = "#d6a640"), g.beginPath(), g.ellipse(0, 0, 17, 6.5, 0, 0, TAU), g.fill(), g.restore(); }
      (g.fillStyle = "#fbf6e6"), g.beginPath(), g.arc(0, 0, 108, 0, TAU), g.fill();
      if (img) g.drawImage(img, -96, -96, 192, 192);
      g.restore(), (g.font = "900 92px Georgia, 'Times New Roman', serif"), (g.textAlign = "center"), (g.textBaseline = "middle"), (g.fillStyle = ink), g.fillText("SEND", 192, 500), (g.fillStyle = "#d6a640"), g.fillRect(96, 562, 192, 7);
      done();
    };
    paint(null), withMark(paint);
  });
}
/** Letters alone, to be cut in stone or cast in bronze. */
export const letters = (text, w = 2048, h = 192) => picture(w, h, (g) => { g.clearRect(0, 0, w, h), (g.fillStyle = "#fff"), (g.font = `700 ${h * 0.98}px Georgia, 'Times New Roman', serif`), (g.textAlign = "center"), (g.textBaseline = "middle"); const k = Math.min(1, (w * 0.97) / g.measureText(text).width); g.translate(w / 2, h * 0.54), g.scale(k, 1), g.fillText(text, 0, 0); });

/** A Sendling's shape for a statue: plain stone (its own colors left out), 1 m tall. */
export function statueOf(b) {
  const P = b.body, n = P.pos.length / 3, g = new THREE.BufferGeometry(), uv = new Float32Array(n * 2), F = new Float32Array(n * 3).fill(9), C = new Float32Array(n * 3).fill(1);
  for (let i = 0; i < n; i++) (uv[i * 2] = (P.pos[i * 3] + P.pos[i * 3 + 2]) * 1.3), (uv[i * 2 + 1] = P.pos[i * 3 + 1] * 1.3), (F[i * 3] = 0);
  for (const [k, a, s] of [["position", P.pos, 3], ["normal", P.nor, 3], ["uv", uv, 2], ["aFace", F, 3], ["color", C, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
  g.setIndex(P.index), g.scale(1 / 1.8, 1 / 1.8, 1 / 1.8);
  return g;
}
