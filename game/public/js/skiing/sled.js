// Send Skiing's sleds (UNIVERSE.md §4 "Send Skiing"), as pure maths (no three.js, no DOM): a bobsled, a luge and a
// skeleton on an ice track (courses.js SLIDES, K.chute). The server (game/meta/skiing.mjs), the page (skiing/main.js),
// the NPCs (skiing/npc.js) and node tests all use these.
//
// A sled is a point held to the ice: the track's own shape steers it. Gravity takes it down the hill; a curve throws it
// up the outside wall until the wall, steeper the higher, turns it (the track banks nobody: the sled finds its own
// height); out of the curve it swings back down, and across to the other wall if you let it. What the rider adds:
// - the start: hold W to run it off the block (`pushA` to `pushV`, for `pushTo` m), then you're on;
// - steering (A and D): a small push across the ice. It scrubs a little speed, so the fast line is the quiet one:
//   ease it up the wall early, hold it, and let it down without a swing;
// - the brake (S): for a curve you are coming into too fast. It only costs time.
// High on a wall (over `SLED.high` of the way up) the sled catches the lip: a bump, speed gone, thrown back down.
// Over the top it is out of the track: a crash, set back in the track's middle with a third of its speed.
//
// The motion is the exact one of a point on a surface y = h(x, z) (no small-angle shortcut, so a steep wall carries a
// sled as a real one does): with ∇h the slope and H the surface's curvature,
//   λ = (g + vᵀ H v) / (1 + |∇h|²)   (the ice's push, over the mass; λ √(1 + |∇h|²) / g is the g you feel)
//   a = −λ ∇h                          (across the ground)
// then the runners' friction (μ times the push), the air (drag v²), the brake, and the steering: a force in the ice's
// plane, square to the velocity (n × v), which leaves λ as it is and does no work.
import { clamp } from "../helpers.js";

/**
 * `high`: the share of the wall's height (by distance from the middle) over which the lip catches a sled. `sub`: the
 * longest step the motion takes (s). `stop`: m/s² the brake takes off (and the finish's own braking). `down`: s a
 * crash keeps you down. `eps`: m, the reach of the slope's and the curvature's finite differences. `turn`: how fast
 * the runners follow your hands (/s: a tap is a touch, a hold is the full lock).
 */
export const SLED = { g: 9.81, high: 0.9, sub: 1 / 60, stop: 6.5, down: 1.7, eps: 0.14, vmax: 39, turn: 4.5 };
/**
 * The three sleds. `mu`: runner friction; `drag`: 1/m (air); `steer`: m/s² across at full lock; `scrub`: m/s² a full
 * lock takes off (it goes with the lock squared: a touch costs next to nothing); `pushA`, `pushV`, `pushTo`: the start (m/s², m/s, m); `bump`: the share of speed a lip takes; `len`:
 * m long (for the pictures); `top`: m/s, about what a clean run reaches on its track (the NPCs' levels are a share).
 */
export const SLEDS = {
  bob: { name: "Bobsled", mu: 0.0095, drag: 0.00034, steer: 5.2, scrub: 1.5, pushA: 4.0, pushV: 9.6, pushTo: 42, bump: 0.07, len: 3.2, top: 32.4 },
  skeleton: { name: "Skeleton", mu: 0.008, drag: 0.00037, steer: 4.4, scrub: 1.3, pushA: 4.6, pushV: 8.8, pushTo: 28, bump: 0.11, len: 1.1, top: 31.2 },
  luge: { name: "Luge", mu: 0.0062, drag: 0.00024, steer: 7.6, scrub: 1.6, pushA: 6.5, pushV: 6.2, pushTo: 9, bump: 0.14, len: 1.3, top: 32.9 },
};
export const SLED_KINDS = Object.keys(SLEDS);
/** A sled's move flags (the `mv` message's f): 2 down, 4 aboard (not still running it off the block), 8 on the brake. */
export const sledFlags = (s) => (s.crash > 0 ? 2 : 0) | (s.on ? 4 : 0) | (s.brake ? 8 : 0);

/**
 * A sled on track K (courses.js: K.chute, K.cx, K.heightAt), of kind "bob" | "luge" | "skeleton". Its state `s` has
 * the fields a skier's has (ride.js), so the pictures, the camera and the server's checks read it the same: x, y, z,
 * vx, vy, vz, heading, onSnow (always), crash (s left down), brake, push (0…1: still running it off the block), and
 * its own: u (m from the track's middle), wall (0…1: how high on a wall), bank (rad: the ice's tilt under it, + is up
 * to your left), gs (the g you feel), on (aboard).
 */
export function createSled({ K, kind = "bob" }) {
  const P = SLEDS[kind] ?? SLEDS.bob, C = K.chute, h = K.heightAt, E = SLED.eps;
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, onSnow: true, rail: null, grabbing: false, air: 0, crash: 0, crashSpin: 0, tuck: 1, brake: 0, edge: 0, push: 0, flip: 0, spin: 0, sink: 0, u: 0, wall: 0, bank: 0, gs: 1, on: false, z0: 0, high: false, kept: 0, lock: 0 };
  const api = {
    s, kind, P,
    get yaw() {
      return s.heading;
    },
    place(x, y, z, heading = 0, v = 0) {
      Object.assign(s, { x, y: h(x, z), z, vx: Math.sin(heading) * v, vy: 0, vz: Math.cos(heading) * v, heading, crash: 0, crashSpin: 0, brake: 0, push: 0, u: x - K.cx(z), wall: 0, bank: 0, gs: 1, on: v > P.pushV, z0: z, high: false, kept: 0, lock: 0 });
    },
    /** One step: inp { steer (−1…1, right is +), fwd (1: run it off the block; −1: brake) }. Back: events (crash { why: "out" }, bump, aboard, up). */
    step(dt, inp) {
      const evs = [];
      for (let left = Math.min(dt, 0.25); left > 1e-5; ) {
        const d = Math.min(SLED.sub, left);
        left -= d;
        one(d, inp, evs);
      }
      return evs;
    },
  };
  function one(dt, inp, evs) {
    if (s.crash > 0) {
      // down: sliding to a stop where it fell, then set back in the track's middle with what speed it kept
      s.crash -= dt;
      s.crashSpin += dt * 9;
      s.vx = s.vy = s.vz = 0;
      if (s.crash <= 0) {
        const c = K.cx(s.z), dx = (K.cx(s.z + 1) - c) / Math.hypot(1, K.cx(s.z + 1) - c), dz = 1 / Math.hypot(1, K.cx(s.z + 1) - c);
        Object.assign(s, { crash: 0, crashSpin: 0, x: c, y: h(c, s.z), vx: dx * s.kept, vz: dz * s.kept, heading: Math.atan2(dx, dz), u: 0, wall: 0, high: false });
        evs.push({ type: "up" });
      }
      return;
    }
    const x = s.x, z = s.z, h0 = h(x, z), hxp = h(x + E, z), hxm = h(x - E, z), hzp = h(x, z + E), hzm = h(x, z - E);
    const hx = (hxp - hxm) / (2 * E), hz = (hzp - hzm) / (2 * E), hxx = (hxp - 2 * h0 + hxm) / (E * E), hzz = (hzp - 2 * h0 + hzm) / (E * E);
    const hxz = (h(x + E, z + E) - h(x + E, z - E) - h(x - E, z + E) + h(x - E, z - E)) / (4 * E * E);
    const g2 = 1 + hx * hx + hz * hz, vx = s.vx, vz = s.vz, vh = Math.hypot(vx, vz);
    // (the ice can push, never pull: over a crest fast enough the sled goes light, no more)
    const lam = Math.max(0, (SLED.g + vx * vx * hxx + 2 * vx * vz * hxz + vz * vz * hzz) / g2);
    let ax = -lam * hx, az = -lam * hz;
    const vy = hx * vx + hz * vz, sp = Math.hypot(vh, vy), push = lam * Math.sqrt(g2);
    s.gs = push / SLED.g;
    const fwd = inp.fwd ?? 0, steer = clamp(inp.steer ?? 0, -1, 1), home = z > K.L;
    // the start: run it off the block, then aboard
    const running = !s.on && z - s.z0 < P.pushTo && !home;
    if (!s.on && !running) (s.on = true), evs.push({ type: "aboard" });
    s.push = running && fwd > 0.2 && sp < P.pushV ? 1 : 0;
    const tx = vh > 0.3 ? vx / vh : Math.sin(s.heading), tz = vh > 0.3 ? vz / vh : Math.cos(s.heading);
    if (s.push) (ax += tx * P.pushA), (az += tz * P.pushA);
    // steering: the runners' bite, in the ice's own plane and square to the way the sled goes (so it turns the sled and
    // gives it nothing: no speed is won by sawing at the walls); right is +, toward −x when heading down the hill
    s.lock += ((running ? steer * 0.5 : steer) - s.lock) * Math.min(1, dt * SLED.turn);
    const grip = clamp(sp / 6, 0, 1), lock = s.lock;
    if (sp > 0.3) {
      const q = (lock * P.steer * grip) / (Math.sqrt(g2) * sp);
      (ax += -(vz + hz * vy) * q), (az += (vx + hx * vy) * q);
    }
    // what slows it: the runners, the air, a turned runner, the brake (and the finish's own)
    s.brake = fwd < -0.2 || home ? 1 : 0;
    const slow = P.mu * push + P.drag * sp * sp + P.scrub * lock * lock * grip + (s.brake ? SLED.stop : 0) + (running && !s.push ? 0.6 : 0);
    let nvx = vx + ax * dt, nvz = vz + az * dt;
    const nvh = Math.hypot(nvx, nvz);
    if (nvh > 1e-6) {
      const k = Math.max(0, 1 - (slow * dt) / Math.max(sp, 0.5)) * Math.min(1, SLED.vmax / Math.max(nvh, 1e-6));
      (nvx *= k), (nvz *= k);
    }
    // (a sled doesn't slide back up the hill)
    if (nvx * tx + nvz * tz < 0 && vh < 0.6) nvx = nvz = 0;
    s.vx = nvx;
    s.vz = nvz;
    s.x = x + nvx * dt;
    s.z = z + nvz * dt;
    const y1 = h(s.x, s.z);
    s.vy = (y1 - h0) / dt;
    s.y = y1;
    if (Math.hypot(nvx, nvz) > 0.5) s.heading = Math.atan2(nvx, nvz);
    // where it is in the track: how high on a wall, the tilt of the ice under it
    const c0 = K.cx(s.z), u = s.x - c0, a = Math.abs(u), du = (u - s.u) / dt;
    s.u = u;
    s.wall = clamp(a / C.w, 0, 1);
    s.bank = Math.atan((2 * C.wall * u) / (C.w * C.w)) * (a < C.w ? 1 : 0);
    s.edge = clamp(s.bank / 1.2, -1, 1);
    if (a > C.w + 0.05) {
      // over the top: out of the track
      s.kept = Math.max(3, sp * 0.33);
      s.crash = SLED.down;
      evs.push({ type: "crash", why: "out" });
    } else if (a > C.w * SLED.high && u * du > 0 && !s.high) {
      // the lip: a bump, speed gone, thrown back down the wall
      s.high = true;
      const k = 1 - P.bump, nx = Math.sign(u), out = du * 1.35;
      (s.vx = (s.vx - nx * out) * k), (s.vz *= k);
      evs.push({ type: "bump", side: nx });
    } else if (a < C.w * 0.62) s.high = false;
  }
  return api;
}
