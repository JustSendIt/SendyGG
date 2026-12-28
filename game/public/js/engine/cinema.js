// The Send look, shared by every core game's own page (UNIVERSE.md §4 "The look"): what stands over meta/engine.js (its
// picture, bloom, quality steps and frame pacing) and lights a scene like a film of it:
//   sky      a sky with real depth to its clouds, lit by the same sun, drawn once into a cube (it costs nothing after)
//   bounce   that sky and the ground's own colour as an environment map: every surface reflects where it is
//   sun      one key light whose shadows follow the play, sharp where the camera looks (or the hall's rig, indoors)
//   contact  soft shade where things meet: a boot on the grass, a row of seats, under a chin (from the depth buffer)
//   grade    warm lights, cool shades, Send's greens kept true, a vignette and a breath of grain
// Auto quality takes it down in steps (perf.js LADDER): the contact shade goes first, then the shadows.
//   const C = createCinema(E, { mood: "golden", at: [x, z], reach: 40 });   C.update(dt, focus)   C.mood("night")
import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";

const rad = Math.PI / 180;
/** sun: [bearing°, height°, colour, strength]; sky: zenith, horizon, the glow round the sun; clouds: cover 0 … 1, lit, shade; hemi: [up, down, k]. */
export const MOODS = {
  day: { sun: [-52, 50, "#fff4e2", 3.5], zenith: "#1c62b8", horizon: "#a9d3ee", glow: "#fff0cf", cover: 0.46, lit: "#ffffff", shade: "#8fa6bd", ground: "#3f6a34", env: 0.85, hemi: ["#cfe6ff", "#557a38", 0.6], fog: "#bfdcef", exposure: 1.1, grade: [1.05, 0.2] },
  golden: { sun: [-58, 38, "#ffe7c4", 3.5], zenith: "#2a6fbd", horizon: "#dfe0d4", glow: "#ffc98a", cover: 0.48, lit: "#fff3e0", shade: "#8b95ab", ground: "#4d7a35", env: 0.85, hemi: ["#dbe9ff", "#5a7a35", 0.6], fog: "#d6dfdc", exposure: 1.08, grade: [1.06, 0.22] },
  sunset: { sun: [-64, 27, "#ffd2a4", 4.2], zenith: "#2b4f8e", horizon: "#ffab74", glow: "#ff8f4d", cover: 0.55, lit: "#ffcfa0", shade: "#75658c", ground: "#5b6a35", env: 0.85, hemi: ["#cfd4f2", "#666a38", 0.55], fog: "#f0b993", exposure: 1.04, grade: [1.06, 0.26] },
  night: { sun: [-38, 58, "#f3f8ff", 3.3], zenith: "#03070f", horizon: "#13283a", glow: "#1d4256", cover: 0.4, lit: "#2b4054", shade: "#070d16", ground: "#2f5a2a", env: 0.85, hemi: ["#bcd0ea", "#3f6030", 0.95], fog: "#0b1824", exposure: 1.2, grade: [1.06, 0.3], stars: 1 },
  arena: { sun: [-24, 68, "#fff6e8", 4.2], hall: true, zenith: "#0a0f0c", horizon: "#0d1410", glow: "#000000", cover: 0, lit: "#000", shade: "#000", ground: "#3a3a32", env: 1.0, hemi: ["#e6eef6", "#6a6258", 0.75], fog: "#0a100c", exposure: 1.16, grade: [1.05, 0.28] },
};

const SKY = /* glsl */ `
uniform vec3 uSun, uZenith, uHorizon, uGlow, uLit, uShade, uGround; uniform float uCover, uDisc, uStars; uniform vec2 uFall; varying vec3 vDir;
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
const mat2 R2 = mat2(1.6, 1.2, -1.2, 1.6);
float fbm(vec2 p, int n) { float a = 0.5, s = 0.0; for (int i = 0; i < 8; i++) { if (i >= n) break; s += a * n2(p); p = R2 * p; a *= 0.5; } return s; }
float cloud(vec2 p, int n) { vec2 w = vec2(fbm(p * 0.6 + 7.1, 4), fbm(p * 0.6 + 3.7, 4)); float b = fbm(p + 1.3 * w, n); return smoothstep(1.0 - uCover, 1.32 - uCover * 0.7, b + 0.16); }
void main() {
  vec3 d = normalize(vDir), s = normalize(uSun);
  float mu = max(dot(d, s), 0.0), h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.4));
  c += uGlow * (0.34 * pow(mu, 6.0) + 0.6 * pow(mu, 60.0)) * (0.4 + 0.6 * exp(-h * 1.5));
  if (uStars > 0.5 && d.y > 0.0) {
    vec2 q = d.xz / (d.y + 0.35) * 90.0, i = floor(q), f = fract(q) - 0.5; float r = h2(i);
    c += step(0.985, r) * smoothstep(0.16, 0.0, length(f + 0.5 * (vec2(h2(i + 3.1), h2(i + 5.7)) - 0.5))) * (0.3 + 1.6 * h2(i + 9.2)) * vec3(0.85, 0.93, 1.0);
  }
  float disc = uDisc * smoothstep(0.99955, 0.99975, mu);
  if (d.y > 0.012 && uCover > 0.0) {
    // two decks: billows low down, thin streaks high over them; each lit by how much cloud stands between it and the sun
    vec2 to = s.xz / (s.y + 0.25);
    vec2 p = d.xz / (d.y + 0.1) * 1.15 + 11.3;
    float k = cloud(p, 8), far = 1.0 - exp(-h * 9.0), thick = 0.0;
    for (int i = 1; i <= 5; i++) thick += cloud(p + to * 0.055 * float(i), 5);
    float lit = exp(-thick * 0.62) + 0.5 * exp(-thick * 0.15) * (1.0 - k);
    vec3 cc = mix(uShade, uLit * 1.45, clamp(lit * 1.15, 0.0, 1.0)) + uGlow * pow(mu, 9.0) * (1.0 - k * 0.75) * 0.9;
    float wisp = smoothstep(0.5, 0.95, fbm(d.xz / (d.y + 0.22) * vec2(1.2, 3.4) + 31.0, 7)) * 0.4 * uCover;
    c = mix(c, uLit * 1.15 + uGlow * pow(mu, 5.0) * 0.4, wisp * far);
    c = mix(c, cc, k * far * 0.96);
    disc *= 1.0 - clamp(k * 1.4, 0.0, 1.0);
  }
  c += disc * vec3(26.0, 22.0, 16.0);
  c = mix(uGround, c, smoothstep(uFall.x, uFall.y, d.y));
  gl_FragColor = vec4(c, 1.0);
}`;
const skyMesh = (u) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, toneMapped: false, vertexShader: "varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: SKY }));
  m.frustumCulled = false;
  return m;
};
/** A hall's light rig as its reflections see it: rows of lamps in a dark roof, a lit floor, Send's strips along the walls. */
function hallScene(ground, strip = "#9ee81f") {
  const s = new THREE.Scene(), box = (w, h, d, x, y, z, c, k = 1) => s.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })).translateX(x).translateY(y).translateZ(z));
  box(60, 26, 80, 0, 8, 0, "#131a16");
  box(26, 0.2, 40, 0, -4.8, 0, ground, 0.9);
  for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) box(3.4, 0.3, 1.1, i * 8, 17, j * 9, "#fff4e0", 11);
  for (const x of [-1, 1]) box(0.2, 0.7, 70, x * 29, 6, 0, strip, 3.2);
  for (const z of [-1, 1]) box(50, 0.7, 0.2, 0, 6, z * 39, "#ffffff", 2.4);
  return s;
}

// --- contact shade --------------------------------------------------------------------------------------------------
const VS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
class ContactPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const U = { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uScale: { value: 1 } };
    const VIEW = `uniform sampler2D tDepth; uniform mat4 uInv; varying vec2 vUv;
      vec3 at(vec2 uv) { vec4 p = uInv * vec4(uv * 2.0 - 1.0, textureLod(tDepth, uv, 0.0).x * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;
    this.ao = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: U, depthTest: false, depthWrite: false, vertexShader: VS, fragmentShader: `${VIEW}
      uniform vec2 uPx; uniform float uScale;
      void main() {
        // (at a pixel's own middle: half this pass's size, its own middles fall between two pixels, and which one was read
        // changed from column to column: thin lines down every round body)
        vec2 me = (floor(vUv / uPx + 0.25) + 0.5) * uPx;
        vec3 P = at(me);
        if (-P.z > 160.0) { gl_FragColor = vec4(1.0, -P.z, 0.0, 1.0); return; }
        // the surface's way, from whichever neighbours lie on it
        vec3 r = at(me + vec2(uPx.x, 0.0)) - P, l = P - at(me - vec2(uPx.x, 0.0)), u = at(me + vec2(0.0, uPx.y)) - P, d = P - at(me - vec2(0.0, uPx.y));
        vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        ivec2 c4 = ivec2(gl_FragCoord.xy) & 3; float turn = float((c4.x * 5 + c4.y * 11 + (c4.x ^ c4.y) * 3) & 15) / 16.0, sum = 0.0; // (each 4 × 4 block takes all sixteen turns: the blend after evens them out)
        // two sizes at once: tight under a boot, wide along a wall (wider far off, where only the big shapes read)
        float R = 0.42 + 0.018 * -P.z, R2 = R * R;
        for (int i = 0; i < 12; i++) {
          float k = (float(i) + turn) / 12.0, a = 2.39996 * float(i) + 6.2831853 * turn, q = k * R * uScale / -P.z;
          vec2 uv = me + vec2(cos(a), sin(a)) * vec2(q * uPx.x / uPx.y, q);
          vec3 v = at((floor(uv / uPx) + 0.5) * uPx) - P; float dd = dot(v, v), f = max(R2 - dd, 0.0) / R2;
          sum += f * f * max((dot(v, N) - 0.02 - 0.0022 * -P.z) / (sqrt(dd) + 0.02), 0.0);
        }
        gl_FragColor = vec4(clamp(1.0 - sum * 0.3, 0.0, 1.0), -P.z, 0.0, 1.0);
      }` }));
    this.mix = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { ...U, tDiffuse: { value: null }, tAo: { value: this.half.texture }, uHalf: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, vertexShader: VS, fragmentShader: `${VIEW}
      uniform sampler2D tDiffuse, tAo; uniform vec2 uHalf;
      void main() {
        vec4 c = clamp(texture2D(tDiffuse, vUv), 0.0, 400.0); float z = -at(vUv).z, s = 0.0, w = 0.0;
        for (int x = -2; x < 2; x++) for (int y = -2; y < 2; y++) { vec2 a = textureLod(tAo, vUv + (vec2(x, y) + 0.5) * uHalf, 0.0).xy; float k = max(1.0 - abs(a.y - z) / (0.05 * z + 0.08), 0.002); s += a.x * k; w += k; }
        float ao = s / w, l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        // (a light keeps its light; a shaded colour keeps its colour)
        c.rgb *= mix(vec3(ao) + 0.32 * (1.0 - ao) * c.rgb / (l + 0.15) * ao, vec3(1.0), smoothstep(0.9, 2.0, l));
        gl_FragColor = c;
      }` }));
    this.U = U;
  }
  setSize(w, h) {
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.U.uPx.value.set(1 / w, 1 / h);
    this.mix.material.uniforms.uHalf.value.set(1 / Math.max(1, w >> 1), 1 / Math.max(1, h >> 1));
  }
  render(renderer, write, read) {
    const U = this.U;
    (U.tDepth.value = read.depthTexture), U.uInv.value.copy(this.camera.projectionMatrixInverse), (U.uScale.value = this.camera.projectionMatrix.elements[5] / 2);
    renderer.setRenderTarget(this.half);
    this.ao.render(renderer);
    this.mix.material.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.mix.render(renderer);
  }
  dispose() {
    this.half.dispose(), this.ao.material.dispose(), this.mix.material.dispose(), this.ao.dispose(), this.mix.dispose();
  }
}

// --- the grade ------------------------------------------------------------------------------------------------------
const GRADE = /* glsl */ `
uniform sampler2D tDiffuse; uniform float uSat, uVignette, uDim, uTime, uGrain; varying vec2 vUv;
uniform float toneMappingExposure;
/* the lights rolled off, the darks left alone: a curve with a toe takes the red out of every deep green, and this is a green world */
vec3 film(vec3 c) {
  c *= toneMappingExposure;
  float top = max(c.r, max(c.g, c.b)), knee = 0.72;
  if (top <= knee) return c;
  float d = 1.0 - knee, to = 1.0 - d * d / (top + d - knee);
  return mix(c * to / top, vec3(to), 1.0 - 1.0 / (0.16 * (top - to) + 1.0));
}
void main() {
  vec4 c = clamp(texture2D(tDiffuse, vUv), 0.0, 400.0);
  c.rgb = film(c.rgb);
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  // warm in the lights, cool in the shades, a little more contrast through the middle
  c.rgb += (1.0 - l) * (1.0 - l) * vec3(-0.006, 0.0, 0.012) + l * l * vec3(0.014, 0.006, -0.012);
  c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.2);
  c.rgb = clamp(l + uSat * (c.rgb - l), 0.0, 1.0);
  vec2 q = vUv - 0.5;
  c.rgb *= mix(1.0, smoothstep(0.95, 0.25, length(q * vec2(1.1, 1.0))), uVignette) * uDim;
  gl_FragColor = sRGBTransferOETF(c);
  // (the grain goes on last, as the eye sees it: laid on the light itself it would crawl in the darks)
  vec3 p3 = fract(vec3(gl_FragCoord.xyx) * 0.1031 + fract(uTime) * 7.3); p3 += dot(p3, p3.yzx + 33.33);
  gl_FragColor.rgb += (fract((p3.x + p3.y) * p3.z) - 0.5) * uGrain;
}`;

/** The same grade for VR, where it goes into every shader (vr/draw.js): no vignette and no grain over your eyes. */
const TONE = `${GRADE.slice(GRADE.indexOf("vec3 film("), GRADE.indexOf("void main()"))}
vec3 CustomToneMapping( vec3 color ) {
  vec3 c = film( clamp( color, 0.0, 400.0 ) );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c += ( 1.0 - l ) * ( 1.0 - l ) * vec3( -0.006, 0.0, 0.012 ) + l * l * vec3( 0.014, 0.006, -0.012 );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.2 );
  return clamp( l + SAT * ( c - l ), 0.0, 1.0 );
}`;

/** `high`: the sun stands at least this high (°): a small court between tall stands would lie in their shade all day. */
export function createCinema(E, { mood = "golden", at = [0, 0], reach = 40, turn = 0, high = 0, patch = null } = {}) {
  const { scene, renderer, camera, composer } = E, coarse = matchMedia("(pointer: coarse)").matches;
  const u = Object.fromEntries(["uSun", "uZenith", "uHorizon", "uGlow", "uLit", "uShade", "uGround"].map((k) => [k, { value: new THREE.Color() }]));
  Object.assign(u, { uSun: { value: new THREE.Vector3() }, uCover: { value: 0 }, uDisc: { value: 1 }, uStars: { value: 0 }, uFall: { value: new THREE.Vector2(-0.03, 0.005) } });
  const dome = skyMesh(u), skyScene = new THREE.Scene();
  skyScene.add(dome);
  const key = new THREE.DirectionalLight("#fff", 3), hemi = new THREE.HemisphereLight("#fff", "#000", 0.3);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 420;
  key.shadow.normalBias = 0.035;
  key.shadow.bias = -0.00015;
  key.shadow.radius = 2.2;
  scene.add(key, key.target, hemi);
  let cube = null, env = null, M = null, offShadow = null, t = 0, wide = 0;
  const dir = new THREE.Vector3();

  // the picture's passes: contact shade after the scene (it reads the scene's depth), the grade in place of the world's
  for (const rt of [composer.renderTarget1, composer.renderTarget2]) rt.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const contact = new ContactPass(camera);
  composer.insertPass(contact, 1);
  const g = E.grade.material;
  g.fragmentShader = GRADE;
  Object.assign(E.grade.uniforms, { uTime: { value: 0 }, uGrain: { value: 0.014 } });
  g.uniforms = E.grade.uniforms;
  E.tone = TONE;
  g.needsUpdate = true;
  E.bloom.strength = 0.42;
  E.bloom.threshold = 1.7;
  const offLook = E.onLook((L) => (contact.enabled = E.tier >= 2 && L.bloom && !(coarse && L.scale < 0.75)));
  offShadow = E.onShadowSize((size) => {
    key.castShadow = size > 0;
    if (!size || key.shadow.mapSize.x === size) return;
    key.shadow.mapSize.set(size, size);
    key.shadow.map?.dispose();
    key.shadow.map = null;
  });

  function bake() {
    const pm = new THREE.PMREMGenerator(renderer), auto = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    if (M.hall) {
      cube?.dispose(), (cube = null);
      scene.background = new THREE.Color(M.zenith);
      const room = hallScene(M.ground, M.strip), next = pm.fromScene(room, 0.02, 0.1, 200);
      room.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
      env?.dispose(), (env = next);
    } else {
      const size = coarse ? 512 : 1024, next = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      u.uDisc.value = M.stars ? 0 : 1;
      new THREE.CubeCamera(0.1, 100, next).update(renderer, skyScene);
      u.uDisc.value = 0; // (the sun itself lights through its own light: not twice)
      const e = pm.fromScene(skyScene, 0, 0.1, 100);
      cube?.dispose(), env?.dispose();
      (cube = next), (env = e), (scene.background = cube.texture);
    }
    scene.environment = env.texture;
    renderer.toneMapping = auto;
    pm.dispose();
  }
  function setMood(name, patch = null) {
    M = { ...(MOODS[name] ?? MOODS.golden), ...patch };
    const [az, low, color, k] = M.sun, el = Math.max(low, high), a = az * rad + turn;
    dir.set(Math.sin(a) * Math.cos(el * rad), Math.sin(el * rad), Math.cos(a) * Math.cos(el * rad));
    u.uSun.value.copy(dir);
    for (const [k2, v] of [["uZenith", M.zenith], ["uHorizon", M.horizon], ["uGlow", M.glow], ["uLit", M.lit], ["uShade", M.shade], ["uGround", M.ground]]) u[k2].value.set(v);
    M.fall && u.uFall.value.set(...M.fall), (u.uCover.value = M.cover), (u.uStars.value = M.stars ?? 0);
    key.color.set(color), (key.intensity = k);
    hemi.color.set(M.hemi[0]), hemi.groundColor.set(M.hemi[1]), (hemi.intensity = M.hemi[2]);
    scene.environmentIntensity = M.env;
    scene.fog = new THREE.Fog(M.fog, M.hall ? 90 : 220, M.hall ? 420 : 1900);
    E.grade.uniforms.toneMappingExposure.value = M.exposure;
    E.grade.uniforms.uSat.value = M.grade[0];
    E.grade.uniforms.uVignette.value = M.grade[1];
    bake();
  }
  setMood(mood, patch);
  const F = new THREE.Vector3(at[0], 0, at[1]), X = new THREE.Vector3(), Y = new THREE.Vector3(), look = new THREE.Vector3();
  return {
    key,
    hemi,
    contact,
    dir,
    get mood() {
      return M;
    },
    setMood,
    /** Every frame, before it's drawn: the shadows' box over what the camera looks at (`focus`), the grain, the drift. */
    update(dt, focus = null) {
      t += dt;
      E.grade.uniforms.uTime.value = t;
      if (cube) scene.backgroundRotation.y = t * 0.0012;
      if (!key.castShadow) return void (key.position.copy(F).addScaledVector(dir, 160), key.target.position.copy(F), key.target.updateMatrixWorld());
      if (focus) F.copy(focus);
      // how much of the ground the view takes in: a close shot's shadows are sharp, a wide one's still reach its edges
      const d = camera.position.distanceTo(F), want = Math.min(reach, Math.max(9, d * 0.85));
      if (Math.abs(want - wide) > wide * 0.12) {
        wide = want;
        const c = key.shadow.camera;
        (c.left = c.bottom = -wide), (c.right = c.top = wide);
        c.updateProjectionMatrix();
      }
      look.copy(F);
      // (moved by whole texels only, so the edges never swim)
      const texel = (2 * wide) / key.shadow.mapSize.x;
      X.set(0, 1, 0).cross(dir).normalize();
      Y.copy(dir).cross(X);
      const a = Math.round(look.dot(X) / texel) * texel, b = Math.round(look.dot(Y) / texel) * texel;
      look.addScaledVector(X, a - look.dot(X)).addScaledVector(Y, b - look.dot(Y));
      key.position.copy(look).addScaledVector(dir, 200);
      key.target.position.copy(look);
      key.target.updateMatrixWorld();
    },
    dispose() {
      offLook(), offShadow?.();
      contact.dispose(), cube?.dispose(), env?.dispose(), dome.geometry.dispose(), dome.material.dispose();
      scene.remove(key, key.target, hemi);
      (scene.background = null), (scene.environment = null);
    },
  };
}
