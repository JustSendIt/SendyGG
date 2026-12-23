// Swimming (UNIVERSE.md §4, "The sea"): the controller while you're in the water between the islands. It
// plugs into player.js through player.hooks (swim takes the frame while you're wet; surface makes a fall onto
// the sea a short one) and keeps to the player's own state, so everything else (the camera, the socket, the
// HUD) reads you as usual. Pure maths over the ocean's queries: no three.js, no DOM (tests run it in Node).
//
//   WASD          swim, relative to the camera, in strokes: each stroke surges and the water's drag slows you
//                 between them (3.2 m/s at the surface, 5.4 with Shift; 3.0 / 5.0 under)
//   Space held    rise (2.8 m/s); at the surface a press is a hop out of the water, and a double-tap launches
//                 rocket flight from it (the second press is the player's own double-tap)
//   S / ↓ held    dive forward and down (controls.js turns them into forward + descend, never a back-stroke)
//   C held        dive straight down (3.2 m/s); touch ⤓, gamepad B
//   W W / ⚡ / RB  a torpedo dash (10 m/s for 1.3 s) on nitro's recharge
//   at an edge    push into an island's rock at the surface (or press Space facing it) to climb out
//
// Buoyancy: at the surface a spring holds your body's centre a little under the waterline, riding the waves;
// under it you drift up at 0.55 m/s when you let go. Breath: 30 s under (sprinting drains it 1.7× as fast),
// back in 3.5 s at the surface. Running out never hurts: you're pushed up to the surface (5 m/s, no diving)
// until you've caught your breath. A sea NPC you're talking to shares its air, so a chat never runs you out. Deep down
// your scuba tank breathes for you (o.tank: sea/scuba.js), and dolphins helping you speed every stroke (o.speedK:
// sea/dolphins.js, 3×; the dash is never slower than that).
//
// Animation codes for the world socket (link.js): s.swim 1 treading water, 2 swimming at the surface, 3 under.
import { TUNE } from "./player.js";

export const SWIM = {
  centre: 0.85, // m from the feet to the body's centre (the point that floats)
  float: 0.18, // m the centre rides under the surface when swimming along
  tread: 0.3, // and when treading water (more of you is under, the head stays out)
  enter: 0.6, // feet this far under the surface: you're in
  submerged: 0.55, // the centre this far under: your head is under (breath runs down)
  speed: 3.2,
  sprint: 5.4,
  under: 3.0,
  underSprint: 5.0,
  rise: 2.8,
  dive: 3.2,
  buoy: 0.55, // m/s up, under the water with nothing pressed
  drag: 1.2, // horizontal water drag: linear (1/s) ...
  quad: 0.25, // ... and quadratic (1/m)
  vquad: 1.2, // vertical quadratic drag past the speed you swim at (a fall into the sea stops in a metre or two)
  vresp: 3, // 1/s: how fast the vertical speed follows what you ask for
  spring: 26, // the surface spring (1/s²) and its damping (1/s)
  damp: 8,
  turn: 6, // rad/s
  breath: 30, // s of air
  refill: 3.5, // s from empty to full at the surface
  sprintDrain: 1.7,
  low: 0.3, // breath this low: the warning
  outPush: 5, // m/s up while out of breath
  outClear: 0.25, // breath back to this (at the surface) ends it
  dash: 10, // m/s: the torpedo dash on nitro's recharge
  dashT: 1.3,
  hop: 6.8, // m/s up: a hop out of the water
  climbMax: 3.4, // m: the highest lip you can pull yourself onto from the water
  climbT: 0.62, // s
  radius: 0.45, // the swimmer's body against the rock
  wade: 0.5, // m under the surface the mountains' shore is shallow enough to walk out onto
  floorPad: 0.55, // the centre stays this far over the seabed
};

/**
 * @param o.player   createPlayer()'s API (pos, vel, state, hooks)
 * @param o.ocean    { surfaceAt(x, z), seabedAt(x, z), rockAt(x, y, z, pad), fieldMin(x, z) }
 * @param o.colliders, o.layout, o.bus
 * @param o.talking  () => true while a sea friend is sharing its air (a dialogue is open)
 * @param o.tank     () => true while you wear scuba gear (your air never runs down)
 * @param o.speedK   () => how much faster you swim (dolphins helping: 3)
 */
export function createSwim({ player, ocean, colliders, layout, bus, talking = () => false, tank = () => false, speedK = () => 1 }) {
  const pos = player.pos, vel = player.vel, s = player.state;
  const w = {
    on: false,
    breath: 1,
    out: false,
    low: false,
    under: false,
    phase: 0, // the stroke cycle (strokes)
    half: 0, // which half-stroke the last surge was
    dashT: 0,
    cool: 0, // s before you can fall back in (a hop)
    push: 0, // s pushing into a climbable edge
    climb: null, // { t, x0, y0, z0, ex, ez, x1, y1, z1 }
    blowT: 1.5, // s to the next breath of bubbles under
    bubbleAt: 0,
    lastDepth: 0,
  };
  s.swim = 0;
  s.swimPitch = 0;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function enter() {
    w.on = true;
    s.swim = 3;
    const impact = clamp(-vel.y / 22, 0, 1);
    if (s.flying) {
      s.flying = s.boost = s.sinking = false;
      s.climb = 0;
      s.idleAir = 0;
      bus.emit("flyStop", { landed: true, p: pos });
    }
    const pounded = s.pound === 2;
    s.floating = s.roof = s.grounded = false;
    s.pound = 0;
    s.jumps = 0;
    s.airTime = s.coyote = s.buffer = 0;
    if (s.nitroT > 0) {
      s.nitroT = 0;
      s.coolT = TUNE.nitroCool;
      bus.emit("nitroEnd", { p: pos });
    }
    vel.x *= 0.6; // the water takes most of a run's speed
    vel.z *= 0.6;
    w.push = 0;
    w.climb = null;
    bus.emit("swimStart", { p: pos, impact: pounded ? 1 : impact, pound: pounded });
  }
  function leave(why) {
    w.on = false;
    s.swim = 0;
    s.swimPitch = 0;
    w.climb = null;
    w.dashT = 0;
    bus.emit("swimStop", { p: pos, why });
  }

  /** A lip of island to climb onto, ahead along (dx, dz): { x, y, z } to stand on and the edge it crosses, or null. */
  function edgeAhead(dx, dz, surf) {
    for (const d of [0.7, 1.1, 1.5, 1.9]) {
      const x = pos.x + dx * d, z = pos.z + dz * d;
      if (!layout.islandAt(x, z)) continue;
      const g = colliders.ground(x, z, surf + SWIM.climbMax, 0);
      if (g === -Infinity || g < surf - 0.2 || g - surf > SWIM.climbMax) continue;
      // somewhere to stand a step further in, about as high, clear of walls
      const ix = x + dx * 0.7, iz = z + dz * 0.7;
      const gi = colliders.ground(ix, iz, g + 0.6, 0.6);
      if (gi === -Infinity || Math.abs(gi - g) > 0.7) continue;
      return { x: ix, y: gi, z: iz, ex: x - dx * 0.25, ez: z - dz * 0.25 };
    }
    return null;
  }
  function startClimb(e, dx, dz) {
    w.climb = { t: 0, x0: pos.x, y0: pos.y, z0: pos.z, ...e };
    s.yaw = Math.atan2(dx, dz);
    s.swim = 0;
    vel.set(0, 3, 0);
    bus.emit("swimClimb", { p: pos });
  }

  /** player.hooks.swim: true while it moves you this frame. */
  function update(dt, input, camYaw) {
    if (w.cool > 0) w.cool = Math.max(0, w.cool - dt);
    const surf = ocean.surfaceAt(pos.x, pos.z);
    if (!w.on) {
      // in you go: the feet under the surface (falling, walking off, flying down, a warp into the sea)
      if (w.cool > 0 || pos.y + SWIM.enter >= surf || (vel.y > 0.5 && !s.flying)) return false;
      enter();
    } else if (s.grounded && !w.climb) {
      // something put you on land (a warp, a door): you're out
      leave("placed");
      return false;
    }
    s.clock += dt; // (the player's own update keeps it otherwise: a double-tap is timed by it)

    // --- climbing out: up the rock, then a step onto the land ------------------------------------------------
    if (w.climb) {
      const c = w.climb;
      c.t += dt / SWIM.climbT;
      const k = Math.min(1, c.t);
      if (k < 0.62) {
        const u = k / 0.62, e = u * u * (3 - 2 * u);
        pos.x = c.x0 + (c.ex - c.x0) * e * 0.7;
        pos.z = c.z0 + (c.ez - c.z0) * e * 0.7;
        pos.y = c.y0 + (c.y + 0.12 - c.y0) * Math.min(1, e * 1.08);
        vel.set(0, 3, 0);
      } else {
        const u = (k - 0.62) / 0.38, e = u * u * (3 - 2 * u);
        const sx = c.x0 + (c.ex - c.x0) * 0.7, sz = c.z0 + (c.ez - c.z0) * 0.7;
        pos.x = sx + (c.x - sx) * e;
        pos.z = sz + (c.z - sz) * e;
        pos.y = c.y + 0.12 * (1 - e);
        vel.set(0, -1, 0);
      }
      s.speed = 0;
      if (k >= 1) {
        pos.set(c.x, c.y, c.z);
        vel.set(0, 0, 0);
        s.grounded = true;
        s.groundY = c.y;
        s.roof = false;
        s.jumps = 0;
        s.airTime = 0;
        leave("climb");
        bus.emit("land", { impact: 0.25, pound: false, flew: false, p: pos });
      }
      return true;
    }

    // --- the wish, relative to the camera (tap-to-walk steers too) -------------------------------------------
    let mx = input.move.x, my = input.move.y;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    if (s.target) {
      if (mx || my) s.target = null;
      else {
        const tx = s.target.x - pos.x, tz = s.target.z - pos.z, d = Math.hypot(tx, tz);
        if (d < 0.8) s.target = null;
        else (mx = (tx * rx + tz * rz) / d), (my = (tx * fx + tz * fz) / d);
      }
    }
    let wx = mx * rx + my * fx, wz = mx * rz + my * fz;
    const wl = Math.hypot(wx, wz), mag = Math.min(1, wl);
    if (wl > 0.01) (wx /= wl), (wz /= wl);
    const sprint = Boolean(input.runNow || s.target?.run);
    const C = pos.y + SWIM.centre;
    const depth = surf - C;
    const atSurface = depth < SWIM.float + 0.4;
    const under = depth > SWIM.submerged;
    // which way you're heading: the wish, else where you face
    const hx = mag > 0.1 ? wx : Math.sin(s.yaw), hz = mag > 0.1 ? wz : Math.cos(s.yaw);

    // --- out of the water: a hop (and a double-tap's second press launches flight), or a climb onto the land ---
    const edge = atSurface && !w.out ? edgeAhead(hx, hz, surf) : null;
    if (input.jump && atSurface && !w.out) {
      if (edge) {
        startClimb(edge, hx, hz);
        return true;
      }
      leave("hop");
      vel.y = SWIM.hop;
      s.grounded = false;
      s.jumps = 1;
      s.lastTap = input.jumpAt ?? s.clock;
      s.buffer = 0;
      w.cool = 0.35;
      bus.emit("jump", { double: false, p: pos });
      return true;
    }
    // pushing into a climbable edge at the surface for a moment climbs it too
    if (edge && mag > 0.5 && wx * (edge.x - pos.x) + wz * (edge.z - pos.z) > 0.5 * Math.hypot(edge.x - pos.x, edge.z - pos.z) && Math.hypot(edge.ex - pos.x, edge.ez - pos.z) < 1.4) {
      w.push += dt;
      if (w.push > 0.18) {
        startClimb(edge, wx, wz);
        return true;
      }
    } else w.push = 0;

    // --- nitro under water: a torpedo dash, on nitro's own recharge --------------------------------------------
    if (input.nitro) {
      if (s.coolT <= 0 && w.dashT <= 0 && !w.out) {
        w.dashT = SWIM.dashT;
        s.coolT = TUNE.nitroCool + SWIM.dashT;
        vel.x += hx * 6;
        vel.z += hz * 6;
        const h = Math.hypot(vel.x, vel.z);
        if (h > SWIM.dash) (vel.x *= SWIM.dash / h), (vel.z *= SWIM.dash / h);
        bus.emit("swimDash", { p: pos });
      } else bus.emit("nitroNotReady", { left: s.coolT });
    }
    if (s.coolT > 0) {
      s.coolT = Math.max(0, s.coolT - dt);
      if (!s.coolT) bus.emit("nitroReady", {});
    }
    w.dashT = Math.max(0, w.dashT - dt);

    // --- strokes: a surge each half-stroke, the water's drag between --------------------------------------------
    const K = w.out ? 1 : Math.max(1, speedK());
    const cruise = (under ? (sprint ? SWIM.underSprint : SWIM.under) : sprint ? SWIM.sprint : SWIM.speed) * K;
    const dashV = Math.max(SWIM.dash, cruise); // (a dash never slows a swimmer the dolphins are speeding along)
    const top = w.dashT > 0 ? dashV : cruise * (w.out ? 0.5 : 1);
    const force = (SWIM.drag + SWIM.quad * top) * top;
    if (mag > 0.05) {
      const rate = 0.9 + 0.22 * Math.min(SWIM.dash, top / K); // strokes a second (towed along, you stroke at your own pace)
      w.phase += dt * rate * Math.max(0.4, mag);
      const half = Math.floor(w.phase * 2);
      if (half !== w.half) {
        w.half = half;
        bus.emit("swimStroke", { p: pos, side: half & 1 ? 1 : -1, under, power: mag * (sprint ? 1 : 0.7) });
      }
    }
    // a surge each half-stroke (0.4 + 1.2 sin² of the phase); towed by dolphins you glide: smaller surges, the same on average
    const pulse = 1 - (0.6 * Math.cos(2 * Math.PI * w.phase)) / K;
    const hs0 = Math.hypot(vel.x, vel.z);
    const dragK = SWIM.drag + SWIM.quad * hs0;
    vel.x += (wx * force * pulse * mag - dragK * vel.x) * dt;
    vel.z += (wz * force * pulse * mag - dragK * vel.z) * dt;
    if (K > 1) {
      // and never faster than the dolphins swim (the server's limit is 3× a sprint and a margin)
      const h = Math.hypot(vel.x, vel.z), cap = Math.max(top, dashV) * 1.06;
      if (h > cap) (vel.x *= cap / h), (vel.z *= cap / h);
    }
    if (w.dashT > 0) {
      // the dash holds its speed the way you're heading, and never more
      let h = Math.hypot(vel.x, vel.z);
      if (h < dashV * 0.9) (vel.x += hx * 30 * dt), (vel.z += hz * 30 * dt), (h = Math.hypot(vel.x, vel.z));
      if (h > dashV) (vel.x *= dashV / h), (vel.z *= dashV / h);
    }
    // (no current pushes you back: the sea is yours out to the mountains' shore, and the world's edge holds you there,
    // player.js)

    // --- up and down: the surface spring, rising, diving, buoyancy, out of breath ------------------------------
    const up = input.jumpHeld && !w.out, down = input.descendHeld && !w.out;
    let ay, lim = SWIM.outPush + 0.5; // (the speed past which the water's drag bites hard)
    if (w.out) ay = (SWIM.outPush - vel.y) * SWIM.vresp * 1.5;
    else if (!up && !down && atSurface) {
      const target = surf - (mag > 0.1 ? SWIM.float : SWIM.tread);
      ay = SWIM.spring * (target - C) - SWIM.damp * vel.y;
    } else {
      // just under (a plunge, a hop's splash), you bob back up quickly; deeper, you drift up slowly
      // (talking to a sea friend, you hover where you are)
      const buoy = talking() ? 0 : SWIM.buoy + 1.0 * Math.max(0, Math.min(1, (3 - depth) / 2.4));
      const want = down ? -SWIM.dive : up ? SWIM.rise : buoy;
      ay = (want - vel.y) * SWIM.vresp;
      lim = Math.abs(want) + 0.5;
    }
    // the water stops anything faster than you're swimming (a fall in, a pound, a dash) within a metre or so
    const ex = vel.y - clamp(vel.y, -lim, lim);
    ay -= SWIM.vquad * ex * Math.abs(ex) + ex * 4;
    vel.y += ay * dt;
    if (w.dashT > 0 && (up || down)) vel.y = clamp(vel.y, -SWIM.dash * 0.6, SWIM.dash * 0.6);

    // --- move, against the island rock (and its underside), the seabed and the surface --------------------------
    const R = SWIM.radius;
    const px = pos.x, pz = pos.z;
    let nx = pos.x + vel.x * dt, nz = pos.z + vel.z * dt;
    const cy = pos.y + SWIM.centre;
    if (ocean.rockAt(nx, cy, nz, R) && !ocean.rockAt(px, cy, pz, R)) {
      if (!ocean.rockAt(nx, cy, pz, R)) (nz = pz), (vel.z = 0);
      else if (!ocean.rockAt(px, cy, nz, R)) (nx = px), (vel.x = 0);
      else (nx = px), (nz = pz), (vel.x = vel.z = 0);
    }
    pos.x = nx;
    pos.z = nz;
    let ny = pos.y + vel.y * dt;
    if (ocean.rockAt(pos.x, ny + SWIM.centre, pos.z, R) && !ocean.rockAt(pos.x, cy, pos.z, R)) (ny = pos.y), (vel.y = Math.min(0, vel.y));
    // stuck inside rock (a warp's spot): out toward the open sea
    if (ocean.rockAt(pos.x, ny + SWIM.centre, pos.z, R * 0.5)) {
      const e = 0.6, f0 = ocean.fieldMin(pos.x, pos.z);
      const gx = ocean.fieldMin(pos.x + e, pos.z) - f0, gz = ocean.fieldMin(pos.x, pos.z + e) - f0, gl = Math.hypot(gx, gz) || 1;
      pos.x += (gx / gl) * 4 * dt;
      pos.z += (gz / gl) * 4 * dt;
    }
    const surfNow = ocean.surfaceAt(pos.x, pos.z);
    const floor = ocean.seabedAt(pos.x, pos.z) + SWIM.floorPad;
    if (ny + SWIM.centre < floor) (ny = floor - SWIM.centre), (vel.y = Math.max(0, vel.y));
    if (ny + SWIM.centre > surfNow + 0.12) (ny = surfNow + 0.12 - SWIM.centre), (vel.y = Math.min(vel.y, 0.5));
    // the mountains' shore (player.hooks.shore, ski/index.js: its ground there, or null off it) is the seabed as it
    // shelves up, and where it reaches wading depth you walk out onto it (the snow puts your skis on)
    // (an island's beach likewise: layout.groundAt, the sand shelving up out of the water)
    const sand = layout.groundAt ? layout.groundAt(pos.x, pos.z) : -Infinity;
    const shore = player.hooks?.shore?.(pos.x, pos.z) ?? (sand > -Infinity ? sand : null);
    if (shore != null && shore > surfNow - SWIM.wade) {
      pos.y = shore;
      vel.set(vel.x * 0.3, 0, vel.z * 0.3);
      s.grounded = true;
      s.groundY = shore;
      s.roof = false;
      s.jumps = 0;
      s.airTime = 0;
      leave("climb");
      bus.emit("land", { impact: 0.1, pound: false, flew: false, p: pos });
      return true;
    }
    if (shore != null && ny + SWIM.centre < shore + SWIM.floorPad) (ny = shore + SWIM.floorPad - SWIM.centre), (vel.y = Math.max(0, vel.y));
    pos.y = ny;

    // --- facing: turn toward where you swim -----------------------------------------------------------------
    const hs = Math.hypot(vel.x, vel.z);
    s.speed = hs;
    if (hs > 0.3) {
      let d = Math.atan2(vel.x, vel.z) - s.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const step = clamp(d, -SWIM.turn * dt, SWIM.turn * dt);
      s.yaw += step;
      s.turnRate = step / Math.max(dt, 1e-4);
    } else s.turnRate *= 0.8;

    // --- breath ------------------------------------------------------------------------------------------------
    const depthNow = surfNow - (pos.y + SWIM.centre);
    const wasUnder = w.under;
    w.under = depthNow > SWIM.submerged;
    if (talking()) w.breath = Math.min(1, w.breath + dt / 6); // a sea friend shares its air while you talk
    else if (tank()) w.breath = Math.min(1, w.breath + dt / SWIM.refill); // the tank's air
    else if (w.under) w.breath = Math.max(0, w.breath - (dt / SWIM.breath) * (sprint && mag > 0.1 ? SWIM.sprintDrain : 1));
    else w.breath = Math.min(1, w.breath + dt / SWIM.refill);
    if (w.under && !w.low && w.breath < SWIM.low) {
      w.low = true;
      bus.emit("breathLow", { p: pos });
    } else if (w.breath > SWIM.low + 0.05) w.low = false;
    if (!w.out && w.breath <= 0) {
      w.out = true;
      bus.emit("breathOut", { p: pos });
    } else if (w.out && !w.under && w.breath >= SWIM.outClear) w.out = false;
    if (wasUnder && !w.under) bus.emit("swimSurface", { p: pos, breath: w.breath, gasp: w.breath < 0.7 });
    else if (!wasUnder && w.under) bus.emit("swimUnder", { p: pos });
    // a breath of bubbles now and then, under
    if (w.under) {
      w.blowT -= dt * (sprint ? 1.6 : 1);
      if (w.blowT <= 0) {
        w.blowT = 2.2 + Math.random() * 1.2;
        bus.emit("swimBubbles", { p: pos, n: 5 });
      }
    }
    w.lastDepth = depthNow;

    // --- what everyone sees ----------------------------------------------------------------------------------
    s.swim = w.under ? 3 : hs > 0.6 ? 2 : 1;
    s.swimPitch = clamp(-vel.y * 0.14, -0.6, 0.7);
    s.grounded = false;
    s.floating = s.flying = false;
    s.airTime = 0;
    return true;
  }

  player.hooks.swim = update;
  player.hooks.surface = (x, z) => ocean.surfaceAt(x, z);
  return {
    state: w,
    /** Out of the water at once (a jet ski takes you on board). */
    stop() {
      if (w.on) leave("ride");
    },
    get swimming() {
      return w.on;
    },
    get breath() {
      return w.breath;
    },
    get outOfBreath() {
      return w.out;
    },
    get under() {
      return w.on && w.under;
    },
    get climbing() {
      return Boolean(w.climb);
    },
    /** How deep your body's centre is under the surface (m), 0 out of the water. */
    get depth() {
      return w.on ? Math.max(0, w.lastDepth) : 0;
    },
    update,
  };
}
