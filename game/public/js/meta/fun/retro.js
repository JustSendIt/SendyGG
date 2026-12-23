// Retro mode (the Konami code, UNIVERSE.md §1.6 and §4): a CRT pass at the end
// of the world's composer. The picture gets a slight pixelation, scanlines on
// the pixel rows, a phosphor mask, a gentle curve and vignette, and a colour
// shift that grows toward the edges. A faint flicker and a slow rolling band
// make it feel like a TV in a 1990s bedroom; under reduced motion both stay
// still. It reads the grade's output, which is already display-encoded.
import * as THREE from "three";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { reducedMotion } from "../../engine/loop.js";

const CrtShader = {
  name: "MetaCRT",
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uPix: { value: 2.5 },
    uTime: { value: 0 },
    uFlicker: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uPix;
    uniform float uTime;
    uniform float uFlicker;
    varying vec2 vUv;
    vec2 bend(vec2 uv) {
      uv = uv * 2.0 - 1.0;
      vec2 off = abs(uv.yx) / vec2(8.0, 6.0);
      uv += uv * off * off;
      return uv * 0.5 + 0.5;
    }
    void main() {
      vec2 uv = bend(vUv);
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.012, 0.008, 0.03, 1.0); return; }
      vec2 cells = uRes / uPix;
      vec2 puv = (floor(uv * cells) + 0.5) / cells;
      vec2 d = uv - 0.5;
      float k = dot(d, d);
      vec2 shift = vec2(uPix / uRes.x, 0.0) * (0.45 + 2.2 * k);
      vec3 c = vec3(texture2D(tDiffuse, puv + shift).r, texture2D(tDiffuse, puv).g, texture2D(tDiffuse, puv - shift).b);
      // scanlines between the rows of big pixels, a little phosphor bloom on bright rows
      float row = fract(uv.y * cells.y);
      float line = smoothstep(0.0, 0.35, row) * smoothstep(1.0, 0.65, row);
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c *= mix(0.62 + 0.25 * lum, 1.0, line);
      // the aperture grille: RGB stripes, barely there
      float m = mod(floor(gl_FragCoord.x), 3.0);
      c *= vec3(m == 0.0 ? 1.07 : 0.95, m == 1.0 ? 1.07 : 0.95, m == 2.0 ? 1.07 : 0.95);
      // a gentle vignette and the tube's flicker and rolling band
      c *= mix(1.0, smoothstep(1.05, 0.25, length(d * vec2(1.15, 1.0)) * 1.3), 0.55);
      float band = smoothstep(0.06, 0.0, abs(fract(uv.y * 0.6 - uTime * 0.11) - 0.5));
      c *= 1.0 + uFlicker * (0.014 * sin(uTime * 61.0) + 0.05 * band);
      gl_FragColor = vec4(c * 1.1, 1.0);
    }`,
};

/** A CRT pass for a composer (off until on()). Keeps its resolution from the composer's setSize. */
export function crtPass(renderer) {
  const pass = new ShaderPass(CrtShader);
  pass.enabled = false;
  const u = pass.uniforms;
  pass.setSize = (w, h) => {
    u.uRes.value.set(w, h);
    u.uPix.value = Math.max(2, Math.round(2.4 * (renderer?.getPixelRatio?.() ?? 1)));
  };
  pass.tick = (t) => {
    const still = reducedMotion();
    u.uFlicker.value = still ? 0 : 1;
    if (!still) u.uTime.value = t;
  };
  return pass;
}

/** Retro mode on the world's composer: { set(on), on, tick(t) }. */
export function attachRetro(world) {
  const eng = world.engine;
  const pass = crtPass(eng.renderer);
  eng.composer.addPass(pass);
  eng.resize(true);
  return {
    pass,
    get on() {
      return pass.enabled;
    },
    set(on) {
      pass.enabled = Boolean(on);
      document.documentElement.classList.toggle("meta-retro", pass.enabled);
    },
    tick(t) {
      if (pass.enabled) pass.tick(t);
    },
  };
}
