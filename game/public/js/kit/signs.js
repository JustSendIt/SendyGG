// What's on a picture piece's and a board's face (build.js returns where: `face`, a panel facing +z). A picture: the
// maker's uploaded one (our own origin: format.js imageUrl), letterboxed in its frame. A board: its title, the start
// of its words and its first picture, drawn into a canvas in its look's colours; the whole of it opens as a sheet that
// reads at any width (ui.screen). Words are drawn as words: nothing in them is ever markup.
//
//   pictureFace(face, id) → Mesh        boardFace(face, { title, text, pics, face, ink, accent, look }) → Mesh
import * as THREE from "three";
import { imageUrl } from "./format.js";

const loader = new THREE.TextureLoader();

/** A picture in a frame: the panel, and the picture in it (fitted, its own shape kept) once it has loaded. */
export function pictureFace(face, id) {
  const group = new THREE.Group();
  group.position.set(face.x, face.y, face.z);
  group.rotation.y = face.ry ?? 0;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(face.w, face.h), new THREE.MeshStandardMaterial({ color: "#1b1e24", roughness: 0.9 }));
  group.add(back);
  if (!id) return group;
  loader.load(imageUrl(id), (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const a = tex.image.width / tex.image.height, f = face.w / face.h;
    const w = a > f ? face.w : face.h * a, h = a > f ? face.w / a : face.h;
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, h * 0.98), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    pic.position.z = 0.005;
    pic.name = "kit-picture";
    group.add(pic);
  });
  return group;
}

/** Words in lines no wider than `w`, at most `max` lines (the last one cut with "…"). */
function wrap(cx, words, w, max) {
  const lines = [];
  for (const para of String(words ?? "").split(/\n+/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (cx.measureText(next).width > w && line) (lines.push(line), (line = word));
      else line = next;
    }
    if (line) lines.push(line);
    if (lines.length >= max) break;
  }
  if (lines.length > max) lines.length = max;
  if (lines.length === max && lines.at(-1)) {
    let l = lines[max - 1];
    while (l && cx.measureText(`${l}…`).width > w) l = l.slice(0, -1);
    lines[max - 1] = `${l}…`;
  }
  return lines;
}

const DISPLAY = "'Luckiest Guy', 'Trebuchet MS', system-ui, sans-serif";
const BODY = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** A board's face: its words and first picture drawn in its colours (redrawn when the picture and the fonts arrive). */
export function boardFace(face, { title = "", text = "", pics = [], face: bg = "#ffffff", ink = "#111111", accent = "#c6f000", look = 1 } = {}) {
  const W = 1024, H = Math.round((W * face.h) / face.w);
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const cx = cv.getContext("2d");
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let pic = null;
  const glows = look === 2 || look === 8; // (a neon sign's and a marquee's face light themselves)
  const draw = () => {
    cx.fillStyle = bg;
    cx.fillRect(0, 0, W, H);
    // a touch of its look: cork's flecks, chalk's haze, glass's sheen
    if (look === 1) for (let i = 0; i < 260; i++) ((cx.fillStyle = `rgba(80, 50, 20, ${0.06 + (i % 5) * 0.02})`), cx.fillRect((i * 397) % W, (i * 211) % H, 5, 4));
    if (look === 6) ((cx.fillStyle = "rgba(255,255,255,0.05)"), cx.fillRect(0, H * 0.55, W, H * 0.45));
    if (look === 5) {
      const g = cx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "rgba(255,255,255,0.35)");
      g.addColorStop(0.5, "rgba(255,255,255,0)");
      cx.fillStyle = g;
      cx.fillRect(0, 0, W, H);
    }
    const pad = W * 0.06, picW = pic ? W * 0.34 : 0, textW = W - pad * 2 - (pic ? picW + pad : 0);
    cx.fillStyle = ink;
    cx.textBaseline = "top";
    let size = Math.round(H * 0.15);
    cx.font = `${size}px ${DISPLAY}`;
    let tl = wrap(cx, title, textW, 2);
    if (tl.length > 1) ((size = Math.round(H * 0.11)), (cx.font = `${size}px ${DISPLAY}`), (tl = wrap(cx, title, textW, 2)));
    let y = pad;
    for (const l of tl) (cx.fillText(l, pad, y), (y += size * 1.08));
    cx.fillStyle = accent;
    cx.fillRect(pad, y + size * 0.15, Math.min(textW, W * 0.3), Math.max(4, H * 0.012));
    y += size * 0.45;
    cx.fillStyle = ink;
    const bs = Math.round(H * 0.068);
    cx.font = `600 ${bs}px ${BODY}`;
    const room = Math.max(1, Math.floor((H - y - pad - bs * 1.4) / (bs * 1.3)));
    for (const l of wrap(cx, text, textW, room)) (cx.fillText(l, pad, y), (y += bs * 1.3));
    cx.globalAlpha = 0.75;
    cx.font = `700 ${Math.round(bs * 0.8)}px ${BODY}`;
    cx.fillText("Press E (or tap) to read it all", pad, H - pad - bs * 0.8);
    cx.globalAlpha = 1;
    if (pic) {
      const a = pic.width / pic.height, bw = picW, bh = H - pad * 2;
      const w = a > bw / bh ? bw : bh * a, h = a > bw / bh ? bw / a : bh;
      cx.drawImage(pic, W - pad - bw + (bw - w) / 2, pad + (bh - h) / 2, w, h);
    }
    tex.needsUpdate = true;
  };
  draw();
  if (pics[0]) {
    const img = new Image();
    img.onload = () => ((pic = img), draw());
    img.src = imageUrl(pics[0]);
  }
  document.fonts?.ready?.then(() => draw());
  const mat = glows ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(face.w, face.h), mat);
  mesh.position.set(face.x, face.y, face.z);
  mesh.rotation.y = face.ry ?? 0;
  mesh.name = "kit-board-face";
  return mesh;
}
