// The renderer: three.js WebGL2, a composer (the scene, bloom on the neon, then
// the grade: tone mapping, a light saturation lift, a soft vignette, display
// encoding), the quality ladder and the ?debug=1 overlay.
//
// Tone mapping: Khronos PBR Neutral by default. Side by side at the Launchpad,
// AgX greyed the night (its toe lifts dark violets toward grey) and washed
// Sendy's acid lime; ACES kept more colour but burned the neon to white.
// Neutral keeps flat toy colours true below its shoulder, which is the toy
// line's whole look. ?tm=agx or ?tm=aces switches for comparison.
//
// Bloom picks out the neon by brightness: every `Neon_` material is drawn
// brighter than 1 (HDR), lit surfaces stay under it, and the threshold sits
// between. One scene render a frame, no selective second pass.
//
// Quality levels (Settings → Graphics or ?quality=ultra|high|medium|low pins one):
//   4 ultra   the device's full pixel ratio, 8× MSAA (as the GPU allows), bloom, 4096 shadows (chosen only)
//   3 high    pixel ratio ≤ 1.5, MSAA, bloom, 2048 shadows
//   2 medium  pixel ratio 1.0, MSAA, bloom, 1024 shadows
//   1 low     pixel ratio 1.0, no bloom, no shadow map (a blob under you)
// Auto (the default) draws the world's detail at high (a touch screen at medium, a small one low: heat and battery)
// and hands the rest to the auto lag handler (perf.js): it starts at the device's full resolution (a touch screen two
// steps under it, climbing once it holds) and steps the render scale, the shadows, the bloom, the grass and the draw
// distance (onLook: view.js) down the moment frames drop and back up slowly when there's room; still too slow at its
// last step, it takes the detail down a level at a time. The frame-rate cap and the counter are perf.js's too (pace()
// first in every animation frame). Everything else in the world reads `tier` (1–3: ultra is high's detail, drawn
// sharper); `level` is the engine's own, 1–4.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { keepShaders } from "../engine/keepshaders.js";
import { offer } from "../vr/boot.js";
import { SEE, keepPixels, lightChip, standalone } from "../vr/see.js";
import { LADDER, MAX_PR, createAutoQuality, createPacer, fpsBadge, pixelRatio } from "./perf.js";

// the grade: exposure, tone mapping (TONEMAP, set per engine), a small saturation lift, a vignette
const GradeShader = {
  name: "MetaGrade",
  uniforms: {
    tDiffuse: { value: null },
    toneMappingExposure: { value: 1.05 },
    uSat: { value: 1.05 },
    uVignette: { value: 0.32 },
    uDim: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSat;
    uniform float uVignette;
    uniform float uDim;
    varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = TONEMAP(c.rgb);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = clamp(l + uSat * (c.rgb - l), 0.0, 1.0);
      vec2 q = vUv - 0.5;
      c.rgb *= mix(1.0, smoothstep(0.85, 0.2, length(q * vec2(1.15, 1.0))), uVignette) * uDim;
      gl_FragColor = sRGBTransferOETF(c);
    }`,
};

const TIERS = {
  4: { pr: MAX_PR, bloom: true, shadow: 4096, msaa: 8 }, // (the device's own, to 3×)
  3: { pr: 1.5, bloom: true, shadow: 2048, msaa: 4 },
  2: { pr: 1.0, bloom: true, shadow: 1024, msaa: 4 },
  1: { pr: 1.0, bloom: false, shadow: 0, msaa: 0 },
};

export function createEngine(host, { debug = false, quality = null, tonemap = "neutral" } = {}) {
  GradeShader.defines = { TONEMAP: { aces: "ACESFilmicToneMapping", agx: "AgXToneMapping" }[tonemap] ?? "NeutralToneMapping" };
  const canvas = document.createElement("canvas");
  canvas.className = "meta-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  const renderer = keepShaders(keepPixels(new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false })));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft-filtered in r186 (PCFSoftShadowMap is gone)
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.25, 2400);

  const coarse = lightChip();
  const NAMED = { ultra: 4, high: 3, medium: 2, low: 1 };
  let pinned = NAMED[quality] ?? null;
  // Auto's detail: a phone or tablet at medium (heat and battery); a small one (under 4 GB or under 4 cores, where the
  // browser says) low. (A headset's browser calls it smaller than it is: how much it holds is found out in it, wear())
  const small = coarse && !standalone() && ((navigator.deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency ?? 8) < 4);
  const base = small ? 1 : coarse ? 2 : 3;
  // the auto lag handler: the LADDER's steps at that detail, then one more for each level under it
  const start = coarse ? 2 : 0;
  const lookOf = (i) => LADDER[Math.min(i, LADDER.length - 1)];
  const tierOf = (i) => base - Math.max(0, i - LADDER.length + 1);
  // (a change of detail rebuilds parts of the world, a hitch of its own: 3 s pass before the frames are judged again)
  // (a headset's page keeps its level and its shadows: without them every shader would be another in VR, made as you wait)
  const steps = standalone() ? LADDER.findIndex((l) => !l.shadow) : LADDER.length + base - 1, auto = createAutoQuality({ steps, start, settle: (a, b) => (tierOf(a) !== tierOf(b) ? 6 : 1) });
  let step = auto.step;
  let tier = pinned ?? tierOf(step); // (the engine's level, 1–4)
  let worn = null; // in a headset: what's in its picture (vr/govern.js), and Auto rests
  const lookNow = () => (worn ? { ...LADDER[0], ...worn } : lookOf(step));

  const size = new THREE.Vector2(1, 1);
  const maxSamples = renderer.capabilities.maxSamples ?? 4;
  const samplesOf = (t) => Math.min(TIERS[t].msaa, maxSamples);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: samplesOf(tier) });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  // a tight glow: the stock weights give the smallest mips (1/16, 1/32 of the view) enough say to spread
  // every sign and ring into a milky veil over a phone-sized screen, so they fade out fast here
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0, 1.5);
  bloom.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.32, 0.07, 0, 0];
  // (a glint brighter than a half-float holds is "infinite", and blurred it blacks out whole blocks of the picture: capped)
  const high = bloom.materialHighPassFilter;
  high.fragmentShader = high.fragmentShader.replace("texture2D( tDiffuse, vUv )", "clamp( texture2D( tDiffuse, vUv ), 0.0, 60.0 )");
  const grade = new ShaderPass(GradeShader);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(grade);

  // what the scene alone costs (the composer's own passes come on top)
  const sceneInfo = { calls: 0, triangles: 0 };
  const passRender = renderPass.render.bind(renderPass);
  renderPass.render = (...a) => {
    passRender(...a);
    sceneInfo.calls = renderer.info.render.calls;
    sceneInfo.triangles = renderer.info.render.triangles;
  };

  const shadowListeners = new Set(), lookListeners = new Set();
  let shadowNow = TIERS[tier].shadow;
  function applyTier(picked = false) {
    const had = shadowNow > 0;
    const t = TIERS[tier], L = pinned ? null : lookNow(); // (a pinned level: its own look, the full picture's rest)
    shadowNow = L ? Math.round(t.shadow * L.shadow) : t.shadow;
    // (in VR every lit shader would be made anew at once, the picture standing still for a second or two: only your own pick does that)
    if (SEE.on && !picked && shadowNow > 0 !== had) shadowNow = had ? 512 : 0;
    renderer.shadowMap.enabled = shadowNow > 0;
    for (const fn of shadowListeners) fn(shadowNow);
    for (const fn of lookListeners) fn(L ?? LADDER[0]);
    if (worn && !pinned) return; // (the page's own picture isn't drawn meanwhile: it's as it was)
    renderer.setPixelRatio(L ? pixelRatio(devicePixelRatio, L.scale) : Math.min(t.pr, devicePixelRatio || 1));
    bloom.enabled = t.bloom && (!L || L.bloom);
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (rt.samples === samplesOf(tier)) continue;
      rt.samples = samplesOf(tier);
      rt.dispose(); // re-allocated at the new sample count on the next render
    }
    resize(true);
  }
  /**
   * In a headset: what's in its picture ({ shadow, dist, grass, every }: vr/govern.js FULL; tier: how much is built at all, 1–3),
   * told by how its pictures come, and Auto rests meanwhile. null: the page has its picture again, and Auto goes by that.
   */
  function wear(L) {
    if (!L && !worn) return;
    const first = !L || !worn;
    worn = L;
    pacer.auto = pinned || worn ? null : auto;
    nextStep = -1;
    if (pinned) return;
    if (!L) step = auto.reset(start);
    tier = L ? (L.tier ?? base) : tierOf(step);
    applyTier(first); // (shadows come or go only as you go in and out: every shader is made anew for that)
  }
  const onResize = () => !pinned && applyTier(); // (another screen: its own pixel ratio)
  addEventListener("resize", onResize);
  addEventListener("vr:off", onResize); // (and what Auto held back in the headset)

  // (how big it is, is asked only once it may have changed: before it answers, the browser lays the whole page out anew, and
  // in a frame that has changed anything on it that took longer than the game)
  let grown = true;
  const grows = () => (grown = true), watch = globalThis.ResizeObserver && new ResizeObserver(grows);
  watch?.observe(host);
  addEventListener("resize", grows);
  /** In every frame (it asks nothing while nothing has changed). force: also when it's as big as it was. */
  function resize(force = false) {
    if (!grown && !force) return;
    grown = !watch;
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    if (!force && w === size.x && h === size.y) return;
    size.set(w, h);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    // bloom works at half resolution: plenty for a glow, a quarter of the fill
    bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // --- the frame counter (Settings → Graphics: Show FPS) and the debug overlay (?debug=1) --------------------------
  const pacer = createPacer({ auto: pinned ? null : auto, pixels: () => canvas.width * canvas.height });
  const fpsBox = fpsBadge(host, pacer); // (placed by meta.css: .meta-host .sendy-fps)
  let dbg = null, dbgAt = 0;
  if (debug) {
    dbg = document.createElement("pre");
    dbg.className = "meta-debug";
    host.append(dbg);
  }
  const extra = { text: "" };

  let nextStep = -1; // the auto lag handler's last verdict, put into effect before the next frame is drawn
  /** dt: s since the last one. flat: the canvas's own picture, in VR too (a photo). */
  function render(dt, flat = false) {
    // (a new look resizes the canvas, and a resize wipes what's drawn: done after a draw, the screen showed a black frame)
    if (nextStep >= 0 && !pinned) {
      step = nextStep;
      tier = tierOf(step);
      nextStep = -1;
      applyTier();
    }
    SEE.engine = api;
    if (SEE.on && !flat) {
      // (in VR the headset's own picture is drawn from this scene, both eyes at once: vr/session.js)
      const step = pacer.end();
      if (step >= 0 && !pinned) nextStep = step;
      return void fpsBox.update(performance.now());
    }
    renderer.info.reset();
    composer.render(dt);
    // the auto lag handler's verdict on this frame (only one pace() began: a photo's or a test's draw isn't a frame)
    const moved = pacer.end();
    if (moved >= 0 && !pinned) nextStep = moved;
    const now = performance.now();
    fpsBox.update(now);
    if (!dbg) return;
    if (now - dbgAt < 250) return;
    dbgAt = now;
    const i = renderer.info;
    dbg.textContent = `${pacer.meter.fps.toFixed(0)} fps  level ${tier}${pinned ? " (set)" : ` (auto, step ${step})`}  pr ${renderer.getPixelRatio().toFixed(2)}\nscene: ${sceneInfo.calls} calls  ${(sceneInfo.triangles / 1000).toFixed(1)}k tris\nframe: ${i.render.calls} calls  ${(i.render.triangles / 1000).toFixed(1)}k tris\ngeo ${i.memory.geometries}  tex ${i.memory.textures}  progs ${i.programs?.length ?? 0}\n${extra.text}`;
  }

  applyTier();
  const api = {
    THREE,
    renderer,
    scene,
    camera,
    canvas,
    composer,
    grade,
    bloom,
    resize,
    /** The view's size on the page, px, as it was last asked: canvas.clientWidth in a frame makes the browser lay the page out for it. */
    get w() {
      return size.x;
    },
    get h() {
      return size.y;
    },
    render,
    /** First thing in every animation frame (now: its time stamp): false when the frame-rate cap leaves this one out. */
    pace: (now) => pacer.begin(now) || SEE.on, // (a headset sets the pace itself)
    pacer,
    sceneInfo,
    debugText: extra,
    debug,
    /** The world's quality tier, 1–3 (ultra draws high's detail, sharper). */
    get tier() {
      return Math.min(3, tier);
    },
    /** The engine's own level, 1–4 (4 ultra), and whether it was chosen (else Auto: the lag handler picks it). */
    get level() {
      return tier;
    },
    get pinned() {
      return pinned != null;
    },
    /** Settings → Graphics: "auto" (the lag handler, from the device's start again) or a level by name. */
    setQuality(name) {
      const want = NAMED[name] ?? null;
      if (want === pinned) return;
      pinned = want;
      nextStep = -1; // (a verdict of the auto lag handler's from before never overrides the player's pick)
      pacer.auto = pinned || worn ? null : auto;
      if (!pinned) step = auto.reset(start);
      tier = pinned ?? (worn ? (worn.tier ?? base) : tierOf(step));
      applyTier(true);
    },
    wear,
    /** Auto's look now: { step, steps, scale, shadow, bloom, grass, dist } (null with a level pinned). */
    get look() {
      return pinned ? null : { step, steps, ...lookNow(), pr: renderer.getPixelRatio() };
    },
    /** fn({ grass, dist }) now and on every change of Auto's step (a pinned level: the full picture, 1 and 1). */
    onLook(fn) {
      lookListeners.add(fn);
      fn(pinned ? LADDER[0] : lookNow());
      return () => lookListeners.delete(fn);
    },
    get shadowSize() {
      return shadowNow;
    },
    onShadowSize(fn) {
      shadowListeners.add(fn);
      fn(shadowNow);
      return () => shadowListeners.delete(fn);
    },
    /** Renders info for tests: the scene's draw calls and triangles, and the whole frame's. */
    stats() {
      return { tier: Math.min(3, tier), level: tier, pinned: pinned != null, pixelRatio: renderer.getPixelRatio(), step: pinned ? null : step, fps: pacer.meter.fps, window: pinned ? null : { ...auto.last }, shadow: shadowNow, bloom: bloom.enabled, scene: { ...sceneInfo }, frame: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 };
    },
    dispose() {
      composer.dispose?.();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
      dbg?.remove();
      fpsBox.dispose();
      removeEventListener("resize", onResize), removeEventListener("vr:off", onResize), removeEventListener("resize", grows), watch?.disconnect();
      if (SEE.engine === api) SEE.engine = null;
    },
  };
  offer(); // (a headset here: Enter VR)
  return api;
}
