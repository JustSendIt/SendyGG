// Sendlings' auras (the owner, 2026-12-04: "an aura that glows around your Sendling and illuminates the world around
// the Sendling", then "only have the aura show when it's dark out"): in the dark, a soft glow round every Sendling in
// its own colours, and round yours a real light that lights what's near you (the ground, the buildings, the trees,
// other players). It fades in with the dusk and out with the dawn; by day there is none.
//
//   const auras = createAuras({ scene, groundAt });
//   auras.begin(camera, dark, t, reduced)           every frame, after everyone has moved (dark 0..1: world.js
//                                                   darkness(), the night on the sky's clock, a dim land, the deep sea)
//   auras.mine(pos, tints, shown, groundY)          you: your glow (shown: your Sendling is drawn) and your light
//   auras.add(pos, tints, seed)                     each other player's Sendling in sight
//   auras.end()
//   auras.on = false                                your aura off (L, gamepad Back, Settings: P.settings.aura): your
//                                                   glow and light go (the others' stay theirs to switch: e.auraOff)
//   auras.shadows(n)                                the shadow map's size (engine.js onShadowSize): the light needs one
//   auras.self(root)                                your own Sendling (avatar.root): your light only softly fills it
//   auraColors({ primary, secondary, accent })      the two colours an aura glows in: { core, edge } (hex)
//
// What it costs: two draw calls for every aura in sight (one instanced glow round each Sendling, one instanced pool of
// light on the ground under them) and one point light, yours, which casts no shadow. The light is on while the shadow
// map is: Low quality and Auto's last steps (a phone gets there first) drop it in the same shader rebuild that drops
// the shadows, and a pool of light under you stands in for it, as one does under everyone else. By day, and with your
// aura off, it stays in the scene at nothing (no shader rebuild at every dusk and dawn, or every press of L) and
// nothing else of yours is drawn.
//
// Your own Sendling takes only a soft, even share of your light (AURA.self; the owner, 2026-12-06: "Reduce the shine
// glare off the sendling from the aura"): its materials (and what it wears) get a small patch that scales that one
// light (found by where it is) on whatever lies within your Sendling's reach, so the head right under the lamp never
// blows out and its colours read as they do by day. A worn piece's material is shared with everyone wearing it; the
// patch only touches what's within your own body's reach, so theirs light as before.
import * as THREE from "three";
import { VIEW } from "./view.js";
import { smooth } from "../helpers.js";

const SENDLING = { w: 1.89, h: 1.8 }; // a Sendling's size (m: models/meta/sendling.glb fitted to 1.8 m, arm tip to arm tip and feet to head)
const SIZE = 1.5; // its glow is this many times its size, both ways, about its middle (the owner, 2026-12-05: "1.5 times the size of the sendling")

export const AURA = {
  dark: [0.03, 0.7], // how dark it must be (0 day … 1 night): none at the first, full from the second, fading between
  sendling: SENDLING,
  size: SIZE,
  shell: { r: (SIZE * SENDLING.w) / 2, h: (SIZE * SENDLING.h) / 2, y: SENDLING.h / 2 }, // the glow round a Sendling: its half-width, half-height and middle (m; its faint edge shows right out to the shell)
  glow: 0.75, // its strength in the full dark (× its colour, added to what's behind)
  pool: { r: 3.6, k: 0.5, over: 6 }, // the light on the ground: radius (m), strength, gone this high up (m)
  light: { intensity: 60, range: 20, decay: 1.4, y: 3.2, seat: 0.5 }, // yours in the full dark: intensity (cd), reach (m), height (m: well over the head, never a hot spot on it)
  self: { k: 0.22, reach: 1.7 }, // your own Sendling's share of your light, and how far round its middle that holds (m)
  near: 5.5, // a glow is full once the camera is this far out past its edge (m; the usual follow view is ~8 m off)
  far: 70, // others' auras fade out by here (m, × the render distance)
  max: 48, // auras drawn at once (yours first, then the others as they come)
};

// --- the colours ---------------------------------------------------------------------------------------------------
const rgbOf = (hex) => {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return { r: parseInt(h.slice(0, 2), 16) / 255, g: parseInt(h.slice(2, 4), 16) / 255, b: parseInt(h.slice(4, 6), 16) / 255 };
};
const chroma = (c) => (c ? Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) : -1);
/** A colour made to glow: its own hue, saturated and bright enough (a grey one glows a pale lilac). */
function vivid(c) {
  const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b), d = mx - mn;
  let h = 0.74, s = 0.35;
  if (d > 0.04) {
    h = mx === c.r ? ((c.g - c.b) / d + 6) % 6 : mx === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4;
    h /= 6;
    const l0 = (mx + mn) / 2;
    s = Math.max(0.62, d / (1 - Math.abs(2 * l0 - 1) || 1));
  }
  const l = Math.min(0.68, Math.max(0.56, (mx + mn) / 2));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  const hx = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  return `#${hx(f(h + 1 / 3))}${hx(f(h))}${hx(f(h - 1 / 3))}`;
}
const VIVID = 0.3; // a colour this far from grey glows as itself
/**
 * The two colours an aura glows in, from a Sendling's tints: its core (and your light) in the body's own colour, or,
 * when the body is too dark or grey to glow (Liquorice, Midnight), its brightest other tint; its edge in another tint
 * of its own when one is bright enough, else the core's. Always { core, edge } as "#rrggbb".
 */
export function auraColors(tints) {
  const P = rgbOf(tints?.primary), S = rgbOf(tints?.secondary), A = rgbOf(tints?.accent);
  const all = [P, A, S].filter(Boolean);
  if (!all.length) return { core: vivid(rgbOf("#9ee81f")), edge: vivid(rgbOf("#c6ff5e")) };
  const main = chroma(P) >= VIVID ? P : all.reduce((a, b) => (chroma(b) > chroma(a) ? b : a));
  const other = [P, A, S].find((c) => c && c !== main && chroma(c) >= VIVID) ?? main;
  return { core: vivid(main), edge: vivid(other) };
}

// --- the glow: a shell round the body, its far side drawn (bright behind the middle, nothing at its rim) ----------
const shellVert = /* glsl */ `
  attribute vec3 aEdge;
  varying vec3 vN, vV, vCore, vEdge;
  void main() {
    vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    vN = mat3(viewMatrix) * mat3(modelMatrix) * mat3(instanceMatrix) * normal;
    vV = -mv.xyz;
    vCore = instanceColor;
    vEdge = aEdge;
    gl_Position = projectionMatrix * mv;
  }`;
const shellFrag = /* glsl */ `
  varying vec3 vN, vV, vCore, vEdge;
  void main() {
    float f = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
    float g = f * f * sqrt(f); // (f^2.5: soft, gone well before the rim)
    gl_FragColor = vec4(mix(vEdge, vCore, smoothstep(0.3, 0.85, f)) * g, 1.0);
  }`;
// --- the pool: a soft disc of light on the ground ------------------------------------------------------------------
const poolVert = /* glsl */ `
  varying vec2 vP;
  varying vec3 vCol;
  void main() {
    vP = uv * 2.0 - 1.0;
    vCol = instanceColor;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }`;
const poolFrag = /* glsl */ `
  varying vec2 vP;
  varying vec3 vCol;
  void main() {
    float a = 1.0 - smoothstep(0.0, 1.0, length(vP));
    gl_FragColor = vec4(vCol * a * a, 1.0);
  }`;

const additive = (vertexShader, fragmentShader, side, offset = false) =>
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, side, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: offset, polygonOffsetFactor: offset ? -2 : 0, polygonOffsetUnits: offset ? -4 : 0 });

// --- your own Sendling, softly lit by your light: its lit materials' point lights, the one that's yours scaled -------
const SELF_GLSL = /* glsl */ `
uniform vec4 auraSelf; // xyz: your aura's light (view space), w: your Sendling's share of it (aura.js)
uniform vec4 auraBody; // xyz: your Sendling's middle (view space), w: its reach (m)
float auraSelfK( vec3 lightAt, vec3 p ) {
  float yours = 1.0 - step( 0.05, distance( lightAt, auraSelf.xyz ) );
  float onYou = 1.0 - smoothstep( auraBody.w * 0.8, auraBody.w, distance( p, auraBody.xyz ) );
  return mix( 1.0, auraSelf.w, yours * onYou );
}`;
const POINT_LINE = "getPointLightInfo( pointLight, geometryPosition, directLight );";
const SELF_KEY = "auraSelf1";
const SELF_U = { auraSelf: { value: new THREE.Vector4(0, -1e6, 0, 1) }, auraBody: { value: new THREE.Vector4(0, 0, 0, 0) } };
let selfChunk = null;
/** Patches a lit material so your light only softly fills your own Sendling (see the top). Again if something else
 *  replaced its patch since (a rim put on later). */
export function selfLit(mat) {
  if (!(mat?.isMeshStandardMaterial || mat?.isMeshPhongMaterial || mat?.isMeshLambertMaterial || mat?.isMeshToonMaterial)) return false;
  if (mat.userData.auraSelf && mat.userData.auraSelf === mat.onBeforeCompile) return false;
  selfChunk ??= THREE.ShaderChunk.lights_fragment_begin.replace(POINT_LINE, `${POINT_LINE}\n\t\tdirectLight.color *= auraSelfK( pointLight.position, geometryPosition );`);
  const before = mat.onBeforeCompile, keyOf = mat.customProgramCacheKey;
  const base = keyOf === THREE.Material.prototype.customProgramCacheKey ? before.toString() : null; // (a default key is its patch's source: keep that one)
  const patch = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, SELF_U);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${SELF_GLSL}`).replace("#include <lights_fragment_begin>", selfChunk);
  };
  mat.onBeforeCompile = patch;
  mat.customProgramCacheKey = function () {
    return `${base ?? keyOf.call(this)}|${SELF_KEY}`;
  };
  mat.userData.auraSelf = patch;
  mat.needsUpdate = true;
  return true;
}

/** @param o.groundAt (x, y, z) => the ground's height under a Sendling (-Infinity over nothing): where its pool lies */
export function createAuras({ scene, groundAt = () => -Infinity, max = AURA.max } = {}) {
  const { r, h, y: midY } = AURA.shell;
  const shellGeo = new THREE.SphereGeometry(1, 28, 18).scale(r, h, r).translate(0, midY, 0);
  const edges = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  edges.setUsage(THREE.DynamicDrawUsage);
  shellGeo.setAttribute("aEdge", edges);
  const shell = new THREE.InstancedMesh(shellGeo, additive(shellVert, shellFrag, THREE.BackSide), max);
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), additive(poolVert, poolFrag, THREE.FrontSide, true), max);
  for (const [m, name] of [[shell, "aura-glow"], [pool, "aura-pool"]]) {
    m.name = name;
    m.frustumCulled = false; // (its instances move every frame: a bounding sphere worked out once would cull them)
    m.castShadow = m.receiveShadow = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(0)); // (makes its instanceColor)
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.visible = false;
    m.renderOrder = 2;
    scene.add(m);
  }
  const light = new THREE.PointLight("#ffffff", 0, AURA.light.range, AURA.light.decay);
  light.name = "aura-light";
  light.castShadow = false;
  scene.add(light);

  let on = true, lit = true;
  const sync = () => (light.visible = lit); // (off is intensity 0, not hidden: hiding it rebuilds every lit material)
  const cache = new WeakMap(); // tints → { core, edge } as linear THREE.Colors (worked out once per look)
  const fallback = {};
  function colorsOf(tints) {
    const key = tints && typeof tints === "object" ? tints : fallback;
    let c = cache.get(key);
    if (!c) {
      const hex = auraColors(tints);
      cache.set(key, (c = { core: new THREE.Color(hex.core), edge: new THREE.Color(hex.edge) }));
    }
    return c;
  }
  const F = { cam: new THREE.Vector3(), camera: null, dark: 0, k: 0, t: 0, reduced: false, n: 0, pools: 0, d: 0, self: null, selfT: 0 };
  const tmp = new THREE.Color();

  function putShell(x, y, z, c, k) {
    const i = F.n++;
    const a = shell.instanceMatrix.array, o = i * 16;
    a.fill(0, o, o + 16);
    a[o] = a[o + 5] = a[o + 10] = a[o + 15] = 1;
    (a[o + 12] = x), (a[o + 13] = y), (a[o + 14] = z);
    shell.setColorAt(i, tmp.copy(c.core).multiplyScalar(k));
    edges.setXYZ(i, c.edge.r * k, c.edge.g * k, c.edge.b * k);
  }
  function putPool(x, gy, z, c, k) {
    const i = F.pools++, R = AURA.pool.r;
    const a = pool.instanceMatrix.array, o = i * 16;
    a.fill(0, o, o + 16);
    (a[o] = R), (a[o + 5] = 1), (a[o + 10] = R), (a[o + 15] = 1);
    (a[o + 12] = x), (a[o + 13] = gy + 0.05), (a[o + 14] = z);
    pool.setColorAt(i, tmp.copy(c.core).multiplyScalar(k));
  }
  /** How strong one Sendling's glow is from here: faded as the camera comes in close (full from the usual follow
   *  distance; a close-up never glares or veils the view) and far off (its distance left in F.d: a number back, no
   *  object, every frame). */
  function strength(x, y, z, seed, far) {
    const d = (F.d = Math.hypot(x - F.cam.x, y + midY - F.cam.y, z - F.cam.z));
    const breath = F.reduced ? 1 : 1 + 0.08 * Math.sin(F.t * 1.6 + seed);
    return smooth(r + 0.3, r + AURA.near, d) * (far ? 1 - smooth(far * 0.7, far, d) : 1) * breath;
  }

  return {
    shell,
    pool,
    light,
    get on() {
      return on;
    },
    set on(v) {
      on = Boolean(v);
      if (!on) light.intensity = 0;
    },
    /** The shadow map's size (engine.onShadowSize): your light shines only with one (see the top). */
    shadows(n) {
      lit = n > 0;
      sync();
    },
    /** Whether your light is shining (else the pool under you stands in for it). */
    get lit() {
      return light.visible;
    },
    /** Your own Sendling (its root): your light softly fills it, never glares off it (see the top). */
    self(root) {
      F.self = root;
      F.selfT = 0;
    },
    begin(camera, dark = 0, t = 0, reduced = false) {
      F.camera = camera;
      F.cam.copy(camera.position);
      F.dark = Math.max(0, Math.min(1, dark));
      F.k = smooth(AURA.dark[0], AURA.dark[1], F.dark); // (0 in the light: nothing drawn, your light at nothing)
      F.t = t;
      F.reduced = reduced;
      F.n = F.pools = 0;
    },
    /** You: pos at your feet; shown: your Sendling is drawn (not in first person, in a car or in a match); groundY under you. */
    mine(pos, tints, shown = true, groundY = -Infinity) {
      if (!on) return;
      if (F.k <= 0) return void (light.intensity = 0);
      const c = colorsOf(tints);
      if (light.visible) {
        light.color.copy(c.core);
        light.intensity = AURA.light.intensity * F.k;
        light.position.set(pos.x, pos.y + AURA.light.y, pos.z);
        if (F.seat) light.position.copy(F.seat), (light.intensity *= AURA.light.seat);
        // your Sendling's share of it: where the light and your middle are this frame (view space, as the shaders see them)
        if (F.self && F.camera) {
          if (--F.selfT <= 0) (F.selfT = 30), F.self.traverse((o) => o.material && [o.material].flat().forEach(selfLit)); // (what it wears comes and goes)
          const v = F.camera.matrixWorldInverse;
          SELF_U.auraSelf.value.set(light.position.x, light.position.y, light.position.z, 1).applyMatrix4(v).setW(AURA.self.k);
          SELF_U.auraBody.value.set(pos.x, pos.y + midY, pos.z, 1).applyMatrix4(v).setW(AURA.self.reach);
        }
      }
      if (!shown || F.n >= max) return;
      const k = strength(pos.x, pos.y, pos.z, 0, 0);
      if (k > 0.01) putShell(pos.x, pos.y, pos.z, c, k * AURA.glow * F.k);
      // no light (Low, or Auto's last steps): the pool of light under you instead
      const over = pos.y - groundY;
      if (!light.visible && over < AURA.pool.over) putPool(pos.x, groundY, pos.z, c, AURA.pool.k * F.k * (1 - over / AURA.pool.over));
    },
    /** Another player's Sendling (pos at its feet) in its tints; seed: its own beat. */
    add(pos, tints, seed = 0) {
      if (F.k <= 0 || F.n >= max) return;
      const k = strength(pos.x, pos.y, pos.z, seed, AURA.far * VIEW.k);
      if (k <= 0.01) return;
      const c = colorsOf(tints);
      putShell(pos.x, pos.y, pos.z, c, k * AURA.glow * F.k);
      if (F.d > AURA.far * 0.6 * VIEW.k) return;
      const gy = groundAt(pos.x, pos.y, pos.z), over = pos.y - gy;
      if (over < AURA.pool.over) putPool(pos.x, gy, pos.z, c, k * AURA.pool.k * F.k * (1 - over / AURA.pool.over));
    },
    end() {
      for (const [m, n] of [[shell, F.n], [pool, F.pools]]) {
        m.count = n;
        m.visible = n > 0;
        if (!n) continue;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, n * 16);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.clearUpdateRanges();
        m.instanceColor.addUpdateRange(0, n * 3);
        m.instanceColor.needsUpdate = true;
      }
      if (F.n) {
        edges.clearUpdateRanges();
        edges.addUpdateRange(0, F.n * 3);
        edges.needsUpdate = true;
      }
      if (!on && light.intensity) light.intensity = 0;
    },
    /** In a car, seen from its seat: your light goes on ahead of it (at: a Vector3), so the road's lit and not the dash; null: over you. */
    set seat(at) {
      F.seat = at;
    },
    /** For the console and tests. */
    stats() {
      return { on, lit: light.visible, intensity: light.intensity, color: `#${light.color.getHexString()}`, glows: F.n, pools: F.pools, dark: F.dark, k: F.k };
    },
  };
}
