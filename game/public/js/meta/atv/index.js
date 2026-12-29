// The Send ATVs and Sendy's Quadlands (UNIVERSE.md §4 "Sendy's Quadlands"): real 450 sport quads (atv/model.js) and the
// ATV trick park in the gap between Comet Ridge and Sunset Slopes (atv/site.js its ground, atv/scene.js as drawn).
//
// - In the park you're on a quad: step onto its dirt on foot (or ski in: the snow ends there) and yours is under you,
//   as a mountain bike is on the Shredlands' dirt; ride it out past the park's edge and it's put away, and you're on
//   foot (on the snow, on skis). E steps off it (you walk till you leave the park; E beside it gets you back on); after
//   a crash you're back on it a moment later.
// - Parked ATVs anyone can ride: a row on the park's staging plaza and a row of four at the foot of the Shredlands (on its
//   plaza, by the bike rack); none on the main islands (the owner's call, 2026-12-04). E climbs on, E again steps off;
//   left far from home for 3 minutes, one's back where it's parked.
// - The keys: W throttle (Shift pins it: a wheelie from low down, a power slide in a turn), S brake and reverse, A/D
//   steer, Space pops it; in the air A/D spin it, W lifts its nose and S drops it (pressed fresh in the air: a backflip,
//   a front flip), Z/X roll it, C grabs: the turning is yours, as on every vehicle (air.js). Nitro (W W, ⚡, RB) lights the rocket on its rack (rocket.js), as on every vehicle.
// - It rides on atv/physics.js (four wheels, a solid rear axle, the bike's air and landings). Walls, trunks and posts
//   stop it; into the sea at speed and you're off into the water. Every vehicle is solid to every other (bump.js).
//   Others see you on one through your animation code (93 riding, 94 in the air, 95 a crash, 96 + n what it's turning in the air (air.js airShow),
//   102 flipping, 103 on nitro; entities.js draws atvModel() under you, its rocket lit on 103).
// - The park is ground (colliders.ground), a mark on the minimap, an entry in the Menu (it takes you there), and one
//   piece to the distance streamer (stream.js): the real thing near, a merged stand-in from far off.
//
//   const atvs = createAtvs({ meta, hud, M, R, groundAt, ui, stopSki, busy, farOut, firstTime });   (ski/index.js: meta.atvs)
import * as THREE from "three";
import { ATV, atvSpeeds, createAtv, stepAtv } from "./physics.js";
import { airHint, airKeys, airShow } from "../air.js";
import { ATV_SEAT, atvModel } from "./model.js";
import { buildQuadlands } from "./scene.js";
import { holdLine } from "../edge.js";
import { burn, nitroStep } from "../rocket.js";
import { BUMP } from "../bump.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { WATER_Y } from "../waves.js";
import { hash01 } from "../layout.js";
import { createParked } from "../parked.js";
import { clamp } from "../../helpers.js";

export { ATV_SEAT, atvModel };
/** The animation codes a rider sends (game/meta/world.mjs ANIMS): riding, in the air, a crash, trick n, flipping, nitro. */
export const ATV_ANIM = { ride: 93, air: 94, crash: 95, trick: 96, flip: 102, nitro: 103 };
export const atvAnimOf = (h, boost = false) => (h.air && airShow(h) >= 0 ? ATV_ANIM.trick + airShow(h) : boost ? ATV_ANIM.nitro : h.air ? ATV_ANIM.air : ATV_ANIM.ride);
export const ATVS = { plaza: 4, gap: 2.7, reach: 2.8, home: 180, clear: 1.6, up: 1.2, out: 14 }; // (out: m past the dirt yours is put away)

/**
 * Where they're parked, the same on every screen: the park's row, and a row of four at the foot of each summer mountain,
 * on its plaza beside the bike rack (the Shredlands': the motorbikes' other side). None on the main islands.
 */
export function atvSpots({ Q = null, M = null, groundAt = () => 0 }) {
  const spots = [];
  for (const p of Q?.spots.row ?? []) spots.push({ ...p, where: Q.id });
  for (const A of M?.areas ?? []) {
    if (!A.spec?.summer || !A.spots?.hut) continue;
    const h = A.spots.hut, up = A.upRy ?? 0, ax = Math.cos(up), az = -Math.sin(up);
    for (let i = 0; i < ATVS.plaza; i++) {
      const o = 5.6 + i * ATVS.gap, x = h.x + ax * o + Math.sin(up) * 7, z = h.z + az * o + Math.cos(up) * 7; // (clear of the rack's last bike)
      spots.push({ x, z, y: groundAt(x, z), yaw: up, where: A.id });
    }
  }
  return spots;
}

/**
 * spots: where its ATVs stand, in place of the park's row (a World Kit world's own: kit/install.js); with no park there
 * (M.quad null) there's no park ground, map mark, Menu entry or ATV of your own.
 */
export function createAtvs({ meta, hud = null, M, R, groundAt, ui = null, stopSki = () => {}, busy = () => false, farOut = () => false, firstTime = null, spots = null, free = () => true, waterY = WATER_Y }) {
  const { player, avatar, bus, interact, scene, colliders } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const Q = M.quad;
  const [cx, cz] = M.center ?? [0, 0];
  const group = new THREE.Group();
  group.name = "atvs";
  scene.add(group);

  // --- the park: its ground under your feet, as drawn, on the map, in the Menu ------------------------------------------
  const ground0 = colliders.ground;
  if (Q) colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs);
    if (!Q.inside(x, z)) return g;
    const hq = Q.heightAt(x, z);
    return hq > g && hq <= footY + Math.max(step, 1) ? hq : g; // (a jump's face over your head is a wall)
  };
  const park = Q ? buildQuadlands(Q) : new THREE.Group();
  scene.add(park);
  const parkSt = Q ? (meta.stream?.object(park, { id: "quadlands", at: Q.center, r: Math.hypot(Q.len, Q.wid) / 2, y: Q.h0 + 12, near: 340, far: Infinity, cell: 2.5 }) ?? null) : null;
  const offMap = Q ? hud?.layers?.add({
    ground(g, v) {
      g.fillStyle = "rgba(150, 112, 70, 0.95)";
      g.strokeStyle = "rgba(30, 20, 50, 0.9)";
      g.lineWidth = Math.max(1, 1.2 * v.dpr);
      g.beginPath();
      Q.corners.forEach(([x, z], i) => (i ? g.lineTo(v.x(x), v.y(z)) : g.moveTo(v.x(x), v.y(z))));
      g.closePath();
      g.fill();
      g.stroke();
      if (v.ppm * Q.wid < 14 * v.dpr) return; // (zoomed out: just its patch)
      g.strokeStyle = "rgba(255, 236, 200, 0.85)";
      g.lineWidth = Math.max(1, v.ppm * 3);
      const a = [0, 0], b = [0, 0];
      for (const L of Q.lines) {
        Q.toWorld(-62, L.v, a);
        Q.toWorld(60, L.v, b);
        g.beginPath();
        g.moveTo(v.x(a[0]), v.y(a[1]));
        g.lineTo(v.x(b[0]), v.y(b[1]));
        g.stroke();
      }
    },
    labels(g, v) {
      const x = v.x(Q.center[0]), y = v.y(Q.center[1]), r = Math.max(4 * v.dpr, 9 * v.ppm);
      // a quad's mark: four wheels round a body
      g.fillStyle = "#c6f000";
      g.strokeStyle = "rgba(10,6,24,0.9)";
      g.lineWidth = 1.5 * v.dpr;
      g.beginPath();
      g.rect(x - r * 0.45, y - r * 0.7, r * 0.9, r * 1.4);
      g.fill();
      g.stroke();
      g.fillStyle = "#15151a";
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.fillRect(x + sx * r * 0.75 - r * 0.22, y + sy * r * 0.6 - r * 0.3, r * 0.44, r * 0.6);
    },
  }) : null;
  function toPark() {
    if (ride) stepOff({ away: true });
    stopSki();
    const p = Q.spots.warp;
    meta.fx?.warp?.(pos.x, pos.y, pos.z, "#c6f000");
    meta.snapTo([p.x, p.y + 0.1, p.z], p.yaw);
    meta.cam?.snap?.(player);
    meta.cam?.face?.(p.yaw + Math.PI);
    meta.fx?.warp?.(p.x, p.y, p.z, "#c6f000");
    bus.emit("teleport", { reason: "warp", p: pos, region: "ski" });
  }
  // (the Menu's entry takes you there: menu.js, a browser's)
  if (Q) import("../menu.js").then(({ Menu }) => Menu.register("quad", { open: () => toPark(), label: Q.name, sub: "The ATV trick park: kickers, a step-up, whoops, berms, a quarterpipe and a freestyle line" })).catch(() => {});

  // --- the ground an ATV rides: the park's dirt as it is; elsewhere from just over where it stands (a curb's fine, a
  // wall isn't): the islands, the bridges, the mountains --------------------------------------------------------------
  let at = 0;
  const tmp = new THREE.Vector3();
  const under = (x, z) => colliders.ground(x, z, at + 0.3, 0.45);
  const env = {
    heightAt: (x, z) => (Q?.inside(x, z) ? Q.heightAt(x, z) : Math.max(under(x, z), waterY - 3)),
    surfaceAt: (x, z) => {
      if (Q?.inside(x, z)) return "trail";
      if (!farOut(x, z)) return "road";
      if (M.summerAt(x, z)) {
        const t = M.trailAt(x, z);
        return t.trail && t.groomed > 0.5 ? (t.trail.rough ? "rough" : "trail") : "grass";
      }
      return M.sandAt(x, z) > 0.5 ? "grass" : M.onMountains(x, z) ? "snow" : "grass"; // (Sendy Beach's packed sand rides like grass)
    },
    blocked: (x, z) => {
      if (Q?.inside(x, z)) return false;
      if (under(x, z) < waterY + 0.25) return "sea";
      if (farOut(x, z) && R.treeAt?.(x, z)) return "tree";
      tmp.set(x, at, z);
      return colliders.push(tmp, 0.45, at, at + 1.3) ? "wall" : false;
    },
    vertAt: (x, z) => (Q ? Q.vertAt(x, z) : 0),
  };
  const make = (tint, number) => {
    const root = atvModel(tint, number);
    root.rotation.order = "YXZ";
    group.add(root);
    return root;
  };
  const atvs = (spots ?? atvSpots({ Q, M, groundAt })).map((m, i) => {
    const h = createAtv({ x: m.x, y: m.y, z: m.z, yaw: m.yaw });
    h.rider = false;
    const root = make(i, 21 + ((i * 29) % 78));
    root.position.set(m.x, m.y, m.z);
    root.rotation.set(0, m.yaw, 0);
    return { i, m, root, h, alone: 0, off: null, boost: false, fire: 0, lit: false };
  });
  // yours in the park: kept out of sight till you're on its dirt, in the colour others see you on (entities.js)
  const own = { i: atvs.length, m: null, own: true, used: false, tint: -1, root: null, h: createAtv({ x: Q?.center[0] ?? cx, z: Q?.center[1] ?? cz, y: Q?.h0 ?? 0 }), alone: 0, off: null, boost: false, fire: 0, lit: false };
  own.h.rider = false;
  const myId = () => String(window.metaSocial?.players?.youId ?? window.metaSocial?.link?.you?.id ?? "you");
  function dress() {
    const t = Math.floor(hash01(myId(), 5) * 4);
    if (own.root && own.tint === t) return;
    own.root?.removeFromParent();
    own.root = make(t, 1 + Math.floor(hash01(myId(), 9) * 99));
    own.root.visible = false;
    own.tint = t;
  }
  dress();
  atvs.push(own);
  // far off a merged stand-in, past that nothing (stream.js); the one you ride is always the real thing
  for (const k of atvs) if (!k.own) k.st = meta.stream?.object(k.root, { id: `atv:${k.i}`, share: `atv:${k.i % 4}`, at: k.root.position, near: 70, far: 320, cell: 0.06, pin: () => ride === k }) ?? null;
  for (const k of atvs) k.body = { kind: "atv", h: k.h, moves: true };
  const offBumps = meta.bumps?.add(() => atvs.filter((k) => !k.own || k.used).map((k) => k.body)) ?? null;

  let ride = null, walk = false, down = 0, told = false; // the one you ride; stepped off yours (walking); s till you're back on after a crash
  const set = new THREE.Vector3();
  function prompt(k) {
    k.off?.();
    const on = ride === k;
    k.off = interact.add({
      id: `atv:${k.i}`,
      at: () => k.root.position,
      radius: ATVS.reach,
      verb: on ? "Step off" : "Ride",
      leave: on, // (riding: E is always this; what's here from the ride is F: interact.js)
      label: k.own ? "your Send ATV" : "Send ATV",
      priority: on ? 6 : 0.35,
      enabled: () => (ride ? ride === k : free(k.i) && !s.frozen && !s.ride && (!k.own || k.used)),
      onInteract: () => (ride === k ? stepOff() : climbOn(k)),
    });
  }
  for (const k of atvs) prompt(k);

  const mo = () => avatar?.motion ?? {};
  function climbOn(k, { quiet = false } = {}) {
    if (ride || s.frozen || s.ride) return;
    if (k.own) (k.used = true), (walk = false), (down = 0);
    stopSki();
    if (s.flying) (s.flying = s.boost = s.sinking = false), (s.climb = 0), bus.emit("flyStop", { landed: true, p: pos });
    s.floating = s.roof = false;
    ride = k;
    mountWrap(k.root); // (your Vehicle wrap, if you wear one: wrap.js)
    const h = k.h;
    at = h.y;
    const g = env.heightAt(h.x, h.z);
    Object.assign(h, { rider: true, crashed: false, air: false, y: g, gy: g, vy: 0, cp: 0, tip: 0, tipV: 0, vert: null });
    s.ride = ATV_ANIM.ride;
    prompt(k);
    place(k);
    pose(k, 0);
    // the keys once per browser, as the skis do (Settings → Controls keeps every ride's keys)
    if (!told && (firstTime?.("atvTold") ?? true)) {
      ui?.flash?.(`🏁 W throttle (Shift pins it: a wheelie, a power slide) · S brake, reverse · A/D steer · Space pop · ${airHint} · W W (or ⚡) nitro · E steps off`);
    }
    told = true;
    if (!quiet) rev({ at: pos, v: 1 });
    bus.emit("rideStart", { p: pos, atv: k.i });
  }
  /** Off it, beside it (or, thrown off, ahead of it); yours put away when you've left the park (away). */
  function stepOff({ thrown = false, away = false } = {}) {
    const k = ride;
    if (!k) return;
    ride = null;
    unmountWrap(k.root);
    if (k.own) (k.used = !away), (walk = !away && !thrown), (down = thrown ? ATVS.up : 0);
    s.ride = 0;
    const h = k.h;
    Object.assign(h, { rider: false, crashed: false, pedal: 0, brake: 0, wheelie: 0, tip: 0, tipV: 0, lean: 0 });
    k.boost = false;
    prompt(k);
    unpose();
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), rx = -fz, rz = fx;
    const ox = away ? 0 : thrown ? fx * 2.2 + rx * 0.9 : rx * 1.3, oz = away ? 0 : thrown ? fz * 2.2 + rz * 0.9 : rz * 1.3;
    const x = h.x + ox, z = h.z + oz;
    at = h.y;
    pos.set(x, Math.max(env.heightAt(x, z), waterY), z);
    if (thrown || away) vel.set(h.vx * 0.3, 0, h.vz * 0.3);
    else vel.set(0, 0, 0);
    s.grounded = true;
    s.groundY = pos.y;
    k.alone = 0;
    bus.emit("rideStop", { p: pos, atv: k.i, thrown });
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
    seat.x = h.x + Math.sin(h.yaw) * ATV_SEAT.z;
    seat.z = h.z + Math.cos(h.yaw) * ATV_SEAT.z;
    pos.set(seat.x, h.y - h.sus * 0.6 + ATV_SEAT.y, seat.z);
    vel.set(h.vx, h.vy, h.vz);
    s.yaw = h.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  // the rider's pose (avatar.js): sat astride, up on the pegs in the air (and in a wheelie), hung off the inside of a
  // turn, a trick's pose; a whip lays quad and rider over together
  let stand = 0;
  function pose(k, dt) {
    const h = k.h, m = mo();
    stand += ((h.air || h.wheelie > 0.15 ? 1 : 0) - stand) * Math.min(1, dt * 6);
    m.jet = h.air ? 2 : 1;
    m.jetSeat = ATV_SEAT;
    m.jetStand = stand;
    m.jetPitch = h.pitch + h.flip;
    m.jetRoll = h.roll + (h.air ? h.twist : 0) - h.lean * 0.22;
    m.jetYaw = 0;
    m.jetPose = (k.grabK ?? 0) > 0.02 ? "superman" : null; // (a grab: off the seat, hanging on to it)
    m.jetPoseK = k.grabK ?? 0;
    m.jetLean = 0.2 + clamp(atvSpeeds(h).u / 30, 0, 1) * 0.14;
    m.jetSteer = clamp(h.bars / ATV.steer[0], -1, 1);
  }
  function lostRide() {
    const k = ride;
    ride = null;
    if (k.own) k.used = false; // (a warp took you: yours is put away)
    s.ride = 0;
    k.h.rider = false;
    k.boost = false;
    unpose();
    prompt(k);
  }
  /** Could yours be under you now? On the park's dirt, on foot, not walking it. */
  function wantsOwn(dt) {
    down = Math.max(0, down - dt);
    const inPark = Boolean(Q?.inside(pos.x, pos.z, -1.5));
    if (!inPark) walk = false;
    if (walk || down > 0 || !inPark || busy() || s.frozen || s.ride || s.flying || s.swim || !player.grounded) return false;
    return Boolean(Q) && Math.abs(pos.y - Q.heightAt(pos.x, pos.z)) < 0.6;
  }
  /** Yours under you at (x, z), facing yaw, rolling at v, and you on it. */
  function mount(x, z, yaw, v = 0, opts) {
    if (ride || s.frozen || s.ride) return false;
    dress();
    prompt(own);
    Object.assign(own.h, { x, z, yaw, y: env.heightAt(x, z), vx: Math.sin(yaw) * v, vz: Math.cos(yaw) * v, vy: 0, pitch: 0, roll: 0, lean: 0, r: 0, bars: 0, sus: 0, susV: 0 });
    climbOn(own, opts);
    return ride === own;
  }
  const pH = { x: 0, y: 0, z: 0 }, vH = { x: 0, y: 0, z: 0 };
  /** player.hooks.atv: true while it moves you this frame. */
  function update(dt, input) {
    if (!ride && !(wantsOwn(dt) && mount(pos.x, pos.z, player.yaw ?? s.yaw ?? 0, Math.min(6, Math.hypot(vel.x, vel.z)), { quiet: told }))) return false;
    const k = ride;
    if (pos.distanceToSquared(set) > 9) return lostRide(), false;
    const h = k.h;
    const thr = clamp(input.move.y, -1, 1), steer = clamp(input.move.x, -1, 1);
    const press = Boolean(input.jump), air = airKeys(input, steer);
    input.jump = false;
    at = h.y;
    k.boost = nitroStep(s, input, dt, bus, pos); // nitro: the rocket (the player's own gauge)
    const events = stepAtv(h, dt, { thr, steer: air.steer, sprint: Boolean(input.run), hop: press && !h.air, roll: air.roll, grab: air.grab, rocket: k.boost }, env);
    k.grabK = (k.grabK ?? 0) + ((h.air && h.grabbing ? 1 : 0) - (k.grabK ?? 0)) * Math.min(1, dt * 9);
    k.thr = thr;
    Object.assign(pH, { x: h.x, y: h.y, z: h.z });
    Object.assign(vH, { x: h.vx, y: h.vy, z: h.vz });
    if (farOut(h.x, h.z) && holdLine(pH, vH, cx, cz)) (h.x = pH.x), (h.z = pH.z), (h.vx = vH.x), (h.vz = vH.z), bus.emit("border", { p: pH });
    const hits = meta.bumps ? meta.bumps.hit({ kind: "atv", h }) : [];
    if (hits.some((b) => b.hit > BUMP.crash * 0.8)) {
      ui?.flash?.("💥 Collision! Off you come: E gets back on", "bad");
      stepOff({ thrown: true });
      return true;
    }
    for (const e of events) {
      if (e.type === "land" && e.pts > 0 && (e.label !== "Air" || e.air > 0.6)) ui?.trick?.({ label: e.label, clean: e.clean, pts: e.pts, send: e.send });
      else if (e.type === "land" && e.sketchy) ui?.flash?.("😬 Sketchy! Came down sideways and swung it straight");
    }
    const crash = events.find((e) => e.type === "crash");
    // into the sea at speed, off the quad the island's edge stops (a plain bump at a crawl)
    if (h.y < waterY + 0.2 || crash) {
      const why = crash?.why ?? "sea";
      ui?.flash?.({ side: "💥 Down on its side!", nose: "💥 Nosed in!", flat: "💥 Cased it!", roll: "🙃 Rolled it!", tree: "🌲 Tree!", wall: "🧱 Wall!", sea: "🌊 Into the sea! Swim back:" }[why]?.concat(k.own ? " Back on in a moment" : " E gets back on") ?? "💥 Crashed! E gets back on", "bad");
      if (h.y < waterY + 0.2) Object.assign(h, { y: waterY + 0.3, vx: 0, vz: 0, vy: 0, air: false });
      stepOff({ thrown: true });
      return true;
    }
    s.ride = atvAnimOf(h, k.boost);
    place(k);
    pose(k, dt);
    // yours: ridden out past the park's edge, it's put away (on the snow the skis go on: ski/index.js)
    if (k.own && Q && !h.air && !Q.inside(h.x, h.z, ATVS.out)) {
      stepOff({ away: true });
      ui?.flash?.(`🏁 Out of ${Q.name}: your quad's parked there`);
    }
    return true;
  }
  player.hooks.atv = update;

  const lot = createParked(); // (those nobody's on)
  let humT = 0;
  return {
    // (a match's own rules, Send Royale: royale/rides.js) each one's state by its spot (hullAt), the one you ride (rideIndex), off it
    hullAt: (i) => atvs[i]?.h ?? null,
    rideIndex: () => (ride ? ride.i : -1),
    getOff: () => void (ride && stepOff()),
    park: Q,
    update(dt, t, reduced) {
      if (ride && pos.distanceToSquared(set) > 9) lostRide();
      lot.next();
      for (const k of atvs) {
        if (k !== ride && !k.own && lot.rests(k)) continue;
        const h = k.h;
        if (k.own) {
          dress();
          k.root.visible = k.used;
          if (!k.used) continue;
          // left lying in the park while you walk; far from it (a warp, a flight out), it's put away
          if (k !== ride && (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 90 * 90) (k.used = false), (walk = false);
        }
        if (k !== ride) {
          // let go of moving, it rolls to a stop on its parking brake; a while later, far from you, back where it's parked
          at = h.y;
          if (h.air || Math.hypot(h.vx, h.vz) > 0.05) stepAtv(h, Math.min(dt, 0.05), { thr: 0, steer: 0 }, env), meta.bumps?.hit({ kind: "atv", h });
          else (h.y = h.gy = env.heightAt(h.x, h.z)), (h.vx = h.vz = h.vy = 0), (h.air = false), (h.sus = h.susV = 0);
          if (k.m) {
            const away = (h.x - k.m.x) ** 2 + (h.z - k.m.z) ** 2 > 4, far = (pos.x - h.x) ** 2 + (pos.z - h.z) ** 2 > 100 * 100;
            k.alone = away ? k.alone + dt : 0;
            if ((k.alone > ATVS.home && far) || h.y < waterY - 1) Object.assign(h, { x: k.m.x, z: k.m.z, yaw: k.m.yaw, y: k.m.y, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, lean: 0, r: 0, air: false }), (k.alone = 0);
          }
        }
        k.root.position.set(h.x, h.y - h.sus * 0.6, h.z);
        k.root.rotation.set(-(h.pitch + h.flip), h.yaw, h.roll + (h.air ? h.twist : 0));
        const ud = k.root.userData, u = atvSpeeds(h).u;
        if (ud.front) ud.front.rotation.y = h.bars * 1.25;
        for (const kn of ud.knuckles ?? []) if (kn) kn.rotation.y = h.bars;
        (ud.wheels ?? []).forEach((w, j) => w && (w.rotation.x += ((j > 1 && k === ride && k.thr > 0.5 && h.slide > 0.3 ? Math.max(u, 9) : u) / ud.radii[j]) * dt));
        (ud.holders ?? []).forEach((hd, j) => hd && (hd.position.y = ud.radii[j] + h.sus * 0.6)); // (the wheels stay on the ground as the body sits down)
        // the rocket: lit while nitro burns on the one you ride (eased in and out)
        const want = k === ride && k.boost ? 1 : 0;
        k.fire += (want - k.fire) * Math.min(1, dt * (want ? 12 : 6));
        if (k.fire > 0.005 || k.lit) (burn(k.root, k.fire < 0.02 ? 0 : k.fire, t, reduced), (k.lit = k.fire >= 0.02));
        lot.seen(k, k !== ride && !k.alone && !k.lit && k.fire < 0.005 && !h.sus && !h.susV);
      }
      const r = ride?.h;
      if (!r) return;
      ui?.readout?.({ speed: Math.hypot(r.vx, r.vz), trail: null, air: r.air && r.airT > 0.12 ? r.airT : 0, spin: 0, grab: Boolean(r.grabbing) });
      // the engine's note: through the gears with the speed, up with the throttle; dirt off the back tyres under power
      // and in a slide
      humT -= dt;
      if (humT <= 0) {
        humT = 0.15;
        const u = Math.abs(atvSpeeds(r).u), gear = (u / ATV.spinOut) * 5, inGear = gear >= 4.8 ? 1 : gear % 1;
        hum({ at: pos, rpm: clamp(0.16 + (ride.thr > 0 ? 0.3 + 0.55 * inGear : 0.22 * inGear), 0, 1), air: r.air });
      }
      if (!reduced && !r.air && (ride.thr > 0.5 || r.slide > 0.3) && Math.random() < dt * (r.slide > 0.3 ? 40 : 22)) {
        const dirt = Q?.inside(r.x, r.z) || M.summerAt(r.x, r.z) ? "#8a6a45" : farOut(r.x, r.z) ? "#e8f0ff" : "#b9b3a6";
        for (const sx of [-1, 1]) meta.fx?.sparks?.(r.x - Math.sin(r.yaw) * 0.8 + Math.cos(r.yaw) * 0.5 * sx, r.y + 0.15, r.z - Math.cos(r.yaw) * 0.8 - Math.sin(r.yaw) * 0.5 * sx, dirt, 2);
      }
    },
    get riding() {
      return Boolean(ride);
    },
    get hull() {
      return ride?.h ?? null;
    },
    get ownOut() {
      return own.used;
    },
    /** Off it (a lift's loading spot: ATVs don't ride the chairs). */
    stepOff: () => stepOff(),
    /** To the park's staging plaza (the Menu's entry). */
    toPark,
    env, // (the ground it rides: tests, the console)
    /** Climbs on ATV i (tests, the console). */
    board: (i) => atvs[i] && climbOn(atvs[i]),
    list: () => atvs.map((k) => ({ i: k.i, x: k.h.x, y: k.h.y, z: k.h.z, where: k.m?.where ?? "own", own: Boolean(k.own), out: !k.own || k.used, ridden: k === ride })),
    dispose() {
      if (ride) stepOff();
      for (const k of atvs) (k.off?.(), k.st?.remove?.());
      offBumps?.();
      offMap?.();
      parkSt?.remove?.();
      colliders.ground = ground0;
      if (player.hooks.atv === update) player.hooks.atv = null;
      scene.remove(group, park);
    },
  };
}

// the engine: a blip as it fires up, and a big single's thump with the revs (a browser only)
let chip = null;
function engine() {
  if (chip || typeof document === "undefined") return chip;
  chip = import("../sounds.js")
    .then(({ Chip }) => {
      Chip.define("atvRev", (ctx, out, { v = 1 } = {}) => {
        const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(46, t);
        o.frequency.exponentialRampToValueAtTime(150, t + 0.25);
        o.frequency.exponentialRampToValueAtTime(58, t + 0.65);
        f.type = "lowpass";
        f.frequency.value = 760;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.2 * v, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.72);
      });
      Chip.define("atvHum", (ctx, out, { rpm = 0, air = false } = {}) => {
        // a big single's firing pulses: a low sawtooth chopped by a square at its firing rate, through a lowpass
        const t = ctx.currentTime, f0 = 26 + rpm * 96 * (air ? 1.15 : 1);
        const o = ctx.createOscillator(), lfo = ctx.createOscillator(), amp = ctx.createGain(), lg = ctx.createGain(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(f0 * 2, t);
        lfo.type = "square";
        lfo.frequency.setValueAtTime(f0, t);
        lg.gain.value = 0.5;
        amp.gain.value = 0.5;
        lfo.connect(lg).connect(amp.gain);
        f.type = "lowpass";
        f.frequency.value = 320 + rpm * 1100;
        f.Q.value = 2.4;
        const v = 0.035 + rpm * 0.055;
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
const rev = (opts) => engine()?.then((c) => c?.play("atvRev", opts));
const hum = (opts) => engine()?.then((c) => c?.play("atvHum", opts));
