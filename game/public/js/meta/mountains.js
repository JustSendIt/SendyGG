// The ranges round the world (UNIVERSE.md §4 "The sky and space"): one ring of real mountains
// in place of the old wireframe ring, drawn as two overlapping polar heightfields round the islands'
// centre (foothills close in, the main range behind them), on a floor that never lets the sea through;
// its rim is the world's border (terrain.js RING), with a sea of clouds past it.
// Their ridgelines come from ridged noise (sharp crests), their slopes from an erosion fBm (the
// derivative-damped kind: smooth flanks, gullies running down them), with snow on the high, flat
// parts, strata in the rock and the air's haze laid over them by distance and height (the far
// layer nearly melts into the sky). They light with the sun and the moon (daynight.js): pink
// alpenglow on the snow at dawn and dusk, dark violet silhouettes with a thin neon crest at night.
//
// A low pass in the west (where the sun sets at the equinox and the moon hangs) keeps the synthwave
// sunset in view. They stay under the airspace's floor (sky.json `reach`), so nothing flies into
// them. Detail follows the quality ladder: fewer columns on lower tiers (rebuilt when it changes).
//
// They are ground (ski/resort.js, ski/index.js): you can stand and ski on every one. Where the Sendy Ski Resort is
// carved into the near range its own finer mesh (ski/scene.js) draws the snow, so these meshes follow its shape
// RESORT.sink m under it there. What you stand on is what these triangles draw (`surfaceAt`), not the noise they sample.
//
//   const ranges = buildRanges(scene, { center, tier, floorAt }); ranges.update(dn.state, camera); ranges.setTier(t)
import * as THREE from "three";
import { BASE, LAYERS, layerGrid, layerHeight, noiseAt, polarAt, RING, rowRadius, SAND_GLSL, sandOf } from "./terrain.js";
import { mountainsOf } from "./ski/resort.js";
import { breath } from "../engine/breath.js";

export { LAYERS, layerHeight };

const vert = /* glsl */ `
  attribute float aAo;
  attribute float aSnow;
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vSnow;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vAo = aAo;
    vSnow = aSnow;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const frag = /* glsl */ `
  uniform vec3 uSun;      // the key light's direction (the sun, or the moon at night)
  uniform vec3 uKey;      // its colour × intensity
  uniform vec3 uSkyAmb, uGroundAmb;
  uniform vec3 uHaze;     // the horizon's colour
  uniform vec3 uCam;
  uniform float uHazeK, uNight, uSpace, uTop, uSnowLine, uLow, uDay;
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vSnow;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec3 n = normalize(vN);
    // rock detail finer than the mesh: a bumped normal from a little noise
    float bh = vn(vW.xz * 0.09) * 0.6 + vn(vW.xz * 0.27) * 0.3 + vn(vW.xz * 0.8) * 0.1;
    vec3 dpx = dFdx(vW), dpy = dFdy(vW);
    float dhx = dFdx(bh), dhy = dFdy(bh);
    vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    vec3 nb = abs(det) * n - sign(det) * (dhx * r1 + dhy * r2) * 6.0;
    n = dot(nb, nb) > 1e-12 ? normalize(nb) : n; // (no NaN where the derivatives vanish)
    float y = vW.y;
    float up = n.y;
    // the rock: a cool violet slate, darker low and in the gullies, banded with strata
    vec3 rock = mix(vec3(0.045, 0.035, 0.08), vec3(0.19, 0.155, 0.27), smoothstep(-20.0, uTop, y));
    float strata = 0.5 + 0.5 * sin(y * 0.22 + sin(vW.x * 0.013 + vW.z * 0.011) * 2.5);
    rock *= 0.85 + 0.25 * strata;
    rock *= mix(0.55, 1.0, vAo);
    // snow: high and on the flatter faces, with a ragged line
    float line = uSnowLine + (vSnow - 0.5) * uTop * 0.18;
    float snow = smoothstep(line, line + uTop * 0.05, y) * smoothstep(0.38, 0.62, up);
    vec3 albedo = mix(rock, vec3(0.92, 0.9, 1.0), snow);
    // light: the key (wrapped a little), the sky above and the ground's bounce below, alpenglow on the snow when the sun is low
    float ndl = max(0.0, (dot(n, uSun) + 0.12) / 1.12);
    vec3 amb = mix(uGroundAmb, uSkyAmb, up * 0.5 + 0.5) * (0.55 + 0.45 * vAo);
    vec3 col = albedo * (uKey * ndl * 0.8 + amb * 0.75);
    col += snow * vec3(1.0, 0.36, 0.52) * uLow * ndl * 0.55;
    col = min(col, vec3(1.3)); // bright snow, but under the bloom's threshold (the neon keeps the glow)
    // night: a thin neon crest on the skyline (the silhouette's top edge), never in the day
    vec3 v = normalize(uCam - vW);
    float rf = clamp(1.0 - abs(dot(n, v)), 0.0, 1.0);
    float rim = rf * rf * rf * rf * rf * smoothstep(uTop * 0.35, uTop * 0.85, y);
    col += vec3(1.0, 0.17, 0.84) * rim * uNight * 0.9;
    // the air: haze by distance (thicker low down), thinner the higher you are
    float d = length(vW - uCam);
    float hz = 1.0 - exp(-d * uHazeK);
    hz *= mix(1.0, 0.7, smoothstep(0.0, uTop, y));
    hz *= 1.0 - 0.75 * uSpace;
    col = mix(col, uHaze, clamp(hz, 0.0, 0.94));
    gl_FragColor = vec4(col, 1.0);
  }`;

// the ski field (ski/resort.js FIELD): snow all over this side of the edge, lit up close like the ski areas' own snow
// (ski/scene.js: the ranges' far-off light is a white-out up close), melting into the ranges' look past the edge
const fieldVert = /* glsl */ `
  attribute float aAo;
  attribute float aSnow;
  attribute float aCover;
  attribute float aSand;
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vSnow;
  varying float vCover;
  varying float vSand;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vAo = aAo;
    vSnow = aSnow;
    vCover = aCover;
    vSand = aSand;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const fieldFrag = /* glsl */ `
  uniform vec3 uSun, uKey, uSkyAmb, uGroundAmb, uHaze, uCam;
  uniform float uHazeK, uNight, uSpace, uTop, uSnowLine, uLow;
  varying vec3 vW;
  varying vec3 vN;
  varying float vAo;
  varying float vSnow;
  varying float vCover;
  varying float vSand;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }${SAND_GLSL}
  void main() {
    vec3 n = normalize(vN);
    float up = n.y, y = vW.y;
    float d = length(vW - uCam);
    float far = smoothstep(150.0, 650.0, d);
    // the field: snow, a little blue in the hollows, rock only where it's steep
    vec3 snow = mix(vec3(0.5, 0.56, 0.78), vec3(0.8, 0.83, 0.93), smoothstep(0.15, 0.85, vAo));
    snow = mix(snow, snow * vec3(0.93, 0.95, 1.0), vn(vW.xz * 0.11) * 0.5);
    vec3 stone = mix(vec3(0.07, 0.055, 0.11), vec3(0.2, 0.165, 0.28), vn(vW.xz * 0.35 + y * 0.2));
    float rk = 1.0 - smoothstep(0.5, 0.66, up);
    vec3 ski = mix(mix(snow, stone, rk), mix(vec3(0.92, 0.9, 1.0), stone, rk), far);
    // past the edge, the ranges' look: slate banded with strata, snow high on the flatter faces
    vec3 rock = mix(vec3(0.045, 0.035, 0.08), vec3(0.19, 0.155, 0.27), smoothstep(-20.0, uTop, y));
    rock *= (0.85 + 0.25 * (0.5 + 0.5 * sin(y * 0.22 + sin(vW.x * 0.013 + vW.z * 0.011) * 2.5))) * mix(0.55, 1.0, vAo);
    float line = uSnowLine + (vSnow - 0.5) * uTop * 0.18;
    float hs = smoothstep(line, line + uTop * 0.05, y) * smoothstep(0.38, 0.62, up);
    vec3 range = mix(rock, vec3(0.92, 0.9, 1.0), hs);
    vec3 albedo = mix(range, ski, vCover);
    // Sendy Beach round the foot of it all (terrain.js BEACH): sand from under the water up to where the mountains rise
    albedo = mix(albedo, beachSand(vW), vSand);
    float white = mix(hs, 1.0 - rk, vCover) * (1.0 - vSand);
    float ndl = max(0.0, (dot(n, uSun) + 0.12) / 1.12);
    vec3 amb = mix(uGroundAmb, uSkyAmb, up * 0.5 + 0.5) * (0.6 + 0.4 * vAo);
    float lf = mix(1.0, far, vCover); // (the ranges' light everywhere past the edge)
    vec3 col = albedo * mix(uKey * ndl * 0.34 + amb * 0.4, uKey * ndl * 0.8 + amb * 0.75, lf);
    col = mix(col, col * vec3(0.8, 0.88, 1.1), (1.0 - ndl) * white * 0.5 * (1.0 - lf));
    col += white * vec3(1.0, 0.36, 0.52) * uLow * ndl * 0.5; // alpenglow
    col += vCover * (1.0 - rk) * (1.0 - far) * (1.0 - vSand) * step(0.985, vn(vW.xz * 1.7)) * 0.25 * ndl; // a glint here and there
    col = min(col, vec3(1.3));
    vec3 v = normalize(uCam - vW);
    float rf = clamp(1.0 - abs(dot(n, v)), 0.0, 1.0);
    col += vec3(1.0, 0.17, 0.84) * rf * rf * rf * rf * rf * smoothstep(uTop * 0.35, uTop * 0.85, y) * uNight * 0.9 * (1.0 - vCover);
    float hz = 1.0 - exp(-d * uHazeK);
    hz *= mix(1.0, 0.7, smoothstep(0.0, uTop, y));
    hz *= 1.0 - 0.75 * uSpace;
    col = mix(col, uHaze, clamp(hz, 0.0, 0.94));
    gl_FragColor = vec4(col, 1.0);
  }`;

/**
 * @param o.center   [x, z]: the islands' centre (sky.json bounds' middle)
 * @param o.tier     the engine's quality tier (3, 2, 1)
 * @param o.floorAt  (unused now: the ranges stay under terrain.js RING.cap instead)
 * @param o.doc      sky.json (the resort's place: ski/resort.js), or null
 */
export async function buildRanges(scene, { center = [0, 0], tier = 3, floorAt = null, doc = null } = {}) {
  const group = new THREE.Group();
  group.name = "ranges";
  scene.add(group);
  const [cx, cz] = center;
  const shared = {
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uKey: { value: new THREE.Color(1, 1, 1) },
    uSkyAmb: { value: new THREE.Color(0.4, 0.4, 0.6) },
    uGroundAmb: { value: new THREE.Color(0.1, 0.08, 0.14) },
    uHaze: { value: new THREE.Color(0.2, 0.1, 0.3) },
    uCam: { value: new THREE.Vector3() },
    uNight: { value: 0 },
    uSpace: { value: 0 },
    uLow: { value: 0 },
    uDay: { value: 1 },
  };
  const resort = doc ? mountainsOf(doc) : null;
  const meshes = LAYERS.map((L) => {
    const u = { ...shared, uHazeK: { value: L.haze / 900 }, uTop: { value: L.H }, uSnowLine: { value: L.H * L.snow } };
    const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, fog: false }));
    m.name = `range-${L.id}`;
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    group.add(m);
    return { L, m };
  });
  // the ski field (with the resort): its own mesh over the ring this side of the ranges, the ranges' look past the edge
  const field = resort?.field ?? null;
  if (field) {
    const main = LAYERS.find((L) => L.id === "main") ?? LAYERS[LAYERS.length - 1];
    const u = { ...shared, uHazeK: { value: LAYERS[0].haze / 900 }, uTop: { value: main.H }, uSnowLine: { value: main.H * main.snow } };
    const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: u, vertexShader: fieldVert, fragmentShader: fieldFrag, fog: false }));
    m.name = "range-field";
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    group.add(m);
    meshes.push({ L: { ...field.L, H: main.H, seed: 41 }, m, field });
  }

  // --- the meshes: a polar grid per layer (cols round, rows out), normals and gully shading from the grid ---------------------
  // (a column at a time: it yields between them)
  function* build(L, cols, rows, fld = null) {
    const nv = cols * (rows + 1);
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ao = new Float32Array(nv), sn = new Float32Array(nv);
    const cover = fld ? new Float32Array(nv) : null, sand = fld ? new Float32Array(nv) : null;
    const H = new Float32Array(nv);
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let r = 0; r <= rows; r++) {
        // rows bunch toward the front edge (it's what you see)
        const R = rowRadius(L, r, rows);
        const x = cx + ca * R, z = cz + sa * R;
        const i = c * (rows + 1) + r;
        // the field: the ground, under an area's own mesh RESORT.sink m down; a range: under the field (or its own)
        const h = fld ? fld.heightAt(x, z) : resort ? resort.sunk(L, x, z) : layerHeight(L, x, z, cx, cz);
        if (cover) (cover[i] = fld.cover(x, z)), (sand[i] = sandOf(R, h));
        H[i] = h;
        pos[i * 3] = x;
        pos[i * 3 + 1] = h;
        pos[i * 3 + 2] = z;
        sn[i] = noiseAt(x * 0.02, z * 0.02, L.seed + 5);
      }
      yield;
    }
    // normals from the neighbours (wrapping round), and how sunken each point is (gullies darker)
    const at = (c, r) => ((c + cols) % cols) * (rows + 1) + Math.max(0, Math.min(rows, r));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
    for (let c = 0; c < cols; c++) {
      if (c % 16 === 15) yield;
      for (let r = 0; r <= rows; r++) {
        const i = at(c, r), l = at(c - 1, r), rr = at(c + 1, r), dn = at(c, r - 1), up = at(c, r + 1);
        a.set(pos[rr * 3] - pos[l * 3], pos[rr * 3 + 1] - pos[l * 3 + 1], pos[rr * 3 + 2] - pos[l * 3 + 2]);
        b.set(pos[up * 3] - pos[dn * 3], pos[up * 3 + 1] - pos[dn * 3 + 1], pos[up * 3 + 2] - pos[dn * 3 + 2]);
        n.crossVectors(b, a).normalize();
        if (n.y < 0) n.negate();
        nor[i * 3] = n.x;
        nor[i * 3 + 1] = n.y;
        nor[i * 3 + 2] = n.z;
        const avg = (H[l] + H[rr] + H[dn] + H[up]) * 0.25;
        ao[i] = Math.max(0, Math.min(1, 0.6 + (H[i] - avg) / (L.H * 0.12)));
      }
    }
    yield;
    const idx = new Uint32Array(cols * rows * 6);
    let k = 0;
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++) {
        // (wound so their front faces look up: the other way round they faced down, so seen from above they were culled
        // and the sea showed through the slopes)
        const p0 = at(c, r), p1 = at(c + 1, r), p2 = at(c, r + 1), p3 = at(c + 1, r + 1);
        idx[k++] = p0;
        idx[k++] = p1;
        idx[k++] = p2;
        idx[k++] = p1;
        idx[k++] = p3;
        idx[k++] = p2;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("aAo", new THREE.BufferAttribute(ao, 1));
    g.setAttribute("aSnow", new THREE.BufferAttribute(sn, 1));
    if (cover) g.setAttribute("aCover", new THREE.BufferAttribute(cover, 1)), g.setAttribute("aSand", new THREE.BufferAttribute(sand, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.userData.grid = { cols, rows, H };
    return g;
  }
  const cache = new Map(); // tier → geometries (a tier once built is kept: the ladder goes up and down)
  // (a range wholly under the field isn't built: the near one, with the resort)
  const under = (L) => field && L.id !== "field" && L.R1 <= field.L.R1 - 25;
  let wanted = 0;
  /** The ranges at a quality tier: those drawn now stay till the new ones are ready, built in short steps (engine/breath.js). */
  async function setTier(t) {
    const tt = [1, 2, 3].includes(t) ? t : 3;
    if (tt === wanted) return;
    wanted = tt;
    if (!cache.has(tt)) {
      const gs = [];
      for (const { L, field: fld } of meshes) {
        if (under(L)) {
          gs.push(new THREE.BufferGeometry());
          continue;
        }
        const { cols, rows } = layerGrid(L, tt), steps = build(L, cols, rows, fld);
        let step = steps.next();
        for (; !step.done; step = steps.next()) {
          await breath();
          if (wanted !== tt) return; // (another tier since)
        }
        gs.push(step.value);
      }
      cache.set(tt, gs);
    }
    meshes.forEach((m, i) => (m.m.geometry = cache.get(tt)[i]));
  }
  await setTier(tier);

  // --- past the border: a sea of clouds round the ring (the world's edge; nothing painted beyond it) -------------------
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uT: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uKey, uSkyAmb, uHaze, uCam;
      uniform float uNight, uLow, uT;
      varying vec3 vW;
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        // billows: a few octaves drifting slowly, brighter on their tops, shadowed in the gaps
        vec2 p = vW.xz * 0.006 + vec2(uT * 0.004, uT * 0.0025);
        float b = vn(p) * 0.55 + vn(p * 2.3 + 7.1) * 0.3 + vn(p * 5.1 - 3.3) * 0.15;
        float lit = max(0.0, uSun.y) * 0.6 + 0.4;
        vec3 col = mix(vec3(0.62, 0.6, 0.74), vec3(1.0, 0.97, 1.0), smoothstep(0.3, 0.75, b));
        col = col * (uKey * lit * 0.55 + uSkyAmb * 0.6);
        col += vec3(1.0, 0.45, 0.6) * uLow * smoothstep(0.5, 0.85, b) * 0.25; // dawn and dusk glow on the tops
        col = min(col, vec3(1.2));
        float d = length(vW - uCam);
        col = mix(col, uHaze, clamp(1.0 - exp(-d * 0.00045), 0.0, 0.85));
        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const clouds = new THREE.Mesh(new THREE.RingGeometry(RING.border - 10, 14000, 160, 6).rotateX(-Math.PI / 2), cloudMat);
  clouds.name = "ring-clouds";
  clouds.position.set(cx, RING.clouds, cz);
  clouds.frustumCulled = false;
  group.add(clouds);

  const tmp = new THREE.Color();
  return {
    group,
    meshes,
    setTier,
    /** The light and haze uniforms every range shares (the resort's snow uses them too). */
    uniforms: shared,
    /** Every frame (cheap: uniforms only): the light, the haze and where you are. */
    update(st, camera) {
      shared.uSun.value.copy(st.keyDir);
      shared.uKey.value.copy(st.keyCol);
      shared.uSkyAmb.value.copy(st.skyAmb);
      shared.uGroundAmb.value.copy(st.groundAmb);
      shared.uHaze.value.copy(tmp.copy(st.horizon).lerp(st.zenith, 0.15));
      shared.uCam.value.copy(camera.position);
      shared.uNight.value = st.night;
      shared.uSpace.value = st.space;
      shared.uLow.value = st.twilight;
      shared.uDay.value = st.day;
      cloudMat.uniforms.uT.value = performance.now() / 1000;
    },
    /** The height these meshes draw at (x, z) now (the highest layer there; BASE off them): the ground out here. */
    surfaceAt(x, z) {
      let h = BASE;
      for (const { L, m } of meshes) {
        const g = m.geometry.userData.grid;
        const v = g && polarAt(L, g.cols, g.rows, g.H, x, z, cx, cz);
        if (v != null && v > h) h = v;
      }
      return h;
    },
    /** Triangles drawn now (for the stats). */
    get triangles() {
      return meshes.reduce((s, m) => s + (m.m.geometry.index?.count ?? 0) / 3, 0);
    },
  };
}
