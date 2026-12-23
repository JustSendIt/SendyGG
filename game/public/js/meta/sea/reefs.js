// Coral reefs and the fish that live on them (UNIVERSE.md §4 "The sea"): reef patches on the shelf and down the slope
// (brain, staghorn, table, sea-fan, tube-sponge and soft corals, in the world's Send colours), glowing sea pens and whip
// corals out on the deep floor, and the ecosystem round them: schools of reef fish circling every reef (blue and yellow
// tangs, butterflyfish, parrotfish, sergeant majors, anthias, the odd big grouper), bait balls of silver sardines in open
// water, and glowing lanternfish schools in the deep. Everything is instanced; a reef and its fish are only put in the
// instance buffers while you're near them (and under the water), and a school's fish swim on closed paths worked out
// from the clock, so nothing is simulated far away. Phones get fewer patches and fish.
//
//   const reefs = createReefs({ scene, eng, ocean, deep, layout, camera });
//   reefs.update(dt, t, { under, me, reduced })   every frame
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { hash01, rng } from "../layout.js";
import { PAL, neon, paint, withRim } from "../mats.js";
import { plainGeo as bare } from "../../helpers.js";

const TAU = Math.PI * 2;
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const solid = (g, hex, m) => {
  if (m) g.applyMatrix4(m);
  return paint(bare(g), hex);
};
/** Paints each vertex by col(x, y, z) → hex or [r, g, b]. */
function shadeBy(g, col) {
  g = bare(g);
  const p = g.attributes.position, c = new Float32Array(p.count * 3), cc = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const v = col(p.getX(i), p.getY(i), p.getZ(i));
    if (Array.isArray(v)) (c[i * 3] = v[0]), (c[i * 3 + 1] = v[1]), (c[i * 3 + 2] = v[2]);
    else cc.set(v).toArray(c, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}
/** A branch through points, tapering. */
function branch(pts, r0, r1, hex, seg = 5) {
  const out = [], up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], d = new THREE.Vector3().subVectors(b, a), L = d.length();
    const ra = r0 + ((r1 - r0) * i) / (pts.length - 1), rb = r0 + ((r1 - r0) * (i + 1)) / (pts.length - 1);
    const g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, true);
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(1, 1, 1)));
    out.push(solid(g, hex));
  }
  const e = pts[pts.length - 1];
  out.push(solid(new THREE.SphereGeometry(r1 * 1.5, 6, 4), hex, M4(e.x, e.y, e.z)));
  return out;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// --- the corals: unit-sized shapes, white-ish, tinted per instance (each reef's own colours) -----------------------
function brainGeo() {
  // a squashed dome with meandering grooves
  return shadeBy(new THREE.SphereGeometry(0.5, 20, 12, 0, TAU, 0, Math.PI * 0.55).scale(1, 0.75, 1), (x, y, z) => {
    const g = Math.sin(x * 22 + Math.sin(z * 17) * 2.2) * Math.sin(z * 19 + Math.cos(x * 13) * 2);
    return g > 0.35 ? [0.55, 0.55, 0.55] : [1, 1, 1];
  });
}
function staghornGeo(rnd) {
  const parts = [];
  const grow = (p, d, len, r, depth) => {
    const e = p.clone().addScaledVector(d, len);
    parts.push(...branch([p, p.clone().lerp(e, 0.5).add(V((rnd() - 0.5) * 0.05, 0, (rnd() - 0.5) * 0.05)), e], r, r * 0.7, "#ffffff", 5));
    if (depth <= 0) return;
    for (let k = 0; k < 2; k++) {
      const nd = d.clone().add(V((rnd() - 0.5) * 1.3, 0.25 + rnd() * 0.3, (rnd() - 0.5) * 1.3)).normalize();
      grow(e, nd, len * 0.72, r * 0.72, depth - 1);
    }
  };
  for (let k = 0; k < 4; k++) grow(V((rnd() - 0.5) * 0.2, 0, (rnd() - 0.5) * 0.2), V((rnd() - 0.5) * 0.8, 1, (rnd() - 0.5) * 0.8).normalize(), 0.32, 0.045, 2);
  return mergeGeometries(parts, false);
}
function tableGeo() {
  const top = shadeBy(new THREE.CylinderGeometry(0.62, 0.5, 0.06, 24, 1), (x, y, z) => (Math.sin(Math.atan2(z, x) * 14) > 0.6 ? [0.8, 0.8, 0.8] : [1, 1, 1]));
  top.translate(0, 0.42, 0);
  return mergeGeometries([top, solid(new THREE.CylinderGeometry(0.06, 0.11, 0.42, 8), "#d9d9d9", M4(0, 0.21, 0))], false);
}
function fanGeo() {
  // a gorgonian: a flat fan of forking branches, standing up (thin across z)
  const parts = [], fork = (p, a, len, r, depth) => {
    const e = p.clone().add(V(Math.sin(a) * len, Math.cos(a) * len, 0));
    parts.push(...branch([p, e], r, r * 0.8, "#ffffff", 4));
    if (depth > 0) for (const s of [-0.38, 0.38]) fork(e, a + s, len * 0.78, r * 0.75, depth - 1);
  };
  fork(V(0, 0, 0), 0, 0.28, 0.03, 4);
  return mergeGeometries(parts, false);
}
function tubesGeo(rnd) {
  const parts = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + rnd(), r = 0.06 + rnd() * 0.04, h = 0.35 + rnd() * 0.45, x = Math.cos(a) * 0.12, z = Math.sin(a) * 0.12;
    parts.push(solid(new THREE.CylinderGeometry(r, r * 0.8, h, 10, 1, true), "#ffffff", M4(x, h / 2, z, (rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3)));
    parts.push(solid(new THREE.TorusGeometry(r, 0.012, 5, 10), "#e6e6e6", M4(x, h, z, Math.PI / 2, 0, 0)));
  }
  return mergeGeometries(parts, false);
}
function softGeo(rnd) {
  // a soft coral: a stubby trunk and lobes of polyps
  const parts = [solid(new THREE.CylinderGeometry(0.08, 0.12, 0.25, 8), "#e0e0e0", M4(0, 0.12, 0))];
  for (let k = 0; k < 9; k++) {
    const a = rnd() * TAU, r = 0.08 + rnd() * 0.12, y = 0.22 + rnd() * 0.22;
    parts.push(shadeBy(new THREE.SphereGeometry(0.09 + rnd() * 0.05, 8, 6).translate(Math.cos(a) * r, y, Math.sin(a) * r), (x, yy, z) => (Math.sin(x * 90) * Math.sin(z * 90) > 0.5 ? [0.75, 0.75, 0.75] : [1, 1, 1])));
  }
  return mergeGeometries(parts, false);
}
function seaPenGeo() {
  // a sea pen: a glowing feather on a stalk (the deep floor's)
  const parts = [solid(new THREE.CylinderGeometry(0.015, 0.025, 0.5, 6), "#ffffff", M4(0, 0.25, 0))];
  for (let k = 0; k < 10; k++) for (const s of [-1, 1]) parts.push(solid(new THREE.BoxGeometry(0.16 - k * 0.01, 0.012, 0.03), "#ffffff", M4(s * (0.08 - k * 0.005), 0.12 + k * 0.045, 0, 0, 0, s * 0.35)));
  return mergeGeometries(parts, false);
}
function whipGeo() {
  return mergeGeometries(branch([V(0, 0, 0), V(0.05, 0.6, 0), V(-0.04, 1.2, 0.02), V(0.08, 1.8, -0.03)], 0.025, 0.008, "#ffffff", 5), false);
}

// the reef's palettes (Send colours, and the reef's own)
const CORAL = ["#ff5fa8", "#ff8a3d", PAL.magenta, "#b06bff", PAL.lime, "#ffd23a", "#5ff2d9", "#ff6b5b", "#7ad7ff", "#e6f47a"];
// --- the fish: one shape, painted per instance (white with a darker back and a tail band, tinted by its species) -------
function fishGeo() {
  const g = new THREE.SphereGeometry(1, 10, 7).scale(0.32, 0.55, 1);
  const body = shadeBy(g, (x, y, z) => (z < -0.55 ? [0.55, 0.55, 0.55] : y > 0.25 ? [0.78, 0.78, 0.78] : [1, 1, 1]));
  const tail = solid(new THREE.ConeGeometry(0.42, 0.55, 3).rotateX(-Math.PI / 2).scale(0.2, 1, 1), "#bdbdbd", M4(0, 0, -1.15));
  const dorsal = solid(new THREE.ConeGeometry(0.3, 0.55, 3).scale(0.15, 1, 1), "#cfcfcf", M4(0, 0.55, -0.1, -0.4, 0, 0));
  const eye = solid(new THREE.SphereGeometry(0.11, 6, 4), "#111018", M4(0.22, 0.12, 0.6, 0, 0, 0, 1, 1, 0.7));
  const eye2 = solid(new THREE.SphereGeometry(0.11, 6, 4), "#111018", M4(-0.22, 0.12, 0.6, 0, 0, 0, 1, 1, 0.7));
  return mergeGeometries([body, tail, dorsal, eye, eye2], false);
}
// the reef fish: [name, colour, scale (m long), how many in a school]
const REEF_FISH = [
  ["blue tang", "#2f7dff", 0.26, 8],
  ["yellow tang", "#ffe04a", 0.2, 10],
  ["butterflyfish", "#fff2a6", 0.17, 6],
  ["parrotfish", "#3fe0b0", 0.42, 4],
  ["sergeant major", "#d9f27a", 0.18, 12],
  ["anthias", "#ff7bd5", 0.12, 16],
  ["grouper", "#8a6a4a", 0.95, 1],
];

/**
 * @param o.ocean  ocean.js's api (surfaceAt, fieldMin, WATER_Y)
 * @param o.deep   sea/deep.js deepMap
 */
export function createReefs({ scene, eng, ocean, deep, layout, camera }) {
  const tier = eng.tier ?? 3;
  const group = new THREE.Group();
  group.name = "reefs";
  scene.add(group);
  const W = ocean.WATER_Y;
  const rnd = rng(Math.floor(hash01("reefs", 7) * 1e9));
  const [bx0, bz0, bx1, bz1] = layout.bounds;
  const [cx, cz] = layout.center ?? [(bx0 + bx1) / 2, (bz0 + bz1) / 2];
  const uTime = { value: 0 };

  // --- where: reef patches on the shelf's edge and down the slope, deep-coral fields on the abyss's floor --------------
  const want = { reef: tier >= 3 ? 70 : tier === 2 ? 46 : 26, deep: tier >= 3 ? 26 : tier === 2 ? 16 : 9 };
  const patches = [];
  const spot = (kind) => {
    for (let k = 0; k < 4000; k++) {
      const x = bx0 - 360 + rnd() * (bx1 - bx0 + 720), z = bz0 - 360 + rnd() * (bz1 - bz0 + 720);
      if (Math.hypot(x - cx, z - cz) > 530 || ocean.fieldMin(x, z) < 6) continue;
      const depth = deep.depthAt(x, z), off = deep.offAt(x, z);
      if (kind === "reef" ? depth < 14 || depth > 70 || off > 200 : depth < 85) continue;
      if (patches.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (kind === "reef" ? 26 * 26 : 40 * 40))) continue;
      return { x, z, depth };
    }
    return null;
  };
  for (const kind of ["reef", "deep"])
    for (let i = 0; i < want[kind]; i++) {
      const s = spot(kind);
      if (s) patches.push({ kind, ...s, r: kind === "reef" ? 9 + rnd() * 6 : 12 + rnd() * 8, items: [], schools: [], shown: false });
    }

  // --- the coral kinds: one InstancedMesh each, filled with the patches near you ---------------------------------------
  const coralMat = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.02, emissive: new THREE.Color("#2a0f3a"), emissiveIntensity: 0.35 }), PAL.cyan, 0.3);
  coralMat.name = "Toy_coral";
  const glowMat = neon(PAL.cyan, 2.4);
  const KINDS = {
    brain: { geo: brainGeo(), size: [0.6, 1.6] },
    staghorn: { geo: staghornGeo(rnd), size: [0.7, 1.5] },
    table: { geo: tableGeo(), size: [0.8, 2.2] },
    fan: { geo: fanGeo(), size: [0.8, 1.8] },
    tubes: { geo: tubesGeo(rnd), size: [0.7, 1.4] },
    soft: { geo: softGeo(rnd), size: [0.8, 1.6] },
    pen: { geo: seaPenGeo(), size: [1.4, 2.6], glow: true },
    whip: { geo: whipGeo(), size: [1.3, 2.4], glow: true },
  };
  const per = { reef: ["brain", "staghorn", "table", "fan", "tubes", "soft"], deep: ["pen", "whip", "fan"] };
  const n = tier >= 3 ? 34 : tier === 2 ? 24 : 16; // corals on a reef patch
  const col = new THREE.Color();
  for (const p of patches) {
    const pal = [0, 1, 2].map(() => CORAL[Math.floor(rnd() * CORAL.length)]);
    const count = p.kind === "reef" ? n : Math.round(n * 0.6);
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * p.r, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (ocean.fieldMin(x, z) < 3) continue;
      const kind = per[p.kind][Math.floor(rnd() * per[p.kind].length)], K = KINDS[kind];
      const s = K.size[0] + rnd() * (K.size[1] - K.size[0]) * (1 - r / p.r * 0.5);
      p.items.push({ kind, x, y: deep.bedAt(x, z) - 0.05, z, ry: rnd() * TAU, tilt: (rnd() - 0.5) * 0.2, s, c: p.kind === "deep" ? (kind === "fan" ? "#6a3cff" : rnd() < 0.5 ? PAL.cyan : PAL.magenta) : pal[Math.floor(rnd() * 3)] });
    }
  }
  const counts = {};
  for (const p of patches) for (const it of p.items) counts[it.kind] = (counts[it.kind] ?? 0) + 1;
  for (const [k, K] of Object.entries(KINDS)) {
    K.mesh = new THREE.InstancedMesh(K.geo, K.glow ? glowMat : coralMat, Math.max(1, counts[k] ?? 0));
    K.mesh.name = `coral-${k}`;
    K.mesh.count = 0;
    K.mesh.frustumCulled = false;
    K.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (!K.glow) K.mesh.setColorAt(0, col.set("#ffffff"));
    group.add(K.mesh);
  }

  // --- the fish: schools round each reef, bait balls in open water, lanternfish in the deep --------------------------------
  const fishMat = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15 }), PAL.cyan, 0.35);
  fishMat.name = "Toy_reefFish";
  fishMat.onBeforeCompile = ((rim) => (sh, r) => {
    rim(sh, r);
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat tl = clamp(-transformed.z, 0.0, 1.4); transformed.x += sin(uTime * 11.0 + float(gl_InstanceID) * 1.7 - transformed.z * 3.0) * 0.12 * tl * tl;");
  })(fishMat.onBeforeCompile);
  fishMat.customProgramCacheKey = () => "reef-fish";
  const fishGeom = fishGeo();
  const schools = [];
  const addSchool = (p, kind, sp, cxs, cys, czs, R) => {
    const fish = [];
    for (let i = 0; i < sp.n; i++) fish.push({ ph: rnd() * TAU, ro: 0.55 + rnd() * 0.6, yo: (rnd() - 0.5) * 0.8, w: 0.85 + rnd() * 0.3 });
    const s = { kind, sp, x: cxs, y: cys, z: czs, R, w: (0.18 + rnd() * 0.25) * (rnd() < 0.5 ? -1 : 1), fish, scare: 0, ph: rnd() * TAU };
    schools.push(s);
    p?.schools.push(s);
    return s;
  };
  for (const p of patches) {
    if (p.kind === "reef") {
      const k = tier >= 3 ? 4 : tier === 2 ? 3 : 2;
      for (let i = 0; i < k; i++) {
        const [name, c, len, num] = REEF_FISH[Math.floor(rnd() * REEF_FISH.length)];
        const y = Math.min(W - 2, deep.bedAt(p.x, p.z) + 1.2 + rnd() * 2.5);
        addSchool(p, "reef", { name, c, len, n: Math.max(1, Math.round(num * (tier >= 3 ? 1 : 0.7))) }, p.x + (rnd() - 0.5) * p.r, y, p.z + (rnd() - 0.5) * p.r, 1.5 + rnd() * 3 + (num === 1 ? 5 : 0));
      }
    } else addSchool(p, "lantern", { name: "lanternfish", c: "#0d1630", len: 0.12, n: tier >= 3 ? 24 : 14 }, p.x, deep.bedAt(p.x, p.z) + 6 + rnd() * 14, p.z, 4 + rnd() * 3);
  }
  // bait balls: silver sardines out over the slope
  for (let i = 0, made = 0; i < 400 && made < (tier >= 3 ? 8 : 5); i++) {
    const x = bx0 - 300 + rnd() * (bx1 - bx0 + 600), z = bz0 - 300 + rnd() * (bz1 - bz0 + 600);
    if (Math.hypot(x - cx, z - cz) > 500 || ocean.fieldMin(x, z) < 40 || deep.depthAt(x, z) < 30) continue;
    const p = { kind: "open", x, z, r: 6, items: [], schools: [], shown: false, depth: deep.depthAt(x, z) };
    patches.push(p);
    addSchool(p, "bait", { name: "sardines", c: "#d8e6f2", len: 0.2, n: tier >= 3 ? 90 : 50 }, x, W - 8 - rnd() * 14, z, 3.2);
    made++;
  }
  const nFish = schools.reduce((s, sc) => s + (sc.kind === "lantern" ? 0 : sc.sp.n), 0), nLantern = schools.reduce((s, sc) => s + (sc.kind === "lantern" ? sc.sp.n : 0), 0);
  const fishMesh = new THREE.InstancedMesh(fishGeom, fishMat, Math.max(1, nFish));
  fishMesh.name = "reef-fish";
  fishMesh.count = 0;
  fishMesh.frustumCulled = false;
  fishMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fishMesh.setColorAt(0, col.set("#ffffff"));
  group.add(fishMesh);
  const lanternMesh = new THREE.InstancedMesh(fishGeom, neon(PAL.cyan, 2.2), Math.max(1, nLantern));
  lanternMesh.name = "lanternfish";
  lanternMesh.count = 0;
  lanternMesh.frustumCulled = false;
  lanternMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(lanternMesh);

  // --- each frame ---------------------------------------------------------------------------------------------------------
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ"), vp = new THREE.Vector3(), vs = new THREE.Vector3();
  const near = [];
  let lastCam = null, coralShown = 0;
  const NEAR = tier >= 3 ? 95 : tier === 2 ? 75 : 55;
  function fillCorals(c) {
    near.length = 0;
    for (const p of patches) if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 < (NEAR + p.r) ** 2) near.push(p);
    const k = {};
    for (const name of Object.keys(KINDS)) k[name] = 0;
    for (const p of near)
      for (const it of p.items) {
        const K = KINDS[it.kind], i = k[it.kind]++;
        e.set(it.tilt, it.ry, it.tilt * 0.5);
        K.mesh.setMatrixAt(i, mtx.compose(vp.set(it.x, it.y, it.z), q.setFromEuler(e), vs.setScalar(it.s)));
        if (!K.glow) K.mesh.setColorAt(i, col.set(it.c));
      }
    coralShown = 0;
    for (const [name, K] of Object.entries(KINDS)) {
      K.mesh.count = k[name];
      K.mesh.visible = k[name] > 0;
      K.mesh.instanceMatrix.needsUpdate = true;
      if (K.mesh.instanceColor) K.mesh.instanceColor.needsUpdate = true;
      coralShown += k[name];
    }
  }
  const stats = { patches: patches.length, corals: patches.reduce((s, p) => s + p.items.length, 0), schools: schools.length, fish: nFish + nLantern, shownCorals: 0, shownFish: 0 };
  return {
    group,
    patches,
    stats: () => ({ ...stats, shownCorals: coralShown }),
    update(dt, t, { under, me, reduced }) {
      uTime.value = t;
      const c = camera.position;
      group.visible = under;
      if (!under) return;
      // the corals: refilled when you've moved on a way
      if (!lastCam || (lastCam.x - c.x) ** 2 + (lastCam.z - c.z) ** 2 > 64) {
        lastCam = { x: c.x, z: c.z };
        fillCorals(c);
      }
      // the fish: every school near you, on its closed paths (scattered a little while you're close)
      let nf = 0, nl = 0;
      const R2 = (NEAR * 0.8) ** 2;
      for (const s of schools) {
        if ((s.x - c.x) ** 2 + (s.z - c.z) ** 2 > R2) continue;
        const dm = Math.hypot(me.x - s.x, me.y - s.y, me.z - s.z);
        s.scare += ((dm < s.R + 2.5 ? 1 : 0) - s.scare) * Math.min(1, dt * (dm < s.R + 2.5 ? 3 : 0.5));
        const mesh = s.kind === "lantern" ? lanternMesh : fishMesh;
        const tt = reduced ? t * 0.4 : t;
        for (const f of s.fish) {
          // round the school's middle, each on its own ring and bob; bait balls a tight spinning ball
          const a = tt * s.w * f.w + f.ph, R = s.R * f.ro * (1 + s.scare * 0.9);
          const ball = s.kind === "bait";
          const x = s.x + Math.cos(a) * R * (ball ? Math.cos(f.yo * 2) : 1), z = s.z + Math.sin(a) * R * (ball ? Math.cos(f.yo * 2) : 1);
          const y = s.y + (ball ? Math.sin(f.yo * 2) * s.R * 0.8 : f.yo + Math.sin(tt * 0.9 + f.ph) * 0.35);
          const yaw = Math.atan2(-Math.sin(a) * Math.sign(s.w), Math.cos(a) * Math.sign(s.w));
          e.set(0, yaw, -Math.sign(s.w) * 0.25);
          const i = s.kind === "lantern" ? nl++ : nf++;
          mesh.setMatrixAt(i, mtx.compose(vp.set(x, y, z), q.setFromEuler(e), vs.setScalar(s.sp.len)));
          if (mesh === fishMesh) mesh.setColorAt(i, col.set(s.sp.c));
        }
      }
      fishMesh.count = nf;
      fishMesh.visible = nf > 0;
      lanternMesh.count = nl;
      lanternMesh.visible = nl > 0;
      if (nf) (fishMesh.instanceMatrix.needsUpdate = true), fishMesh.instanceColor && (fishMesh.instanceColor.needsUpdate = true);
      if (nl) lanternMesh.instanceMatrix.needsUpdate = true;
      stats.shownFish = nf + nl;
    },
  };
}
