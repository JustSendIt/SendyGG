// Send Royale's drop, on the page: the ride in the glass hall under the rocket (cabin.js), the hop out of its hatch (Space,
// while it's over the island), the fall in a ball of fire (the Send Spire's own re-entry: peak/reentry.js) and the glider,
// which opens by itself near the ground or on Space, and on Space again is put away while you're more than DROP.stowAt m
// up: you fall on, and only your own hand opens it again (craft3d.js draws the ship and the wing). The fall and the glide
// follow rules.js DROP, the numbers the server keeps everyone to (game/meta/royale-match.mjs move).
//
//   const drop = createDrop({ meta, scene, map, plan, low });   low: a phone, or Low and Medium: fewer pieces
//   drop.update(dt, t, tm, me, reduced)   every frame: tm the match's clock (s), me { state } as the server last said
//   drop.state   "rocket" | "fall" | "glide" | "ground" (yours, on this page)
//   drop.press()                          Space, ⤒ or the card: out of the hatch, the glider open, or put away
//   drop.others(list)                     [{ p: Vector3, v: Vector3, state, id, yaw, avatar }] the others falling and gliding, for their fire and their wings
import * as THREE from "three";
import { smooth } from "../../helpers.js";
import { DROP, canStow, rocketAt } from "./rules.js";
import { createReentry } from "../peak/reentry.js";
import { heatOf } from "../peak/freefall.js";
import { createAirPose } from "./airpose.js";
import { createCabin } from "./cabin.js";
import { buildFlock, buildGlider, buildRocket } from "./craft3d.js";
import { haptic } from "./haptics.js";
import { Chip } from "../sounds.js";

const ROOM = 12; // m up: an open glider still helps from here
const HOLD = 0.35; // s after the wing opens or folds before the same press does the other (a press meant for what just happened)
const HEARD = 1.2; // s: how long the server's older word on your wing is let by after you've opened or folded it
const SPLIT_UP = 25, SPLIT_MS = 600; // m, ms: the server has you this far up, or this long, after you've landed: a split, not a lag

// the wing: sailcloth cracking open (k 1) or rattling shut (0); down without it: a thump and the dust of it
Chip.define("royaleWing", (c, o, { k = 1 } = {}) => {
  Chip.noise(c, o, { d: k ? 0.32 : 0.2, g: 0.07, hp: k ? 420 : 900 });
  Chip.voice(c, o, { type: "triangle", f0: k ? 90 : 210, f1: k ? 160 : 80, d: 0.2, g: 0.05 });
  Chip.noise(c, o, { at: 0.08, d: k ? 0.6 : 0.25, g: 0.025, hp: 1600 });
});
Chip.define("royaleThump", (c, o, { k = 1 } = {}) => {
  Chip.voice(c, o, { type: "sine", f0: 96, f1: 34, d: 0.34, g: 0.16 * k });
  Chip.noise(c, o, { d: 0.4, g: 0.07 * k, hp: 180 });
});

export function createDrop({ meta, scene, map, plan, low = false }) {
  const { player } = meta;
  const pos = player.pos, vel = player.vel, ps = player.state;
  let splitAt = 0; // (when the server first said you're up there while this page had you down: serverSays)
  const rocket = buildRocket({ low }), cabin = createCabin({ meta, rocket, low });
  rocket.rotation.order = "YXZ";
  scene.add(rocket);
  const glider = buildGlider({ low });
  glider.visible = false;
  meta.avatar.root.add(glider);
  const air = createAirPose(), up = new Set(); // (how you and everyone else hold yourselves up there)
  let diving = false;
  const flock = buildFlock(48); // (everyone else's gliders)
  scene.add(flock);
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), ONE = new THREE.Vector3(1, 1, 1);
  const fire = createReentry({ scene });
  const bodies = [], others = [], near = [];
  let state = "ground", stowed = false, stows = 0, wingAt = -9; // (stowed: put away by hand; wingAt: when it last opened or folded, s)
  let still = false, clock = 0, said = null; // (said: the server's last word on your state)
  const D = { jump: null, glide: null, stow: null }; // callbacks: tell the server
  const ground = (x, z) => map.heightAt(x, z);
  const upNow = () => pos.y - Math.max(map.SEA_Y, map.standAt ? map.standAt(pos.x, pos.z, pos.y) : ground(pos.x, pos.z));
  const secs = () => performance.now() / 1000;
  /** The ship where it is at tm, swaying a little. */
  function setShip(tm, t) {
    const R = rocketAt(plan, tm), [nod, roll] = cabin.sway(t, still);
    rocket.position.set(R.x, R.y, R.z);
    rocket.rotation.set(nod, R.ry, roll);
    rocket.updateMatrixWorld(true);
    return R;
  }
  // how the view hangs in the hall: ahead and down at the island while it comes, straighter down once it's under you
  const deckCam = { x: 0, y: 0, z: 0, face: 0, pitch: 0.8, roll: 0, place: cabin.place }, [mx0, mz0] = map.center;
  function look(R) {
    const s = Math.sin(R.ry), c = Math.cos(R.ry), on = (mx0 - R.x) * s + (mz0 - R.z) * c, across = (mx0 - R.x) * c - (mz0 - R.z) * s;
    deckCam.x = pos.x, deckCam.y = pos.y, deckCam.z = pos.z, deckCam.roll = -rocket.rotation.z;
    deckCam.face = R.ry + Math.max(-0.4, Math.min(0.4, Math.atan2(across, Math.max(1100, on + 700))));
    const down = Math.max(0.72, Math.min(1.16, Math.atan2(R.y, Math.max(300, on + 250)))) + 0.03, first = smooth(1.5, 7, drop.tm);
    deckCam.pitch = 0.36 + (down - 0.36) * first; // (out into space first, then down at the island)
    meta.cam.deck?.(deckCam);
  }

  // your fall and glide, in place of the walk (player.hooks.sport: it has you)
  const wish = new THREE.Vector2();
  let dropClock = 0;
  player.hooks.sport = (dt, input, camYaw) => {
    // the drop runs on real time (a frame's dt is capped at 0.05 s: at a low frame rate the fall would run slow, and the
    // server, holding it to real time, would keep pulling it down); nothing to hit up there, so a long step is safe
    const now = performance.now(), real = dropClock ? Math.min(0.25, (now - dropClock) / 1000) : dt;
    dropClock = now;
    if (state === "ground") return false;
    if (state === "fall" || state === "glide") dt = Math.max(dt, real);
    if (state === "rocket") {
      // in the hall, where you stand in it (it moves; you with it), and out through the hatch when you hop
      const R = setShip(drop.tm, clock), out = cabin.step(real);
      rocket.localToWorld(pos.copy(cabin.feet));
      vel.set(0, 0, 0);
      ps.yaw = R.ry;
      ps.grounded = !cabin.hopping;
      look(R);
      if (input.jump) drop.press();
      if (out) away();
      return true;
    }
    const mx = input.move.x, my = input.move.y, fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    wish.set(mx * rx + my * fx, mx * rz + my * fz);
    if (wish.lengthSq() > 1) wish.normalize();
    const g = ground(pos.x, pos.z);
    if (state === "fall") {
      const F = DROP.fall, dive = (diving = my > 0.6 && Math.abs(mx) < 0.5); // (forward, hard: head down, faster)
      vel.y = Math.max(-(dive ? F.dive : F.terminal), vel.y - F.gravity * dt);
      vel.x += (wish.x * F.steer - vel.x) * Math.min(1, dt * 2.2);
      vel.z += (wish.y * F.steer - vel.z) * Math.min(1, dt * 2.2);
      if (input.jump) drop.press();
      if (!stowed && pos.y - g < DROP.glideAt) open();
    } else {
      if (input.jump) drop.press();
    }
    if (state === "glide") {
      const G = DROP.glide;
      vel.y = -G.sink;
      vel.x += (wish.x * G.speed - vel.x) * Math.min(1, dt * 1.6);
      vel.z += (wish.y * G.speed - vel.z) * Math.min(1, dt * 1.6);
    }
    const y0 = pos.y;
    pos.addScaledVector(vel, dt);
    if (Math.hypot(vel.x, vel.z) > 1) ps.yaw = Math.atan2(vel.x, vel.z);
    ps.grounded = ps.flying = ps.floating = false;
    const floor = map.standAt ? map.standAt(pos.x, pos.z, y0) : g; // (a place's deck or a roof under it stops the fall too)
    if (pos.y <= floor + 0.05) land(floor);
    return true;
  };
  player.hooks.sport.showsYou = true; // (world.js draws your Sendling: on the deck, falling, gliding)
  function open() {
    if (state !== "fall") return;
    state = "glide";
    stowed = false;
    wingAt = secs();
    glider.visible = true;
    Chip.play("royaleWing", { k: 1 });
    D.glide?.();
  }
  /** The glider folded away: you fall on from here. */
  function fold() {
    if (state !== "glide" || !canStow(upNow(), stows)) return;
    state = "fall";
    stowed = true;
    stows++;
    wingAt = secs();
    glider.visible = false;
    Chip.play("royaleWing", { k: 0 });
    D.stow?.();
  }
  /** Clear of the ship: the fall begins. */
  function away() {
    state = "fall";
    meta.cam.deck?.(null);
    vel.set(0, -8, 0);
    D.jump?.();
  }
  function land(floor = ground(pos.x, pos.z)) {
    const v = -vel.y;
    state = "ground";
    stowed = false;
    stows = 0;
    meta.cam.deck?.(null);
    if (v > 20) Chip.play("royaleThump", { k: Math.min(1, v / 62) }), haptic("land", 2, true), meta.cam.shake?.(0.7 * Math.min(1, v / 62), still); // (down without the wing: a thump, no harm done)
    glider.visible = false;
    pos.y = floor + 0.05;
    vel.set(0, 0, 0);
    ps.grounded = true;
    meta.cam.airborne?.(false);
  }

  const drop = {
    tm: 0,
    cabin,
    get state() { return state; },
    /** The glider folded away by hand (it won't open by itself). */
    get stowed() { return stowed; },
    get up() { return upNow(); },
    on(cb) { Object.assign(D, cb); },
    /** Aboard (the match began; or a page back mid-ride): at the glass. */
    board() {
      state = said = "rocket";
      stowed = false;
      stows = 0;
      cabin.board();
      rocket.localToWorld(pos.copy(cabin.feet));
      meta.cam.airborne?.(true);
    },
    /** What the one press does now: "jump" | "open" | "stow", or null (the hatch is shut, too low, you're down). */
    get can() {
      if (state === "rocket") return cabin.hopping ? null : rocketAt(plan, drop.tm).over ? "jump" : null;
      if (state === "fall") return upNow() > ROOM ? "open" : null;
      return state === "glide" && canStow(upNow(), stows) ? "stow" : null;
    },
    press() {
      const what = drop.can;
      if (what === "jump") return cabin.hop();
      if (!what || secs() - wingAt < HOLD) return;
      what === "open" ? open() : fold();
    },
    /** A correction in the drop: there, at the speed you had (place() would stop you, and you'd lag its fall again). */
    snapTo(p) {
      if (state !== "fall" && state !== "glide") return false;
      pos.set(p[0], p[1], p[2]);
      return true;
    },
    /** The server's word on your state, when it differs (a forced jump when the rocket leaves; landed). */
    serverSays(st, p) {
      said = st;
      const up = st === "fall" || st === "glide";
      if (!(up && (state === "ground" || state === "rocket"))) splitAt = 0;
      if (st === state) return;
      if (st === "fall" && state === "rocket" && !p) return void ((state = "fall"), meta.cam.deck?.(null), vel.set(0, -8, 0));
      if (st === "glide" && state === "fall") return void (secs() - wingAt > HEARD && open()); // (just folded: it hasn't heard yet; if it never does, update() below)
      if (st === "ground" && state !== "ground") return land();
      // the server has you in the drop while this page has you on the ground or the rocket (a page back mid-drop, a lost
      // correction): up there, where it has you, when it's well up or it has said so for a while (not just a moment behind)
      if (up && p && (state === "ground" || state === "rocket")) {
        const now = performance.now();
        splitAt ||= now;
        if (state === "rocket" || p[1] - ground(p[0], p[2]) > SPLIT_UP || now - splitAt > SPLIT_MS) {
          splitAt = 0;
          state = st;
          meta.cam.deck?.(null);
          glider.visible = st === "glide";
          pos.set(p[0], p[1], p[2]);
          vel.set(0, st === "fall" ? -8 : -DROP.glide.sink, 0);
          ps.grounded = false;
          meta.cam.airborne?.(true);
        }
        return;
      }
      if (st === "rocket" && state !== "rocket") drop.board();
    },
    update(dt, t, tm, reduced) {
      drop.tm = tm;
      if (state === "fall" && stowed && said === "glide" && secs() - wingAt > HEARD) open(); // (it never heard you put it away: the wing's still out there)
      // near the ground the view comes up from the island to the horizon, so you land looking where you'll walk (unless
      // you've been looking round yourself)
      if ((state === "fall" || state === "glide") && upNow() < 130 && meta.cam.state.aimedAt < 0) meta.cam.state.pitch += (0.24 - meta.cam.state.pitch) * Math.min(1, dt * 1.6);
      still = Boolean(reduced);
      clock = t;
      const R = state === "rocket" ? rocketAt(plan, tm) : setShip(tm, t); // (aboard, it moves with you: the hook above, so the two never part by a frame)
      rocket.visible = !R.gone || tm < plan.rocket.ms / 1000 + 8;
      if (rocket.visible) rocket.userData.burn(reduced ? 0 : t);
      cabin.update(dt, t, { aboard: state === "rocket", over: R.over, d: rocket.visible ? rocket.position.distanceTo(pos) : 1e4, reduced: still });
      // the fire: yours and everyone's falling fast enough, high enough
      bodies.length = 0;
      const heatAt = (p, v) => {
        const agl = p.y - Math.max(0, ground(p.x, p.z)), sp = v.length();
        const band = THREE.MathUtils.smoothstep(p.y, DROP.fireballTo, DROP.fireballTo + 120) * (1 - THREE.MathUtils.smoothstep(p.y, DROP.fireballFrom, DROP.fireballFrom + 60));
        return Math.max(heatOf(sp, agl) * band, band * 0.85 * THREE.MathUtils.smoothstep(sp, 30, 60));
      };
      if (state === "fall") {
        const h = heatAt(pos, vel);
        if (h > 0.01) bodies.push({ id: "me", p: pos, v: vel, heat: h, mine: true });
      }
      // everyone else's: the three nearest burning (the fire's own pool holds four, one kept for yours)
      near.length = 0;
      for (const o of others) if (o.state === "fall") { const h = heatAt(o.p, o.v); if (h > 0.01) near.push({ id: o.id, p: o.p, v: o.v, heat: h, d: o.p.distanceToSquared(pos) }); }
      near.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(3, near.length); i++) bodies.push(near[i]);
      fire.update(dt, t, bodies, reduced);
      up.clear(), up.add(meta.avatar);
      air.pose(meta.avatar, state === "fall" || state === "glide" ? state : null, dt, t, { dive: state === "fall" && diving, still: reduced });
      for (const o of others) if (o.avatar) up.add(o.avatar), air.pose(o.avatar, o.state, dt, t, { still: reduced });
      air.keep(up);
      flock.count = 0;
      for (const o of others) if (o.state === "glide" && flock.count < 48) flock.setMatrixAt(flock.count++, M4.compose(o.p, Q.setFromEuler(E.set(0, o.yaw ?? 0, 0.06 * Math.sin(t * 0.9 + o.p.x))), ONE));
      if (flock.count) flock.instanceMatrix.needsUpdate = true;
      // the glider leans into the turn
      if (glider.visible) glider.rotation.z = THREE.MathUtils.lerp(glider.rotation.z, -THREE.MathUtils.clamp((vel.x * Math.cos(ps.yaw) - vel.z * Math.sin(ps.yaw)) * 0.04, -0.5, 0.5), Math.min(1, dt * 4));
    },
    others(list) {
      others.length = 0;
      others.push(...list);
    },
    dispose() {
      cabin.dispose();
      meta.cam.deck?.(null);
      fire.dispose?.(); // (its roar is a looping sound: stopped with the land)
      player.hooks.sport = null;
      scene.remove(rocket, flock);
      glider.removeFromParent();
      air.dispose();
      meta.cam.airborne?.(false);
    },
  };
  return drop;
}
