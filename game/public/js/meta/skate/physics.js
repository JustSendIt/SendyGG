// Send Skate's board: one rider on one board on a park (park.js), stepped at 240 Hz. Pure (no three.js, no DOM): node
// tests ride it, and the page runs it under your Sendling.
//
// Rolling: the board keeps a direction on the surface (d, its nose, a unit vector in the ground's own plane) and a
// signed speed along it (sp < 0 rolling backwards: fakie). Gravity pulls along d, rolling resistance and air slow it,
// and the part of gravity across the board turns it downhill (a carve on a banked wall). Pushing (W) only works on
// ground flat enough to put a foot down; S drags a foot to brake.
//
// Off the ground: you ollie (Space held crouches, let go pops, harder the longer you crouched), roll off a lip, or go
// up past a coping. A launch off a wall steeper than 58° (a quarter pipe's top, a bowl's) is a vert air: you go straight
// up and come down on the same wall, as a skater lines it up. In the air: A and D spin, W and S flip your body (with
// time enough in the air), flip (J) and grab (K, held) the board, a direction picks which. The landing judges it all:
// the board flipped round in time, your feet back over it (a spin's end lined up with where you're going, or with the
// wall on a vert air), the right way up, and not too hard a hit. Otherwise: a bail.
//
// Grinds (I held as you come down onto a coping, a rail or a ledge's edge) lock you on the line: gravity and the grind's
// own drag set the speed, A and D keep your balance, Space pops you off. Manuals (U) balance on two wheels: W and S
// keep you there.
//
//   const b = createBoard(park, { rand })
//   b.place(x, z, ry)                         stood still at (x, z) facing ry
//   b.step(dt, input) → events               input: see INPUT; events: the combo's (tricks.js createCombo().feed)
//   b.state                                  where it is, how it's going, what it's doing
import { nearestOn } from "./park.js";
import { pin as clamp } from "../../helpers.js";
import { FLIPS, FLIP_DIRS, FLIP_UP, GRABS, GRAB_DIRS, GRINDS, GRIND_DIRS, MANUALS, MANUAL_DIRS, SPECIALS, SPECIAL_DIRS } from "./tricks.js";

export const PHYS = {
  g: 9.81,
  hz: 240,
  grass: 0.2, // and what a lawn adds to it
  crr: 0.012, // rolling resistance (urethane on smooth concrete)
  drag: 0.0034, // air: ½ρCdA/m, per metre
  push: 2.6, // m/s² while pushing; Shift: run
  run: 3.4,
  pushMax: 7.0, // m/s: how fast a push can take you on the flat
  runMax: 9.2,
  pump: 5.5, // m/s² at most, pumping down a steep transition (W)
  pushSlope: 0.9, // n.y over which a foot can push (about 25°)
  brake: 4.2,
  turn: 2.6, // rad/s at speed (slower when slow)
  carveMax: 3.2,
  popMin: 2.7, // m/s off the ground: a quick ollie … one crouched the full time
  popMax: 4.7,
  crouchT: 0.32,
  spinMax: 7.6, // rad/s
  spinAcc: 24,
  bodyFlip: 5.4, // rad/s of a body flip
  vertDeg: 58,
  alignDeg: 42, // a landing's spin within this of lined up
  perfectDeg: 11,
  pitchOk: 0.65, // rad: a body flip's end within this of upright
  hardLand: 10.5, // m/s into the ground: a bail (≈ a 5.6 m drop to flat)
  sketchLand: 7.2,
  grindReach: 0.6,
  grindPop: 3.3,
  grindMin: 0.45,
  stepUp: 0.07, // m: a rise steeper than this ahead is a wall
  bailT: 1.5,
  kick: 1.7, // m/s a kick-push adds (Shift: one foot off and back, as a skater pushes)
  kickMax: 9.6, // m/s: as fast as kicking takes you on the flat
  nitroAcc: 9, // m/s² while the board's rocket burns (W W)
  nitroMax: 16,
};

/**
 * The rides (the Send Skate Park and Skate Island): the board, a BMX and a scooter, each its own feel over the same
 * physics. Higher pops and quicker spins than PHYS's real-world numbers: big, readable airs (the tests ride PHYS).
 */
export const RIDES = {
  board: { ...PHYS, popMin: 3.0, popMax: 5.5, spinMax: 9.2, spinAcc: 30, bodyFlip: 6.3 },
  bmx: { ...PHYS, push: 3.2, run: 4.2, pushMax: 8.4, runMax: 11, kick: 2.1, kickMax: 11, crr: 0.009, turn: 2.3, popMin: 3.2, popMax: 6.0, crouchT: 0.36, spinMax: 8.6, spinAcc: 26, bodyFlip: 6.6, hardLand: 12.5, sketchLand: 8.6, grindPop: 3.6 },
  scooter: { ...PHYS, push: 2.8, run: 3.6, pushMax: 7.4, runMax: 9.6, kick: 1.9, crr: 0.011, turn: 3.1, carveMax: 3.6, popMin: 2.9, popMax: 5.1, crouchT: 0.28, spinMax: 9.6, spinAcc: 32, bodyFlip: 6.0 },
};

/** One frame's input (the page's controls, or a test's). steer: + is to the left, the way yaw turns. */
export const INPUT = { steer: 0, push: 0, run: false, jumpHeld: false, eased: false, dirX: 0, dirY: 0, flip: false, grab: false, grind: false, grindTap: false, manual: false, kick: false, nitro: false };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const wrapPi = (a) => { a %= Math.PI * 2; if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
/** A spin (rad) as the nearest half turn it lines up with, and how far off that it is. */
export function halfTurns(spin) {
  const n = Math.round(spin / Math.PI);
  return { n, off: Math.abs(spin - n * Math.PI) };
}

/** A small seeded random (the grind's wobble), so a test rides the same line twice. */
export function seeded(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function createBoard(park, { rand = Math.random, phys = PHYS } = {}) {
  let P = phys;
  const G = P.g;
  const S = {
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    d: [0, 0, 1], // the nose, in the ground's plane
    n: [0, 1, 0], // the ground's normal under you
    sp: 0, // signed speed along d (m/s)
    yaw: 0, // the board's heading on the ground's plan (its nose), for the drawing and the spins
    phase: "ride", // ride | manual | air | grind | bail
    crouch: 0,
    air: null,
    grind: null,
    manual: null,
    bail: null,
    t: 0,
    airN: 0, // airs so far (an entry's air tag)
    lastLand: null,
    rough: false,
    wantManual: 0, // s left of a manual asked for in the air (on landing, you're straight into it)
    wantGrind: 0, // s left of a grind asked for (held or just tapped)
    flipTap: 0, // s since the last flip press (a second quick tap doubles it)
    combo: null,
    special: 0, // the special meter (the page keeps it from the combo: 1 is full)
  };
  const ev = [];
  const surf = {};
  const upd = () => { S.vx = S.sp * S.d[0]; S.vy = S.sp * S.d[1]; S.vz = S.sp * S.d[2]; };
  const yawOf = (v) => Math.atan2(v[0], v[2]);

  function place(x, z, ry = 0, y = null) {
    park.surface(x, z, surf);
    S.x = x; S.z = z; S.y = y ?? surf.h;
    S.n = [surf.nx, surf.ny, surf.nz];
    S.d = norm(project([Math.sin(ry), 0, Math.cos(ry)], S.n)) ?? [Math.sin(ry), 0, Math.cos(ry)];
    S.yaw = ry;
    S.sp = 0;
    S.phase = "ride";
    S.air = S.grind = S.manual = S.bail = null;
    S.crouch = 0;
    upd();
  }
  const project = (v, n) => { const k = dot(v, n); return [v[0] - k * n[0], v[1] - k * n[1], v[2] - k * n[2]]; };
  const rotAbout = (v, n, a) => { const c = Math.cos(a), s = Math.sin(a), b = cross(n, v); return [v[0] * c + b[0] * s, v[1] * c + b[1] * s, v[2] * c + b[2] * s]; };

  function bail(why) {
    if (S.phase === "bail") return;
    ev.push({ type: "bail", why });
    const v = [S.vx, S.vy, S.vz];
    S.bail = { t: 0, why, vx: v[0] * 0.5, vz: v[2] * 0.5, loose: { x: S.x, y: S.y + 0.2, z: S.z, vx: v[0] * 0.8 + (rand() - 0.5) * 2, vy: Math.max(2, Math.abs(v[1]) * 0.3) + 1, vz: v[2] * 0.8 + (rand() - 0.5) * 2, spin: (rand() - 0.5) * 20, roll: 0, rot: 0 } };
    S.phase = "bail";
    S.air = S.grind = S.manual = null;
    S.crouch = 0;
  }

  // --- leaving the ground ---------------------------------------------------------------------------------------
  function takeOff(v, how, steep = null) {
    const vert = steep != null;
    S.air = {
      t: 0,
      n: ++S.airN,
      how, // "ollie" | "lip" | "grind" | "manual"
      vert,
      wall: steep,
      y0: S.y,
      top: S.y,
      spin: 0,
      spinRate: 0,
      pitch: 0,
      pitchRate: 0,
      flip: null, // { id, t, dur }
      flips: [],
      grab: null, // { id, t }
      zones: new Set(),
      yaw0: S.yaw,
      fakie: S.sp < 0,
    };
    if (vert) {
      // a vert air: straight up the wall's own line (nothing out over the deck), a hand's width back over the ramp
      const w = steep;
      const out = v[0] * w[0] + v[2] * w[1];
      v[0] -= out * w[0];
      v[2] -= out * w[1];
      S.x += w[0] * 0.1;
      S.z += w[1] * 0.1;
    }
    S.vx = v[0]; S.vy = v[1]; S.vz = v[2];
    S.phase = "air";
    S.manual = null;
    ev.push({ type: "air", how, vert });
  }

  function pop(how) {
    const k = Math.min(1, S.crouch / P.crouchT);
    const p = P.popMin + (P.popMax - P.popMin) * k;
    const v = [S.sp * S.d[0] + S.n[0] * p, S.sp * S.d[1] + S.n[1] * p, S.sp * S.d[2] + S.n[2] * p];
    S.crouch = 0;
    S.y += 0.02;
    takeOff(v, how);
  }

  // --- the air's tricks -----------------------------------------------------------------------------------------
  function airTricks(h, inp, dir) {
    const A = S.air;
    S.flipTap += h;
    // spin (A, D) and body flips (W, S: only with time in the air to come round)
    const target = inp.steer * P.spinMax;
    const free = Math.abs(inp.steer) < 0.1, acc = (free ? 1.8 : 1) * P.spinAcc * h;
    A.spinRate += Math.max(-acc, Math.min(acc, target - A.spinRate));
    let dSpin = A.spinRate * h;
    // let go of A or D and the rider checks the spin, settling to the nearest half turn the way your shoulders do
    const near = Math.round(A.spin / Math.PI) * Math.PI - A.spin;
    if (free && Math.abs(A.spinRate) < 1.5 && Math.abs(near) < 0.6) dSpin += near * Math.min(1, h * 5);
    A.spin += dSpin;
    S.yaw += dSpin;
    const tLeft = timeToGround();
    // W or S held from the ground (pushing, pumping) doesn't throw a flip: it has to be pressed fresh in the air
    if (A.heldIn === undefined) A.heldIn = Math.abs(inp.push) > 0.3;
    else if (Math.abs(inp.push) < 0.3) A.heldIn = false;
    // (and held a moment, with no board flip going: W or S tapped with J picks the flip trick, not a body flip)
    A.pushT = Math.abs(inp.push) > 0.5 ? (A.pushT ?? 0) + h : 0;
    const flipNow = !A.heldIn && Math.abs(inp.push) > 0.5 && (A.pushT > 0.22 || Math.abs(A.pitchRate) > 1) && (!A.flip || Math.abs(A.pitch) > 0.4) && (tLeft > 0.45 || Math.abs(A.pitch) > 0.4);
    const pt = flipNow ? -Math.sign(inp.push) * P.bodyFlip : 0;
    A.pitchRate += Math.max(-14 * h, Math.min(14 * h, pt - A.pitchRate));
    // with nothing held, a body flip settles to the nearest upright (a whole turn's worth)
    if (!flipNow && Math.abs(A.pitchRate) < 0.5) { const tgt = Math.round(A.pitch / (Math.PI * 2)) * Math.PI * 2; A.pitch += (tgt - A.pitch) * Math.min(1, h * 3); }
    A.pitch += A.pitchRate * h;
    // the board's flip
    if (A.flip) {
      A.flip.t += h;
      if (A.flip.t >= A.flip.dur) {
        const id = A.flip.id;
        A.flips.push(id);
        ev.push({ type: "trick", entry: { id, air: A.n } });
        A.flip = null;
      }
    }
    // a special: flip and grab together with the meter full
    if (inp.flip && inp.grab && S.special >= 1 && !A.flip && !A.grab) {
      const id = SPECIAL_DIRS[dir];
      A.flip = { id, t: 0, dur: SPECIALS[id].dur, special: true };
      ev.push({ type: "special", id });
      ev.push({ type: "flipStart", id });
      return;
    }
    if (inp.flip) {
      if (A.flip && A.flip.t < A.flip.dur * 0.35 && S.flipTap < 0.3 && FLIP_UP[A.flip.id]) {
        // a quick second tap: the bigger trick
        A.flip.id = FLIP_UP[A.flip.id];
        A.flip.dur = FLIPS[A.flip.id].dur;
        ev.push({ type: "flipStart", id: A.flip.id });
      } else if (!A.flip && !A.grab) {
        const id = FLIP_DIRS[dir];
        A.flip = { id, t: 0, dur: FLIPS[id].dur };
        ev.push({ type: "flipStart", id });
      }
      S.flipTap = 0;
    }
    // grabs: held
    if (inp.grab && !A.grab && !A.flip) {
      const id = GRAB_DIRS[dir];
      A.grab = { id, t: 0 };
      ev.push({ type: "grabStart", id });
    }
    if (A.grab) {
      if (inp.grab) A.grab.t += h;
      else letGo();
    }
  }
  function letGo() {
    const A = S.air;
    if (!A?.grab) return;
    ev.push({ type: "trick", entry: { id: A.grab.id, t: Math.round(A.grab.t * 100) / 100, air: A.n } });
    ev.push({ type: "grabEnd", id: A.grab.id });
    A.grab = null;
  }
  /** About how long until you're back on the ground (s), from where you are and how fast you're climbing. */
  function timeToGround() {
    park.surface(S.x, S.z, surf);
    const hgt = S.y - surf.h, vy = S.vy;
    const disc = vy * vy + 2 * G * Math.max(0, hgt);
    return (vy + Math.sqrt(disc)) / G;
  }

  // --- landing ---------------------------------------------------------------------------------------------------
  function land(s, h) {
    const A = S.air, n = [s.nx, s.ny, s.nz], v = [S.vx, S.vy, S.vz];
    const vn = -dot(v, n);
    const vt = project(v, n), vtl = Math.hypot(vt[0], vt[1], vt[2]);
    // how the spin lines up: on a vert air (or straight up and down) with the half turns; otherwise the nose with
    // where you're going on the ground's plan
    const hv = Math.hypot(v[0], v[2]);
    let off, forward;
    if (A.vert || hv < 1.4 || vtl < 1) {
      const ht = halfTurns(A.spin);
      off = ht.off;
      forward = ht.n % 2 === 0 ? !A.fakie : A.fakie; // (an even number of half turns: the way you went up; vert: you come down the other way)
      if (A.vert) forward = !forward;
    } else {
      const dy = wrapPi(S.yaw - yawOf([vt[0], 0, vt[2]]));
      off = Math.min(Math.abs(dy), Math.PI - Math.abs(dy));
      forward = Math.abs(dy) < Math.PI / 2;
    }
    const pitchOff = Math.abs(A.pitch - Math.round(A.pitch / (Math.PI * 2)) * Math.PI * 2);
    let why = null;
    if (A.flip && A.flip.t < A.flip.dur * 0.8) why = "The board was still flipping";
    else if (off > (P.alignDeg * Math.PI) / 180) why = "Landed sideways";
    else if (pitchOff > P.pitchOk) why = A.pitch > 0 ? "Over-rotated the flip" : "Under-rotated the flip";
    else if (vn > P.hardLand) why = "Too big a drop to flat";
    else if (s.rough) why = "Landed on the stairs";
    if (why) {
      S.y = s.h;
      bail(why);
      return;
    }
    // a late grab and a flip that just got round: sketchy, not a bail
    const late = A.flip ? 1 : 0;
    if (A.grab) letGo();
    if (A.flip) { A.flips.push(A.flip.id); ev.push({ type: "trick", entry: { id: A.flip.id, air: A.n } }); A.flip = null; }
    // the air's own entries: a spin, body flips, the air itself, the gaps cleared
    const ht = halfTurns(A.spin);
    if (Math.abs(ht.n) >= 1) ev.push({ type: "trick", entry: { id: "spin", deg: Math.abs(ht.n) * 180, fs: A.spin > 0, air: A.n } });
    const flipsN = Math.round(A.pitch / (Math.PI * 2));
    if (flipsN !== 0) ev.push({ type: "trick", entry: { id: flipsN < 0 ? "backflip" : "frontflip", n: Math.abs(flipsN), air: A.n } });
    const height = A.top - A.y0;
    const anything = A.flips.length || Math.abs(ht.n) || flipsN;
    if ((A.vert && height > 0.8) || height > 1.8) ev.push({ type: "trick", entry: { id: "air", h: Math.round(height * 10) / 10, vert: A.vert, air: A.n } });
    else if (A.how === "ollie" && !anything && A.t > 0.42) ev.push({ type: "trick", entry: { id: "ollie", air: A.n } });
    for (const zid of A.zones) {
      const zn = park.zones.find((z) => z.id === zid);
      if (zn && !(S.x >= zn.x0 && S.x <= zn.x1 && S.z >= zn.z0 && S.z <= zn.z1)) ev.push({ type: "trick", entry: { id: "gap", zone: zn.id, name: zn.name, pts: zn.bonus, air: A.n } });
    }
    // the landing's quality
    const perfect = off < (P.perfectDeg * Math.PI) / 180 && vn < P.sketchLand && !late;
    const sketchy = late || vn > P.sketchLand || off > ((P.alignDeg - 12) * Math.PI) / 180;
    const factor = sketchy ? 0.75 : 1;
    if (perfect && anything) ev.push({ type: "trick", entry: { id: "perfect", air: A.n } });
    // back on the board: along the ground, the way the board points
    const dir = norm(vtl > 0.05 ? vt : project([Math.sin(S.yaw), 0, Math.cos(S.yaw)], n)) ?? [0, 0, 1];
    const keep = sketchy ? 0.88 : 0.97;
    S.d = forward ? dir : [-dir[0], -dir[1], -dir[2]];
    S.sp = (forward ? 1 : -1) * vtl * keep;
    S.n = n;
    S.y = s.h;
    S.yaw = yawOf(S.d[1] > 0.97 || S.d[1] < -0.97 ? [Math.sin(S.yaw), 0, Math.cos(S.yaw)] : S.d);
    S.phase = "ride";
    S.lastLand = { quality: sketchy ? "sketchy" : perfect ? "perfect" : "clean", vn, off, air: A.n, height };
    S.air = null;
    ev.push({ type: "land", quality: S.lastLand.quality, factor, air: A.n, height });
    upd();
    if (S.wantManual > 0) startManual(MANUAL_DIRS[""]);
  }

  // --- grinds --------------------------------------------------------------------------------------------------
  function tryGrind(dir) {
    if (S.air && S.air.t < 0.08) return false; // (not the same instant you popped)
    const near = park.linesNear(S.x, S.z, 1.5);
    let best = null, bd = P.grindReach;
    const v = [S.vx, S.vy, S.vz];
    for (const L of near) {
      const r = nearestOn(L, S.x, S.y, S.z);
      if (r.d > bd || S.y < r.q[1] - 0.3 || S.vy > 1.5) continue;
      if (r.s < 0.15 || r.s > L.len - 0.15) continue;
      const along = dot(v, L.d);
      if (Math.abs(along) < 0.7 && L.kind !== "coping") continue;
      best = { L, r, along };
      bd = r.d;
    }
    if (!best) return false;
    const { L, r, along } = best;
    const id = GRIND_DIRS[dir];
    const speed = Math.max(Math.abs(along), Math.hypot(S.vx, S.vz) * 0.35, 1.2);
    if (S.air?.flip) { if (S.air.flip.t < S.air.flip.dur * 0.8) { bail("Flipped into the rail"); return true; } }
    if (S.air) { letGo(); finishAirInto(); }
    S.grind = { L, s: r.s, dir: along >= 0 ? 1 : -1, sp: speed, id, t: 0, bal: (rand() - 0.5) * 0.2, bv: (rand() - 0.5) * 0.6 };
    S.phase = "grind";
    S.air = null;
    S.x = r.q[0]; S.y = r.q[1]; S.z = r.q[2];
    S.yaw = yawOf([L.d[0] * S.grind.dir, 0, L.d[2] * S.grind.dir]) + (GRINDS[id].slide ? Math.PI / 2 : 0);
    ev.push({ type: "carry" });
    ev.push({ type: "start", key: "grind", entry: { id, t: 0 }, line: L.kind });
    return true;
  }
  /** The air's spin and flips end where a grind or a manual picks the line up (no landing to judge). */
  function finishAirInto() {
    const A = S.air;
    const ht = halfTurns(A.spin);
    if (Math.abs(ht.n) >= 1) ev.push({ type: "trick", entry: { id: "spin", deg: Math.abs(ht.n) * 180, fs: A.spin > 0, air: A.n } });
  }
  function grindStep(h, inp, dir) {
    const g = S.grind, L = g.L;
    const def = GRINDS[g.id];
    const along = -G * L.d[1] * g.dir;
    g.sp += (along - def.fric - P.drag * g.sp * g.sp) * h;
    g.t += h;
    // balance: it wanders more the longer you hold it; A and D bring it back
    const instab = 1.4 + g.t * 0.5;
    g.bv += (g.bal * instab + (rand() - 0.5) * 3.2) * h - inp.steer * 4.2 * h;
    g.bv *= 1 - 0.6 * h;
    g.bal += g.bv * h;
    ev.push({ type: "hold", key: "grind", t: Math.round(g.t * 100) / 100 });
    if (Math.abs(g.bal) >= 1) return bail("Lost balance on the grind");
    // another trick on the same line (the grind button with a new direction)
    if (inp.grindTap && GRIND_DIRS[dir] !== g.id && g.t > 0.15) {
      ev.push({ type: "end", key: "grind" });
      g.id = GRIND_DIRS[dir];
      g.t = 0;
      ev.push({ type: "start", key: "grind", entry: { id: g.id, t: 0 }, line: L.kind });
    }
    g.s += g.dir * g.sp * h;
    const q = [L.a[0] + L.d[0] * g.s, L.a[1] + L.d[1] * g.s, L.a[2] + L.d[2] * g.s];
    S.x = q[0]; S.y = q[1]; S.z = q[2];
    const v = [L.d[0] * g.dir * g.sp, L.d[1] * g.dir * g.sp, L.d[2] * g.dir * g.sp];
    S.vx = v[0]; S.vy = v[1]; S.vz = v[2];
    const off = (pv, how) => {
      ev.push({ type: "end", key: "grind" });
      S.grind = null;
      // off a coping: back down into the ramp it faces
      if (L.kind === "coping" && L.wall) { pv[0] += L.wall[0] * 1.2; pv[2] += L.wall[1] * 1.2; }
      takeOff(pv, how);
    };
    if (g.sp < P.grindMin) return off([v[0], v[1] + 0.3, v[2]], "grind");
    if (g.s <= 0 || g.s >= L.len) return off([v[0], v[1] + 0.4, v[2]], "grind");
    if (S.jumpUp) {
      S.crouch = Math.max(S.crouch, P.crouchT * 0.6);
      return off([v[0], v[1] + P.grindPop, v[2]], "grind");
    }
  }

  // --- manuals --------------------------------------------------------------------------------------------------
  function startManual(id) {
    S.manual = { id, t: 0, bal: (rand() - 0.5) * 0.2, bv: (rand() - 0.5) * 0.4 };
    S.phase = "manual";
    S.wantManual = 0;
    ev.push({ type: "carry" });
    ev.push({ type: "start", key: "manual", entry: { id, t: 0 } });
  }
  function endManual() {
    if (!S.manual) return;
    ev.push({ type: "end", key: "manual" });
    ev.push({ type: "land", factor: 1 });
    S.manual = null;
    S.phase = "ride";
  }

  // --- on the ground ----------------------------------------------------------------------------------------------
  function rideStep(h, inp, dir) {
    // the ground under you
    let n = S.n;
    let d = S.d;
    // turning: the trucks (A, D), and gravity across the board carving it downhill
    const asp = Math.abs(S.sp);
    const rate = Math.min(P.turn, 0.9 + asp * 0.45) * (S.crouch > 0 ? 0.8 : 1);
    let om = inp.steer * rate;
    const b = cross(n, d), gl = -G * b[1];
    om += Math.max(-P.carveMax, Math.min(P.carveMax, (Math.sign(S.sp || 1) * gl) / Math.max(asp, 1.5)));
    d = rotAbout(d, n, om * h);
    // speed: gravity along the board, rolling resistance, the air
    S.sp += -G * d[1] * h;
    S.lawn = S.y < 0.02 && S.y > -0.02 && park.slabAt(S.x, S.z) < 0; // (grass drags at the wheels)
    const fr = (P.crr + (S.lawn ? P.grass : 0)) * G * Math.max(0.2, n[1]) + P.drag * S.sp * S.sp;
    if (asp > 0.02) S.sp -= Math.sign(S.sp) * Math.min(asp, fr * h);
    // pushing and braking (not while balancing a manual: W and S balance it)
    if (S.phase === "ride") {
      if (inp.push > 0.2 && n[1] > P.pushSlope && S.crouch === 0) {
        const max = inp.run ? P.runMax : P.pushMax, acc = inp.run ? P.run : P.push;
        if (asp < max) S.sp += (S.sp < -0.05 ? -1 : 1) * acc * inp.push * h;
      } else if (inp.push > 0.2 && n[1] < 0.97 && asp > 1 && S.sp * d[1] < 0) {
        // pumping a transition: pressing down into the curve on the way down adds speed, as it does for real
        S.sp += Math.sign(S.sp) * P.pump * Math.sqrt(1 - n[1]) * inp.push * h;
      } else if (inp.push < -0.2 && asp > 0) S.sp -= Math.sign(S.sp) * Math.min(asp, P.brake * -inp.push * h);
      // a kick-push (Shift): one foot down and back, a shove at a time, on ground flat enough to reach
      if (inp.kick && n[1] > P.pushSlope && S.crouch === 0 && asp < P.kickMax) {
        S.sp += (S.sp < -0.05 ? -1 : 1) * Math.min(P.kick, P.kickMax - asp);
        ev.push({ type: "kick" });
      }
    }
    // the rocket (W W): it shoves you on wherever the wheels are down
    if (inp.nitro && (P.nitroMax ?? 0) > 0) {
      const a = Math.abs(S.sp);
      if (a < P.nitroMax) S.sp += (S.sp < -0.05 ? -1 : 1) * P.nitroAcc * h;
    }
    if (S.phase === "ride") {
      // (pushing's done above)
    } else if (S.manual) {
      const m = S.manual;
      m.t += h;
      const instab = 1.2 + m.t * 0.35;
      m.bv += (m.bal * instab + (rand() - 0.5) * 2.6) * h + inp.push * 4 * h * (m.id === "noseManual" ? -1 : 1);
      m.bv *= 1 - 0.6 * h;
      m.bal += m.bv * h;
      ev.push({ type: "hold", key: "manual", t: Math.round(m.t * 100) / 100 });
      if (Math.abs(m.bal) >= 1) return bail("Lost the manual");
      if (asp < 0.6) endManual();
    }
    // crouch and pop
    if (inp.jumpHeld) S.crouch += h;
    // move along the board
    const vy0 = S.sp * d[1];
    const nx = S.x + S.sp * d[0] * h, nz = S.z + S.sp * d[2] * h, yb = S.y + vy0 * h;
    park.surface(nx, nz, surf);
    if (surf.h > yb + P.stepUp && surf.h > S.y + P.stepUp) {
      // a wall ahead (a box's side, a ledge, a ramp's side): stopped, or thrown off if it was fast
      const piece = surf.piece;
      const wn = piece ? piece.wallNormal(S.x, S.z) : [-d[0], -d[2]];
      const into = -(S.sp * d[0] * wn[0] + S.sp * d[2] * wn[1]);
      if (into > 3.2) return bail("Hit the wall");
      S.sp *= -0.25;
      S.d = d;
      upd();
      return;
    }
    if (S.jumpUp && S.crouch > 0) {
      S.d = d;
      return pop(S.manual ? "manual" : "ollie");
    }
    // the ground falls away (a lip, a coping, an edge), or turns away more sharply than the board can follow (the
    // coping at a quarter pipe's top, the edge of a bank): flying
    const n2a = [surf.nx, surf.ny, surf.nz];
    if (surf.h < yb - 0.03 || (asp > 2 && dot(d, n2a) * Math.sign(S.sp || 1) > 0.25)) {
      // the ground fell away (a lip, a coping, an edge): flying
      const v = [S.sp * d[0], S.sp * d[1], S.sp * d[2]];
      const steep = n[1] < Math.cos((P.vertDeg * Math.PI) / 180) ? norm([n[0], 0, n[2]]) : null;
      S.x = nx; S.z = nz; S.y = yb;
      S.d = d;
      if (S.manual) { ev.push({ type: "end", key: "manual" }); S.manual = null; }
      takeOff(v, "lip", steep ? [steep[0], steep[2]] : null);
      return;
    }
    // still on it: onto the new ground's plane
    S.x = nx; S.z = nz; S.y = surf.h;
    const n2 = [surf.nx, surf.ny, surf.nz];
    const d2 = norm(project(d, n2));
    if (d2) d = d2;
    S.n = n2;
    S.d = d;
    S.rough = surf.rough;
    if (surf.rough && asp > 1) return bail("Rolled down the stairs");
    if (d[1] < 0.97 && d[1] > -0.97) S.yaw = yawOf(d);
    upd();
    // a manual asked for on the ground
    if (inp.manual && !S.manual && S.phase === "ride" && asp > 1) startManual(MANUAL_DIRS[dir]);
  }

  // --- the air ---------------------------------------------------------------------------------------------------
  function airStep(h, inp, dir) {
    const A = S.air;
    A.t += h;
    // gravity and the air
    const v = Math.hypot(S.vx, S.vy, S.vz), k = P.drag * v * h;
    S.vx -= S.vx * k; S.vy -= S.vy * k + G * h; S.vz -= S.vz * k;
    airTricks(h, inp, dir);
    if (S.phase !== "air") return;
    const ox = S.x, oz = S.z, oy = S.y;
    const nx = S.x + S.vx * h, ny = S.y + S.vy * h, nz = S.z + S.vz * h;
    A.top = Math.max(A.top, ny);
    for (const zn of park.zones) if (zn.gap && nx >= zn.x0 && nx <= zn.x1 && nz >= zn.z0 && nz <= zn.z1) A.zones.add(zn.id);
    // a grind wanted: onto a line within reach
    if (S.wantGrind > 0 && S.vy < 1.5) {
      S.x = nx; S.y = ny; S.z = nz;
      if (tryGrind(dir)) return;
      S.x = ox; S.y = oy; S.z = oz;
    }
    park.surface(nx, nz, surf);
    if (surf.h > oy + 0.2 && surf.h > ny) {
      // into the side of something (a box, a ramp's side or back): knocked off it
      const wn = surf.piece ? surf.piece.wallNormal(ox, oz) : [-(S.vx), -(S.vz)];
      const l = Math.hypot(wn[0], wn[1]) || 1, ux = wn[0] / l, uz = wn[1] / l;
      const into = -(S.vx * ux + S.vz * uz);
      if (into > 4) return bail("Flew into the wall");
      if (into > 0) { S.vx += ux * into * 1.3; S.vz += uz * into * 1.3; }
      S.y = ny;
      return;
    }
    if (ny <= surf.h) {
      S.x = nx; S.z = nz;
      return land({ ...surf }, h);
    }
    S.x = nx; S.y = ny; S.z = nz;
  }

  function bailStep(h) {
    const B = S.bail;
    B.t += h;
    // you: a slide and a tumble along the ground; the board: off on its own
    park.surface(S.x, S.z, surf);
    S.x += B.vx * h; S.z += B.vz * h;
    B.vx *= 1 - 2.5 * h; B.vz *= 1 - 2.5 * h;
    park.surface(S.x, S.z, surf);
    S.y = Math.max(surf.h, S.y + Math.min(0, S.vy) * h);
    S.vy -= G * h;
    if (S.y <= surf.h) (S.y = surf.h), (S.vy = 0);
    const L = B.loose;
    L.vy -= G * h; L.x += L.vx * h; L.y += L.vy * h; L.z += L.vz * h; L.rot += L.spin * h;
    const lh = park.heightAt(L.x, L.z);
    if (L.y < lh + 0.05) { L.y = lh + 0.05; L.vy = Math.abs(L.vy) * 0.3; L.vx *= 0.7; L.vz *= 0.7; L.spin *= 0.6; }
    if (B.t >= P.bailT) recover();
  }
  /** Back on your board after a bail: where you came to rest, or the flat nearest it if that's a steep wall. */
  function recover() {
    let x = S.x, z = S.z;
    park.surface(x, z, surf);
    if (surf.ny < 0.94 || surf.rough) {
      let best = null;
      for (let r = 1; r <= 14 && !best; r += 1) for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        park.surface(px, pz, surf);
        if (surf.ny > 0.995 && !surf.rough && park.inside(px, pz)) { best = [px, pz]; break; }
      }
      if (best) [x, z] = best;
    }
    place(x, z, S.yaw);
    ev.push({ type: "recover" });
  }

  /** The fence round the park, however high you come at it: rolling you slide along it, flying you drop back off it. */
  function hold([x0, z0, x1, z1], m = 0.45) {
    const ux = S.x < x0 + m ? 1 : S.x > x1 - m ? -1 : 0, uz = S.z < z0 + m ? 1 : S.z > z1 - m ? -1 : 0;
    if (!ux && !uz) return;
    S.x = clamp(S.x, x0 + m, x1 - m), S.z = clamp(S.z, z0 + m, z1 - m);
    if (S.phase === "bail") { if (ux * S.bail.vx < 0) S.bail.vx = 0; if (uz * S.bail.vz < 0) S.bail.vz = 0; return; }
    const back = (v, u) => (u && v * u < 0 ? -v * 0.25 : v);
    if (S.phase === "air") { S.vx = back(S.vx, ux), S.vz = back(S.vz, uz); return; }
    const vx = back(S.sp * S.d[0], ux), vz = back(S.sp * S.d[2], uz), sp = Math.hypot(vx, vz), way = Math.sign(S.sp) || 1;
    if (Math.abs(S.sp) - sp > 5) return bail("Into the fence");
    if (sp > 0.05) S.d = [(way * vx) / sp, 0, (way * vz) / sp], S.yaw = yawOf(S.d);
    S.sp = way * sp;
    upd();
  }

  function step(dt, inp = INPUT) {
    ev.length = 0;
    const n = Math.max(1, Math.min(24, Math.ceil(dt * P.hz)));
    const h = dt / n;
    const dir = (inp.dirX || inp.dirY) ? dirFrom(inp.dirX, inp.dirY) : "";
    // the presses (once each frame): flip, grab held, grind (held or tapped: a short while to find a line), manual
    S.wantGrind = inp.grind || inp.grindTap ? 0.28 : Math.max(0, S.wantGrind - dt);
    if (inp.manual && S.phase === "air") S.wantManual = 0.6;
    else S.wantManual = Math.max(0, S.wantManual - dt);
    const jumpUp = S.jumpWas && !inp.jumpHeld && !inp.eased;
    if (inp.eased) S.crouch = 0; // (up out of a crouch gently: no pop)
    S.jumpWas = inp.jumpHeld;
    for (let i = 0; i < n; i++) {
      S.t += h;
      S.jumpUp = jumpUp && i === 0;
      const one = i === 0 ? inp : { ...inp, flip: false, grindTap: false, manual: false, kick: false };
      switch (S.phase) {
        case "ride":
        case "manual":
          rideStep(h, one, dir);
          break;
        case "air":
          airStep(h, one, dir);
          break;
        case "grind":
          grindStep(h, one, dir);
          break;
        case "bail":
          bailStep(h);
          break;
      }
      if (park.fence) hold(park.fence);
    }
    if (S.phase !== "ride" && S.phase !== "manual") S.crouch = S.phase === "grind" && inp.jumpHeld ? S.crouch + dt : 0;
    S.jumpUp = false;
    return ev.slice();
  }

  return {
    state: S,
    place,
    step,
    bail,
    /** Ride another way (physics.js RIDES: the board, a BMX, a scooter): its pushes, pops and spins from now on. */
    setPhys(p) { P = p; },
    get phys() { return P; },
    /** The board's speed (m/s, never negative). */
    get speed() { return S.phase === "grind" ? S.grind.sp : Math.hypot(S.vx, S.vy, S.vz); },
  };
}

/** The stick as a trick direction (tricks.js dirOf, re-exported for the page). */
function dirFrom(x, y) {
  const dead = 0.38, hh = x > dead ? "r" : x < -dead ? "l" : "", v = y > dead ? "u" : y < -dead ? "d" : "";
  return v + hh;
}

/**
 * How the board and you sit, for the drawing: the board's yaw, its pitch and roll along the ground (or the air's lean),
 * the flip's turns so far (roll, shove, pitch in turns), your body's flip and spin.
 */
export function poseOf(S) {
  const out = { yaw: S.yaw, pitch: 0, roll: 0, flipRoll: 0, flipShove: 0, flipPitch: 0, body: 0, grab: null, crouch: Math.min(1, S.crouch / PHYS.crouchT) };
  const n = S.n;
  if (S.phase === "ride" || S.phase === "manual" || S.phase === "bail") {
    const f = [Math.sin(S.yaw), 0, Math.cos(S.yaw)], r = [Math.cos(S.yaw), 0, -Math.sin(S.yaw)];
    out.pitch = -Math.atan2(f[0] * n[0] + f[2] * n[2], n[1]);
    out.roll = Math.atan2(r[0] * n[0] + r[2] * n[2], n[1]);
    // on a wall too steep to read a yaw from: the nose up or down the wall
    if (Math.abs(S.d[1]) > 0.5) out.pitch = Math.asin(Math.max(-1, Math.min(1, S.d[1]))) * (S.sp >= 0 ? 1 : 1);
    if (S.manual) out.pitch += (S.manual.id === "noseManual" ? -0.32 : 0.32) + S.manual.bal * 0.12;
  } else if (S.phase === "air") {
    const A = S.air;
    const hv = Math.hypot(S.vx, S.vz);
    out.pitch = A.vert ? Math.atan2(S.vy, Math.max(0.8, hv)) * 0.5 : Math.atan2(S.vy, Math.max(2, hv)) * 0.35;
    out.body = A.pitch;
    if (A.flip) {
      const def = FLIPS[A.flip.id] ?? SPECIALS[A.flip.id], k = Math.min(1, A.flip.t / A.flip.dur);
      out.flipRoll = def.roll * k;
      out.flipShove = def.shove * k;
      out.flipPitch = def.pitch * k;
    }
    out.grab = A.grab?.id ?? null;
  } else if (S.phase === "grind") {
    out.pitch = Math.atan2(S.grind.L.d[1] * S.grind.dir, Math.hypot(S.grind.L.d[0], S.grind.L.d[2]));
    out.roll = S.grind.bal * 0.25;
  }
  return out;
}

export { GRABS, MANUALS };
