// Sendy's Quadlands as drawn (UNIVERSE.md §4): the park's dirt (atv/site.js's heights on a 1 m grid, in dirt's browns,
// the FMX ramp in steel), and what stands on it: the entrance arch with its sign, a gate at each line's start with the
// line's name, pennants at every jump, floodlight towers at the corners (neon at night), tyre stacks round the berms.
// One group: world.js's distance streamer shows a merged stand-in of it from far off (atv/index.js registers it).
//
//   const root = buildQuadlands(Q);   Q: M.quad (atv/site.js quadSite)
import * as THREE from "three";
import { PAL, toy } from "../mats.js";
import { brandMats, sticker } from "../brand.js";
import { neonTube } from "../neon.js";
import { QUAD_PIPE, shapeLen } from "./site.js";

const LINE_COLORS = [PAL.magenta, PAL.acid, PAL.cyan, PAL.gold];
const hash = (a, b) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A board with words on it (a browser only: null in Node). */
function board(text, w, h, color, px = 120) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = Math.round((1024 * h) / w);
  const g = c.getContext("2d");
  g.fillStyle = PAL.ink;
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = color;
  g.lineWidth = 18;
  g.strokeRect(14, 14, c.width - 28, c.height - 28);
  g.font = `italic 900 ${px}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.fillText(text, c.width / 2, c.height / 2 + 6, c.width - 90);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // (read from both sides: a second face turned round behind the first)
  const mat = new THREE.MeshBasicMaterial({ map: tex }), mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat), back = new THREE.Mesh(mesh.geometry, mat);
  back.rotation.y = Math.PI;
  mesh.add(back);
  mesh.name = "sign";
  return mesh;
}

export function buildQuadlands(Q) {
  const root = new THREE.Group();
  root.name = "quadlands";
  const [ox, oz] = Q.center, HL = Q.len / 2, HW = Q.wid / 2;
  const W = [0, 0];
  const at = (u, v, lift = 0) => (Q.toWorld(u, v, W), new THREE.Vector3(W[0] - ox, Q.h0 + Q.dirtAt(u, v) + lift, W[1] - oz));
  root.position.set(ox, 0, oz); // (its parts in metres from the park's middle; heights are the world's)
  const yawOf = (du, dv) => Math.atan2(Q.axes.u[0] * du + Q.axes.v[0] * dv, Q.axes.u[1] * du + Q.axes.v[1] * dv); // a (u, v) direction's heading

  // --- the dirt -----------------------------------------------------------------------------------------------------
  const nu = Math.round(Q.len), nv = Math.round(Q.wid), pos = new Float32Array((nu + 1) * (nv + 1) * 3), col = new Float32Array(pos.length), idx = [];
  const dark = new THREE.Color("#6b4f33"), light = new THREE.Color("#a98558"), steel = new THREE.Color("#9aa3ad"), c = new THREE.Color();
  const fmx = Q.features.find((F) => F.name === "The FMX Ramp"), fmxV = Q.lines.find((L) => L.id === fmx.line).v;
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const u = -HL + (i / nu) * Q.len, v = -HW + (j / nv) * Q.wid, k = (i * (nv + 1) + j) * 3;
      const edge = Math.min(HL - Math.abs(u), HW - Math.abs(v));
      const p = at(u, v, edge <= 0 ? -0.6 : 0); // (its rim tucked under the snow)
      (pos[k] = p.x), (pos[k + 1] = p.y), (pos[k + 2] = p.z);
      const f = Q.featAt(u, v);
      c.copy(dark).lerp(light, Math.min(1, 0.25 + hash(i, j) * 0.3 + f * 0.16));
      if (u >= fmx.u && u <= fmx.u + fmx.up && Math.abs(v - fmxV) < Q.half - 1.2) c.copy(steel).multiplyScalar(0.85 + hash(i, j) * 0.15); // (the FMX ramp: steel)
      (col[k] = c.r), (col[k + 1] = c.g), (col[k + 2] = c.b);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j, b = a + 1, d = a + nv + 1, e = d + 1;
        idx.push(a, b, d, b, e, d);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const dirt = new THREE.Mesh(geo, toy("#ffffff", { vertexColors: true, rough: 0.95, rimStrength: 0.04, side: THREE.DoubleSide }));
  dirt.name = "dirt";
  dirt.receiveShadow = true;
  root.add(dirt);

  // --- what stands on it ----------------------------------------------------------------------------------------------
  const M = { post: toy("#2a2b33", { rough: 0.5, rimStrength: 0.08 }), steel: toy("#c9ced8", { rough: 0.25, metal: 0.9, rimStrength: 0.04 }), rubber: toy("#15151a", { rough: 0.95, rimStrength: 0 }) };
  const put = (mesh, u, v, lift = 0, yaw = 0) => (mesh.position.copy(at(u, v, lift)), (mesh.rotation.y = yaw), root.add(mesh), mesh);
  const acrossYaw = yawOf(1, 0); // (a board across the lines faces along u)
  // the entrance arch: two posts, a truss, the sign (the Send mark either side of it)
  const A = { u: -HL + 3, half: 7.5, h: 6 };
  for (const s of [-1, 1]) put(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, A.h, 10).translate(0, A.h / 2, 0), M.post), A.u, s * A.half);
  put(new THREE.Mesh(new THREE.BoxGeometry(A.half * 2 + 0.6, 0.5, 0.5), M.post), A.u, 0, A.h, acrossYaw);
  const sign = board(Q.name.toUpperCase(), 11, 1.9, PAL.acid, 150);
  if (sign) put(sign, A.u, 0, A.h + 1.35, acrossYaw + Math.PI);
  const B = brandMats();
  for (const s of [-1, 1]) {
    const mk = sticker(B?.badge, 1.5, 1.5);
    if (mk) put(mk, A.u, s * 6.6, A.h + 1.35, acrossYaw + Math.PI);
  }
  // a gate at each line's start: two posts in the line's colour and its name over them
  Q.lines.forEach((L, i) => {
    const color = LINE_COLORS[i % LINE_COLORS.length], pm = toy(color, { rough: 0.4, rimStrength: 0.12 });
    for (const s of [-1, 1]) put(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.2, 8).translate(0, 1.6, 0), pm), -66, L.v + s * (Q.half - 0.3));
    const b = board(L.name, 9, 1.1, color, 110);
    if (b) put(b, -66, L.v, 3.5, acrossYaw + Math.PI);
  });
  // pennants either side of every jump's start, in its line's colour
  const spots = [];
  Q.lines.forEach((L, i) => L.shapes.forEach((F) => [-1, 1].forEach((s) => spots.push([F.u + (F.kind === "whoops" ? 0 : F.up ?? 0), L.v + s * (Q.half + 0.6), i], [F.u + shapeLen(F), L.v + s * (Q.half + 0.6), i]))));
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6).translate(0, 1.3, 0), M.steel, spots.length);
  const flagGeo = new THREE.BufferGeometry();
  flagGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 2.55, 0, 0, 2.0, 0, 0, 2.28, 0.8], 3));
  flagGeo.computeVertexNormals();
  const flags = new THREE.InstancedMesh(flagGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), acrossYaw), one = new THREE.Vector3(1, 1, 1), tint = new THREE.Color();
  spots.forEach(([u, v, i], n) => {
    m4.compose(at(u, v), q, one);
    poles.setMatrixAt(n, m4);
    flags.setMatrixAt(n, m4);
    flags.setColorAt(n, tint.set(LINE_COLORS[i % LINE_COLORS.length]));
  });
  poles.name = "pennantPoles";
  flags.name = "pennants";
  root.add(poles, flags);
  // floodlight towers at the corners: a mast, a head of neon tubes (bright at night)
  for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const u = su * (HL - 4), v = sv * (HW - 4);
    put(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 11, 8).translate(0, 5.5, 0), M.post), u, v);
    const head = put(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 0.25), neonTube(PAL.cream)), u, v, 11.2, yawOf(-su, -sv));
    head.rotation.x = 0.5;
    head.name = "floodlight";
  }
  // tyre stacks marking the berms' ends and the quarterpipe's sides
  const tyreSpots = [];
  for (const Bm of Q.berms) for (const dv of [-Bm.r1 - 1.2, -Bm.r0 + 1.6, Bm.r0 - 1.6, Bm.r1 + 1.2]) tyreSpots.push([Bm.u - 6, Bm.v + dv]);
  for (const s of [-1, 1]) tyreSpots.push([QUAD_PIPE.u - 1.5, s * (QUAD_PIPE.half + 1)]);
  const tyres = new THREE.InstancedMesh(new THREE.TorusGeometry(0.34, 0.14, 8, 14).rotateX(Math.PI / 2), M.rubber, tyreSpots.length * 3);
  tyreSpots.forEach(([u, v], n) => {
    for (let k = 0; k < 3; k++) (m4.compose(at(u, v, 0.14 + k * 0.27), q, one), tyres.setMatrixAt(n * 3 + k, m4));
  });
  tyres.name = "tyres";
  root.add(tyres);
  return root;
}
