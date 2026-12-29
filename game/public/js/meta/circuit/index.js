// The Send Sky Circuit (UNIVERSE.md §4 "The Send Sky Circuit"): a neon race track all the way round the world, seventeen Send
// supercars in its garage, laps timed, races of up to eight, a fastest-lap board.
// - The track (track.js: its line, deck, apron, gates, grid) drawn by scene.js; walkers stand on its deck and its
//   apron (colliders.ground), its barriers stop them (colliders.push); on it you're in the world's `circuit` shard
//   (meta.netRegion), where everyone on it sees everyone else.
// - The garage on the apron: the seventeen cars (cars.js, drawn by model.js) turning on their podiums. E at one drives it out
//   of the garage, in the paint you last picked for it; step onto the deck on foot anywhere and you're put in a car where you
//   stand (the last you chose, else the Send Nightfall V12; after E you walk till you step off it); the 🏁 Send Garage desk (and Menu → 🏁 Send Sky Circuit) opens the
//   sheet: the cars with their numbers and paints, the fastest laps, races, how to drive.
// - Driving (player.hooks.car, ahead of every other vehicle): drive.js steps the car on physics.js (Send Racing's page
//   drives with the same); W/S throttle and brake (held at a stop, reverse), A/D steer, Space the handbrake, nitro (W W,
//   ⚡, RB) lights the rockets in its tail (rocket.js: 3 s of fire and a push), C puts it back on the track, E gets out
//   (it waits where you left it). The camera rides behind it (camera.js chase); its engine sings (sound.js); smoke off
//   sliding tyres. Every car is solid to every vehicle (bump.js "car"). Others see your car through your card's `car`
//   and the codes 66–69 (entities.js).
// - Laps: crossing the line starts the clock, the 16 gates in order, the line again ends it; the dash and the clock
//   show it, the sector against your best. A Send ID's laps are the server's (game/meta/circuit.mjs times them from
//   the moves it kept: the `circuitLap` it sends back is the word); a guest's best stays in this browser.
// - Races: the server's (`circuitRace`): drive up to the start line, E takes a box on the grid (your car's put in it);
//   everyone says Go (F again, or the card's Go) → 3, 2, 1, Send It! → 3 laps, the first home wins.
// - The kit (kit.js): boost pads push you; drive through a Send crate for an item, Q (or tap it) to use it.
// - The minimap: the track in its rainbow, the start and the garage (hud3d.js `layers`).
//
//   const c = installCircuit({ meta, hud, layer });   c.update(dt, t, reduced) every frame;  window.metaCircuit (tests, on a test server only: testhooks.js)
import { SEE } from "../../vr/see.js";
import * as THREE from "three";
import { TRACK, CIRCUIT, CIRCUIT_REGION, HITS, crossAt } from "./track.js";
import { CARS, CAR_ANIM, PAINTS, carById, cleanCar } from "./cars.js";
import { createCar, placeCar, speeds, stepCar } from "./physics.js";
import { carInput, chasePose, driveStep, padPush } from "./drive.js";
import { carModel } from "./model.js";
import { createCockpit } from "./cockpit.js";
import { buildCircuit } from "./scene.js";
import { createKit } from "./kit.js";
import { NPC_LEVELS, NPC_MAX } from "./npc.js";
import { carNumbers, createCircuitHud, fmt } from "./hud.js";
import { createCarSound } from "./sound.js";
import { NITRO, burn } from "../rocket.js";
import { CAR_SEAT } from "../entities.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { nightNow } from "../neon.js";
import { PAL, neon, toy } from "../mats.js";
import { RACING as RACING_PAGE } from "../../routes.js";
import { mountWrap, unmountWrap } from "../wrap.js";
import { showResults } from "../../results/sheet.js";
import { celebrate } from "../../engine/celebrate.js";
import { circuitSheet } from "../../results/games.js";
import { normalizeHex } from "../../hex.js";
import { busyWhile } from "../../engine/rejoin.js";
import { WAIT, createWait } from "../wait.js";
import { TEST_SERVER, expose } from "../../testhooks.js";
import { clamp } from "../../helpers.js";

const STORE = "meta.circuit"; // a guest's best laps here (and everyone's last car), this browser's
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
const keep = (o) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(o));
  } catch {}
};

/** A car's setup as `saved` (load()) has it, or its factory one. */
function setupIn(saved, id) {
  const c = carById(id) ?? CARS[0], k = saved.cars?.[c.id];
  return cleanCar({ id: c.id, paint: k?.paint ?? saved.paints?.[c.id], mods: k?.mods });
}
/** In VR, before the install: the garage's cars built one at a time, so the waiting room never stands still for all of them. */
export async function warmCars() {
  const saved = SEE.rest && load();
  for (const c of CARS) {
    if (!SEE.rest) return;
    const cfg = setupIn(saved, c.id);
    carModel(c.id, cfg.paint, cfg.mods);
    await SEE.rest();
  }
}
export function installCircuit({ meta, hud = null, layer }) {
  if (typeof document !== "undefined" && !document.querySelector('link[href="/css/meta-circuit.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-circuit.css" }));
  const T = TRACK, C = CIRCUIT;
  const { player, bus, interact, scene, colliders, cam } = meta;
  const pos = player.pos, vel = player.vel, s = player.state;
  const sc = buildCircuit({ scene, T, colliders, stream: meta.stream });
  const [cx, cz] = C.center;
  const near = (x, z) => {
    const r2 = (x - cx) ** 2 + (z - cz) ** 2;
    return r2 > 470 * 470 && r2 < 610 * 610;
  };

  // --- walking on it ---------------------------------------------------------------------------------------------------
  const DW = {}, DP = {}, DA = {};
  let hintW = -1;
  const ground0 = colliders.ground, push0 = colliders.push;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs);
    if (!near(x, z)) return g;
    const d = T.deckAt(x, z, hintW, DW);
    if (d.i >= 0) hintW = d.i;
    if (!d.on || d.y > footY + step) return g;
    return d.y > g ? d.y : g;
  };
  const was = new THREE.Vector3();
  colliders.push = (p, r, footY, headY, step) => {
    let hit = push0(p, r, footY, headY, step);
    if (!near(p.x, p.z)) return hit;
    const d = T.deckAt(p.x, p.z, hintW, DP);
    if (d.i < 0 || footY < d.y - 0.6 || footY > d.y + C.wall - 0.05) return hit; // (over the barrier's top: you hop it)
    const a = Math.abs(d.off), face = T.half + 0.2, sd = Math.sign(d.off) || 1;
    if (a > face - r && a < face + r && T.wallAt(d.s, d.off) != null) {
      was.copy(p);
      const to = a < face ? face - r : face + r; // (back to whichever side of it you were on)
      p.x += d.rx * sd * (to - a);
      p.z += d.rz * sd * (to - a);
      if (p === pos) {
        const nx = p.x - was.x, nz = p.z - was.z, k = Math.hypot(nx, nz);
        if (k > 1e-6) {
          const vn = (vel.x * nx + vel.z * nz) / k;
          if (vn < 0) (vel.x -= (nx / k) * vn), (vel.z -= (nz / k) * vn);
        }
      }
      hit = true;
    }
    return hit;
  };

  // --- the circuit's shard of the world -----------------------------------------------------------------------------
  let onIt = false, wasOn = false, regionAt = -9;
  const net0 = meta.netRegion;
  meta.netRegion = () => (net0?.() ?? null) || (onIt ? CIRCUIT_REGION : null);
  const DR = {};
  function onCircuitNow() {
    if (driving) return true;
    if (!near(pos.x, pos.z)) return false;
    const d = T.deckAt(pos.x, pos.z, hintW, DR);
    return d.i >= 0 && (d.on || Math.abs(d.off) < T.half + 8) && Math.abs(pos.y - d.y) < 25;
  }

  // --- your car ----------------------------------------------------------------------------------------------------
  const saved = load();
  saved.paints ??= {};
  saved.cars ??= {}; // each car's Pit Stop setup here: { paint, mods }
  /** A car's setup (paint and mods) as you last left it at the Pit Stop, or its factory one. */
  const configOf = (id) => setupIn(saved, id);
  let mine = null; // { spec, paint, car, root, fire, lit, wheelsR, hull, offInteract }
  let driving = false;
  const set = new THREE.Vector3();
  const snd = createCarSound();
  const link = () => window.metaSocial?.link;
  const guest = () => !link()?.open || Boolean(link()?.you?.guest);
  const hull = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, r: 0 }; // (bump.js's view of your car: its yaw rate the other way round)
  const bodies = [];
  const offBumps = meta.bumps?.add(() => bodies) ?? null;
  const syncBodies = () => {
    bodies.length = 0;
    if (mine && !driving) bodies.push({ kind: "car", h: mine.car, moves: false });
  };

  function newCar(id, paint, at, mods) {
    const spec = carById(id) ?? CARS[0];
    const root = carModel(spec.id, paint, mods);
    root.rotation.order = "YXZ";
    scene.add(root);
    return { spec, paint, mods: root.userData.mods, car: createCar(spec, at), root, fire: 0, lit: false, smokeT: 0, flameT: 0 };
  }
  function dropCar() {
    if (!mine) return;
    mine.offInteract?.();
    mine.cockpit?.dispose();
    scene.remove(mine.root);
    mine = null;
    seatNow();
    syncBodies();
  }
  /**
   * Into car `id` (cars.js) in paint `paint` (PAINTS index) with `mods` (the Pit Stop's; null: as you last left it): out of
   * the garage (or at `spot`), or swapped where you drive.
   */
  function drive(id, paint = null, spot = null, mods = null) {
    const spec = carById(id) ?? CARS[0], cfg = configOf(spec.id);
    paint = Number.isInteger(paint) && paint >= 0 && paint < PAINTS.length ? paint : (normalizeHex(paint) ?? cfg.paint); // (a preset, or your own colour)
    mods = cleanCar({ id: spec.id, mods: mods ?? cfg.mods }).mods;
    saved.cars[spec.id] = { paint, mods };
    saved.last = { id: spec.id, paint };
    keep(saved);
    restyleShowroom(spec.id);
    const c0 = mine?.car;
    const at = driving && c0 ? { x: c0.x, y: c0.y, z: c0.z, yaw: c0.yaw } : spot ?? { ...T.exit };
    const v = driving && c0 ? [c0.vx, c0.vz] : [0, 0];
    if (driving) getOut({ quiet: true });
    dropCar();
    mine = newCar(spec.id, paint, at, mods);
    [mine.car.vx, mine.car.vz] = v;
    if (!driving) leaveFlight();
    getIn();
    if (!guest()) link()?.send({ t: "circuit", k: "car", car: { id: spec.id, paint, mods } });
  }
  /** The Pit Stop's changes to the car you're in (or the one parked): a new paint or mods on it, where it stands. */
  function restyle(paint, mods) {
    if (!mine) return;
    mods = cleanCar({ id: mine.spec.id, mods }).mods;
    saved.cars[mine.spec.id] = { paint, mods };
    saved.last = { id: mine.spec.id, paint };
    keep(saved);
    restyleShowroom(mine.spec.id);
    mine.cockpit?.dispose(), (mine.cockpit = null); // (its inside wears the car's paint too: built again)
    scene.remove(mine.root);
    mine.root = carModel(mine.spec.id, paint, mods);
    mine.root.rotation.order = "YXZ";
    if (driving) mountWrap(mine.root);
    scene.add(mine.root);
    mine.paint = paint;
    mine.mods = mine.root.userData.mods;
    mine.lit = false;
    if (!guest()) link()?.send({ t: "circuit", k: "car", car: { id: mine.spec.id, paint, mods } });
  }
  function leaveFlight() {
    meta.ocean?.swim?.stop?.();
    if (s.flying) {
      s.flying = s.boost = s.sinking = false;
      s.climb = 0;
      bus.emit("flyStop", { landed: true, p: pos });
    }
    s.floating = s.roof = false;
  }
  function getIn() {
    if (!mine) return;
    leaveFlight();
    driving = true;
    mountWrap(mine.root); // (your Vehicle wrap, if you wear one: wrap.js)
    s.nitroT = 0;
    s.ride = CAR_ANIM.drive;
    // E is always the way out (leave: interact.js); the start line's Race and Go and the pit's Pit stop are what's here
    // from the car, F (fromRide), so a Go pressed twice never drops you out of it
    mine.offInteract?.();
    mine.offInteract = interact.add({ id: "circuit:mine", at: () => mine?.root.position, radius: 3.4, verb: "Get out", label: mine.spec.name, priority: 7, enabled: () => driving, leave: () => driving, onInteract: () => getOut() });
    s.inCar = true;
    place();
    syncBodies();
    // the controls once a session (never over a race): after that just the car's name, a moment
    const racing = race && race.state !== "done" && Boolean(meRacer());
    if (!told && !racing) (told = true), store("meta.circuit.told"), hudUi.flash(`🏎️ ${mine.spec.name}: W go · S brake · Space handbrake · W W nitro · E out (then walk) · F races at the start line`, "good", 3600);
    else if (!racing) hudUi.flash(`🏎️ ${mine.spec.name}`, "good", 1200);
    walking = false;
    lapReset();
    bus.emit("rideStart", { p: pos, car: mine.spec.id });
  }
  /** Out beside it (it waits there: E gets you back in). */
  function getOut({ quiet = false } = {}) {
    if (!driving || !mine) return;
    driving = false;
    unmountWrap(mine.root);
    s.ride = 0;
    s.inCar = false;
    cam.chase(null);
    snd.stop();
    hudUi.drive(null);
    seatNow();
    const c = mine.car, lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw); // (its left side)
    const x = c.x + lx * 2.1, z = c.z + lz * 2.1;
    const d = T.deckAt(x, z, c.hint, {});
    pos.set(x, d.on ? d.y + 0.05 : c.y + 0.2, z);
    vel.set(0, 0, 0);
    mine.offInteract?.();
    mine.offInteract = interact.add({ id: "circuit:mine", at: () => mine?.root.position, radius: 3.4, verb: "Drive", label: mine.spec.name, priority: 2, enabled: () => !driving && !s.frozen, onInteract: () => getIn() });
    syncBodies();
    lap = null;
    walking = !quiet; // (got out: walk the deck freely till you step off it)
    if (!quiet) bus.emit("rideStop", { p: pos, car: mine.spec.id });
  }
  /**
   * Onto the deck on foot: into your car where you stand, facing the way round (the one you last drove or chose in the
   * garage, else the Send Nightfall V12: every car on the same physics). Your parked car, if it's right here, instead.
   */
  function autoDrive(d) {
    if (mine && (mine.car.x - pos.x) ** 2 + (mine.car.z - pos.z) ** 2 < 36) return getIn();
    const id = carById(saved.last?.id) ? saved.last.id : CARS[0].id; // (the Send Driftline, to start)
    leaveFlight();
    drive(id, null, { x: pos.x, y: d.y, z: pos.z, yaw: d.yaw });
  }
  // from your own eyes (first person) you sit in the car's own inside (cockpit.js), built the first time you look out of it
  let nearWas = 0;
  const lamp = new THREE.Vector3();
  function seatNow() {
    const on = driving && Boolean(mine) && cam.view === "first" && !cam.state.photo, lens = meta.camera;
    if (on && !mine.cockpit) mine.cockpit = createCockpit(mine.spec.id, { paint: mine.root.userData.color, mods: mine.root.userData.mods, low: (meta.engine?.tier ?? 2) < 2, hands: meta.avatar?.tints?.primary }), mine.root.add(mine.cockpit.root);
    mine?.cockpit?.show(on);
    if (on !== nearWas > 0) on ? ((nearWas = lens.near), (lens.near = 0.1)) : ((lens.near = nearWas), (nearWas = 0)), lens.updateProjectionMatrix(), document.documentElement.classList.toggle("in-car", on);
    if (meta.auras) meta.auras.seat = on ? lamp.set(mine.car.x + Math.sin(mine.car.yaw) * 9, mine.car.y + 4, mine.car.z + Math.cos(mine.car.yaw) * 9) : null;
    return on ? mine.cockpit : null;
  }
  /** Something else moved you (a warp, a door): out of it, the car stays where it was. */
  function lostCar() {
    driving = false;
    s.ride = 0;
    s.inCar = false;
    cam.chase(null);
    snd.stop();
    hudUi.drive(null);
    seatNow();
    mine?.offInteract?.();
    if (mine) mine.offInteract = interact.add({ id: "circuit:mine", at: () => mine?.root.position, radius: 3.4, verb: "Drive", label: mine.spec.name, priority: 2, enabled: () => !driving && !s.frozen, onInteract: () => getIn() });
    syncBodies();
    lap = null;
  }
  function place() {
    const c = mine.car;
    pos.set(c.x, c.y + CAR_SEAT.y, c.z);
    vel.set(c.vx, c.vy, c.vz);
    s.yaw = c.yaw;
    s.speed = 0;
    s.grounded = true;
    s.swim = 0;
    set.copy(pos);
  }
  /** Back on the track: the last good spot, facing the way round, stopped. */
  function backOnTrack() {
    const c = mine.car, d = T.nearest(c.x, c.z, c.hint, {});
    const f = T.at(d.i >= 0 ? d.s : 0, {});
    placeCar(c, { x: f.x, y: f.y, z: f.z, yaw: f.yaw });
    lap = null;
    hudUi.flash("↺ Back on the track (that lap won't count)", "bad", 2200);
  }

  // --- driving: player.hooks.car ----------------------------------------------------------------------------------------
  let held = false; // on the grid, before GO: the brakes held
  let reducedNow = false;
  let walking = false; // (out of your car on the deck: no car till you step off it)
  const store = (k) => {
    try {
      sessionStorage.setItem(k, "1");
    } catch {}
  };
  let told = (() => {
    try {
      return sessionStorage.getItem("meta.circuit.told") === "1";
    } catch {
      return false;
    }
  })();
  let auto = false; // (tests: the autopilot drives your car)
  let events = [];
  const inp = carInput(), pose = {};
  function update(dt, input) {
    events = [];
    if (!driving || !mine) return false;
    const c = mine.car;
    if (pos.distanceToSquared(set) > 9) {
      // something moved you: the server's correction (its last kept spot, a few metres back at speed) or a race's box
      // moves the car with you and you drive on; only a warp off the deck takes you out of it
      const d = T.deckAt(pos.x, pos.z, c.hint, {});
      if (!d.on || pos.distanceToSquared(set) > 80 * 80) return lostCar(), false;
      Object.assign(c, { x: pos.x, y: d.y, z: pos.z, hint: d.i, air: false }); // (its speed and heading kept: you drive on)
      lap = null; // (that lap is the server's to judge: a fresh one starts at the line)
    }
    input.jump = false;
    if (frozen) {
      // the link dropped, or the server restarted: the car stands where it is and the clock with it (wait.js), and drives on
      // at the speed it had
      input.pound = false;
      vel.set(0, 0, 0);
      cam.chase(chasePose(c, pose));
      return true;
    }
    if (input.pound) (input.pound = false), backOnTrack();
    // the controls, nitro, the car's physics (drive.js: Send Racing drives with the same)
    events = driveStep(c, T, inp, input, dt, { held, gauge: s, bus, at: pos, auto });
    // a boost pad's push (or a can of nitro)
    if (padT > 0) (padT = Math.max(0, padT - dt)), padPush(c, dt);
    // into another vehicle: the two bump (your car takes its share of the blow)
    if (meta.bumps) {
      Object.assign(hull, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz, r: -c.r });
      const hits = meta.bumps.hit({ kind: "car", h: hull });
      if (hits.length) {
        Object.assign(c, { x: hull.x, z: hull.z, vx: hull.vx, vz: hull.vz, r: -hull.r });
        const k = Math.max(...hits.map((b) => b.hit));
        if (k > 1.5) events.push({ type: "wall", impact: k });
      }
    }
    for (const e of events) {
      if (e.type === "wall") snd.hit(Math.min(1, e.impact / 12)), cam.shake(Math.min(0.5, e.impact * 0.03), reducedNow), e.impact > 4 && meta.fx?.sparks?.(c.x, c.y + 0.4, c.z, "#ffd36a", 10);
      else if (e.type === "land" && e.impact > 3) cam.shake(Math.min(0.4, e.impact * 0.04), reducedNow);
      else if (e.type === "shift") snd.shift(e.up), e.up && (mine.flameT = 0.09); // (and the exhausts spit a flame, with that mod)
      else if (e.type === "respawn") (lap = null), hudUi.flash("↺ Back on the track", "bad", 2000);
    }
    const sp = speeds(c), slide = Math.abs(Math.atan2(sp.v, Math.max(Math.abs(sp.u), 1))) * 57.3;
    s.ride = c.air ? CAR_ANIM.air : c.boost || padT > 0 ? CAR_ANIM.nitro : slide > 14 && Math.abs(sp.u) > 8 ? CAR_ANIM.drift : CAR_ANIM.drive;
    place();
    // the camera on where the car is now (this runs before the camera moves: told later, it followed last frame's car,
    // and the car shook on the screen by however far it went in a frame)
    // (in a drift it looks half down the slide, so the corner stays in view and the car's angle shows)
    cam.chase(chasePose(c, pose));
    return true;
  }
  player.hooks.car = update;

  // the server's "clamped" (social/link.js): at 100 m/s its last kept spot is metres behind the car by the time it lands,
  // and a snap there is the rubber band. On the deck, a few in a row at most, the car drives on and the server catches up
  // (each move may gain its slack); a spot off the deck, far off, or a run of them snaps you as ever
  let clamps = [];
  meta.clampHook = (p) => {
    if (!driving || !mine) return false;
    const c = mine.car, now = performance.now();
    clamps = clamps.filter((t) => now - t < 2000);
    clamps.push(now);
    const d = T.deckAt(p[0], p[2], c.hint, {});
    return clamps.length <= 5 && Boolean(d.on) && (p[0] - c.x) ** 2 + (p[2] - c.z) ** 2 < 40 * 40;
  };

  // --- laps (on this screen: the clock, the sectors; a Send ID's are the server's word) -----------------------------------
  let lap = null; // { t0, cp, last, splits: [] }
  const lapStore = () => (saved.laps ??= { best: null, splits: null, cars: {} });
  let lastLap = null, prevXZ = null;
  function lapReset() {
    lap = null;
    prevXZ = null;
  }
  function lapStep(t) {
    const c = mine.car, B = [c.x, c.z];
    const A = prevXZ;
    prevXZ = B;
    if (!A) return;
    for (const g of T.gates) {
      const f = crossAt(A, B, g.a, g.b);
      if (f < 0 || (B[0] - A[0]) * g.fx + (B[1] - A[1]) * g.fz <= 0) continue;
      const tc = t - (1 - f) * lastDt;
      if (!lap) {
        if (g.k === 0) lap = { t0: tc, cp: 1, last: tc, splits: [] };
        continue;
      }
      if (lap.armed === false) {
        // a race's first lap runs from GO: the line just ahead of the grid starts its sectors
        if (g.k === 0) Object.assign(lap, { armed: true, cp: 1, last: tc });
        continue;
      }
      if (g.k !== lap.cp) {
        const d = (g.k - lap.cp + T.gates.length) % T.gates.length;
        if (d > 0 && d < 8) lap = g.k === 0 ? { t0: tc, cp: 1, last: tc, splits: [] } : null;
        continue;
      }
      lap.splits.push(Math.round((tc - lap.last) * 1000));
      lap.last = tc;
      if (g.k === 0) {
        const ms = Math.round((tc - lap.t0) * 1000);
        lapDone(ms, lap.splits);
        lap = { t0: tc, cp: 1, last: tc, splits: [] };
      } else lap.cp = (lap.cp + 1) % T.gates.length;
    }
  }
  function lapDone(ms, splits) {
    lastLap = ms;
    // a guest's: kept here (a Send ID's wait for the server's word, circuitLap)
    if (guest()) {
      const L = lapStore(), id = mine.spec.id;
      const pb = L.best == null || ms < L.best;
      if (pb) (L.best = ms), (L.splits = splits);
      if (L.cars[id] == null || ms < L.cars[id]) L.cars[id] = ms;
      keep(saved);
      hudUi.flash(`🏁 ${fmt(ms)}${pb ? " · your best! (a guest's stays in this browser: sign in for the board)" : ""}`, "good", 3200);
      if (pb) Chip.play("cirBest"), celebrate({ kind: "record", tier: "small", title: "Your best lap!", sub: fmt(ms) }); // (Sendy's small pop: you are still driving)
    }
  }
  /** The sector against your best lap's at the same gate (s), or null. */
  function delta(t) {
    const L = lapStore();
    if (!lap || !L.splits || !lap.splits.length) return null;
    let mineMs = 0, bestMs = 0;
    for (let i = 0; i < lap.splits.length; i++) (mineMs += lap.splits[i]), (bestMs += L.splits[i] ?? 0);
    return mineMs - bestMs;
  }

  // --- the garage: the seventeen cars on their podiums, the desk --------------------------------------------------------
  const offs = [];
  for (const p of sc.podiums) {
    const cfg = configOf(p.car.id), root = carModel(p.car.id, cfg.paint, cfg.mods); // (each in the setup you gave it)
    p.turn.add(root);
    p.root = root;
    offs.push(interact.add({ id: `circuit:car:${p.car.id}`, at: p.world, radius: 4.4, verb: "Drive", label: p.car.name, priority: 1, enabled: () => !driving && !s.frozen, onInteract: () => drive(p.car.id) }));
  }
  if (sc.garageEntry) (sc.garageEntry = sc.garageEntry.add()), SEE.rest ? void SEE.rest().then(sc.garageEntry.prebuild) : sc.garageEntry.prebuild(); // (streamed once its cars are on their podiums: scene.js; its stand-in, the cars merged, made now, in the install)
  /** A garage car shows the setup you gave it. */
  function restyleShowroom(id) {
    const p = sc.podiums.find((q) => q.car.id === id);
    if (!p?.root) return;
    const cfg = configOf(id);
    p.turn.remove(p.root);
    p.root = carModel(id, cfg.paint, cfg.mods);
    p.turn.add(p.root);
  }
  const G = T.apron.garage, desk = new THREE.Vector3(G.x - Math.sin(G.ry) * -10, G.y, G.z - Math.cos(G.ry) * -10);
  offs.push(interact.add({ id: "circuit:garage", at: desk, radius: 6, verb: "Open", label: "🔧 Pit Stop", priority: 0.5, enabled: () => !driving, onInteract: () => hudUi.openSheet("cars") }));
  // Send Racing's door (/racing: races with friends by party code on ten world tracks): a kiosk beside the Pit Stop's desk
  // and one by the start line's end of the apron, each under a sign
  const racingDoors = new THREE.Group();
  racingDoors.name = "circuit-racing-doors";
  {
    const side = [Math.cos(G.ry), -Math.sin(G.ry)], ex = T.exit;
    const spots = [[desk.x + side[0] * 9, desk.z + side[1] * 9, G.y, G.ry], [ex.x + Math.sin(ex.yaw) * 14, ex.z + Math.cos(ex.yaw) * 14, ex.y, G.ry]];
    const signTex = (() => {
      const cv = document.createElement("canvas");
      cv.width = 512;
      cv.height = 128;
      const g = cv.getContext("2d");
      g.fillStyle = "#0b0716";
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = "#9ee81f";
      g.lineWidth = 8;
      g.strokeRect(6, 6, 500, 116);
      g.textAlign = "center";
      g.fillStyle = "#9ee81f";
      g.font = "bold 50px system-ui, sans-serif";
      g.fillText("🏎️ SEND RACING", 256, 60);
      g.fillStyle = "#ffffff";
      g.font = "bold 26px system-ui, sans-serif";
      g.fillText("race Frens on 10 world tracks · E", 256, 102);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const postM = toy("#1d2719", { rough: 0.4 }), capM = neon("#9ee81f", 2.4), signM = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });
    spots.forEach(([x, z, y, ry], k) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.3, 10), postM);
      post.position.set(x, y + 0.65, z);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), capM);
      cap.position.set(x, y + 1.5, z);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), signM);
      sign.position.set(x, y + 3.1, z);
      sign.rotation.y = ry;
      racingDoors.add(post, cap, sign);
      offs.push(interact.add({ id: `circuit:racing:${k}`, at: { x, y: y + 1, z }, radius: 3.4, verb: "Race", label: "🏎️ Send Racing: race your Frens by party code on ten world tracks", priority: 0.6, enabled: () => !driving, onInteract: () => location.assign(`/${RACING_PAGE}`) }));
      colliders.box?.({ x, z, hw: 0.4, hd: 0.4, y0: y, y1: y + 1.4, tag: `circuitRacing:${k}` });
    });
    meta.scene.add(racingDoors);
  }
  // the Pit Stop on the apron: roll in slowly and E opens it (it takes E's "Get out" there: its sheet has that too)
  const pitAt = new THREE.Vector3(), DPit = {};
  const inPit = () => {
    if (!driving || !mine) return false;
    const c = mine.car, d = T.deckAt(c.x, c.z, c.hint, DPit);
    return d.on === "apron" && Math.hypot(c.vx, c.vz) < 8;
  };
  offs.push(interact.add({ id: "circuit:pit", at: () => pitAt.set(pos.x + Math.sin(s.yaw) * 1.5, pos.y, pos.z + Math.cos(s.yaw) * 1.5), radius: 4, verb: "Pit stop", label: "🔧 Customize your car", priority: 9, enabled: inPit, fromRide: true, onInteract: () => hudUi.openSheet("cars") }));

  // --- the HUD and the sheet ------------------------------------------------------------------------------------------
  const nums = new Map();
  const hudUi = createCircuitHud({
    meta,
    layer,
    onDrive: (id, paint, mods) => (mine && mine.spec.id === id && (driving || near(pos.x, pos.z)) ? (restyle(paint, mods), driving || getIn()) : near(pos.x, pos.z) || driving ? drive(id, paint, null, mods) : (goGarage(), setTimeout(() => drive(id, paint, null, mods), 60))),
    onGetOut: () => getOut(),
    config: (id) => configOf(id),
    onRace: () => joinRace(),
    onGo: () => goRace(),
    onLeave: () => leaveRace(),
    onNpcs: () => openNpcs(),
    board: () => fetch("/api/rh/meta/circuit", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)),
    local: () => lapStore(),
    numbers: (S) => (nums.has(S.id) ? nums.get(S.id) : (nums.set(S.id, carNumbers(S, { createCar, stepCar, speeds })), nums.get(S.id))),
    current: () => (mine ? { id: mine.spec.id, paint: mine.paint, mods: mine.mods, driving } : saved.last ? { ...configOf(saved.last.id), driving: false } : null),
  });
  Menu.register("circuit", { open: () => hudUi.openSheet(), label: "Send Sky Circuit", sub: "The neon race track round the world: seventeen supercars, laps, races" });

  /** To the garage (from anywhere): a warp onto the apron, facing the cars. */
  function goGarage() {
    if (driving) getOut({ quiet: true });
    const f = pos;
    meta.fx?.warp?.(f.x, f.y, f.z, PAL.lime);
    Chip.play("warp");
    const x = desk.x + Math.sin(G.ry) * 6, z = desk.z + Math.cos(G.ry) * 6;
    meta.snapTo([x, G.y + 0.05, z], G.ry + Math.PI);
    meta.cam.snap(player);
    meta.cam.face(G.ry);
    meta.fx?.warp?.(x, G.y, z, PAL.lime);
    onIt = true;
    bus.emit("teleport", { reason: "warp", p: pos, region: CIRCUIT_REGION });
  }

  // --- races (the server's) -------------------------------------------------------------------------------------------
  let race = null; // the last circuitRace, with local times
  const lineFar = (x, z) => Math.min(...T.grid.map((b) => Math.hypot(x - b.x, z - b.z)));
  let iAm = null; // your id in `race` (the link has none while it's down, and another once it's back)
  const meRacer = () => (iAm == null ? null : race?.racers?.find((r) => r.id === iAm) ?? null);
  const racingNow = () => Boolean(race && race.state !== "done" && meRacer() && !meRacer().result);
  let frozen = false; // (this frame: wait.js)
  const wait = createWait({
    bus,
    ask: { t: "circuit", k: "mine" },
    kind: () => (racingNow() ? "race" : driving && lap ? "solo" : null),
    lost(k) {
      lap = null;
      if (k !== "solo") (race = null), (iAm = null), (held = false);
      if (k) hudUi.flash(k === "race" ? "🏁 The race ended while you were away" : "⏱ The link took too long to come back: that lap's gone", "bad", 3600);
    },
  });
  // (a new build waits for a lap too: five minutes of one is a car parked on the track)
  offs.push(() => wait.dispose(), busyWhile(() => racingNow() || (driving && Boolean(lap) && tNow - lap.t0 < 300)));
  /** F at the start line: a box on the grid. */
  function joinRace() {
    if (guest()) return hudUi.flash("🏁 Races are for Send IDs (the server times them): sign in to race. Hot laps are timed for anyone.", "bad", 4200);
    if (!driving) return hudUi.flash("🏁 Pick a car (E at one in the garage), drive up to the start line, then E.", "bad", 3600);
    if (lineFar(pos.x, pos.z) > 30) return hudUi.flash("🏁 Drive up to the start line (the grid behind the gantry on the main straight) and press F there.", "bad", 3600);
    link()?.send({ t: "circuit", k: "race" });
  }
  /** Go: you're ready (when everyone on the grid is, the count). */
  function goRace() {
    const me = meRacer();
    if (!me || race.state !== "grid" || me.go) return;
    link()?.send({ t: "circuit", k: "go" });
    Chip.play("cirLight");
  }
  const leaveRace = () => link()?.send({ t: "circuit", k: "leave" });

  // --- NPC racers: nobody else about, a grid of them (the server drives them: circuit.mjs, npc.js) ---------------------
  /** Someone else (not an NPC) in a car near the start, or on the grid: then it's a grid for people. */
  let peopleT = 0, peopleNow = false;
  const peopleNear = () => {
    const now = performance.now();
    if (now < peopleT) return peopleNow;
    peopleT = now + 500;
    const meId = iAm ?? link()?.you?.id;
    peopleNow = Boolean(race && race.state !== "done" && race.racers?.some((r) => !r.npc && r.id !== meId));
    if (!peopleNow)
      meta.entities.each((e, key) => {
        if (peopleNow || !e.inCar || !key.startsWith("p:") || key.startsWith("p:-")) return;
        if (lineFar(e.root.position.x, e.root.position.z) < 400) peopleNow = true;
      });
    return peopleNow;
  };
  const NPC_KEY = "sendy.circuit.npcs";
  const npcPrefs = () => {
    try {
      const o = JSON.parse(localStorage.getItem(NPC_KEY) || "null");
      return { n: clamp(Math.round(o?.n) || 3, 1, NPC_MAX), level: NPC_LEVELS[o?.level] ? o.level : "normal" };
    } catch {
      return { n: 3, level: "normal" };
    }
  };
  /** The NPCs' pick: how many, how hard; then a box on the grid with them in the rest. */
  function openNpcs() {
    if (guest()) return hudUi.flash("🤖 Races are for Send IDs (the server times them): sign in to race the NPCs. Hot laps are timed for anyone.", "bad", 4200);
    if (!driving) return hudUi.flash("🤖 Pick a car (E at one in the garage), drive up to the start line, then E.", "bad", 3600);
    if (lineFar(pos.x, pos.z) > 30) return hudUi.flash("🤖 Drive up to the start line (the grid behind the gantry on the main straight) and press F there.", "bad", 3600);
    if (race && race.state !== "grid" && race.state !== "done") return hudUi.flash("🏁 A race is on: the next grid opens when it's over.", "bad", 3000);
    hudUi.npcPick({
      ...npcPrefs(),
      onStart: (n, level) => {
        try {
          localStorage.setItem(NPC_KEY, JSON.stringify({ n, level }));
        } catch {}
        link()?.send({ t: "circuit", k: "npcs", n, level });
        Chip.play("cirLight");
      },
      onGrid: meRacer() ? null : () => joinRace(),
    });
  }
  /** Their cars: entities like anyone's (`p:<id>`, the id below 0), moved by the server's rows (`circuitNpcSt`). */
  const npcs = new Map(); // id → { e, heard }
  function addNpc(c) {
    dropNpc(c.id);
    const p = Array.isArray(c.p) ? c.p : [0, 0, 0];
    const e = meta.entities.add(`p:${c.id}`, { kind: "player", name: `🤖 ${c.name}`, sub: `NPC · ${NPC_LEVELS[c.level]?.name ?? "Normal"}`, p, ry: c.ry ?? 0 });
    e.car = cleanCar(c.car);
    e.push(p, c.ry ?? 0, c.a ?? CAR_ANIM.drive);
    npcs.set(c.id, { e, heard: performance.now() });
  }
  function dropNpc(id) {
    if (npcs.delete(id)) meta.entities.remove(`p:${id}`);
  }
  function onNpcs(m) {
    if (m.t === "circuitNpc") {
      if (m.k === "add") for (const c of m.npcs ?? []) addNpc(c);
      else if (m.k === "gone") for (const id of m.ids ?? []) dropNpc(id);
      return;
    }
    const now = performance.now(), L = link(), off = L?.clockSet ? L.serverNow() - now : null, timed = Number.isFinite(m.n) && Number.isFinite(off);
    for (const r of m.s ?? []) {
      const x = npcs.get(r[0]);
      if (!x) continue;
      x.heard = now;
      x.e.push([r[1], r[2], r[3]], r[4], r[5], now, timed ? m.n + (r[6] ?? 0) - off : null);
    }
  }
  offs.push(() => {
    for (const id of [...npcs.keys()]) dropNpc(id);
    hudUi.npcPick(null);
  });

  let placedN = 0, wonN = 0, gridN = 0, gridAt = 0;
  let shownN = null;
  function onRace(m) {
    if (m.state === "gone") {
      if (meRacer()) wait.heard();
      return void ((race = null), (iAm = null), (held = false));
    }
    const now = performance.now(), off = m.now ?? Date.now();
    iAm = m.racers?.find((r) => r.id === link()?.you?.id)?.id ?? null;
    if (m.state === "grid" && gridN !== m.n) (gridN = m.n), (gridAt = now);
    race = { ...m, goL: m.goAt ? now + (m.goAt - off) : 0, waitL: m.firstGoAt ? now + (m.firstGoAt + m.goWaitMs - off) : 0 };
    const me = meRacer();
    if (racingNow()) wait.heard(m.hold); // (everyone stands still, or it's on: the server's word)
    else if (me && wait.waiting) wait.heard();
    if (m.state === "grid" && me && me.slot != null && mine && driving && placedN !== m.n) {
      // your box: the car put in it, facing the line
      placedN = m.n;
      const g = T.grid[me.slot];
      placeCar(mine.car, { x: g.x, y: g.y, z: g.z, yaw: g.yaw });
      place();
      lapReset();
      hudUi.flash(`🏁 Box ${me.slot + 1}: press F (or Go) when you're ready`, "good", 3200);
    }
    held = Boolean(me && !me.result && (m.state === "grid" || m.state === "count"));
    if (m.state === "go" && me && !me.result && !lap) {
      const t0 = tNow + (race.goL - now) / 1000;
      lap = { t0, cp: 0, last: t0, splits: [], armed: false };
    }
    // the results screen for a racer (results/sheet.js): the finishing order, each time and its laps, the XP each got
    if (m.state === "done" && m.results && me && shownN !== m.n) {
      shownN = m.n;
      showResults({ ...circuitSheet({ racers: m.results, laps: m.laps }, { you: link()?.you?.id }), actions: { again: (r) => (r.close(), joinRace()), leave: (r) => r.close() } });
    }
    if (m.winner != null && wonN !== m.n) {
      wonN = m.n;
      const w = m.racers.find((r) => r.id === m.winner);
      if (w) hudUi.flash(w.id === iAm ? "🏆 You win! First past the flag" : `🏆 ${w.name} wins the race`, "good", 4200), Chip.play("cirBest");
    }
  }
  /** The server's word on what you were in the middle of: the lap's clock as it has it, or where your car is in a race that's on. */
  function onBack(m) {
    if (m.lap) {
      const l = m.lap;
      lap = { t0: tNow - l.ms / 1000, last: tNow - l.gateMs / 1000, cp: l.cp, splits: [...(l.splits ?? [])], ...(l.armed === undefined ? {} : { armed: l.armed }) };
      if (!racingNow()) wait.heard();
      return;
    }
    if (Array.isArray(m.p)) backTo = { m, till: performance.now() + 50_000 };
  }
  let backTo = null; // (your car's place in a race, till the world's there to put you in it: the launch pad may be up)
  function goBack({ m, till }) {
    backTo = null;
    if (performance.now() > till) return;
    const [x, , z] = m.p, c = mine?.car;
    if (!driving || !c || Math.hypot(c.x - x, c.z - z) > WAIT.near) {
      // (a page just opened, or one that drove on before it knew the link was gone)
      const n = T.nearest(x, z, -1, {}), d = T.deckAt(x, z, n.i, {}), f = T.at(n.s ?? 0, {});
      const spot = d.on ? { x, y: d.y, z, yaw: m.ry ?? d.yaw } : { x: f.x, y: f.y, z: f.z, yaw: f.yaw };
      const car = m.car ? cleanCar(m.car) : null;
      if (driving && c && (!car || car.id === mine.spec.id)) placeCar(c, spot), place();
      else {
        if (driving) getOut({ quiet: true });
        drive(car?.id ?? saved.last?.id, car?.paint ?? null, spot, car?.mods ?? null);
      }
      // (at the speed it had: everyone else drives on at theirs)
      if (Array.isArray(m.v) && m.v.every(Number.isFinite)) [mine.car.vx, mine.car.vz] = m.v.map((v) => clamp(v, -110, 110));
      cam.snap(player);
      hudUi.flash("🏁 Back in your race", "good", 2200);
    }
    onIt = wasOn = true;
    if (link()?.region_ !== CIRCUIT_REGION) bus.emit("teleport", { reason: "warp", p: pos, region: CIRCUIT_REGION });
  }
  function onLap(m) {
    const meId = link()?.you?.id;
    if (m.id != null && m.id !== meId) return; // (someone else's: their name in the chat would be noise)
    if (wait.waiting && !racingNow()) wait.heard(), m.ok || (lap = null);
    if (!m.ok) return hudUi.flash(`✗ That lap doesn't count: ${m.why}`, "bad", 2600);
    const L = lapStore(), pb = m.pb;
    if (L.best == null || m.ms < L.best) (L.best = m.ms), (L.splits = m.sectors ?? L.splits);
    L.cars[m.car] = Math.min(L.cars[m.car] ?? Infinity, m.ms);
    keep(saved);
    hudUi.flash(`🏁 ${fmt(m.ms)}${pb ? " · personal best!" : ""}${m.rank ? ` · #${m.rank} all time` : ""}`, "good", 3400);
    if (pb) Chip.play("cirBest");
    // Sendy's small pop (engine/celebrate.js: it takes no input, you are still driving): the board's best lap, or your own
    if (m.rank === 1) celebrate({ kind: "record", tier: "small", title: "Lap record!", sub: `${fmt(m.ms)} · #1 all time` });
    else if (pb) celebrate({ kind: "record", tier: "small", title: "Your best lap!", sub: `${fmt(m.ms)}${m.rank ? ` · #${m.rank} all time` : ""}` });
  }
  const offMsg = bus.on("worldMsg", (m) => (m.t === "circuitRace" ? onRace(m) : m.t === "circuitLap" ? onLap(m) : m.t === "circuitBack" ? onBack(m) : m.t === "circuitNpc" || m.t === "circuitNpcSt" ? onNpcs(m) : m.t?.startsWith?.("circuit") ? kit.msg(m) : null));

  // --- the kit: pads, crates and items (kit.js) ---------------------------------------------------------------------------
  let padT = 0;
  const HIT_SAY = { rocket: "🚀 A Send Rocket got you!", slick: "🫧 Neon Slick! Hold on", pulse: "⚡ Shock Pulse!" };
  const kit = createKit({
    scene,
    T,
    meta,
    link,
    layer,
    onBoost: (secs, can) => {
      padT = Math.max(padT, secs);
      if (can) hudUi.flash("🧪 Nitro!", "good", 1200);
      Chip.play("cirLight");
    },
    onHit: (kind) => {
      if (!driving || !mine) return;
      if (kind === "blocked") return hudUi.flash("🛡️ Your shield took it", "good", 1800);
      const c = mine.car, H = HITS[kind];
      if (!H) return;
      (c.vx *= H.keep), (c.vz *= H.keep);
      c.stun = Math.max(c.stun ?? 0, H.stun);
      if (H.slip) c.slipT = H.slip;
      c.r += (Math.random() < 0.5 ? -1 : 1) * H.spin;
      cam.shake(kind === "slick" ? 0.2 : 0.6, reducedNow);
      hudUi.flash(HIT_SAY[kind], "bad", 1800);
      Chip.play("cirHit");
    },
  });
  // Q: use your item (not while typing)
  const onKey = (e) => {
    if (e.code !== "KeyQ" || e.repeat || !driving || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? "") || e.target?.isContentEditable) return;
    if (s.fight) return;
    kit.use();
  };
  addEventListener("keydown", onKey);
  offs.push(() => removeEventListener("keydown", onKey));
  // at the start line: E takes a box; on the grid, E is Go
  const lineAt = new THREE.Vector3();
  const ahead = () => lineAt.set(pos.x + Math.sin(s.yaw) * 1.5, pos.y, pos.z + Math.cos(s.yaw) * 1.5);
  offs.push(interact.add({ id: "circuit:line", at: ahead, radius: 4, verb: "Race", label: "🏁 Take a box on the grid", priority: 10, enabled: () => driving && !guest() && !meRacer() && (!race || race.state === "grid" || race.state === "done") && lineFar(pos.x, pos.z) < 30 && peopleNear(), fromRide: true, onInteract: () => joinRace() }));
  // nobody else about: the NPCs (or a guest's sign-in word)
  offs.push(interact.add({ id: "circuit:npcs", at: ahead, radius: 4, verb: "Race", label: "🤖 Race the NPCs", priority: 10, enabled: () => driving && !meRacer() && !hudUi.picking && (!race || race.state === "grid" || race.state === "done") && lineFar(pos.x, pos.z) < 30 && !peopleNear(), fromRide: true, onInteract: () => openNpcs() }));
  offs.push(interact.add({ id: "circuit:go", at: ahead, radius: 4, verb: "Go", label: "🏁 Ready: Go!", priority: 11, enabled: () => driving && race?.state === "grid" && Boolean(meRacer()) && !meRacer().go, fromRide: true, onInteract: () => goRace() }));
  /** Where each racer is: laps done and how far round (for the places). */
  function places() {
    if (!race || race.state !== "go") return null;
    const meId = iAm, rows = [];
    for (const r of race.racers) {
      let s0 = 0;
      if (r.id === meId && mine) s0 = mine.car.s;
      else {
        const e = meta.entities.get(`p:${r.id}`);
        if (e) s0 = T.nearest(e.root.position.x, e.root.position.z, -1, {}).s ?? 0;
      }
      const done = r.result && !r.result.dnf ? 1e9 - (r.result.ms ?? 0) : 0;
      const early = r.laps === 0 && s0 > T.length * 0.9 && performance.now() - race.goL < 15000; // (still behind the line, off the grid)
      rows.push({ id: r.id, p: done || r.laps * T.length + (early ? 0 : s0) });
    }
    rows.sort((a, b) => b.p - a.p);
    return { pos: rows.findIndex((r) => r.id === meId) + 1, cars: rows.length };
  }

  // --- the minimap: the track in its rainbow, the start, the garage --------------------------------------------------------
  const mapLayer = {
    ground(g, v) {
      const w = Math.max(1.6 * v.dpr, T.half * 2 * v.ppm);
      g.lineCap = "round";
      g.lineWidth = w + 2 * v.dpr;
      g.strokeStyle = "rgba(10,6,24,0.75)";
      g.beginPath();
      for (let i = 0; i <= T.N; i += 6) {
        const j = i % T.N;
        i ? g.lineTo(v.x(T.X[j]), v.y(T.Z[j])) : g.moveTo(v.x(T.X[j]), v.y(T.Z[j]));
      }
      g.stroke();
      g.lineWidth = w;
      const per = Math.ceil(T.N / 16);
      for (let k = 0; k < 16; k++) {
        g.strokeStyle = `hsl(${(k / 16) * 360 - ((v.t * 18) % 360)}, 95%, 60%)`;
        g.beginPath();
        for (let i = k * per; i <= Math.min(T.N, (k + 1) * per); i += 6) {
          const j = i % T.N;
          i === k * per ? g.moveTo(v.x(T.X[j]), v.y(T.Z[j])) : g.lineTo(v.x(T.X[j]), v.y(T.Z[j]));
        }
        g.stroke();
      }
      // the start line and the garage
      const s0 = T.gates[0];
      g.strokeStyle = "#ffffff";
      g.lineWidth = Math.max(2 * v.dpr, w * 0.6);
      g.beginPath();
      g.moveTo(v.x(s0.a[0]), v.y(s0.a[1]));
      g.lineTo(v.x(s0.b[0]), v.y(s0.b[1]));
      g.stroke();
      g.fillStyle = PAL.lime;
      g.beginPath();
      g.arc(v.x(G.x), v.y(G.z), Math.max(3 * v.dpr, 8 * v.ppm), 0, Math.PI * 2);
      g.fill();
    },
    labels(g, v) {
      if (v.ppm * 60 < 14 * v.dpr) return; // (only once it's near enough to read)
      g.font = v.font;
      g.textAlign = "center";
      g.fillStyle = "#f4f7ff";
      g.strokeStyle = "rgba(10,6,24,0.9)";
      g.lineWidth = 3 * v.dpr;
      const x = v.x(G.x), y = v.y(G.z) - 10 * v.dpr;
      g.strokeText("🏁 Garage", x, y);
      g.fillText("🏁 Garage", x, y);
    },
  };
  const offMap = hud?.layers ? hud.layers.add(mapLayer) : null;

  // --- every frame ------------------------------------------------------------------------------------------------------
  let lastDt = 1 / 60, tNow = 0, showT = 0;
  const camPos = new THREE.Vector3();
  const api = {
    update(dt, t, reduced) {
      lastDt = Math.max(dt, 1e-3);
      const gone = t - tNow;
      tNow = t;
      reducedNow = Boolean(reduced);
      frozen = wait.still();
      if (frozen && lap) (lap.t0 += gone), (lap.last += gone);
      if (backTo && !meta.paused) goBack(backTo);
      const night = nightNow();
      sc.update(dt, t, night, reduced);
      // the shard: on the deck, the apron, or driving
      onIt = onCircuitNow();
      // stepping onto the deck on foot puts you in a car (not on the garage's apron: you walk in there to choose one)
      const dk = near(pos.x, pos.z) ? T.deckAt(pos.x, pos.z, hintW, DA) : null;
      if (!(dk?.on === "deck" && Math.abs(pos.y - dk.y) < 3)) walking = false;
      else if (!driving && !walking && player.grounded && Math.abs(pos.y - dk.y) < 0.7 && !s.flying && !s.swim && !s.ride && !s.ski && !s.frozen && !meta.paused) autoDrive(dk);
      if (onIt !== wasOn) {
        wasOn = onIt;
        if (!onIt && link()?.region_ === CIRCUIT_REGION) link().region(meta.netRegion?.() ?? meta.layout.regionAt(pos.x, pos.z) ?? meta.region ?? "town");
      }
      if (onIt && t - regionAt > 2) {
        regionAt = t;
        const l = link();
        if (l?.open && l.region_ !== CIRCUIT_REGION && meta.netRegion?.() === CIRCUIT_REGION) l.region(CIRCUIT_REGION);
      }
      // the garage's cars only when you're near enough to see them (seventeen cars are a lot of draw calls)
      camPos.copy(meta.camera.position);
      if (t - showT > 0.5 && !sc.garageEntry) {
        showT = t;
        sc.garage.visible = (camPos.x - G.x) ** 2 + (camPos.z - G.z) ** 2 < 320 * 320;
      }
      // your car: drawn where its physics is, its body on its springs, its wheels round, its rockets
      if (mine) {
        const c = mine.car, r = mine.root, ud = r.userData;
        if (!driving && (Math.hypot(c.vx, c.vz) > 0.05 || c.air)) stepCar(c, Math.min(dt, 0.05), { brake: 0.3 }, T);
        r.position.set(c.x, c.y, c.z);
        const d = T.at(c.s, {}), rel = c.yaw - d.yaw;
        r.rotation.set(-Math.atan(d.grade * Math.cos(rel)), c.yaw, c.on === "deck" ? -d.bank * Math.cos(rel) : 0);
        if (ud.body) ud.body.rotation.set(reduced ? 0 : c.pitch, 0, reduced ? 0 : -c.roll);
        const sp = frozen ? { u: 0, v: 0, kmh: 0 } : speeds(c);
        ud.wheels.forEach((w, j) => w && (w.rotation.x += (sp.u / mine.spec.look.rimR[j < 2 ? 0 : 1]) * dt * (c.lock && j > 1 ? 0 : 1)));
        for (const k of ud.steer) if (k) k.rotation.y = -c.steer;
        if (ud.beam) ud.beam.visible = night > 0.3;
        const want = driving && c.boost ? 1 : 0;
        mine.fire += (want - mine.fire) * Math.min(1, dt * (want ? 12 : 6));
        if (mine.fire > 0.005 || mine.lit) (burn(r, mine.fire < 0.02 ? 0 : mine.fire, t, reduced), (mine.lit = mine.fire >= 0.02));
        // smoke off sliding tyres
        mine.smokeT -= dt;
        if (!reduced && c.slipR > 7 && !c.air && mine.smokeT <= 0 && !frozen) {
          mine.smokeT = 0.06;
          const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          meta.fx?.dust?.(c.x - fx * c.spec.b, c.y + 0.1, c.z - fz * c.spec.b, 2);
        }
        // the exhausts' flames: a moment on each upshift, and on lifting off at high revs
        if (driving && c.thr < 0.1 && (mine.lastThr ?? 0) > 0.7 && c.rpm > c.spec.redline * 0.7) mine.flameT = 0.12;
        mine.lastThr = c.thr;
        mine.flameT = Math.max(0, mine.flameT - dt);
        const seat = seatNow();
        for (const f of ud.flames ?? []) f.visible = !seat && !reduced && mine.flameT > 0, f.visible && f.scale.set(1, 1, 0.6 + Math.random() * 0.8);
        if (driving) {
          const S = mine.spec, slide = Math.abs(Math.atan2(sp.v, Math.max(Math.abs(sp.u), 1))) * 57.3;
          snd.drive(S, { rpm: frozen ? S.redline * 0.15 : c.rpm, thr: frozen ? 0 : c.thr, kmh: sp.kmh, slip: frozen ? 0 : c.slipR + c.slipF, boost: c.boostP, cut: c.shiftT > 0 });
          if (!seat) hudUi.drive({ kmh: sp.kmh, gear: c.gear, rpm: S.curve === "ev" ? sp.kmh / S.top : c.rpm / S.redline, slide: Math.abs(sp.u) > 8 ? slide : 0 });
          lapStep(t);
          const pl = places();
          const L = lapStore();
          const me = meRacer();
          const inRace = me && race.state === "go" && !me.result;
          if (seat) {
            // (its own gauges tell you all that: the dash on the screen steps aside)
            hudUi.drive(null);
            for (const h of seat.hands) h.visible = !SEE.eyes;
            seat.update(dt, { steer: c.steer, speed: sp.kmh, rpm: frozen ? S.redline * 0.15 : c.rpm, gear: c.gear, gas: c.thr, brake: c.brk, boost: c.boostP, nitro: s.nitroT > 0 ? s.nitroT / NITRO.burn : s.coolT > 0 ? 1 - s.coolT / NITRO.cool : 1, night, lap: inRace ? me.laps + 1 : 0, laps: race?.laps ?? 0, place: inRace ? pl?.pos ?? 0 : 0, cars: pl?.cars ?? 0, time: lap?.t0 ? (t - lap.t0) * 1000 : 0 });
            seat.feel(dt, c, { nitro: Boolean(c.boost), edge: Math.abs(c.off ?? 0) > (T.half ?? 9) - 1.6, reduced });
            // (you look where you put your look: the camera's own turn, from the way the car goes)
            const cs = cam.state, y = cs.yaw - c.yaw - Math.PI;
            seat.look(meta.camera, { yaw: Math.atan2(Math.sin(y), Math.cos(y)), pitch: -cs.pitch });
          }
          hudUi.lap({ ms: lap && lap.t0 ? Math.round((t - lap.t0) * 1000) : null, last: lastLap, best: L.best, delta: delta(t), lap: inRace ? me.laps + 1 : null, of: race?.laps ?? C.laps, pos: inRace ? pl?.pos : null, cars: pl?.cars });
        }
      }
      if (!driving) hudUi.lap(null);
      // the race: its card, the count (3, 2, 1, Send It!) on the screen and the gantry's lights
      kit.update(dt, t, mine?.car ?? null, driving, reduced);
      if (hudUi.picking && (!driving || lineFar(pos.x, pos.z) > 40 || (race && race.state !== "grid" && race.state !== "done"))) hudUi.npcPick(null);
      if (!wait.waiting) for (const [id, x] of npcs) if (performance.now() - x.heard > 4000) dropNpc(id); // (out of the circuit's shard: nobody tells us of them)
      if (race) {
        const now = performance.now(), mineIn = Boolean(meRacer()), meId = iAm;
        race.left = race.waitL ? Math.max(0, Math.ceil((race.waitL - now) / 1000)) : null;
        // alone on the grid a few seconds (or with NPCs): the NPCs offered on the card
        race.offer = race.state === "grid" && mineIn && !meRacer().go && !race.racers.some((r) => !r.npc && r.id !== meId) && (race.vsNpcs || now - gridAt > 5000);
        hudUi.race(race, iAm);
        if (wait.waiting || race.hold) hudUi.count(null);
        else if (race.state === "count" && race.goL) {
          const n = clamp(Math.ceil((race.goL - now) / 1000), 1, 3);
          sc.lights([0, 5, 3, 1][n]);
          if (mineIn || onIt) hudUi.count(String(n));
        } else if (race.state === "go" && now - race.goL < 1300) {
          sc.lights(0, true);
          if (mineIn || onIt) hudUi.count("Send It!", true);
        } else sc.lights(0), hudUi.count(null);
        if (race.state === "done" && now - (race.doneAt ??= now) > 15000) race = null;
      }
      hudUi.tick();
      // the other cars' voices: the nearest three drivers on the circuit
      if (onIt) {
        const list = [];
        meta.entities.each((e) => {
          if (!e.inCar || !e.ski?.userData?.spec) return;
          const p = e.root.position, dd = Math.hypot(p.x - camPos.x, p.z - camPos.z);
          if (dd < 170) list.push({ id: e.id ?? p, spec: e.ski.userData.spec, kmh: Math.hypot(e.vx ?? 0, e.vz ?? 0) * 3.6, d: dd, at: p });
        });
        snd.others(list);
      } else snd.others([]);
    },
    get driving() {
      return driving;
    },
    get car() {
      return mine?.car ?? null;
    },
    /** Tests: how long a pad's (or a can's) push has left (s). */
    get boostT() {
      return padT;
    },
    /** Tests: your car's drawn model. */
    get root() {
      return mine?.root ?? null;
    },
    get lap() {
      return lap;
    },
    get race() {
      return race;
    },
    /** Tests, on a test server only (testhooks.js): the autopilot drives (physics.js autopilot) while true. */
    set auto(v) {
      auto = TEST_SERVER && Boolean(v);
    },
    T,
    drive,
    getOut,
    goGarage,
    joinRace,
    goRace,
    leaveRace,
    openNpcs,
    get npcs() {
      return npcs;
    },
    /** The NPCs you're racing (their ids, below 0), for the minimap (world.js); none when you're not in a race. */
    rivals() {
      return meRacer() && race.state !== "done" ? new Set(race.racers.filter((r) => r.npc).map((r) => r.id)) : null;
    },
    kit,
    openSheet: (tab) => hudUi.openSheet(tab),
    places,
    dispose() {
      if (driving) getOut({ quiet: true });
      dropCar();
      if (meta.clampHook) meta.clampHook = null;
      kit.dispose();
      for (const off of offs) off();
      offMsg?.();
      offMap?.();
      offBumps?.();
      snd.dispose();
      if (player.hooks.car === update) player.hooks.car = null;
      colliders.ground = ground0;
      colliders.push = push0;
      meta.netRegion = net0;
      sc.dispose();
    },
  };
  expose("metaCircuit", api);
  return api;
}
