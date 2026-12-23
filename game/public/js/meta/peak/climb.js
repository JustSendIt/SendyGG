// Rock climbing on the Send Spire's face (UNIVERSE.md §4 "The Send Spire"): pure physics, no three.js and no DOM, so the
// node tests climb the same wall the page does (game/meta/test/peak.test.mjs).
//
// The climber lives in the face's own plane: `u` across it (m, + to the right) and `y` up (absolute m). Four limbs, each
// on a hold or on its way to one; the hips hang where the limbs on holds let them (each arm reaches `arm` m from its
// shoulder, each leg `leg` m from the hip). Every move is one limb at a time, three on the rock; a hold out of static
// reach is a dyno: crouch (hold the reach), spring at it and catch it near the top of the jump, or miss and fall.
//
// What holds you on:
// - Load: your weight splits between your feet and your hands by how steep the rock is under you and how good your
//   footholds are (a slab puts most on your feet; vertical rock, half on your hands; no feet, all of it).
// - Grip: each hand's hold (HOLDS q: a jug 1, a crimp 0.45) times your chalk (sweat makes a sloper slick, a crimp a
//   little): a hand's effort is its share of your weight over its grip.
// - Pump: your forearms fill with effort over what a good stance asks (`pump.easy`) and drain under it; shake out
//   (rest) one hand at a time on a good hold to drain faster. Pumped past `pump.slip`, the worst hand starts to slip;
//   full, you're off.
// - Stamina: every move and every dyno spends a little; a ledge (or a jug with good feet) gives it back. Low, you reach
//   a little less and move slower.
// - Chalk: wears off as you climb (faster pumped); a dip in the bag (one hand off for a second) puts it back.
//
// Falls: on a rope (lead: you clip every bolt you pass, the belay is the pitch's start), the rope catches you
// `2 × (height over the last clip) + slack` under it and stretches (a dynamic rope: a spring of `rope.EA`, damped);
// you hang there and can climb back on or lower off. Free solo, nothing catches you: the wall's `floorAt` does.
//
//   const c = createClimber(wall, { rope, autoFeet, rand });  stepClimb(c, dt, input, wall) → events
//   input: { aim: { x, y }, press, held, feet, chalk, rest, letGo }   (press/chalk/letGo: this frame only)
//   wall: { holds, steepAt(u, y), bolts, belay: { u, y }, floorAt(u, y) }   (floorAt: the ledge or ground under you)
import { pin as clamp, smooth, lerp } from "../../helpers.js";

export const CLIMB = {
  g: 9.81,
  mass: 75, // kg (a climber and their rack)
  arm: 0.74, // m from the shoulder to the hand's grip
  leg: 0.94, // m from the hip to the foot
  shoulder: [0.2, 0.5], // a shoulder's place from the hips (m across, m up)
  hip: 0.1, // a leg's root from the middle of the hips (m across)
  rest: { hand: [0.24, 0.96], foot: [0.16, -0.78] }, // where a relaxed limb sits from the hips (the hips' first guess)
  moveT: [0.22, 0.42], // s for a hand's move, short to long; feet go 0.8× as long
  moveSlow: 0.6, // × that, at no stamina
  feet: { slab: 0.88, vertical: 0.56, steep: 0.3 }, // the share of weight on two good feet at 65°, 90°, 105°
  footing: { jug: 1, lip: 1, edge: 1, crack: 0.9, foot: 0.82, pinch: 0.7, pocket: 0.75, sloper: 0.6, crimp: 0.75 },
  pump: { up: 0.07, down: 0.11, easy: 0.6, shake: 0.16, slip: 0.86, slipRate: 2.6 },
  stamina: { move: 0.006, dyno: 0.05, ledge: 0.25, rest: 0.03, reach: 0.12 },
  chalk: { wear: 1 / 90, pumped: 1.2, time: 1.0, slick: 0.55 },
  dyno: { charge: 0.6, vMin: 2.0, vMax: 5.2, reach: 1.45, catchR: 0.28, catchV: 3.0, crouch: 0.16, push: 0.35 }, // reach: m past the arm's length a jump gets the shoulder
  rope: { slack: 0.6, EA: 22000, zeta: 0.12, stretchMax: 0.35 }, // EA: N for 100% stretch (a dynamic single); zeta: its damping ratio
  mantleT: 1.1, // s to mantle onto a ledge
  lower: 1.6, // m/s, lowered off by your belayer
};

const LIMBS = ["lh", "rh", "lf", "rf"];
const HAND = { lh: true, rh: true, lf: false, rf: false };
const SIDE = { lh: -1, rh: 1, lf: -1, rf: 1 };

/** A spatial index of the wall's holds (1 m cells), for every query. */
export function indexHolds(holds) {
  const cells = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const h of holds) {
    const k = key(Math.floor(h.u), Math.floor(h.y));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(h);
  }
  return {
    near(u, y, r, out = []) {
      out.length = 0;
      for (let i = Math.floor(u - r); i <= Math.floor(u + r); i++)
        for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++) {
          const arr = cells.get(key(i, j));
          if (arr) for (const h of arr) if ((h.u - u) ** 2 + (h.y - y) ** 2 <= r * r) out.push(h);
        }
      return out;
    },
  };
}
const idxOf = (wall) => (wall._idx ??= indexHolds(wall.holds));

/** A limb's anchor on the body (its shoulder, or its leg's root) for hips at (hu, hy). */
function anchor(limb, hu, hy) {
  return HAND[limb] ? [hu + SIDE[limb] * CLIMB.shoulder[0], hy + CLIMB.shoulder[1]] : [hu + SIDE[limb] * CLIMB.hip, hy];
}
const reachOf = (limb, c) => (HAND[limb] ? CLIMB.arm : CLIMB.leg) * (1 - CLIMB.stamina.reach * (1 - (c?.stamina ?? 1)));

/**
 * Where the hips hang for limbs at `pos` ({ lh: [u, y] | null, … }): each placed limb's relaxed spot, then pulled in until
 * every limb is in reach. Returns { u, y, bad } (bad: m the worst limb is still out of reach).
 */
export function hipsFor(pos, c = null, out = { u: 0, y: 0, bad: 0 }) {
  let su = 0, sy = 0, n = 0;
  for (const L of LIMBS) {
    const p = pos[L];
    if (!p) continue;
    const r = HAND[L] ? CLIMB.rest.hand : CLIMB.rest.foot;
    su += p[0] - SIDE[L] * r[0];
    sy += p[1] - r[1];
    n++;
  }
  if (!n) return Object.assign(out, { u: NaN, y: NaN, bad: 0 });
  let hu = su / n, hy = sy / n;
  let bad = 0;
  for (let it = 0; it < 24; it++) {
    let du = 0, dy = 0, k = 0;
    bad = 0;
    for (const L of LIMBS) {
      const p = pos[L];
      if (!p) continue;
      const [au, ay] = anchor(L, hu, hy), ex = p[0] - au, ey = p[1] - ay, d = Math.hypot(ex, ey), R = reachOf(L, c);
      if (d > R) {
        du += (ex / d) * (d - R);
        dy += (ey / d) * (d - R);
        k++;
        bad = Math.max(bad, d - R);
      }
    }
    if (!k) break;
    hu += (du / k) * 0.9;
    hy += (dy / k) * 0.9;
  }
  out.u = hu;
  out.y = hy;
  out.bad = bad;
  return out;
}

/** A new climber on the wall: hands and feet on the best holds near (u, y) (the foot of a route, or a hang). */
export function createClimber(wall, { u = 0, y = 0, rope = true, autoFeet = true, rand = Math.random } = {}) {
  const c = {
    phase: "on", // on | move | chalk | charge | dyno | mantle | fall | hang | lower | top | off
    limbs: { lh: null, rh: null, lf: null, rf: null }, // each { h: the hold, u, y }
    hips: { u, y: y + 0.9 },
    vel: { u: 0, y: 0 },
    pump: 0,
    stamina: 1,
    chalk: 1,
    move: null, // { limb, from: [u, y], to: hold, t, T }
    charge: 0,
    reachArm: null, // a dyno's reaching hand
    aimDir: [0, 1],
    rope: rope ? { clip: null, clips: 0, belay: { ...(wall.belay ?? { u, y }) }, out: 0, T: 0, peak: 0 } : null,
    autoFeet,
    rand,
    t: 0,
    falls: 0,
    fall: null, // { from, v }
    mantle: null,
    shake: null, // the hand shaking out
    chalkT: 0,
    target: null, // what the aim picks: { limb, h, dyno }
    effort: 0,
    grip: { lh: 1, rh: 1 },
    feetShare: 0,
    slipT: 0,
    lip: null,
  };
  latch(c, wall, u, y);
  return c;
}

/** Puts hands and feet on the best holds round hips at (u, hipY - 0.9). True when both hands found one. */
export function latch(c, wall, u, y) {
  const idx = idxOf(wall), got = [];
  const best = (L, pu, py, r) => {
    let b = null, bs = -Infinity;
    for (const h of idx.near(pu, py, r, got)) {
      if (HAND[L] && h.footOnly) continue;
      if (LIMBS.some((K) => K !== L && c.limbs[K]?.h === h && h.kind !== "lip" && h.kind !== "jug")) continue;
      const s = (HAND[L] ? h.q : CLIMB.footing[h.kind] ?? 0.6) - Math.hypot(h.u - pu, h.y - py) * 0.8;
      if (s > bs) (bs = s), (b = h);
    }
    return b;
  };
  const hy = y + 0.9, was = { ...c.limbs };
  for (const L of ["lh", "rh", "lf", "rf"]) {
    const r = HAND[L] ? CLIMB.rest.hand : CLIMB.rest.foot;
    const h = best(L, u + SIDE[L] * r[0], hy + r[1], HAND[L] ? 0.8 : 0.75);
    c.limbs[L] = h ? { h, u: h.u, y: h.y } : null;
  }
  // no hand on anything: nothing changes (you're still where you were, on whatever you had)
  if (!c.limbs.lh && !c.limbs.rh) {
    Object.assign(c.limbs, was);
    return false;
  }
  settle(c);
  c.phase = "on";
  return Boolean(c.limbs.lh && c.limbs.rh);
}

const POS = { lh: null, rh: null, lf: null, rf: null };
function posOf(c, swap = null, to = null) {
  for (const L of LIMBS) {
    const l = L === swap ? to : c.limbs[L];
    POS[L] = l ? (l.p ??= [0, 0]) && ((l.p[0] = l.u), (l.p[1] = l.y), l.p) : null;
  }
  return POS;
}
const H2 = { u: 0, y: 0, bad: 0 };
function settle(c) {
  hipsFor(posOf(c), c, H2);
  if (Number.isNaN(H2.u)) return; // (nothing on the rock: the hips stay where they are)
  c.hips.u = H2.u;
  c.hips.y = H2.y;
}

/** The share of your weight on your feet at rock `steep` degrees (65 slab, 90 vertical, 105 steep), with feet `f`. */
export function feetShare(steep, feet) {
  const F = CLIMB.feet;
  const two = steep <= 65 ? F.slab : steep <= 90 ? lerp(F.slab, F.vertical, (steep - 65) / 25) : lerp(F.vertical, F.steep, clamp((steep - 90) / 15, 0, 1));
  return two * feet;
}
/** How good your footing is: 0 with no feet, 1 with two good footholds (one foot: 0.62 of it). */
function footing(c) {
  const a = c.limbs.lf ? CLIMB.footing[c.limbs.lf.h.kind] ?? 0.6 : 0, b = c.limbs.rf ? CLIMB.footing[c.limbs.rf.h.kind] ?? 0.6 : 0;
  return a && b ? (a + b) / 2 : Math.max(a, b) * 0.62;
}
/** A hand's grip on its hold: the hold's quality, less where your chalk has worn off (slopers most). */
export function gripOf(h, chalk) {
  return h.q * (1 - (h.fric ?? 0.3) * CLIMB.chalk.slick * (1 - chalk));
}

/** The load on each hand (fractions of your weight) and the effort they make; writes c.effort, c.grip, c.feetShare. */
export function loads(c, wall) {
  const steep = wall.steepAt ? wall.steepAt(c.hips.u, c.hips.y) : 90;
  const fs = feetShare(steep, footing(c));
  c.feetShare = fs;
  const hands = ["lh", "rh"].filter((L) => c.limbs[L] && !(c.phase === "move" && c.move?.limb === L) && c.shake !== L && !(c.phase === "chalk" && c.chalkHand === L));
  let effort = 0;
  for (const L of ["lh", "rh"]) c.grip[L] = c.limbs[L] ? gripOf(c.limbs[L].h, c.chalk) : 0;
  if (!hands.length) return (c.effort = fs >= 0.95 ? 0 : Infinity);
  const each = (1 - fs) / hands.length;
  for (const L of hands) effort += each / Math.max(0.05, c.grip[L]);
  return (c.effort = effort);
}

/** The hold the aim picks for the next move, and which limb makes it: { limb, h, dyno } or null. */
export function pickTarget(c, wall, aim, feet, auto = true) {
  const len = Math.hypot(aim.x, aim.y);
  const ax = len > 0.2 ? aim.x / len : 0, ay = len > 0.2 ? aim.y / len : 1;
  let limb;
  if (feet) {
    if (ax > 0.45) limb = "rf";
    else if (ax < -0.45) limb = "lf";
    else {
      const a = c.limbs.lf?.y ?? -Infinity, b = c.limbs.rf?.y ?? -Infinity;
      limb = ay >= 0 ? (a <= b ? "lf" : "rf") : a >= b ? "lf" : "rf";
    }
  } else if (ax > 0.45) limb = "rh";
  else if (ax < -0.45) limb = "lh";
  else {
    const a = c.limbs.lh?.y ?? -Infinity, b = c.limbs.rh?.y ?? -Infinity;
    limb = ay >= 0 ? (a <= b ? "lh" : "rh") : a >= b ? "lh" : "rh";
  }
  const hand = HAND[limb];
  const from = c.limbs[limb] ?? { u: c.hips.u + SIDE[limb] * 0.2, y: c.hips.y + (hand ? 0.9 : -0.8) };
  const R = (hand ? CLIMB.arm : CLIMB.leg) * 2 + (hand ? CLIMB.dyno.reach : 0);
  let best = null, bs = -Infinity;
  for (const h of idxOf(wall).near(from.u, from.y, R, [])) {
    if (hand && h.footOnly) continue;
    if (c.limbs[limb]?.h === h) continue;
    const ou = h.u - from.u, oy = h.y - from.y, d = Math.hypot(ou, oy);
    if (d < 0.12) continue;
    const along = (ou * ax + oy * ay) / d; // how well it lies the way you aim
    if (along < 0.35) continue;
    if (!hand && h.y > c.hips.y + 0.12) continue; // (a high step comes up to the hips, no higher)
    if (hand && h.y < c.hips.y - 0.1 && ay > -0.5) continue;
    // can you get there? statically, or with a dyno
    hipsFor(posOf(c, limb, ((TMP.u = h.u), (TMP.y = h.y), TMP)), c, H2);
    const bad = H2.bad;
    const dyno = bad > 0.03;
    // a dyno: within a jump of the shoulder (and up: you can't spring down)
    let jump = 0;
    if (dyno) {
      if (!hand || h.y < c.hips.y + CLIMB.shoulder[1]) continue;
      const [su, sy] = anchor(limb, c.hips.u, c.hips.y);
      jump = Math.hypot(h.u - su, h.y - sy) - CLIMB.arm;
      if (jump > CLIMB.dyno.reach) continue;
    }
    const s = along * 1.6 + (hand ? h.q : CLIMB.footing[h.kind] ?? 0.6) * 0.7 - Math.abs(d - (hand ? 0.55 : 0.45)) * 0.5 - (dyno ? 0.8 + bad : 0) + (h.kind === "lip" ? 0.6 : 0);
    if (s > bs) (bs = s), (best = { limb, h, dyno, bad, jump });
  }
  // auto feet: no hand move without a jump the way you aim, so a foot steps up first
  if (auto && !feet && c.autoFeet && (!best || best.dyno) && ay > -0.3) {
    const f = pickTarget(c, wall, { x: ax * 0.5, y: 1 }, true, false);
    if (f && !f.dyno) return f;
  }
  return best;
}
const TMP = { u: 0, y: 0, p: null };

/** Starts limb L's move to hold h (a static one): it lets go now, gets there in moveT. */
function startMove(c, L, h) {
  const from = c.limbs[L] ? [c.limbs[L].u, c.limbs[L].y] : [c.hips.u + SIDE[L] * 0.2, c.hips.y + (HAND[L] ? 0.8 : -0.7)];
  const d = Math.hypot(h.u - from[0], h.y - from[1]);
  const T = lerp(CLIMB.moveT[0], CLIMB.moveT[1], clamp(d / 1.1, 0, 1)) * (HAND[L] ? 1 : 0.8) * lerp(1 + CLIMB.moveSlow, 1, c.stamina);
  hipsFor(posOf(c, L, ((TMP.u = h.u), (TMP.y = h.y), TMP)), c, H2);
  c.move = { limb: L, from, to: h, t: 0, T, hipFrom: [c.hips.u, c.hips.y], hipTo: [H2.u, H2.y] };
  c.phase = "move";
  c.stamina = Math.max(0, c.stamina - CLIMB.stamina.move);
}

/** One step of the climb. Returns the events in it (strings): grab, slip, dyno, catch, miss, fall, clip, caught, lip, top, chalk, pumped, off. */
export function stepClimb(c, dt, inp = {}, wall) {
  const ev = [];
  c.t += dt;
  const aim = inp.aim ?? { x: 0, y: 0 };
  const P = CLIMB.pump, D = CLIMB.dyno;
  const onWall = c.phase === "on" || c.phase === "move" || c.phase === "chalk" || c.phase === "charge";

  if (onWall) {
    // the target the aim picks (shown on the wall)
    c.target = pickTarget(c, wall, aim, Boolean(inp.feet));
    // forearms, grip and chalk
    const effort = loads(c, wall);
    const restQ = Math.min(c.grip.lh || 1, c.grip.rh || 1);
    if (effort > P.easy) c.pump = Math.min(1, c.pump + P.up * (effort - P.easy) * (1 + 1.2 * c.pump) * dt);
    else c.pump = Math.max(0, c.pump - P.down * (P.easy - effort) * restQ * dt);
    c.chalk = Math.max(0, c.chalk - CLIMB.chalk.wear * (1 + CLIMB.chalk.pumped * c.pump) * dt);
    // stamina comes back where you can rest (a jug or better, good feet)
    if (effort < 0.45) c.stamina = Math.min(1, c.stamina + CLIMB.stamina.rest * dt);
    // shaking out one hand (rest held, standing still on a good hold with the other)
    c.shake = null;
    if (inp.rest && c.phase === "on" && c.limbs.lh && c.limbs.rh) {
      const keep = c.grip.lh >= c.grip.rh ? "lh" : "rh", other = keep === "lh" ? "rh" : "lh";
      if (c.grip[keep] >= 0.7) {
        c.shake = other;
        c.pump = Math.max(0, c.pump - P.shake * dt * smooth(0.4, 1, c.grip[keep]));
      }
    }
    // pumped: the worst hand starts to slip
    if (c.pump > P.slip || effort === Infinity) {
      c.slipT += dt * (effort === Infinity ? 10 : P.slipRate * (c.pump - P.slip) * (1 + effort));
      if (c.slipT > 1 || c.pump >= 1) {
        c.slipT = 0;
        const hs = ["lh", "rh"].filter((L) => c.limbs[L]);
        if (hs.length) {
          const worst = hs.reduce((a, b) => (c.grip[a] <= c.grip[b] ? a : b));
          c.limbs[worst] = null;
          ev.push("slip");
          if (c.move?.limb === worst) c.move = null;
          if (!c.limbs.lh && !c.limbs.rh) return startFall(c, ev, wall);
          if (c.phase === "move" && c.move) c.phase = "move";
          else c.phase = "on";
        } else return startFall(c, ev, wall);
      }
    } else c.slipT = Math.max(0, c.slipT - dt);
    if (c.pump >= 1) ev.push("pumped");
  }

  switch (c.phase) {
    case "on": {
      // the chalk bag: one hand off for a second
      if (inp.chalk) {
        const L = c.limbs.rh && c.limbs.lh ? (c.grip.lh >= c.grip.rh ? "rh" : "lh") : null;
        if (L) {
          c.phase = "chalk";
          c.chalkHand = L;
          c.chalkT = CLIMB.chalk.time;
          ev.push("chalk");
          break;
        }
      }
      if (inp.letGo) return letGo(c, ev, wall);
      // a mantle onto the ledge whose lip both hands hold (or one, reaching up)
      if (inp.press && c.lip && (c.limbs.lh?.h.kind === "lip" || c.limbs.rh?.h.kind === "lip") && aim.y >= -0.2) {
        c.phase = "mantle";
        c.mantle = { t: 0, from: [c.hips.u, c.hips.y], to: [c.hips.u, c.lip.y + 0.05] };
        break;
      }
      if (inp.held && c.target?.dyno) {
        c.charge = Math.min(D.charge, c.charge + dt);
        c.phase = "charge";
        break;
      }
      if (inp.press && c.target && !c.target.dyno) startMove(c, c.target.limb, c.target.h);
      break;
    }
    case "chalk": {
      c.chalkT -= dt;
      if (c.chalkT <= 0) {
        c.chalk = 1;
        c.phase = "on";
        c.chalkHand = null;
      }
      break;
    }
    case "move": {
      const m = c.move;
      if (!m) {
        c.phase = "on";
        break;
      }
      m.t += dt;
      const k = smooth(0, 1, m.t / m.T);
      c.hips.u = lerp(m.hipFrom[0], m.hipTo[0], k);
      c.hips.y = lerp(m.hipFrom[1], m.hipTo[1], k);
      c.limbs[m.limb] = null;
      if (m.t >= m.T) {
        c.limbs[m.limb] = { h: m.to, u: m.to.u, y: m.to.y };
        c.move = null;
        c.phase = "on";
        settle(c);
        ev.push("grab");
        if (m.to.kind === "lip") (c.lip = { y: m.to.y, ledge: m.to.ledge }), ev.push("lip");
        // the bolts you pass: clipped
        clipPast(c, wall, ev);
        // auto feet: a hand that went high pulls the lower foot up under it
        if (c.autoFeet && HAND[m.limb]) {
          const fy = Math.min(c.limbs.lf?.y ?? Infinity, c.limbs.rf?.y ?? Infinity);
          if (c.hips.y - fy > 0.62 || !c.limbs.lf || !c.limbs.rf) {
            const tg = pickTarget(c, wall, { x: 0, y: 1 }, true);
            if (tg && !tg.dyno) startMove(c, tg.limb, tg.h);
          }
        }
      }
      break;
    }
    case "charge": {
      if (inp.held && c.target?.dyno) {
        c.charge = Math.min(D.charge, c.charge + dt);
        break;
      }
      // let go of the reach: spring at it
      const tg = c.target;
      if (!tg) {
        c.phase = "on";
        c.charge = 0;
        break;
      }
      const k = c.charge / D.charge, v = dynoSpeed(k);
      const du = tg.h.u - c.hips.u, dy = tg.h.y - (c.hips.y + CLIMB.shoulder[1]), d = Math.hypot(du, dy) || 1;
      // aim for the hand to arrive at the hold: the body's way, biased up a little (you jump up to it)
      c.vel.u = (du / d) * v;
      c.vel.y = (dy / d) * v + 0.4;
      c.aimDir = [du / d, dy / d];
      c.reachArm = tg.limb;
      c.dynoTo = tg.h;
      c.dynoFrom = c.hips.y;
      for (const L of LIMBS) c.limbs[L] = null;
      c.phase = "dyno";
      c.charge = 0;
      c.stamina = Math.max(0, c.stamina - CLIMB.stamina.dyno);
      ev.push("dyno");
      break;
    }
    case "dyno": {
      c.vel.y -= CLIMB.g * dt;
      c.hips.u += c.vel.u * dt;
      c.hips.y += c.vel.y * dt;
      // the reaching hand, straight out from its shoulder toward the hold
      const [su, sy] = anchor(c.reachArm, c.hips.u, c.hips.y);
      const hu = su + c.aimDir[0] * CLIMB.arm, hy = sy + c.aimDir[1] * CLIMB.arm;
      c.handAt = [hu, hy];
      const speed = Math.hypot(c.vel.u, c.vel.y);
      for (const h of idxOf(wall).near(hu, hy, D.catchR, [])) {
        if (h.footOnly) continue;
        if (speed > D.catchV) continue;
        // a deadpoint: the slower you're moving at it, the surer the catch; a good hold and fresh arms help
        const chance = clamp(gripOf(h, c.chalk) * (1.15 - 0.6 * c.pump) * (1.1 - (0.55 * speed) / D.catchV), 0, 1);
        if (c.rand() < chance) {
          c.limbs[c.reachArm] = { h, u: h.u, y: h.y };
          c.vel.u = c.vel.y = 0;
          c.phase = "on";
          c.handAt = null;
          // the other hand and the feet find what they can
          const keep = c.limbs[c.reachArm];
          latch(c, wall, c.hips.u, c.hips.y - 0.9);
          c.limbs[c.reachArm] = keep;
          settle(c);
          c.pump = Math.min(1, c.pump + 0.08);
          ev.push("catch");
          if (h.kind === "lip") (c.lip = { y: h.y, ledge: h.ledge }), ev.push("lip");
          clipPast(c, wall, ev);
          return ev;
        }
        ev.push("miss");
        return startFall(c, ev, wall);
      }
      if (c.vel.y < 0 && c.hips.y < c.dynoFrom - D.push) return startFall(c, ev, wall);
      break;
    }
    case "mantle": {
      const m = c.mantle;
      m.t += dt;
      const k = smooth(0, 1, m.t / CLIMB.mantleT);
      c.hips.y = lerp(m.from[1], m.to[1] + 0.9, k);
      if (m.t >= CLIMB.mantleT) {
        c.phase = "top";
        c.hips.y = m.to[1];
        c.pump = Math.max(0, c.pump - 0.25);
        c.stamina = Math.min(1, c.stamina + CLIMB.stamina.ledge);
        ev.push("top");
      }
      break;
    }
    case "fall":
      stepFall(c, dt, wall, ev);
      break;
    case "hang": {
      // hanging on the rope: settle, then climb back on (reach) or lower off (let go)
      c.pump = Math.max(0, c.pump - P.down * 0.5 * dt);
      c.chalk = Math.min(1, c.chalk + 0.2 * dt);
      ropeStep(c, dt);
      if (inp.letGo) {
        c.phase = "lower";
        ev.push("lower");
      } else if (inp.press && Math.abs(c.vel.y) < 1.2) {
        if (latch(c, wall, c.hips.u, c.hips.y - 0.9)) {
          c.phase = "on";
          ev.push("grab");
        }
      }
      break;
    }
    case "lower": {
      const floor = wall.floorAt?.(c.hips.u, c.hips.y) ?? -Infinity;
      c.hips.y -= CLIMB.lower * dt;
      c.vel.u = c.vel.y = 0;
      if (c.hips.y - 0.9 <= floor + 0.02) {
        c.hips.y = floor + 0.9;
        c.phase = "off";
        ev.push("off");
      }
      break;
    }
  }
  return ev;
}

/** Clips the bolts you've passed (your hips over them) since the last one. */
function clipPast(c, wall, ev) {
  if (!c.rope || !wall.bolts) return;
  for (const b of wall.bolts) {
    if (b.y > c.hips.y + 0.3 || Math.abs(b.u - c.hips.u) > 1.6) continue;
    if (b.y < c.rope.belay.y) continue;
    if (!c.rope.clip || b.y > c.rope.clip.y + 0.01) {
      c.rope.clip = { u: b.u, y: b.y };
      c.rope.clips++;
      ev.push("clip");
    }
  }
}

/** Off the wall. */
function startFall(c, ev, wall) {
  for (const L of LIMBS) c.limbs[L] = null;
  c.move = null;
  c.shake = null;
  c.phase = "fall";
  c.falls++;
  c.fall = { from: c.hips.y, start: c.t, vMax: 0 };
  c.lip = null;
  ev.push("fall");
  // the rope's length out to you now: from the belay up through the last clip, to you, and its slack
  if (c.rope) {
    const anchorP = c.rope.clip ?? c.rope.belay;
    const toClip = Math.max(0, anchorP.y - c.rope.belay.y);
    const L0 = toClip + Math.hypot(c.hips.u - anchorP.u, c.hips.y - anchorP.y) + CLIMB.rope.slack;
    c.rope.out = Math.max(1, L0);
    c.rope.len0 = L0; // (unstretched)
    c.rope.anchor = anchorP;
    c.rope.below = L0 - toClip; // m of rope between the clip and you
    c.rope.peak = 0;
  }
  return ev;
}
function letGo(c, ev, wall) {
  return startFall(c, ev, wall);
}

/** The rope's pull on you (m/s² up, along the rope) at this stretch; tracks the peak force (N). */
function ropePull(c) {
  const R = c.rope, a = R.anchor;
  const du = c.hips.u - a.u, dy = c.hips.y - a.y, d = Math.hypot(du, dy);
  const stretch = d - R.below;
  if (stretch <= 0 || dy > 0) return null;
  const strain = stretch / Math.max(1, R.len0);
  const T = CLIMB.rope.EA * Math.min(strain, CLIMB.rope.stretchMax * 2);
  R.T = T;
  R.peak = Math.max(R.peak, T);
  return { ax: (-du / d) * (T / CLIMB.mass), ay: (-dy / d) * (T / CLIMB.mass), du: du / d, dy: dy / d };
}
function ropeStep(c, dt) {
  const pull = ropePull(c);
  c.vel.y -= CLIMB.g * dt;
  if (pull) {
    c.vel.u += pull.ax * dt;
    c.vel.y += pull.ay * dt;
    // the rope's damping (a dynamic rope eats the fall's energy) along it: 2ζω of the speed along it
    const vr = c.vel.u * pull.du + c.vel.y * pull.dy, w = Math.sqrt(CLIMB.rope.EA / (Math.max(1, c.rope.len0) * CLIMB.mass));
    const damp = Math.min(1, 2 * CLIMB.rope.zeta * w * dt);
    c.vel.u -= pull.du * vr * damp;
    c.vel.y -= pull.dy * vr * damp;
    // swinging in under the clip: the wall's friction slows it
    c.vel.u *= Math.exp(-1.5 * dt);
  } else c.rope.T = 0;
  c.hips.u += c.vel.u * dt;
  c.hips.y += c.vel.y * dt;
}

/** A fall: on a rope, until it catches you and you've stopped bouncing; free solo, until the floor. */
function stepFall(c, dt, wall, ev) {
  const floor = wall.floorAt?.(c.hips.u, c.hips.y) ?? -Infinity;
  if (c.rope) {
    ropeStep(c, dt);
    const v = Math.hypot(c.vel.u, c.vel.y);
    c.fall.vMax = Math.max(c.fall.vMax, v);
    if (c.rope.T > 0 && !c.fall.caught) (c.fall.caught = true), ev.push("caught");
    if (c.fall.caught && v < 0.5 && c.rope.T > 0) c.phase = "hang";
  } else {
    c.vel.y -= CLIMB.g * dt;
    c.vel.y = Math.max(c.vel.y, -55);
    c.hips.u += c.vel.u * dt;
    c.hips.y += c.vel.y * dt;
    c.fall.vMax = Math.max(c.fall.vMax, -c.vel.y);
  }
  if (c.hips.y - 0.9 <= floor) {
    // the ledge or the ground: how hard (m/s down) you hit it
    c.landV = -c.vel.y;
    c.hips.y = floor + 0.9;
    c.vel.u = c.vel.y = 0;
    c.phase = "off";
    ev.push("landed");
  }
}

/** A dyno's launch speed (m/s) from its charge (0..1). */
export const dynoSpeed = (k) => lerp(CLIMB.dyno.vMin, CLIMB.dyno.vMax, clamp(k, 0, 1));
/** The charge (0..1) that springs you just high enough for a hold `jump` m past your arm's reach (a deadpoint). */
export const dynoIdeal = (jump) => clamp((Math.sqrt(2 * CLIMB.g * Math.max(0, jump) * 1.08) - CLIMB.dyno.vMin) / (CLIMB.dyno.vMax - CLIMB.dyno.vMin), 0, 1);

/** The peak force (N) a rope holds a fall of `h` m on `L` m of rope out with: the classic fall-factor formula. */
export function impactForce(h, L, m = CLIMB.mass, EA = CLIMB.rope.EA) {
  const W = m * CLIMB.g, f = h / L;
  return W + Math.sqrt(W * W + 2 * W * EA * f);
}

/** The limbs' places now (u, y): placed ones on their holds, a moving one on its way (an arc off the wall). */
export function limbPlaces(c, out = {}) {
  for (const L of LIMBS) {
    const l = c.limbs[L];
    let p = out[L] ?? (out[L] = [0, 0, 0]); // [u, y, off the wall (m)]
    if (l) (p[0] = l.u), (p[1] = l.y), (p[2] = 0);
    else if (c.move?.limb === L) {
      const m = c.move, k = smooth(0, 1, m.t / m.T);
      p[0] = lerp(m.from[0], m.to.u, k);
      p[1] = lerp(m.from[1], m.to.y, k);
      p[2] = Math.sin(Math.PI * k) * 0.18;
    } else if (c.phase === "dyno" && c.reachArm === L && c.handAt) (p[0] = c.handAt[0]), (p[1] = c.handAt[1]), (p[2] = 0.05);
    else if (c.phase === "chalk" && c.chalkHand === L) {
      p[0] = c.hips.u + SIDE[L] * 0.05;
      p[1] = c.hips.y - 0.05;
      p[2] = 0.25;
    } else if (c.shake === L) {
      p[0] = c.hips.u + SIDE[L] * 0.35;
      p[1] = c.hips.y - 0.25 + 0.06 * Math.sin(c.t * 22);
      p[2] = 0.3;
    } else {
      const r = HAND[L] ? CLIMB.rest.hand : CLIMB.rest.foot, flail = c.phase === "fall" ? 0.25 * Math.sin(c.t * 9 + SIDE[L]) : 0;
      p[0] = c.hips.u + SIDE[L] * (r[0] + 0.15 + flail);
      p[1] = c.hips.y + (HAND[L] ? 0.55 + flail : -0.75);
      p[2] = 0.25;
    }
  }
  return out;
}
