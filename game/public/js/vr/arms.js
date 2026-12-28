// What your arms do in VR, as the games' own controls. All in your own space (meters, your head's way is -z), pure:
//   swing   a fast swing of either hand is a hit (a racket, a bat, a sword)
//   pull    a grip held and pulled down climbs you up, sideways across: hand over hand
//   club    the trigger held, your hand drawn back and swung through: the golf swing, on the stick's own path
import { pressed } from "./map.js";

const SWING = { fast: 2.1, slow: 1.1, rest: 0.26, hold: 0.12 }; // m/s to hit, m/s to be ready again, s between hits, s pressed

/**
 * A trigger squeezed round a racket or a sword: still down as you swing, it would hide the swing (a game counts new
 * presses). So with your swing it counts as let go, for a moment on its own and then the swing's press, and stays so
 * until your finger lets it go. (dt, held, hit): is the trigger down, is an arm hitting now → { spent, hit }.
 */
export function createSqueeze() {
  let spent = false, gap = 0, late = 0, was = false;
  return (dt, held, hit) => {
    (gap = Math.max(0, gap - dt)), (late = Math.max(0, late - dt));
    if (!held) spent = false;
    else if (hit && !was && !spent) (spent = true), (gap = 0.06), (late = gap + SWING.hold); // (a game's page tells its server 30 times a second)
    was = hit;
    return { spent, hit: gap <= 0 && (hit || late > 0) };
  };
}

/**
 * The grip of a hand that may be closed round a club: a short squeeze let go again is a press, but never one that a trigger
 * came with, or came just before, nor a hand that only rests there. (dt, grip, trigger) → the grip as the game gets it.
 */
export function createTap() {
  let was = false, t = 0, not = false, give = 0, quiet = 1;
  return (dt, grip, trigger) => {
    const now = pressed(grip, was);
    give = Math.max(0, give - dt);
    quiet = trigger > 0.3 ? 0 : quiet + dt;
    if (now) (t = was ? t + dt : 0), (not = (was && not) || quiet < 0.3);
    else if (was && !not && t < 0.7) give = 0.09;
    was = now;
    return give > 0 ? 1 : 0;
  };
}

export function createArms() {
  const last = [null, null], vel = [[0, 0, 0], [0, 0, 0]], ready = [true, true];
  let rest = 0, hold = 0, from = null, pull = { x: 0, y: 0 }, power = 0;
  const out = { x: 0, y: 0, ry: 0, hit: null, power: 0 };
  return {
    /**
     * hands: [main, off], each { on, p: [x, y, z], trigger, grip, ui }; kind: the layout's arms (or null); hit: the
     * button a swing presses; swipe: the golf swing is the pulled one; line: how far left of ahead it goes (rad); charge: s a press is held for full pace (a serve), 0: a tap. Answers { x, y, ry, hit, power }, one object.
     */
    update(dt, hands, kind, { hit = 0, swipe = true, line = 0, charge = 0 } = {}) {
      out.x = out.y = out.ry = 0;
      out.hit = null;
      if (!(dt > 0)) return out;
      for (let i = 0; i < 2; i++) {
        const h = hands[i], w = last[i], V = vel[i];
        if (!h?.on) {
          (last[i] = null), (V[0] = V[1] = V[2] = 0);
          continue;
        }
        const k = Math.min(1, dt * 30);
        if (w) for (let a = 0; a < 3; a++) V[a] += ((h.p[a] - w[a]) / dt - V[a]) * k;
        last[i] = [h.p[0], h.p[1], h.p[2]];
      }
      rest = Math.max(0, rest - dt);
      hold = Math.max(0, hold - dt);
      if (kind === "swing") {
        // (a serve is held for its pace: a harder swing holds it longer, up to `charge` seconds)
        if (hold > 0 && charge) {
          const p = Math.max(power, Math.min(1, Math.max(...vel.map((q) => Math.hypot(...q))) / 5));
          (hold += (p - power) * charge), (power = p);
        }
        for (let i = 0; i < 2; i++) {
          const s = Math.hypot(...vel[i]);
          if (s < SWING.slow) ready[i] = true;
          else if (ready[i] && s > SWING.fast && rest <= 0) (ready[i] = false), (rest = SWING.rest), (power = Math.min(1, s / 5)), (hold = Math.max(SWING.hold, power * charge));
        }
        if (hold > 0) out.hit = hit;
      } else if (kind === "pull") {
        // the hand that holds and moves the most leads; let go and the climb stops with it
        let x = 0, y = 0;
        for (let i = 0; i < 2; i++) {
          if (!last[i] || !(hands[i].grip > 0.5)) continue;
          const [vx, vy] = vel[i];
          if (Math.hypot(vx, vy) > Math.hypot(x, y)) (x = vx), (y = vy);
        }
        // (0.45 m/s of pull is a full stick; it eases, so one pull runs into the next)
        const k = Math.min(1, dt * 7), pin = (n) => Math.max(-1, Math.min(1, n));
        pull.x += (pin(-x / 0.45) - pull.x) * k;
        pull.y += (pin(y / 0.45) - pull.y) * k;
        out.x = Math.abs(pull.x) > 0.12 ? pull.x : 0;
        out.y = Math.abs(pull.y) > 0.12 ? pull.y : 0; // (your hand pulled down is the stick pushed up: up the wall)
      } else if (kind === "club" && swipe) {
        const h = hands[0];
        if (!h?.on || h.ui || h.trigger < 0.5) from = null;
        else {
          from ??= [...h.p];
          // drawn back from the target is the stick pulled down, through the ball toward it is the stick pushed up
          out.ry = Math.max(-1, Math.min(1, ((h.p[2] - from[2]) * Math.cos(line) + (h.p[0] - from[0]) * Math.sin(line)) / 0.38));
          if (Math.abs(out.ry) < 0.06) out.ry = 0;
        }
      }
      out.power = power;
      return out;
    },
    reset() {
      last[0] = last[1] = from = null;
      rest = hold = 0;
      pull.x = pull.y = 0;
    },
  };
}
