/* ============================================================================
   Kingdom Sea: sail your sloop around a tropical, pirate-era archipelago.

   You board at the 3D docks (/kingdomdocks, end of the west pier)
   and dock back at Kingdom Docks to go ashore. Coins from barrels and treasure
   chests go into the same save (realm.js) as the rest of the game; looted
   chests are remembered on this device.

   - Ocean: one big plane that follows the boat, waved in the vertex shader by
     a sum of sines (the same function the boat samples on the CPU, so it rides
     the swell). The fragment shader paints Wind Waker-style toon water: deep
     blue to cyan by wave height, drifting white wind streaks, turquoise
     shallows and pulsing foam rings around every island, glints, and fog
     into the horizon colour of the sky dome.
   - Boat: throttle by sail level (W/S), steer (A/D), Shift for a gust;
     pitch and roll follow the waves, it leans into turns, the sail billows
     with speed and furls when stopped. Islands and galleons push it back.
   - The picture is the games' own engine's (js/meta/engine.js), with this sea's
     colors as they are: as sharp as your screen, lighter where it has to be,
     and in VR (js/vr) you stand at the helm: turn the wheel and haul the
     halyards with your own hands (helm.js), or steer with the stick.
   ============================================================================ */
import * as THREE from 'three';
import { createEngine } from '/js/meta/engine.js';
import { makeSendlingHero, sendyKit, heroPortrait } from '/realm/lib/sendy3d.js';
import { chosenLook } from '/js/meta/sendlings/chosen.js';
import { toon, buildIslands, buildPlayerBoat, buildGalleon, buildBarrels, buildGulls, buildDolphin, foamTexture, jollyTexture } from './world.js';
import { createHelm, HELM, ROPE, ropeAt } from './helm.js';

import('/js/lastplay.js').then((m) => m.rememberPlay()).catch(() => {}); // (the About page's way back: the realm's sea)
// the sea's own sounds (the game's one mixer, sfx.js: the 🔊's game sounds switch and mute all apply): the sails, a
// barrel's coins, a chest's treasure, a gust; the waves, the wind and the gulls' sky are the score's world (zen-page.js)
import { SFX } from '/js/sfx.js';
import { Chip } from '/js/meta/sounds.js';
import { clamp, wrapAngle as wrap, damp } from '../../js/helpers.js';
import { flag, hide, put } from '/js/onpage.js';
import { audioButton, uiClicks } from '/js/engine/audiobtn.js';
import { firstTime } from '/js/engine/broadcast.js';
import { SEE } from '/js/vr/see.js';
import { VP } from '/js/vr/prefs.js';

const $ = (id) => document.getElementById(id);
const SEA_R = 420; // the sea ends here (fog hides the edge)

/* ---------- save data ----------
   The same save as the land (realm.js): this device's copy, and the server's for a signed-in
   Send ID (the newest wins). Looted chests are remembered on this device. */
const ME = await REALM.ready();
// no hero yet (a new guest): to the hub to make one, the game's own page change (no launch pad again for it)
if (!REALM.character()) { window.SendyPad?.hop(); location.replace(REALM.leaveFor(REALM.HUB, { view: 'create' })); await new Promise(() => {}); }
const SIGNED = !ME.guest;
REALM.guestChip();
let field = REALM.load('field');
if (SIGNED && ME.save && !(field && field.at && Date.now() - field.at < 600000)) {
  const sv = ME.save;
  field = { xp: (sv.field && sv.field.xp) || 0, kills: (sv.field && sv.field.kills) || 0, coins: (sv.field && sv.field.coins) || 0, bag: sv.bag || {} };
}
field = Object.assign({ xp: 0, kills: 0, coins: 0 }, field);
if (field.gold !== undefined) { field.coins = (field.coins || 0) + (field.gold | 0); delete field.gold; }
if (!field.bag || typeof field.bag !== 'object') field.bag = {};
let looted = REALM.load('sea_loot') || [];
// the farm rides along unchanged: this device's newest copy, else the server's
const farmNow = () => { const f = REALM.load('farm'); if (f && f.at && Date.now() - f.at < 600000) { const { at, ...rest } = f; return rest; } return (ME.save && ME.save.farm) || null; };
const save = () => {
  field.at = Date.now();
  REALM.store('field', field);
  REALM.store('sea_loot', looted);
  if (SIGNED) REALM.save({ v: 1, area: 'docks', x: 0, z: 0, field: { xp: field.xp, kills: field.kills, coins: field.coins }, bag: field.bag, farm: farmNow(), prefs: {} });
};

/* ---------- renderer, scene, lights ---------- */
const E = createEngine($('scene'), { quality: new URLSearchParams(location.search).get('quality'), tonemap: 'linear' }); // (its light goes on the screen as it is)
const { canvas, renderer, scene, camera } = E;
canvas.setAttribute('aria-label', 'The Kingdom Sea');
E.grade.uniforms.uVignette.value = 0;
E.grade.uniforms.uSat.value = E.grade.uniforms.toneMappingExposure.value = 1;
Object.assign(E.bloom, { strength: 0.3, radius: 0.5, threshold: 0.86 });
E.bloom.compositeMaterial.uniforms.bloomFactors.value = [1, 0.8, 0.6, 0.4, 0.2]; // (three.js's own: a wide soft glow over the foam)
const HORIZON = new THREE.Color('#d4ecfa');
scene.background = HORIZON;
scene.fog = new THREE.Fog(HORIZON, 160, 720);
Object.assign(camera, { fov: 55, near: 0.2, far: 4000 });

scene.add(new THREE.HemisphereLight('#e8f6ff', '#2a7aa8', 1.35));
const SUN_DIR = new THREE.Vector3(0.5, 0.75, 0.35).normalize();
const sun = new THREE.DirectionalLight('#fff4dc', 2.3);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 220 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
E.onShadowSize((n) => {
  sun.castShadow = n > 0;
  if (!n || sun.shadow.mapSize.x === n) return;
  sun.shadow.mapSize.set(n, n);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;
});

/* ---------- sky dome with a sun ---------- */
const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uTop: { value: new THREE.Color('#2a7ae0') }, uMid: { value: new THREE.Color('#6ab4f2') }, uHor: { value: HORIZON }, uSun: { value: SUN_DIR } },
  vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uTop, uMid, uHor, uSun; varying vec3 vDir;
    void main() {
      float h = vDir.y;
      vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.2, h));
      c = mix(c, uTop, smoothstep(0.2, 0.75, h));
      float s = max(dot(normalize(vDir), uSun), 0.0);
      c += vec3(1.0, 0.92, 0.75) * (smoothstep(0.9993, 0.9996, s) * 2.5 + pow(s, 14.0) * 0.25);
      gl_FragColor = vec4(c, 1.0);
    }`,
}));
scene.add(sky);

// big soft clouds far out (no fog, so they stay bright)
const cloudMat = toon({ color: '#ffffff', emissive: '#bcd8ee', emissiveIntensity: 0.35, fog: false });
const CLOUDS = 26, PUFFS = 6, clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), cloudMat, CLOUDS * PUFFS); // (all of them drawn as one)
for (let i = 0; i < CLOUDS; i++) {
  const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2, r = 350 + Math.random() * 600, y = 60 + Math.random() * 90, s = 14 + Math.random() * 22;
  const g = new THREE.Object3D(), m = new THREE.Object3D();
  g.add(m);
  g.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
  g.lookAt(0, y, 0);
  for (let k = 0; k < PUFFS; k++) {
    m.position.set((k - 2.5) * s * 0.7, Math.sin(k * 1.9) * s * 0.25, Math.cos(k * 2.3) * s * 0.35);
    m.scale.set(s * (k === 2 || k === 3 ? 1.2 : 0.85), s * (k === 2 || k === 3 ? 0.75 : 0.55), s * 0.8);
    g.updateMatrixWorld(true);
    clouds.setMatrixAt(i * PUFFS + k, m.matrixWorld);
  }
}
scene.add(clouds);

/* ---------- ocean ---------- */
const WAVES = [[0.045, 0.02, 0.9, 0.55], [-0.03, 0.05, 1.1, 0.4], [0.09, -0.07, 1.6, 0.18], [0.15, 0.11, 2.1, 0.09]]; // kx, kz, speed, amplitude
const waveH = (x, z, t) => WAVES.reduce((h, [kx, kz, s, a]) => h + Math.sin(x * kx + z * kz + t * s) * a, 0);
const WAVE_GLSL = WAVES.map(([kx, kz, s, a]) => `sin(p.x * ${kx.toFixed(4)} + p.y * ${kz.toFixed(4)} + t * ${s.toFixed(3)}) * ${a.toFixed(3)}`).join(' + ');

const islands = buildIslands(scene, looted);
const shores = islands.flatMap((I) => I.shores).slice(0, 24);
const oceanU = {
  uTime: { value: 0 },
  uDeep: { value: new THREE.Color('#1270c8') }, uMid: { value: new THREE.Color('#1c98e4') }, uShallow: { value: new THREE.Color('#3fe0d2') },
  uFoam: { value: new THREE.Color('#ffffff') }, uFog: { value: HORIZON },
  uIsl: { value: Array.from({ length: 24 }, (_, i) => new THREE.Vector3(...(shores[i] || [1e5, 1e5, 0]))) }, uIslN: { value: shores.length },
};
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400, 280, 280).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  uniforms: oceanU, fog: false,
  vertexShader: `uniform float uTime; varying vec3 vW; varying float vH;
    float waveH(vec2 p, float t) { return ${WAVE_GLSL}; }
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vH = waveH(w.xz, uTime);
      w.y += vH;
      vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `uniform float uTime; uniform vec3 uDeep, uMid, uShallow, uFoam, uFog; uniform vec3 uIsl[24]; uniform int uIslN;
    varying vec3 vW; varying float vH;
    float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y); }
    void main() {
      float shore = 1e4;
      for (int i = 0; i < 24; i++) { if (i >= uIslN) break; shore = min(shore, length(vW.xz - uIsl[i].xy) - uIsl[i].z); }
      vec3 c = mix(uDeep, uMid, smoothstep(-0.7, 0.8, vH));
      c = mix(c, uShallow, (1.0 - smoothstep(0.0, 24.0, shore)) * 0.9);
      // wind streaks: stretched noise drifting in two directions
      vec2 q = vW.xz * vec2(0.05, 0.2) + vec2(uTime * 0.04, uTime * 0.015);
      float n = vnoise(q) * 0.65 + vnoise(q * 2.3 + 7.1) * 0.35;
      vec2 q2 = vW.xz * vec2(0.1, 0.03) + vec2(-uTime * 0.02, uTime * 0.045);
      float m = vnoise(q2 + 3.3), away = length(vW - cameraPosition);
      // (up close a streak is lace: thick in its middle, holes toward its rim; its edge is a dot wide, however far off)
      float lace = 1.0 - smoothstep(18.0, 70.0, away);
      if (lace > 0.0) { vec2 p = vW.xz + vec2(uTime * 0.12, -uTime * 0.09); lace *= abs(vnoise(p * 0.9) - 0.5) * 0.16 + abs(vnoise(p * 2.7 + 5.0) - 0.5) * 0.11 + abs(vnoise(p * 7.0 + 9.0) - 0.5) * 0.05; }
      float wn = max(0.0075, fwidth(n)), wm = max(0.0075, fwidth(m));
      float foam = smoothstep(0.7825 - wn, 0.7825 + wn, n - lace) * smoothstep(-0.2, 0.4, vH);
      foam = max(foam, smoothstep(0.8775 - wm, 0.8775 + wm, m - lace) * 0.8);
      // surf: a solid lip at the beach and rings pulsing outward
      float near = 1.0 - smoothstep(0.0, 7.0, shore);
      foam = max(foam, (1.0 - smoothstep(0.4, 1.6, shore)));
      foam = max(foam, smoothstep(0.62, 0.68, sin(shore * 1.6 - uTime * 2.2) * 0.5 + 0.5) * near * 0.9);
      c = mix(c, uFoam, foam);
      // glints on the crests: each comes and goes by itself, round, and no smaller than a dot
      vec2 cell = floor(vW.xz * 1.3); float beat = uTime * 1.9 + hash2(cell) * 17.0, turn = floor(beat);
      if (hash2(cell + turn * 0.71) > 0.975) {
        vec2 at = fract(vW.xz * 1.3) - 0.5 - (vec2(hash2(cell + turn), hash2(cell - turn)) - 0.5) * 0.3;
        float r = clamp(away * 0.004, 0.09, 0.36);
        c += (1.0 - smoothstep(r * 0.4, r, length(at))) * sin(fract(beat) * 3.1416) * smoothstep(0.1, 0.6, vH) * 0.8;
      }
      c = mix(c, uFog, smoothstep(160.0, 720.0, away));
      gl_FragColor = vec4(c, 1.0);
    }`,
}));
ocean.frustumCulled = false;
scene.add(ocean);

/* ---------- the player's sloop with the hero on deck ---------- */
const harbor = islands.find((I) => I.id === 'harbor');
const boat = buildPlayerBoat();
scene.add(boat.g);
let look = REALM.character();
if (look && look.equipment) { const e = look.equipment; if (e.weapon) { e.rhand = e.rhand || e.weapon; delete e.weapon; } if (e.hands) { e.rhand = e.rhand || e.hands; delete e.hands; } }
look = look || { skin: 1, hc: 0, hs: 'short', equipment: {} };
// the Sendling you chose to play as (sendlings/chosen.js), wearing what it wears, the realm's gear over it
const chosen = await chosenLook();
if (chosen) look = { ...look, sendling: chosen };
await sendyKit();
const hero = makeSendlingHero(look); // your Sendling at the helm (lib/sendy3d.js)
hero.root.position.set(0, 0.75, -1.25);
boat.g.add(hero.root);
heroPortrait(hero, renderer).then((url) => { if (url) document.querySelector('.avatar').style.background = `url(${url}) center / cover no-repeat, radial-gradient(circle at 35% 30%, #bff0ff, #3aa8e0)`; });

const SAILS = [0, 5, 9, 14], SAIL_NAMES = ['Furled', 'Quarter sail', 'Half sail', 'Full sail'];
const B = { x: harbor.dock.x, z: harbor.dock.z + 7, h: 0, speed: 0, level: 0, yawRate: 0, bump: 0 };

// a soft shadow on the water under the hull
const blob = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#06345a', transparent: true, opacity: 0.32, depthWrite: false }));
blob.scale.set(1.5, 1, 3.4);
scene.add(blob);

/* ---------- pirate galleons on patrol ---------- */
const jolly = jollyTexture();
const galleons = [[60, -120, 70, 0.03], [-120, -20, 90, -0.025], [160, 20, 60, 0.035]].map(([cx, cz, R, w], i) => {
  const g = buildGalleon(jolly);
  scene.add(g);
  return { g, cx, cz, R, w, a: i * 2, x: cx + Math.cos(i * 2) * R, z: cz + Math.sin(i * 2) * R };
});

/* ---------- floating barrels (coins), gulls, dolphins ---------- */
const inIsland = (x, z, pad) => islands.some((I) => I.colliders.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r + pad));
function openSea(pad = 10) {
  for (let i = 0; i < 300; i++) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * (SEA_R - 60), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!inIsland(x, z, pad)) return [x, z];
  }
  return [0, 60];
}
const barrels = Array.from({ length: 26 }, () => { const [x, z] = openSea(); return { x, z, ph: Math.random() * 6, gone: 0 }; });
const barrelsDrawn = buildBarrels(barrels.length);
const gulls = Array.from({ length: 16 }, (_, i) => {
  const I = islands[i % islands.length];
  return { cx: I.x, cz: I.z, r: I.r + 6 + Math.random() * 14, y: 12 + Math.random() * 10, w: (0.25 + Math.random() * 0.25) * (i % 2 ? 1 : -1), a: Math.random() * 6 };
});
const [gullBodies, ...gullWings] = buildGulls(gulls.length);
scene.add(barrelsDrawn, gullBodies, ...gullWings);
const D = new THREE.Object3D(), DW = new THREE.Object3D(); // (one that takes each one's place in turn; a wing on it)
D.rotation.order = 'YXZ';
D.add(DW);
const dolphins = [0, 1].map(() => { const g = buildDolphin(); g.visible = false; scene.add(g); return { g, t: -3 - Math.random() * 4 }; });

/* ---------- wake and splashes ---------- */
const WAKE_N = 420;
const wake = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.3, 2.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: foamTexture(), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), WAKE_N);
wake.frustumCulled = false;
wake.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(wake);
const W = Array.from({ length: WAKE_N }, (_, i) => ({ x: 0, z: 0, vx: 0, vz: 0, age: 1, life: 1, s: 0, way: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.4) }));
let wakeI = 0;
const spawnFoam = (x, z, vx, vz, life, s) => { Object.assign(W[wakeI], { x, z, vx, vz, age: 0, life, s }); wakeI = (wakeI + 1) % WAKE_N; };
const splash = (x, z, n = 14, s = 0.5) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; spawnFoam(x, z, Math.cos(a) * 3, Math.sin(a) * 3, 0.9, s); } };
const M = new THREE.Matrix4(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3();

/* ---------- labels and floating text ---------- */
const labelsEl = $('labels'), PV = new THREE.Vector3();
function toScreen(x, y, z) {
  PV.set(x, y, z).project(camera);
  return PV.z < 1 && Math.abs(PV.x) < 1.1 && Math.abs(PV.y) < 1.1 ? [(PV.x + 1) / 2 * E.w, (1 - PV.y) / 2 * E.h] : null;
}
islands.forEach((I) => {
  I.el = document.createElement('div');
  I.el.className = 'sea-tag';
  I.el._at = new THREE.Vector3(I.x, I.kind === 'peak' ? 30 : 16, I.z); // (where it is: in VR it hangs right there, vr/floats.js)
  I.el.textContent = I.name;
  labelsEl.appendChild(I.el);
});
const floats = [];
function floatText(x, y, z, msg, color) {
  const el = document.createElement('div');
  el.className = 'sea-float fun-float';
  el._at = { x, y, z };
  el.textContent = msg;
  el.style.color = color;
  labelsEl.appendChild(el);
  floats.push({ el, x, y, z, age: 0 });
}
const treasures = islands.filter((I) => I.treasure);
const updateHud = () => { put($('goldText'), REALM.fmt(field.coins)); put($('foundText'), `${treasures.filter((I) => looted.includes(I.id)).length}/${treasures.length}`); };
updateHud();
document.querySelector('.pills').append(audioButton({ className: 'ab-corner' })); // (its place here: under the chart, css in index.html)
uiClicks();

/* ---------- input ---------- */
const keys = {};
let camYaw = Math.PI, camPitch = 0.28, camDist = 16, camMode = 0, lastDrag = -1e9;
const CAM_MODES = [{ dist: 16, pitch: 0.26 }, { dist: 26, pitch: 0.5 }, { dist: 48, pitch: 1.0 }];
let camDistT = camDist, camPitchT = camPitch;
// (o: how it's heard. A halyard's own pull is felt already, in the hand that has it)
const sailUp = (o) => { if (B.level < 3) Chip.play('flyOn', o); B.level = Math.min(3, B.level + 1); };
const sailDown = (o) => { if (B.level > 0) Chip.play('flyOff', o); B.level = Math.max(0, B.level - 1); };
function cycleCam() { camMode = (camMode + 1) % CAM_MODES.length; camDistT = CAM_MODES[camMode].dist; camPitchT = CAM_MODES[camMode].pitch; }
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') sailUp();
  if (e.code === 'KeyS' || e.code === 'ArrowDown') sailDown();
  if (e.code === 'KeyF' || e.code === 'Space') act();
  if (e.code === 'KeyC') cycleCam();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
let drag = null, joy = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch' && e.clientX < innerWidth / 2 && !joy) { joy = { id: e.pointerId, sx: e.clientX, sy: e.clientY, fx: 0, fy: 0 }; return; }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.classList.add('drag');
});
canvas.addEventListener('pointermove', (e) => {
  if (joy && e.pointerId === joy.id) { const dx = e.clientX - joy.sx, dy = e.clientY - joy.sy, d = Math.max(40, Math.hypot(dx, dy)); joy.fx = dx / d; joy.fy = -dy / d; }
  else if (drag && e.pointerId === drag.id) {
    camYaw -= (e.clientX - drag.x) * 0.006;
    camPitchT = clamp(camPitchT + (e.clientY - drag.y) * 0.004, 0.05, 1.3);
    drag.x = e.clientX; drag.y = e.clientY;
    lastDrag = performance.now();
  }
});
const endPointer = (e) => { if (joy && e.pointerId === joy.id) joy = null; if (drag && e.pointerId === drag.id) { drag = null; canvas.classList.remove('drag'); } };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); camDistT = clamp(camDistT + e.deltaY * 0.02, 9, 70); }, { passive: false });
const tap = (id, fn) => $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); });
tap('upBtn', sailUp); tap('downBtn', sailDown); tap('camBtn', cycleCam); tap('actBtn', () => act());

/* a gamepad (in VR, js/vr's own: your two controllers): the stick steers, the triggers haul the sail up and down a step, a
   bumper is the gust, A docks and loots, Y is the next camera, the right stick looks round */
const helm = createHelm(), padWas = [];
let padSteer = 0, padGust = false;
function readPad(dt) {
  const p = navigator.getGamepads?.()?.find((g) => g?.connected);
  padSteer = 0; padGust = false;
  if (!p) return;
  const on = (i) => Boolean(p.buttons[i]?.pressed), hit = (i) => { const now = on(i), was = padWas[i]; padWas[i] = now; return now && !was; };
  const up = [7, 12].map(hit).some(Boolean), down = [6, 13].map(hit).some(Boolean);
  if (up && !helm.pinched) sailUp();
  if (down && !helm.pinched) sailDown();
  if (hit(0)) act();
  if (hit(3)) cycleCam();
  padGust = on(5);
  const x = p.axes[0] ?? 0, lx = SEE.on ? 0 : (p.axes[2] ?? 0), ly = SEE.on ? 0 : (p.axes[3] ?? 0);
  padSteer = (Math.abs(x) > 0.14 ? x : 0) + (on(15) ? 1 : 0) - (on(14) ? 1 : 0);
  if (Math.hypot(lx, ly) > 0.14) { camYaw -= lx * dt * 2.4; camPitchT = clamp(camPitchT + ly * dt * 1.4, 0.05, 1.3); lastDrag = performance.now(); }
}

/* ---------- in VR ---------- */
// (js/vr/see.js) You stand at the helm, your eyes as high over the deck as they are over your floor; the boat's heading is
// yours, its rocking isn't. Your own hands hold the wheel and the halyards.
const EYE = new THREE.Vector3(), HAND = [{}, {}], HELD = [new THREE.Vector3(), new THREE.Vector3()], INTO = new THREE.Matrix4();
const byHand = () => Boolean(SEE.arms && SEE.eyes);
let asked = false; // your hands were asked for since the last frame (not while your menu's open, or a card)
SEE.page = {
  me() {
    boat.g.updateWorldMatrix(true, false);
    EYE.set(0, HELM.deck, HELM.z).applyMatrix4(boat.g.matrixWorld);
    return { x: EYE.x, y: EYE.y + 1.3, z: EYE.z, floor: EYE.y, yaw: B.h + Math.PI, goes: true, hide: hero.root };
  },
  hands(dt, main, off) {
    asked = true;
    boat.g.updateWorldMatrix(true, false);
    INTO.copy(boat.g.matrixWorld).invert();
    const two = [main, off];
    helm.step(two.map((h, i) => { const p = HELD[i].copy(h.p).applyMatrix4(INTO), o = HAND[i]; o.on = h.on; o.ui = h.ui; o.bare = h.bare; o.grip = h.grip; o.squeeze = h.squeeze; o.buzz = h.buzz; o.x = p.x; o.y = p.y; o.z = p.z; return o; }));
    for (let n = helm.sail; n > 0; n--) sailUp({ felt: false });
    for (let n = helm.sail; n < 0; n++) sailDown({ felt: false });
    two.forEach((h, i) => { if (helm.run(i) > 0.001) SEE.hum?.('rope', Math.min(1, helm.run(i) / dt / 1.2), h.side); }); // (in the hand it runs through)
    two.forEach((h, i) => { const p = helm.at(i, {}); if (p) h.at = HELD[i].set(p.x, p.y, p.z).applyMatrix4(boat.g.matrixWorld); });
    return null;
  },
};
/** The wheel, the compass and the halyards' bands as they are now. */
function dressHelm(dt, steer) {
  const hand = byHand();
  helm.ease(dt, steer);
  boat.wheel.rotation.z = helm.turn;
  boat.card.rotation.y = -B.h;
  boat.bands.forEach((b, k) => {
    b.visible = hand;
    if (!hand) return;
    const side = k ? -1 : 1, who = [0, 1].find((i) => helm.has(i) === (k ? 'right' : 'left')), y = who == null ? damp(b.position.y || ROPE.rest, ROPE.rest, 6, dt) : helm.at(who, {}).y;
    const p = ropeAt(y, side);
    b.position.set(p.x, p.y, p.z);
    b.rotation.set(Math.atan2(ROPE.foot[2] - ROPE.top[2], ROPE.foot[1] - ROPE.top[1]) + Math.PI, 0, Math.atan2(side * ROPE.foot[0], ROPE.top[1] - ROPE.foot[1]));
  });
}
/** The first time in VR: what your hands do here. */
let told = false;
function tell() {
  if (told || !SEE.on || !SEE.eyes) return;
  told = true;
  firstTime('sea', {
    title: 'Take the helm', named: true,
    rows: byHand()
      ? [['The wheel', 'Squeeze its rim and turn it'], ['The green bands', 'Squeeze one and haul it down: more sail. Ease it up: less'], ['B', 'Hold it for a gust'], ['A', 'Dock, or take the treasure']]
      : [['Stick', 'Steer'], ['Triggers', 'More sail, less sail'], ['Grip', 'Hold it for a gust'], ['A', 'Dock, or take the treasure']],
  });
}

/* ---------- docking and looting ---------- */
let action = null, leaving = false;
function findAction() {
  if (Math.hypot(B.x - harbor.dock.x, B.z - harbor.dock.z) < 12) return { label: 'Dock at Kingdom Docks', icon: '⚓', run: dock };
  for (const I of treasures) if (I.chest && Math.hypot(B.x - I.x, B.z - I.z) < I.r + 8) return { label: `Loot the chest on ${I.name}`, icon: '\u{1FA99}', run: () => loot(I) };
  return null;
}
function act() { if (action && !leaving) action.run(); }
function dock() {
  leaving = true;
  SEE.feel?.('clunk');
  B.level = 0;
  $('fade').style.opacity = 1;
  setTimeout(() => REALM.go('/realm/world3d/?area=docks&from=sea'), 650);
}
function loot(I) {
  scene.remove(I.chest);
  I.chest = null;
  looted.push(I.id);
  field.coins += I.treasure;
  save();
  updateHud();
  SFX.play('chest');
  floatText(B.x, 5, B.z, `+${I.treasure} coins! Treasure found`, '#ffd34a');
  hero.emote('happy', 1.5);
  splash(B.x, B.z, 10, 0.4);
}

/* ---------- minimap (sea chart) ---------- */
const mctx = $('minimap').getContext('2d');
function drawChart() {
  const S = 240, ppu = 0.8;
  mctx.clearRect(0, 0, S, S);
  mctx.save();
  mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); mctx.clip();
  mctx.fillStyle = '#1a6aa8'; mctx.fillRect(0, 0, S, S);
  mctx.translate(S / 2, S / 2);
  mctx.rotate(camYaw);
  mctx.scale(ppu, ppu);
  mctx.translate(-B.x, -B.z);
  mctx.strokeStyle = 'rgba(255, 255, 255, 0.25)'; mctx.lineWidth = 2 / ppu;
  mctx.beginPath(); mctx.arc(0, 0, SEA_R, 0, Math.PI * 2); mctx.stroke();
  for (const I of islands) for (const [x, z, r] of I.shores) {
    mctx.fillStyle = '#3fe0d2'; mctx.beginPath(); mctx.arc(x, z, r + 6, 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = '#f2dca2'; mctx.beginPath(); mctx.arc(x, z, r, 0, Math.PI * 2); mctx.fill();
    mctx.fillStyle = '#64b244'; mctx.beginPath(); mctx.arc(x, z, r * 0.55, 0, Math.PI * 2); mctx.fill();
  }
  mctx.fillStyle = '#ffd84a';
  mctx.beginPath(); mctx.arc(harbor.dock.x, harbor.dock.z, 6, 0, Math.PI * 2); mctx.fill();
  for (const I of treasures) if (I.chest) { mctx.fillStyle = '#ffcf3a'; mctx.font = `${18 / ppu}px sans-serif`; mctx.fillText('★', I.x - 8 / ppu, I.z + 6 / ppu); }
  for (const b of barrels) if (!b.gone) { mctx.fillStyle = '#a8743f'; mctx.fillRect(b.x - 2, b.z - 2, 4, 4); }
  for (const g of galleons) { mctx.fillStyle = '#151218'; mctx.beginPath(); mctx.arc(g.x, g.z, 5, 0, Math.PI * 2); mctx.fill(); }
  mctx.translate(B.x, B.z);
  mctx.rotate(Math.atan2(Math.cos(B.h), Math.sin(B.h)));
  mctx.fillStyle = '#ffffff'; mctx.strokeStyle = '#0a2238'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(9, 0); mctx.lineTo(-6, -6); mctx.lineTo(-3, 0); mctx.lineTo(-6, 6); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
}

/* ---------- main loop ---------- */
let seaT = 0, chartAt = -1;
const camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
let first = true, fov = 55, shake = 0;
const SOLID = islands.flatMap((I) => I.colliders), LAND = SOLID.length;
for (const g of galleons) SOLID.push([g.x, g.z, 6]);
const BARS = [...document.querySelectorAll('.sea-gauge .bars i')], DOT = $('chip').querySelector('.dot');

function update(dt) {
  const t = (seaT += dt);
  oceanU.uTime.value = t;
  readPad(dt);
  tell();

  // sailing
  const gust = (keys.ShiftLeft || keys.ShiftRight || padGust) && B.level > 0;
  if (gust && !B.gusting) Chip.play('whoosh');
  B.gusting = gust;
  let target = SAILS[B.level] * (gust ? 1.4 : 1);
  if (joy) target = Math.max(target, Math.max(0, joy.fy) * 14);
  if (leaving) target = 0;
  B.speed = damp(B.speed, target, B.speed < target ? 0.6 : 0.9, dt);
  if (!asked) helm.drop(); // (a wheel nobody holds goes back to straight ahead)
  asked = false;
  const steer = helm.steer ?? clamp((keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0) - (joy ? joy.fx : 0) - padSteer, -1, 1);
  dressHelm(dt, steer);
  if (SEE.on) {
    // (the rudder's bite in a turn, and the wind in a gust)
    SEE.hum?.('water', Math.min(1, (Math.abs(B.yawRate) * B.speed) / 9));
    if (gust) SEE.hum?.('wind', 1);
  }
  B.yawRate = damp(B.yawRate, steer * 0.7 * (0.35 + 0.65 * Math.min(1, B.speed / 8)), 3, dt);
  B.h += B.yawRate * dt;
  const fx = Math.sin(B.h), fz = Math.cos(B.h);
  B.x += fx * B.speed * dt;
  B.z += fz * B.speed * dt;
  // islands, galleons and the edge of the sea push back
  galleons.forEach((g, i) => { const c = SOLID[LAND + i]; c[0] = g.x; c[1] = g.z; });
  for (const [cx, cz, r] of SOLID) {
    const dx = B.x - cx, dz = B.z - cz, d = Math.hypot(dx, dz) || 1, min = r + 2.4;
    if (d < min) { B.x = cx + (dx / d) * min; B.z = cz + (dz / d) * min; if (B.speed > 3) { SEE.feel?.(B.speed > 9 ? 'crash' : 'bump'); shake = 0.25; B.bump = 0.4; } B.speed *= 0.6; }
  }
  const dc = Math.hypot(B.x, B.z);
  if (dc > SEA_R) { B.x *= SEA_R / dc; B.z *= SEA_R / dc; B.speed *= 0.9; }

  // ride the swell: height from the wave, pitch bow-to-stern, roll side-to-side, lean into turns
  const y = waveH(B.x, B.z, t);
  const pitch = Math.atan2(waveH(B.x - fx * 2.5, B.z - fz * 2.5, t) - waveH(B.x + fx * 2.5, B.z + fz * 2.5, t), 5);
  const roll = Math.atan2(waveH(B.x + fz, B.z - fx, t) - waveH(B.x - fz, B.z + fx, t), 2) * 0.6;
  B.bump = Math.max(0, B.bump - dt);
  boat.g.position.set(B.x, y - 0.05, B.z);
  boat.g.rotation.set(pitch, B.h, roll - B.yawRate * B.speed * 0.025 + Math.sin(B.bump * 30) * B.bump * 0.2, 'YXZ');
  blob.position.set(B.x + SUN_DIR.x * -0.6, y + 0.04, B.z + SUN_DIR.z * -0.6);
  blob.rotation.y = B.h;

  // sail: furls when stopped, billows with speed, swings a little into turns
  const sp = boat.sailPivot, open = B.level > 0 || B.speed > 1 ? 1 : 0.12;
  sp.scale.y = damp(sp.scale.y, open, 4, dt);
  sp.rotation.y = damp(sp.rotation.y, clamp(B.yawRate * 0.9, -0.32, 0.32), 3, dt); // (its boom stays off the halyards)
  const billow = clamp(B.speed / 14, 0, 1.3), pos = boat.sailGeo.attributes.position, base = boat.base;
  for (let i = 0; i < pos.count; i++) {
    const bz = base[i * 3 + 2], by = base[i * 3 + 1], u = clamp(-bz / boat.sail.w, 0, 1), v = clamp(by / boat.sail.h, 0, 1);
    pos.setX(i, base[i * 3] + (billow * 0.95 + 0.06) * Math.sin(Math.PI * u) * Math.sin(Math.PI * (v * 0.85 + 0.1)) + Math.sin(t * 7 + u * 6 + v * 4) * 0.035 * (1.2 - billow));
  }
  pos.needsUpdate = true;
  boat.sailGeo.computeVertexNormals();
  hero.update(dt, {});

  // wake: foam peels off the stern corners, spray at the bow when fast
  B.foamAcc = (B.foamAcc || 0) + B.speed * dt; // one puff per side every ~0.6 units travelled
  if (B.speed > 1.2) {
    const n = Math.floor(B.foamAcc / 0.6);
    B.foamAcc -= n * 0.6;
    for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      const lx = s * 0.95, lz = -2.6;
      spawnFoam(B.x + fz * lx + fx * lz + (Math.random() - 0.5) * 0.4, B.z - fx * lx + fz * lz + (Math.random() - 0.5) * 0.4,
        fz * s * 1.6 - fx * 0.8, -fx * s * 1.6 - fz * 0.8, 1.8 + Math.random() * 0.8, 0.16 + B.speed * 0.008);
    }
    if (B.speed > 8 && Math.random() < 0.5) for (const s of [-1, 1]) spawnFoam(B.x + fx * 3.4 + fz * s * 0.7, B.z + fz * 3.4 - fx * s * 0.7, fz * s * 3 + fx * B.speed * 0.4, -fx * s * 3 + fz * B.speed * 0.4, 0.6, 0.25);
  }
  for (let i = 0; i < WAKE_N; i++) {
    const p = W[i];
    if (p.age >= p.life) { M.makeScale(0, 0, 0); wake.setMatrixAt(i, M); continue; }
    p.age += dt;
    p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= 1 - dt * 0.8; p.vz *= 1 - dt * 0.8;
    const k = p.age / p.life, s = p.s * (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * (1 + k * 1.5);
    M.compose(Vp.set(p.x, waveH(p.x, p.z, t) + 0.08, p.z), p.way, Vs.set(s * 1.3, 1, s * 1.3));
    wake.setMatrixAt(i, M);
  }
  wake.instanceMatrix.needsUpdate = true;

  // galleons on patrol
  for (const g of galleons) {
    g.a += g.w * dt;
    g.x = g.cx + Math.cos(g.a) * g.R; g.z = g.cz + Math.sin(g.a) * g.R;
    const h = Math.atan2(-Math.sin(g.a) * g.w, Math.cos(g.a) * g.w);
    g.g.position.set(g.x, waveH(g.x, g.z, t) - 0.4, g.z);
    g.g.rotation.set(Math.sin(t * 0.7 + g.a) * 0.03, h, Math.sin(t * 0.9 + g.a * 2) * 0.05, 'YXZ');
    if (Math.random() < dt * 2) spawnFoam(g.x - Math.sin(h) * 7, g.z - Math.cos(h) * 7, 0, 0, 2.5, 0.8);
  }

  // barrels bob; sail through one for coins
  barrels.forEach((b, i) => {
    if (b.gone > 0) { b.gone -= dt; if (b.gone <= 0) [b.x, b.z] = openSea(); return; }
    D.position.set(b.x, waveH(b.x, b.z, t) + 0.1, b.z);
    D.rotation.set(Math.sin(t + b.ph) * 0.3, t * 0.2 + b.ph, Math.cos(t * 0.8 + b.ph) * 0.3, 'XYZ');
    if (Math.hypot(b.x - B.x, b.z - B.z) < 3) {
      b.gone = 25;
      field.coins += 3; save(); updateHud(); SFX.play('coin');
      floatText(b.x, 3, b.z, '+3 coins', '#ffd34a');
      splash(b.x, b.z, 8, 0.3);
    }
    D.updateMatrix();
    barrelsDrawn.setMatrixAt(i, b.gone > 0 ? M.makeScale(0, 0, 0) : D.matrix);
  });
  barrelsDrawn.instanceMatrix.needsUpdate = true;

  // gulls circle the islands; dolphins leap alongside when you sail fast
  gulls.forEach((g, i) => {
    g.a += g.w * dt;
    D.position.set(g.cx + Math.cos(g.a) * g.r, g.y + Math.sin(t * 0.7 + g.a) * 1.5, g.cz + Math.sin(g.a) * g.r);
    D.rotation.set(0, Math.atan2(-Math.sin(g.a) * g.w, Math.cos(g.a) * g.w), -Math.sign(g.w) * 0.3, 'XYZ');
    D.updateMatrix();
    gullBodies.setMatrixAt(i, D.matrix);
    gullWings.forEach((w, k) => { DW.rotation.z = (k ? -1 : 1) * Math.sin(t * 7 + g.a * 3) * 0.45; DW.updateMatrix(); w.setMatrixAt(i, M.multiplyMatrices(D.matrix, DW.matrix)); });
  });
  for (const m of [gullBodies, ...gullWings]) m.instanceMatrix.needsUpdate = true;
  for (const d of dolphins) {
    d.t += dt;
    if (d.t < 0) continue;
    if (!d.from) {
      if (B.speed < 5) { d.t = -1; continue; }
      const s = Math.random() > 0.5 ? 1 : -1;
      d.from = [B.x + fz * s * 5 + fx * 4, B.z - fx * s * 5 + fz * 4]; d.h = B.h; d.g.visible = true;
      splash(...d.from, 10, 0.4);
    }
    const k = d.t / 1.2, x = d.from[0] + Math.sin(d.h) * 9 * k, z = d.from[1] + Math.cos(d.h) * 9 * k;
    d.g.position.set(x, waveH(x, z, t) + Math.sin(Math.PI * k) * 2.4 - 0.4, z);
    d.g.rotation.set(-Math.cos(Math.PI * k) * 0.9, d.h, 0, 'YXZ');
    if (k >= 1) { splash(x, z, 12, 0.45); d.g.visible = false; d.from = null; d.t = -2 - Math.random() * 5; }
  }

  // island flags flutter
  for (const I of islands) for (const f of I.flags) {
    const p = f.mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = f.base[i * 3]; p.setZ(i, Math.sin(t * 6 + x * 2.5) * 0.18 * (x / 2.2)); }
    p.needsUpdate = true;
  }

  // camera: chase behind the boat, drifting back behind it unless you are looking around
  if (performance.now() - lastDrag > 1500) camYaw += wrap(B.h + Math.PI - camYaw) * Math.min(1, dt * 1.2);
  camDist = damp(camDist, camDistT, 4, dt);
  camPitch = damp(camPitch, camPitchT, 4, dt);
  fov = damp(fov, 55 + clamp(B.speed - 9, 0, 10) * 0.9, 3, dt);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  const cp = Math.cos(camPitch), ty = y + 2.2;
  const want = Vp.set(B.x + Math.sin(camYaw) * camDist * cp, ty + Math.sin(camPitch) * camDist + 1.5, B.z + Math.cos(camYaw) * camDist * cp);
  want.y = Math.max(want.y, waveH(want.x, want.z, t) + 1.5);
  if (first) { camPos.copy(want); first = false; } else camPos.lerp(want, Math.min(1, dt * 5));
  camera.position.copy(camPos);
  if (shake > 0) { shake -= dt; camera.position.x += (Math.random() - 0.5) * 0.4; camera.position.y += (Math.random() - 0.5) * 0.4; }
  const ahead = 5 * Math.max(0, Math.cos(camPitch));
  lookAt.set(B.x - Math.sin(camYaw) * ahead, ty, B.z - Math.cos(camYaw) * ahead);
  camera.lookAt(lookAt);
  sky.position.copy(camera.position);
  ocean.position.set(Math.round(B.x / 5) * 5, 0, Math.round(B.z / 5) * 5);
  sun.position.set(B.x + SUN_DIR.x * 90, SUN_DIR.y * 90, B.z + SUN_DIR.z * 90);
  sun.target.position.set(B.x, 0, B.z);

  // HUD
  action = leaving ? null : findAction();
  let chip = action ? action.label : null, icon = action ? action.icon : '⚓';
  if (!chip) {
    const I = islands.find((I) => Math.hypot(B.x - I.x, B.z - I.z) < I.r + 30);
    if (I) { chip = I.name; icon = '🏝'; } else if (dc > SEA_R - 20) { chip = 'The edge of the known sea'; icon = '🧭'; }
  }
  hide($('chip'), !chip);
  if (chip) { put($('chipText'), chip); put(DOT, icon); }
  hide($('chipKey'), !action);
  hide($('actBtn'), !action);
  if (action) put($('actText'), action.run === dock ? 'Dock' : 'Loot');
  put($('sailText'), gust ? 'Gust!' : SAIL_NAMES[B.level]);
  BARS.forEach((el, i) => flag(el, 'on', i < B.level));
  put($('knots'), `${Math.round(B.speed * 1.4)} knots`);
  $('needle').style.transform = `rotate(${(camYaw * 180) / Math.PI}deg)`;
  for (const I of islands) {
    const near = Math.hypot(B.x - I.x, B.z - I.z) < 170, p = near && !SEE.on ? toScreen(I.el._at.x, I.el._at.y, I.el._at.z) : null;
    hide(I.el, SEE.on ? !near : !p); // (in VR it hangs over its island, wherever you look)
    if (p) I.el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
  }
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    f.age += dt / 1.4;
    const p = SEE.on ? null : toScreen(f.x, f.y + f.age * 3, f.z);
    f.el.style.opacity = Math.max(0, 1 - f.age * f.age);
    if (p) f.el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -50%)`;
    if (f.age >= 1) { f.el.remove(); floats.splice(i, 1); }
  }
  // (in VR the chart is on your wrist: once a second while nobody looks at it)
  if (!SEE.on || SEE.map || t - chartAt > 1) { chartAt = t; drawChart(); }
}

setTimeout(() => { $('fade').style.opacity = 0; }, 60);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (!E.pace(now)) return;
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  E.resize();
  update(dt);
  E.render(dt);
}
requestAnimationFrame(frame);
