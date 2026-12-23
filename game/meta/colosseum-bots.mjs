/**
 * The Send Colosseum's computer fighters (owner, 2026-12-23: "Allow users to fight NPC in the colosseum in any mode if
 * there are no other live users to play against"). colosseum.mjs puts them in a party's fight beside its people; this
 * file is their minds and their bodies: where they walk, whom they go for, when they swing, guard and roll, and what a
 * blow does to them. Everything is the fight's own maths (js/meta/combat/core.js resolveStrike), so a guard, a roll, a
 * parry and a broken posture mean the same for them as for you.
 *
 * They fight fair:
 * - every blow shows first: the weapon arm drawn back for CBOT.tell ms (a `tell` frame), then the swing, then the hit;
 *   it lands only on one still in reach and in front of them, and goes through your own guard like anyone's blow;
 * - they come at you one or two at a time (`turns`): the rest circle, or fight each other;
 * - their level (0..1, the party's: up a little when you win, down when you lose) sets how often they swing and how
 *   often they get their guard up; it never makes a blow harder.
 *
 *   const minds = createMinds({ random });
 *   f.mind = minds.fresh(level)
 *   minds.place(f, pad)                    on its trapdoor for a round
 *   minds.step({ list, teams, t, dt, emit, onHit, onDown })     every CBOT.tickMs of a round's fight
 *   minds.struck(b, { raw, x, z, t, bonus })  → { res, dmg }     a blow that reached one of them
 *   minds.parried(b, t)                    its blow was parried: it reels
 */
import { FIGHT_ANIM, breakGuard, createFighter, guarding, lowerGuard, raiseGuard, regen, resolveStrike, rolling, startRoll, stunned } from "../public/js/meta/combat/core.js";
import { CENTER, inSand } from "../public/js/meta/colosseum/rules.js";

export const CBOT = {
  tickMs: 100,
  run: 6.2, walk: 2.9, back: 2.5, turn: 8, // m/s, rad/s (a player runs 8.8: you can always get away)
  near: 4.4, ring: 3.3, // m: inside `near` they circle at about `ring`
  reach: 2.4, land: { light: 2.9, light2: 2.9, heavy: 3.1, charge: 3.3 }, // m: they start a swing inside `reach`; it lands inside `land`
  tell: { light: 460, light2: 360, heavy: 760, charge: 1050 }, // ms from the arm drawn back to the hit
  lead: 220, // ms before the hit that the swing itself starts (the page draws others 100 ms late, a sweep's middle is 160 in)
  after: { light: 260, light2: 300, heavy: 480, charge: 620 },
  dmg: { light: 0.11, light2: 0.11, heavy: 0.18, charge: 0.25 }, // of the target's own top health, before its defence
  rest: [2100, 650], // ms between their attacks at level 0 and 1 (each ±35%)
  poise: [0.15, 0.7], // the chance a light blow doesn't stop a swing it has begun
  shaken: [1100, 0], // ms more after a blow that stopped it before it swings again
  fed: [4, 2], // blows in a row before it gets out of there (a roll, or its guard and an answer)
  guard: [0.2, 0.68], // the chance they get their guard up as you swing at them, at level 0 and 1
  react: [260, 130], // ms before that guard is up
  roll: 0.16, // the chance they roll away instead
  rollSpeed: 11,
  def: 3,
  reelMs: 260, parryMs: 1150, exposed: 1.5, // a parried one reels this long and takes this much more
  touch: 1.25, // m kept between two of them
  bold: 1.3, // their blows on each other land this much harder (a free-for-all keeps moving)
};
/** What they carry, by turns: catalogue pieces that swing (public/meta/realm-catalogue.json). */
export const BOT_WEAPONS = ["iron_sword", "cutlass", "trident", "ember_blade", "void_blade", "shadow_dagger"];

/** Health as everyone sees it: whole points, and never 0 for one still standing. */
export const shownHp = (hp) => (hp > 0 ? Math.max(1, Math.round(hp)) : 0);
const lerp = (a, b, k) => a + (b - a) * k;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const r2 = (v) => Math.round(v * 100) / 100;

export function createMinds({ random = Math.random } = {}) {
  const around = (v, k) => v * (1 - k + random() * 2 * k);

  function fresh(level = 0.4) {
    return { level: Math.max(0, Math.min(1, level + (random() - 0.5) * 0.24)), body: createFighter({ hp: 100 }), x: 0, z: 0, h: 0, a: 0, vx: 0, vz: 0, foe: null, foeT: 0, side: random() < 0.5 ? -1 : 1, sideT: 0, nextAt: 0, swing: null, guardAt: 0, guardTill: 0, reelTill: 0, parriedTill: 0, rx: 0, rz: 0, saw: 0, took: 0, tookAt: 0, sentAt: 0, lookAt: 0, sent: "" };
  }
  /** On its trapdoor, whole again. */
  function place(f, pad, t) {
    const m = f.mind;
    Object.assign(m, { x: pad[0], z: pad[1], h: pad[2], a: 0, vx: 0, vz: 0, foe: null, foeT: 0, swing: null, guardAt: 0, guardTill: 0, reelTill: 0, parriedTill: 0, nextAt: t + 4300 + random() * 900, sent: "" });
    m.body = createFighter({ hp: f.mhp });
    f.at = { x: m.x, z: m.z, y: 0, t, a: 0, hid: false, hold: 0 };
  }

  /** A blow on one of them: its guard, its roll, its posture and its health, as resolveStrike has it. */
  function struck(b, { raw, x, z, t, bonus = 1 }) {
    const m = b.mind, B = m.body;
    const open = t < m.parriedTill || stunned(B, t);
    // a guard covers the front: a blow from behind goes past it
    const from = Math.atan2(x - m.x, z - m.z), covered = Math.abs(wrap(from - m.h)) < 1.9;
    B.hp = b.hp;
    B.inv = 0; // (a combo lands on them blow by blow: only a roll saves them)
    const r = resolveStrike(B, t, { raw: raw * bonus * (open ? CBOT.exposed : 1), def: CBOT.def, maxHp: b.mhp, unblockable: !covered || open, parryMs: m.level > 0.55 ? 90 : 0, roll: random() });
    B.inv = 0;
    b.hp = B.hp;
    if (r.res === "parry") m.nextAt = Math.min(m.nextAt, t + 200); // (it answers)
    if (r.res === "broken") m.parriedTill = t + 1000, (m.swing = null), (m.guardTill = 0);
    if (r.dmg > 0 && r.res !== "block") {
      const d = Math.hypot(m.x - x, m.z - z) || 1, push = r.dmg / b.mhp > 0.1 ? 6 : 3.4;
      m.vx = ((m.x - x) / d) * push;
      m.vz = ((m.z - z) / d) * push;
      m.took = t - m.tookAt < 1100 ? m.took + 1 : 1;
      m.tookAt = t;
      const small = r.dmg / b.mhp <= 0.12;
      if (!open && m.took >= lerp(CBOT.fed[0], CBOT.fed[1], m.level) && !m.swing) {
        // enough: out of the combo, back and to a side, and an answer soon after
        m.took = 0;
        const s = random() < 0.5 ? -1 : 1, ux = (x - m.x) / d, uz = (z - m.z) / d;
        if (B.stamina > 30) startRoll(B, t), (B.stamina -= 25), (B.staminaAt = t), (m.rx = -ux * 0.75 + uz * s * 0.65), (m.rz = -uz * 0.75 - ux * s * 0.65);
        else (m.guardAt = t), (m.guardTill = t + 700);
        m.nextAt = Math.min(m.nextAt, t + lerp(900, 480, m.level));
      } else if (!m.swing || !small || (m.swing.kind !== "heavy" && m.swing.kind !== "charge" && random() > lerp(CBOT.poise[0], CBOT.poise[1], m.level))) (m.swing = null), (m.reelTill = t + CBOT.reelMs), (m.nextAt = Math.max(m.nextAt, t + CBOT.reelMs + lerp(CBOT.shaken[0], CBOT.shaken[1], m.level))); // (a heavy one it has begun comes anyway: parry it, or roll)
    }
    return { res: r.res, dmg: r.dmg };
  }
  /** Its blow was parried: its arm thrown back, open for a riposte. */
  function parried(b, t) {
    const m = b.mind;
    m.swing = null;
    m.guardTill = 0;
    breakGuard(m.body, t);
    m.parriedTill = t + CBOT.parryMs;
    m.nextAt = t + CBOT.parryMs + 500;
  }

  const posOf = (f) => (f.mind ? f.mind : f.at);
  /** Whom it goes for: the nearest, but not one others are already on, and rather one who just hit it. */
  function pick(f, S) {
    let best = null, score = Infinity;
    const m = f.mind;
    for (const g of S.list) {
      const q = posOf(g);
      if (g === f || !g.alive || g.gone || !q || (S.teams && g.team === f.team)) continue;
      const on = S.list.reduce((n, o) => n + (o !== f && o.alive && o.mind?.foe === g.account ? 1 : 0), 0);
      const s = Math.hypot(q.x - m.x, q.z - m.z) + on * (g.mind ? 4 : 5.5) - (m.foe === g.account ? 3 : 0) - (f.lastBy?.account === g.account && S.t - f.lastBy.at < 3000 ? 4 : 0) + random() * 2;
      if (s < score) (score = s), (best = g);
    }
    m.foe = best?.account ?? null;
    m.foeT = S.t + 1100 + random() * 1100;
    return best;
  }
  /** May it swing at `g` now? One or two at a time on a person, two on another of them. */
  function turns(f, g, S) {
    let n = 0;
    for (const o of S.list) if (o !== f && o.mind?.swing && o.mind.foe === g.account) n++;
    return n < (g.mind || f.mind.level > 0.6 ? 2 : 1);
  }
  function begin(f, kind, S) {
    const m = f.mind;
    m.swing = { kind, at: S.t, code: S.t + CBOT.tell[kind] - CBOT.lead, hit: S.t + CBOT.tell[kind], end: S.t + CBOT.tell[kind] + CBOT.after[kind], shown: false, landed: false };
    lowerGuard(m.body, S.t);
    m.guardTill = 0;
    S.emit("tell", f, { kind, ms: CBOT.tell[kind] - CBOT.lead });
  }

  function one(f, S) {
    const m = f.mind, B = m.body, { t, dt } = S;
    regen(B, dt, t);
    if (B.posture.v > 0) B.posture.v = Math.max(0, B.posture.v - dt * 9);
    let foe = S.list.find((g) => g.account === m.foe);
    if (!foe || !foe.alive || foe.gone || t > m.foeT) foe = pick(f, S);
    // a blow's shove, spent in a moment
    let mx = m.vx, mz = m.vz;
    const drag = Math.exp(-dt * 7);
    m.vx *= drag;
    m.vz *= drag;
    let a = 0;
    if (t < m.parriedTill || t < m.reelTill || stunned(B, t)) a = FIGHT_ANIM.hurt;
    else if (foe) {
      const q = posOf(foe), dx = q.x - m.x, dz = q.z - m.z, d = Math.hypot(dx, dz) || 0.01, ux = dx / d, uz = dz / d, face = Math.atan2(dx, dz);
      const spin = CBOT.turn * dt * (m.swing ? 0.35 : 1); // (a swing begun hardly turns: step round it)
      m.h = wrap(m.h + Math.max(-spin, Math.min(spin, wrap(face - m.h))));
      const go = (vx, vz) => ((mx += vx), (mz += vz));
      if (rolling(B, t) || t < B.roll.at + 300) {
        a = FIGHT_ANIM.roll;
        go(m.rx * CBOT.rollSpeed, m.rz * CBOT.rollSpeed);
      } else if (m.swing) {
        const w = m.swing;
        a = t >= w.code ? FIGHT_ANIM[w.kind] : 1;
        if (t < w.hit && d > 1.5) go(ux * (w.kind === "heavy" || w.kind === "charge" ? 3.2 : 2.4), uz * (w.kind === "heavy" || w.kind === "charge" ? 3.2 : 2.4)); // a step in with it
        if (!w.landed && t >= w.hit) {
          w.landed = true;
          for (const g of w.kind === "charge" ? S.list : [foe]) {
            // the spin catches everyone round it; the rest land on the one it swung at, in front of it and in reach
            const p = posOf(g);
            if (g === f || !g.alive || g.gone || !p || (S.teams && g.team === f.team)) continue;
            const gd = Math.hypot(p.x - m.x, p.z - m.z), off = Math.abs(wrap(Math.atan2(p.x - m.x, p.z - m.z) - m.h));
            if (gd <= CBOT.land[w.kind] && (w.kind === "charge" || off < 1.05) && (p.y ?? 0) < 1.7) S.onHit(f, g, { kind: w.kind, raw: Math.max(1, Math.round(CBOT.dmg[w.kind] * g.mhp * (g.mind ? CBOT.bold : 1))) });
          }
        }
        if (t >= w.end) {
          const next = w.kind === "light" && random() < 0.35 + m.level * 0.4 ? "light2" : w.kind === "light2" && random() < 0.4 ? "heavy" : null;
          m.swing = null;
          if (next && d < CBOT.reach + 0.6) begin(f, next, S);
          else m.nextAt = t + around(lerp(CBOT.rest[0], CBOT.rest[1], m.level), 0.35);
        }
      } else {
        // someone swings at it: its guard, or a roll out of the way, a moment later (never every time)
        const theirs = foe.mind ? (foe.mind.swing && foe.mind.foe === f.account ? foe.mind.swing.at : 0) : (foe.at?.a ?? 0) >= FIGHT_ANIM.light && foe.at.a <= FIGHT_ANIM.aerial ? foe.at.swungAt ?? 0 : 0;
        if (theirs && theirs !== m.saw && d < 4) {
          m.saw = theirs;
          if (random() < lerp(CBOT.guard[0], CBOT.guard[1], m.level)) {
            const wait = lerp(CBOT.react[0], CBOT.react[1], m.level);
            (m.guardAt = t + wait), (m.guardTill = t + wait + 500 + random() * 500);
          } else if (random() < CBOT.roll && B.stamina > 40) {
            const s = random() < 0.5 ? -1 : 1;
            startRoll(B, t);
            B.stamina -= 25;
            B.staminaAt = t;
            m.rx = -ux * 0.6 + uz * s * 0.8;
            m.rz = -uz * 0.6 - ux * s * 0.8;
          }
        }
        const up = m.guardTill && t >= m.guardAt && t < m.guardTill;
        if (up && !guarding(B, t)) raiseGuard(B, t);
        if (!up && B.guard.held) lowerGuard(B, t);
        if (t > m.sideT) (m.side = random() < 0.5 ? -1 : 1), (m.sideT = t + 900 + random() * 1700);
        const ready = t >= m.nextAt && t >= m.guardTill && turns(f, foe, S);
        const rate = up ? 0.45 : 1;
        if (d > CBOT.near) go(ux * CBOT.run, uz * CBOT.run), (a = 2);
        else if (ready && d > CBOT.reach) go(ux * CBOT.run * 0.8, uz * CBOT.run * 0.8), (a = 2);
        else {
          // the circle: round them at `ring`, a step in or out to keep it
          const out = d < CBOT.ring - 0.4 ? -CBOT.back : d > CBOT.ring + 0.5 ? CBOT.walk : 0;
          go((uz * m.side * CBOT.walk + ux * out) * rate, (-ux * m.side * CBOT.walk + uz * out) * rate);
          a = 1;
        }
        if (up) a = FIGHT_ANIM.guard;
        if (ready && d <= CBOT.reach) {
          const r = random();
          begin(f, r < 0.6 ? "light" : r < 0.9 ? "heavy" : "charge", S);
        }
      }
    }
    // room for each other
    for (const o of S.list) {
      const q = posOf(o);
      if (o === f || !o.alive || !q) continue;
      const dx = m.x - q.x, dz = m.z - q.z, d = Math.hypot(dx, dz);
      if (d < CBOT.touch && d > 0.001) (mx += (dx / d) * (CBOT.touch - d) * 6), (mz += (dz / d) * (CBOT.touch - d) * 6);
    }
    const nx = m.x + mx * dt, nz = m.z + mz * dt;
    if (inSand(nx, nz, 1.3)) (m.x = nx), (m.z = nz);
    else {
      // the podium's wall: along it, and off it again
      const cx = CENTER.x - m.x, cz = CENTER.z - m.z, c = Math.hypot(cx, cz) || 1;
      m.x += (cx / c) * 2 * dt;
      m.z += (cz / c) * 2 * dt;
      m.side = -m.side;
    }
    m.a = a;
  }

  /** One step of a round's fight for every computer fighter in it. */
  function step(S) {
    for (const f of S.list) {
      if (!f.mind || !f.alive || f.gone) continue;
      one(f, S);
      f.at = { ...f.at, x: r2(f.mind.x), z: r2(f.mind.z), y: 0, a: f.mind.a, t: S.t, hid: false, hold: 0 };
    }
  }
  /** Its move frame when there's something new in it (or a second and a half has gone by), else null; `look` every 4 s. */
  function frame(f, t) {
    const m = f.mind, p = { x: r2(m.x), z: r2(m.z), y: 0, h: r2(m.h), a: f.alive ? m.a : FIGHT_ANIM.down, hp: shownHp(f.hp), mhp: Math.round(f.mhp), npc: true };
    const key = `${p.x},${p.z},${p.h},${p.a},${p.hp}`;
    if (key === m.sent && t - m.sentAt < 1500) return null;
    m.sent = key;
    m.sentAt = t;
    if (t - m.lookAt > 4000) (m.lookAt = t), (p.look = f.look);
    return p;
  }
  return { fresh, place, struck, parried, step, frame };
}
