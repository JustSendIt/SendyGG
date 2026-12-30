// Grandstands for any game's ground: poured steps with their aisles and stairs, molded seats, a rail along the front, a
// roof hung off raked steel frames with its lights and Send's name along its edge. Gathered, then drawn in a few calls.
//   const S = createGrandstands({ tier, night });
//   S.stand({ x, z, y, yaw, len, rows, name })   (yaw: the way the seats look; x, z the middle of the front rail)
//   S.finish(add) → { seats: [[x, y, z, facing], …] for fans.js, mesh: every seat }     (add(geometry, material, { shadow }))
import * as THREE from "three";
import { atOnce } from "./breath.js";
import { acc, canvasTex, instanced, std } from "../racing/build.js";
import { darkSteel, meters, steel, surface } from "../racing/trackside.js";
import { banner, merge, softBox, tube } from "../skiing/dressing.js";

const STEP = 0.9, RISE = 0.46, PITCH = 0.56, AISLE = 9;

/** One molded seat, a scooped pan and back: thousands of them, so only as fine as they are ever seen. */
function seatGeometry(tier) {
  const g = new THREE.PlaneGeometry(0.46, 1, ...[[2, 4], [2, 4], [4, 6], [4, 8]][Math.min(3, tier)]), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i) / 0.23, v = P.getY(i) + 0.5, a = Math.min(1, v / 0.5), b = Math.max(0, (v - 0.5) / 0.5), scoop = 0.035 * (1 - u * u), edge = 0.05 * Math.max(0, 0.12 - v) * 8;
    P.setXYZ(i, u * 0.23 * (1 - 0.18 * b * b), 0.42 - edge - scoop * (1 - b) + 0.42 * b, 0.22 - 0.4 * a - 0.09 * b + scoop * b * -1);
  }
  g.computeVertexNormals();
  return g;
}

export function createGrandstands({ tier = 3, night = 0 } = {}) {
  const A = acc(), roof = acc(), under = acc(), dark = [], pale = [], seats = [], fans = [], lit = [], faces = [], LOOK = ["#1f8f3f", "#f1f3ee", "#c6f000"], m = meters("concrete");
  let blocks = 0; // (each stand its own seats: the ones behind you aren't drawn)
  function stand({ x, z, y = 0, yaw, len, rows = 11, name = "SEND SKATE PARK" }) {
    const from = seats.length;
    const sn = Math.sin(yaw), cs = Math.cos(yaw), V = (a, o, h) => [x + a * cs - o * sn, y + h, z - a * sn - o * cs], half = len / 2, base = 1.05, D = rows * STEP, top = base + rows * RISE;
    const bar = (L, p, q, r, n = 10) => L.push(tube([V(...p), V(...q)], r, 1, n)), quad = (a, b, c, d, w, h) => A.quad(V(...b), V(...a), V(...d), V(...c), [0, 0, w / m, 0, w / m, h / m, 0, h / m]);
    quad([half, 0, 0], [-half, 0, 0], [-half, 0, base], [half, 0, base], len, base);
    for (let r = 0; r < rows; r++) {
      const o = r * STEP, h = base + r * RISE;
      quad([half, o, h], [-half, o, h], [-half, o + STEP, h], [half, o + STEP, h], len, STEP);
      if (r + 1 < rows) quad([half, o + STEP, h], [-half, o + STEP, h], [-half, o + STEP, h + RISE], [half, o + STEP, h + RISE], len, RISE);
      for (const e of [-1, 1]) { const q = [[e * half, o, 0], [e * half, o + STEP, 0], [e * half, o + STEP, h], [e * half, o, h]]; quad(...(e < 0 ? q : [q[1], q[0], q[3], q[2]]), STEP, h); }
      for (let a = -half + 0.5; a < half - 0.4; a += PITCH) {
        const w = (((a + half) % AISLE) + AISLE) % AISLE;
        if (Math.abs(w - AISLE / 2) < 0.75) continue;
        const [X, Y, Z] = V(a, o + 0.45, h);
        seats.push({ x: X, y: Y, z: Z, ry: yaw, color: LOOK[(Math.floor((a + half) / AISLE + 0.5) + (r > rows * 0.55 ? 1 : 0)) % 3] });
        fans.push([X, Y + 0.42, Z, yaw]);
      }
      // the aisle's half steps, their edges painted
      for (let a = -half + AISLE / 2; a < half; a += AISLE) { const [X, Y, Z] = V(a, o + STEP - 0.22, h); if (r + 1 < rows) A.box(X, Y, Z, 1.15, RISE / 2, 0.44, yaw, "#ffffff", m); const [X2, Y2, Z2] = V(a, o + 0.03, h); under.box(X2, Y2, Z2, 1.15, 0.012, 0.06, yaw, "#c6f000"); }
    }
    quad([-half, D, 0], [half, D, 0], [half, D, top + 1.1], [-half, D, top + 1.1], len, top + 1.1);
    quad([half, D - 0.14, top - RISE], [-half, D - 0.14, top - RISE], [-half, D - 0.14, top + 1.1], [half, D - 0.14, top + 1.1], len, 1.5), quad([half, D - 0.14, top + 1.1], [-half, D - 0.14, top + 1.1], [-half, D, top + 1.1], [half, D, top + 1.1], len, 0.14);
    // the front rail and its glass
    for (const h of [base + 0.95]) bar(pale, [-half, 0.06, h], [half, 0.06, h], 0.03);
    for (let a = -half; a <= half + 0.01; a += len / Math.round(len / 2)) bar(pale, [a, 0.06, base], [a, 0.06, base + 0.95], 0.024, 8);
    for (const e of [-1, 1]) { bar(pale, [e * half, 0, base + 0.95], [e * half, D, top + 0.95 - RISE], 0.03); for (let r = 1; r < rows; r += 2) bar(pale, [e * half, r * STEP, base + r * RISE - 0.1], [e * half, r * STEP, base + r * RISE + 0.92], 0.022, 8); }
    // the frames: raked columns at the back, a tapering arm out over the seats, a stay to its tip
    const y1 = top + 3.5, tip = -2.4, n = Math.max(2, Math.round(len / 7));
    for (let k = 0; k <= n; k++) {
      const a = -half + (len * k) / n;
      bar(dark, [a, D + 1.5, 0], [a, D + 0.45, y1 + 1.5], 0.15, 14), bar(dark, [a, D + 0.6, y1 - 0.15], [a, tip, y1 + 0.75], 0.1, 12), bar(dark, [a, D + 0.55, y1 - 1.7], [a, D * 0.42, y1 + 0.28], 0.07), bar(dark, [a, D + 0.45, y1 + 1.5], [a, D * 0.22, y1 + 0.72], 0.035, 8);
    }
    for (let k = 0; k <= 5; k++) { const u = k / 5, o = D + 0.4 + (tip - D - 0.4) * u; bar(dark, [-half - 0.5, o, y1 - 0.08 + 0.83 * u], [half + 0.5, o, y1 - 0.08 + 0.83 * u], 0.055, 8); }
    // the roof: standing seams above, boards below
    const R = (a, u, up) => V(a, D + 0.9 + (tip - 0.3 - D - 0.9) * u, y1 + 0.02 + 0.88 * u + up), L2 = Math.hypot(D + 3.6, 0.88);
    roof.quad(R(half + 0.6, 1, 0.12), R(-half - 0.6, 1, 0.12), R(-half - 0.6, 0, 0.12), R(half + 0.6, 0, 0.12), [0, 0, len, 0, len, L2, 0, L2], "#e6eae4");
    roof.quad(R(-half - 0.6, 1, 0), R(half + 0.6, 1, 0), R(half + 0.6, 0, 0), R(-half - 0.6, 0, 0), [0, 0, len, 0, len, L2, 0, L2], "#cfd6cf");
    for (let a = -half - 0.6; a <= half + 0.6; a += 0.6) roof.quad(R(a + 0.02, 1, 0.17), R(a - 0.02, 1, 0.17), R(a - 0.02, 0, 0.17), R(a + 0.02, 0, 0.17), undefined, "#f4f7f2");
    for (const e of [-1, 1]) roof.quad(...[R(e * (half + 0.6), 0, 0), R(e * (half + 0.6), 1, 0), R(e * (half + 0.6), 1, 0.12), R(e * (half + 0.6), 0, 0.12)], undefined, "#c6f000");
    for (let a = -half + 3; a < half; a += 6) lit.push(softBox(1.5, 0.06, 0.2, 0.02).rotateY(yaw).translate(...R(a, 0.72, -0.12)), softBox(1.5, 0.06, 0.2, 0.02).rotateY(yaw).translate(...R(a, 0.3, -0.12)));
    for (let i = from; i < seats.length; i++) seats[i].block = blocks;
    blocks++;
    // its name along the front
    faces.push({ name, at: V(0, tip - 0.34, y1 + 0.98), yaw, w: len + 1.2 });
  }
  /** finish() a step at a time (breath.js inSteps()). */
  function* finishing(add, keep = (x) => x) {
    if (A.empty) return { seats: [] };
    add(A.geometry(), surface("concrete")), add(under.geometry(), keep(std({ vertexColors: true, roughness: 0.6 })), { shadow: false });
    yield;
    add(roof.geometry(), keep(std({ vertexColors: true, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide, name: "Stand roof" })));
    yield;
    add(merge(dark), darkSteel());
    yield;
    add(merge(pale), steel(), { shadow: tier >= 3 });
    add(merge(lit), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff4dc").multiplyScalar(night > 0.3 ? 4 : 1.1) })), { shadow: false });
    for (const f of faces) {
      yield;
      const n = Math.max(1, Math.round(f.w / 13)), t = keep(banner(f.name, "#0e3b1c", "#c6f000")), M = keep(std({ map: t, roughness: 0.55, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: night > 0.3 ? 0.75 : 0.04 }));
      for (let k = 0; k < n; k++) { const a = ((k + 0.5) / n - 0.5) * f.w; add(new THREE.PlaneGeometry(f.w / n, 0.95).rotateY(f.yaw).translate(f.at[0] + a * Math.cos(f.yaw), f.at[1], f.at[2] - a * Math.sin(f.yaw)), M, { shadow: false }); }
    }
    const S = new THREE.Group(), seat = keep(seatGeometry(tier)), M = keep(std({ roughness: 0.38, side: THREE.DoubleSide, name: "Seats" }));
    for (let b = 0; b < blocks; b++) { yield; const m = instanced(seat, M, seats.filter((q) => q.block === b), { shadow: tier >= 3 }); m.computeBoundingSphere(), S.add(m); }
    return { seats: fans, mesh: S };
  }
  return { stand, finishing, finish: (add, keep) => atOnce(finishing(add, keep)) };
}
