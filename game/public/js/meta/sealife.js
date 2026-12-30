// Life in the sea (UNIVERSE.md §4, "The sea"): original toys in Sendy's style, inspired by meme culture.
//   Gm Guppies      lime schools near the surface; say gm (E) and they ring round you, curious when you keep still
//   Laser Minnows   ink-dark schools with glowing laser eyes, deeper down, quick to scatter
//   Diamond Tetras  glassy schools that glint
//   Rocket Squids   tiny squids that jet off with a puff of flame when you come close
//   Moon Jellies    pulsing bells drifting up and down ("to the moon"); boop one (E)
//   Derp Puffers    googly-eyed puffers that puff up, spikes and all, when you're near; poke one (E)
//   HODL Clams      clams on the reefs that snap shut on their pearl as you come near; knock (E)
//   mantas, a passing whale that surfaces to blow, kelp forests that part round you, neon coral, reef stacks
//   (solid: ocean.addRock), starfish and urchins.
// Schools are boids (cohesion, alignment, separation, a wandering goal) that flee you; everything instanced or
// merged, culled by distance, and nothing allocates per frame. It also places and moves the talking sea NPCs
// (npcs.js asks through ocean.seaPost / npcMove / spotNear), whose brains and dialogue are everyone's.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { hash01, rng } from "./layout.js";
import { PAL, neon, paint, toy, withRim } from "./mats.js";
import { Chip } from "./sounds.js";
import { islandOf } from "./worlds.js";
import { plainGeo as strip } from "../helpers.js";

const UP = new THREE.Vector3(0, 1, 0);
const P = (geo, color, m) => {
  if (m) geo.applyMatrix4(m);
  return paint(strip(geo), color);
};
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** A toy material whose vertices swim: the tail half wiggles side to side (fish), or the wings flap (mantas). */
function swimMat(kind, uTime, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.rough ?? 0.32, metalness: 0, transparent: Boolean(opts.opacity), opacity: opts.opacity ?? 1, emissive: new THREE.Color(opts.emissive ?? 0), emissiveIntensity: opts.ei ?? 1 });
  m.name = `Toy_sea_${kind}`;
  withRim(m, opts.rim ?? PAL.cyan, opts.rimStrength ?? 0.35, 3);
  const rim = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    rim(sh, r);
    sh.uniforms.uTime = uTime;
    const head = `#include <common>\nuniform float uTime;\n${opts.instanced ? "attribute float aPhase;\nattribute float aBeat;" : "uniform float aPhase;\nuniform float aBeat;"}`;
    let body = "";
    if (kind === "fish") body = `float tail = max(0.0, 0.15 - transformed.z); transformed.x += sin(uTime * 9.0 * aBeat + aPhase - transformed.z * 5.0) * 0.18 * tail * (0.6 + 0.4 * aBeat);`;
    else if (kind === "ray") body = `float wing = abs(transformed.x); transformed.y += sin(uTime * 1.6 * aBeat + aPhase - wing * 0.35) * 0.32 * wing * wing; transformed.y += sin(uTime * 2.0 + aPhase - transformed.z) * 0.08 * max(0.0, -transformed.z);`;
    else if (kind === "whale") body = `float tl = smoothstep(-1.0, -7.5, transformed.z); transformed.y += sin(uTime * 0.9 * aBeat + aPhase) * 1.1 * tl * tl;`;
    else if (kind === "kelp") body = `vec3 ip = vec3(instanceMatrix[3]); float hk = transformed.y; float k = hk * hk; transformed.x += sin(uTime * 0.9 + ip.x * 0.37 + ip.z * 0.21 + hk * 2.4) * 0.22 * k; transformed.z += cos(uTime * 0.7 + ip.z * 0.29 + hk * 1.9) * 0.16 * k;`;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", head).replace("#include <begin_vertex>", `#include <begin_vertex>\n${body}`);
  };
  m.customProgramCacheKey = () => `sea-${kind}-${opts.instanced ? 1 : 0}`;
  if (!opts.instanced) m.userData.phase = m.userData.beat = null;
  return m;
}

// --- the creatures' shapes (glTF axes: +Z forward, Y up, metres) ------------------------------------------------
function eyes(parts, x, y, z, r, { white = "#ffffff", pupil = "#120a20", look = 0, derp = false, seg = 1 } = {}) {
  for (const s of [-1, 1]) {
    parts.push(P(new THREE.SphereGeometry(r, Math.round(12 * seg), Math.round(8 * seg)), white, M4(s * x, y, z, 0, 0, 0, 1, 1.1, 0.8)));
    const off = derp ? (s < 0 ? [0.4, 0.45] : [-0.3, -0.35]) : [look, 0.1];
    parts.push(P(new THREE.SphereGeometry(r * 0.55, Math.round(10 * seg), Math.round(6 * seg)), pupil, M4(s * (x + r * 0.32) + off[0] * r * 0.4 * s, y + off[1] * r, z + r * 0.45, 0, 0, 0, 1, 1, 0.6)));
    if (seg >= 1) parts.push(P(new THREE.SphereGeometry(r * 0.17, 6, 4), "#ffffff", M4(s * (x + r * 0.42), y + r * 0.35, z + r * 0.62)));
  }
}
function fishGeo(sp) {
  const parts = [], L = sp.len, R = sp.len * 0.24;
  // one egg body, its belly painted lighter below
  const bodyG = strip(new THREE.SphereGeometry(1, 10, 7).applyMatrix4(M4(0, 0, 0, 0, 0, 0, R * 0.8, R, L * 0.5)));
  const bc = new THREE.Color(sp.body), lc = new THREE.Color(sp.belly), cc = new THREE.Color(), bp = bodyG.attributes.position, col = new Float32Array(bp.count * 3);
  for (let i = 0; i < bp.count; i++) cc.copy(bc).lerp(lc, Math.max(0, Math.min(1, (-bp.getY(i) / R) * 1.4 - 0.1))).toArray(col, i * 3);
  bodyG.setAttribute("color", new THREE.BufferAttribute(col, 3));
  parts.push(bodyG);
  // the tail: two lobes, and a fin on the back
  const tail = new THREE.ConeGeometry(R * 0.9, L * 0.42, 3, 1).rotateX(-Math.PI / 2);
  parts.push(P(tail.clone().scale(0.25, 1, 1), sp.fin, M4(0, R * 0.25, -L * 0.62, -0.5, 0, 0)));
  parts.push(P(tail.clone().scale(0.25, 1, 1), sp.fin, M4(0, -R * 0.25, -L * 0.62, 0.5, 0, 0)));
  parts.push(P(new THREE.ConeGeometry(R * 0.55, R * 1.1, 3, 1).scale(0.25, 1, 1), sp.fin, M4(0, R * 1.15, -L * 0.05, -0.5, 0, 0)));
  if (sp.extra) sp.extra(parts, L, R);
  if (!sp.glowEyes) eyes(parts, R * 0.55, R * 0.25, L * 0.3, R * 0.42, { derp: sp.derp, seg: 0.5 });
  return mergeGeometries(parts, false);
}
function glowEyesGeo(sp) {
  const L = sp.len, R = sp.len * 0.24, parts = [];
  for (const s of [-1, 1]) parts.push(strip(new THREE.SphereGeometry(R * 0.36, 10, 6).applyMatrix4(M4(s * R * 0.58, R * 0.28, L * 0.3, 0, 0, 0, 1, 0.9, 0.7))));
  return mergeGeometries(parts, false);
}
const SPECIES = {
  guppy: { name: "Gm Guppies", len: 0.42, body: "#a8ec2a", belly: "#efffb0", fin: "#ff8a3d", min: 1.1, max: 2.8, flee: 4, band: [-1.2, -4], extra: (parts, L, R) => parts.push(P(new THREE.CircleGeometry(R * 0.5, 10, 0, Math.PI), "#ffb340", M4(0, R * 0.9, -L * 0.25, 0, Math.PI / 2, 0))) },
  minnow: { name: "Laser Minnows", len: 0.36, body: "#2a1d4e", belly: "#4f4390", fin: "#141a12", min: 1.6, max: 4.2, flee: 5.5, band: [-5, -12], glowEyes: "#ff2bd6" },
  tetra: { name: "Diamond Tetras", len: 0.34, body: "#9fe0ff", belly: "#e8fbff", fin: "#5fc8ff", min: 1.2, max: 3.2, flee: 4.5, band: [-3, -8], shiny: true },
  squid: { name: "Rocket Squids", len: 0.55, body: "#ff7bd5", belly: "#ffd0ef", fin: "#ff2bd6", min: 0.8, max: 3, flee: 5, band: [-6, -14], jet: true },
};
function squidGeo() {
  const parts = [];
  // a rocket-egg mantle pointing forward, big eyes at the back of it, tentacles trailing behind
  parts.push(P(new THREE.SphereGeometry(1, 10, 7), "#ff7bd5", M4(0, 0, 0.08, 0, 0, 0, 0.12, 0.12, 0.26)));
  parts.push(P(new THREE.ConeGeometry(0.13, 0.14, 4).rotateX(Math.PI / 2), "#ff2bd6", M4(0, 0, 0.36, 0, 0, 0, 1, 0.3, 1)));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(P(new THREE.CylinderGeometry(0.018, 0.008, 0.26, 4).rotateX(Math.PI / 2), "#ffd0ef", M4(Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.28, 0, 0, 0)));
  }
  eyes(parts, 0.07, 0.04, -0.06, 0.05, { seg: 0.6 });
  return mergeGeometries(parts, false);
}
function flameGeo() {
  return strip(new THREE.ConeGeometry(0.05, 0.22, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.48));
}

/** A jelly's bell (the part that pulses) and its trailing tentacles. */
function jellyGeos() {
  const bell = strip(new THREE.SphereGeometry(0.42, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const tent = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, r = 0.26;
    const pts = [];
    for (let k = 0; k <= 6; k++) pts.push(new THREE.Vector3(Math.cos(a) * r * (1 - k * 0.06) + Math.sin(k * 1.3 + i) * 0.05, -k * 0.22, Math.sin(a) * r * (1 - k * 0.06)));
    tent.push(strip(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.016, 3)));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const pts = [0, 1, 2, 3].map((k) => new THREE.Vector3(Math.cos(a) * 0.08, -0.1 - k * 0.18, Math.sin(a) * 0.08 + Math.sin(k) * 0.05));
    tent.push(strip(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.05, 5)));
  }
  return { bell, tent: mergeGeometries(tent, false) };
}

function pufferParts() {
  const body = [], spikes = [];
  body.push(P(new THREE.SphereGeometry(0.42, 16, 11), "#ffcf3d"));
  body.push(P(new THREE.SphereGeometry(0.4, 12, 7), "#fff6c8", M4(0, -0.1, 0.05, 0, 0, 0, 0.92, 0.75, 0.92)));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    body.push(P(new THREE.SphereGeometry(0.06, 6, 4), "#e08a1c", M4(Math.cos(a) * 0.3, 0.3, Math.sin(a) * 0.25 - 0.05, 0, 0, 0, 1, 0.5, 1)));
  }
  body.push(P(new THREE.ConeGeometry(0.16, 0.24, 3).scale(0.25, 1, 1).rotateX(-Math.PI / 2), "#ff8a3d", M4(0, 0, -0.5)));
  for (const s of [-1, 1]) body.push(P(new THREE.CircleGeometry(0.12, 8), "#ff8a3d", M4(s * 0.4, -0.05, 0.05, 0, s * 1.1, 0)));
  // the derp: two big googly eyes looking two ways, a little round mouth
  eyes(body, 0.2, 0.12, 0.3, 0.15, { derp: true });
  body.push(P(new THREE.TorusGeometry(0.05, 0.02, 6, 12), "#7a2a1a", M4(0, -0.08, 0.41)));
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const p = ico.attributes.position, seen = new Set();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    const k = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    if (seen.has(k) || v.z > 0.7) continue;
    seen.add(k);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, v);
    spikes.push(P(new THREE.ConeGeometry(0.04, 0.2, 4).translate(0, 0.48, 0), "#ffe9a8", new THREE.Matrix4().makeRotationFromQuaternion(q)));
  }
  return { body: mergeGeometries(body, false), spikes: mergeGeometries(spikes, false) };
}

function rayGeo() {
  // a manta: a wide diamond, a wing edge stripe, a tail and little horns
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.1);
  shape.quadraticCurveTo(0.9, 0.7, 2.1, -0.15);
  shape.quadraticCurveTo(1.0, -0.45, 0.2, -0.9);
  shape.lineTo(-0.2, -0.9);
  shape.quadraticCurveTo(-1.0, -0.45, -2.1, -0.15);
  shape.quadraticCurveTo(-0.9, 0.7, 0, 1.1);
  const top = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2, curveSegments: 10 });
  top.rotateX(-Math.PI / 2);
  top.translate(0, -0.05, 0);
  // more vertices along the wings so they bend
  const g = strip(top);
  const col = new Float32Array(g.attributes.position.count * 3);
  const pos = g.attributes.position, nrm = g.attributes.normal;
  const dark = new THREE.Color("#2a1d5e"), belly = new THREE.Color("#f2ecff"), edge = new THREE.Color("#00e5ff").multiplyScalar(1.4), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    if (nrm.getY(i) < -0.3) c.copy(belly);
    else if (Math.abs(x) > 1.55 || (Math.abs(x) > 0.5 && z < -0.25)) c.copy(edge);
    else c.copy(dark);
    c.toArray(col, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const parts = [g];
  parts.push(P(new THREE.CylinderGeometry(0.03, 0.01, 1.6, 5).rotateX(Math.PI / 2), "#141a12", M4(0, 0, -1.65)));
  for (const s of [-1, 1]) parts.push(P(new THREE.ConeGeometry(0.07, 0.35, 5).rotateX(Math.PI / 2), "#2a1d5e", M4(s * 0.22, 0, 1.15)));
  eyes(parts, 0.32, 0.12, 0.75, 0.09);
  // the wings need vertices: subdivide by re-tessellating the merged mesh is costly; the extrude's curve segments do
  return mergeGeometries(parts, false);
}

function whaleGeo() {
  // a big friendly toy whale, about 14 m nose to flukes, facing +Z
  const prof = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24; // 0 tail .. 1 nose
    const r = Math.sin(Math.PI * Math.pow(u, 0.75)) * (0.35 + 0.65 * Math.pow(u, 0.4)) * 2.1 + 0.12;
    prof.push(new THREE.Vector2(r, -7 + u * 13.5));
  }
  const lathe = new THREE.LatheGeometry(prof, 28).rotateX(Math.PI / 2); // along Z
  lathe.scale(1, 0.82, 1);
  const g = strip(lathe);
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  const top = new THREE.Color("#3d6fe0"), belly = new THREE.Color("#d4e8ff"), groove = new THREE.Color("#a9c6ef"), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i);
    c.copy(y < -0.35 ? (z > -1 && Math.floor((y + 3) * 3.2) % 2 ? groove : belly) : top);
    c.toArray(col, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const parts = [g];
  // flukes, flippers, a blowhole ring
  const fluke = new THREE.SphereGeometry(1, 14, 8);
  for (const s of [-1, 1]) {
    parts.push(P(fluke.clone(), "#3d6fe0", M4(s * 1.3, 0.1, -7.5, 0, s * 0.5, 0, 1.6, 0.15, 0.7)));
    parts.push(P(fluke.clone(), "#3d6fe0", M4(s * 2.1, -0.9, 2.2, 0, s * -0.4, s * -0.5, 1.5, 0.15, 0.6)));
  }
  parts.push(P(new THREE.TorusGeometry(0.22, 0.07, 6, 14).rotateX(Math.PI / 2), "#2a4fb0", M4(0, 1.62, 3.4)));
  eyes(parts, 1.55, 0.2, 4.4, 0.32);
  return mergeGeometries(parts, false);
}

function clamGeos() {
  const shell = (flip) => {
    const g = new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.38, 0.85);
    if (flip) g.rotateX(Math.PI);
    const s = strip(g);
    const pos = s.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getX(i), pos.getZ(i));
      c.set(Math.floor((a + Math.PI) * 3) % 2 ? "#ff7bd5" : "#ffb3e6");
      c.toArray(col, i * 3);
    }
    s.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return s;
  };
  // the hinge is at the back (-z): shells are built round it
  const lower = shell(true).translate(0, 0, 0.36);
  const upper = shell(false).translate(0, 0, 0.36);
  const eyeParts = [];
  eyes(eyeParts, 0.12, 0.2, 0.58, 0.07);
  return { lower, upper: mergeGeometries([upper, ...eyeParts], false), pearl: strip(new THREE.SphereGeometry(0.11, 12, 8).translate(0, 0.08, 0.36)) };
}

function rockGeo(r, rnd, color) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(r, 1).deleteAttribute("normal").deleteAttribute("uv")); // shared corners: a smooth toy pebble
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const k = 0.82 + 0.3 * hash01(`${v.x.toFixed(2)}|${v.y.toFixed(2)}|${v.z.toFixed(2)}`);
    p.setXYZ(i, v.x * k, v.y * k * 0.8, v.z * k);
  }
  g.computeVertexNormals();
  return P(g, color);
}

/** (a step at a time: engine/breath.js inSteps()) */
export function* sealifeInSteps({ scene, eng, layout, colliders, ocean, player, bus, camera, labels, interact }) {
  const root = new THREE.Group();
  root.name = "sealife";
  scene.add(root);
  const uTime = { value: 0 };
  const rnd = rng(424242);
  const W = ocean.WATER_Y;
  const regs = layout.regionIds;
  const near = []; // things culled by distance: { obj, x, z, r }

  // spots in open water near an island (field between a and b), deterministic
  function spotsNear(region, n, a, b, salt = 1) {
    const out = [];
    const g = layout.islands[region];
    if (!g) return out;
    const rr = rng(Math.floor(hash01(region, salt) * 1e9));
    for (let k = 0; k < 4000 && out.length < n; k++) {
      const x = g.x0 - 30 + rr() * (g.w * g.res + 60), z = g.z0 - 30 + rr() * (g.h * g.res + 60);
      const f = ocean.fieldMin(x, z);
      if (f < a || f > b || layout.regionAt(x, z) !== region) continue;
      if (out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 18 * 18)) continue;
      if (layout.bridges.some((br) => segD(x, z, br.ax, br.az, br.bx, br.bz) < 8)) continue;
      out.push({ x, z, f });
    }
    return out;
  }
  const segD = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };

  // --- reefs: stacks of boulders off every island, crowned with coral (solid) ----------------------------------
  const rockParts = [], reefs = [];
  function addReef(x, z, top, salt) {
    const rr = rng(Math.floor(hash01(`${x.toFixed(1)}|${z.toFixed(1)}`, salt) * 1e9));
    const bed = ocean.seabedAt(x, z);
    let y = bed - 0.6, r = 2.4 + rr() * 0.8;
    const cols = ["#5a3a7a", "#6b4489", "#4a2f68", "#7a4f8e"];
    while (y < top - 0.4) {
      const h = r * 1.3;
      rockParts.push(rockGeo(r, rr, cols[Math.floor(rr() * cols.length)]).translate(x + (rr() - 0.5) * 0.5, y + h * 0.4, z + (rr() - 0.5) * 0.5));
      y += h * 0.7;
      r = Math.max(1.1, r * (0.82 + rr() * 0.1));
    }
    const reef = { x, z, r: 2.2, y0: bed - 1, y1: y + 0.3, top: y + 0.2 };
    ocean.addRock({ x, z, r: reef.r, y0: reef.y0, y1: reef.y1 });
    reefs.push(reef);
    return reef;
  }
  for (const r of regs) {
    yield;
    for (const s of spotsNear(r, 3, 9, 26, 3)) addReef(s.x, s.z, -9 - rnd() * 4, 5);
  }
  // scattered boulders on the sand
  for (const r of regs) {
    yield;
    for (const s of spotsNear(r, 10, 4, 40, 7)) {
      const rr = 0.8 + rnd() * 1.6;
      rockParts.push(rockGeo(rr, rnd, rnd() < 0.5 ? "#3f2a5c" : "#57406f").translate(s.x, ocean.seabedAt(s.x, s.z) + rr * 0.3, s.z));
    }
  }
  yield;
  let rockMesh = null;
  function buildRocks() {
    if (rockMesh) {
      root.remove(rockMesh);
      rockMesh.geometry.dispose();
    }
    if (!rockParts.length) return;
    rockMesh = new THREE.Mesh(mergeGeometries(rockParts, false), toy(undefined, { vertexColors: true, rough: 0.8, rim: PAL.magenta, rimStrength: 0.2, name: "Toy_reef" }));
    rockMesh.name = "reef-rocks";
    root.add(rockMesh);
  }

  // --- coral: branching, tube (glowing tips) and brain coral; kelp; starfish and urchins ------------------------
  const coralSpots = [];
  for (const rf of reefs) for (let i = 0; i < 4; i++) coralSpots.push({ x: rf.x + (rnd() - 0.5) * 2.4, y: rf.top - 0.3, z: rf.z + (rnd() - 0.5) * 2.4, s: 0.7 + rnd() * 0.5 });
  for (const r of regs) for (const s of spotsNear(r, 10, 3, 22, 11)) coralSpots.push({ x: s.x, y: ocean.seabedAt(s.x, s.z) - 0.1, z: s.z, s: 0.8 + rnd() * 0.9 });
  const branchGeo = (() => {
    const parts = [];
    const grow = (x, y, z, dir, len, r, d) => {
      const end = new THREE.Vector3(x, y, z).addScaledVector(dir, len);
      const mid = new THREE.Vector3(x, y, z).lerp(end, 0.5);
      const g = new THREE.CylinderGeometry(r * 0.7, r, len, 5, 1, true);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      g.translate(mid.x, mid.y, mid.z);
      parts.push(P(g, d > 1 ? "#ff5ab8" : "#ff8fd0"));
      if (d <= 0) {
        parts.push(P(new THREE.SphereGeometry(r * 0.9, 5, 3).translate(end.x, end.y, end.z), "#ffd0ef"));
        return;
      }
      for (const a of [-0.6, 0.55]) {
        const nd = dir.clone().applyAxisAngle(new THREE.Vector3(Math.cos(d * 2.1), 0, Math.sin(d * 2.1)), a).normalize();
        grow(end.x, end.y, end.z, nd, len * 0.72, r * 0.72, d - 1);
      }
    };
    grow(0, 0, 0, UP.clone(), 0.55, 0.09, 3);
    return mergeGeometries(parts, false);
  })();
  const tubeGeo = (() => {
    const parts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + i, d = i ? 0.18 + (i % 2) * 0.1 : 0, h = 0.5 + ((i * 37) % 5) * 0.12;
      parts.push(P(new THREE.CylinderGeometry(0.07, 0.09, h, 8, 1, true).translate(Math.cos(a) * d, h / 2, Math.sin(a) * d), "#7a4fd0"));
    }
    return mergeGeometries(parts, false);
  })();
  const tipGeo = (() => {
    const parts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + i, d = i ? 0.18 + (i % 2) * 0.1 : 0, h = 0.5 + ((i * 37) % 5) * 0.12;
      parts.push(strip(new THREE.TorusGeometry(0.07, 0.022, 3, 8).rotateX(Math.PI / 2).translate(Math.cos(a) * d, h, Math.sin(a) * d)));
    }
    return mergeGeometries(parts, false);
  })();
  const brainGeo = (() => {
    const g = new THREE.SphereGeometry(0.45, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.7, 1);
    const s = strip(g);
    const pos = s.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const v = Math.sin(pos.getX(i) * 22 + Math.sin(pos.getZ(i) * 14) * 2.2);
      c.set(v > 0.2 ? "#b2ea55" : "#5fae3a");
      c.toArray(col, i * 3);
    }
    s.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return s;
  })();
  const coralMat = toy(undefined, { vertexColors: true, rough: 0.5, rim: PAL.cyan, rimStrength: 0.3, name: "Toy_coral" });
  // static things are instanced per island (so each set is culled with its island: off screen, or far away)
  const instanced = (geo, mat, list, place, { far = 170, name = "" } = {}) => {
    if (!list.length) return null;
    const by = new Map();
    list.forEach((s, i) => {
      const r = layout.regionAt(s.x, s.z) ?? "sea";
      if (!by.has(r)) by.set(r, []);
      by.get(r).push([s, i]);
    });
    const mx = new THREE.Matrix4();
    let first = null;
    for (const [r, items] of by) {
      const m = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach(([s, i], k) => m.setMatrixAt(k, place(s, mx, i)));
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
      m.name = name ? `${name}-${r}` : "";
      root.add(m);
      const c = m.boundingSphere.center;
      near.push({ obj: m, x: c.x, z: c.z, r: far + m.boundingSphere.radius });
      first ??= m;
    }
    return first;
  };
  const kinds = [[], [], []];
  coralSpots.forEach((s, i) => kinds[i % 3].push(s));
  const placeC = (s, mx, i) => mx.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, i * 2.3, 0)), new THREE.Vector3(s.s, s.s, s.s));
  instanced(branchGeo, coralMat, kinds[0], placeC, { name: "coral-branch" });
  instanced(tubeGeo, coralMat, kinds[1], placeC, { name: "coral-tube" });
  instanced(tipGeo, neon("#c6f000", 2.4, { name: "coralTips" }), kinds[1], placeC, { name: "coral-tips" });
  instanced(brainGeo, coralMat, kinds[2], placeC, { name: "coral-brain" });
  // kelp: ribbons in patches near every island, parting round you
  const kelpSpots = [];
  for (const r of regs)
    for (const s of spotsNear(r, 4, 6, 28, 13))
      for (let i = 0; i < 26; i++) {
        const x = s.x + (rnd() - 0.5) * 14, z = s.z + (rnd() - 0.5) * 14;
        if (ocean.rockAt(x, ocean.seabedAt(x, z) + 1, z, 0.5)) continue;
        kelpSpots.push({ x, z, h: 7 + rnd() * 9, a: rnd() * Math.PI });
      }
  const kelpGeo = (() => {
    const g = new THREE.PlaneGeometry(0.55, 1, 1, 10).translate(0, 0.5, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (1 - pos.getY(i) * 0.4) + Math.sin(pos.getY(i) * 9) * 0.06);
    g.computeVertexNormals();
    const s = strip(g);
    const col = new Float32Array(s.attributes.position.count * 3), c = new THREE.Color(), lo = new THREE.Color("#1f5a3a"), hi = new THREE.Color("#7fd04a");
    for (let i = 0; i < s.attributes.position.count; i++) {
      c.copy(lo).lerp(hi, s.attributes.position.getY(i));
      c.toArray(col, i * 3);
    }
    s.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return s;
  })();
  const kelpMat = swimMat("kelp", uTime, { instanced: true, rough: 0.6, rim: PAL.acid, rimStrength: 0.25 });
  kelpMat.side = THREE.DoubleSide;
  instanced(kelpGeo, kelpMat, kelpSpots, (s, mx) => mx.compose(new THREE.Vector3(s.x, ocean.seabedAt(s.x, s.z) - 0.2, s.z), new THREE.Quaternion().setFromAxisAngle(UP, s.a), new THREE.Vector3(1, s.h, 1)), { name: "kelp", far: 190 });
  // starfish and urchins on the sand round the reefs
  const starGeo = (() => {
    const sh = new THREE.Shape();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2, r = i % 2 ? 0.1 : 0.26;
      i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    return P(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }).rotateX(-Math.PI / 2), "#ff8a3d");
  })();
  const urchinGeo = (() => {
    const parts = [P(new THREE.SphereGeometry(0.16, 8, 6), "#2a1d4e")];
    const ico = new THREE.IcosahedronGeometry(1, 1).attributes.position;
    for (let i = 0; i < ico.count; i += 2) {
      const v = new THREE.Vector3().fromBufferAttribute(ico, i).normalize();
      if (v.y < -0.3) continue;
      parts.push(P(new THREE.ConeGeometry(0.02, 0.32, 3).translate(0, 0.3, 0), "#7a4fd0", new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, v))));
    }
    return mergeGeometries(parts, false);
  })();
  const bedThings = [[], []];
  for (const rf of reefs)
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2, d = 3 + rnd() * 4, x = rf.x + Math.cos(a) * d, z = rf.z + Math.sin(a) * d;
      bedThings[i % 2].push({ x, y: ocean.seabedAt(x, z), z, s: 0.8 + rnd() * 0.6 });
    }
  instanced(starGeo, coralMat, bedThings[0], placeC, { name: "starfish", far: 110 });
  instanced(urchinGeo, coralMat, bedThings[1], placeC, { name: "urchins", far: 110 });

  // --- schools of fish (boids) ---------------------------------------------------------------------------------
  const schools = [];
  const mxT = new THREE.Matrix4(), qT = new THREE.Quaternion(), eT = new THREE.Euler(0, 0, 0, "YXZ"), vS = new THREE.Vector3(), vP = new THREE.Vector3();
  function makeSchool(kind, n, home, region) {
    const sp = SPECIES[kind];
    const geo = kind === "squid" ? squidGeo() : fishGeo(sp);
    const beat = new Float32Array(n), phase = new Float32Array(n);
    for (let i = 0; i < n; i++) (phase[i] = rnd() * 6.28), (beat[i] = 0.8 + rnd() * 0.4);
    geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
    geo.setAttribute("aBeat", new THREE.InstancedBufferAttribute(beat, 1));
    const mat = swimMat("fish", uTime, { instanced: true, rim: sp.shiny ? "#ffffff" : PAL.cyan, rimStrength: sp.shiny ? 0.7 : 0.35, rough: sp.shiny ? 0.12 : 0.32 });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = `school-${kind}`;
    root.add(mesh);
    let glow = null;
    if (sp.glowEyes || sp.jet) {
      glow = new THREE.InstancedMesh(sp.jet ? flameGeo() : glowEyesGeo(sp), neon(sp.jet ? "#ffb340" : sp.glowEyes, 2.6, { name: `${kind}Glow` }), n);
      glow.instanceMatrix = mesh.instanceMatrix; // the same matrices: eyes (or flames) ride their fish
      glow.frustumCulled = false;
      root.add(glow);
    }
    const s = { kind, sp, n, mesh, glow, home, region, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), goal: new THREE.Vector3(), ring: 0, curious: 0, jet: new Float32Array(n), cx: home.x, cy: 0, cz: home.z, seen: false, flash: 0 };
    const y0 = W + (sp.band[0] + sp.band[1]) / 2;
    for (let i = 0; i < n; i++) {
      s.pos[i * 3] = home.x + (rnd() - 0.5) * 4;
      s.pos[i * 3 + 1] = y0 + (rnd() - 0.5) * 2;
      s.pos[i * 3 + 2] = home.z + (rnd() - 0.5) * 4;
      s.vel[i * 3] = (rnd() - 0.5) * sp.min;
      s.vel[i * 3 + 2] = (rnd() - 0.5) * sp.min;
    }
    s.cy = y0;
    schools.push(s);
    if (kind === "guppy") {
      s.off = interact.add({
        id: `sea:gm:${schools.length}`,
        at: () => vS.set(s.cx, s.cy, s.cz),
        radius: 5,
        verb: "Say gm to",
        label: "the Gm Guppies",
        priority: 0.2,
        enabled: () => s.seen && s.ring <= 0,
        onInteract: () => gmGuppies(s),
      });
    }
    return s;
  }
  const schoolPlan = { town: ["guppy", "guppy", "tetra"], forge: ["tetra", "minnow", "squid"], kingdom: ["guppy", "minnow"], valley: ["guppy", "tetra", "squid"], frontier: ["minnow", "guppy"], sendlings: ["guppy", "tetra"] };
  const NFISH = { guppy: 16, minnow: 20, tetra: 14, squid: 9 };
  for (const r of regs) {
    yield;
    const plan = schoolPlan[r] ?? schoolPlan[islandOf(r)] ?? ["guppy"]; // (a Sendy Universe district: its island's fish)
    const spots = spotsNear(r, plan.length, 7, 30, 17);
    plan.forEach((k, i) => spots[i] && makeSchool(k, NFISH[k], spots[i], r));
  }
  const gmTag = document.createElement("div");
  gmTag.className = "meta-bubble meta-sea-gm";
  gmTag.textContent = "gm! gm! gm! 🌅";
  gmTag.hidden = true;
  const gmAnchor = new THREE.Vector3();
  const gmLabel = labels.add({ anchor: gmAnchor, el: gmTag, y: 0, far: 40, priority: 3 });
  let gmUntil = 0;
  function gmGuppies(s) {
    s.ring = 5;
    Chip.play("gm");
    gmTag.hidden = false;
    gmLabel.force = true;
    gmUntil = performance.now() + 3500;
    bus.emit("seaGm", { region: s.region });
  }
  Chip.define("gm", (c, o) => [784, 988, 1175, 1568].forEach((f, i) => Chip.voice(c, o, { type: i % 2 ? "triangle" : "square", f0: f, at: i * 0.07, d: 0.12, g: 0.03 })));
  Chip.define("puff", (c, o) => {
    Chip.voice(c, o, { type: "triangle", f0: 180, f1: 520, d: 0.18, g: 0.06 });
    Chip.noise(c, o, { d: 0.15, g: 0.02, hp: 1200 });
  });
  Chip.define("derp", (c, o) => [330, 247].forEach((f, i) => Chip.voice(c, o, { type: "square", f0: f, f1: f * 0.9, at: i * 0.1, d: 0.1, g: 0.03 })));
  Chip.define("clamShut", (c, o) => {
    Chip.voice(c, o, { type: "triangle", f0: 140, f1: 90, d: 0.09, g: 0.07 });
    Chip.noise(c, o, { d: 0.05, g: 0.02, hp: 900 });
  });
  Chip.define("boop", (c, o) => Chip.voice(c, o, { type: "sine", f0: 660, f1: 1320, d: 0.16, g: 0.04 }));
  Chip.define("whale", (c, o) => {
    Chip.voice(c, o, { type: "sine", f0: 140, f1: 260, d: 0.9, g: 0.05 });
    Chip.voice(c, o, { type: "triangle", f0: 220, f1: 130, at: 0.8, d: 1.0, g: 0.04 });
  });
  Chip.define("squidJet", (c, o) => {
    Chip.noise(c, o, { d: 0.12, g: 0.015, hp: 1800 });
    Chip.voice(c, o, { type: "square", f0: 600, f1: 1400, d: 0.09, g: 0.015 });
  });

  function stepSchool(s, dt, t, me, meSpeed, reduced) {
    const sp = s.sp, n = s.n, p = s.pos, v = s.vel;
    // the school's wandering goal: a slow loop round its home, in its depth band
    const surfH = ocean.surfaceAt(s.home.x, s.home.z);
    const yTop = surfH + sp.band[0], yBot = Math.max(surfH + sp.band[1], ocean.seabedAt(s.home.x, s.home.z) + 1.5);
    const gx = s.home.x + Math.sin(t * 0.07 + s.home.x) * 9, gz = s.home.z + Math.cos(t * 0.05 + s.home.z) * 9;
    const gy = (yTop + yBot) / 2 + Math.sin(t * 0.11 + s.home.z) * (yTop - yBot) * 0.35;
    const dMe = Math.hypot(me.x - s.cx, me.y + 0.85 - s.cy, me.z - s.cz);
    // a gm: they ring round you; keep still near them and the curious ones come close
    if (s.ring > 0) s.ring -= dt;
    if (s.kind === "guppy" && dMe < 9 && meSpeed < 0.35 && player.state.swim) s.curious = Math.min(4, s.curious + dt);
    else s.curious = Math.max(0, s.curious - dt * 2);
    let tx = gx, ty = gy, tz = gz, tw = 0.6;
    if (s.ring > 0 || s.curious > 2) (tx = me.x), (ty = me.y + 1), (tz = me.z), (tw = 1.6);
    let cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0;
    for (let i = 0; i < n; i++) {
      cx += p[i * 3];
      cy += p[i * 3 + 1];
      cz += p[i * 3 + 2];
      ax += v[i * 3];
      ay += v[i * 3 + 1];
      az += v[i * 3 + 2];
    }
    cx /= n;
    cy /= n;
    cz /= n;
    ax /= n;
    ay /= n;
    az /= n;
    s.cx = cx;
    s.cy = cy;
    s.cz = cz;
    const fleeR = sp.flee * (meSpeed > 4 ? 1.5 : 1);
    for (let i = 0; i < n; i++) {
      const ix = i * 3;
      let fx = 0, fy = 0, fz = 0;
      // cohesion and the goal
      fx += (cx - p[ix]) * 0.6 + (tx - p[ix]) * tw * 0.25;
      fy += (cy - p[ix + 1]) * 0.6 + (ty - p[ix + 1]) * tw * 0.25;
      fz += (cz - p[ix + 2]) * 0.6 + (tz - p[ix + 2]) * tw * 0.25;
      // a ring round you when you say gm (each fish its own spot on it)
      if (s.ring > 0) {
        const a = (i / n) * Math.PI * 2 + t * 1.2;
        fx += (me.x + Math.cos(a) * 1.8 - p[ix]) * 3;
        fy += (me.y + 1.2 + Math.sin(a * 2) * 0.3 - p[ix + 1]) * 3;
        fz += (me.z + Math.sin(a) * 1.8 - p[ix + 2]) * 3;
      }
      // alignment
      fx += (ax - v[ix]) * 0.8;
      fy += (ay - v[ix + 1]) * 0.8;
      fz += (az - v[ix + 2]) * 0.8;
      // separation
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const dx = p[ix] - p[j * 3], dy = p[ix + 1] - p[j * 3 + 1], dz = p[ix + 2] - p[j * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 0.36 && d2 > 1e-6) {
          const k = (0.36 - d2) * 14;
          fx += dx * k;
          fy += dy * k;
          fz += dz * k;
        }
      }
      // you: flee (unless they're ringing round you)
      const ex = p[ix] - me.x, ey = p[ix + 1] - (me.y + 0.85), ez = p[ix + 2] - me.z, ed = Math.hypot(ex, ey, ez);
      if (ed < fleeR && s.ring <= 0 && s.curious < 2) {
        const k = ((fleeR - ed) / fleeR) * 22 / (ed + 0.1);
        fx += ex * k;
        fy += ey * k * 0.5;
        fz += ez * k;
        if (sp.jet && s.jet[i] <= 0 && ed < fleeR * 0.7) {
          s.jet[i] = 1.2;
          s.flash = 0.4;
        }
      }
      // the water's bounds: under the surface, over the sand, out of the rock
      const sy = ocean.surfaceAt(p[ix], p[ix + 2]) - 0.35;
      if (p[ix + 1] > sy) fy -= (p[ix + 1] - sy) * 12;
      const by = ocean.seabedAt(p[ix], p[ix + 2]) + 0.6;
      if (p[ix + 1] < by) fy += (by - p[ix + 1]) * 12;
      if (ocean.rockAt(p[ix] + v[ix] * 0.6, p[ix + 1], p[ix + 2] + v[ix + 2] * 0.6, 0.4)) {
        const f0 = ocean.fieldMin(p[ix], p[ix + 2]);
        const gx2 = ocean.fieldMin(p[ix] + 0.8, p[ix + 2]) - f0, gz2 = ocean.fieldMin(p[ix], p[ix + 2] + 0.8) - f0, gl = Math.hypot(gx2, gz2) || 1;
        fx += (gx2 / gl) * 18;
        fz += (gz2 / gl) * 18;
        fy -= 4;
      }
      v[ix] += fx * dt;
      v[ix + 1] += fy * dt;
      v[ix + 2] += fz * dt;
      // speed between the species' limits (a squid's jet: a burst)
      let max = sp.max;
      if (s.jet[i] > 0) {
        s.jet[i] -= dt;
        max = sp.max * 2.6;
      }
      const sp2 = Math.hypot(v[ix], v[ix + 1], v[ix + 2]);
      const lim = sp2 > max ? max / sp2 : sp2 < sp.min ? sp.min / (sp2 || 1) : 1;
      v[ix] *= lim;
      v[ix + 1] *= lim * 0.6;
      v[ix + 2] *= lim;
      p[ix] += v[ix] * dt;
      p[ix + 1] += v[ix + 1] * dt;
      p[ix + 2] += v[ix + 2] * dt;
      // pointing where it swims
      const h = Math.hypot(v[ix], v[ix + 2]);
      eT.set(-Math.atan2(v[ix + 1], h) * 0.8, Math.atan2(v[ix], v[ix + 2]), 0);
      qT.setFromEuler(eT);
      vP.set(p[ix], p[ix + 1], p[ix + 2]);
      const sc = s.kind === "squid" && s.jet[i] > 0 ? 1.15 : 1;
      vS.set(sc, s.kind === "squid" && s.jet[i] > 0 ? 0.85 : 1, sc);
      mxT.compose(vP, qT, vS);
      s.mesh.setMatrixAt(i, mxT);
    }
    s.mesh.instanceMatrix.needsUpdate = true;
    if (s.glow && s.kind === "squid") s.glow.visible = s.flash > 0 || reduced === false;
    if (s.flash > 0) {
      if (s.flash === 0.4 && (s.cx - me.x) ** 2 + (s.cz - me.z) ** 2 < 400) Chip.play("squidJet", { at: { x: s.cx, y: s.cy ?? me.y, z: s.cz }, ref: 3, range: 30, id: "sea" });
      s.flash -= dt;
    }
  }

  // --- moon jellies ----------------------------------------------------------------------------------------------
  const jellies = [];
  const jg = jellyGeos();
  const jellySpots = [];
  for (const r of regs) for (const s of spotsNear(r, 2, 10, 34, 23)) jellySpots.push(s);
  const NJ = jellySpots.length;
  const bellMat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#ff9ae0"), emissive: new THREE.Color("#ff2bd6"), emissiveIntensity: 0.9, roughness: 0.2, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false });
  bellMat.name = "Glass_jelly";
  const bells = NJ ? new THREE.InstancedMesh(jg.bell, bellMat, NJ) : null;
  const tents = NJ ? new THREE.InstancedMesh(jg.tent, neon("#9fe0ff", 1.8, { name: "jellyTent" }), NJ) : null;
  if (bells) {
    bells.frustumCulled = tents.frustumCulled = false;
    bells.renderOrder = 3;
    root.add(bells, tents);
    jellySpots.forEach((s, i) => {
      const j = { i, x: s.x, z: s.z, hx: s.x, hz: s.z, y: W - 5 - rnd() * 6, vy: 0, ph: rnd() * 6, boost: 0, cool: 0 };
      jellies.push(j);
      j.off = interact.add({ id: `sea:jelly:${i}`, at: () => vS.set(j.x, j.y, j.z), radius: 3.2, verb: "Boop", label: "a Moon Jelly", priority: 0.1, onInteract: () => ((j.boost = 2.5), Chip.play("boop", { at: j, ref: 4, id: "sea" }), ocean.bubbles(j.x, j.y, j.z, 6, 0.6)) });
    });
  }
  function stepJellies(dt, t, me) {
    if (!bells) return;
    for (const j of jellies) {
      const pulse = Math.max(0, Math.sin(t * (1.6 + j.boost) + j.ph));
      const d = Math.hypot(j.x - me.x, j.y - me.y - 0.9, j.z - me.z);
      if (d < 2.6) {
        j.x += ((j.x - me.x) / (d + 0.1)) * dt * 1.2;
        j.z += ((j.z - me.z) / (d + 0.1)) * dt * 1.2;
        j.boost = Math.max(j.boost, 1);
      }
      j.boost = Math.max(0, j.boost - dt * 0.5);
      // up toward the moon on each pulse, a slow sink between; drifting home
      j.vy += (pulse * pulse * (1.2 + j.boost) - 0.35) * dt;
      j.vy *= 1 - dt * 0.8;
      j.y += j.vy * dt;
      const top = ocean.surfaceAt(j.x, j.z) - 1.2, bot = Math.max(W - 14, ocean.seabedAt(j.x, j.z) + 2);
      if (j.y > top) (j.y = top), (j.vy = -0.3);
      if (j.y < bot) (j.y = bot), (j.vy = 0.3);
      j.x += (j.hx + Math.sin(t * 0.03 + j.ph) * 6 - j.x) * dt * 0.05;
      j.z += (j.hz + Math.cos(t * 0.025 + j.ph) * 6 - j.z) * dt * 0.05;
      const sq = 1 + pulse * 0.18;
      vP.set(j.x, j.y, j.z);
      qT.setFromAxisAngle(UP, t * 0.1 + j.ph);
      vS.set(sq, 1 / sq, sq);
      mxT.compose(vP, qT, vS);
      bells.setMatrixAt(j.i, mxT);
      vS.set(1, 1 + pulse * 0.1, 1);
      mxT.compose(vP, qT, vS);
      tents.setMatrixAt(j.i, mxT);
    }
    bells.instanceMatrix.needsUpdate = tents.instanceMatrix.needsUpdate = true;
    bellMat.emissiveIntensity = 0.7 + 0.3 * Math.sin(t * 2);
  }

  // --- derp puffers ------------------------------------------------------------------------------------------------
  const pf = pufferParts();
  const pufferMat = toy(undefined, { vertexColors: true, rough: 0.35, rim: PAL.gold, rimStrength: 0.35, name: "Toy_puffer" });
  const puffers = [];
  for (const r of regs)
    for (const s of spotsNear(r, 1, 5, 22, 29)) {
      const g = new THREE.Group();
      g.name = "puffer";
      const body = new THREE.Mesh(pf.body, pufferMat);
      const spikes = new THREE.Mesh(pf.spikes, pufferMat);
      spikes.scale.setScalar(0.4);
      g.add(body, spikes);
      root.add(g);
      const pu = { g, body, spikes, hx: s.x, hz: s.z, x: s.x, y: W - 3 - rnd() * 4, z: s.z, puff: 0, want: 0, t: 0, ph: rnd() * 6, ry: rnd() * 6 };
      puffers.push(pu);
      near.push({ obj: g, x: s.x, z: s.z, r: 80 });
      pu.off = interact.add({ id: `sea:puffer:${puffers.length}`, at: () => vS.set(pu.x, pu.y, pu.z), radius: 3, verb: "Poke", label: "a Derp Puffer", priority: 0.1, onInteract: () => ((pu.t = 4), Chip.play("derp", { at: pu, ref: 4, id: "sea" }), ocean.bubbles(pu.x, pu.y, pu.z, 5, 0.5)) });
    }
  function stepPuffers(dt, t, me) {
    for (const pu of puffers) {
      if (!pu.g.visible) continue;
      const d = Math.hypot(pu.x - me.x, pu.y - me.y - 0.85, pu.z - me.z);
      if (d < 3.2) pu.t = Math.max(pu.t, 3);
      pu.t = Math.max(0, pu.t - dt);
      const want = pu.t > 0 ? 1 : 0;
      if (want && !pu.want) Chip.play("puff", { at: pu, ref: 2, range: 20, id: "sea" });
      pu.want = want;
      pu.puff += (want - pu.puff) * Math.min(1, dt * (want ? 9 : 1.5));
      // a lazy drift round home, looking at you when you're close
      pu.x += (pu.hx + Math.sin(t * 0.13 + pu.ph) * 3 - pu.x) * dt * 0.3;
      pu.z += (pu.hz + Math.cos(t * 0.11 + pu.ph) * 3 - pu.z) * dt * 0.3;
      pu.y += Math.sin(t * 0.9 + pu.ph) * dt * 0.15;
      const look = d < 8 ? Math.atan2(me.x - pu.x, me.z - pu.z) : t * 0.2 + pu.ph;
      pu.ry += Math.atan2(Math.sin(look - pu.ry), Math.cos(look - pu.ry)) * Math.min(1, dt * 2);
      const k = 1 + pu.puff * 0.85;
      pu.g.position.set(pu.x, pu.y, pu.z);
      pu.g.rotation.set(0, pu.ry, Math.sin(t * 2 + pu.ph) * 0.08);
      pu.body.scale.setScalar(k);
      pu.spikes.scale.setScalar(0.4 + pu.puff * 1.45);
    }
  }

  // --- HODL clams on the reefs ------------------------------------------------------------------------------------
  const cg = clamGeos();
  const clamSpots = reefs.map((rf) => ({ x: rf.x + 0.6, y: rf.top - 0.15, z: rf.z - 0.4 }));
  const clams = [];
  const NC = clamSpots.length;
  const clamMat = toy(undefined, { vertexColors: true, rough: 0.35, rim: PAL.pink, rimStrength: 0.35, name: "Toy_clam" });
  const lowerI = NC ? new THREE.InstancedMesh(cg.lower, clamMat, NC) : null;
  const upperI = NC ? new THREE.InstancedMesh(cg.upper, clamMat, NC) : null;
  const pearlI = NC ? new THREE.InstancedMesh(cg.pearl, neon("#f6f2ff", 2.2, { name: "pearl" }), NC) : null;
  if (NC) {
    root.add(lowerI, upperI, pearlI);
    clamSpots.forEach((s, i) => {
      const c = { i, ...s, ry: rnd() * 6, open: 0.5, shut: 0, said: 0 };
      clams.push(c);
      c.off = interact.add({ id: `sea:clam:${i}`, at: c, radius: 3, verb: "Knock on", label: "a HODL Clam", priority: 0.1, onInteract: () => knock(c) });
    });
    for (const m of [lowerI, upperI, pearlI]) m.frustumCulled = false; // (their matrices move: no stale bounds)
  }
  const clamTag = document.createElement("div");
  clamTag.className = "meta-bubble meta-sea-clam";
  clamTag.hidden = true;
  const clamAnchor = new THREE.Vector3();
  const clamLabel = labels.add({ anchor: clamAnchor, el: clamTag, y: 0.9, far: 30, priority: 3 });
  let clamUntil = 0;
  const HODL = ["HODL.", "Never opening. Diamond shell.", "This pearl? Not for sale. Not for anything.", "Paper hands? Never heard of them.", "I'll open when I feel like it. (Never.)"];
  function knock(c) {
    c.shut = 4;
    Chip.play("clamShut");
    clamTag.textContent = HODL[c.said++ % HODL.length];
    clamTag.hidden = false;
    clamLabel.force = true;
    clamAnchor.set(c.x, c.y, c.z);
    clamUntil = performance.now() + 2600;
  }
  const hinge = new THREE.Matrix4(), tmpM = new THREE.Matrix4(), rotM = new THREE.Matrix4();
  function stepClams(dt, t, me) {
    if (!NC) return;
    for (const c of clams) {
      const d = Math.hypot(c.x - me.x, c.y - me.y - 0.85, c.z - me.z);
      if (d < 3.5 && c.shut <= 0 && c.open > 0.3) Chip.play("clamShut", { at: c, ref: 3, id: "clam" });
      if (d < 3.5) c.shut = Math.max(c.shut, 2.5);
      c.shut = Math.max(0, c.shut - dt);
      const want = c.shut > 0 ? 0 : 0.55 + 0.1 * Math.sin(t * 0.8 + c.i);
      c.open += (want - c.open) * Math.min(1, dt * (want < c.open ? 14 : 1.2));
      vP.set(c.x, c.y, c.z);
      qT.setFromAxisAngle(UP, c.ry);
      vS.set(1, 1, 1);
      mxT.compose(vP, qT, vS);
      lowerI.setMatrixAt(c.i, mxT);
      pearlI.setMatrixAt(c.i, mxT);
      // the lid turns on its hinge at the back
      hinge.makeTranslation(0, 0, 0.0);
      rotM.makeRotationX(-c.open * 0.9);
      tmpM.multiplyMatrices(mxT, rotM);
      upperI.setMatrixAt(c.i, tmpM);
    }
    lowerI.instanceMatrix.needsUpdate = upperI.instanceMatrix.needsUpdate = pearlI.instanceMatrix.needsUpdate = true;
  }

  // --- mantas -------------------------------------------------------------------------------------------------------
  const rayG = rayGeo();
  const mantas = [];
  const RAYS = ["kingdom", "valley", "frontier", "forge"]; // (off these islands' shores; in the Crystal Palace's world, off a district of each)
  for (const r of layout.kind === "spiral" ? RAYS.map((i) => regs.find((x) => islandOf(x) === i)).filter(Boolean) : RAYS.filter((x) => regs.includes(x))) {
    const s = spotsNear(r, 1, 18, 40, 31)[0];
    if (!s) continue;
    const mat = swimMat("ray", uTime, { rim: PAL.cyan, rimStrength: 0.4 });
    const ph = rnd() * 6;
    mat.onBeforeCompile = ((orig) => (sh, rr) => {
      orig(sh, rr);
      sh.uniforms.aPhase = { value: ph };
      sh.uniforms.aBeat = { value: 1 };
    })(mat.onBeforeCompile);
    const m = new THREE.Mesh(rayG, mat);
    m.name = "manta";
    root.add(m);
    mantas.push({ m, cx: s.x, cz: s.z, r: 10 + rnd() * 8, y: W - 6 - rnd() * 5, a: rnd() * 6, dir: rnd() < 0.5 ? 1 : -1, veer: 0 });
    near.push({ obj: m, x: s.x, z: s.z, r: 110 });
  }
  function stepMantas(dt, t, me) {
    for (const k of mantas) {
      if (!k.m.visible) continue;
      const px = k.m.position.x, pz = k.m.position.z;
      const d = Math.hypot(px - me.x, k.y - me.y, pz - me.z);
      k.veer += ((d < 7 ? 1 : 0) - k.veer) * Math.min(1, dt * 1.5);
      k.a += dt * k.dir * (0.11 + k.veer * 0.08);
      const r = k.r + k.veer * 6;
      const x = k.cx + Math.cos(k.a) * r, z = k.cz + Math.sin(k.a) * r, y = k.y + Math.sin(k.a * 2) * 1.2 - k.veer * 1.5;
      const yaw = Math.atan2(x - px, z - pz);
      k.m.position.set(x, y, z);
      k.m.rotation.set(Math.sin(k.a * 2) * -0.15, isFinite(yaw) ? yaw : 0, -k.dir * 0.25);
    }
  }

  // --- a passing whale: a long loop round the islands, up to blow now and then -------------------------------------
  const whaleMat = swimMat("whale", uTime, { rim: PAL.diamond, rimStrength: 0.35 });
  whaleMat.onBeforeCompile = ((orig) => (sh, rr) => {
    orig(sh, rr);
    sh.uniforms.aPhase = { value: 0 };
    sh.uniforms.aBeat = { value: 1 };
  })(whaleMat.onBeforeCompile);
  const whale = new THREE.Mesh(whaleGeo(), whaleMat);
  whale.name = "whale";
  root.add(whale);
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const WH = { cx: (bx0 + bx1) / 2, cz: (bz0 + bz1) / 2, rx: (bx1 - bx0) / 2 + 75, rz: (bz1 - bz0) / 2 + 75, a: 0.6, blowAt: 0, up: 0 };
  function stepWhale(dt, t, me, reduced) {
    WH.a += dt * 0.012;
    const surfacing = Math.max(0, Math.sin(WH.a * 5.5)) ** 6; // up to the surface a few times a lap
    const x = WH.cx + Math.cos(WH.a) * WH.rx, z = WH.cz + Math.sin(WH.a) * WH.rz;
    const y = W - 11 + surfacing * 9.5;
    const nx = WH.cx + Math.cos(WH.a + 0.01) * WH.rx, nz = WH.cz + Math.sin(WH.a + 0.01) * WH.rz;
    whale.position.set(x, y, z);
    whale.rotation.set(-Math.cos(WH.a * 5.5) * surfacing * 0.15, Math.atan2(nx - x, nz - z), 0);
    WH.blowAt -= dt;
    if (surfacing > 0.9 && WH.blowAt <= 0) {
      WH.blowAt = 6;
      const bx = x + Math.sin(whale.rotation.y) * 3.4, bz = z + Math.cos(whale.rotation.y) * 3.4;
      if ((bx - me.x) ** 2 + (bz - me.z) ** 2 < 160 * 160) {
        ocean.splash(bx, bz, 0.9, reduced);
        Chip.play("whale", { at: { x: bx, y: whale.position.y + 1, z: bz }, ref: 16, rolloff: 0.7, range: 120, id: "whale" }); // (from its blowhole: 3D sound)
      }
    }
  }

  // --- the talking sea NPCs (npcs.js spawns them; their spots and moves are here) ---------------------------------
  const seaIds = new Set();
  const DEPTH = { fren: 0, anon: 6, wen: 13 }; // m under the surface (a reef NPC stands on its reef)
  function seaPost(n) {
    seaIds.add(n.id);
    const home = n.home ?? {};
    const pl = home.near && home.near !== "launchpad" ? layout.places.get(home.near) : null;
    const cx = pl ? pl.x : layout.launchpad.x, cz = pl ? pl.z : layout.launchpad.z;
    const region = layout.kind === "spiral" ? pl?.region ?? layout.launchpad.region : home.region; // (Sendy Universe: its home's district)
    // the open water off that place's shore: the nearest spot whose field is 7..10 m out
    let best = null, bd = Infinity;
    const rr = rng(Math.floor(hash01(n.id, 41) * 1e9));
    for (let k = 0; k < 900; k++) {
      const a = rr() * Math.PI * 2, d = 10 + rr() * 70;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const f = ocean.fieldMin(x, z);
      if (f < 7 || f > 11 || layout.regionAt(x, z) !== region) continue;
      if (layout.bridges.some((b) => segD(x, z, b.ax, b.az, b.bx, b.bz) < 9)) continue;
      if (reefs.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < 36)) continue;
      if (d < bd) (bd = d), (best = { x, z });
    }
    // (none that near: its home is far inland, Sendy Universe's one land: the nearest such water off its district's shore)
    const g = best ? null : layout.islands[region];
    for (let k = 0; g && k < 3000; k++) {
      const x = g.x0 + rr() * g.w * g.res, z = g.z0 + rr() * g.h * g.res;
      const f = ocean.fieldMin(x, z), d = Math.hypot(x - cx, z - cz);
      if (f < 7 || f > 11 || d >= bd || layout.regionAt(x, z) !== region) continue;
      if (reefs.some((r) => (r.x - x) ** 2 + (r.z - z) ** 2 < 36)) continue;
      (bd = d), (best = { x, z });
    }
    best ??= { x: cx + 40, z: cz };
    const depth = home.depth ?? DEPTH[n.id] ?? 4;
    let y;
    if (home.reef) {
      const rf = addReef(best.x, best.z, W - (home.depth ?? 6.5), 77);
      buildRocks();
      y = rf.top;
    } else y = depth <= 0.5 ? W - 0.95 : W - depth;
    const ry = Math.atan2(cx - best.x, cz - best.z) + Math.PI; // facing out to sea: the side people swim up from
    n.sea = { x: best.x, y, z: best.z, depth, reef: Boolean(home.reef), surface: depth <= 0.5, ph: hash01(n.id) * 6, a: 0 };
    return { x: best.x, y, z: best.z, ry };
  }
  function npcMove(n, dt, t, facing) {
    const s = n.sea;
    if (!s) return "Idle";
    let want = "Idle";
    if (!facing) {
      if (s.reef) {
        // a crab's walk: side to side along its reef top
        const k = Math.sin(t * 0.35 + s.ph);
        const ax = Math.cos(s.ph), az = Math.sin(s.ph);
        const x = n.post.x + ax * k * 1.1, z = n.post.z + az * k * 1.1;
        if (Math.abs(Math.cos(t * 0.35 + s.ph)) > 0.15) want = "Walk";
        n.pos.x = x;
        n.pos.z = z;
        n.ry += Math.atan2(Math.sin(Math.atan2(az, -ax) - n.ry), Math.cos(Math.atan2(az, -ax) - n.ry)) * Math.min(1, dt * 3);
      } else {
        // a slow loop round its spot
        s.a += dt * (s.surface ? 0.12 : 0.08);
        const r = s.surface ? 2.6 : 1.6;
        const x = n.post.x + Math.cos(s.a + s.ph) * r, z = n.post.z + Math.sin(s.a + s.ph) * r;
        const yaw = Math.atan2(x - n.pos.x, z - n.pos.z);
        if (Math.hypot(x - n.pos.x, z - n.pos.z) > 1e-4) n.ry += Math.atan2(Math.sin(yaw - n.ry), Math.cos(yaw - n.ry)) * Math.min(1, dt * 2);
        n.pos.x = x;
        n.pos.z = z;
        want = "Walk";
      }
    }
    // riding the waves at the surface, a gentle hover under it
    if (s.surface) n.pos.y = ocean.surfaceAt(n.pos.x, n.pos.z) - 0.95;
    else if (!s.reef) n.pos.y = n.post.y + Math.sin(t * 0.8 + s.ph) * 0.25;
    else n.pos.y = n.post.y;
    return want;
  }
  function spotNear(n) {
    const s = n.sea;
    for (const off of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI]) {
      const a = n.ry + off;
      const x = n.pos.x + Math.sin(a) * 2.8, z = n.pos.z + Math.cos(a) * 2.8;
      const y = s?.surface ? W - 1.0 : (s?.reef ? n.pos.y + 0.3 : n.pos.y);
      if (ocean.rockAt(x, y + 0.85, z, 0.5)) continue;
      return { x, y, z, ry: Math.atan2(n.pos.x - x, n.pos.z - z) };
    }
    return { x: n.pos.x, y: n.pos.y + 2, z: n.pos.z + 2.8, ry: Math.PI };
  }
  const talkingToSea = () => {
    const id = window.metaSocial?.talk?.openId;
    return Boolean(id && seaIds.has(id));
  };

  buildRocks();
  for (const m of root.children) if (m.isInstancedMesh && m.frustumCulled) m.computeBoundingSphere();

  // --- every frame ------------------------------------------------------------------------------------------------
  const me = new THREE.Vector3();
  let schoolsLive = 0;
  function update(dt, t, reduced, under) {
    uTime.value = t;
    me.copy(player.pos);
    const meSpeed = Math.hypot(player.vel.x, player.vel.y, player.vel.z);
    const c = camera.position;
    const tier = eng.tier;
    schoolsLive = 0;
    for (const s of schools) {
      const d2 = (s.cx - c.x) ** 2 + (s.cz - c.z) ** 2;
      const vis = d2 < (tier >= 3 ? 130 : 95) ** 2 && (under || c.y < 40);
      s.mesh.visible = vis;
      if (s.glow) s.glow.visible = vis;
      s.seen = vis && d2 < 30 * 30;
      if (!vis) continue;
      schoolsLive++;
      stepSchool(s, dt, t, me, meSpeed, reduced);
    }
    // the quality ladder draws less of it further off; from over the water less again (past a few tens of metres the
    // surface shows the sky, not what's under it)
    const reach = (tier >= 3 ? 1 : tier === 2 ? 0.75 : 0.55) * (under ? 1 : 0.5);
    for (const o of near) o.obj.visible = (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < o.r * o.r * reach * reach;
    stepJellies(dt, t, me);
    stepPuffers(dt, t, me);
    stepClams(dt, t, me);
    stepMantas(dt, t, me);
    stepWhale(dt, t, me, reduced);
    if (gmUntil && performance.now() > gmUntil) {
      gmUntil = 0;
      gmTag.hidden = true;
      gmLabel.force = false;
    } else if (gmUntil) gmAnchor.set(me.x, me.y + 2.6, me.z);
    if (clamUntil && performance.now() > clamUntil) {
      clamUntil = 0;
      clamTag.hidden = true;
      clamLabel.force = false;
    }
  }

  return {
    root,
    update,
    seaPost,
    npcMove,
    spotNear,
    talkingToSea,
    reefs,
    get schools() {
      return schools;
    },
    stats: () => ({ schools: schools.length, fish: schools.reduce((a, s) => a + s.n, 0), live: schoolsLive, jellies: jellies.length, puffers: puffers.length, clams: clams.length, mantas: mantas.length, reefs: reefs.length, kelp: kelpSpots.length }),
  };
}
