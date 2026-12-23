// The combat numbers (SPEC.md "Combat numbers", builder D): pure maths, no DOM, no three.js. world3d/main.js and
// realm/citadel/monsters.js fight with it, game/meta/citadel.mjs (builder B) can mirror it for PvP, and
// game/meta/test/citadel-combat.test.mjs pins it.
//
//   damage(power, def, o)        power × 100 / (100 + def) × (0.9 to 1.1), crits, elements
//   postureGain / postureTick    the posture bar: blocks and heavy hits fill it, a full bar breaks
//   parryGrade(guardAt, hitAt)   'perfect' inside the parry window, 'block' while the guard is up
//   knock(impulse, mass)         knockback speed by mass; splatDamage when the flight ends in a wall
//   xpSplit(xp, dmg)             a kill's XP across Attack, Magic, Defense and Vitality
//   weaponOf(id) / swingOf(w)    a weapon's weight → swing time, reach, stagger, knockback
//   sectorHit, ballistic, lead   swept arcs and real projectiles
import { clamp } from "../../js/helpers.js";

export const RULES = { parryMs: 120, perfectDodgeMs: 250, slowmoMs: 400, postureMax: 100, critMult: 1.8, perLevel: { atk: 1.2, def: 1, mag: 1.2, hp: 10 } };
export const ELEMENTS = ['fire', 'frost', 'storm', 'void', 'light'];

/* ---------- damage ---------- */
/** The element multiplier: 1.5 on the target's weakness, 0.5 on its own element (light is never resisted). */
export function elementMult(attack, weak, own) {
  if (!attack || attack === 'none') return 1;
  if (attack === weak) return 1.5;
  if (attack === own && attack !== 'light') return 0.5;
  return 1;
}
/** One hit's damage. o: { roll (0..1, the ±10%), crit, critMult, element, weak, own (the target's element), mult }. */
export function damage(power, def, o = {}) {
  const roll = o.roll ?? Math.random();
  const base = (Math.max(0, power) * 100) / (100 + Math.max(0, def || 0));
  const k = (0.9 + 0.2 * clamp(roll, 0, 1)) * (o.crit ? o.critMult ?? RULES.critMult : 1) * elementMult(o.element, o.weak, o.own) * (o.mult ?? 1);
  return Math.max(1, Math.round(base * k));
}
/** A hero's stats: the realm's (class base and realm gear), worn citadel gear, skill levels × perLevel, talent %. */
export function heroStats(base, { gear = {}, levels = {}, talents = {}, perLevel = RULES.perLevel } = {}) {
  const lv = (k) => Math.max(1, levels[k] | 0 || 1) - 1; // level 1 adds nothing
  const s = {
    hp: (base.hp | 0) + (gear.hp | 0) + lv('vitality') * perLevel.hp,
    atk: (base.atk | 0) + (gear.atk | 0) + lv('attack') * perLevel.atk,
    def: (base.def | 0) + (gear.def | 0) + lv('defence') * perLevel.def,
    mag: (base.mag | 0) + (gear.mag | 0) + lv('magic') * perLevel.mag,
  };
  s.hp *= 1 + (talents.hpPct || 0) / 100; s.def *= 1 + (talents.defPct || 0) / 100; s.mag *= 1 + (talents.magPct || 0) / 100;
  for (const k in s) s[k] = Math.round(s[k]);
  return s;
}
/** A catalogue monster at a deeper spot: up to +20% hp, dmg and def when the spot's level is above its own. */
export function scaleFoe(m, levelHere) {
  const k = clamp(1 + ((levelHere - m.level) / Math.max(1, m.level)) * 0.5, 1, 1.2);
  return { k, hp: Math.round(m.hp * k), dmg: Math.round(m.dmg * k), def: Math.round(m.def * k) };
}

/* ---------- posture ---------- */
/** Posture a hit adds to its target. kind: light | heavy | charge | aerial | parry | splat | block. Heavier targets fill slower. */
export const POSTURE = { light: 9, heavy: 20, charge: 34, aerial: 11, parry: 45, splat: 25, pound: 22, magic: 7 };
export function postureGain(kind, mass = 1, mult = 1) {
  return (POSTURE[kind] ?? POSTURE.light) * clamp(1.6 / Math.sqrt(Math.max(0.3, mass)), 0.3, 1.5) * mult;
}
/** Posture a block costs the hero: more for a bigger bite. */
export const blockPosture = (dmg, maxHp) => 14 + (120 * dmg) / Math.max(1, maxHp);
/** Fill (or drain) a posture bar. Returns { value, broken }: broken when it reaches max (the bar then resets). */
export function postureHit(value, add, max = RULES.postureMax) {
  const v = value + add;
  return v >= max ? { value: 0, broken: true } : { value: Math.max(0, v), broken: false };
}
/** Posture recovers once nothing has filled it for `delay` s: `rate` a second. */
export const postureTick = (value, sinceS, dt, rate = 14, delay = 1.4) => (sinceS < delay ? value : Math.max(0, value - rate * dt));

/* ---------- parry, dodge ---------- */
/** How a hit at hitAt (ms) meets a guard raised at guardAt (ms, held until guardUntil): 'perfect' | 'block' | null. */
export function parryGrade(guardAt, hitAt, { parryMs = RULES.parryMs, guardUntil = guardAt + 450 } = {}) {
  if (guardAt == null || hitAt < guardAt) return null;
  if (hitAt - guardAt <= parryMs) return 'perfect';
  return hitAt <= guardUntil ? 'block' : null;
}
/** A dodge started at rollAt (ms) slips a hit at hitAt cleanly inside the perfect window: i-frames and slow time. */
export const perfectDodge = (rollAt, hitAt, ms = RULES.perfectDodgeMs) => rollAt != null && hitAt >= rollAt && hitAt - rollAt <= ms;
/** A riposte (the hit after a perfect parry) always crits, and Riposte talent adds its %. */
export const riposteMult = (critMult = RULES.critMult, ripostePct = 0) => critMult * (1 + ripostePct / 100);

/* ---------- mass, knockback, splat ---------- */
/** A foe's mass from its size and tier: a small tier-1 creature is 1, a big one 3, a giant 9; +12% a tier. */
export function massOf({ big, giant, fly, tier = 1, size } = {}) {
  const base = giant ? 9 * (size ? size / 1.6 : 1) : big ? 3 : fly ? 0.6 : 1;
  return Math.round(base * (1 + 0.12 * (Math.max(1, tier) - 1)) * 100) / 100;
}
/** Knockback speed (tiles a second) from a hit's impulse and the target's mass. */
export const knock = (impulse, mass) => clamp(impulse / Math.max(0.2, mass), 0, 34);
/** Knockback slows by friction: speed after dt, and the distance a speed carries before it stops. */
export const KB_FRICTION = 9;
export const knockDecay = (speed, dt, k = KB_FRICTION) => speed * Math.exp(-k * dt);
export const knockDistance = (speed, k = KB_FRICTION) => speed / k;
export const SPLAT_MIN = 5; // tiles a second: slower than this, a foe only bumps the wall
/** A foe flying at `speed` into a wall (or another foe) takes this, on top of the hit that sent it. */
export function splatDamage(power, speed, splatPct = 0) {
  if (speed < SPLAT_MIN) return 0;
  return Math.max(1, Math.round(power * 0.6 * clamp((speed - SPLAT_MIN) / 10, 0.15, 1.5) * (1 + splatPct / 100)));
}
/** Two bodies meeting: the struck one hands on part of its speed by mass. Returns [speed kept, speed given]. */
export function transfer(speed, m1, m2) {
  const share = (2 * m1) / (m1 + m2);
  return [speed * (1 - share * 0.5), speed * share * 0.5];
}

/* ---------- XP ---------- */
/** A kill's XP split by the damage mix (RuneScape style): Vitality takes a third of what the other three get, and the
 *  total never passes xp. dmg: { melee, magic, blocked }. */
export function xpSplit(xp, dmg = {}) {
  const melee = Math.max(0, dmg.melee || 0), magic = Math.max(0, dmg.magic || 0), blocked = Math.max(0, dmg.blocked || 0);
  const sum = melee + magic + blocked, pool = Math.floor((xp * 3) / 4);
  if (!sum) return { attack: 0, magic: 0, defence: 0, vitality: 0 };
  const attack = Math.floor((pool * melee) / sum), mag = Math.floor((pool * magic) / sum), defence = Math.floor((pool * blocked) / sum);
  const vitality = Math.min(xp - attack - mag - defence, Math.floor((attack + mag + defence) / 3));
  return { attack, magic: mag, defence, vitality };
}

/* ---------- weapons and swings ---------- */
const HEAVY = /hammer|maul|axe|great|cleaver|club|dragon|warpick|halberd|anchor/;
const LIGHT = /dagger|knife|rapier|claw|fist|shiv|wand/;
/** A weapon's weight 0..1 from its realm id, or from a citadel weapon's tier (`citadel_*` items: 0.35 + 0.05 a tier). */
export function weaponOf(id, tier) {
  if (tier) return clamp(0.35 + 0.05 * tier, 0.35, 0.9);
  if (!id) return 0.3; // fists
  if (HEAVY.test(id)) return 0.85;
  if (LIGHT.test(id)) return 0.2;
  if (/staff|spear|lance|scythe/.test(id)) return 0.6;
  return 0.5; // swords and the rest
}
/** What a weight means for a swing: windup and active time (s), reach (tiles), stagger (ms), knockback impulse,
 *  the cooldown before the next swing, and the stamina a charge costs. */
export function swingOf(w) {
  return {
    windup: 0.06 + 0.1 * w, active: 0.08 + 0.09 * w, reach: 1.05 + 0.6 * w, stagger: 220 + 380 * w,
    impulse: 10 + 9 * w, cd: 0.22 + 0.16 * w, power: 0.85 + 0.35 * w,
  };
}
/** The combo: light, light, heavy. A press 150 to 650 ms after the last swing carries it on. */
export const COMBO = [
  { name: 'light', from: 1.15, to: -1.15, mult: 1, kb: 1, stagger: 1, posture: 'light' },
  { name: 'light', from: -1.15, to: 1.2, mult: 1.1, kb: 1, stagger: 1, posture: 'light' },
  { name: 'heavy', from: 1.7, to: -1.7, mult: 1.6, kb: 1.6, stagger: 2, posture: 'heavy', reach: 0.35, time: 1.25 },
];
export const CHARGE = { name: 'charge', from: 0, to: Math.PI * 2, kb: 2.3, stagger: 2.6, posture: 'charge', reach: 0.6, time: 1.5 };
export const AERIAL = { name: 'aerial', from: 1.5, to: -1.9, mult: 1.15, kb: 0.8, stagger: 1.2, posture: 'aerial', reach: 0.2 };
export function comboStep(prev, sinceMs, win = [150, 650]) { return sinceMs > win[0] && sinceMs < win[1] ? (prev + 1) % COMBO.length : 0; }
/** A charge held for heldMs: 0 until 300 ms, full at 1100 ms. Its power multiplier is 1.8 to 2.8. */
export const chargeLevel = (heldMs) => clamp((heldMs - 300) / 800, 0, 1);
export const chargeMult = (level, overloadPct = 0) => (1.8 + level) * (1 + overloadPct / 100);

const TAU = Math.PI * 2;
export const wrap = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
/** Does a blade sweeping from angle a0 to a1 (radians, world, from the wielder) with this reach touch a target of
 *  radius r at (dx, dz) from the wielder? The blade is a radial line, so the swept area is a sector. */
export function sectorHit(dx, dz, a0, a1, reach, r = 0.4) {
  const d = Math.hypot(dx, dz);
  if (d > reach + r) return false;
  if (d < r + 0.25) return true; // standing inside the hilt
  const tol = Math.asin(Math.min(1, r / d)), at = Math.atan2(dx, dz);
  const span = a1 - a0;
  if (Math.abs(span) >= TAU - 1e-9) return true;
  // how far along the sweep the target's angle sits, in the sweep's own direction
  const off = span >= 0 ? wrap(at - a0) : -wrap(at - a0);
  const len = Math.abs(span);
  const along = off < -tol ? off + TAU : off;
  return along >= -tol && along <= len + tol;
}

/* ---------- projectiles ---------- */
/** Launch velocity to go from `from` to `to` ({x, y, z}) in t seconds under gravity g (tiles/s²). */
export function ballistic(from, to, t, g) {
  const T = Math.max(0.05, t);
  return { vx: (to.x - from.x) / T, vy: (to.y - from.y) / T + (g * T) / 2, vz: (to.z - from.z) / T, t: T };
}
/** Flight time for a shot of speed s over a flat distance d (a gentle arc is about as long as the line). */
export const flightTime = (d, s) => Math.max(0.12, d / Math.max(0.1, s));
/** Where to aim at a target moving at (vx, vz): its spot after the flight time, scaled by `skill` (0 none, 1 full lead).
 *  Two passes, since leading changes the distance and so the time. */
export function lead(from, target, vel, speed, skill = 1) {
  let t = flightTime(Math.hypot(target.x - from.x, target.z - from.z), speed);
  for (let i = 0; i < 2; i++) {
    const x = target.x + vel.x * t * skill, z = target.z + vel.z * t * skill;
    t = flightTime(Math.hypot(x - from.x, z - from.z), speed);
  }
  return { x: target.x + vel.x * t * skill, y: target.y ?? 0, z: target.z + vel.z * t * skill, t };
}
/** How much a foe leads its shots, by tier: tier 1 shoots where you are, tier 10 where you will be. */
export const leadSkill = (tier) => clamp((tier - 1) / 7, 0, 1);

/* ---------- foes ---------- */
/** A boss's phase from its health: 0 above 60%, 1 to 30%, 2 below (the enrage). */
export const bossPhase = (hpFrac, cuts = [0.6, 0.3]) => cuts.filter((c) => hpFrac <= c).length;
/** A tell's length: the catalogue's tellMs, shorter in later boss phases and on a feint's real strike. */
export const tellFor = (tellMs, { phase = 0, feint = false } = {}) => Math.round(tellMs * [1, 0.85, 0.7][phase] * (feint ? 0.55 : 1));
/** Harder tiers fight smarter: how many swings in a combo, the chance a tell is a feint, how often they flank. */
export function foeSkill(tier) {
  return { combo: tier >= 8 ? 3 : tier >= 5 ? 2 : 1, feint: tier >= 4 ? clamp(0.08 + 0.03 * tier, 0, 0.35) : 0, flank: tier >= 2 };
}
