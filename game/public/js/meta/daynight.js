// Day and night on the player's own clock (UNIVERSE.md §4 "The sky and space"): the sun rises
// and sets in real time where the player is (sun.js: their device's clock, their time zone's city),
// and everything the sky lights follows it: the sky dome (a deep synthwave night with turning
// stars and a milky band; dawn and dusk with the striped synthwave sun low on the horizon; a bright
// lilac-blue day; black space with a thin glowing limb as you fly up), the hemisphere, the key light
// (the sun by day, the moon by night, its shadows on the islands), the fill and the magenta back
// rim, the fog, the exposure and the bloom. One full 24 h day, never sped up (except ?daySpeed for
// a look).
//
//   const dn = createDayNight({ scene, camera, eng, sky, lights: { hemi, key, fill, sunBack, keyOff, frame } });
//   dn.update(dt, t)   every frame, before the key light snaps to you
//   dn.state           { sunDir, alt, day, night, twilight, space, horizon, … } for the mountains, the moon, the sea
//
// For looking at other hours: ?hour=6.5 pins the local hour (?date=2026-06-21 the day, ?daySpeed=600 runs the
// clock 600× from there, ?lat=…&lon=… a place); in the console or a test, meta.daynight.setClock({ hour, date,
// speed, lat, lon }) and setClock(null) for the real clock again.
import * as THREE from "three";
import { SUN_DIR } from "./sky.js";
import { VIEW } from "./view.js";
import { COMPASS, devicePlace, lightOf, localMidnight, solarPosition, sunTimes, sunVector } from "./sun.js";
import { smooth } from "../helpers.js";

const RAD = Math.PI / 180;
const SHOW_ALT = -14; // (how low the sun is while the New Year fireworks are on, in degrees: full night)
const C = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);

// --- the look, keyed by the sun's altitude (degrees); between keys it eases --------------------------------
// zen/hor/horSun/ground: the sky dome; fog + density; hemi sky/ground + intensity; key colour + intensity;
// fill and back intensities; exposure; bloom; stars.
const KEYS = [
  { a: -90, zen: C("#020407"), hor: C("#08141c"), horSun: C("#0e1a22"), ground: C("#060d12"), fog: C("#08121a"), dens: 0.0034, hs: C("#5f7cb4"), hg: C("#14201c"), hi: 0.5, key: C("#a6b6ff"), ki: 0.85, fi: 0.28, bi: 0.32, exp: 1.0, bloom: 0.85, stars: 1 },
  { a: -16, zen: C("#03050a"), hor: C("#0c1c26"), horSun: C("#16242c"), ground: C("#081018"), fog: C("#0c1820"), dens: 0.0034, hs: C("#5f7cb4"), hg: C("#14201c"), hi: 0.52, key: C("#a6b6ff"), ki: 0.85, fi: 0.28, bi: 0.34, exp: 1.0, bloom: 0.85, stars: 1 },
  { a: -8, zen: C("#060c22"), hor: C("#1d3050"), horSun: C("#7a3a3a"), ground: C("#101a2c"), fog: C("#1a2440"), dens: 0.0033, hs: C("#7a8ed0"), hg: C("#1e2a2a"), hi: 0.66, key: C("#b4b8ff"), ki: 0.6, fi: 0.32, bi: 0.45, exp: 1.0, bloom: 0.85, stars: 0.8 },
  { a: -3, zen: C("#16205a"), hor: C("#a0464a"), horSun: C("#ff6a42"), ground: C("#2a3048"), fog: C("#5a3048"), dens: 0.003, hs: C("#c89ab0"), hg: C("#2e2a3a"), hi: 0.82, key: C("#ff8a62"), ki: 0.35, fi: 0.4, bi: 0.6, exp: 1.0, bloom: 0.82, stars: 0.32 },
  { a: 1.5, zen: C("#2a3a86"), hor: C("#ff8466"), horSun: C("#ffb05a"), ground: C("#5a5a78"), fog: C("#9a6a6a"), dens: 0.0028, hs: C("#ffc8b0"), hg: C("#3e3444"), hi: 1.0, key: C("#ff9a5e"), ki: 1.5, fi: 0.45, bi: 0.7, exp: 1.0, bloom: 0.8, stars: 0.06 },
  { a: 8, zen: C("#3550c8"), hor: C("#ffc6a6"), horSun: C("#ffd89a"), ground: C("#7a7a96"), fog: C("#c0a8a8"), dens: 0.0025, hs: C("#ffe6d8"), hg: C("#4a4458"), hi: 1.25, key: C("#ffd2a4"), ki: 2.6, fi: 0.5, bi: 0.45, exp: 1.0, bloom: 0.66, stars: 0 },
  { a: 22, zen: C("#2f5ce6"), hor: C("#c4c8ff"), horSun: C("#ecdcff"), ground: C("#8a9ac8"), fog: C("#aeb2e8"), dens: 0.0022, hs: C("#e2eaff"), hg: C("#56634f"), hi: 1.5, key: C("#fff1de"), ki: 3.3, fi: 0.55, bi: 0.28, exp: 0.98, bloom: 0.55, stars: 0 },
  { a: 90, zen: C("#2552e0"), hor: C("#b0c6ff"), horSun: C("#e0e8ff"), ground: C("#8aa0d0"), fog: C("#a6b8ec"), dens: 0.0021, hs: C("#e8eeff"), hg: C("#56634f"), hi: 1.6, key: C("#fff6ea"), ki: 3.5, fi: 0.55, bi: 0.22, exp: 0.97, bloom: 0.52, stars: 0 },
];
const COLORS = ["zen", "hor", "horSun", "ground", "fog", "hs", "hg", "key"];
const NUMS = ["dens", "hi", "ki", "fi", "bi", "exp", "bloom", "stars"];
const SPACE = { zen: C("#000002"), hor: C("#05020c"), limbDay: C("#5a86ff", 1.4), limbNight: C("#2a1050", 1.2) };

const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // on the far plane
  }`;
const skyFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  uniform vec3 uZen, uHor, uHorSun, uGround;
  uniform vec3 uSunCol, uGlowCol;
  uniform float uSunR, uStripes, uGlow, uStars, uSpace, uLimb, uTwinkle;
  uniform vec3 uLimbCol;
  uniform mat3 uStarRot;
  uniform vec3 uMoon;
  uniform float uMoonGlow;
  uniform vec4 uCover; // the weather (weather/index.js): x its cloud sheet's cover 0..1, y how dark, z its drift (s), w a lightning flash
  uniform vec3 uCoverCol;
  uniform float uRainbow; // after rain, with the sun out: the bow's strength
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float stars(vec3 s, float scale, float thresh, float tw) {
    vec2 sp = vec2(atan(s.z, s.x + 1e-6) * scale, asin(clamp(s.y, -1.0, 1.0)) * scale);
    vec2 cell = floor(sp);
    float h = hash(cell);
    vec2 f = fract(sp) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
    float st = step(thresh, h) * smoothstep(0.1, 0.0, length(f)) * (0.35 + 0.65 * hash(cell + 1.3));
    return st * (1.0 - tw + tw * (0.55 + 0.45 * sin(uTime * (1.0 + h * 3.0) + h * 40.0)));
  }
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    // the gradient: the horizon (warmer toward the sun) up to the zenith; under the horizon, the ground's haze
    // (every pow/normalize here is guarded: one NaN pixel and the bloom spreads it over the screen)
    vec2 dh = d.xz / max(length(d.xz), 1e-4), sh = uSun.xz / max(length(uSun.xz), 1e-4);
    float ss = clamp(0.5 + 0.5 * dot(dh, sh), 0.0, 1.0);
    float sunSide = ss * ss * ss;
    vec3 hor = mix(uHor, uHorSun, sunSide);
    float up = sqrt(clamp(y, 0.0, 1.0));
    vec3 col = mix(hor, uZen, smoothstep(0.0, 0.85, up));
    col = mix(col, uGround, smoothstep(0.0, -0.12, y));
    // space: the air thins to black above a thin bright limb that sinks as you rise
    float above = smoothstep(uLimb - 0.02, uLimb + 0.22, y);
    vec3 spaceCol = mix(uLimbCol * (0.35 + 0.65 * smoothstep(0.35, 0.0, abs(y - uLimb) * 6.0)), vec3(0.0, 0.0, 0.004), above);
    spaceCol = mix(vec3(0.004, 0.003, 0.012), spaceCol, smoothstep(uLimb - 0.12, uLimb, y));
    col = mix(col, spaceCol, uSpace);
    // stars, turning with the sky: a sparse bright layer, a dense faint one, a faint milky band
    vec3 s = uStarRot * d;
    float vis = uStars * smoothstep(-0.02, 0.1, y - uLimb * uSpace);
    float st = stars(s, 90.0, 0.982, uTwinkle) * 2.4 + stars(s * vec3(1.0, 1.0, 1.0), 260.0, 0.94, uTwinkle * 0.5) * 0.55;
    float bd = dot(s, vec3(0.3487, 0.1993, 0.9168)) * 4.2;
    float band = exp(-bd * bd);
    vec3 milky = vec3(0.32, 0.22, 0.55) * band * (0.45 + 0.6 * vnoise(s.xz * 13.0 + s.y * vec2(7.0, 11.0))) * 0.09; // (smooth clouds of it: never squares)
    col += (vec3(0.86, 0.9, 1.0) * st + milky) * vis;
    // the sun: a disc, gold to magenta top to bottom and cut by widening stripes when it's low (the synthwave
    // sun), white-gold and smaller up high; its glow on the haze
    float sd = acos(clamp(dot(d, uSun), -1.0, 1.0));
    float r = uSunR;
    if (sd < r) {
      vec3 cx = cross(uSun, vec3(0.0, 1.0, 0.0));
      vec3 n = length(cx) > 1e-4 ? normalize(cx) : vec3(1.0, 0.0, 0.0); // a sun straight overhead has no "up"
      vec3 upv = normalize(cross(n, uSun));
      float v = dot(d - uSun, upv) / r; // -1 bottom .. 1 top
      vec3 low = mix(vec3(1.25, 0.08, 0.62), vec3(1.45, 0.95, 0.12), smoothstep(-0.9, 0.85, v));
      vec3 sc = mix(low, uSunCol, 1.0 - uStripes);
      float band = fract(v * 5.0 + uTime * 0.05);
      float gap = smoothstep(0.6, -0.7, v) * 0.78;
      float cut = v < 0.5 ? step(band, gap) * uStripes : 0.0;
      float edge = smoothstep(r, r - 0.006, sd);
      float horizonCut = mix(smoothstep(-0.03, 0.01, y), 1.0, uSpace);
      col = mix(col, sc, edge * (1.0 - cut) * horizonCut);
    }
    col += uGlowCol * (exp(-sd * 5.0) * 0.18 + exp(-sd * 22.0) * 0.5 * (1.0 - uStripes)) * uGlow * mix(smoothstep(-0.08, 0.1, y), 1.0, uSpace);
    // the moon's halo on the night haze (SendRH's acid green)
    float md = acos(clamp(dot(d, uMoon), -1.0, 1.0));
    col += vec3(0.6, 0.86, 0.2) * exp(-md * 7.0) * uMoonGlow;
    // after rain: a rainbow 42° round the point opposite the sun, red outside, violet inside
    if (uRainbow > 0.001) {
      float ra = acos(clamp(dot(d, -uSun), -1.0, 1.0));
      float b = (ra - 0.705) / 0.035;
      if (abs(b) < 1.0) {
        vec3 rb = clamp(vec3(1.4 - abs(b - 0.7) * 2.2, 1.4 - abs(b) * 2.2, 1.4 - abs(b + 0.7) * 2.2), 0.0, 1.0);
        col += rb * (1.0 - b * b) * uRainbow * 0.32 * smoothstep(-0.01, 0.08, y) * (1.0 - uSpace);
      }
    }
    // the weather's cloud sheet: soft cloud drifting over the whole sky, grey to storm-dark, over the sun and the stars
    if (uCover.x > 0.001) {
      vec2 pl = d.xz / max(y + 0.12, 0.04) * 1.6 + vec2(uCover.z * 0.012, uCover.z * 0.005);
      float n = vnoise(pl) * 0.5 + vnoise(pl * 2.03 + 3.7) * 0.3 + vnoise(pl * 4.1 + 7.1) * 0.2;
      n = mix(n, 0.62, smoothstep(0.22, 0.0, y)); // (toward the horizon it's one haze: no fine noise to shimmer)
      float dens = smoothstep(1.0 - uCover.x * 1.1, 1.25 - uCover.x * 0.6, n + uCover.x * 0.35) * smoothstep(-0.1, 0.03, y) * (1.0 - uSpace);
      vec3 cc = uCoverCol * (0.72 + 0.4 * n) * (1.0 + uCover.w * 3.0);
      col = mix(col, cc, dens);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

/**
 * @param o.sky     sky.js buildSky()'s { sky, sea, mountains }: its dome and wireframe ring step aside for these
 * @param o.lights  { hemi, key, fill, sunBack, keyOff, frame: { dir, right, up } } from world.js
 * @param o.moon    () => the moon's centre (a Vector3), for the night's key light and halo
 */
export function createDayNight({ scene, camera, eng, sky, lights, moon = () => null, groundAt = () => 0 }) {
  const params = new URLSearchParams(location.search);
  const place = devicePlace();
  const num = (k) => (params.has(k) && params.get(k) !== "" && Number.isFinite(Number(params.get(k))) ? Number(params.get(k)) : null);
  // the clock: the real one, or a pinned/sped-up one for a look
  const clock = { hour: num("hour"), date: params.get("date"), speed: num("daySpeed") ?? 1, lat: num("lat"), lon: num("lon"), t0: performance.now(), real0: Date.now() };
  function nowMs() {
    if (clock.hour == null && clock.speed === 1 && !clock.date) return Date.now();
    let base = clock.real0;
    if (clock.hour != null || clock.date) {
      const d = clock.date ? new Date(`${clock.date}T00:00:00`) : new Date(clock.real0);
      const day = Number.isNaN(d.getTime()) ? localMidnight(clock.real0) : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      base = day + (clock.hour != null ? clock.hour * 3_600_000 : clock.real0 - localMidnight(clock.real0));
    }
    return base + (performance.now() - clock.t0) * (clock.hour != null ? clock.speed - (clock.speed === 1 ? 1 : 0) : clock.speed);
  }
  const lat = () => clock.lat ?? place.lat;
  const lon = () => clock.lon ?? place.lon;

  // --- the dome -------------------------------------------------------------------------------------
  const U = {
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uZen: { value: new THREE.Color() },
    uHor: { value: new THREE.Color() },
    uHorSun: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSunCol: { value: new THREE.Color(6, 5.2, 4.2) },
    uGlowCol: { value: new THREE.Color() },
    uSunR: { value: 0.2 },
    uStripes: { value: 1 },
    uGlow: { value: 1 },
    uStars: { value: 1 },
    uSpace: { value: 0 },
    uLimb: { value: 0 },
    uLimbCol: { value: new THREE.Color() },
    uTwinkle: { value: 1 },
    uStarRot: { value: new THREE.Matrix3() },
    uMoon: { value: new THREE.Vector3(0, 1, 0) },
    uMoonGlow: { value: 0 },
    uCover: { value: new THREE.Vector4(0, 0, 0, 0) },
    uCoverCol: { value: new THREE.Color(0.6, 0.62, 0.66) },
    uRainbow: { value: 0 },
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.ShaderMaterial({ uniforms: U, vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false }));
  dome.name = "sky-day";
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  if (sky?.sky) sky.sky.visible = false; // the old fixed night dome steps aside
  // the far plane: the moon and the far ranges are kilometres off, and space looks down on the whole world
  if (camera.far < 12000) {
    camera.far = 12000; // (the giants past the border: terrain.js LAYERS)
    camera.updateProjectionMatrix();
  }
  const fog = lights.fog ?? scene.fog; // the air's fog (the sea swaps in its own under the water: this one is still ours)

  // --- the state everything else reads ------------------------------------------------------------------
  const st = {
    ms: 0,
    alt: 0,
    az: 0,
    sunDir: new THREE.Vector3(0, 1, 0),
    keyDir: new THREE.Vector3(0, 1, 0),
    keyCol: new THREE.Color(),
    skyAmb: new THREE.Color(),
    groundAmb: new THREE.Color(),
    horizon: new THREE.Color(),
    zenith: new THREE.Color(),
    day: 1,
    night: 0,
    twilight: 0,
    space: 0,
    height: 0,
    place,
  };
  const cur = Object.fromEntries([...COLORS.map((k) => [k, new THREE.Color()]), ...NUMS.map((k) => [k, 0])]);
  function sample(a) {
    let i = 0;
    while (i < KEYS.length - 2 && a > KEYS[i + 1].a) i++;
    const A = KEYS[i], B = KEYS[i + 1];
    const k = smooth(0, 1, (a - A.a) / (B.a - A.a));
    for (const c of COLORS) cur[c].copy(A[c]).lerp(B[c], k);
    for (const n of NUMS) cur[n] = A[n] + (B[n] - A[n]) * k;
  }

  // the New Year fireworks (fireworks/index.js): k, how far the real hour gives way to night (0…1); r, g, b, what the
  // bursts throw on the world right now
  const show = { k: 0, r: 0, g: 0, b: 0 };
  let showK = 0;

  const sv = [0, 0, 0];
  const tmpV = new THREE.Vector3(), moonDir = new THREE.Vector3(), night = new THREE.Vector3();
  const lastKey = new THREE.Vector3(9, 9, 9);
  const pole = new THREE.Vector3(), rotM = new THREE.Matrix4(), q = new THREE.Quaternion();
  let sunAt = -1e9;
  const { hemi, key, fill, sunBack, keyOff, frame } = lights;
  const BACK_UP = 40;
  const LIGHT = { day: 1, night: 0, twilight: 0, deg: 0 };
  const BACK_NIGHT = new THREE.Vector3(0, 0.45, -0.9); // the old night's magenta back rim, from the north

  function update(dt, t) {
    U.uTime.value = t;
    U.uTwinkle.value = document.documentElement.classList.contains("motion-off") ? 0 : 1;
    // the sun, a few times a second (it moves a quarter of a degree a minute)
    const now = performance.now();
    if (now - sunAt > 250 || clock.speed !== 1 || show.k !== showK) {
      sunAt = now;
      showK = show.k;
      st.ms = nowMs();
      const sp = solarPosition(st.ms, lat(), lon());
      st.alt = sp.alt > SHOW_ALT ? sp.alt + (SHOW_ALT - sp.alt) * showK : sp.alt;
      st.az = sp.az;
      sunVector(st.alt, sp.az, sv);
      st.sunDir.set(sv[0], sv[1], sv[2]);
      SUN_DIR.copy(st.sunDir); // sky.js's export stays the live sun for anyone who reads it
      // the stars turn about the celestial pole (north, up by the latitude) with the local sidereal time
      const N = COMPASS.N;
      pole.set(N[0] * Math.cos(lat() * RAD), Math.sin(lat() * RAD), N[1] * Math.cos(lat() * RAD)).normalize();
      q.setFromAxisAngle(pole, -sp.lst);
      rotM.makeRotationFromQuaternion(q);
      U.uStarRot.value.setFromMatrix4(rotM);
    }
    const L = lightOf(st.alt, LIGHT);
    st.day = L.day;
    st.night = L.night;
    st.twilight = L.twilight;
    sample(L.deg);
    // how far up you are: the air thins from 150 m, space is black by 900 (over the mountains it goes by your height over
    // them, mostly: a summit's sky is a deep blue, not space)
    st.height = camera.position.y;
    const airY = camera.position.y - 0.85 * (groundAt(camera.position.x, camera.position.z) ?? 0);
    const sp = smooth(150, 900, airY);
    st.space = sp;
    U.uSpace.value = sp;
    U.uLimb.value = -Math.min(0.45, Math.max(0, airY - 120) / 2400);
    U.uLimbCol.value.copy(SPACE.limbNight).lerp(SPACE.limbDay, L.day);

    // the dome
    U.uSun.value.copy(st.sunDir);
    U.uZen.value.copy(cur.zen);
    U.uHor.value.copy(cur.hor);
    U.uHorSun.value.copy(cur.horSun);
    U.uGround.value.copy(cur.ground);
    const low = 1 - smooth(8, 24, L.deg); // the synthwave sun while it's low
    U.uStripes.value = low * (1 - sp);
    U.uSunR.value = (0.075 + 0.135 * low) * (1 - sp * 0.55);
    U.uSunCol.value.setRGB(6.2, 5.4, 4.4).lerp(tmpCol.setRGB(7, 7, 7.2), sp);
    U.uGlowCol.value.setRGB(1, 0.32 + 0.5 * L.day, 0.6 + 0.2 * L.day).multiplyScalar(1 + L.day * 1.4);
    U.uGlow.value = smooth(-10, 0, L.deg) * (1 - sp * 0.3) + sp * 0.6;
    U.uStars.value = Math.max(cur.stars, sp * sp);
    dome.position.copy(camera.position);
    st.zenith.copy(cur.zen).lerp(SPACE.zen, sp);
    st.horizon.copy(cur.hor);

    // the moon: its halo by night, and the night's key light from it
    const mc = moon();
    if (mc) {
      moonDir.copy(mc).sub(camera.position).normalize();
      U.uMoon.value.copy(moonDir);
      U.uMoonGlow.value = 0.12 * L.night * (1 - sp * 0.6);
    }
    // moonlight comes from high behind the usual view (the old night key's way), so the toys stay readable at night
    night.set(38, 64, 30).normalize();
    // the key light: the sun from a little up (no grazing light, no mile-long shadows), the moon from higher still
    const sunK = smooth(-5, 0, L.deg);
    tmpV.copy(st.sunDir);
    const minUp = Math.sin(14 * RAD);
    if (tmpV.y < minUp) {
      const hl = Math.hypot(tmpV.x, tmpV.z) || 1;
      tmpV.set((tmpV.x / hl) * Math.cos(14 * RAD), minUp, (tmpV.z / hl) * Math.cos(14 * RAD));
    }
    if (night.y < Math.sin(28 * RAD)) {
      const hl = Math.hypot(night.x, night.z) || 1;
      night.set((night.x / hl) * Math.cos(28 * RAD), Math.sin(28 * RAD), (night.z / hl) * Math.cos(28 * RAD));
    }
    st.keyDir.copy(night).lerp(tmpV, sunK).normalize();
    st.keyCol.copy(cur.key).multiplyScalar(cur.ki);
    key.color.copy(cur.key);
    key.intensity = cur.ki * (1 + sp * 0.25);
    // the shadow box's frame turns with the light (only when it has moved a little: no shimmer)
    if (st.keyDir.distanceToSquared(lastKey) > 1e-5) {
      lastKey.copy(st.keyDir);
      keyOff.copy(st.keyDir).multiplyScalar(80);
      frame.dir.copy(st.keyDir);
      frame.right.set(0, 1, 0).cross(frame.dir).normalize();
      frame.up.copy(frame.dir).cross(frame.right).normalize();
    }
    hemi.color.copy(cur.hs);
    hemi.groundColor.copy(cur.hg);
    hemi.intensity = cur.hi;
    st.skyAmb.copy(cur.hs).multiplyScalar(cur.hi);
    st.groundAmb.copy(cur.hg).multiplyScalar(cur.hi);
    fill.intensity = cur.fi;
    sunBack.intensity = cur.bi;
    // the magenta back rim comes from the sun's side while it's low, else the moon's
    tmpV.copy(sunK > 0.5 ? st.sunDir : BACK_NIGHT);
    const bl = Math.hypot(tmpV.x, tmpV.z) || 1;
    sunBack.position.set((tmpV.x / bl) * 80, BACK_UP, (tmpV.z / bl) * 80);
    // the air: its fog (thinning to almost nothing in space), the exposure, the bloom
    if (fog) {
      fog.color.copy(cur.fog).lerp(SPACE.hor, sp);
      // the fog is by distance alone, so up high (looking down through thin air) it thins fast: the world below stays clear
      // (thicker or thinner with the render distance, so what's drawn ends in the haze: view.js)
      fog.density = Math.max(0.00012, (cur.dens / VIEW.k) * (1 - 0.93 * smooth(60, 420, airY)));
    }
    const seaU = sky?.sea?.material?.uniforms;
    if (seaU?.uFog) seaU.uFog.value.copy(cur.fog).lerp(SPACE.hor, sp);
    eng.grade.uniforms.toneMappingExposure.value = cur.exp;
    if (eng.bloom) eng.bloom.strength = cur.bloom;
    weather(dt, L, sp, airY);
    if (show.k > 0 && show.r + show.g + show.b > 0.004) burstLight(1 - sp);
  }
  /** What the bursts throw: the sky's dome, the haze and everything the sky lights take their color for a moment. */
  function burstLight(k) {
    const { r, g, b } = show, top = Math.max(r, g, b) * k, I = hemi.intensity, add = 1.5 * k;
    hemi.intensity = I + 1.5 * top;
    hemi.color.setRGB((hemi.color.r * I + r * add) / hemi.intensity, (hemi.color.g * I + g * add) / hemi.intensity, (hemi.color.b * I + b * add) / hemi.intensity);
    hemi.groundColor.lerp(hemi.color, Math.min(0.5, top * 0.5));
    st.skyAmb.copy(hemi.color).multiplyScalar(hemi.intensity);
    st.groundAmb.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
    tmpCol.setRGB(r * k, g * k, b * k);
    U.uZen.value.add(tmpCol.multiplyScalar(0.016));
    tmpCol.setRGB(r * k, g * k, b * k).multiplyScalar(0.036);
    U.uHor.value.add(tmpCol);
    U.uHorSun.value.add(tmpCol);
    st.horizon.add(tmpCol);
    if (fog) fog.color.add(tmpCol.multiplyScalar(0.8));
  }
  // --- the player's weather (weather/index.js sets wx): the cloud sheet, the dimmer, greyer light, the fog, lightning ---
  const wx = { cover: 0, dark: 0, fog: 1, flash: 0, rainbow: 0, warm: 0, drift: 0 };
  const greyCol = new THREE.Color(), warmCol = new THREE.Color(1, 0.72, 0.42);
  function weather(dt, L, sp, airY) {
    wx.drift += dt;
    const clear = 1 - 0.88 * show.k, cover = wx.cover * clear, dark = wx.dark * clear, flash = wx.flash; // (the clouds part for the fireworks)
    // (up high you're over the weather: it thins out by 600 m and is gone in space)
    const under = 1 - smooth(260, 650, airY);
    const k = cover * under;
    U.uCover.value.set(k, dark, wx.drift, flash * under);
    U.uRainbow.value = wx.rainbow * L.day * (1 - k * 0.8);
    // a heatwave: golden sunlight and a warm haze by day
    const hot = wx.warm * L.day * under;
    if (hot > 0.001) {
      key.color.lerp(warmCol, 0.3 * hot);
      key.intensity *= 1 + 0.12 * hot;
      if (fog) fog.color.lerp(warmCol, 0.22 * hot);
      st.horizon.lerp(warmCol, 0.25 * hot);
      U.uGlow.value *= 1 + 0.6 * hot;
    }
    if (k <= 0.001 && Math.abs(wx.fog - 1) < 0.01 && flash <= 0) return;
    // the sheet's grey: lit by the day, darker the heavier the weather, a little of the sky's own hue
    greyCol.setRGB(0.66, 0.68, 0.73).multiplyScalar(0.1 + 0.9 * L.day + 0.25 * L.twilight).lerp(cur.hor, 0.16).multiplyScalar(1 - 0.8 * dark);
    U.uCoverCol.value.copy(greyCol);
    st.zenith.lerp(greyCol, k * 0.7);
    st.horizon.lerp(greyCol, k * 0.6);
    // the sun behind the cloud: its disc and glow fade, the key light softens to the sky's
    U.uGlow.value *= 1 - k * 0.85;
    key.intensity *= 1 - 0.75 * k * (0.6 + 0.4 * dark);
    st.keyCol.multiplyScalar(1 - 0.6 * k);
    hemi.color.lerp(greyCol, k * 0.35);
    hemi.intensity = hemi.intensity * (1 - 0.45 * dark * under) + flash * 2.6;
    st.skyAmb.copy(hemi.color).multiplyScalar(hemi.intensity);
    sunBack.intensity *= 1 - 0.6 * k;
    if (fog) {
      fog.density *= 1 + (wx.fog - 1) * under;
      fog.color.lerp(greyCol, Math.min(0.85, k * 0.55 + Math.max(0, wx.fog - 1.5) * 0.12) * (1 - sp));
      const seaU = sky?.sea?.material?.uniforms;
      if (seaU?.uFog) seaU.uFog.value.copy(fog.color);
    }
    eng.grade.uniforms.toneMappingExposure.value *= (1 - 0.26 * dark * under) * (1 + flash * 0.5);
    if (eng.bloom) eng.bloom.strength *= 1 - 0.3 * k;
  }
  const tmpCol = new THREE.Color();

  const api = {
    dome,
    state: st,
    /** The player's weather (weather/index.js): { cover, dark, fog (× the fog), flash (lightning, 0..1), rainbow (0..1) }. */
    wx,
    /** The New Year fireworks' hold on the sky: { k (0 the real hour … 1 night), r, g, b (the bursts' light now) }. */
    show,
    update,
    /** The clock now (epoch ms): the device's, or a pinned one. */
    now: nowMs,
    /** Pins the sky's clock for a look: { hour, date ("YYYY-MM-DD"), speed, lat, lon }; null for the real clock. */
    setClock(c) {
      Object.assign(clock, { hour: null, date: null, speed: 1, lat: null, lon: null }, c ?? {}, { t0: performance.now(), real0: Date.now() });
      sunAt = -1e9;
    },
    /** Today's sunrise, solar noon and sunset where the player is (Date objects, null on a polar day), and the place. */
    times() {
      const t = sunTimes(localMidnight(nowMs()), lat(), lon());
      const d = (ms) => (ms == null ? null : new Date(ms));
      return { rise: d(t.rise), noon: d(t.noon), set: d(t.set), place: { ...place, lat: lat(), lon: lon() } };
    },
  };
  return api;
}
