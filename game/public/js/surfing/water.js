// The sea of a surf spot: the open water, and each wave as its real shape (wave.js: the vertex shader reads the same table
// of sections the physics does, so what you see is what you ride). One fragment shader draws both, so they meet without a
// seam: the sky and the shore mirrored in it (a picture of this very spot, scene.js takes it), the sun's glitter, the light
// that comes through a thin wall of water, the foam's lace, the whitewater, the sand under the shallows, the surfers' own
// shade and reflection, and by night at Neon Harbor the glow of the water where it's stirred.
import * as THREE from "three";
import { noiseTexture } from "./sky.js";
import { SS, SV, TRAIN, WAVE_GLSL, bendAt, breakAt, crestZ, heightAt, tubeEnd, waveTable } from "./wave.js";

export const MAX_W = 5;
const SWELL = /* glsl */ `
  // the open sea's own small swell (m): the same under the plane and the waves
  float swellAt(vec2 p) {
    return uChop * (0.10 * sin(p.x * 0.21 + p.y * 0.33 + uTime * 0.9) + 0.07 * sin(p.x * -0.37 + p.y * 0.27 + uTime * 1.25) + 0.045 * sin(p.x * 0.55 + p.y * 0.71 - uTime * 1.6));
  }`;
/** How many surfers the water shades and mirrors: the nearest. */
export const BODIES = 3;
const FRAG = /* glsl */ `
  uniform sampler2D uNoise; uniform samplerCube uSky;
  uniform float uTime, uChop, uShoreZ, uBio, uEnv, uNightK;
  uniform vec3 uSun, uSunE, uHemiA, uHemiB, uDeep, uShallow, uGlow, uFoamCol, uSand, uFogC, uProbe;
  uniform vec2 uSee;
  uniform vec4 uAt3[${BODIES}], uUp3[${BODIES}], uNose3[${BODIES}]; // (a surfer: their feet, how solid; their up, how tall; the board's way, half its length)
  uniform vec3 uCol3[${BODIES}];
  // foam's lace: bubbles gathered into threads round cells of three sizes, drawn out of true by the water under them
  float lace(vec2 p) {
    p += (texture(uNoise, p * 0.043).rg - 0.5) * 1.9 + (texture(uNoise, p * 0.19 + 0.3).rg - 0.5) * 0.6;
    return (texture(uNoise, p * 0.083).a * 0.52 + texture(uNoise, p * 0.23 + 0.4).a * 0.36 + texture(uNoise, p * 0.61 + 0.13).a * 0.2) * (0.5 + texture(uNoise, p * 0.037 + 0.7).b) + (texture(uNoise, p * 0.9).b - 0.5) * 0.2;
  }
  // the light from way d as seen from P: the sky, or the shore where it stands before it
  vec3 seen(vec3 P, vec3 d, float lod) {
    if (d.z > 0.03) d = normalize(P + d * min((uShoreZ + 60.0 - P.z) / d.z, 2600.0) - uProbe);
    return min(textureLod(uSky, vec3(d.x, max(d.y, 0.004), d.z), lod).rgb, vec3(14.0));
  }
  // how near the ray o + d·s passes to a body standing from a along u, h tall: the distance, and s
  vec2 past(vec3 o, vec3 d, vec3 a, vec3 u, float h) {
    vec3 w = o - a; float b = dot(d, u), dd = dot(d, w), e = dot(u, w), s = max((b * e - dd) / max(1.0 - b * b, 1e-3), 0.0), t = clamp(e + s * b, 0.0, h);
    s = max(dot(a + u * t - o, d), 0.0);
    return vec2(length(o + d * s - a - u * t), s);
  }
  // P the point, N its smooth normal, f the coordinate that stays with the water, amt foam 0–1, white: whitewater,
  // shade: how deep in the tube, thin: how thin the water is here (light comes through), shal: how near the bottom is
  vec3 waterAt(vec3 P, vec3 N, vec2 f, float amt, float white, float shade, float thin, float hk, float stir, float shal) {
    vec3 E = cameraPosition - P;
    float dist = length(E), px = max(length(dFdx(f)), length(dFdy(f)));
    vec3 Vw = E / dist;
    float near = exp(-dist * 0.012), k3 = smoothstep(0.5, 0.06, px), k4 = smoothstep(0.09, 0.015, px), k5 = smoothstep(0.03, 0.005, px);
    // the ripples: five sizes, sliding over each other, each gone before it would shimmer
    vec2 r1 = texture(uNoise, f * 0.021 + uTime * vec2(0.004, 0.0065)).rg - 0.5, r2 = texture(uNoise, f * 0.067 + uTime * vec2(-0.011, 0.008)).rg - 0.5, r3 = texture(uNoise, f * 0.21 + uTime * vec2(0.02, -0.017)).rg - 0.5;
    vec2 r4 = texture(uNoise, f * 0.61 + uTime * vec2(-0.036, 0.041) + r2 * 0.12).rg - 0.5, r5 = texture(uNoise, f * 1.73 + uTime * vec2(0.09, 0.07) + r3 * 0.1).rg - 0.5;
    vec2 rp = (r1 * 0.55 + r2 * 0.5 + r3 * 0.42 * k3 + r4 * 0.3 * k4 + r5 * 0.2 * k5) * (0.35 + 0.65 * uChop) * (1.0 - 0.3 * hk);
    // (up a wall the water's skin is drawn out in long lines the way it runs)
    vec2 dr = texture(uNoise, vec2(f.x * 0.19, f.y * 0.021)).rg + 0.6 * texture(uNoise, vec2(f.x * 0.53 + 0.2, f.y * 0.05)).rg - 0.8;
    float d3 = texture(uNoise, vec2(f.x * 1.9 + 0.7, f.y * 0.11 + uTime * 0.02)).r - 0.5;
    rp.x += (dr.x * 0.62 * (0.35 + 0.65 * near) + d3 * 0.34 * k4) * smoothstep(0.05, 0.4, hk);
    vec3 T = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0)), Bt = cross(T, N);
    if (dot(T, vec3(1.0, 0.0, 0.0)) < 0.0) T = -T;
    vec3 n = normalize(N - T * rp.x * 0.85 - Bt * rp.y * 0.85);
    float nv = max(0.02, dot(n, Vw)), sunN = max(0.0, dot(N, uSun));
    // who's on it: their shade from the sun, the dark under a board, and them, upside down in it
    float sunK = 1.0, press = 1.0; vec4 mir = vec4(0.0);
    vec3 R = reflect(-Vw, n);
    for (int i = 0; i < ${BODIES}; i++) {
      float on = uAt3[i].w; vec3 a = uAt3[i].xyz;
      if (on < 0.01 || dot(P - a, P - a) > 260.0) continue;
      vec2 q = past(P, uSun, a, uUp3[i].xyz, uUp3[i].w); float soft = 0.1 + 0.05 * q.y;
      sunK *= 1.0 - on * 0.86 * smoothstep(0.24 + soft, 0.24 - soft * 0.5, q.x) * smoothstep(14.0, 4.0, q.y);
      vec3 c = P - a, l = uNose3[i].xyz; float s = clamp(dot(c, l), -uNose3[i].w, uNose3[i].w), b = length(c - l * s);
      press *= 1.0 - on * 0.5 * exp(-b * b * 7.0);
      sunK *= 1.0 - on * 0.6 * smoothstep(0.36, 0.14, b);
      vec2 m = past(P, normalize(R + vec3(0.0, 0.05, 0.0)), a, uUp3[i].xyz, uUp3[i].w); float mk = on * 0.6 * smoothstep(0.36, 0.14, m.x) * smoothstep(4.2, 0.6, m.y);
      mir = max(mir, vec4(uCol3[i], mk));
    }
    // the light that falls here: the sun's, and the whole sky's from the way the water faces
    vec3 sunHere = uSunE * sunK * (1.0 - shade), amb = (textureLod(uSky, normalize(N + vec3(0.0, 0.35, 0.0)), 7.0).rgb * uEnv + mix(uHemiB, uHemiA, 0.5 + 0.5 * N.y)) * press * (1.0 - 0.62 * shade);
    float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    fres *= mix(1.0, 0.6, clamp(dist / 500.0, 0.0, 1.0));
    // (what a wall mirrors below the horizon is more water, not sky)
    float below = smoothstep(0.02, -0.25, R.y);
    R.y = abs(R.y);
    vec3 sky = mix(seen(P, normalize(R), 0.6 + 3.2 * smoothstep(0.02, 0.9, px)), (uDeep * 0.8 + uShallow * 0.12) * (amb + sunHere * 0.4), below);
    sky = mix(sky, mir.rgb * (amb + uSunE * 0.35), mir.a) * (1.0 - 0.72 * shade) * mix(1.0, press, 0.6);
    // the water's own color: deeper looking down, lighter up the wall; and the sun through it
    vec3 body = mix(uDeep, uShallow, clamp(0.1 + 0.5 * hk * hk + 0.4 * thin + 0.14 * (1.0 - nv) + 0.5 * (r1.x + r2.y) * hk + 0.5 * shal, 0.0, 1.0)) * (amb * 0.95 + sunHere * (0.24 + 0.62 * sunN));
    float through = pow(clamp(dot(Vw, -normalize(uSun + N * 0.35)), 0.0, 1.0), 2.2);
    vec3 glow = uGlow * uSunE * sunK * (0.09 * hk + 0.72 * thin) * (0.34 + 1.25 * through) * (0.8 + 1.1 * dr.y);
    body += glow * (1.0 - 0.45 * shade);
    body *= 1.0 - 0.45 * shade * (1.0 - thin);
    // over the shallows the sand shows, with the sun's net dancing on it
    if (shal > 0.01) {
      float c1 = texture(uNoise, f * 0.11 + uTime * vec2(0.012, 0.009) + r2 * 0.05).a, c2 = texture(uNoise, f * 0.13 - uTime * vec2(0.01, 0.013) + r3 * 0.04).a, net = pow(min(c1, c2) * 1.45, 3.0);
      vec3 bed = uSand * mix(uShallow * 1.6, vec3(1.0), shal * shal) * (amb + sunHere * (0.5 + 1.6 * net * k3));
      body = mix(body, bed, shal * shal * 0.8 * nv);
    }
    vec3 c = mix(body, sky, fres);
    // the sun's glitter: a broad sheen of a million facets, and the few that catch it whole
    vec3 Hh = normalize(Vw + uSun);
    float nh = max(0.0, dot(n, Hh)), rough = mix(260.0, 60.0, clamp(dist / 320.0, 0.0, 1.0)), spark = texture(uNoise, f * 0.47 + uTime * 0.03).b;
    c += uSunE * min((pow(nh, rough) * 3.6 + pow(nh, rough * 7.0) * 24.0 * smoothstep(0.42, 0.7, spark)) * (1.0 - amt * 0.8), 34.0) * sunK * (1.0 - shade);
    // the foam: its lace thins as there's less of it, a net of bubbles close to; whitewater stands up in heaps, each lit
    // on its sunny side and dark in its creases
    float l = mix(lace(f * vec2(1.0, 0.72) + r1 * 1.5), 0.62, smoothstep(60.0, 260.0, dist)), k = smoothstep(1.0 - amt, 1.32 - amt * 0.85, l + 0.18 * amt);
    float bub = texture(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * f * 4.3 + r3 * 0.5).a * 0.6 + texture(uNoise, f * 2.3 + r2 * 0.4).b * 0.5;
    k *= 1.0 - 0.45 * k4 * (1.0 - white) * (1.0 - amt * 0.5) * smoothstep(0.5, 0.2, bub);
    k = max(k, white * smoothstep(0.12, 0.62, l + white * 0.55));
    vec2 s1 = texture(uNoise, f * 0.15 + r2 * 0.3).rg - 0.5, s2 = texture(uNoise, f * 0.47 + r3 * 0.2).rg - 0.5, s3 = texture(uNoise, f * 1.4).rg - 0.5;
    vec2 sl = s1 * (0.5 + 0.9 * white) + s2 * 0.8 * k3 + s3 * 0.6 * k4;
    vec3 fn = normalize(N - T * sl.x * 1.5 - Bt * sl.y * 1.5);
    float deepIn = texture(uNoise, f * 0.15 + r2 * 0.3).b * 0.6 + texture(uNoise, f * 0.47 + 0.2).b * 0.4 * k3 + 0.2 * (1.0 - k3), ao = mix(1.0, 0.5 + 0.75 * smoothstep(0.28, 0.62, deepIn), 0.4 + 0.6 * white);
    float fd = dot(fn, uSun), fl = max(0.0, fd * 0.78 + 0.22);
    vec3 fc = uFoamCol * (amb * ao + sunHere * fl * mix(0.8, 1.0, ao)) + uFoamCol * uShallow * sunHere * 0.34 * max(0.0, 0.6 - fd) * (1.0 - 0.4 * white);
    fc = mix(fc, fc * (uShallow * 0.9 + 0.35), 0.35 * (1.0 - white) + 0.25 * shade);
    c = mix(c, fc, clamp(k, 0.0, 1.0) * (0.74 + 0.26 * white));
    // (the glow of stirred water at night)
    c += uBio * uGlow * (stir * 0.4 + k * (0.06 + 0.3 * (1.0 - ao)) + 0.16 * thin * hk) * (0.1 + 1.2 * spark * deepIn * 1.6);
    // and the air between
    float fog = smoothstep(uSee.x, uSee.y, dist);
    vec3 hz = mix(uFogC, textureLod(uSky, normalize(vec3(-Vw.x, 0.03, -Vw.z)), 3.0).rgb, 0.7);
    return clamp(mix(c, hz, fog), 0.0, 60.0);
  }`;

export function createWater({ spot, tier = 2, shoreZ = 400 }) {
  const look = spot.look, dir = spot.dir, group = new THREE.Group();
  group.name = "surfing-water";
  const col = (h) => ({ value: new THREE.Color(h) }), four = () => ({ value: Array.from({ length: BODIES }, () => new THREE.Vector4(0, -99, 0, 0)) });
  const S = {
    uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uSky: { value: null }, uProbe: { value: new THREE.Vector3() }, uEnv: { value: 0.85 },
    uSun: { value: new THREE.Vector3(...look.sun).normalize() }, uSunE: col("#ffffff"), uHemiA: col("#ffffff"), uHemiB: col("#ffffff"), uFogC: col("#ffffff"), uSee: { value: new THREE.Vector2(200, 3000) },
    uDeep: col(look.deep), uShallow: col(look.shallow), uGlow: col(look.glow), uFoamCol: col(look.foam), uSand: col(look.sand),
    uChop: { value: look.wind ?? 0.5 }, uShoreZ: { value: shoreZ }, uBio: { value: look.bio ?? 0 }, uNightK: { value: look.night ?? 0 },
    uAt3: four(), uUp3: four(), uNose3: four(), uCol3: { value: Array.from({ length: BODIES }, () => new THREE.Color("#9aa")) },
  };
  const tab = new THREE.DataTexture(waveTable(), SV, SS, THREE.RGBAFormat, THREE.FloatType);
  tab.minFilter = tab.magFilter = THREE.NearestFilter;
  tab.needsUpdate = true;

  // --- a wave: a grid over (how far behind the breaking point, across the section), bent into its shape by the shader
  const us = [];
  const run = (a, b, d) => {
    for (let u = a; u < b - 1e-6; u += d) us.push(u);
  };
  const fine = tier >= 3 ? 0.42 : tier === 2 ? 0.6 : 0.95;
  run(-192, -72, 12);
  run(-72, -24, 3);
  run(-24, -8, 1.4);
  run(-8, 14, fine);
  run(14, 46, fine * 1.8);
  run(46, 90, 5);
  run(90, 260, 14);
  us.push(260);
  const vs = [];
  for (let v = 0; v <= 13 + 1e-6; v += v < 3 ? 0.25 : v < 11.8 ? (tier >= 2 ? 0.1 : 0.15) : 0.2) vs.push(Math.min(13, v));
  if (vs.at(-1) < 13) vs.push(13);
  const NU = us.length, NVV = vs.length, uv = new Float32Array(NU * NVV * 3), idx = [];
  us.forEach((u, i) => vs.forEach((v, j) => uv.set([u, v, 0], (i * NVV + j) * 3)));
  for (let i = 0; i < NU - 1; i++)
    for (let j = 0; j < NVV - 1; j++) {
      const a = i * NVV + j, b = a + NVV;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(uv, 3));
  geo.setIndex(idx);
  const waveMat = () =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide, alphaToCoverage: tier >= 2, // (the torn edge of the lip, smooth)
      uniforms: { ...S, uTab: { value: tab }, uW0: { value: new THREE.Vector4() }, uW1: { value: new THREE.Vector4() }, uAt: { value: new THREE.Vector4() } },
      vertexShader: `${WAVE_GLSL}
        uniform sampler2D uNoise;
        uniform float uTime, uChop;
        uniform vec4 uAt; // (the breaking point's x along the shore, the crest line's z, dir, how fast it comes)
        varying vec3 vP, vN;
        varying vec4 vS; // (q, v, stage, shade)
        varying vec4 vF; // (the water's own coordinate x, z; height share; H)
        ${SWELL}
        vec3 at(float q, float v) {
          vec4 w = waveAt(q, v);
          return vec3(uAt.z * (uAt.x - q), w.y, uAt.y + w.x);
        }
        void main() {
          float L = uW0.w, q = position.x * (position.x > 46.0 || position.x < 0.0 ? L : 1.0), v = position.y;
          if (position.x > 0.0) q = position.x <= 46.0 ? position.x * max(L, (5.0 + uW0.z + 8.0) * L / 34.0) : (46.0 * max(1.0, (13.0 + uW0.z) / 34.0) + (position.x - 46.0)) * L;
          float st = wStage(q), H = wHeight(q);
          vec4 w = waveAt(q, v);
          vec3 p = vec3(uAt.z * (uAt.x - q), w.y, uAt.y + w.x);
          float ev = 0.07, eq = 0.35;
          vec3 dv = at(q, min(13.0, v + ev)) - at(q, max(0.0, v - ev)), dq = at(q - eq, v) - at(q + eq, v);
          vec3 n = normalize(cross(dv, dq)) * uAt.z;
          // whitewater boils
          float wild = smoothstep(4.3, 5.4, st) * smoothstep(3.4, 4.6, v) * (1.0 - smoothstep(10.6, 11.8, v)) + 0.35 * smoothstep(2.2, 3.4, st) * smoothstep(4.6, 5.6, v) * (1.0 - smoothstep(6.0, 6.8, v));
          if (wild > 0.01) {
            vec2 c = vec2(p.x * 0.055, (w.z - uTime * uAt.w * 1.3) * 0.06);
            float b = textureLod(uNoise, c, 1.0).b * 0.7 + textureLod(uNoise, c * 2.9 + 0.3, 1.0).b * 0.42 + (textureLod(uNoise, c * 6.7 - uTime * 0.02, 0.0).b - 0.5) * 0.3 - 0.42;
            p += n * b * wild * min(1.9, H) * 1.05;
          }
          // the falling lip's edge is ragged
          float edge = smoothstep(2.2, 3.2, st) * smoothstep(5.1, 6.0, v) * (1.0 - smoothstep(6.0, 7.0, v));
          if (edge > 0.01) {
            float b = textureLod(uNoise, vec2(p.x * 0.09 + 0.2, uTime * 0.05), 0.0).b + 0.5 * textureLod(uNoise, vec2(p.x * 0.31, uTime * 0.11), 0.0).b - 0.75;
            p += vec3(0.0, -1.0, 0.25) * b * edge * H * 0.42;
          }
          float flat_ = 1.0 - clamp(w.y / max(0.4, H), 0.0, 1.0);
          p.y += swellAt(p.xz) * (0.3 + 0.7 * flat_);
          vP = p;
          vN = n;
          vS = vec4(q, v, st, w.w);
          float along = uAt.y + 9.0 * H - w.z; // (the flat in front keeps the open sea's own coordinate; up the face it's the water that has been drawn up)
          vF = vec4(p.x, mix(p.z, along, smoothstep(2.2, 4.0, v)), clamp(w.y / max(0.3, H), 0.0, 1.0), H);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying vec3 vP, vN;
        varying vec4 vS, vF;
        uniform vec4 uW0;
        ${FRAG}
        void main() {
          vec3 N = normalize(vN);
          vec3 E = cameraPosition - vP;
          if (dot(N, E) < 0.0) N = -N;
          float q = vS.x, v = vS.y, st = vS.z, L = uW0.w, end = (5.0 + uW0.z) * L, H = vF.w;
          float big = smoothstep(0.35, 1.0, H);
          // the lip's edge breaks up into threads and drops as it falls
          float fr = smoothstep(0.62, 0.0, abs(v - 6.0)) * smoothstep(2.25, 3.1, st) * (1.0 - smoothstep(5.2, 5.8, st)), cut = 1.0;
          if (fr > 0.02) {
            vec2 e = vec2(vP.x, vP.y * 0.4 + uTime * 0.9); e.x += (texture(uNoise, e * 0.13).r - 0.5) * 0.8;
            float fn = texture(uNoise, e * vec2(0.09, 0.05)).b * 0.42 + texture(uNoise, e * vec2(0.37, 0.12) + 0.3).b * 0.3 + texture(uNoise, e * vec2(1.3, 0.3) + 0.6).b * 0.2 + texture(uNoise, e * vec2(3.7, 1.1)).b * 0.14, x = 0.06 + 1.12 * fn - fr;
            cut = clamp(x / max(fwidth(x), 0.004) + 0.5, 0.0, 1.0);
            if (cut < 0.04) discard;
          }
          // the foam: the lip as it feathers and throws, the curtain, the whitewater, what it leaves behind it
          float lip = smoothstep(1.86, 2.5, st) * smoothstep(4.0, 5.0, v) * (1.0 - smoothstep(6.2, 7.2, v));
          float ww = smoothstep(4.35, 5.5, st) * smoothstep(2.6, 4.3, v) * (1.0 - smoothstep(11.0, 12.2, v));
          float trail = smoothstep(-1.0, 5.0 * L, q) * (1.0 - smoothstep(3.0, 4.4, v)) * exp(-max(0.0, q - end) / (70.0 * L)) * (0.28 + 0.5 * smoothstep(0.6, 3.8, v));
          float front = smoothstep(end + 2.0 * L, end + 10.0 * L, q) * smoothstep(10.5, 11.6, v) * (1.0 - smoothstep(11.8, 13.0, v)) * 0.6;
          float splash = smoothstep(3.3, 4.0, st) * smoothstep(10.2, 11.1, v) * (1.0 - smoothstep(11.5, 12.4, v)) * 0.75;
          // streaks of old foam drawn up the wall near the curl
          float streak = smoothstep(-20.0 * L, 0.0, q) * smoothstep(12.0, 9.5, v) * smoothstep(4.2, 5.2, v) * smoothstep(0.52, 0.74, texture(uNoise, vec2(vF.x * 0.075, vF.y * 0.011)).b) * 0.5;
          float amt = clamp(max(max(lip * 0.8, trail), max(front, splash)) + streak + ww, 0.0, 1.0) * big;
          float fall = texture(uNoise, vec2(vF.x * 0.13, vF.y * 0.016 - uTime * 0.05)).b;
          lip *= mix(1.0, smoothstep(0.28, 0.66, fall) + 0.25, smoothstep(5.0, 5.8, v) * (1.0 - ww));
          float white = clamp(ww + lip * smoothstep(2.6, 3.4, st) * 0.7 * smoothstep(5.2, 6.0, v), 0.0, 1.0) * big;
          float thin = big * clamp(smoothstep(0.5, 1.0, vF.z) * smoothstep(0.7, 2.0, st) * 0.62 + smoothstep(2.3, 3.2, st) * smoothstep(4.6, 5.4, v) * (1.0 - smoothstep(7.4, 8.4, v)) * 0.75, 0.0, 1.0) * (1.0 - ww);
          vec3 c = waterAt(vP, N, vF.xy, amt, white, vS.w, thin, vF.z * big, clamp(lip + ww, 0.0, 1.0), smoothstep(70.0, 6.0, uShoreZ - vP.z) * (1.0 - vF.z));
          gl_FragColor = vec4(c, cut);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  const waves = Array.from({ length: MAX_W }, (_, i) => {
    const m = new THREE.Mesh(geo, waveMat());
    m.name = `surfing-wave-${i}`;
    m.frustumCulled = false;
    m.visible = false;
    group.add(m);
    return m;
  });

  // --- the open sea: a plane round the camera, finer near it, with the waves cut out of it
  const px = [], ring = tier >= 2 ? [0, 3, 6, 9, 13, 18, 24, 32, 44, 60, 84, 120, 180, 280, 460, 800, 1500, 3200] : [0, 5, 10, 17, 27, 42, 66, 110, 190, 360, 800, 1700, 3200];
  for (let i = ring.length - 1; i > 0; i--) px.push(-ring[i]);
  px.push(...ring);
  const pn = px.length, pp = new Float32Array(pn * pn * 3), pi = [];
  px.forEach((z, j) => px.forEach((x, i) => pp.set([x, 0, z], (j * pn + i) * 3)));
  for (let j = 0; j < pn - 1; j++) for (let i = 0; i < pn - 1; i++) pi.push(j * pn + i, (j + 1) * pn + i, j * pn + i + 1, j * pn + i + 1, (j + 1) * pn + i, (j + 1) * pn + i + 1);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute("position", new THREE.BufferAttribute(pp, 3));
  pg.setIndex(pi);
  const holes = { uH0: { value: Array.from({ length: MAX_W }, () => new THREE.Vector4()) }, uH1: { value: Array.from({ length: MAX_W }, () => new THREE.Vector4()) }, uC: { value: new THREE.Vector2() } };
  const plane = new THREE.Mesh(
    pg,
    new THREE.ShaderMaterial({
      uniforms: { ...S, ...holes },
      vertexShader: `uniform vec2 uC; uniform float uTime, uChop; varying vec3 vP; varying vec3 vN;
        ${SWELL}
        void main() {
          vec3 p = vec3(position.x + uC.x, 0.0, position.z + uC.y);
          float far = max(abs(position.x), abs(position.z)), k = 1.0 - smoothstep(60.0, 260.0, far);
          p.y = swellAt(p.xz) * k - 0.02;
          float e = 0.6;
          vN = normalize(vec3(-(swellAt(p.xz + vec2(e, 0.0)) - swellAt(p.xz - vec2(e, 0.0))) * k, 2.0 * e, -(swellAt(p.xz + vec2(0.0, e)) - swellAt(p.xz - vec2(0.0, e))) * k));
          vP = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `varying vec3 vP; varying vec3 vN;
        uniform vec4 uH0[${MAX_W}]; // (each wave: the breaking point's x, the crest's z, H, L)
        uniform vec4 uH1[${MAX_W}]; // (its age, life, tube, dir)
        ${FRAG}
        float sm2(float a, float b, float x) { return smoothstep(a, b, x); }
        void main() {
          float wash = 0.0;
          for (int i = 0; i < ${MAX_W}; i++) {
            vec4 a = uH0[i], b = uH1[i];
            if (a.z <= 0.0) continue;
            float L = a.w, q = a.x - vP.x * b.w, end = (5.0 + b.z) * L + 6.0 * L;
            float H = a.z * (0.34 + 0.66 * sm2(-78.0 * L, -12.0 * L, q)) * (q > end ? 0.35 + 0.65 * exp(-(q - end) / (48.0 * L)) : 1.0) * sm2(-190.0 * L, -120.0 * L, q) * (1.0 - sm2(end + 90.0 * L, end + 170.0 * L, q)) * (0.25 + 0.75 * sm2(-14.0, -1.0, b.x)) * (1.0 - sm2(b.y, b.y + ${(TRAIN.fade + 5).toFixed(1)}, b.x));
            float bend = q > 0.0 ? 1.6 * L * sm2(0.0, 60.0 * L, q) : -5.0 * L * sm2(0.0, 120.0 * L, -q);
            float z = vP.z - a.y - bend;
            if (abs(z) < 8.85 * H) discard;
            // the old foam a wave leaves behind it
            float back = -z - 8.85 * H;
            if (back > 0.0 && q > 0.0) wash = max(wash, 0.5 * sm2(0.0, 9.0 * L, q) * exp(-back / (26.0 * L)) * exp(-max(0.0, q - end) / (80.0 * L)) * step(0.0, b.x) * (1.0 - sm2(b.y, b.y + 6.0, b.x)));
          }
          // the shallows and the swash at the beach
          float s = uShoreZ - vP.z + 2.2 * sin(uTime * 0.45 + vP.x * 0.03) + 5.0 * (texture(uNoise, vec2(vP.x * 0.006, uTime * 0.004)).b - 0.5);
          wash = max(wash, smoothstep(26.0, 0.0, s) * 0.85);
          float shal = smoothstep(96.0, 2.0, s);
          vec3 c = waterAt(vP, normalize(vN), vP.xz, wash, 0.0, 0.0, 0.0, 0.0, wash * 0.4, shal);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  plane.name = "surfing-sea";
  plane.frustumCulled = false;
  group.add(plane);

  /** The light it stands in: light (engine/cinema.js), sky: the picture of the spot it mirrors, taken from probe; fog: the scene's. */
  function lit(light, sky, probe, fog) {
    const M = light.mood;
    S.uSun.value.copy(light.dir);
    S.uSunE.value.copy(light.key.color).multiplyScalar(light.key.intensity / Math.PI);
    S.uHemiA.value.copy(light.hemi.color).multiplyScalar(light.hemi.intensity / Math.PI);
    S.uHemiB.value.copy(light.hemi.groundColor).multiplyScalar(light.hemi.intensity / Math.PI);
    S.uEnv.value = M.env;
    S.uSky.value = sky;
    S.uProbe.value.copy(probe);
    S.uFogC.value.copy(fog.color);
    S.uSee.value.set(fog.near, fog.far);
  }
  /** Who's on it: [{ at, up, tall, nose, half, color, k }], the nearest first. */
  function bodies(list) {
    for (let i = 0; i < BODIES; i++) {
      const b = list[i], A = S.uAt3.value[i];
      if (!b) { A.w = 0; continue; }
      A.set(b.at.x, b.at.y, b.at.z, b.k ?? 1);
      S.uUp3.value[i].set(b.up.x, b.up.y, b.up.z, b.tall);
      S.uNose3.value[i].set(b.nose.x, b.nose.y, b.nose.z, b.half);
      S.uCol3.value[i].copy(b.color);
    }
  }
  function update(train, t, cam, clock = 0) {
    S.uTime.value = clock % 3600;
    const on = train ? train.on(t).slice(-MAX_W) : [];
    for (let i = 0; i < MAX_W; i++) {
      const w = on[i], m = waves[i];
      m.visible = Boolean(w);
      const h0 = holes.uH0.value[i], h1 = holes.uH1.value[i];
      if (!w) {
        h0.set(0, 0, 0, 1);
        continue;
      }
      const a = t - w.at, u = m.material.uniforms, xb = breakAt(w, a), zc = crestZ(w, a);
      u.uW0.value.set(xb, w.H, w.tube, w.len);
      u.uW1.value.set(a, w.life, 0, 0);
      u.uAt.value.set(xb, zc, dir, w.c);
      h0.set(xb, zc, w.H, w.len);
      h1.set(a, w.life, w.tube, dir);
    }
    holes.uC.value.set(Math.round(cam.position.x / 3) * 3, Math.round(cam.position.z / 3) * 3);
  }
  return {
    group,
    lit,
    bodies,
    update,
    uniforms: S,
    dispose() {
      group.removeFromParent();
      geo.dispose();
      pg.dispose();
      tab.dispose();
      plane.material.dispose();
      for (const m of waves) m.material.dispose();
    },
  };
}
export { bendAt, heightAt, tubeEnd };
