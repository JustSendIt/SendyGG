// The back of a Send car (model.js): the skin that closes the body's last section, as a real one is made. A painted deck
// edge, a lens band sunk under it with the lamps in it (four rings, a line of light or a field of pixels, by the car's
// shape), a bumper that stands out round the corners, a number plate, a dark valance over the diffuser. Every row follows
// the body's own outline, so it meets the wings and the deck without a gap.
import * as THREE from "three";
import { toy } from "../mats.js";
import { lerp, smoothT as smooth } from "../../helpers.js";

let LENS = null;
const lens = () => (LENS ??= toy("#33060b", { rough: 0.1, metal: 0.15, rimStrength: 0 }));
const COLS = [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.7, 0.78, 0.85, 0.9, 0.94, 0.97, 0.988, 0.997, 1];

/** Quads over rows of points (each row the same length), facing the way `out` says. */
export function sheet(rows, out = 1) {
  const pos = [], idx = [], n = rows[0].length;
  for (const r of rows) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, b = a + 1, c = a + n, d = c + 1;
      out > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * B: { body, paint, m, L, fe, half2 (the body's half section at t), SIDE: [first, last] of its samples up the side, zRear }
 * → { at(f, y): a point on it (f −1…1 across), band: [y0, y1], bumper: [y0, y1], foot, width(y) }
 */
export function buildTail({ body, paint, m, L, fe, half2, SIDE, zRear }) {
  const H = half2(0), [s0, s1] = SIDE, yFoot = H[s0][1], ySh = H[s1][1];
  const width = (y) => {
    for (let i = s0; i < s1; i++) if (y <= H[i + 1][1]) return lerp(H[i][0], H[i + 1][0], Math.max(0, Math.min(1, (y - H[i][1]) / (H[i + 1][1] - H[i][1] || 1))));
    return H[s1][0];
  };
  const topAt = (x) => {
    for (let i = H.length - 1; i > s1; i--) if (H[i - 1][0] >= x) return lerp(H[i][1], H[i - 1][1], (x - H[i][0]) / (H[i - 1][0] - H[i][0] || 1));
    return ySh;
  };
  const tall = ySh - yFoot, band = [ySh - Math.min(0.17, tall * 0.29), ySh - 0.045], sill = yFoot + tall * 0.34;
  // how far out each height stands (m behind the last section)
  const stand = (y, zone) => {
    if (zone === "band") return -0.03;
    if (zone === "deck") return 0.026 + 0.012 * smooth((y - band[1]) / 0.045);
    if (zone === "foot") return lerp(-0.035, 0.012, smooth((y - yFoot) / (sill - yFoot)));
    const k = (y - sill) / (band[0] - sill); // (the bumper: fullest a third of the way up, drawn in under the lamps)
    return 0.036 + 0.05 * Math.sin(Math.PI * Math.min(1, 0.12 + k * 0.8)) ** 0.8;
  };
  const round = (f) => Math.sqrt(Math.max(0, 1 - Math.abs(f) ** 7)); // (its corners turn into the wings)
  const point = (f, y, d) => [f * width(y), y, zRear - d * round(f)];
  const across = [...COLS.slice(1).reverse().map((f) => -f), ...COLS];
  const rowsOf = (zone, y0, y1, n) => Array.from({ length: n + 1 }, (_, i) => { const y = lerp(y0, y1, i / n); return across.map((f) => point(f, y, stand(y, zone))); });
  const wall = (y, a, b) => [across.map((f) => point(f, y, a)), across.map((f) => point(f, y, b))];
  const add = (rows, mat, name = "") => { const q = new THREE.Mesh(sheet(rows, -1), mat); q.name = name; body.add(q); };

  add(rowsOf("foot", yFoot, sill, 6), m.carbon);
  add(wall(sill, stand(sill, "foot"), stand(sill, "bumper")), paint);
  add(rowsOf("bumper", sill, band[0], 12), paint, "bumper");
  add(wall(band[0], stand(band[0], "bumper"), stand(0, "band")), paint);
  add(rowsOf("band", band[0], band[1], 3), lens());
  add(wall(band[1], stand(0, "band"), stand(band[1], "deck")), paint);
  // the deck's edge, up over the last section's top
  const deck = rowsOf("deck", band[1], ySh, 3), hi = stand(ySh, "deck");
  for (const [g, d] of [[0.35, 0.95], [0.7, 0.72], [0.92, 0.36], [1, 0]]) deck.push(across.map((f) => { const x = f * width(ySh); return [x, lerp(ySh, topAt(Math.abs(x)), g), zRear - hi * round(f) * d]; }));
  add(deck, paint, "deck");

  // --- the lamps --------------------------------------------------------------------------------------------------------
  const ym = (band[0] + band[1]) / 2, bh = band[1] - band[0], at = (f, y = ym, off = 0.002) => { const p = point(f, y, stand(y, "band")); return [p[0], p[1], p[2] - off]; };
  const gap = L.exhaust === "high2" ? 0.32 : 0; // (its pipes come out between them)
  const strip = (f0, f1, y0, y1, mat, off) => {
    for (const sx of [-1, 1]) {
      const fs = Array.from({ length: 13 }, (_, i) => sx * lerp(f0, f1, i / 12)), rows = [[y0, off - 0.012], [y0 + (y1 - y0) * 0.18, off], [y1 - (y1 - y0) * 0.18, off], [y1, off - 0.012]].map(([y, o]) => fs.map((f) => at(f, y, o)));
      body.add(new THREE.Mesh(sheet(rows, -sx), mat));
    }
  };
  if (fe && !L.smooth) {
    // four round lamps, each a ring of light round a white reversing lamp
    const r = bh * 0.46;
    for (const f of [-0.86, -0.64, 0.64, 0.86]) {
      for (const [geo, mat, off] of [
        [new THREE.TorusGeometry(r, 0.008, 8, 32), m.rimDark, 0.008],
        [new THREE.TorusGeometry(r * 0.72, 0.0105, 8, 32), m.tail, 0.01],
        [new THREE.CircleGeometry(r * 0.36, 24).rotateY(Math.PI), Math.abs(f) > 0.7 ? m.tail : m.drl, 0.006],
      ]) { const q = new THREE.Mesh(geo, mat); q.position.set(...at(f, ym, off)), body.add(q); }
    }
    strip(0, 0.5, ym - 0.004, ym + 0.004, m.tail, 0.01);
  } else if (L.angular || L.lights === "ypoint") {
    // a field of square lamps thinning toward the middle
    for (const sx of [-1, 1]) for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) {
      const f = 0.95 - i * 0.068 - j * 0.012;
      if (f < gap || (i > 5 && j !== 1)) continue;
      const p = at(sx * f, lerp(band[0], band[1], (j + 0.75) / 3.5), 0.004), q = new THREE.Mesh(new THREE.BoxGeometry(0.044, bh * 0.2, 0.012), m.tail);
      q.position.set(...p), body.add(q);
    }
  } else {
    // one line of light round the whole tail, a second under it at the corners
    strip(gap, 0.985, ym + bh * 0.06, ym + bh * 0.24, m.tail, 0.014);
    strip(0.62, 0.985, ym - bh * 0.3, ym - bh * 0.16, m.tail, 0.012);
    strip(0.5, 0.58, ym - bh * 0.32, ym - bh * 0.1, m.drl, 0.008);
  }

  // --- the plate, the reflectors, a tow eye ---------------------------------------------------------------------------------
  const yp = lerp(sill, band[0], 0.56), zp = zRear - stand(yp, "bumper"), box = (w, h, d, x, y, z, mat, tilt = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); q.position.set(x, y, z), (q.rotation.x = tilt), body.add(q); return q; };
  box(0.5, 0.135, 0.016, 0, yp, zp - 0.004, m.trim), box(0.475, 0.112, 0.008, 0, yp, zp - 0.012, m.plate);
  for (const x of [-0.2, 0.2]) box(0.03, 0.012, 0.014, x, yp + 0.078, zp - 0.012, m.drl);
  for (const f of [-0.8, 0.8]) { const y = sill + 0.045, p = point(f, y, stand(y, "bumper")); box(0.17, 0.018, 0.01, p[0], y, p[2] - 0.001, lens()).rotation.y = Math.sign(f) * -0.12; }
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 20), m.hook);
  eye.position.set(-width(sill) * 0.52, sill - 0.02, zRear - 0.05), (eye.rotation.y = Math.PI / 2), body.add(eye);
  return { at, band, bumper: [sill, band[0]], foot: yFoot, width, plate: [0, yp, zp - 0.0175] };
}
