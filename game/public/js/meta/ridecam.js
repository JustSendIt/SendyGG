// The riding view's re-centre (camera.js, in Third and First person on anything you ride: a bike, a motorbike, an ATV,
// a snowmobile, a jet ski, skis or a board, a surfboard, a car, a lift or a gondola). The view's centre is the way the
// ride is going; the mouse, the right stick or a finger still looks anywhere, and once they let go for RIDE_CAM.delay
// the look eases back to that centre on a critically damped spring: slow to start, no snap, no overshoot.
//
// The centre follows the ride's travel (its velocity) when it moves, so a spin in the air, a flip, a slide or a
// sideways landing doesn't swing the view; slow or backing up, the way it points. The centre itself is a spring that
// moves with the ride's turn (no lag in a steady turn) and only smooths the changes: a turn's start, a bump off a wall.
//
// Pure math (no three.js), for the tests: game/meta/test/ridecam.test.mjs.
import { smooth, wrapAngle as wrap } from "../helpers.js";
export { wrap };

export const RIDE_CAM = {
  delay: 0.7, // s with no look before the view starts back
  follow: 9, // rad/s: how tightly the centre keeps to the ride's way (its spring)
  slow: 1, // m/s: below this the centre is the way the ride points
  fast: 3, // m/s: from this on it's the way the ride is going
  jump: 8, // rad/s: a turn of the way faster than this (a bounce, a spin-out) is eased, not followed
  speed: 5, // the return speed's default (Settings → Controls: 1 to 10)
};

/** The return speed setting (1 slow … 10 quick, anything else the default) → the spring's rate (rad/s, 0.8 … 8). */
export function returnRate(speed) {
  const n = Number(speed);
  const k = Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(10, n)) : RIDE_CAM.speed;
  return 0.8 * k;
}

/**
 * One exact step of a critically damped spring pulling x (moving at v) to 0 at rate w (rad/s) over dt: [x, v]. Exact
 * at any frame time, so it never overshoots or rings: x(t) = (x0 + (v0 + w·x0)·t)·e^(−w·t).
 */
export function springStep(x, v, w, dt) {
  const e = Math.exp(-w * dt), k = (v + w * x) * dt;
  return [(x + k) * e, (v - w * k) * e];
}

/**
 * The re-centre for one camera. start() when riding begins in an aiming view (or the view changes to one); step()
 * every frame after that; stop() when it ends. Yaws are the camera's orbit yaw (camera.js: it looks along yaw + π).
 */
export function createRideCentre() {
  const r = {
    on: false,
    aim: 0, // the ride's way (its own heading, unwrapped)
    rate: 0, // how fast the way turns (rad/s)
    x: 0, // the centre's lag behind the way, and how fast that changes (the center's spring)
    xv: 0,
    off: 0, // the look: yaw from the centre, pitch from the level, and how fast each eases back
    ov: 0,
    poff: 0,
    pv: 0,
    idle: 0, // s since the last look
    back: false, // backing up (decided as it gets moving): the centre stays the way it points
    moving: false,
  };

  /** Where the ride is going: yaw (its heading), vx, vz (its velocity, m/s). Updates the backing-up latch. */
  function wayOf(yaw, vx, vz) {
    const sp = Math.hypot(vx, vz);
    if (sp < RIDE_CAM.slow) r.moving = r.back = false;
    else if (!r.moving) {
      // just got going: forward or backward, kept until it slows again (so a spin at speed never reads as backing up)
      r.moving = true;
      r.back = Math.abs(wrap(Math.atan2(vx, vz) - yaw)) > Math.PI / 2;
    }
    if (r.back) return yaw;
    return yaw + wrap(Math.atan2(vx, vz) - yaw) * smooth(RIDE_CAM.slow, RIDE_CAM.fast, sp);
  }

  return {
    state: r,
    get on() {
      return r.on;
    },
    /** Riding begins: the centre on the ride's way, the look where the camera was (it eases round from there). */
    start(camYaw, pitch, pitch0, yaw, vx = 0, vz = 0) {
      r.moving = r.back = false;
      r.aim = wayOf(yaw, vx, vz);
      r.rate = r.x = r.xv = r.ov = r.pv = 0;
      r.off = wrap(camYaw - (r.aim + Math.PI));
      r.poff = pitch - pitch0;
      r.idle = RIDE_CAM.delay;
      r.on = true;
    },
    stop() {
      r.on = false;
    },
    /**
     * One frame. camYaw, pitch: the camera's now (the player's look already added); looked: they looked this frame (or
     * still hold a drag); pitch0: the level the view settles at; yaw, vx, vz: the ride; w: the return rate (returnRate).
     * Returns { yaw, pitch } for the camera (the yaw continuous with camYaw).
     */
    step(dt, { camYaw, pitch, looked, pitch0, yaw, vx = 0, vz = 0, w = returnRate() }) {
      if (!r.on) this.start(camYaw, pitch, pitch0, yaw, vx, vz);
      const centre0 = r.aim + Math.PI + r.x;
      // the look, as the player left it (the centre hasn't moved yet this frame)
      r.off = wrap(camYaw - centre0);
      r.poff = pitch - pitch0;
      if (looked) (r.idle = 0), (r.ov = r.pv = 0);
      else r.idle += dt;
      // the centre: it turns with the ride; only the changes are smoothed (a jump is eased, not followed)
      let d = wrap(wayOf(yaw, vx, vz) - r.aim);
      r.aim += d;
      if (dt <= 0 || Math.abs(d) > Math.max(0.12, RIDE_CAM.jump * dt)) (r.x -= d), (d = 0);
      const rate = dt > 0 ? d / dt : 0;
      r.xv -= rate - r.rate;
      r.rate = rate;
      [r.x, r.xv] = springStep(r.x, r.xv, RIDE_CAM.follow, dt);
      // the look eases home once they've let go a moment
      if (r.idle >= RIDE_CAM.delay) {
        [r.off, r.ov] = springStep(r.off, r.ov, w, dt);
        [r.poff, r.pv] = springStep(r.poff, r.pv, w, dt);
      }
      const want = r.aim + Math.PI + r.x + r.off;
      return { yaw: camYaw + wrap(want - camYaw), pitch: pitch0 + r.poff };
    },
  };
}
