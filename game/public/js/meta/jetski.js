// Send Jet Skis (UNIVERSE.md §4 "The sea"): sit-down three-seaters (jetski/model.js) moored a few metres off every
// island's shore (Sendy Universe's one land: two along every district's stretch of its shore, just past the beach,
// shoreMoorings), and three more at the Send Jet Ski Course's dock (jetski/course.js). E climbs on (from the shore or
// the water). W opens the throttle, Shift opens it all the way, S brakes and backs up, A/D steer, Space hops a wave, and
// E again steps off into the sea (swim.js has you then). They ride on real jet ski physics (jetski/physics.js): the
// nozzle steers only while it pushes, they plane and slide and bank, they float on the waves, and they fly off the
// course's kickers. Nitro (a double-tap of W, ⚡) lights the two rocket boosters on the stern (rocket.js): 3 s of fire
// and thrust, on the water or in the air. In the air the turning is yours, as on every vehicle (air.js): A/D spin it,
// W flips it back and S forward, Z/X roll it, C grabs; nothing turns by itself. A landing that's too far off (on its
// nose, its back or its side) throws you into the water (the lanyard stops the engine). The rock and the dock turn them back.
// The ride is yours: the moored skis are the same on every screen (placed from the layout), and everyone else sees you
// on one through your animation code (17 on the water, 23 in the air, 24 + n what it's turning (air.js airShow), 30 on nitro; entities.js
// draws jetskiModel() under you, its rockets lit on 30). Every vehicle is solid to every other (bump.js): a ski bumps off
// the others, parked or ridden, and off the snowmobiles; a head-on at speed throws you off.
//
//   const skis = createJetskis({ scene, layout, player, avatar, bus, interact, ocean, layer, bumps });   (world.js)
//   skis.update(dt, t, reduced);   every frame
import { createHull, stepHull, speeds } from "./jetski/physics.js";
import { airKeys, airShow } from "./air.js";
import { jetskiModel, JET_SEAT } from "./jetski/model.js";
import { createCourse } from "./jetski/course.js";
import { burn, nitroStep } from "./rocket.js";
import { BUMP } from "./bump.js";
import { mountWrap, unmountWrap } from "./wrap.js";
import { hash01, rng } from "./layout.js";
import { WATER_Y } from "./waves.js";
import { bridgesOf, groundOf } from "./sports/bridges.js";
import { stadiumsOf } from "./sports/stadiums.js";
import * as THREE from "three";
import { clamp } from "../helpers.js";

export { jetskiModel, JET_SEAT };
export const SKI = {
  perIsland: 2, // moored off each island (Sendy Universe: each district's stretch of the shore)
  shore: [4.5, 7.5], // m out from the island's edge (ocean.fieldMin) where one is moored
  moor: [1.5, 3], // past a beach's foot (layout.beach.wide out): m further out, where the water floats one bow to stern (2 m deep and more)
  sand: 0.45, // m of water at least over a beach's sand where a ski still goes (shallower: it's turned back, as by the rock)
  keepOff: 2.6, // m from the rock a ski is turned back at
  reach: 3.6, // m: close enough to climb on
  home: 60, // s left alone away from its mooring before it's back there
  near: 220, // m: a ski left alone this near you floats on the waves (further off it just sits on them)
  away: 400, // m: with every ski and buoy further off than this, how they bob is worked out in every few pictures only
  turns: 6, // (so many)
};
/** The animation codes a rider sends (game/meta/world.mjs ANIMS): on the water, in the air, doing trick n. */
export const JET_ANIM = { ride: 17, air: 23, trick: 24, nitro: 30 };
export const jetAnimOf = (h, boost = false) => (h.air && airShow(h) >= 0 ? JET_ANIM.trick + airShow(h) : boost ? JET_ANIM.nitro : h.air ? JET_ANIM.air : JET_ANIM.ride);

/** How far (x, z) is from the segment a–b (m). */
const segGap = (x, z, ax, az, bx, bz) => {
  const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
};
/**
 * Sendy Universe's moorings (layout-spiral.js: one land, the sea all round it): SKI.perIsland along every district's
 * stretch of the shore, each where the land meets the sea, just past the beach's foot (SKI.moor), a wade from the
 * waterline, nose out to sea; spread along its bearings, clear of what stands in the sea (layout.keepOut: the Jet Ski
 * Course; the stadiums out at sea and their bridges, stadiumsOf/bridgesOf) and of each other. None by the palace: it's inland. The same on every screen.
 */
export function shoreMoorings(layout, taken = []) {
  const out = [], [cx, cz] = layout.center, K = layout.keepOut ?? {};
  const here = stadiumsOf(layout), spans = bridgesOf(groundOf(layout), layout.stadiums);
  const lo = layout.beach.wide + SKI.moor[0], hi = layout.beach.wide + SKI.moor[1];
  const clear = (x, z) =>
    (K.circles ?? []).every(([kx, kz, R]) => Math.hypot(x - kx, z - kz) > R + 6) &&
    (K.boxes ?? []).every(([x0, z0, x1, z1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) > 6) &&
    (K.lines ?? []).every(([ax, az, bx, bz, r]) => segGap(x, z, ax, az, bx, bz) > r + 6) &&
    here.every((st) => Math.hypot(x - st.at[0], z - st.at[1]) > st.R + 6) &&
    spans.every((b) => segGap(x, z, b.ax, b.az, b.bx, b.bz) > 20) &&
    [...taken, ...out].every((m) => (m.x - x) ** 2 + (m.z - z) ** 2 > 22 * 22);
  for (const D of layout.districts)
    for (let n = 0, A = D.shore ?? D; n < SKI.perIsland; n++)
      for (let k = 0; k < 4 * A.w; k++) {
        // its bearing (a share of the district's stretch of the shore, then either side of it, as far as either end), out from the palace
        // to water deep enough
        const t = (A.w * (n + 1)) / (SKI.perIsland + 1) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
        if (t < 1 || t > A.w - 1) continue;
        const b = (A.a0 + t) * (Math.PI / 180);
        let x = 0, z = 0, f = -99;
        for (let r = layout.palace.rb; r < 480 && f < lo; r += 0.5) (x = cx + Math.sin(b) * r), (z = cz - Math.cos(b) * r), (f = layout.landAt(x, z));
        if (f < lo || f > hi || layout.regionAt(x, z) !== D.id || !clear(x, z)) continue;
        const gx = layout.landAt(x + 1, z) - layout.landAt(x - 1, z), gz = layout.landAt(x, z + 1) - layout.landAt(x, z - 1), yaw = Math.atan2(gx, gz);
        // (afloat bow to stern: no sand under either end, well clear of where the beach turns a ski back)
        if ([-1.6, 1.6].some((d) => layout.groundAt(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d) > WATER_Y - SKI.sand - 0.3)) continue;
        out.push({ x, z, yaw, region: D.id });
        break;
      }
  return out;
}

/** Where the rider sits on a hull (the player's position): the seat, turned with the hull's heading only. */
export function seatOf(h, out = {}) {
  out.x = h.x + Math.sin(h.yaw) * JET_SEAT.z;
  out.y = h.y + JET_SEAT.y;
  out.z = h.z + Math.cos(h.yaw) * JET_SEAT.z;
  return out;
}

/** No course (Send Royale's open sea): nothing in the way, nothing to say, nothing to keep. */
const NO_COURSE = { blocked: () => false, away: () => Infinity, ramps: [], buoys: [], moorings: [], say() {}, update() {}, dispose() {} };
export function createJetskis({ scene, layout, player, avatar, bus, interact, ocean, landAt = () => false, layer = null, bumps = null, stream = null, free = () => true, waterY = WATER_Y, spots = null, course: withCourse = true }) {
  const group = new THREE.Group();
  group.name = "jetskis";
  scene.add(group);
  const pos = player.pos, vel = player.vel, s = player.state;
  const course = withCourse ? createCourse({ scene, ocean, layer }) : NO_COURSE; // (Send Royale's sea has none)
  // the water ends at an island's rock or the ring of mountains' shore (landAt: ski/index.js), and at the course's dock
  const env = {
    surfaceAt: (x, z) => ocean.surfaceAt(x, z),
    blocked: (x, z) => ocean.fieldMin(x, z) < SKI.keepOff || (layout.groundAt?.(x, z) ?? -Infinity) > waterY - SKI.sand || landAt(x, z) || course.blocked(x, z),
    ramps: course.ramps,
    buoys: course.buoys,
    rng: Math.random,
  };

  // moorings: off each island, near its places (Sendy Universe: along its shore), the same on every screen; and the
  // course's own at its dock
  const moorings = spots ? spots.slice() : layout.land ? shoreMoorings(layout, course.moorings) : []; // (spots: given, kept live)
  for (const region of spots || layout.land ? [] : layout.regionIds) {
    const places = [...layout.places.values()].filter((p) => p.region === region);
    const rr = rng(Math.floor(hash01(`jetski:${region}`, 7) * 1e9));
    for (let n = 0; n < SKI.perIsland && places.length; n++) {
      const pl = places[Math.floor(rr() * places.length)];
      for (let k = 0; k < 900; k++) {
        const a = rr() * Math.PI * 2, d = 12 + rr() * 80;
        const x = pl.x + Math.cos(a) * d, z = pl.z + Math.sin(a) * d;
        const f = ocean.fieldMin(x, z);
        if (f < SKI.shore[0] || f > SKI.shore[1] || layout.regionAt(x, z) !== region) continue;
        if (moorings.some((m) => (m.x - x) ** 2 + (m.z - z) ** 2 < 30 * 30)) continue;
        moorings.push({ x, z, yaw: rr() * Math.PI * 2, region });
        break;
      }
    }
  }
  moorings.push(...course.moorings);
  const skis = moorings.map((m, i) => {
    const root = jetskiModel(i);
    root.rotation.order = "YXZ";
    group.add(root);
    const h = createHull({ x: m.x, y: waterY, z: m.z, yaw: m.yaw });
    h.rider = false;
    return { i, m, root, h, alone: 0, off: null, steer: 0, boost: false, fire: 0, lit: false };
  });
  // far off a merged stand-in, past that nothing (stream.js); the one you ride is always the real thing
  for (const k of skis) k.st = stream?.object(k.root, { id: `jetski:${k.i}`, share: `jetski:${k.i % 4}`, at: k.root.position, near: 70, far: 300, y: 10, cell: 0.05, pin: () => ride === k }) ?? null;
  // every ski is solid to every other vehicle (bump.js): all of them on this screen move when they're hit
  const bodies = skis.map((k) => ({ kind: "jet", h: k.h, moves: true }));
  const offBumps = bumps?.add(() => bodies) ?? null;

  // E: climb on one in reach, or step off the one you ride (the prompt outranks everything else then)
  let ride = null; // the ski you're on
  const set = new THREE.Vector3(); // where the ride last put you (a warp moves you elsewhere: the ride ends)
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `jetski:${k.i}`,
      at: () => k.root.position,
      radius: SKI.reach,
      verb: on ? "Step off" : "Ride",
      leave: on, // (riding: E is always this; what's here from the ride is F: interact.js)
      label: "Send Jet Ski",
      priority: on ? 6 : 0.2,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen),
      onInteract: () => (ride === k ? stepOff() : climbOn(k)),
    });
  }
  for (const k of skis) prompt(k);

  const mo = () => avatar?.motion ?? {};
  function climbOn(k) {
    if (ride || s.frozen) return;
    ocean.swim?.stop?.();
    if (s.flying) {
      s.flying = s.boost = s.sinking = false;
      s.climb = 0;
      bus.emit("flyStop", { landed: true, p: pos });
    }
    s.floating = s.roof = false;
    s.nitroT = 0;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const h = k.h;
    Object.assign(h, { rider: true, crashed: false, air: false, rpm: 0, ramp: null });
    if (h.y > waterY + 1) h.y = ocean.surfaceAt(h.x, h.z);
    s.ride = JET_ANIM.ride;
    prompt(k);
    place(k);
    pose(k, 0);
    rev({ at: pos });
    ocean.splash(h.x, h.z, 0.35);
    bus.emit("rideStart", { p: pos, ski: k.i });
  }
  /** Off into the sea beside it (or, thrown off, ahead of it): swim.js has you. */
  function stepOff({ thrown = false } = {}) {
    const k = ride;
    if (!k) return;
    ride = null;
    unmountWrap(k.root);
    s.ride = 0;
    const h = k.h;
    h.rider = false;
    h.crashed = false;
    h.rpm = 0;
    k.boost = false;
    prompt(k);
    mo().jet = 0;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
    const ox = thrown ? fx * 3 + rx * 0.8 : rx * 1.4, oz = thrown ? fz * 3 + rz * 0.8 : rz * 1.4;
    const surf = ocean.surfaceAt(h.x + ox, h.z + oz);
    pos.set(h.x + ox, surf - 1.1, h.z + oz);
    if (thrown) vel.set(h.vx * 0.4, -2, h.vz * 0.4);
    else vel.set(0, 0, 0);
    k.alone = 0;
    ocean.splash(pos.x, pos.z, thrown ? 0.8 : 0.4);
    bus.emit("rideStop", { p: pos, ski: k.i, thrown });
  }
  const seat = {};
  /** Puts you on its seat, facing its way. */
  function place(k) {
    const h = k.h;
    seatOf(h, seat);
    pos.set(seat.x, seat.y, seat.z);
    vel.set(h.vx, h.vy, h.vz);
    s.yaw = h.yaw;
    s.speed = 0; // sat on the seat: no walk cycle
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  // the rider's pose (avatar.js): sat on the hull, turned with it (its pitch and roll, and what you've flipped and
  // rolled it in the air), the bars in hand; a grab has you off the seat, hanging on
  function pose(k, steer, dt = 0) {
    const h = k.h, m = mo();
    k.grabK = (k.grabK ?? 0) + ((h.air && h.grabbing ? 1 : 0) - (k.grabK ?? 0)) * Math.min(1, dt * 9);
    m.jet = h.air ? 2 : 1;
    m.jetPitch = h.pitch + (h.air ? h.flip : 0);
    m.jetRoll = h.roll + (h.air ? h.twist : 0);
    m.jetYaw = 0;
    m.jetPose = k.grabK > 0.02 ? "superman" : null;
    m.jetPoseK = k.grabK;
    m.jetLean = clamp(speeds(h).u / 30, 0, 1) * 0.18 + (h.air ? 0.06 : 0);
    m.jetSteer = steer;
  }

  /** Something else moved you (a warp, a door, a portal): off you get, the ski stays where it was. */
  function lostRide() {
    const k = ride;
    ride = null;
    s.ride = 0;
    k.h.rider = false;
    k.boost = false;
    mo().jet = 0;
    prompt(k);
  }
  let events = [];
  /** player.hooks.ride: true while it moves you this frame. */
  function update(dt, input) {
    const k = ride;
    events = [];
    if (!k) return false;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false;
    const h = k.h;
    const thr = clamp(input.move.y, -1, 1), steer = clamp(input.move.x, -1, 1);
    const press = Boolean(input.jump);
    input.jump = false;
    k.boost = nitroStep(s, input, dt, bus, pos); // nitro: the rockets (the player's own gauge)
    const air = airKeys(input, steer);
    events = stepHull(h, dt, { thr, steer: air.steer, sport: Boolean(input.run), hop: press && !h.air, roll: air.roll, grab: air.grab, rocket: k.boost }, env);
    k.steer = h.bars; // (the bars on the model turn as the hull's do)
    // into another vehicle: the two bump; a head-on at speed throws you off
    const hits = bumps ? bumps.hit({ kind: "jet", h }) : [];
    for (const b of hits) if (b.hit > 1) ocean.splash(b.x, b.z, clamp(0.15 + b.hit * 0.03, 0.15, 0.6));
    if (hits.some((b) => b.hit > BUMP.crash)) {
      course.say("💥 Collision! You were thrown off: swim back, E climbs on", { kind: "bad", ms: 2400 });
      stepOff({ thrown: true });
      return true;
    }
    for (const e of events) {
      if (e.type === "splash") ocean.splash(e.x, e.z, e.size);
      else if (e.type === "air" && e.why !== "hop") rev({ at: pos, v: 0.5 });
      else if (e.type === "bump" || e.type === "shore") ocean.splash(h.x, h.z, 0.25);
    }
    if (events.some((e) => e.type === "crash")) {
      course.say("💦 Wipeout! The lanyard cut the engine: swim back, E climbs on", { kind: "bad", ms: 2400 });
      stepOff({ thrown: true });
      return true;
    }
    s.ride = jetAnimOf(h, k.boost);
    place(k);
    pose(k, k.steer, dt);
    return true;
  }
  player.hooks.ride = update;

  // the wake, the spray, the engine, and the ones left alone
  let wakeT = 0, humT = 0, turn = 0, owed = 0;
  const far = () => !ride && course.away(pos) > SKI.away && skis.every((k) => (pos.x - k.h.x) ** 2 + (pos.y - k.h.y) ** 2 + (pos.z - k.h.z) ** 2 > SKI.away * SKI.away);
  return {
    // (a match's own rules, Send Royale: royale/rides.js) each one's state by its spot (hullAt), the one you ride (rideIndex), off it
    hullAt: (i) => skis[i]?.h ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && stepOff()),
    update(dt, t, reduced) {
      // (also when another hook took you this frame and the ride's own never ran: a warp to the snow puts skis on first)
      if (ride && pos.distanceToSquared(set) > 9) lostRide();
      if ((turn = (turn + 1) % SKI.turns) && far()) return void (owed += dt);
      (dt = Math.min(1, dt + owed)), (owed = 0);
      for (const k of skis) {
        const h = k.h;
        if (k !== ride) {
          // left alone: it drifts to a stop and floats on the waves; after a while it's back at its mooring
          const near = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 < SKI.near * SKI.near;
          if (near) stepHull(h, Math.min(dt, 0.05), { thr: 0, steer: 0 }, env);
          if (near && bumps && Math.hypot(h.vx, h.vz) > 0.2) bumps.hit({ kind: "jet", h }); // (knocked, it drifts into others)
          else (h.y = ocean.surfaceAt(h.x, h.z)), (h.vx = h.vz = h.vy = 0), (h.air = false);
          const away = (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4;
          k.alone = away ? k.alone + dt : 0;
          const far = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 60 * 60;
          if (k.alone > SKI.home && far) Object.assign(h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, vx: 0, vz: 0, vy: 0, r: 0, air: false, pitch: 0, roll: 0 }), (k.alone = 0);
          k.steer *= Math.max(0, 1 - dt * 4);
        }
        k.root.position.set(h.x, h.y, h.z);
        const calm = reduced && k !== ride;
        k.root.rotation.set(calm ? 0 : -(h.pitch + (h.air ? h.flip : 0)), h.yaw, calm ? 0 : h.roll + (h.air ? h.twist : 0));
        if (k.root.userData.bars) k.root.userData.bars.rotation.y = -k.steer * 0.45;
        // the rockets: lit while nitro burns on the one you ride (eased in and out)
        const want = k === ride && k.boost ? 1 : 0;
        k.fire = (k.fire ?? 0) + (want - (k.fire ?? 0)) * Math.min(1, dt * (want ? 12 : 6));
        if (k.fire > 0.005 || k.lit) (burn(k.root, k.fire < 0.02 ? 0 : k.fire, t, reduced), (k.lit = k.fire >= 0.02));
      }
      const r = ride?.h;
      course.update(Math.min(dt, 0.05), t, r ? { h: r, events } : null, reduced);
      if (!r) return;
      const { u } = speeds(r);
      // under power: the wake behind, and the rooster tail of spray off the jet at speed
      if (!r.air && Math.abs(u) > 3) {
        wakeT -= dt;
        if (wakeT <= 0) {
          wakeT = reduced ? 0.5 : 0.1;
          const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
          ocean.ripple(r.x - fx * 1.9, r.z - fz * 1.9, clamp(Math.abs(u) / 25, 0.2, 0.9));
          if (!reduced && r.rpm > 0.35 && u > 8) ocean.splash(r.x - fx * 2.3, r.z - fz * 2.3, clamp(r.rpm * 0.22, 0.08, 0.2));
        }
      }
      // the engine's note follows the pump's revs
      humT -= dt;
      if (humT <= 0) (humT = 0.18), hum({ at: pos, rpm: r.rpm, air: r.air });
    },
    get riding() {
      return Boolean(ride);
    },
    /** Climbs on ski i (tests, the console). */
    board: (i) => skis[i] && climbOn(skis[i]),
    /** The ridden hull (tests, the console). */
    get hull() {
      return ride?.h ?? null;
    },
    course,
    /** The skis and their moorings (tests, and the map). */
    list: () => skis.map((k) => ({ i: k.i, x: k.h.x, z: k.h.z, mooring: { x: k.m.x, z: k.m.z }, region: k.m.region, ridden: k === ride })),
    dispose() {
      if (ride) stepOff();
      for (const k of skis) k.off?.();
      offBumps?.();
      if (player.hooks.ride === update) player.hooks.ride = null;
      scene.remove(group);
      course.dispose();
    },
  };
}

// a ski's engine: a quick rev (getting on, a launch) and its running note, made once the sounds are loaded (a browser
// only: not in the tests)
let chip = null;
function engine() {
  if (chip || typeof document === "undefined") return chip;
  chip = import("./sounds.js")
    .then(({ Chip }) => {
      Chip.define("jetski", (ctx, out, opts = {}) => {
        const t = ctx.currentTime, v = opts.v ?? 1;
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(70, t);
        o.frequency.exponentialRampToValueAtTime(190, t + 0.35);
        o.frequency.exponentialRampToValueAtTime(120, t + 0.6);
        f.type = "lowpass";
        f.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.22 * v, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.7);
      });
      // the running note: a low buzz rising with the revs (higher with the pump out of the water)
      Chip.define("jetHum", (ctx, out, { rpm = 0, air = false } = {}) => {
        const t = ctx.currentTime, f0 = 48 + rpm * 150 * (air ? 1.25 : 1);
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o2.type = "square";
        o.frequency.setValueAtTime(f0, t);
        o2.frequency.setValueAtTime(f0 * 0.5, t);
        f.type = "lowpass";
        f.frequency.value = 380 + rpm * 1100;
        const v = 0.025 + rpm * 0.05;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v, t + 0.04);
        g.gain.setValueAtTime(v, t + 0.17);
        g.gain.linearRampToValueAtTime(0.0001, t + 0.24);
        o.connect(f);
        o2.connect(f);
        f.connect(g).connect(out);
        o.start(t);
        o2.start(t);
        o.stop(t + 0.26);
        o2.stop(t + 0.26);
      });
      return Chip;
    })
    .catch(() => null);
  return chip;
}
const rev = (opts) => engine()?.then((c) => c?.play("jetski", opts));
const hum = (opts) => engine()?.then((c) => c?.play("jetHum", opts));
