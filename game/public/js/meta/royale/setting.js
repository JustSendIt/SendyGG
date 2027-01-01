// Send Royale's island in the shared look (UNIVERSE.md §4 "One look for every core game"): its light and its ground.
//   light    each match has its own hour, picked from its seed, so everyone in it sees the same light: day, golden or
//            sunset, never a dark one (engine/cinema.js; ?mood= picks one). From the rocket the air thins and the haze
//            stands further off, so the whole island shows, and space opens round it (orbit.js).
//   ground   engine/land.js's open country over the streamed island (stream-land.js T.material), and on it what people
//            laid: asphalt roads with worn edge lines, a city's streets with curbs and slab sidewalks round every block,
//            a town's setts, gravel yards. Where each lies is one picture of distances (streets.js planOf), sharp at your feet.
import * as THREE from "three";
import { createCinema } from "../../engine/cinema.js";
import { fairDice, landMaterial, scan } from "../../engine/land.js";
import { seedOf, smooth } from "../../helpers.js";
import { PLAZA, STREET } from "./map.js";
import { createOrbit } from "./orbit.js";
import { GREENS } from "./wild.js";
import { PITCH, planSteps, REACH, RING } from "./streets.js";
import { LAID_SHORT } from "./laid-short.js";

const HOURS = ["day", "golden", "day", "golden", "sunset"];
/** The match's hour. */
export const hourOf = (seed) => {
  const want = new URLSearchParams(location.search).get("mood");
  return ["day", "golden", "sunset", "night"].includes(want) ? want : HOURS[seedOf(`hour ${seed}`) % HOURS.length];
};

// What the ground throws back up: paving, earth and dry grass mixed, not a lawn (nobody wants a green ceiling).
const BOUNCE = { day: { ground: "#5d6350", hemi: ["#cfe6ff", "#77765c", 0.62] }, golden: { ground: "#6b6750", hemi: ["#dbe9ff", "#7d7256", 0.62] }, sunset: { ground: "#6b5f4a", hemi: ["#cfd4f2", "#7a6450", 0.56] }, night: { ground: "#3b4a48", hemi: ["#bcd0ea", "#4c5a52", 0.95] } };
/** The island's light. → { light, update(dt, focus), dispose() }; meta.landSky tells the water (land-water.js). */
export function createRoyaleLight({ meta, lights, sky, seed, map, low = false }) {
  for (const l of Object.values(lights ?? {})) (l.visible = false), (l.castShadow = false);
  for (const o of Object.values(sky ?? {})) if (o?.isObject3D) o.visible = false;
  meta.lamplit = true; // (its own light, whatever the hour: no aura)
  const cam = meta.engine.camera;
  if (cam.far < 4e4) (cam.far = 4e4), cam.updateProjectionMatrix(); // (the whole island and the sea to its horizon, from the rocket)
  const E = meta.engine, light = createCinema(E, { mood: hourOf(seed), patch: { ...BOUNCE[hourOf(seed)], fall: [-0.32, -0.05] }, at: [meta.player.pos.x, meta.player.pos.z], reach: 78 }), M = light.mood, haze = new THREE.Color(M.horizon).lerp(new THREE.Color(M.fog), 0.5);
  meta.landSky = { sunDir: light.dir, horizon: new THREE.Color(M.horizon), zenith: new THREE.Color(M.zenith), day: M.stars ? 0.25 : 1, twilight: 0 };
  const orbit = createOrbit({ meta, scene: E.scene, map, light, haze, low }), edge = orbit.air.clone().multiplyScalar(0.9);
  return {
    light,
    /** What dust and smoke are lit by. */
    lit: (c) => c.set(M.sun[2]).lerp(new THREE.Color("#ffffff"), 0.6).multiplyScalar(M.stars ? 0.42 : Math.max(0.6, Math.min(1.05, 0.5 + M.sun[3] * 0.14))),
    update(dt, focus, ground = 0, aboard = false) {
      const up = Math.max(0, E.camera.position.y - ground), k = smooth(150, 1500, up), f = E.scene.fog;
      orbit.update(E.camera, up, dt);
      if (f) (f.near = 260 + up * (1.6 + 0.9 * orbit.k)), (f.far = 2300 + up * (5 + 6 * k)), f.color.copy(haze).multiplyScalar(1 - 0.55 * k).lerp(edge, orbit.k); // (the haze is the sky's own edge, so the sea ends in it; from space the air's blue line)
      if (f) f.far += (11000 - f.far) * orbit.k;
      E.scene.backgroundIntensity = 1 - 0.55 * k;
      const near = aboard ? 0.3 : up > 90 ? 1 : meta.inside ? 0.1 : 0.25; // (sat in a car, its pillar's a hand from your eyes: leanout.js; high up nothing is that close, and the far sea and its bed need telling apart; but the ship's own walls are close)
      if (cam.near !== near) (cam.near = near), cam.updateProjectionMatrix();
      light.update(dt, focus);
    },
    orbit,
    dispose: () => (orbit.dispose(), light.dispose()),
  };
}

const LAID = /* glsl */ `
      {
        vec4 K = texture2D(uPlan, vG.xz / uPlanM); float rd = (K.r - 0.5) * ${REACH.ROAD}.0, pl = (K.g - 0.5) * ${REACH.YARD}.0, bd = K.b * 16.0, kind = floor(K.a * 3.1875 + 0.5);
        float aa = max(px, 0.02), ragged = kind < 1.5 ? 0.0 : kind < 2.5 ? 0.9 : 3.0, e0 = pl + (gFine - 0.5) * ragged + (mid - 0.5) * ragged, inn = kind < 1.5 ? smoothstep(-aa, aa, pl) : smoothstep(-0.18 * ragged - aa, 0.18 * ragged + aa, e0), n3 = smoothstep(0.05, 0.012, px);
        vec3 cl = vec3(1e4, 0.0, 0.0); float street = 0.0; // (in a city: how far from its middle, along its streets, across them)
        for (int i = 0; i < 2; i++) { vec2 dc = q - uCity[i].xy; float l = length(dc), c0 = cos(uCity[i].z), s0 = sin(uCity[i].z); if (l < uCity[i].w + ${RING}.0) { cl = vec3(l, dc.x * c0 + dc.y * s0, dc.y * c0 - dc.x * s0); street = mod(cl.z + uCity[i].w + ${PITCH / 2 - STREET / 2}.0, ${PITCH}.0) - ${PITCH / 2}.0; } }
        vec3 tar = vec3(0.105, 0.108, 0.115) * mix(vec3(1.0), grain(uT, q * 0.31, gFine), mix(0.5, 1.0, gNear)) * (0.82 + 0.4 * n21(q * 0.23 + 3.0));
        tar = mix(tar, tar * 0.55, smoothstep(0.62, 0.8, n21(q * 0.13 + 31.0)) * 0.6); // (mended here and there)
        #ifndef LOWFI
        if (px < 0.06) tar *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.012 + px, crackAt(q * 0.34 + 0.12 * gFine))) * smoothstep(0.5, 0.62, n21(q * 0.17 + 9.0));
        #endif
        vec3 slab = vec3(0.5, 0.49, 0.465) * mix(vec3(1.0), grain(uC, q * 0.4, gFine), mix(0.4, 0.9, gNear)); float joint = 0.0;
        if (inn > 0.001) {
          vec3 y; float yh = 0.0, yr = 0.85;
          if (kind < 1.5) { // a city: slabs 1.5 m square round every block, a curb along its streets, the plaza's rings of stone
            vec2 s = q / 1.5, id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x, f.y) * 1.5, tone = h21(mod(id, 97.0) + 5.0);
            if (cl.x < ${PLAZA}.0) { float ring = floor(cl.x / 1.6), n = max(floor(ring * 6.2832), 1.0), w = fract(atan(cl.z, cl.y) / 6.2831853 + 0.5 + 0.37 * ring) * n; f = vec2(0.5 - abs(fract(w) - 0.5), 0.5 - abs(fract(cl.x / 1.6) - 0.5)); d = min(f.x, f.y) * 1.6; tone = h21(vec2(floor(w), ring)) * 0.7 + 0.3; slab *= mod(ring, 5.0) < 0.5 ? 0.42 : mod(ring, 5.0) < 1.5 ? 1.0 : 1.22; }
            joint = (1.0 - smoothstep(0.008, 0.012 + aa, d)) * smoothstep(0.35, 0.05, px);
            y = slab * (0.86 + 0.24 * tone) * (1.0 - 0.5 * joint) * (0.86 + 0.28 * n21(q * 0.17 + 3.0)); yh = 0.13 - 0.012 * joint; yr = 0.74;
            float curb = 1.0 - smoothstep(0.3 - aa, 0.3 + aa, rd); y = mix(y, vec3(0.6, 0.59, 0.56) * (0.9 + 0.2 * gFine) * (1.0 - 0.4 * (1.0 - smoothstep(0.01, 0.02 + aa, abs(fract((cl.y + cl.z) / 2.4) - 0.5) * 2.4)) * k2), curb);
          } else if (kind < 2.5) { // a town: setts laid in courses, flagstones before the doors
            vec2 s = (TURN * q) / vec2(0.34, 0.21); s.x += 0.5 * mod(floor(s.y), 2.0); vec2 id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x * 0.34, f.y * 0.21), show = smoothstep(0.075, 0.02, px); joint = (1.0 - smoothstep(0.012, 0.03 + px, d)) * show;
            y = mix(vec3(0.33, 0.29, 0.25), vec3(0.47, 0.41, 0.34), mix(0.5, h21(mod(id, 211.0) + 3.0), show)) * mix(vec3(1.0), grain(uC, q * 0.7, gFine), 0.6 * gNear) * (0.8 + 0.4 * n21(q * 0.3)); y *= 1.0 - mix(0.2, 0.62 * joint, show); y *= 0.93 + 0.14 * n21(vec2(s.x * 0.05, s.y * 0.5) + 7.0); yh = 0.02 * smoothstep(0.0, 0.05, d) * show;
            vec2 g = q / vec2(1.1, 0.75); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 gi = floor(g), gf = 0.5 - abs(fract(g) - 0.5); float gd = min(gf.x * 1.1, gf.y * 0.75), j2 = (1.0 - smoothstep(0.01, 0.014 + aa, gd)) * smoothstep(0.3, 0.05, px), walk = 1.0 - smoothstep(2.3 - aa, 2.3 + aa, bd);
            y = mix(y, slab * vec3(1.02, 0.95, 0.84) * (0.84 + 0.28 * h21(mod(gi, 89.0) + 2.0)) * (1.0 - 0.5 * j2), walk); yh = mix(yh, 0.05 - 0.012 * j2, walk); yr = 0.8;
          } else { // a yard: rolled gravel, worn earth, weeds coming through
            y = vec3(0.4, 0.37, 0.32) * mix(vec3(1.0), grain(uG, q * 0.55, gFine), mix(0.5, 1.0, gNear)) * (0.74 + 0.5 * n21(q * 0.21 + 5.0)); y = mix(y, cB * (0.8 + 0.4 * gFine), smoothstep(0.52, 0.7, n21(q * 0.07 + 13.0)) * 0.7);
            y = mix(y, c, smoothstep(0.66, 0.8, n21(q * 0.11 + 47.0) * 0.75 + gFine * 0.25) * 0.85); yh = 0.02 * gFine * n3; yr = 0.95;
          }
          c = mix(c, y, inn); gBare *= 1.0 - inn; gRock *= 1.0 - inn; gH = mix(gH, yh, inn * smoothstep(0.3, 0.05, px)); gTuss = mix(gTuss, 0.5, inn); gLaid = max(gLaid, inn); gLaidR = yr;
        }
        // the road through it all: asphalt, a line down each edge, gravel thrown to its sides
        float e = rd + (gFine - 0.5) * (cl.x < 9e3 ? 0.03 : 0.35), on = 1.0 - smoothstep(-aa, aa, e), side = (1.0 - smoothstep(0.0, 1.5, e + (n21(q * 1.7) - 0.5) * 1.3)) * (1.0 - inn);
        c = mix(c, vec3(0.43, 0.4, 0.34) * mix(vec3(1.0), grain(uG, q * 0.55, gFine), gNear), side * 0.85);
        vec3 way = tar * (1.0 + 0.16 * smoothstep(0.9, 0.2, abs(rd + 2.3))); float worn = smoothstep(0.3, 0.55, gFine + 0.3), thin = min(1.0, 0.15 / aa), paint = 0.0;
        if (cl.x > 9e3) paint = smoothstep(0.075 + aa, 0.075, abs(rd + 0.42)); // (a country road: a line down each edge)
        else if (rd < -0.2 && abs(street) < 4.4 && cl.x > ${PLAZA + 1}.0) { // a city's street: its middle dashed, crossings striped, a manhole here and there
          float zeb = abs(mod(cl.y + 24.0, 96.0) - 48.0), zb = smoothstep(1.5 + aa, 1.5, zeb), man = floor(cl.y / 37.0), mh = length(vec2(cl.y - (man + 0.3 + 0.4 * h21(vec2(man, 7.0))) * 37.0, street - 1.9));
          paint = max(smoothstep(0.07 + aa, 0.07, abs(street)) * smoothstep(0.0, 0.05, 1.5 - abs(fract(cl.y / 6.0) * 6.0 - 3.0)) * (1.0 - smoothstep(3.4, 3.6, 5.6 - zeb)), zb * smoothstep(0.27 + aa, 0.27, abs(fract(street / 1.1) - 0.5) * 1.1) * step(abs(street), 3.9)); thin = mix(thin, 1.0, zb);
          way = mix(way, vec3(0.055, 0.052, 0.05) * (1.0 + 0.9 * smoothstep(0.35, 0.65, abs(fract(mh * 11.0) - 0.5) * 2.0) * n3), smoothstep(0.36 + aa, 0.36, mh)); way *= 1.0 - 0.35 * smoothstep(0.06, 0.02, abs(mh - 0.4)) * n3;
        }
        if (cl.x < 9e3) way *= 1.0 - 0.38 * smoothstep(-0.7, 0.0, rd); // (its gutter)
        way = mix(way, vec3(0.75, 0.74, 0.68), paint * 0.82 * worn * thin);
        c = mix(c, way, on); gLaidR = mix(gLaidR, 0.84, on); gLaid = max(gLaid, on); gBare *= 1.0 - on; gRock *= 1.0 - on; gTuss = mix(gTuss, 0.5, on); gH = mix(gH, 0.0, on); gTop *= 1.0 - gLaid; gWet *= 1.0 - gLaid;
      }
      diffuseColor.rgb = c;`;

/** The island's ground for a level of the streamed land. (lite: for a headset's own chip, engine/land.js) */
export function* groundSteps(map, { low = false, lite = false } = {}) {
  const P = yield* planSteps(map, low ? 1024 : 2048), plan = new THREE.DataTexture(P.data, P.n, P.n, THREE.RGBAFormat, THREE.UnsignedByteType);
  (plan.minFilter = plan.magFilter = THREE.LinearFilter), (plan.generateMipmaps = false), (plan.needsUpdate = true);
  const R = { a: ["Grass004", 0.4, GREENS.a, GREENS.b], b: ["Ground054", 0.36, "#8b7756"], rock: ["#a39c90", "#585349"], beds: 0.35, bedsM: 6, steep: [0.2, 0.36], bare: 0.34, sheen: 0.3, snow: 112, shore: map.SEA_Y, beach: "#e2cf9f" };
  const towns = map.places.filter((p) => p.kind === "city"), city = [0, 1].map((i) => { const p = towns[i]; return new THREE.Vector4(p?.x ?? -9e3, p?.z ?? -9e3, p?.ang ?? 0, p?.r ?? 0); });
  const uniforms = { uCity: { value: city }, ...(lite ? { uCityT: { value: city.map((c) => new THREE.Vector2(Math.cos(c.z), Math.sin(c.z))) } } : {}), uPlan: { value: plan }, uPlanM: { value: map.size[0] }, uT: { value: scan("Asphalt031") }, uC: { value: scan("Concrete034") }, uG: { value: scan("Gravel043") } };
  const made = [];
  const material = (level, mask) => {
    const m = landMaterial(R, { low, lite }), base = m.onBeforeCompile;
    m.name = `RoyaleGround${level}`;
    m.onBeforeCompile = (sh) => {
      base(sh);
      Object.assign(sh.uniforms, uniforms, { uMask: mask.uMask });
      sh.vertexShader = sh.vertexShader.replace("attribute float aRd;", "").replace("vRd = aRd;", "vRd = 400.0;");
      sh.fragmentShader = fairDice(sh.fragmentShader)
        .replace("#include <common>", `#include <common>\nuniform sampler2D uPlan, uT, uC, uG, uMask; uniform float uPlanM; uniform vec4 uCity[2]; ${lite ? "uniform vec2 uCityT[2]; " : ""}float gLaid = 0.0, gLaidR = 0.85;`)
        .replace("void main() {", `void main() {\n${mask.cut("vG", "clamp((cameraPosition.y - 60.0) * 0.02, 0.0, 8.0)")}\nif (vG.y < ${(map.SEA_Y - 5).toFixed(1)} && cameraPosition.y > 90.0) discard; // (from up there the sea hides its bed)\n`)
        .replace("diffuseColor.rgb = c;", lite ? LAID_SHORT : LAID)
        .replace("gWet * (1.0 - gRock * 0.5));", "gWet * (1.0 - gRock * 0.5)); roughnessFactor = mix(roughnessFactor, gLaidR, gLaid);")
        .replace("* (1.0 - 0.75 * gWet);\n", "* (1.0 - 0.75 * gWet) * (1.0 - gLaid);\n");
    };
    m.customProgramCacheKey = () => `royaleGround4:${level}:${low}:${lite}`;
    made.push(m);
    return m;
  };
  return { material, plan: P, dispose: () => { plan.dispose(); for (const m of made) m.dispose(); } };
}
