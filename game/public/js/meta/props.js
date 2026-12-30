// Scenery, instanced: trees and bushes on the green islands (trees.js: nine
// species of bark and leaf cards that sway in the wind and shake when you brush
// them), crystal clusters on Forge Peak, neon palms on the Frontier (palm.js), rocks and
// cactuses as real as the trees (nature.js: boulders, slabs, outcrops and pebbles
// in each biome's stone; saguaros, prickly pears and barrels), neon lamps along
// Send Town's streets, and the data pillars that carry lime
// digital rain. Each prop type is one InstancedMesh per region (a region far
// away hides as a whole), placed deterministically so every player sees the
// same world. Trunks and posts get colliders. The grass and the flowers are
// flora.js's (it plants them as each region is scattered; their wind and push
// field are on the GPU, and the trees share them).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createFlora } from "./flora.js";
import { PLANT_GLSL } from "./grass.js";
import { createTrees } from "./trees.js";
import { hash01, rng } from "./layout.js";
import { biomeOf } from "./biomes.js";
import { plantNature } from "./nature.js";
import { PALM, palmGeos } from "./palm.js";
import { PAL, neon, paint, toy } from "./mats.js";
import { plainGeo as clean } from "../helpers.js";

const part = (g, color, [x, y, z] = [0, 0, 0], s = null) => {
  if (s) g.scale(...s);
  g.translate(x, y, z);
  return paint(clean(g), color);
};

// --- prop shapes (unit-sized, origin at the foot) ---------------------------------------------
// (trees, pines and bushes are trees.js's)
const TREES = new Set(["tree", "pine", "bush"]);
export const SHAPES = {
  crystal: () => ({
    solid: mergeGeometries([part(new THREE.OctahedronGeometry(0.8, 0), "#9fe0ff", [0, 1.4, 0], [0.7, 2.0, 0.7]), part(new THREE.OctahedronGeometry(0.5, 0), "#c9f0ff", [0.7, 0.8, 0.2], [0.6, 1.6, 0.6]), part(new THREE.OctahedronGeometry(0.45, 0), "#7cc8f0", [-0.6, 0.7, -0.3], [0.6, 1.5, 0.6])]),
    glow: true,
    r: 0.6,
    h: 3,
  }),
  rock: () => ({ nature: true }), // (nature.js)
  palm: () => ({ geos: palmGeos("full"), r: 0.3, h: PALM.height }), // (palm.js)
  cactus: () => ({ nature: true }),
  lamp: () => ({ solid: mergeGeometries([part(new THREE.CylinderGeometry(0.09, 0.14, 4.2, 8), PAL.ink, [0, 2.1, 0]), part(new THREE.CylinderGeometry(0.35, 0.45, 0.3, 10), "#3a3360", [0, 0.15, 0])]), lampTop: true, r: 0.2, h: 4.4 }),
};

/** The world's clock for anything that sways with it (the grass and flowers have their own wind: flora.js). */
export const swayTime = { value: 0 };

// --- the data pillars: lime digital rain in a glass column -------------------------------------
export const rainTime = { value: 0 };
let rainMat = null;
let atlas = null;
/** The glyph atlas the rain and the floating glyphs share: 16 cells of hex digits, $, S, ◆ and +. */
export function glyphAtlas() {
  if (atlas) return atlas;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const x = c.getContext("2d");
  x.fillStyle = "#000";
  x.fillRect(0, 0, 256, 256);
  x.fillStyle = "#fff";
  x.font = "bold 44px ui-monospace, Menlo, monospace";
  x.textAlign = "center";
  x.textBaseline = "middle";
  const glyphs = "0123456789ABCDEF$S◆+".split("");
  for (let i = 0; i < 16; i++) x.fillText(glyphs[i % glyphs.length], (i % 4) * 64 + 32, Math.floor(i / 4) * 64 + 34);
  atlas = new THREE.CanvasTexture(c);
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  return atlas;
}
function pillarMaterial() {
  if (rainMat) return rainMat;
  rainMat = new THREE.ShaderMaterial({
    uniforms: { uTime: rainTime, uAtlas: { value: glyphAtlas() } },
    vertexShader: `varying vec2 vUv; varying float vY; void main() { vUv = uv; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform sampler2D uAtlas; varying vec2 vUv; varying float vY;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      void main() {
        vec2 grid = vec2(18.0, 46.0);
        vec2 cell = floor(vUv * grid);
        vec2 f = fract(vUv * grid);
        float speed = 0.35 + h(vec2(cell.x, 3.0)) * 0.6;
        float head = fract(uTime * speed * 0.25 + h(vec2(cell.x, 9.0)));
        float y = 1.0 - (cell.y + 0.5) / grid.y;
        float d = fract(head - y);
        float trail = pow(1.0 - d, 6.0) * step(0.0, d);
        float g = floor(h(cell + floor(uTime * (2.0 + h(cell) * 4.0))) * 16.0);
        vec2 uv = (vec2(mod(g, 4.0), 3.0 - floor(g / 4.0)) + vec2(f.x, f.y)) / 4.0;
        float glyph = texture2D(uAtlas, uv).r;
        vec3 lime = vec3(0.62, 0.95, 0.12);
        vec3 col = lime * glyph * trail * 2.4 + vec3(0.9, 1.0, 0.75) * glyph * smoothstep(0.985, 1.0, 1.0 - d) * 2.0;
        col += lime * 0.05;
        float a = clamp(glyph * trail + 0.06, 0.0, 1.0);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  rainMat.name = "Neon_rain";
  return rainMat;
}
/** One data pillar (a group): a rain column, a base and a glowing cap. */
export function dataPillar(height = 30) {
  const g = new THREE.Group();
  g.name = "dataPillar";
  const col = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, height, 18, 1, true), pillarMaterial());
  col.position.y = height / 2 - 18;
  col.renderOrder = 2;
  g.add(col);
  const base = new THREE.Mesh(paint(clean(new THREE.CylinderGeometry(1.5, 1.8, 0.8, 18)), PAL.ink), toy(undefined, { vertexColors: true, rim: PAL.acid }));
  base.position.y = 0.4;
  g.add(base);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.09, 6, 30).rotateX(Math.PI / 2), neon(PAL.acid, 3));
  ring.position.y = 0.85;
  const cap = ring.clone();
  cap.position.y = height - 18;
  g.add(ring, cap);
  return g;
}

/**
 * Scatters the scenery over every island. Returns { byRegion: { r: Group }, update(t) }.
 * avoid(x, z, r): true where nothing may stand (places, roads, rings, the pad, bridge landings).
 */
export function* propsInSteps(root, layout, colliders, avoid, assets = {}, { pillars = true, placed = null, plots = null } = {}) {
  const byRegion = {};
  const chunks = [];
  const PLAN = {
    kingdom: [["tree", 70], ["pine", 26], ["bush", 50], ["rock", 10], ["flower", 160]],
    valley: [["tree", 62], ["bush", 60], ["rock", 8], ["flower", 200]],
    forge: [["crystal", 46], ["rock", 30]],
    frontier: [["lamp", 0], ["palm", 46], ["cactus", 34], ["rock", 26]],
    town: [["lamp", 0], ["bush", 14]],
    sendlings: [["lamp", 0], ["bush", 8]],
  };
  const GRASS = { kingdom: 1500, valley: 1700, forge: 0, frontier: 260, town: 0, sendlings: 0 };
  // the grass and the flowers (flora.js): the "flower" spots below become its drifts; the old tufts' draws are
  // still made (and dropped) so everything placed after them keeps its spot
  const flora = createFlora({ root, layout, avoid, colliders, placed, plots }); // (placed: a World Kit world's own patches)
  const trees = createTrees({ root, flora, colliders });
  const shore = Boolean(layout.beach); // (the islands' flat ground ends short of their edge: a beach slopes on from there)
  const yAt = (x, z) => (shore ? Math.min(0, layout.groundAt(x, z)) : 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  for (const r of layout.regionIds) {
    const grp = new THREE.Group();
    grp.name = `props-${r}`;
    let rnd = rng(Math.floor(hash01(r, 77) * 1e9));
    const g = layout.islands[r];
    const taken = [];
    const free = (x, z, rad) => {
      // (with a beach, layout.beach: up its top half-metre of sand too, clear of the water; stood at the ground's height)
      if (shore ? layout.groundAt(x, z) < -0.4 || layout.field(r, x, z) > -1.5 - rad : layout.field(r, x, z) > -2.5 - rad) return false;
      if (avoid(x, z, rad)) return false;
      for (const t of taken) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < (t[2] + rad) ** 2) return false;
      return true;
    };
    const spot = (rad) => {
      for (let k = 0; k < 60; k++) {
        const x = g.x0 + rnd() * g.w * g.res, z = g.z0 + rnd() * g.h * g.res;
        if (free(x, z, rad)) {
          taken.push([x, z, rad]);
          return [x, z];
        }
      }
      return null;
    };
    let flowerSpots = [];
    /** Scatters a plan ([kind, count]) over the island, its draws from `rnd` as it stands. */
    const scatter = (plan) => {
      for (const [kind, count] of plan) {
        const pts = [];
        for (let i = 0; i < count; i++) {
          const at = spot(kind === "flower" ? 0.3 : kind === "bush" ? 1.1 : 1.6);
          if (at) pts.push(at);
        }
        if (kind === "flower") {
          // flora.js grows its drifts round these spots (below); the old flowers' four draws each still happen
          for (let i = 0; i < pts.length * 4; i++) rnd();
          flowerSpots = pts;
          continue;
        }
        if (TREES.has(kind)) {
          // trees.js draws each one's scale and turn from the stream exactly as the old props did, and adds the trunks
          trees.plant(kind, r, shore ? pts.map(([x, z]) => [x, z, yAt(x, z)]) : pts, rnd);
          continue;
        }
        const shape = SHAPES[kind]();
        if (shape.nature) {
          // rocks and cactuses (nature.js): each one's draws are what the old prop's were (a rock's the factory model's,
          // its scale and turn; a cactus's its scale, turn and height), so every spot after them is where it was
          const list = pts.map(([x, z]) => {
            const sc = kind === "rock" ? 0.8 + rnd() * 0.45 : 0.8 + rnd() * 0.5, ry = rnd() * Math.PI * 2;
            return { x, z, y: yAt(x, z), s: sc, sy: kind === "cactus" ? sc * (0.9 + rnd() * 0.25) : sc, ry };
          });
          if (list.length) grp.add(plantNature(kind, r, list, { colliders, biome: biomeOf(r) }));
          continue;
        }
        if (kind === "lamp") {
          // lamps along the streets: every 9 m down each road, both sides
          for (const [ax, az, bx, bz] of layout.roads[r] ?? []) {
            const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
            for (let d = 6; d < len - 6; d += 9) {
              for (const side of [-1, 1]) {
                const x = ax + ux * d - uz * side * 3.1, z = az + uz * d + ux * side * 3.1;
                if (!avoid(x, z, 0.8) && layout.field(r, x, z) < -1 && !taken.some((t) => (t[0] - x) ** 2 + (t[1] - z) ** 2 < 9)) {
                  pts.push([x, z]);
                  taken.push([x, z, 0.5]);
                }
              }
            }
          }
        }
        if (!pts.length) continue;
        // the asset factory's model of this prop, when there is one: one instanced mesh per surface kind
        const asset = assets[kind] ?? (shape.geos ? { geos: shape.geos, height: shape.h } : null);
        if (asset) {
          const meshes = [];
          for (const [k, geo] of Object.entries(asset.geos)) {
            // (a palm's own materials: they sway in the wind, crown and trunk together)
            const own = kind === "palm" ? { name: "palm" } : {};
            let mt = k === "neon" ? neon("#ffffff", 1, { vertexColors: true, name: kind === "palm" ? "palm" : "prop" }) : toy(undefined, { vertexColors: true, rough: k === "gloss" ? 0.16 : 0.55, rim: kind === "crystal" ? PAL.diamond : PAL.white, rimStrength: k === "gloss" ? 0.6 : 0.25, transparent: k === "glass", opacity: k === "glass" ? 0.55 : 1, ...own });
            if (kind === "palm") mt = swaying(mt, flora.shared, asset.height ?? 5);
            const im = new THREE.InstancedMesh(geo, mt, pts.length);
            im.name = `${kind}-${r}-${k}`;
            // (what a palm wears sways with it: xmasdeco.js's lights up its trunk)
            if (kind === "palm") Object.assign(im.userData, { sway: asset.height ?? 5, swaying: (m) => swaying(m, flora.shared, asset.height ?? 5) });
            im.castShadow = k !== "neon" && k !== "glass";
            meshes.push(im);
          }
          pts.forEach(([x, z], i) => {
            const sc = 0.8 + rnd() * 0.45;
            e.set(0, rnd() * Math.PI * 2, 0);
            q.setFromEuler(e);
            s.set(sc, sc, sc);
            p.set(x, yAt(x, z), z);
            m4.compose(p, q, s);
            for (const im of meshes) im.setMatrixAt(i, m4);
            if (shape.r) colliders.circle({ x, z, r: shape.r * sc, y0: 0, y1: (asset.height ?? shape.h) * sc, wall: true, walk: kind === "rock", tag: kind });
          });
          for (const im of meshes) {
            im.instanceMatrix.needsUpdate = true;
            im.computeBoundingSphere();
            grp.add(im);
          }
          continue;
        }
        const mat = shape.glow ? toy(undefined, { vertexColors: true, rough: 0.15, rim: PAL.diamond, rimStrength: 0.8, emissive: "#1a4a6a", emissiveIntensity: 1 }) : toy(undefined, { vertexColors: true, rough: 0.55, rim: kind === "lamp" ? PAL.acid : PAL.white, rimStrength: 0.22 });
        const inst = new THREE.InstancedMesh(shape.solid, mat, pts.length);
        inst.name = `${kind}-${r}`;
        inst.castShadow = true;
        inst.receiveShadow = false;
        const tops = [];
        pts.forEach(([x, z], i) => {
          const sc = 0.8 + rnd() * 0.5;
          e.set(0, rnd() * Math.PI * 2, 0);
          q.setFromEuler(e);
          s.set(sc, sc * (0.9 + rnd() * 0.25), sc);
          p.set(x, yAt(x, z), z);
          m4.compose(p, q, s);
          inst.setMatrixAt(i, m4);
          if (shape.r) colliders.circle({ x, z, r: shape.r * sc, y0: 0, y1: shape.h * sc, wall: true, walk: kind === "rock", tag: kind });
          if (shape.lampTop) tops.push([x, 4.35 * s.y, z]);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        grp.add(inst);
        if (tops.length) {
          // lamp bulbs glow
          const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 10, 8), neon(r === "town" || r === "sendlings" ? PAL.acid : PAL.pink, 3), tops.length);
          bulb.name = `Neon_bulb-${r}`;
          tops.forEach(([x, y, z], i) => bulb.setMatrixAt(i, m4.makeTranslation(x, y, z)));
          bulb.instanceMatrix.needsUpdate = true;
          bulb.computeBoundingSphere();
          grp.add(bulb);
        }
      }
    };
    scatter(PLAN[r] ?? []);
    // grass
    const nGrass = GRASS[r] ?? 0;
    if (nGrass) {
      const pts = [];
      for (let i = 0; i < nGrass * 2 && pts.length < nGrass; i++) {
        const x = g.x0 + rnd() * g.w * g.res, z = g.z0 + rnd() * g.h * g.res;
        if (layout.field(r, x, z) < -1.2 && !avoid(x, z, 0.4)) pts.push([x, z]);
      }
      // (flora.js plants the grass now: the old tufts' turns and sizes are drawn and dropped, so the pillars keep their spots)
      for (let i = 0; i < pts.length * 2; i++) rnd();
    }
    // data pillars on the island's rim
    const nP = !pillars ? 0 : r === "town" ? 4 : 3; // (a kit world has none: js/kit/)
    for (let k = 0, made = 0; k < 400 && made < nP; k++) {
      const x = g.x0 + rnd() * g.w * g.res, z = g.z0 + rnd() * g.h * g.res;
      const f = layout.field(r, x, z);
      if (f > -2.2 || f < -5 || avoid(x, z, 3)) continue;
      if (taken.some((t) => (t[0] - x) ** 2 + (t[1] - z) ** 2 < 120)) continue;
      const ph = 26 + rnd() * 10;
      const pil = dataPillar(ph);
      pil.position.set(x, yAt(x, z), z);
      grp.add(pil);
      chunks.push({ mesh: pil, x, z, r: 2, grass: false });
      colliders.circle({ x, z, r: 1.5, y0: 0, y1: ph - 18, tag: "pillar" }); // up to its glowing cap (a rocket can perch there)
      taken.push([x, z, 3]);
      made++;
    }
    // a Crystal Palace district's biome (biomes.js): after its pillars (they keep their spots), from a stream of its own
    const biome = biomeOf(r);
    if (biome) {
      rnd = rng(Math.floor(hash01(`biome:${r}`, 79) * 1e9));
      scatter(biome.plan);
    }
    root.add(grp);
    byRegion[r] = grp;
    chunkInstances(grp, chunks);
    yield; // (a heavy part done: world.js gives a headset its picture here)
    flora.region(r, { taken, spots: flowerSpots });
    yield;
  }
  flora.finish();
  yield;
  yield* trees.growing();
  // four pillars round the Launchpad (where there is one: not at the Crystal Palace's foot, layout-spiral.js)
  const lp = layout.launchpad;
  for (let k = 0; k < (pillars && lp.pad !== false ? 4 : 0); k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const x = lp.x + Math.sin(a) * (lp.r + 3.5), z = lp.z + Math.cos(a) * (lp.r + 3.5);
    const pil = dataPillar(34);
    pil.position.set(x, 0, z);
    byRegion[lp.region]?.add(pil);
    chunks.push({ mesh: pil, x, z, r: 2, grass: false });
    colliders.circle({ x, z, r: 1.5, y0: 0, y1: 34 - 18, tag: "pillar" });
  }
  return {
    byRegion,
    chunks,
    flora,
    trees,
    update(t) {
      swayTime.value = t;
      rainTime.value = t;
      flora.update(t);
      trees.update(t);
    },
    /**
     * Shows the chunks within reach of the camera: grass to `near`, everything else to `far` (metres); a rock's or
     * cactus's cell (nature.js) in full to 40% of `far` (64 m at high, about 32 on a phone's low tier: world.js scales
     * `far` by the tier), its far stand-in past that: one of the two drawn, never both.
     */
    cull(cam, far = 150, near = 70) {
      for (const c of chunks) {
        const d = Math.hypot(c.x - cam.x, c.z - cam.z) - c.r;
        if (c.far) {
          c.mesh.visible = d < far * 0.4;
          c.far.visible = !c.mesh.visible && d < far;
        } else c.mesh.visible = d < (c.grass ? near : far);
      }
      flora.cull(cam, far, near);
      trees.cull(cam, far);
    },
  };
}
/** All of it at once. */
export function buildProps(...a) {
  const steps = propsInSteps(...a);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * A factory prop's material that sways in the wind (the grass's and the flowers' breeze and gusts: flora.shared): its top
 * bends over by the wind at its foot, the crown rocking at its own pace, everything under `h` metres bending less. Made
 * once per material (cached).
 */
function swaying(mat, shared, h) {
  if (mat.userData.sways) return mat;
  mat.userData.sways = true;
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    base?.call(mat, shader, r);
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${PLANT_GLSL}`).replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
      {
        vec3 sRoot = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        vec2 sw = windAt(sRoot.xz) * 0.3;
        float sph = sRoot.x * 0.29 + sRoot.z * 0.17;
        sw *= 0.75 + 0.35 * sin(uWT * 1.25 + sph);
        sw += vec2(-uBreeze.y, uBreeze.x) * 0.04 * sin(uWT * 1.9 + sph * 1.3);
        float sb = pow(clamp(position.y / ${h.toFixed(2)}, 0.0, 1.4), 2.0);
        mat3 sm = mat3(instanceMatrix);
        float ss = dot(sm[0], sm[0]);
        transformed += (transpose(sm) * vec3(sw.x, -dot(sw, sw) * 0.3, sw.y)) * sb * ${h.toFixed(2)} * 0.35 / max(sqrt(ss), 1e-4);
      }
      #endif`,
    );
  };
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${key ? key() : ""}|sway`;
  return mat;
}

const CHUNK = 40;
/**
 * Splits every instanced mesh in grp into 40 m cells, so the cells out of view (frustum) or out of reach
 * (distance) cost nothing. Adds { mesh, x, z, r, grass } to `out`.
 */
function chunkInstances(grp, out) {
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), col = new THREE.Color();
  for (const im of [...grp.children]) {
    if (!im.isInstancedMesh) continue;
    const cells = new Map();
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, m);
      v.setFromMatrixPosition(m);
      const k = `${Math.floor(v.x / CHUNK)},${Math.floor(v.z / CHUNK)}`;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(i);
    }
    const far0 = im.userData.far ?? null; // (a rock's or cactus's far stand-in, nature.js: it shares the cell's instances)
    if (cells.size <= 1) {
      im.computeBoundingSphere();
      if (far0) grp.add(far0);
      out.push({ mesh: im, far: far0, x: im.boundingSphere.center.x, z: im.boundingSphere.center.z, r: im.boundingSphere.radius, grass: /^grass/.test(im.name) });
      continue;
    }
    for (const idx of cells.values()) {
      const c = new THREE.InstancedMesh(im.geometry, im.material, idx.length);
      c.name = im.name;
      if (im.userData.sway != null) Object.assign(c.userData, { sway: im.userData.sway, swaying: im.userData.swaying }); // (a palm's: what it wears sways with it)
      c.customDepthMaterial = im.customDepthMaterial;
      c.castShadow = im.castShadow;
      c.receiveShadow = im.receiveShadow;
      idx.forEach((i, j) => {
        im.getMatrixAt(i, m);
        c.setMatrixAt(j, m);
        if (im.instanceColor) {
          im.getColorAt(i, col);
          c.setColorAt(j, col);
        }
      });
      c.instanceMatrix.needsUpdate = true;
      if (c.instanceColor) c.instanceColor.needsUpdate = true;
      c.computeBoundingSphere();
      grp.add(c);
      let far = null;
      if (far0) {
        far = new THREE.InstancedMesh(far0.geometry, far0.material, idx.length);
        far.instanceMatrix = c.instanceMatrix;
        far.instanceColor = c.instanceColor;
        far.name = far0.name;
        far.customDepthMaterial = far0.customDepthMaterial;
        far.castShadow = far0.castShadow;
        far.receiveShadow = far0.receiveShadow;
        far.visible = false;
        far.computeBoundingSphere();
        grp.add(far);
      }
      out.push({ mesh: c, far, x: c.boundingSphere.center.x, z: c.boundingSphere.center.z, r: c.boundingSphere.radius, grass: /^grass/.test(im.name) });
    }
    grp.remove(im);
    im.dispose();
    far0?.dispose();
  }
}
