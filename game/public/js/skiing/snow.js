// The mountain Send Skiing's courses run down (scene.js): one surface for all of it, in engine/cinema.js's light.
//   the piste    as it's skied (courses.js): the groomer's passes and their seams, corduroy that catches the light, the
//                carves of whoever came before you, the racing line worn to ice from gate to gate
//   the sides    wind-packed powder with a few runs down it; past that the valley's walls: spurs, gullies, rock where it's
//                too steep for snow to lie, snow on its ledges
//   the ranges   the country beyond, peaks and forest, paler with the miles of air before them
// The ground you ski on is courses.js's own (K.heightAt); everything here past K's sides is only looked at.
import * as THREE from "three";
import { NOISE, ROCK, farSteps, scan } from "../engine/land.js";
import { hash2, pin as clamp, seedOf, smooth } from "../helpers.js";
import { RULES } from "./courses.js";

export function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) * 2 - 1;
}
export const fbm = (x, z) => (noise(x, z) + noise(x * 2.03 + 17.3, z * 2.03 - 9.1) * 0.5 + noise(x * 4.12 + 34.6, z * 4.12 - 18.2) * 0.25) / 1.75;
/** Ridges on ridges, each steeper where the last stood high: 0 (a valley) … 1 (a summit). */
function peaks(x, z, oct = 6) {
  let s = 0, a = 0.5, w = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    const r = (1 - Math.abs(noise(x, z))) ** 2 * w;
    (s += r * a), (n += a), (w = Math.min(1, r * 1.9)), (a *= 0.52);
    [x, z] = [x * 1.62 + z * 1.2 + 5.2, z * 1.62 - x * 1.2 - 3.7];
  }
  return s / n;
}

const C = (hex) => ({ value: new THREE.Color(hex) });
const HEAD = `varying vec3 vSn, vG, vNw; varying float vLit;
uniform vec3 cSnow, cShade, cR1, cR2, cIce, cWood, cAir, uSunW, uSunC; uniform vec4 uS, uL, uK; uniform float uT, uCover; uniform sampler2D uSn, uSc, uRk, uRn;
float gPiste, gNear, gCord, gScr, gRock, gIce, gH, gFine, gWood; vec2 gRt;
${NOISE}
${ROCK}
#ifndef FAR
/* the lines of whoever skied here before: long linked turns, two skis or one board to each. (how deep, 0 … 1) */
float carves(vec2 p, float from, float span, float n0) {
  float s = 0.0;
  for (int i = 0; i < LINES; i++) {
    float a = h21(vec2(float(i) + n0, 3.1)), b = h21(vec2(float(i) + n0, 8.7)), c = h21(vec2(float(i) + n0, 14.3)), k = 6.2831 / (17.0 + 24.0 * a), amp = 1.1 + 3.6 * b * a, x = from + span * (c - 0.5) * 2.0 + amp * sin(p.y * k + b * 40.0) + 2.6 * sin(p.y * 0.021 + a * 60.0);
    float d = abs(p.x - x) / sqrt(1.0 + pow(amp * k * cos(p.y * k + b * 40.0), 2.0)), on = smoothstep(0.32, 0.5, n21(vec2(p.y * 0.017 + a * 90.0, b * 50.0)));
    s = max(s, on * (b > 0.72 ? smoothstep(0.17, 0.09, d) : smoothstep(0.075, 0.03, abs(d - 0.17))));
  }
  return s;
}
#endif`;
const COLOR = `
  vec2 q = vG.xz; vec3 Nw = normalize(vNw); float px = max(length(dFdx(vG)), length(dFdy(vG))), steep = 1.0 - Nw.y;
  gPiste = clamp(vSn.z, 0.0, 1.0); gNear = smoothstep(0.1, 0.008, px); gH = 0.0; gCord = 0.0; gScr = 0.0; gIce = 0.0; gWood = 0.0; gRt = vec2(0.0);
  float k1 = smoothstep(0.9, 0.25, px), k2 = smoothstep(0.28, 0.07, px), big = n21(q * 0.011) * 0.55 + n21(q * 0.047 + 7.0) * 0.45, mid = n21(q * 0.33 + 13.0) * 0.6 + n21(TURN * q * 0.71) * 0.4;
  gFine = 0.5 + (n21(q * 1.1 + 5.0) - 0.5) * 0.6 * k1 + (n21(q * 3.7) - 0.5) * 0.4 * k2;
  // snow: whitest where it's fresh, bluer where the wind has packed it
  vec3 c = mix(cShade, cSnow, clamp(0.42 + 0.75 * big + 0.3 * (mid - 0.5) * smoothstep(2.4, 0.6, px), 0.0, 1.0));
  c *= mix(vec3(1.0), clamp(grain(uSc, q * 0.42, gFine), 0.92, 1.1), 0.6 * gNear); // (the photograph's own specks of dirt left out)
#ifndef FAR
  // the piste: the groomer's passes, each laid its own way and a little lighter or darker, a seam between two of them
  float pass = vSn.x / 5.2 + 0.5, pf = fract(pass), seam = smoothstep(0.03, 0.0, min(pf, 1.0 - pf)) * smoothstep(0.35, 0.06, px), worn = smoothstep(0.42, 0.72, n21(q * vec2(0.09, 0.05) + 20.0));
  gScr = exp(-vSn.y * vSn.y / 1.5) * (0.55 + 0.45 * mid);
  gCord = gPiste * (1.0 - 0.75 * worn) * (1.0 - 0.9 * gScr) * smoothstep(0.5, 0.1, fwidth(vSn.x) * 9.1);
  c *= mix(1.0, 1.0 + 0.09 * (h21(vec2(floor(pass), 3.0)) - 0.5) - 0.07 * seam, gPiste);
  c = mix(c, c * vec3(0.9, 0.945, 0.985), gScr * gPiste);
  // powder beside it: heaped by the wind, a few runs down it
  float kT = smoothstep(0.075, 0.02, px), old = 0.0;
  if (kT > 0.0) old = gPiste > 0.5 ? carves(vec2(vSn.x, vG.z), 0.0, uK.x * 0.8, 1.0) * 0.55 : carves(vec2(abs(vSn.x), vG.z + sign(vSn.x) * 300.0), uK.x + 11.0, 8.0, 31.0 + sign(vSn.x) * 9.0) * (1.0 - smoothstep(24.0, 32.0, abs(vSn.x) - uK.x));
  old *= kT; c *= 1.0 - 0.07 * old;
  gH = -old * mix(0.1, 0.022, gPiste) - 0.035 * seam * gPiste + (1.0 - gPiste) * (0.34 * n21(q * vec2(0.21, 0.6)) + 0.1 * n21(TURN * q * vec2(1.4, 0.8))) * smoothstep(0.5, 0.1, px);
#endif
#ifdef ICE
  // blue ice where the wind has swept the glacier bare, cracks through it
  gIce = smoothstep(0.52, 0.7, n21(q * vec2(0.034, 0.02) + 3.0) * 0.7 + mid * 0.3) * mix(0.85, 0.22, gPiste);
  // (crevasses: long and nearly side by side, across the way the ice flows, each closing to nothing at its ends)
  vec2 cv = vec2(abs(vSn.x) * 0.03, q.y * 0.055 + abs(vSn.x) * 0.022) + 0.5 * vec2(n21(q * 0.03), n21(q * 0.027 + 8.0)); float n0 = n21(cv), gr = length(vec2(n21(cv + vec2(0.02, 0.0)) - n0, n21(cv + vec2(0.0, 0.02)) - n0)) * 50.0;
  float open = smoothstep(0.52, 0.72, n21(q * 0.031 + 40.0)) * (1.0 - gPiste) * smoothstep(uK.x + 5.0, uK.x + 14.0, abs(vSn.x)), cr = abs(n0 - 0.5) / max(gr, 0.35) / 0.055, wide = 0.75 * open;
  c = mix(c, cIce * (0.74 + 0.46 * mid), gIce); c = mix(c, cIce * 0.45, smoothstep(wide, wide * 0.45, cr) * step(0.02, wide) * smoothstep(1.2, 0.3, px)); gH -= 0.8 * smoothstep(wide * 1.4, 0.0, cr) * step(0.02, wide) * smoothstep(0.8, 0.2, px);
#endif
  // rock where it's too steep for the snow to lie, snow along its ledges
  gRock = smoothstep(uL.x, uL.y, steep + (n21(q * uS.y * 0.6 + 2.0) - 0.5) * 0.2 + (mid - 0.5) * 0.08) * (1.0 - gPiste);
  if (gRock > 0.01) {
    vec3 rp = vG * uS.y; float rx = px * uS.y, h = rockAt(rp, rx), bed = mix(0.5, bedAt(rp), smoothstep(6.0, 1.2, rx * uS.w * 5.0));
    vec3 r = mix(cR2, cR1, smoothstep(0.12, 0.62, h)) * (0.72 + 0.56 * bed); r *= 0.84 + 0.3 * n21(vec2(dot(q, vec2(0.7, 0.7)) * 1.4 * uS.y, vG.y * 0.07 * uS.y));
    #ifndef FAR
    { // (close by, the photographed stone itself, laid on whichever way the face looks)
      vec2 rq = abs(Nw.x) > abs(Nw.z) ? vG.zy : vG.xy; rq = mix(rq, q, smoothstep(0.55, 0.8, Nw.y)); float kn = smoothstep(0.12, 0.02, px);
      r *= mix(vec3(1.0), clamp(grain(uRk, rq * 0.3, gFine) * grain(uRk, TURN * rq * 0.09, mid), 0.35, 1.9), 0.9 * kn); gRt = tilt(uRn, rq * 0.3, gFine) * kn;
    }
    #endif
    float ledge = smoothstep(0.5, 0.72, h * 0.75 + bed * 0.35 + (0.62 - steep) * 0.5 + (gFine - 0.5) * 0.12); c = mix(c, mix(r, c, ledge), gRock); gRock *= 1.0 - ledge; gH = mix(gH, (h * 1.9 + bed * 0.9) / uS.y * smoothstep(3.0, 0.7, rx), gRock);
  }
  // forest, where it's low enough and not too steep: dark, never even
  if (uK.y > 0.0) {
    float lo = smoothstep(uK.z + 90.0, uK.z - 130.0, vG.y + (big - 0.5) * 260.0) * smoothstep(0.62, 0.42, steep), st = n21(q * 0.12) * 0.6 + n21(TURN * q * 0.31) * 0.4, kS = smoothstep(9.0, 2.0, px);
    gWood = uK.y * lo * smoothstep(0.36, 0.52, n21(q * 0.0052 + 9.0) * 0.6 + n21(q * 0.021) * 0.4) * (1.0 - gPiste) * smoothstep(60.0, 130.0, abs(vSn.x)); gWood *= mix(0.82, smoothstep(0.28, 0.5, st), kS);
    c = mix(c, cWood * (0.6 + 0.8 * mix(0.5, st, kS)), gWood * 0.92);
  }
  diffuseColor.rgb = c;`;
const NORMAL = `{
  vec2 t = tilt(uSn, vG.xz * 0.42, gFine) * gNear * (1.0 - gRock) * mix(0.75, 0.3, gScr * gPiste);
  normal = normalize(normal + (viewMatrix * vec4(-t.x + 0.26 * gCord * sin(vSn.x * 57.12), 0.0, t.y, 0.0)).xyz);
  normal = normalize(normal + (viewMatrix * vec4(-gRt.x, gRt.y, -gRt.x, 0.0)).xyz * gRock * 0.9);
  #ifndef LOWFI
  normal = bumped(normal, -vViewPosition, gH + 0.02 * gFine);
  #endif
}`;
// (clouds' shadows going over, and on a floodlit night each lamp's own pool of light down the piste)
const LIGHT = `#include <aomap_fragment>
  {
    vec2 cq = vG.xz * 0.0016 + vec2(uT * 0.012, uT * 0.005); float cn = (n21(cq) * 0.5 + n21(cq * 2.03 + 17.3) * 0.25 + n21(cq * 4.1 + 9.1) * 0.125) / 0.875, cT = 0.72 - 0.47 * min(uCover, 0.6);
    float cs = (1.0 - 0.42 * smoothstep(cT - 0.05, cT + 0.12, cn) * step(0.05, uCover) * (1.0 - smoothstep(0.75, 0.95, uCover))) * vLit;
    reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs;
  }`;
const GLINT = `#ifndef FAR
  {
    // crystals: each a tiny mirror with its own tilt, bright only where it sends the sun to your eye
    vec2 sp = vG.xz * 62.0, sc = mod(floor(sp), 509.0); vec3 fn = normalize(vec3(h21(sc) - 0.5, 0.55, h21(sc + 19.7) - 0.5));
    float gl = pow(max(dot(fn, normalize(normalize(cameraPosition - vG) + uSunW)), 0.0), 380.0) * step(0.35, h21(sc + 71.3)) * smoothstep(0.5, 0.15, length(fract(sp) - 0.5));
    outgoingLight += min(uSunC * gl * 6.0 * uK.w * clamp(dot(reflectedLight.directDiffuse, vec3(0.5)), 0.0, 1.0) * clamp(1.0 - length(vViewPosition) / 60.0, 0.0, 1.0) * (1.0 - gRock), vec3(9.0));
  }
#else
  outgoingLight = mix(cAir, outgoingLight, exp(-length(vViewPosition) * uS.x));
#endif
  #include <opaque_fragment>`;

/** far: the ranges (their own size of rock, and the air in front of them in place of the fog). */
export function snowMaterial(TH, { low = false, far = false, half = 14, dir, sun, tree = 0 } = {}) {
  const M = TH.mood[1], U = {
    cSnow: C(TH.snow), cShade: C(TH.shade), cR1: C(TH.rock[0]), cR2: C(TH.rock[1]), cIce: C(TH.ice ?? "#8fcdea"), cWood: C(TH.night > 0.8 ? "#0d1712" : "#1b2f25"), cAir: { value: new THREE.Color(M.fog).lerp(new THREE.Color(M.horizon), 0.5) },
    uSunW: { value: dir }, uSunC: { value: new THREE.Color(sun).lerp(new THREE.Color("#ffffff"), 0.5) }, uT: { value: 0 }, uCover: { value: M.cover ?? 0.3 },
    uS: { value: new THREE.Vector4(1 / TH.air, far ? 0.055 : 0.34, 0.5, 0.2) }, uL: { value: new THREE.Vector4(far ? 0.2 : 0.3, far ? 0.36 : 0.44, 0, 0) }, uK: { value: new THREE.Vector4(half, TH.wood ?? 1, tree, TH.flakes ? 0.25 : TH.lamps ? 0.7 : 1) },
    uSn: { value: scan("Snow014", "n") }, uSc: { value: scan("Snow014") }, uRk: { value: scan("Rock064") }, uRn: { value: scan("Rock064", "n") },
  };
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.8, fog: !far });
  m.name = far ? "Ranges" : "Snow";
  m.defines = { ...m.defines, OCT: low ? 2 : 4, LINES: low ? 2 : 5, ...(low ? { LOWFI: "" } : {}), ...(far ? { FAR: "" } : {}), ...(TH.ice ? { ICE: "" } : {}) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${far ? "attribute float aRd;" : "attribute vec4 aSnow;"} varying vec3 vSn, vG, vNw; varying float vLit;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${far ? "vSn = vec3(999.0, 999.0, 0.0); vLit = 1.0;" : "vSn = aSnow.xyz; vLit = aSnow.w;"} vG = (modelMatrix * vec4(position, 1.0)).xyz; vNw = normalize(mat3(modelMatrix) * normal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${HEAD}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(0.92, 0.7, gPiste), 0.36, gScr * gPiste), 0.34, gIce * (1.0 - gRock));")
      .replace("#include <normal_fragment_maps>", NORMAL)
      .replace("#include <aomap_fragment>", LIGHT)
      .replace("#include <opaque_fragment>", GLINT);
  };
  m.customProgramCacheKey = () => `skiSnow5${low}${far}${Boolean(TH.ice)}`;
  m.userData.uniforms = U;
  return m;
}

/** The racing line at z: from gate to gate as a skier swings round them (null: no gates). */
export function lineOf(K) {
  const G = K.gates;
  if (!G?.length || K.lanes) return null;
  return (z) => {
    if (z <= G[0].z) return G[0].x + (K.cx(z) - G[0].x) * smooth(0, 1, clamp((G[0].z - z) / Math.max(1, G[0].z), 0, 1));
    let i = G.length - 1;
    while (i > 0 && G[i].z > z) i--;
    const a = G[i], b = G[i + 1];
    if (!b) return a.x + (K.cx(z) - a.x) * smooth(0, 60, z - a.z);
    return a.x + (b.x - a.x) * smooth(0, 1, (z - a.z) / (b.z - a.z));
  };
}

/**
 * The course's snow, the valley's walls and the ranges round them, on `root`. lamps: [{ x, z }] floodlights.
 * → { mat, groundY, surfaceAt, rows, cols, tick(t) }
 */
/** (a generator: engine/breath.js) */
export function* buildSnow({ K, TH, tier, root, keep, dir, lamps = [] }) {
  const R = RULES, L = K.L, base = -K.drop - 210, low = tier === 1, ph = (seedOf(K.def.id) % 977) * 0.13;
  const Z0 = K.z0 - 330, Z1 = K.z1 + 720, IN = R.side, OUT = 640;
  const crest = (z, s) => 292 + 74 * fbm(z / 310 + ph + s * 7, s * 3.1);
  /** The ground as it's drawn. */
  function groundY(x, z) {
    const u = x - K.cx(z), a = Math.abs(u), s = u < 0 ? -1 : 1;
    let y = K.heightAt(x, clamp(z, K.z0, K.z1)) - K.digAt(x, z); // (a mogul field's troughs are dug out of what is skied)
    if (z < K.z0) {
      const k = smooth(0, 280, K.z0 - z); // (the mountain goes on up behind the start)
      y += k * (76 + 46 * fbm(x / 130 + ph, 3) + 58 * peaks(x / 150 + ph, z / 150, 4)) + smooth(6, 60, K.z0 - z) * 4 * fbm(x / 17, z / 17);
    } else if (z > K.z1) y += fbm(x / 90, z / 90) * 7 * smooth(0, 120, z - K.z1);
    if (a > IN - 8) {
      const top = crest(z, s), k = smooth(IN - 8, top, a), H = 84 + 74 * (0.5 + 0.9 * fbm(z / 390 + ph + s * 5, 2.2 * s)), m = peaks(x / 210 + ph, z / 135, 5);
      y += k * H * (0.42 + 0.95 * m) + smooth(IN + 4, IN + 60, a) * (9 * fbm(x / 34, z / 34) + 3 * fbm(x / 11, z / 11));
      if (a > top) y += (base - y) * smooth(top, OUT, a); // (over the crest it falls away to the next valley)
    }
    return y;
  }

  // --- the piste and its sides: a row every 2 m, more at every lip; close columns -------------------------------------------
  const DZ = low ? 3 : 2, DU = low ? 3 : 2, rows = [];
  for (let z = Z0; z < K.z0; z += low ? 22 : 9) rows.push(z);
  for (let z = K.z0; z <= K.z1; z += DZ) rows.push(z);
  for (let z = K.z1 + 22; z <= Z1; z += 22) rows.push(z);
  for (const q of K.kickers) rows.push(q.z, q.z + 1.2, q.z - 0.6);
  // (a park's kickers: a row a metre down each ramp, and one at its foot, its lip, its table's end and its landing's foot)
  for (const q of K.jumps ?? []) {
    for (let z = Math.ceil(q.z) + 1; z < q.lip + q.K.T; z += 2) rows.push(z);
    rows.push(q.z, q.lip, q.lip + q.K.T, q.lip + q.K.T + q.K.D);
  }
  // (a mogul field: six rows and six columns to a bump)
  const bumpStep = K.bumps ? (low ? 0.95 : 0.63) : 0;
  if (K.bumps) for (const b of K.bumps.bands) for (let z = b[0]; z <= b[1]; z += bumpStep) rows.push(z);
  rows.sort((a, b) => a - b);
  for (let i = rows.length - 1; i > 0; i--) if (rows[i] - rows[i - 1] < 0.25) rows.splice(K.kickers.some((q) => rows[i] === q.z || rows[i] === q.z + 1.2) ? i - 1 : i, 1);
  const half = [];
  for (let u = 0; u <= 32; u += DU) half.push(u);
  for (let u = 36; u <= 56; u += 4) half.push(u);
  for (let u = 62; u < IN; u += low ? 11 : 6) half.push(u);
  half.push(IN);
  const tidy = (gap, hold = NaN) => {
    half.sort((a, b) => a - b);
    for (let i = half.length - 1; i > 0; i--) if (half[i] - half[i - 1] < gap) half.splice(half[i] === hold || half[i] === IN ? i - 1 : i, 1);
  };
  // (the superpipe's walls are round: columns close together across them, and one on each lip)
  if (K.pipe) {
    for (let u = 9; u < 17; u += low ? 1 : 0.5) if (u % DU) half.push(u);
    half.push(16.9, 17.4), half.sort((a, b) => a - b);
  }
  if (K.bumps) {
    for (let u = bumpStep; u <= K.bumps.half + K.bumps.lane; u += bumpStep) half.push(u);
    tidy(0.2);
  }
  // (an ice track: columns close together across its trough, and one on each lip)
  if (K.chute) {
    for (let u = 0.3; u < K.chute.w + 0.75; u += low ? 0.42 : 0.3) half.push(u);
    half.push(K.chute.w), tidy(0.12, K.chute.w);
  }
  const cols = [...half.slice(1).reverse().map((u) => -u), ...half], line = lineOf(K);
  // a lamp's pool: bright under it, dim between two, dark off the piste
  const byZ = [...lamps].sort((a, b) => a.z - b.z);
  const litAt = (x, z) => {
    if (!TH.lamps) return 1;
    let k = 0.1;
    for (const l of byZ) if (Math.abs(l.z - z) < 46) k += 1.25 / (1 + ((l.x - x) ** 2 * 1.1 + (l.z - z) ** 2) / 150) ** 1.6;
    return Math.min(1.35, k);
  };
  /** A sheet over the rows and columns: its triangles, its normals from the ground itself. */
  function* sheet(zs, us, yOf, name, material) {
    const NR = zs.length, NC = us.length, pos = new Float32Array(NR * NC * 3), at = new Float32Array(NR * NC * 4), idx = new Uint32Array((NR - 1) * (NC - 1) * 6);
    for (let r = 0; r < NR; r++) {
      const z = zs[r], zc = clamp(z, K.z0, K.z1), c0 = K.cx(zc), w = K.halfAt(zc), out = z < K.z0 || z > K.z1, lx = line && !out ? line(z) : null;
      for (let c = 0; c < NC; c++) {
        const u = us[c], x = c0 + u, i = r * NC + c;
        pos.set([x, yOf(x, z, r, c, NR, NC), z], i * 3);
        at.set([u, lx == null ? 99 : x - lx, out ? 0 : (1 - smooth(w - 1.2, w + 1.6, Math.abs(u))) * (K.bumps && K.bumpAt(z) && Math.abs(u) < K.bumps.half + K.bumps.lane ? 0.3 : 1), litAt(x, z)], i * 4);
      }
      if (r % 8 === 7) yield;
    }
    for (let r = 0, k = 0; r < NR - 1; r++) for (let c = 0; c < NC - 1; c++, k += 6) {
      const a = r * NC + c, b = a + 1, d = a + NC, e = d + 1;
      idx[k] = a, idx[k + 1] = d, idx[k + 2] = b, idx[k + 3] = b, idx[k + 4] = d, idx[k + 5] = e;
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)), g.setAttribute("aSnow", new THREE.BufferAttribute(at, 4)), g.setIndex(new THREE.BufferAttribute(idx, 1));
    yield;
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    (m.receiveShadow = true), (m.name = name), (m.matrixAutoUpdate = false);
    root.add(m);
    yield;
    return pos;
  }
  const mat = keep(snowMaterial(TH, { low, half: K.halfAt(L / 2), dir, sun: TH.mood[1].sun[2], tree: 9e4 }));
  mat.userData.uniforms.uK.value.y = 0; // (its forest is real trees)
  const NR = rows.length, NC = cols.length;
  // (its outermost columns tuck under the walls', the first and last rows drop away)
  const pos = yield* sheet(rows, cols, (x, z, r, c) => groundY(x, z) - (r === 0 || r === NR - 1 ? 420 : 0), "snow", mat);

  // --- the valley's walls ----------------------------------------------------------------------------------------------------
  const wz = [], wu = [IN - 5];
  for (let z = Z0; z <= Z1; z += low ? 16 : 8) wz.push(z);
  for (let u = IN + 1; u < 380; u += low ? 16 : 8) wu.push(u);
  wu.push(400, 430, 470, 530, OUT);
  const W = {};
  for (const s of [-1, 1]) {
    const us = s > 0 ? wu : wu.map((u) => -u).reverse();
    W[s] = { us, pos: yield* sheet(wz, us, (x, z, r, c, nr, nc) => groundY(x, z) - (c === (s > 0 ? 0 : nc - 1) ? 2.2 : 0) - (r === 0 || r === nr - 1 ? 420 : 0), "walls", mat) };
  }

  // --- the surface, as it's drawn (between its rows and columns): what lies on the snow sits on this -------------------------
  const find = (list, v) => {
    let lo = 0, hi = list.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      list[m] <= v ? (lo = m) : (hi = m);
    }
    return lo;
  };
  const between = (P, us, n, r, u) => {
    const c = find(us, u), g = clamp((u - us[c]) / (us[c + 1] - us[c]), 0, 1);
    return P[(r * n + c) * 3 + 1] * (1 - g) + P[(r * n + c + 1) * 3 + 1] * g;
  };
  function surfaceAt(x, z) {
    if (K.track && K.digAt(x, z) > 0.05) return K.heightAt(x, z); // (snow cross: the snow is dug out under its groomed track, which is its own mesh)
    if (z <= rows[1] || z >= rows[NR - 2]) return groundY(x, z);
    const side = Math.abs(x - K.cx(clamp(z, K.z0, K.z1))) >= IN;
    const s = x < K.cx(clamp(z, K.z0, K.z1)) ? -1 : 1, zs = side ? wz : rows, us = side ? W[s].us : cols, P = side ? W[s].pos : pos, n = us.length, r = find(zs, z), f = (z - zs[r]) / (zs[r + 1] - zs[r]);
    const u = (k) => x - K.cx(clamp(zs[k], K.z0, K.z1));
    return between(P, us, n, r, u(r)) * (1 - f) + between(P, us, n, r + 1, u(r + 1)) * f;
  }

  // --- the ranges: none where the snow is falling too thick to see them ------------------------------------------------------
  const tops = [mat];
  if (!TH.flakes) {
    const far = keep(snowMaterial(TH, { low, far: true, dir, sun: TH.mood[1].sun[2], tree: K.drop * 0.5 + 60 }));
    const H = K.drop * 0.8 + 1050;
    const at = (x, z) => {
      const D = Math.hypot(Math.max(0, Math.abs(x) - 560), Math.max(0, -z - 380, z - K.z1 - 700));
      return base + smooth(120, 2900, D) * (120 + H * peaks(x / 2100 + ph, z / 2100, 7) ** 1.25) + smooth(0, 500, D) * 60 * fbm(x / 330, z / 330);
    };
    const m = yield* farSteps({ cx: 0, cz: L / 2, r0: 260, r1: 9800, heightAt: at, material: far, around: low ? 180 : tier === 2 ? 300 : 420, rings: low ? 40 : tier === 2 ? 66 : 96 });
    keep(m.geometry), (m.name = "ranges"), (m.frustumCulled = false);
    root.add(m), tops.push(far);
  }
  return { mat, groundY, surfaceAt, rows, cols, crest, tick: (t) => tops.forEach((m) => (m.userData.uniforms.uT.value = t)) };
}

/** Ice you race on, by its vertex colors: polished, cut by blades, cracks and bubbles down in it, frost where it's not ridden. laid: its uv
 * is meters over the ice itself (a trough's walls), else it's drawn from straight above. */
export function iceMaterial(o = {}, { cuts = 1, low = false, laid = false } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.13, metalness: 0, clearcoat: low ? 0 : 0.8, clearcoatRoughness: 0.08, envMapIntensity: 1.1, ...o });
  m.name = "Ice";
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vG; varying vec2 vQ;`).replace("#include <begin_vertex>", `#include <begin_vertex>\nvG = (modelMatrix * vec4(position, 1.0)).xyz; vQ = ${laid ? "uv" : "vG.xz"};`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vG; varying vec2 vQ; float gCut, gFrost;\n${NOISE}
      float cutsAt(vec2 p) { float s = 0.0; for (int i = 0; i < 3; i++) { float k = 5.0 + 7.0 * float(i); vec2 q = p * k + vec2(0.0, 13.0 * float(i)); q.x += 0.9 * sin(p.y * (0.23 + 0.11 * float(i)) + float(i) * 2.0); float h = h21(vec2(floor(q.x), floor(p.y * 0.16 + 3.7 * h21(vec2(floor(q.x), 5.0))))); s = max(s, step(0.72, h) * smoothstep(0.07 * k * 0.12, 0.0, abs(fract(q.x) - 0.5))); } return s; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      { vec2 q = vQ; float px = max(length(dFdx(vG)), length(dFdy(vG))), n = n21(q * 0.7) * 0.6 + n21(TURN * q * 2.3) * 0.4; vec3 V = normalize(vG - cameraPosition);
        vec2 deep = q + ${laid ? "vec2(0.0, V.z * 0.05)" : "V.xz / max(-V.y, 0.25) * 0.05"}; float cr = 1.0 - smoothstep(0.0, 0.03, crackAt(deep * 0.45 + 0.2 * n)), cr2 = 1.0 - smoothstep(0.0, 0.05, crackAt(q * 1.7 + 9.0)), kn = smoothstep(0.05, 0.012, px);
        gCut = cutsAt(q) * ${cuts.toFixed(2)} * smoothstep(0.03, 0.007, px); gFrost = smoothstep(0.5, 0.85, n + 0.2 * n21(q * 9.0));
        diffuseColor.rgb *= 0.86 + 0.22 * n; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 1.0), 0.5 * cr * smoothstep(0.12, 0.03, px) + 0.16 * cr2 * kn + 0.45 * gCut + 0.32 * gFrost); }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + 0.3 * gFrost + 0.35 * gCut, 0.05, 1.0);");
  };
  m.customProgramCacheKey = () => `skiIce2${cuts}${laid ? "l" : ""}`;
  return m;
}
