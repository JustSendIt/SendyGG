// Send Royale's drop, on the page: the rocket ship crossing the island with everyone on its deck, the jump (Space, while
// it's over the island), the fall in a ball of fire (the Send Spire's own re-entry: peak/reentry.js) and the glider that
// opens by itself near the ground or on Space (craft3d.js draws the ship and the wing). The fall and the glide follow
// rules.js DROP, the numbers the server keeps everyone to (game/meta/royale-match.mjs move).
//
//   const drop = createDrop({ meta, scene, map, plan, low });   low: a phone, or Low and Medium: fewer pieces
//   drop.update(dt, t, tm, me, reduced)   every frame: tm the match's clock (s), me { state } as the server last said
//   drop.state   "rocket" | "fall" | "glide" | "ground" (yours, on this page)
//   drop.others(list)                     [{ p: Vector3, v: Vector3, state, id, yaw, avatar }] the others falling and gliding, for their fire and their wings
import * as THREE from "three";
import { DROP, rocketAt } from "./rules.js";
import { createReentry } from "../peak/reentry.js";
import { heatOf } from "../peak/freefall.js";
import { createAirPose } from "./airpose.js";
import { buildFlock, buildGlider, buildRocket } from "./craft3d.js";

const DECK_Y = DROP.deckY; // (the server starts your fall there too)
const SPLIT_UP = 25, SPLIT_MS = 600; // m, ms: the server has you this far up, or this long, after you've landed: a split, not a lag

export function createDrop({ meta, scene, map, plan, low = false }) {
  const { player } = meta;
  const pos = player.pos, vel = player.vel, ps = player.state;
  let splitAt = 0; // (when the server first said you're up there while this page had you down: serverSays)
  const rocket = buildRocket({ low });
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
  let state = "ground", hint = null;
  const D = { jump: null, glide: null }; // callbacks: tell the server
  const ground = (x, z) => map.heightAt(x, z);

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
      const R = rocketAt(plan, drop.tm);
      const c = Math.cos(R.ry), s = Math.sin(R.ry);
      // on the deck, where you stood on it (the deck moves; you with it)
      const off = drop.deckSpot;
      pos.set(R.x + off.x * c + off.z * s, R.y + DECK_Y, R.z - off.x * s + off.z * c);
      vel.set(0, 0, 0);
      ps.yaw = R.ry;
      ps.grounded = true;
      if (input.jump && R.over) drop.jump();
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
      if (input.jump || pos.y - g < DROP.glideAt) open();
    } else {
      const G = DROP.glide;
      vel.y = -G.sink;
      vel.x += (wish.x * G.speed - vel.x) * Math.min(1, dt * 1.6);
      vel.z += (wish.y * G.speed - vel.z) * Math.min(1, dt * 1.6);
    }
    const y0 = pos.y;
    pos.addScaledVector(vel, dt);
    if (Math.hypot(vel.x, vel.z) > 1) ps.yaw = Math.atan2(vel.x, vel.z);
    ps.grounded = ps.flying = ps.floating = false;
    const floor = map.floorAt ? map.floorAt(pos.x, pos.z, y0) : g; // (a place's deck or roof under it stops the fall too)
    if (pos.y <= floor + 0.05) land(floor);
    return true;
  };
  player.hooks.sport.showsYou = true; // (world.js draws your Sendling: on the deck, falling, gliding)
  function open() {
    if (state !== "fall") return;
    state = "glide";
    glider.visible = true;
    D.glide?.();
  }
  function land(floor = ground(pos.x, pos.z)) {
    state = "ground";
    glider.visible = false;
    pos.y = floor + 0.05;
    vel.set(0, 0, 0);
    ps.grounded = true;
    meta.cam.airborne?.(false);
  }

  const drop = {
    tm: 0,
    deckSpot: { x: 0, z: 0 },
    get state() { return state; },
    on(cb) { Object.assign(D, cb); },
    /** Aboard (the match began; or a page back mid-ride): a spot on the deck of your own. */
    board(spot = Math.random()) {
      state = "rocket";
      drop.deckSpot = { x: (spot - 0.5) * 5, z: -12 + ((spot * 7919) % 1) * 18 };
      meta.cam.airborne?.(true);
    },
    /** Off the rocket: your fall begins where the rocket is (the server's say: it moves you there too). */
    jump() {
      if (state !== "rocket") return;
      state = "fall";
      vel.set(0, -8, 0);
      D.jump?.();
    },
    /** A correction in the drop: there, at the speed you had (place() would stop you, and you'd lag its fall again). */
    snapTo(p) {
      if (state !== "fall" && state !== "glide") return false;
      pos.set(p[0], p[1], p[2]);
      return true;
    },
    /** The server's word on your state, when it differs (a forced jump when the rocket leaves; landed). */
    serverSays(st, p) {
      const up = st === "fall" || st === "glide";
      if (!(up && (state === "ground" || state === "rocket"))) splitAt = 0;
      if (st === state) return;
      if (st === "fall" && state === "rocket" && !p) return void ((state = "fall"), vel.set(0, -8, 0));
      if (st === "glide" && state === "fall") return open();
      if (st === "ground" && state !== "ground") return land();
      // the server has you in the drop while this page has you on the ground or the rocket (a page back mid-drop, a lost
      // correction): up there, where it has you, when it's well up or it has said so for a while (not just a moment behind)
      if (up && p && (state === "ground" || state === "rocket")) {
        const now = performance.now();
        splitAt ||= now;
        if (state === "rocket" || p[1] - ground(p[0], p[2]) > SPLIT_UP || now - splitAt > SPLIT_MS) {
          splitAt = 0;
          state = st;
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
      const R = rocketAt(plan, tm);
      rocket.visible = !R.gone || tm < plan.rocket.ms / 1000 + 8;
      rocket.position.set(R.x, R.y, R.z);
      rocket.rotation.set(0, R.ry, 0);
      if (rocket.visible) rocket.userData.burn(reduced ? 0 : t);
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
      // the "jump now" hint: the rocket over the island and you on it
      const can = state === "rocket" && R.over;
      if (can !== hint) (hint = can), drop.onHint?.(can, R);
    },
    others(list) {
      others.length = 0;
      others.push(...list);
    },
    onHint: null,
    dispose() {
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
