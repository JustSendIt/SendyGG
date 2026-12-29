// Climbing you can just do (the Send Spire's rock in the Universe, meta/peak/; every wall of Send Climbing, js/climbing/):
// hold a way and you climb that way, hand over hand; jump leaps; stop and your grip comes back. Pure (no three.js, no
// DOM): the world, the sport's page, its server's computer climbers and the tests run the same steps.
//
// - The body moves smoothly over the rock at the speed you ask for, in the climber's own rhythm (a pull, a reach). The
//   limbs follow it: each stride a hand and the opposite foot let go, reach ahead for the best holds there and take them,
//   the other two holding on meanwhile (`gait`, which another player's body can drive too).
// - Grip is the one thing to watch: moving spends it (steep rock and poor holds faster), a leap spends more, standing
//   still brings it back (a big hold fastest). Spent, you hang on and shake out till there's enough again: you never
//   drop off for being tired.
// - Blank rock (`wall.grab` 0) can't be climbed: you slide round it if the way round is near, or leap it. A leap goes to
//   the best hold in that way within reach (`c.target`, shown before you go) and always lands there; with none in reach
//   it's a short hop and back (a moment and a little grip lost, never a fall). Only what a wall throws at you knocks you
//   off (`knock`): you fall till there's rock under your hands again, or the rope takes you.
// - Press again just as you land a leap (`perfect`) and it costs next to nothing and feeds your flow; flow is speed.
// - A ledge's lip is a mantle: over the top and on.
//
//   const c = createFlow(wall, { a, y });   for (const e of stepFlow(c, dt, { x, y, leap, off }, wall)) …
//
// The wall is in its own frame: `a` across (to the climber's right), `y` up. It answers
//   k(a, y)            metres to one unit of `a` there (1 on a flat wall)
//   grab(a, y)         what the rock gives your hands there: 0 (blank) … 1 (big holds)
//   steep(a, y)        its angle, degrees (90 plumb, more overhangs)
//   hold(a, y, foot)   the hold nearest a reach to (a, y): { a, y } (or null: the rock itself there)
//   lip(a, y0, y1)     a ledge's edge (or the top) between those heights: { y, top } | null
//   floor(a, y)        what's under your feet there (you step down onto it)
//   pace, round        (optional) how fast this wall goes (1), m round a blank you're taken by yourself (FLOW.round)
//   spring, g          (optional, the Moon) how much further a leap goes (1), gravity (1)
import { pin, lerp } from "../helpers.js";

export const FLOW = {
  up: 2.25, side: 1.8, down: 2.6, // m/s with fresh arms on good holds
  accel: 10, brake: 16, // m/s²
  hands: 0.62, feet: 0.74, // m over and under the hips a limb rests
  reach: 0.36, // m ahead of its place a limb goes for
  stride: 0.52, // m of climbing between one pair's move and the other's
  moveT: 0.17, // s a limb takes to its next hold
  grip: { move: 1 / 34, leap: 0.13, rest: 1 / 3, back: 0.42, catch: 0.16 }, // of the whole: a second's climbing, a leap, a second's rest; how much you need to go on once it's spent
  flow: { gain: 1 / 14, lose: 1 / 1.4, leap: 0.12, perfect: 0.3, bonus: 0.34 }, // it builds as you keep moving; at its fullest you're this much faster
  leap: { min: 1.05, max: 2.7, side: 2.4, v: 5.6, tMin: 0.34, tMax: 0.52, settle: 0.1, perfect: 0.13 }, // m it goes (up; across), m/s, s
  fall: { g: 14, catchAfter: 0.22, max: 4.2, vMax: 11, hang: 0.55 }, // the rope: this far under where you came off, then a moment's hang
  mantleT: 0.62,
  round: 1.7, // m round a blank it takes you by itself
  refund: 0.75, // of a leap's grip, back for a perfect catch
};
/** The limbs, in the pairs they move in: a hand and the opposite foot. */
export const LIMBS = ["rh", "lf", "lh", "rf"];
const REST = { lh: [-0.58, FLOW.hands], rh: [0.58, FLOW.hands], lf: [-0.36, -FLOW.feet], rf: [0.36, -FLOW.feet] }; // (wide of the body: a Sendling is round, and his hands show either side of him)
const TAU = Math.PI * 2;

// --- the limbs ----------------------------------------------------------------------------------------------------------
/** A body's four limbs on the wall at (a, y): what a climber (you, a racer beside you) looks like, from where its body is. */
export function createGait(wall, { a, y }) {
  const g = { a, y, next: 0, trav: 0, beat: 0, sway: 0, L: {} };
  for (const n of LIMBS) {
    const p = placeOf(wall, a, y, n, 0, 0);
    g.L[n] = { a: p.a, y: p.y, fa: p.a, fy: p.y, k: 1, T: FLOW.moveT };
  }
  return g;
}
function placeOf(wall, a, y, n, va, vy) {
  const [ra, ry] = REST[n], k = wall.k(a, y), foot = n[1] === "f";
  const sp = Math.hypot(va, vy), lead = sp > 0.05 ? FLOW.reach / sp : 0;
  const ta = a + (ra + va * lead) / k, ty = y + ry + vy * lead;
  const h = wall.hold(ta, ty, foot);
  return h ?? { a: ta, y: ty };
}
/** The body's at (a, y) now, going (va, vy) m/s: the limbs that must move do. True when one takes a hold. */
export function stepGait(g, dt, a, y, va, vy, wall, { free = false } = {}) {
  const k = wall.k(a, y), d = Math.hypot((a - g.a) * k, y - g.y);
  if (d > 6) return Object.assign(g, createGait(wall, { a, y })), false; // (somewhere else altogether)
  g.a = a;
  g.y = y;
  g.trav += d;
  g.beat += d / FLOW.stride;
  const sp = Math.hypot(va, vy);
  let took = false;
  const go = (n) => {
    const L = g.L[n], p = placeOf(wall, a, y, n, va, vy);
    Object.assign(L, { fa: at(L).a, fy: at(L).y, a: p.a, y: p.y, k: 0, T: Math.min(FLOW.moveT, (0.8 * FLOW.stride) / Math.max(0.6, sp)) });
  };
  if (free) {
    // in the air: hands reaching the way you go, feet trailing
    for (const n of LIMBS) {
      const [ra, ry] = REST[n], hand = n[1] === "h", L = g.L[n];
      const s = Math.max(sp, 0.01), ta = a + (ra * 0.8 + (hand ? 0.24 : -0.16) * (va / s)) / k, ty = y + ry * (hand ? 1.05 : 0.8) + (hand ? 0.16 : -0.12) * (vy / s);
      const e = 1 - Math.exp(-dt * 18);
      const q = at(L);
      Object.assign(L, { a: lerp(q.a, ta, e), y: lerp(q.y, ty, e), k: 1 });
      L.fa = L.a;
      L.fy = L.y;
    }
  } else {
    if (g.trav >= FLOW.stride && sp > 0.15) {
      g.trav %= FLOW.stride;
      go(LIMBS[g.next]);
      go(LIMBS[g.next + 1]);
      g.next = (g.next + 2) % 4;
    }
    // one that's been left behind (or is ahead of you after a turn) comes too
    for (const n of LIMBS) {
      const L = g.L[n], [ra, ry] = REST[n];
      const d = L.k >= 1 ? Math.hypot((L.a - a) * k - ra, L.y - y - ry) : 0;
      if (d > 1.15 || (d > 0.92 && LIMBS.filter((o) => g.L[o].k < 1).length < 2)) go(n); // (left behind by a sharp turn: it scrambles after)
    }
  }
  for (const n of LIMBS) {
    const L = g.L[n];
    if (L.k < 1) {
      L.k = Math.min(1, L.k + dt / L.T);
      if (L.k >= 1) took = true;
    }
  }
  g.sway += (Math.sin(g.beat * Math.PI) * Math.min(1, sp / 1.2) - g.sway) * Math.min(1, dt * 10);
  return took;
}
/** Where a limb is on its way: { a, y, out } (out: m off the rock while it moves). */
function at(L) {
  const e = L.k * L.k * (3 - 2 * L.k);
  return { a: lerp(L.fa, L.a, e), y: lerp(L.fy, L.y, e), out: Math.sin(Math.PI * L.k) * 0.16 * (L.k < 1 ? 1 : 0) };
}
export const limbAt = (g, n) => at(g.L[n]);

// --- the climber --------------------------------------------------------------------------------------------------------
export function createFlow(wall, { a, y, grip = 1 } = {}) {
  return {
    a, y, va: 0, vy: 0, // where the hips are, m/s across and up
    phase: "on", // on | leap | fall | hang | mantle | top | off
    t: 0, // s in this phase
    grip, tired: false, // what's left in your arms; spent: shaking out till FLOW.grip.back
    flow: 0, // 0..1
    leap: null, // { a0, y0, a1, y1, T, up }
    target: null, // where a leap that way would land: { a, y } | null
    top: 0, // the highest the hips have been since the last fall
    mantle: null, // { y0, y1, top }
    blocked: 0, way: 0, // s held against blank rock; the way round one you're on
    falls: 0, leaps: 0, perfects: 0, climbed: 0,
    gait: createGait(wall, { a, y }),
  };
}

/** Is there rock to hold for a body at (a, y)? Its hands and its hips both count (0 … 1). */
function rockAt(wall, a, y) {
  return Math.min(wall.grab(a, y + FLOW.hands * 0.8), Math.max(0.35, wall.grab(a, y)) * (wall.grab(a, y) > 0 || wall.grab(a, y + FLOW.hands) > 0 ? 1 : 0));
}

/** The nearest place a body could hang from the rock, from (a, y): { a, y }, or null: none in reach. */
export function nearRock(wall, a, y) {
  const k = wall.k(a, y);
  let best = null, bd = Infinity;
  for (let dy = -3; dy <= 3; dy += 0.25)
    for (let da = -5; da <= 5; da += 0.25) {
      const d = Math.hypot(da, dy * 1.3);
      if (d < bd && rockAt(wall, a + da / k, y + dy) && y + dy - FLOW.feet >= wall.floor(a + da / k, y + dy)) (bd = d), (best = { a: a + da / k, y: y + dy });
    }
  return best;
}

/** Where a leap from here the way (dx, dy) lands: the furthest good rock within reach, along it or a little aside. */
export function leapTo(c, dx, dy, wall) {
  const m = Math.hypot(dx, dy) || 1, ux = dx / m, uy = dy / m, k = wall.k(c.a, c.y);
  const J = wall.spring ?? 1, far = Math.hypot(ux * FLOW.leap.side, uy * FLOW.leap.max) * J * (0.72 + 0.28 * Math.min(1, c.grip * 2.5));
  // is there a gap on the way? then the near side of it is no landing: the first rock past it is (a shelf, with more gap over it)
  let gap = 0;
  for (let d = 0.3; d < far; d += 0.15) {
    if (!rockAt(wall, c.a + (ux * d) / k, c.y + uy * d)) gap = d;
    else if (gap) break;
  }
  let best = null, bs = -Infinity;
  for (let d = Math.max(FLOW.leap.min, gap + 0.1); d <= far + 1e-6; d += 0.15)
    for (const s of [0, 0.3, -0.3, 0.6, -0.6]) {
      const a = c.a + (ux * d - uy * s) / k, y = c.y + uy * d + ux * s, q = rockAt(wall, a, y);
      if (!q || y - FLOW.feet < wall.floor(a, y) - 0.05) continue;
      const lip = uy > 0.2 ? wall.lip(a, c.y + FLOW.hands, y + FLOW.hands) : null;
      if (lip) continue; // (over a ledge's edge: you'd mantle it)
      const score = d * 1.2 + q * 0.5 - Math.abs(s) * 0.9;
      if (score > bs) (bs = score), (best = { a, y, q, gap: gap > 0 });
    }
  return best;
}

/**
 * One step. input: { x, y } the way you hold (-1..1; up the wall is +y), leap (pressed this step), off (let go).
 * Returns what happened: "grab" (a hand or foot takes a hold), "leap", "short", "catch", "perfect", "caught",
 * "tired", "fresh", "blank", "lip", "top", "floor", "off".
 */
export function stepFlow(c, dt, input, wall) {
  const ev = [];
  if (c.phase === "top" || c.phase === "off" || !(dt > 0)) return ev;
  const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
  for (let i = 0; i < n; i++) one(c, h, i ? { ...input, leap: false, off: false } : input, wall, ev);
  return ev;
}
function one(c, dt, input, wall, ev) {
  c.t += dt;
  let ix = pin(input.x ?? 0, -1, 1), iy = pin(input.y ?? 0, -1, 1);
  const m = Math.hypot(ix, iy);
  if (m > 1) (ix /= m), (iy /= m);
  const on = m > 0.15;
  const to = (p) => ((c.phase = p), (c.t = 0));
  if (input.off && (c.phase === "on" || c.phase === "hang")) return to("off"), void ev.push("off");
  if (c.phase === "on") {
    const k = wall.k(c.a, c.y), here = rockAt(wall, c.a, c.y) || 0.35, G = FLOW.grip;
    c.target = c.tired ? null : leapTo(c, on ? ix : 0, on ? iy : 1, wall);
    if (input.leap && !c.tired) return leap(c, on ? ix : 0, on ? iy : 1, wall, ev);
    // the speed you ask for, and what the rock lets you have
    const st = wall.steep(c.a, c.y), hard = 1 + Math.max(0, st - 88) * 0.018, sp = (wall.pace ?? 1) * (0.62 + 0.38 * here) * (1 + FLOW.flow.bonus * c.flow) / Math.sqrt(hard);
    const pulse = 0.8 + 0.4 * Math.sin(c.gait.beat * Math.PI) ** 2; // (a pull, a reach)
    let wa = c.tired || !on ? 0 : ix * FLOW.side * sp * pulse, wy = c.tired || !on ? 0 : iy * (iy > 0 ? FLOW.up : FLOW.down) * sp * pulse;
    // blank rock ahead: slide along it, or round it when the way round is near
    const free = (da, dy) => rockAt(wall, c.a + da / k, c.y + dy) > 0 || (dy < 0 && c.y + dy - FLOW.feet <= wall.floor(c.a + da / k, c.y));
    let stuck = false;
    if (wa || wy) {
      const L = Math.hypot(wa, wy), px = (wa / L) * 0.22, py = (wy / L) * 0.22;
      const lipNear = wy > 0 ? wall.lip(c.a, c.y + FLOW.hands - 0.35, c.y + FLOW.hands + 0.3) : null;
      if (!free(px, py) && !lipNear) {
        if (wy && Math.abs(iy) > 0.3 && free(0, py)) wa = 0;
        else if (wa && Math.abs(ix) > 0.3 && free(px, 0)) wy = 0;
        else {
          // the nearest way round, up or down the way you're going (never further than a step or two)
          let way = 0;
          if (Math.abs(iy) > 0.5)
            for (let d = 0.2; d <= (wall.round ?? FLOW.round) && !way; d += 0.2) {
              const r = free(d, py) && free(d * 0.5, 0) && free(d, 0), l = free(-d, py) && free(-d * 0.5, 0) && free(-d, 0);
              // (once it's begun one way it keeps on: no dithering in the middle)
              if (r || l) way = r && l ? (Math.abs(ix) > 0.05 ? Math.sign(ix) : c.way || 1) : r ? 1 : -1;
            }
          c.way = way;
          wa = way * FLOW.side * sp * 0.8;
          wy = 0;
          stuck = !way;
        }
      }
    }
    if (stuck) {
      if (c.blocked === 0) ev.push("blank");
      c.blocked += dt;
    } else if (on) c.blocked = 0;
    const ea = wa || wy ? FLOW.accel : FLOW.brake, dva = wa - c.va, dvy = wy - c.vy, dv = Math.hypot(dva, dvy), s = dv > ea * dt ? (ea * dt) / dv : 1;
    c.va += dva * s;
    c.vy += dvy * s;
    // the edge of the rock stops you dead (never past it)
    const na = c.a + (c.va * dt) / k, ny = c.y + c.vy * dt;
    if (rockAt(wall, na, ny) || rockAt(wall, c.a, c.y) === 0) (c.a = na), (c.y = ny);
    else if (rockAt(wall, c.a, ny)) (c.y = ny), (c.va = 0);
    else if (rockAt(wall, na, c.y)) (c.a = na), (c.vy = 0);
    else c.va = c.vy = 0;
    const v = Math.hypot(c.va, c.vy);
    c.climbed += Math.max(0, c.vy) * dt;
    c.top = Math.max(c.top, c.y);
    // grip and flow
    if (v > 0.25) {
      c.grip -= G.move * dt * Math.min(1.5, v / FLOW.up / (wall.pace ?? 1)) * hard * hard * (1.75 - here) * (c.vy < -0.5 ? 0.5 : 1);
      c.flow = Math.min(1, c.flow + FLOW.flow.gain * dt);
    } else {
      c.grip = Math.min(1, c.grip + G.rest * dt * (0.45 + 0.55 * here) / hard);
      c.flow = Math.max(0, c.flow - FLOW.flow.lose * dt * (c.t > 0.35 ? 1 : 0));
    }
    if (!c.tired && c.grip <= 0) (c.grip = 0), (c.tired = true), (c.flow = 0), ev.push("tired");
    else if (c.tired && c.grip >= G.back) (c.tired = false), ev.push("fresh");
    // down onto what's under your feet
    const fl = wall.floor(c.a, c.y);
    if (c.vy < -0.05 && c.y - FLOW.feet <= fl + 0.04) return to("off"), void ev.push("floor");
    if (c.y - FLOW.feet < fl) c.y = fl + FLOW.feet;
    // a ledge's edge under your hands: over it
    const lip = c.vy > 0.05 || (on && iy > 0.3) ? wall.lip(c.a, c.y + FLOW.hands - 0.35, c.y + FLOW.hands + 0.02) : null;
    if (lip) return mantle(c, lip, ev);
    if (stepGait(c.gait, dt, c.a, c.y, c.va, c.vy, wall)) ev.push("grab");
    return;
  }
  if (c.phase === "leap") {
    const J = c.leap, e = Math.min(1, c.t / J.T);
    // (up off the rock fast, into the hold slowing)
    const s = J.short ? Math.sin(Math.PI * e) : 1 - (1 - e) ** 1.7;
    const pa = c.a, py = c.y, k = wall.k(c.a, c.y);
    c.a = lerp(J.a0, J.a1, s);
    c.y = lerp(J.y0, J.y1, s);
    c.va = ((c.a - pa) * k) / dt;
    c.vy = (c.y - py) / dt;
    if (input.leap && !J.pressed) J.pressed = J.T - c.t; // (how long before the catch you pressed)
    stepGait(c.gait, dt, c.a, c.y, c.va, c.vy, wall, { free: true });
    c.top = Math.max(c.top, c.y);
    const lip = c.vy > 0 ? wall.lip(c.a, py + FLOW.hands, c.y + FLOW.hands) : null;
    if (lip && !J.short) return mantle(c, lip, ev);
    if (e >= 1) {
      if (J.short) (c.a = J.a0), (c.y = J.y0);
      const perfect = !J.short && J.pressed != null && J.pressed <= FLOW.leap.perfect;
      c.va *= 0.3;
      c.vy *= 0.3;
      if (perfect) (c.grip = Math.min(1, c.grip + FLOW.grip.leap * FLOW.refund)), (c.flow = Math.min(1, c.flow + FLOW.flow.perfect)), c.perfects++, ev.push("perfect");
      else c.flow = J.short ? 0 : Math.min(1, c.flow + FLOW.flow.leap);
      to("on");
      c.leap = null;
      for (const l of ["rh", "lh"]) Object.assign(c.gait.L[l], placed(wall, c, l));
      ev.push("catch");
    }
    return;
  }
  if (c.phase === "fall") {
    c.vy = Math.max(-FLOW.fall.vMax * Math.sqrt(wall.g ?? 1), c.vy - FLOW.fall.g * (wall.g ?? 1) * dt);
    c.va *= 1 - dt;
    const k = wall.k(c.a, c.y);
    c.a += (c.va * dt) / k;
    c.y += c.vy * dt;
    stepGait(c.gait, dt, c.a, c.y, c.va, c.vy, wall, { free: true });
    // rock under your hands again: you take it
    if (c.t > FLOW.fall.catchAfter && rockAt(wall, c.a, c.y)) {
      c.grip = Math.max(0.05, c.grip - FLOW.grip.catch);
      c.va = c.vy = 0;
      c.top = c.y;
      to("on");
      return void ev.push("catch");
    }
    const fl = wall.floor(c.a, c.y);
    if (c.y - FLOW.feet <= fl) return (c.y = fl + FLOW.feet), to("off"), void ev.push("floor");
    if (c.y < c.top - FLOW.fall.max) (c.va = c.vy = 0), to("hang"), ev.push("caught");
    return;
  }
  if (c.phase === "hang") {
    // on the rope a moment, then a swing in to the nearest rock
    stepGait(c.gait, dt, c.a, c.y, 0, 0, wall, { free: true });
    if (c.t < FLOW.fall.hang) return;
    const best = nearRock(wall, c.a, c.y);
    if (!best) return to("off"), void ev.push("floor"); // (nothing in reach: lowered to the ground)
    (c.a = best.a), (c.y = best.y);
    c.top = c.y;
    c.gait = createGait(wall, c);
    to("on");
    ev.push("catch");
    return;
  }
  if (c.phase === "mantle") {
    const e = Math.min(1, c.t / FLOW.mantleT), s = e * e * (3 - 2 * e);
    c.y = lerp(c.mantle.y0, c.mantle.y1, s);
    c.vy = 0;
    stepGait(c.gait, dt, c.a, c.y, 0, FLOW.up, wall, { free: true });
    if (e >= 1) to("top"), ev.push("top");
  }
}
const placed = (wall, c, l) => {
  const p = placeOf(wall, c.a, c.y, l, 0, 0);
  return { a: p.a, y: p.y, fa: p.a, fy: p.y, k: 1 };
};
/** Over a ledge's edge, by itself from here. */
export function mantle(c, lip, ev) {
  c.phase = "mantle";
  c.t = 0;
  c.va = c.vy = 0;
  c.leap = null;
  c.mantle = { y0: c.y, y1: lip.y + FLOW.feet + 0.16, lip: lip.y, top: Boolean(lip.top) };
  ev.push("lip");
}
function leap(c, ix, iy, wall, ev) {
  const L = FLOW.leap, to = leapTo(c, ix, iy, wall), k = wall.k(c.a, c.y);
  c.grip = Math.max(0, c.grip - FLOW.grip.leap * (to ? 1 : 0.4));
  c.t = 0;
  c.target = null;
  if (!to) {
    // nothing there to take: a short hop that way and back on
    const m = Math.hypot(ix, iy) || 1, d = 0.28;
    c.phase = "leap";
    c.leap = { a0: c.a, y0: c.y, a1: c.a + (ix / m) * (d / k), y1: c.y + (iy / m) * d, T: 0.4, pressed: null, short: true };
    ev.push("short");
    return;
  }
  c.leaps++;
  const d = Math.hypot((to.a - c.a) * k, to.y - c.y);
  c.phase = "leap";
  c.leap = { a0: c.a, y0: c.y, a1: to.a, y1: to.y, T: pin(d / L.v, L.tMin, L.tMax) * (wall.spring ?? 1) ** 0.5, pressed: null };
  ev.push("leap");
}
/** Something knocks you off (falling rock, a gust): (va, vy) m/s, and down you go till your hands find rock again. */
export function knock(c, va = 0, vy = 1) {
  if (c.phase !== "on" && c.phase !== "leap") return false;
  Object.assign(c, { phase: "fall", t: 0, va, vy, leap: null, target: null, flow: 0, falls: c.falls + 1 });
  c.top = Math.max(c.top, c.y);
  return true;
}
/** Back onto the wall from standing (a ledge, a fall's end): the same climber, its arms as they were. */
export function regrab(c, wall, { a, y }) {
  Object.assign(c, { a, y, va: 0, vy: 0, phase: "on", t: 0, leap: null, mantle: null, target: null, blocked: 0, top: y, gait: createGait(wall, { a, y }) });
  return c;
}
/** How far off the rock a body is, m: close in on it, out from it in the air and as it goes over an edge. */
export function standOff(c) {
  if (c.phase === "leap") return 0.34 + 0.2 * Math.sin(Math.PI * Math.min(1, c.t / c.leap.T));
  if (c.phase === "fall") return Math.min(0.62, 0.34 + c.t * 1.2);
  if (c.phase === "hang") return 0.55;
  return 0.34 + 0.03 * Math.cos(c.gait.beat * TAU);
}
