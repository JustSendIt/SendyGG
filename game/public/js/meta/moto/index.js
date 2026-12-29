// The Send Motocross bikes (UNIVERSE.md §4 "Motorbikes"): real 450 motocrossers (moto/model.js) parked only at the bike
// mountain, the same on every screen: a row of four beside the bike rack on Sendy's Shredlands' plaza. E climbs on.
// W opens the throttle (Shift pins it: from low down the front comes up), S brakes (and paddles it back at a
// standstill), A/D lean it into a turn, Space pops it off the suspension; in the air A/D spin it, W (gas) lifts its nose
// and S drops it (pressed fresh in the air: a backflip or a front flip), Z/X roll it and C grabs: the turning is yours,
// as on every vehicle (air.js), and nothing turns by itself. E again steps off
// (it's left on its side stand). Nitro (a double-tap of W, ⚡, RB) lights the rocket on its tail (rocket.js): 3 s of
// fire and a push of its own, the same gauge, flame and roar as the jet skis' and snowmobiles'. It rides everywhere
// there's ground: the dirt of the bike park, the islands' streets and the bridges between them, and (slowly,
// slithering) the snow; left alone far from home for 3 minutes, it's back on its row. It rides on the mountain bike's
// physics with an engine's numbers (moto/physics.js MOTO). Walls, trunks and posts stop it; into the sea's edge at
// speed and you're off into the water. Every vehicle is solid to every other (bump.js). Others see you on one through
// your animation code (50 riding, 51 in the air, 52 a crash, 53 + n what it's turning in the air (air.js airShow), 60 on nitro;
// entities.js draws motoModel() under you, its rocket lit on 60).
//
//   const motos = createMotos({ meta, M, R, groundAt, ui, stopSki, farOut });   (ski/index.js: meta.motos)
import * as THREE from "three";
import { bikeSpeeds, createBike, stepBike } from "../bike/physics.js";
import { MOTO } from "./physics.js";
import { airHint, airKeys, airShow } from "../air.js";
import { MOTO_SEAT, motoModel } from "./model.js";
import { holdLine } from "../edge.js";
import { burn, nitroStep } from "../rocket.js";
import { BUMP } from "../bump.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { WATER_Y } from "../waves.js";
import { createParked } from "../parked.js";
import { clamp } from "../../helpers.js";

export { MOTO_SEAT, motoModel };
/** The animation codes a rider sends (game/meta/world.mjs ANIMS): riding, in the air, a crash, trick n, flipping, nitro. */
export const MOTO_ANIM = { ride: 50, air: 51, crash: 52, trick: 53, flip: 59, nitro: 60 };
export const motoAnimOf = (h, boost = false) => (h.air && airShow(h) >= 0 ? MOTO_ANIM.trick + airShow(h) : boost ? MOTO_ANIM.nitro : h.air ? MOTO_ANIM.air : MOTO_ANIM.ride);
export const MOTOS = { park: 4, gap: 2.1, reach: 2.6, home: 180, stand: -0.16 }; // (stand: its roll parked, leant left onto it)

/** Where they're parked, the same on every screen: a row beside each summer area's bike rack (Sendy's Shredlands'). */
export function motoSpots({ M = null, groundAt = () => 0 }) {
  const spots = [];
  for (const A of M?.areas ?? []) {
    if (!A.spec?.summer || !A.spots?.hut) continue;
    const h = A.spots.hut, up = A.upRy ?? 0, ax = Math.cos(up), az = -Math.sin(up);
    for (let i = 0; i < MOTOS.park; i++) {
      const o = -(4.6 + i * MOTOS.gap), x = h.x + ax * o + Math.sin(up) * 7, z = h.z + az * o + Math.cos(up) * 7;
      spots.push({ x, z, y: groundAt(x, z), yaw: up, where: A.id });
    }
  }
  return spots;
}

/** spots: where its bikes stand, in place of the islands' and the bike park's (a World Kit world's own: kit/install.js). */
export function createMotos({ meta, M, R, groundAt, ui = null, stopSki = () => {}, farOut = () => false, firstTime = null, spots = null, free = () => true, waterY = WATER_Y }) {
  const { player, avatar, bus, interact, scene, colliders } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const group = new THREE.Group();
  group.name = "motos";
  scene.add(group);
  const [cx, cz] = M.center ?? [0, 0];
  // the ground it rides: from just over where it is (a curb's fine, a wall isn't), the islands, the bridges, the
  // mountains (ski/index.js's colliders.ground); what's under it there: tarmac in town, the park's dirt, snow
  let at = 0;
  const tmp = new THREE.Vector3();
  const under = (x, z) => colliders.ground(x, z, at + 0.3, 0.45);
  const env = {
    heightAt: (x, z) => Math.max(under(x, z), waterY - 3),
    surfaceAt: (x, z) => {
      if (!farOut(x, z)) return "road";
      if (M.summerAt(x, z)) {
        const t = M.trailAt(x, z);
        return t.trail && t.groomed > 0.5 ? (t.trail.rough ? "rough" : "trail") : "grass";
      }
      return M.sandAt(x, z) > 0.5 ? "grass" : M.onMountains(x, z) ? "snow" : "grass"; // (Sendy Beach's packed sand rides like grass)
    },
    blocked: (x, z) => {
      if (under(x, z) < waterY + 0.25) return "sea";
      if (farOut(x, z) && R.treeAt?.(x, z)) return "tree";
      tmp.set(x, at, z);
      return colliders.push(tmp, 0.3, at, at + 1.3) ? "wall" : false;
    },
  };
  const motos = (spots ?? motoSpots({ M, groundAt })).map((m, i) => {
    const root = motoModel(i, 11 + ((i * 37) % 89));
    root.rotation.order = "YXZ";
    group.add(root);
    const h = createBike({ x: m.x, y: m.y, z: m.z, yaw: m.yaw, spec: MOTO });
    h.rider = false;
    return { i, m, root, h, alone: 0, off: null, boost: false, fire: 0, lit: false };
  });
  // far off a merged stand-in, past that nothing (stream.js); the one you ride is always the real thing
  for (const k of motos) k.st = meta.stream?.object(k.root, { id: `moto:${k.i}`, share: `moto:${k.i % 4}`, at: k.root.position, near: 70, far: 300, cell: 0.05, pin: () => ride === k }) ?? null;
  const bodies = motos.map((k) => ({ kind: "moto", h: k.h, moves: true }));
  const offBumps = meta.bumps?.add(() => bodies) ?? null;

  let ride = null, told = false;
  const set = new THREE.Vector3();
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `moto:${k.i}`,
      at: () => k.root.position,
      radius: MOTOS.reach,
      verb: on ? "Step off" : "Ride",
      leave: on, // (riding: E is always this; what's here from the ride is F: interact.js)
      label: "Send Motocross bike",
      priority: on ? 6 : 0.35,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen && !s.ride),
      onInteract: () => (ride === k ? stepOff() : climbOn(k)),
    });
  }
  for (const k of motos) prompt(k);

  const mo = () => avatar?.motion ?? {};
  function climbOn(k) {
    if (ride || s.frozen || s.ride) return;
    stopSki();
    if (s.flying) (s.flying = s.boost = s.sinking = false), (s.climb = 0), bus.emit("flyStop", { landed: true, p: pos });
    s.floating = s.roof = false;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const h = k.h;
    at = h.y;
    const g = env.heightAt(h.x, h.z);
    Object.assign(h, { rider: true, crashed: false, air: false, y: g, gy: g, vy: 0 });
    s.ride = MOTO_ANIM.ride;
    prompt(k);
    place(k);
    pose(k);
    // the keys once per browser, as the skis do (Settings → Controls keeps every ride's keys)
    if (!told && (firstTime?.("motoTold") ?? true)) {
      ui?.flash?.(`🏍️ W throttle (Shift pins it: a wheelie) · S brake · A/D lean · Space pop · ${airHint} · W W (or ⚡) nitro: the rocket · E steps off`);
    }
    told = true;
    rev({ at: pos, v: 1 });
    bus.emit("rideStart", { p: pos, moto: k.i });
  }
  /** Off it, beside it (or, thrown off, ahead of it); it's left on its side stand. */
  function stepOff({ thrown = false } = {}) {
    const k = ride;
    if (!k) return;
    ride = null;
    unmountWrap(k.root);
    s.ride = 0;
    const h = k.h;
    Object.assign(h, { rider: false, crashed: false, pedal: 0, brake: 0, wheelie: 0 });
    k.boost = false;
    prompt(k);
    unpose();
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
    const ox = thrown ? fx * 2 + rx * 0.7 : rx * 1.0, oz = thrown ? fz * 2 + rz * 0.7 : rz * 1.0;
    const x = h.x + ox, z = h.z + oz;
    at = h.y;
    pos.set(x, Math.max(env.heightAt(x, z), waterY), z);
    if (thrown) vel.set(h.vx * 0.3, 0, h.vz * 0.3);
    else vel.set(0, 0, 0);
    s.grounded = true;
    s.groundY = pos.y;
    k.alone = 0;
    bus.emit("rideStop", { p: pos, moto: k.i, thrown });
  }
  function unpose() {
    const m = mo();
    m.jet = 0;
    m.jetSeat = null;
    m.jetStand = 0;
  }
  const seat = {};
  function place(k) {
    const h = k.h;
    seat.x = h.x + Math.sin(h.yaw) * MOTO_SEAT.z;
    seat.z = h.z + Math.cos(h.yaw) * MOTO_SEAT.z;
    pos.set(seat.x, h.y + MOTO_SEAT.y, seat.z);
    vel.set(h.vx, h.vy, h.vz);
    s.yaw = h.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  // the rider's pose (avatar.js, as on a mountain bike: stood on the pegs, over the bars), leaning into a turn, a
  // trick's pose; a whip lays bike and rider over together
  function pose(k) {
    const h = k.h, m = mo();
    m.jet = h.air ? 2 : 1;
    m.jetSeat = MOTO_SEAT;
    m.jetStand = 1;
    m.jetPitch = h.pitch + h.flip;
    m.jetRoll = h.bank + (h.air ? h.twist : 0);
    m.jetYaw = 0;
    m.jetPose = (k.grabK ?? 0) > 0.02 ? "superman" : null; // (a grab: off the seat, hanging on to it)
    m.jetPoseK = k.grabK ?? 0;
    m.jetLean = 0.3 + clamp(bikeSpeeds(h).u / 30, 0, 1) * 0.12;
    m.jetSteer = clamp(h.bars / MOTO.bars, -1, 1);
  }
  function lostRide() {
    const k = ride;
    ride = null;
    s.ride = 0;
    k.h.rider = false;
    k.boost = false;
    unpose();
    prompt(k);
  }
  const pH = { x: 0, y: 0, z: 0 }, vH = { x: 0, y: 0, z: 0 };
  /** player.hooks.moto: true while it moves you this frame. */
  function update(dt, input) {
    const k = ride;
    if (!k) return false;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false;
    const h = k.h;
    const thr = clamp(input.move.y, -1, 1), steer = clamp(input.move.x, -1, 1);
    const press = Boolean(input.jump), air = airKeys(input, steer);
    input.jump = false;
    at = h.y;
    k.boost = nitroStep(s, input, dt, bus, pos); // nitro: the rocket (the player's own gauge)
    const events = stepBike(h, dt, { thr, steer: air.steer, sprint: Boolean(input.run), hop: press && !h.air, roll: air.roll, grab: air.grab, rocket: k.boost }, env);
    k.grabK = (k.grabK ?? 0) + ((h.air && h.grabbing ? 1 : 0) - (k.grabK ?? 0)) * Math.min(1, dt * 9);
    k.thr = thr;
    Object.assign(pH, { x: h.x, y: h.y, z: h.z });
    Object.assign(vH, { x: h.vx, y: h.vy, z: h.vz });
    if (farOut(h.x, h.z) && holdLine(pH, vH, cx, cz)) (h.x = pH.x), (h.z = pH.z), (h.vx = vH.x), (h.vz = vH.z), bus.emit("border", { p: pH });
    const hits = meta.bumps ? meta.bumps.hit({ kind: "moto", h }) : [];
    if (hits.some((b) => b.hit > BUMP.crash * 0.7)) {
      ui?.flash?.("💥 Collision! Off you come: E gets back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    for (const e of events) {
      if (e.type === "land" && e.pts > 0 && (e.label !== "Air" || e.air > 0.6)) ui?.trick?.({ label: e.label, clean: e.clean, pts: e.pts, send: e.send });
      else if (e.type === "land" && e.sketchy) ui?.flash?.("😬 Sketchy! Came down sideways and swung it straight");
    }
    const crash = events.find((e) => e.type === "crash");
    // into the sea at speed, off the bike the island's edge stops (a plain bump at a crawl)
    if (h.y < waterY + 0.2 || crash) {
      const why = crash?.why ?? "sea";
      ui?.flash?.({ side: "💥 Down on its side! E gets back on", nose: "💥 Nosed in! E gets back on", flat: "💥 Cased it! E gets back on", tree: "🌲 Tree! E gets back on", wall: "🧱 Wall! E gets back on", sea: "🌊 Into the sea! Swim back: E gets back on" }[why] ?? "💥 Crashed! E gets back on", "bad");
      if (h.y < waterY + 0.2) Object.assign(h, { y: waterY + 0.3, vx: 0, vz: 0, vy: 0, air: false });
      stepOff({ thrown: true });
      return true;
    }
    s.ride = motoAnimOf(h, k.boost);
    place(k);
    pose(k);
    return true;
  }
  player.hooks.moto = update;

  const lot = createParked(); // (those nobody's on)
  let humT = 0;
  return {
    // (a match's own rules, Send Royale: royale/rides.js) each one's state by its spot (hullAt), the one you ride (rideIndex), off it
    hullAt: (i) => motos[i]?.h ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && stepOff()),
    update(dt, t, reduced) {
      if (ride && pos.distanceToSquared(set) > 9) lostRide();
      lot.next();
      for (const k of motos) {
        if (k !== ride && lot.rests(k)) continue;
        const h = k.h;
        if (k !== ride) {
          // let go of moving, it rolls on till it stops (then it's on its side stand); a while later, far from you, back
          // where it's parked
          at = h.y;
          if (h.air || Math.hypot(h.vx, h.vz) > 0.05) stepBike(h, Math.min(dt, 0.05), { thr: 0, steer: 0 }, env), meta.bumps?.hit({ kind: "moto", h });
          else (h.y = h.gy = env.heightAt(h.x, h.z)), (h.vx = h.vz = h.vy = 0), (h.air = false), (h.roll = h.bank = 0), (h.pitch = 0);
          const away = (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4, far = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 100 * 100;
          k.alone = away ? k.alone + dt : 0;
          if ((k.alone > MOTOS.home && far) || h.y < waterY - 1) Object.assign(h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, y: k.m.y, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, bank: 0, lean: 0, air: false }), (k.alone = 0);
        }
        const parked = k !== ride && !h.air && Math.hypot(h.vx, h.vz) < 0.05;
        k.root.position.set(h.x, h.y, h.z);
        k.root.rotation.set(-(h.pitch + h.flip), h.yaw, parked ? MOTOS.stand : h.bank + (h.air ? h.twist : 0)); // (parked: leant on its stand)
        const ud = k.root.userData;
        if (ud.stand) ud.stand.visible = parked;
        if (ud.front) ud.front.rotation.y = h.bars * 1.3;
        const u = bikeSpeeds(h).u;
        (ud.wheels ?? []).forEach((w, j) => w && (w.rotation.x += (u / ud.radii[j]) * dt));
        // the rocket: lit while nitro burns on the one you ride (eased in and out)
        const want = k === ride && k.boost ? 1 : 0;
        k.fire += (want - k.fire) * Math.min(1, dt * (want ? 12 : 6));
        if (k.fire > 0.005 || k.lit) (burn(k.root, k.fire < 0.02 ? 0 : k.fire, t, reduced), (k.lit = k.fire >= 0.02));
        lot.seen(k, k !== ride && !k.alone && !k.lit && k.fire < 0.005);
      }
      const r = ride?.h;
      if (!r) return;
      ui?.readout?.({ speed: Math.hypot(r.vx, r.vz), trail: farOut(r.x, r.z) ? M.trailAt?.(r.x, r.z)?.trail ?? null : null, air: r.air && r.airT > 0.12 ? r.airT : 0, spin: 0, grab: Boolean(r.grabbing) });
      // the engine's note: through the gears with the speed, up with the throttle; a roost of dirt off the back tyre
      humT -= dt;
      if (humT <= 0) {
        humT = 0.15;
        const u = Math.abs(bikeSpeeds(r).u), gear = (u / MOTO.spinOut) * 5, inGear = gear >= 4.8 ? 1 : gear % 1;
        hum({ at: pos, rpm: clamp(0.18 + (ride.thr > 0 ? 0.3 + 0.55 * inGear : 0.25 * inGear), 0, 1), air: r.air });
      }
      if (!reduced && !r.air && ride.thr > 0.5 && farOut(r.x, r.z) && Math.random() < dt * 22) meta.fx?.sparks?.(r.x - Math.sin(r.yaw) * 0.9, r.y + 0.15, r.z - Math.cos(r.yaw) * 0.9, M.summerAt(r.x, r.z) ? "#8a6a45" : "#e8f0ff", 3);
    },
    get riding() {
      return Boolean(ride);
    },
    get hull() {
      return ride?.h ?? null;
    },
    /** Off it (a lift's loading spot: motorbikes don't ride the chairs). */
    stepOff: () => stepOff(),
    env, // (the ground it rides: tests, the console)
    /** Climbs on moto i (tests, the console). */
    board: (i) => motos[i] && climbOn(motos[i]),
    list: () => motos.map((k) => ({ i: k.i, x: k.h.x, y: k.h.y, z: k.h.z, where: k.m.where, ridden: k === ride })),
    dispose() {
      if (ride) stepOff();
      for (const k of motos) k.off?.();
      offBumps?.();
      if (player.hooks.moto === update) player.hooks.moto = null;
      scene.remove(group);
    },
  };
}

// the engine: a blip as it fires up, and a four-stroke's thump with the revs (a browser only)
let chip = null;
function engine() {
  if (chip || typeof document === "undefined") return chip;
  chip = import("../sounds.js")
    .then(({ Chip }) => {
      Chip.define("motoRev", (ctx, out, { v = 1 } = {}) => {
        const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(55, t);
        o.frequency.exponentialRampToValueAtTime(190, t + 0.22);
        o.frequency.exponentialRampToValueAtTime(70, t + 0.6);
        f.type = "lowpass";
        f.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.2 * v, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.68);
      });
      Chip.define("motoHum", (ctx, out, { rpm = 0, air = false } = {}) => {
        // a single's firing pulses: a low sawtooth chopped by a square at its firing rate, through a lowpass
        const t = ctx.currentTime, f0 = 32 + rpm * 120 * (air ? 1.15 : 1);
        const o = ctx.createOscillator(), lfo = ctx.createOscillator(), amp = ctx.createGain(), lg = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(f0 * 2, t);
        lfo.type = "square";
        lfo.frequency.setValueAtTime(f0, t);
        lg.gain.value = 0.5;
        amp.gain.value = 0.5;
        lfo.connect(lg).connect(amp.gain);
        f.type = "lowpass";
        f.frequency.value = 380 + rpm * 1300;
        f.Q.value = 2;
        const v = 0.03 + rpm * 0.05;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v, t + 0.03);
        g.gain.setValueAtTime(v, t + 0.14);
        g.gain.linearRampToValueAtTime(0.0001, t + 0.19);
        o.connect(amp).connect(f).connect(g).connect(out);
        o.start(t);
        lfo.start(t);
        o.stop(t + 0.2);
        lfo.stop(t + 0.2);
      });
      return Chip;
    })
    .catch(() => null);
  return chip;
}
const rev = (opts) => engine()?.then((c) => c?.play("motoRev", opts));
const hum = (opts) => engine()?.then((c) => c?.play("motoHum", opts));
