// Send Skiing's ice ovals (UNIVERSE.md §4 "Send Skiing"), as pure maths (no three.js, no DOM): a rink's shape and its
// laps, and a speed skater on it. The server (game/meta/skiing.mjs), the page (skiing/main.js), the NPCs (skiing/npc.js)
// and node tests all use these.
//
// A rink is a stadium: two straights and two half circles, skated anticlockwise (every turn a left turn). Everyone
// starts on the home straight, behind the line, and the race is so many laps back to that line.
//
// A skater glides where the blades point. W strides (less of it leant over in a turn); a sprint (Space) strides
// harder while the legs last (nordic.js's legs). The blades hold only so hard a turn: at speed the tightest line you
// can skate is wide, so a short track's corners are skated at what the blades hold, and a line that is too fast runs
// out to the pads. The pads cost speed, or put you down. The snow inside the track is slow, and its metres don't count.
import { LEGS, legsStep } from "./nordic.js";
import { clamp } from "../helpers.js";

const TAU = Math.PI * 2;

/**
 * A rink from { S: a straight's length, R: the turns' radius (to the track's middle), w: half the track's width,
 * x0, z0: where the home straight's middle line begins (it runs toward +z), line: the start and finish line's distance
 * along it, laps }. Distances `d` run along the track's middle from the home straight's beginning, anticlockwise;
 * `off` is m outside it (+) or inside (−).
 */
export function rinkOf(def) {
  const { S, R, w, x0 = 0, z0 = 0, line = 0, laps = 1 } = def, len = 2 * S + TAU * R, cx = x0 + R, zA = z0, zB = z0 + S;
  const rink = {
    ...def, x0, z0, line, laps, len, cx, cz: z0 + S / 2,
    /** The point d along the track, `off` m outside its middle: out { x, z, h: the heading there, k: the turn's curvature (0 on a straight) }. */
    at(d, off = 0, out = {}) {
      d = ((d % len) + len) % len;
      const r = R + off;
      if (d < S) return (out.x = cx - r), (out.z = zA + d), (out.h = 0), (out.k = 0), out;
      if (d < S + Math.PI * R) {
        const a = (d - S) / R;
        return (out.x = cx - r * Math.cos(a)), (out.z = zB + r * Math.sin(a)), (out.h = a), (out.k = 1 / r), out;
      }
      if (d < 2 * S + Math.PI * R) return (out.x = cx + r), (out.z = zB - (d - S - Math.PI * R)), (out.h = Math.PI), (out.k = 0), out;
      const a = (d - 2 * S - Math.PI * R) / R;
      return (out.x = cx + r * Math.cos(a)), (out.z = zA - r * Math.sin(a)), (out.h = Math.PI + a), (out.k = 1 / r), out;
    },
    /** Where (x, z) is on the rink: out { d, off }. */
    locate(x, z, out = {}) {
      const u = x - cx;
      if (z > zB) return (out.d = S + R * Math.atan2(z - zB, -u)), (out.off = Math.hypot(u, z - zB) - R), out;
      if (z < zA) return (out.d = 2 * S + Math.PI * R + R * Math.atan2(zA - z, u)), (out.off = Math.hypot(u, z - zA) - R), out;
      if (u < 0) return (out.d = z - zA), (out.off = -u - R), out;
      return (out.d = S + Math.PI * R + (zB - z)), (out.off = u - R), out;
    },
  };
  return rink;
}

/** The start: `n` places in rows of `across` behind the line, the inside of the front row first: [{ n, x, z, heading }]. */
export function rinkSlots(rink, n = 8, across = 4) {
  const P = {};
  return Array.from({ length: n }, (_, k) => {
    const row = Math.floor(k / across), col = k % across, off = -rink.w + 0.9 + (col * (2 * rink.w - 1.8)) / (across - 1);
    rink.at(rink.line - 1.5 - row * 1.8, off, P);
    return { n: k, x: P.x, z: P.z, heading: 0 };
  });
}
/**
 * A racer's laps: the metres skated along the track since the start (`run`), counted only on the ice of the track,
 * step to step (a jump across the middle counts nothing, so a cut gains nothing). `need`: the metres to the finish, from
 * where they started: the laps, and the way from their place to the line.
 */
export function createLaps(rink, x, z) {
  const p = rink.locate(x, z), ahead = (((rink.line - p.d) % rink.len) + rink.len) % rink.len;
  return { d: p.d, on: true, run: 0, need: rink.laps * rink.len + (ahead > rink.len / 2 ? ahead - rink.len : ahead) };
}
/** A racer's laps from where they are now, on lap `lap` (a page that came back mid-race: the server has kept its count). */
export function resumeLaps(rink, x, z, lap = 1) {
  const p = rink.locate(x, z), ahead = (((rink.line - p.d) % rink.len) + rink.len) % rink.len;
  return { d: p.d, on: true, run: 0, need: (rink.laps - clamp(lap, 1, rink.laps)) * rink.len + ahead };
}
/** After a move to (x, z): the laps count on. `far`: the most one move can be (m). Back: the share of this move at which the finish was crossed (0 to 1), or −1. */
export function lapStep(L, rink, x, z, far = 3) {
  const p = rink.locate(x, z, LP), on = Math.abs(p.off) <= rink.w + 0.6;
  let dd = p.d - L.d;
  if (dd > rink.len / 2) dd -= rink.len;
  else if (dd < -rink.len / 2) dd += rink.len;
  const was = L.run, counted = on && L.on && Math.abs(dd) <= far;
  if (counted) L.run += dd;
  (L.d = p.d), (L.on = on);
  return counted && was < L.need && L.run >= L.need ? (L.need - was) / Math.max(1e-6, L.run - was) : -1;
}
const LP = {};
/** The lap a racer is on (1 to the rink's laps). */
export const lapOf = (L, rink) => clamp(Math.floor((L.run + rink.len - (L.need - rink.laps * rink.len)) / rink.len), 1, rink.laps);

/**
 * A skater. A stride pushes you toward `V` m/s (a sprint toward `sprintV`), closing on it in `tau` s, never harder
 * than `aMax` m/s²: off the line that is a sprinter's start, and the ice and the air (`mu`, `drag`) leave a top speed a
 * little under it (strideTop); `grip`: m/s², the hardest turn the blades hold; `turn`: rad/s, the
 * fastest you can turn at a walk; `lean`: the share of a stride lost fully leant over; `stop`: m/s² a brake takes off;
 * `snow`: m/s² the infield's snow takes off; `pad`: the share of speed kept off the pads; `fall`: m/s into the pads
 * that puts you down, for `down` s; `vmax`: nobody skates faster (the server's bound too).
 */
export const SKATE = { g: 9.81, V: 17.4, sprintV: 19.2, tau: 4, aMax: 4.2, mu: 0.006, drag: 0.0024, grip: 19, turn: 2.6, lean: 0.3, stop: 5.5, snow: 7, pad: 0.6, fall: 4.2, down: 1.5, vmax: 16.8 };
/** What a stride (a sprint's) gives at v m/s (m/s²), and the speed it tops out at against the ice and the air. */
export const strideAt = (v, sprint) => Math.max(0, Math.min(SKATE.aMax, ((sprint ? SKATE.sprintV : SKATE.V) - v) / SKATE.tau));
export function strideTop(sprint) {
  let v = 10;
  for (let k = 0; k < 40; k++) v += (strideAt(v, sprint) - SKATE.mu * SKATE.g - SKATE.drag * v * v) * 0.5;
  return v;
}

/**
 * A skater on course K's rink (K.rink, K.heightAt). Its state `s` has the fields a skier's has (ride.js), so the
 * pictures, the camera and the server's checks read it the same: x, y, z, vx, vy, vz, heading, onSnow (always), crash,
 * brake, push, edge (−1…1: how hard it leans into a turn, + to the left), and its own: v, off (m outside the track's
 * middle), d (m along it).
 */
export function createSkate({ K }) {
  const rink = K.rink, P = {};
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, onSnow: true, rail: null, grabbing: false, air: 0, crash: 0, crashSpin: 0, tuck: 0, brake: 0, edge: 0, push: 0, flip: 0, spin: 0, sink: 0, v: 0, w: 0, off: 0, d: 0 };
  return {
    s,
    get yaw() {
      return s.heading;
    },
    place(x, y, z, heading = 0, v = 0) {
      Object.assign(s, { x, y: K.heightAt(x, z), z, heading, v, w: 0, vx: Math.sin(heading) * v, vy: 0, vz: Math.cos(heading) * v, crash: 0, crashSpin: 0, brake: 0, push: 0, edge: 0 });
      rink.locate(x, z, P);
      (s.off = P.off), (s.d = P.d);
    },
    /** One step: inp { steer (−1…1, right is +), fwd (1: stride; −1: brake) }, the legs L (nordic.js) and whether a sprint is asked. Back: events (crash { why: "pads" }, bump, up). */
    step(dt, inp, L = null, sprint = false) {
      const evs = [];
      dt = Math.min(dt, 0.25);
      if (s.crash > 0) {
        // down: sliding on to a stop, then up
        s.crash -= dt;
        s.crashSpin += dt * 8;
        s.v = Math.max(0, s.v - 9 * dt);
        if (s.crash <= 0) (s.crash = 0), (s.crashSpin = 0), evs.push({ type: "up" });
      } else {
        const steer = clamp(inp.steer ?? 0, -1, 1), fwd = inp.fwd ?? 0, v = s.v;
        // the turn: as hard as you ask, as hard as the blades hold
        const wmax = Math.min(SKATE.turn, SKATE.grip / Math.max(v, 0.5));
        s.w += (-steer * wmax - s.w) * Math.min(1, dt * 9);
        s.heading += s.w * dt;
        const lean = clamp((v * s.w) / SKATE.grip, -1, 1), striding = fwd > 0.2;
        s.edge = lean;
        if (L) L.sprint = Boolean(sprint) && striding && !L.blown && v > LEGS.from;
        // blown legs miss most strides
        const miss = L?.blown && L.t % (LEGS.on + LEGS.off) >= LEGS.on;
        let a = -SKATE.mu * SKATE.g - SKATE.drag * v * v;
        if (striding && !miss) a += strideAt(v, L?.sprint) * (1 - SKATE.lean * Math.abs(lean));
        s.brake = fwd < -0.2 ? 1 : 0;
        if (s.brake) a -= SKATE.stop;
        s.push = striding && !miss ? 1 : 0;
        s.tuck = !striding && !s.brake && v > 6 ? 1 : 0; // (hands behind the back on a glide)
        s.v = clamp(v + a * dt, 0, SKATE.vmax);
        if (L) legsStep(L, dt);
      }
      const hx = Math.sin(s.heading), hz = Math.cos(s.heading);
      (s.x += hx * s.v * dt), (s.z += hz * s.v * dt);
      rink.locate(s.x, s.z, P);
      if (P.off > rink.w) {
        // the pads: back onto the ice, speed gone; hard into them and you are down
        const t = rink.at(P.d, rink.w - 0.02, AT), nx = (s.x - t.x) / Math.max(1e-6, P.off - rink.w + 0.02), nz = (s.z - t.z) / Math.max(1e-6, P.off - rink.w + 0.02), into = s.v * (hx * nx + hz * nz);
        (s.x = t.x), (s.z = t.z), (P.off = rink.w - 0.02);
        if (into > 0.4 && !(s.crash > 0)) {
          // (turned along the pads, what went into them lost)
          const a = Math.atan2(Math.sin(t.h - s.heading), Math.cos(t.h - s.heading));
          s.heading += a * 0.8;
          s.w = 0;
          s.v *= SKATE.pad;
          if (into > SKATE.fall) (s.crash = SKATE.down), evs.push({ type: "crash", why: "pads" });
          else evs.push({ type: "bump" });
        }
      } else if (P.off < -rink.w) s.v = Math.max(0, s.v - SKATE.snow * dt * clamp((-rink.w - P.off) / 0.6, 0, 1)); // (the snow inside the track)
      (s.off = P.off), (s.d = P.d);
      s.y = K.heightAt(s.x, s.z);
      (s.vx = Math.sin(s.heading) * s.v), (s.vz = Math.cos(s.heading) * s.v);
      return evs;
    },
  };
}
const AT = {};
/** The server's bound on a skater's speed after dt s from v m/s: a stride's push (a sprint's, if the legs had it), nothing more. */
export const skateBound = (v, dt, sprint) => Math.min(SKATE.vmax, v + Math.max(0, strideAt(v, sprint) - SKATE.mu * SKATE.g - SKATE.drag * v * v) * dt * 1.08 + 0.02);
