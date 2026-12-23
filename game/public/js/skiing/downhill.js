// Send Skiing goes down the hill (the owner, 2026-12-13: nobody wins by skiing back up it). Wherever you are on a run,
// you may come back up RULES.back metres from the furthest down you have been: a carve's swing, a slide to a stop. Then
// the hill has you: what would carry you further up fades to nothing as you get there, a push up it does nothing, and
// the only way on is down. Pure, and only this game's: the skis (meta/ski/ride.js) and the mountains in Sendy Universe
// know nothing of it. The server keeps the same line from the moves (game/meta/skiing.mjs `low`).
//
//   const D = createDown(z);  faceDown(D, s, inp);  ride.step(dt, inp);  holdDown(D, K, s)    each step, until you're home
import { SKI } from "../meta/ski/ride.js";
import { RULES } from "./courses.js";

/**
 * `ease`: m/s up the hill for each metre still left; `stop`: m from the limit where a push up the hill stops working;
 * `free`, `pop`: back up the hill nobody gains by staying: over `free` m/s, no more height and speed together than at the
 * furthest down, and a hop (J/kg). (A hard carve makes a little speed: going on down that's skiing; round and round
 * between a pipe's walls it would be a lift.)
 */
const BACK = { ease: 3, stop: 2, free: 8, pop: 15 };
/** Is course K a run down a hill (and not laps, a sheet of ice or a sled's track)? */
export const isDownhill = (K) => !K.rink && !K.curl && !K.chute;
export const createDown = (z) => ({ low: z, held: false, e: Infinity });
/** Before a step: near the limit and facing back up, the poles and the legs take you no higher. */
export function faceDown(D, s, inp) {
  if (inp.fwd > 0 && Math.cos(s.heading) < 0 && D.low - s.z > RULES.back - BACK.stop) inp.fwd = 0;
}
/** After a step (s: the ride's state): the furthest down so far, and no further back up from it than RULES.back. */
export function holdDown(D, K, s) {
  const v2 = s.vx * s.vx + s.vy * s.vy + s.vz * s.vz, e = v2 / 2 + SKI.g * s.y;
  if (s.z > D.low) (D.low = Math.min(s.z, K.L)), (D.e = e);
  else if (!s.rail && v2 > BACK.free ** 2 && e > D.e + BACK.pop) {
    const k = Math.sqrt(Math.max(BACK.free ** 2, v2 - 2 * (e - D.e - BACK.pop)) / v2);
    (s.vx *= k), (s.vy *= k), (s.vz *= k);
  }
  const left = RULES.back - (D.low - s.z), most = Math.max(0, left) * BACK.ease;
  D.held = left < 1 && s.vz <= 0;
  if (s.vz < -most) {
    if (s.rail) {
      const k = most / -s.vz;
      (s.vx *= k), (s.vy *= k), (s.vz = -most);
    } else if (s.onSnow) {
      // (along the snow, straight down the hill on it: what's left neither lifts you off nor, on a pipe's wall, gains height)
      const [nx, ny, nz] = s.n, flat = Math.max(0.05, 1 - nz * nz), k = (-most - s.vz) / flat;
      (s.vx -= k * nz * nx), (s.vy -= k * nz * ny), (s.vz = -most);
    } else s.vz = -most;
  }
  if (left < 0 && !s.rail) {
    s.z = D.low - RULES.back;
    const g = K.heightAt(s.x, s.z);
    s.y = s.onSnow ? g : Math.max(s.y, g);
  }
}
