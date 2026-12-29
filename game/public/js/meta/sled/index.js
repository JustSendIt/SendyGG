// The Send Snowmobiles (UNIVERSE.md §4 "The mountains and the ski resort"): three parked on the snow beside every ski
// area's arrival spot (sled/model.js), the same on every screen. E climbs on (from your skis or on foot). W opens the
// throttle, Shift opens it all the way, S brakes and backs up, A/D steer, Space hops a bump, and E steps off onto the
// snow (your skis go back on). In the air the turning is yours, as on every vehicle (air.js): A/D spin it, W flips it
// back and S forward, Z/X roll it, C grabs; nothing turns by itself. They ride on real sled physics (sled/physics.js):
// the track's grip and power, powder's drag, the slope's pull, ski steering that pushes wide at speed; planted on the
// snow, off it only over a real lip or a crest at speed. Nitro (a double-tap of W, ⚡) lights the two rocket
// boosters on its back (rocket.js). A bad landing or a tree at speed throws you off. Every vehicle is solid to every
// other (bump.js, meta.bumps): a sled bumps off the others, parked or ridden, and a knocked one slides on till it stops;
// a head-on at speed throws you off. Everyone else sees you on one through your animation code (31 riding, 32 in the
// air, 33 on nitro, 34 + n what it's turning: air.js airShow; entities.js draws it).
//
//   const sleds = createSleds({ meta, M, R, groundAt, powderAt, ui, stopSki });   (ski/index.js)
//   sleds.update(dt, t, reduced)   every frame
import * as THREE from "three";
import { createSled, sledSpeeds, stepSled } from "./physics.js";
import { SLED_SEAT, sledModel } from "./model.js";
import { airHint, airKeys, airShow } from "../air.js";
import { burn, nitroStep } from "../rocket.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { holdLine } from "../edge.js";
import { BUMP } from "../bump.js";
import { hash01, rng } from "../layout.js";
import { WATER_Y } from "../waves.js";
import { createParked } from "../parked.js";
import { clamp } from "../../helpers.js";

export { SLED_SEAT, sledModel };
/** The animation codes a rider sends (game/meta/world.mjs ANIMS). */
export const SLED_ANIM = { ride: 31, air: 32, nitro: 33, trick: 34 };
export const sledAnimOf = (h, boost = false) => (h.air && airShow(h) >= 0 ? SLED_ANIM.trick + airShow(h) : boost ? SLED_ANIM.nitro : h.air ? SLED_ANIM.air : SLED_ANIM.ride);
export const SLEDS = { perArea: 3, reach: 3.2, home: 120 };

/** Where the sleds park: beside each area's arrival spot on the snow, off the plaza, clear of trees, the same everywhere. */
export function sledSpots(M, { groundAt, treeAt = () => false }) {
  const spots = [];
  for (const A of M.areas) {
    const a = A.spots?.arrive;
    if (!a || A.spec?.summer) continue; // (no snowmobiles on a summer mountain)
    const rr = rng(Math.floor(hash01(`sled:${A.id}`, 3) * 1e9));
    let n = 0;
    for (let k = 0; k < 600 && n < SLEDS.perArea; k++) {
      const ang = rr() * Math.PI * 2, d = 25 + rr() * 70, x = a.x + Math.cos(ang) * d, z = a.z + Math.sin(ang) * d;
      // (just off the plaza: the nearest snow to where you arrive)
      if (M.inPlaza?.(x, z) || !M.inPlaza?.(x + (a.x - x) * 0.25, z + (a.z - z) * 0.25) && d > 40 || treeAt(x, z) || !M.onMountains?.(x, z)) continue;
      const y = groundAt(x, z);
      if (y < WATER_Y + 1) continue;
      // fairly flat, and a sled's length from the others
      const sl = Math.max(Math.abs(groundAt(x + 1.5, z) - groundAt(x - 1.5, z)), Math.abs(groundAt(x, z + 1.5) - groundAt(x, z - 1.5))) / 3;
      if (sl > 0.3 || spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 36)) continue;
      spots.push({ x, z, yaw: (A.upRy ?? 0) + Math.PI / 2 + (rr() - 0.5) * 0.6, area: A.id });
      n++;
    }
  }
  return spots;
}

/** spots: where its snowmobiles stand, in place of the ski areas' (a World Kit world's own: kit/install.js). */
export function createSleds({ meta, M, R, groundAt, powderAt = () => 0, rockAt = () => false, ui = null, stopSki = () => {}, spots = null, free = () => true, waterY = WATER_Y, edge = true }) {
  const { player, avatar, bus, interact, scene, ocean } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const group = new THREE.Group();
  group.name = "sleds";
  scene.add(group);
  const [cx, cz] = M.center ?? [0, 0];
  // a trunk, a lodge's wall, a post, or the sea's edge stops a sled
  const env = {
    heightAt: (x, z) => groundAt(x, z),
    blocked: (x, z) => R.treeAt?.(x, z) || (rockAt(x, z) && "rock") || (groundAt(x, z) < waterY + 0.25 ? "sea" : false),
    powderAt,
    rng: Math.random,
  };
  const sleds = (spots ?? sledSpots(M, { groundAt, treeAt: (x, z) => R.treeAt?.(x, z) })).map((m, i) => {
    const root = sledModel(i);
    root.rotation.order = "YXZ";
    group.add(root);
    const h = createSled({ x: m.x, y: groundAt(m.x, m.z), z: m.z, yaw: m.yaw });
    h.rider = false;
    return { i, m, root, h, alone: 0, off: null, steer: 0, boost: false, fire: 0, lit: false };
  });
  // every sled is solid to every other vehicle (bump.js): all of them on this screen move when they're hit
  // far off a merged stand-in, past that nothing (stream.js); the one you ride is always the real thing
  for (const k of sleds) k.st = meta.stream?.object(k.root, { id: `sled:${k.i}`, share: `sled:${k.i % 4}`, at: k.root.position, near: 70, far: 320, cell: 0.05, pin: () => ride === k }) ?? null;
  const bodies = sleds.map((k) => ({ kind: "sled", h: k.h, moves: true }));
  const offBumps = meta.bumps?.add(() => bodies) ?? null;

  let ride = null;
  const set = new THREE.Vector3();
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `sled:${k.i}`,
      at: () => k.root.position,
      radius: SLEDS.reach,
      verb: on ? "Step off" : "Ride",
      leave: on, // (riding: E is always this; what's here from the ride is F: interact.js)
      label: "Send Snowmobile",
      priority: on ? 6 : 0.3,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen && !s.ride),
      onInteract: () => (ride === k ? stepOff() : climbOn(k)),
    });
  }
  for (const k of sleds) prompt(k);

  const mo = () => avatar?.motion ?? {};
  function climbOn(k) {
    if (ride || s.frozen || s.ride) return;
    stopSki("sled");
    ocean?.swim?.stop?.();
    if (s.flying) (s.flying = s.boost = s.sinking = false), (s.climb = 0), bus.emit("flyStop", { landed: true, p: pos });
    s.floating = s.roof = false;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const h = k.h;
    Object.assign(h, { rider: true, crashed: false, air: false, rpm: 0, y: groundAt(h.x, h.z), gy: groundAt(h.x, h.z), vy: 0 });
    s.ride = 31;
    prompt(k);
    place(k);
    pose(k, 0);
    rev({ at: pos });
    bus.emit("rideStart", { p: pos, sled: k.i });
  }
  /** Off onto the snow beside it (or, thrown off, ahead of it): your skis go back on. */
  function stepOff({ thrown = false } = {}) {
    const k = ride;
    if (!k) return;
    ride = null;
    unmountWrap(k.root);
    s.ride = 0;
    const h = k.h;
    Object.assign(h, { rider: false, crashed: false, rpm: 0 });
    k.boost = false;
    prompt(k);
    mo().jet = 0;
    mo().jetSeat = null;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
    const ox = thrown ? fx * 2.5 + rx * 0.8 : rx * 1.3, oz = thrown ? fz * 2.5 + rz * 0.8 : rz * 1.3;
    const x = h.x + ox, z = h.z + oz;
    pos.set(x, groundAt(x, z), z);
    if (thrown) vel.set(h.vx * 0.3, 0, h.vz * 0.3);
    else vel.set(0, 0, 0);
    s.grounded = true;
    s.groundY = pos.y;
    k.alone = 0;
    bus.emit("rideStop", { p: pos, sled: k.i, thrown });
  }
  const seat = {};
  function place(k) {
    const h = k.h;
    seat.x = h.x + Math.sin(h.yaw) * SLED_SEAT.z;
    seat.z = h.z + Math.cos(h.yaw) * SLED_SEAT.z;
    pos.set(seat.x, h.y + SLED_SEAT.y, seat.z);
    vel.set(h.vx, h.vy, h.vz);
    s.yaw = h.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  // the rider's pose (avatar.js, the same as on a jet ski): sat on the seat, turned with the sled, the bars in hand
  function pose(k, steer, dt = 0) {
    const h = k.h, m = mo();
    k.grabK = (k.grabK ?? 0) + ((h.air && h.grabbing ? 1 : 0) - (k.grabK ?? 0)) * Math.min(1, dt * 9); // (a grab: off the seat, hanging on)
    m.jet = h.air ? 2 : 1;
    m.jetSeat = SLED_SEAT;
    m.jetPitch = h.pitch + (h.air ? h.flip : 0);
    m.jetRoll = h.roll + (h.air ? h.twist : 0);
    m.jetYaw = 0;
    m.jetPose = k.grabK > 0.02 ? "superman" : null;
    m.jetPoseK = k.grabK;
    m.jetLean = clamp(sledSpeeds(h).u / 30, 0, 1) * 0.22 + 0.05;
    m.jetSteer = steer;
  }

  /** A warp or a door moved you: off you get, the sled stays where it was. */
  function lostRide() {
    const k = ride;
    ride = null;
    s.ride = 0;
    k.h.rider = false;
    k.boost = false;
    mo().jet = 0;
    mo().jetSeat = null;
    prompt(k);
  }
  let events = [];
  let reducedNow = false; // (reduced motion, as the frame's update last said: no spray off a bump)
  const pH = { x: 0, y: 0, z: 0 }, vH = { x: 0, y: 0, z: 0 };
  /** player.hooks.sled: true while it moves you this frame. */
  function update(dt, input) {
    const k = ride;
    events = [];
    if (!k) return false;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false;
    const h = k.h;
    const thr = clamp(input.move.y, -1, 1), steer = clamp(input.move.x, -1, 1);
    const press = Boolean(input.jump);
    input.jump = false;
    k.boost = nitroStep(s, input, dt, bus, pos);
    const air = airKeys(input, steer);
    events = stepSled(h, dt, { thr, steer: air.steer, sport: Boolean(input.run), hop: press && !h.air, roll: air.roll, grab: air.grab, rocket: k.boost }, env);
    // the world's edge holds a sled as it holds you
    Object.assign(pH, { x: h.x, y: h.y, z: h.z });
    Object.assign(vH, { x: h.vx, y: h.vy, z: h.vz });
    if (edge && holdLine(pH, vH, cx, cz)) (h.x = pH.x), (h.z = pH.z), (h.vx = vH.x), (h.vz = vH.z), bus.emit("border", { p: pH });
    k.steer = h.bars; // (the skis on the model turn with the bars)
    // into another vehicle: the two bump; a head-on at speed throws you off
    const hits = meta.bumps ? meta.bumps.hit({ kind: "sled", h }) : [];
    for (const b of hits) if (b.hit > 1 && !reducedNow) meta.fx?.sparks?.(b.x, h.y + 0.6, b.z, "#f4f8ff", Math.min(12, 3 + Math.round(b.hit)));
    if (hits.some((b) => b.hit > BUMP.crash)) {
      ui?.flash?.("💥 Collision! Thrown off: E climbs back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    for (const e of events) {
      if (e.type === "land" && e.pts > 0 && (e.label !== "Air" || e.air > 0.6)) ui?.trick?.({ label: e.label, clean: e.clean, pts: e.pts, send: e.send });
      else if (e.type === "land" && e.sketchy && e.air > 0.5) ui?.flash?.("😬 Sketchy! Came down off line and swung it straight");
      else if (e.type === "air" && e.why !== "hop") rev({ at: pos, v: 0.4 });
    }
    if (events.some((e) => e.type === "crash")) {
      ui?.flash?.("💥 Thrown off! The tether cut the engine: E climbs back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    s.ride = sledAnimOf(h, k.boost);
    place(k);
    pose(k, k.steer, dt);
    return true;
  }
  player.hooks.sled = update;

  const lot = createParked(); // (those nobody's on)
  let humT = 0;
  return {
    // (a match's own rules, Send Royale: royale/rides.js) each one's state by its spot (hullAt), the one you ride (rideIndex), off it
    hullAt: (i) => sleds[i]?.h ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && stepOff()),
    update(dt, t, reduced) {
      reducedNow = reduced;
      if (ride && pos.distanceToSquared(set) > 9) lostRide(); // (moved while another hook had you)
      lot.next();
      for (const k of sleds) {
        if (k !== ride && lot.rests(k)) continue;
        const h = k.h;
        if (k !== ride) {
          // parked (or left where you stepped off): on the snow; knocked (or let go of moving), it slides on till it stops,
          // bumping whatever it meets; a while later, far from you, back at its spot
          if (h.air || Math.hypot(h.vx, h.vz) > 0.05) {
            stepSled(h, Math.min(dt, 0.05), { thr: 0, steer: 0 }, env);
            meta.bumps?.hit({ kind: "sled", h });
          } else {
            h.y = h.gy = groundAt(h.x, h.z);
            h.vx = h.vz = h.vy = 0;
            h.r = 0;
            h.air = false;
          }
          const away = (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4, far = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 80 * 80;
          k.alone = away ? k.alone + dt : 0;
          if (k.alone > SLEDS.home && far) Object.assign(h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, y: groundAt(k.m.x, k.m.z), pitch: 0, roll: 0 }), (k.alone = 0);
          k.steer *= Math.max(0, 1 - dt * 4);
        }
        k.root.position.set(h.x, h.y, h.z);
        k.root.rotation.set(-(h.pitch + (h.air ? h.flip : 0)), h.yaw, h.roll + (h.air ? h.twist : 0));
        if (k.root.userData.bars) k.root.userData.bars.rotation.y = -k.steer * 0.45;
        for (const ski of k.root.userData.skis ?? []) if (ski) ski.rotation.y = -k.steer * 0.35;
        const want = k === ride && k.boost ? 1 : 0;
        k.fire += (want - k.fire) * Math.min(1, dt * (want ? 12 : 6));
        if (k.fire > 0.005 || k.lit) (burn(k.root, k.fire < 0.02 ? 0 : k.fire, t, reduced), (k.lit = k.fire >= 0.02));
        lot.seen(k, k !== ride && !k.alone && !k.lit && k.fire < 0.005);
      }
      const r = ride?.h;
      if (!r) return;
      // the HUD's readout: speed, and the trail you're on
      const info = M.trailAt?.(r.x, r.z);
      ui?.readout?.({ speed: Math.hypot(r.vx, r.vz), trail: info?.trail ?? null, air: r.air && r.airT > 0.12 ? r.airT : 0, spin: 0, grab: false });
      // a spray of snow off the track under power
      if (!reduced && !r.air && r.rpm > 0.3 && Math.random() < dt * 20) meta.fx?.sparks?.(r.x - Math.sin(r.yaw) * 1.7, r.y + 0.2, r.z - Math.cos(r.yaw) * 1.7, "#f4f8ff", 3);
      humT -= dt;
      if (humT <= 0) (humT = 0.16), hum({ at: pos, rpm: r.rpm, air: r.air });
    },
    get riding() {
      return Boolean(ride);
    },
    get hull() {
      return ride?.h ?? null;
    },
    /** Climbs on sled i (tests, the console). */
    board: (i) => sleds[i] && climbOn(sleds[i]),
    list: () => sleds.map((k) => ({ i: k.i, x: k.h.x, z: k.h.z, area: k.m.area, ridden: k === ride })),
    dispose() {
      if (ride) stepOff();
      for (const k of sleds) k.off?.();
      offBumps?.();
      if (player.hooks.sled === update) player.hooks.sled = null;
      scene.remove(group);
    },
  };
}

// the engine: a rev as it starts, and a two-stroke's running buzz with the revs (a browser only)
let chip = null;
function engine() {
  if (chip || typeof document === "undefined") return chip;
  chip = import("../sounds.js")
    .then(({ Chip }) => {
      Chip.define("sledRev", (ctx, out, { v = 1 } = {}) => {
        const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(90, t);
        o.frequency.exponentialRampToValueAtTime(260, t + 0.3);
        o.frequency.exponentialRampToValueAtTime(150, t + 0.55);
        f.type = "lowpass";
        f.frequency.value = 1400;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18 * v, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.62);
      });
      Chip.define("sledHum", (ctx, out, { rpm = 0, air = false } = {}) => {
        const t = ctx.currentTime, f0 = 70 + rpm * 210 * (air ? 1.2 : 1);
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o2.type = "square";
        o.frequency.setValueAtTime(f0, t);
        o2.frequency.setValueAtTime(f0 * 1.01, t);
        f.type = "lowpass";
        f.frequency.value = 600 + rpm * 1600;
        const v = 0.02 + rpm * 0.045;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v, t + 0.03);
        g.gain.setValueAtTime(v, t + 0.15);
        g.gain.linearRampToValueAtTime(0.0001, t + 0.21);
        o.connect(f);
        o2.connect(f);
        f.connect(g).connect(out);
        o.start(t);
        o2.start(t);
        o.stop(t + 0.22);
        o2.stop(t + 0.22);
      });
      return Chip;
    })
    .catch(() => null);
  return chip;
}
const rev = (opts) => engine()?.then((c) => c?.play("sledRev", opts));
const hum = (opts) => engine()?.then((c) => c?.play("sledHum", opts));
