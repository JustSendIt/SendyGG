// Send Sports: the engine Send Soccer and Send Hockey share (pure). Two sides of 1 to `max` a side, a ball (or a puck)
// to put in the other side's goal, keepers, kick-offs (face-offs), restarts when the ball goes out, periods, sides
// swapped each period, a sudden-death overtime and (hockey) a shootout. Possession: a ball within a player's reach
// that nobody holds is theirs (a keeper's hands reach higher in his box); a shot, a pass, a lob or a tackle sets it loose.
//
// Humans (one each, any side): A held then let go shoots (the longer, the harder: past full it goes wild), B passes
// (with the stick: to the mate that way), C lobs it over; without the ball A tackles, C slides in (hockey: body-checks),
// B switches to the mate nearest the ball; RUN sprints. An only human on a side takes the ball when an NPC mate wins it.
// Soccer's own feel (cfg.pro; the owner, 2026-12-11: "make the controls of soccor and feeling like" a console football
// game, "make passing in soccor really simple and intuitive", "a shot meter when shooting a goal"), hockey untouched:
// - Pass: a tap of B plays it to the mate with the marker (the one you face, or the stick points at), firm and to feet;
//   held, it goes into the space ahead of them (THRU does it at once). You go with the ball: the mate it's for is yours
//   now and comes to it by themself, and what you press while it's on its way is done first time (a volley, a one-two).
// - Shoot: A fills the meter over your player; let go in its green band and it's struck clean (hard, true, harder to
//   save), short of it a soft one, past it over the bar. In the air near goal it's a header.
// - Without it: A tackles, C slides, B takes the defender nearest the ball and, held, runs them at it.
// - You take your side's throw-ins, corners, free kicks and penalties: you're stood over it, the stick aims, any of the
//   buttons plays it, and after TAKE_S it's played for you.
// - Legs with weight (core.js thrust), a ball knocked on from touch to touch (further the faster you run, and anyone's
//   who gets a foot to it), balls into space, runs on to them, headers.
// NPCs think every `react` s at their level: carry, pass, shoot, chase, mark, keep.
import { A, B, C, SWITCH, THRU, aimLaunch, athlete, ball, ballStep, clamp, face, goalOdds, goalRates, intercept, len, levelOf, lobTo, moveAthlete, nearest, powerOf, r2, readInput, roster, seek, separate, shown, wrapPi } from "../core.js";
import { mulberry } from "../../../helpers.js";
import { size as speedOf, toward } from "./hand.js";

/** The rest of a goal sport's rules: `cfg` (soccer.js, hockey.js). */
// A team's game plan (the call card at kick-off and at the break; game/meta/sports.mjs sends each side its own): the
// shape (soccer: how many at the back, in midfield, up front) and the style (how high it plays, how many press, how
// often it passes, goes long or shoots). Hockey calls its style its lines.
const SHAPES = {
  balanced: { name: "Balanced", share: [0.4, 0.35], tip: "Even lines: about as many in midfield as at the back" },
  attack: { name: "Attacking", share: [0.36, 0.28], tip: "More up front: more shots, and more space behind you" },
  defend: { name: "Defensive", share: [0.5, 0.38], tip: "More at the back, one up front: hard to break down" },
};
const STYLES = {
  soccer: {
    balanced: { name: "Balanced", tip: "Play it as it comes" },
    press: { name: "High press", tip: "Win it back high up the pitch: two or three chase, the line steps up", push: [0.05, 0.14], chase: 1 },
    possession: { name: "Possession", tip: "Pass, pass, pass: keep the ball and wait for the gap", pass: 2.2, long: 0.4, shoot: 0.75 },
    counter: { name: "Counter-attack", tip: "Sit deep, then go long and fast the moment you win it", push: [0.12, -0.16], long: 3, shoot: 1.2 },
    park: { name: "Park the bus", tip: "Everyone behind the ball: protect the lead", push: [-0.14, -0.22], long: 2, shoot: 0.7 },
  },
  hockey: {
    balanced: { name: "Balanced lines", tip: "Even lines: skate both ways" },
    scoring: { name: "Scoring line", tip: "Your snipers out: push up and shoot more", push: [0.15, 0.02], shoot: 1.6 },
    checking: { name: "Checking line", tip: "Hit them off the puck: one more forechecks, checks come sooner", push: [0.02, 0.12], chase: 1, hit: 1.8 },
    defensive: { name: "Defensive line", tip: "Stay home and block shots: protect the lead", push: [-0.12, -0.16], shoot: 0.8 },
  },
};
/** Soccer's meter: how full it is after A has been held `s` seconds (past 1 it's overcooked), and its green band [middle, half] from `d` m out. */
export const CHARGE_S = 0.8, HOLD_S = 0.24, TAKE_S = 5;
export const gaugeOf = (s) => clamp(s / CHARGE_S, 0, 1.3);
export const sweetSpot = (d) => [clamp(0.6 + d * 0.009, 0.62, 0.86), clamp(0.12 - d * 0.002, 0.055, 0.1)];
const PLAN_S = 9; // s: the kick-off (and the break) wait while a team with a human in it picks its game plan

export function goalGame(cfg) {
  const field = cfg.field, pro = Boolean(cfg.pro);
  const goalsOf = (S) => (typeof cfg.goals === "function" ? cfg.goals(S.size) : cfg.goals);
  const styles = STYLES[cfg.id] ?? STYLES.soccer;
  const styleOf = (S, side) => styles[S.tac?.[side]?.style] ?? {};

  function formation(size, keeper, shape = "balanced") {
    const m = keeper ? size - 1 : size, spots = [], [dk, mk] = SHAPES[shape]?.share ?? SHAPES.balanced.share;
    if (keeper) spots.push({ role: "gk", fx: 0, fz: 0.02 });
    const def = m >= 3 ? Math.round(m * dk) : m === 2 ? 1 : 0, mid = m >= 4 ? Math.max(0, Math.min(Math.round(m * mk), m - def - 1)) : 0, fwd = m - def - mid; // (always one up front)
    const row = (n, fz, role) => {
      for (let k = 0; k < n; k++) spots.push({ role, fx: ((k + 0.5) / n - 0.5) * 0.8, fz });
    };
    row(def, 0.34, "def");
    row(mid, 0.62, "mid");
    row(fwd, 0.86, "fwd");
    return spots;
  }

  function create({ size = cfg.sizes[1], level = "pro", sides = [[], []], seed = 1, rnd = null } = {}) {
    size = clamp(size | 0, cfg.sizes[0], cfg.sizes[1]);
    // a one-a-side duel still has a keeper in each goal (an NPC's)
    const n = size + (size < cfg.keeperFrom && cfg.duelKeeper ? 1 : 0), keeper = n >= cfg.keeperFrom;
    const F = field(size), lvl = levelOf(level), places = roster(sides, n, level);
    const spots = formation(n, keeper);
    const S = {
      sport: cfg.id, size, level, F, seed, rnd: rnd ?? mulberry(seed), t: 0, period: 1, clock: cfg.periodS, ph: "kick", timer: 1.6, score: [0, 0],
      ath: [], humans: [], ball: ball(0, cfg.ball.r, 0), own: -1, last: -1, lastSide: -1, kickSide: 0, restart: null, shoot: null, events: [], over: false, winner: -1,
      tac: [0, 1].map(() => ({ shape: "balanced", style: "balanced" })), plan: false, ready: [false, false], n: 0, keeper: false,
    };
    for (let s = 0; s < 2; s++)
      for (let i = 0; i < n; i++) {
        const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
        a.spot = spots[i];
        a.role = spots[i].role;
        S.ath.push(a);
        if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
      }
    S.n = n;
    S.keeper = keeper;
    // a team with a human in it picks its game plan before the kick-off
    if (S.humans.length) (S.plan = true), (S.timer = PLAN_S);
    // a human never plays in goal while an outfield place is free (the NPC keeper keeps it)
    for (const h of S.humans) {
      const a = S.ath[h.ath];
      if (a.role === "gk") {
        const mate = S.ath.find((b) => b.side === a.side && b.role !== "gk" && !b.human);
        if (mate) swapPlace(a, mate), (h.ath = mate.i);
      }
    }
    lineUp(S);
    return wake(S);
  }
  /** What a match needs besides its numbers: one taken up again after a restart is woken with it (meta/sports.mjs). */
  function wake(S) {
    S.restartAt = restart;
    return S;
  }
  /** A side's places for its shape (the keeper stays the keeper). */
  function respot(S, side) {
    const spots = formation(S.n, S.keeper, S.tac[side].shape);
    S.ath.filter((a) => a.side === side).forEach((a, k) => ((a.spot = spots[k]), (a.role = spots[k].role), (a.plan = null)));
  }
  function swapPlace(a, b) {
    for (const k of ["human", "key", "name", "lvl"]) [a[k], b[k]] = [b[k], a[k]];
  }
  const dirOf = (S, side) => (side === 0 ? 1 : -1) * (S.period % 2 === 1 ? 1 : -1); // side 0 attacks +z in odd periods
  const goalZ = (S, side) => dirOf(S, side) * S.F.goalZ; // the goal `side` attacks

  function spotOf(S, a, shift) {
    const d = dirOf(S, a.side), half = S.F.L / 2;
    const fz = clamp(a.spot.fz + shift, a.role === "gk" ? 0.01 : 0.08, a.role === "gk" ? 0.12 : 1.45);
    return [a.spot.fx * S.F.W, d * (-half + fz * half)];
  }
  function lineUp(S) {
    for (const a of S.ath) {
      const [x, z] = spotOf(S, a, -0.05);
      a.x = x;
      a.z = Math.sign(z) === dirOf(S, a.side) ? 0 : z; // nobody starts in the other half
      if (a.side !== S.kickSide && len(a.x, a.z) < cfg.circle) a.z = -dirOf(S, a.side) * (Math.sqrt(Math.max(0, cfg.circle ** 2 - a.x * a.x)) + 0.5); // outside the centre circle
      a.vx = a.vz = 0;
      a.ry = dirOf(S, a.side) > 0 ? 0 : Math.PI;
      a.cool = a.act = 0;
      a.plan = null;
    }
    const kicker = S.ath.filter((a) => a.side === S.kickSide && a.role !== "gk").sort((p, q) => len(p.x, p.z) - len(q.x, q.z))[0];
    if (kicker) (kicker.x = 0), (kicker.z = -dirOf(S, S.kickSide) * 0.8);
    Object.assign(S.ball, { x: 0, y: cfg.ball.r, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 });
    S.own = -1;
  }
  const half = (S) => S.F.L / 2;

  // --- the ball ---------------------------------------------------------------------------------------------------
  function take(S, a) {
    if (S.own === a.i) return;
    // offside (soccer, seven a side and up): a mate who was past the second-last defender when the pass was played
    // gives the other side a free kick where he took it
    const os = S.offside;
    S.offside = null;
    S.ice = null;
    if (os && os.side === a.side && os.flagged.includes(a.i) && S.ph === "play") {
      S.events.push({ e: "offside", by: a.i, side: a.side });
      return void restart(S, "offside", 1 - a.side, a.x, a.z);
    }
    S.own = a.i;
    S.last = a.i;
    const won = S.lastSide !== a.side;
    S.lastSide = a.side;
    S.shoot = null;
    if (won) {
      S.events.push({ e: "won", side: a.side, by: a.i });
      // an only human on the side takes over the mate who won it
      const hs = S.humans.filter((h) => h.side === a.side);
      if (hs.length === 1 && !hs[0].hv && !a.human && a.role !== "gk") hs[0].ath = a.i; // (by hand you stay who you are)
      if (pro) onTurnover(S, a);
    }
    if (pro) {
      (a.st = 0.5), (a.bry = null);
      const hs = S.humans.filter((h) => h.side === a.side);
      if (hs.length === 1 && !hs[0].hv && a.role !== "gk" && hs[0].ath !== a.i) hs[0].ath = a.i; // (a mate's pass that went to another: you're them)
      for (const h of S.humans) if (h.ath !== a.i) (h.catch = 0), (h.buf = null);
    }
  }
  function loose(S, a, vx, vy, vz, cool = 0.35) {
    S.own = -1;
    Object.assign(S.ball, { vx, vy, vz });
    if (a) (a.cool = cool), (S.last = a.i), (S.lastSide = a.side);
  }
  function shoot(S, a, power, aimX, lift) {
    const gz = goalZ(S, a.side), F = S.F, lv = a.lvl;
    const speed = cfg.shot[0] + (cfg.shot[1] - cfg.shot[0]) * clamp(power + (S.rnd() - 0.5) * lv.power, 0, 1.15);
    const tx = clamp(aimX, -F.goalW, F.goalW) + (S.rnd() - 0.5) * lv.aim * 2 * Math.abs(gz - a.z);
    const dx = tx - S.ball.x, dz = gz - S.ball.z, d = len(dx, dz) || 1;
    const vy = cfg.lift(power, d, lift) + (S.rnd() - 0.5) * lv.aim * 4;
    loose(S, a, (dx / d) * speed, vy, (dz / d) * speed, 0.4);
    S.ball.spin = cfg.curl ? (S.rnd() - 0.5) * lv.aim * 8 : 0;
    S.shoot = { side: a.side, by: a.i, at: S.t };
    if (cfg.icing) S.ice = { side: a.side, from: S.ball.z * dirOf(S, a.side) };
    a.act = 0.35;
    a.anim = 2;
    S.events.push({ e: "shot", by: a.i, power: r2(power) });
  }
  function pass(S, a, to, lob = false) {
    const d = len(to.x - a.x, to.z - a.z), lead = clamp(d / 14, 0.2, 1.4);
    const tx = to.x + to.vx * lead, tz = to.z + to.vz * lead, dd = len(tx - S.ball.x, tz - S.ball.z) || 1;
    if (lob && cfg.lob) {
      const t = clamp(dd / 13, 0.7, 2.2), [vx, vy, vz] = lobTo(S.ball.x, S.ball.y, S.ball.z, tx, cfg.ball.r, tz, t, cfg.ball.g);
      loose(S, a, vx, vy, vz, 0.3);
    } else {
      const sp = clamp(cfg.pass[0] + dd * cfg.pass[2], cfg.pass[0], cfg.pass[1]) * (1 + (S.rnd() - 0.5) * a.lvl.power);
      const ang = Math.atan2(tx - S.ball.x, tz - S.ball.z) + (S.rnd() - 0.5) * a.lvl.aim;
      loose(S, a, Math.sin(ang) * sp, 0, Math.cos(ang) * sp, 0.3);
    }
    a.act = 0.25;
    a.anim = 2;
    if (cfg.offside && S.size >= cfg.offside) S.offside = { side: a.side, flagged: offsideSet(S, a) };
    if (cfg.icing) S.ice = { side: a.side, from: S.ball.z * dirOf(S, a.side) };
    S.events.push({ e: "pass", by: a.i, to: to.i });
    if (pro) goWith(S, a, to);
  }
  /** Who of a's side stands offside as a plays the ball: in the other half, past the ball and the second-last opponent. */
  function offsideSet(S, a) {
    const d = dirOf(S, a.side), opp = S.ath.filter((o) => o.side !== a.side).map((o) => o.z * d).sort((p, q) => q - p);
    const line = Math.max(opp[1] ?? opp[0] ?? 0, S.ball.z * d, 0);
    return S.ath.filter((b) => b.side === a.side && b !== a && b.z * d > line + 0.2).map((b) => b.i);
  }
  /** How far up the field an attacker of `side` may stand and be onside (soccer's line, hockey's blue line), or Infinity. */
  function onsideLine(S, side) {
    const d = dirOf(S, side), bz = S.ball.z * d;
    if (cfg.offside && S.size >= cfg.offside) {
      const opp = S.ath.filter((o) => o.side !== side).map((o) => o.z * d).sort((p, q) => q - p);
      return Math.max(opp[1] ?? opp[0] ?? 0, bz, 0) - 0.4;
    }
    if (cfg.blueLine && bz < cfg.blueLine) return cfg.blueLine - 0.6;
    return Infinity;
  }
  /** The mate a pass from `a` toward (dx, dz) (or the best one, with no direction) should go to. */
  function mateFor(S, a, dx, dz, smart = 1, keep = -1) {
    const mates = S.ath.filter((b) => b.side === a.side && b !== a);
    if (!mates.length) return null;
    const m = len(dx, dz), d = dirOf(S, a.side), off = pro && S.size >= cfg.offside && S.ph === "play" ? offsideSet(S, a) : null;
    const scored = mates.map((b) => {
      const ox = b.x - a.x, oz = b.z - a.z, dist = len(ox, oz) || 1;
      let s = (oz * d) * 0.5 - Math.max(0, dist - 28) * 0.8;
      if (pro && (b.i === keep || dist < 3)) s += b.i === keep ? 4 : -8; // (the mate marked stays marked when it's close)
      if (m > 0.3) s = ((ox * dx + oz * dz) / (dist * m)) * 30 - dist * 0.15 + (b.i === keep ? 4 : 0);
      if (pro && off?.includes(b.i)) s -= 10; // (offside: somebody else)
      // a lane an opponent stands in is a worse pass
      for (const o of S.ath)
        if (o.side !== a.side) {
          const t = clamp(((o.x - a.x) * ox + (o.z - a.z) * oz) / (dist * dist), 0, 1), px = a.x + ox * t - o.x, pz = a.z + oz * t - o.z;
          if (len(px, pz) < 2.2) s -= 12;
        }
      return { b, s };
    });
    scored.sort((p, q) => q.s - p.s);
    return scored[smart >= 0.7 || scored.length < 2 ? 0 : Math.floor(S.rnd() * Math.min(3, scored.length))].b;
  }
  function tackle(S, a, slide) {
    const o = S.own >= 0 ? S.ath[S.own] : null;
    a.act = slide ? 0.9 : 0.35;
    a.anim = 3;
    a.cool = slide ? 0.9 : 0.4;
    if (slide) (a.vx += Math.sin(a.ry) * 5), (a.vz += Math.cos(a.ry) * 5);
    if (!o || o.side === a.side) return;
    const d = len(o.x - a.x, o.z - a.z), reach = slide ? cfg.reach * 3.2 : cfg.reach * 2.2;
    if (d > reach) return;
    const skill = (a.human ? (pro ? 0.5 : 0.62) : 0.3 + 0.45 * a.lvl.smart) * (cfg.check ? 0.7 : 1), dodge = o.human ? 0.12 : 0.22 * o.lvl.smart;
    if (S.rnd() < skill - dodge) {
      const ang = Math.atan2(o.x - a.x, o.z - a.z) + (S.rnd() - 0.5) * 1.4;
      loose(S, o, Math.sin(ang) * 4, cfg.lob ? 1.2 : 0, Math.cos(ang) * 4, 0.7);
      S.lastSide = a.side;
      S.last = a.i;
      if (cfg.check && !slide) (o.vx += Math.sin(a.ry) * 4), (o.vz += Math.cos(a.ry) * 4), (o.act = 0.6), (o.anim = 6);
      S.events.push({ e: cfg.check ? "check" : "tackle", by: a.i, on: o.i });
    } else if (cfg.fouls && d < reach * 0.85) {
      // a tackle that misses the ball takes the man: from behind, or a slide, most often
      const behind = Math.sin(o.ry) * (a.x - o.x) + Math.cos(o.ry) * (a.z - o.z) < -0.3 * d;
      if (S.rnd() < (slide ? 0.12 : 0.01) + (behind ? 0.08 : 0) - (a.human ? 0 : a.lvl.smart * 0.03)) foul(S, a, o);
    }
  }
  /** A foul on `o`: a free kick where it happened, a penalty inside the box it attacks. */
  function foul(S, a, o) {
    S.events.push({ e: "foul", by: a.i, on: o.i });
    const d = dirOf(S, o.side), gz = goalZ(S, o.side), box = S.F.box ?? [cfg.boxW, cfg.boxDepth], deep = (gz - o.z) * d;
    if (Math.abs(o.x) < box[0] / 2 && deep >= 0 && deep < box[1]) return restart(S, "penalty", o.side, 0, gz - d * (S.F.goalZ > 40 ? 11 : 8));
    return restart(S, "free", o.side, o.x, o.z);
  }
  /** The posts and the crossbar: round bars the ball comes back off (swept along the step: a hard shot moves 0.7 m a tick). */
  function frame(S, b, was) {
    const F = S.F, R = (cfg.postR ?? 0.06) + cfg.ball.r;
    const hit = (nx, ny, nz, at) => {
      const vn = b.vx * nx + b.vy * ny + b.vz * nz;
      if (vn >= 0) return;
      // back to where it met the bar, a little off it, and its speed into the bar turned round (some of it lost)
      (b.x = at[0] + nx * 0.01), (b.y = at[1] + ny * 0.01), (b.z = at[2] + nz * 0.01);
      (b.vx -= 1.6 * vn * nx), (b.vy -= 1.6 * vn * ny), (b.vz -= 1.6 * vn * nz);
      S.events.push({ e: "post" });
    };
    // the first touch along the step of a circle of radius R round (cu, cv), in the plane (u, v): [t, nu, nv] or null
    const sweep = (u0, v0, u1, v1, cu, cv) => {
      const fu = u0 - cu, fv = v0 - cv, su = u1 - u0, sv = v1 - v0, a = su * su + sv * sv, c = fu * fu + fv * fv - R * R;
      if (c < 0) {
        const d = Math.hypot(fu, fv) || 1;
        return [0, fu / d, fv / d];
      }
      if (a < 1e-12) return null;
      const bb = 2 * (fu * su + fv * sv), disc = bb * bb - 4 * a * c;
      if (disc < 0) return null;
      const t = (-bb - Math.sqrt(disc)) / (2 * a);
      return t >= 0 && t <= 1 ? [t, (fu + su * t) / R, (fv + sv * t) / R] : null;
    };
    for (const gz of [F.goalZ, -F.goalZ]) {
      if (Math.min(Math.abs(b.z - gz), Math.abs(was.z - gz)) > 1.2 && (b.z - gz) * (was.z - gz) > 0) continue;
      for (const px of [-F.goalW / 2, F.goalW / 2]) {
        const c = sweep(was.x, was.z, b.x, b.z, px, gz);
        if (c && was.y + (b.y - was.y) * c[0] < F.goalH + cfg.ball.r) return hit(c[1], 0, c[2], [px + c[1] * R, was.y + (b.y - was.y) * c[0], gz + c[2] * R]);
      }
      // the crossbar: a level bar at (y goalH, z gz) between the posts
      const c = sweep(was.y, was.z, b.y, b.z, F.goalH, gz);
      if (c && Math.abs(was.x + (b.x - was.x) * c[0]) < F.goalW / 2) return hit(0, c[1], c[2], [was.x + (b.x - was.x) * c[0], F.goalH + c[1] * R, gz + c[2] * R]);
    }
  }

  // --- soccer's own play (cfg.pro) ------------------------------------------------------------------------------------
  /** You go with the ball: the mate it's played to is yours now, and comes to it by themself till it's theirs (catch). */
  function goWith(S, a, to) {
    const hs = S.humans.filter((h) => h.side === a.side), h = hs.find((x) => x.ath === a.i) ?? (hs.length === 1 ? hs[0] : null);
    if (!h || h.hv || to.role === "gk" || hs.some((x) => x !== h && x.ath === to.i)) return;
    (h.ath = to.i), (h.catch = 3), (h.buf = null), (h.steer = null);
  }
  /** The other side has it: an only person there is the defender best placed, if theirs is well out of it. */
  function onTurnover(S, a) {
    const hs = S.humans.filter((h) => h.side !== a.side);
    if (hs.length !== 1 || hs[0].hv) return;
    const d = dirOf(S, a.side), far = (o) => len(o.x - a.x, o.z - a.z) + ((o.z - a.z) * d < -1 ? 6 : 0); // (goal-side of them is worth six metres)
    const best = S.ath.filter((o) => o.side !== a.side && o.role !== "gk").sort((p, q) => far(p) - far(q))[0];
    if (best && far(S.ath[hs[0].ath]) > far(best) + 5) (hs[0].ath = best.i), S.events.push({ e: "switch", to: best.i });
  }
  /** A ball into the space ahead of `to`, weighted so they run on to it. */
  function through(S, a, to) {
    const d = dirOf(S, a.side), fwd = clamp(len(to.x - a.x, to.z - a.z) * 0.35, 5, 10);
    const tx = clamp(to.x * 0.94 + to.vx * 0.5, -S.F.W / 2 + 2, S.F.W / 2 - 2), tz = clamp(to.z + to.vz * 0.5 + d * fwd, -half(S) + 3, half(S) - 3);
    const dd = len(tx - S.ball.x, tz - S.ball.z) || 1, T = clamp(len(tx - to.x, tz - to.z) / 6.6 + 0.15, 0.6, 2.4);
    const sp = clamp((dd / T) * 1.22, 10, 25) * (1 + (S.rnd() - 0.5) * a.lvl.power), ang = Math.atan2(tx - S.ball.x, tz - S.ball.z) + (S.rnd() - 0.5) * a.lvl.aim;
    loose(S, a, Math.sin(ang) * sp, 0, Math.cos(ang) * sp, 0.3);
    (a.act = 0.25), (a.anim = 2);
    if (cfg.offside && S.size >= cfg.offside) S.offside = { side: a.side, flagged: offsideSet(S, a) };
    (to.dash = [tx, tz]), (to.dashT = T + 0.6);
    S.events.push({ e: "pass", by: a.i, to: to.i, through: true });
    goWith(S, a, to);
  }
  const goalDist = (S, a) => len(a.x, goalZ(S, a.side) - a.z);
  /** A person's shot: the meter at `g` (1: full), at the corner the stick picks. In the green band it's struck clean. */
  function strike(S, a, g, sx, head = false) {
    const F = S.F, gz = goalZ(S, a.side), dist = goalDist(S, a), [mid, band] = sweetSpot(dist), err = g - mid, perfect = !head && Math.abs(err) <= band, over = err > band;
    const gk = S.ath.find((k) => k.side !== a.side && k.role === "gk"), side = Math.abs(sx) > 0.25 ? Math.sign(sx) : gk && Math.abs(gk.x) > 0.15 ? -Math.sign(gk.x) : S.rnd() < 0.5 ? -1 : 1;
    const wide = perfect ? 0.06 : head ? 0.5 : over ? 0.5 + (err - band) * 5 : 0.4;
    const tx = side * F.goalW * (perfect ? 0.26 + S.rnd() * 0.15 : 0.3) + (S.rnd() - 0.5) * wide * (1 + dist * 0.06);
    const ty = perfect ? F.goalH * (0.35 + S.rnd() * 0.45) : over ? F.goalH * (0.85 + (err - band) * 3.2 + S.rnd() * 0.25) : 0.25 + F.goalH * 0.3 * S.rnd();
    const speed = head ? 15 : perfect ? 30 : over ? 29 : 13 + 14 * clamp(g, 0, 1), T = (len(tx - S.ball.x, gz - S.ball.z) || 1) / speed;
    const v = aimLaunch(S.ball, tx, ty, gz, T, cfg.ball);
    loose(S, a, v[0], v[1], v[2], 0.4);
    S.ball.spin = 0;
    S.shoot = { side: a.side, by: a.i, at: S.t, ...(perfect ? { perfect: true } : {}) };
    (a.act = 0.4), (a.anim = 2);
    a.ry = Math.atan2(tx - a.x, gz - a.z);
    S.events.push({ e: "shot", by: a.i, power: r2(g), ...(perfect ? { perfect: true } : over ? { over: true } : {}), ...(head ? { head: true } : {}) });
  }
  /** One of your presses, with the ball (or first time, as it comes to you). */
  function play(S, h, a, what, inp, g = 0.6) {
    const face = len(inp.x, inp.z) > 0.3 ? [inp.x, inp.z] : [Math.sin(a.ry), Math.cos(a.ry)];
    const to = what === "shoot" ? null : S.ath[h.target] ?? mateFor(S, a, face[0], face[1]);
    h.gauge = 0;
    if (what === "shoot") return strike(S, a, g, inp.x);
    if (!to) return;
    a.ry = Math.atan2(to.x - a.x, to.z - a.z);
    if (what === "through" && to.role !== "gk") through(S, a, to);
    else pass(S, a, to, what === "lob");
  }
  /** Your presses this tick as plays: "pass" | "through" | "lob" | "shoot" (with its meter), or null. `h.on` holds what was pressed for the ball, so a held tackle or chase never turns into a pass the moment you win it. */
  function wants(h, inp) {
    h.on = (h.on | (inp.down & (A | B))) & (inp.k | inp.up);
    const b = h.on & B, a = h.on & A, up = inp.up & h.on;
    if (inp.down & THRU) return "through";
    if (inp.down & C) return "lob";
    if (up & B || (b && h.hold[B] >= HOLD_S)) return (h.on &= ~B), up & B && inp.held[B] < HOLD_S ? "pass" : "through";
    if (up & A) return (h.on &= ~A), (h.shotG = gaugeOf(inp.held[A])), "shoot";
    h.gauge = a && inp.k & A ? gaugeOf(h.hold[A]) : 0;
    return null;
  }
  function proStep(S, h, a, inp, dt) {
    h.gauge = 0;
    h.target = -1;
    if (S.ph === "dead") return S.restart?.taker === a.i ? taking(S, h, a, inp, dt) : undefined;
    const b = S.ball, push = len(inp.x, inp.z);
    if (S.own === a.i) {
      const face = push > 0.3 ? [inp.x, inp.z] : [Math.sin(a.ry), Math.cos(a.ry)];
      h.target = h.mark = mateFor(S, a, face[0], face[1], 1, h.mark)?.i ?? -1;
      h.catch = 0;
      const first = h.buf, what = first ?? wants(h, inp);
      h.buf = null;
      if (what) return play(S, h, a, what, inp, h.shotG);
      if (h.gauge > 0) a.run = false; // (winding up: no sprint)
      return;
    }
    const mine = S.own >= 0 && S.ath[S.own].side === a.side, d = len(b.x - a.x, b.z - a.z);
    if (h.catch > 0 && S.own < 0) {
      // on its way to you: you go to meet it, unless you steer away from where you were steering when it was played
      h.catch -= dt;
      h.steer ??= [inp.x, inp.z];
      const same = push < 0.3 || (inp.x * h.steer[0] + inp.z * h.steer[1]) / (push * (len(...h.steer) || 1)) > 0.5;
      if (!same && d > 4) h.catch = 0;
      else {
        const it = a.dashT > 0 && len(a.dash[0] - a.x, a.dash[1] - a.z) > 1 && len(b.vx, b.vz) > 5 ? { x: a.dash[0], z: a.dash[1] } : b.y > 1.2 ? landingOf(b) : intercept(a, b, cfg.spec.run);
        a.wish = seek(a, it.x, it.z, 0.6);
        a.run = true;
      }
    } else h.catch = 0;
    if (S.own < 0 && (h.catch > 0 || d < 4.5)) {
      const what = wants(h, inp);
      if (what) (h.buf = what), (h.bufT = 1.1);
      if (h.buf && (h.bufT -= dt) <= 0) h.buf = null;
      return;
    }
    h.on = 0;
    h.buf = null;
    if (mine) {
      if (inp.down & B) S.ath[S.own].call = a.i;
      return;
    }
    if (inp.down & A && a.cool <= 0) return tackle(S, a, false);
    if (inp.down & C && a.cool <= 0) return tackle(S, a, true);
    if (inp.down & (B | SWITCH)) {
      // the defender nearest the ball; already them: the next one
      const taken = new Set(S.humans.map((x) => x.ath)), at = S.own >= 0 ? S.ath[S.own] : b;
      const list = S.ath.filter((o) => o.side === a.side && o.role !== "gk" && !taken.has(o.i)).sort((p, q) => len(p.x - at.x, p.z - at.z) - len(q.x - at.x, q.z - at.z));
      const near = list[0];
      if (near && (inp.down & SWITCH || len(near.x - at.x, near.z - at.z) < len(a.x - at.x, a.z - at.z) - 1)) (h.ath = near.i), S.events.push({ e: "switch", to: near.i });
      return;
    }
    if (inp.k & B && h.hold[B] >= HOLD_S && push < 0.3) {
      // B held: run at the ball, goal-side of whoever has it
      const o = S.own >= 0 ? S.ath[S.own] : null, it = o ? { x: o.x + o.vx * 0.25, z: o.z + o.vz * 0.25 - dirOf(S, a.side) * 0.7 } : intercept(a, b, cfg.spec.run);
      a.wish = seek(a, it.x, it.z, 0.5);
      a.run = len(it.x - a.x, it.z - a.z) > 2;
    }
  }
  /** Where a ball in the air comes down to a foot. */
  function landingOf(b) {
    const t = (b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * cfg.ball.g * Math.max(0, b.y - 0.4)))) / cfg.ball.g;
    return { x: b.x + b.vx * t * 0.97, z: b.z + b.vz * t * 0.97 };
  }
  /** Your restart: you're at it, the stick aims, a button plays it; after TAKE_S it's played for you. */
  function taking(S, h, a, inp, dt) {
    const r = S.restart, d = dirOf(S, a.side);
    a.run = true;
    if (!r.held) {
      a.wish = seek(a, r.x, r.z, 0.8);
      if (len(a.x - r.x, a.z - r.z) > 0.9 && S.timer > 0) return;
      (r.held = true), (r.t = 0), (h.on = 0);
      a.ry = r.kind === "corner" ? Math.atan2(-r.x, goalZ(S, a.side) - d * 9 - r.z) : r.kind === "throw" ? Math.atan2(-Math.sign(r.x), d * 0.6) : Math.atan2(-r.x, goalZ(S, a.side) - r.z);
    }
    r.t += dt;
    a.wish = [0, 0];
    const push = len(inp.x, inp.z) > 0.3;
    if (push) a.ry += clamp(wrapPi(Math.atan2(inp.x, inp.z) - a.ry), -5 * dt, 5 * dt);
    (a.x = r.x - Math.sin(a.ry) * 0.6), (a.z = r.z - Math.cos(a.ry) * 0.6), (a.vx = a.vz = 0);
    const pen = r.kind === "penalty", reachable = pen || (r.kind === "free" && goalDist(S, a) < 32);
    h.target = h.mark = pen ? -1 : mateFor(S, a, Math.sin(a.ry), Math.cos(a.ry), 1, h.mark)?.i ?? -1;
    let what = wants(h, inp), g = h.shotG;
    if (!what && r.t > TAKE_S) (what = pen ? "shoot" : r.kind === "corner" ? "lob" : "pass"), (g = sweetSpot(goalDist(S, a))[0] - 0.1);
    if (!what) return;
    if (pen) what = "shoot";
    else if (what === "shoot" && !reachable) what = r.kind === "corner" ? "lob" : "pass";
    take(S, a);
    if (S.own !== a.i) return;
    S.ph = "play";
    S.restart = null;
    Object.assign(S.ball, { x: r.x, y: r.kind === "throw" ? 1.9 : cfg.ball.r, z: r.z });
    play(S, h, a, what, inp, g);
  }
  /** The ball at a running player's feet: knocked on and run on to, further the faster they go; anyone near it has it. */
  function touches(S, o, dt) {
    const sp = len(o.vx, o.vz), run = Math.min(1, sp / cfg.spec.run), b = S.ball;
    o.bry = o.bry == null ? o.ry : o.bry + wrapPi(o.ry - o.bry) * Math.min(1, 10 * dt);
    o.st = ((o.st ?? 0) + dt * (1.5 + 0.9 * run)) % 1;
    const gap = (cfg.feet ?? cfg.reach * 0.72) + (0.12 + 1.15 * run ** 3) * 4 * o.st * (1 - o.st);
    Object.assign(b, { x: o.x + Math.sin(o.bry) * gap, y: cfg.ball.r, z: o.z + Math.cos(o.bry) * gap, vx: o.vx, vy: 0, vz: o.vz, spin: 0 });
    if (gap < 1.05) return;
    const thief = nearest(S.ath, b.x, b.z, (p) => p.side !== o.side && p.cool <= 0 && p.role !== "gk");
    if (thief && len(thief.x - b.x, thief.z - b.z) < 0.6) take(S, thief), S.events.push({ e: "tackle", by: thief.i, on: o.i });
  }
  /** A ball in the air by someone's head: at goal from near it, clear from their own box, on to a mate. */
  function header(S, a, b) {
    if (S.humans.some((h) => h.hv && h.ath === a.i)) return false; // (your own head does it: byHand)
    if (b.y < 1.15 || b.y > 2.45 || a.role === "gk" || a.cool > 0 || len(b.x - a.x, b.z - a.z) > 0.95) return false;
    const h = S.humans.find((x) => x.ath === a.i), d = dirOf(S, a.side), dg = goalDist(S, a), own = len(a.x, a.z + goalZ(S, a.side));
    if (h) {
      if (!h.buf && !(h.gauge > 0)) return false;
      const what = h.buf ?? "shoot";
      h.buf = null;
      if (what === "shoot" && dg < 20) strike(S, a, 0.7, h.stickX ?? 0, true);
      else play(S, h, a, what === "shoot" ? "pass" : what, { x: 0, z: 0 });
      a.cool = 0.5;
      return true;
    }
    a.cool = 0.6; // (one go at it)
    if (dg < 14 && S.rnd() < 0.35 + 0.35 * a.lvl.smart) return strike(S, a, 0.7, 0, true), true;
    if (own < 18 && S.lastSide !== a.side && S.rnd() < 0.75) {
      const ang = Math.atan2(a.x * 0.4 + (S.rnd() - 0.5) * 10, d * 12);
      loose(S, a, Math.sin(ang) * 13, 5, Math.cos(ang) * 13, 0.5);
      (a.act = 0.35), (a.anim = 2);
      S.events.push({ e: "clear", by: a.i });
      return true;
    }
    return false;
  }
  /** Where an NPC stands for a restart: in the box for a corner, clear of a penalty, off a free kick. */
  function setPiece(S, a, r) {
    const ours = r.side === a.side, d = dirOf(S, r.side), gz = goalZ(S, r.side), box = S.F.box;
    if (r.kind === "corner" && a.role !== "gk" && (a.role !== "def" || !ours)) {
      const k = a.i % 5, x = -Math.sign(r.x) * (-3 + k * 2.2) * (S.F.goalW / 7.32), z = gz - d * (4.5 + (k % 3) * 2.6);
      return ours ? [x, z] : [x * 0.96, z + d * 1.2];
    }
    const [x, z] = support(S, a, ours ? 0.25 : -0.1);
    if (r.kind === "penalty") return [x, gz - d * Math.max((gz - z) * d, box[1] + 1.5)];
    const off = ours ? 2 : r.kind === "throw" ? 2.5 : 7, dx = x - r.x, dz = z - r.z, n = len(dx, dz) || 1;
    return n < off ? [r.x + (dx / n) * off, r.z + (dz / n) * off] : [x, z];
  }

  // --- by hand (VR: sports/hands.js) --------------------------------------------------------------------------------
  /** The goal somebody attacks, their side's way being `d` (dirOf), on a field `F`: what offStroke aims at. */
  const mouth = (F, d) => ({ z: d * F.goalZ, w: F.goalW, h: F.goalH });
  /**
   * The ball at `b` struck by your stick's blade, or by a leg that swings as your arm does, going `v`: hard and at the
   * goal `g` (mouth) it's a shot, as fast as the swing, as high as it rises, where on the line it points (a third of what's
   * wide of the post stays wide); else it's a pass to the mate ({ x, z, vx, vz }) it points at, through the air when it's swung up;
   * else it just goes that way. { v, to, shot, lob }.
   */
  function offStroke(b, v, mates, g) {
    const H = cfg.hand, at = { x: b[0], y: b[1], z: b[2] }, s = speedOf(v), flat = Math.hypot(v[0], v[2]) || 1e-6, rise = Math.atan2(v[1], flat);
    const gz = g.z - b[2], onto = v[2] * gz > 0 ? b[0] + (v[0] / v[2]) * gz : null, in_ = g.w / 2 - 0.25, near = onto === null ? 0 : clamp(onto, -in_, in_);
    const wide = onto === null ? 9 : Math.abs(wrapPi(Math.atan2(v[0], v[2]) - Math.atan2(near - b[0], gz))), far = len(near - b[0], gz);
    const speed = clamp(H.base + s * H.k, cfg.pass[0], cfg.shot[1] * 1.05);
    if (s >= H.shot && wide < 0.32 && far < H.far) {
      const x = near + (onto - near) * 0.33, y = clamp(g.h * (0.12 + 1.35 * Math.max(0, rise)), cfg.ball.r, g.h * 2);
      return { v: aimLaunch(at, x, y, g.z, len(x - b[0], gz) / speed, cfg.ball), to: null, shot: true };
    }
    const to = toward(b, v, mates, 0.55)?.to;
    if (!to) return { v: [(v[0] / flat) * speed * 0.8, cfg.lob ? clamp(v[1] * 2, 0, 9) : clamp(v[1] * 0.4, 0, 2), (v[2] / flat) * speed * 0.8], to: null };
    const lead = clamp(len(to.x - b[0], to.z - b[2]) / 14, 0.2, 1.4), tx = to.x + (to.vx ?? 0) * lead, tz = to.z + (to.vz ?? 0) * lead, d = len(tx - b[0], tz - b[2]) || 1;
    if (cfg.lob && rise > 0.6) return { v: lobTo(b[0], b[1], b[2], tx, cfg.ball.r, tz, clamp(d / 13, 0.7, 2.2), cfg.ball.g), to, lob: true };
    const sp = Math.max(clamp(cfg.pass[0] + d * cfg.pass[2], cfg.pass[0], cfg.pass[1]), Math.min(speed, cfg.pass[1]) * 0.7);
    return { v: [((tx - b[0]) / d) * sp, 0, ((tz - b[2]) / d) * sp], to };
  }
  /** A throw-in out of your hands: to the mate it's thrown at. */
  function offThrow(b, v, mates) {
    const at = toward(b, v, mates, 0.7), flat = Math.hypot(v[0], v[2]) || 1e-6, d = Math.min(at?.d ?? 9, 7 + speedOf(v) * 2.2), t = clamp(d / 11, 0.5, 1.7), a = at ? Math.atan2(at.to.x + (at.to.vx ?? 0) * t - b[0], at.to.z + (at.to.vz ?? 0) * t - b[2]) : Math.atan2(v[0] / flat, v[2] / flat);
    return { v: lobTo(b[0], b[1], b[2], b[0] + Math.sin(a) * d, 0.5, b[2] + Math.cos(a) * d, t, cfg.ball.g), to: at?.to ?? null };
  }
  /** A move of your own: a stroke at the ball (yours, a loose one, or off somebody's feet), a throw-in, a shove. */
  function byHand(S, a, m) {
    const b = S.ball, o = S.own >= 0 ? S.ath[S.own] : null, mates = S.ath.filter((p) => p.side === a.side && p !== a && p.role !== "gk");
    if (Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > cfg.hand.arm || m.b[1] > 3) return;
    if (m.s === "shove") {
      if (S.ph !== "play" || a.cool > 0 || !o || o.side === a.side || len(o.x - m.b[0], o.z - m.b[2]) > 1.3) return;
      return cfg.check ? tackle(S, a, false) : undefined;
    }
    if (m.s !== "stroke" && m.s !== "throw") return;
    if (S.ph === "dead") {
      const r = S.restart;
      if (r?.taker !== a.i || !r.held || (r.kind === "throw") !== (m.s === "throw")) return;
      take(S, a);
      if (S.own !== a.i) return;
      (S.ph = "play"), (S.restart = null);
      return gone(S, a, m, m.s === "throw" ? offThrow(m.b, m.v, mates) : offStroke(m.b, m.v, mates, mouth(S.F, dirOf(S, a.side))));
    }
    if (S.ph !== "play" || m.s !== "stroke" || a.cool > 0 || Math.hypot(b.x - m.b[0], b.z - m.b[2]) > 1.9 || (!o && b.y > 2.6)) return;
    if (o && o !== a) {
      // off an opponent's: knocked free the way you swing
      if (o.side === a.side || (o.role === "gk" && inBox(S, o, b))) return;
      const s = Math.min(6, speedOf(m.v)) / (speedOf(m.v) || 1);
      loose(S, o, m.v[0] * s, 0, m.v[2] * s, 0.7);
      (a.cool = 0.5), (a.act = 0.35), (a.anim = 3), (S.last = a.i), (S.lastSide = a.side);
      return S.events.push({ e: "tackle", by: a.i, on: o.i, hand: true });
    }
    gone(S, a, m, offStroke(m.b, m.v, mates, mouth(S.F, dirOf(S, a.side))));
  }
  function gone(S, a, m, out) {
    Object.assign(S.ball, { x: m.b[0], y: Math.max(cfg.ball.r, m.b[1]), z: m.b[2], spin: 0 });
    if (cfg.offside && S.size >= cfg.offside && !out.shot && m.s !== "throw") S.offside = { side: a.side, flagged: offsideSet(S, a) };
    loose(S, a, ...out.v, 0.4);
    if (cfg.icing) S.ice = { side: a.side, from: S.ball.z * dirOf(S, a.side) };
    S.shoot = out.shot ? { side: a.side, by: a.i, at: S.t } : null;
    (a.act = 0.3), (a.anim = 2);
    S.events.push(out.shot ? { e: "shot", by: a.i, power: r2(clamp(speedOf(out.v) / cfg.shot[1], 0, 1)), hand: true } : { e: "pass", by: a.i, ...(out.to ? { to: out.to.i } : {}), hand: true });
  }
  /** Played by hand: the stick is your legs, and they take you on to a ball that's yours to get while you leave it alone; an arm up calls for it. */
  function handStep(S, h, a, inp, raw, dt) {
    if (raw.m) byHand(S, a, raw.m);
    h.gauge = 0;
    h.target = -1;
    if (S.ph === "dead") {
      const r = S.restart;
      if (r?.taker !== a.i) return;
      if (!r.held) {
        (a.wish = seek(a, r.x, r.z, 0.8)), (a.run = true);
        if (len(a.x - r.x, a.z - r.z) > 0.9 && S.timer > 0) return;
        (r.held = true), (r.t = 0), (a.ry = Math.atan2(-r.x, goalZ(S, a.side) - r.z));
      }
      r.t += dt;
      a.wish = [0, 0];
      const back = r.kind === "throw" ? 0.1 : 0.6;
      (a.x = r.x - Math.sin(a.ry) * back), (a.z = r.z - Math.cos(a.ry) * back), (a.vx = a.vz = 0);
      if (r.t > TAKE_S + 5) {
        // (nothing came of it: played for you)
        const to = mateFor(S, a, 0, 0);
        take(S, a), (S.ph = "play"), (S.restart = null);
        if (to && S.own === a.i) pass(S, a, to, false);
      }
      return;
    }
    if (S.ph !== "play" || S.own === a.i) return;
    const o = S.own >= 0 ? S.ath[S.own] : null, d = len(S.ball.x - a.x, S.ball.z - a.z);
    if (o?.side === a.side) return void ((raw.c || inp.down & B) && (o.call = a.i));
    if (inp.down & C && a.cool <= 0) return tackle(S, a, !cfg.check);
    if (inp.down & (B | SWITCH)) {
      const taken = new Set(S.humans.map((x) => x.ath)), near = nearest(S.ath, S.ball.x, S.ball.z, (p) => p.side === a.side && p.role !== "gk" && !taken.has(p.i));
      if (near && len(near.x - S.ball.x, near.z - S.ball.z) < d - 1) (h.ath = near.i), S.events.push({ e: "switch", to: near.i });
      return;
    }
    if (o || len(inp.x, inp.z) > 0.1 || S.ath.some((p) => p.side === a.side && p !== a && p.role !== "gk" && len(p.x - S.ball.x, p.z - S.ball.z) < d - 0.5)) return;
    const it = S.ball.y > 1.2 ? landingOf(S.ball) : intercept(a, S.ball, cfg.spec.run);
    (a.wish = seek(a, it.x, it.z, 0.6)), (a.run = len(it.x - a.x, it.z - a.z) > 2);
  }

  // --- humans -------------------------------------------------------------------------------------------------------
  function humanStep(S, h, raw, dt) {
    const a = S.ath[h.ath], inp = readInput(h, raw, dt);
    a.wish = [inp.x, inp.z];
    a.run = inp.run;
    h.hv = raw?.hv ?? 0;
    if (h.hv) return handStep(S, h, a, inp, raw, dt);
    if (pro) return (h.stickX = inp.x), S.ph === "play" || S.ph === "dead" ? proStep(S, h, a, inp, dt) : undefined;
    if (S.ph !== "play" && S.ph !== "dead") return;
    if (S.ph === "dead" && S.restart?.taker !== a.i) return;
    if (S.own === a.i) {
      if (inp.up & A) shoot(S, a, powerOf(inp.held[A], cfg.chargeS), aimFor(S, a, inp.x), inp.run ? 1 : 0);
      else if (inp.down & B) {
        const to = mateFor(S, a, inp.x, inp.z);
        if (to) pass(S, a, to, false);
      } else if (inp.down & C) {
        const to = mateFor(S, a, inp.x, inp.z);
        if (to) pass(S, a, to, true);
      }
      return;
    }
    const mine = S.own >= 0 && S.ath[S.own].side === a.side;
    if (mine) {
      if (inp.down & B) S.ath[S.own].call = a.i; // an NPC carrier passes to whoever calls
      return;
    }
    if (inp.down & A && a.cool <= 0) tackle(S, a, false);
    else if (inp.down & C && a.cool <= 0) tackle(S, a, !cfg.check);
    else if (inp.down & B) {
      const taken = new Set(S.humans.map((x) => x.ath));
      const b = nearest(S.ath, S.ball.x, S.ball.z, (b) => b.side === a.side && b.role !== "gk" && !taken.has(b.i));
      if (b) (h.ath = b.i), S.events.push({ e: "switch", to: b.i });
    }
  }
  function aimFor(S, a, sx) {
    // the stick across the goal's direction picks the corner (none: the far one from the keeper)
    const gk = S.ath.find((k) => k.side !== a.side && k.role === "gk");
    if (Math.abs(sx) > 0.25) return Math.sign(sx) * S.F.goalW * 0.42;
    return gk ? (gk.x > 0 ? -1 : 1) * S.F.goalW * 0.36 : 0;
  }

  // --- NPCs ---------------------------------------------------------------------------------------------------------
  function npcStep(S, a, dt) {
    const b = S.ball, lv = a.lvl, d = dirOf(S, a.side);
    a.think -= dt;
    if (a.role === "gk" && !(S.ph === "dead" && S.restart?.taker === a.i)) return keeperStep(S, a, dt);
    const ownSide = S.own >= 0 ? S.ath[S.own].side : -1;
    if (pro && a.dashT > 0 && S.ph === "play" && S.own < 0 && S.lastSide === a.side) {
      // a ball in behind for you: run on to it
      const it = len(b.vx, b.vz) < 6 || (b.z - a.z) * d > 0 ? intercept(a, b, cfg.spec.run * lv.speed) : { x: a.dash[0], z: a.dash[1] };
      (a.wish = seek(a, it.x, it.z, 0.5)), (a.run = true);
      return;
    }
    if (S.ph === "dead") {
      const r = S.restart;
      if (r?.taker === a.i) {
        a.wish = seek(a, r.x, r.z, 1);
        if (len(a.x - r.x, a.z - r.z) < 1.2 && S.timer < 0.8) {
          a.x = r.x;
          a.z = r.z;
          take(S, a);
          const to = mateFor(S, a, 0, 0, lv.smart);
          S.ph = "play";
          S.restart = null;
          if (r.kind === "penalty") {
            const gk = S.ath.find((k) => k.side !== a.side && k.role === "gk");
            shoot(S, a, 0.75 + S.rnd() * 0.25, (gk && gk.x > 0 ? -1 : 1) * S.F.goalW * (0.3 + 0.12 * lv.smart), 0);
          } else if (to) pass(S, a, to, r.kind === "corner" && cfg.lob);
        }
      } else a.wish = seek(a, ...(pro && r ? setPiece(S, a, r) : support(S, a, r?.side === a.side ? 0.25 : -0.1)));
      return;
    }
    if (S.own === a.i) {
      if (a.call != null && S.ath[a.call]?.side === a.side) {
        const to = S.ath[a.call];
        a.call = null;
        return pass(S, a, to, false);
      }
      if (a.think <= 0) {
        a.think = lv.react * (0.7 + S.rnd() * 0.6);
        const gz = goalZ(S, a.side), dg = len(a.x, gz - a.z), press = nearest(S.ath, a.x, a.z, (o) => o.side !== a.side);
        const pd = press ? len(press.x - a.x, press.z - a.z) : 99, ahead = press ? (press.z - a.z) * d > 0 : false;
        const st = styleOf(S, a.side);
        if (dg < cfg.range * (S.F.L / 105) ** (pro ? 0.9 : 0.5) && (dg < cfg.range * 0.45 || S.rnd() < lv.smart * cfg.longShots * (st.shoot ?? 1))) {
          const gk = S.ath.find((k) => k.side !== a.side && k.role === "gk");
          return shoot(S, a, 0.65 + S.rnd() * 0.35, (gk ? (gk.x > 0 ? -1 : 1) : S.rnd() < 0.5 ? -1 : 1) * S.F.goalW * (0.25 + 0.2 * lv.smart), 0);
        }
        if (pd < 3.2 && ahead && S.rnd() < (0.4 + lv.smart * 0.5) * Math.min(1.4, st.pass ?? 1)) {
          const to = mateFor(S, a, 0, 0, lv.smart);
          if (to) return pass(S, a, to, cfg.lob && S.rnd() < 0.15 * (st.long ?? 1));
        }
        if (pro && pd < 9 && S.rnd() < (0.1 + 0.16 * lv.smart) * Math.min(1.8, st.pass ?? 1)) {
          // a mate further on and in the clear: to feet, or the ball in behind for them to run on to
          const to = mateFor(S, a, 0, d, lv.smart);
          if (to && (to.z - a.z) * d > 4) return to.role !== "gk" && S.rnd() < 0.3 + 0.3 * lv.smart ? through(S, a, to) : pass(S, a, to, false);
        }
        if (S.rnd() < 0.08 * (1 - lv.smart * 0.5) * (st.pass ?? 1)) {
          const to = mateFor(S, a, 0, 0, lv.smart);
          if (to) return pass(S, a, to, false);
        }
        // carry it on: at the goal, round whoever's in the way
        let tx = clamp(a.x * 0.6, -S.F.W / 2 + 3, S.F.W / 2 - 3), tz = gz;
        if (press && pd < 6 && ahead) tx += (press.x > a.x ? -1 : 1) * 5;
        a.plan = [tx, tz];
      }
      a.wish = seek(a, ...(a.plan ?? [a.x, goalZ(S, a.side)]), 1);
      a.run = a.stam > 0.3;
      return;
    }
    if (ownSide === a.side) {
      if (a.think <= 0 || !a.plan) (a.think = lv.react), (a.plan = support(S, a, 0.45));
      a.wish = seek(a, ...a.plan);
      a.run = false;
      return;
    }
    // defending (or a loose ball): the nearest one or two chase, the rest keep shape goal-side of the ball
    const mates = S.ath.filter((o) => o.side === a.side && o.role !== "gk").sort((p, q) => len(p.x - b.x, p.z - b.z) - len(q.x - b.x, q.z - b.z));
    const humanOn = new Set(S.humans.filter((h) => h.side === a.side).map((h) => h.ath));
    const chasers = mates.filter((o) => !humanOn.has(o.i)).slice(0, (lv.smart > 0.7 && mates.length > 3 ? 2 : 1) + (pro && mates.length > 2 && goalDist(S, { x: b.x, z: b.z, side: 1 - a.side }) < 22 * (S.F.L / 105) ** 0.5 ? 1 : 0) + (mates.length > 3 ? styleOf(S, a.side).chase ?? 0 : 0));
    if (chasers.includes(a)) {
      const sp = cfg.spec.run * lv.speed;
      const it = S.own >= 0 ? { x: S.ath[S.own].x, z: S.ath[S.own].z } : intercept(a, b, sp);
      a.wish = seek(a, it.x, it.z, 0.5);
      a.run = true;
      if (S.own >= 0 && a.cool <= 0 && a.think <= 0) {
        a.think = lv.react;
        const o = S.ath[S.own];
        if (len(o.x - a.x, o.z - a.z) < cfg.reach * 2 * (styleOf(S, a.side).hit ? 1.25 : 1)) tackle(S, a, !cfg.check && S.rnd() < 0.15);
      }
      return;
    }
    if (a.think <= 0 || !a.plan) (a.think = lv.react), (a.plan = support(S, a, -0.12));
    a.wish = seek(a, ...a.plan);
    a.run = false;
  }
  /** A place to be: the formation's spot pushed up (or back) and toward the ball. */
  function support(S, a, push) {
    const b = S.ball, d = dirOf(S, a.side), ballF = (b.z * d) / half(S); // -1 own goal … +1 theirs
    const sp = styleOf(S, a.side).push, ours = S.own >= 0 && S.ath[S.own]?.side === a.side;
    const [x, z] = spotOf(S, a, push + ballF * 0.35 + (sp ? sp[ours ? 0 : 1] : 0)), line = onsideLine(S, a.side);
    return [clamp(x + (b.x - x) * 0.25, -S.F.W / 2 + 1, S.F.W / 2 - 1), d * Math.min(z * d, line)];
  }
  function keeperStep(S, a, dt) {
    const b = S.ball, gz = -goalZ(S, a.side), d = dirOf(S, a.side), lv = a.lvl, F = S.F;
    if (S.own === a.i) {
      a.hold = (a.hold ?? 0) + dt;
      if (a.hold > 1.1) {
        a.hold = 0;
        const to = mateFor(S, a, 0, 0, lv.smart);
        if (to) pass(S, a, to, cfg.lob && S.rnd() < 0.5);
      }
      return;
    }
    // on the line between the ball and the goal's middle, further out the further off the ball
    const far = len(b.x, b.z - gz), out = clamp(far * 0.08, 0.6, cfg.boxDepth * 0.6);
    const ux = b.x / (far || 1), uz = (b.z - gz) / (far || 1);
    let tx = clamp(ux * out, -F.goalW / 2, F.goalW / 2), tz = gz + uz * out;
    if (S.ph === "dead" && S.restart?.kind === "penalty") (tx = 0), (tz = gz + d * 0.15); // on his line for a penalty
    // a shot coming: across to where it crosses the line, and a dive if it's past reach
    const incoming = (b.vz * -d > 6 || (cfg.puck && b.vz * -d > 4)) && S.own < 0;
    if (incoming) {
      // where it passes the keeper (and the goal line: one going wide or over is let go)
      const tk = (a.z - b.z) / (b.vz || 1e-6), tg = (gz - b.z) / (b.vz || 1e-6);
      const gx = b.x + b.vx * tg, gy = b.y + b.vy * tg - 0.5 * cfg.ball.g * tg * tg, onTarget = Math.abs(gx) < F.goalW / 2 + 0.3 && gy < F.goalH + 0.3;
      if (tk > 0 && tk < 1.6 && onTarget) {
        const cx = b.x + b.vx * tk, cy = b.y + b.vy * tk - 0.5 * cfg.ball.g * tk * tk;
        tx = clamp(cx, -F.goalW / 2 - 0.4, F.goalW / 2 + 0.4);
        const reach = cfg.gkReach * (0.75 + 0.35 * lv.speed);
        if (Math.abs(cx - a.x) < reach + 0.5 && cy < F.goalH + 0.6 && tk < 0.35 && !a.tried) {
          a.tried = true;
          const fast = clamp((len(b.vx, b.vz) - 12) / 25, 0, 1), off = Math.abs(cx - a.x) / reach;
          const saveP = cfg.save[lv.id] ?? 0.7;
          const p = clamp(saveP - fast * 0.15 - off * (pro && S.n < 8 ? 0.16 : 0.3) + (pro && S.n < 8 ? 0.07 : 0) - (S.shoot?.perfect ? (S.n < 8 ? 0.04 : 0.16) : 0), 0.05, 0.95); // (a small pitch is all shots: its keepers are sharper)
          a.anim = Math.abs(cx - a.x) > 0.8 ? 4 : 2;
          a.act = 0.8;
          a.dive = Math.sign(cx - a.x);
          if (S.rnd() < p) {
            if (len(b.vx, b.vz) < cfg.catchBelow) {
              Object.assign(b, { vx: 0, vy: 0, vz: 0 });
              take(S, a);
              a.hold = 0;
            } else loose(S, a, b.vx * -0.25 + (S.rnd() - 0.5) * 6, cfg.lob ? 2.5 : 0, b.vz * -0.3, 0.5);
            S.events.push({ e: "save", by: a.i });
          }
        }
      }
    } else a.tried = false;
    a.wish = seek(a, tx, tz, 0.8);
    a.run = incoming;
    face(a, b.x, b.z, dt, 8);
  }

  // --- a step -------------------------------------------------------------------------------------------------------
  function step(S, inputs = {}, dt) {
    S.events = [];
    if (S.over) return S.events;
    S.t += dt;
    const F = S.F, b = S.ball;
    if (S.ph === "kick" || S.ph === "goal" || S.ph === "break") {
      S.timer -= dt;
      if (S.timer <= 0) {
        if (S.ph === "goal" || S.ph === "break") (S.ph = "kick"), (S.timer = 1.4), lineUp(S);
        else {
          S.ph = "play";
          S.plan = false;
          const kicker = nearest(S.ath, 0, 0, (a) => a.side === S.kickSide && a.role !== "gk");
          if (kicker) take(S, kicker);
          S.events.push({ e: "whistle" });
        }
      }
    } else if (S.ph === "dead") S.timer -= dt;
    else if (S.ph === "shootout") return shootoutStep(S, dt);
    // people
    for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
    const taken = new Set(S.humans.map((h) => h.ath));
    for (const a of S.ath) {
      a.cool = Math.max(0, a.cool - dt);
      if (pro) (a.dashT = Math.max(0, (a.dashT ?? 0) - dt)), (a.slow = S.own === a.i ? 0.94 : 1);
      if (a.act > 0) (a.act -= dt), a.act <= 0 && (a.anim = 0);
      if (!taken.has(a.i)) npcStep(S, a, dt);
      if (S.ph === "kick" || S.ph === "goal" || S.ph === "break") a.wish = [0, 0];
      const busy = a.act > 0 && a.anim === 3;
      moveAthlete(a, busy ? 0 : a.wish?.[0] ?? 0, busy ? 0 : a.wish?.[1] ?? 0, a.run, dt, cfg.spec);
      if (S.own === a.i && (Math.abs(a.wish?.[0] ?? 0) + Math.abs(a.wish?.[1] ?? 0) < 0.05)) face(a, a.x, goalZ(S, a.side), dt, 3);
      if (a.act <= 0) a.anim = len(a.vx, a.vz) > 0.6 ? 1 : 0;
      cfg.keepIn(S, a);
    }
    separate(S.ath, cfg.gap);
    // the ball: held, or free (and maybe taken)
    if (S.own >= 0 && pro && S.ath[S.own].role !== "gk") touches(S, S.ath[S.own], dt);
    else if (S.own >= 0) {
      const o = S.ath[S.own];
      Object.assign(b, { x: o.x + Math.sin(o.ry) * cfg.reach, y: cfg.ball.r, z: o.z + Math.cos(o.ry) * cfg.reach, vx: o.vx, vy: 0, vz: o.vz });
      if (o.role === "gk") b.y = 1.1;
    } else if (S.ph === "play") {
      const was = { x: b.x, y: b.y, z: b.z };
      ballStep(b, dt, cfg.ball);
      frame(S, b, was);
      if (cfg.walls) cfg.walls(S, b, was);
      if (S.ph === "play" && !ruled(S, was)) {
        // a shot on its way can't be trapped: the keeper's save (keeperStep) or a body in its path (a block) stops it
        const hot = S.shoot && len(b.vx, b.vz) > cfg.catchBelow * 0.8;
        let best = null, bd = Infinity;
        for (const a of S.ath) {
          if (pro && !hot && header(S, a, b)) return S.prevBz = b.z, clockStep(S, dt), S.events;
          if (a.cool > 0) continue;
          if (hot) {
            if (a.role !== "gk" && a.side !== S.shoot.side && len(b.x - a.x, b.z - a.z) < 0.55 && b.y < 1.6 && !a.blocked) {
              a.blocked = true;
              if (S.rnd() < 0.45) loose(S, a, -b.vx * 0.3 + (S.rnd() - 0.5) * 5, cfg.lob ? 2 : 0, -b.vz * 0.3, 0.3), S.events.push({ e: "block", by: a.i });
            }
            continue;
          }
          a.blocked = false;
          const d = len(b.x - a.x, b.z - a.z), hands = a.role === "gk" && inBox(S, a, b);
          if (d < cfg.reach + 0.45 + (hands ? 0.5 : 0) && b.y < (hands ? 2.5 : cfg.reachY) && d < bd) (bd = d), (best = a);
        }
        if (best) take(S, best);
      }
    }
    // hockey's blue line: the puck has to go into the attacking zone ahead of the attackers
    if (cfg.blueLine && S.ph === "play") {
      const s = S.own >= 0 ? S.ath[S.own].side : S.lastSide;
      if (s >= 0) {
        const d = dirOf(S, s), prev = (S.prevBz ?? b.z) * d, now = b.z * d, BL = cfg.blueLine;
        if (prev <= BL && now > BL && S.ath.some((o) => o.side === s && o.i !== S.own && o.z * d > BL + 0.3)) {
          S.events.push({ e: "offside", side: s });
          restart(S, "faceoff", 1 - s, (b.x > 0 ? 1 : -1) * 6.7, d * (BL - 1.5));
        }
      }
    }
    S.prevBz = b.z;
    if (S.ph === "play" || S.ph === "dead") clockStep(S, dt);
    return S.events;
  }
  const inBox = (S, a, b) => Math.abs(b.x) < cfg.boxW / 2 && Math.abs(b.z + goalZ(S, a.side)) < cfg.boxDepth;

  /** A goal, the ball out of play: true when the play stopped. */
  function ruled(S, was) {
    const b = S.ball, F = S.F;
    for (const side of [0, 1]) {
      const gz = goalZ(S, side), crossed = (was.z - gz) * (b.z - gz) <= 0 && Math.abs(b.z) > Math.abs(was.z) - 1e-9;
      if (crossed && Math.abs(b.x) < F.goalW / 2 && b.y < F.goalH) {
        S.score[side]++;
        S.events.push({ e: "goal", side, by: S.shoot?.side === side ? S.shoot.by : S.last, own: S.lastSide !== side });
        S.kickSide = 1 - side;
        S.own = -1;
        if (S.period > cfg.periods) return finish(S), true; // sudden death
        S.ph = "goal";
        S.timer = 3;
        return true;
      }
    }
    // icing: shot or passed from its own half over the other goal line untouched, wide of the net: a face-off in its own zone
    if (cfg.icing && S.ice && S.own < 0) {
      const d = dirOf(S, S.ice.side);
      if (S.ice.from < 0 && b.z * d > F.goalZ && was.z * d <= F.goalZ && Math.abs(b.x) > F.goalW / 2) {
        const s = S.ice.side;
        S.ice = null;
        S.events.push({ e: "icing", side: s });
        return restart(S, "faceoff", S.rnd() < 0.5 ? s : 1 - s, (b.x > 0 ? 1 : -1) * 6.7, -d * 20);
      }
    }
    if (!cfg.outs) return false;
    if (Math.abs(b.x) > F.W / 2 + 0.2) return restart(S, "throw", 1 - S.lastSide, Math.sign(b.x) * (F.W / 2), clamp(b.z, -half(S) + 1, half(S) - 1));
    if (Math.abs(b.z) > half(S) + 0.2) {
      const lineSide = Math.sign(b.z) === dirOf(S, 0) ? 1 : 0; // the side defending that end
      if (S.lastSide === lineSide) return restart(S, "corner", 1 - lineSide, Math.sign(b.x || 1) * (F.W / 2 - 0.5), Math.sign(b.z) * (half(S) - 0.5));
      return restart(S, "goalkick", lineSide, Math.sign(b.x || 1) * 5, Math.sign(b.z) * (half(S) - 5));
    }
    return false;
  }
  function restart(S, kind, side, x, z) {
    S.offside = S.ice = null;
    S.ph = "dead";
    S.timer = 2.4;
    S.own = -1;
    Object.assign(S.ball, { x, y: cfg.ball.r, z, vx: 0, vy: 0, vz: 0, spin: 0 });
    const keeper = kind === "goalkick" ? S.ath.find((a) => a.side === side && a.role === "gk") : null;
    const taker = keeper ?? nearest(S.ath, x, z, (a) => a.side === side && a.role !== "gk");
    S.restart = { kind, side, x, z, taker: taker?.i ?? -1 };
    S.events.push({ e: "out", kind, side });
    // a human whose side it is takes it
    const h = S.humans.find((h) => h.side === side);
    if (h && !h.hv && taker && !keeper) h.ath = taker.i;
    else if (h?.hv && !keeper && len(S.ath[h.ath].x - x, S.ath[h.ath].z - z) < 18) S.restart.taker = h.ath; // (by hand: yours if you're about there)
    return true;
  }
  function clockStep(S, dt) {
    if (S.ph === "dead") {
      const r = S.restart, t = r && !S.humans.some((h) => h.ath === r.taker && (pro || h.hv)) ? S.ath[r.taker] : null; // (a person's: taking())
      // a restart nobody takes in time is taken where the ball is
      if (t && S.timer < -2.5) {
        t.x = r.x;
        t.z = r.z;
        take(S, t);
        S.ph = "play";
        S.restart = null;
      } else if (t && t.human && S.own !== t.i && len(t.x - r.x, t.z - r.z) < 1.4) {
        take(S, t);
        S.ph = "play";
        S.restart = null;
      }
    }
    S.clock -= dt;
    if (S.clock > 0) return;
    if (S.period < cfg.periods) {
      S.period++;
      S.clock = cfg.periodS;
      S.ph = "break";
      S.timer = S.humans.length ? PLAN_S : 3.5;
      if (S.humans.length) (S.plan = true), (S.ready = [false, false]);
      S.kickSide = (S.period + 1) % 2;
      S.events.push({ e: "period", n: S.period });
      return;
    }
    if (S.score[0] !== S.score[1]) return finish(S);
    if (S.period === cfg.periods && cfg.otS) {
      S.period++;
      S.clock = cfg.otS;
      S.ph = "break";
      S.timer = 3;
      S.kickSide = S.rnd() < 0.5 ? 0 : 1;
      S.events.push({ e: "overtime" });
      return;
    }
    if (cfg.shootout) {
      S.ph = "shootout";
      S.so = { round: 0, turn: 0, goals: [0, 0], shots: [[], []], timer: 1.5 };
      S.events.push({ e: "shootout" });
      return;
    }
    finish(S);
  }
  function shootoutStep(S, dt) {
    const so = S.so;
    so.timer -= dt;
    if (so.timer > 0) return S.events;
    so.timer = 1.6;
    const side = so.turn, lv = (s) => S.ath.find((a) => a.side === s && a.role !== "gk")?.lvl ?? levelOf(S.level);
    const gk = S.ath.find((a) => a.side === 1 - side && a.role === "gk")?.lvl ?? levelOf(S.level);
    const p = clamp(0.62 + (lv(side).smart - gk.smart) * 0.35, 0.2, 0.9), scored = S.rnd() < p;
    so.shots[side].push(scored ? 1 : 0);
    if (scored) so.goals[side]++;
    S.events.push({ e: "soShot", side, scored });
    so.turn = 1 - side;
    if (so.turn === 0) so.round++;
    const n0 = so.shots[0].length, n1 = so.shots[1].length, left0 = Math.max(0, 3 - n0), left1 = Math.max(0, 3 - n1);
    const decided = n0 <= 3 && n1 <= 3 ? so.goals[0] > so.goals[1] + left1 || so.goals[1] > so.goals[0] + left0 : n0 === n1 && so.goals[0] !== so.goals[1];
    if (decided || so.round >= 10) {
      S.score[so.goals[0] > so.goals[1] ? 0 : so.goals[1] > so.goals[0] ? 1 : S.rnd() < 0.5 ? 0 : 1] += 1; // the shootout's winner takes the game by one
      finish(S);
    }
    return S.events;
  }
  function finish(S) {
    S.over = true;
    S.ph = "over";
    S.winner = S.score[0] > S.score[1] ? 0 : S.score[1] > S.score[0] ? 1 : -1;
    S.events.push({ e: "over", winner: S.winner });
  }

  // --- what the clients see -----------------------------------------------------------------------------------------
  /** Soccer's extras: each person's marked mate and meter, their restart [athlete, stood over it, seconds left, kind], a clean strike in flight. */
  function seen(S) {
    const r = S.ph === "dead" && S.restart?.taker >= 0 ? S.restart : null, on = (pick) => Object.fromEntries(S.humans.map((h) => [h.key, pick(h)]).filter(([, v]) => v != null));
    return {
      tg: on((h) => (h.target >= 0 ? h.target : null)), gg: on((h) => (h.gauge > 0 ? r2(h.gauge) : null)),
      ...(r ? { rs: [r.taker, r.held ? 1 : 0, r.held ? Math.max(0, Math.ceil(TAKE_S - r.t)) : 0, r.kind] } : {}),
      ...(S.shoot?.perfect && S.own < 0 ? { pf: 1 } : {}),
    };
  }
  function snap(S) {
    const a = [];
    for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, p.anim === 4 ? r2(p.dive ?? 0) : 0);
    return { ph: S.ph, c: Math.max(0, Math.ceil(S.clock)), p: S.period, sc: S.score, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], o: S.own, h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])), d: dirOf(S, 0), ...(pro ? seen(S) : {}), ...(S.so ? { so: S.so.shots } : {}), ...(S.restart ? { r: S.restart.kind } : {}) };
  }
  function result(S) {
    return { over: S.over, winner: S.winner, score: [...S.score], line: `${S.score[0]}–${S.score[1]}${S.so ? " (shootout)" : S.period > cfg.periods ? " (OT)" : ""}` };
  }
  /** [P(side 0 wins), P(draw)] now, from the pre-match chance, the score and the time left. */
  function liveP(S, pre) {
    if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
    if (S.ph === "shootout") return [shown(pre), 0];
    const total = cfg.periods * cfg.periodS, diff = S.score[0] - S.score[1];
    // next goal wins over `share` of a match's play: [P(side 0), P(nobody)]
    const sudden = (share) => {
      const [la, lb] = goalRates(goalsOf(S), share, pre), t = la + lb;
      return [(t ? la / t : 0.5) * (1 - Math.exp(-t)), Math.exp(-t)];
    };
    let w, d;
    if (S.period <= cfg.periods) {
      const played = (S.period - 1) * cfg.periodS + (cfg.periodS - S.clock);
      [w, d] = goalOdds(...goalRates(goalsOf(S), (total - Math.min(total, played)) / total, pre), diff);
      if (cfg.otS) {
        const [ow, od] = sudden(cfg.otS / total);
        w += d * ow;
        d *= od;
      }
    } else [w, d] = sudden(Math.max(0, S.clock) / total);
    if (cfg.shootout) (w += d * pre), (d = 0); // a level game ends in a shootout
    return [shown(w), d];
  }
  /** The game-plan card for one side: open before the kick-off and at the break (changeable any time). */
  function calls(S, side) {
    if (S.over || S.ph === "shootout") return null;
    const kinds = [];
    if (cfg.id === "soccer" && S.n - (S.keeper ? 1 : 0) >= 4)
      kinds.push({ kind: "shape", label: "Formation", pick: S.tac[side].shape, options: Object.entries(SHAPES).map(([id, sh]) => ({ id, name: `${shapeName(S, id)} ${sh.name.toLowerCase()}`, tip: sh.tip })) });
    kinds.push({ kind: "style", label: cfg.id === "hockey" ? "Lines" : "Tactics", pick: S.tac[side].style, options: Object.entries(styles).map(([id, st]) => ({ id, name: st.name, tip: st.tip })) });
    return { open: S.plan, any: true, clock: S.plan ? Math.max(0, Math.ceil(S.timer)) : null, go: S.period > 1 ? "Ready" : "Kick off", ready: Boolean(S.ready[side]), kinds, msg: S.period > 1 ? "Half-time: your game plan" : "Your game plan" };
  }
  /** "4-4-2": the shape's lines for this many outfield players. */
  function shapeName(S, id) {
    const rows = { def: 0, mid: 0, fwd: 0 };
    for (const sp of formation(S.n, S.keeper, id)) if (sp.role !== "gk") rows[sp.role]++;
    return [rows.def, rows.mid, rows.fwd].filter((n, k) => n || k === 2).join("-");
  }
  function call(S, side, kind, id) {
    if (S.over) return false;
    if (kind === "shape" && Object.hasOwn(SHAPES, id) && cfg.id === "soccer") return (S.tac[side].shape = id), respot(S, side), true;
    if (kind === "style" && Object.hasOwn(styles, id)) return (S.tac[side].style = id), true;
    if (kind !== "go" || !S.plan) return false;
    S.ready[side] = true;
    // every team with a human in it ready: on with it
    if ([0, 1].every((s) => S.ready[s] || !S.humans.some((h) => h.side === s))) S.timer = Math.min(S.timer, 1);
    return true;
  }
  return { create, wake, step, snap, result, liveP, dirOf, goalZ, calls, call, mouth, offStroke, offThrow, BALL: cfg.ball, HAND: cfg.hand };
}

export { mulberry };
/** A field's rounded rectangle: the signed distance and its outward normal. */
export function rinkSdf(hx, hz, rc, x, z) {
  const qx = Math.abs(x) - (hx - rc), qz = Math.abs(z) - (hz - rc);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rc;
  let nx, nz;
  if (qx > 0 && qz > 0) {
    const l = Math.hypot(qx, qz);
    (nx = (qx / l) * Math.sign(x)), (nz = (qz / l) * Math.sign(z));
  } else if (qx > qz) (nx = Math.sign(x)), (nz = 0);
  else (nx = 0), (nz = Math.sign(z));
  return [d, nx, nz];
}
export { wrapPi };
