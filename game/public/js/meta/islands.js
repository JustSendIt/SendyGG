// The land: the floating islands drawn from layout.js's fields (a rounded
// slab whose top is exactly the ground you walk on, stepped rock tiers under
// it, a neon trim round the lip and crystal stalactites), the roads, the
// bridges with their neon rails, and Send Town's Launchpad with its warp rings.
// Static geometry is merged per region into one vertex-coloured toy mesh and
// one neon mesh, so an island is a handful of draw calls.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { contours, hash01, rng } from "./layout.js";
import { PAL, glowColor, neon, paint, toy } from "./mats.js";
import { DISTRICTS } from "./worlds.js";
import { WATER_Y } from "./waves.js";
import { biomeOf } from "./biomes.js";
import { starGates } from "./stargate.js";
import { DASH_Y, ROAD_W, ROAD_Y, roadDashes, roadSteps } from "./road-surface.js";
import { setRoads } from "./roadcharge.js";
import { ETHER, roadGlow } from "./roadglow.js";
import { plainGeo as strip } from "../helpers.js";

// ground (top), lip (top edge), rock (tiers), road, road edge neon, trim neon
export const LOOKS = {
  town: { top: "#222b21", lip: "#3b4a37", rock: "#262c24", rock2: "#111510", road: "#151a14", line: PAL.acid, trim: PAL.white, trim2: PAL.acid },
  forge: { top: "#5a6690", lip: "#7a88b4", rock: "#2d2655", rock2: "#1b1638", road: "#24203d", line: PAL.diamond, trim: PAL.diamond, trim2: PAL.cyan },
  kingdom: { top: "#69c24a", lip: "#8fdc5c", rock: "#7a5240", rock2: "#4a2f2c", road: "#e8d3a2", line: null, trim: PAL.gold, trim2: PAL.white },
  valley: { top: "#8ed43a", lip: "#b2ea55", rock: "#6c5440", rock2: "#3f2e2a", road: "#f1e4c1", line: null, trim: PAL.acid, trim2: PAL.cyan },
  frontier: { top: "#eaa58e", lip: "#f6c2a8", rock: "#9a4d58", rock2: "#5c2a3f", road: "#c97b66", line: PAL.pink, trim: PAL.pink, trim2: PAL.cyan },
  sendlings: { top: "#3b4134", lip: "#8fb000", rock: "#262c24", rock2: "#111510", road: "#151a14", line: PAL.acid, trim: PAL.gold, trim2: PAL.acid },
  // Sendy Universe (layout-spiral.js): pearl-white crystal ground, each district's own colour in its lines and trim
  ...Object.fromEntries(
    DISTRICTS.map((d) => [d.id, { top: d.id === "palace" ? "#eeeaf8" : "#d9d5e6", lip: "#ffffff", rock: "#8d88b0", rock2: "#4a456c", road: "#f6f3ff", line: d.id === "palace" ? PAL.pink : d.color, trim: d.id === "palace" ? PAL.white : d.color, trim2: PAL.white }]),
  ),
};
// a Crystal Palace district's ground is its biome's (biomes.js): meadow, slate, sand or pearl
for (const d of DISTRICTS) if (biomeOf(d.id)) Object.assign(LOOKS[d.id], biomeOf(d.id).ground);
const look = (r) => LOOKS[r] ?? LOOKS.town;

const TOP_DEPTH = 2.2, TOP_BEVEL = 0.75;
const UP = new THREE.Vector3(0, 1, 0);
const TIERS = [
  { level: -6, top: -3.4, depth: 3.2 },
  { level: -13, top: -7.2, depth: 3.6 },
  { level: -21, top: -11.4, depth: 4.2 },
];

// The ground's own pattern, drawn in the shader on the islands' tops (the top cap is a few big triangles, so
// it can't carry detail in its vertices): grass patches in the Kingdom and the Valley, slate cracks with diamond
// glints on Forge Peak, rippled rose sand on the Frontier, and Send Town's faint neon street grid.
const PATTERN = { kingdom: 0, valley: 0, forge: 1, town: 2, frontier: 3, sendlings: 2 };
for (const d of DISTRICTS) PATTERN[d.id] = biomeOf(d.id)?.pattern ?? 4; // (the Crystal Palace: its biome's, biomes.js; crystal paving round the palace)
/** A region's ground pattern (0 meadow, 1 slate, 2 street grid, 3 sand, 4 paving): what your steps sound like on it. */
export const patternOf = (r) => PATTERN[r] ?? 0;
/** A region's own look and ground pattern (a kit world's islands, js/kit/: each its biome's, in its world's colours). */
export function setLook(r, lk, pattern = 0) {
  LOOKS[r] = { ...LOOKS.town, ...lk };
  PATTERN[r] = pattern;
}
function landMaterial(r) {
  const m = toy(undefined, { vertexColors: true, rough: 0.92, rimStrength: 0, name: `Land_${r}` }).clone();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPattern = { value: PATTERN[r] ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLandPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvLandPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vLandPos;
        uniform int uPattern;
        float lh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float ln(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(lh(i), lh(i + vec2(1, 0)), f.x), mix(lh(i + vec2(0, 1)), lh(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          float top = smoothstep(-0.25, -0.02, vLandPos.y);
          vec2 q = vLandPos.xz;
          vec3 c = diffuseColor.rgb;
          if (uPattern == 0) {
            float n = ln(q * 0.07) * 0.6 + ln(q * 0.23) * 0.3 + ln(q * 1.7) * 0.1;
            c *= mix(0.8, 1.16, n);
          } else if (uPattern == 1) {
            vec2 g = fract(q * 0.16) - 0.5;
            float crack = smoothstep(0.47, 0.5, max(abs(g.x + 0.12 * sin(q.y * 0.7)), abs(g.y + 0.12 * sin(q.x * 0.6))));
            c *= mix(1.0, 0.62, crack) * mix(0.9, 1.08, ln(q * 0.2));
            c += vec3(0.25, 0.55, 0.7) * step(0.985, lh(floor(q * 1.3))) * 0.6;
          } else if (uPattern == 2) {
            vec2 g = abs(fract(q / 8.0) - 0.5) * 8.0;
            float line = 1.0 - smoothstep(0.05, 0.16, min(g.x, g.y));
            c = c * mix(0.92, 1.06, ln(q * 0.1)) + vec3(0.42, 0.55, 0.05) * line * 0.5;
          } else if (uPattern == 4) {
            // crystal paving: big pale slabs, fine grout, a glint here and there
            vec2 g = abs(fract(q / 3.2 + vec2(0.5 * step(0.5, fract(q.y / 6.4)), 0.0)) - 0.5) * 3.2;
            float grout = 1.0 - smoothstep(0.03, 0.09, min(g.x, g.y));
            c = c * mix(0.95, 1.04, ln(q * 0.35)) * (1.0 - grout * 0.16);
            c += vec3(0.55, 0.5, 0.7) * step(0.992, lh(floor(q * 2.1))) * 0.5;
          } else {
            float rip = sin(q.x * 0.55 + q.y * 0.2 + ln(q * 0.15) * 4.0) * 0.5 + 0.5;
            c *= mix(0.9, 1.08, rip) * mix(0.92, 1.05, ln(q * 0.3));
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, c, top);
        }`,
      );
  };
  m.customProgramCacheKey = () => `land-${PATTERN[r] ?? 0}`;
  return m;
}

/** Extrudes closed [x, z] loops into a rounded slab whose top is at topY. */
function slab(loops, topY, depth, bevel) {
  const geos = [];
  for (const loop of loops) {
    const shape = new THREE.Shape(loop.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, steps: 1, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, topY - depth - bevel, 0);
    geos.push(strip(g));
  }
  return geos.length ? mergeGeometries(geos, false) : null;
}

/**
 * An island's beach (layout-spiral.js shoreOf: { ys, lim, own } on the island's own grid): the sand from the flat's edge,
 * where the lawn gives way to it, down past the waterline (wet and darker there) to the shelf's foot under the water.
 * (own: the squares that are this part's to draw, where one land is shared out between parts: the next part draws its
 * own, and along the line between them just a strip of lawn under the flats' meeting edges.)
 */
function beachGeo(g, { ys, lim, own = null }, B, L) {
  const { w, h, f, x0, z0, res } = g;
  const cTop = new THREE.Color(L.top), cSand = new THREE.Color(L.sand ?? "#efdcaa"), c = new THREE.Color();
  const sm = (a, b, v) => {
    const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const pos = [], col = [], idx = [], at = new Int32Array(w * h).fill(-1);
  const vert = (i, j) => {
    const k = j * w + i;
    if (at[k] >= 0) return at[k];
    const y = f[k] <= -B.in ? -0.03 : Math.min(-0.03, ys[k]); // (just under the flat's cap where they meet)
    pos.push(x0 + i * res, y, z0 + j * res);
    c.copy(cTop).lerp(cSand, sm(-0.04, -0.45, y)); // the lawn gives way to the sand as it falls
    c.multiplyScalar(1 - 0.26 * sm(WATER_Y + 0.35, WATER_Y - 0.1, y) - 0.22 * sm(WATER_Y - 0.1, WATER_Y - 1.4, y)); // wet, then under
    col.push(c.r, c.g, c.b);
    return (at[k] = pos.length / 3 - 1);
  };
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const k = j * w + i;
      if ((own && !own[k]) || Math.max(f[k], f[k + 1], f[k + w], f[k + w + 1]) <= -B.in - 2 || Math.min(lim[k], lim[k + 1], lim[k + w], lim[k + w + 1]) > 3) continue; // (the flat's, or the open water's: 2 m under the flat's edge, whose corners are rounded off where two parts meet at the shore)
      const a = vert(i, j), b = vert(i + 1, j), c2 = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c2, b, b, c2, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo.toNonIndexed();
}

/** Colours a slab: its flat top `top`, the lip `lip`, the sides from `side` down to `deep`. */
function colourSlab(g, { top, lip, side, deep, topY, bottomY }) {
  const p = g.attributes.position, n = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const cTop = new THREE.Color(top), cLip = new THREE.Color(lip), cSide = new THREE.Color(side), cDeep = new THREE.Color(deep), tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), ny = n.getY(i);
    if (ny > 0.92 && y > topY - 0.05) tmp.copy(cTop);
    else if (y > topY - 0.6) tmp.copy(cLip);
    else tmp.copy(cSide).lerp(cDeep, Math.min(1, Math.max(0, (topY - y) / Math.max(1, topY - bottomY))));
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** A ribbon along a closed loop, offset `out` from it, from y0 to y1 (a neon band round an island). */
function band(loop, out, y0, y1) {
  const pos = [];
  const n = loop.length;
  // the loop's winding decides which side is "out"
  let a = 0;
  for (let i = 0; i < n; i++) a += loop[i][0] * loop[(i + 1) % n][1] - loop[(i + 1) % n][0] * loop[i][1];
  const sgn = a > 0 ? -1 : 1;
  const off = loop.map((p, i) => {
    const q = loop[(i + 1) % n], o = loop[(i + n - 1) % n];
    let tx = q[0] - o[0], tz = q[1] - o[1];
    const L = Math.hypot(tx, tz) || 1;
    tx /= L;
    tz /= L;
    return [p[0] + tz * out * sgn, p[1] - tx * out * sgn];
  });
  for (let i = 0; i < n; i++) {
    const p = off[i], q = off[(i + 1) % n];
    pos.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y0, p[1], q[0], y1, q[1], p[0], y1, p[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A warp ring: an upright neon torus with a swirling portal inside. Returns the group. */
export function warpRing(color, { radius = 1.7 } = {}) {
  color = glowColor(color); // (the worlds' lights are white, not pink: mats.js)
  const g = new THREE.Group();
  g.name = "warpRing";
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.15, 10, 40), neon(color, 2.4));
  ring.position.y = radius + 0.35;
  g.add(ring);
  const portal = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.1, 40), portalMaterial(color));
  portal.position.y = radius + 0.35;
  g.add(portal);
  const base = new THREE.Mesh(paint(strip(new THREE.CylinderGeometry(radius * 0.75, radius * 0.9, 0.35, 24)), PAL.ink), toy(undefined, { vertexColors: true, rim: color }));
  base.position.y = 0.17;
  base.castShadow = true;
  g.add(base);
  g.userData.portal = portal;
  return g;
}

const portalMats = new Map();
export const portalTime = { value: 0 };
function portalMaterial(color) {
  if (portalMats.has(color)) return portalMats.get(color);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: portalTime, uColor: { value: new THREE.Color(color) } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
        float s = sin(a * 3.0 + r * 9.0 - uTime * 4.0) * 0.5 + 0.5;
        float glow = smoothstep(1.0, 0.2, r);
        vec3 c = mix(uColor * 0.4, vec3(1.0), pow(s, 6.0) * 0.6) * (0.5 + 1.6 * s) * glow;
        gl_FragColor = vec4(c * 0.9, glow * (0.3 + 0.4 * s));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  m.name = "Neon_portal";
  portalMats.set(color, m);
  return m;
}

/**
 * Builds the land into `root` and registers its colliders.
 * Returns { regions: { r: Group }, rings: [{ x, z, ry, to, color, label }], update(t) }.
 */
export function* islandsInSteps(root, layout, colliders) {
  const regions = {};
  const rings = [];
  // every road of the world, its region's, and the dashes down them (road-surface.js: none where another road crosses)
  const segs = [], segRegion = [];
  for (const r of layout.regionIds) for (const s of layout.roads[r] ?? []) (segs.push(s), segRegion.push(r));
  const dashes = roadDashes(segs, { w: ROAD_W });
  setRoads(segs, ROAD_W); // (roadcharge.js: on these, nitro lasts)
  for (const r of layout.regionIds) {
    const L = look(r);
    const g = layout.islands[r];
    const grp = new THREE.Group();
    grp.name = `island-${r}`;
    const solid = [], glow = [], glowColors = [];
    // the top slab: its top cap is the walkable ground, to the centimetre (with a beach, layout-spiral.js: its flat,
    // `in` m inside the edge, deep enough to meet the first tier; the sand slopes on from there into the water)
    const shore = layout.beach ? layout.shoreOf?.(r) : null;
    yield;
    const top = contours(g, shore ? -layout.beach.in : 0, { smooth: 2, tol: 0.2 });
    const slabTop = shore ? slab(top, 0, 3.3, 0.05) : slab(top, 0, TOP_DEPTH, TOP_BEVEL);
    // (under a beach the slab's lip is hidden but for a hair's breadth at the sand's top: the lawn's colour there)
    if (slabTop) solid.push(colourSlab(slabTop, { top: L.top, lip: shore ? L.top : L.lip, side: shore ? L.top : L.lip, deep: L.rock, topY: 0, bottomY: -TOP_DEPTH - 2 * TOP_BEVEL }));
    yield;
    // the rock tiers under it
    let lowest = top;
    for (const t of TIERS) {
      const loops = contours(g, t.level, { smooth: 2, tol: 0.35 });
      if (!loops.length) continue;
      lowest = loops;
      const s = slab(loops, t.top, t.depth, 0.6);
      if (s) solid.push(colourSlab(s, { top: L.rock, lip: L.rock, side: L.rock, deep: L.rock2, topY: t.top, bottomY: t.top - t.depth - 1.2 }));
      for (const loop of loops) {
        glow.push(band(loop, 0.62, t.top - 0.75, t.top - 0.6));
        glowColors.push(L.trim2);
      }
    }
    yield;
    if (shore) solid.push(beachGeo(g, shore, layout.beach, L));
    yield;
    // the neon trim just under the lip (a beach has none)
    if (!shore) for (const loop of top) {
      glow.push(band(loop, TOP_BEVEL + 0.04, -1.45, -1.15));
      glowColors.push(L.trim);
    }
    // stalactites under the lowest tier
    const rnd = rng(Math.floor(hash01(r, 9) * 1e9));
    for (const loop of lowest) {
      let cx = 0, cz = 0;
      for (const [x, z] of loop) (cx += x), (cz += z);
      cx /= loop.length;
      cz /= loop.length;
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const p = loop[Math.floor(rnd() * loop.length)];
        const t = 0.35 + rnd() * 0.45;
        const x = cx + (p[0] - cx) * t, z = cz + (p[1] - cz) * t;
        const h = 6 + rnd() * 10, w = 2.2 + rnd() * 2.5;
        const cone = new THREE.ConeGeometry(w, h, 7, 1).rotateX(Math.PI).translate(x, -14.5 - h / 2, z);
        solid.push(paint(strip(cone), r === "forge" ? "#6fb6e8" : L.rock2));
      }
    }
    // the roads' dashes down the middle (the roads themselves are one surface for the whole world: below)
    if (L.line)
      for (const d of dashes.filter((q) => segRegion[q.seg] === r)) {
        glow.push(strip(new THREE.PlaneGeometry(0.22, 1.8).rotateX(-Math.PI / 2).rotateY(d.a).translate(d.x, DASH_Y, d.z)));
        glowColors.push(L.line);
      }
    const solidGeo = mergeGeometries(solid.map((x) => (x.attributes.color ? x : paint(x, L.rock))), false);
    // no rim on the land: seen at grazing angles, a fresnel rim would wash the whole ground in its colour
    // where two regions' flats overlap (a district's runs `in` m past the line it shares with the next, so no water shows
    // between them: layout-spiral.js), the two tops lie at one height and flickered in a sawtooth along the line: each
    // region's ground is pushed back in the depth buffer by its own small step, so one of them always wins there
    // (pushed back, never forward: nothing standing on the ground is ever hidden by it)
    const lm = landMaterial(r);
    lm.polygonOffset = true;
    lm.polygonOffsetFactor = 0;
    lm.polygonOffsetUnits = 1 + layout.regionIds.indexOf(r);
    const land = new THREE.Mesh(solidGeo, lm);
    land.name = `land-${r}`;
    land.receiveShadow = true;
    grp.add(land);
    if (glow.length) {
      const gg = mergeGeometries(glow.map((x, i) => paint(strip(x), glowColors[i])), false);
      const trim = new THREE.Mesh(gg, neon("#ffffff", 2.6, { vertexColors: true, side: THREE.DoubleSide, name: "trim" }));
      trim.name = `Neon_trim-${r}`;
      grp.add(trim);
    }
    root.add(grp);
    regions[r] = grp;
    yield; // (a heavy part done: world.js gives a headset its picture here)
  }

  // --- the roads: one surface for the whole world (road-surface.js), never two faces at one height where roads cross,
  // join or run on into the next district (they flickered: the owner, 2026-12-08, "Fix the roads so none overlap and
  // glitch out"); a few cm proud of the ground (road-surface.js ROAD_Y: clear of it in the depth buffer as far off as
  // the city is seen, the Ascension Deck's 250 m) ---------------------------------------------------------------------
  const roadShapes = yield* roadSteps(segs, { w: ROAD_W });
  yield;
  let energy = null;
  if (roadShapes.length) {
    const geos = [];
    for (const { outer, holes } of roadShapes) {
      const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
      const g = new THREE.ExtrudeGeometry(shape, { depth: ROAD_Y - 0.01, bevelEnabled: false, steps: 1, curveSegments: 1 });
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.01, 0);
      geos.push(strip(g));
    }
    yield;
    const g = mergeGeometries(geos, false);
    // dark glass under the energy (in the Playground each island's roads keep their own colour)
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      if (!i || !layout.palace) c.set(layout.palace ? ETHER : look(layout.regionAt(pos.getX(i), pos.getZ(i)) ?? layout.regionIds[0]).road);
      c.toArray(col, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    // (no polygonOffset: it pulled the road over its own dashes too, and at night their glow is what lights a road)
    const roads = new THREE.Mesh(g, landMaterial(layout.palace ? "palace" : "roads"));
    roads.name = "roads";
    roads.receiveShadow = true;
    root.add(roads);
    yield;
    // and the energy over them (roadglow.js): a flowing lane of light down each, a glow in from every edge
    root.add((energy = roadGlow(segs, roadShapes, ROAD_W)));
  }

  // --- bridges -------------------------------------------------------------------------
  const bridgeGrp = new THREE.Group();
  bridgeGrp.name = "bridges";
  const deckParts = [], railParts = [], railColors = [];
  for (const b of layout.bridges) {
    const c = colliders.deck({ ax: b.ax, az: b.az, bx: b.bx, bz: b.bz, width: b.width, arch: 0.9, tag: `bridge:${b.from}-${b.to}` });
    const dx = b.bx - b.ax, dz = b.bz - b.az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, ang = Math.atan2(dx, dz);
    const N = Math.max(8, Math.round(len / 2));
    for (let i = 0; i < N; i++) {
      const t0 = (i / N) * len, t1 = ((i + 1) / N) * len, tm = (t0 + t1) / 2;
      const y = colliders.deckY(c, tm);
      const seg = new THREE.BoxGeometry(b.width, 0.5, t1 - t0 + 0.06).rotateY(ang).translate(b.ax + ux * tm, y - 0.25, b.az + uz * tm);
      deckParts.push(paint(strip(seg), i % 2 ? "#5b3f6e" : "#6a4a7e"));
    }
    // posts and the neon rail on both sides
    const colA = look(b.from).trim, colB = look(b.to).trim;
    for (const side of [-1, 1]) {
      const px = -uz * side * (b.width / 2 - 0.15), pz = ux * side * (b.width / 2 - 0.15);
      const posts = Math.max(4, Math.round(len / 3));
      let prev = null;
      for (let i = 0; i <= posts; i++) {
        const t = (i / posts) * len;
        const y = colliders.deckY(c, t);
        const x = b.ax + ux * t + px, z = b.az + uz * t + pz;
        deckParts.push(paint(strip(new THREE.CylinderGeometry(0.09, 0.11, 1.0, 6).translate(x, y + 0.5, z)), PAL.ink));
        const cur = new THREE.Vector3(x, y + 1.02, z);
        if (prev) {
          const mid = prev.clone().add(cur).multiplyScalar(0.5);
          const L = prev.distanceTo(cur);
          const tube = new THREE.CylinderGeometry(0.07, 0.07, L, 6, 1);
          tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, cur.clone().sub(prev).normalize()));
          tube.translate(mid.x, mid.y, mid.z);
          railParts.push(strip(tube));
          railColors.push(i < posts / 2 ? colA : colB);
        }
        prev = cur;
      }
    }
  }
  if (deckParts.length) {
    const deck = new THREE.Mesh(mergeGeometries(deckParts, false), toy(undefined, { vertexColors: true, rough: 0.7, rim: PAL.cyan, rimStrength: 0.25 }));
    deck.castShadow = deck.receiveShadow = true;
    deck.name = "bridge-decks";
    bridgeGrp.add(deck);
    const rails = new THREE.Mesh(mergeGeometries(railParts.map((x, i) => paint(x, railColors[i])), false), neon("#ffffff", 2.8, { vertexColors: true, name: "rail" }));
    rails.name = "Neon_rails";
    bridgeGrp.add(rails);
  }
  root.add(bridgeGrp);

  // --- the Launchpad (none in Sendy Universe: home is the palace's Ascension Deck, layout-spiral.js `pad: false`) -----
  const lp = layout.launchpad;
  const pad = new THREE.Group();
  pad.name = "launchpad";
  const PAD_Y = 0.42;
  if (lp.pad !== false) {
    colliders.disc({ x: lp.x, z: lp.z, r: lp.r, y: PAD_Y, tag: "launchpad" });
    const padParts = [
      paint(strip(new THREE.CylinderGeometry(lp.r, lp.r + 0.5, PAD_Y, 64).translate(0, PAD_Y / 2, 0)), "#161c15"), // (the Launchpad: green-black, the brand's)
      paint(strip(new THREE.CylinderGeometry(3.2, 3.4, 0.12, 48).translate(0, PAD_Y + 0.06, 0)), "#222b21"),
    ];
    const padMesh = new THREE.Mesh(mergeGeometries(padParts, false), toy(undefined, { vertexColors: true, rough: 0.6, rim: PAL.acid, rimStrength: 0.3 }));
    padMesh.receiveShadow = true;
    pad.add(padMesh);
    const padGlow = [];
    for (const [r0, r1, c] of [[lp.r - 0.35, lp.r - 0.12, PAL.acid], [lp.r - 1.6, lp.r - 1.5, PAL.white], [3.3, 3.5, PAL.acid], [5.6, 5.7, PAL.cyan]]) padGlow.push(paint(strip(new THREE.RingGeometry(r0, r1, 64).rotateX(-Math.PI / 2).translate(0, PAD_Y + 0.02, 0)), c));
    // spokes from the centre pad to each ring
    for (const ring of lp.rings) {
      const a = Math.atan2(ring.x - lp.x, ring.z - lp.z);
      for (let d = 4.2; d < lp.r - 3.4; d += 1.1) padGlow.push(paint(strip(new THREE.PlaneGeometry(0.5, 0.5).rotateX(-Math.PI / 2).rotateY(a + Math.PI / 4).translate(Math.sin(a) * d, PAD_Y + 0.025, Math.cos(a) * d)), glowColor(look(ring.region).trim)));
    }
    const pg = new THREE.Mesh(mergeGeometries(padGlow, false), neon("#ffffff", 1.7, { vertexColors: true, name: "pad" }));
    pg.name = "Neon_pad";
    pad.add(pg);
    pad.position.set(lp.x, 0, lp.z);
    root.add(pad);
    for (const ring of lp.rings) {
      const color = glowColor(look(ring.region).trim); // (the worlds' lights are white, not pink: mats.js)
      const m = warpRing(color);
      m.position.set(ring.x, PAD_Y, ring.z);
      m.rotation.y = ring.ry;
      root.add(m);
      rings.push({ x: ring.x, z: ring.z, y: PAD_Y, ry: ring.ry, to: ring.region, color, mesh: m, label: layout.regions[ring.region]?.name ?? ring.region });
    }
  }
  // the ring home on every other island, and the portals (the Ascension Deck's, out to a page of their own: the
  // Sendlands): in Sendy Universe every one a star gate (stargate.js), in the Playground a warp ring, a lilac one in a
  // pale stone arch
  const homes = layout.regionIds.filter((r) => layout.arrivals[r]?.ring).map((r) => {
    const a = layout.arrivals[r];
    return { x: a.ring.x, y: 0, z: a.ring.z, ry: Math.atan2(a.x - a.ring.x, a.z - a.ring.z), to: "launchpad", color: PAL.acid, label: lp.name ?? "Town Center" };
  });
  if (layout.kind === "spiral") rings.push(...starGates(root, [...homes, ...(layout.portals ?? []).map((p) => ({ ...p, to: p.id }))], { time: portalTime }));
  else {
    for (const h of homes) {
      const m = warpRing(h.color);
      m.position.set(h.x, 0, h.z);
      m.rotation.y = h.ry;
      root.add(m);
      rings.push({ ...h, mesh: m });
    }
    rings.push(...addPortals(root, layout.portals));
  }

  return {
    regions,
    rings,
    pad,
    energy, // (roadglow.js: world.js updates it with the charges)
    update(t) {
      portalTime.value = t;
    },
  };
}
/** All of it at once. */
export function buildIslands(...a) {
  const steps = islandsInSteps(...a);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Portals to a page of their own (the Sendlands, and back): a lilac ring in a pale stone arch each, or a portal's own
 *  `color` (the Ascension Deck's: its district's, layout-spiral.js). The rings, for the world's walk-through and
 *  labels. Land mode (land/) draws its own with no islands. */
export function addPortals(root, portals = []) {
  const out = [];
  for (const p of portals ?? []) {
    const color = glowColor(p.color ?? "#b45aff"); // (the worlds' lights are white, not pink: mats.js)
    const m = warpRing(color, { radius: 1.9 });
    const arch = new THREE.Mesh(paint(strip(new THREE.TorusGeometry(2.55, 0.42, 8, 28, Math.PI).translate(0, 2.25, 0)), "#d8c8f0"), toy(undefined, { vertexColors: true, rim: color }));
    arch.castShadow = true;
    m.add(arch);
    for (const sd of [-1, 1]) {
      const post = new THREE.Mesh(paint(strip(new THREE.BoxGeometry(0.8, 2.3, 0.8).translate(sd * 2.55, 1.15, 0)), "#b7a8d8"), toy(undefined, { vertexColors: true, rim: color }));
      post.castShadow = true;
      m.add(post);
    }
    m.position.set(p.x, p.y ?? 0, p.z);
    m.rotation.y = p.ry;
    root.add(m);
    out.push({ x: p.x, z: p.z, y: p.y ?? 0, ry: p.ry, to: p.id, href: p.href, color, mesh: m, label: p.label });
  }
  return out;
}
