// The Sendlands' ground, up close and far off (UNIVERSE.md §4 "The look"): each region's own colors (realm/citadel/
// ground.js paints them on the land's points) given real surfaces by engine/land.js's photo grain and rock. What a spot
// is made of comes from its color and its slope: grass where it's green, wind-rippled sand where it's pale and warm,
// gravel and earth between, ledges of rock where it's steep, snow that sparkles where it's white, and the Citadel's
// flagstones inside the walls. Every size of detail fades out before it could shimmer.
//
//   const look = sendlandsGround({ low, town: { center, r, plaza, avenue, ring }, paving });    (paving: citadel-paving.js)
//   createStreamLand({ …, terrain: { ...SENDLANDS_TERRAIN, material: look.material } });
import * as THREE from "three";
import { NOISE, ROCK, fairDice, scan } from "../../engine/land.js";

const HEAD = (low) => `
#define OCT ${low ? 3 : 5}
varying vec3 vTW; varying vec3 vNW;
uniform sampler2D uMask, uGrass, uEarth, uGravel, uStone; uniform vec4 uS; uniform sampler2D uPave; uniform vec3 uPaveBox, uLawn;
float gH = 0.0, gRough = 0.92, gSpark = 0.0;
${fairDice(NOISE)}
${ROCK}`;

const body = (town, low) => `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb; vec2 q = vTW.xz; vec3 N = normalize(vNW + vec3(0.0, 1e-4, 0.0));
  float px = max(max(length(dFdx(vTW)), length(dFdy(vTW))), 1e-4), k1 = smoothstep(1.6, 0.25, px), k2 = smoothstep(0.28, 0.05, px), k3 = smoothstep(0.07, 0.012, px);
  float high = smoothstep(150.0, 175.0, vTW.y) * clamp((min(c.r, min(c.g, c.b)) - 0.12) / 0.6, 0.0, 1.0); // (how much snow the heights hold; where it lies is worked out below)
  if (high > 0.0) c = mix(c, vec3(0.2, 0.185, 0.18), min(1.0, high * 3.0));
  float lum = max(dot(c, vec3(0.3, 0.6, 0.1)), 0.004), steep = 1.0 - clamp(N.y, 0.0, 1.0);
  float big = n21(q * 0.013 + 3.0), mid = n21(q * 0.071 + 11.0), fine = mix(0.5, n21(q * 0.9 + 7.0), k1);
  float green = smoothstep(0.02, 0.22, (c.g - max(c.r, c.b)) / lum), warm = (1.0 - green) * smoothstep(0.55, 0.85, (c.r - c.b) / lum) * smoothstep(0.16, 0.42, lum);
  float white = smoothstep(0.62, 0.8, min(c.r, min(c.g, c.b))), rest = clamp(1.0 - green - warm - white, 0.0, 1.0);
  vec2 T = abs(q - vec2(${town.center[0].toFixed(1)}, ${town.center[1].toFixed(1)})); float inside = ${town.r.toFixed(1)} - max(max(T.x, T.y), (T.x + T.y) * 0.70710678);
  float pave = inside > 0.0 ? (texture2D(uPave, (q - uPaveBox.xy) * uPaveBox.z).r - 0.5) * 16.0 + 0.1 * (n21(q * 1.7) - 0.5) : -9.0;
  if (inside > 0.0 && pave < 0.0) { green = 1.0; warm = white = rest = 0.0; c = mix(uLawn, uLawn * vec3(1.18, 1.1, 0.8), mid); lum = dot(c, vec3(0.3, 0.6, 0.1)); c *= 0.75 + 0.25 * smoothstep(0.0, -0.9, pave); }
  if (inside > 0.0 && pave < 0.34 && pave > 0.0) { // a curb of dressed stone where the paving ends
    float run = q.x + q.y * 0.73, cut = 1.0 - smoothstep(0.012, 0.03 + px, abs(fract(run / 1.4) - 0.5) * 1.4 - 0.68 + 0.02);
    c = vec3(0.72, 0.66, 0.54) * mix(vec3(1.0), grain(uStone, q * 0.5, fine), 0.6 * k1) * (0.9 + 0.2 * h21(vec2(floor(run / 1.4), 7.0))); gH = 0.05 * smoothstep(0.0, 0.05, pave) * smoothstep(0.34, 0.29, pave) * k2; gRough = 0.8;
  } else if (inside > 0.0 && pave > 0.0) {
    // the Citadel's streets: long flagstones in courses, each its own tone; round the Flame and along the ring street they curve
    vec2 C = q - vec2(${town.center[0].toFixed(1)}, ${town.center[1].toFixed(1)}), sz = vec2(1.9, 1.15), s; float R = length(C), A = atan(C.y, C.x), band = 0.0, pale = 0.0;
    vec2 av = abs(C); float road = min(av.x, av.y); bool plaza = R < ${town.plaza.toFixed(2)}, ring = !plaza && road > ${town.avenue.toFixed(2)} && abs(R - ${town.ring[0].toFixed(2)}) < ${town.ring[1].toFixed(2)};
    if (plaza || ring) {
      sz = plaza ? vec2(1.7, 1.2) : vec2(0.95, 0.62); float row = floor(R / sz.y), n = max(6.0, floor(6.28318 * (row + 0.5) * sz.y / sz.x)); sz.x = 6.28318 * (row + 0.5) * sz.y / n;
      s = vec2((A / 6.28318 + 0.5) * n + 0.5 * mod(row, 2.0), R / sz.y);
      float rm = (row + 0.5) * sz.y;
      if (plaza) { // rings of dark stone, and rays of pale and warm between them
        band = step(abs(rm - 15.0), 0.7) + step(abs(rm - 28.2), 0.7) + step(39.0, rm); float ray = floor((A / 6.28318 + 0.5) * 32.0);
        pale = rm > 15.7 && rm < 27.5 ? mod(ray, 2.0) : rm > 28.9 && rm < 39.0 ? 0.35 + 0.4 * mod(ray, 2.0) : 0.5;
      } else band = step(${(town.ring[1] - 0.62).toFixed(2)}, abs(rm - ${town.ring[0].toFixed(2)}));
    } else {
      vec2 p = road < ${town.avenue.toFixed(2)} && av.x < av.y ? q.xy : q.yx; s = p / sz; s.x += 0.5 * mod(floor(s.y), 2.0) + 0.17 * h21(vec2(floor(s.y), 3.0));
      if (road < ${town.avenue.toFixed(2)}) band = step(${(town.avenue - 1.0).toFixed(2)}, road) * step(road, ${(town.avenue - 0.4).toFixed(2)}), pale = 0.8 * step(road, 2.3);
    }
    c = mix(c, vec3(0.64, 0.565, 0.44), 0.55); c = mix(c, vec3(0.86, 0.81, 0.7), 0.6 * pale); c = mix(c, vec3(0.36, 0.33, 0.28), 0.8 * min(band, 1.0));
    vec2 id = floor(s), f = 0.5 - abs(fract(s) - 0.5); float d = min(f.x * sz.x, f.y * sz.y), aa = px * 0.8, joint = (1.0 - smoothstep(0.012, 0.022 + aa, d)) * k2, tone = h21(mod(id, 173.0) + 5.0);
    c *= (0.84 + 0.26 * mix(0.5, tone, k1)) * mix(vec3(1.0), grain(uStone, q * 0.38, fine), 0.75 * k1) * (0.88 + 0.24 * mid);
    c = mix(c, c * vec3(0.92, 0.86, 0.74), smoothstep(0.55, 0.8, n21(q * 0.19 + 29.0)) * 0.6);
    c *= 1.0 - 0.55 * joint; gH = (0.012 * tone - 0.014 * joint + 0.004 * fine) * k2; gRough = 0.66 + 0.2 * mid;
  } else {
    // grass: blades' grain, drier and lusher sweeps, earth showing where it's thin
    if (green > 0.01) {
      vec3 g = c * mix(vec3(1.0), grain(uGrass, q * 0.4, fine), 0.85 * k1);
      g *= mix(vec3(1.22, 1.08, 0.7), vec3(0.74, 0.92, 0.8), smoothstep(0.25, 0.75, 0.6 * big + 0.4 * mid));
      float thin = smoothstep(0.62, 0.78, 0.55 * mid + 0.45 * n21(q * 0.23 + 41.0)) * 0.75;
      vec3 soil = vec3(0.26, 0.185, 0.115) * mix(vec3(1.0), grain(uEarth, q * 0.36, fine), k1);
      c = mix(c, mix(g, soil, thin * (0.35 + 0.65 * fine)), green); gH += green * (0.05 * fine * k2 + 0.016 * n21(q * 7.0) * k3) * (1.0 - thin);
    }
    // sand: the wind's ripples across its swells
    if (warm > 0.01) {
      float bend = 2.2 * n21(q * 0.05) + 0.6 * n21(q * 0.31), a = dot(q, vec2(0.82, 0.57)) * 5.6 + bend * 6.2832, r = 0.5 + 0.5 * sin(a + 0.6 * sin(a)), swell = n21(q * vec2(0.031, 0.052) + 17.0);
      c = mix(c, c * (0.8 + 0.3 * swell) * (1.0 + 0.16 * (r - 0.5) * k2) * mix(vec3(1.0), grain(uEarth, q * 0.55, fine), 0.35 * k2), warm); gH += warm * (0.028 * r * k2 + 0.004 * n21(q * 19.0) * k3); gRough = mix(gRough, 0.86, warm); gSpark = max(gSpark, warm * 0.35);
    }
    // earth, gravel, old roads
    if (rest > 0.01) {
      float stony = smoothstep(0.35, 0.7, 0.5 * mid + 0.5 * n21(q * 0.17 + 23.0));
      vec3 e = c * mix(vec3(1.0), mix(grain(uEarth, q * 0.36, fine), grain(uGravel, q * 0.5, fine), stony), 0.9 * k1) * (0.8 + 0.4 * big);
      c = mix(c, e, rest); gH += rest * (0.03 * fine * k2 + 0.02 * stony * n21(q * 5.3) * k3);
    }
    // rock where it's steep, its ledges lit and its gullies dark
    float gully = 0.5, bed = 0.5;
    if (steep > 0.08 || high > 0.0) { // what water wore down the faces: long folds, and smaller ones between
      float g1 = 1.0 - abs(2.0 * n31(vTW * vec3(0.019, 0.005, 0.019) + 5.0) - 1.0), g2 = 1.0 - abs(2.0 * n31(vTW * vec3(0.053, 0.013, 0.053) + 11.0) - 1.0), g3 = 1.0 - abs(2.0 * n31(vTW * vec3(0.15, 0.04, 0.15) + 23.0) - 1.0);
      gully = 0.46 * g1 + 0.32 * g2 + 0.22 * mix(g3, 0.5, smoothstep(1.2, 3.2, px)); float y = vTW.y * 0.17 + 2.2 * n21(q * 0.012); bed = 0.6 * n21(vec2(y, 3.0)) + 0.4 * n21(vec2(y * 3.7, 9.0));
    }
    float bare = smoothstep(0.17, 0.34, steep + 0.16 * (mid - 0.5) + 0.1 * (fine - 0.5)) * (1.0 - 0.7 * warm);
    if (bare > 0.01) {
      float h = mix(rockAt(vTW, px), 0.36, 0.8 * smoothstep(0.06, 0.42, px));
      vec3 r = mix(c, vec3(lum), 0.4) * (0.42 + 0.95 * h) * (0.72 + 0.56 * bed) * (1.34 - 0.62 * gully); r = mix(r, r * vec3(0.8, 0.96, 0.68), 0.5 * green * smoothstep(0.5, 0.75, mid));
      c = mix(c, r, bare); gH = mix(gH, 0.62 * h * smoothstep(1.4, 0.2, px) - 5.0 * gully + 0.9 * bed, bare); gRough = mix(gRough, 0.84, bare); gSpark *= 1.0 - bare;
    }
    // snow: blue in its hollows, a crystal here and there turned your way
    if (white > 0.01) { c = mix(c, c * mix(vec3(0.8, 0.88, 1.0), vec3(1.04), smoothstep(0.3, 0.7, 0.5 * big + 0.5 * mid)), white * (1.0 - bare)); gH += 0.03 * fine * white * k2; gRough = mix(gRough, 0.7, white); gSpark = max(gSpark, white * (1.0 - bare)); }
    c *= 0.86 + 0.28 * big;
    // the heights' own snow: deep on the shoulders and the ledges, blown off the ribs, long tongues of it down the folds
    if (high > 0.0) {
      float lies = high * 1.3 - smoothstep(0.14, 0.46, steep) * (1.28 - 0.95 * gully) + 0.34 * (bed - 0.5) + 0.34 * (mid - 0.5) + 0.14 * (fine - 0.5), snow = smoothstep(0.3, 0.44 + min(0.2, 0.05 * px), lies);
      c = mix(c, mix(vec3(0.66, 0.76, 0.92), vec3(0.93, 0.95, 0.98), smoothstep(0.25, 0.7, 0.45 * big + 0.35 * mid + 0.2 * gully)), snow); gH = mix(gH, 0.35 * lies - 2.2 * gully + 0.03 * fine * k2, snow); gRough = mix(gRough, 0.68, snow); gSpark = mix(gSpark, 1.0, snow);
    }
  }
  diffuseColor.rgb = max(c, vec3(0.0));
}`;

/** The land's ground for each level of the streamed land. */
export function sendlandsGround({ low = false, town, paving }) {
  const made = [], uniforms = { uGrass: { value: scan("Grass004") }, uEarth: { value: scan("Ground054") }, uGravel: { value: scan("Gravel043") }, uStone: { value: scan("Concrete034") }, uS: { value: new THREE.Vector4(0, 1, 0, 0.34) }, uPave: { value: paving.map }, uPaveBox: { value: paving.box }, uLawn: { value: new THREE.Color("#5c8a37") } };
  const material = (level, mask) => {
    const m = new THREE.MeshStandardMaterial({ name: `LandGround${level}`, vertexColors: true, roughness: 0.92, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, { uMask: mask.uMask });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vTW; varying vec3 vNW;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNW = normalize(mat3(modelMatrix) * normal);");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>\n${HEAD(low)}`)
        .replace("void main() {", `void main() {\n${mask.cut("vTW")}`)
        .replace("#include <color_fragment>", body(town, low))
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(gRough, 0.4, 1.0);")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = bumped(normal, -vViewPosition, gH);")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${low ? "" : "if (gSpark > 0.01) totalEmissiveRadiance += vec3(0.55) * gSpark * spark(vTW.xz * 26.0, cameraPosition.xz + cameraPosition.y) * smoothstep(26.0, 6.0, length(vViewPosition));"}`);
    };
    m.customProgramCacheKey = () => `sendlandsGround3:${level}:${low}`;
    made.push(m);
    return m;
  };
  return { material, dispose: () => { for (const m of made) m.dispose(); } };
}
