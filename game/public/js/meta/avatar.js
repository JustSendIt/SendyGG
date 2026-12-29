// You: a Sendling. The model is models/meta/sendling.glb when the characters
// builder has made it (baked clips: Idle, Walk, Run, Jump, Fall, Land, …,
// crossfaded by an AnimationMixer), else Sendy himself (models/Sendy.glb)
// scaled to a Sendling's 1.8 m, hovering on his flame, his walk and jumps
// drawn procedurally on his named nodes (shoulders swing, eyes blink, the
// flame flares). Squash and stretch, lean and bob ride on top of either.
// Rocket flight (motion.fly) leans him into the way he flies and banks him
// into turns over a hovering bob, his flame long with thrust (sputtering as he
// sinks with nothing pressed, motion.sink); floating down or perched on a roof
// (motion.float) he sways gently on a steady little flame. Nitro
// (motion.nitro) burns it long and hot, white-blue, on foot or flying.
//
//   const av = createAvatar({ colors });  await av.ready;
//   av.setMotion({ speed, run, grounded, vy, turn, fly, float, climb, boost, sink, nitro });   every frame, then av.update(dt)
//   av.play("Wave");  av.squash(0.3);  av.attachItem("head", "paperPartyHat");  av.setTints({ primary: "#..." })
//   av.hang("w3", "head", "/models/wardrobe/1.glb");  av.unhang("w3")     a Sendling's wardrobe piece on an empty
//   av.fight("light" | "light2" | "heavy" | "aerial" | "charge" | "cast" | "roll" | "hurt", o)   a fight's move (combat/):
//   the arm sweeps the blade's arc (a weapon hung as "fight"/"fightL" on hand/handL follows the hand while it does),
//   a charge spins, a roll somersaults, a blow rocks you back; av.guarding(on), av.charging(lv 0..1), av.downed(on).
//   A clip the model has (FIGHT_CLIP) plays instead of the hand-made arm. A held piece's kind (held.js: a hammer,
//   a spear, a shield) picks how its swings go (STYLE_ARC): overhead for a hammer, a jab for a spear.
//   av.use("R" | "L")   the hand's piece used (held.js MOVES: a sword slashes, a hammer slams, a guitar strums…);
//   returns { kind, move, peak, dur, two, hue, fx, typeId } (itemuse.js puts its effect out at `peak` s), or null.
//   (a Sendling's look as a whole, tint pack and eyes too: sendlings/dress.js)
import * as THREE from "three";
import { createContact } from "./contact.js";
import { boundsOf, fileUrl, getManifest, instantiate, loadGLB, loadManifest } from "./assets.js";
import { PAL, neon, paint, toy } from "./mats.js";
import { ATTACH_EMPTY } from "./sendlings/data.js";
import { KIND, MOVES, heldOf, sampleKeys, typeOfUrl } from "./held.js";
import { createCompanion } from "./pets/companion.js";
const SKI_STACK = 0.065; // m a skier stands up off the snow on skis or a board (ski/gear.js SKI_STACK; a test holds them equal)
import { JET_SEAT } from "./jetski/model.js";
import { smoothT as smooth } from "../helpers.js";

const HOT = new THREE.Color("#bff2ff"); // nitro's flame
const LOOPS = new Set(["Idle", "Walk", "Run", "Fall", "Wave", "Talk", "Cheer", "Dance"]);
// a fight's moves: the arm's sweep (the blade's angle from facing, radians: + to the right arm's side; its height up),
// the clip that plays instead if the model has it
const FIGHT_ARC = {
  light: { from: 1.15, to: -1.15, up: 0.25, down: -0.15 },
  light2: { from: -1.15, to: 1.2, up: 0.2, down: -0.1 },
  heavy: { from: 0.5, to: -0.4, up: 1.5, down: -0.6 },
  aerial: { from: 0.6, to: -0.3, up: 1.1, down: -0.85 },
  charge: { from: 1.45, to: 1.45, up: 0.05, down: 0.05 },
};
// a held piece's own way of swinging (held.js KIND style): a hammer comes down from overhead, a spear jabs ahead,
// a shield shoves out before you
const STYLE_ARC = {
  blunt: {
    light: { from: 0.45, to: 0.05, up: 2.6, down: -0.55 },
    light2: { from: -0.4, to: 0.35, up: 1.8, down: -0.5 },
    heavy: { from: 0.6, to: 0.0, up: 3.4, down: -0.8 },
    aerial: { from: 0.5, to: 0.0, up: 2.8, down: -0.9 },
  },
  thrust: {
    light: { from: 1.9, to: 0.1, up: -0.1, down: 0.05 },
    light2: { from: 1.6, to: -0.05, up: 0.1, down: 0.12 },
    heavy: { from: 2.2, to: 0.05, up: 0.2, down: 0.0 },
    aerial: { from: 1.2, to: 0.2, up: 0.4, down: -0.6 },
  },
  shield: {
    light: { from: 0.9, to: -0.15, up: 0.2, down: 0.15 },
    light2: { from: 0.6, to: -0.3, up: 0.3, down: 0.1 },
    heavy: { from: 1.3, to: -0.1, up: 0.4, down: 0.2 },
    aerial: { from: 0.6, to: 0.0, up: 0.6, down: -0.4 },
  },
};
const FIGHT_CLIP = { light: "Attack", light2: "Attack2", heavy: "Heavy", aerial: "Attack", charge: "Spin", cast: "Cast", roll: "Roll", hurt: "Hit" };
// the rig's empties (TRAITS.md "The rig's new empties"): hand is the right mitten, handL the left
const SLOT_ATTACH = ATTACH_EMPTY;
// where each goes on a model without the empty (Sendy himself): on the body, a hand, or the ground (pet, backdrop)
const SLOT_SPOT = { head: [0, 1.5, 0], face: [0, 0.35, 0.9], back: [0, 0.1, -0.95], hand: [0, 0, 0], handL: [0, 0, 0], body: [0, 0, 0], pet: [-1.25, 0, -0.3], backdrop: [0, 0, -1.05] };

/** Finds a node whose name ends with `_suffix` (any rig id: Sendy_Eye_L, Ribbit_Eye_L…). */
const findNode = (root, suffix) => {
  let hit = null;
  root.traverse((o) => {
    if (!hit && (o.name === suffix || o.name.endsWith(`_${suffix}`) || o.name.endsWith(`_${suffix.replace(/_/g, "")}`))) hit = o;
  });
  return hit;
};

// the base Sendy (a guest's): SendRH.com's lime, with black on its nose cap, band and boots (the owner, 2026-12-14:
// "black instead of white so it contrasts better with the green"); its tongue pink, as every
// Sendling's (the owner, 2026-12-10: "keep the sendling tounge's pink as they were")
const BASE_FACE = { Blush: "#c6ff5e" };
const baseTints = (man) => {
  const d = man.avatar?.tintDefaults ?? {};
  return { primary: d.Tint_Primary ?? "#9ee81f", secondary: d.Tint_Secondary ?? "#c6ff5e", accent: d.Tint_Accent ?? "#14170f" };
};
export function createAvatar({ height = 1.8, colors = null, shadows = true } = {}) {
  const root = new THREE.Group(); // at the feet, turned to face where you go
  root.name = "avatar";
  const body = new THREE.Group(); // squash, lean and bob
  root.add(body);
  const st = {
    model: null,
    mixer: null,
    actions: {},
    clip: null,
    rig: {},
    base: {},
    procedural: true,
    hover: 0,
    blinkAt: 2,
    blink: 0,
    squash: 0,
    squashV: 0,
    lean: 0,
    roll: 0,
    phase: 0,
    flame: 1,
    thrust: 1, // the flame's size from flight and floating, eased (1: the clip's own)
    flameBase: new THREE.Vector3(), // the clip's own flame size
    flameOut: new THREE.Vector3(), // the size last set on the flame
    hot: 0, // 0..1, eased: nitro's white-blue flame
    flameMats: [], // the flame's materials and their own colours
    spin: 0,
    dodge: 0, // a dodge's barrel roll: 1 at its start, down to 0
    dodgeSide: 1,
    skiK: 0, // 0..1, eased: on skis (motion.ski)
    ski: { plough: 0, air: 0, skate: 0, step: 0, land: 0, landSide: 1, was: 0 }, // skiLegs' eased state
    posed: new Set(), // onPosed(): called at the end of every update, once the limbs are posed (ski/gear.js's ankles)
    kitK: 0, // 0..1, eased: stood on skis or a board (SKI_STACK up off the snow)
    hipY: 0.4, // m over the feet the hips are (a Sendling's legs' tops, Sendy's nozzle: a jet ski's seat takes them)
    seatY: 0.4, // m over the feet a chairlift's seat takes you: a Sendling's body's bottom, Sendy's nozzle
    oneShot: null,
    fight: null, // a fight's move: { kind, t, windup, dur, total, hand, clip }
    fightW: { Shoulder_L: 0, Shoulder_R: 0 }, // how far each arm is the fight's this frame
    aim: null, // a gun held up (aimArms(): Send Royale): { k, pitch, two }
    guardK: 0, // 0..1, eased: the guard up
    guard: false,
    downK: 0, // 0..1, eased: lying down (fainted)
    down: false,
    chargeLv: 0,
    use: null, // a held piece being used (use()): { move, M, t, hand, key, side, two, squashed, base }
    wielding: false, // combat's own weapons (fight/fightL) in hand: the wardrobe pieces in those hands step aside
    holdsAny: false, // something shows in a hand (hands())
    handsN: 0, // bumped whenever what the hands hold changes
    items: {},
    hung: {}, // hang(): key -> object (a Sendling's wardrobe pieces)
    fits: {}, // setFits(): hang key ("w3", "item:face") -> { d, s } (sendlings/fit.js)
    fitG: {}, // hang key -> the group a piece sits in, moved and scaled by its fit
    hangStamp: {},
    hungMixers: new Map(), // hung items that loop their own Idle
    hungParts: {}, // hang(): key -> its parts that ride the Sendling's own limbs (trouser legs, sleeves)
    inHand: new Map(), // hang(): key -> { holder, node, r0 } of a piece held in a hand (kept upright: holdSteady)
    grips: new Map(), // hangObject(): key -> the limbs ("hand", "handL", "legs") that ride a little wider while it is on
    wiggles: new Map(), // every other worn piece -> its little idle loop (WIGGLE: a hat wobbles, a pet hops…)
    attach: {},
    held: new Set(), // slots a Sendling wearable owns: season looks leave them alone
    motion: { speed: 0, run: false, grounded: true, vy: 0, turn: 0, pound: false, fly: false, float: false, climb: 0, boost: false, sink: false, nitro: false, swim: 0, swimPitch: 0 },
    stroke: 0, // swimming (motion.swim 1 treading, 2 at the surface, 3 under): the stroke cycle, and how far into the pose
    swimK: 0,
    swimKind: 1,
  };

  // a soft blob shadow for when the shadow map is off (low quality)
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  blob.position.y = 0.03;
  blob.renderOrder = 1;
  root.add(blob);

  // the pet slot's piece is a companion of its own (pets/companion.js): it follows you about, rides with you, fights
  // for you; spots() says where on you it sits (your head's attachment and what's worn on it, your seat)
  const petSpots = { head: null, seatY: 0.4, hatTop: 0 };
  let hatOf = null;
  const pet = createCompanion({
    root,
    body,
    motion: () => st.motion,
    spots() {
      petSpots.head = st.attach.head ?? null;
      petSpots.seatY = st.seatY;
      const hat = st.hung.w3 ?? null; // (a head piece: the pet sits on top of it)
      if (hat !== hatOf) {
        hatOf = hat;
        petSpots.hatTop = 0;
        if (hat && petSpots.head) {
          petSpots.head.updateWorldMatrix(true, true);
          const top = new THREE.Box3().setFromObject(hat).max.y, at = petSpots.head.getWorldPosition(new THREE.Vector3()).y;
          petSpots.hatTop = Math.max(0, Math.min(1.2, top - at));
        }
      }
      return petSpots;
    },
  });

  const ready = (async () => {
    // (the manifest first: an avatar made before it's in (the launch pad's card, over a world still loading) was Sendy
    // himself, fins and all, with every Sendling piece hung on spots made for another body)
    const man = await loadManifest();
    const want = man.avatar?.file ? fileUrl(man.avatar.file) : null;
    let gltf = want ? await loadGLB(want) : null;
    const isSendling = Boolean(gltf);
    if (!gltf) gltf = await loadGLB("/models/Sendy.glb");
    if (!gltf) {
      body.add(fallbackBody());
      return root;
    }
    const model = instantiate(gltf, { ownMaterials: true, rim: PAL.acid, shadows });
    // fit: a Sendling is `height` tall with its feet at the origin; Sendy hovers on his flame
    const box = boundsOf(model, /Flame/);
    const h = box.max.y - box.min.y || 1;
    const k = (isSendling ? man.avatar?.height ?? height : height) / h;
    model.scale.setScalar(k);
    st.hover = isSendling ? 0 : 0.32;
    model.position.y = -box.min.y * k + st.hover;
    body.add(model);
    st.model = model;
    // the rig
    for (const n of ["Body", "Eye_L", "Eye_R", "Pupil_L", "Pupil_R", "Brow_L", "Brow_R", "Mouth", "Shoulder_L", "Shoulder_R", "Flame", "Hand_R", "Hand_L", "Leg_L", "Leg_R"]) {
      const node = findNode(model, n);
      if (node) {
        st.rig[n] = node;
        st.base[n] = { rot: node.rotation.clone(), quat: node.quaternion.clone(), scale: node.scale.clone(), pos: node.position.clone() };
      }
    }
    // the hips: where a Sendling's legs meet its body; Sendy has no legs, so his nozzle (just over his flame)
    if (st.rig.Leg_L) {
      root.updateMatrixWorld(true);
      const v = st.rig.Leg_L.getWorldPosition(new THREE.Vector3());
      st.hipY = root.worldToLocal(v).y;
    } else st.hipY = st.hover + 0.12;
    // what a Sendling sits on: the bottom of its body (under its hips: its legs come out of its sides), so on a chair the
    // body rests on the seat, not through it
    st.seatY = st.hipY;
    if (st.rig.Leg_L) {
      const b = new THREE.Box3(), skip = new Set([st.rig.Leg_L, st.rig.Leg_R, st.rig.Flame].filter(Boolean));
      model.traverse((o) => {
        if (!o.isMesh) return;
        for (let p = o; p; p = p.parent) if (skip.has(p)) return;
        b.expandByObject(o);
      });
      if (!b.isEmpty()) st.seatY = Math.max(0, Math.min(st.hipY, root.worldToLocal(new THREE.Vector3(0, b.min.y, 0)).y));
    }
    // clips
    if (gltf.animations?.length) {
      st.mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        const a = st.mixer.clipAction(clip);
        if (!LOOPS.has(clip.name)) {
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
        }
        st.actions[clip.name] = a;
      }
    }
    st.procedural = !st.actions.Walk; // Sendy has only Idle: walk, jumps and falls are drawn here
    // the flame's own materials (each avatar has its own copies), for nitro's hot flame
    st.rig.Flame?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) if (!st.flameMats.some((f) => f.m === m)) st.flameMats.push({ m, color: m.color.clone(), emissive: m.emissive?.clone() ?? null, intensity: m.emissiveIntensity ?? 1 });
    });
    // attachment points: the rig's empties, else spots on the body
    const bodyNode = st.rig.Body ?? model;
    for (const [slot, name] of Object.entries(SLOT_ATTACH)) {
      let node = findNode(model, name);
      if (!node) {
        node = new THREE.Object3D();
        node.name = name;
        node.position.set(...SLOT_SPOT[slot]);
        (slot === "hand" ? st.rig.Hand_R ?? bodyNode : slot === "handL" ? st.rig.Hand_L ?? bodyNode : slot === "pet" || slot === "backdrop" ? model : bodyNode).add(node);
      }
      st.attach[slot] = node;
    }
    play("Idle");
    if (isSendling) setFace(true);
    if (colors || isSendling) setTints(colors ?? baseTints(man));
    return root;
  })();

  function play(name, fade = 0.18) {
    const a = st.actions[name];
    if (!a || st.clip === name) return Boolean(a);
    const prev = st.actions[st.clip];
    a.reset();
    a.enabled = true;
    a.setEffectiveWeight(1);
    if (prev) a.crossFadeFrom(prev, fade, false);
    a.play();
    st.clip = name;
    return true;
  }

  /** One-shot gestures (Wave, Cheer, Dance…): the clip if the model has it, else a procedural take. */
  function gesture(name, secs = 1.6) {
    st.oneShot = { name, left: secs };
    if (!st.procedural) play(name);
  }

  /**
   * Whose face: the base Sendy's (a guest's, anyone's with no Sendling of their own), its cheeks in SendRH.com's
   * green (the owner, 2026-12-10); or a Sendling's own, as it's modelled (dressAvatar says which).
   */
  function setFace(base) {
    st.model?.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) {
        const c = BASE_FACE[m.name];
        if (!c) continue;
        m.userData.own ??= m.color.clone();
        base ? m.color.set(c) : m.color.copy(m.userData.own);
      }
    });
  }
  function setTints({ primary, secondary, accent } = {}) {
    st.tints = { primary, secondary, accent }; // (its aura's colours: aura.js)
    if (!st.model) return;
    const map = { Tint_Primary: primary, Tint_Secondary: secondary, Tint_Accent: accent, Sendy_Body: primary, Sendy_Hand: secondary, Sendy_Fin: secondary };
    st.model.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [o.material].flat()) {
        const c = map[m.name];
        if (c) m.color.set(c);
      }
    });
  }

  async function attachItem(slot, itemKey) {
    detach(slot);
    await ready;
    const node = st.attach[slot];
    if (!node) return null;
    const item = getManifest().items?.[itemKey];
    let obj = null;
    if (item?.file) {
      const g = await loadGLB(fileUrl(item.file));
      if (g) obj = instantiate(g, { shadows });
      // the item is modelled at Sendling scale; undo the model's fit scale
      if (obj && st.model) obj.scale.setScalar(1 / st.model.scale.x);
    }
    if (!obj) obj = standinItem(slot, itemKey);
    if (!obj) return null;
    obj.name = `item-${itemKey}`;
    fitGroup(`item:${slot}`, node).add(obj);
    st.items[slot] = obj;
    wiggleOn(obj, slot);
    return obj;
  }
  function detach(slot) {
    const o = st.items[slot];
    if (o) o.parent?.remove(o), st.wiggles.delete(o);
    delete st.items[slot];
    dropFit(`item:${slot}`);
  }
  /**
   * The group a piece sits in on its attachment, under its hang key: at home, unless that piece is fitted round
   * another (setFits: moved out `d` metres, scaled `s` about its attachment point), so two pieces never cross and
   * neither has to come off (sendlings/fit.js).
   */
  function fitGroup(key, parent) {
    dropFit(key);
    const g = new THREE.Group();
    g.name = `fit-${key}`;
    parent.add(g);
    st.fitG[key] = g;
    placeFit(key);
    return g;
  }
  function placeFit(key) {
    const g = st.fitG[key];
    if (!g) return;
    const f = st.fits[key];
    g.position.set(...(f?.d ?? [0, 0, 0]));
    g.scale.setScalar(f?.s ?? 1);
  }
  function dropFit(key) {
    st.fitG[key]?.parent?.remove(st.fitG[key]);
    delete st.fitG[key];
  }
  /** How each worn piece sits (hang key -> { d, s }); a key left out sits at home. Moves what is on at once. */
  function setFits(map = {}) {
    st.fits = map ?? {};
    for (const key of Object.keys(st.fitG)) placeFit(key);
  }

  /**
   * Hangs a GLB on an attachment point under a key of its own (a Sendling's wardrobe piece: "w3" for its head),
   * replacing what that key held. The item is modelled in the Sendling's own space at its empty, so it goes on with
   * an identity transform (models/wardrobe/manifest.json); an item with clips loops its Idle. Overlapping calls for
   * one key keep only the newest. Resolves to the object, or null.
   */
  async function hang(key, slot, url, { turn = false } = {}) {
    unhang(key);
    const stamp = (st.hangStamp[key] = (st.hangStamp[key] ?? 0) + 1);
    await ready;
    const node = st.attach[slot];
    const g = node && url ? await loadGLB(url) : null;
    if (!g || stamp !== st.hangStamp[key]) return null;
    const obj = instantiate(g, { shadows });
    obj.name = `hung-${key}`;
    if (slot === "pet") {
      // a pet: out on its own beside you (its Idle clip its companion's to play, with its own detail)
      st.hung[key] = obj;
      pet.wear(key, obj, { typeId: typeOfUrl(url), clip: g.animations?.find((c) => c.name === "Idle") ?? g.animations?.[0] ?? null });
      return obj;
    }
    const hand = HAND_SHOULDER[slot] && st.rig[HAND_SHOULDER[slot]] && st.rig.Body;
    fitGroup(key, hand ? heldIn(key, node, slot) : node).add(obj);
    if (turn) obj.rotation.y = Math.PI; // a half turn about its handle
    st.hung[key] = obj;
    if (hand) gripHand(key, slot, url, obj);
    onLimbs(key, obj);
    const idle = g.animations?.find((c) => c.name === "Idle") ?? g.animations?.[0];
    if (idle) {
      const mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(idle).play();
      st.hungMixers.set(key, mixer);
    } else wiggleOn(obj, WORN_AS[/^w(\d+)$/.exec(key)?.[1]] ?? slot);
    return obj;
  }
  /**
   * A piece's parts named for a limb (<root>_Leg_L / _Leg_R, a pair of trousers' legs; <root>_Arm_L / _Arm_R, a top's
   * sleeves) go onto that leg or shoulder, placed where they sit with the limb at rest, so they swing with it (a limb
   * would otherwise swing out through a fixed trouser leg or sleeve).
   */
  const LIMB_OF = { Leg: "Leg", Arm: "Shoulder" };
  function onLimbs(key, obj) {
    const parts = [];
    obj.traverse((o) => {
      const m = /_(Leg|Arm)_([LR])$/.exec(o.name);
      const k = m && `${LIMB_OF[m[1]]}_${m[2]}`;
      if (k && st.rig[k]) parts.push([o, k]);
    });
    for (const [o, k] of parts) {
      const leg = st.rig[k], b = st.base[k];
      const q = leg.quaternion.clone(), p = leg.position.clone(), s = leg.scale.clone();
      leg.quaternion.copy(b.quat);
      leg.position.copy(b.pos);
      leg.scale.copy(b.scale);
      leg.updateWorldMatrix(true, false);
      o.updateWorldMatrix(true, false);
      leg.attach(o);
      leg.quaternion.copy(q);
      leg.position.copy(p);
      leg.scale.copy(s);
    }
    if (parts.length) st.hungParts[key] = parts.map(([o]) => o);
  }
  /**
   * A held piece hangs on a holder in its hand that keeps it as upright as it is with the arm at rest: it goes where
   * the hand goes, but a raised or swinging arm doesn't tip a flag, a staff or a sign over onto the head and body.
   */
  const HAND_SHOULDER = { hand: "Shoulder_R", handL: "Shoulder_L" };
  function heldIn(key, node, slot) {
    const holder = new THREE.Group();
    node.add(holder);
    const sh = st.rig[HAND_SHOULDER[slot]], b = st.base[HAND_SHOULDER[slot]];
    const q = sh.quaternion.clone();
    sh.quaternion.copy(b.quat);
    const r0 = st.rig.Body.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(node.getWorldQuaternion(new THREE.Quaternion()));
    sh.quaternion.copy(q);
    st.inHand.set(key, { holder, node, r0, sh: HAND_SHOULDER[slot], slot, kind: null, obj: null });
    return holder;
  }
  // what a piece in a hand is (held.js: its kind, so its use and its fight style), for use() and the fight stance
  function gripHand(key, slot, url, obj) {
    const h = st.inHand.get(key);
    if (!h) return;
    h.typeId = typeOfUrl(url);
    h.kind = heldOf(h.typeId);
    h.obj = obj;
    hands();
  }
  /** Which piece shows in each hand: combat's weapon over the wardrobe's. */
  function hands() {
    st.holdsAny = false;
    st.handsN++;
    for (const slot of ["hand", "handL"]) {
      let armed = false;
      for (const [key, h] of st.inHand) if (h.slot === slot && key.startsWith("fight")) armed = true;
      for (const [key, h] of st.inHand) {
        if (h.slot !== slot) continue;
        const on = !(armed && !key.startsWith("fight"));
        h.holder.visible = on;
        if (on && h.obj) st.holdsAny = true;
      }
    }
  }
  const HS = { b: new THREE.Quaternion(), n: new THREE.Quaternion(), id: new THREE.Quaternion() };
  function holdSteady() {
    st.rig.Body.getWorldQuaternion(HS.b);
    const fighting = Boolean(st.fight) || st.guardK > 0.01 || st.chargeLv > 0;
    for (const [key, { holder, node, r0, sh }] of st.inHand) {
      holder.quaternion.copy(node.getWorldQuaternion(HS.n).invert().multiply(HS.b).multiply(r0));
      // a weapon (combat's "fight"/"fightL", or the Sendling's own piece when it fights with it) goes with the hand
      // while the arm swings, casts or guards
      const w = key.startsWith("fight") || fighting ? st.fightW[sh] ?? 0 : 0;
      if (w > 0) holder.quaternion.slerp(HS.id, w);
    }
  }
  /** Moves the back attachment out by `d` (a back piece over a thick body piece sits on it: sendlings/fit.js). */
  function setBackPush(d = 0) {
    const n = st.attach.back;
    if (!n) return;
    n.userData.home ??= n.position.clone();
    n.position.copy(n.userData.home);
    n.position.z -= d; // (the body's back is -z)
  }
  function unhang(key) {
    st.hangStamp[key] = (st.hangStamp[key] ?? 0) + 1; // a load still on its way for this key is dropped
    pet.drop(key);
    const h = st.inHand.get(key);
    if (st.use?.key === key) endUse();
    if (h) h.holder.parent?.remove(h.holder), st.inHand.delete(key), hands();
    for (const o of st.hungParts[key] ?? []) o.parent?.remove(o);
    delete st.hungParts[key];
    const o = st.hung[key];
    if (o) o.parent?.remove(o), st.wiggles.delete(o);
    delete st.hung[key];
    st.grips.delete(key);
    dropFit(key);
    st.hungMixers.delete(key);
  }

  /**
   * Hangs a piece built here and now (an element set's: sendlings/elementgear.js) under a key of its own, as hang()
   * hangs a GLB: on the attachment `slot` (a hand's too: a cuff goes with the hand, never held upright), replacing what
   * that key held; its parts named for a limb (…_Leg_L, …_Arm_R) were built in that limb's own space and go straight
   * onto it. It animates itself (no Idle, no wiggle). Gives back the piece, or null before the model is in.
   */
  function hangObject(key, slot, obj, { typeId = null } = {}) {
    unhang(key);
    const node = st.attach[slot];
    if (!node || !obj) return null;
    obj.name = `hung-${key}`;
    if (slot === "pet") {
      st.hung[key] = obj;
      pet.wear(key, obj, { typeId });
      return obj;
    }
    fitGroup(key, node).add(obj);
    st.hung[key] = obj;
    if (obj.userData.grip) st.grips.set(key, obj.userData.grip);
    const parts = [];
    obj.traverse((o) => {
      const m = /_(Leg|Arm)_([LR])$/.exec(o.name);
      const k = m && `${LIMB_OF[m[1]]}_${m[2]}`;
      if (k && st.rig[k]) parts.push([o, k]);
    });
    for (const [o, k] of parts) st.rig[k].add(o);
    if (parts.length) st.hungParts[key] = parts.map(([o]) => o);
    return obj;
  }

  /** A worn piece's idle loop, from where it was put on (each with its own phase, so a crowd doesn't bob as one). */
  function wiggleOn(obj, kind) {
    if (!WIGGLE[kind]) return;
    st.wiggles.set(obj, { kind, ph: Math.random() * Math.PI * 2, p: obj.position.clone(), q: obj.quaternion.clone(), s: obj.scale.clone(), still: false });
  }
  const WG = { o: [0, 0, 0, 0, 0, 0, 1, 1], e: new THREE.Euler(), q: new THREE.Quaternion() };
  function wiggle(t, reduced) {
    for (const [o, w] of st.wiggles) {
      if (reduced) {
        // reduced motion: put back as it was, once
        if (!w.still) o.position.copy(w.p), o.quaternion.copy(w.q), o.scale.copy(w.s), (w.still = true);
        continue;
      }
      w.still = false;
      const r = WG.o.fill(0);
      r[6] = r[7] = 1;
      WIGGLE[w.kind](t + w.ph, r);
      o.position.set(w.p.x + r[0], w.p.y + r[1], w.p.z + r[2]);
      o.quaternion.copy(w.q).multiply(WG.q.setFromEuler(WG.e.set(r[3], r[4], r[5])));
      o.scale.set(w.s.x * r[6] * r[7], w.s.y * r[6], w.s.z * r[6] * r[7]);
    }
  }

  const tmpQ = new THREE.Quaternion();
  // swimming's arms and legs: each arm's direction (in the body's frame) turned to from its rest direction, so any
  // rig whose arms reach out along ±X from the shoulder takes it. Crawl at the surface (the arms half a stroke
  // apart, flutter kick), breaststroke under (both arms sweeping out, a frog kick), sculling to tread water.
  const SW = { q: new THREE.Quaternion(), v: new THREE.Vector3(), d: new THREE.Vector3(), x: new THREE.Vector3(1, 0, 0), z: new THREE.Vector3(0, 0, 1), r: new THREE.Quaternion() };
  function swimPose(m) {
    const k = st.swimK, ph = st.stroke * Math.PI * 2, kind = m.swim || st.swimKind;
    for (const [side, key] of [[-1, "Shoulder_L"], [1, "Shoulder_R"]]) {
      const n = st.rig[key];
      if (!n) continue;
      const rest = st.base[key].quat;
      SW.v.set(side, 0, 0).applyQuaternion(rest);
      if (kind === 2) {
        const a = side < 0 ? ph : ph + Math.PI;
        SW.d.set(side * 0.8, Math.cos(a), Math.sin(a)); // wide, so the stroke clears the hull and what's worn on it
      } else if (kind === 3) {
        const u = (0.5 - 0.5 * Math.cos(ph)) * 1.7;
        SW.d.set(side * Math.sin(u), Math.cos(u), 0.35 * Math.sin(u));
      } else SW.d.set(side, -0.45 + 0.15 * Math.sin(ph * 2), 0.45 * Math.sin(ph * 2 + side));
      SW.d.normalize();
      SW.q.setFromUnitVectors(SW.v, SW.d).multiply(rest);
      n.quaternion.slerp(SW.q, k);
    }
    for (const [side, key] of [[-1, "Leg_L"], [1, "Leg_R"]]) {
      const n = st.rig[key];
      if (!n) continue;
      st.swimLegs = true;
      // (dressed, a smaller kick: a big one comes up through a coat's skirt)
      const kick = (kind === 2 ? Math.sin(ph * 3 + (side < 0 ? 0 : Math.PI)) * 0.5 : kind === 3 ? 0.6 * Math.max(0, Math.sin(ph + 0.6)) : Math.sin(ph * 2 + side) * 0.3) * (Object.keys(st.hung).length ? 0.5 : 1);
      SW.q.setFromAxisAngle(SW.x, -kick);
      if (kind === 3) SW.q.multiply(SW.r.setFromAxisAngle(SW.z, side * 0.35 * Math.max(0, Math.sin(ph + 0.6))));
      SW.q.multiply(st.base[key].quat);
      n.quaternion.slerp(SW.q, k);
    }
  }
  // a chairlift's rider: each arm from its rest direction to forward and down, onto the safety bar (in a Sky Gondola's
  // cabin, with no bar, a little in and down: the hands on the knees, over the cabin's floor)
  // holding a ride's bars, the forearms come by the belly and the mittens up beside the eyes: a cuff round the wrist
  // or goggles round the eyes (an element set's: sendlings/elementgear.js, `userData.grip`) would meet them there, so
  // while one is on, those arms take the bars a little wider (and legs in greaves a superman's kick: jetLimbs)
  const WIDE_GRIP = 0.22, LEG_SPREAD = 0.25, LEG_TUCK = 0.3;
  const legGrip = () => {
    for (const arms of st.grips.values()) if (arms.includes("legs")) return 1;
    return 0;
  };
  const cuffGrip = (side) => {
    const arm = side < 0 ? "handL" : "hand";
    for (const arms of st.grips.values()) if (arms.includes(arm)) return WIDE_GRIP;
    return 0;
  };
  function liftArms(cabin = false) {
    for (const [side, key] of [[-1, "Shoulder_L"], [1, "Shoulder_R"]]) {
      const n = st.rig[key];
      if (!n) continue;
      SW.v.set(side, 0, 0).applyQuaternion(st.base[key].quat);
      const wide = cuffGrip(side);
      if (cabin) SW.d.set(side * (0.42 + wide), -0.5, 0.62).normalize();
      else SW.d.set(side * (0.35 + wide), -0.42, 0.84).normalize();
      n.quaternion.copy(SW.q.setFromUnitVectors(SW.v, SW.d).multiply(st.base[key].quat));
    }
  }
  // on a jet ski: the body turned with the hull about the hull's middle (under and ahead of the seat, which is your
  // position), leaning over the bars; a superman lifts the hips up and back off the seat and lays the body out flat
  const JB = { e: new THREE.Euler(0, 0, 0, "YXZ"), q: new THREE.Quaternion(), ql: new THREE.Quaternion(), c: new THREE.Vector3(), v: new THREE.Vector3(), hip: new THREE.Vector3() };
  function jetBody(m) {
    const k = m.jetPose === "superman" ? m.jetPoseK ?? 0 : 0;
    JB.q.setFromEuler(JB.e.set(-(m.jetPitch ?? 0), m.jetYaw ?? 0, m.jetRoll ?? 0)); // (nose up is a negative x turn)
    JB.ql.setFromAxisAngle(SW.x, 0.1 + (m.jetLean ?? 0) + k * 1.25);
    body.quaternion.copy(JB.q).multiply(JB.ql);
    const seat = m.jetSeat ?? JET_SEAT; // (a snowmobile's own: sled/model.js SLED_SEAT)
    JB.c.set(0, -seat.y, -seat.z); // the hull's middle, from the seat
    JB.hip.copy(JB.c).negate().applyQuaternion(JB.q).add(JB.c);
    if (k) JB.hip.add(JB.v.set(0, 0.28 * k, -0.3 * k).applyQuaternion(JB.q));
    body.position.copy(JB.hip).sub(JB.v.set(0, st.hipY, 0).applyQuaternion(body.quaternion));
  }
  // …astride the seat: the legs splayed round it, the feet forward in the footwells (kicked out behind in a superman);
  // the hands on the bars as on a chairlift's safety bar, or (a no-hander) let go and held out wide
  // (on a mountain bike, jetStand: stood on the pedals, the legs straight down under you and close in; a can-can swings
  // the left one across over the top tube)
  function jetLimbs(m) {
    const sup = m.jetPose === "superman" ? m.jetPoseK ?? 0 : 0, free = m.jetPose === "nohands" ? m.jetPoseK ?? 0 : 0;
    const stand = m.jetStand ?? 0, can = m.jetPose === "cancan" ? m.jetPoseK ?? 0 : 0;
    for (const [side, key] of [[-1, "Leg_L"], [1, "Leg_R"]]) {
      const n = st.rig[key];
      if (!n) continue;
      st.swimLegs = true; // (put back once you're off, as after a swim)
      const across = side < 0 ? can : 0;
      // (a superman's legs kicked out behind lie under the belly: legs wearing something round them go a little wider
      // and not so far back, so it stays clear of the belly)
      const shod = legGrip() * sup * (1 - stand);
      SW.q.setFromAxisAngle(SW.z, side * ((0.42 - 0.25 * sup) * (1 - stand) + 0.1 * stand + LEG_SPREAD * shod) - side * 0.95 * across);
      SW.q.multiply(SW.r.setFromAxisAngle(SW.x, (-0.35 + 1.5 * sup) * (1 - stand) + 0.05 * stand - 0.7 * across - LEG_TUCK * shod));
      n.quaternion.copy(SW.q.multiply(st.base[key].quat));
    }
    st.jetArms = true;
    for (const [side, key] of [[-1, "Shoulder_L"], [1, "Shoulder_R"]]) {
      const n = st.rig[key];
      if (!n) continue;
      SW.v.set(side, 0, 0).applyQuaternion(st.base[key].quat);
      SW.d.set(side * (0.35 + 0.6 * free + cuffGrip(side) * (1 - free)), -0.42 + 0.5 * free, 0.84 - 0.64 * free).normalize();
      n.quaternion.copy(SW.q.setFromUnitVectors(SW.v, SW.d).multiply(st.base[key].quat));
    }
  }
  // While it wears something, an arm stays between 30° below level and 5° above, lower the further forward it
  // reaches (0.6° for each degree), and within 20° of straight out. Higher, it runs up the hull's side through
  // glasses' arms, headphones, hair and a visor; lower or further round, it runs along the hull past its sleeve and
  // through the garment. This holds the clips (chars/toykit.py), swimming's strokes and the hand-made poses;
  // assets-src/blender/wardrobe/audit/clip.py checks every piece in the same poses.
  const DEG = Math.PI / 180, ARM_DOWN = Math.sin(-30 * DEG), ARM_ROUND = 20 * DEG;
  const KA = { d: new THREE.Vector3(), h: new THREE.Vector3(), q: new THREE.Quaternion() };
  function keepArms() {
    for (const [side, key] of [[-1, "Shoulder_L"], [1, "Shoulder_R"]]) {
      const n = st.rig[key];
      if (!n || st.fightW[key] > 0.05) continue; // (a fight's swing reaches where it must)
      const d = KA.d.set(side, 0, 0).applyQuaternion(n.quaternion); // the arm's way out, in the body's frame
      const round = Math.atan2(d.z, d.x * side); // 0 straight out, > 0 forward
      const r = Math.min(ARM_ROUND, Math.max(-ARM_ROUND, round));
      const y = Math.min(Math.sin((5 - 0.6 * Math.max(0, r / DEG)) * DEG), Math.max(ARM_DOWN, d.y));
      if (y === d.y && r === round) continue;
      const c = Math.sqrt(1 - y * y);
      KA.h.set(side * Math.cos(r) * c, y, Math.sin(r) * c);
      n.quaternion.premultiply(KA.q.setFromUnitVectors(d, KA.h));
    }
  }
  // --- a fight's moves (combat/): the arms, then the body ---------------------------------------------------------
  const FA = { d: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion() };
  function armTo(key, side, th, up, w) {
    const n = st.rig[key];
    if (!n || w <= 0.001) return;
    const rest = st.base[key].quat;
    FA.v.set(side, 0, 0).applyQuaternion(rest);
    FA.d.set(side * Math.sin(th), up, Math.cos(th)).normalize();
    FA.q.setFromUnitVectors(FA.v, FA.d).multiply(rest);
    n.quaternion.slerp(FA.q, Math.min(1, w));
    st.fightW[key] = Math.max(st.fightW[key], w);
  }
  // a gun held (Send Royale, aimArms(); guns3d.js hangs it on Hand_L): at the ready, the arms forward and a little
  // down; aimed, the gun hand up along your look (pitch: up is negative), the other under the barrel (two hands on every gun)
  function gunArms() {
    const A = st.aim;
    if (!A || A.k <= 0.01 || st.swimK > 0.01 || st.motion.ski || st.motion.jet) return;
    const up = Math.max(-0.9, Math.min(0.9, -Math.tan(A.pitch * 0.85))), ready = 1 - A.raise;
    // (the gun rides Hand_L: on the over-the-shoulder camera's side of the screen; a little out from the body, in sight)
    armTo("Shoulder_L", -1, 0.55 - A.raise * 0.2, up - ready * 0.45, A.k);
    if (A.two) armTo("Shoulder_R", 1, -0.08 - A.raise * 0.12, up - 0.08 - ready * 0.4, A.k);
  }
  function fightArms(dt) {
    st.fightW.Shoulder_L = st.fightW.Shoulder_R = 0;
    const SA = st.motion.ski >= 1 && st.motion.ski <= 2 ? st.motion.skiArms : null;
    if (SA) (st.jetArms = true), armTo("Shoulder_L", -1, SA.L[0], SA.L[1], 1), armTo("Shoulder_R", 1, SA.R[0], SA.R[1], 1);
    if (st.swimK > 0.01 || st.motion.ski || st.motion.jet) return;
    const F = st.fight;
    let busyR = false, busyL = false;
    if (F) {
      F.t += dt;
      if (F.t >= F.total) st.fight = null;
      else if (!F.clip) {
        const ph = F.t - F.windup, arc = STYLE_ARC[F.style]?.[F.kind] ?? FIGHT_ARC[F.kind];
        if (arc) {
          // the swinging arm: drawn back in the windup, the sweep (eased out), then back to rest
          let th, up, w;
          const back = arc.from + 0.3 * Math.sign(arc.from || 1);
          if (ph < 0) (w = smooth(Math.min(1, F.t / Math.max(0.01, F.windup)))), (th = back), (up = arc.up);
          else if (ph < F.dur) {
            const g = 1 - (1 - ph / F.dur) ** 2;
            (w = 1), (th = back + (arc.to - back) * g), (up = arc.up + (arc.down - arc.up) * g);
          } else (w = 1 - smooth(Math.min(1, (ph - F.dur) / 0.18))), (th = arc.to), (up = arc.down);
          armTo("Shoulder_R", 1, Math.max(-0.55, Math.min(1.9, th)), up, w);
          busyR = true;
        } else if (F.kind === "cast") {
          // the casting hand thrust out and up
          const k = F.t < 0.08 ? smooth(F.t / 0.08) : F.t > F.total - 0.14 ? smooth((F.total - F.t) / 0.14) : 1;
          if (F.hand === "L") (armTo("Shoulder_L", -1, 0.15, 0.32, k), (busyL = true));
          else (armTo("Shoulder_R", 1, 0.15, 0.32, k), (busyR = true));
        }
      }
    }
    // the guard: the off hand up in front, the weapon hand forward and low
    st.guardK += ((st.guard ? 1 : 0) - st.guardK) * Math.min(1, dt * 16);
    if (st.guardK > 0.01) {
      if (!busyL) armTo("Shoulder_L", -1, 0.3, 0.5, st.guardK);
      if (!busyR) armTo("Shoulder_R", 1, 0.45, 0.05, st.guardK);
    }
    // a held swing charging: the weapon arm drawn back, further as it fills
    if (st.chargeLv > 0 && !busyR) armTo("Shoulder_R", 1, 1.7 + st.chargeLv * 0.3, 0.25, Math.min(1, 0.4 + st.chargeLv));
  }
  // --- a held piece used (use(): held.js MOVES): its arms, the piece's turn in the hand, the body --------------------
  /** The piece that shows in a hand ("R" | "L"): its inHand entry and key, or null. A two-handed piece counts for both. */
  function pieceIn(hand) {
    const slot = hand === "L" ? "handL" : "hand";
    let best = null;
    for (const [key, h] of st.inHand) if (h.slot === slot && h.holder.visible && h.obj && (!best || key.startsWith("fight"))) best = [key, h];
    if (!best && hand === "L") {
      const r = pieceIn("R");
      if (r && r[1].kind?.two) return r;
    }
    return best;
  }
  const UQ = { e: new THREE.Euler(), q: new THREE.Quaternion(), ax: new THREE.Vector3() };
  function startUse(hand) {
    const got = pieceIn(hand);
    if (!got) return null;
    const [key, h] = got;
    const kind = h.kind ?? KIND.gem, M = MOVES[kind.move];
    if (!M) return null;
    if (st.use) endUse();
    const left = h.slot === "handL";
    const w = st.wiggles.get(h.obj);
    st.use = { kind, move: kind.move, M, t: 0, key, h, side: left ? -1 : 1, squashed: false, base: { p: (w?.p ?? h.obj.position).clone(), q: (w?.q ?? h.obj.quaternion).clone(), s: (w?.s ?? h.obj.scale).clone() } };
    return { kind: Object.keys(KIND).find((k) => KIND[k] === kind) ?? null, move: kind.move, peak: M.peak, dur: M.dur, two: kind.two, hue: kind.hue, fx: kind.fx, typeId: h.typeId ?? null, hand: left ? "L" : "R" };
  }
  function endUse() {
    const U = st.use;
    if (!U) return;
    st.use = null;
    const g = st.fitG[U.key];
    if (g) g.quaternion.identity(), placeFit(U.key);
    const o = U.h.obj;
    if (o) o.position.copy(U.base.p), o.quaternion.copy(U.base.q), o.scale.copy(U.base.s), (o.visible = true);
  }
  function useArms(dt) {
    const U = st.use;
    if (!U) return;
    U.t += dt;
    const M = U.M, t = U.t;
    if (t >= M.dur || st.swimK > 0.01 || st.motion.ski || st.motion.jet || st.down) return endUse();
    const w = Math.min(1, t / 0.05) * Math.min(1, (M.dur - t) / 0.12);
    const main = U.side < 0 ? "Shoulder_L" : "Shoulder_R", off = U.side < 0 ? "Shoulder_R" : "Shoulder_L";
    armTo(main, U.side, sampleKeys(M.keys, t, 1), sampleKeys(M.keys, t, 2), w);
    const oth = sampleKeys(M.keys, t, 3, null);
    if (oth != null) armTo(off, -U.side, oth, sampleKeys(M.keys, t, 4), w);
    // the wrist: the piece turned about the grip
    const g = st.fitG[U.key];
    if (g) g.quaternion.setFromEuler(UQ.e.set(sampleKeys(M.item, t, 1), sampleKeys(M.item, t, 3) * U.side, sampleKeys(M.item, t, 2) * U.side));
    // the piece itself: tossed up off the grip, spun, gone from the hand (thrown)
    const o = U.h.obj;
    if (o) {
      const lift = sampleKeys(M.item, t, 4) || 0, sc = sampleKeys(M.item, t, 5) ?? 1, spin = sampleKeys(M.item, t, 6) || 0;
      o.position.copy(U.base.p);
      o.position.y += lift;
      o.quaternion.copy(U.base.q);
      if (spin) o.quaternion.premultiply(UQ.q.setFromAxisAngle(UQ.ax.set(M.spinAxis === "y" ? 0 : 1, M.spinAxis === "y" ? 1 : 0, 0), spin));
      o.scale.copy(U.base.s).multiplyScalar(Math.max(1e-3, sc));
      o.visible = sc > 0.01;
    }
  }
  function useBody(reduced) {
    const U = st.use;
    if (!U) return;
    const B = U.M.body ?? {}, t = U.t, k = reduced ? 0.4 : 1;
    if (B.lean) body.rotation.x += sampleKeys(B.lean, t, 1) * k;
    if (B.twist) body.rotation.y += sampleKeys(B.twist, t, 1) * U.side * k;
    if (B.hop && t > B.hop[0] && t < B.hop[1]) body.position.y += Math.sin(((t - B.hop[0]) / (B.hop[1] - B.hop[0])) * Math.PI) * B.hop[2] * k;
    if (B.squash && !U.squashed && t >= B.squash[0]) (U.squashed = true), (st.squashV += B.squash[1] * 9 * k);
  }
  /** A held piece's fight style in a hand (held.js KIND style), or null (a blade's own arcs, or fists). */
  function styleIn(hand) {
    const s = pieceIn(hand)?.[1].kind?.style;
    return s && STYLE_ARC[s] ? s : s === "thrust" || s === "shield" ? s : null;
  }

  function fightBody(dt, reduced) {
    st.downK += ((st.down ? 1 : 0) - st.downK) * Math.min(1, dt * (st.down ? 7 : 4));
    if (st.downK > 0.001) {
      // down: flat on the back
      body.rotation.x -= (Math.PI / 2) * st.downK;
      body.position.y += 0.28 * st.downK;
    }
    const F = st.fight;
    if (!F || F.clip) return;
    const k = Math.min(1, F.t / F.total);
    if (F.kind === "charge" && !reduced) {
      const ph = Math.max(0, Math.min(1, (F.t - F.windup) / Math.max(0.01, F.dur)));
      body.rotation.y += Math.PI * 2 * (1 - (1 - ph) ** 2); // a full spin with the blade out
    } else if (F.kind === "roll") {
      // a forward roll about his middle (with reduced motion, a duck forward)
      const a = reduced ? Math.sin(k * Math.PI) * 0.5 : smooth(k) * Math.PI * 2, c = 0.7;
      body.rotation.x += a;
      body.position.y += c - c * Math.cos(a);
      body.position.z += -c * Math.sin(a);
      body.scale.y *= 1 - 0.22 * Math.sin(Math.PI * k);
    } else if (F.kind === "hurt") body.rotation.x -= 0.4 * Math.sin(Math.PI * k);
    else if (F.kind === "heavy" || F.kind === "aerial") body.rotation.x += (F.style === "blunt" ? 0.3 : 0.18) * Math.sin(Math.PI * k); // into the chop
    else if (F.style === "thrust" || F.style === "shield") body.rotation.x += 0.16 * Math.sin(Math.PI * k); // into the jab
  }

  // skiing: the legs from the hips (a Sendling has no knees: its boots flex at the ankle so each ski stays flat under its
  // foot, ski/gear.js), about hip-width apart: in a carve the inside foot a little ahead; a snowplough's wide stance;
  // a skating step on the flat, one ski lifted and turned out at a time; spread in the air; and on landing the second ski
  // slaps down a moment after the first. What each ski does under its foot (toe in or out, onto its inside edge, tip up)
  // goes in `feet` for ski/gear.js. A board's rider (or nothing on skis) stands as the legs stand.
  const feet = { L: { pitch: 0, yaw: 0, roll: 0 }, R: { pitch: 0, yaw: 0, roll: 0 } };
  function skiLegs(m, dt, t, reduced) {
    const S = st.ski, on = m.ski >= 1 && m.ski <= 3 && !m.board ? st.skiK : 0;
    const ease = (v, to, rate) => v + (to - v) * Math.min(1, dt * rate);
    S.plough = ease(S.plough, m.ski === 1 ? m.skiBrake ?? 0 : 0, 8);
    S.air = ease(S.air, m.ski === 2 ? 1 : 0, 10);
    S.skate = ease(S.skate, m.ski === 1 && m.skiPush && !reduced ? 1 : 0, 6);
    if (S.skate > 0.01) S.step += dt * 2.6;
    if (S.was === 2 && m.ski === 1) (S.land = 1), (S.landSide = st.roll > 0 ? 1 : -1); // (the outside ski comes down last)
    S.was = m.ski;
    S.land = Math.max(0, S.land - dt / 0.18);
    const inside = st.roll > 0 ? -1 : 1, carve = Math.min(1, Math.abs(st.roll) / 0.15) * (m.ski === 1 ? 1 : 0);
    for (const [side, key] of [[-1, "Leg_L"], [1, "Leg_R"]]) {
      const f = feet[side < 0 ? "L" : "R"], n = st.rig[key];
      // a skating step: the legs take turns, each lifted back and out, its ski turned out
      const lift = S.skate * Math.max(0, Math.sin(S.step * Math.PI + (side < 0 ? 0 : Math.PI)));
      const swing = (side === inside ? -0.18 : 0.08) * carve + 0.32 * lift + (side < 0 ? -0.06 : 0.04) * S.air; // (− forward)
      const splay = side * (0.035 + 0.16 * S.plough + 0.08 * S.air + 0.22 * lift);
      f.yaw = on * (-side * 0.3 * S.plough + side * 0.28 * lift);
      f.roll = on * side * 0.22 * S.plough;
      f.pitch = on * (-0.12 * S.air + (reduced || side !== S.landSide ? 0 : -0.22 * S.land));
      if (!n || on < 0.001) continue;
      st.swimLegs = true; // (put back once off the skis, as after a swim)
      SW.q.setFromAxisAngle(SW.z, splay).multiply(SW.r.setFromAxisAngle(SW.x, swing)).multiply(st.base[key].quat);
      n.quaternion.copy(st.base[key].quat).slerp(SW.q, on);
    }
    // a kick-push on a skateboard (Shift: skate/rider.js boardKick, 0 → 1 → 0): the back foot off the tail, swept
    // down beside the board and back along it, then home
    const kick = m.board ? m.boardKick ?? 0 : 0, kn = st.rig.Leg_L;
    if (kick > 0.001 && kn) {
      st.swimLegs = true;
      SW.q.setFromAxisAngle(SW.z, -0.62 * kick).multiply(SW.r.setFromAxisAngle(SW.x, -0.3 * kick)).multiply(st.base.Leg_L.quat);
      kn.quaternion.copy(SW.q);
    }
  }

  function update(dt, t, reduced = false) {
    const m = st.motion;
    const airy = m.fly || m.float; // the rocket poses: no walk cycle, no flailing
    st.mixer?.update(dt);
    if (st.hungMixers.size) for (const mx of st.hungMixers.values()) mx.update(dt);
    if (st.wiggles.size) wiggle(t, reduced);
    pet.update(dt, t, reduced);
    // clips for the state, if the model has them (on skis no walk or run cycle: skiLegs poses the legs)
    if (!st.procedural && !st.oneShot) {
      const want = airy || m.swim || m.ski ? "Idle" : !m.grounded ? (m.vy > 0.5 ? "Jump" : "Fall") : m.speed > 6 ? "Run" : m.speed > 0.4 ? "Walk" : "Idle";
      if (!play(want)) play(m.speed > 0.4 ? "Walk" : "Idle");
    }
    if (st.oneShot) {
      st.oneShot.left -= dt;
      if (st.oneShot.left <= 0) st.oneShot = null;
    }
    // squash and stretch: a spring back to 1
    st.squashV += (-st.squash * 260 - st.squashV * 16) * dt;
    st.squash += st.squashV * dt;
    const sy = 1 + (reduced ? 0 : st.squash * 0.7);
    const sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    body.scale.set(sxz, sy, sxz);
    // lean into the run, roll into turns; in flight lean into the way he flies (nose up to climb, down to dive) and bank
    let leanT = m.grounded ? Math.min(0.32, m.speed * 0.03) : -Math.max(-0.25, Math.min(0.25, m.vy * 0.02));
    let rollT = Math.max(-0.35, Math.min(0.35, -m.turn * 0.09));
    if (m.fly) {
      leanT = Math.min(0.55, m.speed * 0.032) + (m.climb > 0 ? -0.08 : m.climb < 0 ? 0.14 : 0);
      rollT = Math.max(-0.6, Math.min(0.6, -m.turn * 0.16));
    } else if (m.float) {
      leanT = Math.min(0.22, m.speed * 0.025);
      rollT = reduced ? 0 : Math.sin(t * 1.7) * 0.08;
    } else if (m.nitro && m.grounded) leanT = Math.min(0.44, m.speed * 0.032); // nitro on foot: head down, charging
    // swimming: upright treading water, flat along the surface, nose down to dive (swimPitch), rolling with the strokes
    st.swimK += ((m.swim ? 1 : 0) - st.swimK) * Math.min(1, dt * 6);
    // skiing (motion.ski 1 on the snow, 2 in the air, 3 a crash, 4 on a chairlift; ski/index.js and entities.js set it):
    // knees bent and leaning into the carve (skiEdge), down low in a tuck (skiTuck); a crash tumbles; on the lift he sits
    st.skiK += ((m.ski ? 1 : 0) - st.skiK) * Math.min(1, dt * 10);
    if (m.ski) {
      const tuck = m.skiTuck ?? 0;
      leanT = m.ski === 4 ? -0.1 : m.ski === 3 ? (m.skiTumble ?? 0) : m.board ? 0.04 + tuck * 0.12 : 0.18 + tuck * 0.34;
      leanT += m.skiNod ?? 0; // (skiNod, skiLean, skiLift, skiTwist, skiFrame, skiArms: a skier's own weight, skiing/weight.js; none: as here)
      rollT = m.boardLean != null && m.ski <= 2 ? m.boardLean : m.ski === 1 ? m.skiLean ?? (m.skiEdge ?? 0) * (m.board ? 0.55 : 0.42) : m.ski === 3 && !reduced ? Math.sin((m.skiTumble ?? 0) * 0.7) * 0.5 : 0;
    }
    if (m.swim) {
      st.swimKind = m.swim;
      st.stroke += dt * (m.swim === 1 ? 0.45 : m.swim === 3 ? 0.55 + m.speed * 0.12 : 0.8 + m.speed * 0.18);
      leanT = m.swim === 1 ? 0.12 + Math.min(0.3, m.speed * 0.15) : m.swim === 2 ? 1.2 : Math.max(0.55, Math.min(2.2, 1.3 + (m.swimPitch ?? 0)));
      rollT = m.swim === 2 && !reduced ? Math.sin(st.stroke * Math.PI * 2) * 0.28 : 0;
    }
    st.lean += (leanT - st.lean) * Math.min(1, dt * (m.fly ? 5 : m.ski === 3 ? 30 : 8));
    st.roll += (rollT - st.roll) * Math.min(1, dt * (m.fly ? 4 : (m.skiLean != null && m.ski === 1) || (m.boardLean != null && m.ski) ? 40 : 6));
    body.rotation.x = st.lean + (m.ski === 2 ? m.skiFlip ?? 0 : 0); // a flip in the air turns with the trick, not eased
    body.rotation.z = st.roll;
    // on a snowboard he stands sideways on it (regular: left foot first), leaning toe- or heelside into a carve: the
    // turn first, then the lean and the roll about the way he goes (ZXY)
    const sideways = m.board && m.ski >= 1 && m.ski <= 3;
    body.rotation.order = sideways ? "ZXY" : "XYZ";
    body.rotation.y = sideways ? (-(m.stance ?? 1) * Math.PI) / 2 + (m.boardTwist ?? 0) : m.ski === 1 ? m.skiTwist ?? 0 : 0;
    // the double jump's flip
    if (st.spin > 0) {
      st.spin = Math.max(0, st.spin - dt * 2.6);
      body.rotation.x += (1 - st.spin) * Math.PI * 2 * (st.spin > 0 ? 1 : 0);
    }
    // bob at the step rate
    st.phase += dt * (m.grounded ? 2 + m.speed * 1.35 : 0);
    let bob = reduced ? 0 : m.grounded && !airy ? Math.abs(Math.sin(st.phase)) * Math.min(0.12, m.speed * 0.016) : 0;
    // hovering: a gentle bob that settles as he picks up speed
    if (airy && !reduced) bob = Math.sin(t * 2.5) * (m.fly ? 0.1 : 0.06) * Math.max(0.25, 1 - m.speed / 10);
    body.position.y = bob + (st.procedural && !reduced && !airy ? Math.sin(t * 2.4) * 0.05 : 0);
    // a swimmer turns about his middle (0.85 m up), not his feet
    if (st.swimK > 0.001) {
      const c = 0.85 * st.swimK, cr = Math.cos(st.roll);
      body.position.x = c * Math.sin(st.roll);
      body.position.y += c - c * cr * Math.cos(st.lean) + (m.swim === 1 && !reduced ? Math.sin(t * 2.2) * 0.05 : 0);
      body.position.z = -c * cr * Math.sin(st.lean);
    } else if (m.ski === 2 || m.ski === 3) {
      // a flip or a tumble turns about his middle too
      const c = 0.85, ax = body.rotation.x;
      body.position.y += c - c * Math.cos(ax);
      body.position.z = -c * Math.sin(ax);
      body.position.x = 0;
    } else body.position.x = body.position.z = 0;
    // a skater's hips: down into the knees, out over an edge, up over a flipping board (m, in their own frame: skate/weight.js)
    if (m.hips) body.position.add(m.hips);
    // a dodge's barrel roll: once round toward the side he goes, about his middle (with reduced motion, a lean that way)
    if (st.dodge > 0) {
      st.dodge = Math.max(0, st.dodge - dt * 3.2);
      const k = 1 - st.dodge, a = st.dodgeSide * (reduced ? Math.sin(k * Math.PI) * 0.35 : k * k * (3 - 2 * k) * Math.PI * 2);
      body.rotation.z += a;
      body.position.x += 0.85 * Math.sin(a);
      body.position.y += 0.85 - 0.85 * Math.cos(a);
    }
    fightBody(dt, reduced);
    useBody(reduced);
    // stood on skis (or a board): up off the snow by the ski, its plate and the binding, so the boots' soles sit on the
    // bindings (ski/gear.js SKI_STACK builds them to it)
    const kit = Boolean(st.skiRig) && (st.skiK > 0.5 || st.skiRig.userData.show === true) && m.ski !== 4;
    st.kitK += ((kit ? 1 : 0) - st.kitK) * Math.min(1, dt * 10);
    if (st.kitK > 0.001) body.position.y += SKI_STACK * st.kitK + (m.ski === 1 ? m.skiLift ?? 0 : 0);
    // sitting on a chair: the body's bottom on its seat (your feet's point; its seat a slab, the body sank through it); on a
    // Sky Gondola's bench (a solid block, ski/cabin.js, sized to it) the hips on it as before
    if (m.ski === 4) body.position.y -= m.cabin ? st.hipY : st.seatY;
    // on a jet ski (motion.jet 1 on the water, 2 in the air; jetski.js and entities.js set it): sat on its seat, turned
    // with the hull (jetPitch nose up, jetRoll a lean to the right, jetYaw a trick's spin), a trick's pose (jetPose)
    if (m.jet) jetBody(m);
    if (st.skiK > 0.001) body.scale.y *= 1 - (m.skiLift != null ? 0.03 + 0.06 * (m.skiTuck ?? 0) : 0.06 + 0.12 * (m.skiTuck ?? 0)) * st.skiK; // knees bent
    // the skis (ski/gear.js hangs them here): flat on the snow under the crouch, along the slope, on edge in a carve
    if (st.skiRig) {
      // (or the Lodge shows them on you); on a chairlift the seated legs carry them instead (ski/gear.js)
      st.skiRig.visible = (st.skiK > 0.5 || st.skiRig.userData.show === true) && m.ski !== 4;
      st.skiRig.rotation.x = -st.lean * (m.ski === 2 || m.ski === 3 ? 0.2 : 1) + (m.ski === 1 ? m.skiPitch ?? 0 : 0);
      if (m.ski === 1 && m.skiFrame) st.skiRig.quaternion.copy(body.quaternion).invert().multiply(m.skiFrame);
      else st.skiRig.rotation.y = st.skiRig.rotation.z = 0;
    }
    blob.material.opacity = m.jet ? 0 : 0.32 * Math.max(0, 1 - (root.userData.heightAboveGround ?? 0) / 6) * (1 - st.swimK);
    blob.position.y = 0.03 - (root.userData.heightAboveGround ?? 0);
    // the flame: long with thrust in flight (climbing, boosting), a steady glow floating down
    // (sinking with nothing pressed it runs low and sputters; nitro adds a long hot burn on foot or flying)
    const nitroAdd = m.nitro ? 1.3 : 0;
    const thrustT = m.swim ? (m.swim === 3 ? 0.2 : 0.55) : m.fly ? (m.sink ? 1.4 : 1.8 + Math.max(0, m.climb) * 0.6 + Math.min(1, m.speed / 20) * 0.7 + (m.boost ? 0.5 : 0) - (m.climb < 0 ? 0.5 : 0)) + nitroAdd : m.nitro ? 2.6 : m.float ? 1.25 : 1;
    st.thrust += (thrustT - st.thrust) * Math.min(1, dt * 9);
    const sputter = m.sink && !reduced ? 0.28 * Math.max(0, Math.sin(t * 9.3) * Math.sin(t * 23.1)) : 0;
    if (!st.procedural && st.rig.Flame) {
      // the clips own the flame's size; the mixer writes it only when its value changes, so keep the clip's
      // value apart (a size other than the one we last set is the clip's) and scale from that, never compounding
      const f = st.rig.Flame.scale;
      if (!f.equals(st.flameOut)) st.flameBase.copy(f);
      const k = st.thrust, flick = (reduced || k < 1.01 ? 1 : 1 + Math.sin(t * 33) * 0.06 * k + Math.sin(t * 14) * 0.05) - sputter;
      f.set(st.flameBase.x * (0.8 + k * 0.2), st.flameBase.y * k * flick, st.flameBase.z * (0.8 + k * 0.2));
      st.flameOut.copy(f);
    }
    // nitro's flame: white-blue and brighter
    const hotT = m.nitro ? 1 : 0;
    if (st.hot !== hotT) {
      st.hot = Math.abs(hotT - st.hot) < 0.01 ? hotT : st.hot + (hotT - st.hot) * Math.min(1, dt * 7);
      for (const f of st.flameMats) {
        f.m.color.copy(f.color).lerp(HOT, st.hot * 0.85);
        if (f.emissive) f.m.emissive.copy(f.emissive).lerp(HOT, st.hot);
        f.m.emissiveIntensity = f.intensity * (1 + st.hot * 0.9);
      }
    }
    if (st.swimK > 0.01) swimPose(m);
    else if (st.swimLegs) {
      st.swimLegs = false;
      for (const k of ["Leg_L", "Leg_R"]) if (st.rig[k]) st.rig[k].quaternion.copy(st.base[k].quat);
    }
    // on a chairlift: sat back, arms reaching forward to rest on the safety bar; the ski suit's seated legs (ski/gear.js)
    // stand in for a Sendling's own (no knees to bend), so they're out of sight while it rides
    const lift = m.ski === 4, sat = lift || Boolean(m.window); // (or out of a car's window to the waist: royale/leanpose.js)
    for (const k of ["Leg_L", "Leg_R"]) if (st.rig[k]) st.rig[k].visible = !sat;
    if (st.rig.Flame) st.rig.Flame.visible = !sat; // (sat on a chair or a cabin's bench, the jet under you is out: it came through the seat)
    if (lift) liftArms(Boolean(m.cabin));
    if (m.jet) jetLimbs(m);
    else skiLegs(m, dt, t, reduced);
    if (!m.jet && (st.jetArms || (m.skiArms && m.ski))) {
      st.jetArms = false;
      for (const k of ["Shoulder_L", "Shoulder_R"]) if (st.rig[k]) st.rig[k].quaternion.copy(st.base[k].quat);
    }
    fightArms(dt);
    gunArms();
    useArms(dt);
    const dressed = Object.keys(st.hung).length > 0;
    if (dressed && !lift && !m.jet && !m.touch) keepArms(); // (the lift's own pose holds the arms on the bar, and a jet ski's on its bars)
    if (st.inHand.size) holdSteady();
    // hands and feet on what they touch (motion.touch: a ride's grips and pedals, a bat, a ball): contact.js
    if (m.touch || st.contact?.on) (st.contact ??= createContact(st.rig, st.base)).reach(m.touch, dt);
    for (const f of st.posed) f(m, dt);
    if (!st.procedural || !st.model) return;
    // Sendy, by hand: arms, eyes, flame
    const r = st.rig;
    const swing = m.grounded ? Math.sin(st.phase) * Math.min(0.9, m.speed * 0.12) : 0;
    const g = st.oneShot?.name;
    let raise = airy ? 0.25 : !m.grounded ? (m.vy > 0 ? 0.9 : 0.5 + Math.sin(t * 18) * 0.15) : 0;
    if (g === "Wave") raise = 0;
    if (g === "Cheer" || g === "Dance") raise = 1.1 + Math.sin(t * 9) * 0.25;
    for (const [side, key] of [[1, "Shoulder_L"], [-1, "Shoulder_R"]]) {
      const n = r[key];
      if (!n || st.swimK > 0.01 || m.ski === 4 || m.jet || st.fightW[key] > 0.01) continue; // (swimPose, liftArms, jetLimbs or a fight has the arms)
      const b = st.base[key].rot;
      let z = b.z - side * raise;
      if (g === "Wave" && key === "Shoulder_R") z = b.z + 1.9 + Math.sin(t * 12) * 0.35;
      n.rotation.set(b.x, b.y + swing * side, z);
    }
    if (dressed && !m.jet && !m.touch) keepArms();
    if (st.inHand.size) holdSteady();
    // blink every few seconds
    st.blinkAt -= dt;
    if (st.blinkAt <= 0) {
      st.blink = 0.14;
      st.blinkAt = 2 + Math.random() * 3.5;
    }
    st.blink = Math.max(0, st.blink - dt);
    const lid = st.blink > 0 ? Math.max(0.08, Math.abs(st.blink - 0.07) / 0.07) : 1;
    for (const k of ["Eye_L", "Eye_R"]) if (r[k]) r[k].scale.y = st.base[k].scale.y * lid;
    // the flame flares with speed and on the way up
    const flameT = m.ski === 4 ? 0.12 : (airy || m.nitro ? 0.8 * st.thrust + m.speed * 0.03 : 0.8 + m.speed * 0.06 + (!m.grounded && m.vy > 0 ? 0.9 : 0) + (m.pound ? 0.6 : 0)) * (1 - sputter); // (a pilot light on the chair)
    st.flame += (flameT - st.flame) * Math.min(1, dt * 10);
    if (r.Flame) {
      const f = st.base.Flame.scale;
      const flick = reduced ? 1 : 1 + Math.sin(t * 31) * 0.08 + Math.sin(t * 13) * 0.05;
      r.Flame.scale.set(f.x * (0.85 + st.flame * 0.15), f.y * st.flame * flick, f.z * (0.85 + st.flame * 0.15));
    }
    void tmpQ;
  }

  return {
    root,
    ready,
    /** Lets go of what this avatar owns for good (an NPC despawned): what it wears and holds, its clips, and its own
     *  materials (instantiate's ownMaterials copies; the GLB's geometry and textures stay cached for the next one). */
    dispose() {
      ready.then(() => {
        for (const key of Object.keys(st.hung)) unhang(key);
        for (const slot of Object.keys(st.items)) detach(slot);
        pet.drop();
        st.mixer?.stopAllAction();
        st.mixer = null;
        st.model?.traverse((o) => {
          if (o.isMesh) for (const m of [o.material].flat()) m?.dispose?.();
        });
        root.parent?.remove(root);
      });
    },
    get model() {
      return st.model;
    },
    /** Its pet (pets/companion.js): .on, .attack(aim, onHit), .seed, .at(out); a pet's idle acts follow its seed. */
    get pet() {
      return pet.api;
    },
    setPetSeed(n) {
      pet.api.seed = n;
    },
    /** Its pet taken out of the world for good (the avatar is going: another player left). */
    dropPet() {
      pet.drop();
    },
    get procedural() {
      return st.procedural;
    },
    /** The colours last tinted ({ primary, secondary, accent }, or null): its aura's (aura.js). */
    get tints() {
      return st.tints ?? null;
    },
    setMotion(o) {
      Object.assign(st.motion, o);
    },
    /** The motion state, to write in place each frame (speed, run, grounded, vy, turn, pound, fly, float, climb, boost). */
    get motion() {
      return st.motion;
    },
    squash(amount) {
      st.squashV += amount * 9;
    },
    flip() {
      st.spin = 1;
    },
    /** A fight's move (combat/): o { windup, dur (s, the sweep), hand ("L" for a cast from the off hand) }. */
    fight(kind, o = {}) {
      const windup = kind === "roll" || kind === "hurt" || kind === "cast" ? 0 : o.windup ?? 0.08;
      const dur = o.dur ?? (kind === "roll" ? 0.42 : kind === "hurt" ? 0.3 : kind === "cast" ? 0.34 : 0.16);
      const total = windup + dur + (FIGHT_ARC[kind] ? 0.18 : 0);
      const name = FIGHT_CLIP[kind], clip = !st.procedural && name && st.actions[name] ? name : null;
      st.fight = { kind, t: 0, windup, dur, total, hand: o.hand ?? "R", clip, style: styleIn(o.hand ?? "R") };
      if (st.use) endUse();
      if (clip) gesture(clip, total);
    },
    /** The piece in a hand ("R" | "L") used: its move (held.js); null when that hand holds nothing. */
    use(hand = "R") {
      if (st.fight || st.down) return null;
      return startUse(hand);
    },
    /** What a hand holds: { kind (held.js KIND key), typeId, two } or null. */
    holding(hand = "R") {
      const got = pieceIn(hand);
      if (!got) return null;
      const k = got[1].kind;
      return { kind: k ? Object.keys(KIND).find((n) => KIND[n] === k) : null, typeId: got[1].typeId ?? null, two: Boolean(k?.two), key: got[0] };
    },
    /**
     * What shows in each hand, copied for a hand of your own (VR: vr/session.js): { R, L }, each a group whose -z is the
     * way the piece points out of the fist, or null.
     */
    heldPieces() {
      const out = { R: null, L: null };
      for (const hand of ["R", "L"]) {
        const h = pieceIn(hand)?.[1];
        if (!h || h.slot !== (hand === "L" ? "handL" : "hand")) continue;
        h.holder.updateWorldMatrix(true, true);
        const g = new THREE.Group(), c = h.obj.clone(true);
        c.matrix.copy(h.holder.matrixWorld).invert().multiply(h.obj.matrixWorld).decompose(c.position, c.quaternion, c.scale);
        c.visible = true;
        g.scale.setScalar(h.holder.getWorldScale(new THREE.Vector3()).x * 0.8);
        g.rotation.x = -Math.PI / 2;
        out[hand] = g.add(c);
      }
      return out;
    },
    /** Something shows in a hand (no allocation: read every frame), and a count that changes with what's held. */
    get holdsAny() {
      return st.holdsAny;
    },
    get handsN() {
      return st.handsN;
    },
    /** How far into its move the piece in use is (s), and when it lands (s): for photos and tests. */
    usePeak: () => st.use?.M.peak ?? 0,
    get using() {
      return st.use ? { move: st.use.move, t: st.use.t } : null;
    },
    /** Combat's own weapons (fight/fightL) in hand: the wardrobe pieces in those hands step aside meanwhile. */
    setWielding(on) {
      st.wielding = Boolean(on);
      hands();
    },
    /** The guard up (held) or down. */
    guarding(on) {
      st.guard = Boolean(on);
    },
    isGuarding: () => st.guard,
    /** A held swing charging: 0 none, up to 1 full. */
    charging(lv) {
      st.chargeLv = lv;
    },
    /** Lying down (fainted) or back up. */
    downed(on) {
      st.down = Boolean(on);
      if (on) st.fight = null;
    },
    /** A dodge's barrel roll to the right (side 1) or the left (-1). */
    dodge(side) {
      st.dodge = 1;
      st.dodgeSide = side < 0 ? -1 : 1;
    },
    play,
    gesture,
    setTints,
    setFace,
    attachItem,
    detach,
    hang,
    hangObject,
    unhang,
    setBackPush,
    setFits,
    /** What hang() put on, by key. */
    get hung() {
      return st.hung;
    },
    /** Of what hang() put on, the parts that went onto the Sendling's own limbs (a trouser leg, a shoe, a greave), by key. */
    get hungParts() {
      return st.hungParts;
    },
    /** A Sendling wearable owns this attachment, so a season look will not replace it. */
    hold(slot, on) {
      if (on) st.held.add(slot);
      else st.held.delete(slot);
    },
    held(slot) {
      return st.held.has(slot);
    },
    /** A group at the feet that turns with the body but not its crouch (ski/gear.js puts the skis in it). */
    get skiRig() {
      if (!st.skiRig) {
        st.skiRig = new THREE.Group();
        st.skiRig.name = "skiRig";
        st.skiRig.visible = false;
        body.add(st.skiRig);
      }
      return st.skiRig;
    },
    /** The legs (a Sendling's; Sendy has none): each its side (−1 the left, 1 the right), node and turn at rest. */
    get legs() {
      return [[-1, "Leg_L"], [1, "Leg_R"]].filter(([, k]) => st.rig[k]).map(([side, key]) => ({ side, key, node: st.rig[key], rest: st.base[key].quat }));
    },
    /** What each ski does under its foot while skiing: { L, R }, each { pitch, yaw, roll } (skiLegs). */
    get skiFeet() {
      return feet;
    },
    /** fn(motion, dt) at the end of every update, once the limbs are posed (ski/gear.js's ankles). Returns its off. */
    /** A gun in hand (Send Royale): k how much the arms are the gun's (0 lets go), raise 0 at the ready … 1 aimed, pitch the look's (up negative), two: both hands on it. */
    aimArms(k, raise = 1, pitch = 0, two = true) {
      st.aim = k > 0 ? { k: Math.min(1, k), raise: Math.max(0, Math.min(1, raise)), pitch, two } : null;
    },
    onPosed(fn) {
      st.posed.add(fn);
      return () => st.posed.delete(fn);
    },
    /** Attachment empties by slot (head, face, back, hand, handL, body, pet, backdrop). */
    get attach() {
      return st.attach;
    },
    update,
    setBlob(on) {
      blob.visible = on;
    },
    /** How big the flame is now (1: at rest; flight makes it 1.3 to 3.6, nitro up to about 5). */
    get thrust() {
      return st.thrust;
    },
    /** The flame's world position (thrust particles leave from it); out is a Vector3. */
    flameAt(out) {
      const f = st.rig.Flame;
      if (f) return f.getWorldPosition(out);
      return out.copy(root.position).setY(root.position.y + 0.4);
    },
  };
}

const BRAND = [PAL.acid, PAL.gold, PAL.diamond, PAL.orange, PAL.pink, PAL.cream];
/** The wardrobe's slots (sendlings/data.js SLOT_KEYS) as the loop a piece worn there plays (hung under "w<slot>"). */
const WORN_AS = ["body", "face", "eyes", "head", "handL", "hand", "back", null, "pet", null]; // (slot 9, the Vehicle wrap, skins the ride)
const { sin, abs, max } = Math;
/**
 * Every worn piece's little idle loop, by where it's worn: (t, out) fills out = [x, y, z, rx, ry, rz, scale, across] as an
 * offset from how it was put on (glTF axes: y up, z the Sendling's front; `across` scales x and z only). Each only ever moves a piece away from the
 * body or turns it about its own upright axis, never into the Sendling (the wearables audit measures every piece at
 * these extremes against the body). Pieces with their own Idle clip play that.
 */
const WIGGLE = {
  head: (t, o) => ((o[4] = 0.06 * sin(t * 1.6)), (o[1] = 0.012 * abs(sin(t * 2.2)))), // a twist and a hop off the head
  face: (t, o) => (o[2] = 0.004 * (0.5 + 0.5 * sin(t * 3))), // a breath forward, off the face
  eyes: (t, o) => (o[2] = 0.006 * max(0, sin(t * 2.5)) ** 6), // a twinkle: a quick pop forward
  hand: (t, o) => (o[4] = 0.08 * sin(t * 2)), // a twirl about the grip
  handL: (t, o) => (o[4] = -0.08 * sin(t * 2)),
  back: (t, o) => ((o[2] = -0.008 * (0.5 + 0.5 * sin(t * 3.2))), (o[1] = 0.006 * (0.5 + 0.5 * sin(t * 3.2)))), // out and up off the back
  body: (t, o) => (o[7] = 1 + 0.015 * (0.5 + 0.5 * sin(t * 2))), // breathing out round the waist (never in, never down)
  pet: (t, o) => ((o[1] = 0.12 * abs(sin(t * 3))), (o[4] = 0.15 * sin(t * 1.3))), // a hop and a look round
  backdrop: (t, o) => ((o[1] = 0.04 * (0.5 + 0.5 * sin(t * 1.2))), (o[4] = 0.1 * sin(t * 0.6))), // a float (above the ground)
};

/** A wearable's tint, kept inside the Send palette (lime, gold, diamond, orange, pink, cream). */
function brandOf(key) {
  let n = 0;
  for (const c of String(key)) n += c.charCodeAt(0);
  return BRAND[n % BRAND.length];
}

/** A stand-in for an item whose GLB isn't built yet: a simple shape that says the slot. */
function standinItem(slot, key) {
  const g = new THREE.Group();
  const col = brandOf(key);
  if (slot === "head") {
    const hat = new THREE.Mesh(paint(new THREE.ConeGeometry(0.45, 0.9, 16).translate(0, 0.45, 0), col), toy(undefined, { vertexColors: true, rim: PAL.cream }));
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8).translate(0, 0.92, 0), neon(PAL.acid, 2));
    g.add(hat, pom);
  } else if (slot === "face") {
    for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 18).rotateX(Math.PI / 2).translate(s * 0.34, 0, 0.05), toy(PAL.ink, { rough: 0.1, rim: PAL.gold })));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06).translate(0, 0.05, 0.05), toy(PAL.ink, { rim: PAL.gold })));
  } else if (slot === "back" || slot === "body") {
    g.add(new THREE.Mesh(paint(new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(0, 0, slot === "body" ? 0.1 : -0.25), col), toy(undefined, { vertexColors: true, rim: PAL.cream })));
  } else if (slot === "eyes") {
    for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8).translate(s * 0.16, 0, 0.05), neon(PAL.acid, 1.4)));
  } else if (slot === "hand" || slot === "handLeft" || slot === "handRight") {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.1), toy(PAL.gold, { rim: PAL.cream })));
  } else if (slot === "pet") {
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), toy(PAL.acid, { rim: PAL.gold })));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6).translate(0.16, 0.16, 0.1), toy(PAL.cream)));
  } else if (slot === "background") {
    g.add(new THREE.Mesh(new THREE.CircleGeometry(0.7, 20), neon(PAL.diamond, 0.55)));
  } else {
    g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.16), neon(col, 1.2)));
  }
  return g;
}

/** Without any model at all: a lime capsule with eyes (never seen unless every GLB failed). */
function fallbackBody() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.8, 6, 16).translate(0, 0.9, 0), toy(PAL.lime, { rim: PAL.acid })));
  for (const s of [-1, 1]) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8).translate(s * 0.2, 1.25, 0.45), toy("#ffffff")));
  return g;
}
