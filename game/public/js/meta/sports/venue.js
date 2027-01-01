// A sport's own page: its stadium built in full (UNIVERSE.md §4 "Send Sports"). The Universe draws every stadium at once
// and keeps each simple (scene.js); here there is only one, so it is the real thing on the same plan (stadiums.js):
//   stands   poured concrete steps, a moulded seat for everyone, stairs with lit nosings, a packed house (fans.js)
//   roof     a membrane canopy on trusses with its light rig along the edge (open grounds), or a hall's truss roof
//   ground   real turf (mown stripes that change with where you look from, blades up close), boards, ice or court
//   edge     LED boards round the field, goals with nets that catch the ball (goalnet.js), corner flags
//   const V = await createVenue({ stadium, sport, renderer, size });   V.update(dt, camera, { ball })   V.cheer(k)   V.size(n)   await V.ready
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAINT, coreSamples } from "./scene.js";
import { hillMesh } from "./diamond-draw.js";
import { inGate, inPorch, standsTop, toWorld } from "./stadiums.js";
import { fanColors } from "../folk.js";
import { PAL } from "../mats.js";
import { createFans } from "./fans.js";
import { createGates, gapsOf } from "./gatehouse.js";
import { hallSteps } from "./hall.js";
import { wareSteps } from "./courtware.js";
import { inSteps, onto } from "../../engine/breath.js";
import { createGoal } from "./goalnet.js";
import { field as soccerField } from "./rules/soccer.js";
import { lightChip } from "../../vr/see.js";

const SEAT = 0.68; // m between fans
const OPEN = { soccer: { canopy: 1, boards: [37.6, 57.2] }, football: { canopy: 1, boards: [33.5, 57.6] }, slugger: { canopy: 0 }, tennis: { canopy: 0, boards: [9.4, 18.4] }, volley: { canopy: 0, boards: [8.4, 12.9] }, putt: { canopy: 0 } };
const TURF = new Set(["soccer", "football", "slugger", "putt"]);
const loader = new THREE.TextureLoader();
function scan(id, kind) {
  const t = loader.load(`/img/arena/${id}_${kind}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (kind === "c") t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const NOISE = `float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n21(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`;
/** Adds code after a material's shader chunks (vert, frag: { chunk: code }), with `pars` in both. */
function patch(m, key, { uniforms = {}, vpars = "", fpars = "", vert = {}, frag = {} }) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${vpars}`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${fpars}`);
    for (const [at, code] of Object.entries(vert)) sh.vertexShader = sh.vertexShader.replace(`#include <${at}>`, `#include <${at}>\n${code}`);
    for (const [at, code] of Object.entries(frag)) sh.fragmentShader = sh.fragmentShader.replace(`#include <${at}>`, `#include <${at}>\n${code}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// --- the plan: rounds of the bowl ------------------------------------------------------------------------------------
/** The bowl's rounds: at(f, d) the point d metres into the stands at place f (0 … n, round the ground), its way out too. */
function roundsOf(st, per) {
  const b = st.bowl, S = coreSamples(b, per), n = S.length;
  const at = (f, d) => {
    const i = Math.floor(f), k = f - i, a = S[((i % n) + n) % n], c = S[(i + 1) % n], nx = a[2] + (c[2] - a[2]) * k, nz = a[3] + (c[3] - a[3]) * k, l = Math.hypot(nx, nz) || 1;
    return [a[0] + (c[0] - a[0]) * k + (nx / l) * (b.rc + d), a[1] + (c[1] - a[1]) * k + (nz / l) * (b.rc + d), nx / l, nz / l];
  };
  const open = (f, d) => {
    const [x, z] = at(f, d);
    return !inGate(b, x, z) && !(b.seats === "back" && z > 0) && !inPorch(b, x, z, d);
  };
  return { b, n, at, open };
}
/**
 * Sweeps a section (points [d, y], and v for each) along places f0 … f1 of the bowl at depth d0 into `out`; each
 * point's uv is (metres along, metres over the section). `cut(f)`: leave this stretch out.
 */
function sweep(out, R, section, { f0 = 0, f1 = R.n, d0 = 0, y0 = 0, cut = null, u0 = 0, flip = false }) {
  const m = section.length, fs = [f0];
  for (let i = Math.floor(f0) + 1; i < f1; i++) fs.push(i);
  fs.push(f1);
  let u = u0, last = null, prev = -1;
  const len = [0];
  for (let j = 1; j < m; j++) len.push(len[j - 1] + Math.hypot(section[j][0] - section[j - 1][0], section[j][1] - section[j - 1][1]));
  for (const [q, f] of fs.entries()) {
    const mid = R.at(f, d0);
    if (last) u += Math.hypot(mid[0] - last[0], mid[1] - last[1]);
    const base = out.pos.length / 3;
    for (let j = 0; j < m; j++) {
      const [d, y] = section[j], p = R.at(f, d0 + d);
      out.pos.push(p[0], y0 + y, p[1]), out.uv.push(u, len[j]);
      if (out.col) out.col.push(...(section[j][2] ?? [1, 1, 1]));
    }
    if (prev >= 0 && !(cut && cut((fs[q - 1] + f) / 2)))
      for (let j = 0; j + 1 < m; j++) {
        const a = prev + j, c = base + j;
        flip ? out.idx.push(a, a + 1, c, c, a + 1, c + 1) : out.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    (last = mid), (prev = base);
  }
  return u;
}
const bag = (col = false) => ({ pos: [], uv: [], idx: [], ...(col ? { col: [] } : {}) });
function meshOf(o, mat, { smooth = true } = {}) {
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(o.pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(o.uv, 2));
  if (o.col) g.setAttribute("color", new THREE.Float32BufferAttribute(o.col, 3));
  g.setIndex(o.idx);
  if (!smooth) g = g.toNonIndexed();
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

// --- the stands -----------------------------------------------------------------------------------------------------
const PER = (coarse) => (coarse ? 10 : 18);
/** Where the stairs go: about every 13 m round the front (places round the ground, as R.at's f). */
function stairsOf(R) {
  const { b } = R;
  let round = 0;
  const along = [0];
  for (let i = 0; i < R.n; i++) {
    const a = R.at(i, b.depth * 0.4), c = R.at(i + 1, b.depth * 0.4);
    along.push((round += Math.hypot(c[0] - a[0], c[1] - a[1])));
  }
  const count = Math.max(6, Math.round(round / 13)), stairs = [];
  for (let k = 0; k < count; k++) {
    const want = ((k + 0.5) / count) * round;
    let i = 0;
    while (along[i + 1] < want) i++;
    stairs.push(i + (want - along[i]) / (along[i + 1] - along[i] || 1));
  }
  return stairs;
}
/**
 * A place on the stairs among the crowd, `row` rows up: the one nearest to that bearing from the middle of the ground (rad,
 * from its +z toward +x), in the world: { x, y (the step you stand on), z }.
 */
export function onStairs(st, bearing, row = 4) {
  const R = roundsOf(st, PER(lightChip())), d = (row - 0.5) * st.bowl.step;
  let best = null;
  for (const f of stairsOf(R)) {
    if (!R.open(f, d)) continue;
    const [lx, lz] = R.at(f, d), a = Math.atan2(lx, lz) - bearing, off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (!best || off < best.off) best = { off, lx, lz };
  }
  const [x, z] = toWorld(st, best.lx, best.lz);
  return { x, y: row * st.bowl.rise, z };
}
function* standsOf(st, { coarse }) {
  const g = new THREE.Group(), R = roundsOf(st, PER(coarse)), { b } = R, tiers = Math.ceil(b.depth / b.step), top = standsTop(st), look = st.look;
  const stairs = stairsOf(R), count = stairs.length;
  // --- the concrete: a step a row, its nose rounded off, cut at the gates (their sides closed) ---
  const con = bag();
  for (let k = 0; k < tiers; k++) {
    const d0 = k * b.step, y = (k + 1) * b.rise, cut = (f) => !R.open(f, d0 + b.step / 2);
    sweep(con, R, [[0, y - b.rise - 0.02], [0, y - 0.03], [0.012, y - 0.008], [0.04, y], [b.step + 0.01, y]], { d0, cut });
    yield;
  }
  const conMat = new THREE.MeshStandardMaterial({ map: scan("Concrete034", "c"), normalMap: scan("Concrete034", "n"), roughness: 0.88, color: "#b9beb6" });
  for (const t of [conMat.map, conMat.normalMap]) t.repeat.set(1 / 3.2, 1 / 3.2);
  g.add(meshOf(con, conMat, { smooth: false }));
  yield;
  // the gates' sides
  const sides = bag();
  for (let i = 0; i < R.n; i++)
    for (const [f, s] of [[i, 1], [i + 1, -1]]) {
      if (!R.open(i + 0.5, b.depth / 2) || R.open(f - s * 0.5, b.depth / 2)) continue;
      for (let k = 0; k < tiers; k++) {
        const p = R.at(f, k * b.step), q = R.at(f, (k + 1) * b.step), y = (k + 1) * b.rise, at = sides.pos.length / 3;
        sides.pos.push(p[0], 0, p[1], q[0], 0, q[1], q[0], y, q[1], p[0], y, p[1]);
        sides.uv.push(k * b.step, 0, (k + 1) * b.step, 0, (k + 1) * b.step, y, k * b.step, y);
        sides.idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
      }
    }
  yield;
  if (sides.idx.length) g.add(meshOf(sides, new THREE.MeshStandardMaterial({ map: conMat.map, color: "#8d938a", roughness: 0.9, side: THREE.DoubleSide }), { smooth: false }));

  // --- the seats: a moulded row between two stairs, cut into seats in the shader; and a place for each fan ---
  const seats = bag(), fans = [], steps = [], half = 0.62;
  const shell = coarse ? [[0.4, 0.4], [0.74, 0.37], [0.86, 0.78], [0.9, 0.6]] : [[0.38, 0.34], [0.375, 0.39], [0.42, 0.41], [0.62, 0.375], [0.735, 0.385], [0.785, 0.47], [0.845, 0.76], [0.865, 0.79], [0.885, 0.77], [0.865, 0.6]];
  for (let k = 0; k < tiers; k++) {
    const d0 = k * b.step, y = (k + 1) * b.rise, last = k === tiers - 1;
    for (const [q, f] of stairs.entries()) {
      yield;
      if (R.open(f, d0 + 0.4)) steps.push([f, d0, y]);
      const f1 = stairs[(q + 1) % count] + (q + 1 === count ? R.n : 0);
      // (the stretch's own length at this row, so its seats are centred in it)
      const pts = [f];
      for (let i = Math.floor(f) + 1; i < f1; i++) pts.push(i);
      pts.push(f1);
      const L = [0];
      for (let i = 1; i < pts.length; i++) {
        const a = R.at(pts[i - 1], d0 + 0.6), c = R.at(pts[i], d0 + 0.6);
        L.push(L[i - 1] + Math.hypot(c[0] - a[0], c[1] - a[1]));
      }
      const total = L.at(-1), num = Math.floor((total - 2 * half) / SEAT);
      if (num < 1) continue;
      const pad = (total - num * SEAT) / 2, place = (u) => {
        let i = 1;
        while (i < L.length - 1 && L[i] < u) i++;
        return pts[i - 1] + ((u - L[i - 1]) / (L[i] - L[i - 1] || 1)) * (pts[i] - pts[i - 1]);
      };
      if (!last) sweep(seats, R, shell, { f0: place(pad), f1: place(total - pad), d0, y0: y, cut: (e) => !R.open(e, d0 + 0.6), flip: false });
      for (let s = 0; s < num; s++) {
        const e = place(pad + (s + 0.5) * SEAT);
        if (last || !R.open(e, d0 + 0.6) || !R.open(e, d0 + 0.1)) continue;
        const p = R.at(e, d0 + 0.4);
        fans.push([p[0], y, p[1], Math.atan2(-p[2], -p[3])]);
      }
    }
  }
  const seatMat = patch(new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.42, clearcoat: 0.25, side: THREE.DoubleSide, alphaToCoverage: true }), "venueSeat1", {
    uniforms: { uA: { value: new THREE.Color("#0f7a35") }, uB: { value: new THREE.Color(look.trim) } },
    vpars: "varying vec2 vU; varying vec3 vL;",
    fpars: `varying vec2 vU; varying vec3 vL; uniform vec3 uA, uB;\n${NOISE}`,
    vert: { begin_vertex: "vU = uv; vL = position;" },
    frag: {
      color_fragment: `
      float cell = vU.x / ${SEAT}, e = 0.5 - abs(fract(cell) - 0.5), w = fwidth(cell), back = smoothstep(0.55, 0.8, vU.y);
      // the gap between two seats, the back's corners rounded, a slot for the hand
      float gap = 0.055 + 0.1 * smoothstep(0.72, 0.84, vU.y) * smoothstep(0.98, 0.84, vU.y), a = clamp((e - gap) / max(w, 1e-4) + 0.5, 0.0, 1.0);
      if (w > 0.6) a = 1.0;
      if (a < 0.05) discard;
      diffuseColor.a = a;
      // blocks of green, and a lime one now and then: the ground's colours round the bowl
      float blk = floor(atan(vL.z, vL.x) * 5.2), pick = h21(vec2(blk, 3.0));
      diffuseColor.rgb = mix(uA, uB, step(0.72, pick)) * (0.82 + 0.3 * h21(vec2(floor(cell), floor(vL.y * 2.0))));
      diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(0.02, 0.4, vU.y);`,
    },
  });
  yield;
  if (seats.idx.length) g.add(meshOf(seats, seatMat));
  yield;

  // --- the stairs: two half-steps a row, their edges marked ---
  const stair = new THREE.BoxGeometry(1.1, b.rise / 2, b.step * 0.5), nose = new THREE.BoxGeometry(1.1, 0.02, 0.05);
  const box = new THREE.InstancedMesh(stair, new THREE.MeshStandardMaterial({ color: "#a9afa6", roughness: 0.85 }), steps.length), edge = new THREE.InstancedMesh(nose, new THREE.MeshStandardMaterial({ color: look.trim, emissive: look.trim, emissiveIntensity: 0.45, roughness: 0.6 }), steps.length * 2);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
  steps.forEach(([f, d0, y], i) => {
    const p = R.at(f, d0 - b.step * 0.25);
    Q.setFromAxisAngle(UP, Math.atan2(p[2], p[3]));
    box.setMatrixAt(i, M.compose(P.set(p[0], y - b.rise * 0.75, p[1]), Q, ONE));
    const a = R.at(f, d0 - b.step * 0.48), c = R.at(f, d0 + 0.025);
    edge.setMatrixAt(i * 2, M.compose(P.set(a[0], y - b.rise / 2 + 0.006, a[1]), Q, ONE));
    edge.setMatrixAt(i * 2 + 1, M.compose(P.set(c[0], y + 0.006, c[1]), Q, ONE));
  });
  box.receiveShadow = true;
  g.add(box, edge);
  yield;

  // --- the front wall, its rail; the back wall, its ribs and ribbon board ---
  const face = bag(), wallH = top + b.wall, cut = (d) => (f) => !R.open(f, d);
  sweep(face, R, [[-0.16, 0], [-0.16, 1.02], [-0.13, 1.06], [-0.03, 1.06], [0, 1.02], [0, 0]], { cut: cut(0.1), flip: false });
  sweep(face, R, [[b.depth, top], [b.depth, wallH], [b.depth + 1.2, wallH], [b.depth + 1.2, 0]], { cut: cut(b.depth + 0.6), flip: false });
  g.add(meshOf(face, patch(new THREE.MeshStandardMaterial({ color: "#1b2a20", roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide }), "venueWall1", {
    vpars: "varying vec2 vU; varying vec3 vL;", fpars: "varying vec2 vU; varying vec3 vL;", vert: { begin_vertex: "vU = uv; vL = position;" },
    frag: { color_fragment: "float rib = abs(fract(vU.x / 1.5) - 0.5), rw = fwidth(vU.x / 1.5); diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(0.01, 0.01 + rw + 0.008, rib)) * (0.8 + 0.35 * step(0.5, fract(vU.x / 3.0)));" },
  }), { smooth: false }));
  yield;
  const rail = bag();
  for (const y of [1.1, 1.32]) sweep(rail, R, [[-0.1, y], [-0.075, y + 0.025], [-0.05, y], [-0.075, y - 0.025], [-0.1, y]], { cut: cut(0.1) });
  g.add(meshOf(rail, new THREE.MeshStandardMaterial({ color: "#d9dfd8", roughness: 0.25, metalness: 0.85, side: THREE.DoubleSide })));
  return { g, R, fans, top, wallH };
}

// --- the LED boards --------------------------------------------------------------------------------------------------
const WORDS = ["JUST SEND IT", "SENDY UNIVERSE", "SEND SPORTS", "$SEND", "SENDRH.COM", "SENDY.GG"];
function ledTexture(words) {
  const cv = document.createElement("canvas"), c = cv.getContext("2d"), H = 96;
  cv.width = 4096, cv.height = H;
  const draw = () => {
    c.fillStyle = "#050a06", c.fillRect(0, 0, 4096, H);
    c.textBaseline = "middle", (c.font = `64px "Luckiest Guy", Rubik, sans-serif`);
    let x = 0, i = 0;
    while (x < 4096) {
      const w = words[i % words.length], W = c.measureText(w).width + 150, hot = i % 2;
      if (x + W > 4096) { c.fillStyle = "#9ee81f", c.fillRect(x, 0, 4096 - x, H); break; }
      (c.fillStyle = hot ? "#9ee81f" : "#07130a"), c.fillRect(x, 0, W, H);
      (c.fillStyle = hot ? "#07130a" : "#f7faf4"), c.fillText(w, x + 75, H / 2 + 6);
      // (a bolt between two of them)
      (c.fillStyle = hot ? "#07130a" : "#c6f000"), c.beginPath(), [[24, 12], [48, 12], [36, 40], [52, 40], [18, 86], [28, 52], [12, 52]].forEach(([a, b2]) => c.lineTo(x + a, b2)), c.fill();
      (x += W), i++;
    }
    t.needsUpdate = true;
  };
  const t = new THREE.CanvasTexture(cv);
  (t.colorSpace = THREE.SRGBColorSpace), (t.wrapS = THREE.RepeatWrapping), (t.anisotropy = 8);
  draw();
  document.fonts?.load?.(`64px "Luckiest Guy"`).then(draw, () => {});
  return t;
}
const ledMaterial = (map, k = 1.7) => patch(new THREE.MeshBasicMaterial({ map, color: new THREE.Color(k, k, k), side: THREE.DoubleSide }), "venueLed1", {
  vpars: "varying vec2 vD;", fpars: "varying vec2 vD;", vert: { begin_vertex: "vD = uv;" },
  // up close the picture is its lamps
  frag: { map_fragment: "vec2 px = vD * vec2(4096.0, 96.0) / 2.0, dt = fract(px) - 0.5; float n = smoothstep(0.35, 0.12, fwidth(px.y)); diffuseColor.rgb *= mix(1.0, 1.7 * smoothstep(0.5, 0.2, length(dt)), n);" },
});
/** The boards round a field: x ± and z ± (m), a gap at each corner and a cut at the middle of the long side for the benches. */
function boardsOf([X, Z], tex) {
  const g = new THREE.Group(), H = 0.92, geos = [], backs = [];
  let u = 0;
  const run = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 6)), nx = (z1 - z0) / L, nz = -(x1 - x0) / L; // (nx, nz: away from the field)
    for (let i = 0; i < n; i++) {
      const at = (k) => [x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n], a = at(i + 0.004), b = at(i + 0.996), w = L / n / 39.2;
      const p = new THREE.BufferGeometry();
      p.setAttribute("position", new THREE.Float32BufferAttribute([a[0], 0.06, a[1], b[0], 0.06, b[1], b[0] + nx * 0.14, H, b[1] + nz * 0.14, a[0] + nx * 0.14, H, a[1] + nz * 0.14], 3));
      p.setAttribute("uv", new THREE.Float32BufferAttribute([u, 0, u + w, 0, u + w, 1, u, 1], 2));
      p.setAttribute("normal", new THREE.Float32BufferAttribute([-nx, 0, -nz, -nx, 0, -nz, -nx, 0, -nz, -nx, 0, -nz], 3));
      p.setIndex([0, 1, 2, 0, 2, 3]);
      geos.push(p), (u += w);
      const mid = at(i + 0.5), W = (L / n) * 0.996;
      const c = new THREE.BoxGeometry(W, H - 0.02, 0.09).translate(0, H / 2, 0).rotateX(-0.15).rotateY(Math.atan2(-(z1 - z0), x1 - x0)).translate(mid[0] + nx * 0.115, 0.03, mid[1] + nz * 0.115);
      backs.push(c);
    }
  };
  const c = 3.2;
  run(-X + c, -Z, X - c, -Z), run(X, -Z + c, X, Z - c), run(X - c, Z, -X + c, Z), run(-X, Z - c, -X, 9), run(-X, -9, -X, -Z + c);
  const led = new THREE.Mesh(mergeGeometries(geos), ledMaterial(tex)), back = new THREE.Mesh(mergeGeometries(backs), new THREE.MeshStandardMaterial({ color: "#10160f", roughness: 0.5, metalness: 0.5 }));
  back.castShadow = back.receiveShadow = true;
  g.add(led, back);
  return g;
}

// --- overhead -------------------------------------------------------------------------------------------------------
/** What stands between the camera and the play melts away as it nears it (the canopy, a truss). */
const melt = (m, key, near = 34) => patch(m, key, {
  vpars: "varying vec3 vMelt;", fpars: "varying vec3 vMelt;", vert: { project_vertex: "vMelt = mvPosition.xyz;" },
  frag: { clipping_planes_fragment: `{ float k = smoothstep(${near.toFixed(1)}, ${(near * 1.7).toFixed(1)}, length(vMelt)); if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= k) discard; }` },
});
const LAMP = new THREE.Color("#fff3da");
function lampsOf(list, k) {
  const housing = new THREE.InstancedMesh(new THREE.BoxGeometry(0.95, 0.72, 0.4), melt(new THREE.MeshStandardMaterial({ color: "#20281f", roughness: 0.5, metalness: 0.6 }), "venueLampBox"), list.length);
  const glass = new THREE.InstancedMesh(new THREE.CircleGeometry(0.31, 20).translate(0, 0, 0.215), melt(new THREE.MeshBasicMaterial({ color: LAMP.clone().multiplyScalar(k), side: THREE.DoubleSide }), "venueLamp"), list.length);
  const o = new THREE.Object3D();
  list.forEach(([x, y, z, tx, ty, tz], i) => {
    o.position.set(x, y, z), o.lookAt(tx, ty, tz), o.updateMatrix();
    housing.setMatrixAt(i, o.matrix), glass.setMatrixAt(i, o.matrix);
  });
  return [housing, glass];
}
function* canopyOf(st, S, lit) {
  const { R, wallH } = S, b = R.b, g = new THREE.Group(), out = b.depth + 2.6, inn = 5, lift = (d) => wallH + 3.2 + 4.6 * Math.sqrt(Math.max(0, (out - d) / (out - inn)));
  const skin = bag(), sec = [];
  for (let k = 0; k <= 10; k++) sec.push([out + (inn - out) * (k / 10), lift(out + (inn - out) * (k / 10))]);
  sweep(skin, R, sec, {});
  const mem = meshOf(skin, melt(new THREE.MeshPhysicalMaterial({ color: "#f3f6ef", roughness: 0.55, side: THREE.DoubleSide, emissive: "#dfeede", emissiveIntensity: lit ? 0.2 : 0.3 }), "venueSkin"));
  mem.castShadow = false;
  g.add(mem);
  yield;
  // the trusses: a pair of chords and the web between them, every few places round; the rings that tie them
  const rods = [], rod = (a, c, r) => {
    const d = c.clone().sub(a), L = d.length();
    rods.push(new THREE.CylinderGeometry(r, r, L, 7, 1, true).applyMatrix4(new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1))));
  };
  const P = (f, d, y) => {
    const p = R.at(f, d);
    return new THREE.Vector3(p[0], y, p[1]);
  };
  let round = 0;
  for (let i = 0; i < R.n; i++) round += P(i, out, 0).distanceTo(P(i + 1, out, 0));
  const N = Math.round(round / 9.5);
  let acc = 0, next = 0;
  const lamps = [];
  for (let i = 0; i < R.n; i++) {
    const a = P(i, out, 0), L = a.distanceTo(P(i + 1, out, 0));
    while (next < acc + L) {
      const f = i + (next - acc) / L, bays = 6;
      for (let k = 0; k < bays; k++) {
        const d0 = out + (inn - out) * (k / bays), d1 = out + (inn - out) * ((k + 1) / bays), low = (d) => lift(d) - 0.35 - 1.5 * Math.sin(Math.PI * Math.min(1, (out - d) / (out - inn)) * 0.9 + 0.12);
        rod(P(f, d0, lift(d0) - 0.12), P(f, d1, lift(d1) - 0.12), 0.09), rod(P(f, d0, low(d0)), P(f, d1, low(d1)), 0.09), rod(P(f, d0, lift(d0) - 0.12), P(f, d0, low(d0)), 0.055), rod(P(f, d0, low(d0)), P(f, d1, lift(d1) - 0.12), 0.05);
      }
      rod(P(f, out, 0), P(f, out, lift(out)), 0.24);
      next += round / N;
      yield;
    }
    acc += L;
  }
  // the light rig on the inner edge: banks of lamps between two rails, aimed across the field
  let far = 0;
  const step = 1.5;
  for (let i = 0; i < R.n; i++) {
    const L = P(i, inn, 0).distanceTo(P(i + 1, inn, 0));
    for (; far < L; far += step) {
      const f = i + far / L, y = lift(inn) - 0.55, p = P(f, inn + 0.2, y), q = R.at(f, 0);
      if (Math.floor((i * 1000 + far) / 7.5) % 3 !== 2) lamps.push([p.x, y, p.z, p.x * 0.25 - q[2] * 6, 0, p.z * 0.25 - q[3] * 6]);
    }
    far -= L;
  }
  const rims = bag();
  for (const [d, y, r] of [[inn, lift(inn) - 0.06, 0.16], [inn + 0.1, lift(inn) - 1.05, 0.07], [out, lift(out), 0.2]]) sweep(rims, R, [...Array(9).keys()].map((k) => [Math.cos((k / 8) * Math.PI * 2) * r, y + Math.sin((k / 8) * Math.PI * 2) * r]), { d0: d });
  const steel = melt(new THREE.MeshStandardMaterial({ color: "#e6ebe4", roughness: 0.35, metalness: 0.5, side: THREE.DoubleSide }), "venueSteel");
  yield;
  const web = new THREE.Mesh(mergeGeometries(rods), steel);
  yield;
  g.add(web, meshOf(rims, steel), ...lampsOf(lamps, lit ? 9 : 4.5));
  g.traverse((o) => (o.castShadow = false));
  return g;
}
/** Four lattice masts with a bank of lamps each (a ground without a canopy). */
function* mastsOf(st, S, lit) {
  const b = st.bowl, H = S.wallH + 13, lamps = [], rods = [];
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    yield;
    const r = b.rc + b.depth + 2.4, x = sx * (b.ax - b.rc + r * 0.72), z = sz * (b.az - b.rc + r * 0.72), o = new THREE.Object3D();
    const leg = (y0, y1, dx, dz, ex, ez, k) => rods.push(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(x + dx, y0, z + dz), new THREE.Vector3(x + ex, y1, z + ez)), 1, k, 8));
    for (const [i, j] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) leg(0, H, i * 0.9, j * 0.9, i * 0.35, j * 0.35, 0.09);
    for (let k = 0; k < 14; k++) { const w = (y) => 0.9 - 0.55 * (y / H), y0 = (k / 14) * H, y1 = ((k + 1) / 14) * H; for (const [i, j, p, q] of [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]]) leg(y0, y1, i * w(y0), j * w(y0), p * w(y1), q * w(y1), 0.035); }
    o.position.set(x, H + 1.6, z), o.lookAt(0, 0, 0), o.updateMatrix();
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) { const p = new THREE.Vector3(i * 1.05, j * 0.85, 0).applyMatrix4(o.matrix); lamps.push([p.x, p.y, p.z, 0, 0, 0]); }
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(rods), new THREE.MeshStandardMaterial({ color: "#cfd6cd", roughness: 0.4, metalness: 0.7 })), ...lampsOf(lamps, lit ? 10 : 5));
  return g;
}

// --- the ground -----------------------------------------------------------------------------------------------------
/** The soccer pitch for a match's size, painted: only its own lines, to the laws' measures. */
function paintSoccer(c, W, L, size) {
  const F = soccerField(size), hw = F.W / 2, hl = F.goalZ, n = size >= 9 ? 14 : 10;
  c.fillStyle = "#417a30", c.fillRect(-W / 2, -L / 2, W, L);
  for (let k = 0; k < n; k++) (c.fillStyle = k % 2 ? "#4d8a39" : "#437c31"), c.fillRect(-hw - 3, -hl + (k * 2 * hl) / n, 2 * hw + 6, (2 * hl) / n + 0.02);
  (c.strokeStyle = "#f7faf4"), (c.fillStyle = "#f7faf4"), (c.lineWidth = 0.12);
  c.strokeRect(-hw, -hl, 2 * hw, 2 * hl);
  c.beginPath(), c.moveTo(-hw, 0), c.lineTo(hw, 0), c.stroke();
  const R = size >= 9 ? 9.15 : size >= 6 ? 7 : 5;
  c.beginPath(), c.arc(0, 0, R, 0, 7), c.stroke();
  c.beginPath(), c.arc(0, 0, 0.16, 0, 7), c.fill();
  const [bw, bd] = F.box, spot = size >= 9 ? 11 : size >= 6 ? 9 : 7, g6 = size >= 9 ? [18.32, 5.5] : [F.goalW + 6, 4];
  for (const s of [-1, 1]) {
    c.strokeRect(-bw / 2, s > 0 ? hl - bd : -hl, bw, bd);
    c.strokeRect(-g6[0] / 2, s > 0 ? hl - g6[1] : -hl, g6[0], g6[1]);
    c.beginPath(), c.arc(0, s * (hl - spot), 0.16, 0, 7), c.fill();
    const a = Math.acos(Math.min(1, (bd - spot) / R));
    if (bd - spot < R) c.beginPath(), c.arc(0, s * (hl - spot), R, (s > 0 ? -Math.PI / 2 : Math.PI / 2) - a, (s > 0 ? -Math.PI / 2 : Math.PI / 2) + a), c.stroke();
    for (const x of [-1, 1]) c.beginPath(), c.arc(x * hw, s * hl, 1, Math.atan2(-s, -x) - Math.PI / 4, Math.atan2(-s, -x) + Math.PI / 4), c.stroke();
  }
}
function groundOf(st, sport, { coarse, size }) {
  const b = st.bowl, W = b.ax * 2, L = b.az * 2, max = coarse ? 2048 : 4096, ppm = Math.min(44, max / Math.max(W, L)), cv = document.createElement("canvas"), c = cv.getContext("2d");
  (cv.width = Math.round(W * ppm)), (cv.height = Math.round(L * ppm));
  const tex = new THREE.CanvasTexture(cv);
  (tex.colorSpace = THREE.SRGBColorSpace), (tex.anisotropy = 16);
  const draw = (n) => {
    c.setTransform(1, 0, 0, 1, 0, 0), c.clearRect(0, 0, cv.width, cv.height);
    c.setTransform(ppm, 0, 0, ppm, cv.width / 2, cv.height / 2);
    sport === "soccer" ? paintSoccer(c, W, L, n) : PAINT[sport](c, st, W, L);
    tex.needsUpdate = true;
  };
  draw(size);
  const shape = new THREE.Shape(), S = coreSamples(b, 24);
  S.forEach((s, i) => (i ? shape.lineTo : shape.moveTo).call(shape, s[0] + s[2] * b.rc, -(s[1] + s[3] * b.rc)));
  const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), uv = geo.attributes.uv, p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / W + 0.5, 0.5 - p.getZ(i) / L);
  const turf = TURF.has(sport), mat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: turf ? 0.86 : 0.3, sheen: turf ? 0.35 : 0, sheenRoughness: 0.6, sheenColor: new THREE.Color("#bfe88a") });
  if (turf) turfShader(mat, sport === "soccer" || sport === "football");
  else if (sport === "hockey") iceShader(mat);
  else courtShader(mat, sport);
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 0.04;
  m.receiveShadow = true;
  m.name = "ground";
  if (sport === "slugger") m.add(hillMesh(W, L, mat)); // (the pitcher's mound)
  return { mesh: m, tex, draw, W, L };
}
const FLAT = { vpars: "varying vec3 vG; varying vec3 vTo;", vert: { begin_vertex: "vG = position; vTo = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;" } };
function turfShader(m, mown) {
  patch(m, `venueTurf1${mown}`, {
    ...FLAT,
    uniforms: { uG: { value: scan("Grass004", "c") }, uN: { value: scan("Grass004", "n") } },
    fpars: `varying vec3 vG, vTo; uniform sampler2D uG, uN; float tNear = 0.0;\n${NOISE}`,
    frag: {
      map_fragment: `diffuseColor = vec4(diffuse, opacity); // (the paint goes on below, once)

      vec2 q = vG.xz, r = mat2(0.8, 0.6, -0.6, 0.8) * q;
      float px = max(length(dFdx(q)), length(dFdy(q))); tNear = smoothstep(0.09, 0.006, px);
      // the turf itself, two ways round so it never repeats; the paint sits on the blades, so its edges are theirs
      vec3 one = texture2D(uG, q * 0.42).rgb, two = texture2D(uG, r * 0.31 + 0.37).rgb, mean = textureLod(uG, q, 12.0).rgb;
      float mx = smoothstep(0.35, 0.65, n21(q * 0.55));
      vec3 blade = mix(one, two, mx) / max(mean, vec3(0.02));
      // (bare earth is grains and rake marks, not blades)
      float soil = smoothstep(0.02, 0.1, texture2D(map, vMapUv).r - texture2D(map, vMapUv).g);
      float grit = 0.8 + 0.24 * n21(q * 26.0) + 0.24 * n21(q * 90.0) + 0.05 * sin(q.x * 38.0 + 3.0 * n21(q * 1.4));
      blade = mix(blade, vec3(mix(1.0, grit, tNear)), soil);
      vec2 jag = (blade.xy - 1.0) * 0.022 * tNear;
      vec4 base = texture2D(map, vMapUv + jag * 0.01);
      float paint_ = smoothstep(0.32, 0.62, base.b);
      vec3 c = base.rgb * mix(vec3(1.0), blade, 0.85 * mix(0.35, 1.0, tNear));
      c *= 0.9 + 0.26 * n21(q * 0.21) * n21(q * 0.9 + 4.0) + 0.1 * n21(q * 3.1);
      c = mix(c, base.rgb * mix(1.0, blade.g, 0.35) * 0.95, paint_);
      ${mown ? `// mown up and down: a stripe laid away from you shines, one laid toward you is dark
      float lay = sin(vG.z / 7.5 * 3.14159265) > 0.0 ? 1.0 : -1.0, across = normalize(vTo).z;
      c *= 1.0 + 0.17 * lay * across * (1.0 - paint_);` : ""}
      diffuseColor.rgb *= c;`,
      normal_fragment_maps: `{ vec2 s = mix(texture2D(uN, vG.xz * 0.42).xy, texture2D(uN, vG.xz * 0.31 + 0.37).xy, 0.5) * 2.0 - 1.0; vec3 w = vec3(-s.x, 0.0, s.y) * mix(0.75, 0.2, smoothstep(0.02, 0.1, texture2D(map, vMapUv).r - texture2D(map, vMapUv).g)) * tNear; normal = normalize(normal + (viewMatrix * modelM * vec4(w, 0.0)).xyz); }`,
    },
  });
  // (the stadium's own turn, for the slope above)
  const was = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    was(sh);
    sh.vertexShader = sh.vertexShader.replace("varying vec3 vG;", "varying vec3 vG; varying mat4 modelM;").replace("vG = position;", "vG = position; modelM = modelMatrix;");
    sh.fragmentShader = sh.fragmentShader.replace("varying vec3 vG, vTo;", "varying vec3 vG, vTo; varying mat4 modelM;");
  };
}
function iceShader(m) {
  (m.roughness = 0.09), (m.clearcoat = 1), (m.clearcoatRoughness = 0.04);
  patch(m, "venueIce1", {
    ...FLAT, fpars: `varying vec3 vG, vTo; float cutK = 0.0;\n${NOISE}`,
    frag: {
      map_fragment: `diffuseColor = vec4(diffuse, opacity); diffuseColor *= texture2D(map, vMapUv); vec2 q = vG.xz; float near = smoothstep(0.05, 0.006, max(length(dFdx(q)), length(dFdy(q))));
      // skate cuts: long thin arcs every way, and the snow they throw up
      for (int i = 0; i < 6; i++) { float a = float(i) * 1.13 + 0.4; vec2 e = vec2(cos(a), sin(a)); float s = dot(q, e) + 1.6 * sin(dot(q, vec2(-e.y, e.x)) * (0.09 + 0.03 * float(i)) + float(i) * 2.0), l = abs(fract(s * 1.7) - 0.5); cutK += smoothstep(0.02, 0.0, l) * step(0.45, n21(q * 0.7 + float(i) * 9.0)); }
      cutK = min(cutK, 1.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.98, 1.0), 0.22 * cutK * (0.3 + 0.7 * near) + 0.1 * n21(q * 0.8));`,
      roughnessmap_fragment: "roughnessFactor = 0.08 + 0.35 * cutK + 0.08 * n21(vG.xz * 2.0);",
    },
  });
}
function courtShader(m, sport) {
  const wood = sport === "hoops" || sport === "volley";
  (m.roughness = wood ? 0.34 : 0.72), (m.clearcoat = wood ? 0.85 : 0), (m.clearcoatRoughness = 0.12);
  patch(m, `venueCourt1${wood}`, {
    ...FLAT, uniforms: wood ? { uW: { value: scan("Planks037A", "c") } } : {},
    fpars: `varying vec3 vG, vTo; ${wood ? "uniform sampler2D uW;" : ""}\n${NOISE}`,
    frag: { map_fragment: wood
      ? `diffuseColor = vec4(diffuse, opacity); vec4 base = texture2D(map, vMapUv); vec2 q = vG.xz; float px = max(length(dFdx(q)), length(dFdy(q))), near = smoothstep(0.05, 0.004, px);
        // strips of maple, 57 mm wide, each its own tone and grain
        vec2 s = vec2(q.x / 0.057, 0.0); float row = floor(s.x), len = q.y / 0.9 + h21(vec2(row, 7.0)) * 7.0, bd = floor(len), tone = h21(vec2(row, bd));
        float grain = n21(vec2(q.x * 260.0, q.y * 9.0 + tone * 40.0)), seam = smoothstep(0.035, 0.0, min(abs(fract(s.x) - 0.5) < 0.465 ? 1.0 : 0.0, 1.0)) + smoothstep(0.004, 0.0, abs(fract(len) - 0.5) - 0.497);
        base.rgb *= mix(1.0, 0.84 + 0.26 * tone + 0.1 * (grain - 0.5), 0.25 + 0.75 * near) * (1.0 - 0.4 * near * clamp(seam, 0.0, 1.0));
        diffuseColor *= base;`
      : `diffuseColor = vec4(diffuse, opacity); vec4 base = texture2D(map, vMapUv); vec2 q = vG.xz; float near = smoothstep(0.03, 0.003, max(length(dFdx(q)), length(dFdy(q)))); base.rgb *= 0.92 + 0.14 * n21(q * 0.6) + (n21(q * 170.0) - 0.5) * 0.22 * near; diffuseColor *= base;` },
  });
}
/** Blades of grass round where a low camera looks: thousands, each bending on its own, coloured by the ground under it. */
function bladesOf(ground, coarse) {
  const n = coarse ? 9000 : 30000, reach = 6.5, g = new THREE.InstancedBufferGeometry(), at = new Float32Array(n * 4);
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.75, 0.5, 0, 0.75, 0.5, 0, 0, 1, 0], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  for (let i = 0; i < n * 4; i++) at[i] = Math.random();
  g.setAttribute("iAt", new THREE.InstancedBufferAttribute(at, 4));
  g.instanceCount = n;
  const U = { uMid: { value: new THREE.Vector2() }, uT: { value: 0 }, uMap: { value: ground.tex } }, m = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  m.name = "Blades";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 iAt; uniform vec2 uMid; uniform float uT; uniform sampler2D uMap; varying vec3 vBl;")
      .replace("#include <begin_vertex>", `
      vec2 w = iAt.xy * ${(reach * 2).toFixed(2)}, p = mod(w - uMid + ${reach.toFixed(2)}, ${(reach * 2).toFixed(2)}) - ${reach.toFixed(2)};
      float far = length(p) / ${reach.toFixed(2)}, tall = (0.022 + 0.026 * iAt.z) * smoothstep(1.0, 0.72, far), a = iAt.w * 6.2831853;
      p += uMid;
      vec2 e = vec2(cos(a), sin(a)); float t = position.y;
      vec3 transformed = vec3(p.x, 0.04, p.y) + vec3(e.x, 0.0, e.y) * position.x * 0.0024 + vec3(-e.y, 0.0, e.x) * t * t * (0.012 + 0.018 * iAt.z + 0.004 * sin(uT * 1.7 + p.x * 0.8 + p.y)) + vec3(0.0, tall * t, 0.0);
      vec3 gd = textureLod(uMap, vec2(p.x / ${ground.W.toFixed(3)} + 0.5, 0.5 - p.y / ${ground.L.toFixed(3)}), 0.0).rgb;
      if (gd.r > gd.g + 0.02) transformed = vec3(0.0, -9.0, 0.0); // (none on bare earth)
      vBl = gd * (0.55 + 0.85 * t) * (0.8 + 0.5 * iAt.z);`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBl;").replace("#include <color_fragment>", "diffuseColor.rgb = vBl;").replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return { mesh, U };
}

// --- all of it ------------------------------------------------------------------------------------------------------
const lies = (sport) => sport !== "putt" && sport !== "bowling"; // (its ground is this one's own)
/** What of the simple stadium (scene.js) this one stands in for: that much needn't be made. */
export const standsIn = (st, sport) => ["bowl", "lights", "crowd", ...(lies(sport) ? ["floor", ...(st.bowl.roof ? ["roof"] : []), "props"] : [])];
/** In short steps (engine/breath.js); in the stadium from the start, and gone again if it can't be made. */
export async function createVenue(o) {
  const g = new THREE.Group();
  g.name = "venue";
  o.stadium.g.add(g);
  return inSteps(onto(g, steps(o, g)));
}
function* steps({ stadium, sport, renderer, size = 11, lit = false }, g) {
  const { st, g: home, parts } = stadium, coarse = lightChip(), kind = OPEN[sport] ?? {};
  const S = yield* standsOf(st, { coarse });
  g.add(S.g);
  yield;
  const ground = lies(sport) ? groundOf(st, sport, { coarse, size }) : null;
  if (ground) g.add(ground.mesh);
  yield;
  const led = ledTexture(WORDS), ribbon = bag(), gaps = gapsOf(S.R);
  // the ribbon board round the top of the stands
  sweep(ribbon, S.R, [[S.R.b.depth - 0.12, S.top + S.R.b.wall - 1.35], [S.R.b.depth - 0.12, S.top + S.R.b.wall - 0.25]], { cut: (f) => !S.R.open(f, S.R.b.depth + 0.6) && !gaps.some((x) => f > x.from && f < x.to) }); // (on over the gates)
  for (let i = 0; i < ribbon.uv.length; i += 2) (ribbon.uv[i] /= 46.9), (ribbon.uv[i + 1] /= 1.1);
  const band = meshOf(ribbon, ledMaterial(led, 1.5));
  band.castShadow = false;
  g.add(band);
  yield;
  if (kind.boards) g.add(boardsOf(kind.boards, led));
  yield;
  const gates = createGates(S.R, { wallH: S.wallH });
  g.add(gates.group);
  yield;
  if (st.bowl.roof && sport !== "bowling") {
    const hall = yield* hallSteps(st, { top: S.wallH, map: gates.tex, melt });
    g.add(hall.group, ...lampsOf(hall.lampSpots, 6));
  }
  if (!st.bowl.roof) g.add(yield* (kind.canopy ? canopyOf : mastsOf)(st, S, lit));
  yield;
  const blades = ground && TURF.has(sport) ? bladesOf(ground, coarse) : null;
  if (blades) g.add(blades.mesh);
  yield;

  // the goals, and the flags at the corners
  let goals = [], flags = null, now = size;
  const cloth = new THREE.MeshStandardMaterial({ color: PAL.lime ?? "#9ee81f", roughness: 0.7, side: THREE.DoubleSide }), T = { value: 0 };
  cloth.onBeforeCompile = (sh) => {
    sh.uniforms.uT = T;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uT;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat fk = uv.x; transformed.z += sin(fk * 7.0 - uT * 6.0 + position.y) * 0.05 * fk; transformed.y -= 0.06 * fk * fk;");
  };
  function furnish(n) {
    if (sport !== "soccer") return; // (the other sports' equipment is one size, and stays)
    for (const G of goals) g.remove(G.group), G.dispose();
    if (flags) g.remove(flags), flags.traverse((o) => o.geometry?.dispose());
    goals = [];
    const F = soccerField(n);
    for (const s of [-1, 1]) {
      const G = createGoal({ w: F.goalW, h: F.goalH, d: n >= 9 ? 2.1 : 1.5, r: 0.06 });
      G.group.position.set(0, 0.04, s * F.goalZ);
      G.group.rotation.y = s > 0 ? 0 : Math.PI;
      goals.push(G), g.add(G.group);
    }
    flags = new THREE.Group();
    const pole = new THREE.CylinderGeometry(0.018, 0.018, 1.5, 12).translate(0, 0.75, 0), sheet = new THREE.PlaneGeometry(0.44, 0.32, 10, 4).translate(0.22, 1.32, 0), white = new THREE.MeshStandardMaterial({ color: "#f7faf4", roughness: 0.4 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const a = new THREE.Mesh(pole, white), c = new THREE.Mesh(sheet, cloth);
      a.position.set((x * F.W) / 2, 0.04, z * F.goalZ), c.position.copy(a.position), (c.rotation.y = 0.5);
      (a.castShadow = c.castShadow = true), flags.add(a, c);
    }
    g.add(flags);
  }
  furnish(size);
  yield;
  // the other sports' equipment (hockey's goals join the ones above)
  const ware = yield* wareSteps(sport, g);
  if (ware) goals.push(...ware.goals);

  // the house: nearly every seat (fewer on a phone), in the ground's colours. They're in as soon as their pictures are taken
  const spots = S.fans.filter(() => Math.random() < 0.9), most = coarse ? 5000 : 16000, house = spots.length > most ? spots.filter(() => Math.random() < most / spots.length) : spots;
  const coats = [st.look.trim, st.look.trim, PAL.white, PAL.white, "#c6f000", "#1f9447", "#1f9447", "#0f5c2b", "#eaf6d8", "#141a12"];
  let fans = null;
  const ready = createFans(renderer, house, (i) => fanColors(coats[Math.floor(Math.random() * coats.length)], i)).then((f) => f && g.add((fans = f).mesh)).catch((e) => console.warn("the stadium: its fans", e));

  // the simple stadium steps aside (its sign and island stay)
  if (stadium.screen?.mesh) stadium.screen.mesh.visible = false; // (the big screens tell the score)
  for (const k of standsIn(st, sport)) if (parts[k]) parts[k].visible = false;
  parts.lights = null; // (nor does its distance rule bring it back)
  if (lies(sport)) parts.props = null;
  if (stadium.crowd?.mesh) stadium.crowd.mesh.visible = false;

  const inv = new THREE.Matrix4(), B = new THREE.Vector3(), eye = new THREE.Vector3(), way = new THREE.Vector3();
  let excite = 0;
  return {
    group: g,
    /** Its fans are in their seats. */
    ready,
    goals: () => goals,
    cheer: (k) => (excite = Math.max(excite, k)),
    /** The match on the big screens over the gates (engine/broadcast.js bugOf's model, or null). */
    board: (m) => gates.board(m),
    size(n) {
      if (n === now || !n) return;
      now = n;
      ground?.draw(n);
      furnish(n);
    },
    update(dt, camera, { ball = null, radius = 0.11, mood = 0 } = {}) {
      T.value += dt;
      led.offset.x += dt * 0.012;
      excite = Math.max(mood, excite * Math.exp(-dt * 0.35));
      fans?.tick(dt, excite);
      inv.copy(home.matrixWorld).invert();
      for (const G of goals) {
        const near = ball ? G.group.worldToLocal(B.copy(ball)) : null;
        G.update(dt, near, radius);
      }
      if (ware) ware.update(dt, ball ? B.copy(ball).applyMatrix4(inv) : null, eye.copy(camera.position).applyMatrix4(inv));
      if (blades) {
        eye.copy(camera.position).applyMatrix4(inv);
        blades.mesh.visible = eye.y < 5.5;
        if (blades.mesh.visible) {
          // (a little ahead of the camera, where they show)
          camera.getWorldDirection(way).transformDirection(inv);
          const l = Math.hypot(way.x, way.z) || 1;
          blades.U.uMid.value.set(eye.x + (way.x / l) * 5, eye.z + (way.z / l) * 5), (blades.U.uT.value += dt);
        }
      }
    },
    dispose() {
      home.remove(g);
      gates.dispose();
      g.traverse((o) => (o.geometry?.dispose(), [o.material ?? []].flat().forEach((x) => x.dispose?.())));
    },
  };
}
