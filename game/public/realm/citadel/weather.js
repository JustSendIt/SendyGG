// The Sendlands' weather and sky by region (SPEC.md "Weather and sky per region"): rain, mist, dust, ash, embers,
// fog, aurora and the void's shimmer, each region's fog and light, and a darker sky where the Noise runs over 60.
// It runs after the day/night (world3d/main.js updateSky, or the Universe's daynight.js in land mode), so it tints what
// the hour set rather than fighting it: a linear fog's near and far, or a FogExp2's density (the Universe's).
//
//   const w = createWeather({ THREE, scene, camera, hemi, sun, PHONE });
//   w.update(dt, t, region, noise, P)       once a frame

// fog colour, near, far (metres: how far you see in that country, the Citadel to the rim is 4 km); particles: kind,
// count share, colour, size, velocity, spread height, blending
const LOOK = {
  citadel: { fog: ['#dcddd0', 900, 4600], p: 'motes' },
  whisperwood: { fog: ['#7f9c88', 300, 1700], p: 'mist' },
  lakes: { fog: ['#a9bfce', 500, 3200], p: 'rain' },
  meadows: { fog: ['#cfdee2', 900, 4800], p: 'petals' },
  hashrock: { fog: ['#bcb8c2', 800, 3800], p: 'sparkle' },
  gorge: { fog: ['#dcae88', 700, 3200], p: 'wind' },
  ruins: { fog: ['#a8a29a', 400, 2300], p: 'ash' },
  dunes: { fog: ['#e8d0a2', 500, 2700], p: 'dust' },
  spires: { fog: ['#97b0c8', 700, 3400], p: 'sparkle', aurora: true },
  peaks: { fog: ['#8c7a74', 500, 2600], p: 'embers' },
  mire: { fog: ['#8d9a78', 200, 1100], p: 'fog' },
  reef: { fog: ['#8fa8b8', 500, 2800], p: 'storm' },
  void: { fog: ['#4b3c60', 400, 2100], p: 'void' },
};
const PARTICLES = {
  motes: { n: 0.18, color: '#fff4dc', size: 0.16, v: [0.2, 0.3, 0.1], add: true, op: 0.7, h: 10 },
  mist: { n: 0.2, color: '#d8f0e8', size: 11, v: [0.4, 0, 0.2], add: false, op: 0.2, h: 3, low: true },
  rain: { n: 1, color: '#c8dcff', size: 0.12, v: [0.6, -22, 0.2], add: false, op: 0.55, h: 22 },
  petals: { n: 0.3, color: '#ffd0ea', size: 0.18, v: [1.4, -0.5, 0.6], add: false, op: 0.9, h: 10, sway: 1 },
  sparkle: { n: 0.25, color: '#9fe0ff', size: 0.18, v: [0, 0.4, 0], add: true, op: 0.9, h: 10, twinkle: 1 },
  wind: { n: 0.6, color: '#f0c8a0', size: 0.12, v: [15, 0, 4], add: false, op: 0.5, h: 8 },
  ash: { n: 0.6, color: '#c8c0d0', size: 0.18, v: [0.6, -1.1, 0.3], add: false, op: 0.8, h: 16, sway: 0.6 },
  dust: { n: 0.7, color: '#f0d0a0', size: 0.26, v: [4.5, 0.1, 1.2], add: false, op: 0.55, h: 7 },
  embers: { n: 0.45, color: '#ff8a2a', size: 0.2, v: [0.3, 2.2, 0.2], add: true, op: 1, h: 14, twinkle: 1, sway: 0.5 },
  fog: { n: 0.22, color: '#c8dcb0', size: 12, v: [0.3, 0, 0.2], add: false, op: 0.22, h: 2.4, low: true },
  storm: { n: 1, color: '#c8dcff', size: 0.13, v: [6, -26, 1.5], add: false, op: 0.6, h: 22, lightning: true },
  void: { n: 0.4, color: '#c06aff', size: 0.2, v: [0, 0.9, 0], add: true, op: 1, h: 12, twinkle: 1 },
};

/** airK: how much thinner the air is than the islands' (the land's whole width is seen through it); groundAt: the
 *  ground under a point (mist and fog lie on it). */
export function createWeather({ THREE, scene, camera, hemi, sun, PHONE, bloom, airK = 1, groundAt = () => 0 }) {
  const N = PHONE ? 520 : 1500, BOX = [32, 18, 32];
  // a round soft sprite for every particle
  const sprite = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * BOX[0] * 2; pos[i * 3 + 1] = Math.random() * BOX[1]; pos[i * 3 + 2] = (Math.random() - 0.5) * BOX[2] * 2; seed[i] = Math.random(); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ map: sprite, color: '#ffffff', size: 0.2, transparent: true, depthWrite: false, opacity: 0, sizeAttenuation: true });
  // mist and fog thin out where they'd touch the ground (a sprite's straight edge would show there): how far each is over it
  const over = new Float32Array(N).fill(99), low = { value: 0 };
  geo.setAttribute('over', new THREE.BufferAttribute(over, 1)), geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLow = low;
    sh.vertexShader = 'attribute float over, seed; varying float vOver, vSize, vNear, vSeed;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\nvOver = over; vSize = size; vNear = -mvPosition.z; vSeed = seed;');
    sh.fragmentShader = `varying float vOver, vSize, vNear, vSeed; uniform float uLow;
      float vh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(vh(i), vh(i + vec2(1.0, 0.0)), f.x), mix(vh(i + vec2(0.0, 1.0)), vh(i + vec2(1.0)), f.x), f.y); }
      // a long low veil with frayed edges, each its own (never a ball)
      float veil(vec2 c) { vec2 p = c - 0.5; float n = vn(c * vec2(3.0, 6.0) + vSeed * 91.0) * 0.65 + vn(c * vec2(7.0, 14.0) + vSeed * 37.0) * 0.35; float d = length(p * vec2(2.0, 4.2)) + (n - 0.5) * 0.7; float a = 1.0 - smoothstep(0.0, 1.0, d); return a * a * (1.0 - smoothstep(0.36, 0.5, abs(p.x))) * (1.0 - smoothstep(0.3, 0.5, abs(p.y))); }
      ` + sh.fragmentShader.replace('#include <alphatest_fragment>', 'if (uLow > 0.5) diffuseColor.a = opacity * veil(gl_PointCoord) * smoothstep(0.0, 1.6, vOver + (0.5 - gl_PointCoord.y) * vSize * 0.55) * smoothstep(3.0, 11.0, vNear);\n#include <alphatest_fragment>');
  };
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  // the aurora over the Ledger Spires: three ribbons of light that ripple
  const aurora = (() => {
    const g = new THREE.PlaneGeometry(1400, 160, 80, 1), U = { uTime: { value: 0 }, uOp: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      vertexShader: `uniform float uTime; varying vec2 vUv; void main() { vUv = uv; vec3 p = position;
        p.y += sin(p.x * 0.0065 + uTime * 0.4) * 32.0 + sin(p.x * 0.021 - uTime * 0.7) * 9.0; p.z += sin(p.x * 0.0037 + uTime * 0.3) * 80.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform float uOp; varying vec2 vUv; void main() {
        float band = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float wave = 0.6 + 0.4 * sin(vUv.x * 40.0 + uTime * 1.3);
        vec3 c = mix(vec3(0.2, 1.0, 0.7), vec3(0.75, 0.35, 1.0), vUv.y);
        gl_FragColor = vec4(c * wave, band * uOp * 0.55); }`,
    });
    const grp = new THREE.Group();
    for (let k = 0; k < 3; k++) { const r = new THREE.Mesh(g, m); r.position.set((k - 1) * 180, 300 + k * 40, -700 - k * 140); r.rotation.y = (k - 1) * 0.25; r.frustumCulled = false; grp.add(r); }
    grp.visible = false;
    scene.add(grp);
    return { grp, U };
  })();
  const cur = { kind: null, fade: 0, fogC: new THREE.Color(), near: 60, far: 170, flash: 0, nextFlash: 4 };
  const C1 = new THREE.Color(), C2 = new THREE.Color(), DARK = new THREE.Color('#1a0a24');
  const wrap = (v, c, half) => c - half + ((((v - (c - half)) % (2 * half)) + 2 * half) % (2 * half));
  let P = PARTICLES.motes, tick = 0;
  function update(dt, t, region, noise, player) {
    const L = LOOK[region] || LOOK.citadel;
    // particles: fade out the old kind, swap, fade in
    const want = L.p;
    if (want !== cur.kind) { cur.fade = Math.max(0, cur.fade - dt * 1.6); if (cur.fade <= 0) { cur.kind = want; P = PARTICLES[want]; mat.size = P.size; mat.color.set(P.color); mat.blending = P.add ? THREE.AdditiveBlending : THREE.NormalBlending; mat.needsUpdate = true; } }
    else cur.fade = Math.min(1, cur.fade + dt * 0.8);
    const count = Math.floor(N * P.n);
    geo.setDrawRange(0, count);
    const ox = camera.position.x, oz = camera.position.z, gy = groundAt(ox, oz), base = P.low ? gy : Math.max(gy, camera.position.y - P.h * 0.5);
    for (let i = 0; i < count; i++) {
      const k = i * 3, s = seed[i];
      let x = pos[k] + (P.v[0] + (P.sway ? Math.sin(t * 1.3 + s * 20) * P.sway : 0)) * dt * (0.7 + s * 0.6);
      let y = pos[k + 1] + P.v[1] * dt * (0.7 + s * 0.6), z = pos[k + 2] + P.v[2] * dt * (0.7 + s * 0.6);
      if (y < 0) y += P.h; else if (y > P.h) y -= P.h;
      // world positions, wrapped into the box round the camera (so walking never pops them)
      pos[k] = wrap(x, ox, BOX[0]); pos[k + 1] = y; pos[k + 2] = wrap(z, oz, BOX[2]);
      if (P.low && (i + tick) % 12 === 0) over[i] = base + pos[k + 1] - groundAt(pos[k], pos[k + 2]); // (each a few times a second)
    }
    geo.attributes.position.needsUpdate = true;
    low.value = P.low ? 1 : 0; tick++;
    if (P.low) geo.attributes.over.needsUpdate = true;
    points.position.set(0, base, 0);
    mat.opacity = P.op * cur.fade * (P.twinkle ? 0.75 + Math.sin(t * 7) * 0.25 : 1);
    // fog and light: the hour's colours (main.js just set them), leaned toward the region's, darker under the Noise
    const dark = Math.max(0, Math.min(1, (noise - 60) / 40));
    const lum = scene.fog.color.r * 0.3 + scene.fog.color.g * 0.55 + scene.fog.color.b * 0.15; // how bright the hour is
    C1.set(L.fog[0]).multiplyScalar(Math.min(1, lum * 1.25 + 0.15));
    if (!P.add) mat.color.set(P.color).multiplyScalar(Math.min(1, lum * (P.low ? 1.3 : 1.1) + (P.low ? 0.06 : 0.3))); // (lit by the hour: no gray balls in the night)
    cur.fogC.lerp(C1, 1 - Math.exp(-dt * 1.5));
    if (!cur.init) { cur.fogC.copy(C1); cur.near = L.fog[1]; cur.far = L.fog[2]; cur.init = true; }
    scene.fog.color.lerp(cur.fogC, 0.7).lerp(DARK, dark * 0.85);
    const k = PHONE ? 0.8 : 1; // (a phone sees a little less far: it draws less)
    cur.near += (L.fog[1] * k * (1 - dark * 0.6) - cur.near) * (1 - Math.exp(-dt * 1.2));
    cur.far += (L.fog[2] * k * (1 - dark * 0.5) - cur.far) * (1 - Math.exp(-dt * 1.2));
    if (scene.fog.isFogExp2) {
      // the Universe's fog is by distance squared, its density set by the hour each frame (js/meta/daynight.js, thinned
      // here by airK: the land is seen kilometres off): the region leans it, thicker where its far is near (a mist, a
      // mire), as a linear fog's far would have had it
      const hour = scene.fog.density * airK, want = Math.max(hour, 0.9 / cur.far); // (at `far` the fog is over half in)
      if (cur.dens == null) cur.dens = want;
      cur.dens += (want - cur.dens) * (1 - Math.exp(-dt * 1.2));
      scene.fog.density = cur.dens;
    } else { scene.fog.near = cur.near; scene.fog.far = cur.far; }
    hemi.intensity *= 1 - dark * 0.6;
    hemi.color.lerp(C2.set('#8a5ac8'), dark * 0.5); // the Noise's bruise-purple light
    if (bloom) bloom.strength *= 0.75; // the land's neon is everywhere: a softer glow pass keeps it readable
    sun.intensity *= 1 - dark * 0.65;
    // a storm's lightning
    if (P.lightning) {
      cur.nextFlash -= dt;
      if (cur.nextFlash <= 0) { cur.flash = 1; cur.nextFlash = 5 + Math.random() * 9; }
    }
    if (cur.flash > 0) { hemi.intensity += cur.flash * 2.2; scene.fog.color.lerp(C2.set('#e8f0ff'), cur.flash * 0.5); cur.flash = Math.max(0, cur.flash - dt * 4); }
    // the aurora
    aurora.U.uTime.value = t;
    const ao = (L.aurora ? 1 : 0) * (1 - Math.min(1, lum * 0.6));
    aurora.U.uOp.value += (ao - aurora.U.uOp.value) * (1 - Math.exp(-dt));
    aurora.grp.visible = aurora.U.uOp.value > 0.02;
    if (aurora.grp.visible) aurora.grp.position.set(camera.position.x, camera.position.y, camera.position.z);
  }
  return { update, info: () => ({ kind: cur.kind, fog: scene.fog.isFogExp2 ? +scene.fog.density.toFixed(4) : [Math.round(scene.fog.near), Math.round(scene.fog.far)], fogColor: scene.fog.color.getHexString(), hemi: +hemi.intensity.toFixed(2), sun: +sun.intensity.toFixed(2) }) };
}
