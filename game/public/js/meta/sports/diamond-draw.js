// A baseball field drawn to the real thing's measures (rules/diamond.js has every one of them, and the sources):
//   paintDiamond(c, W, L, {wide}) its ground on a canvas in meters: the mown grass, the infield's earth on its 95-foot arc, the
//                               cutouts, the mound, the warning track, and all the chalk: foul lines, the batter's and catcher's boxes, the
//                               running lane to first, the coaches' boxes
//   hillMesh(W, L, mat)         the mound, 10 inches high, out of the ground's own material
//   *ballpark(K, group)         what stands on it (courtware.js's kit): the chalk once more, crisp from up close, the plate, the rubber, the
//                               bags, both dugouts, the poles, the net behind home, the distances on the wall
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BAGS, BAG_SIZE, CHALK, DECK, DUGOUT, FENCE, FENCE_H, FT, HILL, HOME, PLATE, POLES, RUBBER, SOIL, chalk, hillAt, wallFrom } from "./rules/diamond.js";

const GRASS = "#2f8f3a", EARTH = "#b07a45", TRACK = "#a8743c", CHALKED = "#f7faf4", GROUND = 0.04;
/** Home plate's five corners, from its point at the back: [x, z]. */
const plateAt = (e = 0) => [[0, -e * 1.4], [PLATE.w / 2 + e, PLATE.side - e * 0.4], [PLATE.w / 2 + e, PLATE.depth + e], [-PLATE.w / 2 - e, PLATE.depth + e], [-PLATE.w / 2 - e, PLATE.side - e * 0.4]].map(([x, z]) => [HOME[0] + x, HOME[1] + z]);

/** `wide`: the chalk's width, m (a small park's is wider than to scale, to be seen). */
export function paintDiamond(c, W, L, { wide = CHALK } = {}) {
  const [hx, hz] = HOME, half = (90 * FT) / Math.SQRT2, mid = hz + half, out = SOIL.path * Math.SQRT2;
  const shape = (pts) => (c.beginPath(), pts.forEach(([x, z], k) => (k ? c.lineTo(x, z) : c.moveTo(x, z))), c.closePath());
  const disc = (x, z, r, color) => ((c.fillStyle = color), c.beginPath(), c.arc(x, z, r, 0, 7), c.fill());
  // mown both ways along the lines, in bands a mower wide
  const mown = (w, n) => {
    for (const s of [-1, 1]) {
      c.save(), c.translate(hx, hz), c.rotate((s * Math.PI) / 4);
      for (let k = -n; k < n; k++) (c.fillStyle = k % 2 ? "rgba(255,255,255,0.055)" : "rgba(0,0,0,0.06)"), c.fillRect(k * w, -220, w + 0.02, 440);
      c.restore();
    }
  };
  (c.fillStyle = GRASS), c.fillRect(-W / 2, -L / 2, W, L);
  mown(6, 30);
  // the mark in center field, mown light, read from behind the plate
  c.save(), (c.fillStyle = "rgba(255,255,255,0.13)"), (c.font = "900 13px sans-serif"), (c.textAlign = "center"), c.translate(0, 30), c.rotate(Math.PI), c.fillText("SEND", 0, 4.6), c.restore();
  // the warning track, at the foot of the wall all the way round
  (c.strokeStyle = TRACK), (c.lineWidth = SOIL.track + 1), c.beginPath(), c.arc(0, 0, FENCE + 0.5 - SOIL.track / 2, 0, 7), c.stroke();
  // the infield's earth: inside the arc, and three feet past each line
  c.save();
  shape([[hx, hz - out], [hx + 95, hz - out + 95], [hx - 95, hz - out + 95]]), c.clip();
  disc(...SOIL.arcAt, SOIL.arc, EARTH);
  // the grass in it, three feet inside the base paths
  const q = half - out;
  c.save();
  shape([[hx, mid - q], [q, mid], [hx, mid + q], [-q, mid]]), c.clip();
  (c.fillStyle = GRASS), c.fillRect(-W / 2, -L / 2, W, L), mown(3, 60);
  c.restore();
  for (const [x, z] of BAGS.slice(1)) disc(x, z, SOIL.cut, EARTH);
  c.restore();
  disc(hx, PLATE.mid, SOIL.cut, EARTH);
  disc(...HILL.at, HILL.r, EARTH);
  // (trodden darker where they stand, step and slide)
  for (const [x, z, r] of [[-1, PLATE.mid, 1.1], [1, PLATE.mid, 1.1], [0, hz - 1.3, 1], [0, RUBBER.front + 0.1, 0.55], [0.05, RUBBER.front - 1.4, 0.5], ...BAGS.slice(1).map(([x, z]) => [x * 0.95, z, 1.1])]) {
    const g = c.createRadialGradient(x, z, 0, x, z, r);
    g.addColorStop(0, "rgba(84,50,22,0.3)"), g.addColorStop(1, "rgba(84,50,22,0)"), disc(x, z, r, g);
  }
  // the on-deck circles, and the mark on the grass behind home (read from center field)
  for (const s of [-1, 1]) disc(s * DECK.x, DECK.z, DECK.r, CHALKED), disc(s * DECK.x, DECK.z, DECK.r - 0.07, "#0e7a34");
  (c.fillStyle = "rgba(247,250,244,0.94)"), (c.font = "900 4.4px sans-serif"), (c.textAlign = "center"), c.fillText("SEND", 0, hz - 6.2);
  // the chalk
  (c.strokeStyle = CHALKED), (c.lineWidth = wide), (c.lineCap = "butt"), c.beginPath();
  for (const { a, b } of chalk()) c.moveTo(a[0], a[1]), c.lineTo(b[0], b[1]);
  c.stroke();
  (c.fillStyle = CHALKED), shape(plateAt()), c.fill();
  for (const [x, z] of BAGS.slice(1)) c.save(), c.translate(x, z), c.rotate(Math.PI / 4), c.fillRect(-BAG_SIZE / 2, -BAG_SIZE / 2, BAG_SIZE, BAG_SIZE), c.restore();
}

/** The mound over the ground's mesh, with the ground's own paint on it (`mat`): W × L is what the paint covers. */
export function hillMesh(W, L, mat) {
  const rings = 22, N = 84, pos = [], uv = [], idx = [], put = (x, z) => (pos.push(x, hillAt(x, z) + 0.003, z), uv.push(x / W + 0.5, 0.5 - z / L));
  put(...HILL.at);
  for (let j = 1; j <= rings; j++) for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, r = (HILL.r * j) / rings;
    put(HILL.at[0] + Math.sin(a) * r, HILL.at[1] + Math.cos(a) * r);
  }
  const at = (j, i) => (j ? 1 + (j - 1) * N + (i % N) : 0);
  for (let j = 0; j < rings; j++) for (let i = 0; i < N; i++) {
    idx.push(at(j, i), at(j + 1, i), at(j + 1, i + 1));
    if (j) idx.push(at(j, i), at(j + 1, i + 1), at(j, i + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), g.setIndex(idx), g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  (m.name = "mound"), (m.receiveShadow = true);
  return m;
}

/** A distance on the wall, in white on the pads. */
function distance(ft) {
  const cv = document.createElement("canvas"), c = cv.getContext("2d");
  (cv.width = 512), (cv.height = 224);
  (c.font = "900 208px 'Arial Narrow', 'Helvetica Neue', Impact, sans-serif"), (c.textAlign = "center"), (c.textBaseline = "middle"), (c.fillStyle = "#f7faf4"), c.fillText(ft, 256, 122);
  const t = new THREE.CanvasTexture(cv);
  (t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 8);
  return new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.84), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
}

export function* ballpark(K, group, { PAD, LIME, INK, STEEL, WHITE }) {
  // the chalk, crisp from up close (it's painted on the ground under it too), the plate with its black edge, the bags, the rubber
  const lines = mergeGeometries(chalk().map(({ a, b }) => new THREE.PlaneGeometry(CHALK, Math.hypot(b[0] - a[0], b[1] - a[1])).rotateX(-Math.PI / 2).rotateY(Math.atan2(b[0] - a[0], b[1] - a[1])).translate((a[0] + b[0]) / 2, GROUND + 0.014, (a[1] + b[1]) / 2)));
  const white = new THREE.Mesh(lines, new THREE.MeshStandardMaterial({ color: "#eef1ea", roughness: 1 }));
  (white.receiveShadow = true), (white.name = "chalk"), group.add(white);
  for (const [e, y, hex] of [[0.022, GROUND + 0.018, INK], [0, GROUND + 0.026, WHITE]]) K.add("soft", new THREE.ExtrudeGeometry(new THREE.Shape(plateAt(e).map(([x, z]) => new THREE.Vector2(x, z))), { depth: 0.02, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y, 0), hex);
  for (const [x, z] of BAGS.slice(1)) K.box(WHITE, BAG_SIZE, 0.1, BAG_SIZE, x, GROUND + 0.05, z, { r: 0.035, ry: Math.PI / 4 });
  K.box(WHITE, RUBBER.w, 0.05, RUBBER.d, 0, GROUND + HILL.h, RUBBER.front + RUBBER.d / 2, { r: 0.012 });
  yield;
  for (const d of DUGOUT) {
    const cos = Math.cos(d.ry), sin = Math.sin(d.ry), at = (x, z) => [d.x + cos * x + sin * z, d.z - sin * x + cos * z], put = (hex, w, h, l, x, y, z, o = {}) => K.box(hex, w, h, l, at(x, z)[0], y, at(x, z)[1], { ...o, ry: d.ry });
    const m = d.seat / 2, w = d.seat * 8 + 2.4; // (seven or eight in a row, room at both ends)
    // the floor, the wall, the roof on its posts with a lime edge
    put("#26312a", w, 0.05, 3.1, m, GROUND + 0.005, 0.25, { r: 0.02 }), put(INK, w, 2.6, 0.16, m, 1.32, -1.15, { r: 0.05 }), put(PAD, w + 0.5, 0.2, 3.2, m, 2.72, 0.3, { r: 0.09 }), put(LIME, w + 0.52, 0.1, 0.07, m, 2.72, 1.9, { r: 0.03 });
    put(LIME, w - 0.3, 0.08, 0.02, m, 2.05, -1.06, { r: 0.01 });
    yield;
    for (const e of [-1, -1 / 3, 1 / 3, 1]) put(STEEL, 0.09, 2.6, 0.09, m + e * (w / 2 - 0.12), 1.32, 1.74, { kind: "metal", r: 0.03 });
    // the bench and its back, the padded rail (open at both ends: that's the way out)
    for (const z of [-0.36, -0.18, 0]) put("#9a6a3c", d.seat * 8 + 0.3, 0.05, 0.15, m, 0.27, z - 0.04, { r: 0.02 });
    for (let k = 0; k < 5; k++) put(STEEL, 0.06, 0.24, 0.42, m + (k - 2) * 1.85, 0.14, -0.2, { kind: "metal", r: 0.015 });
    put("#9a6a3c", d.seat * 8 + 0.3, 0.2, 0.05, m, 0.82, -0.78, { r: 0.02 });
    yield;
    for (const y of [0.55, 1.02]) put(PAD, w - 3, 0.13, 0.13, m, y, 1.72, { r: 0.06 });
    for (const e of [-1, 0, 1]) put(STEEL, 0.07, 1.0, 0.07, m + e * (w / 2 - 1.55), 0.52, 1.72, { kind: "metal", r: 0.02 });
    // the bat rack at one end, the cooler at the other
    const rack = m - w / 2 + 0.6, [cx, cz] = at(m + w / 2 - 0.55, -0.55);
    for (const y of [0.3, 0.8]) put(INK, 1.0, 0.07, 0.3, rack, y, -0.85, { r: 0.02 });
    for (let k = 0; k < 6; k++) {
      const [bx, bz] = at(rack - 0.4 + k * 0.16, -0.85);
      K.rod("#d8a766", [bx, 0.45, bz], [bx, 0.95, bz], 0.033, { kind: "soft", r2: 0.018 }), K.rod(INK, [bx, 0.95, bz], [bx, 1.14, bz], 0.018, { kind: "soft", r2: 0.016 }), K.rod("#d8a766", [bx, 0.12, bz], [bx, 0.45, bz], 0.03, { kind: "soft", r2: 0.034 });
      if (k % 2) yield;
    }
    K.rod(LIME, [cx, 0.5, cz], [cx, 1.0, cz], 0.21, { kind: "soft", r2: 0.23 }), K.rod(WHITE, [cx, 1.0, cz], [cx, 1.07, cz], 0.24, { kind: "soft", r2: 0.2 }), put(INK, 0.6, 0.5, 0.5, m + w / 2 - 0.55, 0.28, -0.55, { r: 0.03 });
    yield;
  }
  // the foul poles, their screens on the fair side
  for (const [x, z] of POLES) {
    const s = Math.sign(x), y = "#d7f53a";
    K.rod(y, [x, 0, z], [x, 15, z], 0.1, { kind: "soft" }), K.rod(y, [x - s * 0.62, FENCE_H, z + 0.42], [x - s * 0.62, 14.8, z + 0.42], 0.03, { kind: "soft" });
    K.net((u) => [x - s * 0.62 * u, 14.8, z + 0.42 * u], (u) => [x - s * 0.62 * u, FENCE_H, z + 0.42 * u], 0.75, 11.3, { gap: 0.09, color: y, mm: 3, n: 2 });
  }
  yield;
  // the outfield's wall: pads 6 ft wide, the lime line a home run clears, a walk behind it level with its top; its ends at the poles
  const a = Math.atan2(POLES[1][0], POLES[1][1]), n = Math.round((2 * a * FENCE) / (6 * FT)), wide = (2 * a * FENCE) / n, top0 = FENCE_H - 0.04, walk = 3.6;
  for (let k = 0; k < n; k++) {
    const t = -a + ((k + 0.5) / n) * 2 * a, r = FENCE + 0.06;
    K.box(k % 2 ? PAD : "#12532b", wide - 0.012, top0, 0.18, Math.sin(t) * r, GROUND + top0 / 2, Math.cos(t) * r, { r: 0.055, ry: t });
    if (k % 12 === 11) yield;
  }
  const round = (r, y, m = 80) => Array.from({ length: m + 1 }, (_, k) => { const t = -a + (k / m) * 2 * a; return [Math.sin(t) * r, y, Math.cos(t) * r]; });
  K.pipe(LIME, round(FENCE + 0.06, FENCE_H), 0.055, { kind: "soft", n: 160 });
  const deck = new THREE.Mesh(new THREE.RingGeometry(FENCE + 0.06, FENCE + walk + 0.03, 120, 1, Math.PI / 2 - a, 2 * a).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: "#274a33", roughness: 0.95 }));
  deck.position.y = FENCE_H - 0.02, (deck.receiveShadow = true), (deck.name = "walk"), group.add(deck);
  for (const s of [-1, 1]) K.box(PAD, 0.2, top0, walk + 0.1, Math.sin(s * a) * (FENCE + walk / 2), GROUND + top0 / 2, Math.cos(s * a) * (FENCE + walk / 2), { r: 0.05, ry: s * a });
  yield;
  // the net over the wall behind home, held by cables between its posts
  const R = FENCE - 0.25, arc = (u) => { const a = -0.36 + 0.72 * u; return [Math.sin(a) * R, -Math.cos(a) * R]; }, top = 10.5;
  const at = (y) => (u) => { const [x, z] = arc(u); return [x, y, z]; };
  K.net(at(top), at(1.02), 0.72 * R, top - 1.02, { gap: 0.11, color: "#dfe7df", mm: 1.4, near: 24 });
  for (let k = 0; k <= 8; k++) { const [x, z] = arc(k / 8); K.rod(STEEL, [x, 0, z - 0.05], [x, top + 0.1, z - 0.05], 0.06); }
  K.pipe(STEEL, Array.from({ length: 17 }, (_, k) => at(top)(k / 16)), 0.02, { n: 64 });
  yield;
  // how far it is, on the wall
  for (const a of [-45, -22.5, 0, 22.5, 45]) {
    const t = ((a * 0.955) * Math.PI) / 180, far = wallFrom(HOME, [Math.sin(t), Math.cos(t)]), ft = Math.round(wallFrom(HOME, [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)]) / FT), sign = distance(ft);
    const x = HOME[0] + Math.sin(t) * far, z = HOME[1] + Math.cos(t) * far, k = (FENCE - 0.075) / FENCE;
    sign.position.set(x * k, 1.22, z * k), (sign.rotation.y = Math.atan2(-x, -z)), group.add(sign);
    yield;
  }
}
