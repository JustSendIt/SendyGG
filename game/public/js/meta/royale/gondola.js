// The glass hall under Send Royale's rocket (craft3d.js buildRocket hangs it there; cabin.js runs it): where everyone
// rides to the island, standing on a floor of glass with the world under it. It is one model, seen from inside on the way
// and from below once you've jumped.
//
//   gondola(D, { low })             its solid parts, into a dresser (poi-dress.js)
//   glassOf({ low })                its panes: one mesh, clear when you look through them, catching the light at a slant
//   hatchOf({ low })                → { group, set(k) }   the way out: two half-moons of glass that slide into its ring, 0 … 1
//   G                               its measures, in the ship's own frame (nose along +z, y from the rocket's middle)
import * as THREE from "three";
import { DROP } from "./rules.js";
import { surf, words } from "./poi-dress.js";

const PI = Math.PI, WHITE = "#eeebe3", GOLD = "#e2b65a", LIME = "#c6f000", GREEN = "#137a35", SEAT = "#1f6b3a";
const F = DROP.deckY;
export const G = {
  floor: F, waist: F + 1.9, top: F + 4.5, // m: its three rims, one over the other
  half: [4.2, 4.9, 4.5], tip: [14.2, 15.3, 14.5], // m: how wide it is at each, and how far its nose reaches
  back: -9, nose: 9, // where it's straight, from the bulkhead to where the nose begins to round
  hatch: { x: 0, z: 5, r: 1.2 },
  you: { x: 1.6, z: 2.7 }, // (to port, so the lens past your shoulder hangs over the middle of the glass)
  // where the others stand, looking out: [x, z, the way they face]
  // (four along the nose, off what you look at; four behind you)
  crew: [[-3.3, 8.3, -0.9], [3.35, 7.4, 1.1], [-2.1, 11.6, -0.4], [-3.4, -2.8, -1.4], [2, 12, 0.4], [3.35, -3.6, 1.5], [-2.4, -5.4, -2.2], [2.5, -6.6, 2.6]],
};

/** A rim's line from the bulkhead's port corner round the nose to its starboard one: u 0 … 1 → [x, z]. half, tip: its size. */
export function rim(u, half, tip) {
  const L = G.nose - G.back, R = (PI / 2) * Math.sqrt((half * half + (tip - G.nose) ** 2) / 2) * 2, all = 2 * L + R, s = u * all;
  if (s <= L) return [-half, G.back + s];
  if (s >= L + R) return [half, G.nose - (s - L - R)];
  const a = ((s - L) / R) * PI;
  return [-half * Math.cos(a), G.nose + (tip - G.nose) * Math.sin(a)];
}
const at = (k, u, dy = 0, inset = 0) => { const [x, z] = rim(u, G.half[k] - inset, G.tip[k] - inset); return [x, [G.floor, G.waist, G.top][k] + dy, z]; };
/** The widest you may stand (or a lens may hang) at height y over the floor, `inset` m off the glass. */
export const wide = (y, inset = 0.35) => { const k = Math.max(0, Math.min(1, y / 1.9)), j = Math.max(0, Math.min(1, (y - 1.9) / 2.6)); return (y < 1.9 ? G.half[0] + (G.half[1] - G.half[0]) * k : G.half[1] + (G.half[2] - G.half[1]) * j) - inset; };
const plan = (k, n, grow = 0) => { const s = new THREE.Shape(); for (let i = 0; i <= n; i++) { const [x, z] = rim(i / n, G.half[k] + grow, G.tip[k] + grow); i ? s.lineTo(x, z) : s.moveTo(x, z); } return s; };
/** A plan laid flat at y, facing up or down. */
const lay = (shape, y, up) => { const g = new THREE.ShapeGeometry(shape, 28).rotateX(up ? -PI / 2 : PI / 2); if (up) g.scale(1, 1, -1), flip(g); return g.translate(0, y, 0); };
function flip(g) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const a = I[i]; (I[i] = I[i + 1]), (I[i + 1] = a); } g.computeVertexNormals(); }

export function gondola(D, { low = false } = {}) {
  const n = low ? 40 : 88, line = (k, dy, inset = 0, m = n) => Array.from({ length: m + 1 }, (_, i) => at(k, i / m, dy, inset));
  const run = (fin, color, k, r, o = {}) => D.tube(fin, color, line(k, o.dy ?? 0, o.inset ?? 0), r, { sides: low ? 6 : 10, n: n * 2 });
  // its rims: a white sill at the floor, a gold one at the waist, a deep white one under the roof with the light in it
  run("painted", WHITE, 0, 0.13, { dy: -0.06 }), run("gold", GOLD, 0, 0.035, { dy: 0.09, inset: 0.05 });
  run("painted", WHITE, 1, 0.075), run("gold", GOLD, 1, 0.03, { inset: 0.075 });
  // a band of hull round the glass floor, so it reads as the window it is: white, a gold lip, a line of light in it
  const band = (r0, r1) => { const o = plan(0, n), i = Array.from({ length: n + 1 }, (_, j) => new THREE.Vector2(...rim(j / n, G.half[0] - r1, G.tip[0] - r1)).setY(Math.max(G.back + r1, rim(j / n, G.half[0] - r1, G.tip[0] - r1)[1]))); o.holes.push(new THREE.Path(i.reverse())); return o; };
  D.put("painted", WHITE, lay(band(0, 0.42), F + 0.025, true), null, null, { y0: -99 }), D.put("painted", "#cfccc2", lay(band(0, 0.42), F - 0.03, false), null, null, { y0: -99 });
  run("gold", GOLD, 0, 0.022, { dy: 0.03, inset: 0.42 }), run("glow", LIME, 0, 0.016, { dy: 0.03, inset: 0.27 });
  run("painted", WHITE, 2, 0.17, { dy: 0.02 }), run("glow", LIME, 2, 0.028, { dy: -0.17, inset: 0.1 });
  // its ribs, floor to roof, round the glass
  const ribs = low ? 11 : 15;
  for (let i = 0; i <= ribs; i++) {
    const u = i / ribs, P = [at(0, u), at(1, u), at(2, u)], mid = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t), bow = [P[0], mid(P[0], P[1], 0.55), P[1], mid(P[1], P[2], 0.5), P[2]];
    D.tube("painted", WHITE, bow, 0.085, { sides: low ? 6 : 8, n: 14 });
    if (!low) D.ball("gold", GOLD, P[1], 0.1, { seg: 10 });
  }
  // under the glass: a few slim beams behind you, and nothing in front of you but the hatch's ring
  const beam = (a, b, r = 0.045) => D.tube("painted", WHITE, [a, b], r, { sides: 6, n: 1, straight: true });
  for (const z of [-6.4, -4.4, -2.4]) beam([-G.half[0], F - 0.07, z], [G.half[0], F - 0.07, z]);
  for (const s of [-1, 1]) beam([s * 2.3, F - 0.07, G.back], [s * 2.3, F - 0.07, -2.4]);
  const H = G.hatch, ring = (r, y, m = 48) => Array.from({ length: m }, (_, i) => [H.x + Math.cos((i / m) * PI * 2) * r, y, H.z + Math.sin((i / m) * PI * 2) * r]);
  D.tube("gold", GOLD, ring(H.r + 0.05, F - 0.01), 0.055, { closed: true, sides: 8, n: 72 });
  // a rail to hold: gold, waist high, just inside the glass
  const hold = Array.from({ length: n + 1 }, (_, i) => { const [x, z] = rim(0.03 + (0.94 * i) / n, G.half[0] - 0.12, G.tip[0] - 0.12); return [x, F + 1.02, z]; });
  D.tube("gold", GOLD, hold, 0.034, { sides: low ? 6 : 8, n: n * 2 });
  for (let i = 0; i <= ribs; i++) { const [x, z] = rim(0.03 + (0.94 * i) / ribs, G.half[0] - 0.12, G.tip[0] - 0.12), [x0, , z0] = at(0, 0.03 + (0.94 * i) / ribs); D.tube("metal", "#c9ced6", [[x0, F, z0], [x, F + 1.02, z]], 0.018, { sides: 5, n: 1, straight: true }); }
  // the helm: a desk each side of the nose, its screens lit, off the glass you look down through
  for (const s of [-1, 1]) {
    const span = low ? 5 : 9, up = (at2, n, m) => surf(D, at2.fin, at2.color, s > 0 ? at2.f : (u, v) => at2.f(1 - u, v), n, m), on = (i, r, y) => { const a = (0.2 + 0.2 * (i / span)) * PI; return [s * Math.cos(a) * (G.half[0] - r), F + y, G.nose + Math.sin(a) * (G.tip[0] - G.nose - r)]; };
    up({ fin: "painted", color: WHITE, f: (u, v) => on(u * span, [0.1, 0.16, 0.95, 1.02, 0.9, 0.5][Math.round(v * 5)], [0.55, 1.16, 0.98, 0.9, 0.74, 0.55][Math.round(v * 5)]) }, span * 2, 5);
    D.tube("gold", GOLD, Array.from({ length: span + 1 }, (_, i) => on(i, 1.0, 0.95)), 0.026, { sides: 6, n: span * 2 });
    for (let i = 0; i < 3; i++) { // (screens let into its top)
      const a = 0.3 + i * 3, c = [on(((a + 0.25) / 9) * span, 0.3, 1.145), on(((a + 2.25) / 9) * span, 0.3, 1.145), on(((a + 2.25) / 9) * span, 0.86, 1.015), on(((a + 0.25) / 9) * span, 0.86, 1.015)], line2 = (q, y) => { const m = (e, f, t) => e.map((w, j) => w + (f[j] - w) * t); return [m(m(c[0], c[3], y), m(c[1], c[2], y), 0.06), m(m(c[0], c[3], y), m(c[1], c[2], y), q)]; };
      up({ fin: "painted", color: "#0d1a14", f: (u, v) => { const t = c[0].map((w, j) => w + (c[1][j] - w) * u), b = c[3].map((w, j) => w + (c[2][j] - w) * u); return t.map((w, j) => w + (b[j] - w) * v); } }, 4, 1);
      for (let k = 0; k < (low ? 3 : 5); k++) D.tube("glow", [LIME, "#8fd8ff", GOLD][(i + k) % 3], line2([0.9, 0.55, 0.75, 0.35, 0.8][(k + i) % 5], 0.16 + k * (low ? 0.32 : 0.17)).map(([x, y, z]) => [x, y + 0.012, z]), 0.011, { sides: 4, n: 1, straight: true });
    }
    D.ball("glow", s > 0 ? LIME : GOLD, on(span * 0.02, 0.5, 1.12), 0.04, { seg: 8 }), D.ball("glow", s > 0 ? "#8fd8ff" : LIME, on(span * 0.98, 0.5, 1.12), 0.04, { seg: 8 });
  }
  // the roof: white panels, a long warm light down the middle, two lime ones, a gold ring over the hatch
  D.put("painted", WHITE, lay(plan(2, n), G.top, false), null, null, { y0: -99 });
  D.box("glow", "#fff1d2", [0, G.top - 0.05, 0.5], [0.42, 0.06, 15], { r: 0.03, seg: 1 }), D.box("gold", GOLD, [0, G.top - 0.02, 0.5], [0.62, 0.06, 15.2], { r: 0.03, seg: 1 });
  for (const s of [-1, 1]) D.box("glow", LIME, [s * 2.5, G.top - 0.03, 0], [0.05, 0.05, 16.5], { r: 0.02, seg: 1 });
  for (let z = -7.5; z <= 9; z += 1.5) D.box("painted", "#d3d0c6", [0, G.top - 0.02, z], [8.6, 0.045, 0.06], { r: 0.015, seg: 1 });
  // the bulkhead behind you: the ship's door, its porthole, the name, a light each side; gliders racked by it
  const wall = (z, y1, half, dz) => D.cut("painted", WHITE, [0, 0, z], [[-G.half[0], F - 0.1], [G.half[0], F - 0.1], [G.half[1], G.waist], [half, y1], [-half, y1], [-G.half[1], G.waist]], dz, { bevel: 0.03 });
  wall(G.back - 0.3, G.top + 0.1, G.half[2], 0.3);
  D.box("gold", GOLD, [0, F + 1.35, G.back + 0.03], [1.9, 2.75, 0.1], { r: 0.05 }), D.box("painted", GREEN, [0, F + 1.33, G.back + 0.08], [1.66, 2.55, 0.1], { r: 0.08, seg: 3 });
  D.turn("gold", GOLD, [0, F + 1.95, G.back + 0.12], [[0.36, 0], [0.36, 0.05], [0.3, 0.07], [0.27, 0.05], [0.27, 0]], { rot: [PI / 2, 0, 0], seg: 28 }), D.turn("glow", "#ffdf9c", [0, F + 1.95, G.back + 0.13], [[0.27, 0], [0.24, 0.012], [0, 0.014]], { rot: [PI / 2, 0, 0], seg: 24 });
  D.sign([0, F + 3.35, G.back + 0.05], [4.6, 0.95], words("SEND IT!", { fg: GREEN }), { px: 1024 });
  for (const s of [-1, 1]) {
    D.box("glow", LIME, [s * 1.12, F + 1.4, G.back + 0.06], [0.05, 2.3, 0.04], { r: 0.02, seg: 1 });
    for (let k = 0; k < 4; k++) { // the gliders, rolled in their straps
      const x = s * (1.75 + k * 0.52), c = [LIME, "#f6f3ea", GREEN, "#f6f3ea"][k];
      D.turn("cloth", c, [x, F + 0.62, G.back + 0.28], [[0, 0], [0.12, 0.02], [0.17, 0.12], [0.175, 1.5], [0.12, 1.66], [0, 1.68]], { seg: low ? 10 : 18 });
      for (const y of [0.95, 1.5, 2]) D.turn("gold", GOLD, [x, F + y, G.back + 0.28], [[0.172, 0], [0.19, 0.015], [0.19, 0.065], [0.172, 0.08]], { seg: low ? 10 : 18 });
    }
    D.box("metal", "#8b9198", [s * 2.5, F + 0.55, G.back + 0.26], [2.2, 0.06, 0.42], { r: 0.02 }), D.box("metal", "#8b9198", [s * 2.5, F + 2.42, G.back + 0.2], [2.2, 0.06, 0.3], { r: 0.02 });
    // a bench along each side at the back, on gold feet
    D.box("cloth", SEAT, [s * 3.45, F + 0.5, -6.4], [0.62, 0.16, 3.6], { r: 0.07, seg: 3 }), D.box("painted", WHITE, [s * 3.45, F + 0.39, -6.4], [0.66, 0.08, 3.7], { r: 0.03 });
    for (const z of [-7.9, -6.4, -4.9]) D.tube("gold", GOLD, [[s * 3.45, F, z], [s * 3.45, F + 0.36, z]], 0.035, { straight: true, n: 1, sides: 7 });
  }
  // outside: it is faired up into the hull
  const skirt = (v) => 4.5 + 1.05 * v, up = G.top + 0.05, m = low ? 40 : 72;
  surf(D, "painted", WHITE, (u, v) => { const [x, z] = rim(u, skirt(v), G.tip[2] + 2.4 * v); return [x, up + (v < 0.5 ? 1.9 * v : 0.95 + 2.7 * (v - 0.5) * 1.35), z]; }, m, 4);
  D.tube("painted", GREEN, Array.from({ length: n + 1 }, (_, i) => { const [x, z] = rim(i / n, skirt(0.3) + 0.03, G.tip[2] + 0.75); return [x, up + 0.57, z]; }), 0.09, { sides: 6, n: n * 2 });
  D.cut("painted", WHITE, [0, 0, G.back - 0.3], [[-4.5, G.top], [4.5, G.top], [5.5, -3.2], [5.3, -2], [-5.3, -2], [-5.5, -3.2]], 0.3, { bevel: 0.03 });
}

let pane = null;
/** Glass you see the world through: nothing of it head on, a cool sheen as it turns away from you. */
const clear = () => (pane ??= new THREE.ShaderMaterial({
  name: "royale-pane", transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  vertexShader: "varying vec3 vN, vV; varying vec3 vP; void main() { vP = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vV = -p.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * p; }",
  fragmentShader: `varying vec3 vN, vV; varying vec3 vP;
    void main() {
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 4.0), s = smoothstep(0.985, 1.0, sin(vP.z * 0.55 + vP.x * 0.8 + vP.y * 1.3)) * 0.05 * smoothstep(0.05, 0.4, f + 0.12);
      gl_FragColor = vec4(vec3(0.74, 0.88, 1.0) * (0.9 + f), 0.008 + 0.3 * f + s);
    }`,
}));

export function glassOf({ low = false } = {}) {
  const n = low ? 36 : 72, P = [], I = [], H = G.hatch;
  for (let i = 0; i <= n; i++) for (let k = 0; k < 3; k++) P.push(...at(k, i / n));
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 3; I.push(a, a + 1, b, b, a + 1, b + 1); }
  const wall = new THREE.BufferGeometry();
  wall.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)), wall.setIndex(I), wall.computeVertexNormals();
  const s = plan(0, n), hole = new THREE.Path();
  hole.absarc(H.x, H.z, H.r, 0, PI * 2, true), s.holes.push(hole);
  const floor = lay(s, F, true), g = new THREE.Group();
  g.name = "royale-glass";
  for (const q of [wall, floor]) { const m = new THREE.Mesh(q, clear()); (m.renderOrder = 3), g.add(m); }
  return g;
}

export function hatchOf({ low = false } = {}) {
  const H = G.hatch, group = new THREE.Group(), halves = [], m = low ? 14 : 26;
  const gold = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.24, metalness: 1, name: "royale-hatch" }), glow = new THREE.MeshBasicMaterial({ color: LIME, toneMapped: false, name: "royale-hatch-light" });
  for (const s of [-1, 1]) {
    const half = new THREE.Group(), arc = Array.from({ length: m + 1 }, (_, i) => { const a = -PI / 2 + (i / m) * PI; return new THREE.Vector3(s * Math.cos(a) * (H.r - 0.05), 0, Math.sin(a) * (H.r - 0.05)); });
    const path = new THREE.CurvePath(); for (let i = 0; i < m; i++) path.add(new THREE.LineCurve3(arc[i], arc[i + 1])); path.add(new THREE.LineCurve3(arc[m], arc[0]));
    const disc = new THREE.Shape(); arc.forEach((p, i) => (i ? disc.lineTo(p.x, p.z) : disc.moveTo(p.x, p.z)));
    const pane2 = new THREE.Mesh(new THREE.ShapeGeometry(disc).rotateX(PI / 2), clear()); pane2.renderOrder = 3;
    half.add(new THREE.Mesh(new THREE.TubeGeometry(path, m * 2, 0.026, 6, false), gold), pane2);
    half.position.set(H.x, F, H.z), halves.push(half), group.add(half);
  }
  const light = new THREE.Mesh(new THREE.TorusGeometry(H.r + 0.12, 0.022, 6, low ? 32 : 64).rotateX(PI / 2), glow);
  light.position.set(H.x, F + 0.03, H.z), group.add(light);
  group.name = "royale-hatch";
  const RED = new THREE.Color("#ff8a3a"), GO = new THREE.Color(LIME);
  return {
    group,
    /** k: how far open; t: the clock, for the light's beat while it's open. */
    set(k, t = 0) {
      const e = k * k * (3 - 2 * k);
      halves.forEach((h, i) => { (h.scale.x = Math.max(0.001, 1 - e)), (h.position.x = H.x + (i ? 1 : -1) * e * (H.r - 0.05)), (h.visible = e < 0.995); }); // (each slides into the ring)
      glow.color.copy(RED).lerp(GO, k).multiplyScalar(1.1 + (k > 0.5 ? 0.7 + 0.5 * Math.sin(t * 5) : 0));
    },
  };
}
