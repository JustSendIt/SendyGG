// The Universe's combat, the pure part (no DOM, no three.js; node tests import it). The numbers every fight shares
// live in realm/citadel/combat-math.js (damage, posture, the parry and dodge windows, knockback by mass, splat,
// swept arcs, ballistics); this file is the fighter on top of them: stamina and mana, the roll's i-frames, the guard
// (held), a blow on you resolved into dodge, parry, block, a broken guard or a hit, the combo and its swings sweeping
// frame by frame, lock-on and soft aim, a body knocked flying into a wall, and the animation codes others see.
//
// Space: in the Sendlands world metres are land tiles, so every realm number (reach, knockback in tiles a second)
// is used as metres here unchanged.
import * as CM from "../../../realm/citadel/combat-math.js";
import { easeOut } from "../../helpers.js";

export { CM };

export const TUNE = {
  stamina: 100,
  staminaRegen: 32, // a second, once nothing has spent it for staminaDelay
  staminaDelay: 0.5,
  dodgeCost: 25,
  blockCost: 10,
  chargeCost: 20,
  roll: 0.26, // s of the roll's burst (the player's own dodge speed, 15 m/s: about 3.9 m)
  rollCool: 0.42, // s before the next roll
  iframes: 280, // ms a roll can't be hit (the Sendlands: their rules' perfectDodgeMs)
  guardReady: 650, // ms between two parry windows (a guard pressed again sooner still blocks)
  guardTap: 450, // ms a tapped guard stays up (held, it stays up while held)
  guardWalk: 0.45, // × your speed with the guard up
  mana: 100,
  manaRegen: 12.5, // a second (empty to full in 8 s)
  lockRange: 14,
  lockBreak: 18,
  hurtInv: 0.9, // s you can't be hurt again after a hit
  parryInv: 0.5,
  riposteMs: 1800,
  slowWorld: 0.28, // the world's speed in a perfect dodge's slow time (yours stays 1)
  slowCool: 1600,
  regenDelay: 6, // s after a hit before health comes back
  regenPct: 2, // % of max health a second (3× in a safe place)
  hurtPush: 9.4, // m/s a blow throws you, for 0.16 s
};

/** A fighter's state: one plain object, every field a number or a small object (nothing allocated per frame). */
export function createFighter({ hp = 100, stamina = TUNE.stamina, mana = TUNE.mana } = {}) {
  return {
    hp,
    stamina,
    staminaAt: -1e9, // ms: last spent
    mana,
    inv: 0, // s of invulnerability left
    posture: { v: 0, at: 0, stunUntil: 0, breaks: 0 },
    roll: { at: -1e9, until: 0, t: 0, cool: 0 },
    guard: { at: -1e9, until: 0, ready: 0, held: false },
    slow: { until: 0, ready: 0, count: 0 },
    riposte: { m: null, until: 0 },
    combo: { n: 0, at: -1e9, queued: 0 },
    hold: { on: false, at: 0, src: null, full: false, cancelled: false },
    lastHitAt: -1e9,
    cheatAt: -1e9,
  };
}

/** Spend stamina: false (and nothing spent) when there isn't enough. */
export function spend(f, n, now) {
  if (f.stamina < n) return false;
  f.stamina -= n;
  f.staminaAt = now;
  return true;
}
/** Stamina and mana come back on their own. */
export function regen(f, dt, now, { staminaPct = 0, manaPct = 0, manaMul = 1 } = {}) {
  if (now - f.staminaAt > TUNE.staminaDelay * 1000) f.stamina = Math.min(TUNE.stamina, f.stamina + dt * TUNE.staminaRegen * (1 + staminaPct / 100));
  f.mana = Math.min(TUNE.mana, f.mana + dt * TUNE.manaRegen * manaMul * (1 + manaPct / 100));
}

export const rolling = (f, now) => now < f.roll.until;
export const stunned = (f, now) => now < f.posture.stunUntil;
export const slowmo = (f, now) => now < f.slow.until;
/** The world's speed now (a perfect dodge slows everything but you). */
export const worldScale = (f, now) => (now < f.slow.until ? TUNE.slowWorld : 1);

/** Start a roll at `now`: i-frames for `iframes` ms. */
export function startRoll(f, now, iframes = TUNE.iframes) {
  f.roll.at = now;
  f.roll.until = now + iframes;
  f.roll.t = TUNE.roll;
  f.roll.cool = TUNE.roll + TUNE.rollCool;
  f.combo.n = 0;
  f.combo.queued = 0;
  f.hold.on = false;
}
/** Raise the guard (a press): a new parry window if it's ready, else it only blocks. */
export function raiseGuard(f, now, held = true) {
  const g = f.guard;
  if (now >= g.ready) {
    g.at = now;
    g.ready = now + TUNE.guardReady;
  } else if (now - g.at > TUNE.guardTap + TUNE.guardReady) g.at = now - 10000; // (blocks, no parry window)
  g.held = held;
  g.until = held ? Infinity : now + TUNE.guardTap;
}
export function lowerGuard(f, now) {
  f.guard.held = false;
  f.guard.until = Math.min(f.guard.until, now);
}
export const guarding = (f, now) => now <= f.guard.until;
/** Your guard gives way: a second you can't block, roll or swing. */
export function breakGuard(f, now) {
  f.posture.v = 0;
  f.posture.stunUntil = now + 1000;
  f.posture.breaks++;
  f.guard.until = 0;
  f.guard.held = false;
  f.guard.at = -1e9;
  f.guard.ready = now + 1000;
}

/**
 * A blow (or a shot) on you, resolved. o: { raw (its power), def (yours), maxHp, element, unblockable, projectile,
 * parryMs, perfectDodgeMs, blockCost, postureMax, ward (a ward ready eats it), safe }. Returns
 * { res: 'safe'|'inv'|'dodge'|'parry'|'ward'|'block'|'broken'|'hit', dmg, perfectDodge }, and updates f (hp, stamina,
 * posture, inv, slow time). Exactly the realm's hurtPlayer, minus the effects (the host draws those).
 */
export function resolveStrike(f, now, o = {}) {
  const out = { res: "hit", dmg: 0, perfectDodge: false };
  if (o.safe) return ((out.res = "safe"), out);
  if (f.inv > 0 && !o.ignoreInv) return ((out.res = "inv"), out);
  const pdMs = o.perfectDodgeMs ?? TUNE.iframes;
  if (rolling(f, now)) {
    out.res = "dodge";
    if (CM.perfectDodge(f.roll.at, now, pdMs) && now >= f.slow.ready) {
      out.perfectDodge = true;
      const ms = o.slowmoMs ?? CM.RULES.slowmoMs;
      f.slow.until = now + ms;
      f.slow.ready = now + ms + TUNE.slowCool;
      f.slow.count++;
      f.roll.until = Math.max(f.roll.until, now + ms);
    }
    return out;
  }
  const raw = Math.max(0, o.raw ?? 0);
  const grade = o.unblockable ? null : CM.parryGrade(f.guard.at, now, { parryMs: o.parryMs ?? CM.RULES.parryMs, guardUntil: f.guard.until });
  if (grade === "perfect") {
    f.inv = TUNE.parryInv;
    out.res = "parry";
    return out;
  }
  if (o.ward) {
    f.inv = TUNE.hurtInv;
    f.lastHitAt = now;
    out.res = "ward";
    return out;
  }
  const maxHp = Math.max(1, o.maxHp ?? 100);
  let dmg = CM.damage(raw, o.def ?? 0, { element: o.element, roll: o.roll });
  const cost = o.blockCost ?? TUNE.blockCost;
  if (grade === "block" && f.stamina >= cost) {
    const full = dmg;
    dmg = Math.max(1, Math.ceil(dmg * 0.3));
    f.stamina -= cost;
    f.staminaAt = now;
    out.blocked = full - dmg;
    const r = CM.postureHit(f.posture.v, CM.blockPosture(full, maxHp), o.postureMax ?? CM.RULES.postureMax);
    f.posture.v = r.value;
    f.posture.at = now;
    if (r.broken) {
      breakGuard(f, now);
      dmg = Math.ceil(full * 0.6);
      out.res = "broken";
    } else out.res = "block";
  }
  f.hp = Math.max(0, f.hp - dmg);
  if (f.hp <= 0 && o.cheatDeath && now - f.cheatAt > 3600000) {
    f.hp = 1;
    f.cheatAt = now;
    out.cheated = true;
  }
  f.inv = TUNE.hurtInv;
  f.lastHitAt = now;
  f.combo.n = 0;
  f.hold.on = false;
  out.dmg = dmg;
  return out;
}

/**
 * The next swing: the combo's step (a press 150 to 650 ms after the last carries it on; the third is the heavy one)
 * or an aerial cut in the air. w: the weapon's weight 0..1. Returns { step, mv, prof, cd, heavy, air }.
 */
export function nextSwing(f, now, { w = 0.3, air = false, comboSpeedPct = 0 } = {}) {
  let step = 0;
  if (!air) {
    step = CM.comboStep(f.combo.n, now - f.combo.at);
    f.combo.n = step;
    f.combo.at = now;
    f.combo.queued = 0;
  }
  const prof = CM.swingOf(w), mv = air ? CM.AERIAL : CM.COMBO[step];
  const cd = [0.26, 0.28, 0.5][step] * (0.8 + 0.4 * w) * (1 - comboSpeedPct / 100);
  return { step, mv, prof, cd, heavy: step === 2 && !air, air };
}

/** A swing in flight: { aim, a0, a1, t (from -windup), dur, reach }. */
export function makeSweep(aim, mv, prof, extraReach = 0) {
  return { aim, a0: aim + mv.from, a1: aim + mv.to, t: -prof.windup, dur: prof.active * (mv.time || 1), reach: prof.reach + (mv.reach || 0) + extraReach };
}
/**
 * Advances a swing by dt. Returns the slice of arc its blade swept this frame ([b0, b1] in out), or null while it
 * winds up; s.done once it's spent. Each frame tests only the slice it swept, so a quick blade can't skip a foe.
 */
export function sweepStep(s, dt, out = [0, 0]) {
  const t0 = s.t;
  s.t += dt;
  s.done = s.t >= s.dur;
  if (s.t <= 0) return null;
  const f0 = easeOut(Math.max(0, Math.min(1, t0 / s.dur))), f1 = easeOut(Math.max(0, Math.min(1, s.t / s.dur)));
  out[0] = s.a0 + (s.a1 - s.a0) * f0;
  out[1] = s.a0 + (s.a1 - s.a0) * f1;
  return out;
}

/** The roll's way (an angle): where you steer (move: the input, relative to the camera at camYaw), else your facing;
 *  a sidestep (side -1 left, 1 right) goes across the camera's view. */
export function rollAngle(mx, my, camYaw, heading, side = 0) {
  if (side) return Math.atan2(Math.cos(camYaw) * side, -Math.sin(camYaw) * side);
  if (Math.hypot(mx, my) < 0.2) return heading;
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  return Math.atan2(mx * rx + my * fx, mx * rz + my * fz);
}

/** Lock-on: the target you're most nearly facing or looking at, within range (targets: [{ x, z }]). */
export function pickLock(px, pz, heading, camYaw, targets, range = TUNE.lockRange) {
  let best = null, bestScore = Infinity;
  const look = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
  for (const t of targets) {
    const dx = t.x - px, dz = t.z - pz, d = Math.hypot(dx, dz);
    if (d > range || d < 0.2) continue;
    const at = Math.atan2(dx, dz);
    const off = Math.min(Math.abs(CM.wrap(at - look)), Math.abs(CM.wrap(at - heading)));
    const score = d * 0.12 + off * 1.4;
    if (score < bestScore) (bestScore = score), (best = t);
  }
  return best;
}
/** Soft aim: the target within `cone` of a line from (ox, oz) along (dx, dz) and within range, mostly by angle. */
export function assist(ox, oz, dx, dz, range, targets, cone = 0.4) {
  const facing = Math.atan2(dx, dz);
  let best = null, bestScore = Infinity;
  for (const t of targets) {
    const tx = t.x - ox, tz = t.z - oz, d = Math.hypot(tx, tz);
    if (d < 0.3 || d > range) continue;
    const off = Math.abs(CM.wrap(Math.atan2(tx, tz) - facing));
    if (off > cone) continue;
    const score = off * 4 + d * 0.05;
    if (score < bestScore) (bestScore = score), (best = t);
  }
  return best;
}

/**
 * One frame of a body knocked flying (m.kvx, m.kvz m/s; m.kb 1 while it flies): friction bleeds the speed. free(x, z)
 * says where it may be. Returns the speed it hit something solid at (a splat when ≥ CM.SPLAT_MIN), else 0. It moves
 * m.x, m.z itself.
 */
export function knockStep(m, dt, free) {
  if (!(m.kb > 0)) return 0;
  const sp = Math.hypot(m.kvx, m.kvz), nx = m.x + m.kvx * dt, nz = m.z + m.kvz * dt;
  if (!free(nx, nz)) {
    m.kb = 0;
    m.kvx = m.kvz = 0;
    return sp;
  }
  m.x = nx;
  m.z = nz;
  const k = Math.exp(-CM.KB_FRICTION * dt);
  m.kvx *= k;
  m.kvz *= k;
  if (sp * k < 0.5) m.kb = 0;
  return 0;
}

/** Knock a body: an impulse over its mass gives its speed (none past a giant's guard). */
export function shoveBody(m, ux, uz, impulse, mass, power = 0) {
  const sp = CM.knock(impulse, mass);
  if (sp < 0.4) return 0;
  m.kvx = ux * sp;
  m.kvz = uz * sp;
  m.kb = 1;
  m.kbPow = power;
  m.bumped = null;
  return sp;
}

/** What other players see (the world socket's animation codes, game/meta/world.mjs ANIMS 70–79). */
export const FIGHT_ANIM = { light: 70, light2: 71, heavy: 72, charge: 73, aerial: 74, cast: 75, guard: 76, roll: 77, hurt: 78, down: 79 };
export const FIGHT_KIND = Object.fromEntries(Object.entries(FIGHT_ANIM).map(([k, v]) => [v, k]));
/** How long each move's code is held, so a snapshot sees it (s). */
export const FIGHT_HOLD = { light: 0.3, light2: 0.3, heavy: 0.42, charge: 0.5, aerial: 0.34, cast: 0.32, roll: 0.36, hurt: 0.28 };
/** A swing's move as an avatar kind: the combo's steps, the aerial, the charge. */
export const swingKind = (step, air, charge) => (charge ? "charge" : air ? "aerial" : ["light", "light2", "heavy"][step] ?? "light");
