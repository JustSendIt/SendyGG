/* ============================================================================
   sendy3d.js: the realm drawn in Sendy's own art, from Sendy's Universe's kit.

     await sendyKit();                          the asset manifest and the Sendling looks, once
     const hero = makeSendlingHero(look);       your hero, another player, the arena's gladiator
     const npc = makeSendyNpc('wizard');        a townsfolk: one of Sendy's NPCs
     const view = makeGlitch('slime');          a monster: one of Sendy's Glitches
     sendyFrame(dt, t, camera, pxScale);        once a frame (the boots' trails)
     await propParts('crystalTree');             a Sendy prop's parts ({ geo, mat }), for instancing
     await landmark('equip', w, d);             one of Sendy's buildings, fitted to a w × d footprint
     await heroPortrait(hero, renderer);        a data URL of the hero's head and shoulders

   Heroes are Sendlings (js/meta/avatar.js): the hero maker's colour is a Sendling tint pack, its eyes and eye
   colour are the Sendling eye kit's, and every piece of realm gear is drawn as a piece of the Sendling wardrobe
   (PIECE, with its icon) or, for boots, a Sendy trail (TRAIL). WEAPON keeps what each weapon does in the realm's
   fights (how it swings, its ribbon's color, a caster's shot); only its look is Sendy's. A hero gives the realm's
   fighting code root, update, caster, tipWorld, hurt, emote, dispose and setVisible; townsfolk the same.
   ============================================================================ */
import * as THREE from 'three';
import { createAvatar } from '/js/meta/avatar.js';
import { fileUrl, getManifest, instantiate, loadGLB, loadManifest } from '/js/meta/assets.js';
import { weld } from '/js/meta/weld.js';
import { PAL, rimify, withRim } from '/js/meta/mats.js';
import { packColors } from '/js/meta/sendlings/data.js';
import { applyEyes, looksData } from '/js/meta/sendlings/look.js';
import { dressAvatar } from '/js/meta/sendlings/dress.js';
import { createTrails } from '/js/meta/social/trails.js';
import { clamp, damp, easeOut } from '../../js/helpers.js';

/* ---------- the look ---------- */
// The hero maker's three choices, as the diamond keeps them (skin 0..4, hair style 0..2, hair colour 0..5).
export const LOOKS = {
  colour: [
    { name: 'Sendy Lime', pack: null, swatch: '#9ee81f' }, { name: 'Orange Soda', pack: 0, swatch: '#ffa22b' },
    { name: 'Grape Fizz', pack: 1, swatch: '#8e4dff' }, { name: 'Pool Day', pack: 6, swatch: '#2ed3e6' },
    { name: 'Bubblegum Pop', pack: 3, swatch: '#ff7ac0' },
  ],
  // by hair style: short, long, bald
  eyes: [{ name: 'Classic', trait: 38 }, { name: 'Puppy', trait: 13 }, { name: 'Button', trait: 25 }],
  eyeColour: [
    { name: 'Ink', trait: 42, swatch: '#1a1626' }, { name: 'Ruby', trait: 2, swatch: '#e8264f' }, { name: 'Amber', trait: 10, swatch: '#f2a516' },
    { name: 'Ocean', trait: 25, swatch: '#2f7df6' }, { name: 'Galaxy', trait: 0, swatch: '#7a4dff' }, { name: 'Leaf', trait: 58, swatch: '#2fb65a' },
  ],
};
const HAIR = { short: 0, long: 1, bald: 2 };
const SENDY_LIME = { primary: '#9ee81f', secondary: '#c6ff5e', accent: '#14170f' };

// Each realm item's Sendling wardrobe piece (models/wardrobe/<id>.glb, its icon img/wardrobe/<id>.png).
export const PIECE = {
  // head
  iron_helm: 241, archmage_hat: 63, wizard_hat: 60, ranger_hood: 195, rogue_hood: 192, chain_coif: 245,
  gold_crown: 145, dragon_crown: 127, pirate_tricorn: 181, horned_helm: 230,
  // eyes
  round_specs: 73, shadow_visor: 57, mystic_monocle: 86, dragons_gaze: 209, eyepatch: 184, sun_goggles: 159,
  // body
  steel_armor: 242, mage_robe: 218, ranger_tunic: 225, rogue_tunic: 173, leather_vest: 229, phoenix_plate: 105,
  chainmail: 246, pirate_coat: 182,
  // either hand
  iron_sword: 243, oak_staff: 267, hunter_bow: 226, shadow_dagger: 83, composite_bow: 231, ember_blade: 106,
  void_blade: 107, cutlass: 247, trident: 277, apprentice_wand: 64, fire_wand: 103, inferno_staff: 284,
  ice_wand: 65, thunder_staff: 26, dragon_staff: 144, boomerang: 185,
  wooden_shield: 130, iron_buckler: 244, tome_of_sparks: 172, lantern: 113, tower_shield: 23, crystal_orb: 17,
  aegis: 76, ships_compass: 214, captains_hook: 183, mirror_shield: 51,
  // pets
  baby_slime: 147, forest_fox: 272, ember_sprite: 221, void_familiar: 152, parrot: 237, baby_kraken: 299,
};
// Boots leave a Sendy trail (social/trails.js), with its week's richness.
export const TRAIL = {
  leather_boots: ['chalkDust', 1], swift_sandals: ['sandPuffs', 1], sea_boots: ['seaSpray', 2], iron_greaves: ['sparks', 5],
  windrunner_boots: ['rainbow', 6], shadow_treads: ['inkCloud', 8], hermes_sandals: ['comet', 8], dragons_stride: ['flame', 10],
  winged_boots: ['stardust', 12],
};
/** The icon a realm item is drawn with: its wardrobe piece's, or its trail's. */
export const iconOf = (id) => (PIECE[id] ? `/img/wardrobe/${PIECE[id]}.png` : TRAIL[id] ? `/img/meta/items/${TRAIL[id][0]}.png` : null);
const pieceUrl = (id) => `/models/wardrobe/${PIECE[id]}.glb`;
// What each weapon does in a fight: how it swings (blade, wand, pole; bow), its ribbon's colour, a caster's shot.
const WEAPON = {
  iron_sword: { type: 'blade', trail: '#eaff8a' }, shadow_dagger: { type: 'blade', trail: '#eaff8a' }, cutlass: { type: 'blade', trail: '#eaff8a' },
  ember_blade: { type: 'blade', trail: '#ff5a10' }, void_blade: { type: 'blade', trail: '#7a2aff' },
  trident: { type: 'pole', trail: '#6ae8ff' },
  hunter_bow: { type: 'pole', trail: '#eaff8a', bow: true }, composite_bow: { type: 'pole', trail: '#eaff8a', bow: true },
  oak_staff: { type: 'pole', trail: '#4fc3ff', cast: { color: '#4fc3ff', cd: 0.55, range: 14, aoe: 0, size: 1 } },
  inferno_staff: { type: 'pole', trail: '#ff6a2e', cast: { color: '#ff6a2e', cd: 1.2, range: 14, aoe: 1.8, size: 1.5, pillar: true } }, // a blinking spot, then a column of fire
  dragon_staff: { type: 'pole', trail: '#ff4a1a', cast: { color: '#ff4a1a', cd: 4, range: 18, aoe: 2.4, size: 3, speed: 5, dmg: 3, dragon: true } },
  thunder_staff: { type: 'pole', trail: '#fff27a', cast: { color: '#fff27a', cd: 0.8, range: 16, aoe: 0, size: 0.75, speed: 30, chain: 2 } }, // jumps to two more
  apprentice_wand: { type: 'wand', trail: '#6fd8ff', cast: { color: '#6fd8ff', cd: 0.4, range: 12, aoe: 0, size: 0.8 } },
  fire_wand: { type: 'wand', trail: '#ff6a2e', cast: { color: '#ff7a2a', cd: 0.45, range: 14, aoe: 0, size: 1 } },
  ice_wand: { type: 'wand', trail: '#9ae8ff', cast: { color: '#9ae8ff', cd: 0.5, range: 15, aoe: 0, size: 0.85, speed: 24, slow: { mul: 0.45, ms: 2500 } } }, // slows what it hits
  boomerang: { type: 'wand', trail: '#e0a060', cast: { color: '#c8823a', cd: 1.1, range: 9, aoe: 0, size: 1, speed: 13, boomerang: true } }, // out and back
};
// realm slot -> the Sendling's attachment point
const ATTACH = { head: 'head', eyes: 'face', body: 'body', rhand: 'hand', lhand: 'handL', pet: 'pet' };

let kitP = null;
/** The asset manifest and the Sendling looks; call (and await) before making anything here. */
export const sendyKit = () => (kitP ??= Promise.all([loadManifest(), looksData()]));

/* ---------- the toy finish for the realm's own geometry ---------- */
/** A material in Sendy's toy finish, from the options the realm's toon materials took (map, vertexColors, emissive…). */
export function sendyMat(opts = {}, rim = PAL.lime, strength = 0.16) {
  const { gradientMap, flatShading, ...o } = opts;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0, ...o });
  if (flatShading) m.flatShading = true;
  return withRim(m, rim, strength, 3);
}

/* ---------- trails ---------- */
const trailSets = new Map(); // scene -> createTrails()
const trailsFor = (scene) => { if (!trailSets.has(scene)) trailSets.set(scene, createTrails(scene)); return trailSets.get(scene); };
const mixers = new Set(); // the buildings' own idle loops
/** Once a frame: moves every hero's boots trail and the buildings' idles. pxScale = canvas height / (2 tan(fov / 2)). */
export function sendyFrame(dt, t, camera, pxScale) {
  for (const tr of trailSets.values()) tr.update(dt, t, camera, pxScale);
  for (const mx of mixers) mx.update(dt);
}

/* ---------- helpers ---------- */
const findNode = (root, suffix) => { let hit = null; root.traverse((o) => { if (!hit && (o.name === suffix || o.name.endsWith(`_${suffix}`))) hit = o; }); return hit; };
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), QA = new THREE.Quaternion(), QB = new THREE.Quaternion();
let heroN = 0;

/* ---------- the hero: a Sendling ---------- */
const HEIGHT = 1.5; // the realm's people stand 1.5 m (its name tags sit at 1.55)

// A swing, per weapon kind, as [arm raise, arm out, body twist] at a phase of the strike (0 wind-up .. 1 follow-through).
function swingPose(kind, q) {
  if (kind === 'blade') return q < 0.3 ? [2.4 * easeOut(q / 0.3), 0.5, -0.4 * easeOut(q / 0.3)] : [2.4 - 3.2 * easeOut((q - 0.3) / 0.7), 0.5 - 0.9 * easeOut((q - 0.3) / 0.7), -0.4 + 0.9 * easeOut((q - 0.3) / 0.7)];
  if (kind === 'wand') return q < 0.3 ? [2.6 * easeOut(q / 0.3), 0.2, -0.2] : [2.6 - 1.4 * easeOut((q - 0.3) / 0.7), 0.2, -0.2 + 0.4 * easeOut((q - 0.3) / 0.7)];
  if (kind === 'pole') return q < 0.3 ? [0.6 + 0.6 * easeOut(q / 0.3), 0.3, -0.5 * easeOut(q / 0.3)] : [1.2 + 0.3 * easeOut((q - 0.3) / 0.7), 0.3, -0.5 + 0.9 * easeOut((q - 0.3) / 0.7)];
  return [1.5 * Math.sin(Math.min(1, q / 0.6) * Math.PI * 0.5), 0.15, 0]; // bow, fist: raise and hold
}

/**
 * The player's hero (or another player, or the gladiator) as a Sendling wearing its realm gear as Sendy pieces.
 * look: { skin, hs, hc, equipment: { head, eyes, body, rhand, lhand, feet, pet }, sendling?, colors? } (sendling: the
 * player's own Sendling in place of skin and eyes: the chosen Sendling's look itself (sendlings/chosen.js), or `true` and
 * its tints `colors` { primary, secondary, accent } or the model's own)
 */
export function makeSendlingHero(look = {}) {
  const root = new THREE.Group(), twist = new THREE.Group();
  root.add(twist);
  const av = createAvatar({ shadows: true });
  twist.add(av.root);
  const eq = look.equipment || {};
  const id = `realm-hero-${++heroN}`;
  // what each hand does (the realm's gear table), drawn as the wardrobe piece
  const W = WEAPON[eq.rhand] || null, WL = WEAPON[eq.lhand] || null;
  const kindOf = (w) => (!w ? 'fist' : w.bow ? 'bow' : w.type);
  const kind = kindOf(W), kindL = kindOf(WL);
  const tip = new THREE.Object3D(), tipL = new THREE.Object3D(), base = new THREE.Object3D(), baseL = new THREE.Object3D();
  const st = { t: 0, prev: new THREE.Vector3(), first: true, vx: 0, vz: 0, hurt: 0, flash: 0, mats: [], shR: null, shL: null, emote: 0 };
  const worn = {}; // dressAvatar's token: what your Sendling's own pieces hang where

  const ready = (async () => {
    await sendyKit();
    await av.ready;
    const model = av.model;
    if (!model) return;
    const k = HEIGHT / (getManifest().avatar?.height || 1.8);
    av.root.scale.setScalar(k);
    // colour and eyes
    // (look.sendling: the player's own Sendling as Sendy Universe dresses it: the one you chose to play as, its whole look
    // (sendlings/chosen.js: its tint pack, eyes and every piece it wears), or just your colours `colors` or the model's
    // own and its own eyes: the hub's hero is your Sendling)
    const own = look.sendling && typeof look.sendling === 'object' ? look.sendling : null;
    if (own) await dressAvatar(av, { sendling: own }, worn);
    const L = await looksData(), c = LOOKS.colour[clamp(look.skin | 0, 0, 4)];
    const tints = own ? null : look.sendling ? look.colors : (c.pack == null ? null : packColors(L, c.pack)) || SENDY_LIME;
    if (tints) av.setTints(tints);
    if (!look.sendling) {
      const eyes = LOOKS.eyes[HAIR[look.hs] ?? 0], eyeC = LOOKS.eyeColour[clamp(look.hc | 0, 0, 5)];
      await applyEyes(av, { eyeShape: eyes.trait, eyeColour: eyeC.trait });
      av.setTints(tints);
    }
    st.shR = findNode(model, 'Shoulder_R'); st.shL = findNode(model, 'Shoulder_L');
    model.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) if (m.emissive && !st.mats.includes(m)) st.mats.push(m); });
    st.base = st.mats.map((m) => m.emissive.clone());
    // the gear, as wardrobe pieces on the rig's empties
    await Promise.all(Object.entries(ATTACH).map(async ([slot, at]) => {
      const wid = eq[slot];
      if (!wid || !PIECE[wid]) return;
      // the realm's gear in this spot goes on in place of your Sendling's own piece there (its other pieces stay on)
      for (const [k, w] of Object.entries(worn.hung ?? {})) if (w.slot === at) av.unhang(k);
      const obj = await av.hang(`realm-${slot}`, at, pieceUrl(wid));
      if (!obj || (slot !== 'rhand' && slot !== 'lhand')) return;
      // the weapon's tip and grip, for the swing's ribbon and a caster's shot: along its longest side
      const node = av.attach[at], box = new THREE.Box3();
      obj.updateWorldMatrix(true, true);
      const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
      obj.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))); } });
      const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
      const ax = size.x > size.y && size.x > size.z ? 'x' : size.z > size.y ? 'z' : 'y';
      const far = Math.abs(box.max[ax]) > Math.abs(box.min[ax]) ? box.max[ax] : box.min[ax];
      const [t, b] = slot === 'rhand' ? [tip, base] : [tipL, baseL];
      t.position.copy(mid); t.position[ax] = far;
      b.position.copy(mid); b.position[ax] = (far + mid[ax]) / 2;
      node.add(t, b);
    }));
    if (!tip.parent) { av.attach.hand?.add(tip, base); tip.position.set(0, 0.25, 0); }
    if (!tipL.parent) { av.attach.handL?.add(tipL, baseL); tipL.position.set(0, 0.25, 0); }
  })();
  const sceneOf = (o) => { while (o.parent) o = o.parent; return o.isScene ? o : null; };

  // the swing's ribbon: the last few tip and grip points, in the trail colour, fading out after the strike
  const N = 14, rib = { pts: [], fade: 0 };
  const ribGeo = new THREE.BufferGeometry();
  ribGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
  const idx = [];
  for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  ribGeo.setIndex(idx);
  const ribMat = new THREE.MeshBasicMaterial({ color: (W && W.trail) || PAL.acid, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ribbon = new THREE.Mesh(ribGeo, ribMat);
  ribbon.frustumCulled = false;
  const VT = new THREE.Vector3(), VB = new THREE.Vector3();

  function update(dt, s = {}) {
    dt = Math.min(Math.max(dt, 1e-4), 0.05);
    st.t += dt;
    const pos = root.position;
    if (st.first) { st.prev.copy(pos); st.first = false; }
    const sc = sceneOf(root);
    if (sc && !ribbon.parent) sc.add(ribbon);
    const tr = TRAIL[eq.feet]; // the boots' trail, once the hero stands in a scene
    if (sc && tr && !st.trails) { st.trails = trailsFor(sc); st.trails.follow(id, root); st.trails.set(id, { key: tr[0], week: tr[1] }); }
    const vx = (pos.x - st.prev.x) / dt, vz = (pos.z - st.prev.z) / dt;
    st.prev.copy(pos);
    st.vx = damp(st.vx, vx, 18, dt); st.vz = damp(st.vz, vz, 18, dt);
    const speed = Math.hypot(st.vx, st.vz);
    const m = av.motion;
    m.speed = speed < 0.05 ? 0 : speed; m.run = speed > 6; m.grounded = !s.air; m.vy = s.vy || 0;
    av.update(dt, st.t);
    // the strike, layered over the Sendling's own motion: raise the arm, carry it across, twist into it
    const p = s.atk ?? -1, pL = s.atkL ?? -1;
    let tw = 0;
    const strike = (sh, q, kd, side) => {
      if (!sh || q < 0) return;
      const w = q < 0.6 ? 1 : 1 - (q - 0.6) / 0.4, [up, out, turn] = swingPose(kd, Math.min(1, q / 0.6));
      sh.quaternion.multiply(QA.setFromAxisAngle(X, -up * w)).multiply(QB.setFromAxisAngle(Z, side * out * w));
      tw += side * turn * w;
    };
    strike(st.shR, p, kind, -1);
    strike(st.shL, pL, kindL, 1);
    // hurt: a flinch and a red flash; a cheer for 'happy'
    if (st.hurt > 0) { st.hurt -= dt; tw += Math.sin((st.hurt / 0.4) * Math.PI) * 0.25; }
    twist.rotation.y = damp(twist.rotation.y, tw, 20, dt);
    if (st.flash > 0) {
      st.flash -= dt;
      const k = clamp(st.flash / 0.25, 0, 1);
      st.mats.forEach((mt, i) => mt.emissive.copy(st.base[i]).lerp(RED, k));
      if (st.flash <= 0) st.mats.forEach((mt, i) => mt.emissive.copy(st.base[i]));
    }
    // the ribbon follows the hand that strikes
    const q = p >= 0 ? p : pL, hand = p >= 0 ? [tip, base] : [tipL, baseL], kd = p >= 0 ? kind : kindL;
    if (q >= 0 && q < 0.7 && (kd === 'blade' || kd === 'pole') && hand[0].parent) {
      rib.pts.unshift([hand[0].getWorldPosition(VT).clone(), hand[1].getWorldPosition(VB).clone()]);
      rib.fade = 1;
    } else rib.fade = damp(rib.fade, 0, 10, dt);
    if (rib.pts.length > N) rib.pts.length = N;
    if (rib.fade < 0.02) rib.pts.length = 0;
    const arr = ribGeo.attributes.position.array;
    for (let i = 0; i < N; i++) {
      const pt = rib.pts[Math.min(i, rib.pts.length - 1)];
      if (!pt) break;
      pt[0].toArray(arr, i * 6); pt[1].toArray(arr, i * 6 + 3);
    }
    ribGeo.attributes.position.needsUpdate = true;
    ribMat.opacity = rib.pts.length > 1 ? 0.7 * rib.fade : 0;
  }

  return {
    root, update, ready, av,
    caster: W && W.cast ? W.cast : null,
    casterL: WL && WL.cast ? WL.cast : null,
    tipWorld: (v) => tip.getWorldPosition(v),
    tipWorldL: (v) => tipL.getWorldPosition(v),
    hurt() { st.hurt = 0.4; st.flash = 0.25; av.squash(-0.25); },
    emote(name, dur = 0.8) { if (name === 'happy') av.gesture('Cheer', Math.max(1, dur)); },
    dispose() { ribbon.removeFromParent(); st.trails?.drop(id); },
    setVisible(v) { root.visible = v; },
  };
}
const RED = new THREE.Color('#ff2b4a');

/* ---------- townsfolk: Sendy's NPCs ---------- */
/** One of Sendy's NPCs (manifest.npcs: sendy, wizard, upbot…) with the hero API: it idles, walks, waves and talks. */
export function makeSendyNpc(kind, { height = 1.75 } = {}) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const st = { t: 0, prev: new THREE.Vector3(), first: true, speed: 0, mixer: null, acts: {}, clip: null, near: false, chat: 0 };
  const play = (name, fade = 0.25) => {
    const a = st.acts[name];
    if (!a || st.clip === name) return;
    const prev = st.acts[st.clip];
    a.reset().play();
    if (prev) a.crossFadeFrom(prev, fade, false);
    st.clip = name;
  };
  const ready = (async () => {
    await sendyKit();
    const n = getManifest().npcs?.[kind];
    const g = n && (await loadGLB(fileUrl(n.file)));
    if (!g) return;
    const model = instantiate(g, { ownMaterials: true, rim: PAL.acid, shadows: true });
    const box = new THREE.Box3().setFromObject(model);
    const k = height / (box.max.y - box.min.y || 1);
    model.scale.setScalar(k);
    model.position.y = -box.min.y * k;
    body.add(model);
    st.mixer = new THREE.AnimationMixer(model);
    for (const c of g.animations) {
      const a = st.mixer.clipAction(c);
      if (c.name === 'Wave' || c.name === 'Cheer') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      st.acts[c.name] = a;
    }
    st.mixer.addEventListener('finished', () => { st.clip = null; });
    play('Idle', 0);
  })();
  return {
    root, ready, caster: null, casterL: null,
    tipWorld: (v) => root.getWorldPosition(v), tipWorldL: (v) => root.getWorldPosition(v),
    update(dt, s = {}) {
      st.t += dt;
      const pos = root.position;
      if (st.first) { st.prev.copy(pos); st.first = false; }
      st.speed = damp(st.speed, Math.hypot(pos.x - st.prev.x, pos.z - st.prev.z) / Math.max(dt, 1e-4), 10, dt);
      st.prev.copy(pos);
      // close by: a wave hello, then talk now and then
      const near = !!s.lookAt;
      if (near && !st.near) play('Wave', 0.2);
      st.near = near;
      if (st.clip == null || st.clip === 'Idle' || st.clip === 'Walk' || st.clip === 'Talk') play(st.speed > 0.4 ? 'Walk' : near && (st.t % 6) < 2.5 ? 'Talk' : 'Idle');
      body.position.y = Math.sin(st.t * 2.1) * 0.015;
      st.mixer?.update(dt);
    },
    hurt() {},
    emote(name) { if (name === 'happy') play('Cheer', 0.2); },
    dispose() {},
    setVisible(v) { root.visible = v; },
  };
}

/* ---------- monsters: Sendy's Glitches ---------- */
// Each realm monster as a Glitch: its model, its height in metres, an emissive tint, and its family's rim.
const GLITCH = {
  slime: { kind: 'slumpslug', h: 0.75 },
  shroom: { kind: 'mossmole', h: 0.85 },
  bat: { kind: 'sparkfly', h: 0.75 },
  goblin: { kind: 'blazepup', h: 1.1 },
  king: { kind: 'slumpslug', h: 0.75, tint: '#5a1aa8', scale: 2.1, crown: 145 },
  golem_crystal: { kind: 'pebblet', h: 3.4, tint: '#0a5a7a' },
  spider_queen: { kind: 'gripcrab', h: 2.3, tint: '#7a0a5a' },
};

/**
 * A monster's view for the realm's fighting code: { g, body, mats, base, arms, legs, wings, club, sy, anim }.
 * g is placed and turned by the realm; body takes its bob and squash; arms (shoulders) and wings flap; mats
 * flash white on a hit. anim(dt, mo) plays its clips: Hop while it moves, Hit when struck, Faint when it falls.
 */
export function makeGlitch(type) {
  const spec = (typeof type === 'object' && type) || GLITCH[type] || GLITCH.slime; // or a spec of its own: { kind, h, tint, scale }
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const v = { g, body, mats: [], base: [], arms: [], legs: [], wings: [], club: new THREE.Object3D(), sy: spec.scale || 1, anim: null };
  if (spec.scale) g.scale.setScalar(spec.scale);
  const st = { mixer: null, acts: {}, clip: null, flash: 0, dead: false };
  const play = (name, fade = 0.15) => {
    const a = st.acts[name];
    if (!a || st.clip === name) return;
    const prev = st.acts[st.clip];
    a.reset().play();
    if (prev) a.crossFadeFrom(prev, fade, false);
    st.clip = name;
  };
  v.ready = (async () => {
    await sendyKit();
    const c = getManifest().creatures?.[spec.kind];
    const gl = c && (await loadGLB(fileUrl(c.file)));
    if (!gl) return;
    let model = instantiate(gl, { shadows: true });
    const box = new THREE.Box3().setFromObject(model);
    const one = weld(model, gl.animations, { key: gl, joints: /Shoulder_|Wing_/, rim: PAL.magenta }); // (its twenty parts as one draw)
    if (one) v.dispose = one.dispose;
    else model = instantiate(gl, { ownMaterials: true, rim: PAL.magenta, shadows: true });
    const k = spec.h / (box.max.y - box.min.y || 1);
    model.scale.setScalar(k);
    model.position.y = -box.min.y * k;
    body.add(model);
    model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) {
        if (!m.emissive || v.mats.includes(m)) continue;
        if (spec.tint) { m.emissive.set(spec.tint); m.emissiveIntensity = 1; }
        v.mats.push(m); v.base.push(m.emissive.clone());
      }
    });
    v.arms = ['Shoulder_L', 'Shoulder_R'].map((n) => findNode(model, n)).filter(Boolean);
    v.wings = ['Wing_L', 'Wing_R'].map((n) => findNode(model, n)).filter(Boolean);
    if (spec.crown) { // the King wears a crown from the wardrobe, on top
      const cg = await loadGLB(`/models/wardrobe/${spec.crown}.glb`);
      if (cg) { const crown = instantiate(cg, { shadows: true }); crown.position.y = spec.h * 0.55; crown.scale.setScalar(0.55); body.add(crown); }
    }
    st.mixer = new THREE.AnimationMixer(model);
    for (const cl of gl.animations) {
      const a = st.mixer.clipAction(cl);
      if (cl.name === 'Hit' || cl.name === 'Faint') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      st.acts[cl.name] = a;
    }
    st.mixer.addEventListener('finished', (e) => { if (e.action === st.acts.Hit) st.clip = null; });
    play('Idle', 0);
  })();
  const last = new THREE.Vector3(), here = new THREE.Vector3();
  v.anim = (dt, mo) => {
    if (!st.mixer) return;
    if (mo.dead) { if (!st.dead) { st.dead = true; play('Faint', 0.08); } }
    else if (mo.flash > 0 && st.flash <= 0) play('Hit', 0.05);
    else if (st.clip !== 'Hit') {
      here.copy(g.position);
      const moving = here.distanceToSquared(last) > 1e-6;
      play(moving ? 'Hop' : 'Idle');
    }
    st.flash = mo.flash || 0;
    last.copy(g.position);
    st.mixer.update(dt);
  };
  return v;
}

/* ---------- props and portraits ---------- */
/** A Sendy prop (manifest.props) as parts { geo, mat } with its node transforms baked in, or null. */
export async function propParts(name) {
  await sendyKit();
  const p = getManifest().props?.[name], g = p && (await loadGLB(fileUrl(p.file)));
  if (!g) return null;
  g.scene.updateMatrixWorld(true);
  const parts = [];
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material.clone();
    if (!/^Neon_/i.test(mat.name || '')) rimify(mat, PAL.acid, 0.22);
    parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat });
  });
  return parts;
}

/** The hero's head and shoulders as a data URL, drawn with the page's renderer once it is dressed. */
export async function heroPortrait(hero, renderer, size = 192) {
  await hero.ready;
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  sc.add(new THREE.HemisphereLight('#ffffff', '#6a5aa8', 2.4));
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(1.5, 2.5, 3);
  sc.add(key);
  const parent = hero.root.parent, pos = hero.root.position.clone(), ry = hero.root.rotation.y, vis = hero.root.visible;
  sc.add(hero.root);
  hero.root.position.set(0, 0, 0); hero.root.rotation.y = 0; hero.root.visible = true;
  cam.position.set(0, 1.05, 2.4);
  cam.lookAt(0, 0.8, 0);
  const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
  const px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
  renderer.setRenderTarget(prev); renderer.setClearColor(clear, alpha);
  rt.dispose();
  if (parent) parent.add(hero.root);
  hero.root.position.copy(pos); hero.root.rotation.y = ry; hero.root.visible = vis;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const img = cv.getContext('2d').createImageData(size, size);
  for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); // GL rows run bottom up
  cv.getContext('2d').putImageData(img, 0, 0);
  return cv.toDataURL();
}

/**
 * One of Sendy's buildings (manifest.landmarks: equip, hero, craft…) fitted to a w × d footprint (front +z), its
 * Idle playing, in a group at its feet whose userData.height is how tall it stands; null if it isn't there.
 */
export async function landmark(name, w, d) {
  await sendyKit();
  const l = getManifest().landmarks?.[name], g = l && (await loadGLB(fileUrl(l.file)));
  if (!g) return null;
  const obj = instantiate(g, { rim: PAL.acid, shadows: true });
  const [fw, fd] = l.footprint || [16, 16];
  obj.scale.setScalar(Math.min(w / fw, d / fd) * 1.15);
  const box = new THREE.Box3().setFromObject(obj);
  obj.position.y = -box.min.y;
  const holder = new THREE.Group();
  holder.add(obj);
  holder.userData.height = box.max.y - box.min.y;
  const idle = g.animations?.find((c) => c.name === 'Idle');
  if (idle) { const mx = new THREE.AnimationMixer(obj); mx.clipAction(idle).play(); mixers.add(mx); }
  return holder;
}
