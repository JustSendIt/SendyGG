// Other beings in the world, by id: remote players, NPCs and creatures. Phase 2
// (multiplayer, NPC brains, Glitchlings) drives them through this registry;
// the engine draws them, interpolates their moves about 100 ms behind the
// newest snapshot, and keeps their nameplates and chat bubbles over them.
//
//   const e = meta.entities.add("p:42", { kind: "player", name: "@tess", sub: "#42 · Lv 3", colors, p: [x, y, z], ry });
//   e.push([x, y, z], ry, anim);     // a server snapshot (anim: 0 idle, 1 walk, 2 run, 3 jump, 4 fall, 5 emote, 6 fly, 7 float, 8 nitro on foot, 9 nitro flying, 10 treading water, 11 swimming, 12 under water, 13 skiing, 14 ski air, 15 ski crash, 16 chairlift, 17 jet ski, 18–21 the same four on a snowboard, 22 in a Sky Gondola, 23 a jet ski in the air, 24–29 its tricks, 30 its nitro, 31–39 the same on a snowmobile, 40–49 a mountain bike (65 its nitro), 50–60 a motorbike, 61–64 nitro on skis or a board, 66–69 a car, 70–79 a fight: 70 71 the combo's light swings, 72 its heavy, 73 a charged spin, 74 an aerial cut, 75 a cast, 76 the guard up, 77 a roll, 78 hurt, 79 down, 80–85 the Send Spire, 86–92 surfing)
//   e.push(p, ry, anim, at, made, true);  // …that a warp landed: they're there at once, with no flight over (social/players.js)
//   e.say("gm!", 5000);  e.emote("wave");  e.setName("@tess", "#42 · Lv 4");  e.setLoadout(loadout)
//   e.setColors(colors)  (the model and its far stand-in)  e.setFarColors(colors)  (the stand-in only: a Sendling's tint pack)
//   meta.entities.remove("p:42");
//
// Models: kind "player" uses the Sendling (avatar.js) in its colours; an NPC uses
// manifest.npcs[id] (`model: "ribbit"`), a creature manifest.creatures[id]; until those
// GLBs exist, a toy stand-in in a colour of its own.
//
// Distance: a player past LOD.far (30 m) from the camera is drawn as a baked, low-poly stand-in
// shared by every far player (lod.js: two draw calls for all of them), and is the full Sendling
// again under LOD.near (24 m). update() needs the camera for that; without one, everyone stays full.
import * as THREE from "three";
import { createAvatar } from "./avatar.js";
import { LOD, createCrowd, farPose, lodLevel, poseState } from "./lod.js";
import { fileUrl, getManifest, instantiate, loadGLB } from "./assets.js";
import { hash01 } from "./layout.js";
import { PAL, neon, toy } from "./mats.js";
import { JET_SEAT, jetskiModel } from "./jetski.js";
import { AIR_SHOWN } from "./air.js";
import { burn } from "./rocket.js";
import { SLED_SEAT, sledModel } from "./sled/model.js";
import { BIKE_SEAT, WHEEL, bikeModel } from "./bike/model.js";
import { MOTO_SEAT, motoModel } from "./moto/model.js";
import { carModel } from "./circuit/model.js";
import { CAR_SEAT, carById, CAR_ANIM } from "./circuit/cars.js";
import { FIGHT_KIND } from "./combat/core.js";
import { USE_ANIM } from "./held.js";
import { skateOf } from "./skate/anim.js";
import { remoteUse } from "./itemuse.js";
import { wrapVehicle } from "./wrap.js";
import { createLeanPose, windowOpen } from "./royale/leanpose.js";
import { LEAN, carDir, dirOf } from "./royale/lean.js";
import { pieceUrl } from "./combat/weapons.js";
/** Where a driver's position sits over their car's middle (circuit/cars.js: Send Racing's page has it too). */
export { CAR_SEAT };
import { ATV_SEAT, atvModel } from "./atv/model.js";

const DELAY = 100; // ms behind the newest snapshot
// a timed move (its sender's own moment: players.js) is drawn this far behind the slowest one lately took to arrive, a
// snapshot's gap (10 Hz) and a little more: the next always lands before it's needed, so nobody hitches between ticks
const TIMED = 120;
const AHEAD = 250; // ms a car may run on past its newest move, the way it was going (a late snapshot doesn't stop it)
const ANIM = ["Idle", "Walk", "Run", "Jump", "Fall"];

/**
 * A rider drawn turning in the air as their code says (air.js AIR_SHOWN: a flip or a roll one way or the other, a grab):
 * the turn goes on at a steady rate while the code lasts and eases back out after; a grab has them off the seat.
 */
function airShown(e, show, dt, rate) {
  e.flipA = show?.flip ? (e.flipA ?? 0) + show.flip * rate * dt : (e.flipA ?? 0) * Math.max(0, 1 - dt * 10);
  e.rollA = show?.roll ? (e.rollA ?? 0) + show.roll * rate * dt : (e.rollA ?? 0) * Math.max(0, 1 - dt * 10);
  e.grabK = (e.grabK ?? 0) + ((show?.grab ? 1 : 0) - (e.grabK ?? 0)) * Math.min(1, dt * 9);
}

/**
 * Leaning out of a car's window to shoot (Send Royale): e.aimOut is where they aim ([yaw, pitch]: the match's word), or null.
 * Out and back in the same arc and the same time as on their own screen; their gun (guns3d.js) follows e.lean.gun.
 */
const OUT = { d: {}, c: {} };
function leanOut(e, dt) {
  const L = (e.lean ??= { k: 0, glass: 0, idle: 0, yaw: e.aimOut[0], pitch: e.aimOut[1], pose: null, gun: null, seen: false });
  if (e.aimOut) {
    const d = e.aimOut[0] - L.yaw, f = Math.min(1, dt * 14);
    (L.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * f), (L.pitch += (e.aimOut[1] - L.pitch) * f);
  }
  L.k = Math.max(0, Math.min(1, L.k + (e.aimOut ? dt / LEAN.out : -dt / LEAN.back)));
  L.idle = L.k > 0 ? 0 : L.idle + dt;
  L.glass = Math.max(0, Math.min(1, L.glass + (L.idle < LEAN.up ? dt / LEAN.glass : -dt / 0.7)));
  windowOpen(e.ski, L.glass);
  if (!L.k && !L.glass) return letGo(e);
  if (!e.avatar) return;
  L.pose ??= createLeanPose(e.avatar);
  L.seen = L.pose.set(e.ski, L.k, carDir(dirOf([L.yaw, L.pitch], OUT.d), e.root.rotation.y, OUT.c));
  if (L.seen) L.pose.gun((L.gun ??= e.avatar.root.quaternion.clone()));
  else L.pose.off();
}
function letGo(e) {
  e.lean.pose?.off();
  if (e.avatar) e.avatar.root.position.set(0, 0, 0), e.avatar.root.rotation.set(0, 0, 0);
  if (e.ski?.userData.opening) windowOpen(e.ski, 0);
  e.lean = null;
}

export function createEntities({ scene, labels, bus }) {
  const all = new Map();
  const ext = { stream: null, skaters: null }; // the world's distance streamer (world.js sets it: stream.js); what draws the skaters' rides (skate/others.js)
  let crowd = null; // the far players' stand-ins (lod.js), made when the first player arrives
  const toCam = new THREE.Vector3();

  function standin(id, height) {
    const g = new THREE.Group();
    const hue = hash01(id);
    const col = new THREE.Color().setHSL(hue, 0.75, 0.58);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(height * 0.26, height * 0.42, 6, 18), toy(col.getStyle(), { rim: PAL.acid }));
    body.position.y = height * 0.5;
    body.castShadow = true;
    g.add(body);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(height * 0.075, 12, 10), toy("#ffffff", { rough: 0.15 }));
      eye.position.set(s * height * 0.1, height * 0.68, height * 0.22);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(height * 0.04, 10, 8), toy("#120a20", { rough: 0.1 }));
      pupil.position.set(s * height * 0.1, height * 0.68, height * 0.28);
      g.add(eye, pupil);
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(height * 0.2, 0.03, 6, 24).rotateX(Math.PI / 2), neon(col.getStyle(), 2));
    halo.position.y = height * 1.02;
    g.add(halo);
    return g;
  }

  function add(id, o = {}) {
    if (all.has(id)) remove(id);
    const kind = o.kind ?? "player";
    let holderSt = null; // (an NPC's or a creature's place in the distance streamer)
    const root = new THREE.Group();
    root.name = `entity-${id}`;
    const height = o.height ?? (kind === "creature" ? 0.8 : kind === "npc" ? 2.1 : 1.8);
    let avatar = null;
    if (kind === "player") {
      avatar = createAvatar({ colors: o.colors, shadows: false });
      root.add(avatar.root);
      crowd ??= createCrowd(scene);
    } else {
      const man = getManifest();
      const entry = kind === "npc" ? man.npcs?.[o.model ?? id] : man.creatures?.[o.model ?? id];
      const holder = new THREE.Group();
      holder.add(standin(id, height));
      root.add(holder);
      // the distance streamer (stream.js, when the world has one): the model in full within 60 m, one merged stand-in
      // (its rest pose, the same colours) to 240 m, nothing further; its animation stops while it isn't full
      const stream = ext.stream;
      if (stream) {
        const sw = stream.swap(holder);
        const show = (s) => sw(s === "lite" && !sw.lite ? "full" : s); // (a model with nothing to merge, skinned: stays full)
        const lite = () => {
          const l = stream.liteOf(holder, { cell: height * 0.03 });
          if (l) holder.add(l);
          sw.lite = l;
        };
        holderSt = stream.add({ id: `entity:${id}`, at: root.position, y: 40, near: 60, far: 240, lite, show });
        holderSt.swapped = () => {
          // a new model in the holder: the old stand-in goes, the new one is made when next wanted
          sw.lite?.removeFromParent();
          sw.lite?.traverse((o) => o.geometry?.dispose());
          sw.lite = null;
          holderSt.liteBuilt = false;
          if (holderSt.state) show(holderSt.state); // (the new model's meshes follow the state it's in)
        };
      }
      if (entry?.file)
        loadGLB(fileUrl(entry.file)).then((g) => {
          if (!g || !all.has(id)) return;
          holder.clear();
          const m = instantiate(g, { rim: PAL.acid });
          holder.add(m);
          e.st?.swapped();
          if (g.animations?.length) {
            const mixer = new THREE.AnimationMixer(m);
            const idle = g.animations.find((c) => c.name === "Idle");
            if (idle) mixer.clipAction(idle).play();
            e.mixer = mixer;
            e.clips = Object.fromEntries(g.animations.map((c) => [c.name, mixer.clipAction(c)]));
          }
        });
    }
    const p = o.p ?? [0, 0, 0];
    root.position.set(p[0], p[1], p[2]);
    root.rotation.y = o.ry ?? 0;
    scene.add(root);
    // nameplate and bubble
    const plate = document.createElement("div");
    plate.className = `meta-plate meta-plate-${kind}`;
    const nameEl = document.createElement("b");
    const subEl = document.createElement("small");
    // the Sendling's free-text name: a line of its own, isolated, so it can never pass for the badge or the Send ID
    const petEl = document.createElement("small");
    petEl.className = "meta-plate-pet";
    petEl.dir = "auto";
    petEl.hidden = true;
    plate.append(nameEl, subEl, petEl);
    let faceEl = null; // a player's SendRH.com picture over their name (setFace), made on first use
    const tag = labels.add({ anchor: root, el: plate, y: height + 0.55, far: kind === "npc" ? 45 : 35, priority: kind === "npc" ? 1 : 0 });
    const bubble = document.createElement("div");
    bubble.className = `meta-bubble meta-bubble-${kind}`;
    const btag = labels.add({ anchor: root, el: bubble, y: height + 1.3, far: 40, priority: 2, inside: true });
    bubble.hidden = true;
    const e = {
      id,
      kind,
      root,
      avatar,
      st: holderSt,
      snaps: [],
      bubbleUntil: 0,
      mixer: null,
      clips: null,
      // level of detail (players): 0 the full model, 1 the far stand-in; its pose, tints and the hidden model's tick
      lod: 0,
      pose: poseState(),
      colors: o.colors ?? null,
      tint: null,
      lodDt: 0,
      push(pp, ry, anim = 0, at = performance.now(), made = null, cut = false) {
        const timed = Number.isFinite(made);
        if (cut) (this.snaps.length = 0), (this.cut = true); // (a warp: what came before it is somewhere else)
        if (timed !== Boolean(this.timed)) (this.timed = timed), (this.snaps.length = 0), (this.lag = null); // (one clock or the other)
        if (timed) {
          // how long its moves take to reach this page: straight up to a slower one, slowly back down
          const lag = at - made;
          this.lag = this.lag === null || lag > this.lag ? lag : this.lag + (lag - this.lag) * 0.03;
          at = made;
        }
        const last = this.snaps.at(-1);
        if (last && at <= last.at) at = last.at + 1;
        this.snaps.push({ at, x: pp[0], y: pp[1], z: pp[2], ry, anim });
        if (this.snaps.length > 12) this.snaps.shift();
      },
      say(text, ms = 6000) {
        bubble.textContent = text;
        bubble.hidden = false;
        btag.force = true;
        this.bubbleUntil = performance.now() + ms;
      },
      emote(name) {
        const clip = name[0].toUpperCase() + name.slice(1);
        if (avatar) avatar.gesture(clip === "Gm" || clip === "Wagmi" ? "Cheer" : clip);
        else if (this.clips?.[clip]) this.clips[clip].reset().play();
        bus.emit("entityEmote", { id, emote: name });
      },
      setName(name, sub = "", pet = "") {
        nameEl.textContent = name ?? "";
        subEl.textContent = sub ?? "";
        subEl.hidden = !sub;
        petEl.textContent = pet ?? "";
        petEl.hidden = !pet;
      },
      /** A player's SendRH.com picture over their name (players.js: an address the game serves), or none. */
      setFace(src = null) {
        if (!src && !faceEl) return;
        if (!faceEl) {
          faceEl = document.createElement("img");
          faceEl.className = "meta-plate-face";
          faceEl.alt = "";
          faceEl.decoding = "async";
          faceEl.addEventListener("error", () => (faceEl.hidden = true));
          plate.prepend(faceEl);
        }
        if (src && faceEl.getAttribute("src") !== src) faceEl.src = src;
        faceEl.hidden = !src;
      },
      setLoadout(loadout = {}) {
        if (!avatar) return;
        for (const slot of ["head", "face", "back"]) loadout[slot] ? avatar.attachItem(slot, loadout[slot]) : avatar.detach(slot);
      },
      setColors(c) {
        avatar?.setTints(c);
        this.colors = c ?? null;
        this.tint = null; // the stand-in's tints, worked out again when next drawn
      },
      /** The colours of its far stand-in only (lod.js), when its full model was tinted another way: a Sendling's tint pack (players.js). */
      setFarColors(c) {
        this.colors = c ?? null;
        this.tint = null;
      },
      remove: () => remove(id),
      _tags: [tag, btag],
    };
    e.setName(o.name ?? id, o.sub ?? "");
    if (o.loadout) e.setLoadout(o.loadout);
    all.set(id, e);
    bus.emit("entityAdd", { id, kind });
    return e;
  }

  function remove(id) {
    const e = all.get(id);
    if (!e) return;
    e.root.parent?.remove(e.root);
    e.avatar?.dropPet?.(); // (their pet, out in the world on its own: pets/companion.js)
    e.st?.remove();
    e.skate?.dispose(); // (their board, BMX or scooter: skate/others.js)
    for (const t of e._tags) t.remove();
    all.delete(id);
    bus.emit("entityRemove", { id });
  }

  /** Every frame: snapshots to poses, and (with the camera) each player's level of detail. */
  function update(dt, t, reduced = false, camera = null) {
    const clock = performance.now();
    const lodOn = Boolean(camera && crowd?.on);
    if (lodOn) crowd.begin(camera);
    for (const e of all.values()) {
      const s = e.snaps;
      if (s.length) {
        // how far behind: a timed one's own lag eased in (a sudden change would speed them up or slow them down)
        const want = e.timed ? e.lag + TIMED : DELAY;
        e.delay = e.delay === undefined ? want : e.delay + (want - e.delay) * Math.min(1, dt * (want > e.delay ? 3 : 0.5));
        const now = clock - e.delay;
        if (e.cut) (e.cut = false), e.root.position.set(s[0].x, s[0].y, s[0].z), (e.root.rotation.y = s[0].ry), (e.vy = e.turn = 0); // (there, and not at the speed of the way over)
        // the two snapshots around `now`, or hold the newest (a car runs on a moment, the way it was going)
        let a = s[0], b = s[s.length - 1];
        for (let i = 0; i < s.length - 1; i++)
          if (s[i].at <= now && s[i + 1].at >= now) {
            a = s[i];
            b = s[i + 1];
            break;
          }
        const run = now > b.at && s.length > 1 && b.anim >= CAR_ANIM.drive && b.anim <= CAR_ANIM.drift;
        if (run) a = s[s.length - 2];
        const k = b.at > a.at ? Math.max(0, Math.min(run ? 1 + AHEAD / (b.at - a.at) : 1, (now - a.at) / (b.at - a.at))) : 1;
        // how fast they're seen to move (a vehicle they ride is solid to yours: bump.js)
        const sec = (b.at - a.at) / 1000;
        e.vx = sec > 0 ? (b.x - a.x) / sec : 0;
        e.vz = sec > 0 ? (b.z - a.z) / sec : 0;
        const px = e.root.position.x, py = e.root.position.y, pz = e.root.position.z, pry = e.root.rotation.y;
        e.root.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        // hidden in a big bush (trees.js hideAt): their name goes with them (the leaves hide the rest)
        if (e.kind === "player" && hideAt) {
          const hid = Boolean(hideAt(e.root.position.x, e.root.position.y, e.root.position.z, e.hid ? 0.3 : 0));
          if (hid !== Boolean(e.hid)) (e.hid = hid), (e._tags[0].el.hidden = hid);
        }
        let d = b.ry - a.ry;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        e.root.rotation.y = a.ry + d * k;
        const speed = Math.hypot(e.root.position.x - px, e.root.position.z - pz) / Math.max(dt, 1e-3);
        const anim = b.anim ?? 0;
        if (e.avatar) {
          const mo = e.avatar.motion;
          // flight and floating: the climb, the bank and a gentle sink come from how the snapshots move;
          // nitro (8 on foot, 9 flying) burns the flame hot (on foot, airborne when it's rising or falling)
          const nitro = anim === 8 || anim === 9, fly = anim === 6 || anim === 9, float = anim === 7, step = Math.max(dt, 1e-3);
          let dr = e.root.rotation.y - pry;
          dr = Math.atan2(Math.sin(dr), Math.cos(dr));
          e.vy = (e.vy ?? 0) + ((e.root.position.y - py) / step - (e.vy ?? 0)) * Math.min(1, dt * 8);
          e.turn = (e.turn ?? 0) + (dr / step - (e.turn ?? 0)) * Math.min(1, dt * 6);
          mo.speed = anim === 2 || anim === 8 ? Math.max(speed, 7) : anim === 1 ? Math.max(speed, 3) : speed;
          mo.grounded = anim === 8 ? Math.abs(e.vy) < 1.5 : anim !== 3 && anim !== 4 && !fly && !float;
          mo.vy = anim === 3 ? 4 : anim === 4 ? -4 : fly || float || anim === 8 ? e.vy : 0;
          mo.turn = fly ? e.turn : 0;
          mo.fly = fly;
          mo.float = float;
          mo.nitro = nitro;
          mo.sink = anim === 6 && e.vy < -0.6 && e.vy > -3 && speed < 1;
          mo.climb = fly && !mo.sink ? (e.vy > 1.5 ? 1 : e.vy < -1.5 ? -1 : 0) : 0;
          mo.boost = fly && speed > 15;
          // swimming (10 treading water, 11 at the surface, 12 under): avatar.js draws the strokes from motion.swim
          mo.swim = anim >= 10 && anim <= 12 ? anim - 9 : 0;
          // surfing (86–92, surf/index.js SURF_ANIM): stood on the board (86 riding, 88 in the air, 89 in the barrel, 90
          // spinning, 91 a floater), lying on it paddling (87), tumbling in a wipeout (92); surf/index.js puts the board under them
          e.anim = anim;
          const surfC = (anim >= 86 && anim <= 92) || anim === 104 ? anim : 0; // (104: riding on nitro, the board's rocket lit)
          if (surfC === 87) mo.swim = 2;
          // a fight (70–79, combat/core.js FIGHT_ANIM): each new code plays its move once (their arm sweeps the swing,
          // a sword in hand the first time they fight); the guard and lying down last while the code does
          const fk = FIGHT_KIND[anim];
          if (anim !== e.fightCode) {
            const was = FIGHT_KIND[e.fightCode];
            e.fightCode = anim;
            if (was === "guard" || fk === "guard") e.avatar.guarding?.(fk === "guard");
            if (was === "down" || fk === "down") e.avatar.downed?.(fk === "down");
            if (fk && fk !== "guard" && fk !== "down") {
              e.avatar.fight?.(fk);
              // (a sword for one who fights empty-handed; what they hold is their weapon otherwise)
              if (!e.armed && fk !== "roll" && fk !== "hurt" && !e.avatar.holdsAny) (e.armed = true), e.avatar.hang("fight", "hand", pieceUrl("iron_sword"));
            }
            // using what's in a hand (105 the right, 106 the left: held.js USE_ANIM): their move and its effect
            if (anim === USE_ANIM.R || anim === USE_ANIM.L) remoteUse(e.avatar, anim === USE_ANIM.L ? "L" : "R", e.root);
          }
          // skiing (13 on the snow, 14 in the air, 15 a crash, 16 on a chairlift) or snowboarding (18–21 the same, sideways
          // on the board): avatar.js crouches, tumbles or sits; no walk cycle
          // (61–64: on nitro, the rocket pack on their back lit: 61 skis on the snow, 62 in the air, 63–64 on a board)
          const skiLit = anim >= 61 && anim <= 64;
          // on a skateboard, a BMX or a scooter (107–143, skate/anim.js): stood sideways on it, in the air or tumbling off;
          // skate/others.js draws their ride under them, and stands them up on a BMX or a scooter
          const skC = skateOf(anim);
          mo.board = (anim >= 18 && anim <= 21) || anim === 63 || anim === 64 || (surfC > 0 && surfC !== 87) || Boolean(skC);
          mo.cabin = anim === 22; // sat in a Sky Gondola's cabin (ski/index.js draws the cabin round them)
          mo.ski = anim >= 13 && anim <= 16 ? anim - 12 : anim >= 18 && anim <= 21 ? anim - 17 : skiLit ? 2 - (anim % 2) : mo.cabin ? 4 : surfC && surfC !== 87 ? (surfC === 88 || surfC === 90 ? 2 : surfC === 92 ? 3 : 1) : skC ? (skC.air ? 2 : skC.pose === "bail" ? 3 : 1) : 0;
          mo.skiNitro = skiLit ? 1 : 0;
          if (mo.ski) (mo.grounded = mo.ski !== 2), (mo.vy = mo.ski === 2 ? e.vy : 0), (mo.skiTuck = Math.min(1, Math.max(0, (speed - 14) / 12))), (mo.skiEdge = Math.max(-1, Math.min(1, -e.turn * 0.4))), (mo.skiPush = mo.ski === 1 && speed > 0.4 && speed < 6.5 ? 1 : 0), (mo.speed = 0); // (slow on the snow: skating, a step at a time)
          if (mo.swim) (mo.grounded = mo.fly = mo.float = mo.nitro = false), (mo.vy = e.vy), (mo.swimPitch = Math.max(-0.6, Math.min(0.7, -e.vy * 0.14)));
          // on a Send Jet Ski (17 on the water, 23 in the air, 24 + n doing trick n, 30 on nitro) or a Send Snowmobile (31
          // riding, 32 in the air, 33 on nitro, 34 + n trick n): sat on it, the vehicle under them turned with the way
          // they move (nose up rising and down falling, banked into a turn), a trick played from its start, the rockets
          // lit on nitro
          const kind = anim === 17 || (anim >= 23 && anim <= 30) ? "jet" : anim >= 31 && anim <= 39 ? "sled" : (anim >= 40 && anim <= 49) || anim === 65 ? "bike" : anim >= 50 && anim <= 60 ? "moto" : anim >= 93 && anim <= 103 ? "atv" : anim >= CAR_ANIM.drive && anim <= CAR_ANIM.drift ? "car" : null;
          e.inCar = kind === "car";
          if (e.lean && !e.inCar) letGo(e);
          if (kind === "car") {
            // driving a Send Sky Circuit car (66 driving, 67 on nitro, 68 in the air, 69 sliding): the car they chose
            // (their card's `car`) under them, sat in it out of sight; its body leaning out of a corner and nodding
            // with the climb, the wheels going round and the fronts turned into the corner, the rockets lit on nitro
            (mo.speed = 0), (mo.grounded = true), (mo.fly = mo.float = mo.nitro = false), (mo.vy = 0), (mo.swim = 0), (mo.ski = 0), (mo.jet = 0);
            const id = carById(e.car?.id)?.id ?? "driftline", key = `${id}|${e.car?.paint ?? ""}|${JSON.stringify(e.car?.mods ?? null)}`;
            if (e.ski && (e.skiKind !== "car" || e.carKey !== key)) e.ski = (e.ski.parent?.remove(e.ski), null);
            if (!e.ski) {
              e.ski = carModel(id, e.car?.paint ?? null, e.car?.mods ?? null); // (in their Pit Stop mods)
              e.skiKind = "car";
              e.carKey = key;
              e.ski.position.set(0, -CAR_SEAT.y, 0);
              e.root.add(e.ski);
            }
            const ud = e.ski.userData, spec = ud.spec;
            const pitch = Math.max(-0.25, Math.min(0.25, Math.atan2(e.vy, Math.max(speed, 4)))), roll = Math.max(-0.06, Math.min(0.06, e.turn * speed * 0.004));
            e.jetPitch = (e.jetPitch ?? 0) + (pitch - (e.jetPitch ?? 0)) * Math.min(1, dt * 6);
            e.jetRoll = (e.jetRoll ?? 0) + (roll - (e.jetRoll ?? 0)) * Math.min(1, dt * 5);
            e.ski.rotation.set(anim === CAR_ANIM.air ? -e.jetPitch : 0, 0, 0);
            if (ud.body) ud.body.rotation.set(-e.jetPitch * 0.15, 0, e.jetRoll);
            const turnIn = Math.max(-0.45, Math.min(0.45, e.turn * 0.5)) * (anim === CAR_ANIM.drift ? -1.4 : 1);
            for (const k of ud.steer ?? []) if (k) k.rotation.y = turnIn;
            (ud.wheels ?? []).forEach((w, j) => w && (w.rotation.x += (speed / spec.look.rimR[j < 2 ? 0 : 1]) * dt));
            const nitro = anim === CAR_ANIM.nitro;
            if (nitro || e.ski.lit) (burn(e.ski, nitro ? 1 : 0, t, reduced), (e.ski.lit = nitro));
            if (e.aimOut || e.lean) leanOut(e, dt);
          } else if (kind === "bike" || kind === "moto" || kind === "atv") {
            // on a Send Mountain Bike (40 riding, 41 in the air, 42 a crash, 43 + n BMX trick n, 49 flipping; 65 on
            // nitro, its rocket lit) or a Send Motocross bike (50–59, the same with its own tricks; 60 on nitro): stood on
            // its pedals (or pegs), the bike pitched with the way they move and leant into a turn; what they're turning in
            // the air shown turning (base + 3 + air.js airShow: a roll, a flip, a grab; their heading carries a spin),
            // the wheels (and a bike's cranks) going round with the speed. A Send ATV (93–103, as the motorbike's:
            // atv/index.js) the same, sat astride on the ground, its body rolling out of a turn
            (mo.speed = 0), (mo.grounded = true), (mo.fly = mo.float = mo.nitro = false), (mo.vy = 0), (mo.swim = 0), (mo.ski = 0);
            const moto = kind === "moto", atv = kind === "atv", base = atv ? 93 : moto ? 50 : 40, seat = atv ? ATV_SEAT : moto ? MOTO_SEAT : BIKE_SEAT;
            const nitro = anim === (atv ? 103 : moto ? 60 : 65), show = anim === base + 9 ? AIR_SHOWN[1] : AIR_SHOWN[anim - base - 3] ?? null, crash = anim === base + 2;
            const air = anim === base + 1 || (anim >= base + 3 && anim <= base + 9) || (nitro && Math.abs(e.vy) > 1.5);
            airShown(e, show, dt, atv ? 3.8 : moto ? 4.2 : 5.4);
            const pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(e.vy, Math.max(speed, 2)))), roll = crash ? 1.3 : atv ? Math.max(-0.1, Math.min(0.1, e.turn * speed * 0.01)) : Math.max(-0.7, Math.min(0.7, -e.turn * speed * 0.06));
            e.jetPitch = (e.jetPitch ?? 0) + (pitch - (e.jetPitch ?? 0)) * Math.min(1, dt * 6);
            e.jetRoll = (e.jetRoll ?? 0) + (roll - (e.jetRoll ?? 0)) * Math.min(1, dt * 5);
            Object.assign(mo, { jet: air ? 2 : 1, jetSeat: seat, jetStand: atv && !air ? 0 : 1, jetPitch: e.jetPitch + e.flipA, jetRoll: e.jetRoll + e.rollA, jetYaw: 0, jetPose: e.grabK > 0.02 ? "superman" : null, jetPoseK: e.grabK, jetLean: 0.25 + Math.min(1, speed / 20) * 0.15, jetSteer: Math.max(-1, Math.min(1, -e.turn * 0.5)) });
            if (e.ski && e.skiKind !== kind) e.ski = (e.ski.parent?.remove(e.ski), null);
            if (!e.ski) {
              const tint = Math.floor(hash01(String(e.id), 5) * 4);
              const number = 1 + Math.floor(hash01(String(e.id), 9) * 99);
              e.ski = atv ? atvModel(tint, number) : moto ? motoModel(tint, number) : bikeModel(tint);
              e.skiKind = kind;
              e.ski.rotation.order = "YXZ";
              e.ski.position.set(0, -seat.y, -seat.z);
              e.root.add(e.ski);
            }
            e.ski.rotation.set(-mo.jetPitch, 0, mo.jetRoll);
            const ud = e.ski.userData;
            if (ud.front) ud.front.rotation.y = mo.jetSteer * 0.4;
            for (const kn of ud.knuckles ?? []) if (kn) kn.rotation.y = mo.jetSteer * 0.35;
            (ud.wheels ?? []).forEach((w, j) => w && (w.rotation.x += (speed / (ud.radii?.[j] ?? WHEEL.r)) * dt));
            if (ud.cranks && !air) ud.cranks.rotation.x += speed * dt * 0.8;
            if (nitro || e.ski.lit) (burn(e.ski, nitro ? 1 : 0, t, reduced), (e.ski.lit = nitro));
          } else if (kind) {
            (mo.speed = 0), (mo.grounded = true), (mo.fly = mo.float = mo.nitro = false), (mo.vy = 0), (mo.swim = 0), (mo.ski = 0);
            const base = kind === "jet" ? 24 : 34, nitro = anim === (kind === "jet" ? 30 : 33);
            const show = anim >= base ? AIR_SHOWN[anim - base] ?? null : null; // (what they're turning in the air: air.js airShow)
            const air = show != null || anim === 23 || anim === 32 || (nitro && Math.abs(e.vy) > 1.5);
            airShown(e, show, dt, 4.4);
            // the nose: in the air (or a sled on the snow, following its slope) the way it moves; a jet ski's bow rise
            const pitch = air || kind === "sled" ? Math.max(-0.6, Math.min(0.6, Math.atan2(e.vy, Math.max(speed, 2)))) : Math.min(0.06, speed * 0.003);
            const roll = air ? 0 : Math.max(-0.6, Math.min(0.6, -e.turn * speed * (kind === "jet" ? 0.055 : -0.02)));
            e.jetPitch = (e.jetPitch ?? 0) + (pitch - (e.jetPitch ?? 0)) * Math.min(1, dt * 6);
            e.jetRoll = (e.jetRoll ?? 0) + (roll - (e.jetRoll ?? 0)) * Math.min(1, dt * 5);
            const seat = kind === "jet" ? JET_SEAT : SLED_SEAT;
            Object.assign(mo, { jet: air ? 2 : 1, jetSeat: seat, jetPitch: e.jetPitch + e.flipA, jetRoll: e.jetRoll + e.rollA, jetYaw: 0, jetPose: e.grabK > 0.02 ? "superman" : null, jetPoseK: e.grabK, jetLean: Math.min(1, speed / 30) * 0.18, jetSteer: Math.max(-1, Math.min(1, -e.turn * 0.5)) });
            if (e.ski && e.skiKind !== kind) e.ski = (e.ski.parent?.remove(e.ski), null);
            if (!e.ski) {
              const tint = Math.floor(hash01(String(e.id), 5) * 4);
              e.ski = kind === "jet" ? jetskiModel(tint) : sledModel(tint);
              e.skiKind = kind;
              e.ski.rotation.order = "YXZ";
              e.ski.position.set(0, -seat.y, -seat.z); // the vehicle's middle, from the seat (their position)
              e.root.add(e.ski);
            }
            e.ski.rotation.set(-mo.jetPitch, mo.jetYaw, mo.jetRoll);
            if (e.ski.userData.bars) e.ski.userData.bars.rotation.y = -mo.jetSteer * 0.45;
            for (const ski of e.ski.userData.skis ?? []) if (ski) ski.rotation.y = -mo.jetSteer * 0.35;
            if (nitro || e.ski.lit) (burn(e.ski, nitro ? 1 : 0, t, reduced), (e.ski.lit = nitro));
          } else {
            mo.jet = 0;
            mo.jetSeat = null;
            mo.jetStand = 0;
            e.jetTrick = null;
            if (e.ski) e.ski = (e.ski.parent?.remove(e.ski), null);
          }
          if (skC || e.skate) ext.skaters?.(e, skC, { speed, dt, t, reduced });
          if (e.ski) wrapVehicle(e.ski, e.wrap ?? null); // (the Vehicle wrap their Sendling wears: wrap.js)
        }
        else if (e.clips && ANIM[anim] && e.clips[ANIM[anim]]) e.clips[ANIM[anim]].play();
      }
      if (e.avatar) {
        // full detail up close; past LOD.far the shared stand-in, until it's back under LOD.near (no flicker between)
        let lvl = 0;
        if (lodOn && e.root.visible) {
          toCam.copy(e.root.position);
          toCam.y += 0.9;
          lvl = lodLevel(e.lod, toCam.distanceTo(camera.position));
        }
        if (lvl !== e.lod) {
          e.lod = lvl;
          e.avatar.root.visible = lvl === 0 && (!e.inCar || Boolean(e.lean?.seen));
          if (lvl === 1) e.pose.thrust = e.avatar.thrust;
          else if (e.lodDt) (e.avatar.update(e.lodDt, t, reduced), (e.lodDt = 0)); // catch the hidden model up
        }
        if (lvl === 1) {
          farPose(e.pose, e.avatar.motion, dt, t, reduced);
          if (!e.inCar) crowd.put(e.root, (e.tint ??= crowd.tint(e.colors)), e.pose); // (a driver sits out of sight in the car)
          // the hidden full model ticks 4 times a second: its flame point (other players' jets) and gestures carry on
          e.lodDt += dt;
          if (e.lodDt >= LOD.tick) (e.avatar.update(e.lodDt, t, reduced), (e.lodDt = 0));
        } else e.avatar.update(dt, t, reduced);
        const sat = Boolean(e.inCar) && !e.lean?.seen;
        if (lvl === 0 && e.avatar.root.visible === sat) e.avatar.root.visible = !sat; // (in and out of a car up close, or out of its window)
      }
      if (e.mixer && (!e.st || e.st.full)) e.mixer.update(dt); // (a stand-in far off doesn't move its limbs)
      if (e.bubbleUntil && performance.now() > e.bubbleUntil) {
        e.bubbleUntil = 0;
        e._tags[1].el.hidden = true;
        e._tags[1].force = false;
      }
    }
    if (lodOn) crowd.end();
  }

  /** For the console and tests: how many players are at which level, and what the stand-in costs. */
  function lodStats() {
    let players = 0, far = 0;
    for (const e of all.values()) if (e.avatar) (players++, e.lod === 1 && far++);
    return { on: Boolean(crowd?.on), players, near: players - far, far, drawn: crowd?.stats.drawn ?? 0, tris: crowd?.stats.tris ?? null, far_m: LOD.far, near_m: LOD.near };
  }

  /**
   * The vehicles other riders are on (bump.js bodies: their screens move them, so `moves` is false): the jet ski or
   * snowmobile's middle under their seat, led by how far behind their own screen this one draws them (DELAY).
   */
  function vehicles() {
    const out = [], lead = DELAY / 1000;
    for (const e of all.values()) {
      if (!e.ski || !e.skiKind) continue;
      const seat = e.skiKind === "jet" ? JET_SEAT : e.skiKind === "bike" ? BIKE_SEAT : e.skiKind === "moto" ? MOTO_SEAT : e.skiKind === "atv" ? ATV_SEAT : e.skiKind === "car" ? CAR_SEAT : SLED_SEAT, p = e.root.position, ry = e.root.rotation.y, vx = e.vx ?? 0, vz = e.vz ?? 0;
      out.push({ kind: e.skiKind, moves: false, id: e.id, h: { x: p.x - Math.sin(ry) * seat.z + vx * lead, y: p.y - seat.y, z: p.z - Math.cos(ry) * seat.z + vz * lead, yaw: ry, vx, vz, r: 0 } });
    }
    return out;
  }

  let hideAt = null;
  return {
    add, remove, get: (id) => all.get(id), each: (fn) => all.forEach(fn), update, vehicles, lodStats, lod: LOD, get size() { return all.size; },
    /** The world's distance streamer (stream.js): NPCs and creatures added from now on are streamed. */
    set stream(s) {
      ext.stream = s;
    },
    /** What draws other skaters' boards, BMXs and scooters (skate/others.js createSkaters), or null once it's gone. */
    set skaters(fn) {
      if (!fn) for (const e of all.values()) if (e.skate) ext.skaters?.(e, null, {});
      ext.skaters = fn;
    },
    /** Where a player is hidden (trees.js hideAt(x, y, z, slack) → the bush, or null): their name hides there. */
    setHide(fn) {
      hideAt = fn;
    },
  };
}
