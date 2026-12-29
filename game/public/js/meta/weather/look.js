// The weather's own drawing (weather/index.js drives it; UNIVERSE.md §4 "Weather"): rain and snow falling round the
// camera, lightning bolts out of the clouds, and the small rainbows a rain cloud's bounce leaves. All of it is made once:
// the rain and the snow are one box of points that fall in the vertex shader (the box follows the camera, wrapped, so
// nothing moves on the CPU and nothing is allocated a frame); a bolt rewrites one small line buffer when it strikes.
//
//   const L = createWeatherLook({ meta });  L.update(dt, t, { rain, snow, wind: [x, z], light, hide });
//   L.strike(from, to) a bolt for a moment;  L.bow(x, y, z, size) a small rainbow
import * as THREE from "three";
import { win } from "../../onpage.js";

const COUNT = { 3: 2600, 2: 1500, 1: 650 }; // points in the box at the heaviest rain or snow, by tier (phones and Low: fewer)
const BOX = 44, H = 30; // m: the box round the camera (wide, tall)
const BOLT = 40; // vertices in a bolt (a main path and a fork, as line segments)
const BOWS = 3;

const fallVert = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uT, uFall, uK, uSnow, uSize;
  uniform vec2 uWind;
  uniform vec3 uCam;
  varying float vA;
  varying vec2 vSlant;
  void main() {
    // (the fraction of the box falling: the rest of the points sit off screen)
    if (aSeed.w > uK) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vSlant = vec2(0.0, 1.0); return; }
    float sp = uFall * (0.85 + fract(aSeed.w * 7.13) * 0.3);
    vec3 p = aSeed.xyz * vec3(${BOX}.0, ${H}.0, ${BOX}.0);
    p.y = mod(p.y - uT * sp, ${H}.0);
    p.xz += uWind * uT;
    p.x += uSnow * sin(uT * (0.6 + aSeed.w) + aSeed.w * 30.0) * 0.9;
    p.z += uSnow * cos(uT * (0.5 + aSeed.w) + aSeed.w * 17.0) * 0.9;
    vec3 w = vec3(uCam.x + mod(p.x - uCam.x + ${BOX / 2}.0, ${BOX}.0) - ${BOX / 2}.0, uCam.y - ${H * 0.45} + p.y, uCam.z + mod(p.z - uCam.z + ${BOX / 2}.0, ${BOX}.0) - ${BOX / 2}.0);
    vec4 mv = viewMatrix * vec4(w, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(64.0, uSize * (0.7 + fract(aSeed.w * 3.7) * 0.6) / max(1.0, -mv.z));
    vA = smoothstep(${BOX / 2}.0, 3.0, -mv.z) * smoothstep(0.4, 1.6, -mv.z);
    // a streak lies along the fall as the screen sees it
    vec3 f = (viewMatrix * vec4(uWind.x, -sp, uWind.y, 0.0)).xyz;
    vSlant = normalize(f.xy + vec2(0.0, -1e-4));
  }`;
const fallFrag = /* glsl */ `
  uniform float uSnow, uA;
  uniform vec3 uCol;
  varying float vA;
  varying vec2 vSlant;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    c.y = -c.y;
    float a;
    if (uSnow > 0.5) a = smoothstep(0.5, 0.12, length(c));
    else {
      float along = dot(c, vSlant), across = abs(c.x * vSlant.y - c.y * vSlant.x);
      a = smoothstep(0.04, 0.0, across) * smoothstep(0.5, 0.08, abs(along));
    }
    a *= vA * uA;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uCol, a);
  }`;
// a small rainbow: a half ring, red outside, violet in, fading at its feet
const bowVert = /* glsl */ `
  varying vec2 vP;
  void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const bowFrag = /* glsl */ `
  uniform float uA;
  varying vec2 vP;
  void main() {
    float b = (length(vP) - 0.8) / 0.2 * 2.0 - 1.0;
    vec3 rb = clamp(vec3(1.4 - abs(b - 0.7) * 2.2, 1.4 - abs(b) * 2.2, 1.4 - abs(b + 0.7) * 2.2), 0.0, 1.0);
    float a = uA * (1.0 - b * b) * smoothstep(0.0, 0.25, vP.y);
    if (a < 0.01) discard;
    gl_FragColor = vec4(rb * 1.6, a);
  }`;

/** @param o.meta the world's API (its scene, camera, engine) */
export function createWeatherLook({ meta }) {
  const { scene, camera, engine: eng } = meta;
  const tier0 = [1, 2, 3].includes(eng.tier) ? eng.tier : 3;
  const n = COUNT[tier0];
  const geo = new THREE.BufferGeometry();
  const seeds = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seeds.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const fall = (snow) => {
    const U = { uT: { value: 0 }, uFall: { value: snow ? 1.3 : 13 }, uK: { value: 0 }, uSnow: { value: snow ? 1 : 0 }, uSize: { value: 60 }, uWind: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector3() }, uA: { value: 1 }, uCol: { value: new THREE.Color() } };
    const m = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: fallVert, fragmentShader: fallFrag, transparent: true, depthWrite: false }));
    m.name = snow ? "weather-snow" : "weather-rain";
    m.material.name = m.name;
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 5;
    scene.add(m);
    return { m, U };
  };
  const rain = fall(false), snow = fall(true);

  // lightning: a jagged line from a cloud's belly toward the ground, and a fork off it
  const bp = new Float32Array(BOLT * 3);
  const boltGeo = new THREE.BufferGeometry();
  boltGeo.setAttribute("position", new THREE.BufferAttribute(bp, 3).setUsage(THREE.DynamicDrawUsage));
  const bolt = new THREE.LineSegments(boltGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(2.6, 2.7, 3.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  bolt.name = "weather-bolt";
  bolt.frustumCulled = false;
  bolt.visible = false;
  scene.add(bolt);
  let boltT = 0;
  function strike(from, to) {
    let v = 0;
    const seg = (ax, ay, az, bx, by, bz, steps, jag, max) => {
      let px = ax, py = ay, pz = az;
      for (let i = 1; i <= steps && v + 2 <= max; i++) {
        const k = i / steps, j = i === steps ? 0 : jag * (1 - k * 0.5);
        const qx = ax + (bx - ax) * k + (Math.random() - 0.5) * j, qy = ay + (by - ay) * k + (Math.random() - 0.5) * j * 0.4, qz = az + (bz - az) * k + (Math.random() - 0.5) * j;
        bp.set([px, py, pz, qx, qy, qz], v * 3);
        v += 2;
        (px = qx), (py = qy), (pz = qz);
      }
      return [px, py, pz];
    };
    const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    seg(from[0], from[1], from[2], to[0], to[1], to[2], 13, len * 0.12, BOLT - 12);
    // the fork: from a third of the way down, off to one side
    const fx = from[0] + (to[0] - from[0]) * 0.33, fy = from[1] + (to[1] - from[1]) * 0.33, fz = from[2] + (to[2] - from[2]) * 0.33;
    seg(fx, fy, fz, fx + (Math.random() - 0.5) * len * 0.4, fy - len * 0.3, fz + (Math.random() - 0.5) * len * 0.4, 6, len * 0.08, BOLT);
    boltGeo.setDrawRange(0, v);
    boltGeo.attributes.position.needsUpdate = true;
    bolt.visible = true;
    boltT = 0.22;
  }

  // the small rainbows (a rain cloud's double bounce leaves one over it)
  const bowGeo = new THREE.RingGeometry(0.8, 1, 48, 1, 0, Math.PI);
  const bows = Array.from({ length: BOWS }, () => {
    const U = { uA: { value: 0 } };
    const m = new THREE.Mesh(bowGeo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: bowVert, fragmentShader: bowFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.name = "weather-bow";
    m.visible = false;
    m.renderOrder = 5;
    scene.add(m);
    return { m, U, t: 0, dur: 1 };
  });
  let nextBow = 0;
  function bow(x, y, z, size = 10, dur = 4) {
    const b = bows[nextBow];
    nextBow = (nextBow + 1) % BOWS;
    b.m.position.set(x, y, z);
    b.m.scale.setScalar(size);
    b.m.visible = true;
    b.t = b.dur = dur;
  }

  const stat = { rain: 0, snow: 0, bolts: 0, bows: 0, points: n };
  return {
    strike(from, to) {
      stat.bolts++;
      strike(from, to);
    },
    bow(x, y, z, size, dur) {
      stat.bows++;
      bow(x, y, z, size, dur);
    },
    /**
     * Every frame. rain/snow: how hard it falls (0..1); wind: the drift (m/s, world xz); light: 0..1 how lit (night is
     * dim); hide: true under the water or with motion off.
     */
    update(dt, t, { rain: rk = 0, snow: sk = 0, wind = [0, 0], light = 1, hide = false }) {
      const tierK = eng.tier >= 3 ? 1 : eng.tier === 2 ? 0.62 : 0.4;
      const tt = t % 3600; // (an hour round: the shader's sums stay small)
      // up over the clouds it isn't falling (they're 52–250 m up): it thins from 150 m over the ground, gone by 300
      const over = Math.max(0, Math.min(1, (camera.position.y - (meta.mountainAt?.(camera.position.x, camera.position.z) ?? 0) - 150) / 150));
      const px = (window.devicePixelRatio || 1) * Math.min(1, win().h / 900);
      for (const [F, k, snowy] of [[rain, rk, false], [snow, sk, true]]) {
        const kk = hide ? 0 : k * tierK * (1 - over);
        F.m.visible = kk > 0.005 && !meta.rooms?.inside; // (none falls indoors)
        if (!F.m.visible) continue;
        F.U.uT.value = tt;
        F.U.uK.value = kk;
        F.U.uCam.value.copy(camera.position);
        F.U.uWind.value.set(wind[0] * (snowy ? 0.35 : 0.45), wind[1] * (snowy ? 0.35 : 0.45));
        F.U.uSize.value = (snowy ? 55 : 160) * px;
        F.U.uA.value = snowy ? 0.9 : 0.55;
        F.U.uCol.value.setRGB(snowy ? 0.96 : 0.72, snowy ? 0.97 : 0.78, snowy ? 1 : 0.88).multiplyScalar(0.35 + 0.65 * light);
      }
      stat.rain = rain.m.visible ? rain.U.uK.value : 0;
      stat.snow = snow.m.visible ? snow.U.uK.value : 0;
      if (boltT > 0) {
        boltT -= dt;
        bolt.material.opacity = Math.max(0, Math.min(1, boltT / 0.1)) * (0.6 + 0.4 * Math.random());
        if (boltT <= 0) bolt.visible = false;
      }
      for (const b of bows) {
        if (b.t <= 0) continue;
        b.t -= dt;
        const age = b.dur - b.t;
        b.U.uA.value = Math.min(1, age / 0.5) * Math.min(1, Math.max(0, b.t) / 1.2) * 0.75;
        b.m.lookAt(camera.position.x, b.m.position.y, camera.position.z);
        if (b.t <= 0) b.m.visible = false;
      }
    },
    stats: () => ({ ...stat }),
    dispose() {
      for (const o of [rain.m, snow.m, bolt, ...bows.map((b) => b.m)]) {
        o.removeFromParent();
        o.material.dispose();
      }
      geo.dispose();
      boltGeo.dispose();
      bowGeo.dispose();
    },
  };
}
