// Landmark stand-ins: until a place's GLB arrives (assets.js), each landmark is
// built here in Sendy's toy style. A Send tile with a neon rim in the family
// colour, a rounded body in its district's materials, a glowing door on the
// side it faces, warm windows, the category's signature prop on the roof (the
// silhouette says what the place does: a swap ring, a vault wheel, a rocket,
// an eye...), and the category token, a coin with its glyph, floating over the
// door. Static parts merge into one toy mesh and one neon mesh per landmark;
// the few moving parts are their own small meshes, animated only when near.
//
// Local frame: origin at the footprint centre on the ground, the door on +Z.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAT_OF, CATEGORIES, FAMILIES, emblemSVG } from "../engine/art/style.js";
import { hash01 } from "./layout.js";
import { PAL, glowColor, isPink, neon, paint, toy } from "./mats.js";
import { islandOf } from "./worlds.js";

/** The district's materials: walls, roof, trim, accent and window light. */
const DISTRICT = {
  forge: { wall: ["#3d3a68", "#46407a", "#2f2c58"], roof: PAL.diamond, trim: PAL.acid, accent: "#7a88b4", win: "#9fe0ff", form: "hex" },
  kingdom: { wall: ["#efdcb6", "#e6cfa0", "#f4e6c8"], roof: "#7b4fd0", trim: PAL.gold, accent: "#c8524a", win: "#ffd27a", form: "castle" },
  valley: { wall: ["#fff1d6", "#ffe8c2", "#d9f2ea"], roof: "#2fb3a3", trim: PAL.acid, accent: "#d65a4a", win: "#ffe08a", form: "gable" },
  frontier: { wall: ["#f2b28e", "#e89d7c", "#c98a64"], roof: "#9aa6c8", trim: PAL.pink, accent: PAL.cyan, win: "#ff9ad8", form: "front" },
  town: { wall: ["#2e2654", "#352c62", "#261f48"], roof: "#1d1736", trim: PAL.acid, accent: PAL.magenta, win: "#c6f000", form: "tower" },
  sendlings: { wall: ["#f2efe2", "#e6e0cc", "#fff6e4"], roof: "#7e9a00", trim: PAL.gold, accent: PAL.orange, win: "#c6f000", form: "gable" },
};
const famColor = (cat) => FAMILIES[CATEGORIES[cat]?.family]?.color ?? PAL.acid;

// --- geometry kit --------------------------------------------------------------------------
const clean = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
  if (!n.attributes.normal) n.computeVertexNormals();
  return n;
};
/** A box with every edge rounded (radius r), standing on y = 0. */
export function rbox(w, h, d, r = 0.4) {
  r = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  const sw = w - 2 * r, sd = d - 2 * r, c = Math.min(sw, sd) * 0.18;
  const s = new THREE.Shape();
  s.moveTo(-sw / 2 + c, -sd / 2);
  s.lineTo(sw / 2 - c, -sd / 2);
  s.quadraticCurveTo(sw / 2, -sd / 2, sw / 2, -sd / 2 + c);
  s.lineTo(sw / 2, sd / 2 - c);
  s.quadraticCurveTo(sw / 2, sd / 2, sw / 2 - c, sd / 2);
  s.lineTo(-sw / 2 + c, sd / 2);
  s.quadraticCurveTo(-sw / 2, sd / 2, -sw / 2, sd / 2 - c);
  s.lineTo(-sw / 2, -sd / 2 + c);
  s.quadraticCurveTo(-sw / 2, -sd / 2, -sw / 2 + c, -sd / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, h - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 3 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, r, 0);
  return clean(g);
}
const cyl = (rt, rb, h, seg = 16) => clean(new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0));
const sph = (r, ws = 14, hs = 10) => clean(new THREE.SphereGeometry(r, ws, hs));
const cone = (r, h, seg = 16) => clean(new THREE.ConeGeometry(r, h, seg).translate(0, h / 2, 0));
const tor = (R, t, rs = 8, ts = 28, arc = Math.PI * 2) => clean(new THREE.TorusGeometry(R, t, rs, ts, arc));
const box = (w, h, d) => clean(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0));
/** A triangular prism roof (gable) w wide, d deep, h tall, its ridge along z. */
function gable(w, h, d) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 1 });
  g.translate(0, 0, -d / 2);
  return clean(g);
}

class Parts {
  constructor() {
    this.solid = [];
    this.glow = [];
  }
  add(geo, color, at = [0, 0, 0], { ry = 0, rx = 0, rz = 0, s = null } = {}) {
    if (s) geo.scale(...s);
    if (rx) geo.rotateX(rx);
    if (rz) geo.rotateZ(rz);
    if (ry) geo.rotateY(ry);
    geo.translate(...at);
    this.solid.push(paint(geo, color));
    return geo;
  }
  lit(geo, color, at = [0, 0, 0], o = {}) {
    color = glowColor(color);
    if (o.s) geo.scale(...o.s);
    if (o.rx) geo.rotateX(o.rx);
    if (o.rz) geo.rotateZ(o.rz);
    if (o.ry) geo.rotateY(o.ry);
    geo.translate(...at);
    this.glow.push(paint(geo, color));
    return geo;
  }
}

// --- the category token (a coin with the glyph on both faces) --------------------------------
const tokenMats = new Map();
export async function tokenMaterials() {
  await Promise.all(
    // (a pink family's token has a white twin, `cat:white`, for the worlds, whose lights are white: mats.js glowColor)
    Object.keys(CATEGORIES).flatMap((cat) => (isPink(famColor(cat)) ? [cat, `${cat}:white`] : [cat])).map(async (key) => {
      if (tokenMats.has(key)) return;
      const [cat, white] = key.split(":");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d");
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(emblemSVG(cat, 128, white ? PAL.white : undefined));
      try {
        await img.decode();
        ctx.drawImage(img, 0, 0, 128, 128);
      } catch {
        ctx.fillStyle = white ? PAL.white : famColor(cat);
        ctx.beginPath();
        ctx.arc(64, 64, 60, 0, Math.PI * 2);
        ctx.fill();
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      // a double-sided disc, a touch brighter than white so its rim of light blooms
      const face = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.35, 1.35, 1.35), side: THREE.DoubleSide, transparent: true, alphaTest: 0.3 });
      face.name = `Neon_token-${key}`;
      tokenMats.set(key, face);
    }),
  );
}
const coinGeo = new THREE.CircleGeometry(0.9, 36);
function tokenMesh(cat) {
  const white = glowColor(famColor(cat)) !== famColor(cat);
  const m = new THREE.Mesh(coinGeo, (white && tokenMats.get(`${cat}:white`)) || tokenMats.get(cat) || toy(glowColor(famColor(cat))));
  m.name = "token";
  return m;
}

// --- the signature props, by category (on the roof at height y, the body w × d) ---------------
function signature(cat, P, anim, { w, d, y, fam, dist, rnd }) {
  const ink = PAL.ink;
  const hold = new THREE.Group();
  switch (cat) {
    case "swap": {
      // a ring with two arrows chasing round it, turning
      const ring = new THREE.Group();
      const arcMat = toy(undefined, { vertexColors: true, rim: "#ffffff" });
      const arc = (rot) => {
        const m = new THREE.Mesh(paint(tor(2.4, 0.38, 10, 36, Math.PI * 0.8), fam), arcMat);
        m.rotation.z = rot;
        const tip = new THREE.Mesh(paint(cone(0.85, 1.4, 12), PAL.white), arcMat);
        // the arrowhead at the arc's end, pointing along it
        const a = rot + Math.PI * 0.8;
        tip.position.set(2.4 * Math.cos(a), 2.4 * Math.sin(a), 0);
        tip.rotation.z = a;
        ring.add(m, tip);
      };
      arc(0);
      arc(Math.PI);
      ring.position.set(0, y + 3.4, 0);
      hold.add(ring);
      anim.push((t) => (ring.rotation.z = t * 0.8));
      P.add(cyl(0.3, 0.4, 1.2, 8), ink, [0, y, 0]);
      break;
    }
    case "market": {
      // a striped awning over the door and a swinging price tag on the roof
      for (let i = 0; i < 6; i++) P.add(clean(new THREE.CylinderGeometry(0.9, 0.9, w * 0.8 / 6, 10, 1, false, 0, Math.PI)), i % 2 ? PAL.white : fam, [-w * 0.4 + (i + 0.5) * (w * 0.8 / 6), 4.6, d / 2 + 0.4], { rz: Math.PI / 2 });
      const tag = new THREE.Group();
      const card = new THREE.Mesh(paint(rbox(2.6, 3.4, 0.35, 0.3), PAL.gold), toy(undefined, { vertexColors: true, rim: "#ffffff" }));
      card.position.y = -3.6;
      const hole = new THREE.Mesh(paint(tor(0.35, 0.1, 6, 14), ink), toy(ink));
      hole.position.y = -0.6;
      tag.add(card, hole);
      tag.position.set(0, y + 4.4, 0);
      hold.add(tag);
      P.add(box(0.25, 4.4, 0.25), ink, [0, y, 0]);
      anim.push((t) => (tag.rotation.z = Math.sin(t * 1.4) * 0.18));
      break;
    }
    case "launch": {
      const r = new THREE.Group();
      const parts = new Parts();
      parts.add(cyl(0.9, 1.0, 4.2, 16), PAL.white, [0, 0.8, 0]);
      parts.add(cone(0.92, 2.2, 16), fam, [0, 5.0, 0]);
      parts.add(cyl(0.6, 0.85, 0.8, 12), ink, [0, 0, 0]);
      for (let i = 0; i < 3; i++) parts.add(box(0.15, 1.6, 1.2), fam, [Math.sin((i * Math.PI * 2) / 3) * 1, 0.4, Math.cos((i * Math.PI * 2) / 3) * 1], { ry: (i * Math.PI * 2) / 3 });
      parts.add(sph(0.42, 10, 8), PAL.diamond, [0, 3.6, 0.85]);
      const m = new THREE.Mesh(mergeGeometries(parts.solid, false), toy(undefined, { vertexColors: true, rim: fam }));
      m.castShadow = true;
      const flame = new THREE.Mesh(cone(0.55, 1.6, 10).rotateX(Math.PI).translate(0, 0.2, 0), neon(PAL.gold, 3));
      r.add(m, flame);
      r.position.set(0, y + 0.6, 0);
      hold.add(r);
      P.add(cyl(2.2, 2.4, 0.6, 20), "#3a3360", [0, y, 0]);
      anim.push((t) => {
        r.position.y = y + 0.6 + Math.sin(t * 2) * 0.12;
        flame.scale.y = 0.8 + 0.3 * Math.sin(t * 23) + 0.15 * Math.sin(t * 7);
      });
      break;
    }
    case "earn": {
      // a giant $SEND coin turning on a sprout
      const coin = new THREE.Group();
      const c = new THREE.Mesh(paint(clean(new THREE.CylinderGeometry(2.1, 2.1, 0.5, 36).rotateX(Math.PI / 2)), PAL.acid), toy(undefined, { vertexColors: true, rim: "#ffffff", rough: 0.25 }));
      const rim = new THREE.Mesh(paint(tor(1.65, 0.12, 6, 36), "#7e9a00"), toy(undefined, { vertexColors: true }));
      rim.position.z = 0.27;
      const rim2 = rim.clone();
      rim2.position.z = -0.27;
      coin.add(c, rim, rim2);
      coin.position.set(0, y + 4.2, 0);
      hold.add(coin);
      P.add(cyl(0.18, 0.25, 2.2, 8), "#4f9a3a", [0, y, 0]);
      P.add(sph(0.8, 10, 8), "#6cc04a", [-0.8, y + 1.7, 0], { s: [1.4, 0.6, 0.8] });
      P.add(sph(0.8, 10, 8), "#6cc04a", [0.8, y + 1.9, 0], { s: [1.4, 0.6, 0.8] });
      anim.push((t) => (coin.rotation.y = t * 1.1));
      break;
    }
    case "lend": {
      // a pediment over four columns: a bank
      for (let i = 0; i < 4; i++) P.add(cyl(0.45, 0.5, 5.2, 12), PAL.cream, [-w * 0.36 + (i * w * 0.72) / 3, 0.6, d / 2 + 1.2]);
      P.add(rbox(w * 0.95, 0.7, 2.6, 0.2), PAL.cream, [0, 5.8, d / 2 + 0.6]);
      P.add(gable(w * 0.95, 2.2, 2.4), fam, [0, 6.5, d / 2 + 0.6]);
      P.add(rbox(w * 0.95, 0.6, 2.8, 0.2), PAL.cream, [0, 0, d / 2 + 0.8]);
      break;
    }
    case "lock": {
      const lock = new THREE.Group();
      const body = new THREE.Mesh(paint(rbox(3.4, 2.8, 1.6, 0.5), PAL.gold), toy(undefined, { vertexColors: true, rim: "#ffffff", rough: 0.25, metal: 0.2 }));
      const sh = new THREE.Mesh(paint(tor(1.15, 0.3, 8, 24, Math.PI), "#c9d3e6"), toy(undefined, { vertexColors: true, metal: 0.4 }));
      sh.position.y = 2.7;
      const key = new THREE.Mesh(paint(cyl(0.35, 0.35, 0.3, 12).rotateX(Math.PI / 2), ink), toy(ink));
      key.position.set(0, 1.4, 0.82);
      lock.add(body, sh, key);
      lock.position.set(0, y, 0);
      hold.add(lock);
      anim.push((t) => (sh.position.y = 2.7 + Math.max(0, Math.sin(t * 0.9)) * 0.25));
      break;
    }
    case "vault": {
      // a round vault door on the facade, its spoked wheel turning
      P.add(cyl(2.3, 2.3, 0.5, 32).rotateX(Math.PI / 2), "#9aa6c8", [0, 6.4, d / 2 + 0.1]);
      const wheel = new THREE.Group();
      const hub = new THREE.Mesh(paint(cyl(0.45, 0.45, 0.4, 14).rotateX(Math.PI / 2), PAL.gold), toy(undefined, { vertexColors: true, metal: 0.3 }));
      wheel.add(hub);
      for (let i = 0; i < 4; i++) {
        const sp = new THREE.Mesh(paint(box(0.22, 3.2, 0.22).translate(0, -1.6, 0), PAL.gold), toy(undefined, { vertexColors: true, metal: 0.3 }));
        sp.rotation.z = (i * Math.PI) / 4;
        wheel.add(sp);
      }
      wheel.position.set(0, 6.4, d / 2 + 0.55);
      hold.add(wheel);
      anim.push((t) => (wheel.rotation.z = t * 0.5));
      P.add(cyl(1.2, 1.4, 1.6, 10), PAL.gold, [0, y, 0]);
      P.add(cyl(1.25, 1.25, 0.4, 20), PAL.acid, [0, y + 1.6, 0]);
      break;
    }
    case "time": {
      // a clock tower with a face on the front and turning hands
      P.add(rbox(3.4, 5.2, 3.4, 0.4), dist.wall[1], [0, y, 0]);
      P.add(cone(2.6, 2.8, 4), dist.roof, [0, y + 5.2, 0], { ry: Math.PI / 4 });
      P.add(cyl(1.35, 1.35, 0.2, 28).rotateX(Math.PI / 2), PAL.cream, [0, y + 3.2, 1.75]);
      const hands = new THREE.Group();
      const hh = new THREE.Mesh(paint(box(0.16, 0.8, 0.08), ink), toy(ink));
      const mh = new THREE.Mesh(paint(box(0.12, 1.15, 0.08), ink), toy(ink));
      hands.add(hh, mh);
      hands.position.set(0, y + 3.2, 2.0);
      hold.add(hands);
      anim.push((t) => {
        mh.rotation.z = -t * 0.6;
        hh.rotation.z = -t * 0.05;
      });
      break;
    }
    case "vote": {
      // a dome with a ballot box and a ticked card dropping into it
      P.add(sph(w * 0.28, 20, 10), dist.roof, [0, y, 0], { s: [1, 0.7, 1] });
      P.add(rbox(2.6, 2.0, 2.2, 0.3), PAL.white, [0, y + w * 0.18, 0]);
      P.add(box(1.4, 0.06, 0.25), ink, [0, y + w * 0.18 + 2.0, 0]);
      const card = new THREE.Group();
      const c = new THREE.Mesh(paint(rbox(1.3, 1.7, 0.12, 0.05), PAL.cream), toy(undefined, { vertexColors: true }));
      const t1 = new THREE.Mesh(paint(box(0.18, 0.5, 0.06), "#2f9a2f"), toy(undefined, { vertexColors: true }));
      t1.position.set(-0.22, 0.6, 0.08);
      t1.rotation.z = 0.7;
      const t2 = new THREE.Mesh(paint(box(0.18, 0.9, 0.06), "#2f9a2f"), toy(undefined, { vertexColors: true }));
      t2.position.set(0.15, 0.5, 0.08);
      t2.rotation.z = -0.6;
      card.add(c, t1, t2);
      card.position.set(0, y + w * 0.18 + 2.1, 0);
      hold.add(card);
      anim.push((t) => (card.position.y = y + w * 0.18 + 2.1 + (1 - ((t * 0.4) % 1)) * 1.2));
      break;
    }
    case "social": {
      // a megaphone on a post and a speech bubble
      const mega = new THREE.Group();
      const horn = new THREE.Mesh(paint(clean(new THREE.CylinderGeometry(1.4, 0.45, 2.6, 18, 1, true).rotateX(Math.PI / 2)), fam), toy(undefined, { vertexColors: true, rim: "#ffffff", side: THREE.DoubleSide }));
      const back = new THREE.Mesh(paint(cyl(0.5, 0.5, 1.0, 12).rotateX(Math.PI / 2).translate(0, 0, -1.6), PAL.white), toy(undefined, { vertexColors: true }));
      mega.add(horn, back);
      mega.position.set(0, y + 3.2, 0.6);
      mega.rotation.x = -0.25;
      hold.add(mega);
      P.add(cyl(0.18, 0.22, 3.2, 8), ink, [0, y, 0]);
      const bub = new THREE.Group();
      bub.add(new THREE.Mesh(paint(sph(1.1, 14, 10), PAL.white).scale(1.3, 0.9, 0.5), toy(undefined, { vertexColors: true, rim: fam })));
      bub.add(new THREE.Mesh(paint(cone(0.35, 0.8, 8).rotateZ(2.6).translate(-0.6, -0.9, 0), PAL.white), toy(undefined, { vertexColors: true })));
      bub.position.set(w * 0.25, y + 5.4, 0);
      hold.add(bub);
      anim.push((t) => {
        mega.rotation.y = Math.sin(t * 0.7) * 0.5;
        bub.position.y = y + 5.4 + Math.sin(t * 1.6) * 0.25;
      });
      break;
    }
    case "oracle": {
      // a big eye that watches whoever comes near
      P.add(cyl(1.6, 2.1, 1.4, 16), dist.wall[2], [0, y, 0]);
      const eye = new THREE.Group();
      eye.add(new THREE.Mesh(paint(sph(2.0, 24, 16), PAL.white), toy(undefined, { vertexColors: true, rough: 0.15, rim: fam })));
      const iris = new THREE.Mesh(paint(sph(0.95, 16, 12).scale(1, 1, 0.45).translate(0, 0, 1.78), fam), toy(undefined, { vertexColors: true, rough: 0.2 }));
      const pupil = new THREE.Mesh(paint(sph(0.5, 12, 10).scale(1, 1, 0.45).translate(0, 0, 2.08), ink), toy(undefined, { vertexColors: true, rough: 0.1 }));
      const shine = new THREE.Mesh(sph(0.2, 8, 6).translate(0.35, 0.35, 2.25), neon("#ffffff", 2));
      eye.add(iris, pupil, shine);
      eye.position.set(0, y + 3.2, 0);
      hold.add(eye);
      eye.userData.watch = true;
      anim.push((t, look) => {
        if (look) {
          const tgt = Math.atan2(look.x, look.z);
          eye.rotation.y += (Math.max(-0.9, Math.min(0.9, tgt)) - eye.rotation.y) * 0.08;
          eye.rotation.x += (Math.max(-0.3, Math.min(0.5, look.pitch)) - eye.rotation.x) * 0.08;
        } else eye.rotation.y = Math.sin(t * 0.5) * 0.6;
      });
      break;
    }
    case "battle": {
      for (const s of [-1, 1]) {
        P.add(box(0.36, 5.4, 0.18), "#d8e2f2", [s * 0.4, y + 0.6, 0], { rz: s * 0.62 });
        P.add(box(1.6, 0.3, 0.4), PAL.gold, [s * -0.9, y + 1.25, 0], { rz: s * 0.62 });
        P.add(cyl(0.18, 0.18, 1.0, 8), "#6b3a2a", [s * -1.55, y + 0.35, 0], { rz: s * 0.62 });
      }
      P.add(cyl(1.6, 1.8, 0.8, 16), dist.wall[2], [0, y, 0]);
      P.add(sph(1.1, 14, 10), "#ff5d5d", [0, y + 4.2, 0], { s: [1, 1, 0.5] });
      break;
    }
    case "craft": {
      P.add(rbox(3.2, 1.0, 1.6, 0.25), "#2b2840", [0, y + 1.4, 0]);
      P.add(cone(0.8, 1.2, 4), "#2b2840", [-2.0, y + 1.55, 0], { rz: Math.PI / 2, s: [1, 1, 0.8] });
      P.add(rbox(1.6, 1.4, 1.2, 0.2), "#2b2840", [0, y, 0]);
      P.add(cyl(0.7, 0.85, 5.5, 12), "#8a5a46", [w * 0.3, y, -d * 0.2]);
      const puffs = [];
      for (let i = 0; i < 4; i++) {
        const p = new THREE.Mesh(sph(0.6, 10, 8), neon(PAL.acid, 1.4, { transparent: true, opacity: 0.7 }));
        hold.add(p);
        puffs.push(p);
      }
      anim.push((t) => {
        puffs.forEach((p, i) => {
          const k = (t * 0.35 + i / 4) % 1;
          p.position.set(w * 0.3 + Math.sin(k * 5 + i) * 0.4, y + 5.8 + k * 4, -d * 0.2);
          p.scale.setScalar(0.5 + k * 1.2);
          p.material.opacity = 0.75 * (1 - k);
        });
      });
      break;
    }
    case "mint": {
      // a four-point star floating and turning over a summoning ring
      const star = new THREE.Group();
      const a = new THREE.Mesh(paint(clean(new THREE.OctahedronGeometry(1.9, 0)).scale(0.45, 1.3, 0.45), PAL.gold), toy(undefined, { vertexColors: true, rim: "#ffffff", rough: 0.2, flat: true }));
      const b = a.clone();
      b.rotation.z = Math.PI / 2;
      star.add(a, b);
      star.position.set(0, y + 4.2, 0);
      hold.add(star);
      P.lit(clean(new THREE.RingGeometry(1.8, 2.1, 32).rotateX(-Math.PI / 2)), fam, [0, y + 0.05, 0]);
      anim.push((t) => {
        star.rotation.y = t * 0.9;
        star.position.y = y + 4.2 + Math.sin(t * 1.3) * 0.3;
      });
      break;
    }
    case "id": {
      // a giant Send ID card on its clip
      const card = new THREE.Group();
      card.add(new THREE.Mesh(paint(rbox(5.2, 3.4, 0.35, 0.3), PAL.white), toy(undefined, { vertexColors: true, rim: fam })));
      const photo = new THREE.Mesh(paint(rbox(1.5, 1.8, 0.1, 0.04).translate(-1.5, 0.8, 0.16), PAL.acid), toy(undefined, { vertexColors: true }));
      card.add(photo);
      for (let i = 0; i < 3; i++) card.add(new THREE.Mesh(paint(box(2.2 - i * 0.4, 0.25, 0.08).translate(0.9 - i * 0.2, 2.2 - i * 0.6, 0.18), "#3a3360"), toy(undefined, { vertexColors: true })));
      card.add(new THREE.Mesh(paint(tor(0.45, 0.12, 6, 16, Math.PI).translate(0, 3.5, 0), "#c9d3e6"), toy(undefined, { vertexColors: true, metal: 0.4 })));
      card.position.set(0, y + 0.3, 0);
      hold.add(card);
      anim.push((t) => (card.rotation.y = Math.sin(t * 0.6) * 0.25));
      break;
    }
    case "games": {
      // a game controller on a stand
      const pad = new THREE.Group();
      pad.add(new THREE.Mesh(paint(rbox(4.2, 1.6, 1.2, 0.55), "#3a3360"), toy(undefined, { vertexColors: true, rim: fam })));
      for (const s of [-1, 1]) pad.add(new THREE.Mesh(paint(sph(0.9, 12, 10).translate(s * 1.8, 0.45, 0), "#3a3360"), toy(undefined, { vertexColors: true })));
      pad.add(new THREE.Mesh(paint(box(0.9, 0.3, 0.2).translate(-1.3, 0.8, 0.6), PAL.white), toy(undefined, { vertexColors: true })));
      pad.add(new THREE.Mesh(paint(box(0.3, 0.9, 0.2).translate(-1.3, 0.5, 0.6), PAL.white), toy(undefined, { vertexColors: true })));
      for (const [bx, by, c] of [[1.1, 1.0, PAL.acid], [1.6, 0.6, PAL.magenta], [0.7, 0.6, PAL.cyan]]) pad.add(new THREE.Mesh(sph(0.22, 8, 6).translate(bx, by, 0.6), neon(c, 2.4)));
      pad.position.set(0, y + 1.6, 0);
      hold.add(pad);
      P.add(cyl(0.25, 0.35, 1.6, 8), PAL.ink, [0, y, 0]);
      anim.push((t) => {
        pad.rotation.z = Math.sin(t * 1.7) * 0.12;
        pad.position.y = y + 1.6 + Math.abs(Math.sin(t * 1.7)) * 0.2;
      });
      break;
    }
    default:
      P.add(sph(1.4, 14, 10), fam, [0, y + 1.4, 0]);
  }
  return hold;
}

const SENDLING_HOLD = new Set(["sendling", "wardrobe", "pocket", "loom", "daycare"]);

function holdMesh(geo, color) {
  return new THREE.Mesh(paint(geo, color), toy(undefined, { vertexColors: true, rim: "#ffffff" }));
}

/** The prop that says which Sendling Isle building this is: the Hatchery's egg, the Fitting Room's rack of sixteen
 *  slots, the Pocket's chest, the Day Care's cot with its napping egg and the clock of its paid time, or the Loom's
 *  frame. */
function sendlingHold(id, P, anim, { w, d, y, fam }) {
  const hold = new THREE.Group();
  if (id === "sendling") {
    const egg = holdMesh(sph(0.55, 12, 10).scale(0.85, 1.2, 0.85), PAL.acid);
    egg.position.set(0, 1.7, d / 2 + 0.9);
    hold.add(egg);
    const star = new THREE.Group();
    const a = holdMesh(clean(new THREE.OctahedronGeometry(1.6, 0)).scale(0.42, 1.2, 0.42), PAL.gold);
    const b = a.clone();
    b.rotation.z = Math.PI / 2;
    star.add(a, b);
    star.position.set(0, y + 3.6, 0);
    hold.add(star);
    P.lit(clean(new THREE.RingGeometry(1.6, 1.9, 28).rotateX(-Math.PI / 2)), fam, [0, y + 0.08, 0]);
    anim.push((t) => {
      egg.position.y = 1.7 + Math.sin(t * 1.6) * 0.18;
      star.rotation.y = t * 0.9;
      star.position.y = y + 3.6 + Math.sin(t * 1.3) * 0.25;
    });
  } else if (id === "wardrobe") {
    const rack = new THREE.Group();
    for (let i = 0; i < 16; i++) {
      const col = i % 4, row = (i / 4) | 0;
      const s = new THREE.Mesh(sph(0.22, 8, 6), neon(i < 10 ? PAL.acid : PAL.gold, 1.8)); // ten named, six spare
      s.position.set(-1.35 + col * 0.9, 0.4 + row * 0.7, 0);
      rack.add(s);
    }
    rack.position.set(0, 3.2, d / 2 + 0.35);
    hold.add(rack);
    const hat = holdMesh(cone(0.45, 0.7, 8), PAL.gold);
    hat.position.set(-w * 0.22, 2.4, d / 2 + 1.1);
    hold.add(hat);
    anim.push((t) => {
      rack.scale.setScalar(0.92 + Math.sin(t * 2.2) * 0.08);
      hat.position.y = 2.4 + Math.abs(Math.sin(t * 1.5)) * 0.55;
    });
  } else if (id === "pocket") {
    const chest = new THREE.Group();
    chest.add(holdMesh(rbox(3.4, 2.2, 2.2, 0.25), "#2b3125"));
    chest.add(holdMesh(box(3.6, 0.28, 2.4).translate(0, 1.5, 0), PAL.gold));
    const coin = holdMesh(cyl(0.7, 0.7, 0.16, 16), PAL.acid);
    const gem = holdMesh(sph(0.28, 8, 6), PAL.diamond);
    gem.position.x = 0.7;
    chest.add(coin, gem);
    chest.position.set(w * 0.05, 0, d / 2 + 1.3);
    hold.add(chest);
    anim.push((t) => {
      coin.position.y = 3.3 - ((t * 0.35) % 1) * 1.1;
      coin.rotation.y = t * 1.4;
      gem.position.y = 3.5 - ((t * 0.35 + 0.45) % 1) * 1.1;
    });
  } else if (id === "daycare") {
    // a cot out front, a Sendling-egg napping in it under a floating heart (looked after every 12 hours), and on the roof the
    // clock of its paid time, its hand going round
    const cot = new THREE.Group();
    cot.add(holdMesh(rbox(3.2, 0.5, 1.9, 0.2).translate(0, 0.6, 0), "#fff3dc"));
    for (const sx of [-1, 1]) cot.add(holdMesh(box(0.22, 1.6, 2.0).translate(sx * 1.6, 0, 0), PAL.gold));
    const napper = holdMesh(sph(0.6, 12, 10).scale(1.25, 0.8, 0.9), "#ff8fc8");
    napper.position.set(0, 1.45, 0);
    cot.add(napper);
    cot.position.set(w * 0.08, 0, d / 2 + 1.4);
    hold.add(cot);
    const love = holdMesh(sph(0.34, 10, 8).scale(1.2, 1, 0.6), PAL.pink);
    love.position.set(w * 0.08, 3.1, d / 2 + 1.4);
    hold.add(love);
    const clock = new THREE.Group();
    clock.add(holdMesh(cyl(1.15, 1.15, 0.24, 24).rotateX(Math.PI / 2), "#fff3dc"));
    const ring = new THREE.Mesh(tor(1.15, 0.12, 6, 28), neon(PAL.acid, 1.6));
    const hand = holdMesh(box(0.14, 0.9, 0.1).translate(0, 0, 0.16), "#2b3125");
    clock.add(ring, hand);
    clock.position.set(0, y + 2.2, 0);
    hold.add(clock);
    anim.push((t) => {
      napper.scale.y = 1 + Math.sin(t * 1.2) * 0.06; // breathing, asleep
      love.position.y = 3.1 + Math.sin(t * 1.6) * 0.3;
      love.rotation.y = t * 1.1;
      hand.rotation.z = -t * 0.6;
      clock.rotation.y = Math.sin(t * 0.4) * 0.5;
    });
  } else {
    const frame = new THREE.Group();
    frame.add(holdMesh(box(0.28, 3.2, 0.28), "#2b3125"));
    const post = holdMesh(box(0.28, 3.2, 0.28), "#2b3125");
    post.position.x = 2.4;
    frame.add(post);
    frame.add(holdMesh(box(2.8, 0.22, 0.28).translate(1.2, 3.1, 0), PAL.acid));
    const shuttle = holdMesh(box(0.7, 0.28, 0.28), PAL.acid);
    shuttle.position.set(1.2, 1.8, 0.2);
    const hat = holdMesh(cone(0.4, 0.65, 8), PAL.gold);
    hat.position.set(1.2, 2.5, 0);
    frame.add(shuttle, hat);
    frame.position.set(-1.2, 0.2, d / 2 + 1.2);
    hold.add(frame);
    anim.push((t) => {
      shuttle.position.x = 1.2 + Math.sin(t * 1.4) * 0.8;
      hat.position.y = 2.5 + Math.max(0, Math.sin(t * 1.1)) * 0.45;
    });
  }
  return hold;
}

/**
 * Builds the stand-in for place p (a layout place). Returns
 * { group, anim: [(t, look) => void], height, token, doorLocal: [x, y, z], footprint: [w, d] }.
 */
/** How far a stand-in sits sunk, and so its tile's top over the ground (m): flush, as a building's floor. */
const SINK = 0.5;
export const STANDIN_FLOOR = 0.55 - SINK;

export function buildStandin(p) {
  const cat = CAT_OF[p.id] ?? "social";
  const fam = glowColor(famColor(cat)); // (the worlds' lights are white, not pink: mats.js)
  const dist = DISTRICT[p.region] ?? DISTRICT[islandOf(p.region)] ?? DISTRICT.town; // (a Sendy Universe district: its island's look)
  const rnd = (k) => hash01(p.id, k);
  const half = p.fit * 0.86;
  const w = Math.round((half * 2 - 1.5 + rnd(1) * 1.5) * 2) / 2;
  const d = Math.round((half * 2 - 2.5 + rnd(2) * 2) * 2) / 2;
  const H = (dist.form === "tower" ? 9 : 6.5) + rnd(3) * 3.5;
  const wall = dist.wall[Math.floor(rnd(4) * dist.wall.length)];
  const P = new Parts();
  const anim = [];
  const g = new THREE.Group();
  g.name = `standin-${p.id}`;

  // the Send tile: an ink slab with the family colour round its rim. It's drawn 0.55 m thick, and the whole stand-in sits
  // SINK lower (below), so its top is flush with the ground, as every building's floor is (the owner, 2026-12-08: "make
  // sure all building have their floor at ground level so no user is walking through a raised floor in a any building")
  P.add(rbox(w + 2.2, 0.55, d + 2.2, 0.22), PAL.ink, [0, 0, 0]);
  P.lit(box(w + 2.3, 0.12, 0.12), fam, [0, 0.52, (d + 2.2) / 2 + 0.02]);
  P.lit(box(w + 2.3, 0.12, 0.12), fam, [0, 0.52, -(d + 2.2) / 2 - 0.02]);
  P.lit(box(0.12, 0.12, d + 2.3), fam, [(w + 2.2) / 2 + 0.02, 0.52, 0]);
  P.lit(box(0.12, 0.12, d + 2.3), fam, [-(w + 2.2) / 2 - 0.02, 0.52, 0]);

  // the body, in the district's form
  let roofY = H;
  if (dist.form === "hex") {
    P.add(cyl(w * 0.55, w * 0.6, H, 6), wall, [0, 0.5, 0], { ry: Math.PI / 6, s: [1, 1, d / w] });
    P.add(cyl(w * 0.58, w * 0.58, 0.5, 6), PAL.acid, [0, H + 0.4, 0], { ry: Math.PI / 6, s: [1, 1, d / w] });
    roofY = H + 0.9;
    // crystal spires at the corners
    for (const [sx, sz] of [[-0.42, -0.36], [0.42, -0.36]]) P.add(clean(new THREE.OctahedronGeometry(1.1, 0)).scale(0.7, 2.2, 0.7), dist.roof, [sx * w, roofY + 1.5, sz * d]);
  } else if (dist.form === "castle") {
    P.add(rbox(w, H, d, 0.6), wall, [0, 0.5, 0]);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      P.add(cyl(1.25, 1.35, H + 2.2, 12), wall, [sx * (w / 2 - 0.4), 0.5, sz * (d / 2 - 0.4)]);
      P.add(cone(1.65, 2.8, 12), dist.roof, [sx * (w / 2 - 0.4), H + 2.7, sz * (d / 2 - 0.4)]);
      P.lit(sph(0.25, 8, 6), PAL.gold, [sx * (w / 2 - 0.4), H + 5.6, sz * (d / 2 - 0.4)]);
    }
    for (let i = -2; i <= 2; i++) P.add(box(0.9, 0.8, 0.9), wall, [(i * w) / 5.6, H + 0.5, d / 2 - 0.45]);
    roofY = H + 0.5;
  } else if (dist.form === "gable") {
    P.add(rbox(w, H, d, 0.5), wall, [0, 0.5, 0]);
    P.add(gable(w + 0.8, 3.2, d + 0.8), dist.roof, [0, H + 0.5, 0], { ry: Math.PI / 2 });
    P.add(box(w + 0.2, 0.4, d + 0.2), PAL.white, [0, H + 0.3, 0]);
    roofY = H + 1.3;
  } else if (dist.form === "front") {
    P.add(rbox(w, H, d, 0.35), wall, [0, 0.5, 0]);
    P.add(rbox(w + 0.6, H + 2.4, 0.6, 0.2), dist.wall[2], [0, 0.5, d / 2 - 0.1]);
    P.add(box(w * 0.92, 0.2, d * 0.9), dist.roof, [0, H + 0.5, -0.3]);
    P.lit(box(w * 0.7, 0.18, 0.08), dist.trim, [0, H + 2.2, d / 2 + 0.24]);
    P.lit(box(w * 0.7, 0.18, 0.08), dist.accent, [0, H + 1.6, d / 2 + 0.24]);
    roofY = H + 0.7;
  } else {
    // a neon tower: two setbacks, a lit edge on every corner
    const t1 = H * 0.62, t2 = H - t1;
    P.add(rbox(w, t1, d, 0.4), wall, [0, 0.5, 0]);
    P.add(rbox(w * 0.78, t2 + 2, d * 0.78, 0.4), dist.wall[1], [0, t1 + 0.5, 0]);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      P.lit(box(0.14, t1 - 0.6, 0.14), dist.trim, [sx * (w / 2 + 0.02), 0.8, sz * (d / 2 + 0.02)]);
      P.lit(box(0.14, t2 + 1.4, 0.14), dist.accent, [sx * (w * 0.39 + 0.02), t1 + 0.8, sz * (d * 0.39 + 0.02)]);
    }
    P.lit(box(w + 0.1, 0.14, 0.14), dist.accent, [0, t1 + 0.42, d / 2 + 0.02]);
    roofY = H + 2.5;
  }

  // windows, warm and glowing, on the front and the sides
  const rows = dist.form === "tower" ? 3 : 2;
  for (let r = 0; r < rows; r++) {
    const wy = 3.2 + r * 2.3;
    if (wy > H - 0.8) break;
    for (const sx of [-1, 1]) {
      P.lit(rbox(1.1, 1.2, 0.12, 0.08), dist.win, [sx * w * 0.3, wy, d / 2 + (dist.form === "front" ? 0.22 : 0.02)]);
      P.lit(rbox(0.12, 1.2, 1.1, 0.08), dist.win, [sx * (w / 2 + 0.02), wy, sx * d * 0.12]);
    }
  }

  // the door: an ink arch with the family colour glowing inside, and a step
  const doorZ = d / 2 + (dist.form === "front" ? 0.2 : 0);
  P.add(rbox(3.2, 4.1, 0.6, 0.35), PAL.ink, [0, 0.5, doorZ - 0.1]);
  P.lit(rbox(2.3, 3.2, 0.12, 0.3), fam, [0, 0.55, doorZ + 0.22]);
  P.add(rbox(3.8, 0.35, 1.4, 0.12), "#3a3360", [0, 0.2, doorZ + 0.7]);

  const hold = SENDLING_HOLD.has(p.id) ? sendlingHold(p.id, P, anim, { w, d, y: roofY, fam }) : signature(cat, P, anim, { w, d, y: roofY, fam, dist, rnd });

  // all of it SINK m down: the tile's top at the ground (STANDIN_FLOOR), the body standing on the ground
  const sunk = new THREE.Group();
  sunk.position.y = -SINK;
  g.add(sunk);
  const solid = new THREE.Mesh(mergeGeometries(P.solid, false), toy(undefined, { vertexColors: true, rim: fam, rimStrength: 0.42 }));
  solid.castShadow = true;
  solid.receiveShadow = true;
  solid.name = `body-${p.id}`;
  sunk.add(solid);
  if (P.glow.length) {
    const glow = new THREE.Mesh(mergeGeometries(P.glow, false), neon("#ffffff", 2.2, { vertexColors: true, name: "standin" }));
    glow.name = `Neon_${p.id}`;
    sunk.add(glow);
  }
  sunk.add(hold);
  for (const c of hold.children) c.traverse((o) => o.isMesh && (o.castShadow = true));

  // the category token over the door
  const token = tokenMesh(cat);
  const ty = Math.min(roofY + 1.2, 6.2);
  token.position.set(0, ty, doorZ + 0.9);
  sunk.add(token);
  anim.push((t) => {
    token.position.y = ty + Math.sin(t * 1.8) * 0.18;
    token.rotation.y = Math.sin(t * 0.9) * 0.45;
  });

  return { group: g, anim, height: roofY + 5 - SINK, token, doorLocal: [0, 0, doorZ], footprint: [w + 2.2, d + 2.2], cat, fam };
}
