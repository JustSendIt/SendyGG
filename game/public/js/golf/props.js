// What stands on Send Golf's holes (UNIVERSE.md §4 "Send Golf"): the pin and its flag, a cloth that flies on the wind you
// play in; the cup; the tee's markers and its board; and the gallery behind the ropes, who gasp and cheer.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createFans } from "../meta/sports/fans.js";
import { CUP } from "./course.js";

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o });
/** A painted texture; `words`: drawn again once the display font is in. */
const picture = (w, h, draw, words = false) => {
  const cv = document.createElement("canvas"), t = new THREE.CanvasTexture(cv);
  (cv.width = w), (cv.height = h), draw(cv.getContext("2d"));
  (t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 8);
  if (words) Promise.all([document.fonts?.load("60px 'Luckiest Guy'"), document.fonts?.load("700 60px Rubik")]).then(() => (cv.getContext("2d").clearRect(0, 0, w, h), draw(cv.getContext("2d")), (t.needsUpdate = true)), () => {});
  return t;
};
/** The ball: a real one's 336 dimples pressed into it. */
export function golfBall(r) {
  const g = new THREE.IcosahedronGeometry(r, 22), P = g.attributes.position, N = 336, d = [], v = new THREE.Vector3();
  for (let i = 0; i < N; i++) { const y = 1 - (2 * i + 1) / N, a = i * 2.399963, k = Math.sqrt(1 - y * y); d.push([Math.cos(a) * k, y, Math.sin(a) * k]); }
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).normalize();
    // (they wind down from the top, so the ones that can reach it are a few rows of the list)
    let near = -1;
    const row = ((1 - v.y) * N - 1) / 2;
    for (let k = Math.max(0, Math.floor(row - 0.1 * N)), end = Math.min(N - 1, Math.ceil(row + 0.1 * N)); k <= end; k++) near = Math.max(near, v.x * d[k][0] + v.y * d[k][1] + v.z * d[k][2]);
    const u = Math.acos(Math.min(1, near)) / 0.092;
    v.multiplyScalar(r * (1 - (u < 1 ? 0.03 * (1 - u * u) : 0)));
    P.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: "#fbfdf8", roughness: 0.28, clearcoat: 0.8, emissive: "#ffffff", emissiveIntensity: 0.12 }));
  m.castShadow = true;
  return m;
}
/** The wind every flag flies on: which way it blows (rad) and how hard (0 … 1), and the clock. */
export const WIND = { uT: { value: 0 }, uBlow: { value: 0.4 } };

export function createPin(n) {
  const g = new THREE.Group(), lime = n % 2 === 1;
  const banded = picture(4, 256, (c) => { for (let k = 0; k < 8; k++) (c.fillStyle = k % 2 ? "#f7faf4" : "#0e7a34"), c.fillRect(0, k * 32, 4, 32); });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0125, 2.35, 14).translate(0, 1.175, 0), std("#ffffff", { map: banded, roughness: 0.28 }));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12).translate(0, 2.36, 0), std("#c6f000", { roughness: 0.3 }));
  const tex = picture(512, 320, (c) => {
    (c.fillStyle = lime ? "#c6f000" : "#f7faf4"), c.fillRect(0, 0, 512, 320);
    (c.fillStyle = lime ? "#0e7a34" : "#c6f000"), c.fillRect(0, 262, 512, 58);
    (c.fillStyle = "#10251a"), (c.font = "900 210px 'Luckiest Guy', system-ui, sans-serif"), (c.textAlign = "center"), (c.textBaseline = "middle"), c.fillText(String(n), 256, 142);
  }, true);
  const cloth = std("#ffffff", { map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.3, side: THREE.DoubleSide, roughness: 0.75 });
  cloth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WIND);
    // (its number reads the right way from behind too)
    for (const k of ["map", "emissivemap"]) sh.fragmentShader = sh.fragmentShader.replace(`#include <${k}_fragment>`, THREE.ShaderChunk[`${k}_fragment`].replace(/v(Emissive)?MapUv/g, (u) => `vec2(gl_FrontFacing ? ${u}.x : 1.0 - ${u}.x, ${u}.y)`));
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT, uBlow;")
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
      float fk = uv.x, fw = fk * 9.0 - uT * (3.0 + 7.0 * uBlow), slope = cos(fw + position.y * 2.0) * 0.55 * fk * (0.35 + uBlow);
      objectNormal = normalize(vec3(-slope, 0.0, 1.0));`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      transformed.z += sin(fw + position.y * 2.0) * 0.062 * fk * (0.4 + uBlow);
      transformed.y -= fk * fk * 0.3 * (1.0 - min(1.0, uBlow * 1.3)); transformed.x -= fk * fk * 0.16 * (1.0 - min(1.0, uBlow * 1.3));`);
  };
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.42, 28, 8).translate(0.33, 2.1, 0), cloth);
  const cup = new THREE.Mesh(new THREE.CircleGeometry(CUP * 1.04, 40).rotateX(-Math.PI / 2).translate(0, 0.0165, 0), new THREE.MeshBasicMaterial({ map: picture(128, 128, (c) => {
    const r = c.createRadialGradient(64, 76, 4, 64, 64, 64);
    r.addColorStop(0, "#020403"), r.addColorStop(0.62, "#060b07"), r.addColorStop(0.8, "#39433a"), r.addColorStop(1, "#aeb8ab");
    (c.fillStyle = r), c.fillRect(0, 0, 128, 128);
  }) }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(CUP * 1.03, 0.0035, 10, 48).rotateX(Math.PI / 2).translate(0, 0.017, 0), std("#f7faf4", { roughness: 0.4 }));
  pole.castShadow = flag.castShadow = true;
  g.add(pole, cap, flag, cup, rim);
  g.userData = { flag, color: lime ? "#c6f000" : "#f4f6f0" };
  return g;
}

/** The tee's board: a dark sign in a green steel frame on two posts, lettered both sides. */
export function createBoard(h) {
  const g = new THREE.Group(), tex = picture(1024, 440, (c) => {
    const bg = c.createLinearGradient(0, 0, 0, 440);
    bg.addColorStop(0, "#143522"), bg.addColorStop(1, "#0b2013");
    (c.fillStyle = bg), c.fillRect(0, 0, 1024, 440);
    (c.fillStyle = "#c6f000"), c.beginPath(), c.roundRect(44, 70, 220, 300, 34), c.fill();
    (c.fillStyle = "#10251a"), (c.textAlign = "center"), (c.textBaseline = "middle"), (c.font = "900 190px 'Luckiest Guy', system-ui, sans-serif"), c.fillText(String(h.n), 154, 232);
    (c.textAlign = "left"), (c.fillStyle = "#f7faf4");
    let px = 104;
    do c.font = `900 ${px}px 'Luckiest Guy', system-ui, sans-serif`; while (c.measureText(h.name).width > 690 && (px -= 4) > 40);
    c.fillText(h.name, 306, 168);
    (c.font = "700 74px Rubik, system-ui, sans-serif"), (c.fillStyle = "#c6f000"), c.fillText(`Par ${h.par} · ${h.length} m`, 306, 290);
  }, true);
  const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.22 }), steel = std("#0e7a34", { roughness: 0.35, metalness: 0.4 });
  const W = 2.5, H = 1.07;
  for (const s of [1, -1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), face);
    p.position.z = 0.032 * s;
    if (s < 0) p.rotation.y = Math.PI;
    g.add(p);
  }
  const bar = (x0, y0, x1, y1, r) => new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(x0, y0, 0), new THREE.Vector3(x1, y1, 0)), 1, r, 14), ball = (x, y, r) => new THREE.SphereGeometry(r, 16, 12).translate(x, y, 0);
  const w = W / 2 + 0.03, t = H / 2 + 0.03;
  const frame = new THREE.Mesh(mergeGeometries([bar(-w, t, w, t, 0.04), bar(-w, -t, w, -t, 0.04), bar(-w, -1.9, -w, t, 0.05), bar(w, -1.9, w, t, 0.05), ball(-w, t, 0.075), ball(w, t, 0.075)]), steel);
  frame.castShadow = true;
  g.add(new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.05), std("#0b2013")), frame);
  return g;
}
/** A tee marker: a little Sendling-shaped egg with its dark crown. */
const EGG = new THREE.LatheGeometry(Array.from({ length: 25 }, (_, i) => { const u = i / 24, a = u * Math.PI; return new THREE.Vector2(Math.max(0, Math.sin(a) * 0.085 * (1 - 0.16 * Math.cos(Math.PI - a))), 0.11 - Math.cos(a) * 0.115); }), 32);
const EGGS = [0, 1].map((k) => new THREE.MeshPhysicalMaterial({ color: k ? "#f4f6f0" : "#8fe01c", roughness: 0.3, clearcoat: 0.6 }));
export const createMarker = (k) => {
  const m = new THREE.Mesh(EGG, EGGS[k]);
  m.castShadow = true;
  return m;
};

/** The gallery of one hole: spots behind the green and down one side of the tee (pure): [x, y, z, facing]. */
export function gallerySpots(C, h, most, rnd = Math.random) {
  const spots = [], ok = (x, z) => ["rough", "deep", "first"].includes(C.lieAt(x, z)) && !C.treesNear(x, z, 1.6).length, R = Math.max(...h.spec.gs) + 6.5;
  const put = (x, z, fx, fz) => ok(x, z) && spots.length < most && spots.push([x, C.heightAt(x, z), z, Math.atan2(fx - x, fz - z)]);
  const step = 0.92;
  for (let row = 0; row < 4; row++)
    for (let a = -1.25; a <= 1.25; a += step / (R + row * 1.05)) {
      const r = R + row * 1.05 + (rnd() - 0.5) * 0.25, b = a + (rnd() - 0.5) * 0.02, c = Math.cos(b), s = Math.sin(b);
      if (rnd() < 0.1) continue;
      put(h.green.x + (h.gu[0] * c + h.gv[0] * s) * r, h.green.z + (h.gu[1] * c + h.gv[1] * s) * r, h.pin.x, h.pin.z);
    }
  const d = h.segs[0];
  for (let row = 0; row < 3; row++)
    for (let k = -4; k < 16; k += step) {
      const v = 8.6 + row * 1.05 + (rnd() - 0.5) * 0.2;
      if (rnd() < 0.12) continue;
      put(h.tee.x + d.ux * k - d.uz * v * -1, h.tee.z + d.uz * k + d.ux * v * -1, h.tee.x, h.tee.z);
    }
  return spots;
}
const COATS = ["#8fe01c", "#8fe01c", "#f4f6f0", "#0e7a34", "#c6f000", "#141a12"];
export async function createGallery(renderer, C, h, { coarse = false } = {}) {
  const spots = gallerySpots(C, h, coarse ? 90 : 260);
  const pick = (k) => COATS[Math.floor(Math.random() * COATS.length + k) % COATS.length];
  const fans = await createFans(renderer, spots, () => ({ primary: pick(0), secondary: pick(1), accent: "#141a12" }), { scale: 0.92 });
  const g = new THREE.Group();
  if (fans) g.add(fans.mesh);
  // the rope in front of them: iron stakes, a green rope hanging between
  const R = Math.max(...h.spec.gs) + 5.6, stakes = [], ropes = [], at = [];
  for (let a = -1.3; a <= 1.301; a += 0.26) {
    const c = Math.cos(a), s = Math.sin(a), x = h.green.x + (h.gu[0] * c + h.gv[0] * s) * R, z = h.green.z + (h.gu[1] * c + h.gv[1] * s) * R, lie = C.lieAt(x, z);
    at.push(lie === "water" || lie === "bunker" ? null : new THREE.Vector3(x, C.heightAt(x, z), z));
  }
  at.forEach((p, i) => {
    if (!p) return;
    stakes.push(new THREE.CylinderGeometry(0.014, 0.018, 1, 10).translate(p.x, p.y + 0.48, p.z), new THREE.SphereGeometry(0.03, 12, 8).translate(p.x, p.y + 0.99, p.z));
    const q = at[i + 1];
    if (!q) return;
    const mid = p.clone().lerp(q, 0.5);
    mid.y -= 0.28;
    ropes.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p.clone().setY(p.y + 0.9), mid.setY(mid.y + 0.9), q.clone().setY(q.y + 0.9)), 10, 0.011, 6));
  });
  if (stakes.length) {
    const s = new THREE.Mesh(mergeGeometries(stakes), std("#141a12", { roughness: 0.4, metalness: 0.5 }));
    s.castShadow = true;
    g.add(s);
  }
  if (ropes.length) g.add(new THREE.Mesh(mergeGeometries(ropes), std("#0e7a34", { roughness: 0.8 })));
  let excite = 0;
  return {
    group: g,
    n: spots.length,
    cheer: (k) => (excite = Math.max(excite, k)),
    tick(dt) {
      excite *= Math.exp(-dt * 0.55);
      fans?.tick(dt, 0.04 + excite);
    },
    dispose() {
      g.removeFromParent();
      g.traverse((o) => o.isMesh && o !== fans?.mesh && (o.geometry.dispose(), o.material.dispose()));
      fans?.dispose();
    },
  };
}

/** What flies up where a club or a ball meets the ground: turf and earth, sand, water (one call each: spray.at). */
export function createSpray(scene, most = 160) {
  const M = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8 }), most), bits = [], D = new THREE.Object3D(), col = new THREE.Color();
  (M.frustumCulled = false), (M.castShadow = true), (M.count = 0), scene.add(M);
  const KIND = { turf: [["#4f9336", "#3f7a2b", "#5b4027"], 34, [0.004, 0.013], 3.2, 0.5], sand: [["#efe3c2", "#dccb9f"], 90, [0.004, 0.011], 4.2, 0.9], water: [["#dff4ff", "#b9e0ee"], 80, [0.008, 0.026], 5.2, 0.5], dust: [["#6fa84a", "#4f9336"], 10, [0.003, 0.008], 1.6, 0.8] };
  return {
    /** `way`: [x, z] it's thrown along (0, 0: all round); k: how hard (0 … 1). */
    at(kind, x, y, z, way = [0, 0], k = 1) {
      const [colors, n, [a, b], up, wide] = KIND[kind];
      for (let i = 0; i < n * (0.4 + 0.6 * k) && bits.length < most; i++) {
        const t = Math.random() * 6.283, r = Math.random() * wide, s = (0.35 + 0.65 * Math.random()) * (0.5 + 0.5 * k);
        bits.push({ p: [x + Math.cos(t) * 0.03, y + 0.02, z + Math.sin(t) * 0.03], v: [(way[0] * 2.6 + Math.cos(t) * r * 1.6) * s, up * s, (way[1] * 2.6 + Math.sin(t) * r * 1.6) * s], r: a + (b - a) * Math.random(), c: colors[Math.floor(Math.random() * colors.length)], floor: y, life: 1.4, long: kind === "turf" ? 1 + 2 * Math.random() : 1, a: t });
      }
    },
    tick(dt) {
      for (let i = bits.length - 1; i >= 0; i--) {
        const q = bits[i];
        if ((q.life -= dt) <= 0) { bits.splice(i, 1); continue; }
        if (q.p[1] <= q.floor && q.v[1] < 0) continue; // (it lies where it fell till it's gone)
        q.v[1] -= 9.8 * dt;
        for (const j of [0, 1, 2]) q.p[j] += q.v[j] * dt;
        q.a += dt * 9;
      }
      bits.forEach((q, i) => {
        const r = q.r * Math.min(1, q.life * 3);
        D.position.set(...q.p), D.rotation.set(q.a, q.a * 0.7, 0), D.scale.set(r, r, r * q.long), D.updateMatrix();
        M.setMatrixAt(i, D.matrix), M.setColorAt(i, col.set(q.c));
      });
      M.count = bits.length;
      M.instanceMatrix.needsUpdate = true;
      if (M.instanceColor) M.instanceColor.needsUpdate = true;
    },
  };
}

const lathe = (rows, seg = 48) => new THREE.LatheGeometry(rows.map(([r, y]) => new THREE.Vector2(r, y)), seg);
/** A figure's own shape, felt all round: at(y, a) is how far its body reaches at a height and an angle (0: nothing there). */
function shapeOf(p) {
  const list = [], ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
  p.updateWorldMatrix(true, true);
  p.traverse((o) => o.isMesh && !o.userData.worn && !/arm|hand|leg|fin|flame|eye|pupil|shine|brow|mouth|tongue|blush/i.test(`${o.name} ${[o.material].flat()[0]?.name ?? ""}`) && o.geometry.boundingSphere !== undefined && list.push(o));
  return (y, a, up = false) => {
    from.set(up ? 0 : Math.sin(a) * 6, up ? 9 : y, up ? 0 : Math.cos(a) * 6), way.set(up ? 0 : -Math.sin(a), up ? -1 : 0, up ? 0 : -Math.cos(a));
    p.localToWorld(from), way.transformDirection(p.matrixWorld), ray.set(from, way);
    const hit = ray.intersectObjects(list, false)[0];
    if (!hit) return 0;
    const q = p.worldToLocal(hit.point);
    return up ? q.y : Math.hypot(q.x, q.z);
  };
}
/** Golf wear for Sendy and a caddy (never over what a Sendling wears), cut to the body it's on: a polo, a cap, the bag on the back. h: how tall. */
export function golfWear(p, { h, polo, trim, cap, bag }) {
  const g0 = new THREE.Group(), at = shapeOf(p), cloth = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, side: THREE.DoubleSide }), add = (geo, m, to = g0) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const round = (y) => { let r = 0; for (let k = 0; k < 16; k++) r = Math.max(r, at(y, (k / 16) * 6.283)); return r; };
  let mouth = h;
  p.traverse((o) => o.isMesh && /mouth|tongue/i.test(o.name) && (mouth = Math.min(mouth, p.worldToLocal(new THREE.Vector3(0, new THREE.Box3().setFromObject(o).min.y, 0)).y)));
  const w = round(h * 0.42) || h * 0.29;
  const meanOf = (row) => row.filter(Boolean).reduce((s, r, _, a) => s + r / a.length, 0);
  /** A sheet round the body from `lo` to `hi` (heights by angle, the front at 0), `pad` off it, its hems turned in. */
  const wrap = (lo, hi, pad, rows = 12, seg = 96) => {
    const Y = (j, k) => { const a = (k / seg) * 6.283, l = lo(a); return l + ((hi(a) - l) * j) / rows; };
    const R = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: seg }, (_, k) => at(Y(j, k), (k / seg) * 6.283))), pos = [], uv = [], idx = [];
    R.forEach((row, j) => {
      const mean = meanOf(row) || w, u = j / rows, hem = pad * (1 - Math.max(0, Math.abs(u - 0.5) * 2 - 0.86) * 5);
      for (let k = 0; k <= seg; k++) {
        const near = [-1, 0, 1].map((d) => row[(k + d + seg) % seg] || mean), r = Math.max(near[1], (near[0] + near[1] + near[2]) / 3) + hem, a = (k / seg) * 6.283;
        pos.push(Math.sin(a) * r, Y(j, k), Math.cos(a) * r), uv.push(k / seg, u);
        if (j < rows && k < seg) { const i = j * (seg + 1) + k; idx.push(i, i + 1, i + seg + 1, i + 1, i + seg + 2, i + seg + 1); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), g.setIndex(idx), g.computeVertexNormals();
    return g;
  };
  if (polo) {
    // (its neck scooped low under the smile and the cheeks, up over the back)
    const front = Math.min(h * 0.5, mouth - h * 0.015), back = Math.max(front, h * 0.54);
    const neck = (a) => { const q = Math.min(1, Math.max(0, (Math.abs(((a + 3.1416) % 6.2832) - 3.1416) - 1.05) / 0.75)); return front + (back - front) * q * q * (3 - 2 * q); };
    let y0 = Math.max(h * 0.16, front - h * 0.26); // (no lower than the body's still wide)
    while (y0 < front - h * 0.1 && round(y0) < w * 0.5) y0 += h * 0.01;
    const edge = (f, d) => (a) => f(a) + h * d, hem = () => y0;
    add(wrap(hem, neck, h * 0.012, 20), cloth(polo)), add(wrap(edge(hem, -0.004), edge(hem, 0.018), h * 0.017, 4), cloth(trim)), add(wrap(edge(neck, -0.02), edge(neck, 0.006), h * 0.019, 5), cloth(trim));
  }
  if (cap) {
    const g = new THREE.Group(), y0 = h * 0.8, top = Math.max(at(0, 0, true) || h, y0 + h * 0.1) + h * 0.014, R = (round(y0) || w * 0.5) + h * 0.008, H = top - y0;
    g.position.y = y0, g0.add(g);
    const prof = Array.from({ length: 22 }, (_, i) => { const u = i / 21, y = H * Math.sin((u * Math.PI) / 2); return [u === 1 ? 0 : Math.max(R * Math.cos((u * Math.PI) / 2) ** 0.62, (round(y0 + y) || 0) + h * 0.006), y]; });
    add(lathe([[R * 0.985, 0], ...prof], 72), cloth(cap), g);
    add(new THREE.TorusGeometry(R * 1.002, h * 0.006, 12, 80).rotateX(Math.PI / 2).translate(0, h * 0.005, 0), cloth(trim), g);
    add(new THREE.SphereGeometry(h * 0.014, 20, 14).scale(1, 0.7, 1).translate(0, H, 0), cloth(trim), g);
    for (let k = 0; k < 6; k++) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(prof.filter((_, i) => i % 3 === 0 || i === 21).map(([r, y]) => new THREE.Vector3(Math.sin((k / 6) * 6.283) * r * 1.004, y * 1.003, Math.cos((k / 6) * 6.283) * r * 1.004))), 28, h * 0.0016, 6), cloth(trim), g);
    // the bill: a curved sheet out of the front, its edges drooping, with a thickness
    const L = 0.62, bill = new THREE.RingGeometry(0.96, 1 + L, 56, 12, -Math.PI / 2 - 1.05, 2.1).rotateX(-Math.PI / 2), P = bill.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), z = P.getZ(i), d = Math.hypot(x, z), out = (d - 0.96) / (L + 0.04), a = Math.atan2(x, z), long = 0.96 + (d - 0.96) * Math.max(0, Math.cos(Math.min(1.05, Math.abs(a)) * 1.494)) ** 0.55;
      P.setXYZ(i, Math.sin(a) * long * R, (0.05 - 0.16 * out * out - 0.3 * (1 - Math.cos(a)) * out) * R, Math.cos(a) * long * R);
    }
    bill.computeVertexNormals();
    add(bill, cloth(trim), g), add(bill.clone().translate(0, -h * 0.005, 0), cloth(trim), g);
  }
  if (bag) {
    const g = new THREE.Group(), leather = new THREE.MeshPhysicalMaterial({ color: bag, roughness: 0.45, clearcoat: 0.35 }), dark = std("#141a12", { roughness: 0.6 }), lime = std("#c6f000"), metal = std("#d9dfe2", { metalness: 1, roughness: 0.25 });
    add(lathe([[0, -0.46], [0.125, -0.46], [0.135, -0.445], [0.135, -0.4], [0.125, -0.39], [0.128, 0.36], [0.14, 0.38], [0.143, 0.45], [0.132, 0.465], [0.115, 0.46], [0.112, 0.3], [0, 0.3]]), leather, g);
    for (const y of [-0.4, 0.37]) add(new THREE.TorusGeometry(0.133, 0.008, 12, 56).rotateX(Math.PI / 2).translate(0, y, 0), lime, g);
    // its pockets, the strap, and the clubs with their heads
    add(new THREE.CapsuleGeometry(0.06, 0.2, 12, 28).scale(1.25, 1, 0.62).translate(0, -0.2, -0.13), leather, g), add(new THREE.CapsuleGeometry(0.045, 0.13, 12, 28).scale(1.3, 1, 0.6).translate(0, 0.17, -0.125), leather, g);
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.05, 0.34, 0.12], [0.17, 0.2, 0.3], [0.17, -0.05, 0.3], [0.05, -0.22, 0.12]].map((q) => new THREE.Vector3(...q))), 40, 0.017, 12), dark, g);
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4, r = 0.03 + 0.055 * ((k % 3) / 2), x = Math.cos(a) * r, z = Math.sin(a) * r, y = 0.62 + 0.05 * (k % 4);
      add(new THREE.CylinderGeometry(0.005, 0.005, 0.5, 10).translate(x, y - 0.25, z), metal, g);
      if (k < 3) add(new THREE.SphereGeometry(0.036, 24, 16).scale(1.25, 0.75, 1).translate(x + 0.02, y + 0.01, z), k ? dark : lime, g);
      else add(new THREE.CapsuleGeometry(0.012, 0.045, 8, 16).scale(1, 1, 0.5).rotateZ(1.1).translate(x + 0.02, y + 0.008, z), metal, g);
    }
    g.position.set(0, h * 0.42, -(at(h * 0.42, Math.PI) || w) - 0.14), (g.rotation.x = -0.3), g0.add(g);
  }
  // (worn on the body itself, so it moves as the body does)
  g0.traverse((o) => (o.userData.worn = true));
  p.add(g0);
  let on = null;
  p.traverse((o) => (on ??= !o.isMesh && /body$/i.test(o.name) ? o : null));
  (on ?? p).attach(g0);
}
