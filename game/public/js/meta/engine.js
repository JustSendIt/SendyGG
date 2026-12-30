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
//   3 high    2 dots a px (a phone's 3: 2.25), MSAA, bloom, 2048 shadows
//   2 medium  as many as it takes to look clean (auto.js crisp), MSAA, bloom, 1024 shadows
//   1 low     a little under that, light MSAA, no bloom, no shadow map (a blob under you)
// Auto (the default) draws the world's detail at high (a touch screen at medium, a small one low: heat and battery)
// at the device's full resolution (a touch screen a little under it, climbing once it holds). When pictures come late it
// gives what helps, and nothing else (auto.js): sharpness for a slow graphics chip, never so much that you'd see it;
// shadows, glow, grass and the draw distance (onLook: view.js) for a slow page; and back up when there's room. Still too
// slow at its last step, it takes the detail down a level at a time. The frame-rate cap and the counter are perf.js's
// (pace() first in every animation frame). Everything else in the world reads `tier` (1–3: ultra is high's detail, drawn
// sharper); `level` is the engine's own, 1–4.
//
// Every picture is a lean one (engine/lean.js): what stands still isn't worked out again and what's out of view isn't gone
// through, and it's the same picture to the dot. And a patient one (engine/patient.js): it waits for no shader. What joins
// the scene is in it a moment later, and the loading screen stays until the first whole one.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { CRISP, sharpFor } from "../engine/crisp.js";
import { keepShaders } from "../engine/keepshaders.js";
import { dotOf, leanOf, listen } from "../engine/lean.js";
import { byShader } from "../engine/order.js";
import { patienceOf, shadersFor } from "../engine/patient.js";
import { building } from "../engine/breath.js";
import { offer } from "../vr/boot.js";
import { SEE, keepPixels, lightChip, standalone } from "../vr/see.js";
import { createAuto, crisp } from "./auto.js";
import { LADDER, MAX_PR, createPacer, fpsBadge, pixelRatio } from "./perf.js";

// the grade: exposure, tone mapping (TONEMAP, set per engine), a small saturation lift, a vignette
const GradeShader = {
  name: "MetaGrade",
  uniforms: {
    tDiffuse: { value: null },
    toneMappingExposure: { value: 1.05 },
    uSat: { value: 1.05 },
    uVignette: { value: 0.32 },
    uDim: { value: 1 },
    uSharp: { value: 0 }, // (engine/crisp.js)
    uPx: { value: new THREE.Vector2(1, 1) },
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
    vec3 seen(vec2 uv) { return TONEMAP(texture2D(tDiffuse, uv).rgb); }
    ${CRISP}
    void main() {
      vec4 c = vec4(crisp(vUv), 1.0);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = clamp(l + uSat * (c.rgb - l), 0.0, 1.0);
      vec2 q = vUv - 0.5;
      c.rgb *= mix(1.0, smoothstep(0.85, 0.2, length(q * vec2(1.15, 1.0))), uVignette) * uDim;
      gl_FragColor = sRGBTransferOETF(c);
    }`,
};

const TIERS = {
  4: { pr: (d) => Math.min(MAX_PR, d), bloom: true, shadow: 4096, msaa: 8 }, // (the device's own, to 3×)
  3: { pr: (d) => Math.min(d, Math.max(2, 0.75 * Math.min(MAX_PR, d))), bloom: true, shadow: 2048, msaa: 4 },
  2: { pr: (d) => crisp(d), bloom: true, shadow: 1024, msaa: 4 },
  1: { pr: (d) => (1 + crisp(d)) / 2, bloom: false, shadow: 0, msaa: 2 },
};

export function createEngine(host, { debug = false, quality = null, tonemap = "neutral" } = {}) {
  GradeShader.defines = { TONEMAP: { aces: "ACESFilmicToneMapping", agx: "AgXToneMapping", linear: "LinearToneMapping" }[tonemap] ?? "NeutralToneMapping" };
  const canvas = document.createElement("canvas");
  canvas.className = "meta-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  const renderer = keepShaders(keepPixels(new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false })));
  listen(renderer.getContext());
  renderer.setOpaqueSort(byShader);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft-filtered in r186 (PCFSoftShadowMap is gone)
  renderer.info.autoReset = false;
  renderer.debug.checkShaderErrors = debug; // (each shader's log takes a moment to ask for: patient.js looks at those that fail)
  const patience = patienceOf(renderer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.25, 2400);

  const coarse = lightChip();
  const NAMED = { ultra: 4, high: 3, medium: 2, low: 1 };
  let pinned = NAMED[quality] ?? null;
  // Auto's detail: a phone or tablet at medium (heat and battery); a small one (under 4 GB or under 4 cores, where the
  // browser says) low. (A headset's browser calls it smaller than it is: how much it holds is found out in it, wear())
  const small = coarse && !standalone() && ((navigator.deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency ?? 8) < 4);
  const base = small ? 1 : coarse ? 2 : 3;
  // (a headset's page keeps its level and its shadows: without them every shader would be another in VR, made as you wait)
  // (each place on each screen begins as it held the last time)
  const dots = () => globalThis.devicePixelRatio || 1, at = () => `${location.pathname.split("/")[1] || "world"} ${screen.width}x${screen.height}@${dots()}`;
  const auto = createAuto({ base, touch: coarse && !standalone(), whole: standalone(), dpr: dots, at });
  let auto0 = auto.look; // (Auto's look that's in effect: another one goes in before the next picture is drawn)
  let tier = pinned ?? auto0.tier; // (the engine's level, 1–4)
  let worn = null; // in a headset: what's in its picture (vr/govern.js), and Auto rests
  const lookNow = () => (worn ? { ...LADDER[0], ...worn } : auto0);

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
  const passRender = renderPass.render.bind(renderPass), slip = (e) => console.error("a picture was drawn whole", e);
  let photo = false;
  renderPass.render = (...a) => {
    camera.updateWorldMatrix(true, false);
    // (on a screen of 120 a shadow that's one picture old is 8 ms old: nobody sees that, and it saves half of them)
    const every = Math.max(pinned ? 1 : (lookNow().every ?? 1), pacer.rate.period < 11.5 && auto.slower === 1 ? 2 : 1);
    const paint = () => leanOf(api).draw(camera, () => passRender(...a), slip, every, dotOf(camera, size.y * renderer.getPixelRatio()));
    photo ? paint() : patience.picture(paint);
    sceneInfo.calls = renderer.info.render.calls;
    sceneInfo.triangles = renderer.info.render.triangles;
  };

  const shadowListeners = new Set(), lookListeners = new Set();
  let shadowNow = TIERS[tier].shadow, asleep = false;
  // Shadows that go, as there's to be less in the picture, only fall asleep. Without them every lit shader would be another
  // one, and till they're all made the picture stands still or half of it is missing. So the shaders keep theirs, nothing
  // throws one any more, and each is looked up outside of its light's box, where there is none (that costs next to nothing).
  const AWAY = new THREE.Matrix4().set(0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 1);
  function doze() {
    renderer.shadowMap.autoUpdate = !asleep;
    if (asleep) scene.traverse((o) => void (o.isLight && o.castShadow && o.shadow?.matrix.copy(AWAY)));
    else renderer.shadowMap.needsUpdate = true;
  }
  function applyTier(picked = false) {
    const had = shadowNow > 0 || asleep, slept = asleep; // (whether the shaders have any)
    const t = TIERS[tier], L = pinned ? null : lookNow(); // (a pinned level: its own look, the full picture's rest)
    shadowNow = L ? Math.round(t.shadow * L.shadow) : t.shadow;
    // (made without any, they get them in VR only by your own pick: the picture stands still for a second or two)
    if (SEE.on && !picked && !had) shadowNow = 0;
    asleep = had && !shadowNow;
    renderer.shadowMap.enabled = had || shadowNow > 0;
    if (!asleep) for (const fn of shadowListeners) fn(shadowNow);
    if (asleep !== slept) doze();
    for (const fn of lookListeners) fn(L ?? LADDER[0]);
    if (worn && !pinned) return; // (the page's own picture isn't drawn meanwhile: it's as it was)
    const pr = L ? pixelRatio(dots(), L.scale) : t.pr(dots()), other = pr !== renderer.getPixelRatio();
    if (other) renderer.setPixelRatio(pr);
    bloom.enabled = t.bloom && (!L || L.bloom);
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (rt.samples === samplesOf(tier)) continue;
      rt.samples = samplesOf(tier);
      rt.dispose(); // re-allocated at the new sample count on the next render
    }
    resize(other); // (a canvas of the same size again would be wiped for nothing)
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
    if (!L) auto.reset(), (auto0 = auto.look);
    tier = L ? (L.tier ?? base) : auto0.tier;
    applyTier(first); // (shaders made without shadows get them only as you go in or out: they're all made anew for that)
  }
  let was = dots();
  const onResize = () => {
    if (was !== dots()) (was = dots()), auto.reset(), (auto0 = auto.look); // (another screen: its own pixel ratio)
    applyTier();
  };
  addEventListener("resize", onResize);
  addEventListener("vr:off", onResize); // (and what Auto held back in the headset)
  // (the headset had shaders of its own: the page's come now, a few with each picture, so that none of them stands still)
  const back = () => (veil?.isOpen ? settle() : ((whole = null), (patience.eager = false)));
  addEventListener("vr:off", back);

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
    const u = grade.uniforms, pr = renderer.getPixelRatio();
    u.uPx?.value.set(1 / Math.max(1, Math.floor(w * pr)), 1 / Math.max(1, Math.floor(h * pr)));
    if (u.uSharp) u.uSharp.value = sharpFor(pr / Math.min(MAX_PR, dots()));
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
  let rising = 0; // places still going up (until())
  // behind the loading screen nobody sees a picture: a few a second, so that what's in them is on its way to the chip, and the
  // time goes to what's being built. From the moment the screen's told to go it's every one again
  const veil = globalThis.SendyLoading, covered = () => Boolean(veil?.isOpen && veil.whole && !veil.going), HID = 250; // ms
  let hid = -HID;
  /** dt: s since the last one. flat: the canvas's own picture, in VR too (a photo). */
  function render(dt, flat = false) {
    // (half a place is never shown: the canvas keeps the picture it has, and a headset its room)
    if (rising && !flat) return void building();
    // (a new look resizes the canvas, and a resize wipes what's drawn: done after a draw, the screen showed a black frame)
    if (nextStep >= 0 && !pinned) {
      auto0 = auto.look;
      tier = worn ? tier : auto0.tier;
      nextStep = -1;
      applyTier();
    }
    SEE.engine = api;
    if (SEE.on && !flat) {
      // (in VR the headset's own picture is drawn from this scene, both eyes at once: vr/session.js)
      const step = pacer.end(building());
      if (step >= 0 && !pinned) nextStep = step;
      return void fpsBox.update(performance.now());
    }
    const unseen = !flat && covered();
    if (unseen) {
      building(); // (Auto doesn't hear of these)
      if (performance.now() - hid < HID) return void patience.ahead(scene, camera, composer.renderTarget1);
      hid = performance.now();
    }
    renderer.info.reset();
    photo = flat; // (there's only this one of it: it waits for all that's in it)
    try {
      composer.render(dt);
    } finally {
      photo = false;
    }
    patience.ahead(scene, camera, composer.renderTarget1);
    // the auto lag handler's verdict on this frame (only one pace() began: a photo's or a test's draw isn't a frame)
    const moved = unseen ? -1 : pacer.end(building());
    if (moved >= 0 && !pinned) nextStep = moved;
    const now = performance.now();
    fpsBox.update(now);
    if (!dbg) return;
    if (now - dbgAt < 250) return;
    dbgAt = now;
    const i = renderer.info;
    dbg.textContent = `${pacer.meter.fps.toFixed(0)} fps  level ${tier}${pinned ? " (set)" : ` (auto, step ${auto.step})`}  pr ${renderer.getPixelRatio().toFixed(2)}\nscene: ${sceneInfo.calls} calls  ${(sceneInfo.triangles / 1000).toFixed(1)}k tris\nframe: ${i.render.calls} calls  ${(i.render.triangles / 1000).toFixed(1)}k tris\ngeo ${i.memory.geometries}  tex ${i.memory.textures}  progs ${i.programs?.length ?? 0}\n${extra.text}`;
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
    /**
     * A place is going up, in short steps (engine/breath.js): till `ready` is done (30 s at most) nothing of it is drawn, the
     * loading screen stays, and whoever comes in a headset waits in the room. → ready
     */
    until(ready) {
      if (!rising++) setTimeout(early, 20);
      SEE.rising = api;
      const up = () => {
        rising--, settle();
        if (rising) return;
        if (SEE.rising === api) SEE.rising = null;
        for (const ok of stood) ok();
      };
      Promise.race([ready, nap(30_000)]).then(up, up);
      return ready;
    },
    /** Before a place is taken down for the next: the page's words for it are up, and a headset that was in it is in its room. */
    async aside() {
      await nap(30);
      if (!SEE.on) return;
      for (let k = 0; SEE.on && !SEE.room && k < 50; k++) await nap(10);
      await SEE.rest?.();
    },
    /** Till all that's in the scene has its shaders (ms at most): asked for a few at a time, and nothing stands still for them. */
    async shaders(ms = 2500) {
      patience.look(scene);
      for (const end = performance.now() + ms; (patience.queued || patience.busy) && performance.now() < end; await nap(4)) patience.ahead(scene, camera, composer.renderTarget1);
    },
    /** First thing in every animation frame (now: its time stamp): false when the frame-rate cap leaves this one out. */
    pace: (now) => pacer.begin(now) || SEE.on, // (a headset sets the pace itself)
    pacer,
    sceneInfo,
    debugText: extra,
    debug,
    /** No tone curve: its colors are what you see (vr/draw.js draws it so in a headset, too). */
    plain: tonemap === "linear",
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
      if (!pinned) auto.reset(), (auto0 = auto.look);
      tier = pinned ?? (worn ? (worn.tier ?? base) : auto0.tier);
      applyTier(true);
    },
    wear,
    /** Auto's look now: { step, steps, scale, shadow, bloom, grass, dist, every, slower } (null with a level pinned). */
    get look() {
      return pinned ? null : { step: auto.step, steps: auto.steps, slower: worn ? 1 : auto.slower, ...lookNow(), pr: renderer.getPixelRatio() };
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
      fn(asleep ? 512 : shadowNow);
      if (asleep) doze();
      return () => shadowListeners.delete(fn);
    },
    /** Renders info for tests: the scene's draw calls and triangles, and the whole frame's. */
    stats() {
      return { tier: Math.min(3, tier), level: tier, pinned: pinned != null, pixelRatio: renderer.getPixelRatio(), step: pinned ? null : auto.step, fps: pacer.meter.fps, window: pinned ? null : { ...auto.last }, shadow: shadowNow, bloom: bloom.enabled, scene: { ...sceneInfo }, frame: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 };
    },
    dispose() {
      composer.dispose?.();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
      dbg?.remove();
      fpsBox.dispose();
      removeEventListener("resize", onResize), removeEventListener("vr:off", onResize), removeEventListener("vr:off", back), removeEventListener("resize", grows), watch?.disconnect();
      if (SEE.engine === api) SEE.engine = null;
      if (SEE.rising === api) SEE.rising = null;
    },
  };
  // the loading screen, if one's up, stays until a picture has come out whole: 6 s at most, and not where none is drawn yet
  const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)), stood = new Set();
  const stands = () => new Promise((ok) => (rising ? stood.add(ok) : ok()));
  /** While a place goes up, the shaders of what's there already are being made. */
  function early() {
    if (!rising) return;
    if (!SEE.on) patience.look(scene), patience.ahead(scene, camera, composer.renderTarget1), passes();
    setTimeout(early, 20);
  }
  const sought = new WeakMap(); // (a pass's material → its version, once asked for)
  /** The passes' own, too (the glow's, the contact shade's, the grade's), each for what it's drawn onto. */
  function passes() {
    const on = composer.passes.filter((p) => p.enabled);
    for (const p of on) {
      const own = Object.values(p).flat(), sheet = own.find((x) => x?._mesh)?._mesh.geometry;
      const mats = [...new Set(own.map((x) => x?.material ?? x))].filter((m) => m?.isShaderMaterial && sought.get(m) !== m.version);
      if (!sheet || !mats.length) continue;
      for (const m of mats) sought.set(m, m.version);
      void shadersFor(renderer, mats.map((m) => new THREE.Mesh(sheet, m)), camera, p === on.at(-1) ? null : composer.renderTarget1, 0);
    }
  }
  let whole = null;
  /** More time for new shaders in each picture, till one has come out whole. */
  function settle() {
    patience.eager = true;
    const mine = (whole = patience.whole(12000).then(() => void (whole === mine && (patience.eager = false))));
  }
  settle();
  // (none is drawn: the screen has had forty beats and still no picture. Beats, not ms: a page that's busy building has had none)
  const beats = (n) => new Promise((ok) => requestAnimationFrame(function beat() { n-- > 0 ? requestAnimationFrame(beat) : ok(); }));
  if (veil?.done) {
    const first = !veil.whole, { done } = veil;
    veil.whole = () => stands().then(() => Promise.race([whole, nap(6000), beats(40).then(() => patience.pics && nap(6000))])); // (the newest engine's)
    if (first) veil.done = (o) => void ((veil.going = true), o?.quiet ? done(o) : veil.whole().then(() => done(o))); // (quiet: a page that has no world of its own to wait for)
  }
  offer(); // (a headset here: Enter VR)
  return api;
}
