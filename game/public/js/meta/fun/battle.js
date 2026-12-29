// A Glitchling battle (UNIVERSE.md §4, §6): the overlay that opens when
// something stirs in the tall grass. A little neon diorama of its own (the
// creature on its stage, your Sendling on yours, a synthwave sky and a grid
// floor, bloom on the neon), HP bars, and a JRPG text box with typed lines.
//
// Three moves, each of a type: Pump beats Hodl, Hodl beats Dump, Dump beats
// Pump. A move that beats the creature's type lands big; one its type beats
// barely scratches. The creature hits back with its own type against the
// stance your move left you in. Then a throw of the Capture Cube: it wobbles,
// and the server rolls the catch from the species' rarity and the HP left
// (game/meta/items.mjs). One cube per encounter, and the encounter lasts five
// minutes. Nothing can be lost: you can run, or faint and wake up at your save
// crystal. Glitchlings are the game's own creatures, never tokens.
//
// It lives in Menu.panel("battle"), so the world holds still under it, the
// world's keys stand down, and ✕ or Esc runs back to the path.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { h } from "../../ui.js";
import { typewriter } from "../../engine/juice.js";
import { here } from "../../nav.js";
import { reducedMotion } from "../../engine/loop.js";
import { fileUrl, getManifest, instantiate, loadGLB } from "../assets.js";
import { createAvatar } from "../avatar.js";
import { createFx } from "../fx.js";
import { PAL, neon, toy } from "../mats.js";
import { Menu } from "../menu.js";
import { TYPE_LOOK, catchOdds, tryCatch, typeMul } from "./progress.js";
import { crtPass } from "./retro.js";
import { play } from "./sounds.js";
import { between as rand } from "../../helpers.js";
import { keepPixels } from "../../vr/see.js";
import { sizeOf } from "../../onpage.js";
import { ratio } from "../../crisp.js";

const ME_HP = 34;
const MOVES = ["pump", "dump", "hodl"];
const BEATS = { pump: "hodl", hodl: "dump", dump: "pump" };
// each species' own counter-attack (original names)
const SIGNATURE = { sparkfly: "Static Flutter", rocketoad: "Moon Leap", moonhop: "Crater Hop", blazepup: "Ember Yip", drizzlet: "Red Drizzle", dipduck: "Dip Dive", slumpslug: "Slow Slump", bluboo: "Boo Bubble", vaultle: "Vault Slam", gripcrab: "Diamond Pinch", pebblet: "Pebble Roll", mossmole: "Root Grip" };
export const CUBE_SVG = `<svg class="fun-cube-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 21 7.3v9.4L12 21.5 3 16.7V7.3Z" fill="#1d3a06" stroke="#c6f000" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 7.3 12 12l9-4.7M12 12v9.5" fill="none" stroke="#c6f000" stroke-width="1.6"/><circle cx="12" cy="12" r="2.2" fill="#e8ff7a"/></svg>`;

const ease = { out: (k) => 1 - (1 - k) ** 3, inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2), lin: (k) => k, back: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2 };

// --- the stage: a synthwave sky, a grid floor ----------------------------------------------------------------
function skyDome() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: 0.5 } },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uSun; varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 top = vec3(0.03, 0.01, 0.09), mid = vec3(0.23, 0.04, 0.33), hor = vec3(1.0, 0.17, 0.62), low = vec3(0.02, 0.01, 0.05);
        vec3 c = y > 0.0 ? mix(mix(hor, mid, smoothstep(0.0, 0.16, y)), top, smoothstep(0.14, 0.6, y)) : low;
        // the striped sun, sinking behind the far stage
        vec2 sp = vec2(atan(d.x, -d.z) - uSun, y - 0.07);
        float r = length(sp * vec2(1.0, 1.1));
        if (r < 0.17 && y > 0.0) {
          float k = clamp((sp.y + 0.17) / 0.34, 0.0, 1.0);
          vec3 sun = mix(vec3(1.0, 0.05, 0.42), vec3(1.0, 0.66, 0.06), k * k) * 0.95;
          // the classic cuts across its lower half, thicker toward the horizon
          float cut = step(1.0 - clamp((0.03 - sp.y) * 4.0, 0.0, 0.6), fract(sp.y * 52.0));
          c = mix(c, sun, smoothstep(0.17, 0.163, r) * (1.0 - cut));
        }
        // neon mountains on the horizon
        float ang = atan(d.x, -d.z);
        float mtn = 0.035 + 0.05 * abs(fract(ang * 2.3) - 0.5) + 0.025 * abs(fract(ang * 5.1 + 0.3) - 0.5);
        if (y > 0.0 && y < mtn) c = mix(vec3(0.05, 0.01, 0.1), vec3(0.0, 0.9, 1.0) * 1.5, smoothstep(mtn - 0.004, mtn, y));
        // stars
        vec2 g = floor(vec2(ang * 120.0, y * 160.0));
        float st = step(0.996, hash(g)) * smoothstep(0.15, 0.4, y) * (0.6 + 0.4 * sin(uTime * 2.0 + hash(g + 3.0) * 30.0));
        c += vec3(st);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  m.name = "Neon_battleSky";
  const s = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), m);
  s.renderOrder = -2;
  return s;
}
function gridFloor() {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; varying vec3 vW;
      void main() {
        vec2 p = vW.xz / 1.6 + vec2(0.0, uTime * 0.35);
        vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        float dist = length(vW.xz);
        float fade = smoothstep(55.0, 8.0, dist);
        vec3 col = mix(vec3(0.0, 0.85, 1.0), vec3(1.0, 0.17, 0.84), smoothstep(4.0, 30.0, dist)) * 1.8;
        vec3 base = vec3(0.025, 0.012, 0.06);
        gl_FragColor = vec4(base + col * line * fade, smoothstep(70.0, 35.0, dist));
      }`,
  });
  m.name = "Neon_battleGrid";
  const f = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), m);
  f.renderOrder = -1;
  return f;
}
function stage(color, r) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, 0.34, 48), toy(PAL.ink, { rim: color, rimStrength: 0.9 }));
  base.position.y = 0.17;
  base.receiveShadow = true;
  const top = new THREE.Mesh(new THREE.CircleGeometry(r * 0.94, 48).rotateX(-Math.PI / 2), toy("#2c1c52", { rough: 0.3, rim: color, rimStrength: 0.2 }));
  top.position.y = 0.345;
  top.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.05, 8, 64).rotateX(Math.PI / 2), neon(color, 3.2));
  ring.position.y = 0.35;
  const inner = new THREE.Mesh(new THREE.TorusGeometry(r * 0.55, 0.025, 6, 48).rotateX(Math.PI / 2), neon(color, 2.2));
  inner.position.y = 0.35;
  g.add(base, top, ring, inner);
  g.userData.top = 0.35;
  return g;
}

/**
 * Opens the battle for an encounter (POST /encounter's answer). species: world-items.json's entry.
 * Resolves with { result: "caught" | "breakout" | "ko" | "fainted" | "ran" | "expired", star?, saved?, chance? }.
 */
export function openBattle({ enc, species, colors = null, look = null, retro = false, guest = false, name = "You" }) {
  return new Promise((resolve) => {
    const type = species.type ?? enc.type;
    const T = TYPE_LOOK[type];
    const man = getManifest().creatures?.[species.id] ?? {};
    const reduced = reducedMotion();
    const foe = { hp: enc.maxHp, max: enc.maxHp, level: enc.level, name: species.name, rare: species.rarity === "rare" };
    const me = { hp: ME_HP, max: ME_HP };
    let alive = true, finished = false, busy = true, pendingCatch = null, outcome = null, raf = 0;

    // --- the page ------------------------------------------------------------------------------------------
    const hpRow = () => h("div.fun-b-hp", h("small", "HP"), h("span.fun-b-bar", h("i")), h("span.fun-b-num"));
    const foeCard = h("div.fun-b-card.fun-b-foe", h("div.fun-b-name", h("b", foe.name), h("span.fun-b-lv", `Lv ${foe.level}`)), h("div.fun-b-tags", h(`span.fun-type`, { "data-type": type }, `${T.icon} ${T.word}`), foe.rare ? h("span.fun-rare", "✦ Rare") : h("span.fun-common", "Common")), hpRow());
    const meCard = h("div.fun-b-card.fun-b-me", h("div.fun-b-name", h("b", name), h("span.fun-b-lv", "Sendling")), hpRow());
    const text = h("p.fun-b-text", { "aria-live": "polite" });
    const moveBtns = MOVES.map((mv, i) =>
      h(`button.fun-move`, { type: "button", "data-move": mv, "data-tip": `${TYPE_LOOK[mv].word}: beats ${TYPE_LOOK[BEATS[mv]].word} (key ${i + 1})`, onclick: () => pick(mv) }, h("span.fun-move-ico", { "aria-hidden": "true" }, TYPE_LOOK[mv].icon), h("b", TYPE_LOOK[mv].word), h("small", `beats ${TYPE_LOOK[BEATS[mv]].word}`)),
    );
    const oddsEl = h("small.fun-odds");
    const cubeBtn = h("button.fun-cube", { type: "button", "data-tip": "Throw the Capture Cube: one per encounter. The lower its HP, the better the odds (key C)", onclick: () => pick("cube") }, h("span.fun-move-ico", { html: CUBE_SVG }), h("b", "Capture Cube"), oddsEl);
    const runBtn = h("button.fun-run", { type: "button", "data-tip": "Run back to the path: nothing is lost (key R or Esc)", onclick: () => pick("run") }, h("span.fun-move-ico", { "aria-hidden": "true" }, "🏃"), h("b", "Run"));
    const menu = h("div.fun-b-menu.is-off", { role: "group", "aria-label": "Your move" }, moveBtns, cubeBtn, runBtn);
    const endBtn = h("button.btn.btn-primary.fun-b-done", { type: "button", "data-tip": "Back to the 3D world (Esc)", onclick: () => finish() }, "Back to the world ▶");
    const endRow = h("div.fun-b-end.is-off", endBtn);
    const box = h("div.fun-b-box", h("div.fun-b-textrow", text, h("span.fun-b-more", { "aria-hidden": "true" }, "▼")), h("div.fun-b-deck", menu, endRow));
    const pops = h("div.fun-b-pops", { "aria-hidden": "true" });
    const canvas = h("canvas.fun-b-gl", { "aria-hidden": "true" });
    const wipe = h("div.fun-b-wipe", { "aria-hidden": "true" });
    const flash = h("div.fun-b-flash", { "aria-hidden": "true" });
    const root = h("div.fun-battle", { "data-type": type, style: { "--type": T.color } }, canvas, flash, foeCard, meCard, pops, box, wipe);
    const panel = Menu.panel({ id: "battle", title: `A ${foe.name} battle`, body: root, wide: true, onClose: () => onClosed() });
    panel.el.classList.add("fun-battle-sheet");
    const hpDraw = () => {
      for (const [card, who] of [[foeCard, foe], [meCard, me]]) {
        const k = Math.max(0, who.hp / who.max);
        const bar = card.querySelector(".fun-b-bar i");
        bar.style.width = `${(k * 100).toFixed(1)}%`;
        bar.dataset.level = k > 0.5 ? "ok" : k > 0.2 ? "low" : "crit";
        card.querySelector(".fun-b-num").textContent = `${Math.max(0, Math.round(who.hp))}/${who.max}`;
      }
      const odds = catchOdds(species.rarity, Math.round(foe.hp), foe.max);
      oddsEl.textContent = foe.hp <= 0 ? "can't: fainted" : `odds ~${Math.round(odds * 100)}%`;
      oddsEl.dataset.level = odds >= 0.6 ? "good" : odds >= 0.3 ? "fair" : "slim";
    };
    hpDraw();

    // --- the 3D diorama ---------------------------------------------------------------------------------------
    const renderer = keepPixels(new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", stencil: false }));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2("#2a0a3c", 0.012);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.15, 1.3);
    bloom.compositeMaterial.uniforms.bloomFactors.value = [1.0, 0.45, 0.15, 0.05, 0];
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const crt = crtPass(renderer);
    crt.enabled = Boolean(retro);
    composer.addPass(crt);

    const sky = skyDome(), floor = gridFloor();
    scene.add(sky, floor);
    scene.add(new THREE.HemisphereLight("#c9c0ff", "#2a1040", 0.95));
    const key = new THREE.DirectionalLight("#ffe6cc", 2.3);
    key.position.set(3.5, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 25 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.04;
    const fillL = new THREE.DirectionalLight("#6fc8ff", 0.7);
    fillL.position.set(-6, 3, 2);
    const rimL = new THREE.DirectionalLight("#ff5ab8", 1.1);
    rimL.position.set(1, 4, -9);
    scene.add(key, fillL, rimL);
    const F = new THREE.Vector3(1.9, 0, -2.9), M = new THREE.Vector3(-2.3, 0, 1.9);
    const foeStage = stage(T.color, 1.35), meStage = stage(PAL.acid, 1.2);
    foeStage.position.copy(F);
    meStage.position.copy(M);
    scene.add(foeStage, meStage);
    let rareRing = null;
    if (foe.rare) {
      rareRing = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.03, 6, 64).rotateX(Math.PI / 2), neon(PAL.gold, 3));
      rareRing.position.set(F.x, 0.08, F.z);
      scene.add(rareRing);
    }
    const fx = createFx(scene);

    // the creature (a toy stand-in until its model is in)
    const creature = new THREE.Group();
    creature.position.set(F.x, 0.35, F.z);
    creature.rotation.y = Math.atan2(M.x - F.x, M.z - F.z);
    scene.add(creature);
    let mixer = null, clips = {}, foeModel = null, foeH = 1.1;
    const foeFlash = [];
    const acting = { name: null };
    function clip(name, { once = false, fade = 0.15 } = {}) {
      const a = clips[name];
      if (!a) return 0;
      const prev = acting.name && clips[acting.name];
      a.reset();
      a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
      a.clampWhenFinished = once;
      a.enabled = true;
      a.setEffectiveWeight(1);
      if (prev && prev !== a) a.crossFadeFrom(prev, fade, false);
      a.play();
      acting.name = name;
      return a.getClip().duration;
    }
    const foeReady = (async () => {
      const g = man.file ? await loadGLB(fileUrl(man.file)) : null;
      if (!alive) return;
      if (g) {
        foeModel = instantiate(g, { ownMaterials: true, rim: T.color });
        const want = THREE.MathUtils.clamp(1.3 / (man.height || 0.8), 1.25, 2.3);
        foeModel.scale.setScalar(want);
        foeH = (man.height || 0.8) * want;
        mixer = new THREE.AnimationMixer(foeModel);
        for (const c of g.animations) clips[c.name] = mixer.clipAction(c);
      } else {
        foeModel = new THREE.Group();
        const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 18), toy(T.color, { rim: "#ffffff" }));
        body.position.y = 0.55;
        foeModel.add(body);
        for (const sx of [-0.2, 0.2]) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), toy("#ffffff"));
          eye.position.set(sx, 0.7, 0.45);
          foeModel.add(eye);
        }
        foeH = 1.1;
      }
      foeModel.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        for (const m of [o.material].flat()) if (m.isMeshStandardMaterial && !/^Neon_/i.test(m.name ?? "")) foeFlash.push({ m, e: m.emissive.clone(), i: m.emissiveIntensity });
      });
      creature.add(foeModel);
    })();

    // your Sendling, in your colours and your gear
    const av = createAvatar({ colors, shadows: true });
    av.root.position.set(M.x, 0.35, M.z);
    av.root.rotation.y = Math.atan2(F.x - M.x, F.z - M.z);
    av.root.scale.setScalar(0.76);
    scene.add(av.root);
    av.ready?.then(() => {
      if (colors) av.setTints(colors);
      if (look?.attach) for (const [slot, from] of Object.entries(look.attach)) for (const c of from?.children ?? []) av.attach?.[slot]?.add(c.clone());
    });

    const tweens = new Set();
    const busyTween = () => tweens.size > 0;

    // --- framing: the free space above the text box ------------------------------------------------------
    const camFrom = new THREE.Vector3(), camAt = new THREE.Vector3(), shake = { t: 0, a: 0 };
    function resize() {
      const w = Math.max(1, root.clientWidth), hh = Math.max(1, root.clientHeight);
      // the screen's own ratio while the picture stays within 2560 × 1440 dots (a phone: 3), never under 1.5
      renderer.setPixelRatio(Math.max(Math.min(1.5, ratio()), Math.min(ratio(), Math.sqrt((2560 * 1440) / (w * hh)))));
      renderer.setSize(w, hh, false);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, hh);
      bloom.resolution.set(w / 2, hh / 2);
      const aspect = w / hh;
      const k = THREE.MathUtils.clamp((aspect - 0.5) / (1.7 - 0.5), 0, 1); // 0 a phone held upright, 1 a wide screen
      const L = (a, b) => THREE.MathUtils.lerp(a, b, k);
      camera.fov = L(48, 36);
      camFrom.set(L(-1.1, -3.2), L(3.2, 2.05), L(11.6, 7.8));
      camAt.set(L(0.25, 0.6), L(1.6, 1.5), L(-0.9, -1.6));
      // the stages close in on a narrow screen (between turns: a phone turned mid-move keeps its spots)
      if (!busyTween()) {
        F.set(L(1.05, 3.0), 0, L(-2.6, -2.6));
        M.set(L(-1.05, -2.3), 0, L(2.6, 1.9));
        foeStage.position.copy(F);
        meStage.position.copy(M);
        creature.position.set(F.x, creature.position.y, F.z);
        creature.rotation.y = Math.atan2(M.x - F.x, M.z - F.z);
        av.root.position.set(M.x, av.root.position.y, M.z);
        av.root.rotation.y = Math.atan2(F.x - M.x, F.z - M.z);
        rareRing?.position.set(F.x, 0.08, F.z);
      }
      root.style.setProperty("--box-h", `${box.offsetHeight}px`);
      sky.material.uniforms.uSun.value = Math.atan2(F.x - camFrom.x, -(F.z - camFrom.z)) + 0.06;
      camera.aspect = aspect;
      const lift = Math.min(hh * 0.42, box.offsetHeight * 0.55);
      camera.setViewOffset(w, hh + 2 * lift, 0, 2 * lift, w, hh);
      camera.updateProjectionMatrix();
    }
    const ro = new ResizeObserver(() => resize());
    ro.observe(root);
    ro.observe(box);
    resize();

    // --- tweens, the loop ---------------------------------------------------------------------------------------

    /** Runs fn(k) for k 0→1 over ms (at once under reduced motion); resolves at the end (or when the battle closes). */
    const tween = (ms, fn, ez = ease.out) =>
      new Promise((res) => {
        if (reduced || !alive) {
          fn(1);
          return res();
        }
        tweens.add({ t: 0, ms, fn, ez, res });
      });
    const wait = (ms) => new Promise((r) => setTimeout(r, alive ? (reduced ? Math.min(ms, 250) : ms) : 0));
    let last = performance.now(), clock = 0;
    const tmp = new THREE.Vector3();
    function loop(now) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      for (const tw of [...tweens]) {
        tw.t += dt * 1000;
        const k = Math.min(1, tw.t / tw.ms);
        tw.fn(tw.ez(k));
        if (k >= 1) (tweens.delete(tw), tw.res());
      }
      mixer?.update(dt);
      av.motion.grounded = true;
      av.motion.speed = 0;
      av.update(dt, clock, reduced);
      sky.material.uniforms.uTime.value = floor.material.uniforms.uTime.value = reduced ? 0 : clock;
      if (crt.enabled) crt.tick(clock);
      fx.update(dt, sizeOf(canvas).h / (2 * Math.tan((camera.fov * Math.PI) / 360)));
      // the camera: a slow drift, a shake on big hits
      shake.t = Math.max(0, shake.t - dt);
      const sh = shake.t > 0 ? shake.a * (shake.t / 0.35) : 0;
      camera.position.copy(camFrom);
      if (!reduced) camera.position.x += Math.sin(clock * 0.35) * 0.18;
      if (sh) camera.position.add(tmp.set(rand(-1, 1), rand(-1, 1), 0).multiplyScalar(sh));
      camera.lookAt(camAt);
      composer.render(dt);
    }
    raf = requestAnimationFrame(loop);

    // --- moments ----------------------------------------------------------------------------------------------
    const at = (v) => {
      const p = v.clone().project(camera), { w, h: tall } = sizeOf(canvas);
      return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * tall };
    };
    const foeTop = () => new THREE.Vector3(F.x, 0.35 + foeH * 1.05, F.z);
    const meTop = () => new THREE.Vector3(M.x, 0.35 + 1.75, M.z);
    function popText(where, txt, kind = "dmg") {
      const { x, y } = at(where);
      const el = h(`span.fun-b-pop.fun-b-pop-${kind}`, { style: { left: `${x}px`, top: `${y}px` } }, txt);
      pops.append(el);
      setTimeout(() => el.remove(), 1300);
    }
    function hitFlash(color = "#ffffff") {
      if (reduced) return;
      flash.style.background = color;
      flash.classList.remove("on");
      void flash.offsetWidth;
      flash.classList.add("on");
    }
    function bump(a) {
      if (reduced) return;
      shake.t = 0.35;
      shake.a = a;
    }
    function glowFoe(on) {
      for (const f of foeFlash) {
        if (on) f.m.emissive.set("#ffffff"), (f.m.emissiveIntensity = 0.9);
        else f.m.emissive.copy(f.e), (f.m.emissiveIntensity = f.i);
      }
    }
    /** Types a line in the box; resolves a beat after it's typed (a press skips ahead). */
    let skip = null;
    async function say(line, hold = 650) {
      if (!alive) return;
      box.classList.add("is-talking");
      const tw = typewriter(text, line, { cps: 52, onChar: (i) => i % 3 === 0 && play("type") });
      skip = () => tw.skip?.();
      await tw;
      skip = null;
      if (!alive) return;
      await new Promise((r) => {
        const tm = setTimeout(r, reduced ? Math.min(hold, 400) : hold);
        skip = () => (clearTimeout(tm), r());
      });
      skip = null;
      box.classList.remove("is-talking");
    }
    /** A shot from one spot to another in a type's colour (pump arcs high, dump falls from above, hodl skims the ground). */
    async function shot(from, to, kind, color) {
      const ball = new THREE.Mesh(kind === "hodl" ? new THREE.OctahedronGeometry(0.2, 0) : new THREE.SphereGeometry(0.17, 16, 12), neon(color, 3.4));
      scene.add(ball);
      const a = from.clone(), b = to.clone();
      if (kind === "dump") a.set(b.x + 0.4, b.y + 4.5, b.z + 0.2);
      const apex = kind === "pump" ? 2.4 : kind === "hodl" ? 0.15 : 0;
      let lastSpark = 0;
      await tween(kind === "dump" ? 320 : 460, (k) => {
        ball.position.lerpVectors(a, b, k);
        ball.position.y += Math.sin(k * Math.PI) * apex;
        ball.rotation.y = k * 12;
        if (k - lastSpark > 0.08) {
          lastSpark = k;
          fx.sparks(ball.position.x, ball.position.y, ball.position.z, color, 3);
        }
      }, kind === "dump" ? ease.lin : ease.inOut);
      scene.remove(ball);
      ball.geometry.dispose();
      fx.sparks(b.x, b.y, b.z, color, 26);
      fx.sparks(b.x, b.y, b.z, "#ffffff", 8);
    }

    async function intro() {
      play("encounter");
      wipe.classList.add("on");
      await foeReady;
      if (!alive) return;
      creature.position.y = reduced ? 0.35 : 4.2;
      creature.scale.setScalar(reduced ? 1 : 0.6);
      clip("Idle");
      await wait(reduced ? 0 : 380);
      await tween(520, (k) => {
        creature.position.y = 0.35 + (1 - k) * 3.85;
        creature.scale.setScalar(0.6 + 0.4 * k);
      }, ease.lin);
      fx.sparks(F.x, 0.5, F.z, T.color, 30);
      bump(0.08);
      play("land", { impact: 0.6 });
      clip("Hop", { once: true });
      setTimeout(() => alive && clip("Idle"), 700);
      await say(foe.rare ? `Whoa, a rare one! A ${foe.name} glitched out of the grass, all sparkly.` : `Rustle rustle… a ${foe.name} glitched out of the grass!`, 500);
    }
    function choose() {
      return new Promise((res) => {
        if (!alive) return res(null);
        text.textContent = "What's the play?";
        menu.classList.remove("is-off");
        busy = false;
        hpDraw();
        cubeBtn.disabled = foe.hp <= 0;
        chooseFn = (mv) => {
          busy = true;
          chooseFn = null;
          menu.classList.add("is-off");
          res(mv);
        };
        requestAnimationFrame(() => moveBtns[0].focus({ preventScroll: true }));
      });
    }
    let chooseFn = null;
    function pick(mv) {
      if (busy || !chooseFn) return;
      play("blip");
      chooseFn(mv);
    }

    async function yourMove(mv) {
      const L = TYPE_LOOK[mv];
      play(mv);
      av.gesture("Cheer", 0.7);
      const home = av.root.position.clone(), toward = F.clone().sub(M).setY(0).normalize().multiplyScalar(0.7);
      await tween(180, (k) => av.root.position.copy(home).addScaledVector(toward, k), ease.out);
      await say(`You go ${L.word}! ${L.icon}`, 120);
      const shotP = shot(new THREE.Vector3(M.x, 1.4, M.z), new THREE.Vector3(F.x, 0.35 + foeH * 0.55, F.z), mv, L.color);
      tween(260, (k) => av.root.position.copy(home).addScaledVector(toward, 1 - k), ease.inOut);
      await shotP;
      const mul = typeMul(mv, type);
      const crit = Math.random() < 0.08;
      const dmg = Math.max(1, Math.round(foe.max * rand(0.17, 0.24) * mul * (crit ? 1.5 : 1)));
      const from = foe.hp;
      foe.hp = Math.max(0, foe.hp - dmg);
      play(mul > 1 ? "hitBig" : mul < 1 ? "hitWeak" : "hit");
      glowFoe(true);
      setTimeout(() => glowFoe(false), 110);
      clip("Hit", { once: true });
      setTimeout(() => alive && foe.hp > 0 && clip("Idle"), 650);
      bump(mul > 1 ? 0.12 : 0.05);
      if (mul > 1) hitFlash(L.color);
      popText(foeTop(), `−${dmg}`, mul > 1 ? "big" : mul < 1 ? "weak" : "dmg");
      await tween(420, (k) => {
        foe.hp = from - (from - Math.max(0, from - dmg)) * k;
        hpDraw();
      });
      foe.hp = Math.max(0, from - dmg);
      hpDraw();
      if (crit) await say("Critical send!", 300);
      if (mul > 1) await say(`Massive send! ${L.word} beats ${TYPE_LOOK[type].word}.`, 450);
      else if (mul < 1) await say(`Meh. ${TYPE_LOOK[type].word} shrugs off ${L.word}.`, 450);
    }
    async function theirMove(stance) {
      await wait(250);
      const sig = SIGNATURE[species.id] ?? "a Glitch Bop";
      clip("Hop", { once: true });
      const home = creature.position.clone(), toward = M.clone().sub(F).setY(0).normalize().multiplyScalar(0.5);
      await tween(200, (k) => creature.position.copy(home).addScaledVector(toward, k));
      await say(`${foe.name} hits back with ${sig}!`, 100);
      tween(240, (k) => creature.position.copy(home).addScaledVector(toward, 1 - k), ease.inOut);
      setTimeout(() => alive && clip("Idle"), 600);
      if (Math.random() < 0.1) {
        await shot(new THREE.Vector3(F.x, 0.35 + foeH * 0.5, F.z), new THREE.Vector3(M.x + 1.4, 0.6, M.z + 0.8), type, T.color);
        await say(`${foe.name} whiffs it. Phew!`, 350);
        return;
      }
      await shot(new THREE.Vector3(F.x, 0.35 + foeH * 0.5, F.z), new THREE.Vector3(M.x, 1.3, M.z), type, T.color);
      const mul = typeMul(type, stance);
      const dmg = Math.max(1, Math.round((3 + foe.level * 0.45 + rand(0, 3)) * (mul > 1 ? 1.6 : mul < 1 ? 0.55 : 1)));
      const from = me.hp;
      play("ouch");
      av.squash(-0.7);
      hitFlash("#ff2b5a");
      bump(0.1);
      popText(meTop(), `−${dmg}`, "hurt");
      await tween(380, (k) => {
        me.hp = from - Math.min(from, dmg) * k;
        hpDraw();
      });
      me.hp = Math.max(0, from - dmg);
      hpDraw();
      if (mul > 1) await say(`Ouch: ${TYPE_LOOK[type].word} beats the ${TYPE_LOOK[stance].word} stance you were in.`, 450);
      else if (mul < 1) await say(`Your ${TYPE_LOOK[stance].word} stance soaks most of it up.`, 400);
    }

    async function cube() {
      const odds = catchOdds(species.rarity, Math.round(foe.hp), foe.max);
      await say("Capture Cube… go!", 60);
      play("toss");
      const g = getManifest().props?.captureCube?.file ? await loadGLB(fileUrl(getManifest().props.captureCube.file)) : null;
      const cubeObj = g ? instantiate(g, { shadows: true, ownMaterials: true }) : new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0, 0.25, 0), toy("#1d3a06", { rim: PAL.acid, rimStrength: 1 }));
      cubeObj.traverse((o) => o.isMesh && [o.material].flat().forEach((mt) => /^Neon_/i.test(mt.name ?? "") && (mt.emissiveIntensity = 1.15)));
      cubeObj.scale.setScalar(1.15);
      scene.add(cubeObj);
      // the server rolls it now; the throw and the wobbles play while it does
      pendingCatch = tryCatch(enc.encounter, Math.round(foe.hp)).catch((e) => ({ caught: false, error: e?.message ?? String(e) }));
      const a = new THREE.Vector3(M.x + 0.3, 1.5, M.z), b = new THREE.Vector3(F.x, 0.35 + foeH * 0.6, F.z);
      av.gesture("Cheer", 0.6);
      await tween(560, (k) => {
        cubeObj.position.lerpVectors(a, b, k);
        cubeObj.position.y += Math.sin(k * Math.PI) * 1.6;
        cubeObj.rotation.set(k * 9, k * 6, 0);
      }, ease.inOut);
      // the Glitchling zips into the cube
      play("zap");
      fx.warp(F.x, 0.35, F.z, PAL.acid);
      hitFlash(PAL.acid);
      await tween(260, (k) => creature.scale.setScalar(Math.max(0.001, 1 - k)), ease.lin);
      creature.visible = false;
      const top = 0.35;
      await tween(380, (k) => {
        cubeObj.position.set(F.x, top + (1 - k) * (b.y - top) + Math.abs(Math.sin(k * Math.PI * 2)) * 0.3 * (1 - k), F.z);
        cubeObj.rotation.set(0, 0.5, 0);
      }, ease.lin);
      play("land", { impact: 0.4 });
      // wobble, wobble… then the server's answer
      let r = null;
      pendingCatch.then((x) => (r = x));
      const wobbles = async () => {
        await wait(320);
        play("wobble");
        await tween(420, (k) => (cubeObj.rotation.z = Math.sin(k * Math.PI * 2) * 0.42), ease.lin);
      };
      await wobbles();
      while (!r && alive) await wait(120);
      if (!alive) return { result: r?.caught ? "caught" : "ran", ...r };
      const n = r.caught ? 2 : r.chance >= 0.5 ? 1 : r.chance >= 0.25 ? Math.round(Math.random()) : 0;
      for (let i = 0; i < n && alive; i++) await wobbles();
      await wait(380);
      if (r.caught) {
        play("lock");
        fx.sparks(F.x, 0.9, F.z, PAL.acid, 30);
        fx.sparks(F.x, 0.9, F.z, PAL.gold, 24);
        await tween(240, (k) => cubeObj.scale.setScalar(1.15 * (1 + Math.sin(k * Math.PI) * 0.25)));
        play("caught");
        import("../../engine/music.js").then((m) => m.Music.sting("victory")).catch(() => {});
        av.gesture("Cheer", 2);
        for (let i = 0; i < 3; i++) setTimeout(() => alive && fx.sparks(F.x + rand(-1, 1), 1.6 + rand(0, 1), F.z + rand(-0.5, 0.5), ["#c6f000", "#ff2bd6", "#00e5ff", "#ffb340"][i % 4], 30), i * 220);
        await say(`Click! ${foe.name} is in the cube. Glitchdex updated.${r.saved ? "" : guest ? " (A guest's catches live in this browser.)" : ""}`, 900);
        return { result: "caught", ...r };
      }
      // it breaks out
      play("breakout");
      fx.sparks(F.x, 0.8, F.z, T.color, 34);
      hitFlash(T.color);
      scene.remove(cubeObj);
      creature.visible = true;
      clip("Happy");
      await tween(300, (k) => creature.scale.setScalar(Math.max(0.001, k)), ease.back);
      if (r.expired) {
        await say(`${foe.name} got bored and wandered off (encounters last five minutes).`, 700);
        await tween(500, (k) => (creature.position.x = F.x + k * 6), ease.inOut);
        return { result: "expired", ...r };
      }
      if (r.error) {
        await say(`The cube fizzled (${String(r.error).slice(0, 80)}). ${foe.name} hopped away.`, 900);
        return { result: "error", ...r };
      }
      await say(`Argh, so close! ${foe.name} popped out of the cube and zipped back into the grass.`, 500);
      await tween(520, (k) => {
        creature.position.x = F.x + k * 7;
        creature.position.y = 0.35 + Math.abs(Math.sin(k * Math.PI * 3)) * 0.8;
      }, ease.inOut);
      await say(odds < 0.5 ? "Tip: knock its HP down first. The lower it is, the better the cube's odds." : "The odds were good, too. Next time!", 900);
      return { result: "breakout", ...r };
    }

    async function foeFaints() {
      play("faint");
      clip("Faint", { once: true });
      await wait(900);
      fx.sparks(F.x, 0.8, F.z, T.color, 28);
      await tween(380, (k) => creature.scale.setScalar(Math.max(0.001, 1 - k)), ease.lin);
      await say(`${foe.name} fizzled out and blinked back into the grass. Weaken it, don't wipe it, to catch one.`, 900);
      return { result: "ko" };
    }
    async function youFaint() {
      play("faint");
      import("../../engine/music.js").then((m) => m.Music.sting("defeat")).catch(() => {});
      await tween(700, (k) => {
        av.root.rotation.z = k * 1.3;
        av.root.position.y = 0.35 - k * 0.2;
      });
      await say("Your Sendling ran out of juice! Back to your save crystal for a breather. Nothing is lost.", 900);
      return { result: "fainted" };
    }

    // --- the battle --------------------------------------------------------------------------------------------
    (async () => {
      let out = { result: "ran" };
      try {
        await intro();
        for (;;) {
          if (!alive) return;
          const mv = await choose();
          if (!alive || !mv) return;
          if (mv === "run") {
            play("flee");
            await say("You tiptoed back to the path.", 500);
            out = { result: "ran" };
            break;
          }
          if (mv === "cube") {
            out = await cube();
            break;
          }
          await yourMove(mv);
          if (foe.hp <= 0) {
            out = await foeFaints();
            break;
          }
          await theirMove(mv);
          if (me.hp <= 0) {
            out = await youFaint();
            break;
          }
        }
      } catch (e) {
        console.warn("battle", e);
        out = { result: "error" };
      }
      if (!alive) return;
      outcome = out;
      if (out.result === "ran") return finish();
      menu.classList.add("is-off");
      endRow.classList.remove("is-off");
      busy = true;
      endBtn.focus({ preventScroll: true });
    })();

    // --- keys, the way out -----------------------------------------------------------------------------------
    root.addEventListener("keydown", (e) => {
      const k = e.code;
      if (k === "Digit1" || k === "Digit2" || k === "Digit3") pick(MOVES[Number(k.slice(5)) - 1]);
      else if (k === "KeyC") pick("cube");
      else if (k === "KeyR") pick("run");
      else if ((k === "Space" || k === "Enter") && skip && !e.target.closest("button")) skip();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    root.addEventListener("click", (e) => {
      if (!e.target.closest("button") && skip) skip();
    });
    const onHash = () => here() !== "world" && panel.close(true);
    addEventListener("routechange", onHash);
    addEventListener("popstate", onHash);

    function cleanup() {
      alive = false;
      cancelAnimationFrame(raf);
      for (const tw of tweens) tw.res();
      tweens.clear();
      ro.disconnect();
      removeEventListener("routechange", onHash);
      removeEventListener("popstate", onHash);
      composer.dispose?.();
      target.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    }
    /** The battle's done: close it (if it's still up) and say how it went. */
    function finish() {
      if (finished) return;
      finished = true;
      cleanup();
      panel.close(true);
      resolve(outcome ?? { result: "ran" });
    }
    /** ✕ or Esc: run (a cube already thrown still lands; its answer comes back with it). */
    function onClosed() {
      if (finished) return;
      finished = true;
      const wasCatching = pendingCatch && !outcome;
      cleanup();
      if (wasCatching) pendingCatch.then((r) => resolve({ result: r?.caught ? "caught" : "ran", ...r }));
      else resolve(outcome ?? { result: "ran" });
    }
  });
}
