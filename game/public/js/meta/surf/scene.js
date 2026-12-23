// What the surf draws (UNIVERSE.md §4 "Surfing"): surfboards (shortboards, a fish, longboards: an outline that's
// realistic, rocker and foil, rails, a stringer, thruster fins under the tail, the Send mark on the deck), each break's
// sand beach (dry up the sand, wet and rippled where the swash runs, darker out under the water), the surf patch's grid
// (u along the shore, s out to sea; ocean.js draws it as the sea with the surf in it), and the lip: the sheet of water
// the pitching section throws out over the barrel, rebuilt every frame from surf/wave.js.
import * as THREE from "three";
import { PAL, toy } from "../mats.js";
import { brandMats, sticker } from "../brand.js";
import { REACH, SECTION, SURF, beachAt, crestAt, fromBreak } from "./wave.js";

export const BOARDS = {
  short: { name: "Shortboard", L: 1.85, W: 0.5, T: 0.06, tail: 0.34, nose: 1.6, rocker: 0.11 },
  fish: { name: "Fish", L: 1.7, W: 0.55, T: 0.065, tail: 0.58, nose: 1.1, rocker: 0.07, swallow: true },
  long: { name: "Longboard", L: 2.75, W: 0.58, T: 0.075, tail: 0.5, nose: 0.55, rocker: 0.13 },
};
export const BOARD_COLOURS = [
  { deck: "#f6f2ff", rail: PAL.lime, bottom: "#141a12" },
  { deck: PAL.cyan, rail: "#f6f2ff", bottom: "#0b3550" },
  { deck: PAL.gold, rail: PAL.ink, bottom: "#f6f2ff" },
  { deck: PAL.magenta, rail: "#f6f2ff", bottom: PAL.ink },
  { deck: PAL.lime, rail: PAL.ink, bottom: "#f6f2ff" },
];

/** A surfboard (its nose toward +z, its deck up, the middle at the origin): a group with userData.L. */
export function surfboard(kind = "short", colours = BOARD_COLOURS[0]) {
  const B = BOARDS[kind] ?? BOARDS.short;
  const NT = 28, NV = 10, pos = [], col = [], idx = [];
  const deck = new THREE.Color(colours.deck), rail = new THREE.Color(colours.rail), bot = new THREE.Color(colours.bottom), str = new THREE.Color(PAL.lime);
  // the outline: widest a little behind the middle, the tail its own width, the nose pointed (or round on a longboard)
  const half = (t) => {
    const nose = Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, 0.5 + t * 0.5))), 1 / B.nose);
    const body = Math.sin(Math.PI * (0.18 + 0.82 * t)) ** 0.55;
    return (B.W / 2) * Math.max(B.tail * (1 - t) * 0.9, t < 0.5 ? body * (0.75 + 0.25 * (t / 0.5)) + B.tail * (1 - t / 0.5) * 0.12 : body * nose);
  };
  const rocker = (t) => B.rocker * (Math.pow(Math.max(0, t - 0.55) / 0.45, 2.2) + 0.25 * Math.pow(Math.max(0, 0.25 - t) / 0.25, 2));
  const thick = (t) => B.T * Math.pow(Math.max(0.05, Math.sin(Math.PI * (0.04 + 0.92 * t))), 0.6);
  for (const side of [1, -1]) {
    for (let i = 0; i <= NT; i++) {
      const t = i / NT, z = (t - 0.5) * B.L, w = half(t), y0 = rocker(t), th = thick(t);
      for (let j = 0; j <= NV; j++) {
        const v = (j / NV) * 2 - 1, x = v * w, foil = Math.sqrt(Math.max(0, 1 - v * v)) ** 0.7;
        const y = y0 + (side > 0 ? th * 0.55 * foil : -th * 0.45 * foil * 0.6);
        pos.push(x, y, z);
        const c = side < 0 ? bot : Math.abs(v) > 0.86 ? rail : Math.abs(v) < 0.05 ? str : deck;
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const row = NV + 1, sideN = (NT + 1) * row;
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < NT; i++)
      for (let j = 0; j < NV; j++) {
        const a = s * sideN + i * row + j, b2 = a + row;
        if (s === 0) idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
        else idx.push(a, a + 1, b2, a + 1, b2 + 1, b2);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const grp = new THREE.Group();
  grp.name = `surfboard-${kind}`;
  const body = new THREE.Mesh(g, toy(undefined, { vertexColors: true, rough: 0.28, rim: PAL.cyan, rimStrength: 0.25 }));
  body.castShadow = true;
  grp.add(body);
  // thruster fins under the tail (or twin keels on a fish, a single fin on a longboard)
  const finG = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.11, 0), new THREE.Vector2(-0.02, -0.12), new THREE.Vector2(-0.05, -0.11)]), { depth: 0.008, bevelEnabled: false });
  finG.translate(0, 0, -0.004).rotateY(-Math.PI / 2);
  const finM = toy(colours.rail === PAL.ink ? PAL.ink : "#141a12", { rough: 0.3 });
  const fins = kind === "long" ? [[0, 0.09, 0]] : kind === "fish" ? [[-0.15, 0.13, 0.12], [0.15, 0.13, -0.12]] : [[-0.14, 0.17, 0.1], [0.14, 0.17, -0.1], [0, 0.07, 0]];
  for (const [x, fromTail, toe] of fins) {
    const f = new THREE.Mesh(finG, finM);
    f.position.set(x, rocker(fromTail / B.L) - thick(fromTail / B.L) * 0.27, -B.L / 2 + fromTail);
    f.rotation.y = toe;
    grp.add(f);
  }
  // the Send mark on the deck, up by the nose
  const m = brandMats();
  const st = sticker(m?.badge, B.W * 0.42, B.W * 0.42);
  if (st) {
    st.rotation.x = -Math.PI / 2;
    st.position.set(0, rocker(0.72) + thick(0.72) * 0.56 + 0.002, B.L * 0.22);
    grp.add(st);
  }
  grp.userData.L = B.L;
  grp.userData.kind = kind;
  return grp;
}

/**
 * A break's sand beach: a grid over (u, s), each point on the beach (wave.js beachAt) where it stands over the ground there,
 * tucked under the ground where that's as high (Sendy Beach's own sand round the ring).
 * step: [du, ds] m. ground(x, z): the mountains' (or null). Returns a mesh in world coordinates.
 */
export function beachMesh(B, ground, step = [3, 2], water = -2.2) {
  const W = (B.uHalf ?? SURF.uHalf) + (B.edge ?? SURF.edge) + 36, du = step[0], ds = step[1];
  const nu = Math.ceil((2 * W) / du), ns = Math.ceil(((B.out ?? SURF.out) + SURF.beachIn) / ds);
  const pos = new Float32Array((nu + 1) * (ns + 1) * 3), col = new Float32Array(pos.length);
  const dry = new THREE.Color("#ecd6a4"), wet = new THREE.Color("#b99a68"), deep = new THREE.Color("#4e6f73"), c = new THREE.Color();
  for (let j = 0; j <= ns; j++)
    for (let i = 0; i <= nu; i++) {
      const u = -W + i * du, s = -SURF.beachIn + j * ds, k = (j * (nu + 1) + i) * 3;
      const p = fromBreak(B, s, u), g = ground(p.x, p.z), b = beachAt(s, u, water, B) ?? -99;
      // (where the ground is as high (Sendy Beach's sand round the ring, terrain.js BEACH), this beach tucks under it:
      // only its own shelf further out under the surf shows)
      const y = g != null && g >= b - 0.05 ? g - 0.6 : b + 0.02;
      pos[k] = p.x;
      pos[k + 1] = y;
      pos[k + 2] = p.z;
      const under = water - y;
      if (under < 0) c.copy(dry).lerp(wet, Math.max(0, Math.min(1, (0.6 + under) / 0.6)));
      else c.copy(wet).lerp(deep, Math.min(1, under / 6));
      c.multiplyScalar(0.94 + 0.06 * Math.sin(s * 2.1 + Math.sin(u * 0.3) * 2)); // ripples in the sand
      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }
  const idx = [];
  for (let j = 0; j < ns; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b2 = a + nu + 1;
      idx.push(a, a + 1, b2, a + 1, b2 + 1, b2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // (its faces up, whichever way the grid winds)
  const n = g.attributes.normal;
  if (n.getY(Math.floor(n.count / 2)) < 0) {
    for (let q = 0; q < idx.length; q += 3) [idx[q + 1], idx[q + 2]] = [idx[q + 2], idx[q + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(g, toy(undefined, { vertexColors: true, rough: 0.95, rimStrength: 0 }));
  mesh.name = `surf-beach-${B.id}`;
  mesh.receiveShadow = true;
  return mesh;
}

/** The surf patch's grid: x = u (along the shore), z = s (out to sea), finer where the waves stand up. tier 1–3. */
export function patchGeometry(tier = 3) {
  const du = tier >= 3 ? 0.9 : tier === 2 ? 1.4 : 2.2;
  const W = SECTION + 4; // (the widest break's section: wave.js TYPES)
  const us = [];
  for (let u = -W; u <= W + 1e-6; u += du) us.push(u);
  const ss = [];
  const fine = tier >= 3 ? 0.65 : tier === 2 ? 0.95 : 1.4;
  for (let s = -8; s < 125; s += fine) ss.push(s);
  for (let s = 125; s <= REACH + 4; s += fine * 2.2) ss.push(s);
  const pos = new Float32Array(us.length * ss.length * 3);
  ss.forEach((s, j) => us.forEach((u, i) => pos.set([u, 0, s], (j * us.length + i) * 3)));
  // each quad split along the crest (it comes in oblique: s rises with u on a right and an A-frame's right half), so
  // a sharp crest follows the triangles' edges and doesn't come out as a row of teeth
  const idx = new (pos.length / 3 > 65535 ? Uint32Array : Uint16Array)((us.length - 1) * (ss.length - 1) * 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  let peelNow = null;
  function setPeel(peel) {
    if (peel === peelNow) return;
    peelNow = peel;
    let q = 0;
    for (let j = 0; j < ss.length - 1; j++)
      for (let i = 0; i < us.length - 1; i++) {
        const a = j * us.length + i, b = a + us.length, u = (us[i] + us[i + 1]) / 2;
        if (peel > 0 || (peel === 0 && u > 0)) idx.set([a, b, b + 1, a, b + 1, a + 1], q);
        else idx.set([a, b, a + 1, a + 1, b, b + 1], q);
        q += 6;
      }
    g.index.needsUpdate = true;
  }
  setPeel(0);
  return { geometry: g, uHalf: W, sMin: -8, sMax: REACH + 4, setPeel };
}

/**
 * The lip: the sheet of water a pitching section throws out over its barrel. update(B, waves, water, swell) rebuilds it
 * for the break's waves now (waves: wave.js wavesOf); returns the points where it's landing (for spray).
 */
export function createLip() {
  const NU = 160, NA = 9, verts = NU * NA;
  const pos = new Float32Array(verts * 3), col = new Float32Array(verts * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const idx = new Uint16Array((NU - 1) * (NA - 1) * 6);
  g.setIndex(new THREE.BufferAttribute(idx, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.74, roughness: 0.08, metalness: 0.05, side: THREE.DoubleSide, emissive: new THREE.Color("#0e8f8a"), emissiveIntensity: 0.4, depthWrite: false });
  mat.name = "Surf_lip";
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = "surf-lip";
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  const water = new THREE.Color("#2bb8b0"), foam = new THREE.Color("#f1fbff");
  const land = [];
  // the spray: mist blown back off the top of a pitching lip, up and out to sea (the offshore wind), fading
  const NS = 360, sp = new Float32Array(NS * 3), sv = new Float32Array(NS * 3), sLife = new Float32Array(NS), sA = new Float32Array(NS);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  sg.setAttribute("alpha", new THREE.BufferAttribute(sA, 1).setUsage(THREE.DynamicDrawUsage));
  const spray = new THREE.Points(
    sg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float alpha; varying float vA;
        void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(260.0 / -mv.z, 1.0, 48.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.94, 0.98, 1.0) * a, a); }`,
      blending: THREE.NormalBlending,
      premultipliedAlpha: true,
    }),
  );
  spray.name = "surf-spray";
  spray.frustumCulled = false;
  spray.renderOrder = 2;
  let sNext = 0, sCarry = 0;
  function update(B, waves, rest = -2.2, swell = null, dt = 1 / 60, rate = 1) {
    land.length = 0;
    const tops = [];
    let n = 0, q = 0;
    const uH = B.uHalf ?? SURF.uHalf, slope = B.slope ?? SURF.slope, pitch = B.pitch ?? SURF.pitch;
    for (const w of waves) {
      const Hj = w.H, sb = Hj / (SURF.ratio * slope);
      let runStart = -1;
      for (let iu = 0; iu < 120 && n < NU; iu++) {
        const u = -uH + iu * ((2 * uH) / 119), du = u - w.peak;
        const off = w.alpha * (B.peel === 0 ? Math.abs(du) : Math.max(0, B.peel * du + uH));
        const sc = crestAt(w.tau, B.S0, slope) + off, p = (sb - sc) / pitch;
        const env = 1 - Math.max(0, Math.min(1, (Math.abs(u) - (uH - 30)) / 30));
        if (p <= 0 || p >= 1 || env <= 0.05) {
          runStart = -1;
          continue;
        }
        if (runStart < 0) runStart = n;
        const H = Hj * env, throw_ = Math.min(1, p / 0.35), drop = Math.max(0, (p - 0.35) / 0.65);
        for (let a = 0; a < NA; a++) {
          // from the crest's top, out over the barrel and down: a curl that grows, then falls onto the flat in front
          const k = a / (NA - 1), ang = k * Math.PI * (0.55 + 0.45 * throw_);
          const reach = H * (0.15 + 0.75 * throw_), lift = H * (0.18 * throw_);
          const ds = -Math.sin(ang) * reach, dy = (Math.cos(ang) - 1) * (H * (0.35 + 0.65 * drop)) * 0.55 + lift * Math.sin(ang * 0.8);
          const pt = fromBreak(B, sc + ds, u);
          const y = rest + H * 0.98 + dy + (swell ? swell(pt.x, pt.z) : 0);
          const vi = n * NA + a;
          pos[vi * 3] = pt.x;
          pos[vi * 3 + 1] = y;
          pos[vi * 3 + 2] = pt.z;
          // (clear water at the top, thinning to white where the curtain falls; whiter once it's landing)
          const c = water.clone().lerp(foam, Math.min(1, Math.max(0, (k - 0.45) / 0.55) * 0.85 + drop * 0.3));
          col.set([c.r, c.g, c.b], vi * 3);
          if (a === NA - 1 && drop > 0.6 && iu % 6 === 0) land.push({ x: pt.x, z: pt.z, k: H });
        }
        if (p < 0.75 && iu % 2 === 0) tops.push({ s: sc, u, y: rest + H * (0.98 + 0.18 * throw_), H });
        if (n > runStart)
          for (let a = 0; a < NA - 1; a++) {
            const v0 = (n - 1) * NA + a, v1 = n * NA + a;
            idx.set([v0, v1, v0 + 1, v0 + 1, v1, v1 + 1], q);
            q += 6;
          }
        n++;
      }
    }
    g.setDrawRange(0, q);
    if (q) g.computeVertexNormals(); // (smooth: a sheet of water, not facets)
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.index.needsUpdate = true;
    mesh.visible = q > 0;
    // spray: born along the lip's top, blown up and back out to sea, slowing in the air
    sCarry += tops.length ? dt * 260 * rate : 0;
    while (sCarry >= 1 && tops.length) {
      sCarry -= 1;
      const o = tops[(Math.random() * tops.length) | 0], i = sNext;
      sNext = (sNext + 1) % NS;
      const a0 = fromBreak(B, o.s, o.u), a1 = fromBreak(B, o.s + 1, o.u), out = 2.2 + Math.random() * 2.6 * Math.min(1.4, o.H / 3);
      sp.set([a0.x + (Math.random() - 0.5) * 0.8, o.y + Math.random() * 0.3, a0.z + (Math.random() - 0.5) * 0.8], i * 3);
      sv.set([(a1.x - a0.x) * out, 1.2 + Math.random() * 1.6, (a1.z - a0.z) * out], i * 3);
      sLife[i] = 0.9 + Math.random() * 0.9;
    }
    let live = 0;
    for (let i = 0; i < NS; i++) {
      if (sLife[i] <= 0) {
        sA[i] = 0;
        continue;
      }
      live++;
      sLife[i] -= dt;
      const k = Math.exp(-dt * 1.6);
      sv[i * 3] *= k;
      sv[i * 3 + 2] *= k;
      sv[i * 3 + 1] = sv[i * 3 + 1] * k - 2.5 * dt;
      sp[i * 3] += sv[i * 3] * dt;
      sp[i * 3 + 1] += sv[i * 3 + 1] * dt;
      sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
      sA[i] = Math.max(0, Math.min(1, sLife[i] / 0.6)) * 0.42;
    }
    sg.attributes.position.needsUpdate = true;
    sg.attributes.alpha.needsUpdate = true;
    spray.visible = live > 0;
    return land;
  }
  return { mesh, spray, update };
}
