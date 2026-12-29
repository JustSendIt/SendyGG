// The Send Mountain Bikes (UNIVERSE.md §4 "Sendy's Shredlands"): racks of them on every summer area's plaza (Sendy's
// Shredlands'), E to ride one. W pedals (Shift sprints), S brakes (and walks it back at a standstill), A/D steer
// (you lean into a turn: a berm holds you round), Space hops it; in the air the turning is yours, as on every vehicle
// (air.js): A/D spin it, W flips it back and S forward (held from the ground, W never flips it), Z/X roll it, C grabs.
// Nitro (W W, ⚡, RB) lights the small rocket behind the saddle (rocket.js): the same gauge, flame and roar as the
// other vehicles'. F at a lift's loading spot takes you and your bike up (your bike's on the chair's hook); at the top
// you're back on it. E steps off, wherever you are (interact.js: on a ride E is only ever its way off). Others see you on one through your animation code (40 riding, 41 in the air,
// 42 a crash, 43 + n what it's turning in the air (air.js airShow), 65 on nitro; entities.js draws bikeModel() under you).
//
// Your own bike (own.js has the rule): you arrive on foot and walk the plaza; anywhere on the hill (M.bikeHillAt: the
// start at its foot by the lifts, the trails, the lifts' tops, the slopes) it goes on by itself, however you came (on
// foot, a warp, a reload, your skis coming off where the snow ends). Ride it back onto the plaza at a crawl (or off the
// dirt onto the snow) and it's put away. E steps off it (E beside it gets you back on; on the hill you walk till you've
// left it and come back); after a crash you're back on it a moment later. A lift takes it up on the chair's hook (hung
// behind your chair) and you're on it at the top.
//
//   const bikes = createBikes({ meta, M, R, groundAt, ui, stopSki, busy });   (ski/index.js: meta.bikes)
import * as THREE from "three";
import { BIKE, bikeSpeeds, createBike, stepBike } from "./physics.js";
import { airHint, airKeys, airShow } from "../air.js";
import { BIKE_SEAT, WHEEL, bikeModel } from "./model.js";
import { OWN, ownState, ownStep } from "./own.js";
import { holdLine } from "../edge.js";
import { burn, nitroStep } from "../rocket.js";
import { BUMP } from "../bump.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { WATER_Y } from "../waves.js";
import { hash01 } from "../layout.js";
import { LIFT } from "../ski/resort.js";
import { createParked } from "../parked.js";
import { clamp } from "../../helpers.js";

export { BIKE_SEAT, bikeModel };
/** The animation codes a rider sends (game/meta/world.mjs ANIMS): riding, in the air, a crash, trick n, flipping. */
export const BIKE_ANIM = { ride: 40, air: 41, crash: 42, trick: 43, flip: 49, nitro: 65 };
export const bikeAnimOf = (h, boost = false) => (h.air && airShow(h) >= 0 ? BIKE_ANIM.trick + airShow(h) : boost ? BIKE_ANIM.nitro : h.air ? BIKE_ANIM.air : BIKE_ANIM.ride);
export const BIKES = { perRack: 6, gap: 1.4, reach: 2.4, home: 120, crawl: 3, leave: 60 }; // (crawl: m/s, into the plaza, it's put away; leave: m from yours, left lying, it's put away)

/** Where the bikes stand: a rack of them beside each summer area's gear hut, facing up the hill, the same everywhere. */
export function bikeSpots(M, { groundAt }) {
  const spots = [];
  for (const A of M.areas) {
    if (!A.spec?.summer || !A.spots?.hut) continue;
    const h = A.spots.hut, up = A.upRy ?? 0, ax = Math.cos(up), az = -Math.sin(up);
    for (let i = 0; i < BIKES.perRack; i++) {
      const o = (i - (BIKES.perRack - 1) / 2) * BIKES.gap, x = h.x + ax * o + Math.sin(up) * 7, z = h.z + az * o + Math.cos(up) * 7;
      spots.push({ x, z, y: groundAt(x, z), yaw: up, area: A.id });
    }
  }
  return spots;
}

/** spots: where its bikes stand, in place of the summer areas' racks (a World Kit world's own: kit/install.js). */
export function createBikes({ meta, M, R, groundAt, rockAt = () => false, ui = null, stopSki = () => {}, busy = () => false, firstTime = null, spots = null, free = () => true, waterY = WATER_Y, edge = true }) {
  const { player, avatar, bus, interact, scene } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const group = new THREE.Group();
  group.name = "bikes";
  scene.add(group);
  const [cx, cz] = M.center ?? [0, 0];
  // the ground it rides: a bike trail's packed dirt (a downhill's rock garden is rough), grass off it; trunks, walls,
  // posts and the sea's edge stop it
  const env = {
    heightAt: (x, z) => groundAt(x, z),
    surfaceAt: (x, z) => {
      const t = M.trailAt(x, z);
      return t.trail && t.groomed > 0.5 ? (t.trail.rough ? "rough" : "trail") : "grass";
    },
    blocked: (x, z) => R.treeAt?.(x, z) || (rockAt(x, z) && "rock") || (groundAt(x, z) < waterY + 0.25 ? "sea" : false),
  };
  const bikes = (spots ?? bikeSpots(M, { groundAt })).map((m, i) => {
    const root = bikeModel(i);
    root.rotation.order = "YXZ";
    group.add(root);
    const h = createBike({ x: m.x, y: m.y, z: m.z, yaw: m.yaw });
    h.rider = false;
    return { i, m, root, h, alone: 0, off: null, spin: [0, 0], boost: false, fire: 0, lit: false };
  });
  // far off a merged stand-in, past that nothing (stream.js); the one you ride or carry is always the real thing
  for (const k of bikes) k.st = meta.stream?.object(k.root, { id: `bike:${k.i}`, share: `bike:${k.i % 4}`, at: k.root.position, near: 70, far: 300, cell: 0.04, pin: () => ride === k || carried === k }) ?? null;
  // your own: out (used) while you ride it, it's on a lift's hook, or it lies where you stepped off it
  const own = { i: bikes.length, m: null, own: true, used: false, tint: -1, root: null, h: createBike({ x: cx, z: cz }), alone: 0, off: null, spin: [0, 0], boost: false, fire: 0, lit: false };
  own.h.rider = false;
  const ownTint = () => Math.floor(hash01(String(window.metaSocial?.players?.youId ?? window.metaSocial?.link?.you?.id ?? "you"), 5) * 4); // (the colour others see you on: entities.js)
  function dress() {
    const t = ownTint();
    if (own.root && own.tint === t) return;
    own.root?.removeFromParent();
    own.root = bikeModel(t);
    own.root.rotation.order = "YXZ";
    own.root.visible = false;
    own.tint = t;
    group.add(own.root);
  }
  dress();
  bikes.push(own);
  // every bike is solid to every other vehicle (bump.js); yours only while it's out
  for (const k of bikes) k.body = { kind: "bike", h: k.h, moves: true };
  const offBumps = meta.bumps?.add(() => bikes.filter((k) => !k.own || (k.used && k !== carried)).map((k) => k.body)) ?? null;

  let ride = null, carried = null, hook = null; // the bike you ride; the one on a lift's hook with you; that chair
  const st = ownState(); // yours: stepped off it on the hill, a crash's moment on the ground (own.js)
  let told = false, note = ""; // the help shown; what's said as yours goes on after an arrival (the snow ending, a lift's top)
  // a warp, a respawn: you come on foot (on the hill, straight onto yours); riding yours, you're still on it there
  const offArrive = bus.on("teleport", () => ((st.back = ride === own), (note = "")));
  const set = new THREE.Vector3();
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `bike:${k.i}`,
      at: () => k.root.position,
      radius: BIKES.reach,
      verb: on ? "Step off" : "Ride",
      leave: on, // (riding: E is always this; what's here from the ride is F: interact.js)
      label: k.own ? "your Send Mountain Bike" : "Send Mountain Bike",
      // (riding, a lift's loading spot is F, with the bike: ski/index.js; E still steps off)
      priority: on ? 6 : 0.3,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen && !s.ride && !carried && (!k.own || k.used)),
      onInteract: () => (ride === k ? stepOff() : climbOn(k)),
    });
  }
  for (const k of bikes) prompt(k);

  const mo = () => avatar?.motion ?? {};
  function climbOn(k, { quiet = false } = {}) {
    if (ride || s.frozen || s.ride) return;
    if (k.own) k.used = true;
    Object.assign(st, { walk: false, down: 0, back: false });
    stopSki("bike");
    if (s.flying) (s.flying = s.boost = s.sinking = false), (s.climb = 0), bus.emit("flyStop", { landed: true, p: pos });
    s.floating = s.roof = false;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const h = k.h;
    Object.assign(h, { rider: true, crashed: false, air: false, y: groundAt(h.x, h.z), gy: groundAt(h.x, h.z), vy: 0 });
    s.ride = BIKE_ANIM.ride;
    prompt(k);
    place(k);
    pose(k);
    // the keys once per browser, as the skis do (Settings → Controls keeps every ride's keys)
    if (!quiet && !told && (firstTime?.("bikeTold") ?? true)) {
      ui?.flash?.(`🚵 W pedal · S brake · A/D lean · Space hop · ${airHint} · E steps off · F at a lift: up with it`);
    }
    told = true;
    bus.emit("rideStart", { p: pos, bike: k.i });
  }
  /** Off it, beside it (or, thrown off, ahead of it). */
  function stepOff({ thrown = false, away = false } = {}) {
    const k = ride;
    if (!k) return;
    ride = null;
    unmountWrap(k.root);
    // yours: put away (onto the plaza, onto the snow), or lying there (E: you walk it; thrown: back on in a moment)
    if (k.own) (k.used = !away), (st.down = thrown ? OWN.up : 0), (st.back = thrown);
    st.walk = !away && !(k.own && thrown); // (off it on the hill: you walk till you've left it)
    s.ride = 0;
    const h = k.h;
    Object.assign(h, { rider: false, crashed: false, pedal: 0, brake: 0 });
    k.boost = false;
    prompt(k);
    mo().jet = 0;
    mo().jetSeat = null;
    mo().jetStand = 0;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
    const ox = thrown ? fx * 1.8 + rx * 0.6 : rx * 0.9, oz = thrown ? fz * 1.8 + rz * 0.6 : rz * 0.9;
    const x = h.x + ox, z = h.z + oz;
    pos.set(x, groundAt(x, z), z);
    if (thrown) vel.set(h.vx * 0.3, 0, h.vz * 0.3);
    else vel.set(0, 0, 0);
    s.grounded = true;
    s.groundY = pos.y;
    k.alone = 0;
    bus.emit("rideStop", { p: pos, bike: k.i, thrown });
  }
  const seat = {};
  function place(k) {
    const h = k.h;
    seat.x = h.x + Math.sin(h.yaw) * BIKE_SEAT.z;
    seat.z = h.z + Math.cos(h.yaw) * BIKE_SEAT.z;
    pos.set(seat.x, h.y + BIKE_SEAT.y, seat.z);
    vel.set(h.vx, h.vy, h.vz);
    s.yaw = h.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  // the rider's pose (avatar.js, a jet ski's with the legs straightened: stood on the pedals, over the bars), leaning
  // into a turn, a grab's pose
  function pose(k) {
    const h = k.h, m = mo();
    m.jet = h.air ? 2 : 1;
    m.jetSeat = BIKE_SEAT;
    m.jetStand = 1;
    m.jetPitch = h.pitch + h.flip;
    m.jetRoll = h.bank + (h.air ? h.twist : 0);
    m.jetYaw = 0;
    m.jetPose = (k.grabK ?? 0) > 0.02 ? "superman" : null; // (a grab: off the seat, hanging on to it)
    m.jetPoseK = k.grabK ?? 0;
    m.jetLean = 0.25 + clamp(bikeSpeeds(h).u / 20, 0, 1) * 0.15;
    m.jetSteer = clamp(h.bars / BIKE.bars, -1, 1);
  }
  function lostRide() {
    const k = ride;
    ride = null;
    if (k.own) k.used = false; // (a warp took you: yours is put away)
    s.ride = 0;
    k.h.rider = false;
    k.boost = false;
    mo().jet = 0;
    mo().jetSeat = null;
    mo().jetStand = 0;
    prompt(k);
  }
  let events = [];
  const pH = { x: 0, y: 0, z: 0 }, vH = { x: 0, y: 0, z: 0 };
  /** player.hooks.bike: true while it moves you this frame. */
  function update(dt, input) {
    events = [];
    if (!ride && !wantsOwn(dt)) return false;
    const k = ride;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false;
    const h = k.h;
    const thr = clamp(input.move.y, -1, 1), steer = clamp(input.move.x, -1, 1);
    const press = Boolean(input.jump), air = airKeys(input, steer);
    input.jump = false;
    k.boost = nitroStep(s, input, dt, bus, pos); // nitro: the rocket behind the saddle (the player's own gauge)
    events = stepBike(h, dt, { thr, steer: air.steer, sprint: Boolean(input.run), hop: press && !h.air, roll: air.roll, grab: air.grab, rocket: k.boost }, env);
    k.grabK = (k.grabK ?? 0) + ((h.air && h.grabbing ? 1 : 0) - (k.grabK ?? 0)) * Math.min(1, dt * 9);
    Object.assign(pH, { x: h.x, y: h.y, z: h.z });
    Object.assign(vH, { x: h.vx, y: h.vy, z: h.vz });
    if (edge && holdLine(pH, vH, cx, cz)) (h.x = pH.x), (h.z = pH.z), (h.vx = vH.x), (h.vz = vH.z), bus.emit("border", { p: pH });
    const hits = meta.bumps ? meta.bumps.hit({ kind: "bike", h }) : [];
    if (hits.some((b) => b.hit > BUMP.crash * 0.7)) {
      ui?.flash?.("💥 Collision! Off you come: E gets back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    for (const e of events) {
      if (e.type === "land" && (e.pts > 0 && (e.label !== "Air" || e.air > 0.6))) ui?.trick?.({ label: e.label, clean: e.clean, pts: e.pts, send: e.send });
      else if (e.type === "land" && e.sketchy) ui?.flash?.("😬 Sketchy! Came down sideways and swung it straight");
    }
    if (events.some((e) => e.type === "crash")) {
      const why = events.find((e) => e.type === "crash").why;
      ui?.flash?.({ side: "💥 Down on its side! E gets back on", nose: "💥 Nosed in! E gets back on", flat: "💥 Cased it! E gets back on", tree: "🌲 Tree! E gets back on" }[why] ?? "💥 Crashed! E gets back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    s.ride = bikeAnimOf(h, k.boost);
    place(k);
    pose(k);
    // yours: back onto the plaza at a crawl, or off the dirt onto the snow (the skis go on there: ski/index.js), it's put away
    if (k.own && !h.air) {
      if (M.inPlaza(h.x, h.z) && Math.hypot(h.vx, h.vz) < BIKES.crawl) stepOff({ away: true });
      else if (!M.summerAt(h.x, h.z)) stepOff({ away: true }), ui?.flash?.("❄️ The dirt ends: skis on");
    }
    return true;
  }
  player.hooks.bike = update;
  /**
   * Yours, on foot (own.js): under you anywhere on the hill (the start, the trails, the lifts' tops, the slopes) or a
   * moment after a crash. True once you're on it.
   */
  function wantsOwn(dt) {
    const summer = M.summerAt(pos.x, pos.z);
    // (on foot: on the ground, nothing else on (a lift, skis, a ride, flying, swimming), not on a roof or a deck)
    const foot = !(carried || busy() || s.frozen || s.ride || s.flying || s.swim) && player.grounded && Math.abs(pos.y - groundAt(pos.x, pos.z)) < 0.3;
    const what = ownStep(st, { hill: summer && M.bikeHillAt(pos.x, pos.z), summer, plaza: summer && M.inPlaza(pos.x, pos.z), foot, ride: Boolean(s.ride) }, dt);
    if (what !== "mount" || !mount(pos.x, pos.z, player.yaw ?? s.yaw ?? 0, Math.hypot(vel.x, vel.z), { quiet: true })) return false;
    if (note) ui?.flash?.(`🚵 ${note}You're on your Send Mountain Bike`), (note = "");
    return true;
  }
  /** Yours under you at (x, z), facing yaw, rolling at v, and you on it. */
  function mount(x, z, yaw, v = 0, opts) {
    if (ride || s.frozen || s.ride) return false;
    dress();
    prompt(own);
    Object.assign(own.h, { x, z, yaw, y: groundAt(x, z), gy: groundAt(x, z), vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, vy: 0, pitch: 0, roll: 0, bank: 0, lean: 0, r: 0, bars: 0 });
    climbOn(own, opts);
    return ride === own;
  }

  const lot = createParked(); // (those nobody's on)
  return {
    // (a match's own rules, Send Royale: royale/rides.js) each one's state by its spot (hullAt), the one you ride (rideIndex), off it
    hullAt: (i) => bikes[i]?.h ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && stepOff()),
    update(dt, t, reduced) {
      if (ride && pos.distanceToSquared(set) > 9) lostRide();
      lot.next();
      for (const k of bikes) {
        if (k !== ride && k !== carried && !k.own && lot.rests(k)) continue;
        const h = k.h;
        if (k.own) {
          // yours, left lying: put away once you're far from it or off the dirt
          if (k.used && k !== ride && k !== carried && ((pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > BIKES.leave ** 2 || !M.summerAt(pos.x, pos.z))) (k.used = false), (st.back = false);
          k.root.visible = k.used && (k !== carried || Boolean(hook));
          if (!k.root.visible) continue;
        }
        if (k === carried) {
          // on the lift's hook: hung by its front wheel off the back of your chair, swaying a little with it
          k.root.visible = Boolean(hook);
          if (!hook) continue;
          const fx = Math.sin(hook.face), fz = Math.cos(hook.face), sway = reduced ? 0 : Math.sin(t * 1.6) * 0.05;
          k.root.position.set(hook.x - fx * 0.78, hook.y - LIFT.hang + 0.15, hook.z - fz * 0.78);
          k.root.rotation.set(-Math.PI / 2 + 0.12 + sway, hook.face, 0);
          continue;
        }
        if (k !== ride) {
          // let go of moving, it rolls on till it stops (and falls over: it lies on its side); a while later, far from
          // you, a rack's is back in its rack
          if (h.air || Math.hypot(h.vx, h.vz) > 0.05) stepBike(h, Math.min(dt, 0.05), { thr: 0, steer: 0 }, env), meta.bumps?.hit({ kind: "bike", h });
          else (h.y = h.gy = groundAt(h.x, h.z)), (h.vx = h.vz = h.vy = 0), (h.air = false);
          if (!k.own) {
            const away = (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4, far = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 80 * 80;
            k.alone = away ? k.alone + dt : 0;
            if (k.alone > BIKES.home && far) Object.assign(h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, y: groundAt(k.m.x, k.m.z), pitch: 0, roll: 0, bank: 0, lean: 0 }), (k.alone = 0);
          }
        }
        k.root.visible = true;
        const parked = k !== ride && !h.air && Math.hypot(h.vx, h.vz) < 0.05 && (k.own || (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4);
        k.root.position.set(h.x, h.y, h.z);
        k.root.rotation.set(-(h.pitch + h.flip), h.yaw, parked ? 1.35 : h.bank + (h.air ? h.twist : 0)); // (left lying where you stepped off)
        const ud = k.root.userData;
        if (ud.front) ud.front.rotation.y = h.bars * 1.4;
        if (ud.cranks) ud.cranks.rotation.x = h.crank;
        const spin = (bikeSpeeds(h).u / WHEEL.r) * dt;
        for (const w of ud.wheels ?? []) if (w) w.rotation.x += spin;
        // the rocket: lit while nitro burns on the one you ride (eased in and out)
        const want = k === ride && k.boost ? 1 : 0;
        k.fire += (want - k.fire) * Math.min(1, dt * (want ? 12 : 6));
        if (k.fire > 0.005 || k.lit) (burn(k.root, k.fire < 0.02 ? 0 : k.fire, t, reduced), (k.lit = k.fire >= 0.02));
        lot.seen(k, k !== ride && !k.alone && !k.lit && k.fire < 0.005);
      }
      const r = ride?.h;
      if (!r) return;
      const info = M.trailAt?.(r.x, r.z);
      ui?.readout?.({ speed: Math.hypot(r.vx, r.vz), trail: info?.trail ?? null, air: r.air && r.airT > 0.12 ? r.airT : 0, spin: 0, grab: Boolean(r.grabbing) });
      // dust off the back tyre, skidding or braking on the dirt
      if (!reduced && !r.air && (r.brake > 0.4 || Math.abs(bikeSpeeds(r).w) > 1.2) && Math.random() < dt * 18) meta.fx?.sparks?.(r.x - Math.sin(r.yaw) * 0.6, r.y + 0.1, r.z - Math.cos(r.yaw) * 0.6, "#9a7a55", 3);
    },
    get riding() {
      return Boolean(ride);
    },
    get hull() {
      return ride?.h ?? null;
    },
    /**
     * On a lift with your bike: off it, the bike on the chair's hook; false if you weren't on one. `own`: on foot on a
     * summer area's lift, yours goes on the hook (you're on it at the top).
     */
    stash({ own: withOwn = false } = {}) {
      if (!ride && !withOwn) return false;
      const k = ride ?? own;
      if (ride) lostRide();
      if (k.own) dress(), prompt(k);
      k.used = k.own || k.used;
      carried = k;
      Object.assign(st, { walk: false, back: false });
      k.h.vx = k.h.vz = k.h.vy = 0;
      return true;
    },
    /** The chair your bike hangs off ({ x, y, z, face }: its grip on the rope), or null (off the lift). */
    hang(chair) {
      hook = chair;
    },
    /** Off the lift some other way (a warp): the bike on its hook goes back (to its rack, or yours put away). */
    unhook() {
      const k = carried;
      if (!k) return;
      carried = hook = null;
      if (k.own) k.used = false;
      else Object.assign(k.h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, y: groundAt(k.m.x, k.m.z), vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, bank: 0, lean: 0 }), (k.alone = 0);
    },
    mount,
    /** You've come some other way than walking (your skis off where the snow ends: `why` is said as yours goes on). */
    arrived(why = "") {
      note = why;
    },
    /** At the lift's top: the bike off its hook at (x, z), facing yaw, and you on it, rolling off at `v`. */
    unstash(x, z, yaw, v = 0) {
      const k = carried;
      if (!k) return false;
      carried = null;
      hook = null;
      Object.assign(k.h, { x, z, yaw, y: groundAt(x, z), vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, pitch: 0, roll: 0, bank: 0, lean: 0 });
      climbOn(k);
      return true;
    },
    get carrying() {
      return Boolean(carried);
    },
    /** Yours: out (ridden, hung on a lift, or lying where you left it)? */
    get ownOut() {
      return own.used;
    },
    /** Climbs on bike i (tests, the console). */
    board: (i) => bikes[i] && climbOn(bikes[i]),
    list: () => bikes.map((k) => ({ i: k.i, x: k.h.x, z: k.h.z, area: k.m?.area ?? null, own: Boolean(k.own), ridden: k === ride })),
    dispose() {
      if (ride) stepOff();
      for (const k of bikes) k.off?.();
      offBumps?.();
      offArrive();
      if (player.hooks.bike === update) player.hooks.bike = null;
      scene.remove(group);
    },
  };
}
