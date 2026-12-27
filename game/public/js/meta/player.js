// The Sendling controller: walk and run with weight (accelerate, skid, turn),
// jump with coyote time and a buffered press, a variable height (let go early
// for a hop), a double jump with a flip, a ground-pound (Space with S held, or
// C, in the air), ground snapping over bridges and steps, walls from the
// colliders, a head bump on ceilings (Send Blocks are hit from below), and a
// quick respawn at the last safe spot when you fall off an island.
//
// Sendy's family are rockets: a double-tap of jump starts rocket flight (hold
// jump to climb, the descend input to come down, run to boost; let go of
// everything and he sinks gently, easing in, until any input), another
// double-tap ends it, and touching down lands him. Out of
// flight a long fall never hurts: once the ground is far below (or gone) his
// flame brakes the fall to a gentle float. He can perch on any roof he comes
// down onto, and the islands' rock is solid to anything in the air.
//
// The clouds (clouds.js, through hooks.cloud) are trampolines: falling onto a
// cloud's top (never flying through it) throws him back up, higher the further
// he fell (sky.json `clouds.bounce`, hooks.bounce), higher still with jump held
// at the touchdown or after a ground-pound; left alone the bounces die down to
// little hops, and steering off the edge floats him down as any long fall does.
//
// Run (Shift) in flight is a blast-off: a kick of speed and a hard push up to
// the boosted cruise. Nitro (a double-tap of forward, input.nitro) gives three
// seconds of more speed than either on foot, then needs five seconds to
// recharge; a press before then is only a "not ready" event. Flying, it burns
// for as long as you keep moving, and a press lights it again any time.
//
// A dodge (a double-tap of A or D, input.dodge -1 or 1) is a quick sidestep across the camera's view, on foot, in the
// air or flying: a short burst to that side with whatever he was doing along the other way kept under it, and the way
// he faces left alone; then a moment before the next. Rides, skis and the sea have their own controls (A and D steer),
// so they never see one.
//
// Everything is in metres and seconds; nothing allocates per frame.
import * as THREE from "three";
import { holdLine, holdTop } from "./edge.js";
import { gaugeStep, onRoad } from "./roadcharge.js";

export const TUNE = {
  walk: 4.6,
  run: 8.8,
  accel: 52,
  airAccel: 20,
  decel: 40,
  turn: 13,
  jump: 9.2,
  doubleJump: 8.4,
  gravity: 26,
  fallMul: 1.55,
  cutMul: 2.4, // gravity while rising with the jump let go: a short hop
  maxFall: 36,
  coyote: 0.12,
  buffer: 0.14,
  poundHang: 0.16,
  poundSpeed: 34,
  radius: 0.42,
  height: 1.75,
  step: 0.55,
  killY: -24,
  // rocket flight
  doubleTap: 0.3, // s: two jump presses this close start (or end) flight
  fly: 12, // m/s across
  flyBoost: 20, // running (Shift, the stick at full tilt): the blast-off's cruise
  blastKick: 7, // m/s added at once as a blast-off starts
  blastPush: 0.5, // s of hard acceleration after it (×2.4)
  flyAccel: 26,
  flyDrift: 12, // braking to a hover with nothing pressed
  flyTurn: 7,
  climb: 8, // m/s up, jump held
  descend: 8, // m/s down, the descend input held
  climbAccel: 30,
  sink: 2, // m/s down in flight with nothing pressed (no hanging still in the air)
  zeroG: 5, // m/s up (jump held) or down (the descend input held) when weightless: the Holo Moon's Zero-G (space.js)
  sinkEase: 0.8, // s to ease into it
  kick: 6, // m/s up as flight starts: the lift-off
  ceiling: 1400, // y: up through the sky, into space and past the moon (sky.json `ceiling`; the server's maxY is 1600)
  flyFloor: -21, // a little over the kill plane: flight never takes you under it
  // the thin air: from thinFrom up to thinTo, climbs, descents and long falls speed up to thinClimb m/s (the server
  // lets 30 up, 80 down), so space is a minute away, not five
  thinFrom: 60,
  thinTo: 300,
  thinClimb: 28,
  // floating down
  float: 5.5, // m/s: the fall speed his flame holds a long fall to
  floatGap: 3.4, // m: a fall is long when the ground is further below than this (a hop or a double jump never is)
  floatBrake: 42, // m/s² of braking down to the float
  rock: 17, // m: the islands' rock under y = 0, solid from the side and below
  // nitro (a double-tap of forward): faster than running or the blast-off, Shift or not
  nitro: 3, // s it lasts
  nitroCool: 5, // s to recharge after it ends
  nitroStill: 0.35, // s with nothing held that ends it in flight (it never runs out up there, and is ready again at once)
  nitroWalk: 14, // m/s on foot (1.6× the run)
  nitroFly: 30, // m/s flying (1.5× the blast-off)
  nitroKick: 9, // m/s added at once as it starts
  nitroAccel: 2.4, // × the acceleration while it lasts
  // the dodge (a double-tap of A or D)
  dodge: 0.18, // s the burst lasts
  dodgeWalk: 15, // m/s to the side on foot or in the air (about 2.7 m, then the skid)
  dodgeFly: 20, // m/s to the side flying (with nitro's 30 ahead, 36 in all: under the server's 40)
  dodgeCool: 0.5, // s before the next
};

export function createPlayer({ colliders, layout, bus, edge = null }) {
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const safe = new THREE.Vector3();
  let safeYaw = 0;
  const s = {
    yaw: 0,
    grounded: true,
    groundY: 0,
    coyote: 0,
    buffer: 0,
    jumps: 0,
    pound: 0, // 0 none, 1 hanging, 2 falling
    poundT: 0,
    airTime: 0,
    safeT: 0,
    turnRate: 0,
    stepT: 0,
    target: null, // tap-to-walk: { x, z, then }
    frozen: false,
    speed: 0,
    flying: false,
    floating: false, // a long fall, held to TUNE.float
    roof: false, // standing on a wall's top (a perch)
    climb: 0, // flight's vertical intent: 1 up, -1 down, 0 hover
    boost: false,
    clock: 0, // s of play (a jump press without its own time stamp is timed by it)
    lastTap: -Infinity, // when the last jump press was (s)
    bumpT: 0, // s after a head bump in flight (no climbing into the block again)
    gravity: 1, // × TUNE.gravity (the moon's is low: space.js)
    launch: 0, // m/s straight up while a launch pad has you (pads.js); 0 otherwise
    idleAir: 0, // s flying with nothing pressed
    sinking: false, // flying, nothing pressed: drifting down
    blastT: 0, // s left of a blast-off's hard push
    nitroT: 0, // s of nitro left
    coolT: 0, // s until nitro is ready again
    stillT: 0, // s with nothing held (in flight that ends nitro)
    road: false, // on a road (roadcharge.js): nitro lasts there
    dodgeT: 0, // s left of a dodge's burst
    dodgeCool: 0, // s until the next dodge
    dodgeX: 0, // the dodge's way (a unit vector across the view)
    dodgeZ: 0,
    apexY: 0, // the highest he's been since he last stood, flew or bounced (a bounce's height comes from the fall)
    bouncing: false, // thrown up by a cloud: no float and no short hop on the way up or back down onto it
    away: null, // what moved you this step in place of your own legs ("sport", "climb", "swim", or a mount), or null
    feather: 1, // × the pull of gravity (a Send Block's power: fun/cube-powers.js; 1: none)
    glide: 0, // m/s a fall is held to by a power (0: none)
    spring: 0, // 1: a landing throws you back up (a power)
    mount: null, // the ride that moved you this step ("car", "sled", "bike", "moto", "atv", "ski", "ride", "surf", "skate"), or null (camera.js)
  };
  const wish = new THREE.Vector2();
  const NS = { active: 0, cool: 0, ready: true };
  // the sea (swim.js sets these): swim(dt, input, camYaw) moves you while you're in the water and answers true;
  // surface(x, z) is the water's height there (a fall onto the sea is never a long one).
  // the clouds (clouds.js): cloud(x, z, y0, y1) → { id, top } when feet going down from y0 to y1 crossed a cloud's
  // top; cloudBelow(x, z, y) → the highest cloud top under y (or -Infinity); bounce(fallH, held, pound, top) → m/s up
  // the lily pads (sea/lilies.js): pad(x, z, y0, y1) → { id, top, bounce(fallH, held, pound, top) → m/s } the same way,
  // a trampoline on the sea (a "padBounce", not a "cloudBounce"); padBelow(x, z, y) → the highest pad top near (x, z)
  // the mountains (ski/index.js): ski(dt, input, camYaw) moves you while you're on skis or a chairlift and answers true; a jet ski (jetski.js): ride(dt, input, camYaw), the same
  // a car on the Send Sky Circuit (circuit/index.js): car(dt, input, camYaw), the same, ahead of every other vehicle
  // the Send Spire (peak/index.js): climb(dt, input, camYaw) moves you while you climb, BASE jump or fly a canopy there and
  // answers true; fall(pos, vel) → m/s a long fall may come down at (a fall from space: re-entry), or undefined
  const hooks = { swim: null, surface: null, cloud: null, cloudBelow: null, bounce: null, pad: null, padBelow: null, ski: null, ride: null, skate: null, sled: null, car: null, shore: null, sport: null, climb: null, fall: null, legs: null }; // (shore(x, z): the mountains' ground under the sea's edge, or null: ski/index.js, swim.js)
  const [bx0, bz0, bx1, bz1] = layout.bounds;

  /** Puts you at (x, y, z) on the ground. keepAir: in the air you stay there, flight and all (a server correction). */
  function place(x, y, z, yaw = s.yaw, keepAir = false) {
    pos.set(x, y, z);
    vel.set(0, 0, 0);
    s.yaw = yaw;
    s.target = null;
    s.apexY = y;
    if (keepAir && !s.grounded) return;
    s.grounded = true;
    s.pound = 0;
    s.jumps = 0;
    s.flying = s.floating = s.roof = s.sinking = false;
    s.climb = 0;
    s.idleAir = 0;
    s.lastTap = -Infinity;
    s.bouncing = false;
    // (a land you go indoors in says how far up its floor may be, layout.lift: the floor you were put on, never the
    // ceiling or the storey over it; anywhere else, and with no floor that near, the top of what stands there)
    let g = layout.lift ? colliders.ground(x, z, y, layout.lift, true) : -Infinity;
    if (g === -Infinity) g = colliders.ground(x, z, y + 2, 2.5, true);
    if (g > -Infinity) {
      pos.y = g;
      s.roof = colliders.roof;
    }
    // (in a land, a spot over a rift or water is never where a fall brings you back)
    if (!layout.safeAt || layout.safeAt(pos.x, pos.z, s.roof)) {
      safe.copy(pos);
      safeYaw = yaw;
    }
  }

  function startFlying() {
    s.flying = true;
    s.floating = s.roof = false;
    s.pound = 0;
    s.grounded = false;
    s.coyote = s.buffer = 0;
    s.jumps = 2;
    vel.y = Math.max(vel.y, TUNE.kick);
    bus.emit("flyStart", { p: pos });
  }
  function stopFlying(landed) {
    s.flying = s.boost = s.sinking = false;
    s.climb = 0;
    s.idleAir = 0;
    if (!landed) {
      s.floating = true; // he floats down from wherever he stopped
      s.jumps = 1; // one more press is a double jump
    }
    bus.emit("flyStop", { landed, p: pos });
  }

  /** A kick of speed the way you're going (or facing), never past `cap`. */
  function kick(dv, cap) {
    let kx = wish.x, kz = wish.y;
    if (Math.hypot(kx, kz) < 0.01) (kx = Math.sin(s.yaw)), (kz = Math.cos(s.yaw));
    vel.x += kx * dv;
    vel.z += kz * dv;
    const h = Math.hypot(vel.x, vel.z);
    if (h > cap) (vel.x *= cap / h), (vel.z *= cap / h);
  }

  /**
   * Off a cloud's top (hooks.cloud's { id, top }): back up, as fast as the fall earned (clouds.js decides how fast); or
   * off a lily pad's (hooks.pad's, with its own bounce: event "padBounce").
   */
  function bounceOff(c, input, event = "cloudBounce") {
    const pounded = s.pound === 2;
    const fallH = Math.max(0, s.apexY - c.top);
    const held = Boolean(input.jumpHeld);
    const fn = c.bounce ?? hooks.bounce;
    const v = fn ? fn(fallH, held, pounded, c.top) : Math.max(7, Math.min(44, 0.85 * Math.sqrt(2 * TUNE.gravity * fallH)));
    pos.y = c.top;
    vel.y = v;
    s.grounded = s.floating = s.roof = false;
    s.pound = 0;
    s.jumps = 1; // a double jump is still there at the top of the arc
    s.coyote = s.buffer = 0;
    s.airTime = 0;
    s.bouncing = true;
    s.apexY = c.top;
    if (event === "padBounce") bus.emit(event, { pad: c.id, top: c.top, v, fallH, held, pound: pounded, p: pos });
    else bus.emit(event, { cloud: c.id, top: c.top, v, fallH, held, pound: pounded, p: pos });
  }

  // the islands' rock: under the ground (y 0, or a beach's sand: layout.groundAt) to TUNE.rock down, wherever the island
  // is (a land with its own terrain: its ground is a heightfield, no slab under it)
  const inRock = (x, z, y) => !layout.terrain && y < (layout.groundAt ? Math.min(0, layout.groundAt(x, z)) : 0) - 0.05 && y + TUNE.height > -TUNE.rock && Boolean(layout.islandAt(x, z));
  // the thin air: 0 up to thinFrom, 1 from thinTo (eased)
  const thinK = (y) => {
    if (layout.thinAir === false) return 0;
    const k = Math.max(0, Math.min(1, (y - TUNE.thinFrom) / (TUNE.thinTo - TUNE.thinFrom)));
    return k * k * (3 - 2 * k);
  };
  // the world's edge (edge.js): the tops of the ski mountains round the islands' centre, the ring's border over them
  const [wcx, wcz] = layout.center ?? [(bx0 + bx1) / 2, (bz0 + bz1) / 2]; // (Sendy Universe: the world's center, as the server's edge)
  // the world's edge: the ski mountains' tops (edge.js), or a land's own (land/: `edge.holdLine`, `edge.holdTop`)
  const holdLineAt = edge?.holdLine ?? ((p, v) => holdLine(p, v, wcx, wcz));
  const holdTopAt = edge?.holdTop ?? ((p, v, y0) => holdTop(p, v, y0, wcx, wcz));

  /** One step. input: controls.state; camYaw: the camera's orbit angle (radians). */
  function update(dt, input, camYaw) {
    if (s.frozen) return; // (a ride you're on stays your mount)
    s.mount = s.away = null;
    if (hooks.sport?.(dt, input, camYaw)) return void (s.away = "sport"); // in a Send Sports match: sports/index.js keeps you on your athlete
    if (hooks.climb?.(dt, input, camYaw)) return void (s.away = "climb"); // on the Send Spire's face, BASE jumping off it, under a canopy: peak/index.js has you
    if (hooks.car?.(dt, input, camYaw)) return void (s.mount = s.away = "car"); // driving a car on the Send Sky Circuit: circuit/index.js has you
    if (hooks.sled?.(dt, input, camYaw)) return void (s.mount = s.away = "sled"); // on a snowmobile: sled/index.js has you (before the snow's own skis)
    if (hooks.bike?.(dt, input, camYaw)) return void (s.mount = s.away = "bike"); // on a mountain bike: bike/index.js has you
    if (hooks.moto?.(dt, input, camYaw)) return void (s.mount = s.away = "moto"); // on a motorbike: moto/index.js has you
    if (hooks.atv?.(dt, input, camYaw)) return void (s.mount = s.away = "atv"); // on an ATV: atv/index.js has you
    if (hooks.ski?.(dt, input, camYaw)) return void (s.mount = s.away = "ski"); // on skis or a chairlift: ski/index.js has you
    if (hooks.ride?.(dt, input, camYaw)) return void (s.mount = s.away = "ride"); // on a jet ski: jetski.js has you
    if (hooks.surf?.(dt, input, camYaw)) return void (s.mount = s.away = "surf"); // on a surfboard: surf/index.js has you (paddling, riding, in the air)
    if (hooks.skate?.(dt, input, camYaw)) return void (s.mount = s.away = "skate"); // on a skateboard: skate/rider.js has you (riding, grinding, in the air)
    if (hooks.swim?.(dt, input, camYaw)) {
      s.away = "swim";
      // in the water: swim.js has you (and the world's edge holds you, as on land)
      if (holdLineAt(pos, vel)) bus.emit("border", { p: pos });
      return;
    }
    // the wish direction, relative to the camera
    let mx = input.move.x, my = input.move.y;
    if (s.target) {
      if (mx || my) s.target = null;
      else {
        const dx = s.target.x - pos.x, dz = s.target.z - pos.z, d = Math.hypot(dx, dz);
        if (d < 0.7) {
          const then = s.target.then;
          s.target = null;
          then?.();
        } else {
          // world direction → input space
          const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
          mx = (dx * rx + dz * rz) / d;
          my = (dx * fx + dz * fz) / d;
          if (d < 3) (mx *= 0.6), (my *= 0.6);
        }
      }
    }
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    wish.set(mx * rx + my * fx, mx * rz + my * fz);
    const mag = Math.min(1, wish.length());
    const running = input.runNow || (s.target && s.target.run);
    if (mag > 0.01) wish.multiplyScalar(1 / Math.max(mag, 1e-6));

    // nitro: a press starts it when it's ready (else a soft "not ready"); it runs out, then recharges. In flight it does
    // neither: it burns for as long as you keep moving, and the next press after a stop lights it again at once
    if (s.flying) s.coolT = 0;
    s.stillT = mag > 0.01 || input.jumpHeld || input.descendHeld || input.nitro ? 0 : s.stillT + dt;
    if (input.nitro) {
      if (s.nitroT <= 0 && s.coolT <= 0) {
        s.nitroT = TUNE.nitro;
        kick(TUNE.nitroKick, s.flying ? TUNE.nitroFly : TUNE.nitroWalk);
        bus.emit("nitroStart", { p: pos, flying: s.flying });
      } else if (s.nitroT <= 0) bus.emit("nitroNotReady", { left: s.coolT });
    }
    // (on a road it lasts, roadcharge.js: a burn holds full, a spent one refills four times as fast)
    s.road = !s.flying && pos.y < 1 && onRoad(pos.x, pos.z);
    let gauge = null;
    if (!s.flying) gauge = gaugeStep(s, dt, s.road, TUNE.nitro, TUNE.nitroCool);
    else if (s.nitroT > 0 && !(s.nitroT = s.stillT < TUNE.nitroStill ? TUNE.nitro : 0)) gauge = "end";
    if (gauge === "end") bus.emit("nitroEnd", { p: pos });
    else if (gauge === "ready") bus.emit("nitroReady", {});
    const nitro = s.nitroT > 0;
    // a dodge: a burst to the camera's left or right (rx, rz is its right), then a moment before the next
    s.dodgeCool = Math.max(0, s.dodgeCool - dt);
    if (input.dodge && s.dodgeCool <= 0 && s.pound === 0) {
      s.dodgeT = TUNE.dodge;
      s.dodgeCool = TUNE.dodge + TUNE.dodgeCool;
      s.dodgeX = rx * Math.sign(input.dodge);
      s.dodgeZ = rz * Math.sign(input.dodge);
      s.target = null;
      bus.emit("dodge", { side: Math.sign(input.dodge), p: pos, flying: s.flying, grounded: s.grounded });
    }
    // a blast-off: the moment run is pressed in flight (with somewhere to go), a kick and a hard push
    const boost = s.flying && Boolean(running) && mag > 0.5;
    if (boost && !s.boost && !nitro) {
      s.blastT = TUNE.blastPush;
      kick(TUNE.blastKick, TUNE.flyBoost);
      bus.emit("blastOff", { p: pos });
    }
    s.boost = boost;
    s.blastT = Math.max(0, s.blastT - dt);
    const top = (nitro ? (s.flying ? TUNE.nitroFly : TUNE.nitroWalk) : s.flying ? (running ? TUNE.flyBoost : TUNE.fly) : running ? TUNE.run : TUNE.walk) * mag * (hooks.legs?.() ?? 1); // (hooks.legs: a land's drag, the Colosseum's quicksand)

    // horizontal velocity: accelerate toward the wish, brake without one (in flight, drift to a hover); a dodge's burst
    // sets the speed to its side and keeps the rest (running forward and dodging right goes forward and right)
    if (s.dodgeT > 0) {
      s.dodgeT = Math.max(0, s.dodgeT - dt);
      const v = s.flying ? TUNE.dodgeFly : TUNE.dodgeWalk, along = vel.x * s.dodgeX + vel.z * s.dodgeZ;
      vel.x += s.dodgeX * (v - along);
      vel.z += s.dodgeZ * (v - along);
    } else if (s.pound === 0) {
      const tx = wish.x * top, tz = wish.y * top;
      const push = nitro ? TUNE.nitroAccel : s.blastT > 0 ? 2.4 : 1;
      const a = (s.flying ? (mag > 0.01 ? TUNE.flyAccel * push : TUNE.flyDrift) : s.grounded ? (mag > 0.01 ? TUNE.accel : TUNE.decel) : TUNE.airAccel * (nitro ? 1.6 : 1)) * dt;
      const dx = tx - vel.x, dz = tz - vel.z, dl = Math.hypot(dx, dz);
      if (dl <= a) (vel.x = tx), (vel.z = tz);
      else (vel.x += (dx / dl) * a), (vel.z += (dz / dl) * a);
    }
    const hs = Math.hypot(vel.x, vel.z);
    s.speed = hs;
    // turn to face the way you go (a flyer banks round more slowly); a dodge is a sidestep, so not to its side
    if (hs > 0.25 && s.pound === 0 && s.dodgeT <= 0) {
      const want = Math.atan2(vel.x, vel.z);
      let d = want - s.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const rate = s.flying ? TUNE.flyTurn : TUNE.turn;
      const step = Math.max(-rate * dt, Math.min(rate * dt, d));
      s.yaw += step;
      s.turnRate = step / Math.max(dt, 1e-4);
    } else s.turnRate *= 0.8;

    // a double-tap of jump starts flight, or ends it (timed by the presses themselves, so a slow frame doesn't stretch it)
    s.clock += dt;
    let toggled = false;
    if (input.jump) {
      const at = input.jumpAt ?? s.clock;
      if (input.jumpAt0 != null) s.lastTap = input.jumpAt0; // (both taps in one slow frame: still a pair)
      if (at - s.lastTap <= TUNE.doubleTap) {
        toggled = true;
        s.lastTap = -Infinity; // a third press starts a new pair
        if (s.flying) stopFlying(false);
        else if (!layout.noFly) startFlying(); // (a land under the ground, indoors or in a pit has no flight: land/realm.js)
        else bus.emit("flyNot", { p: pos }); // (asked for, and there's none here now: an empty jetpack says so, royale/jetpack.js)
      } else s.lastTap = at;
    }

    // jumping
    if (s.flying) s.buffer = s.coyote = 0;
    else {
      if (input.jump && !toggled) s.buffer = TUNE.buffer;
      else s.buffer = Math.max(0, s.buffer - dt);
      s.coyote = s.grounded ? TUNE.coyote : Math.max(0, s.coyote - dt);
      if (input.pound && !s.grounded && s.pound === 0 && s.airTime > 0.08 && !toggled) {
        s.pound = 1;
        s.poundT = TUNE.poundHang;
        vel.set(0, 0, 0);
        s.buffer = 0;
        bus.emit("poundStart", { p: pos });
      } else if (s.buffer > 0 && s.pound === 0) {
        if (s.grounded || s.coyote > 0) {
          vel.y = TUNE.jump;
          s.grounded = false;
          s.roof = false;
          s.coyote = 0;
          s.buffer = 0;
          s.jumps = 1;
          bus.emit("jump", { double: false, p: pos });
        } else if (s.jumps < 2 && input.jump) {
          vel.y = TUNE.doubleJump;
          s.jumps = 2;
          s.buffer = 0;
          bus.emit("jump", { double: true, p: pos });
        }
      }
    }

    // up and down: flight's thrust, a pound, gravity (a long fall floats)
    if (s.flying) {
      s.bumpT = Math.max(0, s.bumpT - dt);
      s.climb = (input.jumpHeld && !s.bumpT ? 1 : 0) - (input.descendHeld ? 1 : 0);
      // nothing pressed (no move, no climb, no nitro): he doesn't hang in the air, he sinks gently, eased in;
      // any input stops it at once
      s.idleAir = s.climb === 0 && mag <= 0.01 && !input.jumpHeld && s.nitroT <= 0 ? s.idleAir + dt : 0;
      const sk = Math.min(1, s.idleAir / TUNE.sinkEase), sink = sk * sk * (3 - 2 * sk);
      s.sinking = sink > 0.05;
      const thin = thinK(pos.y) * (TUNE.thinClimb / TUNE.climb - 1) + 1; // faster in the thin air
      let ty = s.climb > 0 ? TUNE.climb * thin : s.climb < 0 ? -TUNE.descend * thin : -TUNE.sink * sink;
      if (ty > 0) ty *= Math.max(0, Math.min(1, (TUNE.ceiling - pos.y) / 4)); // easing in under the ceiling
      if (ty < 0) ty *= Math.max(0, Math.min(1, (pos.y - TUNE.flyFloor) / 3));
      const dv = ty - vel.y, a = TUNE.climbAccel * thin * dt;
      vel.y += Math.abs(dv) <= a ? dv : Math.sign(dv) * a;
      if (s.launch > 0) vel.y = s.launch; // a launch pad's blast (pads.js) has you
    } else if (s.pound === 1) {
      s.poundT -= dt;
      vel.y = 0;
      if (s.poundT <= 0) {
        s.pound = 2;
        vel.y = -TUNE.poundSpeed;
      }
    } else if (!s.grounded && s.gravity === 0 && s.pound === 0) {
      // weightless (the Holo Moon's Zero-G): jump held drifts you up, the descend input down; let go and you coast to
      // a hover (a pound still dives you to the floor)
      const ty = ((input.jumpHeld ? 1 : 0) - (input.descendHeld ? 1 : 0)) * TUNE.zeroG;
      vel.y += (ty - vel.y) * (1 - Math.exp(-(ty ? 2.5 : 0.8) * dt));
      s.floating = true;
    } else if (!s.grounded) {
      let g = TUNE.gravity * s.gravity * s.feather;
      if (vel.y < 0) g *= TUNE.fallMul;
      else if (!input.jumpHeld && s.jumps === 1 && !s.bouncing) g *= TUNE.cutMul;
      // a long fall: the ground is far below, or there's none (a cloud or a lily pad under a bounce is a trampoline, not a fall)
      if (vel.y < 0 && !s.floating && s.pound === 0) {
        const cloud = Math.max(hooks.cloudBelow?.(pos.x, pos.z, pos.y) ?? -Infinity, hooks.padBelow?.(pos.x, pos.z, pos.y) ?? -Infinity);
        if (!s.bouncing || cloud === -Infinity) {
          s.bouncing = false;
          const below = Math.max(colliders.ground(pos.x, pos.z, pos.y, 0, true), hooks.surface?.(pos.x, pos.z) ?? -Infinity, cloud);
          if (below === -Infinity || pos.y - below > TUNE.floatGap) s.floating = true;
        }
      }
      if (s.floating && s.pound === 0 && vel.y <= 0) {
        const fl = hooks.fall?.(pos, vel) ?? TUNE.float + thinK(pos.y) * (TUNE.thinClimb - TUNE.float); // a long fall from space comes down faster (re-entry: hooks.fall)
        if (vel.y < -fl) vel.y = Math.min(-fl, vel.y + TUNE.floatBrake * dt);
        else vel.y = Math.max(-fl, vel.y - g * dt);
      } else vel.y = Math.max(-TUNE.maxFall, vel.y - g * dt);
      if (s.glide > 0 && vel.y < -s.glide && s.pound === 0) vel.y = Math.min(-s.glide, vel.y + (TUNE.floatBrake + g) * dt); // (Bubble Float: down gently from anywhere)
    }

    // move in small steps (a pound falls fast) and resolve against the world
    const dist = Math.hypot(vel.x * dt, vel.y * dt, vel.z * dt);
    const n = Math.min(6, Math.max(1, Math.ceil(dist / 0.35)));
    const h = dt / n;
    const wasGrounded = s.grounded;
    let landed = false, impact = 0, came = 0;
    for (let i = 0; i < n; i++) {
      const px = pos.x, pz = pos.z;
      pos.x += vel.x * h;
      pos.z += vel.z * h;
      colliders.push(pos, TUNE.radius, pos.y, pos.y + TUNE.height, layout.step ?? TUNE.step); // (a land's own step: the Colosseum's tiers)
      // beside an island, under its rim: its rock face stops you (slide along it)
      if (inRock(pos.x, pos.z, pos.y) && !inRock(px, pz, pos.y)) {
        if (!inRock(pos.x, pz, pos.y)) (pos.z = pz), (vel.z = 0);
        else if (!inRock(px, pos.z, pos.y)) (pos.x = px), (vel.x = 0);
        else (pos.x = px), (pos.z = pz), (vel.x = vel.z = 0);
      }
      // nobody goes past the tops of the ski mountains (edge.js): on foot, swimming or flying low (you slide along it);
      // over its top, out as far as the ring's border
      if (holdLineAt(pos, vel)) bus.emit("border", { p: pos });
      const prevY = pos.y;
      pos.y += vel.y * h;
      // head bump
      if (vel.y > 0) {
        const ceil = ceilingAt(pos.x, pos.z, prevY + TUNE.height, pos.y + TUNE.height);
        if (ceil) {
          pos.y = ceil.y0 - TUNE.height - 0.01;
          vel.y = s.flying ? -3 : -1;
          if (s.flying) s.bumpT = 0.35; // a bounce off it, not a buzz against it
          bus.emit("headBump", { tag: ceil.tag, p: pos });
        } else if (!layout.terrain && prevY + TUNE.height <= -TUNE.rock && pos.y + TUNE.height > -TUNE.rock && layout.islandAt(pos.x, pos.z)) {
          pos.y = -TUNE.rock - TUNE.height - 0.01; // an island's underside
          vel.y = 0;
        }
      }
      if (pos.y > (layout.ceiling ?? TUNE.ceiling)) (pos.y = layout.ceiling ?? TUNE.ceiling), (vel.y = Math.min(0, vel.y)); // (a land's own roof: a cave's)
      if (s.flying && pos.y < TUNE.flyFloor) (pos.y = TUNE.flyFloor), (vel.y = Math.max(0, vel.y));
      // out past the edge, high up: coming down to its top holds you there, flying (never down onto the far sides)
      if (holdTopAt(pos, vel, prevY)) {
        if (!s.flying) startFlying(), (vel.y = 0);
        bus.emit("border", { p: pos, top: true });
      }
      // a cloud's top: falling onto it bounces you back up (flying through one never does; from below you pass through);
      // a lily pad's the same, down on the sea
      if (vel.y < 0 && !s.flying) {
        const c = hooks.cloud?.(pos.x, pos.z, prevY, pos.y);
        if (c) bounceOff(c, input);
        else {
          const lily = hooks.pad?.(pos.x, pos.z, prevY, pos.y);
          if (lily) bounceOff(lily, input, "padBounce");
        }
      }
      // the ground: snap down a little while walking (bridges arch, pads step), land when falling onto it
      const g = colliders.ground(pos.x, pos.z, Math.max(pos.y, prevY), layout.step ?? TUNE.step, true);
      const roof = colliders.roof;
      const snap = s.grounded && vel.y <= 0 ? layout.step ?? TUNE.step : 0.02;
      if (s.flying && g > -Infinity && vel.y > -0.05 && pos.y <= g + snap) {
        // skimming in flight (level or climbing): ride up over the roof edge or the step, still flying
        if (pos.y < g) pos.y = g;
      } else if (g > -Infinity && vel.y <= 0 && pos.y <= g + snap) {
        if (!s.grounded) {
          landed = true;
          impact = Math.min(1, (came = -vel.y) / 22);
        }
        pos.y = g;
        vel.y = 0;
        s.grounded = true;
        s.groundY = g;
        s.roof = roof;
      } else if (s.grounded && (g === -Infinity || pos.y > g + snap)) {
        s.grounded = false; // walked off an edge: coyote time starts
        s.roof = false;
      }
    }
    if (!s.grounded) s.airTime += dt;
    if (s.grounded || s.flying) (s.apexY = pos.y), (s.bouncing = false);
    else s.apexY = Math.max(s.apexY, pos.y);
    if (landed) {
      // a landing never hurts: the biggest is a squash and some dust
      const pounded = s.pound === 2;
      const flew = s.flying;
      s.pound = 0;
      s.jumps = 0;
      s.airTime = 0;
      s.floating = false;
      if (flew) stopFlying(true);
      bus.emit("land", { impact: pounded ? 1 : impact, pound: pounded, flew, p: pos });
      if (pounded) bus.emit("pound", { p: pos });
      else if (s.spring && !flew) {
        // Boing Heels: back up, a little lower each time; with jump held a little higher, up to 5 m
        const v = input.jumpHeld ? Math.min(16, Math.max(TUNE.jump, came * 0.92 + 2.6)) : came * 0.62;
        if (v > 3.4) {
          vel.y = v;
          s.grounded = false;
          s.jumps = 1;
          s.coyote = s.buffer = 0;
          s.bouncing = true;
          bus.emit("boing", { v, p: pos });
        }
      }
    }
    if (wasGrounded && !s.grounded && s.jumps === 0) s.airTime = 0;

    // footsteps
    if (s.grounded && hs > 1) {
      s.stepT -= dt * (hs / 2.4);
      if (s.stepT <= 0) {
        s.stepT = 1;
        bus.emit("step", { p: pos, speed: hs });
      }
    }

    // a safe spot: on an island, well inside its edge, standing still for a moment (a land with its own terrain says
    // where is safe: layout.safeAt, ground a hero may stand on with no drop beside it)
    if (s.grounded && (layout.safeAt ? true : s.groundY === 0)) {
      const r = layout.safeAt ? layout.safeAt(pos.x, pos.z, s.roof) : layout.islandAt(pos.x, pos.z) && layout.field(layout.islandAt(pos.x, pos.z), pos.x, pos.z) < -2.5;
      if (r) {
        s.safeT += dt;
        if (s.safeT > 0.25) {
          safe.copy(pos);
          safeYaw = s.yaw;
        }
      } else s.safeT = 0;
    }
    // fell off the world
    if (pos.y < TUNE.killY) {
      const from = pos.clone();
      // no safe spot yet (a land entered over a rift or water): the land's start
      const sp = layout.safeAt && !layout.safeAt(safe.x, safe.z) ? layout.launchpad?.spawn : null;
      if (sp) place(sp.x, safe.y, sp.z, sp.ry ?? safeYaw);
      else place(safe.x, safe.y, safe.z, safeYaw);
      bus.emit("respawn", { from, p: pos });
    }
  }

  // the lowest box bottom between two heights over (x, z) (a block or a roof's underside)
  function ceilingAt(x, z, y0, y1) {
    return colliders.ceiling ? colliders.ceiling(x, z, y0, y1) : null;
  }

  return {
    pos,
    vel,
    state: s,
    place,
    update,
    get yaw() {
      return s.yaw;
    },
    get grounded() {
      return s.grounded;
    },
    /** In rocket flight. */
    get flying() {
      return s.flying;
    },
    /** Nitro now: { active (s left), cool (s until ready), ready } (one object, refreshed on each read). */
    get nitro() {
      NS.active = s.nitroT;
      NS.cool = s.coolT;
      NS.ready = s.nitroT <= 0 && s.coolT <= 0;
      return NS;
    },
    /** In the air on a long fall, his flame holding it to a gentle float (or perched on a roof). */
    get floating() {
      return (s.floating && !s.grounded && !s.flying && s.pound === 0) || (s.grounded && s.roof);
    },
    /** Starts (true) or ends (false) rocket flight, as a double-tap would. */
    fly(on) {
      if (on && !s.flying) startFlying();
      else if (!on && s.flying) stopFlying(false);
    },
    /** Tap-to-walk: walk to (x, z), then call then() on arrival. */
    walkTo(x, z, then = null, run = false) {
      s.target = { x, z, then, run };
    },
    stop() {
      s.target = null;
      vel.x = vel.z = 0;
    },
    get safe() {
      return safe;
    },
    /** The sea's hooks (swim.js): { swim, surface }; a jet ski's ride (jetski.js): { ride }. */
    hooks,
    /** × the gravity (1; the moon's is low, and 0 in the Holo Moon's Zero-G: space.js). */
    get gravityScale() {
      return s.gravity;
    },
    set gravityScale(k) {
      s.gravity = k;
    },
    /** A launch pad's blast (pads.js): m/s straight up while flying (0 ends it). */
    launch(v) {
      s.launch = Math.max(0, v);
    },
  };
}
