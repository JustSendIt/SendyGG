// A medieval castle in kit pieces (catalogue.js KITS: curtain walls, round and square towers, a gatehouse, a keep, a
// great hall, a chapel, a well, stairs, a drawbridge, a banner), built to the proportions of real ones: walls 2.8 m
// thick and 11 m to the wall-walk, towers 17–19 m, a keep 24 m, battlements of merlons and crenels on every top. The
// look is in the materials, worked out where each fragment is (no textures to load): ashlar stone in courses with
// offset joints, mortar, block-to-block colour, weathering darker toward the ground; slate in rows; timber in planks;
// iron; cloth. Each piece is merged into one mesh a material (a handful of draw calls a piece).
//
//   const part = buildCastle(ref, { style, stone, slate, accent, trim, water })  → { group, solids, door, height }
//   style "rounded" (round towers, conical roofs) or "ribbon" (square towers, flat battlemented tops)
//
// Rooms ("room*") are the castle's ranges, built against its curtain as real ones were: walk in by a wide arched door,
// on into the next room by a door in each side wall, each furnished for what it teaches. A room also returns
//   { roof, room: [half w, half d], entry: [x, z] (outside its door), sign: [x, z, y] (its name over the door) }:
//   the roof is its own group, so install.js can lift it while you're inside.
import * as THREE from "three";
import { Batch } from "/realm/citadel/kit.js";
import { basinFalls, basinWater } from "./water.js";

export const WALL_H = 11; // the wall-walk
const T = 2.8; // a curtain's thickness

// --- the materials ---------------------------------------------------------------------------------------------------
const NOISE = `
float kh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kh(i), kh(i + vec2(1.0, 0.0)), f.x), mix(kh(i + vec2(0.0, 1.0)), kh(i + vec2(1.0, 1.0)), f.x), f.y); }`;
/** Blocks in courses (stone, slate, planks): `block` (w, h) in metres, mortar's darkness, grain and weathering. */
function courseMaterial(name, { block, mortarDark = 0.55, vary = 0.3, grain = 0.24, weather = 0.35, rough = [0.82, 0.96], metal = 0 }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough[1], metalness: metal, name });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBlock = { value: new THREE.Vector2(block[0], block[1]) };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vKitW;\nvarying vec3 vKitN;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvKitW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvKitN = normalize(mat3(modelMatrix) * objectNormal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vKitW;\nvarying vec3 vKitN;\nuniform vec2 uBlock;\n${NOISE}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 kN = normalize(vKitN);
        vec2 kUv = abs(kN.y) > 0.6 ? vKitW.xz : (abs(kN.x) > abs(kN.z) ? vec2(vKitW.z, vKitW.y) : vec2(vKitW.x, vKitW.y));
        float kRow = floor(kUv.y / uBlock.y);
        kUv.x += mod(kRow, 2.0) * 0.5 * uBlock.x + kh(vec2(kRow, 3.1)) * 0.35 * uBlock.x;
        vec2 kG = kUv / uBlock, kCell = floor(kG), kF = fract(kG);
        float kJoint = min(min(kF.x, 1.0 - kF.x) * uBlock.x, min(kF.y, 1.0 - kF.y) * uBlock.y);
        float kMortar = smoothstep(0.012, 0.045, kJoint);
        float kH = kh(kCell);
        float kGrain = kn(kUv * 5.0) * 0.55 + kn(kUv * 23.0) * 0.45;
        float kWeather = smoothstep(3.5, 0.0, vKitW.y) * ${weather.toFixed(2)} + smoothstep(0.55, 0.9, kn(kUv * 0.45 + 7.0)) * ${(weather * 0.6).toFixed(2)};
        vec3 kStone = diffuseColor.rgb * (1.0 - ${(vary / 2).toFixed(2)} + ${vary.toFixed(2)} * kH) * (1.0 - ${(grain / 2).toFixed(2)} + ${grain.toFixed(2)} * kGrain) * (1.0 - kWeather);
        diffuseColor.rgb = mix(diffuseColor.rgb * ${mortarDark.toFixed(2)}, kStone, kMortar);`,
      )
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor = mix(1.0, ${rough[0].toFixed(2)} + ${(rough[1] - rough[0]).toFixed(2)} * kH, kMortar);`);
  };
  m.customProgramCacheKey = () => `kitcourse:${name}`;
  return m;
}
let MATS = null;
export const castleMats = () =>
  (MATS ??= {
    stone: courseMaterial("kitStone", { block: [1.15, 0.52] }),
    slate: courseMaterial("kitSlate", { block: [0.34, 0.2], mortarDark: 0.45, vary: 0.4, grain: 0.18, weather: 0.12, rough: [0.62, 0.8] }),
    wood: courseMaterial("kitWood", { block: [3.6, 0.24], mortarDark: 0.6, vary: 0.35, grain: 0.5, weather: 0.25, rough: [0.78, 0.92] }),
    iron: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.75, name: "kitIron" }),
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, name: "kitCloth" }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.1, name: "kitGlass" }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, name: "kitGlow" }), // (a hearth's coals, a candle's flame)
  });

// --- primitives (non-indexed, for Batch.raw) -------------------------------------------------------------------------
const prim = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  return { pos: n.attributes.position.array, nrm: n.attributes.normal.array };
};
const P = {
  box: prim(new THREE.BoxGeometry(1, 1, 1)),
  cyl: prim(new THREE.CylinderGeometry(1, 1, 1, 24)),
  batter: prim(new THREE.CylinderGeometry(1, 1.16, 1, 24)), // a tower's sloped foot
  cone: prim(new THREE.ConeGeometry(1, 1, 24)),
  pyr: prim(new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4)),
  sph: prim(new THREE.SphereGeometry(1, 10, 8)),
  arch: prim(new THREE.TorusGeometry(1, 0.16, 6, 16, Math.PI)),
  disc: prim(new THREE.CircleGeometry(1, 24)),
};
const COL = new Map();
const col = (hex) => {
  let c = COL.get(hex);
  if (!c) COL.set(hex, (c = new THREE.Color(hex)));
  return c;
};
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();

function kitOf(P0) {
  const b = new Batch();
  const solids = [];
  const k = {
    P: P0,
    solids,
    /** Puts primitive `p` (a box from its centre) in material `kind`. */
    put(kind, p, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
      M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
      b.raw(kind, P[p], M, typeof color === "string" ? col(color) : color);
    },
    /** A box from y0 up h, centred (x, z), turned ry; solid (walk: its top holds you) unless solid false. */
    block(kind, color, x, y0, z, w, h, d, { ry = 0, solid = true, walk = true } = {}) {
      k.put(kind, "box", color, x, y0 + h / 2, z, w, h, d, 0, ry, 0);
      if (solid) solids.push({ t: "box", x, z, ry, hw: w / 2, hd: d / 2, y0, y1: y0 + h, walk });
    },
    /** Merlons along a line from a to b at height y (the crenels between), `thick` deep, turned to face out. */
    merlons(color, ax, az, bx, bz, y, thick = 0.6, { w = 1.0, h = 1.1, gap = 0.85 } = {}) {
      const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(-(bz - az), bx - ax);
      const n = Math.max(1, Math.floor((len + gap) / (w + gap)));
      const used = n * w + (n - 1) * gap, off = (len - used) / 2 + w / 2;
      for (let i = 0; i < n; i++) {
        const t = (off + i * (w + gap)) / len;
        k.put("stone", "box", color, ax + (bx - ax) * t, y + h / 2, az + (bz - az) * t, w, h, thick, 0, ry, 0);
      }
    },
    /** An arrow slit on a face: a dark slot, `out` the face's outward normal angle. */
    slit(x, y, z, ry, h = 1.5) {
      k.put("glass", "box", "#0c0d10", x, y, z, 0.22, h, 0.16, 0, ry, 0);
    },
    /** A pointed (lancet) window: a dark pane and its arch. */
    lancet(x, y, z, ry, w = 0.9, h = 2.4, stone = P0.stone) {
      k.put("glass", "box", "#101722", x, y, z, w, h, 0.18, 0, ry, 0);
      k.put("stone", "arch", stone, x, y + h / 2, z, w / 2 + 0.1, w / 2 + 0.25, 0.6, 0, ry, 0);
    },
    banner(x, y, z, ry, h = 3.2) {
      k.put("iron", "box", "#2a2c30", x, y + 1.6, z, 0.08, h + 1.6, 0.08);
      // heraldry: the world's dark field, its colour as the charge (a lozenge) and a border
      k.put("cloth", "box", P0.field, x + Math.cos(ry) * 0.75, y + 2.6 - h / 2 + 1.2, z - Math.sin(ry) * 0.75, 1.4, h, 0.04, 0, ry, 0);
      k.put("cloth", "box", P0.accent, x + Math.cos(ry) * 0.75, y + 2.6 - h / 2 + 1.2 - h / 2 + 0.08, z - Math.sin(ry) * 0.75, 1.4, 0.16, 0.05, 0, ry, 0);
      k.put("cloth", "box", P0.accent, x + Math.cos(ry) * 0.75, y + 2.3, z - Math.sin(ry) * 0.75, 0.6, 0.6, 0.05, 0, ry, Math.PI / 4);
    },
    flush(group) {
      b.flush(group, castleMats());
      return group;
    },
  };
  return k;
}

/** A round tower: a battered foot, its shaft, a string course, a corbelled parapet, a conical slate roof or battlements. */
function roundTower(k, x, z, r, h, { roof = true, door = null } = {}) {
  const { stone, slate } = k.P;
  k.put("stone", "batter", stone, x, 1.1, z, r * 1.02, 2.2, r * 1.02);
  k.put("stone", "cyl", stone, x, h / 2, z, r, h, r);
  k.put("stone", "cyl", stone, x, h * 0.62, z, r + 0.14, 0.32, r + 0.14);
  k.solids.push({ t: "circle", x, z, r: r * 1.05, y0: 0, y1: h });
  // corbels and a parapet that oversails them
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    k.put("stone", "box", stone, x + Math.sin(a) * (r + 0.2), h - 0.35, z + Math.cos(a) * (r + 0.2), 0.45, 0.7, 0.5, 0, a, 0);
  }
  k.put("stone", "cyl", stone, x, h + 0.7, z, r + 0.45, 1.4, r + 0.45);
  if (roof) {
    k.put("slate", "cone", slate, x, h + 1.4 + r * 0.95, z, r + 0.6, r * 1.9, r + 0.6);
    k.put("iron", "box", "#2a2c30", x, h + 1.4 + r * 1.9 + 0.8, z, 0.1, 1.8, 0.1);
  } else {
    const n = Math.max(10, Math.round((Math.PI * 2 * (r + 0.45)) / 1.85));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.put("stone", "box", stone, x + Math.sin(a) * (r + 0.2), h + 1.95, z + Math.cos(a) * (r + 0.2), 1.0, 1.1, 0.55, 0, a, 0);
    }
  }
  for (let lvl = 0; lvl < 3; lvl++)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + lvl * 0.6;
      k.slit(x + Math.sin(a) * (r + 0.02), 4 + lvl * (h - 6) / 3, z + Math.cos(a) * (r + 0.02), a);
    }
  if (door) k.door(door);
}
/** A square tower: clasping buttresses at its corners, a string course, battlements (or a slate pyramid). */
function squareTower(k, x, z, w, h, { roof = false } = {}) {
  const { stone, slate } = k.P;
  k.block("stone", stone, x, 0, z, w + 0.8, 2.2, w + 0.8, { solid: false });
  k.block("stone", stone, x, 0, z, w, h, w, { walk: false });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.block("stone", stone, x + sx * (w / 2 - 0.2), 0, z + sz * (w / 2 - 0.2), 1.3, h - 1, 1.3, { solid: false });
  k.block("stone", stone, x, h * 0.6, z, w + 0.3, 0.32, w + 0.3, { solid: false });
  k.block("stone", stone, x, h, z, w + 0.6, 1.3, w + 0.6, { solid: false });
  if (roof) k.put("slate", "pyr", slate, x, h + 1.3 + w * 0.55, z, w * 0.78, w * 1.1, w * 0.78);
  else {
    const e = w / 2 + 0.3;
    for (const [ax, az, bx, bz] of [[-e, e, e, e], [e, e, e, -e], [e, -e, -e, -e], [-e, -e, -e, e]]) k.merlons(stone, x + ax, z + az, x + bx, z + bz, h + 1.3, 0.55);
  }
  for (let lvl = 0; lvl < 3; lvl++) for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) k.slit(x + Math.sin(a) * (w / 2 + 0.02), 4 + lvl * (h - 6) / 3, z + Math.cos(a) * (w / 2 + 0.02), a);
}
/** A curtain wall `len` long (along x, its face out +z): a battered plinth, the wall, machicolations, a parapet with
 *  merlons outside and a low one inside; its wall-walk is walkable (stairs lead up). */
function curtain(k, len) {
  const { stone } = k.P;
  k.block("stone", stone, 0, 0, 0.3, len, 1.3, T + 0.9, { solid: false });
  k.block("stone", stone, 0, 0, 0, len, WALL_H, T, { walk: true });
  // machicolations: corbels under an oversailing parapet, slots between them
  for (let x = -len / 2 + 0.8; x <= len / 2 - 0.8; x += 1.6) k.put("stone", "box", stone, x, WALL_H - 0.55, T / 2 + 0.25, 0.42, 1.0, 0.55);
  k.block("stone", stone, 0, WALL_H - 0.1, T / 2 + 0.15, len, 1.5, 0.7, { walk: false });
  k.merlons(stone, -len / 2, T / 2 + 0.15, len / 2, T / 2 + 0.15, WALL_H + 1.4, 0.7);
  k.block("stone", stone, 0, WALL_H, -T / 2 + 0.2, len, 0.7, 0.4, { walk: false });
  for (let x = -len / 2 + 2.2; x < len / 2 - 1; x += 4.4) k.slit(x, 5.5, T / 2 + 0.01, 0);
}

// --- rooms: the castle's ranges -------------------------------------------------------------------------------------
/** A room's outside (w along x, d along z), its front wall's height, its doors: the front one, and one in each side wall
 *  (centred `sideZ` toward the front, so a row of rooms is walked through along their fronts, past what's in them). */
export const ROOM = { w: 14, d: 12, front: 6.2, door: 3.8, doorH: 4.4, side: 3.2, sideH: 4, sideZ: 1.5 };
const BACK_T = 1.4, FRONT_T = 1.1, SIDE_T = 0.55;
/** The shell: a flagstone floor; the back wall the curtain itself (to the wall-walk, machicolated and battlemented
 *  outside; `gate`: a passage through it, its portcullis raised); the front wall with its door and two lancets; side
 *  walls with their doors under crow-stepped gables; a lean-to slate roof on rafters (in the roof's own kit). */
function roomShell(k, { gate = false } = {}) {
  const { stone, slate } = k.P, R = ROOM, r = k.roofKit;
  const hx = R.w / 2, hz = R.d / 2, z0 = -hz + BACK_T, z1 = hz - FRONT_T, g = R.door / 2;
  k.block("stone", new THREE.Color(stone).multiplyScalar(0.72), 0, -0.12, 0, R.w, 0.2, R.d);
  const bz = -hz + BACK_T / 2;
  if (gate) {
    for (const s of [-1, 1]) k.block("stone", stone, (s * (hx + g)) / 2, 0, bz, hx - g, WALL_H, BACK_T, { walk: false });
    k.block("stone", stone, 0, R.doorH, bz, R.door, WALL_H - R.doorH, BACK_T, { walk: false });
    k.put("stone", "arch", stone, 0, R.doorH - g, -hz - 0.02, g, g, 1.0);
    for (let i = -4; i <= 4; i++) {
      k.put("iron", "box", "#26282c", i * 0.42, R.doorH + 1.1, bz, 0.11, 2.6, 0.11);
      k.put("iron", "cone", "#26282c", i * 0.42, R.doorH - 0.36, bz, 0.09, 0.32, 0.09, Math.PI);
    }
  } else k.block("stone", stone, 0, 0, bz, R.w, WALL_H, BACK_T, { walk: false });
  // outside the back wall: machicolations under an oversailing parapet, merlons, arrow slits
  for (let x = -hx + 0.8; x <= hx - 0.8; x += 1.6) k.put("stone", "box", stone, x, WALL_H - 0.55, -hz - 0.25, 0.42, 1.0, 0.55);
  k.block("stone", stone, 0, WALL_H - 0.1, -hz - 0.15, R.w, 1.5, 0.7, { solid: false });
  k.merlons(stone, -hx, -hz - 0.15, hx, -hz - 0.15, WALL_H + 1.4, 0.7);
  for (const x of [-4.4, 4.4]) k.slit(x, 5.5, -hz - 0.01, Math.PI);
  // the front wall, its door (an arch over it, a plaque for its name) and lancets either side, out and in
  const fz = hz - FRONT_T / 2;
  for (const s of [-1, 1]) k.block("stone", stone, (s * (hx + g)) / 2, 0, fz, hx - g, R.front, FRONT_T, { walk: false });
  k.block("stone", stone, 0, R.doorH, fz, R.door, R.front - R.doorH, FRONT_T, { walk: false });
  k.put("stone", "arch", stone, 0, R.doorH - g, hz + 0.02, g, g, 1.0);
  k.put("wood", "box", "#4a3524", 0, R.doorH + 0.75, hz + 0.1, 2.8, 0.8, 0.12);
  k.put("cloth", "box", k.P.accent, 0, R.doorH + 0.3, hz + 0.17, 2.9, 0.09, 0.05);
  for (const s of [-1, 1]) (k.lancet(s * 4.3, 3.4, hz + 0.03, 0, 0.8, 2.2), k.lancet(s * 4.3, 3.4, z1 - 0.03, Math.PI, 0.8, 2.2));
  // the side walls: a door each, then the gable stepping up to the back wall
  const d0 = R.sideZ - R.side / 2, d1 = R.sideZ + R.side / 2, len = z1 - z0;
  for (const s of [-1, 1]) {
    const x = s * (hx - SIDE_T / 2);
    k.block("stone", stone, x, 0, (z0 + d0) / 2, SIDE_T, R.front, d0 - z0, { walk: false });
    k.block("stone", stone, x, 0, (d1 + z1) / 2, SIDE_T, R.front, z1 - d1, { walk: false });
    k.block("stone", stone, x, R.sideH, R.sideZ, SIDE_T, R.front - R.sideH, R.side, { walk: false });
    for (let i = 0; i < 5; i++) {
      const top = z1 - (i * len) / 5;
      k.block("stone", stone, x, R.front + (i * (WALL_H - 0.3 - R.front)) / 5, (z0 + top) / 2, SIDE_T, (WALL_H - 0.3 - R.front) / 5, top - z0, { solid: false });
    }
  }
  // the roof: slates from under the parapet down past the front wall, on rafters and a wall-plate
  const y0 = WALL_H - 0.3, y1 = R.front + 0.1, za = z0, zb = hz + 0.6;
  const run = Math.hypot(zb - za, y0 - y1), pitch = Math.atan2(y0 - y1, zb - za);
  r.put("slate", "box", slate, 0, (y0 + y1) / 2 + 0.15, (za + zb) / 2, R.w + 0.5, 0.3, run, pitch, 0, 0);
  for (let x = -hx + 1.2; x <= hx - 1.1; x += 2.3) r.put("wood", "box", "#3d2c1e", x, (y0 + y1) / 2 - 0.15, (za + zb) / 2, 0.22, 0.3, run - 0.4, pitch, 0, 0);
  r.put("wood", "box", "#3d2c1e", 0, R.front - 0.15, z1 + 0.1, R.w - 1.2, 0.3, 0.35);
  return { door: [0, 0.6], entry: [0, hz + 2.2], sign: [0, hz + 0.5, R.doorH + 1.9], height: WALL_H + 2.5, room: [hx, hz] };
}

// furnishings: what stands in a room (its back half, behind the way through: the side doors' band and the front door's
// path stay clear). Each room's focus is a lectern at its middle: press E there.
function lectern(k, x = 0, z = -0.45) {
  k.block("wood", "#4a3524", x, 0, z, 0.5, 1.0, 0.4);
  k.put("wood", "box", "#5a4030", x, 1.1, z + 0.05, 0.8, 0.08, 0.6, -0.35);
  k.put("cloth", "box", "#e9e0c8", x, 1.16, z + 0.05, 0.62, 0.04, 0.44, -0.35);
}
function table(k, x, z, w, d, { h = 0.85, ry = 0, top = "#5a4030" } = {}) {
  k.block("wood", top, x, h - 0.08, z, w, 0.08, d, { ry, solid: false });
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const ox = lx * (w / 2 - 0.12), oz = lz * (d / 2 - 0.12);
    k.put("wood", "box", "#3d2c1e", x + ox * c + oz * s, (h - 0.08) / 2, z - ox * s + oz * c, 0.12, h - 0.08, 0.12);
  }
  k.solids.push({ t: "box", x, z, ry, hw: w / 2, hd: d / 2, y0: 0, y1: h, walk: false });
}
const bench = (k, x, z, w, ry = 0) => k.block("wood", "#4a3524", x, 0, z, w, 0.45, 0.4, { ry, walk: false });
function chest(k, x, z, { ry = 0, open = false, wood = "#5b3d26" } = {}) {
  k.block("wood", wood, x, 0, z, 1.3, 0.7, 0.8, { ry, walk: false });
  k.put("wood", "box", wood, x, 0.8, z, 1.32, 0.2, 0.82, open ? -0.9 : 0, ry, 0);
  for (const o of [-0.45, 0.45]) k.put("iron", "box", "#2a2c30", x + Math.cos(ry) * o, 0.45, z - Math.sin(ry) * o, 0.08, 0.92, 0.84, 0, ry, 0);
  if (open) k.put("iron", "sph", "#c9a23a", x, 0.72, z, 0.55, 0.16, 0.32);
}
const GOLD = "#c9a23a";
const BOOKS = ["#6b2a24", "#2d4a33", "#30395a", "#6a5524", "#4a2d4a", "#7a6a4a"];
function bookcase(k, x, z, w, ry = 0) {
  k.block("wood", "#3d2c1e", x, 0, z, w, 3.4, 0.55, { ry, walk: false });
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let row = 0; row < 4; row++)
    for (let i = 0, n = Math.floor(w / 0.2); i < n; i++) {
      const o = -w / 2 + 0.15 + i * 0.2, hh = 0.5 + ((i * 7 + row * 3) % 5) * 0.05;
      k.put("cloth", "box", BOOKS[(i + row * 2) % BOOKS.length], x + o * c + 0.15 * s, 0.25 + row * 0.82 + hh / 2, z - o * s + 0.15 * c, 0.15, hh, 0.36, 0, ry, 0);
    }
}
function hearth(k, x, z, { glow = "#ff8a2e" } = {}) {
  const { stone } = k.P;
  k.block("stone", stone, x - 1.15, 0, z, 0.5, 1.6, 0.9, { walk: false });
  k.block("stone", stone, x + 1.15, 0, z, 0.5, 1.6, 0.9, { walk: false });
  k.block("stone", stone, x, 1.6, z, 2.8, 0.5, 1.0, { solid: false });
  k.put("stone", "pyr", stone, x, 2.9, z - 0.1, 1.5, 2.2, 0.8);
  k.put("glass", "box", "#120c08", x, 0.8, z - 0.25, 1.8, 1.5, 0.3);
  for (const o of [-0.4, 0.1, 0.45]) k.put("glow", "box", glow, x + o, 0.25, z + 0.05, 0.35, 0.22 + Math.abs(o) * 0.3, 0.3, 0, o, 0);
  k.put("wood", "cyl", "#3d2c1e", x, 0.15, z + 0.1, 0.12, 1.2, 0.12, 0, 0, Math.PI / 2);
}
const candle = (k, x, y, z) => (k.put("cloth", "box", "#efe6cf", x, y + 0.15, z, 0.07, 0.3, 0.07), k.put("glow", "box", "#ffcf6a", x, y + 0.36, z, 0.05, 0.1, 0.05));
function tapestry(k, x, z, ry, w = 1.6, h = 2.8) {
  const c = Math.cos(ry);
  k.put("cloth", "box", k.P.field, x, 3.6, z, w, h, 0.04, 0, ry, 0);
  k.put("cloth", "box", k.P.accent, x, 3.6 - h / 2 + 0.12, z + 0.01 * c, w, 0.12, 0.05, 0, ry, 0);
  k.put("cloth", "box", k.P.accent, x, 3.9, z + 0.01 * c, 0.55, 0.55, 0.05, 0, ry, Math.PI / 4);
  k.put("wood", "cyl", "#3d2c1e", x, 3.6 + h / 2 + 0.05, z, 0.05, w + 0.3, 0.05, 0, 0, Math.PI / 2);
}
function brazier(k, x, z) {
  k.put("iron", "box", "#2a2c30", x, 0.45, z, 0.1, 0.9, 0.1);
  k.put("iron", "cyl", "#2a2c30", x, 0.95, z, 0.45, 0.25, 0.45);
  k.put("glow", "box", "#ff8a2e", x, 1.12, z, 0.5, 0.12, 0.5);
  k.solids.push({ t: "circle", x, z, r: 0.45, y0: 0, y1: 1.1 });
}
function rack(k, x, z, ry) {
  // a weapon rack: spears and a shield on the wall
  const c = Math.cos(ry), s = Math.sin(ry);
  k.block("wood", "#3d2c1e", x, 0.3, z, 2.2, 0.15, 0.3, { ry, solid: false });
  for (let i = 0; i < 5; i++) {
    const o = -0.8 + i * 0.4;
    k.put("wood", "box", "#5a4030", x + o * c, 1.5, z - o * s, 0.06, 3.0, 0.06);
    k.put("iron", "cone", "#8a8e94", x + o * c, 3.15, z - o * s, 0.06, 0.3, 0.06);
  }
  k.put("cloth", "disc", k.P.field, x + 0.25 * s, 2.2, z + 0.25 * c, 0.55, 0.55, 1, 0, ry, 0);
  k.put("iron", "disc", k.P.accent, x + 0.27 * s, 2.2, z + 0.27 * c, 0.2, 0.2, 1, 0, ry, 0);
  k.solids.push({ t: "box", x, z, ry, hw: 1.1, hd: 0.25, y0: 0, y1: 3.2, walk: false });
}
function armour(k, x, z) {
  k.put("wood", "box", "#3d2c1e", x, 0.6, z, 0.1, 1.2, 0.1);
  k.put("iron", "box", "#8a8e94", x, 1.45, z, 0.62, 0.75, 0.36);
  k.put("iron", "sph", "#8a8e94", x, 2.05, z, 0.26, 0.3, 0.26);
  k.solids.push({ t: "circle", x, z, r: 0.4, y0: 0, y1: 2.3 });
}
const FURNISH = {
  // a hall: a long table and its benches, a hearth, the world's tapestries
  room(k, z0) {
    table(k, -1.2, -2.7, 5.4, 1.2);
    bench(k, -1.2, -3.75, 5.0);
    for (const x of [-3.2, 0.8]) candle(k, x, 0.85, -2.7);
    hearth(k, 4.6, z0 + 0.45);
    for (const x of [-5.2, -1.2]) tapestry(k, x, z0 + 0.05, 0);
  },
  // a gate hall: benches for the guard along its walls, a brazier, the passage straight through
  roomgate(k, z0) {
    for (const s of [-1, 1]) (bench(k, s * 5.6, -3, 2.4, Math.PI / 2), rack(k, s * 6.25, -2.8, (s * Math.PI) / 2), brazier(k, s * 4.6, 4.1));
    for (const x of [-3.6, 3.6]) tapestry(k, x, z0 + 0.05, 0, 1.4, 2.4);
    lectern(k, -2.9);
    return { door: [-2.9, 0.6] };
  },
  // a counting house: the exchequer's chequered cloth, its counters and scales, tally sticks, a strongbox, sacks
  roomexchange(k, z0) {
    table(k, 0, -2.9, 5.0, 1.6, { top: "#3d2c1e" });
    for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) k.put("cloth", "box", (i + j) % 2 ? "#2d4a33" : "#3c5e43", -2.25 + i * 0.5, 0.86, -3.4 + j * 0.5, 0.5, 0.02, 0.5);
    for (let i = 0; i < 6; i++) k.put("iron", "cyl", GOLD, -1.8 + i * 0.7, 0.92 + (i % 3) * 0.04, -2.6 + (i % 2) * 0.4, 0.11, 0.08 + (i % 3) * 0.08, 0.11);
    k.put("iron", "box", "#3a3c40", 1.6, 1.25, -3.1, 0.06, 0.8, 0.06);
    k.put("iron", "box", "#3a3c40", 1.6, 1.62, -3.1, 0.9, 0.04, 0.04);
    for (const o of [-0.45, 0.45]) k.put("iron", "cyl", GOLD, 1.6 + o, 1.3, -3.1, 0.18, 0.04, 0.18);
    for (let i = 0; i < 8; i++) k.put("wood", "box", "#8a6a44", -4 + i * 0.35, 3.2, z0 + 0.06, 0.08, 1.2 - (i % 3) * 0.2, 0.05);
    chest(k, 5, -3.6, { open: true });
    for (const [x, z] of [[-5.2, -3.7], [-4.6, -3.2], [-5.4, -2.9]]) k.put("cloth", "sph", "#8a6a44", x, 0.4, z, 0.38, 0.45, 0.38);
    k.solids.push({ t: "circle", x: -5, z: -3.3, r: 0.8, y0: 0, y1: 0.8 });
  },
  // a treasury: chests along its back wall (one open, heaped), coin heaps, a dresser of plate
  roomtreasury(k, z0) {
    for (const [x, open] of [[-3.4, false], [0, true], [3.4, false]]) chest(k, x, z0 + 0.7, { open });
    for (const s of [-1, 1]) {
      k.put("iron", "cone", GOLD, s * 4.9, 0.3, -2.4, 0.7, 0.6, 0.7);
      k.solids.push({ t: "circle", x: s * 4.9, z: -2.4, r: 0.7, y0: 0, y1: 0.6 });
      k.block("wood", "#3d2c1e", s * 6.05, 0, -3.4, 0.5, 2.4, 1.6, { walk: false });
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) k.put("iron", "disc", GOLD, s * 5.78, 0.7 + i * 0.6 + 0.2, -3.8 + j * 0.8, 0.22, 0.22, 1, 0, (-s * Math.PI) / 2, 0);
    }
    tapestry(k, 0, z0 + 0.05, 0, 2.2, 2.6);
  },
  // a strongroom: an iron grille, behind it a great iron-bound chest on its plinth, the keys on the wall
  roomvault(k, z0) {
    for (let i = 0; i <= 24; i++) k.put("iron", "box", "#26282c", -6 + i * 0.5, 1.6, -2.2, 0.07, 3.2, 0.07);
    for (const y of [0.3, 3.1]) k.put("iron", "box", "#26282c", 0, y, -2.2, 12, 0.08, 0.08);
    k.solids.push({ t: "box", x: 0, z: -2.2, ry: 0, hw: 6.2, hd: 0.1, y0: 0, y1: 3.2, walk: false });
    k.block("stone", k.P.stone, 0, 0, z0 + 1.1, 2.6, 0.5, 1.4, { walk: false });
    k.block("wood", "#3a2818", 0, 0.5, z0 + 1.1, 2.0, 1.0, 1.0, { solid: false });
    for (const o of [-0.7, 0, 0.7]) k.put("iron", "box", "#2a2c30", o, 1.0, z0 + 1.1, 0.1, 1.05, 1.05);
    k.put("iron", "box", GOLD, 0, 1.1, z0 + 1.62, 0.3, 0.36, 0.06);
    k.block("wood", "#4a3524", -4.6, 1.6, z0 + 0.06, 1.6, 1.0, 0.08, { solid: false });
    for (let i = 0; i < 5; i++) k.put("iron", "box", GOLD, -5.2 + i * 0.3, 1.9, z0 + 0.14, 0.06, 0.32, 0.04);
    tapestry(k, 4.4, z0 + 0.05, 0, 1.4, 2.4);
  },
  // a guardroom: racks of spears and shields, armour on its stands, a table and a brazier
  roomguard(k, z0) {
    for (const x of [-3.8, 3.8]) rack(k, x, z0 + 0.25, 0);
    for (const s of [-1, 1]) armour(k, s * 5.6, -3.2);
    table(k, 0, -3.1, 2.4, 1.2);
    for (const s of [-1, 1]) bench(k, s * 1.8, -3.1, 1.2, Math.PI / 2);
    brazier(k, 4.8, 4.1);
  },
  // a map room: a great map on its table, the world's lands and seas painted, counters on it, charts on the walls, a globe
  roommap(k, z0) {
    table(k, 0, -2.8, 5.2, 2.6, { h: 0.9 });
    k.put("cloth", "box", "#d9c9a3", 0, 0.91, -2.8, 5.0, 0.02, 2.4);
    for (const [x, z, w, d, c] of [[-1.4, -3.2, 1.6, 0.9, "#7d8f5a"], [0.6, -2.4, 1.9, 0.7, "#8a9a62"], [1.6, -3.4, 0.9, 0.6, "#6f8150"], [-0.6, -2.5, 0.9, 0.5, "#5f7a8e"]]) k.put("cloth", "box", c, x, 0.925, z, w, 0.01, d);
    for (let i = 0; i < 7; i++) k.put(i % 2 ? "iron" : "wood", "cyl", i % 2 ? k.P.accent : "#5a4030", -2 + i * 0.65, 1.0, -2.3 - (i % 3) * 0.45, 0.09, 0.16, 0.09);
    for (const x of [-4.2, 0, 4.2]) k.put("cloth", "box", "#d9c9a3", x, 3.4, z0 + 0.05, 2.2, 1.5, 0.03);
    k.put("glass", "sph", "#2f5a7a", 4.9, 1.35, -3.6, 0.45, 0.45, 0.45);
    k.put("iron", "arch", GOLD, 4.9, 1.35, -3.6, 0.52, 0.52, 0.3, 0, 0.4, 0);
    k.put("wood", "box", "#3d2c1e", 4.9, 0.45, -3.6, 0.12, 0.9, 0.12);
    k.solids.push({ t: "circle", x: 4.9, z: -3.6, r: 0.5, y0: 0, y1: 1.8 });
  },
  // a library: bookcases along its walls, a reading desk with candles and an open book
  roomlibrary(k, z0) {
    for (const x of [-3.7, 3.7]) bookcase(k, x, z0 + 0.3, 3.4);
    for (const s of [-1, 1]) bookcase(k, s * 6.15, -3.1, 2.0, (-s * Math.PI) / 2);
    table(k, 0, -2.9, 2.6, 1.1);
    k.put("cloth", "box", "#efe6cf", 0, 0.9, -2.9, 0.9, 0.03, 0.6, 0, 0.15, 0);
    for (const x of [-1, 1]) candle(k, x, 0.85, -3.1);
  },
  // a forge: its hearth glowing under a hood, bellows, an anvil on its stump, the quench trough, tools on the wall
  roomforge(k, z0) {
    hearth(k, 0, z0 + 0.5, { glow: "#ff6a1a" });
    k.put("wood", "box", "#5a4030", 2.1, 0.7, z0 + 0.7, 0.9, 0.35, 0.6, 0.2, 0, 0);
    k.put("cloth", "box", "#4a3524", 2.1, 0.7, z0 + 0.7, 0.85, 0.5, 0.55, -0.15, 0, 0);
    k.block("wood", "#3d2c1e", -2.8, 0, -2.6, 0.7, 0.55, 0.7, { walk: false });
    k.put("iron", "box", "#2f3236", -2.8, 0.75, -2.6, 0.9, 0.3, 0.35);
    k.put("iron", "cone", "#2f3236", -3.4, 0.82, -2.6, 0.15, 0.4, 0.15, 0, 0, Math.PI / 2);
    k.block("stone", k.P.stone, 3.2, 0, -2.7, 1.8, 0.7, 0.8, { walk: false });
    k.put("glass", "box", "#1b2a33", 3.2, 0.66, -2.7, 1.5, 0.04, 0.55);
    for (let i = 0; i < 5; i++) k.put("iron", "box", "#3a3c40", -5.2 + i * 0.35, 2.6, z0 + 0.08, 0.07, 0.9, 0.05);
  },
  // a workshop: workbenches, tools, plans pinned up, a great treadwheel's wheel on the wall, barrels
  roomworkshop(k, z0) {
    for (const x of [-3.2, 2.6]) table(k, x, z0 + 0.9, 3.0, 1.2, { h: 0.95 });
    for (let i = 0; i < 6; i++) k.put("iron", "box", "#3a3c40", -4.2 + i * 0.4, 1.0, z0 + 0.8, 0.08, 0.06, 0.5);
    for (const x of [-4.3, -2.1]) k.put("cloth", "box", "#d9c9a3", x, 3.0, z0 + 0.05, 1.6, 1.1, 0.03);
    for (const rz of [0, Math.PI]) k.put("wood", "arch", "#5a4030", 4.6, 3.4, z0 + 0.2, 1.5, 1.5, 1.6, 0, 0, rz);
    k.put("wood", "box", "#5a4030", 4.6, 3.4, z0 + 0.2, 3.0, 0.12, 0.12);
    k.put("wood", "box", "#5a4030", 4.6, 3.4, z0 + 0.2, 0.12, 3.0, 0.12);
    for (const [x, z] of [[-5.4, -2.2], [-4.7, -1.9]]) (k.put("wood", "cyl", "#6b4e30", x, 0.5, z, 0.38, 1.0, 0.38), k.solids.push({ t: "circle", x, z, r: 0.4, y0: 0, y1: 1 }));
  },
  // a council chamber: a round table and its chairs, a throne under its canopy, the world's banners
  roomcouncil(k, z0) {
    k.put("wood", "cyl", "#5a4030", 0, 0.82, -2.7, 1.4, 0.1, 1.4);
    k.put("wood", "cyl", "#3d2c1e", 0, 0.4, -2.7, 0.3, 0.8, 0.3);
    k.solids.push({ t: "circle", x: 0, z: -2.7, r: 1.4, y0: 0, y1: 0.9 });
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.25 + (i / 6) * Math.PI * 1.5, x = Math.sin(a) * 2.0, z = -2.7 - Math.cos(a) * 2.0;
      if (z > -1.2) continue;
      k.block("wood", "#4a3524", x, 0, z, 0.55, 0.5, 0.55, { ry: a, walk: false });
      k.put("wood", "box", "#4a3524", x + Math.sin(a) * 0.25, 0.95, z - Math.cos(a) * 0.25, 0.55, 0.9, 0.08, 0, a, 0);
    }
    k.block("wood", "#3d2c1e", -4.4, 0, z0 + 0.55, 1.2, 0.6, 1.0, { walk: false });
    k.put("cloth", "box", k.P.accent, -4.4, 1.6, z0 + 0.12, 1.2, 2.0, 0.06);
    k.put("cloth", "box", k.P.field, -4.4, 3.0, z0 + 0.6, 1.6, 0.1, 1.1);
    for (const x of [2.6, 5.0]) tapestry(k, x, z0 + 0.05, 0, 1.4, 2.6);
  },
  // a chapel: its altar under a coloured window, candles, two short pews
  roomchapel(k, z0) {
    k.block("stone", k.P.stone, 0, 0, z0 + 0.7, 2.4, 1.0, 1.0, { walk: false });
    k.put("cloth", "box", k.P.accent, 0, 1.01, z0 + 0.7, 0.5, 0.02, 1.02);
    for (const x of [-0.9, 0.9]) candle(k, x, 1.0, z0 + 0.6);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) k.put("glass", "box", (i + j) % 2 ? k.P.accent : "#2a4a7a", -0.6 + i * 0.6, 2.6 + j * 0.7, z0 + 0.04, 0.55, 0.65, 0.04);
    k.put("stone", "arch", k.P.stone, 0, 5.0, z0 + 0.06, 0.95, 0.95, 0.4);
    for (const s of [-1, 1]) bench(k, s * 3.4, -2.2, 2.8);
  },
  // a fountain room: a stone lavabo against its back wall, water running from a carved spout into its basin
  roomfountain(k, z0, group) {
    const { stone } = k.P, bz = z0 + 1.0;
    k.block("stone", stone, 0, 0, bz, 4.2, 0.35, 1.7, { solid: false });
    for (const s of [-1, 1]) (k.block("stone", stone, 0, 0.35, bz + s * 0.75, 4.2, 0.5, 0.2, { solid: false }), k.block("stone", stone, s * 2.0, 0.35, bz, 0.2, 0.5, 1.7, { solid: false }));
    k.block("stone", stone, 0, 0.85, bz + 0.75, 4.4, 0.1, 0.32, { solid: false });
    k.solids.push({ t: "box", x: 0, z: bz, ry: 0, hw: 2.1, hd: 0.85, y0: 0, y1: 0.85, walk: false });
    k.block("stone", stone, 0, 0.8, z0 + 0.25, 2.2, 3.2, 0.5, { solid: false });
    k.put("stone", "arch", stone, 0, 3.0, z0 + 0.52, 1.1, 1.1, 0.5);
    k.put("iron", "sph", "#7a5a2a", 0, 2.4, z0 + 0.62, 0.28, 0.3, 0.28);
    k.put("iron", "box", "#7a5a2a", 0, 2.32, z0 + 0.9, 0.12, 0.12, 0.5);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.25).rotateX(-Math.PI / 2), basinWater(k.P.water));
    water.position.set(0, 0.74, bz + 0.05);
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1.55), basinFalls(k.P.water));
    fall.position.set(0, 1.5, z0 + 1.16);
    group.add(water, fall);
    for (const x of [-4.4, 4.4]) tapestry(k, x, z0 + 0.05, 0, 1.4, 2.4);
    return { spouts: [{ x: 0, y: 0.8, z: z0 + 1.16, r: 0.25 }], sound: { x: 0, y: 1, z: bz } };
  },
};
export const ROOMS = Object.keys(FURNISH);
/** A flight of steps up a terrace (4.8 m: twelve steps), 5 m wide, a breast wall either side; climbs toward −z. */
export const FLIGHT = { rise: 4.8, n: 12, run: 0.68, w: 5 };
const TERRACE = { w: 22, d: 20, h: 4.8 };

const BUILD = {
  ...Object.fromEntries(
    ROOMS.map((ref) => [
      ref,
      (k, group) => {
        const out = roomShell(k, { gate: ref === "roomgate" });
        const z0 = -ROOM.d / 2 + BACK_T;
        const more = FURNISH[ref](k, z0, group) ?? {};
        if (ref !== "roomgate") lectern(k);
        return { ...out, ...more };
      },
    ]),
  ),
  flight(k) {
    const { stone } = k.P, F = FLIGHT, len = F.n * F.run;
    for (let i = 0; i < F.n; i++) {
      const z = len / 2 - (i + 0.5) * F.run, h = (i + 1) * (F.rise / F.n);
      k.block("stone", stone, 0, 0, z, F.w, h, F.run + 0.02);
      for (const s of [-1, 1]) k.block("stone", stone, s * (F.w / 2 + 0.2), 0, z, 0.4, h + 0.95, F.run + 0.02, { walk: false });
    }
    return { door: [0, len / 2 + 1.2], height: F.rise + 1 };
  },
  terrace(k) {
    // a ward raised on its rock: battered masonry, a string course under its edge, flagstones on top
    const { stone } = k.P, T0 = TERRACE;
    k.block("stone", stone, 0, 0, 0, T0.w + 0.8, 1.6, T0.d + 0.8, { solid: false });
    k.block("stone", stone, 0, 0, 0, T0.w, T0.h - 0.1, T0.d);
    k.block("stone", new THREE.Color(stone).multiplyScalar(0.72), 0, T0.h - 0.1, 0, T0.w, 0.1, T0.d);
    k.block("stone", stone, 0, T0.h - 0.9, 0, T0.w + 0.3, 0.3, T0.d + 0.3, { solid: false });
    return { door: [0, T0.d / 2 + 1.5], height: T0.h };
  },
  parapet(k) {
    // a breast wall along a terrace's edge, its coping proud of it
    const { stone } = k.P;
    k.block("stone", stone, 0, 0, 0, 8, 1.0, 0.6, { walk: false });
    k.block("stone", stone, 0, 1.0, 0, 8.2, 0.15, 0.8, { solid: false });
    return { door: [0, 1.6], height: 1.2 };
  },
  curtain: (k) => (curtain(k, 20), { door: [0, T / 2 + 2], height: WALL_H + 2.5 }),
  curtainshort: (k) => (curtain(k, 12), { door: [0, T / 2 + 2], height: WALL_H + 2.5 }),
  drumtower(k) {
    roundTower(k, 0, 0, 4.6, 17, { roof: k.P.style !== "ribbon" });
    k.put("wood", "box", "#4a3524", 0, 1.6, 4.62, 1.6, 3.2, 0.2);
    k.put("stone", "arch", k.P.stone, 0, 3.2, 4.65, 0.9, 0.9, 0.7);
    return { door: [0, 6.2], height: 20 };
  },
  squaretower(k) {
    squareTower(k, 0, 0, 8.4, 18.5, { roof: k.P.style === "rounded" });
    k.put("wood", "box", "#4a3524", 0, 1.6, 4.22, 1.6, 3.2, 0.2);
    k.put("stone", "arch", k.P.stone, 0, 3.2, 4.25, 0.9, 0.9, 0.7);
    return { door: [0, 5.8], height: 20 };
  },
  gatehouse(k) {
    const { stone } = k.P, H = 15, D = 12, round = k.P.style !== "ribbon";
    // flanking towers, the passage between them (4.6 m wide, 6.5 m to the crown of its arch)
    for (const s of [-1, 1]) {
      if (round) roundTower(k, s * 6.6, 1.6, 4.3, H + 1.5, { roof: true });
      else squareTower(k, s * 6.6, 1.6, 8, H + 1.5);
    }
    for (const s of [-1, 1]) k.block("stone", stone, s * 3.35, 0, -1, 1.5, H, D, { walk: false });
    k.block("stone", stone, 0, 6.5, -1, 5.2, H - 6.5, D, { walk: true });
    k.put("stone", "arch", stone, 0, 6.5 - 2.3, 5.05, 2.3, 2.3, 1.2);
    k.put("stone", "arch", stone, 0, 6.5 - 2.3, -7.05, 2.3, 2.3, 1.2);
    k.merlons(stone, -2.6, 5, 2.6, 5, H, 0.6);
    // the portcullis, raised but for its spiked foot
    for (let i = -5; i <= 5; i++) {
      k.put("iron", "box", "#26282c", i * 0.42, 6.3, 3.6, 0.11, 4.6, 0.11);
      k.put("iron", "cone", "#26282c", i * 0.42, 3.85, 3.6, 0.09, 0.32, 0.09, Math.PI);
    }
    for (let j = 0; j < 4; j++) k.put("iron", "box", "#26282c", 0, 4.4 + j * 1.25, 3.6, 4.6, 0.1, 0.1);
    k.put("wood", "box", "#3d2c1e", 0, 0.03, -1, 4.6, 0.06, D);
    k.banner(0, H, 4.5, 0);
    return { door: [0, 7], height: H + 6 };
  },
  keep(k) {
    const { stone } = k.P, W = 16, H = 24;
    k.block("stone", stone, 0, 0, 0, W + 1, 2.2, W + 1, { solid: false });
    k.block("stone", stone, 0, 0, 0, W, H, W, { walk: false });
    // pilaster buttresses, the corner turrets
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) for (const o of [-3.5, 3.5]) k.block("stone", stone, Math.sin(a) * (W / 2 + 0.25) + Math.cos(a) * o, 0, Math.cos(a) * (W / 2 + 0.25) - Math.sin(a) * o, 1.2, H - 1, 0.5, { ry: a, solid: false });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (k.P.style === "ribbon") squareTower(k, sx * (W / 2), sz * (W / 2), 4.4, H + 4);
      else roundTower(k, sx * (W / 2), sz * (W / 2), 2.4, H + 4, { roof: true });
    }
    k.block("stone", stone, 0, H, 0, W + 0.6, 1.3, W + 0.6, { solid: false });
    const e = W / 2 + 0.3;
    for (const [ax, az, bx, bz] of [[-e + 2.4, e, e - 2.4, e], [e, e - 2.4, e, -e + 2.4], [e - 2.4, -e, -e + 2.4, -e], [-e, -e + 2.4, -e, e - 2.4]]) k.merlons(stone, ax, az, bx, bz, H + 1.3, 0.55);
    // windows, rising in size as the keep rises (the lowest floors were the safest dark)
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      for (const o of [-3.2, 3.2]) {
        k.slit(Math.sin(a) * (W / 2 + 0.02) + Math.cos(a) * o, 6, Math.cos(a) * (W / 2 + 0.02) - Math.sin(a) * o, a);
        k.lancet(Math.sin(a) * (W / 2 + 0.05) + Math.cos(a) * o, 13.5, Math.cos(a) * (W / 2 + 0.05) - Math.sin(a) * o, a, 0.8, 2.2);
        k.lancet(Math.sin(a) * (W / 2 + 0.05) + Math.cos(a) * o, 19, Math.cos(a) * (W / 2 + 0.05) - Math.sin(a) * o, a, 1.1, 2.8);
      }
    }
    // the forebuilding at its door
    k.block("stone", stone, 0, 0, W / 2 + 2, 6, 7, 4, { walk: true });
    k.merlons(stone, -3, W / 2 + 4, 3, W / 2 + 4, 7, 0.5);
    k.put("wood", "box", "#4a3524", 0, 1.7, W / 2 + 4.02, 2, 3.4, 0.2);
    k.put("stone", "arch", stone, 0, 3.4, W / 2 + 4.05, 1.1, 1.1, 0.8);
    k.banner(0, H + 1.3, 0, 0, 4);
    return { door: [0, W / 2 + 5.5], height: H + 10 };
  },
  greathall(k) {
    const { stone, slate } = k.P, L = 22, D = 10, H = 8.5;
    k.block("stone", stone, 0, 0, 0, L + 0.8, 1.2, D + 0.8, { solid: false });
    k.block("stone", stone, 0, 0, 0, L, H, D, { walk: false });
    // a steep slate roof on its long walls, crow-stepped gables at its ends
    const pitch = 0.82, half = D / 2 + 0.5, rise = Math.tan(pitch) * half;
    for (const s of [-1, 1]) k.put("slate", "box", slate, 0, H + rise / 2, s * half / 2, L + 0.8, 0.35, half / Math.cos(pitch) + 0.3, s * pitch, 0, 0);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const w = D - (i * D) / 6;
      k.put("stone", "box", stone, s * (L / 2 + 0.05), H + (i + 0.5) * (rise / 6), 0, 0.7, rise / 6 + 0.02, w);
    }
    // buttresses between tall lancets on both long sides; a chimney
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const x = -L / 2 + 1.8 + i * ((L - 3.6) / 5);
      k.block("stone", stone, x, 0, s * (D / 2 + 0.5), 0.9, H - 1, 1.0, { solid: false });
      if (i < 5) k.lancet(x + (L - 3.6) / 10, 4.6, s * (D / 2 + 0.03), s > 0 ? 0 : Math.PI, 1.0, 3.4);
    }
    k.block("stone", stone, L / 2 - 4, H, -D / 4, 1.4, rise + 2.4, 1.4, { solid: false });
    k.put("wood", "box", "#4a3524", 0, 1.8, D / 2 + 0.06, 2.2, 3.6, 0.2);
    k.put("stone", "arch", stone, 0, 3.6, D / 2 + 0.1, 1.2, 1.2, 0.8);
    return { door: [0, D / 2 + 2], height: H + rise + 2 };
  },
  chapel(k) {
    const { stone, slate } = k.P, L = 16, W = 9, H = 9;
    k.block("stone", stone, 0, 0, 0, W + 0.6, 1.0, L + 0.6, { solid: false });
    k.block("stone", stone, 0, 0, 0, W, H, L, { walk: false });
    const pitch = 0.95, half = W / 2 + 0.4, rise = Math.tan(pitch) * half;
    for (const s of [-1, 1]) k.put("slate", "box", slate, s * half / 2, H + rise / 2, 0, half / Math.cos(pitch) + 0.3, 0.32, L + 0.6, 0, 0, -s * pitch);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.put("stone", "box", stone, 0, H + (i + 0.5) * (rise / 6), s * (L / 2 + 0.05), W - (i * W) / 6, rise / 6 + 0.02, 0.6);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      const z = -L / 2 + 2.6 + i * ((L - 5.2) / 3);
      k.block("stone", stone, s * (W / 2 + 0.45), 0, z, 0.9, H - 1.5, 0.9, { solid: false });
      if (i < 3) k.lancet(s * (W / 2 + 0.03), 4.8, z + (L - 5.2) / 6, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0.9, 3.6);
    }
    // the west front: its door, a rose window, a bell-cote with its bell
    k.put("wood", "box", "#4a3524", 0, 1.9, L / 2 + 0.06, 2, 3.8, 0.2);
    k.put("stone", "arch", stone, 0, 3.8, L / 2 + 0.1, 1.1, 1.3, 0.8);
    k.put("glass", "disc", "#1a2236", 0, 7.4, L / 2 + 0.08, 1.3, 1.3, 1);
    k.put("iron", "arch", "#2a2c30", 0, 7.4, L / 2 + 0.12, 1.3, 1.3, 0.4);
    k.put("iron", "arch", "#2a2c30", 0, 7.4, L / 2 + 0.12, 1.3, 1.3, 0.4, 0, 0, Math.PI);
    for (const s of [-1, 1]) k.block("stone", stone, s * 1.1, H + rise, L / 2 - 0.3, 0.5, 2.8, 0.6, { solid: false });
    k.put("stone", "pyr", slate, 0, H + rise + 3.6, L / 2 - 0.3, 1.6, 1.6, 1.0);
    k.put("iron", "sph", "#7a5a2a", 0, H + rise + 1.6, L / 2 - 0.3, 0.45, 0.55, 0.45);
    return { door: [0, L / 2 + 2], height: H + rise + 5 };
  },
  well(k) {
    const { stone } = k.P;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      k.put("stone", "box", stone, Math.sin(a) * 1.35, 0.45, Math.cos(a) * 1.35, 0.68, 0.9, 0.42, 0, a, 0);
    }
    k.solids.push({ t: "circle", x: 0, z: 0, r: 1.6, y0: 0, y1: 0.9 });
    k.put("glass", "disc", "#0b1a22", 0, 0.5, 0, 1.15, 1.15, 1, -Math.PI / 2);
    for (const s of [-1, 1]) k.put("wood", "box", "#4a3524", s * 1.35, 1.6, 0, 0.22, 3.2, 0.22);
    k.put("wood", "cyl", "#4a3524", 0, 2.5, 0, 0.14, 2.7, 0.14, 0, 0, Math.PI / 2);
    k.put("slate", "pyr", k.P.slate, 0, 3.6, 0, 2.0, 1.2, 1.4);
    k.put("wood", "cyl", "#5a4030", 0, 1.6, 0, 0.25, 0.4, 0.25);
    return { door: [0, 2.4], height: 4.2 };
  },
  stairs(k) {
    // up to the wall-walk: 28 steps of 0.4 m, from its front (+z) to its back at 11 m, with a parapet on its open side
    const { stone } = k.P, n = 28, run = 0.64, w = 3;
    for (let i = 0; i < n; i++) {
      const z = 9 - (i + 0.5) * run, h = (i + 1) * (WALL_H / n);
      k.block("stone", stone, 0, 0, z, w, h, run + 0.02, { walk: true });
    }
    for (let i = 0; i < n; i += 2) k.put("stone", "box", stone, w / 2 - 0.2, (i + 1) * (WALL_H / n) + 0.5, 9 - (i + 1) * run, 0.35, 1.0, run * 2);
    return { door: [0, 10], height: WALL_H + 1 };
  },
  drawbridge(k) {
    // a timber deck on beams over the water, chains up to its posts
    const L = 12, W = 5;
    k.block("wood", "#5a4128", 0, 0, 0, W, 0.5, L, { walk: true });
    for (const s of [-1, 1]) k.put("wood", "box", "#3d2c1e", s * (W / 2 - 0.3), -0.35, 0, 0.4, 0.4, L);
    for (const s of [-1, 1]) {
      k.block("stone", k.P.stone, s * (W / 2 + 0.6), 0, -L / 2 + 0.5, 1.0, 4.2, 1.0, { walk: false });
      const ax = s * (W / 2 - 0.2), az = L / 2 - 0.4, bx = s * (W / 2 + 0.6), bz = -L / 2 + 0.5;
      const len = Math.hypot(bz - az, 4.0), pitch = Math.atan2(4.0, az - bz);
      k.put("iron", "box", "#2a2c30", (ax + bx) / 2, 2.25, (az + bz) / 2, 0.09, 0.09, len, pitch, 0, 0);
    }
    return { door: [0, L / 2 + 1], height: 5 };
  },
  board(k) {
    // a notice board: a timber frame on two posts, a little slate roof over its board
    for (const s of [-1, 1]) k.block("wood", "#4a3524", s * 1.4, 0, 0, 0.24, 3.2, 0.24, { walk: false });
    k.put("wood", "box", "#6b5034", 0, 1.9, 0.05, 2.6, 1.6, 0.12);
    k.put("wood", "box", "#d8cfb8", 0, 1.9, 0.13, 2.3, 1.3, 0.03);
    for (const s of [-1, 1]) k.put("slate", "box", k.P.slate, 0, 3.35, s * 0.32, 3.3, 0.1, 0.8, s * 0.5, 0, 0);
    return { door: [0, 1.5], height: 3.8 };
  },
  banner(k) {
    k.banner(0, 0, 0, 0, 3.6);
    k.solids.push({ t: "circle", x: 0, z: 0, r: 0.2, y0: 0, y1: 5 });
    return { door: [0, 1.6], height: 9 };
  },
};
export const CASTLE_PIECES = Object.keys(BUILD);

/** One castle piece in its own group: { group, solids, door, height }. */
export function buildCastle(ref, palette) {
  const P0 = { style: "rounded", stone: "#cfc6b4", slate: "#3b4048", accent: "#c6f000", trim: "#ffffff", field: "#14161a", water: "#2f5f6a", ...palette };
  const k = kitOf(P0);
  k.door = () => {};
  k.roofKit = kitOf(P0); // (a room's roof: its own group)
  const group = new THREE.Group();
  group.name = `castle-${ref}`;
  const out = (BUILD[ref] ?? BUILD.well)(k, group);
  k.flush(group);
  let roof = null;
  if (out.room) {
    roof = k.roofKit.flush(new THREE.Group());
    roof.name = "roof";
    group.add(roof);
  }
  return { group, solids: k.solids, door: out.door, height: out.height, roof, room: out.room ?? null, entry: out.entry ?? null, sign: out.sign ?? null, spouts: out.spouts ?? null, sound: out.sound ?? null };
}
