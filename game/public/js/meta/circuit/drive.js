// A person driving a car, one frame: the Send Sky Circuit's in Sendy Universe (index.js) and Send Racing's on its ten
// courses (racing/main.js) both drive with this, so a lap feels the same in both:
// - the controls as the Universe reads them (controls.js): each held key's move summed and cut to length 1 (W with D is
//   0.71 of each), a stick as it is; forward the throttle, back the brake (reverse at a stop), across the steering
//   (the keys' eased in: physics.js steerKeys), Space (a pad's A) the handbrake;
// - nitro (rocket.js nitroStep): a press (W W, ⚡, RB) lights 3 s of rockets, then 5 s to charge again; none on the grid;
// - what an item's hit or a slick (or a patch of ice) leaves on the car wearing off;
// - the car's physics (physics.js stepCar), and after it a boost pad's push (padPush);
// - the chase camera's view of it (chasePose: camera.js chase).
//
//   const inp = carInput();   one per car, kept from frame to frame (the steering eases from where it was)
//   driveStep(c, T, inp, ctl, dt, { held, gauge, bus, at, auto }) → the physics' events
//     ctl: { move: { x (+ right), y (+ forward) }, jumpHeld (the handbrake), nitro (a press this frame: used here) }
//     held: the brakes held on the grid before GO;  gauge: the nitro's { nitroT, coolT } (rocket.js);  bus, at: its
//     events (nitroStart, nitroEnd, nitroReady, nitroNotReady) and where;  auto: the autopilot drives (tests, playtests)
//   padPush(c, dt)            while a pad's push lasts (each page keeps its own clock of it)
//   moveOf(held, out)         the move a set of held key codes makes, as controls.js sums them
//   chasePose(c, out)         { x, y, z, yaw, speed } for camera.js chase (in a drift it looks half down the slide)
import { autopilot, speeds, steerKeys, stepCar, wearOff } from "./physics.js";
import { KIT } from "./track.js";
import { nitroStep } from "../rocket.js";
import { pin as clamp } from "../../helpers.js";

/** The keys that move you (controls.js): x across (+ right), y along (+ forward). */
export const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

/** The move the held key codes make (a stick's { x, y } added), cut to length 1, as controls.js poll() reads it. */
export function moveOf(held, stick = null, out = { x: 0, y: 0 }) {
  let x = 0, y = 0;
  for (const k of held) if (MOVE[k]) (x += MOVE[k][0]), (y += MOVE[k][1]);
  if (stick) (x += stick.x), (y += stick.y);
  const m = Math.hypot(x, y);
  if (m > 1) (x /= m), (y /= m);
  out.x = x;
  out.y = y;
  return out;
}

/** A car's input, kept between frames. */
export const carInput = () => ({ thr: 0, brake: 0, steer: 0, handbrake: false, boost: false, hold: false });

/** A boost pad's push (or a can of nitro): 13 m/s² on, up to a little past the car's own top speed (never past KIT.vCap). */
export const PAD_PUSH = { a: 13, over: 1.12 };
export function padPush(c, dt) {
  const v = Math.hypot(c.vx, c.vz), cap = Math.min((c.spec.top / 3.6) * PAD_PUSH.over, KIT.vCap);
  if (v >= cap || c.air) return;
  const k = Math.min(cap, v + PAD_PUSH.a * dt) / Math.max(v, 1);
  if (v > 1) (c.vx *= k), (c.vz *= k);
  else (c.vx += Math.sin(c.yaw) * PAD_PUSH.a * dt), (c.vz += Math.cos(c.yaw) * PAD_PUSH.a * dt);
}

export function driveStep(c, T, inp, ctl, dt, { held = false, gauge, bus, at, auto = false } = {}) {
  const mv = ctl.move;
  inp.thr = clamp(mv.y, 0, 1);
  inp.brake = clamp(-mv.y, 0, 1);
  inp.steer = steerKeys(inp.steer, clamp(mv.x, -1, 1), dt, Math.abs(speeds(c).u)); // (keys eased in, a stick as it is)
  inp.handbrake = Boolean(ctl.jumpHeld);
  if (auto) autopilot(c, T, inp);
  inp.hold = held; // (the brakes on in the box, never backing out of it: a brake held at a stop is reverse)
  if (held) (inp.thr = 0), (inp.brake = 1), (ctl.nitro = false);
  inp.boost = nitroStep(gauge, ctl, dt, bus, at);
  wearOff(c, dt);
  return stepCar(c, dt, inp, T);
}

/** Where the chase camera looks from (camera.js chase): the car, and in a drift half down the way it's sliding. */
export function chasePose(c, out = {}) {
  const head = Math.atan2(c.vx, c.vz);
  out.x = c.x;
  out.y = c.y;
  out.z = c.z;
  out.yaw = c.dk > 0 ? c.yaw + Math.atan2(Math.sin(head - c.yaw), Math.cos(head - c.yaw)) * 0.5 * c.dk : c.yaw;
  out.speed = Math.hypot(c.vx, c.vz);
  return out;
}
