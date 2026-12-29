// The Holo Moon (UNIVERSE.md §4 "The Holo Moon"): the Send Moon is hollow, and inside it is a club. Its one small door
// is on the dark side, the far side that always faces out to space (moonorbit.js), at the end of a short neon tunnel
// with a porch to land on. Inside, under a dome that is all one light show, a hologram Sendling DJ bounces behind the
// decks under the Crescent, lasers sweep the room, light washes roll over the crowd of hologram Sendlings, rings
// hang over an LED dance floor that lights up under every dancer, and confetti falls on the drop.
//
// The set (moonshow.js) runs on the server's clock, so every screen in the club sees and hears the same beat, the
// same laser pattern and the same drop at the same moment. Stand still on the dance floor and you dance on the beat;
// so does everyone else standing there, on every screen (each screen applies the same rule to the players it draws).
//
// Calm lights (the 💡 pill, on by default under reduced motion) takes out the strobe and every beat flash, slows the
// lasers and the dome, and keeps the light steady; party lights never flash more than three times a second either.
// Reduced motion stills it all. Phones get fewer lasers, a smaller crowd and no light washes.
//
//   const holo = createHoloMoon({ meta, H, now });   holo.update(dt, t, reduced, pose)   (space.js, every frame)
//   H: moonorbit.js hollowOf(sky.moon); now(): the server's clock (ms); pose: the moon's { x, y, z, yaw }
import * as THREE from "three";
import { P, save } from "../state.js";
import { toast } from "../ui.js";
import { fileUrl, getManifest, loadGLB } from "./assets.js";
import { bakeSendling } from "./lod.js";
import { PAL, neon, toy } from "./mats.js";
import { createClubSound } from "./holomoon-sound.js";
import { toMoon } from "./moonorbit.js";
import { BEAT_MS, flashAt, pulseAt, showAt } from "./moonshow.js";
import { hide } from "../onpage.js";

let Music = null;
import("../engine/music.js").then((m) => (Music = m.Music)).catch(() => {});

const TAU = Math.PI * 2;
/** The show's colours (pal() in the shaders): acid green, white, Robinhood green, mint, lime. */
const SHOW = [PAL.acid, PAL.white, "#00c805", "#3ddc84", PAL.lime];
const DANCERS = 16; // the dance floor lights up under this many at once
// SendRH's neon, as a loop of five: acid green → white → Robinhood green → mint → lime (on the club's near-black; the
// CPU's own colours in hueCol below are the same loop)
const PALETTE = /* glsl */ `
  vec3 pal(float h) {
    h = fract(h) * 5.0;
    float f = smoothstep(0.0, 1.0, fract(h));
    vec3 c0 = vec3(0.78, 0.94, 0.0), c1 = vec3(0.96, 0.97, 0.94), c2 = vec3(0.0, 0.78, 0.02), c3 = vec3(0.24, 0.86, 0.52), c4 = vec3(0.62, 0.91, 0.12);
    if (h < 1.0) return mix(c0, c1, f);
    if (h < 2.0) return mix(c1, c2, f);
    if (h < 3.0) return mix(c2, c3, f);
    if (h < 4.0) return mix(c3, c4, f);
    return mix(c4, c0, f);
  }`;
const COMMON = /* glsl */ `
  uniform float uSync, uBeatF, uPhase, uPulse, uFlash, uEnergy, uHue, uCalm, uMove, uGain;
  ${PALETTE}`;
const posVert = /* glsl */ `
  varying vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// --- the dome: the whole sky of the club is one light show -------------------------------------------------------
const domeFrag = /* glsl */ `
  ${COMMON}
  uniform float uPat, uLite;
  uniform vec4 uDoor;
  varying vec3 vP;
  void main() {
    if (abs(vP.x) < uDoor.x && vP.y > uDoor.y && vP.y < uDoor.z && vP.z > 0.0) discard;
    vec3 d = normalize(vP);
    float T = uSync * uMove * (uCalm > 0.5 ? 0.25 : 1.0);
    float th = atan(d.x, d.z);
    float r = (1.5708 - asin(clamp(d.y, -1.0, 1.0))) / 1.5708; // 0 at the zenith, 1 at the horizon
    vec3 col;
    if (uPat < 0.5) {
      // the tunnel: rings flowing out of the zenith, twisting
      float k = log(r + 0.04);
      float v = sin(k * 14.0 - T * 3.0 + th * 3.0), w = sin(th * 6.0 + k * 6.0 + T * 0.7);
      col = pal(uHue + k * 0.15 + 0.1 * w) * smoothstep(0.2, 1.0, v) * (0.6 + 0.4 * w);
    } else if (uPat < 1.5) {
      // petals: an eight-fold kaleidoscope
      float a = abs(mod(th + T * 0.15, 0.7854) - 0.3927);
      float p = sin(a * 18.0 + r * 22.0 - T * 2.0) * cos(r * 9.0 + T);
      col = pal(uHue + r * 0.4 + a) * smoothstep(0.25, 0.9, p);
    } else if (uPat < 2.5 || uLite > 0.5) {
      // waves of colour rolling over the dome
      float v = sin(d.x * 6.0 + T) + sin(d.z * 5.0 - T * 0.8) + sin((d.x + d.y) * 7.0 + T * 1.3);
      col = pal(uHue + v * 0.12) * (0.35 + 0.65 * smoothstep(-0.3, 1.0, sin(v * 3.0)));
    } else {
      // stars streaming out of the zenith
      vec2 g = vec2(th * 6.0, log(r + 0.02) * 6.0 - T * 2.5);
      vec2 id = floor(g), f = fract(g) - 0.5;
      float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
      col = pal(uHue + h * 0.3) * smoothstep(0.12, 0.0, length(f * vec2(1.0, 0.35))) * step(0.6, h) * 2.0 + pal(uHue + 0.5) * 0.06;
    }
    col *= (0.3 + 0.7 * uPulse * uEnergy) * (0.35 + 0.65 * smoothstep(-0.45, 0.25, d.y)) * (uCalm > 0.5 ? 0.6 : 1.0);
    col += pal(uHue + 0.5) * exp(-r * r * 60.0) * 1.2;
    col += vec3(0.9, 0.95, 1.0) * uFlash * 0.4;
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

// --- the floor: a dark field with rings running to the stage, and the LED dance floor -------------------------------
const floorFrag = /* glsl */ `
  ${COMMON}
  uniform float uPat;
  uniform vec3 uDance;
  uniform vec4 uDancers[${DANCERS}];
  varying vec3 vP;
  void main() {
    vec2 p = vP.xz;
    float rr = length(p);
    float slow = uMove * (uCalm > 0.5 ? 0.3 : 1.0);
    vec3 col = vec3(0.012, 0.018, 0.01);
    float ring = smoothstep(0.06, 0.0, abs(fract(rr / 9.0 - uSync * 0.25 * slow) - 0.5) - 0.44);
    col += pal(uHue + rr * 0.004) * ring * 0.1 * (0.5 + 0.5 * uPulse);
    vec2 q = p - uDance.xy;
    float dr = length(q);
    if (dr < uDance.z) {
      vec2 f = fract(q / 2.4) - 0.5;
      vec2 c = (floor(q / 2.4) + 0.5) * 2.4;
      float cr = length(c), ca = atan(c.y, c.x);
      float tile = smoothstep(0.5, 0.43, max(abs(f.x), abs(f.y)));
      float b = uBeatF * slow, v;
      if (uCalm > 0.5) v = 0.5 + 0.5 * sin(cr * 0.18 - b * 0.8 + ca);
      else if (uPat < 0.5) v = smoothstep(4.0, 0.0, abs(cr - uPhase * uDance.z)) + 0.15;
      else if (uPat < 1.5) v = step(0.5, fract(ca / 6.2832 * 8.0 - b * 0.5));
      else if (uPat < 2.5) v = mod(floor(c.x / 2.4) + floor(c.y / 2.4) + floor(uBeatF), 2.0);
      else v = smoothstep(0.3, 0.9, sin(ca * 3.0 + cr * 0.25 - b * 1.5708));
      vec3 led = pal(uHue + cr * 0.01 + v * 0.2) * (0.1 + v * 0.75 * (0.6 + 0.4 * uPulse));
      for (int i = 0; i < ${DANCERS}; i++) {
        vec4 m = uDancers[i];
        if (m.z < 0.5) continue;
        float dd = length(c - m.xy);
        led += vec3(0.85, 1.0, 0.6) * smoothstep(2.8, 1.0, dd) * 1.1;
        led += pal(uHue + 0.33) * smoothstep(0.9, 0.0, abs(dd - uPhase * 7.0)) * (1.0 - uPhase) * 0.9 * (uCalm > 0.5 ? 0.0 : 1.0);
      }
      col = mix(col, led, tile);
      col += pal(uHue) * smoothstep(0.7, 0.0, abs(dr - uDance.z + 0.4)) * 1.6;
    }
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

// --- beams: lasers (thin) and light washes (wide), additive, instanced -------------------------------------------
const beamVert = /* glsl */ `
  attribute vec4 aCol;
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vNear;
  void main() {
    vUv = uv;
    vCol = aCol;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vNear = smoothstep(3.0, 18.0, -mv.z); // a beam right by the camera fades, never a screenful of light
    gl_Position = projectionMatrix * mv;
  }`;
const laserFrag = /* glsl */ `
  uniform float uGain;
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vNear;
  void main() {
    float across = clamp(1.0 - abs(vUv.x - 0.5) * 2.0, 0.0, 1.0); // (pow of a negative is NaN: an edge sample can fall outside)
    float a = (pow(across, 8.0) + pow(across, 2.0) * 0.2) * (1.0 - vUv.y) * smoothstep(0.0, 0.01, vUv.y) * vCol.a * vNear;
    gl_FragColor = vec4(vCol.rgb * a * uGain, 1.0);
  }`;
const washFrag = /* glsl */ `
  uniform float uGain;
  varying vec2 vUv;
  varying vec4 vCol;
  varying float vNear;
  void main() {
    // clamped: with MSAA an edge sample can read vUv.y a hair past 1, and pow of a negative is NaN, which bloom smears
    // over the whole screen (a black frame from anywhere the washes are in view)
    float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6) * 0.045 * vCol.a * vNear;
    gl_FragColor = vec4(vCol.rgb * a * uGain, 1.0);
  }`;

// --- glow: neon things lit by the show (rings, frames, woofers, the Crescent's LEDs) --------------------------------
const glowVert = /* glsl */ `
  attribute vec4 aCol;
  varying vec2 vUv;
  varying vec4 vCol;
  void main() {
    vUv = uv;
    vCol = aCol;
    #ifdef USE_INSTANCING
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    #else
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #endif
  }`;
const glowFrag = /* glsl */ `
  ${COMMON}
  uniform float uLed;
  varying vec2 vUv;
  varying vec4 vCol;
  void main() {
    vec3 col = vCol.rgb * vCol.a;
    if (uLed > 0.0) {
      // the Crescent: LED segments, a chase running round it
      float seg = smoothstep(0.5, 0.38, abs(fract(vUv.x * 48.0) - 0.5));
      float run = fract(vUv.x * 3.0 * uLed - uBeatF * 0.5 * uMove * (uCalm > 0.5 ? 0.3 : 1.0));
      col = pal(uHue + vUv.x) * seg * (0.35 + 1.4 * pow(run, 6.0) * (0.6 + 0.4 * uPulse));
    }
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

// --- the holograms: the crowd and the DJ, Sendlings made of light that bounce on the beat ------------------------
const holoVert = /* glsl */ `
  ${COMMON}
  attribute vec4 aHolo; // hue, seed, bounce, 0
  varying vec3 vN, vV;
  varying float vY, vHue;
  void main() {
    vec3 p = position;
    float off = step(0.5, aHolo.y) * 0.5; // half the crowd bounces on the off-beat
    float j = uCalm > 0.5 ? 0.25 * (0.5 + 0.5 * sin(uSync * 1.6 + aHolo.y * 6.28)) : exp(-fract(uBeatF + off) * 6.0) * (0.4 + 0.6 * uEnergy);
    j *= uMove * aHolo.z;
    p.y *= 1.0 + 0.1 * j;
    p.xz *= 1.0 - 0.04 * j;
    p.y += j * 0.55;
    vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vV = cameraPosition - w.xyz;
    vY = position.y;
    vHue = aHolo.x;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const holoFrag = /* glsl */ `
  ${COMMON}
  varying vec3 vN, vV;
  varying float vY, vHue;
  void main() {
    float fr = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.0);
    float scan = 0.7 + 0.3 * sin(vY * 38.0 - uSync * 6.0 * uMove);
    vec3 col = pal(vHue + uHue) * (0.18 + 1.5 * fr) * scan * (0.6 + 0.4 * uPulse);
    gl_FragColor = vec4(col * uGain, 1.0);
  }`;

// --- confetti on the drop -----------------------------------------------------------------------------------------
const confVert = /* glsl */ `
  attribute vec4 aSeed; // x, z, speed, hue
  uniform float uT, uK, uPx, uTop, uH;
  varying float vHue, vTw;
  void main() {
    float fall = mod(uT * aSeed.z + aSeed.w * 97.0, uH);
    vec3 p = vec3(aSeed.x + sin(uT * 1.3 + aSeed.w * 40.0) * 1.5, uTop - fall, aSeed.y + cos(uT * 1.1 + aSeed.w * 30.0) * 1.5);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPx * 0.22 / max(1.0, -mv.z), 1.5, 10.0) * uK;
    vHue = aSeed.w;
    vTw = 0.6 + 0.4 * sin(uT * 9.0 + aSeed.w * 80.0);
  }`;
const confFrag = /* glsl */ `
  uniform float uGain;
  varying float vHue, vTw;
  ${PALETTE}
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (max(abs(c.x), abs(c.y)) > 0.42) discard;
    gl_FragColor = vec4(pal(vHue) * vTw * 1.4 * uGain, 1.0);
  }`;

/** One beam: two crossed quads along +y, a metre long and a metre wide (scaled per beam), uv.y along it. */
function beamGeometry() {
  const g = new THREE.BufferGeometry();
  const P2 = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5];
  const UV = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  g.setAttribute("position", new THREE.Float32BufferAttribute(P2, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}
/** A door frame: two posts and a lintel, w wide and h tall, t thick, at z 0. */
function frameGeometry(w, h, t) {
  const parts = [
    new THREE.BoxGeometry(t, h, t).translate(-w / 2, h / 2, 0),
    new THREE.BoxGeometry(t, h, t).translate(w / 2, h / 2, 0),
    new THREE.BoxGeometry(w + t, t, t).translate(0, h, 0),
  ];
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  for (const p of parts) {
    const base = pos.length / 3;
    pos.push(...p.attributes.position.array);
    uv.push(...p.attributes.uv.array);
    idx.push(...p.index.array.map((i) => i + base));
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** A neon sign from text, on a canvas (the game's display font when it has loaded). */
function signTexture(text, w = 2048, h = 512) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-disp").trim() || "Impact, sans-serif";
  g.font = `${Math.round(h * 0.62)}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  // white letters in an acid-green glow (SendRH's)
  g.shadowColor = PAL.acid;
  g.shadowBlur = h * 0.12;
  g.lineWidth = h * 0.05;
  g.strokeStyle = PAL.acid;
  g.strokeText(text, w / 2, h * 0.54);
  g.shadowColor = PAL.acid;
  g.fillStyle = PAL.white;
  g.fillText(text, w / 2, h * 0.54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** mulberry32: the crowd stands in the same places on every screen. */
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param o.meta  the world's API (world.js)
 * @param o.H     moonorbit.js hollowOf(sky.moon): the club's shape, in the moon's frame
 * @param o.now   () => the server's clock, ms
 */
export function createHoloMoon({ meta, H, now }) {
  const { scene, camera, player, labels, engine: eng } = meta;
  const tier = eng.tier;
  const rig = new THREE.Group();
  rig.name = "holoMoon";
  scene.add(rig);
  const { floorY, floorR, door, porch, stage, booth, dance } = H;
  const stageBack = stage.z0 + 3;

  // the show's uniforms, shared by every material here
  const U = {
    uSync: { value: 0 },
    uBeatF: { value: 0 },
    uPhase: { value: 0 },
    uPulse: { value: 0 },
    uFlash: { value: 0 },
    uEnergy: { value: 0.5 },
    uHue: { value: 0 },
    uCalm: { value: 0 },
    uMove: { value: 1 },
    uGain: { value: 1 },
  };
  const shader = (frag, extra = {}, opts = {}) => new THREE.ShaderMaterial({ uniforms: { ...U, ...extra }, vertexShader: opts.vert ?? posVert, fragmentShader: frag, fog: false, ...opts.mat });
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
  const doorU = { value: new THREE.Vector4(door.w / 2, floorY - 0.5, floorY + door.h, 0) };

  // --- the dome and the floor ----------------------------------------------------------------------------------------
  const domeU = { uPat: { value: 0 }, uLite: { value: tier <= 1 ? 1 : 0 }, uDoor: doorU };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(H.Ri, tier >= 3 ? 72 : 48, tier >= 3 ? 40 : 28, 0, TAU, 0, Math.acos(floorY / H.Ri)), shader(domeFrag, domeU, { mat: { side: THREE.BackSide } }));
  dome.name = "holoDome";
  dome.renderOrder = -2;
  rig.add(dome);
  const floorU = { uPat: { value: 0 }, uDance: { value: new THREE.Vector3(dance.x, dance.z, dance.r) }, uDancers: { value: Array.from({ length: DANCERS }, () => new THREE.Vector4()) } };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(floorR + 0.5, 96).rotateX(-Math.PI / 2).translate(0, floorY, 0), shader(floorFrag, floorU));
  floor.name = "holoFloor";
  rig.add(floor);

  // --- the door: the tunnel through the shell, its frames, the porch, the sign, the light spilling out -----------------
  const dark = toy("#14170f", { rough: 0.55, rim: PAL.acid, rimStrength: 0.25 });
  const len = door.z1 - door.z0;
  const tunnel = new THREE.Group();
  tunnel.name = "holoDoor";
  const box = (w, h, d, x, y, z, mat = dark) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    tunnel.add(m);
    return m;
  };
  const T = 1.2;
  box(T, door.h + T, len, -door.w / 2 - T / 2, floorY + (door.h + T) / 2, door.z0 + len / 2);
  box(T, door.h + T, len, door.w / 2 + T / 2, floorY + (door.h + T) / 2, door.z0 + len / 2);
  box(door.w + 2 * T, T, len, 0, floorY + door.h + T / 2, door.z0 + len / 2);
  box(porch.w, 1, porch.z1 - door.z0, 0, floorY - 0.5, (door.z0 + porch.z1) / 2);
  for (const sx of [-1, 1]) {
    box(0.18, 0.18, porch.z1 - door.z0, (sx * porch.w) / 2, floorY + 0.05, (door.z0 + porch.z1) / 2, neon(PAL.white, 3));
    box(0.14, 0.14, len, sx * (door.w / 2 - 0.1), floorY + door.h - 0.1, door.z0 + len / 2, neon(PAL.acid, 3));
  }
  // the frames along the tunnel light up one after another, running in to the club on the beat
  const FRAMES = 7;
  const frameCol = new THREE.InstancedBufferAttribute(new Float32Array(FRAMES * 4), 4);
  const frameGeo = frameGeometry(door.w - 0.6, door.h - 0.6, 0.35);
  frameGeo.setAttribute("aCol", frameCol);
  const frames = new THREE.InstancedMesh(frameGeo, shader(glowFrag, { uLed: { value: 0 } }, { vert: glowVert }), FRAMES);
  frames.name = "holoFrames";
  const fm = new THREE.Matrix4();
  for (let i = 0; i < FRAMES; i++) frames.setMatrixAt(i, fm.makeTranslation(0, floorY, porch.z1 - 2 - (i / (FRAMES - 1)) * (porch.z1 - door.z0 - 3)));
  tunnel.add(frames);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(24, 6), new THREE.MeshBasicMaterial({ map: signTexture("HOLO MOON"), ...additive, fog: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
  sign.position.set(0, floorY + door.h + 5, Math.sqrt(H.R * H.R - (floorY + door.h + 5) ** 2) + 1); // on the shell, over the door
  tunnel.add(sign);
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(door.w, door.h), new THREE.MeshBasicMaterial({ ...additive, fog: false, color: new THREE.Color(PAL.acid).multiplyScalar(0.35) }));
  spill.position.set(0, floorY + door.h / 2, door.z1 - 0.5);
  tunnel.add(spill);
  const porchMark = new THREE.Object3D();
  porchMark.position.set(0, floorY + door.h + 9, porch.z1);
  tunnel.add(porchMark);
  rig.add(tunnel);
  const doorTag = document.createElement("div");
  doorTag.className = "sky-tag sky-tag-moon";
  doorTag.textContent = "🪩 The Holo Moon · the way in";
  const doorLabel = labels.add({ anchor: porchMark, el: doorTag, far: 700, priority: 2 });

  // --- the stage: the platform, the booth and its decks, the speaker stacks, the Crescent, the sign -------------------
  const st = new THREE.Group();
  st.name = "holoStage";
  const sbox = (b, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), mat);
    m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    st.add(m);
    return m;
  };
  sbox(stage, dark);
  sbox(booth, toy(PAL.ink2, { rough: 0.35, rim: PAL.white, rimStrength: 0.5 }));
  const edge = new THREE.Mesh(new THREE.BoxGeometry(stage.x1 - stage.x0, 0.22, 0.22), neon(PAL.white, 3.2));
  edge.position.set(0, stage.y1, stage.z1);
  st.add(edge);
  const front = new THREE.Mesh(new THREE.BoxGeometry(booth.x1 - booth.x0, 0.2, 0.2), neon(PAL.acid, 3.2));
  front.position.set(0, booth.y1 - 0.1, booth.z1 + 0.05);
  st.add(front);
  const decks = [];
  for (const sx of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.25, 32), toy(PAL.void, { rough: 0.2, rim: PAL.acid, rimStrength: 0.8 }));
    d.position.set(sx * 3.4, booth.y1 + 0.13, (booth.z0 + booth.z1) / 2);
    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.08, 1.2), neon(PAL.acid, 3));
    dot.position.set(0, 0.15, 0.9);
    d.add(dot);
    st.add(d);
    decks.push(d);
  }
  // speaker stacks with woofers that kick
  const WOOF = 6;
  const woofCol = new THREE.InstancedBufferAttribute(new Float32Array(WOOF * 4), 4);
  const woofGeo = new THREE.TorusGeometry(1.7, 0.22, 8, 40);
  woofGeo.setAttribute("aCol", woofCol);
  const woofers = new THREE.InstancedMesh(woofGeo, shader(glowFrag, { uLed: { value: 0 } }, { vert: glowVert }), WOOF);
  const woofAt = [];
  for (const sx of [-1, 1]) {
    const x = sx * (stage.x1 - 4);
    sbox({ x0: x - 3.5, x1: x + 3.5, y0: stage.y1, y1: stage.y1 + 13, z0: stage.z1 - 8, z1: stage.z1 - 3 }, dark);
    for (let k = 0; k < 3; k++) woofAt.push(new THREE.Vector3(x, stage.y1 + 2.4 + k * 4.2, stage.z1 - 2.9));
  }
  st.add(woofers);
  // the Crescent: two arcs of LEDs framing the DJ, chasing opposite ways
  const crescentC = new THREE.Vector3(0, stage.y1 + 26, stageBack);
  for (const [rad, way] of [[34, 1], [27, -1]]) {
    const arc = TAU - 1.4;
    const g = new THREE.TorusGeometry(rad, rad > 30 ? 1.5 : 1.0, 10, 160, arc);
    const m = new THREE.Mesh(g, shader(glowFrag, { uLed: { value: way } }, { vert: glowVert }));
    g.setAttribute("aCol", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4));
    m.position.copy(crescentC);
    m.rotation.z = -Math.PI / 2 + 0.7;
    st.add(m);
  }
  const headline = new THREE.Mesh(new THREE.PlaneGeometry(44, 11), new THREE.MeshBasicMaterial({ map: signTexture("SEND IT"), ...additive, fog: false, color: new THREE.Color(1.8, 1.8, 1.8) }));
  headline.position.set(0, crescentC.y + 42, stageBack);
  st.add(headline);
  rig.add(st);

  // --- the lights: lasers from the Crescent and round the floor, washes from the dome's rim ----------------------------
  const NL = tier >= 3 ? 48 : tier === 2 ? 32 : 16;
  const NW = tier >= 2 ? 8 : 0;
  const laserCol = new THREE.InstancedBufferAttribute(new Float32Array(NL * 4), 4);
  const lgeo = beamGeometry();
  lgeo.setAttribute("aCol", laserCol);
  const lasers = new THREE.InstancedMesh(lgeo, shader(laserFrag, {}, { vert: beamVert, mat: additive }), NL);
  lasers.name = "holoLasers";
  lasers.frustumCulled = false;
  rig.add(lasers);
  const emit = []; // where each laser starts: half on the Crescent, half round the floor's edge
  for (let i = 0; i < NL; i++) {
    if (i < NL / 2) {
      const a = -Math.PI / 2 + 0.7 + ((i + 0.5) / (NL / 2)) * (TAU - 1.4);
      emit.push(new THREE.Vector3(crescentC.x + Math.cos(a) * 34, crescentC.y + Math.sin(a) * 34, crescentC.z + 1.5));
    } else {
      const a = ((i - NL / 2 + 0.5) / (NL / 2)) * TAU;
      emit.push(new THREE.Vector3(Math.sin(a) * (floorR - 5), floorY + 1.2, Math.cos(a) * (floorR - 5)));
    }
  }
  let washes = null, washCol = null;
  if (NW) {
    washCol = new THREE.InstancedBufferAttribute(new Float32Array(NW * 4), 4);
    const wgeo = new THREE.CylinderGeometry(1, 0.04, 1, 24, 1, true).translate(0, 0.5, 0).rotateX(Math.PI); // apex at 0, opening along −y
    wgeo.setAttribute("aCol", washCol);
    washes = new THREE.InstancedMesh(wgeo, shader(washFrag, {}, { vert: beamVert, mat: additive }), NW);
    washes.name = "holoWashes";
    washes.frustumCulled = false;
    rig.add(washes);
  }

  // --- the rings over the dance floor ---------------------------------------------------------------------------------------
  const RINGS = 5;
  const ringCol = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 4), 4);
  const rgeo = new THREE.TorusGeometry(1, 0.022, 6, 128);
  rgeo.setAttribute("aCol", ringCol);
  const rings = new THREE.InstancedMesh(rgeo, shader(glowFrag, { uLed: { value: 0 } }, { vert: glowVert, mat: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } }), RINGS);
  rings.name = "holoRings";
  rings.frustumCulled = false;
  rig.add(rings);

  // --- the hologram crowd and DJ -------------------------------------------------------------------------------------------------
  const NC = tier >= 3 ? 90 : tier === 2 ? 60 : 24;
  let crowd = null, dj = null;
  const djAt = new THREE.Vector3(0, booth.y1 - 1.5, booth.z0 - 3.5);
  async function holograms() {
    let body = null;
    const ent = getManifest().avatar;
    if (ent?.file) {
      const g = await loadGLB(fileUrl(ent.file)).catch(() => null);
      if (g) body = bakeSendling(g, 1.8).body;
    }
    if (!body) body = new THREE.CapsuleGeometry(0.45, 0.8, 4, 12).translate(0, 0.85, 0);
    const mat = shader(holoFrag, {}, { vert: holoVert, mat: additive });
    const make = (n, hue) => {
      const geo = body.clone();
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      geo.setAttribute("aHolo", a);
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.frustumCulled = false;
      for (let i = 0; i < n; i++) a.setXYZW(i, hue(i), (i * 0.618) % 1, 1, 0);
      return im;
    };
    const r = rng(0x5e4d);
    crowd = make(NC, () => r());
    crowd.name = "holoCrowd";
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < NC; i++) {
      // round the dance floor and back toward the door, never in the walk from the door to the floor, facing the stage
      let x, z;
      for (let k = 0; k < 20; k++) {
        const a = r() * TAU, d = dance.r * (0.25 + 0.95 * Math.sqrt(r()));
        x = dance.x + Math.sin(a) * d;
        z = dance.z + Math.cos(a) * d;
        if (Math.abs(x) > 7 || z < dance.z) break;
      }
      const yaw = Math.atan2(0 - x, stage.z1 - z);
      m.compose(p.set(x, floorY, z), q.setFromAxisAngle(up, yaw), s.setScalar(0.95 + r() * 0.25));
      crowd.setMatrixAt(i, m);
    }
    rig.add(crowd);
    dj = make(1, () => 0.15);
    dj.name = "holoDJ";
    dj.geometry.attributes.aHolo.setXYZW(0, 0.15, 0, 0.35, 0);
    dj.setMatrixAt(0, m.compose(djAt, q.identity(), s.setScalar(8)));
    rig.add(dj);
  }
  holograms().catch((e) => console.error("the Holo Moon's holograms could not load", e));

  // --- confetti ----------------------------------------------------------------------------------------------------------------
  const NF = tier >= 3 ? 700 : tier === 2 ? 400 : 150;
  const confGeo = new THREE.BufferGeometry();
  const seeds = new Float32Array(NF * 4);
  const cr = rng(0xc0ff);
  for (let i = 0; i < NF; i++) {
    const a = cr() * TAU, d = Math.sqrt(cr()) * dance.r * 1.1;
    seeds.set([dance.x + Math.sin(a) * d, dance.z + Math.cos(a) * d, 2.5 + cr() * 3, cr()], i * 4);
  }
  confGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  confGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(NF * 3), 3));
  const confU = { uT: { value: 0 }, uK: { value: 0 }, uPx: { value: 600 }, uTop: { value: floorY + 70 }, uH: { value: 70 }, uGain: U.uGain };
  const confetti = new THREE.Points(confGeo, new THREE.ShaderMaterial({ uniforms: confU, vertexShader: confVert, fragmentShader: confFrag, ...additive, fog: false }));
  confetti.name = "holoConfetti";
  confetti.frustumCulled = false;
  rig.add(confetti);

  // --- calm lights and Zero-G: the pills, and the warning the first time in -------------------------------------------------
  const layer = meta.host.querySelector(".meta-layer");
  const pills = document.createElement("div");
  pills.className = "club-pills";
  pills.hidden = true;
  const pill = document.createElement("button");
  pill.type = "button";
  pill.dataset.tip = "Switch between calm lights and full party lights";
  pill.className = "club-lights";
  const zPill = document.createElement("button");
  zPill.type = "button";
  zPill.dataset.tip = "Switch between zero gravity and the moon's own gravity";
  zPill.className = "club-lights club-zerog";
  pills.append(pill, zPill);
  layer?.append(pills);
  const prefersCalm = () => matchMedia?.("(prefers-reduced-motion: reduce)")?.matches || document.documentElement.classList.contains("motion-off");
  let calm = P.meta3d?.clubCalm ?? prefersCalm();
  function showPill() {
    pill.textContent = calm ? "💡 Calm lights: on" : "💡 Calm lights: off";
    pill.setAttribute("aria-pressed", String(calm));
    pill.title = calm ? "Calm lights: no strobe or flashes, slower lasers. Press for the full party lights." : "Party lights: lasers, a strobe on the beat (never more than 3 flashes a second). Press for calm lights.";
  }
  pill.addEventListener("click", () => {
    calm = !calm;
    P.meta3d = { ...(P.meta3d ?? {}), clubCalm: calm };
    save();
    showPill();
  });
  showPill();
  // Zero-G: no weight in here (space.js sets it, player.js floats you): a jump drifts you up and you hover over the crowd
  let zeroG = Boolean(P.meta3d?.clubZeroG);
  function showZ() {
    zPill.textContent = zeroG ? "🪐 Zero-G: on" : "🪐 Zero-G: off";
    zPill.setAttribute("aria-pressed", String(zeroG));
    zPill.title = zeroG ? "Zero gravity: jump and you float. Hold jump to rise, hold ⤓ (C) to sink, let go to hover; dance in the air over the floor. Press for the moon's own gravity." : "The moon's low gravity. Press for zero gravity: jump and float over the dance floor.";
  }
  zPill.addEventListener("click", () => {
    zeroG = !zeroG;
    P.meta3d = { ...(P.meta3d ?? {}), clubZeroG: zeroG };
    save();
    showZ();
    zPill.blur(); // Space floats you, it doesn't press the pill again
    if (zeroG) toast("🪐 Zero-G! Jump and you float: hold jump to rise, ⤓ (C) to sink, let go to hover.", { kind: "gold", ms: 4200 });
  });
  showZ();

  // --- the music and the dancing ----------------------------------------------------------------------------------------------
  const sound = createClubSound();
  let inside = false, ducked = false, lastBeat = -1, idleT = 0, dropK = 0, dropT = 0;
  const local = { x: 0, y: 0, z: 0 }, wp = new THREE.Vector3(), cam = { x: 0, y: 0, z: 0 };
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color(), col2 = new THREE.Color(), eul = new THREE.Euler();
  const hueCol = (h, out = col) => {
    // the same loop as the shaders' pal(), for the CPU's own colours
    const f = (((h % 1) + 1) % 1) * 5, i = Math.floor(f) % 5;
    return out.set(SHOW[i]).lerp(col2.set(SHOW[(i + 1) % 5]), f - i);
  };

  function dancers(pose, beatNew, reduced, dt) {
    const list = floorU.uDancers.value;
    let n = 0;
    const add = (x, z) => {
      if (n < DANCERS && H.dancing(x, z)) list[n++].set(x, z, 1, 0);
    };
    // you: standing still on the dance floor, you dance on the beat
    toMoon(pose, player.pos, local);
    // (under Zero-G, hovering over the floor counts: you dance in the air)
    const hover = zeroG && player.gravityScale === 0 && !player.grounded && Math.abs(player.vel.y) < 0.8;
    const still = (player.grounded || hover) && player.state.speed < 0.4 && !player.flying;
    idleT = still && H.dancing(local.x, local.z) && (hover || local.y < floorY + 1) ? idleT + dt : 0;
    if (H.inside(local.x, local.y, local.z)) add(local.x, local.z);
    if (idleT > 0.4 && beatNew && !reduced) {
      meta.avatar.gesture("Dance", (BEAT_MS / 1000) * 1.2);
      meta.avatar.squash?.(0.22);
    }
    // everyone else the same way, by the same rule, on every screen
    meta.entities?.each?.((e) => {
      if (e.kind !== "player") return;
      e.root.getWorldPosition(wp);
      toMoon(pose, wp, cam);
      if (!H.inside(cam.x, cam.y, cam.z)) return;
      add(cam.x, cam.z);
      const anim = e.snaps.at(-1)?.anim ?? 0;
      // standing still on the floor, or floating over it (anim 7: Zero-G's hover)
      if (beatNew && !reduced && H.dancing(cam.x, cam.z) && (((anim === 0 || anim === 5) && cam.y < floorY + 1) || (anim === 7 && cam.y >= floorY + 1))) {
        e.avatar?.gesture?.("Dance", (BEAT_MS / 1000) * 1.2);
        e.avatar?.squash?.(0.22);
      }
    });
    for (let i = n; i < DANCERS; i++) list[i].z = 0;
  }

  function aimLasers(s, T, sp, calmNow) {
    const n = NL, half = n / 2;
    const on = s.section === "break" ? 0.25 : s.section === "groove" ? 0.5 : 1;
    const djHead = v2.set(djAt.x, djAt.y + 13, djAt.z);
    for (let i = 0; i < n; i++) {
      const o = emit[i];
      const stageSide = i < half;
      const k = stageSide ? i / (half - 1) : (i - half) / (half - 1 || 1);
      let yaw = 0, pitch = 0, from = o, dir = v1;
      switch (s.laser) {
        case 0: // a fan from the Crescent over the crowd; the floor's ring aims up at it
          yaw = (k - 0.5) * 2.2 + 0.35 * Math.sin(T * 0.9);
          pitch = stageSide ? 0.2 + 0.12 * Math.sin(T * 1.7 + i * 0.3) : 1.1;
          break;
        case 1: { // the tunnel: every beam to one point turning over the dance floor
          const a = T * 0.8 + i;
          dir.set(dance.x + Math.cos(a) * 9 - o.x, floorY + 55 + 10 * Math.sin(T * 0.6) - o.y, dance.z + Math.sin(a) * 9 - o.z).normalize();
          break;
        }
        case 2: // two sets crossing, sweeping against each other
          yaw = (i % 2 ? 1 : -1) * (0.6 + 0.4 * Math.sin(T * 1.3));
          pitch = 0.2 + 0.3 * Math.abs(Math.sin(T * 0.7 + i * 0.2));
          break;
        case 3: { // scanning the dome
          const a = T * 0.8 + (i / n) * TAU;
          dir.set(Math.cos(a), 1.3, Math.sin(a)).normalize();
          break;
        }
        default: // a star from the DJ, turning
          from = djHead;
          yaw = (i / n) * TAU + T * 0.5;
          pitch = 0.15 + 0.35 * Math.abs(Math.sin(i * 1.7 + T));
      }
      if (s.laser === 0 || s.laser === 2 || s.laser === 4) dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      if (s.laser === 0 && !stageSide) dir.set(-o.x * 0.25, 1, -o.z * 0.25).normalize();
      // on or off: by the section, and (party lights, the drops) half of them swapping each beat
      let lit = (i * 0.618) % 1 < on ? 1 : 0;
      if (!calmNow && s.drop && (i + s.beat) % 2) lit *= 0.15;
      const L = s.laser === 4 ? 160 : 230;
      hueCol(s.hue + (i % 3) * 0.2 + (s.drop ? 0 : 0.5));
      // (over the dancers' heads: an emitter low on the Crescent aims up a little more)
      if (stageSide && (s.laser === 0 || s.laser === 2) && from.y < floorY + 16) dir.y = Math.max(dir.y, 0.3);
      dir.normalize();
      q4.setFromUnitVectors(Y, dir);
      lasers.setMatrixAt(i, m4.compose(from, q4, sc.set(stageSide ? 0.3 : 0.24, L, 0.3)));
      laserCol.setXYZW(i, col.r * 1.5, col.g * 1.5, col.b * 1.5, lit * (calmNow ? 0.5 : 0.55 + 0.35 * s.energy) * (sp > 0 ? 1 : 0.8));
    }
    lasers.instanceMatrix.needsUpdate = true;
    laserCol.needsUpdate = true;
    if (washes) {
      for (let i = 0; i < NW; i++) {
        const a = (i / NW) * TAU;
        const o = v2.set(Math.sin(a) * (floorR - 8), floorY + 75, Math.cos(a) * (floorR - 8));
        const t = v1.set(dance.x + Math.sin(T * 0.4 + i * 2.1) * dance.r * 0.8, floorY, dance.z + Math.cos(T * 0.33 + i * 1.3) * dance.r * 0.8).sub(o);
        const L = t.length();
        q4.setFromUnitVectors(v1.set(0, -1, 0), t.normalize());
        washes.setMatrixAt(i, m4.compose(o, q4, sc.set(16, L, 16)));
        hueCol(s.hue + 0.5 + i * 0.13);
        washCol.setXYZW(i, col.r, col.g, col.b, 0.6 + 0.4 * s.energy);
      }
      washes.instanceMatrix.needsUpdate = true;
      washCol.needsUpdate = true;
    }
  }

  return {
    rig,
    get calm() {
      return calm;
    },
    set calm(v) {
      calm = Boolean(v);
      showPill();
    },
    /** Zero-G (the 🪐 pill): no weight in here (space.js reads it for the gravity). */
    get zeroG() {
      return zeroG;
    },
    set zeroG(v) {
      zeroG = Boolean(v);
      showZ();
    },
    /** The beat's glow now, 0..1 (the door's frame on the moon pulses with it). */
    get pulse() {
      return U.uPulse.value;
    },
    /** In the club (or its tunnel) now: the world's region, the music, the pill. */
    get inside() {
      return inside;
    },
    update(dt, t, reduced, pose) {
      rig.position.set(pose.x, pose.y, pose.z);
      rig.rotation.y = pose.yaw;
      // only near the moon: from the islands it's a hidden secret on the far side
      const camD = Math.hypot(camera.position.x - pose.x, camera.position.y - pose.y, camera.position.z - pose.z);
      const near = camD < H.R * 5;
      rig.visible = near;
      toMoon(pose, player.pos, local);
      const was = inside;
      inside = H.inside(local.x, local.y + 0.9, local.z);
      hide(pills, !inside);
      // the sound: full inside, muffled by the door outside, nothing further off
      const ms = now();
      const doorD = Math.hypot(local.x, local.y - floorY, local.z - door.z1);
      const level = inside ? 1 : near && doorD < 110 ? 0.7 * (1 - doorD / 110) : 0;
      sound.update(ms, { level, muffle: inside ? 0 : 1 });
      if (inside !== ducked) {
        ducked = inside;
        Music?.duck?.(inside, { depth: 0.06, ms: 1200 });
      }
      if (inside && !was) {
        if (!P.meta3d?.clubSeen) {
          P.meta3d = { ...(P.meta3d ?? {}), clubSeen: 1 };
          save();
          toast("🪩 The Holo Moon! Stand on the dance floor and you dance on the beat with everyone here. It has lasers and a strobe: 💡 Calm lights at the top turns the flashing off, and 🪐 Zero-G lets you float.", { kind: "gold", ms: 8000 });
        }
      }
      const tagOn = near && !inside && doorD > 25 && doorD < 650;
      doorLabel.force = tagOn;
      hide(doorTag, !tagOn);
      if (!near) return;

      // the show, from the server's clock
      const calmNow = calm || reduced;
      const s = showAt(ms);
      const T = reduced ? 0 : ((s.beat % 4096) + s.phase) * (BEAT_MS / 1000);
      const sp = reduced ? 0 : calmNow ? 0.3 : 1;
      U.uSync.value = T;
      U.uBeatF.value = (s.beat % 4096) + s.phase;
      U.uPhase.value = s.phase;
      U.uPulse.value = reduced ? 0.6 : pulseAt(s, calmNow);
      U.uFlash.value = flashAt(s, calmNow);
      U.uEnergy.value = s.energy;
      U.uHue.value = s.hue;
      U.uCalm.value = calmNow ? 1 : 0;
      U.uMove.value = reduced ? 0 : 1;
      const expo = eng.grade?.uniforms?.toneMappingExposure?.value ?? 1.05;
      U.uGain.value = Math.min(2, Math.max(0.5, 1.05 / expo));
      domeU.uPat.value = s.dome;
      floorU.uPat.value = s.floor;
      const beatNew = s.beat !== lastBeat;
      lastBeat = s.beat;
      dancers(pose, beatNew, reduced, dt);
      aimLasers(s, T * (calmNow ? 0.3 : 1), sp, calmNow);
      // the rings, the frames, the woofers, the decks
      for (let i = 0; i < RINGS; i++) {
        const rad = 12 + i * 7;
        q4.setFromEuler(eul.set(Math.PI / 2 + 0.25 * Math.sin(T * 0.3 + i), T * 0.2 * (i % 2 ? 1 : -1), 0.2 * Math.cos(T * 0.25 + i * 2)));
        rings.setMatrixAt(i, m4.compose(v1.set(dance.x, floorY + 28 + i * 13, dance.z), q4, sc.setScalar(rad * (1 + 0.04 * U.uPulse.value))));
        hueCol(s.hue + i * 0.2);
        ringCol.setXYZW(i, col.r * 2, col.g * 2, col.b * 2, 0.5 + 0.8 * U.uPulse.value);
      }
      rings.instanceMatrix.needsUpdate = true;
      ringCol.needsUpdate = true;
      for (let i = 0; i < FRAMES; i++) {
        const lit = calmNow ? 0.6 : Math.exp(-(((s.beat % FRAMES) - i + FRAMES) % FRAMES + s.phase) * 1.4);
        hueCol(s.hue + i * 0.08);
        frameCol.setXYZW(i, col.r * 2.5, col.g * 2.5, col.b * 2.5, 0.3 + 1.2 * lit);
      }
      frameCol.needsUpdate = true;
      const kickK = calmNow ? 0 : Math.exp(-s.phase * 8) * (s.section === "break" ? 0 : 1);
      for (let i = 0; i < WOOF; i++) {
        woofers.setMatrixAt(i, m4.compose(woofAt[i], q4.identity(), sc.setScalar(1 + 0.18 * kickK)));
        hueCol(s.hue + 0.5);
        woofCol.setXYZW(i, col.r * 2, col.g * 2, col.b * 2, 0.5 + kickK);
      }
      woofers.instanceMatrix.needsUpdate = true;
      woofCol.needsUpdate = true;
      for (const d of decks) d.rotation.y = reduced ? 0 : (T * 3.5) % TAU;
      spill.material.color.copy(hueCol(s.hue + 0.2)).multiplyScalar(0.25 + 0.25 * U.uPulse.value);
      headline.material.color.setScalar(1.3 + 0.8 * U.uPulse.value);
      // confetti: falls through the drops
      dropK += ((s.drop && !reduced ? 1 : 0) - dropK) * Math.min(1, dt * 1.5);
      dropT += dt * (calmNow ? 0.5 : 1);
      confU.uT.value = dropT;
      confU.uK.value = dropK;
      confU.uPx.value = eng.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      confetti.visible = dropK > 0.01;
    },
    dispose() {
      sound.stop();
      if (ducked) Music?.duck?.(false);
      doorLabel.remove();
      pills.remove();
      rig.removeFromParent();
    },
  };
}
