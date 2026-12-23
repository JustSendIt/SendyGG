// Ambient life in one draw call: fireflies blinking near the ground, neon motes
// drifting higher up, and floating data glyphs (hex digits, $ and S), all in a
// box that travels with the camera (positions wrap in the vertex shader), so a
// few hundred points feel like a world full of them. Reduced motion freezes
// them in place.
import * as THREE from "three";
import { glowColor } from "./mats.js";

const vert = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCam;
  uniform float uBox;
  uniform float uPx;
  attribute vec4 aSeed;   // x, y, z (0..1), phase
  attribute float aKind;  // 0 firefly, 1 mote, 2 glyph
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vKind;
  varying float vGlyph;
  varying float vAlpha;
  void main() {
    float t = uTime;
    vec3 drift = aKind < 0.5 ? vec3(sin(t * 0.4 + aSeed.w * 6.0), sin(t * 0.7 + aSeed.w * 9.0) * 0.4, cos(t * 0.33 + aSeed.w * 4.0)) * 1.4
               : aKind < 1.5 ? vec3(t * 0.6, sin(t * 0.2 + aSeed.w * 5.0) * 2.0, t * 0.25)
               : vec3(sin(t * 0.15 + aSeed.w * 3.0) * 2.0, t * 0.35, cos(t * 0.12 + aSeed.w * 7.0) * 2.0);
    vec3 local = aSeed.xyz * uBox + drift;
    // wrap round the camera
    vec3 p = uCam + mod(local - uCam + uBox * 0.5, uBox) - uBox * 0.5;
    p.y = aKind < 0.5 ? 0.4 + aSeed.y * 3.5 + drift.y : aKind < 1.5 ? 3.0 + mod(aSeed.y * 28.0 + drift.y, 28.0) : 1.5 + mod(aSeed.y * 14.0 + drift.y, 14.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = aKind < 0.5 ? 0.22 : aKind < 1.5 ? 0.3 : 0.55;
    gl_PointSize = size * uPx / max(1.0, -mv.z);
    vColor = aColor;
    vKind = aKind;
    vGlyph = floor(aSeed.w * 16.0);
    float blink = aKind < 0.5 ? smoothstep(0.2, 1.0, sin(t * (1.2 + aSeed.w * 2.0) + aSeed.w * 30.0)) : 1.0;
    float near = smoothstep(uBox * 0.5, uBox * 0.3, length(p.xz - uCam.xz));
    vAlpha = blink * near * smoothstep(2.5, 9.0, -mv.z); // nothing big and blurry right in front of the lens
  }`;
const frag = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec3 vColor;
  varying float vKind;
  varying float vGlyph;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a;
    if (vKind > 1.5) {
      vec2 uv = (vec2(mod(vGlyph, 4.0), 3.0 - floor(vGlyph / 4.0)) + vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)) / 4.0;
      a = texture2D(uAtlas, uv).r * 0.5;
    } else {
      a = smoothstep(0.5, 0.0, length(c));
      a *= a;
    }
    a *= vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a * 2.5, a);
  }`;

export function buildAmbient(scene, atlas, { count = { firefly: 160, mote: 140, glyph: 70 } } = {}) {
  const n = count.firefly + count.mote + count.glyph;
  const seed = new Float32Array(n * 4), kind = new Float32Array(n), col = new Float32Array(n * 3);
  const C = { firefly: [new THREE.Color("#d8ff6a")], mote: [new THREE.Color(glowColor("#ff2bd6")), new THREE.Color("#00e5ff"), new THREE.Color("#a45cff")], glyph: [new THREE.Color("#c6f000"), new THREE.Color("#9fe0ff")] };
  let i = 0;
  let s = 12345;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [k, kc] of [["firefly", 0], ["mote", 1], ["glyph", 2]]) {
    for (let j = 0; j < count[k]; j++, i++) {
      seed.set([r(), r(), r(), r()], i * 4);
      kind[i] = kc;
      const c = C[k][Math.floor(r() * C[k].length)];
      col.set([c.r, c.g, c.b], i * 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  geo.setAttribute("aKind", new THREE.BufferAttribute(kind, 1));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  const uniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: 90 }, uPx: { value: 600 }, uAtlas: { value: atlas } };
  const pts = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.name = "Neon_ambient";
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  scene.add(pts);
  return {
    points: pts,
    update(t, camera, heightPx, frozen) {
      if (!frozen) uniforms.uTime.value = t;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uPx.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
    },
  };
}
