// A floodlight tower for any game's ground: a lattice mast on its footing, two rows of lamps in their hoods.
//   floodTower(27) → { frame, lamps }: painted geometries round the origin, looking along +z, lamps tipped down.
import * as THREE from "three";
import { paintGeo } from "../racing/build.js";
import { softBox, tube } from "../skiing/dressing.js";

export function floodTower(H = 27, { cols = 6, wide = 0.95 } = {}) {
  const frame = [], lamps = [], w = (y) => wide - ((wide - 0.35) * y) / H, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], PALE = "#8f989e", DARK = "#59636a";
  const rod = (a, b, r, sides = 10) => frame.push(paintGeo(tube([a, b], r, 1, sides), PALE)), block = (bw, bh, bd, y, z, c) => frame.push(paintGeo(softBox(bw, bh, bd, Math.min(0.02, bh / 3)).translate(0, y + bh / 2, z), c));
  for (const [i, k] of C) rod([i * w(0), 0, k * w(0)], [i * w(H), H, k * w(H)], 0.055);
  for (let y = 0; y < H - 1; y += 2.2) C.forEach(([i, k], e) => {
    const [i2, k2] = C[(e + 1) % 4], y2 = Math.min(H, y + 2.2);
    rod([i * w(y), y, k * w(y)], [i2 * w(y2), y2, k2 * w(y2)], 0.024, 6), rod([i * w(y2), y2, k * w(y2)], [i2 * w(y2), y2, k2 * w(y2)], 0.024, 6);
  });
  const span = cols * 0.9;
  block(span, 0.12, 0.12, H - 0.1, 0.45, DARK), block(span, 0.12, 0.12, H + 1.35, 0.3, DARK), block(wide * 2 + 0.7, 0.5, wide * 2 + 0.7, 0, 0, "#9a978f");
  for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) {
    const x = (c - (cols - 1) / 2) * 0.9, y = H + 0.25 + r * 1.05, z = 0.62 - r * 0.15;
    frame.push(paintGeo(new THREE.CylinderGeometry(0.38, 0.26, 0.34, 20).rotateX(Math.PI / 2 + 0.5).translate(x, y, z), "#2b3034"));
    lamps.push(paintGeo(new THREE.CircleGeometry(0.34, 20).rotateX(0.5).translate(x, y - 0.09, z + 0.17), "#fff6e2"));
  }
  return { frame, lamps };
}
